#!/usr/bin/env node
/**
 * 영상뚝딱 — 광고 견적용 '맛보기 영상'(약 7초, 9:16) 자동 만들기 (정본 G-20, 총괄 12/18)
 *
 *   node tools/teaser.js --업종 빵집 --이름 "우리동네 빵집" --주소 "서울 동작구 상도동 123" [--사진 로고.png] [-o 폴더]
 *   (영문 이름도 됨: --industry --name --addr --photo --voice F1|M1 --no-listen)
 *
 * 장면 3개: ① 업종 그림(회사가 직접 그린 SVG) ② 업종 그림(광고주 사진이 있으면 그 1장)을 크게 + 가게 이름·구·동 카드
 *          ③ 끝 화면 지마당 CI 세로형(상표 출원본 11/29) + gmadang.com
 * 목소리: Supertonic 3 preset voice style 한 줄(기본 F1, 정본 C-38). 화면 왼쪽 위에 '예시 시안 · AI 목소리 · 실제 사람 아님'을 처음부터 끝까지.
 * 지킬 것: 받지 않는 업종(G-18)이면 만들지 않음(끝 코드 3) · 주소는 구·동까지만 씀(번지·호수 버림) · 계약 전에는 어디에도 게시하지 않음.
 * 결과: 폴더에 맛보기.mp4 + 결과.json(단계별 걸린 초, 받아쓰기, 표시 문구). 끝 코드 0 = 검사 통과, 4 = 검사 실패(길이·받아쓰기).
 */
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync, spawnSync } = require('child_process');
const { pickArt, artSvg } = require('./teaser/art.js');
const S = require('./cm/song.js'), VC = require('./cm/voice.js');
const { similar } = require('./ttuk-cm.js');

const LABEL = '예시 시안 · AI 목소리 · 실제 사람 아님';
const W = 1080, H = 1920, FPS = 30, TOTAL = 7.0;
const CUT = [0, 2.6, 5.2, TOTAL];   // 장면 경계(초)
const VOICE_AT = 0.5, VOICE_MAX = TOTAL - VOICE_AT - 0.5;   // 목소리는 0.5초에 시작해 6.5초 안에 끝남
const MAX_SPEED = 1.1;   // 빠르기 상한(총괄 12/18)
const PY = process.env.TTUK_CB_PY || 'C:/Tools/py311/venv-tts/Scripts/python.exe';
const HF = process.env.HF_HOME || 'C:/Tools/hf';

const run = (c, a, o) => execFileSync(c, a, Object.assign({ maxBuffer: 1 << 26 }, o));
const ff = (a, o) => run('ffmpeg', ['-v', 'error', '-y', ...a], o);
const dur = f => +run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim();
const exists = f => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } };
const fileUrl = f => 'file:///' + path.resolve(f).replace(/\\/g, '/');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------------------------------------------------------------- 받지 않는 업종(G-18 ②, 공유\지마당-광고상품안 ②) */
// 애매하면 받지 않음. 업종과 가게 이름 둘 다 봄.
const REJECT = [
  ['돈', /대부|대출|사채|코인|가상\s*자산|암호\s*화폐|리딩|투자\s*(방|자문|클럽)|다단계|유사\s*수신|캐피탈/],
  ['사행', /도박|카지노|토토|베팅|배팅|슬롯|경마|홀덤/],
  ['성인', /성인|유흥|룸\s*(살롱|싸롱)|안마|키스방|만남|데이트\s*앱|채팅\s*앱/],
  ['의료·건강', /병원|의원|치과|한의|한방|피부과|성형|시술|클리닉|약국|의약|건강\s*기능|건기식|효능|효과|치료|다이어트|비만|탈모\s*치료|요양/],
  ['정치·종교', /정당|후보|선거|교회|성당|사찰|포교|선교|종교/],
  ['술·담배', /술집|주점|호프|포차|맥주|소주|막걸리|와인\s*바|칵테일|펍|주류|양조|담배|전자\s*담배|베이프|\bbar\b|\bpub\b/i],
  ['부동산', /분양|재개발|재건축|기획\s*부동산|지역\s*주택\s*조합/],
  ['기타', /흥신소|심부름|탐정|행정\s*사|대행|비방/],
];
function checkIndustry(industry, name) {
  const s = `${industry || ''} ${name || ''}`;
  for (const [group, re] of REJECT) { const m = s.match(re); if (m) return { ok: false, group, word: m[0] }; }
  return { ok: true };
}

