/**
 * 글 자동화 5단계 재작업(PR #69 · #70 · #71) 독립 채점 탐침 — 관리자 화면. 채점 담당이 만든 것. 코드를 고치지 않는다.
 * 가짜 응답(src/lib/admin/__tests__/mock.mjs + db-rules.mjs)으로 화면을 직접 눌러 본다. 실제 DB 에 닿지 않는다.
 * 실행: 빌드 뒤 `PUBLIC_SUPABASE_URL=<빌드에 든 주소> node docs/quality/2026-12-07-stage5-rework-probe-admin.mjs` (PROBE_PORT, 기본 8251).
 * 결과: reports/quality/stage5-rework/admin.json · *.png
 *
 * 1. 화면의 길마다 어떤 DB 호출이 가는가(쓰기 요청 기록): 만들기 · 임시저장(고치기) · 확인 요청 · 요청 취소 · 공개 · 고쳐서 공개 · 돌려보내기 ·
 *    내리기(글 화면 · 설명회 화면) · 지우기 · 마감 · 마감 풀기
 * 2. 앞 채점 탐침(stage5-probe-admin 1)을 다시: 저장된 짝을 고치는 사이 글 쪽이 바뀌면(공개 · 확인 대기 · 임시) — 다시 누르기 · 새로 고침
 * 3. 고치기 실패 종류별 화면 문구 · 두 줄 그대로 · 기기 보관: 권한(42501 한국어) · 제약(23514 영어) · 형변환(22P02) · 함수 없음(PGRST202) ·
 *    네트워크 끊김 · 서버는 저장했는데 응답이 끊김(그 뒤 다시 누르기)
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { MANAGER, OWNER, ROOT, mock, startPreview, supabaseRef } from '../../src/lib/admin/__tests__/mock.mjs';
import { rpcCall } from '../../src/lib/admin/__tests__/db-rules.mjs';
import { EV, NP } from '../../src/lib/admin/__tests__/event.e2e.mjs';

const PORT = Number(process.env.PROBE_PORT ?? 8251);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.join(ROOT, 'reports', 'quality', 'stage5-rework');
const result = {};

const pair = (status, ev = {}, post = {}) => {
  const vis = status === 'published';
  const at = vis ? { published_at: '2026-12-04T00:00:00Z' } : status === 'pending' ? { requested_at: '2026-12-04T00:00:00Z' } : {};
  return { posts: [NP({ status, ...at, ...post })], events: [EV({ status, is_visible: vis, ...at, ...ev })] };
};
const writes = (log) =>
  log
    .filter((l) => l.method === 'PATCH' || l.method === 'DELETE' || (l.method === 'POST' && !/^(token|user|logout)$/.test(l.table)))
    .map((l) => `${l.method} ${l.table}${l.body?.p_action ? ` ${l.body.p_action}` : ''}${l.table === 'event_notice_update' ? ` p_status=${l.body?.p_status ?? 'null'}` : ''}${l.table === 'event_notice_create' ? ` p_status=${l.body?.p_status}` : ''}${l.method === 'PATCH' ? ` ${JSON.stringify(l.body)}` : ''}`);
const next = (page) => page.locator('[data-post-actions] [data-action="next"]').click();
const err = (page) => page.locator('[data-post-error]:not([hidden])').textContent({ timeout: 6000 }).catch(() => null);
const kept = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')));
const brief = (t) => ({ ev: { status: t.events[0]?.status, location: t.events[0]?.location, title: t.events[0]?.title, target: t.events[0]?.target, is_closed: t.events[0]?.is_closed }, post: { status: t.posts[0]?.status, title: t.posts[0]?.title } });

async function toRequestStep(page) {
  await page.locator('[data-write-step="info"]').waitFor();
  await next(page);
  await page.locator('[data-write-step="preview"]').waitFor();
  await next(page);
  await page.locator('[data-write-step="request"]').waitFor();
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor().catch(() => undefined);
}

async function main() {
  const ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  const server = await startPreview(PORT);
  const browser = await chromium.launch();
  const newPage = async (width = 390) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
    const page = await context.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    return page;
  };
  const step = async (name, fn) => {
    try {
      return await fn();
    } catch (e) {
      return { name, probeError: String(e.message ?? e).slice(0, 300) };
    }
  };
  try {
    // ── 1. 길 → DB 호출 ─────────────────────────────
    result.paths = [];
    const path1 = async (label, admin, status, url, act, opts = {}) =>
      result.paths.push(
        await step(label, async () => {
          const page = await newPage();
          const t = opts.tables ?? pair(status, opts.ev, opts.post);
          const log = await mock(page, ref, { admin, tables: t, counts: { posts: 0, events: 0, results: 0, inquiries: 0 } });
          await page.goto(BASE + url);
          await act(page, t);
          await page.waitForTimeout(1200);
          const r = { label, admin: admin.role, from: status, writes: writes(log), after: brief(t), error: await page.locator('[data-post-error]:not([hidden])').textContent().catch(() => null), errors: page.errors };
          await page.context().close();
          return r;
        }),
      );
    await path1('새 짝 만들기(운영실 · 임시저장)', MANAGER, null, '/admin/write/?from=notice', async (page) => {
      await page.locator('[data-template="event_notice"]').click();
      await next(page);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="title"]').fill('가짜 시험 봄 설명회');
      await page.locator('[data-field="ev_at"]').fill('2099-03-02T14:30');
      await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('가짜 시험 안내 문장입니다.');
      await page.locator('[data-post-actions] [data-action="draft"]').click();
    }, { tables: { posts: [], events: [] } });
    await path1('저장된 임시 짝 고치기(운영실 · 임시저장)', MANAGER, 'draft', '/admin/write/?id=801', async (page) => {
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="ev_location"]').fill('가짜 시험 바뀐 장소 5층');
      await page.locator('[data-post-actions] [data-action="draft"]').click();
    });
    await path1('고쳐서 확인 요청(운영실)', MANAGER, 'draft', '/admin/write/?id=801', async (page) => {
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="ev_target"]').fill('초5~중2 학부모');
      await toRequestStep(page).catch(() => undefined);
      await page.locator('[data-post-actions] [data-action="request"]').click();
    });
    await path1('요청 취소(운영실)', MANAGER, 'pending', '/admin/write/?id=801', async (page) => {
      await page.locator('[data-action="cancel"]').first().click();
    });
    await path1('공개(원장님 · 확인함)', OWNER, 'pending', '/admin/review/#post-801', async (page) => {
      await page.locator('[data-review-event]').waitFor();
      await page.getByRole('button', { name: '공개', exact: true }).click();
    });
    await path1('돌려보내기(원장님 · 확인함)', OWNER, 'pending', '/admin/review/#post-801', async (page) => {
      await page.locator('[data-review-event]').waitFor();
      const fold = page.locator('details:has(textarea)').first();
      if (await fold.count()) await fold.evaluate((d) => (d.open = true));
      await page.locator('textarea').last().fill('가짜 시험 사유: 장소를 확인해 주세요.');
      await page.getByRole('button', { name: /돌려보내기/ }).last().click();
    });
    await path1('고쳐서 공개(원장님 · 확인 대기 짝)', OWNER, 'pending', '/admin/write/?id=801&from=review', async (page) => {
      await page.locator('[data-field="ev_target"]').fill('초5~중2 학부모');
      await toRequestStep(page);
      await page.locator('[data-post-actions] [data-action="fix-publish"]').click();
    });
    await path1('공개 짝 고치기(원장님 · 공개 그대로)', OWNER, 'published', '/admin/write/?id=801', async (page) => {
      await page.locator('[data-field="ev_location"]').fill('가짜 시험 바뀐 장소 5층');
      await toRequestStep(page);
      const btns = await page.locator('[data-post-actions] button').allTextContents();
      const fix = page.locator('[data-post-actions] [data-action="fix-publish"]');
      if (await fix.count()) await fix.click();
      else await page.locator('[data-post-actions] [data-action="publish"]').click();
      result.publishedFixButtons = btns;
    });
    await path1('내리기(운영실 · 글 화면)', MANAGER, 'published', '/admin/write/?id=801', async (page) => {
      await page.locator('[data-action="unpublish"]').first().click();
    });
    await path1('내리기(원장님 · 설명회 화면)', OWNER, 'published', '/admin/events/', async (page) => {
      await page.locator('[data-row-action="unpublish-pair"]').first().click();
    });
    await path1('마감(운영실 · 설명회 화면)', MANAGER, 'published', '/admin/events/', async (page) => {
      await page.locator('[data-row-action="close"]').first().click();
    });
    await path1('마감 풀기(운영실 · 설명회 화면)', MANAGER, 'published', '/admin/events/', async (page) => {
      await page.locator('[data-row-action="reopen"]').first().click();
    }, { ev: { is_closed: true } });
    await path1('지우기(원장님)', OWNER, 'draft', '/admin/write/?id=801', async (page) => {
      await page.locator('[data-pair-manage] [data-action="delete"]').click();
    });

    // ── 2. 앞 탐침 다시: 고치는 사이 글 쪽이 바뀜 ─────────────────────────────
    result.partial = [];
    for (const status of ['published', 'pending', 'draft']) {
      result.partial.push(
        await step(`partial-${status}`, async () => {
          const page = await newPage(390);
          const t = pair(status);
          const admin = status === 'draft' ? MANAGER : OWNER;
          const log = await mock(page, ref, { admin, tables: t });
          await page.goto(`${BASE}/admin/write/?id=801${status === 'pending' ? '&from=review' : ''}`);
          await page.locator('[data-write-step="info"]').waitFor();
          await page.locator('[data-field="ev_location"]').fill('가짜 시험 바뀐 장소 5층');
          await page.locator('[data-field="title"]').fill('가짜 시험 겨울 설명회(장소 변경)');
          await toRequestStep(page);
          t.posts[0].updated_at = '2026-12-06T09:59:00Z';
          const action = status === 'draft' ? 'request' : 'fix-publish';
          await page.locator(`[data-post-actions] [data-action="${action}"]`).click();
          await page.waitForTimeout(1500);
          const first = { error: await err(page), writes: writes(log), after: brief(t) };
          await page.screenshot({ path: path.join(OUT, `partial-${status}-390.png`), fullPage: true });
          const before = log.length;
          await page.locator(`[data-post-actions] [data-action="${action}"]`).click().catch(() => undefined);
          await page.waitForTimeout(1500);
          const retry = { error: await err(page), writes: writes(log.slice(before)), after: brief(t) };
          await page.reload();
          await page.waitForTimeout(2500);
          const afterReload = {
            resumeAsked: await page.locator('text=/이 기기 글로 이어 하기|이 기기에 남은 글/').count(),
            location: await page.locator('[data-field="ev_location"]').inputValue().catch(() => null),
            title: await page.locator('[data-field="title"]').inputValue().catch(() => null),
          };
          const r = { status, admin: admin.role, first, retry, afterReload, errors: page.errors };
          await page.context().close();
          return r;
        }),
      );
    }

    // ── 3. 실패 종류별 ─────────────────────────────
    result.failures = [];
    const FAILS = [
      ['권한(42501 한국어)', { status: 403, json: { code: '42501', message: '글을 찾을 수 없거나 이 글을 고칠 권한이 없습니다. 덮어쓰지 않았습니다.' } }],
      ['권한(42501 트리거 문구)', { status: 403, json: { code: '42501', message: '공개된 일정은 원장님만 고칠 수 있습니다.' } }],
      ['제약(23514 영어)', { status: 400, json: { code: '23514', message: 'new row for relation "events" violates check constraint "events_capacity_chk"' } }],
      ['형변환(22P02 영어)', { status: 400, json: { code: '22P02', message: 'invalid input syntax for type integer: "1.5"' } }],
      ['짝 검사(23514 한국어)', { status: 400, json: { code: '23514', message: '안내 글과 일정은 함께 확인 요청 · 공개 · 내리기 합니다.' } }],
      ['함수 없음(PGRST202)', { status: 404, json: { code: 'PGRST202', message: 'Could not find the function public.event_notice_update in the schema cache' } }],
      ['네트워크 끊김(서버에 안 닿음)', 'abort'],
      ['서버는 저장 · 응답만 끊김', 'commit-abort'],
    ];
    for (const [label, how] of FAILS) {
      result.failures.push(
        await step(label, async () => {
          const page = await newPage(360);
          const t = pair('draft');
          const before = JSON.stringify(t);
          const log = await mock(page, ref, { admin: MANAGER, tables: t });
          await page.route('**/rest/v1/rpc/event_notice_update', async (route) => {
            const body = JSON.parse(route.request().postData() ?? '{}');
            log.push({ method: 'POST', table: 'event_notice_update', body });
            if (how === 'abort') return route.abort('failed');
            if (how === 'commit-abort') {
              if (!log.committed) {
                log.committed = true;
                rpcCall({ fn: 'event_notice_update', args: body, admin: MANAGER, tables: t, now: '2026-12-06T09:40:00Z' });
                return route.abort('failed');
              }
              const r = rpcCall({ fn: 'event_notice_update', args: body, admin: MANAGER, tables: t, now: '2026-12-06T09:41:00Z' });
              if (r.error) return route.fulfill({ status: 400, json: { ...r.error, details: null, hint: null } });
              return route.fulfill({ json: null });
            }
            return route.fulfill({ ...how, json: { ...how.json, details: null, hint: null } });
          });
          await page.goto(`${BASE}/admin/write/?id=801`);
          await page.locator('[data-write-step="info"]').waitFor();
          await page.locator('[data-field="ev_location"]').fill('가짜 시험 바뀐 장소 5층');
          await page.locator('[data-post-actions] [data-action="draft"]').click();
          const msg = await err(page);
          const afterFirst = brief(t);
          const unchanged = JSON.stringify(t) === before;
          const storedKeys = await kept(page);
          await page.screenshot({ path: path.join(OUT, `fail-${label.replace(/[^가-힣a-z0-9]+/gi, '_')}-360.png`), fullPage: true });
          let retry = null;
          if (how === 'commit-abort') {
            await page.locator('[data-post-actions] [data-action="draft"]').click();
            await page.waitForTimeout(1200);
            retry = { error: await err(page), after: brief(t) };
          }
          await page.reload();
          await page.waitForTimeout(2500);
          const resume = await page.locator('text=/이 기기 글로 이어 하기|이 기기에 남은 글/').count();
          const r = { label, msg, unchanged, afterFirst, storedKeys, retry, resumeOnReload: resume, writes: writes(log), errors: page.errors };
          await page.context().close();
          return r;
        }),
      );
    }
  } finally {
    await browser.close();
    server.kill();
  }
  await writeFile(path.join(OUT, 'admin.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 1).slice(0, 12000));
}

await main();
