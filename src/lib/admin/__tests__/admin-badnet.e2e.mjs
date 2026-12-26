/**
 * 나쁜 통신 · 오래 열어 둔 화면에서의 관리자(걷기 2026-12-26) — 가짜 서버가 받은 건수와 저장한 건수를 세고 그것을 단언한다. 실제 DB · AI 에 닿지 않는다.
 * 답 잃음(mock.mjs lost): 서버는 저장했는데 답만 끊긴다. 'before' 는 서버에 닿지 않은 끊김.
 * 앞서 고친 것(PR 388 사진 고르다 닫힘 · 393 권한이 거두어짐 · 399 확인 대기 화면의 답 잃음)은 그 시험이 본다 — 여기서는 되풀이하지 않는다.
 *
 * 준비: node scripts/build-fake.mjs · npx playwright install webkit
 * 실행: node --test --test-concurrency=1 src/lib/admin/__tests__/admin-badnet.e2e.mjs
 *       (포트 ADMIN_BADNET_PORT 기본 4503 · ADMIN_BADNET_ONLY=webkit390 이면 그 화면만 · 시험 이름은 --test-name-pattern)
 */
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { chromium, webkit } from 'playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { stallSafe } from '../../../../scripts/lib/stall-safe.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';
import { FAKE_RESULT_ENTRIES } from '../../../../verify/fake-data.mjs';
import { EV, NP } from './event.e2e.mjs';
import { MANAGER, OWNER, api, checkScreen, fakeSession, mock, startPreview, supabaseRef } from './mock.mjs';
import { confirmMask, fakeFaces, fakePhotos, waitMask } from './photo-mask.e2e.mjs';

const VIEWS = [
  { key: 'chrome360', engine: chromium, width: 360, height: 780 },
  { key: 'webkit390', engine: webkit, width: 390, height: 844 },
  { key: 'chrome1280', engine: chromium, width: 1280, height: 800 },
].filter((v) => !process.env.ADMIN_BADNET_ONLY || process.env.ADMIN_BADNET_ONLY.split(',').includes(v.key));

const PORT = Number(process.env.ADMIN_BADNET_PORT ?? 4503);
const base = `http://127.0.0.1:${PORT}`;
let server;
let ref;
const browsers = new Map();
const pages = []; // 연 창(브라우저마다) — 시험마다(떨어진 때도) 닫는다
before(async () => {
  ref = await supabaseRef();
  server = await startPreview(PORT);
  for (const { engine } of VIEWS) {
    if (browsers.has(engine)) continue;
    const browser = stallSafe(await engine.launch());
    pages.push(trackPages(browser));
    browsers.set(engine, browser);
  }
});
afterEach(() => Promise.all(pages.map((p) => p.closeAll())));
after(async () => {
  for (const b of browsers.values()) await b.close();
  server?.kill();
});

async function open(view) {
  const context = await browsers.get(view.engine).newContext({ viewport: { width: view.width, height: view.height }, isMobile: view.width < 1024, hasTouch: view.width < 1024, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.errors = [];
  page.said = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('dialog', (d) => (page.said.push(d.message()), void d.accept()));
  return page;
}
/** 화면마다 한 시험. 끝나면 화면 오류 0 을 보고 닫는다 */
const each = (name, run) => {
  for (const view of VIEWS) {
    test(`${view.key} ${name}`, { timeout: 120_000 }, async () => {
      const page = await open(view);
      try {
        await run(page, view);
        assert.deepEqual(page.errors, []);
      } finally {
        await page.context().close();
      }
    });
  }
};

// ── 도구 ────────────────────────────────────────────────
/** 켜고 끄는 끊김. on(걸 것, 몇 번) */
function net() {
  const rules = [];
  const lost = (req) => {
    const r = rules.find((x) => x.left > 0 && x.match(req));
    if (!r) return false;
    r.left -= 1;
    return typeof r.how === 'function' ? r.how(req) : r.how;
  };
  return { lost, on: (match, how = true, left = 1) => rules.push({ match, how, left }), clear: () => rules.splice(0) };
}
const is = (method, table) => (r) => r.method === method && r.table === table;
/** 답을 잃은 뒤 확인하려는 읽기도 닿지 않게(통신이 계속 나쁨 — supabase-js 는 읽기를 스스로 세 번 더 해 본다) */
const cutReads = (n, table, times = 99) => n.on((r) => r.method === 'GET' && r.table === table, 'before', times);
const act = (page, name) => page.locator(`[data-post-actions] [data-action="${name}"]`);
const errorBox = (page) => page.locator('[data-post-error]:not([hidden])').first();
const errorSays = async (page, re) => {
  await page.waitForFunction((src) => new RegExp(src).test(document.querySelector('[data-post-error]:not([hidden])')?.textContent ?? ''), re.source).catch(() => {});
  assert.match((await errorBox(page).textContent().catch(() => '')) ?? '', re);
};
/** 저장이 끝남: 알림이 뜨고 보이는 오류가 없다 */
const saved = async (page, text = '임시저장했습니다') => {
  await see(page.getByText(text, { exact: false }).first());
  await page.waitForFunction(() => !document.querySelector('[data-post-error]:not([hidden])'));
};
const until = async (what, ok, ms = 12_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok()) return;
  assert.fail(what);
};
/** 화면에 나와야 하는 글: 기다려도 없으면 단언으로 떨어진다(그때 화면 글을 함께 적는다) */
async function see(loc, o) {
  const ok = await loc.waitFor(o).then(() => true, () => false);
  assert.ok(ok, `화면에 없음: ${loc}\n화면: ${ok ? '' : (await loc.page().locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 600)}`);
}
const TITLE = '[가짜] 끊긴 날 안내';
const BODY = '가짜 본문입니다. 준비물은 필통입니다.';

async function newNotice(page, o = {}) {
  const n = net();
  const tables = { posts: [], events: [], post_sources: [], ...o.tables };
  const log = await mock(page, ref, { admin: o.admin ?? MANAGER, tables, keepInserts: true, lost: n.lost, ...o.mock });
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="general_notice"]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.getByLabel(/제목(?! 얹지)/).fill(TITLE);
  await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill(BODY);
  return { n, tables, log };
}
const UNSURE = /저장됐는지 확인하지 못했습니다.*이미 저장됐으면 두 번 만들지 않습니다.*이 기기에 남아 있습니다/;

