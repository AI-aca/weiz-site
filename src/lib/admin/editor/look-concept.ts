/**
 * 수업 살펴보기 [참고] 자료(template_data.concept)를 글 만들기 화면에서 지키고 확인받는 조각(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 5-1 · 5-4, P5).
 *
 * - 지키기: 주요 정보 칸 조각(story-fields.ts)은 아는 칸(lesson · subject · grade · activities)만 돌려주고, 저장 손질(factsSaveData)도
 *   그 칸에서 다시 만든다. 그대로면 AI 가 쓴 [참고]가 칸을 한 번 고치거나 저장할 때 사라진다 → keepConcept · withConcept 로 다시 붙인다.
 * - 확인받기: AI 가 쓴 [참고](ai: true)는 선생님이 읽고 "읽었고 맞습니다"를 눌러야 checked_by_teacher: true 가 된다.
 *   확인 전에는 확인 요청 · 공개가 막힌다(../template-gate.ts conceptGate). 방문자 그리기도 확인 전 AI [참고]는 그리지 않는다(../../post-concept.ts conceptShown).
 *   미리보기는 확인 전에도 [참고]를 보여야 읽고 확인할 수 있다 → previewConcept 가 미리보기 자료에만 확인 표시를 붙인다(저장하지 않음).
 * - [참고] 빼기: concept 열쇠를 지운다(본문 · 칸은 그대로).
 * - [고치기](P5 PR-3 — 총괄 추가 2): 글 부분(용어 뜻 · 원리 · 생활 속 예)만 선생님이 고친다(서버 검사와 같은 길이 — 세 칸 합쳐 띄어쓰기 뺀
 *   CLASS_LOOK_LIMITS.concept 자, 생활 예 examples 개, 용어 뜻 · 원리는 비울 수 없음). 카드 글자는 고치지 않고 [카드만 빼기]만 둔다.
 *   고치거나 카드를 빼면 확인 표시를 지운다(다시 "읽었고 맞습니다").
 * data-concept-check · data-concept-ok · data-concept-drop · data-concept-state · data-concept-edit · data-concept-card-drop 으로 시험한다(__tests__/look-concept.test.ts, write-concept.e2e.mjs).
 */
import { CONCEPT_TEXT, validateConcept, type ConceptData } from '../../post-concept.ts';
import { CLASS_LOOK_LIMITS } from '../../ai-guard.ts';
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
  undoNote: '[참고]를 뺐습니다. 잘못 눌렀으면 [빼기 되돌리기]를 누르세요(다시 확인이 필요할 수 있습니다).',
  undo: '빼기 되돌리기',
  restored: '[참고]를 되돌렸습니다.',
  where: '미리보기 글 끝의 [참고] 상자를 읽어 보세요.',
  /** 주요 정보 본문 칸 도움말(손으로 쓰는 사람 — #170 권고 2) */
  bodyHelp: '본문에서 이름이 [참고]로 시작하는 소제목(예: [참고] 빛의 굴절) 아래 부분은 방문자 화면에서 글 끝 [참고] 상자로 옮겨집니다.',
  edit: '글 고치기',
  editTitle: '[참고] 글 고치기',
  editHelp: `제목 · 용어 뜻 · 원리 · 생활 속 예를 고칩니다. 제목은 ${CLASS_LOOK_LIMITS.card.title}자까지, 나머지 세 칸은 합쳐 ${CLASS_LOOK_LIMITS.concept}자까지(띄어쓰기 뺀 수). 고친 뒤에는 다시 "읽었고 맞습니다"를 눌러야 합니다.`,
  titleLabel: '[참고] 제목',
  titleHint: ` (${CLASS_LOOK_LIMITS.card.title}자까지)`,
  exampleLabel: (n: number) => `${CONCEPT_TEXT.examples} ${n}`,
  count: (n: number) => `지금 ${n}자 / ${CLASS_LOOK_LIMITS.concept}자`,
  save: '고친 글 넣기',
  cancel: '그만두기',
  edited: '고친 [참고]를 넣었습니다. 미리보기에서 읽고 다시 확인해 주세요.',
  needTitle: '[참고] 제목을 넣어 주세요.',
  titleTooLong: (n: number) => `[참고] 제목이 ${n}자입니다. ${CLASS_LOOK_LIMITS.card.title}자까지 줄여 주세요.`,
  needDefinition: '용어 뜻을 넣어 주세요.',
  needPrinciple: '원리를 넣어 주세요.',
  tooLong: (n: number) => `세 칸 합쳐 ${n}자입니다(띄어쓰기 뺀 수). ${CLASS_LOOK_LIMITS.concept}자까지 줄여 주세요.`,
  cardNote: '개념 카드 글자는 고칠 수 없습니다. 틀린 곳이 있으면 [카드만 빼기]를 누르세요.',
  dropCard: '카드만 빼기',
  dropCardAsk: 'AI 가 그린 개념 카드만 뺄까요? 용어 뜻 · 원리 · 생활 속 예는 그대로입니다.',
  cardDropped: '개념 카드를 뺐습니다. 미리보기에서 읽고 다시 확인해 주세요.',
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

