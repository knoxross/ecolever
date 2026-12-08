#!/usr/bin/env python
"""영상뚝딱 — Chatterbox Multilingual(MIT, Resemble AI) 한국어 목소리 묶음 만들기. tts-supertonic.py 가 engine "chatterbox" 일 때 부름.
  사용: <chatterbox venv>/bin/python tools/tts-chatterbox-gen.py jobs.json
  jobs.json: [{"prompt":"목소리 견본.wav","text":"…","out":"결과.wav","exaggeration":0.35,"cfg_weight":0.3,"temperature":0.8,"seed":1234}]
  목소리 견본은 Supertonic 3 로 만든 합성 음성만 씀(사람 녹음 쓰지 않음). 결과에는 Resemble 의 들리지 않는 워터마크가 들어감.
  준비(한 번): uv venv -p 3.11 ~/cb/venv && uv pip install torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cpu
              && uv pip install chatterbox-tts==0.1.7 'setuptools<81'
"""
import json, sys, time
from pathlib import Path
import torch
torch.set_num_threads(4)
import numpy as np, soundfile as sf
from chatterbox.mtl_tts import ChatterboxMultilingualTTS

def main():
    jobs = json.load(open(sys.argv[1], encoding='utf-8'))
    t0 = time.time(); model = ChatterboxMultilingualTTS.from_pretrained(device='cpu')
    print(f'모델 {time.time() - t0:.0f}초', flush=True)
    conds = {}
    for j in jobs:
        p = j['prompt']
        if p not in conds: model.prepare_conditionals(p, exaggeration=0.5); conds[p] = model.conds
        model.conds = conds[p]
        torch.manual_seed(int(j.get('seed', 1234)))
        t = time.time()
        wav = model.generate(j['text'], language_id=j.get('lang', 'ko'), exaggeration=float(j.get('exaggeration', 0.35)),
                             cfg_weight=float(j.get('cfg_weight', 0.3)), temperature=float(j.get('temperature', 0.8)))
        a = wav.squeeze(0).numpy().astype(np.float32); pk = np.abs(a).max()
        if pk > 0.95: a *= 0.95 / pk   # 넘침 막기
        out = Path(j['out']); out.parent.mkdir(parents=True, exist_ok=True)
        sf.write(str(out), a, model.sr, subtype='PCM_16')
        print(f'{out.name} {len(a) / model.sr:.2f}초 ({time.time() - t:.0f}초 걸림) {j["text"]}', flush=True)

if __name__ == '__main__':
    main()
