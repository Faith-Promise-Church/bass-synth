// The instrument: patches in, stereo out. Runs inside the audio thread (worklet.js) and in Node (tests).
import { TICK, Biquad, LayerEq, clamp } from './dsp.js';
import { AnalogVoice, StringVoice, ANALOG } from './voices.js';
import { Compressor, FxRack, limit } from './fx.js';
import { Notes, pickNote } from './notes.js';
import { RATES, clickGrid, clickKind, meter, qpm } from './time.js';
import { makeClicks } from './click.js';

const EPS = 1e-7;

class Layer {
  constructor(core, l) {
    this.engine = l.engine; this.voice = ANALOG.includes(l.engine) ? new AnalogVoice(core.sr, l.engine) : new StringVoice(core.sr, l.engine, () => core.banks[l.engine]);
    this.eq = new LayerEq(core.sr); this.buf = new Float32Array(TICK); this.g = 0; this.set(l);
  }
  set(l) { this.l = l; this.voice.set(l); this.eq.set(l.eq); this.shift = l.oct * 12 + l.semi; }
}

/** One loaded patch: its layers, effects, key rules and pattern player. When the patch changes, the old rig rings out beside the new one. */
class Rig {
  constructor(core, p) {
    this.core = core; this.layers = []; this.dying = []; this.notes = new Notes(); this.fx = new FxRack(core.sr);
    this.dry = new Float32Array(TICK); this.wet = new Float32Array(TICK); this.L = new Float32Array(TICK); this.R = new Float32Array(TICK);
    this.sounding = null; this.quiet = 0; this.old = false; this.vol = p.vol; this.mod = { bend: 0, vib: 0, cut: 0 };
    this.sec = clamp(p.sec || 0, 0, p.sections.length - 1); this.patOn = p.patOn; this.next = null; this.anchor = 0; this.last = -1; this.gateEnd = null; this.arpI = 0; this.latched = []; this.seqNote = null; this.set(p);
  }
  set(p) {
    this.p = p; this.notes.prio = p.prio;
    p.layers.forEach((l, i) => {
      const have = this.layers[i];
      if (have && have.engine === l.engine) have.set(l);
      else {
        if (have) { have.voice.cut(.015); this.dying.push(have); }
        const n = this.layers[i] = new Layer(this.core, l);
        if (this.sounding) n.voice.attack(this.sounding.n + this.trans + n.shift, this.sounding.v, { legato: false, glide: 0 });
      }
    });
    for (const d of this.layers.splice(p.layers.length)) { d.voice.cut(.015); this.dying.push(d); }
    this.solo = p.layers.some(l => l.solo); this.fx.set(p.fx); this.trans = p.oct * 12;
    if (this.sec >= p.sections.length) this.sec = 0;
  }
  get section() { return this.p.sections[this.sec]; }
  /** Is a pattern or arp in charge, rather than the keys themselves? */
  get seqOn() { return this.patOn && this.section && this.section.kind !== 'keys'; }
  inRange(n) { return n >= this.p.lo && n <= this.p.hi; }

  play(n, v, legato) {
    const p = this.p; this.sounding = { n, v }; this.quiet = 0;
    const o = { legato, glide: p.glide, glideMode: p.glideMode };
    for (const y of this.layers) y.voice.attack(n + this.trans + y.shift, v, o);
  }
  stop() { if (!this.sounding) return; this.sounding = null; for (const y of this.layers) y.voice.release(); }
  cut() { this.sounding = null; this.seqNote = null; this.gateEnd = null; for (const y of this.layers) y.voice.cut(.02); }

