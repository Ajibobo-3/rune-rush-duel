"""20 s hype track for the $RUNE video. 128 BPM, A minor, Am-F-C-G.
bar 0 build | drop at bar 1 | bars 1-6 full beat + hook | bar 7 breakdown | drop at bar 8 | fade at 19.4
"""
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 44100
DUR = 30.0
N = int(SR * DUR)
B = 60 / 128
BAR = B * 4
rng = np.random.default_rng(21)
L = np.zeros(N); R = np.zeros(N)

def t_(n): return np.arange(n) / SR
def note(m): return 440.0 * 2 ** ((m - 69) / 12)
def put(buf, sig, start, gain=1.0):
    i = int(start * SR)
    if i >= N or i < 0: return
    sig = sig[: N - i] * gain; buf[i:i + len(sig)] += sig
def add(sig, start, pan=0.0, gain=1.0):
    put(L, sig * np.sqrt(0.5 * (1 - pan)), start, gain); put(R, sig * np.sqrt(0.5 * (1 + pan)), start, gain)
def lp(x, fc, order=2): return sosfilt(butter(order, min(fc, SR / 2 - 100) / (SR / 2), 'low', output='sos'), x)
def hp(x, fc, order=2): return sosfilt(butter(order, fc / (SR / 2), 'high', output='sos'), x)
def saw(f, n, detune=0.0, voices=3):
    tt = t_(n); out = np.zeros(n)
    ds = np.linspace(-detune, detune, voices) if voices > 1 else [0]
    for d in ds: out += 2 * ((tt * f * (1 + d) + rng.random()) % 1.0) - 1
    return out / voices
def env(n, a=0.005, d=0.2, s=0.0, rel=0.03):
    tt = t_(n); e = np.where(tt < a, tt / a, np.exp(-(tt - a) / max(d, 1e-4)) * (1 - s) + s)
    r = min(int(rel * SR), n); e[-r:] *= np.linspace(1, 0, r); return e

# ---------------- drums
def kick(g=1.0):
    n = int(0.42 * SR); tt = t_(n); f = 42 + 140 * np.exp(-tt * 32)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 6.5)
    click = hp(rng.standard_normal(n), 2500) * np.exp(-tt * 350) * 0.35
    return np.tanh((body + click) * 2.2) * 0.95 * g
def clap():
    n = int(0.32 * SR); tt = t_(n); nz = hp(lp(rng.standard_normal(n), 7000), 1000)
    e = np.exp(-tt * 16) + 0.7 * np.exp(-((tt - 0.01) % 0.0105) * 420) * (tt < 0.034)
    return nz * e * 0.5
def snare(g=1.0):
    n = int(0.18 * SR); tt = t_(n)
    tone = np.sin(2 * np.pi * 190 * tt) * np.exp(-tt * 30) * 0.4
    nz = hp(rng.standard_normal(n), 1500) * np.exp(-tt * 22) * 0.45
    return (tone + nz) * g
def hat(open_=False):
    n = int((0.22 if open_ else 0.05) * SR); tt = t_(n)
    return hp(rng.standard_normal(n), 7500) * np.exp(-tt * (13 if open_ else 80)) * 0.2
def impact(length=2.5, g=1.0):
    n = int(length * SR); tt = t_(n); f = 28 + 90 * np.exp(-tt * 7)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 1.8)
    nz = lp(rng.standard_normal(n), 2500) * np.exp(-tt * 3.5) * 0.6
    return np.tanh((boom + nz) * 1.6) * 0.9 * g
def riser(length, top=10000, g=0.35):
    n = int(length * SR); tt = t_(n); nz = rng.standard_normal(n); out = np.zeros(n); seg = int(0.03 * SR)
    for k in range(0, n, seg): out[k:k + seg] = hp(lp(nz[k:k + seg], 400 + (tt[k] / length) ** 2 * top), 200)
    return out * (tt / length) ** 2 * g

K, C, H, HO = kick(), clap(), hat(), hat(True)

duck = np.ones(N)
def mark_duck(s, depth=0.8):
    i = int(s * SR); n = int(0.32 * SR); e = 1 - depth * np.exp(-t_(n) * 13)
    j = min(N, i + n)
    if i < N: duck[i:j] = np.minimum(duck[i:j], e[: j - i])

full = [(BAR, BAR * 13), (BAR * 14, 29.4)]
def in_full(s): return any(a <= s < b for a, b in full)

# build: heartbeat kicks on each text cut
for k in range(4): add(kick(0.75), k * B); add(impact(0.6, 0.2), k * B)
for k in range(8): add(snare(0.15 + 0.08 * k), BAR - B * 2 + k * B / 4)
add(riser(BAR, g=0.4), 0.0)

beats = np.arange(0, 29.4, B)
for b in beats:
    if not in_full(b): continue
    idx = int(round(b / B))
    add(K, b); mark_duck(b)
    if idx % 2 == 1: add(C, b, pan=0.05)
    add(HO, b + B / 2, pan=-0.25, gain=0.75)
    for q in (0.25, 0.75): add(H, b + B * q, pan=0.3, gain=0.5)
# bar 6 (checklist) gets a little extra snare on the ticks
for i in range(5):  # stake chips popping in
    n = int(0.1 * SR); tt = t_(n); add(np.sin(2 * np.pi * note(84 + i * 2) * tt) * np.exp(-tt * 35) * 0.08, BAR * 3 + B * (4 + i * 0.5))
