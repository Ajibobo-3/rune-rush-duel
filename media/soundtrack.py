"""Original 30 s soundtrack for the Rune Rush launch video. 120 BPM, A minor.
0-4 s: riser + pad (warp intro) | 4 s: impact (flash) | 4-24 s: full beat
24 s: big hit (win) | 24-30 s: outro pad + final chord, fade.
"""
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 44100
DUR = 30.0
N = int(SR * DUR)
BEAT = 0.5  # 120 BPM
rng = np.random.default_rng(7)
L = np.zeros(N); R = np.zeros(N)

def t_(n): return np.arange(n) / SR
def note(m): return 440.0 * 2 ** ((m - 69) / 12)
def add(sig, start, pan=0.0, gain=1.0):
    i = int(start * SR)
    if i >= N: return
    sig = sig[: N - i] * gain
    L[i:i + len(sig)] += sig * np.sqrt(0.5 * (1 - pan))
    R[i:i + len(sig)] += sig * np.sqrt(0.5 * (1 + pan))
def env(n, a=0.005, d=0.2, s=0.0, rel=0.05, hold=None):
    tt = t_(n); e = np.ones(n)
    e = np.where(tt < a, tt / a, np.exp(-(tt - a) / max(d, 1e-4)) * (1 - s) + s)
    if rel and n > 0:
        r = int(rel * SR); e[-r:] *= np.linspace(1, 0, min(r, n))
    return e
def lp(x, fc, order=2):
    return sosfilt(butter(order, min(fc, SR / 2 - 100) / (SR / 2), 'low', output='sos'), x)
def hp(x, fc, order=2):
    return sosfilt(butter(order, fc / (SR / 2), 'high', output='sos'), x)
def saw(f, n, detune=0.0):
    tt = t_(n); out = np.zeros(n)
    for d in (-detune, 0, detune):
        ph = (tt * f * (1 + d)) % 1.0
        out += 2 * ph - 1
    return out / 3

# ---------------- drums
def kick():
    n = int(0.45 * SR); tt = t_(n)
    f = 45 + 110 * np.exp(-tt * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-tt * 7)
    click = hp(rng.standard_normal(n), 2000) * np.exp(-tt * 300) * 0.3
    return np.tanh((body + click) * 1.8) * 0.9
def clap():
    n = int(0.3 * SR); tt = t_(n)
    nz = hp(lp(rng.standard_normal(n), 6000), 900)
    e = np.exp(-tt * 18) + 0.6 * np.exp(-((tt - 0.012) % 0.011) * 400) * (tt < 0.035)
    return nz * e * 0.45
def hat(open_=False):
    n = int((0.25 if open_ else 0.06) * SR); tt = t_(n)
    return hp(rng.standard_normal(n), 7000) * np.exp(-tt * (12 if open_ else 70)) * 0.18
def impact(length=3.0):
    n = int(length * SR); tt = t_(n)
    f = 30 + 80 * np.exp(-tt * 6)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 1.6)
    noise = lp(rng.standard_normal(n), 3000) * np.exp(-tt * 3) * 0.5
    return np.tanh((boom + noise) * 1.5) * 0.9

K, C, H, HO = kick(), clap(), hat(), hat(True)

# sidechain envelope (ducks pads/bass on every kick from 4 s)
duck = np.ones(N)
def mark_duck(s):
    i = int(s * SR); n = int(0.3 * SR); e = 1 - 0.75 * np.exp(-t_(n) * 14)
    j = min(N, i + n); duck[i:j] = np.minimum(duck[i:j], e[: j - i])

beat_times = np.arange(4.0, 24.0, BEAT)
for b in beat_times:
    add(K, b, gain=1.0); mark_duck(b)
    beat_idx = int(round((b - 4.0) / BEAT))
    if beat_idx % 2 == 1: add(C, b, pan=0.1)
    add(H, b + BEAT / 2, pan=0.3)
    if beat_idx % 4 == 3: add(HO, b + BEAT / 2, pan=-0.3, gain=0.8)
# 16th hats in the gameplay section for energy
for s in np.arange(11.0, 21.0, BEAT / 4):
    add(H, s, pan=-0.2, gain=0.35)
# fill before the win
for k, s in enumerate(np.arange(23.0, 24.0, BEAT / 4)):
    add(C, s, gain=0.25 + 0.06 * k)
# intro: heartbeat kicks on the text hits
for s in (0.5, 1.5, 2.5):
    add(K, s, gain=0.7); add(impact(0.8), s, gain=0.25)

# ---------------- harmony: Am - F - C - G, one chord per bar (2 s)
prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]
bass_roots = [45, 41, 48, 43]

def pad_chord(ch, length, cutoff):
    n = int(length * SR); sig = np.zeros(n)
    for m in ch:
        sig += saw(note(m), n, 0.004) + 0.5 * saw(note(m + 12), n, 0.006)
    sig = lp(sig, cutoff) * env(n, a=0.3, d=9e9, s=1, rel=0.4)
    return sig * 0.12

