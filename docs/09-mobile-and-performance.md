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

- 글꼴: 첫 화면 제목 글자만 든 제목 글꼴 조각 1개만 preload(시안 V2 2026-12-01: `Pretendard-Bold.k0.woff2`, 2026-12-03 영문 라벨·빈칸을 넣어 11.9KB), 나머지는 swap. 한글 글꼴은 `npm run fonts` 가 unicode-range 조각으로 나눈다 — 원본 0.8MB/굵기
  - 첫 화면 제목·라벨(`data-motion="hero-title"`·`"hero-label"`) 글자는 빈칸까지 모두 k0 에 있어야 한다. 한 글자라도 빠지면 첫 페인트 전에 제목 글꼴 s 조각(약 21KB)을 더 받는다 — `npm run check` 가 검사
- **첫 화면 뒤 칸 그리기 미룸**: 통합 메인·센터 메인(첫 화면 정물이 있는 긴 페이지)은 첫 화면 칸(공지 띠·`#brand` / `#about`)을 뺀 `#main > section` 과 푸터에 `content-visibility: auto; contain-intrinsic-size: auto 720px` 를 둔다(각 페이지 파일의 `<style>`). 안 두면 첫 페인트 전에 페이지 전체를 배치하고, 아래 칸 글(입시정보·센터 이야기 글 제목 등 관리자가 쓰는 글)이 쓰는 글꼴 조각(c1~c5, 각 30~40KB)까지 받는다 — `npm run check` 가 검사. 글은 DOM 에 그대로 있어 찾기(Ctrl+F)·화면 읽기·검색 노출은 같다
- **렌더를 막는 CSS 예산**: 페이지마다 `<head>` 의 CSS(링크 파일 + 인라인 `<style>`, 글 페이지의 data: 글꼴 제외) gzip 합 16KB — `npm run check`. 2026-12-03 최대 12.9KB(통합 메인)
- 이미지: AVIF/WebP + `srcset`, 히어로만 `fetchpriority="high"`, 나머지 lazy
  - 디자인 A 정물: `npm run images` 가 원본(`images/source`)을 잘라 `public/img` 에 AVIF·WebP 를 만든다. 첫 화면 정물은 `<ImagePreload>`(AVIF, 휴대폰판·PC판을 media 로 나눔) + `<Picture priority>`, `width/height` 지정
  - **첫 화면 이미지 예산**: preload·`fetchpriority="high"` 이미지 파일당 60KB, 이미지 preload 2개까지 — `npm run check`(scripts/check/budget.mjs)가 검사. 2026-11-30 실측 최대 12.8KB(통합 메인 세로판 770px)
- 히어로 영상: 2MB 이하, `muted playsinline autoplay loop`, `poster` 필수, 데이터 절약 모드(`prefers-reduced-data`)·저전력에선 이미지로
- Supabase 조회는 섹션이 화면에 가까워질 때 실행, 로딩 중엔 고정 높이 스켈레톤(CLS 방지)
- 지도 임베드 금지(탭 시 로드)

## 측정 방법 (`npm run lighthouse`)

- 순서: `node scripts/build-fake.mjs`(가짜 글 빌드) → `npm run lighthouse`. 결과: `reports/lighthouse/summary.md`·`summary.json`·회차별 JSON
- 고정한 절차(scripts/lighthouse.mjs): `dist` 를 gzip 압축 정적 서버로 띄우고 가짜 Supabase 를 함께 띄움 → 통합 메인 `/`·송도센터 `/songdo/`·글 페이지 `/admission/301/` 를 Lighthouse 12.8.2 모바일 기본값(느린 4G·CPU 4배 흉내, 성능 항목)으로 **5회**, 매번 새 Chrome(Playwright chromium) → 성능 점수 **가운데 값** 회차의 지표·LCP 요소·LCP 단계별 시간·렌더를 막는 자원·종류별 전송 용량, 흔들림(최저~최고)
- 측정 전마다 PC CPU 사용률이 15% 아래로 내려갈 때까지 기다린다(다른 작업이 돌면 점수가 내려감). 빌드·verify 와 동시에 재지 않는다
- 이 PC 안 서버로 가는 요청이 3초 넘게 멈춘 회차(측정 환경 문제)는 버리고 다시 잰다
- CI 는 같은 스크립트를 3회 돌려 아티팩트(`reports/lighthouse`)로만 남긴다(러너마다 흔들려 실패 조건 아님)
- 다른 커밋을 잴 때: 그 커밋을 따로 빌드한 dist 를 `npm run lighthouse -- --dist <폴더> --label <이름>`
- 소식지 글 · 비교용 일반 공지(기본 측정 밖, 가짜 글 빌드의 221 · 223 · 201): `npm run lighthouse -- --pages newsletter,newsletter-40,notice`
- 글 페이지 글꼴 규칙: 틀 요소(소식지 등) 글자 칸은 글 글꼴 조각(`'WEIZ Post Title'` · `'WEIZ Post Text'`, src/lib/post-fonts.ts)을 먼저 쓴다. `var(--f-body)` 만 쓰면 조각 밖 Pretendard 조각(Medium c1~c4, 각 30~40KB)을 더 받는다 — 2026-12-07 소식지가 이 때문에 141KB 를 더 받았다(4단계-가·나 재작업 Q4). 조각을 만들 때 센터 이름처럼 화면에만 더해지는 글자도 넣는다(`postGlyphs(post, 이웃 글, 센터 이름)`)

