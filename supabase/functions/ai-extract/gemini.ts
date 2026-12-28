/**
 * 제미나이 generateContent 부르기 · 응답 해석(ai-write/gemini.ts 와 같은 길 — 시간 · 다시 시도 · 오류 나누기). 순수 모듈.
 * fetch · 시계 · 쉬기를 받아 쓴다(단위 시험은 가짜 fetch 를 넣어 요청 본문 · 머리글 · 다시 시도를 본다).
 *
 * - 시간: 전체 AI_DEADLINE_MS(110초). 시도마다 남은 시간으로 AbortController 를 건다. 넘으면 reason timeout.
 * - 다시 시도: 같은 모델로 한 번만(429 quota_exceeded 아님 · 500 · 503, 남은 시간 RETRY_MIN_LEFT_MS 이상).
 * - 2순위: 모델 쪽이 막혔을 때(404 · 429 · 500 · 502 · 503 · 504)만 2순위 모델로 한 번(원장님 결정 2026-12-28 — _shared/model-fallback.ts). 결과의 fallback 에 남는다.
 * - 키는 x-goog-api-key 머리글에만 싣는다. 키 · 오류 메시지 글 · 요청 본문(파일 base64 포함)을 기록 · 응답에 넣지 않는다.
 * - 200 이 아닌 응답은 서버 진단 줄(diagLine — 모델 · 상태 · error.status · error.message 앞 160자, 키 모양 · 키 값은 가림)만 log 로 남긴다.
 *   클라이언트 응답 · ai_runs 기록에는 지금처럼 짧은 code 만 간다.
 * - 응답 JSON 의 모양(칸 · 길이)은 여기서 고치지 않고 verify.ts 가 정리 · 맞대기 한다. 여기서는 객체인지만 본다.
 */
import { AI_DEADLINE_MS, RETRY_MIN_LEFT_MS, RETRY_WAIT_MS } from './config.ts';
import { canFallback, followPrimary, TRIAL_SKIP, TRIAL_SKIP_STATUS, type FallbackTarget, type FallbackUsed } from '../_shared/model-fallback.ts';
import { BLOCK_FINISH, geminiFailure, type Failure } from './errors.ts';

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  status: number;
  text(): Promise<string>;
}>;

export interface Usage {
  prompt: number | null;
  output: number | null;
  thought: number | null;
}

export type GeminiResult =
  | { ok: true; raw: Record<string, unknown>; status: number; usage: Usage; attempts: number; fallback?: FallbackUsed }
  | { ok: false; failure: Failure; status: number | null; usage: Usage | null; attempts: number; fallback?: FallbackUsed };

const NO_USAGE: Usage = { prompt: null, output: null, thought: null };

function count(v: unknown): number | null {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
}

/** usageMetadata(문서: promptTokenCount · candidatesTokenCount · thoughtsTokenCount) */
export function readUsage(json: unknown): Usage {
  const u = (json as { usageMetadata?: Record<string, unknown> } | null)?.usageMetadata;
  if (!u || typeof u !== 'object') return { ...NO_USAGE };
  return { prompt: count(u.promptTokenCount), output: count(u.candidatesTokenCount), thought: count(u.thoughtsTokenCount) };
}

type Parsed = { ok: true; raw: Record<string, unknown> } | { ok: false; failure: Failure };

const word = (v: unknown) => (typeof v === 'string' && /^[A-Z_]{1,40}$/.test(v) ? v : '');

/**
 * 200 응답 본문 해석. 차단(promptFeedback.blockReason · finishReason SAFETY 등) → blocked,
 * 끝 이유가 STOP 이 아님 · 글 없음 · JSON 아님 · 객체 아님 → error. 생각 요약(thought: true) 조각은 읽지 않는다.
 */
export function parseGeminiOk(json: unknown): Parsed {
  const root = (json ?? {}) as {
    promptFeedback?: { blockReason?: unknown };
    candidates?: { finishReason?: unknown; content?: { parts?: { text?: unknown; thought?: unknown }[] } }[];
  };
  const block = word(root.promptFeedback?.blockReason);
  if (block) return { ok: false, failure: { reason: 'blocked', code: `prompt_${block.toLowerCase()}` } };

  const cand = Array.isArray(root.candidates) ? root.candidates[0] : undefined;
  if (!cand) return { ok: false, failure: { reason: 'error', code: 'no_candidate' } };
  const finish = word(cand.finishReason);
  if ((BLOCK_FINISH as readonly string[]).includes(finish)) return { ok: false, failure: { reason: 'blocked', code: `finish_${finish.toLowerCase()}` } };
  if (finish && finish !== 'STOP') return { ok: false, failure: { reason: 'error', code: `finish_${finish.toLowerCase()}` } };

  const parts = Array.isArray(cand.content?.parts) ? cand.content.parts : [];
  const text = parts
    .filter((p) => p && p.thought !== true && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('');
  if (!text.trim()) return { ok: false, failure: { reason: 'error', code: 'empty_output' } };

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, failure: { reason: 'error', code: 'bad_output_json' } };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, failure: { reason: 'error', code: 'bad_output_shape' } };
  return { ok: true, raw: data as Record<string, unknown> };
}

export interface CallOptions {
  fetch: FetchLike;
  url: string;
  /** live 에서만. fake 는 빈 글 */
  apiKey: string;
  body: Record<string, unknown>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** 1순위가 막혔을 때 부를 2순위(_shared/model-fallback.ts). 없으면 넘어가지 않는다 */
  fallback?: FallbackTarget;
  /** 시험 스위치(_shared/model-fallback.ts skipPrimary): 1순위를 부르지 않고 503 을 받은 것으로 다룬다 */
  skipPrimary?: boolean;
  /** 시험용(기본 AI_DEADLINE_MS) */
  deadlineMs?: number;
  /** 서버 진단 줄을 남길 곳(기본 console.error). 시험은 가짜를 넣어 키가 나오지 않는지 본다 */
  log?: (line: string) => void;
}

