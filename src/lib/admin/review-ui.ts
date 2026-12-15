/**
 * 확인 흐름의 화면 조각 — 글 화면(screens/posts.ts) · 목록 화면(resource.ts: 설명회) · 확인 대기 화면(screens/review.ts)이 함께 쓴다.
 * 상태·전이 규칙(무엇을 보낼지)은 review.ts, 여기는 그 결과를 그리는 조각만 둔다.
 */
import { formatDateTime, h, uid } from './dom';
import { REASON_MAX, STATUS_LABEL, returnReason, statusOf, type PostAction, type ReviewRow, type ReviewStatus } from './review';
import { sourceView } from './editor/source-view';
import type { ExtractRecord } from './make-from-read';
import { toImages } from '../posts';
import { NONE_BADGE, badgeText, readPhotoChecks } from './editor/mask/record';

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

/** 원장님 확인 화면의 사진 가림 칸(계획서 Kc7Lq2Wx9Tn4Rb8 9-3) */
export const PHOTO_REVIEW_TEXT = {
  title: '사진 가림 확인',
  help: '사진마다 가린 기록입니다. "가린 곳 없음" 사진은 선생님이 얼굴과 이름이 없다고 확인한 사진이라 먼저 보입니다. 크게 보고 확인해 주세요.',
  confirm: '사진의 얼굴과 이름이 모두 가려진 것을 보았습니다',
  missing: '가리기 안 거침',
  open: (n: number) => `[이미지 ${n}] 크게 보기`,
} as const;

/**
 * 사진마다 작은 그림 + 기록 배지("얼굴 3 · 이름 1 가림" / "가린 곳 없음 — 선생님 확인" / "가리기 안 거침"),
 * 가리기 안 거침 · 가린 곳 없음 사진을 먼저(사람이 다시 볼 곳), 아래에 [공개] 앞 확인 칸. 사진이 없으면 null.
 * 그림을 누르면 원본 크기(새 창 — 공개 주소, 가린 뒤 그림)로 본다.
 */
export function photoReview(post: { images: unknown; template_data: unknown }): { el: HTMLElement; confirm: HTMLInputElement } | null {
  const images = toImages(post.images);
  if (!images.length) return null;
  const td = post.template_data && typeof post.template_data === 'object' ? (post.template_data as Record<string, unknown>) : {};
  const byUrl = new Map(readPhotoChecks(td.photo_checks).map((c) => [c.url, c] as const));
  const rank = (url: string) => {
    const c = byUrl.get(url);
    return !c ? 0 : c.none ? 1 : 2;
  };
  const rows = images.map((img, i) => ({ img, n: i + 1, r: rank(img.url) })).sort((a, b) => a.r - b.r || a.n - b.n);
  const id = uid('photo-seen');
  const confirm = h('input', { id, type: 'checkbox', class: 'adm-check__box', 'data-photo-seen': '' });
  const el = h(
    'section',
    { class: 'adm-section', 'aria-labelledby': `${id}-h`, 'data-review-photos': '' },
    h('h2', { id: `${id}-h`, class: 'adm-h2' }, PHOTO_REVIEW_TEXT.title),
    h('p', { class: 'adm-help' }, PHOTO_REVIEW_TEXT.help),
    h(
      'ul',
      { class: 'adm-photo-review' },
      rows.map(({ img, n, r }) => {
        const c = byUrl.get(img.url);
        const state = r === 0 ? 'missing' : r === 1 ? 'none' : 'masked';
        return h(
          'li',
          { class: `adm-photo-review__item adm-photo-review__item--${state}`, 'data-photo-review': state, 'data-photo-n': String(n) },
          h(
            'a',
            { class: 'adm-photo-review__link', href: img.url, target: '_blank', rel: 'noopener', 'aria-label': PHOTO_REVIEW_TEXT.open(n) },
            h('img', { class: 'adm-thumb', src: img.thumb ?? img.url, alt: '', width: 96, height: 72, loading: 'lazy' }),
          ),
          h(
            'div',
            { class: 'adm-photo__info' },
            h('p', { class: 'adm-photo__name' }, `[이미지 ${n}]`),
            h('p', { class: `adm-photo__check adm-photo__check--${state}`, 'data-photo-badge': state }, c ? (c.none ? NONE_BADGE : badgeText(c)) : PHOTO_REVIEW_TEXT.missing),
          ),
        );
      }),
    ),
    h('div', { class: 'adm-field adm-photo-review__confirm' }, h('label', { class: 'adm-check', for: id }, confirm, h('span', {}, PHOTO_REVIEW_TEXT.confirm))),
  );
  return { el, confirm };
}
