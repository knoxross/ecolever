"""영상뚝딱 음악 칸 — 받아쓰기 검사(이 PC에서만, 소리는 밖으로 나가지 않음).
   사용: python tools/cm/listen.py a.wav b.wav …  → 마지막 줄에 ["받아쓴 글", …] (JSON)
   모델: faster-whisper medium (Systran 공식, HF_HOME 캐시)"""
import sys, json
from faster_whisper import WhisperModel
m = WhisperModel('medium', device='cpu', compute_type='int8')
out = []
for f in sys.argv[1:]:
    segs, _ = m.transcribe(f, language='ko', beam_size=5, vad_filter=False)
    out.append(''.join(s.text for s in segs).strip())
print(json.dumps(out, ensure_ascii=False))
