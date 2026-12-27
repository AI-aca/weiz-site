/**
 * 설명회·간담회 안내 글 카드의 신청 상태 · 마감일 · [참석 예약](계획서 Ux8Kd3Rp6Tn2Wq5 묶음 1) — 빌드(PostCard.astro)와 브라우저가 같이 쓴다.
 * - 신청 받는 중: "신청 받는 중 · 5월 13일(목) 마감" + [참석 예약](누르면 바로 보기 창 안 예약 양식, 스크립트가 없으면 /reserve/).
 * - 신청 마감 · 끝난 행사: "신청 마감" · "마감 · 끝난 행사", 예약 단추 없음.
 * 판정은 src/lib/post-event.ts(글 화면 · 설명회 상세와 같은 규칙). 브라우저는 지금 시각으로 다시 판정한다(빌드 뒤 마감 · 지남).
 */
import { eventDayText, eventReserveHref, eventState, eventStateText, splitYearDate, toPostEvent, type EventState, type PostEvent } from '../../lib/post-event';

export function cardEventText(e: PostEvent, state: EventState): string {
  if (state === 'past') return '마감 · 끝난 행사';
  return eventStateText(e, state);
}

/** 해가 다른 마감("신청 받는 중 · 2099년 12월 30일(수) 마감")인지 — 넓은 화면의 좁은 칸에서 시각까지([data-time]) 붙으면 꺾는 자리가 다르다(card-event.css · events-card.css) */
export const cardEventLong = (text: string): boolean => /\d년 /.test(text);

/**
 * 글 카드 상태 글을 [앞, 한 덩어리, 뒤]로 나눈다(홀수 번째를 .nb 로 묶는다). 시각이 없는 마감은 "날짜 + 마감"이 한 덩어리 — "마감" 두 글자만 한 줄에 남지 않고,
 * 덩어리가 단추 옆에 들지 않으면 단추가 내려간다(card-event.css). 시각이 있으면 해가 붙은 날짜만 묶는다("10:30 마감"은 아랫줄로 갈 수 있다).
 */
export function cardEventParts(text: string): string[] {
  const m = /^(.*· )([^:·]+ 마감)$/.exec(text);
  return m ? [m[1], m[2]] : splitYearDate(text);
}

/** 상태 글을 채운다 — 묶음 글자(.nb)는 빌드 때 모양과 같게(통합 일정 카드 EventList.astro 는 날짜만, 글 카드 PostCard.astro 는 cardEventParts) */
export function fillState(el: HTMLElement, text: string, state: EventState, parts = splitYearDate(text)): void {
  el.replaceChildren(...parts.map((v, i) => (i % 2 ? Object.assign(document.createElement('span'), { className: 'nb', textContent: v }) : v)));
  el.dataset.state = state;
  el.toggleAttribute('data-long', cardEventLong(text));
  el.toggleAttribute('data-time', text.includes(':'));
}

/** 카드 아래 칸 그리기. event 가 없으면(일정 없음 · 공개 끝남) 칸을 뺀다. */
export function applyCardEvent(li: HTMLElement, event: PostEvent | null, now = Date.now()): void {
  const box = li.querySelector<HTMLElement>('[data-slot="ev"]');
  if (!box) return;
  li.classList.toggle('pcard--ev', Boolean(event));
  if (!event) {
    li.removeAttribute('data-ev');
    box.remove();
    return;
  }
  box.hidden = false;
  li.dataset.ev = JSON.stringify(event);
  // 날짜 자리는 올린 날이 아니라 행사 날짜(목록에서 언제 하는지 바로 보이게 — 올린 날은 글 화면에)
  const day = li.querySelector<HTMLElement>('[data-slot="date"]');
  if (day) {
    day.textContent = eventDayText(event, now);
    day.setAttribute('datetime', event.event_at);
  }
  const state = eventState(event, now);
  const text = box.querySelector<HTMLElement>('[data-slot="ev-state"]');
  if (text) {
    const line = cardEventText(event, state);
    fillState(text, line, state, cardEventParts(line));
  }
  const btn = box.querySelector<HTMLAnchorElement>('[data-slot="ev-reserve"]');
  if (btn) {
    btn.hidden = state !== 'open';
    btn.setAttribute('href', eventReserveHref(event));
  }
}

/** 빌드 때 그린 카드(data-ev)를 지금 시각으로 다시 판정한다. */
export function judgeCards(root: ParentNode, now = Date.now()): void {
  for (const li of root.querySelectorAll<HTMLElement>('[data-ev]')) {
    let event: PostEvent | null = null;
    try {
      event = toPostEvent(JSON.parse(li.dataset.ev ?? 'null'));
    } catch {
      event = null;
    }
    if (event) applyCardEvent(li, event, now);
  }
}
