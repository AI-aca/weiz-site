# AGENTS.md — 모든 AI 에이전트 공통 작업 지침

이 저장소에서 일하는 모든 에이전트(Claude Code, Codex, Cursor, Gemini 등)는 작업 전에 이 파일과 `HANDOFF.md`를 읽는다.

**규칙은 검사로 확인된다.** 아래 규칙 중 기계로 판단할 수 있는 것은 `npm run check`(정적 검사)와 `npm run verify`(화면 검사)가 강제하고, PR마다 CI가 같은 검사를 돌린다. 오류 문구에 이유와 고치는 방법이 나오므로 그대로 따른다. 검사를 끄거나 예외 주석으로 피하지 않는다.

## 0. 읽는 순서

1. `HANDOFF.md` — 전체 요약과 원칙
2. 맡은 작업의 문서 (`docs/13-tasks-for-orca.md`에서 작업 번호 확인)
3. `docs/03-design-system.md`, `docs/09-mobile-and-performance.md` — 모든 화면 작업에 공통
4. 화면 작업이면 `design/reference/*.dc.html` 시안 마크업

## 1. 최우선 규칙

- **모바일 먼저.** 360px 기준으로 쓰고 `min-width`(768px, 1024px)로 넓힌다. (검사됨)
- **터치 44px, 입력칸 16px, 핀치 줌 허용, 가로 스크롤 금지.** 넓은 표는 `overflow-x: auto` 상자 안에. (검사됨)
- **자동으로 넘어가는 슬라이드, 진입 팝업 금지.** 예외는 통합 메인 · 센터 첫 화면의 맨 위 넘김 화면 하나뿐이다(공용 `HeroCarousel`, 멈춤 단추 · 마우스 · 포커스 · 화면 밖 멈춤 · 움직임 줄이기에서 저절로 넘기지 않음 — 원장님 승인 계획서 `Hc4Wn8Tq2Lx6Vb9`, docs/10 "맨 위 넘김 화면"). 다른 곳에 새로 만들지 않는다.
- **사실이 아닌 문구를 만들지 않는다.** 숫자·이름·주소·연혁·수상 등 확인되지 않은 정보는 `[대괄호 자리표시]` 그대로 둔다. 과장·최상급 표현과 삭제된 문구는 검사로 막힌다(docs/11 6절).
- **본사(와이즈만) 실적 문구를 쓰지 않는다.** 실적은 DB `results`(우리 5개 센터)만.
- **브라우저에는 Supabase anon key만.** 관리자용 비밀 키 이름이 프런트엔드·빌드 결과에 나오면 검사가 실패한다.
- 방문자 회원가입·로그인 화면을 만들지 않는다. 로그인은 `/admin`만.
- **없앤 기능을 있는 기능처럼 쓰지 않는다.** 카카오톡 상담·채널(2026-12-12), 수강신청·수강후기·시간표·내신분석 칸(2026-11-30)은 원장님 결정으로 없앴다. 문서·코드 문자열·화면에 남으면 검사가 실패한다(결정 기록으로 남길 줄은 같은 줄에 "쓰지 않음"·"없앰"·"삭제"를 적는다). 카카오맵 · 카카오톡 공유 미리보기 · 센터 이야기 "내신분석" 분류는 지금 쓰는 것이다. (검사됨, `scripts/check/removed-features.mjs`)

## 2. 기술 규칙