  // keys --------------------------------------------------------------------------------------------------------------
  keyOn(n, v) {
    if (!this.inRange(n)) return false;
    const before = this.notes.now, wasEmpty = !this.notes.held.length; this.notes.on(n, v);
    if (this.seqOn) { this.latch(wasEmpty); this.core.keyStart(); this.rootChanged(); return true; }
    const now = this.notes.now;
    if (now.n !== n) return true;                                   // lowest-note mode: a higher key changes nothing
    this.play(now.n, now.v, this.p.legato && !!this.sounding && !!before && !wasEmpty);
    return true;
  }
  keyOff(n) { if (this.notes.off(n)) this.settle(); }
  pedal(d) { if (!this.p.pedal) d = false; this.notes.setPedal(d); if (!d) this.settle(); }
  /** After keys were let go: fall back to what is still held, or stop. */
  settle() {
    if (this.seqOn) { this.latch(false); if (!this.pool().length) { this.endSeqNote(); this.core.keyStop(); } else this.rootChanged(); return; }
    const now = this.notes.now;
    if (!now) this.stop(); else if (!this.sounding || this.sounding.n !== now.n) this.play(now.n, now.v, !!this.sounding);
  }

  // patterns ----------------------------------------------------------------------------------------------------------
  latch(fresh) { if (!this.section.latch) { this.latched = []; return; } const p = this.notes.pool(); if (fresh) this.latched = []; for (const h of p) if (!this.latched.some(a => a.n === h.n)) this.latched.push(h); }
  pool() { return this.section.latch && !this.notes.held.length ? this.latched : this.notes.pool(); }
  root() { return pickNote(this.pool(), this.p.prio); }
  stepAt(pos) {                                                     // which step is current, with swing applied to every second one
    const s = this.section, len = RATES[s.rate], x = (pos - this.anchor) / len + EPS, i = Math.floor(x);
    return (i & 1) && x - i < s.swing * .66 ? i - 1 : i;
  }
  stepTime(i) { const s = this.section; return this.anchor + (i + ((i & 1) ? s.swing * .66 : 0)) * RATES[s.rate]; }
  tick(pos) {
    if (this.old) return;
    if (this.next && (!this.core.running || pos >= this.next.at - EPS)) this.applyNext(pos);
    if (!this.seqOn || !this.core.running || pos < -EPS) return;
    if (this.gateEnd !== null && pos >= this.gateEnd - EPS) this.endSeqNote();
    const i = this.stepAt(pos); if (i === this.last || i < 0) return;
    this.last = i; this.fire(i, pos);
  }
  /** How many quarter notes the note at step i lasts, and whether the next note slides out of it. */
  lengthAt(i) {
    const s = this.section, n = s.len; let k = 1; while (k < n && s.steps[(i + k) % n].s === 2) k++;
    const nx = s.steps[(i + k) % n], full = this.stepTime(i + k) - this.stepTime(i), slide = nx.s === 1 && nx.sl;
    return { end: this.stepTime(i + k), dur: slide ? full + .02 : full - (1 - s.gate) * RATES[s.rate], slide, k };
  }
  fire(i, pos) {
    const s = this.section, st = s.steps[i % s.len]; if (st.s !== 1) return;
    const pool = this.pool(); if (!pool.length) return;
    let n, v; const at = this.arpI;
    if (s.kind === 'arp') {
      const a = arpOrder(pool, s.arp, s.octs); if (i % s.len === 0 && s.arpReset) this.arpI = 0;
      const h = s.arp === 'random' ? a[Math.floor(Math.random() * a.length)] : a[this.arpI % a.length]; this.arpI++; n = h.n; v = h.v;
    } else { const r = this.root(); n = r.n + st.iv; v = r.v; }
    const legato = st.sl && !!this.seqNote && !!this.sounding, L = this.lengthAt(i);
    this.play(n, clamp(v * [0, .62, .85, 1.12][st.v], .05, 1), legato);
    this.seqNote = { i, iv: st.iv, root: this.root().n, at: pos, arpI: at }; this.gateEnd = Math.max(pos + .02, this.stepTime(i) + Math.max(.04, L.dur));
  }
  endSeqNote() { if (this.seqNote || this.sounding) this.stop(); this.seqNote = null; this.gateEnd = null; }
  /** A key went down or the lowest key changed while the pattern runs. A chord played a little late still gets its note, and a long note follows the hand. */
  rootChanged() {
    const pos = this.core.pos, r = this.root(); if (!r || !this.core.running || pos < -EPS) return;
    const s = this.section, i = this.stepAt(pos); if (i < 0) return;
    if (this.seqNote && (pos - this.seqNote.at) * 60 / this.core.q < .04) {                              // the rest of a rolled chord: put the first note right
      const q = this.seqNote; if (s.kind === 'arp' ? s.arp !== 'random' && arpOrder(this.pool(), s.arp, s.octs)[q.arpI % (this.pool().length * s.octs)].n !== this.sounding?.n : q.root !== r.n) { this.arpI = q.arpI; this.refire(q.i, pos); }
      return;
    }
    if (this.seqNote) { if (s.kind === 'pattern' && this.seqNote.root !== r.n && this.gateEnd - pos > RATES[s.rate] * 1.01) this.refire(this.seqNote.i, pos); return; }
    let k = i; while (k > 0 && i - k < s.len && s.steps[k % s.len].s === 2) k--;
    if (s.steps[k % s.len].s !== 1) return;
    const L = this.lengthAt(k), left = L.end - pos;
    if (pos - this.stepTime(k) < RATES[s.rate] * .5 || left > RATES[s.rate]) this.refire(k, pos);
  }
  refire(k, pos) { this.last = this.stepAt(pos); this.fire(k, pos); }
  /** Ask for another section, or the pattern on or off. It lands on the launch grid when the transport runs, at once when it does not. */
  request(ch, launch) {
    const c = this.core, m = meter(c.time.sig), g = launch === 'bar' ? m.bar : launch === 'beat' ? m.beat : 0;
    const at = !c.running || !g ? c.pos : (Math.floor(c.pos / g + 1e-3) + 1) * g;
    this.next = { sec: this.next ? this.next.sec : this.sec, on: this.next ? this.next.on : this.patOn, ...ch, at, now: !g };
    if (this.next.sec === this.sec && this.next.on === this.patOn) { this.next = null; return; }        // asked for what is already playing: cancel
    if (!c.running || !g) this.applyNext(c.pos);
  }
  applyNext(pos) {
    const q = this.next, was = this.seqOn, bar = meter(this.core.time.sig).bar; this.next = null;
    const changed = q.sec !== this.sec; this.sec = clamp(q.sec, 0, this.p.sections.length - 1); this.patOn = q.on; const is = this.seqOn;
    if (is && (changed || !was)) { this.anchor = q.now ? Math.floor(pos / bar + EPS) * bar : Math.round(q.at / bar * 1e4) / 1e4 * bar; this.last = q.now ? this.stepAt(pos) - 1 : -1; this.arpI = 0; this.latch(!was); if (!was) this.stop(); this.seqNote = null; if (!this.core.running && this.notes.pool().length) this.core.keyStart(); }
    if (!is && was) { this.latched = []; this.seqNote = null; this.gateEnd = null; const n = this.notes.now; if (n) this.play(n.n, n.v, false); else this.stop(); this.core.keyStop(); }
  }
  transportStarted() { this.anchor = 0; this.last = -1; this.arpI = 0; this.gateEnd = null; this.seqNote = null; if (this.seqOn) this.stop(); }
  transportStopped() { if (this.next) this.applyNext(this.core.pos); if (this.seqOn) this.endSeqNote(); }

