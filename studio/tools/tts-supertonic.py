#!/usr/bin/env python3
# C-41: sid 미확인, F1·M1 확인 전 쓰지 말 것 (기본 목소리 C-41 은 tools/cm/voice.js — 여 F1 조정판·남 M1 기본, 총괄 12/19)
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

def tts(text, sid, steps, speed, out, fin=0.01, fout=0.06):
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
    f = int(fout * SR); a[-f:] *= np.linspace(1, 0, f) ** 1.5; g0 = int(fin * SR); a[:g0] *= np.linspace(0, 1, g0)
    return a

import hashlib
CB_PY = os.environ.get('CHATTERBOX_PY') or _pick(HOME + '/cb/venv/bin/python', '/home/user/cb/venv/bin/python')
HERE = os.path.dirname(os.path.abspath(__file__))
def cb_prompt(sid):
    """Chatterbox 목소리 견본: Supertonic 3 sid 출력(사람 녹음 아님). 없으면 만듦."""
    d = os.path.expanduser('~/st/prompt'); os.makedirs(d, exist_ok=True); f = f'{d}/sid{sid}.wav'
    if not os.path.exists(f):
        a = tts('오늘은 날씨가 참 좋네요. 천천히 산책을 하면서 이야기를 나눠 볼까요.', sid, 32, 0.92, f + '.raw.wav')
        w.write(f, SR, (a / np.abs(a).max() * 0.7 * 32767).astype(np.int16))
    return f
CB_SEEDS = (1234, 7, 42)   # 줄마다 3번 만들어 받아쓰기가 가장 정확한 것을 고름
CB_EXTRA = (99, 2024, 31)   # 3개 모두 박자(초당 4.8~6.2음절) 밖이면 3번 더
RATE_OK = (4.8, 6.2); GAP_OK = (0.3, 0.6); ACT_GAP_OK = (0.7, 0.9)
def cb_key(text, sid, sc, seed=None):
    return hashlib.md5(json.dumps(['cb', text, sid, sc.get('cbExaggeration', 0.35), sc.get('cbCfg', 0.3), sc.get('cbTemp', 0.8), seed if seed is not None else sc.get('cbSeed', 1234)], ensure_ascii=False).encode()).hexdigest()[:16]
_W = None
def _whisper():
    global _W
    if _W is None:
        from faster_whisper import WhisperModel
        _W = WhisperModel('large-v3', device='cpu', compute_type='int8', cpu_threads=4)
    return _W
def cb_pick(text, sid, sc):
    """줄마다 3번 만든 것 가운데: ① Whisper 2가지 받아쓰기 모두 95% 이상 ② 박자(초당 4.8~6.2음절) 안 ③ 5.5음절에 가장 가까운 것.
    ①②를 함께 만족하는 것이 없으면 3번 더 만들어 봄. 소리를 늘려 맞추지 않음(원래 속도). 고른 결과는 캐시에 적어 둠."""
    import difflib
    cdir = os.path.expanduser('~/st/cache'); pf = f'{cdir}/cb-pick-{cb_key(text, sid, sc, "pick")}.json'
    if os.path.exists(pf): return json.load(open(pf))['seed']
    ref = re.sub(r'[^가-힣0-9]', '', text); rows = []
    def score(sd):
        f = f'{cdir}/cb-{cb_key(text, sid, sc, sd)}.wav'; accs = []
        for kw in (dict(beam_size=5), dict(beam_size=1, condition_on_previous_text=False)):   # G-07 과 같은 2가지로 받아써서 낮은 쪽
            segs, _ = _whisper().transcribe(f, language='ko', **kw); hyp = re.sub(r'[^가-힣0-9]', '', norm(''.join(x.text for x in segs)))
            sm = difflib.SequenceMatcher(None, ref, hyp); accs.append(sum(b.size for b in sm.get_matching_blocks()) / max(len(ref), len(hyp), 1))
        rate = len(ref) / max(len(cb_line(text, sid, sc, sd, raw=True)) / SR, 1e-3)
        print(f'   견본 seed {sd}: 일치 {min(accs) * 100:.0f}% · 초당 {rate:.1f}음절')
        return dict(seed=sd, acc=min(accs), rate=rate, ok=min(accs) >= 0.95 and RATE_OK[0] <= rate <= RATE_OK[1])
    try:
        rows = [score(sd) for sd in CB_SEEDS]
        if not any(r['ok'] for r in rows):
            print('   박자·정확도를 함께 맞춘 것이 없어 3번 더 만듦'); cb_prefetch([(text, sid)], sc, CB_EXTRA); rows += [score(sd) for sd in CB_EXTRA]
    except Exception as e:
        print('받아쓰기로 고르기 못 함:', e); return CB_SEEDS[0]
    best = max(rows, key=lambda r: (r['ok'], r['acc'] >= 0.95, -abs(r['rate'] - 5.5), r['acc']))
    if not best['ok']: print(f"   ⚠ 박자 밖으로 고름(초당 {best['rate']:.1f}음절·일치 {best['acc'] * 100:.0f}%) — 대사를 고치세요")
    json.dump({'seed': best['seed'], 'acc': best['acc'], 'rate': round(best['rate'], 2)}, open(pf, 'w')); return best['seed']
