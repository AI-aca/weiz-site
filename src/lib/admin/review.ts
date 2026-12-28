/**
 * 확인 흐름(임시저장 → 확인 대기 → 공개) 화면 규칙 — supabase/review-flow.sql 의 전이표를 화면 쪽에서 그대로 따른다.
 * DB 트리거(posts_guard · events_guard · results_guard)가 최종 판정을 하고, 화면은 할 수 있는 버튼만 보여 주며
 * 할 수 없는 동작은 이유를 한 줄로 알린다(문구는 트리거 오류 문구와 같다).
 *
 * - 운영실(센터 관리자): 임시저장 · 확인 요청 · 요청 취소 · 내리기. 확인 대기·공개 글은 고칠 수 없다.
 *   지우기는 한 번도 공개된 적 없는(published_at 이 빈) 임시저장 글만.
 * - 원장님(통합 관리자): 전부. 확인 대기 글은 공개 / 고쳐서 공개 / 돌려보내기(사유 한 줄 필수).
 * - 상태만 바꾸는 동작(요청 취소 · 내리기 · 돌려보내기 · 확인 대기 글 공개)은 status(+사유)만 보낸다.
 *   트리거가 "내용이 그대로인지"를 보기 때문에 내용 칸을 함께 보내지 않는다.
 */
import type { PostFile, PostImage } from '../posts';

export type ReviewStatus = 'draft' | 'pending' | 'published';
export type Role = 'owner' | 'manager';

export type PostAction = 'draft' | 'request' | 'cancel' | 'unpublish' | 'publish' | 'fix-publish' | 'return' | 'delete';

export const ACTION_LABEL: Record<PostAction, string> = {
  draft: '임시저장',
  request: '확인 요청',
  cancel: '요청 취소하고 고치기',
  unpublish: '내리기',
  publish: '공개',
  'fix-publish': '고쳐서 공개',
  return: '돌려보내기',
  delete: '지우기',
};

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  draft: '임시저장',
  pending: '확인 대기',
  published: '공개',
};

/** 요약 칸 아래 안내(글 만들기 · 글 관리) — 비웠을 때 쓰이는 것은 post-description.ts postDescription 과 같게: 짝 일정이 있으면 일정 칸, 없으면 본문의 문장. 설명회 카드에는 요약 대신 신청 상태가 보여 카드 이야기를 하지 않는다 */
export const summaryHelp = (event: boolean): string =>
  event
    ? '검색 · 공유 설명에 쓰입니다. 비우면 일정의 일시 · 장소 · 대상을 씁니다.'
    : '목록 카드와 검색 · 공유 설명에 쓰입니다. 비우면 카드에는 요약 줄이 없고, 검색 · 공유 설명에는 본문의 문장을 씁니다(표 · 목록 줄은 뺍니다).';

/** 트리거 오류 문구(supabase/review-flow.sql) — 화면에서 막을 때도 같은 말을 쓴다. */
export const RULE_TEXT = {
  pendingLocked: '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.',
  publishedLocked: '공개된 글은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.',
  deleteLocked: '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.',
  ownerPublishOnly: '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.',
  reasonRequired: '돌려보낼 때는 사유를 한 줄 적어 주세요.',
  eventPendingLocked: '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.',
  // 5단계(event-notice.sql 5B): 운영실은 공개 일정의 마감(is_closed)도 바꿀 수 있다
  eventPublishedLocked: '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.',
  // 통합(5개 센터, center_id null) 일정은 RLS can_manage(null) 이 원장님만 통과시킨다(supabase/schema.sql events_write) — 운영실은 내리기 · 마감도 못 한다
  eventCommonLocked: '5개 센터 통합 일정은 총괄 관리자만 고치거나 내리거나 마감할 수 있습니다.',
  eventDeleteLocked: '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.',
  resultPublishedLocked: '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.',
  resultDeleteLocked: '공개 중인 실적은 총괄 관리자만 지울 수 있습니다.',
  resultOwnerPublish: '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.',
} as const;

/** 돌려보낸 사유 최대 글자 수(DB 제약 posts_return_reason_len · events_return_reason_len) */
export const REASON_MAX = 300;

/** 다른 곳에서 먼저 바뀌어 덮어쓰지 않았을 때 */
export const CONFLICT_TEXT = '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.';

