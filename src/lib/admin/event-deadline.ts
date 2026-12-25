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
 * 값이 둘 이상("1월 14일 또는 15일" 포함)이거나 행사 날짜보다 늦거나 이미 지났거나 없는 날짜(2월 30일)면 넣지 않고 까닭을 돌려준다(지어내지 않는다).
 * 둘 이상 · 지난 날은 화면이 칸 아래에서 그 날짜로 되묻는다(offers).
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
  /** 넣지 않은 까닭: 값이 둘 이상 · 행사 날짜보다 늦음 · 이미 지남 · 날짜로 읽지 못함 */
  problem: '' | 'conflict' | 'late' | 'past' | 'unread';
  /** 되물을 날짜(YYYY-MM-DD): 자료에 적힌 것만. 사람이 눌러야 칸에 들어간다 */
  offers: string[];
}

export const DEADLINE_TEXT = {
  filled: (quote: string) => `자료의 "${quote}"에서 신청 마감을 넣었습니다. 맞는지 보세요.`,
  timed: '마감 시각은 칸이 없습니다. 넣은 날 23:59(행사 당일이면 시작 시각)까지 신청을 받습니다.',
  conflict: (quote: string) => `신청 마감: 자료에 날짜가 둘 이상(${quote}) 있어 비워 두었습니다. 맞는 날을 [신청 마감] 칸에 넣으세요.`,
  late: (quote: string) => `신청 마감: 자료의 날짜(${quote})가 행사 날짜보다 늦어 비워 두었습니다. [신청 마감] 칸에 직접 넣으세요.`,
  past: (_quote: string, day = '') => `자료의 신청 마감 ${day ? `${dayText(day)}은` : '날짜는'} 이미 지났습니다. 그대로 쓸까요? 지금은 비워 두었습니다.`,
  unread: (quote: string) => `신청 마감: 자료에 적힌 날짜(${quote})를 읽지 못해 비워 두었습니다. [신청 마감] 칸에 직접 넣으세요.`,
  /** 되묻기 단추: 지난 날 하나면 [그대로 쓰기], 여럿이면 날짜마다 */
  use: (day: string, today: string, many: boolean) => (many ? `${dayText(day)}${day < today ? '(지난 날)' : ''}` : '그대로 쓰기'),
  /** 요약(미리보기 · 총괄 확인 화면)에서 빈 칸을 넣은 값처럼 보이지 않게 */
  empty: (at: string) => `정하지 않음(시작 시각까지 받음${at ? ` — ${at}` : ''})`,
  /** 행사 날짜를 바꿨을 때(staleDeadline) — 알리기만 한다 */
  check: (why: 'old' | 'late', apply: string) =>
    `신청 마감도 확인해 주세요. 지금 신청 마감은 ${dayText(apply)}${why === 'late' ? '로, 행사 날짜보다 늦습니다' : '이고, 행사 날짜를 바꾸기 전에 정한 날입니다'}. 아래 [더 넣기]의 [신청 마감] 칸에서 고칩니다.`,
  checked: '확인했습니다',
} as const;

/** 넣지 않은 까닭 한 줄 */
export const problemText = (d: Deadline): string => (d.problem ? DEADLINE_TEXT[d.problem](d.quote, d.offers[0]) : '');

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
  /** "또는 15일"처럼 이어 적힌 다른 날짜 */
  alts: { date: string; yearless: boolean }[];
  /** 이어 적힌 날짜 가운데 없는 날짜가 있음("1월 14일 또는 2월 30일") */
  bad?: boolean;
  yearless: boolean;
  timed: boolean;
}

