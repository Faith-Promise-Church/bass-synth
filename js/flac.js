// Decodes the recorded basses (mono, 16-bit FLAC) without help from the browser, so they load the same way everywhere.
// Browsers differ in which audio files they read, and some never answer at all.
export function decodeFlac(buf) {
  const d = new Uint8Array(buf); if (d[0] !== 0x66 || d[1] !== 0x4c || d[2] !== 0x61 || d[3] !== 0x43) throw new Error('not a FLAC file');
  let p = 4, rate = 0, total = 0;
  for (let last = false; !last;) { last = !!(d[p] & 0x80); const type = d[p] & 0x7f, len = d[p + 1] << 16 | d[p + 2] << 8 | d[p + 3]; p += 4; if (type === 0) { rate = d[p + 10] << 12 | d[p + 11] << 4 | d[p + 12] >> 4; const ch = (d[p + 12] >> 1 & 7) + 1, bits = ((d[p + 12] & 1) << 4 | d[p + 13] >> 4) + 1; if (ch !== 1 || bits !== 16) throw new Error('expected mono 16-bit'); total = (d[p + 13] & 15) * 4294967296 + (d[p + 14] << 24 | d[p + 15] << 16 | d[p + 16] << 8 | d[p + 17] >>> 0 >>> 0); if (total < 0) total += 4294967296; } p += len; }
  const out = new Int16Array(total + 4); let acc = 0, have = 0, o = 0;                                                                                // acc holds up to 32 unread bits, have counts them
  const bits = n => { if (n === 0) return 0; if (n > 24) { const h = bits(n - 16); return h * 65536 + bits(16); } while (have < n) { acc = (acc << 8 | d[p++]) >>> 0; have += 8; } have -= n; const v = acc >>> have & (1 << n) - 1; acc = have ? acc & (1 << have) - 1 : 0; return v; };
  const signed = n => { const v = bits(n); return v >= 2 ** (n - 1) ? v - 2 ** n : v; };
  const unary = () => { let n = 0; for (;;) { if (have === 0) { acc = d[p++]; have = 8; } if (acc === 0) { n += have; have = 0; continue; } const z = Math.clz32(acc) - (32 - have); n += z; have -= z + 1; acc &= have ? (1 << have) - 1 : 0; return n; } };
  const FIXED = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]], block = new Int32Array(65536);
  while (o < total && p < d.length - 2) {
    if (d[p] !== 0xff || (d[p + 1] & 0xfe) !== 0xf8) throw new Error('lost the frame at ' + p);
    const bs = d[p + 2] >> 4, sr = d[p + 2] & 15; p += 4; let lead = d[p++]; if (lead >= 0xc0) for (let m = 0x40; lead & m; m >>= 1) p++;                // the frame number is not needed
    let n = bs === 1 ? 192 : bs < 6 ? 576 << bs - 2 : bs === 6 ? d[p++] + 1 : bs === 7 ? (d[p] << 8 | d[p + 1]) + 1 : 256 << bs - 8; if (bs === 7) p += 2; if (sr === 12) p++; else if (sr === 13 || sr === 14) p += 2; p++; acc = have = 0;
    bits(1); const type = bits(6); let waste = 0, w = 16; if (bits(1)) { waste = unary() + 1; w -= waste; }
    if (type === 0) block.fill(signed(w), 0, n); else if (type === 1) for (let i = 0; i < n; i++) block[i] = signed(w);
    else {
      const lpc = type >= 32, ord = lpc ? type - 31 : type - 8; if (ord < 0 || (!lpc && ord > 4)) throw new Error('unknown block'); for (let i = 0; i < ord; i++) block[i] = signed(w);
      let c = FIXED[ord], sh = 0; if (lpc) { const prec = bits(4) + 1; sh = signed(5); c = []; for (let i = 0; i < ord; i++) c.push(signed(prec)); }
      const wide = bits(2), parts = bits(4); let i = ord;
      for (let q = 0; q < 1 << parts; q++) { const end = (n >> parts) * (q + 1), k = bits(wide ? 5 : 4); if (k === (wide ? 31 : 15)) { const r = bits(5); for (; i < end; i++) block[i] = r ? signed(r) : 0; } else for (; i < end; i++) { const v = unary() * (1 << k) + bits(k); block[i] = v & 1 ? -(v + 1) / 2 : v / 2; } }
      if (lpc) { const div = 2 ** sh; for (i = ord; i < n; i++) { let s = 0; for (let j = 0; j < ord; j++) s += c[j] * block[i - 1 - j]; block[i] += Math.floor(s / div); } } else for (i = ord; i < n; i++) { let s = 0; for (let j = 0; j < ord; j++) s += c[j] * block[i - 1 - j]; block[i] += s; }
    }
    n = Math.min(n, total - o); for (let i = 0; i < n; i++) out[o++] = block[i] << waste; if (have >= 8) p -= have >> 3; have = acc = 0; p += 2;        // back to the byte boundary, past the checksum
  }
  if (o < total) throw new Error('the file is cut short'); return { data: out, rate };
}
