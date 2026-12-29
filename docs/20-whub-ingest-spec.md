# 20. W-HUB 수신 규격(whub-ingest)

> W-HUB 가 홈페이지로 내신 분석 · 우수자 글을 보내는 서버 함수 `supabase/functions/whub-ingest` 의 받는 규격이다.
> **값은 코드 한 곳에 있다**: 한도 · 허용 값은 `config.ts` · `request.ts`, 막음 규칙은 `guard.ts`, 가린 이름 판정은 `src/lib/roster-rules.ts`(서버는 `supabase/functions/_shared` 복사본), 글 그리기는 `render.ts`. 이 문서는 그 값을 옮겨 적은 것이다 — 값을 바꾸면 코드와 이 문서를 함께 고친다.
> 비밀 값 · 실제 학생 정보 · 운영 주소의 키는 적지 않는다. 예시 이름 · 학교는 모두 지어낸 값이다.

## 1. 보내는 법

- `POST` 한 번에 글 하나. 본문은 UTF-8 JSON.
- 서명 머리(`auth.ts`)
  - `x-whub-timestamp`: 보낸 시각(Unix 초, 정수). 받는 쪽 시각과 ±300초 안이어야 한다.
  - `x-whub-signature`: HMAC-SHA256(공유 비밀 값, `${timestamp}.${원문 본문 바이트}`)의 16진수 64자. `sha256=` 머리를 붙여도 받는다.
- 멱등 키: 본문 `idempotency_key`(필수). 머리 `idempotency-key`(또는 `x-whub-idempotency-key`)를 함께 보내면 본문 값과 같아야 한다.
- 본문 상한 15MB(`BODY_MAX_BYTES`). 넘으면 본문을 읽기 전에 413.
- 받은 글은 모두 **확인 대기(pending)** 로 들어가고, 원장님이 `/admin/review/` 에서 공개한다. 글 종류는 센터 이야기(`story`), 분류는 유형마다 아래 표.

| kind | 유형 | 글 분류 |
|---|---|---|
| `exam_analysis` | A 내신 분석 | 내신분석 |
| `exam_honors` | B 내신 우수자(그림) | 내신 우수자 |
| `exam_honors_list` | C 내신 우수자 명단(그림 없음) | 내신 우수자 |

## 2. 공통 칸(유형 A · B · C)

| 칸 | 규칙 | 실패 코드 |
|---|---|---|
| `idempotency_key` | 1~128자, 영문 · 숫자 · `. _ : -` 만 | `bad_idempotency_key` · `idempotency_key_mismatch` |
| `kind` | 위 표의 셋 가운데 하나 | `bad_kind` |
| `center_id` | `songdo` · `cheongna` · `baegot` · `gimpo` · `sanbon` | `bad_center` |
| `school_name` | 1~40자. 유형 B · C 는 `센터 전체` 도 받는다 | `bad_school` |
| `grade` | `중1`~`중3` · `고1`~`고3`. 유형 B · C 는 `전체` · `중등 전체` 도 받는다 | `bad_grade` |
| `year` | 2000~2100 정수 | `bad_year` |
| `semester` | `1학기` · `2학기` | `bad_semester` |
| `exam_name` | 1~40자 | `bad_exam_name` |
| `subject` | `수학` · `과학` | `bad_subject` |
| `title`? | 1~200자. 없으면 홈페이지가 만든다 | `bad_title` |
| `summary`? | 1~300자. 없으면 홈페이지가 만든다 | `bad_summary` |

- 글자 수는 코드 포인트로 센다. 글자 칸은 NFC 로 맞추고 앞뒤 빈칸을 뗀다. 모르는 칸은 버린다.

## 3. 유형별 칸

### 3-1. 유형 A `exam_analysis`

`analysis` 객체(실패 칸 자리는 `analysis`)

| 칸 | 규칙 | 실패 코드 |
|---|---|---|
| `overview` | 필수, 1~2000자 | `bad_overview` |
| `difficulty`? | 100자까지 | `bad_difficulty` |
| `trend`? | 2000자까지 | `bad_trend` |
| `unit_weights`? | 30줄까지, 줄 `{ unit 60자, weight 0~100 수 또는 20자 글자, note? 100자 }` | `bad_unit_weights` |
| `study_tips`? | 10개까지, 하나 200자 | `bad_study_tips` |
| `total_questions`? | 1~200 정수 | `bad_total_questions` |
| `form_dist`? | 10줄까지, 줄 `{ form 30자, count 0~200 정수, ratio? }` | `bad_form_dist` |
| `difficulty_dist`? | 10줄까지, 줄 `{ level 30자, count 0~200 정수, ratio? }` | `bad_difficulty_dist` |
| `type_dist`? | 유형 분포. 10줄까지, 줄 `{ label 30자, count 0~200 정수, ratio? }` | `bad_type_dist` |
| `questions`? | 문항별 자료. 200줄까지(`total_questions` 상한과 같음). 아래 3-1-1 | 3-1-1 |

