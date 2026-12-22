/* 영상뚝딱 — 핵심 엔진: 상태 · 미디어 · 장면 · 그리기 · 미리보기 재생 · 실행 취소 */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = ms => new Promise(r => setTimeout(r, ms));
const round1 = v => Math.round(v * 10) / 10;
const round2 = v => Math.round(v * 100) / 100;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; };
const fmtShort = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const easeInOut = p => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
const easeOut = p => 1 - Math.pow(1 - p, 3);
const easeOutBack = p => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };

const FONTS = [
  { v: "'Noto Sans KR'", label: '본고딕 (기본)', weight: 900 },
  { v: "'Black Han Sans'", label: '검은고딕 (강렬)', weight: 400 },
  { v: "'Gowun Batang'", label: '고운바탕 (감성·고급)', weight: 700 },
  { v: "'Jua'", label: '주아 (귀여움)', weight: 400 },
  { v: "'Pretendard', 'Noto Sans KR'", label: '프리텐다드 (브랜드 프리셋)', weight: 700 },
];
const fontWeight = f => FONTS.find(x => x.v === f)?.weight ?? 700;
const TRANSITIONS = [
  { v: 'none', label: '없음 (바로 전환)', icon: '' },
  { v: 'fade', label: '페이드', icon: '◐' },
  { v: 'dip', label: '검은 화면 거쳐서', icon: '●' },
  { v: 'slide', label: '밀어내기 ←', icon: '⇠' },
  { v: 'slideup', label: '밀어올리기 ↑', icon: '⇡' },
  { v: 'zoom', label: '줌 인', icon: '⤢' },
  { v: 'wipe', label: '닦아내기', icon: '▌' },
  { v: 'circle', label: '원형 열기', icon: '◯' },
  { v: 'blur', label: '흐림 전환', icon: '≈' },
];
const MOTIONS = [
  { v: 'none', label: '움직임 없음' },
  { v: 'zoomIn', label: '천천히 확대' },
  { v: 'zoomOut', label: '천천히 축소' },
  { v: 'panLeft', label: '왼쪽으로 이동' },
  { v: 'panRight', label: '오른쪽으로 이동' },
  { v: 'panUp', label: '위로 이동' },
  { v: 'scrollDown', label: '아래로 스크롤 (화면 캡처용)' },
  { v: 'scrollUp', label: '위로 스크롤' },
];
const TEXT_ANIMS = [
  { v: 'none', label: '없음' },
  { v: 'fade', label: '서서히 나타나기' },
  { v: 'up', label: '아래에서 올라오기' },
  { v: 'pop', label: '톡 튀어나오기' },
  { v: 'type', label: '타자 치듯' },
  { v: 'words', label: '말하듯 한 단어씩' },
  { v: 'soft', label: '부드럽게 나타나고 사라지기' },
];
const FILTERS = [
  { v: 'none', label: '원본', css: 'none' },
  { v: 'vivid', label: '선명하게', css: 'contrast(1.1) saturate(1.3)' },
  { v: 'warm', label: '따뜻하게', css: 'sepia(0.22) saturate(1.15) brightness(1.03)' },
  { v: 'cool', label: '시원하게', css: 'saturate(1.05) hue-rotate(-10deg) brightness(1.03) contrast(1.03)' },
  { v: 'film', label: '빈티지 필름', css: 'sepia(0.4) contrast(0.95) brightness(1.05) saturate(0.85)' },
  { v: 'bw', label: '흑백', css: 'grayscale(1) contrast(1.12)' },
  { v: 'soft', label: '부드럽게', css: 'brightness(1.06) contrast(0.92) saturate(0.95)' },
  { v: 'cine', label: '영화 색감', css: 'contrast(1.1) saturate(0.88) sepia(0.14) brightness(0.97)' },
];
const filterCss = v => FILTERS.find(f => f.v === v)?.css || 'none';

const state = {
  media: [],
  clips: [],
  subs: [],       // 자막 줄: { id, start, end, text }
  overlays: [],   // 겹치기: 사진·영상·스티커·글자
  sfx: [],        // 효과음: { id, mediaId, start, vol }
  selectedId: null,
  time: 0,
  playing: false,
  busy: false,
  settings: {
    aspect: '16:9', quality: 720, fps: 30, bg: '#000000', filter: 'none',
    bgmId: '', bgmVolume: 0.7, bgmFade: true, bgmOffset: 0, beatSync: true,
    logoId: '', logoPos: 'tr', logoSize: 0.16,
    algo: true,          // 알고리즘 최적화 (훅·완주율·반복 재생)
    progressBar: false,  // 위쪽 진행 막대 (끝까지 보게 만드는 장치)
    loopEnd: false,      // 끝 → 처음으로 자연스럽게 이어지는 반복 재생 마무리
    beatPunch: false,    // 박자마다 살짝 튕기는 줌
    vq: 'rec',           // 내보내기 화질: low · rec · high
    minQuality: 0,       // 용량 제한 때 해상도를 이 아래로 낮추지 않음(0 = 제한 없음)
    maxSizeMB: 0,        // 저장 용량 제한 (0 = 제한 없음)
    sub: { font: "'Noto Sans KR'", size: 58, color: '#ffffff', hl: '#ffe14d', box: false, outline: true, pos: 'bottom', anim: 'fade' },
  },
};
const S = state.settings;

let canvas = null, ctx = null;
const mediaById = id => state.media.find(m => m.id === id);
const clipById = id => state.clips.find(c => c.id === id);
const clipMedia = c => (c && c.kind === 'media' ? mediaById(c.mediaId) : null);
const isVideoClip = c => clipMedia(c)?.type === 'video';

/* 화면 갱신 훅 (ui.js 에서 연결) */
const hooks = { onTimeline() {}, onClipPanel() {}, onLibrary() {}, onProject() {}, onTime() {}, onPlayState() {}, onHistory() {} };

/* ------------------------------------------------------------------ 오디오 (미리보기) */
const audio = { ctx: null, master: null };
function ensureAudio() {
  if (!audio.ctx) {
    audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
    audio.master = audio.ctx.createGain();
    audio.master.connect(audio.ctx.destination);
    state.clips.forEach(c => c._video && connectClipAudio(c));
  }
  if (audio.ctx.state === 'suspended') audio.ctx.resume();
  return audio.ctx;
}
function connectClipAudio(clip) {
  if (!audio.ctx || clip._gain || !clip._video) return;
  try {
    const src = audio.ctx.createMediaElementSource(clip._video);
    const g = audio.ctx.createGain();
    g.gain.value = clip.volume;
    src.connect(g); g.connect(audio.master);
    clip._gain = g;
  } catch (e) { console.warn(e); }
}
let bgmNode = null;
function startBgm(t) {
  stopBgm();
  const m = mediaById(S.bgmId);
  if (!m || !m.buffer || !audio.ctx) return;
  const total = totalDuration(), remain = total - t;
  if (remain <= 0) return;
  const gain = audio.ctx.createGain();
  gain.connect(audio.master);
  const src = audio.ctx.createBufferSource();
  src.buffer = m.buffer; src.loop = true; src.connect(gain);
  const now = audio.ctx.currentTime;
  scheduleBgmGain(gain.gain, now, t, total);
  src.start(now, (t + S.bgmOffset) % m.buffer.duration);
  src.stop(now + remain + 0.05);
  bgmNode = { src, gain };
}
/** 배경음악 음량: 시작 페이드 인, 목소리 나올 때 줄이기(더킹), 끝 페이드 아웃 — 미리보기·저장 공통 */
function bgmLevel(tt, total, segs) {
  const vol = S.bgmVolume, fadeLen = Math.min(2.5, total / 3);
  let v = vol;
  if (tt < 0.3) v *= Math.max(0, tt / 0.3);
  if (S.bgmFade && tt > total - fadeLen) v *= Math.max(0, (total - tt) / fadeLen);
  let duck = 1;
  for (const sg of segs) {
    let f = 1;
    if (tt >= sg.start && tt <= sg.end) f = 0.3;
    else if (tt > sg.start - 0.25 && tt < sg.start) f = 1 - 0.7 * (tt - (sg.start - 0.25)) / 0.25;
    else if (tt > sg.end && tt < sg.end + 0.4) f = 0.3 + 0.7 * (tt - sg.end) / 0.4;
    duck = Math.min(duck, f);
  }
  return v * duck;
}
function scheduleBgmGain(g, at, t, total) {
  const segs = voiceSegments();
  g.setValueAtTime(bgmLevel(t, total, segs), at);
  const step = 0.05;
  for (let x = Math.ceil(t / step) * step; x <= total + 1e-6; x += step) {
    if (x <= t) continue;
    g.linearRampToValueAtTime(bgmLevel(x, total, segs), at + (x - t));
  }
}
/** 장면에 붙인 목소리(내레이션) 구간 */
function voiceSegments() {
  const out = [];
  for (const L of layout()) {
    const c = L.clip;
    const m = c.voiceId ? mediaById(c.voiceId) : null;
    if (!m || !m.buffer) continue;
    const start = L.start + (c.voiceDelay || 0);
    out.push({ clip: c, start, end: start + m.buffer.duration, buffer: m.buffer, vol: c.voiceVol ?? 1 });
  }
  return out;
}
/** 효과음 구간 (배경음악 줄이기에는 안 씀) */
function sfxSegments() {
  return (state.sfx || []).map(x => { const m = mediaById(x.mediaId); return m && m.buffer ? { start: x.start, end: x.start + m.buffer.duration, buffer: m.buffer, vol: x.vol ?? 1, sfx: x } : null; }).filter(Boolean);
}
let voiceNodes = [];
function startVoices(t) {
  stopVoices();
  if (!audio.ctx) return;
  const now = audio.ctx.currentTime;
  for (const sg of voiceSegments().concat(sfxSegments())) {
    if (sg.end <= t) continue;
    const src = audio.ctx.createBufferSource();
    src.buffer = sg.buffer;
    const g = audio.ctx.createGain(); g.gain.value = sg.vol;
    src.connect(g); g.connect(audio.master);
    if (sg.start >= t) src.start(now + (sg.start - t));
    else src.start(now, t - sg.start);
    voiceNodes.push({ src, g });
  }
}
function stopVoices() {
  for (const n of voiceNodes) { try { n.src.stop(); } catch (e) { /* 무시 */ } n.g.disconnect(); }
  voiceNodes = [];
}
function stopBgm() {
  if (!bgmNode) return;
  try { bgmNode.src.stop(); } catch (e) { /* 이미 멈춤 */ }
  bgmNode.gain.disconnect();
  bgmNode = null;
}

