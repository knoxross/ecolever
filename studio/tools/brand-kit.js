/* 영상뚝딱 — 브랜드 키트 불러오기 · 섞임 검사
 * 영상 하나에는 브랜드 하나만: 로고·색·글꼴·상품·연락처·사이트·끝 화면이 모두 같은 브랜드여야 한다.
 * 회사((주)알앤케이그린월드)는 끝 화면 아래 작은 글씨 한 줄(footer)로만.
 * 사용: node tools/brand-kit.js <기획 폴더…>   → 섞인 곳을 찾아 알려 줌(만들기 전에 ttuk-promo 가 자동으로 부름)
 */
'use strict';
const fs = require('fs');
const path = require('path');

const STUDIO = path.resolve(__dirname, '..');
const KITS = path.join(STUDIO, 'promo', 'kits');

function loadKits() {
  const out = {};
  for (const f of fs.readdirSync(KITS)) if (f.endsWith('.json')) { const k = JSON.parse(fs.readFileSync(path.join(KITS, f), 'utf8')); out[k.brand] = k; }
  return out;
}
// 2.4.0 브랜드별 비공개 금지어: 공개 저장소에 목록을 넣지 않고, 이 PC의 파일을 읽음(없으면 키트 목록만).
//   폴더: TTUK_PRIVATE_DIR(기본 C:/Work/RNK/공유/영상뚝딱-비공개) · 파일: <브랜드>-금지어.txt (한 줄에 하나, # 은 설명)
const PRIVATE_DIR = process.env.TTUK_PRIVATE_DIR || 'C:/Work/RNK/공유/영상뚝딱-비공개';
function localForbidden(brand, dir = PRIVATE_DIR) {
  const f = path.join(dir, `${brand}-금지어.txt`);
  if (!fs.existsSync(f)) return { words: [], file: null };
  const words = fs.readFileSync(f, 'utf8').split(/\r?\n/).map(x => x.replace(/#.*/, '').trim()).filter(Boolean);
  return { words, file: f };
}
// 에코백 옆면 경고(평평한 두 장 가방, 폭·옆면 없음): 글·AI 그림 설명에 입체 가방 표현이 있으면 알림
const SIDE = /옆면|옆\s*폭|바닥\s*폭|마치\s*\d|마치가|입체\s*가방|각진\s*가방|gusset|side\s*panel|boxy|box[-\s]?shaped|square\s*bottom|flat\s*bottom/i;
function sideWarnings(texts, ai) {
  const w = [];
  for (const [where, t] of texts) { const m = String(t).match(SIDE); if (m) w.push(`옆면 경고: '${m[0]}' — 에코백은 옆면·바닥 폭이 없는 평평한 두 장입니다 (${where})`); }
  for (const [where, p] of ai) if (/bag|가방|에코백|tote/i.test(p) && !/flat|납작|평평/i.test(p)) w.push(`옆면 경고: AI 그림 설명에 'flat(평평한 두 장)'이 없습니다 — 옆면이 생길 수 있음 (${where})`);
  return w;
}
const norm = p => String(p || '').replace(/\\/g, '/').replace(/^(\.\.\/)+/, '').replace(/^promo\//, '');
const has = (txt, w) => String(txt).toLowerCase().includes(String(w).toLowerCase());

/** 기획(spec)을 검사한다. 반환: { kit, errors[], fixed(키트 기본값을 채운 spec) } */
function checkSpec(spec) {
  const kits = loadKits();
  const errors = [];
  const kit = kits[spec.brand];
  if (!kit) return { kit: null, errors: [`브랜드 키트가 없습니다: '${spec.brand}' (promo/kits/ 에 ${Object.keys(kits).join('·')})`], fixed: spec };
  if (kit.status === 'blocked') return { kit, errors: [`${kit.name}: 영상 제작 중지 — ${kit.reason}`], fixed: spec };
  // 'private'(레비아 출시 전): 만들기·비공개 저장은 하되 올릴 문구에 '게시 금지'를 붙임
  if (!['active', 'private'].includes(kit.status)) return { kit, errors: [`${kit.name}: 단독 영상 브랜드가 아닙니다 — ${kit.reason || ''}`], fixed: spec };

  const fixed = JSON.parse(JSON.stringify(spec));
  // 키트 기본값: 로고·회사 한 줄
  const pre = fixed.preset === false ? {} : (kit.preset || {});
  if (!fixed.logo && kit.logo) fixed.logo = { image: '../../' + kit.logo, pos: pre.logoPos || 'tr', size: 0.09 };   // 로고가 없는 키트(레비아 출시 전)는 넣지 않음
  if (fixed.footer === undefined && kit.company_footer) fixed.footer = kit.company_footer;
  // 2.4.0 브랜드 프리셋: 장면 글꼴(Pretendard, 없으면 본고딕) · 글 카드 색 — 기획에 직접 적은 값이 먼저
  if (pre.font) (fixed.scenes || []).forEach(s => { if (s && typeof s === 'object' && !s.font) s.font = pre.font; });
  if (pre.card && !fixed.card) fixed.card = { bg: pre.card, bgStyle: 'solid', color: '#FFFFFF' };
  const priv = localForbidden(kit.brand);
  const forbidden = [...new Set([...(kit.forbidden || []), ...priv.words])];

  const ex = fixed.event && kit.exceptions && kit.exceptions[fixed.event];
  if (fixed.event && !ex) errors.push(`이 브랜드에 없는 예외 행사: '${fixed.event}'`);
  const allowAssets = new Set((ex && ex.allowAssets) || []);
  const allowTerms = new Set((ex && ex.allowTerms) || []);   // 예외 행사에서만 허용하는 다른 브랜드 이름(예: 광고주 가게 이름)
  if (ex && ex.requireAd && !fixed.ad) errors.push(`'${fixed.event}' 영상은 '광고' 표시("ad")가 있어야 합니다`);
  const others = Object.values(kits).filter(k => k.brand !== kit.brand);

  // 1) 그림·영상 파일: 이 브랜드 폴더 것만
  const files = [];
  const walk = (v, key) => {
    if (typeof v === 'string') { if (/(^|\/)assets\//.test(v)) files.push({ key, f: norm(v) }); return; }
    if (Array.isArray(v)) v.forEach(x => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(fixed, '');
  for (const { key, f } of files) {
    const ok = kit.assetDirs.some(d => f.startsWith(d)) || allowAssets.has(f) || (((ex && ex.allowDirs) || []).some(d => f.startsWith(d)) && !((ex && ex.denyDirs) || []).some(d => f.startsWith(d)));
    if (!ok) errors.push(`다른 브랜드 파일: ${f}${allowAssets.size ? '' : (f.startsWith('assets/ecolever/product') && kit.brand === 'gmadang' ? " (에코백 사진은 \"event\": \"giveaway\" 증정 영상에서만)" : '')}`);
    for (const o of others) if ((o.logoFiles || []).map(norm).includes(f)) errors.push(`다른 브랜드 로고: ${f} (${o.name})`);
  }
  const logo = fixed.logo && norm(fixed.logo.image || fixed.logo);
  if (logo && !(kit.logoFiles || []).map(norm).includes(logo)) errors.push(`로고가 이 브랜드 것이 아닙니다: ${logo} (키트 로고 ${kit.logo})`);
  const endImg = fixed.endcard && fixed.endcard.image && norm(fixed.endcard.image);
  if (endImg && !(kit.endcard || []).map(norm).includes(endImg)) errors.push(`끝 화면 그림이 키트에 없습니다: ${endImg}`);

  // 2) 글자: 다른 브랜드 이름·주소, 금지 표현 (회사 한 줄 footer 는 예외)
  const texts = [];
  (fixed.scenes || []).forEach((s, i) => { if (typeof s === 'string') texts.push([`장면${i + 1}`, s]); else { for (const k of ['text', 'sub']) if (s[k]) texts.push([`장면${i + 1}.${k}`, s[k]]); (s.list || []).forEach(t => texts.push([`장면${i + 1}.list`, t])); if (s.ai && s.ai.prompt) texts.push([`장면${i + 1}.ai`, s.ai.prompt]); } });
  for (const k of ['outro', 'outro_sub', 'title']) if (fixed[k]) texts.push([k, typeof fixed[k] === 'string' ? fixed[k] : JSON.stringify(fixed[k])]);
  if (fixed.endcard && fixed.endcard.text) texts.push(['endcard', fixed.endcard.text]);
  (fixed.overlays || []).forEach((o, i) => o.text && texts.push([`overlay${i + 1}`, o.text]));
  const up = fixed.upload || {};
  for (const k of ['title', 'description', 'link', 'source']) if (up[k]) texts.push([`upload.${k}`, up[k]]);
  (up.hashtags || []).forEach(t => texts.push(['upload.hashtags', t]));
  for (const [where, t] of texts) {
    for (const o of others) for (const w of o.terms || []) if (!allowTerms.has(w) && has(t, w)) errors.push(`다른 브랜드(${o.name}) 표현 '${w}' — ${where}: "${String(t).slice(0, 40)}"`);
    for (const w of forbidden) if (has(t, w)) errors.push(`금지 표현 '${priv.words.includes(w) && !(kit.forbidden || []).includes(w) ? '(비공개 목록)' : w}' — ${where}`);
    // 문맥 금지(정규식): 예) '가방'은 제품 이름으로 쓸 때만 막고 "손님 가방 안에" 같은 일반 명사는 통과 (E-11, 총괄 12/7)
    for (const fp of kit.forbidden_patterns || []) { let re; try { re = new RegExp(fp.re, 'i'); } catch (e) { continue; } const m = String(t).match(re); if (m) errors.push(`금지 표현 '${m[0]}'(${fp.why || fp.re}) — ${where}`); }
  }
  if (up.link && kit.site && !has(up.link, kit.site)) errors.push(`링크가 이 브랜드 사이트가 아닙니다: ${up.link}`);
  // 3막 스토리(대표님 12/7 "스토리가 있게 만들어라", 컨셉 2-1): 장면에 "act": 1|2|3 을 적으면 순서·첫 막 길이를 검사.
  //   1 처음(0~4초 문제·궁금증) → 2 바뀜(같은 사람·같은 제품, 장소 이동) → 3 끝(다음 날 장면 + 문의 컷)
  if (fixed.story || (fixed.scenes || []).some(s => s && s.act)) {
    const sc = (fixed.scenes || []).filter(s => s && typeof s === 'object');
    const acts = sc.map(s => +s.act || 0);
    if (acts.some(a => ![1, 2, 3].includes(a))) errors.push('3막: 모든 장면에 "act": 1·2·3 을 적어 주세요');
    else {
      for (const a of [1, 2, 3]) if (!acts.includes(a)) errors.push(`3막: ${a}막 장면이 없습니다`);
      if (acts.some((a, i) => i && a < acts[i - 1])) errors.push('3막: 막 순서가 1 → 2 → 3 이 아닙니다');
      const t1 = sc.filter(s => +s.act === 1).reduce((t, s) => t + (+s.duration || 2.6), 0);
      if (t1 > 4.5) errors.push(`3막: 1막(문제·궁금증)이 ${t1.toFixed(1)}초 — 4초 안쪽으로`);
      if (!fixed.outro && !sc.filter(s => +s.act === 3).some(s => /문의|견적|구독|소식|확인/.test(String(s.text || '') + String(s.sub || '')))) errors.push('3막: 끝에 문의 컷(끝 화면 또는 문의 문구)이 없습니다');
    }
  }
  if (ex && ex.sourceLabel && !(up.source && has(up.source, ex.sourceLabel))) errors.push(`증정 영상은 출처를 '${ex.sourceLabel}'로 표시해야 합니다(upload.source)`);
  // 3) '자연스러움' 기준: 화면 시간의 80% 이상이 실사(사진·영상 전체 화면). 휴대폰·카드 틀 안 사진은 절반만 인정, 글자 화면·끝 화면은 0
  if (fixed.look === 'natural') {
    let real = 0, total = 0;
    for (const sc of fixed.scenes || []) {
      if (typeof sc !== 'object') continue;
      const d = +sc.duration || 3; total += d;
      if (sc.image || sc.video || sc.ai) real += ['phone', 'card'].includes(sc.fit) ? d * 0.5 : d;
      if (sc.transition && !['none', 'fade'].includes(sc.transition)) errors.push(`자연스러움 기준: 화려한 전환 '${sc.transition}' 대신 바로/페이드`);
      if (d < 2 || d > (fixed.story ? 4.1 : 4)) errors.push(`자연스러움 기준: 컷 길이는 2~4초(3막 이야기는 음악 6박=4.09초까지)(지금 ${d}초 — "${String(sc.text || '').slice(0, 12)}")`);
    }
    if (fixed.outro) total += 2.5;
    const ratio = total ? real / total : 0;
    // 창작편("creative": true, 대표님 12/7 "창작도 해봐"): 모션 그래픽·AI 배경·의인화·가사 영상은 실사 80% 기준을 빼고 나머지(전환·컷 길이)는 그대로
    if (ratio < 0.8 && !fixed.creative) errors.push(`자연스러움 기준: 실사 화면 비율 ${Math.round(ratio * 100)}% (80% 이상 필요, 창작편이면 "creative": true)`);
    fixed.__realRatio = Math.round(ratio * 100);
  }
  // 창작편에 AI 장면이 있으면 'AI 생성' 표시가 필요 — ai_use 를 '없음'으로 적으면 멈춤(C-35)
  if ((fixed.scenes || []).some(sc => sc && typeof sc === 'object' && sc.ai) && /^없음/.test(String(fixed.ai_use || ''))) errors.push('AI 장면이 있는데 ai_use 가 "없음"입니다 — "장면"으로 적어 주세요(C-35)');
  const ai = []; (fixed.scenes || []).forEach((s, i) => { if (s && s.ai && s.ai.prompt) ai.push([`장면${i + 1}.ai`, s.ai.prompt]); });
  const warnings = pre.flatBag || kit.preset?.flatBag ? sideWarnings(texts, ai) : [];
  if (!priv.file) warnings.push(`비공개 금지어 파일 없음(${PRIVATE_DIR}/${kit.brand}-금지어.txt) — 키트 목록만 검사`);
  return { kit, errors, warnings, fixed, privateList: priv.file };
}
module.exports = { checkSpec, loadKits, localForbidden, sideWarnings };

if (require.main === module) {
  const dirs = process.argv.slice(2);
  if (!dirs.length) { console.error('사용법: node tools/brand-kit.js <기획 폴더…>'); process.exit(2); }
  let bad = 0;
  for (const d of dirs) {
    const p = path.join(d, 'spec.json'); if (!fs.existsSync(p)) continue;
    const { kit, errors } = checkSpec(JSON.parse(fs.readFileSync(p, 'utf8')));
    console.log(`${errors.length ? '❌' : '✅'} ${path.basename(d)} (${kit ? kit.name : '?'})`);
    errors.forEach(e => console.log('   - ' + e));
    if (errors.length) bad++;
  }
  process.exit(bad ? 1 : 0);
}
