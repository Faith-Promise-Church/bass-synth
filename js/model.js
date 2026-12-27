// Everything that is saved: patches, set lists and settings. Plain data, with defaults, factory sounds and a repair step for old or imported files.
export const VERSION = 1;
export const uid = () => Math.random().toString(36).slice(2, 10);
export const clone = o => JSON.parse(JSON.stringify(o));
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
/** Defaults with changes laid over them. Arrays are replaced, except arrays of objects, which merge item by item. */
export function merge(base, over) {
  if (over === undefined || over === null) return clone(base);
  if (Array.isArray(base)) return Array.isArray(over) ? (isObj(base[0]) ? base.map((b, i) => merge(b, over[i])) : clone(over)) : clone(base);
  if (isObj(base)) { const o = {}; for (const k in base) o[k] = merge(base[k], isObj(over) ? over[k] : undefined); if (isObj(over)) for (const k in over) if (!(k in o)) o[k] = clone(over[k]); return o; }
  return typeof over === typeof base || base === null ? over : base;
}

export const ENGINES = [
  { id: 'upright', name: 'Upright', note: 'Recorded double bass, plucked', group: 'Real basses' },
  { id: 'finger', name: 'P-Bass finger', note: 'Recorded bass, played with the fingers', group: 'Real basses' },
  { id: 'pick', name: 'P-Bass pick', note: 'Recorded bass, played with a pick', group: 'Real basses' },
  { id: 'mini', name: 'Minimoog', note: '3 oscillators, ladder filter', group: 'Classic synths' },
  { id: 'ob', name: 'OB', note: '2 oscillators, smooth 12 or 24 dB filter', group: 'Classic synths' },
  { id: 'juno', name: 'Juno', note: 'Saw, pulse and sub, clean filter', group: 'Classic synths' },
  { id: 'ms20', name: 'Korg MS-20', note: 'High-pass and low-pass that scream', group: 'Classic synths' },
  { id: 'basic', name: 'Basic oscillators', note: 'Sine, triangle, saw, square, pulse', group: 'Oscillators' },
];
export const engineOf = id => ENGINES.find(e => e.id === id) || ENGINES[7];
export const isSampled = id => id === 'upright' || id === 'finger' || id === 'pick';
export const OSCS = { mini: 3, ob: 2, juno: 2, ms20: 2, basic: 2 };
export const WAVES = { sine: 'Sine', tri: 'Triangle', shark: 'Shark', saw: 'Saw', square: 'Square', pulse: 'Pulse' };
export const ENGINE_WAVES = { mini: ['tri', 'shark', 'saw', 'square', 'pulse'], ob: ['saw', 'pulse', 'tri'], juno: ['saw', 'pulse'], ms20: ['tri', 'saw', 'pulse', 'square'], basic: ['sine', 'tri', 'saw', 'square', 'pulse'] };

const EQ = { on: true, lc: 20, lf: 90, lg: 0, m1f: 280, m1g: 0, m1q: .9, m2f: 1200, m2g: 0, m2q: .9, hf: 3500, hg: 0, hc: 20000 };
const LAYER = {
  id: '', engine: 'basic', on: true, solo: false, lvl: .75, oct: 0, semi: 0, vel: .5, fx: true, eq: EQ,
  env: { a: .003, d: .3, s: 1, r: .12 },
  // recorded basses
  tone: 1, mute: 0, sus: 0,
  // synths
  osc: [{ wave: 'saw', semi: 0, fine: 0, lvl: 1, pw: .5 }, { wave: 'saw', semi: 0, fine: 5, lvl: 0, pw: .5 }, { wave: 'saw', semi: 0, fine: -4, lvl: 0, pw: .5 }],
  sub: 0, subWave: 'square', subOct: -1, noise: 0, drift: .3, uni: 0,
  filt: { cut: 600, res: .1, drive: .2, env: .3, key: .3, hp: 10, hres: 0, slope: 24 }, fenv: { a: .002, d: .3, s: .3, r: .15 }, velF: .4,
  lfo: { rate: 4, shape: 'sine', pitch: 0, pwm: 0, cut: 0 },
};
const o = (wave, lvl, semi = 0, fine = 0, pw = .5) => ({ wave, lvl, semi, fine, pw });
/** The starting point of each sound. */
const START = {
  upright: { env: { a: .001, d: .3, s: 1, r: .16 }, vel: .6 },
  finger: { env: { a: .001, d: .3, s: 1, r: .09 }, vel: .6 },
  pick: { env: { a: .001, d: .3, s: 1, r: .07 }, vel: .5 },
  mini: { osc: [o('saw', .9), o('saw', .8, 0, 6), o('square', .3, 12, -4)], filt: { cut: 260, res: .18, drive: .4, env: .42, key: .35 }, fenv: { a: .002, d: .38, s: .22, r: .15 }, drift: .4 },
  ob: { osc: [o('saw', .9, 0, -5), o('pulse', .8, 0, 6, .4), o('saw', 0)], filt: { cut: 420, res: .22, drive: .2, env: .36, key: .4, slope: 12 }, fenv: { a: .004, d: .5, s: .3, r: .2 }, uni: .25, drift: .5 },
  juno: { osc: [o('saw', .55, 12), o('pulse', .5, 12, 0, .4), o('saw', 0)], sub: .9, subOct: 0, filt: { cut: 380, res: .16, drive: .1, env: .32, key: .4, hp: 20 }, fenv: { a: .003, d: .45, s: .35, r: .2 }, lfo: { rate: .7, shape: 'tri', pwm: .4 }, drift: .05 },
  ms20: { osc: [o('saw', .9), o('square', .5, 12, 3), o('saw', 0)], filt: { cut: 300, res: .55, drive: .5, env: .45, key: .4, hp: 30, hres: .2 }, fenv: { a: .002, d: .25, s: .2, r: .12 }, drift: .35 },
  basic: { osc: [o('sine', 1), o('tri', 0), o('saw', 0)], filt: { cut: 9000, res: 0, drive: 0, env: 0, key: 0 }, fenv: { a: .002, d: .3, s: 1, r: .15 }, drift: 0, env: { a: .006, d: .3, s: 1, r: .12 } },
};
export function makeLayer(engine, over = {}) { return merge(merge(merge(LAYER, { id: uid(), engine }), START[engine] || {}), over); }

