/**
 * 공개된 글의 "수정 요청"(Item 166, 원장님 결정 2026-12-18 — 글은 그대로 보이고 수정 요청 → 총괄 확인 뒤 바뀜).
 * DB 묶음 ER(supabase/edit-requests.sql): 표 post_edit_requests(글 하나에 요청 하나) · 함수 post_edit_request_submit · withdraw · return · apply.
 *
 * - 센터 관리자가 공개 글을 고쳐 [수정 요청 보내기] → 요청 표에만 저장(방문자 화면은 그대로). 공개 글과 다른 칸만 담긴다(서버도 다시 고른다).
 * - 총괄 관리자가 확인 대기 화면의 "공개 글 수정 요청"에서 전 · 후를 보고 [반영] 또는 [돌려보내기](사유 한 줄).
 * - 요청한 사람은 자기 글 목록 · 글 화면에서 "수정 요청 중 / 돌려보냄(사유)"을 보고 다시 고쳐 보내거나 요청을 거둔다.
 * - 묶음을 넣기 전 DB(표 없음 — PGRST205 · 42P01)에서는 기능이 꺼진 것으로 보고 화면은 지금처럼(센터 관리자에게 공개 글은 [내리기]만).
 *   표를 읽다가 다른 까닭으로 실패하면 "모름"으로 보고 역시 지금처럼(고친 값을 보낼 곳이 확실하지 않으면 칸을 열지 않는다 — 값을 조용히 잃지 않게).
 * 이 파일은 DOM 을 쓰지 않는다(단위 시험 __tests__/edit-request.test.ts 가 바로 읽는다). 그리는 일은 screens/edit-requests.ts · posts.ts · write.ts.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isLostReply, type SaveError } from './landed.ts';
import { mediaToRemove, type MediaSet } from './review.ts';
import { toFiles, toImages } from '../posts.ts';
import { coverPlainOf, withCoverPlain } from '../cover-plain.ts';

export type { SaveError } from './landed.ts';
type AnyRow = Readonly<Record<string, unknown>>;

export type EditRequestStatus = 'open' | 'returned';

export interface EditRequest {
  post_id: number;
  status: EditRequestStatus;
  /** 바꿀 글 칸(공개 글과 다른 칸만) */
  post_values: Record<string, unknown>;
  /** 바꿀 일정 칸(설명회·간담회 안내 글만) */
  event_values: Record<string, unknown> | null;
  base_updated_at: string | null;
  /** 요청할 때 짝 일정의 고친 시각(설명회·간담회 안내 글만) */
  base_event_updated_at: string | null;
  requested_by: string | null;
  requested_at: string | null;
  return_reason: string | null;
  reviewed_at: string | null;
  updated_at: string;
}

/** 요청에 담는 글 칸(DB post_edit_post_changes — 5G 와 같은 칸에서 맨 위 고정(pinned)을 뺌. 고정은 총괄만 바꾼다) */
export const POST_KEYS = ['category', 'title', 'summary', 'body', 'cover_url', 'images', 'attachments', 'consent_confirmed', 'template_data'] as const;
/** 요청에 담는 일정 칸(DB post_edit_event_changes) */
export const EVENT_KEYS = ['kind', 'title', 'event_at', 'ends_at', 'apply_until', 'location', 'target', 'target_grades', 'enrolled_only', 'capacity', 'body'] as const;

export const TABLE = 'post_edit_requests';
export const COLUMNS = 'post_id,status,post_values,event_values,base_updated_at,base_event_updated_at,requested_by,requested_at,return_reason,reviewed_at,updated_at';

