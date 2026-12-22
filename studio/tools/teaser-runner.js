#!/usr/bin/env node
/**
 * 맛보기 영상 실행기 — 지마당 '맛보기 요청'을 가져와 만들고 올립니다 (G-20, 총괄 12/18 결정 · 지마당 세션 12/18 회신 형식)
 *
 *   set GM_TEASER_KEY=…   (키는 대표님이 서버와 이 PC에만 넣음. 코드·저장소·로그에 쓰지 않음)
 *   node tools/teaser-runner.js --once            요청을 한 번 가져와 모두 처리
 *   node tools/teaser-runner.js --loop 10         10분마다 반복
 *   [--dir 작업폴더]  (기본 studio/out/teaser-runner)   [--url https://www.gmadang.com/api/teaser.php]
 *
 * 1) GET  <url>?pull=1   (헤더 X-GM-Key) → {"ok":true,"items":[{id,업종,이름,주소,사진?,목소리?}]}
 * 2) 사진 칸이 있으면 같은 키로 내려받아 <id>/photo.jpg (같은 주소(origin)의 사진만 받음)
 * 3) node tools/teaser.js --요청 <id>/요청.json -o <id>/결과
 * 4) POST <url> multipart: id, video=맛보기.mp4(통과했을 때만, 20MB 이하), result=결과.json 본문
 * 다른 파이썬 작업(목소리·받아쓰기)이 돌고 있으면 비기를 기다립니다(최대 20분, 넘으면 이번 회차는 건너뜀 → 서버가 30분 뒤 '요청'으로 되돌림).
 * 계약 전에는 어디에도 게시하지 않습니다. 올린 영상은 지마당 관리 화면에서만 봅니다.
 */
const fs = require('fs'), path = require('path');
const { spawnSync, execFileSync } = require('child_process');

const ID_RE = /^T-\d{8}-\d{3}$/;
const MAX_VIDEO = 20 * 1024 * 1024;

function opts(a) {
  const o = { url: process.env.GM_TEASER_URL || 'https://www.gmadang.com/api/teaser.php', dir: path.join(__dirname, '..', 'out', 'teaser-runner'), teaser: path.join(__dirname, 'teaser.js'), wait: 20 };
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--once') o.once = true;
    else if (a[i] === '--loop') o.loop = +a[++i];
    else if (a[i] === '--url') o.url = a[++i];
    else if (a[i] === '--dir') o.dir = a[++i];
    else if (a[i] === '--teaser') o.teaser = a[++i];   // 시험용(가짜 만들기)
    else if (a[i] === '--wait') o.wait = +a[++i];
  }
  return o;
}
const log = m => console.log(`[${new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 19)}] ${m}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function pythonBusy() {
  if (process.platform !== 'win32' || process.env.TEASER_SKIP_PY_CHECK) return false;
  try { return /python\.exe/i.test(execFileSync('tasklist', ['/FI', 'IMAGENAME eq python.exe'], { encoding: 'utf8' })); } catch (e) { return false; }
}
async function waitPython(min) {
  const end = Date.now() + min * 60e3;
  while (pythonBusy()) { if (Date.now() > end) return false; await sleep(15e3); }
  return true;
}

async function pull(o, key) {
  const u = new URL(o.url); u.searchParams.set('pull', '1');
  const r = await fetch(u, { headers: { 'X-GM-Key': key } });
  if (!r.ok) throw new Error(`요청 목록 ${r.status}`);
  const j = await r.json();
  if (!j || j.ok !== true || !Array.isArray(j.items)) throw new Error('요청 목록 모양이 다름');
  return j.items;
}
async function fetchPhoto(o, key, src, file) {
  const u = new URL(src, o.url);
  if (u.origin !== new URL(o.url).origin) throw new Error('사진 주소가 지마당 주소가 아님');
  const r = await fetch(u, { headers: { 'X-GM-Key': key } });
  if (!r.ok) throw new Error(`사진 ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > MAX_VIDEO) throw new Error('사진이 너무 큼');
  fs.writeFileSync(file, b);
}
async function upload(o, key, id, result, video) {
  const fd = new FormData();
  fd.append('id', id);
  fd.append('result', JSON.stringify(result));
  if (video) fd.append('video', new Blob([fs.readFileSync(video)], { type: 'video/mp4' }), '맛보기.mp4');
  const r = await fetch(o.url, { method: 'POST', headers: { 'X-GM-Key': key }, body: fd });
  if (!r.ok) throw new Error(`올리기 ${r.status}`);
}

async function handle(o, key, it) {
  const id = String(it.id || '');
  if (!ID_RE.test(id)) { log(`건너뜀: id 형식이 아님(${id.slice(0, 30)})`); return { id, skipped: true }; }
  const d = path.join(o.dir, id); fs.mkdirSync(d, { recursive: true });
  const req = { id, 업종: it.업종, 이름: it.이름, 주소: it.주소, 목소리: it.목소리 || 'F1' };
  let result, code;
  try {
    if (it.사진) { await fetchPhoto(o, key, it.사진, path.join(d, 'photo.jpg')); req.사진 = 'photo.jpg'; }
    fs.writeFileSync(path.join(d, '요청.json'), JSON.stringify(req, null, 2));
    const out = path.join(d, '결과');
    const p = spawnSync(process.execPath, [o.teaser, '--요청', path.join(d, '요청.json'), '-o', out], { encoding: 'utf8', maxBuffer: 1 << 24 });
    code = p.status;
    try { result = JSON.parse(fs.readFileSync(path.join(out, '결과.json'), 'utf8')); }
    catch (e) { result = { 요청id: id, 통과: false, 끝코드: code || 1, 사유: ((p.stderr || '').trim().split('\n').pop() || '결과 없음').slice(0, 300) }; }
  } catch (e) {
    code = 1; result = { 요청id: id, 통과: false, 끝코드: 1, 사유: e.message };
  }
  let video = path.join(d, '결과', '맛보기.mp4');
  if (!(code === 0 && result.통과 === true && fs.existsSync(video))) video = null;
  else if (fs.statSync(video).size > MAX_VIDEO) { result = Object.assign({}, result, { 통과: false, 끝코드: 4, 사유: '영상이 20MB 를 넘음' }); video = null; }
  await upload(o, key, id, result, video);
  log(`${id}: ${video ? '통과 · 영상 올림' : `실패(끝코드 ${result.끝코드}) · 결과만 올림`}`);
  return { id, code, uploaded: !!video };
}

async function once(o, key) {
  const items = await pull(o, key);
  log(`요청 ${items.length}건`);
  const done = [];
  for (const it of items) {
    if (!(await waitPython(o.wait))) { log('다른 파이썬 작업이 끝나지 않아 이번 회차는 여기서 멈춤'); break; }
    try { done.push(await handle(o, key, it)); } catch (e) { log(`${it && it.id}: ${e.message}`); done.push({ id: it && it.id, error: e.message }); }
  }
  return done;
}

async function main() {
  const o = opts(process.argv.slice(2));
  const key = process.env.GM_TEASER_KEY;
  if (!key) { console.error('실패: GM_TEASER_KEY 가 없음(대표님이 이 PC에 넣는 키)'); process.exit(2); }
  if (!o.once && !o.loop) { console.log('사용: node tools/teaser-runner.js --once | --loop 분'); process.exit(2); }
  do {
    try { await once(o, key); } catch (e) { log('실패: ' + e.message); if (o.once) process.exit(1); }
    if (o.loop) await sleep(o.loop * 60e3);
  } while (o.loop);
}
if (require.main === module) main();
module.exports = { opts, pull, handle, once, ID_RE };
