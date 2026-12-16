/**
 * 사실 지키기 맞대기 검사(계획서 Rw7Kp3Nx9Bq2Lt5.md 1-4 규칙 1~4 · 1-5 "사실 지키기"). 순수 모듈.
 *
 * AI 응답(정해진 모양이지만 믿지 않는다)을 정리하고 칸마다 맞댄다.
 *   규칙 1  quote 가 가린 자료 글에 글자 그대로 있어야 한다(앞뒤 빈칸 · 줄바꿈 무시, 안쪽 빈칸 덩어리는 하나로 본다). 없으면 그 칸은 빈칸.
 *   규칙 2  값은 AI 값을 믿지 않고 quote 에서 다시 만든다(날짜 · 시각 · 학년 · 요일 · 정원 · 과목). 다시 만든 값과 AI 값이 다르면 빈칸.
 *           글자 칸(반 이름 · 장소 · 대상 · 일정 이름)은 값이 quote 안에 글자 그대로 있어야 한다.
 *           다시 읽기는 브라우저 src/lib/admin/memo-parse.ts 를 글자 그대로 옮긴 memo-rules.ts 의 checkClaim 을 쓴다(화면과 100% 같은 규칙).
 *           날짜는 checkClaim 이 quote 를 느슨하게 읽으므로("1/2 할인" · "1.5등급") 자료 전체를 엄격히 읽은 readMemo 에도 그 자리 날짜가 있어야 한다.
 *   규칙 3  자료에 없는 값(연도 · 오전/오후)은 채우지 않는다. 연도 없는 날짜 · 오전/오후 없는 1~9시만 "짐작"(guess)으로 채운다(노란 칸).
 *   규칙 4  과목이 수학 · 과학이 아니면 빈칸. 반 이름에 다른 과목 낱말(영어 · 역사 …)이 있어도 빈칸.
 * 그리고
 *   - 개인정보 모양(전화 · 이메일 · 주민번호 · 호칭 붙은 이름 · 자료에서 잡은 이름 · 이름 의심) · 가린 표시([전화번호] · [학생] …)가 든 칸 · 문장은 빈칸으로 만든다(어느 자료든).
 *     PDF · 사진은 보내기 전에 가리지 못하므로 이것이 유일한 막이다(계획서 1-5 "개인정보").
 *   - 표 이름 · 표 머리 · 표 칸 · 칸 값 · quote · 뺀 것도 보이지 않는 글자(방향 바꾸기 포함) · 금지 문구 · 본사 실적 모양을 본다(걸리면 빈칸).
 *     표 머리는 서식도, 표 이름은 원칙 1(자료에 없는 숫자 · 학년 · 학교 등)도 본다.
 *   - 우리 센터 밖의 "~학원 · ~아카데미 · ~교습소" 모양 이름은 경고(warn)한다(자료 · 응답 둘 다, 막지 않음).
 *   - 문장(제목 · 요점 · 소제목 · 단락)은 aiTextCheck 로 본다: 원칙 1 + 금지 문구(findBanned) + 개인정보 모양 + 본사 실적 + 길이.
 *     숫자 · 학년 · 학교 이름 낱말은 자료에 글자 그대로 있으면 허용(allowTerms — 입시정보와 같은 방식). 날짜 · 시각 · 수량 모양은 허용하지 않는다.
 *   - PDF · 사진은 맞댈 자료 글이 없다: 규칙 1 을 할 수 없으므로 칸은 비우지 않되 "확인 필요"(status check)로 표시하고, 규칙 2~4 · 개인정보는 그대로 건다.
 *   - 상한(요점 3 · 소제목 4 · 표 2 · 표 줄 12 · 칸 6 · 반 20 · 일정 30 · 뺀 것 20)을 넘는 것은 버리고 수를 남긴다.
 */
