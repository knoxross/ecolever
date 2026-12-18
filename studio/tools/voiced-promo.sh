#!/usr/bin/env bash
# 영상뚝딱 — 목소리 있는 홍보물 한 번에 (작업서 v4 · 2026-12-08 대표님 결정: Chatterbox 기본)
#   순서: 대사 칸 계획(목소리 길이를 먼저 재서 장면 길이를 음악 박에 맞춤) → 렌더 → 목소리 섞기 → -14 LUFS · 박자 점검
#   사용: bash tools/voiced-promo.sh promo/jobs/<폴더>   (폴더에 spec.json + voice.json, voice.json 의 lines[i] 는 scenes[i] 를 읽음)
#     voice.json: {"lines":[{"who":"여|남","say":"읽을 글(숫자·영어는 우리말)","scene":1}], "voices":{"여":1,"남":6}}
#   엔진: 기본 TTS_ENGINE=chatterbox (v4: 문장 통째로·원래 속도·줄마다 3번 만들어 고름)
#         TTS_ENGINE=supertonic (v3) · TTS_ENGINE=melo (예전)
#   준비: bash tools/setup-voice.sh (한 번, 새 컨테이너마다)
#   결과: deliver/promo/<폴더>/<폴더>-voice.mp4 · <폴더>-voice.mp4.rhythm.json(박자 점검) · caption.md
#   2.4.0: 화면 'AI 목소리 · 실제 사람 아님' 표시 자동(12/18 C-38) · voice.json "talk": true 면 기사체 → 말투 · 낱말 자막이 목소리를 따라감 · 끝에 자동 귀 검사
#          A/B 두 판: spec.json 에 "ab": ["첫 문장 A?","첫 문장 B?"] 를 적고 bash tools/voiced-promo.sh promo/jobs/<폴더> --ab
set -e
cd "$(dirname "$0")/.."
J="$1"; [ -f "$J/spec.json" ] && [ -f "$J/voice.json" ] || { echo "사용법: bash tools/voiced-promo.sh promo/jobs/<폴더> [--ab] (spec.json·voice.json 필요)"; exit 2; }
if [ "$2" = "--ab" ]; then
  for V in $(node tools/voice-prep.js --ab "$J"); do echo "── A/B: $V"; bash "$0" "$V"; done
  exit 0
fi
N=$(basename "$J"); D="../deliver/promo/$N"; pick(){ for p in "$@"; do [ -e "$p" ] && { echo "$p"; return; }; done; echo "$1"; }
TTS_PY="${TTS_PY:-$(pick "$HOME/tts-venv/bin/python" /home/user/tts-venv/bin/python)}"; export NLTK_DATA="${NLTK_DATA:-$(pick "$HOME/nltk_data" /home/user/nltk_data)}"
[ -x "$TTS_PY" ] || { echo "❌ 목소리 파이썬이 없습니다: $TTS_PY — 먼저 bash tools/setup-voice.sh"; exit 3; }
ENGINE="${TTS_ENGINE:-chatterbox}"

# 1) 대사 글(text) = 장면 자막(검사 맞춤)
python3 - "$J" <<'EOF'
import json,sys
j=sys.argv[1]; s=json.load(open(j+'/spec.json')); v=json.load(open(j+'/voice.json'))
for i,l in enumerate(v['lines']):
    l['text']=s['scenes'][l.get('scene',i+1)-1]['text'].replace('\n',' ')
json.dump(v,open(j+'/voice.json','w'),ensure_ascii=False,indent=1)
EOF
node tools/voice-prep.js --before "$J"