`analysis` 가 객체가 아니면 `bad_analysis`.

- `form_dist` 는 문항 **형태**(객관식 · 서술형), `type_dist` 는 문항 **유형**(일반/교과 · 융합 · 신경향)이다. 화면 제목도 "문항 형태" · "문항 유형 분포"로 나눈다(2026-12-29 — 그 전에는 `form_dist` 의 제목이 "문항 유형 분포"였다).
- `type_dist` 는 유형을 적지 않은 문항이 빠져 합계가 `total_questions` 보다 적을 수 있다. 합계를 견주지 않고 받은 값 그대로 그린다.
- `type_dist` · `questions` 는 2026-12-29 에 더한 선택 칸이다. 보내지 않으면 그 구역이 없다.

#### 3-1-1. 문항 한 줄 `questions[i]`

| 칸 | 규칙 | 실패 코드 | `field` |
|---|---|---|---|
| (목록) | 목록이 아님 · 200줄 넘음 | `bad_questions` | `analysis.questions` |
| (줄) | 객체가 아님 | `bad_questions` | `analysis.questions[i]` |
| `no` | 1~200 정수(`"13"` 처럼 숫자만 적은 글도 정수로 본다), 또는 12자까지의 글(예: `서답형 1` · `서술형 2-(1)`). 글은 글자 · 숫자로 시작하고 그 밖에는 빈칸 · `( ) - . , ·` 만. 줄바꿈 · 마크업 글자 금지. 겹치지 않음 | `bad_question_no` | `analysis.questions[i].no` |
| `difficulty` | 10자까지(예: `상` · `중` · `하`). 없으면 빈 글 | `bad_question_difficulty` | `….difficulty` |
| `form` | 1~30자(예: `객관식`) | `bad_question_form` | `….form` |
| `type` | 30자까지(예: `융합`). `type_dist` 의 이름과 같은 묶음. 없으면 빈 글 | `bad_question_type` | `….type` |
| `unit` | 1~60자. 학년 · 개정 표시를 뗀 이름(`unit_weights` 의 이름과 같음) | `bad_question_unit` | `….unit` |
| `note`? | 300자까지. 사람이 쓴 메모 | `bad_question_note` | `….note` |

```json
{
  "analysis": {
    "overview": "전반적으로 평이한 난이도의 시험입니다.",
    "total_questions": 25,
    "form_dist": [{ "form": "객관식", "count": 25, "ratio": 100 }],
    "type_dist": [
      { "label": "일반/교과", "count": 21, "ratio": 84 },
      { "label": "융합", "count": 2, "ratio": 8 },
      { "label": "신경향", "count": 2, "ratio": 8 }
    ],
    "questions": [
      { "no": 1, "difficulty": "하", "form": "객관식", "type": "일반/교과", "unit": "유리수와 순환소수" },
      { "no": 13, "difficulty": "상", "form": "객관식", "type": "융합", "unit": "식의 계산", "note": "둘레의 길이를 구하는 문제입니다. 계산 실수 가능성이 높습니다." },
      { "no": "서답형 1", "difficulty": "", "form": "서답형", "type": "", "unit": "일차부등식" }
    ]
  }
}
```

