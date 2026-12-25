/**
 * 화면을 열어 둔 사이 권한이 거두어졌는가(하루 따라가기 1225 두 번째, 줄기 1).
 * DB 규칙(RLS)은 권한이 없는 고치기를 오류 없이 0줄로 돌려준다 — 그때 "저장했습니다" · "이미 지워진 예약입니다" · "다른 곳에서 먼저 바뀌었습니다"로
 * 잘못 말하지 않게, 0줄이면 자기 계정 줄을 다시 읽어 까닭을 말한다. 화면 글일 뿐이고 막는 일은 DB 가 한다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const ACCESS_TEXT = {
  disabled: '이 계정은 비활성화되어 저장하지 못했습니다. 총괄 관리자에게 문의하세요.',
  center: '이 센터를 맡은 권한이 없어져 저장하지 못했습니다. 총괄 관리자에게 문의하세요.',
  /** 권한은 그대로인데 0줄(줄이 없어졌거나 조건이 맞지 않음) */
  noRow: '저장하지 못했습니다. 새로 고침한 뒤 다시 하세요.',
  notDeleted: '지우지 못했습니다. 이미 지워졌거나 지울 권한이 없습니다. 새로 고침한 뒤 확인하세요.',
} as const;

/** 권한이 거두어졌으면 그 글, 그대로거나 알 수 없으면 null. centerId: 고치려던 줄의 센터(통합 줄이면 null — 계정만 본다) */
export async function accessLostText(supabase: SupabaseClient, centerId?: string | null): Promise<string | null> {
  try {
    const { data: s } = await supabase.auth.getSession();
    const me = s.session?.user.id;
    if (!me) return null;
    const { data, error } = await supabase.from('admins').select('id,role,center_id,is_active').eq('id', me).maybeSingle();
    if (error) return null;
    const row = data as { role?: string; center_id?: string | null; is_active?: boolean } | null;
    if (!row || row.is_active === false) return ACCESS_TEXT.disabled;
    if (row.role === 'owner' || !centerId || row.center_id === centerId) return null;
    const more = await supabase.from('admin_centers').select('center_id').eq('admin_id', me);
    // 표가 없는 DB(묶음 MC 전)는 대표 센터 하나뿐이다. 그 밖의 오류면 단정하지 않는다
    if (more.error) return ['PGRST205', '42P01'].includes(more.error.code ?? '') ? ACCESS_TEXT.center : null;
    return ((more.data ?? []) as { center_id: string }[]).some((r) => r.center_id === centerId) ? null : ACCESS_TEXT.center;
  } catch {
    return null;
  }
}
