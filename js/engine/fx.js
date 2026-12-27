// The effects of a patch (in order: drive, filter, phaser, chorus, delay, reverb) and the master bus.
import { TICK, Biquad, clamp, dbg, gdb, sat } from './dsp.js';

class Line {                                                       // delay line with linear interpolation
  constructor(len) { this.n = 1; while (this.n < len + 4) this.n <<= 1; this.b = new Float32Array(this.n); this.m = this.n - 1; this.w = 0; }
  push(x) { this.b[this.w] = x; this.w = (this.w + 1) & this.m; }
  at(d) { const p = this.w - 1 - d, i = Math.floor(p), f = p - i; return this.b[i & this.m] * (1 - f) + this.b[(i + 1) & this.m] * f; }
}
const TWO = 2 * Math.PI, triW = p => 1 - 4 * Math.abs(p - .5);
/** Rate, center and depth in ms. Modes 1 and 2 are the two buttons of a Juno; both together make the fast shimmer. */
const CHORUS = { '1': [.51, 3.6, 1.85], '2': [.86, 3.6, 1.85], '12': [9.7, 3.5, .2] };
export const DELAY_Q = { '1/4': 1, '1/8.': .75, '1/8': .5, '1/8t': 1 / 3, '1/16': .25 };

export class FxRack {
  constructor(sr) {
    this.sr = sr; this.L = new Float32Array(TICK); this.R = new Float32Array(TICK); this.low = new Float32Array(TICK);
    this.cho = new Line(sr * .03); this.dl = new Line(sr * 2.6); this.dr = new Line(sr * 2.6);
    this.p1 = 0; this.p2 = 0; this.ap = new Float64Array(12); this.fbk = 0; this.fbkR = 0;
    this.toneF = new Biquad(sr); this.preHp = new Biquad(sr); this.lp1 = 0; this.lp2 = 0; this.env = 0; this.fs = [0, 0]; this.dcx = 0; this.dcy = 0; this.up = 0;
    this.dlLp = 0; this.drLp = 0; this.dHpL = 0; this.dHpR = 0; this.dtime = 0;
    const sizes = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2833]; this.rv = sizes.map(s => new Line(s * sr / 44100 * 1.6)); this.rlen = sizes.map(s => s * sr / 44100); this.rlp = new Float64Array(8); this.rhp = 0; this.rq = new Float64Array(8);
    // each effect fades in and out over a few ms when it is switched
    this.w = { drive: 0, filter: 0, phaser: 0, chorus: 0, delay: 0, reverb: 0 };
  }
  set(f) { this.f = f; this.toneF.set('lp', 500 * Math.pow(2, f.drive.tone * 5)); this.preHp.set('hp', 30); }
  /** x: mono input (replaced). Output in this.L and this.R. */
  run(x, n, qpm) {
    const f = this.f, sr = this.sr, L = this.L, R = this.R, w = this.w, st = n / sr / .012;
    for (const k in w) { const t = f[k].on ? 1 : 0; w[k] += clamp(t - w[k], -st, st); }
    if (w.drive > 0) {
      const d = f.drive, a = d.amt, g = d.type === 'fuzz' ? 4 + a * a * 120 : d.type === 'tube' ? 1.2 + a * a * 30 : 1 + a * a * 9, mk = d.type === 'fuzz' ? .34 : 1 / Math.pow(g, d.type === 'tube' ? .7 : .72), wet = d.mix * w.drive, bias = d.type === 'tube' ? .22 : 0, b0 = sat(bias);
      for (let i = 0; i < n; i++) {
        const u = x[i], h = .5 * (u + this.up); this.up = u;       // twice the rate across the curve
        const c = v => d.type === 'fuzz' ? clamp(sat(v * g * 1.6) * 1.25, -.8, .8) : sat(v * g + bias) - b0;
        let y = .5 * (c(h) + c(u)) * mk; const o = y - this.dcx + .9985 * this.dcy; this.dcx = y; this.dcy = o; y = this.toneF.one(o);
        x[i] = u * (1 - wet) + y * wet;
      }
    }
    if (w.filter > 0) {
      const p = f.filter, a1 = 1 - Math.exp(-1 / (.004 * sr)), a2 = 1 - Math.exp(-1 / ((.03 + p.decay * .5) * sr)), wet = w.filter * p.mix, s = this.fs, R2 = 1.9 - p.res * 1.65; let g = 0;
      for (let i = 0; i < n; i++) {
        const v = Math.abs(x[i]); this.env += (v - this.env) * (v > this.env ? a1 : a2);
        if ((i & 7) === 0) g = Math.tan(Math.PI * clamp(p.cut * Math.pow(2, Math.min(1.2, this.env * 3) * p.sens * 5), 40, 9000) / sr);
        const hp = (x[i] - (R2 + g) * s[0] - s[1]) / (1 + R2 * g + g * g), bp = g * hp + s[0], lp = g * bp + s[1]; s[0] = g * hp + bp; s[1] = g * bp + lp;
        x[i] = x[i] * (1 - wet) + (lp + bp * p.res * .8) * wet;
      }
    }
    // split: what is under "keep lows dry" goes around the moving effects, so the bottom stays solid and in the middle
    const k = f.lows > 20 ? 1 - Math.exp(-TWO * f.lows / sr) : 0, low = this.low;
    if (k) for (let i = 0; i < n; i++) { this.lp1 += (x[i] - this.lp1) * k; this.lp2 += (this.lp1 - this.lp2) * k; low[i] = this.lp2; x[i] -= this.lp2; } else low.fill(0, 0, n);
    if (w.phaser > 0) {
      const p = f.phaser, z = this.ap, wet = p.mix * w.phaser * .5; this.p2 = (this.p2 + p.rate * n / sr) % 1;
      const fc = 220 * Math.pow(2, (.5 + .5 * Math.sin(TWO * this.p2)) * p.depth * 4), t = Math.tan(Math.PI * Math.min(fc, 9000) / sr), c = (t - 1) / (t + 1); let fb = this.fbk;
      for (let i = 0; i < n; i++) { let y = x[i] + fb * p.fb * .8; for (let j = 0; j < 6; j++) { const o = c * y + z[j]; z[j] = y - c * o; y = o; } fb = y; x[i] = x[i] * (1 - wet) + y * wet; }
      this.fbk = fb;
    }
    if (w.chorus > 0) {
      const p = f.chorus, m = CHORUS[p.mode] || [p.rate, 7, .3 + p.depth * 5], wet = p.mix * w.chorus, ms = sr / 1000;
      for (let i = 0; i < n; i++) {
        this.cho.push(x[i]); this.p1 += m[0] / sr; if (this.p1 >= 1) this.p1 -= 1; const t = triW(this.p1) * m[2] * .5;
        L[i] = x[i] * (1 - wet * .5) + this.cho.at((m[1] + t) * ms) * wet * .7; R[i] = x[i] * (1 - wet * .5) + this.cho.at((m[1] - t) * ms) * wet * .7;
      }
    } else for (let i = 0; i < n; i++) { this.cho.push(x[i]); L[i] = R[i] = x[i]; }
    if (w.delay > 0) {
      const p = f.delay, len = clamp(60 / qpm * (DELAY_Q[p.time] || .5) * sr, 64, sr * 2.5), kl = 1 - Math.exp(-TWO * (700 * Math.pow(2, p.tone * 3.5)) / sr), wet = p.mix * w.delay, kh = 1 - Math.exp(-TWO * 140 / sr);
      if (!this.dtime) this.dtime = len;
      for (let i = 0; i < n; i++) {
        this.dtime += (len - this.dtime) * .0004; const a = this.dl.at(this.dtime), b = this.dr.at(this.dtime);
        this.dlLp += (a - this.dlLp) * kl; this.drLp += (b - this.drLp) * kl; this.dHpL += (this.dlLp - this.dHpL) * kh; this.dHpR += (this.drLp - this.dHpR) * kh;
        this.dl.push(L[i] * f.delay.on + (this.drLp - this.dHpR) * p.fb * .92); this.dr.push(R[i] * .8 * f.delay.on + (this.dlLp - this.dHpL) * p.fb * .92);
        L[i] += (this.dlLp - this.dHpL) * wet; R[i] += (this.drLp - this.dHpR) * wet;
      }
    }
    if (w.reverb > 0) {
      const p = f.reverb, t60 = .5 + p.size * p.size * 5, z = this.rlp, q = this.rq, dk = 1 - Math.exp(-TWO * (1200 + (1 - p.damp) * 9000) / sr), wet = p.mix * w.reverb * .5, kh = 1 - Math.exp(-TWO * 160 / sr), fb = this.rlen.map(v => Math.pow(10, -3 * v / sr / t60));
      for (let i = 0; i < n; i++) {
        const inn = (L[i] + R[i]) * .35; this.rhp += (inn - this.rhp) * kh; const v = inn - this.rhp; let s = 0;
        for (let j = 0; j < 8; j++) { z[j] += (this.rv[j].at(this.rlen[j]) - z[j]) * dk; q[j] = z[j] * fb[j]; s += q[j]; }
        s *= .25; let a = 0, b = 0;
        for (let j = 0; j < 8; j++) { this.rv[j].push(v * (j & 1 ? -1 : 1) + q[j] - s); if (j & 1) b += z[j]; else a += z[j]; }
        L[i] += a * wet; R[i] += b * wet;
      }
    }
    if (k) for (let i = 0; i < n; i++) { L[i] += low[i]; R[i] += low[i]; }
  }
}