export const EDIT_TEXT = {
  open: '수정 요청 중',
  returned: '돌려보냄',
  send: '수정 요청 보내기',
  resend: '고쳐서 다시 보내기',
  withdraw: '수정 요청 거두기',
  apply: '반영',
  return: '돌려보내기',
  sent: '수정 요청을 보냈습니다. 총괄 관리자가 반영하면 공개 글이 바뀝니다.',
  withdrawn: '수정 요청을 거뒀습니다. 공개 글은 그대로입니다.',
  /** 거두기의 답을 잃고 다시 읽어 보니 */
  alreadyApplied: '수정 요청이 이미 반영되었습니다. 거두지 않았고, 공개 글은 고친 내용으로 보입니다.',
  goneChanged: '수정 요청은 이미 없고 그 사이 공개 글이 바뀌었습니다. 새로 읽은 공개 글을 확인하세요.',
  applied: '반영했습니다. 공개 글이 바뀌었습니다.',
  returnedDone: '돌려보냈습니다. 공개 글은 그대로입니다.',
  managerNote: '공개 중인 글입니다. 고친 내용은 "수정 요청"으로 따로 저장되고, 총괄 관리자가 반영할 때까지 방문자에게는 지금 글이 그대로 보입니다.',
  openNote: '총괄 관리자가 확인하고 있습니다. 반영되기 전까지 방문자에게는 지금 공개된 글이 보입니다. 더 고쳐 다시 보내거나 요청을 거둘 수 있습니다.',
  returnedNote: '총괄 관리자가 돌려보냈습니다. 공개 글은 그대로입니다. 고쳐서 다시 보내거나 요청을 거두세요.',
  ownerNote: '이 글에 센터 관리자의 수정 요청이 있습니다. 직접 고치면 공개 글이 바로 바뀌고, 수정 요청은 따로 남습니다.',
  ownerOpen: '수정 요청 보기',
  noChange: '바뀐 내용이 없습니다. 고친 뒤 보내세요.',
  notPublished: '이 글은 지금 공개 중이 아닙니다. 반영할 수 없으니 돌려보내 주세요.',
  stale: '요청을 만든 뒤 공개 글(또는 일정)이 바뀌었습니다. 아래 "지금"은 바뀐 뒤의 공개 글입니다. 반영하면 요청한 칸이 지금 값을 덮어씁니다 — 바뀐 곳을 다시 보고 반영하거나 돌려보내세요.',
  staleConfirm: '요청을 만든 뒤 바뀐 공개 글(위 "지금")을 다시 보았습니다',
  closeOnly: '요청을 보낸 뒤 일정의 신청 마감(또는 마감 풀기)만 바뀌었습니다. 글 · 일정 내용은 요청 때 그대로입니다.',
  centerLocked: '공개 중인 글의 센터는 수정 요청으로 바꿀 수 없습니다.',
  staleNeeds:'요청을 만든 뒤 공개 글이 바뀌었습니다. 바뀐 곳을 다시 보고 아래 확인 칸을 고른 뒤 반영하거나, 돌려보내세요.',
  /** 글을 내려 둔 사이(요청은 남음 — 총괄 결정 2026-12-18) */
  pausedManager: '이 글은 지금 내려져 있어 수정 요청이 반영되지 않습니다. 요청은 남아 있고, 글이 다시 공개되면 총괄 관리자가 반영할 수 있습니다. 필요 없으면 요청을 거두세요.',
  pausedOwner: '이 글은 지금 내려져 있어 수정 요청을 반영할 수 없습니다. 요청은 남아 있습니다 — 다시 공개한 뒤 반영하거나 돌려보내세요.',
  pinnedLocked: '맨 위 고정은 수정 요청으로 바꿀 수 없습니다. 총괄 관리자가 바꿉니다.',
  nameFix: '사람 이름이면 [돌려보내기]로 센터 관리자에게 가려 달라고 하세요. 이름이 아니면 [이름이 아닙니다]를 누르세요.',
  fixByReturn: '반영하지 않았습니다. 고칠 곳은 [돌려보내기]로 센터 관리자에게 알리세요.',
  /** 글쓰기 화면(설명회 안내 글) 마지막 걸음 이름 */
  stepLabel: '수정 요청',
  notKept: '쓰던 내용은 이 화면에 그대로 있습니다(이 기기에 보관하지 못했습니다). 화면을 닫지 말고 다시 누르세요.',
  /** 서버가 "다시 열어 확인하세요"를 권하는데 이 기기에 보관하지 못했을 때 — 다시 열면 쓰던 내용을 잃으므로 한 가지 행동만(PR #261 채점 권고 2) */
  notKeptReopen: '쓰던 내용은 이 기기에 보관하지 못했습니다. 쓴 내용을 따로 복사해 둔 뒤 다시 열어 확인하세요.',
  kept: '쓰던 내용은 이 기기에 남아 있습니다.',
  withdrawConfirm: '수정 요청을 거둘까요? 보낸 고친 내용은 사라지고 공개 글은 그대로입니다.',
  applyConfirm: '반영할까요? 공개 글이 바로 바뀝니다.',
  unpublishWithRequest: '내리면 수정 요청은 반영할 수 없게 됩니다(남은 요청은 거둘 수 있습니다). 내릴까요?',
} as const;

/** 거두기를 누른 뒤 알림(끝마다) */
export const WITHDRAW_TEXT = { withdrawn: EDIT_TEXT.withdrawn, applied: EDIT_TEXT.alreadyApplied, changed: EDIT_TEXT.goneChanged } as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const REOPEN = /\s*다시 열어 확인하세요\.?$/;

/**
 * 글 저장 · 수정 요청이 실패했을 때 안내 한 줄: 실패 까닭 + 쓰던 내용이 어디 있는지. 두 문장이 서로 다른 행동을 권하지 않게 한다(PR #261 채점 권고 2).
 * - 이 기기에 보관함: 까닭 그대로 + "이 기기에 남아 있습니다".
 * - 보관 못 함 + 까닭이 "다시 열어 확인하세요"(충돌): "쓴 내용을 따로 복사해 둔 뒤 다시 열어 확인하세요" 한 가지로.
 * - 보관 못 함 + 그 밖의 까닭(연결 끊김 등): "화면을 닫지 말고 다시 누르세요".
 */
