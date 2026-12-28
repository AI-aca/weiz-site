/**
 * ai-write 흐름(계획서 1-B "부르는 길"). 바깥 세계(로그인 확인 · DB · 기록 함수 · fetch · 시계)는 deps 로 받는다 — 단위 시험은 가짜를 넣는다.
 *
 *   부른 사람 확인(관리자만) → 동작 방식(off/fake/live) → 요청 검사 → 연 틀인지 · 키 → 자기 센터인지 · 글 확인
 *   → 가리기 → 기록 시작(ai_run_begin — 상한 · 잠금) → 제미나이 1회(+같은 모델 1회 +모델 쪽이 막히면 2순위 1회) → 기계 검사(aiTextCheck + 말투 toneGuard) → 기록 마침 → 응답
 *
 * 함수는 글(posts)을 저장하지 않는다. 문장만 돌려준다(계획서 1-B 정함). 저장은 화면이 부른 사람 토큰으로 한다.
 *
 * 응답(HTTP 200, W4 약속 — 로그인 실패만 401)
 *   성공   { ok: true, run_id, title, summary, body, checks: { passed: true, hits }, tone_warns?, tries_left, masked, mode, suspects }
 *   불합격 { ok: false, reason: 'rejected', run_id, draft: { title, summary, body }, hits, warns, tone_warns?, tries_left, masked, mode, suspects }
 *     불합격 hits 는 막는 걸림(level 'block')만, warns 는 의심(level 'warn', person_name_suspect = 사람 이름일 수 있음 — 막지 않음, PR #89 3차 새 문제 1).
 *     성공 응답 checks.hits 에는 의심만 담긴다(막는 걸림이 있으면 성공이 아니다).
 *     기록(ai_runs)에 의심 칸을 새로 만들지 않는다. 검사 기록(p_checks)의 warn 걸림은 규칙 · 칸만 남긴다(문장 · 글자 없이).
 *   확인 필요 { ok: false, reason: 'confirm', code: 'name_confirm', message, run_id: null, tries_left: null, masked, suspects }
 *     입력(메모 · 한 줄 설명 · 다루는 내용 · 고칠 점)에 답 없는 사람 이름 의심이 남으면 기록 시작 · AI 부르기 전에 멈춘다(PR #89 4차 — docs/07 "이름 검사 방침").
 *     suspects = [{ text, index, end, why, field, item? }] — 화면이 이 낱말을 사람에게 묻고 name_answers 를 붙여 다시 보낸다. 횟수를 쓰지 않는다.
 *     "이름입니다" 답(name_answers.names)은 확실 이름과 같게 가리고 출력 검사(knownNames)에 넣는다 — AI 에 보내는 글 · memo_masked ·
 *     input_masked · output_masked · p_checks 어디에도 그 글자를 남기지 않는다. "이름이 아닙니다" 답도 낱말은 남기지 않는다(input_masked.name_answers 에 건수만).
 *     성공 · 불합격 응답의 suspects 는 늘 빈 목록이다(답 없는 의심이 있으면 여기까지 오지 않는다 — 옛 화면과 모양을 맞춤).
 *   실패   { ok: false, reason, code, message, run_id, tries_left, masked }
 * 성공 · 불합격 응답(모든 틀)의 model = 실제로 답한 모델 이름(1순위가 막혀 2순위가 답했으면 2순위 — _shared/model-fallback.ts).
 * tries_left = 그 글에 남은 [다시 만들기] 횟수. 저장 전 글(post_id null)은 DB 가 세지 않아 null.
 *
 * 입시정보(admission_info — 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-B · 1-C · 1-E · 1-G)
 *   원장님(owner)만, 통합 글(center_id null)만. 운영실이 부르면 기록 시작 전에 error · owner_only.
 *   AI 는 sections[{ heading, text }] 로 답하고, 검사는 sections 를 그대로 aiTextCheck 에 넘긴다(소제목은 field 'heading' —
 *   "## 소제목" 을 이은 본문을 넘기면 # 이 ⑧ 서식에 걸린다). ctx 에 allowTerms(admissionAllowTerms) · allowGeneric · limits(AI_LIMITS_FOR) 를 준다.
 *   성공 · 불합격 응답(draft)에 sections 와 body("## 소제목\n\n단락" 을 빈 줄로 이음)를 함께 담고, allowed(허용 낱말 · 출처 · fromReference)를
 *   응답 맨 위와 checks 안에 담는다 — 화면(W-E)이 sections 로 다시 검사하고 확인 상자를 그린다. 다른 틀의 응답 모양은 그대로다.
 *   기록(input_masked)이 ai_runs 20,000바이트 제약을 넘을 크기면 기록 시작 전에 input · input_too_long.
 *
 * 말투 검사(docs/19 B안 "또렷한 합니다체" — ../_shared/tone.ts, aiTextCheck 바로 뒤 toneGuard)
 *   걸림: toneCheck(source 'ai')의 block(haeyo 해요체 · request_ending 금지 부탁 어미)과 findExaggeration(rule 'exaggeration' — 과장 · 단정 낱말).
 *     aiTextCheck 의 hits 에 더해 불합격(rejected)이 된다. 같은 칸 · 겹치는 자리에 금지 문구(banned)가 이미 걸렸으면 과장 걸림은 넣지 않는다.
 *     입시정보는 소제목(heading)마다 과장 낱말을 보고, toneCheck 에는 "## " 없이 단락 글만 빈 줄로 이어 본문으로 넘긴다.
 *   경고(toneCheck level 'warn'): 막지 않는다. checks.hits · warns(사람 이름 의심) · 기록(p_checks)에 넣지 않고
 *     응답 맨 위 tone_warns(있을 때만)로 따로 담는다 — 화면이 이름 물음과 섞지 않게.
 *     개강반의 메모에 없는 추천 말 알림(unsupported_fit — fitGuard)도 여기에만 담는다.
 *
 * ── 수업 살펴보기(class_look) 요청 · 응답 약속(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 P4 — 화면 P5 는 이 표만 보고 붙인다) ──
 * 흐름은 look-handler.ts, 요청 검사 look-request.ts, 사진 관문 look-photos.ts, 지시 look-prompt.ts, 검사 look-check.ts, 가짜 응답 look-fake.ts.
 * 기본 닫힘: 비밀 값 AI_WRITE_TEMPLATES 에 class_look 이 없으면 { reason: 'off', code: 'template_closed' }.
 * 한 글 호출은 글 1건 횟수(ai_limits.per_post_tries, 기본 3) 안: 호출 1 + 호출 2 + 다시 1, 또는 호출 1 + 다시 2. 물음 응답도 1번으로 센다.
 *
 *  요청 칸           | 값
 *  ------------------|------------------------------------------------------------------------------------------------
 *  template          | 'class_look'
 *  center_id         | 센터 코드(필수 — null 이면 look_center_only)
 *  post_id           | 저장한 글 번호(필수 — null 이면 look_post_required). 글의 template 이 class_look 이어야 함
 *  step              | 'first'(호출 1: 사진 + 메모) · 'answers'(호출 2: 물음 답, 글자만) · 'again'(다시 만들기, 글자만)
 *  data.lesson       | 어떤 수업 한 줄(필수, 60자)
 *  data.subject      | '수학' · '과학' · ''(선택)
 *  data.grade        | 학년 글(선택, 20자 — 예: 초5). 글에는 이 글자 그대로일 때만 쓸 수 있다
 *  data.activities   | 한 일 줄(0~6줄, 줄마다 60자). 빈 줄도 화면 칸 그대로 보내도 된다 — 이름 물음 item 은 이 배열 번호(0부터, 빈 줄을 빼기 전)
 *  data.photos       | 본문 사진 공개 주소 1~12개, posts.images 차례 그대로([이미지 n] 의 n = 이 차례 1부터). 모든 걸음(first · answers · again)에 같은 차례로 보낸다.
 *                    | 모든 주소가 {SUPABASE_URL}/storage/v1/object/public/media/{center_id}/posts/{연도}/{uuid}.webp|jpg 이고,
 *                    | 저장된 글의 template_data.photo_checks 에 같은 url 줄이 있어야 한다(아니면 look_photo_url · look_photo_unchecked,
 *                    | 사진을 하나도 읽지 않음). 화면은 AI 를 부르기 전에 글을 저장해 가림 기록을 남긴다. 사진 바이트는 보내지 않는다.
 *                    | 단서: 가림 기록은 관리자 화면이 써 넣는 값이고 서버는 사진 화소를 보지 못한다(화면을 거친 길에서만 "가린 뒤에만 AI")
 *  data.facts        | step answers · again 만(필수 칸): 호출 1 응답의 facts 를 그대로(선생님이 지운 줄은 빼고)
 *                    | [{ photo, scene, tools[], printed, handwriting }]. first 에 넣으면 look_bad_step
 *  data.answers      | step answers(1~3개, 필수) · again(선택): [{ id: 'q1'~'q3', question, answer: 글(60자) | null(모름 · 건너뛰기) }]
 *                    | 물음에 답한 글이면 again 에도 같은 answers 를 다시 보낸다(빼면 a 근거가 사라져 그 답을 쓴 문장이 evidence_unknown 으로 막힘)
 *  memo              | 메모(1,000자, 줄마다 근거 번호가 붙는다)
 *  again_reason      | 다시 만들기 고칠 점(100자, 선택)
 *  name_answers · screen_masked | 다른 틀과 같음(이름 물음 — 확인 필요 응답 { reason: 'confirm', code: 'name_confirm', suspects[{ field: lesson · activity · memo · again · fact · answer, item? }] }).
 *                    | item = 요청 배열 번호(0부터 — activity 는 빈 줄 포함 화면 칸 번호, fact 는 data.facts, answer 는 data.answers). AI 글 · 자료표의 낱말은 아래 name_suspects
 *  (되묻기 한 번)    | 요청 칸 없음. 답을 받은 뒤(answers · again)에는 응답 모양에 물음 칸이 없어 다시 묻지 않는다. first 는 앞서 물었던 글이어도
 *                    | 다시 물을 수 있다(창을 닫았다 다시 누른 경우 — 물음을 보여 줬다는 것만으로 답 없이 글을 쓰지 않음, 실제 AI 1판 F5-2 뒤 2026-12-16).
 *                    | asked_before 는 알림만(앞선 기록에 물음 응답이 있었는가)
 *
 *  응답(HTTP 200)    | 모양
 *  ------------------|------------------------------------------------------------------------------------------------
 *  물음(step first)  | { ok: true, kind: 'questions', run_id, questions: [{ id: 'q1', text(80자), choices: 글[](0개 또는 2~4개, 30자) }](1~3개),
 *                    |   name_suspects, facts, groups, dropped, tries_left, masked, mode, asked_before, suspects: [] }
 *                    |   → 화면은 물음마다 고르는 답 · 한 줄 답(60자) · 모름(건너뛰기)을 받아 step 'answers' 로 부른다(facts 를 함께 돌려보냄)
 *  글 성공           | { ok: true, kind: 'draft', run_id, title, summary, body, concept, parts, cover_index, evidence, allowed, checks: { passed: true, hits(warn만) },
 *                    |   name_suspects: [], short, short_message?, tone_warns?, facts, groups, dropped, tries_left, masked, mode, asked_before, suspects: [] }
 *  글 이름 물음      | { ok: false, reason: 'confirm', code: 'name_confirm', message, kind: 'draft', run_id, draft, hits(name_suspect 만), warns,
 *                    |   name_suspects(1개 이상), evidence, allowed, short, … 글 성공과 같은 칸 }. 걸린 것이 이름 물음뿐일 때만.
 *                    |   → 화면은 낱말마다 "이름인가요?"를 묻고, 모두 "이름 아님"이면 이 글을 쓴다(다시 부르지 않음 — 나머지 검사는 통과).
 *                    |     하나라도 이름이면 그 낱말을 고쳐 쓰거나, again 에 name_answers({ names, not_names })로 다시 만든다
 *  글 불합격         | { ok: false, reason: 'rejected', kind: 'draft', run_id, draft: { title, summary, body, concept, parts, cover_index }, hits(block), warns,
 *                    |   evidence, allowed, name_suspects, short, short_message?, tone_warns?, facts, groups, dropped, tries_left, masked, mode, asked_before, suspects: [] }
 *  실패              | 다른 틀과 같은 { ok: false, reason, code, message, run_id, tries_left, masked }. message 는 화면에 그대로 보여도 되는 문구.
 *                    |   처음부터 다시(물음 · 자료표 걸음이 깨짐): look_bad_facts · look_no_facts · look_bad_step · look_bad_answers · look_no_answers
 *                    |   사진 다시 올림(글 저장 · 가리기부터): look_photo_url · look_photo_unchecked · look_photo_big · look_photo_type · look_photo_twice
 *                    |   잠시 뒤 다시: look_photo_read · look_no_reader(전용 문구 "지금은 서버가 사진을 읽을 수 없습니다…")
 *                    |   그 밖의 입력 · 한도 · AI 오류 코드는 다른 틀과 같음
 *
 *  응답 칸           | 뜻
 *  ------------------|------------------------------------------------------------------------------------------------
 *  body              | posts.body 로 넣을 글: 도입 → 단계마다 "[이미지 a b c]" 줄 + 설명 → 마무리, 문단은 빈 줄. 묶음 줄은 서버가 검사 뒤 만든다
 *  concept           | template_data.concept 로 넣을 [참고] { title, card, definition, principle, examples[], ai: true } 또는 null(자료가 적어 뺌).
 *                    |   card = { kind: 'compare', subtitle?, left: { label, line }, right: { label, line }, band }
 *                    |        | { kind: 'flow', steps: [{ label, line }](3~4), band }. 칸 글자 수는 CLASS_LOOK_LIMITS.card.
 *                    |   checked_by_teacher(계획서 5-1)는 서버가 넣지 않는다 — 선생님이 [참고]를 확인하면 화면이 넣는다
 *  parts             | { intro, steps: [{ photos: 번호[], text }], closing } — 미리보기 · 고치기용 문단 글
 *  cover_index       | 대표 사진 번호(1부터, data.photos 차례 — [이미지 n] 의 n). 서버가 1..사진 수 정수만 남기고 아니면 1(Item 147 후속 —
 *                    |   추가 AI 호출 없이 글과 함께 받는다). 화면은 대표가 비어 있을 때만 사진 주소로 맞춰 대표로 지정한다
 *  evidence          | [{ where: 'intro' | 'step1'… | 'closing', text, from: ['m1', 'p3', 'a1'] }] — 문장마다 근거(m = 선생님 글 줄: m1 어떤 수업 ·
 *                    |   m2… 한 일 → 메모 줄 / p = 자료표 사진 번호 / a = 물음 답)
 *  allowed           | 허용한 숫자 · 학년 낱말 한 줄 = { field: 'title' | 'summary' | 'body', match: 글에 쓰인 낱말(조사 포함, 예 "12mL임을"),
 *                    |   token: 맞댄 꼴(예 "12mL"), source: 찾은 곳("메모 2줄" · "한 일 1줄" · "어떤 수업" · "물음 1 답" · "사진 3 자료표"), fromReference }.
 *                    |   fromReference false = 선생님 글(측정값 허용 포함), true = 자료표(사진)에서만 찾음 → 노란 확인
 *  facts             | 자료표 [{ photo, scene, tools[], printed, handwriting }] — 호출 1 은 AI 가 사진에서 읽은 것(이름 · 연락처 · 다른 기관은 가림),
 *                    |   호출 2 · 다시 만들기는 요청 그대로(가린 뒤). 화면은 줄을 보이고 선생님이 지울 수 있게 한다
 *  groups            | 사진 묶음 제안(호출 1 만, [[1, 2], [3, 4, 5]] — 올린 차례). 글의 묶음은 parts.steps[].photos
 *  dropped           | 응답에서 버린 수 { facts, groups, questions, choices }(모양이 틀린 줄)
 *  short             | 자료가 적으면 true(막지 않음, look-check.ts lookShort): 물음을 모두 건너뜀 · 단계 3개 미만 · 사진 3장 미만 ·
 *                    |   한 일과 메모가 합쳐 2줄 이하 + 답한 물음 없음 + 본문 500자(목표 하한) 미만. (2026-12-16 전에는 본문 400자 미만도 true 였다 — 이제 그 경우는 경고 look_body_short)
 *                    |   true 면 short_message '자료가 적어 짧게 만들었습니다.'(노란 안내)
 *  hits · warns      | [{ rule, field: 'title' | 'summary' | 'body' | 'concept', where, sentence, match, why, level }]. rule 은 aiTextCheck 규칙 ·
 *                    |   말투(haeyo · request_ending · exaggeration) · evidence_missing · evidence_unknown · reaction · other_org · look_voice ·
 *                    |   look_ending · look_results · name_suspect · photos · steps · length · concept_topic · concept_card, 경고 look_unsupported · look_body_short ·
 *                    |   person_name_suspect(look-check.ts 머리말)
 *                    |   where 값: title · summary · body(자리를 못 찾은 본문) · intro · step1 ~ step5 · closing · concept(글 합계) · concept.title ·
 *                    |   concept.definition · concept.principle · concept.examples · concept.card
 *  name_suspects     | 이름일 수 있는 낱말. AI 글: [{ field, where(위 where 값), word }] · 자료표 · 물음(호출 1): [{ field: 'fact' | 'question',
 *                    |   where: 'facts' | 'questions', item: 배열 번호(0부터), word }]. "이름 아님" 답 · 선생님 글에 있던 낱말은 묻지 않는다
 *  asked_before      | 이 글의 앞선 기록에 물음 응답이 있었는가(알림만 — true 여도 first 는 다시 물을 수 있다)
 *
 * ── 일반 공지(general_notice) · 센터 이모저모(center_misc) — 원장님 요구 2026-12-16 "가장 적게 넣어도 · 정보가 모자라면 되묻기" ──
 * 둘 다 기본 닫힘(AI_WRITE_TEMPLATES 에 넣어야 열림 — 닫혀 있으면 { reason: 'off', code: 'template_closed' }, 화면은 직접 쓰기로 이어 간다).
 *   일반 공지: data {}(메모 한 덩어리만, 비면 general_no_memo) → 학급개설안내 · 설명회와 같은 응답 모양(title · summary · body). 검사도 같다(원칙 1 — 날짜 · 숫자 ·
 *     학년 · 학교 · 이름을 쓰지 않음. 날짜 · 시간은 글 맨 위 알림 상자가 그린다). 저장 전 글(post_id null)도 된다.
 *   센터 이모저모: 위 수업 살펴보기 표와 같은 걸음 · 응답(물음 · 글 · 대표 사진 cover_index)이고 data 는 { line(한 줄 메모, 60자 필수), photos(1~8장), facts, answers }.
 *     글 틀이 없어 post_id 의 글은 template null · 분류 "센터 이모저모"여야 한다(아니면 post_mismatch). [참고] 없음, 학습노트와 같은 학생 정보 규칙(note-rules.ts).
 *
 * ── 소식지(newsletter) — 원장님 결정 2026-12-22 "소식 문장까지 알아서" ──
 * 기본 닫힘. 센터 글만. 일정 · 소식 카드 · 자료 글 · 메모 → 머리말 한 문단 + 카드마다 제목 · 설명(2~3문장), 자료가 모자라면 물음(되묻기 한 번).
 * 요청 · 응답 약속 표는 newsletter-handler.ts 머리말(걸음 · 근거 번호 · 이름 물음 · 실패 모양은 수업 살펴보기와 같다).
 *
 * 가짜 응답(AI_WRITE_MODE=fake): 메모 · 한 일 · 어떤 수업 어디든 [가짜:충분](기본 — F1) · [가짜:흐름](F2) · [가짜:사진적음](F4 짧게) ·
 *   [가짜:되묻기](F5 — 호출 1 물음 2개, 호출 2 답 근거 글 / 모두 건너뛰면 짧은 글) · [가짜:섞임](F6 불합격) · [가짜:근거없음](불합격),
 *   공용 오류 표시([가짜:키] · [가짜:고장] …)도 같다. 가짜 모드도 사진 관문 · 사진 읽기는 실제와 같이 돈다(저장소 읽기).
 */
