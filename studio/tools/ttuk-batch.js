#!/usr/bin/env node
/* 영상뚝딱 2.4.0 — 일괄 제작: 대본 여러 개(csv · md)를 넣으면 여러 편을 한 번에
 *
 *   node tools/ttuk-batch.js 대본.csv [--brand ecolever] [--only social3] [--dry]
 *   node tools/ttuk-batch.js 대본.md  …
 *
 * csv 첫 줄은 머리글:  제목,1막,2막,3막,사진1,사진2,사진3,질문B   (1막만 있어도 됨, 나머지는 공식 기본 문장)
 * md 는 '## 제목' 아래 줄을 차례로 1막·2막·3막으로 씀. '- 사진: a.jpg, b.jpg' 줄은 사진, '- B: …?' 줄은 A/B 둘째 질문.
 * 편마다 promo/jobs/<오늘>-<브랜드>-b<번호>/spec.json 을 만들고 ttuk-promo 로 만듦(--dry 는 기획만).
 * 파일 이름 규칙: <오늘>-<브랜드>-b<번호>-<shorts|reels|tiktok>.mp4 (ttuk-promo 가 폴더 이름 + 규격으로 붙임)
 * 한 편이 실패해도 다음 편은 계속 만들고, 끝에 표로 알려 줌.
 */
'use strict';
const fs = require('fs'), path = require('path');
const { spawnSync } = require('child_process');
const { formulaSpec } = require('../www/js/formula.js');
const STUDIO = path.resolve(__dirname, '..');

// 따옴표 안 쉼표·줄바꿈을 지키는 작은 csv 읽기
function parseCsv(txt) {
  const rows = []; let row = [], cell = '', q = false;
  txt = txt.replace(/^﻿/, '');
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"' && txt[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
function fromCsv(txt) {
  const [head, ...rows] = parseCsv(txt);
  const ix = k => head.findIndex(h => h.trim() === k);
  const get = (r, k) => (ix(k) >= 0 ? String(r[ix(k)] || '').trim() : '');
  return rows.map(r => ({
    title: get(r, '제목'), lines: ['1막', '2막', '3막'].map(k => get(r, k)),
    photos: ['사진1', '사진2', '사진3'].map(k => get(r, k)), hookB: get(r, '질문B'),
  }));
}
function fromMd(txt) {
  return txt.split(/^##\s+/m).slice(1).map(block => {
    const [title, ...rest] = block.split(/\r?\n/);
    const it = { title: title.trim(), lines: [], photos: [], hookB: '' };
    for (const raw of rest) {
      const l = raw.trim(); if (!l) continue;
      let m;
      if ((m = l.match(/^-\s*사진\s*[:：]\s*(.+)$/))) it.photos = m[1].split(/\s*,\s*/);
      else if ((m = l.match(/^-\s*B\s*[:：]\s*(.+)$/))) it.hookB = m[1].trim();
      else it.lines.push(l.replace(/^[-*]\s*/, '').replace(/^\d막\s*[:：]\s*/, ''));
    }
    return it;
  });
}
function readScripts(file) {
  const txt = fs.readFileSync(file, 'utf8');
  return /\.csv$/i.test(file) ? fromCsv(txt) : fromMd(txt);
}
function today() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; }

/** 대본 목록 → 기획 폴더들. 반환 [{ dir, spec }] */
function writeJobs(items, { brand = 'ecolever', jobsDir = path.join(STUDIO, 'promo', 'jobs'), date = today() } = {}) {
  return items.map((it, i) => {
    const dir = path.join(jobsDir, `${date}-${brand}-b${String(i + 1).padStart(2, '0')}`);
    fs.mkdirSync(dir, { recursive: true });
    // 사진은 기획 폴더 기준 상대 경로(../../assets/…)로 적음 — 브랜드 섞임 검사가 assets 폴더를 봄
    const photos = it.photos.map(p => (!p ? '' : /^(\.\.\/|https?:)/.test(p) ? p : '../../' + p.replace(/^\/+/, '')));
    const spec = formulaSpec({ brand, topic: it.title, lines: it.lines, photos, hookB: it.hookB });
    fs.writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(spec, null, 2) + '\n');
    return { dir, spec };
  });
}
module.exports = { parseCsv, fromCsv, fromMd, readScripts, writeJobs };

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('--') && fs.existsSync(a));
  if (!file) { console.error('사용법: node tools/ttuk-batch.js 대본.csv|대본.md [--brand ecolever] [--only social3] [--dry]'); process.exit(2); }
  const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : ''; };
  const brand = opt('--brand') || 'ecolever', only = opt('--only') || 'social3';
  const items = readScripts(file);
  if (!items.length) { console.error('대본을 찾지 못했습니다(csv 머리글 또는 md 의 ## 제목 확인)'); process.exit(2); }
  const jobs = writeJobs(items, { brand });
  console.error(`📦 ${jobs.length}편 기획을 만들었습니다 (${brand}, ${only})`);
  const rows = [];
  for (const j of jobs) {
    const name = path.basename(j.dir);
    if (args.includes('--dry')) { rows.push(`○ ${name} — 기획만(--dry)`); continue; }
    const ab = Array.isArray(j.spec.ab);
    const r = ab
      ? spawnSync('bash', [path.join(__dirname, 'voiced-promo.sh'), j.dir, '--ab'], { stdio: 'inherit' })
      : spawnSync(process.execPath, [path.join(__dirname, 'ttuk-promo.js'), j.dir, '--only', only], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
    rows.push(`${r.status === 0 ? '○' : '×'} ${name} — ${r.status === 0 ? '완성' : `실패(끝 코드 ${r.status}${r.status === 5 ? ', 출력 전 검사' : r.status === 3 ? ', 브랜드 검사' : ''})`}`);
  }
  console.log(rows.join('\n'));
  process.exit(rows.some(r => r.startsWith('×')) ? 1 : 0);
}