  // audio -------------------------------------------------------------------------------------------------------------
  render(n) {
    const { dry, wet, L, R, p, core } = this, m = this.mod; dry.fill(0); wet.fill(0);
    m.bend += (core.bend * p.bend - m.bend) * .2; m.vib += ((p.wheel === 'vib' ? core.wheel : 0) - m.vib) * .05; m.cut += ((p.wheel === 'cut' ? core.wheel : 0) + core.tone - m.cut) * .05;
    let pk = 0;
    const one = (y, i) => {
      const l = y.l, t = l.on && (!this.solo || l.solo) ? l.lvl * l.lvl * 1.6 : 0; if (t === 0 && y.g < 1e-4 && !y.voice.active) { y.g = 0; return; }
      y.voice.render(y.buf, n, m); y.eq.run(y.buf, n); const bus = l.fx ? wet : dry, dg = (t - y.g) * .06 / 1; let g = y.g;
      for (let k = 0; k < n; k++) { g += dg / n; const v = y.buf[k] * g; bus[k] += v; const a = v < 0 ? -v : v; if (a > pk) pk = a; } y.g = g;
      y.pk = Math.max((y.pk || 0) * .995, Math.abs(y.buf[0] * g));
    };
    for (const y of this.layers) one(y); for (const y of this.dying) one(y);
    if (this.dying.length) this.dying = this.dying.filter(y => y.voice.active);
    this.fx.run(wet, n, core.q);
    const swell = p.wheel === 'vol' ? core.wheel : 1; const tv = p.vol * p.vol * 1.6 * (p.wheel === 'vol' ? .15 + .85 * swell : 1), dv = (tv - this.vol) * .06 / n; let v = this.vol;
    for (let k = 0; k < n; k++) { v += dv; L[k] = (this.fx.L[k] + dry[k]) * v; R[k] = (this.fx.R[k] + dry[k]) * v; const a = Math.abs(L[k]); if (a > pk) pk = a; } this.vol = v;
    this.quiet = pk < 3e-5 ? this.quiet + n / core.sr : 0;
  }
}

