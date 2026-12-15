/**
 * 글 만들기 — 요점 상자 틀 3종(일반 공지 · 수업 살펴보기 · 우수 학습노트)의 입력 칸 조각(글 자동화 8단계 W2, 계획서 Nb3Vx8Qm2Tc6Lr9 1-A · 1-F).
 * 자료 모양 · 검사는 src/lib/post-template.ts 한 곳(FACTS_FIELDS · validateFacts · factsSaveData)을 그대로 따른다. 이 파일은 입력 칸만 만든다.
 * 화면(screens/write.ts)과 따로 둔 까닭: 뒤 작업(계획서 Rw7Kp3Nx9Bq2Lt5 1-4 "메모 먼저")이 write.ts 의 걸음을 바꿔도 이 조각은 그대로 쓰게.
 *
 * - 칸 종류는 칸 열쇠로 정한다: kind · subject = 누르는 단추(다시 누르면 풀림), *_date = 달력, *_time = 시간 고르기, 목록 칸 = 줄마다 입력 + [위로][아래로][빼기].
 * - 필수는 W1 검사 그대로(수업 살펴보기 "어떤 수업이었나요?", 우수 학습노트 "이 노트의 좋은 점" 한 줄씩). 나머지는 비워도 글이 자연스럽게 그려진다.
 * - 목록: 빈 줄은 자료에 넣지 않는다(빈 줄이 남아도 걸리지 않음). 줄에서 Enter 를 누르면 다음 줄로(없으면 새 줄). [빼기]한 줄은 [되살리기]로 되돌린다.
 * - 걸린 곳: 칸 바로 아래에 고치는 법을 쉬운 말로(fixText). 칸을 떠날 때 · 다음을 누를 때 보인다. reveal() 이 첫 걸린 칸을 돌려준다(화면이 초점을 준다).
 * - 넣은 글자를 고쳐 쓰지 않는다(앞뒤 빈칸만 뺀다).
 * data-story-fields · data-fact="열쇠" · data-fact-input · data-fact-choice · data-fact-list · data-fact-row · data-fact-up/down/drop · data-fact-add ·
 * data-fact-undo · data-fact-error 로 시험한다(__tests__/write.e2e.mjs, 순수 함수는 __tests__/story-fields.test.ts).
 */
import {
  FACTS_FIELDS,
  NOTICE_KINDS,
  SUBJECTS,
  validateFacts,
  type FactsCheck,
  type FactsTemplate,
  type TemplateField,
  type TemplateProblem,
} from '../../post-template.ts';
import { h, uid } from '../dom.ts';

/**
 * 사진 칸을 잠시 숨기는 틀: 얼굴 · 이름 가리기 도구(계획서 Fm8Kp3Vx7Qr2Lt5 M4)가 붙기 전까지(총괄 지시 2026-12-10).
 * 도구가 붙으면 이 목록을 비운다 — 그때부터 post-template.ts 의 templatePhotos · templatePhotoHelp · templateMinPhotos 규칙을 따른다.
 */
export const PHOTO_WAIT: readonly FactsTemplate[] = ['class_look', 'study_note'];

/** 이 조각 · 화면이 새로 쓰는 고정 글자(말투 기준 docs/19 — 합니다체, 부탁은 "~해 주세요". 시험이 toneCheck 로 본다) */
export const STORY_TEXT = {
  photoWait: '사진은 얼굴 가리기 도구가 준비되면 올릴 수 있습니다.',
  add: '줄 더하기',
  undo: '되살리기',
  dropped: (n: number) => `${n}번째 줄을 뺐습니다.`,
  full: (max: number) => `${max}줄까지 넣을 수 있습니다.`,
  listHelp: '줄을 다 쓰고 Enter 를 누르면 다음 줄로 넘어갑니다.',
  leave: '서버에 저장하지 않은 내용이 있습니다. 쓰던 내용은 이 기기에 남아 다음에 이어 쓸 수 있습니다. 목록으로 나가겠습니까?',
  boxNote: '넣은 칸만 글 맨 위 상자에 보입니다. 비워 둔 칸은 글에 나오지 않습니다.',
  category: (name: string) => `분류는 "${name}"로 자동으로 정해집니다.`,
  problem: (label: string, fix: string) => `${label} — ${fix}`,
  /** 칸 아래에 고치는 법이 보일 때 아래 버튼 줄 위 오류 자리에는 이 짧은 한 줄만(같은 문장을 두 번 읽지 않게) */
  above: (n: number) => `위에 고칠 칸이 ${n}곳 있습니다. 칸 아래 안내대로 고쳐 주세요.`,
} as const;

