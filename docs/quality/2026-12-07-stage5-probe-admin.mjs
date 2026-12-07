/**
 * 글 자동화 5단계(설명회·간담회) 독립 채점 탐침 — 관리자 화면. 채점 담당이 만든 것. 코드를 고치지 않고 가짜 응답
 * (src/lib/admin/__tests__/mock.mjs + db-rules.mjs)으로 화면을 직접 눌러 본다. 실제 DB 에 닿지 않는다.
 * 실행: 빌드 뒤 `node docs/quality/2026-12-07-stage5-probe-admin.mjs` (PROBE_PORT, 기본 8151). 결과: reports/quality/stage5/admin.json · *.png
 *
 * 1. 고치기(두 줄 PATCH)가 중간에 한쪽만 성공하면 — 일정 PATCH 성공 · 글 PATCH 0줄(그 사이 글이 바뀜). 공개 짝 · 확인 대기 짝 · 다시 누르기 · 새로 고침
 * 2. 운영실이 통합(5개 센터) 공개 짝을 글 만들기 화면에서 열면 — 보이는 버튼
 * 3. 360px 일정 입력 칸(날짜 · 시각) 크기 · 글자 · 가로 넘침
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { MANAGER, OWNER, ROOT, mock, startPreview, supabaseRef } from '../../src/lib/admin/__tests__/mock.mjs';
import { EV, NP } from '../../src/lib/admin/__tests__/event.e2e.mjs';

const PORT = Number(process.env.PROBE_PORT ?? 8151);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.join(ROOT, 'reports', 'quality', 'stage5');
const result = {};

const pair = (status, ev = {}, post = {}) => {
  const vis = status === 'published';
  const at = vis ? { published_at: '2026-12-04T00:00:00Z' } : status === 'pending' ? { requested_at: '2026-12-04T00:00:00Z' } : {};
  return { posts: [NP({ status, ...at, ...post })], events: [EV({ status, is_visible: vis, ...at, ...ev })] };
};
const writes = (log) => log.filter((l) => l.method === 'PATCH' || (l.method === 'POST' && !/^(token|user)$/.test(l.table))).map((l) => `${l.method} ${l.table}${l.body?.p_action ? ` ${l.body.p_action}` : ''}`);
const next = (page) => page.locator('[data-post-actions] [data-action="next"]').click();
const err = (page) => page.locator('[data-post-error]:not([hidden])').textContent({ timeout: 5000 }).catch(() => null);

async function main() {
  const ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  const server = await startPreview(PORT);
  const browser = await chromium.launch();
  const newPage = async (width) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
    const page = await context.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    return page;
  };
  try {
    // ── 1. 두 줄 고치기 중간 실패 ─────────────────────────────
    result.partial = [];
    for (const status of ['published', 'pending', 'draft']) {
      const page = await newPage(390);
      const t = pair(status);
      const admin = status === 'draft' ? MANAGER : OWNER;
      const log = await mock(page, ref, { admin, tables: t });
      await page.goto(`${BASE}/admin/write/?id=801${status === 'pending' ? '&from=review' : ''}`);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="ev_location"]').fill('가짜 시험 바뀐 장소 5층');
      await page.locator('[data-field="title"]').fill('가짜 시험 겨울 설명회(장소 변경)');
      await next(page);
      await page.locator('[data-write-step="preview"]').waitFor();
      await next(page);
      await page.locator('[data-write-step="request"]').waitFor();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor().catch(() => undefined);
      // 그 사이 다른 곳에서 안내 글만 바뀜(글 updated_at 이 달라짐)
      t.posts[0].updated_at = '2026-12-06T09:59:00Z';
      const action = status === 'draft' ? 'request' : 'fix-publish';
      await page.locator(`[data-post-actions] [data-action="${action}"]`).click();
      await page.waitForTimeout(1500);
      const first = { error: await err(page), writes: writes(log), event: { location: t.events[0].location, title: t.events[0].title, status: t.events[0].status }, post: { title: t.posts[0].title, status: t.posts[0].status } };
      await page.screenshot({ path: path.join(OUT, `partial-${status}-390.png`), fullPage: true });
      // 다시 누르기
      const before = log.length;
      await page.locator(`[data-post-actions] [data-action="${action}"]`).click().catch(() => undefined);
      await page.waitForTimeout(1500);
      const retry = { error: await err(page), writes: writes(log.slice(before)) };
      // 새로 고침 → 무엇이 보이나(이어 쓰기 묻기 · 일정 칸 값)
      await page.reload();
      await page.waitForTimeout(2000);
      const afterReload = {
        resumeAsked: await page.locator('text=/이어 (하기|쓰기)/').count(),
        location: await page.locator('[data-field="ev_location"]').inputValue().catch(() => null),
        title: await page.locator('[data-field="title"]').inputValue().catch(() => null),
        body: (await page.locator('[data-admin-body]').innerText().catch(() => '')).slice(0, 400).replace(/\s+/g, ' '),
      };
      result.partial.push({ status, admin: admin.role, first, retry, afterReload, errors: page.errors });
      await page.context().close();
    }

    // ── 2. 운영실이 통합 공개 짝을 열면 ─────────────────────────────
    {
      const page = await newPage(390);
      const t = pair('published', { center_id: null }, { center_id: null });
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${BASE}/admin/write/?id=801`);
      await page.waitForTimeout(2500);
      result.managerCommon = {
        buttons: await page.locator('[data-admin-body] button, [data-admin-body] a.adm-btn').allTextContents(),
        text: (await page.locator('[data-admin-body]').innerText().catch(() => '')).slice(0, 600).replace(/\s+/g, ' '),
        writes: writes(log),
        errors: page.errors,
      };
      await page.screenshot({ path: path.join(OUT, 'manager-common-published-390.png'), fullPage: true });
      await page.context().close();
    }

    // ── 3. 360px 일정 입력 칸 ─────────────────────────────
    for (const width of [360, 1440]) {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
      await page.goto(`${BASE}/admin/write/?from=notice`);
      await page.locator('[data-template="event_notice"]').click();
      await next(page);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="ev_at"]').fill('2099-03-02T14:30');
      result[`inputs${width}`] = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('[data-field^="ev_"], [data-field="title"]')].map((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return { field: el.getAttribute('data-field'), type: el.getAttribute('type') ?? el.tagName.toLowerCase(), w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right), font: cs.fontSize };
        });
        const labels = [...document.querySelectorAll('[data-write-step="info"] label, [data-write-step="info"] .adm-help')].map((l) => l.textContent.trim()).filter(Boolean);
        return { scroll: document.documentElement.scrollWidth - innerWidth, rows, labels };
      });
      await page.screenshot({ path: path.join(OUT, `event-info-${width}.png`), fullPage: true });
      await page.context().close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  await writeFile(path.join(OUT, 'admin.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 1).slice(0, 6000));
}

await main();
