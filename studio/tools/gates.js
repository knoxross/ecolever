#!/usr/bin/env node
/* 영상뚝딱 2.5.0 — 만들기 전·뒤 관문 (총괄 12/16 진단 1차: ①사실 대조 ②첫 2초 움직임 ③소재 화질 + 날짜·요일 + 레비아 막기)
 *
 *   node tools/gates.js <spec.json | 작업.json | 기획 폴더> [--video 완성.mp4] [--caption caption.md] [--date 2026-12-17]
 *   → 표 출력. 실패가 있으면 끝 코드 6
 *
 * 만들기 전(spec만 봄): 사실 대조 · 가격 0 · 날짜·요일 · 소재 화질 · 첫 2초 움직임(기획) · 레비아
 * 만든 뒤(--video):    첫 2초 움직임(화면 실제 변화) · 0.5초 안에 첫 화면
 * 사진 사용 횟수(최대 2편)는 tools/photo-usage.js 가 봅니다(같은 기준 하나).
 *
 * 숫자 기준: promo/kits/facts-<브랜드>.json (정본에서 옮김). 파일이 없는 브랜드는 사실 대조를 건너뜀(날짜·화질·움직임은 봄).
 * 다른 프로그램에서: const G = require('./gates.js'); G.preRender(spec, dir, opts).rows / G.postRender(video).rows
 */
'use strict';
const fs = require('fs'), path = require('path');
const { spawnSync, execFileSync } = require('child_process');
const STUDIO = path.resolve(__dirname, '..');
const KITS = path.join(STUDIO, 'promo', 'kits');

// ---------------------------------------------------------------- 공통
const row = (name, result, note) => ({ name, result, note });
function factsOf(brand) {
  const f = path.join(KITS, `facts-${brand}.json`);
  return brand && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
function kitOf(brand) {
  const f = path.join(KITS, `${brand}.json`);
  return brand && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
// 작업 파일에는 brand 칸이 빠져 있을 수 있음(ttuk-promo 가 지움) → 이름·경로로 짐작
function brandOf(spec, file) {
  if (spec && spec.brand) return spec.brand;
  const s = [(spec && spec.export && spec.export.name) || '', file || ''].join(' ').toLowerCase();
  for (const b of ['ecolever', 'gmadang', 'levia', 'rnk']) if (s.includes(b)) return b;
  if (/레비아|levia/i.test(JSON.stringify(spec || {}))) return 'levia';
  return '';
}
// 화면 글·대사·제목·설명·끝 화면·덧글자 + (있으면) 올릴 글
function textsOf(spec, caption) {
  const u = [];
  (spec.scenes || []).forEach((s, i) => {
    if (!s || typeof s !== 'object') { if (typeof s === 'string') u.push({ where: `장면${i + 1}`, text: s }); return; }
    const img = String(s.image || s.photo || s.video || s.clip || '');
    for (const k of ['text', 'caption', 'sub']) if (s[k]) u.push({ where: `장면${i + 1}`, text: s[k], img });
    if (s.narration) u.push({ where: `장면${i + 1} 대사`, text: s.narration, img });
  });
  for (const k of ['outro', 'outro_sub', 'outroSub']) if (spec[k]) u.push({ where: '끝 화면', text: spec[k] });
  (spec.overlays || []).forEach((o, i) => o && o.text && u.push({ where: `덧글자${i + 1}`, text: o.text }));
  const up = spec.upload || {};
  if (up.title) u.push({ where: '제목', text: up.title });
  if (up.description) u.push({ where: '설명', text: up.description });
  if (up.hashtags) u.push({ where: '해시태그', text: [].concat(up.hashtags).join(' ') });
  if (caption) String(caption).split(/\r?\n/).forEach((l, i) => l.trim() && u.push({ where: `올릴 글 ${i + 1}줄`, text: l }));
  return u.map(x => ({ where: x.where, text: String(x.text).replace(/\n/g, ' '), img: x.img || '' }));
}

// ---------------------------------------------------------------- ① 사실 대조 · 가격 0
const PRICE = /(\d[\d,]*(?:\.\d+)?)\s*(만\s*)?원(?![단래본료칙인형천자])|₩\s*\d/g;
function priceRule(units, facts) {
  if (!facts || !facts.priceBan) return row('가격 0', '통과', facts ? '이 브랜드는 기사 속 금액 허용(가격 규칙 없음)' : '기준 파일 없음');
  const ok = facts.priceOk || [], bad = [];
  for (const { where, text } of units) {
    if (ok.some(w => text.includes(w))) continue;
    for (const m of text.matchAll(PRICE)) bad.push(`'${m[0].trim()}' (${where})`);
    if (/부가세/.test(text)) bad.push(`'부가세' (${where})`);
  }
  return bad.length ? row('가격 0', '실패', `${facts.priceWhy || '가격 금지'}: ${[...new Set(bad)].slice(0, 6).join(', ')}`) : row('가격 0', '통과', '가격·부가세 0건');
}
const norm = s => String(s).replace(/,/g, '');
function factRule(units, facts) {
  if (!facts || !facts.numbers || !Object.keys(facts.numbers).length) return row('사실 대조', '통과', facts ? '숫자 대조 없는 브랜드' : '기준 파일 없음');
  const N = facts.numbers, bad = [];
  const allow = (k, v) => !N[k] || N[k].map(norm).includes(norm(v));
  for (const { where, text, img } of units) {
    for (const w of facts.banWords || []) if (text.includes(w)) bad.push(`'${w}' (${where})`);
    // '합성섬유 0%'는 시험성적서 화면과 함께만(정본). 같은 장면 사진이 성적서(fiti)가 아니면 실패
    const zero = /합성\s*섬유\s*0\s*%/.test(text);
    if (zero && !/fiti|성적서/i.test(img || '')) bad.push(`'합성섬유 0%' 성적서 화면 없이 (${where})`);
    for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*g(?![a-z])/gi)) if (!allow('g', m[1])) bad.push(`무게 ${m[1]}g (${where})`);
    for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) if (!allow('%', m[1]) && !(zero && m[1] === '0')) bad.push(`${m[1]}% (${where})`);
    // 크기: 가로×세로가 둘 다 200 이하일 때만(영상 해상도 1080×1920 같은 숫자는 셈하지 않음)
    for (const m of text.matchAll(/(\d+)\s*[×xX*]\s*(\d+)/g)) if (+m[1] <= 200 && +m[2] <= 200 && !allow('size', `${m[1]}×${m[2]}`)) bad.push(`크기 ${m[1]}×${m[2]} (${where})`);
    for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*cm/gi)) if (!allow('cm', m[1])) bad.push(`${m[1]}cm (${where})`);
    for (const m of text.matchAll(/([\d,]+)\s*(개|장|매)\s*부터/g)) if (!allow('from', m[1])) bad.push(`${m[1]}${m[2]}부터 (${where})`);
  }
  return bad.length ? row('사실 대조', '실패', `정본과 다름: ${[...new Set(bad)].slice(0, 8).join(', ')}`) : row('사실 대조', '통과', `정본 숫자와 일치(${facts.source.split(' ')[0]})`);
}

