// Musical time. Position is counted in quarter notes everywhere.
export const SIGS = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '9/8', '12/8'];
export const RATES = { '1/4': 1, '1/8.': .75, '1/8': .5, '1/8t': 1 / 3, '1/16': .25, '1/16t': 1 / 6 };
export const isCompound = s => s === '6/8' || s === '9/8' || s === '12/8';
export function meter(sig) {
  const [n, d] = sig.split('/').map(Number), bar = n * 4 / d, beat = isCompound(sig) ? 1.5 : 4 / d;
  return { bar, beat, beats: Math.round(bar / beat) };
}
/** Quarter notes per minute. In 6/8, 9/8 and 12/8 the number can count quarter notes (as charts print it) or the dotted-quarter pulse. */
export const qpm = t => t.bpm * (isCompound(t.sig) && t.pulse === 'dotted' ? 1.5 : 1);
export function clickGrid(sig, sub) {
  const { beat } = meter(sig);
  if (sub === 'off') return beat;
  if (isCompound(sig)) return sub === '16' ? .25 : .5;
  return sub === 'trip' ? beat / 3 : sub === '16' ? beat / (beat < 1 ? 2 : 4) : Math.min(beat, .5);
}
/** What the click plays when the grid line at position q is crossed. */
export function clickKind(q, sig) {
  const m = meter(sig), on = (x, d) => { const r = x / d; return Math.abs(r - Math.round(r)) < 1e-4; };
  return on(q, m.bar) ? 'accent' : on(q, m.beat) ? 'beat' : 'sub';
}
