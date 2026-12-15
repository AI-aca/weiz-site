/**
 * BookingForm 브라우저 동작(docs/06 A).
 * - 예약 종류에 따라 설명회·상담 방식·희망 일시 칸을 보이거나 숨긴다.
 * - 통합 양식은 센터를 바꾸면 동의문 법인명·방침 링크·전화 안내를 바꾼다.
 * - 제출: 검증 → 스팸 1단계 → inquiries.insert() → 접수 완료 화면.
 */
import {
  eventLabel,
  eventPickText,
  eventRejectText,
  fetchUpcomingEvents,
  INTEREST_OTHER,
  isKind,
  isSunday,
  localDateString,
  readLastSubmit,
  reserveTitle,
  spamCheck,
  submitInquiry,
  telHref,
  toInquiryRow,
  validateInquiry,
  writeLastSubmit,
  type InquiryInput,
  type UpcomingEvent,
} from '../../../lib/booking';
import { euroRo } from '../../../lib/josa';
import { checked, clearOnEdit, control, setNotice, setSending, showErrors, showResult, storage, value } from './form-client';

interface CenterInfo {
  id: string;
  name: string;
  corp: string;
  /** corp 가 운영 DB 값인지(자리표시면 false) — 맞으면 data-db-text(검사 10 · npm run fonts 의 DB 글자 구분) */
  corpDb: boolean;
  phone: string | null;
  phoneText: string;
}

/** T2 가 센터 페이지에서 저장하는 "마지막으로 본 센터"(docs/05). */
const LAST_CENTER_KEY = 'weiz.center';

const NOTICE = {
  tooFast: '입력 내용을 확인한 뒤 잠시 후 다시 눌러 주세요.',
  repeat: '방금 예약이 접수되었습니다. 다시 보내시려면 1분 뒤에 시도해 주세요.',
  eventUnavailable: '주소에 담긴 설명회·간담회는 이 센터에서 지금 신청할 수 없습니다(신청 마감 · 끝남 · 공개 끝남).',
};

/** 설명회 목록 조회 실패(0건과 다름) — 창 안 예약(posts/reserve.ts NOTICE.loadFail)과 같은 글 */
export const EVENTS_LOAD_FAIL = '설명회·간담회 일정을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.';

/** supabase-js 는 설명회 목록·제출이 필요할 때 불러온다(첫 화면 JS 에 넣지 않음, docs/09). */
async function loadClient() {
  const { getSupabase } = await import('../../../lib/supabase');
  return getSupabase();
}

function readCenters(root: HTMLElement): CenterInfo[] {
  try {
    const parsed: unknown = JSON.parse(root.dataset.centers ?? '[]');
    return Array.isArray(parsed) ? (parsed as CenterInfo[]) : [];
  } catch {
    return [];
  }
}

/** 관심 분야에서 고른 값(기타 포함) */
function interestPicks(form: HTMLFormElement): string[] {
  return [...form.querySelectorAll<HTMLInputElement>('input[name="interest"]:checked')].map((c) => c.value);
}

/** 기타를 고르면 한 줄 글 칸을 보이고, 풀면 숨긴다(숨은 글은 formatInterest 가 보내지 않음). */
function bindInterestOther(form: HTMLFormElement): void {
  const box = form.querySelector<HTMLElement>('[data-interest-other]');
  const toggle = form.querySelector<HTMLInputElement>(`input[name="interest"][value="${INTEREST_OTHER}"]`);
  if (!box || !toggle) return;
  const sync = () => {
    box.hidden = !toggle.checked;
  };
  toggle.addEventListener('change', () => {
    sync();
    if (toggle.checked) box.querySelector<HTMLInputElement>('input')?.focus();
  });
  sync();
}

