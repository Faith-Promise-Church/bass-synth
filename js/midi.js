// MIDI in, and clock out, by two roads that end in the same place:
//   web  Web MIDI: MIDIWeb Browser on iPad and iPhone; Chrome, Edge and Firefox on a computer. USB, and Bluetooth devices the system or that browser has connected
//   ble  Web Bluetooth: connects straight to a WIDI Master from inside the app (Chrome and Edge on a computer)

/** Splits one Bluetooth MIDI packet into messages. Handles running status, real-time bytes in the middle, and several messages per packet. */
export function parseBle(bytes, emit) {
  let i = 1, st = 0; const n = bytes.length, len = s => { const t = s & 0xf0; return t === 0xc0 || t === 0xd0 ? 1 : t === 0xf0 ? (s === 0xf1 || s === 0xf3 ? 1 : s === 0xf2 ? 2 : 0) : 2; };
  while (i < n) {
    if (bytes[i] & 0x80) {                                          // a timestamp byte
      if (++i >= n) return;
      if (bytes[i] & 0x80) {                                        // followed by a status byte
        const s = bytes[i++];
        if (s >= 0xf8) { emit([s]); continue; }
        if (s === 0xf0) { while (i < n && bytes[i] !== 0xf7) i++; i++; st = 0; continue; }
        if (s === 0xf7) { st = 0; continue; }
        st = s;
      }
    }
    if (!st) { i++; continue; }
    const k = len(st); if (i + k > n) return;
    emit([st, ...Array.from(bytes.slice(i, i + k))]); i += k; if (st >= 0xf0) st = 0;
  }
}
const BT = /blue|ble|widi/i;
const SVC = '03b80e5a-ede8-4b33-a751-6ce34ec4c700', CHR = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export class Midi {
  constructor(onMessage) { this.emit = onMessage; this.onChange = () => {}; this.access = null; this.ble = null; this.state = 'off'; this.error = ''; this.log = []; }
  get hasWeb() { return typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess; }
  get hasBle() { return typeof navigator !== 'undefined' && !!navigator.bluetooth; }
  async init(remembered) {
    if (this.hasWeb) {
      try { this.access = await navigator.requestMIDIAccess({ sysex: false }); this.honest = /\[native code\]/.test(Function.prototype.toString.call(navigator.requestMIDIAccess)); this.access.onstatechange = () => { this.bind(); this.changed(); }; this.bind(); this.error = ''; }
      catch { this.error = 'The browser blocked MIDI. Allow MIDI devices for this site in the address bar, then press Try again.'; }
    }
    if (this.hasBle && navigator.bluetooth.getDevices) try { const d = (await navigator.bluetooth.getDevices()).find(x => x.name === remembered); if (d) this.connectDevice(d, true); } catch { /* not offered by this browser */ }
    this.changed();
  }
  bind() { this.access?.inputs.forEach(p => { p.onmidimessage = e => { if (e.data) this.got(p.id, e.data, e.timeStamp || performance.now()); }; }); }
  got(port, data, ms) { this.emit(port, data, ms); }

  /** Opens the browser's Bluetooth chooser. Needs a tap. */
  async connectBluetooth() {
    if (!this.hasBle) throw new Error('This browser cannot open Bluetooth devices.');
    const dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC] }] });
    await this.connectDevice(dev, false); return dev.name;
  }
  async connectDevice(dev, quiet) {
    if (this.ble && this.ble.dev !== dev) this.disconnect();
    const b = this.ble = { dev, name: dev.name || 'Bluetooth MIDI', state: 'connecting', want: true }; this.changed();
    dev.ongattserverdisconnected = () => { if (this.ble !== b) return; b.state = 'lost'; this.emit('ble', null); this.changed(); if (b.want) this.retry(b, 0); };
    try { await this.open(b); } catch (e) { b.state = 'lost'; this.changed(); if (quiet) this.retry(b, 0); else throw e; }
  }
  async open(b) {
    const g = await b.dev.gatt.connect(), c = await (await g.getPrimaryService(SVC)).getCharacteristic(CHR);
    c.oncharacteristicvaluechanged = e => { const v = e.target.value, t = performance.now(); parseBle(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), m => this.got('ble', m, t)); };
    b.chr = c; await c.startNotifications(); try { await c.readValue(); } catch { /* the first read is only a courtesy to the device */ }
    b.state = 'on'; this.changed();
  }
  retry(b, k) { setTimeout(async () => { if (this.ble !== b || !b.want || b.state === 'on') return; try { b.state = 'connecting'; this.changed(); await this.open(b); } catch { b.state = 'lost'; this.changed(); this.retry(b, k + 1); } }, Math.min(8000, 500 * 2 ** k)); }
  disconnect() { const b = this.ble; if (!b) return; b.want = false; this.ble = null; try { b.dev.gatt.disconnect(); } catch { /* already gone */ } this.changed(); }

  inputs() {
    const out = []; if (this.ble) out.push({ id: 'ble', name: this.ble.name, kind: 'Bluetooth', state: this.ble.state });
    this.access?.inputs.forEach(p => { if (p.state !== 'disconnected') out.push({ id: p.id, name: p.name || 'MIDI device', kind: BT.test(p.name || '') ? 'Bluetooth' : 'USB', state: 'on' }); });
    return out;
  }
  /** Every place something can be sent. */
  outputs() {
    const all = []; if (this.ble?.state === 'on') all.push({ name: this.ble.name, ble: this.ble, bt: true });
    this.access?.outputs?.forEach(p => { if (p.state !== 'disconnected') all.push({ name: p.name || 'MIDI device', port: p, bt: BT.test(p.name || '') }); }); return all;
  }
  /** The one place clock and program changes go. A cable to the keyboard keeps better time than Bluetooth, so it comes first unless a port was chosen. Never two at once: doubled clock is no tempo at all. */
  target(want) { const o = this.outputs(); return o.find(x => want && x.name === want) || o.find(x => !x.bt && /nord/i.test(x.name)) || o.find(x => x.bt) || o.find(x => !/session|network|virtual|iac/i.test(x.name)) || null; }
  /** A browser app that adds MIDI by itself may ignore the send time, so only the browser's own MIDI is trusted with one. */
  timed(want, trust) { const o = this.target(want); return !!o?.port && (!!this.honest || !!trust); }
  send(bytes, at, want) {
    const o = this.target(want); if (!o) return false;
    try {
      if (o.port) { at === undefined ? o.port.send(bytes) : o.port.send(bytes, at); return true; }
      const t = Math.floor(performance.now()) & 0x1fff, d = Uint8Array.from([0x80 | t >> 7, 0x80 | t & 0x7f, ...bytes]), w = o.ble.chr, f = () => (w.writeValueWithoutResponse ? w.writeValueWithoutResponse(d) : w.writeValue(d));
      if ((o.ble.wait || 0) > 6) return false; o.ble.wait = (o.ble.wait || 0) + 1; o.ble.q = (o.ble.q || Promise.resolve()).then(f).catch(() => {}).finally(() => { o.ble.wait--; });       // one write at a time; a stalled link drops pulses instead of piling them up
      return true;
    } catch { return false; }
  }
  changed() { this.state = this.inputs().some(p => p.state === 'on') ? 'on' : this.ble ? 'searching' : 'off'; this.onChange(); }
}

