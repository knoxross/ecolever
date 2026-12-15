/* 영상뚝딱 — 자동화 연결 (작업 파일 → 영상)
 *
 * 다른 프로그램(예: AI 자동화 수익 창출 플랫폼, 뉴스 사이트)이 "작업 파일(JSON)"을 주면
 * 사람이 화면을 만지지 않아도 영상을 만들어 저장합니다.
 *
 *  1) PC 앱: '🤖 자동화 연결' — 요청 폴더에 *.json 을 넣으면 → 완성 폴더에 .mp4 + 결과 .json
 *  2) 명령줄: node tools/ttuk-make.js 작업.json  (서버·클라우드에서도, 화면 없이)
 *
 * 작업 파일 형식 (모든 칸은 생략 가능, 최소한 title 이나 scenes 하나는 필요):
 * {
 *   "title": "강서구 키즈카페 전국 우수 인증",      // 첫 화면 제목 (훅)
 *   "subtitle": "시정일보 · 11월 14일",            // 제목 아래 작은 글씨
 *   "aspect": "9:16",                              // 9:16 · 16:9 · 1:1 · 4:5
 *   "mood": "clean",                               // clean · energetic · calm · luxury · cute
 *   "scenes": [                                    // 장면 (순서대로)
 *     { "text": "자막 문장", "image": "사진.jpg", "duration": 3.5, "narration": "읽어 줄 문장" }
 *   ],
 *   "outro": "자세한 내용은 시정일보에서",           // 마지막 화면 (없으면 행동 유도 문구)
 *   "music": { "style": "corp", "meter": "4/4", "bpm": 110, "seed": 7 },   // false = 음악 없음
 *   "export": { "quality": 1080, "fps": 30, "vq": "rec", "maxSizeMB": 0, "name": "파일이름" },
 *   "platform": "shorts",                          // shorts · reels · tiktok · youtube (업로드 문구용)
 *   "upload": { "title": "", "description": "", "hashtags": ["강서구", "키즈카페"], "link": "https://…", "source": "시정일보" }
 * }
 * image 는 작업 파일과 같은 폴더의 파일 이름, 절대 경로, 또는 (명령줄 도구에서) https 주소.
 */
'use strict';

const JOB_ASPECTS = ['9:16', '16:9', '1:1', '4:5', '4:3', '21:9'];
const JOB_MOODS = ['clean', 'energetic', 'calm', 'luxury', 'cute'];

