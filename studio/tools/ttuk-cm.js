#!/usr/bin/env node
/* 영상뚝딱 — 음악 칸: 명령 하나로 '반주 + 목소리 + 자막' CM 만들기 (2026-12-17, 총괄 지시)
 *
 *   node tools/ttuk-cm.js cm/에코레버-15초.json -o 완성폴더
 *        [--voice female|male|both]   목소리(기본: 악보의 voices, 없으면 both)
 *        [--append 영상.mp4]          만든 CM 을 이 영상 끝에 이어 붙인 파일도 만듦
 *        [--quick]                    Chatterbox 대신 이 PC 내장 합성음(Heami)으로 빠른 시험판(공개용 아님)
 *        [--takes 2]                  줄마다 Chatterbox 로 몇 번 만들어 박자에 가장 잘 맞는 것을 고를지
 *        [--listen]                   faster-whisper 로 받아쓰기해 가사 일치율을 결과에 적음
 *        [--music-only]               반주만(MIDI + wav)
 *
 * 하는 일
 *  1) 반주: 악보(코드·멜로디) → MIDI(반주.mid) → wav.
 *     FluidSynth 와 사운드폰트가 있으면 그것으로(환경변수 TTUK_FLUIDSYNTH, TTUK_SF2 또는 C:\Tools\fluidsynth, C:\Tools\sf),
 *     없으면 내장 합성기(tools/cm/synth.js, 녹음 소리 0)로. 어느 쪽으로 만들었는지 결과에 적음.
 *  2) 목소리: Chatterbox v4(이 PC, CPU)로 가사 한 줄씩 말하듯 부르게 만들고, 쉼표에서 나눠 정해 둔 박(hits)에 맞춰 놓음.
 *     여자 = 윈도 내장 합성음 견본, 남자 = 그 견본을 낮춘 것. 사람 녹음·실존 인물·대표님 목소리는 쓰지 않음.
 *  3) 섞기: 목소리가 나올 때 반주를 낮추고(더킹), -14 LUFS 로 맞춤.
 *  4) 영상: 9:16 장면(사진·끝 로고 카드) + 가사 자막 + 'AI 목소리' 표시 → CM-여.mp4 / CM-남.mp4
 *  5) --append: 원래 영상 크기에 맞춰 CM 을 끝에 붙임 → <영상이름>+CM-여.mp4
 *  결과표: 완성폴더/결과.json (파일·길이·크기·반주 방식·경고)
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');
const S = require('./cm/song.js'), Y = require('./cm/synth.js');

const run = (c, a, o) => execFileSync(c, a, Object.assign({ maxBuffer: 1 << 26 }, o));
const ff = (a, o) => run('ffmpeg', ['-v', 'error', '-y', ...a], o);
const dur = f => +run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim();
const exists = f => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } };
const firstFile = list => list.find(exists);
const W = 1080, H = 1920, FPS = 30;

function args(argv) {
  const o = { voice: null, takes: 1 }; const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o') o.out = argv[++i];
    else if (a === '--voice') o.voice = argv[++i];
    else if (a === '--append') o.append = argv[++i];
    else if (a === '--takes') o.takes = Math.max(1, Math.min(4, +argv[++i] || 1));
    else if (a === '--quick') o.quick = true;
    else if (a === '--listen') o.listen = true;
    else if (a === '--music-only') o.musicOnly = true;
    else rest.push(a);
  }
  o.spec = rest[0];
  return o;
}

/* ---------------------------------------------------------------- 1) 반주 */
function findFluid() {
  const bin = process.env.TTUK_FLUIDSYNTH || firstFile(['C:/Tools/fluidsynth/bin/fluidsynth.exe', '/usr/bin/fluidsynth', '/usr/local/bin/fluidsynth', '/opt/homebrew/bin/fluidsynth']);
  let sf2 = process.env.TTUK_SF2;
  if (!sf2) for (const d of ['C:/Tools/sf', '/usr/share/sounds/sf2']) { try { const f = fs.readdirSync(d).find(x => /\.sf[23]$/i.test(x)); if (f) { sf2 = path.join(d, f); break; } } catch (e) { } }
  return bin && sf2 && exists(bin) && exists(sf2) ? { bin, sf2 } : null;
}
function makeMusic(song, P, dir) {
  const tracks = S.arrange(song, P);
  const mid = path.join(dir, '반주.mid'), wav = path.join(dir, '반주.wav');
  fs.writeFileSync(mid, S.midiFile(tracks, P.bpm, P.beatsPerBar));
  const fl = findFluid();
  if (fl) {
    const raw = path.join(dir, '반주-fluid.wav');
    run(fl.bin, ['-ni', '-g', '0.7', '-r', '44100', '-F', raw, fl.sf2, mid]);
    ff(['-i', raw, '-t', (P.total + 0.8).toFixed(2), '-ar', '44100', '-ac', '2', wav]); fs.unlinkSync(raw);
    return { mid, wav, engine: 'FluidSynth + ' + path.basename(fl.sf2) };
  }
  fs.writeFileSync(wav, Y.wav16(Y.render(tracks, P.total, { seed: song.seed || 7 })));
  return { mid, wav, engine: '내장 합성기(tools/cm/synth.js, 녹음 소리 0)' };
}

