/* 영상뚝딱 — 음악 칸: 내장 합성기 (2026-12-17)
 *
 * FluidSynth·사운드폰트가 없는 PC에서도 반주가 나오도록, 모든 소리를 코드로 직접 만듭니다.
 * 녹음된 남의 소리·샘플을 하나도 쓰지 않습니다(사인파·톱니파·잡음·FM 합성만). 그래서 출처 걱정이 없습니다.
 * 입력은 song.js arrange() 의 악기별 음표(MIDI 로 쓰는 것과 같은 음표). 출력은 44.1kHz 스테레오 Float32.
 */
'use strict';
const SR = 44100;
const hz = n => 440 * Math.pow(2, (n - 69) / 12);

// 같은 씨앗이면 같은 소리(잡음도 재현 가능하게)
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1; }

function bus(sec) { const n = Math.ceil(sec * SR); return { L: new Float32Array(n), R: new Float32Array(n), S: new Float32Array(n) }; }
function put(B, t, buf, g, pan, send) {
  const i0 = Math.round(t * SR), l = g * Math.cos((pan + 1) * Math.PI / 4), r = g * Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < buf.length; i++) {
    const q = i0 + i; if (q < 0 || q >= B.L.length) continue;
    B.L[q] += buf[i] * l; B.R[q] += buf[i] * r; if (send) B.S[q] += buf[i] * g * send;
  }
}
const env = (i, n, a, rel) => { const t = i / SR, dur = n / SR; return Math.min(1, t / a) * Math.min(1, (dur - t) / rel); };

// 악기들 -----------------------------------------------------------------
const INST = {
  // 마림바 비슷한 FM(1:4 비율, 빨리 사라지는 쇳소리 + 나무 몸통)
  marimba(n, d, v) {
    const f = hz(n), len = Math.round(Math.min(d + 0.6, 1.6) * SR), o = new Float32Array(len);
    for (let i = 0; i < len; i++) { const t = i / SR, idx = 2.2 * Math.exp(-t * 28); o[i] = Math.sin(2 * Math.PI * f * t + idx * Math.sin(2 * Math.PI * f * 4 * t)) * Math.exp(-t * 4.2) * env(i, len, 0.002, 0.05); }
    return o;
  },
  // 피아노 비슷한 소리: 배음 6개, 높은 배음일수록 빨리 사라짐, 살짝 어긋난 두 줄
  piano(n, d, v) {
    const f = hz(n), len = Math.round((d + 0.35) * SR), o = new Float32Array(len), H = [1, .55, .32, .18, .1, .06];
    for (let i = 0; i < len; i++) {
      const t = i / SR; let s = 0;
      H.forEach((a, k) => { const ff = f * (k + 1) * (1 + 0.0004 * k * k); s += a * Math.exp(-t * (2.2 + k * 1.6)) * (Math.sin(2 * Math.PI * ff * t) + 0.6 * Math.sin(2 * Math.PI * ff * 1.0012 * t)); });
      o[i] = s * 0.42 * env(i, len, 0.003, 0.12) * (t > d ? Math.exp(-(t - d) * 14) : 1);
    }
    return o;
  },
  // 베이스: 사인 + 약한 2배음, 손가락 튕김처럼 앞이 또렷
  bass(n, d, v) {
    const f = hz(n), len = Math.round((d + 0.08) * SR), o = new Float32Array(len);
    for (let i = 0; i < len; i++) { const t = i / SR; o[i] = (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 9) + 0.12 * Math.sin(6 * Math.PI * f * t) * Math.exp(-t * 20)) * Math.exp(-t * 1.3) * env(i, len, 0.004, 0.06); }
    return o;
  },
  // 패드: 어긋난 톱니파 3개를 부드럽게 거른 것(뒤에 깔리는 바닥)
  pad(n, d, v) {
    const f = hz(n), len = Math.round((d + 0.3) * SR), o = new Float32Array(len); let y = 0; const ph = [0, 0, 0], det = [1, 1.004, 0.996];
    const a = 1 - Math.exp(-2 * Math.PI * 1400 / SR);
    for (let i = 0; i < len; i++) {
      let s = 0; for (let k = 0; k < 3; k++) { ph[k] = (ph[k] + f * det[k] / SR) % 1; s += 2 * ph[k] - 1; }
      y += a * (s / 3 - y); o[i] = y * env(i, len, 0.25, 0.3);
    }
    return o;
  },
};
const DRUM = {
  36(r) { const len = Math.round(0.4 * SR), o = new Float32Array(len); let ph = 0; for (let i = 0; i < len; i++) { const t = i / SR, f = 48 + 110 * Math.exp(-t * 32); ph += f / SR; o[i] = Math.sin(2 * Math.PI * ph) * Math.exp(-t * 7) + (i < 60 ? r() * 0.3 * (1 - i / 60) : 0); } return o; },
  38(r) { const len = Math.round(0.22 * SR), o = new Float32Array(len); let y = 0; for (let i = 0; i < len; i++) { const t = i / SR, x = r(); y = x - 0.6 * y; o[i] = (0.75 * y * Math.exp(-t * 20) + 0.5 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 30)); } return o; },
  39(r) { const len = Math.round(0.18 * SR), o = new Float32Array(len); for (let i = 0; i < len; i++) { const t = i / SR, burst = [0, 0.011, 0.022].reduce((s, b) => s + (t >= b ? Math.exp(-(t - b) * (b < 0.02 ? 90 : 18)) : 0), 0); o[i] = r() * burst * 0.45; } return o; },
  42(r) { const len = Math.round(0.06 * SR), o = new Float32Array(len); let p = 0; for (let i = 0; i < len; i++) { const x = r(), h = x - p; p = x; o[i] = h * Math.exp(-i / SR * 90) * 0.28; } return o; },
  49(r) { const len = Math.round(1.6 * SR), o = new Float32Array(len); let p = 0; for (let i = 0; i < len; i++) { const x = r(), h = x - p; p = x; o[i] = h * Math.exp(-i / SR * 2.6) * 0.2; } return o; },
};
const PROG = { 0: 'piano', 12: 'marimba', 33: 'bass', 89: 'pad' };
const MIX = { 0: [0.34, 0.25, 0.18], 12: [0.42, -0.15, 0.22], 33: [0.62, 0, 0], 89: [0.07, 0, 0.35], 9: [0.62, 0, 0.06] }; // [크기, 좌우, 울림]

