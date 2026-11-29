/**
 * Edge Function: invite-admin (T4, docs/08 "관리자 계정")
 *
 * 통합 관리자(owner)만 호출할 수 있는 관리자 계정 관리 함수.
 * Auth 관리자 API(초대·비활성화·이메일 조회)는 서비스 키가 필요해서 브라우저 대신 이 함수가 부른다.
 * 서비스 키는 Supabase 가 함수 환경변수(SUPABASE_SERVICE_ROLE_KEY)로 자동으로 넣어 주며, 저장소·프런트엔드에는 없다.
 *
 * 요청: POST, Authorization: Bearer <로그인한 관리자의 access token>, JSON 본문
 *   { action: 'list' }
 *   { action: 'invite',  email, name, center_id, redirect_to }   → 센터 관리자(manager) 초대 + admins 행 추가
 *   { action: 'update',  user_id, name?, center_id? }            → 이름·소속 센터 변경
 *   { action: 'disable', user_id }                               → 로그인 차단(ban). admins 행은 남긴다
 *   { action: 'enable',  user_id }                               → 차단 해제
 *
 * 환경변수(선택)
 *   ADMIN_ALLOWED_ORIGINS : 호출을 허용할 사이트 주소 목록(쉼표 구분, 예: https://도메인,http://localhost:4321)
 *                           비어 있으면 모든 출처 허용(토큰 검사는 그대로 한다)
 *   ADMIN_RESET_URL       : 초대 메일 링크가 열 주소 기본값(예: https://도메인/admin/reset/)
 *
 * 배포: supabase functions deploy invite-admin --project-ref <ref>
 *       (JWT 검사는 켠 채로 둔다. 함수 안에서도 토큰과 owner 여부를 다시 확인한다.)
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ALLOWED_ORIGINS = (Deno.env.get('ADMIN_ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const DEFAULT_RESET_URL = Deno.env.get('ADMIN_RESET_URL') ?? '';

/** 사실상 영구 차단(약 100년). 'none' 으로 풀 수 있다. */
const BAN_FOREVER = '876000h';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return v && v.length <= max ? v : null;
}

