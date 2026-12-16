/**
 * 수업 살펴보기 [참고] 자료(template_data.concept)를 글 만들기 화면에서 지키고 확인받는 조각(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 5-1 · 5-4, P5).
 *
 * - 지키기: 주요 정보 칸 조각(story-fields.ts)은 아는 칸(lesson · subject · grade · activities)만 돌려주고, 저장 손질(factsSaveData)도
 *   그 칸에서 다시 만든다. 그대로면 AI 가 쓴 [참고]가 칸을 한 번 고치거나 저장할 때 사라진다 → keepConcept · withConcept 로 다시 붙인다.
 * - 확인받기: AI 가 쓴 [참고](ai: true)는 선생님이 읽고 "읽었고 맞습니다"를 눌러야 checked_by_teacher: true 가 된다.
 *   확인 전에는 확인 요청 · 공개가 막힌다(../template-gate.ts conceptGate). 방문자 그리기도 확인 전 AI [참고]는 그리지 않는다(../../post-concept.ts conceptShown).
 *   미리보기는 확인 전에도 [참고]를 보여야 읽고 확인할 수 있다 → previewConcept 가 미리보기 자료에만 확인 표시를 붙인다(저장하지 않음).
 * - [참고 빼기]: concept 열쇠를 지운다(본문 · 칸은 그대로).
 * data-concept-check · data-concept-ok · data-concept-drop · data-concept-state 로 시험한다(__tests__/look-concept.test.ts, write-concept.e2e.mjs).
 */
import { validateConcept, type ConceptData } from '../../post-concept.ts';
import { h, uid } from '../dom.ts';

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null);

/** 화면 글자(말투 기준 docs/19 — 합니다체) */
export const LOOK_CONCEPT_TEXT = {
  title: 'AI 가 쓴 [참고]',
  pending: 'AI 가 쓴 개념 설명입니다. 수업 내용 · 교과서와 맞는지 읽고 확인해 주세요. 확인하기 전에는 확인 요청 · 공개가 되지 않습니다.',
  checked: '읽고 확인한 [참고]입니다. 글을 고치면 다시 확인해 주세요.',
  ok: '읽었고 맞습니다',
  drop: '[참고] 빼기',
  dropAsk: 'AI 가 쓴 [참고]를 이 글에서 뺄까요? 본문은 그대로입니다.',
  dropped: '[참고]를 뺐습니다.',
  where: '미리보기 글 끝의 [참고] 상자를 읽어 보세요.',
  /** 주요 정보 본문 칸 도움말(손으로 쓰는 사람 — #170 권고 2) */
  bodyHelp: '본문에 "## [참고] 제목" 소제목으로 쓴 부분은 방문자 화면에서 글 끝 [참고] 상자로 옮겨집니다.',
} as const;

/** 틀 자료의 [참고](모양이 맞을 때만) */
export function conceptOf(templateData: unknown): ConceptData | null {
  return validateConcept(rec(templateData)?.concept);
}

/** 확인을 기다리는 AI [참고]인가 */
export const conceptWaiting = (c: ConceptData | null): boolean => c !== null && c.ai === true && c.checked_by_teacher !== true;

/**
 * 칸 조각이 돌려준 새 자료(next)에 앞 자료(prev)의 [참고]를 다시 붙인다. 앞 자료에 없으면 next 그대로.
 * 모양이 틀린 [참고]도 버리지 않고 옮긴다(검사 · 방문자 그리기가 알아서 뺀다 — 화면이 자료를 지우지 않게).
 */
export function keepConcept(next: unknown, prev: unknown): unknown {
  const p = rec(prev);
  if (!p || p.concept === undefined) return next;
  const n = rec(next);
  if (n === null && next !== null && next !== undefined) return next;
  return { ...(n ?? {}), concept: p.concept };
}

/** 저장 손질을 거친 자료(saved — 아는 칸만)에 화면 자료(raw)의 [참고]를 붙인다. saved 가 null(넣은 값 없음 · 걸림)이면 그대로 null */
export function withConcept<T extends Rec | null>(saved: T, raw: unknown): T {
  if (!saved) return saved;
  const c = rec(raw)?.concept;
  return c === undefined ? saved : ({ ...saved, concept: c } as T);
}

/** 확인 표시를 바꾼 자료(확인 · 풀기). [참고]가 없으면 그대로 */
export function setConceptChecked(templateData: unknown, checked: boolean): unknown {
  const r = rec(templateData);
  const c = rec(r?.concept);
  if (!r || !c) return templateData;
  const rest: Rec = { ...c };
  delete rest.checked_by_teacher;
  return { ...r, concept: checked ? { ...rest, checked_by_teacher: true } : rest };
}

/** [참고]를 뺀 자료 */
export function dropConcept(templateData: unknown): unknown {
  const r = rec(templateData);
  if (!r || r.concept === undefined) return templateData;
  const rest: Rec = { ...r };
  delete rest.concept;
  return rest;
}

/** 미리보기에만 쓰는 자료: 확인 전 AI [참고]도 그려지게 확인 표시를 붙인다(저장 · 기기 보관에는 쓰지 않는다) */
export function previewConcept<T>(templateData: T): T {
  return conceptWaiting(conceptOf(templateData)) ? (setConceptChecked(templateData, true) as T) : templateData;
}

export interface ConceptCheckBox {
  el: HTMLElement;
  /** 확인 칸(걸렸을 때 초점) */
  focusTarget(): HTMLElement;
}

/**
 * 미리보기 옆 확인 칸(AI 가 쓴 [참고]가 있을 때만 그린다 — 손으로 쓴 [참고]는 확인 칸이 없다).
 * onChange 는 바뀐 틀 자료를 받는다(확인 · 풀기 · 빼기). 빼기는 한 번 묻는다.
 */
export function conceptCheckBox(o: { templateData: unknown; onChange: (next: unknown, why: 'check' | 'drop') => void }): ConceptCheckBox | null {
  const c = conceptOf(o.templateData);
  if (!c || c.ai !== true) return null;
  const t = LOOK_CONCEPT_TEXT;
  const checked = c.checked_by_teacher === true;
  const id = uid('concept-ok');
  const headId = uid('concept-h');
  const box = h('input', { id, type: 'checkbox', class: 'adm-check__box', checked, 'data-concept-ok': '' });
  const note = h('p', { class: 'adm-help', 'data-concept-note': '' }, checked ? t.checked : t.pending);
  box.addEventListener('change', () => o.onChange(setConceptChecked(o.templateData, box.checked), 'check'));
  const drop = h(
    'button',
    {
      type: 'button',
      class: 'adm-btn adm-btn--small',
      'data-concept-drop': '',
      onclick: () => {
        if (window.confirm(t.dropAsk)) o.onChange(dropConcept(o.templateData), 'drop');
      },
    },
    t.drop,
  );
  const el = h(
    'section',
    { class: 'adm-section adm-concept-check', 'aria-labelledby': headId, 'data-concept-check': '', 'data-concept-state': checked ? 'checked' : 'waiting' },
    h('h2', { class: 'adm-h2', id: headId }, t.title, h('span', { class: 'adm-concept-check__name' }, ` — ${c.title}`)),
    note,
    checked ? null : h('p', { class: 'adm-help' }, t.where),
    h('label', { class: 'adm-check', for: id }, box, t.ok),
    h('div', { class: 'adm-card__actions' }, drop),
  );
  return { el, focusTarget: () => box };
}