// ── 1) 글 쓰는 중 ───────────────────────────────────────
each('새 글 임시저장의 답을 잃음 → 저장된 글을 찾아 잇는다, 다시 눌러도 글은 1건', async (page, view) => {
  const { n, tables } = await newNotice(page);
  n.on(is('POST', 'posts'));
  await act(page, 'draft').click();
  await saved(page);
  assert.equal(tables.posts.length, 1);
  assert.match(page.url(), /[?&]id=501/);
  await act(page, 'draft').click();
  await page.waitForTimeout(600);
  assert.equal(tables.posts.length, 1, '글이 두 번 생김');
  await checkScreen(page, `답 잃음 뒤 저장됨 ${view.key}`, view.width);
});

each('새 글: 답도 확인도 잃음 → 모른다고 알리고, 칸을 고쳐 다시 누르면 같은 글이 고쳐진다', async (page, view) => {
  const { n, tables, log } = await newNotice(page);
  n.on(is('POST', 'posts'));
  cutReads(n, 'posts', 9);
  await act(page, 'draft').click();
  await errorSays(page, UNSURE);
  await checkScreen(page, `모름 안내 ${view.key}`, view.width);
  // 아직 통신이 나쁘면 새로 만들지 않는다
  await act(page, 'draft').click();
  await see(page.getByText('서버에 저장하는 중입니다', { exact: false }));
  await page.waitForFunction(() => !document.querySelector('[data-post-actions] [data-action="draft"]').disabled);
  await errorSays(page, UNSURE);
  assert.equal(log.filter(is('POST', 'posts')).length, 1, '확인하지 못했는데 또 보냄');
  n.clear();
  await page.getByLabel(/제목(?! 얹지)/).fill(`${TITLE} 고침`);
  await act(page, 'draft').click();
  await until('고친 제목이 저장되지 않음', () => tables.posts.some((p) => p.title === `${TITLE} 고침`));
  await saved(page);
  assert.equal(tables.posts.length, 1, '글이 두 번 생김');
});

each('새 글: 답도 확인도 잃은 뒤 휴대폰이 탭을 다시 불러도 이어 쓰면 글은 1건', async (page) => {
  const { n, tables } = await newNotice(page);
  n.on(is('POST', 'posts'));
  cutReads(n, 'posts', 9);
  await act(page, 'draft').click();
  await errorSays(page, UNSURE);
  n.clear();
  await page.reload();
  await page.locator('[data-write-step]').first().waitFor();
  const resume = page.getByRole('button', { name: /이어/ });
  if (await resume.count()) await resume.first().click();
  assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), TITLE);
  await act(page, 'draft').click();
  await saved(page);
  assert.equal(tables.posts.length, 1, '글이 두 번 생김');
});

each('새 글: 서버에 닿지 않은 끊김 → 적은 것이 남고, 다시 누르면 1건 · 빠르게 두 번 눌러도 1건', async (page) => {
  const { n, tables, log } = await newNotice(page);
  n.on(is('POST', 'posts'), 'before');
  await act(page, 'draft').click();
  await errorSays(page, /서버에 연결하지 못했습니다\. 인터넷 연결을 확인.*이 기기에 남아 있습니다/);
  assert.equal(tables.posts.length, 0);
  assert.equal(await page.locator('[data-write-step="info"] textarea[data-field="body"]').inputValue(), BODY);
  await act(page, 'draft').evaluate((b) => (b.click(), b.click()));
  await saved(page);
  assert.equal(tables.posts.length, 1);
  assert.equal(log.filter(is('POST', 'posts')).length, 2, '두 번 누름이 두 번 보냄');
});

each('확인 요청의 답을 잃음 → 확인 대기 1건, 완료 화면', async (page) => {
  const { n, tables } = await newNotice(page);
  await act(page, 'next').click();
  await page.locator('[data-write-step="preview"]').waitFor();
  await act(page, 'next').click();
  await page.locator('[data-write-step="request"]').waitFor();
  n.on(is('POST', 'posts'));
  const go = act(page, 'request');
  for (let i = 0; i < 3 && !(await page.locator('[data-write-done]').count()); i += 1) {
    if (await go.isEnabled().catch(() => false)) await go.click();
    await page.waitForTimeout(1200);
  }
  await page.locator('[data-write-done]').waitFor();
  assert.deepEqual(tables.posts.map((p) => p.status), ['pending']);
});

const draftRow = (o = {}) => ({
  id: 81, type: 'notice', center_id: 'songdo', category: null, title: TITLE, summary: null, body: BODY, cover_url: null, images: [], attachments: [], pinned: false, author_id: MANAGER.id,
  consent_confirmed: false, status: 'draft', published_at: null, requested_at: null, requested_by: null, reviewed_at: null, return_reason: null, template: 'general_notice', template_data: null, newsletter_month: null, event_id: null,
  created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z', ...o,
});
async function openRow(page, row, o = {}) {
  const n = net();
  const tables = { posts: [row], events: [], post_sources: [], ...o.tables };
  const log = await mock(page, ref, { admin: MANAGER, tables, keepInserts: true, lost: n.lost, ...o.mock });
  await page.goto(`${base}/admin/write/?id=${row.id}`);
  await page.locator('[data-write-step="info"]').waitFor();
  return { n, tables, log };
}
each('저장된 글: 답도 확인도 잃고 다시 누름 → 자기 저장을 "다른 곳에서 먼저 바뀜"이라 하지 않는다', async (page) => {
  const { n, tables } = await openRow(page, draftRow());
  await page.getByLabel(/제목(?! 얹지)/).fill(`${TITLE} 1`);
  n.on(is('PATCH', 'posts'));
  cutReads(n, 'posts');
  await act(page, 'draft').click();
  await errorSays(page, /서버에 연결하지 못했습니다/);
  assert.equal(tables.posts[0].title, `${TITLE} 1`, '시험 전제: 서버에는 저장됨');
  n.clear();
  await page.getByLabel(/제목(?! 얹지)/).fill(`${TITLE} 2`);
  await act(page, 'draft').click();
  await saved(page);
  assert.equal(tables.posts[0].title, `${TITLE} 2`);
});

