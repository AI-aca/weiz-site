/**
 * ai-extract 흐름(자료로 만들기 W-F, 계획서 Rw7Kp3Nx9Bq2Lt5.md 1-5 · 1-8 · 1-10). 바깥 세계(로그인 확인 · DB · 기록 함수 · fetch · 시계)는
 * deps 로 받는다 — 단위 시험은 가짜를 넣는다. ai-write/handler.ts 와 같은 길 · 같은 응답 약속(reason 낱말)을 쓴다.
 *
 *   부른 사람 확인(관리자만) → 동작 방식(off/fake/live) → 요청 검사(크기 · 형식) → 파일 받기 열림 · 키 → 자기 센터인지 · 글 확인
 *   → 가리기(글자 자료) · 이름 확인 → 기록 시작(ai_run_begin, p_purpose 'extract' — 목적별 하루 상한 · 잠금)
 *   → 제미나이 1회(+같은 모델 1회) → 맞대기 검사(verify.ts) → 기록 마침 → 응답
 *
 * 원본 파일(base64)은 제미나이 요청 본문에만 싣는다. 기록(ai_runs) · 응답 · 서버 기록(log)에 넣지 않고, 저장소(media)에도 두지 않는다.
 * 기록에는 형식 · 바이트 수만 남긴다. 파일 이름은 요청에서 읽지 않는다.
 * 함수는 글(posts)을 저장하지 않는다. 뽑은 칸 · 뼈대만 돌려준다. 저장은 화면이 부른 사람 토큰으로 한다.
 *
 * 응답(HTTP 200 — 로그인 실패만 401, POST 아님 405)
 *   성공    { ok: true, run_id, mode, source, extracted, checks: { passed: true, hits, allowed }, warns, blanked, dropped, name_suspects, extra, rejected_quotes, trimmed, masked, suspects: [] }
 *   불합격  { ok: false, reason: 'rejected', run_id, mode, source, extracted, hits(막는 것), text_warns(의심), warns, blanked, dropped, name_suspects, extra, rejected_quotes, trimmed, masked, suspects: [] }
 *     문장 검사에 걸린 제목 · 요점 · 소제목 · 단락은 그 문장만 빼고 dropped 로 돌려준다(계획서 Mf8Qz3Lk6Rt2Wn9 2 · 9절). 불합격은 뺀 뒤에도 막는 걸림(길이 등)이
 *     남은 경우. 칸(facts) · 표는 이미 맞대기를 거쳤으므로 그대로 담는다(화면이 칸만 쓸 수 있게).
 *     name_suspects = 파일 자료의 이름 의심(비워 둔 문장 · 칸과 돌려받을 값 — 화면이 묻는다), extra = 상한을 넘어 글에 넣지 않은 표 · 표 줄 · 반.
 *   확인 필요 { ok: false, reason: 'confirm', code: 'name_confirm', message, run_id: null, masked, suspects }
 *     글자 자료에 답 없는 사람 이름 의심이 남으면 기록 시작 · AI 부르기 전에 멈춘다(ai-write 와 같음, 횟수를 쓰지 않는다).
 *   실패    { ok: false, reason, code, message, run_id, masked }
 *   warns = 다른 기관 이름 경고(막지 않음), blanked = 빈칸으로 만든 곳(어디 · 왜, 글자 없음).
 *   image_kinds = 붙인 파일 차례 그대로 그림 갈래('text' 글자 중심 · 'photo' 사진 · null 모름/PDF — image-kinds.ts, 2026-12-22 판부터).
 *   모든 응답(꺼짐 포함)에 build(config.ts BUILD — 설치본 표시)를 담는다.
 *   파일 여러 개 · 글자 + 파일(계획서 Mf8Qz3Lk6Rt2Wn9 4절): AI 는 한 번, 기록 p_template 은 글자 + 파일이면 extract_mixed, 파일은 형식 · 바이트만.
 *
 * 기록 크기: ai_runs 의 input_masked · output_masked · checks 는 각각 20,000바이트 제약(ai-write.sql ai_runs_json_size), memo_masked 2,000자.
 * 긴 자료(워드 12,000자)는 기록용으로만 잘라 넣는다(fitJson — 줄여도 안 되면 { truncated: true } 만). AI 에는 자르지 않은 가린 글을 보낸다.
 */
