/* 영상뚝딱 — 음악 칸: 곡 악보(JSON) 읽기 · 박자 계산 · MIDI 만들기 (2026-12-17)
 *
 * 곡은 전부 우리가 직접 쓴 것만 씁니다. 남의 곡·샘플을 자르거나 흉내 내지 않습니다.
 * 악보 JSON 예시는 studio/cm/에코레버-15초.json, 쓰는 법은 tools/ttuk-cm.js 머리말.
 *
 * 이 파일은 소리를 만들지 않습니다(순수 함수만). 소리는 synth.js(내장 합성) 또는 FluidSynth 가 만듭니다.
 */
'use strict';

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// "C4" "F#3" "Bb2" → MIDI 번호(C4 = 60)
function midi(name) {
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(name).trim());
  if (!m) throw new Error('음 이름을 못 읽음: ' + name);
  return 12 * (+m[3] + 1) + NOTE[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

// 코드 이름 → 근음(0~11)과 구성음(근음 기준 반음 수). C Am F G7 Dm7 Fmaj7 Gsus4 Bb C/E 정도만.
function chord(name) {
  const m = /^([A-G])([#b]?)(maj7|m7|m|7|sus4|sus2|add9|6)?(?:\/([A-G][#b]?))?$/.exec(String(name).trim());
  if (!m) throw new Error('코드 이름을 못 읽음: ' + name);
  const root = (NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  const iv = { maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], m: [0, 3, 7], 7: [0, 4, 7, 10], sus4: [0, 5, 7], sus2: [0, 2, 7], add9: [0, 4, 7, 14], 6: [0, 4, 7, 9] }[m[3]] || [0, 4, 7];
  let bass = root;
  if (m[4]) bass = (NOTE[m[4][0]] + (m[4][1] === '#' ? 1 : m[4][1] === 'b' ? -1 : 0) + 12) % 12;
  return { root, iv, bass };
}

// 멜로디 한 마디: "E5/1 G5/.5 r/.5 A5/2" → [{n, beat, len}] (beat 은 마디 안 위치, 0부터)
function parseBar(s) {
  let at = 0; const out = [];
  for (const tok of String(s || '').trim().split(/\s+/).filter(Boolean)) {
    const [n, l] = tok.split('/'); const len = +(l || 1);
    if (!(len > 0)) throw new Error('길이를 못 읽음: ' + tok);
    if (n !== 'r' && n !== '_') out.push({ n: midi(n), beat: at, len });
    at += len;
  }
  return { notes: out, beats: at };
}

// 악보 검사 + 시간표 만들기. 반환: { bpm, beatSec, bars, beatsPerBar, total, chords, melody, lines, bad[] }
function plan(song) {
  const bad = [];
  const bpm = +song.bpm, [bpb, unit] = String(song.meter || '4/4').split('/').map(Number);
  if (!(bpm >= 60 && bpm <= 180)) bad.push('bpm 은 60~180');
  if (!(bpb >= 2 && bpb <= 7) || unit !== 4) bad.push('박자는 2/4~7/4 만');
  const chords = song.chords || [], bars = chords.length;
  if (!bars) bad.push('chords(마디마다 코드 하나)가 없음');
  const beatSec = 60 / bpm, barSec = beatSec * bpb, total = bars * barSec;
  const melody = [];
  (song.melody || []).forEach((b, i) => {
    if (i >= bars) { bad.push(`멜로디 ${i + 1}마디가 코드보다 많음`); return; }
    const p = parseBar(b);
    if (p.beats && Math.abs(p.beats - bpb) > 1e-6) bad.push(`멜로디 ${i + 1}마디 박자 합 ${p.beats} ≠ ${bpb}`);
    p.notes.forEach(x => melody.push({ n: x.n, t: (i * bpb + x.beat) * beatSec, d: x.len * beatSec }));
  });
  chords.forEach((c, i) => { try { chord(c); } catch (e) { bad.push(`${i + 1}마디 ${e.message}`); } });
  const lines = (song.lyrics || []).map((l, i) => {
    const t = ((l.bar - 1) * bpb + ((l.beat || 1) - 1)) * beatSec, d = (l.beats || bpb) * beatSec;
    if (!l.text) bad.push(`가사 ${i + 1}줄 글이 없음`);
    if (t < 0 || t + d > total + 1e-6) bad.push(`가사 ${i + 1}줄이 곡 밖으로 나감`);
    return { i, text: l.text, say: l.say || l.text, t, d };
  });
  lines.forEach((l, i) => { if (i && l.t < lines[i - 1].t + lines[i - 1].d - 1e-6) bad.push(`가사 ${i}·${i + 1}줄 칸이 겹침`); });
  if (song.maxSec && total > song.maxSec + 0.05) bad.push(`곡 길이 ${total.toFixed(2)}초 > ${song.maxSec}초`);
  return { bpm, beatSec, barSec, bars, beatsPerBar: bpb, total, chords: chords.map(chord), melody, lines, bad };
}

// 반주 편곡: 코드·멜로디에서 악기별 음표를 만듦(MIDI 와 내장 합성이 같은 음표를 씀)
// 반환: [{ ch, prog, name, notes:[{n,t,d,v}] }]  ch 9 = 드럼(GM 번호)
function arrange(song, P) {
  const st = Object.assign({ drums: true, bass: true, keys: true, pad: true, melody: true }, song.style || {});
  const B = P.beatSec, bpb = P.beatsPerBar, last = P.bars - 1;
  const tr = {
    melody: { ch: 0, prog: song.melodyProgram ?? 12, name: '멜로디(마림바)', notes: [] },
    keys: { ch: 1, prog: 0, name: '피아노', notes: [] },
    bass: { ch: 2, prog: 33, name: '베이스', notes: [] },
    pad: { ch: 3, prog: 89, name: '패드', notes: [] },
    drums: { ch: 9, prog: 0, name: '드럼', notes: [] },
  };
  const voice = (c, lo) => c.iv.map(x => { let m = c.root + x; while (m < lo) m += 12; while (m >= lo + 12) m -= 12; return m; }).sort((a, b) => a - b);
  P.chords.forEach((c, b) => {
    const t0 = b * P.barSec, end = b === last;
    const v = voice(c, 55), r = 36 + ((c.bass - 0 + 12) % 12) + (c.bass > 7 ? -12 : 0) + 12;
    if (st.pad) v.forEach(n => tr.pad.notes.push({ n, t: t0, d: P.barSec * (end ? 1 : 0.98), v: 52 }));
    if (st.keys) {
      if (end) v.forEach(n => tr.keys.notes.push({ n: n + 12, t: t0, d: P.barSec, v: 92 }));
      else for (const q of [0.5, 1.5, 2.5, 3.5].filter(q => q < bpb)) v.forEach(n => tr.keys.notes.push({ n: n + 12, t: t0 + q * B, d: 0.4 * B, v: q === 0.5 ? 84 : 72 }));
    }
    if (st.bass) {
      if (end) tr.bass.notes.push({ n: r, t: t0, d: 2 * B, v: 100 });
      else [[0, 0, 0.9], [1.5, 0, 0.45], [2, 7, 0.9], [3.5, 12, 0.4]].filter(x => x[0] < bpb).forEach(([q, up, l]) => tr.bass.notes.push({ n: r + up, t: t0 + q * B, d: l * B, v: q % 1 ? 82 : 100 }));
    }
    if (st.drums) {
      const D = tr.drums.notes, hit = (n, q, v, d = 0.25) => D.push({ n, t: t0 + q * B, d: d * B, v });
      if (b === 0) hit(49, 0, 100, 2);
      if (end) { hit(36, 0, 120); hit(49, 0, 110, 4); return; }
      for (let q = 0; q < bpb; q++) {
        hit(36, q, q === 0 ? 118 : 104);                 // 네 박 킥(신나게)
        if (q % 2) { hit(38, q, 100); hit(39, q, 70); }  // 2·4박 스네어+손뼉
        hit(42, q + 0.5, 64);                            // 엇박 하이햇
        hit(42, q, 40);
      }
      if (b % 2 === 1) { hit(38, bpb - 0.5, 70); hit(38, bpb - 0.25, 84); } // 두 마디마다 짧은 채움
    }
  });
  if (st.melody) P.melody.forEach(m => tr.melody.notes.push({ n: m.n, t: m.t, d: m.d * 0.9, v: 96 }));
  return Object.values(tr).filter(x => x.notes.length);
}

/* ---- MIDI 파일(형식 1) 쓰기: 외부 라이브러리 없이 ---- */
function vlq(n) { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; }
function midiFile(tracks, bpm, bpb = 4) {
  const PPQ = 480, tick = s => Math.round(s / (60 / bpm) * PPQ);
  const chunk = (id, data) => Buffer.concat([Buffer.from(id, 'latin1'), Buffer.from([data.length >>> 24, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255]), Buffer.from(data)]);
  const usq = Math.round(60e6 / bpm);
  const tempo = [0, 0xff, 0x51, 3, usq >> 16, (usq >> 8) & 255, usq & 255, 0, 0xff, 0x58, 4, bpb, 2, 24, 8, 0, 0xff, 0x2f, 0];
  const body = tracks.map(tr => {
    const ev = [];
    tr.notes.forEach(x => { ev.push([tick(x.t), 1, x.n, x.v]); ev.push([tick(x.t + x.d), 0, x.n, 0]); });
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const name = Buffer.from(tr.name, 'utf8');
    const d = [0, 0xff, 0x03, ...vlq(name.length), ...name];
    if (tr.ch !== 9) d.push(0, 0xc0 | tr.ch, tr.prog);
    let now = 0;
    ev.forEach(([t, on, n, v]) => { d.push(...vlq(t - now), (on ? 0x90 : 0x80) | tr.ch, n, on ? Math.max(1, Math.min(127, v)) : 0); now = t; });
    d.push(0, 0xff, 0x2f, 0);
    return chunk('MTrk', d);
  });
  const head = chunk('MThd', [0, 1, 0, tracks.length + 1, PPQ >> 8, PPQ & 255]);
  return Buffer.concat([head, chunk('MTrk', tempo), ...body]);
}

// 공개 글 금지어(에코레버 규칙) — 가사·자막에 들어가면 막음
// 지마당: 등록 전 '신문'·'창간' 금지(G-02). 모든 광고: 건강·의료 효능 문구 금지(Supertonic 3 사용권 '의료 조언 금지', 총괄 12/18).
const BANNED = [/\d[\d,]*\s*원/, /가격|할인|무료|최저/, /무지/, /배송/, /생분해|썩는|천연/, /샘플/, /100\s*%/, /즉시|오늘만|한정/,
  /신문|창간/, /효능|효과|치료|예방|면역|다이어트|살 ?빠|건강에 좋|몸에 좋|피부에 좋/];
function lyricProblems(song) {
  const bad = [];
  (song.lyrics || []).forEach((l, i) => {
    const s = `${l.text || ''} ${l.say || ''}`;
    BANNED.forEach(re => { if (re.test(s)) bad.push(`가사 ${i + 1}줄 금지 표현: ${s.match(re)[0]}`); });
    if (/친환경/.test(s) && !/(면|황마|성적서)/.test(s)) bad.push(`가사 ${i + 1}줄 '친환경' 단독`);
  });
  return bad;
}

module.exports = { midi, chord, parseBar, plan, arrange, midiFile, lyricProblems };
