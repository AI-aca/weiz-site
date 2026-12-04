/**
 * 공개 전 미리보기 — 방문자 화면과 같은 모양.
 * 방문자 글 페이지의 대체 주소(…/view/)를 같은 사이트 안 iframe 으로 열고 `?preview=1` 을 붙인다.
 * 그 페이지(src/components/posts/PostArticle.astro)는 iframe 안이고 부모가 같은 사이트일 때만 부모의
 * window.__weizPostPreview 값(아직 저장하지 않은 글)을 읽어 방문자 화면과 같은 코드(renderBody, textContent)로 그린다.
 * 서버에 저장하지 않으므로 다른 사람에게는 보이지 않는다.
 */
import type { Post } from '../../posts';
import { listPath } from '../../posts';
import { h } from '../dom';

declare global {
  interface Window {
    __weizPostPreview?: Post;
  }
}

const WIDTHS = [
  { label: '휴대폰 폭', value: '390px' },
  { label: 'PC 폭', value: '100%' },
] as const;

/** 미리보기를 연다. post.center_id 가 정해지지 않은 센터 글이면 null 을 돌려준다(주소를 정할 수 없음). */
export function openPreview(post: Post, opener: HTMLElement): HTMLDialogElement | null {
  if (post.type === 'story' && !post.center_id) return null;
  window.__weizPostPreview = post;
  const src = `${listPath(post.type, post.center_id)}view/?preview=1`;
  const frame = h('iframe', { class: 'adm-preview-frame', src, title: '방문자 화면 미리보기', 'data-preview-frame': '' });
  const wrap = h('div', { class: 'adm-preview-wrap' }, frame);
  const widthButtons = WIDTHS.map((w, i) =>
    h(
      'button',
      {
        type: 'button',
        class: 'adm-btn adm-btn--small',
        'aria-pressed': String(i === WIDTHS.length - 1),
        onclick: (e: Event) => {
          wrap.style.setProperty('--preview-w', w.value);
          for (const b of widthButtons) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        },
      },
      w.label,
    ),
  );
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
      h('div', { class: 'adm-preview-widths', role: 'group', 'aria-label': '미리보기 폭' }, widthButtons),
      h('button', { type: 'button', class: 'adm-btn', 'data-preview-close': '', onclick: () => dialog.close() }, '닫기'),
    ),
    wrap,
  );
  dialog.addEventListener('close', () => {
    dialog.remove();
    delete window.__weizPostPreview;
    opener.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
