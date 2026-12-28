/**
 * 소식지 틀(newsletter) — 자료 모양 · 검증 · 방문자 화면(시안 post-tools nl-b "일정 목록이 주인공", 원장님 B안 선택).
 * 설계안 s6Vq3Tn8Bh2Kd9M 5-1절. 등록부 · 세 그리기 길은 post-template.ts 가 이 파일을 부른다(이 파일만 따로 쓰지 않는다).
 *
 * 자료(posts.template_data, jsonb) — 칸은 docs/07 "소식지 자료 모양"에 표로 있다:
 *   month     'YYYY-MM' (posts.newsletter_month 의 그 달 1일과 같은 달)
 *   weeks     [{ start, end }]                      운영실이 정한 주차(날짜 묶음). 번호 = 순서(1주차부터). 코드가 주차를 나누지 않는다.
 *   pay       { start, end, text } | null           수강료 납부 기간(없을 수 있음)
 *   holidays  [{ date, name, open }]                그 달 공휴일(글을 만들 때 src/data/holidays.json 에서 복사). open: 정상수업 true / 휴원 false
 *   events    [{ start, end, kind, title, target, note }]  주요 일정. end 가 비면 하루. kind 는 EVENT_KINDS
 *   cards     [{ title, period, target, desc, table, monthly }]  소식 카드. table: { head: string[], rows: string[][] } | null
 *
 * 날짜·요일은 'YYYY-MM-DD' 글자만으로 센다(Date.UTC). 기기 시각 · 시간대에 기대지 않는다(한국 날짜 그대로).
 * 화면은 자바스크립트 없이 그린다. 달력은 보는 사람용(표시 모양)이고 화면 읽기 도구에는 숨긴다 — 같은 내용이
 * 바로 옆 "주차별 일정" 목록에 날짜 · 종류 글자와 함께 모두 있어서 두 번 읽히지 않게 목록으로 대체한다.
 * 일정 종류는 색만으로 나누지 않는다: 모양 표시(네모 · 원 · 마름모 · 세모 · 막대) + 종류 글자를 함께 쓴다.
 */
import { escapeHtml, tableDom, tableHtml, type Block, type Inline } from './post-body.ts';
import { BIDI_MESSAGE, HIDDEN_CHAR_RE, isBlankText, textProblem } from './text-guard.ts';
import { eunNeun } from './josa.ts';

// ── 종류(고정 목록 한 곳) ──────────────────────────────────

/** 표시 종류: 이름(시안 data.mjs TYPES). 모양은 CSS(.post-nl-m--종류) */
export const NL_KINDS = {
  closed: '휴원',
  open: '공휴일 정상수업',
  exam: '시험·평가',
  event: '행사',
  term: '개강·종강',
  pay: '납부',
} as const;
export type NlKind = keyof typeof NL_KINDS;
/** 범례 순서 */
export const NL_KIND_ORDER: readonly NlKind[] = ['closed', 'open', 'exam', 'event', 'term', 'pay'];
/** 주요 일정에 고를 수 있는 종류(시안 op-newsletter 의 종류 고르기). '공휴일 정상수업'은 공휴일 칸에서만 생긴다. */
export const EVENT_KINDS: readonly NlKind[] = ['closed', 'exam', 'event', 'term', 'pay'];

export const NL_LIMITS = {
  weeks: 6,
  holidays: 10,
  events: 60,
  cards: 15,
  tableCols: 6,
  tableRows: 20,
  tableCell: 60,
  eventTitle: 40,
  eventTarget: 30,
  eventNote: 60,
  holidayName: 20,
  payText: 40,
  cardTitle: 40,
  cardPeriod: 40,
  cardTarget: 30,
  cardDesc: 400,
} as const;

// ── 자료 모양 ─────────────────────────────────────────────

export interface NlWeek {
  start: string;
  end: string;
}
export interface NlPay {
  start: string;
  end: string;
  text: string;
}
export interface NlHoliday {
  date: string;
  name: string;
  open: boolean;
}
/**
 * 공휴일 이름을 보일 때 쓸 글자. 이름은 법령 이름 그대로 두는데(src/data/holidays.json — 1월 1일은 규정 이름이 "1월 1일"),
 * 그 이름이 날짜 글자와 같으면 날짜 옆에 같은 글자가 두 번 보이므로 "공휴일"로 보인다(총괄 결정 2026-12-16). 그 밖의 이름은 그대로.
 */
