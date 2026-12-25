/**
 * 자판으로만 쓰는 사람 눈의 시험(접근성 걷기 2026-12-25, ci:local --with-e2e 의 ui-a11y 단계, CI e2e-ui 갈래).
 *
 * - Tab 으로 처음부터 끝까지: 누를 것마다 초점이 한 번씩 닿고, 초점 테두리의 네 변이 모두 보인다(실제 픽셀).
 *   옆으로 넘기는 줄에서는 초점 받은 칸이 다 보이게 넘어간다.
 *   넘김 줄 · 고정 머리 · 화면 끝에 잘리거나 옆 칸에 덮이거나 바탕과 비슷한 색이면 떨어진다. axe 와 verify C4(가림)는 테두리를 보지 않는다.
 * - 적는 칸의 테두리는 바탕과 3 대 1 이상이다(WCAG 1.4.11).
 * - 예약 양식은 꼭 적을 칸을 맨 위에서 글로 알리고, 꼭 적을 칸이 아니면 이름표에 "(선택)"이 있다.
 * - 글 카드는 사진 위와 아래에 같은 글자(제목 · 날짜 · 종류)가 있어도 화면 읽기에는 한 번만 읽힌다.
 * - 통합 넘김 화면: 움직임 줄이기면 저절로 넘어가지 않고, 아니면 멈춤 단추가 있다.
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 scripts/ui-audit/a11y.e2e.mjs   (포트 UI_A11Y_PORT, 기본 4499)
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { launch, openPage, settle, startPreview } from './harness.mjs';

const PORT = Number(process.env.UI_A11Y_PORT ?? 4499);
const SIZES = [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
];
/** 한 변의 가운데 부분에서 테두리가 3 대 1 이상으로 드러나야 하는 몫 */
const SIDE_MIN = 0.6;
/** 같은 꼴(태그 · 클래스 · 부모 클래스)은 이만큼만 픽셀로 잰다 */
const PER_KIND = 2;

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

const lin = (v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** 브라우저 안: 지금 초점이 있는 것 */
function current() {
  const e = document.activeElement;
  if (!e || e === document.body) return null;
  window.__stops ??= new Map();
  const again = window.__stops.has(e);
  if (!again) window.__stops.set(e, window.__stops.size);
  const r = e.getBoundingClientRect();
  const cls = (x) => String(x?.getAttribute?.('class') ?? '').split(' ').slice(0, 2).join('.');
  return {
    n: window.__stops.get(e),
    again,
    input: e.matches('input'),
    frame: e.matches('iframe'),
    kind: `${e.tagName.toLowerCase()}.${cls(e)} < ${cls(e.parentElement) || e.parentElement?.tagName.toLowerCase()}`,
    text: (e.getAttribute('aria-label') ?? e.textContent).replace(/\s+/g, ' ').trim().slice(0, 30),
    lines: e.getClientRects().length,
    box: { x: r.left, y: r.top, w: r.width, h: r.height },
  };
}

const raw = async (png) => sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });

/** 초점 전후 화면을 견주어 네 변에서 테두리가 드러난 몫(위 · 오른쪽 · 아래 · 왼쪽) */
async function sides(page, { box }, { width, height }) {
  const PAD = 6;
  const x0 = Math.max(0, Math.floor(box.x - PAD));
  const y0 = Math.max(0, Math.floor(box.y - PAD));
  const clip = { x: x0, y: y0, width: Math.min(width, Math.ceil(box.x + box.w + PAD)) - x0, height: Math.min(height, Math.ceil(box.y + box.h + PAD)) - y0 };
  if (clip.width < 1 || clip.height < 1) return [0, 0, 0, 0];
  const on = await raw(await page.screenshot({ clip, caret: 'hide' }));
  await page.evaluate(() => {
    window.__was = document.activeElement;
    window.__was.blur();
  });
  const off = await raw(await page.screenshot({ clip, caret: 'hide' }));
  await page.evaluate(() => window.__was.focus({ preventScroll: true }));
  const { width: W, height: H } = on.info;
  const shown = (x, y) => {
    const px = Math.round(x) - x0;
    const py = Math.round(y) - y0;
    if (px < 0 || py < 0 || px >= W || py >= H) return false;
    const i = (py * W + px) * 3;
    return contrast(lum(...on.data.subarray(i, i + 3)), lum(...off.data.subarray(i, i + 3))) >= 3;
  };
  const side = (length, at) => {
    const from = Math.ceil(length * 0.3);
    const to = Math.floor(length * 0.7);
    let hit = 0;
    for (let k = from; k <= to; k += 1) {
      let seen = false;
      for (let d = -PAD; d <= PAD && !seen; d += 1) seen = shown(...at(k, d));
      if (seen) hit += 1;
    }
    return hit / Math.max(1, to - from + 1);
  };
  return [
    side(box.w, (k, d) => [box.x + k, box.y + d]),
    side(box.h, (k, d) => [box.x + box.w - 1 + d, box.y + k]),
    side(box.w, (k, d) => [box.x + k, box.y + box.h - 1 + d]),
    side(box.h, (k, d) => [box.x + d, box.y + k]),
  ];
}

