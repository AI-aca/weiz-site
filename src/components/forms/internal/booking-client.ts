/**
 * BookingForm 브라우저 동작(docs/06 A).
 * - 예약 종류에 따라 설명회·상담 방식·희망 일시 칸을 보이거나 숨긴다.
 * - 통합 양식은 센터를 바꾸면 동의문 법인명·방침 링크·전화 안내를 바꾼다.
 * - 제출: 검증 → (booking-send.ts, 늦게 받음) 스팸 1단계 → inquiries.insert() → 접수 완료 화면.
 * - 날짜 · 시간 맞추기(센터 쉬는 요일 · 평일/토요일 · 오늘 지난 시간), 접수 요약, [다른 자녀 예약하기]는 lib/booking-more.ts —
 *   첫 화면 JS 예산(docs/09) 밖에서 양식을 처음 만질 때 · 제출 때 받는다(글 속 예약 창 posts/reserve.ts 와 같은 조각).
 */
import {
  bindConsentRecheck,
  EVENT_GROUP,
  eventLabel,
  eventPickText,
  gradeMismatchNotice,
  INTEREST_OTHER,
  isKind,
  kstToday,
  loadToSend,
  reserveTitle,
  telHref,
  validateInquiry,
  type InquiryInput,
  type UpcomingEvent,
} from '../../../lib/booking';
import { PICKS_KEY, RECENT_SUBMIT_KEY } from '../../../lib/booking-trip-key';
import { euroRo } from '../../../lib/josa';
import { checked, clearOnEdit, control, setNotice, setSending, showErrors, storage, value } from './form-client';

interface CenterInfo {
  id: string;
  name: string;
  corp: string;
  /** corp 가 운영 DB 값인지(자리표시면 false) — 맞으면 data-db-text(검사 10 · npm run fonts 의 DB 글자 구분) */
  corpDb: boolean;
  phone: string | null;
  phoneText: string;
  /** 쉬는 요일(0=일 … 6=토, 센터 정보에서 읽음). null 이면 막지 않음 */
  closed: number[] | null;
}

/** T2 가 센터 페이지에서 저장하는 "마지막으로 본 센터"(docs/05). */
const LAST_CENTER_KEY = 'weiz.center';

/** 주소로 고른 일정을 센터 전에 보일 때(방문자 점검 1220 나-2) */
export const PICK_CENTER = '참석하실 센터를 골라 주세요.';

const NOTICE = {
  eventUnavailable: `주소에 담긴 ${EVENT_GROUP}는 이 센터에서 지금 신청할 수 없습니다(신청 마감 · 끝남 · 공개 끝남).`,
};

/** 설명회 목록 조회 실패(0건과 다름): "없다"고 하지 않고 다시 불러오기 · 센터 전화를 안내한다(원장님 2026-12-18) */
export const EVENTS_LOAD_FAIL = `${EVENT_GROUP} 일정을 불러오지 못했습니다. 다시 불러오기를 누르시거나 센터에 전화로 문의해 주세요.`;

/** 신청할 일정이 0건 — 아래 칸 대신 종류 바꾸기 단추를 보인다(원장님 2026-12-18) */
export const EVENTS_EMPTY = `지금 신청할 수 있는 ${EVENT_GROUP}가 없습니다. 진단 테스트나 상담으로 예약해 주세요.`;

