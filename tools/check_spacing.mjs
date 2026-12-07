// 여백 관문(대표님 12/4 "각 챕터별로 규칙성 있는 여백"): 휴대폰 폭에서 모든 쪽을 재서 tools/spacing-measure.js 의 세 관문
//   ① 같은 층위 간격 들쭉날쭉 0(챕터 경계 48±4, 형제 덩어리 ±4) ② 챕터 경계 밖 40px 넘는 빈칸 0 ③ 8px 미만으로 붙은 곳 0
// 과 바닥글 320px 이하를 넘으면 실패합니다. 설치할 것 없이 크롬(또는 엣지)만 있으면 됩니다(Node 22+ 내장 WebSocket 사용).
// 사용: node tools/check_spacing.mjs <사이트 주소> [--browser 경로] [--shots 폴더] [--only /,/guide/] [--width 375]
//   예: php -S 127.0.0.1:8080 & node tools/check_spacing.mjs http://127.0.0.1:8080
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, mkdtempSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../', import.meta.url);
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(BASE)) { console.error('사이트 주소를 주세요. 예: node tools/check_spacing.mjs http://127.0.0.1:8080'); process.exit(2); }
const WIDTH = +arg('--width', 375), GAP = 40, FOOTER = 320;
const SHOTS = arg('--shots', '');
const BROWSER = arg('--browser', process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe']
  .find(p => { try { readFileSync(p, { flag: 'r' }); return true; } catch { return false; } }));
const PAGES = arg('--only', '') ? arg('--only').split(',') :
  ['/', '/custom/', '/guide/', ...readdirSync(new URL('guide/', ROOT)).filter(f => f.endsWith('.html') && f !== 'index.html').sort().map(f => '/guide/' + f)];
const MEASURE = readFileSync(new URL('tools/spacing-measure.js', ROOT), 'utf8');

const profile = mkdtempSync(join(tmpdir(), 'eco-spacing-'));
const PORT = 9300 + Math.floor(Math.random() * 500);
const br = spawn(BROWSER, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--lang=ko-KR', '--no-default-browser-check', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pageWs;
for (let i = 0; i < 240 && !pageWs; i++) {
  await sleep(250);
  try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); pageWs = (l.find(t => t.type === 'page') || {}).webSocketDebuggerUrl; } catch {}
}
if (!pageWs) { console.error('브라우저를 열지 못했습니다: ' + BROWSER); br.kill(); process.exit(2); }

const ws = new WebSocket(pageWs); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const wait = new Map(), events = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } else if (d.method) events.push(d.method); };
const send = (method, params = {}) => new Promise(r => { const n = ++id; wait.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const evalJs = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };

await send('Page.enable');
// 한국어 화면을 잽니다(검사 서버가 영어면 사이트가 자동 번역되어 길이가 달라짐)
await send('Emulation.setLocaleOverride', { locale: 'ko-KR' });
await send('Network.setUserAgentOverride', { userAgent: (await evalJs('navigator.userAgent')), acceptLanguage: 'ko-KR,ko' });
await send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(navigator,'language',{get:()=>'ko-KR'});Object.defineProperty(navigator,'languages',{get:()=>['ko-KR','ko']});" });
await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 812, deviceScaleFactor: SHOTS ? 1 : 1, mobile: true });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const rows = []; let fail = 0;
for (const p of PAGES) {
  events.length = 0;
  await send('Page.navigate', { url: BASE + p });
  for (let i = 0; i < 80 && !events.includes('Page.loadEventFired'); i++) await sleep(100);
  await evalJs(`document.fonts ? document.fonts.ready.then(() => 1) : 1`);
  // 늦게 뜨는 그림(lazy)도 자리를 잡도록 끝까지 한 번 내렸다가 올립니다
  await evalJs(`(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 700) { scrollTo(0, y); await new Promise(r => setTimeout(r, 30)); } scrollTo(0, 0); await new Promise(r => setTimeout(r, 300)); return 1; })()`);
  // 늦게 뜨는 그림이 다 받아질 때까지(최대 5초) 기다림: 사진에 빈 상자가 찍히지 않게
  await evalJs(`Promise.all([...document.images].filter(i => !i.complete).map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); setTimeout(r, 5000); }))).then(() => 1)`);
  const r = await evalJs(`(() => { ${MEASURE}; return ecoSpacingMeasure({ gap: ${GAP}, footer: ${FOOTER} }); })()`);
  const bad = r.fail > 0;
  if (bad) fail++;
  rows.push({ page: p, ...r, bad });
  console.log(`${bad ? '✗' : '✓'} ${p}  전체 ${r.total}px · 바닥글 ${r.footer}px · 챕터 경계 [${r.chapters.join(' ')}] · ①들쭉날쭉 ${r.uneven} ②빈칸 ${r.over} ③붙음 ${r.tight}`);
  for (const g of r.unevenList) console.log(`    ① ${g.kind} ${g.h}px (기준 ${g.want}) @${g.y}  ${g.at}`);
  for (const g of r.gaps) console.log(`    ② ${g.h}px 빈칸 @${g.y}  [${g.after}] ↓ [${g.before}]`);
  for (const g of r.tightList) console.log(`    ③ ${g.h}px 붙음 @${g.y}  ${g.at}`);
  if (SHOTS) {
    const name = (p === '/' ? 'index' : p.replace(/^\/|\/$/g, '').replace(/[\/.]/g, '_')) + '.png';
    // 전체 사진은 한 번에 찍으므로, 사진 찍기 전에만 늦게 뜨는 그림을 모두 바로 받게 하고 기다림(재기는 위에서 끝남)
    await evalJs(`(async () => { const L = [...document.images]; L.forEach(i => { i.loading = 'eager'; }); await Promise.all(L.map(i => i.complete && i.naturalWidth ? 1 : new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); setTimeout(r, 6000); }))); await Promise.all(L.map(i => i.decode ? i.decode().catch(() => 0) : 0)); return 1; })()`);
    const s = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: WIDTH, height: Math.min(r.total, 16000), scale: 1 } });
    writeFileSync(join(SHOTS, name), Buffer.from(s.result.data, 'base64'));
  }
}
ws.close(); br.kill();
try { rmSync(profile, { recursive: true, force: true }); } catch {}
if (SHOTS) writeFileSync(join(SHOTS, 'spacing.json'), JSON.stringify(rows, null, 1));
console.log(fail ? `\n여백 검사 실패: ${fail}쪽 (기준 ${WIDTH}px: 챕터 경계 48±4 · 같은 층위 ±4 · 경계 밖 빈칸 ${GAP}px 넘음 0 · 8px 미만 붙음 0 · 바닥글 ${FOOTER}px 이하)` : `\n여백 검사 통과: ${rows.length}쪽`);
process.exit(fail ? 1 : 0);
