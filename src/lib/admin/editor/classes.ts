/**
 * 글쓰기 — 학급개설안내(class_open) 틀의 반 목록 입력(설계안 5-2, 계획서 Rw7Kp3Nx9Bq2Lt5 1-3 A3 · A4 · A5 · A8).
 * 자료 모양 · 검증은 src/lib/post-template.ts 한 곳(CLASS_FIELDS · validateClassOpen)을 따른다. 이 파일은 입력 칸만 만든다.
 *
 * - 필수 칸(반 이름 · 과목 · 대상 학년 단추 · 요일 · 시작 시각 단추)만 기본 노출하고,
 *   선택 칸(끝 시각 단추 · 개강일 · 한 줄 설명)은 [더 넣기]로 접어 둔다.
 * - 선택 칸에 값이 이미 들어 있는 반(기존 글 수정 · 반 복사 뒤 등)은 값이 숨겨지지 않도록 [더 넣기]를 자동으로 펼친다.
 * - 반마다 [이 반 복사해 하나 더] [위로] [아래로] [빼기], 맨 아래 [반 더하기].
 *   복사할 때는 개강일을 비워 지어내기를 막는다(계획서 A6 · A8).
 * - 넣은 글자를 고쳐 쓰지 않는다(앞뒤 빈칸만 뺀다). 형식이 틀리면 묶음 아래 "맞지 않는 곳" 목록에 보인다.
 * - 다른 도구가 넣은 자료에 목록 밖 요일 · 과목 · 학년 · 시각이 있으면 지우지 않고 그대로 두고 알린다.
 * - 글 만들기 화면의 메모 채우기(W-C, ./memo-fill.ts)와 잇는 곳은 셋뿐이다: decorate(칸 묶음마다 표시를 붙임) · openRows(처음부터 펼칠 반) · focusField(반 · 칸으로 초점).
 *   이 파일은 표시 내용을 모른다(노란 칸 · 출처 글자는 memo-fill.ts 가 그린다).
 * data-class-panel · data-class-row · data-class-field · data-class-more · data-class-copy · data-class-add · data-class-up/down/drop · data-class-problems 로 시험한다.
 */
import {
  CLASS_FIELDS,
  DAYS,
  MAX_CLASSES,
  SUBJECTS,
  problemLine,
  validateClassOpen,
  type ClassOpenData,
  type ClassRow,
  type TemplateCheck,
} from '../../post-template.ts';
import { h, uid } from '../dom.ts';
import { gradePicker } from './grade-pick.ts';
import { endTimePicker, startTimePicker } from './time-pick.ts';

export function emptyClass(): ClassRow {
  return { name: '', subject: '', grade: '', days: [], start_time: '', end_time: '', start_date: '', desc: '' };
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');

/** 저장된 자료(모양이 틀려도) → 입력 칸 값. 글자가 아닌 값은 빈 칸, 글자가 아닌 요일 값은 글자로 바꿔 목록에 없는 요일로 보인다. */
export function classesFrom(data: unknown): ClassRow[] {
  const list = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>).classes : null;
  if (!Array.isArray(list)) return [];
  return list.map((raw) => {
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    return {
      name: s(r.name),
      subject: s(r.subject),
      grade: s(r.grade),
      // 글자가 아닌 요일 값(숫자 · null 등)도 버리지 않고 글자로 보여 '목록에 없는 요일'로 알린다(2026-12-07 채점 R5)
      days: Array.isArray(r.days) ? r.days.map((d) => (typeof d === 'string' ? d : (JSON.stringify(d) ?? String(d)))) : [],
      start_time: s(r.start_time),
      end_time: s(r.end_time),
      start_date: s(r.start_date),
      desc: s(r.desc),
    };
  });
}

/** 입력 칸 값 → 저장할 자료(앞뒤 빈칸만 뺌). 요일은 월~일 순서, 목록 밖 요일은 뒤에 그대로. */
export function classData(rows: readonly ClassRow[]): ClassOpenData {
  return {
    classes: rows.map((r) => ({
      name: r.name.trim(),
      subject: r.subject.trim(),
      grade: r.grade.trim(),
      days: [...DAYS.filter((d) => r.days.includes(d)), ...r.days.filter((d) => !(DAYS as readonly string[]).includes(d))],
      start_time: r.start_time.trim(),
      end_time: r.end_time.trim(),
      start_date: r.start_date.trim(),
      desc: r.desc.trim(),
    })),
  };
}

