# 13. Orca 작업 분할 · 붙여넣기용 프롬프트

Orca(stablyai/orca)는 여러 코딩 에이전트(Claude Code, Codex, Cursor, Gemini 등)를 **각자 별도 git worktree**에서 나란히 돌리는 도구다. 아래처럼 나누면 에이전트끼리 파일이 겹치지 않는다(폴더 소유권: `AGENTS.md` 3절).

## 0. 사전 준비 (사람)

1. GitHub에 빈 저장소 생성 (예: `weiz-site`) → 이 인수인계 폴더 내용을 그대로 첫 커밋
2. Orca 설치(macOS/Windows/Linux), 쓰는 에이전트(Claude Code 등) 구독·로그인 확인
3. Orca에서 저장소 열기
4. Supabase 프로젝트 생성·`schema.sql` 실행·`.env` 준비 (HANDOFF.md 8절)

## 1. 실행 순서

```
T0 스캐폴드 (단독)  ──병합──▶  T1 통합 메인 ┐
                              T2 센터 페이지 ├─ 병렬
                              T3 예약 폼     │
                              T4 관리자      │
                              T5 SEO        ┘
                                   │ 병합
                              T6 모션 → T7 QA
```

같은 작업을 에이전트 2개에 동시에 맡겨 결과를 비교하는 방식(경쟁 실행)은 **T1·T2 화면 작업**에 효과적이다. T0·T4처럼 구조를 정하는 작업은 하나만.

## 2. Orca 사용 방법

### 화면(GUI)으로
1. 작업마다 **New Worktree** 생성 (이름 예: `t1-hub`, `t2-center`)
2. 워크트리에 에이전트 지정 (예: T1 = Claude Code, T2 = Codex)
3. 아래 해당 작업의 프롬프트를 그대로 붙여넣기
4. 결과 비교 → 통과한 워크트리만 main에 병합

### 명령줄(CLI) 오케스트레이션으로
아래는 공개된 사용 예시의 형식이다. **버전마다 옵션이 다를 수 있으니 실행 전 `orca orchestration --help`로 확인할 것.**

```bash
orca orchestration run-create --objective "와이즈만 5개 센터 통합 홈페이지 1차 구현 (HANDOFF.md 기준)" --json

orca orchestration task-create --spec "T1: docs/13-tasks-for-orca.md 의 T1 프롬프트 수행" --json
orca orchestration task-create --spec "T2: docs/13-tasks-for-orca.md 의 T2 프롬프트 수행" --json
orca orchestration task-create --spec "T3: docs/13-tasks-for-orca.md 의 T3 프롬프트 수행" --json

# 각 작업을 별도 워크트리에서 (current 대신 새 워크트리 옵션 사용 권장)
orca orchestration worker-start --task <T1_id> --agent claude --json
orca orchestration worker-start --task <T2_id> --agent codex  --json
orca orchestration worker-start --task <T3_id> --agent claude --json

orca orchestration inbox --full   # 진행·완료 확인
```

---

## T0 스캐폴드 (단독, 먼저)

```
HANDOFF.md, AGENTS.md, docs/02, docs/03, docs/09 를 읽고 프로젝트 뼈대를 만들어라.

1. Astro(정적 출력) + TypeScript 프로젝트 생성. trailingSlash 정책 결정 후 docs/02에 기록.
2. design/tokens.css → src/styles/tokens.css, public/fonts 의 woff2 로 @font-face. 기본 리셋과 body 스타일.
3. 공용 레이아웃 src/layouts/Base.astro: <head>(viewport-fit=cover, 확대 금지 없음), 메타 슬롯, 글꼴 preload(제목용 1개).
4. 공용 컴포넌트 src/components/common/: SiteHeader(통합용), CenterHeader(센터명 ▾ 전환 + 칩 띠), BottomBar(모바일 전용 3칸), Footer(통합/센터 변형), Section, Button, SkeletonBlock.
5. src/lib/supabase.ts (PUBLIC_SUPABASE_URL / ANON_KEY), src/lib/centers.ts (빌드 시 centers 조회 + src/data/centers.fallback.json 폴백).
6. 라우트 껍데기: /, /[center] (getStaticPaths 5개), /results, /events, /privacy, /reserve, /admin/login, 404.
7. GitHub Actions 로 GitHub Pages 배포 워크플로우, public/CNAME 자리(도메인 미정이면 주석).
8. 360px·1440px 에서 빈 레이아웃이 깨지지 않는지 확인하고 스크린샷을 PR에 첨부.
콘텐츠·데이터 연결은 하지 마라(다음 작업들이 함). 공용 파일 구조를 AGENTS.md 3절과 맞춰라.
완료 조건: npm run build 성공, 배포 워크플로우 dry-run 통과, Lighthouse 모바일 접근성 95+.
```