export function arpOrder(pool, mode, octs) {
  const base = mode === 'played' ? pool.slice() : pool.slice().sort((a, b) => a.n - b.n); let a = [];
  for (let o = 0; o < octs; o++) for (const h of base) a.push({ n: h.n + 12 * o, v: h.v });
  if (mode === 'down') a.reverse(); if (mode === 'updown' && a.length > 2) a = a.concat(a.slice(1, -1).reverse());
  return a;
}

export class Core {
  constructor(sr) {
    this.sr = sr; this.banks = {}; this.rigs = []; this.L = new Float32Array(TICK); this.R = new Float32Array(TICK); this.C = new Float32Array(TICK);
    this.comp = new Compressor(sr); this.clicks = makeClicks(sr); this.hits = [];
    this.time = { bpm: 90, sig: '4/4', pulse: 'quarter' }; this.q = 90; this.pos = 0; this.running = false; this.byKey = false; this.lastGrid = null;
    this.click = { on: false, tone: 'beep', sub: 'off', accent: 1, beat: .8, subLvl: .5, vol: .7, count: 0 };
    this.g = { vol: .8, split: false, launch: 'bar', keyStart: true }; this.vol = .8;
    this.fade = { g: 1, x: 1, dir: 0, dur: 1, state: 'full', stop: false, snap: false };
    this.bend = 0; this.wheel = 0; this.tone = 0; this.toneT = 0; this.ext = { on: false, n: 0, last: 0, iv: 0, q: 0 }; this.t = 0;
    this.clk = { on: false, out: [], k: null, ph: 0, sent: false };                          // MIDI clock to send
    this.meter = { l: 0, r: 0, c: 0 }; this.comp.set({ on: false, thr: -18, ratio: 3, knee: 6, att: 15, rel: 140, gain: 0, auto: true, sc: 60, mix: 1 });
  }
  get rig() { return this.rigs[this.rigs.length - 1]; }

