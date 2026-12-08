#!/usr/bin/env python3
"""영상뚝딱 — AI 목소리 기본 엔진: Supertonic 3 한국어(sherpa-onnx, MIT 코드·OpenRAIL-M 모델, 상업 사용 가능)

  사용: python3 tools/tts-supertonic.py 대사.json 영상.mp4 -o 완성.mp4 [--sample 폴더]
    대사.json: {"voices":{"여":1,"남":6}, "steps":16, "stSpeed":1.0, "lines":[{"who":"여|남","say":"읽을 글","start":0.3,"end":3.2}]}
      - start/end 는 그 대사가 들어갈 칸(초). 칸보다 길면 1.2배까지 빠르게 다시 만들고, 그래도 길면 멈춤.
      - say 는 대화체(C2판): 쉼표·마침표로 0.25~0.4초 쉼, 한 문장 3초 안팎. 숫자는 우리말로 바꿈(1895년 → 천팔백구십오 년).
  하는 일(정본 G-07): 줄마다 목소리 → 앞뒤 무음 다듬기 + 끝 60ms 페이드(뚝 끊김 방지) → 칸에 놓기
                       → 배경음(영상 소리)을 대사 동안 -18 dB 로 부드럽게 낮춤 → 섞기 → -14 LUFS · -1 dBTP
  준비: 환경변수 SHERPA_BIN(sherpa-onnx-offline-tts), SUPERTONIC_DIR(모델 폴더). 기본은 ~/st/ 아래.
  AI 목소리이므로 caption 'AI 사용: 목소리 — Supertonic 3'(C-35).
"""
import json, os, re, subprocess, sys, tempfile
import numpy as np, scipy.io.wavfile as w

HOME = os.path.expanduser('~')
def _pick(*ps):
    for p in ps:
        if p and os.path.exists(p): return p
    return ps[-1]
B = os.environ.get('SHERPA_BIN') or _pick(HOME + '/st/sherpa-onnx-v2.0.1-linux-x64-static/bin/sherpa-onnx-offline-tts', '/home/user/st/sherpa-onnx-v2.0.1-linux-x64-static/bin/sherpa-onnx-offline-tts')
M = os.environ.get('SUPERTONIC_DIR') or _pick(HOME + '/st/sherpa-onnx-supertonic-3-tts-int8-2026-05-11', '/home/user/st/sherpa-onnx-supertonic-3-tts-int8-2026-05-11')
SR = 48000

# ---- 숫자·영어 읽기(간단판) ----
D = "영일이삼사오육칠팔구"
def sino(n):
    n = int(n)
    if n == 0: return "영"
    out, i = [], 0
    for unit in ["", "만", "억", "조"]:
        c = n % 10000; n //= 10000
        if c:
            s = ""
            for p, u in ((1000, "천"), (100, "백"), (10, "십"), (1, "")):
                d = c // p % 10
                if d: s += ("" if d == 1 and u else D[d]) + u
            out.insert(0, s + unit)
        if not n: break
    return "".join(out)
EN = {"Juteopolis": "주토폴리스", "golden fibre": "골든 파이버", "golden fiber": "골든 파이버", "FITI": "피티", "ECO": "에코"}
def norm(t):
    for k, v in EN.items(): t = re.sub(k, v, t, flags=re.I)
    t = re.sub(r"(?<=\d),(?=\d{3})", "", t)
    t = re.sub(r"(\d+)\s*~\s*(\d+)\s*일", lambda m: f"{sino(m.group(1))} 일에서 {sino(m.group(2))} 일", t)
    t = re.sub(r"(\d+)\.(\d+)", lambda m: sino(m.group(1)) + " 점 " + " ".join(D[int(c)] for c in m.group(2)), t)
    t = re.sub(r"(\d+)\s*(년|일|월|개월|퍼센트|원)", lambda m: sino(m.group(1)) + " " + m.group(2), t)
    t = re.sub(r"\d+", lambda m: sino(m.group(0)), t)
    return t.replace("·", ", ").replace("~", "에서 ")

