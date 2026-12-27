/**
 * AI 문장 만들기 호출부(글 자동화 7단계 W4, 계획서 Ai7Nq4Wd9Kx2Lm6 1-B · 1-F) — 서버 함수 supabase/functions/ai-write 를 부르고 응답을 화면 결과로 나눈다.
 *
 * - 함수는 문장(제목 · 요약 한 줄 · 안내 문장)만 돌려주고 글을 저장하지 않는다. 저장은 지금 화면 길 그대로(screens/write.ts).
 * - AI 에게 사실 값을 보내지 않는다(계획서 1-B 4): 학급개설안내는 반마다 과목 · 한 줄 설명만, 설명회·간담회는 종류 · 다루는 내용만.
 *   반 이름 · 학년 · 요일 · 시간 · 개강일 · 일시 · 장소 · 대상 · 정원은 운영실이 넣은 그대로 표 · 일정 상자가 그린다.
 * - 메모 · 한 줄 설명은 보내기 전에 화면에서도 가린다(../ai-guard.ts maskInput — 전화 · 이메일 · 주민번호 · 학생 이름 후보). 서버도 다시 가린다.
 * - 성공 응답도 화면에서 한 번 더 검사한다(aiTextCheck — 서버와 같은 규칙). 화면 검사에 걸리면 "자동 검사에 걸림"으로 보인다.
 * - 프롬프트(지시 글)는 이 파일 · 화면 코드에 없다. 서버 함수에만 있다(check 규칙 ai-prompt-marker).
 * - 화면 문구는 이 파일의 표 한 곳(FAIL_TEXT · failText)에서만 나온다. 서버 응답의 message 는 운영실 화면에 쓰지 않고 원장님 줄에 "서버 설명"으로만 보인다.
 *   문구는 계획서 1-F 표 그대로, 표에 없는 경우(input · error)와 원장님 줄은 이 파일이 정했고, auth · 글 1건 횟수(ai_limit_post)는 서버 문구와 같은 글자를 썼다.
 *
 * 요청 · 응답 모양(서버 함수 supabase/functions/ai-write/handler.ts 머리말 — PR #83. 계획서 1-B 에 code · masked · mode · 실패의 tries_left · reason auth 가 더해짐)
 *   요청 { template, center_id, post_id|null, data, memo, again_reason?, screen_masked?, name_answers? }
 *   성공 { ok: true, run_id, title, summary, body, checks: { passed: true, hits: [] }, tries_left, masked, mode }
 *   불합격 { ok: false, reason: 'rejected', run_id, draft: {title, summary, body}, hits: [{rule, field, sentence, match, why, level}], warns, tries_left, masked, mode }
 *   level 'warn'(사람 이름 의심 person_name_suspect)은 막지 않는다(PR #89 3차 새 문제 1): 걸린 곳 · 기록(savedHits) · 남음 검사(leftoverHits)는
 *   level 'block' 만 세고, 의심은 결과의 warns 로 나눠 보인다. 서버 응답에 level 이 없으면 막는 걸림으로 읽는다(모르면 막음).
 *   확인 필요 { ok: false, reason: 'confirm', code: 'name_confirm', message, suspects } — 답 없는 사람 이름 의심(PR #89 4차). 물은 뒤 name_answers 를 붙여 다시 보낸다.
 *   말투(docs/19 — ../tone.ts): 서버 · 화면 모두 aiTextCheck 뒤 toneGuard 를 건다. 해요체(haeyo) · 금지 부탁 어미(request_ending) · 과장 낱말(exaggeration)은
 *   막는 걸림(hits · base)이고, 말투 경고(toneCheck warn)는 결과의 toneWarns 로만 나눠 둔다(서버 응답 tone_warns 와 합침).
 *   사람 이름 물음(warns · asks · warnsAll)은 rule 'person_name_suspect' 만 다룬다 — 말투 경고가 이름 물음 상자로 가지 않게.
 * - 사람 이름 의심은 보내기 전에 화면에서 묻는다(아래 "사람 이름 물음" — docs/07 "이름 검사 방침"). AI 가 쓴 문장의 의심도 같은 물음으로 답한다(applyAnswers).
 *   실패 { ok: false, reason: 'off'|'key'|'billing'|'limit_ours'|'limit_google'|'timeout'|'blocked'|'input'|'auth'|'error', code, message, run_id|null, tries_left, masked }
 *   tries_left 는 저장 전 글(post_id null)이면 null — 그때 화면은 이 화면에서 센 횟수(AI_TRIES 에서 뺌)를 쓴다.
 *   서버는 HTTP 200(로그인 실패만 401)으로 답한다. 오류 상태의 본문도 같은 모양이면 같게 읽는다. 함수가 없으면(404) off, 504 · 546 은 timeout.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { heldText, sendAi } from './ai-gate.ts';
import {
  AI_INPUT_LIMITS,
  AI_LIMITS_FOR,
  FIELD_LABEL,
  RULE_LABEL,
  aiTextCheck,
  maskInput,
  personNameCore,
  termWordText,
  type AiDraft,
  type AiField,
  type AiGuardContext,
  type AiRule,
  type AllowSource,
} from '../ai-guard.ts';
import { findBanned } from '../content-rules.ts';
import { TONE_RULE_LABEL, findExaggeration, stripToneHidden, toneCheck, type ToneRule } from '../tone.ts';
import { NOTE_RULE_LABEL, type NoteRule } from './note-rules.ts';
import type { TemplateCode } from '../post-template';
import {
  NAME_SLOT,
  plainWhy,
  readAllowed,
  runId,
  runIdsText,
  type AdmissionAiData,
  type AiData,
  type AiRequest,
  type AiRequestTemplate,
  type AllowedItem,
  type SavedHit,
} from './ai-sources.ts';

// 원본 기록 · 걸린 문장 남음 검사는 작은 모듈(./ai-sources.ts — 확인 화면이 검사 모듈을 받지 않게). 글 만들기 화면은 여기서 함께 가져간다.
export * from './ai-sources.ts';

export const AI_FUNCTION = 'ai-write';

/**
 * AI 를 붙인 틀(계획서 1-A · 1-H: 학급개설안내 먼저, 설명회·간담회는 학급개설안내 합격 뒤 A6 에서 연다).
 * 설명회·간담회·행사(event_notice)는 관리자 점검 1220 (가) 2 에서 화면을 열었다 — 종류 · 다루는 내용 · 더 전할 말만 보내고(일시 · 장소 · 대상 · 정원은
 * 보내지 않음, 서버 request.ts 도 버린다) 일정 상자가 그 값을 그린다. 서버는 비밀 값 AI_WRITE_TEMPLATES 에 event_notice 를 넣어야 열린다(그 전에는 '꺼짐' — 직접 쓰기).
 * 입시정보(admission_info, 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-I W-E)는 원장님 통합 글만 — 운영실 진입은 글 만들기 화면 · 틀 고르기 · 서버(owner_only)가 막는다.
 * 일반 공지(general_notice — 원장님 요구 2026-12-16)는 메모 한 덩어리(무엇을 · 언제 · 누구에게)만 보내 제목 · 요약 · 본문을 받는다. 날짜 · 시간 · 장소 칸 값은 보내지 않고
 * 글 맨 위 알림 상자가 그린다. 서버는 비밀 값 AI_WRITE_TEMPLATES 에 general_notice 를 넣어야 열린다(그 전에는 닫힘 — 직접 쓰기).
 * 센터 이모저모는 글 틀이 없어 여기 없다(사진 길 ./ai-look.ts CENTER_MISC — 화면 틀 고르기의 [센터 이모저모] 카드).
 */
export const AI_TEMPLATES: readonly TemplateCode[] = ['class_open', 'event_notice', 'admission_info', 'class_look', 'study_note', 'general_notice'];
export const aiTemplate = (t: TemplateCode | null | undefined): boolean => t !== null && t !== undefined && AI_TEMPLATES.includes(t);

/** 글 하나에 사람이 [다시 만들기]까지 누를 수 있는 횟수(계획서 1-0). 서버가 tries_left 를 주면 그것을 따른다. */
export const AI_TRIES = 3;

/** 화면이 기다리는 시간: 서버는 AI 를 110초에서 멈추고 Supabase 는 요청 대기 150초에 끊는다(계획서 1-B · 0-7). 그보다 조금 길게. */
export const AI_WAIT_MS = 150_000;

export type AiFailReason = 'off' | 'key' | 'billing' | 'limit_ours' | 'limit_google' | 'timeout' | 'blocked' | 'input' | 'auth' | 'error';
const FAIL_REASONS: readonly AiFailReason[] = ['off', 'key', 'billing', 'limit_ours', 'limit_google', 'timeout', 'blocked', 'input', 'auth', 'error'];

export interface AiHitView {
  rule: AiRule | string;
  field: AiField | string;
  sentence: string;
  match: string;
  why: string;
  /** block = 막는 걸림, warn = 의심(알림만) */
  level: 'block' | 'warn';
}

/**
 * passed · rejected 공통: warns = 답하지 않은 의심(알림 · 물음), base = 답과 상관없는 막는 걸림, asks = 답과 상관없는 의심 물음(낱말마다 하나),
 * warnsAll = 답과 상관없는 의심 걸림 전부. 답을 바꾸면 applyAnswers 가 base · asks · warnsAll 로 다시 계산한다.
 */