## 성능 회귀 기록 (2026-12-03)

PR #22 직후 94~96 이던 통합 메인·센터가 80대로 보고된 건. 위 방법으로 main 의 병합 커밋을 각각 가짜 글 빌드해 잰 값(성능, 5회 가운데 값과 최저~최고):

| 커밋 | PR | 통합 메인 | 송도센터 | 글 페이지 | 통합 메인 LCP | 글꼴 전송(통합 메인/송도) |
|---|---|---|---|---|---|---|
| 40fbe38 | #12 성능 개선 | 98 (91~98) | 98 (98) | — | 1.97s | 90/90KB |
| d50b7b9 | #13 T7 QA | 98 (93~98) | 98 (98) | — | 1.98s | 90/90KB |
| edb577a | #14 QA 수정 | 98 (97~98) | 98 (98) | — | 1.98s | 90/90KB |
| f28c4e8 | #17 글 구조 | 97 (95~97) | 97 (97) | 98 (98) | 2.27s | 115/115KB |
| 0dc0380 | #18 디자인 A | 96 (93~96) | 96 (96~97) | 98 (98) | 2.35s | 122/122KB |
| 7eecf5a | #21 문서 | 94 (93~96) | 96 (96) | 98 (98) | 2.33s | 122/122KB |
| a6fc2c3 | #22 본사 내용 | **76** (75~78) | **80** (80) | 96 (96~97) | 3.51s | **264/356KB** |
| 35283b0 | #24 V2 | **83** (82~84) | **82** (82) | 97 (97, 멈춤 회차 62 1회) | 3.25s | 219/328KB |
| 이 PR | 고침 | **95** (95~95) | **96** (96~96) | **98** (98~98) | 2.56s | 104/104KB |
| b148fa6 → 배포 준비 | 스크립트 묶기 | **98** (98~98) | **99** (99~99) | **99** (99~99) | 2.18s (2.11~2.20) | 104/104KB |

- **실제로 느려진 것**(측정 조건 문제 아님). 내려간 커밋은 #22. FCP 2.0s → 3.1~3.5s, LCP 렌더 지연 1.9s → 3.0~3.4s, TBT·CLS·이미지는 그대로, 늘어난 것은 글꼴 전송.
- 원인: PR #22 에서 `npm run fonts` 를 글이 없는 빌드로 다시 돌려 사이트 글자 조각(s)에서 글 목록 글자([가짜] 글 제목·분류 "내신분석"·"영재학교" 등)가 빠졌다. 통합 메인·센터 메인은 첫 페인트 전에 긴 페이지 전체를 배치하므로, 화면 아래 글 목록 글자 때문에 자주 쓰는 한글 조각(c1~c5, 각 30~40KB)을 3~7개 더 받았다. Lighthouse(느린 4G 계산)는 첫 페인트 전에 시작한 요청을 첫 페인트 시간에 넣는다. 실제 운영에서도 관리자가 쓴 글 제목의 새 글자마다 같은 일이 생긴다(s 조각에 미리 넣을 수 없는 글자).
- PR #22 담당 측정(94~96)은 PR 설명에 "로컬 미리보기"로만 적혀 있어 어떤 글로 빌드했는지 미확인 — 글이 s 조각에 든 글자뿐이었다면 이 조각을 받지 않아 높게 나온다. PR #24 담당 측정(81~87)은 가짜 글 빌드라 받았다. 같은 가짜 글 빌드로 다시 재면 #22 부터 내려가 있다.
- 고친 것: ① 첫 화면 뒤 칸 그리기 미룸(`content-visibility: auto`) — 첫 페인트 전에 아래 칸을 배치하지 않아 그 칸 글자의 조각을 받지 않는다. ② `npm run fonts` 의 k0 에 첫 화면 영문 라벨(italic 이라 빠져 있었음)과 빈칸을 넣어 첫 페인트 전 제목 글꼴 s 조각(21KB)을 받지 않게 했다. 디자인·내용·모션은 그대로.
- 남은 것(→ 아래 "스크립트 묶기"로 해결): 통합 메인 LCP 2.56s 로 목표 2.5초를 조금 넘는다(성능 95). 첫 페인트 전 글꼴은 k0 11.9KB + 본문 s 조각 Regular 43KB·Medium 29KB(+ 첫 화면 바로 아래 센터 선택 칸의 제목 글꼴 s 21KB). 더 줄이려면 본문 글꼴도 첫 화면 글자 조각을 따로 만드는 방법이 있다(조각 총량은 늘어남).

