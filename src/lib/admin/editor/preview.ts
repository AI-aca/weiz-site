/**
 * 공개 전 미리보기 — 방문자 화면과 같은 모양.
 * 방문자 글 페이지의 대체 주소(…/view/)를 같은 사이트 안 iframe 으로 열고 `?preview=1` 을 붙인다.
 * 그 페이지(src/components/posts/PostArticle.astro)는 iframe 안이고 부모가 같은 사이트일 때만 부모의
 * window.__weizPostPreview 값(아직 저장하지 않은 글)을 읽어 방문자 화면과 같은 코드(renderBody, textContent)로 그린다.
 * 서버에 저장하지 않으므로 다른 사람에게는 보이지 않는다.
 * - openPreview: 글쓰기 화면의 [미리보기] 대화상자
 * - previewPane: 확인 대기 화면(screens/review.ts)의 글 확인 칸 — 같은 iframe · 같은 폭 바꾸기.
 *   big 이면 칸 위 줄에 [크게 보기] → openPreview 와 같은 창(화면 가득 · [닫기] · Esc · 뒤로 가기로 닫힘 · 닫으면 [크게 보기]로 초점).
 *   창에는 칸과 같은 글(같은 Post 값 — 마지막으로 다시 그린 값)을 그린다: 칸에 없는 사진 · [참고]가 새로 드러나지 않는다. 공개 · 돌려보내기 단추는 창에 넣지 않는다(닫고 누름).
 * - [글 화면] · [목록 카드](공지사항 · 입시정보, PR 396 채점 권고 2): 같은 iframe 을 그 글의 목록 화면(?preview=card)으로 바꿔 방문자 목록과 같은 카드 하나를 그린다
 *   (src/components/posts/card-preview.ts) — "사진 위에 제목 얹지 않기"를 켠 모습을 공개하기 전에 본다. 센터 이야기 카드에는 사진 위 글자가 없어 두지 않는다.
 * - redrawPreview: 저장 전 글을 고쳤을 때 다시 그리기(글 만들기 3걸음). iframe 을 다시 읽는다.
 * 다 그렸는지 신호(2026-12-07): iframe 의 data-preview-want="n"(n번째 그리기 요청) · data-preview-drawn="n"(n번째를 다 그림) ·
 * data-preview-state="drawing" | "ready". "다 그림"은 그 요청의 문서가 load 된 뒤 방문자 글 칸([data-post-article], 목록 카드는 [data-post-list])의 aria-busy 가
 * 풀렸을 때(PostArticle 이 글을 다 그리고 푼다). 앞선 요청의 문서가 늦게 끝나도 마지막 요청만 ready 로 친다.
 */
import type { Post } from '../../posts';
import { listPath } from '../../posts';
import { h } from '../dom';

declare global {
  interface Window {
    __weizPostPreview?: Post;
  }
}

/** iframe 마다 다시 그리기 함수(redrawPreview) */
const redraws = new WeakMap<HTMLIFrameElement, (post: Post) => void>();
/** iframe 마다 지금 그린 글(크게 보기 창이 같은 글을 그리게) */
const shown = new WeakMap<HTMLIFrameElement, Post>();

/** 그리기 요청 번호 · 다 그림 신호를 iframe 에 붙인다(위 설명). 돌려주는 함수로 다시 그린다. */
function watchDrawn(frame: HTMLIFrameElement): { redraw: (post: Post) => void; go: (src: string) => void } {
  let want = 1;
  /** 처음 문서를 한 번이라도 읽었나. 그 전에 reload 하면 아직 빈 문서(about:blank)를 다시 읽어 원래 주소로 가는 길이 끊길 수 있다. */
  let loaded = false;
  const mark = (state: 'drawing' | 'ready') => {
    frame.dataset.previewWant = String(want);
    frame.dataset.previewState = state;
    if (state === 'ready') frame.dataset.previewDrawn = String(want);
  };
  mark('drawing');
  frame.addEventListener('load', () => {
    loaded = true;
    const n = want;
    const finish = () => {
      if (n === want) mark('ready');
    };
    let root: HTMLElement | null = null;
    try {
      root = frame.contentDocument?.querySelector<HTMLElement>('[data-post-article], [data-post-list]') ?? null;
    } catch {
      root = null;
    }
    if (!root || root.getAttribute('aria-busy') !== 'true') return finish();
    const watch = new MutationObserver(() => {
      if (root?.getAttribute('aria-busy') === 'true') return;
      watch.disconnect();
      finish();
    });
    watch.observe(root, { attributes: true, attributeFilter: ['aria-busy'] });
  });
  const redraw = (post: Post) => {
    shown.set(frame, post);
    window.__weizPostPreview = post;
    want += 1;
    mark('drawing');
    if (loaded && frame.contentWindow) frame.contentWindow.location.reload();
    else frame.src = frame.src; // 처음 읽기 전: 주소로 다시 간다
  };
  /** 다른 화면(글 화면 ↔ 목록 카드)으로. 뒤로 가기 기록을 늘리지 않게 주소를 바꿔치기한다 */
  const go = (src: string) => {
    want += 1;
    mark('drawing');
    if (loaded && frame.contentWindow) frame.contentWindow.location.replace(src);
    else frame.src = src;
  };
  return { redraw, go };
}

