import * as THREE from 'three'
import type { Bitmap } from './forms'
import type { WorldAssets } from './world'

const image = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src })

async function bitmap(src: string): Promise<Bitmap> {
  const i = await image(src), c = document.createElement('canvas')
  c.width = i.naturalWidth; c.height = i.naturalHeight
  const x = c.getContext('2d', { willReadFrequently: true })!
  x.drawImage(i, 0, 0)
  return x.getImageData(0, 0, c.width, c.height)
}

/** One face of a skill cube: the logo on near-black glass. */
async function tile(name: string) {
  const c = document.createElement('canvas'), x = c.getContext('2d')!
  c.width = c.height = 256
  x.fillStyle = '#0c0d13'; x.fillRect(0, 0, 256, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  const i = await image(`/world/skills/${name}.svg`), w = i.naturalWidth || 1, h = i.naturalHeight || 1, k = 138 / Math.max(w, h)
  if (name === 'next-js') { x.fillStyle = '#fff'; x.beginPath(); x.arc(128, 128, 67, 0, 7); x.fill() }
  x.drawImage(i, 128 - (w * k) / 2, 128 - (h * k) / 2, w * k, h * k)
  t.needsUpdate = true
  return t
}

export const SKILLS = ['react', 'typescript', 'javascript', 'next-js', 'nodejs', 'flutter', 'csharp', 'dotnetcore', 'mongodb', 'redux', 'tailwind', 'html5', 'css-3', 'web3', 'git', 'rest', 'bootstrap', 'jquery']

export async function loadAssets(): Promise<WorldAssets> {
  const [portrait, land, glyphs, skills] = await Promise.all([
    bitmap('/world/portrait.webp'), bitmap('/world/land.png'), fetch('/world/glyphs.json').then(r => r.json()), Promise.all(SKILLS.map(tile)),
    // cards, the phone and the wheel carry lettering in the page's own faces
    ...["650 40px 'Hanken Grotesk Variable'", "800 40px 'Anybody Variable'"].map(f => document.fonts.load(f).catch(() => [])),
  ])
  const loader = new THREE.TextureLoader(), screens: Record<string, THREE.Texture> = {}
  for (const n of ['monody', 'marji', 'tomescout', 'pullup']) {
    const t = loader.load(`/world/screen-${n}.webp`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; screens[n] = t
  }
  return { portrait, land, glyphs, skills, screens }
}