- Astro(정적 출력) + TypeScript. 프레임워크 섬(React 등)은 꼭 필요한 곳만. 기본은 `.astro` + 순수 TS.
- 색은 `src/styles/tokens.css`의 `var(--c-…)`만, 크기는 px만. (검사됨)
- 페이지 틀: `src/layouts/HubLayout.astro`(통합 영역), `CenterLayout.astro`(센터 영역), 둘 다 `Base.astro` 위에 있다. 검색 메타는 `slot="head"`로 넣는다.
- 공용 컴포넌트: `src/components/common/`(SiteHeader, CenterHeader, BottomBar, Footer, Section, PageHead, Button, SkeletonBlock, Picture, ImagePreload, ImageBand).
- 센터 정보: `src/lib/centers.ts`의 `getCenters()` / `getCenter(id)`. 값이 없으면(null) 지어내지 말고 `[자리표시]`를 보여 준다.
- Supabase: `src/lib/supabase.ts`의 `getSupabase()`만 쓴다(null이면 조회 생략). 방문자 제출은 `.insert()`만. (둘 다 검사됨)
- 내부 링크는 끝 슬래시를 붙인다: `/songdo/`, `/reserve/?center=songdo`. (검사됨, docs/02)
- 글꼴: 제목·번호는 Pretendard Bold(`--f-display`, 시안 V2 2026-12-01), 본문은 Pretendard 400·500. 제목 글꼴은 제목에만(굵기 하나당 용량이 큼). 배포 글꼴은 `npm run fonts`가 원본(`fonts/source`)을 `unicode-range` 조각(`public/fonts/subset`)과 `src/styles/fonts.css`로 만든다. 직접 고치지 말고, 화면 글이 바뀌면 `npm run fonts`(DB 없음 · 가짜 글 · 운영 자료 세 상태를 빌드해 글자를 모은다 — 빈 상태 문구까지) → `npm run build`(안 돌려도 글자는 깨지지 않고 조각만 더 받는다). `npm run check`(첫 페인트 전 글자 10항)는 세 빌드 모두에서 통과해야 한다.
- preload 는 첫 화면 제목 조각(`Pretendard-Bold.k0.woff2`, 시안 V2 제목 글꼴) 하나만. 첫 화면 JS·preload 글꼴 용량 상한, 렌더를 막는 CSS 용량, 첫 화면 제목 글자의 k0 포함, 통합 메인·센터 메인의 첫 화면 뒤 칸 그리기 미룸(`content-visibility: auto`)은 `npm run check`가 검사한다(`scripts/check/budget.mjs`, docs/09).
- 이미지: `loading="lazy"`(첫 화면 제외), `width/height` 지정, WebP/AVIF. 정물 이미지는 `src/components/common/Picture.astro` 로 넣고, 원본(`images/source`)을 바꾸면 `npm run images`, 브랜드명·센터가 바뀌면 `npm run og`(공유 이미지). 배정은 `src/data/visuals.json`, 규칙은 docs/03 "이미지 사용 규칙". 첫 화면 이미지 용량 상한도 `npm run check` 가 검사한다.
- 외부 스크립트 최소화. 지도는 "지도 열기" 링크(네이버/카카오맵)로 시작하고, 임베드는 탭 시 로드.
- 접근성: 진짜 `<button>`, `<a href>`, `<label>`, 아이콘 버튼은 `aria-label`. (axe 로 검사됨)
- `prefers-reduced-motion: reduce`이면 모션 끔. 이 설정에서 숨은 채 남는 요소는 verify 가 잡는다.
- 화면에서 숨기고 스크린리더만 읽게 할 글자는 `.sr-only` 클래스를 쓴다.

## 3. 폴더 소유권 (병렬 작업 충돌 방지)

| 작업 | 수정 가능한 경로 |
|---|---|
| T0 스캐폴드 | 전체 (먼저 끝내고 병합) |
| T1 통합 메인 | `src/pages/index.astro`, `src/components/hub/**`, `src/pages/results/**`, `src/pages/events/**`, `src/pages/admission/**`, `src/pages/notices/**`, `src/pages/rss.xml.ts` |
| T2 센터 페이지 | `src/pages/[center]/**`, `src/components/center/**`, `src/data/roadmap.json`(docs/05) |
| T3 예약 폼 | `src/components/forms/**`, `src/lib/booking.ts`, `src/pages/reserve/**`, `src/pages/privacy/**` |
| T4 관리자 | `src/pages/admin/**`, `src/components/admin/**`, `src/lib/admin/**`, `supabase/storage-policies.sql`, `supabase/functions/invite-admin/**`, `supabase/functions/ai-write/**`, `supabase/functions/_shared/**`(src/lib 복사본 — `node scripts/sync-shared.mjs`), `supabase/ai-write.sql`, `public/admin/**`(관리자 화면만 쓰는 정적 파일 — 사진 가리기 자동 찾기의 같이 둔 라이브러리 · 모델), `docs/07`(docs/13 T4) |
| T5 SEO | `src/components/seo/**`, `public/robots.txt`, `astro.config.*`의 sitemap 설정 |
| T6 모션 | `src/lib/motion.ts`, 각 섹션에 `data-motion` 속성 추가만 |
| T7 QA | `QA-REPORT.md`. 수정은 이슈로 보고, 직접 수정은 담당 작업 폴더 범위 안에서 |
| 모든 작업 | `verify/routes.json`(검사 대상 경로·섹션 id 추가), `verify/fake-data.mjs`(시험용 [가짜] 글·센터) |

