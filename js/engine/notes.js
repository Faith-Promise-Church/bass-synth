// Which of the held keys sounds. One note at a time: the lowest key, or the last key played.
// The pedal keeps released keys sounding until a new key is played, so a sustained note never blocks the next one.
export class Notes {
  constructor() { this.held = []; this.sus = []; this.pedal = false; this.prio = 'low'; this.t = 0; }
  on(n, v) { this.held = this.held.filter(h => h.n !== n); this.sus = []; this.held.push({ n, v, t: ++this.t }); }
  /** Returns true when that key was one of ours. */
  off(n) {
    const i = this.held.findIndex(h => h.n === n); if (i < 0) return false;
    const [h] = this.held.splice(i, 1); if (this.pedal) this.sus.push(h);
    return true;
  }
  setPedal(d) { this.pedal = d; if (!d) this.sus = []; }
  clear() { this.held = []; this.sus = []; }
  /** Everything held by a finger or by the pedal, in the order it was played. */
  pool() { return this.sus.length ? [...this.sus, ...this.held].sort((a, b) => a.t - b.t) : this.held; }
  /** The key that should sound now, or null. */
  get now() { return pickNote(this.pool(), this.prio); }
}
export function pickNote(pool, prio) {
  if (!pool.length) return null;
  if (prio === 'last') return pool[pool.length - 1];
  let b = pool[0]; for (const h of pool) if (h.n < b.n) b = h; return b;
}
