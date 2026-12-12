/**
 * 사실 지키기 맞대기 검사(계획서 Rw7Kp3Nx9Bq2Lt5.md 1-4 규칙 1~4 · 1-5 "사실 지키기"). 순수 모듈.
 *
 * AI 응답(정해진 모양이지만 믿지 않는다)을 정리하고 칸마다 맞댄다.
 *   규칙 1  quote 가 가린 자료 글에 글자 그대로 있어야 한다(앞뒤 빈칸 · 줄바꿈 무시, 안쪽 빈칸 덩어리는 하나로 본다). 없으면 그 칸은 빈칸.
 *   규칙 2  값은 AI 값을 믿지 않고 quote 에서 다시 만든다(날짜 · 시각 · 학년 · 요일 · 정원 · 과목). 다시 만든 값과 AI 값이 다르면 빈칸.
 *           글자 칸(반 이름 · 장소 · 대상 · 일정 이름)은 값이 quote 안에 글자 그대로 있어야 한다.
 *           (브라우저 src/lib/admin/memo-parse.ts checkClaim 과 같은 약속. 서버는 그 파일을 쓸 수 없어 — _shared 복사 목록 밖, 화면 전용 의존 —
 *           같은 꼴을 여기서 다시 읽는다. 화면은 받은 칸을 checkClaim 으로 한 번 더 맞댈 수 있다. 시험이 두 결과가 같은지 본다.)
 *   규칙 3  자료에 없는 값(연도 · 오전/오후)은 채우지 않는다. 연도 없는 날짜 · 오전/오후 없는 1~9시만 "짐작"(guess)으로 채운다(노란 칸).
 *   규칙 4  과목이 수학 · 과학이 아니면 빈칸.
 * 그리고
 *   - 개인정보 모양(전화 · 이메일 · 주민번호 · 호칭 붙은 이름) · 가린 표시([전화번호] · [학생] …)가 든 칸 · 문장은 빈칸으로 만든다(어느 자료든).
 *     PDF · 사진은 보내기 전에 가리지 못하므로 이것이 유일한 막이다(계획서 1-5 "개인정보").
 *   - 우리 센터 밖의 "~학원 · ~아카데미 · ~교습소" 모양 이름은 경고(warn)한다(자료 · 응답 둘 다, 막지 않음).
 *   - 문장(제목 · 요점 · 소제목 · 단락)은 aiTextCheck 로 본다: 원칙 1 + 금지 문구(findBanned) + 개인정보 모양 + 본사 실적 + 길이.
 *     숫자 · 학년 · 학교 이름 낱말은 자료에 글자 그대로 있으면 허용(allowTerms — 입시정보와 같은 방식). 날짜 · 시각 · 수량 모양은 허용하지 않는다.
 *   - PDF · 사진은 맞댈 자료 글이 없다: 규칙 1 을 할 수 없으므로 칸은 비우지 않되 "확인 필요"(status check)로 표시하고, 규칙 2~4 · 개인정보는 그대로 건다.
 *   - 상한(요점 3 · 소제목 4 · 표 2 · 표 줄 12 · 칸 6 · 반 20 · 일정 30 · 뺀 것 20)을 넘는 것은 버리고 수를 남긴다.
 */
import { aiTextCheck, maskInput, type AiCheckResult, type AiField, type AiLimits, type AllowSource, type AllowedHit } from '../_shared/ai-guard.ts';
import { emailPattern, phonePattern, rrnPattern } from '../_shared/privacy-patterns.ts';
import { EXTRACT_LIMITS as L, isKind, type Kind, type SourceType } from './config.ts';
import { CLASS_KEYS, EVENT_KEYS } from './prompt.ts';

// ── 모양 ─────────────────────────────────────────────

export type GuessKind = 'year' | 'pm' | 'am' | 'prep';
export const GUESS_TEXT: Readonly<Record<GuessKind, string>> = {
  year: '자료에 연도가 없어 오늘 뒤 가장 가까운 날로 읽었습니다.',
  pm: '자료에 오전 · 오후가 없어 오후로 읽었습니다.',
  am: '오후로 읽으면 끝 시간이 시작보다 앞서 오전으로 읽었습니다.',
  prep: '"예비" 학년입니다. 수업할 때의 학년이 맞는지 확인하세요.',
};

export type Problem =
  | 'no_quote'
  | 'not_in_source'
  | 'unreadable'
  | 'ambiguous'
  | 'mismatch'
  | 'other_subject'
  | 'privacy'
  | 'too_long';

/** 빈칸 이유(화면에 그대로 보인다) */
export const PROBLEM_TEXT: Readonly<Record<Problem, string>> = {
  no_quote: '자료의 어느 글자에서 읽었는지가 없어 비워 두었습니다.',
  not_in_source: '자료에 없는 글자라 비워 두었습니다.',
  unreadable: '자료 글자에서 이 값을 다시 읽지 못해 비워 두었습니다.',
  ambiguous: '자료 글자에 값이 둘 이상 있어 비워 두었습니다.',
  mismatch: '자료 글자에서 다시 읽은 값과 달라 비워 두었습니다.',
  other_subject: '우리 센터 과목(수학 · 과학)이 아니어서 비워 두었습니다.',
  privacy: '개인정보로 보이는 내용이라 비워 두었습니다.',
  too_long: '너무 길어 비워 두었습니다.',
};

