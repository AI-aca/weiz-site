/**
 * whub-ingest 서명 검증(설계 design-prep.md 2.1 auth.ts · 5.2-3). 순수 모듈 — 표준 Web Crypto(crypto.subtle)만 쓴다(Deno · Node 둘 다).
 *
 * W-HUB 송신 규격(합의 2026-12-13)
 *   x-whub-timestamp : 보낸 시각(Unix 초, 정수). 받는 쪽 시각과 ±300초(TIMESTAMP_TOLERANCE_SEC) 안이어야 한다
 *   x-whub-signature : HMAC-SHA256(secret, `${timestamp}.${원문 본문 바이트}`) 의 16진수 64자
 *                      "abcd…"(64자) 와 "sha256=abcd…" 둘 다 받는다
 * 비교는 상수 시간(safeEqual — rebuild-site/decide.ts 와 같은 꼴). 비밀 값 · 서명 값은 기록 · 응답에 넣지 않는다.
 */
import { TIMESTAMP_TOLERANCE_SEC } from './config.ts';

const enc = new TextEncoder();

/** 같은 길이 비교에서 시간 차로 값을 추측하지 못하게 끝까지 비교한다(rebuild-site/decide.ts safeEqual 과 같음). */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const bytesOf = (v: Uint8Array | string): Uint8Array => (typeof v === 'string' ? enc.encode(v) : v);
/** Web Crypto 가 받는 ArrayBuffer 로(Uint8Array 가 큰 버퍼의 일부여도 그 부분만) */
const bufferOf = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

/** SHA-256 16진수(소문자 64자) */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', bufferOf(bytesOf(data))));
}

/** HMAC-SHA256(secret, `${timestamp}.` + rawBody) 16진수(소문자 64자) */
export async function hmacHex(secret: string, timestamp: string, rawBody: Uint8Array | string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', bufferOf(enc.encode(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const head = enc.encode(`${timestamp}.`);
  const body = bytesOf(rawBody);
  const msg = new Uint8Array(head.length + body.length);
  msg.set(head, 0);
  msg.set(body, head.length);
  return toHex(await crypto.subtle.sign('HMAC', key, bufferOf(msg)));
}

/** 서명 머리 값 정리: 앞뒤 빈칸 · "sha256=" 머리를 떼고 소문자로. 16진수 64자가 아니면 null */
export function normalizeSignature(header: string | null | undefined): string | null {
  let s = (header ?? '').trim();
  if (/^sha256=/i.test(s)) s = s.slice(7);
  s = s.toLowerCase();
  return /^[0-9a-f]{64}$/.test(s) ? s : null;
}

export type AuthCode = 'missing_signature' | 'bad_timestamp' | 'timestamp_expired' | 'bad_signature';

export interface VerifyInput {
  rawBody: Uint8Array | string;
  timestamp: string | null | undefined;
  signature: string | null | undefined;
  secret: string;
  /** 지금 시각(Unix 초) */
  nowSec: number;
}

/** 서명 · 시각 검증. 통과면 { ok: true }, 아니면 401 로 돌려보낼 코드. */
export async function verifyHmac(input: VerifyInput): Promise<{ ok: true } | { ok: false; code: AuthCode }> {
  const tsRaw = (input.timestamp ?? '').trim();
  if (!tsRaw || !(input.signature ?? '').trim()) return { ok: false, code: 'missing_signature' };
  if (!/^\d{1,12}$/.test(tsRaw)) return { ok: false, code: 'bad_timestamp' };
  const ts = Number(tsRaw);
  if (Math.abs(Math.floor(input.nowSec) - ts) > TIMESTAMP_TOLERANCE_SEC) return { ok: false, code: 'timestamp_expired' };
  const given = normalizeSignature(input.signature);
  if (!given) return { ok: false, code: 'bad_signature' };
  const expected = await hmacHex(input.secret.trim(), tsRaw, input.rawBody);
  return safeEqual(given, expected) ? { ok: true } : { ok: false, code: 'bad_signature' };
}
