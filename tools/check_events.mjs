// 원자료(api/ev.php → data/events-YYYY-MM.jsonl.php) 관문 — 세그먼트 분석 1단계(대표님 12/7).
// 확인하는 것:
//  ① 원자료 줄에 IP · 이메일 · 전화번호 · 한글(이름·회사명) · 브라우저 원문(UA)이 없다 — 일부러 그런 값을 넣어 보내도 걸러지는지
//  ② 칸은 정해 둔 12개(t v sn ev p ref utm dv os br nv x)뿐이고, 칸마다 정해 둔 값만 있다
//  ③ 봇(playwright·puppeteer·HeadlessChrome 등, 자동 브라우저 wd=1) · 직원(관리 화면 로그인 쿠키 eco_staff) · 내부 점검(qa=1)은
//     원자료에 안 남고 evx 에 '봇 n · 직원 n · 내부 n'으로 수만 늘어난다
// 쓰는 법(저장소 맨 위에서): php -S 127.0.0.1:8080 & 후  node tools/check_events.mjs http://127.0.0.1:8080
import fs from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:8080').replace(/\/$/, '');
const ym = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);   // 서버는 서울 시각
const evFile = `data/events-${ym}.jsonl.php`, exFile = `data/evx-${ym}.json.php`;
const tag = 'zz' + Math.random().toString(36).slice(2, 8);                  // 이번 시험 줄만 찾는 표시(쪽 주소)
const HUMAN = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0 Mobile Safari/537.36';
const BOTS = [
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36',
  'Mozilla/5.0 Playwright/1.40', 'Mozilla/5.0 puppeteer', 'Googlebot/2.1 (+http://www.google.com/bot.html)', '',
];
const errors = [];
const post = async (body, ua = HUMAN, cookie = '') => {
  const h = { 'User-Agent': ua, 'Content-Type': 'application/x-www-form-urlencoded' }; if (cookie) h.Cookie = cookie;
  const r = await fetch(base + '/api/ev.php', { method: 'POST', headers: h, body: new URLSearchParams(body) });
  return r.status;
};
const rows = () => fs.existsSync(evFile) ? fs.readFileSync(evFile, 'utf8').split('\n').filter(l => l && !l.startsWith('<?php')).map(l => JSON.parse(l)) : [];
const excl = () => fs.existsSync(exFile) ? JSON.parse(fs.readFileSync(exFile, 'utf8').replace(/^<\?php.*?\?>\n/s, '') || '{}') : {};
const sumEx = (k) => Object.values(excl()).reduce((a, d) => a + (d[k] || 0), 0);

const P = `/guide/${tag}.html`;
const bad = { email: 'kim@example.com', phone: '01012345678', phone2: '010-1234-5678', ip: '203.0.113.7', ko: '알앤케이그린월드' };
// 사람 줄: 정상 값 + 일부러 넣은 나쁜 값
const human = [
  { ev: 'view', p: P, r: 'm.search.naver.com', u: 'instagram/shorts/daily1208', sn: '2', nv: 'r7' },
  { ev: 'scroll', p: P, x: '75' },
  { ev: 'cta', p: P, x: 'pick-1c' },
  { ev: 'out', p: P, x: 'gmadang.com' },
  { ev: 'form_submit', p: P, x: 'inquiry' },
  { ev: 'tel', p: P, x: bad.phone2 },                       // 전화번호를 값으로 보내도
  { ev: 'mail', p: P, x: bad.email },                       // 이메일을 값으로 보내도
  { ev: 'cta', p: P, x: bad.ko },                           // 회사명(한글)을 값으로 보내도
  { ev: 'out', p: P, x: bad.ip },                           // IP 를 도메인처럼 보내도
  { ev: 'view', p: P, u: 'dm/' + bad.phone, r: bad.email },  // utm·앞 사이트에 넣어도
  { ev: 'pdf', p: P, x: bad.phone + '.pdf' },
  { ev: 'nope', p: P },                                     // 사전에 없는 이벤트는 버림
];
for (const b of human) { const st = await post(b); if (st !== 200) errors.push(`사람 요청 응답 ${st}: ${JSON.stringify(b)}`); }
const bot0 = sumEx('bot'), qa0 = sumEx('inside'), st0 = sumEx('staff');
for (const ua of BOTS) await post({ ev: 'view', p: P + '-bot' }, ua);
await post({ ev: 'view', p: P + '-bot', wd: '1' });            // 자동 브라우저(navigator.webdriver)
await post({ ev: 'view', p: P + '-qa', qa: '1' });
await post({ ev: 'view', p: P + '-staff' }, HUMAN, 'eco_staff=1');

