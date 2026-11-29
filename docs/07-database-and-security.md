# 07. 데이터베이스 · 보안

전체 SQL: `supabase/schema.sql` (Supabase SQL Editor에서 한 번에 실행)
개발용 샘플: `supabase/seed-sample.sql` (**운영 DB에 넣지 말 것**)

## 테이블

| 테이블 | 내용 | 방문자(anon) | 센터 관리자 | 통합 관리자 |
|---|---|---|---|---|
| `centers` | 5개 센터 정보 + 법인 정보 + 좌표 + 개설 과목 | 읽기(노출분) | 자기 센터 수정 | 전체 |
| `admins` | 관리자 계정(owner / manager + center_id) | ✕ | 본인 조회 | 전체 |
| `courses` | 수강신청 강좌 (center, subject math/science) | 읽기 | 자기 센터 CRUD | 전체 |
| `course_applications` | 수강신청서 | **쓰기만** | 자기 센터 조회·처리 | 전체 |
| `timetables` | 학기별 시간표 파일 | 읽기 | 자기 센터 CRUD | 전체 |
| `exam_analyses` | 학교별 내신분석 글 | 읽기 | 자기 센터 CRUD | 전체 |
| `notices` | 공지 (center_id null = 통합) | 읽기 | 자기 센터 CRUD | 전체 + 통합 |
| `events` | 설명회 (center_id null = 통합) | 읽기 | 자기 센터 CRUD | 전체 + 통합 |
| `inquiries` | 예약(진단 테스트/상담/설명회) | **쓰기만** | 자기 센터 조회·처리 | 전체 |
| `reviews` | 후기 (관리자가 등록, is_featured = 메인 노출) | 읽기 | 자기 센터 CRUD | 전체 |
| `results` | 합격 실적 (센터·연도·카테고리·인원) | 읽기 | 자기 센터 CRUD | 전체 |
| `results_total` (뷰) | 연도·카테고리별 5개 센터 합계 | 읽기 | 읽기 | 읽기 |

- "읽기"는 `is_visible = true`인 행만. 관리자는 숨김 행도 본다.
- 권한 함수: `can_manage(center_id)` — owner면 항상 true, manager는 자기 센터일 때만. `center_id`가 null(통합)이면 owner만.

## 로컬 검증 결과 (PostgreSQL 16, Supabase auth 흉내)

통과한 항목:
- 방문자: 공개 공지 조회 O, 숨김 공지 조회 X, 예약·수강신청 제출 O, 예약 목록 조회 X(권한 거부), 관리자 목록 조회 X — 운영 DB 결과는 아래 "운영 DB 방문자 권한 확인" 절
- 송도 관리자: 송도 예약 조회 O, 청라 공지 작성 X, 통합 공지 작성 X, 송도 센터 정보 수정 O, 산본 센터 정보 수정 X, 관리자 계정 생성 X
- 통합 관리자: 통합 공지 작성 O
- 합계 뷰: 숨김(is_visible=false) 실적은 합계에서 제외 O
- 마감(closed) 강좌에 수강신청 X

운영 Supabase에서도 같은 시나리오로 한 번 더 확인할 것(T4 완료 조건).

## 운영 DB 방문자 권한 확인 (2026-11-30)

`schema.sql`의 "Data API 권한" 끝에 있는 `revoke`(개인정보·관리자 테이블의 방문자 기본 권한 회수)를 운영 DB에 적용한 뒤 방문자(anon key)로 확인한 결과:

| 요청 | 결과 |
|---|---|
| `inquiries`·`course_applications`·`admins` 조회 | 권한 거부(HTTP 401) |
| 예약 제출(insert, 결과를 되돌려 받지 않음) | 201 성공 |
| `status`를 조작한 제출 | 거부 |

- 적용 전에는 같은 조회가 `200 []`(RLS가 행만 가림)이었다. 지금은 테이블 권한과 RLS 두 겹으로 막힌다.
- 방문자 제출은 `.insert()`만 쓴다. `.select()`를 붙여 결과를 돌려받으려 하면 조회 권한이 없어 실패한다.

## 조회 예시

```ts
// 통합 실적
supabase.from('results_total').select('category,total').eq('year', 2026);

// 센터 실적
supabase.from('results').select('category,count').eq('center_id', 'songdo').eq('year', 2026);

// 강좌
supabase.from('courses').select('*').eq('center_id', 'songdo').eq('subject', 'math').order('sort_order');

// 센터 + 통합 공지 최근 3개
supabase.from('notices').select('id,title,created_at,center_id')
  .or('center_id.eq.songdo,center_id.is.null').order('pinned', { ascending: false })
  .order('created_at', { ascending: false }).limit(3);

// 다가오는 설명회
supabase.from('events').select('*').gte('event_at', new Date().toISOString()).order('event_at').limit(3);
```

## Storage

