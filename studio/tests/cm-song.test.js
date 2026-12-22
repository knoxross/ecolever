// node tests/cm-song.test.js — 음악 칸: 악보 읽기 · 박자 · MIDI · 가사 금지어 · 자막 파일
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os');
const S = require('../tools/cm/song.js'), Y = require('../tools/cm/synth.js'), CM = require('../tools/ttuk-cm.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

ok(S.midi('C4') === 60 && S.midi('A4') === 69 && S.midi('Bb2') === 46 && S.midi('F#5') === 78, '음 이름');
ok(JSON.stringify(S.chord('Am').iv) === '[0,3,7]' && S.chord('G/B').bass === 11 && S.chord('Fmaj7').iv.length === 4, '코드');
assert.throws(() => S.chord('H7')); n++;
const bar = S.parseBar('E5/.5 r/.5 G5/1 A5/2'); ok(bar.beats === 4 && bar.notes.length === 3 && bar.notes[1].beat === 1, '마디 읽기');

const song = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'cm', '에코레버-15초.json'), 'utf8'));
const P = S.plan(song);
ok(P.bad.length === 0, '에코레버 악보 문제 없음: ' + P.bad.join('/'));
ok(Math.abs(P.total - 15) < 1e-9, '15초 정확히');
ok(P.lines.length === 4 && Math.abs(P.lines[1].t - 3.75) < 1e-9, '가사 2줄은 3마디 첫 박(3.75초)');
ok(S.lyricProblems(song).length === 0, '가사 금지어 없음');
ok(song.lyrics.every(l => /(에코레버|50개|100장|매일 드는 가방|에코백)/.test(l.text)), '가사 범위');

const bad = JSON.parse(JSON.stringify(song)); bad.melody[1] = 'C5/1';
ok(S.plan(bad).bad.some(x => x.includes('박자 합')), '박자 합 틀리면 막음');
const over = JSON.parse(JSON.stringify(song)); over.chords.push('C');
ok(S.plan(over).bad.some(x => x.includes('15초')), '15초 넘으면 막음');
const ov = JSON.parse(JSON.stringify(song)); ov.lyrics[0].beats = 10;
ok(S.plan(ov).bad.some(x => x.includes('겹침')), '가사 칸 겹침 막음');
for (const w of ['개당 1,000원', '무료로', '무지 가방', '친환경 가방', '오늘만']) {
  const s2 = JSON.parse(JSON.stringify(song)); s2.lyrics[0].text = w; ok(S.lyricProblems(s2).length > 0, '금지어 막음: ' + w);
}

const T = S.arrange(song, P);
ok(T.find(t => t.ch === 9).notes.length > 50 && T.find(t => t.name.startsWith('멜로디')).notes.length === 13, '편곡');
ok(T.every(t => t.notes.every(x => x.t >= 0 && x.t < P.total && x.n >= 24 && x.n <= 108)), '음표가 곡 안·음역 안');
const mid = S.midiFile(T, P.bpm);
ok(mid.slice(0, 4).toString() === 'MThd' && mid.readUInt16BE(10) === T.length + 1, 'MIDI 머리');
let p = 14, tracks = 0; while (p < mid.length) { ok(mid.slice(p, p + 4).toString() === 'MTrk', 'MTrk'); p += 8 + mid.readUInt32BE(p + 4); tracks++; }
ok(p === mid.length && tracks === T.length + 1, 'MIDI 조각 길이 맞음');

const A = Y.render(T, P.total);
let pk = 0, e = 0; for (let i = 0; i < A.L.length; i++) { pk = Math.max(pk, Math.abs(A.L[i])); e += A.L[i] * A.L[i]; }
ok(pk > 0.3 && pk <= 0.9, '내장 합성: 소리 크기 ' + pk.toFixed(2));
ok(Math.sqrt(e / A.L.length) > 0.03, '내장 합성: 조용한 파일 아님');
const A2 = Y.render(T, P.total); ok(A2.L[50000] === A.L[50000], '같은 씨앗 = 같은 소리');
const wv = Y.wav16({ L: A.L.slice(0, 100), R: A.R.slice(0, 100) }); ok(wv.length === 444 && wv.slice(0, 4).toString() === 'RIFF', 'wav');

ok(CM.AI_LABEL === 'AI 목소리 · 실제 사람 아님' && CM.MAX_TEMPO <= 1.1, 'C-38 표시 문구·빠르기 1.1배 상한');
const f = path.join(os.tmpdir(), 'cm-test.ass'); CM.assFile(P, f, CM.AI_LABEL);
const ass = fs.readFileSync(f, 'utf8'); ok((ass.match(/Dialogue: 0/g) || []).length === 4 && ass.includes('로고 인쇄도 100장부터') && ass.includes('AI 목소리 · 실제 사람 아님'), '자막 파일');
ok(CM.similar('아침 일곱 시, 문을 엽니다!', '아침 7시 문을 엽니다.') === 1 && CM.similar('우리 구 소식을, 세 줄로!', '우리 구소식을 3줄로') === 1 && CM.similar('식빵 하나, 크림빵 둘!', '식빵 1, 크림빵 2') === 1, '고유어 숫자 받아쓰기');
ok(CM.similar('골목 끝, 초록 간판!', '골목길 초록 간판') < 0.9, '틀린 낱말은 그대로 틀림');
const isBad = t => S.lyricProblems({ lyrics: [{ text: t, say: t }] }).length > 0;
ok(isBad('동네 신문 지마당') && isBad('면역에 좋은 빵') && isBad('다이어트 효과') && !isBad('지마당, 같이 사는 동네'), '신문·건강 효능 금지어');
for (const sf of ['지마당-15초.json', '예시-동네빵집-30초.json']) { const s2 = JSON.parse(fs.readFileSync(path.join(__dirname, '../cm', sf), 'utf8')), P2 = S.plan(s2); ok(!P2.bad.length && !S.lyricProblems(s2).length && P2.total <= s2.maxSec + 0.01, '시범 악보 ' + sf); }
CM.setRatio('16:9'); CM.assFile(P, f, 'AI 목소리');
const ass2 = fs.readFileSync(f, 'utf8'); ok(ass2.includes('PlayResX: 1920') && ass2.includes('PlayResY: 1080') && /Style: Lyric,Malgun Gothic,72,/.test(ass2), '16:9 자막 크기');
CM.setRatio('1:1'); CM.assFile(P, f, ''); ok(fs.readFileSync(f, 'utf8').includes('PlayResY: 1080'), '1:1 자막');
CM.setRatio('9:16'); ok(ass.includes('PlayResY: 1920') && /Style: Lyric,Malgun Gothic,86,.*,430,1/.test(ass), '9:16 그대로');
assert.throws(() => CM.setRatio('4:3')); n++;
ok(CM.similar('로고 없이, 오십 개부터!', '로고 없이 50개부터') === 1 && CM.similar('백 장', '100장') === 1 && CM.similar('에코레버', '에코백') < 0.8, '받아쓰기 일치율');
console.log('통과 ' + n);
