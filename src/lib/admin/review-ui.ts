/**
 * 확인 흐름의 화면 조각 — 글 화면(screens/posts.ts) · 목록 화면(resource.ts: 설명회) · 확인 대기 화면(screens/review.ts)이 함께 쓴다.
 * 상태·전이 규칙(무엇을 보낼지)은 review.ts, 여기는 그 결과를 그리는 조각만 둔다.
 */
import { formatDateTime, h, uid } from './dom';
import { REASON_MAX, STATUS_LABEL, returnReason, statusOf, type PostAction, type ReviewRow, type ReviewStatus } from './review';
import { sourceView } from './editor/source-view';
import type { ExtractRecord } from './make-from-read';

/** 처리 뒤 알림 문구(버튼 동작별) */
export const DONE_TEXT: Record<PostAction, string> = {
  draft: '임시저장했습니다. 방문자에게는 보이지 않습니다.',
  request: '원장님께 확인을 요청했습니다',
  cancel: '요청을 취소했습니다. 고친 뒤 다시 확인 요청하세요.',
  unpublish: '내렸습니다. 방문자 화면에서 빠집니다.',
  publish: '공개했습니다. 사이트에 바로 보입니다.',
  'fix-publish': '고쳐서 공개했습니다.',
  return: '돌려보냈습니다. 사유가 운영실에 보입니다.',
  delete: '지웠습니다.',
};

/** 상태 표시 class: 공개(진한 바탕) · 확인 대기(금색 줄) · 임시저장(점선) */
export const BADGE_CLASS: Record<ReviewStatus, string> = {
  published: 'adm-badge--on',
  pending: 'adm-badge--wait',
  draft: 'adm-badge--draft',
};

/** 상태 표시 하나. label 이 없으면 상태 이름(공개 · 확인 대기 · 임시저장). */
export function statusBadge(st: ReviewStatus, label: string = STATUS_LABEL[st], attrs: Record<string, string> = {}): HTMLSpanElement {
  return h('span', { class: `adm-badge ${BADGE_CLASS[st]}`, ...attrs }, label);
}

/** 돌려보냈으면 "돌려보냄" 표시(금색 바탕), 아니면 null */
export function returnedBadge(row: ReviewRow | null): HTMLSpanElement | null {
  return returnReason(row) ? h('span', { class: 'adm-badge adm-badge--returned' }, '돌려보냄') : null;
}

/**
 * DB(트리거)가 적은 시각: 공개(published 가 true 일 때만) · 요청 · 확인(돌려보냈으면 돌려보냄).
 * 글은 공개 시각까지, 설명회는 요청 · 확인만 보인다.
 */
export function reviewTimes(row: ReviewRow | null, { fmt = formatDateTime, published = false }: { fmt?: (v: string) => string; published?: boolean } = {}): string[] {
  if (!row) return [];
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  const out: string[] = [];
  if (published && statusOf(row) === 'published' && s(row.published_at)) out.push(`공개 ${fmt(s(row.published_at))}`);
  if (s(row.requested_at)) out.push(`요청 ${fmt(s(row.requested_at))}`);
  if (s(row.reviewed_at)) out.push(`${returnReason(row) ? '돌려보냄' : '확인'} ${fmt(s(row.reviewed_at))}`);
  return out;
}

/** 돌려보낼 때 사유 칸(편집 화면의 fieldset). 사유는 운영실에 보인다. */
export function reasonFieldset(): { field: HTMLFieldSetElement; input: HTMLInputElement } {
  const id = uid('reason');
  const input = reasonInput(id);
  const field = h(
    'fieldset',
    { class: 'adm-fieldset', 'data-return-field': '' },
    h('legend', {}, '돌려보낼 때 사유'),
    h('div', { class: 'adm-field' }, h('label', { for: id }, '사유 한 줄'), input, h('p', { class: 'adm-help', id: `${id}-help` }, '운영실에 보입니다')),
  );
  return { field, input };
}

/** 사유 입력 칸 하나(확인 대기 화면은 접는 상자 안에 둔다) */
export function reasonInput(id: string): HTMLInputElement {
  return h('input', { id, type: 'text', class: 'adm-input', maxlength: REASON_MAX, 'data-return-input': '', 'aria-describedby': `${id}-help` });
}

/** 원문 나란히 보기 탭 이름(360px 은 탭으로 바꿔 보고, 1024px 이상은 두 칸을 나란히) */
export const COMPARE_TEXT = {
  label: '자료 원문과 만든 글',
  source: '자료 원문',
  made: '만든 글',
  help: '자료로 만든 글입니다. 왼쪽 자료 원문(가린 뒤)과 오른쪽 만든 글을 견주어 보세요. 사실 조각을 누르면 원문의 그 자리로 갑니다.',
} as const;

/**
 * 자료로 만든 글(post_sources.input.extract)의 확인 화면: 왼쪽 자료 원문 · 오른쪽 만든 글(미리보기).
 * 좁은 화면은 [자료 원문] [만든 글] 단추로 한쪽씩(aria-pressed), 넓은 화면(1024px 이상)은 두 칸 모두 보이고 단추 줄을 숨긴다(CSS).
 */
export function sourceCompare(record: ExtractRecord & { lost?: boolean }, made: HTMLElement): HTMLElement {
  const view = sourceView(record);
  const srcId = uid('cmp');
  const madeId = uid('cmp');
  const srcPane = h('div', { class: 'adm-compare__pane', id: srcId, 'data-compare-pane': 'source' }, view.el);
  const madePane = h('div', { class: 'adm-compare__pane', id: madeId, 'data-compare-pane': 'made' }, h('h2', { class: 'adm-h2 adm-compare__made-h' }, COMPARE_TEXT.made), made);
  const box = h('section', { class: 'adm-compare', 'aria-label': COMPARE_TEXT.label, 'data-compare': '', 'data-show': 'made' });
  const tab = (key: 'source' | 'made', label: string, controls: string) =>
    h(
      'button',
      {
        type: 'button',
        class: 'adm-btn',
        'aria-controls': controls,
        'aria-pressed': key === 'made' ? 'true' : 'false',
        'data-compare-tab': key,
        onclick: () => {
          box.dataset.show = key;
          for (const b of box.querySelectorAll<HTMLButtonElement>('[data-compare-tab]')) b.setAttribute('aria-pressed', String(b.dataset.compareTab === key));
        },
      },
      label,
    );
  box.append(
    h('p', { class: 'adm-help' }, COMPARE_TEXT.help),
    h('div', { class: 'adm-compare__tabs', 'data-compare-tabs': '' }, tab('source', COMPARE_TEXT.source, srcId), tab('made', COMPARE_TEXT.made, madeId)),
    h('div', { class: 'adm-compare__panes' }, srcPane, madePane),
  );
  return box;
}
