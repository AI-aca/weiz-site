/**
 * 두 번째 걷기(2026-12-25)에서 찾은 것이 되돌아오지 않게 하는 시험(ci:local --with-e2e 의 ui-narrow 단계, CI e2e-ui 갈래).
 *
 * - 아주 좁은 폭(180 · 200 · 240 — 휴대폰에서 글자를 크게 키운 폭) · 320 · 360: 띄어쓰기 없는 긴 이름이 와도 화면 · 칸 밖으로 나가지 않고,
 *   글이 한 글자씩 세로로 쌓이지 않고, 상태 글과 단추가 겹치지 않는다. 창 안 예약도 같다.
 * - 첫 장면의 넘김 단추 줄이 [오시는 길] 단추를 가리지 않는다(글꼴이 늦게 와도).
 * - 예약 양식 센터 칸 아래 전화 한 줄이 고른 센터를 따르고, 센터 화면의 머리 · 아래 막대는 그 센터 그대로다.
 * - 가까운 순서로 바뀌면 번호도 01 부터 다시 매긴다. 없는 글의 제목은 쉬운 문장이다.
 * - 스크립트가 오기 전에 누른 메뉴 · [센터 전화] · [내 위치에서 가까운 센터]가 헛되지 않는다.
 * - 같은 옅은 바탕 구역이 잇달아 붙으면 사이에 1px 줄이 있다.
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 scripts/ui-audit/narrow.e2e.mjs   (포트 UI_NARROW_PORT, 기본 4498)
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { launch, openPage, settle, startPreview } from './harness.mjs';

const PORT = Number(process.env.UI_NARROW_PORT ?? 4498);
const WIDTHS = [360, 320, 240, 200, 180];
const CENTERS = ['songdo', 'cheongna', 'baegot', 'gimpo'];
/** 지어낸 긴 이름(띄어쓰기 없음) — 실제 법인 이름 · 주소가 아니다 */
const LONG = '가나다라마바사아자차카타파하가나다라마바사아자차카타파하';

let base;
let stop;
let browser;
before(async () => {
  ({ base, stop } = await startPreview(PORT));
  browser = await launch();
});
after(async () => {
  await browser?.close();
  stop?.();
});

/** 브라우저 안: 긴 값을 넣고, 펼칠 것을 펼치고, 화면 밖 그리기 미룸을 끈다 */
function prepare(long) {
  const style = document.createElement('style');
  style.textContent = '*{content-visibility:visible!important}';
  document.head.append(style);
  for (const el of document.querySelectorAll('[data-consent-corp], .events__name, .pcard__title, .post__title, .detail__title, .map__row dd')) el.textContent = long;
  for (const d of document.querySelectorAll('details')) d.open = true;
}

