/**
 * 예약 양식의 날짜 · 시간 맞추기 · 접수 요약 · 다른 자녀 예약(운영 점검 Item 166 가) 1 · 2 · 4 · 5).
 *
 * - 첫 화면 JS 예산(docs/09, 센터 메인이 거의 참)에 넣지 않으려고 따로 둔다: 세 예약 화면(forms booking-client)은 양식을 처음 만질 때 · 제출 때
 *   import() 로 받고, 글 속 예약 창(posts/reserve.ts — 이미 늦게 받는 조각)은 바로 가져온다. 두 곳이 같은 조각을 받으므로 아래
 *   "마지막 접수" 기억도 한 화면 안에서 같이 쓴다.
 * - 센터 휴무 요일은 센터 정보 화면에서 고른 정기 휴무 칸(centers.closed_weekdays — 묶음 CD, 관리자 점검 1219 D-3)을 쓴다(centerClosedDays).
 *   칸이 없는 DB · 아직 고르지 않은 센터(null)는 운영 요일 글(centers.hours, 예: "월–금 · 토 운영 (일 정기휴무)" — 지금 다섯 센터 모두 이 값)에서 읽는다. 요일을 코드에 적어 두지 않는다.
 *   글에서 읽을 수 없으면(null) 막지 않는다.
 * - 시간은 한국 시간(UTC+9 고정, 서머타임 없음 — post-event.ts 와 같은 셈)으로 판정한다. 기기 시간대와 상관없다.
 * - 개인정보(학생 이름 · 연락처)는 화면(textContent)과 이 조각의 변수에만 둔다. 주소 · 저장소(localStorage 등)에 쓰지 않는다
 *   (1분 다시 보내기 견주기는 비교용 값의 해시와 시각만 저장소에 둔다 — repeatBlock).
 */
import { eunNeun, euroRo } from './josa.ts';
import { EVENT_KIND_LABEL, eventWhenText, type EventKind } from './post-event.ts';
import { BOOKING_HEADING, EVENT_GROUP, KIND_OPTIONS, KINDER_GRADE, kstToday, lockForm, submitInquiry, telHref, TIME_OPTIONS, type FieldErrors, type InquiryRow, type SubmitResult } from './booking.ts';
import { MIN_FILL_MS } from './booking-submit.ts';
import { phoneParts } from './booking-phone.ts';
import { PICKS, PICKS_KEY, RECENT_SUBMIT_KEY, TRIP_KEY } from './booking-trip-key.ts';

// ── 요일 · 한국 시간 ─────────────────────────────────────

const DAY_CHARS = '일월화수목금토';
const DASH = '[–\\-~∼]';

const DAY_RANGE = `[${DAY_CHARS}](?:\\s*${DASH}\\s*[${DAY_CHARS}])?`;
/** 요일 묶음 글 전체: "화–금 · 토", "일, 월" — 요일 글자와 나눔표 밖의 글자가 섞이면 맞지 않는다 */
const DAYS_ONLY = new RegExp(`^${DAY_RANGE}(?:\\s*[·,/、]?\\s*${DAY_RANGE})*$`);

/**
 * "화–금 · 토" → [2,3,4,5,6]. 요일 묶음이 아니면 null(못 알아본 글 — 막지 않는 쪽으로).
 * 흔한 말은 먼저 고친다: "월요일" → "월", "평일" → "월–금", "주말" → "토 · 일", "공휴일" · "매주"는 뺀다
 * ("일"자를 일요일로 잘못 읽지 않게 — 독립 채점 #254 권고 1).
 */
