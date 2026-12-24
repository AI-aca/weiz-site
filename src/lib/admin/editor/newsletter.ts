/**
 * 글 만들기 — 소식지(newsletter) 틀의 입력 칸(글 자동화 4단계-다, 설계안 s6Vq3Tn8Bh2Kd9M 5-1 · 6절, 시안 post-tools op-newsletter).
 * 자료 모양 · 검증은 src/lib/post-newsletter.ts 한 곳(validateNewsletter · NL_LIMITS · EVENT_KINDS)을 따른다. 이 파일은 입력 칸만 만든다.
 *
 * - 달 고르기 → 그 달의 공휴일을 공휴일 자료(src/lib/holidays.ts)에서 복사해 채운다. 공휴일마다 정상수업 · 휴원을 고른다(처음에는 고르지 않은 상태).
 *   대체공휴일 · 선거일도 자료에 있어 함께 들어온다. 자료에 없는 휴일(임시공휴일 · 센터 자체 휴원)은 운영실이 주요 일정(종류 "휴원")으로 넣는다.
 * - 학사 주차: 운영실이 주차마다 시작일 ~ 끝 날을 넣는다. 코드가 주차를 나누거나 채우지 않는다(빈 줄에서 시작). 겹침 · 달 밖은 바로 알린다.
 * - 수강료 납부(비울 수 있음) · 주요 일정 한 건씩(더하기 · 고치기 · 지우기, 날짜순으로 보임) · 소식 카드(표는 editor/table.ts tableGrid).
 * - 넓은 화면(1024px 이상)은 시안처럼 달력 칸을 눌러 그 날의 일정을 넣는 칸이 함께 보인다. 휴대폰은 "날짜 고르기 + 내용" 목록.
 * - 달을 바꾸면 이미 넣은 날짜 가운데 새 달 밖이 되는 것을 알리고 확인받는다. 지우지 않고 남겨 두며(맞지 않는 곳에 보임),
 *   [달 밖 항목 모두 빼기]로 한 번에 뺄 수 있다.
 * - 넣은 글자를 고쳐 쓰지 않는다(앞뒤 빈칸만 뺀다). 맞지 않는 곳은 아래 목록에 보인다. 일정은 화면이 날짜순이므로 번호가 아니라
 *   "5월 20일(목) 일정 "단원 평가" · 내용: …" 처럼 날짜 · 내용으로 부른다(nlProblemLine).
 * - 입력 쉽게 W-D: [지난달 소식지 가져오기](주차 수 · 납부 문구 · "매월 사용" 카드, 날짜는 비움)와 주요 일정의 "한 줄에 하나" 메모 →
 *   [일정 줄 채우기](memo-parse.ts readSchedule, AI 없음). 짐작 값은 W-C 와 같은 노란 칸 — [맞음] 전에는 다음으로 가지 않는다(write.ts).
 *   둘 다 되돌리기 단추가 있다. 순수 함수(prevCopy · planScheduleFill · nlOpenGuesses · nlMarksFrom · remapNlMarks)는 newsletter-fill.test.ts.
 * 순수 함수(nlFrom · nlData · fillHolidays · outsideMonth · dropOutside · monthOptions · eventOrder)는 editor.test.ts 가 시험한다.
 * data-nl-* 속성으로 시험한다(__tests__/write.e2e.mjs).
 */
import { holidayYears, holidaysOf } from '../../holidays.ts';
import {
  EVENT_KINDS,
  NL_KINDS,
  NL_KIND_ORDER,
  NL_LIMITS,
  calendarRows,
  daysIn,
  dowOf,
  holidayShownName,
  parseMonth,
  parseYmd,
  validateNewsletter,
  type NlKind,
  type NlProblem,
  type NlTable,
} from '../../post-newsletter.ts';
import { problemLine, type TemplateProblem } from '../../post-template.ts';
import { emailPattern, phonePattern } from '../../privacy-patterns.ts';
import { maskMemo } from '../ai-write.ts';
import { h, uid } from '../dom.ts';
import { MEMO_TEXT, UNREAD_TEXT, readSchedule, type GuessKind, type ScheduleRead } from '../memo-parse.ts';
import { RULE_TEXT, STATUS_LABEL, everPublished, returnReason, statusOf } from '../review.ts';
import { FILL_TEXT, GUESS_SHORT, liveState, markEl, type FillMark, type MarkState, type PendingGuess } from './memo-fill.ts';
import { emptyTable, tableGrid, type TableLimits } from './table.ts';

// ── 입력 자료(저장 전 모양: 고르지 않은 값 · 빈 칸을 그대로 담는다) ──────────────

export interface NlWeekIn {
  start: string;
  end: string;
}
export interface NlHolidayIn {
  date: string;
  name: string;
  /** 정상수업 true · 휴원 false · 아직 고르지 않음 null */
  open: boolean | null;
}
export interface NlEventIn {
  start: string;
  end: string;
  kind: string;
  title: string;
  target: string;
  note: string;
}
export interface NlCardIn {
  title: string;
  period: string;
  target: string;
  desc: string;
  table: NlTable | null;
  monthly: boolean;
}
export interface NlInput {
  /** 'YYYY-MM', 고르기 전 '' */
  month: string;
  weeks: NlWeekIn[];
  pay: { start: string; end: string; text: string };
  holidays: NlHolidayIn[];
  events: NlEventIn[];
  cards: NlCardIn[];
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function emptyNl(month = ''): NlInput {
  return { month, weeks: [], pay: { start: '', end: '', text: '' }, holidays: [], events: [], cards: [] };
}

export function emptyEvent(start = ''): NlEventIn {
  return { start, end: '', kind: '', title: '', target: '', note: '' };
}

export function emptyCard(): NlCardIn {
  return { title: '', period: '', target: '', desc: '', table: null, monthly: false };
}

/** 저장된 자료(모양이 틀려도) → 입력 값. month 가 없으면 fallbackMonth(posts.newsletter_month 의 앞 7자). */
export function nlFrom(raw: unknown, fallbackMonth = ''): NlInput {
  const v = obj(raw);
  const pay = obj(v.pay);
  const table = (t: unknown): NlTable | null => {
    const o = obj(t);
    if (!Array.isArray(o.head) || !Array.isArray(o.rows)) return null;
    return { head: o.head.map(s), rows: o.rows.map((r) => arr(r).map(s)) };
  };
  return {
    month: s(v.month) || fallbackMonth,
    weeks: arr(v.weeks).map((w) => ({ start: s(obj(w).start), end: s(obj(w).end) })),
    pay: { start: s(pay.start), end: s(pay.end), text: s(pay.text) },
    holidays: arr(v.holidays).map((x) => {
      const o = obj(x);
      return { date: s(o.date), name: s(o.name), open: typeof o.open === 'boolean' ? o.open : null };
    }),
    events: arr(v.events).map((x) => {
      const o = obj(x);
      return { start: s(o.start), end: s(o.end), kind: s(o.kind), title: s(o.title), target: s(o.target), note: s(o.note) };
    }),
    cards: arr(v.cards).map((x) => {
      const o = obj(x);
      return { title: s(o.title), period: s(o.period), target: s(o.target), desc: s(o.desc), table: table(o.table), monthly: o.monthly === true };
    }),
  };
}

/** 입력 값 → 저장할 자료(template_data). 앞뒤 빈칸만 뺀다. 납부 세 칸이 모두 비면 null. 고르지 않은 정상수업 · 휴원은 null 로 남긴다(검증이 알린다). */
export function nlData(n: NlInput): Record<string, unknown> {
  const t = (x: string) => x.trim();
  const payEmpty = !t(n.pay.start) && !t(n.pay.end) && !t(n.pay.text);
  return {
    month: n.month,
    weeks: n.weeks.map((w) => ({ start: t(w.start), end: t(w.end) })),
    pay: payEmpty ? null : { start: t(n.pay.start), end: t(n.pay.end), text: t(n.pay.text) },
    holidays: n.holidays.map((x) => ({ date: x.date, name: x.name, open: x.open })),
    events: n.events.map((e) => ({ start: t(e.start), end: t(e.end), kind: e.kind, title: t(e.title), target: t(e.target), note: t(e.note) })),
    cards: n.cards.map((c) => ({
      title: t(c.title),
      period: t(c.period),
      target: t(c.target),
      desc: c.desc.trim(),
      table: c.table ? { head: c.table.head.map(t), rows: c.table.rows.map((r) => r.map(t)) } : null,
      monthly: c.monthly,
    })),
  };
}

/**
 * 그 달의 공휴일을 공휴일 자료에서 복사한다. 같은 날 · 같은 이름이 앞 목록에 있으면 정상수업 · 휴원 고른 값을 이어 쓴다.
 * known: 그 해의 공휴일 자료가 있는가(없으면 자동으로 채우지 않는다 — 지어내지 않음).
 */
export function fillHolidays(month: string, prev: readonly NlHolidayIn[] = []): { list: NlHolidayIn[]; known: boolean } {
  const p = parseMonth(month);
  if (!p) return { list: [], known: false };
  const known = holidayYears().includes(p.y);
  const list = holidaysOf(month).map((x) => ({ date: x.date, name: x.name, open: prev.find((o) => o.date === x.date && o.name === x.name)?.open ?? null }));
  return { list, known };
}

const inMonth = (iso: string, month: string) => iso.trim() === '' || (parseYmd(iso.trim()) !== null && iso.trim().startsWith(`${month}-`));

/** 달을 month 로 바꾸면 그 달 밖이 되는 것: 주차 · 일정 번호(0부터) · 수강료 납부 */
export function outsideMonth(n: NlInput, month: string): { weeks: number[]; events: number[]; pay: boolean; total: number } {
  const weeks = n.weeks.flatMap((w, i) => (inMonth(w.start, month) && inMonth(w.end, month) ? [] : [i]));
  const events = n.events.flatMap((e, i) => (inMonth(e.start, month) && inMonth(e.end, month) ? [] : [i]));
  const pay = !(inMonth(n.pay.start, month) && inMonth(n.pay.end, month));
  return { weeks, events, pay, total: weeks.length + events.length + (pay ? 1 : 0) };
}

/** 달 밖 항목을 뺀 새 입력 값(납부는 날짜 칸만 비운다 — 문구는 남김) */
export function dropOutside(n: NlInput, month: string): NlInput {
  const out = outsideMonth(n, month);
  return {
    ...n,
    weeks: n.weeks.filter((_, i) => !out.weeks.includes(i)),
    events: n.events.filter((_, i) => !out.events.includes(i)),
    pay: out.pay ? { ...n.pay, start: inMonth(n.pay.start, month) ? n.pay.start : '', end: inMonth(n.pay.end, month) ? n.pay.end : '' } : n.pay,
  };
}

/** 달 밖 항목 안내 글자: "주차 2개 · 일정 3건 · 수강료 납부" */
export function outsideText(o: ReturnType<typeof outsideMonth>): string {
  return [o.weeks.length ? `주차 ${o.weeks.length}개` : '', o.events.length ? `일정 ${o.events.length}건` : '', o.pay ? '수강료 납부' : ''].filter(Boolean).join(' · ');
}

export interface MonthMismatch {
  /** 일정이 가장 많은 달(YYYY-MM) */
  month: string;
  count: number;
  total: number;
}
/**
 * 고른 달과 일정의 달이 어긋났는지: 고른 달보다 일정이 더 많은 달이 있으면 그 달(같은 수면 앞선 달), 없으면 null.
 * starts = 일정 시작일(날짜가 아닌 값은 세지 않는다). 실제 시험 12-23 "12월 소식지 · 일정은 모두 2월"이 그대로 임시저장된 것을 막으려는 물음.
 */
export function monthMismatch(starts: readonly string[], month: string): MonthMismatch | null {
  if (!parseMonth(month)) return null;
  const count = new Map<string, number>();
  for (const d of starts) if (parseYmd(d.trim())) count.set(d.trim().slice(0, 7), (count.get(d.trim().slice(0, 7)) ?? 0) + 1);
  const total = [...count.values()].reduce((a, b) => a + b, 0);
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return best && best[1] > (count.get(month) ?? 0) ? { month: best[0], count: best[1], total } : null;
}
/** 해가 같으면 "2월", 다르면 "2026년 2월" */
const shortMonth = (month: string, other: string) => (month.slice(0, 4) === other.slice(0, 4) ? `${Number(month.slice(5))}월` : monthLabel(month));
/** 달이 어긋났을 때의 물음 · 단추 글 */
export const MISMATCH_TEXT = {
  ask: (m: MonthMismatch, month: string) => {
    const to = shortMonth(m.month, month);
    return `${m.count === m.total ? `일정이 모두 ${to}입니다.` : `일정 ${m.total}건 가운데 ${m.count}건이 ${to}입니다.`} 소식지 달을 ${to}로 바꿀까요?`;
  },
  help: (month: string) => `지금 소식지 달은 ${monthLabel(month)}입니다. 달 밖의 일정이 있으면 확인 요청 · 공개를 할 수 없습니다.`,
  holidays: '달을 바꾸면 공휴일도 그 달 것으로 바뀌어, 고른 정상수업 · 휴원은 다시 고릅니다.',
  change: (m: MonthMismatch, month: string) => `${shortMonth(m.month, month)}로 바꾸기`,
  keep: (m: MonthMismatch, month: string) => `${shortMonth(month, m.month)} 그대로`,
  changeSave: (m: MonthMismatch, month: string) => `${shortMonth(m.month, month)}로 바꾸고 임시저장`,
  keepSave: (m: MonthMismatch, month: string) => `${shortMonth(month, m.month)} 그대로 임시저장`,
} as const;

/** 고를 수 있는 달: 오늘(한국 날짜)의 지난달부터 12달 뒤까지 + 지금 값(범위 밖이어도) */
export function monthOptions(todayIso: string, current = ''): string[] {
  const y = Number(todayIso.slice(0, 4));
  const m = Number(todayIso.slice(5, 7));
  const out: string[] = [];
  for (let k = -1; k <= 12; k += 1) {
    const t = (y * 12 + (m - 1) + k);
    out.push(`${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`);
  }
  if (current && parseMonth(current) && !out.includes(current)) out.push(current);
  return out.sort();
}

/** 한국 날짜(YYYY-MM-DD). 기기 시간대와 무관하게 Asia/Seoul 로 센다. */
export function kstToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const monthLabel = (month: string) => {
  const p = parseMonth(month);
  return p ? `${p.y}년 ${p.m}월` : '';
};

/** 2027-05-06 → 5월 6일(목) */
export function dayLabel(iso: string): string {
  const p = parseYmd(iso.trim());
  return p ? `${p.m}월 ${p.d}일(${'일월화수목금토'[dowOf(p.y, p.m, p.d)]})` : '';
}

/** 하루면 "5월 6일(목)", 기간이면 "5월 6일(목) – 8일(토)", 날짜가 없으면 "날짜 없음" */
export function rangeLabel(start: string, end: string): string {
  const a = parseYmd(start.trim());
  const b = parseYmd(end.trim());
  if (!a) return '날짜 없음';
  if (!b || end.trim() === start.trim()) return dayLabel(start);
  if (a.y === b.y && a.m === b.m) return `${dayLabel(start)} – ${b.d}일(${'일월화수목금토'[dowOf(b.y, b.m, b.d)]})`;
  return `${dayLabel(start)} – ${dayLabel(end)}`;
}

/** 일정 보이는 순서(번호 목록): 시작일 → 끝 날, 같으면 넣은 순서. 날짜가 없는 일정은 맨 뒤. */
export function eventOrder(events: readonly NlEventIn[]): number[] {
  const key = (e: NlEventIn) => [e.start.trim() || '9999', e.end.trim() || e.start.trim() || '9999'];
  return events
    .map((e, i) => ({ i, k: key(e) }))
    .sort((a, b) => a.k[0].localeCompare(b.k[0]) || a.k[1].localeCompare(b.k[1]) || a.i - b.i)
    .map((x) => x.i);
}

/**
 * 문제 한 줄(화면에 보이는 대로): 일정은 넣은 순서 번호 대신 날짜 · 내용으로 부른다(목록이 날짜순이라 "3번째"가 화면의 첫 카드일 수 있다).
 * 그 밖(주차 · 공휴일 · 소식 카드 — 화면 순서와 번호가 같다)은 problemLine 그대로.
 */
export function nlProblemLine(p: TemplateProblem, n: NlInput): string {
  if (p.item !== '일정' || !p.row) return problemLine(p);
  const e = n.events[p.row - 1];
  if (!e) return problemLine(p);
  const title = e.title.trim();
  const name = `${e.start.trim() && dayLabel(e.start) ? dayLabel(e.start) : '날짜 없는'} 일정${title ? ` "${title}"` : ''}`;
  return [name, p.field].filter(Boolean).join(' · ') + `: ${p.message}`;
}

/**
 * 미리보기에 그릴 자료: 정상수업 · 휴원을 고르지 않은 공휴일을 뺀다. 고르지 않은 날을 방문자 화면처럼 휴원(또는 정상수업)으로
 * 지어 보이지 않으려는 것. 저장 · 확인 요청은 이 자료를 쓰지 않는다(고르기 전에는 확인 요청 · 공개가 막힌다).
 */
export function nlPreviewData(data: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!data || !Array.isArray(data.holidays)) return data;
  return { ...data, holidays: data.holidays.filter((x) => x && typeof x === 'object' && typeof (x as { open?: unknown }).open === 'boolean') };
}

