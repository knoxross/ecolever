// node tests/video-check.test.js — 영상 검사의 글자 규칙과 겹침 계산
const assert = require('assert'); const { wordRules, hits, voiceRule } = require('../tools/video-check.js');
const w = t => wordRules([{ where: 'x', text: t }]);
// E-19(1e7ef26): 공개 영상에는 가격을 쓰지 않음 → 키트 금지어 '1,000원'·'부가세 별도'가 걸려야 함
assert(w('로고 인쇄 없이 50개부터 1칼라 장당 1,000원 · 부가세 별도').some(x => x.includes("금지어 '1,000원'")));
assert(w('장당 1,000원').some(x => x.includes('가격 0')));
// 2.5.0(E-38): '부가세'가 붙어도 가격이면 실패
assert(w('1칼라 1,000원(부가세 별도)').some(x => x.includes("가격 '1,000원'")));
assert(w('50개 5만 원 부가세 별도').some(x => x.includes('가격 0')));
assert(w('장당 900원 부가세 별도').some(x => x.includes('가격 0')));
assert(w('50개부터 주문')[0].includes('로고 인쇄 없이'));
assert.deepStrictEqual(w('로고 인쇄는 10,000개부터'), []);
assert.deepStrictEqual(w('탄소중립포인트 기본 1회 50원'), []);
assert(w('무료 배송').some(x => x.includes('금지어')));
assert(w('생분해 원단').some(x => x.includes('금지어')));
assert.strictEqual(hits({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 0, w: 10, h: 10 }), 0.5);
assert.strictEqual(hits({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 5, h: 5 }), 0);
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-')), mp4 = path.join(d, 'a.mp4'); fs.writeFileSync(mp4, 'x');
const spec = { scenes: [{ text: '될까요?' }] }, side = o => fs.writeFileSync(mp4 + '.voice.json', JSON.stringify(Object.assign({ sha256: crypto.createHash('sha256').update('x').digest('hex'), lines: [{ scene: 1, text: '될까요?' }] }, o)));
assert.strictEqual(voiceRule(mp4, {}, spec)[0], '실패');
assert.strictEqual(voiceRule(mp4, { noVoice: '현장 소리만 씀' }, spec)[0], '통과');
side({}); assert.strictEqual(voiceRule(mp4, {}, spec)[0], '통과');
side({ trial: true }); assert.strictEqual(voiceRule(mp4, {}, spec)[0], '주의');
side({ sha256: '0' }); assert.strictEqual(voiceRule(mp4, {}, spec)[0], '실패');
side({ lines: [{ scene: 1, text: '다른 글' }] }); assert.strictEqual(voiceRule(mp4, {}, spec)[0], '실패');
fs.rmSync(d, { recursive: true, force: true });
assert.deepStrictEqual(w('[샘플] 새로 만든 가방'), []);
assert(w('실물 샘플을 보내 드려요').some(x => x.includes('금지어')));
console.log('통과 20');