function parseDays(raw: string): number[] | null {
  const s = raw
    .replace(/(?:법정\s*)?공휴일|매주|매월/g, ' ')
    .replace(/및|그리고/g, ' · ')
    .replace(/평일/g, '월–금')
    .replace(/주말/g, '토 · 일')
    .replace(/요일/g, '')
    .replace(/^[\s·,/、]+|[\s·,/、]+$/g, '');
  if (!s) return [];
  if (!DAYS_ONLY.test(s)) return null;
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
 * "(… 정기휴무)" · "(… 휴무)"가 있으면 그 요일, "매일"이면 빈 배열, "… 운영"만 있으면 운영 요일 밖.
 * 읽을 수 없으면 null — 날짜를 막지 않는다(잘못 막는 것보다 안전). "(공휴일 휴무)"처럼 요일이 아닌 휴무는 운영 요일로 판단한다.
 */
export function closedWeekdays(hours: string | null | undefined): number[] | null {
  const s = (hours ?? '').trim();
  if (!s) return null;
  const off = /([^()]*?)\s*(?:정기\s*)?휴무/.exec(s.replace(/^.*(?:\(|운영)/, ''));
  if (off) {
    const days = parseDays(off[1]);
    if (days === null) return null;
    if (days.length) return days;
  }
  if (/매일/.test(s)) return [];
  const open = /^(.*?)운영/.exec(s);
  const days = open ? parseDays(open[1]) : null;
  return days?.length ? [0, 1, 2, 3, 4, 5, 6].filter((d) => !days.includes(d)) : null;
}

/** 정기 휴무 칸 값(1=월 … 6=토 배열, 묶음 CD) → 요일 배열(작은 순). 배열이 아니면 null(칸 없는 DB · 고르지 않음) */
export function closedWeekdaysColumn(v: unknown): number[] | null {
  if (!Array.isArray(v)) return null;
  const days = v.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 6);
  return [...new Set(days)].sort((a, b) => a - b);
}

/**
 * 양식을 연 뒤 MIN_FILL_MS(3초)가 지나기 전에 누름(자동 채우기를 쓰는 학부모): 다시 누르게 하지 않고 남은 시간만큼 기다렸다 보낸다.
 * 돌려주는 값 = 남은 ms(지났으면 0). 기다리는 동안 단추는 SUBMIT_NOTICE.waitLabel 로 잠그고 SUBMIT_NOTICE.waiting 을 알린다(전체 돌아보기 1221 고치면 좋은 것 1).
 * 숨은 칸(honeypot) · 1분 같은 예약 막기 · 서버 검사는 그대로다.
 */
export function fillWaitMs(loadedAt: number, now: number): number {
  const left = MIN_FILL_MS - (now - loadedAt);
  return left > 0 ? Math.min(left, MIN_FILL_MS) : 0;
}

/**
 * 3초 안 누름의 기다림(fillWaitMs 만큼) — 네 예약 곳이 같은 길을 쓴다.
 * - 기다리는 동안 양식 칸을 모두 잠근다(고친 값이 반영되지 않는 일이 없게 — 기다리기 전에 읽은 값이 그대로 나간다). 끝나면 잠근 칸만 푼다.
 * - 기다리는 사이 쪽을 떠났거나(pagehide — 뒤로 가기 캐시로 돌아와도), 양식이 화면에서 사라졌거나(창 닫기 · Esc · 뒤로 · 다른 글),
 *   부르는 쪽이 더는 제 것이 아니라고 하면(stillMine) false — 보내지 않는다(PR #295 채점 B1).
 */
export async function waitBeforeSend(
  form: HTMLFormElement,
  wait: number,
  opts: { stillMine?: () => boolean; onStart?: () => void; onEnd?: () => void } = {},
): Promise<boolean> {
  let left = false;
  const onHide = () => {
    left = true;
  };
  window.addEventListener('pagehide', onHide);
  lockForm(form, true);
  opts.onStart?.();
  try {
    await new Promise((res) => setTimeout(res, wait));
  } finally {
    window.removeEventListener('pagehide', onHide);
    lockForm(form, false);
    opts.onEnd?.();
  }
  const onScreen = form.isConnected && !form.hidden && form.getClientRects().length > 0;
  return !left && onScreen && (opts.stillMine?.() ?? true);
}

/** 스팸 1단계에 걸렸을 때: 네 예약 곳(통합 메인 · 센터 메인 · /reserve/ · 글 안 예약 창)이 같은 말을 쓴다 */
export const SUBMIT_NOTICE = {
  /** 3초 안에 누름 — 기다렸다 저절로 보낸다(양식 위 안내 줄 role="status" 로 화면 읽기 도구에도 전함) */
  waiting: '예약을 접수하고 있습니다. 잠시만 기다려 주세요.',
  waitLabel: '접수 중…',
  // 기다린 뒤에도 3초가 지나지 않았을 때만(기기 시계가 거꾸로 감 등) — 보통은 나오지 않는다
  tooFast: '입력 내용을 확인한 뒤 잠시 후 다시 눌러 주세요.',
  // 같은 예약을 1분 안에 다시 누름 — 지금 누른 것이 들어가지 않았음을 앞에 둔다(방문자 점검 1220 가-1)
  repeat: '같은 예약을 방금 보내셨습니다. 이 예약은 다시 보내지 않았습니다. 고쳐서 다시 보내시려면 1분 뒤에 눌러 주세요.',
  // 앞서 보낸 같은 예약의 답을 아직 못 받음(PR 336 재채점 E1). 답이 오면 아래 둘 가운데 하나로, 끝내 모르면 showUnknown 으로 바뀐다
  checking: '앞서 보낸 예약을 확인하는 중입니다. 이 예약은 보내지 않았습니다. 잠시만 기다려 주세요.',
  earlierOk: '앞서 보낸 예약이 접수되었습니다. 이 예약은 다시 보내지 않았습니다.',
  earlierFail: '앞서 보낸 예약이 접수되지 않았습니다. 예약하기를 다시 눌러 주세요.',
  // 1분 안에 여러 건(SIBLING_MAX_PER_MINUTE)을 보냄
  many: '1분 안에 예약을 여러 건 보내셨습니다. 이 예약은 보내지 않았습니다. 1분 뒤에 다시 눌러 주세요.',
} as const;

/**
 * 서버(묶음 CD 트리거 inquiries_closed_day_guard)가 정기 휴무로 거절한 글 → 방문자 안내(채점 #269 권고 R2). 정기 휴무 거절이 아니면 null.
 * 센터 정보에서 휴무 요일을 바꾼 뒤 사이트를 다시 반영하기 전에는 양식이 옛 요일로 날짜를 받으므로, 서버 거절을 "잠시 후 다시 시도" 대신 이 글로 보인다.
 * DB 글: "송도센터은(는) 월요일 정기휴무입니다. 다른 날짜를 골라 주세요."(supabase/center-closed-days.sql — 시험이 SQL 의 글과 짝을 본다)
 */
// 센터 이름은 글 처음부터(빈칸이 있는 이름도 통째로 — 채점 #269 W3)
// 서버 글은 "정기휴무"(붙임 — 운영에 넣은 SQL 그대로), 띄어 쓴 꼴도 읽는다
const CLOSED_DAY_DB = /^\s*(.+?)은\(는\) ([월화수목금토])요일 정기\s*휴무입니다/;
export function closedDayRejectText(error: string | undefined): string | null {
  const m = error ? CLOSED_DAY_DB.exec(error) : null;
  if (!m) return null;
  return `고른 날짜는 ${m[1]} 정기 휴무일(${m[2]}요일)입니다. 휴무 요일이 최근에 바뀌었을 수 있습니다. 다른 날짜를 골라 주세요.`;
}

/**
 * 센터의 쉬는 요일(0=일 … 6=토). 정기 휴무 칸이 있으면 일요일 + 그 요일, 칸이 없거나 비었으면(null — 옛 DB) 운영 요일 글 읽기(closedWeekdays).
 * 방문자 예약(BookingForm) · 관리자 예약 고치기 · 넣기(admin/inquiry-edit.ts scheduleCenter)가 같은 함수를 쓴다. 서버는 트리거 inquiries_closed_day_guard.
 */
export function centerClosedDays(c: { closed_weekdays?: unknown; hours?: string | null }): number[] | null {
  const picked = closedWeekdaysColumn(c.closed_weekdays);
  return picked ? [0, ...picked] : closedWeekdays(c.hours ?? null);
}

/** 쉬는 요일 글자: [0,1] → "일 · 월요일" */
export function weekdaysText(days: readonly number[]): string {
  return `${days.map((d) => DAY_CHARS[d]).join(' · ')}요일`;
}

/** 지금 한국 시간의 날짜(YYYY-MM-DD) · 하루 중 분 */
export function kstNow(now: number = Date.now()): { date: string; minutes: number } {
  const t = new Date(now + 9 * 3_600_000);
  return { date: kstToday(now), minutes: t.getUTCHours() * 60 + t.getUTCMinutes() };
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

/**
 * 쉬는 날 안내: 고른 날의 요일만 — "송도센터는 수요일 정기 휴무입니다. 다른 날짜를 골라 주세요."
 * 쉬는 요일을 모두 늘어놓으면 일요일(휴무가 아니라 온라인 예약을 받지 않는 날 — SUNDAY_TEXT)까지 "정기 휴무"로 말하게 되어 두 안내가 어긋난다(통합 점검 2 4-1 · 4-2).
 * "정기 휴무"는 띄어 쓴다(관리자 글 · 서버 거절 안내 "정기 휴무일"과 같게).
 */
export function closedText(centerName: string, weekday: number): string {
  return `${centerName}${eunNeun(centerName)} ${weekdaysText([weekday])} 정기 휴무입니다. 다른 날짜를 골라 주세요.`;
}

/** 날짜 · 시간 검사가 받는 센터(전화는 고를 시간이 없는 날 안내에 쓴다) */
export interface ScheduleCenter {
  name: string;
  closed: readonly number[] | null;
  phone?: string | null;
  phoneText?: string;
}

/**
 * 센터가 여는 날인데 온라인으로 고를 희망 시간이 없는 날(예: 매일 여는 센터의 일요일 — 일요일 시간대는 원장님 답을 기다림,
 * 오늘인데 시간대가 모두 지남): "이 날짜는 온라인으로 시간을 고를 수 없습니다. 청라센터로 전화해 주세요."
 * 날짜 칸 아래 안내와 보내기 때 오류가 같은 말이다(독립 채점 #254 막음 1).
 */
export function noSlotText(centerName?: string): string {
  const name = centerName || '센터';
  return `이 날짜는 온라인으로 시간을 고를 수 없습니다. ${name}${euroRo(name)} 전화해 주세요.`;
}
/**
 * 일요일: 상담 · 진단 테스트 예약은 다섯 센터 모두 평일 · 토요일만 받는다(원장님 2026-12-18 — 청라센터처럼 일요일에 여는 센터도 같음).
 * 센터가 쉬는 날이라는 뜻이 아니므로 "상담 불가" · "휴무"라고 하지 않는다. 안내 뒤에 센터 전화 걸기 링크를 붙인다.
 */
export const SUNDAY_TEXT = '일요일은 온라인 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.';
const PAST_TEXT = '오늘 이미 지난 시간입니다. 희망 시간을 다시 골라 주세요.';
const DAY_TEXT = (date: string) => `${dateText(date)}에는 고를 수 없는 시간입니다. 희망 시간을 다시 골라 주세요.`;

/** 그 날짜에 고를 수 있는 희망 시간 */
export function slotsFor(date: string, now: number = Date.now()): string[] {
  return TIME_OPTIONS.filter((t) => slotFit(date, t, now) === 'ok');
}

/**
 * 고른 날짜 · 센터에 고를 수 있는 희망 시간 — 방문자 양식(syncSchedule)과 관리자 직접 예약 넣기(관리자 점검 1220 나-2)가 같이 쓴다.
 * 날짜가 없으면 모두, 센터 정기 휴무 요일이면 없음(일요일은 slotsFor 가 막음), 그 밖은 요일 · 오늘 지난 시간으로(slotsFor).
 */
export function timeChoices(iso: string, center: ScheduleCenter | undefined, now: number = Date.now()): readonly string[] {
  const wd = weekdayOf(iso);
  if (wd === null) return TIME_OPTIONS;
  return wd !== 0 && center?.closed?.includes(wd) ? [] : slotsFor(iso, now);
}

/**
 * 날짜 · 시간 검사(validateInquiry 와 같이 쓴다 — 거기서 형식 · 빈 값을 본 뒤). 설명회 참석은 날짜가 없다.
 * closed: 고른 센터의 쉬는 요일(null 이면 보지 않음). 오늘보다 앞선 날짜도 한국 시간으로 막는다.
 * 날짜에 걸리는 오류(쉬는 날 · 고를 시간이 없는 날)는 날짜 칸에 단다 — 희망 시간이 비어 있어도 먼저 본다.
 */
export function scheduleErrors(
  input: { kind: string; preferred_date: string; preferred_time: string },
  center: ScheduleCenter | undefined,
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
  if (wd === 0) errors.preferred_date = SUNDAY_TEXT;
  else if (center?.closed?.includes(wd)) errors.preferred_date = closedText(center.name, wd);
  else if (slotsFor(date, now).length === 0) errors.preferred_date = noSlotText(center?.name);
  else if (TIME_OPTIONS.includes(time)) {
    const fit = slotFit(date, time, now);
    if (fit === 'day') errors.preferred_time = DAY_TEXT(date);
    else if (fit === 'past') errors.preferred_time = PAST_TEXT;
  }
  return errors;
}

/**
 * 보내기 때 오류 합치기: 형식 · 빈 칸 검사(validateInquiry) + 날짜 · 시간 검사(scheduleErrors).
 * 날짜 칸에 걸린 날(쉬는 날 · 고를 시간이 없는 날)에는 "희망 시간을 선택해 주세요."를 내지 않는다 — 고를 수 없는 시간을 고르라는 모순을 없앤다.
 */
export function bookingErrors(
  base: FieldErrors,
  input: { kind: string; preferred_date: string; preferred_time: string },
  center: ScheduleCenter | undefined,
  now: number = Date.now(),
): FieldErrors {
  const more = scheduleErrors(input, center, now);
  const out = { ...base, ...more };
  if (more.preferred_date) delete out.preferred_time;
  return out;
}

/**
 * 알림 줄에 글을 쓴다. 알림 줄(role=status)은 늘 그려 두고(hidden 을 쓰지 않음 — 화면 읽기가 바뀐 글을 놓치지 않게, 빈 줄은 CSS 로 높이 0)
 * 글만 바꾼다(독립 채점 #254 권고 3). call: 센터 전화 걸기 링크를 뒤에 붙인다.
 */
function say(el: HTMLElement | null, text: string, call?: ScheduleCenter): void {
  if (!el) return;
  el.hidden = false;
  const parts: (string | Node)[] = text ? [text] : [];
  if (text && call) {
    if (call.phone) {
      const a = document.createElement('a');
      a.className = 'bf-call';
      a.href = telHref(call.phone);
      a.textContent = `${call.phoneText || call.name} 전화 걸기`;
      parts.push(' ', a);
    } else if (call.phoneText) parts.push(' (', ...phoneParts(call.phoneText, call.phoneText), ')');
  }
  el.replaceChildren(...parts);
}

/**
 * 날짜 칸 · 시간 칸을 서로 맞춘다(날짜 · 센터를 바꿀 때 부른다).
 * - 날짜 칸 최솟값을 한국 시간 오늘로.
 * - 일요일이면 일요일 안내, 센터가 쉬는 날이면 휴무 안내([data-day-hint]) — 둘 다 센터 전화 걸기 링크를 붙이고 희망 시간을 모두 막는다. 여는 날인데 고를 시간이 없으면 같은 자리에 전화 안내 + 센터 전화 걸기 링크. 다른 날짜를 고르면 곧바로 거둔다.
 * - 시간 칸에서 그날 맞지 않는 시간은 고를 수 없게(disabled). 이미 고른 시간이 맞지 않게 되면 비우고 그 사실을 시간 칸 아래([data-time-hint], role=status)에 알린다.
 *   그 알림은 알린 날짜에만 둔다 — 날짜를 다시 바꾸거나 시간을 새로 고르면 거둔다(일요일 → 평일로 고친 뒤에도 "12월 20일(일)에는…"이 남던 것, 방문자 점검 2026-12-19 나3).
 *   같은 날짜로 다시 불려도(센터 칸 · 첫 초점) 알림은 그대로 둔다.
 */
export function syncSchedule(form: HTMLFormElement, center: ScheduleCenter | undefined, now: number = Date.now()): void {
  keepPicks();
  const date = form.querySelector<HTMLInputElement>('[name="preferred_date"]');
  const time = form.querySelector<HTMLSelectElement>('[name="preferred_time"]');
  const dayHint = form.querySelector<HTMLElement>('[data-day-hint]');
  const timeHint = form.querySelector<HTMLElement>('[data-time-hint]');
  if (!date || !time) return;
  // 값이 다를 때만 넣는다: 같은 값이어도 다시 넣으면 Chrome 이 자판으로 치던 날짜를 끊는다 — 숫자마다 change 로 여기가 불려
  // 한국어 화면은 27일이 7일로, 영어 화면은 빈 날짜로 남았다(2026-12-24)
  const today = kstNow(now).date;
  if (date.min !== today) date.min = today;
  const iso = date.value;
  const wd = weekdayOf(iso);
  // 센터가 쉬는 요일은 일요일처럼 희망 시간을 모두 막는다(평일 시간이 열려 있으면 고를 수 있는 것처럼 보임 — 운영 점검 live-1218d 고칠 것 1)
  const closedDay = wd !== null && wd !== 0 && Boolean(center?.closed?.includes(wd));
  const fits = timeChoices(iso, center, now);
  const call = center ?? { name: '센터', closed: null };
  if (wd === 0) say(dayHint, SUNDAY_TEXT, call);
  else if (closedDay && center?.closed) say(dayHint, closedText(center.name, wd as number), call);
  else if (wd !== null && fits.length === 0) say(dayHint, noSlotText(center?.name), call);
  else say(dayHint, '');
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
    if (timeHint) timeHint.dataset.forDate = iso;
  } else if (picked || !iso || timeHint?.dataset.forDate !== iso) say(timeHint, '');
}

/**
 * 보내기 때 날짜 칸 오류가 날짜 칸 아래 안내([data-day-hint] — 일요일 · 쉬는 날 · 고를 시간 없음)와 같은 말이면 오류 상자를 숨긴다
 * (같은 문장이 두 번 나오지 않게 — 운영 점검 live-1218d 고칠 것 1). 칸은 aria-invalid 그대로 두고, 안내 줄을 aria-describedby 로 읽는다.
 * 숨길 때 글자도 비운다: aria-describedby 로 직접 가리킨 요소는 hidden 이어도 그 글자가 칸 설명에 들어가 화면 읽기가 같은 말을 두 번 읽는다(PR #258 채점 고칠 것 1).
 * 오류 상자를 그린 뒤(showErrors) 부른다. 안내 줄이 같은 말이 아니면 오류 상자를 그대로 둔다.
 */
export function quietDayError(form: HTMLFormElement): void {
  const box = form.querySelector<HTMLElement>('[data-error-for="preferred_date"]');
  const text = box?.querySelector('[data-error-text]')?.textContent?.trim() ?? '';
  const hint = form.querySelector<HTMLElement>('[data-day-hint]')?.textContent?.trim() ?? '';
  if (box && !box.hidden && text && hint.startsWith(text)) {
    box.hidden = true;
    box.querySelector('[data-error-text]')?.replaceChildren();
  }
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
    if (event?.location?.trim()) rows.push(['장소', event.location.trim()]);
  } else {
    if (row.preferred_date) rows.push(['희망 날짜', dateText(row.preferred_date)]);
    if (row.preferred_time) rows.push(['희망 시간', row.preferred_time]);
  }
  return rows;
}

