// 창 뒤 화면 움직임 관문(대표님 12/4 "시트를 열고 스크롤하는데 밑에 화면이 움직이네"):
// 휴대폰 폭에서 사이트의 창(서류 크게 보기 등)을 열고 창 위에서 손가락·휠로 끝까지 내려 본 뒤
//   ① 뒤 페이지 scrollY 변화 0  ② 창 위치 변화 0  ③ 닫으면 scrollY 원래 값
//   ④ 열린 동안 body 잠금(position:fixed — 아이폰 사파리도 막힘) ⑤ 떠 있는 단추(견적·전화, 맨 위로) 안 보임
//   (대조: 창 없이 같은 방법으로 내리면 화면이 움직이는지 먼저 확인)
// 을 확인합니다. 페이지 안에서 펼쳐지는 것(개인정보 안내·자주 묻는 질문·영상·가격 계산)은 '창'이 아니라
// 펼칠 때 화면이 튀지 않는지(누른 단추 위치 변화)만 봅니다.
// 사용: node tools/check_overlay.mjs <사이트 주소> [--width 375] [--browser 경로]
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(BASE)) { console.error('사이트 주소를 주세요. 예: node tools/check_overlay.mjs http://127.0.0.1:8080'); process.exit(2); }
const WIDTH = +arg('--width', 375);
const BROWSER = arg('--browser', process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe']
  .find(p => { try { readFileSync(p, { flag: 'r' }); return true; } catch { return false; } }));

