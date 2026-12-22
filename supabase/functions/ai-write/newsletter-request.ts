/**
 * 소식지(newsletter) 요청 검사 · 가리기 · 근거 줄(원장님 결정 2026-12-22 "소식 문장까지 알아서"). 순수 모듈.
 *
 * 걸음(수업 살펴보기와 같은 세 걸음 — 사진은 없다)
 *   first    호출 1: 자료 → 글, 또는 자료가 모자라면 물음(1~3개, 글 없음)
 *   answers  호출 2: 물음 답 + 같은 자료 → 글(다시 묻지 않음)
 *   again    다시 만들기: 같은 자료(+ 앞서 받은 답) + 고칠 점 → 글
 *
 * 요청 data
 *   month    소식지 달 'YYYY-MM'(필수)
 *   events   주요 일정 [{ kind, title, target, note, start?, end? }](0~60줄) — kind 는 closed · open · exam · event · term · pay · ''(src/lib/post-newsletter.ts NL_KINDS),
 *            start · end(날짜)는 읽지 않는다(AI · 기록에 넣지 않음 — 날짜는 소식지 달력 · 일정 표가 그린다). 제목이 빈 줄은 근거로 쓰지 않는다
 *   cards    소식 카드 [{ title, target, desc, period?, table?, monthly? }](0~15개) — period · table · monthly 는 읽지 않는다(기간 · 표는 카드가 그대로 그린다)
 *   source   올린 자료에서 읽은 글자(선택, 3,000자). 줄마다 근거 번호(s)가 붙는다
 *   answers  물음 답 [{ id: 'q1'~'q3', question, answer | null }] — first 에는 없어야 하고 answers 걸음에는 1개 이상
 * 칸 글자 수는 화면 칸 한도(src/lib/post-newsletter.ts NL_LIMITS)와 같다. 넘으면 자르지 않고 거절한다.
 * 근거 번호: e{n} = data.events[n-1], c{n} = data.cards[n-1](요청 배열 차례, 1부터 — 빈 줄은 번호를 건너뛴다), s{n} 자료 글 줄, m{n} 메모 줄, a{n} 물음 n 답.
 */
import { CLASS_LOOK_LIMITS as LL, maskInput, type AllowSource, type NameSuspect } from '../_shared/ai-guard.ts';
import { LOOK_STEPS, memoLines, type LookAnswer, type LookStep } from './look-request.ts';
import type { NameAnswers } from './request.ts';

/** 입력 한도(화면 소식지 칸 NL_LIMITS 와 같은 값 + 자료 글) */
export const NL_INPUT = {
  events: 60,
  eventTitle: 40,
  eventTarget: 30,
  eventNote: 60,
  cards: 15,
  cardTitle: 40,
  cardTarget: 30,
  cardDesc: 400,
  /** 올린 자료에서 읽은 글자 */
  source: 3000,
  /** 자료 글 줄 수(넘는 줄은 마지막 줄에 이어 붙인다) */
  sourceLines: 40,
} as const;

/** 응답 한도(지시 newsletter-prompt.ts · 검사 newsletter-check.ts 가 같이 쓴다) */
export const NL_OUT = {
  /** 머리말 문장 수 · 글자 수(띄어쓰기 뺀) */
  introSentences: 3,
  intro: 200,
  /** 소식 수(기존 카드 + 새 카드가 카드 한도 NL_INPUT.cards 를 넘지 않게) */
  news: NL_INPUT.cards,
  /** 소식 하나 문장 수(지시 2~3, 1 은 경고, 4 이상 막음) */
  newsSentencesMin: 2,
  newsSentences: 3,
  /** 소식 제목 · 설명(띄어쓰기 포함 — 카드 칸 한도와 같음) */
  title: NL_INPUT.cardTitle,
  desc: NL_INPUT.cardDesc,
} as const;

/** 소식지 일정 종류(src/lib/post-newsletter.ts NL_KINDS 와 같은 글자 — 서버는 src 를 불러오지 않는다) */
export const NL_KIND_LABEL: Readonly<Record<string, string>> = {
  closed: '휴원',
  open: '공휴일 정상수업',
  exam: '시험·평가',
  event: '행사',
  term: '개강·종강',
  pay: '납부',
};

export interface NlEvent {
  kind: string;
  title: string;
  target: string;
  note: string;
}
export interface NlCard {
  title: string;
  target: string;
  desc: string;
}
export interface NewsletterData {
  newsletter: true;
  step: LookStep;
  month: string;
  events: NlEvent[];
  cards: NlCard[];
  source: string;
  answers: LookAnswer[];
}

