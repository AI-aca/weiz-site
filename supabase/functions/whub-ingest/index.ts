/**
 * Edge Function: whub-ingest (항목 100 W-HUB 내신 분석 · 우수자 이미지 수신, 설계 design-prep.md). **미배포.**
 *
 * W-HUB 서버가 서버 간 요청으로 부른다(브라우저가 부르지 않으므로 CORS 를 열지 않는다). 받은 글은 모두 pending(원장님 확인 대기)으로
 * posts 에 넣고, 원장님이 /admin/review/ 에서 보고 공개한다. 이 파일은 Deno 진입점(환경 값 · 접속 · Deps 묶기)만.
 * 흐름은 handler.ts, 나머지는 순수 모듈(시험: node --test supabase/functions/whub-ingest/*.test.mjs).
 *
 * 접속: 서버 접속 하나(SUPABASE_SERVICE_ROLE_KEY) — whub_ingest_logs(select · insert · update) · posts(insert) · centers(name 읽기) ·
 *       저장소 media/{center_id}/exams/ 올리기 · rpc ai_run_begin · ai_run_finish(말투 다듬기 기록) · rpc audit_log_write(활동 로그, Item 155 — 실패해도 받은 글은 그대로). 키 값은 기록 · 응답에 넣지 않는다.
 * 환경 값(자동): SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY
 * 비밀 값(직접 설정, 이름만 — config.ts): WHUB_INGEST_MODE(기본 off) · WHUB_INGEST_SECRET ·
 *   (말투 다듬기) WHUB_POLISH_MODE(기본 off) · WHUB_POLISH_USER_ID · GEMINI_API_KEY
 *
 * 배포(이 PR 에서는 하지 않는다 — 원장님 승인 뒤, 설계 5.1): supabase functions deploy whub-ingest --no-verify-jwt --project-ref <ref>
 *   JWT 검사를 끄는 이유: W-HUB 는 Supabase 로그인 토큰이 없다. 대신 함수 안에서 HMAC 서명 · 시각을 확인한다(rebuild-site 와 같은 방식).
 *   먼저 supabase/whub-ingest.sql 을 적용해야 한다. 배포 직후에도 WHUB_INGEST_MODE 가 off 이면 모든 요청이 503 이다.
 * 타입: Deno 전역은 supabase/functions/invite-admin/deno-env.d.ts 의 선언을 같이 쓴다(저장소 타입 검사용).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { bodyTooLarge } from './config.ts';
import { bodyTooLargeResult, handle, type Deps } from './handler.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVER_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

const dbError = (e: { code?: string } | null) => (e ? { code: e.code } : null);

Deno.serve(async (req: Request) => {
  // 큰 본문은 읽기 전에 거절한다(이미지 10MB 의 base64 + 여유 = 15MB)
  if (req.method === 'POST' && bodyTooLarge(req.headers.get('Content-Length'))) {
    const r = bodyTooLargeResult();
    return json(r.status, r.body);
  }
  if (!SUPABASE_URL || !SERVER_KEY) {
    if (req.method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });
    console.error('whub-ingest: env_missing');
    return json(503, { ok: false, error: 'ingest_disabled' });
  }

  const server = createClient(SUPABASE_URL, SERVER_KEY, NO_SESSION);

  const deps: Deps = {
    env: {
      WHUB_INGEST_MODE: Deno.env.get('WHUB_INGEST_MODE'),
      WHUB_INGEST_SECRET: Deno.env.get('WHUB_INGEST_SECRET'),
      WHUB_POLISH_MODE: Deno.env.get('WHUB_POLISH_MODE'),
      WHUB_POLISH_USER_ID: Deno.env.get('WHUB_POLISH_USER_ID'),
      GEMINI_API_KEY: Deno.env.get('GEMINI_API_KEY'),
      AI_TRIAL_SKIP_PRIMARY: Deno.env.get('AI_TRIAL_SKIP_PRIMARY'),
    },
    now: () => Date.now(),
    async centerNames() {
      const { data, error } = await server.from('centers').select('name').limit(50);
      if (error) return [];
      return ((data ?? []) as { name?: unknown }[]).map((r) => (typeof r.name === 'string' ? r.name.trim() : '')).filter(Boolean);
    },
    async logStart(row) {
      const { data, error } = await server.from('whub_ingest_logs').insert(row).select('id').single();
      const id = (data as { id?: unknown } | null)?.id;
      return { id: typeof id === 'number' ? id : null, error: dbError(error) };
    },
    async logFind(key) {
      const { data, error } = await server
        .from('whub_ingest_logs')
        .select('status,payload_sha256,post_id')
        .eq('idempotency_key', key)
        .maybeSingle();
      if (error || !data) return null;
      return data as Awaited<ReturnType<Deps['logFind']>>;
    },
    async logFinish(id, patch) {
      const { error } = await server.from('whub_ingest_logs').update(patch).eq('id', id);
      return { error: dbError(error) };
    },
    async upload(bucket, path, bytes, contentType) {
      const { error } = await server.storage.from(bucket).upload(path, bytes, { contentType, upsert: true });
      return { error: error ? { code: 'storage' } : null };
    },
    publicUrl(bucket, path) {
      return server.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    },
    async insertPost(row) {
      const { data, error } = await server.from('posts').insert(row).select('id').single();
      const id = (data as { id?: unknown } | null)?.id;
      return { id: typeof id === 'number' ? id : null, error: dbError(error) };
    },
    polish: {
      async begin(args) {
        const { data, error } = await server.rpc('ai_run_begin', args);
        const row = (Array.isArray(data) ? data[0] : data) as { run_id: number } | null;
        return { data: row ?? null, error: error ? { code: error.code, message: error.message } : null };
      },
      async finish(args) {
        const { error } = await server.rpc('ai_run_finish', args);
        return { error: error ? { code: error.code, message: error.message } : null };
      },
      fetch: (url, init) => fetch(url, init),
    },
    log: (code) => console.error(`whub-ingest: ${code}`),
    async audit(entry) {
      // 활동 로그(supabase/audit-logs.sql — 묶음 AL 적용 전 DB 면 함수가 없어 PGRST202, 받은 글은 그대로)
      const { error } = await server.rpc('audit_log_write', {
        p_actor_id: null,
        p_category: 'system',
        p_action: 'whub.ingest',
        p_target_type: 'whub_ingest_logs',
        p_target_id: String(entry.log_id),
        p_center_id: entry.center_id,
        p_summary: entry.summary,
        p_meta: entry.meta,
        p_actor_role: 'system',
        p_actor_name: '시스템(W-HUB)',
      });
      return dbError(error);
    },
  };

  try {
    const result = await handle(req.method, req.headers, async () => new Uint8Array(await req.arrayBuffer()), deps);
    return json(result.status, result.body);
  } catch {
    console.error('whub-ingest: internal');
    return json(500, { ok: false, error: 'internal' });
  }
});