그리기(`render.ts` — 받은 값만 옮긴다. 새 문장을 짓지 않는다)
- **눈여겨볼 문항**: `note` 가 있는 문항만 소제목(`13번 · 난이도 상 · 융합 · 식의 계산`, 글 번호는 `서답형 1 · …` 처럼 그 글 그대로)과 메모를 보인다. 빈 난이도 · 빈 유형은 소제목에서 뺀다. 차례는 숫자 번호순, 그 뒤에 글 번호를 받은 차례대로. 메모가 하나도 없으면 난이도 `상` 문항 목록("난이도 상 문항")을 대신 두고, `상` 도 없으면 구역을 두지 않는다.
- **문항별 분석**: 전체 문항을 같은 차례의 표(번호 · 난이도 · 유형 · 단원 · 메모)로 두고 접어 둔다("전체 25문항 보기"). 메모가 하나도 없으면 메모 열을 뺀다. 빈 난이도 · 빈 유형은 빈칸이다. 문항의 `form` 은 표에 넣지 않는다(위 "문항 형태" 표에 있음). 휴대폰에서는 메모가 그 문항 아래 줄로 내려간다.
- 단원 이름은 이 두 구역에서만(이미 뗀 이름은 그대로) 앞 학년 표시(`[중2]`)와 뒤 교육과정 표시(`(22개정)`)를 뺀다. `unit_weights` 표는 받은 글자 그대로다(이 대괄호는 공개 버튼에서 "대괄호 글자" 확인을 한 번 받는다 — W-HUB 가 단원 이름만 보내면 없어진다).
- 본문 문법: `::: 문항표: 제목` + 4~5칸 표 + `:::`(`src/lib/post-body.ts`). 이 문법을 모르는 옛 사이트에서는 `:::` 줄이 글자로 보이므로 **사이트를 먼저 배포하고 서버 함수를 나중에 설치한다**.

#### 3-1-2. 말투: 합니다체 검사와 다듬기(`polish.ts`)

내신분석 글은 합니다체로 싣는다(원장님 결정 2026-12-29). W-HUB 가 합니다체로 보내는 것이 원칙이고, 홈페이지는 다시 보는 안전망이다.

1. 프로그램이 사람이 쓴 칸(`overview` · `trend` · `study_tips` · `questions[].note`, 문장으로 쓴 `difficulty`)의 문장 끝을 본다(`src/lib/formal-tone.ts`). "~습니다 · ~입니다 · ~됩니다 · ~합니까"처럼 끝나거나 "~해 주세요 · ~하십시오"로 끝나면 합니다체, 그 밖("~음 · ~임 · ~함", 명사 끝, 해요체, 반말)은 아닌 것으로 센다.
2. 모두 합니다체면 AI 를 부르지 않는다.
3. 아닌 문장이 있고 스위치가 켜져 있으면 그 칸만 모아 글 한 건에 AI 를 **한 번** 부른다. 1순위 모델이 막혔을 때(404 · 429 · 5xx)만 2순위 모델로 한 번 더 보낸다(기록 · 하루 횟수는 한 번). AI 를 기다리는 시간은 10초까지다. 그 앞뒤로 기록을 적는 데 3초씩까지 기다리므로, **스위치를 켜면 응답이 가장 늦을 때 약 16초 늦어진다**. W-HUB 의 응답 제한 시간은 20초보다 길게 둔다(꺼져 있거나 모두 합니다체면 늦어지지 않는다).
4. 다듬은 글은 **문장마다 마지막 어절의 말끝만** 달라야 한다. 프로그램이 글자로 확인한다(`ending.ts`). 띄어쓰기 · 어색한 이음은 고치지 않는다.
   - 줄 수, 문장 수와 차례가 같다.
   - 이미 합니다체인 문장은 그대로다.
   - 마지막 어절 앞은 글자 하나까지 같다(빈칸 여러 개는 하나로 본다). 숫자 · 한글 숫자 · 단위 · 교재 · 학교 · 단원 이름은 이 규칙으로 지켜진다.
   - 마지막 어절은 받은 말끝에서 아래 표로 만들 수 있는 꼴이어야 한다(빈칸은 빼고 견주므로 "것같음" → "것 같습니다"는 받는다). 표에 없는 말끝은 다듬지 않는다. 끝 부호는 마침표만 다를 수 있다.

| 받은 말끝 | 받는 합니다체 | 예 |
|---|---|---|
| 받침 + 음(ㄹ 받침 빼고) | ~습니다 | 많았음 → 많았습니다 |
| 임(책임 · 게임 · 모임 · 타임 · 프레임 빼고) | ~입니다 | 시험지임 → 시험지입니다 |
| 됨 | ~됩니다 · ~되었습니다 · ~됐습니다 | 출제됨 → 출제되었습니다 |
| 함 | ~합니다 · ~했습니다 · ~하였습니다 | 상승함 → 상승했습니다 |
| 그 밖의 ㅁ · ㄻ 받침 | 받침을 ㅂ 으로 + 니다 | 틀림 → 틀립니다, 만듦 → 만듭니다 |
| 받침 없는 글자 + 움 | 앞 글자에 ㅂ 받침 + 습니다 | 쉬움 → 쉽습니다 |
| 이름씨로 끝남 | 그 낱말 + 입니다 | 시험 → 시험입니다 |
| 해요체: ~이에요 · ~예요 / 받침 + 아요 · 어요 / 줄어든 꼴(와 · 워 · 려 · 해 · 돼 …) | ~입니다 / ~습니다 / 줄기 + ㅂ니다 | 문제예요 → 문제입니다, 많아요 → 많습니다, 나와요 → 나옵니다 |
| 반말 "~다": ~이다 / ~는다 / ~ㄴ다 / 그 밖 | ~입니다 / ~습니다 / ~ㅂ니다 / 줄기 + 습니다 · ㅂ니다 · 입니다 | 쉬웠다 → 쉬웠습니다, 한다 → 합니다 |

