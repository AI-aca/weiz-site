/**
 * W-HUB 내신분석(유형 A) 글의 말투 다듬기 — 합니다체(원장님 결정 2026-12-29). W-HUB 가 합니다체로 바꿔 보내므로 여기는 다시 보는 안전망이다.
 *
 *   1. 사람이 쓴 칸(overview · trend · study_tips · questions[].note, 문장으로 쓴 difficulty)의 문장 끝을 프로그램으로 본다(_shared/formal-tone.ts).
 *   2. 모두 합니다체면 AI 를 부르지 않는다(호출 0 · 기록 없음).
 *   3. 아닌 문장이 있고 스위치(WHUB_POLISH_MODE)가 켜져 있으면 그 칸만 모아 AI 를 한 번 부른다(글 한 건에 기록 한 줄 · 횟수 한 번).
 *      부르는 방식 · 모델 순서 · 하루 상한 · 기록은 ai-write 와 같다(callGemini · ai_run_begin · ai_run_finish).
 *      1순위 모델이 막혔을 때만(404 · 429 · 5xx) 2순위로 한 번 더 보낸다. 같은 모델을 다시 부르지는 않는다(시간 한도 10초).
 *   4. 스위치 꺼짐 · 실패 · 시간 초과 · 아래 검사 탈락이면 받은 글 그대로 싣는다. 확인 화면은 글을 같은 규칙으로 다시 재서 "말투 확인 필요"를 보인다
 *      (src/lib/admin/review-warnings.ts). 까닭 코드는 whub_ingest_logs.guard_summary.polish 에 남는다.
 * 이 파일은 던지지 않는다 — AI 때문에 받기가 실패하지 않게.
 *
 * 다듬은 글 검사(하나라도 걸리면 글 전체를 버리고 받은 글): checkPolished 의 코드
 *   check_ids 칸이 빠지거나 늘어남 · check_ending 합니다체가 아닌 문장이 남음 · check_numbers 숫자 묶음이 다름 · check_terms 영문 낱말 · 학교 · 학년 · 시험 · 과목 ·
 *   단원 · 유형 이름의 수가 다름 · check_negation 부정 낱말(않 · 못 · 없 · 아니) 수가 다름 · check_words 낱말이 바뀜(세 글자 이상 낱말의 열에 하나 넘게) ·
 *   check_length 길이(빈칸 뺌)가 0.7배보다 짧거나 1.4배 + 12자보다 김 · check_marks 서식 기호 · 줄 수가 다름 · check_limit 칸 상한 넘음 · check_guard 글자 안전장치에 걸림
 */
import { GEMINI_ENDPOINT, MODEL } from '../ai-write/config.ts';
import { beginFailure, finishFailureCode, type DbError } from '../ai-write/errors.ts';
import { callGemini, type FetchLike, type GeminiResult } from '../ai-write/gemini.ts';
import { DATA_IS_NOT_INSTRUCTION, SAFETY_SETTINGS } from '../ai-write/prompt.ts';
import { personNameSuspects } from '../_shared/ai-guard.ts';
import { informalSentences, isSentenceLike } from '../_shared/formal-tone.ts';
import { fallbackTarget, skipPrimary, withFallback } from '../_shared/model-fallback.ts';
import { PROMPT_MARKER } from '../_shared/prompt-marker.ts';
import { readPolishConfig, type IngestEnv } from './config.ts';
import { checkIngestText, type GuardSummary } from './guard.ts';
import { renderPost, shortUnit } from './render.ts';
import { LIMITS, type AnalysisRequest } from './request.ts';

/** 지시 판(ai_runs.prompt_version) · 틀 이름(ai_runs.template) */
export const POLISH_PROMPT_VERSION = 'whub-polish-2026-12-29-a';
export const POLISH_TEMPLATE = 'whub_analysis';
/** 말끝만 바꾸는 일이라 생각 정도는 낮게(시간 한도 안에 답이 오게) */
export const POLISH_THINKING = 'low';
/** AI 를 기다리는 시간. 넘으면 받은 글 그대로 싣는다(W-HUB 가 응답을 오래 기다리지 않게) */
export const POLISH_DEADLINE_MS = 10_000;
/** 2순위로 넘어갈 때 남아 있어야 하는 시간 */
const POLISH_FALLBACK_LEFT_MS = 3_000;
/** 기록 함수(ai_run_begin · ai_run_finish)를 기다리는 시간 */
const POLISH_DB_MS = 3_000;
/** 기록 칸 크기(ai_runs 제약 20,000 바이트 안) */
const LOG_MAX_BYTES = 19_000;

