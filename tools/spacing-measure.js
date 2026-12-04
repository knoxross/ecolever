// 여백 실측(대표님 12/4: "여백은 난잡한 글씨가 한눈에 들어오게 하는 효과가 있어. 각 챕터별로 규칙성 있는 여백을 줘야 글을 읽기가 편한 거야")
// 페이지 안에서 실행하는 함수. tools/check_spacing.mjs(자동 검사)와 손으로 재는 곳에서 같이 씁니다.
// 간격 단계표(휴대폰): 4·8·12·16·24·48. 챕터 경계 48, 제목→본문 12, 문단 16, 카드 사이 12, 카드 안쪽 16.
// 재는 것은 '눈에 보이는 것' 사이의 거리입니다: 글자 줄, 그림·입력칸·단추, 그리고 색면·테두리가 있는 상자의 위·아래 가장자리.
// 관문 세 가지:
//   ① 같은 층위 간격이 들쭉날쭉(±4px 넘게 차이)한 곳 0  — 챕터 경계끼리, 한 묶음 안의 형제 덩어리끼리
//   ② 챕터 경계가 아닌데 40px 넘게 비어 있는 곳 0
//   ③ 덩어리끼리 8px 미만으로 붙은 곳 0
function ecoSpacingMeasure(o) {
  o = Object.assign({ gap: 40, chapter: 48, tol: 4, min: 8, footer: 320 }, o || {});
  const CHAPTERS = 'main > section, main > .see, .g-main > .g-art, .g-main > .g-box, footer.site-footer';
  // 나타나기 효과(.reveal-init: 아래에서 떠오름)가 끝난 모습으로 잽니다
  if (!document.getElementById('eco-spacing-still')) { const st = document.createElement('style'); st.id = 'eco-spacing-still'; st.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}.reveal-init,.reveal-in{transform:none!important;opacity:1!important}html{scroll-behavior:auto!important}'; document.head.appendChild(st); }
  window.scrollTo(0, 0);   /* 머리줄(sticky)은 맨 위에서만 제자리: 맨 위에서 잽니다 */
  const W = document.documentElement.clientWidth, Y = window.scrollY, R = Math.round;
  const cache = new Map();
  const shown = el => {
    if (el.closest('details:not([open]) > :not(summary)')) return false;   // 닫힌 접기 상자 안 글은 화면에 없음
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      if (cache.has(e)) { if (!cache.get(e)) return false; continue; }
      const s = getComputedStyle(e);
      const ok = s.display !== 'none' && s.visibility !== 'hidden' && s.position !== 'fixed' && !e.hidden && !(s.position === 'absolute' && /^(-|0)/.test(s.clip || '') && e.offsetWidth <= 1);
      cache.set(e, ok); if (!ok) return false;
    }
    return true;
  };
  const clear = c => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  // 잉크(눈에 보이는 것) 목록: [위, 아래, 요소, 가장자리인가]
  const ink = [];
  const push = (t, b, el, edge) => { if (b - t <= 0) return; ink.push([t + Y, b + Y, el, edge]); };
  const okR = r => r.height > 0 && r.width > 0 && r.right > 0 && r.left < W;
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => /\S/.test(n.nodeValue) ? 1 : 2 });
  const rg = document.createRange();
  for (let n; (n = tw.nextNode());) {
    const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(p.tagName) || !shown(p)) continue;
    rg.selectNodeContents(n);
    const ps = getComputedStyle(p), lh = ps.lineHeight === 'normal' ? parseFloat(ps.fontSize) * 1.2 : parseFloat(ps.lineHeight);
    for (const r of rg.getClientRects()) if (okR(r)) { const e = Math.max(0, (lh - r.height) / 2); push(r.top - e, r.bottom + e, p, false); }   /* 글자는 줄 상자(line-height) 기준: CSS 값과 잰 값이 같게 */
  }
  for (const el of document.body.querySelectorAll('*')) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect(); if (!okR(r)) continue;
    const tag = el.tagName;
    if (/^(IMG|VIDEO|CANVAS|IFRAME|PICTURE|INPUT|SELECT|TEXTAREA|BUTTON|HR)$/.test(tag) || (tag === 'svg' && !el.parentElement.closest('svg'))) { if (!(tag === 'INPUT' && el.type === 'hidden')) push(r.top, r.bottom, el, false); continue; }
    const s = getComputedStyle(el);
    const fill = !clear(s.backgroundColor) || s.backgroundImage !== 'none';
    const bt = s.borderTopStyle !== 'none' ? parseFloat(s.borderTopWidth) : 0, bb = s.borderBottomStyle !== 'none' ? parseFloat(s.borderBottomWidth) : 0;
    const side = (s.borderLeftStyle !== 'none' && parseFloat(s.borderLeftWidth) > 0) || (s.borderRightStyle !== 'none' && parseFloat(s.borderRightWidth) > 0);
    if (!fill && !bt && !bb && !side) continue;
    if (r.height <= 64 && (fill || bt || bb)) { push(r.top, r.bottom, el, false); continue; }   // 단추·칩 같은 작은 색면은 통째로
    if (fill || bt || side) push(r.top, r.top + Math.max(bt, 1), el, true);                    // 큰 상자는 위·아래 가장자리
    if (fill || bb || side) push(r.bottom - Math.max(bb, 1), r.bottom, el, true);
  }
  ink.sort((a, b) => a[0] - b[0]);
  const lab = e => { if (!e) return ''; const s = e.closest('section[id],footer,header,main,aside,article,nav,form,[id]'); return (s ? s.tagName.toLowerCase() + (s.id ? '#' + s.id : '') + ' ' : '') + (e.textContent || e.getAttribute('alt') || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 22); };
  // 어떤 요소 안의 잉크 범위(자기 가장자리를 뺄 수도 있음)
  const span = (E, noOwnEdge) => { let t = Infinity, b = -Infinity; for (const [it, ib, el, edge] of ink) { if (el !== E && !E.contains(el)) continue; if (noOwnEdge && edge && (el === E || el.parentElement === E && el.classList.contains('wrap')) && el.getBoundingClientRect().width >= W - 2) continue; /* 화면 폭 띠(섹션 배경·선)는 경계선일 뿐이라 빼고, 안쪽 상자(견적 상자 등)는 가장자리부터 잼 */ if (it < t) t = it; if (ib > b) b = ib; } return t === Infinity ? null : [t, b]; };

  // 챕터 경계
  const chs = [...document.querySelectorAll(CHAPTERS)].filter(shown).filter(c => !c.parentElement.closest(CHAPTERS));
  const chSpans = chs.map(c => span(c, true)).map((s, i) => s && { el: chs[i], t: s[0], b: s[1] }).filter(Boolean).sort((a, b) => a.t - b.t);
  const bounds = [];
  for (let i = 1; i < chSpans.length; i++) bounds.push({ y: R(chSpans[i - 1].b), h: R(chSpans[i].t - chSpans[i - 1].b), after: lab(chSpans[i - 1].el), before: lab(chSpans[i].el) });
  const inBound = (t, b) => bounds.some(x => t >= x.y - 1 && b <= x.y + x.h + 1);
  const uneven = [];
  for (const x of bounds) if (Math.abs(x.h - o.chapter) > o.tol) uneven.push({ kind: '챕터 경계', y: x.y, h: x.h, want: o.chapter, at: x.after + ' ↓ ' + x.before });

  // ② 빈칸
  const gaps = []; let end = ink.length ? ink[0][1] : 0, last = ink.length ? ink[0][2] : null;
  for (const [t, b, el] of ink) {
    if (t - end > o.gap && !inBound(end, t)) gaps.push({ y: R(end), h: R(t - end), after: lab(last), before: lab(el) });
    if (b > end) { end = b; last = el; }
  }

  // ① 형제 덩어리 간격 고르기 · ③ 붙음
  const MEDIA = /^(IMG|PICTURE|VIDEO|svg|IFRAME|CANVAS|BUTTON|INPUT|SELECT|TEXTAREA|LABEL|FIGCAPTION)$/;
  const isBox = el => { if (MEDIA.test(el.tagName) || el.querySelector(':scope > img, :scope > picture, :scope > video')) return false; const s = getComputedStyle(el); return !clear(s.backgroundColor) || (s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) > 0) || (s.borderLeftStyle !== 'none' && parseFloat(s.borderLeftWidth) > 0); };
  const conts = new Set();
  for (const c of chs) { const w = c.querySelector(':scope > .wrap') || c; conts.add(w); }
  for (const el of document.querySelectorAll('.g-art, main *')) { if (!shown(el) || /^(FIGURE|LABEL|A|BUTTON|P|SPAN|B|STRONG|SUMMARY)$/.test(el.tagName)) continue; const kids = [...el.children].filter(shown); if (kids.length >= 2 && kids.filter(isBox).length >= 2) conts.add(el); }
  const tight = [];
  for (const C of conts) {
    if (!shown(C)) continue;
    const kids = [...C.children].filter(k => shown(k) && getComputedStyle(k).position !== 'absolute').map(k => ({ k, s: span(k, false) })).filter(x => x.s);
    const gs = [];
    for (let i = 1; i < kids.length; i++) {
      const a = kids[i - 1], b = kids[i];
      if (b.s[0] < a.s[1] - 1) continue;                    // 같은 줄(옆으로 놓인 칸)은 건너뜀
      const g = R(b.s[0] - a.s[1]);
      const head = /^H[1-6]$/.test(b.k.tagName) || b.k.classList.contains('section-head');
      gs.push({ g, head, at: lab(a.k) + ' ↓ ' + lab(b.k), y: R(a.s[1]) });
      if (g < o.min) tight.push({ y: R(a.s[1]), h: g, at: lab(a.k) + ' ↓ ' + lab(b.k) });
    }
    for (const grp of [gs.filter(x => !x.head), gs.filter(x => x.head)]) {
      if (grp.length < 2) continue;
      const lo = Math.min(...grp.map(x => x.g)), hi = Math.max(...grp.map(x => x.g));
      if (hi - lo > 2 * o.tol) { const odd = grp.reduce((m, x) => Math.abs(x.g - lo) > Math.abs(m.g - lo) ? x : m, grp[0]); uneven.push({ kind: '형제 간격', y: odd.y, h: odd.g, want: lo + '~' + (lo + 2 * o.tol), at: odd.at }); }
    }
  }
  const ft = document.querySelector('footer');
  const footer = ft ? R(ft.getBoundingClientRect().height) : 0;
  return { width: W, total: document.documentElement.scrollHeight, footer, chapters: bounds.map(x => x.h),
    over: gaps.length, uneven: uneven.length, tight: tight.length, footerOver: footer > o.footer,
    fail: gaps.length + uneven.length + tight.length + (footer > o.footer ? 1 : 0), gaps, unevenList: uneven, tightList: tight };
}
if (typeof module !== 'undefined') module.exports = ecoSpacingMeasure;
