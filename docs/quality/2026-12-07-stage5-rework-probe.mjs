/**
 * 글 자동화 5단계 재작업(PR #69 · #70 · #71) 독립 채점 탐침 — 방문자 화면. 채점 담당이 만든 것. 코드를 고치지 않는다.
 * 가짜 글 빌드(node scripts/build-fake.mjs)의 정적 페이지를 열고 브라우저 조회를 가로챈다(verify/fake-data.mjs). 실제 DB 에 닿지 않는다.
 * 실행: node scripts/build-fake.mjs 뒤 `node docs/quality/2026-12-07-stage5-rework-probe.mjs` (PROBE_PORT, 기본 8250).
 * 결과: reports/quality/stage5-rework/probe.json · *.png
 *
 * 1. 다시 읽기 미루기 동안 [참석 예약]을 누르면: 일정 조회를 4초 늦추고(느린 회선) 빌드 뒤 신청 마감 · 공개 끝남인 상태에서 단추를 바로 누른다
 *    → 예약 양식에서 무엇이 보이는가(골라짐 · 안내 줄). 단추가 다시 그려지기 전까지 보였던 시간.
 * 2. 실제로 그려진 글꼴(CDP CSS.getPlatformFontsForNode): 일정 상자 · 아래 칸 · 글 제목 · 본문의 글자마다 어느 글꼴 파일(postScriptName)로
 *    그려졌는가 — 굵기 600 이상인데 Bold 가 아님(가짜 굵게) · 시스템 글꼴로 넘어감(빠진 글자) · 한 줄에 글꼴 둘 이상.
 *    상태: 신청 중(빌드 그대로) · 마감 · 끝남(시계) · 공개 끝남(빈 응답) · 읽기 실패(빌드 일정으로 다시 판정). 보통 글(공지 · 학급개설 · 소식지 · 이야기 · 입시)과 비교.
 * 3. 글꼴 요청: 첫 그리기(FCP) 전 · 전체 글꼴 파일 수(/fonts/), 글 전용 data: 글꼴 수, supabase 조각을 FCP 전에 받는가.
 * 4. 확대 캡처(배율 3): 일정 상자 · 아래 칸(360).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { respond, wantsObject } from '../../verify/fake-postgrest.mjs';
import { EV_OPEN, FAKE_TABLES } from '../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PROBE_PORT ?? 8250);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.join(ROOT, 'reports', 'quality', 'stage5-rework');
const result = {};
// 231: 시작 2099-05-15 10:30 KST(01:30Z), 끝 12:00 KST(03:00Z), 신청 마감 2099-05-13 23:59 KST(14:59Z)
const AFTER_APPLY = '2099-05-13T14:59:30Z';
const AFTER_END = '2099-05-15T03:00:30Z';

async function startPreview() {
  const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${BASE}/`)).ok) return child;
    } catch {
      // 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('미리보기 서버가 뜨지 않음');
}

/** mode: ok · abort · empty. delay: events 조회만 늦춤(ms) */
async function open(browser, pathname, { width = 360, time = null, mode = 'ok', delay = 0, scale = 1 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: scale, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const reqs = [];
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = decodeURIComponent(req.url());
    reqs.push({ t: Date.now(), url: url.replace(/^https?:\/\/[^/]+/, '') });
    if (/\/rest\/v1\/events/.test(url)) {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (mode === 'abort') return route.abort('failed').catch(() => undefined);
      if (mode === 'empty') return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }).catch(() => undefined);
    }
    const rows = respond(req.url(), FAKE_TABLES);
    if (wantsObject(req.headers().accept)) return (rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } })).catch(() => undefined);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) }).catch(() => undefined);
  });
  const page = await context.newPage();
  if (time) await page.clock.setFixedTime(new Date(time));
  const files = [];
  const t0 = Date.now();
  page.on('request', (r) => {
    const u = r.url();
    if (/\/fonts\/|\.woff2|_astro\/.*supabase/i.test(u)) files.push({ at: Date.now() - t0, url: u.replace(BASE, '') });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + pathname);
  return { page, context, errors, reqs, files, t0 };
}