interface AiDrafted {
  run_id: number | null;
  draft: AiDraft;
  tries_left: number | null;
  mode?: string;
  warns: AiHitView[];
  base: AiHitView[];
  asks: AskItem[];
  warnsAll: AiHitView[];
  /** 말투 경고(toneCheck level 'warn' — 막지 않음). 사람 이름 물음(warns · asks)과 섞지 않는다 */
  toneWarns: AiHitView[];
  /**
   * 입시정보: 입력 값으로 허용한 낱말(화면 재검사 결과 — 확인 상자 1-F). 화면 검사가 허용을 쓰지 않는 틀은 서버 응답 allowed(없으면 빈 목록).
   */
  allowed: AllowedItem[];
  /** 화면 재검사 문맥(입시정보: 틀 · 허용 낱말 묶음). applyAnswers 가 같은 문맥으로 다시 검사한다 */
  check?: AiCheckOptions;
}

/** 화면 재검사 문맥: 입시정보(admission_info)는 서버와 같은 allowTerms · allowGeneric · 틀 길이로 검사한다(handler.ts 8) */
export interface AiCheckOptions {
  template?: AiRequestTemplate | TemplateCode | null;
  allowTerms?: readonly AllowSource[];
}

export type AiResult =
  | ({ kind: 'passed' } & AiDrafted)
  | ({ kind: 'rejected'; hits: AiHitView[]; by: 'server' | 'screen' } & AiDrafted)
  /** 서버가 답 없는 사람 이름 의심을 찾아 AI 를 부르지 않음(횟수를 쓰지 않음) — asks 를 물은 뒤 다시 보낸다 */
  | { kind: 'confirm'; asks: AskItem[]; message: string }
  | { kind: 'failed'; reason: AiFailReason; message: string; run_id: number | null; status: number | null; code?: string; tries_left?: number | null };
/** 서버가 끝까지 처리한 결과(확인 필요가 아닌 것) */
export type AiDone = Exclude<AiResult, { kind: 'confirm' }>;

// ── 화면 문구 ───────────────────────────────────────────

/** 실패 때 운영실에게 보이는 말(계획서 1-F 표 그대로. input · error 는 표에 없어 새로 씀) */
export const FAIL_TEXT: Readonly<Record<AiFailReason, string>> = {
  off: '지금은 AI 글 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  key: '지금은 AI 글 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  billing: '지금은 AI 글 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  // 하루 = 한국 시간 0시부터(supabase/ai-write.sql ai_day_start)
  limit_ours: '오늘 만들기 횟수를 다 썼습니다. 밤 12시가 지나면 다시 쓸 수 있습니다. 지금은 직접 써 주세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르거나 직접 써 주세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르거나 직접 써 주세요.',
  blocked: '메모에 개인정보로 보이는 내용이 있어 만들지 못했습니다. 메모를 고치거나 직접 써 주세요.',
  input: '넣은 내용에 맞지 않는 곳이 있어 만들지 못했습니다. 메모와 주요 정보를 확인하거나 직접 써 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  // 실패 칸 제목(AI_TEXT.failTitle "글을 만들지 못했습니다")을 되풀이하지 않고 까닭부터(방문자 점검 1220 나-1 — 끊김 · HTTP 오류 · 응답 모양 다름이 모두 이 칸).
  // 서버 FAIL_MESSAGE.error(supabase/functions/ai-write/errors.ts)는 참고용이라 화면에 나오지 않는다
  error: '연결이 끊겼거나 서버 오류로 멈췄습니다. 다시 누르거나 직접 써 주세요.',
};

/** 원장님에게 더 보이는 줄(계획서 1-F 오른쪽 칸. 표에 숫자가 있는 칸은 서버 설명 message 로 보인다) */
export const OWNER_HINT: Readonly<Record<AiFailReason, string>> = {
  off: 'AI 가 꺼져 있습니다(설정).',
  key: 'AI Studio 에서 키 상태를 확인하세요.',
  billing: '구글 결제(Prepay 잔액 · 결제 연결)를 확인하세요.',
  limit_ours: '우리 사용 횟수 상한에 걸렸습니다.',
  limit_google: '구글 쪽 한도(429)에 걸렸습니다.',
  timeout: '응답 시간을 넘겼습니다.',
  blocked: '구글이 안전 · 개인정보 이유로 막았습니다.',
  input: '서버 입력 검사에 걸렸습니다.',
  auth: '로그인 확인에 실패했습니다(401).',
  error: '그 밖의 오류입니다.',
};

/** 글 1건당 [다시 만들기] 횟수를 다 썼을 때(서버 code ai_limit_post — 사람 · 센터 · 전체 하루 상한과 다른 말, 서버 문구와 같은 글자) */
export const POST_LIMIT_TEXT = '이 글의 만들기 횟수를 다 썼습니다. 아래 글을 직접 고쳐 쓰거나 새로 써 주세요.';

/** 실패 때 운영실에게 보이는 말 — 화면 문구는 이 함수 한 곳에서 나온다 */
export function failText(r: { reason: AiFailReason; code?: string }): string {
  if (r.reason === 'limit_ours' && r.code === 'ai_limit_post') return POST_LIMIT_TEXT;
  const held = heldText(r.code);
  if (held) return held;
  return FAIL_TEXT[r.reason];
}

/** 원장님 줄의 확인할 곳(틀을 서버에서 아직 열지 않음은 꺼짐과 따로) */
export function ownerHint(r: { reason: AiFailReason; code?: string }): string {
  if (r.reason === 'off' && r.code === 'template_closed') return '이 틀은 서버에서 아직 열지 않았습니다.';
  if (r.code === 'owner_only') return '입시정보 AI 글 만들기는 총괄 관리자 계정만 쓸 수 있습니다.';
  if (r.code === 'admission_hub_only') return '입시정보는 통합 글(센터 없음)로만 보낼 수 있습니다.';
  if (r.code === 'reference_too_long' || r.code === 'input_too_long') return '참고 자료 · 메모가 서버 상한을 넘었습니다. 줄여서 다시 보내세요.';
  return OWNER_HINT[r.reason];
}

/** 이 실패 뒤에도 [AI 로 글 만들기]를 다시 누를 수 있나(꺼짐 · 키 · 결제 · 우리 상한은 지금 다시 눌러도 같다) */
export const canRetry = (reason: AiFailReason): boolean => reason !== 'auth' && (reason === 'limit_google' || reason === 'timeout' || reason === 'blocked' || reason === 'input' || reason === 'error');

/**
 * 다섯 흐름(개강반 · 입시정보 · 수업 살펴보기 · 설명회 · 학습노트) 만들기 걸음에서 같은 말(관리자 점검 ai-side-1221 K2 · G1 · G3 · G4).
 * AI 없이 쓰는 단추는 어느 상황(처음 · 고장 · 닫힘 · 걸림)이든 이 이름 하나이고 [AI 로 글 만들기] 아래에 둔다.
 * 걸림 화면의 "AI 글을 넣고 고치기"는 결과가 드러나는 다른 이름(fix)이다.
 */
