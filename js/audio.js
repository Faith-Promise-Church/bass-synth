// Starts the audio engine and hands it the recorded basses.
import { decodeFlac } from './flac.js';
export class Audio {
  constructor() { this.ctx = null; this.node = null; this.queue = []; this.loaded = {}; this.failed = {}; this.onStatus = () => {}; this.onLoad = () => {}; this.onClock = () => {}; this.want = []; }
  send(m) { if (this.node) this.node.port.postMessage(m); else this.queue.push(m); }
  get running() { return !!this.ctx && this.ctx.state === 'running'; }
  /** On iPad and iPhone, 'playback' is heard in silent mode, but it asks the system for its long-form music route, which is not meant for playing live. 'auto' is the short road. */
  session(silent) { try { if (navigator.audioSession) navigator.audioSession.type = silent ? 'playback' : 'auto'; } catch { /* older Safari */ } }
  /** Milliseconds for a message to reach the audio engine and come back: best and worst of 20. */
  async ping() {
    if (!this.node || this.fallback) return null; const t = [];
    for (let i = 0; i < 20; i++) { const a = performance.now(); await new Promise(ok => { this.pong = ok; this.node.port.postMessage({ t: 'ping' }); setTimeout(ok, 500); }); t.push(performance.now() - a); await new Promise(ok => setTimeout(ok, 15)); }
    return { best: Math.min(...t), worst: Math.max(...t) };
  }
  /** Call from a tap: browsers only allow sound after one. */
  async start(first, silent) {
    if (this.ctx) { await this.ctx.resume(); return; }
    this.session(silent);
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); ctx.resume();
    ctx.onstatechange = () => this.onLoad();
    if (ctx.audioWorklet && !this.forceFallback) {
      await ctx.audioWorklet.addModule(new URL('./engine/worklet.js', import.meta.url));
      this.node = new AudioWorkletNode(ctx, 'bass-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      this.node.port.onmessage = e => { if (e.data.clk) this.onClock(e.data.clk); else if (e.data.pong) this.pong?.(); else this.onStatus(e.data); };
    } else {                                                        // no audio thread in this web view: the same engine runs on the page, with a little more delay
      const { Core } = await import('./engine/core.js'), core = new Core(ctx.sampleRate), n = ctx.createScriptProcessor(512, 0, 2); let k = 0;
      n.onaudioprocess = e => { const o = e.outputBuffer; core.render(o.getChannelData(0), o.getChannelData(1), o.length); if (core.clk.out.length) { this.onClock(core.clk.out); core.clk.out = []; } if (++k % 3 === 0) this.onStatus(core.status()); };
      n.port = { postMessage: m => { for (const x of Array.isArray(m) ? m : [m]) core.handle(x); } }; this.node = n; this.fallback = true;
    }
    this.node.connect(ctx.destination);
    for (const m of this.queue) this.node.port.postMessage(m); this.queue = [];
    for (const n of new Set([...first, 'finger', 'pick', 'upright'])) await this.instrument(n);
  }
  async instrument(name, k = 0) {
    if (this.loaded[name]) return;
    try {
      const base = new URL('../samples/', import.meta.url), get = async f => { const r = await fetch(new URL(f + '?v=2', base)); if (!r.ok) throw new Error(r.status); return r; };
      const j = await (await get(name + '.json')).json(), data = [], files = await Promise.all(j.files.map(async f => (await get(f)).arrayBuffer()));
      for (const f of files) { data.push(decodeFlac(f).data); await new Promise(ok => setTimeout(ok)); }                                                  // a breath between files keeps the screen moving
      this.node.port.postMessage({ t: 'bank', name, bank: { regions: j.regions, data, rate: j.sampleRate, layers: j.layers, rr: j.rr } }, data.map(d => d.buffer));
      this.loaded[name] = true; delete this.failed[name];
    } catch (e) { this.failed[name] = String(e); setTimeout(() => this.instrument(name, k + 1), Math.min(30000, 2000 * 2 ** k)); }
    this.onLoad();
  }
  get latency() { const c = this.ctx; return c ? ((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000 : 0; }
  get canPick() { return !!(this.ctx && this.ctx.setSinkId && navigator.mediaDevices); }
  async outputs() { try { const l = await navigator.mediaDevices.enumerateDevices(); return l.filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications').map((d, i) => ({ id: d.deviceId, name: d.label || 'Output ' + (i + 1) })); } catch { return []; } }
  async setOutput(id) { if (this.ctx?.setSinkId) await this.ctx.setSinkId(id || ''); }
}
