# 품질 채점 결과 — 점수표 가(화면·기능)

- 일시: 2026-12-07T14:36:01.184Z · 커밋: af5665d · 기준: docs/18-quality-rubric.md · 합격선: 총점 95 이상 + 모든 항목 배점 70% 이상 + 즉시 불합격 0건
- 검수 결과 파일: docs/quality/review/2026-12-07-af5665d.json · Lighthouse: reports/quality/lighthouse/summary.json
- 결과: 경로 41개 중 합격 41, 불합격 0, 판정 보류 0
- 항목 제외 경로(docs/18 2-4·5절): not-found(속도 항목 제외)

## 글 자동화 5단계 재작업(PR #69 · #70 · #71) 독립 채점 요약(2026-12-07, main af5665d)

채점 담당: Orca worker task_060bfa6357b9. 이 변경을 만들지 않았고 코드를 고치지 않았다(채점 기록 · 탐침 파일 · 검수 JSON 만 더함). 운영 DB 는 supabase CLI `db query --read-only` 로 함수 본문 · 정책 · 트리거 · 줄 수만 읽었다(쓰기 0, service_role 키 미사용, 개인정보 표는 줄 수만).

- 결과(경로 지도 41경로 — 가짜 글 빌드 3경로 새로 들어옴): **합격 41 · 불합격 0 · 판정 보류 0**, 즉시 불합격 0건. 가장 낮은 경로: **96.0 넷(events-detail-query · center-songdo-event-notice · notices-event · events-detail)** — 모두 디자인 D2(글꼴) 0/2 감점. 앞 기록 최저 admin-write 95.2 → 98.7.
- 앞 기록에서 "아니오"였던 판단 칸 5칸(admin-write J7 · J9, admin-review J9, admin-events J9, admin-inquiries J7)은 근거가 고쳐져 모두 "예".
- **새 감점(기준 느슨하게 읽지 않음): #70 이 만든 글꼴 이름 'WEIZ Post Medium' · 'WEIZ Event Title/Text/Medium' 이 D2 기계 규칙 허용 목록(scripts/quality/score.mjs:186 `ALLOWED_FONTS`) 밖이라 설명회 4경로 D2 0/2.** 그려진 글자는 모두 Pretendard 원본 조각이라 모양 어긋남은 없으나, 규칙은 이름으로 판정한다. 목록을 늘리는 것은 기준 변경이므로 원장님 승인 대상(다음 재작업 A).

### 다시 잰 것

| 항목 | 결과 |
|---|---|
| `npm run check` | 통과 |
| `npm run score:collect`(포트 따로: VERIFY 8229 · QUALITY 8231 · FONTS 8232 · POSTS 8292 · FAKE 8291 · HUB 8293 · ADMIN_MOCK 8205 · EDITOR_MOCK 8206 · FORMS 8274 · 가짜 Supabase 58229) | 모든 단계 ✓. 정적 탐침 38경로 · 깨진 링크 0 · 비밀 값 0, verify 38경로 + 가짜 3경로 × 6폭 실패 0, design-probe · placeholders(실제 · 가짜) 통과 |
| 시험 | unit 123 · posts-e2e 32 · center-fake 11 · hub-e2e 7 · admin-mock 80 · editor-e2e 82 · forms-e2e 11 · check-selftest 131 — 모두 통과(앞: unit 113 · posts 29 · hub 6 · admin-mock 76 · forms 10) |
| Lighthouse 41경로(5회 가운데 값, 12.8.2) | 흔들림 최대 3점(admin-write 90~92, admin-notices 92~95) — 유효. not-found 0(속도 항목 제외). **231 = 97(LCP 2.11s, 흔들림 0) · 234 = 98(1.96s, 0) · /events/{id}/ = 99(1.81s, 0)** — 작업자 보고 97/98/99 재현. events-detail-query 97 · 2.39s. 최저 admin-write · admin-stories 92 |
| 설명회 · 보통 글 따로 잼(채점 탐침 lh-extra, 5회, 포트 8260) | 232 마감 97(앞 89) · 2.11s / 233 끝남 97(앞 89) · 2.11s / 201 보통 공지 99 · 1.81s(앞 99 · 1.81s, 같음) / 211 수업 개설 97 · 2.26s / 221 소식지 98 · 1.96s / 이야기 103 99 · 1.96s / 입시 302 99 · 1.81s — 5회 모두 같은 점수(reports/quality/stage5-rework/lh-extra/summary.json) |
| 판단 칸 J1~J10 | 41경로 360 · 1440 캡처 + 확대 캡처(배율 3, reports/quality/stage5-rework/zoom-*.png) 직접 봄 |
| 앞 탐침 다시 | docs/quality/2026-12-07-stage5-probe.mjs → reports/quality/stage5/probe.json. 앞 중간 실패(두 PATCH) 탐침은 채점 탐침 admin 쪽에서 다시 — 이제 RPC 한 번, 두 줄 모두 그대로 |
| 운영 DB 읽기(--read-only) | 아래 3절 |