# intro pad with opening filter (0-4)
for bar in range(2):
    add(pad_chord(prog[0], 2.05, 500 + bar * 900), bar * 2.0, gain=0.9)
# main pads 4-24 (ducked)
pads = np.zeros(N)
for i, start in enumerate(np.arange(4.0, 24.0, 2.0)):
    p = pad_chord(prog[i % 4], 2.05, 2600)
    j = int(start * SR); pads[j:j + len(p)] += p[: N - j]
# outro pads 24-30
for i, start in enumerate([24.0, 26.0]):
    p = pad_chord(prog[i % 4], 2.05, 1800); j = int(start * SR); pads[j:j + len(p)] += p[: N - j] * 0.9
p = pad_chord([57, 60, 64, 69], 2.0, 1400); j = int(28.0 * SR); pads[j:j + len(p)] += p[: N - j] * 1.1
L += pads * duck; R += pads * duck

# bass: offbeat 8ths, ducked
bass = np.zeros(N)
for i, start in enumerate(np.arange(4.0, 24.0, 2.0)):
    root = note(bass_roots[i % 4])
    for e8 in range(8):
        n = int(0.22 * SR); tt = t_(n)
        s = np.sin(2 * np.pi * root * tt) + 0.35 * np.sign(np.sin(2 * np.pi * root * tt))
        s = lp(s, 900) * env(n, a=0.004, d=0.18, rel=0.03) * 0.32
        j = int((start + e8 * BEAT / 2) * SR); bass[j:j + n] += s[: max(0, N - j)]
L += bass * duck; R += bass * duck

# arp: 16ths over chord tones, gameplay + stake sections (8-24)
pattern = [0, 1, 2, 1, 2, 0, 2, 1]
for i, start in enumerate(np.arange(8.0, 24.0, 2.0)):
    ch = prog[i % 4]
    tones = [m + 12 for m in ch] + [ch[0] + 24]
    for k in range(16):
        m = tones[(pattern[k % 8] + (k // 8)) % len(tones)]
        n = int(0.14 * SR)
        s = lp(saw(note(m), n, 0.003), 2200 + 1800 * (k % 4 == 0)) * env(n, a=0.002, d=0.08, rel=0.02) * 0.11
        add(s, start + k * BEAT / 4, pan=0.45 if k % 2 else -0.45)

# lead hook in the gameplay section (11-21): a simple motif per bar
hook = [[76, 74, 72, 74], [72, 69, 72, 76], [79, 76, 74, 72], [74, 71, 74, 79]]
for i, start in enumerate(np.arange(12.0, 20.0, 2.0)):
    for k, m in enumerate(hook[i % 4]):
        n = int(0.45 * SR); tt = t_(n)
        vib = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * tt)
        s = np.sin(2 * np.pi * np.cumsum(note(m) * vib) / SR) + 0.3 * np.sin(4 * np.pi * np.cumsum(note(m) * vib) / SR)
        s = s * env(n, a=0.01, d=0.35, s=0.3, rel=0.08) * 0.12
        add(s, start + k * BEAT, pan=0.1)

# ---------------- FX
# riser 0 -> 4 s
n = int(4.0 * SR); tt = t_(n)
nz = rng.standard_normal(n)
ris = np.zeros(n); seg = int(0.05 * SR)
for k in range(0, n, seg):  # sweeping band-pass approximation via moving low-pass
    fc = 300 + (tt[k] / 4.0) ** 2 * 9000
    ris[k:k + seg] = lp(nz[k:k + seg], fc)
ris *= (tt / 4.0) ** 2 * 0.35
add(ris, 0.0)
add(impact(3.5), 4.0, gain=1.0)          # flash
add(impact(2.0), 9.0, gain=0.55)         # coins collide
riser2 = lp(rng.standard_normal(int(2 * SR)), 6000) * np.linspace(0, 0.3, int(2 * SR)) ** 2
add(riser2, 22.0)
add(impact(4.0), 24.0, gain=1.0)         # win
# coin sparkle on the win
for k in range(10):
    n = int(0.12 * SR); tt = t_(n)
    add(np.sin(2 * np.pi * note(84 + (k * 5) % 12) * tt) * np.exp(-tt * 30) * 0.08, 24.05 + k * 0.07, pan=(k % 3 - 1) * 0.6)

# ---------------- master
mix = np.stack([L, R], axis=1)
mix = hp(mix.T, 25).T
fade = int(1.5 * SR); mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
mix = np.tanh(mix * 0.9) / np.tanh(0.9)
mix /= np.max(np.abs(mix)) / 0.85
wavfile.write('soundtrack.wav', SR, (mix * 32767).astype(np.int16))
print('peak ok, seconds:', len(mix) / SR)