/** 필수 칸이 비었을 때 고치는 법 */
const REQUIRED_FIX: Readonly<Record<string, string>> = {
  lesson: '어떤 수업이었는지 한 줄 써 주세요. 예: 분수의 덧셈을 그림으로 익힌 수업',
  strength: '노트의 좋은 점을 한 줄 써 주세요. 예: 개념마다 색을 나눠 한눈에 보입니다',
};

/** 검사 문구(post-template.ts) → 칸 아래에 보일 고치는 법. 모르는 문구는 그대로 */
const PLAIN: Readonly<Record<string, string>> = {
  '날짜를 먼저 넣으세요.': '시작하는 날짜를 먼저 골라 주세요.',
  '날짜와 같거나 뒤여야 합니다.': '끝나는 날은 날짜와 같은 날이거나 그 뒤여야 합니다. 달력에서 다시 골라 주세요.',
  '시간을 먼저 넣으세요.': '시작 시간을 먼저 골라 주세요.',
  '시간보다 늦어야 합니다.': '끝나는 시간은 시작 시간보다 늦어야 합니다. 다시 골라 주세요.',
  '줄바꿈 없이 한 줄로 씁니다.': '한 줄로 이어 써 주세요.',
};

export function fixText(f: TemplateField, p: TemplateProblem): string {
  const long = /^(\d+)자를 넘습니다\((\d+)자\)\.$/.exec(p.message);
  if (long) return `${long[1]}자까지 쓸 수 있습니다. 지금 ${long[2]}자라 ${Number(long[2]) - Number(long[1])}자를 줄여 주세요.`;
  if (p.message === '비어 있습니다.') return f.list ? '빈 줄입니다. 내용을 쓰거나 [빼기]를 눌러 주세요.' : (REQUIRED_FIX[f.key] ?? '이 칸은 꼭 넣어야 합니다. 한 줄 써 주세요.');
  return PLAIN[p.message] ?? p.message;
}

/** 칸 종류(열쇠로 정한다) */
export type FactControl = 'choice' | 'date' | 'time' | 'list' | 'text';
export function controlOf(f: TemplateField): FactControl {
  if (f.list) return 'list';
  if (f.key === 'kind' || f.key === 'subject') return 'choice';
  if (f.key.endsWith('_date')) return 'date';
  if (f.key.endsWith('_time')) return 'time';
  return 'text';
}
/** 누르는 단추 칸의 값 목록 */
export function choicesOf(f: TemplateField): readonly string[] {
  return f.key === 'kind' ? NOTICE_KINDS : f.key === 'subject' ? SUBJECTS : [];
}

/** 입력 칸 값: 글자 칸은 글자, 목록 칸은 줄 글자 목록(빈 줄 포함 — 화면에 보이는 그대로) */
export type FactsForm = Record<string, string | string[]>;

const asText = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : (JSON.stringify(v) ?? String(v)));

