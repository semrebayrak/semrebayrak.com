import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { BEATS, clamp01, ease, mix, pose, smooth, stop, taps, type Pose } from './beats'
import { Lines, type Palette } from './lines'
import { buildProps, PLACES, wheelTurn, type Prop, type PropAssets } from './props'
import { GLOBE_R, latLon, type FormAssets } from './forms'

const LAST = BEATS.length - 1, CARDS = stop('crowdpass')
const DEG = Math.PI / 180

/** A dark studio with a few strip lights: what chrome and glass reflect. */
function studio(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene(), add = (w: number, h: number, x: number, y: number, z: number, c: string, i: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide }))
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m)
  }
  s.background = new THREE.Color('#04050a')
  add(9, 1.4, 0, 8, 2, '#ffffff', 9); add(1.2, 9, -9, 1, 3, '#cfe0ff', 7); add(0.8, 9, 9, 0, -2, '#ffd9b8', 7)
  add(5, 0.5, 4, 3, 9, '#ffffff', 5); add(12, 5, 0, -9, 0, '#1b2a66', 1.2); add(0.5, 7, -4, 0, -9, '#ffffff', 6); add(3, 3, 6, 6, 6, '#ffffff', 2); add(3.4, 9, -10, 2, 10, '#9db4ff', 1.5); add(2.2, 9, -5, 1, 12, '#ffffff', 0.5); add(1.6, 10, 1.5, 0, 13, '#ffffff', 0.12); add(2.6, 9, 6.5, 2, 11, '#fff0de', 1.3); add(2, 9, 11.5, 0, 8, '#ffffff', 0.35)
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(s, 0.02).texture
  pm.dispose()
  return t
}

/** Specks that stretch into streaks when the camera moves fast. */
function dust(n: number) {
  const g = new THREE.BufferGeometry(), at = new Float32Array(n * 6), end = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    const x = Math.random(), y = Math.random(), z = Math.random()
    at.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1
  }
  g.setAttribute('position', new THREE.BufferAttribute(at, 3)); g.setAttribute('end', new THREE.BufferAttribute(end, 1))
  const u = { uVel: { value: new THREE.Vector3() }, uTint: { value: new THREE.Color() }, uAmt: { value: 1 } }
  const m = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float end; uniform vec3 uVel; uniform float uAmt; varying float a;
      void main(){ const vec3 B = vec3(46., 34., 60.); vec3 p = (fract(position - cameraPosition / B) - .5) * B + cameraPosition;
        float near = length(p - cameraPosition); p -= uVel * end * .045;
        vec4 mv = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
        float sp = length(uVel); a = (1. - end * .9) * smoothstep(29., 12., near) * smoothstep(1.5, 5., near) * (.1 + min(sp * .011, .75)) * uAmt; }`,
    fragmentShader: `varying float a; uniform vec3 uTint; void main(){ gl_FragColor = vec4(uTint * a, 1.); }`,
  }))
  m.frustumCulled = false
  return { m, u }
}

const LENS = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFast: { value: 0 }, uAspect: { value: 1 }, uFade: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uFast, uAspect, uFade; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - .5; float r2 = dot(c * vec2(min(uAspect, 1.4), 1.), c * vec2(min(uAspect, 1.4), 1.));
      float k = uFast * .013 * r2 * 4.;
      vec3 col = vec3(0.);
      // colours slide apart towards the edge, more so at speed
      for (int i = 0; i < 4; i++) { float t = float(i) / 3.; col += vec3(texture2D(tDiffuse, vUv - c * k * (1. + t * uFast * 2.)).r, texture2D(tDiffuse, vUv - c * k * t * uFast).g, texture2D(tDiffuse, vUv + c * k * (1. + t * uFast)).b); }
      col *= .25;
      col *= 1. - smoothstep(.16, .95, r2) * .75;
      float g = h(vUv * 931. + fract(uTime) * 17.) - .5;
      col += g * (.012 + .05 * sqrt(max(col.g, 0.)) * .35);
      gl_FragColor = vec4(max(col, 0.) * uFade, 1.);
    }`,
}

