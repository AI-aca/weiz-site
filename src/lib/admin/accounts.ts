/**
 * 관리자 계정 함수(supabase/functions/invite-admin) 호출부 — Google 계정 권한 승인(Item 149).
 * Auth 관리자 API 는 브라우저 키로 부를 수 없으므로 Edge Function 이 대신하고,
 * 함수는 호출한 사람이 활성 총괄 관리자(owner)인지 admins 에서 다시 확인한다.
 * 로그인 화면의 claim · request_access 는 로그인한 Google 계정이면 누구나 부른다(함수가 Google 계정인지 확인).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { plainServerText } from './dom.ts';

export const FUNCTION_NAME = 'invite-admin';
/**
 * 기다리는 시간. 목록은 관리자마다 Auth 를 한 번씩 읽어 몇 초 걸릴 수 있다(예전에는 연결 공통 10초에 묶여 있었음).
 * 연결의 서버 함수 바닥 제한(../supabase.ts FUNCTION_TIMEOUT_MS 160초)보다 짧게 — 넘으면 ACCOUNTS_LATE_TEXT.
 */
export const ACCOUNTS_WAIT_MS = 30_000;
/** 늦음 안내: 서버가 이미 처리했을 수 있어 목록을 먼저 보게 한다 */
export const ACCOUNTS_LATE_TEXT = '응답이 늦어 멈췄습니다. 처리됐을 수 있으니 목록을 새로 고침해 확인한 뒤 다시 시도하세요.';

export type AdminRole = 'owner' | 'manager';

/** list 의 관리자 한 줄(함수 AccountView) */
export interface AccountRow {
  id: string;
  name: string;
  role: AdminRole;
  center_id: string | null;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  /** 최초 마스터(권한 변경 · 비활성화 불가). 묶음 GA 적용 전 함수면 없음 */
  is_master?: boolean;
  is_active?: boolean;
  /** 맡은 센터 전체(대표 센터 포함, Item 166). 예전 함수면 없음 — center_id 하나로 본다 */
  center_ids?: string[];
  /** 비활성(is_active false) 또는 Auth 차단 중 */
  disabled: boolean;
}

/** list 의 승인 대기 · 사전 등록 한 줄(함수 ApprovalView) */
export interface ApprovalRow {
  email: string;
  name: string;
  role: AdminRole | null;
  center_id: string | null;
  /** 맡을 센터 전체(대표 센터 포함, Item 166). 예전 함수면 없음 */
  center_ids?: string[];
  created_at: string | null;
  updated_at: string | null;
}

export interface AccountList {
  admins: AccountRow[];
  pre_approved: ApprovalRow[];
  pending: ApprovalRow[];
  /** DB 에 여러 센터 묶음(MC)이 있어 센터 관리자에게 센터를 여러 곳 줄 수 있나. 없거나 false 면 센터 1곳만 고르는 칸(지금과 같음) */
  multi_center?: boolean;
}

/** claim 응답(로그인 직후 — 함수가 사전 등록이면 바로 관리자로 넣는다) */
export type ClaimResult =
  | { status: 'approved'; admin: { id: string; name: string; role: AdminRole; center_id: string | null; is_master: boolean } }
  | { status: 'disabled' }
  | { status: 'pending' | 'rejected'; email: string }
  | { status: 'unregistered'; email: string; suggested_name?: string | null };

export type AccountRequest =
  | { action: 'list' }
  | { action: 'claim' }
  | { action: 'request_access'; name?: string }
  | { action: 'pre_approve'; email: string; name: string; role: AdminRole; center_id: string | null; center_ids?: string[] }
  | { action: 'cancel_pre_approve'; email: string }
  | { action: 'approve_request'; email: string; name?: string; role: AdminRole; center_id: string | null; center_ids?: string[] }
  | { action: 'reject_request'; email: string }
  | { action: 'update'; user_id: string; name?: string; role?: AdminRole; center_id?: string | null; center_ids?: string[] }
  | { action: 'disable'; user_id: string }
  | { action: 'enable'; user_id: string };

/** 화면 표기(원장님 결정 2026-12-17): DB 값 owner/manager 는 그대로, 화면은 "총괄 관리자" / "센터 관리자" */
export const OWNER_LABEL = '총괄 관리자';
export const MANAGER_LABEL = '센터 관리자';

/** 관리자 한 사람의 역할 표기: 총괄 관리자, 또는 "{센터명} 관리자" */
export function roleLabel(role: AdminRole, centerName: string): string {
  return role === 'owner' ? OWNER_LABEL : `${centerName} 관리자`;
}

/** 관리자 카드의 꼬리표: 역할 · 마스터 · 비활성 · 나(차례 고정) */
export function accountBadges(a: Pick<AccountRow, 'role' | 'is_master' | 'disabled'>, centerName: string, self: boolean): string[] {
  const out = [roleLabel(a.role, centerName)];
  if (a.is_master) out.push('마스터');
  if (a.disabled) out.push('비활성');
  if (self) out.push('나');
  return out;
}

/** 권한 · 비활성화 단추를 숨길 계정: 나 자신(실수로 자기 권한을 끊지 않게)과 마스터(함수 · DB 도 막음) */
export function isProtected(a: Pick<AccountRow, 'id' | 'is_master'>, selfId: string): boolean {
  return a.id === selfId || Boolean(a.is_master);
}

/** 승인 · 사전 등록 · 권한 저장 때 보낼 역할 · 센터. 총괄 관리자는 센터 없음(null), 센터 관리자는 센터 필수 */
export function grantTarget(role: string, centerId: string): { role: AdminRole; center_id: string | null } | null {
  if (role === 'owner') return { role: 'owner', center_id: null };
  if (role === 'manager' && centerId) return { role: 'manager', center_id: centerId };
  return null;
}

