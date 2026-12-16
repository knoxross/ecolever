// 사진 사용 횟수(대표님 12/15 "맨날 있는 사진만 우려먹냐"): 한 사진은 게시·대기 편을 다 합쳐 최대 2편.
// 같은 사진은 파일 이름이 달라도(복사본) 내용 해시로 하나로 셉니다.
// 세는 범위: promo/jobs/*/spec.json(같은 편의 옛 판 s1 · s1-v2 는 마지막 판 하나만) + promo/photo-usage-extra.json(다른 도구로 만든 옛 게시 편)
// 사용: node tools/photo-usage.js [--max 2]        → 표 출력, 넘친 사진이 있으면 끝 코드 3
//       require('./photo-usage.js').checkSpec(spec, specDir, slug) → { result:'통과'|'실패', note }
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const JOBS = path.join(ROOT, 'promo', 'jobs');
const EXTRA = path.join(ROOT, 'promo', 'photo-usage-extra.json');
const MAX = 2;
const MEDIA = /\.(jpe?g|png|webp|mp4|mov|m4v|webm)$/i;

const hashCache = new Map();
function hashOf(file) {
  if (hashCache.has(file)) return hashCache.get(file);
  let h = null;
  try { h = crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 12); } catch (e) { h = null; }
  hashCache.set(file, h); return h;
}
// 장면에서 쓰는 사진·영상 경로(브랜드 시작·끝 화면은 장면이 아니라 세지 않음)
function mediaOf(spec, dir) {
  const out = [];
  for (const s of spec.scenes || []) {
    if (!s || typeof s !== 'object') continue;
    for (const k of ['image', 'video', 'photo', 'clip']) {
      const v = s[k]; if (typeof v !== 'string' || !MEDIA.test(v)) continue;
      out.push(path.resolve(dir, v));
    }
  }
  return out;
}
const baseOf = slug => slug.replace(/-v\d+[a-z]*$/i, '');
const verOf = slug => { const m = slug.match(/-v(\d+)[a-z]*$/i); return m ? +m[1] : 1; };

// 편마다 { ep, brand, hashes:Set, names:Map(hash→파일 이름) }
function episodes(brand) {
  const best = new Map();
  for (const d of fs.existsSync(JOBS) ? fs.readdirSync(JOBS) : []) {
    const f = path.join(JOBS, d, 'spec.json'); if (!fs.existsSync(f)) continue;
    let spec; try { spec = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { continue; }
    if (brand && spec.brand && spec.brand !== brand) continue;
    const b = baseOf(d), cur = best.get(b);
    if (!cur || verOf(d) > verOf(cur.ep)) best.set(b, { ep: d, spec, dir: path.dirname(f) });
  }
  const eps = [];
  for (const { ep, spec, dir } of best.values()) {
    const names = new Map();
    for (const m of mediaOf(spec, dir)) { const h = hashOf(m); if (h) names.set(h, path.basename(m)); }
    eps.push({ ep, base: baseOf(ep), names });
  }
  if (fs.existsSync(EXTRA)) {
    const ex = JSON.parse(fs.readFileSync(EXTRA, 'utf8'));
    for (const e of ex.episodes || []) {
      if (brand && e.brand && e.brand !== brand) continue;
      const names = new Map();
      for (const p of e.files || []) { const abs = path.resolve(ROOT, p); const h = hashOf(abs); if (h) names.set(h, path.basename(abs)); else console.error(`⚠️ 사진 사용 장부: ${e.ep} 파일 없음 ${p}`); }
      eps.push({ ep: e.ep, base: e.ep, names });
    }
  }
  return eps;
}
// 쓰지 않기 목록: { files:[경로], why } — AI 사진·너무 많이 쓴 사진
function banned(brand) {
  const m = new Map();
  if (!fs.existsSync(EXTRA)) return m;
  for (const b of JSON.parse(fs.readFileSync(EXTRA, 'utf8')).banned || []) {
    if (brand && b.brand && b.brand !== brand) continue;
    for (const p of b.files || []) { const h = hashOf(path.resolve(ROOT, p)); if (h) m.set(h, b.why || '금지'); }
  }
  return m;
}
function table(brand) {
  const use = new Map();
  for (const e of episodes(brand)) for (const [h, n] of e.names) {
    if (!use.has(h)) use.set(h, { name: n, eps: [] });
    use.get(h).eps.push(e.ep);
  }
  return [...use.values()].sort((a, b) => b.eps.length - a.eps.length);
}
// 이 편(spec)을 더하면 넘치는 사진이 있는지: 같은 편의 옛 판은 빼고 셈
function checkSpec(spec, dir, slug, max = MAX) {
  const me = baseOf(slug || '');
  const others = episodes(spec.brand).filter(e => e.base !== me);
  const over = [], ban = banned(spec.brand);
  for (const m of mediaOf(spec, dir)) {
    const h = hashOf(m); if (!h) continue;
    if (ban.has(h)) { over.push(`${path.basename(m)} 쓰지 않기 목록(${ban.get(h)})`); continue; }
    const used = others.filter(e => e.names.has(h)).map(e => e.ep);
    if (used.length + 1 > max) over.push(`${path.basename(m)} ${used.length + 1}편째(${used.slice(0, 3).join('·')}${used.length > 3 ? '…' : ''})`);
  }
  return over.length ? { result: '실패', note: `한 사진 최대 ${max}편 넘음: ${over.join(' / ')}` } : { result: '통과', note: `모든 사진 ${max}편 안쪽` };
}
module.exports = { checkSpec, table, episodes, MAX };

if (require.main === module) {
  const a = process.argv.slice(2), mi = a.indexOf('--max'), max = mi >= 0 ? +a[mi + 1] : MAX;
  const bi = a.indexOf('--brand'), brand = bi >= 0 ? a[bi + 1] : 'ecolever';
  const t = table(brand); let bad = 0;
  for (const r of t) { const ok = r.eps.length <= max; if (!ok) bad++; console.log(`${ok ? '○' : '×'} ${r.eps.length}편  ${r.name}  — ${r.eps.join(', ')}`); }
  console.log(`\n사진 ${t.length}장 · ${max}편 넘는 사진 ${bad}장 (기준: 한 사진 최대 ${max}편)`);
  process.exit(bad ? 3 : 0);
}