export interface WorldAssets extends FormAssets { glyphs: PropAssets['glyphs']; screens: PropAssets['screens']; skills: PropAssets['skills'] }

export class World {
  /** where the page is: beat number plus progress inside it */
  target = 0
  s = 0
  readonly pointer = new THREE.Vector2()
  onFrame?: (s: number, dt: number) => void
  readonly renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private cam = new THREE.PerspectiveCamera(40, 1, 0.05, 260)
  private lines: Lines
  private composer: EffectComposer
  private bloom: UnrealBloomPass
  private lens: ShaderPass
  private dust: ReturnType<typeof dust>
  private key = new THREE.DirectionalLight('#fff', 2.6)
  private rim = new THREE.DirectionalLight('#fff', 3.6)
  private fill = new THREE.DirectionalLight('#fff', 0.5)
  private factories: Map<number, () => Prop>
  private props = new Map<number, Prop>()
  private pals: Palette[]
  private keys = BEATS.map(b => new THREE.Color(b.key))
  private rims = BEATS.map(b => new THREE.Color(b.rim))
  private t = 0
  private last = 0
  private intro = 0
  private started = false
  private ptr = new THREE.Vector2()
  private push = 0
  private prev = new THREE.Vector3()
  private vel = new THREE.Vector3()
  private fast = 0
  private w = 1
  private h = 1
  private dpr: number
  private slow = 0
  private level = 0
  private quats = BEATS.map(() => new THREE.Quaternion())
  private mats = BEATS.map(() => new THREE.Matrix4())
  private a: Pose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40, roll: 0 }
  private b: Pose = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40, roll: 0 }
  private ray = new THREE.Raycaster()

  constructor(canvas: HTMLCanvasElement, assets: WorldAssets, private opt: { small: boolean; calm: boolean }) {
    const samples = opt.small ? 0 : 4
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.setClearColor('#000000', 1)
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.dpr = Math.min(devicePixelRatio || 1, opt.small ? 1.6 : 1.75)
    this.scene.environment = studio(this.renderer)

    const notes = new Float32Array([-1, -99, 1.2, 3.4, -99, 2.3, -99, 4.6, 3.4, -99, 1.2, -99, 2.3, 0.1, -99, -99, -1, -99, 1.2, 4.6, -99, 5.7, -99, 3.4, 4.6, -99, 2.3, -99, 1.2, 2.3, 3.4, -99].map(x => x - 1.2))
    this.lines = new Lines(assets, opt.small ? 360 : 640, samples, notes)
    this.lines.u.uCalm.value = opt.calm ? 0.35 : 1
    this.scene.add(this.lines.points)
    this.dust = dust(opt.small ? 260 : 620)
    this.scene.add(this.dust.m, this.key, this.key.target, this.rim, this.rim.target, this.fill, this.fill.target)
    this.pals = BEATS.map(b => ({ lo: new THREE.Color(b.lo), hi: new THREE.Color(b.hi) }))
    this.factories = buildProps({
      ...assets, small: opt.small, notes,
    }, k => this.quats[k])

    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples })
    this.composer = new EffectComposer(this.renderer, rt)
    this.composer.addPass(new RenderPass(this.scene, this.cam))
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.75, 0.82)
    this.composer.addPass(this.bloom)
    this.lens = new ShaderPass(LENS)
    this.composer.addPass(this.lens)
    this.composer.addPass(new OutputPass())
    this.resize()
  }

  resize() {
    this.w = innerWidth; this.h = this.opt.small ? Math.max(document.documentElement.clientHeight, innerHeight) : innerHeight
    this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(this.w, this.h, false)
    this.composer.setPixelRatio(this.dpr); this.composer.setSize(this.w, this.h)
    this.cam.aspect = this.w / this.h
  }

  start() {
    this.last = performance.now()
    this.started = true
    this.renderer.setAnimationLoop(now => this.frame(now))
    document.addEventListener('visibilitychange', () => { this.last = performance.now(); this.renderer.setAnimationLoop(document.hidden ? null : n => this.frame(n)) })
    // the rest of the world is built while the visitor looks at the first picture
    const jobs: (() => void)[] = []
    BEATS.forEach((b, k) => { jobs.push(() => { this.lines.prepare(b.form) }); if (this.factories.has(k)) jobs.push(() => { const g = this.prop(k)!.group; g.visible = true; this.renderer.compile(g, this.cam, this.scene); g.visible = false
      // lettering goes to the graphics card now, not when the camera arrives
      const maps = new Set<THREE.Texture>(); g.traverse(o => { const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined; if (m?.map?.image) maps.add(m.map) }); maps.forEach(t => jobs.unshift(() => this.renderer.initTexture(t)))
    }) })
    const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 30))
    const next = () => { const j = jobs.shift(); if (j) { j(); idle(next) } }
    idle(next)
  }

  private prop(k: number) {
    let p = this.props.get(k)
    if (!p && this.factories.has(k)) {
      p = this.factories.get(k)!()
      p.group.position.set(...BEATS[k].at); p.group.visible = false
      if (BEATS[k].form === 'disc') p.group.rotation.set(0, 0, 0)
      this.scene.add(p.group); this.props.set(k, p)
    }
    return p
  }

  /** Screen position of a pin on the globe, for the HTML labels. */
  place(name: keyof typeof PLACES) {
    const v = new THREE.Vector3(...latLon(PLACES[name][0], PLACES[name][1], GLOBE_R + 0.55)).applyMatrix4(this.mats[2])
    const n = v.clone().sub(new THREE.Vector3(...BEATS[2].at)).normalize(), facing = n.dot(this.cam.position.clone().sub(v).normalize())
    v.project(this.cam)
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h, on: facing > 0.12 && v.z < 1 && smooth(1.8, 2, this.s) * (1 - smooth(3.5, 3.66, this.s)) > 0.5 }
  }

  private frame(now: number) {
    const raw = Math.min((now - this.last) / 1000, 0.25); this.last = now
    const dt = Math.min(raw, 0.05)
    this.t += dt * (this.opt.calm ? 0.35 : 1)
    this.adapt(raw)
    const jump = Math.abs(this.target - this.s)
    this.s += (this.target - this.s) * (1 - Math.exp(-dt * (this.opt.calm ? 30 : jump > 2 ? 12 : 9)))
    this.s = Math.min(Math.max(this.s, 0), LAST + 0.999)
    this.intro = Math.min(1.6, this.intro + dt * 0.62)

    const s = this.s, k = Math.min(LAST, Math.floor(s)), p = s - k, B = BEATS[k], n = Math.min(LAST, k + 1), N = BEATS[n], aspect = this.w / this.h
    const [l0, l1] = B.leave ?? [0.54, 1], e = k === LAST ? 0 : ease((p - l0) / (l1 - l0))

    // stations turn
    const u = this.lines.u
    BEATS.forEach((b, i) => {
      if (Math.abs(i - s) > 2.2) return
      const q = this.quats[i], sp = b.spin ? this.t * b.spin + (s - i) * 1.1 : 0
      q.setFromEuler(new THREE.Euler(...b.tilt))
      if (b.form === 'globe') {
        const lon = mix(-8, 50, smooth(2.42, 3.12, s)) + (s - 2.5) * 4, lat = mix(34, 30, smooth(2.42, 3.1, s))
        q.setFromEuler(new THREE.Euler(lat * DEG, (lon - 12) * DEG, 0, 'XYZ'))
      } else if (b.form === 'portrait') q.setFromEuler(new THREE.Euler(-this.ptr.y * 0.07, this.ptr.x * 0.16, 0))
      else if (sp) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(+(b.spinAxis === 'x'), +(!b.spinAxis || b.spinAxis === 'y'), +(b.spinAxis === 'z')), sp))
      this.mats[i].compose(new THREE.Vector3(...b.at), q, new THREE.Vector3(1, 1, 1))
    })

    // camera
    const A = pose(k, p, aspect, this.a)
    if (e > 0) {
      const C = pose(n, p - 1, aspect, this.b), arc = Math.sin(Math.PI * e), far = this.a.pos.distanceTo(this.b.pos)
      A.pos.lerp(C.pos, e); A.look.lerp(C.look, ease(e * 1.15))
      // into the eye on a straight line, so the face keeps its proportions
      if (B.form === 'portrait') A.look.set(A.pos.x, A.pos.y, A.pos.z - 10)
      if (B.form !== 'portrait' && B.form !== N.form) A.pos.y += arc * far * 0.07 * (k % 2 ? 1 : -1)
      A.fov = mix(A.fov, C.fov, B.form === 'portrait' ? e ** 5 : e) + (this.opt.calm || B.form === N.form ? 0 : arc * 16)
      A.roll = mix(A.roll, C.roll, e) + (this.opt.calm || B.form === 'portrait' || B.form === N.form ? 0 : arc * 0.3 * (k % 2 ? 1 : -1))
    }
    this.ptr.lerp(this.pointer, 1 - Math.exp(-dt * 5))
    this.cam.position.copy(A.pos)
    this.cam.up.set(0, 1, 0); this.cam.lookAt(A.look); this.cam.rotateZ(A.roll)
    const sway = B.form === 'iris' ? 0.5 : 1
    this.cam.translateX(this.ptr.x * 0.55 * sway); this.cam.translateY(this.ptr.y * 0.35 * sway)
    this.cam.fov = A.fov
    const off = (b: (typeof BEATS)[number]) => (b.text === 'center' ? 0 : b.text === 'left' ? -1 : 1)
    const o = mix(off(B), off(N), e)
    if (aspect > 1) this.cam.setViewOffset(this.w, this.h, o * this.w * 0.19, 0, this.w, this.h)
    else this.cam.setViewOffset(this.w, this.h, 0, mix(B.text === 'center' ? 0 : 1, N.text === 'center' ? 0 : 1, e) * this.h * 0.17, this.w, this.h)
    this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld()
    this.vel.lerp(this.cam.position.clone().sub(this.prev).divideScalar(Math.max(dt, 0.004)).clampLength(0, 160), 1 - Math.exp(-dt * 10))
    this.prev.copy(this.cam.position)
    this.fast += (Math.min(1, this.vel.length() / 90) - this.fast) * (1 - Math.exp(-dt * 8))

    // the 240 lines: which two forms, and how far between them
    let f = k
    const [m0] = B.bend ?? [0.52, 1], before = k > 0 ? BEATS[k - 1].bend ?? [0.52, 1] : null
    if (before && before[1] > 1 && p < before[1] - 1) f = k - 1
    const F = BEATS[f], G = BEATS[Math.min(LAST, f + 1)], [b0, b1] = F.bend ?? [m0, 1]
    const m = F.form === G.form ? smooth(b0, b1, s - f) : clamp01((s - f - b0) / (b1 - b0))
    this.lines.set('A', F.form, this.mats[f], this.pals[f]); this.lines.set('B', G.form, this.mats[Math.min(LAST, f + 1)], this.pals[Math.min(LAST, f + 1)])
    u.uMix.value = f === LAST ? 0 : F.form === G.form ? 0 : m
    if (F.form === G.form) { u.uLoA.value.lerp(u.uLoB.value, m); u.uHiA.value.lerp(u.uHiB.value, m) }
    u.uNear.value = F.form === 'portrait' || F.form === 'iris' ? 1.1 : 6
    u.uDim.value = aspect < 1 ? 0.5 : 1
    u.uTap.value = taps(this.t, s - CARDS) + 0.12; u.uWheel.value = wheelTurn(this.t)
    u.uTime.value = this.t; u.uIntro.value = this.intro
    u.uSize.value = mix(F.size, G.size, m) * (F.form === 'portrait' || G.form === 'portrait' ? (aspect < 1 ? 0.82 : 1) : (this.opt.small ? 1.35 : 1) * (aspect < 1 ? 1.15 : 1))
    u.uPx.value = (this.h * this.dpr) / (2 * Math.tan((this.cam.fov * DEG) / 2))
    u.uSwirl.value.set(Math.sin(f * 2.4), Math.cos(f * 1.7), Math.sin(f * 1.1)).multiplyScalar(F.form === 'portrait' ? 1.4 : 5)
    // the lamp on the face
    const idle = this.opt.small ? 1 : 0.25
    u.uKeyDir.value.set(this.ptr.x * 1.1 - 0.45 + Math.sin(this.t * 0.35) * 0.35 * idle, this.ptr.y * 0.8 + 0.42 + Math.cos(this.t * 0.27) * 0.15 * idle, 0.85).normalize()
    u.uKey.value.copy(this.keys[k]).lerp(this.keys[n], e); u.uRim.value.copy(this.rims[k]).lerp(this.rims[n], e)
    this.ray.setFromCamera(this.pointer, this.cam)
    u.uRayO.value.copy(this.ray.ray.origin); u.uRayD.value.copy(this.ray.ray.direction)
    this.push += ((this.pointer.lengthSq() > 0 && F.form !== 'portrait' && G.form !== 'portrait' && !this.opt.calm ? 1 : 0) - this.push) * (1 - Math.exp(-dt * 4))
    u.uPush.value = this.push

    // lamps for the solid things travel with the camera
    this.key.color.copy(u.uKey.value); this.rim.color.copy(u.uRim.value)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.cam.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.cam.quaternion), back = new THREE.Vector3(0, 0, 1).applyQuaternion(this.cam.quaternion)
    for (const [l, x, y, z] of [[this.key, -0.7 + this.ptr.x, 1 + this.ptr.y * 0.5, 1], [this.rim, 1, 0.5, -1.1], [this.fill, 0, -1, 0.4]] as const) {
      l.target.position.copy(A.look); l.position.copy(A.look).addScaledVector(right, x * 10).addScaledVector(up, y * 10).addScaledVector(back, z * 10)
    }

    u.uSun.value.copy(back).multiplyScalar(0.75).addScaledVector(right, mix(-0.75, 0.55, smooth(2.5, 3.1, s))).addScaledVector(up, 0.45).normalize()

    // props near this moment
    for (const i of this.factories.keys()) {
      const stay = BEATS[i].form === 'globe' ? 1 : 0
      const vis = i === 0 ? 1 - smooth(0.95, 1.05, s) : smooth(i - 0.44, i - 0.02, s) * (1 - smooth(i + stay + 0.62, i + stay + 0.93, s))
      const pr = vis > 0.001 ? this.prop(i) : this.props.get(i)
      if (!pr) continue
      pr.group.visible = vis > 0.001
      if (!pr.group.visible) continue
      if (BEATS[i].form === 'globe') pr.group.quaternion.copy(this.quats[2])
      pr.update({ p: s - i, vis, t: this.t, dt, ray: this.ray.ray, pointer: this.ptr, aspect, scroll: s, turn: this.quats[i] })
    }

    this.dust.u.uVel.value.copy(this.vel); this.dust.u.uTint.value.copy(u.uHiA.value).lerp(u.uHiB.value, u.uMix.value)
    this.dust.u.uAmt.value = smooth(0.5, 1.2, s)
    const lu = this.lens.uniforms
    lu.uTime.value = this.t; lu.uFast.value = this.opt.calm ? 0 : this.fast; lu.uAspect.value = aspect; lu.uFade.value = Math.min(1, this.intro * 3)
    this.composer.render(dt)
    this.onFrame?.(s, dt)
  }

  /** Slow machines get fewer pixels first, then no glow, then half the points. */
  private adapt(dt: number) {
    if (!this.started || this.intro < 1.2 || this.level > 3) return
    // a window in the background is throttled by the browser, which says nothing about the machine
    if (!document.hasFocus()) { this.slow = 0; return }
    // only lasting slowness counts, single hitches wash out; 30 steady frames a second (battery saver) cost one step at most
    this.slow = dt > (this.level ? 0.036 : 0.024) ? this.slow + Math.min(dt, 0.1) : Math.max(0, this.slow - 0.03)
    if (this.slow < 1.8) return
    this.slow = 0; this.level++
    if (this.level === 1) this.dpr = Math.max(1, this.dpr * 0.72)
    else if (this.level === 2) { this.bloom.enabled = false; this.dpr = 1 }
    else if (this.level === 3) this.lines.halve()
    else this.dpr = 0.75
    this.resize()
  }
}
