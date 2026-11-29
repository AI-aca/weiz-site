/**
 * 관리자 화면 가짜 응답 시험(실제 DB 에 쓰지 않는다).
 * dist 를 미리보기 서버로 띄우고, Supabase 주소로 가는 요청(auth·rest·functions·storage)을 Playwright 가 가로채
 * 테스트 안의 가짜 응답을 돌려준다. 로그인 세션도 가짜 토큰을 localStorage 에 넣어 흉내 낸다.
 *
 * 실행: npm run build 후  node src/lib/admin/__tests__/admin-mock.e2e.mjs
 * 조건: .env 에 PUBLIC_SUPABASE_URL 이 있어야 한다(빌드에 들어간 주소의 세션 키 이름을 맞추기 위해).
 * 결과 캡처: reports/admin-mock/*.png
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const OUT = path.join(ROOT, 'reports', 'admin-mock');
const PORT = Number(process.env.ADMIN_MOCK_PORT ?? 4405);
const BASE = `http://127.0.0.1:${PORT}`;

async function supabaseRef() {
  const env = await readFile(path.join(ROOT, '.env'), 'utf8').catch(() => '');
  const url = /^PUBLIC_SUPABASE_URL=(.+)$/m.exec(env)?.[1]?.trim();
  if (!url) throw new Error('.env 에 PUBLIC_SUPABASE_URL 이 없습니다. 이 시험은 Supabase 주소가 들어간 빌드가 필요합니다.');
  return new URL(url).hostname.split('.')[0];
}

async function startPreview() {
  const child = spawn(
    process.execPath,
    [path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'preview', '--host', '127.0.0.1', '--port', String(PORT)],
    { cwd: ROOT, stdio: 'ignore', env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' } },
  );
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${BASE}/admin/login/`)).ok) return child;
    } catch {
      // 서버가 뜨는 중
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  child.kill();
  throw new Error('미리보기 서버가 뜨지 않았습니다.');
}

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

function fakeSession(user) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({ sub: user.id, exp, role: 'authenticated', email: user.email })}.sig`;
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'fake-refresh',
    user: { id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email, app_metadata: {}, user_metadata: {}, created_at: '2026-11-01T00:00:00Z' },
  };
}

const CENTERS = [
  { id: 'songdo', name: '송도센터', is_visible: true, sort_order: 1 },
  { id: 'cheongna', name: '청라센터', is_visible: true, sort_order: 2 },
  { id: 'baegot', name: '시흥배곧센터', is_visible: true, sort_order: 3 },
  { id: 'gimpo', name: '김포한강센터', is_visible: true, sort_order: 4 },
  { id: 'sanbon', name: '산본센터', is_visible: true, sort_order: 5 },
];

const MANAGER = { id: '00000000-0000-0000-0000-00000000000a', name: '테스트 실장', role: 'manager', center_id: 'songdo', email: 'manager@example.test' };
const OWNER = { id: '00000000-0000-0000-0000-00000000000b', name: '테스트 원장', role: 'owner', center_id: null, email: 'owner@example.test' };

const INQUIRIES = [
  {
    id: 'inq-1',
    center_id: 'songdo',
    kind: 'test',
    event_id: null,
    subject: 'math',
    method: 'visit',
    preferred_date: '2026-12-05',
    preferred_time: '평일 16:00–18:00',
    student_name: '<img src=x onerror=alert(1)>',
    school: '테스트중',
    grade: '중2',
    parent_phone: '010-1234-5678',
    message: '가짜 응답 시험용 문의',
    privacy_agreed: true,
    status: 'new',
    admin_memo: null,
    created_at: '2026-11-29T01:00:00Z',
    events: null,
  },
  {
    id: 'inq-2',
    center_id: 'songdo',
    kind: 'consult',
    event_id: null,
    subject: 'science',
    method: 'phone',
    preferred_date: null,
    preferred_time: null,
    student_name: '가짜학생',
    school: null,
    grade: '초6',
    parent_phone: '01098765432',
    message: null,
    privacy_agreed: true,
    status: 'contacted',
    admin_memo: '테스트 메모',
    created_at: '2026-11-28T01:00:00Z',
    events: null,
  },
];

/** 요청을 가로채 가짜 응답을 돌려주고, 보낸 요청을 기록한다. */
async function mock(page, ref, { admin, tables = {}, counts = {}, functions = {} }) {
  const log = [];
  if (admin) {
    const session = fakeSession(admin);
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [`sb-${ref}-auth-token`, JSON.stringify(session)]);
  }

  await page.route(/\.supabase\.co\/auth\/v1\//, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/user')) return route.fulfill({ json: fakeSession(admin).user });
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ json: fakeSession(admin) });
  });

  await page.route(/\.supabase\.co\/rest\/v1\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split('/').pop();
    const method = req.method();
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    log.push({ method, table, search: decodeURIComponent(url.search), body });

    if (method === 'HEAD') {
      const n = counts[table] ?? 0;
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-range': `*/${n}` }, body: '' });
    }
    if (method !== 'GET') return route.fulfill({ status: 204, body: '' });

    let rows;
    if (table === 'admins') rows = admin ? [{ id: admin.id, name: admin.name, role: admin.role, center_id: admin.center_id }] : [];
    else if (table === 'centers' && !tables.centers) rows = CENTERS;
    else rows = tables[table] ?? [];

    const idEq = url.searchParams.get('id')?.replace(/^eq\./, '');
    if (idEq && table !== 'admins') rows = rows.filter((r) => r.id === idEq);

    const accept = req.headers()['accept'] ?? '';
    if (accept.includes('vnd.pgrst.object')) {
      if (rows.length === 0) return route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' } });
      return route.fulfill({ json: rows[0] });
    }
    return route.fulfill({ json: rows, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` } });
  });

  await page.route(/\.supabase\.co\/functions\/v1\//, async (route) => {
    const req = route.request();
    const body = JSON.parse(req.postData() ?? '{}');
    log.push({ method: 'FN', table: 'invite-admin', search: '', body });
    const handler = functions[body.action];
    if (!handler) return route.fulfill({ status: 400, json: { error: 'unknown action' } });
    return route.fulfill({ json: handler(body) });
  });

  return log;
}

/** 로그인 후 화면도 verify 와 같은 기준(axe 위반 0, 가로 스크롤 없음, 터치 44px)으로 본다. */
async function checkScreen(page, label, width) {
  const axe = await new AxeBuilder({ page }).analyze();
  assert.deepEqual(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`), [], `${label}: axe 위반`);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(scrollWidth <= width, `${label}: 가로 스크롤(문서 폭 ${scrollWidth}px)`);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('a[href], button, select, summary')]
      .filter((el) => el.checkVisibility() && !el.closest('.adm-nav'))
      .map((el) => [el.textContent.trim().slice(0, 20), el.getBoundingClientRect()])
      .filter(([, r]) => r.width > 0 && (r.width < 43.5 || r.height < 43.5))
      .map(([t, r]) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
  assert.deepEqual(small, [], `${label}: 터치 영역 44px 미만`);
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range' };

const results = [];
async function scenario(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`✗ ${name}\n  ${err.stack ?? err}`);
  }
}

