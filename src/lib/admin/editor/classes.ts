/**
 * 글쓰기 — 학급개설안내(class_open) 틀의 반 목록 입력(설계안 5-2, 시안 post-tools class-open).
 * 자료 모양 · 검증은 src/lib/post-template.ts 한 곳(CLASS_FIELDS · validateClassOpen)을 따른다. 이 파일은 입력 칸만 만든다.
 *
 * - 반마다 묶음(반 이름 · 과목 · 대상 학년 · 요일 · 시작/끝 시간 · 개강일 · 한 줄 설명) + [위로] [아래로] [빼기], 맨 아래 [반 더하기].
 * - 360px 에서도 쓰도록 칸을 세로로 쌓는다(넓은 화면은 두 칸씩).
 * - 넣은 글자를 고쳐 쓰지 않는다(앞뒤 빈칸만 뺀다). 형식이 틀리면 묶음 아래 "맞지 않는 곳" 목록에 보인다.
 * - 다른 도구가 넣은 자료에 목록 밖 요일 · 과목이 있으면 지우지 않고 그대로 두고 알린다(빼기 버튼으로 뺀다).
 * data-class-panel · data-class-row · data-class-field="name" … · data-class-add · data-class-up/down/drop · data-class-problems 로 시험한다.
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

export function emptyClass(): ClassRow {
  return { name: '', subject: '', grade: '', days: [], start_time: '', end_time: '', start_date: '', desc: '' };
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');

/** 저장된 자료(모양이 틀려도) → 입력 칸 값. 글자가 아닌 값은 빈 칸, 요일은 글자만 남긴다. */
export function classesFrom(data: unknown): ClassRow[] {
  const list = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>).classes : null;
  if (!Array.isArray(list)) return [];
  return list.map((raw) => {
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    return {
      name: s(r.name),
      subject: s(r.subject),
      grade: s(r.grade),
      days: Array.isArray(r.days) ? r.days.filter((d): d is string => typeof d === 'string') : [],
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

export interface ClassPanel {
  el: HTMLElement;
  data(): ClassOpenData;
  check(): TemplateCheck;
  /** 맞지 않는 곳 목록을 지금 보인다(저장 버튼을 눌렀을 때). 첫 문제 칸에 초점을 줄 요소를 돌려준다. */
  reveal(): HTMLElement | null;
  setDisabled(disabled: boolean): void;
}

const LABEL = Object.fromEntries(CLASS_FIELDS.map((f) => [f.key, f.label])) as Record<keyof ClassRow, string>;

/**
 * pickTime: 시작 · 끝 시간을 고르는 칸(type=time, 값은 17:30 형식)으로 그린다 — 글 만들기 화면(screens/write.ts).
 * 글쓰기 화면은 지금처럼 글자 칸(다른 도구가 넣은 틀린 값도 그대로 보이고 고칠 수 있게).
 */
export function classPanel(opts: { initial: unknown; onChange: () => void; pickTime?: boolean }): ClassPanel {
  let rows: ClassRow[] = classesFrom(opts.initial);
  if (!rows.length) rows = [emptyClass()];
  /** 처음 연 새 글에서 "비어 있습니다"를 바로 늘어놓지 않는다. 고치거나 저장을 누른 뒤부터 보인다. */
  let shown = opts.initial !== null && opts.initial !== undefined;
  let disabled = false;

  const list = h('ol', { class: 'adm-classes', 'data-class-list': '' });
  const problems = h('div', { class: 'adm-class-problems', 'aria-live': 'polite', 'data-class-problems': '' });
  const addBtn = h('button', { type: 'button', class: 'adm-btn', 'data-class-add': '' }, '반 더하기');
  const el = h(
    'fieldset',
    { class: 'adm-fieldset adm-class-panel', 'data-class-panel': '' },
    h('legend', {}, '개설 반'),
    h('p', { class: 'adm-help' }, `반마다 한 묶음입니다. 방문자 화면에서 휴대폰은 반마다 카드, 넓은 화면은 표로 보입니다. ${MAX_CLASSES}개까지.`),
    list,
    addBtn,
    problems,
  );

  const changed = () => {
    shown = true;
    drawProblems();
    opts.onChange();
  };

  addBtn.addEventListener('click', () => {
    if (rows.length >= MAX_CLASSES) return;
    rows.push(emptyClass());
    draw(`${rows.length - 1}-name`);
    changed();
  });

  function input(row: ClassRow, i: number, key: 'name' | 'grade' | 'start_time' | 'end_time' | 'start_date' | 'desc', extra: Record<string, string | number> = {}) {
    const id = uid(`cls-${key}`);
    const el = h('input', {
      id,
      class: 'adm-input',
      type: key === 'start_date' ? 'date' : opts.pickTime && (key === 'start_time' || key === 'end_time') ? 'time' : 'text',
      value: row[key],
      'data-class-field': key,
      'data-focus-key': `${i}-${key}`,
      ...extra,
    });
    el.addEventListener('input', () => {
      row[key] = el.value;
      changed();
    });
    const help = CLASS_FIELDS.find((f) => f.key === key);
    return h(
      'div',
      { class: `adm-field adm-class-field adm-class-field--${key}` },
      h('label', { for: id }, LABEL[key], help?.required ? h('span', { class: 'adm-req' }, ' (필수)') : null),
      el,
    );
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
    return h('div', { class: 'adm-field adm-class-field' }, h('label', { for: id }, LABEL.subject, h('span', { class: 'adm-req' }, ' (필수)')), sel);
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
    return h(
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
    );
  }

  function draw(focusKey?: string): void {
    list.replaceChildren(
      ...rows.map((row, i) => {
        const tool = (label: string, name: string, onClick: () => void, off: boolean) =>
          h('button', { type: 'button', class: 'adm-btn adm-btn--small', [`data-class-${name}`]: '', disabled: off || disabled, onclick: onClick }, label);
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
              input(row, i, 'grade', { placeholder: '초5', autocomplete: 'off', enterkeyhint: 'next' }),
              daysField(row, i),
              h(
                'div',
                { class: 'adm-class__times' },
                input(row, i, 'start_time', { placeholder: '16:00', autocomplete: 'off', maxlength: 5, enterkeyhint: 'next' }),
                input(row, i, 'end_time', { placeholder: '17:30', autocomplete: 'off', maxlength: 5, enterkeyhint: 'next' }),
              ),
              input(row, i, 'start_date'),
              input(row, i, 'desc', { maxlength: 60, enterkeyhint: 'done' }),
            ),
            h(
              'p',
              { class: 'adm-help' },
              opts.pickTime ? '학년은 초5 · 중1 형식(범위는 초5~초6)으로 씁니다.' : '학년은 초5 · 중1 형식(범위는 초5~초6), 시간은 17:30 형식(24시간)으로 씁니다.',
            ),
            h(
              'div',
              { class: 'adm-class__tools', role: 'group', 'aria-label': `반 ${i + 1} 순서 · 빼기` },
              tool('위로', 'up', () => {
                rows = moveClass(rows, i, -1);
                draw(`${i - 1}-up`);
                changed();
              }, i === 0),
              tool('아래로', 'down', () => {
                rows = moveClass(rows, i, 1);
                draw(`${i + 1}-down`);
                changed();
              }, i === rows.length - 1),
              tool('빼기', 'drop', () => {
                rows = rows.filter((_, k) => k !== i);
                draw(rows.length ? `${Math.min(i, rows.length - 1)}-name` : 'add');
                changed();
              }, false),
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
    addBtn.disabled = disabled || rows.length >= MAX_CLASSES;
    if (focusKey === 'add') addBtn.focus();
    else if (focusKey) {
      const target = list.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`);
      (target && !(target as HTMLButtonElement).disabled ? target : list.querySelector<HTMLElement>(`[data-focus-key="${focusKey.split('-')[0]}-name"]`))?.focus();
    }
    drawProblems();
  }

  function drawProblems(): void {
    const c = validateClassOpen(classData(rows));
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
      const key = CLASS_FIELDS.find((f) => f.label === first.field)?.key ?? 'name';
      return list.querySelector<HTMLElement>(`[data-focus-key="${first.row - 1}-${key}"]`) ?? problems;
    },
    setDisabled(v: boolean) {
      disabled = v;
      for (const x of el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button')) x.disabled = v;
    },
  };
}