import { AI_LIMITS_FOR, aiTextCheck, maskInput, type AiCheckResult, type AiField, type AiGuardContext, type AiHit, type AiRule, type AllowedHit } from '../_shared/ai-guard.ts';
import { findBanned } from '../_shared/content-rules.ts';
import { findExaggeration, stripToneHidden, toneCheck, type ToneGenre, type ToneRule } from '../_shared/tone.ts';
import { GEMINI_ENDPOINT, MODEL, OWNER_ONLY_TEMPLATES, PROMPT_VERSION, readConfig, type AiEnv } from './config.ts';
import { beginFailure, FAIL_MESSAGE, finishFailureCode, POST_LIMIT_MESSAGE, type DbError, type FailReason } from './errors.ts';
import { fakeFetch } from './fake.ts';
import { fallbackTarget, skipPrimary, withFallback, withTrial } from '../_shared/model-fallback.ts';
import { callGemini, type AiDraftParts, type FetchLike, type GeminiResult, type Usage } from './gemini.ts';
import { geminiRequestBody } from './prompt.ts';
import { againBasis, FIT_WHY, unsupportedFits } from './fit-words.ts';
import { unsupportedFacts } from './ground-words.ts';
import { RESULT_CLAIM_WHY, resultClaims } from './look-rules.ts';
import { handleLook } from './look-handler.ts';
import { handleNewsletter } from './newsletter-handler.ts';
import type { NewsletterData } from './newsletter-request.ts';
import { admissionAllowTerms, classOpenAllowTerms, noticeAllowTerms, INPUT_MESSAGE, maskRequest, parseRequest, type AiRequest, type LookData } from './request.ts';

