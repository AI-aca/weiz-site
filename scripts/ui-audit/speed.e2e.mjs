/**
 * 방문자 쪽이 처음 받는 양과 그림 크기(휴대폰 속도 점검 2026-12-25, ci:local --with-e2e 의 ui-speed 단계, CI e2e-ui 갈래) — 360×740, 2배 화면.
 *
 * - 받은 그림의 실제 폭은 화면에 그려지는 폭(기기 픽셀)의 2배를 넘지 않는다. 묶음 · 카드처럼 칸을 채우는 그림(object-fit: cover)은 칸이 아니라
 *   그려지는 폭으로 잰다. img.naturalWidth 는 srcset 의 w 값으로 나눈 수라 쓰지 않고, 고른 파일을 따로 열어 폭을 본다.
 * - 처음 화면 밖에 있는 그림은 loading="lazy" 나 fetchpriority="low" 다(첫 화면 그림 · 글꼴과 같은 때 받지 않게).
 * - 쪽마다 처음 받는 양(gzip 한 HTML · CSS · JS + 글꼴)에 상한을 둔다. 상한은 LIMITS 의 값(2026-12-25 잰 값 + 약 10%).
 *   첫 화면 JS · 막는 CSS 는 scripts/check/budget.mjs 가 따로 본다. 여기는 나중에 받는 조각(목록 조회 · 글꼴 조각)까지 합한 값이다.
 * - 누름의 답: 미룬 칸 그리기 · 글꼴 되돌리기 · 움직임 준비가 누름과 같은 차례에 돌지 않는다(차례로 본다 — 밀리초는 기계마다 흔들림).
 * 뜨는 시각(LCP)은 기계마다 흔들려 여기서 재지 않는다(npm run lighthouse).
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node --test --test-concurrency=1 scripts/ui-audit/speed.e2e.mjs   (포트 UI_SPEED_PORT, 기본 4497)
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { launch, openPage, settle, startPreview } from './harness.mjs';

const PORT = Number(process.env.UI_SPEED_PORT ?? 4497);
const VIEW = { width: 360, height: 740, scale: 2 };
/** 그려지는 폭(기기 픽셀)에 견준 파일 폭의 상한 */
const OVER_MAX = 2;

/** 쪽마다 처음 받는 양의 상한(KB): code = gzip 한 HTML · CSS · JS, font = 글꼴 */
const LIMITS = {
  '/': { code: 63, font: 135 },
  '/songdo/': { code: 57, font: 108 },
  '/songdo/notices/': { code: 102, font: 108 },
  '/songdo/stories/': { code: 98, font: 108 },
  '/admission/': { code: 101, font: 108 },
  '/events/': { code: 93, font: 135 },
  '/songdo/stories/251/': { code: 60, font: 108 },
  '/songdo/stories/252/': { code: 64, font: 108 },
  '/admission/301/': { code: 48, font: 108 },
  '/songdo/tuition/': { code: 17, font: 108 },
  '/reserve/': { code: 41, font: 108 },
};

/** 작은 판으로 보이는 본문 사진이 있어 원본을 확인하는 글 */
const ASKS = new Set(['/songdo/stories/252/']);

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

/** 쪽 끝까지 내려 늦게 받는 그림까지 받는다 */
const scrollThrough = (page) =>
  page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    await Promise.all([...document.images].filter((i) => i.currentSrc && !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; setTimeout(r, 3000); })));
  });