export interface PolishItem {
  id: string;
  text: string;
}

/** 기록(guard_summary.polish) — 글자는 넣지 않는다 */
export interface PolishNote {
  /** polished: 다듬은 글을 실음 · kept: 받은 글 그대로 */
  state: 'polished' | 'kept';
  /** kept 의 까닭(off · no_key · no_user · name_suspect · input_too_long · 상한 · AI 오류 · check_*). polished 면 ok */
  code: string;
  /** 받은 글에서 합니다체가 아닌 문장 수 */
  informal: number;
  /** AI 를 부른 횟수 */
  calls: number;
  run_id: number | null;
}

/** AI 를 부르는 데 쓰는 것(index.ts 가 묶는다. 시험은 가짜) */
export interface PolishDeps {
  begin(args: Record<string, unknown>): Promise<{ data: { run_id: number } | null; error: DbError | null }>;
  finish(args: Record<string, unknown>): Promise<{ error: DbError | null }>;
  fetch: FetchLike;
}

const jsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** 다듬을 칸: 합니다체가 아닌 문장이 있는 칸만 */
export function polishItems(req: AnalysisRequest): PolishItem[] {
  const a = req.analysis;
  const all: PolishItem[] = [
    { id: 'overview', text: a.overview },
    { id: 'difficulty', text: a.difficulty && isSentenceLike(a.difficulty) ? a.difficulty : '' },
    { id: 'trend', text: a.trend ?? '' },
    ...a.study_tips.map((t, i) => ({ id: `tip${i + 1}`, text: t })),
    ...a.questions.map((q) => ({ id: `note${q.no}`, text: q.note ?? '' })),
  ];
  return all.filter((x) => informalSentences(x.text).length > 0);
}

/** 다듬은 글자를 요청에 끼운다(받은 요청은 바꾸지 않는다) */
export function applyPolish(req: AnalysisRequest, items: readonly PolishItem[]): AnalysisRequest {
  const m = new Map(items.map((x) => [x.id, x.text]));
  const a = req.analysis;
  return {
    ...req,
    analysis: {
      ...a,
      overview: m.get('overview') ?? a.overview,
      difficulty: m.get('difficulty') ?? a.difficulty,
      trend: m.get('trend') ?? a.trend,
      study_tips: a.study_tips.map((t, i) => m.get(`tip${i + 1}`) ?? t),
      questions: a.questions.map((q) => ({ ...q, note: m.get(`note${q.no}`) ?? q.note })),
    },
  };
}

// ── 사실이 그대로인지 ───────────────────────────────────

