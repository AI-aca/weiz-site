/**
 * invite-admin 요청 흐름(Item 149 Google 권한 승인 — 계획서 K7mP3xQ9vR2nL8w.md 3절). 순수 모듈 — DB · Auth 는 Deps 로 받는다
 * (시험 handler.test.mjs 가 가짜를 넣는다. Deno 진입점 index.ts 가 진짜 접속을 묶는다).
 *
 * 공통: Authorization: Bearer <access token> → deps.getCaller 로 Supabase Auth 사용자를 확인(없으면 401).
 *
 * 로그인한 누구나(아직 admins 에 없는 Google 계정 포함) — Google 확인(googleEmail) 필수:
 *   { action: 'claim' }
 *     → 200 { status: 'approved', admin } | { status: 'disabled' } | { status: 'pending', email } | { status: 'rejected', email }
 *           | { status: 'unregistered', email, suggested_name }
 *     사전 등록(pre_approved)이면 admins 에 넣고 사전 등록 줄을 지운다(첫 로그인 자동 편입).
 *   { action: 'request_access', name? }
 *     → 200 { status: 'pending', email } | 200 { status: 'approved', admin }(사전 등록이 있었으면 바로 편입)
 *       409 이미 관리자 · 403 거절된 계정 · 429 대기 요청 50건 이상
 *
 * 총괄 관리자(admins.role = 'owner' 이고 is_active) 전용:
 *   { action: 'list' } → 200 ListResponse(admins 는 예전 화면이 쓰던 칸을 그대로 담는다 + is_master · is_active + center_ids · multi_center)
 *   { action: 'pre_approve', email, name, role, center_id, center_ids? } → 200 { status: 'pre_approved', email } | { status: 'approved', admin }(대기 요청과 겹치면 바로 승인)
 *   { action: 'cancel_pre_approve', email } → 200 { ok: true }
 *   { action: 'approve_request', email, name?, role, center_id, center_ids? } → 200 { status: 'approved', admin }
 *   { action: 'reject_request', email } → 200 { ok: true }
 *   { action: 'update', user_id, name?, role?, center_id?, center_ids? } → 200 { ok: true }
 *
 * 여러 센터(Item 166 — 묶음 MC, supabase/multi-center.sql): center_ids = 센터 관리자가 맡을 센터 전체(대표 센터 center_id 포함, 1~5곳).
 *   대표 센터 = center_id 가 목록에 있으면 그것, 없으면 목록의 첫 센터. 나머지는 admin_centers(더 맡은 센터) · admin_approvals.extra_center_ids.
 *   묶음 MC 가 없는 DB(deps.centersReady false — 표 없음)에서 2곳 이상을 보내면 409 multiOff(조용히 1곳으로 줄이지 않음).
 *   center_ids 없이 center_id 만 오면(예전 화면) 대표 센터만 바꾸고 더 맡은 센터는 그대로 둔다.
 *   { action: 'disable' | 'enable', user_id } → 200 { ok: true }(admins.is_active 와 Auth 차단(ban)을 함께)
 *
 * 보호(DB 트리거 admins_guard 와 이중): 자기 자신 강등 · 비활성 막음, 최초 마스터(is_master) 권한 변경 · 비활성 막음,
 * 마지막 활성 총괄 관리자 강등 · 비활성 막음. DB 트리거가 막으면(P0001) 409 PROTECTED_TEXT.
 * 오류 본문은 { error: 한국어 문장 }. DB 원문(영어)은 응답에 넣지 않는다(함수 기록에만 코드).
 */

export const BAN_FOREVER = '876000h';
export const PENDING_LIMIT = 50;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TEXT = {
  login: '로그인이 필요합니다.',
  expired: '로그인이 만료되었습니다. 다시 로그인하세요.',
  google: 'Google 계정으로 로그인해야 합니다(이메일 확인된 Google 계정만).',
  ownerOnly: '총괄 관리자만 쓸 수 있습니다.',
  unknown: '알 수 없는 요청입니다.',
  inviteGone: '초대 메일 방식은 없어졌습니다. Google 계정 사전 등록을 쓰세요.',
  already: '이미 관리자로 등록된 계정입니다.',
  rejected: '요청이 거절된 계정입니다. 총괄 관리자에게 문의하세요.',
  tooMany: '현재 승인 대기 요청이 너무 많습니다. 총괄 관리자에게 직접 문의하세요.',
  email: '이메일 주소를 확인하세요.',
  name: '이름을 확인하세요(50자 이내).',
  role: '권한(총괄 관리자 · 센터 관리자)을 확인하세요.',
  center: '소속 센터를 확인하세요.',
  ownerCenter: '총괄 관리자에게는 소속 센터를 지정하지 않습니다.',
  multiOff: '여러 센터 맡기기는 아직 준비 중입니다. 센터를 1곳만 고르세요.',
  centersFailed: '권한은 저장했지만 더 맡을 센터를 다 정하지 못했습니다. 관리자 목록에서 센터를 다시 저장하세요.',
  target: '대상 계정이 올바르지 않습니다.',
  notAdmin: '관리자 목록에 없는 계정입니다.',
  noPre: '사전 등록 목록에 없는 이메일입니다.',
  noPending: '승인 대기 목록에 없는 요청입니다.',
  race: '방금 같은 이메일이 다른 곳에서 처리되었습니다. 목록을 새로 고쳐 확인하세요.',
  nothing: '바꿀 내용이 없습니다.',
  selfDemote: '자기 자신의 총괄 관리자 권한은 해제할 수 없습니다.',
  selfDisable: '자기 계정은 비활성화할 수 없습니다.',
  masterRole: '최초 마스터 계정의 권한은 변경할 수 없습니다.',
  masterDisable: '최초 마스터 계정은 비활성화할 수 없습니다.',
  lastOwner: '최소 1명의 활성 총괄 관리자가 필요합니다.',
  protected: '보호된 관리자 계정이라 바꿀 수 없습니다(최초 마스터 · 마지막 활성 총괄 관리자). 목록을 새로 고쳐 확인하세요.',
  banFailed: '권한은 막았지만 로그인 차단을 걸지 못했습니다. 잠시 뒤 비활성화를 다시 눌러 주세요.',
  failed: '요청을 처리하지 못했습니다.',
} as const;

