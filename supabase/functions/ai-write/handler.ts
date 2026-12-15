/**
 * ai-write 흐름(계획서 1-B "부르는 길"). 바깥 세계(로그인 확인 · DB · 기록 함수 · fetch · 시계)는 deps 로 받는다 — 단위 시험은 가짜를 넣는다.
 *
 *   부른 사람 확인(관리자만) → 동작 방식(off/fake/live) → 요청 검사 → 연 틀인지 · 키 → 자기 센터인지 · 글 확인
 *   → 가리기 → 기록 시작(ai_run_begin — 상한 · 잠금) → 제미나이 1회(+같은 모델 1회) → 기계 검사(aiTextCheck + 말투 toneGuard) → 기록 마침 → 응답
 *
 * 함수는 글(posts)을 저장하지 않는다. 문장만 돌려준다(계획서 1-B 정함). 저장은 화면이 부른 사람 토큰으로 한다.
 *
 * 응답(HTTP 200, W4 약속 — 로그인 실패만 401)
 *   성공   { ok: true, run_id, title, summary, body, checks: { passed: true, hits }, tone_warns?, tries_left, masked, mode, suspects }
 *   불합격 { ok: false, reason: 'rejected', run_id, draft: { title, summary, body }, hits, warns, tone_warns?, tries_left, masked, mode, suspects }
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
 *
 * 입시정보(admission_info — 입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-B · 1-C · 1-E · 1-G)
 *   원장님(owner)만, 통합 글(center_id null)만. 운영실이 부르면 기록 시작 전에 error · owner_only.
 *   AI 는 sections[{ heading, text }] 로 답하고, 검사는 sections 를 그대로 aiTextCheck 에 넘긴다(소제목은 field 'heading' —
 *   "## 소제목" 을 이은 본문을 넘기면 # 이 ⑧ 서식에 걸린다). ctx 에 allowTerms(admissionAllowTerms) · allowGeneric · limits(AI_LIMITS_FOR) 를 준다.
 *   성공 · 불합격 응답(draft)에 sections 와 body("## 소제목\n\n단락" 을 빈 줄로 이음)를 함께 담고, allowed(허용 낱말 · 출처 · fromReference)를
 *   응답 맨 위와 checks 안에 담는다 — 화면(W-E)이 sections 로 다시 검사하고 확인 상자를 그린다. 다른 틀의 응답 모양은 그대로다.
 *   기록(input_masked)이 ai_runs 20,000바이트 제약을 넘을 크기면 기록 시작 전에 input · input_too_long.
 *
 * 말투 검사(docs/19 B안 "또렷한 합니다체" — ../_shared/tone.ts, aiTextCheck 바로 뒤 toneGuard)
 *   걸림: toneCheck(source 'ai')의 block(haeyo 해요체 · request_ending 금지 부탁 어미)과 findExaggeration(rule 'exaggeration' — 과장 · 단정 낱말).
 *     aiTextCheck 의 hits 에 더해 불합격(rejected)이 된다. 같은 칸 · 겹치는 자리에 금지 문구(banned)가 이미 걸렸으면 과장 걸림은 넣지 않는다.
 *     입시정보는 소제목(heading)마다 과장 낱말을 보고, toneCheck 에는 "## " 없이 단락 글만 빈 줄로 이어 본문으로 넘긴다.
 *   경고(toneCheck level 'warn'): 막지 않는다. checks.hits · warns(사람 이름 의심) · 기록(p_checks)에 넣지 않고
 *     응답 맨 위 tone_warns(있을 때만)로 따로 담는다 — 화면이 이름 물음과 섞지 않게.
 */
