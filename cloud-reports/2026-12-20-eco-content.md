# 에코레버 콘텐츠 보고 (2026-12-20)

## 새 안내 글
- 제목: 환경의 날·자원순환 캠페인 에코백, 기관 환경 담당자 준비표
- 검색 제목: 환경의 날 캠페인 에코백 — 기관 환경 담당자 준비표·배부 계획
- 노리는 검색어: 환경의 날 캠페인 에코백, 자원순환의 날 기념품, 일회용품 줄이기 캠페인 물품, 기관 캠페인 에코백 배부
- 주소: https://www.ecolever.co.kr/guide/environment-day-campaign-eco-bag.html
- 소스: guides-src/environment-day-campaign-eco-bag.md → python3 tools/build_guides.py (guide/index.html·sitemap.xml·llms.txt 함께 갱신)
- 끝 링크: /?utm_source=guide&utm_medium=organic&utm_campaign=cloud#inquiry
- 기존 글과 겹치지 않음: 기존 26편 제목 확인. ESG 굿즈(근거 확인)·지역 축제(부스 체크리스트)와 달리 '환경 기념일 캠페인의 배부 방식(실천 인증·선착순·교환)·수량·결재 서류·판촉물 업체 분담'이 중심. 관련 글 4편으로 내부 링크.

## 사실·표현 확인
- 사실은 rnk 정본/10-에코레버.md 기준: 40×37cm(손잡이 40cm)·1칼라 약 35g·2칼라 약 41g·면 85.2%·황마 10.9%·레이온 3.9%(FITI)·인쇄 없는 주문 50개부터·로고 인쇄 100장부터 문의·여성기업 확인서.
- 가격·금액 없음, '친환경' 단독·100%·생분해·합성섬유 0% 없음, 납기 날짜·배송비·무료 견본 없음, 사람 사진·경쟁사 화면 없음. 제품 이름 '에코백'.
- 참고: 과제에 적힌 ecolever docs/brand-facts.md 는 이 저장소에 없음(정본 10번 기준으로 작성).

## 검사 결과 (모두 통과)
- check_seo.mjs --base origin/main: 쪽 35개·사이트맵 35곳·설명 최장 103자, 통과
- check_backslash.mjs·check_i18n.mjs: 통과
- check_overlay.mjs·check_spacing.mjs(35쪽)·check_events.mjs: 로컬 php 서버로 통과
- check_mobile.mjs: 새 글·가이드 목록 2쪽만(--only) 실행, 12항목 통과. 전체 쪽 실행은 5분 제한 안에 끝나지 않아 생략. 이 환경에서는 크롬에 --no-sandbox 가 필요해 감싼 실행 파일로 돌림.
