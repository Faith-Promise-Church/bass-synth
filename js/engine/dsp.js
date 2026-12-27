// Small signal-processing parts. No Web Audio here: the whole engine also runs in Node, which is how it is tested.
export const TICK = 16;                       // control rate: envelopes, glide, sequencer and click move in steps of 16 samples (0.33 ms)
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
export const dbg = d => Math.pow(10, d / 20);
export const gdb = g => 20 * Math.log10(g + 1e-9);
export function sat(x) { if (x > 3) return 1; if (x < -3) return -1; const y = x * x; return x * (27 + y) / (27 + 9 * y); }

let seed = 0x2545f491;
export function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; }

/** Analog-style envelope: the attack aims past the top, decay and release fall exponentially. Restarts from wherever it is. */
export class Adsr {
  constructor(sr) { this.sr = sr; this.v = 0; this.stage = 0; this.set({ a: .002, d: .2, s: 1, r: .1 }); }
  set(e) {
    const c = (t, k) => 1 - Math.exp(-k / (Math.max(.0008, t) * this.sr));
    this.ca = c(e.a, 1.79); this.cd = c(e.d, 4); this.cr = c(e.r, 4); this.s = clamp(e.s, 0, 1);
  }
  on() { this.stage = 1; }
  off() { if (this.stage) this.stage = 3; }
  /** Quick fade, used when a voice is cut. */
  cut(t) { this.stage = 3; this.cr = 1 - Math.exp(-4 / (t * this.sr)); }
  next() {
    if (this.stage === 1) { this.v += (1.2 - this.v) * this.ca; if (this.v >= 1) { this.v = 1; this.stage = 2; } }
    else if (this.stage === 2) this.v += (this.s - this.v) * this.cd;
    else if (this.stage === 3) { this.v += (0 - this.v) * this.cr; if (this.v < 1e-5) { this.v = 0; this.stage = 0; } }
    return this.v;
  }
}

export class Biquad {
  constructor(sr) { this.sr = sr; this.a = this.b = 0; this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = 0; this.flat = true; }
  set(kind, f, gain = 0, q = .707) {
    if ((kind === 'peak' || kind === 'low' || kind === 'high') && Math.abs(gain) < .05) { this.flat = true; return this; }
    this.flat = false;
    f = clamp(f, 10, this.sr * .47);
    const A = Math.pow(10, gain / 40), w = 2 * Math.PI * f / this.sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), r = 2 * Math.sqrt(A) * al;
    let b0, b1, b2, a0, a1, a2;
    if (kind === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (kind === 'low') { b0 = A * (A + 1 - (A - 1) * c + r); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - r); a0 = A + 1 + (A - 1) * c + r; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - r; }
    else if (kind === 'high') { b0 = A * (A + 1 + (A - 1) * c + r); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - r); a0 = A + 1 - (A - 1) * c + r; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - r; }
    else if (kind === 'lp') { b0 = b2 = (1 - c) / 2; b1 = 1 - c; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else { b0 = b2 = (1 + c) / 2; b1 = -(1 + c); a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }
  off() { this.flat = true; return this; }
  run(buf, n) {
    if (this.flat) return;
    let a = this.a, b = this.b; const { b0, b1, b2, a1, a2 } = this;
    for (let i = 0; i < n; i++) { const x = buf[i], y = b0 * x + a; a = b1 * x - a1 * y + b; b = b2 * x - a2 * y; buf[i] = y; }
    this.a = Math.abs(a) < 1e-18 ? 0 : a; this.b = Math.abs(b) < 1e-18 ? 0 : b;
  }
  one(x) { if (this.flat) return x; const y = this.b0 * x + this.a; this.a = this.b1 * x - this.a1 * y + this.b; this.b = this.b2 * x - this.a2 * y; return y; }
}

/** Per-layer equalizer: low cut, low shelf, two sweepable mids, high shelf, high cut. */
export class LayerEq {
  constructor(sr) { this.f = Array.from({ length: 6 }, () => new Biquad(sr)); this.on = true; }
  set(q) {
    this.on = q.on; const f = this.f;
    q.lc > 21 ? f[0].set('hp', q.lc) : f[0].off();
    f[1].set('low', q.lf, q.lg); f[2].set('peak', q.m1f, q.m1g, q.m1q); f[3].set('peak', q.m2f, q.m2g, q.m2q); f[4].set('high', q.hf, q.hg);
    q.hc < 19500 ? f[5].set('lp', q.hc) : f[5].off();
  }
  run(buf, n) { if (this.on) for (let i = 0; i < 6; i++) this.f[i].run(buf, n); }
}

/** Halfband low-pass and drop to half the rate. The analog voices run at twice the sample rate so drive and resonance stay clean. */
const HB = (() => {
  const N = 31, h = new Float64Array(N); let s = 0;
  for (let i = 0; i < N; i++) { const x = i - 15, w = .42 + .5 * Math.cos(Math.PI * x / 16) + .08 * Math.cos(2 * Math.PI * x / 16); h[i] = (x === 0 ? .5 : Math.sin(Math.PI * x / 2) / (Math.PI * x)) * w; s += h[i]; }
  return h.map(v => v / s);
})();
export class Decimator {
  constructor() { this.z = new Float64Array(64); this.p = 0; }
  push2(a, b) {
    const z = this.z; let p = this.p;
    z[p] = z[p + 32] = a; p = (p + 1) & 31; z[p] = z[p + 32] = b; p = (p + 1) & 31; this.p = p;
    let y = 0; const o = p + 1;                                     // the 31 newest samples
    for (let i = 0; i < 31; i++) if (HB[i] !== 0) y += HB[i] * z[o + i];
    return y;
  }
}
