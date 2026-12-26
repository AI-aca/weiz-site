/**
 * 창 안 예약(계획서 Ux8Kd3Rp6Tn2Wq5 묶음 3) — 카드 · 바로 보기 창의 [참석 예약] · [진단 테스트 예약]을 누르면 같은 창에 짧은 예약 양식을 연다.
 *
 * - 양식 마크업은 예약 화면(/reserve/, forms BookingForm)의 것을 그대로 받아 쓴다(칸 · 이름표 · 오류 자리 · 동의문 · 접수 안내가 같다).
 *   칸을 새로 만들지 않고, 이 예약 종류에 필요 없는 칸만 숨긴다:
 *   · 예약 종류(이미 정해짐)는 숨김. 상담 방식은 상담일 때만, 희망 날짜 · 시간은 설명회 참석이 아닐 때만. 관심 분야는 세 예약 화면처럼 설명회 참석이 아닐 때만, 과목은 상담이 아닐 때만 보인다.
 *   · 칸 이름 · 순서 · 2열 짝은 세 예약 화면(통합 메인 · 센터 메인 · /reserve/)과 같다. 센터 칸을 숨기면 그 짝(센터 | 과목)의 과목만 한 줄 전체로 둔다.
 *   · 설명회 참석: 그 설명회를 미리 채우고(고르기 칸 숨김) 위에 일정 한 줄을 보인다. 지금 신청할 수 없으면 양식 대신 안내.
 *   · 센터: 센터 일정이면 그 센터, 주소의 center, 센터 화면에서 열었으면 그 센터로 채우고 칸을 숨긴다. 통합 일정을 통합 화면에서 열면 고른다.
 * - 저장은 예약 화면과 같은 길: src/lib/booking.ts 검증(validateInquiry) · 스팸 1단계(spamCheck) · inquiries.insert()(submitInquiry) ·
 *   설명회 거절 문구(eventRejectText). 새 DB 칸 없음. 끝나면 같은 창에서 접수 안내를 보인다.
 * - 날짜 · 시간 맞추기(센터 쉬는 요일 · 평일/토요일 · 오늘 지난 시간) · 접수 요약 · [다른 자녀 예약하기] · 다른 자녀 1분 제한 넘김은
 *   세 예약 화면과 같은 lib/booking-more.ts 로 한다(운영 점검 Item 166).
 * - 이 파일은 바로 보기 창(modal.ts)이 처음 예약을 열 때 받는다(첫 화면 JS 에 넣지 않음).
 * - forms 의 브라우저 코드(forms/internal)는 forms 안에서만 쓰는 것이라 가져오지 않는다(AGENTS.md 3절 영역 규칙). 같은 일을 lib/booking.ts 로 한다.
 */
import {
  bindConsentRecheck,
  BOOKING_HEADING,
  eventLabel,
  INTEREST_OTHER,
  kstToday,
  loadToSend,
  lockForm,
  telHref,
  validateInquiry,
  type FieldErrors,
  type InquiryInput,
  type SubmitResult,
} from '../../lib/booking';
import {
  eventRejectInPost,
  POST_REJECT_LINK_TEXT,
  POST_REJECT_TAIL,
  spamCheck,
  toInquiryRow,
} from '../../lib/booking-submit';
import {
  bookingErrors,
  closedDayRejectText,
  EARLIER_IN,
  editedText,
  holdSame,
  mapHref,
  quietDayError,
  repeatBlock,
  restartForSibling,
  showUnknown,
  sendOnce,
  unknownText,
  syncSchool,
  showSummary,
  SUBMIT_NOTICE,
  fillWaitMs,
  waitBeforeSend,
  summaryEvent,
  summaryRows,
  syncSchedule,
  tidyRecent,
} from '../../lib/booking-more';
import { keepPicks } from '../../lib/booking-keep';
import { phoneParts } from '../../lib/booking-phone';
import { euroRo } from '../../lib/josa';
import { lazySupabase } from '../../lib/lazy-data';
import {
  ENROLLED_BADGE,
  EVENT_KIND_LABEL,
  eventsListLink,
  applyUntilText,
  canApply,
  enrolledNoticeText,
  eventTargetText,
  eventWhen,
  gradeMismatchNotice,
  type PostEvent,
} from '../../lib/post-event';
import { fetchTitledEvent } from '../../lib/posts-data';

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