// ---------------------------------------------------------------- 날짜·요일
const WD = '일월화수목금토';
const DATE_RE = [
  /(?:(20\d{2})[.\-/년]\s*)?(\d{1,2})\s*[./]\s*(\d{1,2})\s*\.?\s*\(\s*([일월화수목금토])\s*(?:요일)?\s*\)/g,
  /(?:(20\d{2})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*\(?\s*([일월화수목금토])\s*요일?\s*\)?/g,
];
function dateRule(units, facts, ref) {
  const today = ref ? new Date(ref + 'T12:00:00') : new Date();
  const bad = [], seen = [];
  for (const { where, text } of units) for (const re of DATE_RE) for (const m of text.matchAll(re)) {
    const mo = +m[2], d = +m[3];
    let y = m[1] ? +m[1] : today.getFullYear();
    if (!m[1]) { const diff = mo - (today.getMonth() + 1); if (diff < -6) y++; else if (diff > 6) y--; }
    const dt = new Date(y, mo - 1, d);
    if (dt.getMonth() !== mo - 1) { bad.push(`${m[0].trim()} 없는 날짜 (${where})`); continue; }
    const real = WD[dt.getDay()];
    seen.push(`${mo}/${d}(${real})`);
    if (real !== m[4]) bad.push(`${m[0].trim()} → ${y}년 ${mo}/${d}는 ${real}요일 (${where})`);
  }
  if (bad.length) return row('날짜·요일', '실패', [...new Set(bad)].join(', '));
  if (!seen.length) return row('날짜·요일', '통과', facts && facts.dateRequired ? '요일 붙은 날짜 없음(지마당 필수 검사 실행됨)' : '요일 붙은 날짜 없음');
  return row('날짜·요일', '통과', [...new Set(seen)].join(' · '));
}

// ---------------------------------------------------------------- ③ 소재 화질
const MEDIA = /\.(jpe?g|png|webp|mp4|mov|m4v|webm)$/i;
function ffbin(name) { return process.env.FFMPEG_DIR ? path.join(process.env.FFMPEG_DIR, name) : name; }
function dims(file) {
  const r = spawnSync(ffbin('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const [w, h] = String(r.stdout || '').trim().split(',').map(Number);
  return w && h ? { w, h } : null;
}
function blurOf(file, isVideo) {
  const a = ['-v', 'info', ...(isVideo ? ['-ss', '0.5'] : []), '-i', file, '-frames:v', '1', '-vf', "scale='if(gt(iw,ih),-2,1080)':'if(gt(iw,ih),1080,-2)',blurdetect", '-f', 'null', '-'];
  const m = String(spawnSync(ffbin('ffmpeg'), a, { encoding: 'utf8' }).stderr || '').match(/blur mean:\s*([\d.]+)/);
  return m ? +m[1] : null;
}
const Q = { short: 1080, blurFail: 6, blurWarn: 4.5 };
function qualityRule(spec, dir) {
  const bad = [], warn = [], seen = new Set();
  (spec.scenes || []).forEach((s, i) => {
    if (!s || typeof s !== 'object') return;
    for (const k of ['image', 'video', 'photo', 'clip']) {
      const v = s[k]; if (typeof v !== 'string' || !MEDIA.test(v) || /^https?:/i.test(v)) continue;
      const f = path.resolve(dir, v); if (seen.has(f + i)) continue; seen.add(f + i);
      const nm = `${i + 1}번 ${path.basename(f)}`;
      if (!fs.existsSync(f)) { bad.push(`${nm} 파일 없음`); continue; }
      const d = dims(f); if (!d) { warn.push(`${nm} 크기 못 읽음`); continue; }
      if (Math.min(d.w, d.h) < Q.short) bad.push(`${nm} ${d.w}×${d.h}(짧은 변 ${Q.short} 미만)`);
      const b = blurOf(f, /\.(mp4|mov|m4v|webm)$/i.test(f));
      if (b != null && b >= Q.blurFail) bad.push(`${nm} 흐림 ${b.toFixed(1)}`);
      else if (b != null && b >= Q.blurWarn) warn.push(`${nm} 조금 흐림 ${b.toFixed(1)}`);
    }
  });
  if (bad.length) return row('소재 화질', '실패', bad.join(', '));
  if (warn.length) return row('소재 화질', '주의', warn.join(', '));
  return row('소재 화질', '통과', `짧은 변 ${Q.short} 이상 · 흐림 ${Q.blurWarn} 미만`);
}

// ---------------------------------------------------------------- ② 첫 2초 움직임
// zoom2s: 기획 기준(0~2초 확대량) · zoomOut: 완성 영상 0.5→2초 확대량(1.5초 몫 ≈ 15%×0.75) · matchMax: 이보다 크면 배율로 안 맞음 = 장면 바뀜·영상 움직임
const MOTION = { zoom2s: 0.15, zoomOut: 0.10, matchMax: 12 };
const isVid = v => /\.(mp4|mov|m4v|webm)$/i.test(String(v || ''));
// 첫 장면 기획: 영상(b-roll·AI)이거나, 사진이면 2초 안에 15% 이상 확대·이동
function motionPlanRule(spec) {
  const s = (spec.scenes || []).find(x => x && typeof x === 'object');
  if (!s) return row('첫 2초 움직임', '실패', '첫 장면 없음');
  const media = s.video || s.clip || s.image || s.photo || '';
  if (isVid(media)) return row('첫 2초 움직임', '통과', '첫 장면이 영상');
  if (s.ai && s.ai.type !== 'image') return row('첫 2초 움직임', '통과', '첫 장면 AI 영상');
  if (!media) return row('첫 2초 움직임', '실패', '첫 장면이 글 카드(사진·영상 없음)');
  const mo = s.motion || 'zoomIn';
  if (mo === 'none') return row('첫 2초 움직임', '실패', '첫 장면 사진에 움직임 없음');
  const dur = +s.duration || 2.6, amt = mo.startsWith('pan') ? 0.14 : (+s.motionAmt > 0 ? +s.motionAmt : 0.14);
  const in2 = amt * Math.min(1, 2 / dur);
  return in2 + 1e-9 >= MOTION.zoom2s ? row('첫 2초 움직임', '통과', `사진 ${mo} 2초 안에 ${(in2 * 100).toFixed(0)}%`)
    : row('첫 2초 움직임', '실패', `사진 ${mo} ${dur}초에 ${(amt * 100).toFixed(0)}% → 2초 안에 ${(in2 * 100).toFixed(0)}%(기준 ${MOTION.zoom2s * 100}%). 영상 장면으로 시작하거나 첫 장면을 2초 이하로`);
}
// 렌더러가 쓰는 값: 첫 장면 사진은 2초 안에 15%가 되게 확대량을 올림(2.5.0 강제)
function forceFirstMotion(job) {
  const s = (job.scenes || []).find(x => x && typeof x === 'object');
  if (!s) return false;
  const media = s.video || s.clip || s.image || s.photo || '';
  if (!media || isVid(media) || (s.ai && s.ai.type !== 'image')) return false;
  if (!s.motion || s.motion === 'none' || s.motion.startsWith('pan') || s.motion.startsWith('scroll')) s.motion = 'zoomIn';
  const dur = +s.duration || 2.6, need = Math.min(0.3, MOTION.zoom2s * Math.max(1, dur / 2));
  if (!(+s.motionAmt >= need)) s.motionAmt = +need.toFixed(3);
  return true;
}
const GW = 144, GH = 256;
function grayAt(v, t) {
  return execFileSync(ffbin('ffmpeg'), ['-v', 'error', '-ss', String(t), '-i', v, '-frames:v', '1', '-vf', `scale=${GW}:${GH},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 22 });
}
// a 를 가운데 기준으로 s 배 확대했을 때 b 와의 차이(가장자리 10% 뺀 가운데만, 이중선형 보간)
// 자막·글자가 나타나는 자리는 크게 달라지므로 평균 대신 가운데값(중앙값)으로 봄 → 배경 사진의 움직임만 잼
function zoomDiff(a, b, s) {
  const d = [];
  for (let y = Math.round(GH * 0.1); y < GH * 0.9; y += 2) for (let x = Math.round(GW * 0.1); x < GW * 0.9; x += 2) {
    const sx = (x - GW / 2) / s + GW / 2, sy = (y - GH / 2) / s + GH / 2;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0, i = y0 * GW + x0;
    const v = a[i] * (1 - fx) * (1 - fy) + a[i + 1] * fx * (1 - fy) + a[i + GW] * (1 - fx) * fy + a[i + GW + 1] * fx * fy;
    const j = y * GW + x, g = Math.abs(b[j + 1] - b[j - 1]) + Math.abs(b[j + GW] - b[j - GW]);
    if (g > 16) d.push(Math.abs(v - b[j]));   // 무늬·윤곽이 있는 곳만(흰 바탕은 확대해도 같아 보여 잴 수 없음)
  }
  if (d.length < 50) return 0;
  d.sort((p, q) => p - q);
  return d[d.length >> 1];
}
// 0.5초 화면과 2.0초 화면을 맞춰 보며 '몇 % 확대(또는 축소)됐는지'를 잼. 어느 배율로도 안 맞으면(장면 바뀜·영상 속 움직임) 움직임 있음
function motionVideoRule(video) {
  const A = grayAt(video, 0.5), B = grayAt(video, 2.0);
  const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  const out = [];
  if (mean(A) < 16) out.push(row('0.5초 첫 화면', '실패', `0.5초 화면이 거의 검정(밝기 ${mean(A).toFixed(0)})`));
  else out.push(row('0.5초 첫 화면', '통과', `밝기 ${mean(A).toFixed(0)}`));
  let best = { s: 1, d: Infinity };
  for (let k = 0; k <= 30; k++) {
    const s = 1 + k / 100;
    const d = Math.min(zoomDiff(A, B, s), zoomDiff(B, A, s));
    if (d < best.d) best = { s, d };
  }
  const still = zoomDiff(A, B, 1);
  const zoom = best.s - 1;
  if (best.d > MOTION.matchMax) out.push(row('첫 2초 화면 변화', '통과', `배율만으로 안 맞음 = 이동·장면 바뀜·영상 움직임(맞춤 차이 ${best.d.toFixed(1)})`));
  else if (zoom >= MOTION.zoomOut) out.push(row('첫 2초 화면 변화', '통과', `0.5→2초 ${(zoom * 100).toFixed(0)}% 확대`));
  else out.push(row('첫 2초 화면 변화', '실패', `0.5→2초 ${(zoom * 100).toFixed(0)}% 확대뿐(기준 ${MOTION.zoomOut * 100}%) — 거의 멈춘 첫 화면${still < 1 ? '(완전 정지)' : ''}`));
  return out;
}

// ---------------------------------------------------------------- AI 꼬리표: AI로 만든 장면은 화면에 'AI 생성' 표시가 있어야 함
const AI_NAME = /(^|[-_/\\. ])(ai|gemini|imagen|veo|sora|flux|midjourney|dalle)([-_. ]|$)|AI생성|AI-생성/i;
function aiTagRule(spec) {
  const bad = [];
  (spec.scenes || []).forEach((s, i) => {
    if (!s || typeof s !== 'object') return;
    const media = String(s.image || s.video || s.photo || s.clip || '');
    const isAi = (s.ai && typeof s.ai === 'object') || AI_NAME.test(path.basename(media)) || AI_NAME.test(path.dirname(media).split(/[\\/]/).pop() || '');
    const tagged = s.aiLabel || s.ai === true || /^(ai|ai생성)$/i.test(String(s.label || '').replace(/\s/g, ''));
    if (isAi && !tagged) bad.push(`${i + 1}번 ${path.basename(media) || 'AI 장면'}`);
  });
  return bad.length ? row('AI 꼬리표', '실패', `AI로 만든 장면에 'AI 생성' 표시 없음: ${bad.join(', ')} — "label": "AI 생성"`) : row('AI 꼬리표', '통과', 'AI 장면은 모두 표시');
}
function sizeRule(video) {
  const d = dims(video);
  if (!d) return row('1080×1920', '실패', '크기를 읽지 못함');
  if (d.h > d.w && !(d.w === 1080 && d.h === 1920)) return row('1080×1920', '실패', `${d.w}×${d.h}`);
  return row('1080×1920', '통과', `${d.w}×${d.h}`);
}

// ---------------------------------------------------------------- 레비아: 올리는 단계에서 막음
function leviaRule(spec, brand, units) {
  const kit = kitOf(brand);
  const hit = brand === 'levia' || (kit && kit.status === 'private') || units.some(u => /레비아|levia/i.test(u.text));
  return hit ? row('레비아 업로드', '실패', '레비아(비공개 브랜드)는 올릴 문구를 만들지 않음 — 공개 전 대표님 결정') : row('레비아 업로드', '통과', '레비아 없음');
}

// ---------------------------------------------------------------- 묶음
function preRender(spec, dir, opts = {}) {
  const brand = opts.brand || brandOf(spec, opts.file), facts = factsOf(brand);
  const units = textsOf(spec, opts.caption);
  const rows = [factRule(units, facts), priceRule(units, facts), dateRule(units, facts, opts.date), qualityRule(spec, dir), motionPlanRule(spec), aiTagRule(spec)];
  // 레비아는 '올리는 단계'에서 막음(만들기·내부 확인은 됨): ttuk-promo 문구 단계 · 명령줄 · video-check 에서 봄
  if (opts.upload !== false) rows.push(leviaRule(spec, brand, units));
  return { brand, ok: !rows.some(r => r.result === '실패'), rows };
}
function postRender(video) {
  const rows = [sizeRule(video), ...motionVideoRule(video)];
  return { ok: !rows.some(r => r.result === '실패'), rows };
}
const table = rows => rows.map(r => `${r.result === '통과' ? '○' : r.result === '주의' ? '△' : '×'} ${r.name} — ${r.note}`).join('\n');
module.exports = { preRender, postRender, factRule, priceRule, dateRule, qualityRule, motionPlanRule, motionVideoRule, leviaRule, aiTagRule, sizeRule, forceFirstMotion, textsOf, brandOf, factsOf, table, Q, MOTION };

if (require.main === module) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : ''; };
  let p = a.find((x, i) => !x.startsWith('--') && !['--video', '--caption', '--date', '--brand'].includes(a[i - 1]));
  if (!p) { console.error('사용법: node tools/gates.js <spec.json|작업.json|기획 폴더> [--video 완성.mp4] [--caption caption.md] [--date YYYY-MM-DD]'); process.exit(2); }
  if (fs.statSync(p).isDirectory()) p = path.join(p, fs.existsSync(path.join(p, 'spec.json')) ? 'spec.json' : 'shorts.json');
  const spec = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
  const cp = opt('--caption') || path.join(path.dirname(p), 'caption.md');
  const cap = fs.existsSync(cp) ? fs.readFileSync(cp, 'utf8') : '';
  const pre = preRender(spec, path.dirname(path.resolve(p)), { caption: cap, date: opt('--date'), brand: opt('--brand'), file: p });
  let rows = pre.rows;
  if (opt('--video')) rows = rows.concat(postRender(opt('--video')).rows);
  console.log(`[${pre.brand || '브랜드 모름'}] ${path.relative(process.cwd(), p)}\n` + table(rows));
  process.exit(rows.some(r => r.result === '실패') ? 6 : 0);
}
