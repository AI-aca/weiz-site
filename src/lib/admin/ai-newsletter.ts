/**
 * 소식지 AI 문장(원장님 요구 2026-12-22 "1. 소식 문장까지 알아서") — 화면 쪽 호출부. 서버 함수는 supabase/functions/ai-write 의 newsletter 틀(PR #310)이다.
 *
 * 요청 · 응답 모양은 서버 보고서(reviews/newsletter-ai-1222 "화면이 부를 요청 · 응답") 그대로다.
 *   요청 { template: 'newsletter', center_id, post_id|null, step: 'first'|'answers'|'again', data: { month, events, cards, source?, answers? }, memo, again_reason?, screen_masked?, name_answers? }
 *   물음(first 만) { ok: true, kind: 'questions', run_id, questions: [{ id, text, choices }], tries_left }
 *   글 { ok: true, kind: 'draft', run_id, intro, news: [{ card: number|null, title, desc }], body, checks: { hits }, tries_left }
 *   글 이름 물음 { ok: false, reason: 'confirm', code: 'name_confirm', kind: 'draft', draft: { intro, news, body }, hits, name_suspects } — 모두 "이름 아님"이면 그 글을 쓴다
 *   불합격 { ok: false, reason: 'rejected', kind: 'draft', draft, hits } — 넣지 않는다
 *   닫힘 · 실패 · 입력 이름 물음 — 다른 틀과 같다(./ai-write.ts readResponse)
 *
 * - 날짜는 문장에 쓰지 않는다(서버 지시). 달력 · 일정 표 · 카드 기간 칸이 그린다 — 그래서 일정의 start · end, 카드의 period · table · monthly 는 보내도 서버가 읽지 않는다.
 *   화면은 아예 보내지 않는다(제목 · 대상 · 설명 · 종류만).
 * - 메모 · 자료 글 · 일정 · 카드 글은 보내기 전에 화면에서도 가린다(maskMemo — 전화 · 이메일 · 주민번호 · 이름 후보). 서버도 다시 가린다.
 * - 물음은 한 번만(first 응답) 묻는다. 건너뛰면 답 null 로 보내 짧은 글을 받는다.
 * - news 의 card = 기존 카드 번호(1부터, 보낸 data.cards 차례) → 그 카드의 제목 · 설명 칸만 바꾼다. null = 새 카드(15개까지). 기간 · 대상 · 표 · 매월은 그대로.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendAi } from './ai-gate.ts';
import { AI_FUNCTION, AI_WAIT_MS, maskMemo, noAnswers, readResponse, type AiResult, type AskItem, type NameAnswers } from './ai-write.ts';
import type { LookAnswer, LookQuestion } from './ai-look.ts';
import { emptyCard, type NlCardIn, type NlInput } from './editor/newsletter.ts';
import { isImageRef } from '../post-body.ts';

type Rec = Record<string, unknown>;
const obj = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

/** 서버 상한(newsletter-request.ts) — 넘으면 서버가 input 으로 막으므로 화면이 먼저 자른다 */
export const NL_AI_LIMITS = { source: 3000, memo: 1000, events: 60, cards: 15, title: 40, target: 30, note: 60, desc: 400, answer: 60, again: 100 } as const;

export type NlStep = 'first' | 'answers' | 'again';

export interface NlAiRequest {
  template: 'newsletter';
  center_id: string | null;
  post_id: number | null;
  step: NlStep;
  data: {
    month: string;
    events: { kind: string; title: string; target: string; note: string }[];
    cards: { title: string; target: string; desc: string }[];
    source?: string;
    answers?: LookAnswer[];
  };
  memo: string;
  again_reason?: string;
  screen_masked?: number;
  name_answers?: { names: string[]; not_names: string[] };
}

