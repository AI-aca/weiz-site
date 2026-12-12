/**
 * ai-extract 오류 나누기(ai-write/errors.ts 와 같은 약속 · 같은 reason 낱말). 순수 모듈.
 * 서버 함수 폴더끼리 import 하지 않는다(배포가 다른 함수 폴더를 함께 올리는지 미확인 — _shared 복사본 방식과 같은 이유).
 *
 * 응답에는 정해진 reason · code · 정해진 문구만 넣는다. DB · 제미나이 오류의 message · detail · hint 는
 * 응답에도 기록(ai_runs.error_code)에도 넣지 않는다(제약 위반 DETAIL 에 기록 줄 내용이 섞일 수 있다 — docs/07).
 */

/** 화면이 나누는 이유(ai-write 와 같은 낱말). 'rejected' 는 문장 검사 불합격(응답 모양이 다름) */
export type FailReason =
  | 'off' // AI 꺼짐 · 키 없음 · 파일 받기 닫힘
  | 'key' // 제미나이 키 문제(401 · 403 · 404 · 키 무효)
  | 'billing' // 결제 문제(402 · 400 FAILED_PRECONDITION)
  | 'limit_ours' // 우리 상한(ai_limits extract_*)
  | 'limit_google' // 구글 한도(429)
  | 'timeout' // 110초 · 504
  | 'blocked' // 안전 · 개인정보 차단
  | 'input' // 요청 값이 잘못됨(크기 · 형식 포함)
  | 'auth' // 로그인 확인 실패(HTTP 401)
  | 'confirm' // 사람 이름 의심에 답이 없음 — AI 를 부르지 않고 물을 낱말(suspects)을 돌려준다
  | 'error'; // 그 밖의 오류(관리자 아님 · DB · 제미나이 500 등)

/** 운영실에게 보이는 문구(화면 W-H 가 자기 문구를 쓰면 참고용) */
export const FAIL_MESSAGE: Readonly<Record<FailReason, string>> = {
  off: '지금은 자료 읽기를 쓸 수 없습니다. 칸에 직접 넣어 주세요.',
  key: '지금은 자료 읽기를 쓸 수 없습니다. 칸에 직접 넣어 주세요.',
  billing: '지금은 자료 읽기를 쓸 수 없습니다. 칸에 직접 넣어 주세요.',
  limit_ours: '오늘 자료 읽기 횟수를 다 썼습니다. 내일 다시 하거나 칸에 직접 넣어 주세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르거나 칸에 직접 넣어 주세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르거나 칸에 직접 넣어 주세요.',
  blocked: '자료에 개인정보로 보이는 내용이 있어 읽지 못했습니다. 학생 이름 · 전화번호를 지운 자료로 다시 올려 주세요.',
  input: '보낸 자료를 확인해 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  confirm: '사람 이름일 수 있는 낱말이 있습니다. 이름인지 답한 뒤 다시 보내 주세요.',
  error: '자료를 읽지 못했습니다. 다시 누르거나 칸에 직접 넣어 주세요.',
};

export interface Failure {
  reason: FailReason;
  /** 짧은 코드(정해진 낱말만 — 기록 error_code, 60자까지) */
  code: string;
}

/** supabase-js 의 rpc 오류 모양(PostgREST). message · details · hint 는 읽어도 밖으로 내보내지 않는다. */
export interface DbError {
  code?: string | null;
  message?: string | null;
}

/** 자료 읽기(purpose extract)는 글 1건당 횟수를 세지 않는다(묶음 AE) — ai_limit_post 는 오지 않지만 오면 같은 상한으로 읽는다 */
const LIMIT_CODES = ['ai_limit_post', 'ai_limit_user', 'ai_limit_center', 'ai_limit_total'] as const;

/** ai_run_begin 오류 → reason(docs/07 "기록 함수" 표 · 묶음 AE ai_bad_purpose). message 는 정해진 낱말과 같은지만 본다 */
export function beginFailure(err: DbError): Failure {
  const message = typeof err?.message === 'string' ? err.message.trim() : '';
  const code = typeof err?.code === 'string' ? err.code : '';
  if (message === 'ai_off') return { reason: 'off', code: 'ai_off' };
  for (const c of LIMIT_CODES) if (message === c) return { reason: 'limit_ours', code: c };
  if (message === 'ai_not_admin') return { reason: 'error', code: 'ai_not_admin' };
  if (message === 'ai_bad_purpose') return { reason: 'error', code: 'ai_bad_purpose' };
  if (code === '23514' || code === '23502') return { reason: 'input', code: `db_${code}` };
  if (code === '42501') return { reason: 'error', code: 'db_42501' };
  return { reason: 'error', code: /^[0-9A-Z]{5}$/.test(code) ? `db_begin_${code}` : 'db_begin' };
}

/** ai_run_finish 오류 → 기록용 코드(응답은 바꾸지 않는다) */
export function finishFailureCode(err: DbError): string {
  const message = typeof err?.message === 'string' ? err.message.trim() : '';
  const code = typeof err?.code === 'string' ? err.code : '';
  if (message === 'ai_run_not_open' || message === 'ai_bad_outcome') return message;
  return /^[0-9A-Z]{5}$/.test(code) ? `db_finish_${code}` : 'db_finish';
}

// ── 제미나이 오류 ───────────────────────────────────────

interface GeminiErrorBody {
  error?: {
    code?: number | string;
    status?: string;
    details?: { reason?: string }[];
  };
}

export interface GeminiFailure extends Failure {
  /** 같은 모델로 한 번 더 시도해도 되나(429 rate · 500 · 503) */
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

/** HTTP 상태 + 오류 본문 → reason(ai-write/errors.ts geminiFailure 와 같은 표) */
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
  if (status === 413) return { reason: 'input', code: 'http_413', retry: false };
  if (status === 429) return { reason: 'limit_google', code: code('http_429'), retry: word !== 'quota_exceeded' };
  if (status === 500 || status === 503) return { reason: 'error', code: code(`http_${status}`), retry: true };
  if (status === 504) return { reason: 'timeout', code: code('http_504'), retry: false };
  return { reason: 'error', code: code(`http_${status}`), retry: false };
}

/** 정상 응답(200) 안에서 차단으로 보는 끝 이유 → reason 'blocked' */
export const BLOCK_FINISH = ['SAFETY', 'PROHIBITED_CONTENT', 'SPII', 'BLOCKLIST'] as const;