const squash = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');
const bag = (s: string, re: RegExp) => [...s.normalize('NFKC').matchAll(re)].map((m) => m[0]).sort().join(' ');
const NUMBERS = /\d+(?:[.,/:]\d+)*/g;
const LATIN = /[A-Za-z]+/g;
const NEGATIONS = /않|못|없|아니/g;
const MARKS = /[#*|[\]<>`_]|https?:|:::/g;
const countOf = (s: string, term: string) => s.split(term).length - 1;

/** 그 글에 나오면 수가 같아야 하는 이름: 학교 · 학년 · 시험 · 과목 · 유형 · 단원(낱말마다, 조사를 뗀 꼴) */
function factTerms(req: AnalysisRequest): string[] {
  const a = req.analysis;
  const units = [...a.unit_weights.map((u) => u.unit), ...a.questions.map((q) => q.unit)].flatMap((u) => shortUnit(u).split(/[\s·,/|]+/));
  const types = [...a.type_dist, ...a.form_dist].map((r) => r.label);
  return [...new Set([req.school_name, req.grade, req.exam_name, req.subject, ...types, ...units.map((u) => u.replace(/[와과의및]$/u, ''))].map(squash))].filter((t) => [...t].length >= 2);
}

/** 문장 끝 낱말을 뺀 세 글자 이상 한글 낱말의 앞 두 글자(말끝은 바뀌는 것이 맞으므로 보지 않는다) */
function wordHeads(text: string): string[] {
  return text
    .split(/(?<=[.!?。])\s*|\n+/u)
    .flatMap((s) => s.trim().split(/\s+/).slice(0, -1))
    .flatMap((w) => w.match(/[가-힣]{3,}/gu) ?? [])
    .filter((w) => !/^(?:그리고|그래서|하지만|그러나|따라서|또한)/u.test(w))
    .map((w) => w.slice(0, 2));
}
const lost = (from: string, to: string) => {
  const heads = wordHeads(from);
  const rest = squash(to);
  return heads.filter((h) => !rest.includes(h)).length > Math.floor(heads.length / 10);
};

function limitOf(id: string): number {
  if (id.startsWith('note')) return LIMITS.questionNote;
  if (id.startsWith('tip')) return LIMITS.tip;
  return id === 'difficulty' ? LIMITS.difficulty : LIMITS.overview;
}

/** 다듬은 칸들이 말끝만 바뀌었나. 걸린 첫 코드 또는 null */
export function checkPolished(before: readonly PolishItem[], after: readonly PolishItem[], req: AnalysisRequest): string | null {
  if (after.length !== before.length || before.some((b, i) => after[i].id !== b.id)) return 'check_ids';
  const terms = factTerms(req);
  for (const [i, b] of before.entries()) {
    const x = b.text;
    const y = after[i].text;
    if (y === '' || [...y].length > limitOf(b.id)) return 'check_limit';
    if (informalSentences(y).length > 0) return 'check_ending';
    if (bag(x, NUMBERS) !== bag(y, NUMBERS)) return 'check_numbers';
    const [sx, sy] = [squash(x), squash(y)];
    if (bag(x, LATIN) !== bag(y, LATIN) || terms.some((t) => countOf(sx, t) !== countOf(sy, t))) return 'check_terms';
    if (bag(x, NEGATIONS) !== bag(y, NEGATIONS)) return 'check_negation';
    const [nx, ny] = [[...sx].length, [...sy].length];
    if (ny < nx * 0.7 || ny > nx * 1.4 + 12) return 'check_length';
    if (bag(x, MARKS) !== bag(y, MARKS) || x.split('\n').length !== y.split('\n').length) return 'check_marks';
    if (lost(x, y) || lost(y, x)) return 'check_words';
  }
  return null;
}

// ── 지시 · 요청 ─────────────────────────────────────────

/** 바꾸는 것은 말끝뿐이라는 규칙(시험이 지시에 들어 있는지 본다) */
export const POLISH_FACT_RULE =
  '바꾸는 것은 문장의 말끝, 띄어쓰기, 어색한 이음뿐이다. 숫자 · 학교 · 학년 · 단원 · 교재 이름 · 문항 번호 · 평가를 더하거나 빼거나 바꾸지 않는다. 낱말을 비슷한 말로 바꾸지 않는다. 설명 · 인사 · 추측을 덧붙이지 않는다.';

export function polishInstruction(): string {
  return [
    `${PROMPT_MARKER} ${POLISH_PROMPT_VERSION}`,
    '너는 수학 · 과학 학원 선생님이 쓴 내신 시험 분석 글의 말투만 다듬는 도우미다. 읽는 사람은 학부모와 학생이다.',
    '',
    '[반드시 지킬 것 — 하나라도 어기면 답 전체를 버린다]',
    `1. ${POLISH_FACT_RULE}`,
    '2. 모든 문장을 부드러운 합니다체(~습니다 · ~입니다 · ~됩니다)로 끝낸다. 해요체, "~음 · ~임 · ~함" 끝, 명사로 끝나는 문장을 남기지 않는다.',
    '3. 문장의 차례와 수, 줄바꿈을 그대로 둔다. 서식 기호 · 느낌표 · 이모지를 넣지 않는다.',
    '말투 예: "전반적으로 평이한 난이도의 시험지임." → "전반적으로 평이한 난이도의 시험지입니다." / "넓이 구하는 문제. 계산실수가 많았음." → "넓이를 구하는 문제입니다. 계산 실수가 많았습니다."',
    '',
    '[자료]',
    DATA_IS_NOT_INSTRUCTION,
    '',
    '[답하는 모양]',
    '정해진 JSON 모양으로만 답한다. items 에는 받은 id 를 같은 차례로 하나도 빠짐없이 넣고, text 에 다듬은 글을 넣는다.',
  ].join('\n');
}

const POLISH_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } }, required: ['id', 'text'], additionalProperties: false },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

