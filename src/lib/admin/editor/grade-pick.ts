/**
 * 학급개설안내 — 대상 학년 단추 고르기(계획서 Rw7Kp3Nx9Bq2Lt5 1-3 A3).
 *
 * - 자주 쓰는 학년(초5 · 초6 · 중1 · 중2 · 중3 · 고1)을 단추로 두고, 초1~초4 · 고2~고3 은 [다른 학년]으로 접는다.
 * - 하나 누르면 단일 학년(중1), 둘 누르면 범위(중1~중2, 낮은 학년~높은 학년 순서로 자동 정렬), 다시 누르면 해제.
 * - [직접 입력] 또는 기존 저장 글의 목록 밖 값(예: "5학년")은 글자 칸으로 그대로 보이고 고칠 수 있어
 *   post-template.ts validateClassOpen 이 허용하는 모든 값 및 오류 표시와 100% 호환된다.
 * data-grade-pick · data-grade-btn="중1" · data-grade-more · data-grade-custom-toggle · data-class-field="grade" 로 시험한다.
 */
import { h, uid } from '../dom.ts';
import { formatTargetGrades, normalizeTargetGrades, type EventTargetGrade } from '../../post-event.ts';

export const MAIN_GRADES = ['초5', '초6', '중1', '중2', '중3', '고1'] as const;
export const EXTRA_GRADES = ['초1', '초2', '초3', '초4', '고2', '고3'] as const;
export const ALL_GRADES = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3'] as const;

export type GradeCode = (typeof ALL_GRADES)[number];

const ORDER_MAP: Readonly<Record<string, number>> = Object.fromEntries(ALL_GRADES.map((g, idx) => [g, idx]));

/** 학년 순서(초1=0 … 고3=11). 목록에 없는 학년이면 -1. */
export function gradeOrder(g: string): number {
  return Object.prototype.hasOwnProperty.call(ORDER_MAP, g) ? ORDER_MAP[g] : -1;
}

export function isSingleGrade(g: string): g is GradeCode {
  return gradeOrder(g) >= 0;
}

export type ParsedGrade =
  | { kind: 'empty'; selected: [] }
  | { kind: 'single'; selected: [GradeCode] }
  | { kind: 'range'; selected: [GradeCode, GradeCode] }
  | { kind: 'custom'; selected: []; raw: string };

/** 저장된 학년 문자열을 단추 상태로 해석한다. validateClassOpen 규칙과 동일. */
export function parseGrade(value: string): ParsedGrade {
  const trimmed = value.trim();
  if (!trimmed) return { kind: 'empty', selected: [] };
  if (isSingleGrade(trimmed)) return { kind: 'single', selected: [trimmed] };
  const parts = trimmed.split('~');
  if (parts.length === 2 && isSingleGrade(parts[0]) && isSingleGrade(parts[1]) && gradeOrder(parts[0]) < gradeOrder(parts[1])) {
    return { kind: 'range', selected: [parts[0], parts[1]] };
  }
  return { kind: 'custom', selected: [], raw: value };
}

/** 초1~초4 또는 고2~고3 이 선택되어 있어 [다른 학년]을 펼쳐야 하는지. */
export function needsExtraGrades(parsed: ParsedGrade): boolean {
  return parsed.selected.some((g) => (EXTRA_GRADES as readonly string[]).includes(g));
}

/** 범위 선택(예: 초5~중1)에서 양 끝 사이(초6)에 있는지. */
export function isBetweenGrades(grade: GradeCode, parsed: ParsedGrade): boolean {
  if (parsed.kind !== 'range') return false;
  const o = gradeOrder(grade);
  return o > gradeOrder(parsed.selected[0]) && o < gradeOrder(parsed.selected[1]);
}

/**
 * 학년 단추를 눌렀을 때 다음 학년 값.
 * - 비어 있거나 형식 밖 값: 누른 학년 단일
 * - 단일 학년: 같은 단추면 해제(''), 다른 단추면 낮은 학년~높은 학년 범위
 * - 범위: 양 끝 중 하나를 누르면 해제해 남은 쪽 단일, 다른 학년을 누르면 그 학년 단일로 새로 고름
 */
