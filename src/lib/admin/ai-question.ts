/**
 * 수업 살펴보기 되묻기 상자(계획서 Kc7Lq2Wx9Tn4Rb8 4-4 · 4-5, 화면 P5). AI 가 사진 · 메모만으로는 지어내야 쓸 수 있는 곳을 물으면(최대 3개) 이 상자가 받는다.
 * 사람 이름 물음 상자(./ai-ask.ts)와 같은 틀(묶음 role=group · 남은 수 role=status · 세로 쌓기 · 44px)이고 모양만 다르다 — ai-ask 는 그대로 둔다(시험이 묶여 있음).
 *
 * 소식지(PR admin-rest-1228c)도 이 상자를 쓴다 — 안내 글만 바꾼다(text).
 * - 물음 카드: 물음 글 · 고르는 답 단추(세로, aria-pressed) · [직접 한 줄로](누르면 60자 칸) · [모름 · 건너뛰기].
 *   고르는 답이 없는 물음은 60자 칸을 처음부터 연다(ownOpen — 누를 단추가 [직접 한 줄로]뿐이라 한 번 더 누르게 하지 않는다).
 * - 상자 안내 글 id 는 LOOK_ASK_HELP_ID: 상자가 열린 동안 아래 고정 줄 [다음]은 옅은 단추로 막고 이 글을 까닭으로 잇는다(진한 단추는 [이 답으로 글 만들기] 하나).
 * - [이 답으로 글 만들기]: 모두 답하거나 건너뛰었을 때만 보낸다. 남은 물음이 있으면 첫 남은 물음으로 초점 + 한 줄 안내.
 * - [모두 건너뛰고 짧게 만들기]: 답 없이 보낸다(있는 자료만으로 짧게 — 서버 short).
 * - 고를 때마다 그 카드와 남은 수만 다시 그린다(초점이 튀지 않게).
 * data-look-ask · data-look-q · data-look-choice · data-look-own · data-look-own-input · data-look-skip · data-look-left · data-look-use · data-look-skipall 로 시험한다.
 */
import { h, uid } from './dom.ts';
import { HOLD_PRIMARY } from './ask-hold.ts';
import { LOOK_ASK_HELP_ID, LOOK_TEXT, openQuestions, ownOpen, picked, type LookPick, type LookQuestion } from './ai-look.ts';

export interface QuestionBoxOptions {
  questions: readonly LookQuestion[];
  picks: () => Readonly<Record<string, LookPick>>;
  onPick: (id: string, pick: LookPick | null) => void;
  /** 앞서 받은 물음이라 답을 채워 둔 수(0 이면 안내 없음) */
  filled: number;
  onUse: () => void;
  onSkipAll: () => void;
  /** 글 종류에 맞춘 안내 글(없으면 사진 글 문구) */
  text?: { askHelp: string; skipNote: string };
}