export function failKeptText(reason: string, kept: boolean): string {
  if (kept) return `${reason} ${EDIT_TEXT.kept}`;
  if (REOPEN.test(reason)) return `${reason.replace(REOPEN, '')} ${EDIT_TEXT.notKeptReopen}`;
  return `${reason} ${EDIT_TEXT.notKept}`;
}

/** 표 · 함수가 없는 DB(묶음 ER 적용 전)의 오류인가 — PostgREST 표 없음(PGRST205) · 함수 없음(PGRST202) · DB 42P01 */
export function missingFeature(error: SaveError | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === 'PGRST202' || error.code === '42P01') return true;
  return /post_edit_request/.test(error.message ?? '') && /could not find|does not exist/i.test(error.message ?? '');
}

/** 줄 한 개를 EditRequest 로(모양이 틀린 줄은 null) */
export function toEditRequest(raw: unknown): EditRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = Number(r.post_id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const status: EditRequestStatus = r.status === 'returned' ? 'returned' : 'open';
  const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
  return {
    post_id: id,
    status,
    post_values: obj(r.post_values) ?? {},
    event_values: obj(r.event_values),
    base_updated_at: str(r.base_updated_at) || null,
    base_event_updated_at: str(r.base_event_updated_at) || null,
    requested_by: str(r.requested_by) || null,
    requested_at: str(r.requested_at) || null,
    return_reason: str(r.return_reason) || null,
    reviewed_at: str(r.reviewed_at) || null,
    updated_at: str(r.updated_at),
  };
}

/** 글 하나의 요청 읽기: off(묶음 적용 전) · error(모름 — 지금처럼) · on(req 는 없으면 null) */
export type EditLoad = { state: 'off' } | { state: 'error'; error: SaveError } | { state: 'on'; req: EditRequest | null };

export async function loadEditRequest(supabase: SupabaseClient, postId: number | string): Promise<EditLoad> {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq('post_id', Number(postId)).maybeSingle();
  if (error) return missingFeature(error) ? { state: 'off' } : { state: 'error', error };
  return { state: 'on', req: toEditRequest(data) };
}

/** 여러 글의 요청(목록 표시). 묶음 적용 전 · 실패면 null(표시 없음 — 목록은 그대로) */
export async function loadEditRequests(supabase: SupabaseClient, postIds: readonly (number | string)[]): Promise<Map<number, EditRequest> | null> {
  const ids = [...new Set(postIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).in('post_id', ids);
  if (error) return null;
  const out = new Map<number, EditRequest>();
  for (const raw of (data ?? []) as unknown[]) {
    const r = toEditRequest(raw);
    if (r) out.set(r.post_id, r);
  }
  return out;
}

/** 총괄 관리자 확인 목록: 열린(수정 요청 중) 요청, 오래된 순. off = 묶음 적용 전 */
export async function loadOpenRequests(supabase: SupabaseClient): Promise<{ state: 'off' } | { state: 'error'; error: SaveError } | { state: 'on'; items: EditRequest[] }> {
  const { data, error } = await supabase.from(TABLE).select(COLUMNS).eq('status', 'open').order('requested_at', { ascending: true }).limit(200);
  if (error) return missingFeature(error) ? { state: 'off' } : { state: 'error', error };
  return { state: 'on', items: ((data ?? []) as unknown[]).map(toEditRequest).filter((r): r is EditRequest => r !== null) };
}

/** 열린 수정 요청 수(머리 메뉴 · 대시보드 "확인 대기" — 알림을 쓰지 않으므로 여기서 알린다). 묶음 적용 전이면 0, 못 읽으면 null */
export async function countOpenRequests(supabase: SupabaseClient): Promise<number | null> {
  const { data, error } = await supabase.from(TABLE).select('post_id').eq('status', 'open').limit(1000);
  if (error) return missingFeature(error) ? 0 : null;
  return Array.isArray(data) ? data.length : 0;
}

// ── 값 맞추기(DB post_edit_post_changes 와 같은 규칙) ─────────────────────────

/** 글 칸 하나를 저장되는 꼴로: 빈 글자 → null(분류 · 요약 · 대표 이미지), 본문은 빈 글자, 사진 · 첨부는 빈 배열, 참거짓은 false */
export function normPostValue(key: string, v: unknown): unknown {
  switch (key) {
    case 'category':
    case 'summary':
    case 'cover_url':
      return typeof v === 'string' && v !== '' ? v : null;
    case 'title':
      return typeof v === 'string' ? v : null;
    case 'body':
      return typeof v === 'string' ? v : '';
    case 'images':
    case 'attachments':
      return Array.isArray(v) ? v : [];
    case 'pinned':
    case 'consent_confirmed':
      return v === true;
    default:
      return v === undefined ? null : v;
  }
}

/** 순서까지 같은 값인가(JSON 으로 견줌 — 객체 열쇠 순서는 맞춰서) */
export function sameValue(a: unknown, b: unknown): boolean {
  return stable(a) === stable(b);
}
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** 보낼 글 칸 가운데 공개 글과 다른 칸만(요청 칸 이름만 — 상태 · 센터 · 틀은 버림) */
export function postChanges(post: AnyRow, values: AnyRow): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of POST_KEYS) {
    if (!Object.hasOwn(values, k)) continue;
    const v = normPostValue(k, values[k]);
    if (!sameValue(v, normPostValue(k, post[k]))) out[k] = v;
  }
  return out;
}