def cb_prefetch(items, sc, seeds=CB_SEEDS):
    """items: [(text, sid)] — 캐시에 없는 줄만 한 번에 만듦(모델을 한 번만 띄움)"""
    cdir = os.path.expanduser('~/st/cache'); os.makedirs(cdir, exist_ok=True); jobs = []
    for text, sid in items:
        for sd in seeds:
            f = f'{cdir}/cb-{cb_key(text, sid, sc, sd)}.wav'
            if not os.path.exists(f) and not any(j['out'] == f for j in jobs):
                jobs.append(dict(prompt=cb_prompt(sid), text=text, out=f, exaggeration=sc.get('cbExaggeration', 0.35), cfg_weight=sc.get('cbCfg', 0.3), temperature=sc.get('cbTemp', 0.8), seed=sd))
    if jobs:
        jf = tempfile.mktemp(suffix='.json'); json.dump(jobs, open(jf, 'w', encoding='utf-8'), ensure_ascii=False)
        subprocess.run([CB_PY, os.path.join(HERE, 'tts-chatterbox-gen.py'), jf], check=True)
def cb_line(text, sid, sc, seed=None, raw=False):
    from scipy.signal import resample_poly
    if seed is None: seed = cb_pick(text, sid, sc)
    sr, a = w.read(os.path.expanduser(f'~/st/cache/cb-{cb_key(text, sid, sc, seed)}.wav')); a = a.astype(np.float32) / 32768
    a = resample_poly(a, SR // 24000, 1).astype(np.float32) if sr == 24000 else a
    # 말소리 구간: 0.4초 넘게 조용하면 그 뒤(끝에 남는 숨·잡음)는 버림
    e = np.convolve(np.abs(a), np.ones(480) / 480, 'same'); on = e > 0.03 * (np.abs(a).max() + 1e-9); idx = np.where(on)[0]
    if len(idx):
        st0, end = idx[0], idx[0]
        for k in idx:
            if k - end > int(0.4 * SR): break
            end = k
        a = a[max(0, st0 - int(0.03 * SR)): end + int(0.12 * SR)]
    mx = float(sc.get('cbMaxRate', RATE_OK[1])); n = len(re.findall(r'[가-힣]', text)); rate = n / max(len(a) / SR, 1e-3)
    if not raw and sc.get('cbStretch') and rate > mx:   # (예전 방식) cbStretch:true 일 때만 음높이 그대로 살짝 늘림. v4 기본은 늘리지 않음
        tf = tempfile.mktemp(suffix='.wav'); w.write(tf, SR, (a * 32767).astype(np.int16)); r = max(mx / rate, 0.88)
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', tf, '-af', f'rubberband=tempo={r:.3f}:pitch=1:formant=preserved:transients=smooth', tf + '.o.wav'], check=True)
        a = w.read(tf + '.o.wav')[1].astype(np.float32) / 32768
    f = int(float(sc.get('fadeOut', 0.1)) * SR); a[-f:] *= np.linspace(1, 0, f) ** 1.5; g0 = int(0.02 * SR); a[:g0] *= np.linspace(0, 1, g0)
    return a
def prep_text(text, sc):
    return re.sub(r'[?？]', '.', text) if sc.get('smooth') and sc.get('flatEnd', True) else text
def say_line(text, sid, steps, speed, tmp, sc):
    if sc.get('engine', '').lower().startswith('chatterbox'):
        t2 = prep_text(text, sc); cb_prefetch([(t2, sid)], sc); return cb_line(t2, sid, sc)
    return st_line(text, sid, steps, speed, tmp, sc)
def st_line(text, sid, steps, speed, tmp, sc):
    """한 줄 만들기. sc["smooth"] 이면: 문장 끝 '?'→'.'(끝 억양이 올라가지 않게), 쉼표 자리에서 끊어 따로 만들고 commaPause 초 쉼으로 잇기,
    앞 20ms 페이드인·끝 100ms 페이드아웃. 같은 글·목소리·단계·속도면 캐시(~/st/cache)를 다시 씀(길이 계획과 섞기가 같은 소리)."""
    smooth = bool(sc.get('smooth'))
    if smooth and sc.get('flatEnd', True): text = re.sub(r'[?？]', '.', text)
    fin, fout = (0.02, float(sc.get('fadeOut', 0.1))) if smooth else (0.01, 0.06)
    cdir = os.path.expanduser('~/st/cache'); os.makedirs(cdir, exist_ok=True)
    key = hashlib.md5(json.dumps([text, sid, steps, round(speed, 3), smooth, fin, fout, sc.get('commaPause', 0.22), sc.get('split', True)], ensure_ascii=False).encode()).hexdigest()[:16]
    cf = f'{cdir}/{key}.npy'
    if os.path.exists(cf): return np.load(cf)
    parts = [x.strip() for x in re.split(r'(?<=,)\s*', text) if x.strip()] if smooth and sc.get('split', True) else [text]   # split=false: 한 문장을 통째로(억양이 이어짐)
    out = []
    for j, ptxt in enumerate(parts):
        a = tts(ptxt, sid, steps, speed, f'{tmp}/p{j}.wav', fin, fout if j == len(parts) - 1 else 0.05)
        out.append(a)
        if j < len(parts) - 1: out.append(np.zeros(int(float(sc.get('commaPause', 0.22)) * SR), np.float32))
    a = np.concatenate(out); np.save(cf, a); return a
def syl_rate(text, a):
    """초당 음절(문장 안 쉼 포함한 말 속도): 한글 글자 수 / 문장 길이"""
    return len(re.findall(r'[가-힣]', text)) / max(len(a) / SR, 1e-3)

def plan(st_path, spec_path):
    """--plan: 목소리 길이를 먼저 재서 장면 길이(음악 박 단위)와 대사 칸을 정함.
    문장 사이 쉼 gap(기본 0.5초), 막이 바뀌면 actGap(0.8초). 대사는 장면 시작 0.33초 전~0.35초 뒤 안에서 시작(장면과 함께 들림)."""
    sc = json.load(open(st_path, encoding='utf-8')); sp = json.load(open(spec_path, encoding='utf-8'))
    voices = sc.get('voices', {"여": 1, "남": 6}); steps = int(sc.get('steps', 16)); speed = float(sc.get('stSpeed', 1.0))
    b = 60 / float(sp.get('music', {}).get('bpm', 88)); scenes = sp['scenes']; tmp = tempfile.mkdtemp()
    gap, act_gap = float(sc.get('gap', 0.5)), float(sc.get('actGap', 0.8))
    if sc.get('engine', '').lower().startswith('chatterbox'): cb_prefetch([(prep_text(norm(l.get('say') or l['text']), sc), voices[l['who']]) for l in sc['lines']], sc)
    L = []
    for i, l in enumerate(sc['lines']):
        txt = norm(l.get('say') or l['text']); a = say_line(txt, voices[l['who']], steps, float(l.get('speed', speed)), tmp, sc)
        L.append((l, len(a) / SR, syl_rate(txt, a)))
    t, prev_end = 0.0, None
    for i, (l, d, rate) in enumerate(L):
        k = l.get('scene', i + 1) - 1; S = t
        start = 0.3 if i == 0 else prev_end + (act_gap if scenes[k].get('act') != scenes[k - 1].get('act') else gap)
        end = start + d
        if i + 1 < len(L):
            k2 = L[i + 1][0].get('scene', i + 2) - 1
            g2 = act_gap if scenes[k2].get('act') != scenes[k].get('act') else gap
            need = end + g2 - 0.35 - S          # 다음 대사가 다음 장면 시작 0.35초 안에 들어오게
        else:
            need = end + 0.9 - S                # 마지막 대사 뒤 0.9초 여운
        n = max(3, int(np.ceil(need / b - 1e-6)))
        if n * b > 4.1: print(f'⚠ {i + 1}줄: 장면이 {n * b:.2f}초 — 컷 2~4초 기준을 넘음, 대사를 줄이세요')
        scenes[k]['duration'] = round(n * b, 3); t = S + n * b
        l['start'], l['end'] = round(start, 2), round(end + 0.05, 2); l['act'] = scenes[k].get('act'); prev_end = end
        print(f"{i + 1:02d} {l['who']} 장면 {S:5.2f}~{t:5.2f} · 대사 {start:5.2f}~{end:5.2f} ({d:.2f}초, 초당 {rate:.1f}음절)  {l.get('say')}")
    print(f'총 {t:.2f}초(끝 화면 제외)')
    json.dump(sc, open(st_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    json.dump(sp, open(spec_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)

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
    if len(A) >= 3 and A[0] == '--plan': return plan(A[1], A[2])
    if len(A) < 2 or '-o' not in A: print(__doc__); sys.exit(2)
    sc = json.load(open(A[0], encoding='utf-8')); video = A[1]; out = A[A.index('-o') + 1]
    sample = A[A.index('--sample') + 1] if '--sample' in A else None
    voices = sc.get('voices', {"여": 1, "남": 6}); steps = int(sc.get('steps', 16))
    dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], capture_output=True, text=True).stdout)
    track = np.zeros(int(dur * SR) + SR, np.float32); wins = []; tmp = tempfile.mkdtemp(); bad = []
    is_cb = sc.get('engine', '').lower().startswith('chatterbox')
    if is_cb: cb_prefetch([(prep_text(norm(l.get('say') or l['text']), sc), voices[l['who']]) for l in sc['lines']], sc)
    for i, l in enumerate(sc['lines']):
        text = norm(l.get('say') or l['text']); room = float(l['end']) - float(l['start']); sp = float(l.get('speed', sc.get('stSpeed', 1.0)))   # 줄마다 'speed' 로 따로 조절 가능   # 'speed' 는 MeloTTS 용이라 따로 둠
        a = say_line(text, voices[l['who']], steps, sp, tmp, sc)
        if len(a) / SR > room and not is_cb:
            sp = min(1.2, sp * (len(a) / SR) / (room * 0.97)); a = say_line(text, voices[l['who']], steps, sp, tmp, sc)
        d = len(a) / SR
        if d > room + 0.05: bad.append(f"{i + 1}줄 {d:.2f}초 > 칸 {room:.2f}초 — 대사를 줄이세요: {text}")
        s0 = int(float(l['start']) * SR); track[s0:s0 + len(a)] += a[:len(track) - s0]
        wins.append((float(l['start']), float(l['start']) + d))
        if sample and i < 2: os.makedirs(sample, exist_ok=True); w.write(f"{sample}/{os.path.basename(out)[:-4]}-{l['who']}{i + 1}.wav", SR, (a * 32767).astype(np.int16))
        print(f"{i + 1:02d} {l['who']}({'Chatterbox·견본 ' if is_cb else ''}sid {voices[l['who']]}) {d:.2f}초 / 칸 {room:.2f}초{' · 빠르게 %.2f' % sp if sp > 1.001 else ''}  {text}")
    gaps = [wins[i + 1][0] - wins[i][1] for i in range(len(wins) - 1)]
    if gaps and min(gaps) < float(sc.get('minGap', 0.25)) - 0.02: bad.append(f"문장 사이 쉼이 {min(gaps):.2f}초 — {sc.get('minGap', 0.25)}초 이상 필요(숨소리 없이 붙음)")
    if gaps: print('문장 사이 쉼:', ' '.join(f'{g:.2f}' for g in gaps))
    # 박자 점검(12/8 대표님 "박자"): 문장마다 초당 음절 4.8~6.2, 문장 사이 쉼 0.3~0.6초(막이 바뀌면 0.7~0.9초)
    rows, issues = [], []
    for i, (l, (s0_, e0_)) in enumerate(zip(sc['lines'], wins)):
        n = len(re.findall(r'[가-힣]', norm(l.get('say') or l['text']))); r = n / max(e0_ - s0_, 1e-3)
        row = {'줄': i + 1, '초당음절': round(r, 2), '길이': round(e0_ - s0_, 2)}
        if not RATE_OK[0] <= r <= RATE_OK[1]: issues.append(f'{i + 1}줄 초당 {r:.1f}음절')
        if i + 1 < len(wins):
            g = wins[i + 1][0] - e0_; act = l.get('act') is not None and sc['lines'][i + 1].get('act') not in (None, l.get('act'))
            lo, hi = ACT_GAP_OK if act else GAP_OK; row['다음쉼'] = round(g, 2); row['막바뀜'] = act
            if not lo - 0.02 <= g <= hi + 0.02: issues.append(f'{i + 1}→{i + 2}줄 쉼 {g:.2f}초')
        rows.append(row)
    print('박자 점검:', ' / '.join(f"{r['줄']}줄 {r['초당음절']}" + (f" (쉼 {r['다음쉼']})" if '다음쉼' in r else '') for r in rows), '→', '통과' if not issues else '⚠ ' + ', '.join(issues))
    json.dump({'통과': not issues, '문제': issues, '줄': rows, '기준': {'초당음절': RATE_OK, '쉼': GAP_OK, '막바뀜쉼': ACT_GAP_OK}}, open(out + '.rhythm.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if bad: print('❌ 대사 문제:\n - ' + '\n - '.join(bad)); sys.exit(3)
    vw = f'{tmp}/voice.wav'; w.write(vw, SR, (np.clip(track, -1, 1) * 32767).astype(np.int16))
    if sc.get('smooth'):   # 부드러운 디에서 · 6~8kHz -2dB · 아주 약한 방 울림(젖은 소리 5% 이하)
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', vw, '-af', 'deesser=i=0.35:m=0.5:f=0.5,equalizer=f=7000:t=q:w=0.9:g=-2,aecho=1.0:1.0:23|41:0.035|0.02', f'{tmp}/voice2.wav'], check=True)
        vw = f'{tmp}/voice2.wav'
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