export const MAKE_TEXT = {
  memoLabel: 'AI 에게 전할 말',
  direct: 'AI 글 없이 직접 쓰기',
  directHelp: 'AI 없이 쓰려면 [AI 글 없이 직접 쓰기]를 누르세요. 주요 정보의 본문 칸으로 갑니다.',
  /** AI 글이 나왔는데 [이 글 쓰기]를 누르지 않고 [다음]을 누름 */
  unusedAsk: 'AI 가 쓴 글을 아직 넣지 않았습니다. 넣으려면 [이 글 쓰기]를 누르세요. 넣지 않고 지금 칸의 글로 가려면 [다음]을 한 번 더 누르세요.',
  /** AI 를 기다리는 동안(늦으면 2분 넘게 — AI_WAIT_MS): 기다리지 않고 직접 쓰는 길 */
  noWait: '기다리지 않고 직접 쓰기',
  noWaitHelp: '기다리는 동안 직접 써도 됩니다. AI 글이 오면 만들기 걸음에서 볼 수 있습니다.',
  arrived: 'AI 응답이 왔습니다. 만들기 걸음에서 볼 수 있습니다.',
  /** AI 에게 적어 둔 글(전할 말 · 참고할 글)을 본문으로 옮기는 상자 — 그 글은 저장되지 않는다 */
  carry: (chars: number) => `AI 에게 주려고 적어 둔 글 ${chars.toLocaleString('en-US')}자가 있습니다. 이 글은 저장되지 않으니, 쓰려면 본문으로 옮겨 주세요.`,
  carryOff: (chars: number) => `위 칸에 적은 글 ${chars.toLocaleString('en-US')}자는 방문자에게 보이지 않고 저장되지도 않습니다. 쓰려면 본문으로 옮겨 주세요.`,
  carryBtn: '적어 둔 글을 본문에 넣기',
  carried: '적어 둔 글을 본문 끝에 넣었습니다. 방문자에게 보일 글로 고쳐 주세요.',
  fix: 'AI 글을 고쳐 쓰기',
  passed: '자동 검사를 통과했습니다.',
  /** 총괄 관리자에게만 보이는 접힌 상자 머리(실패 — 코드 · 서버 설명 · 기록 번호) */
  ownerFail: '자세한 오류 정보',
  /** 같은 상자(통과 · 걸림 — 기록 번호 · 동작 방식) */
  ownerRun: '자세한 기록 정보',
  /** 수업 살펴보기 미리보기: [참고] 확인 전 아래 [다음] 바로 위 줄(관리자 점검 ai-side-1221 G5) */
  conceptWait: '[참고]를 읽고 "읽었고 맞습니다"를 눌러야 다음 걸음으로 갑니다. [다음]을 누르면 확인 칸으로 갑니다.',
  /** 총괄 관리자의 새 공지 · 설명회: 센터는 기본값 없이 고른다(통합도 고르는 보기 — 원장 결정 2026-12-21) */
  centerPick: '센터를 고르세요. 5개 센터 모두에 올리려면 "통합 (5개 센터 전체)"을 고르세요.',
  /** 넣은 AI 글 되돌리기(한 번 — 관리자 점검 ai-side-1221 G10) */
  undo: 'AI 글 넣기 전으로 되돌리기',
  /** more: 틀마다 더 되돌리는 것(수업 살펴보기 " · [참고] · AI 가 고른 대표 사진", 사진으로 쓰는 다른 틀 " · AI 가 고른 대표 사진") — 그 틀에서만 보인다(1221b G3) */
  undoHelp: (more = '') => `[이 글 쓰기]가 넣은 제목 · 요약 · 본문${more}만 한 번 되돌립니다. 그 뒤 다른 칸에서 고친 값 · 사진은 그대로입니다.`,
  /**
   * 되돌리기 확인 창 — 실제로 되돌리는 것만 적는다(초안 보고 알려진 한계): concept 수업 살펴보기 [참고] 칸도 되돌림,
   * cover AI 가 고른 대표 사진이 아직 대표라 넣기 전 대표로 돌림(사람이 [대표로]로 바꿨으면 false — 대표는 그대로). 둘 다 아니면 예전 한 줄 그대로
   */
  undoAsk: (concept = false, cover = false) =>
    `AI 글을 넣기 전의 제목 · 요약 · 본문${concept ? ' · [참고]로' : '으로'} 되돌릴까요?${cover ? ' AI 가 고른 대표 사진도 넣기 전으로 돌아갑니다.' : ''} ${concept ? '이 칸들' : '제목 · 요약 · 본문'}에서 고친 내용은 사라지고, 다른 칸에서 고친 값 · 사진은 그대로입니다.`,
  undone: 'AI 글을 넣기 전으로 되돌렸습니다.',
} as const;

export const AI_TEXT = {
  section: 'AI 로 글 만들기',
  intro: 'AI 는 제목 · 요약 한 줄 · 안내 문장만 씁니다. 반 이름 · 학년 · 요일 · 시간 · 개강일은 AI 에게 보내지 않고, 넣은 그대로 반 표가 보여 줍니다.',
  /** 설명회·간담회·행사 만들기 걸음 안내(관리자 점검 1220 (가) 2) — 일정 칸 값은 AI 에게 보내지 않는다 */
  eventIntro: 'AI 는 제목 · 요약 한 줄 · 안내 문장만 씁니다. 일시 · 장소 · 대상 · 정원은 AI 에게 보내지 않고, 넣은 그대로 일정 상자가 보여 줍니다. AI 에게는 종류 · 다루는 내용 · AI 에게 전할 말만 보냅니다.',
  /** 일반 공지 만들기 걸음 안내(원장님 요구 2026-12-16 — 메모 한 덩어리만) */
  generalIntro: 'AI 에게 전할 말에 무엇을 · 언제 · 누구에게 알리는지 한 덩어리로 적으면 AI 가 제목 · 요약 한 줄 · 본문을 씁니다. 날짜 · 시간 · 장소는 AI 가 글에 쓰지 않습니다. 주요 정보 칸에 넣으면 글 맨 위 "알림 한눈에" 상자에 보입니다.',
  /** 일반 공지: 메모가 비었을 때(서버 general_no_memo 와 같은 뜻 — 부르지 않고 칸으로 초점) */
  generalNoMemo: '무엇을 · 언제 · 누구에게 알리는지 AI 에게 전할 말에 적어 주세요.',
  /** 일반 공지 본문 칸: 비워도 만들기 걸음으로 간다(확인 요청 · 공개 때는 필수) */
  generalBodyEmpty: '비워 두면 다음 걸음에서 AI 로 만들 수 있습니다.',
  memoLabel: MAKE_TEXT.memoLabel,
  memoHelp: `AI 가 참고하는 메모입니다. ${AI_INPUT_LIMITS.memo}자까지. 학생 이름 · 전화번호는 적지 마세요. 이 메모는 이 기기에 자동 보관하지 않습니다.`,
  masked: (n: number) => `전화번호 · 이메일 · 학생 이름으로 보이는 곳 ${n}곳은 가려서 보냅니다.`,
  make: 'AI 로 글 만들기',
  again: (left: number) => `고칠 점 적고 다시 만들기(남은 ${left}번)`,
  againLabel: '고칠 점',
  againHelp: `다시 만들 때 AI 가 참고합니다. ${AI_INPUT_LIMITS.againReason}자까지.`,
  busy: '글을 만드는 중입니다(최대 2분)',
  tries: (left: number) => `이 글에서 남은 횟수 ${left}번`,
  resultTitle: 'AI 가 쓴 글',
  failTitle: '글을 만들지 못했습니다',
  passed: MAKE_TEXT.passed,
  rejected: (n: number) => `자동 검사에 걸린 곳 ${n}건`,
  rejectedHelp: '걸린 문장과 이유를 보고 고칠 점을 적어 다시 만들거나, [AI 글을 고쳐 쓰기]로 직접 고치세요.',
  warns: (n: number) => `사람 이름일 수 있는 곳 ${n}건 — 이름인지 답해 주세요`,
  /** 말투 경고(docs/19 — toneCheck warn) 노란 표시 머리줄. 참고용이라 [이 글 쓰기] · 공개를 막지 않는다 */
  toneWarns: (n: number) => `말투 참고 ${n}곳 — 고치면 더 자연스럽습니다(쓰기 · 공개는 막지 않습니다)`,
  /** 말투 말고 확인할 것(메모에 없는 추천 말)이 섞였을 때의 머리줄 */
  checkWarns: (n: number) => `확인할 곳 ${n}곳 — 쓰기 · 공개는 막지 않습니다`,
  askTitle: '사람 이름인지 확인해 주세요',
  askHelp: '아래 낱말이 사람 이름이면 가린 뒤 보냅니다. 이름이 아니면 그대로 보냅니다. 모두 답해야 보냅니다.',
  askLeft: (n: number) => `답하지 않은 낱말 ${n}개`,
  askDone: '모두 답했습니다. [AI 로 글 만들기]를 누르면 보냅니다.',
  askYes: '이름입니다 · 가리고 보냅니다',
  askNo: '이름이 아닙니다',
  askedYes: '답: 이름 — 가려서 보냅니다',
  askedNo: '답: 이름 아님 — 그대로 보냅니다',
  askChange: '답 바꾸기',
  /** 물을 낱말이 많을 때(명단) — 가리는 쪽만 한 번에 답한다. "모두 아님"은 두지 않는다 */
  askAllYes: (n: number) => `남은 ${n}개 모두 이름입니다 · 가립니다`,
  askWhere: (field: string) => `${field}에서 찾음`,
  askServer: '서버가 사람 이름일 수 있는 낱말을 더 찾았습니다. 답한 뒤 다시 눌러 주세요.',
  outAskTitle: '사람 이름인지 확인해 주세요(AI 가 쓴 글)',
  outAskHelp: '이름이면 그 문장은 쓸 수 없어 걸림으로 바뀝니다. 이름이 아니면 알림이 사라집니다.',
  outYes: '이름입니다',
  outAskedYes: '답: 이름 — 이 문장은 걸림입니다',
  outAskedNo: '답: 이름 아님',
  outAskFirst: '사람 이름인지 먼저 답해 주세요.',
  /** 보내기 전 물음에 다 답하기 전에 [AI 로 글 만들기]를 눌렀을 때 상자 위에 보이는 줄 */
  askFirst: '사람 이름인지 먼저 답해 주세요.',
  finalFail: '자동 검사를 3번 통과하지 못했습니다. [AI 글을 고쳐 쓰기]로 아래 글을 고치거나 [AI 글 없이 직접 쓰기]로 새로 써 주세요.',
  use: '이 글 쓰기',
  fixDraft: MAKE_TEXT.fix,
  direct: MAKE_TEXT.direct,
  useHelp: '[이 글 쓰기]를 누르면 제목 · 요약 · 본문 칸에 넣고 미리보기로 갑니다. 미리보기에서 고칠 수 있습니다.',
  ownerOnly: '총괄 관리자에게만 보임',
  serverSays: (m: string) => `서버 설명: ${m}`,
  code: (c: string) => `코드: ${c}`,
  mode: (m: string) => `동작 방식: ${m}`,
  runIds: runIdsText,
  // 관리자 점검 1219 C-3: 칸은 (필수)로 보이고(임시저장 · 미리보기에 제목이 있어야 함), 비운 채 [다음]을 누르는 AI 길을 함께 적는다
  // 관리자 점검 ai-side-1221 G8: "(필수)"와 "비워 둔 채"가 어긋나 보이지 않게 — 꼭 있어야 하는 칸이고, AI 로 만들면 그때 채운다
  // 제목 칸에만 붙는 말 — 다른 필수 칸(수업 살펴보기 "어떤 수업이었나요?" 등)까지 비워도 된다고 읽히지 않게 "제목은"으로 시작(최종 걸어 보기 1222 E3)
  titleHelp: '제목은 꼭 있어야 하는 칸이지만 AI 로 만들면 지금은 비워 두어도 됩니다. 다음 걸음에서 AI 가 제목을 채웁니다. 임시저장하려면 먼저 넣으세요.',
  /** 본문을 이미 쓴 글(만들기 걸음을 건너뜀) */
  titleNow: '본문을 이미 썼으므로 제목도 넣어야 다음으로 갑니다.',
  /** 설명회·간담회·행사 제목 칸: 일정에도 같은 제목 + AI 길 */
  eventTitleHelp: '안내 글과 일정에 같은 제목이 쓰입니다. 꼭 있어야 하는 칸이지만 AI 로 만들면 지금은 비워 두어도 됩니다. 다음 걸음에서 AI 가 채웁니다.',
  /** 설명회·간담회·행사 본문 칸 — 비워도 만들기 걸음으로 간다(확인 요청 · 공개 때는 필수) */
  eventBodyEmpty: '비워 두면 다음 걸음에서 AI 로 만들 수 있습니다.',
  replaceAsk: '지금 제목 · 요약 · 본문 칸의 글을 AI 가 쓴 글로 바꿀까요?',
  sourcesFailedRequest: (e: string) => `AI 가 쓴 글 기록을 저장하지 못해 확인 요청하지 않았습니다. 글은 임시저장했습니다. ${e}`,
  sourcesNoInput: 'AI 에 보낸 자료를 다시 만들지 못했습니다(글 틀 없음).',
  sourcesFailed: (e: string) => `글은 저장했지만 AI 가 쓴 글 기록을 저장하지 못했습니다. ${e}`,
  // 통신 끊김 · 시간 초과 뒤 되찾기(계획서 Kq7Vm2Rx9Tn4Wb8 — ./ai-recover.ts). [결과 불러오기]는 서버 기록만 읽는다(AI 를 부르지 않음)
  recoverBtn: '결과 불러오기',
  recoverStarted: '앞서 누른 요청을 아직 만드는 중입니다. 잠시 뒤 [결과 불러오기]를 눌러 확인해 주세요.',
  recoverPassed: '통신이 끊겼지만 서버에서 만든 글을 불러왔습니다.',
  recoverRejected: '앞서 누른 요청은 자동 검사에 걸렸습니다. 다시 눌러 새로 만들 수 있습니다.',
  recoverFailed: '앞서 누른 요청이 실패했습니다. 다시 눌러 새로 만들 수 있습니다.',
  recoverNone: '아직 서버에서 만든 결과가 없습니다. 잠시 뒤 다시 확인하거나 새로 만들어 주세요.',
  recoverChecking: '서버 기록을 확인하는 중입니다.',
  recoverError: '서버 기록을 확인하지 못했습니다. 잠시 뒤 [결과 불러오기]를 다시 눌러 주세요.',
} as const;