/** i 번째 반을 dir(-1 위 · +1 아래)만큼 옮긴 새 목록. 끝이면 그대로. */
export function moveClass<T>(rows: readonly T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= rows.length) return [...rows];
  const out = [...rows];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** 선택 칸(끝 시간 · 개강일 · 한 줄 설명)에 값이 하나라도 들어 있는지. */
export function hasOptionalClassValues(row: ClassRow): boolean {
  return Boolean(row.end_time.trim() || row.start_date.trim() || row.desc.trim());
}

/** 접힌 [더 넣기] 단추에 보일 요약. 값이 없으면 칸 이름 안내. */
export function optionalClassSummary(row: ClassRow): string {
  const parts: string[] = [];
  if (row.end_time.trim()) parts.push(`끝 ${row.end_time.trim()}`);
  if (row.start_date.trim()) parts.push(`개강 ${row.start_date.trim()}`);
  if (row.desc.trim()) parts.push('설명 있음');
  return parts.length ? parts.join(' · ') : '끝 시각 · 개강일 · 한 줄 설명';
}

/** 반 복사: 과목 · 학년 · 요일 · 시작/끝 시각 · 한 줄 설명 · 반 이름을 복사하되 개강일은 비운다(지어내기 방지, 계획서 A6 · A8). */
export function copyClass(row: ClassRow): ClassRow {
  return {
    name: row.name,
    subject: row.subject,
    grade: row.grade,
    days: [...row.days],
    start_time: row.start_time,
    end_time: row.end_time,
    start_date: '',
    desc: row.desc,
  };
}

/**
 * 반 복사 뒤 알림. 숫자 뒤 조사(을/를)는 읽는 법에 따라 달라 어색해지므로("반 2을") 조사가 숫자에 붙지 않는 말로 쓴다.
 */
export function copiedText(from: number, to: number): string {
  return `반 ${from}의 내용을 복사해 반 ${to}에 넣었습니다. 반 이름과 개강일을 확인해 주세요.`;
}

/** index 번째 반을 복사해 바로 아래(index + 1)에 넣은 새 목록. 한도(max)에 차 있거나 범위 밖이면 null. */
export function duplicateClassAt(
  rows: readonly ClassRow[],
  index: number,
  max: number = MAX_CLASSES,
): { rows: ClassRow[]; insertedAt: number } | null {
  if (index < 0 || index >= rows.length || rows.length >= max) return null;
  const out = [...rows];
  out.splice(index + 1, 0, copyClass(rows[index]));
  return { rows: out, insertedAt: index + 1 };
}

export interface ClassPanel {
  el: HTMLElement;
  data(): ClassOpenData;
  check(): TemplateCheck;
  /** 맞지 않는 곳 목록을 지금 보인다(저장 버튼을 눌렀을 때). 첫 문제 칸에 초점을 줄 요소를 돌려준다. */
  reveal(): HTMLElement | null;
  /** index 번째 반의 칸(key)으로 초점을 준다. 접힌 [더 넣기] 안의 칸이면 먼저 펼친다. 칸이 없으면 null. */
  focusField(index: number, key: keyof ClassRow): HTMLElement | null;
}

/** 메모 채우기 표시를 붙일 칸(한 줄 설명은 메모에서 읽지 않아 표시가 없다) */
export type ClassMarkKey = Exclude<keyof ClassRow, 'desc'>;

export interface ClassPanelOptions {
  initial: unknown;
  onChange: () => void;
  pickTime?: boolean;
  /** 칸 묶음(라벨 + 입력)을 그릴 때마다 불린다 — 메모 채우기 표시(노란 칸 · 출처)를 붙이는 곳(W-C) */
  decorate?: (row: ClassRow, index: number, key: ClassMarkKey, wrap: HTMLElement) => void;
  /** 처음 그릴 때 [더 넣기]를 펼칠 반(값이 없어도 — 노란 칸이 접힌 칸에 있을 때) */
  openRows?: (index: number) => boolean;
  /**
   * 반 순서가 바뀔 때(옮기기 · 빼기 · 복사 · 더하기), 다시 그리기 전에 불린다. order[새 번호] = 옛 번호(새 반 · 복사본은 null).
   * copies[새 번호] = 복사본이면 복사해 온 원래 반의 옛 번호(아니면 null).
   * 반 번호로 붙인 표시(메모 채우기)를 그 반을 따라 옮기고, 복사본에는 가져간 값의 표시를 함께 붙이는 데 쓴다(W-C).
   */
  onReorder?: (order: (number | null)[], copies: (number | null)[]) => void;
}

