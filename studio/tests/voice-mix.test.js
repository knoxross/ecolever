// node tests/voice-mix.test.js — 대사 글·시간 규칙
const assert = require('assert'); const { checkScript, checkSong } = require('../tools/voice-mix.js');
const spec = { scenes: [{ text: '될까요?', sub: '' }, { text: '1칼라\n1,000원', sub: '부가세 별도' }] };
const ok = () => ({ lines: [{ scene: 1, who: '여', text: '될까요?', start: 0.3, end: 1.8 }, { scene: 2, who: '남', text: '1칼라 1,000원 부가세 별도', start: 2, end: 4 }] });
const t = f => { const s = ok(); f(s.lines); return checkScript(s, spec, 5).join('/'); };
assert.strictEqual(t(() => {}), '');
assert(t(l => { l[0].start = 0.1; }).includes('숨'));
assert(t(l => { l[0].start = 1.2; }).includes('첫 1초'));
assert(t(l => { l[0].text = '됩니다'; }).includes('질문'));
assert(t(l => { l[1].start = 1.7; }).includes('겹치'));
assert(t(l => { l[1].text = '1칼라 1,000원'; }).includes('부가세'));
assert(t(l => { l[1].text = '다른 글'; }).includes('자막과 다른'));
assert(t(l => { l[1].end = 6; }).includes('영상보다'));
assert(t(l => { l[0].who = '아이'; }).includes('who'));
const g = o => checkSong(Object.assign({ from: 17.3, to: 27.8, at: 0.05, phrases: [{ from: 17.3, to: 21.3, text: 'a' }, { from: 21.3, to: 27.8, text: 'b' }] }, o), 10.6).join('/');
assert.strictEqual(g({}), '');
assert(g({ to: 25 }).includes('문장'));
assert(g({ from: 18.5 }).includes('문장'));
assert(g({ at: 0.3 }).includes('0.1초 안'));        // 귀 검사: 첫 1초에 소리(12/2)
assert(g({ to: 28.0 }).includes('영상보다'));
assert(g({ phrases: [] }).includes('phrases'));
console.log('통과 15');
