/**
 * 사진 묶음 칸 모양(6칸 격자 — PostArticle.astro .post-bundle). 빌드(post-body.ts bundleLayout)와 방문자 화면에서 못 불러온 사진을 뺀 뒤
 * 칸을 다시 나눌 때(components/posts/img-hide.ts)가 같은 규칙을 쓴다. 이 파일은 작게 둔다(글 화면 첫 JS 에 들어감).
 *   2장: 반 · 반   4장: 2×2   3장: 360px 위 1장 크게 + 아래 2칸 / 768px 이상 3칸 한 줄
 *   5장 이상: 한 줄 3칸. 3으로 나눈 나머지가 2면 앞 2장, 1이면 앞 4장을 반 칸으로(끝 줄이 비지 않게).
 */

/** 칸 모양: third 3분의 1 · half 반 · lead(3장 묶음 첫 장: 휴대폰 전체 폭, 768 이상 3분의 1) · pair(3장 묶음 나머지: 휴대폰 반, 768 이상 3분의 1) */
export type BundleCell = 'third' | 'half' | 'lead' | 'pair';

export function bundleCells(n: number): BundleCell[] {
  if (n === 3) return ['lead', 'pair', 'pair'];
  if (n <= 4) return Array.from({ length: n }, () => 'half');
  const halves = n % 3 === 2 ? 2 : n % 3 === 1 ? 4 : 0;
  return Array.from({ length: n }, (_, i) => (i < halves ? 'half' : 'third'));
}
