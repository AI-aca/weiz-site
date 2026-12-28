/**
 * ai-image 흐름(W-J — AI 대표 이미지, wij-prep.md 2장). 바깥 세계(로그인 확인 · DB · 기록 함수 · fetch · 시계)는 deps 로 받는다.
 * ai-extract/handler.ts 와 같은 길 · 같은 응답 약속(reason 낱말)을 쓴다.
 *
 *   부른 사람 확인(총괄 · 센터 관리자) → 동작 방식(off/fake/live) → 요청 검사 → 키 → 센터 관리자는 맡은 센터 글만(not_own_center) → 센터 · 글 확인
 *   → 글 1건당 3번(post_id 가 있을 때: 그 글의 ai_runs purpose image 줄 수) → 기록 시작(ai_run_begin, p_purpose 'image' — 하루 상한 image_*)
 *   → 그림 만들기(MODEL, 1K · 3:2) → 그림 머리 검사(형식 · 크기 · 비율) → 그림 검사(CHECK_MODEL: 사람 · 글자 · 로고 · 네이비 가장자리)
 *   → 기록 마침 → 응답
 *
 * 그림(base64)은 응답에만 싣는다. 기록(ai_runs input_masked · output_masked · checks) · 서버 기록(log)에는 넣지 않고
 * 크기 · 형식 · 바이트 수 · 검사 결과만 남긴다(19,000바이트 안). 저장소(media)에는 쓰지 않는다 —
 * 원장님이 화면에서 [이 이미지 대표로 쓰기]를 누를 때 화면이 원장님 토큰으로 WebP 로 줄여 올린다(쓰레기 파일 0).
 * 불합격(사람 · 글자 · 로고 · 가장자리 · 비율)이면 outcome 'rejected' 로 기록하고 그림을 돌려주지 않는다.
 *
 * 응답(HTTP 200 — 로그인 실패만 401, POST 아님 405)
 *   성공    { ok: true, run_id, mode, model, check_model, image: { mime, data, width, height, bytes }, checks, theme, tries_left }
 *   불합격  { ok: false, reason: 'rejected', code: 'quality_failed', message, run_id, mode, model, flags, tries_left }
 *   실패    { ok: false, reason, code, message, run_id, tries_left }
 *   tries_left = 저장된 글이면 이 글에 남은 횟수(이번 것까지 뺀 수), 저장 전 글이면 null.
 *
 * 글 1건당 횟수: DB 함수 ai_run_begin 은 image 목적에 글 1건당 횟수를 세지 않는다(묶음 AE). DB 를 바꾸지 않고
 * 여기서 센다. 세기와 기록 시작 사이에 같은 글로 두 요청이 겹치면 한 번 넘을 수 있다(원장님 한 사람만 부르고,
 * 화면이 만드는 동안 단추를 잠가 겹치지 않게 한다). 하루 상한은 DB 가 잠금으로 지킨다.
 */
import { CHECK_MODEL, CHECK_THINKING_LEVEL, GEMINI_ENDPOINT, IMAGE_SIZE, ASPECT_RATIO, MAX_PER_POST, MODEL, PROMPT_VERSION, PURPOSE, RUN_TEMPLATE, readConfig, type ImageEnv } from './config.ts';
import { fakeCase, fakeFetch } from './fake.ts';
import { fallbackTarget, skipPrimary, withFallback, withTrial, type FallbackMarks } from '../_shared/model-fallback.ts';
import { addUsage, checkShape, deadlineFrom, parseCheckOk, parseImageOk, postGemini, type CallResult, type CheckResult, type FailReason, type FetchLike, type Usage } from './gemini.ts';
import { checkRequestBody, imageRequestBody } from './prompt.ts';
import { INPUT_MESSAGE, parseRequest } from './request.ts';

export interface AdminRow {
  role: string;
  center_id: string | null;
  /** admins.is_active(묶음 GA). false 면 비활성 관리자 — JWT 가 살아 있어도 바로 403(0초 차단) */
  is_active?: boolean;
  /** 센터 관리자가 더 맡은 센터(묶음 MC admin_centers — 없는 DB 면 빈 목록). 대표 센터는 center_id */
  extra_center_ids?: string[];
}

