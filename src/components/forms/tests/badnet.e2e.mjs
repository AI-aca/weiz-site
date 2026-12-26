/**
 * 나쁜 통신에서의 학부모 예약(걷기 2026-12-26) — 가짜 서버가 "받은 요청"과 "접수된 건수"를 따로 세고, 접수 건수를 단언한다. 실제 DB 에 닿지 않는다.
 * 가짜 서버는 운영 inquiries 처럼 예약 번호(id)가 기본 열쇠라, 같은 번호가 또 오면 409 23505 로 거절한다. 번호가 없으면 매번 새 예약이다.
 * 끊김 · 두 번 누름 · 옮김 · 스크립트 막힘의 안내 글은 posts/tests/reserve.e2e.mjs 가 본다. 여기는 그 뒤에 다시 눌렀을 때 몇 건이 접수되는가.
 *
 * 준비: node scripts/build-fake.mjs · npx playwright install webkit
 * 실행: node --test --test-concurrency=1 src/components/forms/tests/badnet.e2e.mjs   (포트 BADNET_PORT, 기본 4502 · BADNET_ONLY=webkit390 이면 그 화면만)
 */
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { chromium, webkit } from 'playwright';
import { LOAD_MAX_MS } from '../../../lib/booking.ts';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { STALL_WAIT_MS, stallSafe } from '../../../../scripts/lib/stall-safe.mjs';
import { startPreview } from '../../../../scripts/ui-audit/harness.mjs';
import { EV_OPEN, FAKE_FILES, FAKE_TABLES } from '../../../../verify/fake-data.mjs';
import { respond, wantsObject } from '../../../../verify/fake-postgrest.mjs';

const VIEWS = [
  { key: 'chrome360', engine: chromium, width: 360, height: 780 },
  { key: 'webkit390', engine: webkit, width: 390, height: 844 },
  { key: 'chrome1280', engine: chromium, width: 1280, height: 800 },
].filter((v) => !process.env.BADNET_ONLY || process.env.BADNET_ONLY.split(',').includes(v.key));

/** 예약하는 곳. post · events 는 바로 보기 창, article 은 설명회 글 화면의 [참석 예약](그 자리에서 창으로 열림) */
const PLACES = [
  { key: 'hub', name: '통합 메인', path: '/', kinds: ['test', 'consult', 'event'] },
  { key: 'center', name: '센터 메인', path: '/songdo/', kinds: ['test', 'consult', 'event'] },
  { key: 'reserve', name: '/reserve/', path: '/reserve/', kinds: ['test', 'consult', 'event'] },
  { key: 'article', name: '설명회 글', path: '/songdo/notices/231/', kinds: ['event'] },
  { key: 'post', name: '바로 보기 창', path: '/songdo/notices/', kinds: ['test', 'event'] },
  { key: 'events', name: '일정 목록 창', path: '/events/', kinds: ['event'] },
];
const place = (key) => PLACES.find((p) => p.key === key);

let base;
let stop;
const browsers = new Map();
const pages = []; // 연 창(브라우저마다) — 시험마다(떨어진 때도) 닫는다
before(async () => {
  ({ base, stop } = await startPreview(Number(process.env.BADNET_PORT ?? 4502)));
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
  stop?.();
});

const day = (add, weekday) => {
  const t = new Date(Date.now() + add * 864e5);
  while (weekday !== undefined && t.getDay() !== weekday) t.setDate(t.getDate() + 1);
  return t.toLocaleDateString('sv');
};

/**
 * 가짜 서버. mode: ok 접수 · lost 접수하고 답을 끊음 · cut 접수하지 않고 끊음 · hang 접수하고 답하지 않음 · 500 · 429 · full 정원이 참
 * received: 온 요청 수, rows: 접수된 예약(번호 → 본문)
 */
