// 견적 문의가 도착할 메일 주소
const INQUIRY_EMAIL = 'knox@ecolever.co.kr';
const MOQ = 50;           // 로고 인쇄 없는 주문
const PRINT_MOQ = 100;    // 로고 인쇄 주문 (12/17 대표님 E-41: 100장부터 문의, 금액은 견적으로만)

/* ---- scroll reveal ---- */
(function(){
  if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const sel = '.feature-card, .lineup-card, .after-card, .doc-card, .compare-col, .channel-tile, .pain-card, .process li, .faq-list details, .order-card';
  const els = document.querySelectorAll(sel);
  if(!els.length || !('IntersectionObserver' in window)) return;
  els.forEach(el => el.classList.add('reveal-init'));
  const io = new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
      if(entry.isIntersecting){
        entry.target.classList.add('in-view');
        io.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  els.forEach(function(el){ io.observe(el); });
})();

/* ---- active nav link while scrolling ---- */
(function(){
  if(!('IntersectionObserver' in window)) return;
  const links = Array.from(document.querySelectorAll('.nav-jump a[href^="#"]'));
  const map = new Map();
  links.forEach(function(a){
    const target = document.querySelector(a.getAttribute('href'));
    if(target) map.set(target, a);
  });
  const io = new IntersectionObserver(function(entries){
    entries.forEach(function(entry){
      if(!entry.isIntersecting) return;
      links.forEach(l => l.classList.remove('active'));
      const link = map.get(entry.target);
      if(!link) return; // 메뉴에 없는 구간(사후관리·문의 등)에서는 강조 해제
      link.classList.add('active');
      // keep the active item visible in the horizontally scrolling mobile nav
      const nav = link.parentElement;
      if(nav.scrollWidth > nav.clientWidth){
        nav.scrollTo({ left: link.offsetLeft - nav.clientWidth / 2 + link.offsetWidth / 2, behavior: 'smooth' });
      }
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  map.forEach(function(_, section){ io.observe(section); });
  document.querySelectorAll('main > section[id]').forEach(function(section){
    if(!map.has(section) && section.id !== 'top') io.observe(section);
  });
})();

/* ---- back to top ---- */
(function(){
  const btn = document.getElementById('toTopBtn');
  if(!btn) return;
  const ft = document.querySelector('.site-footer');
  const form = document.getElementById('inquiryForm');
  function update(){
    // 12/4: 바닥글이 화면에 들어오면 숨김(글자를 크게 해도 바닥글 글을 가리지 않게)
    // 12/9 총괄: 문의서가 화면에 보이는 동안도 숨김('다음' 버튼·동의 줄 끝을 가리지 않게)
    const fr = form && form.getBoundingClientRect();
    const formOn = fr && fr.top < window.innerHeight && fr.bottom > 0;
    btn.classList.toggle('show', window.scrollY > 700 && !formOn && !(ft && ft.getBoundingClientRect().top < window.innerHeight - 40));
  }
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  btn.addEventListener('click', function(){ window.scrollTo({ top: 0, behavior: 'smooth' }); });
})();

/* ---- document lightbox ---- */
(function(){
  const lb = document.getElementById('docLightbox');
  const lbImg = document.getElementById('docLightboxImg');
  const cap = document.getElementById('docLightboxCaption');
  let lastFocus = null;
  // 12/4 창 뒤 화면 잠금(대표님 "시트를 열고 스크롤하는데 밑에 화면이 움직이네"): 아이폰 사파리는 overflow:hidden 만으로는 뒤 페이지가 움직여서
  // body 를 제자리에 고정(position:fixed + top:-scrollY)하고, 닫으면 원래 자리로 되돌림. 열린 동안 떠 있는 단추(견적·전화, 맨 위로)는 숨김
  let lockY = 0;
  function lock(){ lockY = window.scrollY; const b = document.body.style; b.position = 'fixed'; b.top = (-lockY) + 'px'; b.left = '0'; b.right = '0'; b.width = '100%'; document.documentElement.classList.add('eco-locked'); }
  function unlock(){ const b = document.body.style; b.position = b.top = b.left = b.right = b.width = ''; document.documentElement.classList.remove('eco-locked'); window.scrollTo({ top: lockY, left: 0, behavior: 'instant' }); }

  // 11/29 휴대폰 ‹ 뒤로: 확대 사진이 열린 상태에서 뒤로 = 사진만 닫힘(사이트 밖으로 안 나감)
  function open(btn){
    const img = btn.querySelector('img');
    lbImg.src = img.src;
    lbImg.alt = img.alt;
    cap.textContent = btn.dataset.caption || img.alt;
    lastFocus = btn;
    lb.hidden = false;
    lock();
    try{ if(!(history.state && history.state.ecoLb)) history.pushState({ ecoLb: 1 }, ''); }catch(_){}
    lb.querySelector('.doc-lightbox-close').focus();
  }
  function close(fromBack){
    if(lb.hidden) return;
    lb.hidden = true;
    unlock();
    if(lastFocus) lastFocus.focus({ preventScroll: true });
    // 닫기·바깥 누름·Esc로 닫을 때는 열 때 넣은 기록 한 칸을 되돌려, 다음 뒤로가 정상 동작하게 함
    if(!fromBack){ try{ if(history.state && history.state.ecoLb) history.back(); }catch(_){} }
  }
  document.querySelectorAll('.doc-thumb, .doc-open').forEach(function(btn){
    btn.addEventListener('click', function(){ open(btn); });
  });
  lb.addEventListener('click', function(e){ if(e.target !== lbImg) close(false); });
  document.addEventListener('keydown', function(e){ if(e.key === 'Escape') close(false); });
  window.addEventListener('popstate', function(){ close(true); });
})();

/* ---- YouTube videos ----
   index.html 의 <div class="yt" data-youtube="유튜브 주소"> 에 주소만 넣으면 됩니다.
   썸네일만 먼저 보여주고, 누를 때 영상을 불러와 페이지 로딩을 가볍게 유지합니다. */
function parseYouTubeId(url){
  if(!url) return '';
  url = url.trim();
  if(/^[\w-]{11}$/.test(url)) return url;
  const m = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/);
  return m ? m[1] : '';
}
(function(){
  document.querySelectorAll('.yt').forEach(function(box){
    const id = parseYouTubeId(box.dataset.youtube);
    const title = box.dataset.title || '에코레버 영상';
    if(!id){
      box.innerHTML = '<div class="yt-empty"><div class="yt-play">&#9654;</div><span>영상 준비 중입니다 — 곧 공개됩니다</span></div>';
      return;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'yt-btn';
    btn.setAttribute('aria-label', '영상 재생');
    btn.innerHTML = '<img src="https://i.ytimg.com/vi/' + id + '/hqdefault.jpg" alt="" loading="lazy">' +
      '<span class="yt-play" aria-hidden="true">&#9654;</span>' +
      '<span class="yt-title"></span>';
    btn.querySelector('.yt-title').textContent = title;
    btn.addEventListener('click', function(){
      const iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0';
      iframe.title = title;
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
      iframe.allowFullscreen = true;
      box.replaceChildren(iframe);
    });
    box.replaceChildren(btn);
  });
})();

/* ---- "제품 사진·성적서 먼저" 링크 → 체크 칸 켜기 ---- */
document.querySelectorAll('[data-sample]').forEach(function(a){
  a.addEventListener('click', function(){
    const cb = document.getElementById('inqSample');
    if(cb) cb.checked = true;
  });
});

/* ---- 주문 방식 카드 → 로고 인쇄 선택 미리 채우기 ---- */
document.querySelectorAll('[data-print]').forEach(function(a){
  a.addEventListener('click', function(){
    const sel = document.getElementById('inqPrint');
    if(!sel) return;
    sel.value = a.dataset.print;
    sel.dispatchEvent(new Event('change'));
  });
});

/* ---- privacy notice toggle ---- */
(function(){
  const t = document.querySelector('.privacy-toggle');
  const box = document.getElementById('privacyBox');
  if(!t || !box) return;
  t.addEventListener('click', function(e){
    e.preventDefault();
    box.hidden = !box.hidden;
    t.setAttribute('aria-expanded', String(!box.hidden));
    t.textContent = box.hidden ? '내용 보기' : '접기';
  });
})();

/* ---- analytics (GA4) ---- */
function track(name, params){
  if(typeof window.gtag === 'function') window.gtag('event', name, params || {});
}
document.addEventListener('click', function(e){
  const a = e.target.closest('a[href^="tel:"], a[href^="mailto:"]');
  if(!a) return;
  const isTel = a.getAttribute('href').indexOf('tel:') === 0;
  track(isTel ? 'click_phone' : 'click_email', { link_class: a.className || '(none)' });
});

/* ---- inquiry form ---- */
(function(){
  const form = document.getElementById('inquiryForm');
  if(!form) return;
  const $ = id => document.getElementById(id);
  const errorEl = $('formError');
  const doneEl = $('inquiryDone');
  const btn = $('inqSubmit');
  // 메일 utm으로 들어온 경우 어느 메일에서 왔는지 문의와 함께 남깁니다(이 탭에서만 기억).
  try{
    const q = new URLSearchParams(location.search);
    // 처음 들어온 사이트(리퍼러 호스트)도 이 탭에서 한 번만 기억합니다(유튜브·지마당·검색 구분용)
    if(!sessionStorage.getItem('eco_ref')){ let h=''; try{ h=document.referrer ? new URL(document.referrer).hostname : ''; }catch(_){} if(h && h!==location.hostname) sessionStorage.setItem('eco_ref', h.slice(0,80)); else sessionStorage.setItem('eco_ref', '-'); }
    if(q.get('utm_source')) sessionStorage.setItem('eco_src', [q.get('utm_source'), q.get('utm_medium'), q.get('utm_campaign'), q.get('utm_content')].filter(Boolean).join('/').slice(0, 120));
  }catch(_){}
  const qty = $('inqQty');
  const qtyHint = $('qtyHint');

  const print = $('inqPrint');
  function minQty(){ return print.value === '인쇄 없음' ? MOQ : PRINT_MOQ; }
  function updateQtyHint(){
    const n = parseInt(qty.value, 10);
    qtyHint.textContent = minQty() === MOQ
      ? '최소주문수량은 50개입니다. 그래도 문의는 보내실 수 있어요.'
      : '로고 인쇄는 100장부터 가능합니다. 그래도 문의는 보내실 수 있어요.';
    qtyHint.hidden = !(n > 0 && n < minQty());
  }
  qty.addEventListener('input', updateQtyHint);
  print.addEventListener('change', updateQtyHint);

  // 12/9 3단계: 1 어떤 곳 → 2 수량·색상 → 3 연락처. 고른 단계는 그대로 두고 다음 단계만 엽니다.
  const step2 = $('inqStep2'), step3 = $('inqStep3'), next = $('inqNext');
  const orgs = form.querySelectorAll('input[name="org"]');
  function openStep2(){ step2.hidden = false; if(step3.hidden) next.hidden = false; }
  function openStep3(){ step3.hidden = false; next.hidden = true; }
  step2.hidden = true; step3.hidden = true;
  orgs.forEach(function(r){ r.addEventListener('change', openStep2); });
  next.addEventListener('click', function(){ openStep3(); $('inqCompany').focus(); });
  // 메일 링크 바로 가기: ?t=school|welfare|craft|company|reseller (안내 글을 거쳐 와도 ev.js 가 이 탭에 기억해 둠)
  let t = '';
  try{ t = new URLSearchParams(location.search).get('t') || sessionStorage.getItem('eco_t') || ''; }catch(_){}
  orgs.forEach(function(r){ if(t && r.dataset.t === t){ r.checked = true; openStep2(); } });
  function orgValue(){ const r = form.querySelector('input[name="org"]:checked'); return r ? r.value : ''; }
  form.querySelectorAll('input, select, textarea').forEach(function(el){
    el.addEventListener('input', function(){ el.classList.remove('invalid'); });
  });

  function showError(msg, field){
    errorEl.textContent = msg;
    errorEl.hidden = false;
    if(field){ field.classList.add('invalid'); field.focus(); }
  }

  form.addEventListener('submit', async function(e){
    e.preventDefault();
    errorEl.hidden = true;
    doneEl.hidden = true;

    // 12/7 전면 수정: 연락처는 전화번호나 메일 하나(전화 없이 문자·메일 회신 가능). 서버 칸 이름은 그대로(phone·email).
    const contact = $('inqContact').value.trim();
    const isMail = contact.indexOf('@') >= 0;
    const docs = $('inqDocs') && $('inqDocs').checked;
    const d = {
      company: $('inqCompany').value.trim(),
      name: '',
      phone: isMail ? '' : contact,
      email: isMail ? contact : '',
      lineup: $('inqLineup').value,
      size: '',
      qty: qty.value.trim(),
      due: $('inqDue').value,
      use: orgValue(),
      reason: $('inqReason') ? $('inqReason').value : '',
      print: $('inqPrint').value,
      msg: docs ? '서류 필요: 견적서·여성기업 확인서·성적서' : '',
      sample: $('inqSample').checked
    };

    if(!d.company) return showError('소속(회사·기관·학교 이름)을 입력해 주세요.', $('inqCompany'));
    if(!contact) return showError('전화번호나 메일 중 하나를 입력해 주세요.', $('inqContact'));
    if(isMail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) return showError('메일 주소 형식을 확인해 주세요.', $('inqContact'));
    if(!isMail && contact.replace(/\D/g, '').length < 9) return showError('전화번호를 확인해 주세요. 메일 주소를 적으셔도 됩니다.', $('inqContact'));
    if(!$('inqAgree').checked) return showError('개인정보 수집·이용에 동의해 주셔야 문의를 보낼 수 있습니다.', $('inqAgree'));
    if(form._honey && form._honey.value) return; // bot

    const qtyText = d.qty ? Number(d.qty).toLocaleString('ko-KR') + '개' + (parseInt(d.qty, 10) < minQty() ? (minQty() === MOQ ? ' (MOQ 미만)' : ' (로고 인쇄 최소수량 미만)') : '') : '(미입력)';
    const subjectText = '[에코레버 B2B 문의] ' + d.company + (d.sample ? ' · 사진·성적서 요청' : '');
    const fields = {
      '어떤 곳': d.use || '(미선택)',
      '소속': d.company,
      '연락처': contact,
      '색상': d.lineup,
      '수량': qtyText,
      '필요 시기': d.due || '(미입력)',
      '문의하신 까닭': d.reason || '(미선택)',
      '로고 인쇄': d.print,
      '서류 필요': docs ? '예' : '아니오',
      '제품 사진·성적서 먼저': d.sample ? '예' : '아니오'
    };

    const originalBtnText = '그날 견적 받기';
    btn.disabled = true;
    btn.textContent = '보내는 중…';

    function finish(){
      btn.disabled = false;
      btn.textContent = originalBtnText;
    }

    // 문의는 우리 서버에 저장하고, 서버가 담당자 메일로 바로 알립니다(외부 전달 서비스 없음).
    // 서버 저장이 안 되면 메일 앱 열기로 넘어갑니다.
    function withTimeout(ms){ const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); return { signal: c.signal, done: () => clearTimeout(t) }; }
    let src = '';
    try{ src = sessionStorage.getItem('eco_src') || ''; }catch(_){}
    let ref = '';
    try{ ref = (sessionStorage.getItem('eco_ref') || '').replace(/^-$/, ''); }catch(_){}
    let qa = '';   // ?qa=1 로 내부 점검 표시한 브라우저면 문의도 '내부'로 표시(관리 화면 집계에서 뺌)
    try{ qa = localStorage.getItem('eco-qa') === '1' ? '1' : ''; }catch(_){}

    try{
      const w = withTimeout(15000);
      const r = await fetch('/api/inquiry.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(Object.assign({ agree: true, src: src, ref: ref, qa: qa, _honey: form._honey ? form._honey.value : '' }, d)),
        signal: w.signal
      });
      w.done();
      const j = r.ok ? await r.json().catch(() => null) : null;
      if(!j || !j.ok) throw new Error('store ' + r.status);

      track('generate_lead', { form_name: 'inquiry', lineup: d.lineup, sample_request: d.sample });
      form.reset();
      qtyHint.hidden = true;
      doneEl.textContent = '문의가 정상적으로 접수되었습니다. 담당자 확인 후 빠르게 연락드리겠습니다. (급하신 경우 02-6368-9989로 전화 주세요)';
      doneEl.hidden = false;
      finish();
    } catch(err){
      const body = Object.keys(fields).map(k => k + ': ' + fields[k]).join('\n');
      window.location.href = 'mailto:' + INQUIRY_EMAIL + '?subject=' + encodeURIComponent(subjectText) + '&body=' + encodeURIComponent(body);
      doneEl.textContent = '자동 전송에 실패해 이메일 작성 화면을 열었습니다. 내용을 확인하고 그대로 전송해 주세요. 화면이 열리지 않으면 02-6368-9989로 전화 주시거나 knox@ecolever.co.kr으로 직접 보내주세요.';
      doneEl.hidden = false;
      finish();
    }
  });
})();

/* ---- 휴대폰 하단 버튼: 첫 화면 버튼과 겹치지 않게, 첫 화면을 지나면 보임 (11/28) ---- */
(function(){
  const bar = document.querySelector('.mobile-cta');
  const hero = document.querySelector('.hz, .hero2');
  const inq = document.getElementById('inquiry');
  if(!bar || !hero) return;
  // 12/7: 첫 화면을 지나면 보이고, 문의서가 화면에 들어오면 숨김(설계서)
  function upd(){ const r = inq ? inq.getBoundingClientRect() : null; bar.classList.toggle('cta-wait', window.scrollY < hero.offsetTop + hero.offsetHeight - 80 || !!(r && r.top < window.innerHeight * 0.6 && r.bottom > 0)); }
  upd();
  window.addEventListener('scroll', upd, { passive: true });
})();

/* 11/29 '이렇게 나옵니다' 15초 영상: 움직임 줄이기 설정이면 자동재생 대신 재생 버튼 */
(function(){
  var v = document.querySelector('.see-vid video'); if(!v) return;
  try{ if(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches){ v.removeAttribute('autoplay'); v.pause(); v.controls = true; } }catch(e){}
})();

/* 11/29 바닥글 '개인정보 수집·이용 안내': 문의서 안의 안내 상자를 펼쳐 보여 줌(가이드 쪽에서 /#privacyBox 로 와도 같음) */
(function(){
  var box = document.getElementById('privacyBox'), t = document.querySelector('.privacy-toggle');
  if(!box) return;
  function open(){ box.hidden = false; if(t){ t.setAttribute('aria-expanded', 'true'); t.textContent = '접기'; } box.scrollIntoView({ block: 'center', behavior: 'instant' }); }
  document.querySelectorAll('a[href="#privacyBox"]').forEach(function(a){ a.addEventListener('click', function(e){ e.preventDefault(); open(); }); });
  if(location.hash === '#privacyBox') window.addEventListener('load', open);
})();

/* 12/8 ⑦ 맞춤 상담 버튼: 맞춤 쪽(/custom/)으로 감. 누른 수만 셈 */
(function(){
  var b = document.getElementById('customGo'); if(!b) return;
  b.addEventListener('click', function(){ if(window.gtag) gtag('event', 'custom_pick', { from: 'home' }); });
})();

/* 12/12 총괄(방문 분석): 메일 링크(?t=school|welfare|craft|company)로 온 분에게 첫 화면에 '견적 1분'·'구매 기안서 양식 받기' 두 버튼과
   대상별 첫 문장, 큰 전화번호를 보여 줌. 안내 글을 거쳐 와도 ev.js 가 이 탭에 기억한 값(eco_t)을 씀. 두 버튼 누른 수는 pv.js 가 셈 */
(function(){
  var box = document.getElementById('hzDm'); if(!box) return;
  var t = '';
  try{ t = new URLSearchParams(location.search).get('t') || sessionStorage.getItem('eco_t') || ''; }catch(_){}
  if(!/^(school|welfare|craft|company|reseller)$/.test(t)) return;
  var lead = box.querySelector('.hz-dm-lead[data-t="' + t + '"]'); if(lead) lead.hidden = false;
  var form = box.querySelector('[data-cta="form"]');
  if(t === 'reseller'){   // 12/17 총괄 A-20: 판촉물·인쇄 업체(다시 파는 쪽)에는 기안서 대신 재판매용 안내
    if(form) form.hidden = true;
    var rs = box.querySelector('[data-cta="reseller"]'); if(rs) rs.hidden = false;
  } else if(form) form.setAttribute('href', form.getAttribute('href') + '?t=' + t);
  var old = document.getElementById('hzBtn'); if(old) old.hidden = true;
  var top = document.getElementById('top'); if(top) top.classList.add('hz-dmv');   // 사진을 줄여 두 버튼이 첫 화면에 보이게
  box.hidden = false;
})();