async function ready(page, sel) {
  await page.locator(`${sel}[data-ev-ready="1"]`).waitFor({ timeout: 15_000 }).catch(() => undefined);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
}

/** 글자가 든 요소마다 실제로 그려진 글꼴 */
async function renderedFonts(page, selectors) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const out = [];
  for (const sel of selectors) {
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: sel });
    for (const nodeId of nodeIds) {
      const info = await page.evaluate(
        ([s, i]) => {
          const el = document.querySelectorAll(s)[i];
          if (!el) return null;
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return { text: (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60), family: cs.fontFamily.split(',')[0].trim(), weight: Number(cs.fontWeight), shown: r.width > 0 && r.height > 0, leaf: el.children.length === 0 || [...el.children].every((c) => c.tagName === 'BR' || c.tagName === 'svg' || c.getAttribute('aria-hidden') === 'true') };
        },
        [sel, nodeIds.indexOf(nodeId)],
      );
      if (!info || !info.text || !info.shown) continue;
      let fonts = [];
      try {
        fonts = (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts;
      } catch {
        fonts = [];
      }
      const faces = fonts.map((f) => `${f.postScriptName || f.familyName}${f.isCustomFont ? '' : '(시스템)'}×${f.glyphCount}`);
      const bad = [];
      // 자식 요소가 있는 요소는 자식 글자까지 합쳐 나오므로 판정하지 않고 기록만 한다(굵기가 다른 자식이 섞임)
      if (!info.leaf) {
        out.push({ sel, ...info, faces, bad });
        continue;
      }
      if (fonts.some((f) => !f.isCustomFont)) bad.push('시스템 글꼴로 넘어간 글자');
      if (info.weight >= 600 && fonts.some((f) => f.isCustomFont && !/Bold/i.test(f.postScriptName))) bad.push(`굵기 ${info.weight} 인데 Bold 아닌 글꼴(가짜 굵게)`);
      if (info.weight === 500 && fonts.some((f) => f.isCustomFont && !/Medium/i.test(f.postScriptName))) bad.push('굵기 500 인데 Medium 아닌 글꼴');
      if (info.weight === 400 && fonts.some((f) => f.isCustomFont && !/Regular/i.test(f.postScriptName))) bad.push('굵기 400 인데 Regular 아닌 글꼴');
      out.push({ sel, ...info, faces, bad });
    }
  }
  await cdp.detach();
  return out;
}

const EV_SEL = ['.post-ev__kind', '.post-ev__state', '.post-ev__facts dt', '.post-ev__facts dd', '.post-ev__note', '.post-ev__actions a', '.post-cta-box[data-ev] .post-cta-box__t', '.post-cta-box[data-ev] p', '.post-cta-box[data-ev] .post-cta-box__btn', '.post-ev-link a', '.post__title, h1', '.post-body > p'];
const DET_SEL = ['.detail__owner', '.detail__title', '.detail__state', '.detail__gone', '.detail__facts dt', '.detail__facts dd', '.detail__body', '.detail__notice a', '[data-reserve] a', '.detail__back'];