// ── 3) 두 탭 · 두 사람 ──────────────────────────────────
each('저장된 글: 답을 잃은 사이 다른 사람이 본문을 고쳤으면 덮어쓰지 않고 알린다', async (page) => {
  const { n, tables } = await openRow(page, draftRow());
  await page.getByLabel(/제목(?! 얹지)/).fill(`${TITLE} 1`);
  n.on(is('PATCH', 'posts'));
  cutReads(n, 'posts');
  await act(page, 'draft').click();
  await errorSays(page, /서버에 연결하지 못했습니다/);
  n.clear();
  Object.assign(tables.posts[0], { body: '가짜 다른 사람이 고친 본문', updated_at: new Date(Date.now() + 5000).toISOString() });
  await act(page, 'draft').click();
  await errorSays(page, /다른 곳에서 먼저 바뀌었습니다\. 덮어쓰지 않았습니다/);
  assert.equal(tables.posts[0].body, '가짜 다른 사람이 고친 본문');
});

each('같은 글을 두 탭에서 고침 → 먼저 저장한 것만 저장되고, 늦은 탭은 덮어쓰지 않으며 적은 것이 남아 다시 열면 고를 수 있다', async (page, view) => {
  const { tables } = await openRow(page, draftRow());
  const two = await page.context().newPage();
  two.setDefaultTimeout(12_000);
  two.on('dialog', (d) => void d.accept());
  await mock(two, ref, { admin: MANAGER, tables, keepInserts: true, lost: () => false });
  await two.goto(`${base}/admin/write/?id=81`);
  const title = (p) => p.getByLabel(/제목(?! 얹지)/);
  await title(two).fill(`${TITLE} 둘째 탭`);
  await two.waitForTimeout(900); // 자동 보관(0.6초)
  await title(page).fill(`${TITLE} 첫째 탭`);
  await act(page, 'draft').click();
  await saved(page);
  await act(two, 'draft').click();
  await errorSays(two, /다른 곳에서 먼저 바뀌었습니다\. 덮어쓰지 않았습니다/);
  assert.equal(tables.posts[0].title, `${TITLE} 첫째 탭`);
  assert.equal(await title(two).inputValue(), `${TITLE} 둘째 탭`);
  await two.reload();
  await two.locator('[data-conflict]').waitFor();
  await checkScreen(two, `두 탭 ${view.key}`, view.width);
  await two.locator('[data-conflict-local]').click();
  assert.equal(await title(two).inputValue(), `${TITLE} 둘째 탭`);
  await act(two, 'draft').click();
  await saved(two);
  assert.equal(tables.posts.length, 1);
  assert.equal(tables.posts[0].title, `${TITLE} 둘째 탭`);
});

for (const [what, now] of [['공개한', { status: 'published', is_visible: true, published_at: '2026-12-26T00:00:00Z' }], ['되돌려 보낸', { status: 'draft', return_reason: '가짜 날짜를 확인하세요' }]]) {
  each(`확인 대기 글: 총괄이 ${what} 뒤 늦게 [요청 취소하고 고치기] → 상태를 되돌려 쓰지 않고 먼저 바뀌었다고 알린다`, async (page) => {
    const tables = { posts: [draftRow({ status: 'pending', requested_at: '2026-12-20T00:00:00Z' })], events: [], post_sources: [] };
    await mock(page, ref, { admin: MANAGER, tables });
    await page.goto(`${base}/admin/write/?id=81`);
    const cancel = page.getByRole('button', { name: '요청 취소하고 고치기' });
    await cancel.waitFor();
    Object.assign(tables.posts[0], now, { updated_at: '2026-12-26T00:00:00Z' });
    await cancel.click();
    await see(page.getByText('다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.'));
    assert.equal(tables.posts[0].status, now.status);
    assert.equal(tables.posts[0].return_reason, now.return_reason ?? null);
  });
}

/** 공개된 설명회의 정원을 30으로 고치고, 그 사이 서버에 change 가 생긴 뒤 [고쳐서 공개] */
async function fixSeats(page, change) {
  const live = { status: 'published', is_visible: true, published_at: '2026-12-04T00:00:00Z' };
  const tables = { posts: [NP(live)], events: [EV({ ...live, closed_reason: null, over_capacity_ok: false })], post_sources: [] };
  await mock(page, ref, { admin: OWNER, tables });
  await page.goto(`${base}/admin/write/?id=801`);
  await page.locator('[data-field="ev_capacity"]').fill('30');
  Object.assign(tables.events[0], change, { updated_at: '2026-12-26T01:00:00Z' });
  await act(page, 'next').click();
  await page.locator('[data-write-step="preview"]').waitFor();
  await act(page, 'next').click();
  await act(page, 'fix-publish').click();
  return tables;
}
each('공개된 설명회 정원을 고치는 사이 신청이 정원을 채워 자동 마감 → "다른 곳에서 바뀜"으로 막지 않고 저장, 마감은 그대로 두고 알린다', async (page, view) => {
  const tables = await fixSeats(page, { is_closed: true, closed_reason: 'full', closed_at: '2026-12-26T01:00:00Z' });
  await see(page.getByText('고치는 사이 신청이 정원을 채워 자동으로 마감되었습니다', { exact: false }).first());
  assert.equal(tables.events[0].capacity, 30);
  assert.equal(tables.events[0].is_closed, true, '마감을 몰래 풀었음');
  await checkScreen(page, `자동 마감 알림 ${view.key}`, view.width);
});

