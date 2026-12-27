/**
 * 늦게 받는 스크립트(2026-12-27 관리자 첫 스크립트 나누기) — 조각이 늦거나 오지 않아도 화면이 비지 않고, 그 사이 누른 것이 허공에 가지 않는지.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 일부만: ONLY=늦은조각.
 * 글 만들기의 그림 읽기 조각은 text-pic.e2e.mjs, 자료로 만들기 → 글 만들기 조각은 make-from.e2e.mjs 가 본다.
 * 아래 "간격" 장면은 같은 사이트 채점(1227)의 작은 고침(붙은 상자 · 휴대폰 줄바꿈).
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock, supabaseOrigin } from './mock.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `late-${name}.png`), fullPage: true });
const SCRIPT = /\/_astro\/([\w-]+)\.[\w-]+\.js$/;
/** 그 이름의 조각을 붙들었다가 놓는다. 이름이 바뀌어 아무것도 못 붙들면 waitHeld 가 떨어진다 */
async function hold(page, name) {
  const held = [];
  let open = false;
  await page.route(new RegExp(`/_astro/${name}\\.[\\w-]+\\.js$`), (r) => (open ? r.continue() : void held.push(r)));
  return {
    waitHeld: async () => {
      for (let i = 0; i < 100 && !held.length; i++) await page.waitForTimeout(100);
      assert.ok(held.length, `${name} 조각을 따로 받지 않음`);
    },
    release: async () => {
      open = true;
      await Promise.all(held.splice(0).map((r) => r.continue()));
    },
  };
}
/** 기다렸다가 보이는지(시간 초과 대신 단언으로 떨어지게) */
const shows = (loc) =>
  loc.waitFor({ timeout: 12_000 }).then(
    () => true,
    () => false,
  );
const stateText = (page) => page.locator('[data-admin-state]').innerText();

