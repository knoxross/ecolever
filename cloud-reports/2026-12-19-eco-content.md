# 2026-12-19 에코레버 콘텐츠 (클라우드 예약 실행)

## 새 안내 글
- 제목: 일회용 비닐봉투 줄이기 캠페인, 장바구니 에코백 나눔을 준비하는 법 — 기관 환경 담당자용
- 검색 제목: 장바구니 캠페인 에코백 구매 — 비닐봉투 줄이기 나눔 준비·문구 점검
- 노리는 검색어: 장바구니 캠페인 에코백, 비닐봉투 줄이기 캠페인 물품, 장바구니 나눔 에코백, 환경 캠페인 장바구니 구매
- 주소: https://www.ecolever.co.kr/guide/reusable-bag-campaign-eco-bag.html
- 소스: guides-src/reusable-bag-campaign-eco-bag.md → python3 tools/build_guides.py (guide/index.html·sitemap.xml·llms.txt 함께 갱신)
- 글 끝 견적 문의 링크: /?utm_source=guide&utm_medium=organic&utm_campaign=cloud#inquiry
- 겹침 확인: 기존 26편 제목 확인. ESG 캠페인 굿즈(기업 ESG·그린워싱)·지역 축제 굿즈(부스 배포)와 달리, 기관 환경 부서의 장바구니 나눔 캠페인·홍보 문구 점검·판촉물 업체 대행에 맞춤.

## 사실 점검
- 40×37cm·손잡이 40cm·1칼라 약 35g·면 85.2%·황마 10.9%·레이온 3.9%(FITI)·인쇄 없는 주문 50개부터·로고 인쇄 100장부터 문의·여성기업
- 가격·금액·배송비·납기 날짜·무료 견본·'친환경' 단독·100%·생분해·합성섬유 0% 없음. 사람 사진·경쟁사 화면 없음(이미지 추가 없음)
- 탄소중립포인트는 정본 10 §3 허용 문장 그대로("2026년 1월 신설, 참여 매장은 선정 중")

## 검사 결과
- check_seo.mjs --base origin/main: 모두 통과(쪽 35개·사이트맵 35곳·설명 최장 103자)
- check_backslash.mjs: 통과
- check_i18n.mjs: 통과
- check_spacing.mjs(로컬 서버): 35쪽 통과
- check_mobile.mjs(로컬 서버): 12번 '콘솔 오류'만 전 쪽에서 실패 — 로컬 정적 서버에 PHP가 없어 api/ev.php·pv.php 불러오기 실패. 그 밖의 항목 실패 0. 실제 서버에서 다시 확인 필요
- check_events.mjs: PHP 원자료 검사라 이번 변경과 무관, 실행 안 함

## 확인 부탁
- 정본 10-에코레버.md 2절은 아직 '로고 인쇄 10,000개부터'. 기존 글·이번 지시는 '100장부터 문의'라 지시를 따름. 정본 정리 필요(05-대표님-대기 소량 로고 인쇄 건).
