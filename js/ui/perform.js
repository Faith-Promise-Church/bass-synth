// The stage screen: only what is touched while playing.
import { h, btn, fader, hold, icon, piano, pick, seg, sheet, stepper, toggle, field, row } from './kit.js';
import { engineOf, isSampled, noteName } from '../model.js';
import { CLICK_TONES } from '../engine/click.js';
import { SIGS, isCompound, meter } from '../engine/time.js';

/** Start and stop, tempo, position, click, device lights. Shared by Perform and Edit. */
export function topBar(app) {
  const play = btn({ icon: 'play', title: 'Start', cls: 'play', onclick: () => app.action('play') }), bpm = h('button', { type: 'button', class: 'bpm', 'aria-label': 'Tempo and time signature', onclick: () => tempoSheet(app) }, h('b'), h('small')), dots = h('div', { class: 'dots', 'aria-hidden': 'true' }), pos = h('b', { class: 'pos' });
  const click = btn({ icon: 'click', label: 'Click', cls: 'click', onclick: () => app.action('click') }), clickSet = btn({ icon: 'down', title: 'Click settings', cls: 'clickset', onclick: () => clickSheet(app) });
  const midi = h('button', { type: 'button', class: 'chip', onclick: () => app.go('edit', 'midi') }, icon('midi'), h('span')), split = h('button', { type: 'button', class: 'chip', onclick: () => app.go('edit', 'master') }, icon('split'), h('span'));
  const el = h('div', { class: 'top' }, h('div', { class: 'tr' }, play, hold(btn({ icon: 'minus', title: 'Slower' }), () => app.setTime({ bpm: Math.round(app.time.bpm) - 1 })), bpm, hold(btn({ icon: 'plus', title: 'Faster' }), () => app.setTime({ bpm: Math.round(app.time.bpm) + 1 })), btn({ label: 'Tap', cls: 'tap', onclick: () => app.tap() }), h('div', { class: 'where' }, dots, pos), h('div', { class: 'cg' }, click, clickSet)),
    h('div', { class: 'tr end' }, midi, split, btn({ icon: 'panic', title: 'Panic: stop all sound', cls: 'pan', onclick: () => app.action('panic') }), app.mode === 'perform' ? btn({ icon: 'edit', label: 'Edit', onclick: () => app.go('edit') }) : btn({ icon: 'check', label: 'Perform', cls: 'main', onclick: () => app.go('perform') })));
  let n = 0;
  return { el,
    paint() {
      const t = app.time, m = meter(t.sig); bpm.firstChild.textContent = app.set.midi.ext && app.live.q ? app.live.q.toFixed(1) : t.bpm; bpm.lastChild.textContent = `BPM ${t.sig}`; if (n !== m.beats) { n = m.beats; dots.replaceChildren(...Array.from({ length: n }, () => h('i'))); }
      click.classList.toggle('on', app.set.click.on); click.setAttribute('aria-pressed', app.set.click.on); bpm.classList.toggle('sending', app.set.midi.send);
      const ins = app.midi.inputs(), on = ins.find(p => p.state === 'on' && !app.set.midi.off[p.id]); midi.classList.toggle('ok', !!on); midi.classList.toggle('wait', !on && app.midi.state === 'searching'); midi.lastChild.textContent = on ? on.name : app.midi.state === 'searching' ? 'Reconnecting' : 'No MIDI'; midi.setAttribute('aria-label', 'MIDI: ' + midi.lastChild.textContent);
      split.classList.toggle('cue', app.set.split); split.lastChild.textContent = app.set.split ? 'L bass, R click' : 'Stereo'; split.setAttribute('aria-label', 'Output: ' + split.lastChild.textContent);
    },
    frame(l) {
      if (this.run !== l.run) { this.run = l.run; play.classList.toggle('on', l.run); play.replaceChildren(icon(l.run ? 'stop' : 'play')); play.setAttribute('aria-label', l.run ? 'Stop' : 'Start'); }
      const m = meter(app.time.sig), b = l.run ? Math.floor(l.pos / m.beat + 1e-6) : -1, i = b < 0 && l.run ? ((b % m.beats) + m.beats) % m.beats : b >= 0 ? b % m.beats : -1; const key = l.run ? (l.pos < 0 ? 'c' + i : Math.floor(b / m.beats) + 1 + '.' + (i + 1)) : '1.1';
      if (key !== this.k) { this.k = key; pos.textContent = l.run && l.pos < 0 ? 'Count ' + (i + 1) : key; [...dots.children].forEach((d, j) => d.classList.toggle('on', j === i)); }
      if (app.set.midi.ext && l.q) bpm.firstChild.textContent = l.q.toFixed(1);
    } };
}
export function tempoSheet(app) {
  sheet('Tempo', () => { const pulse = h('div'), draw = () => pulse.replaceChildren(isCompound(app.time.sig) ? field('The tempo counts', seg({ label: 'The tempo counts', options: [['quarter', 'Quarter notes'], ['dotted', 'Dotted quarters']], get: () => app.time.pulse, set: v => app.setTime({ pulse: v }) })) : ''); draw();
    return [stepper({ label: 'BPM', min: 30, max: 300, step: .5, get: () => app.time.bpm, set: v => app.setTime({ bpm: v }) }), field('Time signature', seg({ label: 'Time signature', cls: 'wrap', options: SIGS.map(s => [s, s]), get: () => app.time.sig, set: v => { app.setTime({ sig: v }); draw(); } })), pulse, toggle({ label: 'Send clock to the keyboard', get: () => app.set.midi.send, set: v => app.sendClock(v) }), h('p', { class: 'help', text: app.item ? 'Saved with this song in the set list.' : 'Saved with this patch.' })]; });
}
export function clickSheet(app) { sheet('Click', () => clickControls(app)); }
export function clickControls(app) {
  const c = app.set.click, set = f => app.setting(f), au = () => app.audio.send({ t: 'audition' });
  const f = (label, k, d) => { const x = fader({ label, def: d, get: () => c[k], set: v => set(() => { c[k] = v; }) }); return h('div', { class: 'strip' }, h('span', { class: 'lab', text: label }), x.el, x.val); };
  return [toggle({ label: 'Click', get: () => c.on, set: v => { set(() => { c.on = v; }); app.paint(); } }), field('Tone', seg({ label: 'Tone', cls: 'wrap', options: CLICK_TONES, get: () => c.tone, set: v => { set(() => { c.tone = v; }); au(); } })), field('Subdivision', seg({ label: 'Subdivision', cls: 'wrap', options: [['off', 'Off'], ['8', 'Eighths'], ['trip', 'Triplets'], ['16', 'Sixteenths']], get: () => c.sub, set: v => set(() => { c.sub = v; }) })), field('Count-in', seg({ label: 'Count-in', options: [[0, 'Off'], [1, '1 bar'], [2, '2 bars']], get: () => c.count, set: v => set(() => { c.count = v; }) })),
    h('div', { class: 'strips four' }, f('Level', 'vol', .7), f('Accent', 'accent', 1), f('Beat', 'beat', .8), f('Subdivision', 'subLvl', .5)), row(btn({ label: 'Hear it', onclick: au }))];
}
export const fadeText = f => `${f.v} ${f.u === 'bars' ? (f.v === 1 ? 'bar' : 'bars') : 's'}`;
export function fadeSheet(app, k) { sheet(k === 'fadeIn' ? 'Fade in' : 'Fade out', () => fadeControls(app, k), { onclose: () => app.paint() }); }
export function fadeControls(app, k) {
  const f = () => app.patch[k], st = stepper({ label: 'Time', min: 1, max: 60, get: () => f().v, set: v => app.edit(p => { p[k].v = v; }), fmt: () => fadeText(f()) });
  return [st, field('Counted in', seg({ label: 'Counted in', options: [['sec', 'Seconds'], ['bars', 'Bars']], get: () => f().u, set: v => { app.edit(p => { p[k].u = v; }); st.draw(); } })), k === 'fadeOut' ? toggle({ label: 'Stop the pattern at the end', note: 'Also lets go of any held note', get: () => f().stop, set: v => app.edit(p => { p[k].stop = v; }) }) : null].filter(Boolean);
}
export function patchPicker(app, title, cur, done) { const g = {}; for (const p of app.S.patches) (g[p.id.startsWith('f-') ? 'Factory' : 'Yours'] ||= []).push({ id: p.id, name: p.name, note: p.layers.map(l => engineOf(l.engine).name).join(' + ') }); pick(title, ['Yours', 'Factory'].filter(k => g[k]).map(k => ({ title: k, items: g[k] })), cur, done); }

