/**
 * 관리자 계정 함수(supabase/functions/invite-admin) 호출부.
 * Auth 관리자 API 는 브라우저 키로 부를 수 없으므로 Edge Function 이 대신하고,
 * 함수는 호출한 사람이 owner 인지 admins 에서 다시 확인한다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { plainServerText } from './dom.ts';

export const FUNCTION_NAME = 'invite-admin';
/**
 * 기다리는 시간. 초대는 Auth 가 메일을 보내느라 몇 초 걸린다(예전에는 연결 공통 10초에 묶여 있었음).
 * 연결의 서버 함수 바닥 제한(../supabase.ts FUNCTION_TIMEOUT_MS 160초)보다 짧게 — 넘으면 ACCOUNTS_LATE_TEXT.
 */
export const ACCOUNTS_WAIT_MS = 30_000;
/** 늦음 안내: 서버가 이미 처리했을 수 있어 목록을 먼저 보게 한다 */
export const ACCOUNTS_LATE_TEXT = '응답이 늦어 멈췄습니다. 처리됐을 수 있으니 목록을 새로 고쳐 확인한 뒤 다시 해 주세요.';

export interface AccountRow {
  id: string;
  name: string;
  role: 'owner' | 'manager';
  center_id: string | null;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  invited_at: string | null;
  confirmed: boolean;
  disabled: boolean;
}

export type AccountRequest =
  | { action: 'list' }
  | { action: 'invite'; email: string; name: string; center_id: string; redirect_to: string }
  | { action: 'update'; user_id: string; name?: string; center_id?: string }
  | { action: 'disable'; user_id: string }
  | { action: 'enable'; user_id: string };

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
    if (context.status === 404) return '관리자 계정 함수가 아직 배포되지 않았습니다(invite-admin).';
  }
  const msg = (error as { message?: string }).message ?? '';
  if (/Failed to send|fetch/i.test(msg)) return '관리자 계정 함수에 연결하지 못했습니다. 배포 여부와 인터넷 연결을 확인하세요.';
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