export function holidayShownName(h: Pick<NlHoliday, 'date' | 'name'>): string {
  const p = /^\d{4}-(\d{2})-(\d{2})$/.exec(h.date);
  return p && h.name.replace(/\s+/g, '') === `${Number(p[1])}월${Number(p[2])}일` ? '공휴일' : h.name;
}
export interface NlEvent {
  start: string;
  /** 비면 하루 일정 */
  end: string;
  kind: NlKind;
  title: string;
  target: string;
  note: string;
}
export interface NlTable {
  head: string[];
  rows: string[][];
}
export interface NlCard {
  title: string;
  period: string;
  target: string;
  desc: string;
  table: NlTable | null;
  /** 매월 사용(다음 달 소식지를 만들 때 이어 쓰는 카드 — 입력 화면이 쓴다. 방문자 화면에는 영향 없음) */
  monthly: boolean;
}
export interface NewsletterData {
  month: string;
  weeks: NlWeek[];
  pay: NlPay | null;
  holidays: NlHoliday[];
  events: NlEvent[];
  cards: NlCard[];
}

/** post-template.ts TemplateProblem 과 같은 모양(row = 몇 번째, item = 무엇의 몇 번째) */
export interface NlProblem {
  row: number | null;
  item?: string;
  field: string | null;
  message: string;
}

export type NewsletterCheck = { ok: true; data: NewsletterData; problems: [] } | { ok: false; data: null; problems: NlProblem[] };

// ── 날짜(글자만으로, 기기 시각과 무관) ─────────────────────────

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DOW = '일월화수목금토';

export interface Ymd {
  y: number;
  m: number;
  d: number;
}