import { aiTextCheck, maskInput, type AiCheckResult, type AiField, type AiLimits, type AiRule, type AllowSource, type AllowedHit } from '../_shared/ai-guard.ts';
import { findBanned } from '../_shared/content-rules.ts';
import { emailPattern, phonePattern, rrnPattern } from '../_shared/privacy-patterns.ts';
import { hasBidiControl, stripHidden } from '../_shared/text-guard.ts';
import { EXTRACT_LIMITS as L, isKind, type Kind, type SourceType } from './config.ts';
import { checkClaim, readMemo, type ClaimField, type GuessKind } from './memo-rules.ts';
import { CLASS_KEYS, EVENT_KEYS } from './prompt.ts';

// ── 모양 ─────────────────────────────────────────────

export type { GuessKind };
/** 짐작 표시 옆 쉬운 말(memo-rules GUESS_TEXT 와 같은 뜻, "메모" 대신 "자료") */
export const GUESS_TEXT: Readonly<Record<GuessKind, string>> = {
  year: '자료에 연도가 없어 오늘 뒤 가장 가까운 날로 읽었습니다.',
  pm: '자료에 오전 · 오후가 없어 오후로 읽었습니다.',
  am: '오후로 읽으면 끝 시간이 시작보다 앞서 오전으로 읽었습니다.',
  approx: '"쯤" 처럼 어림해 적은 값입니다.',
  shared: '여러 반 앞에 한 번 적힌 값이라 이 반에도 넣었습니다.',
  prep: '"예비" 학년입니다. 수업할 때의 학년이 맞는지 확인하세요.',
  weekday: '자료에 적힌 요일과 날짜의 요일이 다릅니다.',
  kind: '한 줄에 종류 낱말이 여럿이거나 "아님" 같은 말이 있어 종류를 짐작했습니다.',
};

export type Problem =
  | 'no_quote'
  | 'not_in_source'
  | 'unreadable'
  | 'ambiguous'
  | 'mismatch'
  | 'other_subject'
  | 'privacy'
  | 'too_long'
  | 'hidden'
  | 'banned'
  | 'hq_result'
  | 'format'
  | 'principle';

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
  hidden: '보이지 않는 글자(글자 방향을 바꾸는 문자 포함)가 들어 있어 비워 두었습니다.',
  banned: '쓰지 않는 문구가 들어 있어 비워 두었습니다.',
  hq_result: '본사 · 전국 실적으로 보이는 내용이라 비워 두었습니다.',
  format: '서식 · 주소 · 이모지 같은 글자가 들어 있어 비워 두었습니다.',
  principle: '자료에 없는 숫자 · 날짜 · 학년 · 학교 같은 글자가 들어 있어 비워 두었습니다.',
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
  /** 자료에서 잡은 사람 이름(maskInput names) — 응답에 다시 나오면 빈칸 */
  knownNames?: readonly string[];
  /** 사람이 "이름이 아닙니다"라고 답한 말 — 이름 의심에서 뺀다 */
  notNames?: readonly string[];
}

type NameCtx = Pick<VerifyContext, 'knownNames' | 'notNames'>;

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

/**
 * 개인정보 모양이 있나: 전화 · 이메일 · 주민번호 · 가린 표시 · 호칭 붙은 사람 이름 · 자료에서 잡은 이름(knownNames) ·
 * 사람 이름 의심(maskInput suspects — "이름이 아닙니다" 답(notNames)은 뺀다).
 */
export function hasPrivacy(s: string, ctx: NameCtx = {}): boolean {
  if (!s) return false;
  if (MASK_TOKEN_RE.test(s)) return true;
  if (rrnPattern().test(s) || emailPattern().test(s) || phonePattern().test(s)) return true;
  const m = maskInput(s, { names: ctx.knownNames ?? [], notNames: ctx.notNames ?? [] });
  if (m.masked > 0) return true;
  const not = new Set((ctx.notNames ?? []).map((n) => n.normalize('NFC')));
  return m.suspects.some((x) => !not.has(x.text));
}

// ── 글자 막이(보이지 않는 글자 · 금지 문구 · 본사 실적 · 서식 · 원칙 1) ─────

