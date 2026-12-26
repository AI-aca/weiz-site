/**
 * 빌드가 DB 의 센터 정기 휴무 칸(centers.closed_weekdays — 묶음 CD)을 예약 양식에 넣는지(채점 #272 · #274 권고 W7).
 *
 * 다른 e2e 의 전제(가짜 DB 전체 · dist)를 바꾸지 않도록 이 시험만 쓰는 자료로 따로 빌드한다:
 * - 가짜 Supabase 를 따로 띄운다(포트 CLOSED_BUILD_DB_PORT, 기본 54349). 자료는 verify/fake-data.mjs 의 FAKE_TABLES 를 복사해 센터 두 곳만 바꾼다.
 *   송도: 운영 글 = 가짜 "일 · 월 정기휴무"(FAKE_HOURS_MON_CLOSED), 칸 = {3}(수요일) → 칸을 따라 일 · 수요일만 막는다(월요일은 받음).
 *   청라: 운영 글 = 같은 가짜 글, 칸 = {}(정기 휴무 없음) → 일요일만 막는다(글의 월요일은 보지 않음).
 * - astro build --outDir reports/closed-build/dist(저장소의 dist 는 그대로). 끝나면 그 폴더를 지운다.
 * - 빌드 결과를 작은 정적 서버(포트 CLOSED_BUILD_PORT, 기본 4429)로 띄워 /reserve/ 양식을 360px 로 연다.
 *
 * 실행: node --test --test-concurrency=1 src/components/forms/tests/closed-build.e2e.mjs
 * 운영 DB 에는 닿지 않는다(.env 를 읽지 않고 PUBLIC_SUPABASE_URL 을 가짜 서버로 준다).
 */
import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { readFile, rm, stat } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const OUT = path.join(ROOT, 'reports', 'closed-build', 'dist');
const DB_PORT = Number(process.env.CLOSED_BUILD_DB_PORT ?? 54349);
const WEB_PORT = Number(process.env.CLOSED_BUILD_PORT ?? 4429);
const BASE = `http://127.0.0.1:${WEB_PORT}`;
// 가짜 자료의 파일 주소가 이 시험의 가짜 서버를 가리키게(불러오기 전에)
process.env.FAKE_SUPABASE_PORT = String(DB_PORT);
const { FAKE_FILES, FAKE_HOURS_MON_CLOSED, FAKE_TABLES } = await import('../../../../verify/fake-data.mjs');
const { startFakeSupabase } = await import('../../../../verify/fake-postgrest.mjs');

/** 이 시험만 쓰는 센터 자료 */
const COLUMN = { songdo: [3], cheongna: [] };
const tables = {
  ...FAKE_TABLES,
  centers: FAKE_TABLES.centers.map((c) => (c.id in COLUMN ? { ...c, hours: FAKE_HOURS_MON_CLOSED, closed_weekdays: COLUMN[c.id] } : c)),
};

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.txt': 'text/plain' };

/** 빌드 결과 정적 서버(127.0.0.1 만) */
function serve(dir, port) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', BASE);
    let file = path.join(dir, decodeURIComponent(url.pathname));
    if (!file.startsWith(dir)) return res.writeHead(403).end();
    try {
      if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
      await stat(file);
    } catch {
      return res.writeHead(404).end();
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

/** 오늘(서울)부터 사흘 넘게 지난 그 요일(0=일 … 6=토) */
function nextDay(dow) {
  const d = new Date(Date.now() + 9 * 3_600_000);
  d.setUTCDate(d.getUTCDate() + 3);
  while (d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

let db;
let web;
let browser;
let pages; // 연 창 — 시험마다(떨어진 때도) 닫는다

before(async () => {
  await rm(OUT, { recursive: true, force: true });
  db = await startFakeSupabase({ port: DB_PORT, data: tables, files: FAKE_FILES });
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', OUT], {
      cwd: ROOT,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1', PUBLIC_SUPABASE_URL: `http://127.0.0.1:${DB_PORT}`, PUBLIC_SUPABASE_ANON_KEY: 'fake-anon-key-for-tests' },
    });
    child.on('exit', (c) => resolve(c ?? 1));
  });
  assert.equal(code, 0, '이 시험용 빌드 실패');
  web = await serve(OUT, WEB_PORT);
  browser = await chromium.launch();
  pages = trackPages(browser);
}, { timeout: 600_000 });

afterEach(() => pages?.closeAll());
after(async () => {
  await browser?.close();
  await new Promise((r) => (web ? web.close(r) : r()));
  await new Promise((r) => (db ? db.close(r) : r()));
  await rm(path.join(ROOT, 'reports', 'closed-build'), { recursive: true, force: true });
});

test('빌드 결과: 예약 화면 센터 자료(data-centers)의 쉬는 요일이 DB 칸을 따른다 — 송도 칸 {3} → 일 · 수, 청라 칸 {} → 일요일만(운영 글의 월요일은 보지 않음)', async () => {
  const html = await readFile(path.join(OUT, 'reserve', 'index.html'), 'utf8');
  const raw = /data-centers="([^"]*)"/.exec(html)?.[1];
  assert.ok(raw, 'data-centers 없음');
  const list = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  const closedOf = (id) => list.find((c) => c.id === id)?.closed;
  assert.deepEqual(closedOf('songdo'), [0, 3]);
  assert.deepEqual(closedOf('cheongna'), [0]);
});

for (const width of [360, 1280]) test(`빌드한 양식(${width}px): 송도 수요일은 휴무 안내 · 시간 막음, 월요일은 받음 / 청라 월 · 수요일은 받음, 일요일은 일요일 안내`, async () => {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  try {
    await page.goto(`${BASE}/reserve/?center=songdo&type=consult`);
    const form = '[data-booking-form]';
    await page.locator(`${form} [name="preferred_date"]`).waitFor();
    const hint = () => page.locator(`${form} [data-day-hint]`).textContent().then((t) => t ?? '');
    const openTimes = () => page.locator(`${form} [name="preferred_time"] option:not([value=""])`).evaluateAll((os) => os.filter((o) => !o.disabled).length);
    const pick = async (day, startsWith) => {
      await page.fill(`${form} [name="preferred_date"]`, nextDay(day));
      await page.waitForFunction((s) => {
        const t = document.querySelector('[data-booking-form] [data-day-hint]')?.textContent ?? '';
        return s ? t.startsWith(s) : t === '';
      }, startsWith);
    };
    // 송도: 칸 {3}
    await page.selectOption(`${form} [name="center_id"]`, 'songdo');
    await pick(3, '송도센터는 수요일 정기 휴무입니다.');
    assert.equal(await openTimes(), 0, '송도 수요일: 고를 시간 없음');
    await page.screenshot({ path: path.join(ROOT, 'reports', `closed-build-songdo-wed-${width}.png`) });
    await pick(1, '');
    assert.ok((await openTimes()) > 0, '송도 월요일: 칸에 없으므로 받음(운영 글의 월요일은 보지 않음)');
    // 청라: 칸 {}
    await page.selectOption(`${form} [name="center_id"]`, 'cheongna');
    await pick(1, '');
    assert.ok((await openTimes()) > 0, '청라 월요일 받음');
    await pick(3, '');
    assert.ok((await openTimes()) > 0, '청라 수요일 받음');
    await pick(0, '일요일은 온라인 예약을 받지 않습니다.');
    assert.doesNotMatch(await hint(), /정기\s*휴무/, '청라 일요일은 정기 휴무가 아니라 일요일 안내');
  } finally {
    await page.close();
  }
});
