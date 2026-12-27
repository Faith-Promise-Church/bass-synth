import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { Core } from '../js/engine/core.js';
import { makePatch, SETTINGS, clone } from '../js/model.js';
export const SR = 48000;
const dir = new URL('../samples/', import.meta.url).pathname;
const cache = {};
/** Decodes an instrument with ffmpeg, the way the browser does it with decodeAudioData. */
export function bank(name) {
  return cache[name] ||= (() => {
    const j = JSON.parse(readFileSync(dir + name + '.json')), data = j.files.map(f => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', dir + f, '-f', 's16le', '-ac', '1', 'pipe:1'], { maxBuffer: 1 << 28 }); return new Int16Array(b.buffer, b.byteOffset, b.length >> 1).slice(); });
    return { regions: j.regions, data, rate: j.sampleRate, layers: j.layers, rr: j.rr };
  })();
}
export function core(patch, { comp = false, banks = [], global = {}, click, time } = {}) {
  const c = new Core(SR); for (const b of banks) c.handle({ t: 'bank', name: b, bank: bank(b) });
  c.handle({ t: 'comp', comp: { ...SETTINGS.comp, on: comp } }); c.handle({ t: 'global', g: { vol: .8, ...global } }); if (click) c.handle({ t: 'click', click });
  if (patch) { c.handle({ t: 'patch', patch: patch.id ? patch : makePatch(patch) }); } c.handle({ t: 'time', time: time || { bpm: 120, sig: '4/4', pulse: 'quarter' } }); return c;
}
/** Renders seconds of sound. events: [[time, message], ...] */
export function render(c, sec, events = []) {
  const n = Math.ceil(sec * SR / 128) * 128, L = new Float32Array(n), R = new Float32Array(n), ev = [...events].sort((a, b) => a[0] - b[0]); let k = 0; const log = [];
  for (let i = 0; i < n; i += 128) { while (k < ev.length && ev[k][0] * SR <= i) c.handle(ev[k++][1]); c.render(L.subarray(i, i + 128), R.subarray(i, i + 128), 128); log.push(c.rig ? (c.rig.sounding ? c.rig.sounding.n : null) : null); }
  return { L, R, log };
}
export const rms = (b, a = 0, z = b.length / SR) => { let s = 0, i0 = Math.floor(a * SR), i1 = Math.min(b.length, Math.floor(z * SR)); for (let i = i0; i < i1; i++) s += b[i] * b[i]; return 20 * Math.log10(Math.sqrt(s / Math.max(1, i1 - i0)) + 1e-9); };
export const peak = b => { let p = 0; for (const v of b) p = Math.max(p, Math.abs(v)); return p; };
/** Pitch by autocorrelation around a guess. */
export function pitch(b, guess, a = .3, len = .6) {
  const i0 = Math.floor(a * SR), n = Math.floor(len * SR), lo = Math.floor(SR / guess / 1.06), hi = Math.ceil(SR / guess * 1.06); let best = -1, bl = 0; const ac = new Map();
  const f = l => { if (!ac.has(l)) { let s = 0; for (let i = i0; i < i0 + n - hi; i++) s += b[i] * b[i + l]; ac.set(l, s); } return ac.get(l); };
  for (let l = lo; l <= hi; l++) { const s = f(l); if (s > best) { best = s; bl = l; } }
  const x = f(bl - 1), y = f(bl), z = f(bl + 1), d = x - 2 * y + z; return SR / (bl + (d ? .5 * (x - z) / d : 0));
}
/** Share of the energy in a band, in dB. */
export function band(b, f0, f1, a = 0, len = 1) {
  const N = 16384; let tot = 0, inb = 0;
  for (let o = Math.floor(a * SR); o + N <= Math.min(b.length, (a + len) * SR); o += N) {
    const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = b[o + i] * (.5 - .5 * Math.cos(2 * Math.PI * i / N)); fft(re, im);
    for (let k = 1; k < N / 2; k++) { const f = k * SR / N, p = re[k] * re[k] + im[k] * im[k]; tot += p; if (f >= f0 && f < f1) inb += p; }
  }
  return 10 * Math.log10(inb / tot + 1e-12);
}
export function fft(re, im) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let l = 2; l <= n; l <<= 1) { const a = -2 * Math.PI / l, h = l >> 1; for (let i = 0; i < n; i += l) for (let k = 0; k < h; k++) { const c = Math.cos(a * k), s = Math.sin(a * k), u = i + k, v = u + h, x = re[v] * c - im[v] * s, y = re[v] * s + im[v] * c; re[v] = re[u] - x; im[v] = im[u] - y; re[u] += x; im[u] += y; } }
}
