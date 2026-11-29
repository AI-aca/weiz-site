# AGENTS.md — 모든 AI 에이전트 공통 작업 지침

이 저장소에서 일하는 모든 에이전트(Claude Code, Codex, Cursor, Gemini 등)는 작업 전에 이 파일과 `HANDOFF.md`를 읽는다.

## 0. 읽는 순서

1. `HANDOFF.md` — 전체 요약과 원칙
2. 맡은 작업의 문서 (`docs/13-tasks-for-orca.md`에서 작업 번호 확인)
3. `docs/03-design-system.md`, `docs/09-mobile-and-performance.md` — 모든 화면 작업에 공통
4. 화면 작업이면 `design/reference/*.dc.html` 시안 마크업

## 1. 최우선 규칙

- **모바일 먼저.** CSS는 360px 기준으로 쓰고 `min-width` 미디어쿼리(768px, 1024px)로 넓힌다. `max-width` 쿼리로 모바일을 덧칠하지 않는다.
- **터치 영역 44px 이상**, 입력칸 `font-size: 16px` 이상(아이폰 자동 확대 방지), `user-scalable=no` 금지.
- **가로 스크롤 금지.** 넓은 표는 `overflow-x: auto` 상자 안에.
- **자동으로 넘어가는 슬라이드, 진입 팝업 금지.**
- **사실이 아닌 문구를 만들지 않는다.** 숫자·이름·주소·연혁·수상 등 확인되지 않은 정보는 `[대괄호 자리표시]` 그대로 둔다.
- **본사(와이즈만) 실적 문구를 쓰지 않는다.** 실적은 DB `results`(우리 5개 센터)만.
- **service_role 키를 프론트엔드에 넣지 않는다.** 브라우저에는 anon key만.
- 방문자 회원가입·로그인 화면을 만들지 않는다. 로그인은 `/admin`만.

## 2. 기술 규칙

- Astro(정적 출력) + TypeScript. 프레임워크 섬(React 등)은 꼭 필요한 곳만. 기본은 `.astro` + 순수 TS.
- 스타일: `src/styles/tokens.css`(= `design/tokens.css`)의 CSS 변수만 사용. 색상 hex를 컴포넌트에 직접 쓰지 않는다.
- 글꼴: `public/fonts/`의 woff2를 `@font-face`로 로드, `font-display: swap`. 마루부리는 제목에만(용량이 큼). 가능하면 서브셋/`unicode-range` 분할 고려.
- Supabase 클라이언트는 `src/lib/supabase.ts` 하나만 사용.
- 방문자 제출은 `.insert()`만 호출하고 `.select()`를 붙이지 않는다(조회 권한이 없어 실패함).
- 이미지: `loading="lazy"`(첫 화면 제외), `width/height` 지정, WebP/AVIF.
- 외부 스크립트 최소화. 지도는 "지도 열기" 링크(네이버/카카오맵)로 시작하고, 임베드는 탭 시 로드.
- 접근성: 진짜 `<button>`, `<a href>`, `<label>` 사용. 아이콘 버튼은 `aria-label`. 대비 4.5:1 이상.
- `prefers-reduced-motion: reduce`이면 모션 끔.

## 3. 폴더 소유권 (병렬 작업 충돌 방지)

| 작업 | 수정 가능한 경로 |
|---|---|
| T0 스캐폴드 | 전체 (먼저 끝내고 병합) |
| T1 통합 메인 | `src/pages/index.astro`, `src/components/hub/**` |
| T2 센터 페이지 | `src/pages/[center]/**`, `src/components/center/**` |
| T3 예약 폼 | `src/components/forms/**`, `src/lib/booking.ts`, `src/pages/reserve/**` |
| T4 관리자 | `src/pages/admin/**`, `src/components/admin/**`, `src/lib/admin/**` |
| T5 SEO | `src/components/seo/**`, `public/robots.txt`, `astro.config.*`의 sitemap 설정 |
| T6 모션 | `src/lib/motion.ts`, 각 섹션에 `data-motion` 속성 추가만 |
| T7 QA | 수정은 이슈로 보고, 직접 수정은 담당 작업 폴더 범위 안에서 |

공용 파일(`src/layouts/**`, `src/components/common/**`, `src/styles/**`, `src/lib/supabase.ts`)은 **T0 이후 수정하지 않는다.** 꼭 필요하면 변경 이유를 PR 설명에 적고 별도 커밋으로 분리한다.

## 4. 커밋 · PR 규칙

- 작업 번호를 접두어로: `T2: 센터 페이지 수강신청 탭`
- 한 PR = 한 작업. 다른 작업 폴더 파일이 diff에 섞이면 안 됨.
- PR 설명에 반드시 포함: 바꾼 것, 확인 방법(모바일 폭 스크린샷 360/390px), 남은 `[자리표시]` 목록.

## 5. 완료 전 셀프 체크

- [ ] 360px에서 가로 스크롤 없음
- [ ] 버튼·링크 높이 44px 이상
- [ ] 입력칸 16px
- [ ] 키보드 Tab으로 모든 조작 가능
- [ ] `prefers-reduced-motion`에서 모션 꺼짐
- [ ] 콘솔 에러 없음
- [ ] 지어낸 문구·숫자 없음