"~해 보세요" · "~네요" · "~군요" · "~죠" · "~까요" · "~나요" 는 만들 수 없어 받은 글 그대로 둔다.

5. **칸마다** 본다. 한 문장이라도 걸린 칸은 받은 글 그대로 두고, 나머지 칸은 다듬은 글을 싣는다. 걸린 칸이 있으면 확인 화면에 "말투 확인 필요"가 남는다.

| 버리는 까닭(코드) | 기준 | 버리는 범위 |
|---|---|---|
| `check_sentences` | 줄 수 · 문장 수가 다름 | 그 칸 |
| `check_front` | 마지막 어절 앞(이미 합니다체인 문장은 전부) · 괄호 덧말 · 끝 부호가 다름 | 그 칸 |
| `check_ending` | 위 표로 만들 수 없는 말끝 | 그 칸 |
| `check_limit` | 칸 글자 수 상한 넘음 | 그 칸 |
| `check_ids` | 칸이 빠지거나 늘어남 | 글 전체 |
| `check_guard` | 5절 막음 규칙(이름 · 개인정보 · 금지 문구 …)에 걸림 | 글 전체 |

- 스위치가 꺼졌거나 실패 · 시간 초과 · 검사 탈락이면 **받은 글 그대로** 싣고 201 로 답한다. 확인 화면 목록과 글 화면에 "말투 확인 필요"가 보인다. 까닭 코드는 기록 표 `guard_summary.polish` 에 남는다(글자는 남기지 않음).
- 사람 이름일 수 있는 말이 든 글은 AI 로 보내지 않는다(`name_suspect`).

켜는 값(Supabase 비밀 값. 기본은 꺼짐)

| 이름 | 값 |
|---|---|
| `WHUB_POLISH_MODE` | `live`(실제) · `fake`(AI 를 부르지 않는 화면 확인용) · 그 밖과 없음은 꺼짐 |
| `WHUB_POLISH_USER_ID` | AI 기록에 부른 사람으로 적을 원장님 계정 번호(`admins.id`) |
| `GEMINI_API_KEY` | `ai-write` 와 같은 키 |

DB 의 `ai_limits`(AI 켜짐 · 하루 상한)도 켜져 있어야 한다. 기록은 `ai_runs` 에 틀 `whub_analysis` 로 남는다.

### 3-2. 유형 B `exam_honors`

| 칸 | 규칙 | 실패 코드 |
|---|---|---|
| `consent_checked` | `true` 만(문자열 · 1 거절) | `consent_required` |
| `image` | `{ mime, data_base64 }`. mime 은 `image/jpeg` · `image/png` · `image/webp`. data URL 머리는 mime 과 같아야 한다. 디코드 10MB 까지, 머리 바이트가 mime 과 맞아야 한다 | `bad_image` · `bad_image_type` · `image_mismatch` · `image_empty` · `image_too_large`(413) |
| `caption`? | 300자까지 | `bad_caption` |

### 3-3. 유형 C `exam_honors_list`(내신 우수자 명단)

그림 없이 명단만 받아 홈페이지가 본문에 접는 명단으로 그린다.

