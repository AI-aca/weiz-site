/**
 * 글 자동화 5단계(설명회·간담회, PR #62 · #64 · #65 · #66 · #67) 독립 채점 탐침 — 방문자 화면. 채점 담당이 만든 것.
 * 코드를 고치지 않고, 가짜 글 빌드(node scripts/build-fake.mjs)의 정적 페이지를 열어 브라우저 조회를 가로채(verify/fake-data.mjs) 본다.
 * 실제 DB 에 닿지 않는다.
 * 실행: node scripts/build-fake.mjs 뒤 `node docs/quality/2026-12-07-stage5-probe.mjs` (PROBE_PORT, 기본 8150). 결과: reports/quality/stage5/probe.json · *.png
 *
 * 1. 시각을 바꿔(page.clock) 정적 안내 글 231 · 설명회 상세 /events/{id}/ 가 신청 받는 중 → 신청 마감 → (행사 중) → 끝남으로 바뀌는가, 시간대 4개
 * 2. 다시 읽기 실패(요청 끊김 · 500 · 빈 결과)일 때 무엇이 보이는가
 * 3. 다시 판정 때 화면 밀림(CLS, layout-shift 기록) — 360 · 1440, 안내 글 · 설명회 상세 · /events/ 목록
 * 4. 방문자 화면 글자에 정원 · 신청 수가 없는가(빌드 HTML 전체 + 다시 그린 화면)
 * 5. 예약 양식: 주소로 마감 · 지난 · 비공개 · 다른 센터 일정을 직접 넣으면(event=…) 무엇이 보이는가
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { respond, wantsObject } from '../../verify/fake-postgrest.mjs';
import { EV_CLOSED, EV_HUB, EV_OPEN, EV_PAST, FAKE_TABLES } from '../../verify/fake-data.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PROBE_PORT ?? 8150);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.join(ROOT, 'reports', 'quality', 'stage5');
const result = {};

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

/** mode: ok(가짜 자료) · abort(요청 끊김) · 500 · empty(events 0줄) */
async function open(browser, pathname, { width = 360, tz = 'Asia/Seoul', time = null, mode = 'ok', data = FAKE_TABLES, insertError = null, delay = 0 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', timezoneId: tz });
  const requests = [];
  await context.route('**/rest/v1/**', async (route) => {
    const req = route.request();
    const url = decodeURIComponent(req.url());
    if (delay && /\/rest\/v1\/events/.test(url)) await new Promise((r) => setTimeout(r, delay));
    requests.push(`${req.method()} ${url.replace(/^https?:\/\/[^/]+/, '')}`);
    if (req.method() === 'POST' && /\/rest\/v1\/inquiries/.test(url)) {
      if (insertError) return route.fulfill({ status: 401, json: { code: '42501', message: insertError } });
      return route.fulfill({ status: 201, body: '' });
    }
    if (/\/rest\/v1\/events/.test(url)) {
      if (mode === 'abort') return route.abort('failed');
      if (mode === '500') return route.fulfill({ status: 500, json: { message: 'fake 500' } });
      if (mode === 'empty') return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    const rows = respond(req.url(), data);
    if (wantsObject(req.headers().accept)) return rows.length ? route.fulfill({ json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  const page = await context.newPage();
  if (time) await page.clock.setFixedTime(new Date(time));
  await page.addInitScript(() => {
    window.__cls = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls.push({ value: e.value, t: Math.round(e.startTime), nodes: (e.sources ?? []).map((s) => s.node?.className || s.node?.nodeName || '?') });
    }).observe({ type: 'layout-shift', buffered: true });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  await page.goto(BASE + pathname);
  return { page, context, errors, requests };
}

const evState = (page, rootSel) =>
  page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const box = root?.querySelector('[data-ev="box"]');
    const end = root?.querySelector('[data-ev="end"]');
    const ended = document.querySelector('[data-f="ended"]');
    // 설명회 상세(EventDetail.astro)는 상자 대신 data-f="state" · data-reserve
    const st = root?.querySelector('[data-f="state"]');
    const reserve = root?.querySelector('[data-reserve]');
    const missing = root?.querySelector('[data-missing]');
    return {
      ready: root?.dataset.evReady ?? null,
      state: box ? [...box.classList].find((c) => c.startsWith('post-ev--'))?.slice(9) : (st?.dataset.state ?? null),
      stateText: box?.querySelector('.post-ev__state')?.textContent ?? st?.textContent ?? null,
      when: box?.querySelector('.post-ev__when')?.textContent ?? root?.querySelector('[data-f="date"]')?.textContent ?? null,
      btn: box ? (box.querySelector('a')?.getAttribute('href') ?? null) : reserve && !reserve.hidden ? (reserve.querySelector('a')?.getAttribute('href') ?? null) : null,
      missing: missing ? !missing.hidden : null,
      note: box?.querySelector('.post-ev__note')?.textContent ?? null,
      end: end?.querySelector('a')?.getAttribute('href') ?? null,
      endedTag: ended ? !ended.hidden : null,
      cls: (window.__cls ?? []).reduce((s, e) => s + e.value, 0),
      shifts: window.__cls ?? [],
      text: root?.textContent ?? '',
    };
  }, rootSel);

async function waitReady(page, sel) {
  await page.locator(`${sel}[data-ev-ready="1"]`).waitFor({ timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const server = await startPreview();
  const browser = await chromium.launch();
  try {
    const ONLY = process.env.PROBE_ONLY ?? '';
    // 231: 시작 2099-05-15 10:30 KST(01:30Z), 끝 12:00 KST(03:00Z), 신청 마감 2099-05-13 23:59 KST(14:59Z)
    const TIMES = {
      before_apply_end: '2099-05-13T14:58:30Z',
      after_apply_end: '2099-05-13T14:59:30Z',
      during_event: '2099-05-15T02:00:00Z',
      at_event_end: '2099-05-15T03:00:00Z',
    };
    const ART = '[data-post-article]';
    const DET = '[data-event-detail]';
    if (!ONLY || ONLY === 'all') {
    // ── 1. 시각 · 시간대 ─────────────────────────────
    result.clock = [];
    for (const tz of ['Asia/Seoul', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
      for (const [name, time] of Object.entries(TIMES)) {
        for (const [route, sel] of [['/songdo/notices/231/', ART], [`/events/${EV_OPEN}/`, DET]]) {
          const o = await open(browser, route, { tz, time });
          await waitReady(o.page, sel);
          const s = await evState(o.page, sel);
          result.clock.push({ tz, name, route, state: s.state, stateText: s.stateText, when: s.when, btn: s.btn, end: s.end, endedTag: s.endedTag, errors: o.errors });
          await o.context.close();
        }
      }
    }
    // 시간대마다 글자가 같은가
    result.clockSameAcrossTz = Object.keys(TIMES).flatMap((name) =>
      ['/songdo/notices/231/', `/events/${EV_OPEN}/`].map((route) => {
        const rows = result.clock.filter((r) => r.name === name && r.route === route);
        const key = (r) => `${r.state}|${r.stateText}|${r.when}|${r.btn}|${r.end}|${r.endedTag}`;
        return { name, route, same: rows.every((r) => key(r) === key(rows[0])), sample: key(rows[0]) };
      }),
    );

    // ── 2. 다시 읽기 실패 ─────────────────────────────
    result.fail = [];
    for (const mode of ['abort', '500', 'empty']) {
      for (const [route, sel, time] of [
        ['/songdo/notices/231/', ART, TIMES.after_apply_end],
        ['/songdo/notices/231/', ART, null],
        [`/events/${EV_OPEN}/`, DET, TIMES.after_apply_end],
        [`/events/?id=${EV_OPEN}`, DET, null],
        ['/songdo/notices/view/?no=231', ART, null],
      ]) {
        const o = await open(browser, route, { mode, time });
        await waitReady(o.page, sel);
        await o.page.waitForTimeout(800);
        const s = await evState(o.page, sel);
        const visible = await o.page.locator('main').innerText().catch(() => '');
        result.fail.push({ mode, route, time, state: s.state, stateText: s.stateText, btn: s.btn, missing: s.missing, ready: s.ready, errors: o.errors, mainHead: visible.slice(0, 160).replace(/\s+/g, ' ') });
        await o.page.screenshot({ path: path.join(OUT, `fail-${mode}-${route.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}-${time ? 'late' : 'now'}.png`), fullPage: true });
        await o.context.close();
      }
    }

    }
    // ── 3. CLS ─────────────────────────────
    result.cls = [];
    for (const delay of ONLY === 'cls' ? [0, 1500] : [0]) for (const width of [360, 1440]) {
      for (const [label, route, sel, time] of [
        ['안내글 신청중(빌드와 같음)', '/songdo/notices/231/', ART, null],
        ['안내글 신청중→마감(다시 그림)', '/songdo/notices/231/', ART, TIMES.after_apply_end],
        ['안내글 신청중→끝남(다시 그림)', '/songdo/notices/231/', ART, TIMES.at_event_end],
        ['안내글 마감→신청중(마감 풀기)', '/songdo/notices/232/', ART, null],
        ['상세 신청중→마감', `/events/${EV_OPEN}/`, DET, TIMES.after_apply_end],
        ['events 목록(3건)', '/events/', null, null],
      ]) {
        const data = label.includes('마감 풀기') ? { ...FAKE_TABLES, events: FAKE_TABLES.events.map((e) => (e.id === EV_CLOSED ? { ...e, is_closed: false } : e)) } : FAKE_TABLES;
        const o = await open(browser, route, { width, time, data, delay });
        if (sel) await waitReady(o.page, sel);
        else await o.page.waitForLoadState('networkidle');
        await o.page.waitForTimeout(1200 + delay);
        const cls = await o.page.evaluate(() => ({ sum: (window.__cls ?? []).reduce((s, e) => s + e.value, 0), shifts: window.__cls ?? [] }));
        const vh = await o.page.evaluate(() => {
          const b = document.querySelector('[data-ev="box"]');
          return b ? Math.round(b.getBoundingClientRect().top) : null;
        });
        result.cls.push({ delay, width, label, route, time, cls: Number(cls.sum.toFixed(4)), shifts: cls.shifts, boxTop: vh });
        await o.page.screenshot({ path: path.join(OUT, `cls-${delay}-${width}-${label.replace(/[^가-힣a-z0-9]+/gi, '_')}.png`), fullPage: false });
        await o.context.close();
      }
    }

    if (ONLY !== 'cls') {
    // ── 4. 정원 · 신청 수 글자 ─────────────────────────────
    const dist = path.join(ROOT, 'dist');
    const files = [];
    async function walk(dir) {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (e.name !== 'admin' && e.name !== '_astro') await walk(p);
        } else if (e.name.endsWith('.html')) files.push(p);
      }
    }
    await walk(dist);
    const hits = [];
    for (const f of files) {
      const html = await readFile(f, 'utf8');
      const text = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
      for (const m of text.matchAll(/.{0,20}(정원|남은 자리|잔여|신청 \d+|\d+\s*\/\s*\d+명).{0,20}/g)) hits.push(`${path.relative(dist, f)}: ${m[0].replace(/\s+/g, ' ')}`);
    }
    result.capacityText = { files: files.length, hits };

    // ── 5. 예약 양식 직접 주소 ─────────────────────────────
    const otherCenter = { id: 'aaaaaaaa-0000-4000-8000-000000000299', center_id: 'cheongna', kind: 'briefing', title: '[가짜] 청라 설명회', event_at: '2099-08-01T05:00:00.000Z', ends_at: null, apply_until: null, location: null, target: null, body: null, capacity: 10, is_visible: true, is_closed: false, status: 'published', published_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' };
    const hidden = { ...otherCenter, id: 'aaaaaaaa-0000-4000-8000-000000000298', center_id: 'songdo', title: '[가짜] 비공개 설명회', is_visible: false, status: 'draft' };
    const data5 = { ...FAKE_TABLES, events: [...FAKE_TABLES.events, otherCenter, hidden] };
    result.reserve = [];
    for (const [label, id] of [['신청 중', EV_OPEN], ['마감', EV_CLOSED], ['끝남', EV_PAST], ['통합', EV_HUB], ['다른 센터', otherCenter.id], ['비공개', hidden.id], ['없는 번호', '00000000-0000-4000-8000-000000000000'], ['모양 틀림', 'abc']]) {
      const o = await open(browser, `/reserve/?center=songdo&type=event&event=${id}`, { data: data5 });
      await o.page.waitForFunction(() => !document.querySelector('select[name="event_id"]')?.disabled || /없습니다/.test(document.querySelector('[data-event-status]')?.textContent ?? ''), null, { timeout: 10_000 }).catch(() => undefined);
      await o.page.waitForTimeout(500);
      const s = await o.page.evaluate(() => {
        const sel = document.querySelector('select[name="event_id"]');
        return {
          kind: document.querySelector('select[name="kind"]')?.value ?? null,
          selected: sel?.value ?? null,
          selectedText: sel?.selectedOptions[0]?.textContent ?? null,
          options: sel ? [...sel.options].map((o) => o.textContent) : [],
          status: document.querySelector('[data-event-status]')?.textContent?.trim() ?? null,
          kindLabels: [...(document.querySelector('select[name="kind"]')?.options ?? [])].map((o) => o.textContent),
        };
      });
      result.reserve.push({ label, id, ...s, errors: o.errors });
      if (label === '마감') await o.page.screenshot({ path: path.join(OUT, 'reserve-direct-closed-360.png'), fullPage: true });
      await o.context.close();
    }
    }
  } finally {
    await browser.close();
    server.kill();
  }
  // PROBE_ONLY=cls: 응답을 1.5초 늦춘 회선(느린 4G 처럼)에서의 CLS 를 따로 남긴다(probe-cls.json)
  const ONLY = process.env.PROBE_ONLY ?? '';
  await writeFile(path.join(OUT, ONLY === 'cls' ? 'probe-cls.json' : 'probe.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ clockSameAcrossTz: result.clockSameAcrossTz, cls: result.cls.map((c) => [c.delay, c.width, c.label, c.cls]), capacityHits: result.capacityText?.hits.length }, null, 1));
}

await main();
