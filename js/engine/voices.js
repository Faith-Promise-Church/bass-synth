// Two kinds of sound source, both monophonic: a virtual analog voice (Mini, OB, Juno, MS-20, Basic) and a sampled string voice.
import { TICK, Adsr, Biquad, Decimator, clamp, mtof, rnd, sat } from './dsp.js';

const TWO = 2 * Math.PI;
const blep = (p, d) => { if (p < d) { p /= d; return p + p - p * p - 1; } if (p > 1 - d) { p = (p - 1) / d; return p * p + p + p + 1; } return 0; };
function wave(kind, p, d, pw) {
  switch (kind) {
    case 'sine': return Math.sin(TWO * p);
    case 'tri': return 4 * Math.abs(p - .5) - 1;
    case 'shark': return .6 * (4 * Math.abs(p - .5) - 1) + .4 * (1 - 2 * p + blep(p, d));
    case 'saw': return 1 - 2 * p + blep(p, d);
    case 'square': pw = .5;                                         // falls through
    case 'pulse': { let q = p + 1 - pw; if (q >= 1) q -= 1; return (p < pw ? 1 : -1) + blep(p, d) - blep(q, d) - (2 * pw - 1); }
    default: return 0;
  }
}

/** Loudness trims, measured so that switching between sounds does not jump in level (tests/engine.test.js checks it). */
export const TRIM = { mini: .42, ob: .31, juno: .40, ms20: .40, basic: .40, finger: 1, pick: 1, upright: 1 };
export const ANALOG = ['mini', 'ob', 'juno', 'ms20', 'basic'];