/** 보이는 그림마다 고른 파일 · 그려지는 폭(CSS px) · 파일의 실제 폭 */
const pictures = (page) =>
  page.evaluate(async () => {
    const real = new Map();
    const shown = [...document.images].filter((i) => i.currentSrc && i.naturalWidth && i.getBoundingClientRect().width > 0 && !/\.svg(?:\?|$)/.test(i.currentSrc));
    await Promise.all(
      [...new Set(shown.map((i) => i.currentSrc))].map(
        (u) => new Promise((r) => { const im = new Image(); im.onload = () => { real.set(u, im.naturalWidth); r(); }; im.onerror = r; im.src = u; }),
      ),
    );
    return shown.map((i) => {
      const b = i.getBoundingClientRect();
      const wide = b.height * (i.naturalWidth / i.naturalHeight);
      const fit = getComputedStyle(i).objectFit;
      return { src: i.currentSrc.replace(/^https?:\/\/[^/]+/, ''), drawn: fit === 'cover' ? Math.max(b.width, wide) : fit === 'contain' ? Math.min(b.width, wide) : b.width, file: real.get(i.currentSrc) ?? 0 };
    });
  });

for (const [url, limit] of Object.entries(LIMITS)) {
  test(`${url}: 받는 그림은 그려지는 폭의 ${OVER_MAX}배 이내 · 화면 밖 그림은 나중에 · 처음 받는 양 상한`, async () => {
    // 파일마다 한 번(쪽 열기가 멈춰 다시 열면 같은 파일이 또 온다)
    const got = { code: new Map(), font: new Map() };
    const jobs = [];
    let last = Date.now();
    const { page, context } = await openPage(browser, 'about:blank', VIEW);
    const heads = [];
    page.on('request', (r) => r.method() === 'HEAD' && heads.push(r.url()));
    page.on('response', (r) => {
      const type = r.headers()['content-type'] ?? '';
      const kind = /font|woff2/.test(type) || /\.woff2$/.test(r.url()) ? 'font' : /html|css|javascript/.test(type) ? 'code' : null;
      // 조각(코드)이 오는 때만 본다: 첫 화면 뒤로 미룬 칸(FirstPaint.astro)의 작은 그림이 0.8초쯤 와서 재는 때가 늘어나면, 첫 움직임 뒤(2초쯤)의 다시 조회까지 '처음'으로 세었다
      if (kind === 'code') last = Date.now();
      if (kind && r.url().startsWith(base)) jobs.push(r.body().then((b) => { got[kind].set(r.url(), kind === 'code' ? gzipSync(b).length : b.length); }, () => {}));
    });
    await page.goto(`${base}${url}`, { waitUntil: 'load' });
    // 굴리지 않은 채 쉬는 때에 받는 조각까지: 1.5초 동안 새로 온 조각이 없을 때
    while (Date.now() - last < 1500) await page.waitForTimeout(100);
    await Promise.all(jobs);
    // 원본이 지워졌는지 묻기(posts/img-hide.ts)는 load 1초 뒤 — 앞에 끼면 대표 이미지가 늦게 뜬다
    if (ASKS.has(url)) assert.ok(heads.length > 0, `${url}: 원본을 확인하지 않는다`);
    const hasty = await page.evaluate((urls) => {
      const end = performance.getEntriesByType('navigation')[0].loadEventEnd;
      return performance.getEntriesByType('resource').filter((e) => urls.includes(e.name) && e.initiatorType === 'fetch' && e.startTime < end + 900).map((e) => `${e.name} load 뒤 ${Math.round(e.startTime - end)}ms`);
    }, heads);
    assert.deepEqual(hasty, [], `${url}: 원본을 너무 일찍 확인한다`);
    const kb = (m) => [...m.values()].reduce((s, n) => s + n, 0) / 1024;
    const first = { code: kb(got.code), font: kb(got.font) };
    if (process.env.UI_SPEED_PRINT) console.log(url, first.code.toFixed(1), first.font.toFixed(1));

    const early = await page.evaluate(() =>
      [...document.images]
        .filter((i) => i.src && i.getBoundingClientRect().top > innerHeight && i.loading !== 'lazy' && i.fetchPriority !== 'low')
        .map((i) => i.src.replace(/^https?:\/\/[^/]+/, '')),
    );

    await settle(page);
    await scrollThrough(page);
    const pics = await pictures(page);
    const big = pics.filter((p) => p.file > p.drawn * VIEW.scale * OVER_MAX).map((p) => `${p.src} ${p.file}px → ${Math.round(p.drawn)}px 칸(${(p.file / p.drawn / VIEW.scale).toFixed(1)}배)`);
    assert.deepEqual({ early, big }, { early: [], big: [] }, `${url}: early = 화면 밖인데 바로 받는 그림(loading="lazy" 를 붙이세요), big = 그려지는 폭의 ${OVER_MAX}배를 넘는 그림`);

    for (const k of ['code', 'font']) assert.ok(first[k] <= limit[k], `${url}: 처음 받는 ${k === 'code' ? 'HTML · CSS · JS' : '글꼴'} ${first[k].toFixed(1)}KB > 상한 ${limit[k]}KB — ${[...got[k]].map(([u, n]) => `${u.split('/').pop() || 'html'} ${(n / 1024).toFixed(1)}`).join(' · ')}`);
    await context.close();
  });
}

