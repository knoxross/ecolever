// 영상뚝딱 맛보기 영상 — 업종 그림(회사가 직접 그린 SVG, 외부 소재 없음 · 2026-12-18)
// 업종 이름에 들어 있는 낱말로 그림을 고릅니다. 맞는 것이 없으면 '가게'.
// 색: 바탕 bg, 그림 주색 c1·보조 c2. 그림은 400×400 칸 기준.

const ART = [
  {
    key: 'bakery', words: ['빵', '베이커리', '제과', '케이크', '디저트', '떡'], label: '동네 빵집',
    bg: '#FFF4E3', c1: '#D9893B', c2: '#8A4B1C',
    svg: (c1, c2) => `
      <ellipse cx="200" cy="300" rx="170" ry="26" fill="#000" opacity=".08"/>
      <path d="M48 250 C40 160 120 110 200 110 C280 110 360 160 352 250 C350 280 330 292 300 292 L100 292 C70 292 50 280 48 250 Z" fill="${c1}"/>
      <path d="M120 150 q20 50 0 110 M175 130 q22 60 0 140 M230 130 q22 60 0 140 M285 150 q20 50 0 110" stroke="${c2}" stroke-width="12" fill="none" stroke-linecap="round" opacity=".55"/>
      <path d="M78 200 C100 150 150 128 200 128" stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round" opacity=".45"/>`,
  },
  {
    key: 'hair', words: ['미용', '헤어', '이발', '바버', '네일', '뷰티'], label: '동네 미용실',
    bg: '#EEF1FF', c1: '#4B5BD7', c2: '#1F2A7A',
    svg: (c1, c2) => `
      <g transform="rotate(-30 200 200)">
        <rect x="185" y="40" width="30" height="190" rx="10" fill="${c2}"/>
        <rect x="185" y="40" width="30" height="190" rx="10" fill="#fff" opacity=".18"/>
        <circle cx="160" cy="280" r="52" fill="none" stroke="${c1}" stroke-width="22"/>
        <circle cx="240" cy="280" r="52" fill="none" stroke="${c1}" stroke-width="22"/>
      </g>
      <g transform="rotate(30 200 200)">
        <rect x="185" y="40" width="30" height="190" rx="10" fill="${c2}"/>
      </g>
      <circle cx="200" cy="205" r="14" fill="#fff" stroke="${c2}" stroke-width="6"/>
      <g transform="translate(300 70)">
        <rect x="0" y="0" width="70" height="22" rx="8" fill="${c1}"/>
        ${[0, 1, 2, 3, 4, 5].map(i => `<rect x="${6 + i * 11}" y="20" width="6" height="40" rx="3" fill="${c1}"/>`).join('')}
      </g>`,
  },
  {
    key: 'academy', words: ['학원', '교습', '공부방', '과외', '교실', '코딩', '피아노', '태권도', '미술'], label: '동네 학원', ink: '#14603D',
    bg: '#E8F6EE', c1: '#1E8E5A', c2: '#F2B233',
    svg: (c1, c2) => `
      <ellipse cx="200" cy="320" rx="160" ry="22" fill="#000" opacity=".08"/>
      <path d="M60 110 L195 140 L195 310 L60 280 Z" fill="${c1}"/>
      <path d="M340 110 L205 140 L205 310 L340 280 Z" fill="${c1}"/>
      <path d="M78 130 L190 155 L190 290 L78 265 Z" fill="#fff"/>
      <path d="M322 130 L210 155 L210 290 L322 265 Z" fill="#fff"/>
      <path d="M100 170 L170 186 M100 200 L170 216 M100 230 L150 241 M230 186 L300 170 M230 216 L300 200" stroke="${c1}" stroke-width="8" stroke-linecap="round" opacity=".5"/>
      <g transform="rotate(35 300 110)">
        <rect x="285" y="20" width="30" height="150" rx="4" fill="${c2}"/>
        <path d="M285 170 L300 200 L315 170 Z" fill="#F7D9A8"/>
        <rect x="285" y="12" width="30" height="16" rx="4" fill="#E35D6A"/>
      </g>`,
  },
  {
    key: 'cafe', words: ['카페', '커피', '찻집', '음료'], label: '동네 카페', ink: '#7A4E2D',
    bg: '#F6EFE9', c1: '#7A4E2D', c2: '#C9A27E',
    svg: (c1, c2) => `
      <ellipse cx="190" cy="320" rx="150" ry="20" fill="#000" opacity=".08"/>
      <path d="M80 150 L300 150 L280 300 Q275 320 255 320 L125 320 Q105 320 100 300 Z" fill="${c1}"/>
      <path d="M300 180 Q360 180 355 230 Q350 280 290 275" stroke="${c1}" stroke-width="20" fill="none"/>
      <rect x="80" y="140" width="220" height="22" rx="10" fill="${c2}"/>
      <path d="M150 120 q-15 -30 0 -60 M195 120 q-15 -30 0 -60 M240 120 q-15 -30 0 -60" stroke="${c2}" stroke-width="10" fill="none" stroke-linecap="round"/>`,
  },
  {
    key: 'food', words: ['식당', '음식', '분식', '국밥', '반찬', '김밥', '치킨', '피자', '한식', '중식', '일식', '도시락'], label: '동네 식당',
    bg: '#FFF0EC', c1: '#E2563B', c2: '#7A2A1C',
    svg: (c1, c2) => `
      <ellipse cx="200" cy="320" rx="160" ry="20" fill="#000" opacity=".08"/>
      <path d="M50 190 L350 190 Q340 310 200 310 Q60 310 50 190 Z" fill="${c1}"/>
      <rect x="40" y="178" width="320" height="24" rx="12" fill="${c2}"/>
      <path d="M120 160 q20 -40 50 -20 q30 20 60 -10 q30 -30 50 10" stroke="#fff" stroke-width="12" fill="none" stroke-linecap="round" opacity=".9"/>
      <rect x="250" y="40" width="12" height="150" rx="6" fill="${c2}" transform="rotate(20 256 115)"/>
      <rect x="280" y="40" width="12" height="150" rx="6" fill="${c2}" transform="rotate(26 286 115)"/>`,
  },
  {
    key: 'flower', words: ['꽃', '플라워', '화원'], label: '동네 꽃집', ink: '#A3285A',
    bg: '#FDEEF4', c1: '#E2558C', c2: '#2F8F55',
    svg: (c1, c2) => `
      <path d="M200 200 L200 340" stroke="${c2}" stroke-width="14" stroke-linecap="round"/>
      <path d="M200 280 Q150 250 130 280 Q160 310 200 290 Z" fill="${c2}"/>
      ${[0, 72, 144, 216, 288].map(a => `<ellipse cx="200" cy="130" rx="38" ry="60" fill="${c1}" transform="rotate(${a} 200 190)"/>`).join('')}
      <circle cx="200" cy="190" r="34" fill="#F7C948"/>`,
  },
  {
    key: 'store', words: [], label: '동네 가게', ink: '#2E7D5B',
    bg: '#EEF6F2', c1: '#2E7D5B', c2: '#F2B233',
    svg: (c1, c2) => `
      <ellipse cx="200" cy="330" rx="170" ry="18" fill="#000" opacity=".08"/>
      <rect x="70" y="170" width="260" height="150" rx="8" fill="#fff" stroke="${c1}" stroke-width="10"/>
      <path d="M50 120 L350 120 L330 180 L70 180 Z" fill="${c1}"/>
      ${[0, 1, 2, 3, 4].map(i => `<path d="M${70 + i * 52} 180 q26 34 52 0" fill="${i % 2 ? '#fff' : c2}"/>`).join('')}
      <rect x="170" y="230" width="60" height="90" rx="6" fill="${c1}"/>
      <rect x="95" y="215" width="55" height="45" rx="6" fill="${c2}" opacity=".7"/>
      <rect x="250" y="215" width="55" height="45" rx="6" fill="${c2}" opacity=".7"/>`,
  },
];

function pickArt(industry) {
  const s = String(industry || '');
  return ART.find(a => a.words.some(w => s.includes(w))) || ART[ART.length - 1];
}
// 400×400 칸 그림 한 장(SVG 문자열)
function artSvg(a, size = 640) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="${size}" height="${size}">${a.svg(a.c1, a.c2)}</svg>`;
}

module.exports = { ART, pickArt, artSvg };
