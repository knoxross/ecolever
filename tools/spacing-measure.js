// 여백 실측(대표님 12/4 "여백만 넓게 하면 핸드폰 한눈에 안 들어오잖아"): 페이지 안에서 실행하는 함수.
// 글·그림·입력칸·선이 하나도 없는 세로 구간(빈칸)을 찾습니다. 화면에 붙어 다니는 것(position:fixed)은 뺍니다.
// tools/check_spacing.mjs(자동 검사)와 손으로 재는 곳에서 같이 씁니다.
function ecoSpacingMeasure(LIMIT) {
  LIMIT = LIMIT || 40;
  const W = document.documentElement.clientWidth, Y = window.scrollY;
  const cache = new Map();
  const shown = el => {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      if (cache.has(e)) { if (!cache.get(e)) return false; continue; }
      const s = getComputedStyle(e);
      const ok = s.display !== 'none' && s.visibility !== 'hidden' && s.position !== 'fixed' && !e.hidden;
      cache.set(e, ok); if (!ok) return false;
    }
    return true;
  };
  const iv = [];
  const push = (r, el) => { if (r.height <= 0 || r.width <= 0 || r.right <= 0 || r.left >= W) return; iv.push([r.top + Y, r.bottom + Y, el]); };
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => /\S/.test(n.nodeValue) ? 1 : 2 });
  const rg = document.createRange();
  for (let n; (n = tw.nextNode());) {
    const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(p.tagName) || !shown(p)) continue;
    rg.selectNodeContents(n); for (const r of rg.getClientRects()) push(r, p);
  }
  for (const el of document.body.querySelectorAll('img,svg,video,canvas,iframe,picture,input:not([type=hidden]),select,textarea,button,hr')) {
    if (el.closest('svg') !== el && el.tagName.toLowerCase() !== 'svg' && el.closest('svg')) continue;
    if (shown(el)) push(el.getBoundingClientRect(), el);
  }
  // 눈에 보이는 면과 선도 '빈칸'이 아님: 단추·칩처럼 작은 색면(64px 이하)은 통째로, 큰 상자는 위·아래 테두리 선만 셉니다
  const clear = c => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  for (const el of document.body.querySelectorAll('*')) {
    if (!shown(el)) continue;
    const s = getComputedStyle(el), r = el.getBoundingClientRect(); if (!r.height || !r.width) continue;
    const fill = !clear(s.backgroundColor) || s.backgroundImage !== 'none';
    const bt = s.borderTopStyle !== 'none' ? parseFloat(s.borderTopWidth) : 0, bb = s.borderBottomStyle !== 'none' ? parseFloat(s.borderBottomWidth) : 0;
    if ((fill || bt || bb) && r.height <= 64 && el !== document.body) { push(r, el); continue; }
    if (bt) push({ top: r.top, bottom: r.top + bt, height: bt, width: r.width, left: r.left, right: r.right }, el);
    if (bb) push({ top: r.bottom - bb, bottom: r.bottom, height: bb, width: r.width, left: r.left, right: r.right }, el);
  }
  iv.sort((a, b) => a[0] - b[0]);
  const gaps = []; let end = iv.length ? iv[0][1] : 0, last = iv.length ? iv[0][2] : null;
  for (const [t, b, el] of iv) {
    if (t - end > LIMIT) {
      const lab = e => { if (!e) return ''; const s = e.closest('section[id],footer,header,main,aside,nav,form,[id]'); return (s ? s.tagName.toLowerCase() + (s.id ? '#' + s.id : '') + ' ' : '') + (e.textContent || e.getAttribute('alt') || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 24); };
      gaps.push({ y: Math.round(end), h: Math.round(t - end), after: lab(last), before: lab(el) });
    }
    if (b > end) { end = b; last = el; }
  }
  const ft = document.querySelector('footer');
  return { width: W, total: document.documentElement.scrollHeight, footer: ft ? Math.round(ft.getBoundingClientRect().height) : 0, over: gaps.length, gaps };
}
if (typeof module !== 'undefined') module.exports = ecoSpacingMeasure;
