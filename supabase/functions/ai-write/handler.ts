/**
 * ai-write 흐름(계획서 1-B "부르는 길"). 바깥 세계(로그인 확인 · DB · 기록 함수 · fetch · 시계)는 deps 로 받는다 — 단위 시험은 가짜를 넣는다.
 *
 *   부른 사람 확인(관리자만) → 동작 방식(off/fake/live) → 요청 검사 → 연 틀인지 · 키 → 자기 센터인지 · 글 확인
 *   → 가리기 → 기록 시작(ai_run_begin — 상한 · 잠금) → 제미나이 1회(+같은 모델 1회) → 기계 검사(aiTextCheck) → 기록 마침 → 응답
 *
 * 함수는 글(posts)을 저장하지 않는다. 문장만 돌려준다(계획서 1-B 정함). 저장은 화면이 부른 사람 토큰으로 한다.
 *
 * 응답(HTTP 200, W4 약속 — 로그인 실패만 401)
 *   성공   { ok: true, run_id, title, summary, body, checks: { passed: true, hits }, tries_left, masked, mode, suspects }
 *   불합격 { ok: false, reason: 'rejected', run_id, draft: { title, summary, body }, hits, warns, tries_left, masked, mode, suspects }
 *     불합격 hits 는 막는 걸림(level 'block')만, warns 는 의심(level 'warn', person_name_suspect = 사람 이름일 수 있음 — 막지 않음, PR #89 3차 새 문제 1).
 *     성공 응답 checks.hits 에는 의심만 담긴다(막는 걸림이 있으면 성공이 아니다).
 *     기록(ai_runs)에 의심 칸을 새로 만들지 않는다. 검사 기록(p_checks)의 warn 걸림은 규칙 · 칸만 남긴다(문장 · 글자 없이).
 *   확인 필요 { ok: false, reason: 'confirm', code: 'name_confirm', message, run_id: null, tries_left: null, masked, suspects }
 *     입력(메모 · 한 줄 설명 · 다루는 내용 · 고칠 점)에 답 없는 사람 이름 의심이 남으면 기록 시작 · AI 부르기 전에 멈춘다(PR #89 4차 — docs/07 "이름 검사 방침").
 *     suspects = [{ text, index, end, why, field, item? }] — 화면이 이 낱말을 사람에게 묻고 name_answers 를 붙여 다시 보낸다. 횟수를 쓰지 않는다.
 *     "이름입니다" 답(name_answers.names)은 확실 이름과 같게 가리고 출력 검사(knownNames)에 넣는다 — AI 에 보내는 글 · memo_masked ·
 *     input_masked · output_masked · p_checks 어디에도 그 글자를 남기지 않는다. "이름이 아닙니다" 답도 낱말은 남기지 않는다(input_masked.name_answers 에 건수만).
 *     성공 · 불합격 응답의 suspects 는 늘 빈 목록이다(답 없는 의심이 있으면 여기까지 오지 않는다 — 옛 화면과 모양을 맞춤).
 *   실패   { ok: false, reason, code, message, run_id, tries_left, masked }
 * tries_left = 그 글에 남은 [다시 만들기] 횟수. 저장 전 글(post_id null)은 DB 가 세지 않아 null.
 */
import { aiTextCheck, maskInput, type AiCheckResult, type AiHit } from '../_shared/ai-guard.ts';
import { GEMINI_ENDPOINT, MODEL, PROMPT_VERSION, readConfig, type AiEnv } from './config.ts';
import { beginFailure, FAIL_MESSAGE, finishFailureCode, POST_LIMIT_MESSAGE, type DbError, type FailReason } from './errors.ts';
import { fakeFetch } from './fake.ts';
import { callGemini, type AiDraftParts, type FetchLike, type GeminiResult, type Usage } from './gemini.ts';
import { geminiRequestBody } from './prompt.ts';
import { INPUT_MESSAGE, maskRequest, parseRequest } from './request.ts';

export interface AdminRow {
  role: string;
  center_id: string | null;
}