import { BUILD, GEMINI_ENDPOINT, isTextSource, MODEL, PROMPT_VERSION, PURPOSE, readConfig, type ExtractEnv } from './config.ts';
import { beginFailure, FAIL_MESSAGE, finishFailureCode, type DbError, type FailReason } from './errors.ts';
import { fakeFetch } from './fake.ts';
import { fallbackTarget, skipPrimary, withFallback, withTrial } from '../_shared/model-fallback.ts';
import { callGemini, type FetchLike, type GeminiResult, type Usage } from './gemini.ts';
import { readImageKinds } from './image-kinds.ts';
import { geminiRequestBody } from './prompt.ts';
import { INPUT_MESSAGE, maskSource, parseRequest } from './request.ts';
import { todayKst, verifyExtract, type VerifyResult } from './verify.ts';
import { maskInput } from '../_shared/ai-guard.ts';

/** 센터 관리자가 그 센터를 맡았나: 대표 센터(center_id) 또는 더 맡은 센터(묶음 MC). 통합(null)은 맡지 않는다 */
export function managesCenter(admin: Pick<AdminRow, 'center_id' | 'extra_center_ids'>, centerId: string | null): boolean {
  if (centerId === null || admin.center_id === null) return false;
  return centerId === admin.center_id || (admin.extra_center_ids ?? []).includes(centerId);
}

export interface AdminRow {
  role: string;
  center_id: string | null;
  /** admins.is_active(묶음 GA). false 면 비활성 관리자 — JWT 가 살아 있어도 바로 403(0초 차단) */
  is_active?: boolean;
  /** 센터 관리자가 더 맡은 센터(묶음 MC admin_centers — 없는 DB 면 빈 목록). 대표 센터는 center_id */
  extra_center_ids?: string[];
}

/** 비활성 관리자(admins.is_active false) 응답 문구 */
export const INACTIVE_ADMIN_MESSAGE = '비활성화된 관리자 계정입니다. 총괄 관리자에게 문의하세요.';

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
  p_purpose: 'extract';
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
  env: ExtractEnv;
  userId(authHeader: string): Promise<string | null>;
  admin(userId: string): Promise<AdminRow | null>;
  centerName(centerId: string): Promise<string | null>;
  /** 우리 센터 이름 전부(다른 기관 경고에서 뺀다). 못 읽으면 빈 목록 */
  centerNames(): Promise<string[]>;
  post(postId: number): Promise<{ center_id: string | null; template: string | null } | null>;
  /** 실적 학교 이름(results.school) — 문장 검사 ⑥ */
  schoolNames(): Promise<string[]>;
  begin(args: BeginArgs): Promise<{ data: { run_id: number; tries_left: number | null } | null; error: DbError | null }>;
  finish(args: FinishArgs): Promise<{ error: DbError | null }>;
  fetch: FetchLike;
  now(): number;
  sleep(ms: number): Promise<void>;
  /** 코드만 남기는 서버 기록(자료 · 문장 · 오류 글을 넘기지 않는다) */
  log(code: string): void;
  deadlineMs?: number;
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

const fail = (
  reason: FailReason,
  code: string,
  extra: { run_id?: number | null; masked?: number | null; message?: string; status?: number } = {},
): HandlerResult => ({
  status: extra.status ?? 200,
  body: {
    ok: false,
    reason,
    code,
    message: extra.message ?? FAIL_MESSAGE[reason],
    run_id: extra.run_id ?? null,
    masked: extra.masked ?? null,
    build: BUILD,
  },
});

/** 본문이 너무 큰 요청(Content-Length — index.ts 가 req.json() 전에 bodyTooLarge 로 보고 이 응답을 돌려준다) */
export const bodyTooLargeResult = (): HandlerResult => fail('input', 'body_too_large', { message: INPUT_MESSAGE.body_too_large });

