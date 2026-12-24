/**
 * 세 예약 화면(BookingForm)의 보내기 — 검사를 통과한 뒤의 길: 스팸 1단계 → inquiries.insert() → 접수 완료 화면(요약) · 실패 안내.
 * 첫 화면 JS 예산(docs/09, 센터 메인 24.7/25KB)을 덜려고 booking-client.ts 에서 떼어 늦게 받는 조각에 둔다(독립 채점 #254 권고 5).
 * 빈 칸 · 형식 검사(validateInquiry)는 booking-client 에 남아 받기를 기다리지 않고 곧바로 보인다.
 * 날짜 · 시간 맞추기 · 요약 · 다른 자녀(lib/booking-more.ts)도 이 조각으로 같이 받는다(아래 export *).
 */
import { loadToSend, submitInquiry, type InquiryInput, type UpcomingEvent } from '../../../lib/booking';
import {
  eventRejectText,
  fetchUpcomingEvent,
  fetchUpcomingEvents,
  spamCheck,
  toInquiryRow,
} from '../../../lib/booking-submit';
import { closedDayRejectText, endSend, fillWaitMs, holdSame, mapHref, rememberSubmit, repeatBlock, showSummary, showUnknown, startSend, SUBMIT_NOTICE as NOTICE, summaryEvent, summaryRows, waitBeforeSend } from '../../../lib/booking-more';
import { setNotice, setSending, showResult, storage, value } from './form-client';
import { phoneParts } from '../../../lib/booking-phone';

export * from '../../../lib/booking-more';

async function loadClient() {
  const { getSupabase } = await import('../../../lib/supabase');
  return getSupabase();
}

/** 고른 센터에서 신청할 수 있는 일정(설명회 참석 칸). 조회 실패는 null(화면은 "불러오지 못했습니다" + 다시 불러오기) */
export async function loadUpcoming(centerId: string) {
  return fetchUpcomingEvents(await loadClient().catch(() => null), centerId);
}

/** 주소(event=)로 고른 일정 하나(센터를 고르기 전 미리 보기 — 방문자 점검 1220 나-2). 없음 · 신청 불가 · 조회 실패는 null */
export async function loadEventPreview(id: string) {
  return fetchUpcomingEvent(await loadClient().catch(() => null), id);
}

