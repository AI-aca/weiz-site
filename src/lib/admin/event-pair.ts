/**
 * 설명회·간담회 짝(일정 events 1건 + 안내 글 posts 1건, 틀 event_notice) — 5단계 화면 ② · ④ · ⑤가 함께 쓰는 서버 호출.
 * 규칙은 DB 가 정한다(supabase/event-notice.sql): 짝은 상태 · 센터가 늘 같고(지연 검사 event_pair_check), 한 요청(= 한 거래)으로
 * 한쪽만 바꾸면 거절된다. 그래서 만들기 · 고치기 · 상태 바꾸기 · 지우기는 DB 함수 4개(security invoker — 부른 사람 권한으로 RLS · 트리거가 판정)로 한다.
 *   만들기       event_notice_create(p_event, p_post, p_status)              → 글 번호
 *   고치기       event_notice_update(p_post, p_event, p_post_values, p_status, 두 줄 updated_at)   일정 칸 + 글 칸(+ 상태)을 한 거래로(5G, 2026-12-07 운영 DB 적용)
 *   상태 바꾸기  event_notice_set_status(p_post, p_action, p_reason, 두 줄 updated_at)   request · cancel · unpublish · publish · return
 *   지우기       event_notice_delete(p_post)                                  신청이 있으면 거절(내리기를 쓴다)
 * 고치기가 실패하면(거절 · 충돌 · 제약) 거래 전체가 취소되어 두 줄 모두 그대로다 — 일정만 바뀌는 길이 없다.
 * [마감] / [마감 풀기]는 is_closed 만 보낸다(updated_at 조건). 운영실도 공개 · 확인 대기 일정에서 할 수 있다(5B).
 * 정원 자동 마감(묶음 SX, supabase/seats-export.sql): 묶음이 있는 DB 에서는 정원을 채우는 신청이 들어오면 DB 가 일정을 닫는다(closed_reason 'full').
 *   [마감 풀기]를 누르면 정원을 넘겨 받는다(over_capacity_ok) — 다시 닫으려면 [마감]. 묶음이 없는 DB 는 예전처럼 손으로만 닫는다.
 *   묶음 유무는 일정 줄에 closed_reason 칸이 있는지로 본다(select * 로 읽으므로 따로 묻지 않는다).
 * 신청 수는 count head 조회만 한다(신청자 정보는 읽지 않는다). 취소(canceled) · 불참(no_show)은 세지 않는다(DB event_seat_count 와 같은 규칙).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { errorText } from './dom.ts';
import { cell, isLostReply, landedRow, makeOnce, NETWORK_LOST, type SaveError } from './landed.ts';
import { CONFLICT_TEXT, type ReviewStatus } from './review.ts';
import type { EventValues } from './post-event-input';
import { EVENT_PUBLIC_COLUMNS, normalizeTargetGrades } from '../post-event.ts';

type AnyRow = Record<string, unknown>;

/** 확인 대기 · 글 화면에 보일 짝 안내 */
/**
 * [마감 풀기] 규칙 한 문장(관리자 점검 1219 B-7 — 설명회 화면 맨 위 글 · 카드 글을 하나로). 묶음 SX 규칙 두 경우:
 * 자리가 남은 채 풀면 남은 만큼 받고 다시 차면 또 저절로 마감, 다 찬 채로 풀면 [마감]까지 정원을 넘겨 받는다.
 */
export const REOPEN_RULE = '[마감 풀기]를 누르면 다시 받습니다. 자리가 남았으면 남은 만큼 받고 다시 차면 저절로 마감되며, 다 찬 채로 풀면 [마감]을 누를 때까지 정원을 넘겨 받습니다.';

/** 신청이 정원을 채워 DB 가 일정을 닫을 때 바뀌는 칸(묶음 SX) */
const SEAT_KEYS: ReadonlySet<string> = new Set(['is_closed', 'closed_at', 'closed_by', 'closed_reason', 'over_capacity_ok', 'updated_at']);
/** 읽은 뒤 이 일정에 생긴 일이 "정원이 차서 자동 마감"뿐인가 */
export const onlyFilled = (was: AnyRow, now: AnyRow): boolean =>
  was.is_closed === false && now.is_closed === true && now.closed_reason === 'full' && Object.keys(now).every((k) => SEAT_KEYS.has(k) || cell(was[k]) === cell(now[k]));

