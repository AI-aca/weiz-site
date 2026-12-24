/**
 * 센터 메인 첫 화면 JS 여유(PR #277 채점 권고 2): 예산(25KB gzip, budget.mjs BUDGET)은 그대로 두고, 센터 메인 4곳은 1KB 이상 남긴다.
 * 24.94KB 로 빠듯했던 까닭은 공지 · 이야기 칸의 카드 채우기(posts/client.ts → card-table · images 등)를 첫 화면에 받았기 때문 —
 * 이제 칸이 가까워질 때 조회와 함께 받는다(CenterNotices.astro · CenterStories.astro, 통합 메인 입시정보 칸과 같은 방법).
 * dist 가 없으면(빌드 전) 건너뛴다. CI 는 빌드 뒤에 단위 시험을 돌린다.
 * 실행: node --test scripts/check/center-js.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUDGET, firstScreenJs } from './budget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST = path.join(ROOT, 'dist');
const CENTERS = ['songdo', 'cheongna', 'baegot', 'gimpo'];
/** 예산보다 이만큼 적어야 한다 */
const HEADROOM = 1024;
/** 통합 메인은 3KB 이상 남긴다: 실적 · 일정 · 글 조회와 카드 채우기를 칸이 가까워질 때 받는다(hub/events-late.ts · hub-board.ts, 2026-12-25 — 전에는 23.8KB) */
const HUB_HEADROOM = 3 * 1024;

const NO_DIST = existsSync(path.join(DIST, 'index.html')) ? false : 'dist 없음(npm run build 뒤에 돈다)';

const kb = (n) => `${(n / 1024).toFixed(2)}KB`;

/** 그 페이지의 첫 화면 JS 가 예산보다 headroom 이상 적은지 */
async function roomy(page, headroom) {
  const js = await firstScreenJs(await readFile(path.join(DIST, page, 'index.html'), 'utf8'), page, async (u) => {
    try {
      return await readFile(path.join(DIST, u));
    } catch {
      return null;
    }
  });
  assert.ok(js.total <= BUDGET.firstScreenJsGzip - headroom, `${page} 첫 화면 JS ${kb(js.total)} — 예산 ${kb(BUDGET.firstScreenJsGzip)} 에서 ${kb(headroom)} 이상 남아야 함`);
}

test(`센터 메인 첫 화면 JS 가 예산보다 ${HEADROOM / 1024}KB 이상 적다(카드 채우기는 칸이 가까워질 때)`, { skip: NO_DIST }, async () => {
  for (const id of CENTERS) {
    if (!existsSync(path.join(DIST, id, 'index.html'))) continue; // 감춘 센터는 페이지가 없다
    await roomy(`/${id}/`, HEADROOM);
  }
});

test(`통합 메인 첫 화면 JS 가 예산보다 ${HUB_HEADROOM / 1024}KB 이상 적다(조회 · 카드 채우기는 칸이 가까워질 때)`, { skip: NO_DIST }, () => roomy('/', HUB_HEADROOM));