/** status · published_at · return_reason 칸을 본다(DB 한 줄 그대로). */
export type ReviewRow = Readonly<Record<string, unknown>>;

export function statusOf(row: ReviewRow | null): ReviewStatus {
  const s = row?.status;
  return s === 'pending' || s === 'published' ? s : 'draft';
}

/** 돌려보낸 사유(임시저장 글에만 남아 있다). 없으면 null. */
export function returnReason(row: ReviewRow | null): string | null {
  if (!row || statusOf(row) !== 'draft') return null;
  const r = typeof row.return_reason === 'string' ? row.return_reason.trim() : '';
  return r || null;
}

export function everPublished(row: ReviewRow | null): boolean {
  return Boolean(row && typeof row.published_at === 'string' && row.published_at);
}

export interface Plan {
  status: ReviewStatus;
  /** 아래 버튼 줄의 동작(미리보기 제외), 왼쪽부터 */
  actions: PostAction[];
  /** 이 동작을 주요 버튼(진한 바탕)으로 */
  primary: PostAction | null;
  /** 내용 칸을 고칠 수 없음 */
  locked: boolean;
  /** 고칠 수 없는 이유 한 줄 */
  lockNote: string | null;
  /** 지우기 버튼 */
  canDelete: boolean;
  /** 지울 수 없는 이유 한 줄(지우기 버튼 자리에) */
  deleteNote: string | null;
}

export interface PlanText {
  pendingLocked: string;
  publishedLocked: string;
  deleteLocked: string;
}

export const POST_TEXT: PlanText = { pendingLocked: RULE_TEXT.pendingLocked, publishedLocked: RULE_TEXT.publishedLocked, deleteLocked: RULE_TEXT.deleteLocked };
export const EVENT_TEXT: PlanText = {
  pendingLocked: RULE_TEXT.eventPendingLocked,
  publishedLocked: RULE_TEXT.eventPublishedLocked,
  deleteLocked: RULE_TEXT.eventDeleteLocked,
};

/** 역할 × 상태별 버튼(글·설명회 공통 전이표). row 가 null 이면 새 글. */
export function postPlan(role: Role, row: ReviewRow | null, text: PlanText = POST_TEXT): Plan {
  const status = statusOf(row);
  const isNew = row === null;
  if (role === 'owner') {
    if (status === 'pending') {
      return { status, actions: ['return', 'fix-publish', 'publish'], primary: 'publish', locked: false, lockNote: null, canDelete: true, deleteNote: null };
    }
    if (status === 'published') {
      return { status, actions: ['unpublish', 'fix-publish'], primary: 'fix-publish', locked: false, lockNote: null, canDelete: true, deleteNote: null };
    }
    return { status, actions: ['draft', 'publish'], primary: 'publish', locked: false, lockNote: null, canDelete: !isNew, deleteNote: null };
  }
  const deletable = !isNew && status === 'draft' && !everPublished(row);
  const deleteNote = isNew || deletable ? null : text.deleteLocked;
  if (status === 'pending') {
    return { status, actions: ['cancel'], primary: null, locked: true, lockNote: text.pendingLocked, canDelete: false, deleteNote };
  }
  if (status === 'published') {
    return { status, actions: ['unpublish'], primary: null, locked: true, lockNote: text.publishedLocked, canDelete: false, deleteNote };
  }
  return { status, actions: ['draft', 'request'], primary: 'request', locked: false, lockNote: null, canDelete: deletable, deleteNote };
}

/** 동작 뒤의 상태 */
export function nextStatus(action: PostAction): ReviewStatus | null {
  switch (action) {
    case 'draft':
    case 'cancel':
    case 'unpublish':
    case 'return':
      return 'draft';
    case 'request':
      return 'pending';
    case 'publish':
    case 'fix-publish':
      return 'published';
    default:
      return null;
  }
}

/**
 * 내용 칸을 함께 보내는 동작인가. 상태만 바꾸는 동작은 status(+사유)만 보낸다.
 * 원장님의 [공개]는 확인 대기 글이면 상태만(운영실이 요청한 내용 그대로), 임시저장·새 글이면 내용과 함께.
 */
