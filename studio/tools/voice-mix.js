#!/usr/bin/env node
/* 영상뚝딱 — 목소리 트랙 합치기 (2026-12-01)
 *
 *   node tools/voice-mix.js 대사.json 영상.mp4 -o 완성.mp4 [--voices 목소리폴더] [--tts]
 *   node tools/voice-mix.js 노래.json 영상.mp4 -o 완성.mp4 --song   (CM 노래 조각: {id,file,from,to,at,phrases:[{from,to,text}]})
 *   node tools/voice-mix.js 대사.json --check          (글·시간만 검사)
 *   node tools/voice-mix.js 대사.json --measure        (합성 음성으로 칸 길이 어림)
 *   대사.json = { "id":"2w-25", "spec":"shorts.json", "ai":true, "lines":[
 *     { "scene":1, "who":"여", "text":"자막과 같은 글", "say":"읽을 때 글(숫자를 풀어 쓴 것, 없으면 text)", "start":0.3, "end":2.0, "file":"01.wav(없으면 01.mp3)" } ] }
 *
 * 하는 일: 문장마다 목소리 파일을 시작 시각에 놓고, 길면 1.15배까지 빠르게 하고, 배경음을 자동으로 낮추고(더킹), 크기를 맞춰 합칩니다.
 * 막는 것: 첫 문장이 0.3초보다 먼저 시작, 문장이 겹침, 칸보다 긴 목소리, 자막과 다른 글, 첫 1초 안에 시작하지 않는 첫 문장.
 * --tts: 목소리 파일이 없을 때 이 PC의 합성 음성(Heami)으로 시험합니다. 시험판 표시가 붙으며, 남자 목소리는 높이를 낮춘 것입니다.
 * 끝나면 완성.mp4.voice.json 을 남깁니다(영상 검사 video-check 의 '목소리' 칸이 읽음).
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');
const BREATH = 0.3, GAP = 0.1, MAXTEMPO = 1.15;
const run = (c, a, o) => execFileSync(c, a, Object.assign({ maxBuffer: 1 << 26 }, o));
const ff = (...a) => run('ffmpeg', ['-v', 'error', '-y', ...a]);
const dur = f => +run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim();
const bare = s => String(s).replace(/[^0-9A-Za-z가-힣]/g, '');

// 대사 글·시간 규칙(순수 함수). spec 이 있으면 자막과 같은지도 봅니다. 반환: 문제 목록
function checkScript(sc, spec, videoDur) {
  const bad = [], L = sc.lines || [];
  if (!L.length) return ['대사가 한 줄도 없음'];
  L.forEach((l, i) => {
    const n = `${i + 1}줄`;
    if (!['여', '남', '함께', '내레이션'].includes(l.who)) bad.push(`${n}: who 는 여·남·함께·내레이션`);
    if (!(l.end > l.start)) bad.push(`${n}: 끝 시각이 시작보다 앞`);
    if (i === 0 && l.start < BREATH) bad.push(`${n}: 첫 문장은 ${BREATH}초 숨 뒤에 시작`);
    if (i === 0 && l.start > 1) bad.push(`${n}: 첫 문장이 첫 1초 안에 시작하지 않음`);
    if (i === 0 && !/\?\s*$/.test(l.text)) bad.push(`${n}: 첫 문장은 질문`);
    if (i && l.start < L[i - 1].end + GAP - 1e-6) bad.push(`${n}: 앞 문장과 겹치거나 붙음`);
    if (videoDur && l.end > videoDur) bad.push(`${n}: 영상보다 뒤`);
    if (/\d{1,3}(,\d{3})+\s*원/.test(l.text) && !/부가세/.test(l.text)) bad.push(`${n}: 값 옆에 '부가세 별도' 없음`);
    if (spec) {
      const s = spec.scenes[l.scene - 1];
      if (!s) bad.push(`${n}: 장면 ${l.scene} 없음`);
      else {
        const shown = bare(s.text) + bare(s.sub || '');
        if (bare(l.text) !== bare(s.text) && bare(l.text) !== shown) bad.push(`${n}: 장면 ${l.scene} 자막과 다른 글`);
      }
    }
  });
  const maxSec = +sc.maxSec > 0 ? Math.min(30, +sc.maxSec) : 15;   // 기본 15초, 역사 대본처럼 긴 편은 대사.json "maxSec"(최대 30, 총괄 12/8)
  if (L[L.length - 1].end > maxSec) bad.push(`대사가 ${maxSec}초를 넘음`);
  return bad;
}
module.exports = { checkScript, BREATH };

// 이 PC 합성 음성(시험용) — 2.4.0: 사람처럼 읽기(www/js/talk.js)로 발음대로 바꾼 SSML을 읽고, 치찰음 줄이기 + 짧은 잔향
const Talk = require('../www/js/talk.js');
function ssmlDoc(text) { return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ko-KR">${Talk.ssml(text)}</speak>`; }
function tts(text, out, male) {
  if (process.env.TTUK_PLAIN_TTS !== '1') return ttsRaw(ssmlDoc(text), out, male, true);
  return ttsRaw(text, out, male, false);
}
const SOFT = 'deesser=i=0.35:m=0.5:f=0.5,equalizer=f=7000:t=q:w=0.9:g=-2,aecho=1.0:1.0:23|41:0.035|0.02';
function ttsRaw(text, out, male, isSsml) {
  const call = isSsml ? 'SynthesizeSsmlToStreamAsync' : 'SynthesizeTextToStreamAsync';
  const ps = `[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Foundation,ContentType=WindowsRuntime];Add-Type -AssemblyName System.Runtime.WindowsRuntime;
$m=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0];
$s=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::new();$v=[Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices|?{$_.Language -eq 'ko-KR'}|select -First 1;$s.Voice=$v;
$t=$m.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null,@($s.${call}([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(text).toString('base64')}')))));[void]$t.Wait(-1);
$st=[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($t.Result);$f=[IO.File]::Create('${out.replace(/'/g, "''")}.raw.wav');$st.CopyTo($f);$f.Close()`;
  const r = spawnSync('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'utf8' });
  if (!fs.existsSync(out + '.raw.wav')) throw new Error('합성 음성 실패: ' + r.stderr);
  const trim = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=stop_periods=-1:stop_duration=0.18:stop_threshold=-45dB';
  ff('-i', out + '.raw.wav', '-af', trim + (male ? ',aresample=44100,asetrate=44100*0.8,aresample=44100,atempo=1.25' : '') + ',' + SOFT, '-ar', '44100', '-ac', '1', out);
}

// CM 노래 조각 하나를 영상 소리로 씀(대표님 12/1: 내레이션 대신 CM의 여성 목소리와 반주). 문장 중간에서 자르지 않게 노래 구간(from~to)이 phrases 안에 온전히 들어 있어야 함
// 귀 검사(12/2 대표님 "귀가 안 좋다"): 노래는 0.1초 안에 시작(첫 1초에 소리), 끝은 반주 꼬리로 영상 끝까지 채우고(끝 무음 0.3초 안),
// 크기는 한 번 재서 고정 크기로 맞춤(실시간 크기 맞춤 loudnorm 은 앞부분을 출렁이게 해 '갑자기 커짐'을 만듦)
const SONG_AT = 0.05, SONG_FADE = 0.45;
function checkSong(g, videoDur) {
  const bad = [], at = g.at === undefined ? SONG_AT : g.at, ph = g.phrases || [];
  if (!(g.to > g.from)) bad.push('노래 끝이 시작보다 앞');
  if (at < 0 || at > 0.1) bad.push('노래는 0.1초 안에 시작(첫 1초에 소리)');
  if (videoDur && at + (g.to - g.from) > videoDur + 0.01) bad.push('노래가 영상보다 김: ' + (at + g.to - g.from).toFixed(1) + '초 > ' + videoDur.toFixed(1) + '초(문장이 잘림)');
  if (!ph.length) bad.push('노래 문장 시각(phrases)이 없음');
  if (ph.length && (Math.abs(g.from - ph[0].from) > 0.3 || g.to < ph[ph.length - 1].to - 0.1)) bad.push('노래 구간이 문장 시작·끝과 다름(문장 중간에서 잘림)');
  return bad;
}
module.exports.checkSong = checkSong;
module.exports.tts = tts; module.exports.ssmlDoc = ssmlDoc;

// 갑자기 커짐 줄이기(귀 검사 '0.4초 사이 +6 LU 넘게 커짐'): 노래 편곡상 짧게 조용했다가 반주가 한꺼번에 들어오는 자리(예: 12.85초 +11dB)는
// 그 앞 조용한 자리를 '다음 0.4초 크기 - 5dB'까지(최대 +10dB) 미리 올리고, 올림은 0.3초에 걸쳐 부드럽게 바꿈. 소리를 자르거나 늦추지 않음.
function smoothRises(wav) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', wav, '-f', 'f32le', '-ac', '2', '-ar', '48000', '-'], { maxBuffer: 1 << 28 });
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4), SR = 48000, F = 2400, n = Math.floor(x.length / 2 / F);
  if (n < 10) return;
  const L = []; for (let i = 0; i < n; i++) { let s = 0; for (let j = i * F * 2; j < (i + 1) * F * 2; j++) s += x[j] * x[j]; L.push(10 * Math.log10(s / (F * 2) + 1e-12)); }
  const b = L.map((l, i) => { if (l < -60) return 0; let nx = -99; for (let k = i + 1; k <= Math.min(n - 1, i + 8); k++) nx = Math.max(nx, L[k]); return Math.min(10, Math.max(0, nx - 5 - l)); });
  if (Math.max(...b) < 0.5) return;
  // 0.3초(6칸) 앞뒤로 퍼뜨린 뒤 평균으로 부드럽게
  const sp = b.map((_, i) => Math.max(...b.slice(Math.max(0, i - 1), Math.min(n, i + 2))));
  const sm = sp.map((_, i) => { const w = sp.slice(Math.max(0, i - 3), Math.min(n, i + 4)); return w.reduce((a, c) => a + c, 0) / w.length; });
  for (let i = 0; i < x.length / 2; i++) { const p = i / F - 0.5, k = Math.max(0, Math.min(n - 1, Math.floor(p))), t = Math.max(0, Math.min(1, p - k)), d = sm[k] + (sm[Math.min(n - 1, k + 1)] - sm[k]) * t, gm = Math.pow(10, d / 20); x[2 * i] *= gm; x[2 * i + 1] *= gm; }
  const tmp = wav + '.f32'; fs.writeFileSync(tmp, Buffer.from(x.buffer, x.byteOffset, x.length * 4));
  ff('-f', 'f32le', '-ac', '2', '-ar', String(SR), '-i', tmp, wav); fs.rmSync(tmp, { force: true });
}

function mixSong(A, opt) {
  const g = JSON.parse(fs.readFileSync(A[0], 'utf8')), video = path.resolve(A[1]), out = path.resolve(opt('-o')), total = dur(video);
  if (!opt('-o') || out === video) { console.error('-o 로 다른 이름의 완성 파일을 적어 주세요'); process.exit(2); }
  const bad = checkSong(g, total); if (bad.length) { console.error('노래 문제: ' + bad.join(' / ')); process.exit(1); }
  const src = path.resolve(path.dirname(path.resolve(A[0])), g.file);
  const at = g.at === undefined ? SONG_AT : g.at, len = g.to - g.from;
  // 노래는 문장 끝까지 그대로 두고, 그 뒤는 원곡의 반주 꼬리로 영상 끝까지 채운 다음 마지막 0.45초를 줄임(끝이 뚝 끊기지 않게).
  // 꼬리에 새 가사가 들어가지 않는지는 노래.json 의 tailOk(사람이 받아쓰기로 확인한 꼬리 최대 초)로 막음. 없으면 0.35초까지만.
  const want = Math.max(0, total - at - len), tail = Math.min(want, g.tailOk === undefined ? 0.35 : +g.tailOk, Math.max(0, dur(src) - g.to));
  const segLen = len + tail, fade = Math.min(SONG_FADE, Math.max(0.15, tail + 0.2));
  const seg = out + '.seg.wav';
  // 큰 소리는 살짝 누름(가사 알아듣기는 귀 검사가 확인)
  ff('-ss', String(g.from), '-t', String(segLen), '-i', src, '-af', `aresample=48000,aformat=channel_layouts=stereo,acompressor=threshold=0.063:ratio=6:attack=10:release=400:knee=6:detection=rms,afade=t=in:d=0.03,afade=t=out:st=${Math.max(0, segLen - fade).toFixed(3)}:d=${fade}`, seg);
  smoothRises(seg);
  // 고정 크기: 한 번 재서(-14 LUFS 목표) 같은 만큼 올리고, 최고점은 리미터로 -1.5 dBTP 근처에서 막음
  const e = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', seg, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const I = +(/I:\s+(-?[\d.]+) LUFS/.exec(e.split('Summary:').pop()) || [, -14])[1], gain = (-14 - I).toFixed(2);
  ff('-i', video, '-i', seg, '-filter_complex',
    `[1:a]volume=${gain}dB,alimiter=limit=0.84:attack=5:release=60:level=disabled,adelay=${Math.round(at * 1000)}:all=1,apad=whole_dur=${total},atrim=0:${total},aresample=48000[a]`,
    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-t', String(total), out);
  fs.rmSync(seg, { force: true });
  const sha = crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex');
  fs.writeFileSync(out + '.voice.json', JSON.stringify({ id: g.id, kind: 'song', sha256: sha, ai: true, file: path.basename(g.file), from: g.from, to: g.to, at, tail: +tail.toFixed(2), gainDb: +gain, phrases: g.phrases, lines: [] }, null, 1));
  console.log(`${g.id}: 노래 ${len.toFixed(1)}초 · 영상 ${total.toFixed(1)}초 · ${(fs.statSync(out).size / 1e6).toFixed(1)}MB`);
}

function main() {
  const A = process.argv.slice(2), opt = k => { const i = A.indexOf(k); return i >= 0 ? A[i + 1] : ''; };
  const scFile = A[0]; if (!scFile) { console.error('사용법: node tools/voice-mix.js 대사.json 영상.mp4 -o 완성.mp4 [--voices 폴더] [--tts]'); process.exit(2); }
  if (A.includes('--song')) return mixSong(A, opt);
  const sc = JSON.parse(fs.readFileSync(scFile, 'utf8')), here = path.dirname(path.resolve(scFile));
  const spec = sc.spec ? JSON.parse(fs.readFileSync(path.resolve(here, sc.spec), 'utf8')) : null;
  const onlyCheck = A.includes('--check') || A.includes('--measure'), video = onlyCheck ? '' : path.resolve(A[1]);
  const total = onlyCheck ? (spec ? spec.scenes.reduce((s, x) => s + x.duration, 0) : 0) : dur(video);
  const bad = checkScript(sc, spec, total);
  if (bad.length) { console.error('대사 문제:\n- ' + bad.join('\n- ')); process.exit(1); }
  if (A.includes('--check')) { console.log(`${sc.id}: 통과 (${sc.lines.length}줄)`); return; }
  if (A.includes('--measure')) { // 칸 길이 어림: 합성 음성으로 잰 길이 / 칸
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-'));
    sc.lines.forEach((l, i) => { const w = path.join(tmp, `m${i}.wav`); tts(l.say || l.text, w, l.who === '남'); const d = dur(w), room = l.end - l.start; console.log(`${sc.id} ${i + 1}줄 ${d.toFixed(2)}초 / 칸 ${room.toFixed(2)}초${d > room * MAXTEMPO ? ' ← 김' : ''}`); });
    fs.rmSync(tmp, { recursive: true, force: true }); return;
  }
  const out = path.resolve(opt('-o')), vdir = opt('--voices') ? path.resolve(opt('--voices')) : here, useTts = A.includes('--tts');
  if (!opt('-o') || out === video) { console.error('-o 로 다른 이름의 완성 파일을 적어 주세요(원본을 덮지 않음)'); process.exit(2); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vm-')), used = [];
  try {
    sc.lines.forEach((l, i) => {
      const base = l.file ? l.file.replace(/\.\w+$/, '') : String(i + 1).padStart(2, '0');
      let src = ['.wav', '.mp3', '.m4a'].map(e => path.join(vdir, base + e)).find(f => fs.existsSync(f)), synth = false;
      if (!src) {
        if (!useTts) throw new Error(`${i + 1}줄 목소리 파일 없음: ${path.join(vdir, base)}.wav 또는 .mp3 (시험은 --tts)`);
        src = path.join(tmp, `t${i}.wav`); tts(l.say || l.text, src, l.who === '남'); synth = true;
      }
      const d = dur(src), room = l.end - l.start, tempo = d > room ? d / room : 1;
      if (tempo > MAXTEMPO) throw new Error(`${i + 1}줄 목소리가 김: ${d.toFixed(2)}초 > 칸 ${room.toFixed(2)}초 (1.15배까지 허용, 글을 줄이거나 장면을 늘리세요)`);
      const f = path.join(tmp, `l${i}.wav`);
      ff('-i', src, '-af', `atempo=${tempo.toFixed(4)},loudnorm=I=-16:TP=-2:LRA=7,afade=t=in:d=0.02`, '-ar', '48000', '-ac', '2', f);
      used.push({ scene: l.scene, who: l.who, text: l.text, start: l.start, end: +(l.start + d / tempo).toFixed(2), synth, tempo: +tempo.toFixed(3), f });
    });
    // 목소리 트랙 → 배경음 자동 낮춤 → 합치기 → 크기 맞춤. 화면은 다시 만들지 않고 그대로 복사
    const inp = used.flatMap(u => ['-i', u.f]);
    const g = used.map((u, i) => `[${i + 1}:a]adelay=${Math.round(u.start * 1000)}:all=1[v${i}]`).join(';') + ';' + used.map((_, i) => `[v${i}]`).join('') +
      `amix=inputs=${used.length}:normalize=0:dropout_transition=0,apad=whole_dur=${total},atrim=0:${total},asplit[vk][vo];` +
      `[0:a]aresample=48000,aformat=channel_layouts=stereo[bg];[bg][vk]sidechaincompress=threshold=0.06:ratio=3:attack=60:release=350[bd];[bd]volume=0.8[bq];` +
      `[bq][vo]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[a]`;
    ff('-i', video, ...inp, '-filter_complex', g, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-t', String(total), out);
    const sha = crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex');
    const trial = used.some(u => u.synth);
    fs.writeFileSync(out + '.voice.json', JSON.stringify({ id: sc.id, sha256: sha, trial, ai: !!sc.ai || trial, lines: used.map(({ f, ...u }) => u) }, null, 1));
    console.log(`${sc.id}: ${used.length}줄 · ${dur(out).toFixed(1)}초 · ${(fs.statSync(out).size / 1e6).toFixed(1)}MB${trial ? ' · 합성 음성 시험판' : ''}`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
if (require.main === module) main();
