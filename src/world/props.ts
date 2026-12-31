import * as THREE from 'three'
import { Font } from 'three/addons/loaders/FontLoader.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BEATS, clamp01, ease, mix, smooth } from './beats'
import { CHAIN, chainPoint, FACE, faceX, faceY, faceZ, GLOBE_R, latLon, ROWS, type Bitmap } from './forms'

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
  ranks: () => Float32Array
  cols: number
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

/* ---------- 0: the name around the head ---------- */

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

  const mat = capped(new THREE.MeshStandardMaterial({ color: '#b9c4dc', metalness: 0.88, roughness: 0.27, envMapIntensity: 1.05 }), a.small ? 1.05 : 1.4)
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

/* ---------- 4: RFID ---------- */

function rfid(a: PropAssets): Prop {
  const group = new THREE.Group(), tilt = new THREE.Group(), yr = year(a, '2019', 6.2, [0, 2.6, -8])
  tilt.rotation.set(...BEATS[4].tilt)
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

/* ---------- 5: web3 ---------- */

function web3(a: PropAssets, spin: (k: number) => THREE.Quaternion): Prop {
  const group = new THREE.Group(), chain = new THREE.Group(), yr = year(a, '2020', 5.2, [-1.2, 1.2, -9], 0.25)
  const pts = Array.from({ length: 96 }, (_, i) => { const [x, y, z] = chainPoint(0, i / 96, 0, 0); return new THREE.Vector3(x + (CHAIN.links - 1) / 2 * CHAIN.pitch, y, z) })
  const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 110, CHAIN.tube * 0.97, 18, true)
  const links = new THREE.InstancedMesh(tube, metal('#8b93a8', 0.14, 1.35), CHAIN.links)
  chain.add(links); group.add(chain, yr.group)
  return {
    group,
    update({ p, vis, aspect }) {
      chain.quaternion.copy(spin(5))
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

/* ---------- 6: Vodafone ---------- */

function broadband(a: PropAssets, spin: (k: number) => THREE.Quaternion): Prop {
  const group = new THREE.Group(), g = new THREE.Group(), yr = year(a, '2022', 6.2, [0, 1.4, -10])
  const steel = metal('#b9bcc6', 0.24, 1.2)
  const profile = [[0.72, -9], [0.72, -3.6], [1.02, -3.5], [1.02, -3.1], [0.86, -3.0], [0.86, -2.6], [1.02, -2.5], [1.02, -2.1], [0.74, -1.9], [0.66, -1.75]].map(([x, y]) => new THREE.Vector2(x, y))
  g.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 64), steel)); group.add(g, yr.group)
  return { group, update({ p, vis, aspect }) { g.quaternion.copy(spin(6)); g.position.y = (1 - ease(vis)) * -6; yr.update(vis, p, aspect) } }
}

/* ---------- 7: Altogic ---------- */

function backend(a: PropAssets, spin: (k: number) => THREE.Quaternion): Prop {
  const group = new THREE.Group(), g = new THREE.Group(), yr = year(a, '2023', 6.4, [0, 0.6, -11])
  const glass = new THREE.MeshPhysicalMaterial({ color: '#03110e', roughness: 0.14, clearcoat: 1, envMapIntensity: 0.9 })
  for (let d = 0; d < 4; d++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(3.06, 3.06, 1.1, 96), glass); m.position.y = 3.05 - d * 1.75 - 0.56; g.add(m) }
  const N = 90, records = new THREE.InstancedMesh(box(0.2, 0.12, 0.3, 0.02, 1), new THREE.MeshStandardMaterial({ color: '#0d3b31', emissive: '#22d9a4', emissiveIntensity: 0.62, roughness: 0.4 }), N)
  g.add(records); group.add(g, yr.group)
  return {
    group,
    update({ p, vis, t, aspect }) {
      g.quaternion.copy(spin(7))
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

/* ---------- 8: monody ---------- */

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

/* ---------- 9: marji ---------- */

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

/* ---------- 10: AppDrift ---------- */

function appdrift(a: PropAssets): Prop {
  const group = new THREE.Group(), tilt = new THREE.Group(), sc = screen(a.screens.appdrift, 9.6, 0.5)
  tilt.rotation.set(...BEATS[10].tilt)
  sc.mesh.position.set(1.6, 1.4, -9); sc.mesh.rotation.set(0, -0.06, 0)
  const colors = ['#ff5b3a', '#3a6bff', '#ffc531', '#19c39a', '#f04f9b', '#f4f4f0', '#8f5bff']
  // the lines that climb highest carry an app each
  const data = a.ranks(), best = Array.from({ length: ROWS }, (_, r) => ({ r, y: data[(r * a.cols + a.cols - 1) * 4 + 1] })).sort((x, y) => y.y - x.y)
  const pick: number[] = []
  for (const { r } of best) if (pick.length < 7 && pick.every(q => Math.abs(q - r) > 12)) pick.push(r)
  const tile = box(1.05, 1.05, 0.24, 0.2, 5)
  const apps = pick.map((r, i) => { const m = new THREE.Mesh(tile, gloss(colors[i], 0.25, 0.9)); tilt.add(m); return { m, r, lag: rnd(i + 3) * 0.16 } })
  group.add(tilt, sc.mesh)
  return {
    group,
    update({ p, vis, t }) {
      for (const { m, r, lag } of apps) {
        // scrolling is what moves them up
        const f = clamp01(mix(0.05, 0.95, ease(clamp01((p + 0.32 - lag) / 0.62)))) * (a.cols - 1), c = Math.floor(f), k = (r * a.cols + Math.min(c, a.cols - 2)) * 4, w = f - c
        m.position.set(mix(data[k], data[k + 4], w), mix(data[k + 1], data[k + 5], w) + 0.1, data[k + 2])
        m.rotation.set(Math.sin(t * 0.7 + r) * 0.16, 0.35 + Math.sin(t * 0.5 + r) * 0.25, Math.sin(t * 0.6 + r * 2) * 0.07); m.scale.setScalar(Math.max(0.001, ease(clamp01(vis * 1.4 - lag))))
      }
      sc.u.open.value = smooth(0.35, 1, vis); sc.mesh.position.y = 1.4 + p * 0.5
    },
  }
}

/* ---------- 11: TomeScout ---------- */

function tomescout(a: PropAssets): Prop {
  const group = new THREE.Group(), tilt = new THREE.Group(), sc = screen(a.screens.tomescout, 9.4, 0.48)
  tilt.rotation.set(...BEATS[11].tilt)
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

/* ---------- 12: pullup ---------- */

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

/* ---------- 13: skills, a pile you can push around ---------- */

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
  return new Map<number, () => Prop>([
    [0, () => hero(a)], [2, globe], [4, () => rfid(a)], [5, () => web3(a, spin)], [6, () => broadband(a, spin)], [7, () => backend(a, spin)],
    [8, () => monody(a)], [9, () => marji(a)], [10, () => appdrift(a)], [11, () => tomescout(a)], [12, () => pullup(a)], [13, () => skills(a)],
  ])
}
