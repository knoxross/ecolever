#!/usr/bin/env node
/* 영상뚝딱 — 만든 뒤 자동 검사 (2026-12-01, 에코레버 쇼츠용)
 *
 *   node tools/video-check.js 목록.json [-o 결과폴더]
 *   목록.json = [{ "id":"2w-25", "date":"12/7", "video":"….mp4", "spec":"…/shorts.json", "caption":"….md(없어도 됨)", "noVoice":"목소리를 일부러 뺀 이유(목소리가 있으면 생략)" }]
 *
 * 보는 것: ①길이 ②첫 1초 글 ③글이 얼굴·가방 글자(ECO)를 가리는지 ④금지어 ⑤가격 0(부가세 붙어도 실패, 2.5.0)·50개 옆 '로고 인쇄 없이' ⑥10MB 안쪽 ⑦이어지는 끝 ⑧한 사진 최대 2편(photo-usage)·주의 사진
 *          ⑨2.5.0 관문(tools/gates.js): 사실 대조·날짜·요일·소재 화질·첫 2초 움직임·레비아
 * 결과: 표(check.md) + 편마다 글 상자를 그린 그림(빨강=영상 글, 파랑=얼굴, 초록=ECO). 실패가 있으면 끝 코드 1.
 * 한계: ECO 글자가 이미 글에 가려져 읽히지 않으면 못 찾습니다. 가방 몸통은 자동으로 찾지 못합니다. 글이 가방 몸통을 가리는지는 그림을 사람이 봅니다. 소리는 '있다/없다'만 봅니다.
 * 윈도우 글자 인식(한국어)과 얼굴 찾기를 쓰므로 윈도우에서만 ②③을 봅니다. 인터넷을 쓰지 않습니다.
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');
const kit = JSON.parse(fs.readFileSync(path.join(__dirname, '../promo/kits/ecolever.json'), 'utf8'));
const FORBID = [...new Set([...kit.forbidden, '합성섬유 0', '수의계약', '경품', '배송', '실물', '할인', '100% 천연'])];
const LEN = { min: 6, good: 15, max: 20 }, MAXB = 10e6;
// 파일 이름은 달라도 같은 장면인 사진(11/28 사진 비교) · 쓰기 전에 사람이 정해야 하는 사진
const SAME = { '2color-stripe.jpg': '화분2칼라', 'blog-224397594394-08.jpg': '화분2칼라', 'blog-224427148917-02.jpg': '초록통', 'blog-224427148917-08.jpg': '초록통', 'blog-224466104854-08.png': '초록통', 'blog-224427148917-04.jpg': '야외ECO-a', 'blog-224466104854-09.png': '야외ECO-a', 'blog-224363122105-06.jpg': '꽃병2칼라', 'blog-224397594394-07.jpg': '꽃병2칼라', 'blog-224466104854-10.png': '꽃병2칼라' };
const OPEN = '물건이 담겨 벌어진 가방(입체처럼 보임)', CUT = '배경을 지운 사진(실제 촬영 확인 못 함)';
const CARE = { '꽃병2칼라': '2칼라가 갈색으로 보임', 'product-1color.jpg': CUT, 'product-2color.jpg': CUT, 'blog-224446897489-06.jpg': '얼굴이 보임(동의 기록 못 봄)', 'blog-224446897489-03.jpg': '출처: 회사 블로그 10/19, 얼굴 없음, 촬영자 기록 없음(대표님께 확인 중)', '야외ECO-a': OPEN, 'blog-224427148917-03.jpg': OPEN, 'blog-224427148917-05.jpg': OPEN, 'blog-224427148917-06.jpg': OPEN, '초록통': OPEN };
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 });
const probe = v => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration,size', '-of', 'json', v]));
// a 상자가 b 상자에 덮이는 비율
const hits = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)) / (a.w * a.h);
const bare = s => String(s).replace(/[^0-9A-Za-z가-힣]/g, '');

// 글자·값 규칙(순수 함수: 시험에서 바로 부름). units = [{where, text}] 한 장면 또는 글 한 줄
function wordRules(units) {
  const bad = [];
  for (const { where, text } of units) {
    const t = String(text);
    const tw = t.split('[샘플]').join(''); // 대표님 12/1: 새 샘플 영상의 [샘플] 표시는 허용
    for (const w of FORBID) if (tw.includes(w)) bad.push(`금지어 '${w}' (${where})`);
    // 2.5.0(총괄 12/16, E-38): 공개 영상에는 가격 줄이 아예 없음 — '부가세'가 붙어도 실패(예전 '부가세 있으면 통과' 규칙 없앰)
    const pr = [...t.matchAll(/(\d[\d,]*)\s*(만\s*)?원(?![단래본료칙인형천자])/g)].map(m => m[0].trim());
    if (!/포인트|탄소중립/.test(t)) {
      for (const p of pr) bad.push(`가격 '${p}' — 공개 영상 가격 0 (${where})`);
      if (t.includes('부가세')) bad.push(`'부가세' — 공개 영상 가격 0 (${where})`);
    }
    if (/(^|[^0-9,])50\s*(개|장)부터/.test(t) && !/로고 인쇄 없/.test(t)) bad.push(`'50개부터'에 '로고 인쇄 없이' 없음 (${where})`);
  }
  return bad;
}
// 목소리 칸(필수): 완성.mp4.voice.json 이 이 파일 것이면 있음, 없으면 목록의 noVoice(이유)가 있어야 함
function voiceRule(file, it, spec) {
  const side = file + '.voice.json';
  if (fs.existsSync(side)) {
    const v = JSON.parse(fs.readFileSync(side, 'utf8'));
    if (v.sha256 !== crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')) return ['실패', '목소리 기록이 이 영상 것이 아님(다시 합치기)'];
    if (v.kind === 'song') return ['통과', `AI 노래 ${(v.to - v.from).toFixed(1)}초(${v.phrases.map(p => p.text).join(' / ')}) · AI 표시`];
    const off = v.lines.filter(l => { const c = spec.scenes[l.scene - 1]; return !c || (bare(l.text) !== bare(c.text) && bare(l.text) !== bare(c.text) + bare(c.sub || '')); });
    if (off.length) return ['실패', '자막과 다른 대사 ' + off.length + '줄'];
    return v.trial ? ['주의', v.lines.length + '줄, 합성 음성 시험판(공개용 아님)'] : ['통과', v.lines.length + '줄' + (v.ai ? ', AI 목소리(AI 표시)' : '')];
  }
  if (it.noVoice && String(it.noVoice).trim().length >= 5) return ['통과', '일부러 없음: ' + it.noVoice];
  return ['실패', '목소리 없음(이유도 없음)'];
}
module.exports = { wordRules, hits, voiceRule };

// 귀 검사(12/2 총괄 '귀검사.cjs', 대표님 '귀가 안 좋다'): 크기·최고점·갑자기 커짐·시작/끝/중간 무음·길이·균형·가사 받아쓰기.
// 2.4.0: 기본은 앱 안 도구 tools/ear-check.js(-14 LUFS·-1 dBTP·3초 단기 3 LU·받아쓰기 틀린 낱말 0). ECO_EAR 로 다른 도구를 고를 수 있음.
function earCheck(v) {
  const ear = process.env.ECO_EAR || path.join(__dirname, 'ear-check.js');
  if (!fs.existsSync(ear)) return ['확인 못함', '귀 검사 도구 없음'];
  const r = spawnSync(process.execPath, [ear, v], { encoding: 'utf8', maxBuffer: 1 << 24 }), o = (r.stdout || '') + (r.stderr || '');
  const lines = o.split(String.fromCharCode(10)).map(x => x.trim()).filter(x => /^(통과|주의|실패) · /.test(x));
  if (!lines.length) return ['확인 못함', '귀 검사 결과 없음'];
  const bad = lines.filter(x => x.startsWith('실패')), warn = lines.filter(x => x.startsWith('주의'));
  const pick = (bad.length ? bad : warn).map(x => x.slice(4)).join(' / ');
  return [bad.length ? '실패' : warn.length ? '주의' : '통과', pick || lines.length + '가지 통과'];
}

function main() {
  const args = process.argv.slice(2), oi = args.indexOf('-o');
  const listFile = args[0], OUT = path.resolve(oi >= 0 ? args[oi + 1] : 'video-check');
  if (!listFile) { console.error('사용법: node tools/video-check.js 목록.json [-o 결과폴더]'); process.exit(2); }
  const list = JSON.parse(fs.readFileSync(listFile, 'utf8')), at = f => path.resolve(path.dirname(listFile), f);
  fs.mkdirSync(OUT, { recursive: true });
  const rows = [], used = [];
  for (const it of list) {
    const v = at(it.video), spec = JSON.parse(fs.readFileSync(at(it.spec), 'utf8'));
    const p = probe(v), dur = +p.format.duration, size = +p.format.size, vs = p.streams.find(s => s.codec_type === 'video'), R = {}, look = [];
    R['길이'] = dur < LEN.min || dur > LEN.max ? ['실패', `${dur.toFixed(1)}초`] : dur > LEN.good ? ['주의', `${dur.toFixed(1)}초(15초 넘음)`] : ['통과', `${dur.toFixed(1)}초`];
    R['10MB'] = [size < MAXB ? '통과' : '실패', (size / 1e6).toFixed(1) + 'MB'];
    R['귀'] = earCheck(v);
    R['화면·소리'] = vs.width === 1080 && vs.height === 1920 && p.streams.some(s => s.codec_type === 'audio') ? ['통과', '1080×1920·소리 있음'] : ['실패', `${vs.width}×${vs.height}`];
    // 프레임: 첫 1초 세 장, 이후 1초 간격, 끝
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vc-')), ts = [0.1, 0.5, 0.9];
    const name = i => path.join(dir, String(i).padStart(3, '0') + '.jpg');
    for (let t = 1.6; t < dur - 0.4; t += 1) ts.push(+t.toFixed(2));
    ts.push(+(dur - 0.15).toFixed(2));
    ts.forEach((t, i) => ff('-ss', String(t), '-i', v, '-frames:v', '1', '-vf', 'scale=720:-1', '-q:v', '3', name(i)));
    const ps = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'video-check-ocr.ps1'), '-Dir', dir], { encoding: 'utf8', maxBuffer: 1 << 26 });
    let fr = []; try { fr = [].concat(JSON.parse(ps.stdout)); } catch (e) { fr = []; }
    const specWords = bare(spec.scenes.map(s => s.text + (s.sub || '')).join('') + (spec.outro || '') + (spec.outro_sub || ''));
    const cap = w => { const b = bare(w.t); return b.length >= 2 && w.h < 110 && specWords.includes(b); };
    if (!fr.length) { R['첫 1초 글'] = ['확인 못함', '글자 인식 안 됨']; R['가림'] = ['확인 못함', '']; }
    else {
      const first = fr.slice(1, 3).map(f => bare(f.words.map(w => w.t).join('')).replace(/[^가-힣]/g, '').length);
      const t0 = String(spec.scenes[0].text).replace(/\s/g, '');
      R['첫 1초 글'] = Math.max(...first) >= 4 ? [t0.length > 20 ? '주의' : '통과', `${t0.length}자`] : [spec.scenes[0].text ? '주의' : '실패', spec.scenes[0].text ? '글자 인식이 못 읽음, 그림으로 확인' : '첫 장면에 글 없음'];
      const over = new Set(), dl = [];
      fr.forEach((f, i) => {
        const caps = f.words.filter(cap), eco = f.words.filter(w => /^E.{0,2}[CG96].{0,2}[O0Q]?$/i.test(w.t) && w.h > 70 && w.w > 150);
        caps.forEach(w => dl.push([i, 'red', w])); f.faces.forEach(w => dl.push([i, 'blue', w])); eco.forEach(w => dl.push([i, 'lime', w]));
        for (const c of caps) {
          const b = { x: c.x - 14, y: c.y - 14, w: c.w + 28, h: c.h + 28 };
          if (f.faces.some(x => hits(x, b) > 0.02)) over.add(`얼굴 ${ts[i]}초`);
          if (eco.some(x => hits(x, b) > 0.03)) over.add(`가방 글자 ${ts[i]}초`);
        }
      });
      R['가림'] = over.size ? ['실패', [...over].join(', ')] : ['통과', '얼굴·ECO 글자 안 가림(가방 몸통은 그림으로)'];
      const faces = fr.map((f, i) => f.faces.length ? ts[i] : null).filter(x => x !== null);
      if (faces.length) look.push(`얼굴로 보이는 곳(잘못 찾을 수 있음, ${faces.slice(0, 3).join('·')}초${faces.length > 3 ? ' 등' : ''})`);
      const n = fr.length, cols = Math.min(8, n);
      const fl = fr.map((_, i) => `[${i}:v]${dl.filter(d => d[0] === i).map(d => `drawbox=x=${d[2].x}:y=${d[2].y}:w=${d[2].w}:h=${d[2].h}:color=${d[1]}:t=5`).join(',') || 'null'},scale=220:392,setsar=1[f${i}]`).join(';');
      ff(...fr.flatMap(f => ['-i', path.join(dir, f.f)]), '-filter_complex', fl + ';' + fr.map((_, i) => `[f${i}]`).join('') + `xstack=inputs=${n}:fill=white:layout=` + fr.map((_, i) => `${(i % cols) * 220}_${Math.floor(i / cols) * 392}`).join('|'), '-frames:v', '1', path.join(OUT, it.id + '.jpg'));
    }
    R['목소리'] = voiceRule(v, it, spec);
    // 이어지는 끝: 글자만 있는 어두운 카드로 끝나는지, 첫 장면과 닮았는지(글 자리를 뺀 위쪽 절반)
    const px = f => { const a = [...ff('-i', f, '-vf', 'crop=iw:ih*0.45:0:ih*0.15,scale=32:32,format=gray', '-frames:v', '1', '-f', 'rawvideo', '-')], m = a.reduce((x, y) => x + y, 0) / a.length; return { a, m, sd: Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length) }; };
    const A = px(name(0)), Z = px(name(ts.length - 1));
    const r = A.a.reduce((s, x, i) => s + (x - A.m) * (Z.a[i] - Z.m), 0) / A.a.length / (A.sd * Z.sd || 1);
    R['이어지는 끝'] = Z.m < 80 && Z.sd < 40 ? ['실패', '끝이 어두운 글자 카드(또는 카드로 넘어가는 중)'] : r > 0.6 ? ['통과', `첫 장면과 같은 장면(닮음 ${r.toFixed(2)})`] : ['주의', `어두운 카드는 없음, 첫 장면과 다른 사진(닮음 ${r.toFixed(2)})`];
    fs.rmSync(dir, { recursive: true, force: true });
    // 글자 규칙: 장면(영상 안 글 = 기획) + 올릴 글
    const units = spec.scenes.map((s, i) => ({ where: `장면${i + 1}`, text: [s.text, s.sub].filter(Boolean).join(' ').replace(/\n/g, ' ') }));
    if (spec.outro) units.push({ where: '끝', text: spec.outro + ' ' + (spec.outro_sub || '') });
    if (spec.upload) units.push({ where: '제목', text: spec.upload.title });
    if (it.caption) fs.readFileSync(at(it.caption), 'utf8').split('\n').forEach((l, i) => l.trim() && units.push({ where: `올릴 글 ${i + 1}줄`, text: l }));
    const wr = wordRules(units), f1 = wr.filter(x => x.startsWith('금지어')), f2 = wr.filter(x => !x.startsWith('금지어'));
    R['금지어'] = [f1.length ? '실패' : '통과', f1.join(', ')];
    R['값·부가세'] = [f2.length ? '실패' : '통과', f2.join(', ')];
    const photos = new Set(spec.scenes.filter(s => s.image).map(s => path.basename(s.image)).map(f => SAME[f] || f));
    // 2.5.0: 사진 횟수 기준 하나로 — 'ttuk-promo 만들기 전'과 같은 photo-usage(한 사진 게시·대기 합쳐 최대 2편). 예전 '3편 안 반복(GAP)' 없앰
    { const pu = require('./photo-usage.js').checkSpec({ brand: 'ecolever', ...spec }, path.dirname(at(it.spec)), it.slug || path.basename(path.dirname(at(it.spec))));
      R['사진 반복'] = [pu.result, pu.note]; }
    // 2.5.0 관문(tools/gates.js): 사실 대조·날짜·요일·소재 화질·첫 2초 화면 변화·레비아
    { const G = require('./gates.js'), capT = it.caption ? fs.readFileSync(at(it.caption), 'utf8') : '';
      const pre = G.preRender({ brand: 'ecolever', ...spec }, path.dirname(at(it.spec)), { caption: capT, date: it.when });
      for (const r of [...pre.rows, ...G.postRender(v).rows]) if (r.name !== '가격 0') R[r.name] = [r.result, r.result === '통과' ? '' : r.note]; }
    for (const f of photos) if (CARE[f]) look.push(`${f}: ${CARE[f]}`);
    used.push({ id: it.id, photos });
    const bad = Object.values(R).filter(x => x[0] === '실패').length, warn = Object.values(R).filter(x => x[0] === '주의' || x[0] === '확인 못함').length + look.length;
    const verdict = bad ? '실패' : warn ? '주의' : '통과';
    rows.push({ it, R, look, verdict });
    console.error(`${it.id}: ${verdict}`);
  }
  const keys = ['길이', '목소리', '첫 1초 글', '가림', '금지어', '값·부가세', '사실 대조', '날짜·요일', '소재 화질', '첫 2초 움직임', '0.5초 첫 화면', '첫 2초 화면 변화', 'AI 꼬리표', '레비아 업로드', '10MB', '이어지는 끝', '사진 반복', '화면·소리', '귀'];
  let md = `| 게시 | 편 | 결과 | ${keys.join(' | ')} | 사람이 정할 것 |\n|---|---|---|${keys.map(() => '---').join('|')}|---|\n`;
  for (const { it, R, look, verdict } of rows) md += `| ${it.date || ''} | ${it.id} | **${verdict}** | ${keys.map(k => R[k][0] + (R[k][1] ? ': ' + R[k][1] : '')).join(' | ')} | ${look.join(' / ') || '-'} |\n`;
  fs.writeFileSync(path.join(OUT, 'check.md'), md);
  console.log(md);
  process.exit(rows.some(x => x.verdict === '실패') ? 1 : 0);
}
if (require.main === module) main();
