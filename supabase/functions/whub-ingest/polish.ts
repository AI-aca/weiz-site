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
 * 다듬은 글 검사: "문장마다 마지막 어절의 말끝만 합니다체로 바뀌었다"를 글자로 확인한다(ending.ts). 칸마다 보고, 한 문장이라도 걸린 칸은 받은 글 그대로 둔다.
 *   check_sentences 문장 · 줄 수가 다름 · check_front 마지막 어절 앞(이미 합니다체인 문장은 전부)이 다름 · check_ending 만들 수 없는 말끝 · check_limit 칸 상한 넘음
 *   글 전체를 버리는 것: check_ids 칸이 빠지거나 늘어남 · check_guard 글자 안전장치에 걸림
 */
import { GEMINI_ENDPOINT, MODEL } from '../ai-write/config.ts';
import { beginFailure, finishFailureCode, type DbError } from '../ai-write/errors.ts';
import { callGemini, type FetchLike, type GeminiResult } from '../ai-write/gemini.ts';
import { DATA_IS_NOT_INSTRUCTION, SAFETY_SETTINGS } from '../ai-write/prompt.ts';
import { personNameSuspects } from '../_shared/ai-guard.ts';
import { informalSentences, isSentenceLike } from '../_shared/formal-tone.ts';
import { checkEndings, formalEndings } from './ending.ts';
import { fallbackTarget, skipPrimary, withFallback } from '../_shared/model-fallback.ts';
import { PROMPT_MARKER } from '../_shared/prompt-marker.ts';
import { readPolishConfig, type IngestEnv } from './config.ts';
import { checkIngestText, type GuardSummary } from './guard.ts';
import { renderPost } from './render.ts';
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
/** 기록 함수(ai_run_begin · ai_run_finish)를 하나마다 기다리는 시간 — 그래서 가장 오래 걸리면 3 + 10.2 + 3 = 약 16초(docs/20 3-1-2) */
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
  /** polished 인데 받은 글로 둔 칸이 있으면 그 첫 까닭(check_*), kept 의 까닭(off · no_key · no_user · name_suspect · input_too_long · 상한 · AI 오류 · check_*). polished 면 ok */
  code: string;
  /** 받은 글에서 합니다체가 아닌 문장 수 */
  informal: number;
  /** 다듬지 못해 받은 글로 둔 칸 수 */
  kept_items: number;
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

/** 문항 메모의 칸 이름: 숫자 번호는 note13, 글 번호는 받은 차례로 note-26(번호 글을 AI 에 보내지 않는다) */
const noteId = (no: number | string, i: number) => (typeof no === 'number' ? `note${no}` : `note-${i + 1}`);

/** 다듬을 칸: 합니다체가 아닌 문장이 있는 칸만 */
export function polishItems(req: AnalysisRequest): PolishItem[] {
  const a = req.analysis;
  const all: PolishItem[] = [
    { id: 'overview', text: a.overview },
    { id: 'difficulty', text: a.difficulty && isSentenceLike(a.difficulty) ? a.difficulty : '' },
    { id: 'trend', text: a.trend ?? '' },
    ...a.study_tips.map((t, i) => ({ id: `tip${i + 1}`, text: t })),
    ...a.questions.map((q, i) => ({ id: noteId(q.no, i), text: q.note ?? '' })),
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
      questions: a.questions.map((q, i) => ({ ...q, note: m.get(noteId(q.no, i)) ?? q.note })),
    },
  };
}

// ── 말끝만 바뀌었나 ─────────────────────────────────────

function limitOf(id: string): number {
  if (id.startsWith('note')) return LIMITS.questionNote;
  if (id.startsWith('tip')) return LIMITS.tip;
  return id === 'difficulty' ? LIMITS.difficulty : LIMITS.overview;
}

/** 칸마다 말끝만 바뀌었나. 받을 칸과 걸린 코드들(칸 묶음이 다르면 모두 버림) */
export function checkPolished(before: readonly PolishItem[], after: readonly PolishItem[]): { good: PolishItem[]; bad: string[] } {
  if (after.length !== before.length || before.some((b, i) => after[i].id !== b.id)) return { good: [], bad: ['check_ids'] };
  const good: PolishItem[] = [];
  const bad: string[] = [];
  for (const [i, b] of before.entries()) {
    const code = [...after[i].text].length > limitOf(b.id) ? 'check_limit' : checkEndings(b.text, after[i].text);
    if (code) bad.push(code);
    else good.push(after[i]);
  }
  return { good, bad };
}

// ── 지시 · 요청 ─────────────────────────────────────────

/** 바꾸는 것은 말끝뿐이라는 규칙(시험이 지시에 들어 있는지 본다) */
export const POLISH_FACT_RULE =
  '문장마다 마지막 낱말의 말끝만 합니다체로 바꾸고, 그 앞은 한 글자도 바꾸지 않는다(띄어쓰기도 그대로). 문장을 합치거나 나누거나 더하거나 빼지 않는다. 이미 합니다체인 문장은 그대로 둔다.';

export function polishInstruction(): string {
  return [
    `${PROMPT_MARKER} ${POLISH_PROMPT_VERSION}`,
    '너는 수학 · 과학 학원 선생님이 쓴 내신 시험 분석 글의 말투만 다듬는 도우미다. 읽는 사람은 학부모와 학생이다.',
    '',
    '[반드시 지킬 것 — 하나라도 어기면 답 전체를 버린다]',
    `1. ${POLISH_FACT_RULE}`,
    '2. 모든 문장을 합니다체(~습니다 · ~입니다 · ~됩니다)로 끝낸다. 명사로 끝난 문장은 그 명사 뒤에 "입니다"만 붙인다.',
    '3. 문장의 차례와 수, 줄바꿈을 그대로 둔다. 서식 기호 · 느낌표 · 이모지를 넣지 않는다.',
    '말투 예: "전반적으로 평이한 난이도의 시험지임." → "전반적으로 평이한 난이도의 시험지입니다." / "넓이 구하는 문제. 계산실수가 많았음." → "넓이 구하는 문제입니다. 계산실수가 많았습니다." / "비슷한 문제 출제됨." → "비슷한 문제 출제되었습니다."',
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

/** 말끝만 기계로 바꾼다(제미나이를 부르지 않는 화면 확인용). 만들 수 없는 말끝은 그대로 둔다 */
function fakeEnding(sentence: string): string {
  const m = /^(.*?)(\S+?)([\s.]*)$/su.exec(sentence);
  if (!m || informalSentences(sentence).length === 0) return sentence;
  const to = formalEndings(m[2])[0];
  return to ? `${m[1]}${to}${m[3] || '.'}` : sentence;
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
    return { req: a.req, note: { state: 'kept', code, informal, kept_items: items.length, calls, run_id: runId } };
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
    const { good, bad } = checkPolished(items, after);
    const req = applyPolish(a.req, good);
    const guard = checkIngestText(req, renderPost(req, ''), a.centerNames);
    // 안전장치에 걸린 글자는 기록에도 남기지 않는다(개인정보일 수 있음)
    const unsafe = guard.blocks.length > 0;
    if (unsafe) bad.unshift('check_guard');
    await finish(bad.length ? 'rejected' : 'passed', bad[0] ?? null, unsafe ? null : after);
    if (unsafe || good.length === 0) return keep(bad[0]);
    return { req, summary: guard.summary, note: { state: 'polished', code: bad[0] ?? 'ok', informal, kept_items: bad.length, calls, run_id: runId } };
  } catch {
    return keep('internal');
  }
}
