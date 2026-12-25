/**
 * 설명회 자료의 "신청 마감" 줄 읽기(AI 없음, 이 기기에서) — 하루 따라가기 2026-12-25.
 *
 * 앞서는 원문에 "신청 마감: 1월 14일"이 있어도 [신청 마감] 칸이 비어 방문자가 행사 시작까지 신청할 수 있었고,
 * 메모 채우기는 그 날짜를 행사 날짜와 "서로 다른 값"으로 보아 일시 칸까지 비웠다.
 *
 * 읽는 꼴(이름표 바로 뒤에 날짜가 있을 때만)
 *   - "신청 마감: 1월 14일" · "접수 마감일은 1/14" · "신청 기한 2027. 1. 14." · "마감: 1월 14일"
 *   - "신청 기간: 1월 4일 ~ 1월 14일" · "접수 1월 14일까지" · "1월 14일(목)까지 신청" — 끝나는 날이 적힌 것만
 * 읽지 않는 꼴: 날짜 없음("선착순 마감") · 시작만("1월 4일부터") · "마감 후 1월 20일에 안내"처럼 이름표와 날짜 사이에 다른 말.
 * 값이 둘 이상이거나 행사 날짜보다 늦으면 넣지 않고 까닭을 돌려준다(지어내지 않는다).
 * memo-parse.ts 는 서버 함수에 복사본(memo-rules.ts)이 있어 고치지 않고 따로 둔다.
 */
import { readMemo, type GuessKind } from './memo-parse.ts';

export interface Deadline {
  /** YYYY-MM-DD. 넣을 수 없으면 '' */
  value: string;
  /** 원문 조각(여럿이면 " · ") */
  quote: string;
  guess: GuessKind[];
  /** 마감 시각도 적혀 있음(칸은 날짜만 — 화면이 알린다) */
  timed: boolean;
  /** 넣지 않은 까닭: 값이 둘 이상 · 행사 날짜보다 늦음 */
  problem: '' | 'conflict' | 'late';
}

export const DEADLINE_TEXT = {
  filled: (quote: string) => `자료의 "${quote}"에서 신청 마감을 넣었습니다. 맞는지 보세요.`,
  timed: '마감 시각은 칸이 없습니다. 넣은 날 23:59(행사 당일이면 시작 시각)까지 신청을 받습니다.',
  conflict: (quote: string) => `신청 마감: 자료에 날짜가 둘 이상(${quote}) 있어 비워 두었습니다. [신청 마감] 칸에 직접 넣으세요.`,
  late: (quote: string) => `신청 마감: 자료의 날짜(${quote})가 행사 날짜보다 늦어 비워 두었습니다. [신청 마감] 칸에 직접 넣으세요.`,
  /** 요약(미리보기 · 총괄 확인 화면)에서 빈 칸을 넣은 값처럼 보이지 않게 */
  empty: (at: string) => `정하지 않음(시작 시각까지 받음${at ? ` — ${at}` : ''})`,
  /** 행사 날짜를 바꿨을 때(staleDeadline) — 알리기만 한다 */
  check: (why: 'old' | 'late', apply: string) =>
    `신청 마감도 확인해 주세요. 지금 신청 마감은 ${dayText(apply)}${why === 'late' ? '로, 행사 날짜보다 늦습니다' : '이고, 행사 날짜를 바꾸기 전에 정한 날입니다'}. 아래 [더 넣기]의 [신청 마감] 칸에서 고칩니다.`,
  checked: '확인했습니다',
} as const;

/** 2027-01-14 → 2027년 1월 14일 */
function dayText(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** 신청 마감을 마지막으로 맞춰 본 행사 날짜 · 그때의 마감. ok: 늦은 줄 알고도 [확인했습니다]를 누른 행사 날짜 */
export interface DeadlineSeen {
  day: string;
  apply: string;
  ok?: string;
}

/**
 * 행사 날짜(day)가 바뀐 뒤 신청 마감(apply)을 다시 봐야 하나: 'late' 새 날짜보다 뒤 · 'old' 옛 날짜 기준 그대로 · '' 볼 것 없음.
 * 마감을 고치면 그때의 행사 날짜에 맞춘 것으로 보고 seen 을 고쳐 적는다. 날짜를 되돌리면 다시 '' 이다.
 */
export function staleDeadline(seen: DeadlineSeen, day: string, apply: string): '' | 'old' | 'late' {
  // 날짜를 지웠거나 연도를 치는 중(0002 · 0020 …)에는 말하지 않는다
  if (day < '2000' || (apply && apply < '2000')) return '';
  if (apply !== seen.apply || !seen.day) Object.assign(seen, { day, apply, ok: undefined });
  if (!apply) return '';
  if (apply > day) return seen.ok === day ? '' : 'late';
  return day === seen.day ? '' : 'old';
}

interface Span {
  start: number;
  end: number;
  quote: string;
  date: string;
  yearless: boolean;
  timed: boolean;
}

/** 마감 이름표: 뒤의 날짜가 곧 마감 */
const END_LABEL = String.raw`(?:(?:참가|참석|사전)\s*)?(?:신청|접수|예약|모집)\s*(?:마감\s*(?:일시|일자|일|날짜)?|기한)|(?<=^|[\n,;|•·*\-]\s*)마감\s*(?:일시|일자|일)?(?=\s*[:：|])`;
/** 신청 이름표: 끝나는 날(범위의 끝 · "까지")이 적혔을 때만 마감 */
const OPEN_LABEL = String.raw`(?:(?:참가|참석|사전)\s*)?(?:신청|접수|예약|모집)\s*(?:기간|일정)?`;
const LABEL = new RegExp(`(?<end>${END_LABEL})|(?<open>${OPEN_LABEL})`, 'gu');
/** 이름표와 날짜 사이에 와도 되는 글자 */
const GAP = /^\s*(?:은|는)?[\s:：|)\]*\-–—·]*$/u;
/** 앞에 날짜가 오는 꼴: "1월 14일(목) 18시까지 신청" */
const UNTIL_BEFORE = /까지\s*(?:온라인\s*|전화\s*|홈페이지\s*|사전\s*)?(?:신청|접수|예약)/gu;