/** 센터 이모저모(center_misc) 글의 분류 — 틀 없는 글(template null)이라 글 확인은 분류로 한다(src/lib/admin/editor/template-pick.ts DIRECT_STORY_CATEGORY 와 같은 값) */
export const CENTER_MISC_CATEGORY = '센터 이모저모';

/** 센터 관리자가 그 센터를 맡았나: 대표 센터(center_id) 또는 더 맡은 센터(묶음 MC). 통합(null)은 맡지 않는다 */
export function managesCenter(admin: Pick<AdminRow, 'center_id' | 'extra_center_ids'>, centerId: string | null): boolean {
  if (centerId === null || admin.center_id === null) return false;
  return centerId === admin.center_id || (admin.extra_center_ids ?? []).includes(centerId);
}

export interface AdminRow {
  role: string;
  center_id: string | null;
  /** admins.is_active(묶음 GA). false 면 비활성 관리자 — JWT 가 살아 있어도 바로 403(0초 차단) */
  is_active?: boolean;
  /** 센터 관리자가 더 맡은 센터(묶음 MC admin_centers — 없는 DB 면 빈 목록). 대표 센터는 center_id */
  extra_center_ids?: string[];
}

/** 비활성 관리자(admins.is_active false) 응답 문구 */
export const INACTIVE_ADMIN_MESSAGE = '비활성화된 관리자 계정입니다. 총괄 관리자에게 문의하세요.';
/** 총괄 관리자 전용 틀(입시정보)을 센터 관리자가 부를 때(화면은 code owner_only 로 자기 글을 쓴다 — src/lib/admin/ai-write.ts ownerHint) */
export const OWNER_ONLY_MESSAGE = '입시정보 AI 글 만들기는 총괄 관리자만 쓸 수 있습니다.';

