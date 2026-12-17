# 02. 사이트 구조도 · URL

## 뎁스 구조

```
[0] 통합 메인  /
 │   히어로 · 5개 센터 합산 실적 · 센터 선택 · 프로그램(수학/과학) · 목표별 트랙
 │   · 입시정보 · 입학 절차 · 설명회 일정 · 공지(작게) · 예약 양식
 │
 ├─[1] 공통 메뉴 (모든 페이지 상단/햄버거)
 │    ├─ 브랜드 소개            /#brand              (통합 메인 첫 화면, 별도 페이지 없음)
 │    ├─ 합격 실적 (통합/센터별)  /results            ?center=songdo 로 필터
 │    ├─ 센터 찾기              /#centers (메인 앵커) 또는 /centers
 │    ├─ 입학 절차              /#process
 │    ├─ 입시정보               /admission/          ?category=분류 로 거르기
 │    │    └─[2] 글             /admission/{번호}/
 │    ├─ 설명회                 /events
 │    └─ 예약하기               /reserve             ?center=songdo&type=test
 │
 ├─ 통합 공지사항     /notices/  →  /notices/{번호}/   (5개 센터 공지사항에도 함께 보임, ?kind=종류 — 예전 ?kind=meeting 은 briefing 으로 읽음)
 │
 ├─[1] 센터 메인  /songdo  /cheongna  /baegot  /gimpo  /sanbon
 │    └─[2] 센터 메뉴 (가로 스크롤 칩, 같은 페이지 앵커. 글이 없는 칸도 칩은 보임 — 칸에 "준비 중입니다", 원장님 결정 2026-12-05)
 │         │   칩 차례(원장님 결정 2026-12-17, `src/lib/site.ts` CENTER_CHIPS): 센터 소개 · 센터 이야기 · 공지사항 · 입시정보 · 학습 과정 · 로드맵 · 오시는 길
 │         ├─ 센터 소개 (첫 화면 넘김)     /[center]/#about     (센터 실적 칸 #results 는 칩 없음, 첫 화면 바로 아래)
 │         ├─ 센터 이야기                 /[center]/#stories
 │         │    ├─[3] 목록                /[center]/stories/        ?category=분류
 │         │    └─[3] 글                  /[center]/stories/{번호}/
 │         ├─ 공지사항 (통합 공지 포함)    /[center]/#notice
 │         │    ├─[3] 목록                /[center]/notices/        ?kind=종류(소식지 newsletter · 설명회 및 간담회 briefing · 개강반 class · 행사 event · 일반 공지 general)
 │         │    └─[3] 글                  /[center]/notices/{번호}/
 │         ├─ 입시정보 (링크)             /admission/          (같은 페이지 칸이 아니라 통합 입시정보로 가는 칩, Item 158)
 │         ├─ 학습 과정                   /[center]/#program
 │         ├─ 학년별 로드맵               /[center]/#roadmap   (그 아래 학습 관리 #care — 칩 없음)
 │         ├─ 오시는 길                   /[center]/#map
 │         └─ 예약 (센터 고정)            /[center]/#reserve   (칩 없음, 머리 [상담 예약] · 하단 바 [예약하기])
 │
 ├─ RSS               /rss.xml (입시정보 + 통합 공지) · /[center]/rss.xml (센터 이야기 + 센터 공지)
 ├─ 개인정보처리방침   /privacy   (센터별 섹션 포함)
 └─ 관리자             /admin/**  (noindex, 로그인 필요)
```

### 원장님 결정 (2026-11-30) — 글 구조 통일

- 네이버 블로그가 하던 "글 올리기"를 이 사이트로 옮긴다. 글이 검색에 잡히도록 **글마다 고유 주소**를 갖는다.
- 공지사항 · 센터 이야기 · 입시정보를 표 하나(`posts`, docs/07)로 묶는다. 주소 번호는 `posts.id`(자동 증가).
- 수강신청(강좌 상세·신청서), 시간표, 내신분석, 수강후기 칸과 하위 페이지는 없앴다. 진단 후 운영실이 반을 배정한다.
  내신분석은 센터 이야기의 분류 하나로 쓴다. 옛 주소(`/[center]/courses/view/`, `/exams/`, `/news/`, `/reviews/`, `/timetable/`)는 404.
- 센터 페이지는 통합 페이지를 거치지 않고 각자 주소로 바로 들어와 쓸 수 있다(유지).
- 정적 글 주소가 canonical 이다. 마지막 빌드 뒤 발행된 글은 같은 틀을 브라우저에서 그리는 **대체 주소**
  `…/view/?no={번호}` 로 연결한다(검색 제외 noindex). 정적 주소로 바로 들어오면(아직 빌드 전) 404 페이지가 대체 주소로 옮긴다.
  다음 빌드 때 정적 페이지가 생기면 대체 주소는 정적 주소로 옮긴다. 자동 다시 빌드는 docs/12 "발행 후 자동 빌드".

