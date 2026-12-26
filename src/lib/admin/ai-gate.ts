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
import { hashOf } from './landed.ts';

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

/** 답을 잃은 요청이 서버에서 아직 만들어지는 중일 때(다시 보내지 않음). 서버는 AI 를 110초에 멈춘다 */
export const AI_RUNNING_TEXT = '앞서 누른 요청을 AI 가 아직 처리하고 있어 다시 보내지 않았습니다(횟수를 또 쓰지 않습니다). 2분쯤 뒤에 다시 누르세요.';
export const AI_RUNNING_CODE = 'still_running';
/** 앞 요청이 끝났거나(답은 잃음) 어떻게 됐는지 모를 때: 보내기 전에 한 번 알리고 멈춘다. 다시 누르면 보낸다(PR 410 채점 8) */
export const AI_AGAIN_TEXT = {
  lost_done: '앞서 누른 요청은 AI 가 이미 끝냈는데 답을 받지 못했습니다. 아직 다시 보내지 않았습니다. 다시 누르면 새로 부르고 횟수를 한 번 더 씁니다.',
  lost_unsure: '앞서 누른 요청을 AI 가 아직 처리하고 있을 수 있어 다시 보내지 않았습니다. 다시 누르면 새로 부르고 횟수를 한 번 더 씁니다.',
} as const;
/** 이 문이 보내지 않고 멈춘 까닭 글(그 밖의 코드면 null) */
export const heldText = (code: unknown): string | null =>
  code === AI_RUNNING_CODE ? AI_RUNNING_TEXT : code === 'lost_done' || code === 'lost_unsure' ? AI_AGAIN_TEXT[code] : null;
/** 이보다 오래 started 면 멈춘 줄로 본다(ai-recover.ts AI_RECOVER_WINDOW_MS 와 같은 3분) */
const RUNNING_MS = 180_000;
/** 답을 잃은 요청을 기억하는 시간 */
const LOST_MS = 600_000;
/** 답을 잃은 요청(함수 + 본문 지문 → 시각). 새로 고침 뒤에도 알도록 이 탭에 적는다. 본문 글자는 남기지 않는다 */
const LOST_KEY = 'weiz.admin.ai-lost';
const lostAi = new Map<string, number>();
function readLost(now: number): Map<string, number> {
  try {
    const v: unknown = JSON.parse(globalThis.sessionStorage?.getItem(LOST_KEY) ?? '[]');
    if (Array.isArray(v)) for (const [k, at] of v as [string, number][]) if (typeof k === 'string' && typeof at === 'number') lostAi.set(k, at);
  } catch {
    // 메모리에 있는 것만 본다
  }
  for (const [k, at] of lostAi) if (now - at >= LOST_MS) lostAi.delete(k);
  return lostAi;
}
function writeLost(key: string, at: number | null): void {
  if (at === null) lostAi.delete(key);
  else lostAi.set(key, at);
  try {
    globalThis.sessionStorage?.setItem(LOST_KEY, JSON.stringify([...lostAi]));
  } catch {
    // 저장소를 못 쓰면 메모리에만
  }
}
const PURPOSE: Readonly<Record<string, string>> = { 'ai-write': 'write', 'ai-extract': 'extract', 'ai-image': 'image' };
/** 답을 잃은 내 요청(at 에 보냄)을 서버가 어떻게 했나(ai_runs — 읽기만): 멈출 까닭 코드, 보내도 되면 null(실패했거나 닿지 않음) */
async function lostState(supabase: SupabaseClient, fn: string, at: number, now: number): Promise<typeof AI_RUNNING_CODE | keyof typeof AI_AGAIN_TEXT | null> {
  try {
    const { data: s } = await supabase.auth.getSession();
    if (!s.session) return null;
    const { data, error } = await supabase
      .from('ai_runs')
      .select('id,created_at,outcome')
      .eq('user_id', s.session.user.id)
      .eq('purpose', PURPOSE[fn])
      .gte('created_at', new Date(Math.min(at - 60_000, now - RUNNING_MS)).toISOString())
      .order('created_at', { ascending: false })
      .limit(5);
    if (error || !Array.isArray(data)) return 'lost_unsure';
    const rows = data as { outcome?: unknown; created_at?: unknown }[];
    const made = (r: { created_at?: unknown }) => Date.parse(String(r.created_at));
    if (rows.some((r) => r.outcome === 'started' && !(made(r) < now - RUNNING_MS))) return AI_RUNNING_CODE;
    return rows.some((r) => (r.outcome === 'passed' || r.outcome === 'rejected') && made(r) >= at - 60_000) ? 'lost_done' : null;
  } catch {
    return 'lost_unsure';
  }
}

/**
 * AI 서버 함수 부르기. 그림은 gateBody 를 거친 것만 나간다.
 * 답을 잃은(끊김 · 늦음) 똑같은 요청을 다시 보내려는데 서버가 앞 요청을 아직 처리하는 중이면 보내지 않고 AI_RUNNING_CODE 로 답한다 — 유료 호출이 두 번 나가지 않게.
 * 앞 요청이 이미 끝났거나 기록을 읽지 못하면 횟수를 또 쓴다고 한 번 알리고 멈춘다. 그 뒤 다시 누르면 보낸다.
 * recovers: 부르는 쪽이 기록을 스스로 되찾는다(ai-recover.ts — 학급개설안내 · 입시정보 · 설명회) — 여기서 다시 보지 않는다.
 */
export async function sendAi(supabase: SupabaseClient, fn: string, request: object, o: AiSend & { signal?: AbortSignal; recovers?: boolean } = {}) {
  const { body, sent, left } = await gateBody(request, o);
  // 판 확인(빈 본문)은 AI 를 부르지 않는다
  const key = o.recovers || !PURPOSE[fn] || !Object.keys(body).length ? null : `${fn}:${hashOf(JSON.stringify(body))}`;
  const now = Date.now();
  const at = key ? readLost(now).get(key) : undefined;
  const held = key && at !== undefined ? await lostState(supabase, fn, at, now) : null;
  if (key && held) {
    if (held !== AI_RUNNING_CODE) writeLost(key, null);
    const message = heldText(held) ?? '';
    const said = new Response(JSON.stringify({ ok: false, reason: 'error', code: held, message }), { status: 409 });
    return { data: null as unknown, error: { message, context: said } as unknown, sent: [], left };
  }
  // 보내기 전에 적는다 — 기다리는 사이 휴대폰이 탭을 닫았다 다시 불러도 알게
  if (key) writeLost(key, now);
  const { data, error } = await supabase.functions.invoke(fn, { body, signal: o.signal });
  if (key) {
    const context = (error as { context?: unknown } | null)?.context;
    // 답이 없거나(끊김 · 늦음) 중간에서 끊은 답(502 · 504 · 546)이면 서버는 계속 만들고 있을 수 있다
    const lost = !!error && (!(context instanceof Response) || [502, 504, 546].includes(context.status));
    if (!lost) writeLost(key, null);
  }
  return { data: data as unknown, error: error as unknown, sent, left };
}