/**
 * 접수 완료 화면의 [오시는 길] 주소: 진단 테스트 · 상담은 그 센터 메인의 지도. 설명회 · 간담회 · 행사는 센터 밖에서 열 수 있어
 * 센터 지도를 두지 않고(null) 요약의 "장소" 줄만 보인다(총괄 결정 2026-12-25).
 */
export function mapHref(row: Pick<InquiryRow, 'kind' | 'center_id'>): string | null {
  return row.kind === 'event' || !row.center_id ? null : `/${row.center_id}/#map`;
}

/**
 * 요약 줄을 접수 완료 화면의 [data-booking-summary](dl)에 그린다(textContent 만). 빈 목록이면 비우고 숨긴다. map: [오시는 길] 주소(없으면 숨김)
 * edited: 고친 내용이 센터에 가지 않은 예약의 센터(sendOnce edited) — 제목을 바꾸고 센터 전화를 알린다. 요약 줄(센터 · 종류 · 이름 · 일정)은 앞서 접수된 것과 같다(flightKey) */
export function showSummary(result: HTMLElement, rows: readonly [string, string][], map: string | null = null, edited: SendCenter | null = null): void {
  const title = result.querySelector<HTMLElement>('[data-booking-title]');
  if (title) title.textContent = edited ? EARLIER_IN : '예약이 접수되었습니다.';
  const told = result.querySelector<HTMLElement>('[data-booking-edited]');
  if (told) {
    told.replaceChildren(...(edited ? phoneParts(editedText(edited), edited.phone, true) : []));
    told.hidden = !edited;
  }
  const link = result.querySelector<HTMLAnchorElement>('[data-booking-map]');
  if (link) {
    link.hidden = !map;
    if (map) link.href = map;
  }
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

/**
 * 1분 안에 보낸 예약의 요약(방문자 점검 1220 가-1): 다른 화면 · 새로 연 화면에서도 견주려고 저장소(RECENT_SUBMIT_KEY)에 둔다.
 * 요약은 비교용 값(예약 종류 · 센터 · 학생 이름 · 일정)을 이어 붙인 글의 해시와 보낸 시각뿐이다 — 이름 · 연락처 글자는 남기지 않는다.
 * 저장소가 막힌 브라우저(사생활 보호 모드 등)에서는 이 화면 메모리(recentMemo)만으로 견준다.
 * 서버(inquiries)에는 중복 막기 규칙이 없다(일정 정원 · 휴무 검사뿐) — 같은 예약 1분 막기는 이 브라우저 쪽 하나다.
 */
export { RECENT_SUBMIT_KEY };
export const RECENT_MS = 60_000;
/** 접수가 확인되지 않은 예약의 번호를 이어 쓰는 동안 — 1분이 지나 다시 눌러도, 앞서 보낸 것이 접수돼 있었으면 두 번 접수되지 않는다. 기간을 바꾸면 개인정보 처리방침 8항도 고친다(privacy.test.ts) */
export const KEEP_ID_MS = 24 * 60 * 60_000;
interface Recent {
  at: number;
  k: string;
  /** 보냈지만 접수가 확인되지 않은 예약: sending 답을 기다림 · unknown 답을 못 받음 · failed 서버가 받지 않음(막지 않고 번호만 이어 쓴다). 없으면 접수된 예약 */
  s?: 'sending' | 'unknown' | 'failed';
  /** 예약 번호(inquiries.id) — 같은 예약을 다시 보낼 때 같은 번호를 써 서버가 두 번째를 받지 않게 한다 */
  id?: string;
  /** 견주는 열쇠(submitKey 에 보호자 연락처를 더한 해시) */
  f?: string;
  /** 이 번호로 보내 접수됐을 수 있는 내용마다의 해시(행 전체, 서버가 받지 않은 것은 뺀다) — 이미 접수돼 있었을 때 그 뒤 고친 것이 있는지 견준다 */
  d?: string[];
}
let recentMemo: Recent[] = [];

/** 1분 안에 보낼 수 있는 건수(처음 1건 + 다른 예약 3건 — 화면을 가리지 않고 센다). 넘으면 1분 막는다(독립 채점 #254 권고 4) */
export const SIBLING_MAX_PER_MINUTE = 4;

/** 53비트 글 해시(cyrb53) — 비교용(되돌릴 수 없게 요약만 남긴다) */
function hash(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** 보낸 행 → 비교 열쇠: 학생 이름 · 예약 종류 · 일정(설명회는 일정 id, 진단 테스트 · 상담은 희망 날짜 · 시간) · 센터 가운데 하나라도 다르면 다른 열쇠 */
export function submitKey(row: InquiryRow): string {
  const name = (row.student_name ?? '').normalize('NFC').replace(/\s+/g, '');
  return hash([row.kind, row.center_id, name, row.event_id ?? '', row.preferred_date ?? '', row.preferred_time ?? ''].join('\u0001'));
}

function readRecent(store: Pick<Storage, 'getItem'> | null, now: number): Recent[] {
  let saved: Recent[] = [];
  try {
    const v: unknown = JSON.parse(store?.getItem(RECENT_SUBMIT_KEY) ?? '[]');
    if (Array.isArray(v)) saved = v.filter((r): r is Recent => typeof r?.at === 'number' && typeof r?.k === 'string');
  } catch {
    saved = [];
  }
  const seen = new Set<string>();
  return [...recentMemo, ...saved].filter((r) => {
    const id = r.id ?? `${r.at}:${r.k}`;
    if (seen.has(id) || now - r.at < 0 || now - r.at >= (r.s ? KEEP_ID_MS : RECENT_MS)) return false;
    seen.add(id);
    return true;
  });
}

/** 접수된 예약을 기억한다(1분 지난 것은 지운다) */
export function rememberSubmit(row: InquiryRow, now: number = Date.now(), store: Pick<Storage, 'getItem' | 'setItem'> | null = null): void {
  writeRecent([...readRecent(store, now), { at: now, k: submitKey(row) }], store);
}

/** 보내는 중 표시는 다른 화면이 고칠 수 있으므로 저장소에 적혔으면 저장소 것만 믿고, 저장소가 막혔을 때만 이 화면 메모리에 둔다 */
function writeRecent(list: Recent[], store: Pick<Storage, 'setItem'> | null): void {
  let saved = false;
  try {
    store?.setItem(RECENT_SUBMIT_KEY, JSON.stringify(list));
    saved = Boolean(store);
  } catch {
    // 저장 실패는 무시한다(이 화면 메모리로만 견준다)
  }
  recentMemo = saved ? list.filter((r) => !r.s) : list;
}

// ── 보내는 중 · 결과를 모르는 예약(PR 336 재채점 E1 · E3) ─────

type Store = Pick<Storage, 'getItem' | 'setItem'> | null;
export interface SendCenter {
  name: string;
  /** 없으면(자리표시) null */
  phone: string | null;
  /** 고친 내용이 접수됐는지 모름(SubmitResult.edited 'maybe') — editedText 가 단정하지 않는다 */
  maybe?: boolean;
}

/** 답은 늦어도 10초(lib/supabase REQUEST_TIMEOUT_MS)면 정해진다. 이보다 오래 "보내는 중"이면 보낸 화면이 사라진 것 — 모름으로 본다 */
export const SEND_MAX_MS = 12_000;

const flightKey = (row: InquiryRow) => hash(`${submitKey(row)}\u0001${(row.parent_phone ?? '').replace(/\D/g, '')}`);

/** 보낸 내용 전체(학교 · 학년 · 과목 · 상담 방식 · 적은 글까지)의 해시 */
const contentKey = (row: InquiryRow) => hash(JSON.stringify(row));

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** 새 예약 번호(UUID v4). crypto.randomUUID 는 iOS 15.4 앞 사파리에 없다 */
function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return [...b].map((n, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0')).join('');
}

/** 답을 기다리는 예약(id)마다: 쪽을 떠날 때 알림 기록을 적는 듣기를 떼고 기록을 지우는 일 */
const settle = new Map<string, () => void>();

/**
 * 요청을 내보내기 바로 앞: 보내는 중이라고 적는다. 돌려준 id 로 endSend 를 부른다.
 * 다음 쪽이 알릴 기록(TRIP_KEY)은 답이 오기 전에 이 쪽을 떠날 때(pagehide)만 적는다 — 미리 적으면 저장소가 복사된 새 탭(window.open · 탭 복제)이
 * 앞 탭이 아직 답을 기다리는데도 알린다(PR 338 채점 감점 3). 뒤로 가기 캐시에서 되살아나면 이 쪽이 답을 보이므로 거둔다.
 */
export function startSend(row: InquiryRow, center: SendCenter, now: number = Date.now(), store: Store = null): string {
  const f = flightKey(row);
  const list = readRecent(store, now);
  const old = list.find((r) => r.s && r.f === f && UUID.test(r.id ?? ''));
  const id = old?.id ?? newId();
  const d = [...new Set([...(old?.d ?? []), contentKey(row)])];
  writeRecent([...list.filter((r) => r.id !== id), { at: now, k: submitKey(row), s: 'sending', id, f, d }], store);
  const drop = () => editTrips((list) => list.filter((t) => t.id !== id));
  const leave = () => editTrips((list) => [...list.filter((t) => t.id !== id), { id, at: now, name: center.name, phone: center.phone }]);
  const back = (e: PageTransitionEvent) => {
    if (e.persisted) drop();
  };
  globalThis.window?.addEventListener('pagehide', leave);
  globalThis.window?.addEventListener('pageshow', back);
  settle.set(id, () => {
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', back);
    drop();
  });
  return id;
}

/** 답이 옴: done 접수됨(표시를 지운다) · failed 서버가 받지 않음(곧바로 다시 보낼 수 있다) · unknown 답을 못 받음(1분 동안 같은 예약을 다시 내보내지 않는다) */
export function endSend(id: string, result: 'done' | 'unknown' | 'failed', now: number = Date.now(), store: Store = null): void {
  const list = readRecent(store, now);
  writeRecent(result === 'done' ? list.filter((r) => r.id !== id) : list.map((r) => (r.id === id ? { ...r, at: now, s: result } : r)), store);
  const clear = () => {
    if (globalThis.window) settle.get(id)?.();
    settle.delete(id);
  };
  if (result !== 'unknown') clear();
  // 쪽을 옮기면 떠나기(pagehide) 전에 요청부터 끊겨 "모름"이 되는 브라우저가 있다. 곧바로 떼면 다음 쪽이 알리지 못하므로, 이 쪽이 남아 있을 때만 뗀다
  else setTimeout(clear, 1500);
}

function editTrips(fn: (list: { id: string; at: number; name: string; phone: string | null }[]) => unknown[]): void {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(TRIP_KEY) ?? '[]');
    const list = fn(Array.isArray(saved) ? saved : []);
    if (list.length) sessionStorage.setItem(TRIP_KEY, JSON.stringify(list));
    else sessionStorage.removeItem(TRIP_KEY);
  } catch {
    // 저장소가 막힌 브라우저: 쪽을 옮기면 알리지 못한다
  }
}

/** 같은 예약(센터 · 종류 · 일정(설명회 일정 또는 희망 날짜 · 시간) · 학생 이름 · 보호자 연락처)의 결과를 아직 모르는가. 다른 화면 · 다른 탭에서 보낸 것도 본다 */
export function heldSend(row: InquiryRow, now: number = Date.now(), store: Pick<Storage, 'getItem'> | null = null): 'sending' | 'unknown' | null {
  const f = flightKey(row);
  const mine = readRecent(store, now).filter((r) => r.s && r.s !== 'failed' && r.f === f && now - r.at < RECENT_MS);
  if (mine.length === 0) return null;
  return mine.some((r) => r.s === 'sending' && now - r.at < SEND_MAX_MS) ? 'sending' : 'unknown';
}

/**
 * 예약 한 건을 내보낸다 — 다섯 예약 화면이 같이 쓴다. 같은 예약(flightKey)을 다시 보내면 같은 번호라 두 번 접수되지 않고, 이미 있으면 접수된 것으로 알린다(그 사이 내용을 고쳤으면 edited).
 * 앞서 보낸 것의 결과를 모르는 채 다시 보내 거절되면(그 사이 정원이 참 등) 앞 것이 접수돼 있을 수 있으므로 여전히 "모름"이다.
 */
export async function sendOnce(client: Parameters<typeof submitInquiry>[0], row: InquiryRow, center: SendCenter, store: Store): Promise<SubmitResult> {
  const f = flightKey(row);
  const before = readRecent(store, Date.now()).filter((r) => r.f === f && r.s);
  const doubt = before.some((r) => r.s !== 'failed');
  const mine = contentKey(row);
  /** 앞서 보내 접수됐을 수 있는 내용 */
  const was = before.flatMap((r) => r.d ?? []);
  const id = startSend(row, center, Date.now(), store);
  const out = await submitInquiry(client, { ...row, id });
  // 서버가 분명히 받지 않은 내용은 접수된 것일 수 없다 — 남겨 두면 그 뒤 고친 것이 접수됐는데도 전화하라고 한다(PR 407 채점)
  if (!out.ok && !out.unknown && !was.includes(mine)) writeRecent(readRecent(store, Date.now()).map((r) => (r.id === id ? { ...r, d: r.d?.filter((d) => d !== mine) } : r)), store);
  if (!out.ok && doubt) out.unknown = true;
  // 이번 내용을 처음 보냈으면 접수된 것은 앞 내용이다. 이번 내용도 앞서 보냈으면(답을 잃음) 어느 것이 접수됐는지 모른다
  if (out.existed && was.some((d) => d !== mine)) out.edited = was.includes(mine) ? 'maybe' : true;
  if (out.ok) rememberSubmit(row, Date.now(), store);
  endSend(id, out.ok ? 'done' : out.unknown ? 'unknown' : 'failed', Date.now(), store);
  return out;
}

/** 앞서 보낸 예약이 접수돼 있어 고친 내용이 센터에 가지 않았을 때의 말 — 접수 완료 화면(showSummary)은 제목과 나눠, 창을 떠난 뒤 알림은 이어서 보인다 */
export const EARLIER_IN = '앞서 보낸 예약이 접수돼 있습니다.';
export function editedText(center: SendCenter): string {
  const name = center.name || '센터';
  const to = `${name}${center.phone ? `(${center.phone})` : ''}${euroRo(name)}`;
  return center.maybe ? `고친 내용이 있으면 ${to} 전화해 확인해 주세요.` : `고친 내용은 ${to} 전화해 알려 주세요.`;
}

/** 접수됐는지 모를 때의 말 — 다시 보내라고 하지 않는다. 다섯 예약 화면 · 창을 떠난 뒤 알림이 같이 쓴다 */
export function unknownText(center: SendCenter): string {
  const name = center.name || '센터';
  return `예약이 접수됐는지 확인하지 못했습니다. 다시 보내기 전에 ${name}${center.phone ? `(${center.phone})` : ''}${euroRo(name)} 전화해 확인해 주세요.`;
}

/** 양식의 실패 상자에 "접수됐는지 모름"을 보인다("잠시 후 다시 시도" 줄은 숨김) */
export function showUnknown(form: HTMLFormElement, center: SendCenter): void {
  const reason = form.querySelector<HTMLElement>('[data-submit-reason]');
  const generic = form.querySelector<HTMLElement>('[data-submit-generic]');
  const box = form.querySelector<HTMLElement>('[data-submit-error]');
  reason?.replaceChildren(...phoneParts(unknownText(center), center.phone, true));
  if (reason) reason.hidden = false;
  if (generic) generic.hidden = true;
  // 앞 쪽에서 보낸 예약의 알림(booking-lost.ts)이 같은 말로 떠 있으면 거둔다 — 같은 안내가 두 번 보이지 않게(PR 338 채점 감점 2)
  const lost = document.querySelector('[data-booking-lost]');
  if (lost?.textContent?.endsWith(unknownText(center))) lost.remove();
  if (box) {
    box.hidden = false;
    box.scrollIntoView({ block: 'center' });
  }
}

/**
 * 내보내기 바로 앞의 문: 같은 예약의 결과를 아직 모르면 보내지 않고 알린다(보내는 중 → 양식 위 안내, 답이 오면 그 결과로 바꿈 · 모름 → 실패 상자).
 * 보내도 되면 null.
 */
export function holdSame(form: HTMLFormElement, row: InquiryRow, center: SendCenter, store: Store): 'sending' | 'unknown' | null {
  const held = heldSend(row, Date.now(), store);
  if (held === 'unknown') showUnknown(form, center);
  if (held !== 'sending') return held;
  const notice = form.querySelector<HTMLElement>('[data-form-notice]');
  if (!notice) return held;
  const say = (text: string) => {
    notice.textContent = text;
    notice.hidden = text === '';
  };
  say(SUBMIT_NOTICE.checking);
  const since = Date.now();
  const timer = setInterval(() => {
    // 양식이 사라졌거나 다른 말로 바뀌었으면(다시 누름) 그만 본다
    if (!form.isConnected || notice.textContent !== SUBMIT_NOTICE.checking) return clearInterval(timer);
    const now = heldSend(row, Date.now(), store);
    if (now === 'sending') return;
    clearInterval(timer);
    if (now === null && repeatBlock(row, Date.now(), store) === 'same') return say(SUBMIT_NOTICE.earlierOk);
    // 이 화면이 멈춰 있던 사이(뒤로 가기 캐시 · 잠든 탭) 1분이 지나면 기록이 지워져 접수 여부를 알 수 없다 — "접수되지 않았습니다"라고 하지 않는다
    if (now === null && Date.now() - since < RECENT_MS - SEND_MAX_MS) return say(SUBMIT_NOTICE.earlierFail);
    say('');
    showUnknown(form, center);
  }, 300);
  return held;
}

/**
 * 1분 다시 보내기 제한: 'same' — 1분 안에 같은 예약(학생 이름 · 종류 · 일정 · 센터가 모두 같음)을 보냄(A → B → A 도),
 * 'many' — 1분 안에 SIBLING_MAX_PER_MINUTE 건을 보냄, null — 보낸다. 다른 화면 · 새로 연 화면에서 보낸 것도 견준다.
 * spamCheck 에는 막을 때 lastSubmitAt=지금, 보낼 때 null 을 넘긴다.
 */
export function repeatBlock(row: InquiryRow, now: number = Date.now(), store: Pick<Storage, 'getItem'> | null = null): 'same' | 'many' | null {
  const list = readRecent(store, now).filter((r) => !r.s);
  const k = submitKey(row);
  if (list.some((r) => r.k === k)) return 'same';
  return list.length >= SIBLING_MAX_PER_MINUTE ? 'many' : null;
}

/** 시험용: 이 화면 기억 지우기(저장소는 그대로) */
export function forgetSubmit(): void {
  recentMemo = [];
}

/**
 * 학년이 유치부(7세)면 학교 칸을 꼭 적지 않아도 되게(required 끔) 하고 칸 이름을 "유치원 (선택)"으로, 다른 학년이면 "학교"(필수)로 되돌린다.
 * 학교 칸에 떠 있던 "학교 이름을 입력해 주세요." 오류는 유치부를 고르면 거둔다. 학년을 바꿀 때 · 다른 자녀로 돌아갈 때 부른다(원장님 2026-12-18).
 */
export function syncSchool(form: HTMLFormElement): void {
  const school = form.querySelector<HTMLInputElement>('[name="school"]');
  if (!school) return;
  const kinder = form.querySelector<HTMLSelectElement>('[name="grade"]')?.value === KINDER_GRADE;
  school.required = !kinder;
  const label = form.querySelector<HTMLElement>('[data-school-label]');
  if (label) label.textContent = kinder ? '유치원 (선택)' : '학교';
  const err = form.querySelector<HTMLElement>('[data-error-for="school"]');
  if (kinder && err && !school.value.trim()) {
    err.hidden = true;
    school.removeAttribute('aria-invalid');
  }
}

/** 기간이 지난 예약 기록을 저장소에서 지운다(예약 화면을 열 때 한 번) — 처리방침 8항에 적은 대로 */
export function tidyRecent(now: number = Date.now()): void {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RECENT_SUBMIT_KEY) ?? '[]');
    const list = readRecent(localStorage, now);
    if (!Array.isArray(saved) || list.length === saved.length) return;
    if (list.length) writeRecent(list, localStorage);
    else localStorage.removeItem(RECENT_SUBMIT_KEY);
  } catch {
    // 저장소가 막힌 브라우저
  }
}