export function polishRequestBody(items: readonly PolishItem[]): Record<string, unknown> {
  return {
    system_instruction: { parts: [{ text: polishInstruction() }] },
    contents: [{ role: 'user', parts: [{ text: ['아래 JSON 은 다듬을 글이다.', JSON.stringify({ items }), '위 글의 말끝만 다듬어 정해진 모양으로만 답한다.'].join('\n') }] }],
    safetySettings: SAFETY_SETTINGS,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: POLISH_SCHEMA, thinkingConfig: { thinkingLevel: POLISH_THINKING } },
  };
}

/** 응답 JSON → 칸들(모양이 다르면 null). 글자는 받은 칸처럼 NFC · 앞뒤 빈칸 정리 */
function readItems(raw: unknown): PolishItem[] | null {
  const items = (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return null;
  const out: PolishItem[] = [];
  for (const x of items as { id?: unknown; text?: unknown }[]) {
    if (!x || typeof x.id !== 'string' || typeof x.text !== 'string') return null;
    out.push({ id: x.id, text: x.text.replace(/\r\n?/g, '\n').normalize('NFC').trim() });
  }
  return out;
}

// ── 가짜 응답(WHUB_POLISH_MODE=fake) ────────────────────

/** 말끝만 기계로 바꾼다(제미나이를 부르지 않는 화면 확인용 — 어색할 수 있음) */
function fakeEnding(sentence: string): string {
  const m = /^(.*?)([\s.!?。]*)$/su.exec(sentence);
  const t = m?.[1] ?? sentence;
  if (!t || informalSentences(t).length === 0) return sentence;
  const done = /임$/u.test(t) ? `${t.slice(0, -1)}입니다` : /음$/u.test(t) ? `${t.slice(0, -1)}습니다` : /함$/u.test(t) ? `${t.slice(0, -1)}합니다` : /됨$/u.test(t) ? `${t.slice(0, -1)}됩니다` : `${t}입니다`;
  return `${done}${m?.[2] || '.'}`;
}
export const polishFakeFetch: FetchLike = async (_url, init) => {
  const user = (JSON.parse(init.body) as { contents: { parts: { text: string }[] }[] }).contents[0].parts[0].text;
  const { items } = JSON.parse(user.split('\n')[1]) as { items: PolishItem[] };
  const text = JSON.stringify({ items: items.map((x) => ({ id: x.id, text: x.text.split(/(?<=[.!?。]\s)|(?<=\n)/u).map(fakeEnding).join('') })) });
  return { status: 200, text: async () => JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] }) };
};

// ── 흐름 ────────────────────────────────────────────────

/** ms 안에 끝나지 않으면 late 값(기다리던 일은 버린다). p 가 던져도 late */
async function within<T>(ms: number, p: Promise<T>, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } catch {
    return late;
  } finally {
    clearTimeout(timer);
  }
}

export interface PolishArgs {
  req: AnalysisRequest;
  env: IngestEnv;
  deps: PolishDeps | undefined;
  centerNames: readonly string[];
  now(): number;
  log(code: string): void;
}

export interface PolishResult {
  /** 실을 요청(다듬지 않았으면 받은 요청 그대로 — 같은 객체) */
  req: AnalysisRequest;
  /** 다듬은 글의 안전장치 요약(다듬지 않았으면 없음 — 받은 글의 요약을 그대로 쓴다) */
  summary?: GuardSummary;
  /** 합니다체가 아닌 문장이 없었으면 null */
  note: PolishNote | null;
}