export const PAIR_TEXT = {
  /** 고치는 사이 신청이 정원을 채움 — 고친 것은 저장하고 마감은 그대로 둔다 */
  filled: '고치는 사이 신청이 정원을 채워 자동으로 마감되었습니다. 더 받으려면 설명회 화면에서 [마감 풀기]를 누르세요.',
  queue: '일정 1건 함께 공개',
  together: '안내 글과 일정은 함께 확인 요청 · 공개 · 내리기 합니다.',
  full: '정원 다 참',
  /** 묶음 SX 가 없는 DB(손으로만 닫는다) */
  fullHelp: '정원이 차도 저절로 닫히지 않습니다. 더 받지 않으려면 [마감]을 누르세요.',
  /** 묶음 SX: 정원을 채운 신청으로 DB 가 닫은 일정 */
  autoClosed: '정원이 차서 자동 마감',
  /** 묶음 SX: 마감을 푼 뒤 정원을 넘겨 받는 중 */
  overCapacity: '마감을 풀어 정원을 넘겨 받는 중입니다. 더 받지 않으려면 [마감]을 누르세요.',
  /**
   * 묶음 SX: 자동 마감된 일정 카드의 [마감 풀기] 안내. 긴 규칙(REOPEN_RULE)은 설명회 화면 맨 위 안내에 한 번만 두고 카드에는 한 줄만 —
   * 자동 마감 카드마다 세 줄이 되풀이되어 화면이 길어졌다(관리자 화면 걷기 12-23 2-3). 정원이 찬 일정 · 자리가 남은 일정 모두 같은 줄
   */
  reopenHelp: '[마감 풀기]를 누르면 다시 받습니다(자세한 규칙은 맨 위 안내).',
  commonOwner: '통합 설명회는 총괄 관리자만 마감 · 내리기를 할 수 있습니다.',
  centerLocked: '센터는 저장한 뒤 바꿀 수 없습니다(안내 글과 일정이 같은 센터여야 합니다).',
  noFunction: '설명회 저장 기능을 서버에서 찾지 못했습니다. 저장하지 않았습니다. 총괄 관리자에게 알리세요.',
  bothKept: '일정과 안내 글 둘 다 저장하지 않았습니다.',
  /** 앞 고치기 요청이 응답 없이 끊긴 뒤 다시 눌러 동시에 고치기 거절(P0001)이 난 경우 — 앞 요청이 서버에 저장됐을 수 있다 */
  maybeSaved: '이번 요청은 저장하지 않았습니다(일정 · 안내 글 둘 다 그대로). 연결이 끊겼던 앞 저장 요청이 이미 저장됐을 수 있습니다. 다시 열어 확인하세요.',
  // 운영실이 아는 말로(관리자 화면 걷기 12-23 2-3 — "옛 방식"은 설계 용어)
  standalone: '안내 글 없음',
} as const;

export type PairAction = 'request' | 'cancel' | 'unpublish' | 'publish' | 'return';

/**
 * DB 거절을 화면 문구로. 트리거 · 함수의 한국어 문구(짝 규칙 · 마감 · 권한 · 동시에 고치기 · 신청 있음)는 그대로,
 * 함수가 없거나(배포 전 DB) 통합 일정 권한(RLS)처럼 영어로 오는 것만 바꾼다.
 */
export function pairErrorText(error: SaveError | null | undefined, opts: { common?: boolean; isOwner?: boolean } = {}): string {
  const msg = error?.message ?? '';
  if (error?.code === 'PGRST202' || error?.code === '42883' || /could not find the function/i.test(msg)) return PAIR_TEXT.noFunction;
  if (/[가-힣]/.test(msg)) return msg;
  // 형변환 실패(22P02): 함수가 ::int 로 바꾸는 칸은 정원뿐이다(supabase/event-notice*.sql). 화면이 먼저 정수만 보내므로 보통은 보이지 않는다.
  if (/invalid input syntax for type integer/i.test(msg)) return CHECK_TEXT.events_capacity_chk;
  if (opts.common && !opts.isOwner && (error?.code === '42501' || /row-level security|permission denied/i.test(msg))) return PAIR_TEXT.commonOwner;
  if (/posts_event_id_fkey/.test(msg)) return '안내 글이 연결된 일정은 따로 지울 수 없습니다. 안내 글 화면에서 함께 지우세요.';
  if (/inquiries_event_id_fkey/.test(msg)) return '신청이 있는 일정은 지울 수 없습니다. 내리기를 쓰세요.';
  const check = /check constraint "(events_\w+|posts_event_required)"/.exec(msg)?.[1];
  if (check) return CHECK_TEXT[check] ?? errorText(error);
  return errorText(error);
}

