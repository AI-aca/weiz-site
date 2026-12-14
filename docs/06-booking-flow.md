# 06. 예약 흐름

> 원장님 결정(2026-11-30): 진단 후 운영실에서 반을 배정하므로 **수강신청은 쓰지 않는다.** 아래 B절(수강신청)은 삭제 표시만 남긴다.
> 수강신청서(ApplicationForm)·강좌 상세·관리자 수강신청 화면을 지웠고, `course_applications` 표는 남아 있지만 쓰지 않는다(docs/07).

## 원칙

- **회원가입·로그인 없이 제출.** 경쟁사(크레버스)는 로그인+자녀 등록+선호 지점 등록이 필요해 이탈이 큼 → 우리는 바로 제출.
- 제출 데이터는 **해당 센터 관리자만** 볼 수 있다(RLS). 방문자는 제출 후 자신의 내용을 다시 조회할 수 없다.
- 개인정보 수집 주체 = **예약한 센터의 법인** (동의문에 법인명 표시).

## A. 예약 (진단 테스트 · 상담 · 설명회) → 테이블 `inquiries`

### 필드

| 라벨 | name | 타입 | 필수 | DB 칼럼 / 값 |
|---|---|---|---|---|
| 예약 종류 | kind | select | ● | `test`(진단 테스트, 기본) / `consult`(상담) / `event`(설명회·간담회 참석) |
| 설명회 선택 | event_id | select | kind=event일 때 ● | 다가오는 `events` 목록 |
| 센터 | center_id | select (세 화면 모두 보임 · 센터 페이지와 `/reserve/?center=` 는 그 센터를 미리 고름) / 글 속 창은 위 글 "{센터명}로 예약됩니다." | ● | `songdo` 등 |
| 과목 | subject | select | test · event 일 때 ● (consult 는 칸 없음, DB 값 null) | `math` / `science` / `both` |
| 상담 방식 | method | select | (consult일 때) | `visit` / `phone` |
| 학생 이름 | student_name | text | ● | 2~20자 |
| 학교 · 학년 | school, grade | text / select | ● | 학교명 자유 입력, 학년 select(초4~중3, 고1) |
| 학부모 연락처 | parent_phone | tel | ● | `inputmode="tel" autocomplete="tel"`, 숫자만 저장 `01012345678` |
| 희망 날짜 | preferred_date | date | ● | 오늘 이후, 일요일 선택 시 안내 |
| 희망 시간 | preferred_time | select | ● | 평일 14–16 / 16–18 / 18–20 / 토 오전 / 토 오후 (센터별 다르면 `centers.hours` 기반으로 확장) |
| 관심 분야 (선택) | interest · interest_other → message | 체크 단추 7개(fieldset · legend, 여러 개 고름): 수학 교과 · 수학 사고력 · 과학 교과 · 과학 사고력 · 고입 준비 · 영재교육원 준비 · 기타. 기타를 고르면 한 줄 글 칸(100자 이내) | | test · consult 만(event 는 칸 없음, null). 저장 꼴 `관심 분야: A, B / 기타: 글`, 안 고르면 null (`formatInterest` · `parseInterest`, src/lib/booking.ts) |
| 개인정보 동의 | privacy_agreed | checkbox | ● | 문구: `개인정보 수집·이용 동의 (필수)` + `수집 주체: {센터 법인명} · 내용 보기` |

- 세 예약 화면(통합 메인 · 센터 페이지 · `/reserve/`)과 글 속 예약 창은 같은 칸 · 같은 순서 · 같은 짝이다(창은 종류 · 센터 · 설명회를 위 글로 보여 준다). 종류가 바뀌면 칸이 바로 바뀐다: 희망 날짜 · 시간과 관심 분야는 event 에서 숨고, 과목은 consult 에서 숨는다.
- 왼쪽 순서 단계는 01 회원가입 없이 예약 · 02 센터에서 확인 후 확정 연락 · 03 센터 방문 진단 · 결과 상담이며, 03 은 진단 테스트일 때만 보인다. 제목은 종류를 따른다(event 면 "참석 예약").
- 동의문의 수집 항목은 보이는 개인정보 칸과 같다: test · consult "학생 이름, 학교, 학년, 학부모 연락처, 희망 날짜·시간, 관심 분야(선택한 경우)", event "학생 이름, 학교, 학년, 학부모 연락처".
- 센터를 바꾸면 동의문의 법인명도 바뀌어야 한다.
- "내용 보기"는 같은 화면에서 펼치는 아코디언(수집 항목, 목적, 보유 기간, 거부 권리와 불이익)으로. 새 페이지로 보내지 말 것.

### 검증 (클라이언트)

- 연락처: `^01[016789][0-9]{7,8}$` (하이픈 자동 제거)
- 오류는 해당 칸 아래 빨간 글자 대신 `--c-ink` 글자 + 아이콘, 첫 오류 칸으로 스크롤·포커스
- 제출 버튼은 전송 중 비활성 + "예약 중…"

