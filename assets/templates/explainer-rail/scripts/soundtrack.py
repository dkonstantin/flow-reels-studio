"""Synthesize an original music bed + whoosh SFX at every chapter cut, mix under the VO -> public/soundtrack.wav"""
import json, subprocess, pathlib, numpy as np
root = pathlib.Path(__file__).resolve().parent.parent
tl = json.loads((root / "src/timeline.json").read_text())
SR = 44100; dur = tl["duration"]; n = int(SR * dur); t = np.arange(n) / SR
rng = np.random.default_rng(7)

def env(length, a, r):
    e = np.ones(length); ai = min(int(a * SR), length // 2); ri = min(int(r * SR), length // 2)
    e[:ai] = np.linspace(0, 1, ai); e[-ri:] *= np.exp(-np.linspace(0, 5, ri)); return e

# music: 92 bpm soft keys (Fmaj7 - Am7 - Dm7 - Bbmaj7), plucky bass, light hats
bpm = 92; beat = 60 / bpm; bar = 4 * beat
chords = [[53, 57, 60, 64], [57, 60, 64, 67], [50, 53, 57, 60], [46, 50, 53, 57]]
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
music = np.zeros(n)
for b in range(int(dur / bar) + 1):
    ch = chords[b % 4]
    for k in range(8):                       # 8th-note arpeggio
        st = int((b * bar + k * beat / 2) * SR); L = int(beat * 0.9 * SR)
        if st >= n: break
        L = min(L, n - st); f = hz(ch[k % 4] + 12)
        tt = np.arange(L) / SR
        music[st:st + L] += 0.12 * np.sin(2 * np.pi * f * tt) * np.exp(-tt * 5)
    st = int(b * bar * SR); L = min(int(bar * SR), n - st)   # pad
    if L > 0:
        tt = np.arange(L) / SR
        pad = sum(np.sin(2 * np.pi * hz(m) * tt) for m in ch) / 4
        music[st:st + L] += 0.08 * pad * env(L, 0.4, 0.6)
        bass = np.sin(2 * np.pi * hz(ch[0] - 12) * tt) * np.exp(-(tt % beat) * 4)
        music[st:st + L] += 0.10 * bass
for k in range(int(dur / (beat / 2))):    # hats on off-beats
    st = int((k * beat / 2 + beat / 4) * SR); L = int(0.04 * SR)
    if st + L < n: music[st:st + L] += 0.03 * rng.standard_normal(L) * np.exp(-np.linspace(0, 8, L))
music *= np.clip(t / 1.5, 0, 1) * np.clip((dur - t) / 2.0, 0, 1)

# whoosh: band-passed noise sweep, 0.35 s, centred on each cut
sfx = np.zeros(n)
def whoosh(at):
    L = int(0.45 * SR); st = int(max(0, at - 0.25) * SR)
    if st + L >= n: return
    noise = rng.standard_normal(L); out = np.zeros(L); y1 = y2 = 0.0
    for i in range(L):                        # resonant sweep 300 Hz -> 3 kHz -> 600 Hz
        p = i / L; fc = 300 + 2700 * np.sin(np.pi * p); w = 2 * np.pi * fc / SR; r = 0.97
        y = noise[i] * (1 - r) + 2 * r * np.cos(w) * y1 - r * r * y2; y2, y1 = y1, y; out[i] = y
    out *= np.sin(np.pi * np.linspace(0, 1, L)) ** 2
    sfx[st:st + L] += 0.5 * out / (np.abs(out).max() + 1e-9)
for c in tl["chapters"][1:]: whoosh(c["start"])

raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(root / "public/voice.mp3"), "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
                     capture_output=True, check=True).stdout
vo = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
voice = np.zeros(n); voice[:min(n, len(vo))] = vo[:n]
mix = voice * 1.0 + music * 0.55 + sfx * 0.35
mix /= max(1.0, np.abs(mix).max() / 0.95)
pcm = (np.stack([mix, mix], 1) * 32767).astype(np.int16)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-", str(root / "public/soundtrack.wav")],
               input=pcm.tobytes(), check=True)
print("wrote public/soundtrack.wav", round(dur, 2), "s")