const tsOf = (v: unknown): number | null => {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};
const blank = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** 일정 칸 하나가 지금 일정과 같은가(DB post_edit_event_changes 와 같은 규칙) */
export function sameEventValue(key: string, a: unknown, b: unknown): boolean {
  switch (key) {
    case 'event_at':
    case 'ends_at':
    case 'apply_until':
      return tsOf(a) === tsOf(b);
    case 'location':
    case 'target':
    case 'body':
      return blank(a) === blank(b);
    case 'capacity': {
      const n = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
      return n(a) === n(b);
    }
    case 'target_grades':
      return sameValue(Array.isArray(a) ? a : [], Array.isArray(b) ? b : []);
    case 'enrolled_only':
      return (a === true) === (b === true);
    default:
      return (a ?? null) === (b ?? null);
  }
}

/** 보낼 일정 칸 가운데 지금 일정과 다른 칸만 */
export function eventChanges(event: AnyRow, values: AnyRow): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of EVENT_KEYS) {
    if (!Object.hasOwn(values, k)) continue;
    if (!sameEventValue(k, values[k], event[k])) out[k] = values[k];
  }
  return out;
}

/** 공개 글 위에 요청한 칸을 얹은 줄(센터 관리자 화면의 칸 처음 값 · 반영 뒤 모습) */
export function withRequest<T extends AnyRow>(post: T, req: EditRequest | null): T {
  if (!req) return post;
  const next: Record<string, unknown> = { ...post };
  for (const k of POST_KEYS) if (Object.hasOwn(req.post_values, k)) next[k] = normPostValue(k, req.post_values[k]);
  return next as T;
}

/** 지금 일정 위에 요청한 일정 칸을 얹은 줄 */
export function eventWithRequest<T extends AnyRow>(event: T, req: EditRequest | null): T {
  if (!req?.event_values) return event;
  return { ...event, ...req.event_values } as T;
}

// ── 바뀐 곳(총괄 관리자 화면 전 · 후) ────────────────────────────────

export type DiffKind = 'text' | 'long' | 'images' | 'files' | 'cover' | 'bool' | 'datetime' | 'list' | 'template';

export interface DiffRow {
  /** 'post.title' · 'event.event_at' 꼴 */
  key: string;
  label: string;
  kind: DiffKind;
  before: unknown;
  after: unknown;
}

const POST_LABEL: Record<(typeof POST_KEYS)[number], [string, DiffKind]> = {
  title: ['제목', 'text'],
  category: ['분류', 'text'],
  summary: ['요약', 'text'],
  body: ['본문', 'long'],
  cover_url: ['대표 이미지', 'cover'],
  images: ['사진', 'images'],
  attachments: ['첨부 파일', 'files'],
  consent_confirmed: ['본인 · 학부모 동의 확인', 'bool'],
  template_data: ['틀 내용(표 · 목록)', 'template'],
};
const EVENT_LABEL: Record<(typeof EVENT_KEYS)[number], [string, DiffKind]> = {
  kind: ['일정 종류', 'text'],
  title: ['일정 제목', 'text'],
  event_at: ['설명회 날짜 · 시각', 'datetime'],
  ends_at: ['끝나는 시각', 'datetime'],
  apply_until: ['신청 마감', 'datetime'],
  location: ['장소', 'text'],
  target: ['대상 덧붙이는 말', 'text'],
  target_grades: ['대상 학년', 'list'],
  enrolled_only: ['재원생 대상', 'bool'],
  capacity: ['정원', 'text'],
  body: ['일정 설명', 'long'],
};

/** 글 칸 하나의 바뀐 곳. 틀 자료에 함께 든 "사진 위에 제목 얹지 않기"(../cover-plain.ts)는 따로 한 줄로 보인다 */
function postDiff(k: (typeof POST_KEYS)[number], before: unknown, after: unknown): DiffRow[] {
  if (sameValue(before, after)) return [];
  const [label, kind] = POST_LABEL[k];
  if (k !== 'template_data') return [{ key: `post.${k}`, label, kind, before, after }];
  const out: DiffRow[] = [];
  const [b, a] = [withCoverPlain(before, false), withCoverPlain(after, false)];
  if (!sameValue(b, a)) out.push({ key: `post.${k}`, label, kind, before: b, after: a });
  const [on, next] = [coverPlainOf(before), coverPlainOf(after)];
  if (on !== next) out.push({ key: 'post.cover_plain', label: '사진 위에 제목 얹지 않기', kind: 'bool', before: on, after: next });
  return out;
}

