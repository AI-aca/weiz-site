/**
 * 글쓰기 [표] — 본문에 표(제한된 마크다운의 표 문법, src/lib/post-body.ts)를 넣거나 고친다.
 * 표는 머리 줄 1줄 + 자료 줄, 칸 병합 없음. 방문자 화면에서 휴대폰은 줄마다 카드(첫 칸이 카드 제목), 넓은 화면은 보통 표.
 *
 * - 커서가 본문의 표 안에 있으면 그 표를 읽어 와 고친다(표 고치기). 아니면 새 표(표 넣기).
 * - 칸 수 · 줄 수 고르기, 줄 더하기 · 칸 더하기, 줄마다 · 칸마다 빼기, 칸 글자 고치기.
 * - 360px 에서도 쓰도록 표 모양이 아니라 줄마다 묶음(머리 줄 · 줄 1 · 줄 2 …)으로 입력칸을 세로로 쌓는다.
 * 모양 계산(크기 바꾸기 · 더하기 · 빼기)은 순수 함수로 두고 editor.test.ts 가 시험한다.
 */
import { tableAt, tableMarkdown, type TableText } from '../../post-body.ts';
import { h, uid } from '../dom.ts';

export const TABLE_LIMITS = { minCols: 2, maxCols: 6, minRows: 1, maxRows: 30 } as const;

/** 새 표의 처음 크기 */
export const NEW_TABLE = { cols: 3, rows: 2 } as const;