/* ---------------------------------------------------------------- 주소: 구·동까지만 */
// '서울특별시 동작구 상도동 123-4 2층' → { si:'서울', gu:'동작구', dong:'상도동' }. 번지·호수·건물 이름은 버림.
function parseAddr(addr) {
  const s = String(addr || '').replace(/\([^)]*\)/g, ' ');
  const si = (s.match(/(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)/) || [])[1] || '';
  const gu = (s.match(/([가-힣]{1,6}(?:구|군))(?=\s|$)/) || s.match(/([가-힣]{1,6}시)(?=\s)(?![가-힣]*구)/) || [])[1] || '';
  const dong = (s.match(/([가-힣]{1,6}[0-9]?(?:동|읍|면|가))(?=\s|$|[0-9])/) || [])[1] || '';
  return { si, gu, dong: dong && dong !== gu ? dong : '' };
}
const placeText = a => [a.gu, a.dong].filter(Boolean).join(' ');

/* ---------------------------------------------------------------- 읽는 한 줄 */
function voiceLine(name, a) {
  const where = a.dong || a.gu;
  return `${where} ${name}, 지마당에서 만나요.`;
}

/* ---------------------------------------------------------------- 장면 그림(크롬으로 HTML 을 찍음) */
function findChrome() {
  return process.env.TTUK_CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(exists);
}
function shot(html, png, work) {
  const chrome = findChrome();
  if (!chrome) throw new Error('크롬(또는 엣지)이 없어 장면 그림을 만들 수 없음');
  const f = path.join(work, path.basename(png, '.png') + '.html');
  fs.writeFileSync(f, html);
  spawnSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--window-size=${W},${H}`, '--screenshot=' + png, fileUrl(f)], { timeout: 60000 });
  if (!exists(png)) throw new Error('장면 그림을 찍지 못함: ' + png);
  return png;
}
const BASE_CSS = `html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;font-family:'Malgun Gothic','Noto Sans KR',sans-serif}
  .ex{position:absolute;right:56px;top:170px;padding:10px 26px;border:4px solid currentColor;border-radius:14px;font-size:40px;font-weight:700}`;
// 그림은 위 표시(0~150) 아래 ~ 아래 자막(약 1400~) 위 칸에만
function sceneArt(art, industry) {
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
  body{background:${art.bg};color:${art.ink || art.c2}}
  main{position:absolute;left:0;right:0;top:230px;height:1100px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:40px}
  h1{margin:0;font-size:96px;letter-spacing:-2px;color:${art.ink || art.c2}}</style>
  <div class="ex">예시</div><main>${artSvg(art, 700)}<h1>${esc(industry)}</h1></main>`;
}
// 가운데 장면: 업종 그림(또는 광고주 사진)을 크게 + 그 아래 흰 카드에 가게 이름·구·동 (총괄 12/18 '글자만이면 약함')
function sceneName(name, place, art, photo) {
  const ink = art.ink || art.c2;
  const fs1 = name.length <= 6 ? 136 : name.length <= 9 ? 112 : name.length <= 13 ? 90 : 72;
  const pic = photo
    ? `<img class="ph" src="${fileUrl(photo)}">`
    : artSvg(art, 780);
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
  body{background:${art.bg};color:${ink}}
  .dots{position:absolute;inset:0;background-image:radial-gradient(${art.c1}22 14px,transparent 15px);background-size:120px 120px;background-position:30px 60px}
  .pic{position:absolute;left:0;right:0;top:170px;height:780px;display:flex;align-items:center;justify-content:center}
  .ph{max-width:920px;max-height:740px;object-fit:contain;border-radius:28px;box-shadow:0 18px 50px rgba(0,0,0,.25)}
  .card{position:absolute;left:70px;right:70px;top:950px;background:#fff;border-radius:44px;padding:52px 40px 56px;box-shadow:0 18px 50px rgba(0,0,0,.12);display:flex;flex-direction:column;align-items:center;text-align:center;gap:30px}
  .chip{font-size:42px;font-weight:700;background:${art.c1};color:#fff;padding:12px 32px;border-radius:999px}
  h1{margin:0;font-size:${fs1}px;line-height:1.15;letter-spacing:-2px;word-break:keep-all;color:#16211a}
  .pl{display:flex;align-items:center;gap:16px;font-size:60px;font-weight:700;color:${ink}}</style>
  <div class="dots"></div><div class="ex">예시</div>
  <div class="pic">${pic}</div>
  <div class="card"><div class="chip">우리 동네 광고</div><h1>${esc(name)}</h1>
  <div class="pl"><svg width="52" height="68" viewBox="0 0 56 72"><path d="M28 2C14 2 3 13 3 27c0 19 25 43 25 43s25-24 25-43C53 13 42 2 28 2z" fill="${art.c1}"/><circle cx="28" cy="27" r="10" fill="#fff"/></svg>${esc(place)}</div></div>`;
}
// 끝 화면: 지마당 CI 세로형(상표 출원본 11/29 — 공유\브랜드-CI-상표\지마당\지마당-CI-표준매뉴얼-출원본-1129.jpg)
// 심벌은 gmadang 저장소 tools/logo.mjs 와 같은 그림(5×5 칸, 정중앙 빨강, 지마당 그린 #0B6B3A · 지마당 레드 #E53935).
// 글자 '지마당' 먹색 굵게 + 'GMADANG' 그린 자간 넓게. 색·비율은 바꾸지 않음.
const CI_G = '#0B6B3A', CI_R = '#E53935';
const ciMark = s => `<svg viewBox="0 0 120 120" width="${s}" height="${s}" style="display:block">` + [...Array(25)].map((_, i) => `<rect x="${(i % 5) * 25}" y="${Math.floor(i / 5) * 25}" width="20" height="20" rx="4" fill="${i === 12 ? CI_R : CI_G}"/>`).join('') + '</svg>';
function sceneEnd() {
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
  body{background:#fff}
  main{position:absolute;left:0;right:0;top:260px;height:1100px;display:flex;flex-direction:column;align-items:center;justify-content:center}
  .wm{margin:44px 0 0;font-family:'Noto Sans KR','Malgun Gothic',sans-serif;font-weight:900;font-size:176px;line-height:1;letter-spacing:-4px;color:#111}
  .en{margin:26px 0 0;font-family:'Noto Sans KR','Malgun Gothic',sans-serif;font-weight:800;font-size:54px;letter-spacing:22px;padding-left:22px;color:${CI_G}}
  .url{margin:90px 0 0;font-size:52px;font-weight:700;color:#444}</style>
  <main>${ciMark(400)}<div class="wm">지마당</div><div class="en">GMADANG</div><div class="url">gmadang.com</div></main>`;
}

/* ---------------------------------------------------------------- 자막(위 표시 + 아래 한 줄) */
const assTime = t => { const cs = Math.round(t * 100), h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, s = Math.floor(cs / 100) % 60; return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
function assFile(f, line, vEnd) {
  const L = ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Label,Malgun Gothic,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H99000000,1,0,0,0,100,100,0,0,3,10,0,7,40,40,50,1',
    'Style: Line,Malgun Gothic,70,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,6,2,2,70,70,430,1', '',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 1,${assTime(0)},${assTime(TOTAL)},Label,,0,0,0,,${LABEL}`,
    `Dialogue: 0,${assTime(VOICE_AT)},${assTime(Math.min(TOTAL, vEnd + 0.3))},Line,,0,0,0,,{\\fad(120,120)}${line}`];
  fs.writeFileSync(f, '\ufeff' + L.join('\r\n') + '\r\n', 'utf8');
}

/* ---------------------------------------------------------------- 목소리·받아쓰기 */
// 목소리 설정은 tools/cm/voice.js(정본 C-41): F1 = 0.92·쉼 0.35초·말끝 내림·숫자 한글, M1 = 기본. speed 는 그 빠르기에 곱하는 값(1.0·0.95·1.05)
function speak(voice, text, out, speed) {
  VC.speak(PY, voice, text, out, { scale: speed });
  // 앞뒤 무음 자르기
  const t = out.replace(/\.wav$/, '-t.wav');
  ff(['-i', out, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse', t]);
  return t;
}
function listen(files) {
  const r = spawnSync(PY, [path.join(__dirname, 'cm', 'listen.py'), ...files], { env: Object.assign({}, process.env, { HF_HOME: HF, PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1' }), encoding: 'utf8', maxBuffer: 1 << 26 });
  try { return JSON.parse((r.stdout || '').trim().split('\n').pop()); } catch (e) { return null; }
}

/* ---------------------------------------------------------------- 본체 */
function args(a) {
  const o = { voice: 'F1', listen: true };
  const key = { '--업종': 'industry', '--industry': 'industry', '--이름': 'name', '--name': 'name', '--주소': 'addr', '--addr': 'addr', '--사진': 'photo', '--photo': 'photo', '--목소리': 'voice', '--voice': 'voice', '-o': 'out', '--out': 'out' };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--no-listen') o.listen = false;
    else if (a[i] === '--요청' || a[i] === '--request') o.request = a[++i];
    else if (key[a[i]]) o[key[a[i]]] = a[++i];
  }
  return o;
}
// 지마당 관리 화면 '맛보기 요청' 한 건(JSON) → 입력. 형식은 README '맛보기 요청 JSON'.
//   { "id": "T-20261218-001", "업종": "빵집", "이름": "가게 이름", "주소": "서울 동작구 상도동", "사진": "photo.jpg", "목소리": "F1" }
// 사진은 요청 파일이 있는 폴더 기준 상대 경로(또는 절대 경로). 영문 칸(industry·name·addr·photo·voice)도 받음.
function fromRequest(j, dir) {
  const pick = (...k) => { for (const x of k) if (j[x] != null && j[x] !== '') return String(j[x]); return undefined; };
  const photo = pick('사진', 'photo');
  return {
    id: pick('id', '요청번호'), industry: pick('업종', 'industry'), name: pick('이름', 'name'), addr: pick('주소', 'addr'),
    photo: photo ? path.resolve(dir || '.', photo) : undefined, voice: pick('목소리', 'voice') || 'F1',
  };
}
function make(o) {
  const T0 = Date.now(), step = {}; let t = T0;
  const lap = k => { const n = Date.now(); step[k] = +((n - t) / 1000).toFixed(1); t = n; };
  const industry = String(o.industry || '').trim(), name = String(o.name || '').trim();
  if (!industry || !name || !o.addr) { const e = new Error('업종·이름·주소를 모두 넣어 주세요'); e.code = 2; throw e; }
  const chk = checkIndustry(industry, name);
  if (!chk.ok) { const e = new Error(`받지 않는 업종(G-18 '${chk.group}': '${chk.word}')이라 만들지 않습니다`); e.code = 3; throw e; }
  const a = parseAddr(o.addr);
  if (!a.gu) { const e = new Error('주소에서 구(또는 군·시)를 찾지 못했습니다: ' + o.addr); e.code = 2; throw e; }
  const line = voiceLine(name, a), place = placeText(a);
  const bad = S.lyricProblems({ lyrics: [{ text: `${industry} ${name} ${place}`, say: line }] });
  if (bad.length) { const e = new Error('금지 표현: ' + bad.join(', ')); e.code = 3; throw e; }
  if (o.photo && !exists(o.photo)) { const e = new Error('사진 파일이 없음: ' + o.photo); e.code = 2; throw e; }
  if (!['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'].includes(o.voice)) { const e = new Error('목소리는 F1~F5·M1~M5'); e.code = 2; throw e; }

  const stamp = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const out = path.resolve(o.out || path.join(__dirname, '..', 'out', 'teaser', `${stamp}-${name.replace(/[^가-힣A-Za-z0-9]/g, '').slice(0, 16)}`));
  const work = path.join(out, '작업'); fs.mkdirSync(work, { recursive: true });

  // 1) 목소리 — 받아쓰기가 100% 될 때까지 빠르기를 바꿔 최대 3번
  const tries = [1.0, 0.95, 1.05], takes = [];
  let voice = null;
  for (let k = 0; k < tries.length && !voice; k++) {
    const w = speak(o.voice, line, path.join(work, `v${k}.wav`), tries[k]);
    let d = dur(w), sp = 1;
    if (d > VOICE_MAX) { sp = d / VOICE_MAX; if (sp > MAX_SPEED) { takes.push({ speed: tries[k], sec: +d.toFixed(2), note: '너무 김' }); continue; } }
    const tk = { file: w, speed: tries[k], tempo: +sp.toFixed(3), sec: +(d / sp).toFixed(2) };
    if (o.listen) {
      const heard = (listen([w]) || [''])[0] || '';
      tk.heard = heard; tk.match = +similar(line, heard).toFixed(3);
    } else tk.match = null;
    takes.push(tk);
    if (!o.listen || tk.match >= 1) voice = tk;
  }
  if (!voice) voice = takes.filter(x => x.file).sort((x, y) => (y.match || 0) - (x.match || 0))[0];
  if (!voice) { const e = new Error('목소리가 6초 안에 들어가지 않음(이름이 너무 김)'); e.code = 4; throw e; }
  lap('목소리·받아쓰기');

  // 2) 장면 그림 3장
  const art = pickArt(industry);
  const pngs = [
    shot(sceneArt(art, industry), path.join(work, 's0.png'), work),
    shot(sceneName(name, place, art, o.photo), path.join(work, 's1.png'), work),
    shot(sceneEnd(), path.join(work, 's2.png'), work),
  ];
  lap('장면 그림');

  // 3) 영상: 장면마다 살짝 다가가기 + 0.15초 페이드, 자막(위 표시·아래 한 줄), 소리 -16 LUFS
  const clips = pngs.map((p, k) => {
    const d = CUT[k + 1] - CUT[k], n = Math.round(d * FPS), c = path.join(work, `c${k}.mp4`);
    ff(['-loop', '1', '-i', p, '-vf', `zoompan=z='1+0.0009*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${n}:s=${W}x${H}:fps=${FPS},fade=t=in:st=0:d=0.15,format=yuv420p`, '-frames:v', String(n), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', c]);
    return c;
  });
  fs.writeFileSync(path.join(work, 'list.txt'), clips.map(c => `file '${c.replace(/\\/g, '/')}'`).join('\n'));
  ff(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', 'v.mp4'], { cwd: work });
  assFile(path.join(work, 't.ass'), line, VOICE_AT + voice.sec);
  const tempo = voice.tempo > 1.001 ? `atempo=${voice.tempo},` : '';
  const mp4 = path.join(out, '맛보기.mp4');
  ff(['-i', 'v.mp4', '-i', voice.file, '-filter_complex', `[1:a]${tempo}adelay=${Math.round(VOICE_AT * 1000)}:all=1,apad,atrim=0:${TOTAL},loudnorm=I=-16:TP=-1.5:LRA=7,aresample=44100[a]`,
    '-map', '0:v', '-map', '[a]', '-vf', 'subtitles=t.ass', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-t', String(TOTAL), '-movflags', '+faststart', mp4], { cwd: work });
  lap('영상 합치기');

  // 4) 검사: 길이 7±1초, 받아쓰기 100%, 표시 문구가 자막 파일에 처음~끝
  const D = dur(mp4), ass = fs.readFileSync(path.join(work, 't.ass'), 'utf8');
  const labelOk = ass.includes(`Dialogue: 1,${assTime(0)},${assTime(TOTAL)},Label,,0,0,0,,${LABEL}`);
  const checks = { 길이: Math.abs(D - 7) <= 1, 받아쓰기: o.listen ? voice.match >= 1 : null, 표시문구: labelOk, 빠르기: voice.tempo <= MAX_SPEED };
  const ok = Object.values(checks).every(v => v !== false);
  const R = {
    요청id: o.id || '', 만든때: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19).replace('T', ' ') + ' KST', 입력: { 업종: industry, 이름: name, 구동: place, 사진: o.photo ? path.basename(o.photo) : '' },
    그림: o.photo ? '광고주 사진' : `직접 그린 업종 그림(${art.key})`, 목소리: `Supertonic 3 ${o.voice}`, 한줄: line, 표시: LABEL,
    받아쓰기: voice.heard == null ? '안 함' : voice.heard, 일치율: voice.match, 빠르기: voice.tempo, 시도: takes.map(({ file, ...x }) => x),
    길이초: +D.toFixed(2), 검사: checks, 통과: ok, 걸린초: Object.assign(step, { 합계: +((Date.now() - T0) / 1000).toFixed(1) }), 게시: '계약 전에는 어디에도 게시하지 않음(G-20)',
  };
  fs.writeFileSync(path.join(out, '결과.json'), JSON.stringify(R, null, 2));
  return { out, mp4, R };
}

if (require.main === module) {
  let o = args(process.argv.slice(2));
  if (o.request) {   // 요청 파일 모드: 결과는 -o 폴더(없으면 요청 파일 옆 <id> 폴더)에. 실패해도 결과.json 을 남김
    let j;
    try { j = JSON.parse(fs.readFileSync(o.request, 'utf8').replace(/^﻿/, '')); } catch (e) { console.error('실패: 요청 파일을 읽지 못함: ' + e.message); process.exit(2); }
    const dir = path.dirname(path.resolve(o.request)), r = fromRequest(j, dir);
    o = Object.assign({}, o, r, { out: o.out || path.join(dir, String(r.id || 'teaser').replace(/[^가-힣A-Za-z0-9_-]/g, '')) });
  }
  if (!o.industry && !o.name) {
    console.log('사용: node tools/teaser.js --업종 빵집 --이름 "가게 이름" --주소 "서울 동작구 상도동" [--사진 파일] [--목소리 F1|M1] [-o 폴더] [--no-listen]');
    console.log('   또는: node tools/teaser.js --요청 요청.json [-o 폴더]');
    process.exit(2);
  }
  try {
    const { mp4, R } = make(o);
    console.log(`${R.통과 ? '통과' : '검사 실패'} · ${R.길이초}초 · 받아쓰기 ${R.일치율 == null ? '안 함' : Math.round(R.일치율 * 100) + '%'} · ${R.걸린초.합계}초 걸림`);
    console.log(mp4);
    process.exit(R.통과 ? 0 : 4);
  } catch (e) {
    console.error('실패: ' + e.message);
    if (o.request && o.out) {
      fs.mkdirSync(o.out, { recursive: true });
      fs.writeFileSync(path.join(o.out, '결과.json'), JSON.stringify({ 요청id: o.id || '', 통과: false, 끝코드: e.code || 1, 사유: e.message, 게시: '계약 전에는 어디에도 게시하지 않음(G-20)' }, null, 2));
    }
    process.exit(e.code || 1);
  }
}
module.exports = { fromRequest, ciMark, LABEL, checkIndustry, parseAddr, placeText, voiceLine, args, REJECT };