/** 요청에서 바뀐 칸을 "지금 → 바꾼 뒤"로. 지금 값과 같아진 칸(그 사이 총괄이 같은 값으로 고침)은 뺀다 */
export function diffRows(post: AnyRow, event: AnyRow | null, req: EditRequest): DiffRow[] {
  const out: DiffRow[] = [];
  for (const k of POST_KEYS) {
    if (!Object.hasOwn(req.post_values, k)) continue;
    const before = normPostValue(k, post[k]);
    const after = normPostValue(k, req.post_values[k]);
    out.push(...postDiff(k, before, after));
  }
  if (req.event_values) {
    for (const k of EVENT_KEYS) {
      if (!Object.hasOwn(req.event_values, k)) continue;
      const before = event ? event[k] : null;
      const after = req.event_values[k];
      if (event && sameEventValue(k, after, before)) continue;
      const [label, kind] = EVENT_LABEL[k];
      out.push({ key: `event.${k}`, label, kind, before: before ?? null, after: after ?? null });
    }
  }
  return out;
}

/** 이 기기에 남은 글(자동 보관본)의 칸 — editor/draft.ts Draft 와 같은 모양(이 파일은 DOM · 보관소를 읽지 않으므로 모양만) */
export interface KeptPost {
  fields: { center_id: string | null; title: string; category: string; summary: string; body: string; pinned: boolean; consent: boolean };
  templateData?: unknown;
  cover: string | null;
  images: unknown[];
  files: unknown[];
}

/**
 * 이 기기에 남은 글과 지금 서버 글이 다른 칸만 "지금 서버 → 내 글"로(E-1 — 다른 사람이 먼저 고친 글을 [이어 쓰기]로 덮어쓰기 전에 보여 준다).
 * 칸 이름 · 보이는 꼴은 수정 요청의 바뀐 곳과 같다(맨 위 고정만 더함 — 수정 요청에는 없는 칸).
 */
export function keptDiffRows(server: AnyRow, kept: KeptPost): DiffRow[] {
  const mine: Record<string, unknown> = {
    title: kept.fields.title,
    category: kept.fields.category,
    summary: kept.fields.summary,
    body: kept.fields.body,
    cover_url: kept.cover,
    images: kept.images,
    attachments: kept.files,
    consent_confirmed: kept.fields.consent,
    template_data: kept.templateData ?? null,
  };
  const out: DiffRow[] = [];
  for (const k of POST_KEYS) {
    const before = normPostValue(k, server[k]);
    const after = normPostValue(k, mine[k]);
    out.push(...postDiff(k, before, after));
  }
  if ((server.pinned === true) !== (kept.fields.pinned === true)) out.push({ key: 'post.pinned', label: '맨 위 고정', kind: 'bool', before: server.pinned === true, after: kept.fields.pinned === true });
  return out;
}

/** 설명회 일정 입력 칸(post-event-input.ts EventForm 과 같은 모양 — 이 파일은 그 모듈을 읽지 않으므로 모양만) */
export interface KeptEvent {
  kind: string;
  at: string;
  end: string;
  apply: string;
  location: string;
  target: string;
  target_grades: readonly string[];
  enrolled_only: boolean;
  capacity: string;
}
/** 입력 칸 → 일정 칸 이름(수정 요청의 바뀐 곳과 같은 칸 이름 · 꼴, EVENT_LABEL) */
const KEPT_EVENT_KEYS: ReadonlyArray<[keyof KeptEvent, (typeof EVENT_KEYS)[number]]> = [
  ['kind', 'kind'],
  ['at', 'event_at'],
  ['end', 'ends_at'],
  ['apply', 'apply_until'],
  ['location', 'location'],
  ['target', 'target'],
  ['target_grades', 'target_grades'],
  ['enrolled_only', 'enrolled_only'],
  ['capacity', 'capacity'],
];
/** 입력 칸 값 보이는 꼴: 날짜 · 시각은 "2026-12-20 14:00"(입력 칸 글자 그대로, T 만 띄어 씀) */
const keptEventValue = (k: keyof KeptEvent, v: unknown): unknown => {
  if (k === 'target_grades') return Array.isArray(v) ? [...v] : [];
  if (k === 'enrolled_only') return v === true;
  const t = typeof v === 'string' ? v.trim() : '';
  return k === 'at' ? t.replace('T', ' ') : t;
};
/**
 * 설명회 글: 이 기기에 남은 일정 입력 값과 지금 서버 일정이 다른 칸(관리자 고침 3차 4 — 권고 8). 칸 이름은 수정 요청의 바뀐 곳과 같다.
 * 날짜 · 시각 칸은 입력 칸 글자로 견준다(두 쪽 모두 eventFormOf · 입력 칸 꼴 — 시간대 바꿈 없음).
 */
export function keptEventRows(server: KeptEvent, kept: KeptEvent): DiffRow[] {
  const out: DiffRow[] = [];
  for (const [k, col] of KEPT_EVENT_KEYS) {
    const before = keptEventValue(k, server[k]);
    const after = keptEventValue(k, kept[k]);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const [label, kind] = EVENT_LABEL[col];
    out.push({ key: `event.${col}`, label, kind: kind === 'datetime' ? 'text' : kind, before, after });
  }
  return out;
}