async function main() {
  await mkdir(OUT, { recursive: true });
  const server = await startPreview();
  const browser = await chromium.launch();
  try {
    // ── 1. 다시 읽기 전에 [참석 예약]을 누르면 ─────────────────────
    result.earlyClick = [];
    for (const [label, mode, time] of [
      ['빌드 뒤 신청 마감(시계)', 'ok', AFTER_APPLY],
      ['빌드 뒤 공개 끝남(빈 응답)', 'empty', null],
      ['빌드 뒤 행사 끝남(시계)', 'ok', AFTER_END],
    ]) {
      for (const [route, btnSel] of [
        ['/songdo/notices/231/', '[data-ev="box"] .post-ev__actions a'],
        [`/events/${EV_OPEN}/`, '[data-reserve] a'],
      ]) {
        const o = await open(browser, route, { mode, time, delay: 4000 });
        await o.page.waitForLoadState('load');
        const visibleAtLoad = await o.page.locator(btnSel).first().isVisible().catch(() => false);
        const ms = Date.now() - o.t0;
        let reserve = null;
        if (visibleAtLoad) {
          await o.page.locator(btnSel).first().click();
          await o.page.waitForURL(/\/reserve\//, { timeout: 10_000 }).catch(() => undefined);
          await o.page.waitForFunction(() => /건|없습니다/.test(document.querySelector('[data-event-status]')?.textContent ?? ''), null, { timeout: 15_000 }).catch(() => undefined);
          await o.page.waitForTimeout(500);
          reserve = await o.page.evaluate(() => {
            const sel = document.querySelector('select[name="event_id"]');
            return {
              url: location.pathname + location.search,
              kind: document.querySelector('select[name="kind"]')?.value ?? null,
              selected: sel?.value ?? null,
              options: sel ? [...sel.options].map((x) => x.textContent) : [],
              status: document.querySelector('[data-event-status]')?.textContent?.trim() ?? null,
            };
          });
          await o.page.screenshot({ path: path.join(OUT, `early-${label.replace(/[^가-힣a-z0-9]+/gi, '_')}-${route.includes('events') ? 'detail' : '231'}.png`), fullPage: true });
        }
        result.earlyClick.push({ label, route, visibleAtLoad, clickedAtMs: ms, reserve, errors: o.errors });
        await o.context.close();
      }
      // 같은 상태에서 누르지 않고 기다리면 단추가 언제 사라지나
      const o = await open(browser, '/songdo/notices/231/', { mode, time, delay: 4000 });
      await ready(o.page, '[data-post-article]');
      const gone = Date.now() - o.t0;
      result.earlyClick.push({ label, route: '/songdo/notices/231/ (기다림)', buttonHiddenAfterMs: gone, stillVisible: await o.page.locator('[data-ev="box"] .post-ev__actions a').first().isVisible().catch(() => false) });
      await o.context.close();
    }

    // ── 2 · 3 · 4. 그려진 글꼴 · 글꼴 요청 · 확대 캡처 ─────────────────────
    result.fonts = [];
    const pages = [
      ['231 신청 중', '/songdo/notices/231/', 'ok', null, EV_SEL, '[data-post-article]'],
      ['231 → 마감(시계)', '/songdo/notices/231/', 'ok', AFTER_APPLY, EV_SEL, '[data-post-article]'],
      ['231 → 끝남(시계)', '/songdo/notices/231/', 'ok', AFTER_END, EV_SEL, '[data-post-article]'],
      ['231 → 공개 끝남(빈 응답)', '/songdo/notices/231/', 'empty', null, EV_SEL, '[data-post-article]'],
      ['231 → 읽기 실패 + 마감 시각', '/songdo/notices/231/', 'abort', AFTER_APPLY, EV_SEL, '[data-post-article]'],
      ['232 마감(빌드)', '/songdo/notices/232/', 'ok', null, EV_SEL, '[data-post-article]'],
      ['233 끝남(빌드)', '/songdo/notices/233/', 'ok', null, EV_SEL, '[data-post-article]'],
      ['234 통합', '/notices/234/', 'ok', null, EV_SEL, '[data-post-article]'],
      ['대체 주소 view/?no=231', '/songdo/notices/view/?no=231', 'ok', null, EV_SEL, '[data-post-article]'],
      ['상세 신청 중', `/events/${EV_OPEN}/`, 'ok', null, DET_SEL, '[data-event-detail]'],
      ['상세 → 공개 끝남', `/events/${EV_OPEN}/`, 'empty', null, DET_SEL, '[data-event-detail]'],
      ['상세 → 마감(시계)', `/events/${EV_OPEN}/`, 'ok', AFTER_APPLY, DET_SEL, '[data-event-detail]'],
      ['보통 공지 201', '/songdo/notices/201/', 'ok', null, ['.post__title, h1', '.post-body p', '.post-body h2', '.post-cta-box *'], null],
      ['학급개설 211', '/songdo/notices/211/', 'ok', null, ['.post__title, h1', '.post-body p', '.post-cta-box .post-cta-box__t', '.post-cta-box .post-cta-box__btn', '.post-body th', '.post-body td'], null],
      ['소식지 221', '/songdo/notices/221/', 'ok', null, ['.post__title, h1', '.post-body p', '.post-body h2', '.post-body h3', '.post-body th', '.post-body td', '.post-body li'], null],
      ['이야기 103', '/songdo/stories/103/', 'ok', null, ['.post__title, h1', '.post-body p', '.post-body h2', '.post-body li'], null],
      ['입시 302', '/admission/302/', 'ok', null, ['.post__title, h1', '.post-body p', '.post-body h2', '.post-body li'], null],
    ];
    for (const [label, route, mode, time, sels, sel] of pages) {
      const o = await open(browser, route, { mode, time, scale: 3 });
      if (sel) await ready(o.page, sel);
      else {
        await o.page.waitForLoadState('networkidle');
        await o.page.evaluate(() => document.fonts.ready);
      }
      const fcp = await o.page.evaluate(() => performance.getEntriesByType('paint').find((e) => e.name === 'first-contentful-paint')?.startTime ?? null);
      const nav = await o.page.evaluate(() => performance.timeOrigin);
      const res = await o.page.evaluate(() => performance.getEntriesByType('resource').map((r) => ({ name: r.name, start: r.startTime })));
      const fontRes = res.filter((r) => /\.woff2/.test(r.name));
      const sbRes = res.filter((r) => /supabase/i.test(r.name) && /_astro/.test(r.name));
      const dataFonts = await o.page.evaluate(() => [...document.fonts].filter((f) => /^WEIZ (Post|Event)/.test(f.family)).map((f) => `${f.family} ${f.weight} ${f.status}`));
      const rendered = await renderedFonts(o.page, sels);
      result.fonts.push({
        label,
        route,
        fcpMs: fcp === null ? null : Math.round(fcp),
        fontFilesBeforeFcp: fontRes.filter((r) => fcp !== null && r.start < fcp).length,
        fontFilesTotal: fontRes.length,
        fontFiles: fontRes.map((r) => `${Math.round(r.start)}ms ${r.name.replace(/^.*\/fonts\//, '')}`),
        supabaseChunkBeforeFcp: sbRes.some((r) => fcp !== null && r.start < fcp),
        supabaseChunkAt: sbRes.map((r) => Math.round(r.start)),
        dataFonts,
        rendered,
        bad: rendered.filter((r) => r.bad.length).map((r) => `${r.sel} "${r.text}" ${r.weight} → ${r.faces.join(' + ')}: ${r.bad.join(' · ')}`),
        errors: o.errors,
        nav: Math.round(nav) > 0,
      });
      const box = o.page.locator(sel === '[data-event-detail]' ? '[data-event-detail]' : '[data-ev="box"]').first();
      if (sel && (await box.count())) await box.screenshot({ path: path.join(OUT, `zoom-${label.replace(/[^가-힣a-z0-9]+/gi, '_')}-box.png`) }).catch(() => undefined);
      const end = o.page.locator('[data-ev="end"]').first();
      if (sel === '[data-post-article]' && (await end.count())) await end.screenshot({ path: path.join(OUT, `zoom-${label.replace(/[^가-힣a-z0-9]+/gi, '_')}-end.png`) }).catch(() => undefined);
      await o.context.close();
    }
  } finally {
    await browser.close();
    server.kill();
  }
  await writeFile(path.join(OUT, 'probe.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify(
      {
        earlyClick: result.earlyClick.map((e) => [e.label, e.route, e.visibleAtLoad ?? e.stillVisible, e.reserve?.selected ?? e.buttonHiddenAfterMs, e.reserve?.status]),
        fonts: result.fonts.map((f) => [f.label, `FCP ${f.fcpMs}`, `글꼴 FCP 전 ${f.fontFilesBeforeFcp}/${f.fontFilesTotal}`, `supabase FCP 전 ${f.supabaseChunkBeforeFcp}`, f.dataFonts.length, f.bad]),
      },
      null,
      1,
    ),
  );
}

await main();