// ── 적다가 화면을 떠남(전화를 받으러 앱을 나감 → 탭이 다시 불림) ─────

interface Picks {
  path: string;
  v: Partial<Record<(typeof PICKS)[number], string>>;
  interests: string[];
}
const here = () => location.pathname + location.search;
let keeping = false;
let touched = false;

/** 화면이 가려질 때만 고른 값을 이 탭에 적고, 돌아오면(다시 불리지 않음) 지운다. 쪽마다 한 번만 건다 */
export function keepPicks(): void {
  if (keeping || !globalThis.document?.addEventListener) return;
  keeping = true;
  document.addEventListener('change', (e) => {
    if (e.target instanceof Element && e.target.closest('[data-booking-form]')) touched = true;
  });
  const save = () => {
    const form = document.querySelector<HTMLFormElement>('dialog[open] [data-booking-form]') ?? document.querySelector<HTMLFormElement>('[data-booking-form]');
    if (!touched || !form || form.hidden) return;
    const v: Picks['v'] = {};
    for (const name of PICKS) {
      const c = form.querySelector<HTMLInputElement>(`[name="${name}"]`);
      if (c?.value) v[name] = c.value;
    }
    const interests = [...form.querySelectorAll<HTMLInputElement>('[name="interest"]:checked')].map((c) => c.value);
    try {
      sessionStorage.setItem(PICKS_KEY, JSON.stringify({ path: here(), v, interests } satisfies Picks));
    } catch {
      // 저장소가 막힌 브라우저: 되살리지 못한다
    }
  };
  // 이 조각을 받기 전에 고른 것은 양식에 표시돼 있다(BookingForm.astro 의 앞 스크립트 — 그 사이 떠나면 거기서 적는다)
  touched ||= document.querySelector('[data-booking-form][data-touched]') !== null;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') return save();
    try {
      sessionStorage.removeItem(PICKS_KEY);
    } catch {
      // 저장소가 막힌 브라우저
    }
  });
  addEventListener('pagehide', save);
}

