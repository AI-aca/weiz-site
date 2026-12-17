/**
 * 글 본문 칸 + 서식 버튼 줄(소제목 · 굵게 · 목록 · 번호 · 링크 · 표 · 사진) — 글쓰기 화면(screens/posts.ts)에 있던 조각을 그대로 옮겨
 * 글 만들기 화면(screens/write.ts)의 주요 정보 · 미리보기 걸음도 같은 조각을 쓴다(2026-12-07).
 * 서식 계산은 ./format.ts, 표 입력은 ./table.ts(tablePanel) 를 불러 쓰기만 한다.
 * data-format="heading" … · data-link-panel · data-table-panel 로 시험한다(editor.e2e.mjs · write.e2e.mjs).
 * 수업 살펴보기 글이면 [참고 넣기](data-format="concept", ./concept-body.ts) — 본문 끝에 [참고] 틀, 이미 있으면 그 자리로.
 */
import { h, toast, uid } from '../dom';
import { clearFieldError, showFieldErrors } from '../field-error';
import { CONCEPT_BODY_TEXT, insertConcept } from './concept-body.ts';
import { insertLine, insertLink, normalizeUrl, toggleBold, toggleLines, type Edit } from './format';
import { tablePanel } from './table';

/**
 * 본문 칸 아래 도움말(W-C A7): 한 줄만 보이고, 기호 설명은 [자세히] 안에 접어 둔다(컴퓨터에 익숙하지 않은 직원이 기호를 몰라도 단추로 쓴다).
 * 사진 칸이 없는 틀은 [사진] · [이미지 1] 을 말하지 않는다(BODY_HELP_MORE_NO_PHOTO).
 */
export const BODY_HELP = '소제목 · 굵게 · 목록은 위 단추로 넣습니다.';
/** [사진] 버튼이 없는 본문 칸(사진 칸을 숨긴 틀)의 한 줄 도움말 — 지금은 사진 있는 칸과 같은 말 */
export const BODY_HELP_NO_PHOTO = BODY_HELP;
/** [자세히] 안의 설명(사진 칸이 있는 본문) */
export const BODY_HELP_MORE =
  '그냥 쓰면 됩니다. 빈 줄로 문단을 나눕니다. 위 단추로 소제목 · 굵게 · 목록 · 링크 · 표 · 사진을 넣을 수 있습니다. ' +
  '단추를 누르면 본문에 기호가 들어갑니다(## 소제목, **굵게**, - 목록, [글자](주소), | 표 |, [이미지 1]). 표를 고치려면 표 줄에 커서를 두고 [표]를 누르세요. <b> 같은 꺾쇠 글자는 꾸밈이 되지 않고 적은 그대로 보입니다.';
/** [자세히] 안의 설명(사진 칸이 없는 본문) */
export const BODY_HELP_MORE_NO_PHOTO =
  '그냥 쓰면 됩니다. 빈 줄로 문단을 나눕니다. 위 단추로 소제목 · 굵게 · 목록 · 링크 · 표를 넣을 수 있습니다. ' +
  '단추를 누르면 본문에 기호가 들어갑니다(## 소제목, **굵게**, - 목록, [글자](주소), | 표 |). 표를 고치려면 표 줄에 커서를 두고 [표]를 누릅니다. <b> 같은 꺾쇠 글자는 꾸밈이 되지 않고 적은 그대로 보입니다.';

export interface BodyFieldOptions {
  value: string;
  /** 칸 이름 옆 (필수) 표시 */
  required?: boolean;
  rows?: number;
  help?: string;
  /** 버튼으로 본문을 바꾼 뒤(입력 이벤트는 칸에서 그대로 올라간다) */
  onEdit: () => void;
  /** [사진] 버튼: 사진 고르기 창을 연다(다 올리면 커서 자리에 넣기). 없으면 버튼을 두지 않는다. */
  onPhoto?: () => void;
  /**
   * [참고 넣기] 버튼(수업 살펴보기 글): 'on' = 보임 · 'ai' = 보이되 누르면 AI [참고] 안내만(두 번째 상자를 만들지 않음) · 'off' = 숨김.
   * 분류가 바뀌면 syncConcept() 로 다시 본다. 없으면 버튼을 두지 않는다.
   */
  concept?: () => 'on' | 'ai' | 'off';
}