const mine = rows().filter(r => String(r.p || '').includes(tag));
const KEYS = ['t', 'v', 'sn', 'ev', 'p', 'ref', 'utm', 'dv', 'os', 'br', 'nv', 'x'];
const OK = {
  t: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/, v: /^[0-9a-f]{12}$/, ev: /^(view|scroll|read_end|tel|mail|kakao|cta|form_start|form_submit|pdf|calc|share|out)$/,
  ref: /^(naver|google|instagram|youtube|kakao|direct|dm|qr|other)$/, dv: /^[mtd]$/, os: /^(android|ios|win|mac|other)$/,
  br: /^(samsung|chrome|safari|naver|kakao|other)$/, nv: /^(new|r1|r7|r30|old)$/,
};
const PII = [[/@/, '이메일(@)'], [/\d{9,}/, '전화번호(9자리 이상 숫자)'], [/\d{2,3}-\d{3,4}-\d{4}/, '전화번호(하이픈)'], [/\b\d{1,3}(\.\d{1,3}){3}\b/, 'IP'], [/[가-힣]/, '한글(이름·회사명)'], [/mozilla|applewebkit|gecko/i, '브라우저 원문(UA)']];

// 전체 원자료 줄(이번 시험 줄 + 그 전에 쌓인 줄 모두)에 개인정보 모양이 없어야 함
for (const r of rows()) {
  const ks = Object.keys(r); if (ks.join() !== KEYS.join()) errors.push(`칸이 다름: ${ks.join()} (정해 둔 칸: ${KEYS.join()})`);
  for (const [k, v] of Object.entries(r)) {
    if (OK[k] && !OK[k].test(String(v))) errors.push(`${k} 값이 정해 둔 모양이 아님: ${v}`);
    for (const [re, what] of PII) if (k !== 't' && re.test(String(v))) errors.push(`원자료에 ${what}: ${k}=${v}`);
  }
  if (!Number.isInteger(r.sn) || r.sn < 1) errors.push(`세션 번호(sn)가 1 이상 정수가 아님: ${r.sn}`);
}
const want = human.length - 1;   // 'nope' 하나 빼고
if (mine.filter(r => !r.p.includes('-bot') && !r.p.includes('-qa') && !r.p.includes('-staff')).length !== want) errors.push(`사람 줄 수 ${mine.length} ≠ ${want}`);
if (mine.some(r => r.p.includes('-bot'))) errors.push('봇 요청이 원자료에 남음');
if (mine.some(r => r.p.includes('-qa'))) errors.push('내부 점검(qa=1) 요청이 원자료에 남음');
if (mine.some(r => r.p.includes('-staff'))) errors.push('직원(관리 화면 로그인 브라우저) 요청이 원자료에 남음');
if (sumEx('staff') - st0 !== 1) errors.push(`직원 제외 수가 1 늘어야 하는데 ${sumEx('staff') - st0}`);
if (sumEx('bot') - bot0 !== BOTS.length + 1) errors.push(`봇 제외 수가 ${BOTS.length + 1} 늘어야 하는데 ${sumEx('bot') - bot0}`);
if (sumEx('inside') - qa0 !== 1) errors.push(`내부 제외 수가 1 늘어야 하는데 ${sumEx('inside') - qa0}`);
const v1 = mine.find(r => r.ev === 'view' && r.utm);
if (!v1 || v1.ref !== 'instagram' || v1.dv !== 'm' || v1.os !== 'android' || v1.br !== 'samsung' || v1.sn !== 2 || v1.nv !== 'r7') errors.push('정상 view 줄의 갈래가 다름: ' + JSON.stringify(v1));

console.log(`원자료 관문: 이번 시험 줄 ${mine.length} · 전체 줄 ${rows().length} · 봇 제외 +${sumEx('bot') - bot0} · 직원 제외 +${sumEx('staff') - st0} · 내부 제외 +${sumEx('inside') - qa0}`);
if (errors.length) { console.error('실패:\n- ' + [...new Set(errors)].join('\n- ')); process.exit(1); }
console.log('통과: IP·이메일·전화·한글·UA 없음, 칸 12개(sn), 봇·직원·내부 제외');