/** 서버만 보는 규칙의 화면 이름(없으면 규칙 코드가 그대로 보인다) */
const SERVER_RULE_LABEL: Readonly<Record<string, string>> = { unsupported_fit: '추천 말' };

/** 걸린 곳 한 줄: "본문 · 요일 · 때: "토요일" — 이유" */
export function hitLine(hit: Pick<AiHitView, 'rule' | 'field' | 'match' | 'why'>): string {
  const field = FIELD_LABEL[hit.field as AiField] ?? String(hit.field);
  const rule = RULE_LABEL[hit.rule as AiRule] ?? TONE_LABEL[hit.rule as ToneGuardRule] ?? NOTE_RULE_LABEL[hit.rule as NoteRule] ?? SERVER_RULE_LABEL[String(hit.rule)] ?? String(hit.rule);
  return `${field} · ${rule}: "${hit.match}" — ${plainWhy(hit.why)}`;
}

/** 막지 않는 참고 상자의 머리줄 */
export const warnTitle = (list: readonly Pick<AiHitView, 'rule'>[]): string =>
  list.some((x) => String(x.rule) === 'unsupported_fit') ? AI_TEXT.checkWarns(list.length) : AI_TEXT.toneWarns(list.length);

/** 막는 걸림만(의심 level 'warn' 은 뺀다 — 의심은 막지 않는다) */
export const blockHits = <T extends { level?: string; rule?: string }>(hits: readonly T[]): T[] =>
  hits.filter((x) => x.level !== 'warn' && x.rule !== 'person_name_suspect');
/**
 * 사람 이름 의심만(rule 'person_name_suspect'). 이름 물음(warns · asks)으로 간다.
 * level 'warn' 이어도 다른 규칙(말투 경고 등)은 넣지 않는다 — "안내" · "2문장" 같은 말투 경고가 "사람 이름인지" 물음으로 뜨지 않게.
 */
export const warnHits = <T extends { level?: string; rule?: string }>(hits: readonly T[]): T[] => hits.filter((x) => x.rule === 'person_name_suspect');

// ── 말투 검사(docs/19 — ../tone.ts, 서버 handler.ts toneGuard 와 같은 규칙) ─────────

/** 말투 걸림 · 경고 규칙: tone.ts 규칙 + 과장 낱말 */
export type ToneGuardRule = ToneRule | 'exaggeration';
/** 화면에 보일 말투 규칙 이름 */
export const TONE_LABEL: Readonly<Record<ToneGuardRule, string>> = { ...TONE_RULE_LABEL, exaggeration: '과장 표현' };

/** index 가 든 문장(줄바꿈 · 띄어쓰기 앞 마침표 · 물음표 · 느낌표가 경계). 빈칸을 하나로 줄이고 80자까지 — 서버 handler.ts sentenceAt 과 같다 */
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
 * 말투 검사. blocks = 막는 걸림(해요체 · 금지 부탁 어미 · 과장 낱말), warns = 막지 않는 말투 경고.
 * 과장 낱말은 칸마다(소제목이 있으면 소제목마다) 보고, 같은 칸에서 금지 문구(banned)와 자리가 겹치면 뺀다(aiTextCheck 가 이미 막음).
 * 소제목 단락(sections)이 있으면 toneCheck 본문은 "## " 없이 단락 글만 빈 줄로 잇는다.
 */
