/**
 * 이 탭(sessionStorage)에 잠시 남기는 관리자 자료 — 탭을 닫으면 사라지고, 로그아웃(이 탭 · 다른 탭)하면 지운다(채점 #269 권고 R1).
 *   - 저장하지 못한 예약 메모(submissions.ts, 관리자 점검 1219 A-6)
 *   - 방금 한 묶음 참석 · 불참 표시의 되돌리기 기록(screens/inbox-tools.ts — id · 표시 전 상태만)
 * 열쇠에는 관리자 id 를 넣는다 — 같은 탭에서 다른 관리자가 로그인해도 앞사람 것을 되살리지 않는다.
 */
export const MEMO_DRAFT = 'weiz.admin.memo-draft.';
export const BULK_KEEP = 'weiz.admin.bulk.';
const PREFIXES = [MEMO_DRAFT, BULK_KEEP];

export function readKeep(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** value null 이면 지운다. 남겼으면 true */
export function writeKeep(key: string, value: string | null): boolean {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** 로그아웃 때: 이 탭에 남긴 메모 · 묶음 표시 기록을 모두 지운다 */
export function forgetSessionKeeps(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && PREFIXES.some((p) => k.startsWith(p))) keys.push(k);
    }
    for (const k of keys) sessionStorage.removeItem(k);
  } catch {
    // 저장소를 못 쓰면 남기지도 못했다.
  }
}