## T1 통합 메인

```
HANDOFF.md, AGENTS.md, docs/03, docs/04, docs/09, docs/11 을 읽고 design/reference/Hub.dc.html 시안을 기준으로
src/pages/index.astro, src/components/hub/**, src/pages/results/**, src/pages/events/** 만 수정해서
통합 메인과 합격 실적(/results)·설명회(/events) 페이지를 구현하라.

- 섹션 순서·문구·동작은 docs/04 그대로. 확인되지 않은 문구는 [자리표시] 유지.
- 실적: results_total(연도 칩), 값 없으면 '—', 각주 필수.
- 센터 선택: 5개 링크 + '내 위치에서 가까운 센터'(geolocation, 하버사인, 실패 시 조용히 원래 순서).
- 설명회·대표 후기: Supabase 조회, 로딩 중 고정 높이 스켈레톤.
- /results: 통합·센터별 실적(?center=songdo 로 필터, docs/02), 각주 필수. /events: 설명회 목록과 상세(/events/[id], docs/04 6절).
- 예약 양식 자리는 T3의 <BookingForm mode="hub" /> 를 import 하는 자리만 만들고, 없으면 임시 placeholder 컴포넌트.
- 모바일 먼저. 360/390/768/1024/1440 스크린샷을 PR에 첨부.
완료 조건: docs/09 체크리스트 중 레이아웃·터치·대비 항목 통과, 콘솔 에러 없음.
  npm run check · npm run verify 통과 결과(reports/verify/report.md)를 PR에 첨부,
  시안(design/reference/Hub.dc.html)과 섹션 순서·수치(글자 크기·높이·여백) 대조 결과를 PR에 적기.
```

## T2 센터 페이지

```
HANDOFF.md, AGENTS.md, docs/03, docs/05, docs/09, docs/11 을 읽고 design/reference/Center.dc.html 시안을 기준으로
src/pages/[center]/** 와 src/components/center/** 만 수정해서 센터 메인과 하위 페이지를 구현하라.

- 5개 센터를 한 템플릿으로(getStaticPaths). 센터명·주소·전화·법인 정보·메타는 빌드 시 정적 생성.
- 헤더의 '센터명 ▾' 전환, 칩 띠 현재 섹션 강조(IntersectionObserver), 하단 바 [전화](tel:) · [예약하기] 2칸(카카오톡은 쓰지 않음, 2026-12-12).
- 실적(센터별, 각주), 학년별 로드맵(src/data/roadmap.json, 과목 탭과 상태 공유), 수강신청 탭(센터 subjects 기준), 
  시간표·내신분석·설명회·공지·후기, 오시는 길(지도 임베드는 탭 시 로드).
- 하위 페이지: /[center]/courses/[id], /timetable, /exams, /exams/[id], /news, /news/[id], /reviews. 목록은 '더 보기' 20개씩.
- 관리자 입력 본문은 반드시 이스케이프(또는 허용 태그 제한 마크다운).
- 예약 영역은 <BookingForm mode="center" centerId=... /> 자리.
- localStorage['weiz.center'] 저장(try/catch).
완료 조건: 5개 센터 모두 빌드, 각 페이지 고유 title/description, 360px 가로 스크롤 없음.
  npm run check · npm run verify 통과 결과(reports/verify/report.md)를 PR에 첨부(새 하위 페이지는 verify/routes.json 에 추가),
  시안(design/reference/Center.dc.html)과 섹션 순서·수치(글자 크기·높이·여백) 대조 결과를 PR에 적기.
```

## T3 예약 · 수강신청 폼

