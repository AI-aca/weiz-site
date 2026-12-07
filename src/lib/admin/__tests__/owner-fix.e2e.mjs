/**
 * 재채점(docs/quality/2026-12-07-rework-all.md "다음 재작업") N1 ~ N6 · N9 가짜 응답 시험 — 실제 DB 에 쓰지 않는다(도구는 mock.mjs).
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI · npm run score:collect 의 editor-e2e 단계).
 *
 * - N1 원장님이 공개 소식지를 고치는 중 새로 고침 → 이어 쓰기 · 충돌 뒤 안내대로 다시 열기 → 어느 것으로 이어 할지 묻기(쓰던 내용 남음)
 * - N2 [저장] 뒤 안내가 "바로 보입니다"가 아님(다시 빌드 뒤 바뀜)
 * - N3 · N9 고치는 동안 머리 줄 센터 선택 숨김 · 제목 "공개 글 고치기" · 공개 글 센터 칸 잠김(저장 값의 센터 그대로) ·
 *   새 글을 쓰다 머리 줄 센터를 바꾸면 이어 쓰기를 묻는다(알림 없이 잃지 않음)
 * - N4 다른 탭에서 로그아웃하면 이 탭도 보관을 멈추고, 이 탭을 닫아도 평문 보관본이 남지 않음
 * - N5 기한(7일)이 지나 지운 건수 알림(관리자 화면 · 로그인 화면에서 지운 것) · 자동 보관 줄의 7일 규칙 · 열기만 해서는 기한이 늘지 않음
 * - N6 일반 글의 폭 없는 글자(010(U+200B)-1234-5678) — 확인 요청 자동 검사에 걸림
 * 시험 글자에는 "[가짜]"를 붙인다. 캡처: reports/write/fix-*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { checkBar, shot, stepNow } from './write.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'write');
const TODAY = new Date('2026-12-07T09:00:00+09:00');
const DAY = 24 * 60 * 60 * 1000;
const DRAFT = 'weiz.admin.draft';
const ZW = String.fromCharCode(0x200b);

/** 공개된 소식지(공휴일은 모두 골라 둠) */
function pubRow(over = {}) {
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

const draftKeys = (page) => page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).sort(), DRAFT);
const bodyText = (page) => page.locator('[data-admin-body]').innerText();
const patches = (log) => log.filter((l) => l.table === 'posts' && l.method === 'PATCH');

/** 일정 하나의 내용을 고친다(소식지 입력의 [고치기] → 내용 → 닫기) */
async function editEvent(page, from, to) {
  await page.getByRole('button', { name: `${from} 고치기` }).click();
  await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-title"]').fill(to);
  await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
}
/** 자동 보관 줄이 보관 시각을 보일 때까지 */
const waitStored = (page) => page.locator('[data-autosave]', { hasText: '이 기기에 자동 보관' }).first().waitFor();
/** 주요 정보 → 미리보기 → 마지막 걸음 */
async function toLast(page) {
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="preview"]').waitFor();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
}
/** 마지막 버튼(대괄호 글자 확인이 나오면 한 번 더)을 누르고 오류 문구 또는 끝 안내를 기다린다 */
async function press(page, label) {
  const button = page.locator('[data-post-actions] button', { hasText: label }).last();
  const error = page.locator('[data-post-error]:not([hidden])');
  const done = page.locator('[data-write-done]');
  await button.click();
  await Promise.race([done.waitFor(), error.waitFor()]);
  if (!(await done.count()) && /한 번 더 누르면/.test(await error.innerText())) {
    await button.click();
    await page.waitForFunction(() => {
      const e = document.querySelector('[data-post-error]');
      return Boolean(document.querySelector('[data-write-done]')) || (e && !e.hidden && !/한 번 더 누르면/.test(e.textContent ?? ''));
    });
  }
}

