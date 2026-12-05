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
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { CENTERS, MANAGER, OWNER, ROOT, api, checkScreen, fakeSession, mock, startPreview, supabaseRef } from './mock.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const PORT = Number(process.env.ADMIN_MOCK_PORT ?? 4405);
const BASE = `http://127.0.0.1:${PORT}`;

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
  const server = await startPreview(PORT);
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
      const log = await mock(page, ref, { admin: MANAGER, counts: { inquiries: 3 } });
      await page.goto(`${BASE}/admin/`);
      await page.getByText('3건').waitFor();
      assert.equal(await page.getByText('새 수강신청').count(), 0, '수강신청 건수가 남아 있습니다');
      const head = log.filter((l) => l.method === 'HEAD');
      assert.ok(head.find((l) => l.table === 'inquiries' && l.search.includes('center_id=eq.songdo')), '예약 건수 조회에 송도 필터가 없습니다');
      assert.deepEqual(
        await page.locator('.adm-nav a').allTextContents(),
        ['대시보드', '예약함', '공지사항', '센터 이야기', '설명회', '합격 실적', '센터 정보'],
        '센터 관리자 메뉴',
      );
      assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '센터 관리자에게 센터 선택이 보입니다');
      assert.equal(await page.locator('.adm-nav a[href="/admin/accounts/"]').count(), 0, '센터 관리자 메뉴에 관리자 계정이 있습니다');
      await page.screenshot({ path: path.join(OUT, 'dashboard-manager-390.png'), fullPage: true });
      await checkScreen(page, '대시보드', 390);
    });

    // 재작업 3차: 360px 에서 긴 이름·센터 이름이 사용자 칸을 둘째 줄로 밀어 헤더가 113px 이 되던 문제(docs/03 헤더 60px).
    const HEADER_ACCOUNTS = [
      ['통합 관리자', OWNER],
      ['센터 관리자 짧은 이름', { ...MANAGER, name: '김민', center_id: 'gimpo' }],
      ['센터 관리자 긴 이름', { ...MANAGER, name: '시흥배곧센터 운영실 담당자', center_id: 'baegot' }],
    ];
    for (const width of [360, 1440]) {
      await scenario(`관리자 헤더 ${width}px: 긴 이름에서도 높이 60px 이하 · 로그아웃 44px · 전체 이름은 title 로`, async () => {
        for (const [label, admin] of HEADER_ACCOUNTS) {
          const page = await newPage(width);
          await mock(page, ref, { admin });
          await page.goto(`${BASE}/admin/`);
          const user = page.locator('[data-admin-user]:not([hidden])');
          await user.waitFor();
          const m = await page.evaluate(() => {
            const top = document.querySelector('.adm-top');
            const logout = document.querySelector('[data-admin-logout]').getBoundingClientRect();
            return {
              height: top.getBoundingClientRect().height - parseFloat(getComputedStyle(top).borderBottomWidth),
              logout: [logout.width, logout.height],
              docWidth: document.documentElement.scrollWidth,
            };
          });
          const where = admin.role === 'owner' ? '통합 관리자' : `${CENTERS.find((c) => c.id === admin.center_id).name} 관리자`;
          assert.ok(m.height <= 60, `${label} ${width}px: 헤더 높이 ${m.height}px(60px 이하여야 함, docs/03)`);
          assert.ok(m.logout[0] >= 44 && m.logout[1] >= 44, `${label} ${width}px: 로그아웃 ${m.logout.join('x')}px(44px 이상)`);
          assert.ok(m.docWidth <= width, `${label} ${width}px: 가로 스크롤(${m.docWidth}px)`);
          assert.equal(await user.getAttribute('title'), `${admin.name} · ${where}`, `${label}: 전체 이름 title`);
          assert.equal((await user.textContent()).replace(/\s+/g, ' ').trim(), `${admin.name} · ${where}`, `${label}: 이름 글자(스크린리더)`);
          await page.screenshot({ path: path.join(OUT, `header-${admin.role}-${admin.name.length}-${width}.png`), clip: { x: 0, y: 0, width, height: 160 } });
          await checkScreen(page, `헤더 ${label} ${width}`, width);
          await page.context().close();
        }
      });
    }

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
      await page.unroute(api('rest'));
      await page.route(api('rest'), (route) => route.fulfill({ json: [] }));
      await page.goto(`${BASE}/admin/`);
      await page.getByText('권한이 없습니다').waitFor();
    });

    await scenario('통합 관리자: 통합 공지 임시저장 → center_id = null, status = draft', async () => {
      const page = await newPage();
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
      await page.goto(`${BASE}/admin/notices/`);
      await page.locator('[data-admin-scope]').waitFor({ state: 'visible' });
      assert.deepEqual(
        await page.locator('.adm-nav a').allTextContents(),
        ['대시보드', '예약함', '공지사항', '센터 이야기', '입시정보', '설명회', '합격 실적', '센터 정보', '관리자 계정'],
      );
      await page.getByText('조건에 맞는 공지사항 글이 없습니다.').waitFor();
      const list = log.find((l) => l.method === 'GET' && l.table === 'posts');
      assert.ok(list.search.includes('type=eq.notice'));
      await page.getByRole('link', { name: '새 공지사항' }).click();
      await page.getByLabel('센터', { exact: true }).waitFor();
      assert.equal(await page.getByLabel('센터', { exact: true }).inputValue(), '');
      await page.getByLabel('제목').fill('가짜 응답 시험 공지');
      await page.getByLabel('본문', { exact: true }).fill('본문');
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.').waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'posts');
      assert.equal(post.body.center_id, null);
      assert.equal(post.body.type, 'notice');
      assert.equal(post.body.status, 'draft');
      assert.equal(post.body.title, '가짜 응답 시험 공지');
      await page.waitForURL(/#edit-501$/);
      await page.getByRole('button', { name: '발행', exact: true }).waitFor();
    });

    for (const width of [390, 1440]) {
      await scenario(`센터 관리자 글쓰기 ${width}px: 자기 센터 고정 · 분류 필수 · 내신 우수자 동의 확인 · 미리보기(스크립트는 글자) · 이미지 올리기 · 발행`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        await page.goto(`${BASE}/admin/stories/#new`);
        await page.getByLabel('제목').waitFor();
        assert.equal(await page.getByLabel('센터', { exact: true }).count(), 0, '센터 관리자에게 센터 선택이 보입니다');
        await page.getByLabel('제목').fill('[가짜] 내신 우수자 글');
        await page.getByLabel('본문', { exact: true }).fill('## 소제목\n<script>window.__xss=1</script> **굵게**');
        await page.getByRole('button', { name: '발행', exact: true }).click();
        await page.getByText('분류를 고르세요.').waitFor();
        await page.getByLabel('분류').selectOption('내신 우수자');
        await page.getByRole('button', { name: '발행', exact: true }).click();
        await page.getByText('발행하려면 확인이 필요합니다').waitFor();
        assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0, '동의 확인 없이 저장 요청이 갔습니다');

        // 미리보기: 방문자 글 페이지(iframe)가 같은 규칙으로 그린다. 스크립트는 글자로 보인다.
        await page.getByRole('button', { name: '미리보기' }).click();
        const preview = page.frameLocator('[data-preview-frame]').locator('.post-body').first();
        await preview.locator('h2', { hasText: '소제목' }).waitFor();
        assert.match(await preview.textContent(), /<script>window\.__xss=1<\/script>/);
        assert.equal(await preview.locator('script').count(), 0);
        assert.equal(await preview.locator('strong').textContent(), '굵게');
        assert.equal(await page.evaluate(() => window.__xss), undefined);
        await page.getByRole('button', { name: '닫기' }).click();

        // 1×1 PNG 를 올리면 브라우저에서 WebP 로 바꿔 {센터}/posts/ 에 올린다(가로챈 Storage).
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
        await page.getByLabel('사진 고르기(여러 장)').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
        await page.getByLabel('1번 사진 설명').fill('[가짜] 설명');
        const upload = log.find((l) => l.table === 'storage' && l.method === 'POST');
        assert.match(upload.search, /\/object\/media\/songdo\/posts\/\d{4}\/.+\.(webp|jpg)$/);
        await page.getByRole('button', { name: '본문에 넣기' }).click();
        assert.match(await page.getByLabel('본문', { exact: true }).inputValue(), /^\[이미지 1\]$/m);

        await page.getByLabel('본인·학부모 동의를 받았습니다.').check();
        await page.screenshot({ path: path.join(OUT, `post-editor-manager-${width}.png`), fullPage: true });
        await checkScreen(page, `글쓰기 ${width}`, width);
        await page.getByRole('button', { name: '발행', exact: true }).click();
        await page.getByText('발행했습니다.', { exact: false }).waitFor();
        const post = log.find((l) => l.method === 'POST' && l.table === 'posts');
        assert.equal(post.body.center_id, 'songdo');
        assert.equal(post.body.type, 'story');
        assert.equal(post.body.category, '내신 우수자');
        assert.equal(post.body.status, 'published');
        assert.equal(post.body.consent_confirmed, true);
        assert.equal(post.body.images.length, 1);
        assert.equal(post.body.images[0].alt, '[가짜] 설명');
        assert.ok(post.body.images[0].width > 0);
        assert.equal('published_at' in post.body, false, '발행 시각은 DB 트리거가 넣는다');
      });
    }

    await scenario('글 목록: 분류·상태 거르기, 발행 취소·삭제(확인창)', async () => {
      const page = await newPage();
      const rows = [
        {
          id: 7,
          type: 'story',
          center_id: 'songdo',
          category: '행사',
          title: '발행된 글',
          status: 'published',
          pinned: false,
          published_at: '2026-11-20T00:00:00Z',
          updated_at: '2026-11-21T00:00:00Z',
          body: '본문',
          images: [],
          attachments: [],
          cover_url: null,
          consent_confirmed: false,
        },
      ];
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: rows } });
      await page.goto(`${BASE}/admin/stories/`);
      await page.getByText('발행된 글').waitFor();
      const first = log.find((l) => l.method === 'GET' && l.table === 'posts');
      assert.ok(first.search.includes('center_id=eq.songdo') && first.search.includes('type=eq.story'));
      await page.getByLabel('분류').selectOption('행사');
      await page.getByLabel('상태').selectOption('draft');
      await page.waitForFunction(() => document.querySelector('.adm-count')?.textContent !== '불러오는 중…');
      const last = log.filter((l) => l.method === 'GET' && l.table === 'posts').pop();
      assert.ok(last.search.includes('category=eq.행사') && last.search.includes('status=eq.draft'), last.search);
      await page.screenshot({ path: path.join(OUT, 'posts-list-manager-390.png'), fullPage: true });

      await page.goto(`${BASE}/admin/stories/#edit-7`);
      await page.getByRole('button', { name: '발행 취소' }).click();
      await page.getByText('발행을 취소했습니다.').waitFor();
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
      assert.equal(patch.body.status, 'draft');
      assert.ok(patch.search.includes('id=eq.7'));
      await page.getByRole('button', { name: '삭제' }).click();
      await page.getByText('삭제했습니다.').waitFor();
      assert.ok(log.find((l) => l.method === 'DELETE' && l.table === 'posts' && l.search.includes('id=eq.7')));
    });

    await scenario('입시정보는 통합 관리자만', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER });
      await page.goto(`${BASE}/admin/admission/`);
      await page.getByText('통합 관리자만 쓸 수 있는 화면입니다').waitFor();

      const owner = await newPage();
      const log = await mock(owner, ref, { admin: OWNER, tables: { posts: [] } });
      await owner.goto(`${BASE}/admin/admission/#new`);
      await owner.getByLabel('제목').waitFor();
      assert.equal(await owner.getByLabel('센터', { exact: true }).count(), 0, '입시정보에는 센터 선택이 없다(항상 통합)');
      await owner.getByLabel('제목').fill('[가짜] 입시정보');
      await owner.getByLabel('분류').selectOption('과학고');
      await owner.getByRole('button', { name: '발행', exact: true }).click();
      await owner.getByText('발행했습니다.', { exact: false }).waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'posts');
      assert.equal(post.body.center_id, null);
      assert.equal(post.body.type, 'admission');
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

    for (const width of [390, 1440]) {
      await scenario(`설명회 관리 ${width}px: 센터 관리자는 자기 센터 목록 · 필수 칸 검사 · 새 설명회 저장(한국 시간) · 숨기기`, async () => {
        const page = await newPage(width);
        const events = [
          { id: 'ev-1', center_id: 'songdo', title: '[가짜] 겨울 설명회', event_at: '2099-01-10T05:00:00Z', location: '[가짜] 3층 강의실', capacity: 30, body: null, is_visible: true },
          { id: 'ev-2', center_id: 'songdo', title: '[가짜] 지난 설명회', event_at: '2020-01-10T05:00:00Z', location: null, capacity: null, body: null, is_visible: false },
        ];
        const log = await mock(page, ref, { admin: MANAGER, tables: { events } });
        await page.goto(`${BASE}/admin/events/`);
        await page.getByText('[가짜] 겨울 설명회').waitFor();
        const list = log.find((l) => l.method === 'GET' && l.table === 'events');
        assert.ok(list.search.includes('center_id=eq.songdo'), '설명회 목록에 송도 필터가 없습니다');
        assert.ok(list.search.includes('order=event_at.desc'), '설명회 목록이 최신 일시순이 아닙니다');
        assert.equal(await page.locator('.adm-count').textContent(), '2건');
        const first = page.locator('.adm-card').first();
        assert.match(await first.textContent(), /정원 30명/);
        assert.match(await first.textContent(), /\[가짜\] 3층 강의실/);
        const second = page.locator('.adm-card').nth(1);
        assert.deepEqual(await second.locator('.adm-badge').allTextContents(), ['지난 설명회', '숨김']);
        assert.equal(await second.getByRole('button', { name: '보이기' }).count(), 1);
        await page.screenshot({ path: path.join(OUT, `events-list-${width}.png`), fullPage: true });
        await checkScreen(page, `설명회 목록 ${width}`, width);

        await page.getByRole('button', { name: '새 설명회' }).click();
        const dialog = page.locator('dialog[open]');
        await dialog.getByLabel('제목').waitFor();
        assert.equal(await dialog.getByLabel('센터', { exact: true }).count(), 0, '센터 관리자에게 센터 선택이 보입니다');
        await dialog.getByRole('button', { name: '저장' }).click();
        await dialog.getByText('필수 칸을 채우세요: 제목, 일시').waitFor();
        assert.equal(log.filter((l) => l.method === 'POST').length, 0, '필수 칸 없이 저장 요청이 갔습니다');
        await dialog.getByLabel('제목').fill('[가짜] 새 설명회');
        await dialog.getByLabel('일시').fill('2099-03-02T14:30');
        await dialog.getByLabel('정원(명)').fill('25');
        assert.equal(await dialog.getByLabel('방문자 화면에 보이기').isChecked(), true, '새 설명회는 기본으로 보이기');
        await checkScreen(page, `설명회 편집 ${width}`, width);
        await dialog.getByRole('button', { name: '저장' }).click();
        await page.getByText('저장했습니다.').waitFor();
        const post = log.find((l) => l.method === 'POST' && l.table === 'events');
        assert.deepEqual(post.body, {
          center_id: 'songdo',
          title: '[가짜] 새 설명회',
          event_at: '2099-03-02T05:30:00.000Z',
          location: null,
          capacity: 25,
          body: null,
          is_visible: true,
        });

        await page.locator('.adm-card').first().getByRole('button', { name: '숨기기' }).click();
        await page.getByText('숨겼습니다.', { exact: false }).waitFor();
        const patch = log.find((l) => l.method === 'PATCH' && l.table === 'events');
        assert.deepEqual(patch.body, { is_visible: false });
        assert.ok(patch.search.includes('id=eq.ev-1'));
      });
    }

    await scenario('설명회 관리(통합 관리자): 전체 범위 목록에 센터 표시 · 통합 설명회 저장 → center_id = null', async () => {
      const page = await newPage();
      const events = [{ id: 'ev-9', center_id: null, title: '[가짜] 통합 설명회', event_at: '2099-02-01T05:00:00Z', location: null, capacity: null, body: null, is_visible: true }];
      const log = await mock(page, ref, { admin: OWNER, tables: { events } });
      await page.goto(`${BASE}/admin/events/`);
      await page.getByText('[가짜] 통합 설명회').waitFor();
      const list = log.find((l) => l.method === 'GET' && l.table === 'events');
      assert.ok(!list.search.includes('center_id='), '통합 범위에서 센터를 거르면 안 됩니다');
      assert.deepEqual(await page.locator('.adm-card').first().locator('.adm-badge').allTextContents(), ['통합', '통합 설명회']);
      await page.getByRole('button', { name: '새 설명회' }).click();
      const dialog = page.locator('dialog[open]');
      assert.equal(await dialog.getByLabel('센터', { exact: true }).inputValue(), '', '기본은 통합');
      await dialog.getByLabel('제목').fill('[가짜] 5개 센터 공통 설명회');
      await dialog.getByLabel('일시').fill('2099-04-01T10:00');
      await dialog.getByRole('button', { name: '저장' }).click();
      await page.getByText('저장했습니다.').waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'events');
      assert.equal(post.body.center_id, null);
      assert.equal(post.body.event_at, '2099-04-01T01:00:00.000Z');
    });

    for (const width of [390, 1440]) {
      await scenario(`합격 실적 관리 ${width}px: 본사 실적 금지 안내 · 자기 센터 목록 · 1명 이상 검사 · 저장 · 삭제(확인창)`, async () => {
        const page = await newPage(width);
        const rows = [
          { id: 'res-1', center_id: 'songdo', year: 2026, category: '과학고', school: '[가짜] 경기과학고', count: 5, is_visible: true, created_at: '2026-11-01T00:00:00Z' },
          { id: 'res-2', center_id: 'songdo', year: 2025, category: '영재학교', school: null, count: 2, is_visible: false, created_at: '2026-11-01T00:00:00Z' },
        ];
        const log = await mock(page, ref, { admin: MANAGER, tables: { results: rows } });
        await page.goto(`${BASE}/admin/results/`);
        await page.getByText('2026 · 과학고').waitFor();
        assert.match(await page.locator('.adm-intro').textContent(), /본사 실적 입력 금지/);
        const list = log.find((l) => l.method === 'GET' && l.table === 'results');
        assert.ok(list.search.includes('center_id=eq.songdo'), '실적 목록에 송도 필터가 없습니다');
        assert.ok(list.search.includes('order=year.desc.nullslast,category.asc.nullslast,created_at.desc.nullslast'), `실적 목록 정렬: ${list.search}`);
        assert.deepEqual(await page.locator('.adm-card').first().locator('.adm-badge').allTextContents(), ['5명']);
        assert.match(await page.locator('.adm-card').first().textContent(), /\[가짜\] 경기과학고/);
        assert.deepEqual(await page.locator('.adm-card').nth(1).locator('.adm-badge').allTextContents(), ['2명', '숨김']);
        await page.screenshot({ path: path.join(OUT, `results-list-${width}.png`), fullPage: true });
        await checkScreen(page, `합격 실적 목록 ${width}`, width);

        await page.getByRole('button', { name: '새 합격 실적' }).click();
        const dialog = page.locator('dialog[open]');
        await dialog.getByLabel('연도').fill('2026');
        await dialog.getByLabel('카테고리').fill('과학고');
        await dialog.getByLabel('인원(명)').fill('0');
        await dialog.getByRole('button', { name: '저장' }).click();
        await dialog.getByText('인원(명): 1 이상이어야 합니다.').waitFor();
        assert.equal(log.filter((l) => l.method === 'POST').length, 0, '0명으로 저장 요청이 갔습니다');
        await dialog.getByLabel('인원(명)').fill('3');
        await dialog.getByRole('button', { name: '저장' }).click();
        await page.getByText('저장했습니다.').waitFor();
        const post = log.find((l) => l.method === 'POST' && l.table === 'results');
        assert.deepEqual(post.body, { center_id: 'songdo', year: 2026, category: '과학고', school: null, count: 3, is_visible: true });

        await page.locator('.adm-card').first().getByRole('button', { name: '수정' }).click();
        await page.locator('dialog[open]').getByRole('button', { name: '삭제' }).click();
        await page.getByText('삭제했습니다.').waitFor();
        assert.ok(log.find((l) => l.method === 'DELETE' && l.table === 'results' && l.search.includes('id=eq.res-1')), '삭제 요청이 없습니다');
      });
    }

    await scenario('합격 실적 관리(통합 관리자): 센터를 고르지 않으면 저장하지 않음', async () => {
      const page = await newPage();
      const log = await mock(page, ref, { admin: OWNER, tables: { results: [] } });
      await page.goto(`${BASE}/admin/results/`);
      await page.getByText('입력된 합격 실적이 없습니다.').waitFor();
      await page.getByRole('button', { name: '새 합격 실적' }).click();
      const dialog = page.locator('dialog[open]');
      await dialog.getByLabel('연도').fill('2026');
      await dialog.getByLabel('카테고리').fill('영재학교');
      await dialog.getByLabel('인원(명)').fill('1');
      await dialog.getByRole('button', { name: '저장' }).click();
      await dialog.getByText('센터를 고르세요.').waitFor();
      assert.equal(log.filter((l) => l.method === 'POST').length, 0, '센터 없이 저장 요청이 갔습니다(실적은 센터 소속만)');
      await dialog.getByLabel('센터', { exact: true }).selectOption('cheongna');
      await dialog.getByRole('button', { name: '저장' }).click();
      await page.getByText('저장했습니다.').waitFor();
      assert.equal(log.find((l) => l.method === 'POST' && l.table === 'results').body.center_id, 'cheongna');
    });

    await scenario('로그인: 빈 칸 안내 · 틀린 비밀번호 안내 · 관리자 아니면 로그아웃 · 성공하면 next 로(외부 주소는 /admin/)', async () => {
      /** 로그인 요청(token)에 답하는 가짜 Auth. password 가 맞으면 세션, 아니면 400. admins 조회는 adminRows 로 답한다. */
      const setup = async (page, { adminRows }) => {
        const log = await mock(page, ref, {});
        const auth = [];
        await page.unroute(api('auth'));
        await page.route(api('auth'), (route) => {
          const req = route.request();
          const url = new URL(req.url());
          auth.push({ path: url.pathname, grant: url.searchParams.get('grant_type'), body: req.postData() ? JSON.parse(req.postData()) : null });
          if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204, body: '' });
          const body = JSON.parse(req.postData() ?? '{}');
          if (body.password !== 'fake-password-123') {
            return route.fulfill({ status: 400, json: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' } });
          }
          return route.fulfill({ json: fakeSession(MANAGER) });
        });
        await page.unroute(api('rest'));
        await page.route(api('rest'), (route) => {
          const accept = route.request().headers()['accept'] ?? '';
          if (accept.includes('vnd.pgrst.object')) {
            return adminRows.length ? route.fulfill({ json: adminRows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116' } });
          }
          return route.fulfill({ json: adminRows });
        });
        return { log, auth };
      };

      for (const width of [360, 1440]) {
        const page = await newPage(width);
        const { auth } = await setup(page, { adminRows: [{ id: MANAGER.id }] });
        await page.goto(`${BASE}/admin/login/?next=${encodeURIComponent('/admin/inquiries/')}`);
        await page.getByRole('button', { name: '로그인', exact: true }).click();
        await page.getByText('이메일과 비밀번호를 입력하세요.').waitFor();
        assert.equal(auth.length, 0, '빈 칸인데 로그인 요청이 갔습니다');
        assert.equal(new URL(page.url()).search.includes('password'), false, '비밀번호가 주소에 실렸습니다(폼 기본 제출)');
        await page.getByLabel('이메일').first().fill('manager@example.test');
        await page.getByLabel('비밀번호', { exact: true }).fill('wrong-password');
        await page.getByRole('button', { name: '로그인', exact: true }).click();
        await page.getByText('이메일 또는 비밀번호가 맞지 않습니다.').waitFor();
        assert.equal(await page.getByRole('button', { name: '로그인', exact: true }).isEnabled(), true, '실패 뒤 다시 누를 수 있어야 함');
        assert.equal(await page.locator('[data-login-already]').isHidden(), true);
        await checkScreen(page, `로그인 실패 ${width}`, width);
        await page.getByLabel('비밀번호', { exact: true }).fill('fake-password-123');
        await page.getByRole('button', { name: '로그인', exact: true }).click();
        await page.waitForURL(`${BASE}/admin/inquiries/`);
        const tokenCalls = auth.filter((a) => a.grant === 'password');
        assert.equal(tokenCalls.length, 2);
        assert.equal(tokenCalls[1].body.email, 'manager@example.test');
      }

      // 다른 사이트 주소로 보내는 next 는 무시하고 /admin/ 으로
      const evil = await newPage();
      await setup(evil, { adminRows: [{ id: MANAGER.id }] });
      await evil.goto(`${BASE}/admin/login/?next=${encodeURIComponent('//evil.example/')}`);
      await evil.getByLabel('이메일').first().fill('manager@example.test');
      await evil.getByLabel('비밀번호', { exact: true }).fill('fake-password-123');
      await evil.getByRole('button', { name: '로그인', exact: true }).click();
      await evil.waitForURL(`${BASE}/admin/`);

      // 비밀번호는 맞지만 admins 에 없는 계정: 로그아웃하고 권한 없음 안내, 이동하지 않음
      const stranger = await newPage();
      const s = await setup(stranger, { adminRows: [] });
      await stranger.goto(`${BASE}/admin/login/`);
      await stranger.getByLabel('이메일').first().fill('someone@example.test');
      await stranger.getByLabel('비밀번호', { exact: true }).fill('fake-password-123');
      await stranger.getByRole('button', { name: '로그인', exact: true }).click();
      await stranger.getByText('권한이 없습니다. 관리자로 등록된 계정이 아닙니다.').waitFor();
      assert.ok(s.auth.some((a) => a.path.endsWith('/logout')), '관리자가 아닌 계정을 로그아웃하지 않았습니다');
      assert.equal(new URL(stranger.url()).pathname, '/admin/login/');
    });

    await scenario('로그인: 이미 로그인된 상태면 안내와 관리자 화면 링크', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER });
      await page.goto(`${BASE}/admin/login/`);
      await page.locator('[data-login-already]:not([hidden])').waitFor();
      assert.equal(await page.locator('[data-login-already] a').getAttribute('href'), '/admin/');
    });

    await scenario('비밀번호 재설정: 링크(세션) 없음 → 만료 안내, 폼 숨김', async () => {
      for (const width of [360, 1440]) {
        const page = await newPage(width);
        await mock(page, ref, {});
        await page.goto(`${BASE}/admin/reset/`);
        await page.locator('[data-newpw-invalid]:not([hidden])').waitFor();
        assert.equal(await page.locator('[data-newpw-form]').isHidden(), true);
        assert.equal(await page.getByRole('link', { name: '로그인 화면으로' }).getAttribute('href'), '/admin/login/');
        await page.screenshot({ path: path.join(OUT, `reset-invalid-${width}.png`), fullPage: true });
        await checkScreen(page, `재설정 만료 ${width}`, width);
      }
    });

    await scenario('비밀번호 재설정: 링크 세션 → 10자 미만·불일치 막기 → 새 비밀번호 저장 → 대시보드로', async () => {
      for (const width of [360, 1440]) {
        const page = await newPage(width);
        await mock(page, ref, { admin: MANAGER });
        const updates = [];
        page.on('request', (req) => {
          if (req.method() === 'PUT' && /\/auth\/v1\/user$/.test(new URL(req.url()).pathname)) updates.push(JSON.parse(req.postData() ?? '{}'));
        });
        await page.goto(`${BASE}/admin/reset/`);
        const form = page.locator('[data-newpw-form]:not([hidden])');
        await form.waitFor();
        assert.equal(await page.locator('[data-newpw-invalid]').isHidden(), true);
        await checkScreen(page, `재설정 폼 ${width}`, width);
        await page.getByLabel('새 비밀번호', { exact: true }).fill('short');
        await page.getByLabel('새 비밀번호 확인').fill('short');
        await page.getByRole('button', { name: '비밀번호 저장' }).click();
        await page.getByText('비밀번호는 10자 이상이어야 합니다.').waitFor();
        await page.getByLabel('새 비밀번호', { exact: true }).fill('fake-password-123');
        await page.getByLabel('새 비밀번호 확인').fill('fake-password-124');
        await page.getByRole('button', { name: '비밀번호 저장' }).click();
        await page.getByText('두 비밀번호가 같지 않습니다.').waitFor();
        assert.equal(updates.length, 0, '검사를 통과하지 않았는데 비밀번호 변경 요청이 갔습니다');
        await page.screenshot({ path: path.join(OUT, `reset-form-${width}.png`), fullPage: true });
        await page.getByLabel('새 비밀번호 확인').fill('fake-password-123');
        await page.getByRole('button', { name: '비밀번호 저장' }).click();
        await page.waitForURL(`${BASE}/admin/`);
        assert.equal(updates.length, 1);
        assert.equal(updates[0].password, 'fake-password-123');
      }
    });

    await scenario('비밀번호 재설정: 링크 오류(만료된 링크) → 세션이 있어도 만료 안내', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER });
      await page.goto(`${BASE}/admin/reset/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
      await page.locator('[data-newpw-invalid]:not([hidden])').waitFor();
      assert.equal(await page.locator('[data-newpw-form]').isHidden(), true);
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