/** 부르는 주소(…/models/{모델}:generateContent)에서 모델 이름. 모양이 다르면 '-' */
const modelOf = (url: string): string => /\/models\/([\w.-]+):/.exec(url)?.[1] ?? '-';

/** 진단 줄에 싣는 오류 메시지 글자 수 */
export const DIAG_MESSAGE_MAX = 160;

/**
 * 200 이 아닌 제미나이 응답의 서버 진단 줄(console 에만 — 응답 · 기록에는 넣지 않는다). model 은 그때 부른 모델(1순위 · 2순위).
 * error.status 는 대문자 낱말만, error.message 는 제어 글자를 빈칸으로 바꾸고 앞 DIAG_MESSAGE_MAX 자만.
 * 키 값(apiKey)과 키 모양(AIza…)은 [키] 로 가린다. 요청 본문 · 머리글은 싣지 않는다.
 */
export function diagLine(model: string, status: number, json: unknown, apiKey: string): string {
  const err = (json as { error?: { status?: unknown; message?: unknown } } | null)?.error;
  const word = typeof err?.status === 'string' && /^[A-Z_]{1,40}$/.test(err.status) ? err.status : '-';
  let msg = typeof err?.message === 'string' ? err.message : '';
  const key = apiKey.trim();
  if (key) msg = msg.split(key).join('[키]');
  msg = msg.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[키]').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ');
  msg = [...msg].slice(0, DIAG_MESSAGE_MAX).join('');
  if (key && msg.includes(key)) msg = '[가림]';
  return `ai-extract: gemini_http model=${model} status=${status} error=${word} message=${JSON.stringify(msg)}`;
}

function isAbort(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError';
}

/** 한 번 부르고(필요하면 같은 모델로 한 번 더, 그래도 모델 쪽이 막히면 2순위로 한 번) 결과를 돌려준다. 던지지 않는다. */
export async function callGemini(o: CallOptions): Promise<GeminiResult> {
  const start = o.now();
  const deadline = start + (o.deadlineMs ?? AI_DEADLINE_MS);
  const payload = JSON.stringify(o.body);
  let attempts = 0;
  // 2순위로 넘어간 뒤에만 채운다(결과에 fallback 으로 붙음)
  let url = o.url;
  let used: FallbackUsed | undefined;
  // 넘어가기 전 1순위 오류(2순위가 키 · 결제로 막히면 이 오류를 안내한다)
  let first: { failure: Failure; status: number } | undefined;
  const done = (r: GeminiResult): GeminiResult => (used ? { ...r, fallback: used } : r);
  if (o.skipPrimary) {
    first = { failure: { reason: 'error', code: TRIAL_SKIP }, status: TRIAL_SKIP_STATUS };
    // 1순위에 쓴 시간이 없으므로 "30초 남음" 조건을 보지 않는다(남은 시간 안에서 부른다)
    if (!o.fallback) return { ok: false, ...first, usage: null, attempts };
    used = { model: o.fallback.model, from_error: TRIAL_SKIP };
    url = o.fallback.url;
  }

  for (;;) {
    attempts += 1;
    const left = deadline - o.now();
    if (left <= 0) return done({ ok: false, failure: { reason: 'timeout', code: 'deadline' }, status: null, usage: null, attempts });

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), left);
    let status: number;
    let raw: string;
    try {
      const res = await o.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': o.apiKey },
        body: payload,
        signal: ctrl.signal,
      });
      status = res.status;
      raw = await res.text();
    } catch (err) {
      clearTimeout(timer);
      if (isAbort(err) || ctrl.signal.aborted) return done({ ok: false, failure: { reason: 'timeout', code: 'abort' }, status: null, usage: null, attempts });
      return done({ ok: false, failure: { reason: 'error', code: 'network' }, status: null, usage: null, attempts });
    }
    clearTimeout(timer);

    let json: unknown = null;
    try {
      json = raw ? JSON.parse(raw) : null;
    } catch {
      json = null;
    }

    if (status === 200) {
      const usage = readUsage(json);
      if (json === null) return done({ ok: false, failure: { reason: 'error', code: 'bad_response_json' }, status, usage, attempts });
      const parsed = parseGeminiOk(json);
      if (parsed.ok) return done({ ok: true, raw: parsed.raw, status, usage, attempts });
      return done({ ok: false, failure: parsed.failure, status, usage, attempts });
    }

    const f = geminiFailure(status, json);
    (o.log ?? ((line: string) => console.error(line)))(diagLine(modelOf(url), status, json, o.apiKey));
    const failure: Failure = { reason: f.reason, code: f.code };
    if (!used && f.retry && attempts === 1 && deadline - o.now() >= RETRY_MIN_LEFT_MS + RETRY_WAIT_MS) {
      await o.sleep(RETRY_WAIT_MS);
      continue;
    }
    if (!used && o.fallback && canFallback(status, deadline - o.now())) {
      first = { failure: failure, status };
      used = { model: o.fallback.model, from_error: f.code };
      url = o.fallback.url;
      continue;
    }
    const usage = json ? readUsage(json) : null;
    if (used && first && followPrimary(first.status, f.reason)) {
      used = { ...used, error: f.code };
      return done({ ok: false, ...first, usage, attempts });
    }
    return done({ ok: false, failure, status, usage, attempts });
  }
}
