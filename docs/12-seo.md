# 12. 검색 노출 (SEO)

학부모는 "송도 수학학원", "청라 과학학원", "배곧 영재학교 대비" 처럼 **지역 + 과목**으로 검색한다. 센터 페이지마다 독립된 정적 HTML과 고유 메타가 핵심이다.

## 페이지별 메타

| 페이지 | title | description |
|---|---|---|
| `/` | `[브랜드명] 수학·과학 \| 송도·청라·시흥배곧·김포한강·산본` | `[확정 필요]` |
| `/songdo` 등 | `{센터명} 수학·과학 학원 \| [브랜드명]` | `{지역} 영재학교·과학고·내신 대비 수학·과학. 진단 테스트 예약.` `[확정 필요]` |
| 글 페이지 | `{글 제목} \| {센터명 또는 브랜드}` | 요약(비면 짝 일정의 일시 · 장소 · 대상, 일정이 없으면 본문 앞부분 120자) |

- `canonical` 절대 경로, `og:title / og:description / og:image(1200×630) / og:url`, 카카오톡 공유 미리보기 확인
- `lang="ko"`

## 구조화 데이터 (JSON-LD)

- 센터 페이지: `EducationalOrganization`(또는 `LocalBusiness`) — name, address(PostalAddress), telephone, url, geo(lat/lng), openingHours, parentOrganization(통합 사이트)
- 통합 메인: `Organization` + `subOrganization` 5개
- 설명회 상세: `Event` (startDate, endDate, location). 장소 칸이 비었거나 그 센터 안을 말하는 일정만 센터 주소 · 좌표로 낸다. 바깥 장소 · 온라인 · 어디인지 모르는 일정은 넣지 않는다(`src/lib/event-place.ts` — 구글은 실제 장소의 주소를 요구하는데 자료에 없다. 화면의 일정 상자에는 적은 장소가 그대로 보인다). 안내 글이 있는 센터 일정은 대표 주소가 글 쪽이라 글 쪽에도 넣는다. 통합 일정은 주소를 정할 수 없어 넣지 않는다
- 글 페이지: `BlogPosting` (headline, datePublished, dateModified, image = 대표 이미지, author·publisher = 센터 `EducationalOrganization` 또는 통합 `Organization`, url·mainEntityOfPage = 정적 글 주소)

## 기술 설정

- `sitemap.xml` 하나를 빌드 때 직접 만든다(src/components/seo/sitemap.mjs, `sitemap-index.xml` 은 만들지 않음), `/admin` 제외. 테스트 주소 빌드의 `robots.txt` 에는 Sitemap 줄을 일부러 넣지 않는다
- `robots.txt`: `Disallow: /admin`, Sitemap 경로
- 네이버 서치어드바이저, 구글 서치 콘솔 소유 확인 메타 태그 자리(`[원장님 계정으로 발급]`)
- 네이버 플레이스(지도) 센터별 등록 정보와 사이트의 주소·전화가 **완전히 같게**
- 동적 섹션(공지 등)은 클라이언트 렌더라 검색 반영이 늦을 수 있음 → 센터 페이지의 핵심 텍스트(센터 소개, 과목, 주소, 실적 최신값)는 빌드 시 정적으로 넣는 것을 권장. 실적은 하루 1회 예약 빌드로 갱신.
- 404 페이지: 센터 바로가기 5개 + 홈 링크. robots noindex. 아직 빌드되지 않은 일정 주소(`/events/{id}/`)는 글 주소처럼 대체 주소(`/events/view/?id=`)로 옮긴다
- 가짜 주소 둘(정식 · 테스트)로 빌드해 쪽마다 보는 검사: `node scripts/check/launch-build.mjs`(제목 40자 · 설명 110자, 시험용 글자, 공유 그림과 크기, 구조 정보 = DB 값, 감춘 센터 · 임시저장 글)

## 글 SEO · RSS (원장님 결정 2026-11-30)

네이버 블로그 대신 이 사이트에 글을 올리므로 글이 검색에 잡혀야 한다.

- **글마다 정적 페이지**: 빌드 때 발행된 글(`posts.status = 'published'`)을 읽어 만든다(`src/lib/posts-build.ts`).
  주소: 센터 이야기 `/{center}/stories/{번호}/`, 센터 공지 `/{center}/notices/{번호}/`, 입시정보 `/admission/{번호}/`, 통합 공지 `/notices/{번호}/`.
  목록: `/{center}/stories/`(`?category=`), `/{center}/notices/`, `/admission/`(`?category=`), `/notices/`. 목록도 빌드 때 글 링크를 정적으로 담는다.
- **canonical = 정적 글 주소.** 마지막 빌드 뒤 발행된 글은 대체 주소 `…/view/?no={번호}`(noindex, sitemap 제외)에서 같은 틀로 그린다.
  정적 페이지가 생긴 뒤 대체 주소로 들어오면 정적 주소로 옮긴다. 정적 주소로 먼저 들어오면 404 페이지가 대체 주소로 옮긴다.