## 스크립트 묶기 (2026-12-04, 배포 준비)

- 측정(main b148fa6, 가짜 글 빌드, 5회): 통합 메인 LCP 2.56s — LCP 요소는 첫 화면 정물(`section#brand … img`), 단계는 응답 대기 452ms + **렌더 지연 2104ms**(이미지 로드 지연·시간 0ms — preload 로 이미 받음). 즉 이미지가 아니라 첫 페인트 전 요청 묶음이 늦췄다.
- 원인: Astro 는 컴포넌트 `<script>` 마다 파일을 따로 만든다. 통합 메인은 module 스크립트 10개 + 그것이 부르는 공용 조각 7개 = 17개 요청. Lighthouse 의 느린 4G 계산은 우선순위 High 인 스크립트를 렌더를 막는 것으로 치고, 공용 조각은 한 번 더 왕복해야 받는다. 실험: 스크립트를 빼면 FCP 2.11→1.81s, LCP 2.56→1.96s. favicon 404 요청 하나를 빼는 것은 2.48~2.56s 로 흔들려 부족했다.
- 고친 것: 빌드 뒤 페이지마다 module 스크립트를 rolldown(Vite 가 쓰는 번들러)으로 한 파일(`/_astro/p/page.<해시>.js`)로 묶는다 — `scripts/build/page-scripts.mjs`(astro.config.mjs 의 integrations). 실행 순서 같음, 동적 import(gsap·supabase)는 따로, 관리자 제외. 디자인·내용·동작 그대로(verify 36경로×6폭, 글·관리자·글쓰기 가짜 응답 시험 통과).
- 결과(5회 가운데, 흔들림): 통합 메인 98 · LCP **2.18s**(2.11~2.20), 송도센터 99 · 1.81s(1.81), 글 페이지 99 · 1.96s(1.96). 통합 메인 요청 36 → 20개. 첫 화면 JS 최대 14.1KB gzip.
- 끄기: astro.config.mjs 에서 `pageScripts()` 를 빼면 Astro 기본 출력.
- **미리받기 목록 고침(2026-12-07, 채점 R1)**: Vite 는 동적 import 옆에 함께 받을 조각 목록("_astro/supabase.<원래 해시>.js")을 글자로 넣는다. rolldown 은 이 글자를 모르므로 다시 묶은 뒤에도 원래 조각 이름이 남아, 브라우저가 쓰지 않는 원래 조각까지 받았다
  (통합 메인 · 센터 메인 · 목록: supabase 56KB 를 `/_astro/` 와 `/_astro/p/` 에서 두 번, 글 상세: 원래 조각 4개 약 68KB 더 — 글 상세 89점 · LCP 3.36s).
  `page-scripts.mjs` 의 `rewritePreload` 가 그 글자를 원래 모듈을 품은 새 조각 이름(`_astro/p/…`)으로 바꾼다. 빌드 결과물 검사(`budget.mjs` 8항)가 페이지에서 닿는 모든 JS(정적 · 동적 import · 미리받기 목록)를 모아
  같은 이름 조각 두 개 · 묶은 페이지의 묶음 밖 조각 · 없는 조각을 실패로 잡는다(자가 시험 4건). 전후 측정은 PR 설명.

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
