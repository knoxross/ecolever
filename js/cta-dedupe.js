/* 12/15 총괄: 본문 견적 버튼이 화면에 보이는 동안 휴대폰 하단 고정 버튼은 숨김(같은 버튼 두 번 안 보이게).
   본문 버튼이 화면을 벗어나면 다시 보임. 첫 화면·문의서 규칙(main.js 'cta-wait')과는 따로 움직임. */
(function () {
  var bar = document.querySelector('.mobile-cta');
  if (!bar || !('IntersectionObserver' in window)) return;
  var btns = [].filter.call(document.querySelectorAll('a.btn, a.h-btn'), function (a) {
    return !a.closest('.mobile-cta, .site-header, header, .site-footer, footer');
  });
  if (!btns.length) return;
  var seen = new Set();
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) seen.add(e.target); else seen.delete(e.target); });
    bar.classList.toggle('cta-dup', seen.size > 0);
  }, { rootMargin: '0px 0px -72px 0px' });   // 하단 바 높이만큼은 '보임'으로 치지 않음
  btns.forEach(function (a) { io.observe(a); });
})();