  // messages ----------------------------------------------------------------------------------------------------------
  handle(m) {
    const r = this.rig;
    switch (m.t) {
      case 'bank': this.banks[m.name] = m.bank; break;
      case 'patch': {                                                // a different patch: the one that was playing rings out under it
        const n = new Rig(this, m.patch);
        if (r) { r.old = true; r.next = null; if (r.seqOn || !r.notes.pool().length) { r.notes.clear(); r.stop(); } r.gateEnd = null; }
        if (r && this.fade.state !== 'full' && this.fade.state !== 'in') { r.cut(); this.full(); }        // the last song was faded out: the next one starts at full level
        const m2 = meter(this.time.sig).bar; if (this.running) { n.anchor = Math.floor(this.pos / m2 + EPS) * m2; n.last = n.stepAt(this.pos); }
        n.notes.pedal = !!this.pedal && n.p.pedal; this.rigs.push(n); if (this.rigs.length > 3) this.rigs.shift(); break;
      }
      case 'edit': if (r) { const s = r.seqOn; r.set(m.patch); if (s && !r.seqOn) { r.endSeqNote(); r.settle(); } } break;    // the same patch with something changed
      case 'time': { const z = this.time; this.time = m.time; if (this.running && z.sig !== m.time.sig) this.lastGrid = null; if (!this.ext.on) this.q = qpm(this.time); break; }
      case 'global': this.g = { ...this.g, ...m.g }; break;
      case 'comp': this.comp.set(m.comp); break;
      case 'click': this.click = { ...this.click, ...m.click }; break;
      case 'on': this.noteOn(m.n, m.v); break;
      case 'off': this.noteOff(m.n); break;
      case 'pedal': this.pedal = m.d; for (const x of this.rigs) x.pedal(m.d); break;
      case 'bend': this.bend = m.v; break;
      case 'wheel': this.wheel = m.v; break;
      case 'tone': this.toneT = m.v; break;
      case 'section': if (r) r.request({ sec: m.i, ...(m.on === undefined ? {} : { on: m.on }) }, this.g.launch); break;
      case 'pattern': if (r) r.request({ on: m.on }, this.g.launch); break;
      case 'play': this.start(false); break;
      case 'stop': this.stop(); break;
      case 'fadeIn': this.fadeIn(m.sec); break;
      case 'fadeOut': this.fadeOut(m.sec, m.stop); break;
      case 'full': this.full(); break;
      case 'audition': { const b = this.clicks[this.click.tone]; this.hits.push({ b: b.accent, i: 0, g: this.click.accent }); break; }
      case 'ext': this.ext = { on: m.on, n: 0, last: 0, iv: 0, q: 0 }; if (!m.on) this.q = qpm(this.time); break;
      case 'send': { const c = this.clk; if ((!m.on || !m.ss) && c.sent) this.pulse(0xfc); if (m.on !== c.on || !!m.ss !== !!c.ss) Object.assign(c, { k: null, sent: false }); c.on = m.on; c.ss = !!m.ss; break; }
      case 'clock': this.clock(m.ms); break;
      case 'clockStart': if (this.ext.on) { this.ext.n = -1; if (this.running) this.stop(); this.start(false, true); } break;
      case 'clockStop': if (this.ext.on) this.stop(); break;
      case 'panic': for (const x of this.rigs) { x.notes.clear(); x.latched = []; x.cut(); x.next = null; } this.pedal = false; this.bend = 0; this.hits = []; this.halt(); this.full(); break;
    }
  }
  noteOn(n, v) { const r = this.rig; if (!r || !r.inRange(n)) return; for (const x of this.rigs) if (x !== r && x.notes.pool().length) { x.notes.clear(); x.stop(); } r.keyOn(n, clamp(v, .02, 1)); }
  noteOff(n) { for (const x of this.rigs) x.keyOff(n); }

