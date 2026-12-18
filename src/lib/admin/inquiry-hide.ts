/**
 * 예약 숨기기(Item 160 두 단계 중 1단계 — 원장님 말씀 2026-12-18 00:45 "지우기(삭제) 하면 숨김처리로 안되나?").
 *
 * 두 단계:
 *   ① 숨기기 · 다시 보이기 — 센터 관리자(자기 센터 예약만) · 총괄 관리자. 숨긴 예약은 예약함 기본 목록 · 건수 · 대시보드 "새 예약" 숫자에서 빠지고
 *      DB 에는 그대로 남는다. 누르면 바로 숨기고 목록 위에 [되돌리기]를 보인다(확인 창 없음 — 되돌릴 수 있으므로).
 *   ② 완전 삭제 — 총괄 관리자만, 확인 창(./inquiry-delete.ts). 숨긴 예약 · 보이는 예약 모두.
 * DB: supabase/inquiries-hide.sql(묶음 HV — hidden_at · hidden_by 칸, 시각과 사람은 DB 트리거가 적는다). 누가 숨기나는 고치기 정책(can_manage)이 정한다 —
 *   다른 센터 예약은 0줄. 활동 로그는 audit_row_change 가 inquiry.hide · inquiry.unhide 로 적는다.
 * 묶음 HV 가 없는 DB(칸 없음): 조회 · 고치기가 칸 없음 오류(42703 · PGRST204)로 돌아온다. 화면은 이것을 알아보고 숨기기 단추와 [숨긴 예약 보기]를 감추고
 *   지금처럼 모든 예약을 보이며 쉬운 말 한 줄(notReady)로 알린다.
 * 결과는 바뀐 줄 수로 가린다(RLS 가 막으면 오류가 아니라 0줄): 0줄이면 다시 읽어 없음 = 이미 지워짐, 이미 그 상태 = 이미 숨김/보임, 아니면 권한 밖.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
// .ts 확장자: 단위 시험(node 형 지우기)이 바로 읽는다(dom.ts 와 같음)
import { errorText } from './dom.ts';
import { managesCenter } from './my-centers.ts';

export const HIDDEN_COLUMN = 'hidden_at';

/**
 * 이 관리자에게 [숨기기] · [다시 보이기]를 보이는가: 총괄 관리자 · 그 센터를 맡은 센터 관리자(대표 · 더 맡은 센터 — 묶음 MC.
 * DB 고치기 정책 can_manage 와 같음 — DB 가 마지막으로 막는다)
 */
export function canHideInquiry(admin: { role: string; center_id: string | null; center_ids?: readonly string[] }, rowCenter: string | null): boolean {
  if (admin.role === 'owner') return true;
  return admin.role === 'manager' && !!rowCenter && managesCenter({ ...admin, role: 'manager' }, rowCenter);
}

export const INQUIRY_HIDE_TEXT = {
  hide: '숨기기',
  unhide: '다시 보이기',
  showHidden: '숨긴 예약 보기',
  badge: '숨김',
  help: '숨기면 예약함 목록과 건수에서 빠집니다. 지워지지 않고, [숨긴 예약 보기]에서 다시 보이게 할 수 있습니다.',
  undo: '되돌리기',
  hidden: (name: string) => `${name} 님의 예약을 숨겼습니다.`,
  shown: (name: string) => `${name} 님의 예약을 다시 보이게 했습니다.`,
  count: (n: number, more: boolean) => `숨긴 예약 ${n}건${more ? ' (더 있음)' : ''}`,
  denied: '바꾸지 못했습니다. 자기 센터 예약만 숨기거나 다시 보이게 할 수 있습니다.',
  gone: '이미 지워진 예약입니다. 목록을 새로 불러왔습니다.',
  alreadyHidden: '이미 숨긴 예약입니다. 목록을 새로 불러왔습니다.',
  alreadyShown: '이미 보이는 예약입니다. 목록을 새로 불러왔습니다.',
  network: '서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 누르세요.',
  notReady: '숨기기는 아직 쓸 수 없습니다. 서버 준비가 끝나면 이곳에 [숨긴 예약 보기]가 생깁니다.',
} as const;