/** 작업 파일 검사 · 기본값 채우기. 잘못된 곳은 고칠 수 있으면 고치고, 안 되면 오류 */
function normalizeJob(raw) {
  if (typeof raw === 'string') { try { raw = JSON.parse(raw.replace(/^﻿/, '')); } catch (e) { const at = (String(e.message).match(/position (\d+)/) || [])[1]; throw new Error('작업 파일이 올바른 JSON 형식이 아닙니다' + (at ? ` (${+at + 1}번째 글자 근처)` : '') + '. 따옴표·쉼표·괄호를 확인해 주세요.'); } }
  if (!raw || typeof raw !== 'object') throw new Error('작업 파일 내용이 비어 있습니다.');
  const str = (v, n = 300) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, n);
  const job = {
    title: str(raw.title, 80), subtitle: str(raw.subtitle, 80),
    aspect: JOB_ASPECTS.includes(raw.aspect) ? raw.aspect : '9:16',
    mood: JOB_MOODS.includes(raw.mood) ? raw.mood : 'clean',
    outro: str(raw.outro, 80), outroSub: str(raw.outro_sub || raw.outroSub, 80),
    outroDuration: Math.min(8, Math.max(0, +(raw.outro_duration || raw.outroDuration) || 0)),
    outroTransition: (raw.outro_transition || raw.outroTransition) === 'none' ? 'none' : '',
    platform: ['shorts', 'reels', 'tiktok', 'youtube'].includes(raw.platform) ? raw.platform : (raw.aspect === '16:9' ? 'youtube' : 'shorts'),
    scenes: [], music: null, export: {},
    upload: {},
  };
  const up = raw.upload && typeof raw.upload === 'object' ? raw.upload : {};
  job.upload = { title: str(up.title, 100), description: str(up.description, 4000), link: str(up.link, 500), source: str(up.source, 100),
    hashtags: Array.isArray(up.hashtags) ? up.hashtags.map(h => '#' + String(h).replace(/^#/, '').replace(/\s/g, '')).join(' ') : str(up.hashtags, 500) };
  const scenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  for (const s of scenes.slice(0, 60)) {
    if (typeof s === 'string') { if (s.trim()) job.scenes.push({ text: str(s), image: '', duration: 0, narration: '' }); continue; }
    if (!s || typeof s !== 'object') continue;
    const sc = { text: str(s.text || s.caption, 200), image: str(s.image || s.photo || s.video, 2000), duration: clamp(+s.duration || 0, 0, 60), narration: str(s.narration, 400) };
    // 장면별 꾸미기 (홍보물용): 효과 · 필터 · 전환 · 움직임 · 이모지 · 스티커 · 배경색 · 글자색 · 강조색
    // 영상 맞춤 작곡: 장면별 음악 에너지(0 고요 ~ 3 절정) · 강조(hit) · 직전 정적(musicStop)
    if (s.energy != null && isFinite(+s.energy)) sc.energy = clamp(Math.round(+s.energy), 0, 3);
    if (s.hit) sc.hit = true;
    if (s.musicStop) sc.stop = true;
    const look = {};
    if (EFFECTS.some(f => f.v === s.fx)) { look.fx = s.fx; look.fxAmt = clamp(+s.fxAmt || 0.6, 0, 1); }
    if (FILTERS.some(f => f.v === s.filter)) look.filter = s.filter === 'none' ? '' : s.filter;
    if (TRANSITIONS.some(t => t.v === s.transition)) look.transition = s.transition;
    if (MOTIONS.some(m => m.v === s.motion)) look.motion = s.motion;
    if (s.motionAmt != null && isFinite(+s.motionAmt)) look.motionAmt = clamp(+s.motionAmt, 0.01, 0.3);   // 켄 번스 확대 정도
    if (s.transDur != null && isFinite(+s.transDur)) look.transDur = clamp(+s.transDur, 0.1, 1.5);
    if (s.formulaSoft) look.formulaSoft = true;
    if (typeof s.emoji === 'string') look.emoji = s.emoji.slice(0, 8);
    if (typeof s.sticker === 'string' && s.sticker) look.sticker = s.sticker.slice(0, 8);
    if (Array.isArray(s.bg) && /^#[0-9a-f]{6}$/i.test(s.bg[0] || '')) { look.bgColor = s.bg[0]; look.bgColor2 = /^#[0-9a-f]{6}$/i.test(s.bg[1] || '') ? s.bg[1] : ''; }
    if (BG_STYLES.some(b => b.v === s.bgStyle)) look.bgStyle = s.bgStyle;
    if (/^#[0-9a-f]{6}$/i.test(s.color || '')) look.textColor = s.color;
    if (typeof s.sub === 'string') look.sub = s.sub.slice(0, 120);
    if (s.aiLabel) look.aiLabel = true;
    // 2.4.1 장면 표시(없음/AI 생성/자료사진/자료사진+출처). 예전 aiLabel 은 위 'AI 제작' 글자로 그대로 둠(겹치지 않게 label 은 비움)
    if (s.label != null && s.label !== '') { const lb = Precheck.sceneLabel(s); if (lb.label && !s.aiLabel) { look.label = lb.label; look.labelSrc = lb.src; } }
    // 2.4.0 낱말 자막: 목소리가 이 장면에서 읽는 구간(장면 시작 기준 초) — 'words' 자막이 목소리를 따라 한 낱말씩 나옴
    if (s.wordSync && isFinite(+s.wordSync.from) && +s.wordSync.to > +s.wordSync.from) { look.wordFrom = clamp(+s.wordSync.from, 0, 60); look.wordTo = clamp(+s.wordSync.to, 0.1, 60); look.textAnim = 'words'; }
    if (s.countUp) look.countUp = true;
    if (+s.start > 0) look.trimStart = clamp(+s.start, 0, 3600);   // 영상 장면: 원본 몇 초부터 쓸지
    if (typeof s.voice === 'string' && s.voice.trim()) sc.voiceFile = str(s.voice, 2000);   // 대표님 녹음 등 목소리 파일 (장면 시작에 맞춤)
    if (/^#[0-9a-f]{6}$/i.test(s.listColor || '')) look.listColor = s.listColor;
    if (Array.isArray(s.list)) { const li = s.list.map(x => String(x || '').trim().slice(0, 40)).filter(Boolean).slice(0, 6); if (li.length) look.list = li; }
    if (s.focus && typeof s.focus === 'object' && +s.focus.s > 1) look.focus = { s: clamp(+s.focus.s, 1, 4), x: clamp(+s.focus.x || 0, -1, 1), y: clamp(+s.focus.y || 0, -1, 1) };   // AI 실사 장면: 화면에 'AI 제작' 표시
    if (['cover', 'contain', 'blur', 'phone', 'card'].includes(s.fit)) look.fit = s.fit;
    if (['top', 'center', 'bottom'].includes(s.textPos)) look.textPos = s.textPos;
    if (TEXT_ANIMS.some(a => a.v === s.textAnim)) look.textAnim = s.textAnim;
    if (+s.fontSize > 10) look.fontSize = clamp(+s.fontSize, 20, 200);
    if (FONTS.some(f => f.v === s.font)) look.font = s.font;
    else if (s.font === 'serif') look.font = "'Gowun Batang'";
    if (typeof s.textBg === 'boolean') look.textBg = s.textBg;
    // 자막 가독성: 상자 불투명도(0.3~1, 기본 0.55) · 자막이 나오는 동안 뒤 화면 어둡게(0~0.7)
    const tb = Object.assign({}, raw.textBox || {}, s.textBox || {});
    if (tb.style === 'gradient') look.textBgStyle = 'gradient';   // 사진 아래 그라데이션 자막 배경
    if (Array.isArray(s.formula)) { const f = s.formula.map(x => String(x || '').trim().slice(0, 14)).filter(Boolean).slice(0, 7); if (f.length) look.formula = f; }   // 공식 애니메이션
    if (/^#[0-9a-f]{6}$/i.test(s.formulaColor || '')) look.formulaColor = s.formulaColor;
    if (s.formulaPanel) look.formulaPanel = true;
    if (typeof s.credit === 'string' && s.credit.trim()) look.credit = s.credit.trim().slice(0, 60);   // '자료사진' 표기
    if (+s.creditSize > 0) look.creditSize = clamp(+s.creditSize, 0.02, 0.06);
    if (+tb.opacity > 0) look.textBgAlpha = clamp(+tb.opacity, 0.3, 1);
    if (+tb.dim > 0) look.textDim = clamp(+tb.dim, 0, 0.7);
    sc.look = look;
    if (sc.text || sc.image) job.scenes.push(sc);
  }
  if (!job.title && !job.scenes.length) throw new Error('작업 파일에 제목(title)이나 장면(scenes)이 하나도 없습니다.');
  if (raw.music === false) job.music = false;
  else {
    const m = raw.music && typeof raw.music === 'object' ? raw.music : {};
    const style = MUSIC_STYLES.some(s => s.v === m.style) ? m.style : (MOOD_TO_MUSIC[job.mood] || 'corp');
    const st = MUSIC_STYLES.find(s => s.v === style);
    job.music = {
      style, meter: METERS.some(x => x.v === m.meter) ? m.meter : (style === 'cute' ? '2/4' : '4/4'),
      bpm: clamp(+m.bpm || st.bpm, 40, 200), key: clamp(Math.round(+m.key || 0), 0, 11),
      seed: Math.max(1, Math.round(+m.seed || 0)) || 1 + Math.floor(Math.random() * 99998),
      volume: m.volume != null ? clamp(+m.volume, 0, 1) : null, file: str(m.file, 2000),
    };
  }
  const ex = raw.export && typeof raw.export === 'object' ? raw.export : {};
  // 제목·마무리 화면 색 (브랜드 색)
  const cd = raw.card && typeof raw.card === 'object' ? raw.card : null;
  job.card = null;
  if (cd && Array.isArray(cd.bg) && /^#[0-9a-f]{6}$/i.test(cd.bg[0] || '')) job.card = { bgColor: cd.bg[0], bgColor2: /^#[0-9a-f]{6}$/i.test(cd.bg[1] || '') ? cd.bg[1] : cd.bg[0], bgStyle: BG_STYLES.some(b => b.v === cd.bgStyle) ? cd.bgStyle : 'aurora', textColor: /^#[0-9a-f]{6}$/i.test(cd.color || '') ? cd.color : '#ffffff' };
  // 광고 표시(표시광고법·신문법): 영상 내내 왼쪽 위에 '광고' 배지
  job.ad = raw.ad ? (typeof raw.ad === 'string' ? str(raw.ad, 12) : '광고') : '';
  // 2.4.0: AI 목소리를 쓰면 화면 표시(voiced-promo 가 자동으로 aiVoice:true) · 첫 1초 질문 자막 틀(hook: "…?")
  job.aiVoice = raw.aiVoice ? (typeof raw.aiVoice === 'string' ? str(raw.aiVoice, 16) : 'AI 목소리') : '';
  job.hook = str(raw.hook, 40);
  if (job.hook && !/[?？]$/.test(job.hook)) throw new Error(`첫 1초 질문(hook)은 물음표로 끝나야 합니다: "${job.hook}"`);
  // 끝 화면 아래 작은 글씨 한 줄 (회사 표기: 다른 브랜드 로고 대신 글자로만)
  job.footer = str(raw.footer, 60);
  // '자연스러움' 기준(11/24): 실사 위주 · 전환은 바로/페이드만 · 효과음·움직이는 그래픽 없음 · 컷 2~4초 · 음악은 어쿠스틱 결로 낮게, 끝은 페이드아웃
  job.natural = raw.look === 'natural';
  if (job.natural) {
    raw.emoji = false;
    for (const sc of job.scenes) {
      const L = sc.look || (sc.look = {});
      if (L.transition && !['none', 'fade'].includes(L.transition)) L.transition = 'fade';
      if (L.fx && L.fx !== 'grain') delete L.fx;
      if (L.fx === 'grain') L.fxAmt = Math.min(L.fxAmt || 0.2, 0.25);
      if (L.bgStyle && !['solid', 'gradient'].includes(L.bgStyle)) L.bgStyle = 'solid';
      if (L.textAnim && !['none', 'fade', 'words', 'soft'].includes(L.textAnim) && !raw.creative) L.textAnim = 'fade';   // 창작편은 글자 움직임(톡·올라오기·타자) 허용   // 'words'(말하듯 한 단어씩)는 자막만 바뀌므로 허용
      delete L.sticker; delete L.emoji;
      if (sc.image && !L.filter) L.filter = 'cine';
      if (sc.duration) sc.duration = clamp(sc.duration, 2, raw.story ? 4.1 : 4);   // 3막 이야기는 음악 6박(88BPM 4.09초)까지
    }
    if (job.music && !job.music.file && !raw.music?.style) job.music.style = 'acoustic';
    if (job.music && job.music.volume == null) job.music.volume = 0.55;
  }
  job.noEmoji = raw.emoji === false;   // 실사·영화 느낌: 글자 화면에 자동 이모지를 넣지 않음
  // 로고(워터마크) · 끝 화면 그림(QR 등) · 자유 겹치기
  const lg = typeof raw.logo === 'string' ? { image: raw.logo } : (raw.logo && typeof raw.logo === 'object' ? raw.logo : null);
  job.logo = lg && lg.image ? { image: str(lg.image, 2000), pos: ['tl', 'tr', 'bl', 'br'].includes(lg.pos) ? lg.pos : 'tr', size: clamp(+lg.size || 0.16, 0.05, 0.4) } : null;
  const ec = raw.endcard && typeof raw.endcard === 'object' ? raw.endcard : null;
  job.endcard = ec && (ec.image || ec.text) ? { image: str(ec.image, 2000), text: str(ec.text, 60), size: clamp(+ec.size || 0.32, 0.1, 0.7) } : null;
  job.overlays = (Array.isArray(raw.overlays) ? raw.overlays : []).slice(0, 30).filter(o => o && typeof o === 'object' && ['text', 'sticker', 'image'].includes(o.type)).map(o => ({
    type: o.type, text: str(o.text, 120), image: str(o.image, 2000), start: Math.max(0, +o.start || 0), end: +o.end || 0,
    x: clamp(+o.x || 0.5, 0, 1), y: clamp(+o.y || 0.3, 0, 1), w: clamp(+o.w || 0.3, 0.03, 1),
    tpl: TEXT_TPLS.some(t => t.v === o.tpl) ? o.tpl : 'basic', color: /^#[0-9a-f]{6}$/i.test(o.color || '') ? o.color : '#ffffff',
    anim: OV_ANIMS.some(a => a.v === o.anim) ? o.anim : 'pop',
  }));
  job.export = {
    quality: [480, 720, 1080, 1440, 2160].includes(+ex.quality) ? +ex.quality : 1080,
    fps: [24, 25, 30, 50, 60].includes(+ex.fps) ? +ex.fps : 30,
    vq: ['low', 'rec', 'high'].includes(ex.vq) ? ex.vq : 'rec',
    maxSizeMB: Math.max(0, +ex.maxSizeMB || 0),
    minQuality: [0, 480, 720, 1080].includes(+ex.minQuality) ? +ex.minQuality : 0,   // 용량 제한이 있어도 이 해상도 아래로는 낮추지 않음(쇼츠 1080 관문)
    name: str(ex.name, 80).replace(/[\\/:*?"<>|]+/g, '_').replace(/\.mp4$/i, ''),
  };
  return job;
}

/**
 * 작업으로 프로젝트 짜기 (지금 화면의 프로젝트를 바꿈 — 보존하려면 withIsolatedProject 안에서 부르기)
 * getFile(ref) → File | null : 장면의 image·음악 file 을 실제 파일로 바꿔 주는 함수
 */
async function buildFromJob(job, getFile, onStatus) {
  const preWarn = job && typeof job === 'object' && Array.isArray(job.__aiWarn) ? job.__aiWarn : [];
  job = normalizeJob(job);
  onStatus?.('재료 불러오는 중…');
  // 1) 사진·영상 불러오기
  const mediaIdx = [];
  const warn = [];
  for (let i = 0; i < job.scenes.length; i++) {
    const sc = job.scenes[i];
    mediaIdx[i] = -1;
    if (!sc.image) continue;
    let f = null;
    try { f = await getFile(sc.image); } catch (e) { f = null; }
    if (!f) { warn.push(`${i + 1}번 장면 사진을 찾지 못함(${sc.image}) → 글자 장면으로`); continue; }
    const { added } = await loadFiles([f]);
    if (added[0]) mediaIdx[i] = state.media.indexOf(added[0]);
    else warn.push(`${i + 1}번 장면 파일을 열 수 없음(${sc.image}) → 글자 장면으로`);
  }
  // 2) 음악: 파일을 줬으면 그 파일, 아니면 직접 작곡
  S.bgmId = '';
  if (job.music && job.music.file) {
    const f = await getFile(job.music.file).catch(() => null);
    if (f) { const { added } = await loadFiles([f]); if (added[0] && added[0].type === 'audio') S.bgmId = added[0].id; }
    if (!S.bgmId) warn.push(`음악 파일을 찾지 못함(${job.music.file}) → 직접 작곡`);
  }
  // 3) 장면 짜기 (자동 편집 규칙 그대로: 첫 1초 제목, 전환, 박자 맞춤, 자막 안전 영역…)
  S.algo = true;
  const plan = {
    aspect: job.aspect, mood: job.mood, platform: job.platform,
    title: job.title ? { text: job.title, sub: job.subtitle } : null,
    // 12/15: outroDuration(초) — 끝 화면을 소리 로고(약 2.9초) 길이만큼 두려고. 없으면 전과 같음(2.4초 이상 기본값)
    outro: job.outro ? { text: job.outro, sub: job.outroSub, ...(+job.outroDuration > 0 ? { duration: +job.outroDuration } : {}), ...(job.outroTransition === 'none' ? { transition: 'none' } : {}) } : null,
    clips: job.scenes.map((sc, i) => ({ media: mediaIdx[i], caption: sc.text, narration: sc.narration, duration: sc.duration || undefined, motion: i % 2 ? 'zoomOut' : 'zoomIn' })),
    music: job.music !== false,
    card_style: job.card || undefined,
  };
  if (!plan.clips.length && plan.title) plan.clips.push({ media: -1, caption: plan.title.text, duration: 3 });
  // 4) 작곡을 먼저 해 두면 장면 바뀜이 음악 박자에 맞춰짐 (자동 편집의 박자 맞춤)
  let composed = false;
  if (job.music && !S.bgmId) {
    onStatus?.('🎼 배경음악 작곡 중…');
    const est = job.scenes.reduce((a, sc) => a + (sc.duration || 2.6), 0) + (plan.title ? 1.4 : 0) + (plan.outro ? 2.8 : 0) + 3;
    await addComposedMusic({ ...job.music, seconds: Math.max(8, est), drums: true, bass: true, chords: true, melody: true });
    composed = true;
  }
  let summary = applyPlan(plan);
  // 3-1) 장면별 꾸미기 적용 (제목·마무리 화면을 뺀 장면을 순서대로 맞춤)
  {
    let list = state.clips.slice();
    if (plan.outro && list.length > 1) list.pop();
    if (plan.title && list[0] && list[0].kind === 'text' && list[0].text === plan.title.text && list.length > job.scenes.filter(sc => sc.text || sc.image).length) list.shift();
    const scenes = job.scenes.filter((sc, i) => sc.text || mediaIdx[i] >= 0);
    scenes.forEach((sc, k) => {
      const c = list[k]; if (!c || !sc.look) return;
      const { sticker, aiLabel, ...rest } = sc.look;
      if (aiLabel) c._aiLabel = true;
      if (c.kind !== 'text') { delete rest.emoji; if (!['phone', 'card'].includes(rest.fit || c.fit)) { delete rest.bgColor; delete rest.bgColor2; delete rest.bgStyle; } }
      else delete rest.fit;
      if (k === 0 && !plan.title) delete rest.transition;
      Object.assign(c, rest);
      // 카드·휴대폰 화면 위 설명은 크게 (훅이 잘 보이게)
      if (c.kind !== 'text' && ['phone', 'card'].includes(c.fit) && !rest.fontSize) c.fontSize = Math.round(c.fontSize * 1.3);
      if (sticker) c._jobSticker = sticker;
    });
    // 장면 → 음악 흐름 (적지 않은 장면은 자동: 훅은 강하게, 가운데는 숨 고르기, 끝으로 갈수록 고조)
    const n = scenes.length;
    scenes.forEach((sc, k) => {
      const c = list[k]; if (!c) return;
      const p = n > 1 ? k / (n - 1) : 1;
      const auto = k === 0 ? 2 : k === n - 1 ? 3 : p < 0.4 ? 1 : p < 0.75 ? 2 : 3;
      c._music = { energy: sc.energy ?? auto, hit: sc.hit ?? (k === 0 || k === n - 1), stop: !!sc.stop };
    });
    if (plan.title && state.clips[0] && !state.clips[0]._music) state.clips[0]._music = { energy: 2, hit: true };
    if (plan.outro) { const oc = state.clips[state.clips.length - 1]; if (oc && !oc._music) oc._music = { energy: 3, hit: false }; }
  }
  if (job.noEmoji) state.clips.forEach(c => { if (c.kind === 'text') c.emoji = ''; });
  // 3-2) 로고 · 끝 화면 · 겹치기 · 스티커 (시간은 장면이 정해진 뒤에)
  const lay = layout();
  if (job.logo) {
    const f = await getFile(job.logo.image).catch(() => null);
    const m = f ? (await loadFiles([f])).added[0] : null;
    if (m && m.type === 'image') { m.role = 'logo'; Object.assign(S, { logoId: m.id, logoPos: job.logo.pos, logoSize: job.logo.size }); }
    else warn.push(`로고 파일을 찾지 못함(${job.logo.image})`);
  }
  // 장면 목소리 파일(녹음): 장면 시작에 맞춰 넣고, 배경음악은 그동안 자동으로 낮춤(더킹)
  {
    const scenesV = job.scenes.filter((sc, i) => sc.text || mediaIdx[i] >= 0);
    for (let k = 0; k < scenesV.length; k++) {
      const sc = scenesV[k], L = lay[k + (plan.title ? 1 : 0)];
      if (!sc.voiceFile || !L) continue;
      const f = await getFile(sc.voiceFile).catch(() => null);
      const m = f ? (await loadFiles([f])).added[0] : null;
      if (m && m.type === 'audio' && m.buffer) { m.role = 'voice'; L.clip.voiceId = m.id; L.clip.voiceDelay = 0.15; }
      else warn.push(`목소리 파일을 찾지 못함(${sc.voiceFile})`);
    }
  }
  if (job.ad && lay.length) { const T = lay[lay.length - 1].end; addOverlay({ type: 'text', text: job.ad, start: 0, end: T, w: 0.13, x: 0.1, y: 0.045, tpl: 'badge', color: '#1d1d1d', hl: '#F2C14E', font: "'Noto Sans KR'", anim: 'none' }); }
  state.aiVoice = !!job.aiVoice;
  // 'AI 목소리' 배지: 로고와 반대쪽 위(로고가 오른쪽이면 왼쪽), 광고 배지가 왼쪽에 있으면 그 아래
  const aiLeft = !job.logo || /r$/.test(job.logo.pos || 'tr');
  if (job.aiVoice && lay.length) { const T = lay[lay.length - 1].end; addOverlay({ type: 'text', text: job.aiVoice, start: 0, end: T, w: 0.13, x: aiLeft ? 0.14 : 0.86, y: aiLeft && job.ad ? 0.095 : 0.045, tpl: 'badge', color: '#1d1d1d', hl: '#ffffff', font: "'Noto Sans KR'", anim: 'none' }); }
  // 첫 1초 질문 틀: 첫 장면 자막과 같은 문장이면 겹쳐 두 번 보이지 않게 첫 장면 자막을 크게·바로 띄우고,
  // 다른 문장이면 위쪽에 두 줄로 나눠 띄움(한 줄이 길면 화면 밖으로 넘침)
  if (job.hook && lay.length) {
    const first = lay[0].clip, bare = s => String(s || '').replace(/\s/g, '');
    if (bare(first.text) === bare(job.hook)) { first.textAnim = 'none'; first.fontSize = Math.max(first.fontSize || 64, 84); }
    else {
      const h = job.hook, mid = h.length / 2, sp = [...h.matchAll(/\s/g)].map(m => m.index).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
      const text = h.length > 11 && sp != null ? h.slice(0, sp) + '\n' + h.slice(sp + 1) : h;
      // 글자 크기 = w × 짧은 변 × 0.35 → 가장 긴 줄이 화면 폭 88% 안에 들게 w 를 정함
      const longest = Math.max(...text.split('\n').map(l => l.length)), wide = job.aspect === '16:9' ? 16 / 9 : 1;
      const w = Math.min(0.62, (0.88 * wide) / (Math.max(1, longest) * 0.35));
      addOverlay({ type: 'text', text, start: 0, end: Math.min(1.2, lay[0].end), w: Math.round(w * 100) / 100, x: 0.5, y: 0.3, tpl: 'youtube', anim: 'none' });
    }
  }
  for (const L of lay) if (L.clip._aiLabel) { addOverlay({ type: 'text', text: 'AI 제작', start: L.start, end: L.end, w: 0.1, x: 0.12, y: 0.965, tpl: 'basic', color: '#ffffff', anim: 'none' }); delete L.clip._aiLabel; }
  for (const L of lay) if (L.clip._jobSticker) { addOverlay({ type: 'sticker', text: L.clip._jobSticker, start: L.start + 0.15, end: L.end - 0.05, w: 0.18, x: 0.84, y: L.clip.kind === 'text' ? 0.2 : 0.42, anim: 'pop' }); delete L.clip._jobSticker; }
  if (job.endcard && lay.length) {
    const last = lay[lay.length - 1];
    // 정사각·4:5·가로 화면은 세로 공간이 좁음 → 끝 문구를 위로, 끝 화면 그림을 아래로 (겹치지 않게)
    const [aw, ah] = String(S.aspect || '9:16').split(':').map(Number), tallish = ah / aw > 1.4;
    if (!tallish && last.clip.kind === 'text' && job.endcard.image) last.clip.textPos = 'top';
    const ecY = tallish ? 0.72 : 0.7, ecSize = tallish ? job.endcard.size : Math.min(job.endcard.size, aw > ah ? 0.32 : 0.46);
    if (job.endcard.image) {
      const f = await getFile(job.endcard.image).catch(() => null);
      const m = f ? (await loadFiles([f])).added[0] : null;
      if (m && m.type === 'image') addOverlay({ type: 'image', mediaId: m.id, start: last.start + 0.2, end: last.end, w: ecSize, x: 0.5, y: ecY, anim: 'pop' });
      else warn.push(`끝 화면 그림을 찾지 못함(${job.endcard.image})`);
    }
    if (job.endcard.text) addOverlay({ type: 'text', text: job.endcard.text, start: last.start + 0.3, end: last.end, w: 0.22, x: 0.5, y: job.endcard.image ? 0.9 : 0.75, tpl: 'basic', color: '#ffffff', anim: 'fade' });
  }
  if (job.footer && lay.length) { const last = lay[lay.length - 1]; addOverlay({ type: 'text', text: job.footer, start: last.start + 0.3, end: last.end, w: 0.075, x: 0.5, y: 0.975, tpl: 'basic', color: '#d8d8d8', font: "'Noto Sans KR'", anim: 'fade' }); }
  const total = totalDuration();
  for (const o of job.overlays) {
    const ov = { type: o.type, text: o.text, start: Math.min(o.start, Math.max(0, total - 0.3)), end: o.end > o.start ? Math.min(o.end, total) : Math.min(total, o.start + 3), x: o.x, y: o.y, w: o.w, tpl: o.tpl, color: o.color, anim: o.anim };
    if (o.type === 'image') {
      const f = await getFile(o.image).catch(() => null);
      const m = f ? (await loadFiles([f])).added[0] : null;
      if (!m) { warn.push(`겹치기 그림을 찾지 못함(${o.image})`); continue; }
      ov.mediaId = m.id;
    }
    addOverlay(ov);
  }
  selOverlayId = null;
  if (composed) {
    // 장면이 정해졌으니 '영상 맞춤 작곡': 장면 시작 시각마다 음악 에너지·강조·정적을 맞춰 다시 작곡 (같은 곡 번호·빠르기 → 박자 위치 그대로)
    const cues = layout().map((L, i) => ({ t: i === 0 ? 0 : L.start, ...(L.clip._music || { energy: 2 }) }));
    state.clips.forEach(c => { delete c._music; });
    const old = mediaById(S.bgmId); S.bgmId = '';
    onStatus?.('🎼 장면 흐름에 맞춰 편곡 중…');
    await addComposedMusic({ ...job.music, seconds: totalDuration() + 1, drums: true, bass: true, chords: true, melody: true, cues });
    if (old) { state.media = state.media.filter(m => m !== old); URL.revokeObjectURL(old.url); }
    summary += ` · 🎼 ${job.music.meter}박자 ${job.music.bpm}BPM 영상 맞춤 작곡(${cues.map(c => c.energy).join('→')})`;
  }
  if (job.music && job.music.volume != null) S.bgmVolume = job.music.volume;
  if (job.music === false) S.bgmId = '';
  // 5) 내레이션 (Google 키가 있을 때만)
  if (genReady() && FEATURES.voice !== false && state.clips.some(c => (c.narration || '').trim())) {
    onStatus?.('🎙 내레이션 목소리 만드는 중…');
    try { await generateVoices(state.clips, { onStatus }); } catch (e) { warn.push('내레이션 실패: ' + e.message); }
  }
  // 6) 내보내기 설정
  Object.assign(S, { quality: job.export.quality, fps: job.export.fps, vq: job.export.vq, maxSizeMB: job.export.maxSizeMB, minQuality: job.export.minQuality || 0 });
  warn.push(...preWarn);
  return { job, summary, warnings: warn };
}

/** 작업 하나 → 완성 영상 + 업로드 문구. 반환 { blob, name, result, qa, copy, warnings, summary } */
async function makeVideoFromJob(job, getFile, { onStatus, onProgress, signal } = {}) {
  const built = await buildFromJob(job, getFile, onStatus);
  const j = built.job;
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const name = j.export.name || `영상뚝딱-자동-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  // 2.4.0 출력 전 자동 검사표 — 실패면 만들지 않음
  if (typeof preExportCheck === 'function') { const pc = preExportCheck(); built.precheck = pc.rows; if (!pc.ok) throw new Error('출력 전 검사 실패: ' + pc.rows.filter(r => r.result === '실패').map(r => r.name + ' — ' + r.note).join(' / ')); }
  const prod = await produceVideo({ signal: signal || { cancelled: false }, onProgress: onProgress || (() => {}), name });
  // 업로드 문구: 작업 파일이 준 값 우선, 없으면 장면 문장으로 만들기
  let copy = null;
  try {
    const basic = basicCopy(j.platform);
    const lines = [j.title, j.subtitle, ...j.scenes.map(s => s.text)].filter(Boolean);
    copy = {
      title: (j.upload.title || j.title || basic.title).slice(0, 90),
      description: j.upload.description || [lines.join(' · '), j.outro, j.upload.link, j.upload.source ? `출처: ${j.upload.source}` : ''].filter(Boolean).join('\n'),
      hashtags: j.upload.hashtags || basic.hashtags,
    };
  } catch (e) { copy = null; }
  return { ...prod, copy, warnings: built.warnings, summary: built.summary, job: j };
}
/** 결과 파일(JSON) 내용 */
function jobResultJson(out, extra = {}) {
  return JSON.stringify(Object.assign({
    ok: true, app: '영상뚝딱', version: BRAND.version, made_at: new Date().toISOString(),
    file: out.name, size_bytes: out.blob.size, width: out.result.width, height: out.result.height, duration: +totalDuration().toFixed(2),
    codecs: out.result.codecs, qa: out.qa ? { ok: out.qa.ok, checked: out.qa.checked, issues: out.qa.issues } : null,
    summary: out.summary, warnings: out.warnings, upload: out.copy,
  }, extra), null, 2);
}

/* ================================================================ PC 앱: 자동화 연결 폴더 */
const AutoLink = (() => {
  let cfg = { on: false, inbox: '', outbox: '', done: [] };
  let timer = 0, running = false, log = [];
  const load = () => { try { cfg = Object.assign(cfg, JSON.parse(Platform.getPref('autolink') || '{}')); } catch (e) { /* 기본값 */ } };
  const save = () => { Platform.setPref('autolink', JSON.stringify({ ...cfg, done: cfg.done.slice(-500) })); render(); };
  const sep = p => (p.includes('\\') ? '\\' : '/');
  const join = (dir, name) => (/^([a-zA-Z]:[\\/]|\/)/.test(name) ? name : dir.replace(/[\\/]+$/, '') + sep(dir) + name.replace(/^[\\/]+/, ''));

  async function fileFor(dir, ref) {
    if (/^data:/.test(ref)) { const r = await fetch(ref); const b = await r.blob(); return new File([b], 'data.' + (b.type.split('/')[1] || 'bin'), { type: b.type }); }
    if (/^https?:/i.test(ref)) throw new Error('PC 앱 자동화는 인터넷 주소 대신 같은 폴더의 파일을 써 주세요');
    const p = join(dir, ref);
    const r = await window.native.readFile(p);
    return new File([r.data], p.split(/[\\/]/).pop(), { type: r.type });
  }
  async function tick() {
    if (!cfg.on || running || !cfg.inbox || !window.native?.listFolder) return;
    if (state.busy || !$('#busyModal').hidden || state.playing) return;
    const list = (await window.native.listFolder(cfg.inbox)).filter(f => /\.json$/i.test(f.name) && !cfg.done.includes(f.path + '|' + f.mtime)).sort((a, z) => a.mtime - z.mtime);
    if (!list.length) return;
    running = true;
    try { await runFile(list[0]); } finally { running = false; }
  }
  async function runFile(f) {
    const b = busy(`🤖 자동화 요청 처리 중: ${f.name}`, '지금 작업은 그대로 보관됩니다. 끝나면 원래 화면으로 돌아옵니다.');
    const key = f.path + '|' + f.mtime;
    const base = f.name.replace(/\.json$/i, '');
    const outDir = cfg.outbox || cfg.inbox;
    let entry = { time: Date.now(), name: f.name, ok: false, msg: '' };
    try {
      const r = await window.native.readFile(f.path);
      const text = new TextDecoder().decode(r.data);
      const out = await withIsolatedProject(async () => {
        const job = normalizeJob(text);
        if (!job.export.name) job.export.name = base;
        const o = await makeVideoFromJob(job, ref => fileFor(cfg.inbox, ref), { onStatus: t => b.set(null, t), onProgress: ({ pct, text: t }) => b.set(pct, t), signal: b.flag });
        b.set(1, '저장하는 중…');
        const where = await window.native.writeFile(outDir, o.name, new Uint8Array(await o.blob.arrayBuffer()));
        const res = jobResultJson(o, { request: f.name, path: where });
        await window.native.writeFile(outDir, base + '.결과.json', new TextEncoder().encode(res));
        return { where, o };
      });
      entry = { ...entry, ok: true, msg: `${out.o.name} (${(out.o.blob.size / 1e6).toFixed(1)}MB)${out.o.warnings.length ? ' · 참고: ' + out.o.warnings.join(', ') : ''}`, file: out.where };
    } catch (e) {
      entry.msg = e.message || String(e);
      try { await window.native.writeFile(outDir, base + '.결과.json', new TextEncoder().encode(JSON.stringify({ ok: false, request: f.name, error: entry.msg, made_at: new Date().toISOString() }, null, 2))); } catch (e2) { /* 무시 */ }
    } finally { b.close(); }
    cfg.done.push(key);
    log.unshift(entry); log = log.slice(0, 20);
    save(); refreshAll();
    toast(entry.ok ? `🤖 자동화 영상 완성 — ${entry.msg}` : `⚠️ 자동화 요청 실패 (${f.name}): ${entry.msg}`, !entry.ok, 7000);
    try { window.native.notify?.(entry.ok ? '영상뚝딱: 자동화 영상 완성' : '영상뚝딱: 자동화 요청 실패', entry.msg); } catch (e) { /* 무시 */ }
  }
  function render() {
    const box = document.getElementById('autoLinkStatus'); if (!box) return;
    $('#alOn').checked = !!cfg.on;
    $('#alInbox').textContent = cfg.inbox || '(아직 고르지 않음)';
    $('#alOutbox').textContent = cfg.outbox || '(요청 폴더와 같은 곳)';
    box.innerHTML = log.length ? log.map(x => `<div class="${x.ok ? 'ok' : 'err'}">${x.ok ? '✅' : '⚠️'} ${new Date(x.time).toLocaleTimeString('ko-KR')} ${esc(x.name)} — ${esc(x.msg)}</div>`).join('') : '<p class="muted small">아직 처리한 요청이 없습니다.</p>';
  }
  function bind() {
    load();
    const desktop = !!window.native?.listFolder;
    $('#alDesktopOnly').hidden = desktop;
    $('#alInboxBtn').addEventListener('click', async () => { const d = await window.native?.chooseFolder?.('자동화 요청 폴더 (작업 파일 *.json 을 넣을 곳)'); if (d) { cfg.inbox = d; save(); } });
    $('#alOutboxBtn').addEventListener('click', async () => { const d = await window.native?.chooseFolder?.('완성 영상을 저장할 폴더'); if (d) { cfg.outbox = d; save(); } });
    $('#alOn').addEventListener('change', e => {
      if (e.target.checked && !cfg.inbox) { e.target.checked = false; toast('먼저 요청 폴더를 골라 주세요', true); return; }
      cfg.on = e.target.checked; save();
      window.native?.setKeepRunning?.(cfg.on || Scheduler.activeCount() > 0);
      toast(cfg.on ? '🤖 자동화 연결을 켰습니다. 요청 폴더에 작업 파일을 넣으면 영상을 만듭니다.' : '자동화 연결을 껐습니다');
    });
    $('#alSample').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(SAMPLE_JOB, null, 2)], { type: 'application/json' });
      if (window.native?.writeFile && cfg.inbox) window.native.writeFile(cfg.inbox, '예시-작업.json', new TextEncoder().encode(JSON.stringify(SAMPLE_JOB, null, 2))).then(p => toast('요청 폴더에 예시 작업 파일을 넣었습니다: ' + p));
      else Platform.saveVideo(blob, '예시-작업.json');
    });
    $('#alRunFile').addEventListener('click', runPicked);
    render();
    clearInterval(timer);
    timer = setInterval(() => tick().catch(e => console.warn('자동화 연결', e)), 10000);
    if (cfg.on) window.native?.setKeepRunning?.(true);
  }
  /** 작업 파일 하나를 골라서 바로 실행 (웹·휴대폰에서도: 작업 파일 + 사진 함께 고르기) */
  async function runPicked() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.multiple = true; inp.accept = '.json,image/*,video/*,audio/*';
    inp.onchange = async () => {
      const files = [...inp.files];
      const jf = files.find(f => /\.json$/i.test(f.name));
      if (!jf) { toast('작업 파일(.json)을 함께 골라 주세요 (사진도 같이 고르면 이름으로 찾아 넣습니다)', true); return; }
      const byName = new Map(files.map(f => [f.name, f]));
      const b = busy('🤖 작업 파일로 영상 만드는 중…', jf.name);
      try {
        const job = normalizeJob(await jf.text());
        if (!job.export.name) job.export.name = jf.name.replace(/\.json$/i, '');
        const o = await withIsolatedProject(() => makeVideoFromJob(job, async ref => byName.get(ref.split(/[\\/]/).pop()) || null, { onStatus: t => b.set(null, t), onProgress: ({ pct, text }) => b.set(pct, text), signal: b.flag }));
        b.close();
        const r = await Platform.saveVideo(o.blob, o.name);
        toast(`✅ ${o.name} — ${r.message}${o.warnings.length ? ' · 참고: ' + o.warnings.join(', ') : ''}`, false, 8000);
      } catch (e) { b.close(); if (!b.flag.cancelled) toast('작업 파일 실패: ' + e.message, true, 8000); }
    };
    inp.click();
  }
  return { bind, tick, runFile, config: () => cfg };
})();

const SAMPLE_JOB = {
  title: '강서구 키즈카페 전국 우수 인증',
  subtitle: '11월 14일 · 서울 소식',
  aspect: '9:16', mood: 'clean', platform: 'shorts',
  scenes: [
    { text: '서울형키즈카페 시립화곡점', image: '', duration: 3 },
    { text: '전국 어린이놀이시설 우수 인증', duration: 3 },
    { text: '전국 8만 5천여 곳 중 9곳만 선정', duration: 3.5 },
    { text: '실내 놀이공간·테라스·생태환경 연계', duration: 3.5 },
  ],
  outro: '자세한 소식은 설명란 링크에서',
  music: { style: 'corp', meter: '4/4', bpm: 110, seed: 7 },
  export: { quality: 1080, fps: 30, vq: 'rec' },
};
