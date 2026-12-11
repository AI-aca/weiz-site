/**
 * ai-write 오류 나누기(계획서 1-B 응답 실패 · 1-F 실패 때 화면). 순수 모듈.
 *
 * 응답에는 정해진 reason · code · 정해진 문구만 넣는다. DB · 제미나이 오류의 message · detail · hint 는
 * 응답에도 기록(ai_runs.error_code)에도 넣지 않는다 — 제약 위반 DETAIL 에 기록 줄 내용(가린 메모)이 섞일 수 있다(docs/07, W2 시험 814).
 */

/** 화면이 나누는 이유(W4 와 같은 약속). 'rejected' 는 검사 불합격(응답 모양이 다름) */
export type FailReason =
  | 'off' // AI 꺼짐 · 키 없음 · 틀을 아직 열지 않음
  | 'key' // 제미나이 키 문제(401 · 403 · 404 · 키 무효)
  | 'billing' // 결제 문제(402 · 400 FAILED_PRECONDITION)
  | 'limit_ours' // 우리 상한(ai_limits)
  | 'limit_google' // 구글 한도(429)
  | 'timeout' // 110초 · 504
  | 'blocked' // 안전 · 개인정보 차단
  | 'input' // 요청 값이 잘못됨
  | 'auth' // 로그인 확인 실패(HTTP 401)
  | 'confirm' // 사람 이름 의심에 답이 없음 — AI 를 부르지 않고 물을 낱말(suspects)을 돌려준다(PR #89 4차)
  | 'error'; // 그 밖의 오류(관리자 아님 · DB · 제미나이 500 등)

/** 운영실에게 보이는 문구(계획서 1-F 초안). 화면(W4)이 자기 문구를 쓰면 이 값은 참고용이다. */
export const FAIL_MESSAGE: Readonly<Record<FailReason, string>> = {
  off: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  key: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  billing: '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  limit_ours: '오늘 만들기 횟수를 다 썼습니다. 내일 다시 하거나 직접 써 주세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르거나 직접 써 주세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르거나 직접 써 주세요.',
  blocked: '메모에 개인정보로 보이는 내용이 있어 만들지 못했습니다. 메모를 고치거나 직접 써 주세요.',
  input: '보낸 내용을 확인해 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  confirm: '사람 이름일 수 있는 낱말이 있습니다. 이름인지 답한 뒤 다시 보내 주세요.',
  error: '문장을 만들지 못했습니다. 다시 누르거나 직접 써 주세요.',
};

/** 글 1건당 횟수를 다 썼을 때 문구(사람 · 센터 · 전체 하루 상한과 다름) */
export const POST_LIMIT_MESSAGE = '이 글의 만들기 횟수를 다 썼습니다. 아래 문장을 직접 고쳐 쓰거나 새로 써 주세요.';

export interface Failure {
  reason: FailReason;
  /** 짧은 코드(정해진 낱말만 — 기록 error_code · 원장님 화면용, 60자까지) */
  code: string;
}

/** supabase-js 의 rpc 오류 모양(PostgREST). message · details · hint 는 읽어도 밖으로 내보내지 않는다. */
export interface DbError {
  code?: string | null;
  message?: string | null;
}

const LIMIT_CODES = ['ai_limit_post', 'ai_limit_user', 'ai_limit_center', 'ai_limit_total'] as const;

/**
 * ai_run_begin 오류 → reason(docs/07 "기록 함수" 표). message 는 정해진 낱말과 같은지만 본다(글자를 그대로 내보내지 않음).
 */
export function beginFailure(err: DbError): Failure {
  const message = typeof err?.message === 'string' ? err.message.trim() : '';
  const code = typeof err?.code === 'string' ? err.code : '';
  if (message === 'ai_off') return { reason: 'off', code: 'ai_off' };
  for (const c of LIMIT_CODES) if (message === c) return { reason: 'limit_ours', code: c };
  if (message === 'ai_not_admin') return { reason: 'error', code: 'ai_not_admin' };
  if (code === '23514' || code === '23502') return { reason: 'input', code: `db_${code}` };
  if (code === '42501') return { reason: 'error', code: 'db_42501' };
  return { reason: 'error', code: /^[0-9A-Z]{5}$/.test(code) ? `db_begin_${code}` : 'db_begin' };
}

