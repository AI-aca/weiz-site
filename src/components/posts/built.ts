/**
 * 정적 글 화면이 있는 글 번호 읽기 — 카드 채우기(client.ts)와 떼어 둔 작은 조각.
 * 통합 메인은 첫 화면에 이것만 받고, 카드 채우기 · 사진 표 · 표 미리보기(client.ts → images · card-table · notice-photo)는
 * 입시정보 칸이 가까워질 때 받는다(AdmissionPosts.astro — 첫 화면 JS 예산 25KB gzip, scripts/check/budget.mjs).
 */

/** data-built="[1,2]" → 정적 페이지가 있는 글 번호 */
export function readBuilt(el: HTMLElement | null): Set<number> {
  try {
    const list = JSON.parse(el?.dataset.built ?? '[]') as unknown;
    return new Set(Array.isArray(list) ? list.filter((n): n is number => Number.isInteger(n)) : []);
  } catch {
    return new Set();
  }
}