### 설명회 신청 조건 (DB 가 강제, 글 자동화 5단계 · 운영 DB 적용 2026-12-07)

`supabase/event-notice.sql` 묶음 5E — 제약 `inquiries_event_kind_check` + 트리거 `inquiries_event_guard`(넣기 전, 모든 역할). 화면이 걸러도 DB 가 한 번 더 막는다.

| 조건 | 어기면(오류 코드 · 문구) |
|---|---|
| `kind = 'event'` 이면 `event_id` 필수, 다른 종류(`test`·`consult`)면 `event_id` 없음 | 23514(제약 위반) |
| 일정이 있고 공개(`status = 'published'`) | 42501 `신청할 수 없는 설명회입니다.` (없는 번호 · 임시저장 · 확인 대기) |
| 센터 일정이면 신청 센터(`center_id`)와 같음. 통합 일정(`events.center_id` null)은 어느 센터로든 신청 가능 | 42501 `고른 센터의 설명회가 아닙니다.` |
| 마감(`is_closed`)이 아님 — 운영실·원장님이 [마감]을 누른다. 자동 마감 없음 | 42501 `신청이 마감된 설명회입니다.` |
| 지금이 신청 마감(`apply_until`, 비면 시작 시각 `event_at`) 전 | 42501 `신청 기간이 끝난 설명회입니다.` |

- 정원(`capacity`)이 찼는지는 DB 가 보지 않는다(신청 인원 칸 없음, 원장님 결정 2026-12-07). 정원은 운영실만 보고 방문자에게 공개하지 않는다(방문자 권한 회수 5F-2 적용됨 2026-12-07 — anon 의 `capacity` 조회 401, 나머지 15칸 200, docs/07 "설명회·간담회 일정(events)").
- 신청 화면의 설명회 목록은 위 조건을 미리 걸러 보여 준다(공개 · 마감 아님 · 신청 마감 전 · 센터 일정 또는 통합). 걸러도 목록을 띄운 뒤 마감될 수 있으므로 제출 실패 문구(아래 "제출")를 그대로 둔다.
- 예약 종류 이름: `event` = "설명회·간담회 참석"(원장님 결정 2026-12-07). 방문자 예약 양식 · 관리자 예약함(종류 칸 · 거르기 · 내보내기, src/lib/admin/labels.ts)이 같은 이름을 쓴다.
- 신청이 붙은 일정은 지울 수 없다(`inquiries.event_id` 외래키). 내리기만 한다.

### 제출

```ts
const { error } = await supabase.from('inquiries').insert({
  center_id, kind, event_id, subject, method,
  preferred_date, preferred_time,
  student_name, school, grade, parent_phone, message,
  privacy_agreed: true,
});
// .select() 붙이지 말 것 — anon 은 조회 권한이 없어 실패
```

- 성공 화면(같은 자리 교체): `예약이 접수되었습니다.` / `{센터명}에서 확인 후 {영업일 기준 [시간]} 안에 연락드립니다.` / [센터 전화 걸기] [홈으로]
- 실패: `잠시 후 다시 시도해 주세요. 급하시면 {센터 전화}로 연락 주세요.` + 전화 버튼

### 스팸 방지

- 1단계(필수, T3): 숨은 허니팟 칸(`website`, 채워지면 조용히 성공 화면만 표시하고 전송 안 함) + 페이지 진입 후 3초 이내 제출 차단 + 같은 브라우저 1분 내 재제출 차단
- 2단계(선택, 추후): Cloudflare Turnstile + Supabase Edge Function에서 토큰 검증 후 insert (이 경우 anon insert 정책을 닫고 Edge Function만 허용하도록 RLS 변경)

### 알림 (미정)

- 새 예약 시 센터 관리자에게 알림: Supabase Database Webhook → Edge Function → 이메일 / 문자 / 카카오 알림톡 중 원장님 결정 후 구현
- 결정 전까지 관리자 화면 대시보드에 "새 예약 n건" 배지

## ~~B. 수강신청 → 테이블 `course_applications`~~ (삭제, 원장님 결정 2026-11-30)

아래는 기록으로만 남긴다. 화면·코드는 없다.


- 강좌 상세(`/[center]/courses/[id]`) 하단 신청서
- 필드: 학생 이름 · 학교 · 학년 · 학부모 연락처 · 메모 · 개인정보 동의(수집 주체 = 강좌 센터 법인)
- 강좌 `status = closed`이면 신청서 대신 "마감되었습니다" + [대기·상담 예약]
- 성공 화면: `신청이 접수되었습니다. 등록 확정은 센터에서 연락드린 뒤 이뤄집니다.`

## C. 상태 흐름 (관리자 처리)

```
inquiries:            new → contacted → booked → done
                         ↘ canceled
course_applications:  (쓰지 않음)
```