export function toneGuard(draft: AiDraft): { blocks: AiHitView[]; warns: AiHitView[] } {
  const sections = Array.isArray(draft.sections) ? draft.sections : null;
  const body = sections ? sections.map((s) => s.text).join('\n\n') : draft.body;
  // 이 화면 재검사는 공지 틀(학급개설 · 설명회 · 일반 공지 · 입시정보)만 거친다 — 서버 toneGuard 기본 갈래와 같은 'notice'(docs/19 0절). 사진 틀은 ./ai-look.ts 가 서버 판정을 읽는다
  const tone = toneCheck({ title: draft.title, summary: draft.summary, body }, { source: 'ai', genre: 'notice' });
  const pick = (level: 'block' | 'warn') =>
    tone.hits.filter((h) => h.level === level).map((h): AiHitView => ({ rule: h.rule, field: h.field, sentence: h.sentence, match: h.match, why: h.why, level }));
  const fields: { field: AiField; value: string }[] = [
    { field: 'title', value: draft.title },
    { field: 'summary', value: draft.summary },
    ...(sections ?? []).map((s) => ({ field: 'heading' as const, value: s.heading })),
    { field: 'body', value: body },
  ];
  const exaggeration: AiHitView[] = [];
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

/** 걸린 초안을 칸에 넣을 때 기록에 남길 걸린 곳(화면에 보일 줄을 지금 붙여 둔다 — 확인 화면은 규칙 이름표를 갖지 않는다) */
/**
 * 기록(기기 보관본 · post_sources)에 남길 글에서 사람 이름을 "[이름]" 으로 바꾸는 함수.
 * 가리는 것: 확실 걸림 글자("노가비 학생") · 그 이름 몸("노가비") · "이름입니다"라고 답한 낱말(answered). 글자 사이 빈칸 하나도 같은 이름. 긴 것부터.
 */
export function nameHider(hits: readonly AiHitView[], answered: readonly string[] = []): (s: string) => string {
  const found = blockHits(hits).filter((x) => x.rule === 'person_name' && x.match).map((x) => x.match);
  const names = [...new Set([...found, ...found.map(personNameCore), ...answered].map((n) => String(n).replace(/\s+/g, '')))].filter((n) => n.length >= 2).sort((a, b) => b.length - a.length);
  const res = names.map((n) => new RegExp([...n].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s?'), 'gu'));
  return (s: string) => res.reduce((t, re) => t.replace(re, NAME_SLOT), s);
}

/** 걸린 초안을 [직접 고쳐 쓰기]로 넣을 때 기록에 남길 제목 · 요약 · 본문(이름 자리는 "[이름]" — PR #89 6차: 칸에 넣는 글은 그대로, 기록만 가린다) */
export function savedDraft(draft: { title: string; summary: string; body: string }, hits: readonly AiHitView[], answered: readonly string[] = []): { title: string; summary: string; body: string } {
  const hide = nameHider(hits, answered);
  return { title: hide(draft.title), summary: hide(draft.summary), body: hide(draft.body) };
}

export const savedHits = (hits: readonly AiHitView[], answered: readonly string[] = []): SavedHit[] => {
  const block = blockHits(hits);
  // 사람 이름 걸림의 이름 글자는 기록(기기 보관본 · post_sources)에 남기지 않는다 — 걸린 문장 · 걸린 말 · 한 줄 모두 "[이름]" 으로(PR #89 4차).
  // 남음 검사(leftoverHits)는 "[이름]" 자리를 아무 글자로 본다.
  // 걸린 글자("노가비 학생")와 그 이름 몸("노가비")을 함께 가린다 — 같은 문장의 호칭 없는 자리("노가비의 발표")도 남지 않게(PR #89 5차). "이름입니다" 답 낱말도(6차)
  const hide = nameHider(hits, answered);
  return block.map((x) => {
    const match = hide(x.match);
    return { rule: String(x.rule), field: String(x.field), sentence: hide(x.sentence), match, label: hitLine({ ...x, match }) };
  });
};

// ── 사람 이름 물음(PR #89 4차 — docs/07 "이름 검사 방침") ─────────────
//
// 의심(person_name_suspect)은 보내기 전에 사람에게 묻는다. 답은 이 화면 메모리에만 둔다(기기 보관본 · post_sources 에 넣지 않음).
//   "이름입니다"  → 보내는 글에서 [이름] 으로 가리고(확실 이름과 같게), 서버에 낱말을 넘겨 AI 문장에 다시 나오면 막는다.
//   "이름이 아닙니다" → 그대로 보내고 다시 묻지 않는다(AI 문장의 같은 낱말도 알리지 않음).
// 같은 낱말은 한 번만 묻는다(글 쓰는 동안 기억). 답은 [답 바꾸기]로 지운다.

/** 사람 이름 답(낱말 = 띄어 쓴 성을 붙인 의심 글자) */
export interface NameAnswers {
  names: string[];
  notNames: string[];
}
export const noAnswers = (): NameAnswers => ({ names: [], notNames: [] });
/** 물음 낱말 열쇠: 빈칸을 지운 꼴(의심 글자 · 서버 suspects[].text 와 같은 꼴) */
export const askKey = (word: string): string => word.replace(/\s+/g, '');
export type AskAnswer = 'yes' | 'no' | null;
export const answerOf = (a: NameAnswers, key: string): AskAnswer => (a.names.includes(key) ? 'yes' : a.notNames.includes(key) ? 'no' : null);
/** 답을 바꾼다(null = 답 지우기). 새 객체를 돌려준다 */
export function setAnswer(a: NameAnswers, key: string, v: AskAnswer): NameAnswers {
  const names = a.names.filter((x) => x !== key);
  const notNames = a.notNames.filter((x) => x !== key);
  if (v === 'yes') names.push(key);
  if (v === 'no') notNames.push(key);
  return { names, notNames };
}

/** 물음 한 건: 낱말 · 어느 칸 · 앞뒤 글(화면에 보일 문맥) · 이유 */
export interface AskItem {
  key: string;
  word: string;
  /** memo · desc · topic · again(보내는 글) / title · summary · body(AI 가 쓴 문장) */
  field: string;
  item?: number;
  before: string;
  after: string;
  why: string;
}
export const ASK_FIELD_LABEL: Readonly<Record<string, string>> = {
  memo: '메모',
  desc: '한 줄 설명',
  topic: '다루는 내용',
  again: '고칠 점',
  title: '제목',
  summary: '요약',
  heading: '소제목',
  body: '본문',
  // 입시정보 칸(서버 request.ts InputSuspect.field 6개 — 입시정보 계획서 1-C)
  admission_topic: '어떤 내용인가요?',
  school: '대상 학교',
  schedule_label: '일정',
  schedule_note: '일정 덧붙임',
  point: '전형 요점',
  reference: '참고 자료',
  // 수업 살펴보기 칸(서버 class_look 이름 물음 field — handler.ts 수업 살펴보기 표)
  lesson: '어떤 수업',
  activity: '한 일',
  answer: '물음 답',
  // 센터 이모저모(AI 에게 전할 말 첫 줄 — 서버 data.line) · 우수 학습노트 칸(post-template.ts STUDY_NOTE_FIELDS)
  line: 'AI 에게 전할 말 첫 줄',
  strength: '이 노트의 좋은 점',
  unit: '단원',
  practice: '집에서 따라 해 보기',
  fact: 'AI 가 사진에서 읽은 줄',
  question: 'AI 물음',
  concept: '[참고]',
};
/** 앞뒤 문맥 글자 수 */
const CONTEXT = 16;
/** 가린 자리 토큰([학생] · [이름] · [전화번호] …) — 문맥에서 반쯤 잘리지 않게 통째로 두거나 통째로 뺀다 */
const TOKEN_RE = /\[(?:학생|이름|전화번호|이메일|주민번호)\]/g;
function askAt(text: string, index: number, end: number, word: string, field: string, why: string, item?: number): AskItem {
  let from = Math.max(0, index - CONTEXT);
  let to = Math.min(text.length, end + CONTEXT);
  // 잘린 자리가 토큰 안이면 토큰을 통째로 뺀다("…결석, [..." 이 남지 않게 — PR #89 5차)
  for (const m of text.matchAll(TOKEN_RE)) {
    const a = m.index;
    const b = a + m[0].length;
    if (a < from && from < b) from = b;
    if (a < to && to < b) to = a;
  }
  // 가린 이름은 문맥에서 [이름] 하나로 보인다("[학생] 학생이" 처럼 호칭이 겹쳐 보이지 않게)
  const show = (s: string) => s.replace(/\[학생\]/g, '[이름]');
  return {
    key: askKey(word),
    word,
    field,
    ...(item === undefined ? {} : { item }),
    before: (from > 0 ? '…' : '') + show(text.slice(from, index)),
    after: show(text.slice(end, to)) + (to < text.length ? '…' : ''),
    why,
  };
}
/** 이름이 늘어선 자리의 낱말(./name-list.ts) → 물음. text 는 전화 · 이메일을 가린 글(문맥에 보인다). 글에 없으면 null */
export function listAsk(text: string, word: string, field: string, why: string): AskItem | null {
  const at = text.indexOf(word);
  return at < 0 ? null : askAt(text, at, at + word.length, word, field, why);
}
/** 같은 낱말은 한 번만(먼저 나온 자리) */
const uniqueAsks = (xs: readonly AskItem[]): AskItem[] => {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
};
/** 답하지 않은 물음 */
export const openAsks = (asks: readonly AskItem[], a: NameAnswers): AskItem[] => asks.filter((x) => answerOf(a, x.key) === null);

// ── 요청 만들기 ─────────────────────────────────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * 한 칸 가리기: 답대로 가린 글 + 답과 상관없이 본 의심(물음 — 답한 것도 넣어 [답 바꾸기]를 보인다).
 * known = 다른 칸에서 확실로 잡은 이름(이 칸에서도 가린다 — 물음에서도 빠진다).
 */
function maskField(text: string, field: string, answers: NameAnswers, item?: number, known: readonly string[] = []) {
  const raw = maskInput(text, { names: known });
  const m = answers.names.length || answers.notNames.length ? maskInput(text, { names: known, asked: answers.names, notNames: answers.notNames }) : raw;
  const asks = raw.suspects.map((s) => askAt(raw.text, s.index, s.end, raw.text.slice(s.index, s.end), field, s.why, item));
  return { text: m.text, masked: m.masked, names: m.names, asks };
}

/** 입시정보 참고 자료 글자 수 상한(서버 request.ts ADMISSION_LIMITS.reference 와 같은 값) */
export const ADMISSION_REFERENCE_MAX = 2500;

/**
 * 입시정보 틀 자료(화면 입력 칸 값 — 빈 줄이 섞여 있을 수 있다)에서 AI 에 보낼 글 칸만 고른다(서버 parseAdmission 과 같은 규칙).
 * 빈 학교 · 빈 요점은 버리고, 일정은 "무엇"이 빈 줄을 버린 뒤 무엇 · 덧붙임만 — 날짜 · 끝 날 · 시간은 읽지 않는다(1-C 질문 1 ①).
 */
export function admissionInputs(templateData: unknown): { topic: string; schools: string[]; schedules: { label: string; note: string }[]; points: string[] } {
  const d = obj(templateData);
  const list = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x).trim()).filter(Boolean) : []);
  const schedules = (Array.isArray(d.schedules) ? d.schedules : [])
    .map(obj)
    .map((s) => ({ label: str(s.label).trim(), note: str(s.note).trim() }))
    .filter((s) => s.label !== '');
  return { topic: str(d.topic).trim(), schools: list(d.schools), schedules, points: list(d.points) };
}

/**
 * 입시정보 허용 낱말 묶음(aiTextCheck allowTerms) — 서버 request.ts admissionAllowTerms 와 같은 순서 · 같은 출처 이름(ALLOW_SOURCE).
 * 가린 뒤 글로 만든다(가린 값은 허용 낱말이 되지 않는다). 고칠 점은 넣지 않는다. 참고 자료만 fromReference true(노란 표시).
 */