/** 저장된 자료 · 기기 보관본(모양이 틀려도) → 입력 칸 값. 글자가 아닌 값은 지우지 않고 글자로 바꿔 보인다(검사가 알린다). */
export function factsFrom(template: FactsTemplate, data: unknown): FactsForm {
  const r = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const out: FactsForm = {};
  for (const f of FACTS_FIELDS[template]) {
    const v = r[f.key];
    out[f.key] = f.list ? (Array.isArray(v) ? v.map(asText) : v === undefined || v === null ? [] : [asText(v)]) : asText(v);
  }
  return out;
}

/** 입력 칸 값 → 검사 · 저장에 넘길 자료(앞뒤 빈칸만 뺌, 목록의 빈 줄은 뺌). 열쇠는 FACTS_FIELDS 순서 그대로 모두 낸다. */
export function factsValue(template: FactsTemplate, form: FactsForm): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const f of FACTS_FIELDS[template]) {
    const v = form[f.key];
    out[f.key] = f.list ? (Array.isArray(v) ? v : []).map((x) => x.trim()).filter((x) => x !== '') : (typeof v === 'string' ? v : '').trim();
  }
  return out;
}

/** 넣은 값이 하나라도 있나(빈 줄 · 빈칸만이면 아니다) */
export function factsFilled(template: FactsTemplate, form: FactsForm): boolean {
  return Object.values(factsValue(template, form)).some((v) => (Array.isArray(v) ? v.length > 0 : v !== ''));
}

/** 목록 줄 i 를 dir(-1 위 · +1 아래)만큼 옮긴 새 목록. 끝이면 그대로 */
export function moveItem<T>(rows: readonly T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= rows.length) return [...rows];
  const out = [...rows];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** 걸린 곳 하나가 어느 칸 · 어느 줄(화면 줄 번호, 0부터)인가. 목록의 검사 줄 번호는 빈 줄을 뺀 번호라 화면 줄로 되돌린다. */
export function problemAt(template: FactsTemplate, form: FactsForm, p: TemplateProblem): { field: TemplateField; row: number | null } | null {
  const name = p.field ?? p.item ?? '';
  const field = FACTS_FIELDS[template].find((f) => f.label === name);
  if (!field) return null;
  if (!field.list || !p.row) return { field, row: null };
  const lines = Array.isArray(form[field.key]) ? (form[field.key] as string[]) : [];
  const shown = lines.map((x, i) => (x.trim() === '' ? -1 : i)).filter((i) => i >= 0);
  return { field, row: shown[p.row - 1] ?? null };
}

/** 자료(저장된 것 · 기기 보관본 · 입력 값)의 첫 걸린 곳을 "칸 이름 — 고치는 법" 한 줄로. 걸린 곳이 없으면 null (화면 아래 오류 줄 · 다른 걸음에서 쓴다) */
export function firstFactsProblem(template: FactsTemplate, data: unknown): string | null {
  const form = factsFrom(template, data);
  const c = validateFacts(template, factsValue(template, form));
  if (!c || c.ok) return null;
  const p = c.problems[0];
  const at = problemAt(template, form, p);
  if (!at) return p.message;
  return STORY_TEXT.problem(at.row !== null ? `${at.field.label} ${at.row + 1}번째 줄` : at.field.label, fixText(at.field, p));
}

export interface StoryFields {
  el: HTMLElement;
  /** 검사 · 미리보기 · 저장에 넘길 자료(factsValue) */
  value(): Record<string, string | string[]>;
  /** 화면에 보이는 그대로(기기 보관용 — 빈 줄 포함) */
  form(): FactsForm;
  check(): FactsCheck;
  filled(): boolean;
  /** 걸린 곳을 모두 칸 아래에 보이고, 첫 걸린 칸(초점 줄 요소)과 문구를 돌려준다. 걸린 곳이 없으면 null */
  reveal(): { el: HTMLElement; message: string } | null;
  /** 지금 칸 아래에 고치는 법이 보이는 칸 수 */
  badCount(): number;
}