const ROUTES = ['/', '/songdo/', '/notices/', '/events/', '/results/', '/reserve/'];
/** 쪽 하나를 Tab 으로 끝까지 걸어 걸린 것을 bad 에 적는다 */
async function walk(route, size, bad) {
  const { page, context } = await openPage(browser, base + route, { ...size, reduce: true });
  await settle(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const total = await page.evaluate(
    () =>
      [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex="0"]')].filter(
        (e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[inert]') && !e.disabled && e.tabIndex >= 0 && e.getClientRects().length,
      ).length,
  );
  const kinds = new Map();
  let last = -1;
  let stops = 0;
  for (let i = 0; i < 300; i += 1) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(20);
    let now = await page.evaluate(current);
    if (!now) break;
    if (now.again && now.n === last && now.input) continue; // 날짜 칸의 연 · 월 · 일
    if (now.frame) continue; // 바깥 지도 안(지도를 받았을 때만 초점이 들어간다 — 우리 화면이 아니라 세지 않음)
    if (now.again) {
      if (now.n !== 0) bad.push(`${route}: 초점이 되돌아감: ${now.kind} "${now.text}"`);
      break;
    }
    last = now.n;
    stops += 1;
    if (now.box.x < 0 || now.box.x + now.box.w > size.width) bad.push(`${route}: ${now.kind} "${now.text}": 초점이 갔는데 화면 옆으로 잘림(${Math.round(now.box.x)} ~ ${Math.round(now.box.x + now.box.w)})`);
    const count = kinds.get(now.kind) ?? 0;
    if (count >= PER_KIND || now.lines > 1) continue;
    kinds.set(now.kind, count + 1);
    // 넘김 줄이 제자리에 붙는 동안이면 멎을 때까지
    for (let k = 0; k < 20; k += 1) {
      await page.waitForTimeout(40);
      const next = await page.evaluate(current);
      const still = next.box.x === now.box.x && next.box.y === now.box.y;
      now = { ...next, again: false };
      if (still) break;
    }
    const seen = await sides(page, now, size);
    const names = ['위', '오른쪽', '아래', '왼쪽'].filter((_, k) => seen[k] < SIDE_MIN);
    if (names.length) bad.push(`${route}: ${now.kind} "${now.text}": ${names.join(' · ')} 변이 안 보임(${seen.map((v) => v.toFixed(2)).join(' ')})`);
}
await context.close();
 if (stops <= 10 || stops !== total) bad.push(`${route}: 초점이 닿은 곳 ${stops} ≠ 누를 것 ${total}`);
}

for (const size of SIZES) {
  test(`${size.width}: Tab 이 누를 것마다 한 번씩 닿고, 초점 받은 것이 잘리지 않고, 초점 테두리 네 변이 다 보인다`, async () => {
    const bad = [];
    // 쪽 셋씩 나란히(시험 하나 안에서만 — 묶음은 한 번에 하나)
    const queue = [...ROUTES];
    await Promise.all([1, 2, 3].map(async () => {
      for (let route; (route = queue.shift()); ) await walk(route, size, bad);
    }));
    assert.deepEqual(bad.sort(), []);
  });
}