export const FX = {
  lows: 150,
  drive: { on: false, type: 'warm', amt: .35, tone: .7, mix: 1 },
  filter: { on: false, cut: 180, sens: .6, res: .5, decay: .3, mix: 1 },
  phaser: { on: false, rate: .4, depth: .6, fb: .3, mix: .7 },
  chorus: { on: false, mode: '1', rate: .6, depth: .4, mix: .7 },
  delay: { on: false, time: '1/8.', fb: .3, tone: .5, mix: .25 },
  reverb: { on: false, size: .35, damp: .5, mix: .2 },
};

// patterns -------------------------------------------------------------------------------------------------------------
const STEP = { s: 0, iv: 0, v: 2, sl: false };
/** x is a note, X an accent, o a soft note, - holds the note before it, . is a rest. iv lists the interval of each note in turn. */
export function steps(str, iv = [], slides = []) {
  let k = 0; return [...str.replace(/\s/g, '')].map(c => { const n = 'xXo'.includes(c); const st = { s: n ? 1 : c === '-' ? 2 : 0, iv: n ? iv[k] || 0 : 0, v: c === 'X' ? 3 : c === 'o' ? 1 : 2, sl: n && slides.includes(k) }; if (n) k++; return st; });
}
const SECTION = { id: '', name: 'Verse', kind: 'pattern', rate: '1/8', len: 8, gate: .85, swing: 0, steps: [STEP], arp: 'up', octs: 1, arpReset: true, latch: false };
export function makeSection(over = {}) { const s = { ...clone(SECTION), id: uid(), ...clone(over) }; s.len = Math.max(1, Math.min(32, s.len || s.steps.length)); while (s.steps.length < 32) s.steps.push(clone(STEP)); s.steps = s.steps.slice(0, 32).map(x => ({ ...STEP, ...x })); return s; }
const pat = (name, rate, str, iv, x = {}) => ({ name, kind: 'pattern', rate, steps: steps(str, iv, x.slides), len: str.replace(/\s/g, '').length, gate: x.gate ?? .85, swing: x.swing || 0, sig: x.sig || '4/4' });
const arp = (name, rate, str, mode, octs, x = {}) => ({ ...pat(name, rate, str, [], x), kind: 'arp', arp: mode, octs });
export const PATTERNS = [
  pat('Whole notes', '1/8', 'x-------', [], { gate: .95 }),
  pat('Half notes', '1/8', 'x---x---', [], { gate: .95 }),
  pat('Quarters', '1/8', 'x-x-x-x-', [], { gate: .7 }),
  pat('Driving eighths', '1/8', 'XxxxXxxx', [], { gate: .8 }),
  pat('Eighths, walk up at the end', '1/8', 'Xxxxxxxx', [0, 0, 0, 0, 0, 0, 7, 10], { gate: .85 }),
  pat('Dotted push', '1/16', 'X-----x-----x---', [], { gate: .85 }),
  pat('Kick lock', '1/16', 'X-....x-x-....x-', [], { gate: .8 }),
  pat('Root and five', '1/8', 'X--xx---', [0, 0, 7], { gate: .85 }),
  pat('Octave bounce', '1/8', 'xoxoxoxo', [0, 12, 0, 12, 0, 12, 0, 12], { gate: .6 }),
  pat('Sixteenth pulse', '1/16', 'XoxoXoxoXoxoXoxo', [], { gate: .55 }),
  pat('Synth line', '1/16', 'X.xx.x.xX.xx.xx.', [0, 0, 12, 0, 10, 0, 0, 12, 7, 10], { gate: .6, slides: [2, 7] }),
  pat('Slow slide', '1/8', 'x-----x-', [0, -5], { gate: .95, slides: [1] }),
  pat('6/8 whole bar', '1/8', 'x-----', [], { gate: .95, sig: '6/8' }),
  pat('6/8 pulse', '1/8', 'X--x-x', [], { gate: .85, sig: '6/8' }),
  pat('6/8 eighths', '1/8', 'XxxXxx', [], { gate: .8, sig: '6/8' }),
  arp('Arp up', '1/8', 'xxxxxxxx', 'up', 1, { gate: .8 }),
  arp('Arp up and down', '1/16', 'xxxxxxxxxxxxxxxx', 'updown', 2, { gate: .6 }),
  arp('Arp octaves', '1/8', 'XxxxXxxx', 'up', 2, { gate: .7 }),
  arp('Arp as played', '1/8', 'xxxxxxxx', 'played', 1, { gate: .8 }),
  arp('6/8 arp', '1/8', 'XxxXxx', 'up', 1, { gate: .85, sig: '6/8' }),
];
export const sectionFrom = (name, patName) => { const p = PATTERNS.find(x => x.name === patName); return makeSection({ ...p, name }); };
const SECTIONS = () => [sectionFrom('Verse', 'Half notes'), sectionFrom('Chorus', 'Driving eighths'), sectionFrom('Bridge', 'Octave bounce'), makeSection({ name: 'Down', kind: 'keys', steps: steps('x-------') })];