  // transport ---------------------------------------------------------------------------------------------------------
  start(byKey, ext) {
    if (this.running && !byKey) { this.byKey = false; return; }
    const c = !byKey && !ext ? this.click.count : 0; this.pos = -c * meter(this.time.sig).bar; this.running = true; this.byKey = byKey; this.lastGrid = null; if (this.rig) this.rig.transportStarted();
  }
  stop() { if (!this.running) return; this.halt(); this.pos = 0; for (const h of this.hits) h.out = true; if (this.rig) this.rig.transportStopped(); }
  halt() { this.running = false; this.byKey = false; const c = this.clk; if (c.on && c.sent) this.pulse(0xfc); c.sent = false; c.k = null; }
  pulse(b) { this.clk.out.push([this.t / this.sr * 1000, b]); }
  /** Pulses run at an even pace the whole time, through starts, stops, count-ins and patterns that a key starts: a keyboard reads its tempo from the gaps, and one odd gap makes it wander.
      Only when start and stop are sent too do the pulses line up with beat 1, because then the other device is counting. */
  tickClock() {
    const c = this.clk; if (!c.on || this.ext.on) return;
    if (c.ss && this.running) { const k = Math.floor(this.pos * 24 + 1e-6); if (k !== c.k) { if (!c.sent && k >= 0) { this.pulse(0xfa); c.sent = true; } this.pulse(0xf8); c.k = k; c.ph = 0; } return; }
    c.ph += this.q / 60 * 24 * TICK / this.sr; if (c.ph >= 1) { c.ph -= 1; this.pulse(0xf8); }
  }
  /** The first key can start the pattern, and letting go stops it again, unless Start was pressed. */
  keyStart() { if (!this.running && this.g.keyStart) this.start(true); }
  keyStop() { if (this.byKey) this.stop(); }
  /** MIDI clock from outside: 24 pulses to the quarter note. Tempo is averaged and position is steered gently, so Bluetooth jitter is not heard. */
  clock(ms) {
    const e = this.ext; if (!e.on) return; e.n++;
    if (e.last) { const d = ms - e.last; if (d > 2 && d < 130) e.iv = e.iv ? e.iv + (d - e.iv) * (e.seen < 24 ? .2 : .03) : d; else e.iv = 0; e.seen = (e.seen || 0) + 1; } e.last = ms;
    if (e.iv) { e.q = 2500 / e.iv; let q = e.q; if (this.running && !this.byKey) q *= 1 + clamp((e.n / 24 - this.pos) * .5, -.04, .04); this.q = q; }
  }

  // fades -------------------------------------------------------------------------------------------------------------
  fadeIn(sec) { const f = this.fade; f.snap = f.state === 'full'; if (f.snap) f.x = 1; f.dir = 1; f.dur = Math.max(.05, sec); f.state = 'in'; f.stop = false; }
  fadeOut(sec, stop) { const f = this.fade; if (f.state === 'silent') return; f.snap = false; f.dir = -1; f.dur = Math.max(.05, sec); f.state = 'out'; f.stop = !!stop; }
  full() { const f = this.fade; f.snap = false; f.dir = 1; f.dur = .04; f.state = 'full'; f.stop = false; }
  tickFade(dt) {
    const f = this.fade;
    if (f.snap) { f.x -= dt / .03; if (f.x <= 0) { f.x = 0; f.snap = false; } }
    else if (f.dir) {
      f.x = clamp(f.x + f.dir * dt / f.dur, 0, 1);
      if (f.dir > 0 && f.x >= 1) { f.dir = 0; f.state = 'full'; }
      if (f.dir < 0 && f.x <= 0) { f.dir = 0; f.state = 'silent'; if (f.stop) { if (this.rig) { this.rig.notes.clear(); this.rig.latched = []; this.rig.cut(); } this.stop(); } }
    }
    return f.x * f.x;                                               // squared: an even-sounding fade
  }