test('360 휴대폰 메뉴: 열린 동안 Tab 은 메뉴 안에서만 돌고, 초점이 어디 있어도 Esc 로 닫히며 메뉴 단추로 돌아온다', async () => {
  const { page, context } = await openPage(browser, `${base}/`, { ...SIZES[0], reduce: true });
  await settle(page);
  const toggle = page.locator('[data-menu-toggle]');
  await toggle.focus();
  await page.keyboard.press('Enter');
  const inMenu = () => page.evaluate(() => Boolean(document.activeElement.closest('[data-menu], [data-menu-toggle]')));
  const links = await page.locator('[data-menu] a').count();
  const seen = [];
  for (let i = 0; i < links + 2; i += 1) {
    await page.keyboard.press('Tab');
    seen.push(await inMenu());
  }
  assert.ok(links >= 5 && seen.every(Boolean), `Tab 이 메뉴 밖으로 나감: ${seen.join(' ')}`);
  await toggle.focus();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement === [...document.querySelectorAll('[data-menu] a')].at(-1)), true, '거꾸로는 마지막 항목');
  // 뒤 화면을 눌러 초점이 밖에 있을 때
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-menu]').isHidden(), true, '초점이 메뉴 밖이면 Esc 가 듣지 않음');
  assert.equal(await toggle.evaluate((e) => e === document.activeElement), true, '닫으면 메뉴 단추로');
  await context.close();
});

test('360 통합 첫 장면: Tab 차례가 보이는 차례(위 → 아래)와 같고, 다른 장면에서도 넘김 단추가 그대로 눌린다', async () => {
  const { page, context } = await openPage(browser, `${base}/`, { ...SIZES[0], reduce: true });
  await settle(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const stops = await page.evaluate(() =>
    [...document.querySelectorAll('[data-hc] :is(a[href], button)')]
      .filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[inert]'))
      .map((e) => ({ name: (e.getAttribute('aria-label') ?? e.textContent).replace(/\s+/g, ' ').trim(), top: Math.round(e.getBoundingClientRect().top) })),
  );
  assert.ok(stops.length >= 7, `잰 것이 적음: ${stops.length}`);
  assert.deepEqual(stops.map((s) => s.top), stops.map((s) => s.top).sort((a, b) => a - b), JSON.stringify(stops));
  await page.locator('[data-hc-next]').focus();
  const at = await page.locator('[data-hc-next]').boundingBox();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-hc-now]').textContent(), '3');
  assert.equal(await page.evaluate(() => document.activeElement.matches('[data-hc-next]')), true, '넘기는 동안 초점이 단추에 남음');
  assert.deepEqual(await page.locator('[data-hc-next]').boundingBox(), at, '단추 자리 그대로');
  await context.close();
});

test('360 바로 보기 창: Tab 으로 간 [이전 글]의 초점 테두리 네 변이 창 안에 다 보인다', async () => {
  const { page, context } = await openPage(browser, `${base}/songdo/notices/`, { ...SIZES[0], reduce: true });
  await settle(page);
  await page.locator('main [data-list] .pcard__link').first().focus();
  await page.keyboard.press('Enter');
  await page.locator('dialog[open] .post__prev').waitFor();
  await page.waitForTimeout(600);
  let now;
  for (let k = 0; k < 6 && !now?.kind.startsWith('a.post__prev'); k += 1) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(150);
    now = await page.evaluate(current);
  }
  assert.match(now.kind, /^a\.post__prev/, '[이전 글]을 만나지 못함(시험 고장)');
  const seen = await sides(page, now, SIZES[0]);
  assert.ok(seen.every((v) => v >= SIDE_MIN), `위 · 오른쪽 · 아래 · 왼쪽 ${seen.map((v) => v.toFixed(2)).join(' ')}`);
  await context.close();
});