/** 초대 메일 링크 주소: 허용 출처의 /admin/reset/ 만 받는다. 아니면 기본값. */
function resetUrl(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    try {
      const url = new URL(raw);
      const originOk = ALLOWED_ORIGINS.length === 0 || ALLOWED_ORIGINS.includes(url.origin);
      if (originOk && url.pathname === '/admin/reset/') return url.toString();
    } catch {
      // 잘못된 주소면 기본값을 쓴다.
    }
  }
  return DEFAULT_RESET_URL || undefined;
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req.headers.get('Origin'));
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'POST 만 받습니다.' });

  try {
    if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY) throw new HttpError(500, '함수 환경변수가 없습니다.');

    // 1) 호출한 사람 확인
    const authHeader = req.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) throw new HttpError(401, '로그인이 필요합니다.');
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) throw new HttpError(401, '로그인이 만료되었습니다. 다시 로그인하세요.');
    const callerId = userData.user.id;

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: caller } = await admin.from('admins').select('role').eq('id', callerId).maybeSingle();
    if (caller?.role !== 'owner') throw new HttpError(403, '통합 관리자만 쓸 수 있습니다.');

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const targetAdmin = async (userId: unknown) => {
      if (typeof userId !== 'string' || !UUID_RE.test(userId)) throw new HttpError(400, '대상 계정이 올바르지 않습니다.');
      const { data } = await admin.from('admins').select('id,role,center_id').eq('id', userId).maybeSingle();
      if (!data) throw new HttpError(404, '관리자 목록에 없는 계정입니다.');
      return data as { id: string; role: string; center_id: string | null };
    };
    const centerExists = async (centerId: string) => {
      const { data } = await admin.from('centers').select('id').eq('id', centerId).maybeSingle();
      return Boolean(data);
    };

    switch (body.action) {
      case 'list': {
        const { data: rows, error } = await admin.from('admins').select('id,name,role,center_id,created_at').order('created_at');
        if (error) throw new HttpError(500, error.message);
        const now = Date.now();
        const admins = await Promise.all(
          (rows ?? []).map(async (r) => {
            const { data } = await admin.auth.admin.getUserById(r.id);
            const u = data.user;
            const bannedUntil = (u as { banned_until?: string } | null)?.banned_until;
            return {
              ...r,
              email: u?.email ?? null,
              last_sign_in_at: u?.last_sign_in_at ?? null,
              invited_at: u?.invited_at ?? null,
              confirmed: Boolean(u?.email_confirmed_at ?? u?.confirmed_at),
              disabled: Boolean(bannedUntil && new Date(bannedUntil).getTime() > now),
            };
          }),
        );
        return json(200, { admins });
      }

      case 'invite': {
        const email = text(body.email, 254)?.toLowerCase();
        const name = text(body.name, 50);
        const centerId = text(body.center_id, 40);
        if (!email || !EMAIL_RE.test(email)) throw new HttpError(400, '이메일 주소를 확인하세요.');
        if (!name) throw new HttpError(400, '이름을 입력하세요(50자 이내).');
        if (!centerId || !(await centerExists(centerId))) throw new HttpError(400, '소속 센터를 확인하세요.');

        const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
          redirectTo: resetUrl(body.redirect_to),
          data: { name },
        });
        if (error || !data.user) {
          if (/already|registered|exists/i.test(error?.message ?? '')) {
            throw new HttpError(409, '이미 가입된 이메일입니다. 관리자 목록을 확인하세요.');
          }
          throw new HttpError(500, `초대 메일을 보내지 못했습니다: ${error?.message ?? ''}`);
        }
        const { error: insertError } = await admin
          .from('admins')
          .insert({ id: data.user.id, name, role: 'manager', center_id: centerId });
        if (insertError) {
          // admins 행이 없으면 로그인해도 권한이 없으므로, 만든 계정을 되돌린다.
          await admin.auth.admin.deleteUser(data.user.id);
          throw new HttpError(500, `관리자 등록에 실패해 초대를 취소했습니다: ${insertError.message}`);
        }
        return json(200, { admin: { id: data.user.id, email, name, role: 'manager', center_id: centerId } });
      }

      case 'update': {
        const target = await targetAdmin(body.user_id);
        const patch: Record<string, string> = {};
        if (body.name !== undefined) {
          const name = text(body.name, 50);
          if (!name) throw new HttpError(400, '이름을 확인하세요(50자 이내).');
          patch.name = name;
        }
        if (body.center_id !== undefined) {
          if (target.role !== 'manager') throw new HttpError(400, '통합 관리자에게는 소속 센터를 지정하지 않습니다.');
          const centerId = text(body.center_id, 40);
          if (!centerId || !(await centerExists(centerId))) throw new HttpError(400, '소속 센터를 확인하세요.');
          patch.center_id = centerId;
        }
        if (Object.keys(patch).length === 0) throw new HttpError(400, '바꿀 내용이 없습니다.');
        const { error } = await admin.from('admins').update(patch).eq('id', target.id);
        if (error) throw new HttpError(500, error.message);
        return json(200, { ok: true });
      }

      case 'disable':
      case 'enable': {
        const target = await targetAdmin(body.user_id);
        if (target.id === callerId) throw new HttpError(400, '자기 계정은 비활성화할 수 없습니다.');
        const { error } = await admin.auth.admin.updateUserById(target.id, {
          ban_duration: body.action === 'disable' ? BAN_FOREVER : 'none',
        });
        if (error) throw new HttpError(500, error.message);
        return json(200, { ok: true });
      }

      default:
        throw new HttpError(400, '알 수 없는 요청입니다.');
    }
  } catch (err) {
    if (err instanceof HttpError) return json(err.status, { error: err.message });
    console.error(err);
    return json(500, { error: '요청을 처리하지 못했습니다.' });
  }
});
