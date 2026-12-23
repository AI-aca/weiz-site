/**
 * 메모 규칙 읽기(AI 없음) — 운영실이 "대충" 쓴 메모 글자에서 칸 값을 읽는다(계획서 1-4 · 1-10 W-A · 1-11 M1~M7).
 *
 * 읽는 것: 날짜 · 시간 · 학년 · 요일 · 과목 · 반 이름 · 장소 · 대상 · 정원 · 준비물("준비물:" · "준비물 …" · "… 지참" 글자 그대로).
 * 이름표 값(장소: · 대상: · 반 이름:)과 준비물은 뒤에 이어 적힌 날짜 · 시각 · 연락처 · 짝 없는 닫는 괄호에서 끝낸다.
 * 층 · 호 · 건물 이름 없는 방 이름("교실 변경") · 꾸밈 없는 "학부모"(인사말) · 학교 이름("과학고") · 다른 과목이 낀 반 이름은 읽지 않는다.
 * 읽지 않는 것: 연락처 · 전화번호 · 이메일 · 학생 이름(칸이 없다. 전화 · 이메일 숫자는 날짜 · 시간으로도 읽지 않게 먼저 막는다).
 * 날짜 값은 YYYY-MM-DD 로 두고, 화면에 보일 때는 dateText(= src/lib/tone.ts formatKoDate)로 적는다.
 * 지키는 것
 *  1. 값마다 메모 안 위치(start · end, 읽은 글 text 기준 UTF-16 번호)와 원문 조각 quote(= text.slice(start, end))를 붙인다.
 *  2. 메모에 없는 값은 만들지 않는다. 읽을 수 없거나 뜻이 둘 이상이면 비우고 unread(읽지 않은 곳 · 이유)에 남긴다.
 *  3. 메모에 없던 것을 채운 값은 "짐작"(guess)을 붙인다 — 연도 없는 날짜(year) · 오전/오후 없는 1~9시(pm) ·
 *     오후로 읽으면 끝이 시작보다 앞서 오전으로 읽음(am) · "쯤"(approx) · 여러 반 앞에 한 번 적힌 값(shared) · "예비 중1"(prep) ·
 *     적힌 요일과 날짜가 다름(weekday).
 *  4. 기준 날짜(base, YYYY-MM-DD)는 인자로 받는다(시험이 오늘 날짜에 흔들리지 않게). 연도 없는 날짜는 base 와 같거나 뒤인 가장 가까운 날.
 *  5. "다음 주 화요일" 같은 상대 날짜는 날짜로 바꾸지 않는다(unread).
 *  6. 전화번호 · 금액 · 방 번호("3층 302호") · 인원 같은 숫자는 날짜 · 시간으로 읽지 않는다.
 *
 * AI 가 돌려준 { value, quote } 맞대기: checkClaim — quote 가 메모에 글자 그대로 있는지(앞뒤 빈칸만 무시),
 * value 를 quote 에서 이 파일의 같은 함수로 다시 만들어 같은지. 다르면 그 칸은 쓰지 않는다(계획서 1-4 규칙 1 · 2).
 *
 * 화면 · DOM · 서버에 기대지 않는 순수 함수만 둔다(node --test 로 시험: src/lib/admin/__tests__/memo-parse.test.ts).
 */
import { AI_INPUT_LIMITS } from '../ai-guard.ts';
import { formatKoDate } from '../tone.ts';
import { DAYS, type ClassRow } from '../post-template.ts';
import type { NlKind } from '../post-newsletter.ts';
import { emailPattern, phonePattern } from '../privacy-patterns.ts';

// ── 모양 ─────────────────────────────────────────────

export type GuessKind = 'year' | 'pm' | 'am' | 'approx' | 'shared' | 'prep' | 'weekday' | 'kind' | 'title';

/** 짐작 표시 옆에 보일 쉬운 말 */
export const GUESS_TEXT: Readonly<Record<GuessKind, string>> = {
  year: '메모에 연도가 없어 오늘 뒤 가장 가까운 날로 읽었습니다.',
  pm: '메모에 오전 · 오후가 없어 오후로 읽었습니다.',
  am: '오후로 읽으면 끝 시간이 시작보다 앞서 오전으로 읽었습니다.',
  approx: '"쯤" 처럼 어림해 적은 값입니다.',
  shared: '여러 반 앞에 한 번 적힌 값이라 이 반에도 넣었습니다.',
  prep: '"예비" 학년입니다. 수업할 때의 학년이 맞는지 확인하세요.',
  weekday: '메모에 적힌 요일과 날짜의 요일이 다릅니다.',
  kind: '한 줄에 종류 낱말이 여럿이거나 "아님" 같은 말이 있어 종류를 짐작했습니다.',
  title: '메모 한 줄에서 날짜 · 시각 · 장소 같은 값을 빼고 행사 이름만 남겨 제목으로 넣었습니다.',
};

/** 읽지 않은 곳의 이유(화면에 그대로 보인다) */
export const UNREAD_TEXT = {
  relative: '"다음 주 화요일" 같은 말은 날짜로 바꾸지 않습니다. 3월 2일처럼 적어 주세요.',
  noDay: '날(일)이 없어 날짜로 읽지 않았습니다.',
  badDate: '없는 날짜입니다.',
  badTime: '끝 시간이 시작 시간보다 앞서 끝 시간을 읽지 않았습니다.',
  noLevel: '초 · 중 · 고가 없어 학년으로 읽지 않았습니다.',
  badGrade: '없는 학년이거나 학년 순서가 맞지 않습니다.',
  gapGrade: '떨어진 학년(예: 중1, 중3)은 한 칸에 넣을 수 없습니다. 반을 나눠 적어 주세요.',
  otherSubject: '우리 센터 과목(수학 · 과학)이 아닙니다.',
  longName: '반 이름이 40자를 넘어 읽지 않았습니다.',
  noDate: '날짜가 없어 일정으로 읽지 않았습니다.',
  notClass: '과목 · 학년 · 요일 · 시간 가운데 둘 이상이 없어 반으로 넣지 않았습니다.',
} as const;
export type UnreadReason = keyof typeof UNREAD_TEXT;

/** 메모 상태 안내 */
export const MEMO_TEXT = {
  empty: '메모가 비어 있습니다. 반 정보나 일정을 적어 주세요.',
  nothing: '메모에서 읽을 수 있는 날짜 · 시간 · 학년 · 요일 · 과목을 찾지 못했습니다. 칸에 직접 넣어 주세요.',
  cut: (n: number) => `메모가 길어 뒤의 ${n}자는 읽지 않았습니다.`,
} as const;

/** 읽은 값 하나: 값 + 메모 안 위치 + 원문 조각 + 짐작 */
export interface Found<V> {
  value: V;
  start: number;
  end: number;
  /** text.slice(start, end) 그대로 */
  quote: string;
  guess: GuessKind[];
}

export interface Unread {
  start: number;
  end: number;
  quote: string;
  reason: UnreadReason;
}

/** 날짜 · 시간 값: 범위가 아니면 end 는 '' */
export interface RangeValue {
  start: string;
  end: string;
}

export type Subject = '수학' | '과학';

export interface MemoRead {
  /** 읽은 글(NFC, 상한까지). 위치 · quote 는 이 글 기준 */
  text: string;
  status: 'empty' | 'nothing' | 'read';
  /** 상한을 넘어 읽지 않은 글자 수(UTF-16) */
  cut: number;
  dates: Found<RangeValue>[];
  times: Found<RangeValue>[];
  grades: Found<string>[];
  days: Found<string[]>[];
  subjects: Found<Subject>[];
  names: Found<string>[];
  places: Found<string>[];
  targets: Found<string>[];
  capacities: Found<string>[];
  /** "준비물:" 뒤 글자 그대로(줄 끝까지) */
  supplies: Found<string>[];
  unread: Unread[];
}

export interface ReadOptions {
  /** 기준 날짜 YYYY-MM-DD(연도 없는 날짜를 이 날 이후로 읽는다) */
  base: string;
  /** 읽을 글자 상한(UTF-16). 기본은 AI 메모 상한과 같다 */
  limit?: number;
}

// ── 글자 도움 ─────────────────────────────────────────

const isH = (c: string | undefined) => c !== undefined && c >= '가' && c <= '힣';
const isD = (c: string | undefined) => c !== undefined && c >= '0' && c <= '9';
const isL = (c: string | undefined) => c !== undefined && /[A-Za-z]/.test(c);
const startsAny = (t: string, i: number, list: readonly string[]) => list.some((w) => t.startsWith(w, i));
const skipSp = (t: string, i: number) => {
  while (t[i] === ' ' || t[i] === '\t') i++;
  return i;
};
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 읽기용 그림자 글: 전각 숫자 · 기호(０-９ ～ ：)를 반각으로, 여러 물결 · 줄표를 ~ · - 로 — 길이(UTF-16)는 그대로라
 * 그림자에서 찾은 위치가 원래 글 위치와 같다.
 */
export function shadowOf(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xff01 && c <= 0xff5e) out += String.fromCharCode(c - 0xfee0);
    else if (c === 0x301c || c === 0x223c || c === 0x02dc) out += '~';
    else if ((c >= 0x2010 && c <= 0x2015) || c === 0x2212) out += '-';
    else if (c === 0x3000 || c === 0xa0) out += ' ';
    else if (c === 0x2027 || c === 0x30fb || c === 0xff65 || c === 0x2022 || c === 0x318d || c === 0x2219) out += '·';
    else out += s[i];
  }
  return out;
}

class Claims {
  private spans: [number, number][] = [];
  free(s: number, e: number): boolean {
    return this.spans.every(([a, b]) => e <= a || s >= b);
  }
  add(s: number, e: number) {
    this.spans.push([s, e]);
  }
}

function found<V>(text: string, start: number, end: number, value: V, guess: GuessKind[] = []): Found<V> {
  return { value, start, end, quote: text.slice(start, end), guess: [...new Set(guess)] };
}

// ── 날짜 ─────────────────────────────────────────────

const DOW = ['일', '월', '화', '수', '목', '금', '토'];

function validYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const isoOf = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const dowOf = (iso: string) => DOW[new Date(`${iso}T00:00:00Z`).getUTCDay()];

function parseBase(base: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(base);
  if (!m || !validYmd(+m[1], +m[2], +m[3])) throw new Error(`memo-parse: 기준 날짜(base)가 YYYY-MM-DD 가 아닙니다: "${base}"`);
  return [+m[1], +m[2], +m[3]];
}

/** 연도 없는 날짜 → base 와 같거나 뒤인 가장 가까운 날(2/29 는 다음 윤년). 없는 달 · 날이면 null */
function nearest(m: number, d: number, base: string): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const [by] = parseBase(base);
  for (let y = by; y <= by + 8; y++) {
    if (!validYmd(y, m, d)) continue;
    const iso = isoOf(y, m, d);
    if (iso >= base) return iso;
  }
  return null;
}

/** 날짜 뒤에 붙어 숫자를 날짜가 아닌 다른 것으로 만드는 말(3.5점 · 1/2 할인 · 3/2명) */
const NOT_DATE_TAIL = ['점', '배', '명', '개', '원', '만', '천', '억', '회', '번', '등', '위', '층', '호', '시간', '분', '초', '%', '인', '차', '학년', '살', '세', '권', '쪽', '장', '할인', '이상', '이하', '정도', '대', '평', '킬로', '미터', '리터', 'kg', 'km', 'cm', 'mm', 'g', 'L'];
/**
 * 날짜 뒤 꼬리가 단위인가(NOT_DATE_TAIL · 띄어 쓴 꼬리 목록). "원"은 금액일 때만 — 뒤에 한글이 붙으면 다른 낱말이다
 * ("3/2~3/6 원서 접수" · "원장" · "원생" · "원내" — PR 326 채점 감점 −3: 범위 끝 "3/6" 을 "6원"으로 읽어 끝 날짜가 비었다).
 * 금액으로 보는 꼴: "원" 뒤가 글 끝 · 한글 아님 · 조사(이 · 을 · 은 · 도 · 만 · 씩 · 에 · 까지 · 부터 · 짜리 · 입니다 · 이고 · 이며 · 으로 · 과 · 의) 뒤 한글 없음.
 */
const WON_AMOUNT = /^원(?:$|[^가-힣]|어치|정도|(?:이|을|은|도|만|씩|에|까지|부터|짜리|입니다|이고|이며|으로|과|의)(?![가-힣]))/;
const unitTailAt = (t: string, i: number, list: readonly string[]) => list.some((w) => t.startsWith(w, i) && (w !== '원' || WON_AMOUNT.test(t.slice(i, i + 8))));
/** "3.5" 가 점수 · 평균 같은 소수인 앞말 */
const DECIMAL_LEAD = /(평균|평점|점수|성적|등급|내신|버전|ver|v|비율|배율|시력|키|몸무게)\s*$/i;
const APPROX = ['쯤', '경', '즈음', '무렵', '께'];

interface DateHit {
  s: number;
  e: number;
  y: number | null;
  m: number;
  d: number;
}