/** 검사를 통과한 예약을 보낸다. onRejected: 설명회 신청을 DB 가 거절했을 때(목록 다시 불러오기) */
export async function sendBooking(c: {
  form: HTMLFormElement;
  submit: HTMLButtonElement;
  result: HTMLElement | null;
  notice: HTMLElement | null;
  submitError: HTMLElement | null;
  input: InquiryInput;
  loadedAt: number;
  centerName: string;
  /** 고른 센터 전화 글 — 마지막 자리를 놓친 설명회 신청 안내("방금 마감" + 센터 전화)에 넣는다 */
  centerPhone?: string;
  /** 고른 센터의 실제 전화(자리표시면 null) — 접수됐는지 모를 때 누를 수 있는 번호 */
  centerTel?: string | null;
  picked: UpcomingEvent | undefined;
  onRejected: () => void;
}): Promise<void> {
  const { form, result, input } = c;
  const row = toInquiryRow(input);
  const store = storage();
  // 연 뒤 3초 안에 누름(자동 채우기): 다시 누르게 하지 않고 남은 시간만 기다렸다 보낸다. 그동안 단추는 "접수 중…"으로 잠근다
  // (부르는 쪽 sending 표시로 두 번 눌러도 한 번만). 숨은 칸이 채워졌으면 기다리지 않는다(아래 honeypot)
  const wait = value(form, 'website').trim() === '' ? fillWaitMs(c.loadedAt, Date.now()) : 0;
  if (wait > 0) {
    // 기다리는 동안 칸 잠금 · 기다리는 사이 쪽을 떠났거나 양식이 사라졌으면 보내지 않음(waitBeforeSend)
    const go = await waitBeforeSend(form, wait, {
      onStart: () => {
        setSending(c.submit, true, NOTICE.waitLabel);
        setNotice(c.notice, NOTICE.waiting);
      },
      onEnd: () => {
        setNotice(c.notice, '');
        setSending(c.submit, false, NOTICE.waitLabel);
      },
    });
    if (!go) return;
  }
  const now = Date.now();
  // 1분 안에 같은 예약(학생 이름 · 종류 · 일정 · 센터가 모두 같음)만 막는다 — 다른 화면 · 새로 연 화면에서 보낸 것도 견준다(방문자 점검 1220 가-1)
  const block = repeatBlock(row, now, store);
  const verdict = spamCheck({
    honeypot: value(form, 'website'),
    loadedAt: c.loadedAt,
    now,
    lastSubmitAt: block ? now : null,
  });
  if (verdict === 'honeypot') {
    showResult(form, result);
    return;
  }
  if (verdict === 'too-fast' || verdict === 'repeat') {
    setNotice(c.notice, verdict === 'too-fast' ? NOTICE.tooFast : block === 'many' ? NOTICE.many : NOTICE.repeat);
    return;
  }

  setSending(c.submit, true, '예약 중…');
  // 보내는 코드를 못 받으면(회선 끊김) 요청이 나가지 않았으므로 "보내지 못했습니다" + 센터 전화
  const client = await loadToSend(form, loadClient);
  if (!client) {
    setSending(c.submit, false, '예약 중…');
    return;
  }
  const center = { name: c.centerName, phone: c.centerTel ?? null };
  // 앞서 보낸 같은 예약의 결과를 아직 모르면 내보내지 않는다(두 번 접수 막기, PR 336 재채점 E1)
  if (holdSame(form, row, center, store)) {
    setSending(c.submit, false, '예약 중…');
    return;
  }
  const flight = startSend(row, center, Date.now(), store);
  const outcome = await submitInquiry(client, row);
  if (outcome.ok) rememberSubmit(row, Date.now(), store);
  endSend(flight, outcome.unknown ? 'unknown' : 'done', Date.now(), store);
  setSending(c.submit, false, '예약 중…');

  if (outcome.ok) {
    if (result) showSummary(result, summaryRows(row, c.centerName, c.picked ? summaryEvent(c.picked) : null), mapHref(row));
    showResult(form, result);
    return;
  }
  console.warn('[BookingForm] 예약 전송 실패:', outcome.error);
  if (outcome.unknown) {
    showUnknown(form, center);
    return;
  }
  // 설명회 신청을 DB 가 거절함(마감 · 신청 기간 지남 · 비공개 · 다른 센터, docs/06 "설명회 신청 조건"): 까닭을 알리고 목록을 다시 불러온다
  // 정원이 차서 막 닫힌 일정(마지막 자리를 놓침)은 "방금 마감" + 고른 센터 전화(lib/booking eventFullText — 네 예약 화면 같은 글)
  // 진단 테스트 · 상담: 서버가 정기 휴무로 거절함(센터 정보에서 휴무 요일을 바꾼 뒤 사이트 반영 전 — 채점 #269 권고 R2)
  const rejected = input.kind === 'event' ? eventRejectText(outcome.error, c.centerPhone) : closedDayRejectText(outcome.error);
  const reason = form.querySelector<HTMLElement>('[data-submit-reason]');
  const generic = form.querySelector<HTMLElement>('[data-submit-generic]');
  if (reason) {
    // 정원 마감 안내의 센터 번호는 한 덩어리(방문자 점검 1220 가-1)
    reason.replaceChildren(...phoneParts(rejected ?? '', c.centerPhone));
    reason.hidden = !rejected;
  }
  if (generic) generic.hidden = Boolean(rejected);
  if (rejected && input.kind === 'event') c.onRejected();
  if (c.submitError) {
    c.submitError.hidden = false;
    c.submitError.scrollIntoView({ block: 'center' });
  }
}
