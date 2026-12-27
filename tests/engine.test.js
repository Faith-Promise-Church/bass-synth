import test from 'node:test';
import assert from 'node:assert/strict';
import { core, render, rms, peak, pitch, band, SR } from './util.js';
import { makePatch, makeLayer, factoryPatches, ENGINES, makeSection, steps, sectionFrom, PATTERNS } from '../js/model.js';
import { qpm, clickGrid, clickKind, meter } from '../js/engine/time.js';
import { Compressor } from '../js/engine/fx.js';

const ALL = ['finger', 'pick', 'upright'];
const on = (n, v = .8) => ({ t: 'on', n, v }), off = n => ({ t: 'off', n });
const sine = (over = {}) => makePatch({ layers: [makeLayer('basic', { env: { a: .001, d: .1, s: 1, r: .01 } })], ...over });
/** Times (s) at which a new note starts sounding, with the note. */
const starts = (c, sec, ev) => {
  const out = []; const r = c.rig, play = r.play.bind(r); r.play = (n, v, l) => { out.push({ t: +(c.t / SR).toFixed(4), n, v: +v.toFixed(2), l: !!l }); play(n, v, l); }; const a = render(c, sec, ev); return Object.assign(out, { audio: a });
};

test('every sound plays in tune, on time, at a similar level, and stops', () => {
  for (const e of ENGINES) {
    const levels = [];
    for (const n of [28, 33, 40]) {
      const p = makePatch({ layers: [makeLayer(e.id, { uni: 0, drift: 0, osc: [{ fine: 0 }, { fine: 0 }, { fine: 0 }] })] }), c = core(p, { banks: ALL }), { L } = render(c, 1.6, [[0, on(n)], [1, off(n)]]);
      const want = 440 * 2 ** ((n - 69) / 12), cents = 1200 * Math.log2(pitch(L, want) / want);
      assert.ok(Math.abs(cents) < 12, `${e.id} ${n} is ${cents.toFixed(1)} cents off`);
      let i = 0; const pk = peak(L); while (Math.abs(L[i]) < pk * .1) i++; assert.ok(i / SR < .012, `${e.id} speaks after ${(i / SR * 1000).toFixed(1)} ms`);
      assert.ok(rms(L, 1.5, 1.6) < -70, `${e.id} stops`); levels.push(rms(L, .03, .6));
    }
    const a = levels.reduce((x, y) => x + y) / 3; assert.ok(a > -26 && a < -16, `${e.id} level ${a.toFixed(1)}`);
  }
});

test('the recorded basses speak at once, soft or hard', () => {
  for (const e of ALL) for (const n of [28, 33, 38, 43, 48]) for (const v of [.3, .6, .9]) { const { L } = render(core(makePatch({ layers: [makeLayer(e)] }), { banks: ALL }), .3, [[0, on(n, v)]]), pk = peak(L.subarray(0, .15 * SR)); let i = 0; while (Math.abs(L[i]) < pk * .15) i++; assert.ok(i / SR < .01, `${e} ${n} ${v}: ${(i / SR * 1000).toFixed(1)} ms`); }
});
test('factory patches are finite, below full scale and not silent', () => {
  for (const p of factoryPatches()) { const { L, R } = render(core(p, { banks: ALL, comp: true }), 1, [[0, on(28, 1)], [.5, on(33, 1)]]); for (const b of [L, R]) { assert.ok(b.every(Number.isFinite), p.name); assert.ok(peak(b) < .96, p.name); } assert.ok(rms(L) > -32, p.name); }
});

test('all effects at once stay stable, and lows stay in the middle', () => {
  const fx = { lows: 150, drive: { on: true, type: 'fuzz', amt: 1 }, filter: { on: true, res: 1, sens: 1 }, phaser: { on: true, fb: 1 }, chorus: { on: true, mode: '12', mix: 1 }, delay: { on: true, fb: 1, mix: 1 }, reverb: { on: true, size: 1, mix: 1 } };
  const { L, R } = render(core(makePatch({ layers: [makeLayer('mini')], fx })), 8, [[0, on(28, 1)], [4, off(28)]]); assert.ok(L.every(Number.isFinite)); assert.ok(peak(L) < 1 && peak(R) < 1); assert.ok(rms(L, 7.5, 8) < rms(L, 1, 2));
  const c = render(core(makePatch({ layers: [makeLayer('juno')], fx: { lows: 150, chorus: { on: true, mode: '1', mix: 1 } } })), 2, [[0, on(28)]]), side = c.L.map((v, i) => v - c.R[i]);
  assert.ok(rms(side, .5) > -60, 'chorus is stereo'); assert.ok(band(side, 20, 60, .5) < -12, 'bottom is mono');
});