/** i 에서 날짜 하나(연도 있음 · M월 D일 · M/D · M.D). allowDayOnly 면 "5일" 도(범위 끝) */
function dateAt(t: string, i: number, loose: boolean, allowDayOnly = false): DateHit | null {
  if (isD(t[i - 1])) return null;
  let r: RegExpExecArray | null;
  const ymdK = /(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/y;
  ymdK.lastIndex = i;
  if ((r = ymdK.exec(t))) return { s: i, e: ymdK.lastIndex, y: +r[1], m: +r[2], d: +r[3] };
  const ymd = /(\d{4})\s*([-./])\s*(\d{1,2})\s*\2\s*(\d{1,2})(?!\d)\.?/y;
  ymd.lastIndex = i;
  if ((r = ymd.exec(t)) && +r[1] >= 2000 && +r[1] <= 2099) {
    let e = ymd.lastIndex;
    if (t[e - 1] === '.' && isD(t[e])) e--;
    return { s: i, e, y: +r[1], m: +r[3], d: +r[4] };
  }
  const md = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/y;
  md.lastIndex = i;
  if ((r = md.exec(t))) return { s: i, e: md.lastIndex, y: null, m: +r[1], d: +r[2] };
  const slash = /(\d{1,2})([/.])(\d{1,2})(?![\d/])/y;
  slash.lastIndex = i;
  if ((r = slash.exec(t))) {
    const prev = t[i - 1];
    if (prev === '.' || prev === '/' || prev === ':' || prev === ',' || isL(prev)) return null;
    let e = slash.lastIndex;
    if (r[2] === '.' && t[e] === '.') {
      if (isD(t[e + 1])) return null; // 1.2.3 같은 번호
      e++; // "3.2." 의 끝 점
    }
    if (!loose) {
      const tail = skipSp(t, e);
      if (unitTailAt(t, e, NOT_DATE_TAIL) || (tail > e && unitTailAt(t, tail, ['%', '점', '배', '명', '원', '할인', '이상', '이하']))) return null;
      if (r[2] === '.' && DECIMAL_LEAD.test(t.slice(Math.max(0, i - 8), i))) return null;
    }
    if (+r[1] < 1 || +r[1] > 12 || +r[3] < 1 || +r[3] > 31) return null;
    return { s: i, e, y: null, m: +r[1], d: +r[3] };
  }
  if (allowDayOnly) {
    const dOnly = /(\d{1,2})\s*일/y;
    dOnly.lastIndex = i;
    if ((r = dOnly.exec(t))) return { s: i, e: dOnly.lastIndex, y: null, m: 0, d: +r[1] };
  }
  return null;
}

/** 날짜 뒤 "(화)" · " 화요일" 을 먹는다 → [끝, 요일 글자 | null] */
function weekdayTail(t: string, e: number): [number, string | null] {
  const p = /\s?\(\s*([월화수목금토일])(?:요일)?\s*\)/y;
  p.lastIndex = e;
  let r = p.exec(t);
  if (r) return [p.lastIndex, r[1]];
  const w = /\s?([월화수목금토일])요일(?!\s*[,·/~\-]?\s*[월화수목금토일](?:요일)?(?![가-힣]))/y;
  w.lastIndex = e;
  r = w.exec(t);
  if (r && !isH(t[w.lastIndex])) return [w.lastIndex, r[1]];
  return [e, null];
}

function approxTail(t: string, e: number): [number, boolean] {
  const j = skipSp(t, e);
  for (const a of APPROX) {
    if (t.startsWith(a, j) && (a !== '께' || !isH(t[j + 1]))) return [j + a.length, true];
  }
  return [e, false];
}

const RELATIVE =
  /(?<![가-힣])(?:(?:다다음|다음|이번|지난|오는)\s*주말|(?:(?:다다음|다음|이번|지난|오는)\s*주|(?:담|차|내)주)(?:\s*(?:[월화수목금토일]요일|[월화수목금토일](?![가-힣])))?|(?:오는|이번|다음)\s*[월화수목금토일]요일|(?:다음|이번|지난|담)\s*달|내일|모레|글피|오늘|어제|그저께)/g;

function scanDates(text: string, t: string, claims: Claims, base: string, loose: boolean, unread: Unread[]): Found<RangeValue>[] {
  const out: Found<RangeValue>[] = [];
  for (let i = 0; i < t.length; i++) {
    if (!isD(t[i]) || !claims.free(i, i + 1)) continue;
    const hit = dateAt(t, i, loose);
    if (!hit || !claims.free(hit.s, hit.e)) continue;
    const guess: GuessKind[] = [];
    let iso: string | null;
    if (hit.y !== null) iso = validYmd(hit.y, hit.m, hit.d) ? isoOf(hit.y, hit.m, hit.d) : null;
    else {
      iso = nearest(hit.m, hit.d, base);
      guess.push('year');
    }
    const [e0, wd] = weekdayTail(t, hit.e);
    let e = e0;
    if (!iso) {
      unread.push({ start: hit.s, end: e, quote: text.slice(hit.s, e), reason: 'badDate' });
      claims.add(hit.s, e);
      i = e - 1;
      continue;
    }
    if (wd && dowOf(iso) !== wd) guess.push('weekday');
    // 범위 끝: ~ · - 뒤 날짜(달 없으면 시작의 달)
    let endIso = '';
    const sep = /\s*(?:~|-|부터)\s*/y;
    sep.lastIndex = e;
    if (sep.exec(t)) {
      const j = sep.lastIndex;
      const h2 = dateAt(t, j, loose, true);
      if (h2 && claims.free(h2.s, h2.e)) {
        const [sy, sm] = [+iso.slice(0, 4), +iso.slice(5, 7)];
        const m2 = h2.m || sm;
        let y2 = h2.y ?? sy;
        if (h2.y === null && validYmd(y2, m2, h2.d) && isoOf(y2, m2, h2.d) < iso) y2++;
        if (validYmd(y2, m2, h2.d) && isoOf(y2, m2, h2.d) > iso) {
          endIso = isoOf(y2, m2, h2.d);
          const [e2a, wd2] = weekdayTail(t, h2.e);
          let e2 = e2a;
          if (wd2 && dowOf(endIso) !== wd2) guess.push('weekday');
          if (t.startsWith('까지', skipSp(t, e2))) e2 = skipSp(t, e2) + 2;
          e = e2;
        }
      }
    }
    const [ea, approx] = approxTail(t, e);
    if (approx) guess.push('approx');
    e = ea;
    out.push(found(text, hit.s, e, { start: iso, end: endIso }, guess));
    claims.add(hit.s, e);
    i = e - 1;
  }
  // 날이 없는 달("3월 개강", "3월 초"). 학년 숫자 뒤("중2 월, 수")는 달이 아니다. "과학고4월"처럼 낱말 끝 고는 학년이 아니다 — 요일을 먹지 않게
  for (const r of t.matchAll(/(?<![\d.:/])(?<!(?:(?<![가-힣])|예비)[초중고])(\d{1,2})\s*월(?:\s*(?:초순|중순|하순|초|중|말경|말)(?![가-힣]))?/g)) {
    const s = r.index;
    const e = s + r[0].length;
    // 낱말에 붙은 숫자 뒤 빈칸 + 월("화학2 월수" · "통합과학2 월수금")은 과목 이름 끝 숫자와 요일이다 — 달로 읽으면 "월"을 먹어 요일이 사라진다.
    // 빈칸 없이 붙은 "과학고4월" · 낱말과 떨어진 "2 월"은 그대로 달.
    if (/[가-힣]/.test(t[s - 1] ?? '') && /\s/.test(t.slice(s + r[1].length, t.indexOf('월', s)))) continue;
    if (+r[1] < 1 || +r[1] > 12 || !claims.free(s, e)) continue;
    unread.push({ start: s, end: e, quote: text.slice(s, e), reason: 'noDay' });
    claims.add(s, e);
  }
  return out;
}

// ── 시간 ─────────────────────────────────────────────

const PERIODS = ['오전', '오후', '아침', '저녁', '새벽', '밤', '낮'] as const;
type Period = (typeof PERIODS)[number];
/** "N시" 뒤에 와도 시각인 말("3시간" · "2시즌" 은 시각이 아니다) */
const SI_OK = ['반', '부터', '까지', '에', '엔', '쯤', '경', '정도', '분', '이후', '전', '후', '이', '가', '은', '는', '을', '를', '와', '과', '으로', '로', '수업', '개강', '시작', '종료', '마감', '끝', '오픈'];
const HALF_OK = ['부터', '까지', '에', '엔', '쯤', '경', '정도', '이후', '수업', '개강', '시작', '종료', '마감', '끝'];

interface Clock {
  s: number;
  e: number;
  h: number;
  m: number;
  form: 'colon' | 'si' | 'bare';
  /** 두 자리 0으로 시작(09:00) — 24시간 표기로 본다 */
  zero: boolean;
  period: Period | null;
}

function periodAt(t: string, i: number): [Period, number] | null {
  if (isH(t[i - 1])) return null;
  for (const p of PERIODS) {
    if (!t.startsWith(p, i)) continue;
    const j = skipSp(t, i + p.length);
    if (isD(t[j])) return [p, j];
  }
  return null;
}

function clockAt(t: string, i: number, allowPeriod: boolean): Clock | null {
  let period: Period | null = null;
  const s = i;
  if (allowPeriod) {
    const p = periodAt(t, i);
    if (p) [period, i] = p;
  }
  if (!isD(t[i]) || isD(t[i - 1]) || t[i - 1] === '.' || t[i - 1] === ':' || t[i - 1] === '/' || t[i - 1] === ',') return null;
  let k = i;
  while (isD(t[k])) k++;
  if (k - i > 2) return null;
  const h = +t.slice(i, k);
  const zero = k - i === 2 && t[i] === '0';
  if (t[k] === ':' && isD(t[k + 1]) && isD(t[k + 2]) && !isD(t[k + 3]) && t[k + 3] !== ':') {
    const m = +t.slice(k + 1, k + 3);
    if (h > 23 || m > 59) return null;
    return { s, e: k + 3, h, m, form: 'colon', zero, period };
  }
  const j = skipSp(t, k);
  if (t[j] === '시') {
    const a = j + 1;
    if (isH(t[a]) && !startsAny(t, a, SI_OK)) return null;
    if (h > 24 || h === 0) return null;
    const hb = skipSp(t, a);
    if (t[hb] === '반' && hb - a <= 1 && (!isH(t[hb + 1]) || startsAny(t, hb + 1, HALF_OK))) return { s, e: hb + 1, h, m: 30, form: 'si', zero, period };
    const mm = /\s*(\d{1,2})\s*분/y;
    mm.lastIndex = a;
    const r = mm.exec(t);
    if (r && +r[1] < 60) return { s, e: mm.lastIndex, h, m: +r[1], form: 'si', zero, period };
    return { s, e: a, h, m: 0, form: 'si', zero, period };
  }
  if (h > 24) return null;
  return { s, e: k, h, m: 0, form: 'bare', zero, period };
}

/** 24시간 값 + 짐작. 읽을 수 없으면 null */
function to24(c: Clock, inherited: Period | null): { h: number; pm: boolean } | null {
  const p = c.period ?? inherited;
  const h = c.h;
  if (p === '새벽') return h <= 12 ? { h: h === 12 ? 0 : h, pm: false } : null;
  if (p === '오전' || p === '아침') return h <= 12 ? { h, pm: false } : null;
  if (p === '오후' || p === '저녁' || p === '밤') return h <= 12 ? { h: h === 12 ? 12 : h + 12, pm: false } : h <= 23 ? { h, pm: false } : null;
  if (p === '낮') return h <= 12 ? { h: h <= 6 ? h + 12 : h, pm: false } : null;
  if (h >= 13 || c.zero || h === 0) return h <= 23 ? { h, pm: false } : null;
  if (h >= 10) return { h, pm: false };
  return { h: h + 12, pm: true };
}

const hm = (h: number, m: number) => `${pad(h)}:${pad(m)}`;

function scanTimes(text: string, t: string, claims: Claims, unread: Unread[]): Found<RangeValue>[] {
  const out: Found<RangeValue>[] = [];
  for (let i = 0; i < t.length; i++) {
    if (!(isD(t[i]) || PERIODS.some((p) => t.startsWith(p, i)))) continue;
    const a = clockAt(t, i, true);
    if (!a || !claims.free(a.s, a.e)) continue;
    let b: Clock | null = null;
    const sep = /\s*(?:~|-|부터)\s*/y;
    sep.lastIndex = a.e;
    if (sep.exec(t)) {
      const c = clockAt(t, sep.lastIndex, true);
      if (c && claims.free(c.s, c.e)) b = c;
    }
    // 시각으로 볼 근거: ":" · "시" · 앞의 때 말(저녁 5~7)
    const sure = (c: Clock) => c.form !== 'bare';
    if (b && !(sure(a) || sure(b) || a.period)) b = null;
    if (!b && !sure(a)) continue;
    // "5~7시" 는 둘 다 시각, "5시~7" 도 시각
    const A = to24(a, null);
    if (!A) continue;
    const guess: GuessKind[] = A.pm ? ['pm'] : [];
    let end = '';
    let e = a.e;
    if (b) {
      const B = to24(b, a.period);
      if (B) {
        let sh = A.h;
        let eh = B.h;
        const explicit = a.period || b.period;
        if (eh * 60 + b.m <= sh * 60 + a.m && !b.period && (a.period === '오전' || a.period === '아침') && b.h < 12) {
          // "오전 11시~1시": 끝이 정오를 넘는다 → 끝만 오후로
          eh = b.h + 12;
          guess.push('pm');
        } else if (eh * 60 + b.m <= sh * 60 + a.m && !explicit && A.pm && b.form !== 'colon' && (b.h === 10 || b.h === 11)) {
          // "8시~10시": 시작을 오후로 읽었으면 끝(10 · 11시)도 오후로(1~9시는 오후 규칙과 같은 쪽)
          eh = b.h + 12;
        } else if (eh * 60 + b.m <= sh * 60 + a.m && !explicit && (A.pm || B.pm)) {
          // "9시~12시": 오후로 읽으면 거꾸로 → 둘 다 적힌 그대로(오전)
          const ra = a.h;
          const rb = b.h;
          if (rb * 60 + b.m > ra * 60 + a.m && rb <= 12) {
            sh = ra;
            eh = rb;
            guess.length = 0;
            guess.push('am');
          }
        } else if (B.pm) guess.push('pm');
        if (eh * 60 + b.m > sh * 60 + a.m) {
          end = hm(eh, b.m);
          e = b.e;
          if (t.startsWith('까지', skipSp(t, e))) e = skipSp(t, e) + 2;
          out.push(...finishTime(text, t, claims, a.s, e, hm(sh, a.m), end, guess));
          i = (out.at(-1)?.end ?? e) - 1;
          continue;
        }
        unread.push({ start: b.s, end: b.e, quote: text.slice(b.s, b.e), reason: 'badTime' });
        claims.add(b.s, b.e);
      }
      if (!sure(a)) continue;
    }
    out.push(...finishTime(text, t, claims, a.s, e, hm(A.h, a.m), end, guess));
    i = (out.at(-1)?.end ?? e) - 1;
  }
  return out;
}

function finishTime(text: string, t: string, claims: Claims, s: number, e: number, start: string, end: string, guess: GuessKind[]): Found<RangeValue>[] {
  const j = skipSp(t, e);
  const g = [...guess];
  for (const a of ['쯤', '경', '정도']) {
    if (t.startsWith(a, j)) {
      e = j + a.length;
      g.push('approx');
      break;
    }
  }
  claims.add(s, e);
  return [found(text, s, e, { start, end }, g)];
}

// ── 학년 ─────────────────────────────────────────────

const LEVELS: readonly [string, '초' | '중' | '고'][] = [
  ['초등학교', '초'],
  ['초등', '초'],
  ['초', '초'],
  ['중학교', '중'],
  ['중학', '중'],
  ['중등', '중'],
  ['중', '중'],
  ['고등학교', '고'],
  ['고등', '고'],
  ['고교', '고'],
  ['고', '고'],
];
const LEVEL_MAX = { 초: 6, 중: 3, 고: 3 } as const;
const LEVEL_BASE = { 초: 0, 중: 6, 고: 9 } as const;
const ORDER_GRADE = (n: number) => (n <= 6 ? `초${n}` : n <= 9 ? `중${n - 6}` : `고${n - 9}`);

function levelAt(t: string, i: number): ['초' | '중' | '고', number] | null {
  for (const [w, l] of LEVELS) if (t.startsWith(w, i)) return [l, i + w.length];
  return null;
}

interface GradeHit {
  s: number;
  e: number;
  /** 1(초1) ~ 12(고3) */
  nums: number[];
  prep: boolean;
  bad: boolean;
}

function gradeAt(t: string, i: number): GradeHit | null {
  const s = i;
  let prep = false;
  if (t.startsWith('예비', i)) {
    prep = true;
    i = skipSp(t, i + 2);
  }
  if (isH(t[s - 1])) return null;
  const lv = levelAt(t, i);
  if (!lv) return null;
  let [level, j] = lv;
  j = skipSp(t, j);
  if (!isD(t[j]) || isD(t[j + 1])) return null;
  let bad = false;
  const nums: number[] = [];
  const pushOne = (l: '초' | '중' | '고', n: number) => {
    if (n < 1 || n > LEVEL_MAX[l]) bad = true;
    nums.push(LEVEL_BASE[l] + n);
  };
  // "수업 중 3시" · "중 1:1" 은 학년이 아니다
  const after1 = skipSp(t, j + 1);
  if (t[after1] === '시' || t[after1] === ':') return null;
  pushOne(level, +t[j]);
  let e = j + 1;
  const hak = /\s*학년/y;
  hak.lastIndex = e;
  if (hak.exec(t)) e = hak.lastIndex;
  let rangeFrom = -1;
  for (;;) {
    const sep = /\s*([~\-,·/]|와|및)\s*/y;
    sep.lastIndex = e;
    const r = sep.exec(t);
    if (!r) break;
    let k = sep.lastIndex;
    const lv2 = levelAt(t, k);
    let l2 = level;
    if (lv2) {
      l2 = lv2[0];
      k = skipSp(t, lv2[1]);
    }
    if (!isD(t[k]) || isD(t[k + 1])) break;
    // "중1, 2시" 같은 시각 · "중1~2명" 은 학년이 아니다
    const after = skipSp(t, k + 1);
    if (t[after] === '시' || t[after] === ':' || startsAny(t, after, ['명', '개', '회', '번'])) break;
    if (r[1] === '~' || r[1] === '-') rangeFrom = nums.length - 1;
    level = l2;
    pushOne(level, +t[k]);
    if (rangeFrom >= 0) {
      const lo = nums[rangeFrom];
      const hi = nums[nums.length - 1];
      if (hi <= lo) bad = true;
      for (let n = lo + 1; n < hi; n++) nums.push(n);
      rangeFrom = -1;
    }
    e = k + 1;
    hak.lastIndex = e;
    if (hak.exec(t)) e = hak.lastIndex;
  }
  if (isD(t[e])) return null;
  return { s, e, nums, prep, bad };
}

function scanGrades(text: string, t: string, claims: Claims, unread: Unread[]): Found<string>[] {
  const out: Found<string>[] = [];
  for (let i = 0; i < t.length; i++) {
    if (!'초중고예'.includes(t[i])) continue;
    const g = gradeAt(t, i);
    if (!g || !claims.free(g.s, g.e)) continue;
    claims.add(g.s, g.e);
    i = g.e - 1;
    const uniq = [...new Set(g.nums)].sort((a, b) => a - b);
    if (g.bad) {
      unread.push({ start: g.s, end: g.e, quote: text.slice(g.s, g.e), reason: 'badGrade' });
      continue;
    }
    if (uniq[uniq.length - 1] - uniq[0] !== uniq.length - 1) {
      unread.push({ start: g.s, end: g.e, quote: text.slice(g.s, g.e), reason: 'gapGrade' });
      continue;
    }
    const value = uniq.length === 1 ? ORDER_GRADE(uniq[0]) : `${ORDER_GRADE(uniq[0])}~${ORDER_GRADE(uniq[uniq.length - 1])}`;
    out.push(found(text, g.s, g.e, value, g.prep ? ['prep'] : []));
  }
  for (const r of t.matchAll(/(?<![\d가-힣])(\d)\s*학년/g)) {
    const s = r.index;
    const e = s + r[0].length;
    if (!claims.free(s, e)) continue;
    unread.push({ start: s, end: e, quote: text.slice(s, e), reason: 'noLevel' });
    claims.add(s, e);
  }
  return out;
}

// ── 요일 ─────────────────────────────────────────────

const DAY_CH = '월화수목금토일';
const dayIdx = (c: string) => DAY_CH.indexOf(c);
/** 요일 묶음 뒤에 와도 되는 말(화목반 · 화요일에 · 주말 오전) */
const DAY_TAIL = ['반', '수업', '마다', '에', '엔', '은', '는', '이', '만', '저녁', '오후', '오전', '아침', '밤', '낮', '부터', '까지', '및', '와', '과', '랑', '하고', '그리고'];
/** 요일 글자끼리 붙었지만 요일이 아닌 말 */
const DAY_WORDS = new Set(['금일', '수일', '월일', '화일', '일일']);

interface Atom {
  s: number;
  e: number;
  days: number[];
  /** "요일" 이 붙었거나 두 글자 이상 → 요일로 확실 */
  strong: boolean;
}

function atomAt(t: string, i: number, loose: boolean): Atom | null {
  const prev = t[i - 1];
  const maeju = t.slice(Math.max(0, i - 2), i) === '매주';
  if ((isH(prev) && !maeju) || isD(prev) || isL(prev)) return null;
  // 주말 · 평일
  for (const [w, days] of [
    ['주말', [5, 6]],
    ['평일', [0, 1, 2, 3, 4]],
    ['주중', [0, 1, 2, 3, 4]],
  ] as const) {
    if (!t.startsWith(w, i)) continue;
    const e = i + 2;
    if (isH(t[e]) && !startsAny(t, e, DAY_TAIL)) return null;
    return { s: i, e, days: [...days], strong: true };
  }
  const days: number[] = [];
  let j = i;
  let yoil = false;
  while (dayIdx(t[j]) >= 0) {
    const d = dayIdx(t[j]);
    if (days.length && d <= days[days.length - 1]) break;
    days.push(d);
    j++;
    if (t.startsWith('요일', j)) {
      yoil = true;
      j += 2;
    }
  }
  if (!days.length) return null;
  if (DAY_WORDS.has(t.slice(i, j))) return null;
  if (isH(t[j]) && !startsAny(t, j, DAY_TAIL)) return null;
  // 범위 월~금
  const rg = /\s*[~-]\s*([월화수목금토일])(요일)?/y;
  rg.lastIndex = j;
  const r = days.length === 1 ? rg.exec(t) : null;
  if (r && dayIdx(r[1]) > days[0] && (!isH(t[rg.lastIndex]) || startsAny(t, rg.lastIndex, DAY_TAIL))) {
    const out: number[] = [];
    for (let d = days[0]; d <= dayIdx(r[1]); d++) out.push(d);
    return { s: i, e: rg.lastIndex, days: out, strong: true };
  }
  return { s: i, e: j, days, strong: yoil || days.length >= 2 || loose };
}

/** 혼자 있는 한 글자 요일("화 5시")은 뒤에 시각 · 때 말이 올 때만 요일로 본다("월 4회" · "월 수업료" 는 아니다) */
function weakOk(t: string, e: number, times: readonly Found<RangeValue>[]): boolean {
  const j = skipSp(t, e);
  const k = t[j] === ',' || t[j] === '·' || t[j] === '/' || t[j] === ')' ? skipSp(t, j + 1) : j;
  return times.some((x) => x.start === k || x.start === j) || PERIODS.some((p) => t.startsWith(p, k));
}

function scanDays(text: string, t: string, claims: Claims, times: readonly Found<RangeValue>[], loose: boolean): Found<string[]>[] {
  const out: Found<string[]>[] = [];
  for (let i = 0; i < t.length; i++) {
    if (dayIdx(t[i]) < 0 && !['주말', '평일', '주중'].some((w) => t.startsWith(w, i))) continue;
    const first = atomAt(t, i, loose);
    if (!first || !claims.free(first.s, first.e)) continue;
    const atoms = [first];
    let e = first.e;
    for (;;) {
      const sep = /[\s,·/、&+]*(?:및|와|과|랑|하고|그리고)?[\s,·/、&+]*/y;
      sep.lastIndex = e;
      sep.exec(t);
      const k = sep.lastIndex;
      if (k === e) break;
      const nx = atomAt(t, k, loose);
      if (!nx || !claims.free(nx.s, nx.e) || t.slice(e, k).includes('\n')) break;
      atoms.push(nx);
      e = nx.e;
    }
    const strong = atoms.length >= 2 || first.strong || weakOk(t, e, times);
    if (!strong) {
      i = first.e - 1;
      continue;
    }
    const set = [...new Set(atoms.flatMap((a) => a.days))].sort((a, b) => a - b);
    out.push(found(text, first.s, e, set.map((d) => DAYS[d])));
    claims.add(first.s, e);
    i = e - 1;
  }
  return out;
}

// ── 과목 ─────────────────────────────────────────────

// "물리학"은 "물리"보다 먼저(긴 것 먼저 — "물리" 뒤 "학"은 낱말이 이어져 과목으로 보지 않으므로 "물리학1" 이 비었다)
const SCIENCE = ['생명과학', '지구과학', '물리학', '물리', '화학', '생물'];
const OTHER_SUBJECT = /(?<![가-힣])(?:영어|국어|사회|코딩|논술|한국사|역사|일본어|중국어|독서)(?![가-힣])|(?:영어|국어|코딩)(?=반|수업|과목|\s|$|[,./·)])/g;

