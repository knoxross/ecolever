#!/usr/bin/env node
/* 영상뚝딱 2.4.0 — 자동 귀 검사 (2026-12-11, 총괄 12/7 지시 ①, 12/2 '귀검사.cjs'를 앱 안으로)
 *
 *   node tools/ear-check.js 영상.mp4 [--text "읽은 글"] [--transcript 받아쓰기.txt] [--json 결과.json]
 *     읽은 글: --text, 없으면 같은 이름.voice.json(lines[].text 또는 phrases[].text)
 *     받아쓰기: --transcript, 없으면 whisper-cli(TTUK_WHISPER 폴더, 기본 C:/Work/RNK/음원/노래엔진/받아쓰기),
 *              그것도 없으면 '확인 못함'(통과로 치지 않음)
 *
 * 기준(12/7): ① 크기 -14 LUFS(±1 통과, ±2 주의) ② 최고점 -1 dBTP 이하 ③ 3초 단기 크기가 1초 사이 3 LU 넘게 바뀌지 않음
 *            ④ 받아쓰기에서 틀린(빠진) 낱말 0 ⑤ 시작 무음 0.3초·끝 무음 0.3초 안
 * 결과 줄은 '통과 · …' '주의 · …' '실패 · …'(video-check 의 '귀' 칸이 읽음). 실패가 있으면 끝 코드 1.
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync, spawnSync } = require('child_process');
const Talk = require('../www/js/talk.js');
const ff = args => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 1 << 27 }).stderr || '';
const dur = (f, s) => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-select_streams', s, '-show_entries', 'stream=duration', '-of', 'csv=p=0', f]).toString()) || 0;
const bare = s => String(s || '').replace(/[^가-힣a-zA-Z0-9]/g, '');

// 3초 단기 크기(S) 계열 [[초, LUFS]] → 1초 사이 가장 큰 변화(조용한 곳 -40 아래는 뺌)
function shortTermJump(S, span = 1.0) {
  let worst = 0, at = 0;
  for (let i = 0; i < S.length; i++) {
    const [t, v] = S[i]; if (v < -40 || t < 3) continue;          // 처음 3초는 창이 덜 차서 뺌
    for (let k = i - 1; k >= 0 && t - S[k][0] <= span + 1e-6; k--) {
      if (S[k][1] < -40 || S[k][0] < 3) continue;
      const d = Math.abs(v - S[k][1]); if (d > worst) { worst = d; at = t; }
    }
  }
  return { jump: +worst.toFixed(1), at };
}
// 읽은 글의 낱말 가운데 받아쓰기에 없는 것(글자 그대로 또는 발음대로 바꾼 꼴, 숫자는 말로 바꾼 꼴도 봄)
function missingWords(want, got) {
  const g = bare(got), gc = bare(Talk.convert(got));
  return String(want || '').split(/\s+/).map(w => w.replace(/[.,!?…·"'()]/g, '')).filter(w => bare(w).length >= 2).filter(w => {
    const forms = [bare(w), bare(Talk.convert(w)), bare(Talk.numbers(w)), bare(w.replace(/\d+/g, d => Talk.sino(d)))];   // 50개 → 쉰 개·오십 개 둘 다
    const stem = forms[0].replace(/(은|는|이|가|을|를|에서|까지|에게|으로|로|와|과|도|에|의|요|죠)$/, '');
    if (stem.length >= 2) forms.push(stem);
    return !forms.some(x => x && (g.includes(x) || gc.includes(x)));
  });
}
function wantText(f, opt) {
  if (opt.text) return opt.text;
  const vj = f + '.voice.json', alt = f.replace(/\.mp4$/i, '.voice.json');
  for (const p of [vj, alt]) if (fs.existsSync(p)) {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    return (j.lines || j.phrases || []).map(x => x.text).join(' ');
  }
  return '';
}
function transcribe(f, opt) {
  if (opt.transcript) return fs.readFileSync(opt.transcript, 'utf8');
  const WH = process.env.TTUK_WHISPER || 'C:/Work/RNK/음원/노래엔진/받아쓰기', exe = path.join(WH, 'bin/Release/whisper-cli.exe');
  if (!fs.existsSync(exe)) return null;
  const wav = path.join(os.tmpdir(), 'ear-' + Date.now() + '.wav'); ff(['-y', '-i', f, '-ar', '16000', '-ac', '1', wav]);
  const r = spawnSync(exe, ['-m', 'turbo.bin', '-l', 'ko', '-nt', '-f', wav], { cwd: WH, encoding: 'utf8', maxBuffer: 1 << 24 });
  fs.rmSync(wav, { force: true });
  return (r.stdout || '').replace(/\s+/g, ' ').trim();
}
function earCheck(f, opt = {}) {
  const out = [], mark = (ok, warn, txt) => out.push((ok ? '통과' : warn ? '주의' : '실패') + ' · ' + txt);
  const e = ff(['-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-']), sum = e.split('Summary:').pop();
  const I = +(/I:\s+(-?[\d.]+) LUFS/.exec(sum) || [])[1], TP = +(/Peak:\s+(-?[\d.]+) dBFS/.exec(sum) || [])[1];
  mark(Math.abs(I + 14) <= 1, Math.abs(I + 14) <= 2, `크기 ${I} LUFS (기준 -14±1)`);
  mark(TP <= -1, TP <= -0.5, `최고점 ${TP} dBTP (기준 -1 이하)`);
  const S = [...e.matchAll(/t:\s*([\d.]+)\s+TARGET.*?S:\s*(-?[\d.]+)/g)].map(x => [+x[1], +x[2]]);
  const j = shortTermJump(S);
  mark(j.jump <= 3, j.jump <= 5, `3초 단기 크기 1초 사이 변화 최대 ${j.jump} LU${j.jump > 3 ? ' (' + j.at.toFixed(1) + '초)' : ''} (기준 3 이하)`);
  const vd = dur(f, 'v:0'), ad = dur(f, 'a:0');
  const sil = [...ff(['-i', f, '-af', 'silencedetect=n=-40dB:d=0.3', '-f', 'null', '-']).matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map(x => [+x[1], +x[2]]);
  const head = sil.find(s => s[0] < 0.05), tail = sil.find(s => s[1] >= Math.min(vd, ad) - 0.05);
  mark(!head || head[1] <= 0.3, !head || head[1] <= 0.6, `시작 무음 ${head ? head[1].toFixed(2) : 0}초`);
  mark(!tail || tail[1] - tail[0] <= 0.3, !tail || tail[1] - tail[0] <= 0.8, `끝 무음 ${tail ? (tail[1] - tail[0]).toFixed(2) : 0}초`);
  const want = wantText(f, opt);
  if (!want) out.push('확인 못함 · 받아쓰기: 읽은 글(--text 또는 .voice.json)이 없음');
  else {
    const got = transcribe(f, opt);
    if (got == null) out.push('확인 못함 · 받아쓰기: whisper 없음(--transcript 로 받아쓰기 글을 주세요)');
    else { const miss = missingWords(want, got); mark(!miss.length, false, `받아쓰기 틀린 낱말 ${miss.length}개${miss.length ? ' (' + miss.join(', ') + ')' : ''} · 들린 것 "${got.slice(0, 120)}"`); }
  }
  return { file: f, I, TP, jump: j.jump, lines: out, fail: out.filter(x => x.startsWith('실패')).length };
}
module.exports = { earCheck, shortTermJump, missingWords };
if (require.main === module) {
  const A = process.argv.slice(2), get = k => { const i = A.indexOf(k); return i >= 0 ? A[i + 1] : undefined; };
  const files = A.filter((x, i) => !x.startsWith('--') && !(i && A[i - 1].startsWith('--')));
  if (!files.length) { console.error('사용법: node tools/ear-check.js 영상.mp4 [--text 글] [--transcript 받아쓰기.txt] [--json 결과.json]'); process.exit(2); }
  let fail = 0; const all = [];
  for (const f of files) {
    const r = earCheck(f, { text: get('--text'), transcript: get('--transcript') }); all.push(r); fail += r.fail;
    console.log(`\n■ ${path.basename(f)} → ${r.fail ? '실패 ' + r.fail : '통과'}`); r.lines.forEach(x => console.log('  ' + x));
  }
  if (get('--json')) fs.writeFileSync(get('--json'), JSON.stringify(all, null, 1));
  process.exit(fail ? 1 : 0);
}
