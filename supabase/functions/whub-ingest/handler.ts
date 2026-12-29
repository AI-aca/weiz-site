/**
 * whub-ingest 요청 흐름(설계 design-prep.md 2.2). 순수 모듈 — DB · 저장소 · 시각은 Deps 로 받는다(시험 handler.test.mjs 가 가짜를 넣음).
 *
 * 순서(앞 단계에서 막히면 뒤 단계는 하지 않는다)
 *   1. POST 가 아니면 405
 *   2. WHUB_INGEST_MODE 가 live 가 아니거나 공유 비밀 값이 없으면 503(DB · 저장소에 닿지 않음)
 *   3. Content-Length 또는 읽은 바이트가 15MB 를 넘으면 413
 *   4. 서명(x-whub-timestamp · x-whub-signature) 검증 실패 401
 *   5. UTF-8 · JSON · 요청 모양 검사 실패 400(이미지 10MB 초과는 413) — { ok: false, error, field? }(field 는 걸린 칸 자리, 값 없음)
 *   6. 글을 만들어 글자 안전장치 — 막음이 있으면 422 { ok: false, error: 'guard_blocked', field, rule, blocks }(첫 걸림 + 모두, 칸 · 규칙 이름만)
 *   7. 멱등 선점: whub_ingest_logs 에 processing 줄을 넣는다. 같은 키가 이미 있으면
 *        succeeded + 같은 내용 → 200 { idempotent: true, post_id }(새 글 없음)
 *        succeeded + 다른 내용 → 409 idempotency_payload_mismatch
 *        processing          → 409 ingest_in_progress
 *        failed · rejected    → 409 idempotency_key_failed(새 키로 다시 보낸다 — 기록은 고치지 않음)
 *   7-1. 유형 A: 합니다체가 아닌 문장이 있으면 말투 다듬기(polish.ts — 스위치 기본 꺼짐). 실패해도 받은 글 그대로 이어 간다.
 *        기록을 선점한 뒤에 한다 — 같은 키를 다시 보내도 AI 를 또 부르지 않게
 *   8. 유형 B: 이미지를 media/{center_id}/exams/{sha256}.{ext} 에 올린다. 실패 → 기록 failed, 502
 *      (유형 C 명단은 그림이 없어 이 단계를 건너뛴다 — 명단은 본문에 접는 명단으로 들어간다, render.ts)
 *   9. posts 에 pending 글을 넣는다(requested_at 을 직접 적음 — service_role 은 posts_guard 트리거가 건너뜀). 실패 → 기록 failed, 500
 *  10. 기록 succeeded(post_id · storage_path · guard_summary · 201) → 201
 * 400 · 401 · 422 는 기록 표에 남기지 않는다(키를 차지하지 않게 — 고친 요청을 같은 키로 다시 보낼 수 있다). 함수 기록(log)에는 코드만.
 */
import { BODY_MAX_BYTES, bodyTooLarge, KIND_CATEGORY, readConfig, STORAGE_BUCKET, storagePath, type IngestEnv } from './config.ts';
import { sha256Hex, verifyHmac } from './auth.ts';
import { parseRequest, type IngestRequest } from './request.ts';
import { renderPost } from './render.ts';
import { checkIngestText, type GuardSummary } from './guard.ts';
import { polishAnalysis, type PolishDeps } from './polish.ts';

export interface HeaderGetter {
  get(name: string): string | null;
}

export interface LogRow {
  status: 'processing' | 'succeeded' | 'rejected' | 'failed';
  payload_sha256: string;
  post_id: number | null;
}

export interface LogStart {
  idempotency_key: string;
  kind: string;
  center_id: string;
  payload_sha256: string;
}

export interface LogFinish {
  status: 'succeeded' | 'failed';
  post_id?: number | null;
  storage_path?: string | null;
  guard_summary?: GuardSummary | null;
  http_status: number;
  error_code?: string | null;
  finished_at: string;
}

export interface PostRow {
  type: 'story';
  center_id: string;
  category: string;
  title: string;
  summary: string;
  body: string;
  cover_url: null;
  images: { url: string; alt: string }[];
  attachments: [];
  pinned: false;
  status: 'pending';
  consent_confirmed: boolean;
  requested_at: string;
  requested_by: null;
  author_id: null;
  template: null;
  template_data: null;
}

/** 오류 꼴: code 는 Postgres 오류 코드(23505 등) */
export interface DbError {
  code?: string;
}