/* ---------------------------------------------------------------- 2) 목소리 */
const CB = {
  py: process.env.TTUK_CB_PY || 'C:/Tools/py311/venv-tts/Scripts/python.exe',
  hf: process.env.HF_HOME || 'C:/Tools/hf',
  female: process.env.TTUK_CB_PROMPT_F || 'C:/Tools/tts/견본-여자-합성.wav',
};
// 남자 견본: 여자 합성 견본을 낮춤(음높이·울림통 같이 낮춤 → 남자 목소리 결). 한 번 만들어 두고 다시 씀.
function malePrompt(cache) {
  if (process.env.TTUK_CB_PROMPT_M) return process.env.TTUK_CB_PROMPT_M;
  const f = path.join(cache, '견본-남자-합성(낮춤).wav');
  if (!exists(f)) ff(['-i', CB.female, '-af', 'rubberband=pitch=0.74:formant=shifted,highpass=f=70', '-ar', '24000', '-ac', '1', f]);
  return f;
}
const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);

function ttsQuick(text, out, who) { // 이 PC 내장 합성음(시험용)
  const tmp = out + '.sapi.wav', ps = `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice('Microsoft Heami Desktop'); $s.Rate=1; $s.SetOutputToWaveFile('${tmp.replace(/'/g, "''")}'); $s.Speak([IO.File]::ReadAllText('${(out + '.txt').replace(/'/g, "''")}')); $s.Dispose()`;
  fs.writeFileSync(out + '.txt', text, 'utf8');
  run('powershell', ['-NoProfile', '-Command', ps]);
  ff(['-i', tmp, '-af', who === 'male' ? 'rubberband=pitch=0.78:formant=shifted' : 'anull', '-ar', '24000', '-ac', '1', out]);
  fs.unlinkSync(tmp); fs.unlinkSync(out + '.txt');
}