/** 센터 관리자가 그 센터를 맡았나: 대표 센터 또는 더 맡은 센터. 통합(null)은 맡지 않는다(ai-write/handler.ts managesCenter 와 같은 규칙) */
export function managesCenter(admin: Pick<AdminRow, 'center_id' | 'extra_center_ids'>, centerId: string | null): boolean {
  if (centerId === null || admin.center_id === null) return false;
  return centerId === admin.center_id || (admin.extra_center_ids ?? []).includes(centerId);
}

/** 비활성 관리자(admins.is_active false) 응답 문구 */
export const INACTIVE_ADMIN_MESSAGE = '비활성화된 관리자 계정입니다. 총괄 관리자에게 문의하세요.';

export interface DbError {
  code?: string | null;
  message?: string | null;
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
  p_purpose: 'image';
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
  env: ImageEnv;
  userId(authHeader: string): Promise<string | null>;
  admin(userId: string): Promise<AdminRow | null>;
  centerName(centerId: string): Promise<string | null>;
  post(postId: number): Promise<{ center_id: string | null } | null>;
  /** 그 글의 이미지 기록 수(ai_runs where post_id = ? and purpose = 'image') */
  postImageRuns(postId: number): Promise<number>;
  begin(args: BeginArgs): Promise<{ data: { run_id: number; tries_left: number | null } | null; error: DbError | null }>;
  finish(args: FinishArgs): Promise<{ error: DbError | null }>;
  fetch: FetchLike;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** 코드만 남기는 서버 기록(그림 · 힌트 · 오류 글을 넘기지 않는다) */
  log(code: string): void;
  deadlineMs?: number;
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

/** 원장님에게 보이는 문구 */
export const FAIL_MESSAGE: Readonly<Record<FailReason, string>> = {
  off: '지금은 AI 대표 이미지를 만들 수 없습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.',
  key: '지금은 AI 대표 이미지를 만들 수 없습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.',
  billing: '지금은 AI 대표 이미지를 만들 수 없습니다. 사진을 직접 올리거나 기본 이미지를 쓰세요.',
  limit_ours: '오늘 AI 대표 이미지 횟수를 다 썼습니다. 내일 다시 하거나 기본 이미지를 쓰세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르세요.',
  blocked: '이 요청으로는 그림을 만들 수 없습니다. 기본 이미지를 쓰세요.',
  input: '보낸 내용을 확인해 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  error: '그림을 만들지 못했습니다. 다시 누르거나 기본 이미지를 쓰세요.',
};
/** 옛 서버 응답(owner_only) 글 — 이 서버는 더 내지 않는다(원장님 결정 2026-12-21: 센터 관리자도 자기 센터 글에서 씀). 화면이 옛 응답을 읽을 때 쓴다 */
export const OWNER_ONLY_MESSAGE = 'AI 대표 이미지 만들기는 총괄 관리자만 쓸 수 있습니다.';
/** 센터 관리자가 남의 센터 글 · 통합 글에서 부름 */
export const NOT_OWN_CENTER_MESSAGE = '자기 센터 글에서만 AI 대표 이미지를 만들 수 있습니다.';
export const POST_LIMIT_MESSAGE = `이 글의 AI 대표 이미지는 ${MAX_PER_POST}번까지 만들 수 있습니다.`;
export const REJECTED_MESSAGE = '자동 검사를 통과하지 못해 그림을 쓰지 않았습니다. [AI 대표 이미지 만들기]를 다시 누르세요.';

/** 불합격 표시 낱말(화면 src/lib/admin/ai-image.ts FLAG_TEXT 와 같은 낱말) */
export type Flag = 'person' | 'text' | 'logo' | 'edge' | 'shape';

const fail = (reason: FailReason, code: string, extra: { run_id?: number | null; message?: string; status?: number; tries_left?: number | null } = {}): HandlerResult => ({
  status: extra.status ?? 200,
  body: { ok: false, reason, code, message: extra.message ?? FAIL_MESSAGE[reason], run_id: extra.run_id ?? null, tries_left: extra.tries_left ?? null },
});

/** 본문이 너무 큰 요청(index.ts 가 req.json() 전에 보고 이 응답을 돌려준다) */
export const bodyTooLargeResult = (): HandlerResult => fail('input', 'body_too_large', { message: INPUT_MESSAGE.body_too_large });

const LIMIT_CODES = ['ai_limit_post', 'ai_limit_user', 'ai_limit_center', 'ai_limit_total'] as const;

/** ai_run_begin 오류 → reason(ai-extract/errors.ts beginFailure 와 같은 표). message 는 정해진 낱말과 같은지만 본다 */
export function beginFailure(err: DbError): { reason: FailReason; code: string } {
  const message = typeof err?.message === 'string' ? err.message.trim() : '';
  const code = typeof err?.code === 'string' ? err.code : '';
  if (message === 'ai_off') return { reason: 'off', code: 'ai_off' };
  for (const c of LIMIT_CODES) if (message === c) return { reason: 'limit_ours', code: c };
  if (message === 'ai_not_admin') return { reason: 'error', code: 'ai_not_admin' };
  if (message === 'ai_bad_purpose') return { reason: 'error', code: 'ai_bad_purpose' };
  if (code === '23514' || code === '23502') return { reason: 'input', code: `db_${code}` };
  if (code === '42501') return { reason: 'error', code: 'db_42501' };
  return { reason: 'error', code: /^[0-9A-Z]{5}$/.test(code) ? `db_begin_${code}` : 'db_begin' };
}

/** ai_run_finish 오류 → 기록용 코드 */
export function finishFailureCode(err: DbError): string {
  const message = typeof err?.message === 'string' ? err.message.trim() : '';
  const code = typeof err?.code === 'string' ? err.code : '';
  if (message === 'ai_run_not_open' || message === 'ai_bad_outcome') return message;
  return /^[0-9A-Z]{5}$/.test(code) ? `db_finish_${code}` : 'db_finish';
}

/** ai_runs JSON 칸 제약(20,000바이트)보다 여유를 둔 상한 */
export const LOG_MAX_BYTES = 19_000;

/** 기록용 JSON 바이트(UTF-8). jsonb::text 는 ", " · ": " 로 조금 길어지므로 여유를 두고 잰다 */
export const logBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v) ?? 'null').length * 1.25;

