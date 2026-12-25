/**
 * AI 로 나가는 문(PR 391 세 번째 채점 — 문-1). 관리자 화면의 AI 요청은 모두 여기 sendAi 하나로 나간다(다른 곳에서 functions.invoke 로 AI 를 부르지 않는다 — __tests__/ai-gate.test.ts 가 본다).
 *
 *   요청에 싣는 그림(PDF 도)은 사람이 확인한 표시가 있어야 한다. 표시가 없으면 어디서 온 그림이든 여기서 빼고 보낸다.
 *     picked  쪽 · 그림 고르기 화면(pdf-pick.ts)에서 넣기로 고르고 [확인하고 보내기]를 눌렀다
 *     text    그림이 한 장도 없는 PDF(pdf-pages.ts 가 쪽마다 본 결과)
 *     주소로 보내는 사진(글에 올린 사진 — ai-look.ts)은 가리기 창에서 확인해 남은 가림 기록(photo_checks)
 *   표시는 한 번 보내는 데만 쓴다 — 다시 보내려면 다시 확인한다.
 *   부르는 쪽이 요청 글에 직접 넣은 파일 칸(file · files)은 표시를 볼 수 없으므로 늘 버린다.
 *
 * 화면 · DOM 에 기대지 않는다(node --test).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isPhotoCheck } from './editor/mask/record.ts';

export type SeenBy = 'picked' | 'text';
const marks = new WeakMap<Blob, SeenBy>();

/** 사람이 확인했다는 표시를 붙인다. 부르는 곳은 고르기 화면의 답을 받은 자리(picture-look.ts confirmPictures · pdf-pages.ts readyPdf)뿐 */
export function markSeen<T extends Blob>(blob: T, by: SeenBy): T {
  marks.set(blob, by);
  return blob;
}
/** 확인을 거둔다(넣기로 골랐다가 다시 뺀 그림 — 앞서 보내지 못하고 남은 표시가 살아 있지 않게) */
export const clearSeen = (blob: Blob): void => void marks.delete(blob);
export const seenBy = (blob: Blob): SeenBy | null => marks.get(blob) ?? null;

export interface AiPicture {
  /** 자료 열쇠(보낸 차례 · 뺀 것을 화면에 알려 줄 때) */
  key: string;
  blob: Blob;
  mime: string;
}
export interface AiSend {
  /** 싣고 싶은 그림 · PDF 모두(확인하지 않은 것도 넣는다 — 빼는 것은 이 문이 하고, 뺀 것을 left 로 알려 준다) */
  pictures?: readonly AiPicture[];
  /** 옛 서버: 파일 하나만(file) */
  one?: boolean;
  /** 주소로 보내는 사진의 가림 기록 */
  checks?: unknown;
}
export interface Gated {
  body: Record<string, unknown>;
  /** 실은 그림 열쇠(실은 차례) */
  sent: string[];
  /** 확인 표시가 없어 뺀 그림 열쇠 */
  left: string[];
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** 보낼 본문을 만든다: 표시 있는 그림만 싣는다. 부르는 쪽 객체는 바꾸지 않는다 */
export async function gateBody(request: object, o: AiSend = {}): Promise<Gated> {
  const body: Record<string, unknown> = { ...request };
  delete body.file;
  delete body.files;
  const sent: string[] = [];
  const left: string[] = [];
  const files: { mime: string; data: string }[] = [];
  for (const p of o.pictures ?? []) {
    if (!marks.has(p.blob)) {
      left.push(p.key);
      continue;
    }
    if (o.one && files.length) continue;
    files.push({ mime: p.mime, data: await base64(p.blob) });
    sent.push(p.key);
  }
  // 싣지 못한 것(옛 서버의 둘째 그림)까지 표시를 거둔다
  for (const p of o.pictures ?? []) clearSeen(p.blob);
  if (files.length) {
    if (o.one) body.file = files[0];
    else body.files = files;
  }
  const data = body.data as { photos?: unknown } | null | undefined;
  if (data && typeof data === 'object' && Array.isArray(data.photos)) {
    const seen = new Set((Array.isArray(o.checks) ? o.checks : []).filter(isPhotoCheck).map((c) => c.url));
    const photos = data.photos.filter((u): u is string => typeof u === 'string' && seen.has(u));
    left.push(...data.photos.filter((u) => !photos.includes(u as string)).map(String));
    body.data = { ...data, photos };
  }
  return { body, sent, left };
}

/** AI 서버 함수 부르기. 그림은 gateBody 를 거친 것만 나간다 */
export async function sendAi(supabase: SupabaseClient, fn: string, request: object, o: AiSend & { signal?: AbortSignal } = {}) {
  const { body, sent, left } = await gateBody(request, o);
  const { data, error } = await supabase.functions.invoke(fn, { body, signal: o.signal });
  return { data: data as unknown, error: error as unknown, sent, left };
}
