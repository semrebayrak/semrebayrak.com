import * as THREE from 'three'
import { Font } from 'three/addons/loaders/FontLoader.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BEATS, clamp01, ease, mix, smooth, stop, taps } from './beats'
import { CHAIN, chainPoint, FACE, faceX, faceY, faceZ, GLOBE_R, latLon, PHONE, WAVES, WHEEL, wheelY, type Bitmap } from './forms'

export interface PropContext {
  /** How far this stop's lines are turned right now. */
  turn: THREE.Quaternion
  /** local progress of the beat, how present the station is, seconds, frame time */
  p: number; vis: number; t: number; dt: number
  ray: THREE.Ray; pointer: THREE.Vector2; aspect: number; scroll: number
}
export interface Prop { group: THREE.Group; update(c: PropContext): void }

export interface PropAssets {
  portrait: Bitmap
  glyphs: { first: any; last: any; year: any }
  screens: Record<string, THREE.Texture>
  skills: THREE.Texture[]
  small: boolean
  notes: Float32Array
}

const rnd = (n: number) => { const s = Math.sin(n * 91.7 + 13.3) * 24634.63; return s - Math.floor(s) }
const metal = (color: string, roughness = 0.2, env = 1.2) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness, envMapIntensity: env })
const gloss = (color: string, roughness = 0.25, env = 0.8) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: env })
const box = (w: number, h: number, d: number, r = 0.06, s = 3) => new RoundedBoxGeometry(w, h, d, s, r)
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler()

/** Polished metal may shine, but a lamp in it must not flood the glow. */
function capped<T extends THREE.Material>(mat: T, most: number): T {
  mat.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `outgoingLight = min(outgoingLight, vec3(${most.toFixed(2)}));\n#include <opaque_fragment>`) }
  mat.customProgramCacheKey = () => 'capped' + most
  return mat
}

/** A picture with lettering, drawn once on a canvas. */
function print(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'), x = c.getContext('2d')!
  c.width = w; c.height = h; draw(x)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8
  return t
}
const SANS = "'Hanken Grotesk Variable', system-ui, sans-serif", WIDE = "'Anybody Variable', sans-serif"
const label = (map: THREE.Texture, w: number, h: number, tone = 1) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, color: new THREE.Color(tone, tone, tone) }))
/** The contactless sign, centred on x, y. */
function tapSign(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  x.strokeStyle = color; x.lineCap = 'round'; x.lineWidth = r * 0.17
  for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(cx - r * 0.75, cy, r * (0.35 + i * 0.4), -0.62, 0.62); x.stroke() }
}

/* ---------- letters ---------- */

function letters(font: Font, text: string, size: number, depth: number, mat: THREE.Material, track = 0) {
  const data = font.data as any, k = size / data.resolution
  let x = 0
  const out: { mesh: THREE.Mesh; x: number; w: number }[] = []
  for (const ch of text) {
    const g = new THREE.ExtrudeGeometry(font.generateShapes(ch, size), { depth, bevelEnabled: true, bevelThickness: 0.035 * size, bevelSize: 0.012 * size, bevelSegments: 3, curveSegments: 10 })
    const w = data.glyphs[ch].ha * k
    g.translate(-w / 2, 0, -depth / 2)
    out.push({ mesh: new THREE.Mesh(g, mat), x: x + w / 2, w })
    x += w + track * size
  }
  return { items: out, width: x }
}

function year(a: PropAssets, text: string, size: number, pos: [number, number, number], rotY = 0) {
  const { items, width } = letters(new Font(a.glyphs.year), text, size, size * 0.16, new THREE.MeshStandardMaterial({ color: '#4a546c', metalness: 0.72, roughness: 0.3, envMapIntensity: 1.15 }))
  const g = new THREE.Group()
  items.forEach(({ mesh, x }) => { mesh.position.x = x - width / 2; g.add(mesh) })
  g.position.set(...pos); g.rotation.y = rotY
  return {
    group: g,
    update(vis: number, p: number, aspect: number) {
      g.scale.setScalar(aspect < 1 ? 0.62 : 1)
      items.forEach(({ mesh }, i) => {
        const e = ease(clamp01(vis * 1.5 - i * 0.14))
        mesh.rotation.x = (1 - e) * -2.2; mesh.position.y = (1 - e) * -size * 1.6 + p * 0.3 * (i % 2 ? 1 : -1)
        mesh.scale.setScalar(Math.max(e, 0.001))
      })
    },
  }
}

/* ---------- screens with the real products on them ---------- */