/** 종류별 제목 — 세 예약 화면(ReserveSection)의 참석 제목과 같은 곳(lib/booking BOOKING_HEADING)에서 꺼낸다 */
const HEADING: Record<string, string> = BOOKING_HEADING;

const NOTICE = {
  // 스팸 1단계 글은 세 예약 화면과 같은 곳(lib/booking-more SUBMIT_NOTICE)
  ...SUBMIT_NOTICE,
  unavailable: '이 설명회·간담회·행사는 지금 신청할 수 없습니다(신청 마감 · 끝남 · 공개 끝남).',
  // 못 읽음은 "없다"고 하지 않고 다시 시도 · 센터 전화를 안내한다(원장님 2026-12-18, 세 예약 화면과 같은 뜻)
  loadFail: '설명회·간담회·행사 일정을 불러오지 못했습니다. 잠시 후 다시 시도하시거나 센터에 전화로 문의해 주세요.',
};

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function isControl(el: unknown): el is Control {
  return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text) node.textContent = text;
  return node;
}

/** 예약 화면 마크업의 id(booking-…)를 창 안 것(pmr-…)으로 바꾼다 — 같은 화면의 다른 예약 양식(센터 메인 #reserve)과 겹치지 않게. */
function renameIds(root: Element): void {
  const fix = (v: string) => v.replace(/(^|\s)booking-/g, '$1pmr-');
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const attr of ['id', 'for', 'aria-describedby', 'aria-labelledby']) {
      const v = el.getAttribute(attr);
      if (v) el.setAttribute(attr, fix(v));
    }
  }
}

function readCenters(root: HTMLElement): CenterInfo[] {
  try {
    const parsed: unknown = JSON.parse(root.dataset.centers ?? '[]');
    return Array.isArray(parsed) ? (parsed as CenterInfo[]) : [];
  } catch {
    return [];
  }
}

/** 칸 하나를 감싼 .bf-field(짝 칸이면 그 묶음)를 숨긴다. */
function hideField(form: HTMLFormElement, name: string): void {
  const c = form.querySelector(`[name="${name}"]`);
  const field = c?.closest<HTMLElement>('.bf-pair')?.closest<HTMLElement>('.bf-field') ?? c?.closest<HTMLElement>('.bf-field');
  if (field) {
    field.hidden = true;
    field.dataset.pmrHidden = '';
  }
}

function control(form: HTMLFormElement, name: string): Control | null {
  const el = form.querySelector(`[name="${name}"]`);
  return isControl(el) ? el : null;
}

const value = (form: HTMLFormElement, name: string) => control(form, name)?.value ?? '';

/** 오류 상자를 숨기고 글자도 비운다 — 칸의 aria-describedby 가 가리키는 상자는 hidden 이어도 글자가 칸 설명에 들어가, 고친 칸에서 지난 오류를 화면 읽기가 계속 읽는다(예약 화면 forms/internal/form-client clearError 와 같게, PR #258 채점 고칠 것 1) */
function hideError(box: HTMLElement): void {
  box.hidden = true;
  box.querySelector('[data-error-text]')?.replaceChildren();
}