/**
 * 여러 센터 고르기(묶음 MC 가 있는 DB, Item 166)에서 보낼 역할 · 센터.
 * 대표 센터(center_id) = 지금 대표 센터가 고른 목록에 있으면 그대로, 없으면 고른 첫 센터(센터 차례). center_ids 는 대표 센터 포함 전체.
 * 총괄 관리자는 센터 없음, 센터 관리자는 1곳 이상 필수.
 */
export function grantTargetMulti(
  role: string,
  centerIds: readonly string[],
  primary: string | null = null,
): { role: AdminRole; center_id: string | null; center_ids?: string[] } | null {
  if (role === 'owner') return { role: 'owner', center_id: null };
  if (role !== 'manager' || centerIds.length === 0) return null;
  const head = primary && centerIds.includes(primary) ? primary : centerIds[0];
  return { role: 'manager', center_id: head, center_ids: [head, ...centerIds.filter((id) => id !== head)] };
}

/** 맡은 센터 전체(예전 함수 응답이면 center_id 하나) */
export function centersOf(r: { role: AdminRole | null; center_id: string | null; center_ids?: readonly string[] }): string[] {
  if (r.role === 'owner') return [];
  if (r.center_ids?.length) return [...r.center_ids];
  return r.center_id ? [r.center_id] : [];
}

/** 두 센터 목록이 같은가(차례 무시) */
export function sameCenters(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 사전 등록 칸 검사: [칸 이름, 글] 목록(비면 통과). 칸 이름은 email · name · center */
export function preApproveProblems(v: { email: string; name: string; role: string; center_id: string }): ['email' | 'name' | 'center', string][] {
  const out: ['email' | 'name' | 'center', string][] = [];
  if (!EMAIL_RE.test(v.email.trim())) out.push(['email', 'Google 계정 이메일 주소를 확인하세요.']);
  if (!v.name.trim()) out.push(['name', '이름을 적으세요.']);
  if (v.role !== 'owner' && !v.center_id) out.push(['center', '소속 센터를 고르세요.']);
  return out;
}

/** 로그인 화면 안내(claim · request_access 결과). 이 글을 보인 뒤 바로 로그아웃한다 */
export const CLAIM_TEXT = {
  pending: '이미 승인 대기 중입니다. 다시 요청하지 않아도 됩니다. 총괄 관리자에게 어느 센터에서 일하는지 알려 주고, 승인된 뒤 다시 로그인하세요.',
  rejected: '승인이 거절된 계정입니다. 총괄 관리자에게 문의하세요.',
  disabled: '비활성화된 계정입니다. 총괄 관리자에게 문의하세요.',
  requested: '승인 요청을 보냈습니다. 총괄 관리자에게 어느 센터에서 일하는지 알려 주세요. 승인되면 이 화면에서 다시 로그인해 들어옵니다(승인 알림은 따로 가지 않습니다).',
} as const;

/**
 * OAuth 복귀 주소의 오류(#error=…&error_description=… 또는 ?error=…)를 쉬운 한국어로. 오류가 없으면 null.
 * 영어 원문은 화면에 보이지 않는다(부르는 쪽이 콘솔에만 남긴다).
 */
export function oauthErrorText(search: string, hash: string): string | null {
  const q = new URLSearchParams(search);
  const hq = new URLSearchParams(hash.replace(/^#/, ''));
  const code = hq.get('error') ?? q.get('error');
  const desc = hq.get('error_description') ?? q.get('error_description');
  if (!code && !desc) return null;
  // 비활성화된 계정(서버가 로그인을 막음)도 error 는 access_denied 로 온다 — 취소한 것으로 말하지 않는다
  if ((hq.get('error_code') ?? q.get('error_code')) === 'user_banned' || /user is banned/i.test(desc ?? '')) return CLAIM_TEXT.disabled;
  if (code === 'access_denied' && !/signups? not allowed/i.test(desc ?? '')) return 'Google 로그인을 취소했습니다. 다시 하려면 아래 단추를 누르세요.';
  if (/signups? not allowed/i.test(desc ?? '')) return '이 Google 계정으로는 로그인할 수 없습니다. 총괄 관리자에게 문의하세요.';
  return 'Google 로그인을 마치지 못했습니다. 잠시 뒤 다시 시도하세요.';
}

async function messageOf(error: unknown): Promise<string> {
  const context = (error as { context?: unknown }).context;
  if (context instanceof Response) {
    try {
      const body = (await context.clone().json()) as { error?: string };
      // 함수의 한국어 글은 그대로, 영어 원문(뒤에 붙은 것 포함)은 콘솔에만(../dom.ts plainServerText)
      if (body.error) return plainServerText(body.error);
    } catch {
      // JSON 이 아닌 응답이면 아래 기본 문구를 쓴다.
    }
    if (context.status === 404) return '관리자 계정 기능이 서버에 아직 없습니다. 사이트 관리 담당자에게 알리세요.';
  }
  const msg = (error as { message?: string }).message ?? '';
  if (/Failed to send|fetch/i.test(msg)) return '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.';
  return msg ? plainServerText(msg) : '요청을 처리하지 못했습니다.';
}

export async function callAccounts<T>(supabase: SupabaseClient, body: AccountRequest, waitMs: number = ACCOUNTS_WAIT_MS): Promise<T> {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, waitMs);
  try {
    const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, { body, signal: ctrl.signal });
    if (error) throw new Error(timedOut ? ACCOUNTS_LATE_TEXT : await messageOf(error));
    return data as T;
  } catch (e) {
    throw timedOut ? new Error(ACCOUNTS_LATE_TEXT) : e;
  } finally {
    clearTimeout(timer);
  }
}
