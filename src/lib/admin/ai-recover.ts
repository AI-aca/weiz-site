/**
 * AI 글 만들기 통신 끊김 · 시간 초과 뒤 되찾기(계획서 Kq7Vm2Rx9Tn4Wb8 — 화면 코드만, DB · 서버 함수 무변경).
 *
 * 화면이 응답을 받지 못해도(통신 오류 · 150초 대기 · 게이트웨이 504 · 546) 서버 함수가 이미 기록 시작(ai_run_begin)을 지났다면
 * ai_runs 에 줄이 남고, 서버가 끝나면 passed · rejected · failed 로 바뀐다. 이 모듈은 그 줄을 읽기만 해서(비용 0)
 *   - started(아직 만드는 중) → 화면이 [AI 로 글 만들기]를 숨기고 [결과 불러오기]만 보인다(같은 요청을 두 번 과금하지 않게)
 *   - passed + 지금 요청과 같음 → 서버가 기록한 글(output_masked)로 응답 모양을 다시 만들고 화면 재검사(readResponse)를 거쳐 돌려준다
 *   - rejected · failed + 지금 요청과 같음 → 초안은 되찾지 않고(걸린 이유가 기록에 없음) 남은 횟수만 맞춘다
 * 를 가린다.
 *
 * 적용 틀: 학급개설안내(class_open) · 입시정보(admission_info). 같은 요청 길을 쓰는 설명회·간담회(event_notice)는 문단 모양이 같아 함께 읽힌다.
 * 수업 살펴보기(class_look) · 자료 읽기(ai-extract)는 기록에 되찾을 자료가 남지 않아(건수 · 줄인 글만) 다루지 않는다.
 *
 * 권한: ai_runs 읽기 정책 ai_runs_read(can_manage(center_id)) · ai_limits 읽기 정책 ai_limits_read — 운영실은 자기 센터 줄, 원장님은 모두.
 * 조회는 던지지 않는다(실패하면 { status: 'error' } — 화면은 지금 실패 화면을 그대로 둔다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_TRIES, readResponse, type AiCheckOptions, type AiDone, type NameAnswers } from './ai-write.ts';
import { readAllowed, type AdmissionAiData, type AiRequest, type AiRequestTemplate } from './ai-sources.ts';

/** started 줄을 "아직 만드는 중"으로 보는 시간(3분). 서버는 AI 를 110초에 멈추고 요청은 150초에 끊긴다 — 그 뒤까지 started 면 멈춘 줄로 보고 새로 부르게 둔다 */
export const AI_RECOVER_WINDOW_MS = 180_000;
/** 끝난 줄(passed · rejected · failed)을 찾는 시간(5분) — 이 기기 시계와 DB 시계가 조금 어긋나도 방금 끝난 줄을 놓치지 않게 */
export const AI_RECOVER_LOOKBACK_MS = 300_000;
/** 한 번에 읽는 줄 수(최근 것부터) */
export const AI_RECOVER_LIMIT = 5;

/** 읽는 칸(ai_runs 의 일부 — 토큰 · 모델 · 사람 칸은 읽지 않는다) */
const COLS = 'id, created_at, finished_at, outcome, output_masked, checks, mode, error_code, memo_masked, again_reason, input_masked';

export interface AiRunRow {
  id: number;
  created_at: string;
  finished_at: string | null;
  outcome: 'started' | 'passed' | 'rejected' | 'failed' | string;
  output_masked: unknown;
  checks: unknown;
  mode: string | null;
  error_code: string | null;
  memo_masked: string | null;
  again_reason: string | null;
  input_masked: unknown;
}

export type RecoverFound =
  /** 서버가 아직 만드는 중(3분 안) — 다시 부르지 않는다 */
  | { status: 'started'; run_id: number; created_at: string }
  /** 서버가 만든 글을 되찾음(화면 재검사 뒤 — 통과 또는 화면 검사 걸림) */
  | { status: 'passed'; run_id: number; result: AiDone; tries_left: number | null }
  /** 앞선 요청이 걸림 · 실패로 끝남 — 초안은 되찾지 않고 남은 횟수만 */
  | { status: 'finished_other'; outcome: 'rejected' | 'failed'; run_id: number; tries_left: number | null }
  /** 되찾을 줄 없음(기록 시작 전에 끊김 · 다른 요청의 줄) */
  | { status: 'none' }
  /** 기록을 읽지 못함(연결 · 권한) */
  | { status: 'error' };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const strList = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : null);

