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
