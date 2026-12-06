/**
 * 개인정보 모양(전화번호 · 이메일 · 주민번호) — 한 곳에만 둔다.
 * 쓰는 곳: 관리자 공개 버튼 검사(src/lib/admin/publish-check.ts), 품질 채점(scripts/quality/facts.mjs · post-score.mjs).
 * 한쪽만 고쳐 "같은 모양"이 어긋나지 않게 모두 이 모듈에서 가져간다(금지 문구 목록 content-rules.ts 와 같은 방식).
 * 정규식은 g 플래그라 lastIndex 를 품는다 → 부를 때마다 새로 만드는 함수로 내보낸다.
 */

/** 전화번호: 0으로 시작하는 지역·휴대폰 번호(032-123-4567 · 010.1234.5678 · 01012345678). 묶음 1~3 = 앞 · 가운데 · 끝 */
export const phonePattern = (): RegExp => /(?<!\d)(0\d{1,2})[-.\s]?(\d{3,4})[-.\s]?(\d{4})(?!\d)/g;

/** 이메일 주소 */
export const emailPattern = (): RegExp => /[\w.+-]+@[\w-]+\.[\w.]+/g;

/** 주민등록번호 모양(앞 6자리-성별 자리 1~4 + 6자리) */
export const rrnPattern = (): RegExp => /\d{6}-[1-4]\d{6}/g;

/** 전화번호 비교 값(032-123-4567): phonePattern() 의 한 결과에서 */
export function phoneKey(m: RegExpMatchArray | readonly string[]): string {
  return `${m[1]}-${m[2]}-${m[3]}`;
}