const LABEL = Object.fromEntries(CLASS_FIELDS.map((f) => [f.key, f.label])) as Record<keyof ClassRow, string>;
const OPTIONAL_KEYS = new Set<keyof ClassRow>(['end_time', 'start_date', 'desc']);

/**
 * pickTime: 이전 호출부 호환용 옵션(모든 화면에서 단추 + 24시간 시·분 고르기를 쓴다).
 */
export function classPanel(opts: ClassPanelOptions): ClassPanel {
  let rows: ClassRow[] = classesFrom(opts.initial);
  if (!rows.length) rows = [emptyClass()];
  /** 마지막으로 그린 반 목록(순서가 바뀌었는지 보는 데 — onReorder) */
  let drawn: ClassRow[] = [...rows];
  /** [이 반 복사해 하나 더]로 만든 반 → 복사해 온 반(onReorder copies) */
  const copiedFrom = new WeakMap<ClassRow, ClassRow>();
  /** 처음 연 새 글에서 "비어 있습니다"를 바로 늘어놓지 않는다. 고치거나 저장을 누른 뒤부터 보인다. */
  let shown = opts.initial !== null && opts.initial !== undefined;
  /** 반별 [더 넣기] 펼침 상태. 처음은 선택 칸에 값이 있으면 자동 펼침, 없으면 접힘. */
  const moreOpen = new WeakMap<ClassRow, boolean>();
  const isMoreOpen = (row: ClassRow, index: number): boolean => {
    const cur = moreOpen.get(row);
    if (cur !== undefined) return cur;
    const init = hasOptionalClassValues(row) || opts.openRows?.(index) === true;
    moreOpen.set(row, init);
    return init;
  };

  let statusMessage = '';

  const list = h('ol', { class: 'adm-classes', 'data-class-list': '' });
  const problems = h('div', { class: 'adm-class-problems', 'aria-live': 'polite', 'data-class-problems': '' });
  const statusEl = h('p', { class: 'adm-help adm-class-status', role: 'status', 'aria-live': 'polite', 'data-class-status': '' });
  const addBtn = h('button', { type: 'button', class: 'adm-btn', 'data-class-add': '' }, '반 더하기');
  const el = h(
    'fieldset',
    { class: 'adm-fieldset adm-class-panel', 'data-class-panel': '' },
    h('legend', {}, '개설 반'),
    h('p', { class: 'adm-help' }, `반마다 필수 칸만 먼저 넣으면 됩니다. ${MAX_CLASSES}개까지 넣을 수 있습니다.`),
    list,
    addBtn,
    statusEl,
    problems,
  );

  const syncStatus = () => {
    if (rows.length >= MAX_CLASSES) {
      statusEl.textContent = `반은 ${MAX_CLASSES}개까지 넣을 수 있습니다. 더 넣거나 복사할 수 없습니다.`;
    } else {
      statusEl.textContent = statusMessage;
    }
  };

  const changed = () => {
    shown = true;
    drawProblems();
    opts.onChange();
  };

  addBtn.addEventListener('click', () => {
    if (rows.length >= MAX_CLASSES) {
      syncStatus();
      return;
    }
    statusMessage = '';
    rows.push(emptyClass());
    draw(`${rows.length - 1}-name`);
    changed();
  });

  function input(row: ClassRow, i: number, key: 'name' | 'start_date' | 'desc', extra: Record<string, string | number> = {}) {
    const id = uid(`cls-${key}`);
    const inp = h('input', {
      id,
      class: 'adm-input',
      type: key === 'start_date' ? 'date' : 'text',
      value: row[key],
      'data-class-field': key,
      'data-focus-key': `${i}-${key}`,
      ...extra,
    });
    inp.addEventListener('input', () => {
      row[key] = inp.value;
      changed();
    });
    const help = CLASS_FIELDS.find((f) => f.key === key);
    const wrap = h(
      'div',
      { class: `adm-field adm-class-field adm-class-field--${key}` },
      h('label', { for: id }, LABEL[key], help ? h('span', { class: 'adm-req' }, help.required ? ' (필수)' : ' (선택)') : null),
      inp,
    );
    if (key !== 'desc') deco(row, i, key, wrap);
    return wrap;
  }

  /** 메모 채우기 표시 붙이기(W-C). 붙일 곳이 없으면 아무것도 하지 않는다. */
  function deco<T extends HTMLElement>(row: ClassRow, i: number, key: ClassMarkKey, wrap: T): T {
    opts.decorate?.(row, i, key, wrap);
    return wrap;
  }

  function subjectField(row: ClassRow, i: number) {
    const id = uid('cls-subject');
    const sel = h(
      'select',
      { id, class: 'adm-input', 'data-class-field': 'subject', 'data-focus-key': `${i}-subject` },
      h('option', { value: '' }, '과목을 고르세요'),
      SUBJECTS.map((x) => h('option', { value: x }, x)),
    );
    if (row.subject && !(SUBJECTS as readonly string[]).includes(row.subject)) sel.append(h('option', { value: row.subject }, `${row.subject} (목록에 없는 과목)`));
    sel.value = row.subject;
    sel.addEventListener('change', () => {
      row.subject = sel.value;
      changed();
    });
    return deco(row, i, 'subject', h('div', { class: 'adm-field adm-class-field' }, h('label', { for: id }, LABEL.subject, h('span', { class: 'adm-req' }, ' (필수)')), sel));
  }

  function daysField(row: ClassRow, i: number) {
    const boxes = DAYS.map((d, k) => {
      const id = uid('cls-day');
      const box = h('input', {
        id,
        type: 'checkbox',
        class: 'adm-check__box',
        checked: row.days.includes(d),
        value: d,
        'data-class-day': d,
        'data-focus-key': k === 0 ? `${i}-days` : undefined,
      });
      box.addEventListener('change', () => {
        row.days = box.checked ? [...row.days, d] : row.days.filter((x) => x !== d);
        changed();
      });
      return h('label', { class: 'adm-day', for: id }, box, d);
    });
    const unknown = row.days.filter((d) => !(DAYS as readonly string[]).includes(d));
    return deco(row, i, 'days', h(
      'fieldset',
      { class: 'adm-class-days' },
      h('legend', {}, LABEL.days, h('span', { class: 'adm-req' }, ' (필수)')),
      h('div', { class: 'adm-days' }, boxes),
      unknown.length
        ? h(
            'p',
            { class: 'adm-help', 'data-class-unknown-days': '' },
            `목록에 없는 요일: ${unknown.join(', ')} `,
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn adm-btn--small',
                onclick: () => {
                  row.days = row.days.filter((d) => (DAYS as readonly string[]).includes(d));
                  draw(`${i}-days`);
                  changed();
                },
              },
              '빼기',
            ),
          )
        : null,
    ));
  }

  function draw(focusKey?: string, focusOpts?: { select?: boolean }): void {
    const order = rows.map((r) => {
      const k = drawn.indexOf(r);
      return k < 0 ? null : k;
    });
    const copies = rows.map((r, k) => {
      const src = order[k] === null ? copiedFrom.get(r) : undefined;
      const at = src ? drawn.indexOf(src) : -1;
      return at < 0 ? null : at;
    });
    if (order.length !== drawn.length || order.some((o, k) => o !== k)) opts.onReorder?.(order, copies);
    drawn = [...rows];
    list.replaceChildren(
      ...rows.map((row, i) => {
        const atLimit = rows.length >= MAX_CLASSES;
        const open = isMoreOpen(row, i);
        const moreBodyId = uid('cls-more');

        const endPick = endTimePicker({
          value: row.end_time,
          startTime: () => row.start_time,
          label: LABEL.end_time,
          focusKey: `${i}-end_time`,
          onChange: (next) => {
            row.end_time = next;
            syncMoreLabel();
            changed();
          },
        });

        const startPick = startTimePicker({
          value: row.start_time,
          label: LABEL.start_time,
          required: true,
          focusKey: `${i}-start_time`,
          onChange: (next) => {
            row.start_time = next;
            endPick.syncStart();
            changed();
          },
        });

        const gradePick = gradePicker({
          value: row.grade,
          label: LABEL.grade,
          required: true,
          focusKey: `${i}-grade`,
          onChange: (next) => {
            row.grade = next;
            changed();
          },
        });

        deco(row, i, 'grade', gradePick.el);
        deco(row, i, 'start_time', startPick.el);
        deco(row, i, 'end_time', endPick.el);
        const moreBody = h(
          'div',
          { id: moreBodyId, class: 'adm-class__more-body', hidden: !open, 'data-class-more-body': '' },
          endPick.el,
          input(row, i, 'start_date'),
          input(row, i, 'desc', { maxlength: 60, enterkeyhint: 'done' }),
        );
        const moreText = h('span', { class: 'adm-class__more-text' });
        const moreBtn = h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-btn--small adm-class__more-btn',
            'aria-expanded': String(open),
            'aria-controls': moreBodyId,
            'data-class-more': '',
          },
          moreText,
        );

        function syncMoreLabel() {
          const curOpen = moreOpen.get(row) === true;
          moreBtn.setAttribute('aria-expanded', String(curOpen));
          moreBody.hidden = !curOpen;
          moreText.textContent = curOpen ? '더 넣기 접기' : `더 넣기 (${optionalClassSummary(row)})`;
        }
        syncMoreLabel();

        moreBtn.addEventListener('click', () => {
          moreOpen.set(row, !(moreOpen.get(row) === true));
          syncMoreLabel();
        });

        // 개강일 · 한 줄 설명 입력 시 접기 단추 요약도 최신으로 유지
        for (const optInput of moreBody.querySelectorAll<HTMLInputElement>('[data-class-field="start_date"], [data-class-field="desc"]')) {
          optInput.addEventListener('input', syncMoreLabel);
        }

        const tool = (label: string, name: string, onClick: () => void, off: boolean) =>
          h('button', { type: 'button', class: 'adm-btn adm-btn--small', [`data-class-${name}`]: '', disabled: off, onclick: onClick }, label);

        return h(
          'li',
          { class: 'adm-class', 'data-class-row': String(i + 1) },
          h(
            'fieldset',
            { class: 'adm-class__set' },
            h('legend', {}, `반 ${i + 1}`),
            h(
              'div',
              { class: 'adm-class__grid' },
              input(row, i, 'name', { maxlength: 40, enterkeyhint: 'next' }),
              subjectField(row, i),
              gradePick.el,
              daysField(row, i),
              startPick.el,
            ),
            h('div', { class: 'adm-class__more' }, moreBtn, moreBody),
            h(
              'div',
              { class: 'adm-class__tools', role: 'group', 'aria-label': `반 ${i + 1} 복사 · 순서 · 빼기` },
              tool(
                '이 반 복사해 하나 더',
                'copy',
                () => {
                  const res = duplicateClassAt(rows, i, MAX_CLASSES);
                  if (!res) {
                    syncStatus();
                    return;
                  }
                  copiedFrom.set(res.rows[res.insertedAt], rows[i]);
                  rows = res.rows;
                  statusMessage = copiedText(i + 1, res.insertedAt + 1);
                  draw(`${res.insertedAt}-name`, { select: true });
                  changed();
                },
                atLimit,
              ),
              tool(
                '위로',
                'up',
                () => {
                  statusMessage = '';
                  rows = moveClass(rows, i, -1);
                  draw(`${i - 1}-up`);
                  changed();
                },
                i === 0,
              ),
              tool(
                '아래로',
                'down',
                () => {
                  statusMessage = '';
                  rows = moveClass(rows, i, 1);
                  draw(`${i + 1}-down`);
                  changed();
                },
                i === rows.length - 1,
              ),
              tool(
                '빼기',
                'drop',
                () => {
                  statusMessage = '';
                  rows = rows.filter((_, k) => k !== i);
                  draw(rows.length ? `${Math.min(i, rows.length - 1)}-name` : 'add');
                  changed();
                },
                false,
              ),
            ),
          ),
        );
      }),
    );
    // 순서 버튼은 옮긴 뒤에도 같은 버튼(옮겨 간 반의 같은 버튼)에 초점을 둔다.
    for (const b of list.querySelectorAll<HTMLButtonElement>('[data-class-up], [data-class-down]')) {
      const li = b.closest('[data-class-row]') as HTMLElement;
      b.dataset.focusKey = `${Number(li.dataset.classRow) - 1}-${b.hasAttribute('data-class-up') ? 'up' : 'down'}`;
    }
    addBtn.disabled = rows.length >= MAX_CLASSES;
    syncStatus();
    if (focusKey === 'add') addBtn.focus();
    else if (focusKey) {
      const target = list.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`);
      const elToFocus = target && !(target as HTMLButtonElement).disabled ? target : list.querySelector<HTMLElement>(`[data-focus-key="${focusKey.split('-')[0]}-name"]`);
      elToFocus?.focus();
      if (focusOpts?.select && elToFocus instanceof HTMLInputElement) elToFocus.select();
    }
    drawProblems();
  }

  /** 칸 바로 아래 글 자리: 칸을 감싼 묶음(글자 칸 · 과목 · 학년 · 요일 · 시각) */
  const wrapOf = (target: HTMLElement) => target.closest<HTMLElement>('.adm-class-field, .adm-class-pick, .adm-class-days') ?? target.parentElement;

  /**
   * 걸린 칸마다 바로 아래에 그 칸의 글(다른 입력 화면과 같은 방식 — ../field-error.ts, PR #149 후속).
   * 칸 이름 + 까닭(problemLine 의 "n번째 반 · " 뺀 것). 여러 반이면 걸린 칸마다. 고치면(다시 그릴 때) 바로 사라진다.
   * 단추로 고르는 칸(학년 · 시각)은 초점 받는 단추에도 aria-describedby 로 잇는다 — 저장 때 첫 칸 초점이 그 글을 읽는다.
   */
  function drawFieldErrors(c: TemplateCheck): void {
    for (const old of list.querySelectorAll('[data-class-error]')) old.remove();
    for (const x of list.querySelectorAll<HTMLElement>('[data-class-invalid]')) {
      const keep = (x.getAttribute('aria-describedby') ?? '').split(/\s+/).filter((id) => id && !id.startsWith('adm-clserr-'));
      if (keep.length) x.setAttribute('aria-describedby', keep.join(' '));
      else x.removeAttribute('aria-describedby');
      x.removeAttribute('aria-invalid');
      x.removeAttribute('data-class-invalid');
    }
    if (!shown || c.kind !== 'class_open' || c.ok) return;
    const byField = new Map<string, string[]>();
    for (const p of c.problems) {
      if (!p.row || !p.field) continue;
      const key = CLASS_FIELDS.find((f) => f.label === p.field)?.key;
      if (!key) continue;
      const at = `${p.row - 1}-${key}`;
      byField.set(at, [...(byField.get(at) ?? []), `${p.field}: ${p.message}`]);
    }
    for (const [at, lines] of byField) {
      const target = list.querySelector<HTMLElement>(`[data-focus-key="${at}"]`);
      const wrap = target ? wrapOf(target) : null;
      if (!target || !wrap) continue;
      const err = h('p', { class: 'adm-field__error', id: uid('clserr'), 'data-class-error': '' }, lines.join(' '));
      wrap.append(err);
      const linked = new Set<HTMLElement>([target, ...wrap.querySelectorAll<HTMLElement>('input, select, textarea')]);
      for (const x of linked) {
        x.setAttribute('data-class-invalid', '');
        x.setAttribute('aria-describedby', [...(x.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean), err.id].join(' '));
        if (x.matches('input, select, textarea')) x.setAttribute('aria-invalid', 'true');
      }
    }
  }

  function drawProblems(): void {
    const c = validateClassOpen(classData(rows));
    drawFieldErrors(c);
    if (!shown || c.kind !== 'class_open' || c.ok) {
      problems.replaceChildren();
      problems.removeAttribute('data-state');
      return;
    }
    problems.dataset.state = 'bad';
    problems.replaceChildren(
      h('p', { class: 'adm-class-problems__t' }, `반 목록에서 맞지 않는 곳 ${c.problems.length}건 — 고치기 전에는 확인 요청 · 공개할 수 없습니다(임시저장은 됩니다).`),
      h('ul', {}, c.problems.map((p) => h('li', { 'data-class-problem': '' }, problemLine(p)))),
    );
  }

  draw();

  return {
    el,
    data: () => classData(rows),
    check: () => validateClassOpen(classData(rows)),
    reveal() {
      shown = true;
      drawProblems();
      const c = validateClassOpen(classData(rows));
      if (c.kind !== 'class_open' || c.ok) return null;
      const first = c.problems[0];
      if (!first.row) return rows.length ? null : addBtn;
      const key = (CLASS_FIELDS.find((f) => f.label === first.field)?.key ?? 'name') as keyof ClassRow;
      if (OPTIONAL_KEYS.has(key)) {
        const targetRow = rows[first.row - 1];
        if (targetRow && moreOpen.get(targetRow) !== true) {
          moreOpen.set(targetRow, true);
          draw();
        }
      }
      return list.querySelector<HTMLElement>(`[data-focus-key="${first.row - 1}-${key}"]`) ?? problems;
    },
    focusField(index, key) {
      const row = rows[index];
      if (!row) return null;
      if (OPTIONAL_KEYS.has(key) && moreOpen.get(row) !== true) {
        moreOpen.set(row, true);
        draw();
      }
      const target = list.querySelector<HTMLElement>(`[data-focus-key="${index}-${key}"]`);
      target?.focus();
      return target;
    },
  };
}
