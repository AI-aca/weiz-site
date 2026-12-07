/**
 * 글 자동화 재작업 4건(PR #56 · #59 · #60 · #61) 독립 채점 탐침 — 채점 담당이 만든 것. 코드를 고치지 않고 가짜 응답
 * (src/lib/admin/__tests__/mock.mjs)으로 화면을 직접 눌러 본다. 실제 DB 에 닿지 않는다.
 * 실행: npm run build 뒤 `node docs/quality/2026-12-07-rework-all-probe.mjs` (PROBE_PORT, 기본 7950). 결과: reports/quality/rework-all/probe.json · *.png
 *
 * 1. 기기 보관 — 로그아웃 지움 · 다른 계정 · 7일 기한(시각을 바꿔) · 지울 때 알림 · 다른 탭에서 로그아웃
 * 2. 원장님 공개 소식지 고쳐 [저장] — 화면 머리(센터 선택 · 제목) · 자동 검사(전화번호) · 동시에 고치기 · 반영 시점 안내
 * 3. 원장님이 고치는 중 머리글 센터 선택을 바꾸면
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { MANAGER, OWNER, ROOT, mock, startPreview, supabaseRef } from '../../src/lib/admin/__tests__/mock.mjs';

const PORT = Number(process.env.PROBE_PORT ?? 7950);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.join(ROOT, 'reports', 'quality', 'rework-all');
const TODAY = new Date('2026-12-07T09:00:00+09:00');
const DAY = 24 * 60 * 60 * 1000;
const DRAFT = 'weiz.admin.draft';
const result = {};
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name), fullPage: true });
const draftKeys = (page) => page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).sort(), DRAFT);
const visibleText = (page) => page.locator('[data-admin-body]').innerText().catch(() => '');

function nlRow(over = {}) {
  return {
    id: 61, type: 'notice', center_id: 'songdo', category: null, title: '2027년 5월 소식지', summary: '송도센터 2027년 5월 소식지 — 주요 일정 1건', body: '', images: [], attachments: [],
    cover_url: null, pinned: false, consent_confirmed: false, status: 'published', published_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-04T00:00:00Z',
    requested_at: null, reviewed_at: '2026-12-01T00:00:00Z', return_reason: null, template: 'newsletter', newsletter_month: '2027-05-01',
    template_data: {
      month: '2027-05', weeks: [], pay: null,
      holidays: [{ date: '2027-05-01', name: '노동절', open: true }, { date: '2027-05-03', name: '대체공휴일(노동절)', open: false }, { date: '2027-05-05', name: '어린이날', open: false }, { date: '2027-05-13', name: '부처님 오신 날', open: false }],
      events: [{ start: '2027-05-20', end: '', kind: 'exam', title: '[가짜] 단원 평가', target: '', note: '' }],
      cards: [],
    },
    ...over,
  };
}

async function main() {
  const ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  const server = await startPreview(PORT);
  const browser = await chromium.launch();
  const newContext = (width, tz = 'Asia/Seoul') => browser.newContext({ viewport: { width, height: 844 }, isMobile: width < 1024, hasTouch: width < 1024, locale: 'ko-KR', timezoneId: tz });
  const prep = (page, dialogs) => {
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('dialog', (d) => {
      dialogs?.push(d.message());
      return d.accept();
    });
    return page;
  };
  const writeNotice = async (page, title) => {
    await page.goto(`${BASE}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    await page.getByLabel('제목').fill(title);
    await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 김가짜 학생(중2) 본문');
    await page.waitForTimeout(1200); // 자동 보관 0.6초
  };

  try {
    // ── 1-가. 7일 기한: 시각을 바꿔 다시 연다(6일 23시간 · 7일 1시간)
    {
      const ctx = await newContext(390);
      const page = prep(await ctx.newPage());
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.clock.setFixedTime(TODAY);
      await writeNotice(page, '[가짜] 기한 시험 제목');
      const saved = await draftKeys(page);
      const snapshot = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
      await page.close();
      const out = { savedKeys: saved, savedAt: JSON.parse(snapshot[saved[0]] ?? '{}').savedAt };
      for (const [label, ms] of [['6d23h', 7 * DAY - 60 * 60 * 1000], ['7d1h', 7 * DAY + 60 * 60 * 1000]]) {
        const c2 = await newContext(390);
        await c2.addInitScript((snap) => { if (!sessionStorage.getItem('seeded')) { for (const [k, v] of Object.entries(snap)) if (k.startsWith('weiz.admin.draft')) localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, snapshot);
        const p = prep(await c2.newPage());
        await mock(p, ref, { admin: MANAGER, tables: { posts: [] } });
        await p.clock.setFixedTime(new Date(TODAY.getTime() + ms));
        await p.goto(`${BASE}/admin/write/?from=notice`);
        await p.locator('[data-write-step]').first().waitFor();
        await p.waitForTimeout(500);
        const text = await visibleText(p);
        out[label] = {
          keys: await draftKeys(p),
          resumeOffered: (await p.locator('[data-resume]').count()) > 0,
          mentionsDeletion: /지웠|지워졌|기한|7일/.test(text),
          firstLines: text.split('\n').slice(0, 8),
        };
        await shot(p, `draft-expiry-${label}-390.png`);
        // 목록 화면도(보관본 표시가 있는 곳)
        await p.goto(`${BASE}/admin/notices/`);
        await p.waitForTimeout(800);
        out[label].listMentionsDeletion = /지웠|지워졌|기한/.test(await visibleText(p));
        out[label].savedAtNow = await p.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('weiz.admin.draft')).map(([, v]) => JSON.parse(v).savedAt));
        await c2.close();
      }
      result.expiry = out;
      await ctx.close();
    }

    // ── 1-나. 로그아웃: 건수 묻기 · 지움 · 다른 계정에 보이지 않음
    {
      const ctx = await newContext(390);
      const dialogs = [];
      const page = prep(await ctx.newPage(), dialogs);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await writeNotice(page, '[가짜] 로그아웃 시험 제목');
      const before = await draftKeys(page);
      await page.locator('[data-admin-logout]').click();
      await page.waitForURL(/\/admin\/login\/$/);
      const after = await draftKeys(page);
      const raw = await page.evaluate(() => JSON.stringify(localStorage));
      result.logout = { before, after, dialogs, plaintextLeft: /김가짜 학생|로그아웃 시험 제목/.test(raw) };
      // 다른 계정(원장님)이 같은 브라우저에서: 운영실이 로그아웃 없이 남긴 보관본은 보이는가
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [
        `${DRAFT}:${MANAGER.id}:write:new`,
        JSON.stringify({ v: 1, savedAt: Date.now(), baseUpdatedAt: null, template: 'general_notice', templateData: null, cover: null, images: [], files: [], fresh: [], step: 'info', fields: { center_id: 'songdo', title: '[가짜] 운영실 남은 글', category: '', summary: '', body: '[가짜] 본문', pinned: false, consent: false } }),
      ]);
      const owner = prep(await ctx.newPage());
      await mock(owner, ref, { admin: OWNER, tables: { posts: [] } });
      for (const url of ['/admin/notices/', '/admin/write/?from=notice', '/admin/']) {
        await owner.goto(`${BASE}${url}`);
        await owner.waitForTimeout(800);
        result.logout[`ownerSees ${url}`] = /운영실 남은 글/.test(await visibleText(owner));
      }
      await ctx.close();
    }

    // ── 1-다. 다른 탭에서 로그아웃: 이 탭이 쓰던 글이 로그아웃 뒤 다시 기기에 남는가
    {
      const ctx = await newContext(1440);
      const dialogs = [];
      const a = prep(await ctx.newPage(), dialogs);
      await mock(a, ref, { admin: MANAGER, tables: { posts: [] } });
      await writeNotice(a, '[가짜] 탭A 제목');
      const b = prep(await ctx.newPage(), dialogs);
      await mock(b, ref, { admin: MANAGER, tables: { posts: [] } });
      await b.goto(`${BASE}/admin/notices/`);
      await b.locator('[data-admin-logout]').waitFor();
      await b.locator('[data-admin-logout]').click();
      await b.waitForURL(/\/admin\/login\/$/);
      const afterLogout = await draftKeys(b);
      await a.bringToFront();
      await a.waitForTimeout(800);
      const aState = await a.locator('[data-admin-state]').innerText().catch(() => '');
      // 탭 A 에서 더 써 보고(칸이 남아 있으면) 창을 닫는다(pagehide 보관)
      const bodyField = a.locator('[data-write-step] [data-field="body"]');
      const fieldVisible = await bodyField.isVisible().catch(() => false);
      if (fieldVisible) await bodyField.fill('[가짜] 로그아웃 뒤 탭A 에서 더 쓴 본문').catch(() => {});
      await a.waitForTimeout(1200);
      const afterTyping = await draftKeys(b);
      await a.close({ runBeforeUnload: true });
      await b.waitForTimeout(300);
      const afterClose = await draftKeys(b);
      const raw = await b.evaluate(() => JSON.stringify(localStorage));
      result.otherTab = { dialogs, afterLogout, aStateText: aState.slice(0, 120), aFieldVisible: fieldVisible, afterTyping, afterClose, plaintextAfterClose: /탭A/.test(raw) };
      await ctx.close();
    }

    // ── 2. 원장님 공개 소식지 고쳐 [저장]
    for (const width of [360, 1440]) {
      const ctx = await newContext(width);
      const page = prep(await ctx.newPage());
      const tables = { posts: [nlRow()] };
      const log = await mock(page, ref, { admin: OWNER, tables });
      await page.clock.setFixedTime(TODAY);
      await page.goto(`${BASE}/admin/write/?id=61`);
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      const head = {
        h1: await page.locator('h1').first().innerText(),
        scopeVisible: await page.locator('[data-admin-scope]').isVisible(),
        scopeValue: await page.locator('[data-admin-scope-select] option:checked').innerText().catch(() => null),
        centerField: await page.locator('[data-write-step] [data-field="center_id"]').evaluate((el) => ({ tag: el.tagName, value: el.value, disabled: el.disabled })).catch(() => null),
        mentionsRebuild: /빌드|반영|몇 분|정적/.test(await visibleText(page)),
      };
      await shot(page, `owner-fix-info-${width}.png`);
      // 자동 검사: 일정 내용에 전화번호(센터 대표 전화 아님)
      await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-title"]').fill('[가짜] 단원 평가 문의 010-9999-0000');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      const saveBtn = page.locator('[data-post-actions] button', { hasText: '저장' }).last();
      const requestStepText = await visibleText(page);
      await saveBtn.click();
      await page.waitForTimeout(600);
      await saveBtn.click();
      await page.waitForTimeout(600);
      const phonePatches = log.filter((l) => l.table === 'posts' && l.method === 'PATCH').length;
      const phoneError = await page.locator('[data-post-error]').innerText().catch(() => '');
      await shot(page, `owner-fix-phone-blocked-${width}.png`);
      // 동시에 고치기: 그 사이 다른 곳(운영실 · 다른 탭)에서 서버 글이 바뀜 → 전화번호를 고치고 [저장]
      await page.getByRole('button', { name: '이전', exact: true }).click();
      await page.getByRole('button', { name: '이전', exact: true }).click().catch(() => {});
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByRole('button', { name: /단원 평가 문의.*고치기/ }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-title"]').fill('[가짜] 단원 평가');
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-start"]').fill('2027-05-21');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      tables.posts[0].updated_at = '2026-12-06T23:00:00Z';
      tables.posts[0].template_data = { ...tables.posts[0].template_data, events: [{ start: '2027-05-27', end: '', kind: 'exam', title: '[가짜] 다른 곳에서 고친 일정', target: '', note: '' }] };
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      await saveBtn.click();
      await page.waitForTimeout(800);
      await saveBtn.click();
      await page.waitForTimeout(1000);
      const conflictPatch = log.filter((l) => l.table === 'posts' && l.method === 'PATCH').at(-1);
      const conflictError = await page.locator('[data-post-error]').innerText().catch(() => '');
      const serverAfter = tables.posts[0].template_data.events[0];
      await shot(page, `owner-fix-conflict-${width}.png`);
      result[`ownerFix${width}`] = {
        head,
        requestStepMentionsTiming: /빌드|반영|바로 보|몇 분/.test(requestStepText),
        phone: { patches: phonePatches, error: phoneError },
        conflict: { search: conflictPatch?.search ?? null, error: conflictError, serverEventAfter: serverAfter },
        errors: page.errors,
      };
      await ctx.close();
    }

    // ── 2-나. 정상 [저장] 뒤 안내 글자(반영 시점)
    {
      const ctx = await newContext(360);
      const page = prep(await ctx.newPage());
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [nlRow()] } });
      await page.clock.setFixedTime(TODAY);
      await page.goto(`${BASE}/admin/write/?id=61`);
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-start"]').fill('2027-05-21');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      const btn = page.locator('[data-post-actions] button', { hasText: '저장' }).last();
      await btn.click();
      await page.waitForTimeout(500);
      if (!(await page.locator('[data-write-done]').count())) await btn.click();
      await page.locator('[data-write-done]').waitFor();
      const patch = log.filter((l) => l.table === 'posts' && l.method === 'PATCH').at(-1);
      result.ownerFixDone = {
        doneText: await page.locator('[data-write-done]').innerText(),
        toast: await page.locator('[role=status]').allInnerTexts().catch(() => []),
        patchSearch: patch.search,
        patchStatus: patch.body.status,
        patchSummary: patch.body.summary,
      };
      await shot(page, `owner-fix-done-360.png`);
      await ctx.close();
    }

    // ── 3. 고치는 중 머리글 센터 선택을 바꾸면
    {
      const ctx = await newContext(1440);
      const dialogs = [];
      const page = prep(await ctx.newPage(), dialogs);
      await mock(page, ref, { admin: OWNER, tables: { posts: [nlRow()] } });
      await page.clock.setFixedTime(TODAY);
      await page.goto(`${BASE}/admin/write/?id=61`);
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-title"]').fill('[가짜] 고치는 중인 일정');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      await page.waitForTimeout(1000);
      await page.locator('[data-admin-scope-select]').selectOption('cheongna');
      await page.waitForTimeout(1500);
      const text = await visibleText(page);
      result.scopeChange = {
        dialogs,
        url: page.url(),
        step: await page.locator('[data-step-nav] [aria-current="step"]').getAttribute('data-step').catch(() => null),
        keptEdit: /고치는 중인 일정/.test(text) || (await page.locator('input[value*="고치는 중인 일정"]').count()) > 0,
        resumeOffered: (await page.locator('[data-resume]').count()) > 0,
        centerField: await page.locator('[data-write-step] [data-field="center_id"]').evaluate((el) => el.value).catch(() => null),
        firstLines: text.split('\n').slice(0, 10),
      };
      await shot(page, 'scope-change-1440.png');
      // 새로 고침: 공개 소식지를 고치던 내용(화면은 "이 기기에 자동 보관")이 남는가
      await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-title"]').fill('[가짜] 새로 고침 전 일정');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      await page.waitForTimeout(1200);
      const autosaveText = await page.locator('[data-autosave]').first().innerText().catch(() => null);
      const keysBefore = await draftKeys(page);
      await page.reload();
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      await page.waitForTimeout(800);
      result.reloadOwnerFix = { autosaveText, keysBefore, keysAfter: await draftKeys(page), resumeOffered: (await page.locator('[data-resume]').count()) > 0, kept: /새로 고침 전 일정/.test(await visibleText(page)), dialogs };
      await ctx.close();
    }
  } finally {
    await writeFile(path.join(OUT, 'probe.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    server.kill();
  }
}

await main();