export interface BeginArgs {
  p_user_id: string;
  p_user_role: string;
  p_center_id: string | null;
  p_post_id: number | null;
  p_template: string;
  p_model: string;
  p_thinking_level: string;
  p_prompt_version: string;
  p_mode: string;
  p_input_masked: unknown;
  p_memo_masked: string;
  p_again_reason: string | null;
  p_masked_count: number;
}

export interface FinishArgs {
  p_run_id: number;
  p_outcome: 'passed' | 'rejected' | 'failed';
  p_output_masked: unknown;
  p_checks: unknown;
  p_error_code: string | null;
  p_http_status: number | null;
  p_latency_ms: number;
  p_tokens_prompt: number | null;
  p_tokens_output: number | null;
  p_tokens_thought: number | null;
}

export interface Deps {
  env: AiEnv;
  /** Authorization 머리글 → 사용자 번호(auth.getUser). 실패면 null */
  userId(authHeader: string): Promise<string | null>;
  /** 부른 사람 접속(RLS)으로 읽기. 오류면 던진다(문구는 쓰지 않음). */
  admin(userId: string): Promise<AdminRow | null>;
  centerName(centerId: string): Promise<string | null>;
  /** 글 확인. photo_checks = template_data.photo_checks(수업 살펴보기 사진 관문 — 없으면 undefined). category = 센터 이모저모 확인 */
  post(postId: number): Promise<{ center_id: string | null; template: string | null; category?: string | null; photo_checks?: unknown } | null>;
  /** 실적 학교 이름(results.school) — 원칙 1 ⑥ 검사용 */
  schoolNames(): Promise<string[]>;
  /** 기록 함수(service_role 접속) */
  begin(args: BeginArgs): Promise<{ data: { run_id: number; tries_left: number | null } | null; error: DbError | null }>;
  finish(args: FinishArgs): Promise<{ error: DbError | null }>;
  fetch: FetchLike;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** 코드만 남기는 서버 기록(메모 · 문장 · 오류 글을 넘기지 않는다) */
  log(code: string): void;
  /** 시험용 제미나이 대기 시간 */
  deadlineMs?: number;
  /** 수업 살펴보기: 저장소 공개 주소 앞부분({SUPABASE_URL}/storage/v1/object/public/media/ — look-photos.ts mediaBase). 없으면 사진을 받지 않는다 */
  mediaBase?: string | null;
  /** 수업 살펴보기: 버킷 안 경로(관문을 통과한 것만)의 사진 바이트(부른 사람 접속 · RLS). 실패면 null */
  photo?(path: string): Promise<Uint8Array | null>;
  /** 수업 살펴보기: 이 글(post_id)의 앞선 class_look 기록 가운데 물음을 낸 것(output_masked.kind = 'questions')이 있는가. 실패면 던진다 */
  askedBefore?(postId: number): Promise<boolean>;
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

export const fail = (
  reason: FailReason,
  code: string,
  extra: { run_id?: number | null; tries_left?: number | null; masked?: number | null; message?: string; status?: number } = {},
): HandlerResult => ({
  status: extra.status ?? 200,
  body: {
    ok: false,
    reason,
    code,
    message: extra.message ?? FAIL_MESSAGE[reason],
    run_id: extra.run_id ?? null,
    tries_left: extra.tries_left ?? null,
    masked: extra.masked ?? null,
  },
});

/** 본문 잇기: 문단은 빈 줄로. 소제목 단락(sections)은 "## 소제목" + 빈 줄 + 단락(입시정보 계획서 1-E — 검사를 통과한 뒤 쓰는 꼴) */
const joinBody = (d: AiDraftParts) =>
  d.sections
    ? d.sections
        .map((x) => ({ heading: x.heading.trim(), text: x.text.trim() }))
        .filter((x) => x.heading || x.text)
        .map((x) => (x.heading ? `## ${x.heading}\n\n${x.text}` : x.text))
        .join('\n\n')
    : d.paragraphs.map((p) => p.trim()).filter(Boolean).join('\n\n');

/** ai_runs JSON 칸(input_masked 등) 제약 20,000바이트. 키 · 이름 답 건수를 더할 여유를 남겨 이보다 크면 기록 전에 거절한다 */
export const INPUT_LOG_MAX_BYTES = 19_000;
export const jsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** 기록에서 가릴 이름: 확실 이름(names)과 "이름입니다" 답(asked) */
interface LogNames {
  names: string[];
  asked: string[];
}

/** 기록용: 글을 가리고 길이를 줄인다(ai_runs JSON 칸 20,000바이트 제약 안에서) */
export function forLog(s: string, max: number, n: LogNames): string {
  const t = maskInput(s, { names: n.names, asked: n.asked }).text;
  return [...t].length > max ? `${[...t].slice(0, max).join('')}…` : t;
}

function logOutput(d: AiDraftParts, names: LogNames) {
  const base = { title: forLog(d.title, 200, names), summary: forLog(d.summary, 400, names) };
  if (d.sections) {
    return { ...base, sections: d.sections.slice(0, 8).map((x) => ({ heading: forLog(x.heading, 100, names), text: forLog(x.text, 1200, names) })) };
  }
  return { ...base, paragraphs: d.paragraphs.slice(0, 8).map((p) => forLog(p, 1200, names)) };
}

// ── 말투 검사(toneCheck · findExaggeration) ──────────────

/** 말투 걸림 · 경고의 규칙 코드: tone.ts 규칙 + 과장 낱말(exaggeration) */
export type ToneGuardRule = ToneRule | 'exaggeration';

/** 말투 걸림 · 경고 한 줄. aiTextCheck 걸림(AiHit)과 같은 여섯 칸 */
export interface ToneGuardHit {
  rule: ToneGuardRule;
  field: AiField;
  sentence: string;
  match: string;
  why: string;
  level: 'block' | 'warn';
}

/** 입력에 없는 사실 주장(unsupported_fact) · 실적처럼 읽히는 표현(result_claim) — factGuard */
export type FactGuardRule = 'unsupported_fact' | 'result_claim';
export type FactGuardHit = Omit<ToneGuardHit, 'rule'> & { rule: FactGuardRule };
/** 입력에 없는 추천 말 알림 — fitGuard(막지 않음) */
export type FitGuardHit = Omit<ToneGuardHit, 'rule' | 'level'> & { rule: 'unsupported_fit'; level: 'warn' };

/** aiTextCheck 걸림 + 말투 걸림 + 사실 걸림 */
type GuardHit = Omit<AiHit, 'rule'> & { rule: AiRule | ToneGuardRule | FactGuardRule };
type GuardResult = Omit<AiCheckResult, 'hits'> & { hits: GuardHit[] };

/** index 가 든 문장(줄바꿈 · 띄어쓰기 앞 마침표 · 물음표 · 느낌표가 경계). 빈칸을 하나로 줄이고 80자까지 */
function sentenceAt(t: string, index: number): string {
  const isEnd = (i: number) => t[i] === '\n' || ('.?!。'.includes(t[i]) && /\s/.test(t[i + 1] ?? ' '));
  let s = index;
  while (s > 0 && !isEnd(s - 1)) s -= 1;
  let e = index;
  while (e < t.length && !isEnd(e)) e += 1;
  if (e < t.length && t[e] !== '\n') e += 1;
  const out = t.slice(s, e).replace(/\s+/g, ' ').trim();
  return out.length <= 80 ? out : `${out.slice(0, 80)}…`;
}

/**
 * 말투 검사(docs/19). blocks = 불합격 걸림(해요체 · 금지 부탁 어미 · 반말 · 명령투 · 말끝 섞임 · 과장 낱말), warns = 막지 않는 말투 경고.
 * genre: 글 갈래(docs/19 0절) — 공지 · 입시정보 · 소식지는 'notice'(부드러운 합니다체), 수업 살펴보기 · 학습노트 · 센터 이모저모는 'story'(해요체).
 * 과장 낱말은 칸마다 본다(입시정보는 소제목마다). 같은 칸에서 금지 문구(banned)와 자리가 겹치면 뺀다(aiTextCheck 가 이미 막음).
 */
export function toneGuard(
  draft: { title: string; summary: string; body: string; sections?: readonly { heading: string; text: string }[] },
  genre: ToneGenre = 'notice',
): {
  blocks: ToneGuardHit[];
  warns: ToneGuardHit[];
} {
  const sections = Array.isArray(draft.sections) ? draft.sections : null;
  // 입시정보: "## 소제목" 을 이은 body 가 아니라 단락 글만(# 이 말투 검사에 섞이지 않게)
  const body = sections ? sections.map((s) => s.text).join('\n\n') : draft.body;
  const tone = toneCheck({ title: draft.title, summary: draft.summary, body }, { source: 'ai', genre });
  const pick = (level: 'block' | 'warn') =>
    tone.hits.filter((h) => h.level === level).map((h): ToneGuardHit => ({ rule: h.rule, field: h.field, sentence: h.sentence, match: h.match, why: h.why, level }));
  const fields: { field: AiField; value: string }[] = [
    { field: 'title', value: draft.title },
    { field: 'summary', value: draft.summary },
    ...(sections ?? []).map((s) => ({ field: 'heading' as const, value: s.heading })),
    { field: 'body', value: body },
  ];
  const exaggeration: ToneGuardHit[] = [];
  for (const { field, value } of fields) {
    const t = stripToneHidden(typeof value === 'string' ? value : '');
    const banned = findBanned(t).map((b) => [b.index, b.index + b.match.length] as const);
    for (const x of findExaggeration(t)) {
      const end = x.index + x.match.length;
      if (banned.some(([a, b]) => x.index < b && a < end)) continue;
      exaggeration.push({ rule: 'exaggeration', field, sentence: sentenceAt(t, x.index), match: x.match, why: x.why, level: 'block' });
    }
  }
  return { blocks: [...pick('block'), ...exaggeration], warns: pick('warn') };
}

/** 값 안의 글을 모두 모은다(입력 자료 — 사실 대조용) */
function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) allStrings(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) allStrings(x, out);
  return out;
}

