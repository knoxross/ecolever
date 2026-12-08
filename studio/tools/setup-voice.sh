#!/usr/bin/env bash
# 영상뚝딱 — 목소리 도구 준비(작업서 v4). 새 컨테이너마다 한 번. 이미 있으면 건너뜀.
#   bash tools/setup-voice.sh            # Chatterbox(v4 기본) + Supertonic 3(목소리 견본·v3) + Whisper 받아쓰기(G-07)
#   설치 위치: ~/tts-venv(받아쓰기·섞기) · ~/st(Supertonic 3) · ~/cb/venv(Chatterbox)
#   모델 무게: Chatterbox 약 3GB · Whisper large-v3 약 3GB(처음 쓸 때 받음) · Supertonic 약 0.4GB
#   라이선스: Chatterbox MIT · Supertonic 3 MIT 코드/OpenRAIL-M 모델 · faster-whisper MIT — 모두 상업 사용 가능
set -e
command -v uv >/dev/null || { echo "❌ uv 가 필요합니다(pip install uv)"; exit 3; }
command -v ffmpeg >/dev/null || { echo "❌ ffmpeg 가 필요합니다"; exit 3; }
PY=$(command -v python3.11 || command -v python3)

# 1) 받아쓰기·섞기용(가벼움)
if [ ! -x "$HOME/tts-venv/bin/python" ]; then
  uv venv -q -p "$PY" "$HOME/tts-venv"
fi
uv pip install -q --python "$HOME/tts-venv/bin/python" numpy scipy faster-whisper
echo "✅ ~/tts-venv (받아쓰기·섞기)"

# 2) Supertonic 3 (sherpa-onnx v2.0.1) — Chatterbox 목소리 견본(sid1·sid6)과 v3 엔진
mkdir -p "$HOME/st"; cd "$HOME/st"
B=sherpa-onnx-v2.0.1-linux-x64-static; M=sherpa-onnx-supertonic-3-tts-int8-2026-05-11
[ -x "$B/bin/sherpa-onnx-offline-tts" ] || { curl -fsSL -o $B.tar.bz2 https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.1/$B.tar.bz2 && tar xjf $B.tar.bz2 && rm -f $B.tar.bz2; }
[ -f "$M/tts.json" ] || { curl -fsSL -o $M.tar.bz2 https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/$M.tar.bz2 && tar xjf $M.tar.bz2 && rm -f $M.tar.bz2; }
echo "✅ ~/st (Supertonic 3)"

# 3) Chatterbox Multilingual (CPU)
if [ ! -x "$HOME/cb/venv/bin/python" ]; then
  uv venv -q -p "$(command -v python3.11 || echo 3.11)" "$HOME/cb/venv"
fi
"$HOME/cb/venv/bin/python" -c "import chatterbox" 2>/dev/null || {
  uv pip install -q --python "$HOME/cb/venv/bin/python" torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cpu
  uv pip install -q --python "$HOME/cb/venv/bin/python" chatterbox-tts==0.1.7 'setuptools<81'
}
echo "✅ ~/cb/venv (Chatterbox) — 모델은 처음 쓸 때 Hugging Face 에서 받음"
echo "준비 끝. 메모리: 렌더와 목소리 만들기를 동시에 여러 개 돌리지 마세요(한 번에 하나)."