/**
 * 다시 불린 같은 쪽에 고른 값을 되살린다. 새로 들어온 쪽이면 지우기만 한다. 고른 일정은 목록을 읽은 뒤 골라야 하므로 돌려준다.
 * 동의는 되살리지 않는다. 되살릴 것이 없으면 null.
 * 뒤로 가기처럼 브라우저가 이름 · 연락처 · 동의까지 스스로 되살렸으면(쪽이 다 열린 뒤 그 칸이 차 있음) 손대지 않는다 — 되살아난 동의를 풀지 않게.
 */
export function restorePicks(form: HTMLFormElement): { event: string } | null {
  let p: Picks | null = null;
  try {
    p = JSON.parse(sessionStorage.getItem(PICKS_KEY) ?? 'null') as Picks | null;
    sessionStorage.removeItem(PICKS_KEY);
  } catch {
    return null;
  }
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  const again = nav?.type !== 'navigate' || (document as Document & { wasDiscarded?: boolean }).wasDiscarded === true;
  if (!p?.v || p.path !== here() || !again || form.contains(document.activeElement)) return null;
  const agree = form.querySelector<HTMLInputElement>('[name="privacy_agreed"]');
  if (agree?.checked || ['student_name', 'school', 'parent_phone'].some((n) => form.querySelector<HTMLInputElement>(`[name="${n}"]`)?.value)) return null;
  for (const name of PICKS) {
    const c = form.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
    const to = p.v[name];
    // 고르기 칸에 이제 없는 값이면 그대로 둔다
    if (!c || !to || name === 'event_id' || (c instanceof HTMLSelectElement && ![...c.options].some((o) => o.value === to))) continue;
    c.value = to;
  }
  for (const c of form.querySelectorAll<HTMLInputElement>('[name="interest"]')) c.checked = p.interests.includes(c.value);
  const notice = form.querySelector<HTMLElement>('[data-form-notice]');
  if (notice) {
    notice.textContent = PICKS_BACK;
    notice.hidden = false;
  }
  // 되살린 뒤 손대지 않고 또 나가도 다시 적는다
  touched = true;
  return { event: p.v.event_id ?? '' };
}
/** 되살린 뒤 한 줄 */
export const PICKS_BACK = '화면이 다시 열려 고르셨던 내용만 되살렸습니다. 학생 이름 · 학교 · 연락처와 개인정보 동의를 다시 확인해 주세요.';

/** [다른 자녀 예약하기]가 비우는 칸(학생 칸만 — 보호자 연락처 · 센터 · 예약 종류 · 일정은 그대로) */
export const SIBLING_CLEAR = ['student_name', 'school', 'grade'] as const;

/**
 * 접수 완료 화면 → 같은 양식으로 돌아가 학생 칸만 비우고 개인정보 동의 체크를 푼다. 요약은 지운다(화면에 남기지 않음). 초점은 학생 이름 칸.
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
  syncSchool(form);
  // 개인정보 동의는 학생마다 다시 받는다(체크를 풀어 둔다 — 독립 채점 #254 권고 4)
  const agree = form.querySelector<HTMLInputElement>('[name="privacy_agreed"]');
  if (agree) agree.checked = false;
  showSummary(result, []);
  result.hidden = true;
  form.hidden = false;
  form.querySelector<HTMLInputElement>('[name="student_name"]')?.focus();
}