export const NL_INPUT_MESSAGE: Readonly<Record<string, string>> = {
  nl_center_only: '소식지는 센터 글에서만 AI 로 만들 수 있습니다.',
  nl_bad_step: '소식지 AI 걸음이 올바르지 않습니다. 처음부터 다시 만들어 주세요.',
  nl_bad_month: '소식지 달(YYYY-MM)이 올바르지 않습니다.',
  nl_too_many_events: `주요 일정은 ${NL_INPUT.events}줄까지입니다.`,
  nl_bad_event: '주요 일정 줄이 올바르지 않습니다.',
  nl_event_too_long: `일정 이름은 ${NL_INPUT.eventTitle}자, 대상은 ${NL_INPUT.eventTarget}자, 덧붙임은 ${NL_INPUT.eventNote}자까지입니다.`,
  nl_too_many_cards: `소식 카드는 ${NL_INPUT.cards}개까지입니다.`,
  nl_bad_card: '소식 카드가 올바르지 않습니다.',
  nl_card_too_long: `카드 제목은 ${NL_INPUT.cardTitle}자, 대상은 ${NL_INPUT.cardTarget}자, 설명은 ${NL_INPUT.cardDesc}자까지입니다.`,
  nl_source_too_long: `자료에서 읽은 글은 ${NL_INPUT.source.toLocaleString('en-US')}자까지입니다.`,
  nl_no_material: '소식 글을 쓸 자료가 없습니다. 주요 일정 · 소식 카드 · 메모 가운데 하나를 넣어 주세요.',
  nl_bad_answers: '물음 답이 올바르지 않습니다. 처음부터 다시 만들어 주세요.',
  nl_no_answers: '물음 답이 없습니다. 처음부터 다시 만들어 주세요.',
  nl_answer_too_long: `물음 답은 ${LL.answer}자까지입니다.`,
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clean = (s: string) => [...maskInput(s).text].length;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** 글자 칸(없으면 빈 글). 글자가 아니면 null */
const str = (v: unknown): string | null => (v === undefined || v === null ? '' : typeof v === 'string' ? v : null);

/** 요청 data 검사. 메모는 request.ts 가 따로 본다(nl_no_material 판단에 memo 를 받는다) */
export function parseNewsletterData(step: unknown, data: Record<string, unknown>, memo: string): { ok: true; value: NewsletterData } | { ok: false; code: string } {
  const fail = (code: string) => ({ ok: false as const, code });
  if (typeof step !== 'string' || !(LOOK_STEPS as readonly string[]).includes(step)) return fail('nl_bad_step');
  const s = step as LookStep;
  if (typeof data.month !== 'string' || !MONTH_RE.test(data.month)) return fail('nl_bad_month');

  const rawEvents = data.events ?? [];
  if (!Array.isArray(rawEvents)) return fail('nl_bad_event');
  if (rawEvents.length > NL_INPUT.events) return fail('nl_too_many_events');
  const events: NlEvent[] = [];
  for (const e of rawEvents) {
    if (!isRecord(e)) return fail('nl_bad_event');
    const kind = str(e.kind);
    const title = str(e.title);
    const target = str(e.target);
    const note = str(e.note);
    if (kind === null || title === null || target === null || note === null) return fail('nl_bad_event');
    if (kind !== '' && !(kind in NL_KIND_LABEL)) return fail('nl_bad_event');
    if (clean(title) > NL_INPUT.eventTitle || clean(target) > NL_INPUT.eventTarget || clean(note) > NL_INPUT.eventNote) return fail('nl_event_too_long');
    // 날짜(start · end)는 읽지 않는다. 빈 줄도 남긴다 — 근거 번호 · 이름 물음 item 이 화면 줄 번호와 같게
    events.push({ kind, title, target, note });
  }

  const rawCards = data.cards ?? [];
  if (!Array.isArray(rawCards)) return fail('nl_bad_card');
  if (rawCards.length > NL_INPUT.cards) return fail('nl_too_many_cards');
  const cards: NlCard[] = [];
  for (const c of rawCards) {
    if (!isRecord(c)) return fail('nl_bad_card');
    const title = str(c.title);
    const target = str(c.target);
    const desc = str(c.desc);
    if (title === null || target === null || desc === null) return fail('nl_bad_card');
    if (clean(title) > NL_INPUT.cardTitle || clean(target) > NL_INPUT.cardTarget || clean(desc) > NL_INPUT.cardDesc) return fail('nl_card_too_long');
    cards.push({ title, target, desc });
  }

  const source = str(data.source);
  if (source === null) return fail('bad_data');
  if (clean(source) > NL_INPUT.source) return fail('nl_source_too_long');

  const rawAnswers = data.answers ?? [];
  if (!Array.isArray(rawAnswers)) return fail('nl_bad_answers');
  if (s === 'first' && rawAnswers.length > 0) return fail('nl_bad_step');
  if (rawAnswers.length > LL.questions) return fail('nl_bad_answers');
  const answers: LookAnswer[] = [];
  for (const a of rawAnswers) {
    if (!isRecord(a) || typeof a.id !== 'string' || !/^q[1-3]$/.test(a.id) || answers.some((x) => x.id === a.id)) return fail('nl_bad_answers');
    if (typeof a.question !== 'string' || clean(a.question) > LL.question) return fail('nl_bad_answers');
    let answer: string | null = null;
    if (a.answer !== null && a.answer !== undefined) {
      if (typeof a.answer !== 'string') return fail('nl_bad_answers');
      if (clean(a.answer) > LL.answer) return fail('nl_answer_too_long');
      answer = a.answer.trim() === '' ? null : a.answer;
    }
    answers.push({ id: a.id, question: a.question, answer });
  }
  if (s === 'answers' && answers.length === 0) return fail('nl_no_answers');

  const has = (t: string) => clean(t) > 0 && t.trim() !== '';
  const material = events.some((e) => has(e.title)) || cards.some((c) => has(c.title) || has(c.desc)) || has(source) || has(memo);
  if (!material) return fail('nl_no_material');

  return { ok: true, value: { newsletter: true, step: s, month: data.month, events, cards, source, answers } };
}

// ── 가리기 ──────────────────────────────────────────────

export interface MaskedNewsletter {
  template: 'newsletter';
  center: string;
  step: LookStep;
  month: string;
  events: NlEvent[];
  cards: NlCard[];
  /** 자료 글 줄(가린 뒤, 빈 줄 뺌) */
  sourceLines: string[];
  memoLines: string[];
  answers: LookAnswer[];
}

export interface NlSuspect extends NameSuspect {
  field: 'event' | 'card' | 'source' | 'memo' | 'again' | 'answer';
  item?: number;
}

export interface MaskedNewsletterRequest {
  data: MaskedNewsletter;
  memo: string;
  again: string | null;
  masked: number;
  names: string[];
  asked: string[];
  notNames: string[];
  suspects: NlSuspect[];
}

/** 자료 글 → 줄(빈 줄 뺌). NL_INPUT.sourceLines 를 넘는 줄은 마지막 줄에 이어 붙인다 */
export function sourceLines(source: string): string[] {
  const lines = source
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length <= NL_INPUT.sourceLines) return lines;
  return [...lines.slice(0, NL_INPUT.sourceLines - 1), lines.slice(NL_INPUT.sourceLines - 1).join(' ')];
}

