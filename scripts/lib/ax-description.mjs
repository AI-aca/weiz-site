/**
 * 브라우저 시험 도구(사이트 코드와 무관): Chrome 접근성 트리가 계산한 칸 설명(accessible description) —
 * 화면 읽기 프로그램이 칸에 들어갈 때 읽는 글. aria-describedby 가 가리키는 숨긴 상자의 글자까지 읽히는지 볼 때 쓴다.
 *
 * 예약 양식 시험(src/components/forms/tests/forms.e2e.ts)과 창 안 예약 시험(src/components/posts/tests/reserve.e2e.mjs)이
 * 함께 쓴다(PR #262 채점 권고 — 두 곳에 같은 함수가 있었다, 다듬기 7차).
 *
 *   import { axDescription } from '<상대 경로>/scripts/lib/ax-description.mjs';
 *   const desc = await axDescription(page, '[name="preferred_date"]');
 */

/**
 * @param {import('playwright').Page} page
 * @param {string} selector 처음 맞는 요소 하나
 * @returns {Promise<string>} 설명이 없으면 ''
 */
export async function axDescription(page, selector) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
    return String(nodes[0]?.description?.value ?? '');
  } finally {
    await cdp.detach();
  }
}