each('공개된 설명회: 정원이 차고 다른 사람이 장소도 고쳤으면 덮어쓰지 않는다', async (page) => {
  const tables = await fixSeats(page, { is_closed: true, closed_reason: 'full', location: '가짜 9층' });
  await errorSays(page, /둘 다 저장하지 않았습니다.*다른 곳에서 먼저 바뀌었습니다/);
  assert.equal(tables.events[0].capacity, 20);
  assert.equal(tables.events[0].location, '가짜 9층');
});

// ── 4) 휴대폰에서 나갔다 옴 · 통신 없음 ─────────────────
each('통신 없음에서 저장 → 적은 것이 남고, 연결이 돌아온 뒤 누르면 1건 · 앱을 나갔다 탭이 다시 불려도 이어 쓴다', async (page) => {
  const { tables } = await newNotice(page);
  // 통신 없음: 가짜 서버까지 가지 않고 브라우저가 바로 끊는다(setOffline 은 가로챈 답을 막지 못한다)
  let off = true;
  await page.route(api('rest'), (route) => (off ? route.abort('internetdisconnected') : route.fallback()));
  await act(page, 'draft').click();
  await errorBox(page).waitFor();
  assert.match(await errorBox(page).textContent(), /이 기기에 남아 있습니다/);
  assert.equal(tables.posts.length, 0);
  await page.getByLabel(/제목(?! 얹지)/).fill(`${TITLE} 이어`);
  off = false;
  // 앱을 나감(화면 가림) → 0.6초를 기다리지 않고 보관 → 휴대폰이 탭을 버리고 다시 부름
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.reload();
  await page.locator('[data-write-step="info"]').waitFor();
  assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), `${TITLE} 이어`);
  await act(page, 'draft').click();
  await saved(page);
  assert.equal(tables.posts.length, 1);
  assert.equal(tables.posts[0].title, `${TITLE} 이어`);
});

each('느린 저장: 도는 동안 칸이 잠기고(고친 글자가 사라지지 않게) 끝나면 풀린다', async (page, view) => {
  const { tables } = await newNotice(page);
  await page.route(api('rest'), async (route) => {
    if (route.request().method() === 'POST' && route.request().url().includes('/posts')) await new Promise((r) => setTimeout(r, 1_500));
    await route.fallback();
  });
  await act(page, 'draft').click();
  await see(page.getByText('서버에 저장하는 중입니다', { exact: false }));
  const locked = () => page.getByLabel(/제목(?! 얹지)/).evaluate((el) => !!el.closest('[inert]'));
  assert.equal(await locked(), true, '저장하는 동안 고칠 수 있음');
  await checkScreen(page, `저장하는 중 ${view.key}`, view.width);
  await saved(page);
  assert.equal(await locked(), false);
  assert.equal(await page.getByText('서버에 저장하는 중입니다', { exact: false }).count(), 0);
  assert.equal(tables.posts.length, 1);
});

// ── 설명회(글 + 일정) ───────────────────────────────────
async function fillPair(page) {
  await page.locator('[data-template="event_notice"]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.locator('[data-field="title"]').fill('[가짜] 봄 설명회');
  await page.locator('[data-field="ev_at"]').fill('2099-03-02T14:30');
  await page.locator('[data-field="ev_location"]').fill('가짜 3층');
  await page.locator('[data-field="ev_capacity"]').fill('20');
  await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill(BODY);
}
each('새 설명회: 답을 잃음 → 글 1 · 일정 1, 확인도 잃은 뒤 정원을 고쳐 다시 눌러도 1 · 1', async (page) => {
  const n = net();
  const tables = { posts: [], events: [], post_sources: [] };
  await mock(page, ref, { admin: MANAGER, tables, keepInserts: true, lost: n.lost });
  await page.goto(`${base}/admin/write/?from=notice`);
  await fillPair(page);
  n.on(is('POST', 'event_notice_create'));
  cutReads(n, 'posts');
  await act(page, 'draft').click();
  await errorSays(page, UNSURE);
  n.clear();
  await page.locator('[data-field="ev_capacity"]').fill('30');
  await act(page, 'draft').click();
  await saved(page);
  assert.equal(tables.posts.length, 1, '안내 글이 두 번 생김');
  assert.equal(tables.events.length, 1, '일정이 두 번 생김');
  assert.equal(tables.events[0].capacity, 30);
});

each('저장된 설명회: 고치기의 답을 잃음 → 저장된 것으로 잇는다', async (page) => {
  const n = net();
  const tables = { posts: [NP()], events: [EV()], post_sources: [] };
  await mock(page, ref, { admin: MANAGER, tables, lost: n.lost });
  await page.goto(`${base}/admin/write/?id=801`);
  await page.locator('[data-field="ev_location"]').fill('가짜 5층');
  n.on(is('POST', 'event_notice_update'));
  cutReads(n, 'posts');
  await act(page, 'draft').click();
  await errorSays(page, /서버에 연결하지 못했습니다/);
  n.clear();
  await act(page, 'draft').click();
  await saved(page);
  assert.equal(tables.events[0].location, '가짜 5층');
});

each('수정 요청 보내기의 답을 잃음 → 요청 1건, 다시 눌러도 "먼저 바뀜"이라 하지 않는다', async (page) => {
  const n = net();
  const tables = auditTables();
  tables.post_edit_requests = [];
  const log = await mock(page, ref, { admin: MANAGER, tables, lost: n.lost });
  await page.goto(`${base}/admin/notices/#edit-13`);
  await page.locator('[data-post-actions]').waitFor();
  await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 고친 공지 제목');
  n.on(is('POST', 'post_edit_request_submit'));
  cutReads(n, 'post_edit_requests');
  await page.locator('[data-action="edit-request"]').click();
  await errorSays(page, /서버에 연결하지 못했습니다/);
  n.clear();
  await page.locator('[data-action="edit-request"]').click();
  await see(page.locator('[data-edit-box="open"]'));
  assert.equal(tables.post_edit_requests.length, 1);
  assert.equal(log.filter(is('POST', 'post_edit_request_submit')).length, 2);
});

/** 사진 한 장을 더한 수정 요청을 열어 둔 센터 관리자 화면 */
async function openAsked(page, n) {
  const tables = auditTables();
  const post = tables.posts.find((p) => p.id === 13);
  const media = `${new URL(process.env.PUBLIC_SUPABASE_URL).origin}/storage/v1/object/public/media/songdo`;
  const pic = { url: `${media}/fake-new.webp`, thumb: `${media}/fake-new.w800.webp`, alt: '', width: 800, height: 600 };
  const asked = { title: '[가짜] 고친 공지 제목', images: [...(post.images ?? []), pic] };
  tables.post_edit_requests = [
    { post_id: 13, status: 'open', post_values: asked, event_values: null, base_updated_at: post.updated_at ?? null, base_event_updated_at: null, requested_by: MANAGER.id, requested_at: '2026-12-25T00:00:00Z', return_reason: null, reviewed_at: null, updated_at: '2026-12-25T00:00:00Z' },
  ];
  const log = await mock(page, ref, { admin: MANAGER, tables, lost: n.lost });
  await page.goto(`${base}/admin/notices/#edit-13`);
  await page.locator('[data-edit-box="open"]').waitFor();
  const removed = () => log.filter((l) => l.table === 'storage' && l.method === 'DELETE').length;
  return { tables, post, asked, removed };
}
for (const [what, how] of [['닿지 않음 · 총괄이 이미 반영함', 'applied'], ['답만 잃음', 'withdrawn'], ['닿지 않음', 'left']]) {
  each(`사진을 더한 수정 요청 거두기: ${what} → ${{ applied: '이미 반영되었다고 알리고 공개 글의 사진을 지우지 않는다', withdrawn: '거뒀다고 알리고 요청에만 있던 사진을 지운다', left: '거두지 못했다고 알리고 요청 · 사진이 그대로' }[how]}`, async (page, view) => {
    const n = net();
    const { tables, post, asked, removed } = await openAsked(page, n);
    if (how === 'applied') {
      Object.assign(post, asked, { updated_at: '2026-12-26T01:00:00Z' });
      tables.post_edit_requests.length = 0;
    }
    n.on(is('POST', 'post_edit_request_withdraw'), how === 'withdrawn' ? true : 'before', 3);
    await page.locator('[data-action="edit-withdraw"]').click();
    if (how === 'left') {
      await errorSays(page, /서버에 연결하지 못했습니다/);
      assert.equal(tables.post_edit_requests.length, 1);
      assert.equal(removed(), 0);
      return;
    }
    await see(page.getByText(how === 'applied' ? '수정 요청이 이미 반영되었습니다' : '수정 요청을 거뒀습니다', { exact: false }).first());
    if (how === 'applied') await checkScreen(page, `이미 반영됨 ${view.key}`, view.width);
    await see(page.locator('[data-edit-box="none"]'));
    assert.equal(removed(), how === 'applied' ? 0 : 2, '보관함에 보낸 지우기');
    assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), post.title);
  });
}

