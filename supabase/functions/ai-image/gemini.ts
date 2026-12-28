/**
 * ai-image 제미나이 부르기 · 응답 해석 · 그림 머리 검사(W-J). 순수 모듈.
 * fetch · 시계 · 쉬기를 받아 쓴다(단위 시험은 가짜 fetch 를 넣는다).
 *
 * - 시간: 그림 + 검사 두 번 부르기 전체에 AI_DEADLINE_MS(110초). 시도마다 남은 시간으로 AbortController. 넘으면 reason timeout.
 * - 다시 시도: 같은 모델로 한 번만(429 quota_exceeded 아님 · 500 · 503, 남은 시간 RETRY_MIN_LEFT_MS 이상).
 * - 2순위: 모델 쪽이 막혔을 때(404 · 429 · 500 · 502 · 503 · 504)만 2순위 모델로 한 번 — 그림과 검사가 따로 넘어간다(원장님 결정 2026-12-28 — _shared/model-fallback.ts).
 * - 키는 x-goog-api-key 머리글에만. 키 · 오류 메시지 글 · 요청 본문 · 그림 base64 를 기록 · 응답 오류에 넣지 않는다.
 * - 오류 나누기는 ai-extract/errors.ts 와 같은 표 · 같은 reason 낱말(서버 함수 폴더끼리 import 하지 않아 여기에 둔다).
 */
import { AI_DEADLINE_MS, ASPECT_RATIO, IMAGE_MAX_BYTES, IMAGE_MIME, RATIO_TOLERANCE, RETRY_MIN_LEFT_MS, RETRY_WAIT_MS } from './config.ts';
import { canFallback, followPrimary, TRIAL_SKIP, TRIAL_SKIP_STATUS, type FallbackTarget, type FallbackUsed } from '../_shared/model-fallback.ts';

export type FailReason =
  | 'off' // AI 꺼짐 · 키 없음
  | 'key' // 제미나이 키 문제
  | 'billing' // 결제 문제
  | 'limit_ours' // 우리 상한(ai_limits image_* · 글 1건당 3번)
  | 'limit_google' // 구글 한도(429)
  | 'timeout' // 110초 · 504
  | 'blocked' // 안전 차단
  | 'input' // 요청 값이 잘못됨
  | 'auth' // 로그인 확인 실패(HTTP 401)
  | 'error'; // 그 밖의 오류(관리자 아님 · 원장님 아님 · DB · 제미나이 500 등)

