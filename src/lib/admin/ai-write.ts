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
 *   요청 { template, center_id, post_id|null, data, memo, again_reason? }
 *   성공 { ok: true, run_id, title, summary, body, checks: { passed: true, hits: [] }, tries_left, masked, mode }
 *   불합격 { ok: false, reason: 'rejected', run_id, draft: {title, summary, body}, hits: [{rule, field, sentence, match, why}], tries_left, masked, mode }
 *   실패 { ok: false, reason: 'off'|'key'|'billing'|'limit_ours'|'limit_google'|'timeout'|'blocked'|'input'|'auth'|'error', code, message, run_id|null, tries_left, masked }
 *   tries_left 는 저장 전 글(post_id null)이면 null — 그때 화면은 이 화면에서 센 횟수(AI_TRIES 에서 뺌)를 쓴다.
 *   서버는 HTTP 200(로그인 실패만 401)으로 답한다. 오류 상태의 본문도 같은 모양이면 같게 읽는다. 함수가 없으면(404) off, 504 · 546 은 timeout.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_INPUT_LIMITS, FIELD_LABEL, RULE_LABEL, aiTextCheck, maskInput, type AiDraft, type AiField, type AiRule } from '../ai-guard.ts';
import type { TemplateCode } from '../post-template';

export const AI_FUNCTION = 'ai-write';

/** AI 를 붙인 틀(계획서 1-A · 1-H: 학급개설안내 먼저, 설명회·간담회는 학급개설안내 합격 뒤 A6 에서 연다) */
export const AI_TEMPLATES: readonly TemplateCode[] = ['class_open'];
export const aiTemplate = (t: TemplateCode | null | undefined): boolean => t !== null && t !== undefined && AI_TEMPLATES.includes(t);

/** 글 하나에 사람이 [다시 만들기]까지 누를 수 있는 횟수(계획서 1-0). 서버가 tries_left 를 주면 그것을 따른다. */
export const AI_TRIES = 3;

/** 화면이 기다리는 시간: 서버는 AI 를 110초에서 멈추고 Supabase 는 요청 대기 150초에 끊는다(계획서 1-B · 0-7). 그보다 조금 길게. */
export const AI_WAIT_MS = 150_000;

export type AiFailReason = 'off' | 'key' | 'billing' | 'limit_ours' | 'limit_google' | 'timeout' | 'blocked' | 'input' | 'auth' | 'error';
const FAIL_REASONS: readonly AiFailReason[] = ['off', 'key', 'billing', 'limit_ours', 'limit_google', 'timeout', 'blocked', 'input', 'auth', 'error'];

export interface AiRequest {
  template: 'class_open' | 'event_notice';
  center_id: string | null;
  post_id: number | null;
  data: AiData;
  memo: string;
  again_reason?: string;
}

export type AiData = { classes: { subject: string; desc: string }[] } | { kind: string; topics: string[] };

export interface AiHitView {
  rule: AiRule | string;
  field: AiField | string;
  sentence: string;
  match: string;
  why: string;
}

export type AiResult =
  | { kind: 'passed'; run_id: number | null; draft: AiDraft; tries_left: number | null; mode?: string }
  | { kind: 'rejected'; run_id: number | null; draft: AiDraft; hits: AiHitView[]; tries_left: number | null; by: 'server' | 'screen'; mode?: string }
  | { kind: 'failed'; reason: AiFailReason; message: string; run_id: number | null; status: number | null; code?: string; tries_left?: number | null };

// ── 화면 문구 ───────────────────────────────────────────

