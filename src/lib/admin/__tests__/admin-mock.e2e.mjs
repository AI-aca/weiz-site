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
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { trackPages } from '../../../../scripts/lib/close-pages.mjs';
import { stallSafe } from '../../../../scripts/lib/stall-safe.mjs'; // 멈춤 대비: 쪽 열기 시간 초과면 한 번만 다시
import { CENTERS, MANAGER, OWNER, ROOT, api, checkScreen, mock, startPreview, supabaseOrigin, supabaseRef } from './mock.mjs';
import { eventScenarios } from './event.e2e.mjs';
import { resultScenarios } from './results.e2e.mjs';
import { polishScenarios } from './polish.e2e.mjs';
import { inquiryDeleteScenarios } from './inquiry-delete.e2e.mjs';
import { inquiryHideScenarios } from './inquiry-hide.e2e.mjs';
import { inquiryFindScenarios, postFindScenarios } from './inquiry-find.e2e.mjs';
import { multiCenterScenarios } from './multi-center.e2e.mjs';
import { inquiryEditScenarios } from './inquiry-edit.e2e.mjs';
import { seatsExportScenarios } from './seats-export.e2e.mjs';
import { editRequestScenarios } from './edit-request.e2e.mjs';
import { adminFixScenarios } from './admin-fix.e2e.mjs';
import { confirmMask, waitMask } from './photo-mask.e2e.mjs';
import { adminFix2AccountScenarios, adminFix2ClosedScenarios, adminFix2DashScenarios, adminFix2InboxScenarios, adminFix2ResultScenarios } from './admin-fix2.e2e.mjs';
import { adminDayScenarios } from './admin-day.e2e.mjs';
import { adminFix3Scenarios } from './admin-fix3.e2e.mjs';
import { dayWalkScenarios } from './day-walk.e2e.mjs';
import { dayWalk2Scenarios } from './day-walk2.e2e.mjs';
import { firstDayScenarios } from './first-day.e2e.mjs';
import { iphoneScenarios } from './iphone.e2e.mjs';
import { adminLateScenarios } from './admin-late.e2e.mjs';
import { coverPlainScenarios } from './cover-plain.e2e.mjs';
import { tuitionScenarios } from './tuition.e2e.mjs';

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

/** 띄어쓰기 없는 100자(기타 글 최대) · 예전 글 200자 — 상세 칸 안에서 꺾여야 한다(채점 #136 고침 7) */
const LONG_OTHER = '가나다라마바사아자차'.repeat(10);
const LONG_LEGACY = 'ABCDEFGHIJ'.repeat(20);

/**
 * 관심 분야(원장님 결정 2026-12-14): 꼬리표 · 기타 글 · 과목 없는 상담 · 예전 "궁금한 점" 글(HTML 꼴 포함).
 * 방식은 상담만 · 희망 일시 · 관심 분야는 참석에 없음(채점 #136 고침 9). 새 글은 받지 않는 칸이 null(lib/booking toInquiryRow),
 * 예전학생은 진단 테스트인데 방식 값이 남은 예전 글(그대로 보임). 참석학생은 과목이 저장된 예전 설명회 참석(그대로 보임),
 * 과목없는참석은 과목을 받지 않는 새 설명회 참석(subject null — 과목 줄 없음, live-ui-audit U2).
 */
const INTEREST_ROWS = [
  { ...INQUIRIES[0], id: 'inq-i1', method: null, student_name: '관심학생', parent_phone: '01011112222', message: '관심 분야: 수학 교과, 과학 사고력 / 기타: <b>코딩</b> 대회', created_at: '2026-12-14T03:00:00Z' },
  { ...INQUIRIES[1], id: 'inq-i2', student_name: '상담학생', parent_phone: '01033334444', subject: null, message: '관심 분야: 고입 준비', status: 'new', created_at: '2026-12-14T02:00:00Z' },
  { ...INQUIRIES[0], id: 'inq-i3', student_name: '예전학생', parent_phone: '01055556666', message: '<img src=x onerror=alert(2)> 진도가 궁금합니다', created_at: '2026-12-13T02:00:00Z' },
  {
    ...INQUIRIES[0], id: 'inq-i4', kind: 'event', event_id: 'ev-1', method: null, preferred_date: null, preferred_time: null, message: null,
    student_name: '참석학생', parent_phone: '01077778888', created_at: '2026-12-13T01:00:00Z', events: { title: '[가짜] 학부모 간담회', event_at: '2099-05-01T05:00:00Z' },
  },
  { ...INQUIRIES[0], id: 'inq-i5', method: null, student_name: '긴글학생', parent_phone: '01012120000', message: `관심 분야: 수학 교과 / 기타: ${LONG_OTHER}`, created_at: '2026-12-12T01:00:00Z' },
  { ...INQUIRIES[0], id: 'inq-i6', method: null, student_name: '장문학생', parent_phone: '01034340000', message: LONG_LEGACY, created_at: '2026-12-11T01:00:00Z' },
  {
    ...INQUIRIES[0], id: 'inq-i7', kind: 'event', event_id: 'ev-1', subject: null, method: null, preferred_date: null, preferred_time: null, message: null,
    student_name: '과목없는참석', parent_phone: '01056560000', created_at: '2026-12-10T01:00:00Z', events: { title: '[가짜] 학부모 간담회', event_at: '2099-05-01T05:00:00Z' },
  },
];

/** 확인 흐름 시험용 공지 한 줄(센터 송도). 상태별 칸은 extra 로 덮는다. */
function reviewRow(id, status, extra = {}) {
  return {
    id, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 글', summary: null, body: '본문', cover_url: null, images: [], attachments: [],
    pinned: false, consent_confirmed: false, status, published_at: null, requested_at: null, reviewed_at: null, return_reason: null,
    created_at: '2026-11-30T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...extra,
  };
}

/**
 * 버튼 묶음 검사: 버튼 글자가 한 줄(꺾이지 않음) · 넘치지 않음 · 높이 52px 이상 · 화면 안 · 서로 겹치지 않음.
 * 글자 줄 수는 버튼 안 글자의 줄 상자(Range.getClientRects) 윗변이 몇 가지인지로 센다.
 */
async function checkButtonRow(page, selector, label, width) {
  const boxes = await page.locator(selector).evaluateAll((els) =>
    els
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const r = el.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
        return { t: el.textContent, x: r.x, y: r.y, w: r.width, hgt: r.height, lines, over: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 };
      }),
  );
  assert.ok(boxes.length > 0, `${label}: 버튼이 없습니다(${selector})`);
  for (const [i, b] of boxes.entries()) {
    assert.equal(b.lines, 1, `${label}: [${b.t}] 글자가 ${b.lines}줄로 꺾임`);
    assert.ok(!b.over, `${label}: [${b.t}] 글자가 버튼을 넘침`);
    assert.ok(b.hgt >= 51.5, `${label}: [${b.t}] 높이 ${b.hgt}px`);
    assert.ok(b.x >= 0 && b.x + b.w <= width + 0.5, `${label}: [${b.t}] 화면 밖`);
    for (const o of boxes.slice(i + 1)) {
      const apart = o.x >= b.x + b.w - 0.5 || b.x >= o.x + o.w - 0.5 || o.y >= b.y + b.hgt - 0.5 || b.y >= o.y + o.hgt - 0.5;
      assert.ok(apart, `${label}: [${b.t}] · [${o.t}] 겹침`);
    }
  }
  return boxes;
}

/**
 * 명단 요약 줄(posts.ts rosterLine)로 옮겨도 아래 고정 단추 줄에 가리지 않음(scroll-margin-bottom 160px).
 * 맨 위에서 줄로 옮긴 뒤(줄 아래 끝을 화면 아래에 맞춤) 줄 아래 끝 <= 고정 줄 위 끝 — 높이 844 · 640 둘 다.
 */
async function rosterClearOfBar(page, line, label) {
  const size = page.viewportSize();
  for (const height of [size.height, 640]) {
    await page.setViewportSize({ width: size.width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await line.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    const [a, b] = [await line.boundingBox(), await page.locator('[data-post-actions]').boundingBox()];
    assert.ok(a && b && a.y + a.height <= b.y + 0.5, `명단 요약 ${label}×${height}: 줄 ${a?.y}+${a?.height} · 고정 줄 ${b?.y}`);
  }
  await page.setViewportSize(size);
}

/** 조건이 참이 될 때까지 기다린다(가짜 응답 기록처럼 페이지 밖 값 — 최대 ms) */
async function expectSoon(fn, label, ms = 15_000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) assert.fail(`${label}: ${ms}ms 안에 되지 않음`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * 활동 로그 가짜 줄(Item 155): 최신순(시각 내림 · 번호 내림), 종류 · 센터 · 관리자가 섞임. 요약에 HTML 꼴 한 줄(글자로 보여야 함).
 * 개인정보는 DB 가 처음부터 적지 않으므로 가짜 줄에도 없다.
 */
function logRows(n) {
  const kinds = [
    ['post', 'post.update', 'posts', '<img src=x onerror=alert(1)> 공지 고침', { type: 'notice', fields: ['title'] }, null, OWNER],
    ['inquiry', 'inquiry.status_change', 'inquiries', '예약(진단 테스트) 상태 변경: 새 예약 → 연락함', { kind: 'test', from: 'new', to: 'contacted' }, 'songdo', MANAGER],
    ['result', 'result.bulk_import', 'result_entries', '합격 실적 12줄 붙여넣기(묶음 b1)', { count: 12, import_batch: 'b1' }, 'songdo', OWNER],
    ['account', 'account.disable', 'admins', '관리자 비활성화: [가짜] 청라 실장 (센터 관리자)', { role: 'manager' }, 'cheongna', OWNER],
    ['system', 'whub.ingest', 'whub_ingest_logs', 'W-HUB 내신 분석 받음 → 확인 대기 글 120번', { kind: 'exam_analysis', status: 'succeeded' }, 'songdo', null],
    ['ai', 'ai.write', 'ai_runs', 'AI 문장 만들기: 통과', { purpose: 'write', outcome: 'passed' }, 'songdo', MANAGER],
  ];
  return Array.from({ length: n }, (_, i) => {
    const [category, action, target_type, summary, meta, center_id, who] = kinds[i % kinds.length];
    const at = new Date(Date.parse('2026-12-17T05:00:00Z') - i * 7 * 60_000).toISOString().replace('Z', '+00:00');
    return {
      id: 5000 - i,
      created_at: at,
      actor_id: who?.id ?? null,
      actor_name: who?.name ?? '시스템(W-HUB)',
      actor_role: who?.role ?? 'system',
      center_id,
      category,
      action,
      target_type,
      target_id: String(100 + i),
      summary,
      meta,
    };
  });
}

/**
 * audit_logs 조회를 PostgREST 처럼 답한다(mock 보다 나중에 등록 — 먼저 맞음): eq.(category · target_type · actor_role · actor_id) · is.null(center_id) ·
 * or=(키셋) · limit · count=exact(content-range 의 총 건수). 받은 조회 조건(URLSearchParams)을 차례로 돌려준다.
 */
async function auditRoute(page, rows) {
  const reqs = [];
  await page.route(api('rest'), (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith('/audit_logs')) return route.fallback();
    const p = url.searchParams;
    reqs.push(p);
    let out = rows.filter((r) => {
      for (const col of ['category', 'target_type', 'actor_role', 'actor_id', 'center_id']) {
        const v = p.get(col);
        if (v === 'is.null' && r[col] !== null) return false;
        if (v?.startsWith('eq.') && String(r[col]) !== v.slice(3)) return false;
      }
      return true;
    });
    const total = out.length;
    const cursor = /^\(created_at\.lt\."([^"]+)",and\(created_at\.eq\."[^"]+",id\.lt\.(\d+)\)\)$/.exec(p.get('or') ?? '');
    if (cursor) out = out.filter((r) => r.created_at < cursor[1] || (r.created_at === cursor[1] && r.id < Number(cursor[2])));
    out = out.slice(0, Number(p.get('limit') ?? out.length));
    const range = out.length ? `0-${out.length - 1}/${total}` : `*/${total}`;
    return route.fulfill({ json: out, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': range } });
  });
  return reqs;
}

const results = [];
// PART=n/m: 장면을 차례대로 m 묶음으로 나눠 n 번째 묶음만 돈다(한 번에 10분 안 — 전체는 20분 남짓). ONLY 와 함께 쓸 수 있다
const PART = /^(\d+)\/(\d+)$/.exec(process.env.PART ?? '');
let scenarioIndex = 0;
/** 이 장면에서 연 창(끝나면 닫는다) — 닫지 않으면 400장면 남짓의 창이 끝까지 쌓여 GitHub 기계가 도중에 끊었다(종료 143, PR 388 채점) */
let pages;
async function scenario(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  if (PART && scenarioIndex++ % Number(PART[2]) !== Number(PART[1]) - 1) return;
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`✗ ${name}\n  ${err.stack ?? err}`);
  } finally {
    await pages.closeAll();
  }
}