/**
 * 모든 글 칸을 가린다(look-request.ts maskLook 과 같은 방식 — 확실 이름은 모든 칸에서 모은 뒤 모든 칸에서 가리고, 답 없는 의심은 suspects).
 * 자료 글(올린 자료에서 읽은 글자)은 입력 규칙으로 본다(이름표 · 명단이 들어오는 길). 물음 글은 AI 가 만든 글이라 AI 글 규칙.
 */
export function maskNewsletter(
  data: NewsletterData,
  memo: string,
  again: string | null,
  answersFor: NameAnswers,
  screenMasked: number,
  centerName: string,
): MaskedNewsletterRequest {
  let masked = 0;
  const names = new Set<string>();
  const suspects: NlSuspect[] = [];
  const asked = answersFor.names;
  const notNames = answersFor.not_names;
  const texts = [
    ...data.events.flatMap((e) => [e.title, e.target, e.note]),
    ...data.cards.flatMap((c) => [c.title, c.target, c.desc]),
    data.source,
    memo,
    again ?? '',
    ...data.answers.flatMap((a) => [a.question, a.answer ?? '']),
  ];
  const known = [...new Set(texts.flatMap((t) => maskInput(t, { asked, notNames }).names))];
  const mask = (s: string, field: NlSuspect['field'], item?: number, aiText = false) => {
    const r = maskInput(s, { names: known, asked, notNames, aiText });
    masked += r.masked;
    for (const n of r.names) names.add(n);
    const lead = r.text.length - r.text.trimStart().length;
    for (const x of r.suspects) suspects.push({ ...x, index: x.index - lead, end: x.end - lead, field, ...(item === undefined ? {} : { item }) });
    return r.text.trim();
  };
  const events = data.events.map((e, i) => ({ kind: e.kind, title: mask(e.title, 'event', i), target: mask(e.target, 'event', i), note: mask(e.note, 'event', i) }));
  const cards = data.cards.map((c, i) => ({ title: mask(c.title, 'card', i), target: mask(c.target, 'card', i), desc: mask(c.desc, 'card', i) }));
  const source = mask(data.source, 'source');
  const memoText = mask(memo, 'memo');
  const answers = data.answers.map((a, i) => ({ id: a.id, question: mask(a.question, 'answer', i, true), answer: a.answer === null ? null : mask(a.answer, 'answer', i) || null }));
  const againText = again === null ? null : mask(again, 'again') || null;
  return {
    data: { template: 'newsletter', center: centerName, step: data.step, month: data.month, events, cards, sourceLines: sourceLines(source), memoLines: memoLines(memoText), answers },
    memo: memoText,
    again: againText,
    masked: masked + screenMasked,
    names: [...names],
    asked: [...asked],
    notNames: [...notNames],
    suspects,
  };
}