function init(root: HTMLElement): void {
  const form = root.querySelector<HTMLFormElement>('[data-booking-form]');
  const result = root.querySelector<HTMLElement>('[data-booking-result]');
  const submit = form?.querySelector<HTMLButtonElement>('[data-submit]');
  if (!form || !submit) return;

  const loadedAt = Date.now();
  const centers = readCenters(root);
  const centerIds = centers.map((c) => c.id);
  const kindSelect = control(form, 'kind') as HTMLSelectElement | null;
  const centerControl = control(form, 'center_id');
  const eventSelect = control(form, 'event_id') as HTMLSelectElement | null;
  const eventStatus = form.querySelector<HTMLElement>('[data-event-status]');
  const eventRetry = form.querySelector<HTMLButtonElement>('[data-event-retry]');
  const dateInput = control(form, 'preferred_date') as HTMLInputElement | null;
  const sundayHint = form.querySelector<HTMLElement>('[data-sunday-hint]');
  const notice = form.querySelector<HTMLElement>('[data-form-notice]');
  const submitError = form.querySelector<HTMLElement>('[data-submit-error]');

  const currentCenter = (): CenterInfo | undefined => centers.find((c) => c.id === centerControl?.value);

  // ── 미리 선택: ?center=&type=&event= (readQuery) → 마지막으로 본 센터 ──
  // event: 설명회 상세의 [설명회 참석 예약]이 넘기는 설명회 id. 목록을 불러온 뒤 그 설명회를 고른다.
  let pendingEventId = '';
  if (root.dataset.readQuery === 'true') {
    const params = new URLSearchParams(window.location.search);
    pendingEventId = params.get('event') ?? '';
    const qCenter = params.get('center');
    const qType = params.get('type');
    if (qCenter && centerIds.includes(qCenter) && centerControl instanceof HTMLSelectElement) {
      centerControl.value = qCenter;
    }
    if (kindSelect && isKind(qType)) kindSelect.value = qType;
  }
  if (centerControl instanceof HTMLSelectElement && centerControl.value === '') {
    try {
      const last = storage()?.getItem(LAST_CENTER_KEY);
      if (last && centerIds.includes(last)) centerControl.value = last;
    } catch {
      // 저장소가 막힌 브라우저: 미리 선택 없이 진행
    }
  }

  // ── 설명회 목록 ──
  let eventsFor: string | null = null;
  let eventsRequest = 0;
  /** 지금 고르기 칸에 든 설명회(id → 일정) — 고른 설명회 줄(M6)을 그린다 */
  let listed = new Map<string, UpcomingEvent>();
  const eventPick = form.querySelector<HTMLElement>('[data-event-pick]');
  const showPick = () => {
    if (!eventPick) return;
    const picked = eventSelect ? listed.get(eventSelect.value) : undefined;
    eventPick.hidden = !picked;
    const text = picked ? eventPickText(picked) : { title: '', detail: '' };
    const title = eventPick.querySelector('[data-event-pick-title]');
    const detail = eventPick.querySelector('[data-event-pick-detail]');
    if (title) title.textContent = text.title;
    if (detail) detail.textContent = text.detail;
  };
  eventSelect?.addEventListener('change', showPick);
  const loadEvents = async () => {
    if (!eventSelect || !eventStatus) return;
    const center = currentCenter();
    if (eventRetry) eventRetry.hidden = true;
    if (!center) {
      eventsFor = null;
      listed = new Map();
      eventSelect.replaceChildren(new Option('설명회·간담회를 선택해 주세요', ''));
      showPick();
      eventStatus.textContent = '센터를 고르면 신청할 수 있는 설명회·간담회를 불러옵니다.';
      return;
    }
    if (eventsFor === center.id) return;
    eventsFor = center.id;
    const request = ++eventsRequest;
    eventSelect.disabled = true;
    eventStatus.textContent = '설명회·간담회 일정을 불러오는 중입니다.';
    const events = await fetchUpcomingEvents(await loadClient().catch(() => null), center.id);
    if (request !== eventsRequest) return;
    if (events === null) {
      // 조회 실패(DB 오류 · 회선 끊김 · 설정 없음): 0건 안내와 나눠 알리고 다시 불러오기를 보인다(창 안 예약 posts/reserve.ts 의 loadFail 과 같은 글)
      eventsFor = null;
      listed = new Map();
      eventSelect.replaceChildren(new Option('설명회·간담회 일정을 불러오지 못했습니다', ''));
      showPick();
      eventStatus.textContent = EVENTS_LOAD_FAIL;
      if (eventRetry) eventRetry.hidden = false;
      return;
    }
    eventSelect.replaceChildren(
      new Option(events.length ? '설명회·간담회를 선택해 주세요' : '신청할 수 있는 설명회·간담회가 없습니다', ''),
      ...events.map((e) => new Option(eventLabel(e), e.id)),
    );
    eventSelect.disabled = events.length === 0;
    listed = new Map(events.map((e) => [e.id, e]));
    if (pendingEventId && events.some((e) => e.id === pendingEventId)) {
      eventSelect.value = pendingEventId;
      pendingEventId = '';
    }
    showPick();
    const count = events.length
      ? `${center.name} 및 통합 설명회·간담회 ${events.length}건`
      : '신청할 수 있는 설명회·간담회가 없습니다. 진단 테스트나 상담으로 예약해 주세요.';
    // 주소(event=)로 고른 일정이 목록에 없으면(신청 마감 · 끝남 · 공개 끝남 · 다른 센터 · 없는 id) 조용히 넘기지 않고 한 줄 알린다
    eventStatus.textContent = pendingEventId ? `${NOTICE.eventUnavailable} ${count}` : count;
  };

  if (eventRetry) {
    eventRetry.addEventListener('click', () => {
      eventsFor = null;
      void loadEvents().then(() => {
        // 다시 불러오기 단추가 숨으면 초점이 사라지므로 고르기 칸으로(실패가 이어지면 단추에 그대로)
        if (eventRetry.hidden && eventSelect && !eventSelect.disabled) eventSelect.focus();
      });
    });
  }

  // ── 종류별 칸 ──
  const applyKind = () => {
    const kind = kindSelect?.value ?? 'test';
    for (const el of form.querySelectorAll<HTMLElement>('[data-when]')) {
      const when = el.dataset.when;
      // schedule(희망 날짜 · 시간) · notevent(관심 분야, 동의문의 그 수집 항목)는 설명회 참석이 아닐 때만, notconsult(과목)는 상담이 아닐 때만
      el.hidden =
        when === 'schedule' || when === 'notevent' ? kind === 'event' : when === 'notconsult' ? kind === 'consult' : when !== kind;
    }
    // 설명회 참석은 학부모 연락처의 짝(희망 날짜)이 숨으므로 한 줄 전체로
    for (const el of form.querySelectorAll<HTMLElement>('[data-full-when]')) el.classList.toggle('bf-full', el.dataset.fullWhen === kind);
    // 양식을 둘러싼 예약 구역(ReserveSection)의 순서 단계 중 종류에 매인 것(03 은 진단 테스트만)
    const section = root.closest('[data-reserve-section]');
    for (const el of section?.querySelectorAll<HTMLElement>('[data-step-kind]') ?? []) {
      el.hidden = el.dataset.stepKind !== kind;
    }
    // 제목: 설명회 참석이면 "참석 예약"(글 속 예약 창과 같은 글), 그 밖은 "진단 테스트 · 상담 예약"
    for (const el of section?.querySelectorAll<HTMLElement>('[data-title-kind]') ?? []) {
      el.hidden = (el.dataset.titleKind === 'event') !== (kind === 'event');
    }
    // 독립 예약 화면(/reserve/, 제목이 h1)은 탭 제목 앞부분도 같이 바꾼다("… | 브랜드")
    const cut = document.title.indexOf(' | ');
    if (section?.querySelector('h1#reserve-title') && cut >= 0) document.title = `${reserveTitle(kind)}${document.title.slice(cut)}`;
    if (kind === 'event') void loadEvents();
  };

  // ── 센터별 동의문·전화 ──
  const applyCenter = () => {
    const center = currentCenter();
    for (const el of root.querySelectorAll('[data-consent-corp]')) {
      el.textContent = center ? center.corp : '선택한 센터의 법인';
      el.toggleAttribute('data-db-text', !!center?.corpDb);
    }
    for (const el of root.querySelectorAll<HTMLAnchorElement>('[data-consent-link]')) {
      el.href = center ? `/privacy/#${center.id}` : '/privacy/';
    }
    for (const el of root.querySelectorAll('[data-center-name]')) el.textContent = center?.name ?? '센터';
    for (const el of root.querySelectorAll('[data-center-phone-text]')) {
      el.textContent = center ? center.phoneText : '센터 전화';
    }
    for (const el of root.querySelectorAll('[data-center-phone-josa]')) {
      el.textContent = euroRo(center ? center.phoneText : '센터 전화');
    }
    for (const el of root.querySelectorAll<HTMLAnchorElement>('[data-center-phone-link]')) {
      el.hidden = !center?.phone;
      if (center?.phone) el.href = telHref(center.phone);
    }
    for (const el of root.querySelectorAll<HTMLElement>('[data-center-phone-empty]')) {
      el.hidden = !center || Boolean(center.phone);
    }
    if (kindSelect?.value === 'event') void loadEvents();
  };

  // ── 날짜: 오늘 이후, 일요일 안내 ──
  const today = localDateString(new Date());
  if (dateInput) {
    dateInput.min = today;
    dateInput.addEventListener('change', () => {
      if (sundayHint) sundayHint.hidden = !isSunday(dateInput.value);
    });
  }

  kindSelect?.addEventListener('change', applyKind);
  bindInterestOther(form);
  centerControl?.addEventListener('change', applyCenter);
  clearOnEdit(form);
  applyKind();
  applyCenter();

  // ── 제출 ──
  let sending = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    setNotice(notice, '');
    if (submitError) submitError.hidden = true;
    const reason = form.querySelector<HTMLElement>('[data-submit-reason]');
    const generic = form.querySelector<HTMLElement>('[data-submit-generic]');

    const input: InquiryInput = {
      kind: value(form, 'kind'),
      event_id: value(form, 'event_id'),
      center_id: value(form, 'center_id'),
      subject: value(form, 'subject'),
      method: value(form, 'method'),
      preferred_date: value(form, 'preferred_date'),
      preferred_time: value(form, 'preferred_time'),
      student_name: value(form, 'student_name'),
      school: value(form, 'school'),
      grade: value(form, 'grade'),
      parent_phone: value(form, 'parent_phone'),
      interests: interestPicks(form),
      interest_other: value(form, 'interest_other'),
      privacy_agreed: checked(form, 'privacy_agreed'),
    };

    if (showErrors(form, validateInquiry(input, localDateString(new Date()), centerIds))) return;

    const store = storage();
    const now = Date.now();
    const verdict = spamCheck({
      honeypot: value(form, 'website'),
      loadedAt,
      now,
      lastSubmitAt: readLastSubmit(store),
    });
    if (verdict === 'honeypot') {
      showResult(form, result);
      return;
    }
    if (verdict === 'too-fast' || verdict === 'repeat') {
      setNotice(notice, verdict === 'too-fast' ? NOTICE.tooFast : NOTICE.repeat);
      return;
    }

    sending = true;
    setSending(submit, true, '예약 중…');
    const outcome = await submitInquiry(await loadClient(), toInquiryRow(input));
    sending = false;
    setSending(submit, false, '예약 중…');

    if (outcome.ok) {
      writeLastSubmit(store, Date.now());
      showResult(form, result);
    } else {
      console.warn('[BookingForm] 예약 전송 실패:', outcome.error);
      // 설명회 신청을 DB 가 거절함(마감 · 신청 기간 지남 · 비공개 · 다른 센터, docs/06 "설명회 신청 조건"): 까닭을 알리고 목록을 다시 불러온다
      const rejected = input.kind === 'event' ? eventRejectText(outcome.error) : null;
      if (reason) {
        reason.textContent = rejected ?? '';
        reason.hidden = !rejected;
      }
      if (generic) generic.hidden = Boolean(rejected);
      if (rejected) {
        eventsFor = null;
        void loadEvents();
      }
      if (submitError) {
        submitError.hidden = false;
        submitError.scrollIntoView({ block: 'center' });
      }
    }
  });
}

export function initBookingForms(): void {
  for (const root of document.querySelectorAll<HTMLElement>('[data-booking-root]')) init(root);
}
