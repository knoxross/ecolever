# 2026-12-18 에코레버 콘텐츠 (클라우드 09:46)

## 새 안내 글 1편
- 제목: 에코백 구매 규격서(사양서) 쓰는 법 — 기관 환경 담당·판촉물 업체용
- 검색 제목: 에코백 구매 규격서·사양서 작성법 — 크기·원단·혼용률 항목
- 노리는 검색어: 에코백 규격서, 에코백 사양서, 장바구니 구매 규격, 에코백 구매 요청서, 에코백 혼용률
- 주소: https://www.ecolever.co.kr/guide/eco-bag-purchase-spec-sheet.html
- 소스: guides-src/eco-bag-purchase-spec-sheet.md → `python3 tools/build_guides.py` (guide/index.html·sitemap.xml·llms.txt 함께 갱신)
- 끝 링크: /?utm_source=guide&utm_medium=organic&utm_campaign=cloud#inquiry
- 기존 26편 제목과 겹치지 않음(규격서·사양서 주제 글 없음 확인). 관련 글 3편(시험성적서·ESG 굿즈·판촉물 업체용)으로 내부 링크.

## 사실·표현 점검
- 40×37cm·손잡이 40cm·1칼라 약 35g/2칼라 약 41g·면 85.2%·황마 10.9%·레이온 3.9% FITI·인쇄 없는 주문 50개부터·로고 인쇄 100장부터 문의·여성기업
- 가격·금액 0, '친환경'·100%·생분해·합성섬유 0% 0, 배송비·무료 견본·납기 날짜 약속 0, 사람 사진·경쟁사 화면 0

## 검사 결과
- node tools/check_seo.mjs --base origin/main: 모두 통과(쪽 35개·사이트맵 35곳·설명 최장 103자)
- node tools/check_backslash.mjs: 통과
- node tools/check_i18n.mjs: 통과
- check_mobile·check_spacing(브라우저 필요): 이 환경에서 브라우저를 열지 못해 돌리지 못함 → 병합 전 로컬에서 확인 필요

## 총괄 확인 필요
- rnk 정본/10-에코레버.md §2에 '로고 인쇄 10,000개부터'가 남아 있음. 사이트(E-41, #178)와 이번 지시는 '100장부터 문의'. 정본 갱신 필요.
- 지시서의 ecolever docs/brand-facts.md 는 저장소에 없음(정본 10번만 기준으로 씀).
