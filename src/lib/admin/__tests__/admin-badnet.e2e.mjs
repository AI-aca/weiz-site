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
import { after, before, test } from 'node:test';
import { chromium, webkit } from 'playwright';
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
before(async () => {
  ref = await supabaseRef();
  server = await startPreview(PORT);
  for (const { engine } of VIEWS) if (!browsers.has(engine)) browsers.set(engine, stallSafe(await engine.launch()));
});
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
    return r.how;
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
  await page.getByText(text, { exact: false }).first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-post-error]:not([hidden])'));
};
const until = async (what, ok, ms = 12_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok()) return;
  assert.fail(what);
};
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
  await page.waitForTimeout(600);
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
  await page.locator('[data-edit-box="open"]').waitFor();
  assert.equal(tables.post_edit_requests.length, 1);
  assert.equal(log.filter(is('POST', 'post_edit_request_submit')).length, 2);
});

// ── 사진 ────────────────────────────────────────────────
each('사진 세 장: 한 장은 닿지 않고 한 장은 답을 잃음 → 된 것은 남고 [다시] 로 셋, 보관함에 같은 사진이 두 벌 생기지 않는다', async (page) => {
  await fakeFaces(page);
  const { n, log, tables } = await newNotice(page);
  const fx = await fakePhotos();
  let sent = 0;
  // 큰 그림만 센다(작은 판은 이름 끝이 .꼬리표.확장자 — 그대로 올라간다)
  const big = (r) => r.table === 'storage' && r.method === 'POST' && !/\.\w+\.\w+$/.test(r.search);
  n.on((r) => big(r) && (sent += 1) === 2, 'before');
  n.on((r) => big(r) && sent === 3, true);
  const file = fx.empty;
  await page.locator('[data-photo-input]').setInputFiles([file, file, file]);
  for (let i = 0; i < 3; i += 1) {
    await waitMask(page);
    await confirmMask(page);
  }
  await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="error"], .adm-photo[data-status="failed"]').length === 2, null, { timeout: 30_000 });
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

// ── 예약 · 실적 ─────────────────────────────────────────
each('전화 예약 넣기: 답도 확인도 잃고 다시 누름 → 예약 1건', async (page) => {
  const n = net();
  const tables = { ...auditTables(), inquiry_edit_bundle: {} };
  const had = tables.inquiries.length;
  await mock(page, ref, { admin: MANAGER, tables, lost: n.lost });
  await page.goto(`${base}/admin/`);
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
  await dlg.getByText(/예약이 들어갔는지 확인하지 못했습니다/).waitFor();
  n.clear();
  await dlg.locator('[data-create-save]').click();
  await page.getByText('가짜전화 님의 예약을 넣었습니다', { exact: false }).first().waitFor();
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
  await page.getByText('2건을 숨긴 채 저장했습니다.').waitFor();
  assert.equal(tables.result_entries.length - had, 2, '같은 실적이 두 번 들어감');
});
