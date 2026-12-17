/**
 * 예약 개인정보 안내 문구 — 한 곳에서 정한다.
 * 예약 동의 묶음(src/components/forms/internal/Consent.astro) · 개인정보처리방침(/privacy/) · 관리자 예약 상세(src/lib/admin/screens/inbox.ts) ·
 * 보관 기간 삭제 SQL(supabase/inquiries-retention.sql)이 같은 값을 쓴다. 두 화면의 보관 기간이 어긋나지 않게 문장을 여기서만 만든다
 * (시험: src/lib/__tests__/privacy.test.ts).
 *
 * 문구: 원장님 위임(2026-12-15, "개인정보 수집에 대한 문구는 유연하게 검색해서 넣어주세요")으로 총괄이 정한 값(docs/11 2절).
 * 근거: 개인정보 보호법 제15조② · 제16조③ · 제22조⑤ · 제22조의2①, 시행령 제16조① · 제17조③3호 · 제17조의2①6호,
 * 개인정보 처리 방법에 관한 고시 제4조(보유 기간을 굵게 표시).
 *
 * 이 파일은 다른 모듈을 import 하지 않는다(node --test 로 바로 시험).
 */

/** 보관 기간(해). 삭제 SQL 의 interval 과 같아야 한다(시험이 본다). */
export const RETENTION_YEARS = 3;

/** 보관 기간의 기산점 + 기간(원장님 확정 2026-12-17: 1년 → 3년) */
export const RETENTION_PERIOD = `예약 접수일로부터 ${RETENTION_YEARS}년`;

/** 처리방침 4절 첫 문장("보관하며" 대신 "보관하고": "며" 는 첫 화면 글꼴 조각 s · k0 밖이라 check:rules perf-budget 이 막는다) */
export const RETENTION_POLICY = `${RETENTION_PERIOD} 동안 보관하고, 기간이 지나거나 삭제를 요청하시면 지체 없이 파기합니다.`;

/** 동의 묶음의 보유·이용 기간(굵게 표시) — 처리방침과 같은 문장 */
export const RETENTION_CONSENT = RETENTION_POLICY;

/** 처리방침 4절 파기 방법(시행령 제16조①) */
export const DESTROY_METHOD = '전자 파일은 복구할 수 없는 방법으로 영구 삭제하고, 종이에 출력한 것은 파쇄하거나 소각합니다.';

/** 수집·이용 목적(동의 묶음 · 처리방침 3절). 홍보 연락 목적은 넣지 않는다. */
export const PURPOSE = '진단 테스트·상담·설명회·간담회·행사 예약 접수, 일정 확인과 안내 연락';

/** 필수 항목 — 모든 예약 종류에서 받는 칸 */
export const REQUIRED_ITEMS: readonly string[] = ['학생 이름', '학교', '학년', '학부모 연락처'];

/** 필수 항목 — 진단 테스트 · 상담에서만 받는 칸(설명회·간담회·행사 참석에는 없음) */
export const SCHEDULE_ITEM = '희망 날짜·시간';

/** 선택 항목 — 진단 테스트 · 상담의 관심 분야 단추와 기타 한 줄 글 칸(설명회·간담회·행사 참석에는 없음) */
export const OPTIONAL_ITEMS: readonly string[] = ['관심 분야(기타 직접 입력 포함)'];

/** 동의를 거부할 권리와 불이익 — 앞 두 문장(모든 종류). action = "예약" */
export function refusalMain(action: string): string {
  return `동의를 거부할 수 있습니다. 필수 항목에 동의하지 않으면 온라인으로 ${action}할 수 없으며, 센터 전화로 문의하실 수 있습니다.`;
}

/** 동의를 거부할 권리 — 뒷문장. 선택 항목이 있는 종류(진단 테스트 · 상담)에서만 보인다(설명회·간담회·행사 참석은 선택 항목 없음) */
export function refusalOptional(action: string): string {
  return `선택 항목은 적지 않아도 ${action}할 수 있습니다.`;
}

/** 동의를 거부할 권리 전문(선택 항목이 있는 종류) */
export function refusalText(action: string): string {
  return `${refusalMain(action)} ${refusalOptional(action)}`;
}

/** 법정대리인(동의 묶음 · 처리방침 6절) — 법 제22조의2①, 시행령 제17조의2①6호(전화로 알리고 동의를 받는 방법) */
export const GUARDIAN_TEXT =
  '학생 정보는 학부모(법정대리인)가 직접 입력하고 동의합니다. 만 14세 미만 학생의 예약은 센터가 예약 확인 전화를 드릴 때 보호자의 동의를 다시 확인합니다.';

/** 관리자 예약 상세의 도움말 한 줄 */
export const GUARDIAN_ADMIN_HINT = '만 14세 미만 학생이면 확인 전화에서 보호자 동의를 다시 여쭙니다.';
