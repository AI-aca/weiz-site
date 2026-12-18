/**
 * 예약 양식의 날짜 · 시간 맞추기 · 접수 요약 · 다른 자녀 예약(운영 점검 Item 166 가) 1 · 2 · 4 · 5).
 *
 * - 첫 화면 JS 예산(docs/09, 센터 메인이 거의 참)에 넣지 않으려고 따로 둔다: 세 예약 화면(forms booking-client)은 양식을 처음 만질 때 · 제출 때
 *   import() 로 받고, 글 속 예약 창(posts/reserve.ts — 이미 늦게 받는 조각)은 바로 가져온다. 두 곳이 같은 조각을 받으므로 아래
 *   "마지막 접수" 기억도 한 화면 안에서 같이 쓴다.
 * - 센터 휴무 요일은 센터 정보의 운영 요일 글(centers.hours, 예: "화–금 · 토 운영 (일 · 월 정기휴무)")에서 읽는다. 요일을 코드에 적어 두지 않는다.
 *   글에서 읽을 수 없으면(null) 막지 않는다.
 * - 시간은 한국 시간(UTC+9 고정, 서머타임 없음 — post-event.ts 와 같은 셈)으로 판정한다. 기기 시간대와 상관없다.
 * - 개인정보(학생 이름 · 연락처)는 화면(textContent)과 이 조각의 변수에만 둔다. 주소 · 저장소(localStorage 등)에 쓰지 않는다.
 */
import { eunNeun } from './josa.ts';
import { EVENT_KIND_LABEL, eventWhenText, type EventKind } from './post-event.ts';
import { BOOKING_HEADING, EVENT_GROUP, KIND_OPTIONS, TIME_OPTIONS, type FieldErrors, type InquiryRow } from './booking.ts';

// ── 요일 · 한국 시간 ─────────────────────────────────────

const DAY_CHARS = '일월화수목금토';
const DASH = '[–\\-~∼]';

/** "화–금 · 토" → [2,3,4,5,6]. 요일 글자가 없으면 빈 배열 */
function parseDays(s: string): number[] {
  const out = new Set<number>();
  const re = new RegExp(`([${DAY_CHARS}])(?:\\s*${DASH}\\s*([${DAY_CHARS}]))?`, 'g');
  for (const m of s.matchAll(re)) {
    const a = DAY_CHARS.indexOf(m[1]);
    const b = m[2] ? DAY_CHARS.indexOf(m[2]) : a;
    // "월–일"처럼 한 주를 넘어가면 일(0)까지 돈다
    for (let d = a, n = 0; n < 7; d = (d + 1) % 7, n += 1) {
      out.add(d);
      if (d === b) break;
    }
  }
  return [...out].sort((x, y) => x - y);
}

/**
 * 운영 요일 글 → 쉬는 요일(0=일 … 6=토).
 * "(… 정기휴무)" · "(… 휴무)"가 있으면 그 요일, "매일"이면 빈 배열, "… 운영"만 있으면 운영 요일 밖. 읽을 수 없으면 null.
 */