/**
 * 사실 검사(PR 310 채점 감점 — 일반 흐름 틀에도 같은 틈). 학급개설안내 · 설명회 · 일반 공지만(입시정보는 전형 · 합격 · 성적을 다루는 틀이라 뺀다).
 * - unsupported_fact: 입력 글(칸 · 메모 · 다시 쓰기 요청)에 없는 비용 · 장소 · 준비물 · 교통 · 마감 · 효과 · 상 낱말(ground-words.ts FACT_WORDS).
 *   이 틀은 문장마다 근거 번호가 없어 입력 글 전체와 댄다. 2026-12-16~22 실제 응답(일반 공지 · 설명회)에서 잘못 걸린 것 0건.
 * - result_claim: "서울대 진학생 배출" · "수상자"처럼 실적으로 읽히는 표현 가운데 입력 글에 없는 것(look-rules.ts resultClaims — 공용 aiTextCheck 는 src/lib 복사본이라 여기서 본다)
 */
export function factGuard(
  draft: { title: string; summary: string; body: string },
  input: { data: unknown; memo: string; again: string | null },
): FactGuardHit[] {
  const src = [...allStrings(input.data), input.memo, input.again ?? ''].join('\n');
  const hits: FactGuardHit[] = [];
  const fields: { field: AiField; value: string }[] = [
    { field: 'title', value: draft.title },
    { field: 'summary', value: draft.summary },
    { field: 'body', value: draft.body },
  ];
  for (const { field, value } of fields) {
    const t = typeof value === 'string' ? value.normalize('NFC') : '';
    for (const w of unsupportedFacts(t, src)) {
      hits.push({ rule: 'unsupported_fact', field, sentence: sentenceAt(t, Math.max(0, t.indexOf(w))), match: w, why: FACT_WHY, level: 'block' });
    }
    for (const w of resultClaims(t, src)) {
      hits.push({ rule: 'result_claim', field, sentence: sentenceAt(t, Math.max(0, t.indexOf(w))), match: w, why: RESULT_CLAIM_WHY, level: 'block' });
    }
  }
  return hits;
}
const FACT_WHY = '입력 글에 없는 비용 · 장소 · 준비물 · 교통 · 마감 · 효과 · 상 이야기입니다. 입력에 있는 내용만 씁니다.';