export interface BodyField {
  el: HTMLElement;
  area: HTMLTextAreaElement;
  /** 지금 고른 범위(없으면 끝) */
  sel(): [number, number];
  /** 커서 자리(고른 범위 끝)에 한 줄 넣기 — 사진 [이미지 n] */
  insertLine(line: string, focus: boolean): void;
  /** [참고 넣기] 버튼을 지금 분류에 맞춰 보이기 · 숨기기 */
  syncConcept(): void;
  /** 본문의 [start, start+length] 를 고르고 그 자리로(관문이 말한 고칠 곳) */
  select(start: number, length: number): void;
}

export function bodyField(o: BodyFieldOptions): BodyField {
  const bodyId = uid('body');
  const bodyArea = h('textarea', {
    id: bodyId,
    class: 'adm-input adm-textarea adm-textarea--body',
    rows: o.rows ?? 14,
    'data-field': 'body',
    'aria-describedby': `${bodyId}-help`,
  });
  bodyArea.value = o.value;

  const applyEdit = (edit: Edit, focus = true) => {
    bodyArea.value = edit.value;
    if (focus) bodyArea.focus({ preventScroll: true });
    bodyArea.setSelectionRange(edit.start, edit.end);
    o.onEdit();
  };

  const linkText = h('input', { id: uid('ltext'), type: 'text', class: 'adm-input', maxlength: 200, 'data-link-text': '' });
  const linkUrl = h('input', { id: uid('lurl'), type: 'url', inputmode: 'url', class: 'adm-input', autocomplete: 'url', placeholder: 'https://', 'data-link-url': '' });
  let linkRange: [number, number] = [0, 0];
  const linkPanel = h(
    'div',
    { class: 'adm-link-panel', hidden: true, 'data-link-panel': '' },
    h('div', { class: 'adm-field' }, h('label', { for: linkText.id }, '링크로 보일 글자', h('span', { class: 'adm-req' }, ' (선택)')), linkText),
    h('div', { class: 'adm-field' }, h('label', { for: linkUrl.id }, '주소', h('span', { class: 'adm-req' }, ' (필수)')), linkUrl),
    h(
      'div',
      { class: 'adm-form__actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--primary',
          'data-link-insert': '',
          onclick: () => {
            const url = normalizeUrl(linkUrl.value);
            if (!url) {
              // 주소 칸 바로 아래 글 · 초점(../field-error.ts — 관리자 입력 화면 오류 통일)
              showFieldErrors([[linkUrl, '주소를 확인하세요. 인터넷 주소(https://…)만 넣을 수 있습니다.']]);
              return;
            }
            linkPanel.hidden = true;
            applyEdit(insertLink(bodyArea.value, linkRange[0], linkRange[1], linkText.value, url));
          },
        },
        '링크 넣기',
      ),
      h('button', { type: 'button', class: 'adm-btn', onclick: () => ((linkPanel.hidden = true), bodyArea.focus()) }, '취소'),
    ),
  );

  // 표 넣기 · 고치기(./table.ts): 커서가 표 줄에 있으면 그 표를 읽어 와 고친다.
  const table = tablePanel({
    body: bodyArea,
    apply: (value, caret) => applyEdit({ value, start: caret, end: caret }),
  });

  const fmt = (label: string, name: string, run: () => void) => {
    const b = h('button', { type: 'button', class: 'adm-btn adm-fmt', 'data-format': name }, label);
    // 누르는 동안 본문 칸의 포커스(휴대폰 키보드)와 선택을 유지한다.
    b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', run);
    return b;
  };
  const conceptBtn = o.concept
    ? fmt(CONCEPT_BODY_TEXT.button, 'concept', () => {
        if (o.concept?.() === 'ai') return toast(CONCEPT_BODY_TEXT.aiHas);
        linkPanel.hidden = true;
        table.el.hidden = true;
        const r = insertConcept(bodyArea.value);
        if (r.existed) select(r.start, r.end - r.start);
        else applyEdit(r);
        toast(r.existed ? CONCEPT_BODY_TEXT.moved : CONCEPT_BODY_TEXT.inserted);
      })
    : null;
  function syncConcept() {
    if (conceptBtn) conceptBtn.hidden = o.concept?.() === 'off';
  }
  function select(start: number, length: number) {
    bodyArea.focus({ preventScroll: true });
    bodyArea.setSelectionRange(start, start + length);
    // 고른 줄이 칸 안에 보이도록(긴 본문) — 줄 수 비율로 스크롤
    const lines = bodyArea.value.split('\n').length || 1;
    const at = bodyArea.value.slice(0, start).split('\n').length - 1;
    bodyArea.scrollTop = Math.max(0, (bodyArea.scrollHeight * at) / lines - bodyArea.clientHeight / 3);
    bodyArea.scrollIntoView({ block: 'nearest' });
  }
  const sel = (): [number, number] => [bodyArea.selectionStart ?? bodyArea.value.length, bodyArea.selectionEnd ?? bodyArea.value.length];
  const toolbar = h(
    'div',
    { class: 'adm-fmtbar', role: 'toolbar', 'aria-label': '본문 서식', 'aria-controls': bodyId },
    fmt('소제목', 'heading', () => applyEdit(toggleLines(bodyArea.value, ...sel(), 'heading', '소제목'))),
    fmt('굵게', 'bold', () => applyEdit(toggleBold(bodyArea.value, ...sel(), '굵게 할 글자'))),
    fmt('• 목록', 'bullet', () => applyEdit(toggleLines(bodyArea.value, ...sel(), 'bullet', '항목'))),
    fmt('1. 목록', 'ordered', () => applyEdit(toggleLines(bodyArea.value, ...sel(), 'ordered', '항목'))),
    fmt('링크', 'link', () => {
      table.el.hidden = true;
      linkRange = sel();
      linkText.value = bodyArea.value.slice(...linkRange).split('\n')[0];
      linkUrl.value = '';
      clearFieldError(linkUrl);
      linkPanel.hidden = false;
      (linkText.value ? linkUrl : linkText).focus();
    }),
    fmt('표', 'table', () => {
      linkPanel.hidden = true;
      table.open();
    }),
    o.onPhoto ? fmt('사진', 'photo', o.onPhoto) : null,
    conceptBtn,
  );
  syncConcept();
  const el = h(
    'div',
    { class: 'adm-field adm-field--body' },
    h('label', { for: bodyId }, '본문', o.required ? h('span', { class: 'adm-req' }, ' (필수)') : null),
    toolbar,
    linkPanel,
    table.el,
    bodyArea,
    h('p', { class: 'adm-help', id: `${bodyId}-help` }, o.help ?? (o.onPhoto ? BODY_HELP : BODY_HELP_NO_PHOTO)),
    h(
      'details',
      { class: 'adm-help-more', 'data-body-help-more': '' },
      h('summary', {}, '자세히'),
      h('p', { class: 'adm-help' }, o.onPhoto ? BODY_HELP_MORE : BODY_HELP_MORE_NO_PHOTO),
    ),
  );
  return {
    el,
    area: bodyArea,
    sel,
    insertLine(line, focus) {
      const [, end] = sel();
      applyEdit(insertLine(bodyArea.value, end, line), focus);
    },
    syncConcept,
    select,
  };
}
