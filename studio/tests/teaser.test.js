// node tests/teaser.test.js — 맛보기 영상(G-20): 받지 않는 업종, 주소 구·동, 읽는 한 줄, 표시 문구, 업종 그림
const assert = require('assert');
const T = require('../tools/teaser.js');
const { pickArt, artSvg, ART } = require('../tools/teaser/art.js');
let n = 0; const eq = (a, b) => { assert.deepStrictEqual(a, b); n++; }; const ok = (v, m) => { assert.ok(v, m); n++; };

// 표시 문구(C-38 + 예시 시안)
eq(T.LABEL, '예시 시안 · AI 목소리 · 실제 사람 아님');

// 주소: 구·동까지만(번지·층 버림)
eq(T.parseAddr('서울특별시 동작구 상도동 123-4 2층'), { si: '서울', gu: '동작구', dong: '상도동' });
eq(T.parseAddr('경기 성남시 분당구 정자동 12'), { si: '경기', gu: '분당구', dong: '정자동' });
eq(T.parseAddr('서울 강남구'), { si: '서울', gu: '강남구', dong: '' });
eq(T.placeText(T.parseAddr('서울 마포구 망원동 45 (망원빌딩)')), '마포구 망원동');
ok(!/[0-9]{2,}/.test(T.placeText(T.parseAddr('서울 동작구 상도동 123-4'))), '번지가 남지 않음');

// 읽는 한 줄
eq(T.voiceLine('우리동네 빵집', T.parseAddr('서울 동작구 상도동')), '상도동 우리동네 빵집, 지마당에서 만나요.');
eq(T.voiceLine('바른 수학교실', T.parseAddr('서울 강서구')), '강서구 바른 수학교실, 지마당에서 만나요.');

// 받는 업종
for (const [i, nm] of [['빵집', '우리동네 빵집'], ['미용실', '머리하는 날'], ['수학 학원', '바른 수학교실'], ['꽃집', '꽃 피는 날'], ['카페', '골목 카페'], ['분식', '엄마 김밥']]) ok(T.checkIndustry(i, nm).ok, `${i} 받음`);
// 받지 않는 업종(G-18 ②) — 업종·이름 어느 쪽에 있어도 막음
for (const [i, nm, g] of [['한의원', '봄', '의료·건강'], ['피부과', '맑음', '의료·건강'], ['카페', '다이어트 카페', '의료·건강'], ['건강기능식품', '튼튼', '의료·건강'],
  ['대부업', '빠른돈', '돈'], ['코인 리딩방', '대박', '돈'], ['호프', '맥주집', '술·담배'], ['전자담배', '연기', '술·담배'],
  ['교회', '빛', '정치·종교'], ['분양 홍보관', '새집', '부동산'], ['흥신소', '찾아줌', '기타'], ['카지노', '777', '사행'], ['성인용품', '밤', '성인']]) {
  const r = T.checkIndustry(i, nm); ok(!r.ok && r.group === g, `${i} → ${g} (${JSON.stringify(r)})`);
}

// 업종 그림: 직접 그린 SVG(외부 파일·주소 없음)
eq(pickArt('동네 빵집').key, 'bakery');
eq(pickArt('헤어 살롱').key, 'hair');
eq(pickArt('피아노 학원').key, 'academy');
eq(pickArt('철물점').key, 'store');   // 모르는 업종은 '가게'
for (const a of ART) { const s = artSvg(a); ok(/^<svg /.test(s) && !/href|url\(|http/.test(s.replace('xmlns="http://www.w3.org/2000/svg"', '')), `${a.key} 그림은 안에서 다 그림`); }

// 그림 위 글자색(ink 또는 c2)은 바탕과 대비 4.5 이상(옅은 노랑·베이지 글자 막기)
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
for (const a of ART) { const k = contrast(a.ink || a.c2, a.bg); ok(k >= 4.5, `${a.key} 글자 대비 ${k.toFixed(2)}`); ok(contrast(a.ink || a.c2, '#FFFFFF') >= 4.5, `${a.key} 흰 카드 위 대비`); }

// 끝 화면 지마당 CI: 상표 출원본 11/29 색(#0B6B3A·#E53935), 25칸 중 정중앙 1칸만 빨강
const svg = T.ciMark(400);
eq((svg.match(/<rect /g) || []).length, 25);
eq((svg.match(/#E53935/g) || []).length, 1);
eq((svg.match(/#0B6B3A/g) || []).length, 24);
ok(/x="50" y="50"[^>]*#E53935/.test(svg), '정중앙이 빨강');

// 지마당 '맛보기 요청' JSON → 입력(한글·영문 칸, 사진은 요청 파일 폴더 기준)
const path = require('path');
const rq = T.fromRequest({ id: 'T-1', 업종: '빵집', 이름: '가', 주소: '서울 동작구 상도동', 사진: 'p.jpg' }, 'C:/q');
eq([rq.id, rq.industry, rq.name, rq.addr, rq.voice, rq.photo], ['T-1', '빵집', '가', '서울 동작구 상도동', 'F1', path.resolve('C:/q', 'p.jpg')]);
const re = T.fromRequest({ id: 'T-2', industry: 'cafe', name: 'B', addr: 'x', voice: 'M1', photo: '' }, 'C:/q');
eq([re.industry, re.voice, re.photo], ['cafe', 'M1', undefined]);
eq(T.args(['--요청', 'a.json', '-o', 'o']).request, 'a.json');

// 명령 인자(한글·영문)
eq(T.args(['--업종', '빵집', '--이름', 'A', '--주소', '서울 동작구', '--목소리', 'M1', '--no-listen']), { voice: 'M1', listen: false, industry: '빵집', name: 'A', addr: '서울 동작구' });
eq(T.args(['--industry', 'cafe', '--name', 'B', '--addr', 'x', '-o', 'out']).out, 'out');

console.log(`통과 ${n}`);