function screen(tex: THREE.Texture, w: number, tone: number) {
  const h = w * 0.553, g = new THREE.PlaneGeometry(w, h, 40, 1), at = g.attributes.position as THREE.BufferAttribute
  const bend = 0.032
  for (let i = 0; i < at.count; i++) at.setZ(i, at.getX(i) ** 2 * bend)
  g.computeVertexNormals()
  const u = { map: { value: tex }, tone: { value: tone }, open: { value: 0 }, time: { value: 0 } }
  const mat = new THREE.ShaderMaterial({
    uniforms: u, transparent: true, side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform sampler2D map; uniform float tone, open, time; varying vec2 vUv;
      void main(){
        // the picture is printed line by line, like everything else here
        float line = floor(vUv.y * 120.), gate = open * 1.3 - abs(vUv.x - .5) * .5 - fract(sin(line * 12.9898) * 43758.5) * .28;
        float on = smoothstep(0., .05, gate);
        vec3 c = texture2D(map, gl_FrontFacing ? vUv : vec2(1. - vUv.x, vUv.y)).rgb;
        vec2 e = smoothstep(vec2(0.), vec2(.012, .02), vUv) * smoothstep(vec2(0.), vec2(.012, .02), 1. - vUv);
        float fresh = (1. - smoothstep(0., .22, gate)) * on;
        gl_FragColor = vec4(c * tone + fresh * .6, on * e.x * e.y);
        #include <colorspace_fragment>
      }`,
  })
  return { mesh: new THREE.Mesh(g, mat), u }
}

/* ---------- the name around the head ---------- */

function hero(a: PropAssets): Prop {
  const group = new THREE.Group()
  // the face hides what stands behind it: a relief that writes depth only
  const n = 120, relief = new THREE.PlaneGeometry(1, 1, n, n), rp = relief.attributes.position as THREE.BufferAttribute, idx: number[] = []
  const inside = (i: number) => {
    const u = rp.getX(i) / FACE.size + 0.5, v = 0.5 - (rp.getY(i) - FACE.lift) / FACE.size
    const x = Math.round(clamp01(u) * (a.portrait.width - 1)), y = Math.round(clamp01(v) * (a.portrait.height - 1))
    return a.portrait.data[(y * a.portrait.width + x) * 4 + 2] > 150
  }
  for (let i = 0; i < rp.count; i++) {
    const u = rp.getX(i) + 0.5, v = 0.5 - rp.getY(i)
    rp.setXYZ(i, faceX(u), faceY(v), faceZ(a.portrait, u, v) - 0.14)
  }
  const src = relief.index!
  for (let i = 0; i < src.count; i += 3) { const t = [src.getX(i), src.getX(i + 1), src.getX(i + 2)]; if (t.every(inside)) idx.push(...t) }
  relief.setIndex(idx)
  const mask = new THREE.Mesh(relief, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }))
  mask.renderOrder = -1
  group.add(mask)

  const mat = capped(new THREE.MeshStandardMaterial({ color: '#b9c4dc', metalness: 0.88, roughness: 0.27, envMapIntensity: 1.05 }), a.small ? 0.78 : 1.4)
  const rows = [letters(new Font(a.glyphs.first), 'EMRE', 1, 0.2, mat, 0.034), letters(new Font(a.glyphs.last), 'BAYRAK', 1, 0.2, mat, 0.022)]
  rows.forEach(r => r.items.forEach(i => group.add(i.mesh)))
  const TALL = 1.42 // stretched until the bars are as heavy as the stems
  // a lamp that sweeps along the name with the pointer, and a cold one that stays
  const lamp = new THREE.PointLight('#fff1e2', 9, 0, 1.2), cold = new THREE.PointLight('#3a56ff', 16, 0, 1.2)
  group.add(lamp, cold)
  return {
    group,
    update({ p, t, aspect, pointer, turn }) {
      mask.visible = p < 0.8; mask.quaternion.copy(turn)
      const wide = aspect > 1.05, fly = ease(clamp01((p - 0.05) / 0.6))
      // the longer word decides the size, so the name always fits beside the head
      const fit = Math.min(2.6, (4.06 * aspect * 0.885 - 1.72) / rows[1].width)
      lamp.position.set(pointer.x * 7 + Math.sin(t * 0.4) * 1.6 - 2.4, wide ? 2.4 + pointer.y * 1.6 : 6, 3.4); cold.position.set(wide ? 8.4 : 4, -3.4, 2.2)
      lamp.intensity = 9 * (1 - fly * 0.7)
      rows.forEach((row, r) => {
        const n = row.items.length, side = r ? 1 : -1
        row.items.forEach((it, i) => {
          let size: number, x: number, y: number, z: number
          if (wide) { size = fit; x = side * 1.72 + it.x * size - (r ? 0 : row.width * size); y = -0.62; z = -1.1 }
          else { size = 7.5 * Math.min(aspect, 0.62) / row.width; x = it.x * size - row.width * size / 2; y = r ? -2.75 : 3.5; z = r ? 2.2 : -1.8 }
          const from = wide ? (r ? i : n - 1 - i) : Math.abs(i - (n - 1) / 2), dir = wide ? side : Math.sign(it.x - row.width / 2) || 1
          it.mesh.position.set(x + dir * fly * (2.5 + 2.6 * from), y + Math.sin(t * 0.5 + i * 0.9 + r * 2) * 0.03, z + fly * (9 + from))
          it.mesh.rotation.set(0, pointer.x * 0.12 - dir * 0.1 + dir * fly * 1.6, dir * fly * -0.25)
          it.mesh.scale.set(size, size * (wide ? TALL : 1.05), size)
        })
      })
    },
  }
}

/* ---------- 2 + 3: the globe ---------- */

export const PLACES = { turkey: [38.6, 27.4], hungary: [47.4, 19.2], america: [40.5, -75.6] } as const

function globe(): Prop {
  const group = new THREE.Group()
  group.add(new THREE.Mesh(new THREE.SphereGeometry(GLOBE_R * 0.985, 72, 48), new THREE.MeshBasicMaterial({ color: '#010205' })))
  const air = new THREE.Mesh(new THREE.SphereGeometry(GLOBE_R * 1.1, 64, 48), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, uniforms: { vis: { value: 0 } },
    vertexShader: `varying vec3 n, v; void main(){ vec4 m = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); v = normalize(m.xyz); gl_Position = projectionMatrix * m; }`,
    fragmentShader: `varying vec3 n, v; uniform float vis; void main(){ float f = pow(clamp(dot(n, v) * 2.1, 0., 1.), 4.5); gl_FragColor = vec4(vec3(.07, .17, .8) * f * vis * .5, 1.); }`,
  }))
  group.add(air)
  const pin = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2d8').multiplyScalar(2.4) })
  for (const [la, lo] of Object.values(PLACES)) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 8), pin), at = new THREE.Vector3(...latLon(la, lo, GLOBE_R + 0.25))
    m.position.copy(at); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), at.clone().normalize()); group.add(m)
  }
  const arcs = ([['turkey', 'hungary', 0.16], ['turkey', 'america', 0.34]] as const).map(([f, g, lift]) => {
    const a = new THREE.Vector3(...latLon(PLACES[f][0], PLACES[f][1], 1)), b = new THREE.Vector3(...latLon(PLACES[g][0], PLACES[g][1], 1)), w = a.angleTo(b)
    const pts = Array.from({ length: 65 }, (_, i) => {
      const t = i / 64
      return a.clone().multiplyScalar(Math.sin((1 - t) * w) / Math.sin(w)).add(b.clone().multiplyScalar(Math.sin(t * w) / Math.sin(w)))
        .multiplyScalar(GLOBE_R * (1.004 + Math.sin(Math.PI * t) * lift))
    })
    const u = { go: { value: 0 }, time: { value: 0 } }
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 128, 0.028, 8), new THREE.ShaderMaterial({
      uniforms: u, transparent: true,
      vertexShader: `varying float x; void main(){ x = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying float x; uniform float go, time; void main(){ if (x > go) discard; float head = exp(-(go - x) * 16.) * step(go, .995); float run = exp(-pow((fract(x - time * .22) - .5) * 14., 2.)); gl_FragColor = vec4(vec3(1., .74, .42) * (.75 + head * 3. + run * 1.6), 1.); }`,
    }))
    group.add(mesh)
    return u
  })
  return {
    group,
    update({ vis, t, scroll }) {
      ;(air.material as THREE.ShaderMaterial).uniforms.vis.value = vis
      arcs[0].go.value = smooth(1.98, 2.34, scroll); arcs[1].go.value = smooth(2.5, 3.08, scroll)
      arcs.forEach(a => (a.time.value = t))
    },
  }
}

/* ---------- RFID ---------- */

function rfid(a: PropAssets): Prop {
  const group = new THREE.Group(), tilt = new THREE.Group(), yr = year(a, '2019', 6.2, [0, 2.6, -8])
  tilt.rotation.set(...BEATS[stop('work')].tilt)
  const card = new THREE.Mesh(box(10.7, 9.1, 0.1, 0.05), new THREE.MeshPhysicalMaterial({ color: '#0a0604', roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4, transparent: true, opacity: 0.8, envMapIntensity: 0.35 }))
  card.position.z = -0.14
  const chip = new THREE.Group(), gold = metal('#ffc46b', 0.22, 1.4)
  chip.add(new THREE.Mesh(box(1.7, 1.15, 0.34, 0.05), gloss('#0b0c10', 0.35, 1)))
  const lid = new THREE.Mesh(box(0.7, 0.5, 0.05, 0.02), gold); lid.position.z = 0.19; chip.add(lid)
  for (let i = 0; i < 10; i++) for (const s of [-1, 1]) {
    const pin = new THREE.Mesh(box(0.09, 0.26, 0.06, 0.02), gold); pin.position.set((i - 4.5) * 0.16, s * 0.66, -0.06); chip.add(pin)
  }
  tilt.add(card, chip); group.add(tilt, yr.group)
  return {
    group,
    update({ p, vis, t, aspect }) {
      const e = ease(vis)
      card.scale.setScalar(Math.max(e, 0.001))
      chip.position.z = mix(7, 0.55, e) + Math.sin(t * 0.9) * 0.08 + p * 0.9; chip.rotation.set((1 - e) * 3, (1 - e) * 5, p * 0.2)
      yr.update(vis, p, aspect)
    },
  }
}

/* ---------- web3 ---------- */

function web3(a: PropAssets, spin: (k: number) => THREE.Quaternion): Prop {
  const group = new THREE.Group(), chain = new THREE.Group(), yr = year(a, '2020', 5.2, [-1.2, 1.2, -9], 0.25)
  const pts = Array.from({ length: 96 }, (_, i) => { const [x, y, z] = chainPoint(0, i / 96, 0, 0); return new THREE.Vector3(x + (CHAIN.links - 1) / 2 * CHAIN.pitch, y, z) })
  const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 110, CHAIN.tube * 0.97, 18, true)
  const links = new THREE.InstancedMesh(tube, metal('#8b93a8', 0.14, 1.35), CHAIN.links)
  chain.add(links); group.add(chain, yr.group)
  return {
    group,
    update({ p, vis, aspect }) {
      chain.quaternion.copy(spin(stop('web3')))
      for (let i = 0; i < CHAIN.links; i++) {
        const e = ease(clamp01(vis * 1.7 - Math.abs(i - 5.5) * 0.09))
        E.set(i * Math.PI / 2 + (1 - e) * 4, 0, (1 - e) * 1.2)
        M.compose(V.set((i - (CHAIN.links - 1) / 2) * CHAIN.pitch * mix(1.9, 1, e), 0, 0), Q.setFromEuler(E), S.setScalar(Math.max(e, 0.001)))
        links.setMatrixAt(i, M)
      }
      links.instanceMatrix.needsUpdate = true
      yr.update(vis, p, aspect)
    },
  }
}

/* ---------- Vodafone ---------- */

function broadband(a: PropAssets, spin: (k: number) => THREE.Quaternion): Prop {
  const group = new THREE.Group(), g = new THREE.Group(), yr = year(a, '2022', 6.2, [0, 1.4, -10])
  const steel = metal('#b9bcc6', 0.24, 1.2)
  const profile = [[0.72, -9], [0.72, -3.6], [1.02, -3.5], [1.02, -3.1], [0.86, -3.0], [0.86, -2.6], [1.02, -2.5], [1.02, -2.1], [0.74, -1.9], [0.66, -1.75]].map(([x, y]) => new THREE.Vector2(x, y))
  g.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 64), steel)); group.add(g, yr.group)
  return { group, update({ p, vis, aspect }) { g.quaternion.copy(spin(stop('vodafone'))); g.position.y = (1 - ease(vis)) * -6; yr.update(vis, p, aspect) } }
}

/* ---------- Altogic ---------- */

function backend(a: PropAssets, spin: (k: number) => THREE.Quaternion): Prop {
  const group = new THREE.Group(), g = new THREE.Group(), yr = year(a, '2023', 6.4, [0, 0.6, -11])
  const glass = new THREE.MeshPhysicalMaterial({ color: '#03110e', roughness: 0.14, clearcoat: 1, envMapIntensity: 0.9 })
  for (let d = 0; d < 4; d++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(3.06, 3.06, 1.1, 96), glass); m.position.y = 3.05 - d * 1.75 - 0.56; g.add(m) }
  const N = 90, records = new THREE.InstancedMesh(box(0.2, 0.12, 0.3, 0.02, 1), new THREE.MeshStandardMaterial({ color: '#0d3b31', emissive: '#22d9a4', emissiveIntensity: 0.62, roughness: 0.4 }), N)
  g.add(records); group.add(g, yr.group)
  return {
    group,
    update({ p, vis, t, aspect }) {
      g.quaternion.copy(spin(stop('altogic')))
      const e = ease(vis)
      for (let i = 0; i < N; i++) {
        // each record flies in and lands in the gap between two discs
        const f = (t * 0.13 + rnd(i)) % 1, rad = mix(5.3, 2.2, ease(f)), an = rnd(i + 50) * 6.283 + f * 2.4
        const y = 3.05 - Math.floor(rnd(i + 9) * 4) * 1.75 + 0.3 + (1 - f) * (rnd(i + 20) - 0.5) * 5
        E.set(0, -an, 0)
        M.compose(V.set(Math.cos(an) * rad, y, Math.sin(an) * rad), Q.setFromEuler(E), S.setScalar(Math.max(0.001, e * smooth(0, 0.15, f) * smooth(1, 0.85, f))))
        records.setMatrixAt(i, M)
      }
      records.instanceMatrix.needsUpdate = true
      yr.update(vis, p, aspect)
    },
  }
}

/* ---------- CrowdPass: a queue of cards at the reader ---------- */

function crowdpass(): Prop {
  const group = new THREE.Group(), reader = new THREE.Group()
  group.rotation.set(...BEATS[stop('crowdpass')].tilt)
  const body = new THREE.Mesh(box(4.1, 5.9, 0.7, 0.34, 6), new THREE.MeshPhysicalMaterial({ color: '#191c1e', roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.8 }))
  const edge = new THREE.Mesh(box(4.26, 6.06, 0.5, 0.25, 5), metal('#8f9585', 0.28, 1.1)); edge.position.z = -0.14
  const led = new THREE.MeshBasicMaterial({ color: '#ffffff' }), ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.075, 12, 96), led)
  ring.position.set(0, 0.75, 0.37)
  const sign = label(print(256, 256, x => tapSign(x, 128, 128, 84, '#cfd6c4')), 1.7, 1.7, 0.8); sign.position.set(0, 0.75, 0.365)
  const say = (text: string, color: string) => print(512, 128, x => { x.fillStyle = '#050604'; x.beginPath(); x.roundRect(0, 0, 512, 128, 18); x.fill(); x.fillStyle = color; x.font = `650 66px ${SANS}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 256, 68) })
  const wait = say('Tap your card', '#d5dbca'), come = say('Welcome', '#c8ff4a'), oled = label(wait, 2.9, 0.725); oled.position.set(0, -1.85, 0.365)
  reader.add(edge, body, ring, sign, oled); reader.position.set(WAVES.x + 0.4, WAVES.y - 0.75, 0); reader.rotation.y = -0.42
  group.add(reader)

  const kinds: [string, string, string][] = [['GUEST', '#c3c7b8', '#111'], ['CREW', '#ff6a2b', '#160700'], ['ARTIST', '#7c5cff', '#fff'], ['VIP', '#16181c', '#e4ff84'], ['PRESS', '#22b8c9', '#02181b']]
  const shape = box(3.3, 2.08, 0.09, 0.045, 3), plate = new THREE.PlaneGeometry(3.18, 1.96)
  const cards = kinds.map(([name, back, ink]) => {
    const g = new THREE.Group(), face = print(660, 408, x => {
      x.fillStyle = back; x.fillRect(0, 0, 660, 408); x.fillStyle = ink; x.textBaseline = 'alphabetic'
      x.font = `800 112px ${WIDE}`; x.fillText(name, 40, 352); x.font = `650 34px ${SANS}`; x.fillText('Admit one', 42, 74)
      tapSign(x, 590, 62, 32, ink)
    })
    g.add(new THREE.Mesh(shape, capped(gloss(back, 0.35, 0.7), 0.9)))
    for (const s of [1, -1]) { const m = new THREE.Mesh(plate, capped(new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.15, envMapIntensity: 0.6 }), 0.9)); m.position.z = s * 0.048; if (s < 0) m.rotation.y = Math.PI; g.add(m) }
    group.add(g)
    return g
  })
  const from = new THREE.Vector3(-2.5, -9.5, 6), mid = new THREE.Vector3(-1.6, -0.6, 5.4), hit = new THREE.Vector3(), out = new THREE.Vector3(7.5, 11, 5), ahead = new THREE.Vector3(), home = new THREE.Quaternion(), cold = new THREE.Color('#aab29c'), ok = new THREE.Color('#b6ff2e').multiplyScalar(1.9)
  return {
    group,
    update({ p, vis, t }) {
      const now = taps(t, p), e = ease(vis), since = (now + 0.12) % 1
      reader.scale.setScalar(Math.max(e, 0.001))
      hit.set(0, 0.75, 0.62).applyEuler(reader.rotation).add(reader.position)
      home.setFromEuler(reader.rotation); ahead.set(0, 0, 1).applyQuaternion(home)
      cards.forEach((g, i) => {
        // each card flies in, rests on the reader for a moment and makes room for the next
        const L = cards.length, a = ((now - i + 2) % L + L) % L - 2
        const near = smooth(-1.45, 0, a), gone = clamp01((a - 0.2) / 0.8) ** 1.4
        g.visible = a < 1.05 && a > -1.45 && e > 0.01
        V.copy(from).multiplyScalar((1 - near) ** 2).addScaledVector(mid, 2 * near * (1 - near)).addScaledVector(hit, near * near)
        g.position.copy(V).lerp(out, gone).addScaledVector(ahead, Math.sin(Math.PI * Math.sqrt(gone)) * 1.6)
        E.set((1 - near) * 1.3 - gone * 2.2, (1 - near) * -2.4 + gone * 2.6, (1 - near) * 0.9 - gone * 0.8)
        g.quaternion.setFromEuler(E).premultiply(home); g.scale.setScalar(Math.max(0.001, e * (1 - smooth(0.8, 1, gone))))
      })
      const yes = since < 0.55 ? 1 : 1 - smooth(0.55, 0.7, since)
      led.color.copy(cold).multiplyScalar(0.55 + 0.25 * Math.sin(t * 3)).lerp(ok, yes)
      ;(oled.material as THREE.MeshBasicMaterial).map = yes > 0.5 ? come : wait
    },
  }
}