/** ai_run_finish 오류 → 기록용 코드(응답은 바꾸지 않는다 — 문장은 이미 만들어졌다) */
export function finishFailureCode(err: DbError): string {
  const message = typeof err?.message === 'string' ? err.message.trim() : '';
  const code = typeof err?.code === 'string' ? err.code : '';
  if (message === 'ai_run_not_open' || message === 'ai_bad_outcome') return message;
  return /^[0-9A-Z]{5}$/.test(code) ? `db_finish_${code}` : 'db_finish';
}

// ── 제미나이 오류 ───────────────────────────────────────

/** generateContent 오류 본문(gRPC 모양, 문서 api-errors.md) 또는 Interactions 모양({ error: { code: 'rate_limit_exceeded' } }) */
export interface GeminiErrorBody {
  error?: {
    code?: number | string;
    status?: string;
    details?: { reason?: string; '@type'?: string }[];
  };
}

export interface GeminiFailure extends Failure {
  /** 같은 모델로 한 번 더 시도해도 되나(계획서 1-B: 429 rate · 500 · 503) */
  retry: boolean;
}

/** 오류 본문에서 상태 낱말만 뽑는다(소문자, 영문 · 밑줄만 — 메시지 글은 읽지 않는다) */
export function geminiStatusWord(body: unknown): string {
  const e = (body as GeminiErrorBody | null)?.error;
  const pick = (v: unknown) => (typeof v === 'string' && /^[A-Za-z_]{1,60}$/.test(v) ? v.toLowerCase() : '');
  return pick(e?.status) || pick(e?.code);
}

function detailReasons(body: unknown): string[] {
  const details = (body as GeminiErrorBody | null)?.error?.details;
  if (!Array.isArray(details)) return [];
  return details.map((d) => (typeof d?.reason === 'string' ? d.reason.toUpperCase() : '')).filter(Boolean);
}

/**
 * HTTP 상태 + 오류 본문 → reason(계획서 1-F 표).
 *   401 · 403 · 404 · 400 API_KEY_INVALID → key   402 · 400 FAILED_PRECONDITION → billing   그 밖의 400 → error
 *   429 → limit_google(quota_exceeded 가 아니면 한 번 다시)   500 · 503 → error(한 번 다시)   504 → timeout
 */
export function geminiFailure(status: number, body: unknown): GeminiFailure {
  const word = geminiStatusWord(body);
  const reasons = detailReasons(body);
  const code = (base: string) => (word ? `${base}_${word}` : base).slice(0, 60);
  if (status === 401 || status === 403 || status === 404) return { reason: 'key', code: code(`http_${status}`), retry: false };
  if (status === 402) return { reason: 'billing', code: code('http_402'), retry: false };
  if (status === 400) {
    if (word === 'failed_precondition') return { reason: 'billing', code: code('http_400'), retry: false };
    if (reasons.some((r) => r.startsWith('API_KEY'))) return { reason: 'key', code: 'http_400_api_key', retry: false };
    return { reason: 'error', code: code('http_400'), retry: false };
  }
  if (status === 429) return { reason: 'limit_google', code: code('http_429'), retry: word !== 'quota_exceeded' };
  if (status === 500 || status === 503) return { reason: 'error', code: code(`http_${status}`), retry: true };
  if (status === 504) return { reason: 'timeout', code: code('http_504'), retry: false };
  return { reason: 'error', code: code(`http_${status}`), retry: false };
}

/** 정상 응답(200) 안에서 차단으로 보는 끝 이유(문서 generate-content Candidate.finishReason) → reason 'blocked' */
export const BLOCK_FINISH = ['SAFETY', 'PROHIBITED_CONTENT', 'SPII', 'BLOCKLIST'] as const;