export function closedWeekdays(hours: string | null | undefined): number[] | null {
  const s = (hours ?? '').trim();
  if (!s) return null;
  const off = /([^()]*?)\s*(?:정기\s*)?휴무/.exec(s.replace(/^.*\(/, ''));
  if (/휴무/.test(s) && off) {
    const days = parseDays(off[1]);
    if (days.length) return days;
  }
  if (/매일/.test(s)) return [];
  const open = /^(.*?)운영/.exec(s);
  const days = open ? parseDays(open[1]) : [];
  return days.length ? [0, 1, 2, 3, 4, 5, 6].filter((d) => !days.includes(d)) : null;
}

/** 쉬는 요일 글자: [0,1] → "일 · 월요일" */
export function weekdaysText(days: readonly number[]): string {
  return `${days.map((d) => DAY_CHARS[d]).join(' · ')}요일`;
}

/** 지금 한국 시간의 날짜(YYYY-MM-DD) · 하루 중 분 */
export function kstNow(now: number = Date.now()): { date: string; minutes: number } {
  const t = new Date(now + 9 * 3_600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return { date: `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`, minutes: t.getUTCHours() * 60 + t.getUTCMinutes() };
}

/** YYYY-MM-DD 의 요일(달력 날짜 그대로, 시간대와 상관없음). 형식이 틀리면 null */
export function weekdayOf(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d.getUTCDay();
}

/** "12월 22일(화)" */
export function dateText(iso: string): string {
  const wd = weekdayOf(iso);
  if (wd === null) return iso;
  const [, m, d] = iso.split('-').map(Number);
  return `${m}월 ${d}일(${DAY_CHARS[wd]})`;
}

// ── 희망 시간 ↔ 날짜 ─────────────────────────────────────

/**
 * 희망 시간 하나의 요일 · 고를 수 없게 되는 때(그날 한국 시간, 분).
 * "평일 14:00–16:00" → 월~금, 시작 14:00 이 지나면 그날은 못 고름. "토요일 오전 · 오후"는 시각이 적혀 있지 않아 정오를 기준으로만 쓴다
 * (오전은 정오에 끝나고, 오후는 정오에 시작한다 — 낱말 뜻만, 운영 시각을 지어내지 않음).
 */
export function slotOf(time: string): { days: number[]; cutoff: number } | null {
  const days = /^평일/.test(time) ? [1, 2, 3, 4, 5] : /^토요일/.test(time) ? [6] : /^일요일/.test(time) ? [0] : null;
  if (!days) return null;
  const hm = /(\d{1,2}):(\d{2})/.exec(time);
  const cutoff = hm ? Number(hm[1]) * 60 + Number(hm[2]) : /오전|오후/.test(time) ? 12 * 60 : 24 * 60;
  return { days, cutoff };
}

export type SlotFit = 'ok' | 'day' | 'past';

/** 고른 날짜에 이 희망 시간을 고를 수 있는지: 요일이 다르면 day, 오늘인데 이미 지났으면 past */
export function slotFit(date: string, time: string, now: number = Date.now()): SlotFit {
  const slot = slotOf(time);
  const wd = weekdayOf(date);
  if (!slot || wd === null) return 'ok';
  if (!slot.days.includes(wd)) return 'day';
  const k = kstNow(now);
  return date === k.date && k.minutes >= slot.cutoff ? 'past' : 'ok';
}

/** 쉬는 날 안내: "송도센터는 일 · 월요일 정기휴무입니다. 다른 날짜를 골라 주세요." */
export function closedText(centerName: string, closed: readonly number[]): string {
  return `${centerName}${eunNeun(centerName)} ${weekdaysText(closed)} 정기휴무입니다. 다른 날짜를 골라 주세요.`;
}

export const NO_SLOT_TEXT = '고른 날짜에는 고를 수 있는 희망 시간이 없습니다. 다른 날짜를 고르시거나 센터에 전화로 문의해 주세요.';
const PAST_TEXT = '오늘 이미 지난 시간입니다. 희망 시간을 다시 골라 주세요.';
const DAY_TEXT = (date: string) => `${dateText(date)}에는 고를 수 없는 시간입니다. 희망 시간을 다시 골라 주세요.`;

/** 그 날짜에 고를 수 있는 희망 시간 */
export function slotsFor(date: string, now: number = Date.now()): string[] {
  return TIME_OPTIONS.filter((t) => slotFit(date, t, now) === 'ok');
}

/**
 * 날짜 · 시간 검사(validateInquiry 와 같이 쓴다 — 거기서 형식 · 빈 값을 본 뒤). 설명회 참석은 날짜가 없다.
 * closed: 고른 센터의 쉬는 요일(null 이면 보지 않음). 오늘보다 앞선 날짜도 한국 시간으로 막는다.
 */
export function scheduleErrors(
  input: { kind: string; preferred_date: string; preferred_time: string },
  center: { name: string; closed: readonly number[] | null } | undefined,
  now: number = Date.now(),
): FieldErrors {
  const errors: FieldErrors = {};
  if (input.kind === 'event') return errors;
  const date = input.preferred_date.trim();
  const time = input.preferred_time.trim();
  if (weekdayOf(date) === null) return errors;
  if (date < kstNow(now).date) {
    errors.preferred_date = '오늘 이후 날짜를 선택해 주세요.';
    return errors;
  }
  const wd = weekdayOf(date) as number;
  if (center?.closed?.includes(wd)) errors.preferred_date = closedText(center.name, center.closed);
  else if (!TIME_OPTIONS.includes(time)) return errors;
  else if (slotsFor(date, now).length === 0) errors.preferred_time = NO_SLOT_TEXT;
  else {
    const fit = slotFit(date, time, now);
    if (fit === 'day') errors.preferred_time = DAY_TEXT(date);
    else if (fit === 'past') errors.preferred_time = PAST_TEXT;
  }
  return errors;
}

/**
 * 날짜 칸 · 시간 칸을 서로 맞춘다(날짜 · 센터를 바꿀 때 부른다).
 * - 날짜 칸 최솟값을 한국 시간 오늘로.
 * - 쉬는 날이면 날짜 칸 아래 안내([data-day-hint]), 그날 고를 시간이 없으면 같은 자리에 안내.
 * - 시간 칸에서 그날 맞지 않는 시간은 고를 수 없게(disabled). 이미 고른 시간이 맞지 않게 되면 비우고 그 사실을 시간 칸 아래([data-time-hint], role=status)에 알린다.
 */
export function syncSchedule(form: HTMLFormElement, center: { name: string; closed: readonly number[] | null } | undefined, now: number = Date.now()): void {
  const date = form.querySelector<HTMLInputElement>('[name="preferred_date"]');
  const time = form.querySelector<HTMLSelectElement>('[name="preferred_time"]');
  const dayHint = form.querySelector<HTMLElement>('[data-day-hint]');
  const timeHint = form.querySelector<HTMLElement>('[data-time-hint]');
  if (!date || !time) return;
  date.min = kstNow(now).date;
  const iso = date.value;
  const wd = weekdayOf(iso);
  const fits = wd === null ? TIME_OPTIONS : slotsFor(iso, now);
  const closed = wd !== null && center?.closed?.includes(wd) ? closedText(center.name, center.closed) : '';
  const say = (el: HTMLElement | null, text: string) => {
    if (!el) return;
    el.textContent = text;
    el.hidden = text === '';
  };
  say(dayHint, closed || (wd !== null && fits.length === 0 ? NO_SLOT_TEXT : ''));
  // 시간을 다시 고르면 "비웠습니다" 알림을 거둔다(한 번만 건다)
  if (!time.dataset.timeHintBound) {
    time.dataset.timeHintBound = '';
    time.addEventListener('change', () => say(timeHint, ''));
  }
  for (const o of time.options) if (o.value) o.disabled = !fits.includes(o.value);
  const picked = time.value;
  if (picked && !fits.includes(picked)) {
    time.value = '';
    const why = slotFit(iso, picked, now) === 'past' ? '오늘 이미 지난 시간이라' : `${dateText(iso)}에는 고를 수 없는 시간이라`;
    say(timeHint, `고르셨던 희망 시간(${picked})은 ${why} 비웠습니다. 다시 골라 주세요.`);
  } else if (picked || !iso) say(timeHint, '');
}

// ── 접수 요약 ────────────────────────────────────────────

export interface SummaryEvent {
  title: string;
  /** 일시 글자(eventWhenText) */
  when: string;
  location?: string | null;
  /** 종류 이름(설명회 · 간담회 · 행사) */
  kindLabel?: string;
}

/** 고른 일정(UpcomingEvent · PostEvent) → 요약에 쓸 글자(일시는 고르기 칸 · 상세와 같은 eventWhenText, 한국 시간) */
export function summaryEvent(e: { title: string; event_at: string; ends_at?: string | null; location?: string | null; kind?: EventKind }): SummaryEvent {
  return {
    title: e.title,
    when: eventWhenText({ event_at: e.event_at, ends_at: e.ends_at ?? null }),
    location: e.location ?? null,
    kindLabel: e.kind ? EVENT_KIND_LABEL[e.kind] : undefined,
  };
}

/**
 * 방금 보낸 예약의 요약 줄(접수 완료 화면): 센터 · 예약 종류 · 학생 이름 · 희망 날짜 · 시간 또는 일정 · 일시 · 장소.
 * 보낸 행(toInquiryRow)에서 만든다 — 화면 글자만, 저장하지 않는다.
 */
export function summaryRows(row: Pick<InquiryRow, 'kind' | 'student_name' | 'preferred_date' | 'preferred_time'>, centerName: string, event?: SummaryEvent | null): [string, string][] {
  const kindLabel = row.kind === 'event' ? (event?.kindLabel ? `${event.kindLabel} 참석` : (KIND_OPTIONS.find((o) => o.value === 'event')?.label ?? EVENT_GROUP)) : (KIND_OPTIONS.find((o) => o.value === row.kind)?.label ?? BOOKING_HEADING[row.kind]);
  const rows: [string, string][] = [
    ['센터', centerName],
    ['예약 종류', kindLabel],
    ['학생 이름', row.student_name],
  ];
  if (row.kind === 'event') {
    if (event?.title) rows.push(['일정', event.title]);
    if (event?.when) rows.push(['일시', event.when]);
    if (event?.location) rows.push(['장소', event.location]);
  } else {
    if (row.preferred_date) rows.push(['희망 날짜', dateText(row.preferred_date)]);
    if (row.preferred_time) rows.push(['희망 시간', row.preferred_time]);
  }
  return rows;
}

/** 요약 줄을 접수 완료 화면의 [data-booking-summary](dl)에 그린다(textContent 만). 빈 목록이면 비우고 숨긴다 */
export function showSummary(result: HTMLElement, rows: readonly [string, string][]): void {
  const dl = result.querySelector<HTMLElement>('[data-booking-summary]');
  if (!dl) return;
  dl.replaceChildren(
    ...rows.map(([k, v]) => {
      const div = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = k;
      dd.textContent = v;
      div.append(dt, dd);
      return div;
    }),
  );
  dl.hidden = rows.length === 0;
}

// ── 다시 보내기 · 다른 자녀 ──────────────────────────────

/** 이 화면에서 마지막으로 접수한 내용(메모리만 — 새로 고치면 사라지고, 그때는 1분 제한이 전처럼 막는다) */
let lastKey: string | null = null;

/** 보낸 행 → 비교 열쇠 */
export function submitKey(row: InquiryRow): string {
  return JSON.stringify(row);
}

export function rememberSubmit(row: InquiryRow): void {
  lastKey = submitKey(row);
}

/**
 * 1분 다시 보내기 제한(spamCheck 'repeat')을 넘겨도 되는지: 이 화면에서 방금 보낸 것과 내용이 다르면(다른 자녀 — 학생 이름이 다름 등) 넘긴다.
 * 같은 내용이거나 이 화면에서 보낸 기록이 없으면(새로 고침 · 다른 탭) 전처럼 막는다.
 */
export function allowRepeat(row: InquiryRow): boolean {
  return lastKey !== null && lastKey !== submitKey(row);
}

/** 시험용: 기억 지우기 */
export function forgetSubmit(): void {
  lastKey = null;
}

/** [다른 자녀 예약하기]가 비우는 칸(학생 칸만 — 보호자 연락처 · 센터 · 예약 종류 · 일정은 그대로) */
export const SIBLING_CLEAR = ['student_name', 'school', 'grade'] as const;

/**
 * 접수 완료 화면 → 같은 양식으로 돌아가 학생 칸만 비운다. 요약은 지운다(화면에 남기지 않음). 초점은 학생 이름 칸.
 */
export function restartForSibling(form: HTMLFormElement, result: HTMLElement): void {
  for (const name of SIBLING_CLEAR) {
    const c = form.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
    if (c) c.value = '';
  }
  const mismatch = form.querySelector<HTMLElement>('[data-grade-mismatch]');
  if (mismatch) {
    mismatch.textContent = '';
    mismatch.hidden = true;
  }
  showSummary(result, []);
  result.hidden = true;
  form.hidden = false;
  form.querySelector<HTMLInputElement>('[name="student_name"]')?.focus();
}
