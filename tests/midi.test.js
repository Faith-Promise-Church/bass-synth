import test from 'node:test';
import assert from 'node:assert/strict';
import { Midi, parseBle, Router, programBytes, sameProgram } from '../js/midi.js';
import { decodeFlac } from '../js/flac.js';
import { bank } from './util.js';
import { readFileSync } from 'node:fs';
import { ClockOut } from '../js/clockout.js';
import { SETTINGS, clone, repair, freshState, makePatch, merge, ivName, noteName, steps, makeSection } from '../js/model.js';
const ble = a => { const o = []; parseBle(Uint8Array.from(a), m => o.push(m)); return o; };
test('Bluetooth MIDI packets', () => {
  assert.deepEqual(ble([0x80, 0x90, 0x90, 36, 100]), [[0x90, 36, 100]]);
  assert.deepEqual(ble([0x80, 0x90, 0x90, 36, 100, 0x91, 0x80, 36, 0]), [[0x90, 36, 100], [0x80, 36, 0]], 'two messages');
  assert.deepEqual(ble([0x80, 0x90, 0x90, 36, 100, 40, 90, 0x92, 43, 80]), [[0x90, 36, 100], [0x90, 40, 90], [0x90, 43, 80]], 'running status, with and without a new timestamp');
  assert.deepEqual(ble([0x80, 0x90, 0x90, 36, 100, 0x91, 0xf8, 0x92, 40, 90]), [[0x90, 36, 100], [0xf8], [0x90, 40, 90]], 'clock in the middle');
  assert.deepEqual(ble([0x80, 0x90, 0xc0, 5, 0x91, 0xe0, 0, 64]), [[0xc0, 5], [0xe0, 0, 64]]);
  assert.deepEqual(ble([0x80, 0x90, 0xf0, 1, 2, 3, 0x91, 0xf7, 0x92, 0xb0, 64, 127]).at(-1), [0xb0, 64, 127], 'sysex is skipped');
  assert.deepEqual(ble([0x80, 0x90, 0x90, 36]), [], 'cut short'); assert.deepEqual(ble([0x80]), []);
});
const rig = (over = {}) => { const s = merge(SETTINGS.midi, over), log = [], t = { send: m => log.push(m), note: (n, v) => log.push(['on', n, +v.toFixed(2)]), noteOff: n => log.push(['off', n]), action: a => log.push(a), knob: (k, v) => log.push([k, +v.toFixed(2)]), program: n => log.push(['pc', n]), lost: () => log.push('lost') }; const r = new Router(() => s, t); return { r, log, go: (...m) => { log.length = 0; for (const x of m) r.handle('p', x, 5); return clone(log); } }; };
test('notes, pedal, wheel, bend and program change', () => {
  const { go } = rig(); assert.deepEqual(go([0x90, 36, 127], [0x90, 36, 0], [0x85, 40, 0]), [['on', 36, 1], ['off', 36], ['off', 40]]);
  assert.deepEqual(go([0xb0, 64, 127], [0xb0, 64, 0], [0xb0, 1, 127], [0xe0, 0, 64], [0xe0, 127, 127], [0xe0, 0, 0], [0xc0, 3]), [{ t: 'pedal', d: true }, { t: 'pedal', d: false }, { t: 'wheel', v: 1 }, { t: 'bend', v: 0 }, { t: 'bend', v: 1 }, { t: 'bend', v: -1 }, ['pc', 3]]);
});
test('channel filter, switched-off devices and velocity curves', () => { assert.deepEqual(rig({ channel: 2 }).go([0x90, 36, 100], [0x91, 36, 127]), [['on', 36, 1]]); assert.deepEqual(rig({ off: { p: true } }).go([0x90, 36, 100]), []); assert.deepEqual(rig({ vel: 'fixed' }).go([0x90, 36, 10]), [['on', 36, .8]]); });
test('mapped buttons fire once per press, knobs follow, and mapped keys do not play', () => {
  const { go } = rig({ maps: { fadeOut: { kind: 'cc', ch: 1, num: 20 }, tone: { kind: 'cc', ch: 1, num: 21 }, next: { kind: 'note', ch: 1, num: 108 } } });
  assert.deepEqual(go([0xb0, 20, 127], [0xb0, 20, 127], [0xb0, 20, 0], [0xb0, 20, 127]), ['fadeOut', 'fadeOut']); assert.deepEqual(go([0xb0, 21, 127]), [['tone', 1]]); assert.deepEqual(go([0x90, 108, 90], [0x80, 108, 0]), ['next']);
});
test('learn takes the next control and nothing else happens', () => { const { r, go } = rig(); let got; r.learn = b => { got = b; }; assert.deepEqual(go([0xb2, 33, 1]), []); assert.deepEqual(got, { kind: 'cc', ch: 3, num: 33 }); });
test('clock is ignored unless it is asked for; a lost link lets go of notes', () => { assert.deepEqual(rig().go([0xf8]), []); assert.deepEqual(rig({ ext: true }).go([0xf8], [0xfa], [0xfc]), [{ t: 'clock', ms: 5 }, { t: 'clockStart' }, { t: 'clockStop' }]); assert.deepEqual(rig().go(null), ['lost']); });