- 공용 파일(`src/layouts/**`, `src/components/common/**`, `src/styles/**`, `src/lib/supabase.ts`, `src/lib/centers.ts`, `src/lib/site.ts`, `package.json`, 그리고 글 공용 코드 `src/lib/posts.ts`·`posts-build.ts`·`posts-data.ts`·`post-body.ts`·`post-template.ts`(글 틀 등록부·틀 공통 그리기)·`post-newsletter.ts`(소식지 틀)·`holidays.ts`·`src/data/holidays.json`(공휴일 자료)·`text-guard.ts`(보이지 않는 글자 검사)·`ai-guard.ts`(AI 문장 검사 · 가리기, 서버 함수가 `supabase/functions/_shared` 복사본으로 씀)·`src/components/posts/**`)은 **T0 이후 수정하지 않는다.** 꼭 필요하면 PR 설명에 `## 공용 파일 변경 이유` 절을 쓰고 별도 커밋으로 분리한다.
- 영역끼리 import 하지 않는다: `components/hub` · `center` · `forms` · `admin` 은 서로 기대지 않고 공용(`components/common`, `components/posts`, `lib`)만 쓴다. `components/posts`(글 카드·목록·글 페이지 틀)는 영역에 기대지 않는다. 예외로 페이지·hub·center 는 `components/forms/` **바로 아래 파일**(공개 컴포넌트, 예: `BookingForm.astro`)을 import 할 수 있다. forms 의 하위 폴더는 forms 내부용이다. (검사됨)
- 브랜치 이름의 마지막 부분을 `t1-…` ~ `t7-…`로 시작하면(예: `AI-aca/t2-center`) CI가 위 표 밖 파일 변경을 실패 처리한다. 표는 `scripts/check/ownership.mjs`(자가 시험 포함)와 같이 고친다.

## 4. 커밋 · PR 규칙

- 작업 번호를 접두어로: `T2: 센터 페이지 센터 이야기 칸`. 여러 영역을 고치는 작업은 정해진 접두어(예: `구성: `)를 쓴다.
- 한 PR = 한 작업. 다른 작업 폴더 파일이 diff에 섞이면 안 됨. (t1~t7 브랜치는 검사됨)
- PR 설명에 반드시 포함: 바꾼 것, 확인 방법(`npm run verify` 결과와 360/390px 캡처), 남은 `[자리표시]` 목록(`npm run placeholders`).

## 5. 검사 명령