/* ---------- Caesars: a roulette wheel ---------- */

/** How far the middle of the wheel has turned; the lines turn with it. */
export const wheelTurn = (t: number) => t * 0.32
const POCKETS = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]

function caesars(a: PropAssets): Prop {
  const group = new THREE.Group(), g = new THREE.Group(), rotor = new THREE.Group(), { pockets: N, inner, outer, rim } = WHEEL, seg = Math.PI * 2 / N
  g.rotation.set(...BEATS[stop('caesars')].tilt); g.add(rotor); group.add(g)
  const turned = (pts: [number, number][], m: THREE.Material, n = 96) => new THREE.Mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n), m)
  const slope = (r0: number, r1: number, drop = 0) => Array.from({ length: 20 }, (_, i): [number, number] => { const r = mix(r0, r1, i / 19); return [r, wheelY(r) - drop] })
  const gold = capped(metal('#ffc766', 0.24, 1.1), 1.15), wood = capped(new THREE.MeshPhysicalMaterial({ color: '#3a1005', roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3, envMapIntensity: 0.5, side: THREE.DoubleSide }), 0.5)
  const top = wheelY(rim)
  g.add(turned([...slope(outer, rim), [rim + 0.15, top + 0.08], [rim + 0.5, top], [rim + 0.55, top - 0.5], [rim - 1.2, -1.3], [0.5, -1.4]], wood, 128))
  g.add(new THREE.Mesh(new THREE.TorusGeometry(rim + 0.28, 0.07, 10, 128).rotateX(Math.PI / 2).translate(0, top + 0.07, 0), gold))
  for (let i = 0; i < 8; i++) { const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.2).scale(i % 2 ? 1.5 : 0.6, 0.35, i % 2 ? 0.6 : 1.5), gold), an = i * Math.PI / 4, q = 5.55; d.position.set(Math.cos(an) * q, wheelY(q) + 0.05, Math.sin(an) * q); d.rotation.y = -an; g.add(d) }
  rotor.add(turned(slope(0.3, inner, 0.01), capped(new THREE.MeshPhysicalMaterial({ color: '#4a1606', roughness: 0.5, envMapIntensity: 0.4, side: THREE.DoubleSide }), 0.45)))
  // the pockets and their numbers
  const size = a.small ? 1024 : 2048, px = size / 2 / outer, face = print(size, size, x => {
    x.translate(size / 2, size / 2)
    POCKETS.forEach((num, i) => {
      const c = num === 0 ? '#0d7a3c' : [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(num) ? '#b3120f' : '#0b0b0e'
      x.fillStyle = c; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, outer * px, (i - 0.5) * seg, (i + 0.5) * seg); x.fill()
      x.save(); x.rotate(i * seg); x.translate(3.92 * px, 0); x.rotate(Math.PI / 2); x.fillStyle = '#fff'; x.font = `800 ${0.43 * px}px ${WIDE}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(num), 0, 0); x.restore()
    })
    x.fillStyle = 'rgb(0 0 0 / 0.42)'; x.beginPath(); x.arc(0, 0, 3.46 * px, 0, 7); x.fill()
  })
  const disc = new THREE.Mesh(new THREE.RingGeometry(inner - 0.02, outer, 128).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ map: face, roughness: 0.4, clearcoat: 0.7, envMapIntensity: 0.45 }))
  disc.position.y = 0; rotor.add(disc)
  rotor.add(turned([[0, 2.5], [0.16, 2.42], [0.2, 2.2], [0.09, 2.02], [0.13, 1.8], [0.3, 1.62], [0.17, 1.4], [0.24, 1.12], [0.62, 0.98], [0.66, 0.86], [0.3, 0.84]], gold, 48))
  for (let i = 0; i < 4; i++) { const arm = new THREE.Group(), bar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 1.05, 12).rotateZ(Math.PI / 2).translate(0.62, 1.62, 0), gold), knob = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14).translate(1.2, 1.62, 0), gold); arm.add(bar, knob); arm.rotation.y = i * Math.PI / 2; rotor.add(arm) }
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.2, 28, 20), new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.12, clearcoat: 1, envMapIntensity: 1.1 })); g.add(ball)
  // chips in stacks around the bowl
  const towers: [number, number, number, string][] = [[2.2, 8.9, 11, '#b3120f'], [1.98, 9.1, 6, '#17181d'], [2.14, 10.5, 15, '#c98a22'], [1.2, 9.0, 8, '#1b45b8'], [1.38, 9.9, 4, '#b3120f'], [3.6, 9.5, 13, '#17181d'], [3.95, 9.3, 8, '#0d7a3c'], [-0.7, 9.6, 12, '#b3120f']]
  const chips = towers.flatMap(([an, q, n, c], k) => Array.from({ length: n }, (_, i) => ({ x: Math.cos(an) * q + (rnd(k * 20 + i) - 0.5) * 0.09, z: Math.sin(an) * q + (rnd(k * 31 + i) - 0.5) * 0.09, y: -1.25 + i * 0.225, a: rnd(k * 9 + i) * 6.28, c: new THREE.Color(c), lag: k * 0.05 + i * 0.022 })))
  const chipG = new THREE.LatheGeometry([[0, 0.085], [0.62, 0.085], [0.64, 0.1], [0.78, 0.1], [0.82, 0.07], [0.82, -0.07], [0.78, -0.1], [0, -0.1]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 40)
  const marks = mergeGeometries(Array.from({ length: 6 }, (_, i) => new THREE.BoxGeometry(0.2, 0.206, 0.3).translate(0.73, 0, 0).rotateY(i * Math.PI / 3)))
  const plain = new THREE.InstancedMesh(chipG, new THREE.MeshPhysicalMaterial({ roughness: 0.45, clearcoat: 0.3, envMapIntensity: 0.6 }), chips.length), white = new THREE.InstancedMesh(marks, new THREE.MeshStandardMaterial({ color: '#b9b2a2', roughness: 0.6, envMapIntensity: 0.4 }), chips.length)
  chips.forEach((c, i) => plain.setColorAt(i, c.c)); plain.frustumCulled = white.frustumCulled = false; g.add(plain, white)
  let at = 0
  return {
    group,
    update({ p, vis, t, dt }) {
      const e = ease(vis), turn = wheelTurn(t), fall = smooth(0.1, 0.4, p)
      g.scale.setScalar(Math.max(e, 0.001)); rotor.rotation.y = -turn
      // the ball runs against the wheel; scrolling lets it drop into a pocket, and from there it rides along
      at += dt * mix(-2.5, 0.32, smooth(0, 0.8, fall))
      const held = smooth(0.85, 1, fall), rel = (at - turn) / seg
      at += (Math.round(rel) - rel) * seg * held * (1 - Math.exp(-dt * 7))
      const q = mix(6.15, 3.1, fall), hop = Math.abs(Math.sin(fall * 15)) * 0.9 * smooth(0.25, 0.5, fall) * (1 - fall) * 1.6
      ball.position.set(Math.cos(at) * q, Math.max(wheelY(q), 0) + 0.2 + hop, Math.sin(at) * q)
      chips.forEach((c, i) => {
        const d = ease(clamp01(vis * 1.9 - 0.3 - c.lag))
        M.compose(V.set(c.x, mix(14, c.y, d), c.z), Q.setFromEuler(E.set((1 - d) * 5, c.a, (1 - d) * 3)), S.setScalar(Math.max(d, 0.001)))
        plain.setMatrixAt(i, M); white.setMatrixAt(i, M)
      })
      plain.instanceMatrix.needsUpdate = white.instanceMatrix.needsUpdate = true
    },
  }
}

/* ---------- monody ---------- */

function monody(a: PropAssets): Prop {
  const group = new THREE.Group(), sc = screen(a.screens.monody, 11.5, 0.95)
  sc.mesh.position.set(1.4, 5, -12); sc.mesh.rotation.set(0.04, -0.1, 0)
  const N = 16, notes = new THREE.InstancedMesh(box(1.15, 0.28, 1.35, 0.05, 2), new THREE.MeshStandardMaterial({ color: '#ff5a1c', emissive: '#ff3d08', emissiveIntensity: 0.55, roughness: 0.3 }), N)
  const head = new THREE.Mesh(new THREE.BoxGeometry(26, 0.03, 0.05), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe2cc').multiplyScalar(1.8) }))
  head.position.set(0, 0.02, 10); group.add(sc.mesh, notes, head)
  return {
    group,
    update({ p, vis, t }) {
      const step = t * 2.0667 * 2, now = Math.floor(step), e = ease(vis)
      for (let i = 0; i < N; i++) {
        const s = now - i, x = a.notes[((s % 32) + 32) % 32], age = (step - s) / (2.0667 * 2), z = 10 - age / 0.14
        const show = x > -50 ? e * smooth(-10.5, -6, z) * smooth(0, 0.05, age) : 0
        M.compose(V.set(x, 3.5 + Math.exp(-age * 9) * 0.5, z), Q.identity(), S.set(show || 0.0001, show || 0.0001, show || 0.0001))
        notes.setMatrixAt(i, M)
      }
      notes.instanceMatrix.needsUpdate = true
      head.scale.x = Math.max(e, 0.001); sc.u.open.value = smooth(0.35, 1, vis); sc.mesh.position.y = 5 + p * 0.5
    },
  }
}

/* ---------- marji ---------- */

function marji(a: PropAssets): Prop {
  const group = new THREE.Group(), sc = screen(a.screens.marji, 9.6, 0.5)
  sc.mesh.position.set(-1.6, 3, -9); sc.mesh.rotation.set(-0.2, 0.16, 0)
  const lathe = (pts: number[][], m: THREE.Material) => new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(40), 48), m)
  const tomato = () => {
    const g = new THREE.Group(); g.add(lathe([[0, -0.78], [0.5, -0.72], [0.95, -0.2], [0.92, 0.32], [0.55, 0.66], [0.2, 0.62], [0, 0.5]], gloss('#d91a10', 0.2)))
    const leaf = new THREE.Shape(); leaf.moveTo(0, 0); leaf.quadraticCurveTo(0.26, 0.16, 0, 0.44); leaf.quadraticCurveTo(-0.26, 0.16, 0, 0)
    const lg = new THREE.ShapeGeometry(leaf, 6), lm = new THREE.MeshStandardMaterial({ color: '#3f8f2c', side: THREE.DoubleSide, roughness: 0.6 })
    for (let i = 0; i < 5; i++) { const h = new THREE.Group(), m = new THREE.Mesh(lg, lm); m.rotation.x = 1.62; h.rotation.y = i * 1.2566; h.position.y = 0.62; h.add(m); g.add(h) }
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.4, 8), lm); st.position.y = 0.76; st.rotation.z = 0.25; g.add(st); return g
  }
  const lemon = () => lathe([[0, -1.12], [0.16, -1.0], [0.3, -0.84], [0.72, -0.42], [0.82, 0.05], [0.68, 0.5], [0.28, 0.84], [0.15, 0.98], [0, 1.06]], gloss('#f5c211', 0.42))
  const olive = () => { const g = new THREE.Group(); g.add(lathe([[0.13, -0.62], [0.36, -0.42], [0.46, 0], [0.36, 0.42], [0.13, 0.6]], gloss('#6d8a1e', 0.22))); const c = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), gloss('#c8281a')); c.position.y = 0.55; g.add(c); return g }
  const mushroom = () => { const g = new THREE.Group(); g.add(lathe([[0, 0.62], [0.5, 0.52], [0.86, 0.16], [0.9, -0.1], [0.7, -0.2], [0.3, -0.12]], gloss('#d8b48a', 0.5, 0.5)), lathe([[0.3, -0.12], [0.24, -0.5], [0.34, -0.92], [0, -0.96]], gloss('#efe2cc', 0.6, 0.5))); return g }
  const carrot = () => { const g = new THREE.Group(); g.add(lathe([[0, -1.5], [0.08, -1.36], [0.24, -0.5], [0.36, 0.4], [0.3, 0.66], [0, 0.7]], gloss('#ee6a12', 0.45))); const gm = new THREE.MeshStandardMaterial({ color: '#4fa235', roughness: 0.6 }); for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.95, 6), gm); s.position.set(Math.cos(i * 1.26) * 0.12, 1.08, Math.sin(i * 1.26) * 0.12); s.rotation.set(Math.sin(i * 1.26) * 0.3, 0, -Math.cos(i * 1.26) * 0.3); g.add(s) } return g }
  const items = [tomato(), lemon(), mushroom(), carrot(), tomato(), olive(), olive()].map((g, i) => { group.add(g); return { g, a: i * 0.8976, r: i % 2 ? 3.4 : 2.1, y: 1.7 + rnd(i) * 1.5, s: i === 4 ? 0.62 : 0.86 } })
  group.add(sc.mesh)
  return {
    group,
    update({ p, vis, t }) {
      items.forEach((o, i) => {
        // they rain in from above, then hover over the plate
        const e = ease(clamp01(vis * 1.9 - i * 0.13)), an = o.a + t * 0.16 + p * 0.8
        o.g.position.set(Math.cos(an) * o.r, mix(13 + i, o.y + Math.sin(t * 0.8 + i * 2) * 0.22, e), Math.sin(an) * o.r)
        o.g.rotation.set(t * 0.22 + i + (1 - e) * 4, t * 0.3 + i * 2, 0.35 * Math.sin(t * 0.4 + i)); o.g.scale.setScalar(o.s)
      })
      sc.u.open.value = smooth(0.35, 1, vis); sc.mesh.position.y = 3 + p * 0.5
    },
  }
}

/* ---------- AppDrift: a store search, and one app that climbs it ---------- */

function appdrift(a: PropAssets): Prop {
  const group = new THREE.Group(), g = new THREE.Group(), { w, h, r, d } = PHONE
  g.rotation.set(...BEATS[stop('appdrift')].tilt); group.add(g)
  g.add(new THREE.Mesh(box(w, h, d, 0.24, 6), metal('#3b2d27', 0.3, 0.9)))
  const glass = new THREE.Shape(), gx = w / 2 - 0.14, gy = h / 2 - 0.14, gr = r - 0.3
  glass.moveTo(-gx + gr, -gy); glass.lineTo(gx - gr, -gy); glass.absarc(gx - gr, -gy + gr, gr, -Math.PI / 2, 0, false); glass.lineTo(gx, gy - gr); glass.absarc(gx - gr, gy - gr, gr, 0, Math.PI / 2, false)
  glass.lineTo(-gx + gr, gy); glass.absarc(-gx + gr, gy - gr, gr, Math.PI / 2, Math.PI, false); glass.lineTo(-gx, -gy + gr); glass.absarc(-gx + gr, -gy + gr, gr, Math.PI, Math.PI * 1.5, false)
  const front = new THREE.Mesh(new THREE.ShapeGeometry(glass, 12), new THREE.MeshBasicMaterial({ color: '#08080b' })); front.position.z = d / 2 + 0.01; g.add(front)
  const field = label(print(900, 300, x => {
    x.fillStyle = '#fff'; x.font = `750 82px ${SANS}`; x.textBaseline = 'middle'; x.fillText('Search', 8, 62)
    x.fillStyle = '#25262d'; x.beginPath(); x.roundRect(0, 138, 900, 140, 42); x.fill()
    x.strokeStyle = '#9a9ca6'; x.lineWidth = 11; x.beginPath(); x.arc(74, 202, 27, 0, 7); x.moveTo(94, 222); x.lineTo(116, 244); x.stroke()
    x.fillStyle = '#f3f3f5'; x.font = `600 62px ${SANS}`; x.fillText('habit tracker', 150, 212)
  }), 4.5, 1.5, 0.82); field.position.set(0, h / 2 - 1.35, d / 2 + 0.03); g.add(field)
  const SLOT = 1.42, top = h / 2 - 3.05, slotY = (n: number) => top - (n - 1) * SLOT
  for (let n = 1; n <= 5; n++) { const m = label(print(128, 128, x => { x.fillStyle = '#c9cad2'; x.font = `800 84px ${WIDE}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(n), 64, 70) }), 0.62, 0.62, 0.75); m.position.set(-w / 2 + 0.56, slotY(n), d / 2 + 0.03); g.add(m) }
  const row = (icon: string, mark: (x: CanvasRenderingContext2D) => void, name: string | null, back: string, ink: string) => {
    const m = new THREE.Group(), slab = new THREE.Mesh(box(3.95, 1.2, 0.16, 0.07, 4), gloss(back, 0.4, 0.55)), f = label(print(1000, 300, x => {
      x.fillStyle = icon; x.beginPath(); x.roundRect(40, 50, 200, 200, 48); x.fill(); x.save(); x.translate(140, 150); x.fillStyle = x.strokeStyle = '#fff'; x.lineWidth = 20; x.lineCap = x.lineJoin = 'round'; mark(x); x.restore()
      x.fillStyle = ink; x.textBaseline = 'middle'
      if (name) { x.font = `800 92px ${WIDE}`; x.fillText(name, 286, 120); x.font = `600 50px ${SANS}`; x.fillText('Habit tracker', 290, 204) }
      else { x.globalAlpha = 0.55; x.beginPath(); x.roundRect(290, 92, 330, 40, 20); x.fill(); x.globalAlpha = 0.28; x.beginPath(); x.roundRect(290, 168, 230, 30, 15); x.fill(); x.globalAlpha = 1; x.fillStyle = '#31333d'; x.beginPath(); x.roundRect(760, 100, 190, 100, 50); x.fill(); x.fillStyle = '#8fb4ff'; x.font = `700 52px ${SANS}`; x.textAlign = 'center'; x.fillText('Get', 855, 153) }
    }), 3.95, 1.185, name ? 1 : 0.8); f.position.z = 0.085; m.add(slab, f); g.add(m); return m
  }
  const line = (pts: number[][]) => (x: CanvasRenderingContext2D) => { x.beginPath(); pts.forEach(([u, v], i) => (i ? x.lineTo(u, v) : x.moveTo(u, v))); x.stroke() }, dot = (x: CanvasRenderingContext2D) => { x.beginPath(); x.arc(0, 0, 50, 0, 7); x.stroke(); x.beginPath(); x.arc(0, 0, 14, 0, 7); x.fill() }
  const others = [row('#3a6bff', line([[-46, 4], [-12, 38], [48, -34]]), null, '#15161c', '#fff'), row('#19a982', dot, null, '#15161c', '#fff'), row('#8f5bff', x => { line([[-44, 40], [-44, 6]])(x); line([[0, 40], [0, -18]])(x); line([[44, 40], [44, -42]])(x) }, null, '#15161c', '#fff'), row('#e0468f', line([[0, -50], [0, 0], [38, 24]]), null, '#15161c', '#fff')]
  const mine = row('#1c0d06', line([[-48, 34], [-12, -4], [12, 18], [48, -36]]), 'Your app', '#ff8a5c', '#1c0d06')
  // the rank again, as large as the phone allows
  const digits = letters(new Font(a.glyphs.year), '12345', 3.7, 0.6, capped(new THREE.MeshStandardMaterial({ color: '#ff8a5c', metalness: 0.15, roughness: 0.5, envMapIntensity: 0.45 }), 0.75)).items.map(i => i.mesh), big = new THREE.Group()
  digits.forEach(m => big.add(m)); g.add(big)
  return {
    group,
    update({ p, vis, t, aspect }) {
      const e = ease(vis), q = 5 - 4 * ease(clamp01((p - 0.06) / 0.36)), z = d / 2 + 0.16, tall = aspect < 1
      g.position.y = (1 - e) * -9; g.rotation.y = BEATS[stop('appdrift')].tilt[1] + (1 - e) * 2.6 + Math.sin(t * 0.5) * 0.03
      const moving = Math.sin(Math.PI * clamp01((5 - q) / 4))
      mine.position.set(0.44, slotY(q), z + 0.55 + moving * 0.9); mine.scale.setScalar(1.1 + moving * 0.08); mine.rotation.set(moving * 0.12, -moving * 0.1, 0)
      // whoever is passed moves one place down
      others.forEach((m, i) => { const k = smooth(i + 1.95, i + 1.05, q); m.position.set(0.44, slotY(i + 1 + k), z - Math.sin(Math.PI * k) * 0.06); m.scale.setScalar(1 - Math.sin(Math.PI * k) * 0.05) })
      big.position.set(tall ? 4.1 : 4.9, tall ? -4.2 : -1.3, tall ? 0.6 : -0.4); big.scale.setScalar((tall ? 0.66 : 1) * Math.max(e, 0.001))
      digits.forEach((m, i) => { const away = q - (i + 1), k = clamp01(1 - Math.abs(away) * 1.7); m.visible = k > 0.01; m.position.set(0, away * -2.6, 0); m.rotation.x = away * 2; m.scale.setScalar(Math.max(k, 0.001)) })
    },
  }
}

