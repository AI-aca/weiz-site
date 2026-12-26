/**
 * 확인 흐름의 화면 조각 — 글 화면(screens/posts.ts) · 목록 화면(resource.ts: 설명회) · 확인 대기 화면(screens/review.ts)이 함께 쓴다.
 * 상태·전이 규칙(무엇을 보낼지)은 review.ts, 여기는 그 결과를 그리는 조각만 둔다.
 */
import { formatDateTime, h, keepWhub, uid } from './dom';
import { EDIT_TEXT, type EditRequest } from './edit-request';
import { REASON_MAX, STATUS_LABEL, returnReason, statusOf, type PostAction, type ReviewRow, type ReviewStatus } from './review';
import { sourceView } from './editor/source-view';
import type { ExtractRecord } from './make-from-read';
import { toImages } from '../posts';
import { NONE_BADGE, WHUB_BADGE, badgeText, readPhotoChecks } from './editor/mask/record';
import { bodyImageLines, whubImage } from './template-gate';

/** 처리 뒤 알림 문구(버튼 동작별) */
/**
 * 사이트 반영 안내 말(관리자 점검 1219 D-7 — "빌드" 같은 설계 말을 쓰지 않고 한 꼴로). 실제 반영 방식:
 *   글 목록 · 대체 주소(…/view/?no=)는 공개하는 순간 읽어 오므로 바로 보인다(now).
 *   글 페이지 · 센터 정보는 사이트를 새로 올릴 때 바뀐다(later) — 자동 반영(rebuild-site, docs/17 3절)을 켜면 몇 분 뒤,
 *   2026-12-17 기준 운영에는 켜지 않았다(docs/17 3절)라 "몇 분 뒤"라고 못 박지 않는다.
 */
export const SITE_TEXT = {
  now: '사이트 목록에 바로 보입니다.',
  later: '방문자 화면에는 사이트를 새로 올리면 바뀝니다(자동 반영을 켜 두면 몇 분 뒤).',
} as const;

/**
 * 내리기 확인 글: "내릴까요? 방문자 화면에서 ○○이(가) 빠집니다." 한 꼴 — 무엇이 빠지는지(글 · 일정 · 짝)만 다르다(통합 점검 2 3-1).
 */
export const UNPUBLISH_CONFIRM = {
  post: '내릴까요? 방문자 화면에서 이 글이 빠집니다.',
  event: '내릴까요? 방문자 화면에서 이 일정이 빠집니다.',
  pair: '내릴까요? 방문자 화면에서 안내 글과 일정이 함께 빠집니다.',
} as const;