export async function polishAnalysis(a: PolishArgs): Promise<PolishResult> {
  const items = polishItems(a.req);
  if (items.length === 0) return { req: a.req, note: null };
  const informal = items.reduce((n, x) => n + informalSentences(x.text).length, 0);
  let calls = 0;
  let runId: number | null = null;
  const keep = (code: string): PolishResult => {
    if (code !== 'off') a.log(`polish_${code}`);
    return { req: a.req, note: { state: 'kept', code, informal, calls, run_id: runId } };
  };
  try {
    const config = readPolishConfig(a.env);
    const { deps } = a;
    if (config.mode === 'off' || !deps) return keep('off');
    if (config.mode === 'live' && !config.hasKey) return keep('no_key');
    if (!config.userId) return keep('no_user');
    // 사람 이름일 수 있는 말이 있으면 밖으로 보내지 않는다(확실한 이름 · 연락처는 앞 단계에서 이미 422)
    if (items.some((x) => personNameSuspects(x.text).length > 0)) return keep('name_suspect');
    if (jsonBytes({ items }) > LOG_MAX_BYTES) return keep('input_too_long');

    // 기록 시작(하루 상한 · ai_limits 켜짐을 DB 가 본다)
    const lateDb = { code: 'late', message: '' };
    const begun = await within(
      POLISH_DB_MS,
      deps.begin({
        p_user_id: config.userId,
        p_user_role: 'owner',
        p_center_id: a.req.center_id,
        p_post_id: null,
        p_template: POLISH_TEMPLATE,
        p_model: MODEL,
        p_thinking_level: POLISH_THINKING,
        p_prompt_version: POLISH_PROMPT_VERSION,
        p_mode: config.mode,
        p_input_masked: { items },
        p_memo_masked: null,
        p_again_reason: null,
        p_masked_count: 0,
      }),
      { data: null, error: lateDb },
    );
    if (begun.error || typeof begun.data?.run_id !== 'number') return keep(begun.error ? beginFailure(begun.error).code : 'db_begin');
    runId = begun.data.run_id;

    const started = a.now();
    const late: GeminiResult = { ok: false, failure: { reason: 'timeout', code: 'deadline' }, status: null, usage: null, attempts: 1 };
    const result = await within(
      POLISH_DEADLINE_MS + 200,
      callGemini({
        fetch: config.mode === 'fake' ? polishFakeFetch : deps.fetch,
        url: GEMINI_ENDPOINT(MODEL),
        apiKey: config.mode === 'fake' ? '' : (a.env.GEMINI_API_KEY ?? '').trim(),
        body: polishRequestBody(items),
        now: a.now,
        sleep: async () => {},
        fallback: fallbackTarget(MODEL, GEMINI_ENDPOINT),
        fallbackMinLeftMs: POLISH_FALLBACK_LEFT_MS,
        skipPrimary: skipPrimary(a.env),
        deadlineMs: POLISH_DEADLINE_MS,
        shape: 'raw',
      }),
      late,
    );
    calls = result.attempts;

    const finish = async (outcome: 'passed' | 'rejected' | 'failed', code: string | null, output: PolishItem[] | null) => {
      const checks = outcome === 'failed' ? null : { passed: outcome === 'passed', ...(outcome === 'rejected' ? { hits: [code] } : {}) };
      const done = await within(
        POLISH_DB_MS,
        deps.finish({
          p_run_id: runId,
          p_outcome: outcome,
          p_output_masked: output && jsonBytes({ items: output }) <= LOG_MAX_BYTES ? { items: output } : null,
          p_checks: withFallback(checks, { fallback: result.fallback }),
          p_error_code: outcome === 'failed' ? code : null,
          p_http_status: result.status,
          p_latency_ms: Math.max(0, Math.round(a.now() - started)),
          p_tokens_prompt: result.usage?.prompt ?? null,
          p_tokens_output: result.usage?.output ?? null,
          p_tokens_thought: result.usage?.thought ?? null,
        }),
        { error: lateDb },
      );
      if (done.error) a.log(`polish_finish_${finishFailureCode(done.error)}`);
    };

    if (!result.ok) {
      await finish('failed', result.failure.code, null);
      return keep(result.failure.code);
    }
    const after = readItems(result.draft.raw);
    if (!after) {
      await finish('failed', 'bad_output_shape', null);
      return keep('bad_output_shape');
    }
    let bad = checkPolished(items, after, a.req);
    const req = applyPolish(a.req, after);
    const guard = checkIngestText(req, renderPost(req, ''), a.centerNames);
    // 안전장치에 걸린 글자는 기록에도 남기지 않는다(개인정보일 수 있음)
    const unsafe = guard.blocks.length > 0;
    bad ??= unsafe ? 'check_guard' : null;
    await finish(bad ? 'rejected' : 'passed', bad, unsafe ? null : after);
    if (bad) return keep(bad);
    return { req, summary: guard.summary, note: { state: 'polished', code: 'ok', informal, calls, run_id: runId } };
  } catch {
    return keep('internal');
  }
}