/** 서버 설정 값이 빠짐(index.ts — handle 전에). 다른 응답과 같이 build 를 담는다(#162 검토 권고 3) */
export const envMissingResult = (): HandlerResult => fail('error', 'env_missing', { message: '자료를 읽지 못했습니다. 칸에 직접 넣어 주세요.' });

/** 함수 안 예외(index.ts 가 handle 을 감싼 catch). build 를 담는다 */
export const internalResult = (): HandlerResult => fail('error', 'internal', { message: '자료를 읽지 못했습니다. 다시 누르거나 칸에 직접 넣어 주세요.' });

// ── 기록 크기 ───────────────────────────────────────────

/** ai_runs JSON 칸 제약(20,000바이트)보다 여유를 둔 상한 */
export const LOG_MAX_BYTES = 19_000;
/** ai_runs.memo_masked 제약(2,000자) */
export const MEMO_LOG_MAX = 2000;

/**
 * PostgreSQL jsonb::text 모양의 글(DB 제약 octet_length(칸::text) 이 세는 글). JSON.stringify 와 달리
 * 객체는 {"키": 값, "키": 값}, 목록은 [값, 값] 으로 ": " · ", " 마다 빈칸이 하나씩 더 붙는다(키 차례는 크기에 상관없다).
 * 글자 · 숫자 · 참거짓 · null 은 JSON.stringify 와 같다. undefined 인 객체 칸은 빠지고, 목록 안 undefined 는 null.
 */
