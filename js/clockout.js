// Sends tempo to the keyboard as MIDI clock: 24 pulses to the quarter note.
// The audio engine decides when each pulse belongs, to the sample. Audio comes in small bursts, so the pulses are evened out here with a short fixed delay.
const LAG = 16, AHEAD = 45, SPIN = 3;                               // ms: wait added when we time the pulses, when the port times them, and how long to wait actively for the exact moment
export class ClockOut {
  /** send(bytes, atMs) delivers now if atMs is undefined. timed() says whether the port is to be trusted with a time in the future. */
  constructor(send, timed, now = () => performance.now(), later = (f, ms) => setTimeout(f, ms), until = t => { while (performance.now() < t) { /* a timer alone can be several ms late */ } }) { Object.assign(this, { send, timed, now, later, until }); this.off = null; this.gen = 0; this.late = []; }
  /** Pulses from the engine: [[engine time in ms, byte], ...] */
  pulses(list) {
    const now = this.now(), seen = now - list[list.length - 1][0], timed = this.timed();
    this.off = this.off === null || Math.abs(seen - this.off) > 250 ? seen : Math.min(seen, this.off + .004);          // the least-delayed delivery is the true offset between the two clocks
    const g = this.gen, go = (byte, at) => { this.send([byte]); if (byte === 0xf8) { this.late.push(this.now() - at); if (this.late.length > 96) this.late.shift(); } };
    for (const [t, byte] of list) {
      const at = t + this.off + (timed ? AHEAD : LAG);
      if (timed) this.send([byte], Math.max(now, at));
      else if (at - now < .5) go(byte, at); else this.later(() => { if (g !== this.gen) return; this.until(at); go(byte, at); }, Math.max(0, at - now - SPIN));
    }
  }
  /** How unevenly pulses left the app over the last 4 beats, in ms. Null while the port does the timing or there is too little to say. */
  get spread() { return this.late.length < 24 ? null : Math.max(...this.late) - Math.min(...this.late); }
  reset() { this.gen++; this.off = null; this.late = []; }
}