/* ---------- TomeScout ---------- */

function tomescout(a: PropAssets): Prop {
  const group = new THREE.Group(), tilt = new THREE.Group(), sc = screen(a.screens.tomescout, 9.4, 0.48)
  tilt.rotation.set(...BEATS[stop('tomescout')].tilt)
  sc.mesh.position.set(-0.6, 2.6, -9.5); sc.mesh.rotation.set(-0.24, 0.12, 0)
  const cloth = gloss('#1c39c8', 0.5, 0.7), paper = new THREE.MeshStandardMaterial({ color: '#11131c', roughness: 0.75, envMapIntensity: 0.5 })
  const halves = [-1, 1].map(s => {
    const h = new THREE.Group(), cover = new THREE.Mesh(box(4.75, 0.14, 6.7, 0.05), cloth), block = new THREE.Mesh(box(4.45, 0.3, 6.3, 0.05), paper)
    cover.position.set(s * 2.38, -0.36, 0); block.position.set(s * 2.24, -0.16, 0); h.add(cover, block); tilt.add(h); return { h, s }
  })
  const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 6.7, 24, 1, false, Math.PI / 2, Math.PI), cloth); spine.rotation.x = Math.PI / 2; spine.position.y = -0.34; tilt.add(spine)
  group.add(tilt, sc.mesh)
  return { group, update({ p, vis }) { const e = ease(vis); halves.forEach(({ h, s }) => { h.rotation.z = s * (1 - e) * 1.5 }); tilt.scale.setScalar(Math.max(e, 0.001)); sc.u.open.value = smooth(0.35, 1, vis); sc.mesh.position.y = 2.6 + p * 0.5 } }
}

