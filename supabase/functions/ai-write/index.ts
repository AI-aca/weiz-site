/**
 * Edge Function: ai-write (글 자동화 7단계 W3, 계획서 Ai7Nq4Wd9Kx2Lm6.md 1-B · docs/07 "AI 글쓰기 서버 함수"). **미배포.**
 *
 * 관리자 글쓰기 화면이 supabase.functions.invoke('ai-write', { body }) 로 부른다(로그인한 사용자의 토큰이 Authorization 에 실림).
 * 이 파일은 Deno 진입점(환경 값 · 접속 만들기 · CORS)만. 흐름은 handler.ts, 나머지는 순수 모듈(시험: node --test supabase/functions/ai-write/*.test.mjs).
 *
 * 수업 살펴보기(class_look)는 저장된 글의 가림 기록(template_data.photo_checks)을 읽고, 관문을 통과한 사진만 저장소(media 버킷)에서 부른 사람 접속으로 읽는다(look-photos.ts).
 *
 * 접속 두 개
 *   - 부른 사람 접속(옛 anon 키 + 사용자 토큰): auth.getUser · admins 자기 줄 · centers · posts · results 읽기. RLS 그대로.
 *   - 서버 접속(SUPABASE_SERVICE_ROLE_KEY): 기록 함수 ai_run_begin · ai_run_finish 두 개만 부른다(실행 권한이 이 역할에만 있음).
 *     글(posts)은 이 접속으로 읽거나 쓰지 않는다. 키 값은 Supabase 가 함수 환경에 넣어 주는 것이고 저장소 · 화면에 없다.
 *
 * 환경 값(자동): SUPABASE_URL · SUPABASE_ANON_KEY · SUPABASE_SERVICE_ROLE_KEY
 * 비밀 값(직접 설정, 이름만 — config.ts): AI_WRITE_MODE · GEMINI_API_KEY · (선택) AI_WRITE_TEMPLATES · AI_WRITE_THINKING_LEVEL · ADMIN_ALLOWED_ORIGINS · (시험 때만) AI_TRIAL_SKIP_PRIMARY
 *
 * 배포(승인 지점 A3 — 이 PR 에서는 하지 않는다): supabase functions deploy ai-write --project-ref <ref> --use-api
 *   (verify_jwt 는 켠 채로 둔다. 함수 안에서도 토큰 · 관리자 · 센터를 다시 확인한다.)
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { handle, type Deps } from './handler.ts';
import { mediaBase } from './look-photos.ts';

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

  if (!SUPABASE_URL || !ANON_KEY || !SERVER_KEY) {
    console.error('ai-write: env_missing');
    return json(200, { ok: false, reason: 'error', code: 'env_missing', message: '문장을 만들지 못했습니다. 직접 써 주세요.', run_id: null, tries_left: null, masked: null });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const user = createClient(SUPABASE_URL, ANON_KEY, { ...NO_SESSION, global: { headers: { Authorization: authHeader } } });
  const server = createClient(SUPABASE_URL, SERVER_KEY, NO_SESSION);

  const env = {
    AI_WRITE_MODE: Deno.env.get('AI_WRITE_MODE'),
    GEMINI_API_KEY: Deno.env.get('GEMINI_API_KEY'),
    AI_WRITE_TEMPLATES: Deno.env.get('AI_WRITE_TEMPLATES'),
    AI_WRITE_THINKING_LEVEL: Deno.env.get('AI_WRITE_THINKING_LEVEL'),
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
    async post(postId) {
      // photo_checks: 수업 살펴보기 사진 관문(가림 기록). 틀 자료 전체가 아니라 그 열쇠만 읽는다. category: 센터 이모저모(틀 없는 글) 확인
      return must(await user.from('posts').select('center_id,template,category,photo_checks:template_data->photo_checks').eq('id', postId).maybeSingle()) as {
        center_id: string | null;
        template: string | null;
        category?: string | null;
        photo_checks?: unknown;
      } | null;
    },
    mediaBase: mediaBase(SUPABASE_URL),
    async photo(path) {
      // 관문(look-photos.ts photoGate)을 통과한 버킷 안 경로만 온다. 주소로 fetch 하지 않고 저장소 읽기(부른 사람 접속 — RLS can_manage)로 읽는다
      const { data, error } = await user.storage.from('media').download(path);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },
    async askedBefore(postId) {
      // 이 글의 앞선 class_look · study_note · center_misc 기록에 물음 응답이 있었는가(응답 asked_before 알림만 — 물음 여부는 바꾸지 않음, 2026-12-16. 서버 접속 — ai_runs select 는 service_role 에 허용됨)
      const { data, error } = await server
        .from('ai_runs')
        .select('id')
        .eq('post_id', postId)
        .in('template', ['class_look', 'study_note', 'center_misc'])
        .eq('output_masked->>kind', 'questions')
        .limit(1);
      if (error) throw new Error('db');
      return Array.isArray(data) && data.length > 0;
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
    log: (code) => console.error(`ai-write: ${code}`),
  };

  try {
    const result = await handle(req.method, authHeader, () => req.json(), deps);
    return json(result.status, result.body);
  } catch {
    console.error('ai-write: internal');
    return json(200, { ok: false, reason: 'error', code: 'internal', message: '문장을 만들지 못했습니다. 다시 누르거나 직접 써 주세요.', run_id: null, tries_left: null, masked: null });
  }
});