export interface NlNews {
  /** 기존 카드 번호(1부터) · null = 새 카드 */
  card: number | null;
  title: string;
  desc: string;
}
export interface NlHit {
  rule: string;
  where: string;
  sentence: string;
  match: string;
  why: string;
}
export type NlResult =
  | { kind: 'questions'; run_id: number | null; questions: LookQuestion[]; tries_left: number | null }
  | {
      kind: 'draft';
      /** passed = 통과, names = 걸린 것이 이름 의심뿐(모두 "이름 아님"이면 씀), rejected = 막는 걸림(넣지 않음) */
      state: 'passed' | 'names' | 'rejected';
      run_id: number | null;
      intro: string;
      news: NlNews[];
      hits: NlHit[];
      names: string[];
      tries_left: number | null;
    }
  | { kind: 'confirm'; asks: AskItem[]; message: string }
  | Extract<AiResult, { kind: 'failed' }>;

/**
 * 요청 만들기. source = 자료로 만들기에서 넘겨받은 자료 글(가린 글), memo = 이 화면의 [AI 에게 전할 말].
 * 화면이 찾은 이름 의심에 답이 없으면 asks 가 남는다 — 부르지 않고 먼저 묻는다.
 */
export function buildNlRequest(o: {
  center_id: string | null;
  post_id: number | null;
  step: NlStep;
  input: NlInput;
  source: string;
  memo: string;
  answers?: LookAnswer[];
  again?: string;
  names?: NameAnswers;
}): { request: NlAiRequest; masked: number; asks: AskItem[] } {
  const names = o.names ?? noAnswers();
  let masked = 0;
  const asks: AskItem[] = [];
  const cut = (v: string, n: number, field: string) => {
    const m = maskMemo(v.replace(/\s+/g, ' ').trim(), n, names, field);
    masked += m.masked;
    asks.push(...m.asks);
    return m.text;
  };
  const events = o.input.events
    .filter((e) => e.title.trim())
    .slice(0, NL_AI_LIMITS.events)
    .map((e) => ({ kind: e.kind, title: cut(e.title, NL_AI_LIMITS.title, 'event'), target: cut(e.target, NL_AI_LIMITS.target, 'event'), note: cut(e.note, NL_AI_LIMITS.note, 'event') }));
  const cards = o.input.cards
    .slice(0, NL_AI_LIMITS.cards)
    .map((c) => ({ title: cut(c.title, NL_AI_LIMITS.title, 'card'), target: cut(c.target, NL_AI_LIMITS.target, 'card'), desc: cut(c.desc, NL_AI_LIMITS.desc, 'card') }));
  const src = maskMemo(o.source, NL_AI_LIMITS.source, names, 'source');
  const memo = maskMemo(o.memo, NL_AI_LIMITS.memo, names, 'memo');
  masked += src.masked + memo.masked;
  asks.push(...src.asks, ...memo.asks);
  const data: NlAiRequest['data'] = { month: o.input.month, events, cards };
  if (src.text) data.source = src.text;
  if (o.answers?.length && o.step !== 'first') data.answers = o.answers.map((a) => ({ ...a, answer: a.answer === null ? null : a.answer.slice(0, NL_AI_LIMITS.answer) }));
  const request: NlAiRequest = { template: 'newsletter', center_id: o.center_id, post_id: o.post_id, step: o.step, data, memo: memo.text };
  if (o.step === 'again' && o.again?.trim()) request.again_reason = o.again.trim().slice(0, NL_AI_LIMITS.again);
  if (masked > 0) request.screen_masked = masked;
  if (names.names.length || names.notNames.length) request.name_answers = { names: names.names.slice(0, 50), not_names: names.notNames.slice(0, 50) };
  const seen = new Set<string>();
  const open = asks.filter((a) => !names.names.includes(a.key) && !names.notNames.includes(a.key) && !seen.has(a.key) && seen.add(a.key));
  return { request, masked, asks: open };
}

/** 보낼 자료가 있는가(서버 nl_no_material 과 같은 기준 — 일정 제목 · 카드 제목 또는 설명 · 자료 글 · 메모) */
export function nlHasMaterial(input: NlInput, source: string, memo: string): boolean {
  return input.events.some((e) => e.title.trim()) || input.cards.some((c) => c.title.trim() || c.desc.trim()) || Boolean(source.trim()) || Boolean(memo.trim());
}