export interface BeginArgs {
  p_user_id: string;
  p_user_role: string;
  p_center_id: string | null;
  p_post_id: number | null;
  p_template: string;
  p_model: string;
  p_thinking_level: string;
  p_prompt_version: string;
  p_mode: string;
  p_input_masked: unknown;
  p_memo_masked: string;
  p_again_reason: string | null;
  p_masked_count: number;
}

export interface FinishArgs {
  p_run_id: number;
  p_outcome: 'passed' | 'rejected' | 'failed';
  p_output_masked: unknown;
  p_checks: unknown;
  p_error_code: string | null;
  p_http_status: number | null;
  p_latency_ms: number;
  p_tokens_prompt: number | null;
  p_tokens_output: number | null;
  p_tokens_thought: number | null;
}

export interface Deps {
  env: AiEnv;
  /** Authorization 머리글 → 사용자 번호(auth.getUser). 실패면 null */
  userId(authHeader: string): Promise<string | null>;
  /** 부른 사람 접속(RLS)으로 읽기. 오류면 던진다(문구는 쓰지 않음). */
  admin(userId: string): Promise<AdminRow | null>;
  centerName(centerId: string): Promise<string | null>;
  post(postId: number): Promise<{ center_id: string | null; template: string | null } | null>;
  /** 실적 학교 이름(results.school) — 원칙 1 ⑥ 검사용 */
  schoolNames(): Promise<string[]>;
  /** 기록 함수(service_role 접속) */
  begin(args: BeginArgs): Promise<{ data: { run_id: number; tries_left: number | null } | null; error: DbError | null }>;
  finish(args: FinishArgs): Promise<{ error: DbError | null }>;
  fetch: FetchLike;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** 코드만 남기는 서버 기록(메모 · 문장 · 오류 글을 넘기지 않는다) */
  log(code: string): void;
  /** 시험용 제미나이 대기 시간 */
  deadlineMs?: number;
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

const fail = (
  reason: FailReason,
  code: string,
  extra: { run_id?: number | null; tries_left?: number | null; masked?: number | null; message?: string; status?: number } = {},
): HandlerResult => ({
  status: extra.status ?? 200,
  body: {
    ok: false,
    reason,
    code,
    message: extra.message ?? FAIL_MESSAGE[reason],
    run_id: extra.run_id ?? null,
    tries_left: extra.tries_left ?? null,
    masked: extra.masked ?? null,
  },
});

const joinBody = (d: AiDraftParts) => d.paragraphs.map((p) => p.trim()).filter(Boolean).join('\n\n');

/** 기록에서 가릴 이름: 확실 이름(names)과 "이름입니다" 답(asked) */
interface LogNames {
  names: string[];
  asked: string[];
}

/** 기록용: 글을 가리고 길이를 줄인다(ai_runs JSON 칸 20,000바이트 제약 안에서) */
function forLog(s: string, max: number, n: LogNames): string {
  const t = maskInput(s, { names: n.names, asked: n.asked }).text;
  return [...t].length > max ? `${[...t].slice(0, max).join('')}…` : t;
}

function logOutput(d: AiDraftParts, names: LogNames) {
  return {
    title: forLog(d.title, 200, names),
    summary: forLog(d.summary, 400, names),
    paragraphs: d.paragraphs.slice(0, 8).map((p) => forLog(p, 1200, names)),
  };
}

function logChecks(c: AiCheckResult, names: LogNames) {
  // 의심(warn)은 가리지 않은 이름일 수 있어 규칙 · 칸만 남긴다
  const hits = c.hits.slice(0, 40).map((h: AiHit) =>
    h.level === 'warn'
      ? { rule: h.rule, field: h.field, level: h.level }
      : { rule: h.rule, field: h.field, sentence: forLog(h.sentence, 120, names), match: forLog(h.match, 40, names) },
  );
  return { passed: c.passed, hits, hit_count: c.hits.length };
}

export async function handle(method: string, authHeader: string, readBody: () => Promise<unknown>, deps: Deps): Promise<HandlerResult> {
  if (method !== 'POST') return fail('input', 'method', { status: 405, message: 'POST 만 받습니다.' });

  // 1) 부른 사람: 로그인한 관리자만(verify_jwt 는 publishable · secret 키도 통과시키므로 함수 안에서 다시 확인 — 계획서 0-7)
  if (!authHeader.startsWith('Bearer ')) return fail('auth', 'no_token', { status: 401 });
  const userId = await deps.userId(authHeader).catch(() => null);
  if (!userId) return fail('auth', 'bad_token', { status: 401 });

  let admin: AdminRow | null;
  try {
    admin = await deps.admin(userId);
  } catch {
    deps.log('db_read_admin');
    return fail('error', 'db_read');
  }
  if (!admin || (admin.role !== 'owner' && admin.role !== 'manager')) return fail('error', 'not_admin', { message: '관리자만 쓸 수 있습니다.' });

  // 2) 동작 방식
  const config = readConfig(deps.env);
  if (config.mode === 'off') return fail('off', 'mode_off');

  // 3) 요청 검사
  const body = await readBody().catch(() => undefined);
  const parsed = parseRequest(body);
  if (!parsed.ok) return fail('input', parsed.code, { message: INPUT_MESSAGE[parsed.code] ?? FAIL_MESSAGE.input });
  const req = parsed.value;

  if (!config.openTemplates.includes(req.template)) {
    return fail('off', 'template_closed', { message: '이 틀은 아직 AI 문장 만들기를 열지 않았습니다. 아래에서 직접 써 주세요.' });
  }
  if (config.mode === 'live' && !config.hasKey) return fail('off', 'no_key');

  // 4) 자기 센터만: 운영실은 자기 센터 글만, 통합(null)은 원장님만
  if (admin.role === 'manager' && (admin.center_id === null || req.center_id !== admin.center_id)) {
    return fail('error', 'not_own_center', { message: '자기 센터 글에서만 쓸 수 있습니다.' });
  }

  let centerName = '통합';
  try {
    if (req.center_id !== null) {
      const name = await deps.centerName(req.center_id);
      if (!name) return fail('input', 'unknown_center', { message: INPUT_MESSAGE.unknown_center });
      centerName = name;
    }
    if (req.post_id !== null) {
      const post = await deps.post(req.post_id);
      if (!post) return fail('input', 'unknown_post', { message: INPUT_MESSAGE.unknown_post });
      if (post.center_id !== req.center_id || post.template !== req.template) {
        return fail('input', 'post_mismatch', { message: INPUT_MESSAGE.post_mismatch });
      }
    }
  } catch {
    deps.log('db_read_target');
    return fail('error', 'db_read');
  }

  // 5) 가리기 · 학교 이름
  const m = maskRequest(req, centerName);
  // 5-1) 답 없는 사람 이름 의심이 남으면 AI 를 부르지 않는다(기록 · 횟수 없음). 화면을 거치지 않은 요청도 여기서 멈춘다
  if (m.suspects.length) {
    deps.log('name_confirm');
    const r = fail('confirm', 'name_confirm', { masked: m.masked });
    return { ...r, body: { ...r.body, suspects: m.suspects } };
  }
  const logNames: LogNames = { names: m.names, asked: m.asked };
  let schools: string[] = [];
  try {
    schools = await deps.schoolNames();
  } catch {
    // 학교 이름을 못 읽어도 사전 규칙(학교 · 과학고 …)은 그대로 건다. 기록에 남긴다.
    deps.log('db_read_schools');
  }

  // 6) 기록 시작(상한 · 잠금은 DB 함수가)
  const { data: begun, error: beginError } = await deps
    .begin({
      p_user_id: userId,
      p_user_role: admin.role,
      p_center_id: req.center_id,
      p_post_id: req.post_id,
      p_template: req.template,
      p_model: MODEL,
      p_thinking_level: config.thinkingLevel,
      p_prompt_version: PROMPT_VERSION,
      p_mode: config.mode,
      // 답 낱말은 남기지 않고 건수만(PR #89 4차)
      p_input_masked: m.asked.length || m.notNames.length ? { ...m.data, name_answers: { names: m.asked.length, not_names: m.notNames.length } } : m.data,
      p_memo_masked: m.memo,
      p_again_reason: m.again,
      p_masked_count: m.masked,
    })
    .catch(() => ({ data: null, error: { code: 'network', message: '' } as DbError }));
  if (beginError || !begun || typeof begun.run_id !== 'number') {
    const f = beginError ? beginFailure(beginError) : { reason: 'error' as const, code: 'db_begin' };
    deps.log(`begin_${f.code}`);
    const message =
      f.code === 'ai_limit_post' ? POST_LIMIT_MESSAGE : f.reason === 'input' ? (INPUT_MESSAGE[f.code] ?? FAIL_MESSAGE.input) : undefined;
    return fail(f.reason, f.code, { masked: m.masked, message, tries_left: f.code === 'ai_limit_post' ? 0 : null });
  }
  const runId = begun.run_id;
  const triesLeft = typeof begun.tries_left === 'number' ? begun.tries_left : null;
  const started = deps.now();

  const finish = async (args: Omit<FinishArgs, 'p_run_id' | 'p_latency_ms'>) => {
    const { error } = await deps
      .finish({ ...args, p_run_id: runId, p_latency_ms: Math.max(0, Math.round(deps.now() - started)) })
      .catch(() => ({ error: { code: 'network', message: '' } as DbError }));
    // 문장은 이미 만들어졌으므로 응답은 바꾸지 않는다. 줄은 started 로 남는다(횟수에는 이미 셈).
    if (error) deps.log(`finish_${finishFailureCode(error)}`);
  };

  // 7) 제미나이(가짜 또는 실제)
  let result: GeminiResult;
  try {
    result = await callGemini({
      fetch: config.mode === 'fake' ? fakeFetch : deps.fetch,
      url: GEMINI_ENDPOINT(MODEL),
      apiKey: config.mode === 'fake' ? '' : (deps.env.GEMINI_API_KEY ?? '').trim(),
      body: geminiRequestBody(m, config.thinkingLevel),
      now: deps.now,
      sleep: deps.sleep,
      deadlineMs: deps.deadlineMs,
    });
  } catch {
    result = { ok: false as const, failure: { reason: 'error' as const, code: 'internal' }, status: null, usage: null, attempts: 0 };
  }
  const usage: Usage = result.usage ?? { prompt: null, output: null, thought: null };
  const tokens = { p_tokens_prompt: usage.prompt, p_tokens_output: usage.output, p_tokens_thought: usage.thought };

  if (!result.ok) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: null, p_error_code: result.failure.code, p_http_status: result.status, ...tokens });
    deps.log(`ai_${result.failure.code}`);
    return fail(result.failure.reason, result.failure.code, { run_id: runId, tries_left: triesLeft, masked: m.masked });
  }

  // 8) 기계 검사(원칙 1 + 금지 문구 + 개인정보 모양 + 보이지 않는 글자 + 본사 실적 + 길이)
  const draft = { title: result.draft.title, summary: result.draft.summary, body: joinBody(result.draft) };
  const checks = aiTextCheck(draft, { knownNames: [...m.names, ...m.asked], notNames: m.notNames, schoolNames: schools });
  await finish({
    p_outcome: checks.passed ? 'passed' : 'rejected',
    p_output_masked: logOutput(result.draft, logNames),
    p_checks: logChecks(checks, logNames),
    p_error_code: null,
    p_http_status: result.status,
    ...tokens,
  });

  if (checks.passed) {
    return {
      status: 200,
      body: { ok: true, run_id: runId, ...draft, checks, tries_left: triesLeft, masked: m.masked, mode: config.mode, suspects: m.suspects },
    };
  }
  return {
    status: 200,
    body: {
      ok: false,
      reason: 'rejected',
      run_id: runId,
      draft,
      hits: checks.hits.filter((h) => h.level === 'block'),
      warns: checks.hits.filter((h) => h.level === 'warn'),
      tries_left: triesLeft,
      masked: m.masked,
      mode: config.mode,
      suspects: m.suspects,
    },
  };
}