/* ------------------------------------------------------------------ 미디어 불러오기 */
const UNSUPPORTED_VIDEO_MSG = "이 컴퓨터에서 재생할 수 없는 동영상 형식입니다 (휴대폰 '고효율 HEVC/H.265' 영상이 흔한 원인). 해결: ① 휴대폰 카메라 설정에서 갤럭시 '고효율 동영상' 끄기 / 아이폰 '높은 호환성' 으로 찍기 ② 이미 찍은 영상은 MP4(H.264)로 변환해서 넣기";
function guessType(name, mime = '') {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  const ext = name.split('.').pop().toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'heic', 'heif'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv', '3gp', 'avi', 'wmv', 'flv', 'mts', 'm2ts', 'ts', 'mpg', 'mpeg'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'wma'].includes(ext)) return 'audio';
  return null;
}
/** files: File[] → 추가된 미디어 배열. onProgress(i, n, name) */
async function loadFiles(files, onProgress) {
  const added = [], failed = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress?.(i, files.length, f.name);
    const type = guessType(f.name, f.type);
    if (!type) { failed.push(`${f.name} (지원하지 않는 형식)`); continue; }
    if (/\.(heic|heif)$/i.test(f.name) || /heic|heif/i.test(f.type)) {
      failed.push(`${f.name} (아이폰 HEIC 사진은 JPG로 바꿔 넣어 주세요: 아이폰 설정 → 카메라 → 포맷 → '높은 호환성')`);
      continue;
    }
    const m = { id: uid(), type, name: f.name, url: URL.createObjectURL(f), file: f };
    try {
      if (type === 'image') await loadImage(m);
      else if (type === 'video') await loadVideo(m);
      else await loadAudio(m);
    } catch (e) {
      console.warn('파일을 열 수 없음:', f.name, e && e.message);
      URL.revokeObjectURL(m.url);
      failed.push(`${f.name} (${e && e.userMessage ? e.userMessage : '파일이 손상되었거나 열 수 없는 형식'})`);
      continue;
    }
    state.media.push(m);
    added.push(m);
  }
  return { added, failed };
}
async function loadImage(m) {
  const img = new Image();
  img.src = m.url;
  await img.decode();
  m.w = img.naturalWidth; m.h = img.naturalHeight;
  if (!m.w || !m.h) throw Object.assign(new Error('empty image'), { userMessage: '빈 이미지' });
  // 아주 큰 사진(예: 5000만 화소)은 메모리·속도를 위해 4096 픽셀로 줄여 둠 (화질 차이 없음)
  const MAX = 4096;
  if (Math.max(m.w, m.h) > MAX) {
    const sc = MAX / Math.max(m.w, m.h);
    const c = document.createElement('canvas');
    c.width = Math.round(m.w * sc); c.height = Math.round(m.h * sc);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    m.el = c; m.w = c.width; m.h = c.height;
  } else m.el = img;
  m.thumb = makeThumb(m.el, m.w, m.h, 320);
}
function makeThumb(src, w, h, size) {
  const c = document.createElement('canvas');
  const sc = size / Math.max(w, h);
  c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}
function loadVideo(m) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = m.url;
    // 실패하면 영상 요소를 정리한 뒤 알림 (지워진 파일을 계속 읽으려는 오류 방지)
    const finish = (err) => {
      clearTimeout(timer);
      v.onerror = v.onloadedmetadata = v.onseeked = null;
      v.removeAttribute('src'); v.load();
      if (err) reject(err); else resolve();
    };
    const unsupported = () => Object.assign(new Error('unsupported video'), { unsupported: true, userMessage: UNSUPPORTED_VIDEO_MSG });
    const timer = setTimeout(() => finish(Object.assign(new Error('timeout'), { userMessage: '영상을 여는 데 너무 오래 걸립니다 (파일이 너무 크거나 손상됨)' })), 30000);
    v.onerror = () => finish(v.error && v.error.code === 4 ? unsupported() : Object.assign(new Error('video load error'), { userMessage: '파일이 손상되었거나 열 수 없는 동영상입니다' }));
    v.onloadedmetadata = () => {
      m.w = v.videoWidth; m.h = v.videoHeight;
      m.duration = isFinite(v.duration) ? v.duration : 10;
      // 소리는 읽히는데 화면 크기가 0 → 이 컴퓨터가 화면을 풀 수 없는 압축 방식(HEVC 등)
      if (!m.w) { finish(unsupported()); return; }
      v.currentTime = Math.min(1, m.duration / 3);
    };
    v.onseeked = () => {
      // 화면 정보는 있는데 실제로 한 장도 못 풀었으면 재생 불가 (일부 PC 의 HEVC)
      if ('webkitDecodedFrameCount' in v && v.webkitDecodedFrameCount === 0 && v.readyState < 2) { finish(unsupported()); return; }
      try { m.thumb = makeThumb(v, m.w, m.h, 640); } catch (e) { m.thumb = ''; }
      finish();
    };
  });
}
async function decodeAudioFile(file) {
  const ac = ensureAudio();
  const buf = await file.arrayBuffer();
  return await new Promise((res, rej) => {
    const p = ac.decodeAudioData(buf, res, rej);
    if (p && p.then) p.then(res, rej);
  });
}
async function loadAudio(m) {
  m.buffer = await decodeAudioFile(m.file);
  m.duration = m.buffer.duration;
  try { m.beat = detectBeats(m.buffer); } catch (e) { m.beat = null; }
}
/** 동영상 속 소리 (내보내기용, 필요할 때 한 번만 해석) */
async function getVideoAudio(m) {
  if (m.audioBuffer !== undefined) return m.audioBuffer;
  try { m.audioBuffer = await decodeAudioFile(m.file); } catch (e) { m.audioBuffer = null; }
  return m.audioBuffer;
}
function removeMediaData(m) {
  URL.revokeObjectURL(m.url);
  state.media = state.media.filter(x => x !== m);
  if (S.bgmId === m.id) { S.bgmId = ''; stopBgm(); }
  if (S.logoId === m.id) S.logoId = '';
}

/* ------------------------------------------------------------------ 박자 분석 */
function detectBeats(buffer) {
  const sr = buffer.sampleRate, hop = 512;
  const len = Math.min(buffer.length, sr * 90);
  const chs = [];
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) chs.push(buffer.getChannelData(c));
  const n = Math.floor(len / hop);
  const energy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (const ch of chs) for (let j = i * hop, end = j + hop; j < end; j++) e += ch[j] * ch[j];
    energy[i] = Math.log1p(e * 100);
  }
  const onset = new Float32Array(n);
  for (let i = 1; i < n; i++) onset[i] = Math.max(0, energy[i] - energy[i - 1]);
  const fps = sr / hop;
  const minLag = Math.floor(fps * 60 / 180), maxLag = Math.ceil(fps * 60 / 70);
  let best = 0, bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += onset[i] * onset[i - lag];
    const bpm = 60 * fps / lag;
    s *= 1 + 0.15 * Math.exp(-Math.pow((bpm - 120) / 40, 2)); // 보통 템포 쪽을 조금 선호
    if (s > best) { best = s; bestLag = lag; }
  }
  if (!bestLag) return null;
  let bestPhase = 0, bestSum = -1;
  for (let ph = 0; ph < bestLag; ph++) {
    let s = 0;
    for (let i = ph; i < n; i += bestLag) s += onset[i];
    if (s > bestSum) { bestSum = s; bestPhase = ph; }
  }
  return { bpm: Math.round(60 * fps / bestLag), period: bestLag / fps, offset: bestPhase / fps };
}