### 1. 재작업 0~9 대조

| # | 앞 지적 | 이번 결과 | 근거 |
|---|---|---|---|
| 0 | 설명회 화면 속도 76 · 78 · 86 | **고쳐짐** — 97 · 98 · 99(5회 흔들림 0), 232 · 233 89 → 97 | 다시 읽기를 load · FCP · idle 뒤로(src/lib/lazy-data.ts afterFirstScreen, PostArticle.astro:177-179 · EventDetail.astro:143). supabase 조각이 첫 화면 전에 안 불림(탐침 글꼴 · 요청 기록) |
| 0-1 | 경로 지도에 설명회 화면 없음 | **고쳐짐** — 가짜 빌드 3경로(231 · 234 · /events/{id}/) 더함 | verify/routes.json "build":"fake", route-map 흐름, score.mjs 병합(아래 7절) |
| 1 | post-event-input.ts 종류 이름 · 검사 복사 | **고쳐짐** | post-event-input.ts:19-22 다시 내보내기만 |
| 2 | 운영실 · 통합 짝 문구 거짓 | **고쳐짐** | review.ts:46 eventCommonLocked, reports/event/manager-common-published-390.png |
| 3 | 예약 종류 이름 | **고쳐짐** — "설명회·간담회 참석" | labels.ts:20, docs/06:18 · :54 |
| 4 | 저장된 짝 고치기 PATCH 두 번 | **고쳐짐** — `event_notice_update` RPC 한 번 | write.ts:1650-1656, event-pair.ts updatePair. 아래 2절 |
| 5 | 다시 읽기 실패 · 빈 응답 때 빌드 상태 유지 | **고쳐짐** — 빈 응답 "공개 끝남", 실패는 빌드 일정으로 지금 시각 다시 판정 | 탐침 stage5/probe.json fail(abort · 500 · empty) |
| 6 | /events/?id= 실패 · 없음 구분 안 함 | **고쳐짐** | hub-data.ts fetchEvent {ok,reason}, DETAIL_MSG.error · notFound |
| 7 | event= 직접 주소 조용히 안 골라짐 | **고쳐짐** — 한 줄 안내 | booking-client.ts NOTICE.eventUnavailable, 탐침 6경우 모두 안내 · 신청 중 2경우 골라짐 |
| 8 | 가짜 규칙 정원 · 제목 · inquiries_event_guard | **일부** — 정원 · 제목 · inquiryInsertCheck 함수는 있음. 그러나 inquiryInsertCheck 는 db-rules.test.mjs 에서만 쓰이고 mock.mjs · forms e2e 에 연결 안 됨 | grep inquiryInsertCheck: db-rules.mjs:269 · db-rules.test.mjs:176 · :217 뿐 |
| 9 | 시험 더하기 | **대부분** — 두 쪽 충돌 · 함수 없음 · 네트워크 실패(posts-e2e) · 직접 주소 안내 · 시계 시험 더함. 고치기 42501 · 23514 · 응답 잃음, 234 다시 읽기 실패 시험 없음 | 아래 다음 재작업 F |