async function main() {
  const ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  const server = await startPreview();
  const browser = await chromium.launch();
  const newPage = async (width = 390) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR' });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`  [pageerror] ${e.message}`));
    page.on('dialog', (d) => d.accept());
    return page;
  };

  try {
    await scenario('센터 관리자 대시보드: 자기 센터 건수만 조회', async () => {
      const page = await newPage();
      const log = await mock(page, ref, { admin: MANAGER, counts: { inquiries: 3, course_applications: 1 } });
      await page.goto(`${BASE}/admin/`);
      await page.getByText('3건').waitFor();
      await page.getByText('1건').waitFor();
      const head = log.filter((l) => l.method === 'HEAD');
      assert.ok(head.find((l) => l.table === 'inquiries' && l.search.includes('center_id=eq.songdo')), '예약 건수 조회에 송도 필터가 없습니다');
      assert.ok(head.find((l) => l.table === 'course_applications' && l.search.includes('courses.center_id=eq.songdo')), '수강신청 건수에 송도 필터가 없습니다');
      assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '센터 관리자에게 센터 선택이 보입니다');
      assert.equal(await page.locator('.adm-nav a[href="/admin/accounts/"]').count(), 0, '센터 관리자 메뉴에 관리자 계정이 있습니다');
      await page.screenshot({ path: path.join(OUT, 'dashboard-manager-390.png'), fullPage: true });
      await checkScreen(page, '대시보드', 390);
    });

    for (const width of [360, 390]) {
      await scenario(`예약함 ${width}px: 목록 가림 → 상세 전화 → 상태 변경 → 메모 저장`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { inquiries: structuredClone(INQUIRIES) } });
        await page.goto(`${BASE}/admin/inquiries/`);
        await page.getByText('010-****-5678').waitFor();
        assert.equal(await page.getByText('010-1234-5678').count(), 0, '목록에 전체 연락처가 보입니다');
        assert.equal(await page.locator('.adm-list img').count(), 0, '입력값이 HTML 로 해석되었습니다(XSS)');
        const listReq = log.find((l) => l.table === 'inquiries' && l.method === 'GET');
        assert.ok(listReq.search.includes('center_id=eq.songdo'), '예약 목록에 송도 필터가 없습니다');
        assert.ok(listReq.search.includes('order=created_at.desc'), '예약 목록이 최신순이 아닙니다');
        await page.screenshot({ path: path.join(OUT, `inquiries-list-${width}.png`), fullPage: true });
        await checkScreen(page, `예약 목록 ${width}`, width);

        await page.locator('.adm-card--button').first().click();
        const call = page.locator('dialog a.adm-call');
        await call.waitFor();
        assert.equal(await call.getAttribute('href'), 'tel:01012345678');
        await page.screenshot({ path: path.join(OUT, `inquiries-detail-${width}.png`) });
        await checkScreen(page, `예약 상세 ${width}`, width);

        await page.locator('dialog .adm-chip', { hasText: '연락함' }).click();
        await page.locator('dialog .adm-chip[aria-pressed="true"]', { hasText: '연락함' }).waitFor();
        const patch = log.find((l) => l.method === 'PATCH' && l.table === 'inquiries');
        assert.ok(patch, '상태 변경 요청이 없습니다');
        assert.deepEqual(patch.body, { status: 'contacted' });
        assert.ok(patch.search.includes('id=eq.inq-1'));

        await page.locator('dialog textarea').fill('전화함, 다음 주 재연락');
        await page.locator('dialog button', { hasText: '메모 저장' }).click();
        await page.getByText('메모를 저장했습니다.').waitFor();
        const memo = log.filter((l) => l.method === 'PATCH' && l.table === 'inquiries').pop();
        assert.deepEqual(memo.body, { admin_memo: '전화함, 다음 주 재연락' });
        assert.equal(await page.locator('button', { hasText: 'CSV 내보내기' }).count(), 0, '센터 관리자에게 CSV 버튼이 보입니다');
      });
    }

    await scenario('예약함 빈 목록 안내', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER, tables: { inquiries: [] } });
      await page.goto(`${BASE}/admin/inquiries/`);
      await page.getByText('조건에 맞는 예약이 없습니다.').waitFor();
    });

    await scenario('센터 관리자는 관리자 계정 화면을 열 수 없음', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER });
      await page.goto(`${BASE}/admin/accounts/`);
      await page.getByText('통합 관리자만 쓸 수 있는 화면입니다').waitFor();
    });

    await scenario('admins 행이 없으면 권한 없음', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: { ...MANAGER, id: 'no-row' } });
      await page.unroute(/\.supabase\.co\/rest\/v1\//);
      await page.route(/\.supabase\.co\/rest\/v1\//, (route) => route.fulfill({ json: [] }));
      await page.goto(`${BASE}/admin/`);
      await page.getByText('권한이 없습니다').waitFor();
    });

    await scenario('통합 관리자: 통합 공지 작성 시 center_id = null', async () => {
      const page = await newPage();
      const log = await mock(page, ref, { admin: OWNER, tables: { notices: [] } });
      await page.goto(`${BASE}/admin/notices/`);
      await page.locator('[data-admin-scope]').waitFor({ state: 'visible' });
      await page.getByText('등록된 공지가 없습니다.').waitFor();
      await page.getByRole('button', { name: '새 공지' }).click();
      const dialog = page.locator('dialog');
      await dialog.getByLabel('센터').waitFor();
      assert.equal(await dialog.getByLabel('센터').inputValue(), '');
      await dialog.getByLabel('제목').fill('가짜 응답 시험 공지');
      await dialog.locator('textarea').fill('본문');
      await page.screenshot({ path: path.join(OUT, 'notice-new-owner-390.png') });
      await checkScreen(page, '공지 작성', 390);
      await dialog.getByRole('button', { name: '저장' }).click();
      await page.getByText('저장했습니다.').waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'notices');
      assert.ok(post, '공지 저장 요청이 없습니다');
      assert.equal(post.body.center_id, null);
      assert.equal(post.body.title, '가짜 응답 시험 공지');
      assert.equal(post.body.is_visible, true);
    });

    await scenario('센터 관리자: 공지 작성 시 자기 센터로 고정', async () => {
      const page = await newPage();
      const log = await mock(page, ref, { admin: MANAGER, tables: { notices: [] } });
      await page.goto(`${BASE}/admin/notices/`);
      await page.getByRole('button', { name: '새 공지' }).click();
      const dialog = page.locator('dialog');
      assert.equal(await dialog.getByLabel('센터').count(), 0, '센터 관리자에게 센터 선택이 보입니다');
      await dialog.getByLabel('제목').fill('송도 공지');
      await dialog.locator('textarea').fill('본문');
      await dialog.getByRole('button', { name: '저장' }).click();
      await page.getByText('저장했습니다.').waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'notices');
      assert.equal(post.body.center_id, 'songdo');
    });

    await scenario('후기 등록: 작성자 동의 체크 없으면 저장 안 됨', async () => {
      const page = await newPage();
      const log = await mock(page, ref, { admin: MANAGER, tables: { reviews: [] } });
      await page.goto(`${BASE}/admin/reviews/`);
      await page.getByRole('button', { name: '새 후기' }).click();
      const dialog = page.locator('dialog');
      await dialog.getByLabel('후기 본문').fill('시험용 본문');
      await dialog.getByRole('button', { name: '저장' }).click();
      await dialog.getByText('확인이 필요합니다').waitFor();
      assert.equal(log.filter((l) => l.method === 'POST').length, 0);
      await dialog.getByLabel('작성자 동의를 받았습니다.').check();
      await dialog.getByRole('button', { name: '저장' }).click();
      await page.getByText('저장했습니다.').waitFor();
      assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'reviews').length, 1);
    });

    await scenario('강좌 순서 바꾸기: 같은 과목 안에서 sort_order 재번호', async () => {
      const page = await newPage();
      const courses = [
        { id: 'c1', center_id: 'songdo', subject: 'math', title: '강좌 가', status: 'open', sort_order: 0, is_visible: true },
        { id: 'c2', center_id: 'songdo', subject: 'math', title: '강좌 나', status: 'closed', sort_order: 0, is_visible: true },
        { id: 'c3', center_id: 'songdo', subject: 'science', title: '강좌 다', status: 'open', sort_order: 0, is_visible: false },
      ];
      const log = await mock(page, ref, { admin: MANAGER, tables: { courses } });
      await page.goto(`${BASE}/admin/courses/`);
      await page.getByRole('button', { name: '강좌 나 위로' }).click();
      await page.getByText('순서를 바꿨습니다.').waitFor();
      const patches = log.filter((l) => l.method === 'PATCH' && l.table === 'courses');
      assert.deepEqual(
        patches.map((p) => [p.search.match(/id=eq\.(\w+)/)[1], p.body.sort_order]),
        [['c2', 10], ['c1', 20]],
      );
      assert.equal(await page.getByRole('button', { name: '강좌 다 위로' }).isDisabled(), true, '다른 과목과 순서가 섞입니다');
      await page.screenshot({ path: path.join(OUT, 'courses-manager-390.png'), fullPage: true });
      await checkScreen(page, '강좌 목록', 390);
    });

    await scenario('센터 정보: 센터 관리자는 자기 센터만 수정', async () => {
      const page = await newPage();
      const log = await mock(page, ref, {
        admin: MANAGER,
        tables: { centers: [{ ...CENTERS[0], address: null, phone: null, subjects: ['math', 'science'] }] },
      });
      await page.goto(`${BASE}/admin/center/`);
      await page.getByLabel('전화').fill('032-000-0000');
      assert.equal(await page.getByText('노출 (통합 관리자)').count(), 0);
      await page.getByRole('button', { name: '저장' }).click();
      await page.getByText('센터 정보를 저장했습니다.', { exact: false }).waitFor();
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'centers');
      assert.ok(patch.search.includes('id=eq.songdo'));
      assert.equal(patch.body.phone, '032-000-0000');
      assert.equal('is_visible' in patch.body, false);
    });

    await scenario('통합 관리자: 관리자 계정 목록·초대', async () => {
      const page = await newPage();
      const log = await mock(page, ref, {
        admin: OWNER,
        functions: {
          list: () => ({
            admins: [
              { ...OWNER, created_at: null, last_sign_in_at: '2026-11-29T00:00:00Z', invited_at: null, confirmed: true, disabled: false },
              { ...MANAGER, created_at: null, last_sign_in_at: null, invited_at: '2026-11-28T00:00:00Z', confirmed: false, disabled: false },
            ],
          }),
          invite: () => ({ admin: { id: 'new' } }),
        },
      });
      await page.goto(`${BASE}/admin/accounts/`);
      await page.getByText('manager@example.test').waitFor();
      await page.getByText('초대 수락 전').waitFor();
      await page.getByLabel('이메일').fill('new@example.test');
      await page.getByLabel('이름(화면 표시용)').fill('청라 실장');
      await page.getByLabel('소속 센터').first().selectOption('cheongna');
      await page.getByRole('button', { name: '초대 메일 보내기' }).click();
      await page.getByText('초대 메일을 보냈습니다.').waitFor();
      const invite = log.find((l) => l.method === 'FN' && l.body.action === 'invite');
      assert.equal(invite.body.email, 'new@example.test');
      assert.equal(invite.body.center_id, 'cheongna');
      assert.ok(invite.body.redirect_to.endsWith('/admin/reset/'));
      await page.screenshot({ path: path.join(OUT, 'accounts-owner-390.png'), fullPage: true });
      await checkScreen(page, '관리자 계정', 390);
    });
  } finally {
    await browser.close();
    server.kill();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n가짜 응답 시험: ${results.length - failed.length}/${results.length} 통과. 캡처: reports/admin-mock/`);
  if (failed.length) process.exit(1);
}

await main();