| 명령 | 하는 일 |
|---|---|
| `npm run build` | 정적 빌드(`dist/`). `.env`가 없어도 센터 폴백 데이터로 성공한다. |
| `npm run check` | 타입(astro check) · CSS(stylelint) · 코드(eslint) · 저장소 규칙(`scripts/check/rules.mjs`) · 규칙 자가 시험. `dist/`가 있으면 빌드 결과와 성능 예산(첫 화면 JS·preload 글꼴)도 검사한다. |
| `npm run verify` | `dist/`를 미리보기 서버로 띄워 `verify/routes.json`의 모든 경로를 폭 360·390·430·768·1024·1440에서 검사(가로 스크롤, 터치 44px, 입력 16px, axe, 콘솔 오류, 동작 줄이기 숨김, 섹션 id). 결과·캡처: `reports/verify/`. 일부만: `npm run verify -- --routes hub --widths 360`. 가려짐(covered: 맨 위 넘김 화면 조작 칩 · 헤더/하단 바 밑에 깔린 요소)은 `heightsByWidth`의 휴대폰 높이(360×640 · 390×664 · 390×844 · 768×1024 · 1280×720)에서 맨 위와 맨 끝을 재고, 단추 · 칩 글자 꺾임(wrap)도 본다. Tab 포커스 가림(C4)은 기본 불합격(WCAG 2.4.11), `-- --warn-focus` 면 경고만(`report.json` `focusWarnings`). 검사 자체의 자가 시험: `npm run verify:selftest` |
| `npm run capture` | 캡처 자동 찍기 + 기준선과 달라진 장만 목록: 통합 메인 · 센터 메인 × 6개 화면 크기 × 장면(넘김 화면 장면을 모두 넘겨 찍음 + 맨 끝), 주요 하위 페이지 × 3개 크기. 결과 `reports/capture/changed.md`(달라진 장만 표) · `changed.json`. 기준선은 저장소 밖 `~/weiz-qa/baselines/main`(`WEIZ_BASELINE_DIR`), main 병합 뒤 main 빌드에서 `-- --update-baseline`. 포트 `CAPTURE_PORT`(기본 4339). 총괄 · 채점자는 캡처 전부가 아니라 달라진 장만 본다(scripts/capture-diff.mjs) |
| `npm run images` | `images/source` 원본 → `public/img` AVIF·WebP(srcset) + `src/data/image-manifest.json` (scripts/images.mjs) |
| `npm run og` | 공유 미리보기 `public/og/*.jpg` 1200×630 (scripts/og.mjs, Playwright chromium 필요) |
| `npm run lighthouse` | Lighthouse 모바일 5회 가운데 값(통합 메인·송도센터·글 페이지). 먼저 `node scripts/build-fake.mjs`. 결과 `reports/lighthouse/summary.md`. 빌드·verify 와 동시에 돌리지 않는다(docs/09 "측정 방법") |
| `npm run placeholders` | 빌드 결과의 `[자리표시]`를 페이지별로 모아 `reports/placeholders.md`로 출력 |
| `npm run check:ownership` | 현재 브랜치의 폴더 소유권 검사(CI와 같음) |
| `npm run ci:local` | 이 컴퓨터에서 CI 와 같은 묶음: build → check(`--require-dist`) → 정적 점검 → 채점 자가 시험 → verify 자가 시험 → 단위 시험(자동 탐색) → 헛시험 잡기(`check:tests`) → verify → 디자인 점검. `-- --with-capture` 는 끝에 `npm run capture` 단계를 더한다(PR 검수 직전). `-- --fast` 는 정적 검사 + 단위 시험만, `-- --with-e2e` 는 가짜 글 빌드 → 브라우저 시험 8종(CI 와 같은 목록, 한 번에 하나) → 일반 build 로 되돌림까지. 포트 4321 을 쓰지 않는다(`CI_LOCAL_PORT_BASE`, 기본 4460). 통과 단계는 한 줄만 찍고 전체 출력은 `reports/ci-local/<단계>.log`, 결과 요약(커밋 · 작업 폴더 깨끗함 · 단계별 건수 · 시간)은 `reports/ci-local/summary.json`. 브라우저 시험이 실패하면 한 번 더 돌리고, 다시 돌려 통과하면 표에 '통과(재시도)' · summary 의 `flaky` 에 남긴다(첫 시도 로그 `<단계>.try1.log`, 끄려면 `--no-retry`). 실패한 단계만 다시: `-- --only <단계,단계>` (scripts/ci-local.mjs) |
| `npm run check:staged` | 커밋 전 1~2초 검사: 스테이징된 파일의 UTF-8(BOM 없음) · 깨짐 문자(U+FFFD) · CSS rem · 비밀 키 꼴 · 없앤 기능 낱말 · `node --check`. `-- --changed` 는 add 하지 않은 수정 파일까지, `-- --range origin/main` 은 그 뒤 커밋에서 바뀐 파일(scripts/pre-commit-check.mjs) |
| `npm run check:conflicts` | 병합 충돌 미리 검사: 최신 origin/main 을 받아 `git merge-tree --write-tree` 로 실제 충돌을 본다(작업 폴더를 건드리지 않음, 충돌이면 실패). 열린 다른 PR 과 같은 파일을 고치면 경고만. 오프라인 · gh 실패면 알리고 넘어간다(scripts/check-conflicts.mjs) |
| `npm run check:tests` | 헛시험 잡기: origin/main 뒤에 바뀐 시험 파일의 늘 참인 단언 · 단언 없는 시험 · 빈 catch 삼킴(1단계, 1초 안)과, 임시 git worktree 에서 수정된 소스만 기준으로 되돌려 바뀐 단위 시험이 실제로 실패하는지(2단계 — 그대로 통과하면 헛시험 의심으로 실패). 작업 폴더는 건드리지 않는다. 문서 · 새 파일 전용은 건너뛰고, 동작이 같은 정리는 `-- --allow-refactor` 또는 커밋 트레일러 `Refactor-Only: <사유>`(경고로 남김). `ci:local` 기본 · `--with-e2e` 에 들어 있다(scripts/check-mutation.mjs) |
| `npm run check:summary` | 채점자용: 작성 작업공간의 `reports/ci-local/summary.json` 을 믿어도 되는지 7조건(파일 · tool · commit 40자 일치 · clean · ok · 일부 실행 아님 · 모드 — 화면 PR 은 with-e2e)으로 가린다. 통과면 같은 묶음을 다시 돌리지 않고, 실패면 위반 이름을 찍고 다시 돌린다. `-- --summary <경로> [--ui]`(scripts/check/verify-summary.mjs, 채점표 틀 docs/quality/review-template.md) |
| `npm run hooks:install` | 작업공간마다 한 번: `git config --local core.hooksPath .githooks`. 이후 `git push` 때마다 올릴 커밋의 바뀐 파일 검사(check:staged `--range`) + 병합 충돌 검사를 돌리고 실패하면 push 를 막는다. 모든 워커 작업공간(git worktree)에 같이 적용된다(scripts/install-hooks.mjs, .githooks/pre-push) |
| `npm run test:unit` | 단위 시험 자동 탐색 실행(CI 와 같은 목록 — `node scripts/check/unit-tests.mjs` 로 목록 · 뺀 파일 확인) |
| `node scripts/build-fake.mjs` | 시험 전용 가짜 Supabase([가짜] 글)로 빌드 — 정적 글 페이지가 생긴다. 그 뒤 `node --test src/components/posts/tests/posts.e2e.mjs`, `node --test src/components/center/tests/fake-data.test.mjs`. 실제 DB 에 닿지 않는다. 끝나면 `npm run build` 로 다시 빌드 |