### 2. 화면 길 → DB 호출 표

채점 탐침 docs/quality/2026-12-07-stage5-rework-probe-admin.mjs(가짜 Supabase 요청 기록, reports/quality/stage5-rework/admin.json) + event.e2e 시험.

| 화면 길 | DB 호출 | 한쪽만 바뀌는 길 |
|---|---|---|
| 만들기(임시 · 확인 요청 · 원장님 공개) | rpc `event_notice_create`(p_status) | 없음(한 거래) |
| 저장된 짝 임시 저장 | rpc `event_notice_update` p_status=null | 없음 |
| 고쳐서 확인 요청 | rpc `event_notice_update` p_status='pending' | 없음 |
| 요청 취소 | rpc `event_notice_set_status` cancel | 없음 |
| 공개(확인함) | rpc `event_notice_set_status` publish(screens/review.ts:374) | 없음 |
| 돌려보내기 | rpc `event_notice_set_status` return(event.e2e "설명회 ④ 확인 대기 … 사유 있으면 함수") — 탐침은 사유 칸 찾기 실패로 시험에 기댐 | 없음 |
| 고쳐서 공개(확인 대기 짝) | rpc `event_notice_update` p_status='published' | 없음 |
| 원장님이 공개 짝 고치기 | rpc `event_notice_update` p_status=null | 없음 |
| 내리기(쓰기 화면 · 설명회 화면) | rpc `event_notice_set_status` unpublish | 없음 |
| 마감 · 마감 풀기 | PATCH events `{is_closed}`(updated_at 조건) — 일정 한 칸만, 글은 안 바뀜 | 해당 없음(한 줄) |
| 지우기 | rpc `event_notice_delete` | 없음 |

내용을 바꾸는 posts · events PATCH 는 남아 있지 않다 → **한쪽만 저장되는 길 0**.

실패(운영실 · 임시 짝, 탐침 failures): 권한 42501(한국어) · 제약 23514(→ "정원은 1~10000 …") · 형변환 22P02 · 짝 규칙(한국어) · 함수 없음 PGRST202("설명회 함수를 서버에서 찾지 못했습니다. 저장하지 않았습니다. 원장님께 알리세요.") · 네트워크 끊김("서버에 연결하지 못했습니다 …", 저장 여부를 단정하지 않음) — **모든 경우 두 줄 그대로, 기기 초안 키 남음, 다시 열면 이어 쓰기 제안.** 문구는 사실과 맞다. 예외 둘(낮음):
- 22P02 는 영어 원문이 그대로 나옴("저장하지 못했습니다: invalid input syntax for type integer …"). 화면 숫자 칸 검사로 보통은 도달 안 함.
- 서버는 저장했는데 응답만 끊긴 경우: 첫 문구는 "서버에 연결하지 못했습니다"(맞음), 다시 누르면 "일정과 안내 글 둘 다 저장하지 않았습니다. 다른 곳에서 먼저 바뀌었습니다 …" — 실제로는 이 기기의 첫 요청이 저장된 것이라 "다른 곳"은 틀림. "다시 열어 확인하세요" 안내는 맞음.

### 3. 가짜 규칙 ↔ 실제 SQL · 운영 DB

운영 DB(birijohbbhrysirxsjzy) 읽기 전용 대조:
- 함수 12개 본문이 저장소와 같음(줄 끝 CR 빼고 글자 그대로; posts_guard 만 공백 차이): event_notice_create · update · set_status · delete, inquiries_event_guard, events_guard, posts_guard, event_pair_check, events_touch, posts_touch, same_content, can_manage.
- `event_notice_update`: security invoker(prosecdef false), 실행 권한 postgres · authenticated · service_role(anon · PUBLIC 없음).
- 정책 events_read(is_visible OR can_manage) · events_write · posts_read(published OR can_manage) · posts_write · inq_insert · inq_manage. 트리거 event_pair_check(지연, 두 표) · events_guard · events_touch · inquiries_event_guard · posts_event_lock · posts_guard · posts_template_lock · posts_touch 있음.
- 줄 수: events 0 · posts 0(event_notice 0) · inquiries 0.

