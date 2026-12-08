#!/usr/bin/env python3
"""영상뚝딱 — AI 목소리(MeloTTS 한국어, MIT 라이선스) 만들기 → voice-mix.js 의 --voices 폴더용 wav

  사용: NLTK_DATA=~/nltk_data <venv>/bin/python tools/tts-melo.py 대사.json -o 목소리폴더 [--measure]
    대사.json 은 voice-mix.js 와 같은 꼴: {"lines":[{"who":"여|남","text":"…","say":"읽을 글(없으면 text)","start":0.3,"end":2.0,"file":"01"}]}
    - 여: MeloTTS KR 기본 목소리 / 남: 같은 목소리를 rubberband 로 음높이를 낮춤(포먼트 보존)
    - 칸(end-start)보다 길면 1.25배까지 빠르게, 그래도 길면 보고만 함(대본을 줄이세요)
    - --measure: 파일은 만들되 줄마다 길이만 출력(대본 시간 잡기용)
  준비(한 번): uv venv -p python3.11 ~/tts-venv && uv pip install torch --index-url https://download.pytorch.org/whl/cpu
              && uv pip install git+https://github.com/myshell-ai/MeloTTS.git python-mecab-ko && python -m unidic download
              nltk 데이터(averaged_perceptron_tagger_eng·cmudict)는 NLTK_DATA 폴더에 직접 풀어 둠
  AI 목소리이므로 caption 'AI 사용: 목소리'(C-35) — 대사.json 의 "ai": true 를 그대로 두세요.
"""
import json, os, subprocess, sys, tempfile

def dur(f):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], capture_output=True, text=True)
    return float(r.stdout.strip() or 0)

def main():
    a = sys.argv[1:]
    if not a or '-o' not in a:
        print(__doc__); sys.exit(2)
    sc = json.load(open(a[0], encoding='utf-8'))
    out = a[a.index('-o') + 1]; os.makedirs(out, exist_ok=True)
    measure = '--measure' in a
    from melo.api import TTS
    m = TTS(language='KR', device='cpu')
    spk = list(m.hps.data.spk2id.values())[0]
    tmp = tempfile.mkdtemp()
    for i, l in enumerate(sc.get('lines', [])):
        name = str(l.get('file') or f'{i + 1:02d}').replace('.wav', '').replace('.mp3', '')
        raw = os.path.join(tmp, f'{name}-raw.wav')
        m.tts_to_file(l.get('say') or l['text'], spk, raw, speed=float(sc.get('speed', 1.05)), quiet=True)
        af = ['aresample=48000']
        if l.get('who') == '남':
            af.insert(0, 'rubberband=pitch=0.80:formant=preserved')
        d0 = dur(raw)
        room = float(l.get('end', 0)) - float(l.get('start', 0))
        tempo = 1.0
        if room > 0 and d0 > room * 0.98:
            tempo = min(1.25, d0 / (room * 0.98))
            af.append(f'atempo={tempo:.3f}')
        dst = os.path.join(out, f'{name}.wav')
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', raw, '-af', ','.join(af), '-ac', '1', dst], check=True)
        d = dur(dst)
        flag = ' ← 칸보다 김(대본을 줄이세요)' if room > 0 and d > room else ''
        print(f"{name} {l.get('who')} {d:.2f}초 / 칸 {room:.2f}초{' · 빠르게 %.2f배' % tempo if tempo > 1 else ''}{flag}  {l['text'][:30]}")
    if measure:
        print('(측정만 — 시간표를 고친 뒤 다시 만드세요)')

if __name__ == '__main__':
    main()