type DbError = { message?: string; code?: string } | null | undefined;

/** 묶음 HV 가 없는 DB 의 칸 없음 오류(조회 42703 · 고치기 PGRST204 — 둘 다 글에 칸 이름이 나온다) */
export function isMissingHiddenColumn(e: DbError): boolean {
  if (!e) return false;
  return (e.code === '42703' || e.code === 'PGRST204') && /hidden_(at|by)/.test(e.message ?? '');
}

/**
 * 칸이 있는지 GET 한 번으로 본다(대시보드 건수가 HEAD 라 오류 글을 읽지 못할 때만). true 있음 · false 없음 · null 모름(회선 등 — 부른 쪽이 오류로 다룬다)
 */
export async function hiddenColumnReady(supabase: SupabaseClient): Promise<boolean | null> {
  const { error } = await supabase.from('inquiries').select(HIDDEN_COLUMN).limit(0);
  if (!error) return true;
  return isMissingHiddenColumn(error) ? false : null;
}

export type InquiryHideOutcome =
  | { kind: 'done' }
  | { kind: 'denied' }
  | { kind: 'gone' }
  | { kind: 'already' }
  | { kind: 'network' }
  | { kind: 'notReady' }
  | { kind: 'error'; message: string };

const isNetwork = (e: DbError) => /Failed to fetch|NetworkError|Load failed|aborted|timeout/i.test(e?.message ?? '');
const isDenied = (e: DbError) => e?.code === '42501' || /row-level security|permission denied/i.test(e?.message ?? '');

function fromError(e: DbError): InquiryHideOutcome {
  if (isMissingHiddenColumn(e)) return { kind: 'notReady' };
  if (isNetwork(e)) return { kind: 'network' };
  if (isDenied(e)) return { kind: 'denied' };
  return { kind: 'error', message: errorText(e) };
}

/**
 * 숨기기(hidden = true) · 다시 보이기(false). 지금 상태를 조건으로 걸어(숨기기는 hidden_at is null) 바뀐 줄을 돌려받는다.
 * 보내는 시각은 자리만 채운다 — DB 트리거가 now() · auth.uid() 로 덮어 적는다.
 */
export async function setInquiryHidden(supabase: SupabaseClient, id: string, hidden: boolean): Promise<InquiryHideOutcome> {
  const base = supabase.from('inquiries').update({ [HIDDEN_COLUMN]: hidden ? new Date().toISOString() : null }).eq('id', id);
  const res = await (hidden ? base.is(HIDDEN_COLUMN, null) : base.not(HIDDEN_COLUMN, 'is', null)).select('id');
  if (res.error) return fromError(res.error);
  if ((res.data ?? []).length > 0) return { kind: 'done' };
  const again = await supabase.from('inquiries').select(`id,${HIDDEN_COLUMN}`).eq('id', id).maybeSingle();
  if (again.error) return fromError(again.error);
  if (!again.data) return { kind: 'gone' };
  const nowHidden = (again.data as Record<string, unknown>)[HIDDEN_COLUMN] != null;
  return nowHidden === hidden ? { kind: 'already' } : { kind: 'denied' };
}

/** 결과 → 화면 글(되면 목록 위 되돌리기 줄, 나머지는 상세 창의 단추 아래) */
export function hideOutcomeText(outcome: InquiryHideOutcome, name: string, hidden: boolean): string {
  switch (outcome.kind) {
    case 'done':
      return hidden ? INQUIRY_HIDE_TEXT.hidden(name) : INQUIRY_HIDE_TEXT.shown(name);
    case 'denied':
      return INQUIRY_HIDE_TEXT.denied;
    case 'gone':
      return INQUIRY_HIDE_TEXT.gone;
    case 'already':
      return hidden ? INQUIRY_HIDE_TEXT.alreadyHidden : INQUIRY_HIDE_TEXT.alreadyShown;
    case 'network':
      return INQUIRY_HIDE_TEXT.network;
    case 'notReady':
      return INQUIRY_HIDE_TEXT.notReady;
    default:
      return outcome.message;
  }
}
