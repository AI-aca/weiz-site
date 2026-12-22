/**
 * 소식지(newsletter) 응답 해석 · 검사(원장님 결정 2026-12-22). 순수 모듈. 수업 살펴보기 검사(look-check.ts checkLook)와 같은 방식을 쓴다.
 *
 * 막는 것(level 'block' — 하나라도 있으면 불합격 rejected)
 *   aiTextCheck(공용): 원칙 1(숫자 · 한글 수 · 요일 · 때 · 상대 날짜 · 학년 · 학교 · 사람 이름 · 서식) · 금지 문구 · 개인정보 모양 · 보이지 않는 글자 · 본사 실적 ·
 *     길이. 머리말 · 소식 설명은 단락(sections), 소식 제목은 소제목(heading)으로 본다. 숫자 · 학년 · 학사 낱말(개강 · 방학 …)은 근거 줄(nlAllowTerms)에
 *     같은 글자가 있을 때만 허용(날짜 · 수량 모양 "12월" · "24일" · "3회"는 있어도 막음 — 날짜는 소식지 달력 · 일정 표가 그린다).
 *   toneGuard(handler.ts): 해요체 · 금지 부탁 어미 · 과장 낱말.
 *   evidence_missing · evidence_unknown   근거 번호가 없는 문장 · 자료에 없는 번호
 *   reaction       학생 반응 · 칭찬 · 다음 시간 낱말(REACTION_STEMS)이 근거 줄에 없는데 나옴
 *   other_org      다른 학원 · 기관 이름(look-check.ts orgsIn)
 *   look_voice     느낌표 · "친구"
 *   nl_ending      합니다체(…니다) 또는 "~해 주세요"(공지 부탁 말끝 — docs/19)로 끝나지 않는 문장
 *   look_results   본사 · 합격 · 실적 낱말
 *   name_suspect   AI 가 새로 들인 이름일 수 있는 낱말(근거 줄에 이미 있던 낱말은 묻지 않음) — nameSuspects 로 화면이 "이름인가요?"를 묻는다
 *   nl_card        없는 카드 번호 · 같은 카드에 소식 둘 · 기존 카드 + 새 소식이 카드 한도(15)를 넘음
 *   length         머리말(문장 3개 · 띄어쓰기 뺀 200자) · 소식 제목(40자) · 소식 설명(문장 3개 · 띄어쓰기 포함 400자) · 빈 칸
 * 경고(warn — 막지 않음): nl_sentences 소식 설명이 한 문장뿐, person_name_suspect(aiTextCheck).
 */
import { aiTextCheck, maskInput, type AiGuardContext, type AiLimits, type AllowedHit } from '../_shared/ai-guard.ts';
import { toneGuard } from './handler.ts';
import { orgsIn } from './look-check.ts';
import { REACTION_STEMS } from './look-prompt.ts';
import { RESULT_CLAIM_WHY, RESULT_WORD_RE, resultClaims } from './look-rules.ts';
import { ungroundedWords, unsupportedFacts } from './ground-words.ts';
import { NL_INPUT, NL_OUT, nlSources, type MaskedNewsletter } from './newsletter-request.ts';

// ── 응답 모양 ───────────────────────────────────────────