  // audio -------------------------------------------------------------------------------------------------------------
  tick() {
    this.tone += (this.toneT - this.tone) * .02; this.tickClock();
    if (!this.running) return;
    const pos = this.pos, g = clickGrid(this.time.sig, this.click.sub), i = Math.floor(pos / g + 1e-6);
    if (i !== this.lastGrid) {
      const fresh = this.lastGrid === null, exact = Math.abs(pos - i * g) < 1e-3; this.lastGrid = i;
      if (!fresh || exact) { const k = clickKind(i * g, this.time.sig), c = this.click; if ((c.on || pos < -1e-6) && !(this.byKey && !c.on)) { const lv = k === 'accent' ? c.accent : k === 'beat' ? c.beat : pos < -1e-6 ? 0 : c.subLvl; if (lv > 0) this.hits.push({ b: this.clicks[c.tone][k], i: 0, g: lv }); } }
    }
    if (this.rig) this.rig.tick(pos);
    if (this.running) this.pos = pos + this.q / 60 * TICK / this.sr;
  }
  render(outL, outR, len) {
    for (let o = 0; o < len; o += TICK) {
      const n = TICK, { L, R, C } = this; this.tick(); L.fill(0); R.fill(0); C.fill(0);
      for (const r of this.rigs) { r.render(n); for (let k = 0; k < n; k++) { L[k] += r.L[k]; R[k] += r.R[k]; } }
      if (this.rigs.length > 1) { const cur = this.rig; if (this.rigs.some(r => r !== cur && r.quiet > .5)) this.rigs = this.rigs.filter(r => r === cur || r.quiet <= .5); }
      this.comp.run(L, R, n);
      const v0 = this.gain || 0, vt = this.g.vol * this.g.vol * 1.6, was = this.vs === undefined ? vt : this.vs; this.vs = was + (vt - was) * .06;
      const v1 = this.vs * this.tickFade(n / this.sr); this.gain = v1; const dv = (v1 - v0) / n;
      for (let k = 0; k < n; k++) { const v = v0 + dv * k; L[k] *= v; R[k] *= v; }
      if (this.hits.length) {
        const cv = this.click.vol * this.click.vol * 1.4;
        for (const h of this.hits) { for (let k = 0; k < n && h.i < h.b.length; k++) { let s = h.b[h.i++] * h.g; if (h.out) { h.fd = (h.fd === undefined ? 1 : h.fd) - .004; if (h.fd <= 0) { h.i = h.b.length; break; } s *= h.fd; } C[k] += s * cv; } }
        this.hits = this.hits.filter(h => h.i < h.b.length);
      }
      const mt = this.meter;
      if (this.g.split) { for (let k = 0; k < n; k++) L[k] = (L[k] + R[k]) * .5; limit(L, n); for (let k = 0; k < n; k++) { outL[o + k] = L[k]; outR[o + k] = clamp(C[k], -.95, .95); } }
      else { limit(L, n); limit(R, n); for (let k = 0; k < n; k++) { outL[o + k] = clamp(L[k] + C[k], -1, 1); outR[o + k] = clamp(R[k] + C[k], -1, 1); } }
      for (let k = 0; k < n; k++) { const a = Math.abs(L[k]), b = this.g.split ? a : Math.abs(R[k]), c = Math.abs(C[k]); if (a > mt.l) mt.l = a; if (b > mt.r) mt.r = b; if (c > mt.c) mt.c = c; }
      this.t += n;
    }
  }
  /** What the screen shows. Peaks are since the last call. */
  status() {
    const r = this.rig, m = this.meter, s = { l: m.l, r: m.r, c: m.c, gr: this.comp.gr, run: this.running, byKey: this.byKey, pos: this.pos, q: this.q, fade: this.fade.state, fx: this.fade.x,
      note: r && r.sounding ? r.sounding.n + r.trans : null, key: r && r.sounding ? r.sounding.n : null, sec: r ? r.sec : 0, pat: r ? r.patOn : false, next: r && r.next ? { sec: r.next.sec, on: r.next.on } : null,
      step: r && r.seqOn && this.running && this.pos >= 0 ? ((r.last % r.section.len) + r.section.len) % r.section.len : -1, lv: r ? r.layers.map(y => y.pk || 0) : [] };
    m.l = m.r = m.c = 0; return s;
  }
}
