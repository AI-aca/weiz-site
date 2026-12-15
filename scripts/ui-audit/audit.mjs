/**
 * 화면끼리 같은 요소 점검(1단계 자료 뽑기). 가짜 글 빌드에서 방문자 화면을 360 · 1440 으로 열어
 * 구역 머리 · 더 보기 · 단추 · 카드 · 카드 줄(글 0~4건) · 움직임 · 칩 · 빈 상태 · 머리글/바닥글 · 낱말을 뽑고,
 * 같은 요소를 화면끼리 나란히 붙인 비교 그림을 만든다. 실제 DB 에 닿지 않는다.
 *
 * 준비: node scripts/build-fake.mjs
 * 실행: node scripts/ui-audit/audit.mjs [--out <폴더>] [--port 4491]
 *   결과: <폴더>/values.json · <폴더>/sheets/*.png · <폴더>/crops/**
 *   기본 폴더 reports/ui-audit (저장소 밖 검수 폴더로 내려면 --out)
 */
import { mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { FAKE_TABLES, EV_OPEN } from '../../verify/fake-data.mjs';
import { ROOT, launch, openPage, settle, startPreview, withPosts } from './harness.mjs';
import { idle } from '../lib/stall-safe.mjs';
import { buttonsInPage, chipRowsInPage, chromeInPage, sectionsInPage, stuckInPage, wordsInPage } from './extract.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const OUT = path.resolve(arg('--out', path.join(ROOT, 'reports', 'ui-audit')));
const PORT = Number(arg('--port', 4491));
const WIDTHS = [360, 1440];

export const PAGES = [
  { name: '통합 메인', path: '/' },
  { name: '센터 메인(송도)', path: '/songdo/' },
  { name: '공지 목록(통합)', path: '/notices/' },
  { name: '공지 목록(송도)', path: '/songdo/notices/' },
  { name: '센터 이야기 목록', path: '/songdo/stories/' },
  { name: '입시정보 목록', path: '/admission/' },
  { name: '설명회 목록', path: '/events/' },
  { name: '설명회 상세', path: `/events/${EV_OPEN}/` },
  { name: '합격 실적', path: '/results/' },
  { name: '글 화면(센터 이야기)', path: '/songdo/stories/101/' },
  { name: '글 화면(공지)', path: '/songdo/notices/231/' },
  { name: '글 화면(입시)', path: '/admission/301/' },
  { name: '예약(PR #136)', path: '/reserve/' },
  { name: '개인정보처리방침', path: '/privacy/' },
];

await rm(path.join(OUT, 'crops'), { recursive: true, force: true });
await mkdir(path.join(OUT, 'crops'), { recursive: true });
await mkdir(path.join(OUT, 'sheets'), { recursive: true });

const { base, stop } = await startPreview(PORT);
const browser = await launch();
const values = { generated: new Date().toISOString(), pages: {}, scenes: {}, empty: {}, chipsSelect: {}, reduce: {}, modal: {} };
/** 비교 그림 재료: 요소 이름 → [{ label, file }] */
const crops = {};
const addCrop = (key, label, file) => (crops[key] ??= []).push({ label, file });
const slug = (s) => s.replace(/[^\w가-힣]+/g, '_');

async function crop(page, rect, key, label) {
  if (!rect || rect.w < 2 || rect.h < 2) return;
  const file = path.join(OUT, 'crops', `${slug(key)}__${slug(label)}.png`);
  const { width: vw, height: vh } = page.viewportSize();
  const pad = 8;
  // 화면 밖 구역은 그리기를 미룬다(content-visibility: auto) — 화면 안으로 옮겨 찍는다
  await page.evaluate((y) => window.scrollTo(0, y), Math.max(0, rect.y - 200)); // 센터 머리글(붙어 다님 110px) 밑에 깔리지 않게
  await page.waitForTimeout(250);
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
  const sy = await page.evaluate(() => window.scrollY);
  const y = Math.max(0, rect.y - sy - pad);
  const clip = { x: Math.max(0, rect.x - pad), y, width: Math.min(vw - Math.max(0, rect.x - pad), rect.w + pad * 2), height: Math.min(vh - y, rect.h + pad * 2) };
  await page.screenshot({ path: file, clip });
  addCrop(key, label, file);
}

try {
  // ── 1. 화면마다 값 ──────────────────────────────────────
  for (const w of WIDTHS) {
    for (const p of PAGES) {
      const { page, context, errors } = await openPage(browser, base + p.path, { width: w });
      await settle(page);
      const sections = await page.evaluate(sectionsInPage);
      const buttons = await page.evaluate(buttonsInPage);
      const chips = await page.evaluate(chipRowsInPage);
      const chrome = await page.evaluate(chromeInPage);
      const words = await page.evaluate(wordsInPage);
      values.pages[`${p.path}@${w}`] = { name: p.name, path: p.path, width: w, sections, buttons, chips, chrome, words, errors };
      const tag = `${p.name} ${w}`;
      for (const s of sections.filter((x) => x.shown && x.head)) {
        const hr = s.titleRect;
        const top = Math.min(hr.y - (s.head.kicker ? 28 : 0), ...s.more.map((m) => m.rect.y));
        const bottom = Math.max(hr.y + hr.h, ...s.more.filter((m) => m.where !== 'section-end').map((m) => m.rect.y + m.rect.h));
        await crop(page, { x: 0, y: top, w, h: bottom - top }, `a-head-${w}`, `${tag} #${s.id}`);
        for (const m of s.more) await crop(page, m.rect, `b-more-${w}`, `${tag} #${s.id} ${m.where}`);
        for (const g of s.cards.slice(0, 2)) await crop(page, { ...g.rect, h: Math.min(g.rect.h, 700) }, `d-cards-${w}`, `${tag} #${s.id} ${g.name}`);
      }
      const chipRects = await page.$$eval('.plist__filter ul, .scope__list, .subject-tabs, .center-nav ul, [data-center-nav] ul', (els) =>
        els.filter((e) => e.getClientRects().length).map((e) => {
          const r = e.getBoundingClientRect();
          return { x: Math.round(r.left), y: Math.round(r.top + window.scrollY), w: Math.round(r.width), h: Math.round(r.height), cls: String(e.className).split(' ')[0] };
        }),
      );
      for (const r of chipRects) await crop(page, r, `g-chips-${w}`, `${tag} ${r.cls}`);
      if (w === 360) {
        const bar = await page.$('.bottom-bar');
        if (bar && (await bar.isVisible())) {
          const file = path.join(OUT, 'crops', `i-bar-360__${slug(tag)}.png`);
          await bar.screenshot({ path: file });
          addCrop('i-bar-360', tag, file);
        }
      }
      const header = await page.$('.site-header, .center-header');
      if (header) {
        await page.evaluate(() => window.scrollTo(0, 0));
        const file = path.join(OUT, 'crops', `i-header-${w}__${slug(tag)}.png`);
        await header.screenshot({ path: file });
        addCrop(`i-header-${w}`, tag, file);
      }
      await context.close();
    }
  }

  // ── 2. 카드 줄: 글 0 ~ 4건 ────────────────────────────
  const posts = FAKE_TABLES.posts;
  const keep = (type, match, n) => {
    const ids = new Set(posts.filter((x) => x.type === type && x.status === 'published' && match(x)).slice(0, n).map((x) => x.id));
    return withPosts((x) => x.type !== type || ids.has(x.id));
  };
  const ROWS = [
    { key: 'center-stories', name: '센터 이야기(송도 메인)', path: '/songdo/', sel: '#stories', data: (n) => keep('story', (x) => x.center_id === 'songdo', n) },
    { key: 'center-notice', name: '공지사항(송도 메인)', path: '/songdo/', sel: '#notice', data: (n) => keep('notice', (x) => x.center_id === 'songdo' || x.center_id === null, n) },
    { key: 'hub-admission', name: '입시정보(통합 메인)', path: '/', sel: '#admission', data: (n) => keep('admission', () => true, n) },
    { key: 'hub-events', name: '설명회 일정(통합 메인)', path: '/', sel: '#events', data: (n) => ({ ...FAKE_TABLES, events: FAKE_TABLES.events.filter((e) => e.event_at > '2030').slice(0, n) }) },
  ];
  for (const row of ROWS) {
    for (const w of WIDTHS) {
      for (const n of [0, 1, 2, 3, 4]) {
        const { page, context } = await openPage(browser, base + row.path, { width: w, data: row.data(n) });
        await settle(page);
        const info = await page.evaluate((sel) => {
          const s = document.querySelector(sel);
          if (!s) return { missing: true };
          const shown = s.getClientRects().length > 0 && !s.hidden;
          const list = s.querySelector('[data-list], [data-holder] ul');
          const items = list ? [...list.children].filter((c) => c.getClientRects().length) : [];
          const lr = list?.getBoundingClientRect();
          const empty = [...s.querySelectorAll('[data-empty], .crow-empty, [class*="empty"]')].find((e) => e.getClientRects().length);
          return {
            shown,
            count: items.length,
            widths: items.map((i) => Math.round(i.getBoundingClientRect().width)),
            heights: items.map((i) => Math.round(i.getBoundingClientRect().height)),
            left: items.length ? Math.round(items[0].getBoundingClientRect().left) : null,
            right: items.length ? Math.round(window.innerWidth - items[items.length - 1].getBoundingClientRect().right) : null,
            scroll: list ? list.scrollWidth > list.clientWidth + 2 : false,
            listW: lr ? Math.round(lr.width) : null,
            empty: empty ? empty.textContent.replace(/\s+/g, ' ').trim() : null,
            rect: shown ? (() => { const r = s.getBoundingClientRect(); return { x: 0, y: Math.round(r.top + window.scrollY), w: window.innerWidth, h: Math.round(r.height) }; })() : null,
          };
        }, row.sel);
        values.scenes[`${row.key}@${w}#${n}`] = { name: row.name, width: w, n, ...info };
        if (info.rect) await crop(page, { ...info.rect, h: Math.min(info.rect.h, 900) }, `e-row-${row.key}-${w}`, `${n}건`);
        await context.close();
      }
    }
  }

  // ── 3. 빈 상태(글 0건): 목록 화면 ─────────────────────
  const noPosts = withPosts(() => false);
  const noEvents = { ...FAKE_TABLES, events: [] };
  for (const p of [...PAGES.filter((x) => /목록/.test(x.name)), { name: '센터 메인(송도)', path: '/songdo/' }, { name: '통합 메인', path: '/' }]) {
    const { page, context } = await openPage(browser, base + p.path, { width: 360, data: p.path === '/events/' ? noEvents : { ...noPosts, events: [] } });
    await settle(page);
    values.empty[p.path] = await page.evaluate(() =>
      [...document.querySelectorAll('main section, main .plist')].filter((s) => !s.parentElement.closest('main section')).map((s) => {
        const empty = [...s.querySelectorAll('[data-empty], [data-status], .crow-empty, [class*="empty"], [class*="status"]')].find((e) => e.getClientRects().length && e.textContent.trim());
        return { id: s.id || s.className.split(' ')[0], shown: s.getClientRects().length > 0 && !s.hidden, empty: empty ? empty.textContent.replace(/\s+/g, ' ').trim() : null };
      }),
    );
    for (const e of values.empty[p.path].filter((x) => x.empty)) {
      const r = await page.evaluate((id) => {
        const s = document.getElementById(id) ?? document.querySelector(`.${id}`);
        const em = [...(s?.querySelectorAll('[data-empty], [data-status], .crow-empty, [class*="empty"], [class*="status"]') ?? [])].find((x) => x.getClientRects().length && x.textContent.trim());
        if (!em) return null;
        const b = em.getBoundingClientRect();
        return { x: Math.round(b.left), y: Math.round(b.top + window.scrollY), w: Math.round(b.width), h: Math.round(b.height) };
      }, e.id);
      await crop(page, r, 'h-empty-360', `${p.name} #${e.id}`);
    }
    await context.close();
  }

  // ── 4. 칩: 360 에서 마지막 칩을 고르면 화면 안에 보이는가 ─
  for (const p of [...PAGES.filter((x) => /목록|실적/.test(x.name)), { name: '센터 메인(송도)', path: '/songdo/' }]) {
    const { page, context } = await openPage(browser, base + p.path, { width: 360 });
    await settle(page);
    const ROW = '.plist__filter ul, .scope__list';
    const total = await page.locator(ROW).count();
    const out = [];
    for (let i = 0; i < total; i += 1) {
      const row = page.locator(ROW).nth(i);
      if (!(await row.isVisible())) continue;
      await row.locator('a, button').last().click();
      await page.waitForTimeout(900);
      await idle(page).catch(() => undefined);
      out.push(await page.locator(ROW).nth(i).evaluate((r) => {
        const on = r.querySelector('[aria-current="true"], [aria-current="page"], [aria-pressed="true"]');
        if (!on) return { selected: null };
        const a = r.getBoundingClientRect();
        const b = on.getBoundingClientRect();
        return { selected: on.textContent.trim(), inView: b.left >= a.left - 1 && b.right <= Math.min(a.right, window.innerWidth) + 1, chipRight: Math.round(b.right), rowRight: Math.round(Math.min(a.right, window.innerWidth)), scrollLeft: Math.round(r.scrollLeft) };
      }));
      const rr = await page.locator(ROW).nth(i).boundingBox();
      if (rr) {
        const file = path.join(OUT, 'crops', `g-select-360__${slug(p.name)}.png`);
        await page.screenshot({ path: file, clip: { x: 0, y: Math.max(0, rr.y - 8), width: 360, height: rr.height + 16 } });
        addCrop('g-select-360', `${p.name} 마지막 칩 고름`, file);
      }
      // 같은 쪽이 다시 그려졌을 수 있다(주소가 바뀌는 칩)
      await page.goto(base + p.path);
      await settle(page);
    }
    values.chipsSelect[p.path] = out;
    await context.close();
  }

  // ── 5. 움직임 줄이기: 숨거나 움직인 채 남은 것 · 움직임 있는 구역 ─
  for (const p of [PAGES[0], PAGES[1], PAGES[3]]) {
    const { page, context } = await openPage(browser, base + p.path, { width: 360, reduce: true });
    await settle(page);
    values.reduce[p.path] = await page.evaluate(stuckInPage);
    await context.close();
  }

  // ── 6. 글 창(바로 보기): 단추 ──────────────────────────
  {
    const { page, context } = await openPage(browser, `${base}/songdo/notices/`, { width: 360 });
    await settle(page);
    await page.locator('[data-list] .pcard__link').first().click();
    await page.waitForSelector('dialog.pmodal[open]');
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))));
    values.modal = await page.evaluate(() =>
      [...document.querySelectorAll('dialog[open] a, dialog[open] button')].filter((a) => a.getClientRects().length).map((a) => {
        const s = getComputedStyle(a);
        const r = a.getBoundingClientRect();
        return { text: (a.textContent || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 30), h: Math.round(r.height), w: Math.round(r.width), radius: s.borderTopLeftRadius, fs: s.fontSize };
      }),
    );
    const file = path.join(OUT, 'crops', 'modal-360.png');
    await page.screenshot({ path: file });
    addCrop('k-modal-360', '공지 목록(송도) 글 창', file);
    await context.close();
  }

  await writeFile(path.join(OUT, 'values.json'), JSON.stringify(values, null, 1));

  // ── 7. 비교 그림: 요소마다 한 장, 그림 안에 화면 이름표 ─
  for (const [key, list] of Object.entries(crops)) {
    const wide = /-1440/.test(key);
    const imgs = await Promise.all(list.map(async (c) => ({ label: c.label, src: `data:image/png;base64,${(await readFile(c.file)).toString('base64')}` })));
    const html = `<!doctype html><meta charset="utf-8"><style>
      body{margin:0;padding:16px;background:#d9dde3;font:14px/1.4 sans-serif;color:#111}
      h1{font-size:18px;margin:0 0 12px}
      .g{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}
      figure{margin:0;background:#fff;border:1px solid #999;max-width:${wide ? 1460 : 380}px}
      figcaption{background:#111;color:#fff;padding:4px 8px;font-weight:700}
      img{display:block;max-width:100%}
    </style><h1>${key}</h1><div class="g">${imgs.map((i) => `<figure><figcaption>${i.label}</figcaption><img src="${i.src}"></figure>`).join('')}</div>`;
    const ctx = await browser.newContext({ viewport: { width: wide ? 1500 : 1600, height: 800 } });
    const page = await ctx.newPage();
    await page.setContent(html);
    await page.screenshot({ path: path.join(OUT, 'sheets', `${key}.png`), fullPage: true });
    await ctx.close();
  }
  console.log(`ui-audit: ${Object.keys(values.pages).length}화면 · 장면 ${Object.keys(values.scenes).length} · 비교 그림 ${Object.keys(crops).length}장 → ${OUT}`);
} finally {
  await browser.close();
  stop();
}