/* ------------------------------------------------------------------ 장면(클립) */
function newClip(kind, extra = {}) {
  return Object.assign({
    id: uid(), kind, mediaId: null,
    duration: 3, trimStart: 0, volume: 1,
    fit: 'cover', motion: 'zoomIn',
    transition: 'fade', transDur: 0.6,
    text: '', sub: '', font: FONTS[0].v, fontSize: 64, textColor: '#ffffff', textPos: 'bottom', textBg: true, textAnim: 'up',
    bgColor: '#2f4332', bgColor2: '',
    enhance: 0, voiceId: '', voiceVol: 1, voiceDelay: 0.3, narration: '',
    speed: 1, reverse: false, fadeIn: 0, fadeOut: 0,
    fx: '', fxAmt: 0.6, adj: null, filter: '', filterAmt: 1,
    tfS: 1, tfX: 0, tfY: 0, tfR: 0, tfO: 1, flipX: false, flipY: false, kf: [],
    bgStyle: 'gradient', emoji: '',
    label: '', labelSrc: '',   // 2.4.1 장면 표시: '' 없음 · ai AI 생성 · photo 자료사진 · photo-src 자료사진+출처
  }, extra);
}
function clipFromMedia(m, extra = {}) {
  const c = newClip('media', Object.assign({ mediaId: m.id }, extra));
  if (m.type === 'video') {
    if (extra.duration === undefined) c.duration = round1(Math.min(m.duration, 600));
    if (extra.motion === undefined) c.motion = 'none';
  }
  return c;
}
function stripClip(c) {
  const o = {};
  // 키프레임·조정 값은 깊은 복사 (복제한 장면끼리 값이 엮이지 않게)
  for (const k in c) if (!k.startsWith('_')) o[k] = c[k] && typeof c[k] === 'object' ? JSON.parse(JSON.stringify(c[k])) : c[k];
  return o;
}
function disposeClip(c) {
  if (c._video) { c._video.pause(); c._video.removeAttribute('src'); c._video.load(); c._video.remove(); }
}
function getClipVideo(clip) {
  if (clip._video) return clip._video;
  const m = clipMedia(clip);
  const v = document.createElement('video');
  v.preload = 'auto'; v.playsInline = true; v.src = m.url;
  v.addEventListener('seeked', () => { if (!state.playing) requestRender(); });
  v.addEventListener('loadeddata', () => { if (!state.playing) requestRender(); });
  $('#videoPool').appendChild(v);
  clip._video = v;
  connectClipAudio(clip);
  return v;
}

/* ------------------------------------------------------------------ 시간 계산 */
function layout() {
  let t = 0;
  return state.clips.map(clip => { const o = { clip, start: t, end: t + clip.duration }; t += clip.duration; return o; });
}
const totalDuration = () => state.clips.reduce((s, c) => s + c.duration, 0);
function indexAt(t, lay) {
  for (let i = 0; i < lay.length; i++) if (t < lay[i].end) return i;
  return lay.length - 1;
}
/* 속도·역재생: 장면 길이(화면 시간) ↔ 원본 영상 시간 */
const clipSpeed = c => clamp(+c.speed || 1, 0.25, 4);
const srcSpan = c => c.duration * clipSpeed(c);
function srcTime(c, local) {
  const sp = clipSpeed(c);
  return c.reverse ? Math.max(0, c.trimStart + srcSpan(c) - Math.max(0, local) * sp) : c.trimStart + Math.max(0, local) * sp;
}
/** 장면 소리 서서히 키우기·줄이기 비율 (0~1) */
function clipFade(c, local) {
  let f = 1;
  if (c.fadeIn > 0 && local < c.fadeIn) f = Math.min(f, local / c.fadeIn);
  if (c.fadeOut > 0 && local > c.duration - c.fadeOut) f = Math.min(f, Math.max(0, (c.duration - local) / c.fadeOut));
  return clamp(f, 0, 1);
}
const transLen = (c, i) => (i === 0 || c.transition === 'none' ? 0 : Math.min(c.transDur, c.duration * 0.9));

/* ------------------------------------------------------------------ 그리기 */
function canvasSizeFor(aspect, quality) {
  const [a, b] = aspect.split(':').map(Number);
  let w, h;
  if (a >= b) { h = quality; w = Math.round(quality * a / b); } else { w = quality; h = Math.round(quality * b / a); }
  return { w: w & ~1, h: h & ~1 };
}
function setCanvasSize(quality = S.quality) {
  const { w, h } = canvasSizeFor(S.aspect, quality);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const [a, b] = S.aspect.split(':').map(Number);
  canvas.style.aspectRatio = `${a} / ${b}`;
}

let captionTop = null; // 이번 프레임 아래쪽 장면 자막의 윗선 (자막 줄이 겹치지 않게)
function render(t) {
  const W = canvas.width, H = canvas.height;
  captionTop = null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.fillStyle = S.bg; ctx.fillRect(0, 0, W, H);
  const lay = layout();
  if (!lay.length) return;
  const i = indexAt(t, lay), L = lay[i];
  const local = clamp(t - L.start, 0, L.clip.duration);
  const td = transLen(L.clip, i);
  const total = lay[lay.length - 1].end;
  ctx.save();
  const punch = beatPunchAt(t);
  if (punch > 1) { ctx.translate(W / 2, H / 2); ctx.scale(punch, punch); ctx.translate(-W / 2, -H / 2); }
  if (td > 0 && local < td) {
    const P = lay[i - 1];
    const p = easeInOut(local / td);
    const tr = L.clip.transition;
    if (tr === 'dip') {
      if (p < 0.5) { drawClip(P.clip, P.clip.duration + local); ctx.fillStyle = `rgba(0,0,0,${p * 2})`; ctx.fillRect(0, 0, W, H); }
      else { drawClip(L.clip, local); ctx.fillStyle = `rgba(0,0,0,${(1 - p) * 2})`; ctx.fillRect(0, 0, W, H); }
    } else if (tr === 'blur') {
      const r = Math.round(Math.min(W, H) * 0.03 * Math.sin(p * Math.PI));
      ctx.save(); ctx.filter = r ? `blur(${r}px)` : 'none'; drawClip(P.clip, P.clip.duration + local); ctx.restore();
      ctx.save(); ctx.globalAlpha = p; ctx.filter = r ? `blur(${r}px)` : 'none'; drawClip(L.clip, local); ctx.restore();
    } else {
      drawClip(P.clip, P.clip.duration + local);
      ctx.save(); applyTransition(tr, p, W, H); drawClip(L.clip, local); ctx.restore();
    }
  } else {
    drawClip(L.clip, local);
  }
  // 반복 재생 마무리: 끝부분이 첫 장면으로 자연스럽게 이어짐
  const loopLen = loopEndLen();
  if (loopLen && t > total - loopLen && lay.length > 1) {
    ctx.save(); ctx.globalAlpha = easeInOut((t - (total - loopLen)) / loopLen); drawClip(lay[0].clip, 0); ctx.restore();
  }
  ctx.restore();
  if (window.drawOverlays) drawOverlays(t);
  drawLogo();
  if (window.drawSubtitles) drawSubtitles(t);
  if (S.progressBar && total > 0) {
    const h = Math.max(4, Math.round(H * 0.006));
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, W, h);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(0, 0, W * clamp(t / total, 0, 1), h);
  }
}
function loopEndLen() {
  if (!S.loopEnd || state.clips.length < 2) return 0;
  const last = state.clips[state.clips.length - 1];
  return Math.min(0.5, last.duration * 0.3);
}
function beatPunchAt(t) {
  if (!S.beatPunch) return 1;
  const bgm = mediaById(S.bgmId);
  if (!bgm || !bgm.beat) return 1;
  const p = bgm.beat.period;
  const ph = (((t + S.bgmOffset - bgm.beat.offset) % p) + p) % p;
  return 1 + 0.035 * Math.max(0, 1 - ph / 0.16);
}
function applyTransition(kind, p, W, H) {
  switch (kind) {
    case 'fade': ctx.globalAlpha = p; break;
    case 'slide': ctx.translate(Math.round(W * (1 - p)), 0); break;
    case 'slideup': ctx.translate(0, Math.round(H * (1 - p))); break;
    case 'zoom': {
      const s = 0.6 + 0.4 * p;
      ctx.globalAlpha = p;
      ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
      break;
    }
    case 'wipe': ctx.beginPath(); ctx.rect(0, 0, W * p, H); ctx.clip(); break;
    case 'circle': ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * p, 0, Math.PI * 2); ctx.clip(); break;
  }
}