export function toggleGrade(current: string, clicked: GradeCode): string {
  const parsed = parseGrade(current);
  if (parsed.kind === 'empty' || parsed.kind === 'custom') return clicked;
  if (parsed.kind === 'single') {
    const [a] = parsed.selected;
    if (clicked === a) return '';
    return gradeOrder(a) < gradeOrder(clicked) ? `${a}~${clicked}` : `${clicked}~${a}`;
  }
  const [a, b] = parsed.selected;
  if (clicked === a) return b;
  if (clicked === b) return a;
  return clicked;
}

export interface GradePicker {
  el: HTMLElement;
}

export function gradePicker(opts: {
  value: string;
  label: string;
  required?: boolean;
  focusKey?: string;
  onChange: (next: string) => void;
}): GradePicker {
  let value = opts.value;
  const initParsed = parseGrade(value);
  let extraOpen = needsExtraGrades(initParsed);
  let customOpen = initParsed.kind === 'custom';

  const valBadge = h('span', { class: 'adm-pick__val', 'data-grade-value': '' });
  const mainWrap = h('div', { class: 'adm-chips adm-pick__chips', role: 'group', 'aria-label': '자주 쓰는 학년' });
  const extraId = uid('grade-extra');
  const extraWrap = h('div', { id: extraId, class: 'adm-chips adm-pick__extra', role: 'group', 'aria-label': '다른 학년', 'data-grade-extra': '' });
  const customId = uid('grade-custom');
  const customInputId = uid('cls-grade');
  const customInput = h('input', {
    id: customInputId,
    type: 'text',
    class: 'adm-input',
    value,
    placeholder: '초5 또는 중1~중2',
    autocomplete: 'off',
    enterkeyhint: 'next',
    'data-class-field': 'grade',
  });
  const customWrap = h(
    'div',
    { id: customId, class: 'adm-pick__custom', 'data-grade-custom': '' },
    h('label', { class: 'sr-only', for: customInputId }, `${opts.label} 직접 입력`),
    customInput,
  );

  const moreBtn = h(
    'button',
    {
      type: 'button',
      class: 'adm-chip adm-pick__toggle',
      'aria-controls': extraId,
      'aria-expanded': String(extraOpen),
      'data-grade-more': '',
    },
    '다른 학년',
  );
  const customBtn = h(
    'button',
    {
      type: 'button',
      class: 'adm-chip adm-pick__toggle',
      'aria-controls': customId,
      'aria-expanded': String(customOpen),
      'data-grade-custom-toggle': '',
    },
    '직접 입력',
  );

  const gradeButtons = new Map<GradeCode, HTMLButtonElement>();
  const makeBtn = (g: GradeCode, isFirst = false): HTMLButtonElement => {
    const b = h(
      'button',
      {
        type: 'button',
        class: 'adm-chip adm-pick__chip',
        'aria-pressed': 'false',
        'data-grade-btn': g,
        'data-focus-key': isFirst ? opts.focusKey : undefined,
      },
      g,
    );
    b.addEventListener('click', () => {
      value = toggleGrade(value, g);
      customInput.value = value;
      sync();
      opts.onChange(value);
    });
    gradeButtons.set(g, b);
    return b;
  };

  mainWrap.append(...MAIN_GRADES.map((g, idx) => makeBtn(g, idx === 0)), moreBtn, customBtn);
  extraWrap.append(...EXTRA_GRADES.map((g) => makeBtn(g)));

  moreBtn.addEventListener('click', () => {
    extraOpen = !extraOpen;
    sync();
  });

  customBtn.addEventListener('click', () => {
    customOpen = !customOpen;
    sync();
    if (customOpen) customInput.focus();
  });

  customInput.addEventListener('input', () => {
    value = customInput.value;
    const p = parseGrade(value);
    if (needsExtraGrades(p)) extraOpen = true;
    sync();
    opts.onChange(value);
  });

  function sync(): void {
    const parsed = parseGrade(value);
    const trimmed = value.trim();
    valBadge.textContent = trimmed ? trimmed : '';
    valBadge.hidden = !trimmed;

    for (const [g, btn] of gradeButtons) {
      const active = (parsed.selected as readonly string[]).includes(g);
      btn.setAttribute('aria-pressed', String(active));
      if (isBetweenGrades(g, parsed)) btn.dataset.gradeBetween = 'true';
      else delete btn.dataset.gradeBetween;
    }

    moreBtn.setAttribute('aria-expanded', String(extraOpen));
    extraWrap.hidden = !extraOpen;

    customBtn.setAttribute('aria-expanded', String(customOpen));
    customWrap.hidden = !customOpen;

    // 직접 입력이 열려 있으면 문제 안내(reveal)가 글자 칸으로, 닫혀 있으면 첫 학년 단추로 초점을 보낸다.
    if (opts.focusKey) {
      const firstBtn = gradeButtons.get(MAIN_GRADES[0]);
      if (customOpen) {
        customInput.dataset.focusKey = opts.focusKey;
        firstBtn?.removeAttribute('data-focus-key');
      } else {
        customInput.removeAttribute('data-focus-key');
        if (firstBtn) firstBtn.dataset.focusKey = opts.focusKey;
      }
    }
  }

  sync();

  const el = h(
    'fieldset',
    { class: 'adm-class-pick adm-class-grade', 'data-grade-pick': '' },
    h('legend', {}, opts.label, opts.required ? h('span', { class: 'adm-req' }, ' (필수)') : null, valBadge),
    mainWrap,
    extraWrap,
    customWrap,
  );

  return { el };
}

