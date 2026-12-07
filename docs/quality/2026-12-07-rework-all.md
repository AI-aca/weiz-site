# 품질 채점 결과 — 점수표 가(화면·기능)

- 일시: 2026-12-07T05:58:02.911Z · 커밋: ef367d4 · 기준: docs/18-quality-rubric.md · 합격선: 총점 95 이상 + 모든 항목 배점 70% 이상 + 즉시 불합격 0건
- 검수 결과 파일: docs/quality/review/2026-12-07-ef367d4.json · Lighthouse: reports/quality/lh-all/summary.json
- 결과: 경로 38개 중 합격 38, 불합격 0, 판정 보류 0
- 항목 제외 경로(docs/18 2-4·5절): not-found(속도 항목 제외)

## 글 자동화 재작업 4건 묶음(PR #56 · #59 · #60 · #61) 독립 채점 요약(2026-12-07, main ef367d4)

- 채점 담당: Orca worker task_1489fbc32069(네 PR 을 만들지 않음). 코드는 고치지 않았다. 더한 파일은 이 기록(.md · .json), 검수 파일 docs/quality/review/2026-12-07-ef367d4.json, 탐침 2개(docs/quality/2026-12-07-rework-all-probe.mjs · -probe-4c.mjs)뿐이다.
- 운영 DB: 접속하지 않음(쓰기 0건, 읽기 0건). 모든 화면 시험은 가짜 Supabase(57929)와 관리자 흉내(admin-mock)로 했다. 03fa16d → ef367d4 사이 supabase/** 변경 0줄.
- 앞선 기록의 점수는 인용하지 않았다. 38경로 모두 이번에 다시 쟀다(아래 "다시 잰 것").
- 결과: **합격 38 · 불합격 0 · 판정 보류 0**, 즉시 불합격(F1~F6) 0건. 가장 낮은 경로: admin-write 96.7(속도 13.7/15 · 내용 8/10).
- admin-write: 이번에 처음 채점됨(route-map 짝 생김, 흐름 시험 20/20). 내용 정확성 J7 은 "아니오"(아래 3절 N1 · N2 — 화면 문구 둘이 실제 동작과 다름) → 내용 8/10(앞 기록 6/10), 총점 96.7(합격).
- 경로 점수 밖에서 고칠 것 11건(아래 "다음 재작업"). 가장 무거운 것: 원장님이 공개 소식지를 고치다 새로고침 · 머리 줄 센터 바꾸기 · 충돌 뒤 "다시 열기"를 하면 고친 내용이 알림 없이 사라짐(N1 · N3), 다른 탭에서 로그아웃한 뒤 이 탭을 닫으면 쓰던 글이 평문으로 다시 남음(N4).

### 다시 잰 것

| 무엇 | 범위 | 방법 |
|---|---|---|
| build · check · 정적 점검 · verify(6개 폭) · 자리표시 · 디자인 점검 · 가짜 글 빌드 · 시험 전부 | 38경로 | `npm run score:collect`(고유 포트 VERIFY 7929 · QUALITY 7931 · FONTS 7932 · POSTS 7992 · FAKE 7991 · HUB 7993 · ADMIN_MOCK 7905 · EDITOR_MOCK 7906 · FORMS 7974 · 가짜 Supabase 57929). 19단계 모두 통과: 규칙 자가 시험 132/132 · 단위 102/102 · 글 화면 22/22 · 센터 11/11 · 통합 메인 5/5 · 관리자 60/60 · 글쓰기 75/75 · 예약 폼 통과 · 깨진 링크 0 · 비밀 값 0 |
| `npm run check` | 사이트 | 통과. 경고 1건: `src/lib/post-newsletter.ts:184` 쓰이지 않는 `eslint-disable`(N7) |
| 속도(Lighthouse) | 38경로 전부(not-found 는 재기만, 채점 제외) | ef367d4 가짜 글 빌드, Lighthouse 12.8.2, 5회 가운데 값, 포트 7960, CPU 한가할 때까지 기다림. 4묶음(reports/quality/lh-a ~ lh-d)으로 나눠 재고 reports/quality/lh-all/summary.json 으로 합침 |
| 판단 칸 J1~J10 · F1 | 38경로 | 360 · 1440 전체 캡처(reports/quality/screens)와 탐침으로 다시 판정(검수 파일 `basis`) |
| site.F3 | 사이트 | 권한 시험 admin-mock 60/60. DB 규칙 변경 0줄(posts.sql:75-82 정책 그대로) |
| 앞선 탐침 | stage4c-probe · -probe-r6 | 다시 돌림(아래 2절). stage4c-probe.mjs 는 2027-10 공휴일이 2일 → 4일로 늘어 "공휴일 2개 고르기"에서 시간 초과 → 고르기만 더한 복사본(-probe-4c.mjs)으로 돌림 |

### 1. 재작업 항목 표

판정: 고쳐짐 / 안 고쳐짐 / 해당 없음 / 다른 문제가 생김.

#### 3단계-나·다 R1~R11(PR #56)

| 항목 | 판정 | 근거 |
|---|---|---|
| R1 다시 묶은 조각 미리받기 | 고쳐짐 | 방문자 26경로 Lighthouse 네트워크 기록에서 같은 내용 조각 두 번 0건(4절). center-songdo-story-view 93 · LCP 2.91s |
| R2 "초5~초6처럼" | 고쳐짐 | post-template.ts:227 |
| R3 보이지 않는 글자 · 방향 제어 | 고쳐짐(일부 다른 문제) | 공용 검사 text-guard.ts:18-45. 단, 일반 글 자동 검사(publish-check)는 폭 없는 글자를 넘김(N6) |
| R4 빈 글 대체 설명 | 고쳐짐 | PostArticle.astro:206 (빌드 때 대체 설명 유지) |
| R5 days 글자 아닌 값 | 고쳐짐 | post-template.ts:232-233 문제로 알림 |
| R6 setDisabled 죽은 코드 | 고쳐짐 | `grep setDisabled src` 0건 |
| R7 틀 바꾸기에서 반 사라짐 | 고쳐짐 | posts.ts:493-507 (keptData · onChange → changed) |
| R8 주석의 없는 시험 파일 | 고쳐짐 | post-template.ts:9 |
| R9 특수 문자 시험 자료 | 고쳐짐 | posts.e2e.mjs:557-558 |
| R10 개강일 연도 | 고쳐짐 | post-template.ts:181 |
| R11 db-rules 200,000바이트 | 고쳐짐 | db-rules.mjs:166 |

#### 4단계-가·나 Q1~Q9(PR #59)

| 항목 | 판정 | 근거 |
|---|---|---|
| Q1 공휴일 | 고쳐짐 | 12일 모두 공식 자료와 같음, 2027 빠진 날 0(5절) |
| Q2 납부 일정 달력 · 한눈에 | 고쳐짐 | post-newsletter.ts:512 · :559 |
| Q3 요약 건수 · 연도 | 고쳐짐 | 탐침 저장 요약 "송도센터 2027년 5월 소식지 — 주요 일정 1건", post-newsletter.ts:162 |
| Q4 소식지 글꼴 | 고쳐짐 | 가짜 221 · 223 소식지 글의 Medium 조각이 4개 141KB → c1 1개 33.4KB, 성능 98 · LCP 1.96s | |
| Q5 두 벌 받기 | 고쳐짐 | 4절 |
| Q6 제어 · 폭 없는 글자, 금액 | 고쳐짐(소식지) · 다른 문제 | post-newsletter.ts:185 · :286. 같은 정규식이 text-guard 밖에 따로 있음 · 일반 글은 막지 않음(N6) |
| Q7 RSS 분류 | 고쳐짐 | rss.xml.ts:25 · [center]/rss.xml.ts categoryLabel |
| Q8 인쇄 CSS | 고쳐짐 | BottomBar.astro:248 `@media print` |
| Q9 admin-write 짝 | 고쳐짐 | 채점 결과 admin-write 흐름 시험 칸 채점됨 |

#### 4단계-다 R1~R11(PR #60)

| 항목 | 판정 | 근거 |
|---|---|---|
| R1 admin-write 판정 보류 | 고쳐짐 | 위 Q9 |
| R2 원장님 공개 소식지 고칠 길 | 고쳐짐 · 다른 문제 생김 | 탐침 ownerFix: [그 소식지 열기] → 소식지 칸이 열리고 [저장] 됨. 새로고침 · 머리 줄 센터 바꾸기 · 충돌 뒤 다시 열기에서 고친 내용 사라짐(N1 · N3), 완료 문구 틀림(N2), 머리 줄 "통합"(N9) |
| R3 "그 글을 엽니다" 문구 | 고쳐짐 | 탐침 4c texts |
| R4 일정 문제 번호 | 고쳐짐 | 탐침 4c: "4월 1일(목) 일정 · 내용: 비어 있습니다." |
| R5 보관본 center_id | 고쳐짐 | 탐침 4c tamperedDraft: 화면 "송도센터" |
| R6 글쓰기 화면 소식지 검사 | 고쳐짐 | 탐침 -r6 다시 돌림: PATCH 0건, /admin/write/?id=61 로 넘김 |
| R7 미선택 공휴일 미리보기 | 고쳐짐 | 탐침 4c: 미리보기 = 방문자 화면 글자(3개 시간대 같음) |
| R8 일정 30건 목록 길이 | 고쳐짐 | 탐침 4c perf30 높이 5,054px(앞 7,464px) |
| R9 로그아웃 때 보관본 | 고쳐짐 · 다른 문제 생김 | 탐침 logout: 건수 묻고 지움, 평문 0. 다른 탭 로그아웃 뒤 이 탭을 닫으면 다시 저장(N4) |
| R10 "처럼" | 고쳐짐 | 위 R2 |
| R11 소식지 시험 | 고쳐짐(일부) | 방문자 화면 대조 · 시간대 시험 있음. 원장님 고치기 중 새로고침 · 화면 다시 그리기 시험 없음(6절) |

#### 6단계 W1~W11(PR #61)

| 항목 | 판정 | 근거 |
|---|---|---|
| W1 준비 중 틀 막기 | 고쳐짐 | template-gate.ts 한 함수, 공개 · 저장 길 5개 모두 지남(3절) |
| W2 로그아웃 때 보관본 | 고쳐짐 · 다른 문제 생김 | 위 4c R9 와 같음(N4) |
| W3 요청된 글의 보관본 지움 | 고쳐짐 · 다른 문제 생김 | write.ts:209-211 이 확인 대기만이 아니라 공개 글에도 걸려, #60 원장님 고치기 보관본을 새로고침 때 알림 없이 지움(N1) |
| W4 서버본이 새것이면 묻기 | 고쳐짐 | write.ts:219 · :541 |
| W5 걸음 초점 | 고쳐짐 | write.ts:464 |
| W6 0줄 까닭 구별 | 고쳐짐 | save.ts:26-30 NO_ROW_TEXT |
| W7 admin-write 짝 | 고쳐짐 | 위 Q9 |
| W8 글쓰기 두 화면 한 조각 | 고쳐짐 · 다른 문제 | write.ts:43 · posts.ts:38 같은 post-form. write.ts:287 은 autoStore 해제 함수를 버림(posts.ts 는 stopStore 로 보관, N3) |
| W9 글 상세 두 벌 받기 | 고쳐짐 | 4절 |
| W10 글꼴 다시 모으기 | 안 고쳐짐 | fonts/usage.json 마지막 변경 #31. admin-write 가 Bold.c2 30.6KB · Medium.c2 30.1KB 받음(N8) |
| W11 [사진] 뒤 3걸음 복귀 | 고쳐짐 | write.ts:448 |

### 2. 앞선 탐침 다시 돌림

| 탐침 | 결과 |
|---|---|
| 2026-12-07-stage4c-probe-r6.mjs | patch [] — 글쓰기 화면 [공개]가 소식지를 저장하지 않고 /admin/write/?id=61 로 넘김 |
| 2026-12-07-rework-all-probe-4c.mjs(stage4c-probe 복사본) | R3 문구 바뀜, R4 날짜로 부름, R5 송도센터, R8 5,054px, R2 원장님 열기 → 소식지 칸, holidayDiff [](방문자 · 관리자 공휴일 같음), 미리보기 = 방문자 글자(시간대 3개), 23505 충돌 때 보관본 남음. 결과 reports/quality/rework-all/stage4c |

### 3. 원장님 공개 소식지 고쳐 [저장](탐침 docs/quality/2026-12-07-rework-all-probe.mjs, 360 · 1440)

| 확인 | 결과 |
|---|---|
| 자동 검사 | 일정 제목에 010-9999-0000 → "자동 검사에 걸려 공개하지 않았습니다…", PATCH 0건 |
| 자료 검사 | 저장 전 problems(true) + templateGate(write.ts:1079-1089) |
| 동시 고치기 | PATCH 조건 `updated_at=eq.2026-12-05T00:00:00Z`. 흉내 DB 의 updated_at 을 바꾸면 "다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요. 쓰던 내용은 이 기기에 남아 있습니다." 서버 자료 그대로. 하지만 안내대로 다시 열면 보관본이 지워져(write.ts:209-211) 고친 내용을 잃는다 — 문구가 틀림(N1) |
| 방문자에게 보이는 때 | 완료 "저장했습니다 / 사이트에 바로 보입니다."(write.ts:1095 · :1120). 공개 글은 빌드 때 정적 페이지로 만들어지고 자동 다시 빌드는 아직 연결 전(deploy.yml AUTO_DEPLOY, docs/12) — 문구가 틀림(N2). 확인 걸음에도 때 안내 없음 |
| 머리 줄 "센터 선택: 통합(5개 센터 전체)" | 360 · 1440 모두 보임. 글의 센터 칸은 송도, 제목은 "글 만들기". 어느 센터 글을 고치는지 헷갈림 — 판단: 헷갈림(N9). 캡처 reports/quality/rework-all/owner-fix-info-360.png, 지정 캡처 steelhead/reports/write/nl-owner-fix-save-360.png 도 같음("고칠 글" 카드는 송도센터, 그 위 센터 선택은 통합). 글의 센터 칸이 공개 글에서도 바꿀 수 있게 열려 있음 — 바꿔 저장할 때 동작은 미확인 |
| 편집 중 머리 줄 센터 바꾸기 | 화면이 다시 그려지고(boot.ts:216-221) 고친 내용 없음, 이어 쓰기 묻기 없음, 확인 창 없음(N3) |
| 편집 중 새로고침 | 바뀌기 전 "이 기기에 자동 보관 09:00 · 서버에는 저장 전", 다시 열면 보관 키 지워짐 · 이어 쓰기 없음(N1) |
| 저장 값 | status published, 요약 "송도센터 2027년 5월 소식지 — 주요 일정 1건" |

**공개 · 저장 길 수(코드 대조)**: 5개.

| 길 | 틀 관문(templateGate) | 자동 검사 |
|---|---|---|
| write.ts submit(요청 · 공개 · 고쳐 저장) | 예(problems(true) · :1085 gate.pass) | 예(runCheck) |
| write.ts saveDraftToServer(임시저장) | 해당 없음(임시저장, 원장님 고치기 때 버튼 숨김) | 해당 없음 |
| posts.ts act(요청 · 공개 · 고쳐서 공개) | 예(:868) | 공개 때 예, 요청 때는 원장님 공개 단계에서 |
| posts.ts changeStatus(목록의 공개) | 예(:921) | 예(blocked) |
| review.ts act(확인 대기 공개) | 예(:235 tbad) | 예(:319 뒤) |

### 4. 속도 · 두 벌 받기

| 경로 | 성능 | LCP | 받은 양 | 같은 조각 두 번 |
|---|---|---|---|---|
| center-songdo-story-view(글 상세 정적) | 93 | 2.91s | 269.0KB | 0 |
| center-songdo-notice-view | 93 | 2.91s | 262.1KB | 0 |
| admission-view · notices-view | 94 · 94 | 2.80 · 2.76s | 228.1KB | 0 |
| events-detail-query(대체 주소) | 97 | 2.40s | 190.2KB | 0 |
| newsletter(소식지 글 가짜 221) · newsletter-40(일정 40건 223) | 98 · 98 | 1.96s | 183.4 · 176.9KB | 0 |
| notice(센터 공지 정적 201) | 99 | 1.81s | 153.7KB | 0 |
| hub | 98 | 2.11s | 246.8KB | 0 |
| center-songdo(센터 메인) | 98 | 1.96s | 213.2KB | 0 |
| 글 목록(stories · category · notices · sanbon-stories · admission · notices) | 94~100 | 1.51~2.63s | 162~352KB | 0 |

- 워커가 적은 값 재현: 대체 주소 글 상세 93 → **재현**(center-songdo-story-view 93 · 2.91s). 소식지 글 98 → **재현**(가짜 221 · 223 모두 98 · LCP 1.96s).
- admin-notices 에 `posts.*.js` 둘(posts.CfMnjfb3.js 21.9KB · posts.ByFpqOAr.js 4.5KB)이 보이나 내용이 다른 두 모듈(관리자 화면 · 공용 글 규칙)이라 두 벌 받기가 아님.
- events 90(CLS 0.165, 아래 줄 밀림)은 T1 이후 바뀌지 않은 화면, 이번 PR 과 무관(이전부터).

### 5. 공휴일 46일 대조

- 근거: 「관공서의 공휴일에 관한 규정」(국가법령정보센터 lsiSeq=285779, 시행 2026-05-11) 제2조(6호 노동절 · 10의2 선거일) · 제3조(대체공휴일) 본문, 「2027년 월력요항」(우주항공청 2026-06-29, 정책브리핑 첨부 hwpx) 표, 「2026년 월력요항」(2025-06-30) 표. 직접 내려받아 표를 꺼내 대조(2026-12-07).
- 2027년: 월력요항 표 24일(1/1 · 2/6~8 · 2/9 · 3/1 · 5/1 · 5/3 · 5/5 · 5/13 · 6/6 · 7/17 · 7/19 · 8/15 · 8/16 · 9/14~16 · 10/3 · 10/4 · 10/9 · 10/11 · 12/25 · 12/27) = 자료 24일. **빠진 날 0, 더 들어간 날 0.**
- 2026년: 월력요항 표 20일 + 규정 개정으로 더해진 노동절 5/1(2026-05-01부터) · 제헌절 7/17(2026-05-11부터) = 자료 22일.
- 새로 더한 12일: 2026-03-02 · 05-25 · 06-03(지방선거) · 08-17 · 10-05, 2027-02-09 · 05-03 · 07-19 · 08-16 · 10-04 · 10-11 · 12-27 — **12일 모두 공식 자료와 같음.**
- 임시공휴일: 2026-12-07 현재 2027년 지정 공고 미확인(찾지 못함). 자료 not_included 와 같음.
- 남은 흠: 자료를 고쳐도 이미 만든 소식지는 복사해 둔 공휴일을 그대로 쓴다(holidays.json about). #59 전에 만든 2027년 소식지가 있으면 대체공휴일이 빠진 채 남고 알림이 없다(N10). 운영 DB 를 보지 않아 그런 소식지가 있는지 미확인.

### 6. 기기 보관본

| 확인 | 결과 |
|---|---|
| 로그아웃 때 지움 | 예. "서버에 저장하지 않은 글 1건이 … 지워집니다. 로그아웃할까요?" 묻고 지움, 평문 0 |
| 다른 계정에게 보임 | 아니오(원장님 계정으로 /admin/ · 글쓰기 · 목록에서 운영실 보관본 안 보임) |
| 7일 기한(시계 바꿈) | 6일 23시간: 남음 · 이어 쓰기 묻기. 7일 1시간: 지워짐 |
| 지울 때 알림 | **없음**. 기한 지남 삭제(boot.ts:121 purgeExpired)는 어느 화면에도 알리지 않고, 7일 규칙도 화면에 안 보임(N5). 보관본을 열기만 해도 savedAt 이 새로 써져 기한이 늘어남 |
| 알림 없이 잃는 길 | ① 7일 기한 ② 원장님 고치기 중 새로고침(N1) ③ 충돌 뒤 안내대로 다시 열기(N1) ④ 머리 줄 센터 바꾸기(N3) |
| 다른 탭 로그아웃 | 이 탭은 "로그인이 만료되었습니다", 입력해도 저장 안 됨. 하지만 탭을 닫으면 pagehide 가 다시 보관 → 평문 남음(N4) |

### 7. 병합 어긋남 · 약한 시험

- #61 W3(공개 · 요청된 글이면 보관본 지움, write.ts:209-211) ↔ #60 원장님 고치기(공개 글을 보관하며 고침, write.ts:266-280 fixing()) — 같은 보관 키를 한쪽은 쓰고 한쪽은 지움(N1).
- write.ts:287 autoStore 해제 함수 버림 ↔ posts.ts:784-790 stopStore — 같은 조각을 다르게 씀(N3).
- post-template.ts 는 틀 관문 · 문구가 한곳(templateReady · templateBlockText)으로 모였고 어긋남 찾지 못함.
- 약한 시험: 원장님 고치기 중 새로고침 · 머리 줄 바꾸기 · 충돌 뒤 다시 열기 시험 없음 / 다른 탭 로그아웃 시험 없음 / 기한 삭제 알림 시험 없음 / 일반 글 폭 없는 글자 시험 없음 / 완료 문구가 방문자에게 보이는 때와 맞는지 보는 시험 없음.

### 다음 재작업

| 번호 | 무게 | 파일:줄 | 고칠 것 | 근거 |
|---|---|---|---|---|
| N1 | 높음 | src/lib/admin/screens/write.ts:209-211 · :1237 | 공개 글을 원장님이 고치는 중(fixing)인 보관본은 지우지 말고 이어 쓰기를 묻는다. 충돌 문구 "이 기기에 남아 있습니다 … 다시 열어 확인하세요"가 사실이 되게 | 탐침 reloadOwnerFix keysAfter [] · conflict 문구 |
| N2 | 중간(J7) | src/lib/admin/screens/write.ts:1095 · :1120 | "사이트에 바로 보입니다" → 정적 페이지 다시 빌드 뒤 보인다는 사실대로(docs/12) | 탐침 ownerFixDone |
| N3 | 중간 | src/lib/admin/screens/write.ts:287 · src/lib/admin/boot.ts:216-221 | autoStore 해제 함수를 보관해 다시 그릴 때 끄고, 고치는 중 머리 줄 센터 바꾸기는 묻거나 숨김(review.ts:48-50 처럼) | 탐침 scopeChange keptEdit false |
| N4 | 중간(개인정보) | src/lib/admin/editor/draft.ts:55 · src/lib/admin/editor/post-form.ts:116-118 | 다른 탭 로그아웃(storage · SIGNED_OUT)을 받아 이 탭 보관도 멈춤 | 탐침 otherTab plaintextAfterClose true |
| N5 | 낮음 | src/lib/admin/boot.ts:121 · src/lib/admin/editor/draft.ts(KEEP_DAYS) | 기한 지나 지운 건수를 알리고 7일 규칙을 자동 보관 줄에 적기. 열기만 해도 기한이 늘지 않게 | 탐침 expiry |
| N6 | 낮음 | src/lib/admin/publish-check.ts · src/lib/text-guard.ts · src/lib/post-newsletter.ts:185 | 자동 검사 전에 폭 없는 글자를 지우고 검사(010​-1234-5678 · a​@b.com 통과), 정규식은 text-guard 한곳 | 단위 실험 |
| N7 | 낮음 | src/lib/post-newsletter.ts:184 | 쓰이지 않는 eslint-disable 지우기 | npm run check 경고 |
| N8 | 낮음 | fonts/usage.json · scripts/fonts.mjs | W10 그대로 — `npm run fonts` 다시 | admin-write Bold.c2 · Medium.c2 |
| N9 | 낮음 | src/lib/admin/screens/write.ts(제목) · src/lib/admin/boot.ts:216-221(머리 줄) | 원장님 고치기 화면 제목 "글 만들기" → 고치기에 맞는 제목, 글 하나를 고치는 동안 "센터 선택: 통합" 숨기거나 글의 센터로(N3 와 함께) | 탐침 ownerFix head · reports/quality/rework-all/owner-fix-info-360.png · steelhead/reports/write/nl-owner-fix-save-360.png |
| N10 | 참고 | src/data/holidays.json(about) · src/lib/admin/editor/newsletter.ts | 이미 만든 소식지의 공휴일이 지금 자료와 다르면 알리기 | 5절 |
| N11 | 이전부터 | src/pages/events/(아래 줄) | /events/ CLS 0.165 | lh-b events |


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
| admission-view `/admission/view/?no=1` | 20 | 20 | 20 | 14 | 10 | 8 | 5 | 97 | 합격 |
| notices `/notices/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| notices-view `/notices/view/?no=1` | 20 | 20 | 20 | 14.1 | 10 | 8 | 5 | 97.1 | 합격 |
| results `/results/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| results-songdo `/results/?center=songdo` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| events `/events/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| events-detail-query `/events/?id=00000000-0000-0000-0000-000000000000` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| privacy `/privacy/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| reserve `/reserve/` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| reserve-consult `/reserve/?center=songdo&type=consult` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| reserve-event `/reserve/?center=songdo&type=event` | 20 | 20 | 20 | 15 | 10 | 8 | 5 | 98 | 합격 |
| admin-login `/admin/login/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-dashboard `/admin/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-review `/admin/review/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-write `/admin/write/` | 20 | 20 | 20 | 13.7 | 10 | 8 | 5 | 96.7 | 합격 |
| admin-inquiries `/admin/inquiries/` | 20 | 20 | 20 | 15 | 10 | 10 | 5 | 100 | 합격 |
| admin-notices `/admin/notices/` | 20 | 20 | 20 | 14.2 | 10 | 10 | 5 | 99.2 | 합격 |
| admin-stories `/admin/stories/` | 20 | 20 | 20 | 14.2 | 10 | 10 | 5 | 99.2 | 합격 |
| admin-admission `/admin/admission/` | 20 | 20 | 20 | 14.2 | 10 | 10 | 5 | 99.2 | 합격 |
| admin-events `/admin/events/` | 20 | 20 | 20 | 14.3 | 10 | 10 | 5 | 99.3 | 합격 |
| admin-results `/admin/results/` | 20 | 20 | 20 | 14.8 | 10 | 10 | 5 | 99.8 | 합격 |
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

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4/5 — 2.80s
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### notices `/notices/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### notices-view `/notices/view/?no=1` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.1/5 — 2.76s
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …

### results `/results/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 31개: [합격 실적 페이지 설명 문구 — 확정 필요], [연도], [운영 주체 법인명] …

### results-songdo `/results/?center=songdo` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 31개: [합격 실적 페이지 설명 문구 — 확정 필요], [연도], [운영 주체 법인명] …

### events `/events/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 30개: [설명회 페이지 설명 문구 — 확정 필요], [운영 주체 법인명], [대표자] …

### events-detail-query `/events/?id=00000000-0000-0000-0000-000000000000` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 30개: [설명회 페이지 설명 문구 — 확정 필요], [운영 주체 법인명], [대표자] …

### privacy `/privacy/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 59개: [개인정보처리방침 설명 문구 — 확정 필요], [개인정보처리방침 공통 문안 — 원장님 확정본], [열람 권한 범위(센터 관리자·통합 관리자) 안내 문안 — 확정 필요] …

### reserve `/reserve/` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 34개: [예약 페이지 설명 문구 — 확정 필요], [일요일 운영 여부 안내 — 센터별 확정 필요], [보유·이용 기간 — 원장님·법무 확인 필요] …

### reserve-consult `/reserve/?center=songdo&type=consult` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 34개: [예약 페이지 설명 문구 — 확정 필요], [일요일 운영 여부 안내 — 센터별 확정 필요], [보유·이용 기간 — 원장님·법무 확인 필요] …

### reserve-event `/reserve/?center=songdo&type=event` — 합격

  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 34개: [예약 페이지 설명 문구 — 확정 필요], [일요일 운영 여부 안내 — 센터별 확정 필요], [보유·이용 기간 — 원장님·법무 확인 필요] …

### admin-login `/admin/login/` — 합격


### admin-dashboard `/admin/` — 합격


### admin-review `/admin/review/` — 합격


### admin-write `/admin/write/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 3.7/5 — 2.88s
  - 내용 정확성 J7 문서(docs/04·05·16 등)와 다른 문구·근거 없는 문구 0건: 0/2 — 아니오 — 화면 동작 · 문서와 다른 문구 2건. ① 원장님이 공개 소식지를 고쳐 [저장]하면 "저장했습니다 · 사이트에 바로 보입니다."(src/lib/admin/screens/write.ts:1095 · :1120) — 이미 공개된 글은 정적 페이지가 빌드 때 만들어지고(docs/12:52, docs/02:47-49) 정적 글 페이지는 다시 조회하지 않으므로(src/components/posts/PostArticle.astro:259 data-mode="query" 만 조회) 다음 빌드 전까지 방문자는 고치기 전 날짜를 본다(자동 빌드는 아직 연결 전 — deploy.yml:44-45 AUTO_DEPLOY). 탐침 rework-all/probe.json ownerFixDone.doneText. ② 같은 길에서 동시에 고치기로 막히면 "…다시 열어 확인하세요. 쓰던 내용은 이 기기에 남아 있습니다."(probe ownerFix360.conflict.error) — 그러나 공개 · 확인 대기 글을 다시 열면 보관본을 지운다(write.ts:209-211, W3 규칙). 새로 고침 탐침 reloadOwnerFix: 화면 "이 기기에 자동 보관 09:00" · 보관본 열쇠 있음 → 새로 고침 뒤 열쇠 0 · 이어 하기 묻지 않음 · 고친 일정 사라짐

### admin-inquiries `/admin/inquiries/` — 합격


### admin-notices `/admin/notices/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.2/5 — 2.73s

### admin-stories `/admin/stories/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.2/5 — 2.73s

### admin-admission `/admin/admission/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.2/5 — 2.73s

### admin-events `/admin/events/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.3/5 — 2.71s

### admin-results `/admin/results/` — 합격

  - 속도 lcp 첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형): 4.8/5 — 2.56s

### admin-center `/admin/center/` — 합격


### admin-accounts `/admin/accounts/` — 합격


### admin-reset `/admin/reset/` — 합격


### not-found `/this-page-does-not-exist/` — 합격

- 속도 항목 제외: 남은 85점 만점 83점 → 100점 환산 97.6
  - 속도 항목 제외(배점 15) — 제외: Lighthouse 가 404 응답 문서를 재지 못함(성능 0·LCP 없음) — 속도 항목을 빼고 남은 항목으로 판정(2026-12-06 원장님 결정, docs/18 2-4)
  - 내용 정확성 M2 자리표시(0개 2점, 1~5개 1점, 6개 이상 0점): 0/2 — 29개: [운영 주체 법인명], [대표자], [사업자등록번호] …