function scanSubjects(text: string, t: string, unread: Unread[]): Found<Subject>[] {
  const out: Found<Subject>[] = [];
  const taken = new Claims();
  for (const w of SCIENCE) {
    for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) {
      const e = i + w.length;
      const inside = w.endsWith('과학');
      // 화학 · 물리(학) · 생물은 낱말일 때만(심화학습 안의 "화학"은 아니다)
      if (!inside && (isH(t[i - 1]) || (isH(t[e]) && !startsAny(t, e, ['반', '수업', '과목', '은', '는', '이', '가', '을', '를', '심화', '기초', '실험'])))) continue;
      if (!taken.free(i, e)) continue;
      taken.add(i, e);
      out.push(found(text, i, e, '과학'));
    }
  }
  for (const w of ['수학', '과학'] as const) {
    for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) {
      const e = i + 2;
      if (!taken.free(i, e)) continue;
      if (w === '과학' && startsAny(t, e, ['고', '관', '자', '원'])) continue; // 과학고 · 과학관 · 과학자
      if (w === '수학' && startsAny(t, e, ['여행'])) continue;
      taken.add(i, e);
      out.push(found(text, i, e, w));
    }
  }
  for (const r of t.matchAll(OTHER_SUBJECT)) {
    const s = r.index;
    const e = s + r[0].length;
    unread.push({ start: s, end: e, quote: text.slice(s, e), reason: 'otherSubject' });
  }
  return out.sort((a, b) => a.start - b.start);
}