export const ADMISSION_ALLOW_SOURCE = {
  category: '분류',
  topic: '주제',
  school: (i: number) => `대상 학교 ${i + 1}번째`,
  scheduleLabel: (i: number) => `일정 표 ${i + 1}줄`,
  scheduleNote: (i: number) => `일정 표 ${i + 1}줄 덧붙임`,
  point: (i: number) => `전형 요점 ${i + 1}번째`,
  memo: '메모',
  reference: '참고 자료',
} as const;

export function admissionAllowTerms(d: AdmissionAiData, memo: string): AllowSource[] {
  const S = ADMISSION_ALLOW_SOURCE;
  const out: AllowSource[] = [];
  const add = (source: string, text: string, fromReference = false) => {
    if (text.trim() !== '') out.push({ source, text, fromReference });
  };
  add(S.category, d.category);
  add(S.topic, d.topic);
  d.schools.forEach((s, i) => add(S.school(i), s));
  d.schedules.forEach((s, i) => {
    add(S.scheduleLabel(i), s.label);
    add(S.scheduleNote(i), s.note);
  });
  d.points.forEach((p, i) => add(S.point(i), p));
  add(S.memo, memo);
  add(S.reference, d.reference, true);
  return out;
}

/** 학급개설안내 반 설명 출처 이름 — 서버 request.ts CLASS_DESC_SOURCE 와 같다 */
export const CLASS_DESC_SOURCE = (i: number) => `개설 반 ${i + 1}번째 설명`;

/** 학급개설안내 허용 낱말 묶음 — 서버 request.ts classOpenAllowTerms 와 같은 순서 · 같은 출처(메모 · 반 설명의 학사 낱말만, 가린 뒤 글) */
export function classOpenAllowTerms(classes: readonly { desc: string }[], memo: string): AllowSource[] {
  const out: AllowSource[] = [];
  const add = (source: string, text: string) => {
    const t = termWordText(text);
    if (t !== '') out.push({ source, text: t, fromReference: false });
  };
  add(ADMISSION_ALLOW_SOURCE.memo, memo);
  classes.forEach((c, i) => add(CLASS_DESC_SOURCE(i), c.desc));
  return out;
}

/** 설명회 다루는 내용 출처 이름 — 서버 request.ts TOPIC_SOURCE 와 같다 */
export const TOPIC_SOURCE = (i: number) => `다루는 내용 ${i + 1}번째`;

/**
 * 일반 공지 · 설명회 허용 묶음 — 서버 request.ts noticeAllowTerms 와 같은 순서 · 같은 출처(메모 · 다루는 내용의 학사 낱말, 그리고 때 말 맞대기에만 쓰는 원문 datesOnly).
 * 실제 시험 12-23 G1: 메모의 "겨울방학 동안"이 글에서 빠졌다.
 */
export function noticeAllowTerms(topics: readonly string[], memo: string): AllowSource[] {
  const texts: [string, string][] = [[ADMISSION_ALLOW_SOURCE.memo, memo], ...topics.map((t, i): [string, string] => [TOPIC_SOURCE(i), t])];
  const out: AllowSource[] = [];
  for (const [source, text] of texts) {
    const t = termWordText(text);
    if (t !== '') out.push({ source, text: t, fromReference: false });
  }
  for (const [source, text] of texts) if (text.trim() !== '') out.push({ source, text, fromReference: false, datesOnly: true });
  return out;
}

/** 보낼 틀 자료의 글 칸(학급개설안내: 과목이 있는 반의 한 줄 설명, 설명회: 다루는 내용, 입시정보: 주제 · 학교 · 일정 무엇 · 덧붙임 · 요점 · 참고 자료) */
function dataTexts(template: AiRequestTemplate, templateData: unknown, reference = ''): string[] {
  if (template === 'admission_info') {
    const a = admissionInputs(templateData);
    return [a.topic, ...a.schools, ...a.schedules.flatMap((s) => [s.label, s.note]), ...a.points, reference.slice(0, ADMISSION_REFERENCE_MAX).trim()];
  }
  if (template === 'general_notice') return [];
  if (template === 'event_notice') return (Array.isArray(obj(templateData).topics) ? (obj(templateData).topics as unknown[]) : []).map((t) => str(t).trim());
  const list = Array.isArray(obj(templateData).classes) ? (obj(templateData).classes as unknown[]) : [];
  return list.filter((c) => str(obj(c).subject).trim() !== '').map((c) => str(obj(c).desc).trim());
}

/**
 * AI 에게 보낼 틀 자료(계획서 1-B 4 — 사실 값은 보내지 않는다). 글자는 가린 뒤(maskInput)의 값.
 *   학급개설안내: 반마다 과목 · 한 줄 설명만(과목이 빈 반은 보내지 않는다 — 한 줄 설명만 있는 반도 뺀다)
 *   설명회·간담회: 종류 · 다루는 내용만(빈 줄은 뺀다)
 *   입시정보: 분류 · 주제 · 대상 학교 · 일정(무엇 · 덧붙임만) · 요점 · 참고 자료(2,500자) — 칸마다 가린다. 순번(item)은 빈 줄을 버린 뒤 차례(서버와 같음)
 */
export function aiData(
  template: AiRequestTemplate,
  templateData: unknown,
  eventKind = '',
  answers: NameAnswers = noAnswers(),
  known: readonly string[] = [],
  adm: { category: string; reference: string } = { category: '', reference: '' },
): { data: AiData; masked: number; names: string[]; asks: AskItem[] } {
  let masked = 0;
  const names: string[] = [];
  const asks: AskItem[] = [];
  const clean = (v: unknown, field: string, item: number): string => {
    const m = maskField(str(v).trim(), field, answers, item, known);
    masked += m.masked;
    names.push(...m.names);
    asks.push(...m.asks);
    return m.text;
  };
  if (template === 'admission_info') {
    const a = admissionInputs(templateData);
    const data: AdmissionAiData = {
      category: adm.category,
      topic: clean(a.topic, 'admission_topic', 0),
      schools: a.schools.map((s, i) => clean(s, 'school', i)).filter(Boolean),
      schedules: a.schedules.map((s, i) => ({ label: clean(s.label, 'schedule_label', i), note: clean(s.note, 'schedule_note', i) })).filter((s) => s.label !== ''),
      points: a.points.map((p, i) => clean(p, 'point', i)).filter(Boolean),
      reference: clean(adm.reference.slice(0, ADMISSION_REFERENCE_MAX), 'reference', 0),
    };
    // 주제 · 참고 자료는 한 칸이라 순번을 붙이지 않는다(서버 suspects 와 같은 꼴)
    for (const x of asks) if (x.field === 'admission_topic' || x.field === 'reference') delete x.item;
    return { data, masked, names, asks };
  }
  // 일반 공지: 칸 값(알림 종류 · 날짜 · 시간 · 대상 · 장소 · 할 일)은 보내지 않는다 — 메모만(서버 request.ts 도 읽지 않는다)
  if (template === 'general_notice') return { data: {}, masked, names, asks };
  if (template === 'event_notice') {
    const topics = Array.isArray(obj(templateData).topics) ? (obj(templateData).topics as unknown[]) : [];
    return { data: { kind: eventKind, topics: topics.map((t, i) => clean(t, 'topic', i)).filter(Boolean) }, masked, names, asks };
  }
  const list = Array.isArray(obj(templateData).classes) ? (obj(templateData).classes as unknown[]) : [];
  const classes = list
    .filter((c) => str(obj(c).subject).trim() !== '')
    .map((c, i) => ({ subject: str(obj(c).subject).trim(), desc: clean(obj(c).desc, 'desc', i) }));
  return { data: { classes }, masked, names, asks };
}

/** 메모 · 고칠 점 가리기(보내기 전, 기록 표에 쓰기 전). 상한 글자 수로 자른다. */
export function maskMemo(
  memo: string,
  limit: number = AI_INPUT_LIMITS.memo,
  answers: NameAnswers = noAnswers(),
  field = 'memo',
  known: readonly string[] = [],
): { text: string; masked: number; names: string[]; asks: AskItem[] } {
  return maskField(memo.slice(0, limit).trim(), field, answers, undefined, known);
}