/** 파일(PDF · 사진)에서 읽은 칸: 맞댈 자료 글이 없어 사람이 확인해야 한다 */
export const FILE_CHECK_TEXT = '파일에서 읽은 값이라 자료와 맞대 보지 못했습니다. 원본과 같은지 확인하세요.';

/** 칸 하나의 맞대기 결과. ok = 맞댐 통과, guess = 통과했지만 짐작 있음(노란 칸), check = 파일이라 맞대지 못함(노란 칸), empty = 빈칸 */
export interface FactField {
  value: string | string[];
  quote: string;
  status: 'ok' | 'guess' | 'check' | 'empty';
  guess: GuessKind[];
  problem: Problem | null;
}

export type ClassFacts = Record<(typeof CLASS_KEYS)[number], FactField>;
export type EventFacts = Record<(typeof EVENT_KEYS)[number], FactField>;
export interface DateFact {
  date: FactField;
  label: FactField;
}

export interface Facts {
  classes: ClassFacts[];
  event: EventFacts | null;
  dates: DateFact[];
}

export interface Point {
  text: string;
  /** 자료에서 찾은 quote 만(못 찾은 것은 버림) */
  quotes: string[];
  /** quote 가 하나 이상 자료에서 찾아졌나(파일이면 false) */
  grounded: boolean;
}

export interface Section {
  heading: string;
  paragraphs: string[];
  quotes: string[];
  grounded: boolean;
}

export interface Table {
  caption: string;
  head: string[];
  rows: string[][];
}

export interface Extracted {
  kind_suggest: Kind;
  title: string;
  points: Point[];
  sections: Section[];
  tables: Table[];
  facts: Facts;
  omitted: string[];
}

/** 다른 기관 이름 경고(막지 않음) */
export interface OrgWarn {
  rule: 'other_org';
  where: 'source' | 'output';
  match: string;
  why: string;
}
export const OTHER_ORG_WHY = '자료에 다른 기관 이름이 있습니다. 우리 센터 글에 다른 학원 이름을 쓰지 않습니다.';

/** 빈칸으로 만든 곳(어디 · 왜) — 글자는 담지 않는다(기록 · 응답) */
export interface Blank {
  where: string;
  problem: Problem;
}

/** 문장 검사 걸림(aiTextCheck hits 의 field 를 이 모양의 이름으로: summary → points) */
export interface TextHit {
  rule: string;
  field: 'title' | 'points' | 'heading' | 'body';
  sentence: string;
  match: string;
  why: string;
  level: 'block' | 'warn';
}

export interface VerifyResult {
  extracted: Extracted;
  passed: boolean;
  /** 문장 검사 걸림(막는 것 + 의심) */
  hits: TextHit[];
  /** 자료 글자로 허용한 낱말 */
  allowed: readonly AllowedHit[];
  warns: OrgWarn[];
  blanked: Blank[];
  /** 자료에 없던 quote 수(규칙 1 로 버린 것 — 지어낸 값이 칸에 들어가지 않은 수) */
  rejected_quotes: number;
  /** 상한을 넘어 버린 수 */
  trimmed: { points: number; sections: number; tables: number; rows: number; cols: number; classes: number; dates: number; omitted: number };
}

export interface VerifyContext {
  source: SourceType;
  /** 가린 자료 글(파일이면 '') */
  text: string;
  /** 기준 날짜 YYYY-MM-DD(한국 날짜) */
  base: string;
  /** 우리 센터 이름(다른 기관 경고에서 뺀다) */
  ourNames: readonly string[];
  /** 실적 학교 이름(aiTextCheck ⑥) */
  schoolNames?: readonly string[];
  knownNames?: readonly string[];
  notNames?: readonly string[];
}

// ── 글자 도움 ─────────────────────────────────────────

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const chars = (s: string) => [...s].length;
const pad = (n: number) => String(n).padStart(2, '0');

/** 맞대기용 정리: NFC, 빈칸 덩어리(줄바꿈 포함)를 빈칸 하나로, 앞뒤 빈칸 지움 */
export const squash = (s: string) => s.normalize('NFC').replace(/\s+/gu, ' ').trim();