export function parseYmd(iso: string): Ymd | null {
  const m = DATE_RE.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

export function parseMonth(month: string): { y: number; m: number } | null {
  const r = MONTH_RE.exec(month);
  return r ? { y: Number(r[1]), m: Number(r[2]) } : null;
}

/** 요일 번호(0 = 일요일) */
export function dowOf(y: number, m: number, d: number): number {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function daysIn(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** posts.newsletter_month(그 달 1일, 'YYYY-MM-DD')와 자료의 달이 같은가 */
export function sameMonth(month: string, newsletterMonth: string): boolean {
  return typeof newsletterMonth === 'string' && newsletterMonth === `${month}-01`;
}

/** 제목: "2027년 5월 소식지"(시안) */
export function newsletterTitle(month: string): string {
  const p = parseMonth(month);
  return p ? `${p.y}년 ${p.m}월 소식지` : '소식지';
}

/**
 * 요약의 "주요 일정" 건수: 운영실이 주요 일정(events)에 넣은 것만 센다.
 * 공휴일 자동 항목(holidays)과 수강료 납부 기간 칸(pay)은 세지 않는다. 종류가 납부(pay)인 일정은 운영실이 넣은 일정이므로 센다.
 */
export function newsletterEventCount(data: Pick<NewsletterData, 'events'>): number {
  return Array.isArray(data.events) ? data.events.length : 0;
}

/**
 * 요약 한 함수: 목록 카드(저장할 때 summary 칸에 넣음) · RSS · 글 페이지 검색 설명이 모두 이 문장을 쓴다.
 * "송도센터 2027년 5월 소식지 — 주요 일정 7건". 연도 · 달은 제목(newsletterTitle)과 같은 형식. 센터가 없으면 "2027년 5월 소식지 — …". 주요 일정이 없으면 "송도센터 2027년 5월 소식지"까지만
 */
export function newsletterSummary(data: Pick<NewsletterData, 'month' | 'events'>, centerName: string | null): string {
  if (!parseMonth(data.month)) return '';
  const n = newsletterEventCount(data);
  return `${centerName ? `${centerName} ` : ''}${newsletterTitle(data.month)}${n ? ` — 주요 일정 ${n}건` : ''}`;
}

// ── 검증 ──────────────────────────────────────────────────

/**
 * 보이지 않는 글자(글 안에 섞인 것): 제어 문자(줄바꿈 · 탭 · CR 은 빼고 — 줄바꿈은 칸마다 따로 봄) · 폭 없는 글자 · BOM.
 * 화면에는 안 보이는데 낱말을 끊어 검사(금지 문구 · 개인정보 모양)를 피할 수 있어 받지 않는다.
 * 글자 방향 제어 문자와 "보이지 않는 글자만 든 값"은 공용 검사(text-guard.ts textProblem)가 먼저 보고, 거기서 걸리지 않을 때만 이 검사를 한다(같은 칸에 알림 둘 막기).
 * 정규식(HIDDEN_CHAR_RE)은 text-guard.ts 한곳에 있다(2026-12-07 재채점 N6).
 */
const HIDDEN_CHAR_MESSAGE = '보이지 않는 글자(제어 문자 · 폭 없는 글자)가 들어 있습니다. 지우고 다시 쓰세요.';
/** 금액 모양: 숫자 + 원 · 만 원, 또는 ₩ (docs/07: 납부 문구에 금액은 넣지 않는다) */
const MONEY_RE = /\d[\d,.]*\s*(만\s*)?원|₩/;

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function validateNewsletter(value: unknown, newsletterMonth?: string | null): NewsletterCheck {
  const problems: NlProblem[] = [];
  const whole = (message: string) => problems.push({ row: null, field: null, message });
  if (!isObj(value)) {
    whole('틀 자료가 없습니다. 소식지의 달을 넣으세요.');
    return { ok: false, data: null, problems };
  }
  const month = str(value.month);
  const pm = parseMonth(month);
  if (!month) problems.push({ row: null, field: '달', message: '비어 있습니다.' });
  else if (!pm) problems.push({ row: null, field: '달', message: `"${month}" — 2027-05 형식으로 씁니다.` });
  else if (newsletterMonth && !sameMonth(month, newsletterMonth))
    problems.push({ row: null, field: '달', message: `자료의 달(${month})이 글의 소식지 달(${newsletterMonth})과 다릅니다.` });

  /** 그 달 안의 날짜면 날(1~31), 아니면 문제를 적고 null */
  const day = (raw: unknown, add: (message: string) => void, required = true): number | null => {
    if (raw !== undefined && raw !== null && typeof raw !== 'string') {
      add('글자가 아닙니다.');
      return null;
    }
    const s = str(raw);
    if (!s) {
      if (required) add('비어 있습니다.');
      return null;
    }
    const p = parseYmd(s);
    if (!p) {
      add(`"${s}" — 날짜가 아닙니다(2027-05-03 형식).`);
      return null;
    }
    if (pm && (p.y !== pm.y || p.m !== pm.m)) {
      add(`"${s}" — 소식지의 달(${month}) 밖의 날짜입니다.`);
      return null;
    }
    return p.d;
  };
  const text = (raw: unknown, max: number, add: (message: string) => void, opts: { required?: boolean; multiline?: boolean } = {}): string => {
    if (raw !== undefined && raw !== null && typeof raw !== 'string') {
      add('글자가 아닙니다.');
      return '';
    }
    const s = str(raw);
    // 보이지 않는 글자만 든 값 · 글자 방향 제어 문자: 학급개설안내 · 공개 버튼 검사와 같은 함수(text-guard.ts)
    const hidden = textProblem(s, { required: opts.required });
    if (hidden) add(hidden);
    else if (HIDDEN_CHAR_RE.test(s)) add(HIDDEN_CHAR_MESSAGE);
    if (s.length > max) add(`${max}자를 넘습니다(${s.length}자).`);
    if (!opts.multiline && /\n/.test(s)) add('줄바꿈 없이 한 줄로 씁니다.');
    return s;
  };
  const list = (key: string, label: string, max: number): unknown[] => {
    const v = value[key];
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) {
      whole(`${label} 목록이 아닙니다.`);
      return [];
    }
    if (v.length > max) whole(`${label}${eunNeun(label)} ${max}개까지 넣을 수 있습니다(지금 ${v.length}개).`);
    return v.slice(0, max);
  };
  const at = (item: string, row: number | null) => (field: string) => (message: string) => problems.push({ row, item, field, message });

  // 주차: 시작일 ≤ 종료일, 그 달 안, 서로 겹치지 않음, 날짜 순서
  const weeks: NlWeek[] = [];
  const weekDays: [number, number][] = [];
  list('weeks', '주차', NL_LIMITS.weeks).forEach((raw, i) => {
    const f = at('주차', i + 1);
    if (!isObj(raw)) return f('주차')('주차 자료가 객체가 아닙니다.');
    const s = day(raw.start, f('시작일'));
    const e = day(raw.end, f('종료일'));
    if (s !== null && e !== null) {
      if (s > e) f('종료일')('시작일보다 앞설 수 없습니다.');
      else {
        const prev = weekDays[weekDays.length - 1];
        const clash = weekDays.findIndex(([a, b]) => s <= b && e >= a);
        if (clash >= 0) f('시작일')(`${clash + 1}주차와 날짜가 겹칩니다.`);
        else if (prev && s < prev[0]) f('시작일')('주차는 날짜 순서로 넣습니다(앞 주차보다 앞섭니다).');
        weekDays.push([s, e]);
      }
    }
    weeks.push({ start: str(raw.start), end: str(raw.end) });
  });

  // 수강료 납부(없을 수 있음)
  let pay: NlPay | null = null;
  if (value.pay !== undefined && value.pay !== null) {
    const f = at('수강료 납부', null);
    if (!isObj(value.pay)) f('수강료 납부')('납부 자료가 객체가 아닙니다.');
    else {
      const s = day(value.pay.start, f('시작일'));
      const e = day(value.pay.end, f('종료일'));
      if (s !== null && e !== null && s > e) f('종료일')('시작일보다 앞설 수 없습니다.');
      const t = text(value.pay.text, NL_LIMITS.payText, f('문구'), { required: true });
      if (MONEY_RE.test(t)) f('문구')('금액은 넣지 않습니다(납부 기간 · 방법만).');
      pay = { start: str(value.pay.start), end: str(value.pay.end), text: t };
    }
  }

  // 공휴일
  const holidays: NlHoliday[] = [];
  const holidayDays = new Set<number>();
  list('holidays', '공휴일', NL_LIMITS.holidays).forEach((raw, i) => {
    const f = at('공휴일', i + 1);
    if (!isObj(raw)) return f('공휴일')('공휴일 자료가 객체가 아닙니다.');
    const d = day(raw.date, f('날짜'));
    if (d !== null) {
      if (holidayDays.has(d)) f('날짜')('같은 날짜가 두 번 들어 있습니다.');
      holidayDays.add(d);
    }
    const name = text(raw.name, NL_LIMITS.holidayName, f('이름'), { required: true });
    if (typeof raw.open !== 'boolean') f('수업')('정상수업 · 휴원 가운데 하나를 고르세요.');
    holidays.push({ date: str(raw.date), name, open: raw.open === true });
  });

  // 주요 일정
  const events: NlEvent[] = [];
  list('events', '주요 일정', NL_LIMITS.events).forEach((raw, i) => {
    const f = at('일정', i + 1);
    if (!isObj(raw)) return f('일정')('일정 자료가 객체가 아닙니다.');
    const s = day(raw.start, f('시작일'));
    const e = day(raw.end, f('종료일'), false);
    if (s !== null && e !== null && s > e) f('종료일')('시작일보다 앞설 수 없습니다.');
    const kind = str(raw.kind);
    if (!kind) f('종류')('비어 있습니다.');
    else if (!(EVENT_KINDS as readonly string[]).includes(kind))
      f('종류')(`"${kind}" — ${EVENT_KINDS.map((k) => NL_KINDS[k]).join(' · ')} 가운데 하나여야 합니다.`);
    const title = text(raw.title, NL_LIMITS.eventTitle, f('내용'), { required: true });
    const target = text(raw.target, NL_LIMITS.eventTarget, f('대상'));
    const note = text(raw.note, NL_LIMITS.eventNote, f('덧붙임'));
    // 같은 납부를 두 곳(수강료 납부 칸 · 납부 종류 일정)에 넣으면 달력 · 한눈에 · 목록에 두 번 셈해진다 → 한 곳에만
    if (kind === 'pay' && pay && str(raw.start) === pay.start && (str(raw.end) || str(raw.start)) === pay.end && title === pay.text)
      f('내용')('수강료 납부 칸과 같은 납부입니다. 한 곳에만 넣으세요.');
    events.push({ start: str(raw.start), end: str(raw.end), kind: kind as NlKind, title, target, note });
  });

  // 소식 카드
  const cards: NlCard[] = [];
  list('cards', '소식 카드', NL_LIMITS.cards).forEach((raw, i) => {
    const f = at('소식 카드', i + 1);
    if (!isObj(raw)) return f('소식 카드')('카드 자료가 객체가 아닙니다.');
    const title = text(raw.title, NL_LIMITS.cardTitle, f('제목'), { required: true });
    const period = text(raw.period, NL_LIMITS.cardPeriod, f('기간'));
    const target = text(raw.target, NL_LIMITS.cardTarget, f('대상'));
    const desc = text(raw.desc, NL_LIMITS.cardDesc, f('설명'), { multiline: true });
    let table: NlTable | null = null;
    if (raw.table !== undefined && raw.table !== null) {
      const tf = f('표');
      const tv = raw.table;
      if (!isObj(tv) || !Array.isArray(tv.head) || !Array.isArray(tv.rows)) tf('표 자료는 머리 줄(head)과 줄 목록(rows)이 있어야 합니다.');
      else {
        const cell = (c: unknown) => (typeof c === 'string' ? c.trim() : null);
        const head = tv.head.map(cell);
        const rows = tv.rows.map((r) => (Array.isArray(r) ? r.map(cell) : null));
        if (!head.length) tf('머리 줄이 비어 있습니다.');
        else if (head.length > NL_LIMITS.tableCols) tf(`칸은 ${NL_LIMITS.tableCols}개까지입니다(지금 ${head.length}개).`);
        if (!rows.length) tf('줄이 하나도 없습니다.');
        else if (rows.length > NL_LIMITS.tableRows) tf(`줄은 ${NL_LIMITS.tableRows}개까지입니다(지금 ${rows.length}개).`);
        if (rows.some((r) => r === null)) tf('줄이 목록이 아닙니다.');
        else if (rows.some((r) => r!.length !== head.length)) tf('줄마다 칸 수가 머리 줄과 같아야 합니다.');
        const all = [head, ...rows.filter((r): r is (string | null)[] => r !== null)].flat();
        if (all.some((c) => c === null)) tf('칸이 글자가 아닙니다.');
        if (all.some((c) => c !== null && c.length > NL_LIMITS.tableCell)) tf(`칸 글자는 ${NL_LIMITS.tableCell}자까지입니다.`);
        if (all.some((c) => c !== null && /\n/.test(c))) tf('칸 안에서는 줄바꿈 없이 씁니다.');
        if (head.length && head[0] !== null && isBlankText(head[0])) tf('머리 줄 첫 칸이 비어 있습니다.');
        if (all.some((c) => c !== null && textProblem(c))) tf(BIDI_MESSAGE);
        else if (all.some((c) => c !== null && HIDDEN_CHAR_RE.test(c))) tf(HIDDEN_CHAR_MESSAGE);
        table = { head: head.map((c) => c ?? ''), rows: rows.map((r) => (r ?? []).map((c) => c ?? '')) };
      }
    }
    if (raw.monthly !== undefined && typeof raw.monthly !== 'boolean') f('매월 사용')('예 · 아니오 값이 아닙니다.');
    cards.push({ title, period, target, desc, table, monthly: raw.monthly === true });
  });

  if (problems.length) return { ok: false, data: null, problems };
  return { ok: true, data: { month, weeks, pay, holidays, events, cards }, problems: [] };
}

/** 소식지 자료 안의 글자(공개 버튼 자동 검사가 본다). 모양이 틀려도 글자 칸은 모두 낸다. */
export function newsletterTexts(value: unknown): { label: string; text: string }[] {
  const v = isObj(value) ? value : {};
  const rows = (key: string) => (Array.isArray(v[key]) ? (v[key] as unknown[]).map((x) => (isObj(x) ? x : {})) : []);
  const join = (list: string[]) => list.map((s) => s.trim()).filter(Boolean).join('\n');
  const raw = (x: unknown) => (typeof x === 'string' ? x : '');
  const events = rows('events');
  const cards = rows('cards');
  const cells = cards.flatMap((c) => {
    const t = isObj(c.table) ? c.table : {};
    const head = Array.isArray(t.head) ? t.head : [];
    const body = Array.isArray(t.rows) ? t.rows.flatMap((r) => (Array.isArray(r) ? r : [])) : [];
    return [...head, ...body].map(raw);
  });
  return [
    { label: '소식지 일정 내용', text: join(events.flatMap((e) => [raw(e.title), raw(e.target), raw(e.note)])) },
    { label: '소식지 공휴일 이름', text: join(rows('holidays').map((h) => raw(h.name))) },
    { label: '소식지 납부 문구', text: isObj(v.pay) ? raw(v.pay.text) : '' },
    { label: '소식 카드', text: join(cards.flatMap((c) => [raw(c.title), raw(c.period), raw(c.target), raw(c.desc)])) },
    { label: '소식 카드 표', text: join(cells) },
  ];
}

// ── 화면 자료(검증된 자료 → 그릴 값) ─────────────────────────

interface Item {
  s: number;
  e: number;
  kind: NlKind;
  title: string;
  note: string;
}

export interface NewsletterView {
  y: number;
  m: number;
  last: number;
  firstDow: number;
  weeks: { n: number; s: number; e: number }[];
  pay: { s: number; e: number; text: string } | null;
  items: Item[];
}

const dnum = (iso: string) => Number(iso.slice(8, 10));

export function newsletterView(data: NewsletterData): NewsletterView {
  const { y, m } = parseMonth(data.month)!;
  const items: Item[] = [
    ...data.holidays.map((h) => ({
      s: dnum(h.date),
      e: dnum(h.date),
      kind: (h.open ? 'open' : 'closed') as NlKind,
      title: holidayShownName(h),
      // 시안 data.mjs allItems 의 덧붙임
      note: h.open ? '공휴일이지만 수업합니다' : '센터가 쉽니다',
    })),
    ...data.events.map((ev) => ({
      s: dnum(ev.start),
      e: ev.end ? dnum(ev.end) : dnum(ev.start),
      kind: ev.kind,
      title: ev.title,
      note: [ev.target, ev.note].filter(Boolean).join(' · '),
    })),
    ...(data.pay ? [{ s: dnum(data.pay.start), e: dnum(data.pay.end), kind: 'pay' as NlKind, title: data.pay.text, note: '' }] : []),
  ];
  // 날짜순(시작일 → 종료일), 같으면 넣은 순서(정렬은 안정)
  items.sort((a, b) => a.s - b.s || a.e - b.e);
  return {
    y,
    m,
    last: daysIn(y, m),
    firstDow: dowOf(y, m, 1),
    weeks: data.weeks.map((w, i) => ({ n: i + 1, s: dnum(w.start), e: dnum(w.end) })),
    pay: data.pay ? { s: dnum(data.pay.start), e: dnum(data.pay.end), text: data.pay.text } : null,
    items,
  };
}

// ── 마크업 나무: 같은 나무를 HTML 문자열(빌드)과 DOM(브라우저)으로 낸다 ──────────

export type NlNode = { tag: string; attrs: [string, string][]; kids: NlKid[] } | { table: Extract<Block, { t: 'table' }> };
type NlKid = NlNode | string;

function h(tag: string, attrs: Record<string, string | null | undefined | false>, ...kids: (NlKid | null | false | undefined | NlKid[])[]): NlNode {
  return {
    tag,
    attrs: Object.entries(attrs).filter((a): a is [string, string] => typeof a[1] === 'string'),
    kids: kids.flat().filter((k): k is NlKid => k !== null && k !== false && k !== undefined && k !== ''),
  };
}

const VOID = new Set(['br']);

export function nlHtml(n: NlKid): string {
  if (typeof n === 'string') return escapeHtml(n);
  if ('table' in n) return tableHtml(n.table);
  const attrs = n.attrs.map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join('');
  if (VOID.has(n.tag)) return `<${n.tag}${attrs}>`;
  return `<${n.tag}${attrs}>${n.kids.map(nlHtml).join('')}</${n.tag}>`;
}

export function nlDom(doc: Document, n: NlNode): HTMLElement {
  if ('table' in n) return tableDom(doc, n.table);
  const el = doc.createElement(n.tag);
  for (const [k, v] of n.attrs) el.setAttribute(k, v);
  for (const k of n.kids) el.append(typeof k === 'string' ? doc.createTextNode(k) : nlDom(doc, k));
  return el;
}

/** 나무 안의 모든 글자(글 페이지 글꼴 조각용) */
export function nlText(n: NlKid): string {
  if (typeof n === 'string') return n;
  if ('table' in n) return [n.table.head, ...n.table.rows].flat().flatMap((c) => c.map((x) => (x.t === 'text' ? x.v : ''))).join(' ');
  return n.kids.map(nlText).join(' ');
}

// ── 그리기 ────────────────────────────────────────────────

const mark = (kind: NlKind) => h('i', { class: `post-nl-m post-nl-m--${kind}`, 'aria-hidden': 'true' });
const tag = (kind: NlKind) => h('span', { class: `post-nl-tag post-nl-tag--${kind}` }, mark(kind), NL_KINDS[kind]);
const pad2 = (n: number) => String(n).padStart(2, '0');

function labels(v: NewsletterView) {
  const w = (d: number) => DOW[dowOf(v.y, v.m, d)];
  const one = (d: number) => `${v.m}월 ${d}일(${w(d)})`;
  const range = (s: number, e: number) => (s === e ? one(s) : `${one(s)} – ${e}일(${w(e)})`);
  return { w, one, range };
}

/** "한눈에" 요약 글자: 앞 3개 + "외 N건" */
function brief(list: string[]): string {
  if (list.length <= 3) return list.join(' · ');
  return `${list.slice(0, 3).join(' · ')} 외 ${list.length - 3}건`;
}

function glance(v: NewsletterView): NlNode[] {
  const L = labels(v);
  const closed = v.items.filter((x) => x.kind === 'closed');
  const closedDays = new Set<number>();
  for (const x of closed) for (let d = x.s; d <= x.e; d += 1) closedDays.add(d);
  const exams = v.items.filter((x) => x.kind === 'exam');
  const events = v.items.filter((x) => x.kind === 'event');
  const pays = v.items.filter((x) => x.kind === 'pay');
  const cell = (kind: NlKind, value: string, summary: string, extra = '') =>
    h('div', { class: `post-nl-glance__i${extra}` }, h('dt', {}, tag(kind)), h('dd', {}, h('strong', {}, value), summary ? [' ', h('span', {}, summary)] : null));
  return [
    h('h2', { class: 'sr-only' }, '이번 달 한눈에'),
    h(
      'dl',
      { class: 'post-nl-glance' },
      cell('closed', `${closedDays.size}일`, brief(closed.map((x) => `${L.range(x.s, x.e)} ${x.title}`)), ' post-nl-glance__i--closed'),
      cell('exam', `${exams.length}건`, brief(exams.map((x) => x.title))),
      cell('event', `${events.length}건`, brief(events.map((x) => x.title))),
      // 납부 = 수강료 납부 칸 1건 + 납부 종류 일정 n건(목록 항목과 같은 수). 하나면 시안처럼 날짜, 여럿이면 건수
      pays.length === 1
        ? cell('pay', pays[0].s === pays[0].e ? `${pays[0].s}일` : `${pays[0].s}–${pays[0].e}일`, pays[0].title)
        : pays.length > 1
          ? cell('pay', `${pays.length}건`, brief(pays.map((x) => `${L.range(x.s, x.e)} ${x.title}`)))
          : null,
    ),
  ];
}

/** 달력 행(주): 일요일 시작, 그 달의 주 수만큼(4~6줄). 칸 = 날(1~31) 또는 null(이번 달 아님) */
export function calendarRows(v: Pick<NewsletterView, 'firstDow' | 'last'>): (number | null)[][] {
  const cells: (number | null)[] = [...Array<null>(v.firstDow).fill(null), ...Array.from({ length: v.last }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const out: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) out.push(cells.slice(i, i + 7));
  return out;
}

function calendar(v: NewsletterView): NlNode {
  const head = h('thead', {}, h('tr', {}, h('th', { class: 'post-nl-cal__wkcol' }), ...[...DOW].map((d) => h('th', {}, d))));
  const body = calendarRows(v).map((days) => {
    const inRow = days.filter((d): d is number => d !== null);
    const wks = v.weeks.filter((w) => inRow.includes(w.s));
    const wkCell = h(
      'th',
      { class: 'post-nl-cal__wk' },
      wks.map((w) => h('span', { class: `post-nl-wk${w.n % 2 === 0 ? ' post-nl-wk--even' : ''}` }, String(w.n), h('small', {}, '주차'))),
    );
    const tds = days.map((d, i) => {
      if (d === null) return h('td', { class: 'post-nl-day post-nl-day--out' });
      const on = v.items.filter((x) => d >= x.s && d <= x.e);
      const cls = ['post-nl-day'];
      if (i === 0) cls.push('post-nl-day--sun');
      if (on.some((x) => x.kind === 'closed')) cls.push('post-nl-day--closed');
      // 납부 막대: 수강료 납부 칸 기간 + 납부 종류 일정 날. 날마다 한 칸이라 둘이 겹쳐도 막대는 하나
      if (on.some((x) => x.kind === 'pay')) cls.push('post-nl-day--pay');
      // 표시는 종류마다 하나(납부는 칸 아래 막대로 보인다)
      const kinds = NL_KIND_ORDER.filter((k) => k !== 'pay' && on.some((x) => x.kind === k));
      return h(
        'td',
        { class: cls.join(' ') },
        h('span', { class: 'post-nl-day__n' }, String(d)),
        kinds.length ? h('span', { class: 'post-nl-day__marks' }, kinds.map(mark)) : null,
      );
    });
    return h('tr', {}, wkCell, ...tds);
  });
  return h('table', { class: 'post-nl-cal' }, head, h('tbody', {}, body));
}

function legend(): NlNode {
  return h('ul', { class: 'post-nl-legend' }, NL_KIND_ORDER.map((k) => h('li', {}, tag(k))));
}

function agItem(v: NewsletterView, x: Item): NlNode {
  const L = labels(v);
  const dd = x.s === x.e ? `${x.s}` : `${x.s}–${x.e}`;
  const dw = x.s === x.e ? L.w(x.s) : `${L.w(x.s)}–${L.w(x.e)}`;
  return h(
    'li',
    { class: 'post-nl-ag' },
    h(
      'p',
      { class: 'post-nl-ag__date' },
      h('span', { class: 'sr-only' }, L.range(x.s, x.e)),
      h('span', { 'aria-hidden': 'true' }, dd),
      h('small', { 'aria-hidden': 'true' }, dw),
    ),
    h('div', { class: 'post-nl-ag__body' }, tag(x.kind), h('p', { class: 'post-nl-ag__t' }, x.title), x.note ? h('p', { class: 'post-nl-ag__d' }, x.note) : null),
  );
}

/**
 * 주차별 묶음: 운영실이 정한 주차는 늘 보이고(일정이 없으면 시안의 "따로 있는 일정이 없습니다…"),
 * 어느 주차에도 들지 않는 날은 "주차 밖" 묶음 — 일정이 있을 때만 보인다(일요일 하루하루가 빈 묶음이 되지 않게).
 * 일정은 시작일이 든 묶음에 한 번만 놓인다.
 */
function grouped(v: NewsletterView): NlNode[] {
  const L = labels(v);
  const segs: { wk: number | null; lo: number; hi: number }[] = [];
  let d = 1;
  for (const w of [...v.weeks].sort((a, b) => a.s - b.s)) {
    if (w.s > d) segs.push({ wk: null, lo: d, hi: w.s - 1 });
    segs.push({ wk: w.n, lo: w.s, hi: w.e });
    d = w.e + 1;
  }
  if (d <= v.last) segs.push({ wk: null, lo: d, hi: v.last });
  const shown = segs
    .map((sg) => ({ ...sg, items: v.items.filter((x) => x.s >= sg.lo && x.s <= sg.hi) }))
    .filter((sg) => sg.wk !== null || sg.items.length);
  const list = shown.length ? shown : [{ wk: null, lo: 1, hi: v.last, items: [] as Item[] }];
  return list.map((sg) => {
    const ongoing = v.items.some((x) => x.s < sg.lo && x.e >= sg.lo);
    return h(
      'div',
      { class: 'post-nl-grp' },
      h(
        'h3',
        { class: 'post-nl-grp__t' },
        // 주차를 하나도 정하지 않은 달은 "주차 밖"이라 할 주차가 없다 — 날짜만
        v.weeks.length ? h('span', { class: `post-nl-grp__wk${sg.wk === null ? ' post-nl-grp__wk--none' : ''}` }, sg.wk === null ? '주차 밖' : `${sg.wk}주차`) : null,
        // 낱말 사이 빈칸: 화면 읽기 도구 · 글자 복사에서 "1주차5월"처럼 붙지 않게(flex 라 화면 모양은 같다)
        v.weeks.length ? ' ' : null,
        h('span', { class: 'post-nl-grp__range' }, L.range(sg.lo, sg.hi)),
      ),
      sg.items.length
        ? h('ol', { class: 'post-nl-agenda' }, sg.items.map((x) => agItem(v, x)))
        : // 앞에서 이어지는 일정이 걸쳐 있으면 "정상 수업합니다"를 붙이지 않는다
          h('p', { class: 'post-nl-grp__none' }, ongoing ? '따로 있는 일정이 없습니다.' : '따로 있는 일정이 없습니다. 정상 수업합니다.'),
    );
  });
}

const inl = (s: string): Inline[] => (s ? [{ t: 'text', v: s }] : []);

function cards(data: NewsletterData, v: NewsletterView, centerName: string | null): NlNode | null {
  if (!data.cards.length) return null;
  return h(
    'div',
    { class: 'post-nl-news' },
    h('h2', { class: 'post-nl-h' }, centerName ? [h('small', {}, centerName), ' '] : null, `${v.m}월 소식`),
    h(
      'ol',
      { class: 'post-nl-cards' },
      data.cards.map((c, i) => {
        const when = [c.period, c.target].filter(Boolean).join(' · ');
        const lines = c.desc.split(/\r?\n/);
        return h(
          'li',
          { class: 'post-nl-card' },
          h('p', { class: 'post-nl-card__no' }, `소식 ${pad2(i + 1)}`),
          h('h3', { class: 'post-nl-card__t' }, c.title),
          when ? h('p', { class: 'post-nl-card__when' }, when) : null,
          c.desc ? h('p', { class: 'post-nl-card__d' }, lines.flatMap((l, j) => (j ? [h('br', {}), l] : [l]))) : null,
          c.table ? { table: { t: 'table' as const, head: c.table.head.map(inl), rows: c.table.rows.map((r) => r.map(inl)) } } : null,
        );
      }),
    ),
  );
}

/** 검증된 소식지 자료 → 마크업 나무 하나(<div class="post-nl">). 시안 nl-b 순서: 한눈에 → 달력·범례 | 주차별 일정 → 소식 카드 */
export function newsletterNode(data: NewsletterData, centerName: string | null = null): NlNode {
  const v = newsletterView(data);
  return h(
    'div',
    { class: 'post-nl' },
    glance(v),
    h(
      'div',
      { class: 'post-nl-grid' },
      // 달력 · 범례: 보는 사람용. 같은 내용이 옆 목록에 날짜 · 종류 글자로 모두 있어 화면 읽기 도구에는 숨긴다.
      h('div', { class: 'post-nl-side', 'aria-hidden': 'true' }, calendar(v), legend()),
      h('div', { class: 'post-nl-list' }, h('h2', { class: 'post-nl-h post-nl-h--first' }, ...(v.weeks.length ? [h('small', {}, '주차별로 묶은'), ' '] : []), `${v.m}월 일정`), grouped(v)),
    ),
    cards(data, v, centerName),
  );
}
