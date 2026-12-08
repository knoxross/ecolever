#!/usr/bin/env bash
# 영상뚝딱 — 목소리 있는 홍보물 한 번에: 렌더 → 박자 맞춘 대사 칸 → AI 목소리(기본 Supertonic 3) → 합치기 → 음량
#   기본 엔진: tools/tts-supertonic.py (여 sid1·남 sid6·16단계, -14 LUFS·-1 dBTP·3초 크기 차 3 LU 이하, 정본 G-07)
#   예전 엔진: TTS_ENGINE=melo (MeloTTS, -15 LUFS)
#   사용: bash tools/voiced-promo.sh promo/jobs/<폴더>   (폴더에 spec.json + voice.json, voice.json 의 lines[i] 는 scenes[i] 를 읽음)
#   준비: Supertonic 은 tools/tts-supertonic.py 머리말(SHERPA_BIN·SUPERTONIC_DIR), melo 는 tools/tts-melo.py 머리말(venv·NLTK_DATA)
#   voice.json 에 "voices":{"여":1,"남":6}, "steps":16 을 넣으면 목소리·단계를 바꿈. 줄마다 "say"(읽을 글, 숫자는 우리말)를 따로 둘 수 있음
#   결과: deliver/promo/<폴더>/<폴더>-voice.mp4 (+ caption.md 'AI 사용: 목소리')
set -e
cd "$(dirname "$0")/.."
J="$1"; [ -f "$J/spec.json" ] && [ -f "$J/voice.json" ] || { echo "사용법: sh tools/voiced-promo.sh promo/jobs/<폴더> (spec.json·voice.json 필요)"; exit 2; }
N=$(basename "$J"); D="../deliver/promo/$N"; pick(){ for p in "$@"; do [ -e "$p" ] && { echo "$p"; return; }; done; echo "$1"; }
TTS_PY="${TTS_PY:-$(pick "$HOME/tts-venv/bin/python" /home/user/tts-venv/bin/python)}"; export NLTK_DATA="${NLTK_DATA:-$(pick "$HOME/nltk_data" /home/user/nltk_data)}"
[ -x "$TTS_PY" ] || TTS_PY=python3   # Supertonic 은 numpy·scipy 만 있으면 됨
ENGINE="${TTS_ENGINE:-supertonic}"
# 1) 대사 글 = 장면 자막(검사 맞춤) 후 렌더
python3 - "$J" <<'EOF'
import json,sys
j=sys.argv[1]; s=json.load(open(j+'/spec.json')); v=json.load(open(j+'/voice.json'))
for i,l in enumerate(v['lines']):
    l['text']=s['scenes'][l.get('scene',i+1)-1]['text'].replace('\n',' ')
json.dump(v,open(j+'/voice.json','w'),ensure_ascii=False,indent=1)
EOF
node tools/ttuk-promo.js "$J" --only shorts | tail -1
# 2) 장면 길이는 음악 박에 맞춰지므로 박 단위로 시작 시각을 계산해 대사 칸을 정함
python3 - "$J" <<'EOF'
import json,sys
j=sys.argv[1]; s=json.load(open(j+'/spec.json')); v=json.load(open(j+'/voice.json'))
b=60/float(s.get('music',{}).get('bpm',88)); st=[]; t=0
for sc in s['scenes']: st.append(t); t+=max(1,round(float(sc.get('duration',2.6))/b))*b
st.append(t)
for i,l in enumerate(v['lines']):
    k=l.get('scene',i+1)-1; l['start']=round(st[k]+(0.3 if k==0 else 0.25),2); l['end']=round(st[k+1]-0.15,2)
v['maxSec']=min(30,round(t+0.5))
json.dump(v,open(j+'/voice.json','w'),ensure_ascii=False,indent=1)
EOF
# 3) AI 목소리 → 4) 합치기 → 5) 음량
if [ "$ENGINE" = supertonic ]; then
  rm -f "$D/$N-voice.mp4"; "$TTS_PY" tools/tts-supertonic.py "$J/voice.json" "$D/$N-shorts.mp4" -o "$D/$N-voice.mp4" | grep -E "초 /|✅|❌"
  [ -f "$D/$N-voice.mp4" ] || { echo "❌ 목소리를 만들지 못했습니다"; exit 3; }
else
"$TTS_PY" tools/tts-melo.py "$J/voice.json" -o "$J/voices" 2>/dev/null | grep "초 /"
ls "$J/voices"/*.wav >/dev/null 2>&1 || { echo "❌ 목소리를 만들지 못했습니다"; exit 3; }
node tools/voice-mix.js "$J/voice.json" "$D/$N-shorts.mp4" -o "$D/$N-mix.mp4" --voices "$J/voices" | tail -1
M=$(ffmpeg -hide_banner -nostats -i "$D/$N-mix.mp4" -af loudnorm=I=-15:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | python3 -c "
import sys,re,json; t=sys.stdin.read(); d=json.loads(re.search(r'\{[^{}]*\"input_i\"[^{}]*\}',t).group(0))
print(f\"measured_I={d['input_i']}:measured_TP={d['input_tp']}:measured_LRA={d['input_lra']}:measured_thresh={d['input_thresh']}:offset={d['target_offset']}\")")
ffmpeg -loglevel error -y -i "$D/$N-mix.mp4" -c:v copy -af "loudnorm=I=-15:TP=-1.5:LRA=11:$M:linear=true" -ar 48000 -c:a aac -b:a 160k -movflags +faststart "$D/$N-voice.mp4"
rm -f "$D/$N-mix.mp4"
fi
ffmpeg -loglevel error -y -i "$D/$N-voice.mp4" -vf "fps=1,scale=200:-1,tile=8x3" -frames:v 1 "$D/sheet-voice.jpg"
echo "✅ $D/$N-voice.mp4 · $(ffmpeg -nostats -i "$D/$N-voice.mp4" -af ebur128 -f null - 2>&1 | grep -E '^\s+I:' | tr -s ' ')"