export class AnalogVoice {
  constructor(sr, engine) {
    this.sr = sr; this.sr2 = sr * 2; this.engine = engine;
    this.amp = new Adsr(sr); this.fenv = new Adsr(sr / TICK);
    this.ph = new Float64Array(8); for (let i = 0; i < 8; i++) this.ph[i] = rnd();
    this.drift = new Float64Array(6); this.driftT = new Float64Array(6); this.lfo = 0; this.sh = 0;
    this.pitch = 36; this.note = 36; this.vel = 1; this.g = 0; this.s = new Float64Array(6); this.hs = new Float64Array(2); this.dec = new Decimator(); this.dt = new Float64Array(8);
  }
  set(l) { this.l = l; this.amp.set(l.env); this.fenv.set(l.fenv); }
  get active() { return this.amp.stage !== 0; }
  attack(note, vel, o) {
    const fresh = !this.active;
    if (fresh || !(o.glide > 0) || (o.glideMode === 'legato' && !o.legato)) this.pitch = note;
    this.note = note; this.glide = o.glide;
    if (o.legato && !fresh && this.amp.stage !== 3) return;
    this.vel = vel;
    if (fresh && this.engine === 'basic') { this.ph.fill(0); this.ph[0] = this.ph[1] = .0; }
    if (fresh) { this.s.fill(0); this.hs.fill(0); }
    this.amp.set(this.l.env); this.amp.on(); this.fenv.on();
  }
  release() { this.amp.off(); this.fenv.off(); }
  cut(t) { this.amp.cut(t); }
  render(out, n, mod) {
    if (!this.active) { out.fill(0, 0, n); return; }
    const l = this.l, sr2 = this.sr2, dtT = n / this.sr, ph = this.ph, dt = this.dt;
    // pitch
    if (this.pitch !== this.note) { this.pitch += (this.note - this.pitch) * (1 - Math.exp(-dtT * 4 / Math.max(.005, this.glide))); if (Math.abs(this.pitch - this.note) < .003) this.pitch = this.note; }
    this.lfo += l.lfo.rate * dtT; if (this.lfo >= 1) { this.lfo -= 1; this.sh = rnd() * 2 - 1; }
    const lf = l.lfo.shape === 'square' ? (this.lfo < .5 ? 1 : -1) : l.lfo.shape === 'random' ? this.sh : l.lfo.shape === 'tri' ? 1 - 4 * Math.abs(this.lfo - .5) : Math.sin(TWO * this.lfo);
    const base = this.pitch + mod.bend + lf * (l.lfo.pitch * 1.0 + mod.vib * .5);
    const loose = l.drift;
    for (let i = 0; i < 6; i++) { if (rnd() < .004) this.driftT[i] = rnd() * 2 - 1; this.drift[i] += (this.driftT[i] - this.drift[i]) * .004; }
    const o = l.osc, uni = l.uni, nU = uni > .001 ? 2 : 1;
    for (let i = 0; i < 3; i++) for (let u = 0; u < nU; u++) {
      const cents = o[i].fine + this.drift[i + 3 * u] * loose * 9 + (nU === 2 ? (u ? 1 : -1) * uni * 22 * (1 + i * .3) : 0);
      dt[i + 3 * u] = mtof(base + o[i].semi + cents / 100) / sr2;
    }
    dt[6] = mtof(base + l.subOct * 12) / sr2;
    const pw0 = clamp(o[0].pw + lf * l.lfo.pwm * .4, .04, .96), pw1 = clamp(o[1].pw + lf * l.lfo.pwm * .4, .04, .96), pw2 = clamp(o[2].pw + lf * l.lfo.pwm * .4, .04, .96);
    // filter
    const f = l.filt; let fe = this.fenv.next();
    const oct = f.env * 6 * fe * (1 - l.velF + l.velF * this.vel) + (this.pitch - 36) / 12 * f.key + lf * l.lfo.cut * 2 + mod.cut * 3;
    const fc = clamp(f.cut * Math.pow(2, oct), 16, Math.min(18000, this.sr * .45));
    const gT = Math.tan(Math.PI * fc / sr2); if (this.g === 0) this.g = gT; const dg = (gT - this.g) / (n * 2);
    const hpK = f.hp > 12 ? Math.tan(Math.PI * clamp(f.hp * (this.engine === 'ms20' ? 1 : 1), 10, 4000) / sr2) : 0, hpR = this.engine === 'ms20' ? 2 - 1.5 * f.hres : 1.414;
    const kind = this.engine === 'mini' ? 0 : this.engine === 'juno' ? 1 : this.engine === 'ms20' ? 2 : this.engine === 'ob' && f.slope === 24 ? 1 : 3;
    const drv = 1 + f.drive * f.drive * 9, post = 1 / Math.pow(drv, .62), s = this.s, hs = this.hs, res = clamp(f.res, 0, 1), nz = l.noise * .7;
    const l0 = o[0].lvl, l1 = o[1].lvl, l2 = o[2].lvl, ls = l.sub, w0 = o[0].wave, w1 = o[1].wave, w2 = o[2].wave, ws = l.subWave;
    const mix = .5 / Math.max(1, Math.sqrt(nU));
    let g = this.g, a = 0;
    for (let i = 0; i < n; i++) {
      const amp = this.amp.next();
      for (let k = 0; k < 2; k++) {
        let x = 0;
        for (let u = 0; u < nU; u++) {
          const b = 3 * u;
          if (l0 > 0) { x += l0 * wave(w0, ph[b], dt[b], pw0); }
          if (l1 > 0) { x += l1 * wave(w1, ph[b + 1], dt[b + 1], pw1); }
          if (l2 > 0) { x += l2 * wave(w2, ph[b + 2], dt[b + 2], pw2); }
          for (let j = b; j < b + 3; j++) { ph[j] += dt[j]; if (ph[j] >= 1) ph[j] -= 1; }
        }
        x *= mix;
        if (ls > 0) x += .5 * ls * wave(ws, ph[6], dt[6], .5);
        ph[6] += dt[6]; if (ph[6] >= 1) ph[6] -= 1;
        if (nz > 0) x += nz * (rnd() * 2 - 1);
        if (hpK) {                                                  // high-pass before the low-pass, as on the Juno and the MS-20
          const hp = (x - (hpR + hpK) * hs[0] - hs[1]) / (1 + hpR * hpK + hpK * hpK), bp = hpK * hp + hs[0]; hs[0] = sat((hpK * hp + bp) * .5) * 2; hs[1] += hpK * bp * 2; x = hp;
        }
        x *= drv; g += dg;
        let y;
        if (kind === 0) {                                           // Mini: four-pole ladder, saturating input, some low end lost to resonance
          const G = g / (1 + g), I = 1 / (1 + g), G2 = G * G, K = res * 4.05, S = (G2 * G * s[0] + G2 * s[1] + G * s[2] + s[3]) * I;
          let v = sat((x * (1 + K * .32) - K * S) / (1 + K * G2 * G2)), t;
          t = (v - s[0]) * G; v = t + s[0]; s[0] = v + t; t = (v - s[1]) * G; v = t + s[1]; s[1] = v + t; t = (v - s[2]) * G; v = t + s[2]; s[2] = v + t; t = (v - s[3]) * G; v = t + s[3]; s[3] = v + t;
          y = v;
        } else if (kind === 1) {                                    // Juno (and OB at 24 dB): cleaner four-pole, low end kept as resonance rises
          const G = g / (1 + g), I = 1 / (1 + g), G2 = G * G, K = res * 4, S = (G2 * G * s[0] + G2 * s[1] + G * s[2] + s[3]) * I;
          let v = (x * (1 + K * .55) - K * S) / (1 + K * G2 * G2), t; v = sat(v * .55) * 1.818;
          t = (v - s[0]) * G; v = t + s[0]; s[0] = v + t; t = (v - s[1]) * G; v = t + s[1]; s[1] = v + t; t = (v - s[2]) * G; v = t + s[2]; s[2] = v + t; t = (v - s[3]) * G; v = t + s[3]; s[3] = v + t;
          y = v;
        } else if (kind === 2) {                                    // MS-20: Sallen-Key two-pole that screams, clipping inside the loop
          const G = g / (1 + g), I = 1 / (1 + g), K = .01 + res * 1.97, al = 1 / (1 - K * G + K * G * G);
          let t = (x - s[0]) * G; const y1 = t + s[0]; s[0] = y1 + t;
          const u = sat(al * (y1 + (K - K * G) * I * s[1] - I * s[2]) * 1.1) / 1.1;
          t = (u - s[1]) * G; const lp = t + s[1]; s[1] = lp + t; y = K * lp;
          t = (y - s[2]) * G; s[2] = t + s[2] + t; y = lp;
        } else {                                                    // OB at 12 dB and Basic: smooth state-variable two-pole
          const R = 1.95 - res * 1.87, hp = (x - (R + g) * s[0] - s[1]) / (1 + R * g + g * g), bp = g * hp + s[0], lp = g * bp + s[1];
          s[0] = sat((g * hp + bp) * .4) * 2.5; s[1] = g * bp + lp; y = lp;
        }
        y *= post * amp;
        if (k) out[i] = this.dec.push2(a, y); else a = y;
      }
    }
    this.g = gT;
    const lvl = 1 - l.vel + l.vel * this.vel * this.vel * 1.15, tr = TRIM[this.engine] * lvl;
    for (let i = 0; i < n; i++) out[i] *= tr;
  }
}