for k in range(4): add(snare(0.35), BAR * 12 + k * B)  # PLAY / WIN / POST / REPEAT hits
# breakdown bar 7: accelerating snare roll + riser, then a gap before the drop
roll = []
s = BAR * 13
while s < BAR * 14 - B / 4:
    frac = (s - BAR * 13) / BAR
    roll.append(s); s += B / (2 if frac < 0.5 else 4 if frac < 0.75 else 8)
for k, s0 in enumerate(roll): add(snare(0.18 + 0.5 * k / len(roll)), s0)
add(riser(BAR, top=12000, g=0.5), BAR * 13)
add(impact(3.0, 1.0), BAR); add(impact(3.5, 1.1), BAR * 14)
for at in (BAR * 6, BAR * 9): add(impact(1.6, 0.5), at)  # section changes

# ---------------- harmony
prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]
roots = [33, 29, 36, 31]
music_d = np.zeros(N)  # ducked bus
def chord_at(s): return int(s // BAR) % 4
# filtered pad in build and breakdown
for start, cut in ((0.0, 700), (BAR * 13, 900)):
    n = int(BAR * SR); sig = np.zeros(n)
    for m in prog[chord_at(start)]: sig += saw(note(m), n, 0.006) + 0.5 * saw(note(m + 12), n, 0.008)
    tt = t_(n); sweep = np.zeros(n); seg = int(0.02 * SR)
    for k in range(0, n, seg): sweep[k:k + seg] = lp(sig[k:k + seg], cut + (tt[k] / BAR) ** 2 * 3500)
    add(sweep * env(n, a=0.2, d=9e9, s=1, rel=0.05) * 0.13, start)
# supersaw stabs on offbeats during full sections
for b in beats:
    if not in_full(b): continue
    ch = prog[chord_at(b)]
    n = int(B * 0.45 * SR); sig = np.zeros(n)
    for m in ch + [ch[0] + 12]: sig += saw(note(m + 12), n, 0.012, voices=5)
    put(music_d, lp(sig, 5200) * env(n, a=0.003, d=0.12, rel=0.02) * 0.11, b + B / 2)
# rolling bass, 16ths with root/octave
for b in beats:
    if not in_full(b): continue
    r = roots[chord_at(b)]
    for k in range(4):
        m = r + (12 if k == 2 else 0)
        n = int(B / 4 * 0.9 * SR); tt = t_(n)
        sig = saw(note(m), n, 0.003) * 0.6 + np.sin(2 * np.pi * note(m) * tt) * 0.8
        put(music_d, lp(sig, 700 + 500 * (k == 2)) * env(n, a=0.002, d=0.09, rel=0.01) * 0.33, b + k * B / 4)
L += music_d * duck; R += music_d * duck

# ---------------- the hook: 2-bar syncopated motif, bright pluck-lead
hook = [(0, 76, 0.5), (0.75, 76, 0.25), (1.5, 74, 0.5), (2, 72, 0.5), (2.75, 74, 0.25), (3, 76, 0.75),
        (4, 77, 0.5), (4.75, 76, 0.25), (5.5, 74, 0.5), (6, 72, 0.5), (6.75, 71, 0.25), (7, 72, 0.75)]
def lead(m, length):
    n = int(length * SR); tt = t_(n); vib = 1 + 0.003 * np.sin(2 * np.pi * 6 * tt) * (tt > 0.12)
    ph = np.cumsum(note(m) * vib) / SR
    sig = (2 * (ph % 1) - 1) * 0.5 + (2 * ((ph * 1.005) % 1) - 1) * 0.5 + 0.4 * np.sin(2 * np.pi * ph * 2)
    return lp(sig, 4200) * env(n, a=0.004, d=0.22, s=0.45, rel=0.04) * 0.17
def play_hook(start, bars):
    for rep in range(bars // 2):
        for beat, m, ln in hook:
            s = start + rep * BAR * 2 + beat * B
            add(lead(m, ln * B + 0.05), s, pan=0.0)
            add(lead(m, ln * B + 0.05) * 0.35, s + B * 0.75, pan=0.5)   # dotted-8th echo
            add(lead(m - 12, ln * B + 0.05) * 0.4, s, pan=-0.2)
play_hook(BAR * 3, 4)        # stake $RUNE + challenge
play_hook(BAR * 9, 2)        # win cards
play_hook(BAR * 14, 2)       # final drop
# drop-bar 1-2 riff: octave stabs on the identity cuts
for k, m in enumerate([69, 72, 76, 74, 72, 71, 72, 76]):
    add(lead(m, B * 0.4), BAR + k * B, gain=0.8)
# coin sparkles on the CA reveal and the url pill
for base in (BAR * 14 + B * 3.5, BAR * 14 + B * 5, BAR * 9 + B * 2):
    for k in range(6):
        n = int(0.12 * SR); tt = t_(n)
        add(np.sin(2 * np.pi * note(88 + (k * 3) % 12) * tt) * np.exp(-tt * 28) * 0.07, base + k * 0.05, pan=(k % 3 - 1) * 0.6)
# final hit
add(impact(1.5, 0.6), 29.0)

# ---------------- master
mix = np.stack([L, R], axis=1)
mix = hp(mix.T, 28).T
fade = int(0.7 * SR); mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
mix = np.tanh(mix * 1.1) / np.tanh(1.1)
mix /= np.max(np.abs(mix)) / 0.89
wavfile.write('/home/claude/media/update_track.wav', SR, (mix * 32767).astype(np.int16))
print('ok', len(mix) / SR)
