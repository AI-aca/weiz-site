/**
 * Edge Function: invite-admin (T4, docs/08 "관리자 계정") — Item 149 Google 권한 승인(사전 등록 + 요청 승인).
 *
 * 이 파일은 Deno 진입점(환경 값 · CORS · JSON 읽기 · 접속을 Deps 로 묶기)만 둔다. 흐름 · 권한 · 보호 규칙은 모두 handler.ts
 * (시험: node --test supabase/functions/invite-admin/*.test.mjs). 요청 · 응답 모양은 handler.ts 머리말.
 *   - 로그인한 Google 계정 누구나: claim(첫 로그인 자동 편입 · 상태 확인) · request_access(권한 요청)
 *   - 총괄 관리자(owner + is_active)만: list · pre_approve · cancel_pre_approve · approve_request · reject_request · update · disable · enable
 * 메일 초대(inviteUserByEmail)와 비밀번호 재설정 주소(ADMIN_RESET_URL)는 없앴다(Google 로그인만).
 *
 * 접속: 서버 접속 하나(SUPABASE_SERVICE_ROLE_KEY — Supabase 가 함수 환경변수로 자동으로 넣는다. 저장소 · 화면에는 없다).
 *   Auth: getUser(토큰 확인) · admin.getUserById(이메일 · 최근 로그인 · 차단) · admin.updateUserById(ban_duration)
 *   DB: admins(select · insert · update) · admin_approvals(select · insert · update · delete — 이 함수만, supabase/google-auth.sql) · centers(id 읽기)
 *       · rpc audit_log_write(활동 로그 — supabase/audit-logs.sql, Item 155. 실패해도 계정 작업은 그대로)
 *       · admin_centers(select) · admin_approvals.extra_center_ids · rpc admin_centers_set(여러 센터 — supabase/multi-center.sql 묶음 MC, Item 166).
 *         묶음 MC 가 없는 DB(표 없음 — PGRST205 · 42P01)면 묶음 전처럼 한 센터만 다룬다(그 칸은 읽지도 쓰지도 않음).
 *
 * 환경변수(선택)
 *   ADMIN_ALLOWED_ORIGINS : 호출을 허용할 사이트 주소 목록(쉼표 구분, 예: https://도메인,http://localhost:4321)
 *                           비어 있으면 모든 출처 허용(토큰 검사는 그대로 한다)
 *
 * 배포(이 PR 에서는 하지 않는다 — supabase/google-auth.sql 적용 뒤, 원장님 확인 하에):
 *   supabase functions deploy invite-admin --project-ref <ref>
 *   (JWT 검사는 켠 채로 둔다. 함수 안에서도 토큰 · Google 확인 · owner 여부를 다시 확인한다.)
 * 타입: Deno 전역은 같은 폴더 deno-env.d.ts 의 선언(저장소 타입 검사용).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { authUserFrom, BAN_FOREVER, corsHeaders, handle, type AdminRow, type ApprovalRow, type AuthUser, type Deps } from './handler.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ALLOWED_ORIGINS = (Deno.env.get('ADMIN_ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const ADMIN_COLUMNS = 'id,name,role,center_id,created_at,is_master,is_active';
const APPROVAL_COLUMNS = 'email,status,user_id,name,role,center_id,created_at,updated_at,reviewed_by';
/** 표 · 칸이 없다는 오류(묶음 MC 전 DB): Data API 의 PGRST205(표) · PGRST204(칸), PostgreSQL 42P01 · 42703 */
const MISSING = new Set(['PGRST205', 'PGRST204', '42P01', '42703']);

