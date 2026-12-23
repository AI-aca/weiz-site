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
 *   - 글자 + 파일(ctx.files): quote · 표 칸 · 칸 quote 마다 나눈다 — 글자 자료에 있으면 ok, 없으면 파일에서 읽은 것으로 보고 "확인 필요"(check ·
 *     요점 file_quotes · 표 file_cells). 글자만이면 지금처럼 자료에 없는 것은 빈칸(계획서 Mf8Qz3Lk6Rt2Wn9 4절 · #162 검토 권고 1).
 *   - 상한(요점 3 · 소제목 4 · 표 2 · 표 줄 12 · 칸 6 · 반 40 · 일정 30 · 뺀 것 20)을 넘는 것은 글에 넣지 않고 수를 남긴다(trimmed).
 *     넘친 표 · 표 줄 · 반은 같은 맞대기를 거쳐 extra 로 돌려준다(EXTRA_LIMITS 까지 — 계획서 3절 (다)).
 *
 * 문장 하나만 빼기(계획서 2절 · 9절): 제목 · 요점 하나 · 소제목 하나 · 단락 하나를 따로 aiTextCheck(길이 빼고) + 말투(해요체 · 금지 부탁 어미 ·
 * 과장 낱말 — ai-write toneGuard 와 같은 걸림)로 보고, 걸린 것만 빼서 dropped 로 돌려준다(개인정보 · 본사 실적 · 보이지 않는 글자는 글자 없이 까닭만).
 * 남은 글을 다시 aiTextCheck 로 봐 막는 걸림이 없으면 passed. 길이 걸림은 빼지 않고 지금처럼 불합격.
 * 이름 의심(파일 자료가 있을 때만 — 계획서 8절): 확실 이름은 지금처럼 비우고, 의심만 든 문장 · 표 칸 · 칸은 비운 채(pending_name)
 * name_suspects 로 돌려준다(이름이 아니라는 답이면 화면이 돌려받은 글 · 칸을 넣는다). 글자만인 자료는 보내기 전에 이미 물었으므로 지금처럼 비운다.
 */
import { aiTextCheck, maskInput, type AiCheckResult, type AiField, type AiLimits, type AiRule, type AllowSource, type AllowedHit } from '../_shared/ai-guard.ts';
import { findBanned } from '../_shared/content-rules.ts';
import { emailPattern, phonePattern, rrnPattern } from '../_shared/privacy-patterns.ts';
import { hasBidiControl, stripHidden } from '../_shared/text-guard.ts';
import { findExaggeration, stripToneHidden, toneCheck, type ToneGenre } from '../_shared/tone.ts';
import { EXTRACT_LIMITS as L, isKind, isTextSource, type Kind, type SourceType } from './config.ts';
import { checkClaim, readMemo, type ClaimField, type GuessKind } from './memo-rules.ts';
import { CLASS_KEYS, EVENT_KEYS, genreOfKind } from './prompt.ts';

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
  title: '자료 한 줄에서 날짜 · 시각 · 장소 같은 값을 빼고 행사 이름만 남겨 제목으로 넣었습니다.',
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
  | 'principle'
  | 'pending_name';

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
  pending_name: '사람 이름인지 확인할 낱말이 있어 비워 두었습니다. 이름이 아니라고 답하면 채웁니다.',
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
  /**
   * 범위 일정의 끝 날짜("2/9~2/11 설 연휴 휴원" → 2027-02-11 — 실제 시험 12-23 F6, PR 325 채점 "범위의 첫날만 남김").
   * AI 응답 모양은 그대로(시작 날짜 한 줄)이고, 서버가 그 줄의 quote 를 다시 읽어 범위 하나이고 시작이 date 와 같을 때만 끝 날짜를 같은 맞대기(checkField end_date)로 채운다(rangeEnd). 아니면 빈 칸.
   */
  end_date: FactField;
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
  /** 글자 + 파일: 글자 자료에 없어 파일에서 읽은 것으로 본 quote(확인 필요). 글자 + 파일일 때만 있다 */
  file_quotes?: string[];
}

export interface Section {
  heading: string;
  paragraphs: string[];
  quotes: string[];
  grounded: boolean;
  file_quotes?: string[];
}