/* ---------- pullup ---------- */

function pullup(a: PropAssets): Prop {
  const group = new THREE.Group(), sc = screen(a.screens.pullup, 12.5, 1.0)
  sc.mesh.position.set(0, 0.6, -8.4)
  // mirror ball
  const ball = new THREE.Group(), R = 1.35, tiles: THREE.Matrix4[] = []
  for (let i = 0; i < 22; i++) {
    const la = (i + 0.5) / 22 * Math.PI - Math.PI / 2, n = Math.max(3, Math.round(Math.cos(la) * 44))
    for (let j = 0; j < n; j++) {
      const lo = j / n * Math.PI * 2; V.set(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo))
      Q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V); tiles.push(new THREE.Matrix4().compose(V.clone().multiplyScalar(R), Q, new THREE.Vector3(1, 1, 1)))
    }
  }
  const mirrors = new THREE.InstancedMesh(new THREE.BoxGeometry(0.172, 0.172, 0.03), capped(metal('#ffffff', 0.05, 1.5), 2.2), tiles.length)
  tiles.forEach((m, i) => mirrors.setMatrixAt(i, m))
  ball.add(mirrors, new THREE.Mesh(new THREE.SphereGeometry(R * 0.985, 32, 24), new THREE.MeshBasicMaterial({ color: '#050507' })))
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 8), metal('#777')); rod.position.y = 5; ball.add(rod)
  // truss
  const steel = metal('#5a6070', 0.35, 0.8), bars: THREE.BufferGeometry[] = []
  for (const [y, z] of [[5.9, -6], [6.6, -6], [6.25, -5.4]]) bars.push(new THREE.CylinderGeometry(0.05, 0.05, 24, 6).rotateZ(Math.PI / 2).translate(0, y, z))
  for (let i = -15; i < 15; i++) bars.push(new THREE.CylinderGeometry(0.03, 0.03, 1.06, 5).rotateZ(i % 2 ? 0.85 : -0.85).translate(i * 0.8 + 0.4, 6.25, -6))
  group.add(new THREE.Mesh(mergeGeometries(bars), steel))
  // speakers
  const cab = gloss('#0c0d11', 0.55, 0.7), cone = new THREE.MeshStandardMaterial({ color: '#6b7080', metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide, envMapIntensity: 0.7 }), cabG = box(2.5, 2.1, 1.8, 0.06), coneG = new THREE.LatheGeometry([[0.06, 0.02], [0.24, 0.16], [0.28, 0.02], [0.78, 0.24], [0.9, 0.3], [0.98, 0.22]].map(([x, y]) => new THREE.Vector2(x, y)), 40).rotateX(Math.PI / 2)
  const cones: THREE.Mesh[] = []
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const c = new THREE.Mesh(cabG, cab), k = new THREE.Mesh(coneG, cone); c.position.set(s * 9.2, -4.4 + i * 2.14, -4.4); c.rotation.y = -s * 0.28; k.position.z = 0.92; c.add(k); cones.push(k); group.add(c)
  }
  // the crowd, arms up
  const arm = (s: number) => mergeGeometries([new THREE.CapsuleGeometry(0.062, 0.28, 3, 7).rotateZ(-s * 0.75).translate(s * 0.4, 0.5, 0), new THREE.CylinderGeometry(0.03, 0.056, 0.4, 7).rotateZ(s * 0.16).translate(s * 0.49, 0.78, 0), new THREE.SphereGeometry(0.058, 8, 6).scale(0.8, 1.3, 0.45).translate(s * 0.45, 1.03, 0)])
  const body = [new THREE.LatheGeometry([[0, 0.62], [0.07, 0.6], [0.09, 0.5], [0.3, 0.44], [0.34, 0.33], [0.26, -0.1], [0.19, -0.5], [0.21, -0.8]].map(([x, y]) => new THREE.Vector2(x, y)), 14).scale(1.15, 1, 0.62), new THREE.SphereGeometry(0.128, 14, 12).scale(0.86, 1.16, 1).translate(0, 0.75, 0), new THREE.SphereGeometry(0.142, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.9, 1.08, 1.02).translate(0, 0.79, 0.01)]
  const N = a.small ? 130 : 300, skin = new THREE.MeshStandardMaterial({ color: '#07070b', roughness: 0.5, envMapIntensity: 0.03 })
  const crowd = [mergeGeometries(body), mergeGeometries([...body, arm(1)]), mergeGeometries([...body, arm(1), arm(-1)])].map(g => new THREE.InstancedMesh(g, skin, Math.ceil(N / 3)))
  crowd.forEach(m => { m.frustumCulled = false; group.add(m) })
  const lamps = ([['#ff2a1c', -6.5, 3.2], ['#2f5bff', 6.5, 3.2], ['#ffd9c8', -3.5, 2.4]] as const).map(([c, x, y]) => { const l = new THREE.PointLight(c, 0, 0, 1.1); l.position.set(x, y, -6.5); group.add(l); return l })
  group.add(ball, sc.mesh)
  return {
    group,
    update({ p, vis, t }) {
      const beat = t * 2.0667, hit = Math.exp(-5 * (beat % 1)), e = ease(vis)
      ball.position.set(0.4, mix(12, 4.15, e), 0.5); ball.rotation.y = t * 0.35
      cones.forEach(c => c.position.setZ(0.92 + hit * 0.09))
      lamps.forEach((l, i) => { l.intensity = e * (i === 2 ? 5 + 12 * hit : 70 + 60 * hit) })
      for (let i = 0; i < N; i++) {
        const row = Math.floor(rnd(i) * 11), x = (rnd(i + 700) - 0.5) * 22, z = -2.8 + row * 0.98 + rnd(i + 80) * 0.5
        const ph = rnd(i + 31) * 0.35, hop = Math.abs(Math.sin((beat + ph) * Math.PI)) * (0.12 + 0.2 * rnd(i + 5))
        E.set(0, (rnd(i + 44) - 0.5) * 0.9 + Math.PI, Math.sin((beat * 0.5 + ph) * Math.PI) * 0.09)
        M.compose(V.set(x, -5.2 + hop * e - (1 - e) * 4, z), Q.setFromEuler(E), S.setScalar(1.25 + rnd(i + 12) * 0.3))
        crowd[i % 3].setMatrixAt(Math.floor(i / 3), M)
      }
      crowd.forEach(m => (m.instanceMatrix.needsUpdate = true))
      sc.u.open.value = smooth(0.35, 1, vis); sc.mesh.position.y = 0.6 + p * 0.3
    },
  }
}