function makeDeps(): Deps {
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const err = (e: { code?: string; message?: string } | null) => (e ? { code: e.code, message: e.message } : null);
  // 묶음 MC 가 있나(요청마다 한 번만 묻는다). 있으면 사전 등록의 더 맡을 센터 칸도 읽는다
  let ready: Promise<boolean> | null = null;
  const centersReady = () =>
    (ready ??= (async () => {
      const { error } = await admin.from('admin_centers').select('admin_id', { head: true, count: 'exact' }).limit(1);
      if (!error) return true;
      if (error.code && MISSING.has(error.code)) return false;
      throw new Error(`admin_centers:${error.code}`);
    })());
  const approvalColumns = async (): Promise<string> => ((await centersReady().catch(() => false)) ? `${APPROVAL_COLUMNS},extra_center_ids` : APPROVAL_COLUMNS);
  return {
    async getCaller(authorization) {
      const { data, error } = await admin.auth.getUser(authorization.replace(/^Bearer /, ''));
      return error || !data.user ? null : (data.user as unknown as AuthUser);
    },
    async getAdmin(id) {
      const { data, error } = await admin.from('admins').select(ADMIN_COLUMNS).eq('id', id).maybeSingle();
      if (error) throw new Error(`admins:${error.code}`);
      return (data as AdminRow | null) ?? null;
    },
    async listAdmins() {
      const { data, error } = await admin.from('admins').select(ADMIN_COLUMNS).order('created_at');
      if (error) throw new Error(`admins:${error.code}`);
      return (data ?? []) as AdminRow[];
    },
    async countActiveOwners() {
      const { count, error } = await admin.from('admins').select('id', { count: 'exact', head: true }).eq('role', 'owner').eq('is_active', true);
      if (error) throw new Error(`admins:${error.code}`);
      return count ?? 0;
    },
    async insertAdmin(row) {
      const { error } = await admin.from('admins').insert(row);
      return err(error);
    },
    async updateAdmin(id, patch) {
      const { error } = await admin.from('admins').update(patch).eq('id', id);
      return err(error);
    },
    async getApproval(email) {
      const { data, error } = await admin.from('admin_approvals').select(await approvalColumns()).eq('email', email).maybeSingle();
      if (error) throw new Error(`admin_approvals:${error.code}`);
      return (data as unknown as ApprovalRow | null) ?? null;
    },
    async listApprovals() {
      const { data, error } = await admin
        .from('admin_approvals')
        .select(await approvalColumns())
        .in('status', ['pre_approved', 'pending'])
        .order('created_at');
      if (error) throw new Error(`admin_approvals:${error.code}`);
      return (data ?? []) as unknown as ApprovalRow[];
    },
    async countPending() {
      const { count, error } = await admin.from('admin_approvals').select('email', { count: 'exact', head: true }).eq('status', 'pending');
      if (error) throw new Error(`admin_approvals:${error.code}`);
      return count ?? 0;
    },
    async insertApproval(row) {
      const { error } = await admin.from('admin_approvals').insert(row);
      return err(error);
    },
    async updateApproval(email, from, patch) {
      const { count, error } = await admin.from('admin_approvals').update(patch, { count: 'exact' }).eq('email', email).eq('status', from);
      return { count: count ?? 0, error: err(error) };
    },
    async deleteApproval(email, from) {
      const { count, error } = await admin.from('admin_approvals').delete({ count: 'exact' }).eq('email', email).eq('status', from);
      return { count: count ?? 0, error: err(error) };
    },
    async centerExists(id) {
      const { data } = await admin.from('centers').select('id').eq('id', id).maybeSingle();
      return Boolean(data);
    },
    async getAuthUser(id) {
      // 없는 계정만 null, 조회 오류는 던진다(handler.ts authUserFrom — 오류를 "없음"으로 삼키지 않음)
      return authUserFrom(await admin.auth.admin.getUserById(id));
    },
    async setBan(id, banned) {
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: banned ? BAN_FOREVER : 'none' });
      return error ? { code: error.code ?? String(error.status ?? '') } : null;
    },
    async audit(entry) {
      // 활동 로그(supabase/audit-logs.sql — 묶음 AL 적용 전 DB 면 함수가 없어 PGRST202, 계정 작업은 그대로)
      const { error } = await admin.rpc('audit_log_write', {
        p_actor_id: entry.actor_id,
        p_category: 'account',
        p_action: entry.action,
        p_target_type: entry.target_type,
        p_target_id: entry.target_id,
        p_center_id: entry.center_id,
        p_summary: entry.summary,
        p_meta: entry.meta,
        p_actor_role: entry.actor_role ?? null,
        p_actor_name: entry.actor_name ?? null,
      });
      return err(error);
    },
    centersReady,
    async extraCenters(ids) {
      const out = new Map<string, string[]>();
      if (!ids.length) return out;
      const { data, error } = await admin.from('admin_centers').select('admin_id,center_id').in('admin_id', ids);
      if (error) throw new Error(`admin_centers:${error.code}`);
      for (const r of (data ?? []) as { admin_id: string; center_id: string }[]) out.set(r.admin_id, [...(out.get(r.admin_id) ?? []), r.center_id]);
      return out;
    },
    async setCenters(id, centers) {
      const { error } = await admin.rpc('admin_centers_set', { p_admin: id, p_centers: centers });
      return err(error);
    },
    now: () => Date.now(),
    log: (code) => console.error(`invite-admin: ${code}`),
  };
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'), ALLOWED_ORIGINS);
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (!SUPABASE_URL || !SERVICE_KEY) return json(500, { error: '함수 환경변수가 없습니다.' });

  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  const result = await handle({ method: req.method, authorization: req.headers.get('Authorization'), body }, makeDeps());
  return json(result.status, result.body);
});
