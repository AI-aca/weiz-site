/**
 * Edge Function: ai-extract (자료로 만들기 W-F, 계획서 Rw7Kp3Nx9Bq2Lt5.md 1-5 · 1-8 · 1-10). **미배포.**
 *
 * 관리자 "자료로 만들기" 화면(W-H)이 supabase.functions.invoke('ai-extract', { body }) 로 부른다(로그인한 사용자의 토큰이 Authorization 에 실림).
 * 이 파일은 Deno 진입점(환경 값 · 접속 만들기 · CORS)만. 흐름은 handler.ts, 나머지는 순수 모듈(시험: node --test supabase/functions/ai-extract/*.test.mjs).
 * ai-write/index.ts 와 같은 구조 · 같은 CORS · 같은 오류 모양이다.
 *
 * 접속 두 개
 *   - 부른 사람 접속(anon 키 + 사용자 토큰): auth.getUser · admins 자기 줄 · centers · posts · results 읽기. RLS 그대로.
 *   - 서버 접속(SUPABASE_SERVICE_ROLE_KEY): 기록 함수 ai_run_begin(p_purpose 'extract') · ai_run_finish 두 개만 부른다.
 *     글(posts)은 이 접속으로 읽거나 쓰지 않는다. 저장소(storage)는 어느 접속으로도 쓰지 않는다(원본 파일 보관 안 함).
 *
 * 환경 값(자동): SUPABASE_URL · SUPABASE_ANON_KEY · SUPABASE_SERVICE_ROLE_KEY
 * 비밀 값(직접 설정, 이름만 — config.ts): AI_EXTRACT_MODE · GEMINI_API_KEY · (선택) AI_EXTRACT_THINKING_LEVEL · AI_EXTRACT_FILES · ADMIN_ALLOWED_ORIGINS · (시험 때만) AI_TRIAL_SKIP_PRIMARY
 *
 * 배포(이 PR 에서는 하지 않는다 — 원장님 승인 뒤): supabase functions deploy ai-extract --project-ref <ref> --use-api
 *   (verify_jwt 는 켠 채로 둔다. 함수 안에서도 토큰 · 관리자 · 센터를 다시 확인한다.)
 *   요청 본문 크기 한도(파일 10MB → base64 약 13.4MB)는 Supabase 쪽 한도 미확인(계획서 4절 미확인 3) — 배포 전 확인.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { bodyTooLarge } from './config.ts';
import { bodyTooLargeResult, envMissingResult, handle, internalResult, type Deps } from './handler.ts';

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

  // 큰 본문은 읽기(req.json()) 전에 거절한다(파일 10MB 의 base64 + 여유 = 15MB)
  if (bodyTooLarge(req.headers.get('Content-Length'))) {
    const r = bodyTooLargeResult();
    return json(r.status, r.body);
  }

  if (!SUPABASE_URL || !ANON_KEY || !SERVER_KEY) {
    console.error('ai-extract: env_missing');
    const r = envMissingResult();
    return json(r.status, r.body);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const user = createClient(SUPABASE_URL, ANON_KEY, { ...NO_SESSION, global: { headers: { Authorization: authHeader } } });
  const server = createClient(SUPABASE_URL, SERVER_KEY, NO_SESSION);

  const env = {
    AI_EXTRACT_MODE: Deno.env.get('AI_EXTRACT_MODE'),
    GEMINI_API_KEY: Deno.env.get('GEMINI_API_KEY'),
    AI_EXTRACT_THINKING_LEVEL: Deno.env.get('AI_EXTRACT_THINKING_LEVEL'),
    AI_EXTRACT_FILES: Deno.env.get('AI_EXTRACT_FILES'),
    AI_TRIAL_SKIP_PRIMARY: Deno.env.get('AI_TRIAL_SKIP_PRIMARY'),
  };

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
      // 더 맡은 센터(묶음 MC admin_centers, 자기 줄만 읽힘). 묶음이 없는 DB(표 없음 — PGRST205 · 42P01)는 빈 목록, 그 밖의 오류는 던진다
      const extra = await user.from('admin_centers').select('center_id').eq('admin_id', id);
      if (extra.error && extra.error.code !== 'PGRST205' && extra.error.code !== '42P01') throw new Error('db');
      return { ...row, extra_center_ids: extra.error ? [] : ((extra.data ?? []) as { center_id: string }[]).map((r) => r.center_id) };
    },
    async centerName(centerId) {
      const row = must(await user.from('centers').select('name').eq('id', centerId).maybeSingle()) as { name?: unknown } | null;
      return row && typeof row.name === 'string' ? row.name : null;
    },
    async centerNames() {
      const rows = must(await user.from('centers').select('name').limit(50)) as { name?: unknown }[] | null;
      return (rows ?? []).map((r) => (typeof r.name === 'string' ? r.name.trim() : '')).filter(Boolean);
    },
    async post(postId) {
      return must(await user.from('posts').select('center_id,template').eq('id', postId).maybeSingle()) as {
        center_id: string | null;
        template: string | null;
      } | null;
    },
    async schoolNames() {
      const rows = must(await user.from('results').select('school').not('school', 'is', null).limit(2000)) as { school?: unknown }[] | null;
      return [...new Set((rows ?? []).map((r) => (typeof r.school === 'string' ? r.school.trim() : '')).filter((s) => s.length >= 2))];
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
    log: (code) => console.error(`ai-extract: ${code}`),
  };

  try {
    const result = await handle(req.method, authHeader, () => req.json(), deps);
    return json(result.status, result.body);
  } catch {
    console.error('ai-extract: internal');
    const r = internalResult();
    return json(r.status, r.body);
  }
});
