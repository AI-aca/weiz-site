/**
 * 설명회·간담회 안내 글 일정 다시 판정 — 정적 글 화면(PostArticle.astro)과 바로 보기 창(modal.ts)이 함께 쓴다.
 */
import { afterFirstScreen } from '../../lib/lazy-data';
import { fetchPostEvent } from '../../lib/posts-data';

/**
 * 정적 글(설명회·간담회 안내 글): 빌드 때 그린 일정 상자 · 아래 칸을 브라우저에서 다시 읽은 일정과 지금 시각으로 다시 그린다
 * (빌드 뒤 신청 마감 · 행사가 지나도 다음 빌드까지 예약 버튼이 남지 않게).
 * - 첫 화면(load · 첫 그리기 · 한가해짐) 뒤에 읽는다: supabase 조각을 첫 그리기 전에 받으면 LCP 가 늦어졌다(채점 stage5 8-1, 231 · 234 LCP 4.3~4.6s).
 * - 빈 응답(내려감 · 지워짐): 참석 예약 단추를 없애고 "공개 끝남"을 알린다.
 * - 읽기 실패(네트워크 · 500 · 설정 없음): 빌드 때 일정(data-event)으로 지금 시각에 다시 판정한다(마감 · 끝남은 기기 시계로라도 반영).
 */
/**
 * 창에 넣자마자(다시 읽기 전) 받은 글 · 상세의 일정 상자를 지금 시각 · 지금 화면(data-ev-center)에 맞게 한 번 그린다 —
 * 통합 글을 센터 화면 위 창에서 열어도 통합 일정표로 가는 링크가 잠깐이라도 보이지 않게.
 */
export async function settleEvent(root: HTMLElement): Promise<void> {
  const ev = await import('../../lib/post-event-box');
  let event = null;
  try {
    event = ev.toPostEvent(JSON.parse(root.dataset.event ?? 'null'));
  } catch {
    event = null;
  }
  if (!event) return;
  const state = ev.eventState(event, Date.now());
  const host = root.querySelector<HTMLElement>('[data-ev-host]');
  if (host) ev.redrawEventBox(host, event, state);
  else ev.redrawEvent(root.querySelector<HTMLElement>('[data-f="body"]')!, event, state);
}

export async function recheckEvent(root: HTMLElement, eventId: string): Promise<void> {
  const f = (name: string) => root.querySelector<HTMLElement>(`[data-f="${name}"]`)!;
  await afterFirstScreen();
  const [loaded, ev] = await Promise.all([fetchPostEvent(eventId), import('../../lib/post-event-box')]);
  const redraw = (event: import('../../lib/post-event').PostEvent) => {
    const state = ev.eventState(event, Date.now());
    ev.redrawEvent(f('body'), event, state);
    f('ended').hidden = state !== 'past';
    f('cta').hidden = true;
  };
  let built: unknown = null;
  try {
    built = JSON.parse(root.dataset.event ?? 'null');
  } catch {
    built = null;
  }
  const builtEvent = ev.toPostEvent(built);
  if (loaded.ok && loaded.data) redraw(loaded.data);
  else if (loaded.ok) {
    ev.markEventGone(f('body'));
    f('cta').hidden = true;
  } else if (builtEvent) redraw(builtEvent);
  root.dataset.evReady = '1';
}

/**
 * 안내 글 없는 일정의 상세(article[data-event-detail])를 바로 보기 창에 넣었을 때(묶음 4): 일정 상자(상태 · [참석 예약])를 지금 시각으로 다시 그린다.
 * 상세 화면 스크립트(hub EventDetail.astro)와 같은 규칙 · 같은 부품(post-event-box.ts redrawEventBox — 글 안 일정 상자와 같음, 화면 통일 가2) —
 * 빈 응답이면 공개 끝남, 읽기 실패면 빌드 때 일정(data-event)으로.
 */
export async function recheckDetail(root: HTMLElement, eventId: string): Promise<void> {
  const host = root.querySelector<HTMLElement>('[data-ev-host]');
  const [loaded, ev] = await Promise.all([fetchPostEvent(eventId), import('../../lib/post-event-box')]);
  const judge = (event: import('../../lib/post-event').PostEvent) => {
    if (host) ev.redrawEventBox(host, event, ev.eventState(event, Date.now()));
  };
  if (loaded.ok && loaded.data) judge(loaded.data);
  else if (loaded.ok) {
    if (host) ev.markEventBoxGone(host);
  } else {
    let built: unknown = null;
    try {
      built = JSON.parse(root.dataset.event ?? 'null');
    } catch {
      built = null;
    }
    const event = ev.toPostEvent(built);
    if (event) judge(event);
  }
  root.dataset.evReady = '1';
}