/** DB 제약 이름 → 문구(화면이 먼저 같은 검사를 하므로 보통은 보이지 않는다) */
const CHECK_TEXT: Record<string, string> = {
  events_kind_check: '종류를 고르세요.',
  events_title_len: '제목은 1~200자로 씁니다.',
  events_location_len: '장소는 100자까지입니다.',
  events_target_len: '대상은 60자까지입니다.',
  events_target_grades_check: '대상 학년은 초1~고3 가운데 고릅니다.',
  events_capacity_chk: '정원은 1~10000 사이 숫자로 적으세요.',
  events_ends_chk: '끝 시각은 시작 시각보다 늦어야 합니다.',
  events_apply_chk: '신청 마감은 시작 시각보다 늦을 수 없습니다.',
  posts_event_required: '설명회·간담회·행사 안내 글은 일정과 함께 만듭니다.',
};

/** 일정 표에 보낼 값(event_notice_create 의 p_event · 내용 고치기) */
export function eventPayload(v: EventValues, centerId: string | null): AnyRow {
  return {
    center_id: centerId,
    kind: v.kind,
    title: v.title,
    event_at: v.event_at,
    ends_at: v.ends_at,
    apply_until: v.apply_until,
    location: v.location,
    target: v.target,
    target_grades: v.target_grades,
    enrolled_only: v.enrolled_only,
    capacity: v.capacity,
  };
}

/**
 * 짝 만들기: 돌려주는 값 = 글 번호. once(관리자 · 보관본 열쇠)를 주면 답을 잃고 다시 눌러도 한 번만 만든다(./landed.ts makeOnce) —
 * found 면 앞 요청이 만들어 둔 짝이므로 부르는 쪽이 지금 칸 값과 견주어 다르면 고치기로 잇는다(samePair).
 */
export async function createPair(
  supabase: SupabaseClient,
  event: AnyRow,
  post: AnyRow,
  status: ReviewStatus,
  once: { uid: string; key: string },
): Promise<{ id: number | null; found: boolean; error: SaveError | null }> {
  const r = await makeOnce<unknown>(supabase, { ...once, post, send: () => supabase.rpc('event_notice_create', { p_event: event, p_post: post, p_status: status }), found: (row) => row.id });
  if (r.error) return { id: null, found: false, error: r.error };
  const id = typeof r.data === 'number' ? r.data : Number(r.data);
  return Number.isInteger(id) && id > 0 ? { id, found: r.found, error: null } : { id: null, found: false, error: { message: '만든 글 번호를 받지 못했습니다. 목록에서 확인하세요.' } };
}

/** 서버의 짝이 보내려던 값과 모두 같은가(상태까지) */
export function samePair(now: { post: AnyRow; event: AnyRow }, event: AnyRow, post: AnyRow, status: ReviewStatus): boolean {
  const has = (row: AnyRow, values: AnyRow, keys: readonly string[]) => Object.entries(pick(values, keys)).every(([k, v]) => cell(row[k]) === cell(v));
  return now.post.status === status && has(now.post, post, UPDATE_POST_KEYS) && has(now.event, event, UPDATE_EVENT_KEYS);
}

/** 짝 상태 바꾸기: 두 줄의 updated_at 이 읽은 값과 같을 때만(함수가 비교 — 다르면 아무것도 바꾸지 않음) */
export async function setPairStatus(
  supabase: SupabaseClient,
  post: AnyRow,
  event: AnyRow,
  action: PairAction,
  reason = '',
): Promise<SaveError | null> {
  const { error, status } = await supabase.rpc('event_notice_set_status', {
    p_post: Number(post.id),
    p_action: action,
    p_reason: action === 'return' ? reason.trim() : null,
    p_post_updated_at: typeof post.updated_at === 'string' ? post.updated_at : null,
    p_event_updated_at: typeof event.updated_at === 'string' ? event.updated_at : null,
  });
  const lost = isLostReply(error, status);
  if (lost || (lostStatus.get(post) === action && isConflict(error))) {
    const now = await readPair(supabase, post, event);
    const want: ReviewStatus = action === 'request' ? 'pending' : action === 'publish' ? 'published' : 'draft';
    if (now && now.post.status === want && (action !== 'return' || now.post.return_reason === reason.trim()) && landedRow(post, {}, now.post) && landedRow(event, {}, now.event)) return null;
    if (lost) lostStatus.set(post, action);
  }
  return error ?? null;
}
/** 답을 잃은 상태 바꾸기(읽어 둔 글 줄마다) */
const lostStatus = new WeakMap<AnyRow, PairAction>();