/* ---------- skills, a pile you can push around ---------- */

function skills(a: PropAssets): Prop {
  const group = new THREE.Group(), copies = a.small ? 1 : 2, r = a.small ? 1.02 : 0.98
  const geo = box(1.42, 1.42, 1.42, 0.2, 5)
  const bodies = Array.from({ length: a.skills.length * copies }, (_, i) => {
    const s = i < a.skills.length ? 1 : 0.62 + 0.22 * rnd(i)
    const mat = new THREE.MeshPhysicalMaterial({ map: a.skills[i % a.skills.length], color: '#c4c4c4', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.85 })
    const mesh = new THREE.Mesh(geo, mat); mesh.scale.setScalar(s); group.add(mesh)
    const an = i * 2.4, q = 13 + rnd(i) * 6
    return { mesh, r: r * s, x: new THREE.Vector3(Math.cos(an) * q, (rnd(i + 5) - 0.5) * 16, Math.sin(an) * q * 0.5), v: new THREE.Vector3(), w: new THREE.Vector3(rnd(i) - 0.5, rnd(i + 1) - 0.5, rnd(i + 2) - 0.5).multiplyScalar(2) }
  })
  const pt = new THREE.Vector3(), last = new THREE.Vector3(), pv = new THREE.Vector3(), d = new THREE.Vector3(), plane = new THREE.Plane(), local = new THREE.Ray(), inv = new THREE.Matrix4()
  bodies.forEach(({ mesh }, i) => mesh.quaternion.setFromEuler(E.set(rnd(i) * 1.2 - 0.6, rnd(i + 7) * 1.4 - 0.7, rnd(i + 3) * 0.6 - 0.3)))
  return {
    group,
    update({ vis, dt, t, ray }) {
      const h = Math.min(dt, 1 / 30), pull = 9 * ease(vis)
      group.updateMatrixWorld()
      local.copy(ray).applyMatrix4(inv.copy(group.matrixWorld).invert())
      plane.setFromNormalAndCoplanarPoint(d.copy(local.direction).negate(), V.set(0, 0, 0))
      if (local.intersectPlane(plane, pt)) { pv.copy(pt).sub(last).divideScalar(Math.max(h, 0.001)).clampLength(0, 30); last.copy(pt) }
      for (const b of bodies) {
        d.copy(b.x).multiplyScalar(-1); d.z *= 1.5
        b.v.addScaledVector(d, pull * h * 0.55).multiplyScalar(Math.exp(-1.5 * h))
        d.copy(b.x).sub(pt); const dist = d.length(), reach = b.r + 1.35
        if (dist < reach && dist > 0.001) { d.divideScalar(dist); b.v.addScaledVector(d, (reach - dist) * 60 * h).addScaledVector(pv, 0.05); b.w.x += pv.y * 0.02; b.w.y += pv.x * 0.02 }
        b.x.addScaledVector(b.v, h)
      }
      for (let k = 0; k < 3; k++) for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
        const A = bodies[i], B = bodies[j], min = A.r + B.r, q = d.copy(B.x).sub(A.x).lengthSq()
        if (q >= min * min || q === 0) continue
        const l = Math.sqrt(q), push = (min - l) / 2; d.divideScalar(l)
        A.x.addScaledVector(d, -push); B.x.addScaledVector(d, push)
        const rel = V.copy(B.v).sub(A.v).dot(d)
        if (rel < 0) { A.v.addScaledVector(d, rel * 0.62); B.v.addScaledVector(d, -rel * 0.62); V.crossVectors(d, B.v).multiplyScalar(0.12); A.w.add(V); B.w.sub(V) }
      }
      bodies.forEach((b, i) => {
        b.w.multiplyScalar(Math.exp(-0.7 * h)).clampLength(0.12, 4)
        const a_ = b.w.length(); Q.setFromAxisAngle(V.copy(b.w).divideScalar(a_), a_ * h); b.mesh.quaternion.premultiply(Q)
        b.mesh.position.copy(b.x); b.mesh.position.y += Math.sin(t * 0.7 + i) * 0.05
      })
    },
  }
}

export function buildProps(a: PropAssets, spin: (k: number) => THREE.Quaternion): Map<number, () => Prop> {
  const at: Record<string, () => Prop> = {
    top: () => hero(a), about: globe, work: () => rfid(a), web3: () => web3(a, spin), vodafone: () => broadband(a, spin), altogic: () => backend(a, spin),
    crowdpass, caesars: () => caesars(a), projects: () => monody(a), marji: () => marji(a), appdrift: () => appdrift(a), tomescout: () => tomescout(a), pullup: () => pullup(a), skills: () => skills(a),
  }
  return new Map(Object.entries(at).map(([id, make]) => [stop(id), make]))
}