export type Role = 'owner' | 'manager';
export type ApprovalStatus = 'pre_approved' | 'pending' | 'rejected';

/** Supabase Auth 사용자(getUser · admin.getUserById 의 필요한 칸만) */
export interface AuthUser {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  last_sign_in_at?: string | null;
  invited_at?: string | null;
  banned_until?: string | null;
  user_metadata?: Record<string, unknown> | null;
  identities?: { provider?: string; identity_data?: Record<string, unknown> | null }[] | null;
}

export interface AdminRow {
  id: string;
  name: string;
  role: Role;
  center_id: string | null;
  created_at: string | null;
  is_master: boolean;
  is_active: boolean;
}

export interface ApprovalRow {
  email: string;
  status: ApprovalStatus;
  user_id: string | null;
  name: string;
  role: Role | null;
  center_id: string | null;
  /** 더 맡을 센터(묶음 MC 칸 — 묶음 전 DB 면 없음) */
  extra_center_ids?: string[] | null;
  created_at: string | null;
  updated_at: string | null;
  reviewed_by: string | null;
}

export interface DbError {
  code?: string;
  message?: string;
}

/** list 응답의 관리자 한 줄 — 예전 화면(src/lib/admin/accounts.ts AccountRow)의 칸 + is_master · is_active */
export interface AccountView {
  id: string;
  name: string;
  role: Role;
  center_id: string | null;
  created_at: string | null;
  is_master: boolean;
  is_active: boolean;
  email: string | null;
  last_sign_in_at: string | null;
  invited_at: string | null;
  confirmed: boolean;
  /** 비활성(is_active false) 또는 Auth 차단 중 */
  disabled: boolean;
  /** 맡은 센터 전체(대표 센터가 맨 앞). 총괄 관리자는 빈 목록 */
  center_ids: string[];
}

export interface ApprovalView {
  email: string;
  name: string;
  role: Role | null;
  center_id: string | null;
  /** 맡을 센터 전체(대표 센터가 맨 앞). 총괄 · 역할 없음은 빈 목록 */
  center_ids: string[];
  created_at: string | null;
  updated_at: string | null;
}

export interface ListResponse {
  admins: AccountView[];
  pre_approved: ApprovalView[];
  pending: ApprovalView[];
  /** 묶음 MC 가 적용된 DB 인가(화면이 여러 센터 고르기 칸을 여는 조건) */
  multi_center: boolean;
}

export interface AdminSummary {
  id: string;
  name: string;
  role: Role;
  center_id: string | null;
  is_master: boolean;
  /** 맡은 센터 전체(대표 센터가 맨 앞). 총괄 관리자는 빈 목록 */
  center_ids?: string[];
}

export interface Deps {
  /** access token 의 사용자(없거나 만료면 null) */
  getCaller(authorization: string): Promise<AuthUser | null>;
  getAdmin(id: string): Promise<AdminRow | null>;
  /** created_at 순 */
  listAdmins(): Promise<AdminRow[]>;
  countActiveOwners(): Promise<number>;
  insertAdmin(row: { id: string; name: string; role: Role; center_id: string | null }): Promise<DbError | null>;
  updateAdmin(id: string, patch: Partial<Pick<AdminRow, 'name' | 'role' | 'center_id' | 'is_active'>>): Promise<DbError | null>;
  getApproval(email: string): Promise<ApprovalRow | null>;
  /** pre_approved · pending 만, created_at 순 */
  listApprovals(): Promise<ApprovalRow[]>;
  countPending(): Promise<number>;
  insertApproval(row: Partial<ApprovalRow> & { email: string; status: ApprovalStatus; name: string }): Promise<DbError | null>;
  /** email 이고 status 가 from 인 줄만 고친다 → 고친 줄 수 */
  updateApproval(email: string, from: ApprovalStatus, patch: Partial<ApprovalRow>): Promise<{ count: number; error: DbError | null }>;
  /** email 이고 status 가 from 인 줄만 지운다 → 지운 줄 수 */
  deleteApproval(email: string, from: ApprovalStatus): Promise<{ count: number; error: DbError | null }>;
  centerExists(id: string): Promise<boolean>;
  /** Auth 사용자. 없는 계정만 null — 조회 오류(일시 장애 등)는 던진다(index.ts 는 authUserFrom 으로 나눈다) */
  getAuthUser(id: string): Promise<AuthUser | null>;
  setBan(id: string, banned: boolean): Promise<DbError | null>;
  /**
   * 묶음 MC(supabase/multi-center.sql — admin_centers 표)가 있는 DB 인가. 없으면(표 없음) false, 그 밖의 조회 오류는 던진다.
   * 없으면(예전 시험 · 진입점) 묶음 전으로 본다.
   */
  centersReady?(): Promise<boolean>;
  /** 더 맡은 센터(admin_centers) — 관리자 id → 센터 목록. centersReady 가 true 일 때만 부른다 */
  extraCenters?(ids: string[]): Promise<Map<string, string[]>>;
  /** 맡은 센터 맞추기(rpc admin_centers_set — 대표 센터 포함 전체, 총괄은 빈 목록). centersReady 가 true 일 때만 부른다 */
  setCenters?(id: string, centers: string[]): Promise<DbError | null>;
  now(): number;
  /** 함수 기록(코드만 — 개인정보 · 원문 넣지 않음) */
  log?(code: string): void;
  /**
   * 활동 로그 한 줄(Item 155 — supabase/audit-logs.sql audit_log_write, service_role 로 부른다). 없으면 적지 않는다.
   * 실패해도 계정 작업은 그대로 끝낸다(기록 실패는 log 에 코드만).
   */
  audit?(entry: AuditEntry): Promise<DbError | null>;
}