/** 고치기 함수에 보내는 키(supabase/event-notice-update.sql 이 받는 키 — 그 밖의 키는 함수가 무시한다) */
const UPDATE_EVENT_KEYS = ['kind', 'title', 'event_at', 'ends_at', 'apply_until', 'location', 'target', 'target_grades', 'enrolled_only', 'capacity', 'body'] as const;
const UPDATE_POST_KEYS = ['category', 'title', 'summary', 'body', 'cover_url', 'images', 'attachments', 'pinned', 'consent_confirmed', 'template_data'] as const;
const pick = (src: AnyRow, keys: readonly string[]): AnyRow => Object.fromEntries(keys.filter((k) => Object.hasOwn(src, k)).map((k) => [k, src[k]]));

/**
 * 저장된 짝 고치기(5G event_notice_update): 일정 칸 + 안내 글 칸 + 상태(null = 그대로)를 한 번에(한 거래).
 * 센터 · 상태 칸 · 틀 · 연결은 내용으로 보내지 않는다(센터는 바꾸지 않고, 상태는 p_status 로만). 두 줄의 updated_at 이 읽은 값과 다르면 둘 다 바꾸지 않는다.
 */
export async function updatePair(
  supabase: SupabaseClient,
  post: AnyRow,
  event: AnyRow,
  eventValues: AnyRow,
  postValues: AnyRow,
  status: ReviewStatus | null,
): Promise<SaveError | null> {
  const ev = pick(eventValues, UPDATE_EVENT_KEYS);
  const pv = pick(postValues, UPDATE_POST_KEYS);
  const { error, status: http } = await supabase.rpc('event_notice_update', {
    p_post: Number(post.id),
    p_event: ev,
    p_post_values: pv,
    p_status: status,
    p_post_updated_at: typeof post.updated_at === 'string' ? post.updated_at : null,
    p_event_updated_at: typeof event.updated_at === 'string' ? event.updated_at : null,
  });
  // 답을 잃었거나, 앞서 답을 잃고 다시 눌러 충돌이 났으면: 두 줄을 다시 읽어 내 저장이 들어 있는지 본다(./save.ts updatePostIfSame 과 같은 셈)
  const lost = isLostReply(error, http);
  const sent = lostPairs.get(post);
  if (lost || (sent && isConflict(error))) {
    const now = await readPair(supabase, post, event);
    const landed = (s: SentPair) => !!now && (s.status === null || now.post.status === s.status) && landedRow(post, s.post, now.post) && landedRow(event, s.event, now.event);
    if (landed({ post: pv, event: ev, status })) return null;
    if (!lost && sent && now && landed(sent)) return updatePair(supabase, now.post, now.event, eventValues, postValues, status === now.post.status ? null : status);
    if (lost) lostPairs.set(post, { post: pv, event: ev, status });
  } else if (isConflict(error)) {
    // 고치는 사이 방문자 신청이 정원을 채워 DB 가 일정을 닫음: 다른 사람이 고친 것이 아니다. 마감 칸은 보내지 않으므로 새로 읽은 줄 위에 그대로 저장한다
    const now = await readPair(supabase, post, event);
    if (now && now.post.updated_at === post.updated_at && onlyFilled(event, now.event)) return updatePair(supabase, now.post, now.event, eventValues, postValues, status);
  }
  return error ?? null;
}
interface SentPair {
  post: AnyRow;
  event: AnyRow;
  status: ReviewStatus | null;
}
/** 답을 잃은 짝 고치기로 보낸 값(읽어 둔 글 줄마다 — 이 화면이 열려 있는 동안) */
const lostPairs = new WeakMap<AnyRow, SentPair>();
async function readPair(supabase: SupabaseClient, post: AnyRow, event: AnyRow): Promise<{ post: AnyRow; event: AnyRow } | null> {
  const [p, e] = await Promise.all([supabase.from('posts').select('*').eq('id', Number(post.id)).maybeSingle(), supabase.from('events').select('*').eq('id', String(event.id)).maybeSingle()]);
  return p.data && e.data ? { post: p.data as AnyRow, event: e.data as AnyRow } : null;
}