- 메타: 제목 `{글 제목} | {센터명 또는 브랜드}`, 설명 = 요약(비면 짝 일정의 일시 · 장소 · 대상, 일정이 없으면 본문 앞부분 — 접는 명단은 제목만, 학생 줄은 넣지 않는다), `og:type=article`, `og:image` = 대표 이미지(크기는 알 때만 적음). 카카오톡 등에서 WebP 미리보기가 안 뜰 수 있어 공유 그림만 JPG 로 나간다: 저장소의 WebP · PNG 는 빌드가 만든 JPG 판(`/_covers/`, 비율 그대로 · 자르지 않음), JPG 는 원본 그대로, 못 만들면 센터 판. 화면의 그림 · 구조 정보 · RSS 는 그대로다(`lib/cover-copies.ts shareImage`).
- 막 올린 글을 다음 빌드 전에 공유하면 미리보기는 글 제목 · 사진이 아니라 쪽 이름("공지사항 | 송도센터")으로 뜬다. 대체 주소(…/view/?no=)는 글을 브라우저가 그리는데 카카오톡은 스크립트를 돌리지 않고 HTML 머리만 읽고, 정적 호스팅은 번호마다 다른 머리를 줄 수 없다. 줄이는 길은 아래 자동 빌드(켜면 몇 분) 뿐이다 — 켜기 전에는 사이트를 새로 올린 뒤 글 주소(…/번호/)를 보낸다.
- sitemap: 빌드된 글 페이지와 목록을 넣고 `…/view/`·RSS 파일은 뺀다. 글 · 일정이 0건인 목록도 뺀다 — 1건이 생기면 다음 빌드에 다시 들어간다(총괄 결정 2026-12-26, noindex 는 붙이지 않음)(`src/components/seo/sitemap.mjs`).
- RSS 2.0: 통합 `/rss.xml`(입시정보 + 통합 공지), 센터별 `/{center}/rss.xml`(센터 이야기 + 센터 공지). 최신 50개.
  사이트 주소(`PUBLIC_SITE_URL`)가 정해지기 전에는 링크를 경로로만 적는다(도메인 확정 후 다시 빌드하면 절대 주소).
- 글 본문은 빌드 때 HTML 로 들어가므로 검색 로봇이 바로 읽는다. 본문은 허용한 요소만 만든다(docs/05, XSS 방지).

## 발행 후 자동 빌드 (코드 준비됨 2026-12-04 — 연결은 공개 당일, docs/17 3절)

> 2026-12-04 배포 준비 PR: 아래 설계대로 `supabase/functions/rebuild-site/`(함수·판단 규칙·시험)와 `deploy.yml` 의 `repository_dispatch` 트리거를 넣었다. 바뀐 점: ① `cancel-in-progress` 는 **false 유지**(진행 중 배포를 끊지 않고, 대기 1개가 새 신호로 바뀌어 연속 변경이 많아야 2번 빌드) + 신호 뒤 60초 모으기. ② 자동 신호는 저장소 변수 `AUTO_DEPLOY=true` 일 때만 빌드. ③ `schedule` 은 주석(공개 당일 켬). ④ `centers`·`events`·`results` 변경도 다시 빌드(빌드 때 정적 페이지에 들어감). ⑤ 웹훅 머리글 이름 `x-rebuild-secret`, 함수는 `--no-verify-jwt` 로 배포. 적용 순서·누가 할지: docs/17 3-1.


정적 글 페이지는 빌드 때 만들어지므로, 글을 발행·수정·삭제하면 사이트를 다시 빌드해야 검색용 정적 페이지가 바뀐다.
빌드 전까지는 목록(브라우저 최신 조회)과 대체 주소로 바로 보이므로 방문자에게 공백은 없다. **이번 작업에서는 워크플로우를 실행하거나 Pages 를 켜지 않았다.**

권장 방식: **Supabase Database Webhook → Edge Function → GitHub `repository_dispatch` → deploy.yml**

1. `deploy.yml` 의 `on:` 에 `repository_dispatch: { types: [posts-changed] }` 와 하루 1회 `schedule`(놓친 신호 보완)을 더한다.
   `concurrency: { group: pages, cancel-in-progress: true }` 로 바꿔, 글을 연달아 고쳐도 마지막 빌드 하나만 끝까지 돌게 한다.
2. Edge Function `rebuild-site`(새로 만듦): 요청 머리글의 공유 비밀 값을 확인한 뒤
   `POST https://api.github.com/repos/AI-aca/weiz-site/dispatches` 에 `{"event_type":"posts-changed"}` 를 보낸다.
   발행 상태가 아니었고 지금도 아닌 변경(임시저장끼리의 수정)은 건너뛴다(webhook 본문의 `record.status`·`old_record.status` 비교).
3. Supabase 대시보드 → Database → Webhooks: 표 `posts`, 이벤트 insert·update·delete → Edge Function `rebuild-site`, 머리글에 공유 비밀 값.
4. (선택) 관리자 화면에 통합 관리자용 [사이트에 바로 반영] 버튼 → 같은 함수 호출.

필요한 비밀 값과 두는 곳(코드·저장소·브라우저에 넣지 않는다):

| 값 | 두는 곳 | 용도 |
|---|---|---|
| `GITHUB_DISPATCH_TOKEN` | Supabase → Edge Functions → Secrets | GitHub fine-grained 토큰. 이 저장소 하나만, 권한 **Contents: Read and write**(repository_dispatch 에 필요). 만료일을 두고 갱신 |
| `REBUILD_WEBHOOK_SECRET` | Supabase Edge Functions Secrets + Database Webhook 머리글 | webhook 이 보낸 요청인지 확인(아무나 빌드를 돌리지 못하게) |
| `PUBLIC_SUPABASE_URL`·`PUBLIC_SUPABASE_ANON_KEY`·`PUBLIC_SITE_URL` | GitHub → Settings → Secrets and variables → Actions → **Variables**(이미 deploy.yml 이 읽음) | 빌드가 발행된 글을 읽는다(anon key 로 발행 글만 보임) |

- 빌드는 anon key 로 발행된 글만 읽으므로 service 키가 필요 없다.
- 대안: GitHub Actions `schedule` 만 켜기(예: 1시간마다). 설정은 간단하지만 정적 페이지 반영이 최대 1시간 늦고 Actions 사용량이 늘어난다.
