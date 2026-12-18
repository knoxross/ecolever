// node tests/teaser-runner.test.js — 맛보기 실행기: 가짜 지마당 서버 + 가짜 만들기로 가져오기·사진·올리기·실패 결과 확인
const assert = require('assert'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const R = require('../tools/teaser-runner.js');
let n = 0; const ok = (v, m) => { assert.ok(v, m); n++; };

const KEY = 'test-key-not-real';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trun-'));
// 가짜 만들기: 업종이 '호프'면 끝코드 3, 아니면 작은 mp4 와 결과.json
const fake = path.join(tmp, 'fake-teaser.js');
fs.writeFileSync(fake, `const fs=require('fs'),path=require('path');const a=process.argv.slice(2);const req=a[a.indexOf('--요청')+1],out=a[a.indexOf('-o')+1];
const j=JSON.parse(fs.readFileSync(req,'utf8'));fs.mkdirSync(out,{recursive:true});
if(j.업종==='호프'){fs.writeFileSync(path.join(out,'결과.json'),JSON.stringify({요청id:j.id,통과:false,끝코드:3,사유:'받지 않는 업종'}));process.exit(3)}
if(j.사진&&!fs.existsSync(path.join(path.dirname(req),j.사진)))process.exit(2);
fs.writeFileSync(path.join(out,'맛보기.mp4'),'FAKEMP4');fs.writeFileSync(path.join(out,'결과.json'),JSON.stringify({요청id:j.id,통과:true,사진:!!j.사진}));`);

const posts = []; let badKey = 0;
const srv = http.createServer((q, s) => {
  if (q.headers['x-gm-key'] !== KEY) { badKey++; s.writeHead(403); return s.end(); }
  const u = new URL(q.url, 'http://x');
  if (q.method === 'GET' && u.searchParams.get('pull')) {
    s.setHeader('content-type', 'application/json');
    return s.end(JSON.stringify({ ok: true, items: [
      { id: 'T-20261218-001', 업종: '빵집', 이름: '가', 주소: '서울 동작구 상도동', 목소리: 'F1' },
      { id: 'T-20261218-002', 업종: '카페', 이름: '나', 주소: '서울 동작구 흑석동', 사진: '/api/teaser.php?photo=T-20261218-002' },
      { id: 'T-20261218-003', 업종: '호프', 이름: '다', 주소: '서울 동작구 흑석동' },
      { id: '../../etc', 업종: '빵집', 이름: '라', 주소: '서울 동작구' },
      { id: 'T-20261218-005', 업종: '빵집', 이름: '마', 주소: '서울 동작구', 사진: 'https://evil.example/p.jpg' },
    ] }));
  }
  if (q.method === 'GET' && u.searchParams.get('photo')) return s.end(Buffer.from('JPEGDATA'));
  if (q.method === 'POST') { const b = []; q.on('data', c => b.push(c)); q.on('end', () => { posts.push(Buffer.concat(b).toString('utf8')); s.end('{"ok":true}'); }); return; }
  s.writeHead(404); s.end();
});

srv.listen(0, '127.0.0.1', async () => {
  try {
    const url = `http://127.0.0.1:${srv.address().port}/api/teaser.php`;
    process.env.TEASER_SKIP_PY_CHECK = '1';
    const o = R.opts(['--once', '--url', url, '--dir', path.join(tmp, 'work'), '--teaser', fake]);
    const done = await R.once(o, KEY);
    ok(badKey === 0, '모든 요청에 키 헤더');
    ok(done.length === 5, '5건 처리');
    ok(posts.length === 4, `올린 것 4건(잘못된 id 1건은 건너뜀): ${posts.length}`);
    const p1 = posts.find(p => p.includes('T-20261218-001'));
    ok(p1 && /name="video"/.test(p1) && p1.includes('FAKEMP4') && /name="result"/.test(p1), '통과한 건은 영상+결과');
    const p2 = posts.find(p => p.includes('T-20261218-002'));
    ok(p2 && p2.includes('FAKEMP4') && p2.includes('"사진":true'), '사진 내려받아 넘김');
    ok(fs.readFileSync(path.join(tmp, 'work', 'T-20261218-002', 'photo.jpg'), 'utf8') === 'JPEGDATA', '사진 파일');
    const p3 = posts.find(p => p.includes('T-20261218-003'));
    ok(p3 && !/name="video"/.test(p3) && p3.includes('"끝코드":3'), '거절은 결과만');
    const p5 = posts.find(p => p.includes('T-20261218-005'));
    ok(p5 && !/name="video"/.test(p5) && p5.includes('지마당 주소가 아님'), '다른 주소 사진은 받지 않음');
    ok(!fs.existsSync(path.join(tmp, 'etc')) && done.some(d => d.skipped), '잘못된 id 는 폴더를 만들지 않음');
    ok(posts.every(p => !p.includes(KEY)), '키가 본문에 들어가지 않음');
    console.log(`통과 ${n}`);
  } catch (e) { console.error(e); process.exitCode = 1; }
  finally { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
