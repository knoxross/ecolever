// tools/build_guides.py 와 같은 결과를 python 없이 만듭니다 (총괄 12/14: 이 PC에 python 이 없어 CI 빌드와 어긋남).
// 쪽 머리·바닥(HEAD·FOOT)·용도별 안내(USES)·llms.txt 줄은 build_guides.py 에서 그대로 읽습니다 — 글·틀은 그 파일 한 곳만 고치면 됩니다.
// 실행: node tools/build_guides.mjs   (결과가 python 판과 같은지: node tools/build_guides.mjs && git diff --exit-code -- guide sitemap.xml llms.txt)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://www.ecolever.co.kr';
const SRC = path.join(ROOT, 'guides-src'), OUT = path.join(ROOT, 'guide');
const read = f => fs.readFileSync(f, 'utf8').replace(/\r\n?/g, '\n');
const PY = read(path.join(ROOT, 'tools', 'build_guides.py'));

// --- build_guides.py 에서 틀 읽기 ---
const pyBlock = name => {
  const m = PY.match(new RegExp('^' + name + ' = """([\\s\\S]*?)"""', 'm'));
  if (!m) throw new Error(`build_guides.py 에 ${name} 이 없습니다`);
  return m[1];
};
// python format 문자열: {{ }} → { }, '\\' → '\'
const unFormat = s => s.replace(/\{\{/g, '\u0000').replace(/\}\}/g, '\u0001').replace(/\\\\/g, '\\');
const HEAD = unFormat(pyBlock('HEAD'));
const G_FIRST = pyBlock('G_FIRST');
const FOOT = pyBlock('FOOT').replace(/\\\\/g, '\\');
const fill = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => { if (!(k in v)) throw new Error('틀 칸 ' + k); return v[k]; }).replace(/\u0000/g, '{').replace(/\u0001/g, '}');
const pyStr = lit => {   // "..." 또는 f"..." 한 개
  const f = lit.startsWith('f');
  let s = JSON.parse(f ? lit.slice(1) : lit);
  if (f) s = s.replace(/\{SITE\}/g, SITE);
  return s;
};
const USES = (() => {
  const m = PY.match(/^USES = \[\n([\s\S]*?)\n\]/m);
  return [...m[1].matchAll(/\(("(?:[^"\\]|\\.)*"), ("(?:[^"\\]|\\.)*"), ("(?:[^"\\]|\\.)*")\)/g)].map(x => [pyStr(x[1]), pyStr(x[2]), pyStr(x[3])]);
})();
const LLMS_HEAD = (() => {
  const m = PY.match(/llms = \[([\s\S]*?)"## 용도별 안내"\]/);
  return [...m[1].matchAll(/f?"(?:[^"\\]|\\.)*"/g)].map(x => pyStr(x[0])).concat(['## 용도별 안내']);
})();
const GBOX_FACTS = '  <p>원단 면 85.2% · 황마 10.9% · 레이온 3.9%(FITI 시험성적서) · 최소주문 50개 (로고 인쇄 10,000개부터) · 제품 사진·시험성적서 바로 제공 · 여성기업 확인서 · 견적서·세금계산서 발행</p>\n';
if (!FOOT.includes(GBOX_FACTS)) throw new Error('FOOT 에 사실 한 줄이 없습니다');
const FOOT_INDEX = FOOT.replace(GBOX_FACTS, '').replace('<aside class="g-box">', '<aside class="g-box g-box-short">');

// --- python 과 같게 ---
const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');   // html.escape
const pyjson = o => {   // json.dumps(o, ensure_ascii=False): 구분자 ', ' · ': '
  if (Array.isArray(o)) return '[' + o.map(pyjson).join(', ') + ']';
  if (o && typeof o === 'object') return '{' + Object.entries(o).map(([k, v]) => JSON.stringify(k) + ': ' + pyjson(v)).join(', ') + '}';
  return JSON.stringify(o);
};
const ldjson = o => '<script type="application/ld+json">' + pyjson(o) + '</script>';
const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[(.+?)\]\((https?:\/\/[^)\s]+|\/[^)\s]*|#[^)\s]*)\)/g, '<a href="$2">$1</a>');
const md = body => {
  const out = [], para = [], lst = [];
  const flush = () => {
    if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para.length = 0; }
    if (lst.length) { out.push('<ul>' + lst.map(x => '<li>' + inline(x) + '</li>').join('') + '</ul>'); lst.length = 0; }
  };
  for (const line of body.split('\n')) {
    const s = line.trim();
    if (!s) flush();
    else if (s.startsWith('### ')) { flush(); out.push('<h3>' + inline(s.slice(4)) + '</h3>'); }
    else if (s.startsWith('## ')) { flush(); out.push('<h2>' + inline(s.slice(3)) + '</h2>'); }
    else if (s.startsWith('- ')) { if (para.length) flush(); lst.push(s.slice(2)); }
    else { if (lst.length) flush(); para.push(s); }
  }
  flush();
  return out.join('\n');
};
const parse = file => {
  const txt = read(file), i = txt.indexOf('\n---\n');
  const head = i < 0 ? txt : txt.slice(0, i), body = i < 0 ? '' : txt.slice(i + 5);
  const meta = {};
  for (const l of head.split('\n')) if (l.includes(':')) { const j = l.indexOf(':'); meta[l.slice(0, j).trim()] = l.slice(j + 1).trim(); }
  meta.slug = path.basename(file, '.md'); meta.body = body;
  if (!('seotitle' in meta)) meta.seotitle = meta.title;
  if (!('modified' in meta)) meta.modified = meta.date ?? '';
  return meta;
};
const DATE_RE = /"date(Published|Modified)": ?"(\d{4}-\d\d-\d\d)"/g;
const pageDates = f => { const d = {}; for (const m of read(f).matchAll(DATE_RE)) d[m[1]] = m[2]; return [d.Published, d.Modified]; };
const write = (f, s) => fs.writeFileSync(f, s, 'utf8');

fs.mkdirSync(OUT, { recursive: true });
const posts = fs.readdirSync(SRC).filter(f => f.endsWith('.md')).sort().reverse().map(f => parse(path.join(SRC, f)))
  .sort((a, b) => ((b.date ?? '') > (a.date ?? '') ? 1 : (b.date ?? '') < (a.date ?? '') ? -1 : 0));   // 같은 날짜는 파일 이름 거꾸로
for (const m of posts) {
  const url = `${SITE}/guide/${m.slug}.html`;
  const ld = ldjson({ '@context': 'https://schema.org', '@type': 'Article', headline: m.title, description: m.description, datePublished: m.date, dateModified: m.modified,
    inLanguage: 'ko', mainEntityOfPage: url, image: `${SITE}/imgs/product-1color.jpg`,
    author: { '@type': 'Organization', name: '(주)알앤케이그린월드' },
    publisher: { '@type': 'Organization', name: '(주)알앤케이그린월드', logo: { '@type': 'ImageObject', url: `${SITE}/imgs/logo.png` } } });
  let page = fill(HEAD, { doctitle: esc(m.seotitle), desc: esc(m.description), url, ogtype: 'article', site: SITE, ld });
  page += `<p class="g-crumb"><a href="/guide/">구매 가이드</a> · ${m.date}</p>\n<article class="g-art">\n<h1>${esc(m.title)}</h1>\n<p class="g-lead">${esc(m.description)}</p>\n${G_FIRST}\n${md(m.body)}\n</article>` + FOOT;
  write(path.join(OUT, `${m.slug}.html`), page);
}
const items = USES.map(([u, t, d]) => `<li><a href="/guide/${u}.html"><b>${esc(t)}</b><span>${esc(d)}</span></a></li>`).join('\n') + '\n' + posts.map(m => `<li><a href="/guide/${m.slug}.html"><b>${esc(m.title)}</b><span>${esc(m.description)}</span></a></li>`).join('\n');
const statik = Object.fromEntries(['faq', ...USES.map(x => x[0])].map(u => [u, pageDates(path.join(OUT, `${u}.html`))]));
for (const [u, [pub, mod]] of Object.entries(statik)) if (!pub || !mod) throw new Error(`guide/${u}.html 에 Article datePublished·dateModified 가 없습니다`);
const homeMod = pageDates(path.join(ROOT, 'index.html'))[1], customMod = pageDates(path.join(ROOT, 'custom', 'index.html'))[1];
if (!customMod) throw new Error('custom/index.html 에 dateModified(WebPage 구조화 데이터)가 없습니다');
if (!homeMod) throw new Error('index.html 에 dateModified(WebPage 구조화 데이터)가 없습니다');
const idxMod = [...posts.map(m => m.modified), ...Object.values(statik).map(x => x[1])].reduce((a, b) => (b > a ? b : a));
const idxDesc = '에코백 단체 주문 전에 볼 가이드 모음. 송년회 기념품, 공공기관·학교·기업 행사, 로고 인쇄, 견적·서류, 납기 역산까지 담당자가 묻는 질문에 답합니다.';
if (!PY.includes(idxDesc)) throw new Error('가이드 목록 설명이 build_guides.py 와 다릅니다');
const idxLd = ldjson({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: '에코백 대량 구매 가이드', description: idxDesc,
  url: `${SITE}/guide/`, inLanguage: 'ko', dateModified: idxMod, publisher: { '@type': 'Organization', name: '(주)알앤케이그린월드' } });
let idx = fill(HEAD, { doctitle: '에코백 단체 주문·대량 구매 가이드', desc: idxDesc, url: `${SITE}/guide/`, ogtype: 'website', site: SITE, ld: idxLd });
idx += `<p class="g-crumb"><a href="/">에코레버</a> · 구매 가이드</p>\n<article class="g-art">\n<h1>에코백 대량 구매 가이드</h1>\n<p class="g-lead">발주 담당자가 실제로 묻는 질문에 답합니다.</p>\n${G_FIRST}\n<ul class="g-list">\n${items}\n</ul>\n</article>` + FOOT_INDEX;
write(path.join(OUT, 'index.html'), idx);

const urls = [[`${SITE}/`, homeMod, '1.0'], [`${SITE}/custom/`, customMod, '0.9'], [`${SITE}/guide/`, idxMod, '0.8'], [`${SITE}/guide/faq.html`, statik.faq[1], '0.8'],
  ...USES.map(([u]) => [`${SITE}/guide/${u}.html`, statik[u][1], '0.8']), ...posts.map(m => [`${SITE}/guide/${m.slug}.html`, m.modified, '0.7'])];
write(path.join(ROOT, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map(([u, d, p]) => `  <url><loc>${u}</loc><lastmod>${d}</lastmod><priority>${p}</priority></url>\n`).join('') + '</urlset>\n');

const llms = [...LLMS_HEAD, ...USES.map(([u, t, d]) => `- [${t}](${SITE}/guide/${u}.html): ${d}`), '', '## 구매 가이드', ...posts.map(m => `- [${m.title}](${SITE}/guide/${m.slug}.html): ${m.description}`)];
write(path.join(ROOT, 'llms.txt'), llms.join('\n') + '\n');
console.log(`built ${posts.length} guides`);
