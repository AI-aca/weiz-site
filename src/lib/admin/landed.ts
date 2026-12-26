/**
 * 응답을 잃은 저장(관리자 나쁜 통신 걷기 2026-12-26). 요청은 서버에 닿아 저장됐는데 답만 오지 않으면 화면은 "연결하지 못했습니다"를 보이고,
 * 다시 누르면 글 · 일정이 두 번 생기거나 자기 저장을 "다른 곳에서 먼저 바뀌었습니다"라고 했다.
 *   새 글 · 새 짝: 보내기 전에 표시(시각 + 내용 지문)를 이 기기에 적는다. 답을 잃으면 바로, 그리고 다시 누를 때 먼저 서버에서 그 글을 찾아
 *                  있으면 그 글로 잇는다. 찾아보지 못하면 새로 만들지 않는다. 표시는 보관본과 함께 지운다(editor/draft.ts clearDraft).
 *   고치기:       답을 잃은 뒤 다시 읽어 보낸 값이 그대로 들어 있으면 저장된 것으로 본다(save.ts · event-pair.ts).
 * 지문에는 글 내용이 남지 않는다(cyrb53 해시). DB 규칙은 바꾸지 않는다 — 글 번호는 DB 가 정하므로 화면이 번호를 미리 보낼 수 없다.
 * 화면 · DOM 에 기대지 않는다(node --test).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type SaveError = { message?: string; code?: string };
type AnyRow = Readonly<Record<string, unknown>>;

/** 끊김 · 늦음 글자: 크롬 Failed to fetch · 파이어폭스 NetworkError · 사파리(아이폰) Load failed · The network connection was lost · 시간 제한 */
export const NETWORK_LOST = /Failed to fetch|NetworkError|Load failed|network connection|connection appears to be offline|aborted|timed? ?out/i;

/** 서버의 답을 받지 못한 오류(코드 없음): 저장됐는지 알 수 없다. 502 · 504 처럼 중간에서 끊은 답도 같다(본문이 JSON 이 아니라 코드가 없다) */
export function isLostReply(error: SaveError | null | undefined, status?: number): boolean {
  // 로그인을 새로 받지 못해 보내지 않은 요청(../supabase.ts NOT_SENT)은 저장되지 않은 것이 확실하다
  if (/not sent/.test(error?.message ?? '')) return false;
  return !!error && !error.code && (NETWORK_LOST.test(error.message ?? '') || (typeof status === 'number' && status >= 500));
}

/** 찾아보지도 못했을 때(다시 누르면 먼저 찾는다) */
export const UNSURE_TEXT = '서버의 답을 받지 못해 저장됐는지 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 누르세요. 이미 저장됐으면 두 번 만들지 않습니다.';

/** 답을 잃은 앞 글을 다른 사람이 이미 고친 것 같을 때(이어 저장하면 덮어쓰고, 새로 만들면 두 건이 된다) */
export const EDITED_TEXT = '앞서 누른 글이 이미 저장됐고 그 뒤 다른 곳에서 고쳐진 것 같습니다. 글을 또 만들지 않았습니다. 목록에서 확인하세요. 다른 글이면 한 번 더 누르세요.';

