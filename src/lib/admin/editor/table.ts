/**
 * 글쓰기 [표] — 본문에 표(제한된 마크다운의 표 문법, src/lib/post-body.ts)를 넣거나 고친다.
 * 표는 머리 줄 1줄 + 자료 줄, 칸 병합 없음. 방문자 화면에서 휴대폰은 줄마다 카드(첫 칸이 카드 제목), 넓은 화면은 보통 표.
 *
 * - 커서가 본문의 표 안에 있으면 그 표를 읽어 와 고친다(표 고치기). 아니면 새 표(표 넣기).
 * - 칸 수 · 줄 수 고르기, 줄 더하기 · 칸 더하기, 줄마다 · 칸마다 빼기, 칸 글자 고치기.
 * - 360px 에서도 쓰도록 표 모양이 아니라 줄마다 묶음(머리 줄 · 줄 1 · 줄 2 …)으로 입력칸을 세로로 쌓는다.
 * 모양 계산(크기 바꾸기 · 더하기 · 빼기)은 순수 함수로 두고 editor.test.ts 가 시험한다.
 * 입력 칸 묶음(tableGrid)은 소식지 소식 카드 표(editor/newsletter.ts)도 함께 쓴다(한도만 다르게).
 */
import { tableAt, tableMarkdown, type TableText } from '../../post-body.ts';
import { h, uid } from '../dom.ts';
import { scrollIntoBand } from '../field-error.ts';

export interface TableLimits {
  minCols: number;
  maxCols: number;
  minRows: number;
  maxRows: number;
}

export const TABLE_LIMITS: Readonly<TableLimits> = { minCols: 2, maxCols: 6, minRows: 1, maxRows: 30 };

/** 새 표의 처음 크기 */
export const NEW_TABLE = { cols: 3, rows: 2 } as const;

export function emptyTable(cols: number = NEW_TABLE.cols, rows: number = NEW_TABLE.rows): TableText {
  return { head: Array.from({ length: cols }, () => ''), rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => '')) };
}

/** 칸 수 · 줄 수를 바꾼다(늘리면 빈 칸을 끝에 더하고, 줄이면 끝에서 뺀다). 한도 밖이면 한도로 맞춘다. 읽어 온 표가 한도보다 크면 그 크기까지는 둔다. */
export function resizeTable(t: TableText, cols: number, rows: number, L: TableLimits = TABLE_LIMITS): TableText {
  const c = Math.max(L.minCols, Math.min(Math.max(L.maxCols, t.head.length), cols));
  const r = Math.max(L.minRows, Math.min(Math.max(L.maxRows, t.rows.length), rows));
  const fit = (cells: readonly string[]) => Array.from({ length: c }, (_, i) => cells[i] ?? '');
  return { head: fit(t.head), rows: Array.from({ length: r }, (_, i) => fit(t.rows[i] ?? [])) };
}

/** 칸 수 · 줄 수를 cols · rows 로 줄이면 지워지는 칸 가운데 글자가 든 칸 수(머리 줄 포함). 늘릴 때는 0. */
export function lostCells(t: TableText, cols: number, rows: number): number {
  let n = filledCount(t.head.slice(cols));
  t.rows.forEach((r, i) => {
    n += filledCount(i >= rows ? r : r.slice(cols));
  });
  return n;
}

/** 줄이는 확인 문구(글자가 든 칸이 지워질 때만 묻는다) */
export const shrinkConfirmText = (n: number) => `글자가 든 칸 ${n}개가 지워집니다. 줄일까요?`;

/** 지워지는 칸 가운데 글자가 든 칸 수 */
export const filledCount = (cells: readonly (string | undefined)[]) => cells.filter((c) => (c ?? '').trim() !== '').length;

/** i 번째(0부터) 줄을 뺀다. 마지막 한 줄은 빼지 않는다. */
export function removeRow(t: TableText, i: number, L: TableLimits = TABLE_LIMITS): TableText {
  if (t.rows.length <= L.minRows) return t;
  return { head: [...t.head], rows: t.rows.filter((_, k) => k !== i).map((r) => [...r]) };
}

/** j 번째(0부터) 칸을 모든 줄에서 뺀다. 두 칸보다 적게는 빼지 않는다. */
export function removeCol(t: TableText, j: number, L: TableLimits = TABLE_LIMITS): TableText {
  if (t.head.length <= L.minCols) return t;
  return { head: t.head.filter((_, k) => k !== j), rows: t.rows.map((r) => r.filter((_, k) => k !== j)) };
}

/** 머리 줄에 빈 칸이 있으면 그 칸 번호(0부터), 없으면 -1. 카드 모양에서 "머리 글자: 값"으로 쓰이므로 비울 수 없다. */
export function emptyHeadAt(t: TableText): number {
  return t.head.findIndex((c) => !c.trim());
}

export interface TableGrid {
  /** 칸 수 · 줄 수 고르기 */
  size: HTMLElement;
  /** 머리 줄 · 줄마다 묶음 */
  grid: HTMLElement;
  /** [줄 더하기] [칸 더하기] */
  adds: HTMLElement;
  value(): TableText;
  set(t: TableText): void;
  /** data-table-cell 값(예: h-0)의 칸에 초점 */
  focus(cell: string): void;
}