export interface Deps {
  env: IngestEnv;
  /** 지금 시각(밀리초) */
  now(): number;
  /** 센터 이름(말투 검사용). 실패하면 빈 목록 */
  centerNames(): Promise<string[]>;
  /** 기록 선점(insert). 같은 키면 error.code '23505' */
  logStart(row: LogStart): Promise<{ id: number | null; error: DbError | null }>;
  /** 같은 키의 기록 */
  logFind(key: string): Promise<LogRow | null>;
  /** 기록 마무리(update) */
  logFinish(id: number, patch: LogFinish): Promise<{ error: DbError | null }>;
  /** 저장소 올리기(버킷 · 경로 · 바이트 · 형식). upsert */
  upload(bucket: string, path: string, bytes: Uint8Array, contentType: string): Promise<{ error: DbError | null }>;
  /** 저장소 공개 주소 */
  publicUrl(bucket: string, path: string): string;
  /** 글 넣기 → 새 글 번호 */
  insertPost(row: PostRow): Promise<{ id: number | null; error: DbError | null }>;
  /** 말투 다듬기에 쓰는 AI 접속(polish.ts). 없으면 다듬지 않는다 */
  polish?: PolishDeps;
  /** 함수 기록(코드만 — 글자 · 비밀 값을 넣지 않는다) */
  log(code: string): void;
  /**
   * 활동 로그 한 줄(Item 155 — supabase/audit-logs.sql audit_log_write, 시스템 기록). 없으면 적지 않는다.
   * 실패해도 받은 글 · 응답은 그대로(기록 실패는 log 에 코드만).
   */
  audit?(entry: IngestAudit): Promise<DbError | null>;
}

/** W-HUB 수신 활동 로그(category system · action whub.ingest). 글자는 종류 · 결과 · 글 번호만(받은 본문 · 이름 없음) */
export interface IngestAudit {
  log_id: number;
  center_id: string;
  summary: string;
  meta: { kind: string; status: 'succeeded' | 'failed'; post_id: number | null; error_code: string | null };
}

const KIND_TEXT: Record<string, string> = { exam_analysis: '내신 분석', exam_honors: '내신 우수자 이미지', exam_honors_list: '내신 우수자 명단' };

/** 수신 한 건의 활동 로그 줄(순수 함수 — 시험 handler.test.mjs) */
export function ingestAudit(logId: number, kind: string, centerId: string, status: 'succeeded' | 'failed', postId: number | null, errorCode: string | null): IngestAudit {
  const what = KIND_TEXT[kind] ?? kind;
  return {
    log_id: logId,
    center_id: centerId,
    summary: status === 'succeeded' ? `W-HUB ${what} 받음 → 확인 대기 글 ${postId}번` : `W-HUB ${what} 받기 실패(${errorCode ?? '알 수 없음'})`,
    meta: { kind, status, post_id: postId, error_code: errorCode },
  };
}

async function audit(deps: Deps, entry: IngestAudit): Promise<void> {
  if (!deps.audit) return;
  try {
    const error = await deps.audit(entry);
    if (error) deps.log(`audit_failed:${error.code ?? ''}`);
  } catch {
    deps.log('audit_failed');
  }
}

export interface Result {
  status: number;
  body: Record<string, unknown>;
}

const fail = (status: number, error: string, extra: Record<string, unknown> = {}): Result => ({ status, body: { ok: false, error, ...extra } });

/** 키 순서를 맞춘 JSON(같은 내용이면 같은 글자 — 멱등 비교용 해시의 재료) */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** 본문 읽기 전에 큰 본문 거절(index.ts 가 Content-Length 로 먼저 부른다) */
export const bodyTooLargeResult = (): Result => fail(413, 'body_too_large');

