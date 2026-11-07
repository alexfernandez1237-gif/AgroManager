import json, subprocess, os, sys
D = sys.argv[1]
tl = json.load(open(f'{D}/timeline.json'))
sc = {s['id']: s for s in json.load(open(f'{D}/script.json'))}
frames, t0, end = tl['frames'], tl['t0'], tl['end']
# 1) Video: cuadros con su duración real → 30 fps constantes
lines = []
for i, fr in enumerate(frames):
    t = fr['t'] - t0
    nxt = (frames[i + 1]['t'] - t0) if i + 1 < len(frames) else end
    if nxt <= 0: continue
    lines.append(f"file 'frames/{fr['name']}'\nduration {max(0.001, nxt - max(0, t)):.4f}")
lines.append(f"file 'frames/{frames[-1]['name']}'")
# El primer cuadro cubre desde t=0
first_t = frames[0]['t'] - t0
if first_t > 0: lines.insert(0, f"file 'frames/{frames[0]['name']}'\nduration {first_t:.4f}")
open(f'{D}/frames.txt', 'w').write('\n'.join(lines))
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', f'{D}/frames.txt',
  '-vf', 'scale=1920:1080:flags=lanczos,format=yuv420p,fade=t=in:st=0:d=0.8,fade=t=out:st=%.2f:d=1.2' % (end - 1.3),
  '-r', '30', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-movflags', '+faststart', f'{D}/video_only.mp4'], check=True)
# 2) Voz: cada locución en su escena (pequeña pausa inicial)
inputs, filt = [], []
for i, m in enumerate(tl['marks']):
    inputs += ['-i', f"{D}/vo_{m['id']}.wav"]
    delay = int((m['start'] + 0.35) * 1000)
    filt.append(f'[{i}:a]adelay={delay}|{delay}[v{i}]')
n = len(tl['marks'])
filt.append(''.join(f'[v{i}]' for i in range(n)) + f'amix=inputs={n}:normalize=0,apad,atrim=0:{end:.2f}[voice]')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *inputs, '-filter_complex', ';'.join(filt), '-map', '[voice]', '-ar', '48000', '-ac', '2', f'{D}/voice.wav'], check=True)
# 3) Música baja que se atenúa cuando habla la voz (ducking)
subprocess.run(['python3', f'{D}/music.py', f'{end:.2f}', f'{D}/music.wav'], check=True)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{D}/voice.wav', '-i', f'{D}/music.wav', '-filter_complex',
  '[1:a]volume=0.22[m];[m][0:a]sidechaincompress=threshold=0.03:ratio=6:attack=40:release=600[md];[0:a][md]amix=inputs=2:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=9[a]',
  '-map', '[a]', '-ar', '48000', f'{D}/mix.wav'], check=True)
# 4) Unión final
out = sys.argv[2]
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{D}/video_only.mp4', '-i', f'{D}/mix.wav', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], check=True)
print('listo', out, os.path.getsize(out) // 1024, 'KB')