/** supabase-js 는 설명회 목록·제출이 필요할 때 늦게 받는 조각(booking-send.ts)에서 불러온다(첫 화면 JS 에 넣지 않음, docs/09). */
/** 받은 뒤에는 바로 쓴다 — 빈 칸 오류는 받기를 기다리지 않고 곧바로 보인다 */
/** 늦게 받는 조각: 날짜 · 시간 맞추기 · 요약 · 다른 자녀(lib/booking-more.ts) + 보내기(booking-send.ts) */
let moreMod: typeof import('./booking-send') | null = null;
const more = () => import('./booking-send').then((m) => (m.keepPicks(), (moreMod = m)));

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
function bindInterestOther(form: HTMLFormElement): (() => void) | undefined {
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
  return sync;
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
  const eventEmpty = form.querySelector<HTMLElement>('[data-event-empty]');
  const eventFail = form.querySelector<HTMLElement>('[data-event-fail]');
  const eventField = eventSelect?.closest<HTMLElement>('.bf-field') ?? null;
  const gradeSelect = control(form, 'grade') as HTMLSelectElement | null;
  const gradeMismatch = form.querySelector<HTMLElement>('[data-grade-mismatch]');
  const dateInput = control(form, 'preferred_date') as HTMLInputElement | null;
  const notice = form.querySelector<HTMLElement>('[data-form-notice]');
  const submitError = form.querySelector<HTMLElement>('[data-submit-error]');

  const currentCenter = (): CenterInfo | undefined => centers.find((c) => c.id === centerControl?.value);
  /** 날짜 · 시간 칸을 고른 센터 · 날짜에 맞춘다(쉬는 날 안내 · 맞지 않는 시간 막기 — lib/booking-more.ts) */
  const syncSchedule = () => more().then((m) => m.syncSchedule(form, currentCenter()));

  // ── 미리 선택: ?center=&type=&event= (readQuery) → 마지막으로 본 센터 ──
  // event: 설명회 상세의 [설명회 참석 예약]이 넘기는 설명회 id. 목록을 불러온 뒤 그 설명회를 고른다.
  let pendingEventId = '';
  /** pendingEventId 가 주소가 아니라 되살린 값인가(안내 말) */
  let restored = false;
  if (root.dataset.readQuery === 'true') {
    const params = new URLSearchParams(window.location.search);
    pendingEventId = params.get('event') ?? '';
    const qCenter = params.get('center');
    const qType = params.get('type');
    if (qCenter && centerIds.includes(qCenter) && centerControl instanceof HTMLSelectElement) {
      centerControl.value = qCenter;
    }
    if (kindSelect && isKind(qType)) kindSelect.value = qType;
    // 접수 안내의 [홈으로]: 센터 화면(또는 그 센터에서 들어온 입시정보)에서 온 사람은 그 센터 첫 화면으로(구조 점검 2026-12-24 8절)
    // 일정 화면(/events/{id}/)은 주소에 센터가 없다: 그 [참석 예약] 주소에 붙은 센터 = 화면 머리의 센터. 통합 일정은 센터가 붙지 않고, 일정 목록(/events/)은 통합 화면이다
    try {
      const ref = new URL(document.referrer);
      const first = ref.origin === location.origin ? ref.pathname.split('/')[1] : '';
      const from = first === 'admission' ? sessionStorage.getItem('weiz-from-center') : /^\/events\/[^/]/.test(ref.pathname) ? qCenter : first;
      if (from && centerIds.includes(from)) root.querySelector('[data-booking-home]')?.setAttribute('href', `/${from}/`);
    } catch {
      // 앞 화면 주소가 없거나 저장소가 막힘: 통합 첫 화면 그대로
    }
  }
  if (centerControl instanceof HTMLSelectElement && centerControl.value === '') {
    try {
      const last = storage()?.getItem(LAST_CENTER_KEY);
      if (last && centerIds.includes(last)) centerControl.value = last;
    } catch {
      // 저장소가 막힌 브라우저: 미리 선택 없이 진행
    }
  }

  // ── 신청할 일정이 없거나 못 읽음: 설명회 칸 아래 칸 · 예약하기를 감춘다(원장님 2026-12-18) ──
  // 숨긴 칸은 data-event-blocked 로 표시해 두었다가 그것만 되살린다(종류별로 원래 숨은 칸은 건드리지 않음). 적던 값은 그대로 남는다.
  // 알림 줄(role=status · alert — 예약 거절 까닭 등)은 감추지 않는다.
  const setBlocked = (on: boolean): boolean => {
    for (const el of form.querySelectorAll<HTMLElement>('[data-event-blocked]')) {
      el.hidden = false;
      el.removeAttribute('data-event-blocked');
    }
    if (!on || !eventField) return false;
    const active = document.activeElement;
    let focusLost = false;
    for (let el = eventField.nextElementSibling; el; el = el.nextElementSibling) {
      if (!(el instanceof HTMLElement) || el.hidden || el.matches('[role="status"], [role="alert"]')) continue;
      if (active instanceof Node && el.contains(active)) focusLost = true;
      el.hidden = true;
      el.setAttribute('data-event-blocked', '');
    }
    return focusLost;
  };
  /** 지금 목록 상태: 0건(empty) · 못 읽음(fail)이면 감추고 그 단추 묶음을 보인다 */
  let eventsState: 'idle' | 'ok' | 'empty' | 'fail' = 'idle';
  const showEventsState = (state: typeof eventsState) => {
    eventsState = state;
    if (eventEmpty) eventEmpty.hidden = state !== 'empty';
    if (eventFail) eventFail.hidden = state !== 'fail';
    const focusLost = setBlocked(kindSelect?.value === 'event' && (state === 'empty' || state === 'fail'));
    if (focusLost) {
      if (state === 'empty') eventEmpty?.querySelector<HTMLElement>('[data-switch-kind]')?.focus();
      else if (state === 'fail') eventRetry?.focus();
      else eventSelect?.focus();
    }
  };

  // ── 설명회 목록 ──
  let eventsFor: string | null = null;
  let eventsRequest = 0;
  /** 지금 고르기 칸에 든 설명회(id → 일정) — 고른 설명회 줄(M6)을 그린다 */
  let listed = new Map<string, UpcomingEvent>();
  const eventPick = form.querySelector<HTMLElement>('[data-event-pick]');
  const updateGradeMismatch = () => {
    if (!gradeMismatch) return;
    const picked = kindSelect?.value === 'event' && eventSelect ? listed.get(eventSelect.value) : undefined;
    const msg = picked && gradeSelect ? gradeMismatchNotice({ kind: picked.kind ?? 'briefing', target_grades: picked.target_grades }, gradeSelect.value) : null;
    gradeMismatch.textContent = msg ?? '';
    gradeMismatch.hidden = !msg;
  };
  /** preview: 센터를 고르기 전, 주소(event=)로 고른 일정(방문자 점검 1220 나-2) */
  const showPick = (preview?: UpcomingEvent) => {
    if (!eventPick) return;
    const picked = preview ?? (eventSelect ? listed.get(eventSelect.value) : undefined);
    eventPick.hidden = !picked;
    const text = picked ? eventPickText(picked) : { title: '', detail: '', target: null, enrolled: null };
    const title = eventPick.querySelector('[data-event-pick-title]');
    const detail = eventPick.querySelector('[data-event-pick-detail]');
    if (title) title.textContent = text.title;
    if (detail) detail.textContent = text.detail;
    const target = eventPick.querySelector<HTMLElement>('[data-event-pick-target]');
    const targetText = eventPick.querySelector('[data-event-pick-target-text]');
    if (target) target.hidden = !text.target;
    if (targetText) targetText.textContent = text.target ?? '';
    const enrolled = eventPick.querySelector<HTMLElement>('[data-event-pick-enrolled]');
    const enrolledNote = eventPick.querySelector('[data-event-pick-enrolled-note]');
    if (enrolled) enrolled.hidden = !text.enrolled;
    if (enrolledNote) enrolledNote.textContent = text.enrolled ?? '';
    updateGradeMismatch();
  };
  eventSelect?.addEventListener('change', () => showPick());
  gradeSelect?.addEventListener('change', updateGradeMismatch);
  // 유치부(7세)면 학교 칸 필수 아님 · 칸 이름 "유치원 (선택)"
  gradeSelect?.addEventListener('change', () => void more().then((m) => m.syncSchool(form)));
  const loadEvents = async () => {
    if (!eventSelect || !eventStatus) return;
    const center = currentCenter();
    if (!center) {
      ++eventsRequest;
      eventSelect.disabled = false;
      eventsFor = null;
      listed = new Map();
      eventSelect.replaceChildren(new Option(`${EVENT_GROUP}를 선택해 주세요`, ''));
      showPick();
      eventStatus.textContent = `센터를 고르면 신청할 수 있는 ${EVENT_GROUP}를 불러옵니다.`;
      showEventsState('idle');
      // 주소로 고른 일정(통합 설명회 상세 → 예약)은 센터를 고르기 전에도 제목 · 일시를 위에 보이고 센터를 고르라고 안내한다(방문자 점검 1220 나-2)
      if (pendingEventId) {
        const request = eventsRequest;
        const ev = await (await more()).loadEventPreview(pendingEventId);
        if (ev && request === eventsRequest && !currentCenter()) {
          showPick(ev);
          eventStatus.textContent = PICK_CENTER;
        }
      }
      return;
    }
    // 같은 센터를 이미 불러왔으면(종류를 바꿨다가 돌아옴) 그때 상태 그대로
    if (eventsFor === center.id) return showEventsState(eventsState);
    eventsFor = center.id;
    const request = ++eventsRequest;
    eventSelect.disabled = true;
    showEventsState('idle');
    eventStatus.textContent = `${EVENT_GROUP} 일정을 불러오는 중입니다.`;
    // 일정 조회(supabase-js · 일정 줄 읽기)는 늦게 받는 조각에서(첫 화면 JS 예산, booking-send.ts)
    const events = await more().then((m) => m.loadUpcoming(center.id)).catch(() => null);
    if (request !== eventsRequest) return;
    if (events === null) {
      // 조회 실패(DB 오류 · 회선 끊김 · 설정 없음): 0건 안내와 나눠 알리고 다시 불러오기를 보인다(창 안 예약 posts/reserve.ts 의 loadFail 과 같은 글)
      eventsFor = null;
      listed = new Map();
      eventSelect.replaceChildren(new Option('일정을 불러오지 못했습니다', ''));
      showPick();
      eventStatus.textContent = EVENTS_LOAD_FAIL;
      showEventsState('fail');
      return;
    }
    eventSelect.replaceChildren(
      new Option(events.length ? `${EVENT_GROUP}를 선택해 주세요` : '신청할 수 있는 일정이 없습니다', ''),
      ...events.map((e) => new Option(eventLabel(e), e.id)),
    );
    eventSelect.disabled = events.length === 0;
    listed = new Map(events.map((e) => [e.id, e]));
    if (pendingEventId && events.some((e) => e.id === pendingEventId)) {
      eventSelect.value = pendingEventId;
      pendingEventId = '';
    }
    showPick();
    const count = events.length ? `${center.name} 및 통합 ${EVENT_GROUP} ${events.length}건` : EVENTS_EMPTY;
    // 주소(event=)로 고른 일정이 목록에 없으면(신청 마감 · 끝남 · 공개 끝남 · 다른 센터 · 없는 id) 조용히 넘기지 않고 한 줄 알린다
    eventStatus.textContent = pendingEventId ? `${restored ? NOTICE.eventUnavailable.replace('주소에 담긴', '고르셨던') : NOTICE.eventUnavailable} ${count}` : count;
    showEventsState(events.length ? 'ok' : 'empty');
  };

  if (eventRetry) {
    eventRetry.addEventListener('click', () => {
      eventsFor = null;
      void loadEvents().then(() => {
        // 다시 불러오기 단추가 숨으면 초점이 사라지므로 고르기 칸으로(실패가 이어지면 단추에 그대로). 0건이면 종류 바꾸기 단추로
        if (eventsState === 'fail') return;
        if (eventSelect && !eventSelect.disabled) eventSelect.focus();
        else eventEmpty?.querySelector<HTMLElement>('[data-switch-kind]')?.focus();
      });
    });
  }

  // 0건 안내의 [진단 테스트 예약] · [상담 예약]: 같은 양식에서 그 종류로(고른 센터 · 적던 값은 그대로), 초점은 예약 종류 칸
  for (const btn of form.querySelectorAll<HTMLButtonElement>('[data-switch-kind]')) {
    btn.addEventListener('click', () => {
      const to = btn.dataset.switchKind;
      if (!kindSelect || !isKind(to)) return;
      kindSelect.value = to;
      applyKind();
      kindSelect.focus();
    });
  }

  // ── 종류별 칸 ──
  const applyKind = () => {
    const kind = kindSelect?.value ?? 'test';
    // 감춘 칸을 먼저 되살리고(종류를 바꾸면 칸이 돌아온다) 종류별로 숨긴다. 설명회 참석이면 목록 상태에 따라 loadEvents 가 다시 감춘다
    setBlocked(false);
    for (const el of form.querySelectorAll<HTMLElement>('[data-when]')) {
      const when = el.dataset.when;
      // schedule(희망 날짜 · 시간) · notevent(관심 분야, 동의문의 그 수집 항목)는 설명회 참석이 아닐 때만, 나머지(test 과목 · consult 방식 · event 설명회)는 그 종류일 때만
      el.hidden = when === 'schedule' || when === 'notevent' ? kind === 'event' : when !== kind;
    }
    // 설명회 참석은 센터의 짝(과목) · 학부모 연락처의 짝(희망 날짜)이 숨으므로 한 줄 전체로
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
    updateGradeMismatch();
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
    if (kindSelect?.value === 'event') void loadEvents();
    if (dateInput?.value) void syncSchedule();
  };

  // ── 날짜: 오늘 이후(처음 만질 때 한국 시간 오늘로 고침), 센터 쉬는 날 · 고른 날짜에 맞는 희망 시간 ──
  if (dateInput) {
    dateInput.min = kstToday();
    // change 만 들으면 사파리(WebKit)는 칸을 떠날 때에야 온다 — [예약하기]를 누르는 순간 안내 줄이 끼어 단추가 밀리고 누름이 사라졌다(2026-12-26)
    for (const type of ['input', 'change']) dateInput.addEventListener(type, () => void syncSchedule());
  }
  form.addEventListener('focusin', () => void syncSchedule(), { once: true });
  // 양식이 화면 가까이(400px) 오면 늦게 받는 조각을 미리 받는다 — 날짜를 처음 고를 때 일요일 · 쉬는 날 안내가 받기를 기다리지 않게
  // (센터 메인은 양식이 아래에 있어 날짜를 고른 뒤에야 받았다 — 방문자 점검 1220 뺀 것)
  new IntersectionObserver((es, io) => es.some((e) => e.isIntersecting) && (io.disconnect(), void more()), { rootMargin: '400px' }).observe(form);
  // 접수 완료 화면의 [다른 자녀 예약하기]: 학생 칸만 비운 같은 양식으로
  root.querySelector('[data-another]')?.addEventListener('click', () => void more().then((m) => result && m.restartForSibling(form, result)));

  kindSelect?.addEventListener('change', applyKind);
  const syncOther = bindInterestOther(form);
  bindConsentRecheck(form);
  centerControl?.addEventListener('change', applyCenter);
  clearOnEdit(form);
  applyKind();
  applyCenter();
  // 다른 쪽에 갔다가 뒤로 오면 브라우저가 이 스크립트가 돈 뒤에 알림(change) 없이 적던 값을 되살린다 — 동의문의 법인 이름 · 전화,
  // 종류별 칸, 기타 글 칸, 학교 칸을 되살아난 값에 다시 맞춘다(PR 368 채점)
  const picked = () => `${kindSelect?.value} ${centerControl?.value}`;
  let drawn = picked();
  addEventListener('pageshow', () => {
    syncOther?.();
    if (gradeSelect?.value) void more().then((m) => m.syncSchool(form));
    if (picked() === drawn) return;
    applyKind();
    applyCenter();
  });

  // 적다가 앱을 나갔다 와 탭이 다시 불렸으면 고른 값을 되살린다(lib/booking-more restorePicks)
  try {
    // 브라우저가 스스로 되살리는 일은 쪽이 다 열릴 때 끝난다 — 그 뒤에 본다
    const opened = new Promise<void>((ok) => (document.readyState === 'complete' ? ok() : addEventListener('pageshow', () => ok(), { once: true })));
    // 기간이 지난 예약 기록은 예약 화면을 열 때 지운다(개인정보 처리방침 8항)
    if (localStorage.getItem(RECENT_SUBMIT_KEY)) void more().then((m) => m.tidyRecent());
    if (sessionStorage.getItem(PICKS_KEY))
      void Promise.all([more(), opened]).then(([m]) => {
        const back = m.restorePicks(form);
        if (!back) return;
        restored = true;
        pendingEventId = back.event;
        syncOther?.();
        m.syncSchool(form);
        applyKind();
        applyCenter();
        drawn = picked();
      });
  } catch {
    // 저장소가 막힌 브라우저
  }

  // ── 제출 ──
  let sending = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    setNotice(notice, '');
    if (submitError) submitError.hidden = true;
    const unsent = form.querySelector<HTMLElement>('[data-submit-unsent]');
    if (unsent) unsent.hidden = true;

    const read = (): InquiryInput => ({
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
    });

    let input = read();
    // 오늘은 한국 시간으로(기기 시간대가 달라도 자정 무렵 한국 오늘을 지난 날로 보지 않음)
    let base = validateInquiry(input, kstToday(), centerIds);
    // 날짜를 비운 채 빈 칸 오류만 있으면 날짜 · 시간 검사 조각을 기다리지 않고 바로 알린다(받아 둔 뒤면 같이).
    // 센터를 고르지 않았으면 쉬는 날을 볼 수 없고, 못 받았을 때 안내할 전화도 정해지지 않으므로 기다리지 않는다.
    // 날짜를 골랐으면 기다려 날짜 오류(일요일 · 쉬는 날 · 고를 시간 없음)를 "희망 시간을 선택해 주세요."보다 앞세운다
    let m = moreMod;
    if (!m && !(Object.keys(base).length && (!input.preferred_date || base.center_id))) {
      // 보내기 조각을 아직 받는 중이거나 받지 못했음: 단추를 잠그고 기다린다. 못 받으면 센터 전화 안내(PR 341 채점 8절)
      sending = true;
      setSending(submit, '예약 중…');
      m = await loadToSend(form, more);
      setSending(submit);
      sending = false;
      if (!m) return;
      // 기다리는 사이 고친 값으로 보낸다
      input = read();
      base = validateInquiry(input, kstToday(), centerIds);
    }
    const center = currentCenter();
    if (showErrors(form, m ? m.bookingErrors(base, input, center) : base)) {
      // 날짜 칸 아래 안내와 같은 말이면 오류 상자는 숨겨 한 번만(쉬는 날 · 일요일 — lib/booking-more.ts)
      m?.quietDayError(form);
      return;
    }
    // 오류가 없으면 위에서 받았다
    if (!m) return;

    sending = true;
    await m.sendBooking({
      form,
      submit,
      result,
      notice,
      submitError,
      input,
      loadedAt,
      centerName: center?.name ?? '',
      centerPhone: center?.phoneText,
      centerTel: center?.phone ? center.phoneText : null,
      picked: input.event_id ? listed.get(input.event_id) : undefined,
      onRejected: () => {
        eventsFor = null;
        void loadEvents();
      },
    });
    sending = false;
  });
  // 이 스크립트를 받기 전에 누른 것이 있으면 이어서 보낸다(BookingForm.astro 의 앞 스크립트)
  form.dispatchEvent(new Event('booking-ready'));
}

export function initBookingForms(): void {
  for (const root of document.querySelectorAll<HTMLElement>('[data-booking-root]')) init(root);
}
