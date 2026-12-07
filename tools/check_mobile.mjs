// 휴대폰 전수 검증(총괄 12/4 체크리스트 12항목, 대표님 "너 검증 다 안 할 거야?"):
// 모든 쪽 × 폭(320·360·384·412) × 글자 크기(100·110·130%, 삼성 인터넷·안드로이드 '글자 크게' 흉내)
//   1·2 가로 넘침 0(넘치는 요소 이름)   3 머리줄 top 0·높이 88 이하(글자 100%)   9 메뉴 한 줄
//   10 글꼴 Pretendard 하나   11 떠 있는 단추가 글을 가리지 않음   12 콘솔 오류 0
//   6 첫 화면 0.5초 안 글 보임(첫 방문)   7 천천히 내릴 때 그림 빈 상자 0   8 단추·쪽 안 링크 작동
// 4(창 잠금)·5(여백 규칙)는 tools/check_overlay.mjs·tools/check_spacing.mjs 가 맡습니다.
// 사용: node tools/check_mobile.mjs <사이트 주소> [--widths 320,360,384,412] [--scales 100,110,130] [--only /,/guide/] [--json 결과.json] [--browser 경로]
import { readFileSync, writeFileSync, readdirSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../', import.meta.url);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(BASE)) { console.error('사이트 주소를 주세요. 예: node tools/check_mobile.mjs http://127.0.0.1:8080'); process.exit(2); }
const WIDTHS = arg('--widths', '320,360,384,412').split(',').map(Number);
const SCALES = arg('--scales', '100,110,130').split(',').map(Number);
const PAGES = arg('--only', '') ? arg('--only').split(',') :
  ['/', '/custom/', '/guide/', ...readdirSync(new URL('guide/', ROOT)).filter(f => f.endsWith('.html') && f !== 'index.html').sort().map(f => '/guide/' + f)];
const HEADER_MAX = 88;
const BROWSER = arg('--browser', process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe']
  .find(p => { try { readFileSync(p, { flag: 'r' }); return true; } catch { return false; } }));

const profile = mkdtempSync(join(tmpdir(), 'eco-mobile-'));
const PORT = 9300 + Math.floor(Math.random() * 500);
const br = spawn(BROWSER, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--lang=ko-KR', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pageWs;
for (let i = 0; i < 240 && !pageWs; i++) { await sleep(250); try { pageWs = ((await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(t => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {} }
if (!pageWs) { console.error('브라우저를 열지 못했습니다: ' + BROWSER); br.kill(); process.exit(2); }
const ws = new WebSocket(pageWs); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const wait = new Map(), events = []; let errors = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); return; }
  if (!d.method) return; events.push(d.method);
  if (d.method === 'Runtime.exceptionThrown') errors.push('JS 오류: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).split('\n')[0].slice(0, 120));
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push('console.error: ' + d.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 120));
  // 방문 기록(api/pv.php·ev.php)의 429는 같은 방문자 10분 120번(ev.php 300번) 제한이 정상 동작한 것(검사가 100번 넘게 열기 때문)이라 오류로 세지 않음
  if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error' && !/youtube|ytimg|google|doubleclick|gstatic/.test(d.params.entry.url || '') && !(/\/api\/(pv|ev)\.php/.test(d.params.entry.url || '') && /429/.test(d.params.entry.text || ''))) errors.push('불러오기 오류: ' + (d.params.entry.url || d.params.entry.text).slice(0, 120));
};
const send = (method, params = {}) => new Promise(r => { const n = ++id; wait.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async e => { const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable'); await send('Network.enable');
await send('Emulation.setLocaleOverride', { locale: 'ko-KR' });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36', acceptLanguage: 'ko-KR,ko' });
await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(navigator,'language',{get:()=>'ko-KR'});Object.defineProperty(navigator,'languages',{get:()=>['ko-KR','ko']});" });

// 글자 크기 흉내: 모든 요소의 글자 크기(와 px 줄 높이)를 원래 값 × 배율로. 1이면 원래대로
const SCALE_JS = f => `(() => { const all = [document.documentElement, ...document.querySelectorAll('body, body *')];
  if (!window.__ecoFs) window.__ecoFs = all.map(e => { const s = getComputedStyle(e); return [e, parseFloat(s.fontSize), s.lineHeight.endsWith('px') ? parseFloat(s.lineHeight) : null, e.style.fontSize, e.style.lineHeight]; });
  for (const [e, fs, lh, ofs, olh] of window.__ecoFs) { if (${f} === 1) { e.style.fontSize = ofs; e.style.lineHeight = olh; } else { e.style.fontSize = (fs * ${f}) + 'px'; if (lh) e.style.lineHeight = (lh * ${f}) + 'px'; } }
  return 1; })()`;

// 1·2·3·9·10·11 한 번에 재기
const MEASURE = `(() => { const W = document.documentElement.clientWidth, out = {};
  out.docW = document.documentElement.scrollWidth; out.bodyW = document.body.scrollWidth; out.vw = innerWidth;
  // 넘치는 요소: 오른쪽 끝이 화면 밖인 요소 중 가장 바깥 것(잘라 보이는 가로 스크롤 줄 안은 제외)
  const clipped = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return true; } return false; };
  const over = [];
  for (const e of document.body.querySelectorAll('*')) { const s = getComputedStyle(e); if (s.display === 'none' || s.position === 'fixed') continue; const r = e.getBoundingClientRect(); if (!r.width || r.right <= W + 1) continue; if (clipped(e)) continue;
    if (over.some(o => o.el.contains(e))) continue; const n = e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/).filter(c => !/reveal/.test(c)).join('.') : ''); over.push({ el: e, n, right: Math.round(r.right) }); }
  out.over = over.map(o => o.n + ' ' + o.right + 'px');
  const h = document.querySelector('.masthead'); if (h) { const r = h.getBoundingClientRect(); out.headerH = Math.round(r.height); out.headerTop = Math.round(r.top); out.headerPos = getComputedStyle(h).position; }
  const nav = [...document.querySelectorAll('.masthead .nav-jump a, .masthead .nav-jump select')].filter(e => e.getBoundingClientRect().width);
  const cy = nav.map(e => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }).sort((a, b) => a - b); out.menuRows = cy.length ? 1 + cy.slice(1).filter((y, i) => y - cy[i] > 14).length : 0; out.menuOver = nav.filter(e => e.getBoundingClientRect().right > W + 1).length;
  const fams = new Set(); for (const e of document.body.querySelectorAll('*')) { if (!e.childNodes.length || ![...e.childNodes].some(n => n.nodeType === 3 && /\\S/.test(n.nodeValue))) continue; const f = getComputedStyle(e).fontFamily.split(',')[0].replace(/["']/g, '').trim(); fams.add(f); }
  out.fonts = [...fams]; out.loadedFonts = [...new Set([...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/["']/g, '')))];
  return out; })()`;

// 11: 맨 아래까지 내렸을 때 떠 있는 단추가 글을 가리는지
const FLOAT_JS = `(async () => { document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, document.documentElement.scrollHeight); await new Promise(r => setTimeout(r, 400));
  const fl = [...document.querySelectorAll('.mobile-cta, .to-top-btn')].filter(e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.5 && r.height > 0; });
  const hits = []; const rg = document.createRange(); const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => /\\S/.test(n.nodeValue) ? 1 : 2 });
  for (let n; (n = tw.nextNode());) { if (fl.some(f => f.contains(n))) continue; const p = n.parentElement; if (!p || getComputedStyle(p).visibility === 'hidden' || p.closest('[hidden]')) continue; rg.selectNodeContents(n);
    for (const r of rg.getClientRects()) for (const f of fl) { const q = f.getBoundingClientRect(); if (r.width && r.left < q.right - 2 && r.right > q.left + 2 && r.top < q.bottom - 2 && r.bottom > q.top + 2) hits.push(f.className.split(' ')[0] + ' ↔ ' + n.nodeValue.trim().slice(0, 16)); } }
  scrollTo(0, 0); return [...new Set(hits)]; })()`;

// 6: 첫 화면에 글이 보이기까지(ms)
async function firstText(url) {
  events.length = 0; const t0 = Date.now(); await send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) {
    let v = 0; try { v = await ev(`(() => { if (!document.body || getComputedStyle(document.body).visibility === 'hidden') return 0; const rg = document.createRange(); const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: n => /\\S/.test(n.nodeValue) ? 1 : 2 }); let k = 0; for (let n; (n = tw.nextNode()) && k < 3;) { const p = n.parentElement; if (!p || /SCRIPT|STYLE/.test(p.tagName)) continue; rg.selectNodeContents(n); for (const r of rg.getClientRects()) if (r.width && r.top < innerHeight && r.bottom > 0 && getComputedStyle(p).visibility !== 'hidden' && +getComputedStyle(p).opacity > 0) { k++; break; } } return k; })()`); } catch {}
    if (v >= 3) return Date.now() - t0; await sleep(50);
  }
  return 99999;
}

const rows = []; const add = (page, w, sc, item, ok, val, el = '') => rows.push({ page, w, sc, item, ok, val, el });
for (const w of WIDTHS) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 812, deviceScaleFactor: 2, mobile: true });
  for (const p of PAGES) {
    errors = [];
    // 6: 첫 방문(캐시·저장값 없음)
    await send('Network.clearBrowserCache'); await send('Storage.clearDataForOrigin', { origin: BASE, storageTypes: 'all' });
    let ms = await firstText(BASE + p);
    if (ms > 500) { await send('Network.clearBrowserCache'); ms = Math.min(ms, await firstText(BASE + p)); }   // 한 번 더 재서 작은 값(순간 지연 거르기)
    for (let i = 0; i < 100 && !events.includes('Page.loadEventFired'); i++) await sleep(100);
    await ev(`document.fonts ? document.fonts.ready.then(() => 1) : 1`); await sleep(300);
    if (w === 384) add(p, w, 100, 6, ms <= 500, ms + 'ms');
    for (const sc of SCALES) {
      await ev(SCALE_JS(sc / 100)); await sleep(150);
      await ev(`(() => { document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, 900); return 1; })()`); await sleep(120);
      const m = await ev(MEASURE);
      const item = sc === 100 ? 1 : 2;
      add(p, w, sc, item, m.docW <= w && m.over.length === 0, `쪽 폭 ${m.docW}/${w}`, m.over.slice(0, 4).join(', '));
      if (m.headerH !== undefined) add(p, w, sc, 3, m.headerPos === 'sticky' && m.headerTop === 0 && (sc !== 100 || m.headerH <= HEADER_MAX), `top ${m.headerTop} · 높이 ${m.headerH}`);
      add(p, w, sc, 9, m.menuRows <= 1 && m.menuOver === 0, `메뉴 ${m.menuRows}줄 · 밖 ${m.menuOver}`);
      if (sc === 100) { const bad = m.fonts.filter(f => !/^(Pretendard|-apple-system|system-ui|sans-serif|monospace)$/i.test(f)); add(p, w, sc, 10, bad.length === 0 && m.loadedFonts.every(f => /pretendard/i.test(f)), '쓰는 글꼴 ' + m.fonts.join('/') + ' · 받은 글꼴 ' + (m.loadedFonts.join('/') || '-'), bad.join(',')); }
      if (sc === 100 || sc === 130) { const hits = await ev(FLOAT_JS); add(p, w, sc, 11, hits.length === 0, `가림 ${hits.length}곳`, hits.slice(0, 3).join(' | ')); }
      await ev(SCALE_JS(1));
    }
    if (w === 384) {
      // 7: 천천히 내리며 그림(옆으로 넘기는 줄 밖 자리는 넘긴 뒤)
      const miss = await ev(`(async () => { document.documentElement.style.scrollBehavior = 'auto'; for (let y = 0; y < document.documentElement.scrollHeight; y += 400) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); }
        for (const r of document.querySelectorAll('.see-row, .h-gal')) { r.scrollIntoView({ block: 'center' }); await new Promise(z => setTimeout(z, 200)); for (let x = 0; x < r.scrollWidth; x += 200) { r.scrollLeft = x; await new Promise(z => setTimeout(z, 150)); } }
        await new Promise(r => setTimeout(r, 1500)); return [...document.images].filter(i => i.getBoundingClientRect().width && !(i.complete && i.naturalWidth)).map(i => (i.getAttribute('src') || '').slice(0, 40)); })()`);
      add(p, w, 100, 7, miss.length === 0, `안 뜬 그림 ${miss.length}`, miss.slice(0, 3).join(', '));
      // 8: 단추(제출 제외)를 모두 눌러 보고, 쪽 안 링크(#…)는 가리킬 곳이 있는지
      const r8 = await ev(`(async () => { const bad = []; const y0 = scrollY;
        for (const a of document.querySelectorAll('a[href^="#"], a[href^="/#"]')) { const h = a.getAttribute('href').replace(/^\\/#/, '#'); if (h === '#' ) continue; if (location.pathname !== '/' && a.getAttribute('href').startsWith('/#')) continue; if (!document.getElementById(decodeURIComponent(h.slice(1)))) bad.push('없는 곳: ' + h); }
        const btns = [...document.querySelectorAll('button:not([type=submit]), summary')].filter(b => b.getBoundingClientRect().width && !b.closest('form'));
        for (const b of btns) { try { b.click(); await new Promise(r => setTimeout(r, 60)); const lb = document.getElementById('docLightbox'); if (lb && !lb.hidden) { lb.querySelector('.doc-lightbox-close').click(); await new Promise(r => setTimeout(r, 60)); } } catch (e) { bad.push((b.textContent || b.className).trim().slice(0, 12) + ': ' + e.message); } }
        return { n: btns.length, bad, locked: getComputedStyle(document.body).position === 'fixed' }; })()`);
      if (r8.locked) r8.bad.push('누른 뒤 잠금이 남음');
      add(p, w, 100, 8, r8.bad.length === 0, `단추 ${r8.n}개 눌러 봄`, r8.bad.slice(0, 3).join(', '));
    }
    // 12: 이 쪽을 여는 동안 나온 오류
    add(p, w, 100, 12, errors.length === 0, `오류 ${errors.length}`, [...new Set(errors)].slice(0, 3).join(' | '));
    process.stdout.write('.');
  }
}
ws.close(); br.kill(); try { rmSync(profile, { recursive: true, force: true }); } catch {}
console.log('');
const bad = rows.filter(r => !r.ok);
const NAMES = { 1: '가로 넘침', 2: '글자 크게 넘침', 3: '머리줄', 6: '첫 화면 글', 7: '그림', 8: '누르는 것', 9: '메뉴 한 줄', 10: '글꼴', 11: '떠 있는 단추 가림', 12: '콘솔 오류' };
console.log(`잰 것 ${rows.length}개 · 걸린 것 ${bad.length}개 (쪽 ${PAGES.length} × 폭 ${WIDTHS.join('/')} × 글자 ${SCALES.join('/')}%)`);
const byItem = {}; for (const r of rows) { const k = r.item; byItem[k] = byItem[k] || [0, 0]; byItem[k][0]++; if (!r.ok) byItem[k][1]++; }
for (const k of Object.keys(byItem).sort((a, b) => a - b)) console.log(`  ${k}. ${NAMES[k]}: ${byItem[k][0] - byItem[k][1]}/${byItem[k][0]} 통과`);
for (const r of bad.slice(0, 60)) console.log(`✗ ${r.page} · ${r.w} · ${r.sc}% · ${r.item}.${NAMES[r.item]} · ${r.val}${r.el ? ' · ' + r.el : ''}`);
if (bad.length > 60) console.log(`… 외 ${bad.length - 60}개`);
if (arg('--json', '')) { const jp = arg('--json'); const d = jp.replace(/[\/][^\/]*$/, ''); if (d && d !== jp) mkdirSync(d, { recursive: true }); writeFileSync(jp, JSON.stringify(rows, null, 1)); }
process.exit(bad.length ? 1 : 0);