// 창(overlay): 열기·닫기·창 요소. 펼침(inline): 누를 단추
const CASES = [
  { kind: 'overlay', name: '서류 크게 보기(여성기업 확인서)', page: '/', at: '.doc-thumb', open: `document.querySelectorAll('.doc-thumb')[0].click()`, box: '#docLightbox', close: `document.querySelector('.doc-lightbox-close').click()` },
  { kind: 'overlay', name: '서류 크게 보기(FITI 성적서)', page: '/', at: '.doc-thumb', open: `document.querySelectorAll('.doc-thumb')[1].click()`, box: '#docLightbox', close: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))` },
  { kind: 'overlay', name: '서류 크게 보기(통신판매업 신고증)', page: '/', at: '.doc-thumb', open: `document.querySelectorAll('.doc-thumb')[2].click()`, box: '#docLightbox', close: `document.getElementById('docLightbox').click()` },
  { kind: 'inline', name: '개인정보 수집·이용 내용 보기', page: '/', at: '.privacy-toggle', open: `document.querySelector('.privacy-toggle').click()` },
  { kind: 'inline', name: '자주 묻는 질문 펼치기', page: '/', at: '.faq-list summary', open: `document.querySelector('.faq-list summary').click()` },
  { kind: 'inline', name: '가격 계산(수량 입력)', page: '/', at: '#price-calc input', open: `(() => { const i = document.querySelector('#price-calc input'); i.focus({ preventScroll: true }); i.value = '300'; i.dispatchEvent(new Event('input', { bubbles: true })); })()` },
  { kind: 'inline', name: '영상 재생 단추', page: '/', at: '.yt', open: `document.querySelector('.yt-btn').click()` },
];

const profile = mkdtempSync(join(tmpdir(), 'eco-overlay-'));
const PORT = 9300 + Math.floor(Math.random() * 500);
const br = spawn(BROWSER, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--lang=ko-KR', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pageWs;
for (let i = 0; i < 240 && !pageWs; i++) { await sleep(250); try { pageWs = ((await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(t => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} }
if (!pageWs) { console.error('브라우저를 열지 못했습니다: ' + BROWSER); br.kill(); process.exit(2); }
const ws = new WebSocket(pageWs); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const wait = new Map(), events = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } else if (d.method) events.push(d.method); };
const send = (method, params = {}) => new Promise(r => { const n = ++id; wait.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };

await send('Page.enable');
await send('Emulation.setLocaleOverride', { locale: 'ko-KR' });
await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 812, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', acceptLanguage: 'ko-KR,ko' });
await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(navigator,'language',{get:()=>'ko-KR'});Object.defineProperty(navigator,'languages',{get:()=>['ko-KR','ko']});" });

// 창 위에서 내리기: 휠 10번 + 손가락 끌기 3번
async function scrollOver(x, y) {
  for (let i = 0; i < 10; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: 400 }); await sleep(40); }
  for (let k = 0; k < 3; k++) {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: 700 }] });
    for (let s = 1; s <= 8; s++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 700 - s * 70 }] }); await sleep(16); }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(250);
  }
  await sleep(400);
}

// 화면에 보이는 페이지 위치(잠금 중에는 scrollY 가 0이 되므로 body 가 올라간 만큼으로 잼)
const POS = 'Math.round(-document.body.getBoundingClientRect().top)';
const rows = []; let fail = 0; let loaded = '';
for (const c of CASES) {
  if (loaded !== c.page) { events.length = 0; await send('Page.navigate', { url: BASE + c.page }); for (let i = 0; i < 80 && !events.includes('Page.loadEventFired'); i++) await sleep(100); await sleep(600); loaded = c.page; }
  else { await ev(`location.reload()`); events.length = 0; for (let i = 0; i < 80 && !events.includes('Page.loadEventFired'); i++) await sleep(100); await sleep(600); }
  const has = await ev(`!!document.querySelector(${JSON.stringify(c.at)})`);
  if (!has) { fail++; rows.push({ ...c, skip: '못 찾음' }); console.log(`✗ ${c.name}: 누를 곳을 못 찾음(쪽이 안 열렸거나 바뀜)`); continue; }
  // 누를 단추를 화면 가운데쯤으로
  await ev(`(() => { document.documentElement.style.scrollBehavior = 'auto'; const e = document.querySelector(${JSON.stringify(c.at)}); const r = e.getBoundingClientRect(); window.scrollTo(0, Math.max(0, r.top + scrollY - 300)); return 1; })()`);
  await sleep(300);
  let ctl = null;
  if (c.kind === 'overlay') {   // 대조: 창 없이 같은 방법으로 내리면 화면이 움직여야 이 검사가 뜻이 있음
    const a = await ev(POS); await scrollOver(Math.round(WIDTH / 2), 400); ctl = (await ev(POS)) - a;
    await ev(`window.scrollTo({ top: ${a}, behavior: 'instant' })`); await sleep(300);
  }
  const y0 = await ev(POS);
  const at0 = await ev(`Math.round(document.querySelector(${JSON.stringify(c.at)}).getBoundingClientRect().top)`);
  await ev(c.open); await sleep(400);
  if (c.kind === 'overlay') {
    const shown = await ev(`(() => { const b = document.querySelector(${JSON.stringify(c.box)}); return !!b && !b.hidden && getComputedStyle(b).display !== 'none'; })()`);
    const yOpen = await ev(POS);
    const top0 = await ev(`Math.round(document.querySelector(${JSON.stringify(c.box)}).getBoundingClientRect().top)`);
    const locked = await ev(`getComputedStyle(document.body).position === 'fixed'`);
    const floatVis = await ev(`[...document.querySelectorAll('.mobile-cta, .to-top-btn')].filter(e => { const s = getComputedStyle(e); const r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0 && r.height > 0 && r.top < innerHeight && !e.closest('[inert]'); }).map(e => e.className.split(' ')[0])`);
    await scrollOver(Math.round(WIDTH / 2), 400);
    const y1 = await ev(POS);
    const top1 = await ev(`Math.round(document.querySelector(${JSON.stringify(c.box)}).getBoundingClientRect().top)`);
    await ev(c.close); await sleep(500);
    const y2 = await ev(POS);
    const closed = await ev(`(() => { const b = document.querySelector(${JSON.stringify(c.box)}); return !b || b.hidden || getComputedStyle(b).display === 'none'; })()`);
    const bad = !shown || !(ctl > 0) || !locked || floatVis.length > 0 || y1 !== yOpen || yOpen !== y0 || top1 !== top0 || y2 !== y0 || !closed;
    if (bad) fail++;
    rows.push({ name: c.name, kind: '창', ctl, locked, y0, yOpen, y1, top0, top1, y2, floatVis, bad });
    console.log(`${bad ? '✗' : '✓'} 창 · ${c.name}: 열기 전 ${y0} → 열림 ${yOpen} → 창 위에서 내린 뒤 ${y1} (뒤 화면 ${y1 - yOpen}px, 대조: 창 없이 내리면 ${ctl}px) · 잠금 ${locked ? '있음' : '없음'} · 창 위치 ${top0}→${top1} · 닫은 뒤 ${y2} (${y2 - y0}px)${floatVis.length ? ' · 떠 있는 단추 보임: ' + floatVis.join(',') : ''}`);
  } else {
    const y1 = await ev(POS);
    const at1 = await ev(`Math.round(document.querySelector(${JSON.stringify(c.at)}).getBoundingClientRect().top)`);
    rows.push({ name: c.name, kind: '펼침', y0, y1, at0, at1 });
    console.log(`· 펼침 · ${c.name}: scrollY ${y0}→${y1} · 누른 단추 화면 위치 ${at0}→${at1}${c.name.startsWith('개인정보') ? ' (가운데로 맞춤은 의도된 동작)' : ''}`);
  }
}
ws.close(); br.kill(); try { rmSync(profile, { recursive: true, force: true }); } catch {}
console.log(fail ? `\n창 뒤 움직임 검사 실패: ${fail}건 (${WIDTH}px)` : `\n창 뒤 움직임 검사 통과 (${WIDTH}px)`);
process.exit(fail ? 1 : 0);