/** Bus compressor: feed-forward, soft knee, detector high-pass so the lowest notes do not pump it, and a wet and dry blend. */
export class Compressor {
  constructor(sr) { this.sr = sr; this.hp = new Biquad(sr); this.gr = 0; this.lv = 0; }
  set(c) {
    this.c = c; c.sc > 21 ? this.hp.set('hp', c.sc) : this.hp.off();
    this.ka = 1 - Math.exp(-1 / (Math.max(.0001, c.att / 1000) * this.sr)); this.kr = 1 - Math.exp(-1 / (Math.max(.005, c.rel / 1000) * this.sr)); this.kd = 1 - Math.exp(-1 / (.012 * this.sr));
    this.mk = dbg(c.auto ? -(this.curve(-10)) * .55 : c.gain);
  }
  /** Gain change in dB for a level in dB. Always zero or less. */
  curve(l) { const { thr, ratio, knee } = this.c, o = l - thr, s = 1 / ratio - 1; return 2 * o < -knee ? 0 : 2 * o > knee ? s * o : s * (o + knee / 2) ** 2 / (2 * knee); }
  run(L, R, n) {
    const c = this.c; if (!c.on) { this.gr += (0 - this.gr) * .1; return; }
    let gr = this.gr, lv = this.lv, g = 1;
    for (let i = 0; i < n; i++) {
      const s = this.hp.one((L[i] + R[i]) * .5), e = s * s; lv = e > lv ? lv + (e - lv) * .05 : lv + (e - lv) * this.kd;     // a peak reading, quick to rise
      if ((i & 3) === 0) { const t = this.curve(4.343 * Math.log(lv + 1e-12)); const k = t < gr ? this.ka : this.kr; gr += (t - gr) * Math.min(1, k * 4); g = Math.exp(gr * .115129) * this.mk; }
      const m = g * c.mix + (1 - c.mix); L[i] *= m; R[i] *= m;
    }
    this.gr = gr; this.lv = lv;
  }
}
/** No-delay limiter: straight through up to -4 dB, then a curve that can never pass -0.5 dB. */
export function limit(b, n) { const T = .63, C = .944 - T; for (let i = 0; i < n; i++) { const x = b[i], a = Math.abs(x); if (a > T) b[i] = Math.sign(x) * (T + C * Math.tanh((a - T) / C)); } }
export { gdb };