each('공개된 설명회의 수정 요청 거두기: 닿지 않음 · 총괄이 이미 반영함(일정만 바뀜) → 이미 반영되었다고 알리고 새로 읽은 일정으로 연다', async (page, view) => {
  const n = net();
  const live = { status: 'published', is_visible: true, published_at: '2026-12-04T00:00:00Z' };
  const tables = { posts: [NP(live)], events: [EV(live)], post_sources: [] };
  const [post, event] = [tables.posts[0], tables.events[0]];
  tables.post_edit_requests = [
    { post_id: post.id, status: 'open', post_values: {}, event_values: { location: '가짜 7층' }, base_updated_at: post.updated_at, base_event_updated_at: event.updated_at, requested_by: MANAGER.id, requested_at: '2026-12-25T00:00:00Z', return_reason: null, reviewed_at: null, updated_at: '2026-12-25T00:00:00Z' },
  ];
  await mock(page, ref, { admin: MANAGER, tables, lost: n.lost });
  await page.goto(`${base}/admin/write/?id=${post.id}`);
  await page.locator('[data-edit-box="open"]').waitFor();
  Object.assign(event, { location: '가짜 7층', updated_at: '2026-12-26T01:00:00Z' });
  tables.post_edit_requests.length = 0;
  n.on(is('POST', 'post_edit_request_withdraw'), 'before', 3);
  await page.locator('[data-action="edit-withdraw"]').click();
  await see(page.getByText('수정 요청이 이미 반영되었습니다', { exact: false }).first());
  await see(page.locator('[data-edit-box="none"]'));
  assert.equal(await page.locator('[data-field="ev_location"]').inputValue(), '가짜 7층');
  await checkScreen(page, `설명회 이미 반영됨 ${view.key}`, view.width);
});

each('두 탭에서 새 글: 첫 탭이 답도 확인도 잃은 뒤 둘째 탭에서 다른 글을 저장 → 첫 글을 덮지 않고, 첫 탭에서 다시 눌러도 모두 2건', async (page) => {
  const { n, tables } = await newNotice(page);
  const two = await page.context().newPage();
  two.setDefaultTimeout(12_000);
  two.on('dialog', (d) => void d.accept());
  await mock(two, ref, { admin: MANAGER, tables, keepInserts: true, lost: () => false });
  await two.goto(`${base}/admin/write/?from=notice`);
  const other = two.locator('[data-template="general_notice"]');
  await other.or(two.locator('[data-write-step="info"]')).first().waitFor();
  if (await other.count()) await other.click();
  await two.locator('[data-write-step="info"]').waitFor();
  n.on(is('POST', 'posts'));
  cutReads(n, 'posts', 9);
  await act(page, 'draft').click();
  await errorSays(page, UNSURE);
  await two.getByLabel(/제목(?! 얹지)/).fill('[가짜] 둘째 탭 글');
  await two.locator('[data-write-step="info"] textarea[data-field="body"]').fill('가짜 둘째 본문');
  await act(two, 'draft').click();
  await saved(two);
  assert.deepEqual(tables.posts.map((p) => p.title).sort(), [TITLE, '[가짜] 둘째 탭 글'].sort());
  n.clear();
  await act(page, 'draft').click();
  await saved(page);
  assert.deepEqual(tables.posts.map((p) => p.title).sort(), [TITLE, '[가짜] 둘째 탭 글'].sort());
});