// ── 장소 · 대상 · 정원 ───────────────────────────────

const ROOM = '(?:대강의실|소강의실|강의실|세미나실|교실|상담실|회의실|자습실|시험실|실험실|대강당|강당|홀|라운지|로비)';
/** 장소 앞에 붙는 건물 이름(송도센터 · 본원 · 별관) — 메모 글자 그대로 장소 값에 들어간다 */
const BUILDING = '(?:[가-힣]{2,4}센터|본원|본관|별관|신관)';
const PLACE_RE = new RegExp(
  `(?<![가-힣\\d])(?<b>${BUILDING}\\s*)?(?:(?:지하\\s*)?\\d{1,2}\\s*층(?:\\s*\\d{2,4}\\s*호)?(?:\\s*${ROOM})?|\\d{2,4}\\s*호(?:\\s*${ROOM})?|(?:제\\s*\\d\\s*${ROOM}|(?<r>${ROOM}))(?![가-힣]))`,
  'g',
);
/**
 * 층 · 호 · 건물 이름 없이 방 이름만 있는 곳("교실 변경 공지" · "자습실 이용이")은 글 속 낱말이기 쉽다 —
 * 뒤가 글 끝 · 줄 끝 · 문장 부호일 때만 장소로 본다("강의실, 3시" · "(로비)").
 */
const BARE_ROOM_OK = /^\s*(?:$|\n|[,.;:)/·(])/;
/** "장소: …" · "대상: …" · "반 이름: …" 처럼 이름표가 붙은 값(줄 끝 · 쉼표 · 세미콜론 · " / " 까지) */
const LABEL_RE = /(?<![가-힣])(반\s*이름|반명|장소|대상)\s*[:：]\s*([^\n,;|]+?)(?=\s+\/\s|\s*[\n,;|]|\s*$)/g;
const ROLE = '(?:학부모님?|부모님|재원생|신입생|희망자|누구나|가족|학생)';
const TARGET_PREFIX = '(?:초등학생|중학생|고등학생|초등|중등|고등|초·중등|전\\s*학년|전체|신규|기존)';
/**
 * 값 끝을 자를 곳: 날짜 · 시각 · 상대 날짜 · 전화 · 이메일이 시작하는 자리. 이름표 값("장소: …")이 뒤에 이어 적힌
 * 일시까지 삼키지 않게 한다.
 */