export function pgJsonText(v: unknown): string {
  if (v === null || v === undefined || typeof v === 'function' || typeof v === 'symbol') return 'null';
  if (Array.isArray(v)) return `[${v.map((x) => pgJsonText(x)).join(', ')}]`;
  if (typeof v === 'object') {
    const json = (v as { toJSON?: () => unknown }).toJSON;
    if (typeof json === 'function') return pgJsonText(json.call(v));
    const parts = Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined && typeof x !== 'function' && typeof x !== 'symbol')
      .map(([k, x]) => `${JSON.stringify(k)}: ${pgJsonText(x)}`);
    return `{${parts.join(', ')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** DB 가 세는 크기: octet_length(jsonb::text) — UTF-8 바이트 */
export const jsonBytes = (v: unknown) => new TextEncoder().encode(pgJsonText(v)).length;

/** 글자를 max 글자(코드 포인트)까지 — 넘으면 끝에 … */
const cutChars = (s: string, max: number) => ([...s].length > max ? `${[...s].slice(0, max).join('')}…` : s);

/** 값 안의 모든 글자를 n 글자, 모든 목록을 k 개까지로 줄인 복사본 */
function shrink(v: unknown, n: number, k: number): unknown {
  if (typeof v === 'string') return cutChars(v, n);
  if (Array.isArray(v)) {
    const out = v.slice(0, k).map((x) => shrink(x, n, k));
    if (v.length > k) out.push(`…${v.length - k}`);
    return out;
  }
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([key, x]) => [key, shrink(x, n, k)]));
  return v;
}

/**
 * 기록용 JSON 을 max 바이트 안으로(DB 제약 위반으로 기록 마침이 실패하지 않게). 그대로 들어가면 그대로,
 * 아니면 글자 · 목록을 점점 줄이고, 그래도 넘으면 { truncated: true }.
 */
export function fitJson(v: unknown, max = LOG_MAX_BYTES): unknown {
  if (jsonBytes(v) <= max) return v;
  for (const [n, k] of [
    [4000, 60],
    [1200, 40],
    [400, 30],
    [160, 20],
    [80, 12],
    [40, 8],
    [20, 4],
  ] as const) {
    const s = { ...(shrink(v, n, k) as Record<string, unknown>), truncated: true };
    if (jsonBytes(s) <= max) return s;
  }
  return { truncated: true };
}

/** 기록용 이름 목록(가린 자료의 확실 이름 · "이름입니다" 답 · "이름이 아닙니다" 답) */
export interface LogNames {
  names: readonly string[];
  asked: readonly string[];
  notNames: readonly string[];
}

/**
 * 기록용: 이름을 한 번 더 가린다(응답 칸은 이미 개인정보 빈칸 — 남은 것까지). maskInput 이 가리는 것에 더해
 * 이름 의심(suspects — "이름이 아닙니다" 답은 뺀다) 자리도 [이름] 으로 바꾼다(ai_runs 에 의심 이름 글자가 남지 않게).
 */
export function logText(s: string, n: LogNames): string {
  const r = maskInput(s, { names: n.names, asked: n.asked, notNames: n.notNames });
  const not = new Set(n.notNames.map((x) => x.normalize('NFC')));
  let out = r.text;
  const spans = r.suspects.filter((x) => !not.has(x.text)).sort((a, b) => b.index - a.index);
  let last = Infinity;
  for (const x of spans) {
    if (x.end > last) continue; // 겹친 자리는 한 번만
    out = `${out.slice(0, x.index)}[이름]${out.slice(x.end)}`;
    last = x.index;
  }
  return out;
}

export function deepMask(v: unknown, n: LogNames): unknown {
  if (typeof v === 'string') return logText(v, n);
  if (Array.isArray(v)) return v.map((x) => deepMask(x, n));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepMask(x, n)]));
  return v;
}

export function logChecks(v: VerifyResult, n: LogNames) {
  return {
    passed: v.passed,
    // 의심(warn)은 가리지 않은 이름일 수 있어 규칙 · 칸만
    hits: v.hits.slice(0, 40).map((h) =>
      h.level === 'warn'
        ? { rule: h.rule, field: h.field, level: h.level }
        : { rule: h.rule, field: h.field, sentence: cutChars(logText(h.sentence, n), 120), match: cutChars(logText(h.match, n), 40) },
    ),
    hit_count: v.hits.length,
    allowed_count: v.allowed.length,
    warns: v.warns.slice(0, 20).map((w) => ({ rule: w.rule, where: w.where, match: cutChars(logText(w.match, n), 40) })),
    blanked: v.blanked.slice(0, 60),
    blanked_count: v.blanked.length,
    // 뺀 문장 · 이름 의심 · 넘친 것: 자리 · 규칙 · 수만(문장 · 의심 낱말 글자는 남기지 않는다)
    dropped: v.dropped.slice(0, 40).map((d) => ({ where: d.where, rule: d.rule })),
    dropped_count: v.dropped.length,
    name_suspect_count: v.name_suspects.length,
    extra: { tables: v.extra.tables.length, rows: v.extra.rows.reduce((n, x) => n + x.rows.length, 0), classes: v.extra.classes.length },
    rejected_quotes: v.rejected_quotes,
    trimmed: v.trimmed,
  };
}

// ── 흐름 ─────────────────────────────────────────────

export async function handle(method: string, authHeader: string, readBody: () => Promise<unknown>, deps: Deps): Promise<HandlerResult> {
  if (method !== 'POST') return fail('input', 'method', { status: 405, message: 'POST 만 받습니다.' });

  // 1) 부른 사람: 로그인한 관리자만(verify_jwt 와 별개로 함수 안에서 다시 확인)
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

  // 3) 요청 검사(크기 · 형식 — 거절해도 기록 · 횟수 없음)
  const body = await readBody().catch(() => undefined);
  const parsed = parseRequest(body);
  if (!parsed.ok) return fail('input', parsed.code, { message: INPUT_MESSAGE[parsed.code] ?? FAIL_MESSAGE.input });
  const req = parsed.value;

  if (req.files.length && !config.filesOpen) {
    return fail('off', 'files_closed', { message: 'PDF · 사진 읽기는 아직 열지 않았습니다. 메모로 붙여 넣거나 칸에 직접 넣어 주세요.' });
  }
  if (config.mode === 'live' && !config.hasKey) return fail('off', 'no_key');

  // 4) 자기 센터만: 운영실은 자기 센터만, 통합(null)은 원장님만
  if (admin.role === 'manager' && !managesCenter(admin, req.center_id)) {
    return fail('error', 'not_own_center', { message: '자기 센터 자료만 읽을 수 있습니다.' });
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
      if (post.center_id !== req.center_id) return fail('input', 'post_mismatch', { message: INPUT_MESSAGE.post_mismatch });
    }
  } catch {
    deps.log('db_read_target');
    return fail('error', 'db_read');
  }

  // 5) 가리기(글자 자료) · 답 없는 이름 의심이면 멈춤
  const m = maskSource(req);
  const isText = isTextSource(req.source);
  // 맞대기: 글자 + 파일이면 quote 마다 글자 자료 · 파일을 나눈다(verify.ts — 원본 파일은 아래에서 놓으므로 있었는지만 남긴다)
  const withFiles = req.files.length > 0;
  // 그림 갈래를 files 차례로 맞출 형식 목록(원본 파일은 AI 를 부른 뒤 놓는다)
  const fileMimes = req.files.map((f) => f.mime);
  if (m.suspects.length) {
    deps.log('name_confirm');
    const r = fail('confirm', 'name_confirm', { masked: m.masked });
    return { ...r, body: { ...r.body, suspects: m.suspects } };
  }
  const [schools, ourNames] = await Promise.all([
    deps.schoolNames().catch(() => {
      deps.log('db_read_schools');
      return [] as string[];
    }),
    deps.centerNames().catch(() => {
      deps.log('db_read_centers');
      return [] as string[];
    }),
  ]);

  // 6) 기록 시작(목적 extract — 하루 상한은 extract_* 숫자로, 글 1건당 횟수는 세지 않음)
  const inputLog = fitJson({
    source: req.source,
    center: centerName,
    kind_hint: req.kind_hint,
    // 파일은 형식 · 바이트 수만(하나면 옛 모양 file, 여럿이면 files). 글자는 글자 수 · 가린 글
    ...(req.files.length === 1 ? { file: { mime: req.files[0].mime, bytes: req.files[0].bytes } } : {}),
    ...(req.files.length > 1 ? { files: req.files.map((f) => ({ mime: f.mime, bytes: f.bytes })) } : {}),
    ...(isText ? { chars: [...m.text].length, text: m.text } : {}),
    ...(req.classes_read ? { classes_read: true } : {}),
    ...(m.asked.length || m.notNames.length ? { name_answers: { names: m.asked.length, not_names: m.notNames.length } } : {}),
  });
  const { data: begun, error: beginError } = await deps
    .begin({
      p_user_id: userId,
      p_user_role: admin.role,
      p_center_id: req.center_id,
      p_post_id: req.post_id,
      p_template: isText && req.files.length ? 'extract_mixed' : `extract_${req.source}`,
      p_model: MODEL,
      p_thinking_level: config.thinkingLevel,
      p_prompt_version: PROMPT_VERSION,
      p_mode: config.mode,
      p_input_masked: inputLog,
      p_memo_masked: cutChars(m.text, MEMO_LOG_MAX - 1),
      p_again_reason: null,
      p_masked_count: m.masked,
      p_purpose: PURPOSE,
    })
    .catch(() => ({ data: null, error: { code: 'network', message: '' } as DbError }));
  if (beginError || !begun || typeof begun.run_id !== 'number') {
    const f = beginError ? beginFailure(beginError) : { reason: 'error' as const, code: 'db_begin' };
    deps.log(`begin_${f.code}`);
    const message = f.reason === 'input' ? (INPUT_MESSAGE[f.code] ?? FAIL_MESSAGE.input) : undefined;
    return fail(f.reason, f.code, { masked: m.masked, message });
  }
  const runId = begun.run_id;
  const started = deps.now();
  const finish = async (args: Omit<FinishArgs, 'p_run_id' | 'p_latency_ms'>) => {
    const { error } = await deps
      .finish({ ...args, p_run_id: runId, p_latency_ms: Math.max(0, Math.round(deps.now() - started)) })
      .catch(() => ({ error: { code: 'network', message: '' } as DbError }));
    if (error) deps.log(`finish_${finishFailureCode(error)}`);
  };

  // 7) 제미나이(가짜 또는 실제). 파일은 이 요청 본문에만 실린다
  const today = todayKst(deps.now());
  let result: GeminiResult;
  try {
    result = await callGemini({
      fetch: config.mode === 'fake' ? fakeFetch : deps.fetch,
      url: GEMINI_ENDPOINT(MODEL),
      fallback: fallbackTarget(MODEL, GEMINI_ENDPOINT),
      skipPrimary: skipPrimary(deps.env),
      apiKey: config.mode === 'fake' ? '' : (deps.env.GEMINI_API_KEY ?? '').trim(),
      body: geminiRequestBody(m, req.files, { centerName, kindHint: req.kind_hint, today, thinkingLevel: config.thinkingLevel, classesRead: req.classes_read }),
      now: deps.now,
      sleep: deps.sleep,
      deadlineMs: deps.deadlineMs,
    });
  } catch {
    result = { ok: false as const, failure: { reason: 'error' as const, code: 'internal' }, status: null, usage: null, attempts: 0 };
  }
  // 원본 파일은 더 쓰지 않는다(참조를 놓는다 — 기록 · 응답 어디에도 넣지 않음)
  req.files = [];
  // 2순위를 불렀으면 기록 checks 에 남기고(ai_runs.model 은 시작할 때 적은 1순위 그대로), 응답 model 은 답한 모델
  const used = result.fallback;
  const logged = (checks: unknown) => withFallback(checks, { fallback: used });
  // 시험 스위치로 넘어갔을 때만 응답에도 같은 표시를 더한다(평소에는 응답 그대로)
  const reply = (r: HandlerResult) => withTrial(r, { fallback: used });
  const model = used?.model ?? MODEL;
  const usage: Usage = result.usage ?? { prompt: null, output: null, thought: null };
  const tokens = { p_tokens_prompt: usage.prompt, p_tokens_output: usage.output, p_tokens_thought: usage.thought };

  if (!result.ok) {
    await finish({ p_outcome: 'failed', p_output_masked: null, p_checks: logged(null), p_error_code: result.failure.code, p_http_status: result.status, ...tokens });
    deps.log(`ai_${result.failure.code}`);
    return reply(fail(result.failure.reason, result.failure.code, { run_id: runId, masked: m.masked }));
  }

  // 8) 맞대기 검사 — 글자 + 파일은 글자 자료에 있는 quote 는 ok, 없는 것만 "확인 필요"(노란 칸 · 표 칸 file_cells)
  const v = verifyExtract(result.raw, {
    source: req.source,
    files: withFiles,
    text: m.text,
    base: today,
    ourNames: [centerName, ...ourNames],
    schoolNames: schools,
    knownNames: [...m.names, ...m.asked],
    notNames: m.notNames,
  });
  await finish({
    p_outcome: v.passed ? 'passed' : 'rejected',
    p_output_masked: fitJson(deepMask(v.extracted, m)),
    p_checks: logged(fitJson(logChecks(v, m))),
    p_error_code: null,
    p_http_status: result.status,
    ...tokens,
  });

  const common = {
    build: BUILD,
    run_id: runId,
    mode: config.mode,
    model,
    source: req.source,
    extracted: v.extracted,
    warns: v.warns,
    blanked: v.blanked,
    dropped: v.dropped,
    name_suspects: v.name_suspects,
    extra: v.extra,
    rejected_quotes: v.rejected_quotes,
    trimmed: v.trimmed,
    masked: m.masked,
    suspects: [],
    // 그림 갈래(요청 files 차례 그대로 — image-kinds.ts). 화면이 글자 중심 그림을 사진 후보에서 기본으로 뺀다
    image_kinds: readImageKinds(result.raw && typeof result.raw === 'object' ? (result.raw as { images?: unknown }).images : null, fileMimes),
  };
  if (v.passed) {
    return reply({ status: 200, body: { ok: true, ...common, checks: { passed: true, hits: v.hits, allowed: v.allowed } } });
  }
  return reply({
    status: 200,
    body: {
      ok: false,
      reason: 'rejected',
      ...common,
      hits: v.hits.filter((h) => h.level === 'block'),
      text_warns: v.hits.filter((h) => h.level === 'warn'),
      allowed: v.allowed,
    },
  });
}
