/**
 * 글 만들기 화면(/admin/write/, screens/write.ts) 가짜 응답 시험 — 실제 DB·보관함에 쓰지 않는다(도구는 mock.mjs).
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI · npm run score:collect 의 editor-e2e 단계).
 *
 * - 운영실 × 틀 5종(학급개설안내 · 일반 공지 · 입시정보 · 수업 살펴보기 · 우수 학습노트) 틀 고르기 → 주요 정보 → 미리보기 → 확인 요청까지(360 · 1440)
 * - 준비 중 틀(소식지 · 설명회·간담회 · 실적 소식)은 누를 수 없음
 * - 중간에 나간 뒤 다시 들어오면 그 걸음부터 이어 하기 · 목록의 "쓰던 새 글"
 * - 돌려보낸 글: 사유가 보이고 주요 정보부터 → 다시 확인 요청
 * - 자동 검사에 막힘(개인정보 모양) · 대괄호 글자는 한 번 더 누르면 요청
 * - 원장님 새 글: 마지막 걸음 [공개]
 * - 360px 고정 줄: 버튼 글자 꺾임 · 넘침 없음 · 높이 상한 · 초점 칸이 줄에 겹치지 않음, 화면 검사(axe · 가로 스크롤 · 44px · 16px)
 * 캡처: reports/write/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';

const OUT = path.join(ROOT, 'reports', 'write');

/** 틀 5종: 영역 · 분류(센터 이야기) · 채울 값 */
export const READY = [
  { code: 'class_open', type: 'notice', label: '학급개설안내' },
  { code: 'general_notice', type: 'notice', label: '일반 공지' },
  { code: 'admission_story', type: 'story', label: '입시정보', category: '내신분석' },
  { code: 'class_look', type: 'story', label: '수업 살펴보기', category: '수업 모습' },
  { code: 'study_note', type: 'story', label: '우수 학습노트', category: '행사' },
];
export const SOON = ['newsletter', 'event_notice', 'result_news'];

/** 버튼 묶음: 글자 한 줄 · 넘치지 않음 · 화면 안 · 겹치지 않음(admin-mock.e2e.mjs checkButtonRow 와 같은 기준) */
async function checkButtons(page, selector, label, width) {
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
  assert.ok(boxes.length > 0, `${label}: 버튼이 없습니다`);
  for (const [i, b] of boxes.entries()) {
    assert.equal(b.lines, 1, `${label}: [${b.t}] 글자가 ${b.lines}줄로 꺾임`);
    assert.ok(!b.over, `${label}: [${b.t}] 글자가 버튼을 넘침`);
    assert.ok(b.hgt >= 43.5, `${label}: [${b.t}] 높이 ${b.hgt}px`);
    assert.ok(b.x >= 0 && b.x + b.w <= width + 0.5, `${label}: [${b.t}] 화면 밖`);
    for (const o of boxes.slice(i + 1)) {
      const apart = o.x >= b.x + b.w - 0.5 || b.x >= o.x + o.w - 0.5 || o.y >= b.y + b.hgt - 0.5 || b.y >= o.y + o.hgt - 0.5;
      assert.ok(apart, `${label}: [${b.t}] · [${o.t}] 겹침`);
    }
  }
}

/** 지금 걸음(data-step-nav 의 aria-current) */
const stepNow = (page) => page.locator('[data-step-nav] [aria-current="step"]').getAttribute('data-step');

/** 전체 길이 캡처(고정 줄은 캡처에서만 맨 아래 제자리) */
async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

/** 360px 고정 줄 높이 상한(화면 높이의 20%) · 버튼 · 초점 칸 겹침 */
async function checkBar(page, label, width, height) {
  await checkButtons(page, '[data-post-actions] .adm-btn', label, width);
  if (width > 400) return;
  const barH = await page.locator('[data-post-actions]').evaluate((el) => el.getBoundingClientRect().height);
  assert.ok(barH <= height * 0.2, `${label}: 고정 줄 높이 ${Math.round(barH)}px(상한 ${Math.round(height * 0.2)}px)`);
  const fields = page.locator('[data-write-step] input:not([type=checkbox]):not([type=file]):not([type=hidden]), [data-write-step] textarea, [data-write-step] select');
  const n = await fields.count();
  const overlaps = [];
  for (let i = 0; i < n; i += 1) {
    const f = fields.nth(i);
    if (!(await f.isVisible())) continue;
    // 이미 초점이 있는 칸은 focus() 가 focusin 을 내지 않으므로 먼저 뺀다
    await page.evaluate(() => {
      document.activeElement?.blur();
      window.scrollTo(0, 0);
    });
    await f.focus();
    await page.waitForTimeout(100);
    const box = await f.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.getAttribute('data-field') || el.getAttribute('data-class-field') || el.id, top: Math.round(r.top), bottom: Math.round(r.bottom), barTop: Math.round(document.querySelector('[data-post-actions]').getBoundingClientRect().top) };
    });
    if (box.top < 0 || box.bottom > box.barTop) overlaps.push(box);
  }
  assert.deepEqual(overlaps, [], `${label}: 초점 받은 칸이 고정 줄에 겹치거나 화면 위로 넘어갑니다`);
}