function showErrors(form: HTMLFormElement, errors: FieldErrors): boolean {
  for (const box of form.querySelectorAll<HTMLElement>('[data-error-for]')) {
    hideError(box);
    control(form, box.dataset.errorFor ?? '')?.removeAttribute('aria-invalid');
  }
  const names = Object.keys(errors);
  if (names.length === 0) return false;
  for (const name of names) {
    const box = form.querySelector<HTMLElement>(`[data-error-for="${name}"]`);
    const text = box?.querySelector('[data-error-text]');
    if (box && text) {
      text.textContent = errors[name];
      box.hidden = false;
    }
    control(form, name)?.setAttribute('aria-invalid', 'true');
  }
  const first = [...form.querySelectorAll('input, select, textarea')].find((el): el is Control => isControl(el) && names.includes(el.name) && !el.closest('[hidden]'));
  if (first) {
    first.scrollIntoView({ block: 'center' });
    first.focus({ preventScroll: true });
  }
  return true;
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface ReserveOptions {
  /** 창을 연 화면의 주소(센터 화면이면 그 센터를 채운다) */
  pagePath: string;
  /** 늦게 끝난 그리기가 다른 글을 덮지 않게(창이 그새 다른 것을 보이면 false) */
  stillMine: () => boolean;
  /** 예약 요청이 지금 나간다(이 뒤로는 창을 닫아도 접수될 수 있다) */
  onSend: () => void;
  /** 보낸 예약의 결과. 창을 이미 떠났으면 부른 쪽(modal.ts)이 text 를 알린다 */
  onResult: (result: SendResult) => void;
  /** 앞서 보낸 같은 예약의 결과를 몰라 내보내지 않았다. unknown 이면 창을 떠날 때 알릴 말 */
  onHeld: (doubt: SendResult | null) => void;
}

export interface SendResult {
  /** ok 접수됨 · fail 서버가 받지 않음 · unknown 답을 받지 못해 접수됐는지 모름 */
  state: 'ok' | 'fail' | 'unknown';
  /** 창을 떠난 방문자에게 알릴 말 */
  text: string;
  /** text 속 센터 전화(한 덩어리로 그린다) */
  phone: string | null;
}

/** 창을 떠난 뒤 온 결과를 알릴 말(PR #336 채점 B1). 거절 까닭의 끝말(일정 목록 링크)은 알림에서 누를 수 없어 뺀다 */
function sendResult(outcome: SubmitResult, rejected: string | null, center: CenterInfo | undefined): SendResult {
  const phone = center?.phone ? center.phoneText : null;
  if (outcome.edited) return { state: 'ok', text: `${EARLIER_IN} ${editedText({ name: center?.name ?? '', phone, maybe: outcome.edited === 'maybe' })}`, phone };
  if (outcome.ok) return { state: 'ok', text: '예약이 접수되었습니다. 센터에서 확인한 뒤 연락드립니다.', phone };
  if (outcome.unknown) return { state: 'unknown', text: unknownText({ name: center?.name ?? '', phone }), phone };
  const why = rejected?.replace(POST_REJECT_TAIL, '').trim() || '잠시 후 다시 예약해 주세요.';
  return { state: 'fail', text: `예약이 접수되지 않았습니다. ${why}`, phone };
}

/** 창 안 예약의 탭 제목: 예약 화면 문서 제목("… | 브랜드")의 앞부분을 이 창 제목(BOOKING_HEADING)으로 바꾼다 */
export function reserveDocTitle(path: string, docTitle: string): string {
  const kind = new URL(path, location.origin).searchParams.get('type') ?? 'test';
  const cut = docTitle.indexOf(' | ');
  return cut >= 0 && HEADING[kind] ? `${HEADING[kind]}${docTitle.slice(cut)}` : docTitle;
}

/**
 * 예약 화면 문서(doc)에서 양식을 꺼내 host 에 그린다. 양식을 찾지 못하면 false(부르는 쪽이 예약 화면으로 이동).
 * 돌려준 제목(h2#pmodal-title)에 초점을 둔다.
 */
export async function renderReserve(host: HTMLElement, path: string, doc: Document, opts: ReserveOptions): Promise<boolean> {
  const source = doc.querySelector<HTMLElement>('[data-booking-root]');
  if (!source) return false;
  tidyRecent();
  const params = new URL(path, location.origin).searchParams;
  const kind = params.get('type') ?? 'test';
  const eventId = params.get('event');

  const root = document.importNode(source, true);
  // 자바스크립트를 끈 브라우저용 안내: 받아 온 문서에서는 안의 <style>(양식을 감춤)이 요소로 읽혀 옮기면 쪽에 먹는다
  root.querySelector('noscript')?.remove();
  root.removeAttribute('data-booking-root');
  root.removeAttribute('data-read-query');
  root.classList.add('pmr__form');
  renameIds(root);
  const form = root.querySelector<HTMLFormElement>('[data-booking-form]');
  const result = root.querySelector<HTMLElement>('[data-booking-result]');
  const submit = form?.querySelector<HTMLButtonElement>('[data-submit]');
  if (!form || !result || !submit) return false;
  form.setAttribute('aria-label', `${HEADING[kind] ?? '예약'} 양식`);

  const centers = readCenters(source);
  const centerIds = centers.map((c) => c.id);
  const pageCenter = opts.pagePath.split('/')[1] ?? '';
  // "다른 일정" 링크: 센터 화면 위 창이면 그 센터 공지사항, 통합 화면이면 통합 일정표(원장님 결정 2026-12-24)
  const others = eventsListLink(centerIds.includes(pageCenter) ? pageCenter : null);

  const section = make('section', { class: 'pmr', 'aria-labelledby': 'pmodal-title' });
  const title = make('h2', { class: 'pmr__title', id: 'pmodal-title', tabindex: '-1' }, HEADING[kind] ?? '예약');
  const lead = make('p', { class: 'pmr__lead' }, '회원가입 없이 예약하시면, 센터에서 확인한 뒤 연락드려 일정을 확정합니다.');
  section.append(title, lead);

  // ── 설명회: 그 일정을 읽어 신청할 수 있는지 본다 ──
  let event: PostEvent | null = null;
  if (kind === 'event' && eventId) {
    const loaded = await fetchTitledEvent(eventId);
    if (!opts.stillMine()) return true;
    event = loaded.ok ? loaded.data : null;
    if (!event || !canApply(event, Date.now())) {
      const box = make('div', { class: 'pmr__closed', role: 'status' });
      box.append(make('p', {}, loaded.ok ? NOTICE.unavailable : NOTICE.loadFail));
      const more = make('a', { href: others.href, class: 'pmr__more' }, `${others.label} →`);
      box.append(more);
      section.append(box);
      host.replaceChildren(section);
      return true;
    }
    if (event.enrolled_only) {
      const enr = make('p', { class: 'pmr__enrolled', 'data-pmr-enrolled': '' });
      enr.append(make('span', { class: 'pmr__enrolled-badge' }, ENROLLED_BADGE), ' ', make('span', {}, enrolledNoticeText(event.kind)));
      section.append(enr);
    }
    const facts = make('dl', { class: 'pmr__event' });
    const row = (k: string, v: string) => {
      const d = make('div');
      d.append(make('dt', {}, k), make('dd', {}, v));
      facts.append(d);
    };
    row(EVENT_KIND_LABEL[event.kind], event.title);
    row('일시', eventWhen(event));
    if (event.location) row('장소', event.location);
    // 대상 학년 범위 + 덧붙이는 말(원장님 2026-12-18 — 세 예약 화면의 고른 일정 줄과 같이)
    const targetText = eventTargetText(event);
    if (targetText) row('대상', targetText);
    const until = applyUntilText(event);
    if (until) row('신청', until);
    section.append(facts);
  }

  // ── 칸 고르기 ──
  const kindSelect = control(form, 'kind');
  if (kindSelect) kindSelect.value = kind;
  hideField(form, 'kind');
  for (const el of form.querySelectorAll<HTMLElement>('[data-when]')) {
    const when = el.dataset.when;
    // 과목(test)은 진단 테스트만 — 설명회 참석 · 상담에는 받지 않는다
    el.hidden = when === 'schedule' || when === 'notevent' ? kind === 'event' : when !== kind || when === 'event';
    // 설명회 고르기 칸은 미리 채워 숨긴다(고칠 수 없는 칸 — 오류는 양식 위 안내로)
    if (when === 'event') el.dataset.pmrHidden = '';
  }
  // 설명회 참석은 학부모 연락처의 짝(희망 날짜)이 숨으므로 한 줄 전체로(세 예약 화면과 같음)
  for (const el of form.querySelectorAll<HTMLElement>('[data-full-when]')) el.classList.toggle('bf-full', el.dataset.fullWhen === kind);
  const eventSelect = control(form, 'event_id');
  if (eventSelect instanceof HTMLSelectElement) {
    eventSelect.replaceChildren(...(event ? [new Option(eventLabel(event), event.id, true, true)] : [new Option('', '')]));
  }
  // 대상 학년 밖 학생 알림(막지 않음, 화면 읽기에도 들리게)
  const gradeSelect = control(form, 'grade');
  // 유치부(7세)면 학교 칸 필수 아님 · 칸 이름 "유치원 (선택)"(세 예약 화면과 같게)
  gradeSelect?.addEventListener('change', () => syncSchool(form));
  const gradeMismatch = form.querySelector<HTMLElement>('[data-grade-mismatch]');
  if (gradeSelect && gradeMismatch && event) {
    const syncGrade = () => {
      const msg = gradeMismatchNotice(event, gradeSelect.value);
      gradeMismatch.textContent = msg ?? '';
      gradeMismatch.hidden = !msg;
    };
    gradeSelect.addEventListener('change', syncGrade);
    syncGrade();
  }

  // 센터: 센터 일정 → 주소 center → 센터 화면 → 고르기
  const centerControl = control(form, 'center_id');
  const fixedCenter = [event?.center_id, params.get('center'), pageCenter].find((c): c is string => typeof c === 'string' && centerIds.includes(c)) ?? null;
  const currentCenter = () => centers.find((c) => c.id === centerControl?.value);
  if (centerControl && fixedCenter) {
    centerControl.value = fixedCenter;
    hideField(form, 'center_id');
    // 센터 | 짝(진단 테스트면 과목, 상담이면 상담 방식)에서 센터가 빠지면 그 짝이 다음 짝(학생 이름 | 학교 · 학년)을 밀지 않게 한 줄 전체로.
    // 설명회 참석은 짝이 없다(과목 · 설명회 · 방식 모두 숨음) — 학생 이름까지 가서 붙이면 이름 | 학교 · 학년 짝이 깨지므로 멈춘다
    const studentField = control(form, 'student_name')?.closest('.bf-field');
    let next = control(form, 'center_id')?.closest('.bf-field')?.nextElementSibling;
    while (next && next !== studentField && (next.hasAttribute('hidden') || !next.classList.contains('bf-field'))) next = next.nextElementSibling;
    if (next && next !== studentField) next.classList.add('bf-full');
    const name = centers.find((c) => c.id === fixedCenter)?.name ?? '';
    const strong = make('strong', {}, name);
    lead.replaceChildren(strong, `${euroRo(name)} 예약됩니다. 회원가입 없이 예약하시면, 센터에서 확인한 뒤 연락드려 일정을 확정합니다.`);
  }

  const applyCenter = () => {
    const center = currentCenter();
    for (const el of root.querySelectorAll('[data-consent-corp]')) {
      el.textContent = center ? center.corp : '선택한 센터의 법인';
      el.toggleAttribute('data-db-text', !!center?.corpDb);
    }
    for (const el of root.querySelectorAll<HTMLAnchorElement>('[data-consent-link]')) el.href = center ? `/privacy/#${center.id}` : '/privacy/';
    for (const el of root.querySelectorAll('[data-center-name]')) el.textContent = center?.name ?? '센터';
    for (const el of root.querySelectorAll('[data-center-phone-text]')) el.textContent = center ? center.phoneText : '센터 전화';
    for (const el of root.querySelectorAll('[data-center-phone-josa]')) el.textContent = euroRo(center ? center.phoneText : '센터 전화');
    for (const el of root.querySelectorAll<HTMLAnchorElement>('[data-center-phone-link]')) {
      el.hidden = !center?.phone;
      if (center?.phone) el.href = telHref(center.phone);
    }
    keepPicks();
    syncSchedule(form, center);
  };
  bindConsentRecheck(form);
  centerControl?.addEventListener('change', applyCenter);
  applyCenter();

  // 관심 분야: 기타를 고르면 한 줄 글 칸(예약 화면 forms/internal/booking-client 와 같은 동작 — 영역 규칙상 가져오지 않고 같게 둔다)
  const otherBox = form.querySelector<HTMLElement>('[data-interest-other]');
  const otherToggle = form.querySelector<HTMLInputElement>(`input[name="interest"][value="${INTEREST_OTHER}"]`);
  if (otherBox && otherToggle) {
    otherToggle.addEventListener('change', () => {
      otherBox.hidden = !otherToggle.checked;
      if (otherToggle.checked) otherBox.querySelector<HTMLInputElement>('input')?.focus();
    });
  }

  // 날짜: 오늘(한국 시간) 이후 · 센터 쉬는 날 안내 · 고른 날짜에 맞는 희망 시간만(세 예약 화면과 같음)
  // input 도 듣는 까닭은 forms/internal/booking-client 와 같다(사파리는 change 가 칸을 떠날 때에야 온다)
  for (const type of ['input', 'change']) control(form, 'preferred_date')?.addEventListener(type, () => syncSchedule(form, currentCenter()));

  // 칸을 고치면 그 칸의 오류를 지운다
  const clear = (e: Event) => {
    const t = e.target;
    if (!isControl(t) || !t.name) return;
    const box = form.querySelector<HTMLElement>(`[data-error-for="${t.name}"]`);
    if (box) hideError(box);
    t.removeAttribute('aria-invalid');
  };
  form.addEventListener('input', clear);
  form.addEventListener('change', clear);

  // 접수 안내의 [홈으로] → 창 [닫기](같은 단추 모양: 속성을 옮긴다)
  for (const a of result.querySelectorAll<HTMLAnchorElement>('a[href="/"], a[href^="/"][href$="/"]:not([data-center-phone-link])')) {
    const close = make('button', { type: 'button' }, '닫기');
    for (const attr of a.attributes) if (attr.name !== 'href') close.setAttribute(attr.name, attr.value);
    close.dataset.act = 'close';
    a.replaceWith(close);
  }

  // ── 제출: 예약 화면과 같은 검증 · 스팸 1단계 · 저장 ──
  const loadedAt = Date.now();
  const notice = form.querySelector<HTMLElement>('[data-form-notice]');
  const submitError = form.querySelector<HTMLElement>('[data-submit-error]');
  const setNotice = (msg: string) => {
    if (!notice) return;
    notice.textContent = msg;
    notice.hidden = msg === '';
  };
  /** [예약하기] 잠금 · 풀기(세 예약 화면 setSending 과 같은 꼴) */
  const lockSubmit = (on: boolean, label: string) => {
    submit.dataset.label ??= submit.textContent?.trim() ?? '';
    submit.disabled = on;
    lockForm(form, on);
    submit.setAttribute('aria-busy', String(on));
    submit.textContent = on ? label : (submit.dataset.label ?? '예약하기');
  };
  let sending = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    setNotice('');
    if (submitError) submitError.hidden = true;
    const unsent = form.querySelector<HTMLElement>('[data-submit-unsent]');
    if (unsent) unsent.hidden = true;
    const input: InquiryInput = {
      kind,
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
      interests: [...form.querySelectorAll<HTMLInputElement>('input[name="interest"]:checked')].map((c) => c.value),
      interest_other: value(form, 'interest_other'),
      privacy_agreed: Boolean(form.querySelector<HTMLInputElement>('[name="privacy_agreed"]')?.checked),
    };
    // 오늘은 한국 시간으로 · 날짜에 걸린 날(일요일 · 쉬는 날 · 고를 시간 없음)에는 "희망 시간을 선택해 주세요."를 내지 않는다
    const errors = bookingErrors(validateInquiry(input, kstToday(), centerIds), input, currentCenter());
    // 숨긴 칸(종류 · 설명회 · 센터)에 걸리면 고칠 수 없으므로 양식 위 안내로 알린다
    const hiddenErr = Object.keys(errors).filter((n) => form.querySelector(`[name="${n}"]`)?.closest('[data-pmr-hidden]'));
    if (showErrors(form, errors)) {
      // 날짜 칸 아래 안내와 같은 말이면 오류 상자는 숨겨 한 번만(쉬는 날 · 일요일 — 예약 화면과 같음)
      quietDayError(form);
      if (hiddenErr.length) setNotice(hiddenErr.map((n) => errors[n]).join(' '));
      return;
    }
    const row = toInquiryRow(input);
    const store = storage();
    // 연 뒤 3초 안에 누름(자동 채우기): 남은 시간만 기다렸다 보낸다 — 세 예약 화면과 같음(booking-send). 그동안 "접수 중…"으로 잠그고 두 번 눌러도 한 번만
    const wait = value(form, 'website').trim() === '' ? fillWaitMs(loadedAt, Date.now()) : 0;
    if (wait > 0) {
      sending = true;
      // 기다리는 동안 칸 잠금 · 기다리는 사이 창을 닫았거나(닫기 · Esc · 뒤로 · 다른 글) 쪽을 떠났으면 보내지 않음(PR #295 채점 B1)
      const go = await waitBeforeSend(form, wait, {
        stillMine: opts.stillMine,
        onStart: () => {
          lockSubmit(true, SUBMIT_NOTICE.waitLabel);
          setNotice(SUBMIT_NOTICE.waiting);
        },
        onEnd: () => {
          setNotice('');
          lockSubmit(false, SUBMIT_NOTICE.waitLabel);
        },
      });
      sending = false;
      if (!go) return;
    }
    const now = Date.now();
    // 1분 안에 같은 예약만 막는다 — 다른 화면에서 보낸 것도 견준다(세 예약 화면과 같음, 방문자 점검 1220 가-1)
    const block = repeatBlock(row, now, store);
    const verdict = spamCheck({
      honeypot: value(form, 'website'),
      loadedAt,
      now,
      lastSubmitAt: block ? now : null,
    });
    const done = () => {
      form.hidden = true;
      for (const el of section.querySelectorAll<HTMLElement>('.pmr__lead, .pmr__event, .pmr__enrolled')) el.hidden = true;
      result.hidden = false;
      // 양식을 내려 누른 자리의 스크롤이 남으면 접수 화면이 창보다 길 때(센터 전화 줄 · 단추) 제목이 창 윗줄 밑에 들어간다 — 맨 위(제목)부터(1221b G1)
      host.scrollTop = 0;
      result.focus({ preventScroll: true });
    };
    if (verdict === 'honeypot') return done();
    if (verdict === 'too-fast' || verdict === 'repeat') {
      setNotice(verdict === 'too-fast' ? NOTICE.tooFast : block === 'many' ? NOTICE.many : NOTICE.repeat);
      return;
    }
    sending = true;
    lockSubmit(true, '예약 중…');
    // 보내는 코드를 못 받으면(회선 끊김) 요청이 나가지 않았으므로 "보내지 못했습니다" + 센터 전화(세 예약 화면과 같음)
    const client = await loadToSend(form, lazySupabase);
    // 보내는 코드를 받는 사이 창을 떠났으면 보내지 않는다 — 떠날 때 이미 "보내지 않았습니다"라고 알렸다(PR #336 채점 B1)
    if (!opts.stillMine()) return;
    if (!client) {
      sending = false;
      lockSubmit(false, '예약 중…');
      return;
    }
    const center = currentCenter();
    const sendCenter = { name: center?.name ?? '', phone: center?.phone ? center.phoneText : null };
    // 앞서 보낸 같은 예약의 결과를 아직 모르면 내보내지 않는다(두 번 접수 막기, PR 336 재채점 E1 — 세 예약 화면과 같은 문)
    const held = holdSame(form, row, sendCenter, store);
    if (held) {
      sending = false;
      lockSubmit(false, '예약 중…');
      opts.onHeld(held === 'unknown' ? sendResult({ ok: false, unknown: true }, null, center) : null);
      return;
    }
    opts.onSend();
    const outcome = await sendOnce(client, row, sendCenter, store);
    sending = false;
    lockSubmit(false, '예약 중…');
    // 서버 거절 까닭은 세 예약 화면과 같은 말(설명회: 첫 문장이 같고 끝말만 창에 맞게 — lib/booking eventRejectInPost,
    // 정원이 차서 막 닫힘은 같은 "방금 마감" + 센터 전화, 진단 테스트 · 상담의 정기 휴무 거절은 같은 closedDayRejectText — 채점 #269 W2)
    const rejected = outcome.ok ? null : kind === 'event' ? eventRejectInPost(outcome.error, center?.phoneText ?? '') : closedDayRejectText(outcome.error);
    opts.onResult(sendResult(outcome, rejected, center));
    // 답을 기다리는 사이 창을 떠났으면 화면은 건드리지 않는다(창에는 이미 다른 글이 있다 — 스크롤 · 초점을 뺏지 않게)
    if (!opts.stillMine()) return;
    if (outcome.ok) {
      showSummary(result, summaryRows(row, currentCenter()?.name ?? '', event ? summaryEvent(event) : null), mapHref(row), outcome.edited ? { ...sendCenter, maybe: outcome.edited === 'maybe' } : null);
      done();
      return;
    }
    console.warn('[창 안 예약] 예약 전송 실패:', outcome.error);
    if (outcome.unknown) {
      showUnknown(form, sendCenter);
      return;
    }
    const reason = form.querySelector<HTMLElement>('[data-submit-reason]');
    const generic = form.querySelector<HTMLElement>('[data-submit-generic]');
    if (reason) {
      // 설명회 끝말의 "설명회·간담회·행사 일정 보기 →"는 실제 링크(화면 통일 점검 1219 가3 — 센터 화면이면 "공지사항 전체 보기 →")
      const at = rejected ? rejected.indexOf(POST_REJECT_LINK_TEXT) : -1;
      if (rejected && at >= 0) {
        const link = make('a', { href: others.href }, `${others.label} →`);
        reason.replaceChildren(rejected.slice(0, at), link, rejected.slice(at + POST_REJECT_LINK_TEXT.length));
      } else reason.replaceChildren(...phoneParts(rejected ?? '', currentCenter()?.phoneText)); // 정원 마감 안내의 센터 번호는 한 덩어리(방문자 점검 1220 가-1)
      reason.hidden = !rejected;
    }
    if (generic) generic.hidden = Boolean(rejected);
    if (submitError) {
      submitError.hidden = false;
      submitError.scrollIntoView({ block: 'center' });
    }
  });

  // [다른 자녀 예약하기]: 접수 안내 때 숨긴 머리 줄(안내 · 일정)을 되살리고 학생 칸만 비운 양식으로
  result.querySelector('[data-another]')?.addEventListener('click', () => {
    for (const el of section.querySelectorAll<HTMLElement>('.pmr__lead, .pmr__event, .pmr__enrolled')) el.hidden = false;
    restartForSibling(form, result);
  });

  section.append(root);
  if (!opts.stillMine()) return true;
  host.replaceChildren(section);
  return true;
}