/** 오늘 한국 날짜(YYYY-MM-DD) */
export function todayKst(nowMs: number): string {
  const d = new Date(nowMs + 9 * 3600_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 규칙 1: quote 가 자료에 글자 그대로 있나 */
export function inSource(source: string, quote: string): boolean {
  const q = squash(quote);
  return q !== '' && squash(source).includes(q);
}

const MASK_TOKEN_RE = /\[(?:전화번호|이메일|주민번호|학생|이름)\]/u;

/** 개인정보 모양이 있나: 전화 · 이메일 · 주민번호 · 가린 표시 · 호칭 붙은 사람 이름(maskInput 이 가리는 것) */
export function hasPrivacy(s: string): boolean {
  if (!s) return false;
  if (MASK_TOKEN_RE.test(s)) return true;
  if (rrnPattern().test(s) || emailPattern().test(s) || phonePattern().test(s)) return true;
  return maskInput(s).masked > 0;
}

// ── 다른 기관 이름 ─────────────────────────────────────

const ORG_RE = /(?<![가-힣A-Za-z0-9])([가-힣A-Za-z0-9]{2,20}?)(어학원|학원|아카데미|교습소|공부방)(?![가-힣])/gu;
/** 기관 이름이 아니라 일반 말로 쓰이는 앞말 */
const ORG_GENERIC = new Set(['우리', '다른', '같은', '해당', '보습', '입시', '수학', '과학', '영어', '대형', '동네', '주변', '근처', '일반', '사설', '타']);

/** 우리 센터 이름 밖의 "~학원 · ~아카데미 · ~교습소 · ~공부방" 모양 이름 */
export function otherOrgs(text: string, ourNames: readonly string[]): string[] {
  const ours = ourNames.map((n) => squash(n)).filter(Boolean);
  const out: string[] = [];
  for (const m of squash(text).matchAll(ORG_RE)) {
    if (ORG_GENERIC.has(m[1])) continue;
    const name = m[0];
    if (ours.some((o) => o.includes(name) || name.includes(o))) continue;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

// ── 값 다시 읽기(규칙 2) ──────────────────────────────

export interface RangeValue {
  start: string;
  end: string;
  guess: GuessKind[];
}

const validDate = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** 연도 없는 날짜: 기준 날짜와 같거나 뒤인 가장 가까운 날(memo-parse 규칙 3 과 같음) */
function nearestYear(m: number, d: number, base: string): number | null {
  const y0 = Number(base.slice(0, 4));
  for (const y of [y0, y0 + 1, y0 + 2, y0 + 3, y0 + 4]) if (validDate(y, m, d) && ymd(y, m, d) >= base) return y;
  return null;
}

interface DateHit {
  at: number;
  end: number;
  value: string | null;
  guess: GuessKind[];
  y: number | null;
  m: number;
}

/** quote 속 날짜들(차례대로). 없는 날짜(2월 30일)는 value null */
function dateHits(q: string, base: string): DateHit[] {
  const hits: DateHit[] = [];
  let rest = q;
  const take = (re: RegExp, read: (m: RegExpMatchArray) => { y: number | null; m: number; d: number }) => {
    for (const m of rest.matchAll(re)) {
      const r = read(m);
      let value: string | null = null;
      const guess: GuessKind[] = [];
      let y = r.y;
      if (y === null) {
        y = nearestYear(r.m, r.d, base);
        guess.push('year');
      }
      if (y !== null && validDate(y, r.m, r.d)) value = ymd(y, r.m, r.d);
      hits.push({ at: m.index!, end: m.index! + m[0].length, value, guess, y: r.y, m: r.m });
      rest = rest.slice(0, m.index!) + ' '.repeat(m[0].length) + rest.slice(m.index! + m[0].length);
    }
  };
  take(/(?<!\d)(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})(?!\d)\s*일?/gu, (m) => ({ y: +m[1], m: +m[2], d: +m[3] }));
  take(/(?<!\d)(\d{1,2})\s*월\s*(\d{1,2})\s*일/gu, (m) => ({ y: null, m: +m[1], d: +m[2] }));
  take(/(?<![\d:.])(\d{1,2})\s*[/.]\s*(\d{1,2})(?![\d:]|\s*[/.]\s*\d)/gu, (m) => ({ y: null, m: +m[1], d: +m[2] }));
  return hits.sort((a, b) => a.at - b.at);
}

const RANGE_SEP = /^\s*(?:~|-|–|—|부터)\s*$/u;

/** quote 속 날짜 값(범위는 하나로). 범위 끝이 "5일" 처럼 날만이면 앞 날짜의 달 */
export function datesIn(q: string, base: string): (RangeValue | null)[] {
  const s = q.normalize('NFC');
  const hits = dateHits(s, base);
  const out: (RangeValue | null)[] = [];
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (!h.value) {
      out.push(null);
      continue;
    }
    const next = hits[i + 1];
    if (next && next.value && RANGE_SEP.test(s.slice(h.end, next.at))) {
      let end = next.value;
      const guess = [...new Set([...h.guess, ...next.guess])];
      // 끝에 연도가 없고 시작보다 앞서면 다음 해(연도 없는 범위 12월 ~ 1월)
      if (next.y === null && end < h.value) {
        const [, mm, dd] = end.split('-').map(Number);
        const y = Number(h.value.slice(0, 4)) + 1;
        end = validDate(y, mm, dd) ? ymd(y, mm, dd) : end;
      }
      out.push(end > h.value ? { start: h.value, end, guess } : null);
      i++;
      continue;
    }
    // "3월 2일~5일": 날만 적힌 끝
    const tail = /^\s*(?:~|-|–|—)\s*(\d{1,2})\s*일/u.exec(s.slice(h.end));
    if (tail) {
      const [y, m] = h.value.split('-').map(Number);
      const d = +tail[1];
      const end = validDate(y, m, d) ? ymd(y, m, d) : null;
      out.push(end && end > h.value ? { start: h.value, end, guess: h.guess } : null);
      continue;
    }
    out.push({ start: h.value, end: '', guess: h.guess });
  }
  return out;
}

const AM = ['오전', '아침', '새벽'];
const PM = ['오후', '저녁', '밤'];
const MARK = '(오전|오후|낮|저녁|밤|아침|새벽)?';
/** 시계 하나: 시 · 분(:mm) · "시" 글자 · 분(…분) · 반 — 묶음 5개 */
const CLOCK = '(\\d{1,2})(?:\\s*:\\s*(\\d{2})|\\s*(시)(?:\\s*(\\d{1,2})\\s*분|\\s*(반))?)';
/** 시계 하나(시 · : 없이 숫자만도 받음 — 범위에서 때 낱말이 앞에 있을 때만 쓴다) */
const CLOCK_OPT = '(\\d{1,2})(?:\\s*:\\s*(\\d{2})|\\s*(시)(?:\\s*(\\d{1,2})\\s*분|\\s*(반))?)?';
const TIME_RANGE_RE = new RegExp(`(?<![\\d/.])${MARK}\\s*${CLOCK_OPT}\\s*(?:~|-|–|—|부터)\\s*${MARK}\\s*${CLOCK_OPT}(?![\\d/.])`, 'gu');
const TIME_ONE_RE = new RegExp(`(?<![\\d/.])${MARK}\\s*${CLOCK}`, 'gu');

interface Clock {
  h: number;
  m: number;
  mark: string;
}

function clockOf(mark: string | undefined, h: string, mm: string | undefined, min: string | undefined, half: string | undefined): Clock | null {
  const hh = +h;
  const m = mm !== undefined ? +mm : min !== undefined ? +min : half ? 30 : 0;
  if (hh > 24 || m > 59) return null;
  return { h: hh, m, mark: mark ?? '' };
}

/** 시계 → 24시간. 오전/오후 없는 1~9시는 오후로 읽고 짐작 pm(학원 수업 시각 규칙, 계획서 1-4 규칙 3) */
function to24(c: Clock, inherit = ''): { h: number; guess: GuessKind[] } | null {
  const mark = c.mark || inherit;
  let h = c.h;
  const guess: GuessKind[] = [];
  if (PM.includes(mark) || mark === '낮') {
    if (h < 12 && (mark !== '낮' || h <= 6)) h += 12;
  } else if (AM.includes(mark)) {
    if (h === 12) h = 0;
  } else if (h >= 1 && h <= 9) {
    h += 12;
    guess.push('pm');
  }
  if (h > 23) return null;
  return { h, guess };
}

/** quote 속 시각(범위는 { start, end }). "5시~7시" · "17:00-19:00" · "저녁 5~7" · "오전 10시 30분" · "10시반" */
export function timesIn(q: string): (RangeValue | null)[] {
  let s = q.normalize('NFC');
  const found: { at: number; v: RangeValue | null }[] = [];
  // 묶음: 1 때 · 2 시 · 3 :분 · 4 "시" · 5 …분 · 6 반 | 7 때 · 8 시 · 9 :분 · 10 "시" · 11 …분 · 12 반
  for (const m of s.matchAll(TIME_RANGE_RE)) {
    // 시작 · 끝 모두 숫자만이면(시 · : 없음) 앞에 때(오후 · 저녁 …)가 있을 때만 시각으로 본다("1-2" 같은 숫자를 시각으로 읽지 않게)
    const unit = m[3] !== undefined || m[4] !== undefined || m[9] !== undefined || m[10] !== undefined;
    if (!unit && !m[1] && !m[7]) continue;
    const a = clockOf(m[1], m[2], m[3], m[5], m[6]);
    const b = clockOf(m[7], m[8], m[9], m[11], m[12]);
    let v: RangeValue | null = null;
    if (a && b) {
      const s24 = to24(a, b.mark);
      const e24 = to24(b, a.mark);
      if (s24 && e24) {
        let sh = s24.h;
        let sg = s24.guess;
        if (e24.h * 60 + b.m <= sh * 60 + a.m && sg.includes('pm')) {
          sh -= 12;
          sg = ['am'];
        }
        const start = `${pad(sh)}:${pad(a.m)}`;
        const endOk = e24.h * 60 + b.m > sh * 60 + a.m;
        v = { start, end: endOk ? `${pad(e24.h)}:${pad(b.m)}` : '', guess: [...new Set([...sg, ...(endOk ? e24.guess : [])])] };
      }
    }
    found.push({ at: m.index!, v });
    s = s.slice(0, m.index!) + ' '.repeat(m[0].length) + s.slice(m.index! + m[0].length);
  }
  for (const m of s.matchAll(TIME_ONE_RE)) {
    const c = clockOf(m[1], m[2], m[3], m[5], m[6]);
    const t = c ? to24(c) : null;
    found.push({ at: m.index!, v: c && t ? { start: `${pad(t.h)}:${pad(c.m)}`, end: '', guess: t.guess } : null });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.v);
}

const LEVEL: Readonly<Record<string, '초' | '중' | '고'>> = {
  초: '초', 초등: '초', 초등학교: '초', 중: '중', 중등: '중', 중학교: '중', 고: '고', 고등: '고', 고등학교: '고',
};
const LEVEL_MAX = { 초: 6, 중: 3, 고: 3 } as const;
const LEVEL_RANK = { 초: 0, 중: 10, 고: 20 } as const;
const LV = '(초등학교|초등|중학교|중등|고등학교|고등|초|중|고)';
const GRADE_RE = new RegExp(`(?:(예비)\\s*|(?<![가-힣]))${LV}\\s*(\\d)\\s*(?:학년)?(?:\\s*(?:~|-|–)\\s*(?:${LV}\\s*)?(\\d)\\s*(?:학년)?)?`, 'gu');

/** quote 속 학년("중1" · "중1~중2"). 없는 학년 · 순서가 틀린 범위는 null */
export function gradesIn(q: string): ({ value: string; guess: GuessKind[] } | null)[] {
  const out: ({ value: string; guess: GuessKind[] } | null)[] = [];
  for (const m of q.normalize('NFC').matchAll(GRADE_RE)) {
    const l1 = LEVEL[m[2]];
    const n1 = +m[3];
    const guess: GuessKind[] = m[1] ? ['prep'] : [];
    if (n1 < 1 || n1 > LEVEL_MAX[l1]) {
      out.push(null);
      continue;
    }
    if (m[5] === undefined) {
      out.push({ value: `${l1}${n1}`, guess });
      continue;
    }
    const l2 = m[4] ? LEVEL[m[4]] : l1;
    const n2 = +m[5];
    if (n2 < 1 || n2 > LEVEL_MAX[l2] || LEVEL_RANK[l2] + n2 <= LEVEL_RANK[l1] + n1) {
      out.push(null);
      continue;
    }
    out.push({ value: `${l1}${n1}~${l2}${n2}`, guess });
  }
  return out;
}

export const DAY_ORDER = ['월', '화', '수', '목', '금', '토', '일'] as const;
const dayIdx = (d: string) => (DAY_ORDER as readonly string[]).indexOf(d);
const D = '[월화수목금토일]';
const DAY_RUN_RE = new RegExp(`(?<![가-힣\\d])${D}(?:요일)?(?:\\s*(?:,|·|/|및|와|과|~|-)\\s*${D}(?:요일)?|\\s+${D}요일|${D}(?:요일)?)*`, 'gu');

/** quote 속 요일 묶음(차례대로 월~일 순 정리). "화목" · "화,목" · "화요일 목요일" · "월~금" */
export function daysIn(q: string): string[][] {
  const out: string[][] = [];
  const s = q.normalize('NFC');
  for (const m of s.matchAll(DAY_RUN_RE)) {
    const run = m[0];
    const after = s[m.index! + run.length];
    // "요일"의 "일"은 일요일이 아니다
    const list = [...run.replace(/요일/gu, '').matchAll(new RegExp(D, 'gu'))].map((x) => x[0]);
    // 한 글자만 있고 뒤에 한글이 붙으면 요일이 아니다("수학" · "금요" 제외 — "화요일" 은 요일)
    if (list.length === 1 && !run.includes('요일') && after !== undefined && /[가-힣]/u.test(after)) continue;
    let days = list;
    const range = new RegExp(`^(${D})(?:요일)?\\s*[~-]\\s*(${D})(?:요일)?$`, 'u').exec(run);
    if (range) {
      const a = dayIdx(range[1]);
      const b = dayIdx(range[2]);
      if (b <= a) continue;
      days = DAY_ORDER.slice(a, b + 1) as unknown as string[];
    }
    out.push([...new Set(days)].sort((x, y) => dayIdx(x) - dayIdx(y)));
  }
  return out;
}

/** 요일 값 정리(AI 값 "화,목" · ["화","목"] · "화요일, 목요일") */
export function normDays(v: unknown): string[] | null {
  const list = Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(/[\s,·/]+/u) : null;
  if (!list) return null;
  const out = list
    .map((x) => x.trim().replace(/요일$/u, ''))
    .filter(Boolean)
    .flatMap((x) => [...x]);
  if (!out.length || out.some((x) => dayIdx(x) < 0)) return null;
  return [...new Set(out)].sort((a, b) => dayIdx(a) - dayIdx(b));
}

const normTime = (v: unknown) => {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/u.exec(str(v));
  return m && +m[1] <= 23 && +m[2] <= 59 ? `${pad(+m[1])}:${pad(+m[2])}` : null;
};

/** 우리 센터 과목(post-template.ts SUBJECTS 와 같음) */
export const SUBJECTS = ['수학', '과학'] as const;
/** 반 이름에 들면 우리 과목이 아닌 반으로 보는 낱말 */
const OTHER_SUBJECT_RE = /(영어|국어|사회|한국사|코딩|논술|중국어|일본어|독서)/u;

// ── 칸 맞대기 ───────────────────────────────────────

export type FieldKind = 'date' | 'end_date' | 'start_time' | 'end_time' | 'grade' | 'days' | 'subject' | 'capacity' | 'text' | 'class_name';

const EMPTY: FactField = { value: '', quote: '', status: 'empty', guess: [], problem: null };
const emptyOf = (kind: FieldKind): FactField => ({ ...EMPTY, value: kind === 'days' ? [] : '' });
const blankOf = (kind: FieldKind, problem: Problem, quote = ''): FactField => ({ ...emptyOf(kind), quote, problem });

function uniq<V>(vals: V[]): V | null | 'many' {
  const u = vals.filter((v, i) => vals.findIndex((w) => JSON.stringify(w) === JSON.stringify(v)) === i);
  return u.length === 0 ? null : u.length > 1 ? 'many' : u[0];
}

/**
 * 칸 하나 맞대기. claim = AI 의 { value, quote }. 파일 자료(ctx.text '')는 규칙 1 대신 status check.
 * 통과하면 AI 값이 아니라 quote 에서 다시 만든 값을 돌려준다.
 */
export function checkField(kind: FieldKind, claim: unknown, ctx: Pick<VerifyContext, 'source' | 'text' | 'base'>): FactField {
  const c = rec(claim);
  const rawValue = c.value;
  const quote = squash(str(c.quote));
  const given = Array.isArray(rawValue) ? rawValue.map(String).join(',') : str(rawValue);
  if (squash(given) === '' && quote === '') return emptyOf(kind);
  if (!quote) return blankOf(kind, 'no_quote');
  if (chars(quote) > L.quote) return blankOf(kind, 'too_long');
  if (hasPrivacy(quote) || hasPrivacy(given)) return blankOf(kind, 'privacy');
  const file = ctx.source === 'pdf' || ctx.source === 'image';
  if (!file && !inSource(ctx.text, quote)) return blankOf(kind, 'not_in_source');

  let value: string | string[] = '';
  let guess: GuessKind[] = [];
  const done = (v: string | string[], g: GuessKind[] = []): FactField => ({
    value: v,
    quote,
    status: file ? 'check' : g.length ? 'guess' : 'ok',
    guess: g,
    problem: null,
  });

  switch (kind) {
    case 'text':
    case 'class_name': {
      const v = squash(given);
      if (!v) return blankOf(kind, 'unreadable', quote);
      if (chars(v) > L.value) return blankOf(kind, 'too_long', quote);
      if (!quote.includes(v)) return blankOf(kind, 'mismatch', quote);
      if (kind === 'class_name' && OTHER_SUBJECT_RE.test(v)) return blankOf(kind, 'other_subject', quote);
      return { ...done(v), quote: v };
    }
    case 'subject': {
      const v = squash(given);
      if (!(SUBJECTS as readonly string[]).includes(v)) return blankOf(kind, v || OTHER_SUBJECT_RE.test(quote) ? 'other_subject' : 'unreadable', quote);
      if (!quote.includes(v)) return blankOf(kind, 'mismatch', quote);
      return done(v);
    }
    case 'date':
    case 'end_date': {
      const list = datesIn(quote, ctx.base);
      if (list.some((x) => x === null) && !list.some((x) => x !== null)) return blankOf(kind, 'unreadable', quote);
      const ok = list.filter((x): x is RangeValue => x !== null).filter((x) => (kind === 'end_date' ? x.end !== '' : true));
      const d = uniq(ok.map((x) => (kind === 'date' ? x.start : x.end)));
      if (d === null) return blankOf(kind, 'unreadable', quote);
      if (d === 'many') return blankOf(kind, 'ambiguous', quote);
      guess = [...new Set(ok.flatMap((x) => x.guess))];
      if (squash(given) !== d) return blankOf(kind, 'mismatch', quote);
      value = d;
      return done(value, guess);
    }
    case 'start_time':
    case 'end_time': {
      const ok = timesIn(quote)
        .filter((x): x is RangeValue => x !== null)
        .filter((x) => (kind === 'end_time' ? x.end !== '' : true));
      const t = uniq(ok.map((x) => (kind === 'start_time' ? x.start : x.end)));
      if (t === null) return blankOf(kind, 'unreadable', quote);
      if (t === 'many') return blankOf(kind, 'ambiguous', quote);
      guess = [...new Set(ok.flatMap((x) => x.guess))];
      if (normTime(given) !== t) return blankOf(kind, 'mismatch', quote);
      return done(t, guess);
    }
    case 'grade': {
      const list = gradesIn(quote);
      const ok = list.filter((x): x is { value: string; guess: GuessKind[] } => x !== null);
      const g = uniq(ok.map((x) => x.value));
      if (g === null) return blankOf(kind, 'unreadable', quote);
      if (g === 'many') return blankOf(kind, 'ambiguous', quote);
      guess = [...new Set(ok.flatMap((x) => x.guess))];
      if (given.replace(/\s/gu, '') !== g) return blankOf(kind, 'mismatch', quote);
      return done(g, guess);
    }
    case 'days': {
      const d = uniq(daysIn(quote));
      if (d === null) return blankOf(kind, 'unreadable', quote);
      if (d === 'many') return blankOf(kind, 'ambiguous', quote);
      const g = normDays(rawValue);
      if (!g || JSON.stringify(g) !== JSON.stringify(d)) return blankOf(kind, 'mismatch', quote);
      return done(d);
    }
    case 'capacity': {
      const n = uniq([...quote.matchAll(/(\d{1,4})\s*명/gu)].map((m) => String(+m[1])));
      if (n === null) return blankOf(kind, 'unreadable', quote);
      if (n === 'many') return blankOf(kind, 'ambiguous', quote);
      const g = /^\s*(\d{1,4})\s*(?:명)?\s*$/u.exec(given);
      if (!g || String(+g[1]) !== n) return blankOf(kind, 'mismatch', quote);
      return done(n);
    }
  }
}

const CLASS_KIND: Readonly<Record<(typeof CLASS_KEYS)[number], FieldKind>> = {
  name: 'class_name',
  subject: 'subject',
  grade: 'grade',
  days: 'days',
  start_time: 'start_time',
  end_time: 'end_time',
  start_date: 'date',
};
const EVENT_KIND: Readonly<Record<(typeof EVENT_KEYS)[number], FieldKind>> = {
  date: 'date',
  end_date: 'end_date',
  start_time: 'start_time',
  end_time: 'end_time',
  place: 'text',
  target: 'text',
  capacity: 'capacity',
};

const allEmpty = (o: Record<string, FactField>) => Object.values(o).every((f) => f.status === 'empty');

// ── 전체 맞대기 ─────────────────────────────────────

/** 문장 검사 길이(계획서 1-5: 본문 600자 · 문단(소제목 단락) 4개 · 요점 3줄). summary 칸 = 요점을 이은 글 */
export const EXTRACT_TEXT_LIMITS: AiLimits = {
  title: L.title,
  summary: L.points * (L.point + 1),
  heading: L.heading,
  paragraph: L.paragraph,
  paragraphs: L.sections,
  body: L.body,
};

/** 표 머리 칸 이름: 자료에 없어도 되는 길이(숫자 없는 짧은 칸 이름) */
export const HEAD_LABEL_MAX = 12;

const FIELD_NAME: Readonly<Record<AiField, TextHit['field']>> = { title: 'title', summary: 'points', heading: 'heading', body: 'body' };

/** AI 응답(raw) → 정리 · 맞대기 결과 */
export function verifyExtract(raw: unknown, ctx: VerifyContext): VerifyResult {
  const r = rec(raw);
  const file = ctx.source === 'pdf' || ctx.source === 'image';
  const blanked: Blank[] = [];
  let rejectedQuotes = 0;
  const trimmed = { points: 0, sections: 0, tables: 0, rows: 0, cols: 0, classes: 0, dates: 0, omitted: 0 };

  /** 문장 하나: 개인정보면 빈칸 */
  const sentence = (s: unknown, where: string): string => {
    const t = squash(str(s));
    if (hasPrivacy(t)) {
      blanked.push({ where, problem: 'privacy' });
      return '';
    }
    return t;
  };
  /** quote 목록: 자료에 있는 것만(파일이면 모두 남기되 grounded false) */
  const quotesOf = (v: unknown, where: string): { quotes: string[]; grounded: boolean } => {
    const out: string[] = [];
    for (const q of arr(v).slice(0, L.quotes)) {
      const t = squash(str(q));
      if (!t) continue;
      if (chars(t) > L.quote || hasPrivacy(t)) {
        blanked.push({ where, problem: hasPrivacy(t) ? 'privacy' : 'too_long' });
        continue;
      }
      if (!file && !inSource(ctx.text, t)) {
        rejectedQuotes += 1;
        continue;
      }
      if (!out.includes(t)) out.push(t);
    }
    return { quotes: out, grounded: !file && out.length > 0 };
  };

  const kind_suggest: Kind = isKind(r.kind_suggest) ? r.kind_suggest : 'free';
  const title = sentence(r.title, 'title');

  const rawPoints = arr(r.points);
  trimmed.points = Math.max(0, rawPoints.length - L.points);
  const points: Point[] = rawPoints
    .slice(0, L.points)
    .map((p, i) => {
      const o = rec(p);
      return { text: sentence(o.text, `points.${i}`), ...quotesOf(o.quotes, `points.${i}.quotes`) };
    })
    .filter((p) => p.text !== '');

  const rawSections = arr(r.sections);
  trimmed.sections = Math.max(0, rawSections.length - L.sections);
  const sections: Section[] = rawSections
    .slice(0, L.sections)
    .map((s, i) => {
      const o = rec(s);
      const paragraphs = arr(o.paragraphs)
        .slice(0, 2)
        .map((p, k) => sentence(p, `sections.${i}.paragraphs.${k}`))
        .filter(Boolean);
      return { heading: sentence(o.heading, `sections.${i}.heading`), paragraphs, ...quotesOf(o.quotes, `sections.${i}.quotes`) };
    })
    .filter((s) => s.heading !== '' || s.paragraphs.length > 0);

  // 표: 칸마다 자료 글자 그대로여야(글자 자료), 개인정보 · 너무 긴 칸은 빈칸
  const cell = (v: unknown, where: string, head = false): string => {
    const t = squash(str(v));
    if (!t) return '';
    if (hasPrivacy(t)) {
      blanked.push({ where, problem: 'privacy' });
      return '';
    }
    if (chars(t) > L.cell) {
      blanked.push({ where, problem: 'too_long' });
      return '';
    }
    // 머리 칸(칸 이름 "반 · 요일 · 시간")은 사실 값이 아니라 자료에 없어도 된다 — 숫자 없는 짧은 이름만
    if (head && !/\p{N}/u.test(t) && chars(t) <= HEAD_LABEL_MAX) return t;
    if (!file && !inSource(ctx.text, t)) {
      blanked.push({ where, problem: 'not_in_source' });
      rejectedQuotes += 1;
      return '';
    }
    return t;
  };
  const rawTables = arr(r.tables);
  trimmed.tables = Math.max(0, rawTables.length - L.tables);
  const tables: Table[] = rawTables
    .slice(0, L.tables)
    .map((t, ti) => {
      const o = rec(t);
      const rawHead = arr(o.head);
      const rawRows = arr(o.rows);
      trimmed.rows += Math.max(0, rawRows.length - L.rows);
      trimmed.cols += Math.max(0, rawHead.length - L.cols);
      const head = rawHead.slice(0, L.cols).map((h, ci) => cell(h, `tables.${ti}.head.${ci}`, true));
      const rows = rawRows.slice(0, L.rows).map((row, ri) => {
        const cells = arr(row);
        trimmed.cols += Math.max(0, cells.length - L.cols);
        return cells.slice(0, L.cols).map((c, ci) => cell(c, `tables.${ti}.rows.${ri}.${ci}`));
      });
      const capRaw = squash(str(o.caption));
      const caption = chars(capRaw) > L.caption ? '' : sentence(capRaw, `tables.${ti}.caption`);
      return { caption, head, rows: rows.filter((row) => row.some(Boolean)) };
    })
    .filter((t) => t.rows.length > 0);

  // 칸(facts)
  const f = rec(r.facts);
  const note = (where: string, x: FactField) => {
    if (x.problem) {
      blanked.push({ where, problem: x.problem });
      if (x.problem === 'not_in_source') rejectedQuotes += 1;
    }
    return x;
  };
  const rawClasses = arr(f.classes);
  trimmed.classes = Math.max(0, rawClasses.length - L.classes);
  const classes = rawClasses
    .slice(0, L.classes)
    .map((c, i) => {
      const o = rec(c);
      return Object.fromEntries(CLASS_KEYS.map((k) => [k, note(`facts.classes.${i}.${k}`, checkField(CLASS_KIND[k], o[k], ctx))])) as ClassFacts;
    })
    .filter((c) => !allEmpty(c));
  const ev = rec(f.event);
  const eventFacts = Object.fromEntries(EVENT_KEYS.map((k) => [k, note(`facts.event.${k}`, checkField(EVENT_KIND[k], ev[k], ctx))])) as EventFacts;
  const rawDates = arr(f.dates);
  trimmed.dates = Math.max(0, rawDates.length - L.dates);
  const dates: DateFact[] = rawDates
    .slice(0, L.dates)
    .map((d, i) => {
      const o = rec(d);
      return {
        date: note(`facts.dates.${i}.date`, checkField('date', { value: o.date, quote: o.quote }, ctx)),
        label: note(`facts.dates.${i}.label`, checkField('text', { value: o.label, quote: o.quote }, ctx)),
      };
    })
    .filter((d) => d.date.status !== 'empty');

  const rawOmitted = arr(r.omitted);
  trimmed.omitted = Math.max(0, rawOmitted.length - L.omitted);
  const omitted = rawOmitted
    .slice(0, L.omitted)
    .map((o, i) => {
      const t = squash(str(o));
      const cut = chars(t) > L.omittedItem ? [...t].slice(0, L.omittedItem).join('') : t;
      return sentence(cut, `omitted.${i}`);
    })
    .filter(Boolean);

  const extracted: Extracted = {
    kind_suggest,
    title,
    points,
    sections,
    tables,
    facts: { classes, event: allEmpty(eventFacts) ? null : eventFacts, dates },
    omitted,
  };

  // 문장 검사: 자료 글자 그대로인 숫자 · 학년 · 학교 낱말은 허용(파일은 응답의 quote · 표 칸을 "확인 필요" 출처로)
  const allowTerms: AllowSource[] = file
    ? [
        ...[...points.flatMap((p) => p.quotes), ...sections.flatMap((s) => s.quotes)].map((t) => ({ source: '파일에서 읽은 글자', text: t, fromReference: true })),
        ...tables.flatMap((t) => [...t.head, ...t.rows.flat()]).filter(Boolean).map((t) => ({ source: '파일에서 읽은 표', text: t, fromReference: true })),
      ]
    : [{ source: '자료', text: ctx.text }];
  const draft = {
    title,
    summary: points.map((p) => p.text).join(' '),
    body: '',
    sections: sections.map((s) => ({ heading: s.heading, text: s.paragraphs.join('\n\n') })),
  };
  const check: AiCheckResult = aiTextCheck(draft, {
    knownNames: ctx.knownNames,
    notNames: ctx.notNames,
    schoolNames: ctx.schoolNames,
    allowTerms,
    allowGeneric: true,
    limits: EXTRACT_TEXT_LIMITS,
  });
  // 요점 · 소제목 단락이 없는 것은 걸림이 아니다(메모 하나로 칸만 채우는 경우)
  const hits: TextHit[] = check.hits
    .filter((h) => !(h.rule === 'length' && h.match === '비어 있음' && (h.field === 'summary' || (h.field === 'body' && sections.length === 0))))
    .map((h) => ({ rule: h.rule, field: FIELD_NAME[h.field], sentence: h.sentence, match: h.match, why: h.why, level: h.level }));
  points.forEach((p, i) => {
    if (chars(p.text) > L.point) hits.push({ rule: 'length', field: 'points', sentence: p.text, match: `${chars(p.text)}자`, why: `요점 ${i + 1}번째는 ${L.point}자까지입니다.`, level: 'block' });
  });

  // 다른 기관 이름 경고: 자료 · 응답(문장 · 표 · 칸 값)
  const warns: OrgWarn[] = [];
  for (const name of otherOrgs(ctx.text, ctx.ourNames)) warns.push({ rule: 'other_org', where: 'source', match: name, why: OTHER_ORG_WHY });
  const outText = [
    title,
    ...points.map((p) => p.text),
    ...sections.flatMap((s) => [s.heading, ...s.paragraphs]),
    ...tables.flatMap((t) => [t.caption, ...t.head, ...t.rows.flat()]),
    ...classes.flatMap((c) => Object.values(c).map((x) => (Array.isArray(x.value) ? '' : x.value))),
    ...(extracted.facts.event ? Object.values(extracted.facts.event).map((x) => (Array.isArray(x.value) ? '' : x.value)) : []),
    ...dates.map((d) => String(d.label.value)),
  ].join('\n');
  for (const name of otherOrgs(outText, ctx.ourNames)) {
    if (!warns.some((w) => w.match === name)) warns.push({ rule: 'other_org', where: 'output', match: name, why: OTHER_ORG_WHY });
  }

  const passed = hits.every((h) => h.level === 'warn');
  return { extracted, passed, hits, allowed: check.allowed ?? [], warns, blanked, rejected_quotes: rejectedQuotes, trimmed };
}
