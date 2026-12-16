#!/usr/bin/env node
/* 영상뚝딱 — 홍보물 한 묶음 만들기
 *   node tools/ttuk-promo.js promo/jobs/2026-11-16-ecolever [-o 완성폴더]
 * 기획 파일(spec.json) 하나로:
 *   shorts.json(9:16 쇼츠·릴스·틱톡) + feed.json(1:1 인스타 피드) 작업 파일 → 영상 2편
 *   + 표지 이미지(cover-*.jpg) + 장면 확인용 한 장(sheet-*.jpg) + 올릴 문구(caption.md)
 * Copyright (주)알앤케이그린월드
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const STUDIO = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const dir = path.resolve(args.find(a => !a.startsWith('-')) || '');
const oi = args.indexOf('-o');
if (!fs.existsSync(path.join(dir, 'spec.json'))) { console.error('사용법: node tools/ttuk-promo.js <기획 폴더(spec.json 있는 곳)> [-o 완성폴더]'); process.exit(2); }
const outDir = path.resolve(oi >= 0 ? args[oi + 1] : path.join(STUDIO, '..', 'deliver', 'promo', path.basename(dir)));
fs.mkdirSync(outDir, { recursive: true });

const spec0 = JSON.parse(fs.readFileSync(path.join(dir, 'spec.json'), 'utf8'));
// 0) 브랜드 키트만 불러오고, 다른 브랜드 요소가 섞이면 만들기 전에 멈춤 (영상 하나 = 브랜드 하나)
const { checkSpec } = require('./brand-kit.js');
const chk = checkSpec(spec0);
if (chk.errors.length) { console.error(`❌ 브랜드 섞임 검사 실패 — ${chk.kit ? chk.kit.name : spec0.brand}`); chk.errors.forEach(e => console.error('   - ' + e)); process.exit(3); }
const spec = chk.fixed;
(chk.warnings || []).forEach(w => console.error('⚠️ ' + w));
// 2.4.0 출력 전 자동 검사표(만들기 전): 길이·자막 넘침·AI 표시·금지어(키트 + 이 PC 비공개 목록). 실패면 만들지 않음(끝 코드 5)
const Precheck = require('../www/js/precheck.js');
const { localForbidden } = require('./brand-kit.js');
const Gates = require('./gates.js');
// 2.5.0 ② 첫 2초 움직임 강제: 첫 장면이 사진이면 2초 안에 15% 확대되게 움직임을 올림(영상 장면이면 그대로)
if (!args.includes('--caption-only') && Gates.forceFirstMotion(spec)) { const s1 = spec.scenes.find(s => s && typeof s === 'object'); console.error(`🎥 첫 장면 움직임: ${s1.motion} ${s1.motionAmt}`); }
function specPrecheck(sp, kit, silences, duration) {
  let t = 0;
  const scenes = (sp.scenes || []).filter(s => s && typeof s === 'object').map(s => { const d = +s.duration || 2.6; const r = { text: s.text, sub: s.sub, narration: s.narration, start: t, end: t + d }; t += d; return r; });
  if (sp.outro) t += +(sp.outroDuration || sp.outro_duration) || 2.5;
  const voiced = !!sp.aiVoice || (sp.scenes || []).some(s => s && String(s.narration || '').trim());
  const priv = kit ? localForbidden(kit.brand).words : [];
  const pc = Precheck.check({
    duration: duration || t, aspect: '9:16', platform: 'promo', scenes,
    overlays: (sp.overlays || []).filter(o => o.text).map(o => ({ text: o.text })),
    hasAiVoice: voiced, hasAiScene: false, aiLabels: [sp.aiVoice === false ? '' : (typeof sp.aiVoice === 'string' ? sp.aiVoice : voiced ? 'AI 목소리' : '')],
    missingSource: (sp.scenes || []).map((s, i) => { const lb = Precheck.sceneLabel(s); return lb.label === 'photo-src' && !lb.src ? i + 1 : 0; }).filter(Boolean),
    forbidden: [...((kit && kit.forbidden) || []), ...priv], hideWords: true, silences,
    noGabang: sp.brand === 'ecolever',
    texts: [['제목', (sp.upload || {}).title], ['설명', JSON.stringify(sp.upload || {})], ['주제', sp.topic]].filter(x => x[1]),
  });
  // 12/15 대표님: 한 사진은 게시·대기 편 합쳐 최대 2편 + 쓰지 않기 목록(AI·너무 많이 쓴 사진). tools/photo-usage.js
  const pu = require('./photo-usage.js').checkSpec(sp, dir, path.basename(dir));
  pc.rows.push({ name: '사진 사용 횟수', result: pu.result, note: pu.note });
  // 2.5.0 관문(tools/gates.js): 사실 대조(정본 숫자)·가격 0(부가세 붙어도 실패)·날짜·요일·소재 화질·첫 2초 움직임. 레비아는 문구 단계에서
  const gp = Gates.preRender(sp, dir, { upload: false });
  pc.rows.push(...gp.rows);
  pc.ok = pc.ok && pu.result !== '실패' && gp.ok;
  return pc;
}
// 목소리(내레이션)가 있으면 'AI 목소리' 표시를 저절로 켬(12/7 AI 표시). 끄려면 "aiVoice": false
if (spec.aiVoice === undefined && (spec.scenes || []).some(s => s && String(s.narration || '').trim())) spec.aiVoice = 'AI 목소리';
if (!args.includes('--caption-only')) {
  const pc = specPrecheck(spec, chk.kit);
  console.error('📋 출력 전 검사표\n' + Precheck.table(pc.rows));
  if (!pc.ok) { console.error('❌ 출력 전 검사 실패 — 만들지 않습니다'); process.exit(5); }
}
// 0-1) 휴대폰 영상(HEVC/H.265 '고효율' 등)은 렌더러가 못 여는 경우가 많아 H.264 사본으로 바꿔 씀(원본은 그대로, 사본은 완성 폴더 .media/)
{
  const OK = new Set(['h264', 'vp8', 'vp9', 'av1']);
  const conv = p => {
    const src = path.resolve(dir, p);
    if (!/\.(mp4|mov|m4v|webm|mkv)$/i.test(src) || !fs.existsSync(src)) return p;
    const pr = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', src], { encoding: 'utf8' });
    const codec = (pr.stdout || '').trim();
    if (!codec || OK.has(codec)) return p;
    const md = path.join(outDir, '.media'); fs.mkdirSync(md, { recursive: true });
    const dst = path.join(md, path.basename(src).replace(/\.[^.]+$/, '') + '-h264.mp4');
    if (!fs.existsSync(dst) || fs.statSync(dst).mtimeMs < fs.statSync(src).mtimeMs) {
      console.error(`🔄 ${path.basename(src)}: ${codec} → H.264 사본 만드는 중`);
      const r0 = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', src, '-vf', "scale='min(1920,iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', dst]);
      if (r0.status !== 0) { console.error(`❌ ${path.basename(src)} 바꾸기 실패 — ffmpeg 가 필요합니다`); process.exit(4); }
    }
    return dst;
  };
  (spec.scenes || []).forEach(sc => { for (const k of ['image', 'video', 'photo']) if (typeof sc[k] === 'string' && sc[k]) sc[k] = conv(sc[k]); });
}
const brands = JSON.parse(fs.readFileSync(path.join(STUDIO, 'promo', 'brands.json'), 'utf8'));
const brand = brands[spec.brand] || {};
const slug = path.basename(dir);

// 1) 작업 파일: 한 기획 → 플랫폼별 출력 (promo/platform-specs.md)
//    shorts 9:16  = 유튜브 쇼츠 · 인스타 릴스 · 스레드 · (틱톡)
//    feed   4:5   = 인스타 피드 · 스레드 피드
//    wide   16:9  = 네이버 블로그 · 유튜브 일반
const base = { ...spec };
delete base.brand; delete base.topic; delete base.trend; delete base.event; delete base.__realRatio; delete base.outputs;
const OUT = {
  shorts: { aspect: '9:16', platform: 'shorts' },
  feed: { aspect: '4:5', platform: 'reels' },
  square: { aspect: '1:1', platform: 'reels' },
  wide: { aspect: '16:9', platform: 'youtube' },
  // 2.4.0 세로 3종 한 번에(--only social3 또는 "outputs": "social3"): 쇼츠·릴스·틱톡. 화면 가림(안전 영역)과 길이 기준이 플랫폼마다 다름
  reels: { aspect: '9:16', platform: 'reels' },
  tiktok: { aspect: '9:16', platform: 'tiktok' },
};
const GROUPS = { social3: ['shorts', 'reels', 'tiktok'] };
const expand = a => a.flatMap(k => GROUPS[k] || [k]);
const onlyI = args.indexOf('--only');   // 예: --only wide → 그 비율만 다시 만듦(문구에는 이미 있는 파일도 적음)
const outputs = expand(onlyI >= 0 ? String(args[onlyI + 1] || '').split(',') : Array.isArray(spec.outputs) && spec.outputs.length ? spec.outputs : typeof spec.outputs === 'string' ? [spec.outputs] : ['shorts', 'feed', 'wide']).filter(k => OUT[k]);
const jobFiles = outputs.map(k => {
  const j = { ...base, ...OUT[k], export: { quality: 1080, fps: 30, vq: 'high', maxSizeMB: k === 'wide' ? 20 : 9.5, minQuality: k === 'wide' ? 0 : 1080, name: `${slug}-${k}` } };
  const f = path.join(dir, `${k}.json`); fs.writeFileSync(f, JSON.stringify(j, null, 2)); return f;
});

// 2) 만들기
console.error(`🎬 ${brand.name || spec.brand} · ${spec.topic || ''}`);
let res = [];
if (args.includes('--caption-only')) {   // 영상은 그대로 두고 문구(caption.md)만 다시 만듦 — 이미 만든 <비율>.결과.json 을 씀
  res = outputs.map(k => { const f = path.join(outDir, `${k}.결과.json`); if (!fs.existsSync(f)) { console.error(`❌ ${k}.결과.json 이 없어 문구만 만들 수 없습니다`); process.exit(1); } return { ...JSON.parse(fs.readFileSync(f, 'utf8')), ok: true }; });
} else {
const r = spawnSync(process.execPath, [path.join(STUDIO, 'tools', 'ttuk-make.js'), ...jobFiles, '-o', outDir, '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
try { res = JSON.parse(r.stdout.trim().split('\n').pop()); } catch (e) { console.error('결과를 읽지 못했습니다', r.stdout.slice(-500)); process.exit(1); }
}
if (!Array.isArray(res)) res = [res];
const bad = res.filter(x => !x.ok);
if (bad.length) { console.error('❌ 실패:', bad.map(b => b.error).join(' / ')); process.exit(1); }
// 사진·영상을 못 열어 글자 장면으로 바뀌면 그래픽 영상이 돼 버리므로 멈춤(실사 기준)
{
  const miss = res.flatMap(x => (x.warnings || []).filter(w => /열 수 없음|찾지 못함/.test(String(w))));
  if (miss.length) { console.error('❌ 사진·영상을 열지 못한 장면이 있어 멈춥니다:'); [...new Set(miss)].forEach(w => console.error('   - ' + w)); process.exit(4); }
}
// 음량 맞추기("loudness": -15 등, 총괄 기준 -15±1 LUFS): 영상은 그대로 두고 소리만 loudnorm 2단계로 맞춤
if (isFinite(+spec.loudness) && !args.includes('--caption-only')) {
  const target = Math.max(-24, Math.min(-10, +spec.loudness));
  for (const x of res) {
    const f = path.join(outDir, x.file);
    const m = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-af', `loudnorm=I=${target}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
    const js = (m.stderr || '').match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
    if (!js) { console.error(`⚠️ ${x.file}: 음량 측정 실패 — 그대로 둠`); continue; }
    const v = JSON.parse(js[0]);
    const tmp = f.replace(/\.mp4$/, '.loud.mp4');
    const r2 = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', f, '-c:v', 'copy', '-af', `loudnorm=I=${target}:TP=-1.5:LRA=11:measured_I=${v.input_i}:measured_TP=${v.input_tp}:measured_LRA=${v.input_lra}:measured_thresh=${v.input_thresh}:offset=${v.target_offset}:linear=true`, '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', tmp]);
    if (r2.status === 0) { fs.renameSync(tmp, f); x.size_bytes = fs.statSync(f).size; console.error(`🔊 ${x.file}: ${(+v.input_i).toFixed(1)} → ${target} LUFS`); }
    else console.error(`⚠️ ${x.file}: 음량 맞추기 실패 — 그대로 둠`);
  }
}

// 2-1) 출력 뒤 검사표(무음 구간 포함): 실패면 파일 이름에 '-검사실패'를 붙이고 문구를 만들지 않음(끝 코드 5)
if (!args.includes('--caption-only')) {
  let failed = 0;
  for (const x of res) {
    const f = path.join(outDir, x.file);
    const sd = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-af', 'silencedetect=noise=-40dB:d=0.5', '-vn', '-f', 'null', '-'], { encoding: 'utf8' });
    if (!/Audio:/.test(sd.stderr || '')) { console.error(`⚠️ ${x.file}: 소리 없음 — 무음 검사 건너뜀`); continue; }
    const st = [...sd.stderr.matchAll(/silence_start: ([\d.]+)/g)].map(m => +m[1]), en = [...sd.stderr.matchAll(/silence_end: ([\d.]+)/g)].map(m => +m[1]);
    const silences = st.map((s, i) => ({ start: s, end: en[i] ?? x.duration }));
    const pc = specPrecheck(spec, chk.kit, silences, x.duration);
    // 2.5.0 ② 만든 뒤: 0.5초에 첫 화면(검정 아님)·0.5~2초 실제 화면 변화
    if (x.height > x.width) { const po = Gates.postRender(f); pc.rows.push(...po.rows); pc.ok = pc.ok && po.ok; }
    x.precheck = pc.rows;
    fs.writeFileSync(path.join(outDir, x.file.replace(/\.mp4$/, '.검사표.txt')), Precheck.table(pc.rows) + '\n');
    console.error(`📋 ${x.file}\n` + Precheck.table(pc.rows));
    if (!pc.ok) { const bad = f.replace(/\.mp4$/, '-검사실패.mp4'); fs.renameSync(f, bad); failed++; }
  }
  if (failed) { console.error(`❌ 출력 뒤 검사 실패 ${failed}편 — '-검사실패' 파일로 남기고 올릴 문구는 만들지 않습니다`); process.exit(5); }
}

// 3) 표지 · 장면 확인용 한 장
const ff = a => spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...a]);
for (const x of res) {
  const v = path.join(outDir, x.file), tag = (x.file.match(/-(shorts|feed|square|wide|reels|tiktok)\.mp4$/) || [])[1] || 'shorts';
  ff(['-ss', '1.0', '-i', v, '-frames:v', '1', '-q:v', '2', path.join(outDir, `cover-${tag}.jpg`)]);
  const n = 8, step = Math.max(0.5, x.duration / n);
  ff(['-i', v, '-vf', `fps=1/${step.toFixed(3)},scale=${x.width > x.height ? 320 : 220}:-1,tile=${n}x1`, '-frames:v', '1', '-q:v', '3', path.join(outDir, `sheet-${tag}.jpg`)]);
}

// 4) 올릴 문구 — 2.5.0: 레비아(비공개 브랜드)는 여기서 멈춤. 영상은 내부 확인용으로 남고 올릴 문구(caption.md)는 만들지 않음(끝 코드 7)
{
  const lv = Gates.leviaRule(spec, spec.brand, Gates.textsOf(spec));
  if (lv.result === '실패') { console.error(`❌ ${lv.name} — ${lv.note}`); process.exit(7); }
}
const up = res[0].upload || {};
// 성과 측정 링크: 플랫폼마다 따로 (에코레버 utm_source, 지마당 ?src=video-MMDD-플랫폼, 20자 이하)
const mmdd = (slug.match(/\d{4}-(\d{2})-(\d{2})/) || []).slice(1).join('') || String(spec.track || slug).replace(/[^a-z0-9]/gi, '').slice(0, 6).toLowerCase();   // 날짜 없는 미리 만든 편은 track 값(예: 2w01)
const baseLink = (spec.upload && spec.upload.link) || brand.site || '';
const PL = { youtube: 'yt', instagram: 'ig', threads: 'th', naver: 'nb', tiktok: 'tt' };
const linkFor = pf => {
  if (!baseLink) return baseLink;
  // spec 링크에 utm_source가 이미 있어도 플랫폼별로 바꿔 씀(유입 경로가 한 플랫폼으로 섞이지 않게). utm_campaign·src는 spec 값 유지.
  if (/[?&]utm_/.test(baseLink) && !/[?&]src=/.test(baseLink) && spec.brand !== 'gmadang') {
    try {
      const u = new URL(baseLink);
      u.searchParams.set('utm_source', pf);
      u.searchParams.set('utm_medium', pf === 'youtube' ? 'shorts' : 'social');
      if (!u.searchParams.get('utm_campaign')) u.searchParams.set('utm_campaign', `${mmdd}-${spec.brand}`);
      return u.toString();
    } catch (e) { return baseLink; }
  }
  if (/[?&](utm_|src=)/.test(baseLink)) return baseLink;
  const j = baseLink.includes('?') ? '&' : '?';
  return spec.brand === 'gmadang' ? `${baseLink}${j}src=video-${mmdd}-${PL[pf]}` : `${baseLink}${j}utm_source=${pf}&utm_medium=social&utm_campaign=${mmdd}-${spec.brand}`;
};
const tags = (spec.upload && spec.upload.hashtags ? spec.upload.hashtags : brand.hashtags || []).map(t => '#' + String(t).replace(/^#/, ''));
const adLine = spec.ad ? `[${typeof spec.ad === 'string' ? spec.ad : '광고'}] ` : '';
// 2.4.1 장면 표시: 자료사진·자료사진+출처·AI 생성 장면을 설명 끝에 한 줄씩(같은 표시·출처끼리 장면 번호 묶음)
const labelLines = (() => {
  const g = new Map();
  (spec.scenes || []).forEach((s, i) => { const lb = Precheck.sceneLabel(s); if (!s || typeof s !== 'object' || (s.label == null || s.label === '')) return;
    const k = lb.label === 'ai' ? 'AI 생성' : lb.label === 'photo' ? '자료사진' : lb.label === 'photo-src' ? '자료사진 출처: ' + (lb.src || '(출처 적기)') : '';
    if (k) g.set(k, (g.get(k) || []).concat(i + 1)); });
  return [...g].map(([k, n]) => `${k} (${n.join('·')}번 장면)`);
})();
const srcLine = [spec.upload && spec.upload.source ? `출처: ${spec.upload.source}` : '', ...labelLines].filter(Boolean).join('\n');
// C-35(12/7) AI 표시: 실사를 편집만 했으면 '없음'. AI 실사 장면/사람 → 장면, 사람처럼 들리는 AI 목소리(TTS 내레이션·AI 노래) → 목소리, 실제 하지 않은 말·행동 → 기타
const aiUse = (() => {
  if (spec.ai_use) return String(spec.ai_use);   // 기획에서 직접 적으면 그대로 (예: "목소리 — AI 노래")
  const k = [];
  if ((spec.scenes || []).some(s => s && typeof s === 'object' && (s.ai || s.aiLabel || Precheck.sceneLabel(s).label === 'ai'))) k.push('장면');
  if ((spec.scenes || []).some(s => s && typeof s === 'object' && String(s.narration || '').trim()) || (spec.voice && spec.voice.ai) || spec.song) k.push('목소리');
  return k.length ? k.join('·') : '없음';
})();
// 3막 요약(컨셉 2-1): 장면에 act 가 있으면 막마다 한 줄(그 막 자막을 이어 붙임)
const actLine = (() => {
  const sc = (spec.scenes || []).filter(s => s && typeof s === 'object' && s.act);
  if (!sc.length) return '';
  const nm = { 1: '처음', 2: '바뀜', 3: '끝' };
  return [1, 2, 3].map(a => `  - ${a}막 ${nm[a]}: ${sc.filter(s => +s.act === a).map(s => String(s.text || '').replace(/\n/g, ' ')).filter(Boolean).join(' → ') || '(없음)'}`).join('\n');
})();
const aiLine = `AI 사용: ${aiUse}${aiUse === '없음' ? ' (실사 촬영본·사진을 편집만 함 — AI 생성 표시 안 함, C-35)' : ' → AI 생성 표시 켬(C-35) · 유튜브 \'AI 사용(변경·합성 콘텐츠)\' 예'}`;
const lines = spec.scenes.map(s => (typeof s === 'string' ? s : s.text || '').replace(/\n/g, ' ')).filter(Boolean);
const outro = `${(spec.outro || '').replace(/\n/g, ' ')}${spec.outro_sub ? ' · ' + spec.outro_sub : ''}`;
const fileOf = k => (res.find(x => x.file.endsWith(`-${k}.mp4`)) || {}).file || (fs.existsSync(path.join(outDir, `${slug}-${k}.mp4`)) ? `${slug}-${k}.mp4` : '(없음)');
const pick = k => (fileOf(k) !== '(없음)' ? fileOf(k) : fileOf('shorts'));   // 2.4.0 릴스·틱톡 전용 파일이 있으면 그것
const md = `${chk.kit && chk.kit.status === 'private' ? '⛔ 게시 금지 — ' + (chk.kit.reason || '비공개 저장만') + '\n\n' : ''}# ${brand.name || spec.brand} 홍보물 — ${slug}

- 주제: ${spec.topic || ''}
- 활용한 트렌드: ${spec.trend || ''}
- 파일: ${res.map(x => `${x.file} (${x.width}×${x.height}, ${x.duration}초, ${(x.size_bytes / 1e6).toFixed(1)}MB, 검수 ${x.qa && x.qa.ok ? '통과' : '확인 필요'})`).join(' / ')}
- 규격표: studio/promo/platform-specs.md · 게시 전 RNK 총괄 승인
- ${aiLine}
${actLine ? '- 3막 요약\n' + actLine + '\n' : ''}
## 유튜브 쇼츠 — ${fileOf('shorts')} (표지 cover-shorts.jpg)
제목: ${adLine}${up.title || ''}
설명:
${adLine}${lines.join('\n')}
${outro}
${linkFor('youtube')}${srcLine ? '\n' + srcLine : ''}
${tags.slice(0, 3).join(' ')} #Shorts

## 인스타그램 — 릴스 ${pick('reels')} · 피드 ${fileOf('feed')} (표지 cover-feed.jpg)
${adLine}${lines[0] || ''}
${lines.slice(1).map(l => '· ' + l).join('\n')}

${outro}
🔗 프로필 링크 (${linkFor('instagram')})${srcLine ? '\n' + srcLine : ''}

${tags.slice(0, 5).join(' ')}

## 스레드 — ${fileOf('shorts')} 또는 ${fileOf('feed')}
${adLine}${lines[0] || ''} ${lines.slice(1, 3).join(' ')}
${linkFor('threads')}${srcLine ? '\n' + srcLine : ''}
주제 태그 1개: ${tags[0] || ''}

## 네이버 블로그 — ${fileOf('wide')} (16:9, 글 중간에 넣기)
제목: ${adLine}${up.title || ''}
[본문 첫 줄] ${lines[0] || ''}
[사진·영상] ${fileOf('wide')}
${lines.slice(1).map(l => '- ' + l).join('\n')}
[끝] ${outro}
링크: ${linkFor('naver')}${srcLine ? '\n' + srcLine : ''}
(QR 이미지는 글 맨 아래)
태그: ${tags.map(t => t.slice(1)).join(', ')}

## 틱톡 — @rnk2588 (https://www.tiktok.com/@rnk2588) · ${pick('tiktok')}
${adLine}${lines[0] || ''} ${tags.slice(0, 4).join(' ')}
${spec.brand === 'ecolever' ? '1칼라·2칼라 고르고 문의하면 그날 견적 · 프로필 링크\n' : ''}`;
fs.writeFileSync(path.join(dir, 'caption.md'), md);
fs.writeFileSync(path.join(outDir, 'caption.md'), md);
// 12/16 총괄(정본 E-11): 게시 전 관문 — 완성 캡션(제목·설명·캡션 전부)에 '가방' 0건이어야 함
if (spec.brand === 'ecolever') {
  const bad = md.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => Precheck.hasGabang(l));   // 예외 낱말: Precheck.GABANG_OK
  if (bad.length) { console.error(`❌ 가방 0건(E-11) 실패 — caption.md ${bad.map(([n]) => n + '줄').join('·')}`); process.exitCode = 5; }
  else console.error('○ 가방 0건(E-11) — caption.md 통과');
}
console.log(JSON.stringify({ ok: true, outDir, files: res.map(x => x.file), qa: res.map(x => x.qa && x.qa.ok), durations: res.map(x => x.duration) }));
