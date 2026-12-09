"""sfx.py - procedural sound design for the reel (no samples needed).
Reads out/cues.json (written by render.mjs: [{f, name, gain}]) and writes out/sfx.wav.
Every visual event already registered a cue with E.sfx(frame, name, gain) in the scene code,
so sound is frame-locked to motion. Optional quiet pulse bed: --bed.
usage: python3 sfx.py [--bed] [--frames N]
"""
import json, sys, wave
import numpy as np
from scipy.signal import butter, sosfilt

SR, FPS = 44100, 30
rng = np.random.default_rng(1)
t_ = lambda d: np.arange(int(SR * d)) / SR

def bp(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], 'band', fs=SR, output='sos'), x)
def hp(x, f):
    return sosfilt(butter(2, f, 'high', fs=SR, output='sos'), x)
def lp(x, f):
    return sosfilt(butter(2, f, 'low', fs=SR, output='sos'), x)
def env(n, a=0.005, d=0.1):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)
def sweep(f0, f1, d):
    t = t_(d); f = np.geomspace(f0, f1, len(t)); return np.sin(2 * np.pi * np.cumsum(f) / SR)

def whoosh(d=0.28):
    n = rng.standard_normal(int(SR * d)); t = t_(d)
    e = np.sin(np.pi * t / d) ** 2
    return bp(n, 600, 5000) * e * 0.35
def pop():
    d = 0.07; return sweep(900, 260, d) * env(int(SR * d), 0.001, 0.025) * 0.6
def hit():
    d = 0.14; return (sweep(160, 60, d) * env(int(SR * d), 0.001, 0.05) * 0.9 + hp(rng.standard_normal(int(SR * d)), 3000) * env(int(SR * d), 0.0005, 0.008) * 0.3)
def stamp():
    d = 0.35; n = int(SR * d)
    body = sweep(110, 45, d) * env(n, 0.001, 0.09)
    crack = bp(rng.standard_normal(n), 300, 4000) * env(n, 0.0005, 0.03)
    return body * 1.0 + crack * 0.6
def tick():
    d = 0.03; return np.sin(2 * np.pi * 2400 * t_(d)) * env(int(SR * d), 0.0005, 0.006) * 0.4
def click():
    d = 0.05; x = hp(rng.standard_normal(int(SR * d)), 2000) * env(int(SR * d), 0.0003, 0.004)
    return (x + np.roll(x, int(SR * 0.025)) * 0.6) * 0.6
def typ():
    d = 0.04; f = rng.uniform(1800, 3200)
    return (hp(rng.standard_normal(int(SR * d)), f) * env(int(SR * d), 0.0003, 0.005) * 0.45)
def ring():
    d = 0.7; t = t_(d); return (np.sin(2 * np.pi * 1180 * t) + 0.4 * np.sin(2 * np.pi * 2360 * t)) * env(len(t), 0.002, 0.18) * 0.18
def ding():
    d = 0.9; t = t_(d); return (np.sin(2 * np.pi * 1320 * t) + 0.6 * np.sin(2 * np.pi * 1980 * t)) * env(len(t), 0.002, 0.25) * 0.22
def paper():
    d = 0.3; n = rng.standard_normal(int(SR * d)) * (rng.random(int(SR * d)) > 0.7)
    return bp(n, 1500, 7000) * np.sin(np.pi * t_(d) / d) * 0.35
def zip_():
    d = 0.25; n = rng.standard_normal(int(SR * d)); t = t_(d)
    return hp(n, 2500) * (t / d) ** 2 * 0.3
def scribble():
    d = 0.35; n = rng.standard_normal(int(SR * d)); t = t_(d)
    return bp(n, 1500, 6000) * (0.5 + 0.5 * np.sin(2 * np.pi * 22 * t)) * np.sin(np.pi * t / d) * 0.3
def thud():
    d = 0.12; return sweep(140, 70, d) * env(int(SR * d), 0.001, 0.04) * 0.7
def confetti():
    d = 0.5; out = np.zeros(int(SR * d))
    for _ in range(14):
        s = int(rng.uniform(0, d - 0.04) * SR); x = tick() * rng.uniform(0.3, 0.9); out[s:s + len(x)] += x
    return out
def dots():
    d = 0.45; n = rng.standard_normal(int(SR * d)); t = t_(d)
    rise = bp(n, 300, 3000) * (t / d) ** 1.5 * 0.35
    sub = sweep(90, 40, d) * np.exp(-((t - d * 0.6) ** 2) / 0.004) * 0.6
    return rise + sub

BANK = dict(whoosh=whoosh, pop=pop, hit=hit, stamp=stamp, tick=tick, click=click, type=typ, ring=ring,
            ding=ding, paper=paper, zip=zip_, scribble=scribble, thud=thud, confetti=confetti, dots=dots)

def bed(n):
    """quiet 112 bpm pulse: soft kick on beats, closed hat on off-beats"""
    out = np.zeros(n); beat = 60 / 112
    k = sweep(120, 45, 0.18) * env(int(SR * 0.18), 0.001, 0.07) * 0.22
    h = hp(rng.standard_normal(int(SR * 0.05)), 7000) * env(int(SR * 0.05), 0.0005, 0.012) * 0.06
    t = 0.0
    while t < n / SR:
        s = int(t * SR); out[s:s + len(k)] += k[: max(0, n - s)]
        s2 = int((t + beat / 2) * SR)
        if s2 < n: out[s2:s2 + len(h)] += h[: max(0, n - s2)]
        t += beat
    return out

if __name__ == '__main__':
    cues = json.load(open('out/cues.json'))
    frames = int(sys.argv[sys.argv.index('--frames') + 1]) if '--frames' in sys.argv else max(c['f'] for c in cues) + 60
    N = int(frames / FPS * SR)
    mix = np.zeros(N)
    for c in cues:
        fn = BANK.get(c['name'])
        if not fn: continue
        x = fn() * c.get('gain', 1); s = int(c['f'] / FPS * SR)
        if s >= N: continue
        mix[s:s + len(x)] += x[: N - s]
    if '--bed' in sys.argv: mix += bed(N)
    mix = np.tanh(mix * 1.4) * 0.8  # soft limiter
    st = np.stack([mix, mix], 1)
    with wave.open('out/sfx.wav', 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((st * 32767).astype('<i2').tobytes())
    print('wrote out/sfx.wav', len(cues), 'cues', frames, 'frames')