function questionsOf(v: unknown): LookQuestion[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const qs = v.map(obj).filter((q) => /^q[1-3]$/.test(str(q.id)) && str(q.text).trim() !== '');
  if (qs.length !== v.length) return null;
  return qs.map((q) => ({ id: str(q.id), text: str(q.text), choices: strs(q.choices).filter((c) => c.trim() !== '').slice(0, 4) }));
}
function newsOf(v: unknown): NlNews[] | null {
  if (!Array.isArray(v)) return null;
  const out: NlNews[] = [];
  for (const x of v) {
    const o = obj(x);
    if (typeof o.title !== 'string' || typeof o.desc !== 'string') return null;
    const card = o.card === null || o.card === undefined ? null : int(o.card);
    if (o.card !== null && o.card !== undefined && (card === null || card < 1)) return null;
    out.push({ card, title: o.title, desc: o.desc });
  }
  return out;
}
const hitsOf = (v: unknown): NlHit[] =>
  (Array.isArray(v) ? v : []).map((x) => {
    const o = obj(x);
    return { rule: str(o.rule), where: str(o.where), sentence: str(o.sentence), match: str(o.match), why: str(o.why) };
  });
const BAD: Extract<AiResult, { kind: 'failed' }> = { kind: 'failed', reason: 'error', message: '응답 모양이 약속과 다릅니다.', run_id: null, status: 200 };

/** 응답 → 화면 결과. 물음 · 글은 여기서, 닫힘 · 실패 · 입력 이름 물음은 다른 틀과 같은 읽기(readResponse) */
export function readNlResponse(body: unknown, status: number | null = 200): NlResult {
  const o = obj(body);
  if (status !== 401 && o.kind === 'questions' && o.ok === true) {
    const questions = questionsOf(o.questions);
    if (!questions) return { ...BAD, run_id: int(o.run_id) };
    return { kind: 'questions', run_id: int(o.run_id), questions, tries_left: int(o.tries_left) };
  }
  if (status !== 401 && o.kind === 'draft') {
    const passed = o.ok === true;
    const d = passed ? o : obj(o.draft);
    const news = newsOf(d.news);
    const state = passed ? 'passed' : o.reason === 'confirm' ? 'names' : o.reason === 'rejected' ? 'rejected' : null;
    if (typeof d.intro !== 'string' || !news || !state) return { ...BAD, run_id: int(o.run_id) };
    const names = (Array.isArray(o.name_suspects) ? o.name_suspects : []).map((x) => str(obj(x).word).trim()).filter(Boolean);
    return {
      kind: 'draft',
      state,
      run_id: int(o.run_id),
      intro: d.intro,
      news,
      hits: passed ? [] : hitsOf(o.hits),
      names: [...new Set(names)],
      tries_left: int(o.tries_left),
    };
  }
  const r = readResponse(body, status);
  if (r.kind === 'confirm' || r.kind === 'failed') return r;
  return { ...BAD, run_id: r.run_id };
}

