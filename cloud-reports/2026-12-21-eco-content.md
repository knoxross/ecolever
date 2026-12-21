# 2026-12-21 에코레버 콘텐츠 (클라우드 09:46)

## 새 안내 글
- 제목: 공유 장바구니(장바구니 대여함) 에코백 준비법 — 지자체·기관 환경 담당자용
- 검색 제목(seotitle): 공유 장바구니 대여함 에코백 준비법 — 지자체·기관 환경 담당자
- 노릴 검색어: 공유 장바구니, 장바구니 대여함, 장바구니 대여 사업 에코백, 지자체 장바구니 캠페인 에코백
- 주소: https://www.ecolever.co.kr/guide/shared-shopping-bag-rental-program.html (병합·배포 뒤)
- 소스: guides-src/shared-shopping-bag-rental-program.md → build_guides.py 로 guide/·guide/index.html·sitemap.xml·llms.txt 갱신
- 끝 링크: /?utm_source=guide&utm_medium=organic&utm_campaign=cloud#inquiry

## 기존 글과 겹치지 않는 이유
기존 26편(축제·ESG·가게 포장·가벼운 장바구니 등)은 '나눠 주기'·가게용·개인용. 이 글은 기관이 대여함을 운영하는 '빌려 주고 돌려받기' 사업(수량=대여함×개수+보충분, 반납·세탁·회수율 기록)을 다룸.

## 사실·표현 점검
- 사용 사실: 40×37cm·손잡이 40cm·옆면 없는 두 장, 1칼라 약 35g·2칼라 약 41g, 면 85.2%·황마 10.9%·레이온 3.9%(FITI), 인쇄 없는 주문 50개부터, 로고 인쇄 100장부터 문의, 여성기업 확인서
- 없음: 가격·금액, '친환경' 단독, 100%, 생분해, 합성섬유 0%, 납기 날짜, 배송비, 무료 견본, 사람 사진·경쟁사 화면(새 이미지 없음), 탄소중립포인트 언급 없음

## 검사
- python3 tools/build_guides.py → built 26 guides
- node tools/build_guides.mjs 결과 = python 판 (diff 없음)
- node tools/check_seo.mjs --base main → 모두 통과 (설명 85자)
- node tools/check_backslash.mjs --base main → 통과
- node tools/check_i18n.mjs → 통과
- 브라우저 검사(check_spacing·check_overlay·check_mobile): 이 환경에서 브라우저를 열지 못해 실행 못 함 → CI spacing-check 에서 확인 필요