import { AI_LIMITS_FOR, aiTextCheck, maskInput, type AiCheckResult, type AiField, type AiGuardContext, type AiHit, type AiRule, type AllowedHit } from '../_shared/ai-guard.ts';
import { findBanned } from '../_shared/content-rules.ts';
import { findExaggeration, stripToneHidden, toneCheck, type ToneRule } from '../_shared/tone.ts';
import { GEMINI_ENDPOINT, MODEL, OWNER_ONLY_TEMPLATES, PROMPT_VERSION, readConfig, type AiEnv } from './config.ts';
import { beginFailure, FAIL_MESSAGE, finishFailureCode, POST_LIMIT_MESSAGE, type DbError, type FailReason } from './errors.ts';
import { fakeFetch } from './fake.ts';
import { callGemini, type AiDraftParts, type FetchLike, type GeminiResult, type Usage } from './gemini.ts';
import { geminiRequestBody } from './prompt.ts';
import { handleLook } from './look-handler.ts';
import { admissionAllowTerms, INPUT_MESSAGE, maskRequest, parseRequest, type AiRequest, type LookData } from './request.ts';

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
  /** 글 확인. photo_checks = template_data.photo_checks(수업 살펴보기 사진 관문 — 없으면 undefined) */
  post(postId: number): Promise<{ center_id: string | null; template: string | null; photo_checks?: unknown } | null>;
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
  /** 수업 살펴보기: 저장소 공개 주소 앞부분({SUPABASE_URL}/storage/v1/object/public/media/ — look-photos.ts mediaBase). 없으면 사진을 받지 않는다 */
  mediaBase?: string | null;
  /** 수업 살펴보기: 버킷 안 경로(관문을 통과한 것만)의 사진 바이트(부른 사람 접속 · RLS). 실패면 null */
  photo?(path: string): Promise<Uint8Array | null>;
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

