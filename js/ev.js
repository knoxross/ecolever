/* 에코레버 원자료(12/7 세그먼트 분석 1단계): 이벤트 한 줄씩 /api/ev.php 로. 합계 기록(pv.js)은 그대로 두고 따로 보냅니다.
   보내는 것: 이벤트 이름 · 쪽 주소 · 정해 둔 값(x) · 세션 번호(sn) · 신규/재방문(nv) · 세션 첫 쪽의 들어온 곳(r)·utm(u).
   보내지 않는 것: 전화번호 · 메일 주소 · 문의서에 쓴 글.
   세션 = 30분 쉬면 새 번호. 들어온 곳·utm·nv 는 세션 첫 쪽 값을 세션 동안 그대로 씁니다.
   빼고 수만 세는 것: 자동 브라우저(navigator.webdriver) = 봇, ?qa=1 브라우저 = 내부, 관리 화면 로그인 브라우저 = 직원(서버가 쿠키로 판단).
   붙이는 법: pv.js 보다 앞에 <script src="/js/ev.js?v=..." defer></script>. 주요 버튼에 data-cta="이름", 공유 단추에 data-share="native|link|kakao|x|facebook|band". */
(function(){
  try{
    var q = new URLSearchParams(location.search), ls = window.localStorage;
    // 12/9: 메일 링크로 안내 글에 먼저 들어와도 문의서까지 이어지게, 이 탭에 기관 종류(?t=)와 utm 을 기억(main.js 문의서가 읽음)
    try{
      var ss = window.sessionStorage, tv = q.get('t') || '';
      if(/^(school|welfare|craft|company|reseller)$/.test(tv)) ss.setItem('eco_t', tv);
      if(q.get('utm_source')) ss.setItem('eco_src', [q.get('utm_source'), q.get('utm_medium'), q.get('utm_campaign'), q.get('utm_content')].filter(Boolean).join('/').slice(0, 120));
    }catch(e){}
    var get = function(k){ try{ return ls.getItem(k) || ''; }catch(e){ return ''; } };
    var put = function(k, v){ try{ ls.setItem(k, v); }catch(e){} };
    var beacon = function(b){
      try{ if(navigator.sendBeacon && navigator.sendBeacon('/api/ev.php', b)) return; }catch(e){}
      try{ fetch('/api/ev.php', { method: 'POST', body: b, keepalive: true, credentials: 'same-origin' }).catch(function(){}); }catch(e){}
    };
    if(navigator.webdriver) return beacon(new URLSearchParams({ ev: 'view', wd: '1' }));
    if(q.get('qa') === '1' || (get('eco-qa') === '1' && q.get('qa') !== '0')) return beacon(new URLSearchParams({ ev: 'view', qa: '1' }));

    var r = ''; try{ r = document.referrer ? new URL(document.referrer).hostname : ''; }catch(e){}
    var u = [q.get('utm_source'), q.get('utm_medium'), q.get('utm_campaign')].filter(Boolean).join('/').slice(0, 80);
    var S, now = Date.now(), o = {}, D = 86400000;
    try{ o = JSON.parse(get('eco-s') || '{}') || {}; }catch(e){}
    if(!o.sn || now - (o.t || 0) > 1800000 || (u && u !== o.u)){   // 새 세션: 30분 쉼, 또는 다른 캠페인 링크로 다시 들어옴
      var gap = o.t ? now - o.t : -1;
      var nv = gap < 0 ? (get('eco-v') ? 'old' : 'new') : gap <= D ? 'r1' : gap <= 7 * D ? 'r7' : gap <= 30 * D ? 'r30' : 'old';
      S = { sn: (o.sn || 0) % 9999 + 1, t: now, nv: nv, r: r, u: u };
    } else S = { sn: o.sn, t: now, nv: o.nv || 'old', r: o.r || '', u: o.u || '' };
    put('eco-s', JSON.stringify(S));

    var once = {};
    var send = function(ev, x, one){
      if(one){ if(once[ev]) return; once[ev] = 1; }
      S.t = Date.now(); put('eco-s', JSON.stringify(S));
      beacon(new URLSearchParams({ ev: ev, p: location.pathname, r: S.r, u: S.u, sn: String(S.sn), nv: S.nv, x: x == null ? '' : String(x).slice(0, 60) }));
    };
    window.ecoEv = send;
    send('view');

    // 스크롤 25·50·75·100%(처음 지날 때 한 번씩), 가이드 글 끝까지 읽음(read_end)
    var sc = {}, art = /^\/guide\//.test(location.pathname) ? document.querySelector('[data-ev-end], article') : null;
    addEventListener('scroll', function(){
      var h = document.documentElement.scrollHeight - innerHeight; if(h <= 0) return;
      var pc = (scrollY / h) * 100;
      [25, 50, 75, 100].forEach(function(k){ if(!sc[k] && pc >= (k === 100 ? 97 : k)){ sc[k] = 1; send('scroll', String(k)); } });
      if(art && art.getBoundingClientRect().bottom <= innerHeight) send('read_end', '', true);
    }, { passive: true });

    // 누름: 전화·메일·카톡·PDF·주요 버튼(cta)·공유·밖으로 나가는 링크
    var ctaName = function(el){
      var pk = el.closest('.pick-line'); if(pk) return /^2/.test(pk.getAttribute('data-line') || '') ? 'pick-2c' : 'pick-1c';
      var dc = el.closest('[data-cta]'); if(dc) return dc.getAttribute('data-cta');
      if(el.closest('#customGo')) return 'custom';
      if(el.closest('.mobile-cta-quote')) return 'quote-bar';
      var a = el.closest('a'); if(!a) return '';
      var h = a.getAttribute('href') || '';
      if(a.closest('.nav-jump')) return /what-is-ecolever/.test(h) ? 'nav-story' : 'nav-' + h.replace(/^.*#/, '').slice(0, 16);
      if(/#inquiry$/.test(h)) return a.classList.contains('btn') ? 'quote' : 'quote-link';
      if(/what-is-ecolever/.test(h)) return 'story';
      return '';
    };
    document.addEventListener('click', function(e){
      var t = e.target; if(!t || !t.closest) return;
      var sh = t.closest('[data-share]'); if(sh) return send('share', sh.getAttribute('data-share'));
      var a = t.closest('a'), h = a ? a.getAttribute('href') || '' : '';
      if(h.indexOf('tel:') === 0) return send('tel');
      if(h.indexOf('mailto:') === 0) return send('mail');
      if(/kakao\.com|kakao\.co\.kr|kakao\.me|kakaolink/i.test(h)) return send('kakao');
      if(/\.pdf(\?|#|$)/i.test(h)) return send('pdf', h.split(/[?#]/)[0].split('/').pop());
      var c = ctaName(t); if(c) return send('cta', c);
      if(a && a.host && a.host !== location.host && /^https?:/.test(a.protocol)) return send('out', a.hostname.replace(/^www\./, ''));
      if(t.closest('#calcGo, .calc-seg button, .calc-quick button')) send('calc', '', true);
    }, true);
    document.addEventListener('input', function(e){ if(e.target && e.target.id === 'calcQty') send('calc', '', true); }, true);

    // 문의서: 첫 칸을 만지면 form_start, 보내기가 끝나 '받았습니다'가 보이면 form_submit
    var iqf = document.getElementById('inquiryForm'), iqd = document.getElementById('inquiryDone');
    if(iqf) iqf.addEventListener('focusin', function(){ send('form_start', 'inquiry', true); }, true);
    if(iqd && window.MutationObserver) new MutationObserver(function(){ if(!iqd.hidden) send('form_submit', 'inquiry', true); }).observe(iqd, { attributes: true, attributeFilter: ['hidden'] });
  }catch(e){}
})();