export function performView(app) {
  const bar = topBar(app), p = app.patch, L = app.list, items = h('div', { class: 'items' });
  L.items.forEach((it, i) => { const q = app.S.patches.find(x => x.id === it.patchId); items.append(h('button', { type: 'button', class: 'it' + (i === app.S.item && app.item ? ' on' : ''), 'aria-current': i === app.S.item && app.item ? 'true' : undefined, onclick: () => app.openItem(i) }, h('span', { class: 'n', text: i + 1 }), h('span', { class: 'nm' }, h('b', { text: app.itemName(it) }), h('small', { text: [it.name ? q.name : null, (it.bpm ?? q.time.bpm) + ' BPM', it.note].filter(Boolean).join(' · ') })))); });
  if (!L.items.length) items.append(h('p', { class: 'help', text: 'This set is empty. Add songs in Edit, Set list.' }));
  const chooseSet = () => pick('Set list', [{ items: app.S.sets.map((s, i) => ({ id: i, name: s.name, note: s.items.length + ' songs' })) }], app.S.set, i => { app.S.set = i; app.S.item = app.S.sets[i].items.findIndex(x => x.patchId === app.S.patch); app.save(); app.render(); });
  const listBody = () => h('div', { class: 'set' }, h('div', { class: 'seth' }, h('button', { type: 'button', class: 'setn', onclick: chooseSet }, h('b', { text: L.name }), icon('down')), btn({ label: 'Edit set', cls: 'ghost small', onclick: () => app.go('edit', 'list') })), items);
  const side = listBody(); const cur = app.item, nx = app.S.item >= 0 && cur ? L.items[app.S.item + 1] : null;
  const note = h('output', { class: 'note', 'aria-label': 'Sounding note' }), warn = h('small', { class: 'warn' });
  const now = h('div', { class: 'now' }, btn({ icon: 'left', title: 'Previous song', cls: 'big', onclick: () => app.step(-1) }), h('button', { type: 'button', class: 'who', 'aria-label': 'Choose a patch', onclick: () => matchMedia('(min-width: 1000px) and (min-aspect-ratio: 1/1)').matches ? patchPicker(app, 'Patch', p.id, id => app.open(id)) : sheet(L.name, close => { const c = items.cloneNode(true); [...c.children].forEach((b, i) => b.addEventListener('click', () => { close(); app.openItem(i); })); return [c, row(btn({ label: 'All patches', cls: 'grow', onclick: () => { close(); patchPicker(app, 'Patch', p.id, id => app.open(id)); } }), btn({ label: 'Other sets', cls: 'grow', onclick: () => { close(); chooseSet(); } }))]; }) }, h('b', { text: cur ? app.itemName(cur) : p.name }), h('small', { text: [cur?.name ? p.name : null, cur?.note, nx ? 'Next: ' + app.itemName(nx) : null].filter(Boolean).join(' · ') || p.layers.map(l => engineOf(l.engine).name).join(' + ') }), warn), note, btn({ icon: 'right', title: 'Next song', cls: 'big', onclick: () => app.step(1) }));

  // sections
  const pt = h('button', { type: 'button', class: 'sec pt', onclick: () => app.action('pattern') }, h('b', { text: 'Pattern' }), h('small')), secs = p.sections.map((s, i) => h('button', { type: 'button', class: 'sec', onclick: () => app.section(i) }, h('span', { class: 'n', text: i + 1 }), h('b', { text: s.name }), h('small', { text: s.kind === 'keys' ? 'Keys only' : s.kind === 'arp' ? 'Arp' : 'Pattern' }), h('i', { class: 'pg' })));
  // fades
  const mkFade = (k, dir, name, ic) => { const fill = h('i', { class: 'fill' }), t = h('small'), b = h('button', { type: 'button', class: 'fade', onclick: () => app.fade(dir) }, fill, icon(ic), h('span', {}, h('b', { text: name }), t)), s = h('button', { type: 'button', class: 'btn ftime', 'aria-label': name + ' time', onclick: () => fadeSheet(app, k) }); return { el: h('div', { class: 'fg2' }, b, s), b, t, s, fill, k, dir, name }; };
  const fi = mkFade('fadeIn', 1, 'Fade in', 'fadein'), fo = mkFade('fadeOut', -1, 'Fade out', 'fadeout');
  // levels
  const strips = p.layers.map((l, i) => { const f = fader({ label: engineOf(l.engine).name + ' level', color: `var(--l${i})`, def: .75, get: () => app.patch.layers[i].lvl, set: v => app.edit(q => { q.layers[i].lvl = v; }) }), b = h('button', { type: 'button', class: 'lon', style: `--kc:var(--l${i})`, onclick: () => { app.edit(q => { q.layers[i].on = !q.layers[i].on; }); app.paint(); } }, h('b', { text: engineOf(l.engine).name }), h('small')); return { el: h('div', { class: 'strip' }, b, f.el, f.val), f, b, i }; });
  const tone = fader({ label: 'Tone', bi: true, def: .5, get: () => (app.tone + 1) / 2, set: v => app.setTone(Math.abs(v - .5) < .015 ? 0 : v * 2 - 1), fmt: v => { const x = Math.round((v - .5) * 200); return x === 0 ? 'Center' : (x > 0 ? '+' : '') + x; } }), vol = fader({ label: 'Master level', def: .8, get: () => app.set.vol, set: v => app.setting(s => { s.vol = v; }) });
  const map = piano({ lo: 21, hi: 96, range: [p.lo, p.hi], label: `Keys ${noteName(p.lo)} to ${noteName(p.hi)} play the bass` });
  const el = h('div', { class: 'app perform' }, bar.el, h('div', { class: 'pbody' }, side, h('main', { class: 'pm' }, now, h('div', { class: 'secs', role: 'group', 'aria-label': 'Sections' }, pt, secs), h('div', { class: 'low' }, h('div', { class: 'fades' }, fi.el, fo.el), h('div', { class: 'strips' }, strips.map(s => s.el), h('div', { class: 'strip' }, h('span', { class: 'lab', text: 'Tone' }), tone.el, tone.val), h('div', { class: 'strip mst' }, h('span', { class: 'lab', text: 'Master' }), vol.el, vol.val))), h('div', { class: 'range' }, h('small', { text: `${noteName(p.lo)} to ${noteName(p.hi)}, ${p.prio === 'low' ? 'lowest note' : 'last note'}` }), map))));
  setTimeout(() => side.querySelector('.it.on')?.scrollIntoView({ block: 'nearest' }));
  const mv = { l: 0, m: 0 }; let sk = '';
  return { el, paint() {
    bar.paint(); for (const s of strips) { const l = app.patch.layers[s.i]; if (!l) continue; s.f.draw(); s.b.classList.toggle('on', l.on); s.b.setAttribute('aria-pressed', l.on); s.b.lastChild.textContent = l.on ? 'On' : 'Off'; } tone.draw(); vol.draw(); for (const f of [fi, fo]) f.s.textContent = fadeText(app.patch[f.k]); fi.b.classList.add('x'); sk = ''; this.fk = '';
    const miss = app.started ? app.patch.layers.filter(l => isSampled(l.engine) && !app.audio.loaded[l.engine]) : []; warn.textContent = !miss.length ? '' : app.audio.failed[miss[0].engine] ? `${engineOf(miss[0].engine).name} could not load. Trying again.` : `Loading ${engineOf(miss[0].engine).name}`;
  }, frame(l) {
    bar.frame(l); const t = l.note === null || l.note === undefined ? '' : noteName(l.note); if (note.textContent !== t) note.textContent = t; map.light(l.key !== null && l.key !== undefined ? [l.key] : []);
    const k = [l.sec, l.pat, l.next?.sec, l.next?.on].join(); if (k !== sk) { sk = k; const kindOn = l.pat; pt.classList.toggle('on', l.pat); pt.classList.toggle('next', !!l.next && l.next.on !== l.pat); pt.lastChild.textContent = l.next && l.next.on !== l.pat ? (l.next.on ? 'On next' : 'Off next') : l.pat ? 'On' : 'Off'; pt.setAttribute('aria-pressed', l.pat); secs.forEach((b, i) => { const c = i === l.sec, n = !!l.next && l.next.sec === i && l.next.sec !== l.sec; b.classList.toggle('on', c && kindOn); b.classList.toggle('sel', c && !kindOn); b.classList.toggle('next', n); b.setAttribute('aria-pressed', c && kindOn); }); }
    const s = app.patch.sections[l.sec]; if (s) secs.forEach((b, i) => b.style.setProperty('--p', i === l.sec && l.step >= 0 ? (l.step + 1) / s.len : 0));
    const x = l.fx, st = l.fade, fk = st + x.toFixed(3); if (fk !== this.fk) { this.fk = fk; for (const f of [fi, fo]) { const act = f.dir > 0 ? st === 'in' : st === 'out' || st === 'silent'; f.b.classList.toggle('on', act); f.fill.style.transform = `scaleX(${act ? (f.dir > 0 ? x : 1 - x) : 0})`; f.t.textContent = act ? (st === 'silent' ? 'Silent. Tap for full' : 'Tap for full') : f.dir > 0 ? 'From silence' : 'To silence'; } }
    mv.m = Math.max(l.l, l.r, mv.m * .9); vol.meter(mv.m); strips.forEach((s, i) => s.f.meter(app.patch.layers[i]?.on ? (l.lv[i] || 0) * 2 : 0));
  } };
}
