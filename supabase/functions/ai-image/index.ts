/**
 * Edge Function: ai-image (자료로 만들기 W-J — AI 대표 이미지, wij-prep.md 2장). **미배포.**
 *
 * 관리자 글 만들기 화면(src/lib/admin/screens/write.ts — 원장님에게만 보이는 [AI 대표 이미지 만들기])이
 * supabase.functions.invoke('ai-image', { body }) 로 부른다(로그인한 사용자의 토큰이 Authorization 에 실림).
 * 이 파일은 Deno 진입점(환경 값 · 접속 만들기 · CORS)만. 흐름은 handler.ts, 나머지는 순수 모듈(시험: node --test supabase/functions/ai-image/*.test.mjs).
 * ai-extract/index.ts 와 같은 구조 · 같은 CORS · 같은 오류 모양이다.
 *
 * 접속 두 개
 *   - 부른 사람 접속(anon 키 + 사용자 토큰): auth.getUser · admins 자기 줄 · centers · posts 읽기. RLS 그대로.
 *   - 서버 접속(SUPABASE_SERVICE_ROLE_KEY): 기록 함수 ai_run_begin(p_purpose 'image') · ai_run_finish, 그리고
 *     글 1건당 횟수를 세는 ai_runs 건수 읽기(post_id · purpose image, head 만 — 줄 내용은 읽지 않음).
 *     글(posts)은 이 접속으로 읽거나 쓰지 않는다. 저장소(storage)는 어느 접속으로도 쓰지 않는다(그림은 응답으로만).
 *
 * 환경 값(자동): SUPABASE_URL · SUPABASE_ANON_KEY · SUPABASE_SERVICE_ROLE_KEY
 * 비밀 값(직접 설정, 이름만 — config.ts): AI_IMAGE_MODE(off · fake · live) · GEMINI_API_KEY · (선택) ADMIN_ALLOWED_ORIGINS · (시험 때만) AI_TRIAL_SKIP_PRIMARY
 *
 * 배포(이 PR 에서는 하지 않는다 — 원장님 승인 뒤): supabase functions deploy ai-image --project-ref <ref> --use-api
 *   (verify_jwt 는 켠 채로 둔다. 함수 안에서도 토큰 · 원장님인지를 다시 확인한다.)
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { bodyTooLarge, PURPOSE } from './config.ts';
import { bodyTooLargeResult, handle, type Deps } from './handler.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVER_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ALLOWED_ORIGINS = (Deno.env.get('ADMIN_ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };

function corsHeaders(origin: string | null): Record<string, string> {
  let allow = '*';
  if (ALLOWED_ORIGINS.length > 0) allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'));
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  if (bodyTooLarge(req.headers.get('Content-Length'))) {
    const r = bodyTooLargeResult();
    return json(r.status, r.body);
  }

  if (!SUPABASE_URL || !ANON_KEY || !SERVER_KEY) {
    console.error('ai-image: env_missing');
    return json(200, { ok: false, reason: 'error', code: 'env_missing', message: '그림을 만들지 못했습니다. 기본 이미지를 쓰세요.', run_id: null, tries_left: null });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const user = createClient(SUPABASE_URL, ANON_KEY, { ...NO_SESSION, global: { headers: { Authorization: authHeader } } });
  const server = createClient(SUPABASE_URL, SERVER_KEY, NO_SESSION);

  const env = { AI_IMAGE_MODE: Deno.env.get('AI_IMAGE_MODE'), GEMINI_API_KEY: Deno.env.get('GEMINI_API_KEY'), AI_TRIAL_SKIP_PRIMARY: Deno.env.get('AI_TRIAL_SKIP_PRIMARY') };

  // 읽기 오류는 던져서 handler 가 'db_read' 로 나눈다(오류 글은 쓰지 않음)
  const must = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw new Error('db');
    return r.data;
  };

  const deps: Deps = {
    env,
    async userId() {
      const { data, error } = await user.auth.getUser();
      return error || !data.user ? null : data.user.id;
    },
    async admin(id) {
      const row = must(await user.from('admins').select('role,center_id,is_active').eq('id', id).maybeSingle()) as { role: string; center_id: string | null; is_active: boolean } | null;
      if (!row || row.role !== 'manager') return row;
      // 더 맡은 센터(묶음 MC admin_centers, 자기 줄만 읽힘 — ai-write/index.ts 와 같음). 표가 없는 DB(PGRST205 · 42P01)는 빈 목록, 그 밖의 오류는 던진다
      const extra = await user.from('admin_centers').select('center_id').eq('admin_id', id);
      if (extra.error && extra.error.code !== 'PGRST205' && extra.error.code !== '42P01') throw new Error('db');
      return { ...row, extra_center_ids: extra.error ? [] : ((extra.data ?? []) as { center_id: string }[]).map((r) => r.center_id) };
    },
    async centerName(centerId) {
      const row = must(await user.from('centers').select('name').eq('id', centerId).maybeSingle()) as { name?: unknown } | null;
      return row && typeof row.name === 'string' ? row.name : null;
    },
    async post(postId) {
      return must(await user.from('posts').select('center_id').eq('id', postId).maybeSingle()) as { center_id: string | null } | null;
    },
    async postImageRuns(postId) {
      const { count, error } = await server.from('ai_runs').select('id', { count: 'exact', head: true }).eq('post_id', postId).eq('purpose', PURPOSE);
      if (error || typeof count !== 'number') throw new Error('db');
      return count;
    },
    async begin(args) {
      const { data, error } = await server.rpc('ai_run_begin', args);
      const row = (Array.isArray(data) ? data[0] : data) as { run_id: number; tries_left: number | null } | null;
      return { data: row ?? null, error: error ? { code: error.code, message: error.message } : null };
    },
    async finish(args) {
      const { error } = await server.rpc('ai_run_finish', args);
      return { error: error ? { code: error.code, message: error.message } : null };
    },
    fetch: (url, init) => fetch(url, init),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    log: (code) => console.error(`ai-image: ${code}`),
  };

  try {
    const result = await handle(req.method, authHeader, () => req.json(), deps);
    return json(result.status, result.body);
  } catch {
    console.error('ai-image: internal');
    return json(200, { ok: false, reason: 'error', code: 'internal', message: '그림을 만들지 못했습니다. 다시 누르거나 기본 이미지를 쓰세요.', run_id: null, tries_left: null });
  }
});