export const DONE_TEXT: Record<PostAction, string> = {
  draft: '임시저장했습니다. 방문자에게는 보이지 않습니다.',
  request: '총괄 관리자에게 확인을 요청했습니다.',
  cancel: '요청을 취소했습니다. 고친 뒤 다시 확인 요청하세요.',
  unpublish: '내렸습니다. 방문자 화면에서 빠집니다.',
  publish: `공개했습니다. ${SITE_TEXT.now}`,
  'fix-publish': '고쳐서 공개했습니다.',
  return: '돌려보냈습니다. 사유가 센터 관리자에게 보입니다.',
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

/**
 * 마지막으로 고친 때(DB 가 적은 updated_at) — 글쓰기 화면 머리(posts.ts data-post-edited)와 글 만들기 화면 상태 줄(write.ts data-status-line)이 같은 말을 쓴다.
 * 임시저장 · 확인 요청 · 공개 · 고쳐서 공개 뒤 서버가 돌려준 줄로 다시 그리므로 저장하면 바로 바뀐다. 시각이 없으면(새 글) 빈 글자.
 */
export const EDITED_LABEL = '마지막으로 고친 때';
export function editedTime(row: ReviewRow | null, fmt: (v: string) => string = formatDateTime): string {
  const v = row && typeof row.updated_at === 'string' ? row.updated_at : '';
  return v ? `${EDITED_LABEL} ${fmt(v)}` : '';
}

/** 돌려보낼 때 사유 칸(편집 화면의 fieldset). 사유는 운영실에 보인다. */
export function reasonFieldset(): { field: HTMLFieldSetElement; input: HTMLInputElement } {
  const id = uid('reason');
  const input = reasonInput(id);
  const field = h(
    'fieldset',
    { class: 'adm-fieldset', 'data-return-field': '' },
    h('legend', {}, '돌려보낼 때 사유'),
    h('div', { class: 'adm-field' }, h('label', { for: id }, '사유 한 줄'), input, h('p', { class: 'adm-help', id: `${id}-help` }, '센터 관리자에게 보입니다')),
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
  help: '자료로 만든 글입니다. 왼쪽 자료 원문(가린 뒤)과 오른쪽 만든 글을 견주어 보세요. 자료에서 가져온 내용을 누르면 원문의 그 자리로 갑니다.',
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
  help: '사진마다 가린 기록입니다. "가리기 안 거침" · "가린 곳 없음" 사진이 먼저 보입니다. 그림을 누르면 크게 봅니다. "가린 곳 없음" 사진은 한 번 크게 열어 봐야 공개할 수 있습니다.',
  /** 수정 요청 반영(openMissing): "가리기 안 거침" 옛 사진도 한 번 열어 봐야 함(PR #261 채점 권고 3) */
  helpOpenMissing: '사진마다 가린 기록입니다. "가리기 안 거침" · "가린 곳 없음" 사진이 먼저 보입니다. 그림을 누르면 크게 봅니다. "가리기 안 거침" · "가린 곳 없음" 사진은 한 번 크게 열어 봐야 확인 · 반영할 수 있습니다.',
  confirm: '사진의 얼굴과 이름이 모두 가려진 것을 보았습니다',
  missing: '가리기 안 거침',
  open: (label: string) => `${label} 크게 보기`,
  close: '닫기',
  bodyLine: (line: number) => `본문 ${line}번째 줄 그림`,
  /** "가린 곳 없음" 사진을 열지 않고 [공개]를 누를 때 */
  unopened: (label: string) => `"가린 곳 없음" 사진은 한 번 크게 열어 봐야 공개할 수 있습니다: ${label}. 그림을 눌러 확인해 주세요.`,
  /** 수정 요청 반영(openMissing): "가리기 안 거침" 옛 사진을 열지 않고 확인 칸을 누르거나 [반영]을 누를 때(PR #261 채점 권고 3) */
  missingUnopened: (label: string) => `"가리기 안 거침" 사진은 한 번 크게 열어 본 뒤 확인할 수 있습니다: ${label}. 그림을 눌러 확인해 주세요.`,
  whubOnly: 'W-HUB 에서 받은 그림은 W-HUB 가 이름을 가려 보내고 동의 확인을 거쳐 들어옵니다. 가림 확인 칸 없이 공개할 수 있습니다.',
} as const;

export interface PhotoReview {
  el: HTMLElement;
  /** [공개] 앞 확인 칸. 가리기 대상 그림이 없으면(W-HUB 그림뿐) null */
  confirm: HTMLInputElement | null;
  /** 아직 열어 보지 않은 "가린 곳 없음"(openMissing 이면 "가리기 안 거침"도) 그림의 누름 단추 · 이름 · 알림 글(없으면 null) */
  unopened(): { button: HTMLElement; label: string; message: string } | null;
}

/** 공개 글 수정 요청 표시(글 목록 · 설명회 목록): 수정 요청 중(확인 대기와 같은 색) · 수정 요청 돌려보냄(돌려보냄과 같은 색) */
export function editBadge(req: EditRequest | null): HTMLElement | null {
  if (!req) return null;
  return req.status === 'returned'
    ? h('span', { class: 'adm-badge adm-badge--returned', 'data-edit-badge': 'returned' }, `수정 요청 ${EDIT_TEXT.returned}`)
    : h('span', { class: 'adm-badge adm-badge--wait', 'data-edit-badge': 'open' }, EDIT_TEXT.open);
}

/**
 * 사진 확인을 마쳤나([공개] · [고쳐서 공개]가 같은 검사를 쓴다): 열어 보지 않은 "가린 곳 없음" 사진 → 확인 칸. 마쳤으면 null.
 * 확인 대기 화면만 묻고 [고쳐서 공개]로 들어간 화면은 묻지 않아, 센터가 올린 사진을 한 번도 보지 않고 공개할 수 있었다(하루 따라가기 2026-12-25).
 */
export function photoUnseen(view: PhotoReview | null, action: string): { message: string; focus: HTMLElement } | null {
  const left = view?.unopened();
  if (left) return { message: left.message, focus: left.button };
  if (view?.confirm && !view.confirm.checked) return { message: `${action}하려면 확인이 필요합니다: ${PHOTO_REVIEW_TEXT.confirm}`, focus: view.confirm };
  return null;
}

/**
 * 총괄 관리자가 글쓰기 · 글 만들기 화면에서 공개할 때 사진 확인을 물어야 하나: 새 글 · 임시저장 · 확인 대기 글은 늘, 이미 공개된 글은 공개된 적 없는 사진이 들었을 때만.
 * 확인 대기 글에만 묻던 때에는 임시저장 글 · 새 글의 사진이 아무도 확인했다고 하지 않은 채 공개될 수 있었다(총괄 결정 2026-12-25).
 * published: 공개 중인 글이면 DB 에 저장된 그 글의 사진(기기 보관본 · 지금 화면 값이 아니라), 아니면 null.
 */
export function photoSeenNeeded(o: { isOwner: boolean; masked: boolean; images: readonly { url: string }[]; published: readonly { url: string }[] | null }): boolean {
  if (!o.isOwner || !o.masked) return false;
  const live = o.published;
  return live === null || o.images.some((i) => !live.some((p) => p.url === i.url));
}

export interface PhotoReviewOptions {
  /**
   * "가리기 안 거침" 그림도 한 번 열어 봐야 확인 칸을 누를 수 있고 반영된다 — 수정 요청 반영 화면(이미 공개된 옛 사진을 이번에 한 번 점검, PR #261 채점 권고 3).
   * 이 그림이 남아 있으면 확인 칸을 눌러도 표시되지 않고 칸 아래에 열어 볼 그림을 알린다.
   */
  openMissing?: boolean;
}

/**
 * 원장님 확인 화면의 사진 가림 칸(계획서 Kc7Lq2Wx9Tn4Rb8 9-3, PR #159 재작업): 사진 칸(images)과 본문 그림 줄(![설명](주소))을 같이 띄운다.
 * - 그림마다 크게(360 에서 한 줄 2장) + 배지: "얼굴 3 · 이름 1 · 자동 2" / "가린 곳 없음 — 올린 관리자 확인" / "가리기 안 거침" /
 *   "W-HUB 에서 받은 그림"(서버가 넣은 글의 exams/ 그림 — template-gate.ts whubImage).
 * - 차례: 가리기 안 거침 → 가린 곳 없음 → 가린 사진 → W-HUB 그림. 누르면 화면 안 큰 그림 창(가린 뒤 원본).
 * - "가린 곳 없음" 그림은 한 번 열어 봐야 공개된다(unopened). 가린 곳이 있는 그림은 열기를 강제하지 않는다.
 * - 확인 칸은 가리기 대상 그림이 있을 때만(W-HUB 그림뿐이면 없음). 그림이 하나도 없으면 null.
 */
export function photoReview(
  post: { images: unknown; template_data: unknown; body?: unknown; center_id?: unknown; author_id?: unknown; requested_by?: unknown; category?: unknown },
  opts: PhotoReviewOptions = {},
): PhotoReview | null {
  const images = toImages(post.images);
  const lines = bodyImageLines(post.body).filter((b) => !images.some((img) => img.url === b.url));
  if (!images.length && !lines.length) return null;
  const td = post.template_data && typeof post.template_data === 'object' ? (post.template_data as Record<string, unknown>) : {};
  const byUrl = new Map(readPhotoChecks(td.photo_checks).map((c) => [c.url, c] as const));
  type Row = { url: string; thumb: string; label: string; key: string; state: 'missing' | 'none' | 'masked' | 'whub'; n: number };
  const stateOf = (url: string, inImages: boolean): Row['state'] => {
    const c = inImages ? byUrl.get(url) : undefined;
    if (c) return c.none ? 'none' : 'masked';
    return inImages && whubImage(post, url) ? 'whub' : 'missing';
  };
  const order = { missing: 0, none: 1, masked: 2, whub: 3 } as const;
  const rows: Row[] = [
    ...images.map((img, i) => ({ url: img.url, thumb: img.thumb ?? img.url, label: `[이미지 ${i + 1}]`, key: String(i + 1), state: stateOf(img.url, true), n: i + 1 })),
    ...lines.map((b) => ({ url: b.url, thumb: b.url, label: PHOTO_REVIEW_TEXT.bodyLine(b.line), key: `line-${b.line}`, state: 'missing' as const, n: 1000 + b.line })),
  ].sort((a, b) => order[a.state] - order[b.state] || a.n - b.n);
  const opened = new Set<string>();
  const buttons = new Map<string, HTMLElement>();
  const id = uid('photo-seen');
  const needsConfirm = rows.some((r) => r.state !== 'whub');
  const confirm = needsConfirm ? h('input', { id, type: 'checkbox', class: 'adm-check__box', 'data-photo-seen': '' }) : null;
  const mustOpen = (r: Row): boolean => r.state === 'none' || (opts.openMissing === true && r.state === 'missing');
  const firstUnopened = () => {
    const r = rows.find((x) => mustOpen(x) && !opened.has(x.key));
    return r ? { button: buttons.get(r.key)!, label: r.label, message: r.state === 'missing' ? PHOTO_REVIEW_TEXT.missingUnopened(r.label) : PHOTO_REVIEW_TEXT.unopened(r.label) } : null;
  };
  // openMissing: 열어 볼 "가리기 안 거침" 그림이 남았으면 확인 칸을 눌러도 표시하지 않고 칸 아래에 알린다
  const seenHint = confirm && opts.openMissing ? h('p', { class: 'adm-help', role: 'status', 'data-photo-seen-hint': '' }) : null;
  if (confirm && seenHint) {
    confirm.addEventListener('click', (e) => {
      const left = rows.find((x) => x.state === 'missing' && !opened.has(x.key));
      if (confirm.checked && left) {
        e.preventDefault();
        seenHint.textContent = PHOTO_REVIEW_TEXT.missingUnopened(left.label);
      } else seenHint.textContent = '';
    });
  }

  // 크게 보기 창(하나를 돌려 쓴다)
  const bigImg = h('img', { class: 'adm-photo-big__img', alt: '' });
  const bigTitle = h('h2', { class: 'adm-dialog__title', id: `${id}-big` });
  const big = h(
    'dialog',
    { class: 'adm-dialog adm-photo-big', 'aria-labelledby': `${id}-big`, 'data-photo-big': '' },
    h('div', { class: 'adm-dialog__head' }, bigTitle, h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-photo-big-close': '', onclick: () => big.close() }, PHOTO_REVIEW_TEXT.close)),
    h('div', { class: 'adm-photo-big__body' }, bigImg),
  );
  let returnTo: HTMLElement | null = null;
  big.addEventListener('close', () => returnTo?.focus({ preventScroll: true }));
  const open = (r: Row, button: HTMLElement) => {
    opened.add(r.key);
    // 열어 볼 "가리기 안 거침" 사진이 더 없으면 확인 칸 아래 안내를 지운다(남은 사진이 있으면 그 사진 이름으로, PR #265 채점 권고 2)
    if (seenHint?.textContent) {
      const left = rows.find((x) => x.state === 'missing' && !opened.has(x.key));
      seenHint.textContent = left ? PHOTO_REVIEW_TEXT.missingUnopened(left.label) : '';
    }
    button.dataset.photoOpened = '';
    returnTo = button;
    bigTitle.textContent = r.label;
    bigImg.setAttribute('src', r.url);
    if (!big.isConnected) document.body.append(big);
    big.showModal();
  };

  const el = h(
    'section',
    { class: 'adm-section', 'aria-labelledby': `${id}-h`, 'data-review-photos': '' },
    h('h2', { id: `${id}-h`, class: 'adm-h2' }, PHOTO_REVIEW_TEXT.title),
    h('p', { class: 'adm-help' }, needsConfirm ? (opts.openMissing ? PHOTO_REVIEW_TEXT.helpOpenMissing : PHOTO_REVIEW_TEXT.help) : keepWhub(PHOTO_REVIEW_TEXT.whubOnly)),
    h(
      'ul',
      { class: 'adm-photo-review' },
      rows.map((r) => {
        const c = r.state === 'none' || r.state === 'masked' ? byUrl.get(r.url) : undefined;
        const badge = c ? (c.none ? NONE_BADGE : badgeText(c)) : r.state === 'whub' ? WHUB_BADGE : PHOTO_REVIEW_TEXT.missing;
        const button: HTMLElement = h(
          'button',
          { type: 'button', class: 'adm-photo-review__open', 'aria-label': PHOTO_REVIEW_TEXT.open(r.label), 'data-photo-open': r.key },
          h('img', { class: 'adm-photo-review__img', src: r.thumb, alt: '', width: 320, height: 240, loading: 'lazy' }),
        );
        button.addEventListener('click', () => open(r, button));
        buttons.set(r.key, button);
        return h(
          'li',
          { class: `adm-photo-review__item adm-photo-review__item--${r.state}`, 'data-photo-review': r.state, 'data-photo-n': r.key },
          button,
          h(
            'div',
            { class: 'adm-photo-review__info' },
            h('p', { class: 'adm-photo__name' }, r.label),
            h('p', { class: `adm-photo__check adm-photo__check--${r.state}`, 'data-photo-badge': r.state }, badge),
          ),
        );
      }),
    ),
    confirm ? h('div', { class: 'adm-field adm-photo-review__confirm' }, h('label', { class: 'adm-check', for: id }, confirm, h('span', {}, PHOTO_REVIEW_TEXT.confirm)), seenHint) : null,
  );
  return {
    el,
    confirm,
    unopened: firstUnopened,
  };
}
