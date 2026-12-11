/* 영상뚝딱 2.4.0 — 잘된 공식 템플릿 (앱 · 명령줄 공용)
 * '행사 담당자의 실패 장면 → 50장부터 → 그날 견적' 3막 11~15초 틀.
 *   1막 0~4초  : 실패 장면 + 첫 1초 질문(물음표)
 *   2막 4~8.5초: 로고 인쇄 없이 50장부터
 *   3막 ~13초  : 문의하면 그날 견적 (문의 컷)
 * formulaSpec({ brand, lines:[1막,2막,3막], photos:[…], hookB }) → spec.json 객체
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.Formula = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const FORMULA = {
    id: 'event-fail',
    label: '🎯 잘된 공식: 실패 장면 → 50장부터 → 그날 견적',
    acts: [
      { act: 1, duration: 4.0, text: '행사 전날, 가방이 모자라면?', note: '행사 담당자의 실패 장면(빈 상자·모자란 가방)' },
      { act: 2, duration: 4.5, text: '로고 인쇄 없이 50장부터 만들어요', note: '같은 사람, 가방을 받는 장면' },
      { act: 3, duration: 4.5, text: '문의하면 그날 견적 드려요', note: '다음 날 행사장 + 문의 컷' },
    ],
  };
  const total = () => FORMULA.acts.reduce((t, a) => t + a.duration, 0);   // 13초
  function formulaSpec({ brand = 'ecolever', topic = '', lines = [], photos = [], hookB = '', link = '' } = {}) {
    const scenes = FORMULA.acts.map((a, i) => {
      const s = { act: a.act, duration: a.duration, text: String(lines[i] || a.text).trim() };
      if (photos[i]) s.image = photos[i];
      return s;
    });
    const hook = /[?？]$/.test(scenes[0].text) ? scenes[0].text : '';
    const spec = { brand, topic: topic || scenes[0].text, story: true, hook: hook || undefined, scenes, outputs: 'social3', formula: FORMULA.id };
    if (hookB && hook) spec.ab = [hook, /[?？]$/.test(hookB) ? hookB : hookB + '?'];
    if (link) spec.upload = { link };
    return spec;
  }
  return { FORMULA, formulaSpec, total };
});