/** One playing sample. */
class Slot { constructor(sr) { this.env = new Adsr(sr); this.on = false; this.pos = 0; this.ratio = 1; this.fade = 1; this.df = 0; this.lvl = 1; this.dgain = 1; } }

export class StringVoice {
  /** bank() returns { regions, data, rate, layers, rr } once the instrument has loaded, or null before that. */
  constructor(sr, engine, bank) {
    this.sr = sr; this.engine = engine; this.bank = bank; this.slots = [new Slot(sr), new Slot(sr), new Slot(sr)]; this.cur = 0;
    this.pitch = 36; this.note = 36; this.rr = 0; this.lp = new Biquad(sr); this.lp2 = new Biquad(sr); this.lastFc = 0; this.vibPh = 0;
  }
  set(l) { this.l = l; for (const s of this.slots) if (s.on && s.env.stage !== 3) s.env.set(l.env); this.lastFc = 0; }
  get active() { return this.slots.some(s => s.on); }
  pick(bank, note, vel) {
    const v = Math.min(bank.layers - 1, Math.floor(Math.pow(vel, 1.1) * bank.layers * .999));
    this.rr = (this.rr + 1) % bank.rr; let best = null, d = 99;
    for (const r of bank.regions) if (r.v === v && r.r === this.rr) { const e = Math.abs(r.n - note) + (r.n > note ? .1 : 0); if (e < d) { d = e; best = r; } }
    return best;
  }
  attack(note, vel, o) {
    const bank = this.bank(); if (!bank) return;
    const old = this.slots[this.cur], ringing = old.on && old.env.stage !== 3 && old.env.stage !== 0;
    this.glide = o.glide;
    if (o.legato && ringing && o.glide > 0) { this.note = note; return; }                 // a slide: same string, same note, new pitch
    const soft = o.legato && ringing;                                                      // hammer-on: joins the note after its pluck
    const r = this.pick(bank, note, vel); if (!r) return;
    for (const s of this.slots) if (s.on && s.env.stage !== 0) s.env.cut(soft ? .03 : .014);
    this.cur = (this.cur + 1) % this.slots.length; const s = this.slots[this.cur];
    if (!(o.glide > 0) || !ringing || o.glideMode === 'legato') this.pitch = note;
    this.note = note; s.p = this.pitch;
    s.r = r; s.on = true; s.pos = soft ? .05 * bank.rate : 0; s.bank = bank; s.dgain = 1; s.looped = false;
    s.lvl = r.gain * (1 - this.l.vel + this.l.vel * (.18 + .82 * vel * vel) * 1.1) * (soft ? .8 : 1);
    s.fade = soft ? 0 : 1; s.df = 1 / (.018 * this.sr);
    s.env.v = 0; s.env.set(this.l.env); s.env.on();
  }
  release() { const s = this.slots[this.cur]; if (s.on) s.env.off(); }
  cut(t) { for (const s of this.slots) if (s.on) s.env.cut(t); }
  render(out, n, mod) {
    out.fill(0, 0, n); if (!this.active) return;
    const dtT = n / this.sr, l = this.l;
    if (this.pitch !== this.note) { this.pitch += (this.note - this.pitch) * (1 - Math.exp(-dtT * 4 / Math.max(.005, this.glide))); if (Math.abs(this.pitch - this.note) < .003) this.pitch = this.note; }
    this.vibPh = (this.vibPh + 5.2 * dtT) % 1; const vib = mod.vib * .35 * Math.sin(TWO * this.vibPh);
    for (let k = 0; k < this.slots.length; k++) {
      const s = this.slots[k]; if (!s.on) continue;
      const r = s.r, d = s.bank.data[r.f], cur = k === this.cur;
      if (cur) s.p = this.pitch;
      const inc = mtof(s.p + mod.bend + vib) / r.hz * s.bank.rate / this.sr, end = r.le;
      // the tail of each sample was flattened when it was prepared; its own decay goes back on here, scaled by Sustain, plus the palm mute
      let dg = s.pos > r.ls || s.looped ? r.dec * inc * this.sr / s.bank.rate * (1 - l.sus) : 0; dg += l.mute * l.mute * 60;
      const mul = Math.pow(10, -dg / 20 / this.sr);
      let pos = s.pos, g = s.dgain;
      for (let i = 0; i < n; i++) {
        if (pos >= end) { pos -= end - r.ls; s.looped = true; }
        const q = r.at + pos, j = q | 0, fr = q - j, a = j > 0 ? d[j - 1] : 0, b = d[j], c = d[j + 1], e = d[j + 2];
        const y = b + .5 * fr * (c - a + fr * (2 * a - 5 * b + 4 * c - e + fr * (3 * (b - c) + e - a)));
        if (s.fade < 1) s.fade = Math.min(1, s.fade + s.df);
        out[i] += y * 3.0518509e-5 * s.env.next() * g * s.lvl * s.fade; g *= mul; pos += inc;
      }
      s.pos = pos; s.dgain = g; if (s.env.stage === 0 || g < 1e-5) { s.on = false; s.looped = false; s.env.stage = 0; s.env.v = 0; }
    }
    const tone = clamp(l.tone + mod.cut * .5 - l.mute * .35, 0, 1), fc = 180 * Math.pow(2, tone * 6.4);
    if (Math.abs(fc - this.lastFc) > .5) { this.lastFc = fc; tone > .985 ? this.lp.off() : this.lp.set('lp', fc, 0, .62); }
    this.lp.run(out, n);
    const tr = TRIM[this.engine]; for (let i = 0; i < n; i++) out[i] *= tr;
  }
}
