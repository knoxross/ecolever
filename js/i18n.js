/* 에코레버 언어 층 (2026-11-29): 한국어 문장을 열쇠로 js/i18n.{en,zh,ja}.json 에서 찾아 바꿉니다.
   - 열쇠: 공백을 한 칸으로 줄이고 숫자를 # 로 바꾼 한국어 문장. 번역의 # 는 차례대로, {1}{2} 는 번호대로 원래 숫자를 넣습니다.
   - 첫 방문: 저장한 값 → 브라우저 언어 → 한국어. 검색 로봇은 늘 한국어(색인이 바뀌지 않게).
   - 양식의 값(option value)과 서버로 보내는 값은 바꾸지 않습니다(담당자 화면은 한국어 그대로).
   - 빠짐 검사: node tools/check_i18n.mjs */
(function(){
  'use strict';
  var VER = '20261130a', KEY = 'eco_lang';
  var NAMES = { ko: '한국어', en: 'English', zh: '中文', ja: '日本語' };
  var HTML_LANG = { ko: 'ko', en: 'en', zh: 'zh-Hans', ja: 'ja' };
  var HANGUL = /[ㄱ-ㆎ가-힣]/, NUM = /\d+(?:[.,]\d+)*/g;
  var ATTRS = ['alt', 'aria-label', 'placeholder', 'title', 'data-caption', 'data-title'];
  var root = document.documentElement, dicts = {}, lang = 'ko', observer = null;
  var texts = new Map(), attrs = new Map();   // 바꾼 노드 → 한국어 원문

  function saved(){ try{ return localStorage.getItem(KEY); }catch(e){ return null; } }
  function pick(){
    var s = saved(); if(NAMES[s]) return s;
    if(/bot|crawl|spider|slurp|yeti|daum|lighthouse|inspection|preview|facebookexternalhit|kakaotalk-scrap/i.test(navigator.userAgent)) return 'ko';
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'ko'];
    for(var i = 0; i < list.length; i++){ var c = String(list[i]).slice(0, 2).toLowerCase(); if(NAMES[c]) return c; }
    return 'ko';
  }
  function tr(src){
    var d = dicts[lang]; if(!d || !src || !HANGUL.test(src)) return null;
    var body = src.replace(/\s+/g, ' ').trim(), nums = body.match(NUM) || [];
    var v = d[body.replace(NUM, '#')];
    if(v === undefined) return null;
    var i = 0;
    v = /\{\d+\}/.test(v) ? v.replace(/\{(\d+)\}/g, function(_, n){ return nums[n - 1]; })
                          : nums.length ? v.replace(/#/g, function(){ return nums[i++]; }) : v;
    return (/^[.,;:)、。，；：]/.test(v) ? '' : /^\s*/.exec(src)[0]) + v   /* 문장부호 앞 빈칸은 뺌 */ + /\s*$/.exec(src)[0];
  }
  function skip(el){ return !el || (el.closest && el.closest('script,style,noscript,[data-i18n-skip]')); }
  function doText(n){
    if(!HANGUL.test(n.nodeValue) || skip(n.parentElement)) return;
    var v = tr(n.nodeValue); if(v === null) return;
    texts.set(n, n.nodeValue); n.nodeValue = v;
  }
  function doAttrs(el){
    if(skip(el)) return;
    ATTRS.forEach(function(a){
      var s = el.getAttribute(a); if(!s || !HANGUL.test(s)) return;
      var v = tr(s); if(v === null) return;
      var m = attrs.get(el) || {}; m[a] = s; attrs.set(el, m); el.setAttribute(a, v);
    });
  }
  function walk(node){
    if(node.nodeType === 3) return doText(node);
    if(node.nodeType !== 1 || skip(node)) return;
    doAttrs(node);
    node.querySelectorAll('*').forEach(doAttrs);
    var w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), n, all = [];
    while((n = w.nextNode())) all.push(n);
    all.forEach(doText);
  }
  function head(){
    var t = document.querySelector('title'), m = document.querySelector('meta[name="description"]'), v;
    if(t && t.firstChild) doText(t.firstChild);
    if(m && (v = tr(m.content)) !== null){ attrs.set(m, { content: m.content }); m.content = v; }
  }
  function restore(){
    texts.forEach(function(s, n){ n.nodeValue = s; }); texts.clear();
    attrs.forEach(function(m, el){ for(var a in m) el.setAttribute(a, m[a]); }); attrs.clear();
  }
  function watch(){
    if(!observer) observer = new MutationObserver(function(list){
      list.forEach(function(r){
        if(r.type === 'characterData') doText(r.target);
        else if(r.type === 'attributes') doAttrs(r.target);
        else { r.addedNodes.forEach(walk); r.removedNodes.forEach(function(n){ texts.delete(n); }); }
      });
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  function show(){ root.classList.remove('i18n-wait'); }
  function load(l){
    if(l === 'ko' || dicts[l]) return Promise.resolve();
    return fetch('/js/i18n.' + l + '.json?v=' + VER).then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); }).then(function(j){ dicts[l] = j; });
  }
  function ready(){ return new Promise(function(ok){ if(document.readyState !== 'loading') ok(); else document.addEventListener('DOMContentLoaded', ok); }); }
  function apply(l){
    return Promise.all([load(l), ready()]).then(function(){
      if(observer) observer.disconnect();
      restore();
      lang = l; root.lang = HTML_LANG[l];
      if(l !== 'ko'){ head(); walk(document.body); watch(); }
      var sel = document.getElementById('langSel'); if(sel) sel.value = l;
    }).catch(function(){ var sel = document.getElementById('langSel'); if(sel) sel.value = lang; }).then(show);   // 사전을 못 읽으면 지금 화면 그대로
  }
  function choose(l){ try{ localStorage.setItem(KEY, l); }catch(e){} return apply(l); }

  function ui(){
    // 언어 고르기: 모든 폭에서 메뉴 줄 맨 끝
    var nav = document.querySelector('.masthead .nav-jump');
    if(nav && !document.getElementById('langSel')){
      var s = document.createElement('select');
      s.id = 'langSel'; s.className = 'lang-sel'; s.setAttribute('aria-label', '언어 고르기');
      Object.keys(NAMES).forEach(function(k){ var o = document.createElement('option'); o.value = k; o.textContent = NAMES[k]; o.lang = HTML_LANG[k]; o.setAttribute('data-i18n-skip', ''); s.appendChild(o); });
      s.value = lang;
      s.addEventListener('change', function(){ choose(s.value); });
      nav.classList.add('has-lang'); nav.appendChild(s);
    }
    // 번역 화면 안내 + 한국어로 보기 (한국어에서는 CSS로 숨김)
    var h = document.querySelector('.masthead');
    if(h && !document.querySelector('.i18n-bar')){
      var b = document.createElement('div'); b.className = 'i18n-bar i18n-only';
      var p = document.createElement('span'); p.textContent = '번역한 화면입니다. 뜻이 다르면 한국어 화면이 기준입니다.';
      var k = document.createElement('button'); k.type = 'button'; k.lang = 'ko'; k.setAttribute('data-i18n-skip', ''); k.textContent = '한국어로 보기';
      k.addEventListener('click', function(){ choose('ko'); });
      b.appendChild(p); b.appendChild(k); h.insertAdjacentElement('afterend', b);
    }
    var go = document.getElementById('inqSubmit');
    if(go && !document.querySelector('.i18n-reply')){
      var r = document.createElement('p'); r.className = 'i18n-reply i18n-only'; r.textContent = '답변은 한국어로 드릴 수 있습니다.';
      go.insertAdjacentElement('beforebegin', r);
    }
  }

  var first = pick();
  if(first !== 'ko'){ root.classList.add('i18n-wait'); setTimeout(show, 1500); }
  ready().then(ui).then(function(){ if(first !== 'ko') apply(first); });
  if(first !== 'ko') load(first).catch(function(){});
})();