export async function adminLateScenarios({ scenario, newPage, ref, base }) {
  const SCREENS = ['', 'review', 'write', 'make-from', 'inquiries', 'notices', 'stories', 'admission', 'events', 'results', 'center', 'tuition', 'accounts', 'logs'];
  await scenario('늦은조각 360px 로그인 없음: 14개 화면 모두 "로그인이 필요합니다"만 — 시작 절차 · 화면 코드 · 수파베이스를 받지 않는다 · 로그인 뒤 돌아올 주소', async () => {
    const page = await newPage(360);
    // 파일마다 한 번만 센다: PC 통신이 멈춰 stall-safe 가 쪽을 다시 열면 같은 파일을 또 청한다(이름이 같아도 다른 파일이면 따로 센다)
    const files = new Set();
    page.on('request', (r) => {
      const { pathname } = new URL(r.url());
      if (SCRIPT.test(pathname)) files.add(pathname);
      if (r.url().startsWith(supabaseOrigin())) files.add('서버');
    });
    for (const s of SCREENS) {
      files.clear();
      await page.goto(`${base}/admin/${s ? `${s}/` : ''}`, { waitUntil: 'networkidle' });
      assert.match(await stateText(page), /로그인이 필요합니다/, s);
      const next = new URL(await page.locator('[data-admin-state] a').getAttribute('href'), base).searchParams.get('next');
      assert.equal(next, `/admin/${s ? `${s}/` : ''}`);
      const got = [...files].map((p) => SCRIPT.exec(p)?.[1] ?? p);
      const heavy = got.filter((n) => ['boot', 'supabase', 'write', 'make-from', 'inbox', 'posts', 'review', 'results', '서버'].includes(n));
      assert.deepEqual(heavy, [], `/admin/${s} 로그인 전에 받은 것: ${got.join(' ')}`);
      assert.ok(got.length <= 8, `/admin/${s} 로그인 전 스크립트 ${got.length}개: ${got.join(' ')}`);
    }
  });

  await scenario('늦은조각 360px 화면 코드가 늦으면 "불러오는 중" · 그 사이 바꾼 센터로 한 번만 그린다', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: OWNER, tables: auditTables() });
    const late = await hold(page, 'inbox');
    await page.goto(`${base}/admin/inquiries/`);
    await late.waitHeld();
    const scope = page.locator('[data-admin-scope-select]');
    await scope.waitFor();
    assert.match(await stateText(page), /불러오는 중/);
    assert.equal(await page.locator('[data-admin-body]').isVisible(), false);
    await scope.selectOption('songdo');
    assert.match(await stateText(page), /불러오는 중/, '늦은 동안 센터를 바꾸자 빈 화면');
    const lists = () => log.filter((l) => l.method === 'GET' && l.table === 'inquiries');
    assert.equal(lists().length, 0);
    await late.release();
    await page.locator('[data-admin-body]').waitFor();
    await page.waitForLoadState('networkidle');
    const reads = lists();
    assert.ok(reads.length > 0, '목록을 읽지 않음');
    assert.ok(reads.every((l) => l.search.includes('songdo')), `바꾸기 전 센터로 읽음: ${reads.map((l) => l.search).join('\n')}`);
    await checkScreen(page, '늦은 예약함 360', 360);
  });

  for (const [what, name] of [['시작 절차', 'boot'], ['화면 코드', 'posts']]) {
    await scenario(`늦은조각 360px ${what}를 받지 못함: 빈 화면 · "불러오는 중"에 멈추지 않고 알림 + [다시 시도] → 열림`, async () => {
      const page = await newPage(360);
      await mock(page, ref, { admin: MANAGER, tables: auditTables() });
      let cut = 0;
      const url = new RegExp(`/_astro/${name}\\.[\\w-]+\\.js$`);
      await page.route(url, (r) => (cut++, r.abort()));
      await page.goto(`${base}/admin/notices/`);
      const again = page.locator('[data-admin-state]').getByRole('button', { name: '다시 시도' });
      assert.ok(await shows(again), `알림 없이 멈춤: ${await stateText(page)}`);
      assert.ok(cut > 0);
      assert.match(await stateText(page), /화면을 불러오지 못했습니다/);
      await checkScreen(page, `${what} 못 받음 360`, 360);
      await shot(page, `failed-${name}-360`);
      await page.unroute(url);
      await again.click();
      await page.locator('[data-admin-body] .adm-card').first().waitFor();
    });
  }

  await scenario('늦은조각 360px 화면 코드가 오기 전에 누른 [로그아웃]: 바로 로그아웃되고, 뒤늦게 온 화면이 그 위에 그려지지 않는다', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: auditTables() });
    const late = await hold(page, 'posts');
    await page.goto(`${base}/admin/notices/`, { waitUntil: 'commit' });
    await late.waitHeld();
    // 로그인 화면으로 넘어가는 것은 붙들어 두고 이 화면에서 본다
    await page.route('**/admin/login/', (r) => r.fulfill({ status: 204, body: '' }));
    const out = page.locator('[data-admin-logout]');
    assert.ok(await shows(out), '화면 코드가 오기 전에는 로그아웃할 수 없음');
    await out.click();
    await page.waitForFunction((k) => localStorage.getItem(k) === null, `sb-${ref}-auth-token`);
    await late.release();
    await page.waitForTimeout(600);
    assert.equal(await page.locator('[data-admin-body]').isVisible(), false, '로그아웃한 뒤에 화면이 그려짐');
    assert.equal(await page.locator('[data-admin-body] > *').count(), 0);
  });

  // ── 사이트 채점 1227 작은 고침 ──
  const gapAbove = (loc) =>
    loc.evaluate((el) => {
      let prev = el.previousElementSibling;
      while (prev && !prev.getBoundingClientRect().height) prev = prev.previousElementSibling;
      return Math.round(el.getBoundingClientRect().top - prev.getBoundingClientRect().bottom);
    });
  for (const width of [360, 1280]) {
    await scenario(`간격1227 ${width}px 확인 대기: 수정 요청 카드 아래 거르기 단추 · 자동 검사 아래 "돌려보낼 때 사유"가 붙지 않는다(24px 이상) · W-HUB 가 줄 끝에서 나뉘지 않음`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      t.post_edit_requests = [{
        post_id: 13, status: 'open', post_values: { title: '[가짜] 고친 공지 제목' }, event_values: null, base_updated_at: '2026-12-06T00:00:00Z',
        requested_by: MANAGER.id, requested_at: '2026-12-06T03:00:00Z', return_reason: null, reviewed_at: null, updated_at: '2026-12-06T03:00:00Z',
      }];
      await mock(page, ref, { admin: OWNER, tables: t });
      await page.goto(`${base}/admin/review/`);
      const chips = page.locator('[data-admin-body] .adm-section + .adm-chips').first();
      await chips.waitFor();
      await page.locator('[data-edit-item="13"]').waitFor();
      const gap = await gapAbove(chips);
      assert.ok(gap >= 24, `거르기 단추 위 간격 ${gap}px`);
      const split = await page.locator('[data-admin-body]').evaluate((root) => {
        const bad = [];
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode())
          for (const m of n.data.matchAll(/W-HUB/g)) {
            const r = document.createRange();
            r.setStart(n, m.index);
            r.setEnd(n, m.index + 5);
            if (new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1) bad.push(n.data.slice(0, 40));
          }
        return bad;
      });
      assert.deepEqual(split, []);
      await checkScreen(page, `확인 대기 간격 ${width}`, width);
      await shot(page, `review-gap-${width}`);
      await page.locator('[data-admin-body] [data-edit-item] a[href^="#edit-"]').first().click();
      const reason = page.locator('.adm-fieldset').filter({ hasText: '돌려보낼 때 사유' }).last();
      await reason.waitFor();
      const g2 = await gapAbove(reason);
      assert.ok(g2 >= 16, `"돌려보낼 때 사유" 위 간격 ${g2}px`);
      await shot(page, `edit-reason-${width}`);
    });
  }
  await scenario('간격1227 합격 실적 단추: 320 · 360 · 390 · 430 · 768 에서 "새 합격 실적 한 건 넣기"가 한 줄', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: auditTables() });
    await page.goto(`${base}/admin/results/`);
    const btn = page.locator('[data-results-new]');
    await btn.waitFor();
    for (const w of [320, 360, 390, 430, 768]) {
      await page.setViewportSize({ width: w, height: 844 });
      const lines = await btn.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
      });
      assert.equal(lines, 1, `${w}px 단추 글자 ${lines}줄`);
      if (w === 360) await shot(page, 'results-tools-360');
    }
  });
}