export function buildRequest(o: {
  template: AiRequestTemplate;
  center_id: string | null;
  post_id: number | null;
  templateData: unknown;
  eventKind?: string;
  /** 입시정보: 분류(posts.category) · 참고 자료(화면 메모리에만 — template_data · 기기 보관본에 넣지 않음) */
  category?: string;
  reference?: string;
  memo: string;
  again?: string;
  /** 사람 이름 답(없으면 답 없음 — 의심은 asks 로 돌려준다) */
  answers?: NameAnswers;
}): { request: AiRequest; masked: number; names: string[]; asks: AskItem[]; allowTerms: AllowSource[] } {
  const answers = o.answers ?? noAnswers();
  const reference = o.reference ?? '';
  // 1) 모든 칸(메모 · 한 줄 설명 · 다루는 내용 · 고칠 점)에서 확실 이름을 먼저 모은다. 2) 그 이름을 모든 칸에서 가린다
  //    — 메모에서 "노가비 학생"으로 잡힌 이름이 한 줄 설명에 "노가비가"로 나와도 밖으로 나가지 않게(PR #89 5차 새 문제 2). "이름입니다" 답은 모든 칸에서 가린다.
  const texts = [o.memo.slice(0, AI_INPUT_LIMITS.memo), (o.again ?? '').slice(0, AI_INPUT_LIMITS.againReason), ...dataTexts(o.template, o.templateData, reference)];
  const known = [...new Set(texts.flatMap((t) => maskInput(t, { asked: answers.names, notNames: answers.notNames }).names))];
  const memo = maskMemo(o.memo, AI_INPUT_LIMITS.memo, answers, 'memo', known);
  const d = aiData(o.template, o.templateData, o.eventKind ?? '', answers, known, { category: o.category ?? '', reference });
  const again = o.again ? maskMemo(o.again, AI_INPUT_LIMITS.againReason, answers, 'again', known) : null;
  const request: AiRequest = { template: o.template, center_id: o.center_id, post_id: o.post_id, data: d.data, memo: memo.text };
  if (again && again.text) request.again_reason = again.text;
  const masked = d.masked + memo.masked + (again?.masked ?? 0);
  // 화면이 먼저 가린 곳 수 — 서버는 이미 가린 글을 받아 다시 셀 것이 없으므로 이 수를 더해 기록한다(ai_runs.masked_count)
  if (masked > 0) request.screen_masked = masked;
  const asks = uniqueAsks([...memo.asks, ...d.asks, ...(again?.asks ?? [])]);
  // 이 요청의 글에 나오는 낱말의 답만 서버로(낱말 50개까지 — 서버 상한). 화면이 못 찾고 서버만 찾아 물은 낱말(확인 필요)도 글에 있으면 보낸다.
  // "이름입니다" 낱말은 서버가 AI 문장 검사(knownNames)에 쓴다
  const keys = new Set(asks.map((x) => x.key));
  const raw = [o.memo, o.again ?? '', JSON.stringify(o.templateData ?? ''), reference].join('\n').replace(/\s+/g, '');
  const inText = (k: string) => keys.has(k) || raw.includes(k);
  const yes = answers.names.filter(inText).slice(0, 50);
  const no = answers.notNames.filter(inText).slice(0, 50);
  if (yes.length || no.length) request.name_answers = { names: yes, not_names: no };
  // 입시정보 · 학급개설안내: 화면 재검사에 쓸 허용 낱말 묶음(가린 뒤 글 — 서버 admissionAllowTerms · classOpenAllowTerms 와 같은 규칙)
  const allowTerms =
    o.template === 'admission_info'
      ? admissionAllowTerms(d.data as AdmissionAiData, memo.text)
      : o.template === 'class_open'
        ? classOpenAllowTerms((d.data as { classes?: { desc: string }[] }).classes ?? [], memo.text)
        : o.template === 'general_notice' || o.template === 'event_notice'
          ? noticeAllowTerms(o.template === 'event_notice' ? ((d.data as { topics?: string[] }).topics ?? []) : [], memo.text)
          : [];
  return { request, masked, names: [...new Set([...d.names, ...memo.names, ...(again?.names ?? [])])], asks, allowTerms };
}

/**
 * 화면 재검사 문맥 → aiTextCheck ctx. 입시정보는 서버(handler.ts 8)와 같게 allowTerms · allowGeneric · 틀 길이(AI_LIMITS_FOR)를 준다.
 * 그 밖의 틀은 지금 그대로(knownNames · notNames 만).
 */
export function checkContext(names: readonly string[], answers: NameAnswers, opts: AiCheckOptions | undefined): AiGuardContext {
  const ctx: AiGuardContext = { knownNames: [...names, ...answers.names], notNames: answers.notNames };
  if (opts?.template === 'admission_info') {
    ctx.allowTerms = opts.allowTerms ?? [];
    ctx.allowGeneric = true;
    ctx.limits = AI_LIMITS_FOR('admission_info');
    ctx.allowTermWords = true;
  } else if (opts?.template === 'class_open') {
    // 학급개설안내: 서버(handler.ts 8)와 같게 학사 낱말(term_word)을 따로 걸고 메모 · 반 설명에 있는 것만 허용
    ctx.allowTermWords = true;
    if (opts.allowTerms?.length) ctx.allowTerms = opts.allowTerms;
  } else if (opts?.template === 'general_notice' || opts?.template === 'event_notice') {
    // 일반 공지 · 설명회: 서버(handler.ts 8)와 같게 메모 · 다루는 내용의 학사 낱말 · 때 말만 허용(실제 시험 12-23 G1)
    ctx.allowTermWords = true;
    if (opts.allowTerms?.length) {
      ctx.allowTerms = opts.allowTerms;
      ctx.allowInputDates = true;
      // 서버와 같게: 메모의 장소 · 순서 말(3층 · 두 번째)은 허용
      ctx.allowInputNumbers = true;
    }
  }
  return ctx;
}
/** aiTextCheck 결과의 allowed → 기록 모양(AllowedItem) */
const allowedOf = (v: unknown): AllowedItem[] => readAllowed(v) ?? [];

// ── 응답 읽기 ───────────────────────────────────────────

const triesLeft = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
/**
 * 응답의 초안. 입시정보 응답의 소제목 단락(sections — PR #111)을 그대로 남긴다: 화면 재검사(aiTextCheck · toneGuard)가 sections 로 보아야
 * 본문의 "## 소제목" 이 ⑧ 서식에 걸리지 않고 소제목도 따로 검사된다(PR #118 권고 1). 모양이 틀린 sections 는 없는 것으로 본다(본문으로 검사 — 모르면 막음).
 */
export const draftOf = (v: unknown): AiDraft | null => {
  const o = obj(v);
  if (typeof o.title !== 'string' || typeof o.body !== 'string') return null;
  const draft: AiDraft = { title: o.title, summary: str(o.summary), body: o.body };
  if (Array.isArray(o.sections) && o.sections.length > 0 && o.sections.every((s) => typeof obj(s).heading === 'string' && typeof obj(s).text === 'string')) {
    draft.sections = o.sections.map((s) => ({ heading: str(obj(s).heading), text: str(obj(s).text) }));
  }
  return draft;
};
const hitsOf = (v: unknown): AiHitView[] =>
  (Array.isArray(v) ? v : []).map((x) => {
    const o = obj(x);
    const level: AiHitView['level'] = o.level === 'warn' || o.rule === 'person_name_suspect' ? 'warn' : 'block';
    return { rule: str(o.rule), field: str(o.field), sentence: str(o.sentence), match: str(o.match), why: str(o.why), level };
  });
/** 서버 응답 tone_warns → 말투 경고(늘 level 'warn'). 사람 이름 의심이 섞여 와도 여기에는 넣지 않는다(이름 물음은 warns · asks 몫) */
const toneWarnsOf = (v: unknown): AiHitView[] =>
  hitsOf(v)
    .filter((x) => x.rule !== 'person_name_suspect')
    .map((x) => ({ ...x, level: 'warn' as const }));
const hitKey = (x: AiHitView) => `${x.rule}\n${x.field}\n${x.sentence}\n${x.rule === 'person_name' ? askKey(x.match) : x.match}`;
const uniqueHits = (xs: readonly AiHitView[]): AiHitView[] => {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(hitKey(x)) ? false : (seen.add(hitKey(x)), true)));
};
/** xs 뒤에 extra 가운데 xs 에 없는 것만 붙인다(xs 안의 같은 줄은 그대로 둔다) */
const withNew = (xs: readonly AiHitView[], extra: readonly AiHitView[]): AiHitView[] => {
  const seen = new Set(xs.map(hitKey));
  return [...xs, ...uniqueHits(extra.filter((x) => !seen.has(hitKey(x))))];
};
/** AI 문장 쪽 의심 걸림 → 물음(문맥 = 걸린 문장) */
function askOfHit(x: AiHitView): AskItem {
  const at = x.sentence.indexOf(x.match);
  return at < 0 ? askAt(x.match, 0, x.match.length, x.match, String(x.field), x.why) : askAt(x.sentence, at, at + x.match.length, x.match, String(x.field), x.why);
}
/** "이름입니다"라고 답한 AI 문장 쪽 낱말 → 막는 걸림 */
const WHY_ANSWERED_NAME = '사람 이름이라고 답한 낱말입니다. AI 글에는 사람 이름을 쓰지 않습니다.';

/**
 * 답을 결과에 적용한다(AI 문장 쪽 물음). base = 답과 상관없는 막는 걸림, asks = 답과 상관없는 의심 물음.
 *   "이름입니다" → 그 낱말이 든 문장이 막힘(확실과 같게, knownNames 로 다른 자리도) — 걸림이 생기면 통과도 걸림으로 바뀐다.
 *   "이름이 아닙니다" → 알림에서 빠진다. 답하지 않은 것만 warns(알림)로 남는다.
 */
