/**
 * 기한(7일)이 지나 버린 기기 보관본에만 있던 새 사진은 그 관리자가 다시 관리자 화면을 열 때 보관함에서 지운다(editor/orphans.ts) — 가짜 응답 시험.
 * 서버 글에 붙은 파일 · 기한 안 보관본의 파일은 지우지 않는다. editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(도구는 mock.mjs).
 *
 * - 새 글에 사진을 올리고 저장하지 않은 채 보관본 날짜를 8일 전으로 돌린 뒤 다시 열면 → 원본 + 작은 판 지우기 요청.
 * - 같은 사진이 서버 임시 글에 붙어 있으면 → 지우기 0.
 * - 기한 안(6일) → 지우기 0, 보관본도 그대로.
 * - 운영실은 DB 함수 media_referenced 로 확인: 다른 센터 공개 전 글에 붙음([B1]) → 0, 함수 없음 → 0 · 목록 남음. 원장님은 글을 읽어 확인.
 * 시험 글자에는 "[가짜]"를 붙인다.
 */
import assert from 'node:assert/strict';
import { MANAGER, OWNER, mock } from './mock.mjs';
import { photo } from './fixtures.mjs';
import { confirmMask, waitMask } from './photo-mask.e2e.mjs';

const SUPA = process.env.PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54329';
const DAY = 24 * 60 * 60 * 1000;
const KEY = `weiz.admin.draft:${MANAGER.id}:notice:new`;
const ORPHANS = `weiz.admin.orphans:${MANAGER.id}`;
const pub = (p) => `${SUPA}/storage/v1/object/public/media/songdo/posts/2026/${p}`;
const SEED = [pub('seed1.webp'), pub('seed1.w800.webp')];
const SEED_PATHS = ['songdo/posts/2026/seed1.w800.webp', 'songdo/posts/2026/seed1.webp'];

/** 보관함 지우기 요청의 경로(supabase-js 는 DELETE …/object/media 본문 prefixes 로 보낸다) */
function gone() {
  const list = [];
  const storage = (req) => {
    if (req.method() === 'DELETE') list.push(...(JSON.parse(req.postData() || '{}').prefixes ?? []));
    return null;
  };
  return { list, storage };
}

const draft = (savedAt, fresh, images = []) => ({
  v: 1, savedAt, baseUpdatedAt: null,
  fields: { center_id: 'songdo', title: '[가짜] 저장 안 한 글', category: '', summary: '', body: '', pinned: false, consent: false },
  cover: null, images, files: [], fresh,
});

/** 같은 출처의 방문자 화면에서 보관본을 넣고 관리자 화면을 연다 */
async function seedAndOpen(page, base, value) {
  await page.goto(`${base}/`);
  await page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [KEY, value]);
  await page.goto(`${base}/admin/notices/`);
  await page.locator('[data-admin-body]:not([hidden])').waitFor();
}

/**
 * 정리가 끝났다(적어 둔 목록이 비었다). 목록은 시작 절차가 기한 지난 보관본을 버릴 때 적고, 화면을 그린 뒤에 지운다 —
 * 화면이 뜨기 전에 보면 아직 적지 않은 빈 목록을 끝난 것으로 본다(시작 절차를 늦게 받게 된 2026-12-27 에 드러남)
 */
const swept = async (page) => {
  await page.locator('[data-admin-body]:not([hidden])').waitFor();
  await page.waitForFunction((k) => localStorage.getItem(k) === null, ORPHANS, { timeout: 10_000 });
};

