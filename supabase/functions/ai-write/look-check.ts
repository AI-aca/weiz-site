/**
 * 수업 살펴보기(class_look) 응답 해석 · 검사 · 본문 잇기(수업 살펴보기 계획서 Kc7Lq2Wx9Tn4Rb8 2-2 · 4-4 · 5-3 · 5-4 · 10). 순수 모듈.
 *
 * 검사가 막는 것(level 'block' — 하나라도 있으면 불합격 rejected)
 *   aiTextCheck(공용, ../_shared/ai-guard.ts): 원칙 1(숫자 · 한글 수 · 요일 · 때 · 상대 날짜 · 학년 · 학교 · 사람 이름 · 서식) · 금지 문구 · 개인정보 모양 ·
 *     보이지 않는 글자 · 본사 실적 · 길이(제목 40 · 요약 120 · 문단 7 · 문단 120 · 본문 560, 띄어쓰기 뺀). 숫자 · 학년 낱말은 근거 글(lookAllowTerms)에
 *     같은 글자가 있을 때만 허용(날짜 · 수량 모양은 있어도 막음). [참고]도 같은 검사(길이만 따로).
 *   toneGuard(handler.ts): 해요체 · 금지 부탁 어미 · 과장 낱말.
 *   evidence_missing   글 문장(도입 · 단계 · 마무리)에 근거 번호가 없음
 *   evidence_unknown   자료에 없는 근거 번호
 *   reaction           학생 반응 · 칭찬 · 다음 시간 낱말(REACTION_STEMS)이 선생님 글(m · a)에 없는데 나옴
 *   other_org          다른 학원 · 기관 이름 모양(ai-extract/verify.ts otherOrgs 재사용 — 조사가 붙은 꼴도, 우리 센터 이름은 뺌)
 *   look_voice         느낌표 · "친구"(docs/19 B안, 총괄 결정 2026-12-16)
 *   look_ending        합니다체(…니다)로 끝나지 않는 문장(도입 · 단계 · 마무리 · 요약 · [참고] 정의 · 원리 · 생활 예 — 반말 · 명사형)
 *   look_results       본사 · 합격 · 실적 낱말(숫자가 없어도)
 *   name_suspect       메모 입력과 같은 판별(maskInput suspects — 호칭 없는 "민준이가" 꼴)로 이름일 수 있는 낱말. "이름 아님" 답(notNames)은 뺀다.
 *                      결과 nameSuspects 로 칸 · 낱말을 돌려준다(화면이 "이름인가요?"를 묻는다)
 *   (카드 칸)          해요체 · 부탁 어미(toneGuard — 짧은 명사구는 된다)
 * 숫자(digit)는 aiTextCheck 가 막은 뒤, 선생님 글에 같은 숫자 + 단위가 있는 측정값만 푼다(look-rules.ts measureAllowed — allowed 에 남김).
 * 경고(warn — 막지 않음): look_unsupported 근거 줄 · 선생님 글에 없는 도구 · 재료 · 결과 낱말(look-rules.ts THING_WORDS), 사람 이름 의심(aiTextCheck).
 *   photos             단계 사진 번호가 없는 번호 · 두 단계에 겹침 · 묶음 0장이나 5장 이상
 *   steps              활동 단계 6개 이상
 *   length             도입 90 · 마무리 120(띄어쓰기 뺀) · [참고] 글 260 · 카드 칸 · 비어 있음
 *   concept_topic      [참고] 주제 낱말(term)이 제목 · 정의에 없거나, 선생님 글 · 교재 글자에 없는 낱말
 *   concept_card       카드 모양(compare 에 left · right 없음, flow 칸 3~4개 아님)
 * 막지 않는 것: 자료가 적은 글(lookShort — 물음 모두 건너뜀 · 한 일과 메모 2줄 이하 + 500자 미만 · 단계 3 · 사진 3 미만)은 short: true 와 SHORT_MESSAGE.
 *   자료가 있는데 본문(띄어쓰기 포함)이 400자 미만이면 경고 look_body_short. 사람 이름 의심 · 말투 경고는 warn.
 */
import { AI_LIMITS_FOR, aiTextCheck, CLASS_LOOK_LIMITS as LL, maskInput, type AiGuardContext, type AllowedHit } from '../_shared/ai-guard.ts';
import { otherOrgs } from '../ai-extract/verify.ts';
import { NOTE_RULE_WHY, noteRuleHits } from './note-rules.ts';
import { toneGuard } from './handler.ts';
import { CENTER_MISC_AI_LIMITS, factSources, fitFact, isShortLook, lookAllowTerms, lookLimits, readFact, STUDY_NOTE_AI_LIMITS, teacherSources, type LookFact, type LookSource, type LookTemplate, type MaskedLook } from './look-request.ts';
import { extraOrgs, measureAllowed, notFormalEndings, RESULT_CLAIM_WHY, RESULT_WORD_RE, resultClaims, teacherMeasures, unsupportedThings } from './look-rules.ts';
import { CLASS_THING_FACTS, unsupportedFacts } from './ground-words.ts';
import { REACTION_STEMS } from './look-prompt.ts';

export const SHORT_MESSAGE = '자료가 적어 짧게 만들었습니다.';

// ── 응답 모양 ───────────────────────────────────────────

export interface LookSentence {
  text: string;
  from: string[];
}
export interface LookStepOut {
  photos: number[];
  sentences: LookSentence[];
}
export interface LookCell {
  label: string;
  line: string;
}
export type LookCard =
  | { kind: 'compare'; subtitle?: string; left: LookCell; right: LookCell; band: string }
  | { kind: 'flow'; steps: LookCell[]; band: string };