/** Buttons and knobs on the keyboard can be tied to these. */
export const ACTIONS = [
  ['next', 'Next song'], ['prev', 'Previous song'], ['play', 'Start or stop'], ['tap', 'Tap tempo'], ['click', 'Click on or off'], ['sendClock', 'Send clock on or off'], ['pattern', 'Pattern on or off'], ['secNext', 'Next section'], ['secPrev', 'Previous section'],
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => ['sec' + i, 'Section ' + i]), ['fadeIn', 'Fade in'], ['fadeOut', 'Fade out'], ['panic', 'Panic'],
  ['vol', 'Master level', true], ['tone', 'Tone', true], ['l1', 'Layer 1 level', true], ['l2', 'Layer 2 level', true], ['l3', 'Layer 3 level', true], ['l4', 'Layer 4 level', true],
].map(([id, name, knob]) => ({ id, name, knob: !!knob }));

const CURVES = { soft: v => Math.pow(v, .6), normal: v => v, hard: v => Math.pow(v, 1.6), fixed: () => .8 };
/** Turns raw messages into what the instrument does. Kept apart from the ports so it can be tested. */
export class Router {
  constructor(settings, t) { this.s = settings; this.t = t; this.learn = null; this.keyLearn = null; }
  handle(port, d, ms) {
    const t = this.t; if (d === null) { t.lost(); return; }
    const s = this.s(), st = d[0]; if (s.off[port]) return;
    if (st >= 0xf0) { if (s.ext) { if (st === 0xf8) t.send({ t: 'clock', ms }); else if (st === 0xfa || st === 0xfb) t.send({ t: 'clockStart' }); else if (st === 0xfc) t.send({ t: 'clockStop' }); } return; }
    const type = st & 0xf0, ch = (st & 15) + 1, a = d[1] || 0, b = d[2] || 0, isOn = type === 0x90 && b > 0;
    t.monitor?.(type, ch, a, b);
    if (this.learn && (isOn || type === 0xb0 || type === 0xc0)) { const f = this.learn; this.learn = null; f({ kind: type === 0xb0 ? 'cc' : isOn ? 'note' : 'pc', ch, num: a }); return; }
    if (this.keyLearn && isOn) { this.keyLearn(a); return; }
    if (type === 0xb0 && (a === 0 || a === 32)) { const k = (this.bank ||= {})[ch] ||= {}; k[a ? 'lsb' : 'msb'] = b; }
    if (type === 0xc0 && this.progLearn) { const f = this.progLearn; this.progLearn = null; f({ ch, ...(this.bank?.[ch] || {}), pc: a }); return; }
    const kind = type === 0xb0 ? 'cc' : isOn || type === 0x80 || type === 0x90 ? 'note' : type === 0xc0 ? 'pc' : '', hit = ACTIONS.filter(x => { const m = s.maps[x.id]; return m && m.kind === kind && m.num === a && m.ch === ch; });
    if (hit.length) { for (const x of hit) { if (x.knob) { if (kind === 'cc') t.knob(x.id, b / 127); } else if (kind === 'cc' ? b >= 64 && !(this.last?.[x.id] >= 64) : isOn || kind === 'pc') t.action(x.id); if (kind === 'cc') (this.last ||= {})[x.id] = b; } return; }
    if (s.channel && ch !== s.channel) return;
    if (isOn) t.note(a, Math.max(.02, (CURVES[s.vel] || CURVES.normal)(b / 127))); else if (type === 0x80 || type === 0x90) t.noteOff(a);
    else if (type === 0xb0) { if (a === 64) t.send({ t: 'pedal', d: b >= 64 }); else if (a === 1) t.send({ t: 'wheel', v: b / 127 }); else if (a === 120 || a === 123) t.lost(); }
    else if (type === 0xe0) t.send({ t: 'bend', v: Math.max(-1, ((b << 7 | a) - 8192) / 8191) });
    else if (type === 0xc0) t.program(a, { ch, ...(this.bank?.[ch] || {}), pc: a });
  }
}

/** The messages that call up a program on the keyboard: the bank if one was learned, then the program. */
export function programBytes(n) { const c = n.ch - 1, o = []; if (n.msb !== undefined) o.push([0xb0 | c, 0, n.msb]); if (n.lsb !== undefined) o.push([0xb0 | c, 32, n.lsb]); o.push([0xc0 | c, n.pc]); return o; }
export const sameProgram = (a, b) => !!a && !!b && a.ch === b.ch && a.pc === b.pc && (a.msb ?? 0) === (b.msb ?? 0) && (a.lsb ?? 0) === (b.lsb ?? 0);