function drawClip(clip, local) {
  if (window.drawClipWithFx) drawClipWithFx(clip, local, drawClipBase); else drawClipBase(clip, local);
}
function drawClipBase(clip, local) {
  const W = canvas.width, H = canvas.height;
  ctx.save();
  if (clip.kind === 'text') {
    drawTextBackground(clip, local);
  } else {
    ctx.fillStyle = S.bg; ctx.fillRect(0, 0, W, H);
    const m = clipMedia(clip);
    if (m) {
      let src = m.el, sw = m.w, sh = m.h;
      if (m.type === 'video') {
        src = getClipVideo(clip);
        if (src.readyState < 2) src = null;
        else { sw = src.videoWidth; sh = src.videoHeight; }
      }
      if (src && sw && sh) {
        const p = clamp(local / Math.max(0.1, clip.duration), 0, 1);
        const mv = motionAt(clip.motion, p, clip.motionAmt);
        // 클로즈업(인서트 컷): 사진 한 장에서 손잡이·원단 같은 부분만 크게 — 자막은 그대로
        if (clip.focus && clip.focus.s > 1) { mv.z *= clip.focus.s; mv.x = clamp((clip.focus.x || 0) + mv.x * 0.25, -1, 1); mv.y = clamp((clip.focus.y || 0) + mv.y * 0.25, -1, 1); }
        const fcss = window.clipColorCss ? clipColorCss(clip) : filterCss(S.filter);
        const sharp = Math.max(clip.enhance || 0, (clip.adj && clip.adj.sharpen) || 0);
        const enh = sharp ? { m, amount: sharp } : null;
        if (clip.fit === 'phone' || clip.fit === 'card') {
          drawShowcase(clip, local, src, sw, sh, p, fcss);
        } else if (clip.fit === 'blur') {
          ctx.save();
          ctx.filter = `blur(${Math.round(Math.min(W, H) * 0.035)}px) brightness(0.65)` + (fcss !== 'none' ? ' ' + fcss : '');
          drawFit(src, sw, sh, 'cover', 1.12, 0, 0);
          ctx.restore();
          ctx.filter = fcss;
          if (W > H * 1.2 && sh > sw * 1.3) {
            // 가로 화면 + 세로로 긴 캡처(기사·누리집): 가운데 좁은 띠로 작게 보이지 않게,
            // 폭을 화면의 56%로 키우고 위→아래로 천천히 내려 읽는 느낌으로 보여 줌
            const dw = W * 0.56, dh = dw * sh / sw, over = Math.max(0, dh - H);
            const y = -over * (0.1 + 0.45 * p), x = (W - dw) / 2;
            ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = Math.min(W, H) * 0.03;
            ctx.drawImage(src, x, y, dw, dh); ctx.restore();
          } else drawFit(src, sw, sh, 'contain', mv.z, mv.x, mv.y, enh);
        } else {
          ctx.filter = fcss;
          drawFit(src, sw, sh, clip.fit, mv.z, mv.x, mv.y, enh);
        }
        ctx.filter = 'none';
      }
    }
  }
  // 공식 애니메이션은 자막보다 먼저(그 아래 깔리는 어둡게 효과가 자막을 흐리지 않게)
  if (Array.isArray(clip.formula) && clip.formula.length) drawFormula(clip, local);
  if ((clip.text || '').trim() || (clip.sub || '').trim()) {
    // 숫자 카운트업: 큰 숫자가 0에서 빠르게 올라가 멈춤 (정보형 영상의 '저장하고 싶은' 순간)
    if (clip.countUp && local < 0.9) { const orig = clip.text; clip.text = countUpText(orig, local / 0.9); drawText(clip, local); clip.text = orig; }
    else drawText(clip, local);
  }
  if (Array.isArray(clip.list) && clip.list.length) drawChecklist(clip, local);
  { const mk = clip.credit || sceneMark(clip); if (mk) drawCredit(clip, mk); }
  ctx.restore();
}
/* ---------- 글자 화면 배경 (사진 없이도 영상 제작) ---------- */
const BG_STYLES = [
  { v: 'solid', label: '단색' }, { v: 'gradient', label: '그라데이션' }, { v: 'aurora', label: '오로라 (움직임)' },
  { v: 'bokeh', label: '빛망울 (움직임)' }, { v: 'rays', label: '빛줄기 (움직임)' }, { v: 'wave', label: '물결 (움직임)' }, { v: 'grid', label: '레트로 격자 (움직임)' },
];
function hexToRgb(h) { const n = parseInt(String(h || '#000000').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mixHex(a, b, k) { const x = hexToRgb(a), y = hexToRgb(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`; }
function rgba(h, a) { const x = hexToRgb(h); return `rgba(${x[0]},${x[1]},${x[2]},${a})`; }
function seeded(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function drawTextBackground(clip, t) {
  const W = canvas.width, H = canvas.height, M = Math.min(W, H);
  const c1 = clip.bgColor || '#2f4332', c2 = clip.bgColor2 || c1;
  const style = clip.bgStyle || (clip.bgColor2 ? 'gradient' : 'solid');
  if (style === 'solid') { ctx.fillStyle = c1; ctx.fillRect(0, 0, W, H); return; }
  const ang = style === 'gradient' ? 0 : t * 0.15;
  const g = ctx.createLinearGradient(W * (0.5 - 0.5 * Math.cos(ang)), 0, W * (0.5 + 0.5 * Math.cos(ang)), H);
  g.addColorStop(0, c1); g.addColorStop(1, c2);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.save();
  if (style === 'aurora') {
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 3; k++) {
      const x = W * (0.5 + 0.38 * Math.sin(t * (0.35 + k * 0.13) + k * 2.1));
      const y = H * (0.5 + 0.34 * Math.cos(t * (0.28 + k * 0.11) + k * 1.3));
      const r = M * (0.55 + 0.12 * k);
      const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, rgba(k === 1 ? '#ffffff' : c2, 0.28)); rg.addColorStop(1, rgba(c2, 0));
      ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    }
  } else if (style === 'bokeh') {
    for (let k = 0; k < 22; k++) {
      const r = M * (0.02 + 0.07 * seeded(k));
      const speed = 0.03 + 0.06 * seeded(k + 50);
      const x = W * seeded(k + 100) + Math.sin(t * 0.6 + k) * M * 0.02;
      const y = ((seeded(k + 200) - t * speed) % 1 + 1) % 1 * (H + 2 * r) - r;
      ctx.fillStyle = rgba('#ffffff', 0.06 + 0.16 * seeded(k + 300));
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  } else if (style === 'rays') {
    ctx.translate(W / 2, H * 0.45); ctx.rotate(t * 0.12);
    ctx.fillStyle = rgba('#ffffff', 0.07);
    for (let k = 0; k < 12; k++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-M * 0.12, Math.hypot(W, H)); ctx.lineTo(M * 0.12, Math.hypot(W, H)); ctx.closePath(); ctx.fill();
    }
  } else if (style === 'wave') {
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = rgba('#ffffff', 0.07 + k * 0.03);
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += W / 40) ctx.lineTo(x, H * (0.72 + k * 0.08) + Math.sin(x / W * Math.PI * 2 * (1.2 + k * 0.3) + t * (1 + k * 0.4)) * H * 0.035);
      ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
    }
  } else if (style === 'grid') {
    ctx.strokeStyle = rgba('#ffffff', 0.16); ctx.lineWidth = Math.max(1, M * 0.003);
    const hz = H * 0.55, n = 14;
    for (let k = 0; k <= n; k++) { const x = W * k / n; ctx.beginPath(); ctx.moveTo(W / 2 + (x - W / 2) * 0.15, hz); ctx.lineTo(W / 2 + (x - W / 2) * 3, H); ctx.stroke(); }
    for (let k = 0; k < 10; k++) { const p = ((k / 10 + t * 0.12) % 1); const y = hz + (H - hz) * p * p; ctx.globalAlpha = p; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  }
  ctx.restore();
  // 가장자리 살짝 어둡게 (글자가 잘 보이게)
  const v = ctx.createRadialGradient(W / 2, H / 2, M * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}
/* ---------- 체크리스트: 항목이 한 줄씩 나타나며 체크 표시가 그려짐 (서류·준비물·조건 정리용) ---------- */
/* 공식 애니메이션 (창작편): "목화 + 황금섬유 = 에코레버"처럼 낱말·기호가 하나씩 아래에서 올라와 합쳐짐 */
function drawFormula(clip, local) {
  const W = canvas.width, H = canvas.height, M = Math.min(W, H);
  const parts = clip.formula.map(String);
  const isOp = t => /^[+=×→&−÷≠-]$/.test(t.trim());
  const step = clamp(+clip.formulaStep || 0.38, 0.15, 1), rise = 0.4;
  const hl = clip.formulaColor || '#E8C15A';
  // 화면을 살짝 어둡게 해 글자가 사진 위에서 또렷하게
  ctx.save(); ctx.fillStyle = `rgba(0,0,0,${clamp(local / 0.4, 0, 1) * 0.38})`; ctx.fillRect(0, 0, W, H); ctx.restore();
  let fs = M * 0.105;
  const font = n => `800 ${n}px 'Noto Sans KR', sans-serif`;
  // 한 줄에 다 들어가지 않으면 '=' 앞에서 두 줄로
  const eq = parts.findIndex(t => t.trim() === '=');
  let rows = [parts];
  ctx.font = font(fs);
  const widthOf = row => row.reduce((a, t, i) => a + ctx.measureText(t).width + (i ? fs * 0.35 : 0), 0);
  if (widthOf(parts) > W * 0.9 && eq > 0) rows = [parts.slice(0, eq), parts.slice(eq)];
  while (Math.max(...rows.map(widthOf)) > W * 0.9 && fs > M * 0.04) { fs *= 0.92; ctx.font = font(fs); }
  const lh = fs * 1.45, cy = H * (clip.formulaY || (H > W ? 0.4 : 0.42));
  // 밝은 화면(누리집 캡처 등) 위에서는 공식 뒤에 어두운 판을 깔아 읽히게 ("formulaPanel": true)
  if (clip.formulaPanel) {
    const pw = Math.max(...rows.map(widthOf)) + fs * 1.2, ph = rows.length * lh + fs * 0.7;
    ctx.save(); ctx.globalAlpha *= clamp(local / 0.35, 0, 1); ctx.fillStyle = 'rgba(10,20,14,0.82)';
    roundRect(W / 2 - pw / 2, cy - ph / 2, pw, ph, fs * 0.35); ctx.fill(); ctx.restore();
  }
  let k = 0;
  rows.forEach((row, r) => {
    let x = W / 2 - widthOf(row) / 2;
    const y = cy - (rows.length - 1) * lh / 2 + r * lh;
    row.forEach((t, i) => {
      const idx = k++, soft = !!clip.formulaSoft, t0 = soft ? 0.1 : 0.15 + idx * step;
      let a = clamp((local - t0) / (soft ? 0.3 : rise), 0, 1);
      if (soft) a = Math.min(a, clamp((clip.duration - local) / 0.2, 0, 1));
      const last = idx === parts.length - 1;
      const w = ctx.measureText(t).width;
      if (a > 0) {
        ctx.save();
        ctx.globalAlpha *= easeOut(a);
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = font(fs);
        ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = fs * 0.25;
        ctx.fillStyle = isOp(t) ? hl : last ? (clip.formulaLast || '#FFFFFF') : '#FFFFFF';
        ctx.fillText(t, x, y + (soft ? 0 : (1 - easeOut(a)) * fs * 0.6));
        if (last && !soft) { ctx.shadowBlur = 0; ctx.fillStyle = hl; ctx.fillRect(x, y + fs * 0.62, w * easeOut(clamp((local - t0 - rise) / 0.35, 0, 1)), fs * 0.09); }
        ctx.restore();
      }
      x += w + fs * 0.35;
    });
  });
}
/* 2.4.1 장면 표시(총괄 12/12): 장면마다 없음 / AI 생성 / 자료사진 / 자료사진+출처.
   화면 구석에는 짧은 말('AI 생성'·'자료사진')만, 출처는 올릴 문구(설명)에 저절로 한 줄 붙음 */
const SCENE_LABELS = [{ v: '', label: '없음' }, { v: 'ai', label: 'AI 생성' }, { v: 'photo', label: '자료사진' }, { v: 'photo-src', label: '자료사진+출처' }];
function sceneMark(c) { return c.label === 'ai' ? 'AI 생성' : c.label === 'photo' || c.label === 'photo-src' ? '자료사진' : ''; }
// 올릴 문구에 붙일 줄: 같은 표시·같은 출처끼리 장면 번호를 묶음. 자료사진+출처인데 출처가 비면 '(출처 적기)'로 남겨 빠뜨리지 않게
function sceneLabelLines(clips) {
  const g = new Map();
  clips.forEach((c, i) => {
    const k = c.label === 'ai' ? 'AI 생성' : c.label === 'photo' ? '자료사진' : c.label === 'photo-src' ? '자료사진 출처: ' + (String(c.labelSrc || '').trim() || '(출처 적기)') : '';
    if (k) g.set(k, (g.get(k) || []).concat(i + 1));
  });
  return [...g].map(([k, n]) => `${k} (${n.join('·')}번 장면)`);
}
/* 자료사진 표기 (무료 라이선스 사진·AI 장면 출처를 화면 왼쪽 위에 작게) */
function drawCredit(clip, text = clip.credit) {
  const W = canvas.width, H = canvas.height, M = Math.min(W, H);
  ctx.save();
  // 휴대폰에서 읽히게(총괄 12/7): 글자 키우고 반투명 검은 띠 위에
  let fz = Math.round(M * (clip.creditSize || 0.036)); const tx = String(text).slice(0, 60);
  ctx.font = `600 ${fz}px 'Noto Sans KR', sans-serif`;
  while (ctx.measureText(tx).width > W * 0.76 && fz > M * 0.02) { fz = Math.round(fz * 0.92); ctx.font = `600 ${fz}px 'Noto Sans KR', sans-serif`; }   // 오른쪽 위 로고와 겹치지 않게
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const x = W * 0.04, y = H * (H > W ? 0.05 : 0.06), tw = ctx.measureText(tx).width;
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; roundRect(x - fz * 0.45, y - fz * 0.8, tw + fz * 0.9, fz * 1.6, fz * 0.5); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fillText(tx, x, y);
  ctx.restore();
}
function drawChecklist(clip, local) {
  const W = canvas.width, H = canvas.height, sc = Math.min(W, H) / 1080;
  const items = clip.list, n = items.length;
  let fs = 64 * sc;
  ctx.save();
  ctx.font = textFont(clip, fs);
  const maxW = W * 0.8;
  let tw = Math.max(...items.map(t => ctx.measureText(t).width));
  if (tw > maxW) { fs *= maxW / tw; ctx.font = textFont(clip, fs); tw = maxW; }
  const box = fs * 0.9, gapX = fs * 0.55, rowH = fs * 1.75;
  const blockW = box + gapX + tw, x0 = (W - blockW) / 2;
  const blockH = rowH * n;
  // 제목이 위에 있으면 그 아래, 아니면 가운데보다 조금 아래
  const y0 = clip.textPos === 'top' ? Math.max(H * 0.36, (H - blockH) / 2 + H * 0.06) : (H - blockH) / 2 + H * 0.04;
  const start = 0.45, step = Math.min(0.6, Math.max(0.28, (clip.duration - 1.2) / n));
  const color = clip.textColor || '#FFFFFF';
  // 뒤 판: 반투명 어둠 (실사·사진 위에서도 읽히게)
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  roundRect(x0 - fs * 0.7, y0 - fs * 0.45, blockW + fs * 1.4, blockH + fs * 0.6, fs * 0.35); ctx.fill();
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  items.forEach((t, i) => {
    const p = clamp((local - start - i * step) / 0.35, 0, 1);
    if (p <= 0) return;
    const e = 1 - Math.pow(1 - p, 3);
    const cy = y0 + rowH * i + rowH / 2 - fs * 0.15;
    ctx.save();
    ctx.globalAlpha *= e;
    ctx.translate((1 - e) * -fs * 0.6, 0);
    // 네모 칸
    ctx.lineWidth = Math.max(2, fs * 0.07); ctx.strokeStyle = rgba(color.startsWith('#') ? color : '#FFFFFF', 0.85);
    roundRect(x0, cy - box / 2, box, box, box * 0.18); ctx.stroke();
    // 체크 표시: 선이 그려지듯 (두 번째 획까지)
    const c = clamp((local - start - i * step - 0.15) / 0.3, 0, 1);
    if (c > 0) {
      const pts = [[x0 + box * 0.2, cy + box * 0.02], [x0 + box * 0.42, cy + box * 0.24], [x0 + box * 0.86, cy - box * 0.3]];
      const l1 = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), l2 = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
      let d = c * (l1 + l2);
      ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
      const k1 = Math.min(1, d / l1); ctx.lineTo(pts[0][0] + (pts[1][0] - pts[0][0]) * k1, pts[0][1] + (pts[1][1] - pts[0][1]) * k1);
      if (d > l1) { const k2 = (d - l1) / l2; ctx.lineTo(pts[1][0] + (pts[2][0] - pts[1][0]) * k2, pts[1][1] + (pts[2][1] - pts[1][1]) * k2); }
      ctx.lineWidth = fs * 0.13; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = clip.listColor || '#E8C27A'; ctx.stroke();
    }
    ctx.fillStyle = color; ctx.font = textFont(clip, fs);
    ctx.fillText(t, x0 + box + gapX, cy + fs * 0.04);
    ctx.restore();
  });
  ctx.restore();
}
function countUpText(text, p) {
  const e = 1 - Math.pow(1 - clamp(p, 0, 1), 3);
  return String(text).replace(/\d[\d,]*(\.\d+)?/g, m => {
    const n = parseFloat(m.replace(/,/g, '')); if (!isFinite(n)) return m;
    const v = Math.round(n * e);
    return m.includes(',') || v >= 1000 ? v.toLocaleString('en-US') : String(v);
  });
}
/* ---------- 홍보물용 화면: 📱 휴대폰 화면 틀 · 🃏 제품 카드 (브랜드 색 배경 위) ---------- */
function drawShowcase(clip, local, src, sw, sh, p, fcss) {
  const W = canvas.width, H = canvas.height, M = Math.min(W, H);
  drawTextBackground(clip.bgColor2 || clip.bgStyle !== 'gradient' ? clip : Object.assign({}, clip, { bgColor2: mixHex(clip.bgColor || '#2f4332', '#000000', 0.45) }), local);
  const enter = clamp(local / 0.45, 0, 1), ease = 1 - Math.pow(1 - enter, 3);
  const float = Math.sin(local * 1.6) * M * 0.006;
  ctx.save();
  if (clip.fit === 'phone') {
    const capTop = clip.textPos === 'top' && (clip.text || '').trim();
    const lines = capTop ? (clip.text || '').split('\n').length + ((clip.sub || '').trim() ? 1 : 0) : 0;
    const phH = (lines >= 3 ? 0.68 : lines === 2 ? 0.72 : capTop ? 0.76 : 0.8) - (H > W && H < W * 1.4 && capTop ? 0.1 : 0);   // 4:5 는 세로가 짧아 휴대폰을 조금 줄임
    const ph = Math.min(H * (H > W ? phH : (W > H * 1.2 && (clip.text || '').trim() ? 0.9 : capTop ? 0.74 : 0.88)), W * 0.9 / 0.49), pw = ph * 0.49, r = pw * 0.13, bez = pw * 0.035;
    const sideL = W > H * 1.2 && (clip.text || '').trim();
    const cx = sideL ? W * 0.72 : W / 2, cy = (sideL ? H * 0.5 : H * (H > W ? (capTop ? 0.97 - phH / 2 - 0.03 : 0.47) : (capTop ? 0.56 : 0.5))) + float + (1 - ease) * H * 0.08;
    ctx.translate(cx, cy); ctx.scale(0.9 + 0.1 * ease, 0.9 + 0.1 * ease); ctx.globalAlpha = ease;
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = M * 0.06; ctx.shadowOffsetY = M * 0.02;
    ctx.fillStyle = '#111317'; ctx.beginPath(); ctx.roundRect(-pw / 2, -ph / 2, pw, ph, r); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = Math.max(1, M * 0.003); ctx.stroke();
    const sx = -pw / 2 + bez, sy = -ph / 2 + bez, sW = pw - bez * 2, sH = ph - bez * 2;
    ctx.beginPath(); ctx.roundRect(sx, sy, sW, sH, r * 0.8); ctx.clip();
    const k = sW / sw, ih = sh * k;
    const e = easeInOut(clamp((p - 0.12) / 0.8, 0, 1));
    const room = Math.max(0, ih - sH);
    const off = clip.motion === 'scrollDown' ? room * e : clip.motion === 'scrollUp' ? room * (1 - e) : 0;
    ctx.filter = fcss;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(sx, sy, sW, sH);
    ctx.drawImage(src, sx, sy - off + (ih < sH ? (sH - ih) / 2 : 0), sW, ih);
    ctx.filter = 'none';
    // 카메라 구멍
    ctx.fillStyle = '#111317'; ctx.beginPath(); ctx.roundRect(-pw * 0.13, sy + bez * 0.6, pw * 0.26, bez * 1.6, bez); ctx.fill();
  } else {
    const box = Math.min(W, H) * 0.72, ar = sw / sh;
    let bw = ar >= 1 ? box : box * ar, bh = ar >= 1 ? box / ar : box;
    if (ar > 1.6) { bw = W * 0.84; bh = bw / ar; if (bh < H * 0.22) { bh = Math.min(H * 0.3, bh * 1.6); bw = bh * ar; if (bw > W * 0.92) { bw = W * 0.92; bh = bw / ar; } } }
    const pad = M * 0.035;
    const z = 0.94 + 0.06 * ease + 0.03 * easeInOut(p);
    const sideC = W > H * 1.2 && (clip.text || '').trim();
    const cx = sideC ? W * 0.7 : W / 2, cy = (sideC ? H * 0.5 : H * (H > W ? 0.44 : 0.47)) + float + (1 - ease) * H * 0.05;
    ctx.translate(cx, cy); ctx.scale(z, z); ctx.rotate((1 - ease) * -0.05); ctx.globalAlpha = ease;
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = M * 0.05; ctx.shadowOffsetY = M * 0.018;
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(-bw / 2 - pad, -bh / 2 - pad, bw + pad * 2, bh + pad * 2, M * 0.035); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, M * 0.02); ctx.clip();
    ctx.filter = fcss; ctx.drawImage(src, -bw / 2, -bh / 2, bw, bh); ctx.filter = 'none';
  }
  ctx.restore();
}
function motionAt(kind, p, amt) {
  const e = easeInOut(p) * 0.6 + p * 0.4;
  const k = amt > 0 ? amt : 0.14;   // 확대 정도(켄 번스: 0.03~0.05 면 느리고 부드럽게)
  switch (kind) {
    case 'zoomIn': return { z: 1 + k * e, x: 0, y: 0 };
    case 'zoomOut': return { z: 1 + k - k * e, x: 0, y: 0 };
    case 'panLeft': return { z: 1.14, x: 1 - 2 * e, y: 0 };
    case 'panRight': return { z: 1.14, x: -1 + 2 * e, y: 0 };
    case 'panUp': return { z: 1.14, x: 0, y: 1 - 2 * e };
    default: return { z: 1, x: 0, y: 0 };
  }
}
/** x, y: -1~1 (확대로 생긴 여유 공간 안에서 이동) */
function drawFit(src, sw, sh, fit, z, x, y, enh) {
  const W = canvas.width, H = canvas.height;
  const base = fit === 'contain' ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh);
  const dw = sw * base * z, dh = sh * base * z;
  // 이동 가능한 여유: 꽉 채우기면 화면 밖으로 넘친 부분 전체, 전체 보이기면 확대로 커진 만큼
  const exW = fit === 'contain' ? (dw - sw * base) / 2 : Math.min(Math.max(0, (dw - W) / 2), W * (z > 1.3 ? 10 : 0.22));
  const exH = fit === 'contain' ? (dh - sh * base) / 2 : Math.min(Math.max(0, (dh - H) / 2), H * (z > 1.3 ? 10 : 0.22));
  const dx = (W - dw) / 2 + x * exW, dy = (H - dh) / 2 + y * exH;
  if (enh && window.Enhancer) {
    const out = Enhancer.process(src, sw, sh, dw, dh, enh.m, enh.amount);
    if (out) { ctx.drawImage(out, dx, dy, dw, dh); return; }
  }
  ctx.drawImage(src, dx, dy, dw, dh);
}

function textFont(clip, size) {
  return `${fontWeight(clip.font)} ${size}px ${clip.font}, 'Noto Sans KR', sans-serif`;
}
function drawText(clip, local) {
  const W = canvas.width, H = canvas.height;
  // 가로 화면(16:9)에서 휴대폰·카드 그림이 있으면: 그림은 오른쪽, 글자는 왼쪽 (겹치지 않게)
  const side = clip.kind !== 'text' && ['phone', 'card'].includes(clip.fit) && W > H * 1.2;
  const TX = side ? W * 0.31 : W / 2, TW = side ? W * 0.52 : W;
  const scale = Math.min(W, H) / 1080;
  const anim = clip.textAnim;
  // 글자가 화면 밖으로 넘치거나 너무 많은 줄이 되지 않게 크기 자동 맞춤 (잘림 방지)
  let fs = Math.max(8, clip.fontSize * scale);
  const isCard = clip.kind === 'text';
  const maxLines = isCard ? 4 : 3, maxH = H * (isCard ? 0.72 : 0.36);
  for (let k = 0; k < 10; k++) {
    ctx.font = textFont(clip, fs);
    const n = (clip.text || '').trim() ? wrapText(clip.text, TW * 0.86).length : 0;
    ctx.font = textFont(clip, fs * 0.48);
    const ns = (clip.sub || '').trim() ? wrapText(clip.sub, TW * 0.8).length : 0;
    const h = n * fs * 1.3 + ns * fs * 0.48 * 1.45 + (clip.emoji ? fs * 1.3 : 0);
    if ((n <= maxLines && h <= maxH) || fs < 14 * scale) break;
    fs *= 0.88;
  }
  const subFs = fs * 0.48;
  const a = clamp(local / 0.55, 0, 1);
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let text = clip.text || '';
  if (anim === 'type') {
    const chars = [...text];
    const n = Math.floor(clamp(local / Math.max(0.6, Math.min(clip.duration * 0.5, chars.length * 0.07)), 0, 1) * chars.length);
    text = chars.slice(0, n).join('');
  }
  if (anim === 'words') {   // 리뷰·브이로그형: 말하는 속도로 한 단어씩(한 단어 약 0.28초, 장면 70% 안에 다 나옴)
    const ws = text.split(/(\s+)/);
    const nW = ws.filter(w => w.trim()).length;
    // 2.4.0: 목소리 구간(wordFrom~wordTo)이 있으면 그 사이에 글자 수 비율로 한 낱말씩(목소리를 따라감). 첫 낱말은 처음부터 보임(첫 1초 글)
    let k;
    if (clip.wordTo > (clip.wordFrom || 0)) {
      const wl = ws.filter(w => w.trim()).map(w => Math.max(1, w.replace(/[^0-9A-Za-z가-힣]/g, '').length)), tot = wl.reduce((a, b) => a + b, 0);
      const p = (local - (clip.wordFrom || 0)) / (clip.wordTo - (clip.wordFrom || 0)); let acc = 0; k = 1;
      for (let i = 0; i < wl.length; i++) { if (p >= acc / tot) k = i + 1; acc += wl[i]; }
      k = Math.min(nW, Math.max(1, k));
    } else k = Math.min(nW, Math.floor(local / Math.min(0.28, Math.max(0.12, clip.duration * 0.7 / Math.max(1, nW)))) + 1);
    let out = '';
    for (const w of ws) { if (w.trim()) { if (k-- <= 0) break; } out += w; }
    text = out.replace(/\s+$/, '');
  }
  ctx.font = textFont(clip, fs);
  const lines = text ? wrapText(text, TW * 0.86) : [];
  const fullLines = (anim === 'type' || anim === 'words') ? wrapText(clip.text || '', TW * 0.86) : lines;
  ctx.font = textFont(Object.assign({}, clip, { font: clip.kind === 'text' ? "'Noto Sans KR'" : clip.font }), subFs);
  const subLines = (clip.sub || '').trim() ? wrapText(clip.sub, TW * 0.8) : [];
  const lh = fs * 1.3, slh = subFs * 1.45, gap = subLines.length && fullLines.length ? fs * 0.35 : 0;
  const emH = clip.emoji ? fs * 1.3 : 0;
  const blockH = emH + fullLines.length * lh + gap + subLines.length * slh;
  // 세로 영상은 아래쪽이 앱 버튼·설명에 가려지므로 자막을 조금 올림 (안전 영역)
  const margin = clip.textPos === 'bottom' && H > W * 1.4 ? H * 0.2 : H * 0.08;
  let y0 = side ? (H - blockH) / 2 : clip.textPos === 'top' ? margin : clip.textPos === 'center' ? (H - blockH) / 2 : H - margin - blockH;
  if (clip.kind === 'media' && clip.textPos === 'bottom' && blockH > 0) captionTop = captionTop == null ? y0 : Math.min(captionTop, y0);

  if (anim === 'fade') ctx.globalAlpha *= easeOut(a);
  else if (anim === 'soft') ctx.globalAlpha *= easeInOut(clamp(Math.min(local / 0.2, (clip.duration - local) / 0.2), 0, 1));   // 0.2초 페이드로 들어오고 나감
  else if (anim === 'up') { ctx.globalAlpha *= easeOut(a); ctx.translate(0, (1 - easeOut(a)) * fs * 0.6); }
  else if (anim === 'pop') {
    const s = a >= 1 ? 1 : Math.max(0.01, easeOutBack(a));
    ctx.globalAlpha *= clamp(a * 3, 0, 1);
    const cy = y0 + blockH / 2;
    ctx.translate(TX, cy); ctx.scale(s, s); ctx.translate(-TX, -cy);
  }

  if (clip.textDim > 0 && blockH > 0) {   // 글자 많은 캡처 위 자막: 자막이 보이는 동안 뒤 화면을 함께 어둡게
    ctx.fillStyle = `rgba(0,0,0,${clip.textDim})`; ctx.fillRect(-W, -H, W * 3, H * 3);
  }
  if (clip.textBg && blockH > 0) {
    ctx.font = textFont(clip, fs);
    let mw = Math.max(0, ...fullLines.map(l => ctx.measureText(l).width));
    ctx.font = textFont(clip, subFs);
    mw = Math.max(mw, ...subLines.map(l => ctx.measureText(l).width));
    const pad = fs * 0.35;
    if (clip.textBgStyle === 'gradient' && !side) {
      // 사진 아래쪽 직선 그라데이션(투명 → 검정 85%) — 회색 상자보다 덜 싸 보이게 (총괄 12/7 견본)
      const gTop = Math.max(0, y0 - fs * 1.8), gBot = clip.textPos === 'top' ? Math.min(H, y0 + blockH + fs * 1.8) : H;
      const g = clip.textPos === 'top' ? ctx.createLinearGradient(0, gBot, 0, 0) : ctx.createLinearGradient(0, gTop, 0, H);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${clip.textBgAlpha || 0.85})`);
      ctx.fillStyle = g; ctx.fillRect(-W, clip.textPos === 'top' ? 0 : gTop, W * 3, clip.textPos === 'top' ? gBot : H - gTop + H);
    } else {
      ctx.fillStyle = `rgba(0,0,0,${clip.textBgAlpha || 0.55})`;
      roundRect(TX - mw / 2 - pad * 1.4, y0 - pad, mw + pad * 2.8, blockH + pad * 2, fs * 0.25);
      ctx.fill();
    }
  }
  const drawLines = (ls, size, lineH, startY, color, f) => {
    ctx.font = textFont(Object.assign({}, clip, f ? { font: f } : {}), size);
    ls.forEach((l, k) => {
      const y = startY + lineH * k + lineH / 2;
      if (!clip.textBg) {
        ctx.save();
        ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.14; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = size * 0.25;
        if (clip.kind !== 'text') ctx.strokeText(l, TX, y);
        ctx.restore();
      }
      ctx.fillStyle = color;
      ctx.fillText(l, TX, y);
    });
  };
  if (clip.emoji) {
    ctx.save();
    const b = anim === 'none' ? 0 : Math.sin(clamp(local / 0.6, 0, 1) * Math.PI) * fs * 0.15 + Math.sin(local * 2.4) * fs * 0.04;
    ctx.font = `${Math.round(fs * 1.05)}px 'Segoe UI Emoji','Apple Color Emoji','Noto Color Emoji',sans-serif`;
    ctx.fillText(clip.emoji, TX, y0 + emH / 2 - b);
    ctx.restore();
  }
  drawLines(lines, fs, lh, y0 + emH, clip.textColor);
  if (subLines.length) {
    ctx.globalAlpha *= anim === 'none' ? 1 : clamp((local - 0.25) / 0.5, 0, 1);
    drawLines(subLines, subFs, slh, y0 + emH + fullLines.length * lh + gap, clip.textColor, clip.kind === 'text' ? "'Noto Sans KR'" : null);
  }
  ctx.restore();
}
function wrapText(text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    if (!para.trim()) { if (para === '') out.push(''); continue; }
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      const test = line + word;
      if (ctx.measureText(test).width <= maxW) { line = test; continue; }
      if (line.trim()) { out.push(line.trim()); line = ''; }
      const w = word.trimStart();
      if (ctx.measureText(w).width <= maxW) { line = w; continue; }
      for (const ch of w) {
        if (ctx.measureText(line + ch).width > maxW && line) { out.push(line); line = ''; }
        line += ch;
      }
    }
    if (line.trim()) out.push(line.trim());
  }
  return out;
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function drawLogo() {
  const m = mediaById(S.logoId);
  if (!m || !m.el) return;
  const W = canvas.width, H = canvas.height;
  const w = W * S.logoSize, h = w * m.h / m.w, pad = Math.min(W, H) * 0.035;
  const x = S.logoPos.includes('l') ? pad : W - pad - w;
  const y = S.logoPos.includes('t') ? pad : H - pad - h;
  ctx.save(); ctx.globalAlpha = 0.92; ctx.drawImage(m.el, x, y, w, h); ctx.restore();
}
/** 캔버스에 쓸 글자를 미리 불러오기 (한글 글꼴은 글자 묶음별로 나뉘어 있음) */
function preloadText() {
  if (!document.fonts) return Promise.resolve();
  const jobs = [];
  if (state.subs.length) { const st = Object.assign({ font: "'Noto Sans KR'" }, S.sub || {}); jobs.push(document.fonts.load(`${fontWeight(st.font)} 40px ${st.font}`, state.subs.map(x => x.text).join(''))); }
  for (const c of state.clips) {
    const s = (c.text || '') + (c.sub || '');
    if (!s.trim()) continue;
    jobs.push(document.fonts.load(textFont(c, 40), s));
    if (c.sub) jobs.push(document.fonts.load(textFont(Object.assign({}, c, { font: "'Noto Sans KR'" }), 40), c.sub));
  }
  return Promise.all(jobs).catch(() => {});
}