| 칸 | 규칙 | 실패 코드 |
|---|---|---|
| `consent_checked` | `true` 만 | `consent_required` |
| `criteria` | 1~40자(예: `90점 이상`) | `bad_criteria` |
| `caption`? | 300자까지(있으면 글 머리 문장으로 쓴다) | `bad_caption` |
| `groups` | 1~4묶음. 전체 500줄까지 | `bad_groups` · `too_many_rows` |
| `groups[i].label` | `중1` · `중2` · `중3` · `고등`, 겹치지 않음 | `bad_group_label` |
| `groups[i].rows` | 1~200줄 | `bad_groups`(0줄) · `too_many_rows` |
| `rows[j]` | 객체 | `bad_row` |
| `rows[j].name` | 가린 이름 2~20자(꼴은 5절) | `bad_row_name`(400) · `unmasked_name`(422) |
| `rows[j].school` | 1~40자, 학교 이름 꼴(5절) | `bad_row_school`(400) · `bad_row_school_form`(422) |
| `rows[j].grade` | 묶음에 맞는 학년(`중1` 묶음 → `중1`, `고등` 묶음 → `고1`~`고3`) | `bad_row_grade` |
| `rows[j].score` | 숫자 90~100, 소수 둘째 자리까지 | `score_below_min`(90 미만) · `bad_score` |

W-HUB 쪽 사실(W-HUB 봇이 W-HUB 저장소 redesign 가지 · 실제 DB 를 읽기 전용으로 조회해 알려 온 것, 2026-12-14)
- 명단 발신 코드는 W-HUB redesign 가지에만 있고 main 에는 아직 없다(`supabase/functions/api/lib/homepage_push.ts` `listRow` · `listOrder`).
- W-HUB 는 보내기 전에 이름을 NFC 로 맞추고 앞뒤 공백을 떼며, 2~20자가 아니거나 O 가 없으면 보내지 않는다.
- 학년은 중1~고3 여섯 값만 보내고, 학교 칸에 학년을 붙여 보내지 않는다.
- 90점 이상 실제 967줄의 학교 칸이 모두 초 · 중 · 고 · 학교로 끝나고, 빈 값은 0줄이다.
- 실제 점수는 소수 한 자리까지다. W-HUB 가 첫 전송 전에 소수 둘째 자리 반올림을 넣기로 했다.

- 묶음이 40줄 이하이면(모든 묶음 합) 처음부터 펼쳐 두고, 넘으면 모두 접어 묶음 제목 · 인원만 보인다(`HONORS_LIST_OPEN_MAX`).
- 명단 칸(이름 · 학교 · 학년 · 점수)은 글자 그대로 그린다. `**굵게**` · `[링크](주소)` · 맨 주소는 꾸밈 · 링크가 되지 않는다.

## 4. 줄 순서(유형 C)

- 묶음은 받은 순서대로 놓는다.
- **묶음 안 줄은 학교 이름 가나다순**(`Intl.Collator('ko')`)으로 놓는다. **같은 학교 안에서는 받은 순서 그대로**이고, 점수순으로 바꾸지 않는다(`render.ts` `sortRowsBySchool`).
- W-HUB 는 묶음 안을 점수 높은 순 → 학교 → 가린 이름 순으로 보낸다(`homepage_push.ts` `listOrder`). 그래서 화면에서는 같은 학교 안이 점수 높은 순이 된다.
- 정렬은 글을 그릴 때만 한다. 멱등 비교(같은 키 · 같은 내용)는 받은 본문 그대로 하므로, 줄 순서만 바꿔 같은 키로 다시 보내면 다른 내용(409)이다.
- 오류의 칸 자리(`groups[i].rows[j]`)는 **보낸 본문의 번호**다(정렬한 뒤의 번호가 아님).

## 5. 막음 규칙(422)

### 5-1. 가린 이름 판정(`src/lib/roster-rules.ts` `MASKED_NAME_RE`)

출처: W-HUB 저장소 `AI-aca/w-hub` main `b16ad3a`, `supabase/functions/api/lib/naesin_calc.ts` 61~69줄 `maskName`. redesign 가지의 같은 함수도 같은 규칙이다(W-HUB 봇 확인 2026-12-14).

- W-HUB 가림 규칙: 번호 꼬리 · 공백을 지운 뒤 글자 수로
  - 1 · 2자 → 첫 글자 + O(김O)
  - 3자 → 김O현
  - 4자 이상 → 첫 글자 + O × (글자 수 − 2) + 끝 글자(남궁민수 → 남OO수)
  - 한글만으로 된 이름이 아니면 첫 글자 + O × (글자 수 − 1)(James → JOOOO, Li → LO)
  - 한글이 아닌 글자가 하나라도 섞이면 위 꼴이다(Tom → TOO). 두 글자 성을 따로 보지 않는다(선우진 → 선O진).
  - 가림 글자는 영문 대문자 O 하나뿐.
