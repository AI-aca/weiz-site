/**
 * 걸음 표시 줄(.adm-steps) 한 벌 — 글 만들기 · 자료로 만들기 · 공개 글 수정 요청이 같이 쓴다.
 * 좁은 화면(768px 아래)에는 번호 동그라미만 보이고 지금 걸음 이름 하나만 "3/7 확인" 꼴로 줄 아래에 보인다(PR #323 채점 B1 — 360 에서 이름이 두 줄로 접혔다).
 * 다른 걸음 이름은 눈에만 숨기고(.adm-steps__label) 스크린리더는 모든 걸음 이름 · 끝남 · 건너뜀 · 지금 걸음(aria-current)을 그대로 읽는다.
 * "3/7"은 CSS 가 만든 글자(번호 · data-total)라 DOM 글자에 들어가지 않는다(걸음 이름 글자는 그대로).
 */
import { h } from './dom';

export interface NavStep {
  key: string;
  label: string;
  /** 이 글에는 없는 걸음(자리만 지켜 번호가 바뀌지 않게) */
  skip?: boolean;
}

export const STEP_NAV_TEXT = {
  done: ' (끝남)',
  skip: ' (이 글은 건너뜀)',
} as const;

export function stepNavList(o: { label: string; steps: readonly NavStep[]; at: number; done?: (i: number) => boolean }): HTMLOListElement {
  const total = o.steps.length;
  return h(
    'ol',
    { class: 'adm-steps', 'aria-label': o.label, 'data-step-nav': '' },
    o.steps.map((s, i) => {
      const done = !s.skip && (o.done ? o.done(i) : i < o.at);
      return h(
        'li',
        {
          'data-done': done,
          'data-skip': s.skip === true,
          'aria-current': i === o.at ? 'step' : undefined,
          'data-step': s.key,
        },
        h('span', { class: 'adm-steps__label', 'data-total': String(total) }, s.label),
        done ? h('span', { class: 'sr-only' }, STEP_NAV_TEXT.done) : null,
        s.skip ? h('span', { class: 'sr-only' }, STEP_NAV_TEXT.skip) : null,
      );
    }),
  ) as HTMLOListElement;
}