if [ "$ENGINE" = melo ]; then
  # ---- 예전 방식(MeloTTS): 렌더 → 박 단위 칸 → 목소리 → 섞기 → -15 LUFS ----
  node tools/ttuk-promo.js "$J" --only shorts | tail -1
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
  "$TTS_PY" tools/tts-melo.py "$J/voice.json" -o "$J/voices" 2>/dev/null | grep "초 /"
  ls "$J/voices"/*.wav >/dev/null 2>&1 || { echo "❌ 목소리를 만들지 못했습니다"; exit 3; }
  node tools/voice-mix.js "$J/voice.json" "$D/$N-shorts.mp4" -o "$D/$N-mix.mp4" --voices "$J/voices" | tail -1
  M=$(ffmpeg -hide_banner -nostats -i "$D/$N-mix.mp4" -af loudnorm=I=-15:TP=-1.5:LRA=11:print_format=json -f null - 2>&1 | python3 -c "
import sys,re,json; t=sys.stdin.read(); d=json.loads(re.search(r'\{[^{}]*\"input_i\"[^{}]*\}',t).group(0))
print(f\"measured_I={d['input_i']}:measured_TP={d['input_tp']}:measured_LRA={d['input_lra']}:measured_thresh={d['input_thresh']}:offset={d['target_offset']}\")")
  ffmpeg -loglevel error -y -i "$D/$N-mix.mp4" -c:v copy -af "loudnorm=I=-15:TP=-1.5:LRA=11:$M:linear=true" -ar 48000 -c:a aac -b:a 160k -movflags +faststart "$D/$N-voice.mp4"
  rm -f "$D/$N-mix.mp4"
else
  # ---- v4(chatterbox)·v3(supertonic): st.json 만들기 → 계획 → 렌더 → 섞기 ----
  python3 - "$J" "$ENGINE" <<'EOF'
import json,sys,os
j,eng=sys.argv[1],sys.argv[2]; v=json.load(open(j+'/voice.json')); p=j+'/st.json'
st=json.load(open(p)) if os.path.exists(p) else {}
st.update({"voices":v.get('voices',st.get('voices',{"여":1,"남":6})),"smooth":True,"gap":0.5,"actGap":0.8,"minGap":0.4})
if eng=='chatterbox': st.update({"engine":"Chatterbox","cbExaggeration":0.35,"cbCfg":0.3}); st.pop('steps',None); st.pop('stSpeed',None)
else: st.update({"engine":"Supertonic 3","steps":32,"stSpeed":0.88})
st['lines']=[{"who":l['who'],"say":l.get('say') or l['text'],"text":l['text'],"scene":l.get('scene',i+1)} for i,l in enumerate(v['lines'])]
json.dump(st,open(p,'w'),ensure_ascii=False,indent=1)
EOF
  "$TTS_PY" tools/tts-supertonic.py --plan "$J/st.json" "$J/spec.json" | grep -E "^[0-9]|⚠|총"
  node tools/voice-prep.js --after-plan "$J"
  node tools/ttuk-promo.js "$J" --only shorts | tail -1
  rm -f "$D/$N-voice.mp4"; "$TTS_PY" tools/tts-supertonic.py "$J/st.json" "$D/$N-shorts.mp4" -o "$D/$N-voice.mp4" | grep -E "초 /|박자 점검|✅|❌"
  [ -f "$D/$N-voice.mp4" ] || { echo "❌ 목소리를 만들지 못했습니다"; exit 3; }
fi
ffmpeg -loglevel error -y -i "$D/$N-voice.mp4" -vf "fps=1,scale=200:-1,tile=8x3" -frames:v 1 "$D/sheet-voice.jpg"
echo "✅ $D/$N-voice.mp4 · $(ffmpeg -nostats -i "$D/$N-voice.mp4" -af ebur128 -f null - 2>&1 | grep -E '^\s+I:' | tr -s ' ')"
node tools/ear-check.js "$D/$N-voice.mp4" --text "$(node tools/voice-prep.js --text "$J")" --json "$D/$N-voice.mp4.ear.json" || echo "⚠ 귀 검사 실패 — 위 '실패' 줄을 고친 뒤 올립니다"
echo "   다음: G-07 받아쓰기 2회(정확도 95 이상·사실 단어 놓침 0)와 출처 대조를 마친 뒤 올립니다 — promo/작업서-v4.md"
