/* 에코레버 방문 집계: 페이지가 열릴 때 한 번 /api/pv.php 에 알립니다.
   IP·브라우저 정보는 서버에 저장하지 않고, 하루 단위 익명 값으로만 방문자 수를 셉니다.
   내부 점검: 주소에 ?qa=1 을 붙여 한 번 열면 그 브라우저는 이후 집계에서 빠집니다(?qa=0 으로 해제).
   버튼 누름(11/29): 가격 계산 · 가격표 PDF · 전화 · 메일 버튼을 누르면 이름만 보냅니다(같은 날 같은 버튼은 1번만 셈). */
(function(){
  try{
    var q = new URLSearchParams(location.search);
    try{
      if(q.get('qa') === '1') localStorage.setItem('eco-qa', '1');
      if(q.get('qa') === '0') localStorage.removeItem('eco-qa');
      if(localStorage.getItem('eco-qa') === '1'){   // 내부 점검: 원자료에는 안 남기고 '내부 n'으로 수만 셈(12/7)
        if(navigator.sendBeacon) navigator.sendBeacon('/api/ev.php', new URLSearchParams({ ev: 'view', qa: '1' }));
        return;
      }
    }catch(e){}
    var send = function(b){
      if(navigator.sendBeacon) navigator.sendBeacon('/api/pv.php', b);
      else fetch('/api/pv.php', { method: 'POST', body: b, keepalive: true }).catch(function(){});
    };
    var r = '';
    try{ r = document.referrer ? new URL(document.referrer).hostname : ''; }catch(e){}
    var nv = '0';
    try{ if(!localStorage.getItem('eco-v')){ localStorage.setItem('eco-v', '1'); nv = '1'; } }catch(e){}
    var u = [q.get('utm_source'), q.get('utm_medium'), q.get('utm_campaign')].filter(Boolean).join('/').slice(0, 80);
    send(new URLSearchParams({ p: location.pathname, r: r, n: nv, u: u }));

    /* 원자료(12/7 세그먼트 1단계): 이벤트 한 줄씩 /api/ev.php 로. 위 합계 기록은 그대로 두고 따로 보냅니다.
       세션 = 30분 쉬면 새 번호. 들어온 곳(r·u)과 신규/재방문(nv)은 세션 첫 쪽 값을 세션 동안 그대로 씁니다.
       보내는 것: 이벤트 이름 · 쪽 주소 · 정해 둔 값(x)뿐. 전화번호·주소·문의서에 쓴 글은 보내지 않습니다. */
    var S = { n: 1, t: 0, nv: 'new', r: r, u: u };
    try{
      var now = Date.now(), o = JSON.parse(localStorage.getItem('eco-s') || '{}') || {};
      if(!o.n || now - (o.t || 0) > 1800000){
        var gap = o.t ? now - o.t : -1, D = 86400000;
        var nv2 = gap < 0 ? (nv === '1' ? 'new' : 'old') : gap <= D ? 'r1' : gap <= 7 * D ? 'r7' : gap <= 30 * D ? 'r30' : 'old';
        S = { n: (o.n || 0) + 1, t: now, nv: nv2, r: r, u: u };
      } else S = { n: o.n, t: now, nv: o.nv || 'old', r: o.r || '', u: o.u || '' };
      if(S.n > 9999) S.n = 1;
      localStorage.setItem('eco-s', JSON.stringify(S));
    }catch(e){}
    var rawOnce = {};
    var raw = function(ev, x, once){
      if(once){ if(rawOnce[ev]) return; rawOnce[ev] = 1; }
      try{ S.t = Date.now(); localStorage.setItem('eco-s', JSON.stringify(S)); }catch(e){}
      var b = new URLSearchParams({ ev: ev, p: location.pathname, r: S.r, u: S.u, s: String(S.n), nv: S.nv, x: x || '' });
      if(navigator.sendBeacon) navigator.sendBeacon('/api/ev.php', b);
      else fetch('/api/ev.php', { method: 'POST', body: b, keepalive: true }).catch(function(){});
    };
    raw('view');
    // 스크롤 25·50·75·100%(처음 지날 때 한 번씩), 가이드 글 끝까지 읽음(read_end)
    var sc = {}, art = /^\/guide\//.test(location.pathname) ? document.querySelector('article') : null;
    var onScroll = function(){
      var h = document.documentElement.scrollHeight - innerHeight; if(h <= 0) return;
      var pc = (scrollY / h) * 100;
      [25, 50, 75, 100].forEach(function(k){ if(!sc[k] && pc >= (k === 100 ? 97 : k)){ sc[k] = 1; raw('scroll', String(k)); } });
      if(art && art.getBoundingClientRect().bottom <= innerHeight) raw('read_end', '', true);
    };
    addEventListener('scroll', onScroll, { passive: true });
    // 누름: 전화·메일·카톡·PDF·밖으로 나가는 링크·주요 버튼(cta)·공유
    var ctaName = function(el){
      var pk = el.closest('.pick-line'); if(pk) return /^2/.test(pk.getAttribute('data-line') || '') ? 'pick-2c' : 'pick-1c';
      if(el.closest('[data-cta]')) return el.closest('[data-cta]').getAttribute('data-cta');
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
      var sh = t.closest('[data-share]'); if(sh) return raw('share', sh.getAttribute('data-share'));
      var a = t.closest('a'), h = a ? a.getAttribute('href') || '' : '';
      if(h.indexOf('tel:') === 0) return raw('tel');
      if(h.indexOf('mailto:') === 0) return raw('mail');
      if(/kakao\.com|kakao\.co\.kr|kakaolink/i.test(h)) return raw('kakao');
      if(/\.pdf(\?|#|$)/i.test(h)) return raw('pdf', h.split(/[?#]/)[0].split('/').pop());
      var c = ctaName(t); if(c) return raw('cta', c);
      if(a && a.host && a.host !== location.host && /^https?:/.test(a.protocol)) return raw('out', a.hostname.replace(/^www\./, ''));
      if(t.closest('#calcGo, .calc-seg button, .calc-quick button')) raw('calc', '', true);
    }, true);
    document.addEventListener('input', function(e){ if(e.target && e.target.id === 'calcQty') raw('calc', '', true); }, true);
    // 문의서: 첫 칸을 만지면 form_start, 보내기가 끝나 '받았습니다'가 보이면 form_submit
    var iqf = document.getElementById('inquiryForm'), iqd = document.getElementById('inquiryDone');
    if(iqf) iqf.addEventListener('focusin', function(){ raw('form_start', 'inquiry', true); }, true);
    if(iqd && window.MutationObserver) new MutationObserver(function(){ if(!iqd.hidden) raw('form_submit', 'inquiry', true); }).observe(iqd, { attributes: true, attributeFilter: ['hidden'] });

    var done = {};
    var ev = function(name){ if(done[name]) return; done[name] = 1; send(new URLSearchParams({ p: location.pathname, e: name })); };
    document.addEventListener('click', function(e){
      var t = e.target; if(!t || !t.closest) return;
      var a = t.closest('a');
      if(a){
        var h = a.getAttribute('href') || '';
        if(h.indexOf('tel:') === 0) return ev('tel');
        if(h.indexOf('mailto:') === 0) return ev('mail');
        if(/\.pdf(\?|#|$)/i.test(h)) return ev('pdf');
      }
      if(t.closest('#calcGo, .calc-seg button, .calc-quick button')) ev('calc');
    }, true);
    document.addEventListener('input', function(e){ if(e.target && e.target.id === 'calcQty') ev('calc'); }, true);

    /* 소비자 심리 신호(12/2): 개인 정보 없이 묶음 숫자만 보냅니다. 같은 사람은 하루 한 번만 셉니다.
       ① 가격 계산기에 넣은 수량(구간)  ② 가장 오래 본 구역과 구역별 머문 초  ③ 문의서를 쓰다 그만둔 칸(칸 이름만, 쓴 내용은 보내지 않음) */
    var sent = {};
    var sig = function(k, v, s){ if(sent[k] || !v) return; sent[k] = 1; var b = { p: location.pathname, e: k, v: v }; if(s) b.s = s; send(new URLSearchParams(b)); };
    var qb = function(n){ n = parseInt(n, 10); if(!(n > 0)) return '';
      if(n < 50) return 'lt50'; if(n === 50) return '50'; if(n < 100) return '51-99'; if(n === 100) return '100'; if(n < 300) return '101-299'; if(n === 300) return '300';
      if(n < 500) return '301-499'; if(n < 1000) return '500-999'; if(n === 1000) return '1000'; if(n < 3000) return '1001-2999'; if(n < 5000) return '3000-4999'; if(n < 10000) return '5000-9999'; return '10000+'; };
    var cq = document.getElementById('calcQty'), qTouched = false;
    if(cq){
      cq.addEventListener('input', function(){ qTouched = true; });
      document.querySelectorAll('.calc-quick button').forEach(function(b){ b.addEventListener('click', function(){ qTouched = true; }); });
      var go = document.getElementById('calcGo'); if(go) go.addEventListener('click', function(){ sig('q', qb(cq.value)); });
    }
    // 구역: 화면 가운데에 걸친 구역에 1초씩 더함(화면이 보일 때만)
    var ZONES = ['top', 'price', 'fabric', 'why', 'see', 'trust', 'custom', 'faq', 'inquiry'], zt = {}, zSent = {};
    var zs = ZONES.map(function(id){ return document.getElementById(id); }).filter(Boolean);
    if(zs.length > 2) setInterval(function(){
      if(document.visibilityState !== 'visible') return; var mid = innerHeight / 2;
      for(var i = 0; i < zs.length; i++){ var r = zs[i].getBoundingClientRect(); if(r.top <= mid && r.bottom >= mid){ zt[zs[i].id] = Math.min(600, (zt[zs[i].id] || 0) + 1); break; } }
    }, 1000);
    // 어디까지 내려왔나(12/2 총괄): 구역 윗부분이 화면 아래쪽 85% 안으로 들어오면 '도달'. 가장 깊이 도달한 구역 하나만 보냄.
    // → 첫 화면에서 나간 비율(가장 깊은 곳 = top), 가격 칸까지 내려온 비율(price 이후)
    var deep = 0, dSent = -1;
    var reach = function(){ for(var i = zs.length - 1; i > deep; i--){ if(zs[i].getBoundingClientRect().top < innerHeight * 0.85){ deep = i; break; } } };
    if(zs.length > 2){ addEventListener('scroll', reach, { passive: true }); setTimeout(reach, 1500); }
    // 문의서: 처음 칸을 누르면 '쓰기 시작', 보내지 않고 떠나면 마지막에 만진 칸
    var FIELDS = { inqCompany: 'company', inqName: 'name', inqPhone: 'phone', inqEmail: 'email', inqLineup: 'lineup', inqSize: 'size', inqQty: 'qty', inqDue: 'due', inqUse: 'use', inqPrint: 'print', inqMsg: 'msg', inqSample: 'sample', inqContact: 'contact', inqDocs: 'docs', inqAgree: 'agree', inqSubmit: 'submit' };
    var fm = document.getElementById('inquiryForm'), lastF = '';
    if(fm) fm.addEventListener('focusin', function(e){ var f = FIELDS[e.target && e.target.id]; if(!f) return; lastF = f; sig('fs', '1'); }, true);
    var leave = function(final){
      if(cq && qTouched) sig('q', qb(cq.value));
      // 도달 깊이: 더 깊어졌을 때만 다시 보냄(서버가 사람마다 가장 깊은 곳 하나로 셈)
      if(zs.length > 2 && deep > dSent){ dSent = deep; send(new URLSearchParams({ p: location.pathname, e: 'd', v: zs[deep].id })); }
      // 구역 초: 화면이 가려질 때마다 지난번 뒤로 늘어난 초만 보냄. 가장 오래 본 구역은 떠날 때 한 번(f=1)
      var best = '', bs = 0, parts = []; for(var k in zt){ var dz = zt[k] - (zSent[k] || 0); if(dz >= 1){ parts.push(k + ':' + dz); zSent[k] = zt[k]; } if(zt[k] > bs){ bs = zt[k]; best = k; } }
      if(best && (parts.length || (final && !sent.zf))){ if(final) sent.zf = 1; send(new URLSearchParams({ p: location.pathname, e: 'z', v: best, s: parts.join(','), f: final && bs >= 3 ? '1' : '0' })); }
      // 그만둔 칸은 페이지를 실제로 떠날 때만(다른 앱을 잠깐 보고 돌아와 마저 쓰는 경우를 세지 않음)
      var done = document.getElementById('inquiryDone');
      if(final && lastF && !(done && !done.hidden)) sig('fa', lastF);
    };
    addEventListener('pagehide', function(){ leave(true); });
    document.addEventListener('visibilitychange', function(){ if(document.visibilityState === 'hidden') leave(false); });
  }catch(e){}
})();