export interface NlSentence {
  text: string;
  from: string[];
}
export interface NlNewsOut {
  /** 기존 카드 번호(1부터 — 요청 data.cards 차례). 0 = 새 소식 */
  card: number;
  title: string;
  sentences: NlSentence[];
}
export interface NlDraft {
  intro: NlSentence[];
  news: NlNewsOut[];
}
export interface NlQuestion {
  id: string;
  text: string;
  choices: string[];
}
export interface NlOutput {
  questions: NlQuestion[];
  draft: NlDraft | null;
  dropped: { questions: number; choices: number };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const visible = (s: string) => [...s.normalize('NFC').replace(/\s/g, '')].length;

function sentences(v: unknown): NlSentence[] | null {
  if (!Array.isArray(v)) return null;
  const out: NlSentence[] = [];
  for (const x of v) {
    if (!isRecord(x) || !isStr(x.text) || !Array.isArray(x.from) || !x.from.every(isStr)) return null;
    out.push({ text: x.text, from: (x.from as string[]).map((f) => f.trim()) });
  }
  return out;
}

function draftOf(v: unknown): NlDraft | null | 'bad' {
  if (v === undefined || v === null) return null;
  if (!isRecord(v)) return 'bad';
  const intro = sentences(v.intro);
  if (!intro || !Array.isArray(v.news)) return 'bad';
  const news: NlNewsOut[] = [];
  for (const n of v.news) {
    if (!isRecord(n) || typeof n.card !== 'number' || !Number.isSafeInteger(n.card) || !isStr(n.title)) return 'bad';
    const ss = sentences(n.sentences);
    if (!ss) return 'bad';
    news.push({ card: n.card, title: n.title.trim(), sentences: ss });
  }
  return { intro, news };
}

/** 해석 단계에서 받는 물음 · 고르는 답 글자 수 상한(이보다 길면 다듬지 않고 버림). 화면에 가는 길이(80 · 30)는 handler 가 fitText 로 맞춘다 */
export const QUESTION_RAW_MAX = 400;
export const CHOICE_RAW_MAX = 120;

/**
 * AI 응답(JSON) → NlOutput. 모양이 틀리면 null(handler 가 error · bad_output_shape).
 * 호출 1: 물음이 하나라도 남으면 글은 버린다(물음 먼저). 물음도 글도 없으면 null. 호출 2 · 다시 만들기: 글이 있어야 한다(물음 칸은 읽지 않는다).
 */
export function parseNewsletterOutput(raw: unknown, step: MaskedNewsletter['step']): NlOutput | null {
  if (!isRecord(raw)) return null;
  const draft = draftOf(raw.draft);
  if (draft === 'bad') return null;
  const dropped = { questions: 0, choices: 0 };
  if (step !== 'first') return draft ? { questions: [], draft, dropped } : null;
  const questions: NlQuestion[] = [];
  for (const q of Array.isArray(raw.questions) ? raw.questions : []) {
    // 80자 넘는 물음 · 30자 넘는 고르는 답은 버리지 않는다 — 가린 뒤 handler 가 낱말 · 문장 끝에서 다듬는다(PR 310 채점 감점 −1, PR 304 방식). 터무니없이 긴 글(QUESTION_RAW_MAX)만 버린다
    if (!isRecord(q) || !isStr(q.text) || q.text.trim() === '' || [...q.text.trim()].length > QUESTION_RAW_MAX || questions.length >= 3) {
      dropped.questions += 1;
      continue;
    }
    const choices: string[] = [];
    for (const c of Array.isArray(q.choices) ? q.choices : []) {
      if (isStr(c) && c.trim() !== '' && [...c.trim()].length <= CHOICE_RAW_MAX && choices.length < 4 && !choices.includes(c.trim())) choices.push(c.trim());
      else dropped.choices += 1;
    }
    if (choices.length === 1) {
      dropped.choices += 1;
      choices.length = 0;
    }
    questions.push({ id: `q${questions.length + 1}`, text: q.text.trim(), choices });
  }
  if (questions.length) return { questions, draft: null, dropped };
  return draft ? { questions, draft, dropped } : null;
}

// ── 글 잇기 ─────────────────────────────────────────────

export const nlPara = (ss: readonly NlSentence[]) =>
  ss
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join(' ');

/** 화면에 돌려줄 글: intro(머리말 문단 — posts.body) · news(카드 칸 — card 는 1부터 기존 카드 번호, 새 소식은 null) */
export function newsletterText(d: NlDraft): { intro: string; news: { card: number | null; title: string; desc: string }[] } {
  return { intro: nlPara(d.intro), news: d.news.map((n) => ({ card: n.card > 0 ? n.card : null, title: n.title, desc: nlPara(n.sentences) })) };
}

// ── 검사 ────────────────────────────────────────────────

export type NlField = 'intro' | 'news';

export interface NlHit {
  rule: string;
  field: NlField;
  /** intro · news1.title · news1 · news2 … · body(자리를 못 찾은 글) */
  where: string;
  sentence: string;
  match: string;
  why: string;
  level: 'block' | 'warn';
}

export interface NlCheckContext {
  data: MaskedNewsletter;
  guard: AiGuardContext;
  centerName: string;
}

export interface NlCheckResult {
  passed: boolean;
  hits: NlHit[];
  allowed: AllowedHit[];
  nameSuspects: { field: NlField; where: string; word: string }[];
  evidence: { where: string; text: string; from: string[] }[];
}

const WHY = {
  evidence_missing: '근거 번호가 없는 문장입니다. 주요 일정 · 소식 카드 · 자료 글 · 메모 · 물음 답에 있는 내용만 씁니다.',
  evidence_unknown: '자료에 없는 근거 번호입니다. 주요 일정 · 소식 카드 · 자료 글 · 메모 · 물음 답에 있는 내용만 씁니다.',
  reaction: '학생 반응 · 칭찬 · 다음 시간 이야기는 자료에 있을 때만 씁니다.',
  other_org: '다른 학원 · 기관 이름은 쓰지 않습니다.',
  exclaim: '느낌표는 쓰지 않습니다(합니다체 — docs/19).',
  friends: '학생은 "학생", "학생들"로 부릅니다("친구들"은 쓰지 않음 — docs/19).',
  ending: '문장은 합니다체(…습니다 · …ㅂ니다)로 끝내고, 부탁은 "~해 주세요"로 끝냅니다(반말 · 명사형 끝 없음 — docs/19).',
  results: '이 글에는 본사 · 합격 · 실적 이야기를 쓰지 않습니다.',
  one_sentence: '문장 칸 하나에는 한 문장만 씁니다(문장마다 근거 번호를 붙입니다).',
  unsupported_fact: '단 근거 줄에 없는 비용 · 장소 · 준비물 · 교통 · 마감 · 효과 · 상 이야기입니다. 자료에 있는 내용만 씁니다.',
  unsupported: '단 근거 줄에 없는 낱말입니다. 자료에 있는 내용인지 확인해 주세요.',
  name: '사람 이름일 수 있는 낱말입니다. 이름이면 빼고, 이름이 아니면 "이름 아님"으로 답해 주세요.',
  card_unknown: '없는 소식 카드 번호입니다.',
  card_twice: '같은 소식 카드에 소식을 두 번 썼습니다.',
  card_many: `소식 카드는 ${NL_INPUT.cards}개까지입니다(기존 카드 + 새 소식).`,
  intro_sentences: `머리말은 ${NL_OUT.introSentences}문장까지입니다.`,
  intro: `머리말은 띄어쓰기를 빼고 ${NL_OUT.intro}자까지입니다.`,
  news_sentences: `소식 설명은 ${NL_OUT.newsSentences}문장까지입니다.`,
  news_one: `소식 설명은 ${NL_OUT.newsSentencesMin}~${NL_OUT.newsSentences}문장이 목표입니다.`,
  title: `소식 제목은 ${NL_OUT.title}자까지입니다.`,
  desc: `소식 설명은 띄어쓰기를 포함해 ${NL_OUT.desc}자까지입니다.`,
  empty: '비어 있습니다.',
  no_news: '소식이 하나도 없습니다.',
} as const;

/** 공용 검사 길이: 머리말 · 설명은 단락(설명 400자가 띄어쓰기 뺀 값보다 크므로 넉넉히), 제목은 소제목 40자. 문단 수 · 합계는 따로 본다 */
const NL_GUARD_LIMITS: AiLimits = { title: 100, summary: 100, heading: NL_OUT.title, paragraph: NL_OUT.desc, paragraphs: NL_OUT.news + 1, body: 100000 };

const squashSpace = (s: string) => s.normalize('NFC').replace(/\s+/g, '');
const NAME_TAIL_RE = /(?:에게|한테|께서|이가|이는|이를|이의|이와|이도|이랑|이|가|은|는|을|를|의|와|과|도|랑)$/u;
function inSourceText(word: string, sourceSquash: string): boolean {
  const w = squashSpace(word);
  const forms = [w, w.replace(NAME_TAIL_RE, '')].filter((x) => [...x].length >= 2);
  return forms.some((x) => sourceSquash.includes(x));
}

/** 글 → 문장(끝 기호 뒤 띄어쓰기 · 줄바꿈에서 나눔, 빈 문장 뺌) — 문장 수 한도는 칸 수가 아니라 이 수로 센다 */
export function splitSentences(text: string): string[] {
  return text
    .normalize('NFC')
    // 끝 기호 뒤 띄어쓰기 · 줄바꿈, 또는 끝 기호 바로 뒤 한글("엽니다.자습실도" — PR 314 채점 감점 −1)
    .split(/(?<=[.。?？!！])(?:\s+|(?=\p{Script=Hangul}))|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 끝 문장부호 · 닫는 따옴표 · 괄호 */
const END_MARKS = /[.。?？!！"'”’)\]」』\s]+$/u;
/** 합니다체 · "~해 주세요"(공지 부탁 말끝 — prompt.ts NOTICE_ENDING_RULE)로 끝나지 않는 문장 */
export function nlBadEndings(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.normalize('NFC').split(/(?<=[.。?？!！])\s+|\n+/u)) {
    const s = raw.trim();
    if (!s) continue;
    const bare = s.replace(END_MARKS, '');
    if (!/니다$/u.test(bare) && !/주세요$/u.test(bare)) out.push(s);
  }
  return out;
}

export function checkNewsletter(d: NlDraft, ctx: NlCheckContext): NlCheckResult {
  const hits: NlHit[] = [];
  const add = (rule: string, field: NlField, where: string, sentence: string, match: string, why: string, level: 'block' | 'warn' = 'block') =>
    hits.push({ rule, field, where, sentence, match, why, level });
  const nameSuspects: NlCheckResult['nameSuspects'] = [];
  const sources = nlSources(ctx.data);
  const ids = new Set(sources.map((s) => s.id));
  const sourceText = sources.map((s) => s.text).join('\n');
  const sourceSquash = squashSpace(sourceText);
  const text = newsletterText(d);
  // 글 칸 목록(검사 자리): 머리말 · 소식마다 제목 · 설명
  const parts: { field: NlField; where: string; text: string; heading: boolean }[] = [
    { field: 'intro', where: 'intro', text: text.intro, heading: false },
    ...text.news.flatMap((n, i) => [
      { field: 'news' as const, where: `news${i + 1}.title`, text: n.title, heading: true },
      { field: 'news' as const, where: `news${i + 1}`, text: n.desc, heading: false },
    ]),
  ];
  const whereOf = (sentence: string, heading: boolean): { field: NlField; where: string } => {
    const key = squashSpace(sentence.replace(/…$/, '')).slice(0, 20);
    const hit = key ? parts.find((p) => p.heading === heading && squashSpace(p.text).includes(key)) : undefined;
    return hit ? { field: hit.field, where: hit.where } : { field: 'intro', where: 'body' };
  };

  // 1) 공용 검사 + 말투(머리말 · 설명 = 단락, 제목 = 소제목). 제목 · 요약 칸은 쓰지 않는다(소식지 제목 · 요약은 화면이 자료로 만든다)
  const sections = [{ heading: '머리말', text: text.intro }, ...text.news.map((n) => ({ heading: n.title, text: n.desc }))];
  const main = aiTextCheck({ title: '소식지', summary: '소식지', body: '', sections }, { ...ctx.guard, limits: NL_GUARD_LIMITS });
  for (const h of main.hits) {
    if (h.field === 'title' || h.field === 'summary') continue;
    const at = h.field === 'heading' ? whereOf(h.sentence || h.match, true) : whereOf(h.sentence, false);
    // 길이 걸림의 소제목 · 단락 문장이 없으면(문단 수 등) 자리 없이 둔다
    add(h.rule, at.field, at.where, h.sentence, h.match, h.why, h.level);
  }
  const tone = toneGuard({ title: '', summary: '', body: '', sections });
  for (const h of tone.blocks) {
    if (h.field === 'title' || h.field === 'summary') continue;
    const at = whereOf(h.sentence, h.field === 'heading');
    add(h.rule, at.field, at.where, h.sentence, h.match, h.why);
  }
  const allowed: AllowedHit[] = [...(main.allowed ?? [])];

  // 2) 근거 번호 · 말끝
  const evidence: NlCheckResult['evidence'] = [];
  const eachSentence = (field: NlField, where: string, ss: readonly NlSentence[]) => {
    for (const s of ss) {
      const t = s.text.trim();
      if (!t) continue;
      evidence.push({ where, text: t, from: s.from });
      if (s.from.length === 0) add('evidence_missing', field, where, t, '근거 없음', WHY.evidence_missing);
      for (const id of s.from) if (!ids.has(id)) add('evidence_unknown', field, where, t, id, WHY.evidence_unknown);
      for (const bad of nlBadEndings(t)) add('nl_ending', field, where, bad, bad.split(/\s+/u).at(-1) ?? bad, WHY.ending);
      // 한 칸에는 한 문장(근거 번호가 문장마다 붙게 — PR 310 채점 감점 −1: 한 칸에 두 문장이면 둘째 문장이 첫 문장의 근거를 그대로 씀)
      const inner = splitSentences(t);
      if (inner.length > 1) add('nl_one_sentence', field, where, t, `${inner.length}문장`, WHY.one_sentence);
      // 알맹이 낱말 대조(PR 310 채점 감점 −2): 단 근거 줄에 없는 사실 주장 낱말(비용 · 장소 · 준비물 · 교통 · 마감 · 효과 · 상)은 막고,
      // 그 밖의 근거 줄에 없는 알맹이 낱말은 경고(화면 노란 확인 — 실제 AI 는 근거를 바꿔 말하는 일이 많아 막지 않는다, ground-words.ts 머리말)
      const cited = sources.filter((x) => s.from.includes(x.id)).map((x) => x.text).join('\n');
      const facts = unsupportedFacts(t, cited);
      for (const w of resultClaims(t, cited)) add('look_results', field, where, t, w, RESULT_CLAIM_WHY);
      for (const w of facts) add('nl_unsupported_fact', field, where, t, w, WHY.unsupported_fact);
      // 센터 이름(머리말이 센터 이름으로 시작 — 지시)은 근거 줄에 없어도 묻지 않는다
      for (const w of ungroundedWords(t, `${cited}\n${ctx.centerName}`)) if (!facts.some((f) => w.includes(f) || f.includes(w))) add('nl_unsupported', field, where, t, w, WHY.unsupported, 'warn');
    }
  };
  eachSentence('intro', 'intro', d.intro);
  d.news.forEach((n, i) => eachSentence('news', `news${i + 1}`, n.sentences));

  // 3) 반응 · 다른 기관 · 느낌표 · 친구 · 본사 실적 · 이름 의심 — 모든 글 칸
  for (const p of parts) {
    const t = p.text.normalize('NFC');
    for (const stem of REACTION_STEMS) if (t.includes(stem) && !sourceText.includes(stem)) add('reaction', p.field, p.where, t, stem, WHY.reaction);
    for (const org of orgsIn(t, ctx.centerName)) add('other_org', p.field, p.where, t, org, WHY.other_org);
    for (const m of t.matchAll(/[!！]/g)) add('look_voice', p.field, p.where, t, m[0], WHY.exclaim);
    for (const m of t.matchAll(/친구/g)) add('look_voice', p.field, p.where, t, m[0], WHY.friends);
    for (const m of t.matchAll(RESULT_WORD_RE)) add('look_results', p.field, p.where, t, m[0], WHY.results);
    // 실적 주장: 문장은 단 근거 줄과(2) 근거 번호 검사), 소식 제목은 근거 자료 전체와 맞댄다(look-rules.ts resultClaims)
    if (p.heading) for (const w of resultClaims(t, sourceText)) add('look_results', p.field, p.where, t, w, RESULT_CLAIM_WHY);
    for (const x of maskInput(t, { names: ctx.guard.knownNames ?? [], notNames: ctx.guard.notNames ?? [], aiText: true }).suspects) {
      // 근거 줄에 이미 있던 낱말은 입력 쪽에서 같은 판별을 거쳤다 — AI 가 새로 들인 낱말만 묻는다
      if (inSourceText(x.text, sourceSquash)) continue;
      add('name_suspect', p.field, p.where, t, x.text, WHY.name);
      if (!nameSuspects.some((n) => n.where === p.where && n.word === x.text)) nameSuspects.push({ field: p.field, where: p.where, word: x.text });
    }
  }

  // 4) 카드 번호 · 수 · 길이 · 문장 수
  const cardCount = ctx.data.cards.length;
  const used = new Set<number>();
  if (d.news.length === 0) add('length', 'news', 'news', '', '0개', WHY.no_news);
  d.news.forEach((n, i) => {
    const where = `news${i + 1}`;
    if (n.card < 0 || n.card > cardCount) add('nl_card', 'news', where, n.title, String(n.card), WHY.card_unknown);
    else if (n.card > 0 && used.has(n.card)) add('nl_card', 'news', where, n.title, String(n.card), WHY.card_twice);
    if (n.card > 0) used.add(n.card);
    if (n.title === '') add('length', 'news', `${where}.title`, '', '비어 있음', WHY.empty);
    const titleLen = [...n.title].length;
    if (titleLen > NL_OUT.title) add('length', 'news', `${where}.title`, n.title, `${titleLen}자`, WHY.title);
    const desc = nlPara(n.sentences);
    if (desc === '') add('length', 'news', where, '', '비어 있음', WHY.empty);
    const descLen = [...desc].length;
    if (descLen > NL_OUT.desc) add('length', 'news', where, desc, `${descLen}자`, WHY.desc);
    const count = n.sentences.reduce((k, s) => k + splitSentences(s.text.trim()).length, 0);
    if (count > NL_OUT.newsSentences) add('length', 'news', where, desc, `${count}문장`, WHY.news_sentences);
    else if (count === 1) add('nl_sentences', 'news', where, desc, '1문장', WHY.news_one, 'warn');
  });
  const newCount = d.news.filter((n) => n.card === 0).length;
  if (cardCount + newCount > NL_INPUT.cards) add('nl_card', 'news', 'news', '', `${cardCount + newCount}개`, WHY.card_many);
  if (text.intro === '') add('length', 'intro', 'intro', '', '비어 있음', WHY.empty);
  const introCount = d.intro.reduce((k, s) => k + splitSentences(s.text.trim()).length, 0);
  if (introCount > NL_OUT.introSentences) add('length', 'intro', 'intro', text.intro, `${introCount}문장`, WHY.intro_sentences);
  const introLen = visible(text.intro);
  if (introLen > NL_OUT.intro) add('length', 'intro', 'intro', text.intro, `${introLen}자`, WHY.intro);

  // 같은 규칙 · 자리 · 글자는 한 번
  const key = new Set<string>();
  const unique = hits.filter((h) => {
    const k = `${h.rule}|${h.where}|${h.match}|${h.sentence}`;
    if (key.has(k)) return false;
    key.add(k);
    return true;
  });
  return { passed: unique.every((h) => h.level === 'warn'), hits: unique, allowed, nameSuspects, evidence };
}
