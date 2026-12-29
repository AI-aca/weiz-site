/**
 * 확인 대기 모음(원장님 화면 2단계-나, 설계안 4-3절) — 5개 센터의 확인 요청을 한 목록으로.
 * 기준은 DB(supabase/review-flow.sql):
 *   - 글(posts): status = 'pending'(운영실이 [확인 요청]한 글). 요청 시각 requested_at.
 *   - 설명회 일정(events): status = 'pending'. 요청 시각 requested_at.
 *   - 합격 실적(results): 확인 대기 상태가 없다(9단계). 운영실은 숨긴 줄(is_visible = false)만 넣을 수 있으므로
 *     숨긴 줄 = 공개를 기다리는 줄로 본다. 요청 시각 칸이 없어 넣은 시각(created_at)을 쓴다.
 *     누가 넣었는지 적는 칸이 없어 원장님이 숨긴 줄·내린 줄도 함께 나온다.
 * 원장님(통합 관리자)은 RLS 로 5개 센터 전부를 읽는다. 대시보드 건수 · 메뉴 건수 · 확인 대기 목록이 같은 함수를 쓴다.
 * 5단계: 설명회·간담회 안내 글(틀 event_notice)과 짝인 일정은 한 줄로 센다(글 한 줄 + "일정 1건 함께 공개"). 짝 일정은 일정 줄로 따로 나오지 않는다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdminContext } from './boot';
import { formatDateTime, formatEventAt, h } from './dom.ts';
import { POST_TYPE_LABEL, type PostType } from '../posts.ts';
import { PAIR_TEXT } from './event-pair.ts';
import { requestText, requesterOf, type Requester } from './requester.ts';
import { countOpenRequests, missingFeature, TABLE as EDIT_TABLE } from './edit-request.ts';

export { requesterOf, requestText, type Requester } from './requester.ts';

export type QueueKind = PostType | 'event' | 'result';

/** 거르기 칩 · 카드의 종류 이름(메뉴 이름과 같게, 설명회는 docs/08 확인 흐름 문구 "일정") */
export const KIND_LABEL: Record<QueueKind, string> = {
  notice: POST_TYPE_LABEL.notice,
  story: POST_TYPE_LABEL.story,
  admission: POST_TYPE_LABEL.admission,
  event: '일정',
  result: '실적',
};

export const KIND_ORDER: readonly QueueKind[] = ['notice', 'story', 'admission', 'event', 'result'];