/** 미리보기 칸(previewPane)의 글을 다시 그린다. 칸이 없으면 아무것도 하지 않는다. */
export function redrawPreview(pane: HTMLElement | null, post: Post): void {
  const frame = pane?.querySelector<HTMLIFrameElement>('iframe[data-preview-frame]');
  if (frame) redraws.get(frame)?.(post);
}

/** 확인 화면 미리보기의 PC 폭(방문자 화면 넓은 화면 기준) */
const PC_WIDTH = 1280;

const WIDTHS = [
  { label: '휴대폰 폭', value: '390px' },
  { label: 'PC 폭', value: '100%' },
] as const;

/** iframe + 폭 바꾸기 버튼(휴대폰 폭 / PC 폭). post.center_id 가 정해지지 않은 센터 글이면 null(주소를 정할 수 없음). */
function previewParts(post: Post, title: string, start: number = WIDTHS.length - 1, card = false): { wrap: HTMLElement; widths: HTMLElement; views: HTMLElement | null } | null {
  if (post.type === 'story' && !post.center_id) return null;
  window.__weizPostPreview = post;
  const list = listPath(post.type, post.center_id);
  const views = [
    { id: 'post', label: '글 화면', src: `${list}view/?preview=1` },
    { id: 'card', label: '목록 카드', src: `${list}?preview=card` },
  ];
  const first = views[card ? 1 : 0];
  const frame = h('iframe', { class: 'adm-preview-frame', src: first.src, title, 'data-preview-frame': '' });
  const { redraw, go } = watchDrawn(frame);
  redraws.set(frame, redraw);
  shown.set(frame, post);
  const wrap = h('div', { class: 'adm-preview-wrap' }, frame);
  wrap.style.setProperty('--preview-w', WIDTHS[start].value);
  const widthButtons = WIDTHS.map((w, i) =>
    h(
      'button',
      {
        type: 'button',
        class: 'adm-btn adm-btn--small',
        'aria-pressed': String(i === start),
        'data-preview-width': w.value,
        onclick: (e: Event) => {
          wrap.style.setProperty('--preview-w', w.value);
          for (const b of widthButtons) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        },
      },
      w.label,
    ),
  );
  const widths = h('div', { class: 'adm-preview-widths', role: 'group', 'aria-label': '미리보기 폭' }, widthButtons);
  const viewButtons = views.map((v) =>
    h(
      'button',
      {
        type: 'button',
        class: 'adm-btn adm-btn--small',
        'aria-pressed': String(v === first),
        'data-preview-view': v.id,
        onclick: (e: Event) => {
          if ((e.currentTarget as HTMLElement).getAttribute('aria-pressed') === 'true') return;
          for (const b of viewButtons) b.setAttribute('aria-pressed', String(b === e.currentTarget));
          go(v.src);
        },
      },
      v.label,
    ),
  );
  const viewGroup = post.type === 'story' ? null : h('div', { class: 'adm-preview-views', role: 'group', 'aria-label': '미리보기 화면' }, viewButtons);
  return { wrap, widths, views: viewGroup };
}

/**
 * 미리보기를 연다. post.center_id 가 정해지지 않은 센터 글이면 null 을 돌려준다(주소를 정할 수 없음).
 * back: 뒤로 가기로 닫는다(열 때 같은 주소로 기록 한 칸을 더하고, 다른 길로 닫으면 그 칸을 걷는다 — 확인 대기 화면 [크게 보기]).
 * card: 처음부터 [목록 카드]로 연다(칸에서 카드를 보다가 [크게 보기]).
 * 닫으면 연 단추로 초점, 앞서 그리던 글 값(window.__weizPostPreview)은 되돌린다(칸 미리보기가 계속 같은 글을 읽게).
 */