test('적는 칸의 테두리는 칸 바탕 · 둘레 바탕과 3 대 1 이상', async () => {
  const bad = [];
  let count = 0;
  for (const route of ['/notices/', '/songdo/stories/', '/reserve/']) {
    const { page, context } = await openPage(browser, base + route, { ...SIZES[0], reduce: true });
    await settle(page);
    const rows = await page.evaluate(() => {
      const rgb = (v) => (v.match(/[\d.]+/g) ?? []).map(Number);
      const solid = (e) => {
        for (let a = e; a; a = a.parentElement) {
          const c = rgb(getComputedStyle(a).backgroundColor);
          if (c.length === 3 || c[3] === 1) return c.slice(0, 3);
        }
        return [255, 255, 255];
      };
      return [...document.querySelectorAll('input:not([type=checkbox], [type=radio], [type=hidden]), select, textarea')]
        .filter((e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[aria-hidden=true]'))
        .map((e) => ({ name: e.name, line: rgb(getComputedStyle(e).borderTopColor).slice(0, 3), inside: solid(e), outside: solid(e.parentElement) }));
    });
    for (const r of rows) {
      count += 1;
      const worst = Math.min(contrast(lum(...r.line), lum(...r.inside)), contrast(lum(...r.line), lum(...r.outside)));
      if (worst < 3) bad.push(`${route} ${r.name}: ${worst.toFixed(2)} 대 1`);
    }
    await context.close();
  }
  assert.ok(count >= 8, `잰 칸이 적음: ${count}`);
  assert.deepEqual(bad, []);
});

test('예약 양식: 꼭 적을 칸을 맨 위에서 글로 알리고, 꼭 적을 칸이 아니면 이름표에 (선택)이 있다', async () => {
  for (const route of ['/reserve/', '/reserve/?center=songdo&type=event', '/songdo/']) {
    const { page, context } = await openPage(browser, base + route, { ...SIZES[0], reduce: true });
    await settle(page);
    const got = await page.evaluate(() => {
      const form = document.querySelector('[data-booking-form]');
      const seen = (e) => e.checkVisibility({ visibilityProperty: true });
      const first = [...form.children].find(seen);
      const loose = [...form.querySelectorAll('input:not([type=checkbox]), select')]
        .filter((e) => seen(e) && !e.closest('[aria-hidden=true]') && !e.required && !(e.matches('select') && e.value))
        .filter((e) => !/\(선택\)/.test([...e.labels].map((l) => l.textContent).join('') + (e.closest('fieldset')?.querySelector('legend')?.textContent ?? '')))
        .map((e) => e.name);
      return { first: first.textContent.trim(), loose };
    });
    await context.close();
    assert.match(got.first, /\(선택\).*없는 칸.*적어 주세요/, `${route} 양식 맨 위: "${got.first.slice(0, 40)}"`);
    assert.deepEqual(got.loose, [], `${route}: (선택) 없이 비워도 되는 칸`);
  }
});

test('글 카드: 사진 위와 아래에 같은 제목 · 날짜가 있어도 화면 읽기에는 한 번만 읽힌다', async () => {
  for (const path of ['/songdo/', '/songdo/notices/', '/', '/admission/']) {
    const { page, context } = await openPage(browser, base + path, { width: 360 });
    await settle(page);
    const cards = await page.evaluate(() =>
      [...document.querySelectorAll('.pcard__link')].filter((a) => a.querySelector('.pcard__over')).map((a) => {
        const said = [];
        const walk = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const text = n.textContent.replace(/\s+/g, ' ').trim();
          if (text && !n.parentElement.closest('[aria-hidden="true"], [hidden]')) said.push(text);
        }
        return { title: a.querySelector('[data-slot="title"]').textContent.trim(), said };
      }),
    );
    assert.ok(cards.length > 0, `${path}: 사진 위 글자가 있는 카드`);
    for (const { title, said } of cards) {
      assert.ok(said.includes(title), `${path} ${title}: 제목이 읽힌다`);
      assert.deepEqual(said.filter((t, i) => said.indexOf(t) !== i), [], `${path} ${title}: 두 번 읽는 글자`);
    }
    await context.close();
  }
});

test('통합 넘김 화면: 움직임 줄이기면 저절로 넘어가지 않고, 아니면 [자동 넘김 멈춤]이 있다', async () => {
  for (const reduce of [true, false]) {
    const { page, context } = await openPage(browser, `${base}/`, { ...SIZES[1], reduce });
    const button = page.getByRole('button', { name: reduce ? '자동 넘김 재생' : '자동 넘김 멈춤' });
    await button.waitFor({ timeout: 10_000 });
    const scene = () => page.evaluate(() => [...document.querySelectorAll('[data-hc-slide]')].map((s) => `${s.hidden}${s.inert}${s.className}`).join('|'));
    if (reduce) {
      const start = await scene();
      assert.ok(start, '넘김 장면을 찾지 못함');
      await page.waitForTimeout(7000);
      assert.equal(await scene(), start, '움직임 줄이기인데 장면이 넘어감');
    } else {
      await button.click();
      await page.getByRole('button', { name: '자동 넘김 재생' }).waitFor({ timeout: 3000 });
    }
    await context.close();
  }
});