export interface QueueItem {
  kind: QueueKind;
  id: string;
  centerId: string | null;
  title: string;
  /** 분류(센터 이야기 분류 등) 또는 일정 일시 */
  sub: string | null;
  /** 요청 시각(실적은 넣은 시각) */
  at: string | null;
  href: string;
  /** 짝 일정이 함께 공개되는 안내 글(설명회·간담회) */
  pair?: boolean;
  /** 누가 요청했나(requesterOf). 실적은 없음 */
  from?: Requester;
  /** 글의 제목 · 요약 · 본문(loadQueue withText 일 때만 — 목록 카드의 참고 경고를 잰다) */
  text?: { title: string; summary: string; body: string; template: string | null; category: string | null };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const POST_KINDS: readonly PostType[] = ['notice', 'story', 'admission'];

export function reviewHref(kind: QueueKind, id: string | number): string {
  const part = POST_KINDS.includes(kind as PostType) ? 'post' : kind;
  return `/admin/review/#${part}-${id}`;
}

/** 오래된 순(기본) / 최근 순. 시각이 없으면 맨 뒤. */
export function sortQueue(items: QueueItem[], order: 'old' | 'new' = 'old'): QueueItem[] {
  const t = (x: QueueItem) => (x.at ? new Date(x.at).getTime() : Number.NaN);
  return [...items].sort((a, b) => {
    const ta = t(a);
    const tb = t(b);
    if (Number.isNaN(ta) || Number.isNaN(tb)) return Number.isNaN(ta) ? (Number.isNaN(tb) ? 0 : 1) : -1;
    return order === 'old' ? ta - tb : tb - ta;
  });
}

export interface QueueResult {
  items: QueueItem[];
  /** 읽지 못한 종류가 있으면 그 오류 */
  error: { message?: string } | null;
}

/**
 * 확인 대기 전부(5개 센터). 정렬은 오래된 순.
 * withText: 글의 요약 · 본문도 같은 조회로 읽는다(확인 대기 목록의 참고 경고용 — 조회 수는 늘지 않고 받는 글자만 는다. 대시보드는 쓰지 않음).
 */
export async function loadQueue(supabase: SupabaseClient, opts: { withText?: boolean } = {}): Promise<QueueResult> {
  const postCols = `id,type,center_id,category,title,requested_at,requested_by,author_id,template,event_id${opts.withText ? ',summary,body' : ''}`;
  const [posts, events, results] = await Promise.all([
    supabase.from('posts').select(postCols).eq('status', 'pending').order('requested_at', { ascending: true }),
    supabase.from('events').select('id,title,center_id,event_at,requested_at,requested_by').eq('status', 'pending').order('requested_at', { ascending: true }),
    supabase.from('results').select('id,center_id,year,category,school,count,created_at').eq('is_visible', false).order('created_at', { ascending: true }),
  ]);
  const items: QueueItem[] = [];
  const paired = new Set<string>();
  for (const r of (posts.data ?? []) as unknown as Record<string, unknown>[]) {
    const kind = POST_KINDS.includes(r.type as PostType) ? (r.type as PostType) : 'notice';
    const pair = r.template === 'event_notice' && typeof r.event_id === 'string';
    if (pair) paired.add(r.event_id as string);
    items.push({ kind, id: String(r.id), centerId: str(r.center_id) || null, title: str(r.title) || '(제목 없음)', sub: str(r.category) || (pair ? '설명회·간담회·행사' : null), at: str(r.requested_at) || null, href: reviewHref(kind, String(r.id)), pair, from: requesterOf(r), text: opts.withText ? { title: str(r.title), summary: str(r.summary), body: str(r.body), template: str(r.template) || null, category: str(r.category) || null } : undefined });
  }
  for (const r of (events.data ?? []) as Record<string, unknown>[]) {
    if (paired.has(String(r.id))) continue;
    items.push({ kind: 'event', id: String(r.id), centerId: str(r.center_id) || null, title: str(r.title) || '(제목 없음)', sub: str(r.event_at) ? formatEventAt(str(r.event_at)) : null, at: str(r.requested_at) || null, href: reviewHref('event', String(r.id)), from: requesterOf(r) });
  }
  for (const r of (results.data ?? []) as Record<string, unknown>[]) {
    items.push({ kind: 'result', id: String(r.id), centerId: str(r.center_id) || null, title: resultTitle(r), sub: null, at: str(r.created_at) || null, href: reviewHref('result', String(r.id)) });
  }
  return { items: sortQueue(items), error: posts.error ?? events.error ?? results.error ?? null };
}

/** 실적 한 줄의 이름: 연도 · 카테고리 · 학교 · 인원 */
export function resultTitle(r: Record<string, unknown>): string {
  return [typeof r.year === 'number' ? String(r.year) : '', str(r.category), str(r.school), typeof r.count === 'number' ? `${r.count}명` : ''].filter(Boolean).join(' · ');
}

const head = (supabase: SupabaseClient, table: string) => supabase.from(table).select('id', { count: 'exact', head: true });
const n = (r: { count: number | null; error: unknown }): number | null => (r.error || r.count === null ? null : r.count);

/**
 * 확인 대기 건수(메뉴 건수). 못 읽으면 null.
 * 공개 글 수정 요청(묶음 ER — 열린 요청)도 센다: 알림(메일 · 문자)을 쓰지 않으므로 총괄이 메뉴 · 대시보드 숫자로 바로 알게(표가 없는 DB 는 0).
 */
export async function queueCount(supabase: SupabaseClient): Promise<number | null> {
  const [p, e, r, pair, edits] = await Promise.all([
    head(supabase, 'posts').eq('status', 'pending'),
    head(supabase, 'events').eq('status', 'pending'),
    head(supabase, 'results').eq('is_visible', false),
    head(supabase, 'posts').eq('status', 'pending').eq('template', 'event_notice'),
    countOpenRequests(supabase),
  ]);
  const all = [n(p), n(e), n(r), n(pair), edits];
  if (all.some((x) => x === null)) return null;
  // 짝 일정은 안내 글과 한 줄로 센다(짝은 상태가 늘 같다 — DB event_pair_check)
  return (n(p) ?? 0) + Math.max(0, (n(e) ?? 0) - (n(pair) ?? 0)) + (n(r) ?? 0) + (edits ?? 0);
}

/** 센터 관리자 대시보드 건수가 실제로 보이는 곳 한 칸(관리자 점검 F7). href 가 없으면 센터 관리자가 볼 화면이 없다 */
export interface CountPlace {
  key: 'notice' | 'story' | 'event' | 'result';
  label: string;
  n: number;
  href: string | null;
}

/** 확인 대기 · 돌려보냄 글이 보이는 목록(센터 관리자가 들어갈 수 있는 화면만). 옛 실적 표(results)는 센터 관리자 화면이 없다 */
const PLACE: Record<CountPlace['key'], { label: string; href: string | null }> = {
  notice: { label: POST_TYPE_LABEL.notice, href: '/admin/notices/' },
  story: { label: POST_TYPE_LABEL.story, href: '/admin/stories/' },
  // 설명회·간담회 안내 글(짝)은 설명회·간담회 목록에서 일정과 한 줄로 본다
  event: { label: '설명회·간담회·행사', href: '/admin/events/' },
  result: { label: '옛 합격 실적', href: null },
};

const places = (counts: Partial<Record<CountPlace['key'], number | null>>): CountPlace[] =>
  (Object.keys(PLACE) as CountPlace['key'][])
    .map((key) => ({ key, ...PLACE[key], n: counts[key] ?? 0 }))
    .filter((p) => p.n > 0);

/**
 * 돌려보낸 공개 글 수정 요청(묶음 ER, 관리자 점검 1219 C-2) — 종류별 건수. 글 목록 카드의 "수정 요청 돌려보냄"과 같은 기준.
 * 요청 표에는 센터 칸이 없어 그 상태인 요청의 글 번호를 읽고(RLS: 맡은 센터 글만), 그 글의 센터 · 종류를 읽는다. 표가 없는 DB 는 0, 못 읽으면 null.
 */
export async function editCounts(supabase: SupabaseClient, ids: readonly string[], status: 'open' | 'returned'): Promise<{ notice: number; story: number; event: number } | null> {
  const zero = { notice: 0, story: 0, event: 0 };
  const req = await supabase.from(EDIT_TABLE).select('post_id').eq('status', status).limit(1000);
  if (req.error) return missingFeature(req.error) ? zero : null;
  const postIds = ((req.data ?? []) as { post_id: unknown }[]).map((r) => r.post_id).filter((v) => v !== null && v !== undefined);
  if (!postIds.length) return zero;
  const { data, error } = await supabase.from('posts').select('id,type,template,center_id').in('id', postIds as (string | number)[]);
  if (error) return null;
  for (const p of (data ?? []) as Record<string, unknown>[]) {
    if (!ids.includes(str(p.center_id))) continue;
    if (p.template === 'event_notice') zero.event += 1;
    else if (p.type === 'story') zero.story += 1;
    else if (p.type === 'notice') zero.notice += 1;
  }
  return zero;
}

/**
 * 운영실 대시보드: 자기 센터의 확인 대기 · 돌려보냄 건수.
 * pendingAt · returnedAt: 종류별 건수와 그 글이 보이는 목록(0건인 종류는 뺀다 — 대시보드 카드의 가는 길).
 * 확인 대기 = 글·일정 pending + 숨긴 실적 줄, 돌려보냄 = 글·일정 중 돌려보낸 사유가 남은 임시저장(다시 요청하면 DB 가 사유를 지운다)
 *   + 돌려보낸 공개 글 수정 요청(editCounts — 같은 종류 칸에 더한다, C-2). 확인을 기다리는 수정 요청도 확인 대기에 더한다(보낸 뒤 첫 화면에서 사라졌다 — 첫날 따라가기 2026-12-26).
 */
export async function centerReviewCounts(
  supabase: SupabaseClient,
  centerIds: string | readonly string[],
): Promise<{ pending: number | null; returned: number | null; pendingAt: CountPlace[]; returnedAt: CountPlace[] }> {
  // 센터 1곳은 지금과 같은 eq, 여러 센터를 맡은 센터 관리자의 "맡은 센터 전체"는 in(Item 166)
  const ids = typeof centerIds === 'string' ? [centerIds] : [...centerIds];
  const at = (table: string) => (ids.length === 1 ? head(supabase, table).eq('center_id', ids[0]) : head(supabase, table).in('center_id', ids));
  const posts = (type: 'notice' | 'story') => at('posts').eq('type', type);
  const [pn, ps, ep, rp, rn, rs, er, ppair, rpair, edits, asked] = await Promise.all([
    posts('notice').eq('status', 'pending'),
    posts('story').eq('status', 'pending'),
    at('events').eq('status', 'pending'),
    at('results').eq('is_visible', false),
    posts('notice').eq('status', 'draft').not('return_reason', 'is', null),
    posts('story').eq('status', 'draft').not('return_reason', 'is', null),
    at('events').eq('status', 'draft').not('return_reason', 'is', null),
    at('posts').eq('status', 'pending').eq('template', 'event_notice'),
    at('posts').eq('status', 'draft').eq('template', 'event_notice').not('return_reason', 'is', null),
    editCounts(supabase, ids, 'returned'),
    editCounts(supabase, ids, 'open'),
  ]);
  const sum = (...xs: (number | null)[]) => (xs.some((x) => x === null) ? null : xs.reduce<number>((s, x) => s + (x ?? 0), 0));
  // 짝(안내 글 + 일정)은 한 건으로 센다 — 설명회·간담회 목록 쪽(일정 줄)으로 세고 공지사항에서는 뺀다
  const less = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.max(0, a - b));
  const plus = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  const pending = { notice: plus(less(n(pn), n(ppair)), asked?.notice ?? null), story: plus(n(ps), asked?.story ?? null), event: plus(n(ep), asked?.event ?? null), result: n(rp) };
  const returned = { notice: plus(less(n(rn), n(rpair)), edits?.notice ?? null), story: plus(n(rs), edits?.story ?? null), event: plus(n(er), edits?.event ?? null) };
  return {
    pending: sum(pending.notice, pending.story, pending.event, pending.result),
    returned: sum(returned.notice, returned.story, returned.event),
    pendingAt: places(pending),
    returnedAt: places(returned),
  };
}

