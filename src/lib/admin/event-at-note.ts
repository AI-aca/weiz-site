/**
 * 일시 칸 아래 한 줄: 고른 일시를 요일까지 글로 보이고("2027. 01. 15.(금) 14:00"), 이미 지난 날짜면 그 자리에서 알린다.
 * 날짜 칸은 기기마다 "01/15/2026"처럼 보여 연도 · 요일을 잘못 고른 것을 알아보기 어렵다(관리자 상황 따라가기 12-25 (라) 일정 날짜를 잘못 넣음).
 * 막지는 않는다 — 공개할 때 한 번 더 묻는 것은 ./publish-check.ts pastEventHits.
 */
import { formatEventAt, fromKstInput, h } from './dom';

export const PAST_AT_TEXT = '이미 지난 날짜입니다. 연도와 날짜를 다시 보세요.';

export function eventAtNote(input: HTMLInputElement, now: () => number = Date.now): HTMLElement {
  const el = h('p', { class: 'adm-help', role: 'status', 'data-event-at-note': '' });
  const sync = () => {
    // 연도를 치는 중(0002 · 0020 …)에는 말하지 않는다
    const iso = input.value >= '2000' ? fromKstInput(input.value) : null;
    const past = iso !== null && Date.parse(iso) < now();
    el.dataset.eventAtNote = iso === null ? '' : past ? 'past' : 'ok';
    el.hidden = iso === null;
    const text = iso === null ? '' : formatEventAt(iso);
    if ((el.textContent ?? '').startsWith(text) && text && Boolean(el.querySelector('strong')) === past) return;
    el.replaceChildren(...(text ? [text] : []), ...(past ? [' — ', h('strong', {}, PAST_AT_TEXT)] : []));
  };
  input.addEventListener('change', sync);
  sync();
  return el;
}
