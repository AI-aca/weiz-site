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
- 방문자: 공개 공지 조회 O, 숨김 공지 조회 X, 예약·수강신청 제출 O, 예약 목록 조회 X(권한 거부), 관리자 목록 조회 X
- 송도 관리자: 송도 예약 조회 O, 청라 공지 작성 X, 통합 공지 작성 X, 송도 센터 정보 수정 O, 산본 센터 정보 수정 X, 관리자 계정 생성 X
- 통합 관리자: 통합 공지 작성 O
- 합계 뷰: 숨김(is_visible=false) 실적은 합계에서 제외 O
- 마감(closed) 강좌에 수강신청 X

운영 Supabase에서도 같은 시나리오로 한 번 더 확인할 것(T4 완료 조건).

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
- 업로드는 관리자만: Storage 정책을 `storage.objects`에 추가 (경로 첫 폴더 = center_id, `can_manage(첫 폴더)`일 때 insert/update/delete 허용). schema.sql에는 아직 없음 → **T4에서 작성하고 이 문서에 추가**
- 업로드 전 브라우저에서 이미지 리사이즈(긴 변 2000px, WebP) 권장

## 보안 체크

- 프론트엔드에는 anon key만. service_role 키는 Edge Function 환경변수에만.
- Auth 설정: 외부 가입 끄기, 비밀번호 최소 길이 10, (가능하면) 관리자 2단계 인증
- 관리자 페이지 `noindex`, robots.txt에서 `/admin` 제외
- 관리자가 입력한 본문은 이스케이프 후 출력(XSS)
- 개인정보(inquiries, course_applications) 보관 기간: `[원장님·법무 확인 필요 — 예: 상담 종료 후 1년]` → 정해지면 주기적 삭제(pg_cron 또는 관리자 일괄 삭제 버튼)
