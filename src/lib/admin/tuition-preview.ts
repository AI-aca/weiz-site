/**
 * 교습비 저장 전 미리보기 — 방문자 화면(/{center}/tuition/)을 같은 사이트 안 iframe 으로 열고, 기준일과 표 줄만 새 값으로 바꿔 그린다.
 * 방문자 화면에는 이 일을 위한 스크립트가 없다(부모 창이 iframe 문서의 줄을 바꾼다). 줄은 그 화면의 첫 줄을 복사해 쓰므로 모양이 저절로 같다.
 * 화면이 아직 없는 센터(자료가 처음인 센터 · 감춘 센터)는 표만 보인다.
 * 창 모양 · 폭 바꾸기는 글 미리보기(editor/preview.ts)와 같은 class.
 */
import { TUITION_UNIT, asOfText, tuitionPath } from '../tuition';
import { h, uid } from './dom';
import { revealBox } from './field-error';
import { TUITION_TEXT, type FeeRow, type TuitionValue } from './tuition-edit';

/** 방문자 화면 문서의 기준일 · 줄을 바꾼다. 교습비 화면이 아니면 false */
export function fillTuitionPage(doc: Document, value: TuitionValue): boolean {
  const body = doc.querySelector('#tuition tbody');
  const line = body?.querySelector('tr');
  const academy = doc.querySelector('.tuition__academy');
  if (!body || !line || !academy) return false;
  body.replaceChildren(
    ...value.rows.map(([course, fee]) => {
      const tr = line.cloneNode(true) as HTMLTableRowElement;
      [course, `${fee}원`, TUITION_UNIT].forEach((text, i) => (tr.cells[i].textContent = text));
      return tr;
    }),
  );
  const text = asOfText(value.asOf);
  let asOf = doc.querySelector('.tuition__asof');
  if (!text) asOf?.remove();
  else {
    if (!asOf) {
      // 기준일이 없던 화면: 같은 화면의 글 줄을 복사해 class 만 바꾼다(scoped CSS 표시가 따라온다)
      asOf = academy.cloneNode(false) as Element;
      asOf.className = 'tuition__asof';
      academy.after(asOf);
    }
    asOf.textContent = text;
  }
  return true;
}

/** 표만(관리자 화면의 지금 값 · 방문자 화면이 없는 센터의 미리보기) */
export function feeTable(rows: readonly FeeRow[], label: string): HTMLElement {
  return h(
    'table',
    { class: 'adm-fee-table', 'data-fee-table': '' },
    h('caption', { class: 'sr-only' }, label),
    h('thead', {}, h('tr', {}, ['교습과정', '교습비', '징수단위'].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, rows.map(([course, fee]) => h('tr', {}, h('th', { scope: 'row' }, course), h('td', {}, `${fee}원`), h('td', {}, TUITION_UNIT)))),
  );
}

export interface TuitionPreview {
  centerId: string;
  value: TuitionValue;
  title: string;
  /** 바뀐 것 한 줄 */
  changes: string;
  /** 으뜸 단추 글자 */
  action: string;
  opener: HTMLElement;
  /** 저장한다. 못 했으면 까닭 글, 했으면 null(창이 닫힌다) */
  run: () => Promise<string | null>;
  /** 저장하는 사이 창을 닫았는데 못 했을 때 까닭을 알린다 */
  failed: (problem: string) => void;
  done: () => void;
}

const WIDTHS = [
  { label: '휴대폰 폭', value: '390px' },
  { label: 'PC 폭', value: '100%' },
] as const;

export function openTuitionPreview(o: TuitionPreview): HTMLDialogElement {
  const titleId = uid('dlg');
  const frame = h('iframe', { class: 'adm-preview-frame', src: tuitionPath(o.centerId), title: '방문자 화면 미리보기', 'data-preview-frame': '', 'data-tuition-frame': 'drawing' });
  const wrap = h('div', { class: 'adm-preview-wrap' }, frame);
  let ready = false;
  frame.addEventListener('load', () => {
    let drawn = false;
    try {
      drawn = !!frame.contentDocument && fillTuitionPage(frame.contentDocument, o.value);
    } catch {
      drawn = false;
    }
    if (drawn) {
      ready = true;
      frame.dataset.tuitionFrame = 'ready';
      // 보기만 하는 창: 안의 링크로 다른 화면에 가지 않는다(가면 넣은 값이 보이지 않는다 — PR 387 채점). 쪽 안 이동(#)은 그대로
      frame.contentDocument?.addEventListener(
        'click',
        (e) => {
          const link = (e.target as Element).closest?.('a[href]');
          if (!link || link.getAttribute('href')?.startsWith('#')) return;
          e.preventDefault();
          e.stopPropagation();
        },
        true,
      );
    } else if (ready) frame.src = tuitionPath(o.centerId); // 그래도 다른 화면으로 갔으면 되돌린다
    else wrap.replaceChildren(h('div', { class: 'adm-fee-plain', 'data-tuition-plain': '' }, h('p', { class: 'adm-help' }, TUITION_TEXT.plain), feeTable(o.value.rows, TUITION_TEXT.previewTitle)));
  });
  const widths = WIDTHS.map((w, i) =>
    h(
      'button',
      {
        type: 'button',
        class: 'adm-btn adm-btn--small',
        'aria-pressed': String(i === 1),
        onclick: () => {
          wrap.style.setProperty('--preview-w', w.value);
          widths.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
        },
      },
      w.label,
    ),
  );
  const error = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
  const ok = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-tuition-confirm': '' }, o.action);
  const no = h('button', { type: 'button', class: 'adm-btn', onclick: () => dialog.close() }, TUITION_TEXT.cancel);
  const dialog = h(
    'dialog',
    { class: 'adm-dialog adm-dialog--preview', 'aria-labelledby': titleId, 'data-tuition-dialog': '' },
    h(
      'div',
      { class: 'adm-dialog__head' },
      h('h2', { class: 'adm-dialog__title', id: titleId }, o.title),
      h('div', { class: 'adm-preview-widths', role: 'group', 'aria-label': '미리보기 폭' }, widths),
      h('button', { type: 'button', class: 'adm-btn adm-btn--icon', 'aria-label': '닫기', onclick: () => dialog.close() }, '×'),
    ),
    wrap,
    h('div', { class: 'adm-fee-confirm' }, h('p', { class: 'adm-help', 'data-tuition-changes': '' }, `${o.changes}. ${TUITION_TEXT.later}`), error, h('div', { class: 'adm-dialog__footer' }, ok, no)),
  );
  ok.addEventListener('click', async () => {
    error.hidden = true;
    ok.disabled = no.disabled = true;
    const problem = await o.run();
    ok.disabled = no.disabled = false;
    if (problem && !dialog.isConnected) return o.failed(problem);
    if (problem) {
      error.textContent = problem;
      error.hidden = false;
      revealBox(error);
      return;
    }
    dialog.close();
    o.done();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (o.opener.isConnected) o.opener.focus();
  });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