/** [참고] 빼기 되돌리기: 뺀 값을 그대로 다시 넣는다(확인 표시도 뺄 때 그대로). 이미 [참고]가 있으면 그대로(새 [참고]를 덮지 않음) */
export function restoreConcept(templateData: unknown, concept: unknown): unknown {
  if (concept === undefined) return templateData;
  const r = rec(templateData) ?? {};
  if (r.concept !== undefined) return templateData;
  return { ...r, concept };
}

/** 뺀 뒤 미리보기 옆 칸: 안내 + [빼기 되돌리기](#176 채점 권고 2 — 화면에 있는 동안) */
export function conceptUndoBox(onUndo: () => void): HTMLElement {
  const t = LOOK_CONCEPT_TEXT;
  return h(
    'section',
    { class: 'adm-section adm-concept-check', 'data-concept-undo': '', 'data-concept-state': 'dropped', 'aria-label': t.title },
    h('p', { class: 'adm-help' }, t.undoNote),
    h('div', { class: 'adm-card__actions' }, h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-concept-undo-btn': '', onclick: onUndo }, t.undo)),
  );
}

/** 미리보기에만 쓰는 자료: 확인 전 AI [참고]도 그려지게 확인 표시를 붙인다(저장 · 기기 보관에는 쓰지 않는다) */
export function previewConcept<T>(templateData: T): T {
  return conceptWaiting(conceptOf(templateData)) ? (setConceptChecked(templateData, true) as T) : templateData;
}

/** 선생님이 고치는 [참고] 글 부분 */
export interface ConceptEdit {
  /** [참고] 제목(띄어쓰기 포함 CLASS_LOOK_LIMITS.card.title 자까지 — 서버 look-check.ts concept.title 과 같은 셈). 아래 세 칸 길이에는 세지 않는다 */
  title: string;
  definition: string;
  principle: string;
  examples: string[];
}

/** 용어 뜻 · 원리 · 생활 예 세 칸 합친 글자 수(제목은 세지 않음)(띄어쓰기 뺀 — 서버 look-check.ts 의 concept 길이와 같은 셈) */
export const conceptLength = (e: ConceptEdit): number => [...[e.definition, e.principle, ...e.examples].join('').replace(/\s+/g, '')].length;

/** 고친 글 검사(첫 문제만 — 칸 순서대로). 생활 예는 빈 줄을 빼고 CLASS_LOOK_LIMITS.examples 개까지(칸이 그 수뿐) */
export function conceptEditProblem(e: ConceptEdit): { field: 'title' | 'definition' | 'principle' | 'examples'; message: string } | null {
  const title = [...e.title.trim()].length;
  if (!title) return { field: 'title', message: LOOK_CONCEPT_TEXT.needTitle };
  if (title > CLASS_LOOK_LIMITS.card.title) return { field: 'title', message: LOOK_CONCEPT_TEXT.titleTooLong(title) };
  if (!e.definition.trim()) return { field: 'definition', message: LOOK_CONCEPT_TEXT.needDefinition };
  if (!e.principle.trim()) return { field: 'principle', message: LOOK_CONCEPT_TEXT.needPrinciple };
  const n = conceptLength(e);
  if (n > CLASS_LOOK_LIMITS.concept) return { field: 'definition', message: LOOK_CONCEPT_TEXT.tooLong(n) };
  return null;
}

/** 고친 글을 넣은 자료(확인 표시는 지운다 — 다시 확인). [참고]가 없으면 그대로 */
export function editConcept(templateData: unknown, e: ConceptEdit): unknown {
  const r = rec(templateData);
  const c = rec(r?.concept);
  if (!r || !c) return templateData;
  const next: Rec = { ...c, title: e.title.trim(), definition: e.definition.trim(), principle: e.principle.trim(), examples: e.examples.map((x) => x.trim()).filter(Boolean).slice(0, CLASS_LOOK_LIMITS.examples) };
  delete next.checked_by_teacher;
  return { ...r, concept: next };
}

/** 개념 카드만 뺀 자료(확인 표시는 지운다). 카드가 없으면 그대로 */
export function dropCard(templateData: unknown): unknown {
  const r = rec(templateData);
  const c = rec(r?.concept);
  if (!r || !c || c.card === undefined) return templateData;
  const next: Rec = { ...c };
  delete next.card;
  delete next.checked_by_teacher;
  return { ...r, concept: next };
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
export function conceptCheckBox(o: { templateData: unknown; onChange: (next: unknown, why: 'check' | 'drop' | 'edit' | 'card') => void }): ConceptCheckBox | null {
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
  const dropCardBtn = c.card
    ? h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--small',
          'data-concept-card-drop': '',
          onclick: () => {
            if (window.confirm(t.dropCardAsk)) o.onChange(dropCard(o.templateData), 'card');
          },
        },
        t.dropCard,
      )
    : null;
  const form = editForm(c, (e) => o.onChange(editConcept(o.templateData, e), 'edit'), () => {
    form.hidden = true;
    edit.setAttribute('aria-expanded', 'false');
    edit.focus();
  });
  const edit = h(
    'button',
    {
      type: 'button',
      class: 'adm-btn adm-btn--small',
      'aria-expanded': 'false',
      'aria-controls': form.id,
      'data-concept-edit': '',
      onclick: () => {
        form.hidden = false;
        edit.setAttribute('aria-expanded', 'true');
        form.querySelector<HTMLElement>('[data-concept-field]')?.focus();
      },
    },
    t.edit,
  );
  const el = h(
    'section',
    { class: 'adm-section adm-concept-check', 'aria-labelledby': headId, 'data-concept-check': '', 'data-concept-state': checked ? 'checked' : 'waiting' },
    h('h2', { class: 'adm-h2', id: headId }, t.title, h('span', { class: 'adm-concept-check__name' }, ` — ${c.title}`)),
    note,
    checked ? null : h('p', { class: 'adm-help' }, t.where),
    h('label', { class: 'adm-check', for: id }, box, t.ok),
    h('div', { class: 'adm-card__actions' }, edit, dropCardBtn, drop),
    c.card ? h('p', { class: 'adm-help', 'data-concept-card-note': '' }, t.cardNote) : null,
    form,
  );
  return { el, focusTarget: () => box };
}

