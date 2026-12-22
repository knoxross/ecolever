// node tests/voice-c41.test.js — 기본 목소리(정본 C-41, 대표님 귀 판정 12/19): 여 F1 조정판 · 남 M1 기본, 숫자 한글 읽기
const assert = require('assert'), fs = require('fs'), path = require('path');
const VC = require('../tools/cm/voice.js');
let n = 0; const eq = (a, b) => { assert.deepStrictEqual(a, b); n++; };

// 기본값 = 판정 그대로
eq(VC.DEFAULT, { female: 'F1', male: 'M1' });
eq([VC.C41.F1.speed, VC.C41.F1.pause, VC.C41.F1.fall, VC.C41.F1.hangulNum], [0.92, 0.35, 1.5, true]);
eq([VC.C41.M1.speed, VC.C41.M1.pause, VC.C41.M1.fall, VC.C41.M1.hangulNum], [1.0, 0, 0, false]);
eq(VC.preset('F3').speed, 1.0);   // 다른 목소리는 고치지 않은 기본

// 숫자 → 한글
eq(VC.sino(100), '백'); eq(VC.sino(50), '오십'); eq(VC.sino(31), '삼십일'); eq(VC.sino(10000), '만'); eq(VC.sino(15000), '만오천');
eq(VC.hangulNum('로고 인쇄도 100장부터'), '로고 인쇄도 백장부터');
eq(VC.hangulNum('비 올 확률은 30%입니다'), '비 올 확률은 삼십 퍼센트입니다');
eq(VC.hangulNum('면 85.2%'), '면 팔십오 점 이 퍼센트');
eq(VC.hangulNum('1,000개'), '천개');
eq(VC.hangulNum('주트잎 60에 월계수잎 40.'), '주트잎 육십에 월계수잎 사십.');
eq(VC.hangulNum('숫자 없음'), '숫자 없음');

// 두 도구가 같은 설정을 씀(따로 적은 빠르기 없음)
const cm = fs.readFileSync(path.join(__dirname, '..', 'tools', 'ttuk-cm.js'), 'utf8');
const ts = fs.readFileSync(path.join(__dirname, '..', 'tools', 'teaser.js'), 'utf8');
eq(/VC\.speak\(/.test(cm) && /VC\.speak\(/.test(ts), true);
eq(/st3\(CB\.st\[who\], text, tmp, 1\.05\)/.test(cm), false);   // 옛 시험판 1.05배 없어짐
eq(/o\.engine === 'chatterbox'/.test(cm), true);                 // Chatterbox 는 고를 때만

console.log(`voice-c41: ${n}개 통과`);
