/**
 * 세 예약 화면(BookingForm)의 보내기 — 검사를 통과한 뒤의 길: 스팸 1단계 → inquiries.insert() → 접수 완료 화면(요약) · 실패 안내.
 * 첫 화면 JS 예산(docs/09, 센터 메인 24.7/25KB)을 덜려고 booking-client.ts 에서 떼어 늦게 받는 조각에 둔다(독립 채점 #254 권고 5).
 * 빈 칸 · 형식 검사(validateInquiry)는 booking-client 에 남아 받기를 기다리지 않고 곧바로 보인다.
 * 날짜 · 시간 맞추기 · 요약 · 다른 자녀(lib/booking-more.ts)도 이 조각으로 같이 받는다(아래 export *).
 */
import {
  eventRejectText,
  fetchUpcomingEvents,
  readLastSubmit,
  spamCheck,
  submitInquiry,
  toInquiryRow,
  writeLastSubmit,
  type InquiryInput,
  type UpcomingEvent,
} from '../../../lib/booking';
import { allowRepeat, closedDayRejectText, rememberSubmit, showSummary, SUBMIT_NOTICE as NOTICE, summaryEvent, summaryRows } from '../../../lib/booking-more';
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
  picked: UpcomingEvent | undefined;
  onRejected: () => void;
}): Promise<void> {
  const { form, result, input } = c;
  const row = toInquiryRow(input);
  const store = storage();
  const now = Date.now();
  const verdict = spamCheck({
    honeypot: value(form, 'website'),
    loadedAt: c.loadedAt,
    now,
    // 이 화면에서 보낸 것과 내용이 모두 다르면(다른 자녀) 1분 제한을 보지 않는다(1분 안 건수 상한). 같은 내용 · 새로 고친 화면은 전처럼 막는다
    lastSubmitAt: allowRepeat(row, now) ? null : readLastSubmit(store),
  });
  if (verdict === 'honeypot') {
    showResult(form, result);
    return;
  }
  if (verdict === 'too-fast' || verdict === 'repeat') {
    setNotice(c.notice, verdict === 'too-fast' ? NOTICE.tooFast : NOTICE.repeat);
    return;
  }

  setSending(c.submit, true, '예약 중…');
  const outcome = await submitInquiry(await loadClient(), row);
  setSending(c.submit, false, '예약 중…');

  if (outcome.ok) {
    writeLastSubmit(store, Date.now());
    rememberSubmit(row);
    if (result) showSummary(result, summaryRows(row, c.centerName, c.picked ? summaryEvent(c.picked) : null));
    showResult(form, result);
    return;
  }
  console.warn('[BookingForm] 예약 전송 실패:', outcome.error);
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