async function main() {
  const ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  const server = await startPreview(PORT);
  // 직원 PC 꼴(한국어 날짜·시간 칸)로 찍는다
  const browser = stallSafe(await chromium.launch({ args: ['--lang=ko-KR'] }));
  pages = trackPages(browser);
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
        ['대시보드', '예약함', '공지사항', '센터 이야기', '설명회·간담회·행사', '합격 실적', '센터 정보', '교습비 안내'],
        '센터 관리자 메뉴',
      );
      assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '센터 관리자에게 센터 선택이 보입니다');
      assert.equal(await page.locator('.adm-nav a[href="/admin/accounts/"]').count(), 0, '센터 관리자 메뉴에 관리자 계정이 있습니다');
      assert.equal(await page.locator('.adm-nav a[href="/admin/logs/"]').count(), 0, '센터 관리자 메뉴에 활동 로그가 있습니다');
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
          const where = admin.role === 'owner' ? '총괄 관리자' : `${CENTERS.find((c) => c.id === admin.center_id).name} 관리자`;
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
        // 상태를 바꾸면 목록이 다시 그려진다 — 창을 닫으면 같은 줄의 새 카드로 초점(재작업 2)
        await page.keyboard.press('Escape');
        await page.locator('dialog[open]').waitFor({ state: 'detached' });
        await page.waitForFunction(() => document.activeElement?.getAttribute('data-row-id') === 'inq-1');
        assert.equal(await page.evaluate(() => document.activeElement.closest('.adm-list') !== null), true, '닫은 뒤 초점이 목록 카드가 아닙니다');
        assert.equal(await page.locator('button', { hasText: '엑셀용 파일 내려받기' }).count(), 0, '센터 관리자에게 엑셀용 파일 단추가 보입니다');
      });
    }

    for (const width of [360, 1280]) {
      await scenario(`예약함 ${width}px: 관심 분야 꼬리표 · 기타 글 · 과목 없는 상담 · 예전 글 그대로(이스케이프)`, async () => {
        const page = await newPage(width);
        await mock(page, ref, { admin: MANAGER, tables: { inquiries: structuredClone(INTEREST_ROWS) } });
        await page.goto(`${BASE}/admin/inquiries/`);
        await page.getByText('010-****-2222').waitFor();
        const card = (name) => page.locator('.adm-card--button', { hasText: name });
        const badges = await card('관심학생').locator('.adm-badge').allTextContents();
        assert.ok(['수학 교과', '과학 사고력', '기타'].every((t) => badges.includes(t)), badges.join());
        assert.equal(await page.locator('.adm-list img, .adm-list b').count(), 0, '입력값이 HTML 로 해석되었습니다(XSS)');
        // 상태 꼬리표(테두리)와 관심 분야 꼬리표(테두리 없는 옅은 바탕)는 모양이 다르다(고침 10)
        const look = (loc) => loc.evaluate((el) => { const s = getComputedStyle(el); return { border: s.borderTopColor, bg: s.backgroundColor }; });
        const status = await look(card('관심학생').locator('.adm-badge', { hasText: '새 예약' }));
        const pick = await look(card('관심학생').locator('.adm-badge', { hasText: '수학 교과' }));
        assert.equal(pick.border, 'rgba(0, 0, 0, 0)', '관심 분야 꼬리표는 테두리 없음');
        assert.notEqual(status.border, pick.border);
        assert.notEqual(status.bg, pick.bg, '상태 · 관심 분야 꼬리표 바탕이 같습니다');
        await page.screenshot({ path: path.join(OUT, `inquiries-interest-list-${width}.png`), fullPage: true });

        const detail = async (name) => {
          await card(name).click();
          const dl = page.locator('dialog .adm-dl');
          await dl.waitFor();
          const rows = await dl.evaluate((el) => {
            const out = {};
            for (const dt of el.querySelectorAll('dt')) out[dt.textContent] = dt.nextElementSibling?.textContent ?? '';
            return out;
          });
          return rows;
        };
        let rows = await detail('관심학생');
        assert.equal(rows['관심 분야'], '수학 교과과학 사고력기타: <b>코딩</b> 대회');
        assert.deepEqual(await page.locator('dialog .adm-dl .adm-badge').allTextContents(), ['수학 교과', '과학 사고력']);
        assert.equal(await page.locator('dialog b, dialog img').count(), 0);
        assert.equal(rows['과목'], '수학');
        assert.ok(!('문의 내용' in rows));
        assert.ok(!('방식' in rows), '진단 테스트에는 방식 줄 없음');
        assert.ok('희망 일시' in rows);
        await page.screenshot({ path: path.join(OUT, `inquiries-interest-detail-${width}.png`) });
        await page.keyboard.press('Escape');

        rows = await detail('상담학생');
        assert.ok(!('과목' in rows), '과목 없는 상담은 과목 줄을 뺀다');
        assert.equal(rows['방식'], '전화', '상담은 방식 줄');
        assert.equal(rows['관심 분야'], '고입 준비');
        assert.ok(!Object.values(rows).some((v) => /undefined|null/.test(v)), JSON.stringify(rows));
        await page.screenshot({ path: path.join(OUT, `inquiries-consult-nosubject-${width}.png`) });
        await page.keyboard.press('Escape');

        rows = await detail('예전학생');
        assert.equal(rows['문의 내용'], '<img src=x onerror=alert(2)> 진도가 궁금합니다', '예전 글은 글 그대로');
        assert.ok(!('관심 분야' in rows));
        assert.equal(rows['방식'], '방문', '받지 않는 칸도 값이 있는 예전 글은 그대로');
        assert.equal(await page.locator('dialog img').count(), 0);
        await page.screenshot({ path: path.join(OUT, `inquiries-legacy-${width}.png`) });
        await checkScreen(page, `예약 상세(예전 글) ${width}`, width);
        await page.keyboard.press('Escape');

        rows = await detail('참석학생');
        assert.ok(!['방식', '희망 일시', '관심 분야', '문의 내용'].some((k) => k in rows), `참석에 없는 칸 줄: ${Object.keys(rows).join()}`);
        assert.equal(rows['과목'], '수학', '과목이 저장된 예전 설명회 참석은 과목 줄 그대로');
        assert.ok(!Object.values(rows).some((v) => v === '—' || v === ''), `빈 줄: ${JSON.stringify(rows)}`);
        await page.keyboard.press('Escape');

        rows = await detail('과목없는참석');
        assert.ok(!['과목', '방식', '희망 일시', '관심 분야', '문의 내용'].some((k) => k in rows), `새 설명회 참석에 없는 칸 줄: ${Object.keys(rows).join()}`);
        assert.ok((rows['설명회·간담회·행사'] ?? '').startsWith('[가짜] 학부모 간담회'), '설명회·간담회·행사 줄(예약 종류 이름과 같게, 2026-12-18)');
        assert.ok(!Object.values(rows).some((v) => v === '—' || v === '' || /undefined|null/.test(v)), `빈 줄: ${JSON.stringify(rows)}`);
        await page.keyboard.press('Escape');

        // 띄어쓰기 없는 긴 글: 칸 안에서 꺾여 가로 넘침 0(고침 7)
        const overflow = () =>
          page.locator('dialog .adm-dl').evaluate((dl) => {
            const edge = dl.getBoundingClientRect().right + 0.5;
            return [...dl.querySelectorAll('dd, dd *')].filter((n) => n.getBoundingClientRect().right > edge || n.scrollWidth > n.clientWidth + 1).length
              + Math.max(0, dl.scrollWidth - dl.clientWidth);
          });
        rows = await detail('긴글학생');
        assert.equal(rows['관심 분야'], `수학 교과기타: ${LONG_OTHER}`);
        assert.equal(await overflow(), 0, '긴 기타 글이 상자 밖으로 나감');
        await page.screenshot({ path: path.join(OUT, `inquiries-long-other-${width}.png`) });
        await page.keyboard.press('Escape');
        rows = await detail('장문학생');
        assert.equal(rows['문의 내용'], LONG_LEGACY);
        assert.equal(await overflow(), 0, '긴 예전 글이 상자 밖으로 나감');
        await checkScreen(page, `예약 상세(긴 글) ${width}`, width);
      });
    }

    await scenario('예약함 빈 목록 안내', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER, tables: { inquiries: [] } });
      await page.goto(`${BASE}/admin/inquiries/`);
      // 빈 목록 두 가지(총괄 결정 D8): 아무것도 없음 / 거르기에 맞는 것 없음
      await page.getByText('아직 예약이 없습니다.').waitFor();
      await page.getByRole('button', { name: '완료 · 참석', exact: true }).click();
      await page.getByText('조건에 맞는 예약이 없습니다.').waitFor();
    });

    await scenario('센터 관리자는 관리자 계정 화면을 열 수 없음', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER });
      await page.goto(`${BASE}/admin/accounts/`);
      await page.getByText('총괄 관리자만 쓸 수 있는 화면입니다').waitFor();
    });

    // 활동 로그(Item 155, 원장님 승인 2026-12-17): 총괄 관리자만 — 센터 관리자는 메뉴 없음 · 주소로 와도 막힘 · 표를 읽지 않음
    for (const width of [360, 1280]) {
      await scenario(`센터 관리자는 활동 로그 화면을 열 수 없음 ${width}px: 메뉴 없음 · 주소 차단 · audit_logs 조회 없음`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { audit_logs: logRows(3) } });
        await page.goto(`${BASE}/admin/logs/`);
        await page.getByText('총괄 관리자만 쓸 수 있는 화면입니다').waitFor();
        assert.equal(await page.locator('.adm-nav a[href="/admin/logs/"]').count(), 0, '센터 관리자 메뉴에 활동 로그가 있습니다');
        assert.equal(await page.locator('[data-log-table]').count(), 0, '활동 로그 표가 그려졌습니다');
        assert.equal(log.filter((l) => l.table === 'audit_logs').length, 0, '센터 관리자 화면이 audit_logs 를 읽었습니다');
        await page.getByRole('link', { name: '대시보드로' }).waitFor();
        await checkScreen(page, `활동 로그 센터 관리자 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `logs-manager-blocked-${width}.png`), fullPage: true });
        await page.context().close();
      });
    }

    for (const width of [360, 1280, 1440]) {
      await scenario(`총괄 관리자 활동 로그 ${width}px: 최신순 30줄 · 건수 · 더 보기(키셋) · 거르기 · 상세 · 글자만(XSS)`, async () => {
        const page = await newPage(width);
        await mock(page, ref, { admin: OWNER });
        const rows = logRows(35);
        const reqs = await auditRoute(page, rows);
        await page.goto(`${BASE}/admin/logs/`);
        await page.locator('[data-log-count]').getByText('최근 7일 · 총 35건 (30건 표시)').waitFor();
        assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '머리글 센터 선택이 보입니다(화면의 센터 고르기 하나만)');
        assert.equal(await page.locator('[data-log-row]').count(), 30);
        const first = reqs[0];
        assert.ok(first.get('created_at')?.startsWith('gte.'), '기본 기간(최근 7일) 조건이 없습니다');
        assert.equal(first.get('order'), 'created_at.desc,id.desc');
        assert.equal(first.get('limit'), '30');
        assert.equal(first.get('select'), 'id,created_at,actor_id,actor_name,actor_role,center_id,category,action,target_type,target_id,summary,meta');
        assert.equal(await page.locator('[data-log-table] img').count(), 0, '요약이 HTML 로 해석되었습니다(XSS)');
        await page.getByText('<img src=x onerror=alert(1)> 공지 고침', { exact: false }).first().waitFor();
        // 더 보기: 마지막 줄의 시각 · 번호 다음부터
        await page.getByRole('button', { name: '더 보기' }).click();
        await page.locator('[data-log-count]').getByText('최근 7일 · 총 35건', { exact: true }).waitFor();
        assert.equal(await page.locator('[data-log-row]').count(), 35);
        assert.equal(await page.getByRole('button', { name: '더 보기' }).isHidden(), true);
        const last30 = rows[29];
        assert.equal(reqs[1].get('or'), `(created_at.lt."${last30.created_at}",and(created_at.eq."${last30.created_at}",id.lt.${last30.id}))`);
        // 상세: 상태 전이 · 예약 종류(이름 · 연락처 없음)
        const inq = page.locator('[data-log-action="inquiry.status_change"]').first();
        await inq.getByText('자세히').click();
        await inq.locator('dd').getByText('새 예약 → 연락함', { exact: true }).waitFor();
        await inq.getByText('진단 테스트', { exact: true }).waitFor();
        await checkScreen(page, `활동 로그 총괄 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `logs-owner-${width}.png`), fullPage: true });
        // 거르기: 종류 · 대상 · 센터(통합) · 관리자(시스템) · 기간 직접 선택
        await page.getByLabel('종류').selectOption('inquiry');
        await page.locator('[data-log-count]').getByText(/^최근 7일 · 총 \d+건/).waitFor();
        assert.equal(reqs.at(-1).get('category'), 'eq.inquiry');
        await page.getByLabel('대상').selectOption('inquiries');
        await page.getByLabel('센터', { exact: true }).selectOption('__common');
        await page.getByLabel('관리자', { exact: true }).selectOption('__system');
        await page.waitForFunction(() => document.querySelector('[data-log-count]')?.textContent !== '불러오는 중…');
        const q = reqs.at(-1);
        assert.deepEqual([q.get('category'), q.get('target_type'), q.get('center_id'), q.get('actor_role')], ['eq.inquiry', 'eq.inquiries', 'is.null', 'eq.system']);
        await page.getByText('조건에 맞는 활동 로그가 없습니다.').waitFor();
        await page.getByLabel('기간').selectOption('custom');
        await page.getByLabel('시작일').fill('2026-12-01');
        await page.getByLabel('종료일').fill('2026-12-03');
        await page.waitForFunction(() => document.querySelector('[data-log-count]')?.textContent !== '불러오는 중…');
        assert.deepEqual(reqs.at(-1).getAll('created_at'), ['gte.2026-11-30T15:00:00.000Z', 'lt.2026-12-03T15:00:00.000Z']);
        await page.getByLabel('시작일').fill('2026-12-05');
        await page.getByText('시작일이 종료일보다 늦습니다.').waitFor();
        if (width === 360) await page.screenshot({ path: path.join(OUT, 'logs-owner-filters-360.png'), fullPage: true });
        await checkScreen(page, `활동 로그 거르기 ${width}`, width);
        // 조건 지우기: 기본(최근 7일 · 전체)으로
        await page.getByRole('button', { name: '조건 지우기' }).click();
        await page.locator('[data-log-count]').getByText('최근 7일 · 총 35건 (30건 표시)').waitFor();
        assert.equal(await page.getByLabel('시작일').isHidden(), true);
        assert.equal(reqs.at(-1).get('category'), null);
        // 고치기 · 지우기 단추 없음(기록은 바꿀 수 없음)
        assert.equal(await page.locator('[data-log-table] button').count(), 0);
        await page.context().close();
      });
    }

    await scenario('총괄 관리자 활동 로그: 표 없음(적용 전) · 권한 오류 · 빈 목록 안내', async () => {
      for (const [reply, text] of [
        [{ status: 404, json: { code: 'PGRST205', message: "Could not find the table 'public.audit_logs' in the schema cache" } }, '활동 로그를 남기는 자리가 서버에 아직 없습니다(준비 중).'],
        [{ status: 403, json: { code: '42501', message: 'permission denied for table audit_logs' } }, '총괄 관리자만 볼 수 있는 화면입니다.'],
      ]) {
        const page = await newPage(390);
        await mock(page, ref, { admin: OWNER });
        await page.route(api('rest'), (route) => (new URL(route.request().url()).pathname.endsWith('/audit_logs') ? route.fulfill({ ...reply, headers: { 'access-control-allow-origin': '*' } }) : route.fallback()));
        await page.goto(`${BASE}/admin/logs/`);
        await page.getByText(text).waitFor();
        assert.equal(await page.getByText('Could not find', { exact: false }).count(), 0, '영어 원문이 보임');
        await page.context().close();
      }
      const page = await newPage(390);
      await mock(page, ref, { admin: OWNER });
      await auditRoute(page, []);
      await page.goto(`${BASE}/admin/logs/`);
      await page.getByText('조건에 맞는 활동 로그가 없습니다.').waitFor();
      await page.getByLabel('기간').selectOption('all');
      await page.getByText('아직 활동 로그가 없습니다.').waitFor();
      await page.context().close();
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
      await page.locator('[data-review-count]').waitFor();
      assert.deepEqual(
        (await page.locator('.adm-nav a').allTextContents()).map((t) => t.replace(/\d+건$/, '')),
        ['대시보드', '확인 대기', '예약함', '공지사항', '센터 이야기', '설명회·간담회·행사', '합격 실적', '입시정보', '센터 정보', '교습비 안내', '관리자 계정', '활동 로그'],
      );
      await page.getByText('아직 공지사항 글이 없습니다.').waitFor();
      const list = log.find((l) => l.method === 'GET' && l.table === 'posts');
      assert.ok(list.search.includes('type=eq.notice'));
      // 새 글은 글 만들기 화면(틀 고르기부터, write.e2e.mjs). 틀 없이 쓰는 글쓰기 화면은 #new 로 그대로 연다.
      assert.equal(await page.getByRole('link', { name: '새 공지사항' }).getAttribute('href'), '/admin/write/?from=notice');
      await page.goto(`${BASE}/admin/notices/#new`);
      await page.getByLabel('센터', { exact: true }).waitFor();
      assert.equal(await page.getByLabel('센터', { exact: true }).inputValue(), '');
      await page.getByLabel(/제목(?! 얹지)/).fill('가짜 응답 시험 공지');
      await page.getByLabel('본문', { exact: true }).fill('본문');
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.').waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'posts');
      assert.equal(post.body.center_id, null);
      assert.equal(post.body.type, 'notice');
      assert.equal(post.body.status, 'draft');
      assert.equal(post.body.title, '가짜 응답 시험 공지');
      await page.waitForURL(/#edit-501$/);
      await page.getByRole('button', { name: '공개', exact: true }).waitFor();
    });

    for (const width of [390, 1440]) {
      await scenario(`센터 관리자 글쓰기 ${width}px: 자기 센터 고정 · 분류 필수 · 내신 우수자 동의 확인 · 미리보기(스크립트는 글자) · 이미지 올리기 · 확인 요청`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        await page.goto(`${BASE}/admin/stories/#new`);
        await page.getByLabel(/제목(?! 얹지)/).waitFor();
        assert.equal(await page.getByLabel('센터', { exact: true }).count(), 0, '센터 관리자에게 센터 선택이 보입니다');
        await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 내신 우수자 글');
        await page.getByLabel('본문', { exact: true }).fill('## 소제목\n<script>window.__xss=1</script> **굵게**');
        assert.equal(await page.getByRole('button', { name: '공개', exact: true }).count(), 0, '운영실에게 공개 버튼이 보입니다');
        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.locator('[data-field-error]').getByText('분류를 고르세요.').waitFor();
        await page.getByLabel('분류').selectOption('내신 우수자');
        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.locator('[data-field-error]').getByText('확인 요청 전에 [본인·학부모 동의를 받았습니다]에 체크해 주세요.', { exact: true }).waitFor();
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

        // 1×1 PNG 를 고르면 가리기 화면(센터 이야기 글 — 계획서 Kc7Lq2Wx9Tn4Rb8 P3)을 거쳐 WebP 로 {센터}/posts/ 에 올린다(가로챈 Storage).
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
        await page.getByLabel('사진 고르기(여러 장)').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
        await waitMask(page);
        await confirmMask(page);
        await page.getByLabel('1번 사진 설명').fill('[가짜] 설명');
        const upload = log.find((l) => l.table === 'storage' && l.method === 'POST');
        assert.match(upload.search, /\/object\/media\/songdo\/posts\/\d{4}\/.+\.(webp|jpg)$/);
        await page.getByRole('button', { name: '본문에 넣기' }).click();
        assert.match(await page.getByLabel('본문', { exact: true }).inputValue(), /^\[이미지 1\]$/m);

        await page.getByLabel('본인·학부모 동의를 받았습니다.').check();
        await page.screenshot({ path: path.join(OUT, `post-editor-manager-${width}.png`), fullPage: true });
        await checkScreen(page, `글쓰기 ${width}`, width);
        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        const post = log.find((l) => l.method === 'POST' && l.table === 'posts');
        assert.equal(post.body.center_id, 'songdo');
        assert.equal(post.body.type, 'story');
        assert.equal(post.body.category, '내신 우수자');
        assert.equal(post.body.status, 'pending');
        assert.equal(post.body.consent_confirmed, true);
        assert.equal(post.body.images.length, 1);
        assert.equal(post.body.images[0].alt, '[가짜] 설명');
        assert.ok(post.body.images[0].width > 0);
        assert.equal('published_at' in post.body, false, '공개 시각은 DB 트리거가 넣는다');
        // 저장 뒤: 확인 대기 · 고칠 수 없음 · [요청 취소하고 고치기]만
        await page.locator('[data-post-state="pending"]').waitFor();
        assert.deepEqual(await page.locator('[data-post-actions] button').allTextContents(), ['미리보기', '요청 취소하고 고치기']);
      });
    }

    await scenario('글 목록: 분류·상태 거르기(확인 대기 포함) · 운영실 내리기(상태만, updated_at 조건) · 내린 글은 못 지움 · 임시저장 글 지우기', async () => {
      const page = await newPage();
      const rows = [
        {
          id: 7,
          type: 'story',
          center_id: 'songdo',
          category: '센터 이모저모',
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
        { id: 8, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '임시저장 글', status: 'draft', pinned: false, published_at: null, updated_at: '2026-11-22T00:00:00Z', body: '본문', images: [], attachments: [], cover_url: null, consent_confirmed: false },
      ];
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: rows } });
      await page.goto(`${BASE}/admin/stories/`);
      await page.getByText('발행된 글').waitFor();
      const first = log.find((l) => l.method === 'GET' && l.table === 'posts');
      assert.ok(first.search.includes('center_id=eq.songdo') && first.search.includes('type=eq.story'));
      await page.getByLabel('분류').selectOption('센터 이모저모');
      // 분류를 고르면 목록을 새로 읽는다 — 건수 줄이 "불러오는 중…"에서 바뀐 뒤에 본다
      await page.waitForFunction(() => document.querySelector('.adm-count')?.textContent !== '불러오는 중…');
      assert.deepEqual(
        await page.getByLabel('상태').locator('option').allTextContents(),
        ['전체', '임시저장', '확인 대기', '공개'],
      );
      assert.match(await page.locator('.adm-count').textContent(), /2건 · 임시저장 1건 · 확인 대기 0건/);
      await page.getByLabel('상태').selectOption('pending');
      await page.waitForFunction(() => document.querySelector('.adm-count')?.textContent !== '불러오는 중…');
      assert.ok(log.filter((l) => l.method === 'GET' && l.table === 'posts').pop().search.includes('status=eq.pending'));
      await page.getByLabel('상태').selectOption('draft');
      await page.waitForFunction(() => document.querySelector('.adm-count')?.textContent !== '불러오는 중…');
      const last = log.filter((l) => l.method === 'GET' && l.table === 'posts').pop();
      assert.ok(decodeURIComponent(last.search).replace(/\+/g, ' ').includes('category=eq.센터 이모저모') && last.search.includes('status=eq.draft'), last.search);
      await page.screenshot({ path: path.join(OUT, 'posts-list-manager-390.png'), fullPage: true });

      await page.goto(`${BASE}/admin/stories/#edit-7`);
      await page.getByRole('button', { name: '내리기' }).click();
      await page.getByText('내렸습니다.', { exact: false }).waitFor();
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
      assert.deepEqual(patch.body, { status: 'draft' }, '내리기는 상태만 보낸다(트리거가 내용 그대로인지 본다)');
      assert.ok(patch.search.includes('id=eq.7'));
      assert.ok(patch.search.includes('updated_at=eq.2026-11-21T00:00:00Z'), `동시에 고치기 조건이 없습니다: ${patch.search}`);
      // 내린 글: 고쳐서 다시 확인 요청은 되지만 지울 수 없다(공개된 적 있음)
      await page.locator('[data-post-state="draft"]').waitFor();
      assert.deepEqual(await page.locator('[data-post-actions] button').allTextContents(), ['미리보기', '임시저장', '확인 요청']);
      assert.equal(await page.locator('[data-action="delete"]').count(), 0);
      assert.equal(await page.locator('[data-delete-note]').textContent(), '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.');

      await page.goto(`${BASE}/admin/stories/#edit-8`);
      await page.getByRole('button', { name: '지우기' }).click();
      await page.getByText('지웠습니다.').waitFor();
      assert.ok(log.find((l) => l.method === 'DELETE' && l.table === 'posts' && l.search.includes('id=eq.8')));
    });

    // ── 확인 흐름(supabase/review-flow.sql): 역할 × 상태별 버튼 · 보내는 값 · 화면(360 · 1440) ──────────
    const REVIEW_ROWS = () => [
      reviewRow(11, 'draft', { title: '[가짜] 임시저장 글' }),
      reviewRow(12, 'pending', { title: '[가짜] 확인 대기 글', requested_at: '2026-12-06T05:10:00Z' }),
      reviewRow(13, 'published', { title: '[가짜] 공개 글', published_at: '2026-12-05T01:00:00Z', requested_at: '2026-12-05T00:30:00Z', reviewed_at: '2026-12-05T01:00:00Z' }),
      reviewRow(14, 'draft', { title: '[가짜] 돌려보낸 글', requested_at: '2026-12-06T02:00:00Z', reviewed_at: '2026-12-06T03:00:00Z', return_reason: '[가짜] 개강일을 다시 확인해 주세요' }),
    ];
    const EXPECT = {
      manager: {
        11: ['미리보기', '임시저장', '확인 요청'],
        12: ['미리보기', '요청 취소하고 고치기'],
        13: ['미리보기', '내리기'],
        14: ['미리보기', '임시저장', '확인 요청'],
      },
      owner: {
        11: ['미리보기', '임시저장', '공개'],
        12: ['미리보기', '돌려보내기', '고쳐서 공개', '공개'],
        13: ['미리보기', '내리기', '고쳐서 공개'],
        14: ['미리보기', '임시저장', '공개'],
      },
    };
    const STATE_NAME = { 11: 'draft', 12: 'pending', 13: 'published', 14: 'returned' };
    const barHeights = {};
    for (const width of [360, 1440]) {
      for (const [role, admin] of [['manager', MANAGER], ['owner', OWNER]]) {
        await scenario(`확인 흐름 ${width}px ${role === 'owner' ? '원장님' : '운영실'}: 임시저장 · 확인 대기 · 공개 · 돌려보냄 버튼 · 잠김 · 사유 · 시각 · 버튼 줄 겹침 없음`, async () => {
          const page = await newPage(width);
          await mock(page, ref, { admin, tables: { posts: REVIEW_ROWS() } });
          for (const id of [11, 12, 13, 14]) {
            await page.goto(`${BASE}/admin/notices/#edit-${id}`);
            await page.reload();
            await page.locator('[data-post-actions]').waitFor();
            const label = `${role} ${STATE_NAME[id]} ${width}`;
            assert.deepEqual(await page.locator('[data-post-actions] button').allTextContents(), EXPECT[role][id], `${label}: 버튼`);
            const locked = role === 'manager' && (id === 12 || id === 13);
            assert.equal(await page.getByLabel(/제목(?! 얹지)/).isDisabled(), locked, `${label}: 제목 칸 잠김`);
            assert.equal(await page.locator('[data-lock-note]').count(), locked ? 1 : 0, `${label}: 잠긴 이유`);
            if (id === 12) assert.match(await page.locator('[data-post-times]').textContent(), /요청 2026\. 12\. 06\. 14:10/, `${label}: 요청 시각(한국 시간)`);
            if (id === 13) assert.match(await page.locator('[data-post-times]').textContent(), /확인 2026\. 12\. 05\. 10:00/, `${label}: 확인 시각`);
            if (id === 14) {
              assert.equal(await page.locator('[data-return-reason] p').last().textContent(), '[가짜] 개강일을 다시 확인해 주세요', `${label}: 돌려보낸 사유`);
              assert.match(await page.locator('[data-post-times]').textContent(), /돌려보냄 2026\. 12\. 06\. 12:00/);
            }
            const deleteBtn = await page.locator('[data-action="delete"]').count();
            assert.equal(deleteBtn, role === 'owner' || id === 11 || id === 14 ? 1 : 0, `${label}: 지우기`);
            // 버튼 줄: 글자가 꺾이지 않고, 넘치지 않고, 겹치지 않고, 높이 52px. 고정 줄이 화면의 1/4 을 넘게 가리지 않음
            await checkButtonRow(page, '[data-post-actions] .adm-form__actions button', label, width);
            const barH = (await page.locator('[data-post-actions]').boundingBox()).height;
            assert.ok(barH <= 844 / 4, `${label}: 고정 버튼 줄 높이 ${Math.round(barH)}px`);
            barHeights[`${role} ${STATE_NAME[id]} ${width}`] = Math.round(barH);
            await page.screenshot({ path: path.join(OUT, `review-${role}-${STATE_NAME[id]}-${width}.png`), fullPage: true });
            await checkScreen(page, label, width);
          }
          // 새 글
          await page.goto(`${BASE}/admin/notices/#new`);
          await page.reload();
          await page.locator('[data-post-actions]').waitFor();
          assert.deepEqual(await page.locator('[data-post-actions] button').allTextContents(), role === 'owner' ? ['미리보기', '임시저장', '공개'] : ['미리보기', '임시저장', '확인 요청']);
          await checkButtonRow(page, '[data-post-actions] .adm-form__actions button', `${role} new ${width}`, width);
          await page.screenshot({ path: path.join(OUT, `review-${role}-new-${width}.png`), fullPage: true });
          // 목록: 상태 표시 · 건수 · 돌려보낸 사유
          await page.goto(`${BASE}/admin/notices/`);
          await page.reload();
          await page.getByText('[가짜] 돌려보낸 글').waitFor();
          assert.match(await page.locator('.adm-count').textContent(), /4건 · 임시저장 2건 · 확인 대기 1건/);
          assert.deepEqual(await page.locator('[data-state-badge]').allTextContents(), ['임시저장', '확인 대기', '공개', '임시저장']);
          assert.equal(await page.locator('[data-post-id="14"] [data-return-reason]').textContent(), '돌려보낸 사유: [가짜] 개강일을 다시 확인해 주세요');
          assert.equal(await page.locator('[data-post-id="14"] .adm-badge--returned').textContent(), '돌려보냄');
          await page.screenshot({ path: path.join(OUT, `review-${role}-list-${width}.png`), fullPage: true });
          await checkScreen(page, `${role} 목록 ${width}`, width);
        });
      }
    }

    console.log(`  고정 버튼 줄 높이(px): ${JSON.stringify(barHeights)}`);

    // Item 147 후속: 대표 이미지가 없는 글도 빈 회색 네모가 아니게(src/lib/admin/list-thumb.ts — 방문자 카드와 같은 규칙)
    for (const width of [360, 1280]) {
      await scenario(`글 목록 그림 칸 ${width}: 공지는 종류 사진(설명회는 짝 일정 종류) · 센터 이야기는 첫 사진 → 표 면 → 분류 면`, async () => {
        const UUID = '0b6c1d2e-3f40-4a5b-8c6d-7e8f90a1b2c3';
        const media = (p) => `${supabaseOrigin()}/storage/v1/object/public/media/songdo/posts/2026/${p}`;
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="120"><rect width="160" height="120" fill="#3a6"/></svg>`;
        const pic = { type: 'image/svg+xml', bytes: Buffer.from(svg) };
        // 가짜 보관함(mock.mjs)의 공개 주소 읽기가 돌려줄 파일
        const putPics = (log) => [`${UUID}.webp`, `${UUID}.w800.webp`].forEach((f) => log.files.set(`songdo/posts/2026/${f}`, pic));
        const notices = [
          reviewRow(31, 'published', { title: '[가짜] 겨울 특강 개강 안내', published_at: '2026-12-01T00:00:00Z' }),
          reviewRow(32, 'draft', { title: '[가짜] 안내', template: 'event_notice', event_id: 'ev-31' }),
          reviewRow(33, 'draft', { title: '[가짜] 대표 이미지 글', cover_url: media(`${UUID}.webp`) }),
        ];
        const owner = await newPage(width);
        const nlog = await mock(owner, ref, { admin: OWNER, tables: { posts: notices, events: [{ id: 'ev-31', kind: 'briefing', center_id: 'songdo', title: '[가짜] 설명회' }] } });
        putPics(nlog);
        await owner.goto(`${BASE}/admin/notices/`);
        await owner.locator('[data-post-id="33"]').waitFor();
        const nq = nlog.find((l) => l.method === 'GET' && l.table === 'posts').search;
        assert.ok(nq.includes('summary') && nq.includes('event_id') && !nq.includes('body') && !nq.includes('images'), nq);
        assert.ok(nlog.some((l) => l.method === 'GET' && l.table === 'events' && l.search.includes('ev-31')), '짝 일정 종류 조회');
        const src = (id) => owner.locator(`[data-post-id="${id}"] .adm-post-card__thumb`).getAttribute('src');
        assert.match(await src(31), /^\/img\/notice-class-[ab]-480\.webp$/);
        assert.match(await src(32), /^\/img\/notice-briefing-[ab]-480\.webp$/);
        assert.equal(await src(33), media(`${UUID}.webp`));
        assert.equal(await owner.locator('.adm-post-card__thumb:not([data-thumb])').count(), 0, '빈 네모가 남음');
        await owner.waitForFunction(() => [...document.querySelectorAll('img.adm-post-card__thumb')].every((i) => i.complete && i.naturalWidth > 0));
        await owner.screenshot({ path: path.join(OUT, `list-thumbs-notices-${width}.png`), fullPage: true });
        await checkScreen(owner, `공지 목록 그림 칸 ${width}`, width);

        const table = '## [가짜] 1학기 결과\n\n| 학교 | 과목 | 평균 |\n|---|---|---|\n| [가짜]중 | 수학 | 90 |';
        const story = (id, category, extra) => ({ id, type: 'story', center_id: 'songdo', category, title: `[가짜] ${category} 글`, status: 'draft', pinned: false, published_at: null, updated_at: `2026-12-0${id - 40}T00:00:00Z`, body: '[가짜] 본문', images: [], attachments: [], cover_url: null, consent_confirmed: false, ...extra });
        const stories = [
          story(41, '수업 살펴보기', { images: [{ url: media(`${UUID}.webp`), thumb: media(`${UUID}.w800.webp`), alt: '' }] }),
          story(42, '내신분석', { body: table }),
          story(43, '학습노트 및 우수일기', {}),
        ];
        const manager = await newPage(width);
        const slog = await mock(manager, ref, { admin: MANAGER, tables: { posts: stories } });
        putPics(slog);
        await manager.goto(`${BASE}/admin/stories/`);
        await manager.locator('[data-post-id="43"]').waitFor();
        const sq = slog.find((l) => l.method === 'GET' && l.table === 'posts').search;
        assert.ok(sq.includes('images') && sq.includes('body') && !sq.includes('event_id'), sq);
        assert.equal(await manager.locator('[data-post-id="41"] img.adm-post-card__thumb').getAttribute('src'), media(`${UUID}.w800.webp`));
        const face42 = manager.locator('[data-post-id="42"] .adm-post-card__thumb');
        assert.equal(await face42.getAttribute('data-thumb'), 'table');
        assert.equal(await face42.getAttribute('aria-hidden'), 'true');
        assert.equal((await face42.textContent()).trim(), '표내신분석');
        const face43 = manager.locator('[data-post-id="43"] .adm-post-card__thumb');
        assert.equal(await face43.getAttribute('data-thumb'), 'label');
        assert.equal((await face43.textContent()).trim(), '학습노트 및 우수일기');
        // 면은 대표 이미지 칸과 같은 크기(4:3, 칸 밖으로 넘치지 않음)
        const box = await face43.boundingBox();
        assert.ok(box && Math.abs(box.width / box.height - 4 / 3) < 0.05 && box.width === (width < 768 ? 64 : 96), JSON.stringify(box));
        assert.ok(await face43.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), '분류 글자가 면 밖으로 넘침');
        await manager.screenshot({ path: path.join(OUT, `list-thumbs-stories-${width}.png`), fullPage: true });
        await checkScreen(manager, `센터 이야기 목록 그림 칸 ${width}`, width);

        // Item 159 2단계: 입시정보는 대표 이미지 → 본문 표 "표" 면 → 제목 · 요약 · 본문 낱말로 고른 주제 사진(방문자 카드와 같은 규칙)
        const adm = (id, extra) => reviewRow(id, 'draft', { type: 'admission', center_id: null, ...extra });
        const admissions = [
          adm(51, { title: '[가짜] 과학고 전형 단계', category: '과학고', body: table }),
          adm(52, { title: '[가짜] 2027 영재학교 입시 총정리' }),
          adm(53, { title: '[가짜] 안내', summary: '[가짜] 교육청 영재 선발 일정' }),
          adm(54, { title: '[가짜] 안내', body: '[가짜] 올해 자사고 지원 흐름' }),
          adm(55, { title: '[가짜] 알려 드립니다' }),
          adm(56, { title: '[가짜] 대표 이미지 글', body: table, cover_url: media(`${UUID}.webp`) }),
        ];
        const aowner = await newPage(width);
        const alog = await mock(aowner, ref, { admin: OWNER, tables: { posts: admissions } });
        putPics(alog);
        await aowner.goto(`${BASE}/admin/admission/`);
        await aowner.locator('[data-post-id="56"]').waitFor();
        const aq = alog.find((l) => l.method === 'GET' && l.table === 'posts').search;
        assert.ok(aq.includes('summary') && aq.includes('body') && !aq.includes('images') && !aq.includes('event_id'), aq);
        const face51 = aowner.locator('[data-post-id="51"] .adm-post-card__thumb');
        assert.equal(await face51.getAttribute('data-thumb'), 'table');
        assert.equal((await face51.textContent()).trim(), '표과학고');
        const asrc = (id) => aowner.locator(`[data-post-id="${id}"] .adm-post-card__thumb`).getAttribute('src');
        assert.match(await asrc(52), /^\/img\/admission-gifted-[ab]-480\.webp$/);
        assert.match(await asrc(53), /^\/img\/admission-institute-[ab]-480\.webp$/);
        assert.match(await asrc(54), /^\/img\/admission-special-[ab]-480\.webp$/);
        assert.match(await asrc(55), /^\/img\/admission-strategy-[ab]-480\.webp$/);
        assert.equal(await asrc(56), media(`${UUID}.webp`));
        await aowner.waitForFunction(() => [...document.querySelectorAll('img.adm-post-card__thumb')].every((i) => i.complete && i.naturalWidth > 0));
        await aowner.screenshot({ path: path.join(OUT, `list-thumbs-admission-${width}.png`), fullPage: true });
        await checkScreen(aowner, `입시정보 목록 그림 칸 ${width}`, width);
      });
    }

    // Item 156: 글 조회수(관리자 전용) — 목록 메타 줄 "조회 N회" · 대시보드 "조회수 많은 글" 5건 · 방문자 화면은 올리기만(숫자 안 보임)
    const PV_SHOTS = process.env.PV_SHOTS_DIR ?? OUT;
    await mkdir(PV_SHOTS, { recursive: true });
    for (const width of [360, 1280]) {
      await scenario(`글 조회수 목록 ${width}: 공개 글 "조회 N회" · 공개 안 된 글은 조회가 쌓였을 때만 · 한 번에 읽기 · 넘침 없음`, async () => {
        const notices = [
          reviewRow(31, 'published', { title: '[가짜] 겨울 특강 개강 안내', published_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z' }),
          reviewRow(32, 'published', { title: '[가짜] 아직 아무도 안 본 공지', published_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-04T00:00:00Z' }),
          reviewRow(33, 'draft', { title: '[가짜] 쓰는 중인 공지', updated_at: '2026-12-03T00:00:00Z' }),
          reviewRow(34, 'pending', { title: '[가짜] 확인 대기 공지', requested_at: '2026-12-02T05:00:00Z', updated_at: '2026-12-02T05:00:00Z' }),
          reviewRow(35, 'draft', { title: '[가짜] 내린 공지(공개된 적 있음)', published_at: '2026-11-20T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' }),
        ];
        const views = [{ post_id: 31, views: 1234567 }, { post_id: 35, views: 12 }];
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: OWNER, tables: { posts: notices, post_views: views } });
        await page.goto(`${BASE}/admin/notices/`);
        await page.locator('[data-post-id="31"] [data-post-views]').waitFor();
        const meta = (id) => page.locator(`[data-post-id="${id}"] [data-post-times]`).textContent();
        assert.match(await meta(31), / · 조회 1,234,567회$/);
        assert.match(await meta(32), / · 조회 0회$/, '공개 글은 0회도');
        assert.doesNotMatch(await meta(33), /조회/, '임시저장 글에 조회수');
        assert.doesNotMatch(await meta(34), /조회/, '확인 대기 글에 조회수');
        assert.match(await meta(35), / · 조회 12회$/, '공개된 적 있어 조회가 쌓인 글');
        assert.equal(await page.locator('[data-post-id="31"] [data-post-views]').getAttribute('data-post-views'), '1234567');
        const reads = log.filter((l) => l.method === 'GET' && l.table === 'post_views');
        assert.equal(reads.length, 1, `조회수를 글마다 따로 읽음: ${reads.length}번`);
        assert.match(reads[0].search, /post_id=in\.\(31,32,33,34,35\)/);
        // 메타 줄이 카드 밖으로 넘치지 않음(긴 숫자 — 360 에서 꺾임만)
        const over = await page.locator('[data-post-times]').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > document.documentElement.clientWidth).length);
        assert.equal(over, 0, '메타 줄 넘침');
        await page.screenshot({ path: path.join(PV_SHOTS, `admin-notices-views-${width}.png`), fullPage: true });
        await checkScreen(page, `글 조회수 목록 ${width}`, width);

        // 표가 아직 없는 DB(묶음 PV 적용 전): 목록은 그대로, 조회수 문구만 빠짐
        const before = await newPage(width);
        await mock(before, ref, { admin: OWNER, tables: { posts: notices }, reject: null });
        await before.route(api('rest'), (route) => (new URL(route.request().url()).pathname.endsWith('/post_views') ? route.fulfill({ status: 404, json: { code: 'PGRST205', message: "Could not find the table 'public.post_views' in the schema cache" } }) : route.fallback()));
        await before.goto(`${BASE}/admin/notices/`);
        await before.locator('[data-post-id="35"]').waitFor();
        assert.equal(await before.locator('[data-post-views]').count(), 0, '표 없음인데 조회수 문구');
        assert.equal(await before.locator('.adm-card').count(), 5, '조회수 읽기 실패로 목록이 안 보임');
        await before.context().close();
        await page.context().close();
      });

      await scenario(`글 조회수 운영실 센터 이야기 ${width}: 자기 센터 글 조회수만(RLS)`, async () => {
        const stories = [
          { ...reviewRow(41, 'published', { type: 'story', category: '수업 살펴보기', title: '[가짜] 송도 수업 이야기', published_at: '2026-12-01T00:00:00Z' }) },
          { ...reviewRow(42, 'draft', { type: 'story', category: '수업 살펴보기', title: '[가짜] 송도 쓰는 중' }) },
        ];
        const page = await newPage(width);
        await mock(page, ref, { admin: MANAGER, tables: { posts: stories, post_views: [{ post_id: 41, views: 40 }, { post_id: 42, views: 0 }] } });
        await page.goto(`${BASE}/admin/stories/`);
        await page.locator('[data-post-id="41"] [data-post-views]').waitFor();
        assert.match(await page.locator('[data-post-id="41"] [data-post-times]').textContent(), / · 조회 40회$/);
        assert.equal(await page.locator('[data-post-id="42"] [data-post-views]').count(), 0);
        await page.screenshot({ path: path.join(PV_SHOTS, `admin-stories-views-manager-${width}.png`), fullPage: true });
        await checkScreen(page, `운영실 센터 이야기 조회수 ${width}`, width);
        await page.context().close();
      });

      await scenario(`대시보드 조회수 많은 글 ${width}: 공개 글 5건 많은 순 · 센터 선택 따라 · 운영실은 자기 센터 · 빈 상태`, async () => {
        const pub = (id, center, title, extra = {}) => reviewRow(id, 'published', { center_id: center, title, published_at: '2026-12-01T00:00:00Z', ...extra });
        const posts = [
          pub(51, 'songdo', '[가짜] 송도 겨울 특강 안내'),
          pub(52, 'cheongna', '[가짜] 청라 설명회 안내'),
          pub(53, null, '[가짜] 통합 공지 — 연말 휴원 안내'),
          pub(54, null, '[가짜] 2027 영재학교 입시 정리', { type: 'admission' }),
          pub(55, 'songdo', '[가짜] 송도 수업 이야기 — 띄어쓰기없이아주길게이어지는센터이야기제목으로카드폭을넘기려는시험', { type: 'story', category: '수업 살펴보기' }),
          pub(56, 'gimpo', '[가짜] 김포 공지'),
          reviewRow(57, 'draft', { center_id: 'songdo', title: '[가짜] 내린 글', published_at: '2026-11-01T00:00:00Z' }),
        ];
        const views = [
          { post_id: 51, views: 320 }, { post_id: 52, views: 1500 }, { post_id: 53, views: 77 }, { post_id: 54, views: 2048 },
          { post_id: 55, views: 15 }, { post_id: 56, views: 3 }, { post_id: 57, views: 9999 },
        ];
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: OWNER, tables: { posts, post_views: views } });
        await page.goto(`${BASE}/admin/`);
        const box = page.locator('[data-dashboard-views]');
        await box.locator('[data-top-view]').first().waitFor();
        const ids = () => box.locator('[data-top-view]').evaluateAll((els) => els.map((e) => e.getAttribute('data-top-view')));
        assert.deepEqual(await ids(), ['54', '52', '51', '53', '55'], '공개 글 많은 순 5건(내린 글 빠짐)');
        assert.equal(await box.locator('h2').textContent(), '조회수 많은 글');
        const first = box.locator('[data-top-view="54"]');
        assert.equal(await first.locator('.adm-card__meta').textContent(), '조회 2,048회');
        assert.deepEqual(await first.locator('.adm-badge').allTextContents(), ['입시정보']);
        assert.deepEqual(await box.locator('[data-top-view="52"] .adm-badge').allTextContents(), ['청라센터', '공지사항']);
        assert.equal(await first.getByRole('link', { name: '글 관리에서 보기' }).getAttribute('href'), '/admin/admission/#edit-54');
        assert.equal(await box.locator('[data-top-view="55"] a').getAttribute('href'), '/admin/stories/#edit-55');
        assert.equal(await page.locator('.adm-stats .adm-stat').count(), 2, '원장님 위 요약 칸 수가 바뀜');
        const read = log.filter((l) => l.method === 'GET' && l.table === 'post_views').at(-1).search;
        assert.ok(read.includes('posts!inner(') && read.includes('views=gt.0') && read.includes('order=views.desc') && read.includes('limit=5') && !read.includes('posts.center_id'), read);
        await page.screenshot({ path: path.join(PV_SHOTS, `admin-dashboard-views-owner-${width}.png`), fullPage: true });
        await checkScreen(page, `대시보드 조회수 원장님 ${width}`, width);

        // 머리글 센터 선택 → 그 센터 글만
        await page.locator('[data-admin-scope-select]').selectOption('songdo');
        await page.waitForFunction(() => {
          const els = [...document.querySelectorAll('[data-dashboard-views] [data-top-view]')];
          return els.length === 2;
        });
        assert.deepEqual(await ids(), ['51', '55']);
        assert.ok(log.filter((l) => l.table === 'post_views').at(-1).search.includes('posts.center_id=eq.songdo'));
        await page.context().close();

        // 운영실: 자기 센터 글만(RLS — 통합 · 다른 센터 글 조회수는 받지 못함)
        const mgr = await newPage(width);
        await mock(mgr, ref, { admin: MANAGER, tables: { posts, post_views: views } });
        await mgr.goto(`${BASE}/admin/`);
        await mgr.locator('[data-dashboard-views] [data-top-view]').first().waitFor();
        assert.deepEqual(await mgr.locator('[data-dashboard-views] [data-top-view]').evaluateAll((els) => els.map((e) => e.getAttribute('data-top-view'))), ['51', '55']);
        await mgr.screenshot({ path: path.join(PV_SHOTS, `admin-dashboard-views-manager-${width}.png`), fullPage: true });
        await checkScreen(mgr, `대시보드 조회수 운영실 ${width}`, width);
        await mgr.context().close();

        // 빈 상태
        const empty = await newPage(width);
        await mock(empty, ref, { admin: OWNER, tables: { posts } });
        await empty.goto(`${BASE}/admin/`);
        await empty.locator('[data-dashboard-views] .adm-notice').waitFor();
        assert.equal(await empty.locator('[data-dashboard-views] .adm-notice').textContent(), '아직 조회수가 쌓인 글이 없습니다.');
        await empty.screenshot({ path: path.join(PV_SHOTS, `admin-dashboard-views-empty-${width}.png`), fullPage: true });
        await checkScreen(empty, `대시보드 조회수 빈 상태 ${width}`, width);
        await empty.context().close();
      });
    }

    await scenario('방문자 글 화면(대체 주소): 공개 글 열람을 한 번만 올리고 숫자는 보이지 않음 · 자동화 · 관리자 본인은 세지 않음', async () => {
      const posts = [reviewRow(90061, 'published', { center_id: null, title: '[가짜] 통합 공지 열람 시험', published_at: '2026-12-01T00:00:00Z' })];
      const tables = { posts, post_views: [{ post_id: 90061, views: 41 }] };
      // 자동화 표시(navigator.webdriver)를 끈 방문자(가드 3은 따로 본다)
      const human = async (page) => page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
      const page = await newPage(360);
      await human(page);
      const log = await mock(page, ref, { admin: null, tables });
      const rpcs = () => log.filter((l) => l.table === 'increment_post_view');
      await page.goto(`${BASE}/notices/view/?no=90061`);
      await page.locator('[data-post-article]:not([aria-busy])').waitFor();
      await page.waitForFunction(() => sessionStorage.getItem('weiz:pv:90061') === '1', null, { timeout: 15_000 });
      await expectSoon(() => rpcs().length === 1, '방문자 열람이 한 번 올라감');
      assert.deepEqual(rpcs()[0].body, { p_post_id: 90061 });
      assert.equal(tables.post_views[0].views, 42);
      await page.reload();
      await page.locator('[data-post-article]:not([aria-busy])').waitFor();
      await page.waitForTimeout(1500);
      assert.equal(rpcs().length, 1, '같은 탭 다시 읽기에 또 올라감');
      const text = await page.locator('body').innerText();
      assert.doesNotMatch(text, /조회\s*[\d,]+\s*회|조회수/, '방문자 화면에 조회수');
      assert.ok(!(await page.content()).includes('post_views'), '방문자 HTML 에 post_views');
      assert.equal(log.filter((l) => l.table === 'post_views').length, 0, '방문자가 조회수 표를 읽음');
      await page.screenshot({ path: path.join(PV_SHOTS, 'visitor-post-360.png'), fullPage: true });
      await page.context().close();

      // 자동화 브라우저(기본 Playwright — navigator.webdriver true)는 세지 않음
      const bot = await newPage(360);
      const blog = await mock(bot, ref, { admin: null, tables });
      await bot.goto(`${BASE}/notices/view/?no=90061`);
      await bot.locator('[data-post-article]:not([aria-busy])').waitFor();
      await bot.waitForTimeout(2500);
      assert.equal(blog.filter((l) => l.table === 'increment_post_view').length, 0, '자동화 브라우저 열람을 셈');
      await bot.context().close();

      // 로그인한 관리자가 [사이트에서 보기]로 연 글: 부르지 않음(DB 도 anon 만 실행)
      const admin = await newPage(1280);
      await human(admin);
      const alog = await mock(admin, ref, { admin: OWNER, tables });
      await admin.goto(`${BASE}/notices/view/?no=90061`);
      await admin.locator('[data-post-article]:not([aria-busy])').waitFor();
      await admin.waitForTimeout(2500);
      assert.equal(alog.filter((l) => l.table === 'increment_post_view').length, 0, '관리자 본인 열람을 셈');
      await admin.screenshot({ path: path.join(PV_SHOTS, 'visitor-post-admin-1280.png') });
      await admin.context().close();
      assert.equal(tables.post_views[0].views, 42);
    });

    await scenario('확인 흐름 운영실: 확인 요청(내용 + pending, updated_at 조건) → 요청 취소(상태만) → 다시 고칠 수 있음', async () => {
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: REVIEW_ROWS() } });
      await page.goto(`${BASE}/admin/notices/#edit-11`);
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 임시저장 글 고침');
      await page.getByRole('button', { name: '확인 요청' }).click();
      await page.locator('[data-post-state="pending"]').waitFor();
      const req = log.filter((l) => l.method === 'PATCH' && l.table === 'posts').pop();
      assert.equal(req.body.status, 'pending');
      assert.equal(req.body.title, '[가짜] 임시저장 글 고침');
      assert.ok(req.search.includes('updated_at=eq.2026-12-01T00:00:00Z'), req.search);
      for (const k of ['requested_at', 'requested_by', 'reviewed_at', 'reviewed_by', 'return_reason', 'author_id', 'published_at']) {
        assert.equal(k in req.body, false, `${k} 는 트리거만 적는다`);
      }
      assert.equal(await page.getByLabel(/제목(?! 얹지)/).isDisabled(), true, '확인 대기 중에는 고칠 수 없다');
      await page.getByRole('button', { name: '요청 취소하고 고치기' }).click();
      await page.locator('[data-post-state="draft"]').waitFor();
      const cancel = log.filter((l) => l.method === 'PATCH' && l.table === 'posts').pop();
      assert.deepEqual(cancel.body, { status: 'draft' }, '요청 취소는 상태만');
      assert.ok(/updated_at=eq\.2026-12-06T0\d:00:00Z/.test(cancel.search), `요청 취소에도 updated_at 조건: ${cancel.search}`);
      assert.equal(await page.getByLabel(/제목(?! 얹지)/).isDisabled(), false);
    });

    await scenario('확인 흐름 원장님: 돌려보내기는 사유 필수(상태+사유만) · 공개(상태만) · 고친 뒤 [공개]는 막고 [고쳐서 공개](내용+published)', async () => {
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: REVIEW_ROWS() } });
      await page.goto(`${BASE}/admin/notices/#edit-12`);
      await page.getByRole('button', { name: '돌려보내기' }).click();
      // 칸 글 하나뿐이면 묶음 상자는 숨기고 칸 아래 글만(같은 글 두 번 보이지 않게 — PR #149 후속)
      assert.equal(await page.locator('[data-field-error]').first().textContent(), '돌려보낼 때는 사유를 한 줄 적어 주세요.');
      assert.equal(await page.locator('[data-post-error]').isHidden(), true, '칸 글과 같은 글을 묶음 상자에 또 보입니다');
      // 사유 칸(화면 맨 아래)으로 옮겨 초점을 주고, 고정 버튼 줄에 가리지 않는다
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-return-input')), true, '사유 칸에 초점이 없습니다');
      assert.equal(await page.getByLabel('사유 한 줄').getAttribute('aria-invalid'), 'true');
      const reasonBox = await page.getByLabel('사유 한 줄').boundingBox();
      const barBox = await page.locator('[data-post-actions]').boundingBox();
      assert.ok(reasonBox.y >= 0 && reasonBox.y + reasonBox.height <= barBox.y + 0.5, `사유 칸이 화면 밖이거나 버튼 줄에 가림(칸 ${Math.round(reasonBox.y)}–${Math.round(reasonBox.y + reasonBox.height)}px, 줄 ${Math.round(barBox.y)}px)`);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT, 'review-owner-return-no-reason-360.png') });
      assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '사유 없이 돌려보내기 요청이 갔습니다');
      await page.getByLabel('사유 한 줄').fill('  [가짜] 날짜를 다시 확인해 주세요 ');
      await page.getByRole('button', { name: '돌려보내기' }).click();
      await page.getByText('돌려보냈습니다.', { exact: false }).waitFor();
      const back = log.filter((l) => l.method === 'PATCH').pop();
      assert.deepEqual(back.body, { status: 'draft', return_reason: '[가짜] 날짜를 다시 확인해 주세요' });
      await page.locator('[data-return-reason]').waitFor();

      // 다른 확인 대기 글: 고친 뒤 [공개]는 막고 [고쳐서 공개]
      const rows2 = REVIEW_ROWS();
      const page2 = await newPage(360);
      const log2 = await mock(page2, ref, { admin: OWNER, tables: { posts: rows2 } });
      await page2.goto(`${BASE}/admin/notices/#edit-12`);
      await page2.getByLabel(/제목(?! 얹지)/).fill('가짜 시험: 원장님이 고친 제목');
      await page2.getByRole('button', { name: '공개', exact: true }).click();
      assert.equal(await page2.locator('[data-post-error]').textContent(), '고친 내용이 있습니다. [고쳐서 공개]를 누르세요.');
      assert.equal(log2.filter((l) => l.method === 'PATCH').length, 0);
      await page2.getByRole('button', { name: '고쳐서 공개' }).click();
      await page2.getByText('고쳐서 공개했습니다.').waitFor();
      const fix = log2.filter((l) => l.method === 'PATCH').pop();
      assert.equal(fix.body.status, 'published');
      assert.equal(fix.body.title, '가짜 시험: 원장님이 고친 제목');

      const page3 = await newPage(360);
      // 공개 버튼 자동 검사: 제목의 [가짜] 표시는 대괄호 자리표시 모양이라 막히므로 이 줄은 표시 없이 '가짜 시험'으로 쓴다
      const log3 = await mock(page3, ref, { admin: OWNER, tables: { posts: REVIEW_ROWS().map((r) => (r.id === 12 ? { ...r, title: '가짜 시험: 확인 대기 글' } : r)) } });
      await page3.goto(`${BASE}/admin/notices/#edit-12`);
      await page3.getByRole('button', { name: '공개', exact: true }).click();
      await page3.getByText('공개했습니다.', { exact: false }).waitFor();
      assert.deepEqual(log3.filter((l) => l.method === 'PATCH').pop().body, { status: 'published' }, '확인 대기 글 공개는 상태만');
      await page3.locator('[data-post-state="published"]').waitFor();
    });

    await scenario('동시에 고치기: 읽은 뒤 다른 곳에서 바뀌면 덮어쓰지 않고 알림 · DB 거절 문구는 그대로', async () => {
      const page = await newPage(360);
      const rows = REVIEW_ROWS();
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: rows } });
      await page.goto(`${BASE}/admin/notices/#edit-11`);
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 내가 고친 제목');
      rows[0].updated_at = '2026-12-06T09:30:00Z'; // 다른 기기에서 먼저 저장
      rows[0].title = '[가짜] 다른 사람이 고친 제목';
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.', { exact: false }).waitFor();
      assert.equal(rows[0].title, '[가짜] 다른 사람이 고친 제목', '덮어썼습니다');
      assert.equal(await page.getByLabel(/제목(?! 얹지)/).inputValue(), '[가짜] 내가 고친 제목', '쓰던 내용이 사라졌습니다');
      assert.equal(log.filter((l) => l.method === 'PATCH').length, 1);

      // 실제로 일어나는 DB 거절: 운영실이 임시저장 글을 연 사이 다른 기기에서 확인 요청 → [지우기](조건 없음)를 DB 트리거가 거절
      const page2 = await newPage(360);
      const rows2 = REVIEW_ROWS();
      const log2 = await mock(page2, ref, { admin: MANAGER, tables: { posts: rows2 } });
      await page2.goto(`${BASE}/admin/notices/#edit-11`);
      await page2.getByRole('button', { name: '지우기' }).waitFor();
      Object.assign(rows2[0], { status: 'pending', requested_at: '2026-12-06T09:30:00Z', updated_at: '2026-12-06T09:30:00Z' });
      await page2.getByRole('button', { name: '지우기' }).click();
      await page2.getByText('확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.', { exact: false }).waitFor();
      assert.equal(await page2.getByText('권한이 없습니다').count(), 0, 'DB 문구 대신 일반 문구가 나왔습니다');
      assert.equal(rows2.length, 4, '거절됐는데 줄이 지워졌습니다');
      assert.equal(log2.filter((l) => l.method === 'DELETE').length, 1);
    });

    await scenario('설명회 확인 흐름: 운영실 확인 대기 일정은 잠김 · 요청 취소(상태만) / 원장님 돌려보내기(사유) · 공개', async () => {
      const ev = (status, extra = {}) => ({ id: `ev-${status}`, center_id: 'songdo', title: `[가짜] ${status} 일정`, event_at: '2099-05-01T05:00:00Z', location: null, capacity: null, body: null, is_visible: status === 'published', status, published_at: null, requested_at: status === 'pending' ? '2026-12-06T05:10:00Z' : null, reviewed_at: null, return_reason: null, ...extra });
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: MANAGER, tables: { events: [ev('pending')] } });
      await page.goto(`${BASE}/admin/events/`);
      const card = page.locator('[data-row-id="ev-pending"]');
      assert.equal(await card.locator('[data-state-badge]').textContent(), '확인 대기');
      assert.match(await card.locator('[data-row-times]').textContent(), /요청 2026\. 12\. 06\. 14:10/);
      await card.getByRole('button', { name: '열어 보기' }).click();
      const dialog = page.locator('dialog[open]');
      assert.equal(await dialog.locator('[data-lock-note]').textContent(), '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.');
      // 잠긴 창 제목은 "… 보기"(PR #278 채점 권고 R2)
      assert.equal(await dialog.locator('.adm-dialog__title').textContent(), '설명회·간담회·행사 보기');
      assert.deepEqual(await dialog.locator('.adm-dialog__footer button').allTextContents(), ['요청 취소하고 고치기', '취소']);
      await checkButtonRow(page, 'dialog[open] .adm-dialog__footer button', '설명회 확인 대기(운영실) 360', 360);
      await page.screenshot({ path: path.join(OUT, 'review-event-manager-pending-360.png'), fullPage: true });
      await checkScreen(page, '설명회 확인 대기(운영실)', 360);
      await dialog.getByRole('button', { name: '요청 취소하고 고치기' }).click();
      await page.getByText('요청을 취소했습니다.', { exact: false }).waitFor();
      assert.deepEqual(log.filter((l) => l.method === 'PATCH').pop().body, { status: 'draft' });

      const owner = await newPage(360);
      const log2 = await mock(owner, ref, { admin: OWNER, tables: { events: [ev('pending')] } });
      await owner.goto(`${BASE}/admin/events/`);
      await owner.locator('[data-row-id="ev-pending"]').getByRole('button', { name: '고치기' }).click();
      const d2 = owner.locator('dialog[open]');
      assert.equal(await d2.locator('.adm-dialog__title').textContent(), '설명회·간담회·행사 고치기', '고칠 수 있는 창은 "… 고치기"');
      assert.deepEqual(await d2.locator('.adm-dialog__footer button').allTextContents(), ['돌려보내기', '고쳐서 공개', '공개', '취소', '지우기']);
      await owner.screenshot({ path: path.join(OUT, 'review-event-owner-pending-360.png'), fullPage: true });
      await checkScreen(owner, '설명회 확인 대기(원장님)', 360);
      await checkButtonRow(owner, 'dialog[open] .adm-dialog__footer button', '설명회 확인 대기(원장님) 360', 360);
      await d2.getByRole('button', { name: '돌려보내기' }).click();
      assert.equal(await d2.locator('[data-field-error]').first().textContent(), '돌려보낼 때는 사유를 한 줄 적어 주세요.');
      assert.equal(await owner.evaluate(() => document.activeElement?.hasAttribute('data-return-input')), true, '설명회: 사유 칸에 초점이 없습니다');
      await d2.getByLabel('사유 한 줄').fill('[가짜] 장소를 적어 주세요');
      await d2.getByRole('button', { name: '돌려보내기' }).click();
      await owner.getByText('돌려보냈습니다.', { exact: false }).waitFor();
      assert.deepEqual(log2.filter((l) => l.method === 'PATCH').pop().body, { status: 'draft', return_reason: '[가짜] 장소를 적어 주세요' });
    });

    // ── 동시에 고치기(설명회 · 실적): 읽은 뒤 다른 곳에서 값이 바뀌면 덮어쓰지 않고 알림(본문만 바뀐 경우 · 긴 본문 포함) ──
    const CONFLICT = '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.';
    const evRow = (extra = {}) => ({ id: 'ev-c', center_id: 'songdo', title: '[가짜] 동시 일정', event_at: '2099-05-01T05:00:00Z', location: '[가짜] 2층', capacity: 10, body: '[가짜] 처음 내용', is_visible: false, status: 'draft', published_at: null, requested_at: null, reviewed_at: null, return_reason: null, ...extra });
    const LONG = `가짜 시험 긴 내용입니다. ${'설명회 안내 문장입니다. '.repeat(30)}`;
    for (const [label, start, change] of [
      ['본문(짧음)만 바뀜', {}, { body: '[가짜] 다른 사람이 고친 내용' }],
      ['본문(긴 글)만 바뀜', { body: LONG }, { body: `${LONG} 덧붙임` }],
      ['장소가 바뀜', {}, { location: '[가짜] 3층' }],
    ]) {
      await scenario(`동시에 고치기 설명회: ${label} → 덮어쓰지 않고 알림, 쓰던 값은 남음`, async () => {
        const page = await newPage(360);
        const rows = [evRow(start)];
        const log = await mock(page, ref, { admin: MANAGER, tables: { events: rows } });
        await page.goto(`${BASE}/admin/events/`);
        await page.locator('[data-row-id="ev-c"]').getByRole('button', { name: '고치기' }).click();
        const dialog = page.locator('dialog[open]');
        await dialog.getByLabel(/제목(?! 얹지)/).fill('[가짜] 내가 고친 제목');
        Object.assign(rows[0], change); // 다른 기기에서 먼저 저장
        const before = JSON.stringify(rows[0]);
        await dialog.getByRole('button', { name: '임시저장' }).click();
        await dialog.getByText(CONFLICT).waitFor();
        assert.equal(JSON.stringify(rows[0]), before, '다른 사람이 고친 값을 덮어썼습니다');
        assert.equal(await dialog.getByLabel(/제목(?! 얹지)/).inputValue(), '[가짜] 내가 고친 제목', '쓰던 값이 사라졌습니다');
        const patch = log.filter((l) => l.method === 'PATCH');
        if (start.body === LONG) {
          // 긴 본문: 주소에 넣지 않고 저장 직전에 다시 읽어 비교 → 고치기 요청을 보내지 않음
          assert.equal(patch.length, 0, '긴 본문이 바뀌었는데 고치기 요청이 갔습니다');
          assert.ok(log.some((l) => l.method === 'GET' && l.table === 'events' && l.search.includes('select=body') && l.search.includes('id=eq.ev-c')), '다시 읽기가 없습니다');
        } else {
          assert.equal(patch.length, 1);
          assert.ok(patch[0].search.includes('body=eq.'), `짧은 본문이 조건에 없습니다: ${patch[0].search}`);
        }
      });
    }

    await scenario('동시에 고치기 설명회: 긴 본문이 그대로면 저장(본문은 조건 주소에 넣지 않음)', async () => {
      const page = await newPage(360);
      const rows = [evRow({ body: LONG })];
      const log = await mock(page, ref, { admin: MANAGER, tables: { events: rows } });
      await page.goto(`${BASE}/admin/events/`);
      await page.locator('[data-row-id="ev-c"]').getByRole('button', { name: '고치기' }).click();
      const dialog = page.locator('dialog[open]');
      await dialog.getByLabel(/제목(?! 얹지)/).fill('[가짜] 내가 고친 제목');
      await dialog.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
      const patch = log.filter((l) => l.method === 'PATCH').pop();
      assert.equal(patch.body.title, '[가짜] 내가 고친 제목');
      assert.ok(!patch.search.includes('body='), '긴 본문이 주소에 들어갔습니다');
      assert.ok(patch.search.includes('location=eq.'), patch.search);
      assert.equal(rows[0].title, '[가짜] 내가 고친 제목');
    });

    await scenario('원장님 글: 공개 글 [내리기](상태만) · [고쳐서 공개](확인 기록 칸 없음) · [지우기]', async () => {
      const page = await newPage(360);
      const rows = REVIEW_ROWS();
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: rows } });
      await page.goto(`${BASE}/admin/notices/#edit-13`);
      await page.getByRole('button', { name: '내리기' }).click();
      await page.getByText('내렸습니다.', { exact: false }).waitFor();
      const down = log.filter((l) => l.method === 'PATCH').pop();
      assert.deepEqual(down.body, { status: 'draft' }, '내리기는 상태만');
      assert.ok(down.search.includes('updated_at=eq.'), down.search);
      assert.equal(rows[2].status, 'draft');
      assert.equal(rows[2].published_at, '2026-12-05T01:00:00Z', '내려도 처음 공개 시각은 남음');

      // 다시 연 내린 글(공개된 적 있음): 원장님은 고쳐서 공개할 수 있다 — 보내는 값에 확인 기록 칸이 없어야 한다
      rows.push(reviewRow(15, 'published', { title: '가짜 시험: 공개 글', published_at: '2026-12-05T01:00:00Z', reviewed_at: '2026-12-05T01:00:00Z' }));
      const page2 = await newPage(360);
      const log2 = await mock(page2, ref, { admin: OWNER, tables: { posts: rows } });
      await page2.goto(`${BASE}/admin/notices/#edit-15`);
      await page2.getByLabel(/제목(?! 얹지)/).fill('가짜 시험: 원장님이 고친 공개 글');
      await page2.getByRole('button', { name: '고쳐서 공개' }).click();
      await page2.getByText('고쳐서 공개했습니다.').waitFor();
      const fix = log2.filter((l) => l.method === 'PATCH').pop();
      assert.equal(fix.body.status, 'published');
      assert.equal(fix.body.title, '가짜 시험: 원장님이 고친 공개 글');
      for (const k of ['requested_at', 'requested_by', 'reviewed_at', 'reviewed_by', 'return_reason', 'author_id', 'published_at']) {
        assert.ok(!(k in fix.body), `고쳐서 공개에 ${k} 를 보냈습니다`);
      }

      const page3 = await newPage(360);
      const log3 = await mock(page3, ref, { admin: OWNER, tables: { posts: rows } });
      await page3.goto(`${BASE}/admin/notices/#edit-15`);
      await page3.getByRole('button', { name: '지우기' }).click();
      await page3.getByText('지웠습니다.').waitFor();
      assert.ok(log3.find((l) => l.method === 'DELETE' && l.search.includes('id=eq.15')));
      assert.equal(rows.some((r) => r.id === 15), false, '원장님은 공개된 적 있는 글도 지울 수 있습니다');
    });

    await scenario('운영실 설명회 지우기: 공개된 적 없는 임시저장만 · 공개된 적 있으면 지우기 대신 안내 · 연 사이 확인 요청되면 DB 거절', async () => {
      const page = await newPage(360);
      const rows = [
        evRow({ id: 'ev-d1', title: '[가짜] 지울 일정' }),
        evRow({ id: 'ev-d2', title: '[가짜] 내린 일정', published_at: '2026-12-01T00:00:00Z' }),
        evRow({ id: 'ev-d3', title: '[가짜] 연 사이 요청된 일정' }),
      ];
      const log = await mock(page, ref, { admin: MANAGER, tables: { events: rows } });
      await page.goto(`${BASE}/admin/events/`);
      await page.locator('[data-row-id="ev-d2"]').getByRole('button', { name: '고치기' }).click();
      let dialog = page.locator('dialog[open]');
      assert.equal(await dialog.getByRole('button', { name: '지우기' }).count(), 0, '공개된 적 있는 일정에 운영실 지우기 버튼');
      assert.equal(await dialog.locator('[data-delete-note]').textContent(), '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.');
      await dialog.getByRole('button', { name: '취소' }).click();

      await page.locator('[data-row-id="ev-d1"]').getByRole('button', { name: '고치기' }).click();
      await page.locator('dialog[open]').getByRole('button', { name: '지우기' }).click();
      await page.getByText('지웠습니다.').waitFor();
      assert.equal(rows.some((r) => r.id === 'ev-d1'), false);

      await page.locator('[data-row-id="ev-d3"]').getByRole('button', { name: '고치기' }).click();
      dialog = page.locator('dialog[open]');
      Object.assign(rows.find((r) => r.id === 'ev-d3'), { status: 'pending', requested_at: '2026-12-06T09:30:00Z' });
      await dialog.getByRole('button', { name: '지우기' }).click();
      await dialog.getByText('확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.').waitFor();
      assert.ok(rows.some((r) => r.id === 'ev-d3'), '거절됐는데 지워졌습니다');
      assert.equal(log.filter((l) => l.method === 'DELETE').length, 2);
    });

    await scenario('입시정보는 통합 관리자만', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER });
      await page.goto(`${BASE}/admin/admission/`);
      await page.getByText('총괄 관리자만 쓸 수 있는 화면입니다').waitFor();

      const owner = await newPage();
      const log = await mock(owner, ref, { admin: OWNER, tables: { posts: [] } });
      await owner.goto(`${BASE}/admin/admission/#new`);
      await owner.getByLabel(/제목(?! 얹지)/).waitFor();
      assert.equal(await owner.getByLabel('센터', { exact: true }).count(), 0, '입시정보에는 센터 선택이 없다(항상 통합)');
      await owner.getByLabel(/제목(?! 얹지)/).fill('가짜 시험: 입시정보');
      await owner.getByLabel('분류').selectOption('과학고');
      await owner.getByRole('button', { name: '공개', exact: true }).click();
      await owner.getByText('공개했습니다.', { exact: false }).waitFor();
      const post = log.find((l) => l.method === 'POST' && l.table === 'posts');
      assert.equal(post.body.center_id, null);
      assert.equal(post.body.type, 'admission');
    });

    await scenario('센터 정보 360px: 센터 관리자는 자기 센터만 수정 · 카카오톡 채널 칸 없음', async () => {
      const page = await newPage(360);
      const log = await mock(page, ref, {
        admin: MANAGER,
        tables: { centers: [{ ...CENTERS[0], address: null, phone: null, subjects: ['math', 'science'] }] },
      });
      await page.goto(`${BASE}/admin/center/`);
      await page.getByLabel('전화').fill('032-000-0000');
      assert.equal(await page.getByText('노출 (총괄 관리자)').count(), 0);
      // 반영 안내는 운영진 말로(개발 도구 이름 없음)
      const centerText = await page.locator('[data-admin-body]').innerText();
      assert.ok(!centerText.includes('GitHub Actions') && centerText.includes('정기 반영 또는 수동 반영 후'), centerText.slice(0, 200));
      // 카카오톡 채널은 쓰지 않는다(원장 결정 2026-12-12): 입력 칸 없음 · 지도 링크(네이버·카카오맵)는 그대로
      assert.equal(await page.getByLabel('카카오톡 채널 주소').count(), 0, '카카오톡 채널 주소 칸이 남아 있음');
      assert.equal(await page.getByLabel(/카카오톡/).count(), 0, '이름에 카카오톡이 든 입력 칸이 남아 있음');
      assert.equal(await page.getByLabel('지도 링크(네이버·카카오맵)').count(), 1);
      await page.screenshot({ path: path.join(OUT, 'center-info-manager-360.png'), fullPage: true });
      await page.getByRole('button', { name: '저장' }).click();
      await page.getByText('센터 정보를 저장했습니다.', { exact: false }).waitFor();
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'centers');
      assert.ok(patch.search.includes('id=eq.songdo'));
      assert.equal(patch.body.phone, '032-000-0000');
      assert.equal('is_visible' in patch.body, false);
      assert.equal('kakao_url' in patch.body, false, '저장 때 DB 의 kakao_url 칸을 건드리면 안 됨');
    });

    await scenario('총괄 관리자: 관리자 계정 — 승인 대기 승인·거절 · Google 사전 등록 · 권한 변경 · 나·마스터 보호(360 · 1280)', async () => {
      const MASTER = { id: '00000000-0000-0000-0000-00000000000c', name: '마스터 원장', role: 'owner', center_id: null, email: 'master@example.test' };
      const OFF = { id: '00000000-0000-0000-0000-00000000000e', name: '쉬는 실장', role: 'manager', center_id: 'gimpo', email: 'off@example.test' };
      const view = (a, extra = {}) => ({ ...a, created_at: null, last_sign_in_at: '2026-12-16T00:00:00Z', is_master: false, is_active: true, disabled: false, ...extra });
      const LIST = {
        admins: [view(OWNER), view(MASTER, { is_master: true }), view(MANAGER), view(OFF, { is_active: false, disabled: true })],
        pending: [
          { email: 'req@example.test', name: '요청 강사', role: null, center_id: null, created_at: '2026-12-16T01:00:00Z', updated_at: '2026-12-16T01:00:00Z' },
          { email: 'who@example.test', name: '모르는 사람', role: null, center_id: null, created_at: '2026-12-16T02:00:00Z', updated_at: '2026-12-16T02:00:00Z' },
        ],
        pre_approved: [{ email: 'pre@example.test', name: '사전 실장', role: 'manager', center_id: 'cheongna', created_at: '2026-12-15T01:00:00Z', updated_at: '2026-12-15T01:00:00Z' }],
      };
      for (const width of [360, 1280]) {
        const page = await newPage(width);
        const fn = (action) => log.filter((l) => l.method === 'FN' && l.body.action === action).map((l) => l.body);
        const log = await mock(page, ref, {
          admin: OWNER,
          functions: {
            list: () => LIST,
            approve_request: (b) => ({ status: 'approved', admin: { id: 'new', name: b.name ?? '요청 강사', role: b.role, center_id: b.center_id, is_master: false } }),
            reject_request: () => ({ ok: true }),
            pre_approve: () => ({ status: 'pre_approved', email: 'x' }),
            cancel_pre_approve: () => ({ ok: true }),
            update: () => ({ ok: true }),
            enable: () => ({ ok: true }),
            // 함수 · DB 가 거절한 글은 카드 안 단추 줄 아래에(마지막 총괄 관리자 · 보호 계정 등)
            disable: () => ({ http: 409, body: { error: '보호된 관리자 계정이라 바꿀 수 없습니다(마지막 활성 총괄 관리자).' } }),
          },
        });
        /** 처리 뒤 목록을 n 번째로 다시 읽어 다 그렸을 때까지 */
        const settle = async (n) => {
          for (let i = 0; i < 100 && fn('list').length < n; i += 1) await page.waitForTimeout(50);
          assert.equal(fn('list').length, n, `목록을 ${n}번째로 다시 읽지 않았습니다`);
          await page.locator('[data-acc-admins] .adm-count', { hasText: '4명' }).waitFor();
        };
        await page.goto(`${BASE}/admin/accounts/`);
        const pendingBox = page.locator('[data-acc-pending]');
        const req = page.locator('[data-pending-card="req@example.test"]');
        await req.waitFor();
        await settle(1);

        // ① 승인 대기: 맨 위 · 강조 · 이름 · 이메일 · 요청 시각
        assert.equal(await page.locator('[data-admin-body] > section, [data-admin-body] > form').first().getAttribute('data-acc-pending'), '', '승인 대기가 맨 위가 아닙니다');
        assert.match(await pendingBox.getAttribute('class'), /adm-section--alert/);
        assert.match(await req.innerText(), /요청 강사[\s\S]*req@example\.test[\s\S]*요청 2026/);
        await checkScreen(page, `관리자 계정 ${width}`, width);
        await pendingBox.screenshot({ path: path.join(OUT, `google-accounts-pending-${width}.png`) });
        // 센터 없이 센터 관리자로 승인 → 센터 칸 바로 아래 글, 요청은 가지 않음
        await req.getByRole('button', { name: '승인' }).click();
        await req.locator('.adm-field__error').getByText('소속 센터를 고르세요.').waitFor();
        assert.equal(fn('approve_request').length, 0, '센터 없이 승인 요청이 갔습니다');
        await req.getByLabel('소속 센터(센터 관리자만)').selectOption('cheongna');
        await req.getByRole('button', { name: '승인' }).click();
        await page.getByText('요청 강사 계정을 승인했습니다.').first().waitFor();
        await settle(2);
        assert.deepEqual(fn('approve_request')[0], { action: 'approve_request', email: 'req@example.test', role: 'manager', center_id: 'cheongna' });
        // 총괄 관리자로 승인: 센터 칸이 꺼지고 center_id null(확인창 — 자동 수락)
        await req.getByLabel('권한').selectOption('owner');
        assert.equal(await req.getByLabel('소속 센터(센터 관리자만)').isDisabled(), true, '총괄 관리자인데 센터 칸이 켜져 있음');
        await req.getByRole('button', { name: '승인' }).click();
        await settle(3);
        assert.deepEqual(fn('approve_request')[1], { action: 'approve_request', email: 'req@example.test', role: 'owner', center_id: null });
        // 거절
        await page.locator('[data-pending-card="who@example.test"]').getByRole('button', { name: '거절' }).click();
        await page.getByText('권한 요청을 거절했습니다.').waitFor();
        await settle(4);
        assert.deepEqual(fn('reject_request')[0], { action: 'reject_request', email: 'who@example.test' });

        // ② Google 계정 사전 등록: 빈 채 → 칸마다 글(이메일 · 이름 · 센터), 요청 없음
        const form = page.locator('[data-pre-form]');
        await form.getByRole('button', { name: '사전 등록' }).click();
        assert.deepEqual(await form.locator('.adm-field__error').allTextContents(), ['Google 계정 이메일 주소를 확인하세요.', '이름을 적으세요.', '소속 센터를 고르세요.']);
        assert.equal(fn('pre_approve').length, 0);
        await form.screenshot({ path: path.join(OUT, `google-accounts-pre-form-error-${width}.png`) });
        await form.getByLabel('Google 계정 이메일').fill('newowner@example.test');
        await form.getByLabel('이름(화면 표시용)').fill('새 총괄');
        await form.getByLabel('권한').selectOption('owner');
        assert.equal(await form.getByLabel('소속 센터(센터 관리자만)').isDisabled(), true);
        await form.getByRole('button', { name: '사전 등록' }).click();
        await page.getByText('사전 등록했습니다.', { exact: false }).first().waitFor();
        await settle(5);
        assert.deepEqual(fn('pre_approve')[0], { action: 'pre_approve', email: 'newowner@example.test', name: '새 총괄', role: 'owner', center_id: null });
        assert.equal(await form.getByLabel('권한').inputValue(), 'manager', '등록 뒤 권한이 기본값(센터 관리자)으로 돌아가야 함');
        await form.getByLabel('Google 계정 이메일').fill('songdo2@example.test');
        await form.getByLabel('이름(화면 표시용)').fill('송도 강사');
        await form.getByLabel('소속 센터(센터 관리자만)').selectOption('songdo');
        await form.getByRole('button', { name: '사전 등록' }).click();
        await settle(6);
        assert.deepEqual(fn('pre_approve')[1], { action: 'pre_approve', email: 'songdo2@example.test', name: '송도 강사', role: 'manager', center_id: 'songdo' });
        // 사전 등록 대기(첫 로그인 전) 목록 · [취소]
        const pre = page.locator('[data-pre-card="pre@example.test"]');
        assert.deepEqual(await pre.locator('.adm-badge').allTextContents(), ['청라센터 관리자', '첫 로그인 전']);
        await page.locator('[data-acc-pre]').screenshot({ path: path.join(OUT, `google-accounts-pre-${width}.png`) });
        await form.screenshot({ path: path.join(OUT, `google-accounts-pre-form-${width}.png`) });
        await pre.getByRole('button', { name: '취소' }).click();
        await page.getByText('사전 등록을 취소했습니다.').waitFor();
        await settle(7);
        assert.deepEqual(fn('cancel_pre_approve')[0], { action: 'cancel_pre_approve', email: 'pre@example.test' });

        // ③ 관리자 목록: 꼬리표 · 나 · 마스터 보호(단추 없음)
        const card = (email) => page.locator(`[data-admin-card="${email}"]`);
        assert.deepEqual(await card(OWNER.email).locator('.adm-badge').allTextContents(), ['총괄 관리자', '나']);
        assert.deepEqual(await card(MASTER.email).locator('.adm-badge').allTextContents(), ['총괄 관리자', '마스터']);
        assert.deepEqual(await card(MANAGER.email).locator('.adm-badge').allTextContents(), ['송도센터 관리자']);
        assert.deepEqual(await card(OFF.email).locator('.adm-badge').allTextContents(), ['김포한강센터 관리자', '비활성']);
        for (const email of [OWNER.email, MASTER.email]) {
          assert.equal(await card(email).locator('button, select').count(), 0, `${email}: 보호 계정에 권한 · 비활성화 단추가 있음`);
        }
        await card(MASTER.email).getByText('마스터 계정은 권한을 바꾸거나 비활성화할 수 없습니다.').waitFor();
        await card(OWNER.email).getByText('내 계정의 권한은 다른 총괄 관리자가 바꿉니다.').waitFor();
        await page.locator('[data-acc-admins]').screenshot({ path: path.join(OUT, `google-accounts-list-${width}.png`) });
        // 그대로 저장 → 바뀐 것 없음(요청 없음)
        const mgr = card(MANAGER.email);
        await mgr.getByRole('button', { name: '권한 저장' }).click();
        await mgr.getByText('바뀐 권한이 없습니다.').waitFor();
        assert.equal(fn('update').length, 0);
        // 센터 관리자 → 총괄 관리자(센터 null)
        await mgr.getByLabel('권한').selectOption('owner');
        await mgr.getByRole('button', { name: '권한 저장' }).click();
        await page.getByText('권한을 바꿨습니다.').first().waitFor();
        await settle(8);
        assert.deepEqual(fn('update')[0], { action: 'update', user_id: MANAGER.id, role: 'owner', center_id: null });
        // 센터만 바꾸기
        await card(OFF.email).getByLabel('소속 센터(센터 관리자만)').selectOption('sanbon');
        await card(OFF.email).getByRole('button', { name: '권한 저장' }).click();
        await settle(9);
        assert.deepEqual(fn('update')[1], { action: 'update', user_id: OFF.id, role: 'manager', center_id: 'sanbon' });
        // 비활성 계정 다시 활성화
        await card(OFF.email).getByRole('button', { name: '다시 활성화' }).click();
        await page.getByText('다시 활성화했습니다.').waitFor();
        await settle(10);
        assert.deepEqual(fn('enable')[0], { action: 'enable', user_id: OFF.id });
        // 서버 거절(보호): 카드 안 단추 줄 아래 글
        await card(MANAGER.email).getByRole('button', { name: '비활성화' }).click();
        await card(MANAGER.email).locator('[data-card-error]').getByText('보호된 관리자 계정이라 바꿀 수 없습니다', { exact: false }).waitFor();
        assert.equal(fn('disable')[0].user_id, MANAGER.id);
        // 예전 초대 메일 · 비밀번호 흔적 없음
        assert.equal(fn('invite').length, 0);
        const text = await page.locator('[data-admin-body]').innerText();
        assert.doesNotMatch(text, /초대 메일|비밀번호|통합 관리자/);
        await checkScreen(page, `관리자 계정 조작 뒤 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `google-accounts-${width}.png`), fullPage: true });
        await page.context().close();
      }
    });

    for (const width of [360, 1280]) {
      await scenario(`통합 관리자 ${width}px: 끝 메뉴(관리자 계정)가 건수 배지 뒤에도 메뉴 안에 다 보임 · 머리글 센터 선택은 관리자 계정 · 글 편집에서 숨고 글 목록에서 다시 보임`, async () => {
        const page = await newPage(width);
        await mock(page, ref, {
          admin: OWNER,
          tables: { posts: [reviewRow(71, 'draft', { title: '[가짜] 편집 시험 공지' })] },
          functions: { list: () => ({ admins: [{ ...OWNER, created_at: null, last_sign_in_at: null, invited_at: null, confirmed: true, disabled: false, is_master: true }] }) },
        });
        await page.goto(`${BASE}/admin/accounts/`);
        await page.locator('.adm-list').getByText(OWNER.email).waitFor();
        // 빈 목록 문구 두 꼴(D8) · 마스터 본인 카드는 "다른 총괄 관리자가 바꿉니다"가 아니라 마스터 안내(서버 · DB 도 마스터 변경을 막는다)
        await page.locator('[data-acc-pending]').getByText('승인 대기 요청이 없습니다.', { exact: true }).waitFor();
        await page.locator('[data-acc-pre]').getByText('아직 사전 등록이 없습니다.').waitFor();
        const selfMaster = page.locator(`[data-admin-card="${OWNER.email}"]`);
        await selfMaster.getByText('마스터 계정은 권한을 바꾸거나 비활성화할 수 없습니다.').waitFor();
        assert.equal(await selfMaster.getByText('다른 총괄 관리자가 바꿉니다', { exact: false }).count(), 0, '마스터 본인 카드에 다른 총괄 관리자가 바꾼다는 안내');
        // 건수 배지가 뒤늦게 나타나 뒤 메뉴를 밀어도 지금 화면 메뉴가 메뉴 칸 안에 다 보인다
        await page.locator('[data-review-count]').waitFor({ state: 'visible' });
        const nav = page.locator('[data-admin-nav]');
        const cur = nav.locator('[aria-current="page"]');
        assert.equal(await cur.textContent(), '관리자 계정');
        await page.waitForFunction(() => {
          const n = document.querySelector('[data-admin-nav]')?.getBoundingClientRect();
          const c = document.querySelector('[data-admin-nav] [aria-current="page"]')?.getBoundingClientRect();
          return n && c && c.left >= n.left - 0.5 && c.right <= n.right + 0.5;
        }, undefined, { timeout: 5000 });
        const [navBox, curBox] = [await nav.boundingBox(), await cur.boundingBox()];
        assert.ok(navBox && curBox && curBox.x >= navBox.x - 0.5 && curBox.x + curBox.width <= navBox.x + navBox.width + 0.5, `메뉴 ${navBox?.x}+${navBox?.width} · 관리자 계정 ${curBox?.x}+${curBox?.width}`);
        assert.ok(await page.evaluate((w) => document.documentElement.scrollWidth <= w, width), '문서가 가로로 넘칩니다');
        const look = await nav.evaluate((n) => ({ overflow: getComputedStyle(n).overflowX, dir: getComputedStyle(n.querySelector('.adm-nav__list')).flexDirection }));
        if (width < 1024) assert.equal(look.overflow, 'auto', '휴대폰 메뉴는 가로로 넘겨 봄');
        else assert.deepEqual(look, { overflow: 'visible', dir: 'column' }, '넓은 화면은 왼쪽 세로 메뉴');
        await page.screenshot({ path: path.join(OUT, `nav-last-accounts-${width}.png`) });
        // 관리자 계정: [소속 센터]가 따로 있어 머리글 센터 선택은 숨김
        assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '관리자 계정 화면에 머리글 센터 선택이 보입니다');

        // 글 목록에서는 보이고(필터), 편집(#new · #edit-번호)에서는 숨고, 목록으로 돌아오면 다시 보인다
        await page.goto(`${BASE}/admin/notices/`);
        await page.getByText('[가짜] 편집 시험 공지').waitFor();
        assert.equal(await page.locator('[data-admin-scope]').isVisible(), true, '글 목록에 머리글 센터 선택이 없습니다');
        await page.goto(`${BASE}/admin/notices/#new`);
        await page.getByLabel('센터', { exact: true }).waitFor();
        assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '새 글 편집에 머리글 센터 선택이 보입니다');
        await page.getByRole('link', { name: '← 목록으로' }).click();
        await page.getByText('[가짜] 편집 시험 공지').waitFor();
        assert.equal(await page.locator('[data-admin-scope]').isVisible(), true, '목록으로 돌아왔는데 머리글 센터 선택이 숨은 채입니다');
        await page.evaluate(() => { location.hash = '#edit-71'; });
        await page.getByLabel('센터', { exact: true }).waitFor();
        assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '글 고치기에 머리글 센터 선택이 보입니다');
        await page.screenshot({ path: path.join(OUT, `scope-hidden-edit-${width}.png`) });
        await page.getByRole('link', { name: '← 목록으로' }).click();
        await page.getByText('[가짜] 편집 시험 공지').waitFor();
        assert.equal(await page.locator('[data-admin-scope]').isVisible(), true, '고치기에서 목록으로 돌아왔는데 머리글 센터 선택이 숨은 채입니다');
      });
    }

    for (const width of [390, 1440]) {
      await scenario(`설명회 관리 ${width}px: 센터 관리자는 자기 센터 목록 · 필수 칸 검사 · 새 설명회 확인 요청(한국 시간, status) · 공개 일정은 내리기만`, async () => {
        const page = await newPage(width);
        const events = [
          { id: 'ev-1', center_id: 'songdo', title: '[가짜] 겨울 설명회', event_at: '2099-01-10T05:00:00Z', location: '[가짜] 3층 강의실', capacity: 30, body: null, is_visible: true, status: 'published', published_at: '2026-12-01T00:00:00Z', requested_at: null, reviewed_at: '2026-12-01T00:00:00Z', return_reason: null },
          { id: 'ev-2', center_id: 'songdo', title: '[가짜] 지난 설명회', event_at: '2020-01-10T05:00:00Z', location: null, capacity: null, body: null, is_visible: false, status: 'draft', published_at: null, requested_at: null, reviewed_at: null, return_reason: null },
        ];
        const log = await mock(page, ref, { admin: MANAGER, tables: { events } });
        await page.goto(`${BASE}/admin/events/`);
        await page.getByText('[가짜] 겨울 설명회').waitFor();
        const list = log.find((l) => l.method === 'GET' && l.table === 'events');
        assert.ok(list.search.includes('center_id=eq.songdo'), '설명회 목록에 송도 필터가 없습니다');
        assert.ok(list.search.includes('order=event_at.desc'), '설명회 목록이 최신 일시순이 아닙니다');
        assert.equal(await page.locator('.adm-count').textContent(), '2건');
        const first = page.locator('.adm-card').first();
        // 5단계 ⑤: 정원은 "신청 n / 정원 m"(단위 없음, 신청 수는 count head)
        assert.match(await first.textContent(), /신청 0 \/ 정원 30/);
        assert.match(await first.textContent(), /\[가짜\] 3층 강의실/);
        const second = page.locator('.adm-card').nth(1);
        assert.deepEqual(await first.locator('.adm-badges').first().locator('.adm-badge').allTextContents(), ['공개']);
        assert.deepEqual(await second.locator('.adm-badges').first().locator('.adm-badge').allTextContents(), ['임시저장', '지난 일정']);
        assert.equal(await page.getByRole('button', { name: '보이기' }).count(), 0, '예전 보이기 버튼이 남아 있습니다');
        assert.equal(await first.getByRole('button', { name: '열어 보기' }).count(), 1, '공개 일정은 운영실이 고칠 수 없다');
        await page.screenshot({ path: path.join(OUT, `events-list-${width}.png`), fullPage: true });
        await checkScreen(page, `설명회 목록 ${width}`, width);

        // 5단계 ②: [새 설명회] 대화상자 없음 → 글 만들기(설명회·간담회 틀)로
        assert.equal(await page.getByRole('button', { name: '새 일정' }).count(), 0, '[새 일정] 대화상자가 남아 있습니다');
        assert.equal(await page.locator('[data-new-link]').getAttribute('href'), '/admin/write/?from=events&template=event_notice');

        await page.locator('.adm-card').first().getByRole('button', { name: '열어 보기' }).click();
        const opened = page.locator('dialog[open]');
        await opened.locator('[data-lock-note]').waitFor();
        assert.equal(await opened.locator('[data-lock-note]').textContent(), '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.');
        assert.equal(await opened.getByLabel(/제목(?! 얹지)/).isDisabled(), true);
        // [열어 보기](읽기 전용) 창 제목은 "… 고치기"가 아니라 "… 보기"(PR #278 채점 권고 R2)
        assert.equal(await opened.locator('.adm-dialog__title').textContent(), '설명회·간담회·행사 보기');
        assert.deepEqual(await opened.locator('.adm-dialog__footer button').allTextContents(), ['내리기', '취소']);
        await opened.getByRole('button', { name: '내리기' }).click();
        await page.getByText('내렸습니다.', { exact: false }).waitFor();
        const patch = log.find((l) => l.method === 'PATCH' && l.table === 'events');
        assert.deepEqual(patch.body, { status: 'draft' });
        assert.ok(patch.search.includes('id=eq.ev-1'));
        assert.ok(patch.search.includes('status=eq.published'), `읽은 값 조건이 없습니다: ${patch.search}`);
      });
    }

    await scenario('설명회 관리(통합 관리자): 전체 범위 목록에 센터 표시 · 통합 설명회 저장 → center_id = null', async () => {
      const page = await newPage();
      const events = [{ id: 'ev-9', center_id: null, title: '[가짜] 통합 설명회', event_at: '2099-02-01T05:00:00Z', location: null, capacity: null, body: null, is_visible: true, status: 'published' }];
      const log = await mock(page, ref, { admin: OWNER, tables: { events } });
      await page.goto(`${BASE}/admin/events/`);
      await page.getByText('[가짜] 통합 설명회').waitFor();
      const list = log.find((l) => l.method === 'GET' && l.table === 'events');
      assert.ok(!list.search.includes('center_id='), '통합 범위에서 센터를 거르면 안 됩니다');
      assert.deepEqual(await page.locator('.adm-card').first().locator('.adm-badges').first().locator('.adm-badge').allTextContents(), ['공개', '통합', '통합 일정']);
      // 통합 일정의 [마감] · 신청 수는 원장님에게 보인다(운영실은 통합 일정을 바꿀 수 없다 — RLS)
      assert.equal(await page.locator('.adm-card').first().locator('[data-row-action="close"]').count(), 1);
      assert.equal(await page.getByRole('button', { name: '새 일정' }).count(), 0);
    });

    // ── 확인 대기(2단계-나): 원장님 대시보드 · 확인 대기 목록 · 글 확인 · 공개 버튼 자동 검사 / 운영실 대시보드 ──
    // 목록이 오기 전("불러오는 중…")에 고른 센터 · 정렬도 끝내 반영된다. 고르는 때와 겨루지 않게, 고른 뒤 정한 시간이 지나야 목록이 온다
    for (const width of [360, 1280])
      for (const late of [400, 2000])
        for (const [what, pick, want] of [
          ['센터', { center: 'gimpo' }, ['notice-82', 'notice-83']],
          ['정렬', { order: 'new' }, ['notice-83', 'notice-82', 'notice-81']],
          ['센터 · 정렬', { center: 'gimpo', order: 'new' }, ['notice-83', 'notice-82']],
        ])
          await scenario(`확인 대기 목록 ${width}px: 불러오는 중에 고른 ${what} — 목록이 ${late / 1000}초 늦게 와도 반영`, async () => {
            const page = await newPage(width);
            const row = (id, center, day) => reviewRow(id, 'pending', { center_id: center, title: `[가짜] 대기 글 ${id}`, requested_at: `2026-12-0${day}T01:00:00Z` });
            await mock(page, ref, { admin: OWNER, tables: { posts: [row(81, 'songdo', 1), row(82, 'gimpo', 2), row(83, 'gimpo', 3)] } });
            let send;
            const picked = new Promise((ok) => (send = ok));
            await page.route(api('rest'), async (route) => {
              if (new URL(route.request().url()).pathname.endsWith('/posts')) await picked;
              return route.fallback();
            });
            await page.goto(`${BASE}/admin/review/`);
            const center = page.locator('[data-queue-center]');
            const order = page.locator('[data-queue-order]');
            await center.waitFor();
            if (pick.center) await center.selectOption(pick.center);
            if (pick.order) await order.selectOption(pick.order);
            const count = page.locator('[data-queue-list]').locator('xpath=preceding-sibling::p[contains(@class,"adm-count")]');
            assert.equal(await count.textContent(), '불러오는 중…', '시험 전제: 고를 때 목록이 아직 오지 않음');
            await page.waitForTimeout(late);
            send();
            await page.locator('[data-queue-list] [data-queue-item]').first().waitFor();
            assert.deepEqual(await page.locator('[data-queue-list] [data-queue-item]').evaluateAll((els) => els.map((e) => e.getAttribute('data-queue-item'))), want);
            assert.equal(await count.textContent(), `${want.length}건`);
            assert.equal(await page.locator('[data-chip="all"]').textContent(), `전체 ${want.length}`);
            assert.deepEqual([await center.inputValue(), await order.inputValue()], [pick.center ?? '', pick.order ?? 'old'], '고른 값이 바뀜');
          });

    // 공개가 되는 줄은 제목에 [가짜] 대신 "가짜 시험"을 쓴다([가짜]는 대괄호 글자라 자동 검사가 한 번 더 누르라고 확인을 받는다).
    // 금지 문구는 이 파일이 금지 문구 검사(src 전체)에 걸리지 않게 글자 코드로 만든다.
    const BEST = String.fromCharCode(0xcd5c, 0xace0);
    const QUEUE = () => ({
      posts: [
        reviewRow(21, 'pending', { title: '가짜 시험: 송도 12월 공지', body: '가짜 시험 본문입니다.\n\n문의는 센터로 해 주세요.', requested_at: '2026-12-05T01:00:00Z', requested_by: MANAGER.id }),
        reviewRow(22, 'pending', { type: 'story', center_id: 'cheongna', category: '수업 살펴보기', title: '가짜 시험: 청라 수업 살펴보기', body: '가짜 시험 본문.', requested_at: '2026-12-04T01:00:00Z', requested_by: MANAGER.id }),
        reviewRow(23, 'pending', {
          center_id: 'gimpo',
          title: '가짜 시험: 김포 공지(검사 걸림)',
          body: `가짜 시험 첫 문장입니다. 지역 ${BEST} 학원입니다.\n문의 010-1234-5678\n개강일은 [개강일 확인 필요]입니다.`,
          requested_at: '2026-12-06T01:00:00Z',
          requested_by: MANAGER.id,
        }),
      ],
      events: [
        { id: 'ev-q1', center_id: 'baegot', title: '가짜 시험: 배곧 설명회', event_at: '2099-01-10T05:00:00Z', location: '가짜 시험 장소', capacity: 20, body: null, is_visible: false, status: 'pending', published_at: null, requested_at: '2026-12-03T01:00:00Z', requested_by: MANAGER.id, reviewed_at: null, return_reason: null },
      ],
      results: [{ id: 'res-q1', center_id: 'sanbon', year: 2026, category: '과학고', school: '가짜 시험 학교', count: 2, is_visible: false, created_at: '2026-12-02T01:00:00Z' }],
    });
    /** 표 상태로 센다: 처리하면 메뉴 건수가 줄어든다 */
    const queueCounts = (t) => ({
      posts: (s) => (s.includes('status=eq.pending') ? t.posts.filter((r) => r.status === 'pending' && (!s.includes('template=eq.') || s.includes(`template=eq.${r.template}`))).length : 0),
      events: (s) => (s.includes('status=eq.pending') ? t.events.filter((r) => r.status === 'pending').length : 0),
      results: (s) => (s.includes('is_visible=eq.false') ? t.results.filter((r) => r.is_visible === false).length : 0),
      inquiries: 2,
    });
    const navBadge = (page) => page.locator('[data-review-count]').textContent();

    // 공개 응답을 받지 못함(통신이 10초 넘게 멈춤 — 앱의 10초 제한이 요청을 끊는다): 서버에서는 됐으면 다시 읽어 공개로 끝난다.
    // 예전에는 "서버에 연결하지 못했습니다"로 남고, 다시 누르면 자기가 한 공개인데 "다른 곳에서 먼저 바뀌었습니다"였다(이 PC 의 멈춤에 "확인 대기 1440px" 장면이 가끔 떨어진 까닭)
    for (const [name, saved] of [['서버에서는 됨 → 공개로 끝남', true], ['서버에도 닿지 않음 → 오류를 보이고 다시 누르면 공개', false]]) {
      await scenario(`확인 대기 응답 잃음 360px: ${name}`, async () => {
        const page = await newPage(360);
        const t = QUEUE();
        await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        let cut = 0;
        await page.route(api('rest'), async (route) => {
          const url = new URL(route.request().url());
          if (route.request().method() !== 'PATCH' || !url.pathname.endsWith('/posts') || cut++) return route.fallback();
          if (saved) Object.assign(t.posts.find((r) => r.id === 21), { status: 'published', published_at: '2026-12-06T02:00:00Z', updated_at: '2026-12-06T02:00:00Z' });
          return route.abort('timedout');
        });
        await page.goto(`${BASE}/admin/review/#post-21`);
        await page.getByText('사람 이름으로 보이는 낱말 없음').waitFor();
        const go = page.getByRole('button', { name: '공개', exact: true });
        await go.click();
        const error = page.locator('[data-post-error]:not([hidden])');
        const done = page.getByText('공개했습니다.', { exact: false });
        await error.or(done).first().waitFor();
        if (!saved) {
          assert.match(await error.textContent(), /서버에 연결하지 못했습니다/);
          assert.equal(t.posts.find((r) => r.id === 21).status, 'pending');
          await go.click();
          await error.or(done).first().waitFor();
          await done.waitFor();
        }
        assert.equal(await error.count(), 0, '공개가 됐는데 오류를 보입니다');
        assert.match(page.url(), /\/admin\/review\/#?$/, '목록으로 돌아가지 않음');
        await page.locator('[data-queue-list] [data-queue-item]').first().waitFor();
        assert.equal(await page.locator('[data-queue-item="notice-21"]').count(), 0, '처리한 글이 목록에 남음');
      });
    }

    // PR 399 채점: 내 요청은 닿지 않고 남이 사진 · 틀 자료 · 고정만 바꿔 공개했으면 "공개했습니다"가 아니다
    for (const [name, change] of [['사진', { images: [{ url: 'https://example.test/other.jpg', alt: '[가짜] 다른 사진' }] }], ['틀 자료', { template_data: { kind: '안내' } }], ['고정', { pinned: true }]]) {
      await scenario(`확인 대기 응답 잃음 360px: 그 사이 남이 ${name}만 바꾸고 공개 → 먼저 바뀌었다고 알림`, async () => {
        const page = await newPage(360);
        const t = QUEUE();
        await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        let cut = 0;
        await page.route(api('rest'), async (route) => {
          const url = new URL(route.request().url());
          if (route.request().method() !== 'PATCH' || !url.pathname.endsWith('/posts') || cut++) return route.fallback();
          return route.abort('timedout');
        });
        await page.goto(`${BASE}/admin/review/#post-21`);
        await page.getByText('사람 이름으로 보이는 낱말 없음').waitFor();
        const go = page.getByRole('button', { name: '공개', exact: true });
        await go.click();
        const error = page.locator('[data-post-error]:not([hidden])');
        await error.waitFor();
        Object.assign(t.posts.find((r) => r.id === 21), { status: 'published', published_at: '2026-12-06T02:00:00Z', updated_at: '2026-12-06T02:00:00Z', ...change });
        await go.click();
        const done = page.getByText('공개했습니다.', { exact: false });
        await done.or(page.getByText('먼저 바뀌었습니다')).first().waitFor();
        assert.equal(await done.count(), 0, `남이 ${name}을 바꿨는데 내가 공개한 것처럼 알림`);
        assert.match(await error.textContent(), /다른 곳에서 먼저 바뀌었습니다/);
      });
    }

    // 안내 글 없는 일정 · 옛 실적도 응답만 잃었으면 다시 읽어 성공으로 끝난다. 일정 장소를 남이 바꿨으면 알린다
    for (const [name, table, hash, done1, moved, ok] of [
      ['일정', 'events', 'event-ev-q1', { status: 'published', is_visible: true }, {}, true],
      ['옛 실적', 'results', 'result-res-q1', { is_visible: true }, {}, true],
      ['일정 장소를 남이 바꿈', 'events', 'event-ev-q1', { status: 'published', is_visible: true }, { location: '[가짜] 다른 곳' }, false],
    ]) {
      await scenario(`확인 대기 응답 잃음 360px: ${name} → ${ok ? '공개로 끝남' : '성공이라 하지 않음'}`, async () => {
        const page = await newPage(360);
        const t = QUEUE();
        await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        const id = hash.replace(/^(event|result)-/, '');
        let cut = 0;
        await page.route(api('rest'), async (route) => {
          const url = new URL(route.request().url());
          if (route.request().method() !== 'PATCH' || !url.pathname.endsWith(`/${table}`) || cut++) return route.fallback();
          Object.assign(t[table].find((r) => r.id === id), done1, moved);
          return route.abort('timedout');
        });
        await page.goto(`${BASE}/admin/review/#${hash}`);
        await page.getByRole('button', { name: '공개', exact: true }).click();
        const error = page.locator('[data-post-error]:not([hidden])');
        const done = page.getByText('공개했습니다.', { exact: false });
        await error.or(done).first().waitFor();
        assert.equal(await done.count(), ok ? 1 : 0, ok ? '공개가 됐는데 오류를 보입니다' : '남이 바꾼 것을 내가 공개한 것처럼 알림');
        assert.ok(cut >= 1, '시험 고장: 공개 요청이 없음');
      });
    }

    // 안내 글과 짝인 일정: 글은 그대로인데 일정 장소만 남이 바꾸고 공개했으면 알린다. 바뀐 것이 없으면 공개로 끝난다(PR 404 채점)
    for (const [name, moved, ok] of [['바뀐 것 없음', {}, true], ['짝 일정의 장소를 남이 바꿈', { location: '가짜 다른 곳' }, false]]) {
      await scenario(`확인 대기 응답 잃음 360px: 설명회 안내 글 — ${name} → ${ok ? '공개로 끝남' : '성공이라 하지 않음'}`, async () => {
        const page = await newPage(360);
        const wait = { status: 'pending', requested_at: '2026-12-05T01:00:00Z' };
        const event = { id: 'ev-p1', center_id: 'songdo', kind: 'briefing', title: '가짜 시험 짝 설명회', event_at: '2099-01-16T01:30:00Z', ends_at: null, apply_until: null, location: '가짜 3층 강의실', target: null, capacity: 20, body: null, is_visible: false, is_closed: false, published_at: null, updated_at: '2026-12-05T01:00:00Z', ...wait };
        const t = { posts: [reviewRow(24, 'pending', { title: event.title, body: '가짜 시험 안내 문장입니다.', template: 'event_notice', template_data: { topics: [] }, event_id: event.id, ...wait })], events: [event], results: [] };
        await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        let cut = 0;
        await page.route(api('rest'), async (route) => {
          if (!new URL(route.request().url()).pathname.endsWith('/rpc/event_notice_set_status') || cut++) return route.fallback();
          const live = { status: 'published', published_at: '2026-12-06T02:00:00Z', updated_at: '2026-12-06T02:00:00Z' };
          Object.assign(t.posts[0], live);
          Object.assign(t.events[0], live, { is_visible: true }, moved);
          return route.abort('timedout');
        });
        await page.goto(`${BASE}/admin/review/#post-24`);
        await page.getByRole('button', { name: '공개', exact: true }).click();
        const error = page.locator('[data-post-error]:not([hidden])');
        const done = page.getByText('공개했습니다.', { exact: false });
        await error.or(done).first().waitFor();
        assert.equal(await done.count(), ok ? 1 : 0, ok ? '공개가 됐는데 오류를 보입니다' : '남이 장소를 바꾼 것을 내가 공개한 것처럼 알림');
        assert.equal(cut, 1, '시험 고장: 공개 요청이 없음');
      });
    }

    for (const width of [360, 1440]) {
      await scenario(`확인 대기 ${width}px 원장님: 대시보드 건수·오래된 순 3건 → 목록 거르기·센터·정렬 → 글 확인(미리보기) → 공개 뒤 건수 줄어듦`, async () => {
        const page = await newPage(width);
        const t = QUEUE();
        const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        await page.goto(`${BASE}/admin/`);
        await page.locator('[data-dashboard-queue] .adm-card').first().waitFor();
        assert.equal(await page.locator('[data-stat="확인 대기"] .adm-stat__value').textContent(), '5건');
        assert.equal(await page.locator('.adm-stat').first().getAttribute('data-stat'), '확인 대기', '첫 칸이 확인 대기가 아닙니다');
        assert.deepEqual(await page.locator('[data-dashboard-queue] [data-queue-item]').evaluateAll((els) => els.map((e) => e.getAttribute('data-queue-item'))), ['result-res-q1', 'event-ev-q1', 'story-22']);
        await page.getByRole('link', { name: '확인 대기 5건 모두 보기' }).waitFor();
        assert.equal(await navBadge(page), '5건');
        assert.equal(await page.locator('[data-dashboard-queue] [data-queue-item="event-ev-q1"] .adm-card__meta').last().textContent(), `요청 ${await page.evaluate(() => new Date('2026-12-03T01:00:00Z').toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }))} · 센터 관리자`);
        await checkScreen(page, `원장님 대시보드 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `review-owner-dashboard-${width}.png`), fullPage: true });

        await page.getByRole('link', { name: '확인 대기 열기' }).click();
        await page.waitForURL(/\/admin\/review\/$/);
        await page.locator('[data-queue-list] [data-queue-item]').first().waitFor();
        assert.deepEqual(await page.locator('[data-chip]').allTextContents(), ['전체 5', '공지사항 2', '센터 이야기 1', '일정 1', '실적 1']);
        const order = () => page.locator('[data-queue-list] [data-queue-item]').evaluateAll((els) => els.map((e) => e.getAttribute('data-queue-item')));
        assert.deepEqual(await order(), ['result-res-q1', 'event-ev-q1', 'story-22', 'notice-21', 'notice-23'], '오래된 순');
        assert.equal(await page.locator('.adm-count').textContent(), '5건');
        // 목록 안내는 실제 목록과 같게: 글 · 일정은 운영실 요청, 실적은 숨긴 줄 전부(원장님이 내린 줄 포함)
        assert.equal(await page.locator('.adm-intro').first().textContent(), '센터 관리자가 확인을 요청한 글 · 일정, W-HUB(내신 분석 · 내신 우수자 글을 보내는 프로그램)에서 받은 글과 숨긴 실적입니다. 실적은 직접 숨긴 것도 함께 나옵니다. 공개 전에는 방문자 화면에 나오지 않습니다.');
        await checkScreen(page, `확인 대기 목록 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `review-queue-${width}.png`), fullPage: true });
        await page.getByRole('button', { name: '공지사항 2' }).click();
        assert.deepEqual(await order(), ['notice-21', 'notice-23']);
        await page.getByRole('button', { name: '전체 5' }).click();
        await page.getByLabel('센터', { exact: true }).selectOption('gimpo');
        assert.deepEqual(await order(), ['notice-23']);
        assert.deepEqual(await page.locator('[data-chip]').allTextContents(), ['전체 1', '공지사항 1', '센터 이야기 0', '일정 0', '실적 0']);
        await page.getByLabel('센터', { exact: true }).selectOption('');
        await page.getByLabel('정렬').selectOption('new');
        assert.deepEqual(await order(), ['notice-23', 'notice-21', 'story-22', 'event-ev-q1', 'result-res-q1'], '최근 순');

        await page.locator('[data-queue-item="notice-21"]').getByRole('link', { name: '열어 보기' }).click();
        await page.waitForURL(/#post-21$/);
        await page.locator('[data-preview-pane] iframe').waitFor();
        assert.equal(await page.locator('.adm-h1').textContent(), '글 확인');
        assert.match(await page.locator('[data-review-head]').textContent(), /확인 대기송도센터공지사항센터 관리자 · 요청 .+/);
        assert.equal(await page.locator('[data-publish-check]').getAttribute('data-publish-check'), 'ok');
        assert.deepEqual(await page.locator('[data-review-check] [data-publish-check] .adm-progress__t').allTextContents(), ['금지 문구 없음', '전화번호 · 이메일 · 주민번호 없음', '[자리표시] 없음', '사람 이름으로 보이는 낱말 없음']);
        assert.equal(await page.locator('[data-review-source]').count(), 0, '원본이 없는데 칸이 있습니다');
        assert.deepEqual(await page.locator('[data-post-actions] .adm-btn').allTextContents(), ['돌려보내기', '고쳐서 공개', '공개']);
        await checkButtonRow(page, '[data-post-actions] .adm-btn', `글 확인 버튼 ${width}`, width);
        if (width >= 768) {
          // 처음은 휴대폰 폭(실제 크기, 줄이지 않음): PC 폭은 약 55%로 줄어 본문을 읽기 어렵다
          assert.equal(await page.getByRole('button', { name: '휴대폰 폭' }).getAttribute('aria-pressed'), 'true', '처음 미리보기가 휴대폰 폭이 아닙니다');
          assert.equal(await page.locator('[data-preview-pane] [data-scaled]').count(), 0, '처음 미리보기가 줄여 그려졌습니다');
          assert.equal(await page.locator('[data-preview-pane] iframe').evaluate((f) => Math.round(f.getBoundingClientRect().width)), 390);
          await page.screenshot({ path: path.join(OUT, `review-post-${width}-phone.png`), fullPage: true });
          await page.getByRole('button', { name: 'PC 폭' }).click();
          await page.locator('[data-preview-pane] [data-scaled]').waitFor();
          await page.getByRole('button', { name: '휴대폰 폭' }).click();
          assert.equal(await page.locator('[data-preview-pane] .adm-preview-wrap').evaluate((el) => el.style.getPropertyValue('--preview-w')), '390px');
          await page.locator('[data-preview-pane] [data-scaled]').waitFor({ state: 'detached', timeout: 3000 });
          await page.getByRole('button', { name: 'PC 폭' }).click();
          await page.locator('[data-preview-pane] [data-scaled]').waitFor();
          assert.equal(await page.locator('[data-preview-pane] iframe').evaluate((f) => f.getBoundingClientRect().width < 1280 && f.offsetWidth === 1280), true, 'PC 폭은 1280px 를 줄여 보여야 합니다');
        } else {
          assert.equal(await page.locator('[data-preview-pane] [data-scaled]').count(), 0, '휴대폰 화면에서 줄여 그림');
        }
        await page.locator('[data-preview-pane] iframe').evaluate((f) => new Promise((r) => (f.contentDocument?.readyState === 'complete' ? r() : f.addEventListener('load', r))));
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT, `review-post-${width}.png`), fullPage: true });
        await checkScreen(page, `글 확인 ${width}`, width);

        await page.getByRole('button', { name: '공개', exact: true }).click();
        await page.waitForURL(/\/admin\/review\/#?$/);
        await page.getByText('공개했습니다.', { exact: false }).waitFor();
        const patch = log.filter((l) => l.method === 'PATCH').pop();
        assert.equal(patch.table, 'posts');
        assert.deepEqual(patch.body, { status: 'published' }, '확인 대기 글 공개는 상태만');
        assert.ok(patch.search.includes('updated_at=eq.'), 'updated_at 조건이 없습니다');
        await page.locator('[data-queue-list] [data-queue-item]').first().waitFor();
        assert.equal(await page.locator('[data-queue-item="notice-21"]').count(), 0, '처리한 글이 목록에 남음');
        assert.equal(await page.locator('.adm-count').textContent(), '4건');
        await page.waitForFunction(() => document.querySelector('[data-review-count]')?.textContent === '4건');
      });
    }

    for (const width of [360, 1440]) {
      await scenario(`공개 버튼 자동 검사 ${width}px: 금지 문구·전화번호·[자리표시] 걸리면 공개 막고 문장·이유 표시 → 돌려보내기 사유 필수 → 고쳐서 공개도 같은 검사`, async () => {
        const page = await newPage(width);
        const t = QUEUE();
        const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        await page.goto(`${BASE}/admin/review/#post-23`);
        await page.locator('[data-publish-check="blocked"]').waitFor();
        assert.deepEqual(await page.locator('[data-review-check] [data-check-kind]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check-kind')}:${e.getAttribute('data-state')}`)), ['banned:bad', 'privacy:bad', 'placeholder:warn', 'person_name:done']);
        const lines = await page.locator('[data-review-check] [data-check-hit]').allTextContents();
        assert.ok(lines.includes(`본문: "지역 ${BEST} 학원입니다." — ${BEST} · 비교·최상급 표현은 객관적 근거 없이 쓸 수 없습니다.`), lines.join('\n'));
        assert.ok(lines.some((l) => l.startsWith('본문: "문의 010-1234-5678" — 010-1234-5678 · 전화번호 모양입니다.')), lines.join('\n'));
        assert.ok(lines.includes('본문: [개강일 확인 필요]'), lines.join('\n'));
        // 대괄호 이유는 줄마다 되풀이하지 않고 제목 아래 한 번(재작업 #94 7)
        assert.equal(await page.locator('[data-review-check] [data-check-kind="placeholder"] [data-check-note]').count(), 1);
        await page.getByRole('button', { name: '공개', exact: true }).click();
        assert.equal(await page.locator('[data-post-error]').textContent(), '자동 검사에 걸려 공개하지 않았습니다. 걸린 문장을 고친 뒤 다시 누르세요.');
        assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '검사에 걸렸는데 공개 요청이 갔습니다');
        // 금지 문구·개인정보가 대괄호와 함께 걸렸으면 한 번 더 눌러도 막힌다
        await page.getByRole('button', { name: '공개', exact: true }).click();
        assert.equal(await page.locator('[data-post-error]').textContent(), '자동 검사에 걸려 공개하지 않았습니다. 걸린 문장을 고친 뒤 다시 누르세요.');
        assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '두 번 눌렀더니 금지 문구가 있는 글이 공개되었습니다');
        await page.locator('[data-preview-pane] iframe').evaluate((fr) => new Promise((r) => (fr.contentDocument?.readyState === 'complete' ? r() : fr.addEventListener('load', r))));
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT, `review-blocked-${width}.png`), fullPage: true });
        await checkScreen(page, `검사 막힘 ${width}`, width);

        // 돌려보내기: 사유 없으면 막고 사유 칸을 연다 → 사유 있으면 status + 사유만
        await page.getByRole('button', { name: '돌려보내기' }).click();
        assert.equal(await page.locator('[data-field-error]').first().textContent(), '돌려보낼 때는 사유를 한 줄 적어 주세요.');
        assert.equal(await page.locator('[data-return-field]').getAttribute('open'), '');
        assert.equal(log.filter((l) => l.method === 'PATCH').length, 0);

        // 고쳐서 공개: 글 편집 화면(?from=review)으로 → 고치지 않으면 같은 검사에 막힘 → 고치면 공개 후 확인 대기로 돌아옴
        await page.getByRole('button', { name: '고쳐서 공개' }).click();
        await page.waitForURL(/\/admin\/notices\/\?from=review#edit-23$/);
        await page.getByRole('button', { name: '고쳐서 공개' }).waitFor();
        await page.getByRole('button', { name: '고쳐서 공개' }).click();
        await page.locator('[data-check-report] [data-publish-check="blocked"]').waitFor();
        assert.equal(await page.locator('[data-post-error]').textContent(), '자동 검사에 걸려 공개하지 않았습니다. 걸린 문장을 고친 뒤 다시 누르세요.');
        assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '편집 화면에서도 검사에 걸리면 저장하지 않아야 합니다');
        await page.getByRole('button', { name: '고쳐서 공개' }).click();
        await page.locator('[data-check-report] [data-publish-check="blocked"]').waitFor();
        assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '편집 화면에서 두 번 눌렀더니 금지 문구가 있는 글이 공개되었습니다');
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, `review-fix-blocked-${width}.png`), fullPage: true });
        await page.locator('textarea[data-field="body"]').fill('가짜 시험 첫 문장입니다. 고친 문장입니다.\n문의는 센터 대표 전화로 해 주세요.');
        await page.getByRole('button', { name: '고쳐서 공개' }).click();
        await page.waitForURL(/\/admin\/review\/$/);
        const fix = log.filter((l) => l.method === 'PATCH').pop();
        assert.equal(fix.body.status, 'published');
        assert.equal(fix.body.body, '가짜 시험 첫 문장입니다. 고친 문장입니다.\n문의는 센터 대표 전화로 해 주세요.');
        await page.locator('[data-queue-list] [data-queue-item]').first().waitFor();
        assert.equal(await page.locator('[data-queue-item="notice-23"]').count(), 0);
      });
    }

    // ── W-HUB 검수 재작업: 참고 경고(이름 의심 · 말투) · 요청한 사람 표기 · 요약 · 미리보기 하단 바 ──
    // W-HUB 수신 글 꼴(requested_by · author_id 비고 분류 내신분석)과 운영실 글, 요청한 사람이 빈 다른 글을 함께 둔다. 단추는 누르지 않는다.
    const WHUB = () => ({
      posts: [
        reviewRow(31, 'pending', {
          type: 'story', category: '내신분석', author_id: null, requested_by: null, requested_at: '2026-12-07T01:00:00Z',
          title: '가짜 시험 별빛중 중2 2026학년도 1학기 중간고사 수학 기출 분석 정리',
          summary: '가짜 시험 요약: 단원별 비중과 학습 전략을 정리했습니다.',
          body: '## 시험 개요\n\n가짜 시험 개요입니다. 담당 강사 김지 반입니다.\n\n## 단원별 출제 비중\n\n| 단원 | 비중 |\n| --- | --- |\n| 가짜 단원 | 20% |',
        }),
        reviewRow(32, 'pending', { title: '가짜 시험: 운영실이 쓴 겨울 수업 일정', body: '가짜 시험 본문입니다.', requested_at: '2026-12-07T02:00:00Z', requested_by: MANAGER.id, author_id: MANAGER.id }),
        reviewRow(33, 'pending', { type: 'story', category: '수업 살펴보기', title: '가짜 시험: 요청한 사람이 빈 글', body: '가짜 시험 본문입니다.', requested_at: '2026-12-07T03:00:00Z', requested_by: null, author_id: null }),
      ],
      events: [],
      results: [],
    });
    for (const width of [360, 1440]) {
      await scenario(`확인 화면 참고 경고 ${width}px: 목록 카드 경고 줄 · W-HUB 에서 받음 표기 · 자동 검사 아래 이름 의심 · 말투 · 요약 칸 · 미리보기 하단 바 감춤`, async () => {
        const page = await newPage(width);
        const t = WHUB();
        const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        const when = (iso) => page.evaluate((v) => new Date(v).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }), iso);
        await page.goto(`${BASE}/admin/review/`);
        await page.locator('[data-queue-list] [data-queue-item]').first().waitFor();
        const card = (id) => page.locator(`[data-queue-item="${id}"]`);
        assert.equal(await card('story-31').locator('[data-queue-from]').textContent(), `W-HUB 에서 받음 · ${await when('2026-12-07T01:00:00Z')}`);
        assert.equal(await card('notice-32').locator('[data-queue-from]').textContent(), `요청 ${await when('2026-12-07T02:00:00Z')} · 센터 관리자`);
        assert.equal(await card('story-33').locator('[data-queue-from]').textContent(), `요청 ${await when('2026-12-07T03:00:00Z')}`, '요청한 사람이 빈 글을 운영실로 적었습니다');
        await card('story-31').locator('[data-queue-warn]:not([hidden])').waitFor();
        assert.match(await card('story-31').locator('[data-queue-warn]').textContent(), /^참고 경고: 이름 의심 \d+건 · 말투 경고 \d+건$/);
        assert.equal(await card('notice-32').locator('[data-queue-warn]').isHidden(), true, '경고 없는 글에 경고 줄이 보입니다');
        await checkScreen(page, `참고 경고 목록 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `review-warn-list-${width}.png`), fullPage: true });

        await card('story-31').getByRole('link', { name: '열어 보기' }).click();
        await page.waitForURL(/#post-31$/);
        await page.locator('[data-review-warn="warn"]').waitFor();
        assert.match(await page.locator('[data-review-head]').textContent(), /W-HUB 에서 받음 · /);
        assert.doesNotMatch(await page.locator('[data-review-head]').textContent(), /운영실/);
        assert.equal(await page.locator('[data-review-summary]').getAttribute('data-review-summary'), 'filled');
        assert.match(await page.locator('[data-review-summary]').textContent(), /가짜 시험 요약: 단원별 비중과 학습 전략을 정리했습니다\./);
        const names = page.locator('[data-review-warn] [data-warn-kind="names"]');
        assert.equal(await names.getAttribute('data-state'), 'warn');
        const nameHits = await names.locator('[data-warn-hit]').allTextContents();
        assert.ok(nameHits.some((l) => l.startsWith('본문: "김지" — 문장 "가짜 시험 개요입니다. 담당 강사 김지 반입니다."') || l.startsWith('본문: "김지" — 문장 "담당 강사 김지 반입니다."')), nameHits.join('\n'));
        const tone = page.locator('[data-review-warn] [data-warn-kind="tone"]');
        assert.equal(await tone.getAttribute('data-state'), 'warn');
        assert.ok((await tone.locator('[data-warn-hit]').allTextContents()).some((l) => l.startsWith('제목 · 긴 제목: ')), '긴 제목 경고가 없습니다');
        // 경고는 공개를 막지 않는다: 공개 막음 표시(data-publish-check)는 검사 결과 그대로
        assert.equal(await page.locator('[data-publish-check]').getAttribute('data-publish-check'), 'ok');
        // 미리보기 안 방문자 하단 고정 바(전화 · 예약하기)는 감춘다
        const frame = page.frameLocator('[data-preview-frame]');
        await frame.locator('.post-body').first().waitFor();
        if (await frame.locator('[data-bottom-bar]').count()) assert.equal(await frame.locator('[data-bottom-bar]').isHidden(), true, '미리보기에 방문자 하단 바가 보입니다');
        await page.waitForTimeout(300);
        await checkScreen(page, `참고 경고 글 확인 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `review-warn-post-${width}.png`), fullPage: true });

        // 운영실 글: 경고 없음 · 운영실 표기 그대로
        await page.goto(`${BASE}/admin/review/#post-32`);
        await page.locator('[data-review-warn="ok"]').waitFor();
        assert.match(await page.locator('[data-review-head]').textContent(), /센터 관리자 · 요청 .+/);
        // 운영실 글은 사람 이름을 자동 검사 이름 줄이 본다 — 참고 경고에는 남는 이름이 없으면 사람 이름 줄을 그리지 않는다(최종 점검 2부 재작업 1)
        assert.deepEqual(await page.locator('[data-review-warn] .adm-progress__t').allTextContents(), ['말투 경고 없음']);
        assert.equal(await page.locator('[data-review-summary]').getAttribute('data-review-summary'), 'empty');
        assert.equal(await page.locator('.adm-review-summary__text').textContent(), '요약이 비어 있습니다. 목록 카드에는 요약 줄이 보이지 않고, 공유 · 검색 설명에는 본문 앞부분이 쓰입니다.');
        assert.equal(await page.locator('[data-review-warn-jump]').isHidden(), true, '경고 0건인데 머리 줄 고리가 보입니다');
        await page.screenshot({ path: path.join(OUT, `rework2-empty-summary-${width}.png`) });
        assert.equal(log.filter((l) => l.method !== 'GET' && l.method !== 'HEAD').length, 0, '보기만 했는데 쓰기 요청이 갔습니다');
      });
    }

    // ── 2차 재작업(채점 77점): 확실한 이름(이름 + 호칭) · 경고 많은 글 · 머리 줄 고리 · 경고 글 공개 · 검사 모듈 받기 실패 ──
    const SURE = ['김민준 학생이 발표했습니다.', '박서연 학생도 질문했습니다.', '이지은 선생님이 지도했습니다.'];
    // W-HUB 내신분석은 합니다체(tone-v6, 원장님 결정 2026-12-29) — 이름만 보는 글은 합니다체로, 같은 말끝이 세 번 이어지지 않게 써서 말투 경고가 끼지 않게 한다
    const SURE_OK = ['김민준 학생이 발표했습니다.', '박서연 학생도 질문을 던지면 좋습니다.', '이지은 선생님이 지도합니다.'];
    const MANY = {
      title: '가짜 시험 겨울 방학 특강 수업 발표회 결과와 다음 학기 수업 안내',
      summary: '가짜 시험 요약입니다. 꼭 확인해 주세요.',
      body: [...SURE, '최유나 학생이 정리했습니다.', '정하은 학생이 그렸습니다.', '강도윤 학생이 풀었습니다.', '조서준 학생이 읽었습니다.', '아이들이 즐겁게 참여하였습니다!', '여러분 모두 수고하였습니다!', '저희 센터는 최선을 다하였습니다!'].join('\n'),
    };
    // W-HUB 에서 받은 글(요청한 사람 · 쓴 사람 없음 · W-HUB 분류): 운영실 글은 사람 이름이 자동 검사 이름 줄로 모이고(공개를 막음)
    // 참고 경고에 같은 이름을 다시 보이지 않으므로(최종 점검 2부 재작업 1 — name-check.e2e.mjs), 참고 경고 이름 묶음은 W-HUB 글로 본다
    const FROM_WHUB = { type: 'story', category: '내신분석', requested_by: null, author_id: null };
    const REWORK = () => ({
      posts: [
        reviewRow(34, 'pending', { ...FROM_WHUB, title: '가짜 시험: 송도 겨울 발표회', body: `가짜 시험 첫 문장입니다.\n${SURE_OK.join('\n')}`, requested_at: '2026-12-08T01:00:00Z' }),
        reviewRow(35, 'pending', { ...MANY, ...FROM_WHUB, requested_at: '2026-12-08T02:00:00Z' }),
      ],
      events: [],
      results: [],
    });
    for (const width of [360, 1280]) {
      await scenario(`참고 경고 2차 ${width}px: 확실한 이름 3건 · 머리 줄 고리 · 경고 22건 · 경고 있는 글 공개`, async () => {
        const page = await newPage(width);
        const t = REWORK();
        const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        await page.goto(`${BASE}/admin/review/`);
        const card = (id) => page.locator(`[data-queue-item="${id}"]`);
        await card('story-34').locator('[data-queue-warn]:not([hidden])').waitFor();
        assert.equal(await card('story-34').locator('[data-queue-warn]').textContent(), '참고 경고: 이름 3건');
        assert.match(await card('story-35').locator('[data-queue-warn]').textContent(), /^참고 경고: 이름 7건 · 말투 경고 \d+건$/);
        assert.equal(await page.locator('.adm-intro').first().textContent(), '센터 관리자가 확인을 요청한 글 · 일정, W-HUB(내신 분석 · 내신 우수자 글을 보내는 프로그램)에서 받은 글과 숨긴 실적입니다. 실적은 직접 숨긴 것도 함께 나옵니다. 공개 전에는 방문자 화면에 나오지 않습니다.');
        await checkScreen(page, `참고 경고 2차 목록 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `rework2-list-${width}.png`), fullPage: true });

        // 확실한 이름 3건: 첫 묶음 "사람 이름 3건", 의심에는 다시 적지 않음, 머리 줄 고리
        await page.goto(`${BASE}/admin/review/#post-34`);
        await page.locator('[data-review-warn="warn"]').waitFor();
        const sure = page.locator('[data-review-warn] [data-warn-kind="sure"]');
        assert.equal(await sure.getAttribute('data-warn-count'), '3');
        assert.equal(await sure.locator('.adm-progress__t').textContent(), '사람 이름 3건');
        assert.match(await sure.textContent(), /이름과 호칭이 함께 적혀 있습니다\. 학생 · 선생님 · 학부모 이름이면 \[고쳐서 공개\]로 빼세요\./);
        assert.deepEqual(await sure.locator('[data-warn-hit]').allTextContents(), [
          '본문: "김민준 학생" — 문장 "김민준 학생이 발표했습니다." · 이름 뒤에 학생 · 선생님 같은 호칭이 붙은 꼴입니다.',
          '본문: "박서연 학생" — 문장 "박서연 학생도 질문을 던지면 좋습니다." · 이름 뒤에 학생 · 선생님 같은 호칭이 붙은 꼴입니다.',
          '본문: "이지은 선생님" — 문장 "이지은 선생님이 지도합니다." · 이름 뒤에 학생 · 선생님 같은 호칭이 붙은 꼴입니다.',
        ]);
        assert.equal(await page.locator('[data-review-warn] [data-warn-kind="names"]').getAttribute('data-warn-count'), '0', '확실한 이름이 의심에도 적혔습니다');
        const jump = page.locator('[data-review-warn-jump] button');
        await jump.waitFor();
        assert.equal(await jump.textContent(), '참고 경고 3건 — 아래 자동 검사에서 확인');
        await page.screenshot({ path: path.join(OUT, `rework2-sure-top-${width}.png`) });
        await jump.click();
        await page.waitForFunction(() => document.activeElement?.hasAttribute('data-review-check'));
        assert.match(page.url(), /#post-34$/, '고리가 주소를 바꿔 화면이 바뀌었습니다');
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, `rework2-sure-check-${width}.png`) });
        await checkScreen(page, `확실한 이름 ${width}`, width);

        // 경고 22건 글
        await page.goto(`${BASE}/admin/review/#post-35`);
        await page.locator('[data-review-warn="warn"]').waitFor();
        const n = (k) => page.locator(`[data-review-warn] [data-warn-kind="${k}"]`).getAttribute('data-warn-count');
        const total = Number(await n('sure')) + Number(await n('names')) + Number(await n('tone'));
        assert.equal(await page.locator('[data-review-warn-jump] button').textContent(), `참고 경고 ${total}건 — 아래 자동 검사에서 확인`);
        // tone-v6: W-HUB 내신분석은 합니다체라 딱딱한 이야기 말투(story_formal)는 없고, 같은 말끝 되풀이 2건을 더해 22건
        assert.equal(total, 22, '경고 22건 글이 아닙니다');
        const toneLines = await page.locator('[data-warn-hit="tone"]').allTextContents();
        assert.equal(new Set(toneLines).size, toneLines.length, '같은 말투 줄이 두 번 나옵니다');
        await checkScreen(page, `경고 많은 글 ${width}`, width);
        await page.locator('[data-review-check]').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, `rework2-many-${width}.png`), fullPage: true });

        // 경고가 있어도 공개 단추로 공개된다(가짜 응답)
        assert.equal(log.filter((l) => l.method === 'PATCH').length, 0);
        await page.goto(`${BASE}/admin/review/#post-34`);
        await page.locator('[data-review-warn="warn"]').waitFor();
        await page.getByRole('button', { name: '공개', exact: true }).click();
        await page.waitForURL(/\/admin\/review\/#?$/);
        await page.getByText('공개했습니다.', { exact: false }).waitFor();
        const patch = log.filter((l) => l.method === 'PATCH').pop();
        assert.equal(patch.table, 'posts');
        assert.ok(patch.search.includes('id=eq.34'), patch.search);
        assert.deepEqual(patch.body, { status: 'published' }, '참고 경고가 있는 글 공개는 상태만');
      });

      await scenario(`참고 경고 2차 ${width}px: 검사 모듈 받기 실패 — 목록 위 · 자동 검사 칸에 노란 한 줄, 공개는 그대로`, async () => {
        const page = await newPage(width);
        const t = REWORK();
        const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        let blocked = 0;
        await page.route(/\/review-warnings[^/]*\.js(\?|$)/, (route) => {
          blocked += 1;
          return route.abort();
        });
        await page.goto(`${BASE}/admin/review/`);
        const failed = page.locator('[data-queue-warn-failed]');
        await failed.waitFor();
        assert.equal(await failed.textContent(), '참고 경고를 재지 못했습니다. 화면을 새로 고침하세요.');
        assert.ok(blocked > 0, '검사 모듈 요청을 막지 못했습니다(조각 이름 확인)');
        assert.equal(await page.locator('[data-queue-warn]:not([hidden])').count(), 0);
        await checkScreen(page, `모듈 실패 목록 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `rework2-fail-list-${width}.png`), fullPage: true });

        await page.goto(`${BASE}/admin/review/#post-34`);
        await page.locator('[data-review-warn="failed"]').waitFor();
        assert.equal(await page.locator('[data-review-warn-failed]').textContent(), '참고 경고를 재지 못했습니다. 화면을 새로 고침하세요.');
        assert.equal(await page.locator('[data-review-warn-failed]').evaluate((el) => getComputedStyle(el).borderLeftStyle), 'solid', '실패 문구가 노란 칸이 아닙니다');
        assert.equal(await page.locator('[data-review-warn-jump]').isHidden(), true);
        await page.locator('[data-review-check]').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, `rework2-fail-post-${width}.png`) });
        await checkScreen(page, `모듈 실패 글 확인 ${width}`, width);
        await page.getByRole('button', { name: '공개', exact: true }).click();
        await page.getByText('공개했습니다.', { exact: false }).waitFor();
        assert.deepEqual(log.filter((l) => l.method === 'PATCH').pop().body, { status: 'published' });
      });
    }

    const CONFIRM = '대괄호 글자가 있습니다. 채우지 않은 자리표시이면 고치세요. 일부러 쓴 대괄호이면 같은 버튼을 한 번 더 누르면 그대로 공개합니다.';
    for (const width of [360, 1440]) {
      await scenario(`공개 버튼 자동 검사 ${width}px: 대괄호 머리말만 걸린 글은 확인 받고 한 번 더 누르면 공개 → 편집 화면 고쳐서 공개도 같음`, async () => {
        const page = await newPage(width);
        const t = QUEUE();
        t.posts.push(
          reviewRow(24, 'pending', { title: '[안내] 가짜 시험: 송도 겨울 방학 수업', body: '가짜 시험 본문입니다.', requested_at: '2026-12-06T02:00:00Z' }),
          reviewRow(25, 'pending', { center_id: 'cheongna', title: '[모집] 가짜 시험: 청라 신입생', body: '가짜 시험 본문입니다.', requested_at: '2026-12-06T03:00:00Z' }),
        );
        const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        const patches = () => log.filter((l) => l.method === 'PATCH');
        await page.goto(`${BASE}/admin/review/#post-24`);
        await page.locator('[data-review-check] [data-publish-check="confirm"]').waitFor();
        assert.deepEqual(await page.locator('[data-review-check] [data-check-kind]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check-kind')}:${e.getAttribute('data-state')}`)), ['banned:done', 'privacy:done', 'placeholder:warn', 'person_name:done']);
        assert.deepEqual(await page.locator('[data-review-check] [data-check-hit]').allTextContents(), ['제목: [안내]']);
        await page.getByRole('button', { name: '공개', exact: true }).click();
        assert.equal(await page.locator('[data-post-error]').textContent(), CONFIRM);
        assert.equal(patches().length, 0, '첫 누름에 공개되었습니다');
        await page.locator('[data-preview-pane] iframe').evaluate((fr) => new Promise((r) => (fr.contentDocument?.readyState === 'complete' ? r() : fr.addEventListener('load', r))));
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT, `review-confirm-${width}.png`), fullPage: true });
        await checkScreen(page, `대괄호 확인 ${width}`, width);
        await page.getByRole('button', { name: '공개', exact: true }).click();
        await page.getByText('공개했습니다.', { exact: false }).waitFor();
        assert.deepEqual(patches().pop().body, { status: 'published' }, '두 번째 누름에 상태만 공개');
        await page.locator('[data-queue-list] [data-queue-item]').first().waitFor();
        assert.equal(await page.locator('[data-queue-item="notice-24"]').count(), 0);

        // 편집 화면: 대괄호만 걸리면 확인 → 한 번 더 누르면 고쳐서 공개 → 확인 대기로 돌아옴
        await page.goto(`${BASE}/admin/notices/?from=review#edit-25`);
        await page.getByRole('button', { name: '고쳐서 공개' }).waitFor();
        await page.locator('textarea[data-field="body"]').fill('가짜 시험 본문을 고쳤습니다.');
        await page.getByRole('button', { name: '고쳐서 공개' }).click();
        await page.locator('[data-check-report] [data-publish-check="confirm"]').waitFor();
        assert.equal(await page.locator('[data-post-error]').textContent(), CONFIRM);
        assert.equal(patches().length, 1, '편집 화면 첫 누름에 저장되었습니다');
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, `review-fix-confirm-${width}.png`), fullPage: true });
        await page.getByRole('button', { name: '고쳐서 공개' }).click();
        await page.waitForURL(/\/admin\/review\/$/);
        const fix = patches().pop();
        assert.equal(fix.body.status, 'published');
        assert.equal(fix.body.title, '[모집] 가짜 시험: 청라 신입생');
      });
    }

    // ── 내신 우수자 명단(W-HUB exam_honors_list): 자동 검사 맨 위 요약 한 줄 · 가린 꼴이 아닌 이름은 막음(한 번 더 눌러도 — 실명일 수 있어 이름 글자는 문구 · 목록에 적지 않음) ──
    const rosterBody = (rows) =>
      ['가짜 시험 우수자를 학년별로 소개합니다.', '', '::: 명단 펼침: 중1 · ' + rows.length + '명', '| 이름 | 학교 | 학년 | 점수 |', '| --- | --- | --- | --- |', ...rows.map((r) => `| ${r.join(' | ')} |`), ':::'].join('\n');
    const ROSTER_NAME_FIX = '첫 글자와 끝 글자 말고는 모두 영문 대문자 O 로 바꿔 주세요(예: 김O현 · 이O · 남OO수).';
    const ROSTER_NAME_TEXT = (where) => `명단에 가리지 않은 이름이 1개 있습니다(${where}). ${ROSTER_NAME_FIX}`;
    const ROSTER_NAME_NOTE = `${ROSTER_NAME_FIX} 동그라미(○) · 숫자 0 · 소문자 o 는 가린 꼴로 보지 않습니다.`;
    // 걸린 이름 글자가 자동 검사 목록 · 단추 위 문구 · 화면 읽기 알림 칸(aria-live · role=alert · status) · 콘솔 · 기기 저장소 열쇠 이름에 없는지
    // (기기 저장소 값은 쓰던 글 그대로 보관하는 곳이라 본문 글자가 들어 있다 — 열쇠 이름만 본다)
    const noNameIn = async (page, logs, name) => {
      for (const sel of ['[data-check-report], [data-review-check]', '[data-post-error]', '[aria-live], [role="alert"], [role="status"]']) for (const t of await page.locator(sel).allTextContents()) assert.ok(!t.includes(name), `${sel} 에 걸린 이름 글자가 있습니다`);
      assert.ok(!logs.some((l) => l.includes(name)), '콘솔에 걸린 이름 글자가 있습니다');
      const keys = await page.evaluate(() => Object.keys(localStorage));
      assert.ok(!keys.some((k) => k.includes(name)), '기기 저장소 열쇠 이름에 걸린 이름 글자가 있습니다');
    };
    const consoleOf = (page) => {
      const logs = [];
      page.on('console', (m) => logs.push(m.text()));
      page.on('pageerror', (e) => logs.push(e.message));
      return logs;
    };
    for (const width of [360, 1440]) {
      await scenario(`명단 글 자동 검사 ${width}px: 요약 한 줄(명단 몇 명 · 가린 이름 꼴 · 90점 미만) · 가린 꼴이 아닌 이름은 [공개] 막힘(두 번 눌러도)`, async () => {
        const page = await newPage(width);
        const logs = consoleOf(page);
        const t = { posts: [], events: [], results: [] };
        const ok = [['가O진', '가짜중학교', '중1', '100'], ['나OO윤', '가짜제일중', '중1', '95.5'], ['다O', '가짜중학교', '중1', '90']];
        t.posts.push(
          reviewRow(41, 'pending', { type: 'story', category: '내신 우수자', consent_confirmed: true, author_id: null, requested_by: null, requested_at: '2026-12-09T01:00:00Z', title: '가짜 시험 우수자 명단', summary: '가짜 시험 요약입니다.', body: rosterBody(ok) }),
          reviewRow(42, 'pending', { type: 'story', category: '내신 우수자', consent_confirmed: true, author_id: null, requested_by: null, requested_at: '2026-12-09T02:00:00Z', title: '가짜 시험 우수자 명단(고친 이름)', summary: '가짜 시험 요약입니다.', body: rosterBody([...ok, ['가나다', '가짜중학교', '중1', '91']]) }),
        );
        const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
        const patches = () => log.filter((l) => l.method === 'PATCH');
        const kinds = () => page.locator('[data-review-check] [data-check-kind]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check-kind')}:${e.getAttribute('data-state')}`));

        await page.goto(`${BASE}/admin/review/#post-41`);
        await page.locator('[data-review-check] [data-roster-summary]').waitFor();
        assert.equal(await page.locator('[data-roster-summary]').textContent(), '명단 3명 · 가린 이름 꼴 모두 맞음 · 90점 미만 0명');
        assert.deepEqual(await kinds(), ['roster-summary:done', 'banned:done', 'privacy:done', 'placeholder:done']);
        assert.equal(await page.locator('[data-publish-check]').getAttribute('data-publish-check'), 'ok');
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, `review-roster-ok-${width}.png`), fullPage: true });
        await checkScreen(page, `명단 글 확인 ${width}`, width);

        await page.goto(`${BASE}/admin/review/#post-42`);
        await page.locator('[data-review-check] [data-publish-check="blocked"]').waitFor();
        assert.equal(await page.locator('[data-roster-summary]').textContent(), '명단 4명 · 가린 이름 꼴 안 맞음 1건 · 90점 미만 0명');
        assert.deepEqual(await kinds(), ['roster-summary:warn', 'banned:done', 'privacy:done', 'placeholder:done', 'roster_name:bad']);
        assert.deepEqual(await page.locator('[data-review-check] [data-check-hit]').allTextContents(), ['명단 "중1 · 4명" 4째 줄']);
        assert.equal(await page.locator('[data-review-check] [data-check-note]').textContent(), ROSTER_NAME_NOTE);
        // 예전에는 한 번 더 누르면 공개됐다(확인만) — 실명이 그대로 나갈 수 있어 90점 미만 줄과 같은 급으로 막는다
        for (let i = 0; i < 2; i += 1) {
          await page.getByRole('button', { name: '공개', exact: true }).click();
          await page.locator('[data-post-error]:not([hidden])', { hasText: '가리지 않은 이름' }).waitFor();
          assert.equal(await page.locator('[data-post-error]').textContent(), ROSTER_NAME_TEXT('중1 · 4명 4째 줄'));
        }
        assert.equal(patches().length, 0, '가린 꼴이 아닌 이름이 있는데 공개되었습니다');
        await noNameIn(page, logs, '가나다');
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(OUT, `review-roster-warn-${width}.png`), fullPage: true });
        await checkScreen(page, `명단 이름 막힘 ${width}`, width);
      });
    }

    // 흐름 검수 1217 #3 재현 순서 그대로: 내신 우수자 글을 직접 쓰고 [확인 요청] — 가린 이름 표 + "우수 성적을 거둔 학생들"은 이름을 묻지 않는다.
    // 예전에는 "거둔"(ai-guard.ts NON_NAME_2 에 없던 두 글자 활용형)이 이름 물음으로 막았다. 호칭 붙은 실명은 그대로 막는다.
    for (const width of [360, 1280]) {
      await scenario(`내신 우수자 직접 쓰기 ${width}px: 가린 이름 표 + "성적을 거둔 학생들" → 이름 물음 없이 확인 요청 · 호칭 붙은 실명은 막음`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        await page.goto(`${BASE}/admin/stories/#new`);
        await page.getByLabel(/제목(?! 얹지)/).waitFor();
        await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 2027 1학기 중간고사 내신 우수자 명단');
        await page.getByLabel('분류').selectOption('내신 우수자');
        const body = page.getByLabel('본문', { exact: true });
        const table = '| 이름 | 학교 | 학년 | 점수 |\n| --- | --- | --- | --- |\n| 김O현 | 가짜중 | 중2 | 98 |\n| 남OO현 | 가짜중 | 중2 | 97 |\n| 이O | 가짜중 | 중3 | 96 |';
        // 관리자 점검 1219 X2: 내신 우수자 글의 본문 표도 명단 규칙(roster-rules.ts isMaskedName)으로 본다 — 남궁O현 · 김○현(동그라미)은 명단처럼 막히므로 규칙에 맞는 가린 꼴만 쓴다
        // 먼저 호칭 붙은 실명을 넣으면 막힌다(저장 요청 없음)
        await body.fill(`[가짜] 90점 이상 우수 성적을 거둔 김도현 학생들입니다.\n\n${table}`);
        await page.getByLabel('본인·학부모 동의를 받았습니다.').check();
        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.locator('[data-publish-check]').getByText('김도현').first().waitFor();
        assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0, '실명이 든 글이 저장 요청됐습니다');
        // 검수 본문 그대로(실명 없음) → 이름 물음 없이 확인 요청
        await body.fill(`[가짜] 90점 이상 우수 성적을 거둔 학생들입니다.\n\n${table}`);
        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        const post = log.find((l) => l.method === 'POST' && l.table === 'posts');
        assert.equal(post.body.status, 'pending');
        assert.match(post.body.body, /거둔 학생들/);
        if (width === 360) await page.screenshot({ path: path.join(OUT, 'roster-direct-request-360.png'), fullPage: true });
      });
    }

    // 원장님 규칙(2026-12-14) "90점 이상자만": 명단에 90점 미만 줄이 있으면 [확인 요청] · [고쳐서 공개] · [공개]를 막는다(한 번 더 눌러도).
    // 운영실 편집 화면에도 명단 요약 한 줄(확인 화면과 같은 rosterSummary) — 본문을 고치면 따라 바뀐다. 흐름 점검 3차 항목 3.
    const LOW = ['최O민', '가짜중학교', '중1', '85'];
    const OK3 = [['가O진', '가짜중학교', '중1', '100'], ['나OO윤', '가짜제일중', '중1', '95.5'], ['다O', '가짜중학교', '중1', '90']];
    const LOW_TEXT = '명단에 90점 미만 줄이 1개 있습니다(최O민 85점). 그 줄을 지우고 다시 눌러 주세요.';
    for (const width of [360, 1280]) {
      await scenario(`명단 90점 미만 ${width}px: 운영실 편집 요약 한 줄 · [확인 요청] 막힘(두 번 눌러도) → 줄 지우면 요청 / 원장님 85점 줄 넣어 [고쳐서 공개] · 확인 화면 [공개] 막힘`, async () => {
        const page = await newPage(width);
        const t = {
          posts: [
            reviewRow(51, 'draft', { type: 'story', category: '내신 우수자', consent_confirmed: true, author_id: MANAGER.id, return_reason: '[가짜] 점수를 다시 보세요.', reviewed_at: '2026-12-09T03:00:00Z', title: '가짜 시험 우수자 명단', summary: '가짜 시험 요약입니다.', body: rosterBody([...OK3, LOW]) }),
          ],
        };
        const log = await mock(page, ref, { admin: MANAGER, tables: t });
        const writes = () => log.filter((l) => l.table === 'posts' && (l.method === 'PATCH' || l.method === 'POST'));
        await page.goto(`${BASE}/admin/stories/#edit-51`);
        const line = page.locator('[data-edit-roster-summary]');
        await line.waitFor();
        assert.equal(await line.textContent(), '명단 4명 · 가린 이름 꼴 모두 맞음 · 90점 미만 1명');
        assert.equal(await line.getAttribute('data-state'), 'warn');
        await rosterClearOfBar(page, line, `warn ${width}`);
        await page.screenshot({ path: path.join(OUT, `roster-edit-summary-${width}.png`) });
        const consent = page.getByLabel('본인·학부모 동의를 받았습니다.');
        if (!(await consent.isChecked())) await consent.check();
        const req = page.getByRole('button', { name: '확인 요청', exact: true });
        for (let i = 0; i < 2; i += 1) {
          await req.click();
          await page.locator('[data-post-error]:not([hidden])', { hasText: '90점 미만' }).waitFor();
          assert.equal(await page.locator('[data-post-error]').textContent(), LOW_TEXT);
          assert.deepEqual(await page.locator('[data-check-report] [data-check-kind="roster_score"] [data-check-hit]').allTextContents(), ['명단 "중1 · 4명" 4째 줄: 최O민 85점']);
        }
        assert.equal(writes().length, 0, '90점 미만 줄이 있는데 저장 요청이 갔습니다');
        await page.locator('[data-post-error]').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, `roster-low-request-${width}.png`), fullPage: true });
        await checkScreen(page, `명단 90점 미만 확인 요청 ${width}`, width);
        // 줄을 지우면 요약이 따라 바뀌고 확인 요청이 된다
        const body = page.getByLabel('본문', { exact: true });
        await body.fill(rosterBody(OK3));
        assert.equal(await line.textContent(), '명단 3명 · 가린 이름 꼴 모두 맞음 · 90점 미만 0명');
        assert.equal(await line.getAttribute('data-state'), 'done');
        await rosterClearOfBar(page, line, `done ${width}`);
        if (!(await consent.isChecked())) await consent.check();
        await req.click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        assert.equal(writes().at(-1).body.status, 'pending');

        // 원장님: 확인 대기 글을 편집 화면에서 열어 85점 줄을 넣고 [고쳐서 공개] → 막힘(두 번 눌러도)
        const owner = await newPage(width);
        const t2 = { posts: [reviewRow(52, 'pending', { type: 'story', category: '내신 우수자', consent_confirmed: true, author_id: MANAGER.id, requested_by: MANAGER.id, requested_at: '2026-12-09T01:00:00Z', title: '가짜 시험 우수자 명단', summary: '가짜 시험 요약입니다.', body: rosterBody(OK3) })], events: [], results: [] };
        const olog = await mock(owner, ref, { admin: OWNER, tables: t2, counts: queueCounts(t2) });
        const owrites = () => olog.filter((l) => l.table === 'posts' && l.method === 'PATCH');
        await owner.goto(`${BASE}/admin/stories/#edit-52`);
        await owner.locator('[data-edit-roster-summary]').waitFor();
        // 명단 블록이 없는 본문이면 요약 줄이 숨는다
        await owner.getByLabel('본문', { exact: true }).fill('[가짜] 명단 없는 글입니다.');
        assert.equal(await owner.locator('[data-edit-roster-summary]').isVisible(), false);
        await owner.getByLabel('본문', { exact: true }).fill(rosterBody([...OK3, LOW]));
        assert.equal(await owner.locator('[data-edit-roster-summary]').textContent(), '명단 4명 · 가린 이름 꼴 모두 맞음 · 90점 미만 1명');
        const fix = owner.locator('[data-post-actions] button', { hasText: '고쳐서 공개' });
        for (let i = 0; i < 2; i += 1) {
          await fix.click();
          await owner.locator('[data-post-error]:not([hidden])', { hasText: '90점 미만' }).waitFor();
          assert.equal(await owner.locator('[data-post-error]').textContent(), LOW_TEXT);
        }
        assert.equal(owrites().length, 0, '원장님 [고쳐서 공개]가 90점 미만 줄로 지나갔습니다');
        await owner.screenshot({ path: path.join(OUT, `roster-low-fix-${width}.png`), fullPage: true });

        // 확인 대기 화면 [공개]: 요약 노란 표시 + 막는 줄(!) · 한 번 더 눌러도 막힘
        t2.posts[0].body = rosterBody([...OK3, LOW]);
        await owner.goto(`${BASE}/admin/review/#post-52`);
        await owner.locator('[data-review-check] [data-publish-check="blocked"]').waitFor();
        assert.equal(await owner.locator('[data-roster-summary]').textContent(), '명단 4명 · 가린 이름 꼴 모두 맞음 · 90점 미만 1명');
        assert.equal(await owner.locator('[data-review-check] [data-check-kind="roster_score"]').getAttribute('data-state'), 'bad');
        const pub = owner.getByRole('button', { name: '공개', exact: true });
        for (let i = 0; i < 2; i += 1) {
          await pub.click();
          await owner.locator('[data-post-error]:not([hidden])', { hasText: '90점 미만' }).waitFor();
          assert.equal(await owner.locator('[data-post-error]').textContent(), LOW_TEXT);
        }
        assert.equal(owrites().length, 0, '확인 화면 [공개]가 90점 미만 줄로 지나갔습니다');
        await owner.screenshot({ path: path.join(OUT, `roster-low-review-${width}.png`), fullPage: true });
        await checkScreen(owner, `명단 90점 미만 확인 화면 ${width}`, width);
      });
    }

    // 가린 꼴이 아닌 이름(김○현 · 김0현 · 김o현 · 남궁O수): 운영실 [확인 요청] · 원장님 [고쳐서 공개] 막힘(두 번 눌러도) · 문구 · 목록 · 콘솔에 이름 글자 없음.
    // 90점 미만 줄과 함께인데 이름이 가린 꼴이 아니면 점수 줄도 이름 대신 줄 자리. 임시저장은 된다.
    // [확인 요청] 목록은 실제로 돈 검사만 그린다(흐름 점검 3차 미확인 항목): 금지 문구 · 전화번호가 있으면 ✓ 가 아니라 걸림으로 보이고,
    // 막는 것은 docs/08 대로 이름 줄(명단 이름 · 90점 미만 · 사람 이름) — 금지 문구 · 개인정보는 [공개] 때 막는다.
    for (const width of [360, 1280]) {
      await scenario(`명단 가린 꼴 아닌 이름 ${width}px: 운영실 [확인 요청] · 원장님 [고쳐서 공개] 막힘(두 번) · 이름 글자 안 적음 · 확인 요청 목록은 실제 검사 결과`, async () => {
        const page = await newPage(width);
        const logs = consoleOf(page);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        const writes = () => log.filter((l) => l.table === 'posts' && (l.method === 'PATCH' || l.method === 'POST'));
        const kinds = () => page.locator('[data-check-report] [data-check-kind]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check-kind')}:${e.getAttribute('data-state')}`));
        await page.goto(`${BASE}/admin/stories/#new`);
        await page.getByLabel(/제목(?! 얹지)/).waitFor();
        await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 가짜 시험 우수자 명단');
        await page.getByLabel('분류').selectOption('내신 우수자');
        const body = page.getByLabel('본문', { exact: true });
        await page.getByLabel('본인·학부모 동의를 받았습니다.').check();
        const req = page.getByRole('button', { name: '확인 요청', exact: true });
        const err = page.locator('[data-post-error]');
        // 자주 틀리는 꼴 넷: 줄마다 막고 줄 자리만 보인다
        for (const bad of ['김○현', '김0현', '김o현', '남궁O수']) {
          await body.fill(rosterBody([OK3[0], [bad, '가짜중학교', '중1', '95'], ...OK3.slice(1)]));
          for (let i = 0; i < 2; i += 1) {
            await req.click();
            await page.locator('[data-post-error]:not([hidden])', { hasText: '가리지 않은 이름' }).waitFor();
            assert.equal(await err.textContent(), ROSTER_NAME_TEXT('중1 · 4명 2째 줄'), bad);
          }
          assert.deepEqual(await page.locator('[data-check-report] [data-check-kind="roster_name"] [data-check-hit]').allTextContents(), ['명단 "중1 · 4명" 2째 줄'], bad);
          await noNameIn(page, logs, bad);
        }
        assert.equal(writes().length, 0, '가린 꼴이 아닌 이름이 있는데 확인 요청이 갔습니다');
        assert.equal(await page.locator('[data-check-report] [data-check-kind="roster_name"] [data-check-note]').textContent(), ROSTER_NAME_NOTE);
        await err.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, `roster-name-request-${width}.png`), fullPage: true });
        await page.screenshot({ path: path.join(OUT, `roster-name-request-view-${width}.png`) });
        await checkScreen(page, `명단 이름 확인 요청 ${width}`, width);

        // 가린 꼴 아닌 이름 + 90점 미만 한 줄 + 금지 문구 · 전화번호: 목록은 실제 검사 결과(✓ 아님), 문구는 막는 명단 줄만, 점수 줄도 줄 자리
        await body.fill(`[가짜] 우리는 ${BEST}의 학원입니다. 문의 010-1234-5678\n\n${rosterBody([...OK3, ['라마바', '가짜중학교', '중1', '85']])}`);
        await req.click();
        await page.locator('[data-post-error]:not([hidden])', { hasText: '90점 미만' }).waitFor();
        assert.equal(await err.textContent(), `${ROSTER_NAME_TEXT('중1 · 4명 4째 줄')} 명단에 90점 미만 줄이 1개 있습니다(중1 · 4명 4째 줄 85점). 그 줄을 지우고 다시 눌러 주세요.`);
        const k = await kinds();
        for (const want of ['banned:bad', 'privacy:bad', 'roster_name:bad', 'roster_score:bad']) assert.ok(k.includes(want), `${want} 없음: ${k.join(', ')}`);
        assert.ok(!k.includes('banned:done') && !k.includes('privacy:done'), '돌지 않은(걸린) 검사를 ✓ 로 그렸습니다');
        assert.deepEqual(await page.locator('[data-check-report] [data-check-kind="roster_score"] [data-check-hit]').allTextContents(), ['명단 "중1 · 4명" 4째 줄: 85점']);
        await noNameIn(page, logs, '라마바');
        assert.equal(writes().length, 0);
        await page.locator('[data-check-report]').scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, `roster-request-truthful-${width}.png`) });
        // 임시저장은 된다(막는 검사는 공개 · 확인 요청 단추만)
        await page.getByRole('button', { name: '임시저장', exact: true }).click();
        await page.getByText('임시저장했습니다', { exact: false }).first().waitFor();
        assert.equal(writes().at(-1).body.status, 'draft');
        // 명단을 고치면(가린 꼴 · 90점 이상) 금지 문구 · 전화번호가 남아도 확인 요청은 간다 — docs/08: 다른 검사는 [공개] 때 막는다(원장님 확인 화면에서 걸림으로 보임)
        await body.fill(`[가짜] 우리는 ${BEST}의 학원입니다. 문의 010-1234-5678\n\n${rosterBody(OK3)}`);
        await req.click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        assert.equal(writes().at(-1).body.status, 'pending');

        // 원장님: 확인 대기 글을 편집 화면에서 열어 가린 꼴이 아닌 이름 줄을 넣고 [고쳐서 공개] → 막힘(두 번 눌러도)
        const owner = await newPage(width);
        const ologs = consoleOf(owner);
        const t2 = { posts: [reviewRow(53, 'pending', { type: 'story', category: '내신 우수자', consent_confirmed: true, author_id: MANAGER.id, requested_by: MANAGER.id, requested_at: '2026-12-09T01:00:00Z', title: '가짜 시험 우수자 명단', summary: '가짜 시험 요약입니다.', body: rosterBody(OK3) })], events: [], results: [] };
        const olog = await mock(owner, ref, { admin: OWNER, tables: t2, counts: queueCounts(t2) });
        await owner.goto(`${BASE}/admin/stories/#edit-53`);
        await owner.locator('[data-edit-roster-summary]').waitFor();
        await owner.getByLabel('본문', { exact: true }).fill(rosterBody([OK3[0], ['김○현', '가짜중학교', '중1', '95'], ...OK3.slice(1)]));
        assert.equal(await owner.locator('[data-edit-roster-summary]').textContent(), '명단 4명 · 가린 이름 꼴 안 맞음 1건 · 90점 미만 0명');
        const fix = owner.locator('[data-post-actions] button', { hasText: '고쳐서 공개' });
        for (let i = 0; i < 2; i += 1) {
          await fix.click();
          await owner.locator('[data-post-error]:not([hidden])', { hasText: '가리지 않은 이름' }).waitFor();
          assert.equal(await owner.locator('[data-post-error]').textContent(), ROSTER_NAME_TEXT('중1 · 4명 2째 줄'));
        }
        assert.equal(olog.filter((l) => l.table === 'posts' && l.method === 'PATCH').length, 0, '원장님 [고쳐서 공개]가 가린 꼴이 아닌 이름으로 지나갔습니다');
        await noNameIn(owner, ologs, '김○현');
        await owner.locator('[data-post-error]').scrollIntoViewIfNeeded();
        await owner.screenshot({ path: path.join(OUT, `roster-name-fix-${width}.png`) });
        await checkScreen(owner, `명단 이름 고쳐서 공개 ${width}`, width);
      });
    }

    // 명단 점수 칸이 0~100 숫자가 아님("85점" · 빈 칸 · "구십"): 90점 하한을 비켜 가지 못하게 [확인 요청]을 막는다(두 번 눌러도 — 서버 수신 함수 bad_score 와 같은 판정).
    // 편집 요약 줄에 "점수 숫자 아님 n건"이 붙고 노란 줄(경고 색)로 바뀐다. 명단 이름 칸에 호칭 · 조사를 붙인 이름("김민현 학생")은 사람 이름 줄에 나오지 않고 roster_name 줄 자리로만 막힌다.
    for (const width of [360, 1280]) {
      await scenario(`명단 점수 숫자 아님 · 이름 칸 호칭 ${width}px: "85점" · 빈 칸 · "구십" [확인 요청] 막힘(두 번) · 요약 줄 노란 표시 · "김민현 학생"은 사람 이름 줄에 안 나옴`, async () => {
        const page = await newPage(width);
        const logs = consoleOf(page);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        const writes = () => log.filter((l) => l.table === 'posts' && (l.method === 'PATCH' || l.method === 'POST'));
        const kinds = () => page.locator('[data-check-report] [data-check-kind]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check-kind')}:${e.getAttribute('data-state')}`));
        await page.goto(`${BASE}/admin/stories/#new`);
        await page.getByLabel(/제목(?! 얹지)/).waitFor();
        await page.getByLabel(/제목(?! 얹지)/).fill('가짜 시험 우수자 명단');
        await page.getByLabel('분류').selectOption('내신 우수자');
        const body = page.getByLabel('본문', { exact: true });
        await page.getByLabel('본인·학부모 동의를 받았습니다.').check();
        const req = page.getByRole('button', { name: '확인 요청', exact: true });
        const err = page.locator('[data-post-error]');
        const line = page.locator('[data-edit-roster-summary]');
        const BAD_TEXT = (shown) => `명단에 점수가 숫자가 아닌 줄이 1개 있습니다(${shown}). 점수 칸에는 0~100 숫자만 적어 주세요(예: 95.5).`;
        for (const [score, shown] of [['85점', '최O민 점수 숫자 아님'], ['', '최O민 점수 빈 칸'], ['구십', '최O민 점수 숫자 아님']]) {
          await body.fill(rosterBody([...OK3, ['최O민', '가짜중학교', '중1', score]]));
          assert.equal(await line.textContent(), '명단 4명 · 가린 이름 꼴 모두 맞음 · 90점 미만 0명 · 점수 숫자 아님 1건', score);
          assert.equal(await line.getAttribute('data-state'), 'warn');
          for (let i = 0; i < 2; i += 1) {
            await req.click();
            await page.locator('[data-post-error]:not([hidden])', { hasText: '숫자가 아닌' }).waitFor();
            assert.equal(await err.textContent(), BAD_TEXT(shown), score);
          }
          assert.deepEqual(await page.locator('[data-check-report] [data-check-kind="roster_score"] [data-check-hit]').allTextContents(), [`명단 "중1 · 4명" 4째 줄: ${shown}`], score);
        }
        assert.equal(writes().length, 0, '숫자가 아닌 점수 줄이 있는데 확인 요청이 갔습니다');
        // 요약 줄 경고 색: 왼쪽 노란 띠(done 일 때는 없음)
        const border = () => line.evaluate((el) => getComputedStyle(el).borderLeftWidth);
        assert.equal(await border(), '4px');
        await line.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, `roster-bad-score-summary-${width}.png`) });
        await err.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, `roster-bad-score-request-${width}.png`) });
        await checkScreen(page, `명단 점수 숫자 아님 ${width}`, width);

        // 이름 칸에 호칭 · 조사: roster_name 줄 자리로만 막히고 사람 이름 줄(person_name)에는 낱말이 없다
        await body.fill(rosterBody([OK3[0], ['김민현 학생', '가짜중학교', '중1', '95'], ['서연이가', '가짜중학교', '중1', '95']]));
        assert.equal(await line.textContent(), '명단 3명 · 가린 이름 꼴 안 맞음 2건 · 90점 미만 0명');
        for (let i = 0; i < 2; i += 1) {
          await req.click();
          await page.locator('[data-post-error]:not([hidden])', { hasText: '가리지 않은 이름' }).waitFor();
        }
        assert.equal(await err.textContent(), `명단에 가리지 않은 이름이 2개 있습니다(중1 · 3명 2째 줄, 중1 · 3명 3째 줄). ${ROSTER_NAME_FIX}`);
        const k = await kinds();
        assert.ok(k.includes('roster_name:bad'), k.join(', '));
        assert.equal(await page.locator('[data-check-report] [data-check-kind="person_name"] [data-check-hit], [data-check-report] [data-name-hit]').count(), 0, '명단 이름 칸이 사람 이름 줄에 나왔습니다');
        for (const w of ['김민현', '서연']) await noNameIn(page, logs, w);
        assert.equal(writes().length, 0);

        // 고치면 노란 띠가 사라지고 요청이 간다
        await body.fill(rosterBody(OK3));
        assert.equal(await line.getAttribute('data-state'), 'done');
        assert.equal(await border(), '0px');
        await req.click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        assert.equal(writes().at(-1).body.status, 'pending');
      });
    }

    // 본문에 넣지 않은 사진(사진 칸 도움말 "넣지 않은 사진은 본문 아래에 순서대로 붙습니다" — 흐름 검수 1217 #4):
    // ① 운영실 글 편집 [미리보기] ② 원장님 확인 화면 미리보기 ③ 방문자 대체 주소(view/?no=) 셋 다 본문 아래에 같은 순서, 본문에 넣은 장은 본문에만 한 번.
    const galleryImage = (i) => ({ url: `https://example.test/g${i}.webp`, alt: `[가짜] 사진 ${i}`, width: 1600, height: 1200 });
    const GALLERY_CASES = [
      { key: 'one', body: '[가짜] 본문 한 줄입니다.', n: 1, inBody: [], below: [1] },
      { key: 'three', body: '[가짜] 본문 한 줄입니다.', n: 3, inBody: [], below: [1, 2, 3] },
      { key: 'part', body: '[가짜] 첫 줄입니다.\n\n[이미지 2]\n\n[가짜] 끝 줄입니다.', n: 3, inBody: [2], below: [1, 3] },
    ];
    const galleryRow = (id, type, c, status) => {
      const images = Array.from({ length: c.n }, (_, i) => galleryImage(i + 1));
      return reviewRow(id, status, {
        type,
        category: type === 'story' ? '센터 이모저모' : null,
        title: `[가짜] 사진 ${c.n}장 글`,
        body: c.body,
        images,
        // 센터 이야기 사진은 가리기를 거친 장만(template-gate.ts photoGate) — 가리기 기록이 있는 장으로 둔다
        template_data: type === 'story' ? { photo_checks: images.map((img) => ({ url: img.url, faces: 0, boxes: 0, auto: 0, none: true })) } : null,
        requested_at: status === 'pending' ? '2026-12-05T01:00:00Z' : null,
        requested_by: status === 'pending' ? MANAGER.id : null,
        published_at: status === 'published' ? '2026-12-05T01:00:00Z' : null,
      });
    };
    /** 다 그린 글 칸([data-post-article])의 본문 · 본문 아래 사진 주소(순서대로) */
    const drawnImages = async (scope) => {
      const article = scope.locator('[data-post-article]:not([aria-busy="true"])');
      await article.waitFor({ timeout: 15_000 });
      return article.evaluate((root) => {
        const urls = (sel) => [...root.querySelectorAll(sel)].map((img) => (img.getAttribute('src') ?? '').replace(/^.*\/(g\d)\.webp.*$/, '$1'));
        return { body: urls('[data-f="body"] img'), below: urls('[data-f="gallery"] img'), tail: urls('[data-f="tail"] img') };
      });
    };
    const want = (c) => ({ body: c.inBody.map((i) => `g${i}`), below: c.below.map((i) => `g${i}`), tail: [] });
    /** 캡처에서 사진이 보이게: example.test 사진 주소는 저장소의 사진 한 장으로 답한다 */
    const photoFile = readFileSync(path.join(ROOT, 'public', 'img', 'center-c1-480.webp'));
    const withPhotos = (page) => page.route('https://example.test/**', (route) => route.fulfill({ status: 200, contentType: 'image/webp', body: photoFile }));
    for (const width of [360, 1280]) {
      await scenario(`본문에 넣지 않은 사진 ${width}px 새 공지: 사진 1장 올리고 [본문에 넣기] 없이 [미리보기] · [확인 요청] → 원장님 확인 화면 미리보기에서도 본문 아래`, async () => {
        // 흐름 검수 1217 #4 재현 순서 그대로(새 공지 · 틀 없음 · 사진 1장 · 본문에 넣지 않음)
        const page = await newPage(width);
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        await page.goto(`${BASE}/admin/notices/#new`);
        await page.getByLabel(/제목(?! 얹지)/).waitFor();
        await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 3월 센터 운영 안내');
        await page.getByLabel('본문', { exact: true }).fill('[가짜] 3월 수업 운영 일정을 안내합니다. 정상 수업으로 진행합니다.');
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
        await page.getByLabel('사진 고르기(여러 장)').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
        // 공지 사진도 가리기 화면을 거친다(원장님 요구 2026-12-22)
        await waitMask(page);
        await confirmMask(page);
        await page.getByLabel('1번 사진 설명').fill('[가짜] 교실 사진');
        assert.doesNotMatch(await page.getByLabel('본문', { exact: true }).inputValue(), /\[이미지/, '본문에 넣지 않았는데 [이미지] 줄이 있습니다');
        await page.getByRole('button', { name: '미리보기' }).click();
        const edit = await drawnImages(page.frameLocator('[data-preview-dialog] [data-preview-frame]'));
        assert.deepEqual([edit.body.length, edit.below.length, edit.tail.length], [0, 1, 0], `글쓰기 미리보기 ${JSON.stringify(edit)}`);
        await page.getByRole('button', { name: '닫기' }).click();
        await page.getByRole('button', { name: '확인 요청', exact: true }).click();
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        const saved = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
        assert.equal(saved.images.length, 1);
        await page.context().close();

        const owner = await newPage(width);
        await mock(owner, ref, { admin: OWNER, tables: { posts: [reviewRow(9310, 'pending', { ...saved, id: 9310, requested_at: '2026-12-05T01:00:00Z', requested_by: MANAGER.id })] } });
        await owner.goto(`${BASE}/admin/review/#post-9310`);
        await owner.locator('[data-preview-pane] iframe').waitFor();
        const review = await drawnImages(owner.frameLocator('[data-preview-pane] [data-preview-frame]'));
        assert.deepEqual([review.body.length, review.below.length, review.tail.length], [0, 1, 0], `확인 화면 미리보기 ${JSON.stringify(review)}`);
        assert.equal(await owner.frameLocator('[data-preview-pane] [data-preview-frame]').locator('[data-f="gallery"] img').getAttribute('src'), saved.images[0].url);
        await owner.context().close();
      });

      for (const [type, path0] of [['notice', 'notices'], ['story', 'stories']]) {
        await scenario(`본문에 넣지 않은 사진 ${width}px ${type}: 1장 · 3장 · 일부만 넣음 — 글 편집 미리보기 · 확인 화면 미리보기 · 방문자 화면 모두 본문 아래(중복 없음)`, async () => {
          for (const [k, c] of GALLERY_CASES.entries()) {
            const id = 9300 + k;
            const at = `${type} ${c.key} ${width}`;
            // ① 운영실 글 편집(임시저장 글) [미리보기]
            {
              const page = await newPage(width);
              await mock(page, ref, { admin: MANAGER, tables: { posts: [galleryRow(id, type, c, 'draft')] } });
              await withPhotos(page);
              await page.goto(`${BASE}/admin/${path0}/#edit-${id}`);
              await page.getByLabel(/제목(?! 얹지)/).waitFor();
              await page.getByRole('button', { name: '미리보기' }).click();
              assert.deepEqual(await drawnImages(page.frameLocator('[data-preview-dialog] [data-preview-frame]')), want(c), `${at} 글 편집 미리보기`);
              if (width === 360 && c.key === 'part') await page.screenshot({ path: path.join(OUT, `gallery-${type}-edit-preview-360.png`) });
              await page.context().close();
            }
            // ② 원장님 확인 화면 미리보기
            {
              const page = await newPage(width);
              await mock(page, ref, { admin: OWNER, tables: { posts: [galleryRow(id, type, c, 'pending')] } });
              await withPhotos(page);
              await page.goto(`${BASE}/admin/review/#post-${id}`);
              await page.locator('[data-preview-pane] iframe').waitFor();
              assert.deepEqual(await drawnImages(page.frameLocator('[data-preview-pane] [data-preview-frame]')), want(c), `${at} 확인 화면 미리보기`);
              if (width === 360 && (c.key === 'part' || c.key === 'one')) {
                // 보고용: 확인 화면 미리보기 틀 높이(고정 높이 — 안을 내려야 본문 아래 사진이 보인다) · 처음 화면 · 안을 내린 화면
                const box = await page.locator('[data-preview-pane]').evaluate((pane) => {
                  const wrap = pane.querySelector('.adm-preview-wrap');
                  const frame = pane.querySelector('iframe');
                  const doc = frame.contentDocument;
                  const g = doc.querySelector('[data-f="gallery"]');
                  return { wrap: Math.round(wrap.getBoundingClientRect().height), frame: Math.round(frame.getBoundingClientRect().height), doc: doc.documentElement.scrollHeight, galleryTop: Math.round(g.getBoundingClientRect().top) };
                });
                console.log(`  [미리보기 틀 360 ${type} ${c.key}] ${JSON.stringify(box)}`);
                await page.locator('[data-preview-pane]').scrollIntoViewIfNeeded();
                await page.screenshot({ path: path.join(OUT, `gallery-${type}-${c.key}-review-top-360.png`) });
                await page.frameLocator('[data-preview-pane] [data-preview-frame]').locator('[data-f="gallery"]').scrollIntoViewIfNeeded();
                await page.screenshot({ path: path.join(OUT, `gallery-${type}-${c.key}-review-360.png`) });
              }
              await page.context().close();
            }
            // ③ 방문자 대체 주소(정적 글이 아닌 번호)
            {
              const page = await newPage(width);
              await mock(page, ref, { admin: OWNER, tables: { posts: [galleryRow(id, type, c, 'published')] } });
              await withPhotos(page);
              await page.goto(`${BASE}/songdo/${path0}/view/?no=${id}`);
              assert.deepEqual(await drawnImages(page), want(c), `${at} 방문자 화면`);
              if (width === 360 && c.key === 'part') {
                await page.locator('[data-f="gallery"]').scrollIntoViewIfNeeded();
                await page.screenshot({ path: path.join(OUT, `gallery-${type}-visitor-360.png`) });
              }
              await page.context().close();
            }
          }
        });
      }
    }

    await scenario('공개 버튼 자동 검사: 대괄호를 확인한 뒤 금지 문구를 넣으면 다시 막힘(편집 화면)', async () => {
      const page = await newPage(390);
      const t = QUEUE();
      t.posts.push(reviewRow(26, 'pending', { title: '[안내] 가짜 시험: 김포 수업', body: '가짜 시험 본문입니다.', requested_at: '2026-12-06T02:00:00Z' }));
      const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
      await page.goto(`${BASE}/admin/notices/?from=review#edit-26`);
      await page.getByRole('button', { name: '고쳐서 공개' }).waitFor();
      await page.getByRole('button', { name: '고쳐서 공개' }).click();
      await page.locator('[data-check-report] [data-publish-check="confirm"]').waitFor();
      await page.locator('textarea[data-field="body"]').fill(`가짜 시험 본문입니다. 지역 ${BEST} 학원입니다.`);
      await page.getByRole('button', { name: '고쳐서 공개' }).click();
      await page.locator('[data-check-report] [data-publish-check="blocked"]').waitFor();
      assert.equal(await page.locator('[data-post-error]').textContent(), '자동 검사에 걸려 공개하지 않았습니다. 걸린 문장을 고친 뒤 다시 누르세요.');
      await page.getByRole('button', { name: '고쳐서 공개' }).click();
      await page.locator('[data-check-report] [data-publish-check="blocked"]').waitFor();
      assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '금지 문구가 있는데 공개되었습니다');
    });

    // ── 공개 상태가 되는(또는 공개 상태로 남는) 저장 길마다 같은 자동 검사: 금지 문구 · 전화번호면 막고 요청을 보내지 않음 ──
    const BLOCKED = '자동 검사에 걸려 공개하지 않았습니다. 걸린 문장을 고친 뒤 다시 누르세요.';
    const PHONE = '010-1234-5678';
    const patchesOf = (log) => log.filter((l) => l.method === 'PATCH');

    // insert(POST) 길도 막힘 시험: PATCH 만 세면 새 줄을 넣는 길은 잡지 못한다(2단계 채점 2026-12-07 약점 1). POST · PATCH 를 모두 센다.
    const writesOf = (log) => log.filter((l) => (l.method === 'POST' || l.method === 'PATCH') && l.table !== 'storage');
    await scenario('저장 길 insert(원장님): 새 글 [공개] · 임시저장 글 편집 [공개] — 금지 문구 · 전화번호면 막힘(POST · PATCH 0건)', async () => {
      const page = await newPage(360);
      const draft = reviewRow(31, 'draft', { type: 'admission', center_id: null, category: '과학고', title: '가짜 시험 임시저장 입시정보', body: '가짜 시험 본문.' });
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [draft], events: [] } });

      // 새 글 바로 [공개](insert)
      await page.goto(`${BASE}/admin/admission/#new`);
      await page.getByLabel(/제목(?! 얹지)/).fill(`가짜 시험 ${BEST} 입시정보`);
      await page.getByLabel('분류').selectOption('과학고');
      await page.getByLabel('본문', { exact: true }).fill(`가짜 시험 본문. 문의 ${PHONE}`);
      for (let i = 0; i < 2; i += 1) {
        await page.getByRole('button', { name: '공개', exact: true }).click();
        await page.locator('[data-check-report] [data-publish-check="blocked"]').waitFor();
        assert.equal(await page.locator('[data-post-error]').textContent(), BLOCKED);
        assert.deepEqual(writesOf(log), [], `새 글 [공개]가 검사 없이 요청을 보냈습니다(${i + 1}번째 누름)`);
      }
      const kinds = await page.locator('[data-check-report] [data-check-kind]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check-kind')}:${e.getAttribute('data-state')}`));
      assert.deepEqual(kinds, ['banned:bad', 'privacy:bad', 'placeholder:done']);

      // 임시저장 글 편집 화면에서 바로 [공개](update)
      await page.goto(`${BASE}/admin/admission/#edit-31`);
      await page.reload();
      await page.getByLabel('본문', { exact: true }).fill(`가짜 시험 본문. 문의 ${PHONE}`);
      await page.getByRole('button', { name: '공개', exact: true }).click();
      await page.locator('[data-check-report] [data-publish-check="blocked"]').waitFor();
      assert.deepEqual(writesOf(log), [], '임시저장 글 [공개]가 전화번호를 공개했습니다');

      // 새 설명회 바로 [공개]: 5단계부터 설명회는 글 만들기(설명회·간담회 틀)로만 만든다 — 장소 · 대상 금지 문구 · 전화번호 막힘은 event.e2e.mjs
    });

    await scenario('저장 길 설명회(원장님): 확인 대기 [공개](상태만, 지금 내용 검사) · [고쳐서 공개] · 공개 일정 [고쳐서 공개] 금지 문구 · 전화번호 막힘 · 대괄호만이면 확인', async () => {
      const page = await newPage(360);
      const rows = [
        evRow({ id: 'ev-p', status: 'pending', title: '가짜 시험 설명회', body: `가짜 시험 내용. 지역 ${BEST} 학원입니다.`, requested_at: '2026-12-06T01:00:00Z' }),
        evRow({ id: 'ev-v', status: 'published', is_visible: true, title: '가짜 시험 공개 설명회', location: '가짜 시험 장소', body: '가짜 시험 내용.', published_at: '2026-12-05T01:00:00Z' }),
      ];
      const log = await mock(page, ref, { admin: OWNER, tables: { events: rows } });
      await page.goto(`${BASE}/admin/events/#edit-ev-p`);
      let dialog = page.locator('dialog[open]');
      await dialog.waitFor();
      await dialog.getByRole('button', { name: '공개', exact: true }).click();
      await dialog.locator('.adm-form__error').getByText(BLOCKED, { exact: false }).waitFor();
      assert.equal(patchesOf(log).length, 0, '확인 대기 [공개]가 금지 문구를 공개했습니다');
      await dialog.getByLabel('내용').fill('가짜 시험 내용.');
      await dialog.getByLabel('장소').fill(`가짜 시험 장소 ${PHONE}`);
      await dialog.getByRole('button', { name: '고쳐서 공개' }).click();
      await dialog.locator('.adm-form__error').getByText(BLOCKED, { exact: false }).waitFor();
      assert.ok((await dialog.locator('.adm-form__error').textContent()).includes('전화번호 모양입니다.'));
      assert.equal(patchesOf(log).length, 0, '[고쳐서 공개]가 전화번호를 공개했습니다');
      await dialog.getByRole('button', { name: '취소' }).click();

      // 공개 중인 일정 [고쳐서 공개]: 금지 문구 막힘 → 대괄호만이면 확인 → 한 번 더 누르면 공개
      await page.goto(`${BASE}/admin/events/#edit-ev-v`);
      await page.reload();
      dialog = page.locator('dialog[open]');
      await dialog.waitFor();
      assert.deepEqual(await dialog.locator('.adm-dialog__footer button').allTextContents(), ['내리기', '고쳐서 공개', '취소', '지우기']);
      await dialog.getByLabel(/제목(?! 얹지)/).fill(`가짜 시험 ${BEST} 설명회`);
      await dialog.getByRole('button', { name: '고쳐서 공개' }).click();
      await dialog.locator('.adm-form__error').getByText(BLOCKED, { exact: false }).waitFor();
      assert.equal(patchesOf(log).length, 0, '공개 일정 [고쳐서 공개]가 금지 문구를 저장했습니다');
      await dialog.getByLabel(/제목(?! 얹지)/).fill('[안내] 가짜 시험 설명회');
      await dialog.getByRole('button', { name: '고쳐서 공개' }).click();
      await dialog.locator('.adm-form__error').getByText(CONFIRM, { exact: false }).waitFor();
      assert.equal(patchesOf(log).length, 0, '대괄호 첫 누름에 저장되었습니다');
      await dialog.getByRole('button', { name: '고쳐서 공개' }).click();
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      const fix = patchesOf(log).pop();
      assert.deepEqual([fix.table, fix.body.status, fix.body.title], ['events', 'published', '[안내] 가짜 시험 설명회']);
    });

    await scenario('저장 길 글(원장님): 공개 글 [고쳐서 공개]에 금지 문구 · 전화번호를 넣으면 막힘(요청 없음)', async () => {
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: REVIEW_ROWS() } });
      await page.goto(`${BASE}/admin/notices/#edit-13`);
      await page.getByRole('button', { name: '고쳐서 공개' }).waitFor();
      for (const body of [`가짜 시험 본문. 지역 ${BEST} 학원입니다.`, `가짜 시험 본문. 문의 ${PHONE}`]) {
        await page.locator('textarea[data-field="body"]').fill(body);
        for (let i = 0; i < 2; i += 1) {
          await page.getByRole('button', { name: '고쳐서 공개' }).click();
          await page.locator('[data-check-report] [data-publish-check="blocked"]').waitFor();
          assert.equal(await page.locator('[data-post-error]').textContent(), BLOCKED);
          assert.equal(patchesOf(log).length, 0, `공개 글 고치기가 검사 없이 저장되었습니다: ${body}`);
        }
      }
    });

    // ── 360px: 안내 · 확인 문구는 고정 줄 밖(본문 쪽, 버튼 바로 위)에 나오고 고정 줄은 버튼만 담는다 ──
    const barOnly = async (page, label) => {
      const bar = page.locator('[data-post-actions]');
      assert.equal(await bar.locator('p, [data-post-error], [data-autosave], [data-check-report]').count(), 0, `${label}: 고정 줄 안에 문구가 있습니다`);
      const barH = (await bar.boundingBox()).height;
      assert.ok(barH <= 844 * 0.2, `${label}: 고정 줄 높이 ${Math.round(barH)}px(상한 ${Math.round(844 * 0.2)}px)`);
      const err = page.locator('[data-post-notes] [data-post-error]');
      assert.equal(await err.isVisible(), true, `${label}: 문구가 본문 쪽에 없습니다`);
      // 문구가 고정 줄에 가리지 않고 화면 안에 보임
      const box = await err.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, barTop: document.querySelector('[data-post-actions]').getBoundingClientRect().top };
      });
      assert.ok(box.top >= 0 && box.bottom <= box.barTop + 1, `${label}: 문구가 고정 줄에 가립니다 ${JSON.stringify(box)}`);
      return Math.round(barH);
    };
    await scenario('360px 글 편집(버튼 넷): 초점 받은 입력 칸이 아래 고정 줄에 겹치지 않음(본문 칸 포함)', async () => {
      const page = await newPage(360);
      const t = QUEUE();
      t.posts.push(reviewRow(24, 'pending', { title: '[안내] 가짜 시험: 송도 겨울 방학 수업', body: '가짜 시험 본문입니다.', requested_at: '2026-12-06T02:00:00Z' }));
      await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
      await page.goto(`${BASE}/admin/notices/?from=review#edit-24`);
      await page.getByRole('button', { name: '고쳐서 공개' }).waitFor();
      assert.equal(await page.locator('[data-post-actions] button').count(), 4, '버튼 넷 화면이 아닙니다');
      const fields = page.locator('form input:not([type=checkbox]):not([type=file]):not([type=hidden]), form textarea, form select');
      const n = await fields.count();
      const overlaps = [];
      for (let i = 0; i < n; i += 1) {
        const f = fields.nth(i);
        if (!(await f.isVisible())) continue;
        await page.evaluate(() => window.scrollTo(0, 0));
        await f.focus();
        await page.waitForTimeout(120);
        const box = await f.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { id: el.getAttribute('data-field') || el.id, top: Math.round(r.top), bottom: Math.round(r.bottom), barTop: Math.round(document.querySelector('[data-post-actions]').getBoundingClientRect().top) };
        });
        if (box.top < 0 || box.bottom > box.barTop) overlaps.push(box);
      }
      assert.deepEqual(overlaps, [], '초점 받은 칸이 고정 줄에 겹치거나 화면 위로 넘어갑니다');
      await page.getByLabel('본문', { exact: true }).focus();
      await page.waitForTimeout(120);
      await page.screenshot({ path: path.join(OUT, 'edit-pending-360-focus.png') });
    });

    await scenario('저장 길 확인 대기 화면 [공개]: 일정(내용 칸) · 실적(학교 칸)에 금지 문구 · 전화번호면 검사 칸에 걸린 문장 · 공개 막힘', async () => {
      const page = await newPage(360);
      const t = QUEUE();
      t.events[0].body = `가짜 시험 안내. 지역 ${BEST} 학원입니다.`;
      t.results[0].school = `가짜 시험 학교 ${PHONE}`;
      const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
      for (const [hash, kinds, line] of [
        ['event-ev-q1', ['banned:bad', 'privacy:done', 'placeholder:done'], `내용: "지역 ${BEST} 학원입니다." — ${BEST} · `],
        ['result-res-q1', ['banned:done', 'privacy:bad', 'placeholder:done'], `학교: "가짜 시험 학교 ${PHONE}" — ${PHONE} · 전화번호 모양입니다.`],
      ]) {
        await page.goto(`${BASE}/admin/review/#${hash}`);
        await page.reload();
        await page.locator('[data-review-check] [data-publish-check="blocked"]').waitFor();
        assert.deepEqual(await page.locator('[data-review-check] [data-check-kind]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check-kind')}:${e.getAttribute('data-state')}`)), kinds, hash);
        const lines = await page.locator('[data-review-check] [data-check-hit]').allTextContents();
        assert.ok(lines.some((l) => l.startsWith(line)), `${hash}: ${lines.join('\n')}`);
        for (let i = 0; i < 2; i += 1) {
          await page.getByRole('button', { name: '공개', exact: true }).click();
          assert.equal(await page.locator('[data-post-error]').textContent(), BLOCKED);
          assert.equal(patchesOf(log).length, 0, `${hash}: 검사에 걸렸는데 공개되었습니다`);
        }
        // 이름 검사를 돌리지 않는 일정 · 실적: [공개]로 목록을 다시 그려도 "사람 이름" 줄이 없다(#186 채점 막는 문제 1)
        assert.equal(await page.locator('[data-review-check] [data-check-kind="person_name"]').count(), 0, `${hash}: 이름 검사를 안 했는데 사람 이름 줄`);
        assert.deepEqual(await page.locator('[data-review-check] [data-check-kind]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check-kind')}:${e.getAttribute('data-state')}`)), kinds, `${hash} 공개 누른 뒤`);
        await barOnly(page, `${hash} 막힘`);
      }
    });

    await scenario('360px 고정 버튼 줄: 글 확인(막힘 · 확인) · 글 편집(막힘 · 확인)에서 문구는 줄 밖, 줄 높이 상한', async () => {
      const page = await newPage(360);
      const t = QUEUE();
      t.posts.push(reviewRow(24, 'pending', { title: '[안내] 가짜 시험: 송도 겨울 방학 수업', body: '가짜 시험 본문입니다.', requested_at: '2026-12-06T02:00:00Z' }));
      await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
      const heights = {};
      await page.goto(`${BASE}/admin/review/#post-23`);
      await page.locator('[data-publish-check="blocked"]').waitFor();
      await page.getByRole('button', { name: '공개', exact: true }).click();
      heights['글 확인 막힘'] = await barOnly(page, '글 확인 막힘');
      await page.screenshot({ path: path.join(OUT, 'bar-review-blocked-360.png') });
      await page.goto(`${BASE}/admin/review/#post-24`);
      await page.locator('[data-review-check] [data-publish-check="confirm"]').waitFor();
      await page.getByRole('button', { name: '공개', exact: true }).click();
      await page.locator('[data-post-error]').getByText(CONFIRM).waitFor();
      heights['글 확인 대괄호 확인'] = await barOnly(page, '글 확인 대괄호 확인');
      await page.screenshot({ path: path.join(OUT, 'bar-review-confirm-360.png') });
      await page.goto(`${BASE}/admin/notices/?from=review#edit-23`);
      await page.getByRole('button', { name: '고쳐서 공개' }).click();
      await page.locator('[data-check-report] [data-publish-check="blocked"]').waitFor();
      heights['글 편집 막힘'] = await barOnly(page, '글 편집 막힘');
      await page.screenshot({ path: path.join(OUT, 'bar-edit-blocked-360.png') });
      await page.goto(`${BASE}/admin/notices/?from=review#edit-24`);
      await page.reload();
      await page.getByRole('button', { name: '고쳐서 공개' }).click();
      await page.locator('[data-check-report] [data-publish-check="confirm"]').waitFor();
      heights['글 편집 대괄호 확인'] = await barOnly(page, '글 편집 대괄호 확인');
      await page.screenshot({ path: path.join(OUT, 'bar-edit-confirm-360.png') });
      console.log(`    360px 고정 줄 높이: ${JSON.stringify(heights)}`);
    });

    await scenario('확인 대기 원장님: 돌려보내기(사유) · 일정 공개(상태만) · 옛 실적 공개(is_visible, 공개만)', async () => {
      const page = await newPage(390);
      const t = QUEUE();
      const log = await mock(page, ref, { admin: OWNER, tables: t, counts: queueCounts(t), filterState: true });
      await page.goto(`${BASE}/admin/review/#post-22`);
      await page.locator('[data-publish-check]').waitFor();
      await page.locator('[data-return-field] summary').click();
      await page.getByLabel('사유 한 줄').fill('  [가짜] 사진 설명을 넣어 주세요 ');
      await page.getByRole('button', { name: '돌려보내기' }).click();
      await page.waitForURL(/\/admin\/review\/#?$/);
      const back = log.filter((l) => l.method === 'PATCH').pop();
      assert.deepEqual(back.body, { status: 'draft', return_reason: '[가짜] 사진 설명을 넣어 주세요' });

      await page.goto(`${BASE}/admin/review/#event-ev-q1`);
      await page.locator('[data-review-fields]').waitFor();
      assert.equal(await page.locator('.adm-h1').textContent(), '일정 확인');
      assert.deepEqual(await page.locator('[data-post-actions] .adm-btn').allTextContents(), ['돌려보내기', '고쳐서 공개', '공개']);
      await page.getByRole('button', { name: '공개', exact: true }).click();
      await page.waitForURL(/\/admin\/review\/#?$/);
      const ev = log.filter((l) => l.method === 'PATCH').pop();
      assert.equal(ev.table, 'events');
      assert.deepEqual(ev.body, { status: 'published' });

      await page.goto(`${BASE}/admin/review/#result-res-q1`);
      await page.locator('[data-review-fields]').waitFor();
      // 옛 실적 표(results)는 공개만: /admin/results/ 가 9단계 학생별 줄 화면으로 바뀌어 옛 줄을 고치는 화면이 없다
      assert.deepEqual(await page.locator('[data-post-actions] .adm-btn').allTextContents(), ['공개'], '옛 실적은 돌려보내기 · 고쳐서 공개 없음');
      await page.getByRole('button', { name: '공개', exact: true }).click();
      await page.waitForURL(/\/admin\/review\/#?$/);
      const res = log.filter((l) => l.method === 'PATCH').pop();
      assert.equal(res.table, 'results');
      assert.deepEqual(res.body, { is_visible: true });
      await page.getByText('확인을 기다리는 글이 없습니다.').or(page.locator('[data-queue-item]').first()).waitFor();
      assert.deepEqual(await page.locator('[data-chip]').allTextContents(), ['전체 2', '공지사항 2', '센터 이야기 0', '일정 0', '실적 0']);
    });

    for (const width of [360, 1440]) {
      await scenario(`운영실 대시보드 ${width}px: 자기 센터 확인 대기 · 돌려보냄 건수, 확인 대기 메뉴·화면 없음`, async () => {
        const page = await newPage(width);
        const log = await mock(page, ref, {
          admin: MANAGER,
          counts: {
            inquiries: 3,
            // 설명회·간담회 짝(template=eq.event_notice)은 0건 — 짝 빼기는 event.e2e.mjs 가 본다
            posts: (s) => (s.includes('template=eq.event_notice') || !s.includes('type=eq.notice') ? 0 : s.includes('status=eq.pending') ? 2 : s.includes('return_reason=not.is.null') ? 1 : 0),
            events: (s) => (s.includes('status=eq.pending') ? 1 : 0),
            results: (s) => (s.includes('is_visible=eq.false') ? 1 : 0),
          },
        });
        await page.goto(`${BASE}/admin/`);
        await page.locator('[data-stat="돌려보냄"]').waitFor();
        assert.deepEqual(
          await page.locator('.adm-stat').evaluateAll((els) => els.map((e) => `${e.querySelector('.adm-stat__label').textContent} ${e.querySelector('.adm-stat__value').textContent}`)),
          ['새 예약 3건', '확인 대기 4건', '돌려보냄 1건'],
        );
        // 내가 쓴 글이 있는지(처음 온 직원 안내 — first-day.e2e.mjs)는 센터 건수가 아니다
        const heads = log.filter((l) => l.method === 'HEAD' && l.table !== 'inquiries' && !l.search.includes('author_id='));
        assert.equal(heads.length, 9, '종류별 건수(공지 · 이야기 · 일정 · 옛 실적 + 짝)');
        assert.ok(heads.every((l) => l.search.includes('center_id=eq.songdo')), '자기 센터 조건이 없는 건수 조회');
        assert.equal(await page.locator('[data-review-count]').count(), 0, '운영실 메뉴에 확인 대기');
        assert.equal(await page.locator('[data-dashboard-queue]').count(), 0);
        await checkScreen(page, `운영실 대시보드 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `review-manager-dashboard-${width}.png`), fullPage: true });
        await page.goto(`${BASE}/admin/review/`);
        await page.getByText('총괄 관리자만 쓸 수 있는 화면입니다').waitFor();
        assert.equal(log.filter((l) => l.method === 'GET' && l.table === 'posts').length, 0, '운영실이 확인 대기 목록을 조회함');
      });
    }

    /** Google 에서 돌아온 계정의 claim 결과별 화면(로그인 화면에서 단추를 눌러 왕복) */
    const googleLogin = async (width, { claim, admin = null, user = null, request = null, oauthError = null, next = null }) => {
      const page = await newPage(width);
      const log = await mock(page, ref, {
        admin,
        oauth: user ?? true,
        oauthError,
        functions: { claim: () => claim, request_access: request ?? (() => ({ status: 'pending', email: user?.email })) },
      });
      await page.goto(`${BASE}/admin/login/${next ? `?next=${encodeURIComponent(next)}` : ''}`);
      return { page, log };
    };
    const STRANGER = { id: '00000000-0000-0000-0000-0000000000f1', email: 'newbie@example.test' };
    const fnCalls = (log, action) => log.filter((l) => l.method === 'FN' && l.body.action === action).map((l) => l.body);

    await scenario('로그인: Google 단추 하나(이메일 · 비밀번호 · 재설정 없음) → Google(select_account · 돌아올 주소) → claim approved → next 로(외부 주소는 /admin/)', async () => {
      for (const width of [360, 1280]) {
        const { page, log } = await googleLogin(width, { admin: MANAGER, claim: { status: 'approved', admin: { ...MANAGER, is_master: false } }, next: '/admin/inquiries/' });
        const google = page.getByRole('button', { name: 'Google 계정으로 로그인' });
        await google.waitFor();
        assert.equal(await page.locator('input[type="password"], input[type="email"], details, [data-reset-form]').count(), 0, '비밀번호 · 이메일 칸이나 재설정이 남아 있음');
        await page.getByText('승인된 Google 계정으로 로그인하세요.', { exact: false }).waitFor();
        await page.getByText('관리자 계정은 총괄 관리자가 승인한 Google 계정만 로그인할 수 있습니다.').waitFor();
        const box = await google.boundingBox();
        assert.ok(box.height >= 44, `Google 단추 높이 ${box.height}px`);
        await checkScreen(page, `로그인 기본 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `google-login-start-${width}.png`), fullPage: true });
        await google.click();
        await page.waitForURL(`${BASE}/admin/inquiries/`);
        assert.equal(log.oauth.length, 1, 'Google 로그인 주소를 열지 않았습니다');
        assert.equal(log.oauth[0].provider, 'google');
        assert.equal(log.oauth[0].prompt, 'select_account');
        assert.equal(log.oauth[0].redirect_to, `${BASE}/admin/login/`);
        assert.equal(fnCalls(log, 'claim').length, 1);
        assert.equal(log.logouts, 0, '승인된 계정을 로그아웃했습니다');
        // 대시보드 쪽 머리글: 센터 관리자 표기
        await page.locator('[data-admin-user]:not([hidden])').getByText('송도센터 관리자').waitFor();
        await page.context().close();
      }
      // 다른 사이트 주소로 보내는 next 는 무시하고 /admin/ 으로
      const { page: evil } = await googleLogin(390, { admin: OWNER, claim: { status: 'approved', admin: { ...OWNER, is_master: false } }, next: '//evil.example/' });
      await evil.getByRole('button', { name: 'Google 계정으로 로그인' }).click();
      await evil.waitForURL(`${BASE}/admin/`);
      await evil.locator('[data-admin-user]:not([hidden])').getByText('총괄 관리자').waitFor();
    });

    await scenario('로그인: 처음 온 Google 계정 → 이름 확인 · 권한 요청 보내기 → 요청 안내 · 로그아웃 / 다른 계정으로', async () => {
      for (const width of [360, 1280]) {
        const { page, log } = await googleLogin(width, { user: STRANGER, claim: { status: 'unregistered', email: STRANGER.email, suggested_name: '구글 이름' } });
        await page.getByRole('button', { name: 'Google 계정으로 로그인' }).click();
        const form = page.locator('[data-request-form]');
        await form.waitFor();
        await page.getByRole('heading', { name: '관리자 권한 요청' }).waitFor();
        await form.getByText(STRANGER.email).waitFor();
        assert.equal(await page.getByLabel('이름(화면 표시용) (필수)').inputValue(), '구글 이름', 'Google 이름을 기본값으로');
        assert.equal(await page.getByRole('button', { name: 'Google 계정으로 로그인' }).isHidden(), true);
        assert.equal(new URL(page.url()).hash, '', '주소에 토큰이 남아 있음');
        assert.equal(log.logouts, 0);
        await checkScreen(page, `권한 요청 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `google-login-request-${width}.png`), fullPage: true });
        // 이름을 비우면 칸 바로 아래 글, 요청 없음
        await page.getByLabel('이름(화면 표시용) (필수)').fill('');
        await page.getByRole('button', { name: '권한 요청 보내기' }).click();
        await form.locator('.adm-field__error').getByText('이름을 적으세요.').waitFor();
        assert.equal(fnCalls(log, 'request_access').length, 0);
        await page.getByLabel('이름(화면 표시용) (필수)').fill('새 강사');
        await page.getByRole('button', { name: '권한 요청 보내기' }).click();
        await page.getByText('승인 요청을 보냈습니다. 총괄 관리자에게 어느 센터에서 일하는지 알려 주세요.').waitFor();
        assert.deepEqual(fnCalls(log, 'request_access'), [{ action: 'request_access', name: '새 강사' }]);
        assert.equal(log.logouts, 1, '요청 뒤 로그아웃하지 않았습니다');
        assert.equal(await page.locator('[data-login-request]').isHidden(), true);
        await page.getByRole('button', { name: 'Google 계정으로 로그인' }).waitFor();
        assert.equal(new URL(page.url()).pathname, '/admin/login/');
        await checkScreen(page, `요청 보냄 ${width}`, width);
        await page.screenshot({ path: path.join(OUT, `google-login-requested-${width}.png`), fullPage: true });
        await page.context().close();
      }
      // 함수가 거절(예: 대기 50건 넘음): 단추 위 상자에 그 글, 로그인 유지(다시 보낼 수 있음)
      const { page: busy, log: busyLog } = await googleLogin(390, {
        user: STRANGER,
        claim: { status: 'unregistered', email: STRANGER.email, suggested_name: '구글 이름' },
        request: () => ({ http: 429, body: { error: '승인 대기 요청이 너무 많습니다. 총괄 관리자에게 직접 문의하세요.' } }),
      });
      await busy.getByRole('button', { name: 'Google 계정으로 로그인' }).click();
      await busy.getByRole('button', { name: '권한 요청 보내기' }).click();
      await busy.locator('[data-request-message]').getByText('승인 대기 요청이 너무 많습니다.', { exact: false }).waitFor();
      assert.equal(busyLog.logouts, 0);
      assert.equal(await busy.getByRole('button', { name: '권한 요청 보내기' }).isEnabled(), true);
      // [다른 계정으로 로그인]: 로그아웃하고 첫 화면(단추)으로
      await busy.getByRole('button', { name: '다른 계정으로 로그인(로그아웃)' }).click();
      await busy.getByRole('button', { name: 'Google 계정으로 로그인' }).waitFor();
      assert.equal(busyLog.logouts, 1);
      assert.equal(await busy.locator('[data-login-request]').isHidden(), true);
      // 권한 요청 칸에서 요청 · 로그아웃 없이 새로고침: "이미 로그인되어 있습니다" 안내 없이 로그아웃 · 첫 화면
      const { page: again, log: againLog } = await googleLogin(390, { user: STRANGER, claim: { status: 'unregistered', email: STRANGER.email, suggested_name: '구글 이름' } });
      await again.getByRole('button', { name: 'Google 계정으로 로그인' }).click();
      await again.locator('[data-request-form]').waitFor();
      assert.equal(againLog.logouts, 0);
      await again.reload();
      await again.getByRole('button', { name: 'Google 계정으로 로그인' }).waitFor();
      for (let i = 0; i < 40 && againLog.logouts < 1; i += 1) await again.waitForTimeout(50);
      assert.equal(againLog.logouts, 1, '새로고침 뒤 승인 전 계정을 로그아웃하지 않았습니다');
      assert.equal(await again.locator('[data-login-already]').isHidden(), true, '승인 전 계정에 "이미 로그인됨" 안내');
      assert.equal(await again.locator('[data-login-request]').isHidden(), true);
    });

    await scenario('로그인: 승인 대기 · 거절 · 비활성 Google 계정 → 안내 뒤 바로 로그아웃(관리자 화면으로 가지 않음)', async () => {
      const cases = [
        ['pending', { status: 'pending', email: STRANGER.email }, '이미 승인 대기 중입니다. 다시 요청하지 않아도 됩니다. 총괄 관리자에게 어느 센터에서 일하는지 알려 주고, 승인된 뒤 다시 로그인하세요.'],
        ['rejected', { status: 'rejected', email: STRANGER.email }, '승인이 거절된 계정입니다. 총괄 관리자에게 문의하세요.'],
        ['disabled', { status: 'disabled' }, '비활성화된 계정입니다. 총괄 관리자에게 문의하세요.'],
      ];
      for (const width of [360, 1280]) {
        for (const [key, claim, text] of cases) {
          const { page, log } = await googleLogin(width, { user: STRANGER, claim });
          await page.getByRole('button', { name: 'Google 계정으로 로그인' }).click();
          await page.getByText(text).waitFor();
          for (let i = 0; i < 40 && log.logouts < 1; i += 1) await page.waitForTimeout(50);
          assert.equal(log.logouts, 1, `${key}: 로그아웃하지 않았습니다`);
          assert.equal(new URL(page.url()).pathname, '/admin/login/');
          assert.equal(await page.locator('[data-login-request]').isHidden(), true);
          await page.getByRole('button', { name: 'Google 계정으로 로그인' }).waitFor();
          const stored = await page.evaluate((k) => localStorage.getItem(k), `sb-${ref}-auth-token`);
          assert.equal(stored, null, `${key}: 세션이 남아 있음`);
          if (key === 'pending') {
            await checkScreen(page, `승인 대기 ${width}`, width);
            await page.screenshot({ path: path.join(OUT, `google-login-pending-${width}.png`), fullPage: true });
          }
          await page.context().close();
        }
      }
      // claim 이 실패(Google 계정이 아님 403 등): 함수 글 그대로 · 로그아웃
      const { page, log } = await googleLogin(390, { user: STRANGER, claim: { http: 403, body: { error: 'Google 계정으로 로그인한 경우에만 쓸 수 있습니다.' } } });
      await page.getByRole('button', { name: 'Google 계정으로 로그인' }).click();
      await page.getByText('Google 계정으로 로그인한 경우에만 쓸 수 있습니다.').waitFor();
      for (let i = 0; i < 40 && log.logouts < 1; i += 1) await page.waitForTimeout(50);
      assert.equal(log.logouts, 1);
    });

    await scenario('로그인: Google 에서 취소 · 오류로 돌아옴 → 한국어 안내(영어 원문 없음) · claim 없음', async () => {
      const { page, log } = await googleLogin(360, { user: STRANGER, claim: { status: 'approved' }, oauthError: { error: 'access_denied', error_description: 'The user denied the request' } });
      await page.getByRole('button', { name: 'Google 계정으로 로그인' }).click();
      await page.getByText('Google 로그인을 취소했습니다. 다시 하려면 아래 단추를 누르세요.').waitFor();
      assert.equal(await page.getByText('denied', { exact: false }).count(), 0, '영어 원문이 보임');
      assert.equal(fnCalls(log, 'claim').length, 0);
      await checkScreen(page, '로그인 취소 360', 360);
    });

    await scenario('관리자 화면: 승인되지 않은 Google 계정이 주소로 바로 오면 권한 요청 안내 · 로그아웃 단추', async () => {
      const page = await newPage(360);
      await mock(page, ref, { admin: { ...MANAGER, id: 'no-row' } });
      await page.unroute(api('rest'));
      await page.route(api('rest'), (route) => route.fulfill({ json: [] }));
      await page.goto(`${BASE}/admin/`);
      await page.getByText('이 Google 계정은 아직 관리자로 승인되지 않았습니다.', { exact: false }).waitFor();
      await page.getByRole('button', { name: '로그아웃' }).waitFor();
    });

    await scenario('로그인: 이미 로그인된 상태면 안내와 관리자 화면 링크', async () => {
      const page = await newPage();
      await mock(page, ref, { admin: MANAGER });
      await page.goto(`${BASE}/admin/login/`);
      await page.locator('[data-login-already]:not([hidden])').waitFor();
      assert.equal(await page.locator('[data-login-already] a').getAttribute('href'), '/admin/');
    });

    // 설명회·간담회 5단계 화면 ② · ④ · ⑤(event.e2e.mjs, 캡처 reports/event/)
    await eventScenarios({ scenario, newPage, ref, base: BASE });

    // 합격 실적 학생별 줄 9단계 ④(results.e2e.mjs, 캡처 reports/results-admin/)
    await resultScenarios({ scenario, newPage, ref, base: BASE });

    // 관리자 화면 마무리 고침(Item 131 — 조회 실패 문구 · 레이아웃 · 지금 메뉴 · 대시보드 가는 길 · 쉬운 말, polish.e2e.mjs)
    await polishScenarios({ scenario, newPage, ref, base: BASE });

    // 예약 지우기(Item 160 — 총괄 관리자만 · 확인 창 · 실패 셋, inquiry-delete.e2e.mjs)
    await inquiryDeleteScenarios({ scenario, newPage, ref, base: BASE });

    // 예약 숨기기(Item 160 1단계 — 센터 관리자 · 총괄 · 숨긴 예약 보기 · 되돌리기 · 칸 없는 DB · 대시보드 건수 · 늦은 응답, inquiry-hide.e2e.mjs)
    await inquiryHideScenarios({ scenario, newPage, ref, base: BASE });

    // 운영 점검 1차(Item 166 — 예약함 찾기 · 기간 · 설명회 거르기 · 신청자 보기 · 대시보드 이번 달 예약 · 합격 실적 내려받기, inquiry-find.e2e.mjs)
    await inquiryFindScenarios({ scenario, newPage, ref, base: BASE });
    // 관리자 글 목록 찾기(Item 166 가-9)
    await postFindScenarios({ scenario, newPage, ref, base: BASE });
    // 센터 관리자 여러 센터(Item 166 — 머리글 센터 선택 · 새 글 센터 칸 · 관리자 계정 체크 상자 · 묶음 없는 DB, multi-center.e2e.mjs)
    await multiCenterScenarios({ scenario, newPage, ref, base: BASE });

    // 묶음 SX(Item 166 — 정원 자동 마감 표시 · 센터 관리자 내려받기 · 내려받기 기록 · 불참, seats-export.e2e.mjs)
    await seatsExportScenarios({ scenario, newPage, ref, base: BASE });

    // 묶음 ER(Item 166 — 공개 글 수정 요청 · 총괄 반영 · 돌려보내기, edit-request.e2e.mjs)
    await editRequestScenarios({ scenario, newPage, ref, base: BASE });

    // 관리자 점검 1219 고침(admin-fix-1 — 내신 우수자 명단 · 글쓰기 표시 · 남은 글 비교, admin-fix.e2e.mjs)
    await adminFixScenarios({ scenario, newPage, ref, base: BASE });

    // 묶음 IE(예약 내용 고치기 · 관리자 직접 예약 넣기 — 바뀐 칸만 · 일요일 · 휴무일 · 일정 옮기기 확인 · 구두 안내 · 준비 중 · 여러 센터, inquiry-edit.e2e.mjs)
    await inquiryEditScenarios({ scenario, newPage, ref, base: BASE });

    // 관리자 점검 고침 2차(예약함: 한꺼번에 참석 · 같은 연락처 · 직접 넣기 예약확정 · 설명회 자리 · 접기 · 메모 되살리기, admin-fix2.e2e.mjs)
    await adminFix2InboxScenarios({ scenario, newPage, ref, base: BASE });
    await adminFix2DashScenarios({ scenario, newPage, ref, base: BASE });
    await adminFix2ResultScenarios({ scenario, newPage, ref, base: BASE });
    await adminFix2ClosedScenarios({ scenario, newPage, ref, base: BASE });
    await adminFix2AccountScenarios({ scenario, newPage, ref, base: BASE });
    // 관리자 화면 걷기 12-23 고치면 좋은 것(admin-fix3.e2e.mjs)
    await adminFix3Scenarios({ scenario, newPage, ref, base: BASE });
    // 교습비 안내(묶음 TU — 보기 · 고치기 · 미리보기 · 되돌리기 · 표 없는 DB, tuition.e2e.mjs)
    await tuitionScenarios({ scenario, newPage, ref, base: BASE });
    // 관리자 실제 상황 따라가기 12-25(admin-day.e2e.mjs)
    await adminDayScenarios({ scenario, newPage, ref, base: BASE });
    // 하루 따라가기 12-25(day-walk.e2e.mjs)
    await dayWalkScenarios({ scenario, newPage, ref, base: BASE });
    // 하루 줄기 4차: 계정 · 센터 정보 · 직접 넣은 예약 · 로그 · 실적 인쇄(day-walk2.e2e.mjs)
    await dayWalk2Scenarios({ scenario, newPage, ref, base: BASE });
    // 첫날 줄기: 권한 요청 → 승인 → 첫 글 → 수정 요청(first-day.e2e.mjs)
    await firstDayScenarios({ scenario, newPage, ref, base: BASE });
    // 센터 직원의 휴대폰: 키보드 · 홈 막대에 가리는 단추, 고정 줄 밑에 숨는 초점(iphone.e2e.mjs)
    await iphoneScenarios({ scenario, newPage, ref, base: BASE });
    // 글마다 "사진 위에 제목 얹지 않기"(cover-plain.e2e.mjs)
    await coverPlainScenarios({ scenario, newPage, ref, base: BASE });
    // 늦게 받는 스크립트 · 사이트 채점 1227 작은 고침(admin-late.e2e.mjs)
    await adminLateScenarios({ scenario, newPage, ref, base: BASE });
  } finally {
    await browser.close();
    server.kill();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n가짜 응답 시험: ${results.length - failed.length}/${results.length} 통과. 캡처: reports/admin-mock/`);
  if (failed.length) process.exit(1);
}

await main();
