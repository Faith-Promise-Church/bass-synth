// The click tones. All are made here, so there is nothing to download.
import { Biquad } from './dsp.js';
export const CLICK_TONES = [['beep', 'Beep'], ['wood', 'Wood block'], ['stick', 'Side stick'], ['bell', 'Cowbell'], ['tick', 'Soft tick']];
const P = { accent: [1, 1], beat: [.75, .72], sub: [.62, .42] };   // pitch and level for each kind of hit
export function makeClicks(sr) {
  const out = {}; let sd = 7; const noise = () => { sd = (sd * 16807) % 2147483647; return sd / 1073741823.5 - 1; };
  for (const [tone] of CLICK_TONES) {
    out[tone] = {};
    for (const kind of Object.keys(P)) {
      const [pt, lv] = P[kind], n = Math.floor(sr * (tone === 'bell' ? .16 : .07)), b = new Float32Array(n), T = 2 * Math.PI / sr;
      const bp = new Biquad(sr).set('hp', 900), lp = new Biquad(sr).set('lp', tone === 'tick' ? 2600 : 7000);
      for (let i = 0; i < n; i++) {
        const t = i / sr, up = Math.min(1, i / (sr * .0006)); let x = 0;
        if (tone === 'beep') x = Math.sin(T * 1600 * pt * i) * Math.min(1, Math.max(0, (.045 - t) / .012));
        else if (tone === 'wood') x = (Math.sin(T * 1150 * pt * i) + .55 * Math.sin(T * 2790 * pt * i)) * Math.exp(-t * 95) * .8;
        else if (tone === 'stick') x = (Math.sin(T * 1750 * pt * i) * .6 + Math.sin(T * 480 * pt * i) * .5) * Math.exp(-t * 130) + bp.one(lp.one(noise())) * Math.exp(-t * 260) * 1.1;
        else if (tone === 'bell') x = (Math.sign(Math.sin(T * 562 * pt * 1.15 * i)) + Math.sign(Math.sin(T * 845 * pt * 1.15 * i))) * .32 * (Math.exp(-t * 45) * .7 + Math.exp(-t * 16) * .3);
        else x = lp.one(noise()) * Math.exp(-t * 320) * 2.2 + Math.sin(T * 900 * pt * i) * Math.exp(-t * 170) * .6;
        b[i] = x * up * lv * Math.min(1, (n - i) / 200);
      }
      let pk = 0; for (const v of b) pk = Math.max(pk, Math.abs(v)); const g = lv * .8 / pk; for (let i = 0; i < n; i++) b[i] *= g;
      out[tone][kind] = b;
    }
  }
  return out;
}