export function emptyTable(cols: number = NEW_TABLE.cols, rows: number = NEW_TABLE.rows): TableText {
  return { head: Array.from({ length: cols }, () => ''), rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')) };
}

/** 칸 수 · 줄 수를 바꾼다(늘리면 빈 칸을 끝에 더하고, 줄이면 끝에서 뺀다). 한도 밖이면 한도로 맞춘다. 읽어 온 표가 한도보다 크면 그 크기까지는 둔다. */
export function resizeTable(t: TableText, cols: number, rows: number): TableText {
  const c = Math.max(TABLE_LIMITS.minCols, Math.min(Math.max(TABLE_LIMITS.maxCols, t.head.length), cols));
  const r = Math.max(TABLE_LIMITS.minRows, Math.min(Math.max(TABLE_LIMITS.maxRows, t.rows.length), rows));
  const fit = (cells: readonly string[]) => Array.from({ length: c }, (_, i) => cells[i] ?? '');
  return { head: fit(t.head), rows: Array.from({ length: r }, (_, i) => fit(t.rows[i] ?? [])) };
}

/** i 번째(0부터) 줄을 뺀다. 마지막 한 줄은 빼지 않는다. */
export function removeRow(t: TableText, i: number): TableText {
  if (t.rows.length <= TABLE_LIMITS.minRows) return t;
  return { head: [...t.head], rows: t.rows.filter((_, k) => k !== i).map((r) => [...r]) };
}

/** j 번째(0부터) 칸을 모든 줄에서 뺀다. 두 칸보다 적게는 빼지 않는다. */
export function removeCol(t: TableText, j: number): TableText {
  if (t.head.length <= TABLE_LIMITS.minCols) return t;
  return { head: t.head.filter((_, k) => k !== j), rows: t.rows.map((r) => r.filter((_, k) => k !== j)) };
}

/** 머리 줄에 빈 칸이 있으면 그 칸 번호(0부터), 없으면 -1. 카드 모양에서 "머리 글자: 값"으로 쓰이므로 비울 수 없다. */
export function emptyHeadAt(t: TableText): number {
  return t.head.findIndex((c) => !c.trim());
}

export interface TablePanelOptions {
  /** 본문 칸(커서 자리 · 글자) */
  body: HTMLTextAreaElement;
  /** 본문 글자를 바꾸고 커서를 둔다(posts.ts applyEdit) */
  apply: (value: string, caret: number) => void;
}

/**
 * 본문 서식 줄 아래에 펼치는 표 입력 칸. open() 으로 연다(커서 자리의 표를 읽어 오거나 새 표).
 * data-table-panel · data-table-cols · data-table-rows · data-table-cell="h-0" / "0-1" · data-table-insert 로 시험한다.
 */
export function tablePanel(opts: TablePanelOptions): { el: HTMLElement; open: () => void } {
  let t: TableText = emptyTable();
  let range: { start: number; end: number } | null = null;
  let caret = 0;

  const title = h('p', { class: 'adm-table-panel__t', id: uid('tbl') });
  const colsSel = h('select', { class: 'adm-input', id: uid('tcols'), 'data-table-cols': '' });
  const rowsSel = h('select', { class: 'adm-input', id: uid('trows'), 'data-table-rows': '' });
  const grid = h('div', { class: 'adm-table-grid' });
  const error = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
  const insertBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-table-insert': '' });
  const addRowBtn = h('button', { type: 'button', class: 'adm-btn', 'data-table-add-row': '' }, '줄 더하기');
  const addColBtn = h('button', { type: 'button', class: 'adm-btn', 'data-table-add-col': '' }, '칸 더하기');

  const options = (sel: HTMLSelectElement, min: number, max: number, value: number) => {
    sel.replaceChildren(...Array.from({ length: max - min + 1 }, (_, i) => h('option', { value: String(min + i) }, String(min + i))));
    sel.value = String(value);
  };
  const colLabel = (j: number) => t.head[j]?.trim() || `칸 ${j + 1}`;

  function draw(focus?: string): void {
    options(colsSel, TABLE_LIMITS.minCols, Math.max(TABLE_LIMITS.maxCols, t.head.length), t.head.length);
    options(rowsSel, TABLE_LIMITS.minRows, Math.max(TABLE_LIMITS.maxRows, t.rows.length), t.rows.length);
    addRowBtn.disabled = t.rows.length >= Math.max(TABLE_LIMITS.maxRows, t.rows.length);
    addColBtn.disabled = t.head.length >= Math.max(TABLE_LIMITS.maxCols, t.head.length);
    const canDropCol = t.head.length > TABLE_LIMITS.minCols;
    const canDropRow = t.rows.length > TABLE_LIMITS.minRows;

    const cell = (key: string, label: string, value: string, onInput: (v: string) => void, drop: HTMLElement | null) => {
      const id = uid('tcell');
      const input = h('input', { id, type: 'text', class: 'adm-input', maxlength: 200, 'data-table-cell': key });
      input.value = value;
      input.addEventListener('input', () => onInput(input.value));
      return h('div', { class: 'adm-table-cell' }, h('label', { for: id, 'data-table-label': key }, label), input, drop);
    };

    const head = h(
      'fieldset',
      { class: 'adm-table-row adm-table-row--head', 'data-table-head': '' },
      h('legend', {}, '머리 줄'),
      t.head.map((v, j) =>
        cell(
          `h-${j}`,
          `칸 ${j + 1}`,
          v,
          (next) => {
            t.head[j] = next;
            // 머리 줄을 다 채우면 "머리 줄의 칸을 모두 채우세요" 문구를 거둔다
            if (emptyHeadAt(t) < 0) error.hidden = true;
            // 자료 줄 입력칸 이름은 머리 글자를 따른다
            for (const l of grid.querySelectorAll<HTMLElement>(`[data-table-label$="-${j}"]:not([data-table-label^="h-"])`)) l.textContent = colLabel(j);
          },
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--small',
              disabled: !canDropCol,
              'aria-label': `${j + 1}번째 칸 빼기`,
              'data-table-drop-col': String(j),
              onclick: () => {
                t = removeCol(t, j);
                draw(`h-${Math.min(j, t.head.length - 1)}`);
              },
            },
            '빼기',
          ),
        ),
      ),
    );
    const rows = t.rows.map((r, i) =>
      h(
        'fieldset',
        { class: 'adm-table-row', 'data-table-row': String(i) },
        h('legend', {}, `줄 ${i + 1}`),
        r.map((v, j) => cell(`${i}-${j}`, colLabel(j), v, (next) => (t.rows[i][j] = next), null)),
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-btn--small adm-table-row__drop',
            disabled: !canDropRow,
            'data-table-drop-row': String(i),
            onclick: () => {
              t = removeRow(t, i);
              draw(`${Math.min(i, t.rows.length - 1)}-0`);
            },
          },
          `줄 ${i + 1} 빼기`,
        ),
      ),
    );
    grid.replaceChildren(head, ...rows);
    if (focus) grid.querySelector<HTMLInputElement>(`[data-table-cell="${focus}"]`)?.focus();
  }

  colsSel.addEventListener('change', () => {
    t = resizeTable(t, Number(colsSel.value), t.rows.length);
    draw();
  });
  rowsSel.addEventListener('change', () => {
    t = resizeTable(t, t.head.length, Number(rowsSel.value));
    draw();
  });
  addRowBtn.addEventListener('click', () => {
    t = resizeTable(t, t.head.length, t.rows.length + 1);
    draw(`${t.rows.length - 1}-0`);
  });
  addColBtn.addEventListener('click', () => {
    t = resizeTable(t, t.head.length + 1, t.rows.length);
    draw(`h-${t.head.length - 1}`);
  });

  const el = h(
    'div',
    { class: 'adm-table-panel', hidden: true, role: 'group', 'aria-labelledby': title.id, 'data-table-panel': '' },
    title,
    h('p', { class: 'adm-help' }, '휴대폰에서는 줄마다 카드로 보입니다. 첫 칸이 카드 제목이고, 나머지 칸은 머리 글자와 함께 보입니다.'),
    h(
      'div',
      { class: 'adm-table-size' },
      h('div', { class: 'adm-field' }, h('label', { for: colsSel.id }, '칸 수'), colsSel),
      h('div', { class: 'adm-field' }, h('label', { for: rowsSel.id }, '줄 수'), rowsSel),
    ),
    grid,
    h('div', { class: 'adm-form__actions' }, addRowBtn, addColBtn),
    error,
    h(
      'div',
      { class: 'adm-form__actions' },
      insertBtn,
      h(
        'button',
        {
          type: 'button',
          class: 'adm-btn',
          'data-table-cancel': '',
          onclick: () => {
            el.hidden = true;
            opts.body.focus();
          },
        },
        '취소',
      ),
    ),
  );

  insertBtn.addEventListener('click', () => {
    const blank = emptyHeadAt(t);
    if (blank >= 0) {
      error.textContent = '머리 줄의 칸을 모두 채우세요. 휴대폰 카드에서 칸 이름으로 쓰입니다.';
      error.hidden = false;
      grid.querySelector<HTMLInputElement>(`[data-table-cell="h-${blank}"]`)?.focus();
      return;
    }
    const md = tableMarkdown(t.head, t.rows);
    const value = opts.body.value;
    el.hidden = true;
    if (range) {
      opts.apply(value.slice(0, range.start) + md + value.slice(range.end), range.start + md.length);
      return;
    }
    const edit = insertBlock(value, caret, md);
    opts.apply(edit.value, edit.caret);
  });

  function open(): void {
    const at = opts.body.selectionStart ?? opts.body.value.length;
    const found = tableAt(opts.body.value, at);
    caret = opts.body.selectionEnd ?? at;
    range = found ? { start: found.start, end: found.end } : null;
    t = found ? resizeTable({ head: found.head, rows: found.rows.length ? found.rows : [found.head.map(() => '')] }, found.head.length, Math.max(1, found.rows.length)) : emptyTable();
    title.textContent = found ? '표 고치기' : '표 넣기';
    insertBtn.textContent = found ? '표 고치기' : '표 넣기';
    error.hidden = true;
    draw();
    el.hidden = false;
    grid.querySelector<HTMLInputElement>('[data-table-cell="h-0"]')?.focus();
  }

  return { el, open };
}

/** 여러 줄 덩어리(표)를 커서 자리에 앞뒤 빈 줄을 두고 넣는다(문단과 붙지 않게). 줄 가운데면 그 줄 끝으로 옮긴다. */
export function insertBlock(value: string, at: number, block: string): { value: string; caret: number } {
  let pos = Math.max(0, Math.min(at, value.length));
  const atLineStart = pos === 0 || value[pos - 1] === '\n';
  if (!atLineStart) {
    const cut = value.indexOf('\n', pos);
    pos = cut < 0 ? value.length : cut;
  }
  const before = value.slice(0, pos).replace(/\s*$/, '');
  const after = value.slice(pos).replace(/^\s*\n/, '').replace(/^\n+/, '');
  const lead = before ? '\n\n' : '';
  const tail = after ? '\n\n' : '\n';
  const next = `${before}${lead}${block}${tail}${after}`;
  return { value: next, caret: before.length + lead.length + block.length + tail.length };
}
