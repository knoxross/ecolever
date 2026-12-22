// node tests/bundle-240.test.js — 2.4.0 고도화 묶음: 공식 템플릿 · 브랜드 프리셋 · 일괄 제작 · 출력 전 검사표
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const Precheck = require('../www/js/precheck.js');
const { formulaSpec, total, FORMULA } = require('../www/js/formula.js');
const { checkSpec, localForbidden, sideWarnings } = require('../tools/brand-kit.js');
const { fromCsv, fromMd, writeJobs } = require('../tools/ttuk-batch.js');
let n = 0; const eq = (a, b) => { assert.deepStrictEqual(a, b); n++; }, ok = v => { assert(v); n++; };

// 잘된 공식: 3막 13초, 첫 줄 질문, 3막에 견적 → 브랜드 검사 통과
eq(total(), 13);
const f = formulaSpec({ brand: 'ecolever' });
eq(f.scenes.map(s => s.act), [1, 2, 3]);
eq(f.hook, FORMULA.acts[0].text);
eq(f.outputs, 'social3');
const tmpPriv = fs.mkdtempSync(path.join(os.tmpdir(), 'priv-'));
process.env.TTUK_PRIVATE_DIR = tmpPriv;
eq(checkSpec(f).errors, []);
ok(formulaSpec({ hookB: '몇 장부터 될까요' }).ab[1].endsWith('?'));

// 브랜드 프리셋: Pretendard 글꼴·글 카드 색·로고 위치, 기획에 직접 적은 값이 먼저
const c = checkSpec(f).fixed;
ok(c.scenes.every(s => /Pretendard/.test(s.font)));
eq(c.card.bg, ['#2F4332', '#3E5641']);
eq(c.logo.pos, 'tr');
eq(checkSpec({ ...f, scenes: f.scenes.map(s => ({ ...s, font: "'Jua'" })) }).fixed.scenes[0].font, "'Jua'");
eq(checkSpec({ brand: 'gmadang', scenes: [{ text: '오늘 소식' }] }).fixed.logo.pos, 'tl');
// 비공개 금지어: 이 PC 파일에서 읽고, 오류 문구에 낱말을 드러내지 않음
eq(localForbidden('ecolever', tmpPriv).words, []);
fs.writeFileSync(path.join(tmpPriv, 'ecolever-금지어.txt'), '# 설명 줄\n테스트낱말\n');
// brand-kit 은 불러올 때 경로를 정하므로 함수 인자로 시험
eq(localForbidden('ecolever', tmpPriv).words, ['테스트낱말']);
// 옆면 경고
ok(sideWarnings([['장면1', '바닥 폭이 넓은 가방']], []).length === 1);
ok(sideWarnings([], [['장면1.ai', 'a tote bag on a table']]).length === 1);
eq(sideWarnings([], [['장면1.ai', 'a flat tote bag']]), []);
ok(checkSpec({ ...f, scenes: [{ ...f.scenes[0], text: '옆면까지 넉넉한 가방?' }, f.scenes[1], f.scenes[2]] }).warnings.some(w => w.startsWith('옆면 경고')));

// 출력 전 검사표
const good = { duration: 13, aspect: '9:16', platform: 'shorts', scenes: [{ text: '행사 전날, 가방이 모자라면?', start: 0, end: 4 }], hasAiVoice: true, aiLabels: ['AI 목소리 · 실제 사람 아님'], forbidden: ['금지'], silences: [] };
eq(Precheck.check(good).ok, true);
eq(Precheck.check({ ...good, duration: 70 }).rows[0].result, '실패');
eq(Precheck.check({ ...good, duration: 18 }).rows[0].result, '주의');
eq(Precheck.check({ ...good, aiLabels: [] }).ok, false);
eq(Precheck.check({ ...good, scenes: [{ text: '금지 낱말', start: 0, end: 3 }] }).ok, false);
ok(!Precheck.check({ ...good, hideWords: true, scenes: [{ text: '금지', start: 0, end: 3 }] }).rows.find(r => r.name === '금지어').note.includes("'금지'"));
eq(Precheck.check({ ...good, scenes: [{ text: '가'.repeat(70), start: 0, end: 10 }] }).rows[1].result, '실패');
eq(Precheck.check({ ...good, silences: [{ start: 5, end: 7 }] }).ok, false);
eq(Precheck.check({ ...good, silences: [{ start: 12.5, end: 13 }] }).ok, true);   // 끝 화면 무음은 뺌
eq(Precheck.check({ ...good, silences: undefined }).rows[2].result, '주의');

// 일괄 제작: csv · md 읽기 → 기획 폴더
const csv = '﻿제목,1막,2막,3막,사진1,질문B\n"축제 가방, 첫 편",축제 전날 가방이 없다면?,,,assets/ecolever/product-1color.jpg,몇 장부터?\n둘째,회의 가방이 모자라면?,,,,\n';
const items = fromCsv(csv);
eq(items.length, 2); eq(items[0].title, '축제 가방, 첫 편'); eq(items[0].hookB, '몇 장부터?');
const md = '# 대본\n## 첫 편\n1막: 박람회 전날 가방이 모자라면?\n- 사진: assets/ecolever/a.jpg\n- B: 몇 장부터 되나요?\n## 둘째 편\n세미나 가방, 어디서 구하죠?\n';
const mi = fromMd(md);
eq(mi.length, 2); eq(mi[0].lines, ['박람회 전날 가방이 모자라면?']); eq(mi[0].photos, ['assets/ecolever/a.jpg']); eq(mi[0].hookB, '몇 장부터 되나요?');
const jd = fs.mkdtempSync(path.join(os.tmpdir(), 'jobs-'));
const jobs = writeJobs(items, { brand: 'ecolever', jobsDir: jd, date: '2026-12-11' });
eq(jobs.map(j => path.basename(j.dir)), ['2026-12-11-ecolever-b01', '2026-12-11-ecolever-b02']);
const s1 = JSON.parse(fs.readFileSync(path.join(jobs[0].dir, 'spec.json'), 'utf8'));
eq(s1.scenes[0].image, '../../assets/ecolever/product-1color.jpg');
eq(s1.scenes[1].text, FORMULA.acts[1].text);
eq(s1.ab, ['축제 전날 가방이 없다면?', '몇 장부터?']);
fs.rmSync(jd, { recursive: true, force: true }); fs.rmSync(tmpPriv, { recursive: true, force: true });

// ttuk-promo 가 시작부터 멈추지 않는지(2.4.0 첫 push 의 spec 순서 오류 재발 방지): 70초 기획 → 출력 전 검사에서 끝 코드 5
{
  const { spawnSync } = require('child_process');
  const jdir = path.join(__dirname, '..', 'promo', 'jobs', 'zz-precheck-test');
  fs.mkdirSync(jdir, { recursive: true });
  fs.writeFileSync(path.join(jdir, 'spec.json'), JSON.stringify({ brand: 'ecolever', scenes: Array.from({ length: 10 }, (_, i) => ({ text: '장면 ' + i, duration: 7 })) }));
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'tools', 'ttuk-promo.js'), jdir, '-o', os.tmpdir()], { encoding: 'utf8' });
  fs.rmSync(jdir, { recursive: true, force: true });
  eq(r.status, 5); ok(/출력 전 검사 실패/.test(r.stderr));
}
console.log('통과 ' + n);