/**
 * 요청을 만든 뒤 공개 글(설명회 안내 글이면 짝 일정도)이 바뀌었는가 — 요청할 때 기록한 시각과 지금 고친 시각이 다르면.
 * 기록이 없으면(알 수 없음) 바뀐 것으로 본다(DB post_edit_request_apply 와 같은 판단 — 확인 없이 덮어쓰지 않게).
 */
export function staleRequest(post: AnyRow, req: EditRequest, event: AnyRow | null = null): boolean {
  const differs = (now: unknown, base: string | null) => tsOf(now) === null || tsOf(base) === null || tsOf(now) !== tsOf(base);
  if (differs(post.updated_at, req.base_updated_at)) return true;
  return event !== null && differs(event.updated_at, req.base_event_updated_at);
}

/** 일정 활동 기록 한 줄(audit_logs — 총괄만 읽는다. target_id = 일정 번호) */
export interface EventLog {
  target_id: string | null;
  action: string;
  created_at: string;
  meta?: unknown;
}

/** 마감 칸은 글 · 일정 "내용"이 아니다(신청 마감 · 마감 풀기 · 정원 자동 마감 — event-notice.sql 의 내용 비교에서도 뺀다) */
const CLOSE_FIELDS = new Set(['is_closed', 'closed_reason', 'over_capacity_ok']);
const CLOSE_ACTIONS = new Set(['event.close', 'event.reopen', 'event.autoclose']);

function closeLog(l: EventLog): boolean {
  if (CLOSE_ACTIONS.has(l.action)) return true;
  if (l.action !== 'event.update') return false;
  const meta = l.meta && typeof l.meta === 'object' ? (l.meta as Record<string, unknown>) : {};
  const fields = Array.isArray(meta.fields) ? meta.fields : [];
  return fields.length > 0 && fields.every((f) => typeof f === 'string' && CLOSE_FIELDS.has(f));
}

/**
 * 요청 뒤 바뀐 것이 일정의 마감뿐인가(PR #259 재채점 권고 1 — 마감 · 마감 풀기만으로 "요청 뒤 바뀜" 확인을 묻지 않게).
 * 글 시각은 그대로이고 일정 시각만 늦어졌으며, 그 사이 이 일정의 활동 기록이 모두 마감 · 마감 풀기이고,
 * 지금 일정 시각이 그 기록 하나(같은 거래의 now()) 또는 방문자 신청으로 된 정원 자동 마감(기록 없음 — closed_at = updated_at)으로 설명될 때만 true.
 * 기록을 못 읽었거나(null) 설명되지 않으면 false — 확인을 묻는 쪽(안전한 쪽). DB 반영 함수는 그대로 "다시 보았음"을 받는다.
 */
export function closeOnlyChange(post: AnyRow, req: EditRequest, event: AnyRow | null, logs: EventLog[] | null): boolean {
  if (!event || logs === null) return false;
  const postNow = tsOf(post.updated_at);
  if (postNow === null || postNow !== tsOf(req.base_updated_at)) return false;
  const base = tsOf(req.base_event_updated_at);
  const now = tsOf(event.updated_at);
  if (base === null || now === null || now <= base) return false;
  const mine = logs.filter((l) => String(l.target_id ?? '') === String(event.id ?? '') && (tsOf(l.created_at) ?? 0) > base);
  if (!mine.every(closeLog)) return false;
  if (mine.some((l) => tsOf(l.created_at) === now)) return true;
  return event.is_closed === true && event.closed_reason === 'full' && tsOf(event.closed_at) === now;
}

/** 일정들의 활동 기록(since 뒤). 표가 없거나 못 읽거나 너무 많으면 null(마감뿐인지 모름 — 확인을 묻는다) */
export async function loadEventLogs(supabase: SupabaseClient, eventIds: string[], since: string | null): Promise<EventLog[] | null> {
  if (!eventIds.length) return [];
  let q = supabase.from('audit_logs').select('target_id,action,created_at,meta').eq('target_type', 'events').in('target_id', eventIds);
  if (since) q = q.gt('created_at', since);
  const { data, error } = await q.order('created_at', { ascending: true }).limit(500);
  if (error || !Array.isArray(data) || data.length >= 500) return null;
  return data as EventLog[];
}

/** 본문 줄 견주기: 앞 · 뒤에 없는 줄을 표시(긴 글을 나란히 볼 때 바뀐 줄만 눈에 띄게) */
export function lineMarks(before: string, after: string): { before: { text: string; gone: boolean }[]; after: { text: string; added: boolean }[] } {
  const a = before.split('\n');
  const b = after.split('\n');
  const inA = new Map<string, number>();
  const inB = new Map<string, number>();
  for (const l of a) inA.set(l, (inA.get(l) ?? 0) + 1);
  for (const l of b) inB.set(l, (inB.get(l) ?? 0) + 1);
  const useB = new Map(inB);
  const useA = new Map(inA);
  return {
    before: a.map((text) => {
      const n = useB.get(text) ?? 0;
      if (n > 0) useB.set(text, n - 1);
      return { text, gone: n === 0 };
    }),
    after: b.map((text) => {
      const n = useA.get(text) ?? 0;
      if (n > 0) useA.set(text, n - 1);
      return { text, added: n === 0 };
    }),
  };
}

