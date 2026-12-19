/**
 * 예약함 찾기 · 기간 거르기(운영 점검 1차 Item 166 가-6 · 가-7)의 순수 함수 · 이름표. 화면 그리기는 ./screens/inbox-find.ts.
 * 이 파일은 DOM 을 쓰지 않는다(단위 시험 __tests__/inquiry-find.test.ts 가 바로 읽는다).
 *
 * - 글자 찾기(학생 이름 · 연락처 · 학교)는 브라우저 안에서만 한다: 찾는 글을 DB 요청 주소(PostgREST 조건)에도, 화면 주소에도 싣지 않는다
 *   — 서버 요청 기록 · 방문 기록에 연락처 · 이름이 남지 않게. 서버에는 상태 · 종류 · 기간 · 설명회 조건만 걸고, 맞는 줄을 FIND_LIMIT 건까지 읽어 거른다.
 * - 날짜는 한국 날짜(YYYY-MM-DD) 하루 단위. 접수 기간은 created_at(시각), 희망 날짜는 preferred_date(날짜) 또는 설명회 참석이면 그 일정의 event_at.
 */
import { kstDayStart, kstToday } from './logs.ts';

/** 글자로 찾을 때 서버에서 읽는 최대 줄 수(최신 접수순). 넘으면 "최근 n건 안에서 찾았습니다" */
export const FIND_LIMIT = 2000;

const DAY_MS = 86_400_000;

export const FIND_TEXT = {
  label: '찾기',
  // 360 칸 안에 다 보이게 짧게 — 뒤 4자리로도 찾는다는 것은 아래 도움말이 알린다(안 글씨 꼴 "…로 찾기", 화면 통일 점검 1219 E-1)
  placeholder: '이름 · 연락처 · 학교로 찾기',
  submit: '찾기',
  help: '학생 이름, 연락처(뒤 4자리도), 학교로 찾습니다. 찾는 글은 이 기기 화면에서만 씁니다.',
  event: '설명회·간담회·행사',
  eventAll: '전체',
  eventMissing: '고른 설명회·간담회·행사를 찾지 못했습니다. 지워졌거나 볼 수 없는 일정입니다.',
  eventMissingOption: '고른 일정(찾지 못함)',
  eventLoadError: '설명회·간담회·행사 목록을 불러오지 못했습니다.',
  received: '접수 기간',
  visit: '희망 날짜',
  from: '시작일',
  to: '종료일',
  today: '오늘 방문 예정',
  reset: '조건 지우기',
  searching: '찾는 중…',
  capped: (n: number) => `최근 접수 ${n}건 안에서 찾았습니다. 더 오래된 예약은 접수 기간을 골라 찾으세요.`,
  rangeError: '날짜를 다시 고르세요.',
  rangeOrder: '시작일이 종료일보다 늦습니다.',
} as const;

export interface PeriodOption {
  value: string;
  label: string;
}

/** 접수 기간(created_at) — '' 전체 */
export const RECEIVED_OPTIONS: readonly PeriodOption[] = [
  { value: 'today', label: '오늘' },
  { value: '7d', label: '최근 7일' },
  { value: '30d', label: '최근 30일' },
  { value: 'month', label: '이번 달' },
  { value: 'custom', label: '직접 선택' },
];

/** 희망 날짜(preferred_date · 설명회 일시) — '' 전체 */
export const VISIT_OPTIONS: readonly PeriodOption[] = [
  { value: 'today', label: '오늘' },
  { value: 'tomorrow', label: '내일' },
  { value: 'next7', label: '오늘부터 7일' },
  { value: 'custom', label: '직접 선택' },
];

/** 한국 날짜 하루 범위(양 끝 포함). null 은 열린 끝 */
export interface DayRange {
  from: string | null;
  to: string | null;
}

const addDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

function customRange(fromDay: string, toDay: string): DayRange | { error: string } {
  const from = fromDay || null;
  const to = toDay || null;
  if ((from && !kstDayStart(from)) || (to && !kstDayStart(to))) return { error: FIND_TEXT.rangeError };
  if (from && to && from > to) return { error: FIND_TEXT.rangeOrder };
  return { from, to };
}

