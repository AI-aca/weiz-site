/**
 * 일시 칸 아래 한 줄: 고른 일시를 요일까지 글로 보이고("2027. 01. 15.(금) 14:00"), 이미 지났으면 그 자리에서 알린다.
 * 날짜 칸은 기기마다 "01/15/2026"처럼 보여 연도 · 요일을 잘못 고른 것을 알아보기 어렵다(관리자 상황 따라가기 12-25 (라) 일정 날짜를 잘못 넣음).
 * 막지는 않는다 — 공개할 때 한 번 더 묻는 것은 ./publish-check.ts pastEventHits. 지났는지는 그 규칙(eventPast)과 같다:
 * 끝 시각이 있으면 끝, 없으면 시작이 지금보다 앞일 때만. 오늘 안에서 지났으면 "날짜"가 아니라 "시각"이라고 말한다.
 */
import { formatEventAt, fromKstInput, h } from './dom';
import { eventPast } from './publish-check';

export const PAST_AT_TEXT = { day: '이미 지난 날짜입니다. 연도와 날짜를 다시 보세요.', time: '이미 지난 시각입니다. 시각을 다시 보세요.' } as const;

/** end: 끝 시각(ISO, 없으면 null) · watch: 끝 시각 칸(바뀌면 다시 본다) */
export function eventAtNote(input: HTMLInputElement, o: { end?: () => string | null; watch?: readonly HTMLElement[] } = {}): HTMLElement {
  const el = h('p', { class: 'adm-help', role: 'status', 'data-event-at-note': '' });
  const sync = () => {
    // 연도를 치는 중(0002 · 0020 …)에는 말하지 않는다
    const iso = input.value >= '2000' ? fromKstInput(input.value) : null;
    const past = iso === null ? null : eventPast(iso, o.end?.() ?? null);
    el.dataset.eventAtNote = iso === null ? '' : past ? 'past' : 'ok';
    el.hidden = iso === null;
    const text = iso === null ? '' : formatEventAt(iso);
    if (text && el.textContent === `${text}${past ? ` — ${PAST_AT_TEXT[past]}` : ''}`) return;
    el.replaceChildren(...(text ? [text] : []), ...(past ? [' — ', h('strong', {}, PAST_AT_TEXT[past])] : []));
  };
  for (const field of [input, ...(o.watch ?? [])]) field.addEventListener('change', sync);
  sync();
  return el;
}
