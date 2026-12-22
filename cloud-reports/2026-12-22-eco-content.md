# 에코레버 콘텐츠 보고 — 2026-12-22 (클라우드 09:46)

## 새 안내 글 1편
- 제목: 에코백 구매 규격서(사양서) 쓰는 법 — 칸별 예시와 검수 항목
- 검색어(노린 말, 검색량은 재지 않음): 에코백 규격서, 에코백 사양서, 에코백 구매 규격서 예시, 에코백 검수 항목
- 주소(병합·배포 뒤): https://www.ecolever.co.kr/guide/eco-bag-spec-sheet.html
- 원고: `guides-src/eco-bag-spec-sheet.md`
- 겹침 확인: 기존 안내 글 원고 25편과 손으로 만든 쪽에 '규격서·사양서·검수'를 다룬 글 없음
- 글 끝 링크: `/?utm_source=guide&utm_medium=organic&utm_campaign=cloud#inquiry` (눌러서 문의 칸으로 가는 것 확인)
- 함께 바뀐 파일(빌드 결과): `guide/index.html`, `sitemap.xml`, `llms.txt`

## 검사 결과
| 검사 | 결과 |
|---|---|
| build_guides.py 와 build_guides.mjs 의 guide/ 결과 비교 | 같음 |
| check_seo (origin/main 대비) | 통과(35쪽, 설명 최장 103자) |
| check_i18n | 통과(안내 글은 원래 이 검사의 대상이 아님) |
| check_backslash (origin/main 대비) | 통과 |
| check_spacing (새 글·안내 목록) | 통과 2쪽 |
| check_mobile (새 글, 폭 4가지 × 글자 3가지) | 통과, 걸린 것 0 |

- 돌리지 않음: check_overlay, check_events, check_backup, check_purge, check_quote_eco (창·서버 파일을 바꾸지 않음)

## 총괄이 볼 것
1. ecolever 에 `docs/brand-facts.md` 가 없음. rnk `정본/10-에코레버.md` 와 기존 안내 글·llms.txt 로 사실을 맞춤.
2. 안내 글 공통 틀의 위쪽 사진(`real-carry-800.webp`, 에코백을 어깨에 멘 모습)은 모든 글에 자동으로 붙음. 새로 넣은 사진은 없고 틀은 고치지 않음.
3. 글 끝 링크를 누르면 문의서의 유입 표시가 `guide/organic/cloud` 로 바뀜. DM 메일로 들어온 손님이 이 링크를 누르면 원래 메일 표시가 덮임(`js/main.js` 199~204줄).
4. 검수 항목과 '한 회사 제품에만 맞는 조건을 걸지 말 것'은 일반 안내로 썼고 법 조문은 인용하지 않음.
