// Sends tempo to the keyboard as MIDI clock: 24 pulses to the quarter note, plus start and stop.
// The audio engine decides when each pulse belongs, to the sample. Audio comes in small bursts, so the pulses are evened out here with a short fixed delay.
const LAG = 16;                                                     // ms; more than a burst of audio, less than anyone can hear in a delay or an arp
export class ClockOut {
  /** send(bytes, atMs) delivers now if atMs is undefined. timed() says whether the port honors a time in the future. */
  constructor(send, timed, now = () => performance.now(), later = (f, ms) => setTimeout(f, ms)) { this.send = send; this.timed = timed; this.now = now; this.later = later; this.off = null; this.on = false; this.gen = 0; }
  /** Pulses from the engine: [[engine time in ms, byte], ...] */
  pulses(list) {
    const now = this.now(), seen = now - list[list.length - 1][0];
    this.off = this.off === null || Math.abs(seen - this.off) > 250 ? seen : Math.min(seen, this.off + .004);          // the least-delayed delivery is the true offset between the two clocks
    const g = this.gen;
    for (const [t, byte] of list) {
      const at = t + this.off + LAG;
      if (this.timed()) this.send([byte], Math.max(now, at));
      else if (at - now < 1) this.send([byte]); else this.later(() => { if (g === this.gen) this.send([byte]); }, at - now);
    }
  }
  reset() { this.gen++; this.off = null; }
}