// ── 입력 쉽게 W-D(계획서 Rw7Kp3Nx9Bq2Lt5 1-3 A6 · 1-4 · 1-7): 지난달 소식지 가져오기 · 일정 한 줄 메모 → 일정 줄 ─────
//
// - 지난달 가져오기: 학사 주차 수(날짜는 비움) · 납부 문구(날짜는 비움) · "매월 사용" 소식 카드만. 일정 · 공휴일은 달마다 달라 가져오지 않는다.
//   이미 넣은 값은 덮어쓰지 않는다. [가져오기 되돌리기]로 가져오기 전 주차 · 납부 · 카드로 돌린다.
// - 일정 메모: memo-parse.ts readSchedule(규칙 읽기, AI 없음)로 한 줄(또는 날짜)마다 일정 한 건을 새로 넣는다. 날짜 · 내용 · 종류는 메모 글자
//   그대로에서만. 연도는 고른 달에서 온다(고른 달 밖의 날짜는 넣지 않는다). 짐작(요일 다름 · 어림)은 노란 칸 — [맞음] 전에는 다음으로 가지 않는다.
//   이미 같은 날짜 · 내용의 일정이 있으면 넣지 않는다. [채우기 되돌리기]로 채우기 직전 일정으로 돌린다.
// - 노란 칸 · 출처 표시 모양과 문구는 W-C(memo-fill.ts markEl · FILL_TEXT · GUESS_SHORT · GUESS_TEXT)를 그대로 쓴다.

/** 화면 문구(W-C FILL_TEXT 에 없는 소식지 말만) */
export const NL_FILL_TEXT = {
  memoTitle: '메모로 일정 넣기',
  memoLabel: '주요 일정 — 한 줄에 하나',
  memoHelp: '"3/2 새 학기 개강"처럼 한 줄에 날짜와 내용을 적거나 붙여 넣으세요. 대충 써도 됩니다. 학생 이름 · 전화번호는 적지 마세요.',
  fill: '일정 줄 채우기',
  nothing: '메모에서 날짜를 찾지 못했습니다. "3/2 개강"처럼 한 줄에 날짜와 내용을 적어 주세요.',
  needMonth: '달을 먼저 고르세요. 메모의 날짜는 고른 달의 해로 읽습니다.',
  /** 채우기 결과 한 줄(left = 지금 남은 노란 칸) */
  result: (added: number, left: number, dup: number, hadGuesses: boolean) =>
    [
      added ? `일정 ${added}건을 넣었습니다.` : '새로 넣은 일정이 없습니다.',
      left ? `노란 칸 ${left}곳을 확인해 주세요. 맞으면 [맞음]을 눌러 주세요.` : hadGuesses ? '노란 칸을 모두 확인했습니다.' : '',
      dup ? `이미 넣은 일정과 같은 ${dup}건은 넣지 않았습니다.` : '',
    ]
      .filter(Boolean)
      .join(' '),
  outside: (quote: string, month: string) => `"${quote}" — ${monthLabel(month)} 밖의 날짜라 넣지 않았습니다.`,
  personal: (quote: string) => `"${quote}" — 전화번호 · 이메일로 보이는 글이 있어 내용 칸에 넣지 않았습니다.`,
  full: (max: number) => `일정은 ${max}건까지라 나머지는 넣지 않았습니다.`,
  noKind: '종류',
  noTitle: '내용',
  prevOpen: '지난달 소식지 가져오기',
  prevHelp: '학사 주차 수 · 수강료 납부 문구 · "매월 사용" 소식 카드만 가져옵니다. 날짜는 새 달에 맞지 않아 비워 둡니다.',
  prevLoading: '지난 소식지를 불러오는 중…',
  prevNeed: '달과 센터를 먼저 고르세요.',
  prevNone: '이 센터의 지난 소식지가 없습니다.',
  prevError: (why: string) => `지난 소식지를 불러오지 못했습니다. ${why}`,
  prevUndo: '가져오기 되돌리기',
  prevUndone: '가져오기 전 값으로 되돌렸습니다.',
} as const;

/** 지난 소식지에서 가져온 결과 */
export interface PrevCopy {
  next: NlInput;
  /** 넣은 주차 수(날짜는 빈 칸) */
  weeks: number;
  /** 납부 문구를 넣었나 */
  pay: boolean;
  /** 넣은 "매월 사용" 카드 수 */
  cards: number;
  /** "매월 사용"이 아니라 가져오지 않은 카드 수 */
  skipped: number;
  /** 같은 제목 카드가 이미 있어 넣지 않은 수 */
  same: number;
  /** 카드 상한으로 넣지 않은 수 */
  full: number;
}

const cloneCard = (c: NlCardIn): NlCardIn => ({ ...c, table: c.table ? { head: [...c.table.head], rows: c.table.rows.map((r) => [...r]) } : null });

/**
 * 지난 소식지 → 지금 소식지에 가져올 값(계획서 1-3 A6). 지어내지 않는다: 날짜는 옮기지 않고 비운다.
 * - 주차: 지금 주차가 비어 있을 때만, 지난 소식지와 같은 수의 빈 주차(시작일 · 끝 날은 운영실이 넣는다)
 * - 납부: 지금 문구가 비어 있을 때만 문구(날짜 칸은 그대로)
 * - 소식 카드: "매월 사용" 카드만, 같은 제목이 없을 때 뒤에 붙인다(상한까지)
 */
export function prevCopy(cur: NlInput, prev: NlInput): PrevCopy {
  const next: NlInput = { ...cur, weeks: cur.weeks.map((w) => ({ ...w })), pay: { ...cur.pay }, cards: cur.cards.map(cloneCard) };
  let weeks = 0;
  if (!next.weeks.length && prev.weeks.length) {
    weeks = Math.min(prev.weeks.length, NL_LIMITS.weeks);
    next.weeks = Array.from({ length: weeks }, () => ({ start: '', end: '' }));
  }
  let pay = false;
  if (!next.pay.text.trim() && prev.pay.text.trim()) {
    next.pay.text = prev.pay.text.trim();
    pay = true;
  }
  let cards = 0;
  let same = 0;
  let full = 0;
  const monthly = prev.cards.filter((c) => c.monthly);
  for (const c of monthly) {
    const title = c.title.trim();
    if (title && next.cards.some((x) => x.title.trim() === title)) {
      same++;
      continue;
    }
    if (next.cards.length >= NL_LIMITS.cards) {
      full++;
      continue;
    }
    next.cards.push(cloneCard(c));
    cards++;
  }
  return { next, weeks, pay, cards, skipped: prev.cards.length - monthly.length, same, full };
}