// ── 근거 줄 · 허용 낱말 ──────────────────────────────────

export interface NlSource {
  /** e3 · c1 · s2 · m1 · a1 */
  id: string;
  /** 화면에 보일 출처 이름("주요 일정 3줄" · "소식 카드 1" · "자료 글 2줄" · "메모 1줄" · "물음 1 답") */
  label: string;
  /** 올린 자료에서 읽은 글(사람이 넣지 않음)이면 true — 허용 낱말 노란 확인 */
  ref: boolean;
  text: string;
}

export const eventText = (e: NlEvent) =>
  [`${e.kind ? `${NL_KIND_LABEL[e.kind]}: ` : ''}${e.title}`, e.target ? `대상: ${e.target}` : '', e.note].filter(Boolean).join(' / ');
export const cardText = (c: NlCard) => [c.title, c.target ? `대상: ${c.target}` : '', c.desc].filter(Boolean).join(' / ');

/** 근거 줄 전부(번호는 요청 배열 차례 — 빈 줄은 번호를 건너뛴다) */
export function nlSources(d: MaskedNewsletter): NlSource[] {
  const out: NlSource[] = [];
  d.events.forEach((e, i) => {
    if (e.title) out.push({ id: `e${i + 1}`, label: `주요 일정 ${i + 1}줄`, ref: false, text: eventText(e) });
  });
  d.cards.forEach((c, i) => {
    if (c.title || c.desc) out.push({ id: `c${i + 1}`, label: `소식 카드 ${i + 1}`, ref: false, text: cardText(c) });
  });
  d.sourceLines.forEach((t, i) => out.push({ id: `s${i + 1}`, label: `자료 글 ${i + 1}줄`, ref: true, text: t }));
  d.memoLines.forEach((t, i) => out.push({ id: `m${i + 1}`, label: `메모 ${i + 1}줄`, ref: false, text: t }));
  for (const a of d.answers) {
    if (a.answer !== null) out.push({ id: `a${a.id.slice(1)}`, label: `물음 ${a.id.slice(1)} 답`, ref: false, text: `${a.question} — ${a.answer}` });
  }
  return out;
}

/** 일정 줄에서 사람이 쓴 글만(제목 · 대상 · 메모). 갈래 이름(NL_KIND_LABEL — "개강·종강")은 사람이 고른 칸이지 쓴 말이 아니다 */
const eventOwnText = (e: NlEvent) => [e.title, e.target, e.note].filter(Boolean).join(" / ");

/**
 * aiTextCheck allowTerms: 숫자 · 학년 · 학사 낱말은 근거 줄에 같은 글자가 있을 때만(날짜 · 수량 모양은 있어도 막는다 — ai-guard.ts).
 * 일정 줄은 갈래 이름을 빼고 맞댄다(PR 325 채점 — 개강 일정만 넣은 달에 갈래 이름 "개강·종강"의 "종강"이 허용되었다). 근거 번호 맞대기(nlSources)는 갈래 이름을 그대로 둔다.
 */
export function nlAllowTerms(d: MaskedNewsletter): AllowSource[] {
  const own = new Map<string, string>(d.events.flatMap((e, i) => (e.title ? [[`e${i + 1}`, eventOwnText(e)] as const] : [])));
  return nlSources(d).map((s) => ({ source: s.label, text: own.get(s.id) ?? s.text, fromReference: s.ref }));
}