/**
 * 고치기 실패 문구. DB 가 답한 거절(코드 있음 — 충돌 P0001 · 권한 42501 · 없음 P0002 · 제약 23514 등)은 거래 전체가 취소된 것이라
 * 두 줄 모두 그대로임을 앞에 적는다. 서버에 닿지 못한 오류(코드 없음)는 저장 여부를 알 수 없으므로 그 문구만.
 */
export function pairUpdateErrorText(
  error: SaveError | null | undefined,
  opts: { common?: boolean; isOwner?: boolean; afterLost?: boolean } = {},
): string {
  // 앞 요청이 서버에 닿지 못한 채(응답 없음) 끝났다면 그 요청이 저장됐을 수 있다 — 이번 충돌을 "다른 곳"이라 단정하지 않는다
  if (opts.afterLost && isConflict(error)) return PAIR_TEXT.maybeSaved;
  const why = pairErrorText(error, opts);
  return error?.code && why !== PAIR_TEXT.noFunction ? `${PAIR_TEXT.bothKept} ${why}` : why;
}

/** 서버에 닿지 못한 오류(코드 없음 — 연결 끊김 · 응답 잃음): 저장 여부를 알 수 없다 */
export function isLostRequest(error: SaveError | null | undefined): boolean {
  return !!error && !error.code && NETWORK_LOST.test(error.message ?? '');
}

/** 동시에 고치기 거절(함수 P0001, 문구 CONFLICT_TEXT) */
function isConflict(error: SaveError | null | undefined): boolean {
  return error?.code === 'P0001' && (error.message ?? '').includes('먼저 바뀌었습니다');
}

/** 짝 지우기(글 → 일정, 한 거래) */
export async function deletePair(supabase: SupabaseClient, postId: number): Promise<SaveError | null> {
  const { error } = await supabase.rpc('event_notice_delete', { p_post: postId });
  return error ?? null;
}

/** 일정 한 줄 고치기: updated_at 이 읽은 값과 같을 때만. 0줄이면 CONFLICT_TEXT. */
export async function updateEventIfSame(supabase: SupabaseClient, row: AnyRow, values: AnyRow): Promise<{ data: AnyRow | null; error: SaveError | null }> {
  const base = typeof row.updated_at === 'string' ? row.updated_at : '';
  let q = supabase.from('events').update(values).eq('id', row.id as string);
  if (base) q = q.eq('updated_at', base);
  const res = await q.select('*').maybeSingle();
  // 답을 잃은 [마감] · [마감 풀기]: 다시 읽어 바꾸려던 값이면 된 것으로 본다. 화면은 뒤에 목록을 새로 읽으므로 다시 눌러 0줄이 되는 일은 드물다
  if (isLostReply(res.error, res.status)) {
    const again = await supabase.from('events').select('*').eq('id', row.id as string).maybeSingle();
    if (again.data && landedRow(row, values, again.data as AnyRow)) return { data: again.data as AnyRow, error: null };
  }
  if (res.error) return { data: null, error: res.error };
  if (!res.data) return { data: null, error: { message: CONFLICT_TEXT } };
  return { data: res.data as AnyRow, error: null };
}

/** [마감] / [마감 풀기]: is_closed 만 보낸다(트리거가 마감 시각 · 사람을 적는다) */
export function setClosed(supabase: SupabaseClient, row: AnyRow, closed: boolean): Promise<{ data: AnyRow | null; error: SaveError | null }> {
  return updateEventIfSame(supabase, row, { is_closed: closed });
}

/** 일정 한 줄 읽기 */
export async function loadEvent(supabase: SupabaseClient, id: unknown): Promise<{ data: AnyRow | null; error: SaveError | null }> {
  if (typeof id !== 'string' || !id) return { data: null, error: { message: '안내 글에 연결된 일정이 없습니다.' } };
  const { data, error } = await supabase.from('events').select('*').eq('id', id).maybeSingle();
  if (error) return { data: null, error };
  if (!data) return { data: null, error: { message: '연결된 일정을 찾을 수 없습니다. 지워졌거나 권한이 없습니다.' } };
  return { data: data as AnyRow, error: null };
}

/** 대상 학년 · 재원생 대상 칸 확인을 기다리는 최대 시간(이 안에 답이 없으면 칸이 없는 것으로 보고 잠근다) */
export const EVENT_TARGET_PROBE_MS = 11_000;