for (const url of ['/', '/songdo/']) {
  test(`${url} 구역 이동 첫 누름: 눌린 모습을 먼저 그리고 미룬 칸을 그린 뒤 이동한다 — 한 번만 이동하고 자리 · 주소 · 뒤로 가기는 그대로`, async () => {
    const { page, context, errors } = await openPage(browser, `${base}${url}`, VIEW);
    await page.waitForLoadState('networkidle');
    const before = await page.evaluate(() => history.length);
    // 누름을 처리한 바로 그 차례에 미룬 칸이 이미 그려졌는가(전에는 여기서 600여 개를 배치해 느린 휴대폰에서 0.4 ~ 0.6초 동안 답이 없었다)
    const drawnInTap = await page.evaluate(() => {
      const link = [...document.querySelectorAll('a[href$="#reserve"]')].find((a) => a.getClientRects().length);
      const count = () => [...document.querySelectorAll('#main > section, .site-footer')].filter((s) => s.style.contentVisibility === 'visible').length;
      // 임시 링크를 누르는 때 = 이동하는 때(section-jump.ts)
      const click = HTMLElement.prototype.click;
      link.click();
      HTMLElement.prototype.click = function () {
        window.__drawnAtJump ??= count();
        click.call(this);
      };
      return count();
    });
    assert.equal(drawnInTap, 0, `${url}: 누름과 같은 차례에 미룬 칸 ${drawnInTap}개를 그렸다`);
    await page.waitForFunction(() => Math.abs(document.getElementById('reserve').getBoundingClientRect().top - (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0)) < 40, null, { timeout: 5000 });
    assert.equal(new URL(page.url()).hash, '#reserve');
    assert.equal(await page.evaluate(() => history.length), before + 1, '기록은 하나만 늘어난다');
    // 이동하기 전에는 도착 자리에 닿는 칸만: 쪽의 칸을 모두 그린 뒤 이동하면 느린 휴대폰에서 도착이 0.6초쯤 늦다
    const drawn = await page.evaluate(() => window.__drawnAtJump);
    assert.ok(drawn > 0 && drawn <= 5, `${url}: 이동하기 전에 미룬 칸 ${drawn}개를 그렸다(5개까지)`);
    // 남은 위쪽 칸은 이동한 뒤 그린다 — 어림 높이로 남으면 되올라올 때 튄다(jump-roll.e2e.mjs)
    await page.waitForFunction(() => {
      const cells = [...document.querySelectorAll('#main > section, .site-footer')].filter((s) => getComputedStyle(s).contentVisibility === 'auto');
      return cells.every((s) => s.getBoundingClientRect().top > 0);
    }, null, { timeout: 5000 });
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('/songdo/ 메뉴 첫 누름: 글꼴 되돌리기 · 움직임 준비는 누름의 답이 그려진 뒤에', async () => {
  const { page, context, errors } = await openPage(browser, `${base}/songdo/`, VIEW);
  await page.waitForLoadState('networkidle');
  const motion = () => page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /\/gsap\./.test(r.name)).length);
  assert.equal(await motion(), 0, '누르기 전에 움직임 묶음을 받았다');
  const inTap = await page.evaluate(async () => {
    const button = document.querySelector('[data-switch-toggle]');
    const held = document.querySelectorAll('section[data-font-hold]').length;
    for (const type of ['pointerdown', 'touchstart', 'pointerup', 'click']) button.dispatchEvent(new Event(type, { bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    return { open: button.getAttribute('aria-expanded'), before: held, after: document.querySelectorAll('section[data-font-hold]').length, gsap: performance.getEntriesByType('resource').filter((r) => /\/gsap\./.test(r.name)).length };
  });
  assert.equal(inTap.open, 'true', '메뉴가 바로 열린다');
  assert.ok(inTap.before > 0, '미룬 칸이 없어 볼 것이 없다(헛시험)');
  assert.equal(inTap.after, inTap.before, '누름의 답이 그려지기 전에 글꼴을 되돌렸다');
  assert.equal(inTap.gsap, 0, '누름의 답이 그려지기 전에 움직임을 준비했다');
  // 그 뒤에는 한다(미루기만 하고 빠뜨리지 않음)
  await page.waitForFunction(() => !document.querySelector('section[data-font-hold]') && performance.getEntriesByType('resource').some((r) => /\/gsap\./.test(r.name)), null, { timeout: 5000 });
  // 아직 그리지 않은 칸은 건드리지 않고(그 칸을 모두 배치해 이어지는 누름이 늦었다, PR 392 채점 1), 굴려서 그릴 때 준비한다
  const hidden = (undrawn) => page.evaluate((undrawn) => [...document.querySelectorAll('[data-motion]')].flatMap((el) => [el, ...el.children]).filter((el) => el.style.opacity === '0' && (!undrawn || !el.checkVisibility({ contentVisibilityAuto: true }))).length, undrawn);
  await page.waitForTimeout(1500);
  assert.equal(await hidden(true), 0, '아직 그리지 않은 칸의 움직임까지 준비했다');
  await page.evaluate(() => document.querySelector('[data-switch-toggle]').click());
  let moved = 0;
  for (let y = 0; y < (await page.evaluate(() => document.documentElement.scrollHeight)); y += 500) {
    await page.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);
    await page.waitForTimeout(120);
    moved += await hidden(false);
  }
  assert.ok(moved > 0, '굴려도 움직임이 준비되지 않는다');
  await page.waitForFunction(() => ![...document.querySelectorAll('[data-motion]')].flatMap((el) => [el, ...el.children]).some((el) => el.style.opacity === '0'), null, { timeout: 5000 });
  assert.deepEqual(errors, []);
  await context.close();
});

test('2배 PC 화면: 묶음 칸의 사진은 그려지는 폭보다 작은 파일을 고르지 않는다(4:3 칸에 3:2 사진은 칸보다 1.125배 넓게 그려진다, PR 392 채점 4)', async () => {
  const { page, context } = await openPage(browser, `${base}/songdo/stories/252/`, { width: 1280, height: 800, scale: 2 });
  await scrollThrough(page);
  const cells = await page.evaluate(() => [...document.querySelectorAll('.post-bundle__item img')].filter((i) => i.srcset && i.naturalWidth).map((i) => {
    const box = i.getBoundingClientRect();
    const drawn = Math.max(box.width, (box.height * Number(i.getAttribute('width'))) / Number(i.getAttribute('height')));
    return { cell: i.parentElement.className, need: Math.round(drawn * devicePixelRatio), file: Number(new RegExp(`${i.currentSrc.split('/').pop()} (\\d+)w`).exec(i.srcset)?.[1]) };
  }));
  assert.ok(cells.some((c) => /--third/.test(c.cell)), '세 칸 사진이 없어 볼 것이 없다(헛시험)');
  assert.deepEqual(cells.filter((c) => !(c.file >= c.need)), []);
  await context.close();
});