test('several keys in the same instant never break the sound', () => {
  for (const e of ENGINES) { const { L } = render(core(makePatch({ layers: [makeLayer(e.id)], prio: 'last' }), { banks: ALL }), .3, [[.1, on(40)], [.1, on(33)], [.1, on(36)], [.1, on(28)], [.1, off(28)]]); assert.ok(L.every(Number.isFinite), e.id); assert.ok(rms(L, .15, .3) > -40, e.id); }
});
test('lowest note mode: the lowest held key sounds, and it falls back as keys are let go', () => {
  const s = starts(core(sine({ prio: 'low' })), 2, [[0, on(40)], [.2, on(47)], [.4, on(36)], [.6, off(36)], [.8, off(40)], [1, off(47)]]);
  assert.deepEqual(s.map(x => x.n), [40, 36, 40, 47]); assert.ok(rms(s.audio.L, 1.2, 2) < -80);
});
test('last note mode: the newest key sounds, and it falls back to the one before', () => {
  assert.deepEqual(starts(core(sine({ prio: 'last' })), 2, [[0, on(36)], [.2, on(47)], [.4, on(40)], [.6, off(40)], [.8, off(47)], [1, off(36)]]).map(x => x.n), [36, 47, 40, 47, 36]);
});
test('keys outside the trigger range do nothing', () => {
  const s = starts(core(sine({ lo: 30, hi: 48 })), 1, [[0, on(29)], [.1, on(49)], [.2, on(30)], [.4, on(48)], [.5, on(72)]]); assert.deepEqual(s.map(x => x.n), [30]);
});
test('octave shift moves the sound, not the range', () => {
  const { L } = render(core(sine({ lo: 48, hi: 60, oct: -1 })), 1, [[0, on(48)]]); assert.ok(Math.abs(pitch(L, 65.4) - 65.41) < .3);
});
test('the pedal holds, and a new key replaces the held note', () => {
  const s = starts(core(sine()), 2, [[0, on(36)], [.1, { t: 'pedal', d: true }], [.2, off(36)], [.6, on(43)], [.8, off(43)], [1.2, { t: 'pedal', d: false }]]);
  assert.deepEqual(s.map(x => x.n), [36, 43]); assert.ok(rms(s.audio.L, .3, .5) > -30); assert.ok(rms(s.audio.L, 1, 1.15) > -30); assert.ok(rms(s.audio.L, 1.5, 2) < -80);
});
test('glide slides between held notes', () => {
  const { L } = render(core(sine({ prio: 'last', glide: .3 })), 2, [[0, on(33)], [.5, on(45)]]); const mid = pitch(L, 80, .56, .06); assert.ok(mid > 58 && mid < 108); assert.ok(Math.abs(pitch(L, 110, 1.2, .5) - 110) < .5);
});

test('fade in and fade out take the time that was asked for', () => {
  const { L } = render(core(sine()), 9, [[0, on(33)], [1, { t: 'fadeOut', sec: 4 }], [6, { t: 'fadeIn', sec: 2 }]]);
  const f = rms(L, .5, .9); assert.ok(rms(L, 2.9, 3.1) < f - 9 && rms(L, 2.9, 3.1) > f - 15, 'half way'); assert.ok(rms(L, 4.7, 4.85) > -90, 'still going just before the end'); assert.ok(rms(L, 5.1, 5.9) < -100, 'silent after'); assert.ok(Math.abs(rms(L, 8.1, 8.9) - f) < .5, 'back at full');
});
test('fade in from full starts at silence; fade out can stop the pattern', () => {
  const a = render(core(sine()), 3, [[0, on(33)], [1, { t: 'fadeIn', sec: 1 }]]).L; assert.ok(rms(a, 1.04, 1.1) < rms(a, .5, .9) - 25); assert.ok(Math.abs(rms(a, 2.2, 3) - rms(a, .5, .9)) < .5);
  const c = core(sine({ patOn: true, sections: [sectionFrom('A', 'Driving eighths')] })); render(c, 3, [[0, on(33)], [.2, { t: 'play' }], [1, { t: 'fadeOut', sec: 1, stop: true }]]); assert.equal(c.running, false); assert.equal(c.fade.state, 'silent');
});

