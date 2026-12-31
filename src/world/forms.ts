/**
 * The page is drawn by one set of 240 lines. A form says where every point of
 * every line sits: `rows` lines of `cols` points, written as x, y, z, brightness.
 * Lines keep their identity between forms, so they bend from one into the next
 * instead of dissolving into dust.
 */
export const ROWS = 240

export type FormKind =
  | 'portrait' | 'iris' | 'globe' | 'coil' | 'chain' | 'fibre' | 'database'
  | 'sound' | 'plate' | 'ranks' | 'book' | 'lasers' | 'disc'

/** Forms that move by themselves are finished in the vertex shader. */
export const SHADER_KIND: Record<FormKind, number> = {
  portrait: 1, iris: 2, globe: 10, coil: 3, chain: 0, fibre: 4, database: 5,
  sound: 6, plate: 0, ranks: 4, book: 7, lasers: 8, disc: 9,
}

export interface Bitmap { data: Uint8ClampedArray; width: number; height: number }
export interface FormAssets { portrait: Bitmap; land: Bitmap }

const TAU = Math.PI * 2
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const noise = (x: number) => { const i = Math.floor(x), f = x - i; return mix(hash(i), hash(i + 1), f * f * (3 - 2 * f)) }

/** The portrait's size and where the camera dives in, in local units. */
export const FACE = { size: 8, depth: 2.7, lift: -0.35, eye: { x: 0.572, y: 0.3375 } }

function sample(b: Bitmap, u: number, v: number, ch: number) {
  const x = clamp(u) * (b.width - 1), y = clamp(v) * (b.height - 1)
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(x0 + 1, b.width - 1), y1 = Math.min(y0 + 1, b.height - 1)
  const fx = x - x0, fy = y - y0, d = b.data, w = b.width
  return mix(mix(d[(y0 * w + x0) * 4 + ch], d[(y0 * w + x1) * 4 + ch], fx),
             mix(d[(y1 * w + x0) * 4 + ch], d[(y1 * w + x1) * 4 + ch], fx), fy) / 255
}

export function faceZ(b: Bitmap, u: number, v: number) {
  // a small box filter hides the 8-bit steps of the depth map
  const e = 0.004
  const d = (sample(b, u, v, 1) * 2 + sample(b, u - e, v, 1) + sample(b, u + e, v, 1) + sample(b, u, v - e, 1) + sample(b, u, v + e, 1)) / 6
  return (d - 0.5) * FACE.depth
}
export const faceX = (u: number) => (u - 0.5) * FACE.size
export const faceY = (v: number) => (0.5 - v) * FACE.size + FACE.lift

/** Head rows sit closer together than shoulder rows. */
const faceRow = (r: number) => { const t = r / (ROWS - 1); return t < 0.82 ? mix(0.008, 0.68, t / 0.82) : mix(0.68, 0.995, (t - 0.82) / 0.18) }

export function portraitForm(cols: number, b: Bitmap) {
  const pos = new Float32Array(ROWS * cols * 4), nrm = new Float32Array(ROWS * cols * 4)
  for (let r = 0; r < ROWS; r++) {
    const v = faceRow(r)
    let u0 = 1, u1 = 0
    for (let x = 0; x < b.width; x++) {
      const u = x / (b.width - 1)
      if (sample(b, u, v, 2) > 0.6) { u0 = Math.min(u0, u); u1 = Math.max(u1, u) }
    }
    if (u1 <= u0) { u0 = 0.5; u1 = 0.5 }
    for (let c = 0; c < cols; c++) {
      const i = (r * cols + c) * 4, u = mix(u0 + 0.003, u1 - 0.003, c / (cols - 1))
      const inside = sample(b, u, v, 2) > 0.5 ? 1 : 0
      pos[i] = faceX(u); pos[i + 1] = faceY(v); pos[i + 2] = faceZ(b, u, v)
      pos[i + 3] = inside * Math.max(0.03, sample(b, u, v, 0)) * (1 - 0.75 * smooth(0.8, 1, v)) * (1 - 0.92 * smooth(0.74, 0.92, v) * smooth(0.22, 0.42, Math.abs(u - 0.5)))
      const e = 0.007, s = 1 / (2 * e * FACE.size)
      const l = 0.09 // hair strands and lashes tilt the surface a little
      const nx = -(faceZ(b, u + e, v) - faceZ(b, u - e, v)) * s - (sample(b, u + 0.003, v, 0) - sample(b, u - 0.003, v, 0)) * l * 20
      const ny = (faceZ(b, u, v + e) - faceZ(b, u, v - e)) * s + (sample(b, u, v + 0.003, 0) - sample(b, u, v - 0.003, 0)) * l * 20
      const k = 1 / Math.hypot(nx, ny, 1)
      nrm[i] = nx * k; nrm[i + 1] = ny * k; nrm[i + 2] = k; nrm[i + 3] = inside
    }
  }
  return { pos, nrm }
}