export interface LookConceptOut {
  term: string;
  title: string;
  card: { kind: string; subtitle?: string; left?: LookCell; right?: LookCell; steps?: LookCell[]; band: string };
  definition: string;
  principle: string;
  examples: string[];
}
export interface LookDraft {
  title: string;
  summary: string;
  intro: LookSentence[];
  steps: LookStepOut[];
  closing: LookSentence[];
  concept: LookConceptOut | null;
  /** 대표 사진 번호(1부터 — [이미지 n]의 n). 범위 밖 · 정수 아님 · 빠짐은 1(Item 147 후속, 추가 AI 호출 없이 글과 함께 받는다) */
  cover_index: number;
}
export interface LookQuestion {
  /** q1 · q2 · q3 */
  id: string;
  text: string;
  choices: string[];
}
export interface LookOutput {
  /** 호출 1 만: 자료표(검사 · 가린 뒤). 나머지 걸음은 요청의 자료표 */
  facts: LookFact[];
  /** 호출 1 만: 사진 묶음 제안 */
  groups: number[][];
  questions: LookQuestion[];
  draft: LookDraft | null;
  /** 버린 것 수(모양이 틀린 자료표 줄 · 묶음 · 물음 · 고르는 답) */
  dropped: { facts: number; groups: number; questions: number; choices: number };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const visible = (s: string) => [...s.normalize('NFC').replace(/\s/g, '')].length;

function sentences(v: unknown): LookSentence[] | null {
  if (!Array.isArray(v)) return null;
  const out: LookSentence[] = [];
  for (const x of v) {
    if (!isRecord(x) || !isStr(x.text) || !strs(x.from)) return null;
    out.push({ text: x.text, from: x.from.map((f) => f.trim()) });
  }
  return out;
}

const cell = (v: unknown): LookCell | null | undefined =>
  v === undefined ? undefined : isRecord(v) && isStr(v.label) && isStr(v.line) ? { label: v.label, line: v.line } : null;

function concept(v: unknown): LookConceptOut | null | 'bad' {
  if (v === undefined || v === null) return null;
  if (!isRecord(v) || !isStr(v.term) || !isStr(v.title) || !isStr(v.definition) || !isStr(v.principle) || !strs(v.examples) || !isRecord(v.card)) return 'bad';
  const c = v.card;
  if (!isStr(c.kind) || !isStr(c.band)) return 'bad';
  if (c.subtitle !== undefined && !isStr(c.subtitle)) return 'bad';
  const left = cell(c.left);
  const right = cell(c.right);
  if (left === null || right === null) return 'bad';
  let steps: LookCell[] | undefined;
  if (c.steps !== undefined) {
    if (!Array.isArray(c.steps)) return 'bad';
    steps = [];
    for (const s of c.steps) {
      const x = cell(s);
      if (!x) return 'bad';
      steps.push(x);
    }
  }
  const card: LookConceptOut['card'] = { kind: c.kind, band: c.band };
  if (isStr(c.subtitle)) card.subtitle = c.subtitle;
  if (left) card.left = left;
  if (right) card.right = right;
  if (steps) card.steps = steps;
  return { term: v.term, title: v.title, card, definition: v.definition, principle: v.principle, examples: v.examples };
}

/** 대표 사진 번호: 1..photoCount 정수만, 아니면 1(글 전체를 버리지 않는다 — 다시 부르는 값을 쓰지 않게) */
export function coverIndexOf(v: unknown, photoCount: number): number {
  return isInt(v) && v >= 1 && v <= photoCount ? v : 1;
}

function draftOf(v: unknown, photoCount: number, template: LookTemplate = 'class_look'): LookDraft | null | 'bad' {
  if (v === undefined || v === null) return null;
  if (!isRecord(v) || !isStr(v.title) || !isStr(v.summary) || !Array.isArray(v.steps)) return 'bad';
  const intro = sentences(v.intro);
  const closing = sentences(v.closing);
  if (!intro || !closing) return 'bad';
  const steps: LookStepOut[] = [];
  for (const s of v.steps) {
    if (!isRecord(s) || !Array.isArray(s.photos) || !s.photos.every(isInt)) return 'bad';
    const ss = sentences(s.sentences);
    if (!ss) return 'bad';
    steps.push({ photos: s.photos as number[], sentences: ss });
  }
  if (steps.length === 0) return 'bad';
  // 학습노트 · 센터 이모저모는 [참고] 개념 상자가 없다 — AI 가 넣어도 버린다
  const c = isShortLook(template) ? null : concept(v.concept);
  if (c === 'bad') return 'bad';
  return { title: v.title, summary: v.summary, intro, steps, closing, concept: c, cover_index: coverIndexOf(v.cover_index, photoCount) };
}

/**
 * AI 응답(JSON) → LookOutput. 모양이 틀리면 null(handler 가 error · bad_output_shape).
 * 호출 1: 자료표 · 묶음 · 물음은 줄마다 보고 틀린 줄만 버린다. 물음이 하나라도 남으면 글은 버린다(물음 먼저 — 계획서 6-2).
 *   물음도 글도 없으면 null. allowQuestions false(이 글에서 이미 물음을 냄)면 물음은 버리고(dropped) 글이 있어야 한다.
 *   호출 2 · 다시 만들기: 글이 있어야 한다(물음 칸은 읽지 않는다 — 되묻기는 한 번).
 */
export function parseLookOutput(
  raw: unknown,
  step: MaskedLook['step'],
  photoCount: number,
  requestFacts: readonly LookFact[],
  allowQuestions = true,
  template: LookTemplate = 'class_look',
): LookOutput | null {
  if (!isRecord(raw)) return null;
  const V = lookLimits(template);
  const draft = draftOf(raw.draft, photoCount, template);
  if (draft === 'bad') return null;
  const dropped = { facts: 0, groups: 0, questions: 0, choices: 0 };
  if (step !== 'first') {
    if (!draft) return null;
    return { facts: [...requestFacts], groups: [], questions: [], draft, dropped };
  }
  const facts: LookFact[] = [];
  for (const f of Array.isArray(raw.facts) ? raw.facts : []) {
    // AI 응답: 칸 길이를 넘는 글은 잘라 남긴다(readFact fit). 사진 번호가 틀린 줄 · 같은 사진 두 번째 줄은 버린다
    const r = readFact(f, photoCount, true);
    if (!r || facts.some((x) => x.photo === r.photo)) dropped.facts += 1;
    else facts.push(r);
  }
  facts.sort((a, b) => a.photo - b.photo);
  const groups: number[][] = [];
  const used = new Set<number>();
  for (const g of Array.isArray(raw.groups) ? raw.groups : []) {
    const ok =
      Array.isArray(g) && g.length >= 1 && g.length <= V.groupMax && g.every((n) => isInt(n) && n >= 1 && n <= photoCount && !used.has(n)) && new Set(g).size === g.length;
    if (!ok || groups.length >= V.stepsMax + 2) {
      dropped.groups += 1;
      continue;
    }
    for (const n of g as number[]) used.add(n);
    groups.push(g as number[]);
  }
  const questions: LookQuestion[] = [];
  for (const q of Array.isArray(raw.questions) ? raw.questions : []) {
    if (!isRecord(q) || !isStr(q.text) || q.text.trim() === '' || [...q.text.trim()].length > LL.question || questions.length >= LL.questions) {
      dropped.questions += 1;
      continue;
    }
    const choices: string[] = [];
    for (const c of Array.isArray(q.choices) ? q.choices : []) {
      if (isStr(c) && c.trim() !== '' && [...c.trim()].length <= LL.choice && choices.length < LL.choicesMax && !choices.includes(c.trim())) choices.push(c.trim());
      else dropped.choices += 1;
    }
    // 고르는 답이 하나뿐이면 고르는 의미가 없다 — 한 줄 답만(계획서 4-4: 2~4개 또는 없음)
    if (choices.length === 1) {
      dropped.choices += 1;
      choices.length = 0;
    }
    questions.push({ id: `q${questions.length + 1}`, text: q.text.trim(), choices });
  }
  // 되묻기는 한 글에 한 번(재작업 A-2): 이미 물음을 낸 글이면 물음은 버리고 글이 있어야 한다
  if (!allowQuestions && questions.length) {
    dropped.questions += questions.length;
    questions.length = 0;
  }
  if (questions.length) return { facts, groups, questions, draft: null, dropped };
  if (!draft) return null;
  return { facts, groups, questions, draft, dropped };
}

// ── 가리기(자료표 · 물음은 화면에만 가고 공개 글이 아니다 — 이름 · 연락처 · 다른 기관 이름은 가려서 돌려준다) ──

const ORG_MASK = '[기관]';

/**
 * 다른 기관 이름(ai-extract/verify.ts otherOrgs 재사용). otherOrgs 는 "…학원" 뒤에 한글이 붙으면("가짜비교학원에서") 보지 않으므로,
 * 기관 꼬리 낱말 뒤에 빈칸을 넣은 글로 찾는다("가짜비교학원 에서"). 앞말이 일반 말(수학 · 우리 …)이거나 우리 센터 이름이면 뺀다(otherOrgs 그대로).
 */
export function orgsIn(text: string, centerName: string): string[] {
  const found = otherOrgs(text.replace(/(어학원|학원|아카데미|교습소|공부방)(?=[가-힣])/gu, '$1 '), [centerName]);
  // 에듀 · 교육센터 · 교육원 · 러닝센터(look-rules.ts extraOrgs — 재작업 B-5)
  for (const o of extraOrgs(text, [centerName])) if (!found.includes(o)) found.push(o);
  return found;
}

/** 자료표 · 물음 글 가리기. 이름(확실 · 답한 이름) · 전화 · 이메일은 maskInput, 다른 기관 이름은 [기관] */
export function maskOutputText(s: string, names: readonly string[], asked: readonly string[], centerName: string): { text: string; masked: number } {
  const r = maskInput(s, { names, asked });
  let text = r.text;
  let masked = r.masked;
  for (const org of orgsIn(text, centerName)) {
    const parts = text.split(org);
    masked += parts.length - 1;
    text = parts.join(ORG_MASK);
  }
  return { text: text.trim(), masked };
}

export function maskOutputLists(out: LookOutput, names: readonly string[], asked: readonly string[], centerName: string): { facts: LookFact[]; questions: LookQuestion[]; masked: number } {
  let masked = 0;
  const m = (s: string) => {
    const r = maskOutputText(s, names, asked, centerName);
    masked += r.masked;
    return r.text;
  };
  // 가린 뒤에 칸 길이로 자른다(fitFact — 낱말 · 문장 끝에서). 자르는 자리에 이름 + 호칭이 걸려도 이미 가려져 있다(PR #303 채점 감점 −2)
  // 자르기 전 글에서 찾은 이름 의심 낱말이 자른 끝에 남으면 그 낱말도 뺀다(호칭이 잘려 판별을 빠져나가지 않게)
  const facts = out.facts.map((f) => {
    const g = { photo: f.photo, scene: m(f.scene), tools: f.tools.map(m).filter(Boolean), printed: m(f.printed), handwriting: m(f.handwriting) };
    const avoid = [g.scene, ...g.tools, g.printed, g.handwriting].flatMap((t) => maskInput(t, { names, asked }).suspects.map((x) => x.text));
    return fitFact(g, avoid);
  });
  const questions = out.questions.map((q) => ({ id: q.id, text: m(q.text), choices: q.choices.map(m).filter(Boolean) }));
  return { facts, questions, masked };
}

/**
 * 자료표 · 물음(가린 뒤)에서 이름일 수 있는 낱말(재작업 C-1 · B-4). 장면 · 도구 · 물음은 AI 글 규칙(maskInput aiText), 사진 글자를 옮긴 칸(printed · handwriting)은 메모 입력과 같은 판별. "이름 아님" 답은 뺀다.
 * item 은 facts · questions 배열 번호(0부터).
 */
export function listSuspects(
  facts: readonly LookFact[],
  questions: readonly LookQuestion[],
  names: readonly string[],
  notNames: readonly string[],
): { field: 'fact' | 'question'; where: 'facts' | 'questions'; item: number; word: string }[] {
  const out: { field: 'fact' | 'question'; where: 'facts' | 'questions'; item: number; word: string }[] = [];
  // AI 가 쓴 줄은 AI 글 규칙(aiText — ai-guard MaskContext). 사진 글자를 옮긴 칸(printed · handwriting)은 입력 규칙(이름표 · 학습지 이름이 AI 글로 들어오는 길)
  const look = (field: 'fact' | 'question', item: number, texts: readonly string[], photoText: readonly string[] = []) => {
    for (const [t, aiText] of [...texts.map((x) => [x, true] as const), ...photoText.map((x) => [x, false] as const)]) {
      for (const x of maskInput(t, { names, notNames, aiText }).suspects) {
        if (!out.some((o) => o.field === field && o.item === item && o.word === x.text)) out.push({ field, where: field === 'fact' ? 'facts' : 'questions', item, word: x.text });
      }
    }
  };
  facts.forEach((f, i) => look('fact', i, [f.scene, ...f.tools], [f.printed, f.handwriting]));
  questions.forEach((q, i) => look('question', i, [q.text, ...q.choices]));
  return out;
}

// ── 본문 잇기 ───────────────────────────────────────────

const para = (ss: readonly LookSentence[]) =>
  ss
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ');

/** 글 문단(사진 줄 없이) — 검사 · 길이용. 도입 → 단계들 → 마무리 */
export function textParagraphs(d: LookDraft): { where: string; text: string }[] {
  return [
    { where: 'intro', text: para(d.intro) },
    ...d.steps.map((s, i) => ({ where: `step${i + 1}`, text: para(s.sentences) })),
    { where: 'closing', text: para(d.closing) },
  ].filter((p) => p.text !== '');
}

/**
 * 저장할 본문(posts.body 문법): 도입 → 단계마다 [이미지 a b c] 줄 + 설명 → 마무리, 문단은 빈 줄로.
 * 묶음 줄은 검사를 통과한 사진 번호로만 만든다(P1 의 묶음 문법 — 번호 하나면 지금과 같은 한 장).
 */
export function lookBody(d: LookDraft): string {
  const out: string[] = [];
  const intro = para(d.intro);
  if (intro) out.push(intro);
  for (const s of d.steps) {
    if (s.photos.length) out.push(`[이미지 ${s.photos.join(' ')}]`);
    const t = para(s.sentences);
    if (t) out.push(t);
  }
  const closing = para(d.closing);
  if (closing) out.push(closing);
  return out.join('\n\n');
}

/** template_data.concept 로 저장할 모양(P2 post-concept.ts 와 같은 약속) — term 은 검사용이라 뺀다 */
export function conceptData(c: LookConceptOut | null): Record<string, unknown> | null {
  if (!c) return null;
  const card: Record<string, unknown> =
    c.card.kind === 'flow'
      ? { kind: 'flow', steps: (c.card.steps ?? []).map((s) => ({ label: s.label.trim(), line: s.line.trim() })), band: c.card.band.trim() }
      : {
          kind: 'compare',
          ...(c.card.subtitle && c.card.subtitle.trim() ? { subtitle: c.card.subtitle.trim() } : {}),
          left: { label: c.card.left?.label.trim() ?? '', line: c.card.left?.line.trim() ?? '' },
          right: { label: c.card.right?.label.trim() ?? '', line: c.card.right?.line.trim() ?? '' },
          band: c.card.band.trim(),
        };
  return {
    title: c.title.trim(),
    card,
    definition: c.definition.trim(),
    principle: c.principle.trim(),
    examples: c.examples.map((e) => e.trim()).filter(Boolean),
    ai: true,
  };
}

// ── 검사 ────────────────────────────────────────────────

export type LookField = 'title' | 'summary' | 'body' | 'concept';

export interface LookHit {
  rule: string;
  field: LookField;
  /** 어느 부분인지: intro · step1… · closing · concept.title · concept.definition · concept.principle · concept.examples · concept.card · photos */
  where: string;
  sentence: string;
  match: string;
  why: string;
  level: 'block' | 'warn';
}

export interface LookCheckContext {
  data: MaskedLook;
  /** 근거로 쓸 자료표(호출 1 은 응답 자료표, 나머지는 요청 자료표) */
  facts: readonly LookFact[];
  guard: AiGuardContext;
  centerName: string;
}

export interface LookCheckResult {
  passed: boolean;
  hits: LookHit[];
  allowed: AllowedHit[];
  /** 이름일 수 있는 낱말(칸 · 자리 · 낱말) — 화면이 "이름인가요?"를 묻는다. 있으면 passed false(name_suspect) */
  nameSuspects: { field: LookField; where: string; word: string }[];
  /** 문장마다 근거(화면 근거 보기 · 원장님 확인) */
  evidence: { where: string; text: string; from: string[] }[];
  short: boolean;
}

const WHY = {
  evidence_missing: '근거 번호가 없는 문장입니다. 메모 · 사진 자료표 · 물음 답에 있는 내용만 씁니다.',
  evidence_unknown: '자료에 없는 근거 번호입니다. 메모 · 사진 자료표 · 물음 답에 있는 내용만 씁니다.',
  reaction: '학생 반응 · 칭찬 · 다음 시간 이야기는 선생님 메모나 물음 답에 있을 때만 씁니다.',
  other_org: '다른 학원 · 기관 이름은 쓰지 않습니다.',
  exclaim: '느낌표는 쓰지 않습니다(합니다체 — docs/19).',
  friends: '학생은 "학생", "학생들"로 부릅니다("친구들"은 쓰지 않음 — docs/19).',
  photos_bad: '없는 사진 번호입니다.',
  photos_twice: '같은 사진을 두 단계에 넣었습니다.',
  photos_empty: '사진이 없는 단계입니다.',
  concept: `[참고] 글(정의 · 원리 · 생활 예)은 띄어쓰기를 빼고 ${LL.concept}자까지입니다.`,
  examples: `생활 예는 ${LL.examples}개까지입니다.`,
  topic_title: '[참고] 제목과 정의에 주제 낱말이 들어가야 합니다.',
  topic_source: '[참고] 주제 낱말이 수업 메모 · 교재 글자에 없습니다. 수업 주제의 개념만 씁니다.',
  card_compare: '비교 카드에는 왼쪽 · 오른쪽 상자가 있어야 합니다.',
  card_flow: `흐름 카드는 ${LL.card.stepsMin}~${LL.card.stepsMax}칸입니다.`,
  card_kind: '카드 종류는 비교(compare) · 흐름(flow) 가운데 하나입니다.',
  empty: '비어 있습니다.',
  ending: '센터 이야기 문장은 해요체(…했어요 · …예요)로 끝냅니다(반말 · 명사형 끝 없음 — docs/19).',
  results: '이 글에는 본사 · 합격 · 실적 이야기를 쓰지 않습니다.',
  name: '사람 이름일 수 있는 낱말입니다. 이름이면 빼고, 이름이 아니면 "이름 아님"으로 답해 주세요.',
  unsupported: '근거 줄과 선생님 글에 없는 도구 · 재료 · 결과 낱말입니다. 실제 수업에 있었는지 확인해 주세요.',
  unsupported_fact: '근거 줄과 선생님 글에 없는 비용 · 장소 · 준비물 · 교통 · 마감 · 효과 · 상 이야기입니다. 자료에 있는 내용만 씁니다.',
} as const;

/** 틀마다 다른 한도가 들어간 이유 글(수업 살펴보기 · 학습노트) */
function whyFor(template: LookTemplate) {
  const V = lookLimits(template);
  const note = template === 'study_note';
  const misc = template === 'center_misc';
  return {
    photos_size: `사진 묶음은 ${V.groupMax}장까지입니다.`,
    steps: `${note ? '노트 설명 단계' : misc ? '사진 설명 단계' : '활동 단계'}는 ${V.stepsMax}개까지입니다.`,
    intro: `도입은 띄어쓰기를 빼고 ${V.intro}자까지입니다.`,
    closing: `마무리는 띄어쓰기를 빼고 ${V.closing}자까지입니다.`,
    body_short: `본문이 ${V.bodyMin}자(띄어쓰기 포함)보다 짧습니다. 목표는 ${V.bodyWantMin}~${V.bodyWantMax}자입니다. ${note ? '좋은 점 · 메모' : misc ? '한 줄 · 메모' : '한 일 · 메모'}를 더 적어 다시 만들 수 있습니다.`,
  };
}

/** 점수 · 등수 · 성적 낱말(학습노트) — 규칙은 ./note-rules.ts(화면과 같은 글자) */
export { NOTE_SCORE_RE } from './note-rules.ts';

const squashSpace = (s: string) => s.normalize('NFC').replace(/\s+/g, '');

/** 이름 의심 낱말(뒤 조사 하나를 뗀 꼴 포함)이 선생님 글(빈칸 뺀)에 있는가 */
const NAME_TAIL_RE = /(?:에게|한테|께서|이가|이는|이를|이의|이와|이도|이랑|이|가|은|는|을|를|의|와|과|도|랑)$/u;
function inTeacherText(word: string, teacherSquash: string): boolean {
  const w = squashSpace(word);
  const forms = [w, w.replace(NAME_TAIL_RE, '')].filter((x) => [...x].length >= 2);
  return forms.some((x) => teacherSquash.includes(x));
}

/** 본문 aiTextCheck 의 걸림 → 어느 부분인지(문장 앞 스무 글자로 찾는다) */
function whereOf(sentence: string, parts: readonly { where: string; text: string }[], fallback: string): string {
  const key = squashSpace(sentence.replace(/…$/, '')).slice(0, 20);
  if (!key) return fallback;
  return parts.find((p) => squashSpace(p.text).includes(key))?.where ?? fallback;
}

/**
 * 짧게 표시(short — 막지 않고 "자료가 적어 짧게 만들었습니다" 안내). 실제 AI 1판 F5-2(모두 건너뜀 · 메모 0줄 · 417자인데 안내 없음) 뒤 바꿈:
 * 자료가 적은지로 정한다 — 물음을 모두 건너뜀 · 단계 3개 미만 · 사진 3장 미만, 또는 한 일과 메모가 합쳐 2줄 이하이고 답한 물음이 없는데 본문이 목표 하한(500자) 미만.
 * 자료가 있는데 본문이 하한에 못 미치면 short 가 아니라 경고 look_body_short(checkLook). 메모가 적어도 사진으로 충분히 쓴 글은 short 가 아니다.
 */
export function lookShort(data: Pick<MaskedLook, 'activities' | 'memoLines' | 'answers' | 'photoCount'> & { template?: LookTemplate; practice?: string[] }, steps: number, textLen: number): boolean {
  const V = lookLimits(data.template ?? 'class_look');
  const lines = [...data.activities, ...(data.practice ?? []), ...data.memoLines].filter((x) => x.trim() !== '').length;
  const answered = data.answers.filter((a) => a.answer !== null).length;
  const skippedAll = data.answers.length > 0 && answered === 0;
  // 학습노트는 좋은 점 한 줄 + 노트 사진, 센터 이모저모는 한 줄 + 사진이 기본 자료다 — 줄 수로 짧게 표시하지 않고 길이로만 본다
  const thinShort = isShortLook(data.template) ? answered === 0 && textLen < V.bodyMin : lines <= 2 && answered === 0 && textLen < V.bodyWantMin;
  return skippedAll || thinShort || steps < V.stepsMin || data.photoCount < V.photosMin;
}

/** 넉넉한 길이(개념 검사는 길이를 따로 본다) */
const NO_LIMIT = { title: 100000, summary: 100000, paragraph: 100000, paragraphs: 100000, body: 100000 } as const;

export function checkLook(d: LookDraft, ctx: LookCheckContext): LookCheckResult {
  const template: LookTemplate = ctx.data.template === 'study_note' || ctx.data.template === 'center_misc' ? ctx.data.template : 'class_look';
  const V = lookLimits(template);
  const W = whyFor(template);
  const hits: LookHit[] = [];
  const add = (rule: string, field: LookField, where: string, sentence: string, match: string, why: string, level: 'block' | 'warn' = 'block') =>
    hits.push({ rule, field, where, sentence, match, why, level });
  const nameSuspects: LookCheckResult['nameSuspects'] = [];
  const sources: LookSource[] = [...teacherSources(ctx.data), ...factSources(ctx.facts)];
  const ids = new Set(sources.map((s) => s.id));
  const teacherText = sources
    .filter((s) => s.teacher)
    .map((s) => s.text)
    .join('\n');
  const teacherSquash = squashSpace(teacherText);
  // 학습노트 학생 정보 규칙의 "사람이 넣은 글": 칸 · 메모(m)와 물음 답만 — AI 가 만든 물음 글자는 넣지 않는다(화면 noteRecheck 와 같음, PR #288 재채점 감점)
  const noteTeacher = [...sources.filter((s) => s.teacher && s.id.startsWith('m')).map((s) => s.text), ...ctx.data.answers.flatMap((a) => (a.answer === null ? [] : [a.answer]))].join('\n');
  const parts = textParagraphs(d);
  const body = parts.map((p) => p.text).join('\n\n');
  // 선생님 글 측정값(재작업 B-1): 숫자 걸림 가운데 같은 숫자 + 단위가 선생님 글에 있는 것은 풀어 allowed 에 남긴다
  const measures = teacherMeasures(lookAllowTerms(ctx.data, []));
  const allowed: AllowedHit[] = [];
  const measured = (h: { rule: string; sentence: string; match: string }, field: AllowedHit['field']): boolean => {
    if (h.rule !== 'digit') return false;
    const r = measureAllowed(h.sentence, h.match, measures);
    if (!r) return false;
    allowed.push({ field, match: r.match, token: r.token, source: r.source, fromReference: false });
    return true;
  };

  // 1) 공용 검사(원칙 1 · 금지 문구 · 개인정보 · 보이지 않는 글자 · 본사 실적 · 길이) + 말투
  const main = aiTextCheck({ title: d.title, summary: d.summary, body }, { ...ctx.guard, limits: template === 'study_note' ? STUDY_NOTE_AI_LIMITS : template === 'center_misc' ? CENTER_MISC_AI_LIMITS : AI_LIMITS_FOR('class_look') });
  for (const h of main.hits) {
    if (measured(h, h.field)) continue;
    const field = h.field === 'heading' ? 'body' : h.field;
    add(h.rule, field, field === 'body' ? whereOf(h.sentence, parts, 'body') : field, h.sentence, h.match, h.why, h.level);
  }
  const tone = toneGuard({ title: d.title, summary: d.summary, body }, 'story');
  for (const h of tone.blocks) {
    const field = h.field === 'heading' ? 'body' : h.field;
    add(h.rule, field, field === 'body' ? whereOf(h.sentence, parts, 'body') : field, h.sentence, h.match, h.why);
  }
  allowed.push(...(main.allowed ?? []));

  // 2) 근거 번호
  const evidence: LookCheckResult['evidence'] = [];
  const eachSentence = (where: string, ss: readonly LookSentence[]) => {
    for (const s of ss) {
      const text = s.text.trim();
      if (!text) continue;
      evidence.push({ where, text, from: s.from });
      if (s.from.length === 0) add('evidence_missing', 'body', where, text, '근거 없음', WHY.evidence_missing);
      for (const id of s.from) if (!ids.has(id)) add('evidence_unknown', 'body', where, text, id, WHY.evidence_unknown);
      for (const bad of notFormalEndings(text, true)) add('look_ending', 'body', where, bad, bad.split(/\s+/u).at(-1) ?? bad, WHY.ending);
      const cited = sources.filter((x) => s.from.includes(x.id)).map((x) => x.text);
      for (const w of unsupportedThings(text, [...cited, teacherText].join('\n'))) add('look_unsupported', 'body', where, text, w, WHY.unsupported, 'warn');
      // 비용 · 장소 · 준비물 · 교통 · 마감 · 효과 · 상 낱말은 단 근거 줄 · 선생님 글에 없으면 막는다(ground-words.ts — PR 310 채점 감점 −2, 실제 응답 본문 문장 잘못 걸림 0건)
      for (const w of unsupportedFacts(text, [...cited, teacherText].join('\n'), CLASS_THING_FACTS)) add('look_unsupported_fact', 'body', where, text, w, WHY.unsupported_fact);
    }
  };
  eachSentence('intro', d.intro);
  d.steps.forEach((s, i) => eachSentence(`step${i + 1}`, s.sentences));
  eachSentence('closing', d.closing);

  // 3) 반응 · 칭찬 · 다음 시간 · 다른 기관 · 느낌표 · 친구들 — 제목 · 요약 · 본문 · [참고] 모든 글
  const c = d.concept;
  const conceptTexts: { where: string; text: string }[] = c
    ? [
        { where: 'concept.title', text: c.title },
        { where: 'concept.definition', text: c.definition },
        { where: 'concept.principle', text: c.principle },
        { where: 'concept.examples', text: c.examples.join(' ') },
        {
          where: 'concept.card',
          text: [c.card.subtitle ?? '', c.card.left?.label ?? '', c.card.left?.line ?? '', c.card.right?.label ?? '', c.card.right?.line ?? '', ...(c.card.steps ?? []).flatMap((x) => [x.label, x.line]), c.card.band].join(' '),
        },
      ]
    : [];
  const allTexts: { field: LookField; where: string; text: string }[] = [
    { field: 'title', where: 'title', text: d.title },
    { field: 'summary', where: 'summary', text: d.summary },
    ...parts.map((p) => ({ field: 'body' as const, ...p })),
    ...conceptTexts.map((x) => ({ field: 'concept' as const, ...x })),
  ];
  for (const t of allTexts) {
    const text = t.text.normalize('NFC');
    for (const stem of REACTION_STEMS) {
      if (text.includes(stem) && !teacherText.includes(stem)) add('reaction', t.field, t.where, text, stem, WHY.reaction);
    }
    for (const org of orgsIn(text, ctx.centerName)) add('other_org', t.field, t.where, text, org, WHY.other_org);
    for (const m of text.matchAll(/[!！]/g)) add('look_voice', t.field, t.where, text, m[0], WHY.exclaim);
    for (const m of text.matchAll(/친구/g)) add('look_voice', t.field, t.where, text, m[0], WHY.friends);
    for (const m of text.matchAll(RESULT_WORD_RE)) add('look_results', t.field, t.where, text, m[0], WHY.results);
    // 실적 주장: 선생님 글(사람이 넣은 칸 · 메모 · 답)에 없는 것만 — 사진 자료표는 AI 가 만든 줄이라 근거로 치지 않는다(look-rules.ts resultClaims)
    for (const w of resultClaims(text, teacherText)) add('look_results', t.field, t.where, text, w, RESULT_CLAIM_WHY);
    // 학습노트: 학교 · 반 · 등급 · 점수 · 등수는 선생님 글(사람이 넣은 칸 · 메모 · 답)에 있을 때만 — 사진 자료표는 근거로 치지 않는다(PR #288 채점 B1, ./note-rules.ts)
    // 센터 이모저모도 같은 규칙(사진에 보인 학교 · 반 · 등급 · 점수를 옮기지 않는다 — 원장님 요구 2026-12-16 "지어내지 않는다"). 이유 글의 "노트 사진"만 "사진"으로
    if (isShortLook(template)) {
      for (const x of noteRuleHits(text, noteTeacher)) add(x.rule, t.field, t.where, text, x.match, template === 'center_misc' ? NOTE_RULE_WHY[x.rule].replace('노트 사진', '사진') : NOTE_RULE_WHY[x.rule]);
    }
    // AI 글 규칙(aiText — 이름 모양 · 성 + 두 글자 꼴만 묻는다. 확실 · 답한 이름은 그대로)
    for (const x of maskInput(text, { names: ctx.guard.knownNames ?? [], notNames: ctx.guard.notNames ?? [], aiText: true }).suspects) {
      // 선생님 글에 이미 있던 낱말은 입력 쪽에서 같은 판별을 거쳤다(이름이면 그때 물었다) — AI 가 새로 들인 낱말만 묻는다
      if (inTeacherText(x.text, teacherSquash)) continue;
      add('name_suspect', t.field, t.where, text, x.text, WHY.name);
      if (!nameSuspects.some((n) => n.where === t.where && n.word === x.text)) nameSuspects.push({ field: t.field, where: t.where, word: x.text });
    }
  }
  // 합니다체 끝: 요약 · [참고] 정의 · 원리 · 생활 예(제목 · 카드 칸은 명사구도 된다)
  const formal: { field: LookField; where: string; text: string }[] = [
    { field: 'summary', where: 'summary', text: d.summary },
    ...(c
      ? [
          { field: 'concept' as const, where: 'concept.definition', text: c.definition },
          { field: 'concept' as const, where: 'concept.principle', text: c.principle },
          ...c.examples.map((e) => ({ field: 'concept' as const, where: 'concept.examples', text: e })),
        ]
      : []),
  ];
  for (const t of formal) for (const bad of notFormalEndings(t.text, true)) add('look_ending', t.field, t.where, bad, bad.split(/\s+/u).at(-1) ?? bad, WHY.ending);

  // 4) 사진 묶음 · 단계 수 · 도입 · 마무리 길이
  const seen = new Set<number>();
  d.steps.forEach((s, i) => {
    const where = `step${i + 1}`;
    if (s.photos.length === 0) add('photos', 'body', where, '', '0장', WHY.photos_empty);
    if (s.photos.length > V.groupMax) add('photos', 'body', where, '', `${s.photos.length}장`, W.photos_size);
    for (const n of s.photos) {
      if (n < 1 || n > ctx.data.photoCount) add('photos', 'body', where, '', String(n), WHY.photos_bad);
      else if (seen.has(n)) add('photos', 'body', where, '', String(n), WHY.photos_twice);
      seen.add(n);
    }
  });
  if (d.steps.length > V.stepsMax) add('steps', 'body', 'body', '', `단계 ${d.steps.length}개`, W.steps);
  const introLen = visible(para(d.intro));
  if (introLen > V.intro) add('length', 'body', 'intro', para(d.intro), `${introLen}자`, W.intro);
  const closingLen = visible(para(d.closing));
  if (closingLen > V.closing) add('length', 'body', 'closing', para(d.closing), `${closingLen}자`, W.closing);

  // 5) [참고]: 공용 검사(길이는 따로) · 말투 걸림 · 주제 낱말 · 길이 · 카드
  if (c) {
    const cBody = [c.principle, ...c.examples].join('\n\n');
    const cc = aiTextCheck({ title: c.title, summary: c.definition, body: cBody }, { ...ctx.guard, limits: NO_LIMIT });
    for (const h of cc.hits) {
      if (h.rule === 'length') continue;
      if (measured(h, h.field)) continue;
      const where = h.field === 'title' ? 'concept.title' : h.field === 'summary' ? 'concept.definition' : 'concept.principle';
      add(h.rule, 'concept', where, h.sentence, h.match, h.why, h.level);
    }
    allowed.push(...(cc.allowed ?? []));
    const cardText = conceptTexts[conceptTexts.length - 1].text;
    const ccard = aiTextCheck({ title: '참고', summary: '참고', body: cardText }, { ...ctx.guard, limits: NO_LIMIT });
    for (const h of ccard.hits) if (h.rule !== 'length' && !measured(h, 'body')) add(h.rule, 'concept', 'concept.card', h.sentence, h.match, h.why, h.level);
    allowed.push(...(ccard.allowed ?? []));
    const ct = toneGuard({ title: c.title, summary: c.definition, body: cBody }, 'story');
    // 카드 칸: 짧은 명사구는 되지만 해요체 · 부탁 어미는 막는다(재작업 B-3)
    const cells = [c.card.subtitle ?? '', c.card.left?.label ?? '', c.card.left?.line ?? '', c.card.right?.label ?? '', c.card.right?.line ?? '', ...(c.card.steps ?? []).flatMap((x) => [x.label, x.line]), c.card.band];
    for (const cellText of cells.filter((x) => x.trim() !== '')) {
      // 카드 칸은 짧은 그림 이름표라 "~한다" 꼴(반말 걸림)은 보지 않는다
      for (const h of toneGuard({ title: '', summary: '', body: cellText }, 'story').blocks.filter((x) => x.rule !== 'banmal')) add(h.rule, 'concept', 'concept.card', cellText, h.match, h.why);
    }
    for (const h of ct.blocks) add(h.rule, 'concept', h.field === 'title' ? 'concept.title' : h.field === 'summary' ? 'concept.definition' : 'concept.principle', h.sentence, h.match, h.why);

    const empty = (where: string, v: string) => {
      if (v.trim() === '') add('length', 'concept', where, '', '비어 있음', WHY.empty);
    };
    empty('concept.title', c.title);
    empty('concept.definition', c.definition);
    empty('concept.principle', c.principle);
    empty('concept.card', c.card.band);
    const cLen = visible([c.definition, c.principle, ...c.examples].join(''));
    if (cLen > LL.concept) add('length', 'concept', 'concept', '', `${cLen}자`, WHY.concept);
    if (c.examples.length > LL.examples) add('length', 'concept', 'concept.examples', '', `${c.examples.length}개`, WHY.examples);
    const over = (where: string, v: string | undefined, max: number, name: string) => {
      const n = [...(v ?? '').trim()].length;
      if (n > max) add('length', 'concept', where, v ?? '', `${n}자`, `${name}은 ${max}자까지입니다.`);
    };
    over('concept.title', c.title, LL.card.title, '[참고] 제목');
    over('concept.card', c.card.subtitle, LL.card.subtitle, '카드 정의 한 줄');
    over('concept.card', c.card.band, LL.card.band, '카드 결론 띠');
    if (c.card.kind === 'compare') {
      if (!c.card.left || !c.card.right) add('concept_card', 'concept', 'concept.card', '', 'compare', WHY.card_compare);
      for (const x of [c.card.left, c.card.right]) {
        if (!x) continue;
        empty('concept.card', x.label);
        over('concept.card', x.label, LL.card.label, '카드 상자 이름');
        over('concept.card', x.line, LL.card.line, '카드 한 줄');
      }
    } else if (c.card.kind === 'flow') {
      const st = c.card.steps ?? [];
      if (st.length < LL.card.stepsMin || st.length > LL.card.stepsMax) add('concept_card', 'concept', 'concept.card', '', `${st.length}칸`, WHY.card_flow);
      for (const x of st) {
        empty('concept.card', x.label);
        over('concept.card', x.label, LL.card.stepLabel, '흐름 칸 이름');
        over('concept.card', x.line, LL.card.line, '카드 한 줄');
      }
    } else {
      add('concept_card', 'concept', 'concept.card', '', c.card.kind, WHY.card_kind);
    }
    // 주제 낱말: 제목 · 정의에 그대로, 그리고 선생님 글 · 교재 글자에 있는 낱말
    const term = squashSpace(c.term);
    if (!term || !squashSpace(c.title).includes(term) || !squashSpace(c.definition).includes(term)) {
      add('concept_topic', 'concept', 'concept.title', c.title, c.term || '(없음)', WHY.topic_title);
    } else {
      const printed = ctx.facts.map((f) => f.printed).join('\n');
      if (!squashSpace(teacherText).includes(term) && !squashSpace(printed).includes(term)) add('concept_topic', 'concept', 'concept.title', c.title, c.term, WHY.topic_source);
    }
  }

  // 같은 규칙 · 자리 · 글자는 한 번
  const key = new Set<string>();
  const unique = hits.filter((h) => {
    const k = `${h.rule}|${h.where}|${h.match}|${h.sentence}`;
    if (key.has(k)) return false;
    key.add(k);
    return true;
  });
  const textLen = [...body].length;
  const short = lookShort(ctx.data, d.steps.length, textLen);
  // 자료가 있는데(짧게 표시가 아닌데) 본문이 하한에 크게 못 미치면 경고만 남긴다(막지 않음 — 다시 부르면 돈이 든다, 실제 AI 1판 F6-2 323자)
  if (!short && textLen < V.bodyMin) {
    unique.push({ rule: 'look_body_short', field: 'body', where: 'body', sentence: '', match: `${textLen}자`, why: W.body_short, level: 'warn' });
  }
  return { passed: unique.every((h) => h.level === 'warn'), hits: unique, allowed, nameSuspects, evidence, short };
}