/** 접수 기간 → 한국 날짜 범위 */
export function receivedDays(period: string, nowMs: number, fromDay = '', toDay = ''): DayRange | { error: string } {
  const today = kstToday(nowMs);
  if (period === 'today') return { from: today, to: today };
  if (period === '7d') return { from: addDays(today, -6), to: today };
  if (period === '30d') return { from: addDays(today, -29), to: today };
  if (period === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  if (period === 'custom') return customRange(fromDay, toDay);
  return { from: null, to: null };
}

/** 희망 날짜 → 한국 날짜 범위 */
export function visitDays(period: string, nowMs: number, fromDay = '', toDay = ''): DayRange | { error: string } {
  const today = kstToday(nowMs);
  if (period === 'today') return { from: today, to: today };
  if (period === 'tomorrow') return { from: addDays(today, 1), to: addDays(today, 1) };
  if (period === 'next7') return { from: today, to: addDays(today, 6) };
  if (period === 'custom') return customRange(fromDay, toDay);
  return { from: null, to: null };
}

/** 한국 날짜 범위 → 시각 조건(gte from · lt to). 열린 끝은 null */
export function dayRangeToTimes(r: DayRange): { gte: string | null; lt: string | null } {
  const gte = r.from ? kstDayStart(r.from) : null;
  const end = r.to ? kstDayStart(r.to) : null;
  return { gte, lt: end ? new Date(Date.parse(end) + DAY_MS).toISOString() : null };
}

/** 이번 달(한국 시간 1일 0시 ~ 다음 달 1일 0시) */
export function kstMonthRange(nowMs: number): { gte: string; lt: string; label: string } {
  const today = kstToday(nowMs);
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const pad = (n: number) => String(n).padStart(2, '0');
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
  return { gte: kstDayStart(`${y}-${pad(m)}-01`) as string, lt: kstDayStart(next) as string, label: `${y}년 ${m}월` };
}

/**
 * 희망 날짜 조건(PostgREST or 글). 설명회 참석은 preferred_date 가 비어 있으므로 그 기간 일정의 id 로 잇는다.
 * 일정이 없으면 null(preferred_date 조건만 따로 건다). id 는 uuid 꼴만 싣는다.
 */
export function visitOrFilter(r: DayRange, eventIds: readonly string[]): string | null {
  const ids = eventIds.filter((id) => /^[0-9A-Za-z-]+$/.test(id));
  if (!ids.length) return null;
  const parts = [r.from ? `preferred_date.gte.${r.from}` : '', r.to ? `preferred_date.lte.${r.to}` : ''].filter(Boolean);
  const dateCond = parts.length === 2 ? `and(${parts.join(',')})` : parts[0] ?? 'preferred_date.not.is.null';
  return `${dateCond},event_id.in.(${ids.join(',')})`;
}

/** 찾는 글 다듬기: 앞뒤 공백을 빼고 공백 여럿은 하나로 */
export const tidyFind = (raw: string): string => raw.trim().replace(/\s+/g, ' ');

const squash = (s: string): string => s.replace(/\s+/g, '').toLowerCase();

/**
 * 한 줄이 찾는 글에 맞는가. 숫자(사이 - · . · 공백 허용)만이면 연락처 숫자 안에서(뒤 4자리 · 가운데 · 전체),
 * 아니면 학생 이름 · 학교에서 공백을 빼고 찾는다(대소문자 무시). 빈 글이면 늘 맞음.
 */
export function matchesFind(row: { student_name?: unknown; school?: unknown; parent_phone?: unknown }, raw: string): boolean {
  const q = tidyFind(raw);
  if (!q) return true;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  if (/^[\d\s.-]+$/.test(q)) {
    const want = q.replace(/\D/g, '');
    return want.length > 0 && str(row.parent_phone).replace(/\D/g, '').includes(want);
  }
  const want = squash(q);
  return squash(str(row.student_name)).includes(want) || squash(str(row.school)).includes(want);
}

/** 설명회 고르기 한 줄: "2027. 1. 10. [가짜] 겨울 설명회 · 송도센터" */
export function eventOptionLabel(ev: { title?: string | null; event_at?: string | null }, dateText: string, centerText: string | null): string {
  return [dateText, ev.title ?? ''].filter(Boolean).join(' ') + (centerText ? ` · ${centerText}` : '');
}

/**
 * 내려받기 기록에 남길 찾기 조건(supabase/seats-export.sql admin_export_log 가 받는 이름): 일정 id · 접수 · 희망 날짜 범위(한국 날짜) · 글자 찾기 씀.
 * 찾는 글(이름 · 연락처 · 학교)은 넣지 않는다 — search 는 참 · 거짓만. 날짜가 틀린 기간은 뺀다(그때는 목록도 읽지 않는다).
 */
export function findConditions(
  s: { eventId: string; text: string; received: { value: string; from: string; to: string }; visit: { value: string; from: string; to: string } },
  nowMs: number,
): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  if (s.eventId) out.event = s.eventId;
  const r = receivedDays(s.received.value, nowMs, s.received.from, s.received.to);
  if (!('error' in r)) {
    if (r.from) out.received_from = r.from;
    if (r.to) out.received_to = r.to;
  }
  const v = visitDays(s.visit.value, nowMs, s.visit.from, s.visit.to);
  if (!('error' in v)) {
    if (v.from) out.visit_from = v.from;
    if (v.to) out.visit_to = v.to;
  }
  if (s.text) out.search = true;
  return out;
}