/** 실패 때 운영실에게 보이는 말(계획서 1-F 표 그대로. input · error 는 표에 없어 새로 씀) */
export const FAIL_TEXT: Readonly<Record<AiFailReason, string>> = {
  off: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  key: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  billing: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  limit_ours: '오늘 만들기 횟수를 다 썼습니다. 내일 다시 하거나 직접 써 주세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르거나 직접 써 주세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르거나 직접 써 주세요.',
  blocked: '메모에 개인정보로 보이는 내용이 있어 만들지 못했습니다. 메모를 고치거나 직접 써 주세요.',
  input: '넣은 내용에 맞지 않는 곳이 있어 만들지 못했습니다. 메모와 주요 정보를 확인하거나 직접 써 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  error: '문장을 만들지 못했습니다. 다시 누르거나 직접 써 주세요.',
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
export const POST_LIMIT_TEXT = '이 글의 만들기 횟수를 다 썼습니다. 아래 문장을 직접 고쳐 쓰거나 새로 써 주세요.';

/** 실패 때 운영실에게 보이는 말 — 화면 문구는 이 함수 한 곳에서 나온다 */
export function failText(r: { reason: AiFailReason; code?: string }): string {
  if (r.reason === 'limit_ours' && r.code === 'ai_limit_post') return POST_LIMIT_TEXT;
  return FAIL_TEXT[r.reason];
}

/** 원장님 줄의 확인할 곳(틀을 서버에서 아직 열지 않음은 꺼짐과 따로) */
export function ownerHint(r: { reason: AiFailReason; code?: string }): string {
  if (r.reason === 'off' && r.code === 'template_closed') return '이 틀은 서버에서 아직 열지 않았습니다(AI_WRITE_TEMPLATES).';
  return OWNER_HINT[r.reason];
}

/** 이 실패 뒤에도 [AI 로 문장 만들기]를 다시 누를 수 있나(꺼짐 · 키 · 결제 · 우리 상한은 지금 다시 눌러도 같다) */
export const canRetry = (reason: AiFailReason): boolean => reason !== 'auth' && (reason === 'limit_google' || reason === 'timeout' || reason === 'blocked' || reason === 'input' || reason === 'error');

export const AI_TEXT = {
  section: 'AI 로 문장 만들기',
  intro: 'AI 는 제목 · 요약 한 줄 · 안내 문장만 씁니다. 반 이름 · 학년 · 요일 · 시간 · 개강일은 AI 에게 보내지 않고, 넣은 그대로 반 표가 보여 줍니다.',
  memoLabel: '더 전할 말(선택)',
  memoHelp: `AI 가 참고하는 메모입니다. ${AI_INPUT_LIMITS.memo}자까지. 학생 이름 · 전화번호는 적지 마세요. 이 메모는 이 기기에 자동 보관하지 않습니다.`,
  masked: (n: number) => `전화번호 · 이메일 · 학생 이름으로 보이는 곳 ${n}곳은 가려서 보냅니다.`,
  make: 'AI 로 문장 만들기',
  again: (left: number) => `고칠 점 적고 다시 만들기(남은 ${left}번)`,
  againLabel: '고칠 점(선택)',
  againHelp: `다시 만들 때 AI 가 참고합니다. ${AI_INPUT_LIMITS.againReason}자까지.`,
  busy: '문장을 만드는 중입니다(최대 2분)',
  tries: (left: number) => `이 글에서 남은 횟수 ${left}번`,
  resultTitle: 'AI 가 쓴 문장',
  failTitle: '문장을 만들지 못했습니다',
  passed: '자동 검사를 통과했습니다.',
  rejected: (n: number) => `자동 검사에 걸린 곳 ${n}건`,
  rejectedHelp: '걸린 문장과 이유를 보고 고칠 점을 적어 다시 만들거나, 직접 고쳐 쓰세요.',
  finalFail: '자동 검사를 3번 통과하지 못했습니다. 아래 문장을 직접 고쳐 쓰거나 새로 써 주세요.',
  use: '이 문장 쓰기',
  fixDraft: '직접 고쳐 쓰기',
  direct: '직접 쓰기로 계속',
  useHelp: '[이 문장 쓰기]를 누르면 제목 · 요약 · 본문 칸에 넣고 미리보기로 갑니다. 미리보기에서 고칠 수 있습니다.',
  ownerOnly: '원장님께만 보임',
  serverSays: (m: string) => `서버 설명: ${m}`,
  code: (c: string) => `코드: ${c}`,
  mode: (m: string) => `동작 방식: ${m}`,
  runIds: (ids: (number | null)[]) => `기록 번호 ${ids.map((x) => (x === null ? '없음' : String(x))).join(' · ')}`,
  titleHelp: '비워 두고 다음 걸음에서 AI 로 만들 수 있습니다.',
  replaceAsk: '지금 제목 · 요약 · 본문 칸의 글을 AI 문장으로 바꿀까요?',
  sourcesFailedRequest: (e: string) => `AI 가 쓴 문장 기록을 저장하지 못해 확인 요청하지 않았습니다. 글은 임시저장했습니다. ${e}`,
  sourcesFailed: (e: string) => `글은 저장했지만 AI 가 쓴 문장 기록을 저장하지 못했습니다. ${e}`,
} as const;

/** 걸린 곳 한 줄: "본문 · 요일 · 때: "토요일" — 이유" */
export function hitLine(hit: AiHitView): string {
  const field = FIELD_LABEL[hit.field as AiField] ?? String(hit.field);
  const rule = RULE_LABEL[hit.rule as AiRule] ?? String(hit.rule);
  return `${field} · ${rule}: "${hit.match}" — ${hit.why}`;
}

// ── 요청 만들기 ─────────────────────────────────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * AI 에게 보낼 틀 자료(계획서 1-B 4 — 사실 값은 보내지 않는다). 글자는 가린 뒤(maskInput)의 값.
 *   학급개설안내: 반마다 과목 · 한 줄 설명만(빈 반은 뺀다)
 *   설명회·간담회: 종류 · 다루는 내용만(빈 줄은 뺀다)
 */
export function aiData(template: 'class_open' | 'event_notice', templateData: unknown, eventKind = ''): { data: AiData; masked: number; names: string[] } {
  let masked = 0;
  const names: string[] = [];
  const clean = (v: unknown): string => {
    const m = maskInput(str(v).trim());
    masked += m.masked;
    names.push(...m.names);
    return m.text;
  };
  if (template === 'event_notice') {
    const topics = Array.isArray(obj(templateData).topics) ? (obj(templateData).topics as unknown[]) : [];
    return { data: { kind: eventKind, topics: topics.map(clean).filter(Boolean) }, masked, names };
  }
  const list = Array.isArray(obj(templateData).classes) ? (obj(templateData).classes as unknown[]) : [];
  const classes = list
    .map((c) => ({ subject: str(obj(c).subject).trim(), desc: clean(obj(c).desc) }))
    .filter((c) => c.subject || c.desc);
  return { data: { classes }, masked, names };
}

/** 메모 · 고칠 점 가리기(보내기 전, 기록 표에 쓰기 전). 상한 글자 수로 자른다. */
export function maskMemo(memo: string, limit: number = AI_INPUT_LIMITS.memo): { text: string; masked: number; names: string[] } {
  const m = maskInput(memo.slice(0, limit).trim());
  return { text: m.text, masked: m.masked, names: m.names };
}

export function buildRequest(o: {
  template: 'class_open' | 'event_notice';
  center_id: string | null;
  post_id: number | null;
  templateData: unknown;
  eventKind?: string;
  memo: string;
  again?: string;
}): { request: AiRequest; masked: number; names: string[] } {
  const d = aiData(o.template, o.templateData, o.eventKind ?? '');
  const memo = maskMemo(o.memo);
  const again = o.again ? maskMemo(o.again, AI_INPUT_LIMITS.againReason) : null;
  const request: AiRequest = { template: o.template, center_id: o.center_id, post_id: o.post_id, data: d.data, memo: memo.text };
  if (again && again.text) request.again_reason = again.text;
  return { request, masked: d.masked + memo.masked + (again?.masked ?? 0), names: [...new Set([...d.names, ...memo.names, ...(again?.names ?? [])])] };
}

// ── 응답 읽기 ───────────────────────────────────────────

const runId = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);
const triesLeft = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
const draftOf = (v: unknown): AiDraft | null => {
  const o = obj(v);
  if (typeof o.title !== 'string' || typeof o.body !== 'string') return null;
  return { title: o.title, summary: str(o.summary), body: o.body };
};
const hitsOf = (v: unknown): AiHitView[] =>
  (Array.isArray(v) ? v : []).map((x) => {
    const o = obj(x);
    return { rule: str(o.rule), field: str(o.field), sentence: str(o.sentence), match: str(o.match), why: str(o.why) };
  });