export const GLOBE_R = 6
export function latLon(lat: number, lon: number, r = GLOBE_R): [number, number, number] {
  const a = lat * Math.PI / 180, o = lon * Math.PI / 180
  return [r * Math.cos(a) * Math.sin(o), r * Math.sin(a), r * Math.cos(a) * Math.cos(o)]
}

type Writer = (x: number, y: number, z: number, w: number) => void
type Row = (r: number, cols: number, put: Writer, assets: FormAssets) => void

const ROW: Record<Exclude<FormKind, 'portrait'>, Row> = {
  // 240 fibres from the edge of the pupil, running away from the eye
  iris(r, cols, put) {
    const a = (r / ROWS) * TAU, fibre = noise(r * 0.9), crypt = noise(r * 0.21 + 40)
    for (let c = 0; c < cols; c++) {
      const t = c / (cols - 1), z = 1.5 - t * 62
      const flare = smooth(0.62, 1, t)
      const rad = 2.1 + 1.5 * crypt + 0.5 * Math.sin(t * 26 + r * 0.4) * fibre + flare * flare * 16
      const tw = a + t * 1.1 + 0.05 * Math.sin(t * 40 + r)
      put(Math.cos(tw) * rad, Math.sin(tw) * rad, z, clamp(0.16 + 0.8 * fibre * (0.35 + noise(t * 30 + r * 3))) * (1 - flare * 0.4))
    }
  },

  // every line is a parallel; its points crowd onto land
  globe(r, cols, put, { land }) {
    const lat = mix(83, -56, r / (ROWS - 1)), N = 720
    const isLand = (i: number) => sample(land, i / N, (90 - lat) / 180, 0) > 0.5
    const runs: [number, number][] = []
    let total = 0
    for (let i = 0; i < N; i++) if (isLand(i)) {
      const last = runs[runs.length - 1]
      if (last && last[1] === i) last[1] = i + 1; else runs.push([i, i + 1])
      total++
    }
    const onLand = Math.min(cols - 40, Math.round(total * (cols / 420)))
    let run = 0, before = 0
    for (let c = 0; c < cols; c++) {
      let lon: number, w: number
      if (c < onLand && total) {
        const at = (c + 0.5) / onLand * total
        while (run < runs.length - 1 && before + runs[run][1] - runs[run][0] < at) { before += runs[run][1] - runs[run][0]; run++ }
        lon = (runs[run][0] + at - before) / N * 360 - 180
        const edge = Math.min(at - before, runs[run][1] - runs[run][0] - (at - before))
        w = 0.62 + 0.38 * Math.exp(-edge * 0.8)
      } else {
        lon = (c - onLand + hash(r)) / Math.max(1, cols - onLand) * 360 - 180
        w = 0.13
      }
      const [x, y, z] = latLon(lat, lon)
      put(x, y, z, w)
    }
  },

  // an RFID antenna: 15 turns of copper, 16 lines to the track
  coil(r, cols, put) {
    const turn = Math.floor(r / 16), l = r % 16
    for (let c = 0; c < cols; c++) {
      const t = c / cols, k = (turn + t) * 0.205 + l * 0.0088
      const hx = 1.75 + k, hy = 0.95 + k, rad = 0.35 + k * 0.35
      // walk a rounded rectangle at constant speed
      const sx = 2 * (hx - rad), sy = 2 * (hy - rad), arc = rad * Math.PI / 2, per = 2 * (sx + sy) + 4 * arc
      let d = t * per, x = 0, y = 0
      const legs: [number, number, number, number, number][] = [
        [sx, -hx + rad, -hy, 1, 0], [arc, hx - rad, -hy + rad, -90, 0], [sy, hx, -hy + rad, 0, 1], [arc, hx - rad, hy - rad, 0, 0],
        [sx, hx - rad, hy, -1, 0], [arc, -hx + rad, hy - rad, 90, 0], [sy, -hx, hy - rad, 0, -1], [arc, -hx + rad, -hy + rad, 180, 0],
      ]
      for (let q = 0; q < 8; q++) {
        const [len, ax, ay, dx, dy] = legs[q]
        if (d > len && q < 7) { d -= len; continue }
        if (q % 2) { const th = (dx + (d / len) * 90) * Math.PI / 180; x = ax + Math.cos(th) * rad; y = ay + Math.sin(th) * rad }
        else { x = ax + dx * d; y = ay + dy * d }
        break
      }
      put(x, y, 0.03 * Math.sin(l / 15 * Math.PI), 0.42 + 0.58 * Math.pow(Math.abs(l / 7.5 - 1), 3))
    }
  },

  // twelve links, twenty lines around each
  chain(r, cols, put) {
    const link = Math.floor(r / 20), a = (r % 20) / 20 * TAU
    for (let c = 0; c < cols; c++) {
      const [x, y, z] = chainPoint(link, c / cols, a, CHAIN.tube * 1.02)
      put(x, y, z, 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.cos(a * 2 + 1), 2))
    }
  },

  // 240 glass fibres leaving one cable
  fibre(r, cols, put) {
    const g = r * 2.399963, q = Math.sqrt((r + 0.5) / ROWS)
    const bx = Math.cos(g) * q * 0.62, bz = Math.sin(g) * q * 0.62
    const el = Math.PI / 2 - q * 1.75, R = 5.1 * (0.78 + 0.3 * hash(r))
    const dx = Math.cos(el) * Math.cos(g), dy = Math.sin(el), dz = Math.cos(el) * Math.sin(g)
    for (let c = 0; c < cols; c++) {
      const t = c / (cols - 1)
      if (t < 0.38) { put(bx, mix(-9, -1.6, t / 0.38), bz, 0.3); continue }
      const s = (t - 0.38) / 0.62, i = 1 - s
      const x = i * i * i * bx + 3 * i * i * s * bx * 1.4 + 3 * i * s * s * dx * R * 0.62 + s * s * s * dx * R
      const y = i * i * i * -1.6 + 3 * i * i * s * 0.4 + 3 * i * s * s * (dy * R * 0.62 + 0.8) + s * s * s * (dy * R - 0.5 * q)
      const z = i * i * i * bz + 3 * i * i * s * bz * 1.4 + 3 * i * s * s * dz * R * 0.62 + s * s * s * dz * R
      put(x, y, z, 0.28 + 0.2 * s + 0.6 * smooth(0.965, 1, s))
    }
  },

  // four discs: sixty lines each, rings on the side and tracks on top
  database(r, cols, put) {
    const d = Math.floor(r / 60), l = r % 60, y0 = 3.05 - d * 1.75
    for (let c = 0; c < cols; c++) {
      const a = c / cols * TAU
      if (l < 34) put(Math.cos(a) * 3.1, y0 - l / 33 * 1.12, Math.sin(a) * 3.1, 0.2 + 0.7 * smooth(3, 0, Math.min(l, 33 - l)))
      else {
        const track = l - 34, rad = 0.35 + (track + 1) / 26 * 2.72
        const bit = hash(d * 971 + track * 57 + Math.floor(c / cols * (12 + track * 2.6))) > 0.52 ? 1 : 0
        put(Math.cos(a) * rad, y0 + 0.004, Math.sin(a) * rad, 0.14 + 0.72 * bit)
      }
    }
  },

  // a sheet of sound; the shader plays it
  sound(r, cols, put) {
    for (let c = 0; c < cols; c++) put(mix(-13, 13, c / (cols - 1)), 0, mix(-10, 10, r / (ROWS - 1)), 0.55)
  },

  // 196 circles make the plate, the rest run out over the table
  plate(r, cols, put) {
    const on = r < 196, rad = on ? 0.08 + (r / 195) * 5.2 : 5.6 + (r - 196) * 0.13 + ((r - 196) / 43) ** 2 * 3
    const y = on ? 0.55 * smooth(3.1, 4.4, rad) + 0.28 * smooth(4.2, 5.28, rad) - 0.1 * smooth(5.1, 5.3, rad) : -0.12
    const lip = smooth(3.0, 3.25, rad) * smooth(3.6, 3.3, rad) + smooth(5.05, 5.28, rad)
    const w = on ? 0.26 + 0.6 * lip : 0.2 * (1 - (r - 196) / 43)
    for (let c = 0; c < cols; c++) { const a = c / cols * TAU; put(Math.cos(a) * rad, y, Math.sin(a) * rad, w) }
  },

  // 240 keywords, each climbing in its own time
  ranks(r, cols, put) {
    const h1 = hash(r * 3 + 1), h2 = hash(r * 3 + 2), h3 = hash(r * 3 + 3)
    const y0 = mix(-4.6, -1.8, h1), won = Math.pow(h2, 1.7), y1 = mix(y0 + 0.4, 3.5, won), at = mix(0.12, 0.58, h3)
    for (let c = 0; c < cols; c++) {
      const t = c / (cols - 1), climb = smooth(at, at + 0.3, t)
      const jitter = (noise(t * 22 + r * 7) - 0.5) * 0.55 * (1 - 0.75 * climb)
      put(mix(-8.4, 5, t), mix(y0, y1, climb) + jitter, mix(-4.5, 4.5, r / (ROWS - 1)), clamp(0.12 + 0.75 * won * (0.35 + 0.65 * climb) + smooth(0.985, 1, t) * 0.8))
    }
  },

  // six pages of forty lines; words are gaps in the brightness
  book(r, cols, put) {
    const page = Math.floor(r / 40), l = r % 40, last = l % 10 === 9 ? 0.35 + 0.4 * hash(r) : 1
    for (let c = 0; c < cols; c++) {
      const t = c / (cols - 1), word = noise(t * 34 + r * 13) > 0.3 ? 1 : 0
      const ink = t < last ? word : 0
      put(t, mix(-1, 1, l / 39), page, l === 0 || l === 39 ? 0.3 : 0.05 + 0.75 * ink)
    }
  },

  // eight lamps on the truss, thirty beams each; the shader sweeps them
  lasers(r, cols, put) {
    for (let c = 0; c < cols; c++) { const t = c / (cols - 1); put(Math.floor(r / 30), (r % 30) / 29 - 0.5, t, (0.9 * Math.pow(1 - t, 0.9) + 0.06) * (0.1 + 0.9 * smooth(0, 0.34, t))) }
  },

  // a flat disc of light; inner lines run faster
  disc(r, cols, put) {
    const q = r / (ROWS - 1), rad = 6.2 + 11 * Math.pow(q, 1.35), streak = 0.25 + 0.75 * noise(r * 0.33)
    for (let c = 0; c < cols; c++) {
      const t = c / cols
      put(t * TAU, rad, (hash(r * 91 + c) - 0.5) * 0.12 * rad * 0.2, clamp((1.15 - q) * streak * (0.25 + 0.9 * noise(t * 14 + r * 0.7) * noise(t * 3 + r * 0.05) * 1.7)))
    }
  },
}