async function fillClass(page, n, v) {
  const r = page.locator(`[data-class-row="${n}"]`);
  await r.locator('[data-class-field="name"]').fill(v.name);
  await r.locator('[data-class-field="subject"]').selectOption(v.subject);
  await r.locator('[data-class-field="grade"]').fill(v.grade);
  for (const d of v.days) await r.locator(`[data-class-day="${d}"]`).check();
  await r.locator('[data-class-field="start_time"]').fill(v.start);
  if (v.end) await r.locator('[data-class-field="end_time"]').fill(v.end);
  if (v.date) await r.locator('[data-class-field="start_date"]').fill(v.date);
}

/** 확인 요청(대괄호 글자는 한 번 더 누르면 요청 — 시험 자료의 "[가짜]") */
async function request(page, label = '확인 요청') {
  const button = page.locator(`[data-post-actions] button`, { hasText: label });
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  await button.click();
  const done = page.locator('[data-write-done]');
  const confirm = page.getByText('같은 버튼을 한 번 더 누르면', { exact: false });
  await Promise.race([done.waitFor(), confirm.waitFor()]);
  if (!(await done.count())) await button.click();
  await done.waitFor();
}

export async function writeScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1440]) {
    for (const t of READY) {
      await scenario(`글 만들기 ${width}px 운영실 · ${t.label}: 틀 고르기 → 주요 정보 → 미리보기 → 확인 요청`, async () => {
        const height = 844;
        const page = await newPage(width, { height });
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        const shots = t.code === 'class_open' || (t.code === 'class_look' && width === 360);
        await page.goto(`${base}/admin/write/?from=${t.type}`);
        await page.locator('[data-write-step="pick"]').waitFor();
        assert.equal(await stepNow(page), 'pick');
        assert.deepEqual(await page.locator('[data-step-nav] li').allTextContents(), ['틀 고르기', '주요 정보', '미리보기', '확인 요청']);
        // 다음은 틀을 고르기 전에는 넘어가지 않음
        await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
        await page.getByText('틀을 고르세요.', { exact: true }).first().waitFor();
        assert.equal(await stepNow(page), 'pick');
        await page.locator(`[data-template="${t.code}"]`).click();
        assert.equal(await page.locator(`[data-template="${t.code}"]`).getAttribute('aria-pressed'), 'true');
        await page.getByText(`${t.label}`, { exact: false }).first().waitFor();
        if (t.code === 'class_open') {
          await checkScreen(page, `틀 고르기 ${width}`, width);
          await checkBar(page, `틀 고르기 ${width}`, width, height);
          await shot(page, `pick-${width}.png`);
        }
        await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();

        // 2. 주요 정보
        await page.locator('[data-write-step="info"]').waitFor();
        assert.equal(await stepNow(page), 'info');
        assert.equal(await page.getByLabel('센터', { exact: true }).count(), 0, '운영실에게 센터 칸');
        assert.equal(await page.getByLabel('더 전할 말').count(), 0, 'AI 전용 메모 칸이 있습니다');
        // 빈 칸으로 다음 → 막힘 · 제목 칸에 초점
        await page.getByRole('button', { name: '다음', exact: true }).click();
        await page.getByText('제목을 입력하세요.').waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'title');
        await page.getByLabel('제목').fill(`[가짜] ${t.label} 시험 글`);
        if (t.category) {
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await page.getByText('분류를 고르세요.').waitFor();
          await page.getByLabel('분류').selectOption(t.category);
        }
        if (t.code === 'class_open') {
          assert.equal(await page.locator('[data-class-field="start_time"]').first().getAttribute('type'), 'time', '시간은 고르는 칸');
          assert.equal(await page.locator('[data-class-field="start_date"]').first().getAttribute('type'), 'date', '날짜는 고르는 칸');
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await page.getByText('반 목록을 고치세요', { exact: false }).waitFor();
          await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
          await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 안내 문장입니다.');
        } else {
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await page.getByText('본문을 입력하세요.').waitFor();
          await page.locator('[data-write-step] [data-field="body"]').fill(`가짜 시험 본문입니다. ${t.label}`);
        }
        if (shots) {
          await checkScreen(page, `주요 정보 ${t.label} ${width}`, width);
          await checkBar(page, `주요 정보 ${t.label} ${width}`, width, height);
          await shot(page, `info-${t.code}-${width}.png`);
        }
        await page.getByRole('button', { name: '다음', exact: true }).click();

        // 3. 미리보기: 방문자 글 페이지(같은 그리기 코드) · 여기서 고치면 미리보기에 바로
        await page.locator('[data-write-step="preview"]').waitFor();
        assert.equal(await stepNow(page), 'preview');
        const frame = page.frameLocator('[data-preview-frame]');
        await frame.locator('h1', { hasText: `[가짜] ${t.label} 시험 글` }).waitFor();
        if (t.code === 'class_open') await frame.locator('.post-table--classes').first().waitFor();
        assert.equal(await page.getByRole('button', { name: '다시 만들기' }).count(), 0, 'AI 다시 만들기 버튼이 있습니다');
        await page.locator('[data-write-step="preview"] [data-field="title"]').fill(`[가짜] ${t.label} 고친 제목`);
        await frame.locator('h1', { hasText: `[가짜] ${t.label} 고친 제목` }).waitFor({ timeout: 10_000 });
        if (width === 1440) {
          await page.locator('[data-preview-width="100%"]').click();
          await page.locator('[data-preview-pane] .adm-preview-wrap[data-scaled]').waitFor();
          await page.locator('[data-preview-width="390px"]').click();
        }
        if (shots) {
          await checkScreen(page, `미리보기 ${t.label} ${width}`, width);
          await checkBar(page, `미리보기 ${t.label} ${width}`, width, height);
          await page.waitForTimeout(300);
          await shot(page, `preview-${t.code}-${width}.png`);
        }
        await page.getByRole('button', { name: '다음', exact: true }).click();

        // 4. 확인 요청: 자동 검사 결과 → [확인 요청]
        await page.locator('[data-write-step="request"]').waitFor();
        assert.equal(await stepNow(page), 'request');
        await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
        assert.equal(await page.locator('[data-check-kind="banned"]').getAttribute('data-state'), 'done');
        assert.equal(await page.locator('[data-check-kind="privacy"]').getAttribute('data-state'), 'done');
        if (t.code === 'class_open') assert.equal(await page.locator('[data-check-kind="template"]').getAttribute('data-state'), 'done');
        assert.equal(await page.getByRole('button', { name: '공개', exact: true }).count(), 0, '운영실에게 공개 버튼');
        if (shots) {
          await checkScreen(page, `확인 요청 ${t.label} ${width}`, width);
          await checkBar(page, `확인 요청 ${t.label} ${width}`, width, height);
          await shot(page, `request-${t.code}-${width}.png`);
        }
        await request(page);
        const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
        assert.equal(post.template, t.code);
        assert.equal(post.type, t.type);
        assert.equal(post.status, 'pending');
        assert.equal(post.center_id, 'songdo');
        assert.equal(post.title, `[가짜] ${t.label} 고친 제목`);
        if (t.category) assert.equal(post.category, t.category);
        if (t.code === 'class_open') assert.deepEqual(post.template_data.classes.map((c) => [c.name, c.start_time, c.end_time, c.start_date]), [['[가짜] 반 A', '16:00', '17:30', '2027-06-07']]);
        else assert.equal(post.template_data, null);
        await page.getByText('원장님께 확인을 요청했습니다').first().waitFor();
        assert.equal(await page.locator('[data-write-status]').getAttribute('data-write-status'), 'pending');
        assert.match(page.url(), /\/admin\/write\/\?id=501$/);
        const listName = t.type === 'story' ? '센터 이야기 목록으로' : '공지사항 목록으로';
        assert.equal(await page.getByRole('link', { name: listName }).getAttribute('href'), t.type === 'story' ? '/admin/stories/' : '/admin/notices/');
        if (shots) {
          await checkScreen(page, `요청 뒤 ${t.label} ${width}`, width);
          await checkBar(page, `요청 뒤 ${t.label} ${width}`, width, height);
          await shot(page, `done-${t.code}-${width}.png`);
        }
        // 이 기기 보관본은 지워졌다
        assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).length), 0, '보관본이 남았습니다');
      });
    }
  }

  await scenario('글 만들기: 준비 중 틀(소식지 · 설명회·간담회 · 실적 소식)은 누를 수 없고 "준비 중입니다"', async () => {
    const page = await newPage(390);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/`);
    await page.locator('[data-write-step="pick"]').waitFor();
    for (const code of SOON) {
      const b = page.locator(`[data-template="${code}"]`);
      assert.equal(await b.isDisabled(), true, `${code} 를 누를 수 있습니다`);
      assert.match(await b.textContent(), /준비 중입니다/);
      await b.click({ force: true });
      assert.equal(await b.getAttribute('aria-pressed'), 'false');
    }
    for (const t of READY) assert.equal(await page.locator(`[data-template="${t.code}"]`).isDisabled(), false, `${t.code} 를 누를 수 없습니다`);
    assert.equal(await page.locator('[data-template]').count(), 8);
    await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    assert.equal(await stepNow(page), 'pick');
  });

  await scenario('글 만들기: 중간에 나간 뒤 다시 들어오면 그 걸음부터 이어 하기(목록의 "쓰던 새 글")', async () => {
    const page = await newPage(390);
    const tables = { posts: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    await page.getByLabel('제목').fill('[가짜] 쓰다 만 글');
    await page.locator('[data-write-step] [data-field="body"]').fill('쓰다 만 본문');
    await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
    // 목록으로 나갔다가
    await page.getByRole('link', { name: '← 목록으로' }).click();
    await page.locator('[data-local-write]').waitFor();
    assert.match(await page.locator('[data-local-write]').textContent(), /\[가짜\] 쓰다 만 글/);
    await page.locator('[data-local-write] a').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.getByLabel('제목').inputValue(), '[가짜] 쓰다 만 글');
    assert.equal(await page.locator('[data-write-step] [data-field="body"]').inputValue(), '쓰다 만 본문');
    await page.locator('[data-resume]').waitFor();
    // 미리보기 걸음에서 새로고침하면 미리보기 걸음으로
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.reload();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.equal(await stepNow(page), 'preview');
    assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0, '서버에 쓰지 않았어야 합니다');
    // 버리고 처음부터
    await page.locator('[data-resume-drop]').click();
    await page.locator('[data-write-step="pick"]').waitFor();
    assert.equal(await page.locator('[data-template][aria-pressed="true"]').count(), 0);

    // 서버에 임시저장한 글: 주소가 ?id= 로 바뀌고, 고치다 나가도 이어 하기
    await page.locator('[data-template="general_notice"]').click();
    await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    await page.getByLabel('제목').fill('[가짜] 임시저장 글');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
    assert.match(page.url(), /\?id=501$/);
    const saved = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(saved.status, 'draft');
    // 가짜 응답은 새 줄을 표에 남기지 않으므로 다시 읽을 줄을 넣어 둔다(저장 응답과 같은 값)
    tables.posts.push({ ...saved, id: 501, created_at: '2026-11-30T00:00:00Z', updated_at: null });
    assert.equal(await page.getByRole('button', { name: '이전' }).count(), 0, '저장한 글은 틀 고르기로 돌아가지 않음');
    await page.locator('[data-write-step] [data-field="body"]').fill('저장 뒤 고친 본문');
    await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
    await page.reload();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-write-step] [data-field="body"]').inputValue(), '저장 뒤 고친 본문');
  });

  for (const width of [360, 1440]) {
    await scenario(`글 만들기 ${width}px: 돌려보낸 글은 사유가 보이고 주요 정보부터 → 다시 확인 요청`, async () => {
      const page = await newPage(width);
      const posts = [
        {
          id: 31, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 돌려보낸 학급 안내', summary: null, body: '안내 문장', images: [], attachments: [],
          cover_url: null, pinned: false, consent_confirmed: false, status: 'draft', published_at: null, updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-04T00:00:00Z',
          requested_at: '2026-12-04T01:00:00Z', reviewed_at: '2026-12-05T00:00:00Z', return_reason: '[가짜] 개강일을 확인해 주세요', template: 'class_open',
          template_data: { classes: [{ name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월'], start_time: '16:00', end_time: '', start_date: '2027-06-07', desc: '' }] },
        },
      ];
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts } });
      // 목록 카드의 [수정]이 글 만들기 화면으로
      await page.goto(`${base}/admin/notices/`);
      const edit = page.locator('[data-post-id="31"] a', { hasText: '수정' });
      await edit.waitFor();
      assert.equal(await edit.getAttribute('href'), '/admin/write/?id=31');
      await edit.click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await stepNow(page), 'info');
      assert.match(await page.locator('[data-return-reason]').textContent(), /개강일을 확인해 주세요/);
      assert.equal(await page.locator('[data-step-nav] [data-step="pick"]').getAttribute('data-done'), '');
      await checkScreen(page, `돌려보낸 글 ${width}`, width);
      await shot(page, `returned-${width}.png`);
      await page.locator('[data-class-row="1"] [data-class-field="start_date"]').fill('2027-06-14');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
      assert.equal(patch.body.status, 'pending');
      assert.equal(patch.body.template, undefined, '고칠 때 template 칸을 보냈습니다');
      assert.equal(patch.body.template_data.classes[0].start_date, '2027-06-14');
      assert.ok(patch.search.includes('updated_at=eq.'), '읽은 뒤 바뀌었는지 조건이 없습니다');
      await page.locator('[data-write-done="pending"]').waitFor();
      // 요청 취소하고 고치기 → 주요 정보로
      await page.getByRole('button', { name: '요청 취소하고 고치기' }).click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body.status, 'draft');
    });
  }

  for (const width of [360, 1440]) {
    await scenario(`글 만들기 ${width}px: 자동 검사에 막힘(전화번호) — 요청을 보내지 않음`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=story`);
      await page.locator('[data-template="class_look"]').click();
      await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
      await page.getByLabel('제목').fill('가짜 시험 수업 살펴보기');
      await page.getByLabel('분류').selectOption('수업 모습');
      await page.locator('[data-write-step] [data-field="body"]').fill('문의는 010-1234-5678 로 주세요.');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check="blocked"]').waitFor();
      assert.equal(await page.locator('[data-check-kind="privacy"]').getAttribute('data-state'), 'bad');
      await page.getByRole('button', { name: '확인 요청', exact: true }).click();
      await page.getByText('자동 검사에 걸려 확인 요청하지 않았습니다.', { exact: false }).waitFor();
      await page.getByRole('button', { name: '확인 요청', exact: true }).click();
      await page.getByText('자동 검사에 걸려 확인 요청하지 않았습니다.', { exact: false }).waitFor();
      assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0, '막혔는데 저장 요청이 갔습니다');
      await checkScreen(page, `검사 막힘 ${width}`, width);
      await checkBar(page, `검사 막힘 ${width}`, width, height);
      await shot(page, `blocked-${width}.png`);
      // 고치면 통과
      await page.getByRole('button', { name: '이전' }).click();
      await page.locator('[data-write-step="preview"] [data-field="body"]').fill('수업 모습을 전합니다.');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check="ok"]').waitFor();
      await request(page);
    });
  }

  await scenario('글 만들기 1440px 원장님: 센터 고르기 · 마지막 걸음 [공개] → 공개했습니다', async () => {
    const page = await newPage(1440);
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-write-step="pick"]').waitFor();
    assert.deepEqual(await page.locator('[data-step-nav] li').allTextContents().then((x) => x.map((s) => s.replace(' (끝남)', ''))), ['틀 고르기', '주요 정보', '미리보기', '공개']);
    await page.locator('[data-template="general_notice"]').click();
    await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).click();
    const center = page.locator('[data-write-step] [data-field="center_id"]');
    await center.waitFor();
    assert.ok((await center.locator('option').first().textContent()).startsWith('통합'));
    await page.getByLabel('제목').fill('가짜 시험 통합 공지');
    await page.locator('[data-write-step] [data-field="body"]').fill('가짜 시험 본문입니다.');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check="ok"]').waitFor();
    assert.equal(await page.getByRole('button', { name: '확인 요청', exact: true }).count(), 0);
    await request(page, '공개');
    const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(post.status, 'published');
    assert.equal(post.center_id, null);
    await page.getByText('공개했습니다', { exact: true }).waitFor();
  });
}