// ── 보관함 파일(사진 · 첨부) 정리 ───────────────────────────────

export function mediaOf(row: AnyRow | null | undefined): MediaSet {
  return { cover: row ? str(row.cover_url) || null : null, images: row ? toImages(row.images) : [], files: row ? toFiles(row.attachments) : [] };
}
const urlsOf = (m: MediaSet): Set<string> => new Set([m.cover, ...m.images.flatMap((i) => [i.url, i.thumb]), ...m.files.map((f) => f.url)].filter((u): u is string => !!u));

/**
 * 요청을 보낸 뒤 지울 파일: 앞 요청에만 있던 파일 · 이번에 올렸지만 넣지 않은 파일. 공개 글이 쓰는 파일은 지우지 않는다
 * (공개 글은 반영 전까지 그대로 보여야 한다 — 공개 글 [빼기]는 반영할 때 총괄 쪽이 지운다).
 */
export function mediaAfterSubmit(post: MediaSet, prevRequest: MediaSet | null, kept: MediaSet, fresh: Iterable<string>): string[] {
  const live = urlsOf(post);
  return mediaToRemove(prevRequest ?? { cover: null, images: [], files: [] }, kept, fresh).filter((u) => !live.has(u));
}

/** 요청을 거둔 뒤 지울 파일: 요청에만 있던 파일(공개 글이 쓰는 파일은 두고) */
export function mediaAfterWithdraw(post: MediaSet, request: MediaSet): string[] {
  return mediaToRemove(request, post, []);
}

/**
 * 거두기가 끝난 뒤 지울 파일: 요청에만 있던 파일 + 이번에 올렸지만 보내지 않은 파일. 화면을 연 때의 공개 글(post)이 쓰는 것은 두고,
 * 다시 읽은 공개 글(now — 답을 잃었을 때)이 쓰는 것도 둔다(그 사이 반영됐으면 요청의 사진이 공개 글의 사진이다 — PR 410 채점 1).
 */
export function mediaAfterGone(post: MediaSet, request: MediaSet, fresh: Iterable<string>, now: MediaSet | null): string[] {
  const live = new Set([...urlsOf(post), ...(now ? urlsOf(now) : [])]);
  return [...new Set([...mediaAfterWithdraw(post, request), ...fresh])].filter((u) => !live.has(u));
}

/** 반영한 뒤 지울 파일: 공개 글에서 빠진 옛 파일(지금 편집 화면의 [빼기] 뒤 저장과 같은 판단) */
export function mediaAfterApply(post: MediaSet, applied: MediaSet): string[] {
  return mediaToRemove(post, applied, []);
}

// ── 서버 호출 ─────────────────────────────────────────

/** 답을 잃은 요청 보내기 · 거두기 · 돌려보내기 · 반영(읽어 둔 글 · 요청마다): 다시 눌러 거절되면 앞 요청이 된 것인지 본다 */
const lostCalls = new WeakMap<object, string>();
/** 답을 잃었거나 앞서 잃은 같은 일이 거절됐으면 done 으로 다시 읽어 본다. 이미 됐으면 오류를 없앤다 */
async function unlessDone(about: object, what: string, res: { error: SaveError | null; status?: number }, done: () => Promise<boolean>): Promise<SaveError | null> {
  if (!res.error) return null;
  const lost = isLostReply(res.error, res.status);
  if (!lost && lostCalls.get(about) !== what) return res.error;
  lostCalls.set(about, what);
  return (await done()) ? null : res.error;
}

export async function submitEditRequest(
  supabase: SupabaseClient,
  post: AnyRow,
  postValues: Record<string, unknown>,
  eventValues: Record<string, unknown> | null,
  req: EditRequest | null,
): Promise<{ updatedAt: string | null; error: SaveError | null }> {
  const { data, error: raw, status } = await supabase.rpc('post_edit_request_submit', {
    p_post: Number(post.id),
    p_post_values: postValues,
    p_event_values: eventValues,
    p_base_updated_at: str(post.updated_at) || null,
    p_request_updated_at: req?.updated_at || null,
  });
  let updatedAt = typeof data === 'string' ? data : null;
  const error = await unlessDone(post, 'submit', { error: raw, status }, async () => {
    const now = await loadEditRequest(supabase, Number(post.id));
    const r = now.state === 'on' ? now.req : null;
    if (r?.status !== 'open' || r.updated_at === req?.updated_at) return false;
    const evs = { ...(r.event_values ?? {}) } as Record<string, unknown>;
    const want = eventValues ?? {};
    const same =
      Object.keys({ ...r.post_values, ...postValues }).every((k) => sameValue(normPostValue(k, r.post_values[k]), normPostValue(k, postValues[k]))) &&
      Object.keys({ ...evs, ...want }).every((k) => sameEventValue(k, evs[k], want[k]));
    if (same) updatedAt = r.updated_at;
    return same;
  });
  return { updatedAt, error };
}

