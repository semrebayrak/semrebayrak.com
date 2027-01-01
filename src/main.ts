import Lenis from 'lenis'
import './style.css'
import { contact } from './contact'
import { BEATS, clamp01, mix, smooth, stop } from './world/beats'
import type { World } from './world/world'

const root = document.documentElement
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const small = matchMedia('(max-width: 760px), (pointer: coarse)').matches
const beats = BEATS.map(b => document.getElementById(b.id)!)
const texts = beats.map(b => b.querySelector<HTMLElement>('.text'))
const heads = beats.map(b => b.querySelector<HTMLElement>('h2'))
const navs = [...document.querySelectorAll<HTMLAnchorElement>('nav a')]
const labels = [...document.querySelectorAll<HTMLElement>('#labels span')]
const gauge = document.getElementById('gauge')!
const canvas = document.getElementById('world') as HTMLCanvasElement
const hues = BEATS.map(b => b.hi)
const [ABOUT, WORK, PROJECTS, SKILLS, CONTACT] = ['about', 'work', 'projects', 'skills', 'contact'].map(stop)

root.classList.add('js')
contact(document.getElementById('form') as HTMLFormElement)

let tops: number[] = [], end = 1
const measure = () => { tops = beats.map(b => b.offsetTop); end = document.documentElement.scrollHeight }
/** Scroll position as beat number plus progress inside the beat. */
function where(y: number) {
  let k = 0
  while (k < tops.length - 1 && y >= tops[k + 1]) k++
  return k + clamp01((y - tops[k]) / ((tops[k + 1] ?? end) - tops[k]))
}

const lenis = new Lenis({ lerp: calm ? 1 : 0.085, wheelMultiplier: 0.95, smoothWheel: !calm })
/** Where a beat has settled: its text is up and the camera has arrived. */
const settle = (k: number) => tops[k] + (k === 0 ? 0 : ((tops[k + 1] ?? end) - tops[k]) * (k === tops.length - 1 ? 0.02 : 0.12))
function go(k: number, jump = false) {
  lenis.scrollTo(settle(k), { immediate: jump || calm, duration: Math.min(4.2, 1.4 + Math.abs(k - where(scrollY)) * 0.32), easing: t => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2) })
}
document.addEventListener('click', e => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]'), k = a ? BEATS.findIndex(b => '#' + b.id === a.hash) : -1
  if (k < 0) return
  e.preventDefault(); history.replaceState(null, '', k ? a!.hash : location.pathname); go(k)
  if (a!.classList.contains('skip')) { beats[k].tabIndex = -1; beats[k].focus({ preventScroll: true }) }
})
// keyboard users land on the beat that holds the focused field or link
document.addEventListener('focusin', e => {
  if (root.classList.contains('flat')) return
  const el = e.target as HTMLElement, k = beats.findIndex(b => b.contains(el))
  if (k > 0 && el.matches(':focus-visible') && Math.abs(where(scrollY) - k - 0.15) > 0.4 && !(k === beats.length - 1 && where(scrollY) >= k)) go(k)
})

BEATS.forEach((b, k) => {
  const a = document.createElement('a'); a.href = '#' + b.id; a.tabIndex = -1; a.append(document.createElement('i')); gauge.append(a)
  if (b.id === 'eye') a.hidden = true
  void k
})
const ticks = [...gauge.children] as HTMLElement[]

function paint(s: number, world: World) {
  const last = BEATS.length - 1, wide = innerWidth > 760 && innerWidth > innerHeight
  texts.forEach((el, k) => {
    if (!el) return
    const p = s - k
    const inn = k === 0 ? 1 : smooth(-0.2, 0.04, p), out = k === last ? 0 : k === 0 ? smooth(0.12, 0.34, p) : smooth(BEATS[k].id === 'skills' ? 0.6 : 0.46, BEATS[k].id === 'skills' ? 0.74 : 0.64, p)
    const o = inn * (1 - out)
    // unseen text stays in the document for Tab and for screen readers
    el.classList.toggle('away', o < 0.4)
    if (o <= 0.01) { el.style.opacity = '0'; return }
    el.style.opacity = String(o)
    const side = BEATS[k].text === 'right' ? 1 : -1, d = (1 - inn) * 1 - out
    el.style.transform = calm ? 'none' : wide && k > 0 ? `perspective(900px) translate3d(${side * Math.abs(d) * 70}px, ${d * 90}px, ${-Math.abs(d) * 160}px) rotateY(${-side * Math.abs(d) * 26}deg)` : `translate3d(0, ${d * 50}px, 0)`
    beats[k].style.setProperty('--veil', String(k ? o : o * 0.9))
    // the headline opens to full width as it arrives and closes as it leaves
    heads[k]?.style.setProperty('--wide', (calm ? 108 : mix(50, 108, clamp01(inn * 1.05 - out))).toFixed(1))
  })
  // on a phone the form scrolls up over the face, so the face steps back
  canvas.style.opacity = wide ? '' : String(1 - 0.86 * smooth(last + 0.12, last + 0.5, s))
  const k = Math.min(last, Math.max(0, Math.round(s)))
  root.style.setProperty('--hue', k === 0 || k === last ? '#e8f0ff' : hues[k])
  const chapter = k >= CONTACT ? '#contact' : k >= SKILLS ? '' : k >= PROJECTS ? '#projects' : k >= WORK ? '#work' : k >= ABOUT ? '#about' : ''
  navs.forEach(a => a.classList.toggle('on', a.hash === chapter))
  ticks.forEach((t, i) => t.style.setProperty('--on', Math.max(0, 1 - Math.abs(s - i) * 1.1).toFixed(3)))
  const globe = s > 1.7 && s < 3.8
  labels.forEach(l => {
    if (!globe) { l.style.opacity = '0'; return }
    const at = world.place(l.dataset.place as 'turkey')
    l.style.opacity = at.on ? '1' : '0'; l.style.transform = `translate(${at.x + 10}px, ${at.y - 22}px)`
  })
}

function flat() { root.classList.add('flat'); root.classList.remove('js'); lenis.destroy() }

async function boot() {
  measure()
  if (!document.createElement('canvas').getContext('webgl2')) return flat()
  const [{ World }, { loadAssets }] = await Promise.all([import('./world/world'), import('./world/load')])
  const world = new World(canvas, await loadAssets(), { small, calm })
  if (import.meta.env.DEV) Object.assign(window, { world, lenis })
  world.onFrame = s => { lenis.raf(performance.now()); world.target = where(lenis.scroll); paint(s, world) }
  let width = innerWidth
  addEventListener('resize', () => {
    measure()
    // phones resize when the address bar hides; that must not redraw the world
    if (!small || innerWidth !== width) world.resize()
    width = innerWidth
  })
  new ResizeObserver(measure).observe(document.body)
  addEventListener('pointermove', e => world.pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), { passive: true })
  const k = BEATS.findIndex(b => '#' + b.id === location.hash)
  if (k > 0) go(k, true)
  world.s = world.target = where(scrollY)
  world.start()
}
boot().catch(err => { console.error(err); flat() })