/**
 * events 에 대상 학년 · 재원생 대상 칸(target_grades · enrolled_only, supabase/events-target.sql)이 있는가 — 글 만들기 화면을 열 때 한 번.
 * 두 칸만 1줄까지 읽어 오류가 없을 때만 true. 칸이 없는 DB(42703) · 읽기 실패 · 늦은 응답(timeoutMs)은 모두 false(잠근 쪽 — "있다"고 치지 않는다).
 * 늦게 온 답은 버린다(한 번 잠그면 그 화면에서는 잠긴 채).
 */
export async function probeEventTargetCols(supabase: SupabaseClient, timeoutMs: number = EVENT_TARGET_PROBE_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  const ask = (async (): Promise<boolean> => {
    try {
      // 없는 칸을 고르면 PostgREST 가 42703 으로 거절한다 — 오류 없이 답이 오면 두 칸이 있다
      const { error } = await supabase.from('events').select('target_grades,enrolled_only').limit(1);
      return !error;
    } catch {
      return false;
    }
  })();
  try {
    return await Promise.race([ask, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** 일정 번호들 → 연결된 안내 글(id · 상태 · updated_at · 제목). 못 읽으면 빈 표 + 오류. */
export async function pairPosts(supabase: SupabaseClient, eventIds: string[]): Promise<{ map: Map<string, AnyRow>; error: SaveError | null }> {
  const map = new Map<string, AnyRow>();
  if (!eventIds.length) return { map, error: null };
  const { data, error } = await supabase.from('posts').select('id,event_id,status,updated_at,title,center_id').in('event_id', eventIds);
  if (error) return { map, error };
  for (const r of (data ?? []) as AnyRow[]) if (typeof r.event_id === 'string') map.set(r.event_id, r);
  return { map, error: null };
}

/** 신청 수(취소 · 불참 제외) — count head 조회만(신청자 칸은 읽지 않는다). 못 세면 null. */
export async function applyCount(supabase: SupabaseClient, eventId: string): Promise<number | null> {
  const { count, error } = await supabase.from('inquiries').select('id', { count: 'exact', head: true }).eq('event_id', eventId).not('status', 'in', '(canceled,no_show)');
  return error || count === null ? null : count;
}

/** "신청 n / 정원 m"(정원이 없으면 "신청 n"). 단위 없이 숫자만(원장님 결정 2026-12-07). */
export function applyLine(n: number | null, capacity: unknown): string {
  const cap = typeof capacity === 'number' ? capacity : null;
  const got = n === null ? '신청 —' : `신청 ${n}`;
  return cap === null ? got : `${got} / 정원 ${cap}`;
}

/** 묶음 SX(정원 자동 마감)가 있는 DB 에서 읽은 일정 줄인가 — select * 에 closed_reason 칸이 있다 */
export function hasSeatsBundle(row: Readonly<Record<string, unknown>>): boolean {
  return Object.prototype.hasOwnProperty.call(row, 'closed_reason');
}

/** 정원 다 참(표시만 — 닫는 것은 DB 묶음 SX 또는 [마감]) */
export function isFull(n: number | null, capacity: unknown): boolean {
  return n !== null && typeof capacity === 'number' && n >= capacity;
}

/** 저장 전 짝 일정의 미리보기 id(아직 events 줄이 없을 때). 미리보기 안 예약 링크에만 쓰인다. */
export const PREVIEW_EVENT_ID = 'preview';

/**
 * 관리자 미리보기(editor/preview.ts → 방문자 글 페이지 ?preview=1)에 글과 함께 넘길 짝 일정.
 * 방문자 칸(post-event.ts EVENT_PUBLIC_COLUMNS)만 골라 넘긴다 — 정원(capacity) · 마감 기록 · 상태는 넘기지 않는다(방문자에게 보이지 않음).
 * 공개된 모양을 보여 주려고 is_visible 은 true. 마감(is_closed)은 실제 값 그대로(마감한 일정은 방문자에게도 마감으로 보인다).
 */
export function previewEvent(src: Readonly<Record<string, unknown>> | null | undefined, extra: { id?: unknown; center_id?: unknown } = {}): Record<string, unknown> | null {
  if (!src) return null;
  const all: Record<string, unknown> = { ...src, ...extra };
  const out: Record<string, unknown> = {};
  for (const k of EVENT_PUBLIC_COLUMNS.split(',')) out[k] = all[k] ?? null;
  out.id = out.id ? String(out.id) : PREVIEW_EVENT_ID;
  out.target_grades = normalizeTargetGrades(all.target_grades);
  out.enrolled_only = all.enrolled_only === true;
  out.is_visible = true;
  out.is_closed = all.is_closed === true;
  return out;
}