/** 활동 로그 한 줄(관리자 계정 — category account). 이메일은 가린 꼴(maskEmail)만 넣는다 */
export interface AuditEntry {
  /** 한 사람(관리자 id). 권한 요청처럼 관리자가 아닌 사람이면 null + actor_role system */
  actor_id: string | null;
  actor_role?: 'system';
  actor_name?: string;
  action: string;
  target_type: 'admins' | 'admin_approvals';
  target_id: string | null;
  center_id: string | null;
  summary: string;
  meta: Record<string, unknown>;
}

export interface HandleInput {
  method: string;
  authorization: string | null;
  body: unknown;
}

export interface Result {
  status: number;
  body: unknown;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  return v && v.length <= max ? v : null;
}

/** 활동 로그용 이메일 가림: 앞 두 글자 + *** + @도메인(예: ho***@gmail.com). 꼴이 아니면 *** */
export function maskEmail(email: string | null | undefined): string {
  const m = /^([^@\s]+)@([^@\s]+)$/.exec(email ?? '');
  return m ? `${m[1].slice(0, 2)}***@${m[2]}` : '***';
}

const ROLE_TEXT: Record<Role, string> = { owner: '총괄 관리자', manager: '센터 관리자' };

/** 활동 로그를 적는다 — 실패해도 던지지 않는다(계정 작업이 이미 끝났으므로) */
async function audit(deps: Deps, entry: AuditEntry): Promise<void> {
  if (!deps.audit) return;
  try {
    const error = await deps.audit(entry);
    if (error) deps.log?.(`audit:${error.code ?? 'unknown'}`);
  } catch {
    deps.log?.('audit');
  }
}

/** 관리자로 들어온 계정(첫 로그인 편입 · 요청 승인) 기록 */
function joined(actorId: string, action: 'account.claim' | 'account.approve', admin: AdminSummary, email: string): AuditEntry {
  const head = action === 'account.claim' ? '첫 로그인 편입' : '권한 요청 승인';
  return {
    actor_id: actorId,
    action,
    target_type: 'admins',
    target_id: admin.id,
    center_id: admin.center_id,
    summary: `${head}: ${admin.name} (${ROLE_TEXT[admin.role]}${(admin.center_ids?.length ?? 0) > 1 ? `, 센터 ${admin.center_ids?.length}곳` : ''})`,
    meta: { role: admin.role, email: maskEmail(email), ...((admin.center_ids?.length ?? 0) > 1 ? { center_ids: admin.center_ids } : {}) },
  };
}

export function normEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return v.length >= 3 && v.length <= 254 && EMAIL_RE.test(v) ? v : null;
}

/**
 * Google 로 확인된 이메일. 아니면 null.
 * - 사용자 이메일이 있고 이메일 확인(email_confirmed_at)이 있어야 한다.
 * - identities 에 provider 'google' 이 있고, 그 identity_data.email 이 사용자 이메일과 같아야 한다(대소문자 무시).
 *   identity_data.email_verified 가 false 면 받지 않는다. user_metadata(사용자가 고칠 수 있음)는 보지 않는다.
 */
export function googleEmail(user: AuthUser): string | null {
  const email = normEmail(user.email);
  if (!email || !user.email_confirmed_at) return null;
  const ok = (user.identities ?? []).some((i) => {
    if (i?.provider !== 'google') return false;
    const data = i.identity_data ?? {};
    return normEmail(data.email) === email && data.email_verified !== false;
  });
  return ok ? email : null;
}

/** 권한 요청 이름 기본값(Google 프로필 이름). 화면에 미리 채우는 값일 뿐 — 권한 판단에는 쓰지 않는다. */
export function suggestedName(user: AuthUser): string | null {
  const meta = user.user_metadata ?? {};
  const google = (user.identities ?? []).find((i) => i?.provider === 'google')?.identity_data ?? {};
  for (const v of [google.full_name, google.name, meta.full_name, meta.name]) {
    const t = text(v, 50);
    if (t) return t;
  }
  return null;
}

export function isBanned(user: AuthUser | null, nowMs: number): boolean {
  const until = user?.banned_until;
  if (!until) return false;
  const t = new Date(until).getTime();
  return Number.isFinite(t) && t > nowMs;
}

/**
 * Auth admin.getUserById 응답 → 사용자. 없는 계정(404 · user_not_found)만 null 이고, 그 밖의 오류는 던진다.
 * 오류를 null 로 삼키면 pre_approve 의 adminEmailTaken 이 "이미 관리자인 이메일"을 놓쳐 쓸모없는 사전 등록 줄이 생긴다(PR #219 채점 권고 #3).
 */
export function authUserFrom(res: { data?: { user?: unknown } | null; error?: { status?: number; code?: string } | null }): AuthUser | null {
  const error = res.error;
  if (error) {
    if (error.status === 404 || error.code === 'user_not_found') return null;
    throw new Error(`auth_user:${error.code ?? error.status ?? 'unknown'}`);
  }
  return (res.data?.user as AuthUser | null | undefined) ?? null;
}