export function storyFields(opts: { template: FactsTemplate; initial: unknown; onChange: () => void }): StoryFields {
  const template = opts.template;
  const fields = FACTS_FIELDS[template];
  const form = factsFrom(template, opts.initial);
  // 목록 칸이 비었으면 빈 줄 하나를 미리 둔다([줄 더하기]를 누르지 않고 바로 쓰게. 빈 줄은 자료에 들어가지 않는다)
  for (const f of fields) if (f.list && (form[f.key] as string[]).length === 0) form[f.key] = [''];
  /** 다음을 누른 뒤에는 걸린 곳을 모두, 그 전에는 한 번 떠난 칸만 보인다(처음 연 화면에 빨간 글자를 늘어놓지 않음) */
  let shown = false;
  const touched = new Set<string>();
  /** 마지막으로 뺀 줄(칸마다) — [되살리기] */
  const undo = new Map<string, { at: number; text: string }>();

  /** 지금 입력 값의 W1 검사(칸을 그리는 중에도 부르므로 맨 위에 둔다) */
  function check(): FactsCheck {
    return validateFacts(template, factsValue(template, form))!;
  }

  const slots = new Map<string, { wrap: HTMLElement; error: HTMLElement; focus: () => HTMLElement | null; redraw?: (focusKey?: string) => void }>();
  const el = h('div', { class: 'adm-facts', 'data-story-fields': template });
  el.append(h('p', { class: 'adm-help', 'data-facts-note': '' }, STORY_TEXT.boxNote));

  const changed = (key: string) => {
    touched.add(key);
    drawErrors();
    opts.onChange();
  };

  /** 한 줄 칸(글자 · 달력 · 시간) */
  function lineControl(f: TemplateField, kind: 'text' | 'date' | 'time'): { wrap: HTMLElement; input: HTMLInputElement; error: HTMLElement } {
    const id = uid(`fact-${f.key}`);
    const helpId = `${id}-help`;
    const errId = `${id}-err`;
    const input = h('input', {
      id,
      type: kind,
      class: 'adm-input',
      value: form[f.key] as string,
      'data-fact-input': f.key,
      'aria-describedby': `${helpId} ${errId}`,
      ...(kind === 'text' ? { maxlength: f.max ?? 200, autocomplete: 'off', enterkeyhint: 'next' } : {}),
    });
    input.addEventListener('input', () => {
      form[f.key] = input.value;
      opts.onChange();
      if (touched.has(f.key) || shown) drawErrors();
    });
    input.addEventListener('change', () => changed(f.key));
    input.addEventListener('blur', () => {
      touched.add(f.key);
      drawErrors();
    });
    const error = h('p', { class: 'adm-field__error', id: errId, hidden: true, 'data-fact-error': f.key });
    const wrap = h(
      'div',
      { class: 'adm-field', 'data-fact': f.key },
      h('label', { for: id }, f.label, h('span', { class: 'adm-req' }, f.required ? ' (필수)' : ' (선택)')),
      input,
      h('p', { class: 'adm-help', id: helpId }, f.format),
      error,
    );
    return { wrap, input, error };
  }

  /** 누르는 단추 칸(알림 종류 · 과목): 하나만, 다시 누르면 풀림 */
  function choiceControl(f: TemplateField): HTMLElement {
    const legendId = uid(`fact-${f.key}`);
    const error = h('p', { class: 'adm-field__error', id: `${legendId}-err`, hidden: true, 'data-fact-error': f.key });
    const list = choicesOf(f);
    const unknown = (form[f.key] as string) && !list.includes(form[f.key] as string) ? (form[f.key] as string) : '';
    const buttons = [...list, ...(unknown ? [unknown] : [])].map((v) =>
      h(
        'button',
        {
          type: 'button',
          class: 'adm-chip',
          'aria-pressed': String(form[f.key] === v),
          'data-fact-choice': v,
          'aria-describedby': `${legendId}-err`,
          onclick: () => {
            form[f.key] = form[f.key] === v ? '' : v;
            for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.factChoice === form[f.key]));
            changed(f.key);
          },
        },
        v === unknown ? `${v} (목록에 없음)` : v,
      ),
    );
    const wrap = h(
      'fieldset',
      { class: 'adm-field adm-fact-choice', 'data-fact': f.key, 'aria-describedby': `${legendId}-help ${legendId}-err` },
      h('legend', { id: legendId }, f.label, h('span', { class: 'adm-req' }, f.required ? ' (필수)' : ' (선택)')),
      h('div', { class: 'adm-chips', role: 'group', 'aria-labelledby': legendId }, buttons),
      h('p', { class: 'adm-help', id: `${legendId}-help` }, f.format),
      error,
    );
    slots.set(f.key, { wrap, error, focus: () => buttons.find((b) => b.getAttribute('aria-pressed') === 'true') ?? buttons[0] ?? null });
    return wrap;
  }

  /** 목록 칸: 줄마다 입력 + [위로][아래로][빼기], 맨 아래 [줄 더하기] · [되살리기] */
  function listControl(f: TemplateField): HTMLElement {
    const max = f.list?.max ?? 1;
    const legendId = uid(`fact-${f.key}`);
    const rowsEl = h('ol', { class: 'adm-fact-rows', 'data-fact-list': f.key });
    const error = h('p', { class: 'adm-field__error', id: `${legendId}-err`, hidden: true, 'data-fact-error': f.key });
    const add = h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-fact-add': f.key, 'aria-label': `${f.label} — ${STORY_TEXT.add}` }, STORY_TEXT.add);
    const status = h('p', { class: 'adm-help adm-fact-undo', 'aria-live': 'polite', 'data-fact-status': f.key });
    const lines = () => form[f.key] as string[];

    add.addEventListener('click', () => {
      if (lines().length >= max) return;
      form[f.key] = [...lines(), ''];
      draw(`${lines().length - 1}-line`);
      changed(f.key);
    });

    function drawStatus(): void {
      const u = undo.get(f.key);
      status.replaceChildren();
      if (!u) return;
      const back = h(
        'button',
        { type: 'button', class: 'adm-btn adm-btn--small', 'data-fact-undo': f.key, disabled: lines().length >= max },
        STORY_TEXT.undo,
      );
      back.addEventListener('click', () => {
        const at = Math.min(u.at, lines().length);
        const next = [...lines()];
        // 빈 줄 하나만 남아 있으면 그 자리에 되살린다(빈 줄이 앞에 끼지 않게)
        if (next.length === 1 && next[0].trim() === '') next.splice(0, 1, u.text);
        else next.splice(at, 0, u.text);
        form[f.key] = next;
        undo.delete(f.key);
        draw(`${next.indexOf(u.text)}-line`);
        changed(f.key);
      });
      status.append(`${STORY_TEXT.dropped(u.at + 1)} `, back, lines().length >= max ? ` ${STORY_TEXT.full(max)}` : '');
    }

    function draw(focusKey?: string): void {
      const all = lines();
      rowsEl.replaceChildren(
        ...all.map((text, i) => {
          const id = uid(`fact-${f.key}-line`);
          const input = h('input', {
            id,
            type: 'text',
            class: 'adm-input',
            value: text,
            maxlength: f.max ?? 60,
            autocomplete: 'off',
            enterkeyhint: 'next',
            'data-fact-line': String(i + 1),
            'data-focus-key': `${i}-line`,
            // 줄 아래 고치는 법 · 칸 전체 고치는 법을 이 줄에 초점이 올 때 한 번 읽는다
            'aria-describedby': `${id}-err ${legendId}-err`,
          });
          input.addEventListener('input', () => {
            const next = [...lines()];
            next[i] = input.value;
            form[f.key] = next;
            opts.onChange();
            if (touched.has(f.key) || shown) drawErrors();
          });
          input.addEventListener('blur', () => {
            touched.add(f.key);
            drawErrors();
          });
          // Enter: 다음 줄로. 마지막 줄이면(쓴 줄이고 한도 안이면) 새 줄을 만든다. 한글 조합 중 Enter 는 건드리지 않는다.
          input.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
            e.preventDefault();
            const nextInput = rowsEl.querySelector<HTMLInputElement>(`[data-focus-key="${i + 1}-line"]`);
            if (nextInput) return nextInput.focus();
            if (input.value.trim() !== '' && lines().length < max) {
              form[f.key] = [...lines(), ''];
              draw(`${i + 1}-line`);
              changed(f.key);
              return;
            }
            if (!add.disabled) add.focus();
          });
          const tool = (label: string, name: 'up' | 'down' | 'drop', off: boolean, onClick: () => void) =>
            h(
              'button',
              { type: 'button', class: 'adm-btn adm-btn--small', [`data-fact-${name}`]: '', 'data-focus-key': `${i}-${name}`, disabled: off, 'aria-label': `${i + 1}번째 줄 ${label}`, onclick: onClick },
              label,
            );
          return h(
            'li',
            { class: 'adm-fact-row', 'data-fact-row': String(i + 1) },
            h('label', { class: 'sr-only', for: id }, `${f.label} ${i + 1}번째 줄`),
            input,
            h(
              'div',
              { class: 'adm-fact-row__tools', role: 'group', 'aria-label': `${i + 1}번째 줄 순서 · 빼기` },
              tool('위로', 'up', i === 0, () => {
                form[f.key] = moveItem(lines(), i, -1);
                draw(`${i - 1}-up`);
                changed(f.key);
              }),
              tool('아래로', 'down', i === all.length - 1, () => {
                form[f.key] = moveItem(lines(), i, 1);
                draw(`${i + 1}-down`);
                changed(f.key);
              }),
              tool('빼기', 'drop', false, () => {
                const text = lines()[i];
                form[f.key] = lines().filter((_, k) => k !== i);
                // 빈 줄을 뺀 것은 되살릴 것이 없다
                if (text.trim() !== '') undo.set(f.key, { at: i, text });
                draw(text.trim() !== '' ? 'undo' : lines().length ? `${Math.min(i, lines().length - 1)}-line` : 'add');
                changed(f.key);
              }),
            ),
            h('p', { class: 'adm-field__error', id: `${id}-err`, hidden: true, 'data-fact-row-error': String(i + 1) }),
          );
        }),
      );
      add.disabled = all.length >= max;
      drawStatus();
      if (focusKey === 'add') (add.disabled ? rowsEl.querySelector<HTMLElement>('input') : add)?.focus();
      else if (focusKey === 'undo') status.querySelector<HTMLElement>('[data-fact-undo]')?.focus();
      else if (focusKey) {
        const target = rowsEl.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`);
        (target && !(target as HTMLButtonElement).disabled ? target : rowsEl.querySelector<HTMLElement>(`[data-focus-key="${focusKey.split('-')[0]}-line"]`))?.focus();
      }
      drawErrors();
    }

    const wrap = h(
      'fieldset',
      { class: 'adm-field adm-fact-list', 'data-fact': f.key, 'aria-describedby': `${legendId}-help` },
      h('legend', { id: legendId }, f.label, h('span', { class: 'adm-req' }, f.required ? ' (필수)' : ' (선택)')),
      h('p', { class: 'adm-help', id: `${legendId}-help` }, `${f.format}. ${STORY_TEXT.listHelp}`),
      rowsEl,
      h('div', { class: 'adm-fact-list__foot' }, add, status),
      error,
    );
    slots.set(f.key, { wrap, error, focus: () => rowsEl.querySelector<HTMLElement>('input') ?? add, redraw: draw });
    draw();
    return wrap;
  }

  // 칸 그리기: 날짜 · 끝나는 날, 시간 · 끝나는 시간은 한 줄에 둘(360px 에서도 칸이 좁지 않은 고르는 칸)
  const pairs: Record<string, string> = { start_date: 'end_date', start_time: 'end_time' };
  const paired = new Set(Object.values(pairs));
  for (const f of fields) {
    if (paired.has(f.key)) continue;
    const kind = controlOf(f);
    if (kind === 'choice') {
      el.append(choiceControl(f));
      continue;
    }
    if (kind === 'list') {
      el.append(listControl(f));
      continue;
    }
    const one = lineControl(f, kind);
    slots.set(f.key, { wrap: one.wrap, error: one.error, focus: () => one.input });
    const partner = pairs[f.key] ? fields.find((x) => x.key === pairs[f.key]) : undefined;
    if (!partner) {
      el.append(one.wrap);
      continue;
    }
    const two = lineControl(partner, controlOf(partner) as 'date' | 'time');
    slots.set(partner.key, { wrap: two.wrap, error: two.error, focus: () => two.input });
    // 고치는 법은 반쪽 칸 안이 아니라 두 칸 줄 아래 전체 폭으로(360px 반쪽 칸에서 4줄로 꺾이지 않게)
    el.append(h('div', { class: 'adm-fact-pair', 'data-fact-pair': f.key }, one.wrap, two.wrap, one.error, two.error));
  }

  /** 걸린 곳을 칸 아래에(보일 칸만). 줄 문제는 그 줄 아래에. */
  function drawErrors(): void {
    for (const s of slots.values()) {
      s.error.hidden = true;
      s.error.textContent = '';
      s.wrap.removeAttribute('data-bad');
    }
    for (const p of el.querySelectorAll<HTMLElement>('[data-fact-row-error]')) {
      p.hidden = true;
      p.textContent = '';
    }
    for (const i of el.querySelectorAll('[aria-invalid]')) i.removeAttribute('aria-invalid');
    const c = check();
    if (c.ok) return;
    for (const p of c.problems) {
      const at = problemAt(template, form, p);
      if (!at || (!shown && !touched.has(at.field.key))) continue;
      const slot = slots.get(at.field.key);
      if (!slot) continue;
      slot.wrap.dataset.bad = 'true';
      if (at.row !== null) {
        const box = slot.wrap.querySelector<HTMLElement>(`[data-fact-row-error="${at.row + 1}"]`);
        const input = slot.wrap.querySelector<HTMLElement>(`[data-fact-line="${at.row + 1}"]`);
        input?.setAttribute('aria-invalid', 'true');
        if (box && !box.textContent) {
          box.textContent = fixText(at.field, p);
          box.hidden = false;
        }
        continue;
      }
      if (!slot.error.textContent) {
        slot.error.textContent = fixText(at.field, p);
        slot.error.hidden = false;
      }
      slot.wrap.querySelector('input:not([type=button])')?.setAttribute('aria-invalid', 'true');
    }
  }

  return {
    el,
    value: () => factsValue(template, form),
    form: () => Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v])),
    check,
    filled: () => factsFilled(template, form),
    badCount: () => el.querySelectorAll('[data-bad="true"]').length,
    reveal() {
      shown = true;
      drawErrors();
      const c = check();
      if (c.ok) return null;
      const first = c.problems[0];
      const at = problemAt(template, form, first);
      if (!at) return { el: el, message: first.message };
      const slot = slots.get(at.field.key);
      const target =
        at.row !== null ? (slot?.wrap.querySelector<HTMLElement>(`[data-fact-line="${at.row + 1}"]`) ?? null) : (slot?.focus() ?? null);
      return { el: target ?? slot?.wrap ?? el, message: STORY_TEXT.problem(at.row !== null ? `${at.field.label} ${at.row + 1}번째 줄` : at.field.label, fixText(at.field, first)) };
    },
  };
}