/** 한 줄에서 마감 뒤 조각의 끝(줄 끝 · 쉼표 · 쌍반점) */
function segmentEnd(text: string, from: number): number {
  const m = /[\n,;]/.exec(text.slice(from));
  return m ? from + m.index : text.length;
}

function spansOf(text: string, base: string): Span[] {
  const out: Span[] = [];
  const add = (s: Span) => {
    if (!out.some((x) => s.start < x.end && x.start < s.end)) out.push(s);
  };
  for (const m of text.matchAll(LABEL)) {
    const from = m.index + m[0].length;
    const seg = text.slice(from, segmentEnd(text, from));
    const read = readMemo(seg, { base });
    const d = read.dates[0];
    if (!d || !GAP.test(seg.slice(0, d.start))) continue;
    const tail = seg.slice(d.end);
    // 날짜 뒤 요일 · 시각을 지나 "까지"가 이어지나
    const until = /^\s*(?:\([^)\n]{1,4}\))?[^가-힣\n]{0,8}(?:(?:오전|오후|낮|밤|저녁)?\s*\d{1,2}\s*(?:시|:\s*\d{2})\s*(?:반|\d{1,2}\s*분)?)?\s*까지/u.exec(tail);
    if (m.groups?.open && !d.value.end && !until) continue;
    // "마감: 1월 4일부터"는 끝나는 날이 아니다
    if (!d.value.end && /^\s*(?:\([^)\n]{1,4}\))?\s*부터/u.test(tail)) continue;
    const t = read.times[0];
    const end = Math.max(d.end, until ? d.end + until[0].length : 0, t && t.start - d.end < 8 ? t.end : 0);
    add({ start: m.index, end: from + end, quote: text.slice(m.index, from + end).replace(/\s+/g, ' ').trim(), date: d.value.end || d.value.start, yearless: d.guess.includes('year'), timed: Boolean(t && t.start - d.end < 8) });
  }
  for (const m of text.matchAll(UNTIL_BEFORE)) {
    const lineFrom = Math.max(...['\n', ',', ';'].map((c) => text.lastIndexOf(c, m.index))) + 1;
    const seg = text.slice(lineFrom, m.index);
    const read = readMemo(seg, { base });
    const d = read.dates[read.dates.length - 1];
    // 날짜와 "까지" 사이에는 요일 · 시각만
    if (!d || !/^\s*(?:\([^)\n]{1,4}\))?\s*(?:(?:오전|오후|낮|밤|저녁)?\s*\d{1,2}\s*(?:시|:\s*\d{2})\s*(?:반|\d{1,2}\s*분)?)?\s*$/u.test(seg.slice(d.end))) continue;
    const end = m.index + m[0].length;
    add({ start: lineFrom + d.start, end, quote: text.slice(lineFrom + d.start, end).replace(/\s+/g, ' ').trim(), date: d.value.end || d.value.start, yearless: d.guess.includes('year'), timed: read.times.some((t) => t.start >= d.end) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** 연도 없는 마감: 행사 날짜와 같거나 앞선 가장 가까운 날(행사 1월 · 마감 12월이면 앞 해) */
function nearEvent(date: string, eventDate: string): string {
  const md = date.slice(4);
  const same = `${eventDate.slice(0, 4)}${md}`;
  // 행사보다 조금 늦은 날(적은 이의 실수)을 한 해 앞으로 읽지 않는다 — 반년 넘게 뒤일 때만 앞 해
  const gap = (Date.parse(same) - Date.parse(eventDate)) / 86_400_000;
  return gap > 183 ? `${Number(eventDate.slice(0, 4)) - 1}${md}` : same;
}

/** 신청 마감을 읽는다. eventDate(YYYY-MM-DD)를 알면 연도 없는 날짜를 그 행사에 맞춰 읽는다. 없으면 null */
export function readDeadline(text: string, base: string, eventDate = ''): Deadline | null {
  const found = spansOf(text, base).map((s) => ({ ...s, date: s.yearless && eventDate ? nearEvent(s.date, eventDate) : s.date }));
  if (!found.length) return null;
  const dates = [...new Set(found.map((s) => s.date))];
  const quote = [...new Set(found.map((s) => s.quote))].join(' · ');
  const out: Deadline = { value: '', quote, guess: [], timed: found.some((s) => s.timed), problem: '' };
  if (dates.length > 1) return { ...out, problem: 'conflict' };
  if (eventDate && dates[0] > eventDate) return { ...out, problem: 'late' };
  // 행사 날짜에 맞춘 연도는 짐작이 아니다. 행사 날짜를 모르면 메모 규칙 그대로(노란 칸)
  return { ...out, value: dates[0], quote: found[0].quote, guess: found.every((s) => s.yearless) && !eventDate ? ['year'] : [] };
}

/** 신청 마감 조각을 같은 길이의 빈칸으로 바꾼 글 — 마감 날짜 · 시각을 행사 일시로 읽지 않게(자리는 그대로) */
export function withoutDeadline(text: string, base: string): string {
  let out = text;
  for (const s of spansOf(text, base)) out = out.slice(0, s.start) + text.slice(s.start, s.end).replace(/[^\n]/g, ' ') + out.slice(s.end);
  return out;
}
