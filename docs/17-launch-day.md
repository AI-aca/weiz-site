# 17. 공개 당일 순서 (배포 점검표)

- 작성: 2026-12-04, 배포 준비 PR(브랜치 `AI-aca/deploy-prep`). **이 PR 은 아무것도 공개하지 않았다** — Pages 를 켜지 않았고, 배포 워크플로를 실행하지 않았고, 저장소 설정·Supabase(DB·함수·웹훅·인증)를 바꾸지 않았다.
- 표기: **확인됨** = 이 저장소 코드·빌드로 확인. **미확인** = 공개 주소·실제 계정이 있어야 확인할 수 있음.
- 원장님 자료가 오면 1절부터 순서대로 한다. 각 절 끝의 "통과 조건"이 맞아야 다음 절로 간다.

## 0. 원장님이 정해야 할 것 (자료가 오기 전에 결정)

| # | 결정 | 영향 | 비고 |
|---|---|---|---|
| D1 | 도메인 주소(예: `weiz.kr` 또는 `www.…`) 와 `www` 유무 | `PUBLIC_SITE_URL`, Pages Custom domain, 검색 등록 | 루트 경로(https://도메인/)만 된다. 6절 |
| D2 | 사이트 운영 주체 법인 (도메인·GitHub·Supabase 명의) | 계약 명의(사이트에 보이던 운영 주체 자리표시는 지웠다 — 1-2) | docs/14 A-3 |
| D3 | 공개 직후 자동 반영을 켤지(글 공개 → 1~3분 뒤 정적 페이지) | 3절 적용 여부 | 켜지 않아도 새 글은 목록·대체 주소로 바로 보임 |
| D4 | 자리표시가 남은 채 공개할지 | 법적 필수 항목(법인·개인정보) | QA-REPORT 6절 Go/No-Go. 법인·개인정보 항목은 0개 권장 |
| D5 | 네이버 서치어드바이저·구글 서치 콘솔을 어느 계정으로 등록할지 | 4절 | 원장님 계정 권장(docs/12) |

## 1. 원장님 자료를 받아 채울 곳

`npm run placeholders`(2026-12-04, 실제 DB 로 빌드)의 결과는 **서로 다른 자리표시 73개, 페이지 35개**였고, 아래 절마다 채운 것은 "(해결)"로 적었다.
**2026-12-18 실제 DB 로 다시 빌드한 결과: 서로 다른 자리표시 6개(페이지 45개)** — 센터 4곳의 `[○○센터 학원 등록번호 · 관할 교육지원청]` 4개(1-1), `/privacy/` 의 `[시행일 — 확정 필요]` 1개(1-3), `[샘플]` 1개(일반 실행은 `[샘플]` 도 센다 — 1-7). 산본센터는 숨김이라 센터 쪽 자리표시가 나오지 않는다.
값을 채운 뒤 `npm run build` → `npm run placeholders` 로 다시 센다.

### 1-1. 센터 법인·연락 정보 → DB `centers` — (해결) 공개 4곳의 법인명 · 대표자 · 사업자등록번호 · 보호책임자 · 연락처. **남은 것: 학원 등록번호 · 관할 교육지원청 4개**

관리자 화면 `/admin/center/`(통합 관리자) 또는 Supabase 표 `centers` 에 넣는다. 코드에 적지 않는다(HANDOFF 4절).

| 자리표시(송도 예) | DB 칸 |
|---|---|
| `[송도센터 법인명]` | `corp_name` |
| `[송도센터 대표자]` | `ceo_name` |
| `[송도센터 사업자등록번호]` | `biz_no` |
| `[송도센터 학원 등록번호 · 관할 교육지원청]` | `academy_reg_no` |
| `[송도센터 개인정보 보호책임자]`, `[송도센터 보호책임자 연락처]` | `privacy_officer`, `privacy_contact` |

- 표시 위치: 모든 통합 페이지 푸터, 각 센터 페이지 푸터·하단 바, 예약 동의문, `/privacy/`.
- 카카오톡 채널(`kakao_url`)은 쓰지 않는다(원장 결정 2026-12-12). 하단 바는 [전화] · [예약하기] 2칸이고, 관리자 센터 정보에도 입력 칸이 없다.
- 센터 정보는 빌드 때 정적 페이지에 들어간다 → 바꾼 뒤 다시 빌드(3절 자동 반영을 켜면 `centers` 변경도 다시 빌드).

### 1-2. 사이트 운영 주체 (3개 + 1개) → 코드 `src/components/common/Footer.astro`, `src/pages/privacy/index.astro`

(해결) 운영 주체 법인 자리표시(`[운영 주체 법인명]` · `[대표자]` · `[사업자등록번호]` · `[사이트 운영 주체 법인명 — 미정]`)는 지웠다(PR #212 · #214 · #216 · #224 무렵, 2026-12-18 빌드에 없음). 도메인 · GitHub · Supabase 계약 명의(D2)는 그대로 원장님 결정.

### 1-3. 개인정보처리방침·동의문 (공통 2개) → `/privacy/`, 예약 동의문

- (해결 2026-12-15) 동의문 · 처리방침 공통 문안: 원장님 위임으로 총괄이 정한 문구로 채웠다(docs/11 2절, `src/lib/privacy.ts`). 센터별 "개인정보처리방침 문안" 자리표시 문단은 공통 문안이 맡아 지웠다.
- 남은 것: `[시행일 — 확정 필요]` 하나(공개 날짜가 정해지면). 처리 위탁 표의 `[위탁 업무 — 확정 필요]` 는 2026-12-18 빌드에 없다(해결). 센터별 법인 · 보호책임자는 1-1.
- 운영 공개 주소의 호스팅이 정해지면 /privacy/ 위탁 표에서 쓰지 않는 쪽(Cloudflare 또는 GitHub) 줄을 뺀다(`src/pages/privacy/index.astro` processors — 지금 배포 워크플로는 GitHub Pages, Cloudflare 는 테스트 주소 *.pages.dev).
- 보관 기간 자동 삭제: `supabase/inquiries-retention.sql` 은 **적용하지 않음(원장님 결정 2026-12-17)** — 공개 날 실행하지 않는다. 3년이 지난 예약은 관리자가 직접 지우는 일로 남는다(삭제 요청을 받으면 바로 지운다). 지우는 방법은 두 단계(Item 160 — docs/08 "예약 숨기기 · 완전 삭제"): [숨기기](센터 관리자 · 총괄, 되돌릴 수 있음) · [완전히 지우기](총괄 관리자만, 확인 창). SQL 둘 다 **운영 DB 적용됨 — 2026-12-18 03:38**(원장님 승인, 총괄이 docs/07 "예약 숨기기 · 완전 삭제 SQL 적용 순서"대로 — 시험 inquiries-delete-test.sql → 시험 audit-logs-test.sql → 적용 audit-logs.sql 다시 실행 → 시험 inquiries-hide-test.sql → 적용 inquiries-hide.sql → 적용 inquiries-delete.sql → 확인, 시험 셋 모두 mismatches=0 · audit-logs-test 는 운영 75건). 공개 날 할 일 없음.

### 1-4. 검색·공유 설명 문구 → 페이지 메타 description — (해결)

- 센터 · 통합 페이지의 설명 문구 자리표시(`[○○센터 설명 문구 확정 필요 — …]`, `[통합 메인 설명 문구 — 확정 필요]` 등)는 채웠다(2026-12-18 빌드에 없음). 검색 결과 아래 줄에 그대로 나오는 글이므로 문구를 바꿀 때는 원장님 확인.

### 1-5. 운영 안내 — (해결)

- `[일요일 운영 여부 안내 — 센터별 확정 필요]`(예약 양식) · `[영업일 기준 연락 소요 시간 — 확정 필요]`(예약 완료 안내) · `[센터 소개 한두 줄 — …]`(센터 첫 화면 4곳)은 채웠다(2026-12-18 빌드에 없음).

### 1-6. 그 밖 — (해결)

- `[블로그·인스타그램 링크 미정]`(통합 푸터)은 지웠다. 실적 각주의 `[연도]` 는 합격 실적이 학생별 줄(`result_entries`)로 바뀌며 없어졌다(2026-12-18 빌드에 없음).

**통합 조건:** `npm run placeholders` 의 남은 항목이 D4 에서 허락한 것뿐.

### 1-7. [샘플] 글 지우기 (공개 전, **원장님께 먼저 알림**)

- 운영 DB 에 화면 확인용으로 넣은 `[샘플]` 표시 글 · 일정이 있으면 공개 전에 지운다. `npm run placeholders` 는 일반 실행에서 `[샘플]` 도 자리표시로 센다(2026-12-18 빌드: `[샘플]` 이 21쪽). `[가짜]` · `[시험]` · `[샘플]` 을 빼는 것은 `--fake`(가짜 글 빌드 확인용)일 때뿐이다(`scripts/placeholders.mjs` FAKE · TEST_MARKS). 쪽 목록으로 찾되, 머리말이 없는 샘플 글(아래)은 관리자 글 목록에서 따로 본다.
- 총괄 점검(2026-12-18, 테스트 주소 실측)의 공개 중 샘플: 글 12건(통합 입시정보 1 · 송도 공지 6 · 송도 센터 이야기 5 — 송도 공지 `2027년 1월 소식지`(10번)는 `[샘플]` 머리말이 없는 샘플 글) · 설명회 일정 3건. 신청이 붙은 일정은 DB 제약상 그 시험 예약을 먼저 지워야 지울 수 있다.
- **한꺼번에 지우는 순서(2026-12-25 준비, 운영 DB 에서 아직 실행하지 않음 — 1-8 의 임시저장 글도 함께):**
  1. **목록 보기**: Supabase SQL Editor 에 `supabase/launch-clean-list.sql` 을 통째로 붙여넣고 실행 → 표를 CSV 로 내려받는다(읽기만 한다). 글 · 일정 · 묶인 예약 · 사진 파일 경로가 센터 · 종류 · 번호 · 제목 · 상태 · 만든 날과 함께 나온다.
  2. **원장님 확인**: 목록과 수를 알리고 답을 받는다. 남길 글이 있으면 번호를 적어 둔다. 일정에 묶인 예약은 시험 예약인지 예약함에서 본다("숨긴 예약"이라고 적힌 것은 예약함에서 숨긴 예약까지 켜야 보인다).
  3. **지우기**: DB 백업이 있는지 본다(대시보드 Database → Backups. 없으면 지운 글은 되살릴 수 없다). `supabase/launch-clean-delete.sql` 에 목록의 값과 수를 넣고 `연습` 으로 한 번 실행한다. "연습 끝" 글의 지우기 전 · 후 수가 맞으면 정확히 `지우기` 로 바꿔(다른 값 · 빈 값은 모두 연습으로 돈다) 실행하고 결과 표를 보관한다. 수가 다르거나, 그사이 글이 바뀌었거나, 지우지 않을 줄이 바뀌면 스스로 되돌린다.
  4. **다시 빌드 · 배포**(2절). 빌드 전까지는 옛 글 화면이 그대로 열린다. 배포 뒤 통합 메인 · 센터 메인 · 공지 · 센터 이야기 · 입시정보 · 일정에 샘플이 없는지, 글이 없는 칸이 "준비 중입니다"인지 본다(통합 메인의 일정 칸은 일정이 없으면 보이지 않는다).
  5. **사진 파일 지우기**: SQL 로는 지우지 않는다(`storage.objects` 줄을 SQL 로 지우면 파일은 남고 목록에서만 사라진다 — Supabase 안내). 1번 CSV 의 "4 사진 · 첨부 파일" 경로를 Storage → `media` 보관함에서 찾아 지운다. 먼저 목록 SQL 을 다시 실행해 거기 아직 나오는 경로(남긴 글의 사진)는 뺀다.
  - 활동 로그에는 남지 않는다(SQL Editor 로 한 일). AI 기록은 DB 가 지우기를 막아 그대로 남는다. 시험: `supabase/tests/launch-clean-pglite.test.mjs`.
- 몇 건만 지울 때의 순서: ① 지울 목록(글 종류 · 제목 · 센터)을 원장님께 먼저 알리고 답을 받는다 → ② 관리자 화면에서 지운다(글을 지우면 그 글의 사진 · 첨부도 지워진다, docs/07 Storage) → ③ 다시 빌드 뒤 통합 메인 · 센터 메인 · 목록에 `[샘플]` 이 없는지 본다.
- 글을 지우면 그 글의 조회수 줄(`post_views`)도 함께 지워지고, 지운 일은 활동 로그에 남는다(관리자 화면에서 지운 경우, docs/07).

### 1-8. 비공개 시험 글 정리 · 관리자 계정 확인 (공개 전, **원장님께 먼저 알림**)

- 1-7 은 방문자에게 보이는 `[샘플]` 만 다룬다. 방문자에게 보이지 않는 **임시저장 시험 글 31건(글 번호 16~18, 23~50)** 이 운영 DB 에 남아 있다(총괄 확인 2026-12-18). 순서는 1-7 과 같다: ① 번호 · 제목 목록을 원장님께 알리고 답을 받는다 → ② 관리자 글 목록(상태 거르기 "임시저장")에서 지운다(한 번도 공개된 적 없는 임시저장 글은 센터 관리자도 지울 수 있다, docs/07 "확인 흐름") → ③ 목록에 남은 건수가 0 인지 본다.
- 관리자 계정: 운영 `admins` 는 1줄(총괄 관리자 1명)뿐이다(2026-12-18 00:25 총괄 읽기 전용 확인) — 지울 시험용 관리자 계정은 없다. 공개 날 `/admin/accounts/` 에서 한 번 더 보고, 센터 관리자는 5절 순서로 등록한다.

## 2. 배포 설정 (사람이 GitHub 화면에서)

배포 워크플로: `.github/workflows/deploy.yml` (이 PR 에서 고침). 지금은 **수동 실행만**이고, 아무도 실행하지 않았다.

| 언제 도는가 | 조건 |
|---|---|
| `workflow_dispatch` | Actions → Deploy → Run workflow 를 누를 때만 |
| `repository_dispatch`(`posts-changed`) | 3절 Edge Function 이 보낼 때, 그리고 저장소 변수 `AUTO_DEPLOY` 가 `true` 일 때만(지금 없음 → 신호가 와도 건너뜀). 신호를 보내려면 저장소 쓰기 권한 토큰이 필요한데 아직 없다 |
| `schedule` | 주석 처리(꺼짐). 3절에서 판단 |
| `push`·`pull_request` | 돌지 않음 |

### 2-1. 저장소 Variables (Settings → Secrets and variables → Actions → **Variables**)

비밀 값이 아니다(빌드 결과에 그대로 들어간다). 비밀 값(service_role 키·토큰)은 여기에 넣지 않는다.

| 이름 | 값 | 출처 |
|---|---|---|
| `PUBLIC_SITE_URL` | `https://도메인` (끝 경로 없이) | D1 |
| `PUBLIC_SUPABASE_URL` | Project URL | Supabase → Project Settings → API |
| `PUBLIC_SUPABASE_ANON_KEY` | anon public 키 | 같은 화면. **service_role 키가 아님**(검사가 막는다) |
| `PUBLIC_NAVER_SITE_VERIFICATION` | (선택) 소유 확인 태그의 content 값 | 4절 |
| `PUBLIC_GOOGLE_SITE_VERIFICATION` | (선택) 소유 확인 태그의 content 값 | 4절 |
| `AUTO_DEPLOY` | `true` (3절을 켤 때만) | D3 |

### 2-2. 워크플로 안의 검사 (확인됨, 2026-12-04)

- **빌드 전** `node scripts/check/site-url.mjs --env`: `PUBLIC_SITE_URL` 이 비었거나 `[도메인-미정]` 등 자리표시, http, 하위 경로, `example.com`·`localhost` 같은 시험 주소면 **실패 → 배포하지 않음**. Supabase 주소·키가 비었거나 자리표시이거나, 키 역할이 anon 이 아니면(service_role·`sb_secret_`) 실패.
- **빌드 뒤** `node scripts/check/site-url.mjs --dist`: 통합 메인 canonical·og:url·og:image, sitemap.xml 의 모든 주소, robots.txt 의 `Sitemap:` 줄, rss.xml 링크가 `PUBLIC_SITE_URL` 로 만들어졌는지, 공개 파일에 `[도메인-미정]`·`localhost` 가 남았는지.
- 그다음 `npm run check`(빌드 결과·성능 예산 포함), `npm run placeholders`(기록만).

### 2-3. 주소가 빌드에 들어가는 곳 (확인됨)

모두 `astro.config.mjs` 의 `site`(← `PUBLIC_SITE_URL` 의 origin) 하나에서 나온다. 다른 곳에 도메인을 적은 코드는 없다.

| 곳 | 코드 | 주소 없을 때 |
|---|---|---|
| canonical, og:url, og:image | `src/components/seo/Seo.astro` | 출력 안 함 |
| JSON-LD url | `src/components/seo/schema.ts` | 칸 뺌 |
| RSS 링크 | `src/components/seo/rss.ts`, `src/pages/rss.xml.ts`, `src/pages/[center]/rss.xml.ts` | 경로만 |
| sitemap.xml, robots.txt 의 Sitemap 줄 | `src/components/seo/sitemap.mjs` | 만들지 않음(경고) |
| robots.txt 본문 | `public/robots.txt` (`Disallow: /admin/`) | 같음 |

- 2026-12-04 시험 빌드(`PUBLIC_SITE_URL=https://weiz-launch-check.kr`, 공개하지 않음): sitemap 22개 주소(관리자·404·대체 주소·RSS 제외), robots.txt 끝에 `Sitemap: https://weiz-launch-check.kr/sitemap.xml`, RSS 링크 절대 주소, `--dist` 검사 통과.
- 브라우저가 실행 중 주소를 쓰는 곳: 관리자 Google 로그인이 돌아오는 주소 `location.origin + /admin/login/` (`src/lib/admin/auth-pages.ts`). → 5절 Supabase Redirect URLs 에 넣어야 한다. 예전 비밀번호 재설정 · 초대 링크 `/admin/reset/` 은 2026-12-17 Google 로그인 전용으로 바꾸며 없앴다.

### 2-4. Pages 켜기와 도메인 연결

1. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. Settings → Pages → Custom domain 에 도메인 입력 → 저장. **Actions 로 배포하면 `CNAME` 파일은 쓰지 않는다**(GitHub 문서: 사용자 지정 워크플로로 배포하면 CNAME 파일은 무시되고 필요 없다. 도메인은 저장소 설정이나 API 로 정한다). 그래서 `public/CNAME` 은 만들지 않는다(docs/02 의 "public/CNAME" 안내는 이 문서로 대체).
3. 도메인 관리 업체 DNS: 하위 도메인(`www`)은 CNAME 레코드 → `ai-aca.github.io`(저장소 이름 없이). 루트 도메인은 GitHub 문서의 A/AAAA 레코드 값 — **미확인**(공개 당일 GitHub 문서 "Managing a custom domain" 의 현재 값을 그대로 쓴다).
4. 도메인 확인(DNS TXT, 남이 도메인을 가져가지 못하게): 조직 Settings → Pages → Verified domains — 권장. **미확인**(조직 관리자 권한 필요).
5. HTTPS 인증서 발급 후 Settings → Pages → **Enforce HTTPS** 켜기. 발급까지 걸리는 시간 미확인.
6. Actions → Deploy → **Run workflow**. 검사 단계가 실패하면 공개되지 않는다.

**통과 조건:** `https://도메인/` 이 열리고, `https://도메인/songdo` 가 `/songdo/` 로 이동(docs/02, 미확인), `https://도메인/sitemap.xml`·`/robots.txt`·`/rss.xml` 이 열린다.

## 3. 글 공개 시 자동 반영 (선택, D3)

흐름: 관리자가 글을 공개·수정·삭제 → **Supabase Database Webhook** → **Edge Function `rebuild-site`** → GitHub **`repository_dispatch`(`posts-changed`)** → `deploy.yml` 이 다시 빌드·배포 → 정적 글 주소·RSS·sitemap 반영.

코드(이 PR, 적용하지 않음): `supabase/functions/rebuild-site/index.ts`, 판단 규칙 `decide.ts`(시험 `decide.test.ts`, CI 에서 실행).

- **2026-12-17 기준 `rebuild-site` 는 운영 Supabase 에 설치하지 않았다 — 정식 공개 때 아래 3-1 순서로 설치한다.** 같은 날 활동 로그(묶음 AL) 적용 뒤 `invite-admin` · `whub-ingest` 는 다시 설치했다. `rebuild-site` 도 수동 재빌드(MANUAL)를 활동 로그에 적는 판이므로(docs/07 "활동 로그"), 설치 전에는 `site.rebuild` 기록이 생기지 않는다.

- 다시 빌드하는 변경: `posts` 에서 발행 상태였거나 지금 발행 상태인 것(공개·공개 글 수정·공개 취소·공개 글 삭제). 임시저장끼리의 변경은 건너뜀. `result_entries` 는 공개(`is_visible`) 줄이 걸린 변경만. `centers`·`events`·`result_settings` 는 변경마다(빌드 때 정적 페이지에 들어가는 표 — `supabase/functions/rebuild-site/decide.ts` STATIC_TABLES. 옛 `results` 표는 빌드가 더 읽지 않아 보지 않는다).
- 중복 줄이기: 신호 뒤 60초 기다렸다가 빌드 시작(그 사이 변경을 한 번에), 같은 그룹은 진행 중 1개 + 대기 1개만(대기 중에 새 신호가 오면 대기 것이 바뀜). 글 10개를 연달아 고쳐도 빌드는 많아야 2번. 진행 중 배포는 끊지 않는다.
- 빌드 사이 방문자: 목록은 브라우저가 최신 글을 바로 조회하고, 아직 정적 페이지가 없는 글은 대체 주소 `…/view/?no={번호}`(noindex)로 보인다. 정적 주소로 먼저 들어오면 404 페이지가 대체 주소로 옮긴다 — **확인됨**(2026-12-04, 이 PR 빌드로 `posts.e2e.mjs` 10건 통과).

### 3-1. 적용 순서 (누가 무엇을)

| 순서 | 누가 | 무엇을 |
|---|---|---|
| 1 | 원장님(D3) | 자동 반영을 켤지 결정 |
| 2 | 저장소 관리자(GitHub 조직 권한) | fine-grained 토큰 발급: 저장소 `AI-aca/weiz-site` 하나만, 권한 **Contents: Read and write**, 만료일 지정(예: 1년). 토큰 값은 바로 4번에 넣고 어디에도 적지 않는다. 만료일을 달력에 적는다 |
| 3 | 개발 담당 | 긴 무작위 문자열 하나 만들기(`REBUILD_WEBHOOK_SECRET`) |
| 4 | Supabase 프로젝트 관리자 | Edge Functions → Secrets 에 `GITHUB_DISPATCH_TOKEN`(2번), `REBUILD_WEBHOOK_SECRET`(3번) |
| 5 | 개발 담당 | `npx --no-install supabase functions deploy rebuild-site --no-verify-jwt --remote=<ref> --use-api --yes`(CLI 3.6.0 꼴 — `--project-ref` 는 쓰지 않음, docs/07 "배포"). JWT 검사를 끄고 공유 비밀 값으로 확인(웹훅이 관리자 키를 싣지 않게) |
| 6 | 개발 담당 | 시험: `curl -X POST https://<ref>.supabase.co/functions/v1/rebuild-site -H "x-rebuild-secret: <3번>" -d '{"type":"MANUAL"}'` → 202 · Actions 에 Deploy 실행이 생기되 `AUTO_DEPLOY` 가 없으면 build 가 건너뜀(skipped) |
| 7 | 저장소 관리자 | Variables 에 `AUTO_DEPLOY` = `true` |
| 8 | Supabase 프로젝트 관리자 | Database → Webhooks → 새 웹훅: 표 `posts`, 이벤트 Insert·Update·Delete, 종류 HTTP Request(POST) → 함수 주소, 머리글 `x-rebuild-secret: <3번>`, `Content-Type: application/json`. 같은 방식으로 `centers`·`events`·`result_entries`·`result_settings`(모두 5개 — `decide.ts` STATIC_TABLES. 옛 `results` 는 걸지 않는다) |
| 9 | 원장님(관리자 로그인) | 시험 글 하나 공개 → 2~4분 뒤 정적 주소가 열리는지, 삭제 → 다시 빌드 후 404 인지 |

- 토큰이 새면: GitHub 에서 토큰 폐기 → 새로 발급 → 4번만 다시.
- 끄기: `AUTO_DEPLOY` 를 지우거나 `false`(신호가 와도 빌드 안 함). 웹훅은 남겨도 된다.

### 3-2. 하루 한 번 예비 빌드 — **켜는 것을 권장**

- 이유: 웹훅·함수·GitHub 중 하나가 잠깐 실패하면 그 변경은 다음 변경까지 정적 페이지에 반영되지 않는다. 하루 한 번 빌드가 이를 메운다. 설명회 일정(지난 설명회)처럼 시간이 지나면 바뀌는 정적 내용도 하루 안에 맞춘다.
- 비용: 하루 1회 빌드(수 분). 공개 저장소면 Actions 무료, 비공개 저장소면 월 무료 시간 안 — 저장소 공개 범위·요금제 미확인.
- 켜는 법: 공개 당일 `deploy.yml` 의 `schedule` 주석 두 줄을 푸는 PR(한국 시각 새벽 3시). `AUTO_DEPLOY` 가 `true` 일 때만 빌드한다.
- 지금 켜지 않은 이유: 공개 전에는 어떤 자동 실행도 두지 않는다(이 작업의 조건).

## 4. 검색 등록 (네이버 서치어드바이저 · 구글 서치 콘솔)

코드 준비(확인됨): 환경 변수에 값이 있을 때만 **통합 메인(/)** 의 `<head>` 에 태그가 나온다(`src/components/seo/Seo.astro`). 값이 없으면 태그 없음. 2026-12-04 시험 빌드로 확인(`/`에만 두 태그, `/songdo/` 에는 없음, 값을 비우면 없음).

```html
<meta name="naver-site-verification" content="PUBLIC_NAVER_SITE_VERIFICATION 값">
<meta name="google-site-verification" content="PUBLIC_GOOGLE_SITE_VERIFICATION 값">
```

1. **네이버 서치어드바이저**(searchadvisor.naver.com, 원장님 계정): 사이트 등록에 `https://도메인` → 소유 확인 방법 **HTML 태그** → 보이는 태그의 `content="…"` 안 값만 복사 → 저장소 Variable `PUBLIC_NAVER_SITE_VERIFICATION` → Deploy 다시 실행 → `https://도메인/` 소스에 태그가 보이면 서치어드바이저에서 소유 확인.
   - 대안 HTML 파일 방식: 받은 파일을 `public/` 에 이름 그대로 넣고 배포(파일 추가 PR 필요).
   - 그다음 요청 → 사이트맵 제출 `https://도메인/sitemap.xml`, RSS 제출 `https://도메인/rss.xml`(센터별 `https://도메인/songdo/rss.xml` 등). 화면 이름·순서는 **미확인**(공개 당일 서치어드바이저 화면 기준).
2. **구글 서치 콘솔**(원장님 Google 계정): 속성 유형 **URL 접두어** `https://도메인/` → 확인 방법 **HTML 태그** → content 값만 `PUBLIC_GOOGLE_SITE_VERIFICATION` → Deploy → 확인. (도메인 속성은 DNS TXT 방식이라 코드가 필요 없다.) 그다음 Sitemaps 에 `sitemap.xml` 제출.
3. 네이버 플레이스(지도) 센터별 주소·전화가 사이트와 같은지 확인(docs/12).

### 4-1. robots · sitemap · RSS 현재 상태 (확인됨, 2026-12-04)

- `public/robots.txt`: 모두 허용, `Disallow: /admin/`. 주소가 있으면 빌드가 `Sitemap:` 줄을 붙인다. 관리자 페이지마다 `noindex,nofollow` 도 있다.
- sitemap: 정적 페이지 전부(글 페이지 포함), 제외 = `/admin/`·404·`…/view/`(대체 주소)·`*.xml`. 주소가 없으면 만들지 않는다.
- RSS: `/rss.xml`(입시정보+통합 공지), `/{center}/rss.xml`(센터 이야기+센터 공지), 최신 50개, 주소가 있으면 절대 주소.

- 2026-12-25 공개 준비 점검: 지어낸 정식 주소 · 테스트 주소로 실제 빌드해 모든 방문자 쪽의 대표 주소 · 공유 미리보기 · 구조 정보 · sitemap · 제목과 설명을 보는 검사를 넣었다(`scripts/check/seo-pages.mjs`, PR 마다 `scripts/check/launch-build.mjs`, 배포 전 `site-url.mjs --dist`). sitemap 은 일정 대체 주소(`/{센터}/notices/event/`)도 뺀다.
- 글 대체 주소(`…/view/?no=`)는 검색에서 빼되 공유 미리보기의 제목 · 기본 그림은 넣는다 — 막 올린 글을 다음 빌드 전에 공유할 때 쓴다(그 글의 제목은 빌드 뒤 정적 주소부터 나온다).

### 4-2. 공개 전 검색 차단 장치 — 테스트 주소(*.pages.dev)는 막혀 있음 · 공개 주소 빌드는 풀림(확인됨, 코드 기준)

- 2026-12-15 바뀜(테스트 사이트 전수 점검 F1): 사이트 주소(`PUBLIC_SITE_URL`)가 `*.pages.dev` 로 끝나면 테스트 주소로 보고 검색에서 뺀다 — 모든 쪽 `<meta name="robots" content="noindex, nofollow">`(`src/layouts/Base.astro`), `robots.txt` 는 `Disallow: /` 하나(Sitemap 줄 없음), `dist/_headers` 로 모든 응답 `X-Robots-Tag: noindex, nofollow`. 판정은 한 곳 `src/components/seo/test-site.mjs` `isTestSite`, 빌드 뒤 검사 `scripts/check/site-url.mjs --dist`.
- 공개 도메인으로 빌드하면 이 막음이 저절로 풀린다(관리자만 `Disallow: /admin/` + Sitemap 줄). 공개 직후 실제로 풀렸는지 7-0 에서 확인한다.
- 아래는 2026-12-04 판단(테스트 주소가 생기기 전)이다:

- 사이트가 어떤 공개 주소에도 올라가 있지 않다(Pages 꺼짐). 검색 로봇이 볼 수 있는 곳이 없다.
- 배포 워크플로는 자리표시·시험 주소면 실패하므로, 실제 도메인이 정해지기 전에는 공개될 수 없다.
- 공개 = 검색 노출이 목적이므로 공개 시점에 막을 이유가 없다.
- 필요해지는 경우: 공개 전에 원장님 확인용으로 실제 주소에 미리 올려야 할 때. 그때는 별도 PR 로 "전체 noindex + robots `Disallow: /`" 스위치를 만든다(빌드 뒤 검사는 `Disallow: /` 가 있으면 배포를 막도록 이미 되어 있어, 스위치를 끄지 않고 정식 공개하는 실수도 막힌다). 대신 실기기 확인은 QA-REPORT 4절처럼 PC 미리보기 + 같은 와이파이를 권장.

## 5. Supabase 에서 바꿀 것 (Supabase 프로젝트 관리자, 공개 당일)

| 곳 | 바꿀 값 | 이유 |
|---|---|---|
| Authentication → URL Configuration → **Site URL** | `https://도메인` | 인증 메일의 기본 주소 |
| 같은 화면 → **Redirect URLs** | `https://도메인/admin/login/` (개발 중이면 `http://localhost:4321/admin/login/` 도) | 관리자 Google 로그인이 `location.origin + /admin/login/` 로 돌아온다(`src/lib/admin/auth-pages.ts`, 2026-12-17 Google 로그인 전용 — 예전 `/admin/reset/` 은 없앴다). 목록에 없으면 Site URL 로 돌아간다 |
| Edge Functions → Secrets(프로젝트 공통 — 모든 함수가 같은 값을 읽는다) | `ADMIN_ALLOWED_ORIGINS=https://도메인` | docs/07. 다른 사이트에서 함수를 부르지 못하게. 이 값을 읽는 함수: `invite-admin` · `ai-write` · `ai-extract` · `ai-image`(각 `config.ts` · `index.ts`). `ADMIN_RESET_URL` 은 2026-12-17 없앰 — 남아 있으면 쓰이지 않는다 |
| Authentication → Sign In / Providers | "Allow new users to sign up" 꺼짐 확인 | HANDOFF 8절 |
| 관리자 등록 | 총괄 관리자 로그인 → `/admin/accounts/` 에서 센터 관리자 Google 계정 사전 등록(이메일 · 이름 · 역할 · 센터는 원장님 자료) 또는 로그인 화면의 권한 요청을 승인 | docs/08 "관리자 계정"(메일 초대는 2026-12-17 없앰) |

- 현재 값은 **미확인**(이 작업은 Supabase 설정을 읽거나 바꾸지 않았다).
- DB 트리거 안내 글의 옛 역할 이름(원장님 · 운영실 → 총괄 관리자 · 센터 관리자): `supabase/role-names.sql`(묶음 RN) **운영 DB 적용됨 — 2026-12-18**(원장님 승인 뒤 총괄 적용). 저장소 원본(review-flow.sql · event-notice.sql · result-entries.sql · schema.sql)도 같은 새 이름으로 맞췄다. 공개 날 할 일 없음(docs/07 머리 목록).

## 6. github.io 하위 경로로 올릴 때 — **동작하지 않음**(확인됨)

도메인 없이 `https://ai-aca.github.io/weiz-site/` 로 올리면 깨진다. 2026-12-04 `PUBLIC_SITE_URL=https://ai-aca.github.io/weiz-site` 로 시험 빌드(공개하지 않음):

- canonical 이 `https://ai-aca.github.io/songdo/` (하위 경로가 빠짐) — `astro.config.mjs` 의 `siteUrl()` 이 origin 만 쓰고 `base` 설정이 없다.
- 내부 링크(통합 메인에서만 서로 다른 루트 경로 링크 18개 — `/songdo/`, `/reserve/` 등), 스크립트 `/_astro/…`, 이미지 `/img/…`, 글꼴 CSS `url(/fonts/subset/…)`, 공유 이미지 `/og/…` 가 모두 루트 경로 → 하위 경로에서는 404. 루트 경로 링크를 쓰는 `.astro` 파일 16개 이상과 `src/lib/site.ts`(`HUB_NAV`, `centerPath`), `src/lib/posts.ts`(`postPath`), 404 페이지의 대체 주소 이동, 관리자 Google 로그인 돌아오는 주소(`/admin/login/` — 2026-12-04 시험 때는 없앤 `/admin/reset/`).
- 고치려면: `astro.config.mjs` 에 `base` + 모든 내부 경로를 `import.meta.env.BASE_URL` 기준으로(여러 담당 영역 파일), `scripts/fonts.mjs` 가 만드는 글꼴 CSS 경로, 이미지 목록, 검사 규칙(끝 슬래시·preload 경로) 수정. 규모가 크고 도메인이 생기면 필요 없어진다.
- 지금은 배포 검사가 하위 경로 주소를 **막는다**(`--env` 실패).
- 도메인 없이 루트 경로로 올리는 다른 방법: 저장소 이름을 `ai-aca.github.io` 로 만든 조직 사이트(주소 `https://ai-aca.github.io/`)로 배포하면 루트 경로라 동작한다(검사 통과하는 주소). 조직 사이트 자리 사용 여부는 원장님·조직 관리자 결정.

## 7. 공개 직후 확인

### 7-0. 검색 막음 풀림 확인 → 구글 Lighthouse 다시 재기 (공개 직후 가장 먼저)

1. 검색 막음이 풀렸는지(4-2): `https://도메인/robots.txt` 에 `Disallow: /` 한 줄만 있지 않고 `Disallow: /admin/` + `Sitemap:` 줄이 있다 · 통합 메인 · 센터 메인 · 글 하나의 소스에 `noindex` 메타가 없다(관리자 쪽에만 있음) · 응답 머리에 `X-Robots-Tag: noindex` 가 없다(개발자 도구 네트워크). 하나라도 남아 있으면 테스트 주소로 빌드된 것 — `PUBLIC_SITE_URL` 을 확인하고 다시 배포한다.
2. 그다음 7-1 처럼 공개 주소에서 Google Lighthouse(PageSpeed Insights)를 다시 잰다. 검색 막음이 남은 채 재면 SEO 점수가 낮게 나온다.

### 7-1. 실제 주소에서 Lighthouse 다시 재기

- 실험실 값(2026-12-04, 이 PC, 가짜 글 빌드, 5회 가운데): 통합 메인 성능 98 · LCP 2.18s, 송도센터 99 · 1.81s, 글 페이지 99 · 1.96s (docs/09).
- 공개 주소는 GitHub Pages(HTTP/2·CDN)라 값이 다를 수 있다. 재는 법: Chrome 개발자 도구 Lighthouse(모바일, 성능) 또는 PageSpeed Insights 에 `https://도메인/`, `/songdo/`, 글 하나. 3회 이상 재고 가운데 값을 docs/09 에 적는다. 목표: 성능 90+, LCP 2.5초 이하, CLS 0.05 이하, SEO 100.
- canonical 이 절대 주소가 되므로 SEO 점수는 공개 주소에서 다시 본다.

### 7-2. 실제 기기 (QA-REPORT 4절 순서 그대로, 공개 주소에서)

아이폰 사파리 → 갤럭시 크롬 → 갤럭시 삼성 인터넷 → 카카오톡에서 열기, 기기마다:

- [ ] 하단 바가 홈 막대에 가리지 않음(통합 메인·송도센터)
- [ ] 입력칸을 눌러도 화면 확대 없음, 두 손가락 확대는 됨
- [ ] 진단 테스트 예약 제출 → 접수 완료(학생 이름에 `[테스트]` — 예약함의 숨기기 + 완전 삭제(총괄 관리자만)는 PR #242 에서 만드는 중이다). 카카오톡 안에서도
- [ ] 센터 [전화 걸기]·하단 [센터 전화]가 전화 앱을 엶
- [ ] 동작 줄이기 켜고 모든 글·버튼 보임
- [ ] VoiceOver 로 첫 화면 제목·실적·예약 칸 읽기
- [ ] 카카오톡 공유 미리보기에 제목·설명·이미지(og:image 1200×630)가 나옴 — 절대 주소가 있어야 나오므로 공개 뒤에만 확인 가능

### 7-3. 관리자 실제 로그인 (원장님 계정, 휴대폰과 PC 둘 다)

- [ ] `/admin/login/` [Google 계정으로 로그인] → Google 계정 고르기 → `https://도메인/admin/login/` 으로 돌아와 관리자 화면이 열림(5절 Redirect URLs)
- [ ] 글 쓰기 → 임시저장 → 다시 열어 이어 쓰기 → 공개. 목록에 바로 보이고, 정적 주소는 3절을 켰으면 몇 분 뒤 열림(안 켰으면 대체 주소 `…/view/?no=`)
- [ ] 사진 여러 장 올리기(휴대폰 사진첩에서). 순서 바꾸기·대표 지정·설명
- [ ] **HEIC**: 아이폰 사진을 올렸을 때. 코드상 브라우저가 못 읽는 형식은 "JPG·PNG·WebP 로 저장해서 다시 올리세요" 안내(docs/08). 아이폰 사파리가 사진첩에서 고를 때 JPEG 로 바꿔 주는지는 **미확인** — 실제로 올려 보고 기록
- [ ] **화질**: 올린 사진이 긴 변 1600px·WebP 품질 0.82(사파리 JPEG)로 줄어든다(docs/08). 글 페이지에서 휴대폰·PC 로 보고 흐리지 않은지 원장님 확인
- [ ] 센터 관리자 계정으로 로그인해 자기 센터 예약만 보이는지(QA-REPORT 2-2 #4, 아직 확인 못 함)
- [ ] 센터 정보(법인·전화) 수정 → 다시 빌드 뒤 센터 페이지·푸터에 반영

### 7-4. 공개 전 · 당일에 더 할 일 (총괄 점검 2026-12-18, 위 절에 없던 것)

| # | 할 일 | 지금 상태 | 누가 · 언제 |
|---|---|---|---|
| 1 | 운영실 쪽 7일 지난 임시 사진 정리용 DB 함수 `supabase/media-referenced.sql`(묶음 MR) | **적용됨**(총괄 읽기 전용 조회 2026-12-18 00:25, docs/07) — 할 일 없음 | — |
| 2 | AI 서버 함수 `ai-write` · `ai-extract` · `ai-image` 최신판 설치 | **2026-12-17 16:51 다시 설치됨**. AI 스위치는 꺼져 있다(총괄 확인) — AI 를 쓰지 않으면 할 일 없음 | — |
| 3 | AI 기능을 켤 때(원장님 결정 뒤에만): 비밀 값 `AI_WRITE_MODE` · `AI_EXTRACT_MODE` · `AI_EXTRACT_FILES` · `AI_IMAGE_MODE` · (자료 받기) `WHUB_INGEST_MODE`, DB `ai_limits.enabled` 와 목적별 하루 숫자 | 꺼짐 | 원장님 승인 뒤 Supabase 프로젝트 관리자. 켜는 값 · 끄는 법은 docs/07 각 함수 절 |
| 4 | 비공개 임시저장 시험 글 31건(16~18, 23~50) 정리 | 남아 있음 | 1-8 |
| 4-1 | 관리자 계정 | 운영 `admins` 1줄(총괄 관리자 1명, 2026-12-18 00:25 총괄 읽기 전용 확인) — 지울 시험용 계정 없음 | 1-8 · 5절 |
| 5 | GitHub 저장소 비공개(Private) 전환 | 원장님 지시 "완성 뒤 비공개" | 정식 도메인 첫 배포 · 7-0 확인 직후. **먼저 호스팅 요금제를 본다** — GitHub Pages 는 무료 요금제에서 비공개 저장소로 배포할 수 없고(유료 요금제 필요), Cloudflare Pages 는 비공개 저장소도 무료로 배포한다(요금 조건은 전환 날 각 회사 안내로 다시 확인). 비공개로 바꾸면 Actions 무료 시간 한도도 생긴다(3-2) |

## 8. 되돌리기

- 사이트 내리기: Settings → Pages → Unpublish(또는 Source 를 None). 검색에 이미 잡힌 주소는 서치 콘솔 "삭제" 요청 — 방법 미확인.
- 잘못된 배포: 이전 커밋으로 Deploy 를 다시 실행(Run workflow 에서 브랜치·커밋 선택은 main 만 — 되돌리는 커밋을 main 에 만든 뒤 실행).
- 자동 반영 끄기: `AUTO_DEPLOY` 삭제.