/** 메뉴의 "확인 대기" 옆 건수를 채운다(원장님만). 처리 뒤 다시 부른다. */
export async function refreshNavCount(supabase: SupabaseClient): Promise<void> {
  const badge = document.querySelector<HTMLElement>('[data-review-count]');
  if (!badge) return;
  const count = await queueCount(supabase);
  if (count === null) {
    badge.hidden = true;
    return;
  }
  badge.replaceChildren(String(count), h('span', { class: 'sr-only' }, '건'));
  badge.hidden = false;
}

/**
 * 목록 카드(시안 dir-queue): 센터 · 종류 · 분류 / 제목 / 요청 줄(requestText) / [열어 보기].
 * 글자가 있는 글(item.text)은 참고 경고 줄 자리(data-queue-warn, 처음 숨김)를 둔다 — 확인 대기 화면이 재서 채운다.
 */
export function queueCard(item: QueueItem, ctx: AdminContext): HTMLElement {
  const when = item.at ? formatDateTime(item.at) : '';
  const meta = item.kind === 'result' ? (when ? `입력 ${when}` : '') : requestText(item.from ?? 'none', when);
  return h(
    'li',
    { class: 'adm-card adm-q-card', 'data-queue-item': `${item.kind}-${item.id}`, 'data-kind': item.kind },
    h(
      'p',
      { class: 'adm-badges' },
      h('span', { class: 'adm-badge' }, ctx.centerName(item.centerId)),
      h('span', { class: 'adm-badge' }, KIND_LABEL[item.kind]),
      item.kind !== 'event' && item.sub ? h('span', { class: 'adm-badge' }, item.sub) : null,
    ),
    h('p', { class: 'adm-card__title' }, item.title),
    item.kind === 'event' && item.sub ? h('p', { class: 'adm-card__meta' }, item.sub) : null,
    item.pair ? h('p', { class: 'adm-card__meta', 'data-pair': '' }, PAIR_TEXT.queue) : null,
    meta ? h('p', { class: 'adm-card__meta', 'data-queue-from': item.from ?? '' }, meta) : null,
    item.text ? h('p', { class: 'adm-card__meta adm-q-warn', 'data-queue-warn': '', hidden: true }) : null,
    h('div', { class: 'adm-card__actions' }, h('a', { class: 'adm-btn', href: item.href }, '열어 보기')),
  );
}