// 가사 줄 → 줄마다 후보 wav (이미 같은 글·같은 목소리로 만든 것은 다시 만들지 않음)
function makeVoices(P, who, dir, o, log) {
  const vdir = path.join(dir, '목소리'); fs.mkdirSync(vdir, { recursive: true });
  const prompt = who === 'male' ? malePrompt(vdir) : CB.female;
  const want = [], jobs = [];
  P.lines.forEach(l => {
    const takes = [];
    for (let k = 0; k < (o.quick ? 1 : o.takes); k++) {
      const f = path.join(vdir, `${who}-L${l.i + 1}-${k + 1}-${hash((o.quick ? 'q' : 'cb') + l.say + prompt + k)}.wav`);
      takes.push(f);
      if (exists(f)) continue;
      if (o.quick) ttsQuick(l.say, f, who);
      else jobs.push({ prompt, text: l.say, out: f, exaggeration: 0.6, cfg_weight: 0.4, temperature: 0.8, seed: 1234 + 101 * k + 7 * l.i });
    }
    want.push(takes);
  });
  if (jobs.length) {
    if (!exists(CB.py)) throw new Error('Chatterbox 가 이 PC에 없음(' + CB.py + '). --quick 으로 시험판만 만들 수 있음');
    const busy = spawnSync('tasklist', ['/FI', 'IMAGENAME eq python.exe', '/V', '/FO', 'CSV'], { encoding: 'utf8' }).stdout || '';
    if (/python\.exe/i.test(busy) && !process.env.TTUK_CM_FORCE) throw new Error('다른 파이썬 작업(지마당 목소리 등)이 돌고 있음 → 겹치지 않게 나중에 다시. 꼭 지금이면 TTUK_CM_FORCE=1');
    const jf = path.join(vdir, `jobs-${who}.json`); fs.writeFileSync(jf, JSON.stringify(jobs, null, 1));
    log(`Chatterbox ${who === 'male' ? '남' : '여'} ${jobs.length}줄 만드는 중(줄마다 1~4분)…`);
    const r = spawnSync(CB.py, [path.join(__dirname, 'tts-chatterbox-gen.py'), jf], { env: Object.assign({}, process.env, { HF_HOME: CB.hf, PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1' }), encoding: 'utf8', maxBuffer: 1 << 26 });
    fs.appendFileSync(path.join(vdir, 'chatterbox.log'), (r.stdout || '') + (r.stderr || '').split('\n').filter(x => !/Sampling/.test(x)).join('\n'));
    jobs.forEach(j => { if (!exists(j.out)) throw new Error('Chatterbox 가 만들지 못함: ' + j.text + ' (목소리/chatterbox.log)'); });
  }
  return want;
}

// 앞뒤 무음 자르기 → 쉼(pause) 위치 찾기
function trimmed(src, out) { ff(['-i', src, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.06,areverse,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.05,areverse', '-ar', '44100', '-ac', '1', out]); return dur(out); }
function pauses(f) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-af', 'silencedetect=noise=-32dB:d=0.07', '-f', 'null', '-'], { encoding: 'utf8' }).stderr || '';
  const st = [...r.matchAll(/silence_start: ([\d.]+)/g)].map(m => +m[1]), en = [...r.matchAll(/silence_end: ([\d.]+)/g)].map(m => +m[1]);
  return st.map((s, i) => ({ s, e: en[i] ?? s, len: (en[i] ?? s) - s })).filter(p => p.e > p.s);
}

// 한 줄을 박에 맞춰 놓기: 쉼표로 나눈 조각을 hits 박에. 반환 { pieces:[{file,at,tempo}], fit, warn }
function placeLine(l, take, P, work, tag, hitsSpec) {
  const tw = path.join(work, tag + '-trim.wav'), d = trimmed(take, tw);
  const parts = l.say.split(/[,，]/).length, hits = (hitsSpec && hitsSpec.length === parts ? hitsSpec : [0]).map(h => l.t + h * P.beatSec);
  const lead = 0.06, endAt = l.t + l.d - 0.12, out = []; let warn = '';
  let cuts = [];
  if (hits.length > 1) {
    const ps = pauses(tw).filter(p => p.s > 0.15 && p.e < d - 0.15).sort((a, b) => b.len - a.len).slice(0, hits.length - 1).sort((a, b) => a.s - b.s);
    if (ps.length === hits.length - 1) cuts = ps; else { warn = '쉼을 못 찾아 한 덩어리로 놓음'; hits.length = 1; }
  }
  const seg = []; let from = 0;
  cuts.forEach(c => { seg.push([from, c.s + 0.03]); from = Math.max(c.s + 0.03, c.e - 0.03); }); seg.push([from, d]);
  let worst = 1;
  seg.forEach(([a, b], k) => {
    const at = k === 0 ? Math.max(0.1, hits[0] + lead) : hits[k] - 0.02, room = (k + 1 < hits.length ? hits[k + 1] - 0.04 : endAt) - at, len = b - a;
    let tempo = Math.max(1, len / room);
    if (tempo > 1.3) { warn = `${k + 1}조각이 칸보다 김(${len.toFixed(2)}초 > ${room.toFixed(2)}초)`; tempo = 1.3; }
    worst = Math.max(worst, tempo);
    const f = path.join(work, `${tag}-p${k + 1}.wav`);
    ff(['-i', tw, '-af', `atrim=${a.toFixed(3)}:${b.toFixed(3)},asetpts=PTS-STARTPTS${tempo > 1.001 ? ',atempo=' + tempo.toFixed(3) : ''},afade=t=in:d=0.01,areverse,afade=t=in:d=0.04,areverse`, '-ar', '44100', '-ac', '1', f]);
    out.push({ file: f, at, tempo: +tempo.toFixed(3), len: +(len / tempo).toFixed(2) });
  });
  return { trim: tw, pieces: out, raw: +d.toFixed(2), worst, warn, score: (worst - 1) * 10 + (warn ? 5 : 0) + Math.abs(d / P.beatSec - (l.d / P.beatSec) * 0.75) * 0.1 };
}

/* ---------------------------------------------------------------- 3) 섞기 */
function mix(music, pieces, total, out) {
  const inp = ['-i', music], fl = [];
  pieces.forEach((p, i) => { inp.push('-i', p.file); fl.push(`[${i + 1}:a]adelay=${Math.round(p.at * 1000)}:all=1,volume=1.0[v${i}]`); });
  fl.push(`${pieces.map((p, i) => `[v${i}]`).join('')}amix=inputs=${pieces.length}:normalize=0,pan=stereo|c0=c0|c1=c0,asplit=2[vox][key]`);
  fl.push(`[0:a]volume=0.85[m]`, `[m][key]sidechaincompress=threshold=0.05:ratio=3:attack=20:release=300:makeup=1[duck]`);
  fl.push(`[duck][vox]amix=inputs=2:weights=1 1.25:normalize=0,atrim=0:${total.toFixed(3)},afade=t=out:st=${(total - 0.45).toFixed(3)}:d=0.45,loudnorm=I=-14:TP=-1.5:LRA=7,aresample=44100[a]`);
  ff([...inp, '-filter_complex', fl.join(';'), '-map', '[a]', '-ar', '44100', '-ac', '2', out]);
}
function loudness(f) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr || '';
  const I = [...r.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop(), pk = [...r.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].pop();
  return { lufs: I ? +I[1] : null, truePeak: pk ? +pk[1] : null };
}

/* ---------------------------------------------------------------- 4) 영상 */
const assTime = s => { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = (s % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(m).padStart(2, '0')}:${x}`; };
function assFile(P, f, label) {
  const esc = s => String(s).replace(/[{}]/g, '').replace(/\n/g, '\\N');
  const L = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Lyric,Malgun Gothic,86,&H00FFFFFF,&H00FFFFFF,&H00202020,&H64000000,1,0,0,0,100,100,0,0,1,7,2,2,70,70,430,1',
    'Style: Label,Malgun Gothic,34,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,3,10,0,7,40,40,200,1',
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  P.lines.forEach((l, i) => {
    const end = i + 1 < P.lines.length ? P.lines[i + 1].t - 0.05 : P.total;
    L.push(`Dialogue: 0,${assTime(Math.max(0, l.t + 0.05))},${assTime(end)},Lyric,,0,0,0,,{\\fad(80,80)}${esc(l.text)}`);
  });
  if (label) L.push(`Dialogue: 1,${assTime(0)},${assTime(P.total)},Label,,0,0,0,,${esc(label)}`);
  fs.writeFileSync(f, '\ufeff' + L.join('\r\n') + '\r\n', 'utf8');
}
function findChrome() { return process.env.TTUK_CHROME || firstFile(['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe']); }
// 끝 카드: 흰 바탕 + 로고(SVG 그대로, 고치지 않음) + 한 줄. 크롬이 없으면 PNG 로고로.
function endCard(sc, base, work) {
  const png = path.join(work, 'end.png'), logo = path.resolve(base, sc.logo || '');
  const chrome = findChrome();
  if (chrome && exists(logo)) {
    const html = path.join(work, 'end.html');
    fs.writeFileSync(html, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:${W}px;height:${H}px;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:'Malgun Gothic',sans-serif}img{width:640px}p{margin:60px 0 0;font-size:52px;color:#2b4a2f;letter-spacing:2px}</style><img src="${'file:///' + logo.replace(/\\/g, '/')}"><p>${String(sc.line || '').replace(/[<&]/g, '')}</p>`, 'utf8');
    spawnSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--window-size=${W},${H}`, '--screenshot=' + png, 'file:///' + html.replace(/\\/g, '/')], { timeout: 60000 });
    if (exists(png)) return png;
  }
  const lp = path.resolve(base, '../../imgs/logo.png');
  ff(['-f', 'lavfi', '-i', `color=white:s=${W}x${H}`, '-i', lp, '-filter_complex', '[1]scale=640:-1[l];[0][l]overlay=(W-w)/2:(H-h)/2', '-frames:v', '1', png]);
  return png;
}
function sceneStill(sc, base, work, k) {
  if (sc.end) return endCard(sc, base, work);
  const img = path.resolve(base, sc.image), png = path.join(work, `s${k}.png`);
  if (!exists(img)) throw new Error('사진이 없음: ' + img);
  // 세로 화면: 흐린 배경 + 가운데 사진(자르지 않음)
  ff(['-i', img, '-filter_complex', `[0]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=30:2,eq=brightness=-0.08[bg];[0]scale=${W}:-2[fg];[bg][fg]overlay=0:(H-h)/2-120`, '-frames:v', '1', png]);
  return png;
}
function makeVideo(song, P, base, work, audio, out, label) {
  const scenes = (song.visual && song.visual.scenes) || [];
  if (!scenes.length) throw new Error('visual.scenes 가 없음');
  const parts = scenes.map((sc, k) => {
    const [b0, b1] = sc.bars, t0 = (b0 - 1) * P.barSec, t1 = Math.min(P.total, b1 * P.barSec), n = Math.round((t1 - t0) * FPS);
    const still = sceneStill(sc, base, work, k), clip = path.join(work, `s${k}.mp4`);
    const z = sc.end ? `zoompan=z='min(1.0+0.0006*on,1.06)':d=${n}:s=${W}x${H}:fps=${FPS}` : `zoompan=z='1.0+0.0012*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${n}:s=${W}x${H}:fps=${FPS}`;
    ff(['-loop', '1', '-i', still, '-vf', `${z},format=yuv420p`, '-frames:v', String(n), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', clip]);
    return clip;
  });
  const list = path.join(work, 'list.txt'); fs.writeFileSync(list, parts.map(p => `file '${p.replace(/\\/g, '/')}'`).join('\n'));
  const silent = path.join(work, 'v.mp4'); ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
  const ass = path.join(work, 'cm.ass'); assFile(P, ass, label);
  ff(['-i', 'v.mp4', '-i', audio, '-vf', 'subtitles=cm.ass', '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-t', P.total.toFixed(3), '-movflags', '+faststart', out], { cwd: work });
}

/* ---------------------------------------------------------------- 5) 영상 끝에 붙이기 */
function appendTo(src, cm, out) {
  const pr = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', src]).toString()).streams;
  const v = pr.find(s => s.codec_type === 'video'), hasA = pr.some(s => s.codec_type === 'audio');
  if (!v) throw new Error('붙일 영상에 화면이 없음: ' + src);
  const w = v.width, h = v.height, fps = (v.avg_frame_rate || '30/1');
  const fit = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=white,setsar=1,fps=${fps},format=yuv420p`;
  const a0 = hasA ? '[0:a]aformat=sample_rates=44100:channel_layouts=stereo[a0]' : `anullsrc=r=44100:cl=stereo,atrim=0:${dur(src)}[a0]`;
  ff(['-i', src, '-i', cm, '-filter_complex', `[0:v]${fit}[v0];[1:v]${fit}[v1];${a0};[1:a]aformat=sample_rates=44100:channel_layouts=stereo[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]`, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out]);
}

/* ---------------------------------------------------------------- 받아쓰기(선택) */
function listen(files) {
  const py = path.join(__dirname, 'cm', 'listen.py');
  const r = spawnSync(CB.py, [py, ...files], { env: Object.assign({}, process.env, { HF_HOME: CB.hf, PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1' }), encoding: 'utf8', maxBuffer: 1 << 26 });
  try { return JSON.parse((r.stdout || '').trim().split('\n').pop()); } catch (e) { return null; }
}
// 받아쓰기는 숫자를 아라비아 숫자로 적으므로(50개) 읽는 소리(오십)로 바꿔 대조
const DG = '영일이삼사오육칠팔구';
function sino(n) { n = +n; if (!n) return '영'; let o = ''; for (const [v, u] of [[10000, '만'], [1000, '천'], [100, '백'], [10, '십']]) { const q = Math.floor(n / v); n %= v; if (q) o += (q === 1 && u !== '만' ? '' : q >= 10 ? sino(q) : DG[q]) + u; } return o + (n ? DG[n] : ''); }
const bare = s => String(s).replace(/(\d),(?=\d{3})/g, '$1').replace(/\d+/g, sino).replace(/[^가-힣A-Za-z]/g, '');
function similar(a, b) { // 글자 단위 일치율(LCS)
  a = bare(a); b = bare(b); if (!a.length) return 0;
  const d = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = a[i - 1] === b[j - 1] ? d[i - 1][j - 1] + 1 : Math.max(d[i - 1][j], d[i][j - 1]);
  return d[a.length][b.length] / Math.max(a.length, b.length);
}

/* ---------------------------------------------------------------- 본체 */
function main() {
  const o = args(process.argv.slice(2));
  if (!o.spec || !o.out) { console.log('사용: node tools/ttuk-cm.js 악보.json -o 완성폴더 [--voice female|male|both] [--append 영상.mp4] [--quick] [--takes 2] [--listen] [--music-only]'); process.exit(2); }
  const song = JSON.parse(fs.readFileSync(o.spec, 'utf8')), base = path.dirname(path.resolve(o.spec));
  const P = S.plan(song), bad = [...P.bad, ...S.lyricProblems(song)];
  if (bad.length) { console.error('악보 문제:\n - ' + bad.join('\n - ')); process.exit(1); }
  const dir = path.resolve(o.out); fs.mkdirSync(dir, { recursive: true });
  const work = path.join(dir, '작업'); fs.mkdirSync(work, { recursive: true });
  const log = m => console.log(m);
  const R = { id: song.id, title: song.title, sec: +P.total.toFixed(2), bpm: P.bpm, meter: `${P.beatsPerBar}/4`, made: new Date().toISOString(), warnings: [], files: {} };

  const M = makeMusic(song, P, dir); R.music = M.engine; R.files.midi = M.mid; R.files.music = M.wav;
  log(`반주: ${M.engine} → ${M.wav}`);
  if (o.musicOnly) { fs.writeFileSync(path.join(dir, '결과.json'), JSON.stringify(R, null, 2)); return; }

  const who = o.voice === 'both' || !o.voice ? (song.voices || ['female', 'male']) : [o.voice];
  R.voices = {};
  for (const w of who) {
    const tag = w === 'male' ? '남' : '여', takes = makeVoices(P, w, dir, o, log);
    const pieces = [], lines = [];
    const cands = P.lines.map((l, i) => takes[i].map((f, k) => Object.assign(placeLine(l, f, P, work, `${tag}-L${i + 1}-${k + 1}`, (song.lyrics[i] || {}).hits), { take: f })));
    if (o.listen) { // 후보를 모두 받아쓰기 → 가사와 가장 같게 들리는 것을 먼저 고름
      const all = cands.flat(), L = listen(all.map(c => c.trim));
      if (L) all.forEach((c, j) => { c.heard = L[j]; c.match = similar(P.lines[cands.findIndex(x => x.includes(c))].say, L[j]); c.score += (1 - c.match) * 30; });
      else R.warnings.push('받아쓰기를 못 함(faster-whisper)');
    }
    P.lines.forEach((l, i) => {
      const best = cands[i].sort((a, b) => a.score - b.score)[0];
      if (best.warn) R.warnings.push(`${tag} ${i + 1}줄: ${best.warn}`);
      if (best.match != null && best.match < 0.9) R.warnings.push(`${tag} ${i + 1}줄: 받아쓰기 일치 ${(best.match * 100).toFixed(0)}% ("${best.heard}") → --takes 를 늘려 다시`);
      pieces.push(...best.pieces);
      lines.push({ text: l.text, say: l.say, at: +l.t.toFixed(2), raw: best.raw, tempo: best.worst.toFixed(2), take: path.basename(best.take), parts: best.pieces.map(p => p.at.toFixed(2)), heard: best.heard, match: best.match == null ? undefined : +best.match.toFixed(3) });
    });
    const audio = path.join(dir, `CM-${tag}.wav`); mix(M.wav, pieces, P.total, audio);
    const V = { audio, lines, loud: loudness(audio), quick: !!o.quick };
    const label = (o.quick ? '시험판 · ' : '') + 'AI 목소리';
    const mp4 = path.join(dir, `CM-${tag}.mp4`); makeVideo(song, P, base, work, audio, mp4, label); V.video = mp4; V.videoSec = +dur(mp4).toFixed(2);
    if (o.append) { const ap = path.join(dir, `${path.parse(o.append).name}+CM-${tag}.mp4`); appendTo(path.resolve(o.append), mp4, ap); V.appended = ap; V.appendedSec = +dur(ap).toFixed(2); }
    R.voices[w] = V;
    log(`${tag}: ${mp4} (${V.videoSec}초, ${V.loud.lufs} LUFS)`);
  }
  if (o.quick) R.warnings.push('--quick: 이 PC 내장 합성음 시험판 — 공개용 아님');
  fs.writeFileSync(path.join(dir, '결과.json'), JSON.stringify(R, null, 2));
  log('결과: ' + path.join(dir, '결과.json') + (R.warnings.length ? '\n주의:\n - ' + R.warnings.join('\n - ') : ''));
}

if (require.main === module) { try { main(); } catch (e) { console.error('실패: ' + e.message); process.exit(1); } }
module.exports = { assFile, similar, placeLine, findFluid };
