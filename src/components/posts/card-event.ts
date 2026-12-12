/**
 * 설명회·간담회 안내 글 카드의 신청 상태 · 마감일 · [참석 예약](계획서 Ux8Kd3Rp6Tn2Wq5 묶음 1) — 빌드(PostCard.astro)와 브라우저가 같이 쓴다.
 * - 신청 받는 중: "신청 받는 중 · 5월 13일(목) 마감" + [참석 예약](누르면 바로 보기 창 안 예약 양식, 스크립트가 없으면 /reserve/).
 * - 신청 마감 · 끝난 행사: "신청 마감" · "마감 · 끝난 행사", 예약 단추 없음.
 * 판정은 src/lib/post-event.ts(글 화면 · 설명회 상세와 같은 규칙). 브라우저는 지금 시각으로 다시 판정한다(빌드 뒤 마감 · 지남).
 */
import { eventReserveHref, eventState, eventStateText, toPostEvent, type EventState, type PostEvent } from '../../lib/post-event';

export function cardEventText(e: PostEvent, state: EventState): string {
  if (state === 'past') return '마감 · 끝난 행사';
  return eventStateText(e, state);
}

/** 카드 아래 칸 그리기. event 가 없으면(일정 없음 · 공개 끝남) 칸을 감춘다. */
export function applyCardEvent(li: HTMLElement, event: PostEvent | null, now = Date.now()): void {
  const box = li.querySelector<HTMLElement>('[data-slot="ev"]');
  if (!box) return;
  li.classList.toggle('pcard--ev', Boolean(event));
  box.hidden = !event;
  if (!event) {
    li.removeAttribute('data-ev');
    return;
  }
  li.dataset.ev = JSON.stringify(event);
  const state = eventState(event, now);
  const text = box.querySelector<HTMLElement>('[data-slot="ev-state"]');
  if (text) {
    text.textContent = cardEventText(event, state);
    text.dataset.state = state;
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