/** 브라우저 안: 화면 · 칸 밖으로 나간 것, 한 글자씩 쌓인 글, 겹친 상태 칸 */
function scan(scope) {
  const root = scope ? document.querySelector(scope) : document.body;
  const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest('.sr-only, .hc__count, svg');
  const name = (el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`;
  const boxed = (el) => {
    const s = getComputedStyle(el);
    return parseFloat(s.borderRightWidth) > 0 || !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(s.backgroundColor) || s.overflowX !== 'visible';
  };
  /** 가장 가까운 칸(테두리 · 바탕이 있는 조상)의 오른쪽 끝. 옆으로 넘기는 줄 안에서는 그 줄의 칸까지만 본다 */
  const limit = (el) => {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      // 창 본문은 위아래로만 넘기는 칸이다(가로도 auto 로 계산된다) — 옆으로 넘기는 줄로 보면 창 안 넘침을 하나도 못 잡는다(PR 379 채점 1)
      if ((/auto|scroll/.test(s.overflowX) && !a.matches('dialog, .pmodal__body')) || s.textOverflow === 'ellipsis' || s.webkitLineClamp !== 'none') return Infinity;
      if (boxed(a)) return a.getBoundingClientRect().right;
    }
    return innerWidth;
  };
  const bad = [];
  if (document.documentElement.scrollWidth > innerWidth) bad.push(`화면이 옆으로 넘침 ${document.documentElement.scrollWidth}`);
  for (const el of document.querySelectorAll('.pmodal__body')) {
    if (seen(el) && el.scrollWidth > el.clientWidth) bad.push(`창 본문이 옆으로 넘침 ${el.scrollWidth}/${el.clientWidth}`);
  }
  for (const el of root.querySelectorAll('*')) {
    if (!seen(el) || el.matches('option, br, source, script, style')) continue;
    if (boxed(el) || el.matches('input, select, button')) {
      const over = el.getBoundingClientRect().right - limit(el);
      if (over > 1) bad.push(`${name(el)} 칸 밖 ${Math.round(over)}px`);
    }
    // 잘리는 칸(말줄임 · 줄 수 제한)은 뺀다
    if (getComputedStyle(el).overflowX !== 'visible') continue;
    for (const node of el.childNodes) {
      const text = node.nodeType === 3 ? node.textContent.trim() : '';
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      const own = boxed(el) ? el.getBoundingClientRect().right : limit(el);
      if (r.right - own > 1) bad.push(`${name(el)} 글이 칸 밖 ${Math.round(r.right - own)}px "${text.slice(0, 16)}"`);
      const lines = new Set([...range.getClientRects()].map((x) => Math.round(x.top))).size;
      if (text.length > 3 && lines > 2 && lines >= text.replace(/\s/g, '').length * 0.7) bad.push(`${name(el)} 한 글자씩 쌓임 "${text.slice(0, 16)}"`);
    }
  }
  const hit = (a, b) => a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1;
  for (const line of root.querySelectorAll('.pcard__over-line')) {
    const over = seen(line) ? line.getBoundingClientRect().bottom - line.closest('.pcard__media').getBoundingClientRect().bottom : 0;
    if (over > 1) bad.push(`사진 위 날짜가 사진 아래로 잘림 ${Math.round(over)}px`);
  }
  for (const ev of root.querySelectorAll('.pcard__ev')) {
    if (!seen(ev)) continue;
    const card = ev.closest('.pcard');
    const rects = [...ev.querySelectorAll('.pcard__ev-state, .pcard__ev-btn'), card.querySelector('.pcard__title'), card.querySelector('.pcard__media')]
      .filter((el) => el && seen(el))
      .map((el) => [name(el), el.getBoundingClientRect()]);
    rects.forEach(([an, a], i) => rects.slice(i + 1).forEach(([bn, b]) => hit(a, b) && bad.push(`${an} ↔ ${bn} 겹침`)));
  }
  return [...new Set(bad)];
}

/** 다섯 폭에서 훑어 걸린 곳을 모은다 */
async function narrow(page, at, scope) {
  const found = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 640 });
    await page.waitForTimeout(150);
    for (const b of await page.evaluate(scan, scope)) found.push(`${width} ${at}: ${b}`);
  }
  return found;
}

const PAGES = [
  '/',
  ...CENTERS.map((c) => `/${c}/`),
  ...CENTERS.map((c) => `/reserve/?center=${c}`),
  '/reserve/?center=baegot&type=consult',
  '/reserve/?center=gimpo&type=event',
  '/notices/',
  '/songdo/notices/',
  '/songdo/notices/231/',
  '/songdo/stories/',
  '/songdo/notices/view/?no=99999',
  '/events/',
  '/results/',
  '/admission/',
  '/songdo/tuition/',
  '/privacy/',
  '/none/',
];
/** 쪽 셋씩 나란히(시험 하나 안에서만 — 묶음은 한 번에 하나) */
async function pool(items, run, size = 3) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => {
    for (let item; (item = queue.shift()); ) await run(item);
  }));
}
test('좁은 폭 180 · 200 · 240 · 320 · 360: 긴 이름이 와도 칸 · 화면 밖으로 나가지 않는다', async () => {
  const found = [];
  await pool(PAGES, async (path) => {
    const { page, context, errors } = await openPage(browser, base + path, { reduce: true });
    await settle(page);
    await page.evaluate(prepare, LONG);
    found.push(...(await narrow(page, path, '')), ...errors.map((e) => `${path}: ${e}`));
    await context.close();
  });
  assert.deepEqual(found.sort(), []);
});

test('좁은 폭: 글 안에서 연 예약 창도 긴 법인 이름에 넘치지 않는다', async () => {
  const { page, context } = await openPage(browser, `${base}/songdo/notices/231/`, { reduce: true });
  await page.locator('[data-post-article] a[href*="/reserve/"]:visible').first().click();
  await page.locator('dialog.pmodal .bf-consent').waitFor();
  await page.evaluate(prepare, LONG);
  const found = await narrow(page, '예약 창', 'dialog.pmodal');
  await context.close();
  assert.deepEqual(found, []);
});

/** 가짜 빌드에는 센터 전화가 없다 — 지어낸 번호 두 개를 이어 적은 가장 긴 꼴("번호 / 번호")을 넣어 연다 */
async function withPhones(path, width) {
  const { page, context } = await openPage(browser, 'about:blank', { width, reduce: true });
  await context.route(base + path.split('?')[0] + '**', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    let n = 0;
    const body = (await res.text())
      .replace(/&quot;phone&quot;:null,&quot;phoneText&quot;:&quot;[^&]*&quot;/g, () => (n += 1) && `&quot;phone&quot;:&quot;032-000-000${n} / 010-0000-000${n}&quot;,&quot;phoneText&quot;:&quot;032-000-000${n} / 010-0000-000${n}&quot;`)
      .replace(/\[[^\[\]<>"&]*센터 전화번호\]/g, '032-000-0009 / 010-0000-0009');
    await route.fulfill({ response: res, body });
  });
  await page.goto(base + path);
  await settle(page);
  return { page, context };
}

test('폭 180 · 200 · 320: 네 센터의 예약 화면 · 첫 화면이 긴 센터 전화에도 옆으로 넘치지 않고, 전화 한 줄이 센터 칸 폭 안에 있다', async () => {
  const found = [];
  await pool(CENTERS.flatMap((c) => [`/reserve/?type=test&center=${c}`, `/${c}/`].flatMap((path) => [180, 200, 320].map((width) => [c, path, width]))), async ([c, path, width]) => {
    const { page, context } = await withPhones(path, width);
    const select = page.locator('[data-booking-form] select[name="center_id"]');
    await select.selectOption('');
    await select.selectOption(c);
    const line = page.locator('[data-booking-form] select[name="center_id"] ~ a[data-center-phone-link]');
    assert.match(await line.innerText(), /032-000-\d{4} \/ 010-0000-\d{4}/, '긴 전화가 들어가야 뜻이 있는 시험이다');
    for (const b of await page.evaluate(scan, '')) found.push(`${width} ${path}: ${b}`);
    const over = await line.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Math.round(range.getBoundingClientRect().right - el.parentElement.querySelector('select').getBoundingClientRect().right);
    });
    if (over > 0) found.push(`${width} ${path}: 전화 한 줄이 센터 칸보다 ${over}px 나감`);
    await context.close();
  });
  assert.deepEqual(found.sort(), []);
});

test('폭 180 · 200: 센터 첫 화면 소식지 카드의 사진 위에 제목이 남는다', async () => {
  const lost = [];
  for (const width of [180, 200]) {
    const { page, context } = await openPage(browser, `${base}/songdo/notices/`, { width, reduce: true });
    await settle(page);
    const card = await page.evaluate(() => [...document.querySelectorAll('.pcard')].find((c) => c.querySelector('.pcard__over-kind')?.textContent === '소식지')?.outerHTML);
    assert.ok(card, '공지 목록에 소식지 카드가 있어야 뜻이 있는 시험이다');
    await page.goto(`${base}/songdo/`);
    await settle(page);
    const got = await page.evaluate((html) => {
      const li = document.querySelector('#notice .crow > li');
      li.innerHTML = html;
      const month = li.querySelector('.pcard__over-title');
      const full = month.dataset.full ?? month.textContent; // 좁은 목록에서 이미 말줄임했으면 줄이기 전 글(card-over-fit.ts)
      delete month.dataset.full;
      month.textContent = full.replace(/^\[가짜\] /, ''); // 관리자 화면이 만드는 소식지 제목 꼴("2027년 5월 소식지")로
      const [a, b, kind] = [month, li.querySelector('.pcard__media'), li.querySelector('.pcard__over-kind')].map((el) => el.getBoundingClientRect());
      return { text: month.textContent, inside: month.checkVisibility() && a.height > 0 && month.scrollHeight <= month.clientHeight + 1 && a.top >= kind.bottom && a.bottom <= b.bottom && a.right <= b.right + 6 };
    }, card);
    assert.match(got.text, /^\d{4}년 \d{1,2}월 소식지$/);
    if (!got.inside) lost.push(`${width}: ${got.text}`);
    await context.close();
  }
  assert.deepEqual(lost, []);
});

test('첫 장면: 아주 좁은 폭에서도 넘김 단추 줄이 [오시는 길] 단추와 12px 넘게 떨어진다', async () => {
  const gaps = [];
  await pool(CENTERS.flatMap((center) => [180, 200].map((width) => [center, width])), async ([center, width]) => {
      const { page, context } = await openPage(browser, 'about:blank', { width, height: 400 });
      await context.route('**/*.woff2', async (route) => {
        await new Promise((r) => setTimeout(r, 1200));
        await route.continue();
      });
      await page.goto(`${base}/${center}/`);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(700);
      const gap = await page.evaluate(() => {
        const spot = document.querySelector('[data-hc-spot]');
        const bar = document.querySelector('[data-hc-bar]');
        return getComputedStyle(bar).position === 'relative' ? Math.round(bar.getBoundingClientRect().top - spot.previousElementSibling.getBoundingClientRect().bottom) : 99;
      });
      if (gap < 12) gaps.push(`${center} ${width}: ${gap}px`);
      await context.close();
    });
  assert.deepEqual(gaps, []);
});

test('예약 양식: 센터 칸 아래 전화 한 줄이 고른 센터를 따르고, 센터 화면의 머리 · 아래 막대는 그 센터 그대로다', async () => {
  const { page, context } = await openPage(browser, 'about:blank', { width: 360, reduce: true });
  // 가짜 빌드에는 센터 전화가 없다 — 지어낸 번호를 넣는다
  await context.route(`${base}/songdo/`, async (route) => {
    const res = await route.fetch();
    let n = 0;
    const body = (await res.text()).replace(/&quot;phone&quot;:null,&quot;phoneText&quot;:&quot;[^&]*&quot;/g, () => (n += 1) && `&quot;phone&quot;:&quot;032-000-000${n}&quot;,&quot;phoneText&quot;:&quot;032-000-000${n}&quot;`);
    await route.fulfill({ response: res, body });
  });
  await page.goto(`${base}/songdo/`);
  await settle(page);
  const outside = () => page.evaluate(() => [...document.querySelectorAll('body > header, [data-bottom-bar]')].map((el) => el.textContent + [...el.querySelectorAll('a')].map((a) => a.href)).join('|'));
  const before = await outside();
  assert.match(before, /송도센터[\s\S]*전화/, '머리 · 아래 막대');
  const form = page.locator('[data-booking-form]');
  const select = form.locator('select[name="center_id"]');
  const line = form.locator('select[name="center_id"] ~ a[data-center-phone-link]');
  assert.equal(await line.count(), 1, '센터 칸 아래 전화 한 줄');
  const centers = await page.locator('[data-booking-root]').evaluate((el) => JSON.parse(el.dataset.centers));
  for (const id of ['songdo', 'gimpo', 'songdo']) {
    await select.selectOption(id);
    const c = centers.find((x) => x.id === id);
    assert.equal((await line.textContent()).replace(/\s+/g, ' ').trim(), `${c.name} 전화 ${c.phoneText}`, id);
    assert.equal(await line.getAttribute('href'), `tel:${c.phone.split('/')[0].replace(/\D/g, '')}`, id);
    const [a, b] = [await select.boundingBox(), await line.boundingBox()];
    assert.ok(b.height >= 44 && b.y >= a.y + a.height && b.y - (a.y + a.height) <= 8, `${id}: 칸 바로 아래 44px`);
    assert.deepEqual(await outside(), before, `${id}: 센터 화면의 머리 · 아래 막대는 그대로`);
  }
  await select.selectOption('');
  assert.equal(await line.isVisible(), false, '센터를 고르지 않으면 줄이 없다');
  await context.close();
});

test('가까운 센터 순서로 바뀌면 번호도 01 부터 다시 매긴다', async () => {
  const { page, context } = await openPage(browser, `${base}/`, { width: 360 });
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 37.21, longitude: 127.0 });
  const numbers = () => page.locator('.picker__no').evaluateAll((els) => els.map((el) => el.textContent.trim()));
  const names = () => page.locator('.picker__name').allTextContents();
  const [order, first] = [await numbers(), await names()];
  await page.locator('[data-locate]').click();
  await page.waitForFunction(() => /정렬했습니다/.test(document.querySelector('[data-notice]').textContent));
  assert.notDeepEqual(await names(), first, '차례가 바뀌어야 뜻이 있는 시험이다');
  assert.deepEqual(await numbers(), order);
  await context.close();
});

test('없는 글 · 일정: 큰 제목이 "…을 찾을 수 없습니다" 이고 까닭은 아래 한 번만 나온다', async () => {
  const none = '00000000-0000-0000-0000-000000000000';
  const cases = [
    ['/songdo/notices/view/?no=99999', '글을 찾을 수 없습니다'],
    ['/notices/view/?no=99999', '글을 찾을 수 없습니다'],
    ['/songdo/stories/view/?no=99999', '글을 찾을 수 없습니다'],
    ['/admission/view/?no=99999', '글을 찾을 수 없습니다'],
    [`/events/view/?id=${none}`, '일정을 찾을 수 없습니다'],
    [`/events/?id=${none}`, '일정을 찾을 수 없습니다'],
    [`/songdo/notices/event/?id=${none}`, '일정을 찾을 수 없습니다'],
    // 일정 번호가 빠진 주소(링크가 잘림)도 빈 화면이 아니다(걷기 3차 2026-12-25)
    ['/songdo/notices/event/', '일정을 찾을 수 없습니다'],
  ];
  for (const [path, title] of cases) {
    const { page, context } = await openPage(browser, base + path, { width: 360 });
    // 안내가 끝내 안 나오면 아래 단언이 빈 제목으로 떨어진다
    await page.locator('[data-state="message"], [data-missing]:not([hidden])').first().waitFor({ timeout: 15_000 }).catch(() => undefined);
    const main = page.locator('[data-post-article], [data-event-detail]');
    assert.deepEqual(await main.locator('h1:visible, h2:visible').allTextContents(), [title], path);
    const text = await main.innerText();
    assert.equal(text.split('찾을 수 없습니다').length - 1, 1, `${path}: 같은 말을 되풀이하지 않는다`);
    // 번호가 빠진 주소는 삭제된 것이 아니라 링크가 잘린 것이라고 말한다(PR 390 채점)
    assert.match(text, path.endsWith('/event/') ? /주소에 일정 번호가 없습니다/ : /공개가 끝/, `${path}: 까닭`);
    await context.close();
  }
});

/** 스크립트를 붙잡아 둔 화면(느린 연결). 쪽 안에 적힌 모듈도 문서가 다 오기 전에는 돌지 않으므로 밖에서 받는 파일로 바꿔 함께 붙잡는다. release() 하면 이어서 돈다 */
async function heldPage(path, options = {}) {
  const { page, context, errors } = await openPage(browser, 'about:blank', { width: 360 });
  if (options.geo) {
    await context.grantPermissions(['geolocation'], { origin: base });
    await context.setGeolocation(options.geo);
  }
  let release;
  const gate = new Promise((r) => (release = r));
  const inline = [];
  await context.route('**/_astro/**/*.js', async (route) => {
    await gate;
    await route.continue();
  });
  await context.route('**/_astro/held/*.js', async (route) => {
    await gate;
    await route.fulfill({ contentType: 'text/javascript', body: inline[Number(/(\d+)\.js$/.exec(route.request().url())[1])] });
  });
  await context.route(base + path, async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(/<script type="module">([\s\S]*?)<\/script>/g, (_, code) => `<script type="module" src="/_astro/held/${inline.push(code) - 1}.js"></script>`);
    await route.fulfill({ response: res, body });
  });
  await page.goto(base + path, { waitUntil: 'commit' });
  return { page, context, errors, release };
}

test('스크립트가 오기 전: 메뉴가 열리고 닫히며, 온 뒤에도 그대로 이어진다', async () => {
  const { page, context, errors, release } = await heldPage('/');
  const toggle = page.locator('[data-menu-toggle]');
  const menu = page.locator('[data-menu]');
  await toggle.click();
  assert.equal(await menu.isVisible(), true, '눌러서 열림');
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await toggle.getAttribute('aria-label'), '메뉴 닫기');
  await toggle.click();
  assert.equal(await menu.isVisible(), false, '다시 눌러서 닫힘');
  await toggle.click();
  release();
  await page.waitForLoadState('load');
  await page.waitForTimeout(500);
  assert.equal(await menu.isVisible(), true, '스크립트가 온 뒤에도 열린 채');
  await toggle.focus();
  await page.keyboard.press('Escape');
  assert.equal(await menu.isVisible(), false, 'Esc 로 닫힘');
  assert.equal(await toggle.getAttribute('aria-label'), '메뉴 열기');
  await toggle.click();
  assert.equal(await menu.isVisible(), true, '한 번 눌러 한 번만 바뀜');
  assert.deepEqual(errors, []);
  await context.close();
});

test('스크립트가 오기 전: 메뉴 안의 링크를 누르면 메뉴가 닫힌다', async () => {
  const { page, context, errors, release } = await heldPage('/');
  const menu = page.locator('[data-menu]');
  for (const late of [false, true]) {
    if (late) {
      release();
      await page.waitForLoadState('load');
      await page.waitForTimeout(500);
    }
    await page.locator('[data-menu-toggle]').click();
    await menu.locator('a[href*="#"]').first().click();
    assert.equal(await menu.isVisible(), false, late ? '온 뒤' : '오기 전');
    assert.equal(await page.locator('[data-menu-toggle]').getAttribute('aria-label'), '메뉴 열기');
  }
  assert.match(page.url(), /#/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('스크립트가 오기 전: [센터 전화] 목록이 열리고, 온 뒤에는 뒤 화면이 잠긴다', async () => {
  const { page, context, errors, release } = await heldPage('/');
  const sheet = page.locator('#bottom-sheet-call');
  const opener = page.locator('[data-sheet-open="bottom-sheet-call"]');
  await opener.click();
  assert.equal(await sheet.isVisible(), true, '눌러서 열림');
  assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-sheet-close')), true, '초점은 닫기 단추');
  await sheet.locator('[data-sheet-close]').click();
  assert.equal(await sheet.isVisible(), false, '닫기 단추로 닫힘');
  await opener.click();
  release();
  await page.waitForLoadState('load');
  await page.waitForFunction(() => [document.documentElement, document.body].some((el) => getComputedStyle(el).overflowY === 'hidden' || getComputedStyle(el).position === 'fixed'), null, { timeout: 5000 });
  await sheet.locator('[data-sheet-close]').click();
  assert.equal(await sheet.isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('스크립트가 오기 전에 누른 [내 위치에서 가까운 센터]는 온 뒤 이어서 정렬한다', async () => {
  const { page, context, errors, release } = await heldPage('/', { geo: { latitude: 37.21, longitude: 127.0 } });
  await page.locator('[data-locate]').click();
  release();
  await page.waitForFunction(() => /정렬했습니다/.test(document.querySelector('[data-notice]').textContent), null, { timeout: 5000 }).catch(() => undefined);
  assert.equal(await page.locator('.picker__name').first().textContent(), '청라센터');
  assert.deepEqual(errors, []);
  await context.close();
});

test('교습비 화면의 돌아가는 줄은 처리방침 · 입시정보 화면의 줄과 말 · 꼴이 같고, 그 말 때문에 글꼴 조각을 더 받지 않는다', async () => {
  const style = (el) => {
    const s = getComputedStyle(el);
    return [s.display, s.columnGap, s.borderTopWidth, s.paddingLeft, s.backgroundColor, s.fontSize, s.fontWeight, s.color, s.textDecorationLine, el.getBoundingClientRect().height].join(' ');
  };
  // 돌아가는 줄의 글자가 모두 처음부터 받는 조각(s)에 들어 있다 — 한 글자라도 빠지면 첫 그리기 전에 33KB 를 더 받는다
  const css = await readFile(new URL('../../src/styles/fonts.css', import.meta.url), 'utf8');
  const ranges = /Pretendard-Medium\.s\.woff2[^;]*; unicode-range: ([^;]+);/.exec(css)[1].split(', ').map((r) => r.slice(2).split('-').map((h) => parseInt(h, 16)));
  const outside = [...'←송도센터로청라시흥배곧김포한강산본돌아가기'].filter((ch) => !ranges.some(([a, b = a]) => ch.codePointAt(0) >= a && ch.codePointAt(0) <= b));
  assert.deepEqual(outside, [], '기본 글꼴 조각에 없는 글자');
  for (const width of [360, 1280]) {
    const { page, context } = await openPage(browser, `${base}/songdo/tuition/`, { width });
    const words = (el) => el.textContent.replace(/\s+/g, ' ').trim();
    const back = page.locator('.tuition__back a');
    const [mine, text] = [await back.evaluate(style), await back.evaluate(words)];
    for (const path of ['/privacy/', '/admission/']) {
      await page.goto(base + path, { referer: `${base}/songdo/` });
      const link = page.locator('[data-from-center-link]');
      assert.equal(text.replace(/\s/g, ''), (await link.evaluate(words)).replace(/\s/g, ''), `${path} ${width}: 같은 말`);
      assert.equal(mine, await link.evaluate(style), `${path} ${width}: 같은 꼴`);
    }
    await context.close();
  }
});

test('교습비 화면의 돌아가는 줄은 처음 열린 자리에서 아래 고정 단추에 가리지 않는다 — 센터마다(구글 점수 점검 2026-12-26: 시흥배곧 44px 가운데 19px 만 보임)', async () => {
  for (const c of CENTERS)
    for (const [width, height] of [[360, 640], [360, 740], [390, 844], [412, 823]]) {
      const { page, context } = await openPage(browser, `${base}/${c}/tuition/`, { width, height });
      const seen = await page.locator('.tuition__back a').evaluate((a) => {
        const r = a.getBoundingClientRect();
        const own = (y) => a.contains(document.elementFromPoint(r.left + r.width / 2, y));
        return { top: own(r.top + 1), bottom: own(r.bottom - 1), above: r.bottom <= document.querySelector('h1').getBoundingClientRect().top };
      });
      assert.deepEqual(seen, { top: true, bottom: true, above: true }, `${c} ${width}×${height}`);
      await context.close();
    }
});

test('같은 옅은 바탕 구역이 잇달아 붙으면 사이에 1px 줄이 있다', async () => {
  const missing = [];
  let pairs = 0;
  for (const path of ['/', ...CENTERS.map((c) => `/${c}/`), '/results/', '/songdo/results/', '/privacy/', '/admission/', '/events/'])
    for (const width of [360, 1280]) {
      const { page, context } = await openPage(browser, base + path, { width, reduce: true });
      const r = await page.evaluate(() => {
        const list = [...document.querySelectorAll('main > *')].filter((el) => !el.matches('script, style, dialog') && el.getBoundingClientRect().height > 1);
        const paint = (el) => getComputedStyle(el).backgroundColor;
        const white = /^(rgba\(0, 0, 0, 0\)|rgb\(255, 255, 255\))$/;
        const out = [];
        list.forEach((el, i) => {
          const prev = list[i - 1];
          if (!prev || white.test(paint(el)) || paint(el) !== paint(prev) || getComputedStyle(el).backgroundImage !== getComputedStyle(prev).backgroundImage) return;
          const s = getComputedStyle(el);
          const line = document.createElement('i');
          line.style.color = 'var(--c-line)';
          document.body.append(line);
          out.push([el.id || el.className, s.borderTopWidth === '1px' && s.borderTopStyle === 'solid' && s.borderTopColor === getComputedStyle(line).color]);
        });
        return out;
      });
      pairs += r.length;
      for (const [name, ok] of r) if (!ok) missing.push(`${path} ${width}: ${name}`);
      await context.close();
    }
  assert.deepEqual(missing, []);
  assert.ok(pairs >= CENTERS.length * 2, `센터 첫 화면의 공지사항 → 배우는 과정을 찾아야 한다(찾은 짝 ${pairs})`);
});