// patches --------------------------------------------------------------------------------------------------------------
const PATCH = {
  id: '', name: 'New patch', vol: .8, layers: [], fx: FX,
  prio: 'low', lo: 21, hi: 59, oct: 0, legato: true, glide: 0, glideMode: 'legato', bend: 2, wheel: 'cut', pedal: true,
  sections: [], sec: 0, patOn: false, time: { bpm: 90, sig: '4/4', pulse: 'quarter' },
  fadeIn: { v: 4, u: 'sec' }, fadeOut: { v: 8, u: 'sec', stop: true },
};
export function makePatch(over = {}) {
  const { layers, sections, ...rest } = over, p = merge(PATCH, { ...rest, id: rest.id || uid() });
  p.layers = (layers && layers.length ? layers : [makeLayer('basic')]).slice(0, 4).map(l => ({ ...makeLayer(l.engine, l), id: l.id || uid() }));
  p.sections = (sections && sections.length ? sections : SECTIONS()).slice(0, 8).map(s => makeSection({ ...s, id: s.id || uid() }));
  return p;
}
const L = makeLayer;
export function factoryPatches() {
  const p = (name, layers, x = {}) => makePatch({ id: 'f-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, layers, ...x });
  return [
    p('P-Bass Finger', [L('finger')]),
    p('P-Bass Pick', [L('pick')], { fx: { drive: { on: true, type: 'warm', amt: .3, mix: .6 } } }),
    p('P-Bass Old Strings', [L('finger', { tone: .52, mute: .18, eq: { lg: 1.5, m2g: -2 } })]),
    p('Palm Mute Pick', [L('pick', { mute: .55, tone: .8, lvl: .9 })]),
    p('Upright', [L('upright')]),
    p('Upright and Sub', [L('upright', { lvl: .74 }), L('basic', { lvl: .42, fx: false, eq: { hc: 400 }, env: { a: .02, d: .4, s: .7, r: .15 } })]),
    p('Finger and Sub', [L('finger', { lvl: .74 }), L('basic', { lvl: .45, fx: false, env: { a: .02, d: .3, s: 1, r: .12 } })]),
    p('Pick and Mini', [L('pick', { lvl: .68, eq: { lc: 110 } }), L('mini', { lvl: .62, fx: false, filt: { cut: 170, env: .25 } })], { fx: { chorus: { on: true, mode: '1', mix: .35 } } }),
    p('Mini Round', [L('mini', { osc: [o('tri', 1), o('saw', .5, 0, 5), o('square', .15, 12, -3)], filt: { cut: 210, env: .28, res: .1 } })]),
    p('Mini Fat', [L('mini')], { glide: .06 }),
    p('Mini Pedal', [L('mini', { osc: [o('saw', 1), o('saw', .9, 0, 9), o('saw', .4, 12, -6)], filt: { cut: 320, env: .12, res: .08, drive: .55 }, fenv: { a: .01, d: 1.2, s: .6, r: .4 }, env: { a: .01, d: .5, s: 1, r: .35 } })], { glide: .09, glideMode: 'legato' }),
    p('OB Brass Bass', [L('ob', { filt: { cut: 360, env: .5, res: .15 }, fenv: { a: .03, d: .7, s: .4, r: .25 } })]),
    p('OB Wide', [L('ob', { uni: .6, lvl: .7, eq: { lc: 90 } }), L('basic', { lvl: .5, fx: false })], { fx: { chorus: { on: true, mode: 'wide', rate: .35, depth: .5, mix: .5 } } }),
    p('Juno Sub', [L('juno', { osc: [o('saw', .25, 12), o('pulse', .2, 12), o('saw', 0)], sub: 1, filt: { cut: 240, env: .2, res: .05 } })]),
    p('Juno Chorus', [L('juno')], { fx: { lows: 120, chorus: { on: true, mode: '1', mix: .8 } } }),
    p('MS-20 Growl', [L('ms20', { lvl: .7 })], { fx: { drive: { on: true, type: 'tube', amt: .35, mix: .6 } } }),
    p('MS-20 Pluck', [L('ms20', { filt: { cut: 140, res: .68, env: .62, drive: .4 }, fenv: { a: .001, d: .16, s: .05, r: .1 }, env: { a: .001, d: .5, s: .5, r: .1 }, lvl: .95 })]),
    p('Sine Sub', [L('basic')]),
    p('Square Sub', [L('basic', { osc: [o('square', .8), o('sine', .5), o('saw', 0)], filt: { cut: 420, key: .5 } })]),
    p('808 Boom', [L('basic', { osc: [o('sine', 1), o('tri', .15), o('saw', 0)], filt: { cut: 1200, drive: .45, env: 0 }, env: { a: .002, d: 2.4, s: 0, r: .5 } })], { glide: .08, legato: false }),
  ];
}

// set lists and settings -----------------------------------------------------------------------------------------------
export const makeItem = (patchId, over = {}) => ({ id: uid(), patchId, name: '', bpm: null, sig: null, note: '', nord: null, ...over });
export const SETTINGS = {
  vol: .8, split: false, launch: 'bar', keyStart: true, onChange: 'same', theme: 'dark', sink: '', keys: true, lock: false, silent: false,
  comp: { on: true, thr: -18, ratio: 3, knee: 6, att: 15, rel: 140, gain: 0, auto: true, sc: 60, mix: 1 },
  click: { on: false, tone: 'beep', sub: 'off', accent: 1, beat: .8, subLvl: .5, vol: .7, count: 0 },
  midi: { off: {}, channel: 0, vel: 'normal', maps: {}, pc: true, ext: false, send: false, sendTo: '', trust: false, startStop: false, ble: '' },
};
export function freshState() {
  const patches = factoryPatches(), id = n => patches.find(p => p.name === n).id;
  return { version: VERSION, patches, sets: [{ id: uid(), name: 'My set', items: ['P-Bass Finger', 'Upright', 'Finger and Sub', 'Mini Round', 'Juno Chorus', 'Sine Sub'].map(n => makeItem(id(n))) }], set: 0, item: 0, patch: id('P-Bass Finger'), settings: clone(SETTINGS) };
}
/** Accepts anything that was saved or exported and returns a complete, valid state. */
export function repair(s) {
  const f = freshState(); if (!isObj(s) || !Array.isArray(s.patches) || !s.patches.length) return f;
  const patches = s.patches.filter(isObj).map(p => makePatch(p)), has = new Set(patches.map(p => p.id));
  const sets = (Array.isArray(s.sets) ? s.sets : []).filter(isObj).map(x => ({ id: x.id || uid(), name: String(x.name || 'Set'), items: (Array.isArray(x.items) ? x.items : []).filter(i => i && has.has(i.patchId)).map(i => ({ ...makeItem(i.patchId), ...i })) }));
  if (!sets.length) sets.push({ id: uid(), name: 'My set', items: [makeItem(patches[0].id)] });
  const set = Math.min(Math.max(0, s.set | 0), sets.length - 1), item = Math.min(Math.max(-1, Number.isInteger(s.item) ? s.item : 0), sets[set].items.length - 1);
  return { version: VERSION, patches, sets, set, item, patch: has.has(s.patch) ? s.patch : patches[0].id, settings: merge(SETTINGS, s.settings) };
}

export const NOTE = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
export const noteName = n => NOTE[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1);
const IV = ['1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];
/** Interval above or below the root: 1, b3, 5, 8 (an octave up), -5 (the 5 below). */
export const ivName = i => (i === 12 ? '8' : i === 24 ? '15' : i > 12 ? IV[i % 12] + "'" : i < 0 ? (i === -12 ? '-8' : '-' + IV[((i % 12) + 12) % 12]) : IV[i]);
export const fadeSeconds = (f, q, bar) => (f.u === 'bars' ? f.v * bar * 60 / q : f.v);
