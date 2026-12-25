/**
 * 예약 완전 삭제(Item 160 두 단계 중 2단계) — 예약함 상세 맨 아래 [완전 삭제]. 1단계 숨기기는 ./inquiry-hide.ts.
 *
 * 누가 완전 삭제하나: 총괄 관리자만(원장님 답 2026-12-18 00:40 "총괄 관리자만", 00:45 "'진짜 지우기(완전 삭제)'는 관리자만"). 숨긴 예약 · 보이는 예약 모두
 * (삭제 요청이 오면 즉시 파기 — 개인정보처리방침). 이 파일의 INQUIRY_DELETE_RULE 한 곳에서 정한다.
 *   - 'owner'(지금 값): 총괄 관리자만. 화면은 센터 관리자에게 단추를 보이지 않는다. DB 도 막으려면 supabase/inquiries-delete.sql(묶음 ID — 지우기만 is_owner())을
 *     적용한다. 적용 전 DB(정책 inq_manage — 센터 관리자도 자기 센터 지우기 허용)에서도 화면은 그대로 동작한다.
 *   - 'center': 센터 관리자도 자기 센터 예약을 지운다. 지금 DB 정책(inq_manage) 그대로이므로 묶음 ID 는 적용하지 않는다.
 *
 * 지우기 결과는 서로 다른 쉬운 말로 알린다(지운 줄 수로 가린다 — RLS 가 막으면 오류가 아니라 0줄이다):
 *   지움(1줄) · 권한 밖(0줄인데 아직 읽힘, 또는 42501) · 이미 지워짐(0줄이고 읽어도 없음) · 회선(서버에 닿지 못함) · 그 밖(서버 글).
 * 활동 로그는 DB 트리거(supabase/audit-logs.sql audit_row_change)가 inquiry.delete 로 적는다 — 요약은 "예약(종류) 삭제", 이름 · 연락처 · 메모는 넣지 않는다.
 * 예약을 가리키는 외래 키는 없다(다른 표의 줄이 함께 지워지거나 지우기가 막히지 않는다). 예약이 가리키는 설명회(event_id)는 그대로 남는다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
// .ts 확장자: 단위 시험(node 형 지우기)이 바로 읽는다(dom.ts 와 같음)
import { errorText } from './dom.ts';
import { managesCenter } from './my-centers.ts';

export type InquiryDeleteRule = 'owner' | 'center';

/** 총괄 관리자만(원장님 답 2026-12-18). 바꾸면 docs/08 · supabase/inquiries-delete.sql 머리말도 함께 맞춘다 */
export const INQUIRY_DELETE_RULE: InquiryDeleteRule = 'owner';

/** 이 관리자에게 [완전 삭제]를 보이는가(DB 가 마지막으로 막는다 — 화면은 보이기만 정한다) */
export function canDeleteInquiry(
  admin: { role: string; center_id: string | null; center_ids?: readonly string[] },
  rowCenter: string | null,
  rule: InquiryDeleteRule = INQUIRY_DELETE_RULE,
): boolean {
  if (admin.role === 'owner') return true;
  // 센터 관리자: 맡은 센터(대표 · 더 맡은 센터 — 묶음 MC)의 예약만
  return rule === 'center' && admin.role === 'manager' && !!rowCenter && managesCenter({ ...admin, role: 'manager' }, rowCenter);
}

export const INQUIRY_DELETE_TEXT = {
  // 지우는 말은 글 · 설명회 [지우기]와 같은 낱말 — 숨기기와 구별하려 "완전히"를 붙인다(화면 통일 점검 1219 E-2)
  button: '완전히 지우기',
  help: '완전히 지우면 되돌릴 수 없습니다. 지워 달라는 요청을 받았을 때 씁니다.',
  /** 확인 창: 예약자 이름 · 접수 일시 · "되돌릴 수 없습니다"(실수 방지 — 완전 삭제만 확인 창) */
  confirm: (name: string, received: string) => `${name} 님의 예약(접수 ${received})을 완전히 지울까요?\n되돌릴 수 없습니다.`,
  done: (name: string) => `${name} 님의 예약을 완전히 지웠습니다.`,
  denied: (rule: InquiryDeleteRule = INQUIRY_DELETE_RULE) =>
    rule === 'owner'
      ? '지우지 못했습니다. 완전히 지우기는 총괄 관리자만 할 수 있습니다.'
      : '지우지 못했습니다. 자기 센터 예약만 완전히 지울 수 있습니다.',
  gone: '이미 지워진 예약입니다. 목록을 새로 불러왔습니다.',
  network: '서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 누르세요. 지워졌는지는 목록을 새로 불러와 확인하세요.',
} as const;

export type InquiryDeleteOutcome =
  | { kind: 'deleted' }
  | { kind: 'denied' }
  | { kind: 'gone' }
  | { kind: 'network' }
  | { kind: 'error'; message: string };

type DbError = { message?: string; code?: string } | null | undefined;

const isNetwork = (e: DbError) => /Failed to fetch|NetworkError|Load failed|aborted|timeout/i.test(e?.message ?? '');
const isDenied = (e: DbError) => e?.code === '42501' || /row-level security|permission denied/i.test(e?.message ?? '');

function fromError(e: DbError): InquiryDeleteOutcome {
  if (isNetwork(e)) return { kind: 'network' };
  if (isDenied(e)) return { kind: 'denied' };
  return { kind: 'error', message: errorText(e) };
}

/**
 * 한 줄 지우기. 지운 줄을 돌려받아(.select('id')) 0줄이면 다시 읽어 까닭을 가린다:
 * 아직 읽히면 권한 밖(RLS 가 지우기만 막음 — 묶음 ID 적용 뒤 센터 관리자 · 꺼진 계정), 없으면 이미 지워짐.
 */
export async function deleteInquiry(supabase: SupabaseClient, id: string): Promise<InquiryDeleteOutcome> {
  const del = await supabase.from('inquiries').delete().eq('id', id).select('id');
  if (del.error) return fromError(del.error);
  if ((del.data ?? []).length > 0) return { kind: 'deleted' };
  const again = await supabase.from('inquiries').select('id').eq('id', id).maybeSingle();
  if (again.error) return fromError(again.error);
  return again.data ? { kind: 'denied' } : { kind: 'gone' };
}

/** 결과 → 화면 글(지움은 알림 띠, 나머지는 상세 창의 단추 아래) */
export function deleteOutcomeText(outcome: InquiryDeleteOutcome, name: string, rule: InquiryDeleteRule = INQUIRY_DELETE_RULE): string {
  switch (outcome.kind) {
    case 'deleted':
      return INQUIRY_DELETE_TEXT.done(name);
    case 'denied':
      return INQUIRY_DELETE_TEXT.denied(rule);
    case 'gone':
      return INQUIRY_DELETE_TEXT.gone;
    case 'network':
      return INQUIRY_DELETE_TEXT.network;
    default:
      return outcome.message;
  }
}