/**
 * 대상 글자에서 구체 학년(초1~고3 · 범위 초5~중1)과 덧붙이는 말을 분리한다(메모 채우기 · 자료로 만들기 공용).
 * 구체 학년이 없으면 grades=[], rest=원문 그대로. 예: "초5~중1 학부모" → { grades: ['초5','초6','중1'], rest: '학부모' }.
 * "예비 중1"처럼 예비 문맥이 붙은 학년은 의미 변형을 막기 위해 분리하지 않고 원문 그대로 둔다.
 */
export function extractTargetGrades(raw: string): { grades: EventTargetGrade[]; rest: string } {
  const src = raw.trim();
  if (!src) return { grades: [], rest: '' };
  const found = new Set<EventTargetGrade>();
  const kept: string[] = [];
  // "예비 중1" · "예비 초5~중1" 문맥은 분리하지 않고 보호한다
  let rest = src.replace(/예비\s*[초중고][1-6](?:\s*[~–-]\s*(?:[초중고])?[1-6])?/g, (m) => {
    const idx = kept.push(m) - 1;
    return `\uE000${idx}\uE001`;
  });
  // 범위: 초5~중1, 초5-중1, 초5–중1
  rest = rest.replace(/([초중고][1-6])\s*[~–-]\s*([초중고][1-6])/g, (m, a: string, b: string) => {
    const oa = gradeOrder(a);
    const ob = gradeOrder(b);
    if (oa < 0 || ob < 0) return m;
    const [lo, hi] = oa <= ob ? [oa, ob] : [ob, oa];
    for (let i = lo; i <= hi; i++) found.add(ALL_GRADES[i]);
    return ' ';
  });
  // 축약 범위: 중1~2, 초5~6
  rest = rest.replace(/([초중고])([1-6])\s*[~–-]\s*([1-6])/g, (m, level: string, a: string, b: string) => {
    const oa = gradeOrder(`${level}${a}`);
    const ob = gradeOrder(`${level}${b}`);
    if (oa < 0 || ob < 0) return m;
    const [lo, hi] = oa <= ob ? [oa, ob] : [ob, oa];
    for (let i = lo; i <= hi; i++) found.add(ALL_GRADES[i]);
    return ' ';
  });
  // 단일 학년: 초5, 중1 등
  rest = rest.replace(/[초중고][1-6]/g, (m) => {
    if (isSingleGrade(m)) {
      found.add(m);
      return ' ';
    }
    return m;
  });
  rest = rest.replace(/\uE000(\d+)\uE001/g, (_, i: string) => kept[Number(i)] ?? '');
  if (found.size === 0) return { grades: [], rest: src };
  const cleaned = rest
    .replace(/^[\s,·/]+|[\s,·/]+$/g, '')
    .replace(/\s*[,·/]\s*[,·/]\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
  return { grades: normalizeTargetGrades([...found]), rest: cleaned };
}

/**
 * 메모 · 자료 글에 "재원생"이라는 말이 있는지. 재원생 대상 체크를 켜는 데는 쓰지 않는다 — 부정문("재원생 대상이 아닙니다") ·
 * 섞인 글("재원생 및 일반 학부모")을 글자로 가를 수 없으므로 채우기는 체크를 끈 채 두고, 체크 옆에 알림만 보여 관리자가 고른다
 * (PR #250 재채점 막음 #3, 총괄 결정 2026-12-18).
 */
export function mentionsEnrolled(raw: string): boolean {
  return /재원생/.test(raw);
}

/** 설명회·간담회·행사 기본 노출 학년(초1~고1, 예약 양식 GRADE_OPTIONS 와 일치) · 접히는 학년(고2~고3) */
export const EVENT_MAIN_GRADES = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1'] as const;
export const EVENT_EXTRA_GRADES = ['고2', '고3'] as const;

/**
 * 설명회·간담회·행사 — 대상 학년 여러 개 단추 고르기(초1~고3, 비면 제한 없음).
 * 초1~고1을 기본 단추로 바로 두고 고2~고3은 [다른 학년]으로 접는다. 여러 학년을 자유롭게 켜고 끈다.
 */
export function targetGradesPicker(opts: {
  value: readonly EventTargetGrade[];
  label: string;
  help?: string;
  fieldKey?: string;
  disabled?: boolean;
  onChange: (next: EventTargetGrade[]) => void;
}): GradePicker {
  let selected: EventTargetGrade[] = normalizeTargetGrades(opts.value);
  let extraOpen = selected.some((g) => (EVENT_EXTRA_GRADES as readonly string[]).includes(g));

  const valBadge = h('span', { class: 'adm-pick__val', 'data-target-grades-value': '' });
  const mainWrap = h('div', { class: 'adm-chips adm-pick__chips', role: 'group', 'aria-label': '대상 학년' });
  const extraId = uid('ev-grade-extra');
  const extraWrap = h('div', { id: extraId, class: 'adm-chips adm-pick__extra', role: 'group', 'aria-label': '다른 학년', 'data-grade-extra': '' });
  const moreBtn = h(
    'button',
    {
      type: 'button',
      class: 'adm-chip adm-pick__toggle',
      'aria-controls': extraId,
      'aria-expanded': String(extraOpen),
      'data-grade-more': '',
      disabled: opts.disabled ? true : undefined,
    },
    '다른 학년',
  );

  const buttons = new Map<GradeCode, HTMLButtonElement>();
  const makeBtn = (g: GradeCode): HTMLButtonElement => {
    const b = h(
      'button',
      {
        type: 'button',
        class: 'adm-chip adm-pick__chip',
        'aria-pressed': 'false',
        'data-grade-btn': g,
        disabled: opts.disabled ? true : undefined,
      },
      g,
    );
    b.addEventListener('click', () => {
      if (opts.disabled) return;
      const next = selected.includes(g) ? selected.filter((x) => x !== g) : normalizeTargetGrades([...selected, g]);
      selected = next;
      sync();
      opts.onChange(selected);
    });
    buttons.set(g, b);
    return b;
  };

  mainWrap.append(...EVENT_MAIN_GRADES.map((g) => makeBtn(g)), moreBtn);
  extraWrap.append(...EVENT_EXTRA_GRADES.map((g) => makeBtn(g)));
  moreBtn.addEventListener('click', () => {
    extraOpen = !extraOpen;
    sync();
  });

  function sync(): void {
    const label = formatTargetGrades(selected);
    valBadge.textContent = label;
    valBadge.hidden = !label;
    for (const [g, btn] of buttons) btn.setAttribute('aria-pressed', String(selected.includes(g)));
    moreBtn.setAttribute('aria-expanded', String(extraOpen));
    extraWrap.hidden = !extraOpen;
  }

  sync();

  const el = h(
    'fieldset',
    { class: 'adm-class-pick adm-class-grade', 'data-target-grades-pick': '', 'data-field': opts.fieldKey },
    h('legend', {}, opts.label, valBadge),
    mainWrap,
    extraWrap,
    opts.help ? h('p', { class: 'adm-help' }, opts.help) : null,
  );
  return { el };
}