/** 한글 · 점자 채움 문자(ai-guard FILLER_RE 와 같은 글자 — 그 파일은 내보내지 않는다) */
const FILLER_RE = /[ᅟᅠㅤﾠ⠀]/u;
/** 본사 실적 모양을 볼 때만 aiTextCheck 를 부른다(ai-guard HQ_RE 의 앞말과 같은 낱말) */
const HQ_WORD_RE = /와이즈만|본사|전국/u;

/**
 * 짧은 글 하나의 막이 검사. 걸리면 빈칸 이유, 아니면 null.
 *   value   — 표 칸 · 칸 값 · quote · 뺀 것: 보이지 않는 글자 · 금지 문구 · 본사 실적
 *   label   — 표 머리: value + 서식(aiTextCheck ⑧) · 개인정보 모양
 *   caption — 표 이름: label + 원칙 1(자료에 없는 숫자 · 날짜 · 학년 · 학교 …, allowTerms 로 자료 글자는 허용)
 */
export function guardProblem(s: string, level: 'value' | 'label' | 'caption', opts: NameCtx & { schoolNames?: readonly string[]; allowTerms?: readonly AllowSource[] } = {}): Problem | null {
  if (!s) return null;
  const raw = s.normalize('NFC');
  const clean = stripHidden(raw);
  if (clean !== raw || hasBidiControl(raw) || FILLER_RE.test(raw)) return 'hidden';
  const banned = findBanned(clean).length > 0;
  if (level === 'value' && !HQ_WORD_RE.test(clean)) return banned ? 'banned' : null;
  const check = aiTextCheck(
    { title: clean, summary: '', body: '' },
    { knownNames: opts.knownNames, notNames: opts.notNames, schoolNames: opts.schoolNames, allowTerms: opts.allowTerms ?? [], allowGeneric: true, limits: EXTRACT_TEXT_LIMITS },
  );
  const hits = check.hits.filter((h) => h.field === 'title' && h.level === 'block' && h.rule !== 'length');
  const has = (rule: AiRule) => hits.some((h) => h.rule === rule);
  if (has('hq_result')) return 'hq_result';
  if (banned) return 'banned';
  if (level === 'value') return null;
  if (has('privacy') || has('person_name')) return 'privacy';
  if (has('format')) return 'format';
  if (level === 'label') return null;
  return hits.length > 0 ? 'principle' : null;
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

// ── 칸 맞대기(memo-rules checkClaim) ─────────────────

/** 우리 센터 과목(post-template.ts SUBJECTS 와 같음) */
export const SUBJECTS = ['수학', '과학'] as const;
/** 우리 과목이 아닌 과목 낱말(memo-rules.ts OTHER_SUBJECT_WORD 와 같은 목록 — 그 파일은 원본 그대로라 내보내지 않는다) */
const OTHER_SUBJECT_WORD = /^(?:영어|국어|사회|코딩|논술|한국사|역사|일본어|중국어|독서)/u;
/** 반 이름 낱말 앞의 학년(중1 · 예비중1 · 중1~2) */
const LEAD_GRADE_RE = /^(?:예비)?(?:초등|중등|고등|초|중|고)\d(?:\s*[~,\-]\s*(?:초|중|고)?\d)*/u;

export type FieldKind = 'date' | 'end_date' | 'start_time' | 'end_time' | 'grade' | 'days' | 'subject' | 'capacity' | 'text' | 'class_name' | 'label';

/** 이 파일의 칸 종류 → memo-rules checkClaim 칸 */
const CLAIM_FIELD: Readonly<Record<FieldKind, ClaimField>> = {
  date: 'start_date',
  end_date: 'end_date',
  start_time: 'start_time',
  end_time: 'end_time',
  grade: 'grade',
  days: 'days',
  subject: 'subject',
  capacity: 'capacity',
  text: 'place',
  class_name: 'name',
  label: 'title',
};
const TEXT_KINDS: ReadonlySet<FieldKind> = new Set(['text', 'class_name', 'label']);

const EMPTY: FactField = { value: '', quote: '', status: 'empty', guess: [], problem: null };
const emptyOf = (kind: FieldKind): FactField => ({ ...EMPTY, value: kind === 'days' ? [] : '' });
const blankOf = (kind: FieldKind, problem: Problem, quote = ''): FactField => ({ ...emptyOf(kind), quote, problem });

const readAll = (memo: string, base: string) => readMemo(memo, { base, limit: memo.length + 1 });

/** 글에 우리 과목이 아닌 과목이 있나(memo-rules 가 otherSubject 로 읽지 않은 곳) */
function otherSubjectIn(s: string, base: string): boolean {
  return readAll(s, base).unread.some((u) => u.reason === 'otherSubject');
}

/** 반 이름이 다른 과목 반인가("중1 역사반" · "영어 심화반"). "외국어고 대비 수학반" 은 아니다 */
export function otherSubjectName(name: string, base: string): boolean {
  if (otherSubjectIn(name, base)) return true;
  return name.split(/\s+/u).some((tok) => OTHER_SUBJECT_WORD.test(tok.replace(LEAD_GRADE_RE, '')));
}

/**
 * 칸 하나 맞대기. claim = AI 의 { value, quote }. 파일 자료(ctx.text '')는 규칙 1 대신 status check(quote 자체를 자료로 다시 읽는다).
 * 통과하면 AI 값이 아니라 memo-rules checkClaim 이 quote 에서 다시 만든 값을 돌려준다.
 */
export function checkField(kind: FieldKind, claim: unknown, ctx: Pick<VerifyContext, 'source' | 'text' | 'base' | 'knownNames' | 'notNames' | 'schoolNames'>): FactField {
  const c = rec(claim);
  const rawValue = c.value;
  const rawQuote = str(c.quote).normalize('NFC');
  const given = Array.isArray(rawValue)
    ? rawValue.map(String).join(',')
    : typeof rawValue === 'string' || typeof rawValue === 'number'
      ? String(rawValue).normalize('NFC')
      : '';
  if (squash(given) === '' && squash(rawQuote) === '') return emptyOf(kind);
  if (!squash(rawQuote)) return blankOf(kind, 'no_quote');
  const guard = guardProblem(given, 'value', ctx) ?? guardProblem(rawQuote, 'value', ctx);
  if (guard) return blankOf(kind, guard);
  const quote = squash(rawQuote);
  if (chars(quote) > L.quote) return blankOf(kind, 'too_long');
  if (hasPrivacy(quote, ctx) || hasPrivacy(given, ctx)) return blankOf(kind, 'privacy');
  if (TEXT_KINDS.has(kind) && chars(squash(given)) > L.value) return blankOf(kind, 'too_long', quote);
  if (kind === 'subject' && squash(given) && !(SUBJECTS as readonly string[]).includes(squash(given))) return blankOf(kind, 'other_subject', quote);

  const file = ctx.source === 'pdf' || ctx.source === 'image';
  let memo: string;
  if (file) memo = quote;
  else {
    const src = ctx.text.normalize('NFC');
    if (src.includes(quote)) memo = src;
    else if (inSource(src, quote)) memo = squash(src);
    else return blankOf(kind, 'not_in_source');
  }
  const value = typeof rawValue === 'string' ? squash(rawValue) : rawValue;
  const r = checkClaim(memo, CLAIM_FIELD[kind], { value, quote }, { base: ctx.base });
  if (!r.ok) {
    if (kind === 'subject' && r.problem === 'unreadable' && otherSubjectIn(quote, ctx.base)) return blankOf(kind, 'other_subject', quote);
    return blankOf(kind, r.problem === 'not_in_memo' ? 'not_in_source' : r.problem, quote);
  }
  // 날짜: checkClaim 은 quote 를 느슨하게 읽는다 — 자료 전체를 엄격히 읽어도 그 자리에 같은 날짜가 있어야 한다
  if (kind === 'date' || kind === 'end_date') {
    const strict = readAll(memo, ctx.base).dates.some((f) => f.start < r.end && f.end > r.start && (f.value.start === r.value || f.value.end === r.value));
    if (!strict) return blankOf(kind, 'unreadable', quote);
  }
  if (kind === 'class_name' && otherSubjectName(String(r.value), ctx.base)) return blankOf(kind, 'other_subject', quote);
  return {
    value: r.value,
    quote: squash(r.quote),
    status: file ? 'check' : r.guess.length ? 'guess' : 'ok',
    guess: r.guess,
    problem: null,
  };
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

  /** 문장 하나: 개인정보(자료에서 잡은 이름 · 이름 의심 포함)면 빈칸 */
  const sentence = (s: unknown, where: string): string => {
    const t = squash(str(s));
    if (hasPrivacy(t, ctx)) {
      blanked.push({ where, problem: 'privacy' });
      return '';
    }
    return t;
  };
  /** 짧은 글 막이: 걸리면 빈칸 기록 후 true */
  const guarded = (raw: string, where: string, level: 'value' | 'label' | 'caption', allowTerms?: readonly AllowSource[]): boolean => {
    const p = guardProblem(raw, level, { ...ctx, allowTerms });
    if (!p) return false;
    blanked.push({ where, problem: p });
    return true;
  };
  /** quote 목록: 자료에 있는 것만(파일이면 모두 남기되 grounded false) */
  const quotesOf = (v: unknown, where: string): { quotes: string[]; grounded: boolean } => {
    const out: string[] = [];
    for (const q of arr(v).slice(0, L.quotes)) {
      if (guarded(str(q), where, 'value')) continue;
      const t = squash(str(q));
      if (!t) continue;
      if (chars(t) > L.quote || hasPrivacy(t, ctx)) {
        blanked.push({ where, problem: hasPrivacy(t, ctx) ? 'privacy' : 'too_long' });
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

  // 표: 칸마다 자료 글자 그대로여야(글자 자료), 개인정보 · 너무 긴 칸 · 보이지 않는 글자 · 금지 문구 · 본사 실적(머리는 서식도)은 빈칸
  const cell = (v: unknown, where: string, head = false): string => {
    if (guarded(str(v), where, head ? 'label' : 'value')) return '';
    const t = squash(str(v));
    if (!t) return '';
    if (hasPrivacy(t, ctx)) {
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
      // 표 이름: 길이 · 개인정보 · 막이(원칙 1 포함 — 자료(파일이면 이 표 칸 · quote) 글자 그대로인 숫자 · 학년 · 학교만 허용)
      const where = `tables.${ti}.caption`;
      const capRaw = str(o.caption).replace(/[\r\n\t]+/gu, ' ');
      const capAllow: AllowSource[] = file
        ? [...head, ...rows.flat(), ...points.flatMap((p) => p.quotes), ...sections.flatMap((s) => s.quotes)].filter(Boolean).map((x) => ({ source: '파일에서 읽은 글자', text: x, fromReference: true }))
        : [{ source: '자료', text: ctx.text }];
      let caption = '';
      if (squash(capRaw) === '') caption = '';
      else if (chars(squash(capRaw)) > L.caption) blanked.push({ where, problem: 'too_long' });
      else if (!guarded(capRaw, where, 'caption', capAllow)) caption = sentence(capRaw, where);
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
        label: note(`facts.dates.${i}.label`, checkField('label', { value: o.label, quote: o.quote }, ctx)),
      };
    })
    .filter((d) => d.date.status !== 'empty');

  const rawOmitted = arr(r.omitted);
  trimmed.omitted = Math.max(0, rawOmitted.length - L.omitted);
  const omitted = rawOmitted
    .slice(0, L.omitted)
    .map((o, i) => {
      if (guarded(str(o), `omitted.${i}`, 'value')) return '';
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