/** 기록용 검사 결과(그림 없음) */
export function checkFlags(c: CheckResult): Flag[] {
  const flags: Flag[] = [];
  if (c.has_person) flags.push('person');
  if (c.has_text) flags.push('text');
  if (c.has_logo) flags.push('logo');
  if (!c.edge_navy) flags.push('edge');
  return flags;
}

// ── 흐름 ─────────────────────────────────────────────

export async function handle(method: string, authHeader: string, readBody: () => Promise<unknown>, deps: Deps): Promise<HandlerResult> {
  if (method !== 'POST') return fail('input', 'method', { status: 405, message: 'POST 만 받습니다.' });

  // 1) 부른 사람: 총괄 · 센터 관리자(verify_jwt 와 별개로 함수 안에서 다시 확인). 센터 관리자는 아래 4) 에서 맡은 센터 글만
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
  if (admin.is_active === false) return fail('error', 'inactive_admin', { status: 403, message: INACTIVE_ADMIN_MESSAGE });

  // 2) 동작 방식(기본 꺼짐)
  const config = readConfig(deps.env);
  if (config.mode === 'off') return fail('off', 'mode_off');

  // 3) 요청 검사(거절해도 기록 · 횟수 없음)
  const body = await readBody().catch(() => undefined);
  const parsed = parseRequest(body);
  if (!parsed.ok) return fail('input', parsed.code, { message: INPUT_MESSAGE[parsed.code] ?? FAIL_MESSAGE.input });
  const req = parsed.value;
  if (config.mode === 'live' && !config.hasKey) return fail('off', 'no_key');

  // 4) 센터 관리자는 맡은 센터 글만(남의 센터 · 통합은 막음 — 기록 · 횟수 없음). 글이 그 센터 글인지는 아래 글 확인(post_mismatch)이 본다.
  //    하루 상한(사람 · 센터 · 전체)은 DB ai_run_begin 이 그대로 센다(역할 · 센터 확인도 DB 가 다시 한다)
  if (admin.role === 'manager' && !managesCenter(admin, req.center_id)) return fail('error', 'not_own_center', { message: NOT_OWN_CENTER_MESSAGE });

  // 4-2) 센터 · 글 확인
  let used = 0;
  try {
    if (req.center_id !== null && !(await deps.centerName(req.center_id))) return fail('input', 'unknown_center', { message: INPUT_MESSAGE.unknown_center });
    if (req.post_id !== null) {
      const post = await deps.post(req.post_id);
      if (!post) return fail('input', 'unknown_post', { message: INPUT_MESSAGE.unknown_post });
      if (post.center_id !== req.center_id) return fail('input', 'post_mismatch', { message: INPUT_MESSAGE.post_mismatch });
      used = await deps.postImageRuns(req.post_id);
      if (!Number.isSafeInteger(used) || used < 0) throw new Error('count');
    }
  } catch {
    deps.log('db_read_target');
    return fail('error', 'db_read');
  }

  // 5) 글 1건당 3번(기록 시작 전에 — 넘으면 AI 를 부르지 않고 기록도 만들지 않는다)
  if (req.post_id !== null && used >= MAX_PER_POST) {
    deps.log('limit_post');
    return fail('limit_ours', 'limit_post', { message: POST_LIMIT_MESSAGE, tries_left: 0 });
  }
  const triesLeft = req.post_id === null ? null : Math.max(0, MAX_PER_POST - (used + 1));

  // 6) 기록 시작(목적 image — 하루 상한 image_*). 힌트 글자는 남기지 않고 글자 수만
  const { data: begun, error: beginError } = await deps
    .begin({
      p_user_id: userId,
      p_user_role: admin.role,
      p_center_id: req.center_id,
      p_post_id: req.post_id,
      p_template: RUN_TEMPLATE,
      p_model: MODEL,
      p_thinking_level: CHECK_THINKING_LEVEL,
      p_prompt_version: PROMPT_VERSION,
      p_mode: config.mode,
      p_input_masked: { theme: req.theme, template: req.template, size: IMAGE_SIZE, aspect: ASPECT_RATIO, check_model: CHECK_MODEL, hint_chars: [...req.hint].length, category_set: req.category !== '' },
      p_memo_masked: '',
      p_again_reason: null,
      p_masked_count: 0,
      p_purpose: PURPOSE,
    })
    .catch(() => ({ data: null, error: { code: 'network', message: '' } as DbError }));
  if (beginError || !begun || typeof begun.run_id !== 'number') {
    const f = beginError ? beginFailure(beginError) : { reason: 'error' as const, code: 'db_begin' };
    deps.log(`begin_${f.code}`);
    const message = f.reason === 'input' ? (INPUT_MESSAGE[f.code] ?? FAIL_MESSAGE.input) : undefined;
    return fail(f.reason, f.code, { message, tries_left: req.post_id === null ? null : Math.max(0, MAX_PER_POST - used) });
  }
  const runId = begun.run_id;
  const started = deps.now();
  const deadline = deadlineFrom(started, deps.deadlineMs);
  const finish = async (args: Omit<FinishArgs, 'p_run_id' | 'p_latency_ms'>) => {
    const { error } = await deps
      .finish({ ...args, p_run_id: runId, p_latency_ms: Math.max(0, Math.round(deps.now() - started)) })
      .catch(() => ({ error: { code: 'network', message: '' } as DbError }));
    if (error) deps.log(`finish_${finishFailureCode(error)}`);
  };
  const tokens = (u: Usage | null) => ({ p_tokens_prompt: u?.prompt ?? null, p_tokens_output: u?.output ?? null, p_tokens_thought: u?.thought ?? null });

  const fake = config.mode === 'fake';
  const fetcher = fake ? fakeFetch(fakeCase(req.hint)) : deps.fetch;
  const apiKey = fake ? '' : (deps.env.GEMINI_API_KEY ?? '').trim();

  // 7) 그림 만들기
  const gen: CallResult = await postGemini({ fetch: fetcher, url: GEMINI_ENDPOINT(MODEL), fallback: fallbackTarget(MODEL, GEMINI_ENDPOINT), skipPrimary: skipPrimary(deps.env), apiKey, body: imageRequestBody(req.theme), now: deps.now, sleep: deps.sleep, deadline }).catch(
    () => ({ ok: false as const, failure: { reason: 'error' as const, code: 'internal' }, status: null, usage: null, attempts: 0 }),
  );
  // 2순위를 불렀으면 기록 checks 에 남긴다: 그림은 fallback, 검사는 check_fallback(ai_runs.model 은 시작할 때 적은 1순위 그대로)
  const marks: FallbackMarks = { fallback: gen.fallback };
  const logged = (checks: unknown) => withFallback(checks, marks);
  // 시험 스위치로 넘어갔을 때만 응답에도 같은 표시를 더한다(평소에는 응답 그대로)
  const reply = (r: HandlerResult) => withTrial(r, marks);
  const model = gen.fallback?.model ?? MODEL;
  if (!gen.ok) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: gen.failure.code, p_http_status: gen.status, ...tokens(gen.usage) });
    deps.log(`ai_${gen.failure.code}`);
    return reply(fail(gen.failure.reason, gen.failure.code, { run_id: runId, tries_left: triesLeft }));
  }
  const img = parseImageOk(gen.json);
  if (!img.ok) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: img.failure.code, p_http_status: gen.status, ...tokens(gen.usage) });
    deps.log(`ai_${img.failure.code}`);
    return reply(fail(img.failure.reason, img.failure.code, { run_id: runId, tries_left: triesLeft }));
  }

  const rejected = async (flags: Flag[], meta: Record<string, unknown>, checks: unknown, usage: Usage | null, status: number | null) => {
    await finish({ p_outcome: 'rejected', p_output_masked: meta, p_checks: logged(checks), p_error_code: null, p_http_status: status, ...tokens(usage) });
    deps.log(`rejected_${flags.join('_')}`);
    return reply({ status: 200, body: { ok: false, reason: 'rejected', code: 'quality_failed', message: REJECTED_MESSAGE, run_id: runId, mode: config.mode, model, flags, tries_left: triesLeft } });
  };

  // 8) 그림 머리 검사(형식 · 크기 · 3:2)
  const shape = checkShape(img.mime, img.data);
  if (!shape.ok) {
    return rejected(['shape'], { mime: img.mime.slice(0, 40), shape: shape.code }, { passed: false, flags: ['shape'], shape: shape.code }, gen.usage, gen.status);
  }
  const meta = { mime: shape.mime, width: shape.width, height: shape.height, bytes: shape.bytes };

  // 9) 그림 검사(사람 · 글자 · 로고 · 네이비 가장자리)
  const chk: CallResult = await postGemini({
    fetch: fetcher,
    url: GEMINI_ENDPOINT(CHECK_MODEL),
    fallback: fallbackTarget(CHECK_MODEL, GEMINI_ENDPOINT),
    skipPrimary: skipPrimary(deps.env),
    apiKey,
    body: checkRequestBody({ mime: shape.mime, data: img.data }),
    now: deps.now,
    sleep: deps.sleep,
    deadline,
  }).catch(() => ({ ok: false as const, failure: { reason: 'error' as const, code: 'internal' }, status: null, usage: null, attempts: 0 }));
  marks.check_fallback = chk.fallback;
  const usage = addUsage(gen.usage, chk.usage);
  if (!chk.ok) {
    const code = `check_${chk.failure.code}`.slice(0, 60);
    await finish({ p_outcome: 'failed', p_output_masked: meta, p_checks: logged(null), p_error_code: code, p_http_status: chk.status, ...tokens(usage) });
    deps.log(`ai_${code}`);
    return reply(fail(chk.failure.reason, code, { run_id: runId, tries_left: triesLeft }));
  }
  const cp = parseCheckOk(chk.json);
  if (!cp.ok) {
    const code = cp.failure.code.startsWith('check_') ? cp.failure.code : `check_${cp.failure.code}`;
    await finish({ p_outcome: 'failed', p_output_masked: meta, p_checks: logged(null), p_error_code: code.slice(0, 60), p_http_status: chk.status, ...tokens(usage) });
    deps.log(`ai_${code}`);
    return reply(fail(cp.failure.reason, code.slice(0, 60), { run_id: runId, tries_left: triesLeft }));
  }
  const flags = checkFlags(cp.check);
  const checks = { passed: flags.length === 0, flags, ...cp.check };
  if (flags.length) return rejected(flags, meta, checks, usage, chk.status);

  await finish({ p_outcome: 'passed', p_output_masked: meta, p_checks: logged(checks), p_error_code: null, p_http_status: chk.status, ...tokens(usage) });
  return reply({
    status: 200,
    body: { ok: true, run_id: runId, mode: config.mode, model, check_model: chk.fallback?.model ?? CHECK_MODEL, theme: req.theme, image: { ...meta, data: img.data }, checks, tries_left: triesLeft },
  });
}