export function openPreview(post: Post, opener: HTMLElement, o: { back?: boolean; card?: boolean } = {}): HTMLDialogElement | null {
  const before = window.__weizPostPreview;
  const parts = previewParts(post, '방문자 화면 미리보기', undefined, o.card);
  if (!parts) return null;
  const dialog = h(
    'dialog',
    { class: 'adm-dialog adm-dialog--preview', 'aria-labelledby': 'adm-preview-title', 'data-preview-dialog': '' },
    h(
      'div',
      { class: 'adm-dialog__head' },
      h(
        'div',
        {},
        h('p', { class: 'adm-dialog__title', id: 'adm-preview-title' }, '미리보기'),
        h('p', { class: 'adm-help' }, post.status === 'published' ? '저장하기 전 모습입니다.' : '아직 공개되지 않았습니다. 방문자에게는 보이지 않습니다.'),
      ),
      parts.views,
      parts.widths,
      h('button', { type: 'button', class: 'adm-btn', 'data-preview-close': '', onclick: () => dialog.close() }, '닫기'),
    ),
    parts.wrap,
  );
  let popped = false;
  const onPop = () => {
    popped = true;
    dialog.close();
  };
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (before) window.__weizPostPreview = before;
    else delete window.__weizPostPreview;
    if (o.back) {
      window.removeEventListener('popstate', onPop);
      if (!popped && history.state?.weizPreview) history.back();
    }
    opener.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  if (o.back) {
    history.pushState({ ...(history.state ?? {}), weizPreview: true }, '');
    window.addEventListener('popstate', onPop);
  }
  return dialog;
}

/** 화면 안에 놓는 미리보기 칸(시안 dir-review: "미리보기 — 실제 글과 같은 모양" + 휴대폰 폭 / PC 폭). */
export function previewPane(post: Post, o: { big?: boolean } = {}): HTMLElement | null {
  // 처음은 휴대폰 폭(실제 크기). PC 폭은 칸에 맞춰 약 55%로 줄어 본문 글자를 읽기 어렵다. 방문자 대부분이 휴대폰이다.
  const parts = previewParts(post, '확인할 글 미리보기', 0);
  if (!parts) return null;
  // PC 폭: 칸이 PC 화면보다 좁으므로 1280px 로 그린 뒤 칸 폭에 맞게 줄여 보인다(시안 dir-review). 휴대폰 폭은 390px 그대로.
  const { wrap } = parts;
  const frame = wrap.querySelector('iframe') as HTMLIFrameElement;
  const fit = () => {
    // 폭 버튼은 768px 이상에서만 보인다. 휴대폰 화면에서는 줄이지 않는다.
    const pc =
      getComputedStyle(parts.widths).display !== 'none' &&
      parts.widths.querySelector('[aria-pressed="true"]')?.getAttribute('data-preview-width') === '100%';
    const room = wrap.clientWidth - 24;
    if (!pc || room <= 0 || room >= PC_WIDTH) {
      frame.style.cssText = '';
      wrap.removeAttribute('data-scaled');
      return;
    }
    const s = room / PC_WIDTH;
    const height = wrap.clientHeight - 24;
    frame.style.cssText = `flex:none;width:${PC_WIDTH}px;max-width:none;height:${Math.round(height / s)}px;transform:scale(${s});transform-origin:top left`;
    wrap.setAttribute('data-scaled', '');
  };
  // 버튼 자신의 onclick(aria-pressed 바꿈)이 먼저 돈 뒤 여기로 올라오므로 바로 맞춘다.
  parts.widths.addEventListener('click', fit);
  new ResizeObserver(fit).observe(wrap);
  // [크게 보기]: 칸은 그대로 두고 글쓰기 [미리보기]와 같은 창으로(같은 글 값)
  const big = o.big
    ? h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--small',
          'aria-haspopup': 'dialog',
          'data-preview-big': '',
          onclick: (e: Event) => void openPreview(shown.get(frame) ?? post, e.currentTarget as HTMLElement, { back: true, card: parts.views?.querySelector('[aria-pressed="true"]')?.getAttribute('data-preview-view') === 'card' }),
        },
        '크게 보기',
      )
    : null;
  return h(
    'div',
    { class: 'adm-preview-pane', 'data-preview-pane': '' },
    h('div', { class: 'adm-preview-pane__bar' }, h('p', {}, '미리보기 — 실제 글과 같은 모양'), parts.views || big ? h('div', { class: 'adm-preview-pane__tools' }, parts.views, parts.widths, big) : parts.widths),
    parts.wrap,
  );
}