- 판정식: `^[가-힣\p{Script=Latin}]O+[가-힣]?$`(u 플래그), 전체 2~20자, NFC 로 맞춘 뒤 본다. 곧 첫 글자(한글 음절 또는 라틴 문자) 1개 + O 1개 이상 + (있으면) 한글 음절 1개 — 첫 글자와 끝 글자 말고는 모두 O 여야 한다.

| 받음 | 안 받음 |
|---|---|
| 김O현 · 이O · 김OO · 남OO수 · JOOOO · LO | 김민현 · 김o현(소문자) · 김0현(숫자 0) · 김○현(동그라미) · 김 O 현(빈칸) · O민현 · 남궁O수 · 선우O · 김민O |

- OOOOOO 처럼 모두 O 인 꼴은 Oliver → OOOOOO 와 구별되지 않아 받는다.
- 김OO 는 한글 3자 이름에서는 나오지 않지만, 한글이 아닌 글자가 섞인 3자 이름(한글 성 + 영문 두 자 → 김OO)에서 나오므로 받는다.
- 이 꼴이 아니면 `unmasked_name`(칸 자리 `groups[i].rows[j].name`).

### 5-2. 학교 칸(`guard.ts` `isSchoolForm`, `config.ts`)

- 끝의 학년 숫자 한 자(`HONORS_LIST_SCHOOL_GRADE_TAIL` `/[0-9]$/` — W-HUB 우수자 그림의 고등 묶음은 학교 이름 뒤에 학년을 붙여 쓴다, 예: 가짜고2)를 뗀 뒤, 끝이 `HONORS_LIST_SCHOOL_ENDINGS` = `학교` · `초` · `중` · `고` 가운데 하나여야 한다(끝 글자만으로 된 값은 안 받음). 아니면 `bad_row_school_form`.
  - `학교` 가 초등학교 · 중학교 · 고등학교 · 국제학교를 모두 덮는다.
  - W-HUB 실제 90점 이상 967줄이 모두 이 끝 글자로 끝난다(W-HUB 봇 확인). 바꿀 일이 생기면 `config.ts` 상수 하나만 고친다.
  - 학년 숫자 꼬리 허용은 W-HUB 가 학교에 학년을 붙여 보내지 않으므로 실제로는 쓰이지 않는다(해가 없어 그대로 둔다).
- 학교 칸에도 사람 이름 검사를 한다: 확실한 이름(`personNames`)이면 `person_name`, 이름 의심(`personNameSuspects`)이 1건이라도 있으면 `name_suspect`.
- 학교 칸에도 개인정보 · 보이지 않는 글자 · 금지 문구 · 본사 실적 · 과장 검사를 한다(아래 5-3).

#### 알려진 한계(학교 칸)

- **끝 글자만 본다**: 학교 칸 꼴 검사는 끝 글자(`학교` · `초` · `중` · `고`)만 본다. 그래서 끝이 초 · 중 · 고인 사람 이름 꼴(지어낸 예: 가나중 · 다라고)은 꼴 검사를 통과하고, 이름 의심에도 걸리지 않을 수 있다. 이런 값을 막는 곳은 두 군데다 — W-HUB 가 학교 칸을 학생 이름이 아닌 학교 자료에서 채운다는 전제, 그리고 공개 전 원장님 확인 화면.
- **긴 정식 학교 이름의 헛막음**: 긴 정식 학교 이름 가운데 사람 이름 의심 낱말이 든 것(대학 부설 학교 이름 등)은 422 `name_suspect` 로 명단 전체가 거절될 수 있다. 응답의 `rule` 과 `field`(`groups[i].rows[j].school`)로 어느 줄인지 알 수 있다.
- 2026-12-14 기준 W-HUB 실제 학교 이름 22개(줄임 꼴)는 모두 받아졌다(이름은 이 문서에 적지 않는다).

### 5-3. 모든 유형에 공통인 막음

| rule | 뜻 |
|---|---|
| `hidden` | 보이지 않는 글자 · 글자 방향 제어 문자 |
| `privacy` | 주민번호 · 이메일 · 전화번호 꼴 |
| `person_name` | 확실한 사람 이름(이름 + 호칭) |
| `banned` | 금지 문구 |
| `hq_result` | 본사 실적 꼴(와이즈만 · 본사 · 전국 뒤 40자 안 숫자) |
| `exaggeration` | 과장 · 단정 낱말 · 성과 100% |
| `unmasked_name` | (유형 C) 이름 칸이 가린 꼴이 아님 |
| `bad_row_school_form` | (유형 C) 학교 칸이 학교 이름 꼴이 아님 |
| `name_suspect` | (유형 C) 학교 칸에 사람 이름 의심 |