test('saved data: round trip, damage and missing parts', () => {
  const s = freshState(); assert.deepEqual(repair(clone(s)), s); for (const bad of [null, 5, {}, { patches: [] }, { patches: 'x' }]) assert.ok(repair(bad).patches.length > 5);
  const r = repair({ patches: [{ id: 'a', name: 'Mine', layers: [{ engine: 'mini', filt: { cut: 99 } }], lo: 'x' }], sets: [{ items: [{ patchId: 'a', bpm: 71 }, { patchId: 'gone' }] }], set: 9, item: 9, patch: 'gone' });
  assert.equal(r.patches[0].layers[0].filt.cut, 99); assert.equal(r.patches[0].lo, 21); assert.equal(r.patches[0].sections.length, 4); assert.equal(r.sets[0].items.length, 1); assert.equal(r.set, 0); assert.equal(r.item, 0); assert.equal(r.patch, 'a'); assert.equal(r.settings.click.tone, 'beep');
});
test('patches: at most 4 layers and 8 sections, always 32 steps', () => { const p = makePatch({ layers: Array(9).fill({ engine: 'basic' }), sections: Array(12).fill({ name: 'x' }) }); assert.equal(p.layers.length, 4); assert.equal(p.sections.length, 8); assert.equal(makeSection({ steps: steps('x-') }).steps.length, 32); });
test('names', () => { assert.equal(noteName(28), 'E1'); assert.equal(noteName(60), 'C4'); assert.deepEqual([0, 3, 7, 12, -5, -12, 14].map(ivName), ['1', 'b3', '5', '8', '-5', '-8', "2'"]); });
test('clock out evens out bursts of audio, with and without send times', () => {
  const step = 27.7; let sd = 9; const rn = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  for (const timed of [true, false]) {
    let now = 5000; const sent = [], q = [], c = new ClockOut((b, at) => sent.push(at ?? now), () => timed, () => now, (f, ms) => q.push([now + ms + rn() * 2.5, f]), t => { now = Math.max(now, t); });
    const arr = Array.from({ length: 200 }, (_, i) => [Math.ceil(i * step / 10.7) * 10.7 + 5000 + rn() * 3, i * step]);                                    // delivered in 10.7 ms bursts, up to 3 ms late
    for (const [when, t] of arr) { q.sort((a, b) => a[0] - b[0]); while (q.length && q[0][0] <= when) { const [w, f] = q.shift(); now = w; f(); } now = when; c.pulses([[t, 0xf8]]); } while (q.length) { q.sort((a, b) => a[0] - b[0]); const [w, f] = q.shift(); now = w; f(); }
    assert.equal(sent.length, 200); const d = sent.slice(40).map((t, i, a) => (i ? t - a[i - 1] - step : 0)); assert.ok(Math.max(...d.map(Math.abs)) < 1.2, `${timed} ${Math.max(...d.map(Math.abs))}`);
  }
});
test('clock goes to exactly one place: the chosen port, a cable to the Nord, then Bluetooth', () => {
  const mk = (names, want) => { const m = new Midi(() => {}), log = []; m.access = { inputs: new Map(), outputs: new Map(names.map((n, i) => [i, { id: i, name: n, state: 'connected', send: b => log.push(n) }])) }; m.send([0xf8], undefined, want); return log; };
  assert.deepEqual(mk(['USB Interface', 'WIDI Master', 'WIDI Master Bluetooth']), ['WIDI Master']); assert.deepEqual(mk(['WIDI Master', 'Nord Stage 4 MIDI']), ['Nord Stage 4 MIDI']); assert.deepEqual(mk(['WIDI Master', 'Nord Stage 4 MIDI'], 'WIDI Master'), ['WIDI Master']); assert.deepEqual(mk(['Session 1', 'Scarlett']), ['Scarlett']); assert.deepEqual(mk(['WIDI Master'], 'Gone'), ['WIDI Master']); assert.deepEqual(mk([]), []);
});
test('programs: learned with their bank, sent back the same, matched when they arrive', () => {
  const { r, log } = rig(); let got; r.progLearn = p => { got = p; }; for (const m of [[0xb0, 0, 0], [0xb0, 32, 2], [0xc0, 17]]) r.handle('p', m, 0);
  assert.deepEqual(got, { ch: 1, msb: 0, lsb: 2, pc: 17 }); assert.ok(!log.some(x => x[0] === 'pc'), 'learning does not change the song'); assert.deepEqual(programBytes(got), [[0xb0, 0, 0], [0xb0, 32, 2], [0xc0, 17]]); assert.deepEqual(programBytes({ ch: 3, pc: 5 }), [[0xc2, 5]]);
  assert.ok(sameProgram(got, { ...got })); assert.ok(!sameProgram(got, { ...got, lsb: 1 })); assert.ok(sameProgram({ ch: 1, pc: 5 }, { ch: 1, msb: 0, lsb: 0, pc: 5 })); assert.ok(!sameProgram(null, got));
});
test('the built-in decoder matches ffmpeg sample for sample', () => {
  for (const name of ['finger', 'pick', 'upright']) { const ref = bank(name); ref.data.forEach((want, i) => { const f = readFileSync(new URL(`../samples/${name}-${i + 1}.flac`, import.meta.url)), { data, rate } = decodeFlac(f.buffer.slice(f.byteOffset, f.byteOffset + f.length)); assert.equal(rate, 44100); assert.equal(data.length - 4, want.length); let bad = 0; for (let k = 0; k < want.length; k++) if (data[k] !== want[k]) bad++; assert.equal(bad, 0, `${name} ${i + 1}`); }); }
  assert.throws(() => decodeFlac(new ArrayBuffer(8)));
});
