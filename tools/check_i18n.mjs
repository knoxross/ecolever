// 언어 빠짐 검사 (2026-11-29). 사용: node tools/check_i18n.mjs        (검사)
//                                  node tools/check_i18n.mjs --list  (찾은 한국어 열쇠 목록)
// 소스의 한국어를 뽑아 js/i18n.{en,zh,ja}.json 에 없으면 실패합니다. 번역하지 않는 것은 tools/i18n-exceptions.json 에 이유와 함께 적습니다.
import { readFileSync, readdirSync } from 'node:fs';
const ROOT = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, ROOT), 'utf8');
const PAGES = ['index.html', ...readdirSync(new URL('guide/', ROOT)).filter(f => f.endsWith('.html')).sort().map(f => 'guide/' + f)];   // 안내 글은 새로 생겨도 자동으로 검사
// 번역의 번호 순서가 한국어와 다르면 {1}{2} 를 씁니다(순서는 사람이 확인)
const SCRIPTS = ['js/main.js', 'js/i18n.js'];
const LANGS = ['en', 'zh', 'ja'];
const HANGUL = /[ㄱ-ㆎ가-힣]/;
const NUM = /\d+(?:[.,]\d+)*/g;
const norm = s => s.replace(/\s+/g, ' ').trim().replace(NUM, '#');
const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\u00a0').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const ATTRS = ['alt', 'aria-label', 'placeholder', 'title', 'data-caption', 'data-title'];
const found = new Map();  // 열쇠 → 나온 곳
const add = (raw, where) => { if (!HANGUL.test(raw)) return; const k = norm(raw); if (!found.has(k)) found.set(k, where); };

// 주석을 빼고 따옴표 글자만 꺼냄(정규식 안 따옴표는 이 저장소에 없음)
function jsStrings(src, where) {
  let i = 0;
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && d === '*') { i = src.indexOf('*/', i) + 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1, out = '';
      while (j < src.length && src[j] !== c) { if (src.charCodeAt(j) === 92) { out += src[j + 1] === 'n' ? '\n' : src[j + 1]; j += 2; } else out += src[j++]; }
      for (const part of out.split(/<[^>]*>/)) add(decode(part), where);
      i = j + 1; continue;
    }
    i++;
  }
}
for (const p of PAGES) {
  const html = read(p).replace(/<!--[\s\S]*?-->/g, '');
  const re = /<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  for (const m of html.matchAll(re)) if (m[1].toLowerCase() === 'script' && !/ld\+json/.test(m[2])) jsStrings(m[3], p + ' <script>');
  const body = html.replace(re, '');           // JSON-LD·스타일은 화면에 안 보임
  for (const m of body.matchAll(/<(\w+)((?:\s+[^\s=>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/g)) {
    if (m[1] === 'meta') { const n = /name="description"/.test(m[2]) && /content="([^"]*)"/.exec(m[2]); if (n) add(decode(n[1]), p + ' description'); continue; }
    for (const a of m[2].matchAll(/([\w-]+)="([^"]*)"/g)) if (ATTRS.includes(a[1])) add(decode(a[2]), p + ' @' + a[1]);
  }
  for (const t of body.split(/<[^>]*>/)) add(decode(t), p);
}
for (const s of SCRIPTS) jsStrings(read(s), s);

const exc = JSON.parse(read('tools/i18n-exceptions.json'));
const errors = [];
for (const [k, why] of Object.entries(exc)) { if (!why || why.length < 5) errors.push(`예외에 이유가 없음: ${k}`); if (!found.has(k)) errors.push(`쓰지 않는 예외: ${k}`); }
if (process.argv.includes('--list')) { for (const [k, w] of found) if (!exc[k]) console.log(JSON.stringify(k) + '\t' + w); process.exit(0); }
const BAN = /biodegrad|compostab|100\s?% (natural|cotton|eco)|\b(shipping|delivery|deliver|courier|free sample)|生分解|100\s?%天然|(?:送料|配送|运费|发货|出荷)|best[- ]?quality/i;
for (const L of LANGS) {
  const d = JSON.parse(read(`js/i18n.${L}.json`));
  for (const [k, w] of found) {
    if (exc[k]) continue;
    if (!(k in d) || d[k] === '') errors.push(`[${L}] 빠짐: ${JSON.stringify(k)}  (${w})`);
  }
  for (const [k, v] of Object.entries(d)) {
    if (!found.has(k)) { errors.push(`[${L}] 소스에 없는 열쇠: ${JSON.stringify(k)}`); continue; }
    const n = (k.match(/#/g) || []).length, seq = (v.match(/#/g) || []).length, idx = new Set([...v.matchAll(/\{(\d+)\}/g)].map(m => +m[1]));
    if (idx.size ? (seq || idx.size !== n || [...idx].some(x => x < 1 || x > n)) : seq !== n) errors.push(`[${L}] 숫자 자리 수가 다름: ${JSON.stringify(k)} → ${JSON.stringify(v)}`);
    if (HANGUL.test(v)) errors.push(`[${L}] 번역에 한국어가 남음: ${JSON.stringify(v)}`);
    if (BAN.test(v)) errors.push(`[${L}] 쓰지 않는 말: ${JSON.stringify(v)}`);
  }
}
if (errors.length) { console.error(errors.join('\n')); console.error(`\n언어 검사 실패: ${errors.length}건`); process.exit(1); }
console.log(`언어 검사 통과: 열쇠 ${found.size - Object.keys(exc).length}개 × ${LANGS.length}개 언어, 예외 ${Object.keys(exc).length}개`);
