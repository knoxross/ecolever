/* 여백·배치 관문 (2026-12-02, 규칙: RNK 공유 '여백·배치-규칙-2026-12-02.md')
 * 브라우저 개발자 도구나 점검 스크립트에서 페이지 안에 넣어 부릅니다: ecoSpaceCheck() → { gaps, bad, cards }
 * - 단원(main > section) 안: 맨 위 단계 덩어리끼리, 단원 제목 → 첫 내용, 격자 칸 사이 = '1' (375 12px · 1280 16px, ±2)
 * - 단원 사이: 띠(배경·선)가 없으면 내용 끝 → 다음 내용 시작 = '2' (24 · 32), 띠가 있으면 내용 ↔ 띠 = '1'
 * - 카드 모양: 같은 이름의 카드는 자식 순서·제목 글자 크기·너비가 같아야 함(같은 줄 안)
 */
window.ecoSpaceCheck = function () {
  const W = innerWidth, G1 = W >= 761 ? 16 : 12, G2 = W >= 761 ? 32 : 24, TOL = 2;
  const cs = e => getComputedStyle(e);
  const vis = e => { const s = cs(e), r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && s.position !== 'absolute' && s.position !== 'fixed' && r.height > 1 && r.width > 1; };
  const name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '');
  const box = e => { const r = e.getBoundingClientRect(); return { t: r.top + scrollY, b: r.bottom + scrollY, l: r.left, r: r.right }; };
  const band = e => { const s = cs(e); return s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== cs(document.body).backgroundColor || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0; };
  // 껍데기(배경·선·안쪽 여백 없는 묶음)는 벗겨서 실제 덩어리를 찾음
  const plain = e => { const s = cs(e); return !band(e) && !parseFloat(s.paddingTop) && !parseFloat(s.paddingBottom) && s.display === 'block' && e.children.length > 0 && !/^(P|H\d|UL|OL|A|BUTTON|FORM|TABLE|IMG|VIDEO|FIGURE|DETAILS)$/.test(e.tagName); };
  const blocks = root => { let k = [...root.children].filter(vis); while (k.length === 1 && plain(k[0])) k = [...k[0].children].filter(vis); return k; };
  const gaps = [], bad = [];
  const want = (where, a, b, gap, exp) => { const ok = Math.abs(gap - exp) <= TOL; gaps.push({ where, a, b, gap: Math.round(gap), exp, ok }); if (!ok) bad.push(`${where}: ${a} → ${b} = ${Math.round(gap)}px (기준 ${exp})`); };
  const secs = [...document.querySelectorAll('main > section, main > div > section')].filter(vis);
  const content = s => { const own = [...s.children].filter(vis); return own.length === 1 ? blocks(own[0]) : blocks(s); };
  secs.forEach((s, i) => {
    const k = content(s), sn = name(s);
    if (s.querySelector(':scope > .hero2-media')) { /* 첫 화면 사진과 그 아래 단추 줄은 한 덩어리(붙임) */ }
    for (let j = 1; j < k.length; j++) {
      const a = box(k[j - 1]), b = box(k[j]);
      if (b.t >= a.b - 1 && !/hero2-media/.test(k[j - 1].className)) want(sn, name(k[j - 1]), name(k[j]), b.t - a.b, G1);
    }
    // 격자·줄 칸 사이
    k.forEach(g => { const d = cs(g).display; if (!/grid|flex/.test(d)) return; const it = [...g.children].filter(vis); if (it.length < 2 || new Set(it.map(e => e.tagName)).size > 1) return; /* 같은 종류가 늘어선 줄만 */
      const rows = [...new Set(it.map(e => Math.round(box(e).t)))].sort((x, y) => x - y);
      for (let r = 1; r < rows.length; r++) { const prevB = Math.max(...it.filter(e => Math.round(box(e).t) === rows[r - 1]).map(e => box(e).b)); want(sn, name(g) + ' 줄', '다음 줄', rows[r] - prevB, G1); }
      const row0 = it.filter(e => Math.round(box(e).t) === rows[0]).sort((x, y) => box(x).l - box(y).l);
      for (let c = 1; c < row0.length; c++) want(sn, name(g) + ' 칸', '옆 칸', box(row0[c]).l - box(row0[c - 1]).r, G1);
    });
    // 단원 사이
    const nx = secs[i + 1]; if (!nx || !k.length) return; const n = content(nx); if (!n.length) return;
    const last = box(k[k.length - 1]), first = box(n[0]);
    if (s.id === 'top') return; /* 첫 화면 단추 줄은 자기 안쪽 여백이 띠 역할 */
    if (band(s) || band(nx)) { want('단원 사이(띠)', sn + ' 끝', '띠', (band(s) ? box(s).b : box(nx).t) - last.b, G1); want('단원 사이(띠)', '띠', name(nx) + ' 처음', first.t - (band(nx) ? box(nx).t : box(s).b), G1); }
    else want('단원 사이', sn + ' 끝', name(nx) + ' 처음', first.t - last.b, G2);
  });
  // 안내 글(article.g-art): 제목 위 2 · 제목 아래 1 · 글끼리 1
  document.querySelectorAll('main .g-art, main.g-main').forEach(art => {
    const k = [...art.children].filter(vis);
    for (let j = 1; j < k.length; j++) { const a = box(k[j - 1]), b = box(k[j]); if (b.t < a.b - 1 || b.l >= a.r) continue;
      const exp = /^H2$/.test(k[j].tagName) || k[j].classList.contains('g-box') ? G2 : k[j].tagName === 'H3' ? G2 : G1;
      want('안내 글', name(k[j - 1]), name(k[j]), b.t - a.b, exp); }
    art.querySelectorAll('.g-list').forEach(g => { const it = [...g.children].filter(vis); for (let j = 1; j < it.length; j++) { const a = box(it[j - 1]), b = box(it[j]); if (b.t > a.t + 2) want('안내 목록', '줄', '다음 줄', b.t - a.b, G1); else want('안내 목록', '칸', '옆 칸', b.l - a.r, G1); } });
  });
  // 카드 모양: 같은 이름 카드끼리 비교
  const cards = {}, mixed = [];
  document.querySelectorAll('main [class*="card"], main li[class], main .guide-card, main .tile').forEach(e => { if (!vis(e)) return; const k = e.className.split(' ')[0]; const h = e.querySelector('h3,h4,b,strong'); const sig = [...e.children].filter(vis).map(c => /^(IMG|VIDEO|PICTURE)$/.test(c.tagName) ? '사진' : c.tagName.toLowerCase()).join('>'); (cards[k] = cards[k] || []).push({ sig, fs: h ? cs(h).fontSize : '-', w: Math.round(e.getBoundingClientRect().width), t: Math.round(box(e).t) }); });
  for (const k in cards) { const a = cards[k]; const sigs = new Set(a.map(x => x.sig)), fss = new Set(a.map(x => x.fs)); const rowW = {}; a.forEach(x => (rowW[x.t] = rowW[x.t] || new Set()).add(x.w)); const wMix = Object.values(rowW).some(s => s.size > 1);
    if (sigs.size > 1 || fss.size > 1 || wMix) mixed.push(`${k}: ${sigs.size > 1 ? '순서 ' + sigs.size + '가지 ' : ''}${fss.size > 1 ? '제목 크기 ' + [...fss].join('/') + ' ' : ''}${wMix ? '같은 줄 너비 다름' : ''}`.trim()); }
  return { width: W, G1, G2, total: gaps.length, bad, mixed };
};