export interface Failure {
  reason: FailReason;
  /** 짧은 코드(정해진 낱말만 — 기록 error_code, 60자까지) */
  code: string;
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{
  status: number;
  text(): Promise<string>;
}>;

export interface Usage {
  prompt: number | null;
  output: number | null;
  thought: number | null;
}

const NO_USAGE: Usage = { prompt: null, output: null, thought: null };
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

/** usageMetadata(promptTokenCount · candidatesTokenCount · thoughtsTokenCount) */
export function readUsage(json: unknown): Usage {
  const u = (json as { usageMetadata?: Record<string, unknown> } | null)?.usageMetadata;
  if (!u || typeof u !== 'object') return { ...NO_USAGE };
  return { prompt: count(u.promptTokenCount), output: count(u.candidatesTokenCount), thought: count(u.thoughtsTokenCount) };
}

/** 두 번 부른 사용량 더하기(둘 다 없으면 null) */
export function addUsage(a: Usage | null, b: Usage | null): Usage {
  const add = (x: number | null | undefined, y: number | null | undefined) => (x == null && y == null ? null : (x ?? 0) + (y ?? 0));
  return { prompt: add(a?.prompt, b?.prompt), output: add(a?.output, b?.output), thought: add(a?.thought, b?.thought) };
}

// ── 오류 나누기 ─────────────────────────────────────────

interface GeminiErrorBody {
  error?: { code?: number | string; status?: string; details?: { reason?: string }[] };
}

/** 오류 본문에서 상태 낱말만(소문자, 영문 · 밑줄 — 메시지 글은 읽지 않는다) */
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

/** HTTP 상태 + 오류 본문 → reason(ai-extract/errors.ts geminiFailure 와 같은 표) */
export function geminiFailure(status: number, body: unknown): Failure & { retry: boolean } {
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

/** 정상 응답(200) 안에서 차단으로 보는 끝 이유 */
export const BLOCK_FINISH = ['SAFETY', 'PROHIBITED_CONTENT', 'SPII', 'BLOCKLIST', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT'] as const;

// ── 부르기 ─────────────────────────────────────────────

export type CallResult =
  | { ok: true; json: unknown; status: number; usage: Usage; attempts: number; fallback?: FallbackUsed }
  | { ok: false; failure: Failure; status: number | null; usage: Usage | null; attempts: number; fallback?: FallbackUsed };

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
  /** 이 부르기가 끝나야 하는 시각(Date.now 기준) */
  deadline: number;
}

const isAbort = (err: unknown) => typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError';

/** 한 번 부르고(필요하면 같은 모델로 한 번 더, 그래도 모델 쪽이 막히면 2순위로 한 번) 200 이면 JSON 을 돌려준다. 던지지 않는다. */
export async function postGemini(o: CallOptions): Promise<CallResult> {
  const payload = JSON.stringify(o.body);
  let attempts = 0;
  // 2순위로 넘어간 뒤에만 채운다(결과에 fallback 으로 붙음)
  let url = o.url;
  let used: FallbackUsed | undefined;
  // 넘어가기 전 1순위 오류(2순위가 키 · 결제로 막히면 이 오류를 안내한다)
  let first: { failure: Failure; status: number } | undefined;
  const done = (r: CallResult): CallResult => (used ? { ...r, fallback: used } : r);
  if (o.skipPrimary) {
    first = { failure: { reason: 'error', code: TRIAL_SKIP }, status: TRIAL_SKIP_STATUS };
    // 1순위에 쓴 시간이 없으므로 "30초 남음" 조건을 보지 않는다(남은 시간 안에서 부른다)
    if (!o.fallback) return { ok: false, ...first, usage: null, attempts };
    used = { model: o.fallback.model, from_error: TRIAL_SKIP };
    url = o.fallback.url;
  }
  for (;;) {
    attempts += 1;
    const left = o.deadline - o.now();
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
      if (json === null) return done({ ok: false, failure: { reason: 'error', code: 'bad_response_json' }, status, usage: null, attempts });
      return done({ ok: true, json, status, usage: readUsage(json), attempts });
    }
    const f = geminiFailure(status, json);
    if (!used && f.retry && attempts === 1 && o.deadline - o.now() >= RETRY_MIN_LEFT_MS + RETRY_WAIT_MS) {
      await o.sleep(RETRY_WAIT_MS);
      continue;
    }
    if (!used && o.fallback && canFallback(status, o.deadline - o.now())) {
      first = { failure: { reason: f.reason, code: f.code }, status };
      used = { model: o.fallback.model, from_error: f.code };
      url = o.fallback.url;
      continue;
    }
    const usage = json ? readUsage(json) : null;
    if (used && first && followPrimary(first.status, f.reason)) {
      used = { ...used, error: f.code };
      return done({ ok: false, ...first, usage, attempts });
    }
    return done({ ok: false, failure: { reason: f.reason, code: f.code }, status, usage, attempts });
  }
}

/** 기본 시간 한도로 끝 시각 */
export const deadlineFrom = (start: number, ms = AI_DEADLINE_MS) => start + ms;

// ── 응답 해석 ───────────────────────────────────────────

type Part = { text?: unknown; thought?: unknown; inlineData?: { mimeType?: unknown; data?: unknown } };
type Root = {
  promptFeedback?: { blockReason?: unknown };
  candidates?: { finishReason?: unknown; content?: { parts?: Part[] } }[];
};

const word = (v: unknown) => (typeof v === 'string' && /^[A-Z_]{1,40}$/.test(v) ? v : '');

/** 공통: 차단 · 끝 이유 · 조각 목록 */
function partsOf(json: unknown): { ok: true; parts: Part[] } | { ok: false; failure: Failure } {
  const root = (json ?? {}) as Root;
  const block = word(root.promptFeedback?.blockReason);
  if (block) return { ok: false, failure: { reason: 'blocked', code: `prompt_${block.toLowerCase()}` } };
  const cand = Array.isArray(root.candidates) ? root.candidates[0] : undefined;
  if (!cand) return { ok: false, failure: { reason: 'error', code: 'no_candidate' } };
  const finish = word(cand.finishReason);
  if ((BLOCK_FINISH as readonly string[]).includes(finish)) return { ok: false, failure: { reason: 'blocked', code: `finish_${finish.toLowerCase()}` } };
  if (finish && finish !== 'STOP') return { ok: false, failure: { reason: 'error', code: `finish_${finish.toLowerCase()}` } };
  return { ok: true, parts: Array.isArray(cand.content?.parts) ? cand.content.parts : [] };
}

export type ImageParsed = { ok: true; mime: string; data: string } | { ok: false; failure: Failure };

/** 그림 응답: 생각 조각이 아닌 첫 inlineData(그림) 하나 */
export function parseImageOk(json: unknown): ImageParsed {
  const p = partsOf(json);
  if (!p.ok) return p;
  const part = p.parts.find((x) => x && x.thought !== true && x.inlineData && typeof x.inlineData.data === 'string');
  if (!part?.inlineData) return { ok: false, failure: { reason: 'error', code: 'no_image' } };
  const mime = typeof part.inlineData.mimeType === 'string' ? part.inlineData.mimeType.toLowerCase() : '';
  return { ok: true, mime, data: String(part.inlineData.data) };
}

export interface CheckResult {
  has_person: boolean;
  has_text: boolean;
  has_logo: boolean;
  edge_navy: boolean;
  reason: string;
}

export type CheckParsed = { ok: true; check: CheckResult } | { ok: false; failure: Failure };

/** 검사 응답: 정해진 JSON 모양(참거짓 넷 + 까닭). 모양이 다르면 오류(그림을 돌려주지 않는다) */
export function parseCheckOk(json: unknown): CheckParsed {
  const p = partsOf(json);
  if (!p.ok) return p;
  const text = p.parts
    .filter((x) => x && x.thought !== true && typeof x.text === 'string')
    .map((x) => x.text as string)
    .join('');
  if (!text.trim()) return { ok: false, failure: { reason: 'error', code: 'check_empty' } };
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, failure: { reason: 'error', code: 'check_bad_json' } };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, failure: { reason: 'error', code: 'check_bad_shape' } };
  const keys = ['has_person', 'has_text', 'has_logo', 'edge_navy'] as const;
  if (keys.some((k) => typeof data[k] !== 'boolean')) return { ok: false, failure: { reason: 'error', code: 'check_bad_shape' } };
  const reason = typeof data.reason === 'string' ? [...data.reason].slice(0, 200).join('') : '';
  return {
    ok: true,
    check: { has_person: data.has_person as boolean, has_text: data.has_text as boolean, has_logo: data.has_logo as boolean, edge_navy: data.edge_navy as boolean, reason },
  };
}