async function world(view) {
  const context = await browsers.get(view.engine).newContext({ viewport: { width: view.width, height: view.height }, isMobile: view.width < 1024, hasTouch: view.width < 1024, locale: 'ko-KR' });
  const s = { mode: 'ok', received: 0, rows: new Map(), errors: [], context, view };
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData());
      s.received += 1;
      const { mode } = s;
      if (mode === 'cut') return route.abort('connectionreset');
      if (mode === '500' || mode === '429') return route.fulfill({ status: Number(mode), json: { message: 'fake' } });
      // 운영과 같은 차례: 정원 트리거(넣기 앞)가 기본 열쇠보다 먼저 거절한다
      if (mode === 'full') return route.fulfill({ status: 403, json: { code: '42501', message: '정원이 차서 신청이 마감된 설명회입니다.' } });
      if (body.id && s.rows.has(body.id)) return route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "inquiries_pkey"' } });
      s.rows.set(body.id ?? `new-${s.received}`, body);
      if (mode === 'lost') return route.abort('connectionreset');
      if (mode === 'hang') return undefined;
      return route.fulfill({ status: 201, body: '' });
    }
    let rows;
    try {
      rows = respond(req.url(), FAKE_TABLES);
    } catch (e) {
      return route.fulfill({ status: e.status ?? 500, json: e.body ?? {} });
    }
    if (wantsObject(req.headers().accept)) return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    return route.fulfill({ json: rows });
  });
  await context.route('**/fake/**', (route) => {
    const file = FAKE_FILES[new URL(route.request().url()).pathname];
    return file ? route.fulfill({ status: 200, contentType: file.type, body: file.body }) : route.fulfill({ status: 404, body: '' });
  });
  return s;
}

/** 쪽의 시계를 ms 만큼 앞으로(3초 안 누름 막기 · 1분 막기를 기다리지 않고 넘긴다) */
const skip = (page, ms) =>
  page.evaluate((add) => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + add;
  }, ms);

const DIALOG = 'dialog.pmodal [data-booking-form]';
/** 그 곳의 예약 양식을 연다(종류 · 센터 · 일정까지) */
async function openAt(s, at, kind, ahead = true) {
  const page = await s.context.newPage();
  page.on('pageerror', (e) => s.errors.push(e.message));
  page.on('dialog', (d) => void d.accept());
  await page.goto(base + at.path);
  if (at.key === 'post' || at.key === 'events' || at.key === 'article') {
    if (at.key === 'post') {
      await page.waitForFunction(() => !document.querySelector('[data-list][aria-busy]'));
      const post = kind === 'event' ? '/songdo/notices/231/' : '/songdo/notices/202/';
      await page.locator(`[data-list] a[href="${post}"]`).click();
      await page.locator('dialog.pmodal [data-post-article]').waitFor();
      await page.locator(kind === 'event' ? 'dialog.pmodal .post-ev__btn' : 'dialog.pmodal .post__cta a').click();
    } else if (at.key === 'article') {
      await page.locator('main .post-ev__btn').first().click();
    } else {
      await page.locator('[data-event-list][data-loaded="1"] .events__card').first().waitFor();
      await page.locator('#events .events__card').first().locator('.events__reserve').click();
    }
    await page.locator(DIALOG).waitFor();
    if (ahead) await skip(page, 4_000);
    return { page, form: page.locator(DIALOG) };
  }
  const form = page.locator('[data-booking-form]').first();
  await form.scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');
  await form.locator('[name="kind"]').selectOption(kind);
  await form.locator('[name="center_id"]').selectOption('songdo');
  if (kind === 'event') {
    await page.waitForFunction((id) => [...document.querySelectorAll('[data-booking-form] [name="event_id"] option')].some((o) => o.value === id), EV_OPEN);
    await form.locator('[name="event_id"]').selectOption(EV_OPEN);
  }
  if (ahead) await skip(page, 4_000);
  return { page, form };
}
async function fill(form, kind, name = '가짜학생') {
  await form.locator('[name="student_name"]').fill(name);
  await form.locator('[name="school"]').fill('[가짜]가람중');
  await form.locator('[name="grade"]').selectOption('중1');
  await form.locator('[name="parent_phone"]').fill('010-0000-0000');
  if (kind === 'test') await form.locator('[name="subject"]').selectOption('math');
  if (kind !== 'event') {
    await form.locator('[name="preferred_date"]').fill(day(3, 3));
    await form.locator('[name="preferred_time"]').selectOption('평일 14:00–16:00');
  }
  await form.locator('[name="privacy_agreed"]').check();
}
const press = (form) => form.locator('[data-submit]').click();
const values = (form) => form.evaluate((f) => [...f.elements].filter((e) => e.name).map((e) => `${e.name}=${e.type === 'checkbox' ? e.checked : e.value}`));
const text = (loc) => loc.evaluate((e) => e.textContent.replace(/\s+/g, ' ').trim());
/** 다시 누른 뒤 접수 화면 또는 실패 상자 가운데 먼저 보이는 것 */
async function outcome(page, form) {
  const done = page.locator('[data-booking-result]:not([hidden])');
  const bad = form.locator('[data-submit-error]:not([hidden])');
  await done.or(bad).first().waitFor();
  return (await done.count()) ? '접수' : text(bad.locator('p:not([hidden])').first());
}
const UNSURE = /^예약이 접수됐는지 확인하지 못했습니다\. 다시 보내기 전에 송도센터로 전화해 확인해 주세요\.$/;