/**
 * 함수 응답 본문 → 화면 결과. 모양이 약속과 다르면 error(문장을 지어 채우지 않는다).
 * names: 메모 · 자료에서 찾은 사람 이름 후보 — 성공 응답을 화면에서 다시 검사할 때 쓴다(서버와 같은 규칙).
 */
export function readResponse(body: unknown, status: number | null = 200, names: readonly string[] = []): AiResult {
  const o = obj(body);
  if (o.ok === true) {
    const draft = draftOf(o);
    if (!draft) return { kind: 'failed', reason: 'error', message: '응답 모양이 약속과 다릅니다.', run_id: runId(o.run_id), status };
    const check = aiTextCheck(draft, { knownNames: names });
    if (!check.passed) return { kind: 'rejected', run_id: runId(o.run_id), draft, hits: check.hits, tries_left: triesLeft(o.tries_left), by: 'screen', mode: str(o.mode) || undefined };
    return { kind: 'passed', run_id: runId(o.run_id), draft, tries_left: triesLeft(o.tries_left), mode: str(o.mode) || undefined };
  }
  if (o.ok === false && o.reason === 'rejected') {
    const draft = draftOf(o.draft);
    if (draft) return { kind: 'rejected', run_id: runId(o.run_id), draft, hits: hitsOf(o.hits), tries_left: triesLeft(o.tries_left), by: 'server', mode: str(o.mode) || undefined };
  }
  if (o.ok === false && FAIL_REASONS.includes(o.reason as AiFailReason)) {
    const code = /^[a-z0-9_]{1,60}$/.test(str(o.code)) ? str(o.code) : undefined;
    return { kind: 'failed', reason: o.reason as AiFailReason, message: str(o.message), run_id: runId(o.run_id), status, code, tries_left: triesLeft(o.tries_left) };
  }
  // 약속 모양이 아닌 오류 응답: 상태 번호로만 나눈다
  if (status === 404) return { kind: 'failed', reason: 'off', message: 'AI 글쓰기 함수가 아직 배포되지 않았습니다(ai-write).', run_id: null, status };
  if (status === 504 || status === 546) return { kind: 'failed', reason: 'timeout', message: `HTTP ${status}`, run_id: null, status };
  return { kind: 'failed', reason: 'error', message: status && status !== 200 ? `HTTP ${status}` : '응답 모양이 약속과 다릅니다.', run_id: null, status };
}