const eighths = (x = {}) => sine({ patOn: true, sections: [sectionFrom('Verse', 'Driving eighths'), sectionFrom('Chorus', 'Octave bounce'), makeSection({ name: 'Keys', kind: 'keys' })], ...x });
test('a pattern plays on the grid to within half a millisecond', () => {
  const s = starts(core(eighths()), 4, [[0, on(33)], [0, { t: 'play' }]]); assert.equal(s.length, 16); s.forEach((x, i) => assert.ok(Math.abs(x.t - i * .25) < .0006, `${i}: ${x.t}`)); assert.ok(s[0].v > s[1].v);
});
test('the first key starts the pattern and letting go stops it', () => {
  const c = core(eighths()), s = starts(c, 3, [[.5, on(33)], [1.6, off(33)], [2, on(35)]]); assert.ok(Math.abs(s[0].t - .5) < .003); assert.deepEqual(s.map(x => x.n), [33, 33, 33, 33, 33, 35, 35, 35, 35]); assert.equal(c.running, true);
  const d = core(eighths(), { global: { keyStart: false } }); assert.equal(starts(d, 1, [[0, on(33)]]).length, 0);
});
test('sections change on the bar line, and the pattern switches off to the keys and back', () => {
  const s = starts(core(eighths()), 9, [[0, on(33)], [0, { t: 'play' }], [.6, { t: 'section', i: 1 }], [4.3, { t: 'pattern', on: false }], [6.5, { t: 'pattern', on: true }]]);
  assert.ok(s.filter(x => x.t < 1.99).every(x => x.n === 33)); assert.deepEqual(s.filter(x => x.t > 1.99 && x.t < 3).map(x => x.n), [33, 45, 33, 45]);
  assert.equal(s.filter(x => x.t > 5.99 && x.t < 7.99).length, 1, 'off from the bar at 6 s: just the held key'); assert.deepEqual(s.filter(x => x.t > 7.99 && x.t < 9).map(x => x.n), [33, 45, 33, 45], 'on again at 8 s, same section');
});
test('pattern off lands on the bar and plays the held key', () => {
  const s = starts(core(eighths()), 7.9, [[0, on(33)], [0, { t: 'play' }], [2.3, { t: 'pattern', on: false }]]); const a = s.filter(x => x.t > 3.99); assert.equal(a.length, 1); assert.ok(Math.abs(a[0].t - 4) < .001); assert.ok(rms(s.audio.L, 7, 7.9) > -30);
});
test('launch now and launch on the beat', () => {
  assert.ok(Math.abs(starts(core(eighths(), { global: { launch: 'beat' } }), 2, [[0, on(33)], [0, { t: 'play' }], [.6, { t: 'section', i: 1 }]]).find(x => x.n === 45).t - 1.25) < .001);
  assert.ok(starts(core(eighths(), { global: { launch: 'now' } }), 2, [[0, on(33)], [0, { t: 'play' }], [.6, { t: 'section', i: 1 }]]).find(x => x.n === 45).t < .8);
});
test('a chord played a little late still gets the downbeat, and a long note follows the hand', () => {
  const p = sine({ patOn: true, sections: [sectionFrom('A', 'Whole notes')] }), s = starts(core(p), 4, [[0, { t: 'play' }], [.07, on(33)], [1, on(31)], [1.02, off(33)], [2.05, off(31)], [2.06, on(36)]]);
  assert.deepEqual(s.map(x => [x.n, +x.t.toFixed(1)]), [[33, .1], [31, 1], [31, 2], [36, 2.1]]);
});
test('held steps, rests and slides', () => {
  const p = sine({ patOn: true, glide: .05, sections: [makeSection({ steps: steps('x--.x-x.', [0, 0, 7], [2]), len: 8, rate: '1/8', gate: 1 })] }), s = starts(core(p), 2, [[0, on(33)], [0, { t: 'play' }]]);
  assert.deepEqual(s.map(x => [x.n, x.t.toFixed(2), x.l]), [[33, '0.00', false], [33, '1.00', false], [40, '1.50', true]]); assert.ok(rms(s.audio.L, .6, .74) > -30); assert.ok(rms(s.audio.L, .82, .98) < -60);
});
test('a chord that is rolled in high key first ends up on the right note at once', () => {
  const s = starts(core(eighths()), .2, [[0, on(40)], [.015, on(33)]]); assert.deepEqual(s.map(x => x.n), [40, 33]); assert.ok(s[1].t < .02);
});
test('swing delays every second step only', () => {
  const s = starts(core(eighths({ sections: [{ ...sectionFrom('A', 'Driving eighths'), swing: .5 }] })), 1, [[0, on(33)], [0, { t: 'play' }]]); assert.ok(Math.abs(s[1].t - (.25 + .25 * .33)) < .001); assert.ok(Math.abs(s[2].t - .5) < .001);
});
test('arps: up, down, up and down, as played, octaves; latch keeps going', () => {
  const run = (arp, octs, x = {}, ev = [[0, on(40)], [0, on(33)], [0, on(36)], [0, { t: 'play' }]], t = 1.5) => starts(core(sine({ patOn: true, sections: [makeSection({ kind: 'arp', arp, octs, steps: steps('xxxxxxxx'), len: 8, arpReset: false, ...x })] })), t, ev).map(e => e.n).slice(0, 7);
  const chord = [[0, { t: 'play' }], [0, on(33)], [0, on(36)], [0, on(40)]];
  assert.deepEqual(run('up', 1, {}, chord), [33, 36, 40, 33, 36, 40, 33]); assert.deepEqual(run('down', 1).slice(0, 6), [40, 36, 33, 40, 36, 33]); assert.deepEqual(run('updown', 1, {}, chord), [33, 36, 40, 36, 33, 36, 40]); assert.deepEqual(run('played', 1), [40, 33, 36, 40, 33, 36, 40]); assert.deepEqual(run('up', 2, {}, chord), [33, 36, 40, 45, 48, 52, 33]);
  const ev = [[0, on(33)], [0, on(36)], [0, { t: 'play' }], [.4, off(33)], [.4, off(36)]]; assert.equal(run('up', 1, {}, ev).length, 2); assert.equal(run('up', 1, { latch: true }, ev).length, 7);
});
test('every factory pattern plays', () => { for (const p of PATTERNS) { const c = core(sine({ patOn: true, sections: [makeSection(p)] }), { time: { bpm: 120, sig: p.sig, pulse: 'quarter' } }); assert.ok(starts(c, 4, [[0, on(33)], [0, on(40)], [0, { t: 'play' }]]).length > 0, p.name); } });