type Stops = readonly number[];
/** 연락처 머리말(값이 여기서 끝난다 — 연락처는 읽지 않는다) */
const CONTACT_WORD = /\s*[,;/]?\s*(?:문의|연락처|전화|☎)/;
function cutAt(t: string, s: number, e: number, stops: Stops): number {
  let end = e;
  for (const p of stops) if (p >= s && p < end) end = p;
  // 짝 없는 닫는 괄호("(대상: 중2, 준비물: 성적표)")에서 끝낸다
  let depth = 0;
  for (let i = s; i < end; i++) {
    if (t[i] === '(' || t[i] === '[') depth++;
    else if (t[i] === ')' || t[i] === ']') {
      if (depth === 0) {
        end = i;
        break;
      }
      depth--;
    }
  }
  while (end > s && /[\s,;·/(\-~]/.test(t[end - 1])) end--;
  return end;
}

function scanLabels(text: string, t: string, key: string, stops: Stops): Found<string>[] {
  const out: Found<string>[] = [];
  for (const r of t.matchAll(LABEL_RE)) {
    const k = r[1].replace(/\s/g, '');
    const want = key === 'name' ? k === '반이름' || k === '반명' : key === 'place' ? k === '장소' : k === '대상';
    if (!want) continue;
    const s = r.index + r[0].length - r[2].length;
    const contact = CONTACT_WORD.exec(r[2]);
    let e = cutAt(t, s, s + (contact ? contact.index : r[2].trimEnd().length), stops);
    // 장소 값 안 괄호에 다른 장소가 있으면("세미나실 (인원 초과 시 청라센터 4층 대강당)") 괄호 앞에서 끊는다 — 괄호 안 장소는 따로 읽혀 두 장소가 된다
    if (key === 'place') {
      const open = t.indexOf('(', s);
      if (open > s && open < e) {
        const close = t.indexOf(')', open);
        const inside = t.slice(open + 1, close > open ? close : e);
        if (new RegExp(PLACE_RE.source).test(inside)) e = cutAt(t, s, open, stops);
      }
    }
    if (e <= s) continue;
    out.push(found(text, s, e, text.slice(s, e)));
  }
  return out;
}

function scanPlaces(text: string, t: string, stops: Stops): Found<string>[] {
  const out = scanLabels(text, t, 'place', stops);
  for (const r of t.matchAll(PLACE_RE)) {
    const s = r.index;
    const e = s + r[0].trimEnd().length;
    if (out.some((f) => s < f.end && e > f.start)) continue;
    if (r.groups?.r && !r.groups.b && !BARE_ROOM_OK.test(t.slice(e))) continue;
    out.push(found(text, s, e, text.slice(s, e)));
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * 대상: 이름표("대상: …"), 학년 + 대상, 그리고 학부모 · 학생 같은 말은 꾸밈(초등 · 전체 · 신규 · 학년)이 앞에 있거나
 * 뒤에 "대상" 이 있을 때만. 혼자 쓴 "학부모님 안녕하세요" · "학부모 상담 주간" 은 글 속 낱말이라 읽지 않는다.
 */
function scanTargets(text: string, t: string, grades: readonly Found<string>[], stops: Stops): Found<string>[] {
  const out = scanLabels(text, t, 'target', stops);
  const add = (s: number, e: number) => {
    if (out.some((f) => s < f.end && e > f.start)) return;
    out.push(found(text, s, e, text.slice(s, e)));
  };
  const role = new RegExp(`((?:${TARGET_PREFIX}\\s*(?:[·,]\\s*)?)*)${ROLE}(\\s*대상)?(?![가-힣])`, 'g');
  for (const r of t.matchAll(role)) {
    let s = r.index;
    const e = s + r[0].length;
    if (isH(t[s - 1])) continue;
    // 앞에 붙은 학년(중1~2 학부모)
    const g = grades.find((x) => x.end <= s && t.slice(x.end, s).trim() === '');
    if (g) s = g.start;
    if (!g && !r[1] && !r[2]) continue;
    add(s, e);
  }
  for (const g of grades) {
    const m = /\s*대상(?![가-힣])/y;
    m.lastIndex = g.end;
    if (m.exec(t)) add(g.start, m.lastIndex);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** 콜론 없이 "준비물 …" 으로 적었을 때 바로 뒤가 이런 말이면 준비물 값이 아니다("준비물 안내: …") */
const SUPPLY_NOT = /^(?:안내|공지|목록|확인|관련|챙기|챙겨|없|은|는|이|가|을|를|과|와|도|및)/;
/** 준비물 값을 끝낼 곳: 문장 끝 · 다음 이름표 · 문의 */
const SUPPLY_END = new RegExp(`[.!?](?=\\s|$)|${CONTACT_WORD.source}|[,;]\\s*(?:장소|대상|정원|일시|시간|개강일?)\\s*[:：]`);

/**
 * 준비물: "준비물: 필기도구, 계산기"(이름표 뒤 글자 그대로, 쉼표로 끊지 않음) · "준비물 계산기"(콜론 없음, 30자까지) ·
 * "필기구 지참"(지참 앞 한 마디). 날짜 · 시각 · 전화 · 짝 없는 닫는 괄호 · 문장 끝 · 다음 이름표에서 끝낸다.
 */
function scanSupplies(text: string, t: string, stops: Stops): Found<string>[] {
  const out: Found<string>[] = [];
  const add = (s: number, e: number) => {
    if (e <= s || out.some((f) => s < f.end && e > f.start)) return;
    out.push(found(text, s, e, text.slice(s, e)));
  };
  for (const r of t.matchAll(/(?<![가-힣])준비물(\s*[:：]\s*|\s+)([^\n]*)/g)) {
    const colon = /[:：]/.test(r[1]);
    const s = r.index + r[0].length - r[2].length;
    if (!colon && SUPPLY_NOT.test(r[2])) continue;
    const endM = SUPPLY_END.exec(r[2]);
    const e = cutAt(t, s, s + (endM ? endM.index : r[2].length), stops);
    if (!colon && [...t.slice(s, e)].length > 30) continue;
    add(s, e);
  }
  // "필기구 지참": 지참 바로 앞의 한 마디(쉼표 · 괄호 · 문장 부호 뒤부터). 시간 · 때를 꾸미는 말이 섞이면 읽지 않는다.
  for (const r of t.matchAll(/([^\n,(（[.;:]+?)\s*지참(?![가-힣])/g)) {
    const lead = r[1].length - r[1].trimStart().length;
    const s = r.index + lead;
    const v = r[1].trim();
    if (!v || [...v].length > 15 || /\d/.test(v)) continue;
    const words = v.split(/\s+/);
    if (words.length > 3 || words.slice(0, -1).some((w) => /(?:은|는|에|에서|때|시|날|당일|수업)$/.test(w))) continue;
    if (stops.some((p) => p >= s && p < s + v.length)) continue;
    add(s, s + v.length);
  }
  return out.sort((a, b) => a.start - b.start);
}

function scanCapacity(text: string, t: string): Found<string>[] {
  const out: Found<string>[] = [];
  // "정원: 12명" · "모집：10팀"처럼 이름표 뒤 쌍점도(F14 포스터 · 12-22 실제 시험에서 capacity unreadable)
  for (const r of t.matchAll(/(?<![가-힣])(?:정원|선착순|모집)\s*[:：]?\s*(\d{1,3})\s*(?:명|팀|가족)/g)) out.push(found(text, r.index, r.index + r[0].length, r[1]));
  return out;
}

// ── 반 이름 ──────────────────────────────────────────

const NAME_MOD = new Set(['심화', '기초', '기본', '경시', '영재', '선행', '정규', '사고력', '내신', '올림피아드', '실험', '탐구', '발전', '응용', '상위', '최상위', '특목', '대비', '준비', '수학', '과학', 'KMO', '과고', '영재고', '과학고', '창의', '서술형', '개념', '유형', '심화반']);
/** 반 이름 안의 우리 과목 — 과학고 · 과학관 · 과학자 · 과학원 · 수학여행은 과목이 아니다(scanSubjects 와 같은 예외) */
const SUBJECT_IN_NAME = /수학(?!여행)|과학(?![고관자원])/;
/** 우리 과목이 아닌 과목 낱말(OTHER_SUBJECT 와 같은 목록) */
const OTHER_SUBJECT_WORD = /^(?:영어|국어|사회|코딩|논술|한국사|역사|일본어|중국어|독서)/;
const NAME_ANCHOR_END = ['반', '특강', '클래스', '캠프', '과정'];
const PARTICLE = /(?:은|는|이|가|을|를|의|도|만)$/;
/** "반" 으로 끝나도 반 이름이 아닌 말 */
const NOT_NAME = new Set(['중반', '후반', '초반', '전반', '절반', '반반', '대상반', '오전반', '오후반', '저녁반']);
/** 숫자가 든 반 이름 낱말("수학2반" · "A1반" · "S1반" · "A-1반") — 글자로 시작해 숫자 바로 뒤가 "반" */
const DIGIT_NAME = /^[A-Za-z가-힣]+-?\d{1,2}반$/;
/** 과목 + 단계("물리1" · "화학2" · "생명과학Ⅰ") — 반 이름 낱말 */
const SUBJECT_LEVEL = /^(?:물리학?|화학|생물|생명과학|지구과학)(?:[12]|Ⅰ|Ⅱ)$/;
/** 맨 숫자("과학탐구반 1")를 이름 끝으로 붙일 앞 낱말: 과목 · 꾸밈말이 든 "…반"(위반 · 절반 같은 말은 아님) */
const NUM_AFTER = /^(?:.*(?:수학|과학|물리|화학|생물)|심화|기초|기본|경시|영재|선행|정규|사고력|내신|탐구|발전|응용|상위|최상위|특목|창의|서술형|개념|유형|실험).*반$/;

function scanNames(text: string, t: string, claims: Claims, grades: readonly Found<string>[], unread: Unread[], stops: Stops): Found<string>[] {
  const out = scanLabels(text, t, 'name', stops);
  type Tok = { s: number; e: number; kind: 'grade' | 'anchor' | 'mod' | 'other' | 'block'; nl: boolean };
  const toks: Tok[] = [];
  for (const r of t.matchAll(/[^\s]+/g)) {
    let s = r.index;
    let e = s + r[0].length;
    const nl = /\n/.test(t.slice(Math.max(0, (toks.at(-1)?.e ?? 0)), s));
    // 앞뒤 기호 · 그림 글자(이모지)는 낱말에 넣지 않는다
    const lead = /^[^\p{L}\p{N}]+/u.exec(t.slice(s, e));
    if (lead) s += lead[0].length;
    const tail = /[^\p{L}\p{N}]+$/u.exec(t.slice(s, e));
    if (tail) e -= tail[0].length;
    let core = t.slice(s, e);
    // "2반(초5)": 괄호 앞이 숫자 든 반 낱말이면 괄호부터는 이름이 아니다(괄호 속 학년은 학년 칸)
    const paren = /^([^(（]+)[(（]/.exec(core);
    if (paren && (DIGIT_NAME.test(paren[1]) || /^\d{1,2}반$/.test(paren[1]))) {
      core = paren[1];
      e = s + core.length;
    }
    let kind: Tok['kind'] = 'other';
    const isAnchor = (w: string) =>
      (w.length > 2 && SUBJECT_IN_NAME.test(w) && !/^(?:수학|과학)(?:은|는|이|가|을|를|과|와|도|만|및|이랑|하고|으로|로)$/.test(w)) ||
      (w.length >= 2 && NAME_ANCHOR_END.some((x) => w.endsWith(x) && w !== x) && !/^[월화수목금토일]+반$/.test(w) && !NOT_NAME.has(w));
    if (grades.some((g) => g.start <= s && g.end >= e)) kind = 'grade';
    else if (!claims.free(s, e) || !core) kind = 'other';
    else if (OTHER_SUBJECT_WORD.test(core)) kind = 'block';
    else if (PARTICLE.test(core) && isAnchor(core.replace(PARTICLE, ''))) {
      core = core.replace(PARTICLE, '');
      e = s + core.length;
      kind = 'anchor';
    } else if (isAnchor(core) || SUBJECT_LEVEL.test(core)) kind = 'anchor';
    else if (NAME_MOD.has(core) || /^[A-Z]$/.test(core) || /^\d반$/.test(core)) kind = 'mod';
    // 이름 안에 시각 · 날짜가 섞이면 이름이 아니다(숫자 든 반 낱말 · 과목 단계는 이름)
    if (kind !== 'grade' && kind !== 'other' && /\d/.test(core) && !/^\d반$/.test(core) && !DIGIT_NAME.test(core) && !SUBJECT_LEVEL.test(core)) kind = 'other';
    // 반 이름 바로 뒤(같은 줄)의 반 번호 "2반" · 맨 숫자 "1"("초5 심화수학 2반" · "수학 2반" · "과학탐구반 1")는 그 이름의 끝
    const prev = toks.at(-1);
    if (prev && !nl && (prev.kind === 'anchor' || prev.kind === 'mod') && claims.free(s, e)) {
      if (/^\d{1,2}반$/.test(core) && kind !== 'grade') kind = 'anchor';
      else if (/^\d{1,2}$/.test(core) && prev.kind === 'anchor' && kind === 'other' && NUM_AFTER.test(t.slice(prev.s, prev.e)) && !/^\s*(?:[,~·/]\s*)?(?:\d|학년)/.test(t.slice(e))) kind = 'anchor';
    }
    toks.push({ s, e, kind, nl });
  }
  const subj = (x: Tok) => (/수학(?!여행)/.test(t.slice(x.s, x.e)) ? '수학' : /과학(?![고관자원])|물리|화학|생물/.test(t.slice(x.s, x.e)) ? '과학' : '');
  const emit = (run: Tok[]) => {
    let last = run.length - 1;
    while (last >= 0 && run[last].kind !== 'anchor') last--;
    if (last < 0) return;
    // 끝은 마지막 anchor 까지(뒤의 꾸밈말 · 학년은 다음 반 몫)
    const s = run[0].s;
    const e = run[last].e;
    if (out.some((f) => s < f.end && e > f.start)) return;
    if ([...text.slice(s, e)].length > 40) unread.push({ start: s, end: e, quote: text.slice(s, e), reason: 'longName' });
    else out.push(found(text, s, e, text.slice(s, e)));
  };
  let run: Tok[] = [];
  // 우리 과목이 아닌 과목 낱말("중1 영어 문법반")이 낀 반 이름은 뒤 낱말만 잘라 내지 않고 통째로 읽지 않는다
  let blocked = false;
  const flush = () => {
    if (!blocked) emit(run);
    run = [];
    blocked = false;
  };
  for (const x of toks) {
    if (x.kind === 'other' || x.nl) {
      flush();
      if (x.kind === 'other') continue;
    }
    if (x.kind === 'block') {
      run = [];
      blocked = true;
      continue;
    }
    // anchor 뒤에 학년 · 다른 과목이 오면 다음 반 이름의 시작
    const hadAnchor = run.some((r) => r.kind === 'anchor');
    const runSubj = run.map(subj).find(Boolean) ?? '';
    if ((hadAnchor || blocked) && x.kind === 'grade') flush();
    else if (hadAnchor && subj(x) && runSubj && subj(x) !== runSubj) flush();
    run.push(x);
  }
  flush();
  return out.sort((a, b) => a.start - b.start);
}

// ── 전체 읽기 ────────────────────────────────────────

/** 메모 읽기의 앞부분: 상한 자르기 · NFC */
function prepare(memo: string, limit: number): { text: string; cut: number } {
  const all = String(memo ?? '').normalize('NFC');
  if (all.length <= limit) return { text: all, cut: 0 };
  let n = limit;
  const c = all.charCodeAt(n - 1);
  if (c >= 0xd800 && c <= 0xdbff) n--;
  return { text: all.slice(0, n), cut: all.length - n };
}

function readText(text: string, base: string, loose: boolean): Omit<MemoRead, 'text' | 'status' | 'cut'> {
  parseBase(base);
  const t = shadowOf(text);
  const claims = new Claims();
  const unread: Unread[] = [];
  // 상대 날짜 · 날짜 · 시간이 아닌 숫자(전화 · 이메일 · 주소 · 금액 · 인원 · 방 번호)를 먼저 막는다
  for (const r of t.matchAll(RELATIVE)) {
    unread.push({ start: r.index, end: r.index + r[0].length, quote: text.slice(r.index, r.index + r[0].length), reason: 'relative' });
    claims.add(r.index, r.index + r[0].length);
  }
  const block = (re: RegExp) => {
    for (const r of t.matchAll(re)) claims.add(r.index, r.index + r[0].length);
  };
  const contactStarts: number[] = [];
  for (const re of [phonePattern(), emailPattern()]) {
    for (const r of t.matchAll(re)) {
      claims.add(r.index, r.index + r[0].length);
      contactStarts.push(r.index);
    }
  }
  block(/https?:\/\/\S+/g);
  block(/\[(?:전화번호|이메일|주민번호|학생)\]/g);
  // 금액: "원" 뒤가 낱말로 이어지면(원서 · 원장 · 원생 · 원내) 금액이 아니다 — WON_AMOUNT 와 같은 꼴(PR 326 채점 −3 "3/2~3/6 원서 접수")
  block(/\d[\d,]*(?:\.\d+)?\s*(?:만\s*)?(?:천\s*)?원(?=$|[^가-힣]|어치|정도|(?:이|을|은|도|만|씩|에|까지|부터|짜리|입니다|이고|이며|으로|과|의)(?![가-힣]))/g);
  block(/\d+(?:,\d{3})+/g);
  block(/\d+(?:\.\d+)?\s*%/g);
  if (!loose) block(/(?<![\d.:/])\d+\s*(?:층|호|명|개월|개|회|번|점|등|위|권|쪽|살|세|kg|cm|km|인|팀|주차|주간|주|년(?!\s*\d)|학기)(?![가-힣])/g);
  const dates = scanDates(text, t, claims, base, loose, unread);
  const times = scanTimes(text, t, claims, unread);
  const grades = scanGrades(text, t, claims, unread);
  const days = scanDays(text, t, claims, times, loose);
  const subjects = scanSubjects(text, t, unread);
  // 이름표 값 · 준비물이 뒤에 이어 적힌 일시 · 연락처까지 삼키지 않게 끝낼 자리
  const stops = [...dates, ...times].map((f) => f.start).concat(unread.filter((u) => u.reason === 'relative').map((u) => u.start), contactStarts);
  const places = scanPlaces(text, t, stops);
  const targets = scanTargets(text, t, grades, stops);
  const capacities = scanCapacity(text, t);
  const supplies = scanSupplies(text, t, stops);
  const names = scanNames(text, t, claims, grades, unread, stops);
  unread.sort((a, b) => a.start - b.start);
  return { dates, times, grades, days, subjects, names, places, targets, capacities, supplies, unread };
}

/** 메모 한 덩어리를 읽는다(AI 없음). 읽은 값은 모두 메모 안 위치 · 원문 조각을 갖는다. */
export function readMemo(memo: string, opts: ReadOptions): MemoRead {
  const { text, cut } = prepare(memo, opts.limit ?? AI_INPUT_LIMITS.memo);
  if (!text.trim()) {
    return { text, status: 'empty', cut, dates: [], times: [], grades: [], days: [], subjects: [], names: [], places: [], targets: [], capacities: [], supplies: [], unread: [] };
  }
  const r = readText(text, opts.base, false);
  const any = r.dates.length + r.times.length + r.grades.length + r.days.length + r.subjects.length + r.names.length + r.places.length + r.targets.length + r.capacities.length + r.supplies.length;
  return { text, status: any ? 'read' : 'nothing', cut, ...r };
}

/**
 * 읽은 날짜 값을 화면 글자로: src/lib/tone.ts formatKoDate 를 그대로 쓴다("3월 2일(화)", 범위 "3월 2일(화) – 3월 5일(금)").
 * 연도는 기준 날짜(base)의 해와 다를 때만 붙는다. 값이 날짜가 아니면 ''.
 */
export function dateText(v: RangeValue | string, base: string): string {
  const r = typeof v === 'string' ? { start: v, end: '' } : v;
  return formatKoDate(r.start, { end: r.end || null, now: `${base}T12:00:00+09:00` });
}

// ── 반 나누기 ────────────────────────────────────────

export type ClassField = 'name' | 'subject' | 'grade' | 'days' | 'start_time' | 'end_time' | 'start_date' | 'place' | 'target';

export interface ClassRead {
  /** 이 반이 차지한 메모 범위(첫 값 ~ 마지막 값) */
  start: number;
  end: number;
  name?: Found<string>;
  subject?: Found<Subject>;
  grade?: Found<string>;
  days?: Found<string[]>;
  start_time?: Found<string>;
  end_time?: Found<string>;
  start_date?: Found<string>;
  place?: Found<string>;
  target?: Found<string>;
  /** 한 반에 값이 둘 이상 적혀 비워 둔 칸 */
  conflicts: { field: ClassField; found: Found<string | string[]>[] }[];
}

export interface ClassesRead {
  read: MemoRead;
  classes: ClassRead[];
}

type Item = { field: ClassField; f: Found<string | string[]>; anchor: 'name' | 'grade' | null };

const sameValue = (a: string | string[], b: string | string[]) => JSON.stringify(a) === JSON.stringify(b);

function itemsOf(r: MemoRead): Item[] {
  const items: Item[] = [];
  const inside = (f: Found<unknown>, list: readonly Found<unknown>[]) => list.some((x) => x.start <= f.start && x.end >= f.end && x !== f);
  // 학부모 · 재원생 같은 대상 안의 학년(설명회 대상)은 반 학년이 아니다. "중1~2 대상" 은 반 학년이다.
  const roleTargets = r.targets.filter((x) => new RegExp(ROLE).test(x.quote));
  for (const f of r.names) items.push({ field: 'name', f, anchor: 'name' });
  for (const f of r.grades) {
    if (inside(f, roleTargets)) continue;
    items.push({ field: 'grade', f, anchor: inside(f, r.names) ? null : 'grade' });
  }
  for (const f of r.subjects) items.push({ field: 'subject', f, anchor: null });
  for (const f of r.days) items.push({ field: 'days', f, anchor: null });
  for (const f of r.times) {
    items.push({ field: 'start_time', f: { ...f, value: f.value.start }, anchor: null });
    if (f.value.end) items.push({ field: 'end_time', f: { ...f, value: f.value.end }, anchor: null });
  }
  for (const f of r.dates) items.push({ field: 'start_date', f: { ...f, value: f.value.start }, anchor: null });
  for (const f of r.places) items.push({ field: 'place', f, anchor: null });
  for (const f of r.targets) items.push({ field: 'target', f, anchor: null });
  // 같은 자리에서는 반 이름이 먼저(이름 안의 학년은 그 반 몫)
  const rank = (x: Item) => (x.anchor === 'name' ? 0 : x.anchor === 'grade' ? 1 : 2);
  return items.sort((a, b) => a.f.start - b.f.start || rank(a) - rank(b));
}

/** 날짜가 여럿이면 "개강 · 시작" 옆 날짜를 개강일로 본다 */
function nearOpen(text: string, f: Found<unknown>): boolean {
  const after = text.slice(f.end, f.end + 6);
  const before = text.slice(Math.max(0, f.start - 6), f.start);
  return /^\s*(?:개강|시작|첫\s*수업|오픈)/.test(after) || /(?:개강|시작|첫\s*수업|오픈)\s*[:：]?\s*$/.test(before);
}

function settle(text: string, items: Item[], start: number, end: number): ClassRead {
  const c: ClassRead = { start, end, conflicts: [] };
  const by = new Map<ClassField, Found<string | string[]>[]>();
  for (const it of items) by.set(it.field, [...(by.get(it.field) ?? []), it.f]);
  for (const [field, list] of by) {
    let pick: Found<string | string[]>[] = list;
    if (field === 'start_date' && list.some((f) => !sameValue(f.value, list[0].value))) {
      const open = list.filter((f) => nearOpen(text, f));
      if (open.length && open.every((f) => sameValue(f.value, open[0].value))) pick = open;
    }
    if (pick.every((f) => sameValue(f.value, pick[0].value))) (c as unknown as Record<string, unknown>)[field] = pick[0];
    else c.conflicts.push({ field, found: list });
  }
  return c;
}

/** 반 줄로 볼 조건: 과목 · 학년 · 요일 · 시작 시간 가운데 둘 이상 */
const CLASS_LINE_FIELDS: readonly ClassField[] = ['subject', 'grade', 'days', 'start_time'];
const classLike = (g: readonly Item[]) => new Set(g.map((x) => x.field).filter((f) => CLASS_LINE_FIELDS.includes(f))).size >= 2;
/** 반 줄 조건이 하나뿐이어도 반 이름이 "…반"으로 끝나면 반 줄("중3 내신반" 학년 · "수학 영재반" 과목). 조건이 하나도 없으면("교재 안내반") 아니다 */
const namedClass = (g: readonly Item[]) =>
  g.some((x) => CLASS_LINE_FIELDS.includes(x.field)) && g.some((x) => x.field === 'name' && typeof x.f.value === 'string' && /반$/.test(x.f.value.trim()));
/** 머리 줄: "개강반 · 모집반 · 개설반"이 든 줄 가운데 시작 시간이 없는 줄("2027년 1월 개강반 (모두 1월 4일 개강)" · "수학 개강반 (월수금)") */
const HEADER_WORD = /(?:개강|모집|개설|신설)\s*반/;
/** 머리 줄 값을 모든 반에 퍼뜨리지 않는 말: 일부 반만 · 나머지 · 제외("1월 4일 개강(중1반만), 나머지는 1월 11일") */
const NOT_ALL = /[가-힣)]만(?![가-힣])|나머지|제외|빼고|말고|따로/;

/**
 * 반 나누기: 반 이름 또는 (이름 · 대상 밖의) 학년이 나오면 새 반을 연다 — 지금 반에 이미 이름(이름이 나온 경우) ·
 * 학년(학년이 나온 경우)이 있을 때만. 첫 반 앞의 값은 반이 하나면 그 반에, 여럿이면 그 칸이 빈 반마다 "shared" 짐작으로 넣는다.
 * 반이 둘 이상 열린 메모에서:
 *  - 머리 줄(HEADER_WORD 가 있고 시작 시간이 없는 줄)의 묶음은 반이 아니다 — unread(notClass)에 줄을 남기고, 반 이름을 뺀 값(공통 개강일 ·
 *    과목 · 요일 등)을 칸이 빈 반마다 "shared" 짐작(노란 칸)으로 넣는다. 다만 그 줄에 날짜가 둘 이상이거나 "만 · 나머지 · 제외 · 빼고"가
 *    있으면(모든 반 공통이 아님) 퍼뜨리지 않고 안내만 남긴다.
 *  - 반 줄 조건(classLike)을 채우거나, 조건이 하나뿐이어도 반 이름이 "…반"으로 끝나면(namedClass) 반이다.
 *  - "대상: · 장소:" 줄처럼 대상 · 장소만 있는 묶음은 반이 아니라 모든 반 공통 값 — 칸이 빈 반마다 "shared" 짐작으로 넣는다(안내 없음).
 *  - 그 밖의 묶음은 반으로 만들지 않고 unread(notClass)에 줄을 남긴다. 첫 반 앞이면 머리 줄처럼 값을 퍼뜨린다(위 예외 같음).
 */
/** at 이 든 줄이 "대상:" · "학년:" 이름표로 시작하고 at 이 이름표 바로 뒤 값인가(머리 기호 · 빈칸은 건너뜀) */
const sameLineLabel = (text: string, at: number): boolean =>
  /^[\s\-*•·]*(?:대상|학년)\s*[:：]\s*$/.test(text.slice(text.lastIndexOf('\n', at - 1) + 1, at));
/** from 이 든 줄의 바로 다음 줄에 at 이 있는가(사이 줄바꿈 하나, 빈 줄 없음) */
const lineAfter = (text: string, from: number, at: number): boolean => {
  const gap = text.slice(from, at);
  return (gap.match(/\n/g) ?? []).length === 1 && !/\n\s*\n/.test(gap);
};

export function readClasses(memo: string, opts: ReadOptions): ClassesRead {
  const read = readMemo(memo, opts);
  if (read.status !== 'read') return { read, classes: [] };
  const items = itemsOf(read);
  const lead: Item[] = [];
  let groups: Item[][] = [];
  for (const it of items) {
    const cur = groups.at(-1);
    const has = (f: ClassField) => !cur || cur.some((x) => x.field === f);
    // 한 줄에 반 하나("초5 심화수학반 수학 초5 월수 …" · "중1 수학2반 중1 월수 …"): 지금 반과 같은 학년이 같은 줄에서 요일 · 시각보다 먼저
    // 또 나오면 새 반이 아니라 그 반의 학년 칸. 요일 · 시각이 이미 나온 뒤("중1 월수 5시, 중1 화목 7시")는 지금처럼 새 반
    const nameGrade =
      it.anchor === 'grade' &&
      cur !== undefined &&
      cur.some((x) => x.field === 'grade' && sameValue(x.f.value, it.f.value)) &&
      !cur.some((x) => x.field === 'days' || x.field === 'start_time' || x.field === 'end_time') &&
      !read.text.slice(Math.min(...cur.map((x) => x.f.start)), it.f.start).includes('\n');
    // 여러 줄 반("반 이름: 중2 내신수학반\n대상: 중2\n…"): 이름 줄 바로 다음 "대상 · 학년" 이름표 줄의 학년이 이름 속 학년과 같으면 같은 반.
    // 학년이 다르면("대상: 중3") 섞지 않고 지금처럼 새 반
    const labelGrade =
      it.anchor === 'grade' &&
      cur !== undefined &&
      !cur.some((x) => x.field === 'days' || x.field === 'start_time' || x.field === 'end_time') &&
      sameLineLabel(read.text, it.f.start) &&
      cur.some(
        (x) =>
          x.field === 'grade' &&
          x.anchor === null &&
          sameValue(x.f.value, it.f.value) &&
          cur.some((n) => n.field === 'name' && n.f.start <= x.f.start && n.f.end >= x.f.end && lineAfter(read.text, n.f.end, it.f.start)),
      );
    if (it.anchor === 'name' && has('name')) groups.push([it]);
    else if (it.anchor === 'grade' && has('grade') && !nameGrade && !labelGrade) groups.push([it]);
    else if (cur) cur.push(it);
    else lead.push(it);
  }
  const span = (list: Item[]) => [Math.min(...list.map((x) => x.f.start)), Math.max(...list.map((x) => x.f.end))] as const;
  /** 묶음이 든 줄(줄 끝은 묶음 끝이 든 줄 끝) */
  const lineOf = (g: Item[]): [number, number] => {
    const [gs, ge] = span(g);
    const nl = read.text.indexOf('\n', ge);
    return [read.text.lastIndexOf('\n', gs - 1) + 1, nl < 0 ? read.text.length : nl];
  };
  const isHeader = (ls: number, le: number) =>
    HEADER_WORD.test(read.text.slice(ls, le)) && !items.some((x) => x.field === 'start_time' && x.f.start >= ls && x.f.end <= le);
  let demoted = false;
  if (groups.length > 1) {
    const keep: Item[][] = [];
    const notedLines = new Set<number>();
    for (const g of groups) {
      const [ls, le] = lineOf(g);
      const header = isHeader(ls, le);
      if (!header && (classLike(g) || namedClass(g))) {
        keep.push(g);
        continue;
      }
      const inTarget = (x: Item) => g.some((y) => (y.field === 'target' || y.field === 'place') && y !== x && y.f.start <= x.f.start && y.f.end >= x.f.end);
      if (!header && g.some((x) => x.field === 'target' || x.field === 'place') && g.every((x) => x.field === 'target' || x.field === 'place' || inTarget(x))) {
        // "대상: 초5~초6" · "장소: 2층 3강의실": 모든 반 공통 값(대상 안의 학년은 반 학년이 아니다)
        demoted = true;
        lead.push(...g.filter((x) => x.field === 'target' || x.field === 'place'));
        continue;
      }
      demoted = true;
      // 읽지 않은 줄: 그 묶음이 든 줄 전체(앞뒤 빈칸 · 머리 기호 뺀 것). 한 줄에 묶음이 여럿이면 한 번만
      const line = trimmedFound(read.text, ls, le);
      if (line && !notedLines.has(ls)) {
        notedLines.add(ls);
        // 그 줄 안의 다른 안내("2027년 1월" 날 없는 달 등)는 줄 하나로 묶어 한 번만 보인다
        read.unread = read.unread.filter((u) => !(u.start >= line.start && u.end <= line.end));
        read.unread.push({ start: line.start, end: line.end, quote: line.quote, reason: 'notClass' });
      }
      const lineText = read.text.slice(ls, le);
      const dates = items.filter((x) => x.field === 'start_date' && x.f.start >= ls && x.f.end <= le);
      const partial = NOT_ALL.test(lineText) || dates.length > 1;
      if ((header || !keep.length) && !partial) lead.push(...g.filter((x) => x.field !== 'name'));
    }
    groups = keep;
    read.unread.sort((a, b) => a.start - b.start);
  }
  if (demoted && !groups.length) return { read, classes: [] };
  if (groups.length <= 1 && !demoted) {
    const all = [...lead, ...(groups[0] ?? [])].sort((a, b) => a.f.start - b.f.start);
    if (!all.length) return { read, classes: [] };
    const [s, e] = span(all);
    return { read, classes: [settle(read.text, all, s, e)] };
  }
  const classes = groups.map((g) => {
    const [s, e] = span(g);
    const c = settle(read.text, g, s, e);
    const leadC = settle(read.text, lead, 0, 0);
    for (const field of ['name', 'subject', 'grade', 'days', 'start_time', 'end_time', 'start_date', 'place', 'target'] as const) {
      const v = leadC[field] as Found<string | string[]> | undefined;
      const rec = c as unknown as Record<string, unknown>;
      if (v && !rec[field] && !c.conflicts.some((x) => x.field === field)) rec[field] = { ...v, guess: [...new Set([...v.guess, 'shared' as const])] };
    }
    return c;
  });
  return { read, classes };
}

/** 반 읽기 → 반 칸 값(ClassRow 모양, 없는 칸은 빈 값). 한 줄 설명(desc)은 메모에서 읽지 않는다. */
export function classRowOf(c: ClassRead): ClassRow {
  return {
    name: c.name?.value ?? '',
    subject: c.subject?.value ?? '',
    grade: c.grade?.value ?? '',
    days: c.days ? [...c.days.value] : [],
    start_time: c.start_time?.value ?? '',
    end_time: c.end_time?.value ?? '',
    start_date: c.start_date?.value ?? '',
    desc: '',
  };
}

// ── 설명회 · 소식지 일정 ─────────────────────────────

export interface EventRead {
  read: MemoRead;
  date?: Found<string>;
  end_date?: Found<string>;
  start_time?: Found<string>;
  end_time?: Found<string>;
  place?: Found<string>;
  target?: Found<string>;
  capacity?: Found<string>;
  supplies?: Found<string>;
  /** 제목(행사 이름 — readEventTitle). 줄에서 떼어 냈으면 guess 'title' */
  title?: Found<string>;
  /** 값이 둘 이상이라 비운 칸 */
  conflicts: string[];
}

/** 설명회 · 간담회 메모: 일시 · 장소 · 대상 · 정원 · 준비물. 같은 값이 두 번 적히면 하나로 쓰고, 값이 둘 이상이면 그 칸은 비우고 conflicts 에 이름을 남긴다. */
export function readEvent(memo: string, opts: ReadOptions): EventRead {
  const read = readMemo(memo, opts);
  const ev: EventRead = { read, conflicts: [] };
  const one = <V>(key: string, list: Found<V>[]): Found<V> | undefined => {
    if (!list.length) return undefined;
    if (list.every((f) => sameValue(f.value as never, list[0].value as never))) return list[0];
    ev.conflicts.push(key);
    return undefined;
  };
  const d = one('date', read.dates);
  if (d) {
    ev.date = { ...d, value: d.value.start };
    if (d.value.end) ev.end_date = { ...d, value: d.value.end };
  }
  const tm = one('time', read.times);
  if (tm) {
    ev.start_time = { ...tm, value: tm.value.start };
    if (tm.value.end) ev.end_time = { ...tm, value: tm.value.end };
  }
  ev.place = one('place', read.places);
  ev.target = one('target', read.targets);
  ev.capacity = one('capacity', read.capacities);
  ev.supplies = one('supplies', read.supplies);
  ev.title = readEventTitle(read);
  return ev;
}

/** 행사 이름에 드는 낱말(제목 줄 찾기) — 소식지 EVENT_WORDS 보다 넓게 */
const EVENT_TITLE_WORD = /설명회|간담회|행사|특강|캠프|발표회|대회|세미나|체험|오리엔테이션|공개\s*수업|박람회|축제|시상식|모임/;
/** "제목: …" · "행사명: …" 처럼 이름표를 단 줄 */
const TITLE_LABEL = /^\s*(?:제목|행사\s*명|행사\s*이름|설명회\s*명|주제)\s*[:：]\s*(.+?)\s*$/;
/** 줄 앞 머리표(- · * · • · 1. · ① · [공지])와 끝 기호 */
// 줄 앞 숫자는 목록 번호("1." · "2)")만 뗀다 — "2027학년도 …" · "2027 …" 같은 연도는 이름의 일부(PR #287 재채점 N1)
const TITLE_TRIM = /^(?:[\s\-*•·▶▷■□◆◇○●>#①-⑳]|\d{1,2}[.)](?!\d))*(?:\[[^\]]*\]\s*)?|[\s,·:：\-–—/|]+$/g;
/** 행사 낱말이 든 방 이름(세미나실 · 대회의실 · 체험학습실 · 행사장 · 행사홀) — 뒤에 조사 · 동사가 붙어도("세미나실에서 진행") 행사 낱말로 치지 않는다(PR #287 재채점 B1) */
const EVENT_ROOM = /(?:세미나|대회의|회의|체험\s*학습|체험|행사)(?:실|장|홀|룸)/gu;
const withoutRooms = (s: string): string => s.replace(EVENT_ROOM, ' ');
/** 행사 낱말 하나뿐인 조각("설명회" · "행사") */
const TITLE_ONLY_WORD = new RegExp(`^(?:${EVENT_TITLE_WORD.source})$`);
/** 조각이 원래 줄에서 글자 · 숫자에 바로 붙어 있었나(앞뒤가 빈칸 · 기호가 아님) — 날짜 등을 떼다 낱말이 잘림 */
function cutInWord(raw: string, piece: string): boolean {
  const at = raw.indexOf(piece);
  if (at < 0) return false;
  const near = /[\p{L}\p{N}]/u;
  return (at > 0 && near.test(raw[at - 1])) || (at + piece.length < raw.length && near.test(raw[at + piece.length]));
}
/**
 * 깨진 조각을 원래 줄에서 다듬는다 — 낱말 한가운데가 잘렸으면 앞뒤로 그 낱말 끝까지(빈칸 · 나눔 기호에서 멈춤),
 * 행사 낱말 하나만 남았으면 줄 처음부터 그 낱말까지. 조각보다 길어지지 않거나 안내 말이 들면 undefined(제목 비움).
 */
function mendTitle(raw: string, piece: string): string | undefined {
  const at = raw.indexOf(piece);
  if (at < 0) return undefined;
  const stop = /[\s,，、·/|]/;
  let s = at;
  let e = at + piece.length;
  if (cutInWord(raw, piece)) {
    while (s > 0 && !stop.test(raw[s - 1])) s--;
    while (e < raw.length && !stop.test(raw[e])) e++;
  }
  if (TITLE_ONLY_WORD.test(piece) && s === at) s = 0;
  const value = raw.slice(s, e).replace(TITLE_TRIM, '').replace(/\s+/g, ' ').trim();
  if (value.length <= piece.length || TITLE_NOTICE.test(value)) return undefined;
  return value;
}
/** 행사 낱말로 끝나는 이름(…설명회 · …간담회) — 줄 전체가 이것뿐일 때만 짐작 없이 넣는다(PR #287 채점 B1) */
const TITLE_END = new RegExp(`(?:${EVENT_TITLE_WORD.source})$`);
/** 안내 · 주의 · 문의 문장(주차 · 준비물 · 문의 · 상담 가능 · "…입니다") — 행사 낱말이 들어도 제목이 아니다(PR #287 채점 B1 · N2) */
const TITLE_NOTICE = /주차|준비물|문의|연락|전화|주의|유의|참고|신청|접수|마감|상담|가능|불가|어렵|어려|바랍니다|주세요|하세요|드립니다|입니다|합니다|습니다|됩니다|\d{2,3}-\d{3,4}-\d{4}/;
/** 방 이름(세미나실 · 대회의실 · 체험학습실 · 행사장 B홀) — 장소이지 행사 이름이 아니다(PR #287 채점 N1) */
const TITLE_ROOM = /(?:실|홀|룸|강당|교실|행사장)(?:\s*[A-Za-z0-9]+\s*(?:홀|호|관)?)?$/;
/** 날짜 · 시각을 뺀 뒤 남는 요일 괄호 · 오전 오후 · 이름표 낱말 */
const TITLE_LEFTOVER = /\(\s*[월화수목금토일](?:요일)?\s*\)|(?:^|\s)(?:오전|오후|일시|장소|대상|정원|시간|날짜|때|곳)\s*[:：]?(?=\s|$)/g;

/**
 * 설명회 · 간담회 · 행사 메모에서 제목(행사 이름)을 읽는다(방문자 아닌 관리자 점검 1220 (가) 7 — 메모 채우기가 제목을 채우지 않아 [다음]에서 막힘).
 * - "제목: …" 같은 이름표 줄이 있으면 그 값(짐작 아님).
 * - 아니면 행사 낱말(EVENT_TITLE_WORD)이 든 첫 줄에서 읽은 값(날짜 · 시각 · 장소 · 대상 · 정원 · 준비물)을 빼고, 쉼표 · 가운뎃점 등으로 나눈
 *   조각 가운데 행사 낱말이 든 것(방 이름 — 세미나실 · 행사장 B홀 — 은 빼고).
 * - 안내 · 주의 · 문의 줄("행사 당일 주차 어려움" · "모임 뒤 개별 상담 가능" · "이번 설명회는 …입니다")은 제목으로 쓰지 않고 다음 줄을 본다(PR #287 채점 B1).
 * - 짐작 없이 넣는 것은 줄 전체가 행사 낱말로 끝나는 이름 하나뿐일 때만. 줄에서 떼어 냈거나 행사 낱말로 끝나지 않으면 guess 'title'(노란 칸).
 * - 못 찾으면 undefined(지어내지 않는다 — 화면은 제목 칸에 무엇을 넣을지 알린다).
 */
export function readEventTitle(read: MemoRead): Found<string> | undefined {
  const text = read.text;
  const taken = [...read.dates, ...read.times, ...read.places, ...read.targets, ...read.capacities, ...read.supplies];
  let at = 0;
  for (const raw of text.split('\n')) {
    const lineStart = at;
    at += raw.length + 1;
    const label = TITLE_LABEL.exec(raw);
    if (label) {
      const value = label[1].replace(TITLE_TRIM, '').trim().slice(0, 60);
      if (value.length >= 2) return { value, start: lineStart, end: lineStart + raw.length, quote: raw.trim(), guess: [] };
      continue;
    }
    if (!EVENT_TITLE_WORD.test(withoutRooms(raw))) continue;
    // 이 줄에 든 읽은 값을 빈칸으로 지운다(위치가 같은 줄 안인 것만)
    let line = raw;
    for (const f of taken) {
      const s = Math.max(f.start - lineStart, 0);
      const e = Math.min(f.end - lineStart, raw.length);
      if (e <= 0 || s >= raw.length || s >= e) continue;
      line = line.slice(0, s) + ' '.repeat(e - s) + line.slice(e);
    }
    const parts = line
      .replace(TITLE_LEFTOVER, ' ')
      .split(/[,，、·/|]|\s[-–—]\s/)
      .map((p) => p.replace(TITLE_TRIM, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const hit = parts.find((p) => EVENT_TITLE_WORD.test(withoutRooms(p)) && !TITLE_ROOM.test(p));
    if (!hit || hit.length < 2) continue;
    const whole = raw.replace(TITLE_TRIM, '').replace(/\s+/g, ' ').trim();
    // 안내 · 주의 줄: 조각이 행사 낱말로 끝나는 이름이 아니면서 안내 말이 들었거나, 조각을 떼어 낸 줄에 안내 말이 있으면 건너뛴다
    // ("입시 상담 설명회"처럼 줄 전체가 이름이면 그대로)
    if (TITLE_NOTICE.test(hit) && !TITLE_END.test(hit)) continue;
    if (hit !== whole && TITLE_NOTICE.test(raw)) continue;
    // 날짜 · 시각 등을 떼고 남은 조각이 뜻이 깨졌으면 원래 줄에서 이어 붙여 다듬는다(PR #287 재채점 2 · 초안 보고 알려진 한계):
    // 낱말 한가운데가 잘렸으면 그 낱말 끝까지("3.1절 기념 행사" → "절 기념 행사" → "3.1절 기념 행사"),
    // 행사 낱말 하나만 남았으면 줄 처음부터("2026.1.10 설명회" → "설명회" → "2026.1.10 설명회"). 다듬은 제목은 늘 짐작(노란 칸)
    if (hit !== whole && (cutInWord(raw, hit) || TITLE_ONLY_WORD.test(hit))) {
      const mended = mendTitle(raw, hit);
      if (!mended) continue;
      return { value: mended.slice(0, 60), start: lineStart, end: lineStart + raw.length, quote: raw.trim(), guess: ['title'] };
    }
    const value = hit.slice(0, 60);
    const sure = value === whole && TITLE_END.test(value);
    return { value, start: lineStart, end: lineStart + raw.length, quote: raw.trim(), guess: sure ? [] : ['title'] };
  }
  return undefined;
}

export interface ScheduleItem {
  date: Found<RangeValue>;
  /** 날짜 옆 글(앞뒤 기호 뺀 원문 그대로). 없으면 없음 */
  title?: Found<string>;
  /** 종류 낱말(휴원 · 시험 · 개강 · 납부 · 설명회 …)에서 읽은 소식지 종류 */
  kind?: Found<NlKind>;
}

export interface ScheduleRead {
  read: MemoRead;
  items: ScheduleItem[];
}

/**
 * 종류 낱말(휴원 · 시험·평가 · 개강·종강 · 납부 · 행사). 짐작은 틀릴 수 있으므로 종류 낱말이 한 종류뿐인 줄만 확정하고,
 * 여러 종류가 섞이거나("영재원 대비 설명회 (모의 면접 포함)") 부정하는 말("휴원 아님")이 붙은 줄은 짐작(guess 'kind', 노란 칸)으로 넣는다.
 */
const KIND_WORDS: readonly [NlKind, readonly string[]][] = [
  ['closed', ['휴원', '휴강', '휴무', '쉽니다', '쉼']],
  ['exam', ['시험', '평가', '테스트', '고사', '모의']],
  ['term', ['개강', '종강', '방학', '개학']],
  ['pay', ['납부', '교육비', '수강료', '원비']],
];
const EVENT_WORDS: readonly [NlKind, readonly string[]][] = [['event', ['설명회', '간담회', '행사', '특강', '캠프', '발표회', '대회']]];

/** 종류 낱말 바로 뒤의 부정하는 말("휴원 아님" · "시험 없음" · "납부 취소") — 그 낱말은 종류로 읽지 않는다 */
const KIND_NOT = /^\s*(?:아님|아니|아닙|아녜|없음|없습|없어|없는|안\s*함|안\s*합|취소|X\b)/;
/** 줄의 본 내용 끝: 괄호 · 줄표 · 쉼표 · 쌍점 뒤는 덧붙인 설명("설명회 — 새 학기 교육비 안내") */
const KIND_MAIN_END = /\s*[(（[]|\s+[—–-]\s+|[,;:：]/;
/** "특강 개강 · 특강 휴강 · 특강 종강": 특강은 무엇의 개강 · 휴강 · 종강인지 꾸미는 말 — 같은 줄에 이 낱말이 있으면 특강은 종류 낱말로 세지 않는다 */
const LECTURE_OF = ['개강', '종강', '휴강'];
/** 줄 맨 앞의 머리표("[공지] · (안내)")는 덧붙인 설명이 아니다 — 본 내용 끝은 그 뒤에서 찾는다 */
const KIND_LEAD_TAG = /^\s*[[(（][^\])）]*[\])）]\s*/;

/**
 * 종류 낱말 찾기.
 *  - 값: 본 내용(괄호 · 줄표 · 쉼표 앞)에 나온 낱말 가운데 가장 뒤의 것(한국어는 끝말이 무엇인지를 말한다 — "겨울 특강 개강" 개강,
 *    "영재원 대비 설명회 (모의 면접 포함)" 설명회). 본 내용에 없으면 줄 전체에서 가장 뒤의 것.
 *  - 확정: 부정되지 않은 낱말이 모두 한 종류이고, 부정된 낱말이 없고, 본 내용에 낱말이 있을 때만. 아니면 guess 'kind'(노란 칸).
 *  - 부정된 낱말만 있으면 종류를 비운다(휴원으로 읽지 않는다).
 *  - 행사 낱말이 "특강"뿐이고 같은 줄에 개강 · 종강 · 휴강이 있으면 특강은 꾸미는 말("겨울 특강 개강" → 개강 · 종강 확정).
 */
function kindIn(text: string, title: Found<string>): Found<NlKind> | undefined {
  const q = title.quote;
  let hits: { code: NlKind; word: string; at: number; len: number; neg: boolean }[] = [];
  for (const [code, words] of [...KIND_WORDS, ...EVENT_WORDS]) {
    for (const w of words) {
      for (let at = q.indexOf(w); at >= 0; at = q.indexOf(w, at + 1)) hits.push({ code, word: w, at, len: w.length, neg: KIND_NOT.test(q.slice(at + w.length)) });
    }
  }
  if (hits.some((h) => !h.neg && LECTURE_OF.includes(h.word)) && hits.every((h) => h.code !== 'event' || h.word === '특강')) hits = hits.filter((h) => h.word !== '특강');
  const live = hits.filter((h) => !h.neg);
  if (!live.length) return undefined;
  const lead = KIND_LEAD_TAG.exec(q)?.[0].length ?? 0;
  const cut = KIND_MAIN_END.exec(q.slice(lead));
  const main = cut ? live.filter((h) => h.at + h.len <= lead + cut.index) : live;
  const pool = main.length ? main : live;
  const pick = pool.reduce((a, b) => (b.at + b.len > a.at + a.len ? b : a));
  // 본 내용에 종류 낱말이 없고 덧붙인 설명에만 있으면("학부모 상담 주간 (시험 결과 안내)") 그 줄의 종류는 짐작이다
  const unsure = new Set(live.map((h) => h.code)).size > 1 || hits.some((h) => h.neg) || !main.length;
  return found(text, title.start + pick.at, title.start + pick.at + pick.len, pick.code, unsure ? ['kind'] : []);
}
const TRIM_HEAD = /^[\s,;·/:|>\-~•*]+|^(?:\d+[.)]|[①-⑳])\s*/;
const TRIM_TAIL = /[\s,;·/:|\-~]+$/;

function trimmedFound(text: string, s: number, e: number): Found<string> | undefined {
  let a = s;
  let b = e;
  for (let guard = 0; guard < 4; guard++) {
    const m = TRIM_HEAD.exec(text.slice(a, b));
    if (!m || !m[0]) break;
    a += m[0].length;
  }
  const tail = TRIM_TAIL.exec(text.slice(a, b));
  if (tail) b -= tail[0].length;
  if (b <= a) return undefined;
  return found(text, a, b, text.slice(a, b));
}

/**
 * 소식지 "한 줄에 일정 하나" 읽기: 날짜(또는 날짜 범위)마다 일정 하나. 한 줄에 날짜가 여럿이면("3/2 개강, 3/20 단원평가")
 * 날짜마다 나눈다. 날짜가 없는 줄은 unread(noDate).
 */
export function readSchedule(memo: string, opts: ReadOptions): ScheduleRead {
  const read = readMemo(memo, opts);
  const items: ScheduleItem[] = [];
  const text = read.text;
  let pos = 0;
  for (const line of text.split('\n')) {
    const ls = pos;
    const le = pos + line.length;
    pos = le + 1;
    const ds = read.dates.filter((d) => d.start >= ls && d.end <= le);
    // 줄 머리에서 날짜를 읽은 줄: 그 뒤의 날 없는 달("1/30 2월 반 편성")은 일정 내용이라 "날(일)이 없어" 안내를 내지 않는다
    if (ds.length) read.unread = read.unread.filter((u) => !(u.reason === 'noDay' && u.start >= ds[0].end && u.end <= le));
    if (!ds.length) {
      const f = trimmedFound(text, ls, le);
      const covered = read.unread.some((u) => u.start >= ls && u.end <= le && u.reason !== 'otherSubject');
      if (f && !covered) read.unread.push({ start: f.start, end: f.end, quote: f.quote, reason: 'noDate' });
      continue;
    }
    ds.forEach((d, k) => {
      const nextStart = k + 1 < ds.length ? ds[k + 1].start : le;
      let title = trimmedFound(text, d.end, nextStart);
      if (!title && ds.length === 1) title = trimmedFound(text, ls, d.start);
      const kind = title ? kindIn(text, title) : undefined;
      items.push({ date: d, ...(title ? { title } : {}), ...(kind ? { kind } : {}) });
    });
  }
  read.unread.sort((a, b) => a.start - b.start);
  return { read, items };
}

// ── AI 값 맞대기 ─────────────────────────────────────

export type ClaimField = ClassField | 'end_date' | 'capacity' | 'title' | 'supplies';

/** AI 가 돌려준 칸 하나 */
export interface Claim {
  value: unknown;
  quote: unknown;
}

export type ClaimProblem = 'no_quote' | 'not_in_memo' | 'unreadable' | 'ambiguous' | 'mismatch';

export const CLAIM_TEXT: Readonly<Record<ClaimProblem, string>> = {
  no_quote: '메모의 어느 글자에서 읽었는지가 없어 비워 두었습니다.',
  not_in_memo: '메모에 없는 글자라 비워 두었습니다.',
  unreadable: '메모 글자에서 이 값을 다시 읽지 못해 비워 두었습니다.',
  ambiguous: '메모 글자에 값이 둘 이상 있어 비워 두었습니다.',
  mismatch: '메모 글자에서 다시 읽은 값과 달라 비워 두었습니다.',
};

export type ClaimCheck =
  | { ok: true; value: string | string[]; start: number; end: number; quote: string; guess: GuessKind[] }
  | { ok: false; problem: ClaimProblem; start?: number; end?: number };

const normDays = (v: unknown): string[] | null => {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? [...v.replace(/요일/g, '')] : null;
  if (!list) return null;
  const out = list.map((x) => String(x).trim().replace(/요일$/, '')).filter((x) => x && !/[\s,·/]/.test(x));
  if (out.some((x) => dayIdx(x) < 0 || x.length !== 1)) return null;
  return [...new Set(out)].sort((a, b) => dayIdx(a) - dayIdx(b));
};
const normTime = (v: unknown) => {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(v ?? ''));
  return m ? hm(+m[1], +m[2]) : null;
};

/**
 * AI 가 돌려준 {value, quote} 한 칸을 메모와 맞댄다.
 *  1. quote(앞뒤 빈칸 뺀 것)가 메모에 글자 그대로 있어야 한다.
 *  2. value 는 quote 에서 이 파일의 같은 읽기로 다시 만든 값과 같아야 한다(반 이름 · 장소 · 대상 · 제목은 quote 안에 그대로 있어야 한다).
 * 통과하면 다시 만든 값(AI 값이 아니라)과 메모 안 위치를 돌려준다.
 */
export function checkClaim(memo: string, field: ClaimField, claim: Claim, opts: ReadOptions): ClaimCheck {
  const text = String(memo ?? '').normalize('NFC');
  const quote = typeof claim?.quote === 'string' ? claim.quote.normalize('NFC').trim() : '';
  if (!quote) return { ok: false, problem: 'no_quote' };
  const at = text.indexOf(quote);
  if (at < 0) return { ok: false, problem: 'not_in_memo' };
  const pos = { start: at, end: at + quote.length };
  const r = readText(quote, opts.base, true);
  const uniq = <V>(vals: V[]): V | null | 'many' => {
    const u = vals.filter((v, i) => vals.findIndex((w) => sameValue(w as never, v as never)) === i);
    return u.length === 0 ? null : u.length > 1 ? 'many' : u[0];
  };
  let derived: string | string[] | null | 'many';
  let guess: GuessKind[] = [];
  let given: string | string[] | null;
  const textField = field === 'name' || field === 'place' || field === 'target' || field === 'title' || field === 'supplies';
  if (textField) {
    const v = typeof claim.value === 'string' ? claim.value.normalize('NFC').trim() : '';
    if (!v) return { ok: false, problem: 'unreadable', ...pos };
    if (!quote.includes(v)) return { ok: false, problem: 'mismatch', ...pos };
    const off = text.indexOf(v, at);
    return { ok: true, value: v, start: off, end: off + v.length, quote: v, guess: [] };
  }
  const pickG = (list: Found<unknown>[]) => {
    guess = [...new Set(list.flatMap((f) => f.guess))];
  };
  switch (field) {
    case 'days':
      derived = uniq(r.days.map((f) => f.value));
      pickG(r.days);
      given = normDays(claim.value);
      break;
    case 'start_time':
    case 'end_time': {
      const list = r.times.filter((f) => (field === 'end_time' ? f.value.end : true));
      derived = uniq(list.map((f) => (field === 'start_time' ? f.value.start : f.value.end)));
      pickG(list);
      given = normTime(claim.value);
      break;
    }
    case 'start_date':
    case 'end_date': {
      const list = r.dates.filter((f) => (field === 'end_date' ? f.value.end : true));
      derived = uniq(list.map((f) => (field === 'start_date' ? f.value.start : f.value.end)));
      pickG(list);
      given = typeof claim.value === 'string' ? claim.value.trim() : null;
      break;
    }
    case 'grade':
      derived = uniq(r.grades.map((f) => f.value));
      pickG(r.grades);
      given = typeof claim.value === 'string' ? claim.value.replace(/\s/g, '') : null;
      break;
    case 'subject':
      derived = uniq(r.subjects.map((f) => f.value));
      given = typeof claim.value === 'string' ? claim.value.trim() : null;
      break;
    case 'capacity':
      derived = uniq(r.capacities.map((f) => f.value));
      given = claim.value === null || claim.value === undefined ? null : String(claim.value).trim();
      break;
    default:
      return { ok: false, problem: 'unreadable', ...pos };
  }
  if (derived === null) return { ok: false, problem: 'unreadable', ...pos };
  if (derived === 'many') return { ok: false, problem: 'ambiguous', ...pos };
  if (given === null || !sameValue(given, derived)) return { ok: false, problem: 'mismatch', ...pos };
  return { ok: true, value: derived, quote, guess, ...pos };
}

/** AI 가 돌려준 반 하나(칸마다 {value, quote})를 맞대어 통과한 칸만 남긴다. 걸린 칸은 problems 에. */
export function checkClassClaims(
  memo: string,
  claims: Partial<Record<ClassField, Claim>>,
  opts: ReadOptions,
): { row: ClassRow; passed: Partial<Record<ClassField, ClaimCheck & { ok: true }>>; problems: { field: ClassField; problem: ClaimProblem }[] } {
  const row: ClassRow = { name: '', subject: '', grade: '', days: [], start_time: '', end_time: '', start_date: '', desc: '' };
  const passed: Partial<Record<ClassField, ClaimCheck & { ok: true }>> = {};
  const problems: { field: ClassField; problem: ClaimProblem }[] = [];
  for (const field of ['name', 'subject', 'grade', 'days', 'start_time', 'end_time', 'start_date', 'place', 'target'] as const) {
    const c = claims[field];
    if (!c) continue;
    const r = checkClaim(memo, field, c, opts);
    if (!r.ok) {
      problems.push({ field, problem: r.problem });
      continue;
    }
    passed[field] = r;
    if (field === 'days') row.days = r.value as string[];
    else if (field !== 'place' && field !== 'target') row[field] = r.value as string;
  }
  return { row, passed, problems };
}

/**
 * 읽은 값이 모두 메모에 근거가 있는지 기계로 확인한다(시험 · 화면 자기 점검용):
 * 모든 값의 quote 가 text 의 그 자리 글자와 같고, quote 만으로 다시 읽어 같은 값이 나와야 한다. 걸린 것의 설명 목록(없으면 []).
 */
export function groundingProblems(read: MemoRead, base: string): string[] {
  const out: string[] = [];
  const at = (f: { start: number; end: number; quote: string }, what: string) => {
    if (read.text.slice(f.start, f.end) !== f.quote) out.push(`${what}: 자리 ${f.start}-${f.end} 의 글자가 quote "${f.quote}" 와 다릅니다`);
    if (!f.quote.trim()) out.push(`${what}: quote 가 비어 있습니다`);
  };
  const check = (field: ClaimField, f: Found<unknown>, value: unknown) => {
    at(f, field);
    const r = checkClaim(read.text, field, { value, quote: f.quote }, { base });
    if (!r.ok) out.push(`${field} "${String(value)}" ← "${f.quote}": ${r.problem}`);
  };
  for (const f of read.dates) {
    check('start_date', f, f.value.start);
    if (f.value.end) check('end_date', f, f.value.end);
  }
  for (const f of read.times) {
    check('start_time', f, f.value.start);
    if (f.value.end) check('end_time', f, f.value.end);
  }
  for (const f of read.grades) check('grade', f, f.value);
  for (const f of read.days) check('days', f, f.value);
  for (const f of read.subjects) check('subject', f, f.value);
  for (const f of read.capacities) check('capacity', f, f.value);
  for (const [field, list] of [
    ['name', read.names],
    ['place', read.places],
    ['target', read.targets],
    ['supplies', read.supplies],
  ] as const) {
    for (const f of list) {
      at(f, field);
      if (f.value !== f.quote) out.push(`${field} "${f.value}" 가 quote "${f.quote}" 와 다릅니다`);
    }
  }
  for (const u of read.unread) at(u, `unread(${u.reason})`);
  return out;
}