// ── 그림 머리 검사(외부 패키지 없이 바이트만 읽음) ──────────────

/** base64 → 디코드 바이트 수(머리 · 꼬리 = 수만 셈) */
export function base64Bytes(b64: string): number {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/** base64 앞부분만 바이트로(머리 읽기용 — 큰 그림 전체를 풀지 않는다) */
export function headBytes(b64: string, max = 65_536): Uint8Array {
  const chars = Math.min(b64.length, Math.ceil(max / 3) * 4);
  const bin = atob(b64.slice(0, chars - (chars % 4)));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const u16le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** 바이트 머리 → 형식 · 크기. 모르는 형식 · 잘린 머리면 null */
export function imageInfo(b: Uint8Array): { mime: string; width: number; height: number } | null {
  // PNG: 8바이트 표시 + IHDR(가로 · 세로 4바이트씩)
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && ascii(b, 12, 4) === 'IHDR') {
    return { mime: 'image/png', width: u32be(b, 16), height: u32be(b, 20) };
  }
  // JPEG: SOF0~SOF15(C4 · C8 · CC 제외) 조각에서 세로 · 가로
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = u16be(b, i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { mime: 'image/jpeg', width: u16be(b, i + 7), height: u16be(b, i + 5) };
      }
      i += 2 + len;
    }
    return null;
  }
  // WEBP: RIFF....WEBP + VP8 / VP8L / VP8X
  if (b.length >= 30 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') {
    const kind = ascii(b, 12, 4);
    if (kind === 'VP8 ') return { mime: 'image/webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { mime: 'image/webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { mime: 'image/webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  }
  return null;
}

export type ShapeResult = { ok: true; mime: string; width: number; height: number; bytes: number } | { ok: false; code: string };

const TARGET_RATIO = (() => {
  const [w, h] = ASPECT_RATIO.split(':').map(Number);
  return w / h;
})();

/** 받은 그림 검사: 형식(머리 바이트와 mime 이 같음) · 크기 상한 · 3:2 비율(±5%) */
export function checkShape(mime: string, data: string): ShapeResult {
  if (!(IMAGE_MIME as readonly string[]).includes(mime)) return { ok: false, code: 'bad_mime' };
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data.slice(0, 4096)) || data.length % 4 !== 0) return { ok: false, code: 'bad_base64' };
  const bytes = base64Bytes(data);
  if (bytes <= 0) return { ok: false, code: 'empty_image' };
  if (bytes > IMAGE_MAX_BYTES) return { ok: false, code: 'too_large' };
  let info: ReturnType<typeof imageInfo>;
  try {
    info = imageInfo(headBytes(data));
  } catch {
    return { ok: false, code: 'bad_base64' };
  }
  if (!info || info.mime !== mime) return { ok: false, code: 'mime_mismatch' };
  if (info.width <= 0 || info.height <= 0) return { ok: false, code: 'bad_size' };
  const ratio = info.width / info.height;
  if (Math.abs(ratio - TARGET_RATIO) / TARGET_RATIO > RATIO_TOLERANCE) return { ok: false, code: 'bad_ratio' };
  return { ok: true, mime, width: info.width, height: info.height, bytes };
}