/**
 * 표 입력 칸 묶음(칸 수 · 줄 수 · 머리 줄 · 줄마다 칸 · 더하기 · 빼기). 본문 [표](tablePanel)와 소식지 소식 카드 표(editor/newsletter.ts)가 함께 쓴다.
 * 글자가 든 칸이 지워질 때만 한 번 묻는다(2026-12-07 채점 R2). onChange 는 칸 글자 · 모양이 바뀔 때마다.
 */
export function tableGrid(opts: { initial: TableText; limits?: TableLimits; onChange?: () => void; onHeadFilled?: () => void }): TableGrid {
  const L = opts.limits ?? TABLE_LIMITS;
  let t: TableText = opts.initial;
  const colsSel = h('select', { class: 'adm-input', id: uid('tcols'), 'data-table-cols': '' });
  const rowsSel = h('select', { class: 'adm-input', id: uid('trows'), 'data-table-rows': '' });
  const grid = h('div', { class: 'adm-table-grid' });
  // 목록 칸 [줄 더하기](story-fields · write 요점)와 같은 작은 단추
  const addRowBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-table-add-row': '' }, '줄 더하기');
  const addColBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-table-add-col': '' }, '칸 더하기');
  const changed = () => opts.onChange?.();

  const options = (sel: HTMLSelectElement, min: number, max: number, value: number) => {
    sel.replaceChildren(...Array.from({ length: max - min + 1 }, (_, i) => h('option', { value: String(min + i) }, String(min + i))));
    sel.value = String(value);
  };
  /** 글자가 든 칸이 지워질 때만 한 번 묻는다(2026-12-07 채점 R2) */
  const sureToDrop = (lost: number) => lost === 0 || window.confirm(shrinkConfirmText(lost));
  const colLabel = (j: number) => t.head[j]?.trim() || `칸 ${j + 1}`;

  function draw(focus?: string): void {
    options(colsSel, L.minCols, Math.max(L.maxCols, t.head.length), t.head.length);
    options(rowsSel, L.minRows, Math.max(L.maxRows, t.rows.length), t.rows.length);
    addRowBtn.disabled = t.rows.length >= Math.max(L.maxRows, t.rows.length);
    addColBtn.disabled = t.head.length >= Math.max(L.maxCols, t.head.length);
    const canDropCol = t.head.length > L.minCols;
    const canDropRow = t.rows.length > L.minRows;

    const cell = (key: string, label: string, value: string, onInput: (v: string) => void, drop: HTMLElement | null) => {
      const id = uid('tcell');
      const input = h('input', { id, type: 'text', class: 'adm-input', maxlength: 200, 'data-table-cell': key });
      input.value = value;
      input.addEventListener('input', () => {
        onInput(input.value);
        changed();
      });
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
            if (emptyHeadAt(t) < 0) opts.onHeadFilled?.();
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
                if (!sureToDrop(filledCount([t.head[j], ...t.rows.map((r) => r[j])]))) return;
                t = removeCol(t, j, L);
                draw(`h-${Math.min(j, t.head.length - 1)}`);
                changed();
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
              if (!sureToDrop(filledCount(t.rows[i]))) return;
              t = removeRow(t, i, L);
              draw(`${Math.min(i, t.rows.length - 1)}-0`);
              changed();
            },
          },
          `줄 ${i + 1} 빼기`,
        ),
      ),
    );
    grid.replaceChildren(head, ...rows);
    if (focus) grid.querySelector<HTMLInputElement>(`[data-table-cell="${focus}"]`)?.focus();
  }

  // 칸 수 · 줄 수를 줄여 글자가 든 칸이 지워질 때는 한 번 묻는다(빈 칸만 줄면 바로). 취소하면 고르기를 되돌린다.
  const resizeTo = (cols: number, rows: number) => {
    if (!sureToDrop(lostCells(t, cols, rows))) {
      colsSel.value = String(t.head.length);
      rowsSel.value = String(t.rows.length);
      return;
    }
    t = resizeTable(t, cols, rows, L);
    draw();
    changed();
  };
  colsSel.addEventListener('change', () => resizeTo(Number(colsSel.value), t.rows.length));
  rowsSel.addEventListener('change', () => resizeTo(t.head.length, Number(rowsSel.value)));
  addRowBtn.addEventListener('click', () => {
    t = resizeTable(t, t.head.length, t.rows.length + 1, L);
    draw(`${t.rows.length - 1}-0`);
    changed();
  });
  addColBtn.addEventListener('click', () => {
    t = resizeTable(t, t.head.length + 1, t.rows.length, L);
    draw(`h-${t.head.length - 1}`);
    changed();
  });

  const size = h(
    'div',
    { class: 'adm-table-size' },
    h('div', { class: 'adm-field' }, h('label', { for: colsSel.id }, '칸 수'), colsSel),
    h('div', { class: 'adm-field' }, h('label', { for: rowsSel.id }, '줄 수'), rowsSel),
  );
  draw();
  return {
    size,
    grid,
    adds: h('div', { class: 'adm-form__actions' }, addRowBtn, addColBtn),
    value: () => ({ head: [...t.head], rows: t.rows.map((r) => [...r]) }),
    set(next: TableText) {
      t = next;
      draw();
    },
    focus: (key: string) => grid.querySelector<HTMLInputElement>(`[data-table-cell="${key}"]`)?.focus(),
  };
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
  let range: { start: number; end: number } | null = null;
  let caret = 0;

  const title = h('p', { class: 'adm-table-panel__t', id: uid('tbl') });
  const error = h('p', { class: 'adm-form__error', role: 'alert', hidden: true });
  const tg = tableGrid({ initial: emptyTable(), onHeadFilled: () => (error.hidden = true) });
  const extraNote = h(
    'p',
    { class: 'adm-help', hidden: true, 'data-table-extra': '' },
    '머리 줄보다 칸이 많은 줄이 있어 칸을 늘렸습니다. 늘린 칸의 머리 글자를 채우거나 빼세요.',
  );
  const insertBtn = h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-table-insert': '' });

  const el = h(
    'div',
    { class: 'adm-table-panel', hidden: true, role: 'group', 'aria-labelledby': title.id, 'data-table-panel': '' },
    title,
    h('p', { class: 'adm-help' }, '휴대폰에서는 줄마다 카드로 보입니다. 첫 칸이 카드 제목이고, 나머지 칸은 머리 글자와 함께 보입니다.'),
    tg.size,
    extraNote,
    tg.grid,
    tg.adds,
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

  /** 머리 줄 오류 글(한 번만) — 지금 붙은 빈 칸들 */
  let headRun: object | null = null;
  const describedOff = (c: HTMLElement, id: string) => {
    const keep = (c.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((x) => x && x !== id);
    if (keep.length) c.setAttribute('aria-describedby', keep.join(' '));
    else c.removeAttribute('aria-describedby');
    c.removeAttribute('aria-invalid');
  };
  /**
   * 빈 머리 칸: 칸마다 틀린 칸 표시(aria-invalid · 테두리), 글은 머리 줄에 한 번만 — 첫 빈 칸 바로 아래(PR #150 채점 감점 A, 총괄 결정).
   * 빈 칸마다 aria-describedby 로 그 한 글을 가리킨다. 한 칸을 채우면 그 칸 표시만 사라지고(글은 남은 첫 빈 칸 아래로), 모두 채우면 글이 사라진다.
   */
  function showHeadError(cells: HTMLInputElement[]): void {
    const old = tg.grid.querySelector<HTMLElement>('[data-table-head-error]');
    if (old) {
      for (const c of tg.grid.querySelectorAll<HTMLElement>('[data-table-head] input')) describedOff(c, old.id);
      old.remove();
    }
    const message = '머리 줄의 칸을 모두 채우세요. 휴대폰 카드에서 칸 이름으로 쓰입니다.';
    const p = h('p', { class: 'adm-field__error', id: uid('err'), 'data-field-error': '', 'data-table-head-error': '' }, message);
    const run = {};
    headRun = run;
    const left = [...cells];
    left[0].after(p);
    for (const c of left) {
      c.setAttribute('aria-invalid', 'true');
      c.setAttribute('aria-describedby', [...(c.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean), p.id].join(' '));
      c.addEventListener(
        'input',
        () => {
          if (headRun !== run) return;
          describedOff(c, p.id);
          left.splice(left.indexOf(c), 1);
          if (left.length) left[0].after(p);
          else p.remove();
        },
        { once: true },
      );
    }
    left[0].focus({ preventScroll: true });
    scrollIntoBand(left[0], p);
  }

  insertBtn.addEventListener('click', () => {
    const t = tg.value();
    const blank = emptyHeadAt(t);
    if (blank >= 0) {
      // 묶음 상자는 쓰지 않는다(칸 아래 글과 같은 글을 두 번 보이지 않게)
      error.hidden = true;
      const cells = t.head.flatMap((c, j) => {
        const el = c.trim() ? null : tg.grid.querySelector<HTMLInputElement>(`[data-table-cell="h-${j}"]`);
        return el ? [el] : [];
      });
      if (cells.length) showHeadError(cells);
      else tg.focus(`h-${blank}`);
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
    // 넘친 칸(머리 줄보다 많은 칸)이 있으면 그 폭까지 칸을 늘려 글자를 그대로 보인다. 머리 칸이 비어 있어 [표 고치기] 전에 채우거나 빼야 한다.
    const width = found ? Math.max(found.head.length, ...found.rows.map((r) => r.length)) : 0;
    tg.set(
      found
        ? resizeTable({ head: Array.from({ length: width }, (_, i) => found.head[i] ?? ''), rows: found.rows.length ? found.rows : [found.head.map(() => '')] }, width, Math.max(1, found.rows.length))
        : emptyTable(),
    );
    extraNote.hidden = !found?.extra;
    title.textContent = found ? '표 고치기' : '표 넣기';
    insertBtn.textContent = found ? '표 고치기' : '표 넣기';
    error.hidden = true;
    el.hidden = false;
    tg.focus('h-0');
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