export const fail = (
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

/** 본문 잇기: 문단은 빈 줄로. 소제목 단락(sections)은 "## 소제목" + 빈 줄 + 단락(입시정보 계획서 1-E — 검사를 통과한 뒤 쓰는 꼴) */
const joinBody = (d: AiDraftParts) =>
  d.sections
    ? d.sections
        .map((x) => ({ heading: x.heading.trim(), text: x.text.trim() }))
        .filter((x) => x.heading || x.text)
        .map((x) => (x.heading ? `## ${x.heading}\n\n${x.text}` : x.text))
        .join('\n\n')
    : d.paragraphs.map((p) => p.trim()).filter(Boolean).join('\n\n');

/** ai_runs JSON 칸(input_masked 등) 제약 20,000바이트. 키 · 이름 답 건수를 더할 여유를 남겨 이보다 크면 기록 전에 거절한다 */
export const INPUT_LOG_MAX_BYTES = 19_000;
export const jsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** 기록에서 가릴 이름: 확실 이름(names)과 "이름입니다" 답(asked) */
interface LogNames {
  names: string[];
  asked: string[];
}

/** 기록용: 글을 가리고 길이를 줄인다(ai_runs JSON 칸 20,000바이트 제약 안에서) */
export function forLog(s: string, max: number, n: LogNames): string {
  const t = maskInput(s, { names: n.names, asked: n.asked }).text;
  return [...t].length > max ? `${[...t].slice(0, max).join('')}…` : t;
}

function logOutput(d: AiDraftParts, names: LogNames) {
  const base = { title: forLog(d.title, 200, names), summary: forLog(d.summary, 400, names) };
  if (d.sections) {
    return { ...base, sections: d.sections.slice(0, 8).map((x) => ({ heading: forLog(x.heading, 100, names), text: forLog(x.text, 1200, names) })) };
  }
  return { ...base, paragraphs: d.paragraphs.slice(0, 8).map((p) => forLog(p, 1200, names)) };
}

// ── 말투 검사(toneCheck · findExaggeration) ──────────────

/** 말투 걸림 · 경고의 규칙 코드: tone.ts 규칙 + 과장 낱말(exaggeration) */
export type ToneGuardRule = ToneRule | 'exaggeration';

/** 말투 걸림 · 경고 한 줄. aiTextCheck 걸림(AiHit)과 같은 여섯 칸 */
export interface ToneGuardHit {
  rule: ToneGuardRule;
  field: AiField;
  sentence: string;
  match: string;
  why: string;
  level: 'block' | 'warn';
}

/** aiTextCheck 걸림 + 말투 걸림 */
type GuardHit = Omit<AiHit, 'rule'> & { rule: AiRule | ToneGuardRule };
type GuardResult = Omit<AiCheckResult, 'hits'> & { hits: GuardHit[] };

/** index 가 든 문장(줄바꿈 · 띄어쓰기 앞 마침표 · 물음표 · 느낌표가 경계). 빈칸을 하나로 줄이고 80자까지 */
function sentenceAt(t: string, index: number): string {
  const isEnd = (i: number) => t[i] === '\n' || ('.?!。'.includes(t[i]) && /\s/.test(t[i + 1] ?? ' '));
  let s = index;
  while (s > 0 && !isEnd(s - 1)) s -= 1;
  let e = index;
  while (e < t.length && !isEnd(e)) e += 1;
  if (e < t.length && t[e] !== '\n') e += 1;
  const out = t.slice(s, e).replace(/\s+/g, ' ').trim();
  return out.length <= 80 ? out : `${out.slice(0, 80)}…`;
}

/**
 * 말투 검사(docs/19). blocks = 불합격 걸림(해요체 · 금지 부탁 어미 · 과장 낱말), warns = 막지 않는 말투 경고.
 * 과장 낱말은 칸마다 본다(입시정보는 소제목마다). 같은 칸에서 금지 문구(banned)와 자리가 겹치면 뺀다(aiTextCheck 가 이미 막음).
 */
export function toneGuard(draft: { title: string; summary: string; body: string; sections?: readonly { heading: string; text: string }[] }): {
  blocks: ToneGuardHit[];
  warns: ToneGuardHit[];
} {
  const sections = Array.isArray(draft.sections) ? draft.sections : null;
  // 입시정보: "## 소제목" 을 이은 body 가 아니라 단락 글만(# 이 말투 검사에 섞이지 않게)
  const body = sections ? sections.map((s) => s.text).join('\n\n') : draft.body;
  const tone = toneCheck({ title: draft.title, summary: draft.summary, body }, { source: 'ai' });
  const pick = (level: 'block' | 'warn') =>
    tone.hits.filter((h) => h.level === level).map((h): ToneGuardHit => ({ rule: h.rule, field: h.field, sentence: h.sentence, match: h.match, why: h.why, level }));
  const fields: { field: AiField; value: string }[] = [
    { field: 'title', value: draft.title },
    { field: 'summary', value: draft.summary },
    ...(sections ?? []).map((s) => ({ field: 'heading' as const, value: s.heading })),
    { field: 'body', value: body },
  ];
  const exaggeration: ToneGuardHit[] = [];
  for (const { field, value } of fields) {
    const t = stripToneHidden(typeof value === 'string' ? value : '');
    const banned = findBanned(t).map((b) => [b.index, b.index + b.match.length] as const);
    for (const x of findExaggeration(t)) {
      const end = x.index + x.match.length;
      if (banned.some(([a, b]) => x.index < b && a < end)) continue;
      exaggeration.push({ rule: 'exaggeration', field, sentence: sentenceAt(t, x.index), match: x.match, why: x.why, level: 'block' });
    }
  }
  return { blocks: [...pick('block'), ...exaggeration], warns: pick('warn') };
}

function logChecks(c: GuardResult, names: LogNames) {
  // 의심(warn)은 가리지 않은 이름일 수 있어 규칙 · 칸만 남긴다
  const hits = c.hits.slice(0, 40).map((h: GuardHit) =>
    h.level === 'warn'
      ? { rule: h.rule, field: h.field, level: h.level }
      : { rule: h.rule, field: h.field, sentence: forLog(h.sentence, 120, names), match: forLog(h.match, 40, names) },
  );
  if (!c.allowed) return { passed: c.passed, hits, hit_count: c.hits.length };
  // 허용 낱말(입시정보 1-F 기록): 낱말 · 출처 · 참고 자료 여부만
  const allowed = c.allowed.slice(0, 60).map((a: AllowedHit) => ({
    field: a.field,
    match: forLog(a.match, 40, names),
    token: forLog(a.token, 40, names),
    source: a.source,
    fromReference: a.fromReference,
  }));
  return { passed: c.passed, hits, hit_count: c.hits.length, allowed, allowed_count: c.allowed.length };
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

  // 3-1) 원장님 전용 틀(입시정보): 운영실은 기록 · 횟수 없이 거절
  if (OWNER_ONLY_TEMPLATES.includes(req.template) && admin.role !== 'owner') {
    return fail('error', 'owner_only', { message: '입시정보 AI 문장 만들기는 원장님만 쓸 수 있습니다.' });
  }

  if (!config.openTemplates.includes(req.template)) {
    return fail('off', 'template_closed', { message: '이 틀은 아직 AI 문장 만들기를 열지 않았습니다. 아래에서 직접 써 주세요.' });
  }
  if (config.mode === 'live' && !config.hasKey) return fail('off', 'no_key');

  // 4) 자기 센터만: 운영실은 자기 센터 글만, 통합(null)은 원장님만
  if (admin.role === 'manager' && (admin.center_id === null || req.center_id !== admin.center_id)) {
    return fail('error', 'not_own_center', { message: '자기 센터 글에서만 쓸 수 있습니다.' });
  }

  let centerName = '통합';
  let savedChecks: unknown;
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
      savedChecks = post.photo_checks;
    }
  } catch {
    deps.log('db_read_target');
    return fail('error', 'db_read');
  }

  // 4-1) 수업 살펴보기는 사진 관문 · 자료표 · 물음이 따로라 look-handler.ts 로(계획서 Kc7Lq2Wx9Tn4Rb8 6-2)
  if (req.template === 'class_look') {
    return handleLook({ req: req as AiRequest & { data: LookData }, deps, admin, userId, config, centerName, savedChecks });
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
  // 답 낱말은 남기지 않고 건수만(PR #89 4차)
  const inputMasked = m.asked.length || m.notNames.length ? { ...m.data, name_answers: { names: m.asked.length, not_names: m.notNames.length } } : m.data;
  if (jsonBytes(inputMasked) > INPUT_LOG_MAX_BYTES) {
    deps.log('input_too_long');
    return fail('input', 'input_too_long', { masked: m.masked, message: INPUT_MESSAGE.input_too_long });
  }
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
      p_input_masked: inputMasked,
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
      shape: m.data.template === 'admission_info' ? 'sections' : 'paragraphs',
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
  const admission = m.data.template === 'admission_info';
  const sections = result.draft.sections;
  const draft = { title: result.draft.title, summary: result.draft.summary, body: joinBody(result.draft), ...(sections ? { sections } : {}) };
  const ctx: AiGuardContext = { knownNames: [...m.names, ...m.asked], notNames: m.notNames, schoolNames: schools };
  if (admission) {
    // 입시정보: 입력 값 허용 · 일반어 · 틀 길이(입시정보 계획서 1-B · 1-E). sections 를 그대로 넘긴다(body 의 ## 은 검사하지 않음)
    ctx.allowTerms = admissionAllowTerms(m);
    ctx.allowGeneric = true;
    ctx.limits = AI_LIMITS_FOR('admission_info');
  }
  const guarded = aiTextCheck(draft, ctx);
  // 8-1) 말투 검사: 걸림은 hits 에 더해 불합격, 경고는 tone_warns 로만(이름 의심 warns · 기록 p_checks 와 섞지 않음)
  const tone = toneGuard(draft);
  const checks: GuardResult = tone.blocks.length ? { ...guarded, passed: false, hits: [...guarded.hits, ...tone.blocks] } : guarded;
  const toneOut = tone.warns.length ? { tone_warns: tone.warns } : {};
  const allowedOut = checks.allowed ? { allowed: checks.allowed } : {};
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
      body: { ok: true, run_id: runId, ...draft, checks, ...allowedOut, ...toneOut, tries_left: triesLeft, masked: m.masked, mode: config.mode, suspects: m.suspects },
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
      ...allowedOut,
      ...toneOut,
      tries_left: triesLeft,
      masked: m.masked,
      mode: config.mode,
      suspects: m.suspects,
    },
  };
}