export async function draftOrphanScenarios({ scenario, newPage, ref, base }) {
  await scenario('보관본 정리 새 글 사진 올리고 저장 안 함 → 보관본 8일 전 → 다시 열면 보관함에서 원본 + 작은 판을 지운다', async () => {
    const page = await newPage(360);
    const g = gone();
    await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [] } });
    await page.goto(`${base}/admin/notices/#new`);
    await page.getByLabel(/제목(?! 얹지)/).waitFor();
    await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 저장하지 않는 글');
    await page.locator('[data-photo-input]').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await photo() });
    // 공지 사진도 장마다 가리기 화면을 거친다(원장님 요구 2026-12-22)
    for (let i = 0; i < 1; i++) {
      await waitMask(page);
      await confirmMask(page);
    }
    await page.locator('.adm-photo').first().locator('[data-remove]:not([disabled])').waitFor();
    const fresh = await page.waitForFunction((k) => {
      const d = JSON.parse(localStorage.getItem(k) ?? 'null');
      return d && d.fresh.length === 2 ? d.fresh : null;
    }, KEY).then((h) => h.jsonValue());
    const want = fresh.map((u) => decodeURIComponent(new URL(u).pathname).replace(/^.*\/object\/public\/media\//, '')).sort();
    await page.evaluate(([k, ago]) => {
      const d = JSON.parse(localStorage.getItem(k));
      d.savedAt = Date.now() - ago;
      localStorage.setItem(k, JSON.stringify(d));
    }, [KEY, 8 * DAY]);
    assert.equal(g.list.length, 0, '다시 열기 전에 지움');
    await page.goto(`${base}/admin/notices/`);
    await swept(page);
    assert.deepEqual([...g.list].sort(), want, '버린 보관본의 새 사진 원본 + 작은 판');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), null, '보관본은 지움');
  });

  await scenario('보관본 정리 기한 지난 보관본의 사진이 서버 임시 글에 붙어 있으면 지우기 0', async () => {
    const page = await newPage(360);
    const g = gone();
    const row = {
      id: 95, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 서버 임시 글', summary: null, body: '[가짜] 본문',
      images: [{ url: SEED[0], thumb: SEED[1], alt: '[가짜] 사진', width: 1600, height: 1200 }], attachments: [], cover_url: null,
      pinned: false, consent_confirmed: false, status: 'draft', published_at: null, updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-05T00:00:00Z',
      requested_at: null, reviewed_at: null, return_reason: null, template: null, template_data: null,
    };
    await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [row] } });
    await seedAndOpen(page, base, draft(Date.now() - 8 * DAY, SEED));
    await swept(page);
    assert.deepEqual(g.list, [], '서버 글에 붙은 파일을 지움');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), KEY), null, '기한 지난 보관본은 지움');
  });

  await scenario('보관본 정리 기한 안(6일) 보관본은 그대로 · 지우기 0 · 붙지 않은 8일 전 것과 견주기', async () => {
    const page = await newPage(360);
    const g = gone();
    await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [] } });
    await seedAndOpen(page, base, draft(Date.now() - 6 * DAY, SEED));
    await page.waitForTimeout(1500);
    assert.deepEqual(g.list, [], '기한 안 보관본의 파일을 지움');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), ORPHANS), null);
    assert.ok(await page.evaluate((k) => localStorage.getItem(k) !== null, KEY), '기한 안 보관본은 남음');
    // 같은 파일 · 서버 글 없음 · 8일 전이면 지운다(위 0 이 정리가 안 돌아서가 아님을 확인)
    await seedAndOpen(page, base, draft(Date.now() - 8 * DAY, SEED));
    await swept(page);
    assert.deepEqual([...g.list].sort(), SEED_PATHS);
  });

  // ── 운영실은 DB 함수 media_referenced(센터 무관)로 확인이 된 때만 지운다(supabase/media-referenced.sql) ──
  const GIMPO_MOVED = {
    id: 96, type: 'notice', center_id: 'gimpo', category: null, title: '[가짜] 김포로 옮긴 공개 전 글', summary: null, body: '[가짜] 본문',
    images: [{ url: SEED[0], thumb: SEED[1], alt: '[가짜] 사진', width: 1600, height: 1200 }], attachments: [], cover_url: null,
    pinned: false, consent_confirmed: false, status: 'pending', published_at: null, updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-05T00:00:00Z',
    requested_at: '2026-12-05T00:00:00Z', reviewed_at: null, return_reason: null, template: null, template_data: null,
  };
  /** posts 읽기를 운영실 RLS(posts_read: 공개 글 또는 자기 센터)처럼 거른다 — 다른 센터의 공개 전 글은 안 보인다 */
  const managerRls = (page, rows) =>
    page.route('**/rest/v1/posts?*', (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: rows.filter((r) => r.status === 'published' || r.center_id === MANAGER.center_id) })
        : route.fallback());

  await scenario('보관본 정리 [B1] 운영실이 올려 저장했는데 응답을 못 받아 보관본이 남음 → 원장님이 그 공개 전 글을 다른 센터로 옮김 → 7일 뒤 운영실 로그인: 함수가 "붙음" → 지우기 0', async () => {
    const page = await newPage(360);
    const g = gone();
    await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [GIMPO_MOVED] } });
    await managerRls(page, [GIMPO_MOVED]);
    await seedAndOpen(page, base, draft(Date.now() - 8 * DAY, SEED));
    await swept(page);
    assert.deepEqual(g.list, [], '운영실 눈에 안 보이는 다른 센터 글에 붙은 파일을 지움');
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), ORPHANS), null, '붙은 파일은 목록에서 뺌(지우지 않음)');
  });

  await scenario('보관본 정리 운영실 · DB 함수 없음(404 PGRST202 — 운영 DB 적용 전): 지우기 0 · 적어 둔 목록은 남음(다음에 다시)', async () => {
    const page = await newPage(360);
    const g = gone();
    let asked = 0;
    page.on('request', (r) => {
      if (r.url().includes('/rpc/media_referenced')) asked += 1;
    });
    await mock(page, ref, { admin: MANAGER, storage: g.storage, tables: { posts: [] }, missingRpc: ['media_referenced'] });
    await seedAndOpen(page, base, draft(Date.now() - 8 * DAY, SEED));
    await page.waitForFunction(() => document.querySelector('[data-admin-body]:not([hidden])'));
    await expectSoon(() => asked > 0, '함수를 물음');
    await page.waitForTimeout(500);
    assert.deepEqual(g.list, [], '함수 없이 지움');
    assert.deepEqual(await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '[]'), ORPHANS), SEED, '적어 둔 목록이 남음');
  });

  await scenario('보관본 정리 원장님: 글을 읽어 확인 — 안 붙은 원본 + 작은 판은 지우고, 다른 센터 공개 전 글에 붙은 것은 0', async () => {
    const OWNER_KEY = `weiz.admin.draft:${OWNER.id}:notice:new`;
    const OWNER_ORPHANS = `weiz.admin.orphans:${OWNER.id}`;
    const free = [pub('own1.webp'), pub('own1.w800.webp')];
    const page = await newPage(360);
    const g = gone();
    let asked = 0;
    page.on('request', (r) => {
      if (r.url().includes('/rpc/media_referenced')) asked += 1;
    });
    await mock(page, ref, { admin: OWNER, storage: g.storage, tables: { posts: [GIMPO_MOVED] } });
    await page.goto(`${base}/`);
    await page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [OWNER_KEY, draft(Date.now() - 8 * DAY, [...SEED, ...free])]);
    await page.goto(`${base}/admin/notices/`);
    await page.locator('[data-admin-body]:not([hidden])').waitFor();
    await page.waitForFunction((k) => localStorage.getItem(k) === null, OWNER_ORPHANS, { timeout: 10_000 });
    assert.deepEqual([...g.list].sort(), ['songdo/posts/2026/own1.w800.webp', 'songdo/posts/2026/own1.webp']);
    assert.equal(asked, 0, '원장님은 함수를 쓰지 않고 글을 읽어 확인');
  });
}

/** 조건이 곧 참이 되기를 기다린다(5초) */
async function expectSoon(fn, label) {
  for (let i = 0; i < 50; i += 1) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`${label}: 5초 안에 일어나지 않음`);
}
