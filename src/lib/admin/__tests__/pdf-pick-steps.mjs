/**
 * 화면 시험이 같이 쓰는 걸음: AI 에 보내기 전 PDF 쪽 고르기(../pdf-pick.ts — PR 391 재작업 (다-1)).
 * 고르는 화면이 뜨지 않고 끝났으면(old = 끝난 화면의 자리) 단언으로 떨어진다 — 기다리다 끝나지 않게.
 */
import assert from 'node:assert/strict';

/** 고르는 화면이 뜰 때까지. 그때까지 나간 요청이 없어야 한다 */
export async function waitPick(page, sent = () => 0) {
  await page.locator('[data-pdf-pick], [data-pdf-face-ask], [data-text-pics-done="doc"], [data-mf-stage="kind"], [data-write-handoff-note], [data-mf-file-error], [data-doc-read-error], [data-text-pics-done], [data-text-pics-error], [data-text-pics-link], [data-mf-error]:not([hidden]):not(:empty)').first().waitFor({ timeout: 90_000 });
  assert.equal(sent(), 0, '확인을 받지 않고 AI 에 보냄');
  assert.equal(await page.locator('[data-pdf-pick]').count(), 1, '그림을 보여 주고 고르게 하는 화면이 없음');
  return page.locator('[data-pdf-pick]');
}

/** drop 에 적은 쪽은 빼기, 나머지 고를 수 있는 쪽은 넣기 → [확인하고 보내기] */
export async function confirmPdf(page, { drop = [], sent } = {}) {
  const box = await waitPick(page, sent);
  for (;;) {
    if (await box.locator('[data-pdf-all="keep"]').count()) await box.locator('[data-pdf-all="keep"]').click();
    for (const p of drop) if (await box.locator(`[data-pdf-page="${p}"] [data-pdf-choose="drop"]`).count()) await box.locator(`[data-pdf-page="${p}"] [data-pdf-choose="drop"]`).click();
    const next = box.locator('[data-pdf-batch="1"]:enabled');
    if (!(await next.count())) break;
    await next.click();
  }
  await box.locator('[data-pdf-pick-send]').click();
}