- 공개 버킷 `media` 하나: `media/{center_id}/timetables/…`, `media/{center_id}/exams/…`, `media/{center_id}/photos/…`, `media/common/…`
- 업로드는 관리자만: `supabase/storage-policies.sql` (T4). schema.sql 다음에 SQL Editor 에서 실행한다(여러 번 실행해도 같은 결과). 운영 DB: media 보관함과 정책 **적용됨(2026-11-29)**.
  - 버킷 `media`: 공개(public), 파일 최대 10MB, 형식 `image/webp`·`image/jpeg`·`image/png`·`application/pdf`
  - `storage.objects` 정책 4개(`media_admin_select/insert/update/delete`, authenticated): `bucket_id = 'media' and can_manage((storage.foldername(name))[1])`
  - 센터 관리자는 자기 센터 폴더만, 통합 관리자는 전체 + `common`. `common`은 어떤 센터 id 와도 같지 않으므로 통합 관리자만 쓸 수 있다.
  - 방문자는 공개 주소(`/storage/v1/object/public/media/…`)로만 읽는다. 목록 조회 권한은 없다.
- 관리자 화면은 올리기 전에 브라우저에서 이미지를 긴 변 2000px WebP 로 바꾼다(WebP 인코딩을 못 하는 브라우저는 JPEG). PDF 는 그대로. 경로: `{center_id 또는 common}/{timetables|exams|photos}/{연도}/{임의 id}.{확장자}` (`src/lib/admin/media.ts`)
- 글을 지우거나 파일을 바꾸면 옛 파일도 지운다(실패해도 글 저장은 유지). 공지 본문에 넣은 이미지(`![이미지](주소)` 줄)는 공지를 지워도 남는다.

## 관리자 계정 함수 (Edge Function `invite-admin`)

- 위치: `supabase/functions/invite-admin/index.ts` (T4). Auth 관리자 API(초대·차단·이메일 조회)는 서비스 키가 필요해 브라우저 대신 이 함수가 부른다.
- 운영 프로젝트 배포: **적용됨(2026-11-29)**. 통합 관리자(owner) 1명 등록: **적용됨(2026-11-29)**.
- 함수는 요청의 access token 으로 호출자를 확인하고, `admins.role = 'owner'`가 아니면 403 을 돌려준다.
- 동작: `list`(관리자 + 이메일·최근 로그인·초대 수락 여부·차단 여부), `invite`(센터 관리자 초대 메일 + `admins` 행 추가, 행 추가 실패 시 계정 삭제로 되돌림), `update`(이름·소속 센터), `disable`/`enable`(Auth ban, `admins` 행은 남김).
- 비활성화한 계정은 새로 로그인할 수 없다. 이미 발급된 access token 은 만료(기본 1시간)까지 유효하다(RLS 는 `admins` 행만 보기 때문). 즉시 끊어야 하면 `admins` 행을 지운다.
- 환경변수: `SUPABASE_URL`·`SUPABASE_ANON_KEY`·`SUPABASE_SERVICE_ROLE_KEY`는 Supabase 가 자동으로 넣는다. 선택: `ADMIN_ALLOWED_ORIGINS`(허용 출처, 쉼표 구분), `ADMIN_RESET_URL`(초대 링크 기본 주소).
- 초대·재설정 메일 링크는 `/admin/reset/`으로 와서 비밀번호(10자 이상)를 정한다. 이 주소를 Auth → URL Configuration 의 Redirect URLs 에 넣어야 한다.

## 관리자 화면에서 아직 못 하는 것 (DB 칸 없음 · 결정 대기)

- 합격 실적 "연도별 각주 문구"(docs/08): 저장할 테이블·칸이 schema.sql 에 없다. 칸이 정해지면 관리자 화면에 추가한다. `[소유자 결정 필요]`
- 보관 기간 지난 예약 일괄 삭제(owner): 보관 기간 확정 후(아래 보안 체크).
- 공지 "이미지 첨부": 별도 칸이 없어 본문에 `![이미지](주소)` 줄로 넣는다. 센터·통합 페이지가 이 줄을 이미지로 보여 줄지는 T2/T1 의 본문 표시 방식에 달렸다.

## T4 완료 조건 확인 절차 (실제 프로젝트)

docs/08 완료 조건 3가지를 실제 Supabase 프로젝트에서 확인한 기록은 T4 PR 에 붙인다. 순서:

1. 송도 관리자로 로그인 → 예약함·강좌·공지 등에 송도 자료만 보이고 수정됨. 청라 자료를 주소로 열거나 고치려 하면 RLS 로 막힘(0행 또는 권한 오류).
2. 통합 관리자로 통합 공지 작성(센터 = 통합) → 통합 메인과 5개 센터 페이지에 표시(T1·T2 병합 후 확인).
3. 390px 휴대폰에서 예약함 → 상세 → 전화 걸기(tel:) → 상태 변경까지.


## 보안 체크

- 프론트엔드에는 anon key만. service_role 키는 Edge Function 환경변수에만.
- Auth 설정: 외부 가입 끄기 **적용됨(2026-11-29)**, 비밀번호 최소 길이 10 **적용됨(2026-11-29)**, (가능하면) 관리자 2단계 인증
- 관리자 페이지 `noindex`, robots.txt에서 `/admin` 제외
- 관리자가 입력한 본문은 이스케이프 후 출력(XSS)
- 개인정보(inquiries, course_applications) 보관 기간: `[원장님·법무 확인 필요 — 예: 상담 종료 후 1년]` → 정해지면 주기적 삭제(pg_cron 또는 관리자 일괄 삭제 버튼)