/** supabase.functions.invoke 를 불러 결과로 나눈다. 던지지 않는다. */
export async function callAiWrite(supabase: SupabaseClient, request: AiRequest, names: readonly string[] = [], waitMs: number = AI_WAIT_MS): Promise<AiResult> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, waitMs);
  try {
    const { data, error } = await supabase.functions.invoke(AI_FUNCTION, { body: request, signal: ctrl.signal });
    if (!error) return readResponse(data, 200, names);
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      let body: unknown = null;
      try {
        body = await context.clone().json();
      } catch {
        // JSON 이 아닌 오류 본문: 상태 번호로만 나눈다
      }
      return readResponse(body, context.status, names);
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

// ── 운영실 원본 기록(post_sources) ───────────────────────

/** 화면이 글을 저장할 때 post_sources 에 함께 쓰는 AI 문장(계획서 1-E 7C 끝 줄) */
export interface AiUsed {
  run_id: number | null;
  run_ids: (number | null)[];
  title: string;
  summary: string;
  body: string;
  /** 자동 검사를 통과한 문장인가([직접 고쳐 쓰기]로 넣은 불합격 문장은 false) */
  passed: boolean;
}

/** post_sources 한 줄: 입력 · 메모는 가린 값(AI 에 보낸 것과 같은 값) */
export function sourcesRow(postId: number, request: AiRequest, used: AiUsed): Record<string, unknown> {
  return {
    post_id: postId,
    input: { template: request.template, data: request.data },
    memo: request.memo || null,
    ai_output: { run_id: used.run_id, run_ids: used.run_ids, title: used.title, summary: used.summary, body: used.body, passed: used.passed },
  };
}

/** 원장님 확인 화면의 "AI 가 쓴 문장" 칸 문구 */
export const REVIEW_TEXT = {
  title: 'AI 가 쓴 문장',
  passed: '자동 검사를 통과한 AI 문장입니다. 지금 글과 나란히 봅니다.',
  notPassed: '자동 검사를 통과하지 못한 AI 문장을 운영실이 고쳐 썼습니다. 지금 글과 나란히 봅니다.',
  same: '지금 글과 같음',
  changed: '운영실이 고침',
  now: '지금 글',
} as const;

/** post_sources.input 을 확인 화면에 보일 줄로(AI 에 보낸 가린 자료). 모양이 다르면 null — 그때는 칸 이름 그대로 보인다. */
export function inputLines(input: unknown): { label: string; value: string }[] | null {
  const o = obj(input);
  if (o.template !== 'class_open' && o.template !== 'event_notice') return null;
  const d = obj(o.data);
  if (o.template === 'class_open') {
    const list = Array.isArray(d.classes) ? d.classes : [];
    return [{ label: 'AI 에 보낸 반 자료', value: list.map((c) => [str(obj(c).subject), str(obj(c).desc)].filter(Boolean).join(' · ')).join('\n') || '—' }];
  }
  const topics = Array.isArray(d.topics) ? d.topics.map(str) : [];
  return [{ label: 'AI 에 보낸 자료', value: [str(d.kind), ...topics].filter(Boolean).join('\n') || '—' }];
}

/** post_sources.ai_output 을 확인 화면에서 읽기(모양이 다르면 null) */
export function readAiOutput(v: unknown): AiUsed | null {
  const o = obj(v);
  if (typeof o.title !== 'string' || typeof o.body !== 'string') return null;
  return {
    run_id: runId(o.run_id),
    run_ids: Array.isArray(o.run_ids) ? o.run_ids.map(runId) : [],
    title: o.title,
    summary: str(o.summary),
    body: o.body,
    passed: o.passed === true,
  };
}