each('새 글이 답도 확인도 잃은 뒤 탭을 닫고 새 탭에서 이어 쓰며 제목을 고쳐 저장 → 글은 1건이고 고친 제목(PR 410 재채점)', async (page) => {
  const { n, tables } = await newNotice(page);
  n.on(is('POST', 'posts'));
  cutReads(n, 'posts', 9);
  await act(page, 'draft').click();
  await errorSays(page, UNSURE);
  assert.equal(tables.posts.length, 1, '시험 전제: 서버에는 저장됨');
  n.clear();
  // 새 탭을 먼저 열고(주소만) 앞 탭을 닫는다 — 세션 저장소는 이어지지 않는다
  const two = await page.context().newPage();
  two.setDefaultTimeout(12_000);
  two.on('dialog', (d) => void d.accept());
  await mock(two, ref, { admin: MANAGER, tables, keepInserts: true, lost: () => false });
  await page.close();
  await two.goto(`${base}/admin/write/?from=notice`);
  const title = two.getByLabel(/제목(?! 얹지)/);
  await title.waitFor();
  assert.equal(await title.inputValue(), TITLE, '이어 쓰기');
  await title.fill('[가짜] 고친 제목');
  await act(two, 'draft').click();
  await saved(two);
  assert.deepEqual(tables.posts.map((p) => p.title), ['[가짜] 고친 제목']);
});

// ── 사진 ────────────────────────────────────────────────
each('사진 있는 새 글: 저장됐는데 답도 확인도 잃음 → [버리고 처음부터]를 눌러도 서버에 저장된 글의 사진은 지우지 않는다', async (page) => {
  await fakeFaces(page);
  const { n, log, tables } = await newNotice(page);
  await page.locator('[data-photo-input]').setInputFiles([(await fakePhotos()).empty]);
  await waitMask(page);
  await confirmMask(page);
  await see(page.locator('.adm-photo[data-status="ready"]'));
  n.on(is('POST', 'posts'));
  cutReads(n, 'posts', 9);
  await act(page, 'draft').click();
  await errorSays(page, UNSURE);
  assert.equal(tables.posts[0].images.length, 1, '시험 전제: 서버에는 사진과 함께 저장됨');
  n.clear();
  await page.reload();
  await page.locator('[data-resume-drop]').click();
  await page.waitForTimeout(1500);
  assert.equal(log.filter((l) => l.table === 'storage' && l.method === 'DELETE').length, 0, '저장된 글의 사진을 지움');
});

each('사진 세 장: 한 장은 닿지 않고 한 장은 답을 잃음 → 된 것은 남고 [다시] 로 셋, 보관함에 같은 사진이 두 벌 생기지 않는다', async (page) => {
  await fakeFaces(page);
  const { n, log, tables } = await newNotice(page);
  const fx = await fakePhotos();
  // 첫 장은 되고, 둘째는 닿지 않고, 셋째는 답을 잃는다. 큰 그림만 센다(작은 판은 이름 끝이 .꼬리표.확장자 — 그대로 올라간다)
  const big = (r) => r.table === 'storage' && r.method === 'POST' && !/\.\w+\.\w+$/.test(r.search);
  const fate = [false, 'before', true];
  n.on(big, () => fate.shift(), 3);
  const file = fx.empty;
  await page.locator('[data-photo-input]').setInputFiles([file, file, file]);
  for (let i = 0; i < 3; i += 1) {
    await waitMask(page);
    await confirmMask(page);
  }
  await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="failed"]').length === 2, null, { timeout: 30_000 });
  assert.equal(await page.locator('.adm-photo[data-status="ready"]').count(), 1);
  for (let i = 0; i < 2; i += 1) {
    await page.locator('.adm-photo').getByRole('button', { name: /다시/ }).first().click();
    await page.waitForFunction((k) => document.querySelectorAll('.adm-photo[data-status="ready"]').length === k, i + 2, { timeout: 30_000 });
  }
  await act(page, 'draft').click();
  await saved(page);
  assert.equal(tables.posts[0].images.length, 3);
  const kept = new Set(tables.posts[0].images.flatMap((x) => [x.url, x.thumb]).filter(Boolean).map((u) => decodeURIComponent(u.split('/media/')[1])));
  assert.deepEqual([...log.files.keys()].filter((k) => !kept.has(k)), [], '글에 없는 파일이 보관함에 남음');
});

