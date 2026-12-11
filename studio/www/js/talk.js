/* 영상뚝딱 2.4.0 — 사람처럼 읽기 (2026-12-11, 총괄 12/7 지시 ①)
 * 지마당 쇼츠의 읽는 글 변환(gmadang promo/shorts/pron.cjs·pron.json, 12/5~12/6)을 앱과 도구가 같이 쓰도록 옮겼습니다.
 * 화면 자막은 그대로 두고 '읽는 글'에만 씁니다.
 *   Talk.convert(글)  발음대로 읽기: 사전 낱말 → 숫자·단위를 말로 → 낱말 안 자음동화(비음화·유음화) → 낱말 사이 된소리(할 수→할 쑤)
 *   Talk.toTalk(글)   기사체를 말투로: '~했다'→'~했어요', '~이다'→'~이에요', '~한다'→'~해요' …
 *   Talk.ssml(글)     윈도우 목소리(Heami)용 SSML: 어절 2~3개 묶음마다 낮게 시작해 올라감, 끝 낱말만 내려 닫음,
 *                     묶음 끝 음절 늘임, 쉼표 0.2초·문장 끝 0.4초 쉼
 * 브라우저(window.Talk)와 node(require) 둘 다에서 씁니다.
 */
(function (root) {
  'use strict';
  const D = {
    words: {
      '같이': '가치', '굳이': '구지', '해돋이': '해도지', '신라': '실라', '맛있는': '마신는', '맛있게': '마싣께', '멋있는': '머신는',
      '국민': '궁민', '독립': '동닙', '협력': '혐녁', '대통령': '대통녕', '의견란': '의견난', '생산량': '생산냥',
      '종로구': '종노구', '종로': '종노', '중랑구': '중낭구', '중랑': '중낭', '관악구': '과낙꾸', '관악': '과낙', '성북구': '성북꾸', '강북구': '강북꾸', '동작구': '동작꾸',
      '신림': '실림', '선릉': '설릉', '왕십리': '왕심니', '청량리': '청냥니', '광한루': '광할루', '난로': '날로',
      '지마당.com': '지마당 닷컴', 'www.gmadang.com': '지마당 닷컴', 'gmadang.com': '지마당 닷컴', 'ecolever.co.kr': '에코레버 점 씨오 점 케이알',
      'ECOLEVER': '에코레버', 'ECO': '에코', 'FITI': '피티', 'AI': '에이아이', 'ESG': '이에스지', 'RE100': '알이 백', 'CBAM': '씨뱀', 'kWh': '킬로와트시',
      '동대문구': '동대문 구', '지마당': '지 마당', '서울윈터페스티벌': '서울 윈터 페스티벌', '윈터페스티벌': '윈터 페스티벌',
      '황마로': '황마로', '면·황마': '면, 황마', '1칼라': '원 칼라', '2칼라': '투 칼라',
    },
    native: ['곳', '명', '개', '시', '살', '가지', '번째', '군데', '벌', '켤레', '마리', '대', '채', '잔', '권', '장', '통', '줄', '편'],
    units: { '℃': ' 도', '°C': ' 도', 'mm': ' 밀리미터', 'cm': ' 센티미터', 'km': ' 킬로미터', 'm': ' 미터', 'kg': ' 킬로그램', 'g': ' 그램', '%': ' 퍼센트', '㎡': ' 제곱미터', '원': '원', '만원': '만 원', '억원': '억 원' },
  };
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const SINO = ['', '일', '이', '삼', '사', '오', '육', '칠', '팔', '구'];
  function sino(n) {
    n = +n; if (n === 0) return '영'; let out = '';
    for (const [v, w] of [[100000000, '억'], [10000, '만'], [1000, '천'], [100, '백'], [10, '십']]) {
      const q = Math.floor(n / v); if (q) { out += (v >= 10000 ? sino(q) : (q === 1 ? '' : SINO[q])) + w; n %= v; }
    }
    return out + SINO[n];
  }
  const NATU = ['', '한', '두', '세', '네', '다섯', '여섯', '일곱', '여덟', '아홉'], NATT = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
  function native(n) { n = +n; if (n >= 100 || n === 0) return sino(n); if (n === 20) return '스무'; return NATT[Math.floor(n / 10)] + NATU[n % 10]; }
  function numbers(t) {
    const nat = D.native.slice().sort((a, b) => b.length - a.length).map(esc).join('|');
    t = t.replace(/(\d),(?=\d{3})/g, '$1');                                                     // 1,000 → 1000
    t = t.replace(/(\d)\s*[×x]\s*(?=\d)/g, '$1 곱하기 ');                                        // 40×37 → 40 곱하기 37
    t = t.replace(/(\d+)\.(\d+)/g, (m, a, b) => sino(a) + ' 점 ' + b.split('').map(c => c === '0' ? '영' : SINO[+c]).join(''));
    t = t.replace(/(영하\s*|-)(\d+)\s*(℃|°C)/g, (m, a, n) => '영하 ' + sino(n) + ' 도').replace(/(\d+)\s*(℃|°C)/g, (m, n) => '영상 ' + sino(n) + ' 도');
    t = t.replace(/(^|\D)6\s*월/g, '$1유월').replace(/(^|\D)10\s*월/g, '$1시월');
    t = t.replace(/(\d+)\s*~\s*(\d+)/g, (m, a, b) => a + '에서 ' + b);
    t = t.replace(/(\d+)(\s*)(시)(?!간|청|민|장|내|설|정|행|기|작|대)/g, (m, n, s, w) => native(n) + ' ' + w);
    t = t.replace(new RegExp('(\\d+)(\\s*)(' + nat + ')(?![가-힣]*(?:원|일|월|년))', 'g'), (m, n, s, w) => native(n) + ' ' + w);
    for (const [u, w] of Object.entries(D.units).sort((a, b) => b[0].length - a[0].length)) t = t.replace(new RegExp('(\\d+)\\s*' + esc(u) + '(?![a-zA-Z])', 'g'), (m, n) => sino(n) + w);
    t = t.replace(/(\d+)/g, (m, n) => sino(n));
    return t.replace(/-/g, ' ');
  }
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const dec = c => { const k = (c || '').charCodeAt(0) - 0xac00; return isNaN(k) || k < 0 || k > 11171 ? null : { c: Math.floor(k / 588), v: Math.floor(k % 588 / 28), j: k % 28 }; };
  const enc = o => String.fromCharCode(0xac00 + o.c * 588 + o.v * 28 + o.j);
  const J = s => JONG.indexOf(s), C = s => CHO.indexOf(s);
  const K_G = ['ㄱ', 'ㄲ', 'ㅋ', 'ㄳ', 'ㄺ'], K_D = ['ㄷ', 'ㅅ', 'ㅆ', 'ㅈ', 'ㅊ', 'ㅌ', 'ㅎ'], K_B = ['ㅂ', 'ㅍ', 'ㅄ', 'ㄿ'];
  function assim(w) {   // 낱말 안 자음동화(음절 경계)
    const a = [...w];
    for (let i = 0; i < a.length - 1; i++) {
      const p = dec(a[i]), q = dec(a[i + 1]); if (!p || !q || !p.j) continue;
      const pj = JONG[p.j], qc = CHO[q.c];
      if (qc === 'ㄹ' && ['ㅁ', 'ㅇ'].includes(pj)) q.c = C('ㄴ');                       // 종로→종노
      else if (qc === 'ㄹ' && K_G.includes(pj)) { p.j = J('ㅇ'); q.c = C('ㄴ'); }          // 국립→궁닙
      else if (qc === 'ㄹ' && K_B.includes(pj)) { p.j = J('ㅁ'); q.c = C('ㄴ'); }          // 협력→혐녁
      else if (qc === 'ㄹ' && pj === 'ㄴ') p.j = J('ㄹ');                               // 신라→실라
      else if (qc === 'ㄴ' && pj === 'ㄹ') q.c = C('ㄹ');                               // 설날→설랄
      else if (['ㄴ', 'ㅁ'].includes(qc) && K_G.includes(pj)) p.j = J('ㅇ');             // 국민→궁민
      else if (['ㄴ', 'ㅁ'].includes(qc) && K_D.includes(pj)) p.j = J('ㄴ');             // 걷는→건는
      else if (['ㄴ', 'ㅁ'].includes(qc) && K_B.includes(pj)) p.j = J('ㅁ');             // 합니다→함니다
      a[i] = enc(p); a[i + 1] = enc(q);
    }
    return a.join('');
  }
  // 낱말 사이 된소리: ㄹ로 끝나는 꾸밈말 뒤 의존명사·'할/갈/볼 …' 뒤 ㄱㄷㅂㅅㅈ → ㄲㄸㅃㅆㅉ (할 수 → 할 쑤)
  const TENSE = { 'ㄱ': 'ㄲ', 'ㄷ': 'ㄸ', 'ㅂ': 'ㅃ', 'ㅅ': 'ㅆ', 'ㅈ': 'ㅉ' };
  const ADN = /^(할|갈|볼|될|올|살|쓸|줄|알|만날|있을|없을|받을|먹을|읽을|들을|찾을|드릴|하실|오실|가실|보실)$/;
  function tenseAcross(words) {
    for (let i = 0; i < words.length - 1; i++) {
      const a = words[i].replace(/[^가-힣]/g, ''), b = words[i + 1]; if (!a) continue;
      const p = dec(a[a.length - 1]), q = dec(b[0] || ''); if (!p || !q || JONG[p.j] !== 'ㄹ') continue;
      const bn = /^(수|것|데|적|줄|곳|지)(?![가-힣]{2,})/.test(b); if (!(ADN.test(a) || bn)) continue;
      const t = TENSE[CHO[q.c]]; if (t) { q.c = C(t); words[i + 1] = enc(q) + b.slice(1); }
    }
    return words;
  }
  function convert(t) {
    t = String(t || '');
    for (const [k, v] of Object.entries(D.words).sort((a, b) => b[0].length - a[0].length)) t = t.split(k).join(v);
    t = numbers(t);
    const parts = t.split(/(\s+)/), words = parts.filter((w, i) => i % 2 === 0).map(assim);
    tenseAcross(words);
    return parts.map((w, i) => i % 2 === 0 ? words[i / 2] : w).join('');
  }
  // 기사체 → 말투(해요체). 문장 끝(. ! ? 또는 끝)의 서술어만 바꿉니다. 이미 '요·죠·까'로 끝나면 그대로.
  // 줄기(다 앞)를 해요체로: 받침 있으면 + 아요/어요(ㅏ·ㅗ면 아요), 받침 없으면 모음 줄임(쓰→써, 오→와, 되→돼, 하→해, 이→여).
  const V_A = [0, 8], CONTRACT = { 18: 4, 8: 9, 13: 14, 20: 6, 11: 10 };   // ㅡ→ㅓ, ㅗ→ㅘ, ㅜ→ㅝ, ㅣ→ㅕ, ㅚ→ㅙ
  function conj(stem) {
    if (!stem) return stem;
    const last = stem.slice(-1), p = dec(last), head = stem.slice(0, -1);
    if (!p) return stem + '요';
    if (last === '하') return head + '해요';
    if (p.j) return stem + (V_A.includes(p.v) ? '아요' : '어요');
    if (CONTRACT[p.v] != null) return head + enc({ c: p.c, v: CONTRACT[p.v], j: 0 }) + '요';
    return stem + '요';                                            // 가요·서요·내요·세요
  }
  const dropJ = s => { const p = dec(s.slice(-1)); return p ? s.slice(0, -1) + enc({ c: p.c, v: p.v, j: 0 }) : s; };
  function talkEnd(body) {
    if (/(이다|입니다)$/.test(body)) { const st = body.replace(/(이다|입니다)$/, ''), q = dec(st.slice(-1)); return st + (q && !q.j ? '예요' : '이에요'); }
    if (/습니다$/.test(body)) return conj(body.replace(/습니다$/, ''));            // 있습니다 → 있어요
    if (/니다$/.test(body)) { const st = body.replace(/니다$/, ''), q = dec(st.slice(-1)); if (q && JONG[q.j] === 'ㅂ') return conj(dropJ(st)); return body; }   // 갑니다 → 가요, 합니다 → 해요
    if (/는다$/.test(body)) return conj(body.replace(/는다$/, ''));               // 먹는다 → 먹어요
    if (/다$/.test(body)) {
      const st = body.replace(/다$/, ''), q = dec(st.slice(-1));
      if (q && JONG[q.j] === 'ㄴ') return conj(dropJ(st));                          // 쓴다 → 써요, 한다 → 해요, 된다 → 돼요
      if (q && !q.j && !/(쁘|프|크|싸|짜|차|자|가|오|보|주|두|서|나|하|되|내|세|쓰|따|타|켜|펴|빠|뜨|끄)$/.test(st)) return st + '예요';   // 나무다 → 나무예요(받침 없는 이름씨 + 다)
      return conj(st);                                                             // 했다 → 했어요, 좋다 → 좋아요, 크다 → 커요
    }
    return body;
  }
  function toTalk(t) {
    return String(t || '').split(/(?<=[.!?…\n])/).map(s => {
      const m = /^([\s\S]*?)([.!?…]*)(\s*)$/.exec(s); const body = m[1], mark = m[2], sp = m[3];
      if (!/[가-힣]다$|니다$/.test(body) || mark.includes('?')) return s;
      return talkEnd(body) + mark + sp;
    }).join('');
  }
  // 윈도우 목소리 SSML(지마당 E판 talk2): 묶음 억양 LH, 끝 내려 닫음, 묶음 끝 음절 늘임, 쉼
  const ENDP = /(은|는|이|가|을|를|에서|에선|까지|에게|으로|로|와|과|도|에|의|고|며|면|서|게|지만|는데)$/;
  function pros(s, p, r) { const a = []; if (p) a.push(`pitch="${p > 0 ? '+' : ''}${p}%"`); if (r) a.push(`rate="${r > 0 ? '+' : ''}${r}%"`); return a.length ? `<prosody ${a.join(' ')}>${s}</prosody>` : s; }
  function ssml(t, o) {
    o = o || {}; const LEN = o.len ?? -30, UP = o.up ?? 20, DOWN = o.down ?? -20;
    const x = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return String(t || '').split(/(?<=[.!?])\s+/).filter(s => s.trim()).map((sen, si) => {
      const jr = si % 2 ? -10 : 0;
      const words = convert(sen).split(/\s+/).filter(Boolean);
      const ph = []; let cur = [];
      words.forEach((w, i) => { cur.push(w); const bare = w.replace(/[^가-힣]/g, ''); if (i === words.length - 1 || /,/.test(w) || ENDP.test(bare) || cur.length >= 3) { ph.push(cur); cur = []; } });
      return ph.map((g, gi) => g.map((w, wi) => {
        let s = x(w), tail = '';
        if (/,$/.test(s)) { s = s.slice(0, -1); tail = '<break time="200ms"/>'; }
        if (/[.!?]$/.test(s)) s = s.slice(0, -1);
        const n = g.length, pos = n === 1 ? 1 : wi / (n - 1), last = gi === ph.length - 1;
        if (last && wi === n - 1) {
          if (/(요|다|죠|까)$/.test(s) && s.length >= 2) return pros(s.slice(0, -1), DOWN / 2, jr) + pros(s.slice(-1), DOWN, jr + LEN) + tail;
          return pros(s, DOWN, jr + LEN / 3) + tail;
        }
        const p = last ? Math.round(2 - 4 * pos) : Math.round(-UP / 2 + (UP + UP / 2) * pos);
        if (wi === n - 1 && s.length >= 2 && ENDP.test(s)) return pros(s.slice(0, -1), p, jr) + pros(s.slice(-1), p + 2, jr + LEN) + tail;
        return pros(s, p, wi === n - 1 ? jr + LEN / 3 : jr) + tail;
      }).join(' ')).join(' ') + '<break time="400ms"/>';
    }).join(' ');
  }
  const Talk = { convert, toTalk, ssml, sino, native, numbers, tenseAcross, words: D.words };
  if (typeof module === 'object' && module.exports) module.exports = Talk; else root.Talk = Talk;
})(typeof window !== 'undefined' ? window : globalThis);
