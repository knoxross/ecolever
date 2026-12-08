#!/usr/bin/env bash
# 영상뚝딱 — 목소리 있는 홍보물 한 번에: 렌더 → 박자 맞춘 대사 칸 → AI 목소리(MeloTTS) → 합치기 → 음량 -15
#   사용: sh tools/voiced-promo.sh promo/jobs/<폴더>   (폴더에 spec.json + voice.json, voice.json 의 lines[i] 는 scenes[i] 를 읽음)
#   준비: tools/tts-melo.py 머리말(venv·NLTK_DATA). 환경변수 TTS_PY(기본 ~/tts-venv/bin/python), NLTK_DATA(기본 ~/nltk_data)
#   결과: deliver/promo/<폴더>/<폴더>-voice.mp4 (+ caption.md 'AI 사용: 목소리')
set -e
cd "$(dirname "$0")/.."
J="$1"; [ -f "$J/spec.json" ] && [ -f "$J/voice.json" ] || { echo "사용법: sh tools/voiced-promo.sh promo/jobs/<폴더> (spec.json·voice.json 필요)"; exit 2; }
N=$(basename "$J"); D="../deliver/promo/$N"; pick(){ for p in "$@"; do [ -e "$p" ] && { echo "$p"; return; }; done; echo "$1"; }
TTS_PY="${TTS_PY:-$(pick "$HOME/tts-venv/bin/python" /home/user/tts-venv/bin/python)}"; export NLTK_DATA="${NLTK_DATA:-$(pick "$HOME/nltk_data" /home/user/nltk_data)}"
[ -x "$TTS_PY" ] || { echo "❌ MeloTTS 파이썬이 없습니다: $TTS_PY (tools/tts-melo.py 머리말의 준비를 먼저)"; exit 3; }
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
v.setdefault('maxSec',min(30,round(t+0.5)))
json.dump(v,open(j+'/voice.json','w'),ensure_ascii=False,indent=1)
EOF
# 3) AI 목소리 → 4) 합치기 → 5) 음량 -15 LUFS
"$TTS_PY" tools/tts-melo.py "$J/voice.json" -o "$J/voices" 2>/dev/null | grep "초 /"
ls "$J/voices"/*.wav >/dev/null 2>&1 || { echo "❌ 목소리를 만들지 못했습니다"; exit 3; }
node tools/voice-mix.js "$J/voice.json" "$D/$N-shorts.mp4" -o "$D/$N-mix.mp4" --voices "$J/voices" | tail -1
M=$(ffmpeg -hide_banner -nostats -i "$D/$N-mix.mp4" -af loudnorm=I=-15:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | python3 -c "
import sys,re,json; t=sys.stdin.read(); d=json.loads(re.search(r'\{[^{}]*\"input_i\"[^{}]*\}',t).group(0))
print(f\"measured_I={d['input_i']}:measured_TP={d['input_tp']}:measured_LRA={d['input_lra']}:measured_thresh={d['input_thresh']}:offset={d['target_offset']}\")")
ffmpeg -loglevel error -y -i "$D/$N-mix.mp4" -c:v copy -af "loudnorm=I=-15:TP=-1.5:LRA=11:$M:linear=true" -ar 48000 -c:a aac -b:a 160k -movflags +faststart "$D/$N-voice.mp4"
rm -f "$D/$N-mix.mp4"
ffmpeg -loglevel error -y -i "$D/$N-voice.mp4" -vf "fps=1,scale=200:-1,tile=8x3" -frames:v 1 "$D/sheet-voice.jpg"
echo "✅ $D/$N-voice.mp4 · $(ffmpeg -nostats -i "$D/$N-voice.mp4" -af ebur128 -f null - 2>&1 | grep -E '^\s+I:' | tr -s ' ')"