가짜(src/lib/admin/__tests__/db-rules.mjs · mock.mjs) 줄 대조 — event_notice_update(있는 칸만 바꿈 · 두 updated_at 충돌 P0001 · 없음/권한 42501 · 안 보임 P0002 · 잘못된 상태 22023 · 상태 전이), inquiries_event_guard(종류 · 공개 · 마감 · 끝남 · 센터), 제목 길이, 정원 범위는 일치. 어긋남(모두 낮음):

| 가짜 | 실제 | 영향 |
|---|---|---|
| db-rules.mjs:238 `Number.isInteger(Number(e.capacity))` — '12.0' · true 도 통과 | event-notice(-update).sql `nullif(...)::int` — '12.0' 은 22P02 | 화면이 정수만 보내 실제 도달 없음 |
| inquiryInsertCheck(db-rules.mjs:269)가 mock.mjs · forms e2e 에 안 붙음 — forms e2e 는 고정 문구 주입 | inquiries_event_guard 트리거 | 예약 양식 시험이 규칙 자체를 안 거침 |
| set_status: RLS 로 안 보이는 줄을 P0001 로 | 실제 42501/P0002 | 앞 기록과 같음 |
| (참고, 실제 쪽) event_notice_update 는 p_event 가 비어도 events UPDATE 를 실행해 updated_at 이 오름 | — | 다른 기기 충돌 판정이 불필요하게 날 수 있음 |

### 4. 방문자 화면 — 미룬 다시 읽기의 부작용

채점 탐침 docs/quality/2026-12-07-stage5-rework-probe.mjs(→ reports/quality/stage5-rework/probe.json) · 앞 탐침 다시.
- 다시 읽기 전에 참석 예약 누름(응답 4초 지연, 231 · 상세, 신청 마감 · 공개 끝남 · 행사 끝남): 예약 양식이 그 일정을 고르지 않고 eventUnavailable 한 줄을 보임 — 잘못 신청되는 길 없음(서버도 inquiries_event_guard 로 거절). 단추는 약 4.8~7.9초 뒤 사라짐.
- 실패 · 빈 응답 · 느린 응답: abort · 500 → 빌드 일정으로 지금 시각 다시 판정, 빈 응답 → "공개 끝남". /events/?id= abort · 500 → DETAIL_MSG.error, 빈 → notFound.
- CLS 최대 0.0317(기준 0.1 안).
- 시계 · 시간대: 시간대 4개 같은 글자, 시계를 옮기면 신청 중 → 마감 → 마감 → 끝남 순으로 바뀜.
- 정원 · 남은 자리: 빌드 HTML 61쪽 + 다시 그린 화면에서 0건.
- 새 문구("공개 끝남" · "공개가 끝난 일정입니다 …" · "주소에 담긴 설명회·간담회는 이 센터에서 지금 신청할 수 없습니다(신청 마감 · 끝남 · 공개 끝남).")는 사실과 맞고 읽힘.

### 5. #70 공용 글꼴 변경

