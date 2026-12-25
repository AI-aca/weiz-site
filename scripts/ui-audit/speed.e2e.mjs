/**
 * 방문자 쪽이 처음 받는 양과 그림 크기(휴대폰 속도 점검 2026-12-25, ci:local --with-e2e 의 ui-speed 단계, CI e2e-ui 갈래) — 360×740, 2배 화면.
 *
 * - 받은 그림의 실제 폭은 화면에 그려지는 폭(기기 픽셀)의 2배를 넘지 않는다. 묶음 · 카드처럼 칸을 채우는 그림(object-fit: cover)은 칸이 아니라
 *   그려지는 폭으로 잰다. img.naturalWidth 는 srcset 의 w 값으로 나눈 수라 쓰지 않고, 고른 파일을 따로 열어 폭을 본다.
 * - 처음 화면 밖에 있는 그림은 loading="lazy" 나 fetchpriority="low" 다(첫 화면 그림 · 글꼴과 같은 때 받지 않게).
 * - 쪽마다 처음 받는 양(gzip 한 HTML · CSS · JS + 글꼴)에 상한을 둔다. 상한은 LIMITS 의 값(2026-12-25 잰 값 + 약 10%).
 *   첫 화면 JS · 막는 CSS 는 scripts/check/budget.mjs 가 따로 본다. 여기는 나중에 받는 조각(목록 조회 · 글꼴 조각)까지 합한 값이다.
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
  '/': { code: 0, font: 0 },
  '/songdo/': { code: 0, font: 0 },
  '/songdo/notices/': { code: 0, font: 0 },
  '/songdo/stories/': { code: 0, font: 0 },
  '/admission/': { code: 0, font: 0 },
  '/events/': { code: 0, font: 0 },
  '/songdo/stories/251/': { code: 0, font: 0 },
  '/songdo/stories/252/': { code: 0, font: 0 },
  '/admission/301/': { code: 0, font: 0 },
  '/songdo/tuition/': { code: 0, font: 0 },
  '/reserve/': { code: 0, font: 0 },
};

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
    const shown = [...document.images].filter((i) => i.currentSrc && i.naturalWidth && i.getBoundingClientRect().width > 0 && !/\.svg$/.test(i.currentSrc));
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
    const got = { code: 0, font: 0 };
    const jobs = [];
    const { page, context } = await openPage(browser, 'about:blank', VIEW);
    page.on('response', (r) => {
      const type = r.headers()['content-type'] ?? '';
      const kind = /font|woff2/.test(type) || /\.woff2$/.test(r.url()) ? 'font' : /html|css|javascript/.test(type) ? 'code' : null;
      if (kind && r.url().startsWith(base)) jobs.push(r.body().then((b) => { got[kind] += kind === 'code' ? gzipSync(b).length : b.length; }, () => {}));
    });
    await page.goto(`${base}${url}`, { waitUntil: 'load' });
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
    await Promise.all(jobs);
    const first = { code: got.code / 1024, font: got.font / 1024 };
    if (process.env.UI_SPEED_PRINT) console.log(url, first.code.toFixed(1), first.font.toFixed(1));

    const early = await page.evaluate(() =>
      [...document.images]
        .filter((i) => i.src && i.getBoundingClientRect().top > innerHeight && i.loading !== 'lazy' && i.fetchPriority !== 'low')
        .map((i) => i.src.replace(/^https?:\/\/[^/]+/, '')),
    );
    assert.deepEqual(early, [], `${url}: 화면 밖인데 바로 받는 그림(loading="lazy" 를 붙이세요)`);

    await settle(page);
    await scrollThrough(page);
    const pics = await pictures(page);
    const big = pics.filter((p) => p.file > p.drawn * VIEW.scale * OVER_MAX).map((p) => `${p.src} ${p.file}px → ${Math.round(p.drawn)}px 칸(${(p.file / p.drawn / VIEW.scale).toFixed(1)}배)`);
    assert.deepEqual(big, [], `${url}: 그려지는 폭의 ${OVER_MAX}배를 넘는 그림`);

    for (const k of ['code', 'font']) assert.ok(first[k] <= limit[k], `${url}: 처음 받는 ${k === 'code' ? 'HTML · CSS · JS' : '글꼴'} ${first[k].toFixed(1)}KB > 상한 ${limit[k]}KB`);
    await context.close();
  });
}