// 줄을 넘어가지 않게 빈칸은 \s 가 아니라 [^\S\n]
const TIME = String.raw`(?:(?:오전|오후|낮|밤|저녁)?[^\S\n]*\d{1,2}[^\S\n]*(?:시|:[^\S\n]*\d{2})[^\S\n]*(?:반|\d{1,2}[^\S\n]*분)?)?`;
const DAY_TAIL = String.raw`[^\S\n]*(?:\([^)\n]{1,4}\))?[^\S\n]*${TIME}[^\S\n]*`;
const DAY_TOKEN = String.raw`(?:(?:(?<y>\d{4})[^\S\n]*(?:년|[./-])[^\S\n]*)?(?<m>\d{1,2})[^\S\n]*(?:월|[./-])[^\S\n]*(?<d>\d{1,2})(?!\d)(?:[^\S\n]*일)?|(?<only>\d{1,2})[^\S\n]*일)`;
/** 날짜 뒤에 다른 날짜가 이어짐: "또는 15일" · "이나 1월 15일" · "/ 15일"(기호는 뒤에 다른 말이 없을 때만 — "1월 14일, 20일 행사"는 아니다) */
const ALT = new RegExp(`^${DAY_TAIL}(?:까지\\s*)?(?:(?:(?:또는|혹은|아니면|이나|나|과|와|및|or)|[,/·]?[^\\S\\n]*\\d{1,2}[^\\S\\n]*차[^\\S\\n]*[:：(]?)[^\\S\\n]*${DAY_TOKEN}|[,/·]\\s*(?=\\d{1,2}\\s*(?:일|월\\s*\\d{1,2}\\s*일)${DAY_TAIL}(?:까지|마감|$|\\n))${DAY_TOKEN.replace(/\?<(\w+)>/g, '?<$1$1>')})`, 'u');
/** 이름표 뒤가 날짜 꼴인데 읽지 못한 것: 2월 30일 · 13월 4일 · '27.2.14 */
const DATE_LIKE = /^['’]?(?:\d{1,4}\s*(?:년\s*)?(?:월|[./-])?\s*\d{1,2}\s*(?:월|일|[./-])\s*(?:\d{1,2}\s*일?)?|\d{1,2}\s*[./]\s*\d{1,2})(?!\d|\s*(?:명|주|시|개|분|층|호|팀))/u;
/** "까지 신청" 바로 앞의 읽지 못한 날짜: "2월 30일까지 신청" */
const DATE_LIKE_END = new RegExp(`(?<!\\d)['’]?(?:\\d{1,4}\\s*년\\s*)?\\d{1,2}\\s*(?:월\\s*\\d{1,2}\\s*일|[./]\\s*\\d{1,2})${DAY_TAIL}$`, 'u');
/** 한 달 안의 두 날: "1월 14~15일" */
const DAY_SPAN = /^(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*[~∼〜–-]\s*(\d{1,2})\s*일/u;
/** 차수: "1차 1월 10일, 2차 1월 14일" */
const ROUND = /^\s*(?:은|는)?[\s:：|)\]*\-–—·]*\d{1,2}\s*차\s*[:：(]?\s*$/u;

const pad = (v: number): string => String(v).padStart(2, '0');

/** first 날짜 뒤(text 의 at 자리부터)에 이어 적힌 다른 날짜들과 그 끝 자리 */
function altsAfter(text: string, at: number, first: string, yearless: boolean): { alts: Span['alts']; end: number; bad: boolean } {
  const alts: Span['alts'] = [];
  let end = at;
  let prev = first;
  let bad = false;
  for (let m = ALT.exec(text.slice(end)); m && alts.length < 5; m = ALT.exec(text.slice(end))) {
    const g = m.groups ?? {};
    const year = g.y ?? g.yy;
    const month = Number(g.m ?? g.mm ?? prev.slice(5, 7));
    const day = Number(g.d ?? g.dd ?? g.only ?? g.onlyonly);
    let y = Number(year ?? prev.slice(0, 4));
    if (!year && `${pad(month)}-${pad(day)}` < prev.slice(5) && (g.m ?? g.mm)) y += 1;
    end += m[0].length;
    if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(y, month, 0)).getUTCDate()) {
      bad = true;
      break;
    }
    prev = `${y}-${pad(month)}-${pad(day)}`;
    alts.push({ date: prev, yearless: !year && yearless });
  }
  // 마지막 날짜의 요일 · 시각까지 한 조각으로(남은 시각을 행사 시각으로 읽지 않게)
  if (alts.length || bad) end += new RegExp(`^${DAY_TAIL}(?:까지)?`, 'u').exec(text.slice(end))?.[0].trimEnd().length ?? 0;
  return { alts, end, bad };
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
    const lead = /^\s*(?:은|는)?[\s:：|)\]*\-–—·]*/u.exec(seg)?.[0].length ?? 0;
    const span = DAY_SPAN.exec(seg.slice(lead));
    if (span) {
      // "신청 기간: 1월 14~15일"은 끝나는 날, "신청 마감: 1월 14~15일"은 어느 날인지 되묻는다
      const one = readMemo(`${span[1] ? `${span[1]}년 ` : ''}${span[2]}월 ${span[3]}일`, { base }).dates[0];
      const last = readMemo(`${span[1] ? `${span[1]}년 ` : ''}${span[2]}월 ${span[4]}일`, { base }).dates[0];
      const end = from + lead + span[0].length;
      const yearless = !span[1];
      if (one && last) add({ start: m.index, end, quote: text.slice(m.index, end).replace(/\s+/g, ' ').trim(), date: m.groups?.open ? last.value.start : one.value.start, alts: m.groups?.open ? [] : [{ date: last.value.start, yearless }], yearless, timed: false });
      continue;
    }
    if (!d || !(GAP.test(seg.slice(0, d.start)) || (m.groups?.end && ROUND.test(seg.slice(0, d.start))))) {
      // 마감 이름표 바로 뒤가 날짜 꼴인데 읽지 못함(없는 날짜 · 두 자리 연도): 말없이 비우지 않는다
      const like = m.groups?.end ? DATE_LIKE.exec(seg.slice(lead)) : null;
      if (like) {
        const end = from + lead + like[0].length;
        add({ start: m.index, end, quote: text.slice(m.index, end).replace(/\s+/g, ' ').trim(), date: '', alts: [], yearless: false, timed: false });
      }
      continue;
    }
    const tail = seg.slice(d.end);
    // 날짜 뒤 요일 · 시각을 지나 "까지"가 이어지나
    const until = /^\s*(?:\([^)\n]{1,4}\))?[^가-힣\n]{0,8}(?:(?:오전|오후|낮|밤|저녁)?\s*\d{1,2}\s*(?:시|:\s*\d{2})\s*(?:반|\d{1,2}\s*분)?)?\s*까지/u.exec(tail);
    const date = d.value.end || d.value.start;
    const more = altsAfter(text, from + d.end, date, d.guess.includes('year'));
    const untilMore = (more.alts.length > 0 || more.bad) && /까지$/.test(text.slice(0, more.end));
    if (m.groups?.open && !d.value.end && !until && !untilMore) continue;
    // "마감: 1월 4일부터"는 끝나는 날이 아니다
    if (!d.value.end && /^\s*(?:\([^)\n]{1,4}\))?\s*부터/u.test(tail)) continue;
    const t = read.times[0];
    const end = from + Math.max(d.end, until ? d.end + until[0].length : 0, t && t.start - d.end < 8 ? t.end : 0, more.alts.length || more.bad ? more.end - from : 0);
    add({ start: m.index, end, quote: text.slice(m.index, end).replace(/\s+/g, ' ').trim(), date, alts: more.alts, bad: more.bad, yearless: d.guess.includes('year'), timed: Boolean(t && t.start - d.end < 8) });
  }
  for (const m of text.matchAll(UNTIL_BEFORE)) {
    const lineFrom = Math.max(...['\n', ',', ';'].map((c) => text.lastIndexOf(c, m.index))) + 1;
    const seg = text.slice(lineFrom, m.index);
    const read = readMemo(seg, { base });
    const onlyTime = new RegExp(`^${DAY_TAIL}$`, 'u');
    // 날짜와 "까지" 사이에는 요일 · 시각만("1월 14일 또는 15일까지 신청"은 두 날짜를 함께)
    const both = read.dates.map((x) => ({ x, more: altsAfter(seg, x.end, x.value.end || x.value.start, x.guess.includes('year')) })).find((v) => (v.more.alts.length || v.more.bad) && onlyTime.test(seg.slice(v.more.end)));
    const d = both?.x ?? read.dates[read.dates.length - 1];
    if (!d || (!both && !onlyTime.test(seg.slice(d.end)))) {
      const like = DATE_LIKE_END.exec(seg);
      if (like) add({ start: lineFrom + like.index, end: m.index + m[0].length, quote: text.slice(lineFrom + like.index, m.index + m[0].length).replace(/\s+/g, ' ').trim(), date: '', alts: [], yearless: false, timed: false });
      continue;
    }
    const end = m.index + m[0].length;
    add({ start: lineFrom + d.start, end, quote: text.slice(lineFrom + d.start, end).replace(/\s+/g, ' ').trim(), date: d.value.end || d.value.start, alts: both?.more.alts ?? [], bad: both?.more.bad, yearless: d.guess.includes('year'), timed: read.times.some((t) => t.start >= d.end) });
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

/** 신청 마감을 읽는다. base = 오늘(YYYY-MM-DD). eventDate(YYYY-MM-DD)를 알면 연도 없는 날짜를 그 행사에 맞춰 읽는다. 없으면 null */
export function readDeadline(text: string, base: string, eventDate = ''): Deadline | null {
  const near = (date: string, yearless: boolean) => (date && yearless && eventDate ? nearEvent(date, eventDate) : date);
  const all = spansOf(text, base);
  if (!all.length) return null;
  // 읽지 못한 줄은 읽은 줄이 하나도 없을 때만 말한다
  const found = all.some((s) => s.date) ? all.filter((s) => s.date) : all;
  const dates = [...new Set(found.flatMap((s) => [near(s.date, s.yearless), ...s.alts.map((a) => near(a.date, a.yearless))]))].filter(Boolean);
  const quote = [...new Set(found.map((s) => s.quote))].join(' · ');
  const out: Deadline = { value: '', quote, guess: [], timed: found.some((s) => s.timed), problem: '', offers: [] };
  if (!dates.length) return { ...out, problem: 'unread' };
  if (dates.length > 1 || found.some((s) => s.bad)) return { ...out, problem: 'conflict', offers: dates };
  if (eventDate && dates[0] > eventDate) return { ...out, problem: 'late' };
  if (dates[0] < base) return { ...out, problem: 'past', offers: dates };
  // 행사 날짜에 맞춘 연도는 짐작이 아니다. 행사 날짜를 모르면 메모 규칙 그대로(노란 칸)
  return { ...out, value: dates[0], quote: found[0].quote, guess: found.every((s) => s.yearless) && !eventDate ? ['year'] : [] };
}

/** 신청 마감 조각을 같은 길이의 빈칸으로 바꾼 글 — 마감 날짜 · 시각을 행사 일시로 읽지 않게(자리는 그대로) */
export function withoutDeadline(text: string, base: string): string {
  let out = text;
  for (const s of spansOf(text, base)) out = out.slice(0, s.start) + text.slice(s.start, s.end).replace(/[^\n]/g, ' ') + out.slice(s.end);
  return out;
}