// ── 2) 로그인이 풀림 ────────────────────────────────────
const AUTH_KEY = () => `sb-${ref}-auth-token`;
/** 토큰 만료: 기기의 로그인 시각을 지난 것으로 바꾸고, 새 토큰 받기를 how 로 답한다. 로그인 없이 온 요청은 DB 처럼 막는다 */
async function expire(page, how) {
  const seen = { anon: 0 };
  await page.route(api('rest'), (route) => {
    const req = route.request();
    if (!(req.headers().authorization ?? '').includes('fake-anon-key')) return route.fallback();
    seen.anon += 1;
    return req.method() === 'GET' ? route.fulfill({ json: [] }) : route.fulfill({ status: 401, json: { code: '42501', message: 'permission denied for table posts', details: null, hint: null } });
  });
  await page.route(api('auth'), (route) => (how.value === 'cut' ? route.abort('connectionreset') : how.value === 'gone' ? route.fulfill({ status: 400, json: { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' } }) : route.fallback()));
  const stale = (k) => {
    const v = JSON.parse(localStorage.getItem(k) ?? 'null');
    if (v) localStorage.setItem(k, JSON.stringify({ ...v, expires_at: Math.floor(Date.now() / 1000) - 10 }));
    // supabase-js 가 새 토큰을 다시 받아 보는 사이(1.6 · 3.2 · 6.4 · 12.8 · 25.6초)만 줄인다 — 횟수는 그대로다
    const wait = window.setTimeout;
    window.setTimeout = (f, ms, ...a) => wait(f, [1600, 3200, 6400, 12800, 25600].includes(ms) ? 5 : ms, ...a);
  };
  await page.evaluate(stale, AUTH_KEY());
  // 다시 열 때: mock 이 로그인을 새로 넣은 뒤에 만료로 바꾼다(how.stay)
  if (how.stay) await page.addInitScript(stale, AUTH_KEY());
  return seen;
}
each('한 시간 넘게 쓰다 로그인이 풀림 → 쓰던 글이 남아 있다고 알리고, 다시 로그인하면 이어 써서 1건', async (page, view) => {
  const { tables } = await newNotice(page);
  const how = { value: 'gone' };
  await expire(page, how);
  await act(page, 'draft').click();
  await see(page.getByText('로그인이 만료되었습니다', { exact: true }));
  await see(page.getByText('쓰던 글은 이 기기에 남아 있습니다. 같은 계정으로 다시 로그인하면 이어 쓸 수 있습니다.'));
  assert.equal(tables.posts.length, 0);
  await checkScreen(page, `로그인 만료 ${view.key}`, view.width);
  assert.match(await page.getByRole('link', { name: '로그인 화면으로' }).getAttribute('href'), /next=%2Fadmin%2Fwrite%2F/);
  // 다시 로그인(가짜 로그인을 다시 넣는다)
  how.value = 'ok';
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [AUTH_KEY(), JSON.stringify(fakeSession(MANAGER))]);
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-write-step]').first().waitFor();
  const resume = page.getByRole('button', { name: /이어/ });
  if (await resume.count()) await resume.first().click();
  assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), TITLE);
  assert.equal(await page.locator('[data-write-step="info"] textarea[data-field="body"]').inputValue(), BODY);
  await act(page, 'draft').click();
  await saved(page);
  assert.equal(tables.posts.length, 1);
});

each('로그인을 새로 받는 통신이 끊김 → "권한이 없습니다"가 아니라 연결 안내, 방문자 권한으로 보내지 않음, 통신이 돌아오면 바로 다시 저장', async (page) => {
  const { tables } = await newNotice(page);
  const how = { value: 'cut' };
  const seen = await expire(page, how);
  await act(page, 'draft').click();
  await errorBox(page).waitFor({ timeout: 20_000 });
  await errorSays(page, /^서버에 연결하지 못했습니다\. 인터넷 연결을 확인.*이 기기에 남아 있습니다/);
  assert.equal(seen.anon, 0, '방문자 권한으로 보냄');
  how.value = 'ok';
  await act(page, 'draft').click();
  await until('저장되지 않음', () => tables.posts.length === 1);
});

each('화면을 여는데 로그인을 새로 받지 못함 → 로그인은 그대로라고 알리고 [다시 시도]', async (page) => {
  await newNotice(page);
  await expire(page, { value: 'cut', stay: true });
  await page.reload();
  await see(page.getByText('서버에 연결하지 못했습니다', { exact: true }), { timeout: 20_000 });
  await see(page.getByText('로그인은 그대로입니다. 인터넷 연결을 확인하고 다시 시도하세요.'));
  assert.ok(await page.evaluate((k) => localStorage.getItem(k), AUTH_KEY()), '로그인이 지워짐');
});

// ── 5) AI ───────────────────────────────────────────────
each('AI 대표 이미지: 답을 잃은 뒤 서버가 아직 만드는 중이면 다시 눌러도 부르지 않고, 끝났으면 횟수를 또 쓴다고 알린 뒤에만 다시 부른다 · 빠르게 두 번 눌러도 한 번', async (page, view) => {
  const runs = [];
  let calls = 0;
  const { tables } = await newNotice(page, {
    tables: { ai_runs: runs },
    mock: {
      functions: {
        'ai-image': () => {
          calls += 1;
          runs.push({ id: calls, user_id: MANAGER.id, purpose: 'image', outcome: 'started', created_at: new Date().toISOString() });
          return calls === 1 ? { abort: 'connectionreset' } : { ok: false, reason: 'limit_ours', code: 'limit_user', run_id: null, tries_left: null };
        },
      },
    },
  });
  const make = page.locator('[data-ai-image-panel] [data-ai-image="make"]').or(page.locator('[data-ai-image-panel]').getByRole('button', { name: /AI 대표 이미지 만들기/ })).first();
  const said = page.locator('[data-ai-image-status]');
  await make.evaluate((b) => (b.click(), b.click()));
  await see(page.locator('[data-ai-image-status]').filter({ hasText: /만들지 못했습니다/ }));
  assert.equal(calls, 1, '두 번 누름이 두 번 부름');
  await make.click();
  await see(page.locator('[data-ai-image-status]').filter({ hasText: /아직 처리하고 있어 다시 보내지 않았습니다/ }));
  assert.equal(calls, 1, '만드는 중인데 유료 호출이 또 나감');
  await checkScreen(page, `AI 처리 중 ${view.key}`, view.width);
  // 서버가 끝낸 뒤: 횟수를 또 쓴다고 한 번 알리고, 다시 누르면 부른다
  runs[0].outcome = 'passed';
  await make.click();
  await see(page.locator('[data-ai-image-status]').filter({ hasText: /다시 누르면 새로 부르고 횟수를 한 번 더 씁니다/ }));
  assert.equal(calls, 1, '알리지 않고 유료 호출이 또 나감');
  await checkScreen(page, `AI 끝남 알림 ${view.key}`, view.width);
  await make.click();
  await see(page.locator('[data-ai-image-status]').filter({ hasText: /오늘 AI 대표 이미지 횟수를 다 썼습니다/ }));
  assert.equal(calls, 2);
  assert.ok((await said.textContent()).includes('밤 12시'));
  assert.equal(tables.posts.length, 0);
});

// ── 예약 · 실적 ─────────────────────────────────────────
each('전화 예약 넣기: 답도 확인도 잃고 다시 누름 → 예약 1건', async (page) => {
  const n = net();
  const tables = { ...auditTables(), inquiry_edit_bundle: {} };
  const had = tables.inquiries.length;
  await mock(page, ref, { admin: MANAGER, tables, lost: n.lost });
  await page.goto(`${base}/admin/inquiries/`);
  await page.locator('[data-create-open]').click();
  const dlg = page.locator('dialog[open][data-create-dialog]');
  await dlg.getByLabel('상담', { exact: true }).check();
  await dlg.getByLabel('상담 방식').selectOption('phone');
  const t = new Date(Date.now() + 3 * 864e5);
  while (t.getDay() !== 3) t.setDate(t.getDate() + 1);
  await dlg.getByLabel('희망 날짜').fill(t.toLocaleDateString('sv'));
  await dlg.getByLabel('희망 시간').evaluate((s) => ((s.value = [...s.options].find((o) => o.value && !o.disabled).value), s.dispatchEvent(new Event('change', { bubbles: true }))));
  await dlg.getByLabel('학생 이름').fill('가짜전화');
  await dlg.getByLabel(/^(학교|유치원)/).fill('가짜중');
  await dlg.getByLabel('학년').selectOption('중1');
  await dlg.getByLabel('학부모 연락처').fill('010-0000-1234');
  await dlg.getByLabel('수학 교과').check();
  await dlg.getByLabel('전화 · 방문으로 구두 안내함').check();
  n.on(is('POST', 'inquiry_admin_create'));
  n.on((r) => r.method === 'GET' && r.table === 'inquiries' && /entered_by=eq/.test(r.search), 'before', 99);
  await dlg.locator('[data-create-save]').click();
  await see(dlg.getByText(/예약이 들어갔는지 확인하지 못했습니다/));
  n.clear();
  await dlg.locator('[data-create-save]').click();
  await see(page.getByText('가짜전화 님의 예약을 넣었습니다', { exact: false }).first());
  assert.equal(tables.inquiries.length - had, 1, '예약이 두 번 들어감');
});

each('합격 실적 붙여넣기: 답도 확인도 잃음 → "저장되지 않았다"고 하지 않고, 다시 눌러도 2건', async (page) => {
  const n = net();
  const tables = { result_entries: structuredClone(FAKE_RESULT_ENTRIES), result_settings: [] };
  const had = tables.result_entries.length;
  await mock(page, ref, { admin: MANAGER, tables, lost: n.lost });
  await page.goto(`${base}/admin/results/`);
  await page.locator('[data-results-paste]').click();
  const d = page.locator('dialog[open]');
  await d.locator('[data-paste-input]').fill(['학년도\t구분\t합격 학교\t세부\t이름\t출신 학교\t학년\t표시', '2026\t과학고\t[가짜] 다온과학고\t\t가짜붙임\t[가짜]다온중\t3\t', '2026\t과학고\t[가짜] 다온과학고\t\t가짜붙임둘\t[가짜]다온중\t3\t'].join('\n'));
  await d.getByRole('button', { name: '미리보기' }).click();
  n.on(is('POST', 'result_entries'));
  n.on((r) => r.method === 'GET' && r.table === 'result_entries', 'before', 99);
  await d.locator('[data-action="save"]').click();
  await d.locator('.adm-form__error:not([hidden])').waitFor();
  assert.match(await d.locator('.adm-form__error').textContent(), /저장됐는지 확인하지 못했습니다/);
  n.clear();
  await d.locator('[data-action="save"]').click();
  await see(page.getByText('2건을 숨긴 채 저장했습니다.'));
  assert.equal(tables.result_entries.length - had, 2, '같은 실적이 두 번 들어감');
});

each('합격 실적의 비고 고치기: 저장이 닿지 않은 사이 다른 사람이 공개 여부를 바꿈 → "저장했습니다"라고 하지 않고 창이 남는다', async (page) => {
  const n = net();
  const tables = { result_entries: structuredClone(FAKE_RESULT_ENTRIES), result_settings: [] };
  await mock(page, ref, { admin: OWNER, tables, lost: n.lost });
  await page.goto(`${base}/admin/results/`);
  const card = page.locator('[data-entry-id]').first();
  const id = await card.getAttribute('data-entry-id');
  await card.locator('[data-row-edit]').click();
  const d = page.locator('dialog[open]');
  await page.waitForTimeout(800);
  await d.getByLabel(/비고|메모/).first().fill('가짜 새 비고');
  const row = tables.result_entries.find((x) => String(x.id) === id);
  Object.assign(row, { is_visible: !row.is_visible, updated_at: new Date(Date.now() + 1000).toISOString() });
  n.on(is('PATCH', 'result_entries'), 'before', 3);
  await d.locator('[data-action="save"]').click();
  await see(d.getByText('서버에 연결하지 못했습니다', { exact: false }).first());
  assert.notEqual(row.memo, '가짜 새 비고');
  assert.equal(await d.getByLabel(/비고|메모/).first().inputValue(), '가짜 새 비고');
});

each('예약 상태: 답도 확인도 잃고 다시 누름 → 다른 관리자가 바꿨다고 하지 않고 "바꿨습니다"', async (page) => {
  const n = net();
  const tables = { ...auditTables(), inquiry_edit_bundle: {} };
  await mock(page, ref, { admin: MANAGER, tables, lost: n.lost });
  await page.goto(`${base}/admin/inquiries/`);
  await page.locator('.adm-card--button').first().click();
  const d = page.locator('dialog[open]');
  const go = d.getByRole('button', { name: '취소', exact: true }).first();
  n.on(is('PATCH', 'inquiries'));
  cutReads(n, 'inquiries');
  await go.click();
  await see(d.getByText('서버에 연결하지 못했습니다', { exact: false }).first(), { timeout: 20_000 });
  assert.equal(tables.inquiries.filter((r) => r.status === 'canceled').length > 0, true, '시험 전제: 서버에는 바뀜');
  n.clear();
  await go.click();
  await see(d.getByText('상태를 "취소"로 바꿨습니다', { exact: false }).first());
  assert.equal(await d.getByText('다른 관리자가', { exact: false }).count(), 0);
});