export async function handle(method: string, headers: HeaderGetter, readRawBody: () => Promise<Uint8Array>, deps: Deps): Promise<Result> {
  // 1. 메서드
  if (method !== 'POST') return fail(405, 'method_not_allowed');

  // 2. 스위치 · 비밀 값
  const config = readConfig(deps.env);
  if (config.mode !== 'live' || !config.hasSecret) return fail(503, 'ingest_disabled');

  // 3. 크기
  if (bodyTooLarge(headers.get('content-length'))) return bodyTooLargeResult();
  let raw: Uint8Array;
  try {
    raw = await readRawBody();
  } catch {
    return fail(400, 'bad_body');
  }
  if (raw.byteLength > BODY_MAX_BYTES) return bodyTooLargeResult();

  // 4. 서명
  const auth = await verifyHmac({
    rawBody: raw,
    timestamp: headers.get('x-whub-timestamp'),
    signature: headers.get('x-whub-signature'),
    secret: deps.env.WHUB_INGEST_SECRET ?? '',
    nowSec: Math.floor(deps.now() / 1000),
  });
  if (!auth.ok) {
    deps.log(`unauthorized:${auth.code}`);
    return fail(401, 'unauthorized', { code: auth.code });
  }

  // 5. 모양
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    return fail(400, 'bad_json');
  }
  const headerKey = headers.get('idempotency-key') ?? headers.get('x-whub-idempotency-key');
  const parsed = parseRequest(json, headerKey);
  // 걸린 칸 자리(field — 맨 위 칸 이름, 명단은 groups[i].rows[j].칸)를 함께 돌려준다(값은 싣지 않는다)
  if (!parsed.ok) return fail(parsed.status, parsed.code, parsed.field === undefined ? {} : { field: parsed.field });
  let req: IngestRequest = parsed.value;

  // 6. 글자 안전장치(이미지 주소는 아직 없다 — 글자 칸은 주소와 무관)
  let centerNames: string[] = [];
  try {
    centerNames = await deps.centerNames();
  } catch {
    deps.log('center_names_failed');
  }
  const guard = checkIngestText(req, renderPost(req, ''), centerNames);
  if (guard.blocks.length > 0) {
    deps.log(`guard_blocked:${guard.blocks.map((b) => b.rule).join(',')}`);
    // 400 과 같은 꼴로 첫 걸림의 칸 자리 · 규칙을 맨 위에 두고, 걸린 것 모두는 blocks 에(칸 · 규칙 이름만)
    return fail(422, 'guard_blocked', { field: guard.blocks[0].field, rule: guard.blocks[0].rule, blocks: guard.blocks });
  }

  // 7. 멱등 선점
  const payloadHash = await sha256Hex(stableJson(json));
  const start = await deps.logStart({ idempotency_key: req.idempotency_key, kind: req.kind, center_id: req.center_id, payload_sha256: payloadHash });
  if (start.error || start.id === null) {
    if (start.error?.code !== '23505') {
      deps.log(`log_start_failed:${start.error?.code ?? 'no_id'}`);
      return fail(500, 'log_failed');
    }
    const prev = await deps.logFind(req.idempotency_key);
    if (prev?.status === 'succeeded') {
      if (prev.payload_sha256 === payloadHash) return { status: 200, body: { ok: true, idempotent: true, post_id: prev.post_id, status: 'pending' } };
      return fail(409, 'idempotency_payload_mismatch');
    }
    if (!prev || prev.status === 'processing') return fail(409, 'ingest_in_progress');
    return fail(409, 'idempotency_key_failed');
  }
  const logId = start.id;
  let summary: GuardSummary = guard.summary;
  const finishFailed = async (http: number, code: string) => {
    const r = await deps.logFinish(logId, { status: 'failed', http_status: http, error_code: code, guard_summary: summary, finished_at: new Date(deps.now()).toISOString() });
    if (r.error) deps.log(`log_finish_failed:${r.error.code ?? ''}`);
    deps.log(code);
    await audit(deps, ingestAudit(logId, req.kind, req.center_id, 'failed', null, code));
    return fail(http, code);
  };

  // 7-1. 말투 다듬기(유형 A). 던지지 않고, 다듬지 못하면 받은 요청을 그대로 돌려준다
  if (req.kind === 'exam_analysis') {
    const p = await polishAnalysis({ req, env: deps.env, deps: deps.polish, centerNames, now: deps.now, log: deps.log });
    req = p.req;
    summary = { ...(p.summary ?? summary), ...(p.note ? { polish: p.note } : {}) };
  }

  // 8. 이미지 올리기(유형 B)
  let imageUrl = '';
  let path: string | null = null;
  if (req.kind === 'exam_honors') {
    const hash = await sha256Hex(req.image.bytes);
    path = storagePath(req.center_id, hash, req.image.ext);
    let up: { error: DbError | null };
    try {
      up = await deps.upload(STORAGE_BUCKET, path, req.image.bytes, req.image.mime);
    } catch {
      up = { error: { code: 'throw' } };
    }
    if (up.error) return finishFailed(502, 'storage_upload_failed');
    imageUrl = deps.publicUrl(STORAGE_BUCKET, path);
  }

  // 9. 글 넣기
  const post = renderPost(req, imageUrl);
  const nowIso = new Date(deps.now()).toISOString();
  const row: PostRow = {
    type: 'story',
    center_id: req.center_id,
    category: KIND_CATEGORY[req.kind],
    title: post.title,
    summary: post.summary,
    body: post.body,
    cover_url: null,
    images: post.images,
    attachments: [],
    pinned: false,
    status: 'pending',
    // 우수자(유형 B 그림 · 유형 C 명단)는 W-HUB 가 동의 확인을 보내야만 받는다(request.ts consent_required)
    consent_confirmed: req.kind !== 'exam_analysis',
    requested_at: nowIso,
    requested_by: null,
    author_id: null,
    template: null,
    template_data: null,
  };
  let ins: { id: number | null; error: DbError | null };
  try {
    ins = await deps.insertPost(row);
  } catch {
    ins = { id: null, error: { code: 'throw' } };
  }
  if (ins.error || ins.id === null) return finishFailed(500, 'post_insert_failed');

  // 10. 기록 마무리
  const done = await deps.logFinish(logId, {
    status: 'succeeded',
    post_id: ins.id,
    storage_path: path,
    guard_summary: summary,
    http_status: 201,
    finished_at: new Date(deps.now()).toISOString(),
  });
  // 글은 이미 들어갔다 — 기록 마무리 실패는 함수 기록에만 남기고 201 을 돌려준다(다시 보내면 processing 으로 409)
  if (done.error) deps.log(`log_finish_failed:${done.error.code ?? ''}`);
  await audit(deps, ingestAudit(logId, req.kind, req.center_id, 'succeeded', ins.id, null));
  return {
    status: 201,
    body: {
      ok: true,
      idempotent: false,
      post_id: ins.id,
      status: 'pending',
      warnings: { name_suspect_count: summary.name_suspect_count, tone_warn_count: summary.tone_warn_count },
    },
  };
}
