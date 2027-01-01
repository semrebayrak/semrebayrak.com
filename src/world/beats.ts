import * as THREE from 'three'
import { FACE, faceX, faceY, type FormKind } from './forms'

export interface Beat {
  id: string
  form: FormKind
  /** where the station stands in the world */
  at: [number, number, number]
  /** resting rotation of the lines and props */
  tilt: [number, number, number]
  /** idle spin around the station's own axis, radians a second */
  spin?: number
  spinAxis?: 'x' | 'y' | 'z'
  lo: string; hi: string
  key: string; rim: string
  cam: { dist: number; az: number; el: number; fov: number; roll?: number; dAz?: number; dEl?: number; dDist?: number; look?: [number, number, number] }
  /** which side the text sits on: the subject moves the other way */
  text: 'left' | 'right' | 'center'
  /** when the camera leaves (0..1 of the beat) and when the lines leave */
  leave?: [number, number]
  bend?: [number, number]
  /** thickness of a line, world units */
  size: number
}

export const EYE = { x: faceX(FACE.eye.x), y: faceY(FACE.eye.y) }

export const BEATS: Beat[] = [
  { id: 'top', form: 'portrait', at: [0, 0, 0], tilt: [0, 0, 0], lo: '#0b1020', hi: '#e8f0ff', key: '#ffe3cc', rim: '#3a56ff',
    cam: { dist: 11.4, az: 0, el: 0, fov: 36, dDist: -2.2 }, text: 'center', leave: [0.34, 1], bend: [0.8, 1.12], size: 0.021 },
  { id: 'eye', form: 'iris', at: [EYE.x, EYE.y, 0], tilt: [0, 0, 0], lo: '#16302c', hi: '#c9ead9', key: '#cfeadd', rim: '#d9a25a',
    cam: { dist: 0, az: 0, el: 0, fov: 78 }, text: 'center', leave: [0.52, 1], bend: [0.5, 0.98], size: 0.03 },
  { id: 'about', form: 'globe', at: [EYE.x, EYE.y, -96], tilt: [0, 0, 0], lo: '#16277a', hi: '#c4d4ff', key: '#dfe8ff', rim: '#2f4bff',
    cam: { dist: 19, az: 0.1, el: 0.02, fov: 40, dAz: -0.12, dDist: -2 }, text: 'left', leave: [0.5, 1], size: 0.036 },
  { id: 'america', form: 'globe', at: [EYE.x, EYE.y, -96], tilt: [0, 0, 0], lo: '#123a5e', hi: '#a4e2f7', key: '#e4f7ff', rim: '#1fa2ff',
    cam: { dist: 20, az: -0.12, el: 0.12, fov: 40, dAz: 0.1, dDist: -1.5 }, text: 'right', size: 0.036 },
  { id: 'work', form: 'coil', at: [36, -14, -140], tilt: [-0.72, 0.42, 0.18], lo: '#5c2208', hi: '#ffb980', key: '#ffd9b0', rim: '#ff7a2f',
    cam: { dist: 18, az: 0.1, el: 0.05, fov: 42, dAz: -0.3, dEl: 0.12, dDist: -2, look: [0, 0.8, 0] }, text: 'left', size: 0.0145 },
  { id: 'web3', form: 'chain', at: [8, -36, -188], tilt: [0.15, 0.5, 0.42], spin: 0.22, spinAxis: 'x', lo: '#20283a', hi: '#eef3ff', key: '#ffffff', rim: '#6f8dff',
    cam: { dist: 13, az: 0.2, el: 0.1, fov: 46, dAz: -0.4, dDist: -2.5 }, text: 'right', size: 0.02 },
  { id: 'vodafone', form: 'fibre', at: [-32, -18, -232], tilt: [0.18, 0, -0.16], spin: 0.09, lo: '#5a060c', hi: '#ff8a78', key: '#ffd0c8', rim: '#ff2a1f',
    cam: { dist: 15.5, az: -0.1, el: 0.1, fov: 44, dAz: 0.3, dDist: -2, look: [0, -0.6, 0] }, text: 'left', size: 0.024 },
  { id: 'altogic', form: 'database', at: [-4, 10, -280], tilt: [0.34, 0, 0.12], spin: 0.1, lo: '#04382f', hi: '#7dfbd6', key: '#d8fff3', rim: '#12d39c',
    cam: { dist: 15, az: 0.1, el: 0.22, fov: 40, dAz: -0.25, dEl: 0.12, dDist: -1.5 }, text: 'right', size: 0.022 },
  { id: 'crowdpass', form: 'waves', at: [-40, 16, -326], tilt: [0.04, 0.3, 0], lo: '#2b3a05', hi: '#e4ff84', key: '#f6ffe0', rim: '#b4f02c',
    cam: { dist: 18, az: -0.1, el: 0.04, fov: 42, dAz: 0.34, dEl: 0.08, dDist: -2, look: [1.5, 0, 0] }, text: 'left', size: 0.03 },
  { id: 'caesars', form: 'wheel', at: [-6, -16, -374], tilt: [0, 0, 0.07], lo: '#5c3805', hi: '#ffe0a0', key: '#fff0d2', rim: '#ffb02e',
    cam: { dist: 22.5, az: 0.16, el: 0.68, fov: 42, dAz: -0.4, dEl: -0.14, dDist: -1.5, look: [0.3, -0.5, 0.6] }, text: 'right', size: 0.022 },
  { id: 'projects', form: 'sound', at: [34, 2, -426], tilt: [0, 0, 0], lo: '#6a1c04', hi: '#ff9a55', key: '#ffd0a6', rim: '#ff5a1f',
    cam: { dist: 17.5, az: -0.34, el: 0.3, fov: 44, dAz: 0.4, dEl: 0.06, dDist: -2, look: [0, 2.0, 0] }, text: 'left', size: 0.038 },
  { id: 'marji', form: 'plate', at: [66, -18, -470], tilt: [0.1, 0, 0.06], spin: 0.12, lo: '#0c3a26', hi: '#d5f3dc', key: '#fff2dc', rim: '#4fbf84',
    cam: { dist: 17, az: 0.2, el: 0.42, fov: 42, dAz: -0.3, dEl: -0.12, dDist: -1.5, look: [0, 1.9, 0] }, text: 'right', size: 0.024 },
  { id: 'appdrift', form: 'phone', at: [34, -46, -518], tilt: [0.02, -0.3, 0], lo: '#74321a', hi: '#ffd3b8', key: '#ffe5d6', rim: '#ff8656',
    cam: { dist: 17.8, az: 0.1, el: 0.05, fov: 42, dAz: 0.2, dEl: 0.1, dDist: -1.2, look: [1.5, 0, 0] }, text: 'left', size: 0.024 },
  { id: 'tomescout', form: 'book', at: [-12, -32, -560], tilt: [0.12, -0.3, 0], lo: '#10206e', hi: '#dbe4ff', key: '#ffffff', rim: '#3a5bff',
    cam: { dist: 16.5, az: -0.12, el: 0.5, fov: 42, dAz: 0.34, dEl: -0.14, dDist: -1, look: [0, 1.9, 0] }, text: 'right', size: 0.03 },
  { id: 'pullup', form: 'lasers', at: [-40, 0, -610], tilt: [0, 0, 0], lo: '#5e0a10', hi: '#ff5a4a', key: '#ffb0a6', rim: '#3a6bff',
    cam: { dist: 17, az: 0.08, el: -0.05, fov: 52, dAz: -0.16, dEl: 0.05, dDist: -2.5, look: [0, 0.2, 0] }, text: 'left', size: 0.034 },
  { id: 'skills', form: 'disc', at: [0, 18, -680], tilt: [0.24, 0, 0.2], lo: '#2a1c14', hi: '#fff0d8', key: '#fff1e0', rim: '#7a9bff',
    cam: { dist: 19, az: 0, el: 0.1, fov: 42, dDist: -2, dAz: 0.12 }, text: 'left', leave: [0.62, 1], bend: [0.6, 1], size: 0.04 },
  { id: 'contact', form: 'portrait', at: [0, 56, -740], tilt: [0, 0, 0], lo: '#0b1020', hi: '#e8f0ff', key: '#ffd2ae', rim: '#3a56ff',
    cam: { dist: 12.6, az: 0, el: 0, fov: 36, dDist: -0.6 }, text: 'left', size: 0.021 },
]