export interface Table {
  caption: string;
  head: string[];
  rows: string[][];
  /** 글자 + 파일: 글자 자료에 없어 파일에서 읽은 것으로 본 칸 [줄, 칸](머리는 줄 -1). 글자 + 파일이고 그런 칸이 있을 때만 있다 */
  file_cells?: [number, number][];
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

/** 검사에 걸려 뺀 문장 하나(제목 · 요점 · 소제목 · 단락). 개인정보 · 본사 실적 · 보이지 않는 글자는 text · match 를 비운다 */
export interface Dropped {
  /** title · points.i · sections.i.heading · sections.i.paragraphs.k (AI 응답의 차례) */
  where: string;
  text: string;
  rule: string;
  match: string;
  why: string;
}
/** 검사에 걸린 문장을 빼고 나니 제목 · 요점 · 단락이 모두 없을 때(불합격) */
export const NOTHING_LEFT_WHY = '검사에 걸린 문장을 빼고 나니 남은 글이 없습니다. 자료를 고치거나 직접 써 주세요.';
/** 뺀 문장의 글자를 돌려주지 않는 걸림(지금 hits 를 기록에 남기지 않는 원칙과 같음) */
export const HIDDEN_DROP_RULES: ReadonlySet<string> = new Set(['privacy', 'person_name', 'hq_result', 'hidden']);

/** 파일 자료에서 이름 의심만 든 문장 · 표 칸 · 칸(비워 둠). 이름이 아니라는 답이면 text(문장 · 표 칸) 또는 field(칸)를 넣는다 */
export interface NameSuspectOut {
  where: string;
  words: string[];
  text?: string;
  field?: FactField;
}

/** 상한을 넘어 글에 넣지 않은 것(같은 맞대기를 거친 것만). 화면 "글에 넣지 않은 것"에서 [글에 넣기] */
export interface Extra {
  /** 3번째 표부터 */
  tables: Table[];
  /** 앞 표(0 · 1)의 12줄 넘는 줄 */
  rows: { table: number; rows: string[][] }[];
  /** 40개 넘는 반 */
  classes: ClassFacts[];
}
/** extra 로 돌려줄 상한(응답 크기 막이) */
export const EXTRA_LIMITS = { tables: 4, rows: 40, classes: 40 } as const;

export interface VerifyResult {
  extracted: Extracted;
  passed: boolean;
  /** 문장 검사 걸림(막는 것 + 의심) — 뺀 문장의 걸림은 dropped 로 */
  hits: TextHit[];
  /** 자료 글자로 허용한 낱말 */
  allowed: readonly AllowedHit[];
  warns: OrgWarn[];
  blanked: Blank[];
  /** 검사에 걸려 뺀 문장 */
  dropped: Dropped[];
  /** 파일 자료의 이름 의심(물어볼 것) */
  name_suspects: NameSuspectOut[];
  /** 상한을 넘어 글에 넣지 않은 표 · 표 줄 · 반 */
  extra: Extra;
  /** 자료에 없던 quote 수(규칙 1 로 버린 것 — 지어낸 값이 칸에 들어가지 않은 수) */
  rejected_quotes: number;
  /** 상한을 넘은 수(넘친 표 · 줄 · 반은 extra 에도 있다) */
  trimmed: { points: number; sections: number; tables: number; rows: number; cols: number; classes: number; dates: number; omitted: number };
}

export interface VerifyContext {
  source: SourceType;
  /** 가린 자료 글(파일이면 '') */
  text: string;
  /** 글자 자료와 함께 파일 조각도 보냈나(글자 + 파일). PDF · 사진 자료(source pdf · image)는 주지 않아도 파일로 본다 */
  files?: boolean;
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

/** 자료 모양: 파일만(PDF · 사진) · 파일이 있음(파일만 또는 글자 + 파일) · 글자 + 파일 */
function sourceShape(ctx: Pick<VerifyContext, 'source' | 'files'>): { fileOnly: boolean; withFiles: boolean; mixed: boolean } {
  const fileOnly = !isTextSource(ctx.source);
  const mixed = !fileOnly && ctx.files === true;
  return { fileOnly, withFiles: fileOnly || mixed, mixed };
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

/**
 * 개인정보 모양이 있나: 전화 · 이메일 · 주민번호 · 가린 표시 · 호칭 붙은 사람 이름 · 자료에서 잡은 이름(knownNames) ·
 * 사람 이름 의심(maskInput suspects — "이름이 아닙니다" 답(notNames)은 뺀다).
 */
export function hasPrivacy(s: string, ctx: NameCtx = {}): boolean {
  return privacyOf(s, ctx) !== null;
}

/** 개인정보 종류: sure = 전화 · 이메일 · 주민번호 · 가린 표시 · 확실 이름, suspect = 이름 의심만(words — "이름이 아닙니다" 답은 뺀다) */
export type PrivacyFound = { kind: 'sure' } | { kind: 'suspect'; words: string[] };

export function privacyOf(s: string, ctx: NameCtx = {}): PrivacyFound | null {
  if (!s) return null;
  if (MASK_TOKEN_RE.test(s)) return { kind: 'sure' };
  if (rrnPattern().test(s) || emailPattern().test(s) || phonePattern().test(s)) return { kind: 'sure' };
  const m = maskInput(s, { names: ctx.knownNames ?? [], notNames: ctx.notNames ?? [] });
  if (m.masked > 0) return { kind: 'sure' };
  const not = new Set((ctx.notNames ?? []).map((n) => n.normalize('NFC')));
  const words = [...new Set(m.suspects.map((x) => x.text).filter((w) => !not.has(w)))];
  return words.length ? { kind: 'suspect', words } : null;
}

/** 두 글의 개인정보를 합친다(하나라도 확실이면 확실, 아니면 의심 낱말을 모음) */
function privacyOfAll(list: readonly string[], ctx: NameCtx): PrivacyFound | null {
  const words: string[] = [];
  for (const s of list) {
    const p = privacyOf(s, ctx);
    if (!p) continue;
    if (p.kind === 'sure') return p;
    for (const w of p.words) if (!words.includes(w)) words.push(w);
  }
  return words.length ? { kind: 'suspect', words } : null;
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

/** AI 가 준 월 · 일만(03-02 · 3-2 · 3.2 · 3/2) */
const MONTH_DAY_RE = /^(\d{1,2})[-./](\d{1,2})$/u;

/**
 * 연도 없는 날짜 채우기(방안 A — 실제 시험 1판 결함 3). quote 에 날짜가 하나뿐이고 그 날짜에 연도가 없을 때(guess year)만,
 * AI 값이 빈 글이거나 MM-DD 로 그 날짜의 월 · 일과 같으면 다시 읽은 YYYY-MM-DD 를 돌려준다. 아니면 null(지어낸 연도 2026-03-02 는 그대로 mismatch).
 */
function yearlessDate(kind: 'date' | 'end_date', quote: string, given: string, base: string): string | null {
  const dates = readAll(quote, base).dates;
  if (dates.length !== 1 || !dates[0].guess.includes('year')) return null;
  const derived = kind === 'date' ? dates[0].value.start : dates[0].value.end;
  if (!derived) return null;
  const g = squash(given);
  if (g === '') return derived;
  const m = MONTH_DAY_RE.exec(g);
  return m && +m[1] === +derived.slice(5, 7) && +m[2] === +derived.slice(8, 10) ? derived : null;
}

/**
 * 일정 줄의 끝 날짜(DateFact.end_date). 시작 날짜 칸이 통과했고, 그 quote 를 다시 읽은 날짜가 범위 하나(시작 ≠ 끝)이며 시작이 칸 값과 같을 때만
 * 끝 날짜를 같은 quote 로 checkField(end_date) 한다 — 자료 글자에서 읽은 값만(지어낸 끝 날짜 없음). 통과하지 못하면 빈 칸(시작 날짜 칸은 그대로).
 */
export function rangeEnd(date: FactField, ctx: Pick<VerifyContext, 'source' | 'files' | 'text' | 'base' | 'knownNames' | 'notNames' | 'schoolNames'>): FactField {
  if (date.problem !== null || date.status === 'empty' || typeof date.value !== 'string' || !date.quote) return emptyOf('end_date');
  const read = readAll(date.quote, ctx.base).dates;
  if (read.length !== 1) return emptyOf('end_date');
  const { start, end } = read[0].value;
  if (!end || start !== date.value || end === start) return emptyOf('end_date');
  const f = checkField('end_date', { value: end, quote: date.quote }, ctx);
  return f.problem === null && f.status !== 'empty' ? f : emptyOf('end_date');
}

/** 범위 기호 하나로(~ 〜 ∼ ～ – — -) */
const RANGE_MARK = /[~〜∼～–—-]/u;

/** 물결표 · 줄표 뒤가 비어 있지 않으면 범위가 이어지는 것(줄표는 뒤가 학년일 때만 — "본관 - 3층"은 범위가 아님) */
const RANGE_GOES_ON = /^\s*(?:학년)?\s*(?:[~〜∼～]\s*[\p{L}\p{N}]|[–—-]\s*(?:예비\s?)?(?:초|중|고)|부터|이상|이하|이전|이후|미만|초과)/u;
/** 앞에 범위의 시작이 있음("초5 ~ 중1"의 "중1", "초5부터 중1까지"의 "중1") */
const RANGE_CAME_BEFORE = /(?:[\p{L}\p{N}]\s*[~〜∼～]|(?:(?:초|중|고)\s*\d|등부)\s*[–—-]|부터)\s*$/u;

/**
 * 띄어 쓴 숫자를 가운데에서 자른 값인가: 숫자로 끝난 값 뒤에 한두 자리 숫자가 홀로 이어짐("초 1 0"의 "초 1" — PR 339 재채점 −1).
 * 이어진 숫자에 다른 말이 붙어 있으면("중1 12명" · "중1 3층") 다른 값이다. 0 으로 시작하는 숫자는 언제나 앞 숫자의 뒷자리로 본다.
 */
function digitCutAfter(value: string, after: string): boolean {
  if (!/\p{N}$/u.test(value)) return false;
  return /^\p{N}/u.test(after) || /^\s+0/u.test(after) || /^\s+\p{N}{1,2}(?![\p{L}\p{N}:/.])/u.test(after);
}

/**
 * 글자로 끝난 값 바로 뒤의 말이 뜻을 바꾸지 않는 토씨인가("고등부까지" · "센터에서" · "센터입니다"). 토씨 뒤에서 낱말이 끝나야 한다.
 *   - "까지"는 범위 값일 때만("초1~고등부"+까지 = 같은 범위, "중등부"+까지 = 다른 뜻).
 *   - 은 · 을은 받침 뒤, 는 · 를은 받침 없는 글자 뒤에서만(이름의 한 글자를 토씨로 보지 않게). 도 · 로 · 이 · 가 · 과는 이름에도 쓰여("송도" · "종로") 넣지 않는다.
 */
function sameMeaningTail(value: string, after: string): boolean {
  const m = /^(까지입니다|까지|입니다|에서는|에서|에게|에는|에|은|을|는|를)(?![\p{L}\p{N}])/u.exec(after)?.[1];
  if (!m) return false;
  if (m.startsWith('까지')) return RANGE_MARK.test(value);
  const code = (value.at(-1) ?? '').charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return false;
  const batchim = code % 28 > 0;
  if (m === '은' || m === '을') return batchim;
  if (m === '는' || m === '를') return !batchim;
  return true;
}

/**
 * 글자 칸 값이 quote 와 빈칸 · 범위 기호만 다를 때("초5~중1" ↔ "초5 ~ 중1" — 실제 시험 12-23 밤 F14 대상) quote 안의 그 글자 그대로를 돌려준다.
 * 나머지 글자는 차례까지 모두 같아야 한다. 잘린 값은 받지 않는다: 낱말 가운데에서 시작 · 끝남("초5~중" ↔ "중1" · "중1" ↔ "중12" · "초1" ↔ "초 1 0"),
 * 범위 기호로 시작 · 끝남("초5~" · "-"), 범위의 한쪽만("초5" ↔ "초 5 ~ 중1" · "초 5부터").
 * 숫자 뒤에 붙은 말("중1까지" · "중1학생")과 글자 뒤의 토씨("고등부까지" · "센터에서" — sameMeaningTail)는 끊어도 된다. 아니면 null(지금처럼 비움).
 */
function sameTextInQuote(value: string, quote: string): string | null {
  const plain = (s: string) => [...s].map((c, i) => ({ c: RANGE_MARK.test(c) ? '~' : c, i })).filter((x) => !/\s/u.test(x.c));
  const q = plain(quote);
  const v = plain(value).map((x) => x.c);
  if (!v.length || v[0] === '~' || v[v.length - 1] === '~') return null;
  const all = [...quote];
  const word = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  const digit = (c: string | undefined) => c !== undefined && /\p{N}/u.test(c);
  for (let k = 0; k + v.length <= q.length; k += 1) {
    if (!v.every((c, j) => q[k + j].c === c)) continue;
    const from = q[k].i;
    const to = q[k + v.length - 1].i;
    const got = all.slice(from, to + 1).join('');
    const before = all.slice(0, from).join('');
    const after = all.slice(to + 1).join('');
    if (word(all[from]) && word(all[from - 1])) continue;
    if (digit(all[from]) && digit(q[k - 1]?.c)) continue;
    if (digitCutAfter(got, after) || RANGE_GOES_ON.test(after) || RANGE_CAME_BEFORE.test(before)) continue;
    if (!digit(all[to]) && word(all[to]) && word(all[to + 1]) && !sameMeaningTail(got, after)) continue;
    return got;
  }
  return null;
}

/** 띄어쓰기까지 quote 와 같은 값도 숫자 가운데에서 잘렸으면 받지 않는다("초 1" ↔ "초 1 0"). 잘리지 않은 자리가 하나라도 있으면 받는다 */
function digitCutEverywhere(value: string, quote: string): boolean {
  let at = quote.indexOf(value);
  if (at < 0) return false;
  for (; at >= 0; at = quote.indexOf(value, at + 1)) if (!digitCutAfter(value, quote.slice(at + value.length))) return false;
  return true;
}

/** 이름표 없이 사람 수만 있는 근거 글("12명" · "10팀") — 전화 · 금액 · 날짜 · 범위 · 앞뒤에 다른 글자가 있으면 아니다 */
const BARE_CAPACITY_RE = /^([1-9]\d{0,2})\s?(?:명|팀|가족)$/u;

/**
 * 칸 하나 맞대기. claim = AI 의 { value, quote }. 파일 자료(ctx.text '')는 규칙 1 대신 status check(quote 자체를 자료로 다시 읽는다).
 * 글자 + 파일은 quote 가 글자 자료에 있으면 글자 자료로, 없으면 파일 자료처럼(check) 본다.
 * 통과하면 AI 값이 아니라 memo-rules checkClaim 이 quote 에서 다시 만든 값을 돌려준다.
 * 파일이 있을 때 이름 의심만 들었으면 problem pending_name(빈칸) — 부르는 곳이 notNames 에 그 낱말을 넣어 다시 맞대 name_suspects 로 돌려준다.
 */
export function checkField(kind: FieldKind, claim: unknown, ctx: Pick<VerifyContext, 'source' | 'files' | 'text' | 'base' | 'knownNames' | 'notNames' | 'schoolNames'>): FactField {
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
  const shape = sourceShape(ctx);
  const privacy = privacyOfAll([quote, given], ctx);
  if (privacy) return blankOf(kind, privacy.kind === 'suspect' && shape.withFiles ? 'pending_name' : 'privacy');
  if (TEXT_KINDS.has(kind) && chars(squash(given)) > L.value) return blankOf(kind, 'too_long', quote);
  if (kind === 'subject' && squash(given) && !(SUBJECTS as readonly string[]).includes(squash(given))) return blankOf(kind, 'other_subject', quote);

  let file = shape.fileOnly;
  let memo: string;
  if (file) memo = quote;
  else {
    const src = ctx.text.normalize('NFC');
    if (src.includes(quote)) memo = src;
    else if (inSource(src, quote)) memo = squash(src);
    else if (shape.withFiles) {
      // 글자 + 파일: 글자 자료에 없는 quote 는 파일에서 읽은 것으로 본다(확인 필요)
      file = true;
      memo = quote;
    } else return blankOf(kind, 'not_in_source');
  }
  const value = typeof rawValue === 'string' ? squash(rawValue) : rawValue;
  let r = checkClaim(memo, CLAIM_FIELD[kind], { value, quote }, { base: ctx.base });
  // 연도 없는 날짜(방안 A — 실제 시험 1판 결함 3): AI 가 연도를 짓지 않고 MM-DD · 빈 값을 주면 서버가 가장 가까운 날로 채운다(노란 칸 year)
  if (!r.ok && r.problem === 'mismatch' && (kind === 'date' || kind === 'end_date')) {
    const filled = yearlessDate(kind, quote, given, ctx.base);
    if (filled) r = checkClaim(memo, CLAIM_FIELD[kind], { value: filled, quote }, { base: ctx.base });
  }
  // 대상 · 장소에 기호만("~" · "-") 온 값은 근거 글에 있어도 값이 아니다
  if (kind === 'text' && r.ok && !/[\p{L}\p{N}]/u.test(String(r.value))) return blankOf(kind, 'mismatch', quote);
  // 대상 · 장소: 숫자 가운데에서 잘린 값
  if (kind === 'text' && r.ok && digitCutEverywhere(String(r.value), quote)) return blankOf(kind, 'mismatch', quote);
  // 대상 · 장소: 빈칸 · 범위 기호만 다르면 quote 의 글자 그대로를 값으로(일정 이름 · 반 이름은 그대로)
  if (!r.ok && r.problem === 'mismatch' && kind === 'text') {
    const same = sameTextInQuote(given, quote);
    if (same) r = checkClaim(memo, CLAIM_FIELD[kind], { value: same, quote }, { base: ctx.base });
  }
  // 정원: 그림 · PDF 의 정원 칸은 "정원" 낱말 없이 "12명"만 근거 글로 온다(실제 시험 12-23 밤 F14). 파일에서 읽은 것(확인 필요 — 노란 칸)만,
  // 근거 글 전체가 사람 수이고 값과 같은 수일 때만 받는다. 글자 자료에 있는 "12명"은 앞뒤를 볼 수 있으므로 지금처럼 비운다
  if (!r.ok && r.problem === 'unreadable' && kind === 'capacity' && file) {
    const n = BARE_CAPACITY_RE.exec(quote)?.[1];
    if (n) {
      if (squash(given).replace(/\s?(?:명|팀|가족)$/u, '') !== n) return blankOf(kind, 'mismatch', quote);
      return { value: n, quote, status: 'check', guess: [], problem: null };
    }
  }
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

/**
 * 문장 하나의 말투 걸림(ai-write toneGuard 의 막는 걸림과 같음 — tone-v5 갈래 검사). 없으면 null.
 * 공지 갈래(notice): 해요체 · 금지 부탁 어미 · 반말 · 명령투 · 과장 낱말. 센터 이야기 갈래(story): 해요체는 통과, 나머지는 같다.
 * 갈래는 kind_suggest 로 고른다(prompt.ts genreOfKind — 지시문 [문체]와 같은 기준). 기본은 공지 갈래.
 */
export function toneBlockOf(text: string, genre: ToneGenre = 'notice'): { rule: string; match: string; why: string } | null {
  const t = stripToneHidden(text);
  if (!t.trim()) return null;
  const tone = toneCheck({ title: '', summary: '', body: t }, { source: 'ai', genre }).hits.find((h) => h.level === 'block');
  if (tone) return { rule: tone.rule, match: tone.match, why: tone.why };
  // 금지 문구와 자리가 겹치는 과장 낱말은 aiTextCheck(banned)가 이미 막는다 — toneGuard 와 같이 뺀다
  const banned = findBanned(t).map((b) => [b.index, b.index + b.match.length] as const);
  for (const x of findExaggeration(t)) {
    const end = x.index + x.match.length;
    if (banned.some(([a, b]) => x.index < b && a < end)) continue;
    return { rule: 'exaggeration', match: x.match, why: x.why };
  }
  return null;
}

/**
 * 센터 이야기 갈래의 두 말끝 섞임(mixed_ending): 문장 하나씩 보면 잡히지 않아 요점 · 단락을 한 글로 이어 한 번 본다.
 * toneCheck 가 짚은 적은 쪽(같으면 합니다체 쪽) 문장을 돌려준다 — 그 문장이 든 요점 · 단락을 뺀다. 공지 갈래면 빈 목록(공지는 해요체가 문장마다 걸린다).
 */
export function mixedOdd(units: readonly string[], genre: ToneGenre): { sentence: string; match: string; why: string }[] {
  if (genre !== 'story') return [];
  const body = units.map((u) => stripToneHidden(u)).filter((u) => u.trim() !== '').join('\n\n');
  if (!body) return [];
  return toneCheck({ title: '', summary: '', body }, { source: 'ai', genre })
    .hits.filter((h) => h.rule === 'mixed_ending' && h.level === 'block')
    .map((h) => ({ sentence: h.sentence.length === 81 && h.sentence.endsWith('…') ? h.sentence.slice(0, 80) : h.sentence, match: h.match, why: h.why }));
}

/**
 * 학교급 단서 → 학교급 낱말(실제 시험 1판 결함 1: 자료 "초 · 중등" · 표 "초4" 에서 AI 가 쓴 "초등"이 자료 낱말에 없어 빠졌다).
 * 자료에 실제로 있는 단서만 본다 — 단서가 없는 학교급은 넣지 않는다(지어낸 "고등"은 계속 막음).
 */
const GRADE_LEVEL_CUES: readonly (readonly [RegExp, string])[] = [
  [/(?<=^|[^가-힣]|예비)초\s?[1-6](?![0-9])|(?<![가-힣])초\s*[·,/・ㆍ]\s*중등/u, '초등'],
  [/(?<=^|[^가-힣]|예비)중\s?[1-3](?![0-9])/u, '중등'],
  [/(?<=^|[^가-힣]|예비)고\s?[1-3](?![0-9])/u, '고등'],
];

/** 허용 출처에 학교급 낱말을 더한다(단서가 든 첫 출처의 이름 · 참고 여부로) */
function withGradeLevels(list: readonly AllowSource[]): AllowSource[] {
  const extra: AllowSource[] = [];
  for (const [re, word] of GRADE_LEVEL_CUES) {
    const at = list.find((s) => typeof s.text === 'string' && re.test(s.text.normalize('NFC')));
    if (at) extra.push({ source: at.source, text: word, ...(at.fromReference ? { fromReference: true } : {}) });
  }
  return [...list, ...extra];
}

/** AI 응답(raw) → 정리 · 맞대기 결과 */
export function verifyExtract(raw: unknown, ctx: VerifyContext): VerifyResult {
  const r = rec(raw);
  const { fileOnly, withFiles, mixed } = sourceShape(ctx);
  const blanked: Blank[] = [];
  // name_suspects 자리(차례 유지). 문장(제목 · 요점 · 소제목 · 단락)은 아래에서 문장 검사를 거친 뒤 남기거나 dropped 로 옮긴다
  const suspectSlots: { out: NameSuspectOut; field?: AiField; gone?: boolean }[] = [];
  let rejectedQuotes = 0;
  const trimmed = { points: 0, sections: 0, tables: 0, rows: 0, cols: 0, classes: 0, dates: 0, omitted: 0 };

  /**
   * 개인정보가 든 글 하나를 비운다. 파일이 있을 때 이름 의심만이면 name_suspects 로(글자를 돌려준다).
   * field 가 있는 문장은 돌려주기 전에 그 낱말을 이름 아님으로 놓고 문장 검사(aiTextCheck + 말투)를 다시 거친다(아래 — 칸의 note() 와 같은 원칙).
   */
  const privacyBlank = (t: string, where: string, field?: AiField): boolean => {
    const p = privacyOf(t, ctx);
    if (!p) return false;
    if (p.kind === 'suspect' && withFiles) {
      suspectSlots.push({ out: { where, words: p.words, text: t }, field });
      blanked.push({ where, problem: 'pending_name' });
    } else blanked.push({ where, problem: 'privacy' });
    return true;
  };
  /** 문장 하나: 개인정보(자료에서 잡은 이름 · 이름 의심 포함)면 빈칸. field = 문장 검사 칸(제목 · 요점 · 소제목 · 단락) */
  const sentence = (s: unknown, where: string, field?: AiField): string => {
    const t = squash(str(s));
    return privacyBlank(t, where, field) ? '' : t;
  };
  /** 짧은 글 막이: 걸리면 빈칸 기록 후 true */
  const guarded = (raw: string, where: string, level: 'value' | 'label' | 'caption', allowTerms?: readonly AllowSource[]): boolean => {
    const p = guardProblem(raw, level, { ...ctx, allowTerms });
    if (!p) return false;
    blanked.push({ where, problem: p });
    return true;
  };
  /** quote 목록: 글자 자료에 있는 것은 grounded, 파일이 있으면 없는 것도 남기되 파일에서 읽은 것(글자 + 파일이면 file_quotes), 글자만이면 버림 */
  const quotesOf = (v: unknown, where: string): { quotes: string[]; grounded: boolean; file_quotes?: string[] } => {
    const out: string[] = [];
    const fromFile: string[] = [];
    let grounded = false;
    for (const q of arr(v).slice(0, L.quotes)) {
      if (guarded(str(q), where, 'value')) continue;
      const t = squash(str(q));
      if (!t) continue;
      if (chars(t) > L.quote || hasPrivacy(t, ctx)) {
        blanked.push({ where, problem: hasPrivacy(t, ctx) ? 'privacy' : 'too_long' });
        continue;
      }
      const inText = !fileOnly && inSource(ctx.text, t);
      if (!inText && !withFiles) {
        rejectedQuotes += 1;
        continue;
      }
      if (out.includes(t)) continue;
      out.push(t);
      if (inText) grounded = true;
      else fromFile.push(t);
    }
    return { quotes: out, grounded, ...(mixed && fromFile.length ? { file_quotes: fromFile } : {}) };
  };

  const kind_suggest: Kind = isKind(r.kind_suggest) ? r.kind_suggest : 'free';
  let title = sentence(r.title, 'title', 'title');

  const rawPoints = arr(r.points);
  trimmed.points = Math.max(0, rawPoints.length - L.points);
  // 문장 하나 빼기에서 where(AI 응답 차례)를 쓰려고 차례를 들고 다닌다
  const pointsAt = rawPoints.slice(0, L.points).map((p, i) => {
    const o = rec(p);
    return { i, point: { text: sentence(o.text, `points.${i}`, 'summary'), ...quotesOf(o.quotes, `points.${i}.quotes`) } as Point };
  });

  const rawSections = arr(r.sections);
  trimmed.sections = Math.max(0, rawSections.length - L.sections);
  const sectionsAt = rawSections.slice(0, L.sections).map((s, i) => {
    const o = rec(s);
    const paragraphs = arr(o.paragraphs)
      .slice(0, 2)
      .map((p, k) => ({ k, text: sentence(p, `sections.${i}.paragraphs.${k}`, 'body') }));
    return { i, heading: sentence(o.heading, `sections.${i}.heading`, 'heading'), paragraphs, ...quotesOf(o.quotes, `sections.${i}.quotes`) };
  });
  // 제목 근거(title_quotes — 실제 시험 1판 결함 2: PDF 는 응답 밖 글자가 없어 제목의 학교 이름 · 학년도 출처가 없었다). 개인정보로 비우지 않은 제목의 것만
  const titleQuotes = quotesOf(r.title_quotes, 'title.quotes').quotes;
  // 허용 출처 quote: 개인정보로 비우지 않은 제목 · 요점 · 소제목의 것만
  const quotesSoFar = () => [
    ...(title !== '' ? titleQuotes : []),
    ...pointsAt.filter((p) => p.point.text !== '').flatMap((p) => p.point.quotes),
    ...sectionsAt.filter((s) => s.heading !== '' || s.paragraphs.some((p) => p.text !== '')).flatMap((s) => s.quotes),
  ];

  // 표: 칸마다 자료 글자 그대로여야(글자만인 자료), 개인정보 · 너무 긴 칸 · 보이지 않는 글자 · 금지 문구 · 본사 실적(머리는 서식도)은 빈칸.
  // 파일이 있으면 글자 자료에 없는 칸도 남기고 파일에서 읽은 칸으로 본다
  const cell = (v: unknown, where: string, head = false): { text: string; file: boolean } => {
    const none = { text: '', file: false };
    if (guarded(str(v), where, head ? 'label' : 'value')) return none;
    const t = squash(str(v));
    if (!t) return none;
    if (privacyBlank(t, where)) return none;
    if (chars(t) > L.cell) {
      blanked.push({ where, problem: 'too_long' });
      return none;
    }
    // 머리 칸(칸 이름 "반 · 요일 · 시간")은 사실 값이 아니라 자료에 없어도 된다 — 숫자 없는 짧은 이름만
    if (head && !/\p{N}/u.test(t) && chars(t) <= HEAD_LABEL_MAX) return { text: t, file: false };
    if (!fileOnly && inSource(ctx.text, t)) return { text: t, file: false };
    if (withFiles) return { text: t, file: true };
    blanked.push({ where, problem: 'not_in_source' });
    rejectedQuotes += 1;
    return none;
  };
  /** 표 줄 하나(칸 상한까지) */
  const rowOf = (row: unknown, where: string, count = true) => {
    const cells = arr(row);
    if (count) trimmed.cols += Math.max(0, cells.length - L.cols);
    return cells.slice(0, L.cols).map((c, ci) => cell(c, `${where}.${ci}`));
  };
  /** 빈 줄을 빼고 글자 · 파일 칸 자리를 맞춘다 */
  const settleRows = (rows: { text: string; file: boolean }[][]) => {
    const kept = rows.filter((row) => row.some((c) => c.text));
    const fileCells: [number, number][] = [];
    kept.forEach((row, ri) => row.forEach((c, ci) => c.file && c.text && fileCells.push([ri, ci])));
    return { rows: kept.map((row) => row.map((c) => c.text)), fileCells };
  };
  /** 표 하나(앞 표는 상한 줄까지 + 넘친 줄, 넘친 표는 EXTRA_LIMITS.rows 까지) */
  const tableOf = (t: unknown, ti: number, rowMax: number, count: boolean): { table: Table; overflow: string[][] } => {
    const o = rec(t);
    const rawHead = arr(o.head);
    const rawRows = arr(o.rows);
    if (count) {
      trimmed.rows += Math.max(0, rawRows.length - L.rows);
      trimmed.cols += Math.max(0, rawHead.length - L.cols);
    }
    const headCells = rawHead.slice(0, L.cols).map((h, ci) => cell(h, `tables.${ti}.head.${ci}`, true));
    const body = settleRows(rawRows.slice(0, rowMax).map((row, ri) => rowOf(row, `tables.${ti}.rows.${ri}`, count)));
    const over = settleRows(
      count ? rawRows.slice(L.rows, L.rows + EXTRA_LIMITS.rows).map((row, k) => rowOf(row, `tables.${ti}.rows.${L.rows + k}`, false)) : [],
    );
    const head = headCells.map((c) => c.text);
    const fileCells: [number, number][] = [...headCells.flatMap((c, ci): [number, number][] => (c.file && c.text ? [[-1, ci]] : [])), ...body.fileCells];
    // 표 이름: 길이 · 개인정보 · 막이(원칙 1 포함 — 자료 글자(파일 · 글자 + 파일이면 이 표 칸 · quote 도) 그대로인 숫자 · 학년 · 학교만 허용)
    const where = `tables.${ti}.caption`;
    const capRaw = str(o.caption).replace(/[\r\n\t]+/gu, ' ');
    const fromFiles = [...head, ...body.rows.flat(), ...quotesSoFar()].filter(Boolean).map((x) => ({ source: '파일에서 읽은 글자', text: x, fromReference: true }));
    const capAllow = withGradeLevels(fileOnly ? fromFiles : [{ source: '자료', text: ctx.text }, ...(mixed ? fromFiles : [])]);
    let caption = '';
    if (squash(capRaw) === '') caption = '';
    else if (chars(squash(capRaw)) > L.caption) blanked.push({ where, problem: 'too_long' });
    else if (!guarded(capRaw, where, 'caption', capAllow)) caption = sentence(capRaw, where);
    const table: Table = { caption, head, rows: body.rows, ...(mixed && fileCells.length ? { file_cells: fileCells } : {}) };
    return { table, overflow: over.rows };
  };
  const rawTables = arr(r.tables);
  trimmed.tables = Math.max(0, rawTables.length - L.tables);
  const extra: Extra = { tables: [], rows: [], classes: [] };
  const tables: Table[] = [];
  rawTables.slice(0, L.tables).forEach((t, ti) => {
    const { table, overflow } = tableOf(t, ti, L.rows, true);
    if (table.rows.length === 0) return;
    tables.push(table);
    if (overflow.length) extra.rows.push({ table: tables.length - 1, rows: overflow });
  });
  rawTables.slice(L.tables, L.tables + EXTRA_LIMITS.tables).forEach((t, k) => {
    const { table } = tableOf(t, L.tables + k, EXTRA_LIMITS.rows, false);
    if (table.rows.length) extra.tables.push(table);
  });

  // 칸(facts)
  const f = rec(r.facts);
  /** 칸 하나 맞대기 + 빈칸 기록. 파일이 있을 때 이름 의심만이면 그 낱말을 이름 아님으로 다시 맞대 name_suspects 로 */
  const note = (where: string, kind: FieldKind, claim: unknown): FactField => {
    let x = checkField(kind, claim, ctx);
    if (x.problem === 'pending_name') {
      const c = rec(claim);
      const given = Array.isArray(c.value) ? c.value.map(String).join(',') : str(c.value) || (typeof c.value === 'number' ? String(c.value) : '');
      const p = privacyOfAll([squash(str(c.quote)), given.normalize('NFC')], ctx);
      const words = p && p.kind === 'suspect' ? p.words : [];
      const restored = checkField(kind, claim, { ...ctx, notNames: [...(ctx.notNames ?? []), ...words] });
      if (restored.status !== 'empty' && words.length) suspectSlots.push({ out: { where, words, field: restored } });
      else x = restored.status === 'empty' && restored.problem ? restored : x;
    }
    if (x.problem) {
      blanked.push({ where, problem: x.problem });
      if (x.problem === 'not_in_source') rejectedQuotes += 1;
    }
    return x;
  };
  const classOf = (c: unknown, i: number) => {
    const o = rec(c);
    return Object.fromEntries(CLASS_KEYS.map((k) => [k, note(`facts.classes.${i}.${k}`, CLASS_KIND[k], o[k])])) as ClassFacts;
  };
  const rawClasses = arr(f.classes);
  trimmed.classes = Math.max(0, rawClasses.length - L.classes);
  const classes = rawClasses
    .slice(0, L.classes)
    .map((c, i) => classOf(c, i))
    .filter((c) => !allEmpty(c));
  extra.classes = rawClasses
    .slice(L.classes, L.classes + EXTRA_LIMITS.classes)
    .map((c, k) => classOf(c, L.classes + k))
    .filter((c) => !allEmpty(c));
  const ev = rec(f.event);
  const eventFacts = Object.fromEntries(EVENT_KEYS.map((k) => [k, note(`facts.event.${k}`, EVENT_KIND[k], ev[k])])) as EventFacts;
  const rawDates = arr(f.dates);
  /** 끝 날짜 줄을 "시작 ~ 끝"으로 바꾼 줄(아래 겹침 빼기는 이 줄만 본다 — 같은 줄을 여러 번 준 응답은 지금처럼 둔다) */
  const fromEnd = new Set<DateFact>();
  /** 줄마다 AI 가 준 근거 글(겹침 빼기 — 같은 범위라도 근거 글 · 이름이 다 다르면 다른 일정) */
  const quoteOf = new Map<DateFact, string>();
  trimmed.dates = Math.max(0, rawDates.length - L.dates);
  const dates: DateFact[] = rawDates
    .slice(0, L.dates)
    .map((d, i) => {
      const o = rec(d);
      const claim = { value: o.date, quote: o.quote };
      // 범위 일정("8월 30일 ~ 9월 1일")의 끝 날짜를 한 줄로 주면 끝 날짜로 받는다(실제 시험 1판 F5 · F10 — 시작 날짜로만 맞대 mismatch 였다)
      const asEnd = (): FactField | null => {
        if (checkField('date', claim, ctx).problem !== 'mismatch') return null;
        const end = checkField('end_date', claim, ctx);
        return end.problem === null && end.status !== 'empty' ? end : null;
      };
      const end = asEnd();
      if (end) {
        // 끝 날짜로 받은 줄도 범위 줄과 같은 모양으로(PR 326 채점 "확인하지 않은 것" — 예전에는 끝 날짜만 date 에 들어가 하루 일정처럼 보였다):
        // 같은 quote 의 시작 날짜를 date, 받은 끝 날짜를 end_date 로. 시작을 맞대지 못하면 예전처럼 끝 날짜만 date
        const read = readAll(end.quote, ctx.base).dates;
        const start = read.length === 1 && read[0].value.end === end.value ? checkField('date', { value: read[0].value.start, quote: end.quote }, ctx) : null;
        if (start && start.problem === null && start.status !== 'empty') {
          const row: DateFact = { date: start, end_date: end, label: note(`facts.dates.${i}.label`, 'label', { value: o.label, quote: o.quote }) };
          fromEnd.add(row);
          quoteOf.set(row, squash(str(o.quote)));
          return row;
        }
      }
      const date = end ?? note(`facts.dates.${i}.date`, 'date', claim);
      const row: DateFact = {
        date,
        end_date: rangeEnd(date, ctx),
        label: note(`facts.dates.${i}.label`, 'label', { value: o.label, quote: o.quote }),
      };
      quoteOf.set(row, squash(str(o.quote)));
      return row;
    })
    .filter((d) => d.date.status !== 'empty')
    // 바꾼 줄이 다른 줄과 같은 범위이면(AI 가 범위의 시작 · 끝을 두 줄로 준 F5 · F10 모양 — 둘 다 "시작 ~ 끝" 이 된다) 바꾼 줄을 뺀다(바꾼 줄끼리 같으면 첫 줄만).
    // 같은 범위이고 이름이나 근거 글(quote)이 같으면 같은 일정이다 — 끝 줄 "휴원" · 시작 줄 "설 연휴 휴원"(근거 글 같음)은 한 줄(PR 328 채점 −1 A11).
    // 이름 · 근거 글이 다 다르면 다른 일정이라 둘 다 둔다("2/9~2/11 설 연휴 휴원" · "2/9~2/11 겨울 캠프" — PR 329 채점 −1)
    .filter((d, k, all) => {
      if (!fromEnd.has(d)) return true;
      const q = quoteOf.get(d) ?? '';
      const same = (x: DateFact) =>
        x.date.value === d.date.value && x.end_date.value === d.end_date.value && (x.label.value === d.label.value || (q !== '' && quoteOf.get(x) === q));
      return !all.some((x) => !fromEnd.has(x) && same(x)) && all.findIndex(same) === k;
    });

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

  // 문장 검사: 자료 글자 그대로인 숫자 · 학년 · 학교 낱말은 허용(파일은 응답의 quote · 표 칸을 "확인 필요" 출처로, 글자 + 파일은 둘 다)
  const fromFile: AllowSource[] = [
    ...quotesSoFar().map((t) => ({ source: '파일에서 읽은 글자', text: t, fromReference: true })),
    ...tables
      .flatMap((t) => [...t.head, ...t.rows.flat()])
      .filter(Boolean)
      .map((t) => ({ source: '파일에서 읽은 표', text: t, fromReference: true })),
    // 맞대기를 통과한 칸의 quote(반 · 행사 · 일정 — 파일에서 읽은 글자)
    ...[...classes.flatMap((c) => Object.values(c)), ...Object.values(eventFacts), ...dates.flatMap((d) => [d.date, d.end_date, d.label])]
      .filter((x) => x.status !== 'empty' && x.quote !== '')
      .map((x) => ({ source: '파일에서 읽은 칸', text: x.quote, fromReference: true })),
  ];
  const allowTerms = withGradeLevels(fileOnly ? fromFile : [{ source: '자료', text: ctx.text }, ...(mixed ? fromFile : [])]);
  // 학사 낱말(방학 · 개강 …)은 자료에 있으면 허용(P1 allowTermWords — 계획서 2절). "다음 주 · 다음 방학" 같은 읽는 때로 바뀌는 말은 계속 막는다
  // 장소 · 순서 말(3층 · 두 번째 · 2부)은 자료에 같은 글자로 있으면 본문 · 요점에서 허용(allowInputNumbers — 실제 시험 12-23 F14 길 안내). 날짜 · 시각 · 값 · 사람 수는 그대로 막는다
  const guardCtx = { knownNames: ctx.knownNames, notNames: ctx.notNames, schoolNames: ctx.schoolNames, allowTerms, allowGeneric: true, allowTermWords: true, allowInputNumbers: true, limits: EXTRACT_TEXT_LIMITS };

  // 문장 하나만 빼기: 제목 · 요점 · 소제목 · 단락을 따로 본다(길이는 빼고 — 길이는 남은 글 전체로 본다)
  const dropped: Dropped[] = [];
  // 말투 갈래(tone-v5): AI 가 고른 글 종류로 — 지시문 [문체]가 같은 기준으로 말투를 고르게 한다
  const genre = genreOfKind(kind_suggest);
  const odd = mixedOdd([...pointsAt.map((p) => p.point.text), ...sectionsAt.flatMap((s) => s.paragraphs.map((p) => p.text))], genre);
  const oddOf = (text: string): { rule: string; match: string; why: string } | null => {
    if (!odd.length) return null;
    const t = stripToneHidden(text);
    const o = odd.find((x) => t.includes(x.sentence));
    return o ? { rule: 'mixed_ending', match: o.match, why: o.why } : null;
  };
  const blockOf = (text: string, field: AiField, notNames: readonly string[] = []): { rule: string; match: string; why: string } | null => {
    const one =
      field === 'heading'
        ? { title: '', summary: '', body: '', sections: [{ heading: text, text: '' }] }
        : { title: field === 'title' ? text : '', summary: field === 'summary' ? text : '', body: field === 'body' ? text : '' };
    const c = notNames.length ? { ...guardCtx, notNames: [...(ctx.notNames ?? []), ...notNames] } : guardCtx;
    const h = aiTextCheck(one, c).hits.find((x) => x.field === field && x.level === 'block' && x.rule !== 'length');
    if (h) return { rule: h.rule, match: h.match, why: h.why };
    return toneBlockOf(text, genre) ?? (field === 'summary' || field === 'body' ? oddOf(text) : null);
  };
  const dropOf = (text: string, where: string, b: { rule: string; match: string; why: string }) => {
    const hide = HIDDEN_DROP_RULES.has(b.rule);
    dropped.push({ where, text: hide ? '' : text, rule: b.rule, match: hide ? '' : b.match, why: b.why });
  };
  const keep = (text: string, where: string, field: AiField): string => {
    if (!text) return '';
    const b = blockOf(text, field);
    if (!b) return text;
    dropOf(text, where, b);
    return '';
  };
  // 이름 의심 문장: 그 낱말을 이름 아님으로 놓고 같은 문장 검사를 먼저 — 걸리면 name_suspects 가 아니라 dropped 로(이름 아님 답 한 번으로
  // 지어낸 날짜 · 상대 날짜 · 본사 실적 · 금지 어미가 글에 들어가지 않게). 통과한 것만 돌려준다
  for (const slot of suspectSlots) {
    if (!slot.field || !slot.out.text) continue;
    const b = blockOf(slot.out.text, slot.field, slot.out.words);
    if (!b) continue;
    slot.gone = true;
    dropOf(slot.out.text, slot.out.where, b);
    const at = blanked.findIndex((x) => x.where === slot.out.where && x.problem === 'pending_name');
    if (at >= 0) blanked.splice(at, 1);
  }
  const nameSuspects: NameSuspectOut[] = suspectSlots.filter((x) => !x.gone).map((x) => x.out);
  const hadTitle = squash(str(r.title)) !== '';
  title = keep(title, 'title', 'title');
  const points: Point[] = pointsAt.map(({ i, point }) => ({ ...point, text: keep(point.text, `points.${i}`, 'summary') })).filter((p) => p.text !== '');
  const sectionsAll = sectionsAt.map(({ i, heading, paragraphs, ...q }) => {
    const o = rec(rawSections[i]);
    const section: Section = {
      heading: keep(heading, `sections.${i}.heading`, 'heading'),
      paragraphs: paragraphs.map(({ k, text }) => keep(text, `sections.${i}.paragraphs.${k}`, 'body')).filter(Boolean),
      ...q,
    };
    return {
      section,
      // AI 가 준 소제목 · 단락을 검사 · 개인정보로 뺐나(AI 가 처음부터 비운 것과 나눈다)
      headingTaken: squash(str(o.heading)) !== '' && section.heading === '',
      hadParagraphs: arr(o.paragraphs).slice(0, 2).some((p) => squash(str(p)) !== ''),
    };
  });
  const keptSections = sectionsAll.filter((x) => x.section.heading !== '' || x.section.paragraphs.length > 0);
  const sections: Section[] = keptSections.map((x) => x.section);
  // 빈 소제목 · 빈 본문이 모두 뺀 탓이면 걸림이 아니다
  const headingEmptyTaken = keptSections.filter((x) => x.section.heading === '').every((x) => x.headingTaken);
  const bodyEmptyTaken = keptSections.filter((x) => x.section.paragraphs.length === 0).every((x) => x.hadParagraphs);

  const extracted: Extracted = {
    kind_suggest,
    title,
    points,
    sections,
    tables,
    facts: { classes, event: allEmpty(eventFacts) ? null : eventFacts, dates },
    omitted,
  };

  // 남은 글 다시 보기(길이 · 혹시 남은 걸림)
  const draft = {
    title,
    summary: points.map((p) => p.text).join(' '),
    body: '',
    sections: sections.map((s) => ({ heading: s.heading, text: s.paragraphs.join('\n\n') })),
  };
  const check: AiCheckResult = aiTextCheck(draft, guardCtx);
  // 요점 · 소제목 단락이 없는 것은 걸림이 아니다(메모 하나로 칸만 채우는 경우). 제목 · 소제목 · 단락을 검사 · 개인정보로 뺐으면 그 빈칸도 걸림이 아니다
  const titleTaken = hadTitle && title === '';
  const emptyOk = (field: AiField) =>
    field === 'summary' || (field === 'body' && (sections.length === 0 || bodyEmptyTaken)) || (field === 'title' && titleTaken) || (field === 'heading' && headingEmptyTaken);
  const hits: TextHit[] = check.hits
    .filter((h) => !(h.rule === 'length' && h.match === '비어 있음' && emptyOk(h.field)))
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

  // 뺀 뒤 남은 글이 없으면(제목 · 요점 · 단락 모두 없음) 통과가 아니다(#166 채점 권고 1 ②). 칸만 채우는 메모는 AI 가 제목을 준다
  if (title === '' && points.length === 0 && !sections.some((s) => s.paragraphs.length > 0) && !hits.some((h) => h.level === 'block')) {
    hits.push({ rule: 'nothing_left', field: 'title', sentence: '', match: '남은 글 없음', why: NOTHING_LEFT_WHY, level: 'block' });
  }
  const passed = hits.every((h) => h.level === 'warn');
  return {
    extracted,
    passed,
    hits,
    allowed: check.allowed ?? [],
    warns,
    blanked,
    dropped,
    name_suspects: nameSuspects,
    extra,
    rejected_quotes: rejectedQuotes,
    trimmed,
  };
}