/** [고치기] 칸: 제목(한 줄) · 용어 뜻 · 원리(여러 줄) · 생활 속 예(한 줄 칸 CLASS_LOOK_LIMITS.examples 개). 글자 수는 칠 때마다, 검사는 [고친 글 넣기]에서 */
function editForm(c: ConceptData, onSave: (e: ConceptEdit) => void, onCancel: () => void): HTMLElement {
  const t = LOOK_CONCEPT_TEXT;
  const formId = uid('concept-edit');
  const area = (key: 'definition' | 'principle', value: string) => {
    const id = uid(`concept-${key}`);
    const input = h('textarea', { id, class: 'adm-input adm-textarea adm-textarea--short', rows: 3, 'data-concept-field': key });
    input.value = value;
    return { id, input, wrap: h('div', { class: 'adm-field' }, h('label', { for: id }, CONCEPT_TEXT[key]), input) };
  };
  const titleId = uid('concept-title');
  const titleInput = h('input', { id: titleId, type: 'text', class: 'adm-input', value: c.title, 'data-concept-field': 'title' });
  const titleWrap = h('div', { class: 'adm-field' }, h('label', { for: titleId }, t.titleLabel, h('span', { class: 'adm-req' }, t.titleHint)), titleInput);
  const def = area('definition', c.definition);
  const pri = area('principle', c.principle);
  const examples = Array.from({ length: CLASS_LOOK_LIMITS.examples }, (_, i) => {
    const id = uid('concept-example');
    const input = h('input', { id, type: 'text', class: 'adm-input', value: c.examples[i] ?? '', 'data-concept-field': `example-${i + 1}` });
    return { input, wrap: h('div', { class: 'adm-field' }, h('label', { for: id }, t.exampleLabel(i + 1), h('span', { class: 'adm-req' }, ' (선택)')), input) };
  });
  const value = (): ConceptEdit => ({ title: titleInput.value, definition: def.input.value, principle: pri.input.value, examples: examples.map((x) => x.input.value) });
  const count = h('p', { class: 'adm-count', 'aria-live': 'polite', 'data-concept-count': '' }, t.count(conceptLength(value())));
  const error = h('p', { class: 'adm-field__error', role: 'alert', 'data-concept-edit-error': '', hidden: true });
  const form = h(
    'div',
    { id: formId, class: 'adm-concept-edit', role: 'group', 'aria-label': t.editTitle, 'data-concept-form': '', hidden: true },
    h('p', { class: 'adm-help' }, t.editHelp),
    titleWrap,
    def.wrap,
    pri.wrap,
    ...examples.map((x) => x.wrap),
    count,
    error,
    h(
      'div',
      { class: 'adm-card__actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--primary',
          'data-concept-save': '',
          onclick: () => {
            const e = value();
            const p = conceptEditProblem(e);
            if (!p) return onSave(e);
            error.textContent = p.message;
            error.hidden = false;
            (p.field === 'title' ? titleInput : p.field === 'principle' ? pri.input : def.input).focus();
          },
        },
        t.save,
      ),
      h('button', { type: 'button', class: 'adm-btn', 'data-concept-cancel': '', onclick: onCancel }, t.cancel),
    ),
  );
  form.addEventListener('input', () => {
    count.textContent = t.count(conceptLength(value()));
    error.hidden = true;
  });
  return form;
}
