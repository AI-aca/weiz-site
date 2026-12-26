/**
 * 구역 이동 뒤 굴리기 시험(CI e2e-posts 갈래의 ui-jump-roll 단계, PR 397 채점의 막는 문제 2026-12-26).
 *
 * 첫 화면에서 #구역 링크로 멀리 간 뒤 위로 끝까지 · 아래로 끝까지 굴린다. 그리기를 미룬 칸(content-visibility: auto)이 어림 높이로 남아 있으면
 * 되올라올 때 실제 높이로 바뀌며 보던 글이 한 번에 1,900px 까지 튀었다. 크롬은 스크롤 고정(overflow-anchor)이 메워 드러나지 않으므로
 * 고정이 없는 사파리 엔진(WebKit)에서도 돌린다.
 *   - WebKit 375 · 390 · 430, Chromium 360 · 1280 × 통합 메인 · 송도 × 메뉴 · [예약하기] · 칩
 * 합격: 굴린 만큼만 움직임. 화면 가운데 요소가 굴린 거리와 TOLERANCE 넘게 다르게 움직이면 튐(나타나는 움직임은 최대 64px)
 *
 * 준비: node scripts/build-fake.mjs · npx playwright install webkit
 * 실행: node --test --test-concurrency=1 scripts/ui-audit/jump-roll.e2e.mjs   (포트 UI_ROLL_PORT, 기본 4497)
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { stallSafe } from '../lib/stall-safe.mjs';
import { openPage, startPreview } from './harness.mjs';

const PORT = Number(process.env.UI_ROLL_PORT ?? 4497);
const STEP = 300;
const TOLERANCE = 80;
const JUMPS = [
  ['/', 'reserve'],
  ['/', 'centers'],
  ['/songdo/', 'reserve'],
  ['/songdo/', 'map'],
  ['/songdo/', 'notice'],
];

let server;
before(async () => {
  server = await startPreview(PORT);
});
after(() => server?.stop());

/** 한 방향으로 끝까지 굴리며 튄 걸음을 모은다(브라우저 안) */
async function roll([dir, step, tolerance]) {
  const frames = async (n) => {
    for (let i = 0; i < n; i += 1) await new Promise((r) => requestAnimationFrame(r));
  };
  const room = () => (dir < 0 ? scrollY : document.documentElement.scrollHeight - innerHeight - scrollY);
  const out = [];
  let steps = 0;
  // 끝에 닿는 마지막 걸음은 굴린 거리가 짧아 재지 않는다
  while (room() > step + 2 && steps < 200) {
    const el = document.elementsFromPoint(innerWidth / 2, innerHeight / 2).find((e) => e.closest('#main section'));
    const top = el?.getBoundingClientRect().top;
    scrollBy({ top: dir * step, behavior: 'instant' });
    await frames(4);
    steps += 1;
    if (!el?.isConnected) continue;
    const off = Math.round(el.getBoundingClientRect().top - top + dir * step);
    if (Math.abs(off) > tolerance) out.push(`${el.closest('section').id || '(이름 없는 칸)'} ${off}px`);
  }
  return { steps, out };
}

for (const [name, engine, widths] of [
  ['WebKit', webkit, [375, 390, 430]],
  ['Chromium', chromium, [360, 1280]],
]) {
  test(`${name}: 구역으로 이동한 뒤 위 · 아래로 끝까지 굴려도 화면이 튀지 않음 — ${widths.join(' · ')}`, async () => {
    const browser = stallSafe(await engine.launch());
    try {
      const jumped = [];
      for (const width of widths) {
        for (const [route, id] of JUMPS) {
          const at = `${width} ${route} → #${id}`;
          const { page, context } = await openPage(browser, server.base + route, { width, height: width < 1024 ? 780 : 800 });
          await page.waitForLoadState('load');
          await page.waitForTimeout(500);
          // 보이는 링크가 있으면 그것, 없으면(접힌 메뉴) 메뉴 안 링크를 누른다
          await page.evaluate((hash) => {
            const list = [...document.querySelectorAll(`a[href$="${hash}"]`)].filter((a) => a.href.split('#')[0] === location.href.split('#')[0]);
            (list.find((a) => a.checkVisibility()) ?? list[0]).click();
          }, `#${id}`);
          await page.waitForFunction((hash) => location.hash === hash, `#${id}`, { timeout: 30_000 });
          await page.waitForTimeout(1500);
          const y = await page.evaluate(() => scrollY);
          assert.ok(y > 500, `${at}: 이동하지 않음(scrollY ${y})`);
          for (const [dir, label] of [
            [-1, '위로'],
            [1, '아래로'],
          ]) {
            const r = await page.evaluate(roll, [dir, STEP, TOLERANCE]);
            assert.ok(r.steps > 0, `${at}: ${label} 굴리지 못함`);
            for (const o of r.out) jumped.push(`${at} ${label}: ${o}`);
          }
          await context.close();
        }
      }
      assert.deepEqual(jumped, [], `굴린 거리와 다르게 튄 걸음 ${jumped.length}번`);
    } finally {
      await browser.close();
    }
  });
}