def tts(text, sid, steps, speed, out):
    cmd = [B, f'--supertonic-duration-predictor={M}/duration_predictor.int8.onnx', f'--supertonic-text-encoder={M}/text_encoder.int8.onnx',
           f'--supertonic-vector-estimator={M}/vector_estimator.int8.onnx', f'--supertonic-vocoder={M}/vocoder.int8.onnx',
           f'--supertonic-tts-json={M}/tts.json', f'--supertonic-unicode-indexer={M}/unicode_indexer.bin', f'--supertonic-voice-style={M}/voice.bin',
           '--lang=ko', f'--num-steps={steps}', f'--sid={sid}', '--num-threads=4', f'--speed={speed:.3f}', f'--output-filename={out}', text]
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    sr, a = w.read(out); a = a.astype(np.float32) / (32768 if a.dtype == np.int16 else 1)
    if a.ndim > 1: a = a.mean(1)
    if sr != SR:
        from scipy.signal import resample_poly
        from math import gcd
        g = gcd(SR, sr); a = resample_poly(a, SR // g, sr // g).astype(np.float32)
    # 앞뒤 무음 다듬기(앞 30ms·뒤 120ms 숨 남김) + 끝 60ms 페이드
    e = np.convolve(np.abs(a), np.ones(480) / 480, 'same'); idx = np.where(e > 0.02 * (np.abs(a).max() + 1e-9))[0]
    if len(idx): a = a[max(0, idx[0] - int(0.03 * SR)): idx[-1] + int(0.12 * SR)]
    f = int(0.06 * SR); a[-f:] *= np.linspace(1, 0, f); a[:int(0.01 * SR)] *= np.linspace(0, 1, int(0.01 * SR))
    return a

from scipy.signal import lfilter
def kw(m):
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], m, axis=0)
    return lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], y, axis=0)
def st_loud(m, win=3.0, hop=0.1):
    p = (kw(m) ** 2).sum(1); c = np.concatenate([[0], np.cumsum(p)]); W, H = int(win * SR), int(hop * SR)
    t = np.arange(0, max(1, len(p) - W), H); return t + W // 2, -0.691 + 10 * np.log10((c[t + W] - c[t]) / W + 1e-12)
def integrated(m):
    p = (kw(m) ** 2).sum(1); W, H = int(0.4 * SR), int(0.1 * SR); c = np.concatenate([[0], np.cumsum(p)])
    t = np.arange(0, len(p) - W, H); z = (c[t + W] - c[t]) / W; L = -0.691 + 10 * np.log10(z + 1e-12)
    z = z[L > -70]; g = -0.691 + 10 * np.log10(z.mean()) - 10; L = -0.691 + 10 * np.log10(z + 1e-12)
    return -0.691 + 10 * np.log10(z[L > g].mean())
def rider(m, target=None):
    c, L = st_loud(m); ok = L > -50
    tg = np.median(L[ok]) if target is None else target
    gdb = np.clip(tg - L, -6, 6); gdb[~ok] = 0
    k = np.ones(5) / 5; gdb = np.convolve(np.pad(gdb, 2, mode='edge'), k, 'valid')   # 0.5초 고르기
    return (10 ** (np.interp(np.arange(len(m)), c, gdb) / 20)).astype(np.float32)

