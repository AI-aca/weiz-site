/**
 * 사람 이름 물음 상자(PR #89 4차 — docs/07 "이름 검사 방침"). 글 만들기 화면의 AI 칸(screens/write.ts)이 쓴다.
 *
 * 의심 낱말마다 한 줄: 낱말 · 어느 칸 · 앞뒤 문맥 + [이름입니다 · 가리고 보냅니다] [이름이 아닙니다]. 답하면 그 줄은 답과 [답 바꾸기]로 바뀐다.
 * "모두 아님" 단추는 두지 않는다(하나씩 보고 답하게). 답은 부르는 쪽이 메모리에만 둔다(ai-write.ts NameAnswers — 기기 보관본에 넣지 않음).
 *
 * 화면 모양을 이렇게 정한 근거:
 *   - 360px 먼저: 낱말 · 문맥 · 단추를 세로로 쌓고, 단추 두 개는 한 줄에 다 들어가지 않으면 줄을 바꾼다(가로 넘침 없음). 단추 높이는 공용 .adm-btn(44px).
 *   - 물음은 [AI 로 글 만들기] 바로 위(메모 칸 아래)에 둔다 — 누른 자리에서 바로 보이고, 답한 뒤 같은 단추를 다시 누른다(자동으로 보내지 않음: 사람이 보낼 때를 정함).
 *   - 화면 읽기: 상자는 role=group + 제목, 남은 수는 role=status(답할 때마다 읽힘), 단추는 aria-describedby 로 "낱말 · 칸 · 문맥" 줄을 함께 읽는다.
 *   - 답을 기다리는 동안 화면의 진한 단추는 이 상자의 답 단추뿐(./ask-hold.ts — 부르는 화면이 onDrawn · 그릴 때 applyHold). 안내 글 id 는 막힌 [다음]의 까닭.
 *   - 키보드: 모두 <button>. 답하면 다음 답하지 않은 줄의 첫 단추로, 다 답했으면 방금 줄의 [답 바꾸기]로 초점을 옮긴다(초점이 사라지지 않게).
 */
import { h, uid } from './dom';
import { ASK_FIELD_LABEL, answerOf, type AskAnswer, type AskItem, type NameAnswers } from './ai-write';

export interface AskBoxText {
  title: string;
  help: string;
  yes: string;
  no: string;
  askedYes: string;
  askedNo: string;
  change: string;
  left: (n: number) => string;
  done: string;
  /** 남은 낱말을 한 번에 "이름"으로(셋 넘게 남았을 때만 보인다). 없으면 단추 없음 */
  allYes?: (n: number) => string;
  where: (field: string) => string;
}

export interface AskBoxOptions {
  /** data-ai-ask 값(input = 보내기 전 · output = AI 가 쓴 문장) */
  kind: 'input' | 'output';
  items: readonly AskItem[];
  text: AskBoxText;
  /** 지금 답(부를 때마다 읽는다) */
  answers: () => NameAnswers;
  /** 답 바꾸기. 'self' 를 돌려주면 상자가 스스로 다시 그리고 초점을 옮긴다. 'outside' 면 부르는 쪽이 화면을 다시 그리고 focusAsk 를 부른다 */
  onAnswer: (key: string, v: AskAnswer) => 'self' | 'outside';
  /** 다시 그린 뒤(답할 때마다) — 화면 단추 모양 맞추기(./ask-hold.ts applyHold) */
  onDrawn?: () => void;
}

/** 물음 줄의 초점 옮기기: 답하지 않은 줄의 첫 단추 → 없으면 key 줄의 [답 바꾸기] */
export function focusAsk(root: ParentNode, kind: 'input' | 'output', key: string | null): void {
  const box = root.querySelector<HTMLElement>(`[data-ai-ask="${kind}"]`);
  if (!box) return;
  const open = box.querySelector<HTMLElement>('[data-ai-ask-answer=""] [data-action="ask-yes"]');
  const rows = [...box.querySelectorAll<HTMLElement>('[data-ai-ask-item]')];
  const row = rows.find((r) => r.dataset.aiAskItem === key) ?? rows[0];
  const el = open ?? row?.querySelector<HTMLElement>('[data-action="ask-change"]');
  if (!el) return;
  el.focus({ preventScroll: true });
  revealAbove(el.parentElement ?? el, box);
}

