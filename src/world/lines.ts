import * as THREE from 'three'
import { buildForm, portraitForm, ROWS, SHADER_KIND, type FormAssets, type FormKind } from './forms'

const VERT = /* glsl */ `
precision highp float;
precision highp sampler2D;
uniform sampler2D tA, tB, tNrm;
uniform mat4 uMA, uMB;
uniform int uKA, uKB;
uniform float uMix, uTime, uSize, uPx, uIntro, uPush, uCalm, uNear, uDim, uTap, uWheel;
uniform float uNotes[32];
uniform vec3 uLoA, uHiA, uLoB, uHiB, uKey, uRim, uKeyDir, uRayO, uRayD, uSwirl, uSun;
attribute vec2 ref;
varying vec3 vCol;

const float BEAT = 2.0667; // 124 bpm
float h1(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.), f * f * (3. - 2. * f)); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  float a = i.x + i.y * 57.;
  return mix(mix(h1(a), h1(a + 1.), f.x), mix(h1(a + 57.), h1(a + 58.), f.x), f.y);
}

// what the sheet of sound shows at position x, at moment t
float spectrum(float x, float t) {
  float b = t * BEAT;
  float kick = exp(-5. * fract(b)) * exp(-pow((x + 7.4) * .62, 2.)) * 3.6;
  float bass = (.35 + .65 * step(.35, h1(floor(b * 4.) + 3.))) * exp(-3. * fract(b * 4.)) * exp(-pow((x + 3.9) * .7, 2.)) * 2.7;
  float step8 = floor(b * 2.);
  float note = uNotes[int(mod(step8, 32.))];
  float lead = exp(-2.2 * fract(b * 2.)) * exp(-pow((x - note) * 1.5, 2.)) * 3.1;
  float hat = exp(-7. * fract(b * 2. + .5)) * exp(-pow((x - 7.4) * .55, 2.)) * 1.5 * (.6 + .4 * n1(x * 9.));
  return kick + bass + lead + hat + .16 * n2(vec2(x * 1.6, t * 2.)) * exp(-x * x * .008);
}

vec3 place(int k, inout vec4 p, vec2 uv, out vec3 tint) {
  float t = uTime, row = floor(uv.y * ${ROWS}.);
  tint = vec3(1.);
  if (k == 2) { p.w *= .75 + .5 * n1(uv.x * 9. + t * 1.4 + row); }
  else if (k == 3) {
    float d = length(p.xy), ring = pow(.5 + .5 * cos(d * 2.4 - t * 3.4), 6.);
    p.z += ring * .16 * smoothstep(1., 5., d); p.w = p.w * .55 + ring * .75;
  }
  else if (k == 4) { float f = fract(uv.x * .9 - t * .16 + h1(row)); p.w += exp(-pow((f - .5) * 26., 2.)) * .75; }
  else if (k == 5) { float a = atan(p.z, p.x), f = fract(a / 6.28318 - t * .11 - floor(row / 60.) * .23); p.w *= .5 + 1.15 * pow(f, 5.); }
  else if (k == 6) {
    float age = (10. - p.z) * .14;
    float edge = smoothstep(13., 9.5, abs(p.x));
    float y = spectrum(p.x, t - age) * edge * (1. - .35 * age / 2.8);
    p.w = (.1 + .42 * y) * edge * (1. - .72 * age / 2.8); p.y = y;
  }
  else if (k == 7) {
    float page = p.z, u = .09 + .84 * p.x, th = 0.;
    if (page > 4.5) th = 3.14159; else if (page > .5) th = 3.14159 * smoothstep(.34, .7, fract(t * .06 + page * .25));
    float a = th + sin(th) * .75 * (.55 - u);
    float flat_ = abs(cos(th));
    p.xyz = vec3(cos(a) * u * 4.5, sin(a) * u * 4.5 + .34 * sin(min(u * 2.6, 3.14)) * flat_, p.y * 3.);
  }
  else if (k == 8) {
    float lamp = p.x, along = p.z, bar = floor(t * BEAT * .5);
    float fan = p.y * (.45 + .8 * h1(floor(bar * .25) + lamp)) + sin(t * .55 + lamp * .8) * .5;
    float tilt = -.42 + .34 * sin(t * .7 + lamp * 1.7);
    vec3 d = normalize(vec3(sin(fan), tilt, cos(fan) * .95));
    p.xyz = vec3(-8.4 + lamp * 2.4, 5.6, -6.) + d * along * 21.;
    float on = step(.38, h1(bar + lamp * 7.)), hit = exp(-3. * fract(t * BEAT * .5));
    p.w *= mix(.1, .8 + .6 * hit, on);
    float hue = mod(lamp + bar, 3.);
    tint = hue < 1. ? vec3(3.4) : hue < 2. ? vec3(.6, 4.5, 17.) : vec3(1.8, 8., 10.);
    tint *= uDim;
  }
  else if (k == 11) { // every tap runs out through the four arcs
    float i = floor(row / 60.), since = fract(uTap) * 5.5 - i * .55;
    p.w = p.w * .55 + smoothstep(-.12, .1, since) * exp(-1.1 * max(since, 0.)) * (.5 + p.w);
  }
  else if (k == 12) { // the middle of the wheel turns, a glint stays on the bowl
    float q = length(p.xz), a = atan(p.z, p.x);
    if (q < 4.5) { float c = cos(uWheel), s = sin(uWheel); p.xz = mat2(c, s, -s, c) * p.xz; a = atan(p.z, p.x); }
    p.w *= .45 + 1.1 * pow(.5 + .5 * cos(a * 2. + .9), 5.);
  }
  else if (k == 13 && row >= 70.) p.w *= .5 + 1.5 * pow(.5 + .5 * cos((row - 70.) * .09 - t * 1.6), 6.);
  else if (k == 9) { float a = p.x + t * 9. / pow(p.y, 1.35); p.xyz = vec3(cos(a) * p.y, p.z, sin(a) * p.y); }
  return p.xyz;
}

// the face is lit, not photographed: one lamp follows the pointer, one stays behind
vec3 face(vec4 n, float w) {
  vec3 N = n.xyz;
  float dif = max(dot(N, uKeyDir), 0.);
  float half_ = pow(max(dot(N, normalize(uKeyDir + vec3(0., 0., 1.))), 0.), 26.);
  float rim = pow(1. - N.z, 1.7) * smoothstep(-.15, .75, N.x * .95 + N.y * .12);
  float a = pow(w, .82);
  return uKey * (a * (.12 + 1.05 * dif * dif) + half_ * .16 * (.25 + a)) + uRim * rim * 1.9 * (.35 + .65 * a);
}

void main() {
  vec2 uv = ref;
  float row = floor(uv.y * ${ROWS}.), rh = h1(row);
  vec4 a = texture2D(tA, uv), b = texture2D(tB, uv);
  vec3 tintA, tintB;
  vec3 pa = (uMA * vec4(place(uKA, a, uv, tintA), 1.)).xyz;
  vec3 pb = (uMB * vec4(place(uKB, b, uv, tintB), 1.)).xyz;

  // the globe has a day side
  if (uKA == 10) a.w *= .1 + 1.12 * smoothstep(-.25, .95, dot(normalize(pa - uMA[3].xyz), uSun));
  if (uKB == 10) b.w *= .1 + 1.12 * smoothstep(-.25, .95, dot(normalize(pb - uMB[3].xyz), uSun));

  // the head of each line leaves first and draws the next form behind it
  float delay = uv.x * .4 + rh * .1;
  float m = clamp((uMix * 1.5 - delay) / 1., 0., 1.);
  m = m * m * (3. - 2. * m);
  float fly = sin(3.14159 * m) * uCalm;
  vec3 pos = mix(pa, pb, m);
  float ph = row * .13 + uv.x * 3.;
  pos += uSwirl * fly * (sin(ph) * .8 + (rh - .5) * 1.6);
  pos += vec3(sin(ph * 1.7 + uTime * .4), cos(ph * 1.3), sin(ph * .9)) * fly * (1.4 + rh * 2.);

  vec4 N = texture2D(tNrm, uv);
  vec3 ca = uKA == 1 ? face(N, a.w) : tintA * mix(uLoA, uHiA, clamp(a.w, 0., 1.)) * (a.w * 1.25 + .015);
  vec3 cb = uKB == 1 ? face(N, b.w) : tintB * mix(uLoB, uHiB, clamp(b.w, 0., 1.)) * (b.w * 1.25 + .015);
  if (uKA == 1 && a.w <= 0.) ca = vec3(0.);
  vCol = mix(ca, cb, m) + mix(uHiA, uHiB, m) * fly * .12;
  float w = mix(a.w, b.w, m);

  // the pointer parts the lines
  vec3 v = pos - uRayO; float along = dot(v, uRayD); vec3 off = v - uRayD * along;
  float R = .24 + along * .034, d = length(off), hit = exp(-d * d / (R * R)) * uPush * .62 * step(0., along);
  pos += off / max(d, .001) * hit * R * .55;
  vCol *= 1. + hit * .9;

  // opening: every line draws itself outwards from the middle
  float intro = smoothstep(0., .18, uIntro * 1.35 - abs(uv.x - .5) * 1.5 - rh * .35);
  vCol *= intro;

  vec4 mv = viewMatrix * vec4(pos, 1.);
  gl_Position = projectionMatrix * mv;
  float s = uSize * uPx * mix(.8, 1.2, clamp(w, 0., 1.)) / max(-mv.z, .01);
  float near = -mv.z;
  vCol *= smoothstep(.1, uNear, near) * min(1., s * s * .8 + .25);
  gl_PointSize = clamp(s, 1.15, 13.);
  if (max(vCol.r, max(vCol.g, vCol.b)) < .004) gl_Position = vec4(2., 2., 2., 1.);
}`

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vCol;
void main() {
  float d = length(gl_PointCoord - .5);
  float a = 1. - smoothstep(.38, .5, d);
  if (a < .1) discard;
  // dim points let through what is behind them
  a *= smoothstep(0., .05, max(vCol.r, max(vCol.g, vCol.b)));
  gl_FragColor = vec4(vCol, a);
}`

export interface Palette { lo: THREE.Color; hi: THREE.Color }

export class Lines {
  readonly points: THREE.Points
  readonly u: Record<string, THREE.IUniform>
  private tex = new Map<FormKind, THREE.DataTexture>()

  constructor(private assets: FormAssets, readonly cols: number, samples: number, notes: Float32Array) {
    // even columns first, so half the points can be dropped without a hole
    const n = ROWS * cols, ref = new Float32Array(n * 2)
    let i = 0
    for (const odd of [0, 1])
      for (let r = 0; r < ROWS; r++)
        for (let c = odd; c < cols; c += 2) { ref[i++] = (c + 0.5) / cols; ref[i++] = (r + 0.5) / ROWS }
    const g = new THREE.BufferGeometry()
    g.setAttribute('ref', new THREE.BufferAttribute(ref, 2))
    g.setDrawRange(0, n)
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)

    const p = portraitForm(cols, assets.portrait)
    this.tex.set('portrait', this.texture(p.pos))
    this.u = {
      tA: { value: this.tex.get('portrait') }, tB: { value: this.tex.get('portrait') }, tNrm: { value: this.texture(p.nrm) },
      uMA: { value: new THREE.Matrix4() }, uMB: { value: new THREE.Matrix4() }, uKA: { value: 1 }, uKB: { value: 1 },
      uMix: { value: 0 }, uTime: { value: 0 }, uSize: { value: 0.02 }, uPx: { value: 1 }, uIntro: { value: 0 }, uPush: { value: 0 }, uCalm: { value: 1 }, uNear: { value: 1 }, uDim: { value: 1 }, uTap: { value: 0 }, uWheel: { value: 0 }, uNotes: { value: notes },
      uLoA: { value: new THREE.Color() }, uHiA: { value: new THREE.Color() }, uLoB: { value: new THREE.Color() }, uHiB: { value: new THREE.Color() },
      uKey: { value: new THREE.Color('#ffe9d6') }, uRim: { value: new THREE.Color('#2f4bff') }, uKeyDir: { value: new THREE.Vector3(-0.5, 0.4, 0.75) },
      uRayO: { value: new THREE.Vector3() }, uRayD: { value: new THREE.Vector3(0, 0, -1) }, uSwirl: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(0, 0, 1) },
    }
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.u })
    mat.alphaToCoverage = samples > 0
    this.points = new THREE.Points(g, mat)
    this.points.frustumCulled = false
  }

  private texture(d: Float32Array) {
    const t = new THREE.DataTexture(d as Float32Array<ArrayBuffer>, this.cols, ROWS, THREE.RGBAFormat, THREE.FloatType)
    t.minFilter = t.magFilter = THREE.NearestFilter
    t.needsUpdate = true
    return t
  }

  /** Builds a form once; called ahead of time from idle moments. */
  prepare(kind: FormKind) {
    let t = this.tex.get(kind)
    if (!t) { t = this.texture(buildForm(kind as Exclude<FormKind, 'portrait'>, this.cols, this.assets)); this.tex.set(kind, t) }
    return t
  }

  set(slot: 'A' | 'B', kind: FormKind, matrix: THREE.Matrix4, pal: Palette) {
    this.u['t' + slot].value = this.prepare(kind)
    this.u['uK' + slot].value = SHADER_KIND[kind]
    this.u['uM' + slot].value.copy(matrix)
    this.u['uLo' + slot].value.copy(pal.lo)
    this.u['uHi' + slot].value.copy(pal.hi)
  }

  halve() { this.points.geometry.setDrawRange(0, Math.ceil(ROWS * this.cols / 2)) }
}
