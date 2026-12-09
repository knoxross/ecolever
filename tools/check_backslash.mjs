// 역슬래시 관문 (2026-12-09, 총괄 승인). 사용: node tools/check_backslash.mjs [--base origin/main]
// 왜: #144(12/7) 메일 검사 정규식 \s → s, #146(12/9) 가이드 GA 정규식 \. → \\. 처럼
//     같은 줄이 역슬래시 수만 바뀌는 사고가 두 번 났습니다(도구가 역슬래시를 줄이거나 안 풂).
// 1) PR diff 에서 지운 줄과 더한 줄을 자리대로 짝지어, 역슬래시를 빼면 거의 같은데(90% 이상) 역슬래시 수가 다르면 실패.
// 2) 문의서 메일·전화 검사 시험: js/main.js 의 정규식을 꺼내 seoul@welfare.or.kr 접수 · x@y 막힘 · 전화 숫자 세기를 확인.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', process.env.GITHUB_BASE_REF ? 'origin/' + process.env.GITHUB_BASE_REF : 'origin/main');
const BS = String.fromCharCode(92);
const errors = [];

// ---- 1) 역슬래시 수만 바뀐 줄 ----
const count = s => s.split(BS).length - 1;
const strip = s => s.split(BS).join('');
function similar(a, b) {
  if (a === b) return 1;
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0; while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  return (p + q) / Math.max(a.length, b.length);
}
let diff = '';
try {
  diff = execFileSync('git', ['diff', '-U0', '--no-color', '--ignore-cr-at-eol', BASE + '...HEAD'], { encoding: 'utf8', maxBuffer: 1 << 28 });
} catch (e) {
  console.error('git diff 실패: ' + BASE + ' 를 가져왔는지 확인(fetch-depth: 0)'); process.exit(2);
}
let file = '', minus = [], plus = [], pairs = 0;
const flush = () => {
  const n = Math.min(minus.length, plus.length);
  for (let i = 0; i < n; i++) {
    const a = minus[i], b = plus[i];
    if (count(a) === count(b)) continue;
    pairs++;
    if (similar(strip(a), strip(b)) >= 0.9) errors.push(`${file}: 같은 줄인데 역슬래시 수만 ${count(a)} → ${count(b)}\n    - ${a.trim().slice(0, 160)}\n    + ${b.trim().slice(0, 160)}`);
  }
  minus = []; plus = [];
};
for (const line of diff.split('\n')) {
  if (line.startsWith('diff --git')) { flush(); file = line.split(' b/')[1] || ''; continue; }
  if (line.startsWith('@@')) { flush(); continue; }
  if (line.startsWith('---') || line.startsWith('+++')) continue;
  if (line[0] === '-') minus.push(line.slice(1));
  else if (line[0] === '+') plus.push(line.slice(1));
}
flush();

// ---- 2) 문의서 메일·전화 검사 시험 ----
const main = readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
const mailLine = main.split('\n').find(l => l.includes('isMail &&') && l.includes('.test(contact)') && !l.includes('!isMail'));
const telLine = main.split('\n').find(l => l.includes('!isMail &&') && l.includes('contact.replace('));
if (!mailLine || !telLine) errors.push('js/main.js 에서 문의서 메일·전화 검사 줄을 못 찾음(관문 tools/check_backslash.mjs 도 같이 고치세요)');
else {
  const m = /!\/(.+)\/\.test\(contact\)/.exec(mailLine);
  const t = /contact\.replace\(\/(.+?)\/g,/.exec(telLine);
  const mail = m && new RegExp(m[1]), tel = t && new RegExp(t[1], 'g');
  const cases = [['seoul@welfare.or.kr', true], ['knox@ecolever.co.kr', true], ['s.son@sssdc.co.kr', true], ['x@y', false], ['a b@c.kr', false]];
  if (!mail) errors.push('메일 검사 정규식을 꺼내지 못함');
  else for (const [s, ok] of cases) if (mail.test(s) !== ok) errors.push(`메일 검사: ${s} 는 ${ok ? '접수' : '막힘'}이어야 하는데 반대 (정규식 /${m[1]}/)`);
  if (!tel) errors.push('전화 숫자 세기 정규식을 꺼내지 못함');
  else if ('02-6368-9989'.replace(tel, '').length !== 10 || 'Dd-1'.replace(tel, '') !== '1') errors.push(`전화 숫자 세기가 틀림 (정규식 /${t[1]}/g)`);
}

if (errors.length) { console.log(errors.join('\n')); console.log(`\n역슬래시 관문 실패: ${errors.length}건`); process.exit(1); }
console.log(`역슬래시 관문 통과: 역슬래시 수가 바뀐 줄 ${pairs}쌍 모두 다른 내용도 바뀜 · 메일 5건·전화 2건 시험 통과 (기준 ${BASE})`);
