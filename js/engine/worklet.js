import { Core } from './core.js';
class BassSynth extends AudioWorkletProcessor {
  constructor() {
    super(); this.core = new Core(sampleRate); this.k = 0;
    this.port.onmessage = e => { const m = e.data; if (m.t === 'ping') this.port.postMessage({ pong: 1 }); else if (Array.isArray(m)) for (const x of m) this.core.handle(x); else this.core.handle(m); };
  }
  process(_, outs) {
    const o = outs[0]; if (!o || !o[0]) return true;
    this.core.render(o[0], o[1] || o[0], o[0].length);
    const k = this.core.clk; if (k.out.length) { this.port.postMessage({ clk: k.out }); k.out = []; }
    if (++this.k >= 11) { this.k = 0; this.port.postMessage(this.core.status()); }
    return true;
  }
}
registerProcessor('bass-synth', BassSynth);