- **금지 문구 예외 하나**(총괄 결정 2026-12-29): 유형 A 의 `questions[].note` 안에 붙여 쓴 `최고수준` 한 낱말은 교재 단계 이름이라 받는다. 띄어 쓴 `최고 수준`, `최고의`, 조사가 붙은 `최고수준의`, 메모 안의 표 · 목록 · 소제목 줄, 메모 밖(총평 · 제목 · 요약 · 단원 …)의 같은 낱말은 지금처럼 막는다. 낱말 규칙은 한 곳(`src/lib/content-rules.ts` `blankCourseLevel`)이고, 공개 버튼과 빌드 결과 검사는 같은 함수(`src/lib/exam-notes.ts`)로 글 화면의 메모 자리를 본다. 수신 · 공개 버튼 · 빌드 결과 셋을 같은 입력으로 견주는 시험이 있다(`scripts/check/course-level.test.mjs`).
- 유형 A 문항 칸은 문항마다 따로 검사해 자리(`analysis.questions[i].note` 등)를 알린다.
- 유형 C 본문 검사는 명단을 뺀 머리 글만 본다(가린 이름을 이름 의심으로 세지 않게). 제목 · 요약 · 기준 · 문구의 이름 검사는 그대로다.
- 막지 않는 경고(사람 이름 의심 · 말투)는 글을 넣고 수만 201 응답 `warnings` 에 싣는다.

## 6. 응답

모든 실패는 `{ ok: false, error, ... }` 꼴이다. **걸린 글자 · 이름 · 학교 값은 응답 · 기록에 넣지 않는다**(칸 자리 · 규칙 이름 · 수만).

### 6-1. 400 · 413 요청 모양

```json
{ "ok": false, "error": "score_below_min", "field": "groups[1].rows[37].score" }
```

- `field`: 걸린 칸 자리. 맨 위 칸은 칸 이름(`center_id` · `image` · `analysis` · `criteria` …), 유형 A 문항은 `analysis.questions[i].칸`, 유형 C 명단은 줄 · 칸까지(`groups[i]` · `groups[i].label` · `groups[i].rows` · `groups[i].rows[j]` · `groups[i].rows[j].name|school|grade|score`), 묶음 전체 줄 수 넘침은 `groups`.
- `bad_json`(JSON · UTF-8 아님) · `bad_body`(본문이 객체가 아님 · 읽기 실패)에는 `field` 가 없다.

### 6-2. 422 글자 안전장치

```json
{
  "ok": false,
  "error": "guard_blocked",
  "field": "groups[3].rows[1].school",
  "rule": "bad_row_school_form",
  "blocks": [{ "field": "groups[3].rows[1].school", "rule": "bad_row_school_form" }]
}
```

- `field` · `rule`: 첫 걸림(400 과 같은 꼴). `blocks`: 걸린 것 모두(칸 · 규칙 이름만).
- 명단 밖 칸의 `field` 는 `title` · `summary` · `school_name` · `exam_name` · `body` · `caption` · `criteria`(유형 C) 같은 칸 이름이다.

### 6-3. 오류 코드 표

| HTTP | error | 뜻 | 다시 보내기 |
|---|---|---|---|
| 400 | `bad_json` · `bad_body` | JSON · UTF-8 아님, 본문이 객체가 아님 | 고쳐서 같은 키로 |
| 400 | 2 · 3절의 실패 코드 | 칸 규칙 어김(`field` 로 자리) | 고쳐서 같은 키로 |
| 401 | `unauthorized`(+ `code`: `missing_signature` · `bad_timestamp` · `timestamp_expired` · `bad_signature`) | 서명 실패 | 고쳐서 같은 키로 |
| 405 | `method_not_allowed` | POST 가 아님 | — |
| 409 | `idempotency_payload_mismatch` | 같은 키로 다른 내용 | 새 키로 |
| 409 | `ingest_in_progress` | 같은 키를 처리 중 | 잠시 뒤 같은 키로 |
| 409 | `idempotency_key_failed` | 같은 키가 실패로 끝남 | 새 키로 |
| 413 | `body_too_large` · `image_too_large` | 본문 15MB · 이미지 10MB 넘음 | 줄여서 |
| 422 | `guard_blocked`(+ `field` · `rule` · `blocks`) | 5절 막음 | 고쳐서 같은 키로 |
| 500 | `log_failed` · `post_insert_failed` | 기록 · 글 넣기 실패 | — |
| 502 | `storage_upload_failed` | (유형 B) 그림 올리기 실패 | — |
| 503 | `ingest_disabled` | 받기 꺼짐 | — |