test('split output: bass only on the left, click only on the right', () => {
  const ev = [[0, on(33)], [0, { t: 'play' }]], sp = render(core(sine(), { global: { split: true }, click: { on: true } }), 2, ev), quiet = render(core(sine(), { global: { split: true }, click: { on: false } }), 2, ev), alone = render(core(sine(), { global: { split: true }, click: { on: true } }), 2, [[0, { t: 'play' }]]);
  assert.equal(peak(quiet.R), 0); assert.deepEqual(sp.L, quiet.L, 'the click never reaches the left side'); assert.deepEqual(sp.R, alone.R, 'the bass never reaches the right side'); assert.ok(peak(sp.R) > .1);
  const st = render(core(sine(), { click: { on: true } }), 1, [[0, { t: 'play' }]]); assert.deepEqual(st.L, st.R);
});
test('the bass fade leaves the click alone', () => { const r = render(core(sine(), { global: { split: true }, click: { on: true } }), 3, [[0, on(33)], [0, { t: 'play' }], [.1, { t: 'fadeOut', sec: 1 }]]); assert.ok(rms(r.L, 1.5, 3) < -100); assert.ok(peak(r.R.subarray(2 * SR)) > .1); });
test('click tones, accents and count-in', () => {
  for (const tone of ['beep', 'wood', 'stick', 'bell', 'tick']) {
    const { R } = render(core(sine(), { global: { split: true }, click: { on: true, tone, sub: '8' } }), 4, [[0, { t: 'play' }]]), at = b => peak(R.subarray(Math.floor(b * .5 * SR), Math.floor((b * .5 + .1) * SR)));
    assert.ok(at(0) > at(1) && at(1) > at(1.5) && at(1.5) > 0, tone); assert.ok(at(4) > at(3), tone);
  }
  const c = core(eighths(), { global: { split: true }, click: { on: false, count: 1 } }), s = starts(c, 3, [[0, { t: 'play' }], [.1, on(33)]]); assert.ok(Math.abs(s[0].t - 2) < .001, 'the pattern waits for the count'); assert.ok(peak(s.audio.R.subarray(0, 2 * SR)) > .1, 'count-in is heard with the click off'); assert.equal(peak(s.audio.R.subarray(2.2 * SR)), 0);
});
test('time signatures and the two ways to count 6/8', () => {
  assert.equal(qpm({ bpm: 74, sig: '6/8', pulse: 'quarter' }), 74); assert.equal(qpm({ bpm: 60, sig: '6/8', pulse: 'dotted' }), 90); assert.equal(qpm({ bpm: 60, sig: '4/4', pulse: 'dotted' }), 60); assert.deepEqual(meter('6/8'), { bar: 3, beat: 1.5, beats: 2 }); assert.equal(meter('7/8').beats, 7);
  const g = clickGrid('6/8', '8'); assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => clickKind(i * g, '6/8')), ['accent', 'sub', 'sub', 'beat', 'sub', 'sub', 'accent']); assert.deepEqual([0, 1, 2, 3].map(i => clickKind(i * clickGrid('4/4', 'trip'), '4/4')), ['accent', 'sub', 'sub', 'beat']);
});
test('a tempo change moves the pattern at once, with no gap', () => { const s = starts(core(eighths()), 2, [[0, on(33)], [0, { t: 'play' }], [1.01, { t: 'time', time: { bpm: 240, sig: '4/4', pulse: 'quarter' } }]]); const d = s.slice(1).map((x, i) => x.t - s[i].t); assert.ok(Math.abs(d[0] - .25) < .001); assert.ok(Math.abs(d.at(-1) - .125) < .001); });