for (const view of VIEWS) {
  for (const at of PLACES)
    for (const kind of at.kinds)
      test(`${view.key} ${at.name} ${kind}: 접수됐는데 답을 잃음 → "확인하지 못했습니다" · 적은 내용 그대로 · 1분 뒤 다시 눌러도 접수는 1건`, async () => {
        const s = await world(view);
        const { page, form } = await openAt(s, at, kind);
        await fill(form, kind);
        const typed = await values(form);
        s.mode = 'lost';
        await press(form);
        assert.match(await outcome(page, form), UNSURE);
        assert.deepEqual(await values(form), typed, '적은 내용이 바뀜');
        await skip(page, 61_000);
        s.mode = 'ok';
        await press(form);
        assert.equal(await outcome(page, form), '접수', '이미 접수된 예약이라고 알려야 함');
        assert.deepEqual({ received: s.received, rows: s.rows.size }, { received: 2, rows: 1 }, '접수 건수');
        assert.deepEqual(s.errors, []);
        await s.context.close();
      });

  for (const [key, kind, name, to, saved] of [
    ['reserve', 'test', 'subject', 'science', 'math'],
    ['reserve', 'consult', 'method', 'phone', 'visit'],
    ['center', 'test', 'grade', '중2', '중1'],
    ['post', 'test', 'school', '[가짜]나래중', '[가짜]가람중'],
    ['events', 'event', 'grade', '중2', '중1'],
  ])
    test(`${view.key} ${place(key).name} ${kind}: 답을 잃은 뒤 ${name} 을 고쳐 다시 보내면 고친 내용이 가지 않았다고 센터 전화와 함께 알린다 · 접수 1건`, async () => {
      const s = await world(view);
      const { page, form } = await openAt(s, place(key), kind);
      await fill(form, kind);
      if (kind === 'consult') await form.locator('[name="method"]').selectOption('visit');
      s.mode = 'lost';
      await press(form);
      assert.match(await outcome(page, form), UNSURE);
      await skip(page, 61_000);
      const c = form.locator(`[name="${name}"]`);
      await (name === 'school' ? c.fill(to) : c.selectOption(to));
      s.mode = 'ok';
      await press(form);
      assert.equal(await outcome(page, form), '접수');
      const done = page.locator('[data-booking-result]:not([hidden])');
      assert.match(await text(done), /^앞서 보낸 예약이 접수돼 있습니다\. ?고친 내용은 송도센터(\([\d-]+\))?로 전화해 알려 주세요\./);
      assert.deepEqual([...s.rows.values()].map((r) => r[name]), [saved], '센터에 남은 내용');
      if (process.env.BADNET_SHOTS) await done.screenshot({ path: `${process.env.BADNET_SHOTS}/edited-${view.key}-${key}-${kind}.png` });
      // 다른 자녀로 이어 가면 보통 접수 화면으로 돌아온다
      await done.locator('[data-another]').click();
      await skip(page, 4_000);
      await fill(form, kind, '가짜동생');
      await press(form);
      assert.equal(await outcome(page, form), '접수');
      assert.match(await text(done), /^예약이 접수되었습니다\. ?송도센터에서 확인 후/);
      assert.equal(s.rows.size, 2);
      assert.deepEqual(s.errors, []);
      await s.context.close();
    });

  test(`${view.key} 예약 기록: 기간이 지난 것은 예약 화면을 다시 열면 지워진다(처리방침 8항)`, async () => {
    const s = await world(view);
    const page = await s.context.newPage();
    await page.goto(`${base}/privacy/`);
    const now = Date.now();
    const put = (list) => page.evaluate((v) => localStorage.setItem('weiz.booking.recent', JSON.stringify(v)), list);
    const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('weiz.booking.recent') ?? '[]').map((r) => r.k));
    await put([{ at: now - 120_000, k: '접수1분지남' }, { at: now - 25 * 3_600_000, k: '모름하루지남', s: 'unknown', id: 'a', f: 'x' }, { at: now - 3_600_000, k: '모름한시간', s: 'unknown', id: 'b', f: 'y' }]);
    await page.goto(`${base}/reserve/`);
    await page.waitForFunction(() => !/지남/.test(localStorage.getItem('weiz.booking.recent') ?? ''), undefined, { timeout: 5_000 }).catch(() => undefined);
    assert.deepEqual(await kept(), ['모름한시간']);
    await s.context.close();
  });

  for (const key of ['reserve', 'post'])
    for (const [mode, told] of [['500', /^잠시 후 다시 시도해 주세요/], ['429', /^잠시 후 다시 시도해 주세요/], ['cut', UNSURE], ['hang', UNSURE]])
      test(`${view.key} ${place(key).name}: ${mode} → 안내가 사실과 같고, 다시 누르면 접수 1건`, async () => {
        const s = await world(view);
        // 답 없음: 10초 제한을 1초로 줄인다(제한 값은 supabase-timeout.test.ts 가 본다)
        if (mode === 'hang') await s.context.addInitScript(() => { const real = AbortSignal.timeout.bind(AbortSignal); AbortSignal.timeout = () => real(1_000); });
        const { page, form } = await openAt(s, place(key), 'test');
        await fill(form, 'test');
        const typed = await values(form);
        s.mode = mode;
        await press(form);
        assert.match(await outcome(page, form), told);
        assert.deepEqual(await values(form), typed, '적은 내용이 바뀜');
        if (told === UNSURE) await skip(page, 61_000);
        s.mode = 'ok';
        await press(form);
        await page.locator('[data-booking-result]:not([hidden])').waitFor();
        assert.equal(s.rows.size, 1, `접수 ${s.rows.size}건`);
        await s.context.close();
      });

  for (const key of ['reserve', 'post'])
    test(`${view.key} ${place(key).name}: 내 예약으로 정원이 찬 뒤 다시 누르면 "마감"이 아니라 "확인하지 못했습니다"`, async () => {
      const s = await world(view);
      const { page, form } = await openAt(s, place(key), 'event');
      await fill(form, 'event');
      s.mode = 'lost';
      await press(form);
      assert.match(await outcome(page, form), UNSURE);
      await skip(page, 61_000);
      s.mode = 'full';
      await press(form);
      await page.waitForFunction(() => document.querySelector('[data-submit]:not(:disabled)'));
      assert.match(await outcome(page, form), UNSURE);
      assert.deepEqual({ received: s.received, rows: s.rows.size }, { received: 2, rows: 1 });
      await s.context.close();
    });

  for (const key of ['reserve', 'post'])
    test(`${view.key} ${place(key).name}: 보내는 중 새로 고친 뒤 같은 예약을 또 보내도(새로 고친 쪽 · 다른 탭) 접수 1건`, async () => {
      const s = await world(view);
      // 보낸 시각을 다음 쪽이 견주므로 이 쪽의 시계는 건드리지 않는다
      const { page, form } = await openAt(s, place(key), 'test', false);
      await fill(form, 'test');
      s.mode = 'hang';
      await press(form);
      while (!s.rows.size) await page.waitForTimeout(50);
      await page.reload();
      s.mode = 'ok';
      const again = await openAt(s, place('reserve'), 'test');
      await skip(again.page, 61_000);
      await fill(again.form, 'test');
      await press(again.form);
      assert.equal(await outcome(again.page, again.form), '접수');
      assert.equal(s.rows.size, 1, `접수 ${s.rows.size}건`);
      await s.context.close();
    });

  test(`${view.key} 여섯 곳: 빠르게 두 번 누르면 요청 1번 · 접수 1건`, async () => {
    for (const at of PLACES) {
      const s = await world(view);
      const { page, form } = await openAt(s, at, at.kinds.at(-1));
      await fill(form, at.kinds.at(-1));
      await form.locator('[data-submit]').dblclick();
      await page.locator('[data-booking-result]:not([hidden])').waitFor();
      assert.deepEqual({ received: s.received, rows: s.rows.size }, { received: 1, rows: 1 }, at.name);
      await s.context.close();
    }
  });

  for (const [key, kind] of [['hub', 'event'], ['center', 'test'], ['reserve', 'consult'], ['reserve', 'event'], ['post', 'test'], ['events', 'event']])
    test(`${view.key} ${place(key).name} ${kind}: 적다가 탭이 다시 불리면 고른 값을 되살리고, 이름 · 연락처는 저장소에 두지 않는다`, async () => {
      const s = await world(view);
      const { page, form } = await openAt(s, place(key), kind);
      await fill(form, kind);
      const picks = async (f) => Object.fromEntries((await values(f)).map((v) => v.split(/=(.*)/s).slice(0, 2)).filter(([n]) => ['kind', 'center_id', 'event_id', 'subject', 'preferred_date', 'preferred_time', 'grade'].includes(n)));
      const before = await picks(form);
      // 돌려 봐도 그대로
      await page.setViewportSize({ width: view.height, height: view.width });
      assert.deepEqual(await picks(form), before, '돌리니 값이 바뀜');
      await page.setViewportSize({ width: view.width, height: view.height });
      // 떠나는 순간 무엇을 적는가: 앱을 나간 것을 흉내 낸다
      const kept = await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        return decodeURIComponent(JSON.stringify([{ ...localStorage }, { ...sessionStorage }]).replace(/%(?![0-9a-f]{2})/gi, ''));
      });
      for (const pii of ['가짜학생', '0100000', '010-0000', '가람중']) assert.ok(!kept.includes(pii), `저장소에 ${pii}`);
      await page.reload();
      const back = page.locator('[data-booking-form]').first();
      await page.waitForFunction((g) => document.querySelector('[data-booking-form] [name="grade"]').value === g, before.grade, { timeout: 5_000 }).catch(() => undefined);
      if (kind === 'event') await page.waitForFunction((id) => document.querySelector('[data-booking-form] [name="event_id"]').value === id, before.event_id, { timeout: 5_000 }).catch(() => undefined);
      assert.deepEqual(await picks(back), before, '고른 값을 잃음');
      assert.match(await text(back.locator('[data-form-notice]')), /^화면이 다시 열려 고르셨던 내용만 되살렸습니다\./);
      assert.equal(await back.locator('[name="privacy_agreed"]').isChecked(), false, '동의는 다시 받는다');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz.booking.picks')), null, '되살린 뒤 지움');
      // 이어서 채우면 그대로 접수된다
      await skip(page, 4_000);
      await back.locator('[name="student_name"]').fill('가짜학생');
      await back.locator('[name="school"]').fill('[가짜]가람중');
      await back.locator('[name="parent_phone"]').fill('010-0000-0000');
      await back.locator('[name="privacy_agreed"]').check();
      await press(back);
      await page.locator('[data-booking-result]:not([hidden])').waitFor();
      assert.equal(s.rows.size, 1);
      assert.equal([...s.rows.values()][0].kind, kind);
      assert.deepEqual(s.errors, []);
      await s.context.close();
    });

  // 예약 스크립트가 오기 전에 고르고 떠남(PR 407 재채점 — 스크립트가 늦으면 고른 것으로 세지 않아 가끔 잃었다). 오는 때를 시험이 정한다
  for (const key of ['hub', 'center', 'reserve'])
    for (const when of ['오지 않은 채', '온 뒤에', '양식 조각만 온 채'])
      test(`${view.key} ${place(key).name}: 스크립트가 오기 전에 고르고 ${when} 앱을 나갔다 탭이 다시 불리면 고른 값을 되살린다`, async () => {
        const s = await world(view);
        let free;
        const held = new Promise((ok) => (free = ok));
        const hold = when === '양식 조각만 온 채' ? '**/_astro/booking-send*.js' : '**/_astro/*.js';
        await s.context.route(hold, async (r) => {
          await held;
          await r.continue().catch(() => undefined); // 떠난 쪽의 요청
        });
        const page = await s.context.newPage();
        page.on('pageerror', (e) => s.errors.push(e.message));
        await page.goto(base + place(key).path, { waitUntil: 'commit' });
        const form = page.locator('[data-booking-form]').first();
        // 그 자리에서 고르기만 한다(초점 · 스크롤이 조각을 부르지 않게)
        const pick = (f) =>
          f.evaluate((el) => {
            for (const [n, v] of [['kind', 'consult'], ['grade', '중1'], ['method', 'phone']]) {
              const c = el.elements[n];
              c.value = v;
              c.dispatchEvent(new Event('change', { bubbles: true }));
            }
          });
        // 양식 뒤까지 읽었으면 그 앞 스크립트가 돌았다(그 전에는 스타일을 기다리느라 화면도 그려지지 않는다)
        await page.locator('footer').last().waitFor({ state: 'attached' });
        if (when === '양식 조각만 온 채') await page.waitForLoadState('load');
        await pick(form);
        if (when === '온 뒤에') {
          free();
          await form.scrollIntoViewIfNeeded();
          await page.waitForLoadState('networkidle');
        }
        await page.evaluate(() => {
          Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        const kept = await page.evaluate(() => JSON.parse(sessionStorage.getItem('weiz.booking.picks') ?? 'null')?.v ?? null);
        assert.deepEqual({ kind: kept?.kind, grade: kept?.grade, method: kept?.method }, { kind: 'consult', grade: '중1', method: 'phone' }, '떠날 때 고른 값을 적지 않음');
        free();
        await page.reload();
        s.errors.length = 0; // 여는 중에 떠나면 웹킷이 취소된 스크립트를 쪽 오류로 적는다 — 다시 연 쪽만 본다
        const back = page.locator('[data-booking-form]').first();
        await page.waitForFunction(() => /다시 열려/.test(document.querySelector('[data-booking-form] [data-form-notice]').textContent), undefined, { timeout: STALL_WAIT_MS }).catch(() => undefined);
        const got = await values(back);
        for (const v of ['kind=consult', 'grade=중1', 'method=phone']) assert.ok(got.includes(v), `고른 값을 잃음: ${v}`);
        assert.equal(await page.evaluate(() => sessionStorage.getItem('weiz.booking.picks')), null, '되살린 뒤 지움');
        assert.deepEqual(s.errors, []);
        await s.context.close();
      });

  test(`${view.key} 예약 양식: 뒤로 가기로 돌아와 브라우저가 되살린 값은 스크립트가 늦게 와도 그대로 — 동의를 풀거나 "다시 열려"라고 하지 않는다`, async () => {
    for (const key of ['hub', 'reserve']) {
      const s = await world(view);
      const { page, form } = await openAt(s, place(key), 'consult');
      await fill(form, 'consult');
      const agreed = (f) => f.locator('[name="privacy_agreed"]').isChecked();
      // 이름 · 학교는 자동 완성을 끈 칸이라 브라우저도 되살리지 않는다
      const kept = async (f) => (await values(f)).filter((v) => !/^(student_name|school)=/.test(v));
      const before = await kept(form);
      assert.equal(await agreed(form), true, '시험 전제: 동의함');
      // 그 쪽을 다 연 뒤에 돌아온다(여는 중에 떠나면 웹킷이 취소된 스크립트를 쪽 오류로 적는다)
      await page.goto(`${base}/privacy/`, { waitUntil: 'networkidle' });
      // 늦게 받는 조각이 되살리기보다 늦게 오는 느린 통신
      await s.context.route('**/_astro/booking-more*.js', async (r) => {
        await new Promise((ok) => setTimeout(ok, 1_200));
        await r.continue();
      });
      await page.goBack();
      const back = page.locator('[data-booking-form]').first();
      await page.waitForLoadState('load');
      await page.waitForTimeout(2_500);
      assert.deepEqual(await kept(back), before, `${key}: 뒤로 온 뒤 값`);
      assert.equal(await agreed(back), true, `${key}: 뒤로 온 뒤 동의가 풀림`);
      assert.doesNotMatch(await text(back.locator('[data-form-notice]')), /다시 열려/);
      assert.deepEqual(s.errors, []);
      await s.context.close();
    }
  });

  // 파일마다 다시 열어 오래 걸린다 — 웹킷은 /reserve/ 만, 1280 은 360 과 같은 파일이라 뺀다
  for (const key of view.key === 'chrome360' ? ['hub', 'center', 'reserve'] : view.key === 'webkit390' ? ['reserve'] : [])
    test(`${view.key} ${place(key).name}: 스크립트 하나가 막혀도(파일마다) 접수되거나 전화 안내가 나오고, 적은 내용이 주소로 새지 않는다`, async () => {
      const s = await world(view);
      const files = new Set();
      const probe = await openAt(s, place(key), 'test', false);
      for (const n of await probe.page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name))) if (/\/_astro\/.*\.js$/.test(n)) files.add(new URL(n).pathname);
      await probe.page.close();
      assert.ok(files.size >= 3, [...files].join());
      const bad = [];
      for (const file of files) {
        await s.context.route(`**${file}`, (r) => r.abort());
        const before = s.rows.size;
        const page = await s.context.newPage();
        await page.goto(base + place(key).path);
        const form = page.locator('[data-booking-form]').first();
        await form.scrollIntoViewIfNeeded();
        await page.waitForLoadState('networkidle');
        // 앞 바퀴와 같은 예약이 되지 않게 이름을 달리한다. 1분 4건 막기는 저장소를 비워 넘긴다
        await page.evaluate(() => localStorage.clear());
        await form.locator('[name="kind"]').selectOption('test');
        await form.locator('[name="center_id"]').selectOption('songdo');
        await fill(form, 'test', `가짜${files.size}${bad.length}${before}`).catch((e) => bad.push(`${file}: 채우지 못함 ${e.message.split('\n')[0]}`));
        await press(form);
        const said = await page
          .waitForFunction(() => {
            const shown = (q) => [...document.querySelectorAll(q)].find((e) => e.checkVisibility() && e.textContent.trim());
            if (shown('[data-booking-result]:not([hidden])')) return '접수';
            const n = shown('[data-submit-error]:not([hidden]), [data-form-notice]:not([hidden])');
            return n && !/접수하고 있습니다|준비를 하고 있습니다/.test(n.textContent) ? n.textContent.replace(/\s+/g, ' ').trim() : null;
          }, undefined, { timeout: LOAD_MAX_MS + 5_000 })
          .then((h) => h.jsonValue(), () => '아무 말 없음');
        if (said === '접수' ? s.rows.size !== before + 1 : s.rows.size !== before || !/전화|새로 고/.test(said)) bad.push(`${file}: ${said} · 접수 ${s.rows.size - before}건`);
        if (/student_name|%EA/.test(page.url())) bad.push(`${file}: 주소로 샘`);
        if (process.env.BADNET_SHOW) console.log(view.key, key, file, said.slice(0, 90));
        await page.close();
        await s.context.unroute(`**${file}`);
      }
      assert.deepEqual(bad, []);
      await s.context.close();
    });

  test(`${view.key} 여섯 곳: 틀린 값은 칸 아래에 오류가 보이고 처음 틀린 칸으로 가며, 접수 0건`, async () => {
    for (const at of PLACES) {
      const kind = at.kinds[0];
      const s = await world(view);
      const { page, form } = await openAt(s, at, kind);
      const cases = [
        ['parent_phone', (f) => f.locator('[name="parent_phone"]').fill('02-123'), 'parent_phone'],
        ['학년 안 고름', (f) => f.locator('[name="grade"]').selectOption(''), 'grade'],
        ...(kind === 'event' ? [] : [
          ['지난 날짜', (f) => f.locator('[name="preferred_date"]').fill(day(-7, 3)), 'preferred_date'],
          ['일요일', (f) => f.locator('[name="preferred_date"]').fill(day(1, 0)), 'preferred_date'],
        ]),
      ];
      for (const [what, spoil, first] of cases) {
        await fill(form, kind);
        await spoil(form);
        await press(form);
        const where = `${at.name} ${what}`;
        await page.waitForFunction((n) => document.activeElement?.getAttribute('name') === n, first, { timeout: 5_000 }).catch(() => undefined);
        const seen = await form.evaluate((f, n) => {
          const c = f.querySelector(`[name="${n}"]`);
          const said = (c.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)).filter((e) => e && e.checkVisibility() && e.textContent.trim() && !e.id.endsWith('sibling-hint'));
          const r = c.getBoundingClientRect();
          const gap = said.length ? Math.min(...said.map((e) => e.getBoundingClientRect().top - r.bottom)) : null;
          return { focus: document.activeElement?.getAttribute('name'), invalid: c.getAttribute('aria-invalid'), near: gap !== null && gap > -4 && gap < 80, inView: r.top >= 0 && r.bottom <= innerHeight };
        }, first);
        assert.deepEqual(seen, { focus: first, invalid: 'true', near: true, inView: true }, where);
      }
      assert.deepEqual({ received: s.received, rows: s.rows.size }, { received: 0, rows: 0 }, at.name);
      await s.context.close();
    }
  });
}
