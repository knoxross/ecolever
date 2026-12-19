/* 영상뚝딱 기본 목소리 (정본 C-41, 대표님 귀 판정 12/19)
 *   여 = Supertonic 3 F1 조정판: 빠르기 0.92 · 쉼표·마침표 자리 쉼 0.35초 · 말끝 내림(마지막 0.35초 −1.5반음) · 숫자는 한글로 읽게 바꿈
 *   남 = Supertonic 3 M1 기본: 빠르기 1.0, 고치지 않음
 * 근거: 공유\목소리-비교-2026-12-19\지마당(블라인드 A~E, A=F1 조정판·D=M1 기본 채택), 레비아\조정판-3줄\비교표.md(만드는 법).
 * 새 영상부터 적용. 이미 공개된 영상은 그대로 둠.
 * 다른 목소리(F2~F5, M2~M5)는 기본 설정(빠르기 1.0, 조정 없음)으로 읽음.
 */
'use strict';
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');

const C41 = {
  F1: { speed: 0.92, pause: 0.35, fall: 1.5, hangulNum: true, name: 'Supertonic 3 F1 조정판(C-41)' },
  M1: { speed: 1.0, pause: 0, fall: 0, hangulNum: false, name: 'Supertonic 3 M1 기본(C-41)' },
};
const DEFAULT = { female: 'F1', male: 'M1' };
const FALL_SEC = 0.35, XF = 0.04, SR = 44100;
const ST_PY = path.join(__dirname, 'st3.py');

function preset(style) { return C41[style] || { speed: 1.0, pause: 0, fall: 0, hangulNum: false, name: `Supertonic 3 ${style} 기본` }; }

// 숫자 → 한글 읽기(한자어 수). 레비아 조정판: 아라비아 숫자는 '사십→사실'처럼 잘못 들림.
const DG = '영일이삼사오육칠팔구';
function sino(v) {
  let n = Number(v); if (!n) return '영';
  const out = [];
  for (const unit of ['', '만', '억', '조']) {
    const c = n % 10000; n = Math.floor(n / 10000);
    if (c) {
      let s = '';
      for (const [p, u] of [[1000, '천'], [100, '백'], [10, '십'], [1, '']]) { const d = Math.floor(c / p) % 10; if (d) s += (d === 1 && u ? '' : DG[d]) + u; }
      out.unshift((s === '일' && unit === '만' ? '' : s) + unit);   // 10000 = '만'(일만 아님)
    }
    if (!n) break;
  }
  return out.join('');
}
function hangulNum(t) {
  return String(t)
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(/(\d)\s*%/g, '$1 퍼센트')
    .replace(/(\d+)\.(\d+)/g, (m, a, b) => sino(a) + ' 점 ' + [...b].map(c => DG[+c]).join(' '))
    .replace(/\d+/g, m => sino(m));
}

const ffmpeg = a => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 26 });
const secOf = f => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim();

/* 한 줄 읽기 → out(wav, 44.1kHz 모노).
 *   py: 파이썬 경로 · style: F1|M1|… · opt.scale: 빠르기에 곱할 값(맛보기의 0.95·1.05 다시 만들기용) · opt.env: 환경변수
 * 반환 { style, text(실제로 읽은 글), speed, pause, fall } */
function speak(py, style, text, out, opt = {}) {
  const p = preset(style), say = p.hangulNum ? hangulNum(text) : String(text), speed = +(p.speed * (opt.scale || 1)).toFixed(3);
  const raw = out + '.st.wav';
  execFileSync(py, [ST_PY, style, say, raw, String(speed), String(p.pause)], { maxBuffer: 1 << 26, env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' }, opt.env || {}) });
  const d = secOf(raw);
  if (p.fall && d > FALL_SEC * 2) { // 말끝 내림: 마지막 0.35초만 음높이를 낮추고(길이 그대로) 앞과 0.04초 교차
    const r = Math.pow(2, -p.fall / 12), at = d - FALL_SEC;
    ffmpeg(['-i', raw, '-filter_complex',
      `[0:a]aresample=${SR},asplit[a][b];[a]atrim=0:${(at + XF).toFixed(3)}[h];` +
      `[b]atrim=${at.toFixed(3)},asetpts=PTS-STARTPTS,asetrate=${Math.round(SR * r)},aresample=${SR},atempo=${(1 / r).toFixed(5)}[t];` +
      `[h][t]acrossfade=d=${XF}`, '-ar', String(SR), '-ac', '1', out]);
  } else ffmpeg(['-i', raw, '-ar', String(SR), '-ac', '1', out]);
  fs.unlinkSync(raw);
  return { style, text: say, speed, pause: p.pause, fall: p.fall };
}

module.exports = { C41, DEFAULT, preset, speak, hangulNum, sino, ST_PY };