test('changing patch lets the old sound ring until its key is let go', () => {
  const b = makePatch({ layers: [makeLayer('basic', { oct: 1 })] }), c = core(sine()), { L } = render(c, 3, [[0, on(33)], [.5, { t: 'patch', patch: b }], [1.5, off(33)], [2.2, on(33)]]);
  assert.ok(rms(L, 1, 1.4) > -30); assert.ok(rms(L, 1.8, 2.1) < -70); assert.ok(Math.abs(pitch(L, 110, 2.4, .5) - 110) < .5); assert.equal(c.rigs.length, 1);
});
test('editing a sound while it plays does not restart or silence it', () => { const p = sine(), q = JSON.parse(JSON.stringify(p)); q.layers[0].osc[0].wave = 'tri'; const s = starts(core(p), 1, [[0, on(33)], [.5, { t: 'edit', patch: q }]]); assert.equal(s.length, 1); assert.ok(rms(s.audio.L, .7, 1) > -30); });
test('panic silences everything', () => { const c = core(eighths(), { click: { on: true } }), { L } = render(c, 2, [[0, on(33)], [0, { t: 'play' }], [1, { t: 'panic' }]]); assert.ok(rms(L, 1.2, 2) < -100); assert.equal(c.running, false); });

test('layers: level, solo, and an equalizer each', () => {
  const two = (a = {}, b = {}) => makePatch({ layers: [makeLayer('basic', a), makeLayer('basic', { oct: 3, ...b })] }), r = p => render(core(p), 1.2, [[0, on(33)]]).L;
  assert.ok(band(r(two()), 400, 500, .2) > -8); assert.ok(band(r(two({ solo: true })), 400, 500, .2) < -60); assert.ok(band(r(two({}, { eq: { lc: 1500 } })), 400, 500, .2) < -18); assert.ok(band(r(two({}, { on: false })), 400, 500, .2) < -60);
});
test('the bus compressor follows its curve and leaves quiet notes alone', () => {
  const c = new Compressor(SR); c.set({ on: true, thr: -20, ratio: 4, knee: 0, att: 5, rel: 100, gain: 0, auto: false, sc: 20, mix: 1 }); assert.equal(c.curve(-30), 0); assert.ok(Math.abs(c.curve(-8) + 9) < 1e-9);
  const run = lv => { const g = 10 ** (lv / 20) * Math.SQRT2, L = Float32Array.from({ length: SR }, (_, i) => g * Math.sin(2 * Math.PI * 110 * i / SR)), R = L.slice(); for (let i = 0; i < SR; i += 16) c.run(L.subarray(i, i + 16), R.subarray(i, i + 16), 16); return rms(L, .7, 1); };
  assert.ok(Math.abs(run(-30) + 30) < .4); const y = run(-8); assert.ok(y < -14 && y > -20, y);
});
test('MIDI clock with Bluetooth jitter: tempo settles and the pattern stays locked', () => {
  const c = core(eighths()), ev = [[0, { t: 'ext', on: true }], [0, on(33)], [.5, { t: 'clockStart' }]], iv = 2.5 / 100; let sd = 3; const rn = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 24 * 20; i++) { const t = .5 + i * iv + rn() * .008; ev.push([t, { t: 'clock', ms: t * 1000 }]); }
  const s = starts(c, 12, ev); assert.ok(Math.abs(c.ext.q - 100) < 1.5, c.ext.q); const late = s.filter(x => x.t > 6).map(x => { const b = (x.t - .5) / .3; return Math.abs(b - Math.round(b)) * 300; }); assert.ok(Math.max(...late) < 20, Math.max(...late));
});