/** 가져오기 결과 한 줄 */
export function prevText(r: PrevCopy, fromMonth: string): string {
  const parts = [r.weeks ? `학사 주차 ${r.weeks}개(날짜는 비움)` : '', r.pay ? '수강료 납부 문구(날짜는 비움)' : '', r.cards ? `소식 카드 ${r.cards}개` : ''].filter(Boolean);
  const head = parts.length ? `${monthLabel(fromMonth)} 소식지에서 가져왔습니다: ${parts.join(' · ')}.` : `${monthLabel(fromMonth)} 소식지에서 새로 가져올 값이 없습니다.`;
  return [
    head,
    r.weeks || r.pay ? '날짜는 새 달에 맞게 넣어 주세요.' : '',
    r.skipped ? `"매월 사용"이 아닌 카드 ${r.skipped}개는 가져오지 않았습니다.` : '',
    r.same ? `같은 제목 카드 ${r.same}개는 이미 있어 넣지 않았습니다.` : '',
    r.full ? `카드는 ${NL_LIMITS.cards}개까지라 ${r.full}개는 넣지 않았습니다.` : '',
    '일정 · 공휴일은 달마다 달라 가져오지 않습니다.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** 일정 한 건의 채우기 표시: 날짜(시작~끝) · 종류 · 내용 */
export type NlMarkField = 'date' | 'kind' | 'title';
export type NlEventMarks = Partial<Record<NlMarkField, FillMark>>;
/** 일정 번호(n.events 의 자리, 0부터) → 표시 */
export type NlMarks = Map<number, NlEventMarks>;
export const NL_MARK_FIELDS: readonly NlMarkField[] = ['date', 'kind', 'title'];

/** 표시를 맞대어 볼 일정 칸의 지금 값(날짜는 "시작~끝") */
export function eventFieldValue(e: NlEventIn, f: NlMarkField): string {
  if (f === 'date') return `${e.start.trim()}~${e.end.trim()}`;
  return f === 'kind' ? e.kind.trim() : e.title.trim();
}

/** 보관본 · 시험용 칸 이름: nl.2.date(일정 자리 · 칸) — memo-fill.ts 의 반 · 설명회 칸 이름과 겹치지 않는다 */
export const nlMarkKey = (i: number, f: NlMarkField) => `nl.${i}.${f}`;

export interface ScheduleFill {
  /** 채운 뒤 일정 목록(앞은 그대로, 새 일정은 뒤에) */
  events: NlEventIn[];
  /** 새 일정의 표시(자리 → 표시) */
  marks: NlMarks;
  added: number;
  guesses: number;
  dup: number;
  /** 넣지 못한 곳 — 화면에 그대로 보인다 */
  notes: string[];
}

const hasPersonal = (s: string) => phonePattern().test(s) || emailPattern().test(s);

/**
 * 일정 한 줄 메모 → 새 일정 줄(계획서 1-4 · 1-7). 메모는 readSchedule(sr)로 읽은 것. month = 고른 달(YYYY-MM).
 * - 날짜는 메모 글자에서 읽은 값만. 연도는 고른 달의 해(읽을 때 기준 날짜를 그 달 1일로 둔다)라 고른 달 안의 날짜는 연도 짐작으로 보지 않는다.
 *   고른 달 밖이면 넣지 않고 notes 에 남긴다.
 * - 내용은 날짜 옆 글자 그대로(앞뒤 기호만 뺌). 전화번호 · 이메일이 든 내용은 넣지 않는다(일정은 넣고 내용 칸은 비움).
 * - 종류는 메모의 낱말(휴원 · 시험 · 개강 · 납부 · 설명회 …)에서만. 없으면 비우고 "메모에 없음".
 * - 같은 날짜 · 같은 내용의 일정이 이미 있으면 넣지 않는다(dup).
 */
export function planScheduleFill(events: readonly NlEventIn[], sr: ScheduleRead, month: string): ScheduleFill {
  const next = events.map((e) => ({ ...e }));
  const marks: NlMarks = new Map();
  const notes = sr.read.unread.map((u) => `"${u.quote.trim()}" — ${UNREAD_TEXT[u.reason]}`);
  let added = 0;
  let guesses = 0;
  let dup = 0;
  let fullSaid = false;
  for (const it of sr.items) {
    const { start, end } = it.date.value;
    const line = [it.date.quote.trim(), it.title?.quote.trim()].filter(Boolean).join(' ');
    if (!inMonth(start, month) || !inMonth(end, month)) {
      notes.push(NL_FILL_TEXT.outside(line, month));
      continue;
    }
    const rawTitle = it.title?.quote.trim() ?? '';
    const personal = rawTitle !== '' && hasPersonal(rawTitle);
    if (personal) notes.push(NL_FILL_TEXT.personal(line));
    const title = personal ? '' : rawTitle;
    const endValue = end && end !== start ? end : '';
    if (next.some((e) => e.start.trim() === start && (e.end.trim() || '') === endValue && e.title.trim() === title)) {
      dup++;
      continue;
    }
    if (next.length >= NL_LIMITS.events) {
      if (!fullSaid) notes.push(NL_FILL_TEXT.full(NL_LIMITS.events));
      fullSaid = true;
      continue;
    }
    const e: NlEventIn = { ...emptyEvent(start), end: endValue, kind: it.kind?.value ?? '', title };
    const i = next.push(e) - 1;
    added++;
    // 연도는 고른 달에서 왔다(메모에 없던 값을 지어낸 것이 아님) — 그 밖의 짐작(요일 다름 · 어림)만 노란 칸
    const guess = it.date.guess.filter((g) => g !== 'year');
    // 종류 낱말이 여럿이거나 부정하는 말이 붙은 줄은 종류도 노란 칸(memo-parse kindIn guess 'kind')
    const kindGuess = it.kind?.guess ?? [];
    if (guess.length) guesses++;
    if (kindGuess.length) guesses++;
    const m: NlEventMarks = {
      date: { state: guess.length ? 'guess' : 'filled', value: eventFieldValue(e, 'date'), quote: line, guess },
      kind: it.kind ? { state: kindGuess.length ? 'guess' : 'filled', value: e.kind, quote: it.kind.quote.trim(), guess: [...kindGuess] } : { state: 'missing', value: '', quote: '', guess: [] },
      title: title ? { state: 'filled', value: title, quote: rawTitle, guess: [] } : { state: 'missing', value: '', quote: '', guess: [] },
    };
    marks.set(i, m);
  }
  return { events: next, marks, added, guesses, dup, notes };
}

/**
 * 메모를 읽어 채우기 계획까지. 연도 없는 날짜는 고른 달 1일 이후 가장 가까운 날로 읽는다.
 * status: month(달을 고르지 않음) · empty(메모가 빔) · nothing(날짜가 든 줄이 없음 — notes 에 읽지 않은 곳) · read
 */
export function scheduleFillFromMemo(
  memo: string,
  events: readonly NlEventIn[],
  month: string,
): { plan: ScheduleFill | null; status: 'month' | 'empty' | 'nothing' | 'read'; cut: number; notes: string[] } {
  if (!parseMonth(month)) return { plan: null, status: 'month', cut: 0, notes: [] };
  const sr = readSchedule(memo, { base: `${month}-01` });
  if (sr.read.status === 'empty') return { plan: null, status: 'empty', cut: 0, notes: [] };
  if (!sr.items.length) return { plan: null, status: 'nothing', cut: sr.read.cut, notes: sr.read.unread.map((u) => `"${u.quote.trim()}" — ${UNREAD_TEXT[u.reason]}`) };
  return { plan: planScheduleFill(events, sr, month), status: 'read', cut: sr.read.cut, notes: [] };
}

/** 지금 값으로 본 표시 상태(값을 고치면 표시가 사라진다) */
export function nlMarkState(marks: NlMarks, events: readonly NlEventIn[], i: number, f: NlMarkField): MarkState | null {
  const m = marks.get(i)?.[f];
  const e = events[i];
  if (!m || !e) return null;
  return liveState(m, eventFieldValue(e, f));
}

/** 아직 [맞음]을 누르지 않은(값도 고치지 않은) 노란 칸 — 화면 순서(날짜순) */
export function nlOpenGuesses(marks: NlMarks, events: readonly NlEventIn[]): { i: number; f: NlMarkField }[] {
  return eventOrder(events).flatMap((i) => NL_MARK_FIELDS.filter((f) => nlMarkState(marks, events, i, f) === 'guess').map((f) => ({ i, f })));
}

/** 기기 보관본에 남길 노란 칸(원문 조각 없이 — 메모 글자를 보관하지 않는다) */
export function nlPendingOf(marks: NlMarks, events: readonly NlEventIn[]): PendingGuess[] {
  return nlOpenGuesses(marks, events).map(({ i, f }) => {
    const m = marks.get(i)![f]!;
    return { key: nlMarkKey(i, f), value: m.value, guess: [...m.guess] };
  });
}

/** 보관본의 노란 칸 → 표시(소식지 칸 이름만, 모양이 틀리면 버림) */
export function nlMarksFrom(raw: unknown): NlMarks {
  const out: NlMarks = new Map();
  if (!Array.isArray(raw)) return out;
  const kinds = Object.keys(GUESS_SHORT);
  for (const x of raw) {
    const r = x && typeof x === 'object' ? (x as Record<string, unknown>) : null;
    const km = r && typeof r.key === 'string' ? /^nl\.(\d{1,2})\.(date|kind|title)$/.exec(r.key) : null;
    if (!r || !km || typeof r.value !== 'string' || !r.value) continue;
    const guess = Array.isArray(r.guess) ? r.guess.filter((g): g is GuessKind => typeof g === 'string' && kinds.includes(g)) : [];
    if (!guess.length) continue;
    const i = Number(km[1]);
    out.set(i, { ...out.get(i), [km[2]]: { state: 'guess', value: r.value, quote: '', guess } });
  }
  return out;
}

/** 일정 자리가 바뀐 뒤(빼기 · 달 밖 빼기) 표시를 그 일정을 따라 옮긴다. kept[새 자리] = 옛 자리. 뺀 일정의 표시는 버린다. */
export function remapNlMarks(marks: NlMarks, kept: readonly number[]): NlMarks {
  const out: NlMarks = new Map();
  kept.forEach((old, now) => {
    const m = marks.get(old);
    if (m) out.set(now, m);
  });
  return out;
}

/** 표시 이름(단추 aria-label 용) */
export function nlMarkLabel(e: NlEventIn, f: NlMarkField): string {
  const name = `${e.start.trim() && dayLabel(e.start) ? dayLabel(e.start) : '날짜 없는'} 일정${e.title.trim() ? ` "${e.title.trim()}"` : ''}`;
  return `${name} ${f === 'date' ? '날짜' : f === 'kind' ? '종류' : '내용'}`;
}

/**
 * 화면을 다시 그려도(걸음을 오가도) 남는 채우기 상태. 글 만들기 화면이 한 번 만들어 패널에 넘긴다.
 * memo · 원문 조각 · 되돌리기 값은 화면 메모리에만 둔다(기기 보관본에는 남은 노란 칸만 — nlPendingOf).
 */
export interface NlFillState {
  memo: string;
  marks: NlMarks;
  /** [채우기 되돌리기]: 채우기 직전 일정 · 표시 */
  undo: { events: NlEventIn[]; marks: NlMarks } | null;
  /** [노란 칸 모두 맞음]으로 확인한 칸(되돌리기용). 채우기 · 되돌리기를 다시 하면 비운다 */
  okAll: { i: number; f: NlMarkField }[] | null;
  /** counts 가 있으면 결과 줄은 그릴 때마다 남은 노란 칸 수로 다시 만든다 */
  result: { text: string; notes: string[]; tone: 'ok' | 'error'; counts?: { added: number; dup: number; cut: number; hadGuesses: boolean } } | null;
  prev: { loading: boolean; say: string; tone: 'ok' | 'error'; undo: Pick<NlInput, 'weeks' | 'pay' | 'cards'> | null };
  /** "그대로"로 답한 달 짝("2027-12|2027-02") — 같은 짝은 다시 묻지 않는다 */
  monthKept: string;
}

export function nlFillState(marks: NlMarks = new Map()): NlFillState {
  return { memo: '', marks, undo: null, okAll: null, result: null, prev: { loading: false, say: '', tone: 'ok', undo: null }, monthKept: '' };
}

/** 지난 소식지 읽기 결과(글 만들기 화면이 DB 에서 읽는다) */
export type PrevLoad = { month: string; data: unknown } | null | { error: string };

/** 같은 센터 · 같은 달 소식지가 이미 있을 때 그 글의 상태(임시저장을 돌려보냄 · 내린 글로 더 나눈다) */
export type ExistingKind = 'draft' | 'returned' | 'unpublished' | 'pending' | 'published';

export const EXISTING_LABEL: Record<ExistingKind, string> = {
  draft: STATUS_LABEL.draft,
  returned: '돌려보냄',
  unpublished: '내린 글',
  pending: STATUS_LABEL.pending,
  published: STATUS_LABEL.published,
};

export function existingKind(r: Record<string, unknown>): ExistingKind {
  const st = statusOf(r);
  if (st !== 'draft') return st;
  if (returnReason(r)) return 'returned';
  return everPublished(r) ? 'unpublished' : 'draft';
}

/**
 * 이미 있는 소식지 안내 — 지금 규칙(supabase/review-flow.sql) 그대로: 운영실은 확인 대기면 요청 취소 뒤, 공개면 내리기만.
 * 이 화면은 그 글을 저절로 열지 않는다. 안내 상자의 [그 소식지 열기]를 눌러 연다(글 만들기 화면 — 원장님은 확인 대기 · 공개 소식지도 자료를 고친다).
 */
export function existingText(kind: ExistingKind, isOwner: boolean): string {
  const open = '새로 만들 수 없습니다. [그 소식지 열기]로 그 글을 열어';
  if (kind === 'pending') return isOwner ? `${open} 고친 뒤 [고쳐서 공개]합니다.` : `새로 만들 수 없습니다. ${RULE_TEXT.pendingLocked}`;
  if (kind === 'published') return isOwner ? `${open} 고친 뒤 [고쳐서 공개]합니다.` : `새로 만들 수 없습니다. ${RULE_TEXT.publishedLocked}`;
  if (kind === 'returned') return `${open} 고친 뒤 다시 확인 요청합니다.`;
  return `${open} 이어서 고칩니다.`;
}

/** 소식 카드 표 한도(post-newsletter.ts NL_LIMITS 와 같게, 칸은 1개부터) */
export const CARD_TABLE_LIMITS: TableLimits = { minCols: 1, maxCols: NL_LIMITS.tableCols, minRows: 1, maxRows: NL_LIMITS.tableRows };

/** 화면 문구(시안 op-newsletter 의 말, 없으면 가장 건조한 말) */
export const NL_TEXT = {
  onePerMonth: '센터와 달마다 한 건입니다. 다시 저장하면 같은 글을 고칩니다.',
  pickMonth: '달을 고르면 그 달의 공휴일이 자동으로 들어옵니다.',
  calendarHelp: '날짜를 누르면 오른쪽에 그 날의 일정이 열립니다. 휴대폰에서는 아래 목록으로 넣습니다.',
  extraHoliday: '자료에 없는 휴일(임시공휴일 · 센터 자체 휴원)은 주요 일정에 종류 "휴원"으로 넣습니다.',
  noHolidayData: (y: number) => `${y}년 공휴일 자료가 없어 자동으로 채우지 않았습니다.`,
  noHoliday: '이 달에는 공휴일 자료에 든 날이 없습니다.',
  kindHelp: '색은 종류에 따라 정해집니다.',
  payHelp: '금액은 넣지 않습니다.',
  noAi: '달력 · 일정 표는 넣은 값 그대로 그립니다. 소식 문장은 [AI 소식 문장]에서 만들거나 직접 씁니다.',
} as const;

export interface NewsletterPanel {
  el: HTMLElement;
  value(): NlInput;
  data(): Record<string, unknown>;
  /** 소식지 자료 검증(newsletter_month 대조 포함) */
  problems(): NlProblem[];
  /** 맞지 않는 곳 목록을 지금 보이고, 첫 문제 칸을 펼쳐 그 칸(초점을 줄 요소)을 돌려준다 */
  reveal(): HTMLElement | null;
  /** 달 칸(초점용) */
  monthSelect: HTMLSelectElement;
  /** 같은 달 소식지 안내 · 저장 오류를 넣을 자리(달 칸 바로 아래) */
  notice: HTMLElement;
  /** 달과 일정의 달이 어긋났고 아직 답하지 않았으면 물음을 보이고 true. 답하면(바꾸기 · 그대로) then 을 부른다 */
  askMonth(then: () => void): boolean;
  /** 아직 [맞음]을 누르지 않은 노란 칸 수(W-D) */
  guesses(): number;
  /** 첫 노란 칸의 [맞음] 단추(일정 접기를 펼친 뒤). 없으면 null */
  revealGuess(): HTMLElement | null;
  /** 기기 보관본에 남길 노란 칸(원문 조각 없음) */
  pending(): PendingGuess[];
}

export interface NewsletterPanelOptions {
  initial: unknown;
  /** posts.newsletter_month(저장한 글), 없으면 null */
  rowMonth: string | null;
  /** 달 칸 옆에 둘 센터 칸(운영실: 고정 글자, 원장님: 고르기) */
  centerField: HTMLElement;
  /** 값이 바뀔 때마다 */
  onChange: () => void;
  /** 달이 바뀐 뒤(같은 달 소식지 확인용) */
  onMonth: (month: string) => void;
  today?: string;
  /** W-D 채우기 상태(걸음을 오가도 남게 화면이 한 번 만들어 넘긴다). 없으면 패널이 만든다. */
  fill?: NlFillState;
  /** 지난 소식지 읽기(같은 센터, 고른 달보다 앞 가운데 가장 늦은 달). 없으면 [지난달 소식지 가져오기]를 보이지 않는다. */
  loadPrev?: (month: string) => Promise<PrevLoad>;
}

const KIND_LABEL = (k: string) => (k in NL_KINDS ? NL_KINDS[k as NlKind] : k);
const tag = (kind: string) =>
  h('span', { class: `adm-nl-tag adm-nl-tag--${kind}` }, h('i', { class: `adm-nl-m adm-nl-m--${kind}`, 'aria-hidden': 'true' }), kind ? KIND_LABEL(kind) : '종류 없음');

export function newsletterPanel(opts: NewsletterPanelOptions): NewsletterPanel {
  let n: NlInput = nlFrom(opts.initial, opts.rowMonth ? opts.rowMonth.slice(0, 7) : '');
  // 새 소식지는 달을 고를 때 공휴일을 채운다. 저장된 소식지는 복사해 둔 공휴일을 그대로 쓴다(공휴일 자료를 고쳐도 지난 소식지는 그대로).
  let holidaysKnown = n.month ? fillHolidays(n.month).known : false;
  let editing: number | null = null;
  let editingCard: number | null = null;
  let day: number | null = null;
  /** 처음 연 새 글에서 "비어 있습니다"를 바로 늘어놓지 않는다. 고치거나 저장을 누른 뒤부터 보인다. */
  let shown = opts.initial !== null && opts.initial !== undefined;
  const open = new Set<string>(['holidays', 'events']);
  const fs = opts.fill ?? nlFillState();

  const today = opts.today ?? kstToday();
  const monthSelect = h('select', { id: uid('nl-month'), class: 'adm-input', 'data-field': 'month', 'data-nl-month': '' });
  const notice = h('div', { 'data-nl-notice': '' });
  const outsideBox = h('div', { 'aria-live': 'polite', 'data-nl-outside-box': '' });
  const body = h('div', { class: 'adm-nl-body', 'data-nl-body': '' });
  const problemsBox = h('div', { class: 'adm-class-problems', 'aria-live': 'polite', 'data-nl-problems': '' });

  const el = h(
    'div',
    { class: 'adm-nl', 'data-nl-panel': '' },
    h('div', { class: 'adm-nl-head' }, h('div', { class: 'adm-field' }, h('label', { for: monthSelect.id }, '달', h('span', { class: 'adm-req' }, ' (필수)')), monthSelect), opts.centerField),
    h('p', { class: 'adm-help adm-nl-one' }, NL_TEXT.onePerMonth),
    notice,
    outsideBox,
    body,
    problemsBox,
  );

  function fillMonths(): void {
    const list = monthOptions(today, n.month);
    monthSelect.replaceChildren(
      ...(n.month ? [] : [h('option', { value: '' }, '달을 고르세요')]),
      ...list.map((m) => h('option', { value: m }, monthLabel(m))),
    );
    monthSelect.value = n.month;
  }

  function setMonth(next: string): void {
    n.month = next;
    const filled = fillHolidays(next, n.holidays);
    n.holidays = filled.list;
    holidaysKnown = filled.known;
    day = null;
    fillMonths();
    draw();
    changed();
    opts.onMonth(next);
  }
  /** 임시저장 앞 물음이 열려 있으면 답한 뒤 할 일(달 · 일정이 맞게 되면 저절로 닫힌다) */
  let asking: (() => void) | null = null;
  const mismatch = () => monthMismatch(n.events.map((e) => e.start), n.month);

  monthSelect.addEventListener('change', () => {
    const next = monthSelect.value;
    if (!next || next === n.month) return;
    if (n.month) {
      const out = outsideMonth(n, next);
      const picked = n.holidays.some((x) => x.open !== null);
      if (out.total || picked) {
        const lines = [
          `달을 ${monthLabel(next)}로 바꿉니다.`,
          out.total ? `이미 넣은 날짜 가운데 새 달 밖이 되는 것: ${outsideText(out)}. 지우지 않고 남겨 둡니다. 고치거나 빼기 전에는 확인 요청할 수 없습니다.` : '',
          picked ? `공휴일은 ${monthLabel(next)} 것으로 바뀝니다(고른 정상수업 · 휴원은 남지 않습니다).` : '',
          '바꿀까요?',
        ].filter(Boolean);
        if (!window.confirm(lines.join('\n'))) {
          monthSelect.value = n.month;
          return;
        }
      }
    }
    setMonth(next);
  });

  const changed = () => {
    shown = true;
    light();
    opts.onChange();
  };

  // ── 칸 만들기 도우미 ────────────────────────────────
  type Bind = { get: () => string; set: (v: string) => void };
  function input(label: string, key: string, b: Bind, extra: Record<string, string | number | boolean> = {}, help?: string, mark: 'req' | 'optional' | null = null): HTMLElement {
    const id = uid('nl');
    const date = extra.type === 'date';
    const el = h('input', {
      id,
      class: 'adm-input',
      type: 'text',
      'data-nl-field': key,
      'data-focus-key': key,
      ...(date && n.month ? { min: `${n.month}-01`, max: `${n.month}-${String(daysIn(...ym())).padStart(2, '0')}` } : {}),
      ...extra,
    });
    el.value = b.get();
    el.addEventListener('input', () => {
      b.set(el.value);
      // 넓은 화면의 그 날 칸과 아래 목록이 같은 일정을 함께 보일 때 다른 쪽 칸도 맞춘다
      for (const other of root().querySelectorAll<HTMLInputElement>(`[data-nl-field="${key}"]`)) if (other !== el) other.value = el.value;
      changed();
    });
    return h(
      'div',
      { class: 'adm-field' },
      h('label', { for: id }, label, mark === 'req' ? h('span', { class: 'adm-req' }, ' (필수)') : mark === 'optional' ? h('span', { class: 'adm-req' }, ' (선택)') : null),
      el,
      help ? h('p', { class: 'adm-help' }, help) : null,
    );
  }
  const root = () => el;
  const ym = (): [number, number] => {
    const p = parseMonth(n.month)!;
    return [p.y, p.m];
  };

  function kindSelect(e: NlEventIn, key: string, onPick: () => void): HTMLElement {
    const id = uid('nl-kind');
    const sel = h(
      'select',
      { id, class: 'adm-input', 'data-nl-field': key, 'data-focus-key': key },
      h('option', { value: '' }, '종류를 고르세요'),
      EVENT_KINDS.map((k) => h('option', { value: k }, NL_KINDS[k])),
    );
    if (e.kind && !(EVENT_KINDS as readonly string[]).includes(e.kind)) sel.append(h('option', { value: e.kind }, `${e.kind} (목록에 없는 종류)`));
    sel.value = e.kind;
    sel.addEventListener('change', () => {
      e.kind = sel.value;
      for (const other of root().querySelectorAll<HTMLSelectElement>(`[data-nl-field="${key}"]`)) if (other !== sel) other.value = sel.value;
      onPick();
      changed();
    });
    return h('div', { class: 'adm-field' }, h('label', { for: id }, '종류', h('span', { class: 'adm-req' }, ' (필수)')), sel, h('p', { class: 'adm-help' }, NL_TEXT.kindHelp));
  }

  const btn = (label: string, attrs: Record<string, string | boolean | number | EventListener>, onclick: () => void) =>
    h('button', { type: 'button', class: 'adm-btn adm-btn--small', ...attrs, onclick }, label);

  function fold(key: string, title: string, summary: string, ...kids: (HTMLElement | null)[]): HTMLElement {
    const d = h(
      'details',
      { class: 'adm-fold', open: open.has(key), 'data-nl-fold': key },
      h('summary', {}, h('span', { class: 'adm-fold__t' }, title), h('span', { class: 'adm-fold__s', 'data-nl-summary': key }, summary)),
      h('div', { class: 'adm-fold__body' }, kids),
    );
    d.addEventListener('toggle', () => (d.open ? open.add(key) : open.delete(key)));
    return d;
  }

  // ── 요약 글자 ───────────────────────────────────────
  const summaries = {
    weeks: () => (n.weeks.length ? `${n.weeks.length}개 지정` : '지정 안 함'),
    // 정상수업 · 휴원을 고르지 않은 날이 있으면 "자동으로 들어옴"(손댈 곳이 아닌 것처럼 보임) 대신 고를 날 수를 적는다 — 미리보기 · 확인 요청이 그 날을 막는다(최종 걸어 보기 1222 G7)
    holidays: () => {
      const left = n.holidays.filter((x) => x.open === null).length;
      return left ? `${n.holidays.length}일 · ${left}일 정상수업 · 휴원 고르기` : `${n.holidays.length}일 · 자동으로 들어옴`;
    },
    events: () => `${n.events.length}건`,
    pay: () => {
      const a = parseYmd(n.pay.start.trim());
      const b = parseYmd(n.pay.end.trim());
      if (!a && !b && !n.pay.text.trim()) return '넣지 않음';
      if (a && b) return a.m === b.m ? `${a.m}월 ${a.d}일–${b.d}일` : `${a.m}월 ${a.d}일–${b.m}월 ${b.d}일`;
      return a ? `${a.m}월 ${a.d}일–` : '날짜 없음';
    },
    cards: () => {
      const m = n.cards.filter((c) => c.monthly).length;
      return m ? `${n.cards.length}개 · 매월 사용 ${m}개` : `${n.cards.length}개`;
    },
  };

  // ── 학사 주차 ───────────────────────────────────────
  function weeksFold(): HTMLElement {
    const list = h(
      'ol',
      { class: 'adm-nl-weeks', 'data-nl-weeks': '' },
      n.weeks.map((w, i) =>
        h(
          'li',
          { 'data-nl-week': String(i + 1) },
          h(
            'div',
            { class: 'adm-nl-row-head' },
            h('span', { class: 'adm-nl-wk' }, `${i + 1}주차`),
            btn('빼기', { 'aria-label': `${i + 1}주차 빼기`, 'data-nl-week-drop': String(i + 1) }, () => {
              n.weeks.splice(i, 1);
              draw(n.weeks.length ? `w${Math.min(i, n.weeks.length - 1)}-start` : 'week-add');
              changed();
            }),
          ),
          h(
            'div',
            { class: 'adm-nl-2col' },
            input('시작일', `w${i}-start`, { get: () => w.start, set: (v) => (w.start = v) }, { type: 'date' }),
            input('끝 날', `w${i}-end`, { get: () => w.end, set: (v) => (w.end = v) }, { type: 'date' }),
          ),
        ),
      ),
    );
    const add = h(
      'button',
      {
        type: 'button',
        class: 'adm-btn adm-btn--small',
        'data-nl-week-add': '',
        'data-focus-key': 'week-add',
        disabled: n.weeks.length >= NL_LIMITS.weeks,
        onclick: () => {
          n.weeks.push({ start: '', end: '' });
          draw(`w${n.weeks.length - 1}-start`);
          changed();
        },
      },
      `+ ${n.weeks.length + 1}주차`,
    );
    return fold(
      'weeks',
      '학사 주차',
      summaries.weeks(),
      h('p', { class: 'adm-help' }, `주차마다 시작일과 끝 날을 넣습니다. ${NL_LIMITS.weeks}개까지.`),
      list,
      h('div', { class: 'adm-nl-week-problems', role: 'status', 'data-nl-week-problems': '' }),
      n.weeks.length >= NL_LIMITS.weeks ? null : add,
    );
  }

  // ── 공휴일 ─────────────────────────────────────────
  function holidaysFold(): HTMLElement {
    const [y] = ym();
    const list = n.holidays.length
      ? h(
          'ul',
          { class: 'adm-nl-holi' },
          n.holidays.map((x, i) => {
            const name = uid('holi');
            const seg = (open: boolean) => {
              const r = h('input', { type: 'radio', name, value: open ? 'open' : 'closed', checked: x.open === open, 'data-nl-holiday-open': open ? 'open' : 'closed', 'data-focus-key': open ? `h${i}-open` : undefined });
              r.addEventListener('change', () => {
                x.open = open;
                changed();
              });
              return h('label', {}, r, h('i', { class: `adm-nl-m adm-nl-m--${open ? 'open' : 'closed'}`, 'aria-hidden': 'true' }), open ? '정상수업' : '휴원');
            };
            // 이름이 날짜 글자와 같으면("1월 1일") 날짜만 한 번(post-newsletter.ts holidayShownName)
            const label = holidayShownName(x) === x.name ? `${dayLabel(x.date)} ${x.name}` : dayLabel(x.date);
            return h(
              'li',
              { 'data-nl-holiday': x.date },
              h('p', { class: 'adm-nl-holi__t', id: `${name}-t` }, label),
              h('div', { class: 'adm-nl-segs', role: 'radiogroup', 'aria-labelledby': `${name}-t` }, seg(true), seg(false)),
            );
          }),
        )
      : h('p', { class: 'adm-help', 'data-nl-no-holiday': holidaysKnown ? 'none' : 'unknown' }, holidaysKnown ? NL_TEXT.noHoliday : NL_TEXT.noHolidayData(y));
    return fold('holidays', '공휴일', summaries.holidays(), list, h('p', { class: 'adm-help adm-nl-extra', 'data-nl-extra-holiday': '' }, NL_TEXT.extraHoliday));
  }

  // ── 주요 일정 ───────────────────────────────────────
  function eventRow(e: NlEventIn, i: number): HTMLElement {
    return h(
      'li',
      { class: 'adm-nl-evrow', 'data-nl-event': String(i + 1), 'data-nl-editing': '' },
      h(
        'div',
        { class: 'adm-nl-row-head' },
        h('p', {}, tag(e.kind), ' 고치는 중'),
        btn('지우기', { 'aria-label': `${e.title.trim() || `${i + 1}번째 일정`} 지우기`, 'data-nl-event-drop': String(i + 1) }, () => dropEvent(i)),
      ),
      markSlot(
        i,
        'kind',
        kindSelect(e, `e${i}-kind`, () => {
          const t = el.querySelector(`[data-nl-event="${i + 1}"][data-nl-editing] .adm-nl-tag`);
          t?.replaceWith(tag(e.kind));
        }),
      ),
      markSlot(
        i,
        'date',
        h(
          'div',
          { class: 'adm-nl-2col' },
          input('시작일', `e${i}-start`, { get: () => e.start, set: (v) => (e.start = v) }, { type: 'date' }, undefined, 'req'),
          // 비우면 시작일 하루 일정(정렬 · 표시 모두 e.end || e.start) — (선택). 이름표 속 "(하루면 비움)"은 도움말로(총괄 결정 D3)
          input('끝 날', `e${i}-end`, { get: () => e.end, set: (v) => (e.end = v) }, { type: 'date' }, '하루 일정이면 비웁니다.', 'optional'),
        ),
      ),
      markSlot(i, 'title', input('내용', `e${i}-title`, { get: () => e.title, set: (v) => (e.title = v) }, { maxlength: NL_LIMITS.eventTitle, enterkeyhint: 'next' }, undefined, 'req')),
      input('대상', `e${i}-target`, { get: () => e.target, set: (v) => (e.target = v) }, { maxlength: NL_LIMITS.eventTarget, enterkeyhint: 'next' }, undefined, 'optional'),
      input('덧붙임', `e${i}-note`, { get: () => e.note, set: (v) => (e.note = v) }, { maxlength: NL_LIMITS.eventNote, enterkeyhint: 'done' }, undefined, 'optional'),
      h(
        'div',
        { class: 'adm-nl-tools' },
        btn('닫기', { 'data-nl-event-close': String(i + 1) }, () => {
          editing = null;
          draw(`e${i}-open`);
        }),
      ),
    );
  }
  function eventCard(e: NlEventIn, i: number): HTMLElement {
    const meta = [rangeLabel(e.start, e.end), e.target.trim()].filter(Boolean).join(' · ');
    return h(
      'li',
      { class: 'adm-card adm-nl-evcard', 'data-nl-event': String(i + 1) },
      // 일정이 많아도 목록이 길어지지 않게 한 장을 낮게: 종류 · 날짜 한 줄, 내용 한 줄, [고치기]는 오른쪽
      h('p', { class: 'adm-nl-evcard__meta' }, tag(e.kind), h('span', { class: 'adm-card__meta' }, meta)),
      h('p', { class: 'adm-card__title' }, e.title.trim() || '(내용 없음)'),
      // 메모에서 넣은 일정: 출처(메모: "3/2 새 학기 개강") 또는 노란 칸(날짜 짐작)
      fs.marks.has(i) ? markSlot(i, 'date') : null,
      // 종류 짐작(한 줄에 종류 낱말이 섞임 · 부정하는 말) 노란 칸도 접힌 카드에 보인다 — [노란 칸 n곳 모두 맞음]의 n 과 같게
      nlMarkState(fs.marks, n.events, i, 'kind') === 'guess' ? markSlot(i, 'kind') : null,
      h(
        'div',
        { class: 'adm-card__actions' },
        btn('고치기', { 'aria-label': `${e.title.trim() || `${i + 1}번째 일정`} 고치기`, 'data-nl-event-edit': String(i + 1), 'data-focus-key': `e${i}-open` }, () => {
          editing = i;
          draw(`e${i}-kind`);
        }),
      ),
    );
  }
  function dropEvent(i: number): void {
    fs.marks = remapNlMarks(
      fs.marks,
      n.events.map((_, k) => k).filter((k) => k !== i),
    );
    n.events.splice(i, 1);
    editing = null;
    draw('event-add');
    changed();
  }
  function eventsFold(): HTMLElement {
    const order = eventOrder(n.events);
    const list = h(
      'ol',
      { class: 'adm-nl-evlist', 'data-nl-events': '' },
      order.map((i) => (i === editing ? eventRow(n.events[i], i) : eventCard(n.events[i], i))),
    );
    const full = n.events.length >= NL_LIMITS.events;
    return fold(
      'events',
      '주요 일정',
      summaries.events(),
      memoBox(),
      n.events.length ? list : h('p', { class: 'adm-help', 'data-nl-no-event': '' }, '넣은 일정이 없습니다.'),
      h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--block',
          'data-nl-event-add': '',
          'data-focus-key': 'event-add',
          disabled: full,
          onclick: () => {
            n.events.push(emptyEvent());
            editing = n.events.length - 1;
            draw(`e${editing}-kind`);
            changed();
          },
        },
        '+ 일정 넣기',
      ),
      full ? h('p', { class: 'adm-help' }, `일정은 ${NL_LIMITS.events}건까지 넣을 수 있습니다.`) : null,
    );
  }

  // ── 수강료 납부 ─────────────────────────────────────
  function payFold(): HTMLElement {
    return fold(
      'pay',
      '수강료 납부',
      summaries.pay(),
      h(
        'div',
        { class: 'adm-nl-2col' },
        input('시작일', 'pay-start', { get: () => n.pay.start, set: (v) => (n.pay.start = v) }, { type: 'date' }),
        input('끝 날', 'pay-end', { get: () => n.pay.end, set: (v) => (n.pay.end = v) }, { type: 'date' }),
      ),
      input('문구', 'pay-text', { get: () => n.pay.text, set: (v) => (n.pay.text = v) }, { maxlength: NL_LIMITS.payText }, NL_TEXT.payHelp),
      h('p', { class: 'adm-help' }, '세 칸을 모두 비우면 넣지 않습니다.'),
    );
  }

  // ── 소식 카드 ───────────────────────────────────────
  const pad2 = (k: number) => String(k).padStart(2, '0');
  function cardRow(c: NlCardIn, i: number): HTMLElement {
    const descId = uid('nl-desc');
    const desc = h('textarea', { id: descId, class: 'adm-input adm-textarea adm-textarea--short', rows: 3, maxlength: NL_LIMITS.cardDesc, 'data-nl-field': `c${i}-desc`, 'data-focus-key': `c${i}-desc` });
    desc.value = c.desc;
    desc.addEventListener('input', () => {
      c.desc = desc.value;
      changed();
    });
    const monthlyId = uid('nl-monthly');
    const monthly = h('input', { id: monthlyId, type: 'checkbox', class: 'adm-check__box', checked: c.monthly, 'data-nl-field': `c${i}-monthly` });
    monthly.addEventListener('change', () => {
      c.monthly = monthly.checked;
      changed();
    });
    let tableBox: HTMLElement;
    if (c.table) {
      const tg = tableGrid({
        initial: { head: [...c.table.head], rows: c.table.rows.map((r) => [...r]) },
        limits: CARD_TABLE_LIMITS,
        onChange: () => {
          c.table = tg.value();
          changed();
        },
      });
      tableBox = h(
        'div',
        { class: 'adm-table-panel', role: 'group', 'aria-label': `소식 ${pad2(i + 1)} 표`, 'data-nl-card-table': String(i + 1), 'data-focus-key': `c${i}-table`, tabindex: -1 },
        h('p', { class: 'adm-table-panel__t' }, '표'),
        h('p', { class: 'adm-help' }, '휴대폰에서는 줄마다 카드로 보입니다. 첫 칸이 카드 제목이고, 나머지 칸은 머리 글자와 함께 보입니다.'),
        tg.size,
        tg.grid,
        tg.adds,
        h(
          'div',
          { class: 'adm-form__actions' },
          btn('표 빼기', { 'data-nl-card-table-drop': String(i + 1) }, () => {
            c.table = null;
            draw(`c${i}-table-add`);
            changed();
          }),
        ),
      );
    } else {
      tableBox = h(
        'div',
        { class: 'adm-form__actions' },
        btn('표 넣기', { 'data-nl-card-table-add': String(i + 1), 'data-focus-key': `c${i}-table-add` }, () => {
          const t = emptyTable(2, 1);
          c.table = t;
          draw(`c${i}-table`);
          changed();
        }),
      );
    }
    const tool = (label: string, name: string, off: boolean, onclick: () => void) =>
      btn(label, { [`data-nl-card-${name}`]: String(i + 1), 'data-focus-key': `c${i}-${name}`, disabled: off }, onclick);
    return h(
      'li',
      { class: 'adm-class adm-nl-cardrow', 'data-nl-card': String(i + 1), 'data-nl-editing': '' },
      h(
        'fieldset',
        { class: 'adm-class__set' },
        h('legend', {}, `소식 ${pad2(i + 1)}`),
        input('제목', `c${i}-title`, { get: () => c.title, set: (v) => (c.title = v) }, { maxlength: NL_LIMITS.cardTitle }, undefined, 'req'),
        h(
          'div',
          { class: 'adm-nl-2col' },
          input('기간', `c${i}-period`, { get: () => c.period, set: (v) => (c.period = v) }, { maxlength: NL_LIMITS.cardPeriod }, undefined, 'optional'),
          input('대상', `c${i}-target`, { get: () => c.target, set: (v) => (c.target = v) }, { maxlength: NL_LIMITS.cardTarget }, undefined, 'optional'),
        ),
        h('div', { class: 'adm-field' }, h('label', { for: descId }, '설명', h('span', { class: 'adm-req' }, ' (선택)')), desc),
        tableBox,
        h('label', { class: 'adm-check', for: monthlyId }, monthly, '매월 사용'),
        h(
          'div',
          { class: 'adm-class__tools', role: 'group', 'aria-label': `소식 ${pad2(i + 1)} 순서 · 빼기` },
          tool('위로', 'up', i === 0, () => moveCard(i, -1)),
          tool('아래로', 'down', i === n.cards.length - 1, () => moveCard(i, 1)),
          tool('빼기', 'drop', false, () => {
            n.cards.splice(i, 1);
            editingCard = null;
            draw('card-add');
            changed();
          }),
          tool('닫기', 'close', false, () => {
            editingCard = null;
            draw(`c${i}-open`);
          }),
        ),
      ),
    );
  }
  function moveCard(i: number, dir: -1 | 1): void {
    const j = i + dir;
    if (j < 0 || j >= n.cards.length) return;
    [n.cards[i], n.cards[j]] = [n.cards[j], n.cards[i]];
    editingCard = j;
    draw(`c${j}-${dir < 0 ? 'up' : 'down'}`);
    changed();
  }
  function cardCard(c: NlCardIn, i: number): HTMLElement {
    const meta = [c.period.trim(), c.target.trim(), c.table ? '표 있음' : '', c.monthly ? '매월 사용' : ''].filter(Boolean).join(' · ');
    return h(
      'li',
      { class: 'adm-card', 'data-nl-card': String(i + 1) },
      h('p', { class: 'adm-card__title' }, `${pad2(i + 1)} ${c.title.trim() || '(제목 없음)'}`),
      meta ? h('p', { class: 'adm-card__meta' }, meta) : null,
      h(
        'div',
        { class: 'adm-card__actions' },
        btn('고치기', { 'aria-label': `소식 ${pad2(i + 1)} 고치기`, 'data-nl-card-edit': String(i + 1), 'data-focus-key': `c${i}-open` }, () => {
          editingCard = i;
          draw(`c${i}-title`);
        }),
      ),
    );
  }
  function cardsFold(): HTMLElement {
    const full = n.cards.length >= NL_LIMITS.cards;
    return fold(
      'cards',
      '소식 카드',
      summaries.cards(),
      n.cards.length
        ? h('ol', { class: 'adm-nl-cards', 'data-nl-cards': '' }, n.cards.map((c, i) => (i === editingCard ? cardRow(c, i) : cardCard(c, i))))
        : h('p', { class: 'adm-help' }, '넣은 카드가 없습니다.'),
      h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--block',
          'data-nl-card-add': '',
          'data-focus-key': 'card-add',
          disabled: full,
          onclick: () => {
            n.cards.push(emptyCard());
            editingCard = n.cards.length - 1;
            draw(`c${editingCard}-title`);
            changed();
          },
        },
        '+ 카드 넣기',
      ),
      full ? h('p', { class: 'adm-help' }, `소식 카드는 ${NL_LIMITS.cards}개까지 넣을 수 있습니다.`) : null,
    );
  }

  // ── 넓은 화면: 달력에서 넣기(시안 op-newsletter) ───────────
  const iso = (d: number) => `${n.month}-${pad2(d)}`;
  const dnum = (v: string) => {
    const p = parseYmd(v.trim());
    return p && v.trim().startsWith(`${n.month}-`) ? p.d : null;
  };
  function itemsOn(d: number): [string, string][] {
    const out: [string, string][] = [];
    // 정상수업 · 휴원을 고르지 않은 공휴일은 어느 쪽 표시도 하지 않는다(점선 표시 + "고르기 전")
    for (const x of n.holidays) if (dnum(x.date) === d) out.push([x.open === true ? 'open' : x.open === false ? 'closed' : 'unset', `${holidayShownName(x)}${x.open === true ? ' 정상수업' : x.open === false ? ' 휴원' : ' · 고르기 전'}`]);
    for (const i of eventOrder(n.events)) {
      const e = n.events[i];
      const a = dnum(e.start);
      if (a === null) continue;
      const b = dnum(e.end) ?? a;
      if (d >= a && d <= b) out.push([e.kind, d === a ? e.title.trim() || '(내용 없음)' : `${e.title.trim()} 계속`]);
    }
    if (dnum(n.pay.start) === d) out.push(['pay', '납부 시작']);
    if (dnum(n.pay.end) === d) out.push(['pay', '납부 마감']);
    return out;
  }
  function calendar(): HTMLElement {
    const [y, m] = ym();
    const rows = calendarRows({ firstDow: dowOf(y, m, 1), last: daysIn(y, m) });
    const pa = dnum(n.pay.start);
    const pb = dnum(n.pay.end) ?? pa;
    return h(
      'table',
      { class: 'adm-nl-cal', 'data-nl-calendar': '' },
      h('caption', { class: 'sr-only' }, `${y}년 ${m}월 — 날짜를 눌러 일정 넣기`),
      h('thead', {}, h('tr', {}, [...'일월화수목금토'].map((x) => h('th', { scope: 'col' }, x)))),
      h(
        'tbody',
        {},
        rows.map((days) =>
          h(
            'tr',
            {},
            days.map((d) => {
              if (d === null) return h('td', { class: 'is-out' });
              const it = itemsOn(d);
              const cls = [it.some((x) => x[0] === 'closed') ? 'is-closed' : '', pa !== null && pb !== null && d >= pa && d <= pb ? 'is-pay' : ''].filter(Boolean).join(' ');
              return h(
                'td',
                { class: cls || undefined },
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-pressed': String(day === d),
                    'data-nl-day': String(d),
                    onclick: () => {
                      day = d;
                      draw(`day-${d}`);
                    },
                    'data-focus-key': `day-${d}`,
                  },
                  h('span', { class: 'adm-nl-cal__n' }, String(d), h('span', { class: 'sr-only' }, `일, ${it.length ? `일정 ${it.length}건` : '일정 넣기'}`)),
                  it.map(([k, t]) => h('span', { class: 'adm-nl-cal__ev', 'aria-hidden': 'true' }, h('i', { class: `adm-nl-m adm-nl-m--${k}` }), t)),
                  it.length ? null : h('span', { class: 'adm-nl-cal__add', 'aria-hidden': 'true' }, '+'),
                ),
              );
            }),
          ),
        ),
      ),
    );
  }
  function dayPanel(): HTMLElement | null {
    if (day === null) return null;
    const d = day;
    const ids = eventOrder(n.events).filter((i) => dnum(n.events[i].start) === d);
    const id = uid('nl-day');
    return h(
      'section',
      { class: 'adm-nl-daypanel', 'aria-labelledby': id, 'data-nl-daypanel': String(d) },
      h('h2', { class: 'adm-nl-daypanel__t', id }, `${dayLabel(iso(d))} · 일정 ${ids.length}건`),
      ids.length
        ? h(
            'ul',
            { class: 'adm-nl-evlist' },
            ids.map((i) => {
              const e = n.events[i];
              return h(
                'li',
                { class: 'adm-nl-evrow', 'data-nl-day-event': String(i + 1) },
                h(
                  'div',
                  { class: 'adm-nl-row-head' },
                  h('p', {}, tag(e.kind)),
                  btn('지우기', { 'aria-label': `${e.title.trim() || `${i + 1}번째 일정`} 지우기` }, () => {
                    dropEvent(i);
                  }),
                ),
                kindSelect(e, `e${i}-kind`, () => {
                  const t = el.querySelector(`[data-nl-day-event="${i + 1}"] .adm-nl-tag`);
                  t?.replaceWith(tag(e.kind));
                }),
                input('내용', `e${i}-title`, { get: () => e.title, set: (v) => (e.title = v) }, { maxlength: NL_LIMITS.eventTitle }),
              );
            }),
          )
        : null,
      h(
        'button',
        {
          type: 'button',
          class: 'adm-btn adm-btn--block',
          'data-nl-day-add': String(d),
          disabled: n.events.length >= NL_LIMITS.events,
          onclick: () => {
            n.events.push(emptyEvent(iso(d)));
            draw(`e${n.events.length - 1}-kind`);
            changed();
          },
        },
        '+ 이 날에 일정 넣기',
      ),
    );
  }
  function legend(): HTMLElement {
    return h('ul', { class: 'adm-nl-legend', 'aria-label': '종류 표시' }, NL_KIND_ORDER.map((k) => h('li', {}, tag(k))));
  }

  // ── 그리기 ─────────────────────────────────────────
  function draw(focusKey?: string): void {
    if (!n.month) {
      body.replaceChildren(h('p', { class: 'adm-help', 'data-nl-pick-month': '' }, NL_TEXT.pickMonth));
      light();
      return;
    }
    const calId = uid('nl-cal');
    const listId = uid('nl-list');
    body.replaceChildren(
      ...(opts.loadPrev ? [prevBox()] : []),
      h(
        'div',
        { class: 'adm-nl-grid' },
        h(
          'section',
          { class: 'adm-nl-wide', 'aria-labelledby': calId },
          h('h2', { class: 'adm-h2', id: calId }, '달력에서 넣기'),
          h('p', { class: 'adm-help' }, NL_TEXT.calendarHelp),
          h('div', { 'data-nl-calendar-slot': '' }, calendar()),
          legend(),
        ),
        h(
          'div',
          { class: 'adm-nl-side' },
          h('div', { class: 'adm-nl-wide' }, dayPanel()),
          h('h2', { class: 'adm-h2 adm-nl-narrow', id: listId }, '날짜 고르기 + 내용'),
          weeksFold(),
          holidaysFold(),
          eventsFold(),
          payFold(),
          cardsFold(),
        ),
      ),
    );
    light();
    if (focusKey) {
      const target = el.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`);
      if (target && !(target as HTMLButtonElement).disabled) {
        target.closest('details')?.setAttribute('open', '');
        // 넓은 화면의 칸과 목록 칸이 같은 열쇠를 가지면 보이는 칸에 초점
        const visible = [...el.querySelectorAll<HTMLElement>(`[data-focus-key="${focusKey}"]`)].find((x) => x.checkVisibility?.() ?? true) ?? target;
        visible.focus({ preventScroll: false });
      }
    }
  }

  // ── W-D 노란 칸 · 출처 표시(모양 · 문구는 W-C markEl) ─────────────
  /** 칸 묶음(field) 둘레에 표시 자리를 둔다. field 가 없으면 표시만(접힌 일정 카드). */
  function markSlot(i: number, f: NlMarkField, field?: HTMLElement): HTMLElement {
    const wrap = h('div', { class: 'adm-nl-markslot', 'data-nl-mark-slot': nlMarkKey(i, f) }, field ?? null);
    paintSlot(wrap, i, f);
    return wrap;
  }
  function paintSlot(wrap: HTMLElement, i: number, f: NlMarkField): void {
    for (const old of wrap.querySelectorAll(':scope > [data-memo-mark]')) old.remove();
    const m = fs.marks.get(i)?.[f];
    const st = nlMarkState(fs.marks, n.events, i, f);
    if (!m || !st) {
      delete wrap.dataset.memoState;
      return;
    }
    wrap.dataset.memoState = st;
    wrap.append(markEl(nlMarkKey(i, f), m, st, nlMarkLabel(n.events[i], f), { ok: () => confirmMark(i, f), fix: () => fixMark(i, f), use: () => undefined }));
  }
  function paintSlots(): void {
    for (const wrap of el.querySelectorAll<HTMLElement>('[data-nl-mark-slot]')) {
      const km = /^nl\.(\d+)\.(date|kind|title)$/.exec(wrap.dataset.nlMarkSlot ?? '');
      if (km) paintSlot(wrap, Number(km[1]), km[2] as NlMarkField);
    }
  }
  /** [맞음]: 짐작 값을 확인했다 — 노란 칸을 걷고 다음 노란 칸(없으면 채우기 결과 줄)으로 초점 */
  function confirmMark(i: number, f: NlMarkField): void {
    const m = fs.marks.get(i)?.[f];
    if (!m) return;
    m.state = 'filled';
    changed();
    const next = el.querySelector<HTMLElement>('[data-memo-ok]') ?? el.querySelector<HTMLElement>('[data-memo-result]');
    next?.focus();
  }
  /** [고치기]: 그 일정을 펼쳐 그 칸으로 */
  function fixMark(i: number, f: NlMarkField): void {
    editing = i;
    open.add('events');
    draw(`e${i}-${f === 'date' ? 'start' : f}`);
  }

  // ── W-D 일정 한 줄 메모 → 일정 줄 ─────────────────────
  let fillOut: HTMLElement | null = null;
  function memoBox(): HTMLElement {
    const id = uid('nl-memo');
    const hid = uid('nl-memo-t');
    const area = h('textarea', { id, class: 'adm-input adm-textarea adm-textarea--short', rows: 4, autocomplete: 'off', 'data-nl-memo': '' });
    area.value = fs.memo;
    const personal = h('p', { class: 'adm-return-box adm-memo-fill__warn', role: 'status', 'data-memo-personal': '' });
    const showPersonal = () => {
      const k = fs.memo.trim() ? maskMemo(fs.memo).masked : 0;
      personal.hidden = k === 0;
      personal.textContent = k ? FILL_TEXT.personal(k) : '';
    };
    showPersonal();
    // 메모는 화면 상태에만 둔다(changed() 를 부르지 않는다 — 기기 보관본 · 저장 자료에 들어가지 않음)
    area.addEventListener('input', () => {
      fs.memo = area.value;
      showPersonal();
    });
    fillOut = h('div', { class: 'adm-memo-fill__out', 'data-memo-result-box': '' });
    paintFill();
    return h(
      'section',
      { class: 'adm-memo-fill adm-nl-memo', 'aria-labelledby': hid, 'data-nl-memo-box': '' },
      h('h3', { class: 'adm-h2', id: hid }, NL_FILL_TEXT.memoTitle),
      h('div', { class: 'adm-field' }, h('label', { for: id }, NL_FILL_TEXT.memoLabel), area, h('p', { class: 'adm-help' }, NL_FILL_TEXT.memoHelp)),
      personal,
      h(
        'div',
        { class: 'adm-memo-fill__acts' },
        h('button', { type: 'button', class: 'adm-btn', 'data-nl-memo-run': '', 'data-focus-key': 'nl-memo-run', disabled: n.events.length >= NL_LIMITS.events, onclick: runFill }, NL_FILL_TEXT.fill),
        fs.undo ? h('button', { type: 'button', class: 'adm-btn', 'data-nl-memo-undo': '', onclick: undoFill }, FILL_TEXT.undo) : null,
      ),
      fillOut,
      h('p', { class: 'adm-help' }, FILL_TEXT.keep),
    );
  }
  function runFill(): void {
    const r = scheduleFillFromMemo(fs.memo, n.events, n.month);
    if (!r.plan) {
      fs.result = { text: r.status === 'month' ? NL_FILL_TEXT.needMonth : r.status === 'empty' ? MEMO_TEXT.empty : NL_FILL_TEXT.nothing, notes: r.notes, tone: 'error' };
      return paintFill(true);
    }
    const plan = r.plan;
    const before = { events: n.events.map((e) => ({ ...e })), marks: new Map(fs.marks) };
    n.events = plan.events;
    for (const [i, m] of plan.marks) fs.marks.set(i, m);
    fs.okAll = null;
    // 되돌리기는 일정을 넣은 채우기에만(넣은 것이 없으면 앞의 되돌리기 값을 그대로 둔다)
    if (plan.added) fs.undo = before;
    fs.result = { text: '', notes: plan.notes, tone: 'ok', counts: { added: plan.added, dup: plan.dup, cut: r.cut, hadGuesses: plan.guesses > 0 } };
    editing = null;
    open.add('events');
    draw();
    changed();
    el.querySelector<HTMLElement>('[data-memo-result]')?.focus();
  }
  /** [채우기 되돌리기]: 채우기 직전 일정으로 한 번에 */
  function undoFill(): void {
    if (!fs.undo) return;
    n.events = fs.undo.events;
    fs.marks = fs.undo.marks;
    fs.undo = null;
    fs.okAll = null;
    fs.result = { text: FILL_TEXT.undone, notes: [], tone: 'ok' };
    editing = null;
    draw();
    changed();
    el.querySelector<HTMLElement>('[data-memo-result]')?.focus();
  }
  /** [노란 칸 n곳 모두 맞음](개강반 메모와 같은 단추 · 문구) — 어느 칸인지 기억해 되돌릴 수 있다 */
  function confirmAll(): void {
    const list = nlOpenGuesses(fs.marks, n.events);
    if (!list.length) return;
    for (const { i, f } of list) {
      const m = fs.marks.get(i)?.[f];
      if (m) m.state = 'filled';
    }
    fs.okAll = list;
    changed();
    el.querySelector<HTMLElement>('[data-memo-ok-all-undo]')?.focus();
  }
  function undoConfirmAll(): void {
    for (const { i, f } of fs.okAll ?? []) {
      const m = fs.marks.get(i)?.[f];
      if (m && m.state === 'filled' && m.guess.length) m.state = 'guess';
    }
    fs.okAll = null;
    changed();
    (el.querySelector<HTMLElement>('[data-memo-ok-all]') ?? el.querySelector<HTMLElement>('[data-memo-ok]'))?.focus();
  }
  function resultText(r: NonNullable<NlFillState['result']>): string {
    const c = r.counts;
    if (!c) return r.text;
    const left = nlOpenGuesses(fs.marks, n.events).length;
    return [NL_FILL_TEXT.result(c.added, left, c.dup, c.hadGuesses), c.cut ? MEMO_TEXT.cut(c.cut) : ''].filter(Boolean).join(' ');
  }
  /** 채우기 결과 줄 · 넣지 않은 곳 목록을 다시 그린다(focus: 결과 줄로 초점) */
  function paintFill(focus = false): void {
    if (!fillOut) return;
    const r = fs.result;
    const out: HTMLElement[] = [];
    if (r) {
      out.push(h('p', { class: r.tone === 'error' ? 'adm-form__error' : 'adm-memo-fill__result', role: 'status', tabindex: -1, 'data-memo-result': r.tone }, resultText(r)));
      const left = nlOpenGuesses(fs.marks, n.events).length;
      const again = (fs.okAll ?? []).some(({ i, f }) => fs.marks.get(i)?.[f]?.state === 'filled');
      if (left >= 2 || again) {
        out.push(
          h(
            'div',
            { class: 'adm-memo-fill__acts', 'data-memo-ok-all-box': '' },
            left >= 2 ? h('button', { type: 'button', class: 'adm-btn adm-btn--primary', 'data-memo-ok-all': String(left), onclick: confirmAll }, FILL_TEXT.okAll(left)) : null,
            again ? h('button', { type: 'button', class: 'adm-btn', 'data-memo-ok-all-undo': '', onclick: undoConfirmAll }, FILL_TEXT.okAllUndo) : null,
          ),
        );
      }
      if (r.notes.length) {
        out.push(
          h(
            'div',
            { class: 'adm-memo-notes', 'data-memo-notes': String(r.notes.length) },
            h('p', { class: 'adm-memo-notes__t' }, FILL_TEXT.unreadTitle),
            h('ul', {}, r.notes.map((x) => h('li', {}, x))),
          ),
        );
      }
    }
    fillOut.replaceChildren(...out);
    if (focus) fillOut.querySelector<HTMLElement>('[data-memo-result]')?.focus();
  }

  // ── W-D 지난달 소식지 가져오기 ──────────────────────────
  function prevBox(): HTMLElement {
    const p = fs.prev;
    return h(
      'div',
      { class: 'adm-past-box adm-nl-prev', 'data-nl-prev': '' },
      h('button', { type: 'button', class: 'adm-btn', 'data-nl-prev-run': '', 'data-focus-key': 'nl-prev-run', disabled: p.loading, onclick: () => void runPrev() }, NL_FILL_TEXT.prevOpen),
      h('p', { class: 'adm-help' }, NL_FILL_TEXT.prevHelp),
      p.loading ? h('p', { class: 'adm-count', role: 'status' }, NL_FILL_TEXT.prevLoading) : null,
      h('p', { class: p.tone === 'error' ? 'adm-form__error adm-past__say' : 'adm-help adm-past__say', role: 'status', tabindex: -1, hidden: !p.say, 'data-nl-prev-say': p.tone }, p.say),
      p.undo ? h('button', { type: 'button', class: 'adm-btn adm-btn--small', 'data-nl-prev-undo': '', onclick: undoPrev }, NL_FILL_TEXT.prevUndo) : null,
    );
  }
  const focusPrevSay = () => el.querySelector<HTMLElement>('[data-nl-prev-say]')?.focus();
  async function runPrev(): Promise<void> {
    if (!opts.loadPrev || fs.prev.loading) return;
    const month = n.month;
    fs.prev.loading = true;
    fs.prev.say = '';
    draw('nl-prev-run');
    let r: PrevLoad;
    try {
      r = await opts.loadPrev(month);
    } catch (err) {
      r = { error: NL_FILL_TEXT.prevError(err instanceof Error ? err.message : String(err)) };
    }
    fs.prev.loading = false;
    if (month !== n.month) {
      // 불러오는 사이 달을 바꿨다: 옛 달 기준 결과는 쓰지 않는다
      draw();
      return;
    }
    if (r && 'error' in r) {
      fs.prev.say = r.error;
      fs.prev.tone = 'error';
    } else if (!r) {
      fs.prev.say = NL_FILL_TEXT.prevNone;
      fs.prev.tone = 'ok';
    } else {
      const before = { weeks: n.weeks.map((w) => ({ ...w })), pay: { ...n.pay }, cards: n.cards.map(cloneCard) };
      const c = prevCopy(n, nlFrom(r.data, r.month));
      if (c.weeks || c.pay || c.cards) {
        n = { ...n, weeks: c.next.weeks, pay: c.next.pay, cards: c.next.cards };
        fs.prev.undo = before;
        if (c.weeks) open.add('weeks');
        if (c.pay) open.add('pay');
        if (c.cards) open.add('cards');
        changed();
      }
      fs.prev.say = prevText(c, r.month);
      fs.prev.tone = 'ok';
    }
    draw();
    focusPrevSay();
  }
  /** [가져오기 되돌리기]: 가져오기 전 주차 · 납부 · 카드로(일정은 그대로) */
  function undoPrev(): void {
    const u = fs.prev.undo;
    if (!u) return;
    n = { ...n, weeks: u.weeks, pay: u.pay, cards: u.cards };
    fs.prev.undo = null;
    fs.prev.say = NL_FILL_TEXT.prevUndone;
    fs.prev.tone = 'ok';
    editingCard = null;
    draw();
    changed();
    focusPrevSay();
  }

  /** 다시 그리지 않고 바꾸는 것: 요약 글자 · 달력 · 주차 알림 · 맞지 않는 곳 · 달 밖 상자 · 노란 칸 */
  function light(): void {
    paintSlots();
    paintFill();
    for (const [k, f] of Object.entries(summaries)) {
      const x = el.querySelector(`[data-nl-summary="${k}"]`);
      if (x) x.textContent = f();
    }
    const slot = el.querySelector('[data-nl-calendar-slot]');
    if (slot && n.month) slot.replaceChildren(calendar());
    // 접힌 일정 카드(넓은 화면의 그 날 칸에서 고친 내용)를 다시 그린다. 고치는 중인 묶음은 그대로.
    for (const card of el.querySelectorAll<HTMLElement>('[data-nl-events] > [data-nl-event]:not([data-nl-editing])')) {
      const i = Number(card.dataset.nlEvent) - 1;
      if (n.events[i] && !card.contains(document.activeElement)) card.replaceWith(eventCard(n.events[i], i));
    }
    const all = problems();
    const wk = el.querySelector<HTMLElement>('[data-nl-week-problems]');
    if (wk) {
      // 주차 겹침 · 달 밖 · 순서는 넣는 즉시 알린다(빈 칸은 저장 · 다음을 누를 때)
      const list = all.filter((p) => p.item === '주차' && !p.message.startsWith('비어'));
      wk.replaceChildren(...(list.length ? [h('ul', { class: 'adm-nl-alert' }, list.map((p) => h('li', { 'data-nl-week-problem': '' }, nlProblemLine(p, n))))] : []));
    }
    // 달 밖 상자
    const out = n.month ? outsideMonth(n, n.month) : null;
    const off = mismatch();
    if (!off) asking = null;
    const picked = n.holidays.some((x) => x.open !== null);
    if (off && asking) {
      const then = asking;
      const from = n.month;
      outsideBox.replaceChildren(
        h(
          'div',
          { class: 'adm-return-box', role: 'group', 'aria-labelledby': 'nl-month-ask-h', 'data-nl-month-ask': off.month },
          h('p', { class: 'adm-return-box__t', id: 'nl-month-ask-h', tabindex: -1 }, MISMATCH_TEXT.ask(off, from)),
          h('p', { class: 'adm-help' }, [MISMATCH_TEXT.help(from), picked ? MISMATCH_TEXT.holidays : ''].filter(Boolean).join(' ')),
          h(
            'div',
            { class: 'adm-form__actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn adm-btn--primary',
                'data-nl-month-change': '',
                onclick: () => {
                  asking = null;
                  setMonth(off.month);
                  then();
                },
              },
              MISMATCH_TEXT.changeSave(off, from),
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'adm-btn',
                'data-nl-month-keep': '',
                onclick: () => {
                  asking = null;
                  fs.monthKept = `${from}|${off.month}`;
                  light();
                  then();
                },
              },
              MISMATCH_TEXT.keepSave(off, from),
            ),
          ),
        ),
      );
    } else if (out && out.total) {
      outsideBox.replaceChildren(
        h(
          'div',
          { class: 'adm-lock-note', 'data-nl-outside': String(out.total) },
          h('p', {}, `${monthLabel(n.month)} 밖의 날짜가 남아 있습니다: ${outsideText(out)}. 고치거나 빼기 전에는 확인 요청할 수 없습니다.`),
          // 달을 잘못 고른 때: 일정을 빼기 전에 달부터 맞추게 먼저 권한다
          off ? h('p', { 'data-nl-month-off': off.month }, [MISMATCH_TEXT.ask(off, n.month), picked ? MISMATCH_TEXT.holidays : ''].filter(Boolean).join(' ')) : null,
          off ? h('button', { type: 'button', class: 'adm-btn adm-btn--small adm-btn--primary', 'data-nl-month-change': '', onclick: () => { setMonth(off.month); monthSelect.focus(); } }, MISMATCH_TEXT.change(off, n.month)) : null,
          h(
            'button',
            {
              type: 'button',
              class: 'adm-btn adm-btn--small',
              'data-nl-drop-outside': '',
              onclick: () => {
                if (!window.confirm(`달 밖 항목(${outsideText(out)})을 뺍니다. 되돌릴 수 없습니다. 뺄까요?`)) return;
                fs.marks = remapNlMarks(
                  fs.marks,
                  n.events.map((_, k) => k).filter((k) => !out.events.includes(k)),
                );
                n = dropOutside(n, n.month);
                editing = null;
                draw();
                changed();
              },
            },
            '달 밖 항목 모두 빼기',
          ),
        ),
      );
    } else outsideBox.replaceChildren();
    // 맞지 않는 곳
    if (!shown || !n.month || !all.length) {
      problemsBox.replaceChildren();
      problemsBox.removeAttribute('data-state');
      return;
    }
    problemsBox.dataset.state = 'bad';
    problemsBox.replaceChildren(
      h('p', { class: 'adm-class-problems__t' }, `소식지 자료에서 맞지 않는 곳 ${all.length}건 — 고치기 전에는 확인 요청 · 공개할 수 없습니다(임시저장은 됩니다).`),
      h('ul', {}, all.map((p) => h('li', { 'data-nl-problem': '' }, nlProblemLine(p, n)))),
    );
  }

  function problems(): NlProblem[] {
    if (!n.month) return [{ row: null, field: '달', message: '비어 있습니다.' }];
    const r = validateNewsletter(nlData(n), `${n.month}-01`);
    return r.ok ? [] : r.problems;
  }

  /** 문제 → 펼칠 곳과 초점 열쇠 */
  function focusFor(p: NlProblem): string | null {
    const i = (p.row ?? 1) - 1;
    const f = p.field ?? '';
    if (p.field === '달' && !p.item) return 'month';
    if (p.item === '주차') return `w${i}-${f === '종료일' ? 'end' : 'start'}`;
    if (p.item === '수강료 납부') return f === '문구' ? 'pay-text' : f === '종료일' ? 'pay-end' : 'pay-start';
    if (p.item === '공휴일') return `h${i}-open`;
    if (p.item === '일정') {
      editing = i;
      const key = { 시작일: 'start', 종료일: 'end', 종류: 'kind', 내용: 'title', 대상: 'target', 덧붙임: 'note' }[f] ?? 'kind';
      return `e${i}-${key}`;
    }
    if (p.item === '소식 카드') {
      editingCard = i;
      const key = { 제목: 'title', 기간: 'period', 대상: 'target', 설명: 'desc', 표: 'table' }[f] ?? 'title';
      return `c${i}-${key}`;
    }
    return null;
  }

  fillMonths();
  draw();

  return {
    el,
    monthSelect,
    notice,
    value: () => n,
    data: () => nlData(n),
    problems,
    askMonth(then) {
      const off = mismatch();
      if (!off || fs.monthKept === `${n.month}|${off.month}`) return false;
      asking = then;
      light();
      outsideBox.querySelector<HTMLElement>('#nl-month-ask-h')?.focus({ preventScroll: true });
      outsideBox.scrollIntoView({ block: 'center' });
      return true;
    },
    guesses: () => nlOpenGuesses(fs.marks, n.events).length,
    pending: () => nlPendingOf(fs.marks, n.events),
    revealGuess() {
      const first = nlOpenGuesses(fs.marks, n.events)[0];
      if (!first) return null;
      open.add('events');
      draw();
      return el.querySelector<HTMLElement>(`[data-memo-ok="${nlMarkKey(first.i, first.f)}"]`) ?? el.querySelector<HTMLElement>(`[data-nl-mark-slot="${nlMarkKey(first.i, first.f)}"]`);
    },
    reveal() {
      shown = true;
      const all = problems();
      if (!all.length) {
        light();
        return null;
      }
      const key = focusFor(all[0]);
      if (key === 'month') {
        light();
        return monthSelect;
      }
      if (key) {
        // 그 칸이 든 접는 상자를 펼친다(w 주차 · p 납부 · h 공휴일 · e 일정 · c 소식 카드)
        const fold = ({ w: 'weeks', p: 'pay', h: 'holidays', e: 'events', c: 'cards' } as Record<string, string>)[key[0]];
        if (fold) open.add(fold);
        draw();
        const target = el.querySelector<HTMLElement>(`[data-nl-fold] [data-focus-key="${key}"]`);
        if (target) return target;
      }
      return problemsBox;
    },
  };
}
