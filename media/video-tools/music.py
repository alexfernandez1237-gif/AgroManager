# Base ambiental suave generada por síntesis (sin material con derechos de autor).
import numpy as np, wave, sys
sr = 48000
total = float(sys.argv[1]) if len(sys.argv) > 1 else 150
out = sys.argv[2] if len(sys.argv) > 2 else 'music.wav'
n = int(total * sr)
t = np.arange(n) / sr
f = lambda m: 440 * 2 ** ((m - 69) / 12)
# Progresión I–V–vi–IV en Do mayor, voicings abiertos y graves
chords = [[48, 55, 64, 67, 72], [43, 55, 62, 67, 71], [45, 57, 64, 69, 72], [41, 53, 60, 65, 69]]
dur = 8.0
sig = np.zeros(n)
for i, start in enumerate(np.arange(0, total, dur)):
    a, b = int(start * sr), min(n, int((start + dur + 3) * sr))
    tt = t[a:b] - start
    env = np.clip(tt / 2.5, 0, 1) * np.clip((dur + 3 - tt) / 3, 0, 1)
    for j, m in enumerate(chords[i % len(chords)]):
        fr = f(m)
        tone = np.sin(2 * np.pi * fr * tt) + 0.35 * np.sin(2 * np.pi * fr * 2.003 * tt) + 0.5 * np.sin(2 * np.pi * fr * 0.998 * tt + 1.3)
        sig[a:b] += tone * env * (0.9 if j == 0 else 0.55)
# Arpegio suave (campanitas) cada medio compás
for i, start in enumerate(np.arange(4, total - 2, 2.0)):
    ch = chords[int(start // dur) % len(chords)]
    m = ch[[2, 3, 4, 3][i % 4]] + 12
    a = int(start * sr); b = min(n, a + int(2.2 * sr)); tt = t[a:b] - start
    sig[a:b] += 0.22 * np.sin(2 * np.pi * f(m) * tt) * np.exp(-tt * 2.2) * np.clip(tt / 0.01, 0, 1)
# Suavizado (paso bajo simple) + eco tipo reverb
k = 24; sig = np.convolve(sig, np.ones(k) / k, mode='same')
rev = sig.copy()
for d, g in [(0.087, .32), (0.143, .26), (0.211, .2), (0.297, .15)]:
    s = int(d * sr); rev[s:] += g * sig[:-s]
fade = np.clip(t / 3, 0, 1) * np.clip((total - t) / 4, 0, 1)
rev *= fade
rev /= np.max(np.abs(rev)) + 1e-9
L = rev * 0.8; R = np.roll(rev, int(0.012 * sr)) * 0.8
data = (np.stack([L, R], 1) * 32767 * 0.9).astype(np.int16)
w = wave.open(out, 'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(sr); w.writeframes(data.tobytes()); w.close()
print('ok', out, total)