export function corsHeaders(origin: string | null, allowed: readonly string[]): Record<string, string> {
  let allow = '*';
  if (allowed.length > 0) allow = origin && allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

const summary = (a: { id: string; name: string; role: Role; center_id: string | null; is_master?: boolean }, extra: string[] = []): AdminSummary => ({
  id: a.id,
  name: a.name,
  role: a.role,
  center_id: a.center_id,
  is_master: Boolean(a.is_master),
  center_ids: allCenters(a.role, a.center_id, extra),
});

/** 맡은 센터 전체: 센터 관리자는 대표 센터 + 더 맡은 센터(겹침 없이), 총괄 관리자는 빈 목록 */
export function allCenters(role: Role | null, centerId: string | null, extra: readonly string[] | null | undefined): string[] {
  if (role !== 'manager' || !centerId) return [];
  return [centerId, ...(extra ?? []).filter((c, i, list) => c !== centerId && list.indexOf(c) === i)];
}

const approvalView = (r: ApprovalRow): ApprovalView => ({
  email: r.email,
  name: r.name,
  role: r.role,
  center_id: r.center_id,
  center_ids: allCenters(r.role, r.center_id, r.extra_center_ids),
  created_at: r.created_at,
  updated_at: r.updated_at,
});

/** 묶음 MC 가 있는 DB 인가(진입점이 묻지 못하면 묶음 전) */
async function centersReady(deps: Deps): Promise<boolean> {
  if (!deps.centersReady || !deps.extraCenters || !deps.setCenters) return false;
  try {
    return await deps.centersReady();
  } catch {
    deps.log?.('centers_ready');
    throw new HttpError(500, TEXT.failed);
  }
}

/** 한 사람의 더 맡은 센터 */
async function extraOf(deps: Deps, id: string): Promise<string[]> {
  try {
    return (await deps.extraCenters!([id])).get(id) ?? [];
  } catch {
    deps.log?.('extra_centers');
    throw new HttpError(500, TEXT.failed);
  }
}

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

function dbFail(deps: Deps, code: string, error: DbError): never {
  deps.log?.(`${code}:${error.code ?? 'unknown'}`);
  if (error.code === 'P0001') throw new HttpError(409, TEXT.protected);
  throw new HttpError(500, TEXT.failed);
}

/**
 * 맡을 센터 입력 확인: center_ids(배열, 1~5곳, 겹침 없음, 있는 센터) 또는 center_id 하나.
 * 대표 센터 = center_id(또는 prefer)가 목록에 있으면 그것, 없으면 목록의 첫 센터. 2곳 이상인데 묶음 MC 가 없으면 409.
 * center_ids 가 없으면 extra 는 undefined(예전 화면 — 더 맡은 센터를 건드리지 않음).
 */
async function centersFrom(
  deps: Deps,
  rawCenter: unknown,
  rawCenters: unknown,
  ready: boolean,
  prefer: string | null = null,
): Promise<{ center_id: string; extra: string[] | undefined }> {
  if (rawCenters === undefined || rawCenters === null) {
    const center = text(rawCenter, 40);
    if (!center || !(await deps.centerExists(center))) throw new HttpError(400, TEXT.center);
    return { center_id: center, extra: undefined };
  }
  if (!Array.isArray(rawCenters) || rawCenters.length < 1 || rawCenters.length > 5) throw new HttpError(400, TEXT.center);
  const list: string[] = [];
  for (const raw of rawCenters) {
    const c = text(raw, 40);
    if (!c || list.includes(c) || !(await deps.centerExists(c))) throw new HttpError(400, TEXT.center);
    list.push(c);
  }
  if (list.length > 1 && !ready) throw new HttpError(409, TEXT.multiOff);
  const asked = text(rawCenter, 40);
  const primary = asked && list.includes(asked) ? asked : prefer && list.includes(prefer) ? prefer : list[0];
  return { center_id: primary, extra: list.filter((c) => c !== primary) };
}

/** 역할 · 센터 입력 확인(사전 등록 · 요청 승인 공통). owner 면 센터 null · 더 맡은 센터 없음. */
async function roleAndCenter(
  deps: Deps,
  rawRole: unknown,
  rawCenter: unknown,
  rawCenters: unknown,
  ready: boolean,
): Promise<{ role: Role; center_id: string | null; extra: string[] }> {
  if (rawRole !== 'owner' && rawRole !== 'manager') throw new HttpError(400, TEXT.role);
  if (rawRole === 'owner') {
    if (rawCenter !== undefined && rawCenter !== null && rawCenter !== '') throw new HttpError(400, TEXT.ownerCenter);
    if (Array.isArray(rawCenters) && rawCenters.length > 0) throw new HttpError(400, TEXT.ownerCenter);
    return { role: 'owner', center_id: null, extra: [] };
  }
  const c = await centersFrom(deps, rawCenter, rawCenters, ready);
  return { role: 'manager', center_id: c.center_id, extra: c.extra ?? [] };
}

/** 승인 대기 · 사전 등록 줄을 admins 로 옮긴다(admins 넣기 → 그 줄 지우기). */
async function promote(
  deps: Deps,
  userId: string,
  row: { name: string; role: Role; center_id: string | null; extra?: readonly string[] | null },
  email: string,
  from: ApprovalStatus,
  strict = false,
): Promise<AdminSummary> {
  const insert = { id: userId, name: row.name, role: row.role, center_id: row.role === 'owner' ? null : row.center_id };
  const error = await deps.insertAdmin(insert);
  if (error) {
    if (error.code === '23505') throw new HttpError(409, TEXT.already);
    dbFail(deps, 'admin_insert', error);
  }
  const del = await deps.deleteApproval(email, from);
  if (del.error) deps.log?.(`approval_delete:${del.error.code ?? 'unknown'}`); // admins 는 이미 들어감 — 남은 줄은 list · claim 이 admins 를 먼저 본다
  // 더 맡을 센터(묶음 MC): 관리자 줄을 넣은 뒤 맞춘다. 실패하면 대표 센터만 남는다(권한이 적은 쪽).
  //   총괄이 승인 · 사전 등록한 길(strict)은 알리고, 본인의 첫 로그인(claim)은 기록만 남기고 들어오게 한다(총괄이 목록에서 다시 저장).
  const extra = insert.role === 'manager' ? allCenters('manager', insert.center_id, row.extra).slice(1) : [];
  let done: string[] = [];
  if (extra.length) {
    const failed = deps.setCenters ? await deps.setCenters(userId, [insert.center_id as string, ...extra]).catch(() => ({ code: 'throw' })) : { code: 'no_deps' };
    if (failed) {
      deps.log?.(`centers_set:${failed.code ?? 'unknown'}`);
      if (strict) throw new HttpError(500, TEXT.centersFailed);
    } else {
      done = extra;
    }
  }
  return summary({ ...insert, is_master: false }, done);
}

function verifiedGoogle(user: AuthUser): string {
  const email = googleEmail(user);
  if (!email) throw new HttpError(403, TEXT.google);
  return email;
}

async function claim(deps: Deps, user: AuthUser): Promise<Result> {
  const email = verifiedGoogle(user);
  const existing = await deps.getAdmin(user.id);
  if (existing) {
    if (!existing.is_active || isBanned(user, deps.now())) return { status: 200, body: { status: 'disabled' } };
    // 맡은 센터는 보여 주는 값일 뿐(권한은 DB) — 못 읽으면 대표 센터만 담고 로그인은 그대로
    let extra: string[] = [];
    if (existing.role === 'manager') extra = await centersReady(deps).then((ready) => (ready ? extraOf(deps, existing.id) : []), () => []).catch(() => []);
    return { status: 200, body: { status: 'approved', admin: summary(existing, extra) } };
  }
  const approval = await deps.getApproval(email);
  if (approval?.status === 'pre_approved' && approval.role) {
    const admin = await promote(
      deps,
      user.id,
      { name: approval.name, role: approval.role, center_id: approval.center_id, extra: approval.extra_center_ids },
      email,
      'pre_approved',
    );
    await audit(deps, joined(user.id, 'account.claim', admin, email));
    return { status: 200, body: { status: 'approved', admin } };
  }
  if (approval?.status === 'pending') return { status: 200, body: { status: 'pending', email } };
  if (approval?.status === 'rejected') return { status: 200, body: { status: 'rejected', email } };
  return { status: 200, body: { status: 'unregistered', email, suggested_name: suggestedName(user) } };
}

async function requestAccess(deps: Deps, user: AuthUser, body: Record<string, unknown>): Promise<Result> {
  const email = verifiedGoogle(user);
  if (await deps.getAdmin(user.id)) throw new HttpError(409, TEXT.already);
  const answer = async (row: ApprovalRow | null): Promise<Result | null> => {
    if (!row) return null;
    if (row.status === 'pending') return { status: 200, body: { status: 'pending', email } };
    if (row.status === 'rejected') throw new HttpError(403, TEXT.rejected);
    if (row.role) {
      const admin = await promote(deps, user.id, { name: row.name, role: row.role, center_id: row.center_id, extra: row.extra_center_ids }, email, 'pre_approved');
      await audit(deps, joined(user.id, 'account.claim', admin, email));
      return { status: 200, body: { status: 'approved', admin } };
    }
    return null;
  };
  const before = await answer(await deps.getApproval(email));
  if (before) return before;

  const name = body.name === undefined || body.name === null || body.name === '' ? suggestedName(user) : text(body.name, 50);
  if (!name) throw new HttpError(400, TEXT.name);
  if ((await deps.countPending()) >= PENDING_LIMIT) throw new HttpError(429, TEXT.tooMany);
  const error = await deps.insertApproval({ email, status: 'pending', user_id: user.id, name });
  if (error) {
    if (error.code === '23505') {
      const raced = await answer(await deps.getApproval(email));
      if (raced) return raced;
      throw new HttpError(409, TEXT.race);
    }
    dbFail(deps, 'approval_insert', error);
  }
  await audit(deps, {
    actor_id: null,
    actor_role: 'system',
    actor_name: '시스템(권한 요청)',
    action: 'account.request_access',
    target_type: 'admin_approvals',
    target_id: user.id,
    center_id: null,
    summary: `관리자 권한 요청: ${name} (${maskEmail(email)})`,
    meta: { email: maskEmail(email) },
  });
  return { status: 200, body: { status: 'pending', email } };
}

async function listAll(deps: Deps): Promise<Result> {
  const ready = await centersReady(deps);
  const rows = await deps.listAdmins();
  let extras = new Map<string, string[]>();
  if (ready) {
    try {
      extras = await deps.extraCenters!(rows.filter((r) => r.role === 'manager').map((r) => r.id));
    } catch {
      // 더 맡은 센터를 못 읽었으면 목록을 1곳씩으로 보이지 않는다(그대로 저장하면 센터를 잃는 것처럼 보이므로) — 다시 시도하게
      deps.log?.('extra_centers');
      throw new HttpError(500, TEXT.failed);
    }
  }
  const now = deps.now();
  const admins = await Promise.all(
    rows.map(async (r): Promise<AccountView> => {
      // 목록은 보여 주는 것만 — Auth 조회가 잠깐 실패한 계정은 이메일 · 최근 로그인 없이 보인다(기록만 남김)
      const u = await deps.getAuthUser(r.id).catch(() => {
        deps.log?.('auth_user_read');
        return null;
      });
      return {
        id: r.id,
        name: r.name,
        role: r.role,
        center_id: r.center_id,
        created_at: r.created_at,
        is_master: Boolean(r.is_master),
        is_active: r.is_active !== false,
        email: u?.email ?? null,
        last_sign_in_at: u?.last_sign_in_at ?? null,
        invited_at: u?.invited_at ?? null,
        confirmed: Boolean(u?.email_confirmed_at ?? u?.confirmed_at),
        disabled: r.is_active === false || isBanned(u, now),
        center_ids: allCenters(r.role, r.center_id, extras.get(r.id)),
      };
    }),
  );
  const approvals = await deps.listApprovals();
  const body: ListResponse = {
    admins,
    pre_approved: approvals.filter((a) => a.status === 'pre_approved').map(approvalView),
    pending: approvals.filter((a) => a.status === 'pending').map(approvalView),
    multi_center: ready,
  };
  return { status: 200, body };
}

async function adminEmailTaken(deps: Deps, email: string): Promise<boolean> {
  const rows = await deps.listAdmins();
  for (const r of rows) {
    // 조회 오류를 "없음"으로 보지 않는다 — 판정할 수 없으면 사전 등록을 쓰지 않고 멈춘다
    let u: AuthUser | null;
    try {
      u = await deps.getAuthUser(r.id);
    } catch {
      deps.log?.('auth_user_read');
      throw new HttpError(500, TEXT.failed);
    }
    if (normEmail(u?.email) === email) return true;
  }
  return false;
}

async function preApprove(deps: Deps, callerId: string, body: Record<string, unknown>): Promise<Result> {
  const email = normEmail(body.email);
  if (!email) throw new HttpError(400, TEXT.email);
  const name = text(body.name, 50);
  if (!name) throw new HttpError(400, TEXT.name);
  const ready = await centersReady(deps);
  const rc = await roleAndCenter(deps, body.role, body.center_id, body.center_ids, ready);
  if (await adminEmailTaken(deps, email)) throw new HttpError(409, TEXT.already);

  const existing = await deps.getApproval(email);
  if (existing?.status === 'pending' && existing.user_id) {
    // 이미 요청이 와 있으면 그 계정을 바로 승인한다
    const admin = await promote(deps, existing.user_id, { name, ...rc }, email, 'pending', true);
    await audit(deps, joined(callerId, 'account.approve', admin, email));
    return { status: 200, body: { status: 'approved', admin } };
  }
  // 묶음 MC 가 있는 DB 면 더 맡을 센터 칸도 늘 적는다(다시 등록하면 예전 값을 지움). 없는 DB 면 칸을 보내지 않는다(1곳만 받았으므로 잃는 값 없음).
  const patch = {
    status: 'pre_approved' as const,
    name,
    role: rc.role,
    center_id: rc.center_id,
    ...(ready ? { extra_center_ids: rc.extra } : {}),
    reviewed_by: callerId,
  };
  if (existing) {
    const { count, error } = await deps.updateApproval(email, existing.status, patch);
    if (error) dbFail(deps, 'approval_update', error);
    if (count === 0) throw new HttpError(409, TEXT.race);
  } else {
    const error = await deps.insertApproval({ email, ...patch });
    if (error) {
      if (error.code === '23505') throw new HttpError(409, TEXT.race);
      dbFail(deps, 'approval_insert', error);
    }
  }
  await audit(deps, {
    actor_id: callerId,
    action: 'account.pre_approve',
    target_type: 'admin_approvals',
    target_id: maskEmail(email),
    center_id: rc.center_id,
    summary: `관리자 사전 등록: ${name} (${ROLE_TEXT[rc.role]}${rc.extra.length ? `, 센터 ${rc.extra.length + 1}곳` : ''}, ${maskEmail(email)})`,
    meta: { role: rc.role, email: maskEmail(email), ...(rc.extra.length ? { center_ids: [rc.center_id, ...rc.extra] } : {}) },
  });
  return { status: 200, body: { status: 'pre_approved', email } };
}

async function cancelPreApprove(deps: Deps, callerId: string, body: Record<string, unknown>): Promise<Result> {
  const email = normEmail(body.email);
  if (!email) throw new HttpError(400, TEXT.email);
  const { count, error } = await deps.deleteApproval(email, 'pre_approved');
  if (error) dbFail(deps, 'approval_delete', error);
  if (count === 0) throw new HttpError(404, TEXT.noPre);
  await audit(deps, {
    actor_id: callerId,
    action: 'account.cancel_pre_approve',
    target_type: 'admin_approvals',
    target_id: maskEmail(email),
    center_id: null,
    summary: `사전 등록 취소: ${maskEmail(email)}`,
    meta: { email: maskEmail(email) },
  });
  return { status: 200, body: { ok: true } };
}

async function approveRequest(deps: Deps, callerId: string, body: Record<string, unknown>): Promise<Result> {
  const email = normEmail(body.email);
  if (!email) throw new HttpError(400, TEXT.email);
  const row = await deps.getApproval(email);
  if (row?.status !== 'pending' || !row.user_id) throw new HttpError(404, TEXT.noPending);
  const name = body.name === undefined || body.name === null || body.name === '' ? row.name : text(body.name, 50);
  if (!name) throw new HttpError(400, TEXT.name);
  const rc = await roleAndCenter(deps, body.role, body.center_id, body.center_ids, await centersReady(deps));
  const admin = await promote(deps, row.user_id, { name, ...rc }, email, 'pending', true);
  await audit(deps, joined(callerId, 'account.approve', admin, email));
  return { status: 200, body: { status: 'approved', admin } };
}

async function rejectRequest(deps: Deps, callerId: string, body: Record<string, unknown>): Promise<Result> {
  const email = normEmail(body.email);
  if (!email) throw new HttpError(400, TEXT.email);
  const { count, error } = await deps.updateApproval(email, 'pending', { status: 'rejected', reviewed_by: callerId });
  if (error) dbFail(deps, 'approval_update', error);
  if (count === 0) throw new HttpError(404, TEXT.noPending);
  await audit(deps, {
    actor_id: callerId,
    action: 'account.reject',
    target_type: 'admin_approvals',
    target_id: maskEmail(email),
    center_id: null,
    summary: `권한 요청 거절: ${maskEmail(email)}`,
    meta: { email: maskEmail(email) },
  });
  return { status: 200, body: { ok: true } };
}

async function targetAdmin(deps: Deps, userId: unknown): Promise<AdminRow> {
  if (typeof userId !== 'string' || !UUID_RE.test(userId)) throw new HttpError(400, TEXT.target);
  const row = await deps.getAdmin(userId);
  if (!row) throw new HttpError(404, TEXT.notAdmin);
  return row;
}

async function updateAdmin(deps: Deps, callerId: string, body: Record<string, unknown>): Promise<Result> {
  const target = await targetAdmin(deps, body.user_id);
  const ready = await centersReady(deps);
  const patch: Partial<Pick<AdminRow, 'name' | 'role' | 'center_id'>> = {};
  if (body.name !== undefined) {
    const name = text(body.name, 50);
    if (!name) throw new HttpError(400, TEXT.name);
    patch.name = name;
  }
  if (body.role !== undefined && body.role !== 'owner' && body.role !== 'manager') throw new HttpError(400, TEXT.role);
  const nextRole: Role = (body.role as Role | undefined) ?? target.role;
  const roleChanges = nextRole !== target.role;

  if (roleChanges) {
    if (target.is_master) throw new HttpError(403, TEXT.masterRole);
    if (target.id === callerId && nextRole === 'manager') throw new HttpError(400, TEXT.selfDemote);
    if (nextRole === 'manager' && target.is_active && (await deps.countActiveOwners()) <= 1) throw new HttpError(400, TEXT.lastOwner);
    patch.role = nextRole;
  }

  // 더 맡은 센터(묶음 MC 가 있는 DB 에서만): 지금 값 · 바랄 값(center_ids 가 없으면 지금 값 그대로 — 예전 화면)
  const hadExtra = ready ? await extraOf(deps, target.id) : [];
  let wantExtra: string[] = [];
  if (nextRole === 'owner') {
    if (body.center_id !== undefined && body.center_id !== null && body.center_id !== '') throw new HttpError(400, TEXT.ownerCenter);
    if (Array.isArray(body.center_ids) && body.center_ids.length > 0) throw new HttpError(400, TEXT.ownerCenter);
    if (roleChanges || target.center_id !== null) patch.center_id = null;
  } else if (body.center_id !== undefined || body.center_ids !== undefined || roleChanges) {
    const c = await centersFrom(deps, body.center_id, body.center_ids, ready, target.role === 'manager' ? target.center_id : null);
    if (roleChanges || c.center_id !== target.center_id) patch.center_id = c.center_id;
    // 센터 관리자가 되는 사람(총괄 → 센터)은 예전 줄을 되살리지 않는다 — 보낸 목록만
    wantExtra = c.extra ?? (roleChanges ? [] : hadExtra.filter((x) => x !== c.center_id));
  } else {
    wantExtra = hadExtra.filter((x) => x !== target.center_id);
  }
  const primary = nextRole === 'manager' ? (patch.center_id ?? target.center_id) : null;
  const extrasChange = ready && !sameSet(nextRole === 'manager' ? wantExtra : [], hadExtra);

  if (Object.keys(patch).length === 0 && !extrasChange) throw new HttpError(400, TEXT.nothing);
  const setCenters = async (centers: string[]): Promise<DbError | null> =>
    deps.setCenters!(target.id, centers).catch(() => ({ code: 'throw' }));

  if (ready && nextRole === 'manager' && !roleChanges && extrasChange) {
    // 센터 관리자 그대로: 맡은 센터 전체를 한 거래로 먼저 맞춘다(빼는 센터가 실패로 남지 않게).
    // 맞추기 함수(admin_centers_set)는 대표 센터를 스스로 정한다 — 지금 대표 센터가 목록에 있으면 그대로, 없으면 센터 차례 첫 센터.
    // 고른 대표 센터가 그와 다르면 대표 센터만 고친 뒤 한 번 더 맞춘다(그래야 그 센터가 더 맡은 센터 줄에서 빠지고 DB 가 고른 센터가 더 맡은 센터로 남는다).
    // admins.center_id 를 맞추기 뒤에 그냥 덮어쓰면 센터 1곳이 사라지고 대표 센터와 같은 줄이 남는다(PR #257 채점 막음 1).
    const set = [primary as string, ...wantExtra];
    const failed = await setCenters(set);
    if (failed) dbFail(deps, 'centers_set', failed);
    const { center_id: wantPrimary, ...rest } = patch;
    const primaryMoves = wantPrimary !== undefined && wantPrimary !== null;
    const update = primaryMoves ? { ...rest, center_id: wantPrimary } : rest;
    if (Object.keys(update).length) {
      const error = await deps.updateAdmin(target.id, update);
      if (error) dbFail(deps, 'admin_update', error);
    }
    if (primaryMoves) {
      const again = await setCenters(set);
      if (again) {
        deps.log?.(`centers_set:${again.code ?? 'unknown'}`);
        throw new HttpError(500, TEXT.centersFailed);
      }
    }
  } else {
    const error = Object.keys(patch).length ? await deps.updateAdmin(target.id, patch) : null;
    if (error) dbFail(deps, 'admin_update', error);
    if (extrasChange) {
      // 총괄 → 센터: 대표 센터로 먼저 바꾼 뒤 더 맡을 센터(실패하면 대표 센터만 — 권한이 적은 쪽이라 알리고 끝냄)
      // 센터 → 총괄: 더 맡은 센터 줄을 지움(총괄은 그 줄을 보지 않으므로 실패해도 권한은 그대로 — 기록만)
      const failed = await setCenters(nextRole === 'manager' ? [primary as string, ...wantExtra] : []);
      if (failed) {
        deps.log?.(`centers_set:${failed.code ?? 'unknown'}`);
        if (nextRole === 'manager') throw new HttpError(500, TEXT.centersFailed);
      }
    }
  }
  const changes = [
    patch.name !== undefined ? '이름' : '',
    patch.role !== undefined ? `권한 → ${ROLE_TEXT[patch.role]}` : '',
    (patch.center_id !== undefined && patch.center_id !== null) || (extrasChange && nextRole === 'manager') ? '소속 센터' : '',
  ].filter(Boolean);
  const centersNow = nextRole === 'manager' ? allCenters('manager', primary, ready ? wantExtra : hadExtra) : [];
  await audit(deps, {
    actor_id: callerId,
    action: 'account.update',
    target_type: 'admins',
    target_id: target.id,
    center_id: patch.center_id === undefined ? target.center_id : patch.center_id,
    summary: `관리자 정보 변경: ${patch.name ?? target.name}${changes.length ? ` (${changes.join(', ')})` : ''}`,
    meta: { fields: [...Object.keys(patch), ...(extrasChange ? ['center_ids'] : [])].sort(), role: nextRole, ...(centersNow.length > 1 || extrasChange ? { center_ids: centersNow } : {}) },
  });
  return { status: 200, body: { ok: true } };
}

async function setActive(deps: Deps, callerId: string, body: Record<string, unknown>, active: boolean): Promise<Result> {
  const target = await targetAdmin(deps, body.user_id);
  if (target.id === callerId) throw new HttpError(400, TEXT.selfDisable);
  if (!active) {
    if (target.is_master) throw new HttpError(403, TEXT.masterDisable);
    if (target.role === 'owner' && target.is_active && (await deps.countActiveOwners()) <= 1) throw new HttpError(400, TEXT.lastOwner);
    // 먼저 권한을 끊고(RLS 0초 차단) 그다음 로그인 차단
    const error = await deps.updateAdmin(target.id, { is_active: false });
    if (error) dbFail(deps, 'admin_update', error);
    const banError = await deps.setBan(target.id, true);
    // 권한은 이미 끊었다(is_active false) — 로그인 차단이 실패해도 비활성화는 적는다
    await audit(deps, activeEntry(callerId, target, false));
    if (banError) {
      deps.log?.(`ban:${banError.code ?? 'unknown'}`);
      throw new HttpError(500, TEXT.banFailed);
    }
    return { status: 200, body: { ok: true } };
  }
  // 다시 활성: 로그인 차단을 먼저 풀고 권한을 켠다(중간에 실패해도 권한 없는 쪽으로 남음)
  const banError = await deps.setBan(target.id, false);
  if (banError) {
    deps.log?.(`unban:${banError.code ?? 'unknown'}`);
    throw new HttpError(500, TEXT.failed);
  }
  const error = await deps.updateAdmin(target.id, { is_active: true });
  if (error) dbFail(deps, 'admin_update', error);
  await audit(deps, activeEntry(callerId, target, true));
  return { status: 200, body: { ok: true } };
}

function activeEntry(callerId: string, target: AdminRow, active: boolean): AuditEntry {
  return {
    actor_id: callerId,
    action: active ? 'account.enable' : 'account.disable',
    target_type: 'admins',
    target_id: target.id,
    center_id: target.center_id,
    summary: `관리자 ${active ? '다시 활성화' : '비활성화'}: ${target.name} (${ROLE_TEXT[target.role]})`,
    meta: { role: target.role },
  };
}

const OWNER_ACTIONS = new Set(['list', 'pre_approve', 'cancel_pre_approve', 'approve_request', 'reject_request', 'update', 'disable', 'enable']);

export async function handle(input: HandleInput, deps: Deps): Promise<Result> {
  try {
    if (input.method !== 'POST') return { status: 405, body: { error: 'POST 만 받습니다.' } };
    const authorization = input.authorization ?? '';
    if (!/^Bearer \S+$/.test(authorization)) throw new HttpError(401, TEXT.login);
    const user = await deps.getCaller(authorization);
    if (!user || typeof user.id !== 'string' || !UUID_RE.test(user.id)) throw new HttpError(401, TEXT.expired);

    const body = (input.body && typeof input.body === 'object' && !Array.isArray(input.body) ? input.body : {}) as Record<string, unknown>;
    const action = body.action;

    if (action === 'claim') return await claim(deps, user);
    if (action === 'request_access') return await requestAccess(deps, user, body);

    if (typeof action !== 'string' || (!OWNER_ACTIONS.has(action) && action !== 'invite')) throw new HttpError(400, TEXT.unknown);
    const caller = await deps.getAdmin(user.id);
    if (!caller || caller.role !== 'owner' || !caller.is_active || isBanned(user, deps.now())) throw new HttpError(403, TEXT.ownerOnly);

    switch (action) {
      case 'list':
        return await listAll(deps);
      case 'pre_approve':
        return await preApprove(deps, user.id, body);
      case 'cancel_pre_approve':
        return await cancelPreApprove(deps, user.id, body);
      case 'approve_request':
        return await approveRequest(deps, user.id, body);
      case 'reject_request':
        return await rejectRequest(deps, user.id, body);
      case 'update':
        return await updateAdmin(deps, user.id, body);
      case 'disable':
        return await setActive(deps, user.id, body, false);
      case 'enable':
        return await setActive(deps, user.id, body, true);
      default:
        // 'invite'(예전 화면) — 메일 초대는 없앴다
        throw new HttpError(400, TEXT.inviteGone);
    }
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
    deps.log?.('internal');
    return { status: 500, body: { error: TEXT.failed } };
  }
}