/* ------------------------------------------------------------------ 미리보기 재생 */
function syncVideos(t) {
  const lay = layout();
  if (!lay.length) return;
  const i = indexAt(t, lay), L = lay[i];
  const local = t - L.start;
  const prev = local < transLen(L.clip, i) ? lay[i - 1].clip : null;
  for (const { clip } of lay) {
    if (!isVideoClip(clip)) continue;
    const v = getClipVideo(clip);
    const myLocal = clip === L.clip ? local : 0;
    const vol = clip.reverse ? 0 : clip.volume * clipFade(clip, myLocal); // 역재생 소리는 미리보기에서 끔
    if (clip._gain) clip._gain.gain.value = vol; else v.volume = clamp(vol, 0, 1);
    const sp = clipSpeed(clip);
    if (!clip.reverse && Math.abs(v.playbackRate - sp) > 0.001) { v.playbackRate = sp; v.preservesPitch = true; }
    if (clip === L.clip) {
      const want = srcTime(clip, clamp(local, 0, clip.duration));
      const nearEnd = local >= clip.duration - 0.06 || (v.duration && want >= v.duration - 0.06);
      if (clip.reverse) { // 거꾸로는 한 장면씩 넘겨서 보여 줌
        if (!v.paused) v.pause();
        if (!v.seeking && Math.abs(v.currentTime - want) > 0.03) v.currentTime = want;
      } else if (state.playing && !nearEnd) {
        if (v.paused) {
          if (Math.abs(v.currentTime - want) > 0.12) v.currentTime = want;
          v.play().catch(() => {});
        } else if (!v.seeking && Math.abs(v.currentTime - want) > 1.5 * sp) v.currentTime = want;
      } else {
        if (!v.paused) v.pause();
        if (!v.seeking && Math.abs(v.currentTime - want) > 0.04) v.currentTime = want;
      }
    } else if (clip === prev) {
      const md = clipMedia(clip).duration;
      const want = Math.min(srcTime(clip, clip.duration + local), md - 0.05);
      if (state.playing && want < md - 0.08 && !clip.reverse) {
        if (v.paused) { if (Math.abs(v.currentTime - want) > 0.12) v.currentTime = want; v.play().catch(() => {}); }
        else if (!v.seeking && Math.abs(v.currentTime - want) > 0.45) v.currentTime = want;
      } else {
        if (!v.paused) v.pause();
        if (!v.seeking && Math.abs(v.currentTime - want) > 0.04) v.currentTime = want;
      }
    } else {
      if (!v.paused) v.pause();
      const first = srcTime(clip, 0);
      if (!v.seeking && Math.abs(v.currentTime - first) > 0.1) v.currentTime = first;
    }
  }
}
let playStartWall = 0, playStartT = 0, rafId = 0, renderQueued = false;
function frame() {
  syncVideos(state.time);
  if (window.syncOverlayVideos) syncOverlayVideos(state.time);
  render(state.time);
  hooks.onTime();
}
function requestRender() {
  if (state.playing || renderQueued || state.busy) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; if (!state.busy) frame(); });
}
function play() {
  if (!state.clips.length || state.playing || state.busy) return;
  ensureAudio();
  state.clips.forEach(c => isVideoClip(c) && getClipVideo(c));
  if (state.time >= totalDuration() - 0.02) state.time = 0;
  state.playing = true;
  playStartWall = performance.now(); playStartT = state.time;
  startBgm(state.time);
  startVoices(state.time);
  hooks.onPlayState();
  loop();
}
function pause() {
  if (!state.playing) return;
  state.playing = false;
  cancelAnimationFrame(rafId);
  stopBgm();
  stopVoices();
  state.clips.forEach(c => c._video && c._video.pause());
  hooks.onPlayState();
  requestRender();
}
function loop() {
  const total = totalDuration();
  let t = playStartT + (performance.now() - playStartWall) / 1000;
  // 지금 장면이 동영상이면 그 영상의 실제 재생 위치를 시계로 삼음
  // (느린 PC·큰 영상에서 영상이 늦게 따라올 때 억지로 되감아 화면이 멈춰 보이던 문제 방지)
  const lay = layout();
  if (lay.length) {
    const i = indexAt(clamp(t, 0, total - 1e-3), lay), L = lay[i];
    if (isVideoClip(L.clip) && L.clip._video && !L.clip.reverse) {
      const v = L.clip._video;
      const local = t - L.start;
      if (local > transLen(L.clip, i) + 0.15 && local < L.clip.duration - 0.15) {
        if (!v.paused && !v.seeking && v.readyState >= 3) {
          const vt = L.start + (v.currentTime - L.clip.trimStart) / clipSpeed(L.clip);
          const drift = Math.abs(vt - t);
          if (drift > 0.04 && drift < 2) {
            playStartT = vt; playStartWall = performance.now(); t = vt;
            if (drift > 0.3) { startBgm(t); startVoices(t); } // 음악도 다시 맞춤
          }
        } else if (v.readyState < 3 || v.seeking) {
          // 영상이 데이터를 기다리는 중이면 시계도 잠깐 멈춤 (화면과 시간이 어긋나지 않게)
          playStartT = state.time; playStartWall = performance.now(); t = state.time;
        }
      }
    }
  }
  if (t >= total) { state.time = total; frame(); pause(); return; }
  state.time = t;
  frame();
  rafId = requestAnimationFrame(loop);
}
function seekTo(t) {
  const was = state.playing;
  if (was) pause();
  state.time = clamp(t, 0, totalDuration());
  requestRender();
  hooks.onTime();
  if (was) play();
}