- 보통 글(PostFonts): 설명회 글이 아니면 글자 묶음이 그대로(띄어쓰기만 더해졌다가 빠짐) — 201 · 이야기 103 · 입시 302 99점, 201 은 앞과 같은 99 · 1.81s.
- 설명회 글 231 은 첫 화면 전에 공용 글꼴 파일 5개 가운데 4개를 받음(Bold k0 · Regular s · Medium s · Medium c1) + 글 전용 data: 3개. 점수 97 이라 영향 작음.
- 빠진 글자 대체: CDP 로 실제 그려진 글꼴을 보니 시스템 글꼴 0. 설명회 요소에서 전용 조각에 없는 글자는 띄어쓰기 1자뿐(Medium). 확대 캡처에서 네모 없음.
- 굵기 어긋남(낮음): `dd.post-ev__when` 은 dd 규칙(PostArticle.astro:1304-1310, 500 · 16px)이 `.post-ev__when`(:1312-1317, 600 · 19px)보다 선택자가 강해 계산값 500 · 16px 인데, :1320-1322 가 'WEIZ Post Title'(Bold)로 그려 계산 굵기와 그려진 굵기가 다름. 주석 "크기 · 굵기는 위 규칙 그대로"와도 다름.
- 앞부터 있던 것(#70 탓 아님): class_open · newsletter 표 머리 600 · class_open 예약 단추 600 이 'WEIZ Post Text' 400 만 있어 가짜 굵게.
- /events/?id= 조회 모드는 'WEIZ Event *' 이름을 쓰나 face 가 없어 원래 글꼴로 그림(모양 같음, D2 감점 원인은 이름).

### 6. 새 문구

관리자: eventCommonLocked · PAIR_TEXT.noFunction · bothKept · "쓰던 내용은 이 기기에 남아 있습니다." — 위 2절 예외 둘 빼고 사실과 맞음. 방문자: 4절.

### 7. 가짜 빌드 경로가 채점을 느슨하게 했는가

- score.mjs mergeVerify · mergeRoutes · mergePages 가 verify-fake · static-fake · design-probe-fake · placeholders-fake 를 합침. 폭은 교집합, 한쪽에 없으면 미채점으로 남음 — 느슨해지지 않음.
- placeholders --fake 는 [가짜] · [시험] · [샘플] 만 뺌(기준 1-5 의 시험 자료 예외와 맞음).
- fonts.mjs 가 가짜 경로를 빼는 것은 시험 글자가 실제 배포 글꼴 조각을 키우지 않게 하려는 것 — 정당. 대신 가짜 경로 글자는 글 전용 조각(PostFonts · EventFonts)이 덮음.

### 다음 재작업

| # | 파일:행 | 근거 | 무게 |
|---|---|---|---|
| A | src/components/posts/PostArticle.astro:1259 · :1305, src/components/hub/EventDetail.astro:186 · :196 · :204, src/components/hub/EventFonts.astro:35-37, src/components/posts/PostFonts.astro(Medium face) ↔ scripts/quality/score.mjs:186 | 'WEIZ Post Medium' · 'WEIZ Event *' 가 D2 허용 목록 밖 → 설명회 4경로 D2 0/2(96.0). 허용 이름('WEIZ Post Title' · 'WEIZ Post Text')에 굵기별 face 를 더해 쓰거나, 목록 늘리기는 원장님 승인 | 중간(점수, 합격선 위) |
| B | src/components/posts/PostArticle.astro:1304-1322 | dd.post-ev__when 계산 500 · 16px 인데 Bold 로 그림 — 의도(19px · 600)와 다름 | 낮음 |
| C | src/lib/admin/event-pair.ts:143-145 · screens/write.ts:1652-1656 | 응답 잃은 뒤 다시 누르면 "다른 곳에서 먼저 바뀌었습니다" — 이 기기 저장일 수 있음. 네트워크 실패 뒤 충돌이면 "앞 요청이 저장됐을 수 있습니다. 다시 열어 확인하세요" | 낮음 |
| D | src/lib/admin/event-pair.ts:40-49(pairErrorText) | 22P02 영어 원문 노출 — 정원 형식 문구로 | 낮음 |
| E | src/lib/admin/__tests__/db-rules.mjs:238 · :269, mock.mjs, forms e2e | 정원 '12.0' 형변환 차이, inquiryInsertCheck 미연결 | 낮음 |
| F | 시험 | 고치기 42501 · 23514 · 응답 잃음, /notices/234/ 다시 읽기 실패 시험 없음 | 낮음 |
| G | supabase/event-notice-update.sql | p_event 가 비어도 events UPDATE → updated_at 오름 | 낮음 |
| H | PostArticle.astro 표 머리 · class_open 단추 600 | 앞부터 있던 가짜 굵게('WEIZ Post Text' 400 만) | 낮음(앞부터) |

## 경로별 점수

| 경로 | 휴대폰 사용성(20) | 기능 정확성(20) | 디자인 일치(20) | 속도(15) | 접근성(10) | 내용 정확성(10) | 코드 건전성(5) | 총점 | 판정 |
|---|---|---|---|---|---|---|---|---|---|
| hub `/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| center-songdo `/songdo/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| center-cheongna `/cheongna/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| center-baegot `/baegot/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| center-gimpo `/gimpo/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| center-sanbon `/sanbon/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| center-songdo-stories `/songdo/stories/` | 20 | 20 | 20 | 14.6 | 10 | 9 | 5 | 98.6 | 합격 |
| center-songdo-stories-category `/songdo/stories/?category=%EB%82%B4%EC%8B%A0%EB%B6%84%EC%84%9D` | 20 | 20 | 20 | 15 | 10 | 9 | 5 | 99 | 합격 |
| center-songdo-story-view `/songdo/stories/view/?no=1` | 20 | 20 | 20 | 13.6 | 10 | 9 | 5 | 97.6 | 합격 |
| center-songdo-notices `/songdo/notices/` | 20 | 20 | 20 | 15 | 10 | 9 | 5 | 99 | 합격 |
| center-songdo-notice-view `/songdo/notices/view/?no=1` | 20 | 20 | 20 | 13.6 | 10 | 9 | 5 | 97.6 | 합격 |
| center-sanbon-stories `/sanbon/stories/` | 20 | 20 | 20 | 15 | 10 | 9 | 5 | 99 | 합격 |
| admission `/admission/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| admission-view `/admission/view/?no=1` | 20 | 20 | 20 | 13.8 | 10 | 8 | 5 | 96.8 | 합격 |
| notices `/notices/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| notices-view `/notices/view/?no=1` | 20 | 20 | 20 | 13.9 | 10 | 8 | 5 | 96.9 | 합격 |
| results `/results/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| results-songdo `/results/?center=songdo` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| events `/events/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| events-detail-query `/events/?id=00000000-0000-0000-0000-000000000000` | 20 | 20 | 18 | 15 | 10 | 8 | 5 | 96 | 합격 |
| center-songdo-event-notice `/songdo/notices/231/` | 20 | 20 | 18 | 15 | 10 | 8 | 5 | 96 | 합격 |
| notices-event `/notices/234/` | 20 | 20 | 18 | 15 | 10 | 8 | 5 | 96 | 합격 |
| events-detail `/events/aaaaaaaa-0000-4000-8000-000000000231/` | 20 | 20 | 18 | 15 | 10 | 8 | 5 | 96 | 합격 |
| privacy `/privacy/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| reserve `/reserve/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| reserve-consult `/reserve/?center=songdo&type=consult` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| reserve-event `/reserve/?center=songdo&type=event` | 20 | 20 | 20 | 14.3 | 10 | 8 | 5 | 97.3 | 합격 |
| admin-login `/admin/login/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-dashboard `/admin/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-review `/admin/review/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-write `/admin/write/` | 20 | 20 | 20 | 13.7 | 10 | 10 | 5 | 98.7 | 합격 |
| admin-inquiries `/admin/inquiries/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-notices `/admin/notices/` | 20 | 20 | 20 | 14.6 | 10 | 10 | 5 | 99.6 | 합격 |
| admin-stories `/admin/stories/` | 20 | 20 | 20 | 13.7 | 10 | 10 | 5 | 98.7 | 합격 |
| admin-admission `/admin/admission/` | 20 | 20 | 20 | 14.7 | 10 | 10 | 5 | 99.7 | 합격 |
| admin-events `/admin/events/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-results `/admin/results/` | 20 | 20 | 20 | 14.7 | 10 | 10 | 5 | 99.7 | 합격 |
| admin-center `/admin/center/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-accounts `/admin/accounts/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-reset `/admin/reset/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| not-found `/this-page-does-not-exist/` | 20 | 20 | 20 | 제외 | 10 | 8 | 5 | 97.6(속도 항목 제외: 83/85 환산) | 합격 |

굵은 점수 = 배점 70% 미달. 제외 = 측정 도구가 구조적으로 잴 수 없어 그 항목을 빼고 남은 항목 만점에 대한 비율로 100점 환산(docs/18 2-4·5절).

## 경로별 감점 사유

### hub `/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 35개: [통합 메인 설명 문구 — 확정 필요], [연도], [일요일 운영 여부 안내 — 센터별 확정 필요] …

### center-songdo `/songdo/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 12개: [송도센터 설명 문구 확정 필요 — 지역 · 영재학교·과학고·내신 대비 수학·과학 · 주소 요약 · 진단 테스트 예약], [센터 소개 한두 줄 — 지역 학교, 개설 학년, 특징], [연도] …

### center-cheongna `/cheongna/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 12개: [청라센터 설명 문구 확정 필요 — 지역 · 영재학교·과학고·내신 대비 수학·과학 · 주소 요약 · 진단 테스트 예약], [센터 소개 한두 줄 — 지역 학교, 개설 학년, 특징], [연도] …

### center-baegot `/baegot/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 12개: [시흥배곧센터 설명 문구 확정 필요 — 지역 · 영재학교·과학고·내신 대비 수학·과학 · 주소 요약 · 진단 테스트 예약], [센터 소개 한두 줄 — 지역 학교, 개설 학년, 특징], [연도] …

### center-gimpo `/gimpo/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 12개: [김포한강센터 설명 문구 확정 필요 — 지역 · 영재학교·과학고·내신 대비 수학·과학 · 주소 요약 · 진단 테스트 예약], [센터 소개 한두 줄 — 지역 학교, 개설 학년, 특징], [연도] …

### center-sanbon `/sanbon/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 12개: [산본센터 설명 문구 확정 필요 — 지역 · 영재학교·과학고·내신 대비 수학·과학 · 주소 요약 · 진단 테스트 예약], [센터 소개 한두 줄 — 지역 학교, 개설 학년, 특징], [연도] …

### center-songdo-stories `/songdo/stories/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.6/5 — 2.63s
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 1/2 — 5개: [송도센터 법인명], [송도센터 대표자], [송도센터 사업자등록번호] …

### center-songdo-stories-category `/songdo/stories/?category=%EB%82%B4%EC%8B%A0%EB%B6%84%EC%84%9D` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 1/2 — 5개: [송도센터 법인명], [송도센터 대표자], [송도센터 사업자등록번호] …

### center-songdo-story-view `/songdo/stories/view/?no=1` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 3.6/5 — 2.91s
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 1/2 — 5개: [송도센터 법인명], [송도센터 대표자], [송도센터 사업자등록번호] …

### center-songdo-notices `/songdo/notices/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 1/2 — 5개: [송도센터 법인명], [송도센터 대표자], [송도센터 사업자등록번호] …

### center-songdo-notice-view `/songdo/notices/view/?no=1` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 3.6/5 — 2.91s
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 1/2 — 5개: [송도센터 법인명], [송도센터 대표자], [송도센터 사업자등록번호] …

### center-sanbon-stories `/sanbon/stories/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 1/2 — 5개: [산본센터 법인명], [산본센터 대표자], [산본센터 사업자등록번호] …

### admission `/admission/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### admission-view `/admission/view/?no=1` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 3.8/5 — 2.85s
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### notices `/notices/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### notices-view `/notices/view/?no=1` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 3.9/5 — 2.85s
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### results `/results/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 31개: [합격 실적 페이지 설명 문구 — 확정 필요], [연도], [운영 주체 법인명] …

### results-songdo `/results/?center=songdo` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 31개: [합격 실적 페이지 설명 문구 — 확정 필요], [연도], [운영 주체 법인명] …

### events `/events/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 30개: [설명회 페이지 설명 문구 — 확정 필요], [운영 주체 법인명], [대표자] …

### events-detail-query `/events/?id=00000000-0000-0000-0000-000000000000` — 합격

  - 디자인 일치 D2 글꼴은 제목 WEIZ Display·본문 Pretendard 두 가지만: 0/2 — 360px WEIZ Event Text(a.detail__back "← 설명회 목록") / 1440px WEIZ Event Text(a.detail__back "← 설명회 목록")
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 30개: [설명회 페이지 설명 문구 — 확정 필요], [운영 주체 법인명], [대표자] …

### center-songdo-event-notice `/songdo/notices/231/` — 합격

  - 디자인 일치 D2 글꼴은 제목 WEIZ Display·본문 Pretendard 두 가지만: 0/2 — 360px WEIZ Post Medium(span.post-ev__kind "간담회") / 1440px WEIZ Post Medium(span.post-ev__kind "간담회")
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 8개: [송도센터 법인명], [송도센터 대표자], [송도센터 사업자등록번호] …

### notices-event `/notices/234/` — 합격

  - 디자인 일치 D2 글꼴은 제목 WEIZ Display·본문 Pretendard 두 가지만: 0/2 — 360px WEIZ Post Medium(span.post-ev__kind "설명회") / 1440px WEIZ Post Medium(span.post-ev__kind "설명회")
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 44개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### events-detail `/events/aaaaaaaa-0000-4000-8000-000000000231/` — 합격

  - 디자인 일치 D2 글꼴은 제목 WEIZ Display·본문 Pretendard 두 가지만: 0/2 — 360px WEIZ Event Text(p.detail__owner "송도센터 · 간담회"), WEIZ Event Title(h1#event-title.detail__title "[가짜] 중등 학부모 간담회"), WEIZ Event Medium(p.detail__state "신청 받는 중 · 5월 13일(수) 마감") / 1440px WEIZ Event Text(p.detail__owner "송도센터 · 간담회"), WEIZ Event Title(h1#event-title.detail__title "[가짜] 중등 학부모 간담회"), WEIZ Event Medium(p.detail__state "신청 받는 중 · 5월 13일(수) 마감")
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 44개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### privacy `/privacy/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 59개: [개인정보처리방침 설명 문구 — 확정 필요], [개인정보처리방침 공통 문안 — 원장님 확정본], [열람 권한 범위(센터 관리자·통합 관리자) 안내 문안 — 확정 필요] …

### reserve `/reserve/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 34개: [예약 페이지 설명 문구 — 확정 필요], [일요일 운영 여부 안내 — 센터별 확정 필요], [보유·이용 기간 — 원장님·법무 확인 필요] …

### reserve-consult `/reserve/?center=songdo&type=consult` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 34개: [예약 페이지 설명 문구 — 확정 필요], [일요일 운영 여부 안내 — 센터별 확정 필요], [보유·이용 기간 — 원장님·법무 확인 필요] …

### reserve-event `/reserve/?center=songdo&type=event` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.3/5 — 2.71s
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 34개: [예약 페이지 설명 문구 — 확정 필요], [일요일 운영 여부 안내 — 센터별 확정 필요], [보유·이용 기간 — 원장님·법무 확인 필요] …

### admin-login `/admin/login/` — 합격


### admin-dashboard `/admin/` — 합격


### admin-review `/admin/review/` — 합격


### admin-write `/admin/write/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 3.7/5 — 2.90s

### admin-inquiries `/admin/inquiries/` — 합격


### admin-notices `/admin/notices/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.6/5 — 2.61s

### admin-stories `/admin/stories/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 3.7/5 — 2.88s

### admin-admission `/admin/admission/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.7/5 — 2.60s

### admin-events `/admin/events/` — 합격


### admin-results `/admin/results/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.7/5 — 2.58s

### admin-center `/admin/center/` — 합격


### admin-accounts `/admin/accounts/` — 합격


### admin-reset `/admin/reset/` — 합격


### not-found `/this-page-does-not-exist/` — 합격

- 속도 항목 제외: 남은 85점 만점 83점 → 100점 환산 97.6
  - 속도 항목 제외(배점 15) — 제외: Lighthouse 가 404 응답 문서를 재지 못함(성능 0·LCP 없음) — 속도 항목을 빼고 남은 항목으로 판정(2026-12-06 원장님 결정, docs/18 2-4)
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …
