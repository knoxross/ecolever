"""영상뚝딱 음악 칸 — Supertonic 3 preset voice style(F1~F5, M1~M5)로 한 줄을 wav 로.
  사용: python st3.py 목소리(F1|M1…) "대사" 결과.wav [빠르기] [쉼초]
  쉼초 > 0 이면 쉼표·마침표·물음표·느낌표 뒤에서 나눠 따로 읽고 그 길이의 무음으로 이음(C-41 여 조정판 0.35초).
  모델·예제 코드(helper.py, MIT)는 SUPERTONIC_DIR(기본 C:/Tools/supertonic3). 모델 사용권 OpenRAIL-M: 결과물을 쓸 때 'AI 목소리' 표시.
"""
import os, re, sys
import numpy as np
import soundfile as sf

D = os.environ.get('SUPERTONIC_DIR') or 'C:/Tools/supertonic3'
sys.path.insert(0, D)
from helper import load_text_to_speech, load_voice_style  # noqa: E402

voice, text, out = sys.argv[1], sys.argv[2], sys.argv[3]
speed = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
pause = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
tts = load_text_to_speech(os.path.join(D, 'onnx'), False)
style = load_voice_style([os.path.join(D, 'voice_styles', voice + '.json')])


def say(t):
    wav, dur = tts(t, 'ko', style, 16, speed)
    return wav[0, : int(tts.sample_rate * float(dur[0]))].astype(np.float32)


parts = [p.strip() for p in re.split(r'(?<=[,.?!，。])\s*', text) if re.search(r'[가-힣A-Za-z0-9]', p)] if pause > 0 else [text]
gap = np.zeros(int(tts.sample_rate * pause), dtype=np.float32)
w = []
for i, p in enumerate(parts):
    w.append(say(p))
    if i < len(parts) - 1:
        w.append(gap)
w = np.concatenate(w)
sf.write(out, w, tts.sample_rate)
print('done', voice, len(parts), round(len(w) / tts.sample_rate, 2))
