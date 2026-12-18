"""영상뚝딱 음악 칸 — Supertonic 3 preset voice style(F1~F5, M1~M5)로 한 줄을 wav 로.
  사용: python st3.py 목소리(F1|M1…) "대사" 결과.wav [빠르기]
  모델·예제 코드(helper.py, MIT)는 SUPERTONIC_DIR(기본 C:/Tools/supertonic3). 모델 사용권 OpenRAIL-M: 결과물을 쓸 때 'AI 목소리' 표시.
"""
import os, sys
import soundfile as sf

D = os.environ.get('SUPERTONIC_DIR') or 'C:/Tools/supertonic3'
sys.path.insert(0, D)
from helper import load_text_to_speech, load_voice_style  # noqa: E402

voice, text, out = sys.argv[1], sys.argv[2], sys.argv[3]
speed = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
tts = load_text_to_speech(os.path.join(D, 'onnx'), False)
style = load_voice_style([os.path.join(D, 'voice_styles', voice + '.json')])
wav, dur = tts(text, 'ko', style, 16, speed)
w = wav[0, : int(tts.sample_rate * float(dur[0]))]
sf.write(out, w, tts.sample_rate)
print('done', voice, round(len(w) / tts.sample_rate, 2))