/**
 * 물음 상자의 단추 줄이 아래 고정 줄([data-post-actions] — [직접 쓰기] · [자료 읽기] 등)에 가리지 않게 필요한 만큼만 굴린다
 * (PR 331 채점 −1: block:'center' 로 키 큰 상자를 가운데 두면 아래 단추가 띠 밑에 들어갔다 — 360 · 1280).
 * 상자가 띠 위 화면에 통째로 들어가면 상자 전체를, 아니면 target(초점 간 단추의 줄)을 띠 위 12px · 화면 위 8px 안에 둔다.
 */
export function revealAbove(target: HTMLElement | null | undefined, box?: HTMLElement | null): void {
  if (!target) return;
  const bar = [...document.querySelectorAll<HTMLElement>('[data-post-actions]')].find((b) => b.getClientRects().length > 0);
  const limit = Math.min(bar ? bar.getBoundingClientRect().top : window.innerHeight, window.innerHeight) - 12;
  const fit = (r: DOMRect) => (r.bottom > limit ? r.bottom - limit : r.top < 8 ? r.top - 8 : 0);
  const b = box?.getBoundingClientRect();
  const dy = b && b.height <= limit - 8 ? fit(b) : fit(target.getBoundingClientRect());
  if (dy) window.scrollBy({ top: dy, behavior: 'instant' });
}

export function askBox(o: AskBoxOptions): HTMLElement {
  const titleId = uid('ask');
  const box = h('section', { class: 'adm-ask', role: 'group', 'aria-labelledby': titleId, 'data-ai-ask': o.kind });
  const draw = () => {
    const a = o.answers();
    const open = o.items.filter((x) => answerOf(a, x.key) === null).length;
    box.replaceChildren(
      h('h3', { class: 'adm-ask__title', id: titleId }, o.text.title),
      h('p', { class: 'adm-help', id: `${titleId}-help`, 'data-ai-ask-help': '' }, o.text.help),
      h('p', { class: 'adm-ask__left', role: 'status', 'data-ai-ask-left': String(open) }, open ? o.text.left(open) : o.text.done),
      ...(open > 3 && o.text.allYes ? [h('div', { class: 'adm-ask__btns' }, h('button', { type: 'button', class: 'adm-btn', 'data-action': 'ask-all-yes', onclick: allYes }, o.text.allYes(open)))] : []),
      h('ul', { class: 'adm-ask__list' }, o.items.map((x) => row(x, answerOf(a, x.key)))),
    );
    o.onDrawn?.();
  };
  const allYes = () => {
    const left = o.items.filter((x) => answerOf(o.answers(), x.key) === null);
    left.slice(0, -1).forEach((x) => o.onAnswer(x.key, 'yes'));
    const last = left.at(-1);
    if (last) answer(last.key, 'yes');
  };
  const answer = (key: string, v: AskAnswer) => {
    if (o.onAnswer(key, v) === 'self') {
      draw();
      focusAsk(box.parentElement ?? box, o.kind, key);
    }
  };
  const row = (x: AskItem, ans: AskAnswer) => {
    const qId = uid('askq');
    // 모르는 칸 이름(영어 안쪽 이름)은 그대로 보이지 않게 쉬운 말로. 이미 한글 이름으로 온 칸(자료로 만들기 "요점 1")은 그대로
    const field = ASK_FIELD_LABEL[x.field] ?? (/[가-힣]/.test(x.field) ? x.field : '넣은 글');
    const q = h(
      'div',
      { id: qId, class: 'adm-ask__q' },
      h('p', { class: 'adm-ask__word' }, h('strong', {}, `"${x.word}"`), ` — ${o.text.where(field)}`),
      x.before || x.after ? h('p', { class: 'adm-ask__ctx' }, x.before, h('mark', {}, x.word), x.after) : null,
    );
    const btn = (label: string, action: string, v: AskAnswer, primary = false) =>
      h('button', { type: 'button', class: `adm-btn${primary ? ' adm-btn--primary' : ''}`, 'data-action': action, 'aria-describedby': qId, onclick: () => answer(x.key, v) }, label);
    return h(
      'li',
      { class: 'adm-ask__item', 'data-ai-ask-item': x.key, 'data-ai-ask-answer': ans ?? '' },
      q,
      ans === null
        ? h('div', { class: 'adm-ask__btns' }, btn(o.text.yes, 'ask-yes', 'yes', true), btn(o.text.no, 'ask-no', 'no'))
        : h(
            'div',
            { class: 'adm-ask__btns' },
            h('p', { class: 'adm-ask__ans', 'data-ai-ask-done': ans }, ans === 'yes' ? o.text.askedYes : o.text.askedNo),
            btn(o.text.change, 'ask-change', null),
          ),
    );
  };
  draw();
  return box;
}
