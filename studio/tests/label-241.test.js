// node tests/label-241.test.js — 2.4.1 장면 표시: 없음 / AI 생성 / 자료사진 / 자료사진+출처
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const Precheck = require('../www/js/precheck.js');
let n = 0; const eq = (a, b) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null))); n++; };   // vm 안 배열도 비교되게

// 기획(spec) 값 맞추기
const L = s => Precheck.sceneLabel(s);
eq(L({}), { label: '', src: '' });
eq(L({ label: '없음' }), { label: '', src: '' });
eq(L({ label: 'AI 생성' }), { label: 'ai', src: '' });
eq(L({ label: 'ai' }), { label: 'ai', src: '' });
eq(L({ aiLabel: true }), { label: 'ai', src: '' });
eq(L({ label: '자료사진' }), { label: 'photo', src: '' });
eq(L({ label: '자료사진+출처', source: '픽사베이' }), { label: 'photo-src', src: '픽사베이' });
eq(L({ label: '자료사진 + 출처' }), { label: 'photo-src', src: '' });
eq(L({ label: 'photo', source: 'Unsplash' }), { label: 'photo-src', src: 'Unsplash' });   // 출처를 적으면 출처 줄까지
eq(L({ label: '이상한 값' }), { label: '', src: '' });

// 출력 전 검사: 출처 빈 장면이 있으면 실패, 없으면 통과
const base = { duration: 13, aspect: '9:16', platform: 'shorts', scenes: [{ text: '가', start: 0, end: 4 }], aiLabels: [] };
const rowOf = r => r.rows.find(x => x.name === '자료사진 출처');
eq(rowOf(Precheck.check({ ...base, missingSource: [2] })).result, '실패');
eq(Precheck.check({ ...base, missingSource: [2] }).ok, false);
eq(rowOf(Precheck.check({ ...base, missingSource: [] })).result, '통과');
eq(rowOf(Precheck.check(base)), undefined);   // 예전 호출(값 없음)은 줄 자체가 없음
// AI 생성 장면은 AI 표시에 셈
eq(Precheck.check({ ...base, hasAiScene: true, aiLabels: ['AI 생성'] }).rows.find(x => x.name === 'AI 표시').result, '통과');

// core.js 의 화면 글자·문구 줄(브라우저 코드라 함수 부분만 떼어 실행)
const src = fs.readFileSync(path.join(__dirname, '../www/js/core.js'), 'utf8');
const a = src.indexOf('const SCENE_LABELS'), b = src.indexOf('/* 자료사진 표기', a);
const ctx = {}; vm.createContext(ctx); vm.runInContext(src.slice(a, b) + ';this.sceneMark=sceneMark;this.sceneLabelLines=sceneLabelLines;this.SCENE_LABELS=SCENE_LABELS;', ctx);
eq(ctx.SCENE_LABELS.map(x => x.label), ['없음', 'AI 생성', '자료사진', '자료사진+출처']);
eq(['', 'ai', 'photo', 'photo-src'].map(l => ctx.sceneMark({ label: l })), ['', 'AI 생성', '자료사진', '자료사진']);
eq(ctx.sceneLabelLines([{ label: 'photo-src', labelSrc: '픽사베이' }, { label: '' }, { label: 'photo-src', labelSrc: '픽사베이' }, { label: 'ai' }, { label: 'photo' }, { label: 'photo-src' }]),
  ['자료사진 출처: 픽사베이 (1·3번 장면)', 'AI 생성 (4번 장면)', '자료사진 (5번 장면)', '자료사진 출처: (출처 적기) (6번 장면)']);
eq(ctx.sceneLabelLines([{ label: '' }]), []);

// 12/18 AI 목소리 표시 통일(C-38): 모든 도구가 같은 문구
const C38 = 'AI 목소리 · 실제 사람 아님';
eq(Precheck.AI_VOICE_LABEL, C38);
eq(Precheck.aiVoiceLabel(true), C38);
eq(Precheck.aiVoiceLabel('AI 목소리'), C38);
eq(Precheck.aiVoiceLabel(' AI 음성 '), C38);
eq(Precheck.aiVoiceLabel(false), '');
eq(Precheck.aiVoiceLabel(''), '');
eq(Precheck.aiVoiceLabel('예시 · AI 목소리 · 실제 사람 아님'), '예시 · AI 목소리 · 실제 사람 아님');
const aiRow = labels => Precheck.check({ ...base, hasAiVoice: true, aiLabels: labels }).rows.find(r => r.name === 'AI 표시').result;
eq(aiRow([C38]), '통과');
eq(aiRow(['AI 목소리']), '실패');   // 옛 문구는 멈춤
eq(aiRow([]), '실패');
eq(require('../tools/ttuk-cm.js').AI_LABEL, C38);   // 음악 칸(CM)도 같은 문구

console.log(`label-241: ${n}개 통과`);
