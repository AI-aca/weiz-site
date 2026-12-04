# 03. 디자인 시스템

토큰 파일: `design/tokens.css` → T0에서 `src/styles/tokens.css`로 복사해 사용.
본사 CI를 받으면 **색상 변수 값만** 바꾸면 전체가 바뀌도록 컴포넌트에는 변수만 쓴다.

## 방향

**원장님 결정(2026-12-01): 색·글꼴 시안 V2 "화이트 & 네이비"** — 흰 바탕, 깊은 네이비(제목·버튼·어두운 칸), 골드 포인트, 굵은 고딕 제목, 네이비 배경 정물 사진.
원장님 의견 "색감과 글꼴이 빛바래 보인다"에 대한 시안 4가지(초안 PR #23, `design/proposals/tones/README.md` — 병합하지 않은 브랜치 `AI-aca/design-tones`) 중 V2 를 골랐다.
구성(섹션 순서·내용)은 디자인 A 그대로이고 색·글꼴·이미지 톤만 바꿨다. 장식보다 여백과 글꼴로 고급스러움을 만든다는 원칙은 그대로다.
그라데이션 남발, 그림자 남발, 이모지, 형광색 금지.

(이전 방향 "에디토리얼 아이보리" — 아이보리 바탕·잉크 블랙·브라스·마루부리 제목 — 은 2026-11-29 ~ 2026-12-01 에 썼다. 값은 git 이력과 `design/reference` 시안 파일에 남아 있다.)

## 색 (시안 V2)

| 변수 | 값 | 용도 | 이전(아이보리) |
|---|---|---|---|
| `--c-bg` | `#FFFFFF` | 기본 바탕(흰색) | `#F6F3EC` |
| `--c-bg-alt` | `#F0F3F8` | 교차 섹션 바탕(옅은 청회색) | `#EDE8DC` |
| `--c-surface` | `#FFFFFF` | 카드 | `#FFFFFF` |
| `--c-ink` | `#0E2240` | 진한 글자·제목, 주요 버튼, 어두운 섹션 바탕(네이비) | `#1C1B19` |
| `--c-body` | `#2A3344` | 본문 설명 | `#4A463F` |
| `--c-muted` | `#4A5466` | 보조 글자 | `#5E5A52` |
| `--c-accent` | `#8F6410` | 골드 포인트(라벨, 번호, 화살표, 어두운 칸 버튼) | `#7A5C2E` |
| `--c-accent-soft` | `#E2BE6E` | 어두운 바탕·네이비 사진 위 라벨 | `#C9B48A` |
| `--c-line` | `#D3DAE5` | 구분선 | `#D9D3C5` |
| `--c-line-soft` | `#E4E9F0` | 약한 구분선, 스켈레톤 | `#E4DED1` |
| `--c-input-border` | `#8794A7` | 입력칸 테두리 (시안 `#95A1B3` 은 흰 바탕 2.6:1 이라 입력칸 경계 기준 3:1(WCAG 1.4.11)이 되게 조금 진하게) | `#BDB5A3` |
| `--c-on-dark` | `#FFFFFF` | 어두운 바탕 위 글자 | `#F6F3EC` |
| `--c-on-dark-muted` | `#C8D2E2` | 어두운 바탕 위 보조 글자 | `#CFC8B8` |
| `--c-on-dark-line` | `#2A4166` | 어두운 바탕 위 구분선 | `#3A3833` |
| `--c-on-dark-note` | `#A3B2C9` | 어두운 바탕 위 각주 | `#A9A294` |
| `--c-ink-raise` | `color-mix(--c-on-dark 6%, --c-ink)` ≈ `#1C2F4B` | 어두운 칸 안 한 단계 밝은 면(목표별 트랙 카드) | ≈ `#292826` |

모든 글자/바탕 조합은 WCAG AA(4.5:1, 큰 글자 3:1)를 만족해야 한다. 새 조합을 만들면 대비를 확인한다.

### 대비 (시안 V2 값, 2026-12-01 계산)

| 글자 / 바탕 | 대비 | | 글자 / 바탕 | 대비 |
|---|---|---|---|---|
| `ink` / `bg`·`surface` | 15.9 | | `on-dark` / `ink` | 15.9 |
| `ink` / `bg-alt` | 14.3 | | `on-dark-muted` / `ink` | 10.4 |
| `body` / `bg` | 12.7 | | `accent-soft` / `ink` | 9.0 |
| `body` / `bg-alt` | 11.4 | | `on-dark-note` / `ink` | 7.4 |
| `muted` / `bg` | 7.6 | | `on-dark` / `ink-raise` | 13.5 |
| `muted` / `bg-alt` | 6.9 | | `on-dark-muted` / `ink-raise` | 8.8 |
| `accent` / `bg`·`surface` | 5.3 | | `accent-soft` / `ink-raise` | 7.6 |
| `accent` / `bg-alt` | 4.7 | | `on-dark-note` / `ink-raise` | 6.3 |
| `on-dark` / `accent`(골드 버튼) | 5.3 | | `input-border` / `surface`(테두리, 글자 아님) | 3.1 |

## 글꼴 (시안 V2)

| 역할 | 토큰 | 글꼴 | 굵기 | 파일 |
|---|---|---|---|---|
| 제목·번호·숫자·영문 장식 라벨 | `--f-display`, `--f-accent`(같은 값) | Pretendard Bold (CSS 이름 `'WEIZ Display'`) | 700 (컴포넌트가 600·500 을 요청해도 이 이름에는 700 하나뿐이라 Bold 로 그려진다) | 원본 `fonts/source/Pretendard-Bold.woff2`(791KB) → 배포 `public/fonts/subset/Pretendard-Bold.*`(npm run fonts) |
| 본문·UI | `--f-body` | Pretendard | 400 / 500 | 원본 `fonts/source/Pretendard-Regular.woff2`, `-Medium` → 배포 `public/fonts/subset/` |

- 제목 글꼴을 본문과 다른 CSS 이름으로 둔 까닭: 같은 `'Pretendard'` 에 700 을 넣으면 본문의 굵기 짝짓기(600 → 700 등)가 바뀌고, 제목에서 400·500 을 요청한 자리가 가늘게 나온다. 시안처럼 제목 자리는 모두 Bold 로 보이게 했다.
- 영문 장식(`Mathematics & Science`, `Songdo Center`, 번호 01…, `Plan/Do/Check/Action`)은 시안 V2 대로 Cormorant 대신 제목 글꼴(굵은 고딕). 이탤릭 자리는 브라우저가 기울여 그린다(시안과 같음).
- 첫 화면 preload 는 `Pretendard-Bold.k0.woff2` 하나(7.7KB, 이전 `MaruBuri-SemiBold.k0` 14.7KB).
- **MaruBuri·Cormorant Garamond 는 더 쓰지 않는다**: 조각(`public/fonts/subset`)과 preload 를 배포에서 뺐다. 원본(`fonts/source/MaruBuri-*`, `CormorantGaramond*`)과 라이선스 원문은 남겨 두었다(지울지는 원장님 결정 후).
- 라이선스: 프리텐다드 = SIL OFL 1.1(Bold 포함, 원문 `public/fonts/licenses/Pretendard-OFL.txt`). 이전에 쓰던 마루부리 = 네이버 나눔글꼴 라이선스, Cormorant = SIL OFL.

## 글자 크기 (모바일 → PC)

| 이름 | 모바일 | PC(1024+) | 글꼴 | 행간 | 자간 |
|---|---|---|---|---|---|
| display (히어로) | `clamp(34px, 8.6vw, 80px)` | 최대 80px | 제목 글꼴(Pretendard Bold) | 1.3 | -0.03em |
| h2 (섹션 제목, `.h-section`) | 28px | 36–44px | 제목 글꼴 | 1.3 | **-0.03em**(시안 V2, 고딕은 명조보다 좁혀야 단단해 보인다) |
| h3 (카드 제목) | 19–21px | 22–24px | 제목 글꼴 | 1.45 | 0 |
| stat (실적 숫자) | 34–40px | 52px | 제목 글꼴 | 1.1 | 0 |
| body-lg | 16px | 18px | Pretendard 400 | 1.75 | 0 |
| body | **16px**(시안 V2, 이전 15px) | 16px | Pretendard 400 | 1.75 | 0 |
| label (영문 대문자) | 12px, letter-spacing 0.2em | 13px | Pretendard 400 | — | 0.2em |
| caption / 각주 | 12–13px | 13px | Pretendard 400 | 1.6 | 0 |
| input | **16px 고정** | 16px | Pretendard 400 | — | — |

## 간격 · 레이아웃

- 최대 폭 1320px(디자인 A, 이전 1240px), 좌우 여백 모바일 20px / 768px+ 40px
- 섹션 위아래 여백 모바일 56–64px / PC 120px(`--section-y`)
- 브레이크포인트: 768px(태블릿), 1024px(PC). **모바일 기본, `min-width`로 확장.**
- 그리드: 모바일 1열 → 768px 2열 → 1024px 4~5열(실적 4열, 센터 5열)
- 모서리: 기본 0(각진 에디토리얼 톤), 칩·알약 버튼만 999px

## 컴포넌트 규격

| 컴포넌트 | 규격 |
|---|---|
| 상단 헤더 | `position: sticky; top: 0`, 높이 60px, 바탕 `--c-bg`, 아래 1px 선 |
| 햄버거 메뉴(모바일) | 44×44 버튼, 펼치면 헤더 아래로 목록(항목 높이 52px, 18px 글자) |
| 센터 메뉴 칩(센터 페이지) | 헤더 아래 48px 띠, 가로 스크롤, 스크롤바 숨김, 항목 높이 44px |
| 하단 고정 바(모바일 전용) | `position: sticky; bottom: 0`, 높이 56px + `env(safe-area-inset-bottom)`, 3칸: 전화 · 카카오톡 · 예약하기(네이비 `--c-ink` 바탕) |
| 주요 버튼 | 높이 52–56px, 바탕 `--c-ink`, 글자 `--c-on-dark`, 15–16px |
| 보조 버튼 | 높이 52px, 1px `--c-ink` 테두리, 투명 바탕 |
| 입력칸·선택칸 | 높이 52px, 1px `--c-input-border`, 글자 16px, 라벨은 위에 13px |
| 체크박스 | 22×22, 라벨 포함 터치 영역 44px |
| 세그먼트 탭(수학/과학) | 2칸, 높이 48px, 선택=네이비 바탕(어두운 칸 위에서는 선택=흰 바탕, `tone="dark"`) |
| ~~강좌 카드~~ | (수강신청 기능을 없애 쓰지 않음, 2026-11-30) |
| ~~후기 카드~~ | (수강후기 칸을 없애 쓰지 않음. 같은 가로 스크롤 규격은 센터 이야기 카드가 씀: 모바일 78% / 768px 44% / 1024px 3열) |
| 실적 숫자 블록 | 어두운 섹션, 2×2(모바일) → 4열(PC), 숫자 아래 라벨, 하단 각주 |

## 디자인 A — 정물 사진 잡지형 (원장님 선택 2026-11-30)

원장님 의견 "고급스럽지만 비어 있는 느낌"에 대해 시안 A(`design/proposals/A.html`, 초안 PR #16)를 골랐다. 장식보다 여백과 글꼴로 고급스러움을 만든다는 방향은 그대로 두고, **빈 상자를 정물 사진으로 채우고 칸마다 배치를 달리한다.**

### 추가·변경한 토큰 (`src/styles/tokens.css`)

| 토큰 | 값 | 용도 | 대비 |
|---|---|---|---|
| `--c-ink-raise` | `color-mix(--c-on-dark 6%, --c-ink)` ≈ `#292826`(시안 V2 에서는 ≈ `#1C2F4B`) | 어두운 칸 안 한 단계 밝은 면(목표별 트랙 카드) | 그 위 `--c-on-dark` 13.3:1 · `--c-on-dark-muted` 8.8:1 · `--c-accent-soft` 7.3:1 · `--c-on-dark-note` 5.8:1 (시안 V2 값은 위 "대비" 표) |
| `--container` | 1240 → **1320px** | PC 바깥 폭(여백이 넓어 보이지 않게) | — |
| `--section-y` (1024+) | 104 → **120px** | PC 섹션 위아래 | — |
| `--measure` | 720px | 글 본문 읽기 폭 | — |
| `--hero-max` | 760px | PC 첫 화면 이미지 최대 높이 | — |
| `--fs-display-pc` | 76px | PC 통합 메인 첫 화면 제목 | — |

새 색(hex)은 만들지 않았다. 새로 쓴 글자/바탕 조합: `--c-on-dark` on `--c-accent`(브라스 버튼) 5.6:1, `--c-accent` on `--c-bg-alt` 5.1:1.

### 공용 글자 모양 (`src/styles/global.css`)

| 클래스 | 모양 | 쓰는 곳 |
|---|---|---|
| `.h-section` | 제목 글꼴(시안 V2 Pretendard Bold), `--fs-h2`(PC 44px), 행간 1.3, 자간 -0.03em | 섹션 제목. **영문 대문자 라벨(eyebrow) 없이 큰 제목 하나로 시작한다** |
| `.kicker` | 14px 500 골드(`--c-accent`) | 제목 위 한글 작은 머리(예: "다섯 개 센터", "송도센터 소식") |
| `.numeral` | 제목 글꼴 22px 골드(시안 V2, 이전 Cormorant) | 번호(01, 02 …) |
| `.more-link` | 15px 500, 밑줄 1px, 높이 44px | "전체 보기 →" |
| `.fill-img` | 이미지가 상자를 채움(object-fit: cover) | `<Picture class="fill-img">` |

### 새 공용 컴포넌트 (`src/components/common/`)

| 컴포넌트 | 규격 |
|---|---|
| `Picture.astro` | `<picture>` AVIF + WebP srcset, `width/height` 지정(CLS 방지). `priority` 면 eager + `fetchpriority="high"`, 아니면 lazy. `art` 로 넓은 화면 구도 바꾸기(min-width) |
| `ImagePreload.astro` | 첫 화면 정물 AVIF preload(페이지 `slot="head"`). Picture 와 같은 name·sizes 를 넘긴다 |
| `ImageBand.astro` | 한 문장(제목 글꼴 26 → 44px, 위 골드 선) + 화면 폭 정물 띠(220 → 340 → 최대 480px). 교차 바탕. 시안 V2 부터 위아래 끝을 흐리지 않는다(네이비 사진을 밝은 바탕으로 흐리면 경계가 회색으로 탁해진다) |
| `PageHead.astro` | 하위 페이지 머리말: `kicker`(선택) + `.h-section` h1 + 설명(읽기 폭) |

### 칸 구성 문법

- 섹션마다 몸통 배치를 바꾼다: 가로 분할(PC 왼쪽 제목 4 : 오른쪽 내용 8 — 센터 선택·교육 방식·예약·센터 과정), 이미지 띠, 이미지 카드, 어두운 3칸, 타임라인, 큰 카드 + 작은 카드.
- 어두운 칸은 페이지마다 하나 이상: 통합 메인 = 목표별 트랙(+실적), 센터 = 학년별 로드맵(+실적). 어두운 칸의 버튼은 골드(`--c-accent`, 이전 이름 브라스) 바탕.
- 브라스 포인트: 번호, 타임라인 선·원(첫 단계 채움), 트랙 카드 윗선, 분류 표시.
- **자료가 0건인 칸은 감춘다**(통합 공지·실적·설명회·입시정보). 예외: 센터 페이지의 센터 이야기·공지사항은 칸·칩을 그대로 두고 "준비 중입니다"를 보인다(원장님 결정 2026-12-05, docs/05). 실적은 숫자가 있는 카테고리만 보인다('—' 칸을 드러내지 않는다).
- 통합 메인 휴대폰 길이(시안 V2 적용 때 추가): 프로그램(초등·중등 단계), 학년별 과정표(학년 구간 카드), 학습 관리(초등·중등 칸)는 **1024px 아래에서 접는다.** 진짜 `<details>`/`<summary>`(`src/components/hub/fold.css`·`fold.ts`). 접히면 머리(단계·제목)와 과정·항목 이름만, 펼치면 대상 학년·설명. HTML 은 펼친 채로 나가 JS 가 실패하거나 검색 엔진이 읽을 때는 다 보이고, PC 는 늘 펼친 채(높이 그대로). 390px 가짜 글 빌드 기준 13,619 → 11,193px.
- 글 카드(`PostCard`): 대표 이미지(없으면 분류별 기본 정물) · 분류(골드) · 날짜 · 제목(본문 글꼴 500, 관리자가 쓴 글자라 제목 글꼴 조각을 새로 받지 않게) · 요약 2줄. 통합 메인 입시정보는 첫 카드를 크게(PC 2:1:1:1), 센터 이야기는 첫 카드를 2×2.
- 글 페이지: 대표 이미지는 960px, 글자는 읽기 폭 720px(`--measure`), 본문 행간 1.85, 제목 PC 44px.

## 이미지 사용 규칙 (시안 V2, 2026-12-01)

- **정물 이미지**(황동 컴퍼스, 유리 기구, 종이 다면체 등, 미리 만든 AI 생성 이미지)만 쓴다. 사람·교실 사진, 무료 스톡 이미지 금지. 새 이미지가 필요하면 만들지 말고 목록으로 요청한다.
- 시안 V2 부터 정물은 **네이비 배경**(어두운 청색 종이 위 황동·유리·흰 종이)이다. 흰 바탕 위에 어두운 사진이 놓이므로 사진 칸은 테두리·흐림 없이 또렷한 사각형으로 둔다. 네이비 칸(목표별 트랙·실적·푸터) 안에는 사진을 넣지 않는다(경계가 사라진다).
- 정물은 **장식·분위기용**이다. alt 는 장식이면 빈 값, 내용을 전하는 자리면 보이는 그대로("네이비 바탕 위 유리 플라스크 두 개와 프리즘"). "우리 교실", "수업 모습"처럼 실제 장면인 것처럼 설명하지 않는다. 센터별 정물은 그 지역을 뜻하지 않는다.
- 원본: `images/source/v2/*.jpg`(시안 V2, 재생성용, 배포 안 함). 디자인 A 원본 `images/source/*.jpg` 는 V2 원본이 아직 없는 자리의 임시본(시안 보정: 화이트밸런스 R·G·B 0.96·0.99·1.04, 대비 1.16)에만 쓴다 — 임시본은 `src/data/image-manifest.json` 에 `temporary: true` 로 표시되고 `npm run images` 끝에 목록이 나온다.
- 배포본: `npm run images`(scripts/images.mjs)가 주제가 화면을 채우게 잘라 `public/img/{이름}-{폭}.avif·.webp` 와 `src/data/image-manifest.json` 을 만든다. 원본보다 크게 만들지 않는다(원본 최대 1376px).

| 자리(이름) | 시안 V2 원본 |
|---|---|
| 통합 메인 첫 화면 PC(`hero-wide`) · 휴대폰(`hero-tall`) | `V2-hero-wide.jpg` · `V2-hero-tall.jpg` |
| 이미지 띠 통합(`band-hub`) · 센터(`band-center`) | `N1-band-hub.jpg` · `N2-band-center.jpg` |
| 프로그램 수학 카드(`program-math`) · 과학 카드(`program-science`) | `N3-math-card.jpg` · `V2-card.jpg`(플라스크와 프리즘) |
| 통합 메인 예약 칸(`reserve`) | `N4-reserve.jpg` |
| 센터 첫 화면(`center-c1`~`c5`) — 송도 C1 · 청라 C2 · 시흥배곧 C3 · 김포한강 C4 · 산본 C5 | `C1-center.jpg` ~ `C5-center.jpg` |
| 글 기본 이미지 입시정보(`post-admission`) · 내신분석·내신 우수자(`post-analysis`) · 수업 모습·그 밖의 센터 이야기(`post-class`) · 공지(`post-notice`) · 행사(`post-event`) | `P1-admission.jpg` · `P2-analysis.jpg` · `P3-class.jpg` · `P4-notice.jpg` · `P5-event.jpg` |
| 공유 미리보기 바탕 | `O1-share.jpg` |

- 배정표: `src/data/visuals.json` — 센터별 첫 화면 정물(C1~C5), 글 분류별 기본 이미지(위 표), alt.
- 첫 화면 정물만 `priority` + `ImagePreload`, 나머지는 lazy. 첫 화면 이미지 파일당 60KB 상한은 `npm run check`(성능 예산)가 검사한다(시안 V2 최대 35.2KB, 휴대폰 첫 화면 770px WebP — 네이비 사진은 아이보리보다 무늬가 많아 커졌다).
- 공유 미리보기(og:image): `npm run og`(scripts/og.mjs)가 O1 정물 위에 브랜드명·한 줄을 제목 글꼴로 얹어 `public/og/default.jpg`(기본), `public/og/{센터}.jpg`(센터명) 1200×630 을 만든다. 네이비 O1 위에서는 흰 글자·골드 선(어두운 칸 토큰), V2 O1 이 아직 없을 때는 디자인 A O1 보정본 위에 네이비 글자. 글 페이지는 글의 대표 이미지(없으면 센터판·기본판). 브랜드명(`src/lib/site.ts` BRAND)이 바뀌면 다시 실행한다.

## 사진 가이드 (원장님 촬영용)

> 디자인 A 적용(2026-11-30) 뒤 첫 화면·센터 사진 자리는 정물 이미지로 채웠다. 실제 촬영 사진을 받으면 어느 자리를 사진으로 바꿀지는 원장님이 정한다(바꿀 때도 아래 규칙을 따른다).

- **센터·학생·수업 사진 자리는 실제 촬영 사진만** 쓴다(히어로 수업 사진, 센터 강의실·외관 사진 등). 받기 전에는 `[자리표시]`로 둔다.
- **분위기·개념 이미지는 AI 생성 이미지를 쓸 수 있다.** 특정 센터·학생·수업을 나타내지 않는 장식·배경·공유 미리보기(OG) 그래픽에 한한다. 실제 센터·학생·수업처럼 보이는 장면은 AI로 만들지 않는다.
- **스톡(무료) 이미지 사용 금지.**
- 세로 4:5(히어로), 가로 4:3(센터) 비율로 촬영
- 저채도·자연광 톤으로 통일 보정, 학생 얼굴은 동의받은 경우만(뒷모습·손 위주 권장)
- 히어로는 6초 내외 짧은 무음 영상도 가능(용량 2MB 이하, `poster` 이미지 필수)

## 시안 참고

`design/reference/Hub.dc.html`, `Center.dc.html`의 인라인 스타일 값이 이 문서의 기준값이다. 차이가 있으면 이 문서를 우선한다.