## URL 규칙

| 센터 | 경로(id) | 표시명 |
|---|---|---|
| 송도 | `songdo` | 송도센터 |
| 청라 | `cheongna` | 청라센터 |
| 시흥배곧 | `baegot` | 시흥배곧센터 |
| 김포한강 | `gimpo` | 김포한강센터 |
| 산본 | `sanbon` | 산본센터 |

- 경로 id = DB `centers.id`. 바꾸지 말 것(검색 노출·링크 유지).
- 모든 URL은 소문자, 끝 슬래시 정책은 한 가지로 통일(Astro `trailingSlash` 설정).
- 상세 글은 uuid 대신 짧은 slug를 써도 되지만, DB에 slug 칼럼을 추가해야 하므로 T0에서 결정하고 문서에 기록.

### T0 결정 (2026-11-29)

- **끝 슬래시: 항상 붙인다.** `astro.config.mjs`의 `trailingSlash: 'always'`, `build.format: 'directory'` → `/songdo/` 는 `dist/songdo/index.html`로 생성된다.
  - 이유: GitHub Pages는 폴더 주소(`/songdo`)로 들어오면 `/songdo/`로 이동시켜 `index.html`을 연다. 이 동작이 확실한 방식을 택해 하위 페이지(`/songdo/timetable/`)와 센터 메인이 같은 폴더 구조를 갖게 했다. 이 문서의 표기(`/songdo`)로 들어와도 열린다. (Pages 배포 전이라 이 저장소에서 실제 동작은 아직 확인하지 않았다. 첫 배포 때 확인.)
  - 코드의 내부 링크는 끝 슬래시를 붙여 쓴다(`/songdo/`, `/reserve/?center=songdo`, `/songdo/#courses`). `npm run check`가 검사한다.
  - 404 페이지는 `dist/404.html`(GitHub Pages가 자동 사용).
- **상세 글 주소: uuid 유지.** slug는 `schema.sql` 변경(칼럼 추가·고유 제약)이 필요해 T0 범위에서 정하지 않았다. 바꾸려면 원장님(소유자) 결정 후 스키마 변경과 함께 진행한다.
  - → 2026-11-30 원장님 결정으로 글(`posts`)은 짧은 번호 주소(`/{center}/stories/{번호}/` 등)를 쓴다(위 "글 구조 통일"). 설명회는 uuid 그대로.
- **커스텀 도메인(CNAME): 자리만.** 도메인이 정해지면 `public/CNAME` 파일에 도메인 한 줄을 넣고, `PUBLIC_SITE_URL`을 같은 주소로 맞춘다. 배포는 `.github/workflows/deploy.yml`(수동 실행 전용).
  - → 2026-12-04 정정: Actions 로 배포하면 CNAME 파일은 쓰이지 않는다(GitHub 문서). 도메인은 Settings → Pages → Custom domain 에 넣고 `public/CNAME` 은 만들지 않는다. 사이트 주소는 루트 경로만 된다(github.io 하위 경로는 동작하지 않음). 순서: docs/17.

### 소유자 결정 (2026-11-29, PR #1)

- **브랜드 소개는 별도 페이지(`/about`)를 만들지 않는다.** 메뉴의 "브랜드 소개"는 통합 메인 첫 화면 `/#brand`로 연결한다.
- **`/results`, `/events` 페이지는 T1 담당**, **`/privacy` 페이지는 T3 담당**이다(AGENTS.md 3절 소유권 표).

## 센터 선택 기억

- 센터 페이지 방문 시 `localStorage['weiz.center'] = 'songdo'` 저장 (try/catch).
- 통합 메인 재방문 시 상단에 "최근 본 센터: 송도센터 →" 바로가기 표시 (자동 이동은 하지 않음).
- 센터 페이지 헤더의 "송도센터 ▾"로 언제든 다른 센터로 이동.

## 페이지별 데이터 출처

| 페이지 | 빌드 시(정적) | 브라우저 조회(동적) |
|---|---|---|
| 통합 메인 | 센터 목록·이름, 입시정보·통합 공지 최근 글 | 실적 합계, 설명회, 입시정보·통합 공지 최신 |
| 센터 메인 | 센터명·주소·전화·사업자 정보(검색 노출용), 센터 이야기·공지 최근 글 | 센터 실적, 센터 이야기·공지 최신 |
| 글 목록 | 빌드 때 발행된 글(20개) | 최신 목록(분류 거르기, 20개씩 더 보기) |
| 글 페이지 | 빌드 때 발행된 글마다 정적 HTML | 대체 주소(`…/view/?no=`)만 브라우저에서 그림 |

정적 정보는 빌드 시 Supabase `centers`를 읽어 생성하고, 실패하면 `src/data/centers.fallback.json`을 쓴다. 센터 정보를 바꾸면 GitHub Actions를 수동 실행하거나 하루 1회 예약 빌드로 반영.
