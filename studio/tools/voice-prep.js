#!/usr/bin/env node
/* 영상뚝딱 2.4.0 — 목소리 홍보물 준비 단계 (2026-12-11, 총괄 12/7 지시 ①②③)
 *
 *   node tools/voice-prep.js --before 작업폴더      spec.json 에 aiVoice(화면 'AI 목소리 · 실제 사람 아님' 표시, C-38) 켜기,
 *                                                  voice.json 의 "talk": true 면 읽는 글(say)을 기사체 → 말투로,
 *                                                  첫 대사가 질문인지·hook 이 물음표인지 검사
 *   node tools/voice-prep.js --after-plan 작업폴더  st.json 의 대사 시각으로 장면마다 wordSync(낱말 자막이 목소리를 따라감)
 *   node tools/voice-prep.js --ab 작업폴더          spec.json 의 "ab": ["첫 문장 A?", "첫 문장 B?"] 로 첫 1초 문장만 다른
 *                                                  두 폴더(작업폴더-A, -B)를 만들고 경로를 한 줄씩 출력(링크 utm_content 에 a·b)
 *   node tools/voice-prep.js --text 작업폴더        읽은 글 전체(귀 검사 받아쓰기 대조용)
 */
'use strict';
const fs = require('fs'), path = require('path');
const Talk = require('../www/js/talk.js');
const Precheck = require('../www/js/precheck.js');
const rd = p => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
const wr = (p, o) => fs.writeFileSync(p, JSON.stringify(o, null, 1) + '\n');

function before(spec, voice) {
  const problems = [];
  if (spec.aiVoice !== false) spec.aiVoice = Precheck.aiVoiceLabel(typeof spec.aiVoice === 'string' ? spec.aiVoice : true);   // C-38 문구
  const L = voice.lines || [];
  L.forEach((l, i) => {
    const sc = (spec.scenes || [])[(l.scene || i + 1) - 1];
    if (sc && !l.text) l.text = String(sc.text || '').replace(/\n/g, ' ');
    if (voice.talk) l.say = Talk.toTalk(l.say || l.text);
  });
  if (L[0] && !/[?？]\s*$/.test(L[0].text || '')) problems.push('첫 대사는 질문(물음표)이어야 합니다: ' + L[0].text);
  if (spec.hook && !/[?？]$/.test(spec.hook)) problems.push('hook 은 물음표로 끝나야 합니다: ' + spec.hook);
  return problems;
}
function afterPlan(spec, st) {
  const starts = []; let t = 0;
  for (const s of spec.scenes || []) { starts.push(t); t += +s.duration || 0; }
  let n = 0;
  (st.lines || []).forEach((l, i) => {
    const k = (l.scene || i + 1) - 1, sc = spec.scenes[k]; if (!sc || !(l.end > l.start)) return;
    const from = Math.max(0, +(l.start - starts[k]).toFixed(2)), to = +(l.end - starts[k]).toFixed(2);
    if (to > from) { sc.wordSync = { from, to }; n++; }
  });
  return n;
}
function withUtm(link, v) {
  if (!link) return link;
  const u = link.replace(/([?&])utm_content=[^&#]*&?/, '$1').replace(/[?&]$/, '');
  return u + (u.includes('?') ? '&' : '?') + 'utm_content=' + v;
}
function abSplit(dir) {
  const spec = rd(path.join(dir, 'spec.json'));
  if (!Array.isArray(spec.ab) || spec.ab.length !== 2) throw new Error('spec.json 에 "ab": ["첫 문장 A?", "첫 문장 B?"] 두 개가 필요합니다');
  if (!spec.ab.every(s => /[?？]$/.test(String(s).trim()))) throw new Error('A·B 첫 문장은 둘 다 물음표로 끝나야 합니다');
  const out = [];
  ['A', 'B'].forEach((tag, i) => {
    const d = dir.replace(/[\\/]+$/, '') + '-' + tag; fs.mkdirSync(d, { recursive: true });
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f); if (!fs.statSync(p).isFile() || /^(st|spec|voice)\.json$/.test(f)) continue;
      fs.copyFileSync(p, path.join(d, f));
    }
    const s = JSON.parse(JSON.stringify(spec)); delete s.ab;
    s.scenes[0].text = spec.ab[i]; if (s.hook) s.hook = spec.ab[i];
    s.abVariant = tag;
    if (s.upload && s.upload.link) s.upload.link = withUtm(s.upload.link, tag.toLowerCase());
    wr(path.join(d, 'spec.json'), s);
    const vp = path.join(dir, 'voice.json');
    if (fs.existsSync(vp)) {
      const v = rd(vp), l0 = (v.lines || []).find(l => (l.scene || 1) === 1);
      if (l0) { l0.text = spec.ab[i]; l0.say = spec.ab[i]; }
      wr(path.join(d, 'voice.json'), v);
    }
    out.push(d);
  });
  return out;
}
module.exports = { before, afterPlan, abSplit, withUtm };

if (require.main === module) {
  const [cmd, dir] = process.argv.slice(2);
  if (!cmd || !dir) { console.error('사용법: node tools/voice-prep.js --before|--after-plan|--ab|--text 작업폴더'); process.exit(2); }
  const sp = path.join(dir, 'spec.json'), vp = path.join(dir, 'voice.json'), stp = path.join(dir, 'st.json');
  if (cmd === '--before') {
    const spec = rd(sp), voice = rd(vp), bad = before(spec, voice); wr(sp, spec); wr(vp, voice);
    console.log(`준비: 화면 '${spec.aiVoice || '표시 없음'}'${voice.talk ? ' · 말투로 바꿈' : ''}`);
    if (bad.length) { console.log('❌ ' + bad.join('\n❌ ')); process.exit(3); }
  } else if (cmd === '--after-plan') {
    const spec = rd(sp), n = afterPlan(spec, rd(stp)); wr(sp, spec); console.log(`낱말 자막: ${n}장면이 목소리를 따라감`);
  } else if (cmd === '--ab') {
    for (const d of abSplit(dir)) console.log(d);
  } else if (cmd === '--text') {
    console.log((rd(vp).lines || []).map(l => l.text).join(' '));
  } else { console.error('모르는 명령: ' + cmd); process.exit(2); }
}