/**
 * 거두기의 끝: withdrawn(거둠) · applied(그 사이 총괄이 반영함) · changed(요청은 없는데 공개 글이 달라져 어느 쪽인지 모름).
 * post · event 는 답을 잃어 다시 읽었을 때만 있다(지금 공개 글 · 일정 — 화면과 파일 정리는 이 값으로).
 */
export type WithdrawEnd = { error: SaveError } | { error: null; how: 'withdrawn' | 'applied' | 'changed'; post: AnyRow | null; event: AnyRow | null };

/**
 * 거두기. 답을 잃으면 다시 읽어 셋을 가른다 — 요청이 남아 있으면 거두지 못한 것(오류 그대로), 없으면 반영된 요청도 없어지므로
 * 공개 글 · 일정이 화면을 연 때와 같을 때만 "거둠"이다(PR 410 채점 1). post · event 는 화면이 읽어 둔 공개 글 · 짝 일정.
 */
export async function withdrawEditRequest(supabase: SupabaseClient, req: EditRequest, post: AnyRow, event: AnyRow | null = null): Promise<WithdrawEnd> {
  const res = await supabase.rpc('post_edit_request_withdraw', { p_post: req.post_id, p_request_updated_at: req.updated_at || null });
  let end: WithdrawEnd = { error: null, how: 'withdrawn', post: null, event: null };
  const error = await unlessDone(req, 'withdraw', res, async () => {
    const now = await loadEditRequest(supabase, req.post_id);
    if (now.state !== 'on' || now.req) return false;
    // 요청이 없어진 것을 본 다음에 읽는다 — 먼저 읽은 공개 글은 반영 전 글일 수 있다
    const [p, e] = await Promise.all([readById(supabase, 'posts', req.post_id), event ? readById(supabase, 'events', String(event.id)) : null]);
    if (!p || (event && !e)) return false;
    const same = tsOf(p.updated_at) === tsOf(post.updated_at) && (!event || tsOf(e?.updated_at) === tsOf(event.updated_at));
    end = { error: null, how: same ? 'withdrawn' : holdsRequest(p, e, req) ? 'applied' : 'changed', post: p, event: e };
    return true;
  });
  return error ? { error } : end;
}
const readById = async (supabase: SupabaseClient, table: 'posts' | 'events', id: number | string): Promise<AnyRow | null> => {
  const { data, error } = await supabase.from(table).select('*').eq('id', id).maybeSingle();
  return error ? null : (data as AnyRow | null);
};
/** 요청한 글 칸 · 일정 칸이 모두 지금 줄에 있는가. 일정 칸이 있는데 일정을 못 읽었으면 거짓 */
function holdsRequest(post: AnyRow, event: AnyRow | null, req: EditRequest): boolean {
  if (Object.keys(postChanges(post, req.post_values)).length) return false;
  const want = req.event_values ?? {};
  return !Object.keys(want).length || (!!event && !Object.keys(eventChanges(event, want)).length);
}

export async function returnEditRequest(supabase: SupabaseClient, req: EditRequest, reason: string): Promise<SaveError | null> {
  const res = await supabase.rpc('post_edit_request_return', { p_post: req.post_id, p_reason: reason.trim(), p_request_updated_at: req.updated_at || null });
  return unlessDone(req, 'return', res, async () => {
    const now = await loadEditRequest(supabase, req.post_id);
    return now.state === 'on' && now.req?.status === 'returned' && now.req.return_reason === reason.trim();
  });
}

/**
 * 반영: 총괄이 비교 화면에서 본 공개 글 · 일정의 고친 시각을 함께 보낸다(그 사이 바뀌었으면 DB 가 거절 — 조용히 덮어쓰지 않음).
 * staleOk: 요청을 만든 뒤 바뀐 공개 글을 다시 보았다는 확인(없으면 그런 글은 DB 가 거절).
 */
export async function applyEditRequest(supabase: SupabaseClient, req: EditRequest, post: AnyRow, event: AnyRow | null, staleOk: boolean): Promise<SaveError | null> {
  const res = await supabase.rpc('post_edit_request_apply', {
    p_post: req.post_id,
    p_request_updated_at: req.updated_at || null,
    p_post_updated_at: str(post.updated_at) || null,
    p_event_updated_at: event ? str(event.updated_at) || null : null,
    p_stale_ok: staleOk,
  });
  return unlessDone(req, 'apply', res, async () => {
    const now = await loadEditRequest(supabase, req.post_id);
    if (now.state !== 'on' || now.req) return false;
    // 거둬진 요청도 없어진다 — 글 칸과 일정 칸이 모두 들어 있을 때만 반영된 것이다
    const [p, e] = await Promise.all([readById(supabase, 'posts', req.post_id), event ? readById(supabase, 'events', String(event.id)) : null]);
    return !!p && holdsRequest(p, e, req);
  });
}