/**
 * 추천 말 검사(개강반만): 메모 · 한 줄 설명 · 고칠 점에 대상 말이 없는데 "~하려는 학생에게 잘 맞습니다" 꼴이 나오면 알린다(unsupported_fit).
 * 막지 않는다: 메모에 적는 꼴이 끝이 없어, 막으면 메모대로 쓴 글까지 막힌다(PR 433 채점). 알리는 꼴 · 알리지 않는 꼴은 fit-words.ts 머리말.
 */
export function fitGuard(draft: { title: string; summary: string; body: string }, input: { data: unknown; memo: string; again: string | null }): FitGuardHit[] {
  const d = input.data as { template?: unknown; classes?: readonly { desc: string }[] };
  if (d.template !== 'class_open') return [];
  const src = [input.memo, againBasis(input.again ?? ''), ...(d.classes ?? []).map((c) => c.desc)].join('\n');
  return (['title', 'summary', 'body'] as const).flatMap((field) => {
    const t = draft[field].normalize('NFC');
    return unsupportedFits(t, src).map((w): FitGuardHit => ({ rule: 'unsupported_fit', field, sentence: sentenceAt(t, Math.max(0, t.indexOf(w))), match: w, why: FIT_WHY, level: 'warn' }));
  });
}

function logChecks(c: GuardResult, names: LogNames) {
  // 의심(warn)은 가리지 않은 이름일 수 있어 규칙 · 칸만 남긴다
  const hits = c.hits.slice(0, 40).map((h: GuardHit) =>
    h.level === 'warn'
      ? { rule: h.rule, field: h.field, level: h.level }
      : { rule: h.rule, field: h.field, sentence: forLog(h.sentence, 120, names), match: forLog(h.match, 40, names) },
  );
  if (!c.allowed) return { passed: c.passed, hits, hit_count: c.hits.length };
  // 허용 낱말(입시정보 1-F 기록): 낱말 · 출처 · 참고 자료 여부만
  const allowed = c.allowed.slice(0, 60).map((a: AllowedHit) => ({
    field: a.field,
    match: forLog(a.match, 40, names),
    token: forLog(a.token, 40, names),
    source: a.source,
    fromReference: a.fromReference,
  }));
  return { passed: c.passed, hits, hit_count: c.hits.length, allowed, allowed_count: c.allowed.length };
}