- 400 · 401 · 422 는 기록 표에 남기지 않는다 — 고친 요청을 같은 키로 다시 보낼 수 있다.

### 6-4. 성공

- 201 `{ ok: true, idempotent: false, post_id, status: "pending", warnings: { name_suspect_count, tone_warn_count } }`
- 200(같은 키 · 같은 내용을 다시 보냄, 새 글 없음) `{ ok: true, idempotent: true, post_id, status: "pending" }`

## 7. 관리자 확인 화면(유형 C)

- 자동 검사 맨 위에 명단 요약 한 줄: `명단 240명 · 가린 이름 꼴 모두 맞음 · 90점 미만 0명`(`src/lib/admin/publish-check.ts` `rosterSummary`).
- 관리자가 고쳐서 명단 이름 칸이 가린 꼴(5-1)이 아니게 되면 `명단에 가리지 않은 이름 n건` 으로 걸리고 운영실 [확인 요청] · 원장님 [고쳐서 공개] · [공개]를 막는다. 한 번 더 눌러도 막힌다(2026-12-17 — 예전에는 대괄호 자리표시처럼 한 번 더 누르면 공개했으나 실명이 그대로 나갈 수 있어 90점 미만 줄과 같은 급으로 바꿈). 문구는 "명단에 가리지 않은 이름이 1개 있습니다(중1 · 4명 2째 줄). 첫 글자와 끝 글자 말고는 모두 영문 대문자 O 로 바꿔 주세요(예: 김O현 · 이O · 남OO수)." — 걸린 이름 글자는 실명일 수 있어 문구 · 검사 목록 · 기록 어디에도 적지 않고 명단 · 몇째 줄만 보인다. 목록 제목 아래에 "동그라미(○) · 숫자 0 · 소문자 o 는 가린 꼴로 보지 않습니다." 한 줄. 임시저장은 된다. 가린 꼴 규칙(`roster-rules.ts` isMaskedName)은 그대로다.
- 명단 점수 칸(`점수` 머리 칸)에 90점 미만 줄이나 0~100 숫자 꼴이 아닌 줄(빈 칸 · "90점" · "85점" · "구십" · "-" · 100 초과 · 소수 셋째 자리 — 수신 함수 `bad_score` 와 같은 판정, `roster-rules.ts` `scoreNotNumber`)이 있으면(원장님 규칙 2026-12-14 "90점 이상자만" — 하한 · 위 끝은 `src/lib/roster-rules.ts` `ROSTER_SCORE_MIN` · `ROSTER_SCORE_MAX`, 수신 함수 `scoreMin` · `scoreMax` 와 같은 값을 시험이 맞춘다) 운영실 [확인 요청] · 원장님 [고쳐서 공개] · [공개]를 막는다. 한 번 더 눌러도 막히고(금지 문구 · 개인정보와 같은 급) "명단에 90점 미만 줄이 1개 있습니다(최O민 85점). 그 줄을 지우고 다시 눌러 주세요." 처럼 줄을 보인다(그 줄 이름이 가린 꼴이 아니면 이름 대신 "중1 · 4명 4째 줄 85점"처럼 줄 자리). 숫자가 아닌 줄은 "명단에 점수가 숫자가 아닌 줄이 1개 있습니다(최O민 점수 숫자 아님). 점수 칸에는 0~100 숫자만 적어 주세요(예: 95.5)." — 칸 글자는 옮겨 적지 않는다. 임시저장은 된다. 점수 칸이 없는 옛 3칸 명단은 세지 않는다(`publish-check.ts` `rosterHits`). 요약 줄에는 숫자가 아닌 점수가 있을 때만 " · 점수 숫자 아님 n건"이 붙는다.
- 명단 이름 칸에 호칭 · 조사를 붙여 적어도("김민현 학생" · "서연이가") 사람 이름 줄(person_name)은 명단 이름 칸을 보지 않는다(`name-check.ts` `blankRosterNames`). 이름 칸은 roster_name 한 곳에서 줄 자리로만 막아 이름 글자가 어느 목록에도 나오지 않는다.
- 운영실 편집 화면(글쓰기)에도 본문 아래에 같은 요약 한 줄(`rosterSummary`)이 보이고 본문을 고치면 따라 바뀐다. 명단 블록이 없는 글에는 없다.