def main():
    A = sys.argv[1:]
    if len(A) < 2 or '-o' not in A: print(__doc__); sys.exit(2)
    sc = json.load(open(A[0], encoding='utf-8')); video = A[1]; out = A[A.index('-o') + 1]
    sample = A[A.index('--sample') + 1] if '--sample' in A else None
    voices = sc.get('voices', {"여": 1, "남": 6}); steps = int(sc.get('steps', 16))
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], capture_output=True, text=True).stdout)
    track = np.zeros(int(dur * SR) + SR, np.float32); wins = []; tmp = tempfile.mkdtemp(); bad = []
    for i, l in enumerate(sc['lines']):
        text = norm(l.get('say') or l['text']); room = float(l['end']) - float(l['start']); sp = float(sc.get('stSpeed', 1.0))   # 'speed' 는 MeloTTS 용이라 따로 둠
        a = tts(text, voices[l['who']], steps, sp, f'{tmp}/{i}.wav')
        if len(a) / SR > room:
            sp = min(1.2, sp * (len(a) / SR) / (room * 0.97)); a = tts(text, voices[l['who']], steps, sp, f'{tmp}/{i}.wav')
        d = len(a) / SR
        if d > room + 0.05: bad.append(f"{i + 1}줄 {d:.2f}초 > 칸 {room:.2f}초 — 대사를 줄이세요: {text}")
        s0 = int(float(l['start']) * SR); track[s0:s0 + len(a)] += a[:len(track) - s0]
        wins.append((float(l['start']), float(l['start']) + d))
        if sample and i < 2: os.makedirs(sample, exist_ok=True); w.write(f"{sample}/{os.path.basename(out)[:-4]}-{l['who']}{i + 1}.wav", SR, (a * 32767).astype(np.int16))
        print(f"{i + 1:02d} {l['who']}(sid {voices[l['who']]}) {d:.2f}초 / 칸 {room:.2f}초{' · 빠르게 %.2f' % sp if sp > 1.001 else ''}  {text}")
    gaps = [wins[i + 1][0] - wins[i][1] for i in range(len(wins) - 1)]
    if gaps and min(gaps) < 0.25: bad.append(f"문장 사이 쉼이 {min(gaps):.2f}초 — 0.25초 이상 필요(숨소리 없이 붙음)")
    if bad: print('❌ 대사 문제:\n - ' + '\n - '.join(bad)); sys.exit(3)
    vw = f'{tmp}/voice.wav'; w.write(vw, SR, (np.clip(track, -1, 1) * 32767).astype(np.int16))
    # 대사 동안 배경 -18 dB(0.126), 앞 0.2초·뒤 0.35초에 걸쳐 부드럽게
    g = 10 ** (-18 / 20)
    r = '+'.join([f"clip(min((t-{s - 0.2:.2f})/0.2\\,({e + 0.35:.2f}-t)/0.35)\\,0\\,1)" for s, e in wins]) or '0'
    base = 10 ** (float(sc.get('musicDb', -5)) / 20)   # 대사 없는 곳 음악이 대사보다 크게 튀지 않게(단기 크기 차 3 LU 이하)
    tail = 10 ** (float(sc.get('tailDb', -6)) / 20); t0 = wins[-1][1] + 0.8   # 끝 화면(대사 뒤) 음악은 조금 더 낮춤
    duck = f"volume='{base:.3f}*(1-{1 - g:.3f}*min(1\\,{r}))*(1-{1 - tail:.3f}*clip((t-{t0:.2f})/0.6\\,0\\,1))':eval=frame"
    fc = (f"[0:a]aresample={SR},aformat=channel_layouts=stereo,{duck}[bg];[1:a]aformat=channel_layouts=stereo[v];"
          f"[bg][v]amix=inputs=2:normalize=0:duration=first[m]")
    mixw = f'{tmp}/mix.wav'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', video, '-i', vw, '-filter_complex', fc, '-map', '[m]', mixw], check=True)
    # 3초 단기 크기를 고르게(자동 레벨러: BS.1770 K-가중 3초 크기를 재고 목표에 맞춰 천천히 이득 조정, 3번 반복)
    sr_, m = w.read(mixw); m = m.astype(np.float32) / 32768
    for _ in range(4): m = m * rider(m)[:, None]
    m *= 10 ** ((-14 - integrated(m)) / 20)
    w.write(mixw, SR, (np.clip(m, -1, 1) * 32767).astype(np.int16))
    # 순간 최대: -1.5 dBFS 제한(AAC 인코딩 뒤에도 -1 dBTP 안쪽)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', video, '-i', mixw, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-af', 'alimiter=limit=0.80:attack=2:release=60:level=disabled',
                    '-ar', str(SR), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], check=True)
    print('✅', out)

if __name__ == '__main__':
    main()
