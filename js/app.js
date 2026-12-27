// The app: saved state, what the engine and MIDI are told, and which screen is up.
import { Audio } from './audio.js';
import { Midi, Router, programBytes, sameProgram } from './midi.js';
import { ClockOut } from './clockout.js';
import * as store from './store.js';
import { clone, factoryPatches, fadeSeconds, isSampled, makeItem, makePatch, repair, uid } from './model.js';
import { meter, qpm } from './engine/time.js';
import { ask, confirm, h, sheet, toast, topSheet, btn, row, help } from './ui/kit.js';
import { performView } from './ui/perform.js';
import { editView } from './ui/edit.js';

export const app = {
  S: null, live: { note: null, key: null, sec: 0, pat: false, next: null, run: false, pos: 0, fade: 'full', fx: 1, step: -1, l: 0, r: 0, c: 0, gr: 0, lv: [], q: 90 },
  audio: new Audio(), mode: 'perform', tab: 'sound', layer: 0, secEdit: 0, tone: 0, started: false, monitor: [], keysDown: new Set(),
  // reading ------------------------------------------------------------------------------------------------------------
  get set() { return this.S.settings; }, get patch() { return this.S.patches.find(p => p.id === this.S.patch) || this.S.patches[0]; }, get list() { return this.S.sets[this.S.set]; },
  get item() { const i = this.list.items[this.S.item]; return i && i.patchId === this.S.patch ? i : null; },
  itemName(i) { return i.name || this.S.patches.find(p => p.id === i.patchId)?.name || 'Patch'; },
  /** Tempo and time signature: the song's own if it has them, otherwise the patch's. */
  get time() { const i = this.item, t = this.patch.time; return { bpm: i?.bpm ?? t.bpm, sig: i?.sig ?? t.sig, pulse: t.pulse }; },
  // changing -----------------------------------------------------------------------------------------------------------
  save() { clearTimeout(this.sv); this.sv = setTimeout(async () => { if (!(await store.save(this.S))) toast('This device would not save. Check that private browsing is off.'); }, 250); },
  /** Change the open patch. The engine hears it on the next frame, the disk a moment later. */
  edit(f) { f(this.patch); if (!this.er) this.er = requestAnimationFrame(() => { this.er = 0; this.audio.send({ t: 'edit', patch: clone(this.patch) }); }); this.save(); },
  setting(f) { f(this.set); const s = this.set; this.audio.send([{ t: 'global', g: { vol: s.vol, split: s.split, launch: s.launch, keyStart: s.keyStart } }, { t: 'comp', comp: clone(s.comp) }, { t: 'click', click: clone(s.click) }]); this.save(); },
  sendTime() { this.audio.send({ t: 'time', time: this.time }); },
  setTime(o) { const i = this.item; if (o.pulse) this.edit(p => { p.time.pulse = o.pulse; }); if (o.bpm) { const b = Math.min(300, Math.max(30, Math.round(o.bpm * 10) / 10)); if (i) i.bpm = b; else this.edit(p => { p.time.bpm = b; }); } if (o.sig) { if (i) i.sig = o.sig; else this.edit(p => { p.time.sig = o.sig; }); } this.sendTime(); this.save(); this.paint(); },
  taps: [], tap() { const n = performance.now(); if (this.taps.length && n - this.taps.at(-1) > 2200) this.taps = []; this.taps.push(n); if (this.taps.length > 6) this.taps.shift(); if (this.taps.length > 1) { const m = meter(this.time.sig), per = (n - this.taps[0]) / (this.taps.length - 1), q = 60000 / per * m.beat; this.setTime({ bpm: Math.round(this.time.pulse === 'dotted' && m.beat === 1.5 ? q / 1.5 : q) }); } },
  open(id, i = -1) {
    const was = this.time, run = this.live.run, S = this.S; S.patch = id; S.item = i; this.layer = 0; this.secEdit = Math.min(this.secEdit, this.patch.sections.length - 1);
    const t = this.time, diff = qpm(t) !== qpm(was) || t.sig !== was.sig, c = this.set.onChange; (this.undo ||= {})[id] ||= clone(this.patch);
    const m = []; if (run && (c === 'stop' || (c === 'same' && diff))) m.push({ t: 'stop' }); m.push({ t: 'patch', patch: clone(this.patch) }, { t: 'time', time: t }); this.audio.send(m); this.live = { ...this.live, sec: this.patch.sec, pat: this.patch.patOn, next: null }; this.save(); this.render();
  },
  openItem(i, quiet) { const it = this.list.items[i]; if (!it) return; this.open(it.patchId, i); if (it.nord && !quiet) this.sendProgram(it); },
  /** Calls up the song's program on the keyboard. Its tempo is stored there, so it is steady without any clock. */
  sendProgram(it) { let ok = true; for (const b of programBytes(it.nord)) ok = this.midi.send(b, undefined, this.set.midi.sendTo) && ok; if (!ok) toast('The keyboard is not connected, so its program did not change.'); return ok; },
  /** A program change arrived: open the song tied to that program, or count down the list if no song is tied to any. */
  program(n, id) { const L = this.list.items, i = L.findIndex(x => sameProgram(x.nord, id)); if (i >= 0) { if (i !== this.S.item || !this.item) this.openItem(i, true); } else if (this.set.midi.pc && !L.some(x => x.nord)) this.openItem(n); },
  step(d) { const n = this.list.items.length; if (!n) return; const i = this.S.item < 0 ? (d > 0 ? 0 : n - 1) : this.S.item + d; if (i < 0 || i >= n) return toast(d > 0 ? 'That was the last song in the set.' : 'This is the first song in the set.'); this.openItem(i); },
  // playing ------------------------------------------------------------------------------------------------------------
  note(n, v) { this.keysDown.add(n); this.audio.send({ t: 'on', n, v }); }, noteOff(n) { this.keysDown.delete(n); this.audio.send({ t: 'off', n }); },
  section(i) { if (this.patch.sections[i]) this.audio.send({ t: 'section', i, on: true }); },
  /** Clock out and clock in shut each other off: following and sending at once would loop. */
  sendClock(v) { const m = this.set.midi; m.send = v; if (v && m.ext) { m.ext = false; this.audio.send({ t: 'ext', on: false }); } this.clockOut.reset(); this.tellClock(); this.save(); this.paint(); },
  tellClock() { const m = this.set.midi; this.audio.send({ t: 'send', on: m.send && !m.ext, ss: m.startStop }); },
  followClock(v) { const m = this.set.midi; m.ext = v; if (v && m.send) { m.send = false; this.tellClock(); } this.audio.send({ t: 'ext', on: v }); this.save(); this.paint(); },
  fade(dir) {
    const p = this.patch, f = dir > 0 ? p.fadeIn : p.fadeOut, sec = fadeSeconds(f, qpm(this.time), meter(this.time.sig).bar), st = this.live.fade;
    if ((dir > 0 && st === 'in') || (dir < 0 && (st === 'out' || st === 'silent'))) return this.audio.send({ t: 'full' });             // pressing it again brings the sound straight back
    this.audio.send(dir > 0 ? { t: 'fadeIn', sec } : { t: 'fadeOut', sec, stop: f.stop });
  },
  action(a) {
    const s = this.set; if (/^sec\d$/.test(a)) return this.section(+a[3] - 1);
    ({ next: () => this.step(1), prev: () => this.step(-1), play: () => this.audio.send({ t: this.live.run && !this.live.byKey ? 'stop' : 'play' }), tap: () => this.tap(), click: () => { this.setting(() => { s.click.on = !s.click.on; }); this.paint(); }, sendClock: () => this.sendClock(!s.midi.send), pattern: () => this.audio.send({ t: 'pattern', on: !(this.live.next ? this.live.next.on : this.live.pat) }),
      secNext: () => this.section((this.live.next?.sec ?? this.live.sec) + 1), secPrev: () => this.section((this.live.next?.sec ?? this.live.sec) - 1), fadeIn: () => this.fade(1), fadeOut: () => this.fade(-1), panic: () => { this.keysDown.clear(); this.audio.send({ t: 'panic' }); } })[a]?.();
  },
  setTone(v) { this.tone = v; this.audio.send({ t: 'tone', v }); },
  knob(k, v) { if (k === 'vol') this.setting(s => { s.vol = v; }); else if (k === 'tone') this.setTone(v * 2 - 1); else { const i = +k[1] - 1; if (this.patch.layers[i]) this.edit(p => { p.layers[i].lvl = v; }); } this.paint(); },
  // library ------------------------------------------------------------------------------------------------------------
  addPatch(p, open = true) { this.S.patches.push(p); if (open) this.open(p.id); this.save(); return p; },
  duplicate() { const p = clone(this.patch), i = this.item; p.id = uid(); p.name += ' copy'; for (const l of p.layers) l.id = uid(); for (const s of p.sections) s.id = uid(); this.S.patches.push(p); if (i) { i.patchId = p.id; i.name ||= this.patch.name; this.open(p.id, this.S.item); toast('Copied. This song now uses the copy.'); } else { this.open(p.id); toast('Copied.'); } },
  removePatch(id) { const S = this.S; if (S.patches.length < 2) return toast('Keep at least one patch.'); S.patches = S.patches.filter(p => p.id !== id); for (const s of S.sets) s.items = s.items.filter(i => i.patchId !== id); if (S.patch === id) this.open(S.patches[0].id); else { S.item = this.list.items.findIndex(i => i.patchId === S.patch); this.save(); this.render(); } },
  revert() { const u = this.undo?.[this.S.patch]; if (!u) return; this.edit(p => { for (const k in u) p[k] = clone(u[k]); }); this.render(); toast('Back to how this patch was when you opened it.'); },
  changed() { const u = this.undo?.[this.S.patch]; return !!u && JSON.stringify(u) !== JSON.stringify(this.patch); },
  restoreFactory() { let n = 0; for (const f of factoryPatches()) { const i = this.S.patches.findIndex(p => p.id === f.id); if (i < 0) this.S.patches.push(f); else this.S.patches[i] = f; n++; } this.undo = {}; this.open(this.S.patch); toast(n + ' factory patches restored.'); },
  async exportFile() {
    const name = `Bass Synth backup ${new Date().toISOString().slice(0, 10)}.json`, f = new File([JSON.stringify(this.S, null, 1)], name, { type: 'application/json' });
    if (navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [f] })) try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; }
    const a = h('a', { href: URL.createObjectURL(f), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  importFile() { const i = h('input', { type: 'file', accept: '.json,application/json' }); i.onchange = async () => { try { const d = JSON.parse(await i.files[0].text()); if (!Array.isArray(d.patches)) throw 0; const n = repair(d); confirm('Replace everything on this device?', `The backup has ${n.patches.length} patches and ${n.sets.length} set${n.sets.length === 1 ? '' : 's'}. It replaces what is here now.`, 'Replace', () => { this.S = n; this.undo = {}; this.setting(() => {}); this.open(n.patch, n.item); toast('Backup loaded.'); }); } catch { toast('That file is not a Bass Synth backup.'); } }; i.click(); },
  // screens ------------------------------------------------------------------------------------------------------------
  go(mode, tab) { this.mode = mode; if (tab) this.tab = tab; this.render(); },
  render() { const top = document.querySelector('.pane')?.scrollTop, key = this.mode + this.tab; const v = this.mode === 'perform' ? performView(this) : editView(this); this.view = v; this.fresh = true; document.getElementById('root').replaceChildren(v.el); if (this.vk === key && top) { const p = document.querySelector('.pane'); if (p) p.scrollTop = top; } this.vk = key; this.paint(); },
  /** Refreshes numbers and switches without rebuilding the screen. */
  paint() { this.view?.paint?.(); },
  theme() { document.documentElement.dataset.theme = this.set.theme; document.querySelector('meta[name=theme-color]')?.setAttribute('content', this.set.theme === 'light' ? '#FFFFFF' : '#0B0C0E'); },
};
window.app = app;

app.router = new Router(() => app.set.midi, {
  send: m => app.audio.send(m), note: (n, v) => app.note(n, v), noteOff: n => app.noteOff(n), action: a => app.action(a), knob: (k, v) => app.knob(k, v), lost: () => { for (const n of [...app.keysDown]) app.noteOff(n); app.audio.send({ t: 'pedal', d: false }); },
  program: (n, id) => app.program(n, id), monitor: (t, ch, a, b) => { app.monitor.unshift({ t, ch, a, b }); app.monitor.length = Math.min(app.monitor.length, 8); app.heard = performance.now(); app.view?.midi?.(); },
});
app.midi = new Midi((p, d, ms) => app.router.handle(p, d, ms));
app.clockOut = new ClockOut((b, at) => app.midi.send(b, at, app.set.midi.sendTo), () => app.midi.timed(app.set.midi.sendTo, app.set.midi.trust)); app.audio.onClock = l => app.clockOut.pulses(l);
app.midi.onChange = () => { const b = app.midi.inputs().find(p => p.kind === 'Bluetooth' && p.state === 'on'); if (app.S && b && app.set.midi.ble !== b.name) { app.set.midi.ble = b.name; app.save(); } if (app.S) { app.paint(); app.view?.ports?.(); } };

async function begin() {
  const go = document.getElementById('go'); go.disabled = true; go.querySelector('b').textContent = 'Starting';
  try {
    await Promise.race([app.audio.start([...new Set(app.patch.layers.map(l => l.engine).filter(isSampled))], app.set.silent), new Promise(ok => setTimeout(ok, 2500))]);
    if (!app.audio.node) throw new Error('the audio engine did not load');
    if (!app.midi.access && app.midi.hasWeb) app.midi.init(app.set.midi.ble);                                 // some browsers add MIDI late, or only after a tap
    app.started = true; document.getElementById('start').remove(); if (app.set.sink) app.audio.setOutput(app.set.sink).catch(() => { app.set.sink = ''; toast('The saved output is not connected. Using the default output.'); });
    wake();
  } catch (e) { go.disabled = false; go.querySelector('b').textContent = 'Try again'; document.getElementById('starterr').textContent = 'Sound could not start: ' + (e.message || e) + '. This app needs a current version of Safari, Chrome, Edge or Firefox.'; }
}
let lock = null; async function wake() { try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not offered */ } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && app.started) { app.audio.ctx.resume(); wake(); } else if (app.S) store.save(app.S); });
// a phone call or another app can pause the sound: any touch brings it back
document.addEventListener('pointerdown', () => { if (app.started && !app.audio.running) app.audio.ctx.resume(); }, true);

