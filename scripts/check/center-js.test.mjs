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

const NO_DIST = existsSync(path.join(DIST, 'index.html')) ? false : 'dist 없음(npm run build 뒤에 돈다)';

test(`센터 메인 첫 화면 JS 가 예산보다 ${HEADROOM / 1024}KB 이상 적다(카드 채우기는 칸이 가까워질 때)`, { skip: NO_DIST }, async () => {
  for (const id of CENTERS) {
    const file = path.join(DIST, id, 'index.html');
    if (!existsSync(file)) continue; // 감춘 센터는 페이지가 없다
    const html = await readFile(file, 'utf8');
    const js = await firstScreenJs(html, `/${id}/`, async (u) => {
      try {
        return await readFile(path.join(DIST, u));
      } catch {
        return null;
      }
    });
    const kb = (n) => `${(n / 1024).toFixed(2)}KB`;
    assert.ok(js.total <= BUDGET.firstScreenJsGzip - HEADROOM, `/${id}/ 첫 화면 JS ${kb(js.total)} — 예산 ${kb(BUDGET.firstScreenJsGzip)} 에서 ${kb(HEADROOM)} 이상 남아야 함`);
  }
});