- 처음 한 번: `npm ci` → `npx playwright install chromium`.
- 순서: `npm run build` → `npm run check` → `npm run verify`.
- **PC 에서는 `npm run check` · `npm run test:unit` · 바꾼 곳에 관련된 단계(`npm run ci:local -- --only <단계>`, 글쓰기 시험은 `EDITOR_ONLY=<정규식>`)만 돌린다. 전체 `ci:local -- --with-e2e` · `--admin-e2e` 는 PC 에서 돌리지 않고 GitHub 검사(.github/workflows/ci.yml)로 대신한다.** push 전 빠른 검사는 `npm run hooks:install` 뒤 자동으로 돈다(`ci:local -- --fast` 와 같은 정도). PR 을 올린 뒤 CI 를 기다리며 턴을 잡지 않는다 — 결과는 총괄 · 채점자가 GitHub 에서 본다. PR 설명에 `reports/ci-local/summary.json` 의 `verdict` · `commit` · `clean` 을 적는다(`flaky` 가 비어 있지 않으면 그 단계 이름도).
- 새 경로나 주요 섹션을 만들면 `verify/routes.json`에 추가한다.

### 공통 제약 (워커 지시문에 다시 적지 않는다 — "AGENTS.md 5절 공통 제약"이라고만 쓴다)

1. **포트 4321 금지.** 시험 · 미리보기 서버는 `npm run ci:local` 이 고른 포트(기본 4460~4471, 차 있으면 20씩 올림)를 쓴다.
2. **브라우저 시험은 한 번에 하나.** `node --test --test-concurrency=1`(workers=1), 단계도 순서대로. 다른 작업공간과 동시에 `ci:local -- --with-e2e` · `--admin-e2e` 를 돌리지 않는다.
3. **운영 DB 는 읽기만.** 브라우저 시험은 가짜 Supabase(127.0.0.1)만 보고, `ci:local` 은 어느 단계에도 `WEIZ_LIVE_INSERT` 를 넘기지 않는다. 운영 조회는 `--with-live`(읽기 전용)뿐.
4. **올리기 전 관문.** `npm run hooks:install`(한 번) → push 때 자동 검사, PR 전 `ci:local` 의 `summary.json`(`verdict` · `commit` · `clean`)을 PR 설명에. 채점자는 `npm run check:summary -- --summary <작성 작업공간 summary.json>` 이 통과하면 같은 묶음을 다시 돌리지 않고, 채점표는 `docs/quality/review-template.md` 틀로 쓴다.
5. **PC 에서 전체 묶음 금지.** PC 에서는 `npm run check` · `npm run test:unit` · 관련 단계(`--only` / `EDITOR_ONLY`)만. 전체 `ci:local -- --with-e2e` 는 GitHub 검사로 대신한다. PR 을 올린 뒤 CI 를 기다리며 턴을 잡지 않는다.
- 규칙을 바꾸거나 늘릴 때는 `scripts/check/selftest.mjs`에 통과·실패 예시를 함께 넣는다.

## 6. 완료 전 셀프 체크

- [ ] `npm run build`, `npm run check`, `npm run verify` 통과 (PC 에서는 `npm run check` · `npm run test:unit` · 관련 단계만, 전체 브라우저 시험은 PR 의 GitHub 검사)
- [ ] 키보드 Tab으로 모든 조작 가능
- [ ] 지어낸 문구·숫자·본사 실적 없음
- [ ] 시안(`design/reference`)과 섹션 순서·수치 대조
