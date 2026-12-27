#!/usr/bin/env python3
"""Turns the CC0 source libraries into the three packed instruments in samples/.

  python3 tools/prepare-samples.py <folder holding the cloned source repos>

Sources (all CC0 1.0):
  github.com/sfzinstruments/karoryfer.black-and-blue-basses   finger and pick
  github.com/sfzinstruments/karoryfer.meatbass                upright

For every note: mix to mono, trim to the attack (so playing feels immediate), apply the voicing, measure the real
tuning, match loudness, then build a loop with the note's own decay measured and flattened, which the engine puts back.
Each velocity layer is packed into one FLAC file; samples/<name>.json says where each note is.
Needs: numpy scipy soundfile
"""
import json, os, sys
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, sosfiltfilt, lfilter

SRC = sys.argv[1] if len(sys.argv) > 1 else '../../src'
OUT = os.path.join(os.path.dirname(__file__), '..', 'samples')
SR = 44100
NAMES = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b']
hz = lambda m: 440 * 2 ** ((m - 69) / 12)

def rbj(kind, f, gain=0.0, q=0.707):
    a = 10 ** (gain / 40); w = 2 * np.pi * f / SR; c, s = np.cos(w), np.sin(w); al = s / (2 * q); r = 2 * np.sqrt(a) * al
    if kind == 'peak': b, d = [1 + al * a, -2 * c, 1 - al * a], [1 + al / a, -2 * c, 1 - al / a]
    if kind == 'high': b, d = [a * ((a + 1) + (a - 1) * c + r), -2 * a * ((a - 1) + (a + 1) * c), a * ((a + 1) + (a - 1) * c - r)], [(a + 1) - (a - 1) * c + r, 2 * ((a - 1) - (a + 1) * c), (a + 1) - (a - 1) * c - r]
    if kind == 'low': b, d = [a * ((a + 1) - (a - 1) * c + r), 2 * a * ((a - 1) - (a + 1) * c), a * ((a + 1) - (a - 1) * c - r)], [(a + 1) + (a - 1) * c + r, -2 * ((a - 1) + (a + 1) * c), (a + 1) + (a - 1) * c - r]
    if kind == 'lp': b, d = [(1 - c) / 2, 1 - c, (1 - c) / 2], [1 + al, -2 * c, 1 - al]
    if kind == 'hp': b, d = [(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al]
    return np.array(b) / d[0], np.array(d) / d[0]

BB = 'karoryfer.black-and-blue-basses/Samples'
INSTRUMENTS = {
    # note numbers are sounding pitch; this library names its files an octave higher
    'finger': dict(path=lambda m, v, r: f'{BB}/darkblack/reg/darkblack_{NAMES[m % 12]}{m // 12}_{v}_rr{r}.wav',
                   notes=[23, 26, 28, 31, 33, 36, 38, 41, 43, 46, 50, 54, 59], layers=['mp', 'mf', 'f'], rrs=[1, 2], head=2.3, loop=.75,
                   voice=[('hp', 28, 0, .7), ('peak', 95, 1.5, .8), ('high', 750, 9, .7), ('high', 1900, 10, .7), ('lp', 6000, 0, .7)]),
    'pick': dict(path=lambda m, v, r: f'{BB}/babyblue/reg/babyblue_{NAMES[m % 12]}{m // 12}_{v}_rr{r}.wav',
                 notes=[23, 26, 28, 31, 33, 36, 38, 41, 43, 46, 50, 54, 59], layers=['f', 'ff'], rrs=[1, 2, 3], head=2.3, loop=.75,
                 voice=[('hp', 28, 0, .7), ('low', 110, 3, .7), ('high', 900, 12, .7), ('peak', 2600, 5, .8), ('lp', 6500, 0, .7)]),
    # A2 and Gb3 are left out: both are dead spots on this bass that stop ringing after a third of a second
    'upright': dict(path=lambda m, v, r: f'karoryfer.meatbass/Samples/pizz/{NAMES[m % 12]}{m // 12 - 1}_{v}_rr{r}.wav',
                    notes=[21, 24, 27, 30, 33, 36, 39, 42, 48, 51, 57], layers=['vl2', 'vl3', 'vl4'], rrs=[1, 2], head=.8, loop=.3,
                    voice=[('hp', 30, 0, .7), ('high', 900, 6, .7), ('lp', 9000, 0, .7)]),
}

def tuning(x, m):
    s = x[int(.2 * SR):int(1.5 * SR)]; s = s * np.hanning(len(s)); ac = np.fft.irfft(np.abs(np.fft.rfft(s, 2 * len(s))) ** 2)
    lo, hi = int(SR / (hz(m) * 1.04)), int(SR / (hz(m) * .96)) + 2; k = lo + int(np.argmax(ac[lo:hi])); a, b, c = ac[k - 1:k + 2]
    return SR / (k + .5 * (a - c) / (a - 2 * b + c))

def note(x, m, spec):
    # start where the string speaks, not at the finger or pick landing on it before: that noise is 20 ms of delay under the hands
    pk = np.abs(x[:int(.15 * SR)]).max(); on = int(np.argmax(np.abs(x) > .3 * pk)); x = x[max(0, on - 35):].copy()
    for k, f, g, q in spec['voice']: x = lfilter(*rbj(k, f, g, q), x)
    f = tuning(x, m); per = SR / f
    head, ln = spec['head'], spec['loop']
    # the note's own decay, in dB per second, fitted where the loop will be
    win = int(.05 * SR); t0, t1 = head * .45, head + ln
    lv = np.array([20 * np.log10(np.sqrt(np.mean(x[i:i + win] ** 2)) + 1e-7) for i in range(int(t0 * SR), min(len(x) - win, int(t1 * SR)), win)])
    dec = float(np.clip(-np.polyfit(np.arange(len(lv)) * .05, lv, 1)[0], .5, 16))
    ls = int(head * SR)
    want = int(round(ln * SR / per)) * per; seg = int(6 * per); ref = x[ls - seg:ls]; best, le = -9, 0
    for cand in range(int(ls + want - per), int(ls + want + per)):
        s = x[cand - seg:cand]
        if len(s) < seg: break
        c = float(np.dot(ref, s) / (np.linalg.norm(ref) * np.linalg.norm(s) + 1e-12))
        if c > best: best, le = c, cand
    assert le and le + 400 < len(x), (m, len(x), le)
    y = x[:le + 400].copy(); t = np.arange(len(y)) / SR
    flat = 10 ** (dec * np.maximum(0, t - ls / SR) / 20); y *= flat                                       # flatten the tail from the loop point on
    xf = min(int((le - ls) * .8), ls - 1); w = np.linspace(0, 1, xf)
    # hold the level at the seam, then blend the end of the loop into what comes before its start
    pre = x[ls - xf:ls] * 10 ** (-dec * (np.arange(-xf, 0) / SR) / 20 * -1)
    r = lambda s: np.sqrt(np.mean(s ** 2)) + 1e-9
    k = r(y[le - xf:le]) / r(pre)                                                                       # levels meet, then ease to exactly the loop start
    y[le - xf:le] = y[le - xf:le] * (1 - w) + pre * (k + (1 - k) * w) * w
    y[le:le + 400] = y[ls:ls + 400]
    y[:30] *= np.linspace(0, 1, 30)
    band = lfilter(*rbj('high', 500, 5), y[:int(.5 * SR)])                                                # loudness, leaning on what a small speaker plays
    return y, dict(ls=ls, le=le, dec=round(dec, 2), hz=round(f, 3), corr=round(best, 3)), r(band)

os.makedirs(OUT, exist_ok=True)
for name, spec in INSTRUMENTS.items():
    regions, files = [], []
    for vi, v in enumerate(spec['layers']):
        parts, pos = [], 0
        for m in spec['notes']:
            for ri, rr in enumerate(spec['rrs']):
                x, sr = sf.read(os.path.join(SRC, spec['path'](m, v, rr)), always_2d=True); assert sr == SR
                y, info, loud = note(x.mean(1), m, spec)
                y = y * (.12 / loud); over = np.abs(y).max()
                g = 1.0
                if over > .97: g = over / .97; y = y / g                                                  # kept below full scale; the engine restores it
                regions.append(dict(n=m, v=vi, r=ri, f=vi, at=pos, len=len(y), gain=round(float(g), 3), **{k: info[k] for k in ('ls', 'le', 'dec', 'hz')}))
                if info['corr'] < .9: print('  weak loop', name, m, v, rr, info)
                parts += [y, np.zeros(200)]; pos += len(y) + 200
        fn = f'{name}-{vi + 1}.flac'; files.append(fn)
        sf.write(os.path.join(OUT, fn), np.concatenate(parts), SR, subtype='PCM_16')
        print(fn, round(pos / SR), 's', round(os.path.getsize(os.path.join(OUT, fn)) / 1e6, 2), 'MB')
    json.dump(dict(name=name, sampleRate=SR, files=files, layers=len(spec['layers']), rr=len(spec['rrs']), regions=regions), open(os.path.join(OUT, name + '.json'), 'w'), separators=(',', ':'))
    d = [r['dec'] for r in regions]; print(name, len(regions), 'notes, decay dB/s', min(d), '-', max(d), 'cents', [round(1200 * np.log2(r['hz'] / hz(r['n']))) for r in regions if r['v'] == 0 and r['r'] == 0])