export function questionBox(o: QuestionBoxOptions): HTMLElement {
  const t = { ...LOOK_TEXT, ...o.text };
  const headId = uid('look-ask');
  const left = h('p', { class: 'adm-count', role: 'status', 'data-look-left': '' });
  // 단추 바로 위에도 남은 물음 번호(누르기 전에 안다 — 관리자 점검 ai-side-1221 G9). 읽기 도구는 위 남은 수(role=status)만 읽는다
  const near = h('p', { class: 'adm-help', 'data-look-left-near': '' });
  const note = h('p', { class: 'adm-help', 'data-look-skip-note': '', hidden: true }, t.skipNote);
  const warn = h('p', { class: 'adm-form__error', role: 'alert', hidden: true, 'data-look-ask-error': '' }, t.answerFirst);
  const cards = new Map<string, HTMLElement>();
  const refresh = () => {
    const open = openQuestions(o.questions, o.picks());
    left.textContent = t.askLeft(open.length);
    const nos = o.questions.map((q, i) => (open.includes(q) ? i + 1 : 0)).filter((n) => n > 0);
    near.textContent = t.askOpenNos(nos);
    near.dataset.lookLeftNear = String(nos.length);
    for (const q of o.questions) {
      const el = cards.get(q.id);
      el?.toggleAttribute('data-look-open', open.includes(q));
      el?.querySelector('[data-look-open-mark]')?.toggleAttribute('hidden', !open.includes(q));
    }
    note.hidden = !o.questions.some((q) => o.picks()[q.id]?.skip);
    if (!open.length) warn.hidden = true;
  };

  const card = (q: LookQuestion, i: number): HTMLElement => {
    const qid = uid('look-q');
    const el = h('div', { class: 'adm-look-q', role: 'group', 'aria-labelledby': qid, 'data-look-q': q.id });
    const draw = (focus?: string) => {
      const p = o.picks()[q.id] ?? {};
      const choose = (pick: LookPick | null, after?: string) => {
        o.onPick(q.id, pick);
        draw(after);
        refresh();
      };
      const choiceBtns = q.choices.map((c, k) =>
        h(
          'button',
          {
            type: 'button',
            class: 'adm-btn adm-look-q__choice',
            'aria-pressed': String(p.pick === c && !p.text && !p.skip),
            'data-look-choice': String(k),
            onclick: () => choose(p.pick === c && !p.text && !p.skip ? null : { pick: c }, `[data-look-choice="${k}"]`),
          },
          c,
        ),
      );
      const inputId = uid('look-own');
      const own = ownOpen(q, p)
        ? (() => {
            const input = h('input', { id: inputId, type: 'text', class: 'adm-input', maxlength: 60, value: p.text ?? '', 'data-look-own-input': '', enterkeyhint: 'done' });
            input.addEventListener('input', () => {
              o.onPick(q.id, { text: input.value });
              refresh();
            });
            return h('div', { class: 'adm-field' }, h('label', { class: 'adm-label', for: inputId }, t.ownLabel), input);
          })()
        : h('button', { type: 'button', class: 'adm-btn adm-look-q__choice', 'data-look-own': '', onclick: () => choose({ text: '' }, '[data-look-own-input]') }, t.ownLine);
      const skip = h(
        'button',
        { type: 'button', class: 'adm-btn adm-look-q__choice', 'aria-pressed': String(Boolean(p.skip)), 'data-look-skip': '', onclick: () => choose(p.skip ? null : { skip: true }, '[data-look-skip]') },
        t.skip,
      );
      el.replaceChildren(
        h(
          'p',
          { class: 'adm-look-q__text', id: qid },
          h('span', { class: 'adm-look-q__no' }, `${i + 1}. `),
          q.text,
          picked(p) && p.skip ? h('span', { class: 'adm-look-q__state' }, ` — ${t.skipped}`) : h('span', { class: 'adm-look-q__state', 'data-look-open-mark': '', hidden: picked(p) }, ` — ${t.askOpenMark}`),
        ),
        h('div', { class: 'adm-look-q__choices' }, ...choiceBtns, own, skip),
      );
      if (focus) el.querySelector<HTMLElement>(focus)?.focus();
    };
    draw();
    cards.set(q.id, el);
    return el;
  };

  const use = h(
    'button',
    {
      type: 'button',
      class: 'adm-btn adm-btn--primary',
      [HOLD_PRIMARY]: '',
      'data-look-use': '',
      onclick: () => {
        const open = openQuestions(o.questions, o.picks());
        if (open.length) {
          warn.hidden = false;
          const first = cards.get(open[0].id);
          first?.querySelector<HTMLElement>('button, input')?.focus();
          return;
        }
        o.onUse();
      },
    },
    t.useAnswers,
  );
  const skipAll = h('button', { type: 'button', class: 'adm-btn', 'data-look-skipall': '', onclick: () => o.onSkipAll() }, t.skipAll);
  const box = h(
    'section',
    { class: 'adm-section adm-look-ask', 'aria-labelledby': headId, 'data-look-ask': String(o.questions.length) },
    h('h2', { class: 'adm-h2', id: headId, tabindex: -1, 'data-look-ask-title': '' }, t.askTitle(o.questions.length)),
    h('p', { class: 'adm-help', id: LOOK_ASK_HELP_ID }, t.askHelp),
    o.filled ? h('p', { class: 'adm-help', 'data-look-ask-before': String(o.filled) }, t.askBefore) : null,
    left,
    ...o.questions.map(card),
    note,
    warn,
    near,
    h('div', { class: 'adm-card__actions adm-look-ask__actions' }, use, skipAll),
  );
  refresh();
  return box;
}
