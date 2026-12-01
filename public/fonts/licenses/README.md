# 글꼴 파일 · 라이선스

| 파일 | 글꼴 | 라이선스 |
|---|---|---|
| MaruBuri-Light/Regular/SemiBold.woff2 | 마루 부리 (네이버) — 시안 V2(2026-12-01) 뒤로 배포하지 않음(원본만 남음) | 네이버 나눔글꼴 라이선스 — MaruBuri-LICENSE.md |
| Pretendard-Light/Regular/Medium/Bold.woff2 | Pretendard v1.3.9 (길형진). Bold 는 시안 V2 제목 글꼴(CSS 이름 'WEIZ Display', 2026-12-01 추가, npm pretendard@1.3.9 dist/web/static) | SIL Open Font License 1.1 — Pretendard-OFL.txt |
| (Google Fonts) Cormorant Garamond | Christian Thalmann — 시안 V2(2026-12-01) 뒤로 배포하지 않음(원본만 남음) | SIL Open Font License 1.1 — CormorantGaramond-OFL.txt |

각 파일은 굵기당 약 0.75–0.9MB(한글 전체 글리프)다. 운영 전 사용 글자 서브셋 또는 unicode-range 분할을 권장한다(docs/09).

## 배포 방식 (npm run fonts)

- 위 원본 파일은 저장소 `fonts/source/` 에 두고 배포하지 않는다. Cormorant Garamond 원본은 google/fonts 저장소의 가변 글꼴(`CormorantGaramond[wght].ttf`, `-Italic[wght].ttf`)이다.
- 배포되는 것은 `npm run fonts`(scripts/fonts.mjs)가 만든 `/fonts/subset/*.woff2` 조각이다. 조각을 모두 합치면 원본 글자 전체가 된다.
- 조각에는 글꼴 이름·저작권·라이선스 항목(name ID 0–6, 13, 14)을 그대로 남기고, 이 폴더의 라이선스 원문을 함께 배포한다.
