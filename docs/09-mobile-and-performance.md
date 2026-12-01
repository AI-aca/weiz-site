# 09. 모바일 · 성능 · 접근성 (1순위)

원장님 지시: **"가장 중요한 것 모바일 최적화. 1순위."**

## 기준 기기·폭

- 360px(안드로이드 소형), 390px(아이폰 기본), 430px(아이폰 Pro Max), 768px(태블릿), 1024px, 1440px
- 실기기 확인: 아이폰 사파리 + 갤럭시 삼성 인터넷/크롬 (카카오톡 인앱 브라우저에서도 열어볼 것 — 학부모 유입 경로)

## 레이아웃 규칙

- 모바일 기본 CSS + `@media (min-width: 768px)`, `@media (min-width: 1024px)`로 확장
- `100vh` 대신 `100svh`/`100dvh` (주소창 높이 변화 대응)
- 하단 고정 바는 `padding-bottom: env(safe-area-inset-bottom)`, 본문 마지막에 바 높이만큼 여백
- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` — `maximum-scale`, `user-scalable=no` **금지**
- 가로 스크롤 영역(칩, 후기)은 `overscroll-behavior-x: contain`, 스크롤바 숨김, 끝에 다음 카드가 살짝 보이게(82%)

## 터치 · 입력

- 터치 영역 최소 44×44px, 인접 버튼 간격 8px 이상
- 입력칸 글자 16px 이상(아이폰 자동 확대 방지)
- 연락처 `type="tel" inputmode="tel" autocomplete="tel"`, 이름 `autocomplete="name"`
- 날짜는 네이티브 `type="date"` (모바일 달력)
- 키보드가 올라와도 제출 버튼이 가려지지 않게(폼 아래 여백)
- 전화번호는 전부 `tel:` 링크

## 성능 목표 (Lighthouse 모바일, 느린 4G 기준)

| 지표 | 목표 |
|---|---|
| Performance | 90+ |
| Accessibility | 95+ |
| Best Practices | 95+ |
| SEO | 100 |
| LCP | 2.5초 이하 |
| CLS | 0.05 이하 |
| INP | 200ms 이하 |
| 첫 화면 JS | 50KB(gzip) 이하 목표, 모션 라이브러리는 첫 화면 이후 지연 로드 가능 |

## 성능 규칙

- 글꼴: 첫 화면 제목 글자만 든 제목 글꼴 조각 1개만 preload(시안 V2 2026-12-01: `Pretendard-Bold.k0.woff2` 7.7KB), 나머지는 swap. 한글 글꼴은 `npm run fonts` 가 unicode-range 조각으로 나눈다 — 원본 0.8MB/굵기
- 이미지: AVIF/WebP + `srcset`, 히어로만 `fetchpriority="high"`, 나머지 lazy
  - 디자인 A 정물: `npm run images` 가 원본(`images/source`)을 잘라 `public/img` 에 AVIF·WebP 를 만든다. 첫 화면 정물은 `<ImagePreload>`(AVIF, 휴대폰판·PC판을 media 로 나눔) + `<Picture priority>`, `width/height` 지정
  - **첫 화면 이미지 예산**: preload·`fetchpriority="high"` 이미지 파일당 60KB, 이미지 preload 2개까지 — `npm run check`(scripts/check/budget.mjs)가 검사. 2026-11-30 실측 최대 12.8KB(통합 메인 세로판 770px)
- 히어로 영상: 2MB 이하, `muted playsinline autoplay loop`, `poster` 필수, 데이터 절약 모드(`prefers-reduced-data`)·저전력에선 이미지로
- Supabase 조회는 섹션이 화면에 가까워질 때 실행, 로딩 중엔 고정 높이 스켈레톤(CLS 방지)
- 지도 임베드 금지(탭 시 로드)

## 접근성

- 대비 4.5:1 이상(토큰 조합은 확인됨), 포커스 링 보이게(`:focus-visible` 2px `--c-accent`)
- 탭 순서 = 시각 순서, 햄버거·센터 전환은 `aria-expanded`
- 세그먼트 탭은 `role="tablist"`/`tab` + 화살표 키
- 이미지 `alt`(장식은 빈 alt), 아이콘 버튼 `aria-label`
- `prefers-reduced-motion: reduce` → 모션 전부 끔

## 최종 QA 체크리스트 (T7)

- [ ] 6개 폭에서 모든 페이지 가로 스크롤 없음
- [ ] 아이폰 사파리: 하단 바가 홈 인디케이터에 가리지 않음
- [ ] 카카오톡 인앱 브라우저: 예약 제출·전화 걸기 동작
- [ ] 입력 시 화면 확대 안 됨, 핀치 줌은 가능
- [ ] 예약 3탭 이내 완료
- [ ] Lighthouse 목표 충족(통합 메인, 송도센터, 글 페이지 — 가짜 글 빌드 `node scripts/build-fake.mjs` 로 측정)
- [ ] 키보드만으로 예약 완료 가능
- [ ] 스크린리더(VoiceOver)로 히어로·실적·예약 읽기 확인
- [ ] 모션 끈 기기에서 모든 콘텐츠 보임(숨겨진 채 남는 요소 없음)