/** The chain's shape, shared with the solid links. */
export const CHAIN = { links: 12, bend: 0.78, half: 0.72, tube: 0.25, pitch: 2.5 }
export function chainPoint(link: number, t: number, a: number, tube: number): [number, number, number] {
  const { bend, half, pitch } = CHAIN, arc = Math.PI * bend, per = 2 * arc + 4 * half
  let d = t * per, x: number, y: number, nx: number, ny: number
  if (d < 2 * half) { x = -half + d; y = -bend; nx = 0; ny = -1 }
  else if ((d -= 2 * half) < arc) { const th = -Math.PI / 2 + d / bend; nx = Math.cos(th); ny = Math.sin(th); x = half + nx * bend; y = ny * bend }
  else if ((d -= arc) < 2 * half) { x = half - d; y = bend; nx = 0; ny = 1 }
  else { d -= 2 * half; const th = Math.PI / 2 + d / bend; nx = Math.cos(th); ny = Math.sin(th); x = -half + nx * bend; y = ny * bend }
  const px = x + nx * Math.cos(a) * tube, py = y + ny * Math.cos(a) * tube, pz = Math.sin(a) * tube
  const s = Math.PI / 4 + link * Math.PI / 2, ax = (link - (CHAIN.links - 1) / 2) * pitch
  return [ax + px, py * Math.cos(s) - pz * Math.sin(s), py * Math.sin(s) + pz * Math.cos(s)]
}

export function buildForm(kind: Exclude<FormKind, 'portrait'>, cols: number, assets: FormAssets) {
  const out = new Float32Array(ROWS * cols * 4)
  let i = 0
  const put: Writer = (x, y, z, w) => { out[i++] = x; out[i++] = y; out[i++] = z; out[i++] = w }
  for (let r = 0; r < ROWS; r++) { i = r * cols * 4; ROW[kind](r, cols, put, assets) }
  return out
}
