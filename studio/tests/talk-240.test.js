// node tests/talk-240.test.js — 2.4.0 사람처럼 읽기 · 귀 검사 기준 · 준비 단계(낱말 자막·A/B·AI 표시)
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const Talk = require('../www/js/talk.js');
const { shortTermJump, missingWords } = require('../tools/ear-check.js');
const { before, afterPlan, abSplit, withUtm } = require('../tools/voice-prep.js');
let n = 0; const eq = (a, b) => { assert.strictEqual(a, b); n++; }, ok = v => { assert(v); n++; };

// 발음대로 읽기
eq(Talk.convert('국민과 협력할 수 있어요.'), '궁민과 혐녁할 쑤 있어요.');
eq(Talk.convert('6시에 3명'), '여섯 시에 세 명');
eq(Talk.convert('1,000원'), '천원');
ok(Talk.convert('40×37cm').includes('곱하기'));
eq(Talk.convert('합니다'), '함니다');
// 기사체 → 말투
eq(Talk.toTalk('공장이 섰다.'), '공장이 섰어요.');
eq(Talk.toTalk('오래 쓴다.'), '오래 써요.');
eq(Talk.toTalk('에코백이다.'), '에코백이에요.');
eq(Talk.toTalk('나무다.'), '나무예요.');
eq(Talk.toTalk('가방입니다.'), '가방이에요.');
eq(Talk.toTalk('있습니다.'), '있어요.');
eq(Talk.toTalk('합니다.'), '해요.');
eq(Talk.toTalk('된다.'), '돼요.');
eq(Talk.toTalk('좋다!'), '좋아요!');
eq(Talk.toTalk('좋아요?'), '좋아요?');
eq(Talk.toTalk('첫 줄이다\n둘째 줄이다.'), '첫 줄이에요\n둘째 줄이에요.');
// 억양 SSML: 쉼표 0.2초·문장 끝 0.4초, 끝 낱말 내려 닫음
const s = Talk.ssml('거친 황마는 질겨서, 오래 써요.');
ok(s.includes('<break time="200ms"/>') && s.endsWith('<break time="400ms"/>') && s.includes('pitch="-20%"'));

// 귀 검사: 3초 단기 크기 1초 사이 변화
const flat = Array.from({ length: 80 }, (_, i) => [i * 0.1, -14]);
eq(shortTermJump(flat).jump, 0);
const step = flat.map(([t, v]) => [t, t >= 5 ? -9 : v]);
ok(shortTermJump(step).jump >= 5);
ok(shortTermJump(flat.map(([t]) => [t, t >= 5 ? -60 : -14])).jump === 0);   // 조용한 곳(-40 아래)은 뺌
// 받아쓰기 틀린 낱말
eq(missingWords('거친 황마는 질겨서 오래 써요', '거친 황마는 즐겨서 오래 써요').join(), '질겨서');
eq(missingWords('50개부터 만들어요', '오십 개부터 만들어요').length, 0);
eq(missingWords('협력할 수 있어요', '혐녁할 쑤 있어요').length, 0);

// 준비 단계
const spec = { scenes: [{ text: '이 가방 무게는?', duration: 2.4 }, { text: '약 35그램이다', duration: 3.0 }] };
const voice = { talk: true, lines: [{ who: '여', scene: 1 }, { who: '여', scene: 2 }] };
eq(before(spec, voice).length, 0);
eq(spec.aiVoice, 'AI 목소리 · 실제 사람 아님');   // C-38 (12/18)
eq(voice.lines[1].say, '약 35그램이에요');
eq(before({ scenes: [{ text: '무게', duration: 2 }] }, { lines: [{ who: '여', scene: 1 }] }).length, 1);   // 첫 대사가 질문이 아님
const off = { aiVoice: false, scenes: [{ text: '왜?' }] }; before(off, { lines: [] }); eq(off.aiVoice, false);
eq(afterPlan(spec, { lines: [{ scene: 1, start: 0.3, end: 1.9 }, { scene: 2, start: 2.6, end: 4.4 }] }), 2);
eq(JSON.stringify(spec.scenes[1].wordSync), JSON.stringify({ from: 0.2, to: 2 }));
eq(withUtm('https://x.kr/?utm_source=a', 'b'), 'https://x.kr/?utm_source=a&utm_content=b');
eq(withUtm('https://x.kr/?utm_content=z&k=1', 'a'), 'https://x.kr/?k=1&utm_content=a');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-')), job = path.join(tmp, 'job');
fs.mkdirSync(job); fs.writeFileSync(path.join(job, 'spec.json'), JSON.stringify({ ab: ['무게는?', '몇 그램일까요?'], hook: '무게는?', upload: { link: 'https://www.ecolever.co.kr/' }, scenes: [{ text: '무게는?' }, { text: '35그램' }] }));
fs.writeFileSync(path.join(job, 'voice.json'), JSON.stringify({ lines: [{ who: '여', scene: 1, text: '무게는?' }, { who: '여', scene: 2 }] }));
fs.writeFileSync(path.join(job, 'caption.md'), 'x');
const [A, B] = abSplit(job);
const sa = JSON.parse(fs.readFileSync(path.join(A, 'spec.json'))), sb = JSON.parse(fs.readFileSync(path.join(B, 'spec.json')));
eq(sa.scenes[0].text, '무게는?'); eq(sb.scenes[0].text, '몇 그램일까요?'); eq(sb.hook, '몇 그램일까요?');
eq(sa.scenes[1].text, sb.scenes[1].text);                                 // 첫 1초 문장만 다름
ok(sb.upload.link.endsWith('utm_content=b') && sa.abVariant === 'A' && !('ab' in sa));
eq(JSON.parse(fs.readFileSync(path.join(B, 'voice.json'))).lines[0].say, '몇 그램일까요?');
ok(fs.existsSync(path.join(B, 'caption.md')));
assert.throws(() => { fs.writeFileSync(path.join(job, 'spec.json'), JSON.stringify({ ab: ['무게', '몇?'], scenes: [{ text: 'a' }] })); abSplit(job); });
fs.rmSync(tmp, { recursive: true, force: true });
console.log('통과 ' + n);