const STAMP = /^\d{4}-\d{2}-\d{2}T/;
/** 저장된 꼴의 차이를 없앤 글자: 빈 글자 · 빈 목록 · 없음은 같고, 시각은 적는 꼴(+00:00 · Z)과 상관없이, 객체는 칸 차례와 상관없이 */
export function cell(v: unknown): string {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return 'null';
  if (typeof v === 'string' && STAMP.test(v) && !Number.isNaN(Date.parse(v))) return `t${Date.parse(v)}`;
  if (Array.isArray(v)) return `[${v.map(cell).join(',')}]`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${cell(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** 저장하면 DB 가 함께 적는 칸 — 보낸 값이 들어갔는지 볼 때 뺀다 */
const DB_WRITES: ReadonlySet<string> = new Set([
  'status', 'is_visible', 'return_reason', 'updated_at', 'published_at', 'requested_at', 'requested_by', 'reviewed_at', 'reviewed_by', 'closed_at', 'closed_by', 'closed_reason', 'over_capacity_ok',
]);

/** 보낸 값이 모두 지금 줄에 있고, 보내지 않은 칸은 읽었을 때 그대로인가(그 사이 다른 사람이 고친 것이 섞이면 거짓) */
export function landedRow(row: AnyRow, values: AnyRow, now: AnyRow): boolean {
  if (!Object.keys(values).every((k) => cell(now[k]) === cell(values[k]))) return false;
  return [...new Set([...Object.keys(row), ...Object.keys(now)])].every((k) => k in values || DB_WRITES.has(k) || cell(row[k]) === cell(now[k]));
}

// ── 새 글 표시 ──────────────────────────────────────────

/** 내용 지문에 넣는 칸(상태 · 틀은 따로 본다) */
const PRINT_KEYS = ['type', 'center_id', 'category', 'title', 'summary', 'body', 'cover_url', 'images', 'attachments', 'template_data'] as const;

/** 글자 → 짧은 지문(cyrb53 — booking-more.ts 와 같은 셈) */
export function hashOf(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
export const postPrint = (post: AnyRow): string => hashOf(PRINT_KEYS.map((k) => cell(post[k])).join('\u0001'));

interface SentMark {
  at: number;
  print: string;
  /** 보낸 탭. 보관본 열쇠는 탭끼리 같으므로, 다른 탭이 보낸 글에는 내용이 같을 때만 잇는다(PR 410 채점 3) */
  tab: string;
}
const SENT_PREFIX = 'weiz.admin.sent:';
/** 이보다 오래된 표시는 버린다(보관본 기한과 같음) */
const MARK_DAYS = 7;
/** 저장소를 못 쓰는 브라우저에서도 이 화면이 열려 있는 동안은 기억한다(이 탭 것만) */
const memo = new Map<string, SentMark>();
/** 이 탭의 이름(새로 고침 · 다시 불림에도 그대로 — sessionStorage) */
let tabName = '';
/** keep: 저장소에 적는다 — 이 탭이 새 글을 보낼 때만(화면을 열기만 하면 기기에 아무것도 두지 않는다, mask.e2e "기기 보관 비어 있음") */
function tab(keep = false): string {
  try {
    tabName ||= globalThis.sessionStorage?.getItem('weiz.admin.tab') ?? '';
    tabName ||= Math.random().toString(36).slice(2);
    if (keep) globalThis.sessionStorage?.setItem('weiz.admin.tab', tabName);
  } catch {
    // 이 화면이 열려 있는 동안만
    tabName ||= Math.random().toString(36).slice(2);
  }
  return tabName;
}
/** 이 열쇠로 보낸 표시 모두(탭마다 하나, 기한 안) */
function marksOf(key: string, now: number): SentMark[] {
  let list: SentMark[] = [];
  try {
    const v: unknown = JSON.parse(globalThis.localStorage?.getItem(SENT_PREFIX + key) ?? '[]');
    if (Array.isArray(v)) list = (v as SentMark[]).filter((m) => typeof m?.at === 'number' && typeof m.print === 'string' && typeof m.tab === 'string');
  } catch {
    // 메모리 값을 쓴다
  }
  const own = memo.get(key);
  if (own && !list.some((m) => m.tab === tab())) list.push(own);
  return list.filter((m) => now - m.at < MARK_DAYS * 86_400_000);
}
function keepMarks(key: string, list: SentMark[]): void {
  try {
    if (list.length) globalThis.localStorage?.setItem(SENT_PREFIX + key, JSON.stringify(list.slice(-5)));
    else globalThis.localStorage?.removeItem(SENT_PREFIX + key);
  } catch {
    // 저장소를 못 쓰면 메모리에만
  }
}

/** 이 탭의 이름 — 보관본(editor/draft.ts)에 어느 탭이 쓴 글인지 적는다 */
export const tabId = (): string => tab();
/**
 * 다른 탭(from)이 쓰던 글을 이 탭에서 이어 쓴다: 그 탭이 그 글을 보낸 표시도 넘겨받아, 제목을 고쳐 저장해도 앞서 저장된 글로 잇는다(PR 410 채점).
 * 그 탭의 표시는 그대로 둔다 — 아직 열려 있으면 거기서 다시 눌러도 두 건이 되지 않게.
 */
export function adoptSent(key: string, from: string | undefined, now: number = Date.now()): void {
  const list = marksOf(key, now);
  const theirs = list.find((m) => m.tab === from);
  if (!theirs || list.some((m) => m.tab === tab())) return;
  const mine = { ...theirs, tab: tab(true) };
  memo.set(key, mine);
  keepMarks(key, [...list, mine]);
}

export function markSent(key: string, post: AnyRow, now: number = Date.now()): void {
  const m = { at: now, print: postPrint(post), tab: tab(true) };
  const others = marksOf(key, now).filter((x) => x.tab !== tab());
  memo.set(key, m);
  keepMarks(key, [...others, m]);
}
/** 이 탭이 보낸 표시. 없으면 다른 탭이 똑같은 내용(post)으로 보낸 표시를 이 탭 것으로 넘겨받는다(탭을 닫고 새로 연 때) */
export function readSent(key: string, now: number = Date.now(), post: AnyRow | null = null): SentMark | null {
  const list = marksOf(key, now);
  const own = list.find((m) => m.tab === tab());
  if (own || !post) return own ?? null;
  const print = postPrint(post);
  const same = list.find((m) => m.print === print);
  if (!same) return null;
  const mine = { ...same, tab: tab(true) };
  memo.set(key, mine);
  keepMarks(key, [...list.filter((m) => m !== same), mine]);
  return mine;
}
export function clearSent(key: string): void {
  memo.delete(key);
  keepMarks(key, marksOf(key, Date.now()).filter((m) => m.tab !== tab()));
}

/** 이 기기 시계와 서버 시계가 어긋나도 찾게 두는 여유(1시간). 이보다 앞서 만든 똑같은 글은 다른 글로 본다 */
const CLOCK_SLACK_MS = 3_600_000;
/** 내용이 달라진 글을 "앞서 보낸 그 글"로 의심하는 폭: 보낸 시각 앞뒤 2분 안에 만들어졌을 때만 */
const NEAR_MS = 120_000;

/**
 * 표시한 새 글이 서버에 있는가: 내가 만든 최근 글 가운데 지문이 같은 것. 'unread' = 읽지 못해 모름.
 * 'edited' = 지문은 다르지만 그때 만든 같은 틀의 내 글이 그 뒤 고쳐졌다(다른 사람이 고친 그 글일 수 있다 — PR 410 채점 6)
 */
export async function findSent(supabase: SupabaseClient, uid: string, m: SentMark, post: AnyRow): Promise<(AnyRow & { id: number }) | null | 'unread' | 'edited'> {
  try {
    const { data, error } = await supabase.from('posts').select('*').eq('author_id', uid).order('id', { ascending: false }).limit(20);
    if (error || !Array.isArray(data)) return 'unread';
    const made = (r: AnyRow) => Date.parse(String(r.created_at ?? ''));
    const rows = data as (AnyRow & { id: number })[];
    const hit = rows.find((r) => !(made(r) < m.at - CLOCK_SLACK_MS) && postPrint(r) === m.print);
    if (hit) return hit;
    const near = (r: AnyRow) => Math.abs(made(r) - m.at) < NEAR_MS && Date.parse(String(r.updated_at ?? '')) > made(r);
    return rows.some((r) => near(r) && cell(r.type) === cell(post.type) && cell(r.template) === cell(post.template)) ? 'edited' : null;
  } catch {
    return 'unread';
  }
}

export type Made<T> =
  /** found: 이번에 만든 것이 아니라 답을 잃은 앞 요청이 만들어 둔 글 */
  { data: T; found: boolean; error: null } | { data: null; found: false; error: SaveError };

/**
 * 새 글 한 번만 만들기. send 가 실제로 보낸다(posts 넣기 · 짝 함수). 답을 잃은 앞 요청이 만든 글이 있으면 보내지 않고 그 글을 돌려준다.
 * key: 이 글 보관본의 열쇠(보관본을 지우면 표시도 지워진다 — 버리고 새로 쓴 글이 앞 글에 붙지 않게).
 */
export async function makeOnce<T>(
  supabase: SupabaseClient,
  o: { uid: string; key: string; post: AnyRow; send: () => PromiseLike<{ data: T | null; error: SaveError | null; status?: number }>; found: (row: AnyRow & { id: number }) => T },
): Promise<Made<T>> {
  const before = readSent(o.key, Date.now(), o.post);
  if (before) {
    const row = await findSent(supabase, o.uid, before, o.post);
    if (row === 'edited') {
      clearSent(o.key);
      return { data: null, found: false, error: { message: EDITED_TEXT } };
    }
    if (row === 'unread') return { data: null, found: false, error: { message: UNSURE_TEXT } };
    // 그 사이 틀을 바꿨으면 다른 글이다(틀은 만든 뒤 바꿀 수 없다)
    if (row && (o.post.template === undefined || cell(row.template) === cell(o.post.template))) return { data: o.found(row), found: true, error: null };
  }
  markSent(o.key, o.post);
  const res = await o.send();
  if (res.data !== null && !res.error) return { data: res.data, found: false, error: null };
  const error = res.error ?? { message: '' };
  if (!isLostReply(error, res.status)) {
    clearSent(o.key);
    return { data: null, found: false, error };
  }
  const mark = readSent(o.key);
  const row = mark ? await findSent(supabase, o.uid, mark, o.post) : null;
  // 'edited' 는 방금 보낸 글일 리 없다(고칠 틈이 없다) — 다시 누를 때 찾는다
  if (row === 'edited') return { data: null, found: false, error };
  if (row === 'unread') return { data: null, found: false, error: { message: UNSURE_TEXT } };
  return row ? { data: o.found(row), found: true, error: null } : { data: null, found: false, error };
}