export function applyAnswers(r: AiDone, names: readonly string[], answers: NameAnswers): AiDone {
  if (r.kind !== 'passed' && r.kind !== 'rejected') return r;
  // 입시정보: 결과에 담아 둔 문맥(허용 낱말 · 일반어 · 틀 길이)으로 다시 검사한다 — 화면이 서버와 다른 판정을 내지 않게
  const check = aiTextCheck(r.draft, checkContext(names, answers, r.check));
  const allowed = r.check?.template === 'admission_info' ? allowedOf(check.allowed) : r.allowed;
  const named = blockHits(check.hits).filter((h) => h.rule === 'person_name');
  // 화면 검사가 이미 같은 칸에서 그 낱말을 막았으면 한 번만(띄어 쓴 "이 다빈"과 답 낱말 "이다빈"이 두 줄로 보이지 않게 — PR #89 5차)
  const covered = (x: AskItem) => named.some((h) => h.field === x.field && askKey(h.match).includes(x.key));
  const forced: AiHitView[] = r.asks
    .filter((x) => answerOf(answers, x.key) === 'yes' && !covered(x))
    .map((x) => ({ rule: 'person_name', field: x.field, sentence: r.warnsAll.find((w) => askKey(w.match) === x.key)?.sentence ?? '', match: x.word, why: WHY_ANSWERED_NAME, level: 'block' as const }));
  // 말투(docs/19): 막는 걸림은 hits 에 더하고(base 에 이미 있으면 한 번만), 경고는 toneWarns 로만 — 이름 물음(warns · asks)과 섞지 않는다
  const tone = toneGuard(r.draft);
  const hits = uniqueHits([...r.base, ...tone.blocks, ...forced, ...named]);
  const warns = r.warnsAll.filter((w) => answerOf(answers, askKey(w.match)) === null);
  const toneWarns = uniqueHits([...(r.toneWarns ?? []), ...tone.warns]);
  const common = { run_id: r.run_id, draft: r.draft, warns, base: r.base, asks: r.asks, warnsAll: r.warnsAll, toneWarns, tries_left: r.tries_left, mode: r.mode, allowed, ...(r.check ? { check: r.check } : {}) };
  if (hits.length) return { kind: 'rejected', ...common, hits, by: r.kind === 'rejected' ? r.by : 'screen' };
  return { kind: 'passed', ...common };
}

/**
 * 함수 응답 본문 → 화면 결과. 모양이 약속과 다르면 error(문장을 지어 채우지 않는다).
 * names: 메모 · 자료에서 찾은 사람 이름 후보 — 성공 응답을 화면에서 다시 검사할 때 쓴다(서버와 같은 규칙).
 * answers: 사람 이름 답 — AI 문장 쪽 의심에도 같게 적용한다(applyAnswers).
 * 성공 응답에 서버가 담은 의심(checks.hits 의 warn)과 화면 검사의 의심을 합친다(PR #89 4차 새 문제 5 — 서버만 잡은 의심이 빠지지 않게).
 */
export function readResponse(
  body: unknown,
  status: number | null = 200,
  names: readonly string[] = [],
  answers: NameAnswers = noAnswers(),
  opts?: AiCheckOptions,
): AiResult {
  const o = obj(body);
  // 입시정보 문맥: 결과에 담아 applyAnswers 가 같은 문맥으로 다시 검사하게 한다. 서버 allowed 는 화면 검사가 허용을 쓰지 않을 때만 쓴다
  const ctxOut =
    opts?.template === 'admission_info' || opts?.template === 'class_open' ? { check: { template: opts.template, allowTerms: [...(opts.allowTerms ?? [])] } } : {};
  const serverAllowed = allowedOf(o.allowed ?? obj(o.checks).allowed);
  // HTTP 401 은 본문 모양과 관계없이 로그인 실패(게이트웨이 {code:401, message:'Invalid JWT'} · 빈 본문 · 서버 약속 모양 모두)
  if (status === 401) {
    const code = /^[a-z0-9_]{1,60}$/.test(str(o.code)) ? str(o.code) : undefined;
    return { kind: 'failed', reason: 'auth', message: str(o.message) || 'HTTP 401', run_id: runId(o.run_id), status, code, tries_left: triesLeft(o.tries_left) };
  }
  if (o.ok === true) {
    const draft = draftOf(o);
    if (!draft) return { kind: 'failed', reason: 'error', message: '응답 모양이 약속과 다릅니다.', run_id: runId(o.run_id), status };
    const check = aiTextCheck(draft, checkContext(names, noAnswers(), opts));
    const tone = toneGuard(draft);
    const warnsAll = uniqueHits([...warnHits(hitsOf(obj(o.checks).hits)), ...warnHits(check.hits)]);
    const base = withNew(blockHits(check.hits), tone.blocks);
    const asks = uniqueAsks(warnsAll.map(askOfHit));
    const toneWarns = uniqueHits([...toneWarnsOf(o.tone_warns), ...tone.warns]);
    const allowed = check.allowed ? allowedOf(check.allowed) : serverAllowed;
    const common = { run_id: runId(o.run_id), draft, warns: warnsAll, base, asks, warnsAll, toneWarns, tries_left: triesLeft(o.tries_left), mode: str(o.mode) || undefined, allowed, ...ctxOut };
    const r: AiResult = base.length ? { kind: 'rejected', ...common, hits: base, by: 'screen' } : { kind: 'passed', ...common };
    return applyAnswers(r, names, answers);
  }
  if (o.ok === false && o.reason === 'rejected') {
    const draft = draftOf(o.draft);
    if (draft) {
      // 서버가 의심을 hits 에 섞어 보내도(옛 응답) 여기서 나눈다. 같은 의심이 hits · warns 에 함께 오면 한 번만.
      const all = [...hitsOf(o.hits), ...hitsOf(o.warns)];
      const seen = new Set<string>();
      const warnsAll = warnHits(all).filter((x) => {
        const k = `${x.field}\n${x.sentence}\n${x.match}`;
        return seen.has(k) ? false : (seen.add(k), true);
      });
      const tone = toneGuard(draft);
      // 서버가 이미 담은 말투 걸림과 화면 말투 걸림은 같은 줄이라 한 번만
      const base = withNew(blockHits(all), tone.blocks);
      const toneWarns = uniqueHits([...toneWarnsOf(o.tone_warns), ...tone.warns]);
      const r: AiResult = {
        kind: 'rejected',
        run_id: runId(o.run_id),
        draft,
        hits: base,
        warns: warnsAll,
        base,
        asks: uniqueAsks(warnsAll.map(askOfHit)),
        warnsAll,
        toneWarns,
        tries_left: triesLeft(o.tries_left),
        by: 'server',
        mode: str(o.mode) || undefined,
        allowed: serverAllowed,
        ...ctxOut,
      };
      return applyAnswers(r, names, answers);
    }
  }
  if (o.ok === false && o.reason === 'confirm') {
    // 서버가 답 없는 의심을 찾아 AI 를 부르지 않았다 — 낱말을 물음으로(문맥은 서버가 가린 뒤 글이라 화면에 없어 칸 이름만)
    const asks = uniqueAsks(
      (Array.isArray(o.suspects) ? o.suspects : [])
        .map(obj)
        .filter((s) => typeof s.text === 'string' && s.text !== '')
        .map((s) => ({ key: askKey(str(s.text)), word: str(s.text), field: str(s.field), ...(typeof s.item === 'number' ? { item: s.item } : {}), before: '', after: '', why: str(s.why) })),
    );
    if (asks.length) return { kind: 'confirm', asks, message: str(o.message) };
  }
  if (o.ok === false && FAIL_REASONS.includes(o.reason as AiFailReason)) {
    const code = /^[a-z0-9_]{1,60}$/.test(str(o.code)) ? str(o.code) : undefined;
    return { kind: 'failed', reason: o.reason as AiFailReason, message: str(o.message), run_id: runId(o.run_id), status, code, tries_left: triesLeft(o.tries_left) };
  }
  // 약속 모양이 아닌 오류 응답: 상태 번호로만 나눈다
  if (status === 404) return { kind: 'failed', reason: 'off', message: 'AI 글쓰기 기능이 서버에 아직 없습니다.', run_id: null, status };
  if (status === 504 || status === 546) return { kind: 'failed', reason: 'timeout', message: `HTTP ${status}`, run_id: null, status };
  return { kind: 'failed', reason: 'error', message: status && status !== 200 ? `HTTP ${status}` : '응답 모양이 약속과 다릅니다.', run_id: null, status };
}

/** supabase.functions.invoke 를 불러 결과로 나눈다. 던지지 않는다. */
export async function callAiWrite(
  supabase: SupabaseClient,
  request: AiRequest,
  names: readonly string[] = [],
  waitMs: number = AI_WAIT_MS,
  answers: NameAnswers = noAnswers(),
  /** 입시정보: 화면 재검사 문맥(틀 · 허용 낱말 — buildRequest 의 allowTerms) */
  opts?: AiCheckOptions,
): Promise<AiResult> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, waitMs);
  try {
    const { data, error } = await sendAi(supabase, AI_FUNCTION, request, { signal: ctrl.signal, recovers: true });
    if (!error) return readResponse(data, 200, names, answers, opts);
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      let body: unknown = null;
      try {
        body = await context.clone().json();
      } catch {
        // JSON 이 아닌 오류 본문: 상태 번호로만 나눈다
      }
      return readResponse(body, context.status, names, answers, opts);
    }
    if (timedOut) return { kind: 'failed', reason: 'timeout', message: `${Math.round(waitMs / 1000)}초 동안 응답이 없었습니다.`, run_id: null, status: null };
    return { kind: 'failed', reason: 'error', message: (error as { message?: string }).message ?? '', run_id: null, status: null };
  } catch (e) {
    if (timedOut) return { kind: 'failed', reason: 'timeout', message: `${Math.round(waitMs / 1000)}초 동안 응답이 없었습니다.`, run_id: null, status: null };
    return { kind: 'failed', reason: 'error', message: e instanceof Error ? e.message : '', run_id: null, status: null };
  } finally {
    clearTimeout(timer);
  }
}

