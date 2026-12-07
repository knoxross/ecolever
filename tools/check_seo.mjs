// 검색 노출 관문 (총괄 12/6): 26쪽(첫 화면 + guide/*.html)의 제목·설명·구조화 데이터·사이트맵 날짜를 봅니다.
//   1 설명(description) 있음 · 120자 안 · 쪽마다 다름 · og:description 도 120자 안      2 제목 쪽마다 다름
//   3 가이드 글(guide/*.html, 목록 제외)마다 Article: headline·datePublished·dateModified·author·image
//     가이드 목록은 CollectionPage, 첫 화면은 Product·FAQPage·LocalBusiness 그대로 + WebPage(dateModified)
//   4 sitemap.xml 26곳 = 실제 쪽 26개, lastmod = 그 쪽의 dateModified
//   5 제목·설명에 쓰지 않는 말(총괄 금지어 목록, 글자 그대로 쓰지 않으려고 아래는 유니코드로 적음)
//   6 (PR에서) 화면 글이 바뀐 쪽은 dateModified 도 바뀌어야 함 — 비교 기준: --base origin/main
// 사용: node tools/check_seo.mjs [--base origin/main]      (가이드는 python3 tools/build_guides.py 로 먼저 만든 뒤)
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const ROOT = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, ROOT), 'utf8');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', '');
const SITE = 'https://www.ecolever.co.kr';
const MAX = 120;
const BANNED = ["배송", "친환경", "생분해", "무지", "100%"].map(w => new RegExp(w));

const PAGES = ['index.html', 'custom/index.html', ...readdirSync(new URL('guide/', ROOT)).filter(f => f.endsWith('.html')).sort().map(f => 'guide/' + f)];
const urlOf = p => p === 'index.html' ? `${SITE}/` : p === 'custom/index.html' ? `${SITE}/custom/` : p === 'guide/index.html' ? `${SITE}/guide/` : `${SITE}/${p}`;
const dec = s => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const meta = (h, re) => { const m = h.match(re); return m ? dec(m[1]) : null; };
const lds = h => [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => { try { return JSON.parse(m[1]); } catch { return { __bad: m[1].slice(0, 60) }; } });
const types = o => !o || typeof o !== 'object' ? [] : Array.isArray(o) ? o.flatMap(types) : [o['@type'], ...Object.values(o).flatMap(types)].flat().filter(Boolean);   // 안쪽(subOrganization 등)까지
const text = h => dec(h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const modOf = h => { for (const o of lds(h)) if (o.dateModified) return o.dateModified; return null; };

const bad = []; const rows = [];
const descs = new Map(), titles = new Map();
for (const p of PAGES) {
  const h = read(p);
  const title = meta(h, /<title>([^<]*)<\/title>/), desc = meta(h, /<meta name="description" content="([^"]*)">/), og = meta(h, /<meta property="og:description" content="([^"]*)">/);
  const n = desc ? [...desc].length : 0;
  rows.push([p, n, title]);
  if (!desc) bad.push(`${p}: 설명 없음`);
  else {
    if (n > MAX) bad.push(`${p}: 설명 ${n}자 (${MAX}자 넘음)`);
    if (descs.has(desc)) bad.push(`${p}: 설명이 ${descs.get(desc)} 와 같음`); descs.set(desc, p);
    if (og !== null && [...og].length > MAX) bad.push(`${p}: og:description ${[...og].length}자 (${MAX}자 넘음)`);
  }
  if (!title) bad.push(`${p}: 제목 없음`); else { if (titles.has(title)) bad.push(`${p}: 제목이 ${titles.get(title)} 와 같음`); titles.set(title, p); }
  for (const re of BANNED) { if (re.test(title || '') || re.test(desc || '')) bad.push(`${p}: 제목·설명에 '${re.source}'`); }
  const L = lds(h); for (const o of L) if (o.__bad) bad.push(`${p}: 구조화 데이터 JSON 오류 ${o.__bad}`);
  const T = L.flatMap(types);
  if (p === 'index.html') { for (const t of ['Product', 'FAQPage', 'LocalBusiness', 'WebPage']) if (!T.includes(t)) bad.push(`${p}: ${t} 구조화 데이터 없음`); }
  else if (p === 'custom/index.html') { for (const t of ['Service', 'WebPage']) if (!T.includes(t)) bad.push(`${p}: ${t} 구조화 데이터 없음`); }   // 12/8 맞춤·원단 공급 쪽
  else if (p === 'guide/index.html') { if (!T.includes('CollectionPage')) bad.push(`${p}: CollectionPage 없음`); }
  else {
    const a = L.find(o => o['@type'] === 'Article');
    if (!a) bad.push(`${p}: Article 없음`);
    else for (const k of ['headline', 'datePublished', 'dateModified', 'author', 'image']) if (!a[k]) bad.push(`${p}: Article ${k} 없음`);
    if (a && a.datePublished > a.dateModified) bad.push(`${p}: datePublished(${a.datePublished}) 가 dateModified(${a.dateModified}) 보다 늦음`);
  }
}

// 4 사이트맵
const sm = read('sitemap.xml'); const ent = [...sm.matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)].map(m => [m[1], m[2]]);
const want = PAGES.map(urlOf);
if (ent.length !== PAGES.length) bad.push(`sitemap.xml: ${ent.length}곳 (쪽은 ${PAGES.length}개)`);
for (const u of want) if (!ent.some(e => e[0] === u)) bad.push(`sitemap.xml: ${u} 없음`);
for (const [u, d] of ent) { const p = PAGES.find(x => urlOf(x) === u); if (!p) { bad.push(`sitemap.xml: 없는 쪽 ${u}`); continue; } const m = modOf(read(p)); if (m !== d) bad.push(`sitemap.xml: ${u} lastmod ${d} ≠ 쪽 dateModified ${m}`); }

// 6 PR: 화면 글이 바뀌었는데 날짜를 안 바꾼 쪽
let changed = 0;
if (BASE) {
  for (const p of PAGES) {
    let old; try { old = execFileSync('git', ['show', `${BASE}:${p}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }); } catch { continue; }
    const h = read(p); if (text(old) === text(h)) continue; changed++;
    const a = modOf(old), b = modOf(h);
    // 같은 날 두 번째로 고친 쪽: 기준(main)에 이미 오늘 날짜가 있으면 더 올릴 수 없으므로 '오늘과 같음'은 통과 (KST)
    const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    // 기준(main) 날짜가 미래(오늘보다 뒤)로 잘못 적혀 있었으면, 오늘 날짜로 바로잡는 것은 통과 (12/7 /custom/ 12-08 오기)
    if (a && b && !(a > today && b === today) && (b < a || (b === a && b !== today))) bad.push(`${p}: 화면 글이 바뀌었는데 dateModified 가 그대로(${b}) — 원고 modified 또는 쪽 안 날짜를 고친 날로`);
  }
}

console.log(`검색 노출 관문: 쪽 ${PAGES.length}개 · 사이트맵 ${ent.length}곳 · 설명 최장 ${Math.max(...rows.map(r => r[1]))}자${BASE ? ` · ${BASE} 대비 글이 바뀐 쪽 ${changed}개` : ''}`);
if (process.argv.includes('--list')) for (const [p, n, t] of rows) console.log(`  ${String(n).padStart(3)}자  ${p}  ${t}`);
for (const b of bad) console.log('✗ ' + b);
console.log(bad.length ? `걸린 것 ${bad.length}개` : '모두 통과');
process.exit(bad.length ? 1 : 0);