/** A stop's place in the list, by name. */
export const stop = (id: string) => BEATS.findIndex(b => b.id === id)

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t) }
/** smoother at both ends, for the camera */
export const ease = (t: number) => { t = clamp01(t); return t * t * t * (t * (t * 6 - 15) + 10) }

export interface Pose { pos: THREE.Vector3; look: THREE.Vector3; fov: number; roll: number }

/** Where the camera is at moment p of a beat. Defined before 0 and after 1 too, so poses blend without a stop. */
export function pose(k: number, p: number, aspect: number, out: Pose) {
  const b = BEATS[k], c = b.cam
  out.fov = c.fov; out.roll = c.roll ?? 0
  if (b.form === 'iris') {
    const z = p < 0 ? -10 * p + 0.2 : 0.2 - 58 * p
    out.pos.set(b.at[0], b.at[1], z); out.look.set(b.at[0], b.at[1], z - 10); out.roll = p * 0.9
    return out
  }
  // tall screens step back until the subject fits the width
  const back = aspect < 1.25 ? mix(1, b.form === 'portrait' ? 1.5 : 1.75, clamp01((1.25 - aspect) / 0.8)) : 1
  const d = (c.dist + (c.dDist ?? 0) * p) * back, az = c.az + (c.dAz ?? 0) * p, el = c.el + (c.dEl ?? 0) * p
  const l = c.look ?? [0, 0, 0]
  out.look.set(b.at[0] + l[0], b.at[1] + l[1], b.at[2] + l[2])
  out.pos.set(Math.sin(az) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d).add(out.look)
  return out
}

/** One card after another at the CrowdPass reader: whole numbers are taps. Scrolling hurries the queue. */
export const taps = (t: number, p: number) => t * 0.42 + p * 3.2 + 40