// 짧은 방 울림(슈뢰더: 빗살 4 + 전역통과 2)
function reverb(x) {
  const n = x.length, out = new Float32Array(n), combs = [1557, 1617, 1491, 1422], aps = [225, 556];
  combs.forEach((D, k) => { const buf = new Float32Array(D); let j = 0, lp = 0; for (let i = 0; i < n; i++) { const y = buf[j]; lp = y * 0.8 + lp * 0.2; buf[j] = x[i] + lp * 0.78; out[i] += y * 0.25; j = (j + 1) % D; } });
  aps.forEach(D => { const buf = new Float32Array(D); let j = 0; for (let i = 0; i < n; i++) { const b = buf[j], y = -out[i] + b; buf[j] = out[i] + b * 0.5; out[i] = y; j = (j + 1) % D; } });
  return out;
}

// tracks → { L, R } (끝 꼬리 tail 초 포함)
function render(tracks, sec, { seed = 7, tail = 0.8 } = {}) {
  const B = bus(sec + tail), r = rng(seed);
  for (const tr of tracks) {
    const [g, pan, send] = MIX[tr.ch === 9 ? 9 : tr.prog] || [0.3, 0, 0.1];
    for (const x of tr.notes) {
      const vel = x.v / 127, hum = 1 + r() * 0.04;
      if (tr.ch === 9) { const f = DRUM[x.n]; if (f) put(B, x.t, f(r), g * vel * hum, x.n === 42 ? 0.3 : x.n === 39 ? -0.2 : 0, send); continue; }
      const f = INST[PROG[tr.prog] || 'piano'];
      put(B, x.t + r() * 0.004, f(x.n, x.d, vel), g * vel * hum, pan, send);
    }
  }
  const wet = reverb(B.S);
  for (let i = 0; i < B.L.length; i++) { B.L[i] += wet[i]; B.R[i] += wet[i] * 0.96; }
  // 부드러운 천장(넘침 막기)
  let pk = 0; for (let i = 0; i < B.L.length; i++) pk = Math.max(pk, Math.abs(B.L[i]), Math.abs(B.R[i]));
  const k = pk > 0.89 ? 0.89 / pk : 1;
  for (let i = 0; i < B.L.length; i++) { B.L[i] *= k; B.R[i] *= k; }
  return { L: B.L, R: B.R };
}

function wav16({ L, R }) {
  const n = L.length, b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(L[i] * 32767))), 44 + i * 4); b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(R[i] * 32767))), 46 + i * 4); }
  return b;
}

module.exports = { SR, render, wav16 };