export async function callNl(supabase: SupabaseClient, request: NlAiRequest, waitMs: number = AI_WAIT_MS): Promise<NlResult> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, waitMs);
  const late = (): NlResult => ({ kind: 'failed', reason: 'timeout', message: `${Math.round(waitMs / 1000)}초 동안 응답이 없었습니다.`, run_id: null, status: null });
  try {
    const { data, error } = await sendAi(supabase, AI_FUNCTION, request, { signal: ctrl.signal });
    if (!error) return readNlResponse(data, 200);
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      let body: unknown = null;
      try {
        body = await context.clone().json();
      } catch {
        // JSON 이 아닌 오류 본문: 상태 번호로만 나눈다(404 함수 없음 → off)
      }
      return readNlResponse(body, context.status);
    }
    if (timedOut) return late();
    return { kind: 'failed', reason: 'error', message: (error as { message?: string }).message ?? '', run_id: null, status: null };
  } catch (e) {
    if (timedOut) return late();
    return { kind: 'failed', reason: 'error', message: e instanceof Error ? e.message : '', run_id: null, status: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * AI 문장을 소식지 자료에 넣기: 기존 카드는 제목 · 설명만, 새 소식은 카드를 더한다(15개까지 — 넘는 소식은 넣지 않고 수를 돌려준다).
 * 서버가 같은 카드를 두 번 보내면 처음 것만 쓴다. 기간 · 대상 · 표 · 매월 사용은 바꾸지 않는다.
 */
/**
 * [이 문장 쓰기]의 머리말: AI 머리말로 바꾸되, 이미 넣어 둔 사진 줄([이미지 n] — 사진 칸 [본문에 넣기])은 잃지 않게 머리말 뒤에 그대로 둔다
 * (붙어 있던 줄은 붙인 채로 — 사진 묶음 · 따로 놓기가 바뀌지 않게). PR #315 채점 −2.
 */
/**
 * 머리말 칸에 손으로 쓴 글(사진 줄 [이미지 n] 을 뺀 글, 앞뒤 빈칸 정리). [이 문장 쓰기]가 바꿀 글이 있는지 — 있고 AI 머리말과 다르면 먼저 묻는다(PR #315 채점 권고 1)
 */
export function introHandText(body: string): string {
  return body
    .split(/\r?\n/)
    .filter((line) => !isImageRef(line.trim()))
    .join('\n')
    .trim();
}

export function introWithImages(intro: string, body: string): { body: string; kept: number } {
  const groups: string[][] = [];
  let run: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (isImageRef(line.trim())) run.push(line.trim());
    else if (run.length) {
      groups.push(run);
      run = [];
    }
  }
  if (run.length) groups.push(run);
  const text = intro.trim();
  const tail = groups.map((g) => g.join('\n')).join('\n\n');
  return { body: tail ? (text ? `${text}\n\n${tail}` : tail) : text, kept: groups.reduce((n, g) => n + g.length, 0) };
}

export function applyNews(input: NlInput, news: readonly NlNews[]): { input: NlInput; changed: number; added: number; dropped: number } {
  const cards: NlCardIn[] = input.cards.map((c) => ({ ...c }));
  const used = new Set<number>();
  let changed = 0;
  let added = 0;
  let dropped = 0;
  for (const n of news) {
    const title = n.title.trim().slice(0, NL_AI_LIMITS.title);
    const desc = n.desc.trim().slice(0, NL_AI_LIMITS.desc);
    if (n.card !== null) {
      const i = n.card - 1;
      if (i < 0 || i >= input.cards.length || used.has(i)) {
        dropped += 1;
        continue;
      }
      used.add(i);
      cards[i] = { ...cards[i], title: title || cards[i].title, desc: desc || cards[i].desc };
      changed += 1;
    } else if (cards.length < NL_AI_LIMITS.cards) {
      cards.push({ ...emptyCard(), title, desc });
      added += 1;
    } else dropped += 1;
  }
  return { input: { ...input, cards }, changed, added, dropped };
}

/** 물음 답 → 서버 answers(null = 건너뛰기) */
export function nlAnswers(qs: readonly LookQuestion[], picks: Readonly<Record<string, string | null>>): LookAnswer[] {
  return qs.map((q) => {
    const v = picks[q.id];
    return { id: q.id, question: q.text, answer: v === null || v === undefined || !v.trim() ? null : v.trim().slice(0, NL_AI_LIMITS.answer) };
  });
}

// ── 화면 문구(말투 기준 docs/19 — 합니다체) ─────────────────────
export const NL_AI_TEXT = {
  title: 'AI 소식 문장',
  help: '주요 일정 · 소식 카드 · 넘겨받은 자료 글로 머리말과 카드 설명 문장을 씁니다. 날짜 · 요일 · 시각은 문장에 쓰지 않습니다(달력 · 일정 표 · 카드 기간이 보여 줍니다).',
  memo: 'AI 에게 전할 말',
  memoHelp: '이번 달에 꼭 전할 소식 · 강조할 점을 적습니다. 학생 이름 · 연락처는 적지 않습니다.',
  source: (n: number) => `자료로 만들기에서 넘겨받은 자료 글 ${n.toLocaleString('ko-KR')}자를 함께 보냅니다.`,
  make: 'AI 로 소식 문장 만들기',
  again: '다시 만들기',
  againLabel: '고칠 점',
  wait: 'AI 가 소식 문장을 쓰는 중입니다…',
  noMaterial: '보낼 자료가 없습니다. 주요 일정 · 소식 카드를 넣거나 [AI 에게 전할 말]을 적어 주세요.',
  noMonth: '달을 먼저 고르세요.',
  noCenter: '센터를 먼저 고르세요.',
  askTitle: (n: number) => `AI 가 묻는 것 ${n}가지 — 한 번만 묻습니다`,
  askHelp: '아는 것만 답하세요. 모르면 [건너뛰기] — 자료에 있는 것만으로 짧게 씁니다.',
  askOwn: '직접 적기',
  askSkip: '건너뛰기',
  askSend: '답하고 문장 만들기',
  askSkipAll: '모두 건너뛰고 만들기',
  resultTitle: 'AI 가 쓴 소식 문장',
  intro: '머리말',
  newsNew: '새 소식 카드',
  newsCard: (n: number) => `소식 카드 ${n}`,
  use: '이 문장 쓰기',
  useNames: '이름이 아닙니다 — 이 문장 쓰기',
  used: (c: number, a: number) => `머리말과 소식 카드 ${c + a}개(${a ? `새 카드 ${a}개 포함` : '기존 카드'})에 넣었습니다. 아래 칸에서 고칠 수 있습니다.`,
  dropped: (n: number) => `카드가 15개를 넘어 소식 ${n}개는 넣지 않았습니다.`,
  /** 머리말 칸에 손으로 쓴 글이 있을 때 [이 문장 쓰기] 전에 묻는다(PR #315 채점 권고 1) */
  replaceAsk: '머리말 칸에 쓴 글이 AI 머리말로 바뀝니다(소식 카드도 AI 문장으로 채웁니다). 바꾼 뒤 [넣기 전으로 되돌리기]로 한 번 되돌릴 수 있습니다. 바꾸겠습니까?',
  undo: '넣기 전으로 되돌리기',
  undone: '머리말과 소식 카드를 AI 문장을 넣기 전으로 되돌렸습니다.',
  undoAsk: 'AI 문장을 넣은 뒤 머리말 · 소식 카드에서 고친 것도 넣기 전으로 돌아갑니다. 되돌리겠습니까?',
  /** 머리말 칸에 넣어 둔 사진 줄을 남겼다(introWithImages) */
  keptImages: (n: number) => `머리말 칸의 사진 줄 ${n}개([이미지 n])는 머리말 뒤에 그대로 두었습니다.`,
  rejected: '자동 검사에 걸려 넣지 않았습니다. [다시 만들기]를 누르거나 머리말 · 카드 설명을 직접 쓰세요.',
  names: (w: string) => `이름일 수 있는 낱말이 있습니다: ${w}. 이름이면 [다시 만들기]를, 이름이 아니면 아래 단추를 누르세요.`,
  off: 'AI 소식 문장을 지금 쓸 수 없습니다. 머리말 · 카드 설명을 직접 쓰세요.',
  confirm: '이름일 수 있는 낱말에 먼저 답해 주세요. 답한 뒤 [AI 로 소식 문장 만들기]를 다시 누르세요.',
  introField: '머리말',
  introHelp: '소식지 맨 위에 보이는 첫 문단입니다. 이번 달 소식을 두세 문장으로 씁니다. [이 문장 쓰기]를 누르면 AI 문장으로 바뀌고, 넣어 둔 사진 줄([이미지 n])은 그대로 남습니다. 날짜는 쓰지 않습니다.',
} as const;