/**
 * 기록의 글(output_masked) → 서버 성공 응답 모양(readResponse 가 읽는 꼴). 본문은 서버 joinBody(handler.ts)와 같은 규칙으로 잇는다.
 *   학급개설안내 · 설명회: { title, summary, paragraphs[] } → 문단을 빈 줄로
 *   입시정보: { title, summary, sections[{heading, text}] } → "## 소제목" + 빈 줄 + 단락, sections 는 그대로 둔다(화면 재검사가 소제목을 따로 본다)
 * 모양이 맞지 않으면 null(억지로 조립하지 않는다). 기록의 의심(checks.hits 의 warn)은 문장 · 낱말이 없어 넘기지 않는다 — 화면 재검사가 다시 찾는다.
 */
export function outputMaskedToPayload(template: AiRequestTemplate, row: Pick<AiRunRow, 'id' | 'output_masked' | 'checks' | 'mode'>, triesLeft: number | null): Record<string, unknown> | null {
  const o = obj(row.output_masked);
  if (typeof o.title !== 'string' || o.title.trim() === '') return null;
  const summary = str(o.summary);
  const allowed = readAllowed(obj(row.checks).allowed);
  const common = { ok: true, run_id: row.id, title: o.title, summary, checks: { passed: true, hits: [], ...(allowed ? { allowed } : {}) }, tries_left: triesLeft, mode: str(row.mode) || undefined };
  if (template === 'admission_info') {
    if (!Array.isArray(o.sections) || o.sections.length === 0) return null;
    if (!o.sections.every((s) => typeof obj(s).heading === 'string' && typeof obj(s).text === 'string')) return null;
    const sections = o.sections.map((s) => ({ heading: str(obj(s).heading).trim(), text: str(obj(s).text).trim() })).filter((s) => s.heading || s.text);
    const body = sections.map((s) => (s.heading ? `## ${s.heading}\n\n${s.text}` : s.text)).join('\n\n');
    if (body === '') return null;
    return { ...common, body, sections };
  }
  const paragraphs = strList(o.paragraphs);
  if (!paragraphs) return null;
  const body = paragraphs.map((p) => p.trim()).filter(Boolean).join('\n\n');
  if (body === '') return null;
  return { ...common, body };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** 기록의 보낸 자료(input_masked — 서버가 가린 뒤 + template · center)와 지금 요청의 자료가 같은가(틀마다 핵심 칸만) */
function sameInput(request: AiRequest, input: unknown): boolean {
  const i = obj(input);
  const d = request.data as unknown as Record<string, unknown>;
  if (request.template === 'admission_info') {
    const a = request.data as AdmissionAiData;
    return (
      str(i.category) === a.category &&
      str(i.topic) === a.topic &&
      same(i.schools ?? [], a.schools) &&
      same((Array.isArray(i.schedules) ? i.schedules : []).map((s) => ({ label: str(obj(s).label), note: str(obj(s).note) })), a.schedules) &&
      same(i.points ?? [], a.points) &&
      str(i.reference) === a.reference
    );
  }
  if (request.template === 'event_notice') return str(i.kind) === str(d.kind) && same(i.topics ?? [], d.topics ?? []);
  const rowClasses = (Array.isArray(i.classes) ? i.classes : []).map((c) => ({ subject: str(obj(c).subject), desc: str(obj(c).desc) }));
  const reqClasses = (Array.isArray(d.classes) ? d.classes : []).map((c) => ({ subject: str(obj(c).subject), desc: str(obj(c).desc) }));
  return same(rowClasses, reqClasses);
}

/**
 * 기록 줄이 지금 요청과 같은 요청인가: 메모 · 고칠 점은 늘, 저장 전 글(post_id null)은 보낸 자료까지 맞댄다
 * (같은 사람이 3분 안에 다른 새 글 · 다른 탭에서 만든 결과를 잘못 불러오지 않게). 메모 · 고칠 점을 고쳐 다시 누르면 다른 요청이다.
 */
export function matchesRequest(row: Pick<AiRunRow, 'memo_masked' | 'again_reason' | 'input_masked'>, request: AiRequest): boolean {
  if ((row.memo_masked ?? '') !== request.memo) return false;
  if ((row.again_reason ?? '') !== (request.again_reason ?? '')) return false;
  if (request.post_id === null && !sameInput(request, row.input_masked)) return false;
  return true;
}

/**
 * 저장된 글의 남은 횟수: ai_limits.per_post_tries(못 읽으면 AI_TRIES) − 그 글의 write 기록 수(서버 ai_run_begin 과 같은 셈).
 * 저장 전 글(postId null)이나 기록 수를 못 읽으면 null(화면이 센 횟수를 쓴다).
 */
export async function readTriesLeft(supabase: SupabaseClient, postId: number | null): Promise<number | null> {
  if (postId === null) return null;
  try {
    const [lim, used] = await Promise.all([
      supabase.from('ai_limits').select('per_post_tries').eq('id', 1).maybeSingle(),
      supabase.from('ai_runs').select('id', { count: 'exact', head: true }).eq('post_id', postId).eq('purpose', 'write'),
    ]);
    if (used.error || typeof used.count !== 'number') return null;
    const per = (lim.data as { per_post_tries?: unknown } | null)?.per_post_tries;
    const perPost = !lim.error && typeof per === 'number' && Number.isInteger(per) && per >= 1 ? per : AI_TRIES;
    return Math.max(0, perPost - used.count);
  } catch {
    return null;
  }
}

export interface RecoverQuery {
  /** 부른 사람(ctx.admin.id) — 이 사람의 줄만 본다 */
  userId: string;
  /** 지금(또는 끊긴) 요청 — 틀 · 센터 · 글 번호로 줄을 고르고, 메모 · 고칠 점 · 자료로 맞댄다 */
  request: AiRequest;
  /** 이 화면이 이미 받은 기록 번호(ai.runIds) — 다시 보지 않는다 */
  seenRunIds: readonly (number | null)[];
  /** 화면 재검사(readResponse)에 쓰는 이름 후보 · 답 · 문맥 */
  names?: readonly string[];
  answers?: NameAnswers;
  opts?: AiCheckOptions;
  /** 지금 시각(시험용) */
  now?: number;
}

/** 최근 기록을 읽어 되찾을 수 있는지 가린다(읽기만 — 서버 함수를 부르지 않는다). 던지지 않는다. */
export async function checkRecentAiRun(supabase: SupabaseClient, q: RecoverQuery): Promise<RecoverFound> {
  const now = q.now ?? Date.now();
  const r = q.request;
  let rows: AiRunRow[];
  try {
    let query = supabase.from('ai_runs').select(COLS).eq('user_id', q.userId).eq('purpose', 'write').eq('template', r.template);
    query = r.center_id === null ? query.is('center_id', null) : query.eq('center_id', r.center_id);
    query = r.post_id === null ? query.is('post_id', null) : query.eq('post_id', r.post_id);
    const { data, error } = await query
      .gte('created_at', new Date(now - AI_RECOVER_LOOKBACK_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(AI_RECOVER_LIMIT);
    if (error || !Array.isArray(data)) return { status: 'error' };
    rows = data as unknown as AiRunRow[];
  } catch {
    return { status: 'error' };
  }
  const seen = new Set(q.seenRunIds.filter((x): x is number => typeof x === 'number'));
  const fresh = (row: AiRunRow) => {
    const t = Date.parse(row.created_at);
    return Number.isFinite(t) && t >= now - AI_RECOVER_WINDOW_MS;
  };
  // 가장 최근 후보 한 줄만 본다: 이미 받은 줄과 3분 지난 started(멈춘 줄)는 뺀다
  const row = rows.find((x) => typeof x.id === 'number' && !seen.has(x.id) && (x.outcome !== 'started' || fresh(x)));
  if (!row) return { status: 'none' };
  if (row.outcome === 'started') return { status: 'started', run_id: row.id, created_at: row.created_at };
  if (!matchesRequest(row, r)) return { status: 'none' };
  if (row.outcome === 'passed') {
    const tries = await readTriesLeft(supabase, r.post_id);
    const payload = outputMaskedToPayload(r.template, row, tries);
    if (!payload) return { status: 'none' };
    const result = readResponse(payload, 200, q.names ?? [], q.answers, q.opts);
    if (result.kind !== 'passed' && result.kind !== 'rejected') return { status: 'none' };
    return { status: 'passed', run_id: row.id, result, tries_left: tries };
  }
  if (row.outcome === 'rejected' || row.outcome === 'failed') {
    return { status: 'finished_other', outcome: row.outcome, run_id: row.id, tries_left: await readTriesLeft(supabase, r.post_id) };
  }
  return { status: 'none' };
}