// computer keyboard: letters play notes, the rest are the stage controls. A Bluetooth page turner sends the arrow keys.
const PLAY = 'awsedftgyhujkolp;', held = {}; let oct = 36;
addEventListener('keydown', e => {
  if (!app.started || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === 'Escape') { const t = topSheet(); return t ? t() : app.action('panic'); } if (topSheet()) return;
  const k = e.key.toLowerCase(), i = PLAY.indexOf(k); if (i >= 0 && k.length === 1) { if (e.repeat || held[k] !== undefined) return; held[k] = oct + i; return app.router.keyLearn ? app.router.keyLearn(oct + i) : app.note(oct + i, .8); }
  if (e.repeat) return; const dial = /slider/.test(e.target.getAttribute?.('role') || '');
  if (k === 'z') oct = Math.max(12, oct - 12); else if (k === 'x') oct = Math.min(72, oct + 12);
  else if (e.key === ' ' && !/BUTTON/.test(e.target.tagName)) { e.preventDefault(); app.action('play'); } else if (app.mode === 'perform' && !dial) { if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); app.step(1); } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); app.step(-1); } else if (/^[1-8]$/.test(e.key)) app.section(+e.key - 1); else if (e.key === '0') app.action('pattern'); else if (e.key === '[') app.action('fadeIn'); else if (e.key === ']') app.action('fadeOut'); }
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (held[k] !== undefined) { app.noteOff(held[k]); delete held[k]; } });
addEventListener('blur', () => { for (const k in held) { app.noteOff(held[k]); delete held[k]; } });

(async () => {
  app.S = repair(await store.load().catch(() => null)); app.theme(); app.undo = { [app.S.patch]: clone(app.patch) };
  app.setting(() => {}); app.audio.send([{ t: 'patch', patch: clone(app.patch) }, { t: 'time', time: app.time }, { t: 'ext', on: app.set.midi.ext }]); app.tellClock(); app.live.sec = app.patch.sec; app.live.pat = app.patch.patOn;
  app.audio.onStatus = s => { app.live = s; app.fresh = true; }; app.audio.onLoad = () => app.paint(); app.render();
  const loop = () => { if (app.fresh) { app.fresh = false; app.view?.frame?.(app.live); }                    // draw only what is new: keys share this thread with the screen
    requestAnimationFrame(loop); }; loop();
  document.getElementById('go').addEventListener('click', begin); app.midi.init(app.set.midi.ble);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {}); navigator.storage?.persist?.().catch(() => {});
})();