/* ------------------------------------------------------------------ 실행 취소 / 다시 실행 */
const hist = { undo: [], redo: [], last: null, timer: 0 };
function snapshot() {
  return JSON.stringify({ clips: state.clips.map(stripClip), subs: state.subs, overlays: state.overlays.map(stripClip), sfx: state.sfx, settings: S, selectedId: state.selectedId });
}
function commit(debounceMs = 0) {
  clearTimeout(hist.timer);
  const run = () => {
    const now = snapshot();
    if (hist.last !== null && now !== hist.last) {
      hist.undo.push(hist.last);
      if (hist.undo.length > 80) hist.undo.shift();
      hist.redo = [];
    }
    hist.last = now;
    hooks.onHistory();
  };
  if (debounceMs) hist.timer = setTimeout(run, debounceMs); else run();
}
function restore(json) {
  const data = JSON.parse(json);
  const old = new Map(state.clips.map(c => [c.id, c]));
  state.clips = data.clips.filter(c => c.kind === 'text' || mediaById(c.mediaId)).map(c => {
    const prev = old.get(c.id);
    if (prev && prev.mediaId === c.mediaId) { c._video = prev._video; c._gain = prev._gain; old.delete(c.id); }
    return c;
  });
  state.clips.forEach(c => { if (c.voiceId && !mediaById(c.voiceId)) c.voiceId = ''; });
  old.forEach(disposeClip);
  const keepBgm = mediaById(data.settings.bgmId) ? data.settings.bgmId : '';
  const keepLogo = mediaById(data.settings.logoId) ? data.settings.logoId : '';
  Object.assign(S, data.settings, { bgmId: keepBgm, logoId: keepLogo });
  state.subs = data.subs || [];
  state.sfx = (data.sfx || []).filter(x => mediaById(x.mediaId));
  const oldOv = new Map(state.overlays.map(o => [o.id, o]));
  state.overlays = (data.overlays || []).filter(o => !o.mediaId || mediaById(o.mediaId)).map(o => { const p = oldOv.get(o.id); if (p && p._video && p.mediaId === o.mediaId) { o._video = p._video; oldOv.delete(o.id); } return o; });
  oldOv.forEach(o => window.disposeOverlay && disposeOverlay(o));
  state.selectedId = clipById(data.selectedId) ? data.selectedId : null;
  state.time = Math.min(state.time, totalDuration());
}
function undo() {
  commit();
  if (!hist.undo.length) return false;
  pause();
  hist.redo.push(hist.last);
  hist.last = hist.undo.pop();
  restore(hist.last);
  hooks.onHistory();
  return true;
}
function redo() {
  if (!hist.redo.length) return false;
  pause();
  hist.undo.push(hist.last);
  hist.last = hist.redo.pop();
  restore(hist.last);
  hooks.onHistory();
  return true;
}
