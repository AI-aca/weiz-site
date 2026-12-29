/**
 * 제미나이 generateContent 부르기 · 응답 해석(계획서 1-B). SDK 없이 REST fetch. 순수 모듈(fetch · 시계 · 쉬기를 받아 씀 — 시험은 가짜).
 *
 * - 시간: 전체 AI_DEADLINE_MS(110초). 시도마다 남은 시간으로 AbortController 를 건다. 넘으면 reason timeout.
 * - 다시 시도: 같은 모델로 한 번만. 429(quota_exceeded 가 아닐 때) · 500 · 503 이고 남은 시간이 RETRY_MIN_LEFT_MS 이상일 때.
 *   400 · 401 · 402 · 403 · 404 · 504 · 차단 · 모양 오류는 다시 하지 않는다.
 * - 2순위: 모델 쪽이 막혔을 때(404 · 429 · 500 · 502 · 503 · 504)만 2순위 모델로 한 번(원장님 결정 2026-12-28 — _shared/model-fallback.ts). 결과의 fallback 에 남는다.
 * - 키는 x-goog-api-key 머리글에만 싣는다. 키 · 오류 메시지 글을 기록 · 응답에 넣지 않는다.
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

export interface AiDraftParts {
  title: string;
  summary: string;
  /** 문단. 소제목 붙은 단락 모양(sections)이면 단락 글(text)을 차례대로 담는다 */
  paragraphs: string[];
  /** 소제목 붙은 단락(입시정보 admission_info — 입시정보 계획서 1-E). 응답 모양이 'sections' 일 때만 있다 */
  sections?: { heading: string; text: string }[];
  /** 응답 JSON 그대로(모양 'raw' — 수업 살펴보기 class_look 은 look-check.ts 가 읽는다). 다른 모양에는 없다 */
  raw?: unknown;
}

/** 응답 모양: paragraphs(학급개설안내 · 설명회 · 간담회) / sections(입시정보) / raw(수업 살펴보기 — JSON 객체면 그대로 넘김) */
export type DraftShape = 'paragraphs' | 'sections' | 'raw';

export type GeminiResult =
  | { ok: true; draft: AiDraftParts; status: number; usage: Usage; attempts: number; fallback?: FallbackUsed }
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

type Parsed = { ok: true; draft: AiDraftParts } | { ok: false; failure: Failure };

const word = (v: unknown) => (typeof v === 'string' && /^[A-Z_]{1,40}$/.test(v) ? v : '');

/**
 * 200 응답 본문 해석. 차단(promptFeedback.blockReason · finishReason SAFETY 등) → blocked,
 * 끝 이유가 STOP 이 아님 · 글 없음 · JSON 아님 · 모양 다름 → error. 생각 요약(thought: true) 조각은 읽지 않는다.
 */
export function parseGeminiOk(json: unknown, shape: DraftShape = 'paragraphs'): Parsed {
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
  if (shape === 'raw') {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, failure: { reason: 'error', code: 'bad_output_shape' } };
    return { ok: true, draft: { title: '', summary: '', paragraphs: [], raw: data } };
  }
  const d = data as { title?: unknown; summary?: unknown; paragraphs?: unknown; sections?: unknown };
  if (shape === 'sections') {
    // 소제목 · 단락 글이 글자인지만 본다. 수 · 빈 소제목 · 길이는 aiTextCheck 가 본다(불합격 — 모양 오류가 아님)
    const secs = d && typeof d === 'object' ? d.sections : undefined;
    const isSection = (x: unknown): x is { heading: string; text: string } =>
      !!x && typeof x === 'object' && typeof (x as { heading?: unknown }).heading === 'string' && typeof (x as { text?: unknown }).text === 'string';
    if (!d || typeof d !== 'object' || typeof d.title !== 'string' || typeof d.summary !== 'string' || !Array.isArray(secs) || secs.length === 0 || !secs.every(isSection)) {
      return { ok: false, failure: { reason: 'error', code: 'bad_output_shape' } };
    }
    const sections = secs.map((x) => ({ heading: x.heading, text: x.text }));
    return { ok: true, draft: { title: d.title, summary: d.summary, paragraphs: sections.map((x) => x.text), sections } };
  }
  if (
    !d ||
    typeof d !== 'object' ||
    typeof d.title !== 'string' ||
    typeof d.summary !== 'string' ||
    !Array.isArray(d.paragraphs) ||
    d.paragraphs.length === 0 ||
    !d.paragraphs.every((p) => typeof p === 'string')
  ) {
    return { ok: false, failure: { reason: 'error', code: 'bad_output_shape' } };
  }
  return { ok: true, draft: { title: d.title, summary: d.summary, paragraphs: d.paragraphs as string[] } };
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
  /** 2순위로 넘어갈 때 남아 있어야 하는 시간(기본 FALLBACK_MIN_LEFT_MS — 시간 한도가 짧은 whub-ingest 말투 다듬기만 줄인다) */
  fallbackMinLeftMs?: number;
  /** 시험 스위치(_shared/model-fallback.ts skipPrimary): 1순위를 부르지 않고 503 을 받은 것으로 다룬다 */
  skipPrimary?: boolean;
  /** 시험용(기본 AI_DEADLINE_MS) */
  deadlineMs?: number;
  /** 응답 모양(기본 paragraphs) */
  shape?: DraftShape;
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
      const parsed = parseGeminiOk(json, o.shape);
      if (parsed.ok) return done({ ok: true, draft: parsed.draft, status, usage, attempts });
      return done({ ok: false, failure: parsed.failure, status, usage, attempts });
    }

    const f = geminiFailure(status, json);
    const failure: Failure = { reason: f.reason, code: f.code };
    if (!used && f.retry && attempts === 1 && deadline - o.now() >= RETRY_MIN_LEFT_MS + RETRY_WAIT_MS) {
      await o.sleep(RETRY_WAIT_MS);
      continue;
    }
    if (!used && o.fallback && canFallback(status, deadline - o.now(), o.fallbackMinLeftMs)) {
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
