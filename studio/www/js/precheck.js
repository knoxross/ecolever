/* 영상뚝딱 2.4.0 — 출력 전 자동 검사표 (앱 · 명령줄 공용, 순수 함수)
 * 보는 것: ① 길이 ② 자막 넘침 ③ 무음 구간 ④ AI 표시 ⑤ 금지어
 * 결과: rows = [{ name, result: '통과'|'주의'|'실패', note }], ok = 실패 0
 * 실패가 하나라도 있으면 출력을 막는다(앱: 내보내기 멈춤, 명령줄: 끝 코드 5).
 */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.Precheck = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // 플랫폼별 길이(초): 홍보 기준 11~15초(총괄 12/7), 그 밖은 주의·실패
  const LEN = {
    promo: { good: [11, 15], hard: [6, 30] },
    shorts: { good: [11, 15], hard: [3, 60] },
    reels: { good: [11, 15], hard: [3, 90] },
    tiktok: { good: [11, 15], hard: [3, 180] },
    youtube: { good: [0, Infinity], hard: [1, Infinity] },
  };
  // 자막 넘침: 줄마다 글자 수(9:16 기준 한 줄 16자, 16:9 는 26자), 줄 수 3줄 넘으면 실패
  function overflow(text, aspect) {
    const per = aspect === '16:9' ? 26 : aspect === '1:1' || aspect === '4:5' ? 20 : 16;
    const lines = String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
    const wrapped = lines.reduce((n, l) => n + Math.max(1, Math.ceil([...l].length / per)), 0);
    const longest = Math.max(0, ...lines.map(l => [...l].length));
    return { wrapped, longest, per };
  }
  // 무음 구간: silences = [{start, end}] (초). 영상 가운데 1.5초 넘는 무음은 실패, 0.8초 넘으면 주의. 끝 0.6초 무음(끝 화면)은 뺌
  function silenceRule(silences, dur) {
    const mid = (silences || []).filter(s => s.start > 0.4 && s.end < dur - 0.6).map(s => ({ ...s, len: s.end - s.start }));
    const worst = mid.reduce((a, s) => (s.len > a.len ? s : a), { len: 0 });
    if (worst.len > 1.5) return ['실패', `${worst.start.toFixed(1)}~${worst.end.toFixed(1)}초 무음 ${worst.len.toFixed(1)}초`];
    if (worst.len > 0.8) return ['주의', `${worst.start.toFixed(1)}초부터 ${worst.len.toFixed(1)}초 무음`];
    return ['통과', mid.length ? `가장 긴 무음 ${worst.len.toFixed(1)}초` : '가운데 무음 없음'];
  }
  /**
   * @param {object} v { duration, aspect, platform, scenes:[{text, sub, start, end}], overlays:[{text}],
   *                     hasAiVoice, hasAiScene, aiLabels:[string], forbidden:[string], silences?:[{start,end}] }
   */
  function check(v) {
    const rows = [], add = (name, result, note) => rows.push({ name, result, note });
    const dur = +v.duration || 0, L = LEN[v.platform] || LEN.shorts;
    // ① 길이
    if (dur < L.hard[0] || dur > L.hard[1]) add('길이', '실패', `${dur.toFixed(1)}초 (${L.hard[0]}~${L.hard[1]}초 밖)`);
    else if (dur < L.good[0] || dur > L.good[1]) add('길이', '주의', `${dur.toFixed(1)}초 (권장 ${L.good[0]}~${L.good[1]}초)`);
    else add('길이', '통과', `${dur.toFixed(1)}초`);
    // ② 자막 넘침
    const over = [];
    (v.scenes || []).forEach((s, i) => {
      // 보조 글(sub)은 본 자막의 약 절반 크기로 그려지므로 한 줄에 두 배 글자가 들어감 → 줄 수를 절반으로 셈
      const o = overflow(s.text, v.aspect), os = overflow(s.sub, v.aspect), lines = o.wrapped + Math.ceil(os.wrapped / 2);
      if (o.wrapped > 3 || lines > 4) over.push(`장면${i + 1} ${o.wrapped}줄${s.sub ? ` + 작은 글 ${os.wrapped}줄` : ''}`);
      const sec = (s.end - s.start) || 0, chars = [...String(s.text || '').replace(/\s/g, '')].length;
      if (sec > 0 && chars / sec > 9) over.push(`장면${i + 1} 1초에 ${(chars / sec).toFixed(0)}자(읽기 빠름)`);
    });
    (v.overlays || []).forEach((o, i) => { const x = overflow(o.text, v.aspect); if (x.wrapped > 3) over.push(`글자${i + 1} ${x.wrapped}줄`); });
    add('자막 넘침', over.length ? '실패' : '통과', over.length ? over.join(' · ') : '모든 자막 3줄 안쪽');
    // ③ 무음 구간 (출력 뒤에만 알 수 있음 — 앱에서는 목소리 칸 비었는지로 대신)
    if (Array.isArray(v.silences)) { const [r, n] = silenceRule(v.silences, dur); add('무음 구간', r, n); }
    else add('무음 구간', '주의', '만든 뒤 확인(명령줄 ear-check·ttuk-promo 가 봄)');
    // ④ AI 표시
    const labels = (v.aiLabels || []).map(String);
    const need = [];
    if (v.hasAiVoice && !labels.some(t => /AI\s*목소리|AI\s*음성|AI 사용/.test(t))) need.push('AI 목소리');
    if (v.hasAiScene && !labels.some(t => /AI\s*(제작|생성|사용)/.test(t))) need.push('AI 제작');
    add('AI 표시', need.length ? '실패' : '통과', need.length ? `화면에 '${need.join("'·'")}' 표시 없음` : (v.hasAiVoice || v.hasAiScene ? '표시 있음' : 'AI 쓰지 않음'));
    // ④-2 2.4.1 자료사진+출처: 출처 칸이 빈 장면이 있으면 멈춤(문구에 출처 줄이 빠지지 않게)
    if (Array.isArray(v.missingSource)) add('자료사진 출처', v.missingSource.length ? '실패' : '통과', v.missingSource.length ? `${v.missingSource.join('·')}번 장면 출처 칸 비어 있음` : '빈 출처 없음');
    // ⑤ 금지어
    const words = [...new Set((v.forbidden || []).map(String).filter(Boolean))];
    const all = [...(v.scenes || []).flatMap((s, i) => [[`장면${i + 1}`, s.text], [`장면${i + 1}`, s.sub], [`장면${i + 1} 대사`, s.narration]]), ...(v.overlays || []).map((o, i) => [`글자${i + 1}`, o.text])].filter(x => x[1]);
    const hit = [];
    for (const [where, t] of all) for (const w of words) if (String(t).toLowerCase().includes(w.toLowerCase())) hit.push(`${v.hideWords ? '(비공개 목록)' : `'${w}'`} ${where}`);
    add('금지어', hit.length ? '실패' : '통과', hit.length ? hit.join(' · ') : `${words.length}개 낱말 없음`);
    // ⑥ 12/16 총괄(정본 E-11): 에코레버는 우리 제품을 '가방'이라 부르지 않음 — 화면 글자·대사·제목·설명·캡션에 '가방' 0건.
    //    예외(손님이 가진 다른 가방): GABANG_OK 낱말 목록. 그 밖의 '가방'은 실패.
    if (v.noGabang) {
      const texts = [...all, ...(v.texts || [])];
      const g = texts.filter(([, t]) => hasGabang(t)).map(([w]) => w);
      add('가방 0건(E-11)', g.length ? '실패' : '통과', g.length ? [...new Set(g)].join(' · ') : '화면 글자·대사·제목·설명 0건');
    }
    return { ok: !rows.some(r => r.result === '실패'), rows };
  }
  // 손님 가방 예외 낱말(총괄 12/16): 이 낱말 안의 '가방'은 셈하지 않음
  const GABANG_OK = ['책가방', '가방 속', '서류 가방'];
  function hasGabang(t) {
    let s = String(t || '');
    for (const w of GABANG_OK) s = s.split(w).join('');
    return /가방/.test(s);
  }
  const table = rows => rows.map(r => `${r.result === '통과' ? '○' : r.result === '주의' ? '△' : '×'} ${r.name} — ${r.note}`).join('\n');
  // 2.4.1 기획(spec) 장면의 표시 값 맞추기: "label": "없음"|"AI 생성"|"자료사진"|"자료사진+출처" (영문 none·ai·photo·photo-src 도 됨),
  // 출처는 "source". 예전 "aiLabel": true · "ai": true 는 AI 생성. 돌려주는 값 { label: ''|'ai'|'photo'|'photo-src', src }
  function sceneLabel(s) {
    if (!s || typeof s !== 'object') return { label: '', src: '' };
    const raw = String(s.label == null ? '' : s.label).replace(/\s/g, '').toLowerCase();
    const src = String(s.source || s.labelSrc || '').trim().slice(0, 60);
    let label = { '': '', '없음': '', none: '', ai: 'ai', 'ai생성': 'ai', '자료사진': 'photo', photo: 'photo', '자료사진+출처': 'photo-src', 'photo-src': 'photo-src', 'photo+src': 'photo-src' }[raw];
    if (label === undefined) label = '';
    if (!label && (s.aiLabel || s.ai)) label = 'ai';
    if (label === 'photo' && src) label = 'photo-src';   // 출처를 적었으면 출처 줄까지
    return { label, src };
  }
  return { check, table, overflow, silenceRule, LEN, sceneLabel, hasGabang, GABANG_OK };
});