const clocks = (c, sec, ev) => { render(c, sec, ev); return c.clk.out; };
test('clock out: one even stream through start, count-in, key-started patterns, stop and panic', () => {
  const o = clocks(core(eighths(), { click: { count: 1 } }), 8, [[0, { t: 'send', on: true }], [.51, on(33)], [1.13, off(33)], [1.4, on(35)], [1.93, off(35)], [2.2, { t: 'play' }], [5.07, { t: 'stop' }], [5.6, { t: 'patch', patch: sine() }], [6.3, { t: 'panic' }]]);
  assert.ok(o.every(x => x[1] === 0xf8), 'no start or stop unless asked for'); const step = 60000 / 120 / 24; assert.ok(Math.abs(o.length - 8000 / step) <= 1); o.slice(1).forEach((x, i) => assert.ok(Math.abs(x[0] - o[i][0] - step) < .7, `gap ${x[0] - o[i][0]} at ${x[0]}`));
});
test('clock out with start and stop: lined up with beat 1', () => {
  const o = clocks(core(sine()), 4, [[0, { t: 'send', on: true, ss: true }], [1, { t: 'play' }], [3, { t: 'stop' }]]), at = b => o.filter(x => x[1] === b).map(x => x[0]);
  assert.equal(at(0xfa).length, 1); assert.equal(at(0xfc).length, 1); const s = o.findIndex(x => x[1] === 0xfa); assert.equal(o[s + 1][1], 0xf8, 'the first pulse comes right after start'); assert.equal(o[s + 1][0], o[s][0]);
  assert.equal(o.filter(x => x[0] >= at(0xfa)[0] && x[0] < at(0xfc)[0] && x[1] === 0xf8).length, 96, '4 beats in 2 seconds');
  const c = clocks(core(sine(), { click: { count: 1 } }), 3, [[0, { t: 'send', on: true, ss: true }], [0, { t: 'play' }]]); assert.ok(Math.abs(c.find(x => x[1] === 0xfa)[0] - 2000) < 1, 'start waits for the count-in');
  const off = clocks(core(sine()), 2, [[0, { t: 'send', on: true, ss: true }], [0, { t: 'play' }], [1, { t: 'send', on: false }]]); assert.equal(off.at(-1)[1], 0xfc, 'switching off while playing sends stop');
});
test('clock out: silent when off, follows tempo, never echoes an outside clock', () => {
  assert.equal(clocks(core(sine()), 1, [[0, { t: 'play' }]]).length, 0);
  const f = clocks(core(sine()), 2, [[0, { t: 'send', on: true }], [0, { t: 'time', time: { bpm: 60, sig: '4/4', pulse: 'quarter' } }]]); assert.ok(Math.abs(f.length - 48) <= 1);
  assert.equal(clocks(core(sine()), 1, [[0, { t: 'ext', on: true }], [0, { t: 'send', on: true }]]).length, 0);
});