export async function handle(method: string, authHeader: string, readBody: () => Promise<unknown>, deps: Deps): Promise<HandlerResult> {
  if (method !== 'POST') return fail('input', 'method', { status: 405, message: 'POST 만 받습니다.' });

  // 1) 부른 사람: 로그인한 관리자만(verify_jwt 는 publishable · secret 키도 통과시키므로 함수 안에서 다시 확인 — 계획서 0-7)
  if (!authHeader.startsWith('Bearer ')) return fail('auth', 'no_token', { status: 401 });
  const userId = await deps.userId(authHeader).catch(() => null);
  if (!userId) return fail('auth', 'bad_token', { status: 401 });

  let admin: AdminRow | null;
  try {
    admin = await deps.admin(userId);
  } catch {
    deps.log('db_read_admin');
    return fail('error', 'db_read');
  }
  if (!admin || (admin.role !== 'owner' && admin.role !== 'manager')) return fail('error', 'not_admin', { message: '관리자만 쓸 수 있습니다.' });
  if (admin.is_active === false) return fail('error', 'inactive_admin', { status: 403, message: INACTIVE_ADMIN_MESSAGE });

  // 2) 동작 방식
  const config = readConfig(deps.env);
  if (config.mode === 'off') return fail('off', 'mode_off');

  // 3) 요청 검사
  const body = await readBody().catch(() => undefined);
  const parsed = parseRequest(body);
  if (!parsed.ok) return fail('input', parsed.code, { message: INPUT_MESSAGE[parsed.code] ?? FAIL_MESSAGE.input });
  const req = parsed.value;

  // 3-1) 총괄 관리자 전용 틀(입시정보): 센터 관리자는 기록 · 횟수 없이 거절
  if (OWNER_ONLY_TEMPLATES.includes(req.template) && admin.role !== 'owner') {
    return fail('error', 'owner_only', { message: OWNER_ONLY_MESSAGE });
  }

  if (!config.openTemplates.includes(req.template)) {
    return fail('off', 'template_closed', { message: '이 틀은 아직 AI 글 만들기를 열지 않았습니다. 아래에서 직접 써 주세요.' });
  }
  if (config.mode === 'live' && !config.hasKey) return fail('off', 'no_key');

  // 4) 자기 센터만: 운영실은 자기 센터 글만, 통합(null)은 원장님만
  if (admin.role === 'manager' && !managesCenter(admin, req.center_id)) {
    return fail('error', 'not_own_center', { message: '자기 센터 글에서만 쓸 수 있습니다.' });
  }

  let centerName = '통합';
  let savedChecks: unknown;
  try {
    if (req.center_id !== null) {
      const name = await deps.centerName(req.center_id);
      if (!name) return fail('input', 'unknown_center', { message: INPUT_MESSAGE.unknown_center });
      centerName = name;
    }
    if (req.post_id !== null) {
      const post = await deps.post(req.post_id);
      if (!post) return fail('input', 'unknown_post', { message: INPUT_MESSAGE.unknown_post });
      // 센터 이모저모는 글 틀이 없다(DB 제약 posts_template_check — 글 틀 코드가 아니라 AI 틀 이름): 틀 없는 글 · 분류 "센터 이모저모"만
      const sameKind = req.template === 'center_misc' ? post.template === null && post.category === CENTER_MISC_CATEGORY : post.template === req.template;
      if (post.center_id !== req.center_id || !sameKind) {
        return fail('input', 'post_mismatch', { message: INPUT_MESSAGE.post_mismatch });
      }
      savedChecks = post.photo_checks;
    }
  } catch {
    deps.log('db_read_target');
    return fail('error', 'db_read');
  }

  // 4-1) 수업 살펴보기는 사진 관문 · 자료표 · 물음이 따로라 look-handler.ts 로(계획서 Kc7Lq2Wx9Tn4Rb8 6-2)
  if (req.template === 'class_look' || req.template === 'study_note' || req.template === 'center_misc') {
    return handleLook({ req: req as AiRequest & { data: LookData }, deps, admin, userId, config, centerName, savedChecks });
  }
  // 4-2) 소식지는 근거 번호 · 물음 · 카드 칸 응답이 따로라 newsletter-handler.ts 로(원장님 결정 2026-12-22)
  if (req.template === 'newsletter') {
    return handleNewsletter({ req: req as AiRequest & { data: NewsletterData }, deps, admin, userId, config, centerName });
  }

  // 5) 가리기 · 학교 이름
  const m = maskRequest(req, centerName);
  // 5-1) 답 없는 사람 이름 의심이 남으면 AI 를 부르지 않는다(기록 · 횟수 없음). 화면을 거치지 않은 요청도 여기서 멈춘다
  if (m.suspects.length) {
    deps.log('name_confirm');
    const r = fail('confirm', 'name_confirm', { masked: m.masked });
    return { ...r, body: { ...r.body, suspects: m.suspects } };
  }
  const logNames: LogNames = { names: m.names, asked: m.asked };
  let schools: string[] = [];
  try {
    schools = await deps.schoolNames();
  } catch {
    // 학교 이름을 못 읽어도 사전 규칙(학교 · 과학고 …)은 그대로 건다. 기록에 남긴다.
    deps.log('db_read_schools');
  }

  // 6) 기록 시작(상한 · 잠금은 DB 함수가)
  // 답 낱말은 남기지 않고 건수만(PR #89 4차)
  const inputMasked = m.asked.length || m.notNames.length ? { ...m.data, name_answers: { names: m.asked.length, not_names: m.notNames.length } } : m.data;
  if (jsonBytes(inputMasked) > INPUT_LOG_MAX_BYTES) {
    deps.log('input_too_long');
    return fail('input', 'input_too_long', { masked: m.masked, message: INPUT_MESSAGE.input_too_long });
  }
  const { data: begun, error: beginError } = await deps
    .begin({
      p_user_id: userId,
      p_user_role: admin.role,
      p_center_id: req.center_id,
      p_post_id: req.post_id,
      p_template: req.template,
      p_model: MODEL,
      p_thinking_level: config.thinkingLevel,
      p_prompt_version: PROMPT_VERSION,
      p_mode: config.mode,
      p_input_masked: inputMasked,
      p_memo_masked: m.memo,
      p_again_reason: m.again,
      p_masked_count: m.masked,
    })
    .catch(() => ({ data: null, error: { code: 'network', message: '' } as DbError }));
  if (beginError || !begun || typeof begun.run_id !== 'number') {
    const f = beginError ? beginFailure(beginError) : { reason: 'error' as const, code: 'db_begin' };
    deps.log(`begin_${f.code}`);
    const message =
      f.code === 'ai_limit_post' ? POST_LIMIT_MESSAGE : f.reason === 'input' ? (INPUT_MESSAGE[f.code] ?? FAIL_MESSAGE.input) : undefined;
    return fail(f.reason, f.code, { masked: m.masked, message, tries_left: f.code === 'ai_limit_post' ? 0 : null });
  }
  const runId = begun.run_id;
  const triesLeft = typeof begun.tries_left === 'number' ? begun.tries_left : null;
  const started = deps.now();

  const finish = async (args: Omit<FinishArgs, 'p_run_id' | 'p_latency_ms'>) => {
    const { error } = await deps
      .finish({ ...args, p_run_id: runId, p_latency_ms: Math.max(0, Math.round(deps.now() - started)) })
      .catch(() => ({ error: { code: 'network', message: '' } as DbError }));
    // 문장은 이미 만들어졌으므로 응답은 바꾸지 않는다. 줄은 started 로 남는다(횟수에는 이미 셈).
    if (error) deps.log(`finish_${finishFailureCode(error)}`);
  };

  // 7) 제미나이(가짜 또는 실제)
  let result: GeminiResult;
  try {
    result = await callGemini({
      fetch: config.mode === 'fake' ? fakeFetch : deps.fetch,
      url: GEMINI_ENDPOINT(MODEL),
      fallback: fallbackTarget(MODEL, GEMINI_ENDPOINT),
      skipPrimary: skipPrimary(deps.env),
      apiKey: config.mode === 'fake' ? '' : (deps.env.GEMINI_API_KEY ?? '').trim(),
      body: geminiRequestBody(m, config.thinkingLevel),
      now: deps.now,
      sleep: deps.sleep,
      deadlineMs: deps.deadlineMs,
      shape: m.data.template === 'admission_info' ? 'sections' : 'paragraphs',
    });
  } catch {
    result = { ok: false as const, failure: { reason: 'error' as const, code: 'internal' }, status: null, usage: null, attempts: 0 };
  }
  // 2순위를 불렀으면 기록 checks 에 남기고(ai_runs.model 은 시작할 때 적은 1순위 그대로), 응답 model 은 답한 모델
  const used = result.fallback;
  const logged = (checks: unknown) => withFallback(checks, { fallback: used });
  // 시험 스위치로 넘어갔을 때만 응답에도 같은 표시를 더한다(평소에는 응답 그대로)
  const reply = (r: HandlerResult) => withTrial(r, { fallback: used });
  const model = used?.model ?? MODEL;
  const usage: Usage = result.usage ?? { prompt: null, output: null, thought: null };
  const tokens = { p_tokens_prompt: usage.prompt, p_tokens_output: usage.output, p_tokens_thought: usage.thought };

  if (!result.ok) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: result.failure.code, p_http_status: result.status, ...tokens });
    deps.log(`ai_${result.failure.code}`);
    return reply(fail(result.failure.reason, result.failure.code, { run_id: runId, tries_left: triesLeft, masked: m.masked }));
  }

  // 8) 기계 검사(원칙 1 + 금지 문구 + 개인정보 모양 + 보이지 않는 글자 + 본사 실적 + 길이)
  const admission = m.data.template === 'admission_info';
  const sections = result.draft.sections;
  const draft = { title: result.draft.title, summary: result.draft.summary, body: joinBody(result.draft), ...(sections ? { sections } : {}) };
  const ctx: AiGuardContext = { knownNames: [...m.names, ...m.asked], notNames: m.notNames, schoolNames: schools };
  if (admission) {
    // 입시정보: 입력 값 허용 · 일반어 · 틀 길이(입시정보 계획서 1-B · 1-E). sections 를 그대로 넘긴다(body 의 ## 은 검사하지 않음)
    ctx.allowTerms = admissionAllowTerms(m);
    ctx.allowGeneric = true;
    ctx.limits = AI_LIMITS_FOR('admission_info');
    // 학사 낱말(개강 · 방학 …)은 term_word — 입력 칸 · 메모에 있으면 허용(계획서 Mf8Qz3Lk6Rt2Wn9 C4)
    ctx.allowTermWords = true;
  } else if (m.data.template === 'class_open') {
    // 학급개설안내: 메모 · 반 설명에 있는 학사 낱말만 허용(숫자 · 학년 · 학교는 그대로 막음 — classOpenAllowTerms).
    // 입력에 학사 낱말이 없으면 allowTerms 를 주지 않는다(응답 · 기록에 allowed 가 생기지 않게 — 지금 모양 그대로)
    ctx.allowTermWords = true;
    const terms = classOpenAllowTerms(m);
    if (terms.length) ctx.allowTerms = terms;
  } else if (m.data.template === 'general_notice' || m.data.template === 'event_notice') {
    // 일반 공지 · 설명회: 메모 · 다루는 내용에 사람이 쓴 학사 낱말 · 때 말("겨울방학 동안", "지난 학기")은 허용(실제 시험 12-23 G1 · L1).
    // 숫자 · 학년 · 학교와 입력에 없는 때 말은 그대로 막는다. 입력에 글이 없으면 allowTerms 를 주지 않는다(지금 모양 그대로)
    ctx.allowTermWords = true;
    const terms = noticeAllowTerms(m);
    if (terms.length) {
      ctx.allowTerms = terms;
      ctx.allowInputDates = true;
      // 메모에 적힌 장소 · 순서 말("3층 대강의실" · "두 번째 방")은 그대로(자료로 만들기 F14 와 같은 규칙 — prompt NOTICE_PLACE_RULE)
      ctx.allowInputNumbers = true;
    }
  }
  const guarded = aiTextCheck(draft, ctx);
  // 8-1) 말투 검사: 걸림은 hits 에 더해 불합격, 경고는 tone_warns 로만(이름 의심 warns · 기록 p_checks 와 섞지 않음)
  const tone = toneGuard(draft);
  // 8-2) 사실 검사(입시정보 뺌): 입력에 없는 사실 주장 · 실적 표현은 불합격
  const facts = admission ? [] : factGuard(draft, m);
  // 8-3) 추천 말 검사(개강반만): 입력에 없는 "~학생에게 잘 맞습니다"는 막지 않고 tone_warns 로 알린다
  const warns = [...tone.warns, ...fitGuard(draft, m)];
  const blocks = [...tone.blocks, ...facts];
  const checks: GuardResult = blocks.length ? { ...guarded, passed: false, hits: [...guarded.hits, ...blocks] } : guarded;
  const toneOut = warns.length ? { tone_warns: warns } : {};
  const allowedOut = checks.allowed ? { allowed: checks.allowed } : {};
  await finish({
    p_outcome: checks.passed ? 'passed' : 'rejected',
    p_output_masked: logOutput(result.draft, logNames),
    p_checks: logged(logChecks(checks, logNames)),
    p_error_code: null,
    p_http_status: result.status,
    ...tokens,
  });

  if (checks.passed) {
    return reply({
      status: 200,
      body: { ok: true, run_id: runId, ...draft, checks, ...allowedOut, ...toneOut, tries_left: triesLeft, masked: m.masked, mode: config.mode, model, suspects: m.suspects },
    });
  }
  return reply({
    status: 200,
    body: {
      ok: false,
      reason: 'rejected',
      run_id: runId,
      draft,
      hits: checks.hits.filter((h) => h.level === 'block'),
      warns: checks.hits.filter((h) => h.level === 'warn'),
      ...allowedOut,
      ...toneOut,
      tries_left: triesLeft,
      masked: m.masked,
      mode: config.mode,
      model,
      suspects: m.suspects,
    },
  });
}