export function sendsContent(action: PostAction, current: ReviewStatus): boolean {
  if (action === 'draft' || action === 'request' || action === 'fix-publish') return true;
  if (action === 'publish') return current !== 'pending';
  return false;
}

/** 상태만 바꾸는 동작의 요청 값 */
export function statusPayload(action: PostAction, reason = ''): Record<string, unknown> {
  const status = nextStatus(action);
  if (action === 'return') return { status, return_reason: reason.trim() };
  return { status };
}

// ── 실적(results): 확인 대기 상태가 없다(9단계에서 학생별 줄과 함께). is_visible 만 본다 ─────────────────

export interface ResultPlan {
  /** 목록 카드에 보이는 상태 이름 */
  label: '공개' | '숨김';
  /** 목록 카드의 상태 버튼: 공개(is_visible → true) / 내리기(→ false) */
  toggle: 'publish' | 'unpublish' | null;
  /** 대화상자에서 내용을 고칠 수 없음 */
  locked: boolean;
  /** 고칠 수 없는 이유 · 운영실 안내 한 줄 */
  note: string | null;
  canDelete: boolean;
  deleteNote: string | null;
}

/** 운영실은 숨긴 줄만 넣고 고치며, 공개 줄은 내리기(숨기기)만. 공개·공개 줄 고치기·지우기는 원장님만. */
export function resultPlan(role: Role, row: ReviewRow | null): ResultPlan {
  const shown = row?.is_visible === true;
  const label = shown ? '공개' : '숨김';
  if (role === 'owner') return { label, toggle: row ? (shown ? 'unpublish' : 'publish') : null, locked: false, note: null, canDelete: row !== null, deleteNote: null };
  if (shown) return { label, toggle: 'unpublish', locked: true, note: RULE_TEXT.resultPublishedLocked, canDelete: false, deleteNote: RULE_TEXT.resultDeleteLocked };
  return { label, toggle: null, locked: false, note: RULE_TEXT.resultOwnerPublish, canDelete: row !== null, deleteNote: null };
}

// ── 저장 뒤 보관함 정리 판단(지우는 일은 editor/post-form.ts cleanupMedia) ──

export interface MediaSet {
  cover: string | null;
  images: PostImage[];
  files: PostFile[];
}

/**
 * 지금 공개돼 있거나 한 번이라도 공개된 글인가(published_at 은 DB 트리거만 적고, 내려도 남는다).
 * 보관함 정리에는 쓰지 않는다(아래 mediaToRemove — 공개 글도 바로 지움). 관리자 화면 [빼기] 안내 줄(MEDIA_DROP_TEXT)을 보일지만 정한다.
 */
export const publishedOnce = (row: Readonly<Record<string, unknown>> | null | undefined): boolean =>
  !!row && (row.status === 'published' || (typeof row.published_at === 'string' && row.published_at !== ''));

/** 공개된 적이 있는 글에서 저장된 사진 · 대표 이미지 · 첨부를 [빼기]했을 때 그 칸 아래 한 줄 */
export const MEDIA_DROP_TEXT = '저장하면 뺀 파일은 바로 지워지고 되살릴 수 없습니다. 방문자 화면에서도 바로 보이지 않습니다.';

/**
 * 저장 뒤 보관함에서 지울 파일: 글에서 빠진 옛 파일(대표 이미지 · 사진 원본 + 작은 판 · 첨부)과 이번에 올렸지만 글에 넣지 않은 파일.
 * 공개된 적이 있는 글도 남기지 않고 바로 지운다 — 학부모가 사진을 내려 달라고 해서 뺀 파일은 바로 없어져야 한다(남겨 두면 주소를 아는 사람이
 * 기한 없이 볼 수 있다). 방문자 글 화면에서 그 사진이 깨져 보이지 않게 하는 일은 화면이 한다(components/posts/img-hide.ts).
 */
export function mediaToRemove(original: MediaSet, kept: MediaSet, fresh: Iterable<string>): string[] {
  const keep = new Set([kept.cover, ...kept.images.flatMap((i) => [i.url, i.thumb]), ...kept.files.map((f) => f.url)].filter(Boolean));
  const was = [original.cover, ...original.images.flatMap((i) => [i.url, i.thumb]), ...original.files.map((f) => f.url)];
  return [...new Set([...was, ...fresh])].filter((url): url is string => !!url && !keep.has(url));
}
