// node tests/gates-250.test.js — 2.5.0 관문(tools/gates.js) 글자 규칙. 영상·사진이 필요한 화질·움직임은 tools/gates.js 명령줄로 지난 영상에 돌려 봄
const assert = require('assert');
const G = require('../tools/gates.js');
const eco = G.factsOf('ecolever'), gm = G.factsOf('gmadang');
const u = (text, img) => [{ where: 'x', text, img: img || '' }];
const res = r => r.result;
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// 가격 0(E-38): 부가세가 붙어도 실패
ok(res(G.priceRule(u('1칼라 1,000원(부가세 별도)'), eco)) === '실패', '부가세 붙은 가격');
ok(res(G.priceRule(u('송년회 50개 5만 원'), eco)) === '실패', '만 원');
ok(res(G.priceRule(u('부가세 별도'), eco)) === '실패', '부가세 낱말만');
ok(res(G.priceRule(u('고르고 문의하면 그날 견적'), eco)) === '통과', '가격 없음');
ok(res(G.priceRule(u('탄소중립포인트 1회 50원'), eco)) === '통과', '탄소중립포인트 예외');
ok(res(G.priceRule(u('원단 원래 색'), eco)) === '통과', '원단·원래는 가격 아님');
ok(res(G.priceRule(u('지원금 300만 원'), gm)) === '통과', '지마당 기사 금액은 허용');

// 사실 대조(정본 숫자)
ok(res(G.factRule(u('약 70g · 40×37cm'), eco)) === '실패', '70g');
ok(res(G.factRule(u('면 100% 원단'), eco)) === '실패', '100%');
ok(res(G.factRule(u('38×42cm'), eco)) === '실패', '크기 다름');
ok(res(G.factRule(u('30개부터'), eco)) === '실패', '최소 수량 다름');
ok(res(G.factRule(u('1칼라 약 35g · 2칼라 약 41g · 40×37cm'), eco)) === '통과', '정본 무게·크기');
ok(res(G.factRule(u('면 85.2% · 황마 10.9% · 레이온 3.9%'), eco)) === '통과', '정본 혼용률');
ok(res(G.factRule(u('로고 인쇄 없이 50개부터 · 로고 인쇄 10,000개부터'), eco)) === '통과', '정본 수량');
ok(res(G.factRule(u('1080×1920 세로 영상'), eco)) === '통과', '해상도는 크기로 안 셈');
ok(res(G.factRule(u('합성섬유 0%'), eco)) === '실패', '합성섬유 0% 성적서 화면 없이');
ok(res(G.factRule(u('합성섬유 0%', '../assets/ecolever/doc-fiti-test.jpg'), eco)) === '통과', '합성섬유 0% + 성적서 화면');

// 날짜·요일(2026-12-16 수요일 기준)
ok(res(G.dateRule(u('12/17(목) 오후 2시'), gm, '2026-12-16')) === '통과', '12/17 목');
ok(res(G.dateRule(u('12/17(금) 오후 2시'), gm, '2026-12-16')) === '실패', '12/17 금은 틀림');
ok(res(G.dateRule(u('12월 19일 토요일'), gm, '2026-12-16')) === '통과', '12월 19일 토요일');
ok(res(G.dateRule(u('12월 19일 일요일'), gm, '2026-12-16')) === '실패', '12월 19일 일요일은 틀림');
ok(res(G.dateRule(u('1/4(월) 시행'), gm, '2026-12-16')) === '통과', '해 넘김 2027-01-04 월');
ok(res(G.dateRule(u('2027.1.4(화)'), gm, '2026-12-16')) === '실패', '2027-01-04는 월');
ok(res(G.dateRule(u('2/30(월)'), gm, '2026-12-16')) === '실패', '없는 날짜');

// 레비아: 올리는 단계에서 막음
ok(res(G.leviaRule({}, 'levia', [])) === '실패', '레비아 브랜드');
ok(res(G.leviaRule({}, 'ecolever', u('LEVIA 주트차'))) === '실패', '글 속 레비아');
ok(res(G.leviaRule({}, 'ecolever', u('에코백'))) === '통과', '레비아 없음');
ok(!G.preRender({ brand: 'levia', scenes: [] }, '.', { upload: false }).rows.some(r => r.name === '레비아 업로드'), '만들기 전에는 레비아를 안 봄');

// 첫 2초 움직임(기획)
ok(res(G.motionPlanRule({ scenes: [{ image: 'a.jpg', duration: 3.2, motion: 'zoomIn' }] })) === '실패', '3.2초 14% 확대 = 2초 9%');
ok(res(G.motionPlanRule({ scenes: [{ image: 'a.jpg', duration: 2, motion: 'zoomIn', motionAmt: 0.15 }] })) === '통과', '2초 15%');
ok(res(G.motionPlanRule({ scenes: [{ video: 'b.mp4' }] })) === '통과', '영상으로 시작');
ok(res(G.motionPlanRule({ scenes: [{ text: '글 카드' }] })) === '실패', '글 카드로 시작');
{ const j = { scenes: [{ image: 'a.jpg', duration: 3.2, motion: 'panRight' }] }; G.forceFirstMotion(j);
  ok(j.scenes[0].motion === 'zoomIn' && j.scenes[0].motionAmt >= 0.24 && res(G.motionPlanRule(j)) === '통과', '강제 후 통과'); }
{ const j = { scenes: [{ video: 'b.mp4', motion: 'none' }] }; ok(G.forceFirstMotion(j) === false && j.scenes[0].motion === 'none', '영상 장면은 그대로'); }

// AI 꼬리표
ok(res(G.aiTagRule({ scenes: [{ image: 'ai/bag-scene.jpg' }] })) === '실패', 'ai 폴더 사진 표시 없음');
ok(res(G.aiTagRule({ scenes: [{ image: 'gemini-bag.png' }] })) === '실패', 'gemini 이름 표시 없음');
ok(res(G.aiTagRule({ scenes: [{ image: 'gemini-bag.png', label: 'AI 생성' }] })) === '통과', '표시 있음');
ok(res(G.aiTagRule({ scenes: [{ ai: { prompt: 'x' }, aiLabel: true }] })) === '통과', '앱이 만든 AI 장면');
ok(res(G.aiTagRule({ scenes: [{ image: 'ceo/2c-flat.jpg' }] })) === '통과', '실사');
ok(res(G.aiTagRule({ scenes: [{ image: 'ceo/fabric-stack.jpg' }] })) === '통과', 'fabric 의 ai 글자는 셈 안 함');

console.log(`통과 ${n}`);