export async function ownerFixScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1440]) {
    await scenario(`N1 · N2 · N3 · N9 ${width}px 원장님 공개 소식지 고치기: 제목 · 머리 줄 숨김 · 센터 잠김 → 새로 고침 뒤 이어 쓰기 → [저장] 안내`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      const tables = { posts: [pubRow()] };
      const log = await mock(page, ref, { admin: OWNER, tables });
      await page.clock.setFixedTime(TODAY);
      await page.goto(`${base}/admin/write/?id=61`);
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      // N9: 화면 제목 · 단계 이름 · 문서 제목
      assert.equal(await page.locator('.adm-h1').innerText(), '공개 글 고치기');
      assert.match(await page.title(), /^공개 글 고치기 \|/);
      assert.equal(await page.locator('[data-step-nav]').getAttribute('aria-label'), '공개 글 고치기 단계');
      // N3 · N9: 머리 줄 "센터 선택"은 숨김, 글의 센터는 잠긴 칸으로 보인다
      assert.equal(await page.locator('[data-admin-scope]').isVisible(), false, '머리 줄 센터 선택이 보입니다');
      const center = page.locator('[data-write-step] [data-field="center_id"]');
      assert.equal(await center.inputValue(), 'songdo');
      assert.equal(await center.isDisabled(), true, '공개 글의 센터 칸이 열려 있습니다');
      await page.locator('[data-center-locked]').waitFor();
      await checkScreen(page, `공개 글 고치기 ${width}`, width);
      await checkBar(page, `공개 글 고치기 ${width}`, width, height);
      await shot(page, `fix-owner-head-${width}.png`);

      // N5: 자동 보관 줄의 7일 규칙 · N1: 새로 고침 뒤 이어 쓰기
      await editEvent(page, '[가짜] 단원 평가', '[가짜] 새로 고침 전 일정');
      await waitStored(page);
      assert.match(await page.locator('[data-autosave]').first().innerText(), /7일 동안 고치지 않으면 지움/);
      assert.deepEqual(await draftKeys(page), [`${DRAFT}:${OWNER.id}:notice:61`]);
      await page.reload();
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      await page.locator('[data-resume]').waitFor();
      assert.match(await bodyText(page), /새로 고침 전 일정/, '새로 고침 뒤 고친 내용이 없습니다');
      assert.deepEqual(await draftKeys(page), [`${DRAFT}:${OWNER.id}:notice:61`], '새로 고침 뒤 보관본이 지워졌습니다');
      await shot(page, `fix-owner-resume-${width}.png`);

      // [저장]: 센터는 그대로 · 안내는 사실대로(N2)
      await toLast(page);
      await press(page, '저장');
      await page.locator('[data-write-done]').waitFor();
      const patch = patches(log).at(-1);
      assert.equal(patch.body.status, 'published');
      assert.equal(patch.body.center_id, 'songdo');
      assert.equal(patch.body.template_data.events[0].title, '[가짜] 새로 고침 전 일정');
      const done = await page.locator('[data-write-done]').innerText();
      assert.match(done, /저장했습니다/);
      assert.match(done, /방문자 글 페이지는 사이트를 다시 빌드한 뒤 바뀝니다\./);
      assert.doesNotMatch(done, /바로 보입니다/, '완료 문구가 반영 때를 지어냅니다');
      assert.deepEqual(await draftKeys(page), [], '저장 뒤 보관본이 남았습니다');
      await shot(page, `fix-owner-done-${width}.png`);
    });
  }

  await scenario('N1 충돌 뒤 안내대로 다시 열기: 쓰던 내용이 이 기기에 남아 있고 어느 것으로 이어 할지 묻는다', async () => {
    const page = await newPage(1440);
    const tables = { posts: [pubRow()] };
    const log = await mock(page, ref, { admin: OWNER, tables });
    await page.clock.setFixedTime(TODAY);
    await page.goto(`${base}/admin/write/?id=61`);
    await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
    await editEvent(page, '[가짜] 단원 평가', '[가짜] 충돌 전 고친 일정');
    // 그 사이 다른 곳에서 서버 글이 바뀜
    tables.posts[0].updated_at = '2026-12-06T23:00:00Z';
    tables.posts[0].template_data = { ...tables.posts[0].template_data, events: [{ start: '2027-05-27', end: '', kind: 'exam', title: '[가짜] 다른 곳에서 고친 일정', target: '', note: '' }] };
    await toLast(page);
    await press(page, '저장');
    const error = await page.locator('[data-post-error]').innerText();
    assert.match(error, /다른 곳에서 먼저 바뀌었습니다/);
    assert.match(error, /쓰던 내용은 이 기기에 남아 있습니다/);
    assert.equal(tables.posts[0].template_data.events[0].title, '[가짜] 다른 곳에서 고친 일정', '서버 글을 덮어썼습니다');
    assert.deepEqual(await draftKeys(page), [`${DRAFT}:${OWNER.id}:notice:61`], '충돌 뒤 보관본이 없습니다');
    // 안내대로 다시 연다
    await page.reload();
    await page.locator('[data-conflict]').waitFor();
    assert.deepEqual(await draftKeys(page), [`${DRAFT}:${OWNER.id}:notice:61`], '다시 열자 보관본이 지워졌습니다');
    await shot(page, 'fix-owner-conflict-reopen-1440.png');
    await page.locator('[data-conflict-local]').click();
    // 보관한 걸음(마지막 걸음)부터 이어 한다 → 주요 정보로 돌아가 고친 일정을 본다
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    assert.equal(await stepNow(page), 'request');
    await page.getByRole('button', { name: '이전', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '이전', exact: true }).click();
    await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
    assert.match(await bodyText(page), /충돌 전 고친 일정/, '이어 하기에 고친 내용이 없습니다');
    assert.match(await page.locator('[data-resume]').innerText(), /서버의 글이 바뀌었습니다/);
    // 이어 한 보관본은 지금 서버 글을 바탕으로 한다. 그 뒤 서버 글이 또 바뀌면 다시 묻고, 서버 글로 열기를 고르면 보관본을 지운다
    const before = patches(log).length;
    tables.posts[0].updated_at = '2026-12-07T00:30:00Z';
    await page.reload();
    await page.locator('[data-conflict-server]').click();
    await page.locator('[data-write-step] [data-nl-panel]').waitFor();
    assert.match(await bodyText(page), /다른 곳에서 고친 일정/);
    assert.deepEqual(await draftKeys(page), []);
    assert.equal(patches(log).length, before, '고르기만 했는데 서버에 썼습니다');
  });

  await scenario('N3 새 글을 쓰다 머리 줄 센터를 바꾸면: 화면을 다시 그리되 쓰던 내용으로 이어 쓰기를 묻는다(감시는 한 벌)', async () => {
    const page = await newPage(1440);
    await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').waitFor();
    assert.equal(await page.locator('[data-admin-scope]').isVisible(), true, '새 글에서는 머리 줄 센터 선택이 보입니다');
    assert.equal(await page.locator('.adm-h1').innerText(), '글 만들기');
    await page.locator('[data-template="general_notice"]').click();
    await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    await page.getByLabel('제목').fill('[가짜] 센터 바꾸기 전 제목');
    await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 센터 바꾸기 전 본문');
    // 자동 보관(0.6초)을 기다리지 않고 바로 바꿔도 잃지 않는다
    await page.locator('[data-admin-scope-select]').selectOption('cheongna');
    await page.locator('[data-resume]').waitFor();
    assert.equal(await stepNow(page), 'info');
    assert.equal(await page.getByLabel('제목').inputValue(), '[가짜] 센터 바꾸기 전 제목');
    // 앞 화면의 보관 감시는 꺼졌다: 창이 가려질 때 보관은 지금 화면 한 번뿐(앞 화면이 옛 값으로 따로 보관하지 않음)
    await page.getByLabel('제목').fill('[가짜] 센터 바꾼 뒤 제목');
    const writes = await page.evaluate((key) => {
      const seen = [];
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === key) seen.push(JSON.parse(v).fields.title);
        return set.call(this, k, v);
      };
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      Storage.prototype.setItem = set;
      return seen;
    }, `${DRAFT}:${OWNER.id}:write:new`);
    assert.deepEqual(writes, ['[가짜] 센터 바꾼 뒤 제목'], `화면이 가려질 때 보관: ${JSON.stringify(writes)}`);
  });

  await scenario('N4 다른 탭에서 로그아웃: 이 탭도 보관을 멈추고 알림 · 이 탭을 닫아도 평문 보관본이 남지 않음', async () => {
    const a = await newPage(1440);
    await mock(a, ref, { admin: MANAGER, tables: { posts: [] } });
    await a.goto(`${base}/admin/write/?from=notice`);
    await a.locator('[data-template="general_notice"]').click();
    await a.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    await a.getByLabel('제목').fill('[가짜] 탭A 제목');
    await a.locator('[data-write-step] [data-field="body"]').fill('[가짜] 김가짜 학생 탭A 본문');
    await waitStored(a);
    const b = await a.context().newPage();
    b.on('dialog', (d) => d.accept());
    await mock(b, ref, { admin: MANAGER, tables: { posts: [] } });
    await b.goto(`${base}/admin/notices/`);
    await b.locator('[data-admin-logout]').click();
    await b.waitForURL(/\/admin\/login\/$/);
    assert.deepEqual(await draftKeys(b), []);
    await a.getByText('다른 탭에서 로그아웃했습니다').waitFor();
    assert.equal(await a.locator('[data-admin-body]').isVisible(), false, '로그아웃 뒤 쓰는 칸이 보입니다');
    // 숨은 칸에 더 써도(자동 보관 시간이 지나도) 보관하지 않는다
    await a.locator('[data-write-step] [data-field="body"]').evaluate((el) => {
      el.value = '[가짜] 로그아웃 뒤 탭A 에서 더 쓴 본문';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await a.waitForTimeout(900);
    assert.deepEqual(await draftKeys(b), [], '로그아웃 뒤 이 탭이 다시 보관했습니다');
    await a.close({ runBeforeUnload: true });
    await b.waitForTimeout(300);
    assert.deepEqual(await draftKeys(b), [], '탭을 닫을 때 다시 보관했습니다');
    assert.doesNotMatch(await b.evaluate(() => JSON.stringify(localStorage)), /탭A|김가짜/, '평문이 남았습니다');
  });

  await scenario('N5 기한(7일)이 지나 지운 건수 알림(관리자 화면 · 로그인 화면) · 열기만 해서는 기한이 늘지 않음', async () => {
    const page = await newPage(390);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/notices/`);
    const fields = { center_id: 'songdo', title: '[가짜] 남은 글', category: '', summary: '', body: '[가짜] 본문', pinned: false, consent: false };
    const draft = (savedAt) => ({ v: 1, savedAt, baseUpdatedAt: null, template: 'general_notice', templateData: null, cover: null, images: [], files: [], fresh: [], step: 'info', fields });
    const put = (k, d) => page.evaluate(([key, v]) => localStorage.setItem(key, JSON.stringify(v)), [k, d]);
    const sixDays = Date.now() - 6 * DAY;
    await put(`${DRAFT}:${MANAGER.id}:write:new`, draft(sixDays));
    await put(`${DRAFT}:00000000-0000-0000-0000-00000000000d:story:new`, draft(Date.now() - 8 * DAY));
    await page.goto(`${base}/admin/write/?from=notice`);
    const note = page.locator('[data-draft-purged]');
    await note.waitFor();
    assert.equal(await note.innerText(), '이 기기에 남아 있던 글 보관본 1건을 지웠습니다. 마지막으로 고친 뒤 7일이 지난 보관본입니다.');
    await checkScreen(page, '기한 삭제 알림 390', 390);
    await shot(page, 'fix-expiry-note-390.png');
    // 남은 보관본(6일 전)으로 이어 쓰기 — 열고 걸음을 옮겨도 보관 시각은 그대로(기한이 늘지 않음)
    await page.locator('[data-resume]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '이전', exact: true }).click();
    const kept = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).savedAt, `${DRAFT}:${MANAGER.id}:write:new`);
    assert.equal(kept, sixDays, '열기만 했는데 보관 시각이 바뀌었습니다');
    assert.match(await page.locator('[data-autosave]').first().innerText(), /7일 동안 고치지 않으면 지움/);
    // 한 번만 알린다
    await page.reload();
    await page.locator('[data-write-step]').first().waitFor();
    assert.equal(await page.locator('[data-draft-purged]').count(), 0);
    // 로그인 화면에서 지운 건수는 로그인 뒤 첫 관리자 화면이 알린다
    await put(`${DRAFT}:00000000-0000-0000-0000-00000000000d:notice:9`, draft(Date.now() - 9 * DAY));
    await page.goto(`${base}/admin/login/`);
    await page.locator('[data-login-form]').waitFor();
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), `${DRAFT}:00000000-0000-0000-0000-00000000000d:notice:9`), null);
    await page.goto(`${base}/admin/notices/`);
    await page.locator('[data-draft-purged="1"]').waitFor();
  });

  await scenario('N6 일반 글의 폭 없는 글자: 010(U+200B)-1234-5678 · a(U+200B)@b.com 이 확인 요청 자동 검사에 걸림', async () => {
    const page = await newPage(390);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    await page.getByLabel('제목').fill('[가짜] 폭 없는 글자 시험');
    await page.locator('[data-write-step] [data-field="body"]').fill(`가짜 본문입니다. 문의 010${ZW}-1234-5678, 메일 a${ZW}@b.com`);
    await toLast(page);
    assert.equal(await page.locator('[data-check-kind="privacy"]').getAttribute('data-state'), 'bad');
    assert.equal(await page.locator('[data-check-kind="privacy"] [data-check-hit]').count(), 2);
    await page.locator('[data-post-actions] button', { hasText: '확인 요청' }).click();
    await page.getByText('자동 검사에 걸려 확인 요청하지 않았습니다', { exact: false }).waitFor();
    assert.equal(log.filter((l) => l.table === 'posts' && l.method === 'POST').length, 0, '걸린 글을 요청했습니다');
  });
}