```
HANDOFF.md, AGENTS.md, docs/06, docs/07, docs/11 을 읽고 src/components/forms/**, src/lib/booking.ts, src/pages/reserve/**, src/pages/privacy/** 만 수정하라.

- <BookingForm mode="hub|center" centerId?> : docs/06 A의 필드·검증·동의문(센터 법인명 동적 표시, 아코디언).
- <ApplicationForm courseId> : docs/06 B.
- supabase .insert() 만 사용(.select() 금지). 성공/실패 화면, 전송 중 비활성.
- 스팸 1단계: 허니팟 + 3초 미만 제출 차단 + 1분 재제출 차단.
- /reserve?center=&type= 쿼리로 미리 선택된 독립 예약 페이지.
- /privacy: 개인정보처리방침 페이지(docs/11 2절, 공통 + 센터별 섹션 /privacy/#songdo). 문안은 원장님 확정본 전까지 [자리표시].
- 입력칸 16px, 높이 52px, tel/inputmode/autocomplete 지정, 첫 오류 칸 포커스.
완료 조건: 로컬 Supabase(또는 개발 프로젝트)에서 anon 제출 성공, anon 조회는 실패함을 테스트로 확인, 키보드만으로 제출 가능.
```

## T4 관리자

```
HANDOFF.md, AGENTS.md, docs/07, docs/08, docs/11 을 읽고 src/pages/admin/**, src/components/admin/**, src/lib/admin/** 만 수정하라.

- Supabase Auth 이메일 로그인, admins 로 역할 확인, noindex.
- docs/08 메뉴 전부. 예약함이 최우선(모바일 카드형, tel: 링크, 상태 변경, 메모, 연락처 일부 가림).
- 통합 관리자: 센터 선택 드롭다운 + 통합 공지/설명회, 관리자 계정 초대는 Edge Function(supabase/functions/invite-admin)으로.
- Storage 'media' 버킷 정책 SQL 작성(경로 첫 폴더 = center_id, can_manage 기반) → supabase/storage-policies.sql 로 추가하고 docs/07 갱신.
- 이미지 업로드 전 리사이즈(WebP, 긴 변 2000px). → 2026-12-04 글쓰기 도구 강화에서 긴 변 1600px·품질 0.82 로 바꿈(docs/08 "사진 크기").
완료 조건: docs/08 '완료 조건' 3가지를 실제 Supabase 개발 프로젝트에서 확인한 기록을 PR에 첨부.
```

## T5 SEO

```
HANDOFF.md, AGENTS.md, docs/12 를 읽고 src/components/seo/**, public/robots.txt, sitemap 설정만 수정하라.
- <Seo> 컴포넌트(title, description, canonical, OG, 카카오 공유 확인), 센터별 JSON-LD(EducationalOrganization), 이벤트 JSON-LD.
- sitemap(/admin 제외), robots.txt, 404 페이지 센터 바로가기, 네이버·구글 소유확인 메타 자리.
완료 조건: Lighthouse SEO 100(통합 메인, 송도센터), 구조화 데이터 검사 도구 오류 0.
```

## T6 모션 (T1·T2 병합 후)

```
HANDOFF.md, AGENTS.md, docs/10 을 읽고 src/lib/motion.ts 를 만들고, 각 섹션에는 data-motion 속성만 추가하라.
- GSAP + ScrollTrigger, 첫 화면 시퀀스와 스크롤 효과는 docs/10 표 그대로.
- prefers-reduced-motion 이면 전부 끔, JS 실패 시 콘텐츠가 보여야 함.
- 첫 화면 JS 예산(docs/09) 지키기: 스크롤 모션은 첫 페인트 후 지연 로드.
완료 조건: 아이폰 사파리·크롬 안드로이드에서 같은 동작, Lighthouse 성능 90 유지.
```

## T7 QA

```
HANDOFF.md 와 docs/09 의 '최종 QA 체크리스트'를 전부 수행하고 결과 보고서(QA-REPORT.md)를 작성하라.
- 각 항목 통과/실패, 실패는 재현 방법과 담당 작업 번호.
- 사이트 전체에 남은 [자리표시] 목록을 페이지별로 정리(원장님께 전달용): npm run build 후 npm run placeholders 의 결과(reports/placeholders.md)를 쓰고,
  브라우저에서 불러오는 동적 데이터의 빈 값은 화면을 보고 따로 보탠다.
- 지어낸 문구·본사 실적 인용·가상 후기가 없는지 검사.
```
