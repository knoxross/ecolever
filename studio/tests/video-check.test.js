// node tests/video-check.test.js — 영상 검사의 글자 규칙과 겹침 계산
const assert = require('assert'); const { wordRules, hits } = require('../tools/video-check.js');
const w = t => wordRules([{ where: 'x', text: t }]);
assert.deepStrictEqual(w('로고 인쇄 없이 50개부터 1칼라 장당 1,000원 · 부가세 별도'), []);
assert(w('장당 1,000원')[0].includes('부가세'));
assert(w('장당 900원 부가세 별도')[0].includes('대조표'));
assert(w('50개부터 주문')[0].includes('로고 인쇄 없이'));
assert.deepStrictEqual(w('로고 인쇄는 10,000개부터'), []);
assert.deepStrictEqual(w('탄소중립포인트 기본 1회 50원'), []);
assert(w('무료 배송').some(x => x.includes('금지어')));
assert(w('생분해 원단').some(x => x.includes('금지어')));
assert.strictEqual(hits({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 0, w: 10, h: 10 }), 0.5);
assert.strictEqual(hits({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 5, h: 5 }), 0);
console.log('통과 10');
