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
export async function recheckEvent(root: HTMLElement, eventId: string): Promise<void> {
  const f = (name: string) => root.querySelector<HTMLElement>(`[data-f="${name}"]`)!;
  await afterFirstScreen();
  const [loaded, ev] = await Promise.all([fetchPostEvent(eventId), import('../../lib/post-event')]);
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
    ev.markEventGone(f('body'), builtEvent?.center_id);
    f('cta').hidden = true;
  } else if (builtEvent) redraw(builtEvent);
  root.dataset.evReady = '1';
}

/**
 * 설명회 상세(/events/{id}/ 의 article[data-event-detail])를 바로 보기 창에 넣었을 때(묶음 4): 상태 줄 · [참석 예약]을 지금 시각으로 다시 판정한다.
 * 상세 화면 스크립트(hub EventDetail.astro)와 같은 규칙 — 빈 응답이면 공개 끝남, 읽기 실패면 빌드 때 일정(data-event)으로.
 */
export async function recheckDetail(root: HTMLElement, eventId: string): Promise<void> {
  const q = (sel: string) => root.querySelector<HTMLElement>(sel);
  const [loaded, ev] = await Promise.all([fetchPostEvent(eventId), import('../../lib/post-event')]);
  const judge = (event: import('../../lib/post-event').PostEvent) => {
    const state = ev.eventState(event, Date.now());
    // 일시도 보는 때 기준으로(연도는 "올해가 아니면" — 빌드 때 굳은 글자는 해가 바뀌면 틀릴 수 있다)
    const date = q('[data-f="date"]');
    if (date) date.textContent = ev.eventWhen(event);
    const targetText = ev.eventTargetText(event);
    const targetEl = q('[data-f="target"]');
    const targetRow = q('[data-row="target"]');
    if (targetEl) targetEl.textContent = targetText ?? '';
    if (targetRow) targetRow.hidden = !targetText;
    const enrBox = q('[data-enrolled]');
    const enrNote = q('[data-f="enrolled-note"]');
    if (enrBox) enrBox.hidden = !event.enrolled_only;
    if (enrNote) enrNote.textContent = event.enrolled_only ? ev.enrolledNoticeText(event.kind) : '';
    const line = q('[data-f="state"]');
    if (line) {
      line.textContent = ev.eventStateText(event, state);
      line.dataset.state = state;
    }
    const reserve = q('[data-reserve]');
    if (reserve) reserve.hidden = state !== 'open';
    q('[data-reserve-link]')?.setAttribute('href', ev.eventReserveHref(event));
  };
  if (loaded.ok && loaded.data) judge(loaded.data);
  else if (loaded.ok) {
    const line = q('[data-f="state"]');
    if (line) {
      line.textContent = ev.EVENT_GONE_STATE;
      line.dataset.state = 'closed';
    }
    const gone = q('[data-gone]');
    if (gone) gone.hidden = false;
    const reserve = q('[data-reserve]');
    if (reserve) reserve.hidden = true;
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
