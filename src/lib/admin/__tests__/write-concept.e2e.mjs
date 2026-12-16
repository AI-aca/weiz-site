/**
 * 수업 살펴보기 [참고] 지키기 · 확인 관문(P5 PR-1 — 계획서 Kc7Lq2Wx9Tn4Rb8 5-1 · 5-4, #170 채점 권고 2 · 3) 가짜 응답 시험.
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 실제 DB · 보관함 · AI 를 부르지 않는다(도구는 mock.mjs).
 *
 * - 글 만들기(운영실 임시저장 글, AI [참고] 확인 전): 주요 정보 본문 도움말의 [참고] 안내 한 줄 → 칸을 고쳐도 [참고]가 남음 →
 *   미리보기 노란 확인 칸(미리보기 iframe 에 [참고] 상자) → 확인 전 [다음]은 막히고 확인 칸으로 초점 → "읽었고 맞습니다" → 확인 요청 →
 *   저장 요청의 template_data.concept 가 그대로 · checked_by_teacher: true (360 · 1280, axe · 44px · 16px, 캡처)
 * - [참고] 빼기(한 번 묻기) → 확인 칸이 사라지고 저장 요청에 concept 없음
 * - 원장님 글쓰기 화면(#edit-): 확인 전 AI [참고]가 있는 공개 글은 글 만들기 화면으로 넘어간다. 확인한 [참고]가 있는 글은 그 화면에서 고쳐 저장해도 concept 가 남는다
 * - 확인 대기 화면: 확인 전 AI [참고]는 [공개]를 막고 [글 만들기 화면에서 열기] 단추
 * - 손으로 쓰는 수업 살펴보기(flow-fix-f 다): 글쓰기 화면 본문 서식 줄의 [참고 넣기](분류가 수업 살펴보기일 때만) → 본문 끝에 틀 · 또 누르면 그 자리로 →
 *   안내 글자 · 빈 원리는 확인 요청을 막고 본문의 그 자리를 고름 → 채우면 요청. AI [참고]가 있는 글은 넣지 않고 안내. 확인 대기 화면도 [공개]를 막음
 * - 머리의 마지막으로 고친 때(flow-fix-f 가): 글쓰기 화면 고쳐서 공개 · 확인 요청 뒤 · 글 만들기 화면 확인 요청 뒤 상태 줄이 서버 시각으로 바로 바뀜
 * 시험 글자에는 "[가짜]"를 붙인다. 캡처: reports/write-concept/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { checkBar, request, stepNow, waitDrawn } from './write.e2e.mjs';
import { CONCEPT_GATE_TEXT } from '../template-gate.ts';
import { LOOK_CONCEPT_TEXT } from '../editor/look-concept.ts';
import { CONCEPT_BODY_TEXT, CONCEPT_SKELETON } from '../editor/concept-body.ts';

const OUT = path.join(ROOT, 'reports', 'write-concept');
const STORE = 'https://fake.supabase.co/storage/v1/object/public/media/songdo/posts/2026/';
const u = (i, small = false) => `${STORE}${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}${small ? '.w800' : ''}.webp`;
const CHECKS = [1, 2, 3].map((i) => ({ url: u(i), faces: 1, boxes: 0, auto: 1, none: false }));
const IMAGES = [1, 2, 3].map((i) => ({ url: u(i), alt: '', width: 1600, height: 1200, thumb: u(i, true) }));

const CONCEPT = {
  title: '[가짜] 상태 변화란?',
  card: { kind: 'compare', left: { label: '[가짜] 얼음', line: '[가짜] 모양이 그대로' }, right: { label: '[가짜] 물', line: '[가짜] 그릇 모양을 따름' }, band: '[가짜] 열이 모습을 바꿉니다' },
  definition: '[가짜] 물질이 고체 · 액체 · 기체로 모습을 바꾸는 것을 상태 변화라고 합니다.',
  principle: '[가짜] 열을 받으면 알갱이 사이가 멀어집니다.',
  examples: ['[가짜] 젖은 빨래가 마릅니다.'],
  ai: true,
};

function lookRow(id, status, over = {}) {
  return {
    id, type: 'story', center_id: 'songdo', category: '수업 살펴보기', title: '[가짜] 얼음이 녹는 모습을 본 수업', summary: '[가짜] 얼음이 물로 바뀌는 모습을 보았습니다.',
    body: '[가짜] 얼음을 컵에 담아 두었습니다.\n\n[이미지 1 2 3]\n\n[가짜] 얼음이 녹아 물이 되었습니다.', cover_url: null, images: IMAGES, attachments: [],
    pinned: false, consent_confirmed: false, status, published_at: status === 'published' ? '2026-12-10T00:00:00Z' : null, requested_at: status === 'pending' ? '2026-12-15T01:00:00Z' : null,
    requested_by: status === 'pending' ? MANAGER.id : null, reviewed_at: null, return_reason: null, author_id: MANAGER.id, template: 'class_look',
    template_data: { lesson: '[가짜] 물의 상태 변화', subject: '과학', grade: '', activities: ['[가짜] 얼음 녹이기'], photo_checks: CHECKS, concept: CONCEPT },
    created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T01:00:00Z', ...over,
  };
}

const patches = (log) => log.filter((l) => l.table === 'posts' && l.method === 'PATCH');
/** 사진 주소(가짜 보관함)는 작은 그림으로 답한다 */
async function fakeImages(page) {
  const { default: sharp } = await import('sharp');
  const tiny = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#7a8899' } }).webp().toBuffer();
  await page.route((url) => url.href.startsWith('https://fake.supabase.co/'), (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: tiny }));
}
async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}
/** 주요 정보 → 만들기(AI 걸음, 화면 P5 — 부르지 않고 [다음]) → 미리보기 */
async function toPreview(page) {
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="preview"]').waitFor();
}
/** 미리보기 iframe 안의 [참고] 상자 수 */
const frameConcepts = (page) => page.frameLocator('iframe[data-preview-frame]').locator('section.post-concept').count();

export async function writeConceptScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1280]) {
    await scenario(`[참고] 확인 ${width}px 운영실: 칸을 고쳐도 남음 → 미리보기 노란 칸 · 확인 전 막힘 → "읽었고 맞습니다" → 확인 요청(concept 그대로 + 확인 표시)`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      await fakeImages(page);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(71, 'draft')], post_sources: [] } });
      await page.goto(`${base}/admin/write/?id=71`);
      await page.locator('[data-write-step="info"] [data-story-fields]').waitFor();
      // #170 권고 2: 손으로 쓰는 사람을 위한 [참고] 안내 한 줄(본문 칸 도움말)
      assert.match(await page.locator('[data-write-step="info"] .adm-help', { hasText: LOOK_CONCEPT_TEXT.bodyHelp }).first().innerText(), /글 끝 \[참고\] 상자/);
      // #170 권고 3: 칸을 고쳐도(칸 조각은 아는 칸만 돌려준다) [참고]는 남는다
      await page.locator('[data-fact="lesson"] [data-fact-input]').fill('[가짜] 물의 상태 변화를 본 수업');
      await toPreview(page);
      await waitDrawn(page, 0);
      const box = page.locator('[data-concept-check]');
      assert.equal(await box.getAttribute('data-concept-state'), 'waiting');
      assert.equal(await frameConcepts(page), 1, '미리보기에 확인 전 [참고] 상자가 보이지 않습니다');
      await checkScreen(page, `[참고] 확인 칸 ${width}`, width);
      await checkBar(page, `[참고] 확인 칸 ${width}`, width, height);
      await shot(page, `concept-waiting-${width}.png`);
      // 확인 전 [다음]: 막히고 확인 칸으로 초점, 저장 요청 없음
      await page.getByRole('button', { name: '다음', exact: true }).click();
      // 고치는 법은 확인 칸 바로 아래(../field-error.ts — 칸 아래 글이 있으면 아래 상자는 짧게)
      await page.locator('[data-concept-check]').getByText(CONCEPT_GATE_TEXT.pending).waitFor();
      await page.waitForFunction(() => document.activeElement?.hasAttribute('data-concept-ok'));
      assert.equal(await stepNow(page), 'preview');
      assert.equal(patches(log).length, 0);
      await shot(page, `concept-blocked-${width}.png`);
      // 확인 → 다음 → 확인 요청
      await page.getByLabel(LOOK_CONCEPT_TEXT.ok).check();
      await page.locator('[data-concept-check][data-concept-state="checked"]').waitFor();
      await shot(page, `concept-checked-${width}.png`);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      // 완료 화면에도 상태 줄(상태 · 마지막으로 고친 때 — 서버가 돌려준 시각, 가짜 DB 는 2026-12-06T0n:00Z)
      assert.match((await page.locator('[data-write-step="request"] [data-status-line]').innerText()).replace(/\s+/g, ' '), /확인 대기 · 마지막으로 고친 때 2026\. 12\. 06\. /);
      const saved = patches(log).at(-1).body;
      assert.equal(saved.status, 'pending');
      assert.equal(saved.template_data.lesson, '[가짜] 물의 상태 변화를 본 수업');
      assert.deepEqual(saved.template_data.concept, { ...CONCEPT, checked_by_teacher: true }, '저장 자료의 [참고]가 바뀌었거나 사라졌습니다');
      assert.equal(saved.template_data.photo_checks.length, 3);
    });
  }

  // #174 · #176 병합: 글 만들기 화면에서 틀 글을 다시 저장해도 칸이 없는 정리 그림(points · timeline)과 [참고](concept)가 모두 남는다
  await scenario('[참고] 360px 글 만들기 다시 저장: 칸을 고치고 임시저장해도 points · timeline · concept 셋 다 그대로', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const visuals = { points: ['[가짜] 요점 하나', '[가짜] 요점 둘'], timeline: [{ date: '2027-03-02', label: '[가짜] 관찰 시작' }] };
    const row = lookRow(73, 'draft');
    row.template_data = { ...row.template_data, ...visuals };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] } });
    await page.goto(`${base}/admin/write/?id=73`);
    await page.locator('[data-write-step="info"] [data-story-fields]').waitFor();
    await page.locator('[data-fact="lesson"] [data-fact-input]').fill('[가짜] 물의 상태 변화를 다시 본 수업');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다', { exact: false }).first().waitFor();
    const saved = patches(log).at(-1)?.body;
    assert.ok(saved, '임시저장 요청이 없습니다');
    assert.equal(saved.template_data.lesson, '[가짜] 물의 상태 변화를 다시 본 수업');
    assert.deepEqual(saved.template_data.points, visuals.points, 'points 가 사라졌습니다');
    assert.deepEqual(saved.template_data.timeline, visuals.timeline, 'timeline 이 사라졌습니다');
    assert.deepEqual(saved.template_data.concept, CONCEPT, '[참고]가 바뀌었거나 사라졌습니다');
  });

  await scenario('[참고] 빼기 360px: 한 번 묻고 빼면 확인 칸이 사라지고 [빼기 되돌리기] → 되살림 → 다시 빼면 확인 요청 저장에 concept 없음', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(72, 'draft')], post_sources: [] } });
    await page.goto(`${base}/admin/write/?id=72`);
    await page.locator('[data-write-step="info"] [data-story-fields]').waitFor();
    await toPreview(page);
    await page.locator('[data-concept-check]').waitFor();
    await page.locator('[data-concept-drop]').click();
    // 잘못 뺐을 때: [빼기 되돌리기](#176 채점 권고 2)로 되살리고 다시 뺀다
    await page.locator('[data-concept-undo]').waitFor();
    await page.waitForFunction(() => document.activeElement?.hasAttribute('data-concept-undo-btn'));
    await checkScreen(page, '[참고] 빼기 되돌리기 360', 360);
    await page.locator('[data-concept-undo-btn]').click();
    await page.locator('[data-concept-check][data-concept-state="waiting"]').waitFor();
    assert.equal(await page.locator('[data-concept-undo]').count(), 0);
    await page.locator('[data-concept-drop]').click();
    await page.locator('[data-concept-undo]').waitFor();
    await page.locator('[data-concept-check]').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await request(page);
    const saved = patches(log).at(-1).body;
    assert.equal('concept' in saved.template_data, false);
    assert.equal(saved.template_data.lesson, '[가짜] 물의 상태 변화');
  });

  await scenario('[참고] 360px 원장님 글쓰기 화면: 확인 전 AI [참고] 공개 글은 글 만들기 화면으로, 확인한 [참고] 글은 고쳐 저장해도 concept 가 남음', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const checked = lookRow(74, 'published', { template_data: { ...lookRow(74, 'published').template_data, concept: { ...CONCEPT, checked_by_teacher: true } } });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [lookRow(73, 'published'), checked], post_sources: [] } });
    // 확인 전: 글쓰기 화면이 글 만들기 화면으로 넘긴다(확인 칸이 거기에만 있다 — template-gate.ts writeOpens)
    await page.goto(`${base}/admin/stories/#edit-73`);
    await page.waitForURL(/\/admin\/write\/\?id=73/);
    await page.locator('[data-write-step="info"]').waitFor();
    // 확인한 [참고]: 글쓰기 화면에서 요약을 고쳐 [고쳐서 공개] → concept 그대로
    await page.goto(`${base}/admin/stories/#edit-74`);
    await page.locator('[data-post-form], form').first().waitFor();
    // 머리: 마지막으로 고친 때(연 줄의 updated_at — 한국 시간)
    assert.equal(await page.locator('[data-post-edited]').innerText(), '마지막으로 고친 때 2026. 12. 15. 10:00');
    // AI 가 쓴 [참고]가 있는 글: [참고 넣기]는 보이되 넣지 않고 글 만들기 화면 안내만(두 번째 상자를 만들지 않음)
    const before = await page.locator('textarea[data-field="body"]').inputValue();
    await page.locator('[data-format="concept"]').click();
    await page.locator('[data-admin-toast]', { hasText: CONCEPT_BODY_TEXT.aiHas }).waitFor();
    assert.equal(await page.locator('textarea[data-field="body"]').inputValue(), before);
    const summary = page.locator('textarea[data-field="summary"], [data-field="summary"]').first();
    await summary.fill('[가짜] 고친 요약입니다.');
    const fix = page.locator('[data-post-actions] button', { hasText: '고쳐서 공개' });
    await fix.click();
    const confirm = page.getByText('같은 버튼을 한 번 더 누르면', { exact: false });
    for (let i = 0; i < 50 && !patches(log).length; i++) {
      if (await confirm.count()) await fix.click();
      await page.waitForTimeout(100);
    }
    const saved = patches(log).at(-1)?.body;
    assert.ok(saved, '고쳐서 공개 요청이 없습니다');
    assert.deepEqual(saved.template_data.concept, { ...CONCEPT, checked_by_teacher: true }, '글쓰기 화면 저장에서 [참고]가 사라졌습니다');
    // 고쳐서 공개 뒤: 알림이 사라져도 머리의 마지막으로 고친 때가 서버 시각으로 바뀌어 남는다
    await page.waitForFunction(() => /^마지막으로 고친 때 2026\. 12\. 06\. /.test(document.querySelector('[data-post-edited]')?.textContent ?? ''));
    assert.equal(await page.locator('[data-post-state]').getAttribute('data-post-state'), 'published');
  });

  await scenario('[참고] 360px 원장님 확인 대기: 확인 전 AI [참고]는 [공개]를 막고 [글 만들기 화면에서 열기] 단추', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [lookRow(75, 'pending')], post_sources: [] }, counts: { posts: 1 } });
    await page.goto(`${base}/admin/review/#post-75`);
    const waiting = page.locator('[data-review-concept="waiting"]');
    await waiting.waitFor();
    assert.equal(await waiting.locator('[data-concept-open="75"]').getAttribute('href'), '/admin/write/?id=75&from=review');
    await checkScreen(page, '[참고] 확인 대기 360', 360);
    await shot(page, 'concept-review-360.png');
    const publish = page.getByRole('button', { name: '공개', exact: true });
    await publish.click();
    const err = page.locator('[data-post-error]:not([hidden])');
    for (let i = 0; i < 3 && !(await err.locator('[data-concept-open]').count()); i++) {
      // 대괄호 글자 확인("[가짜]")이 먼저 나오면 한 번 더 누른다
      await page.waitForTimeout(150);
      if (await page.getByText('같은 버튼을 한 번 더 누르면', { exact: false }).count()) await publish.click();
    }
    await err.locator('[data-concept-open="75"]').waitFor();
    assert.equal(patches(log).length, 0, '[참고] 확인 전인데 공개 요청이 갔습니다');
    // 단추를 누르면 글 만들기 화면(원장님 · 확인 대기 글도 연다)
    await err.locator('[data-concept-open="75"]').click();
    await page.waitForURL(/\/admin\/write\/\?id=75&from=review/);
    await page.locator('[data-write-step]').first().waitFor();
  });
  // [고치기](P5 PR-3 — 총괄 추가 2): 글 부분만 고침 · 카드만 빼기 · 고친 뒤 다시 확인
  for (const width of [360, 1280]) {
    await scenario(`[참고] 고치기 ${width}px: 확인한 [참고]의 제목 · 용어 뜻 · 원리 · 생활 예를 고침(길이 검사) → 확인이 풀림 → 카드만 빼기 → 다시 확인 → 확인 요청`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      await fakeImages(page);
      const row = lookRow(76, 'draft');
      row.template_data = { ...row.template_data, concept: { ...CONCEPT, checked_by_teacher: true } };
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] } });
      await page.goto(`${base}/admin/write/?id=76`);
      await page.locator('[data-write-step="info"] [data-story-fields]').waitFor();
      await toPreview(page);
      await waitDrawn(page, 0);
      assert.equal(await page.locator('[data-concept-check]').getAttribute('data-concept-state'), 'checked');
      // [글 고치기] → 칸이 열리고 첫 칸(제목)에 초점
      await page.locator('[data-concept-edit]').click();
      assert.equal(await page.locator('[data-concept-edit]').getAttribute('aria-expanded'), 'true');
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-concept-field') === 'title');
      assert.equal(await page.locator('[data-concept-field="title"]').inputValue(), CONCEPT.title);
      // 제목: 비우면 · 한도를 넘기면 막고 제목 칸으로 초점(관리자 작은 고침 6)
      await page.locator('[data-concept-field="title"]').fill('');
      await page.locator('[data-concept-save]').click();
      assert.equal(await page.locator('[data-concept-edit-error]').innerText(), LOOK_CONCEPT_TEXT.needTitle);
      await page.locator('[data-concept-field="title"]').fill('[가짜] 아주 길게 늘여 쓴 참고 상자 제목입니다');
      await page.locator('[data-concept-save]').click();
      assert.match(await page.locator('[data-concept-edit-error]').innerText(), /자까지 줄여 주세요/);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-concept-field')), 'title');
      assert.equal(await page.locator('[data-concept-check]').getAttribute('data-concept-state'), 'checked', '막혔는데 자료가 바뀜');
      await page.locator('[data-concept-field="title"]').fill('[가짜] 고친 제목');
      assert.equal(await page.locator('[data-concept-field="definition"]').inputValue(), CONCEPT.definition);
      // 길이를 넘기면 막고 칸 아래에 고치는 법
      await page.locator('[data-concept-field="definition"]').fill('[가짜] 긴 뜻'.repeat(40));
      await page.locator('[data-concept-save]').click();
      await page.locator('[data-concept-edit-error]:not([hidden])').waitFor();
      assert.match(await page.locator('[data-concept-edit-error]').innerText(), /줄여 주세요/);
      assert.equal(await page.locator('[data-concept-check]').getAttribute('data-concept-state'), 'checked', '막혔는데 자료가 바뀜');
      await checkScreen(page, `[참고] 고치기 ${width}`, width);
      await checkBar(page, `[참고] 고치기 ${width}`, width, height);
      await shot(page, `concept-edit-${width}.png`);
      await page.locator('[data-concept-field="definition"]').fill('[가짜] 고친 용어 뜻입니다.');
      await page.locator('[data-concept-field="example-2"]').fill('[가짜] 얼음물 컵 겉에 물방울이 맺힙니다.');
      await page.locator('[data-concept-save]').click();
      // 고치면 확인이 풀리고(노란 칸) 확인 칸으로 초점
      await page.locator('[data-concept-check][data-concept-state="waiting"]').waitFor();
      assert.equal(await page.locator('[data-concept-check] .adm-concept-check__name').textContent(), ' — [가짜] 고친 제목');
      await page.waitForFunction(() => document.activeElement?.hasAttribute('data-concept-ok'));
      // 카드만 빼기(한 번 묻는다 — 기본 수락)
      await page.locator('[data-concept-card-drop]').click();
      await page.locator('[data-concept-card-drop]').waitFor({ state: 'detached' });
      assert.equal(await page.locator('[data-concept-check]').getAttribute('data-concept-state'), 'waiting');
      await shot(page, `concept-edited-${width}.png`);
      await page.getByLabel(LOOK_CONCEPT_TEXT.ok).check();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const saved = patches(log).at(-1).body.template_data.concept;
      const rest = { ...CONCEPT };
      delete rest.card;
      assert.deepEqual(saved, { ...rest, title: '[가짜] 고친 제목', definition: '[가짜] 고친 용어 뜻입니다.', examples: [...CONCEPT.examples, '[가짜] 얼음물 컵 겉에 물방울이 맺힙니다.'], checked_by_teacher: true });
    });
  }

  // 손으로 쓰는 수업 살펴보기(flow-fix-f 다): 글쓰기 화면(#edit-) 본문 서식 줄의 [참고 넣기]
  for (const width of [360, 1280]) {
    await scenario(`[참고 넣기] ${width}px 운영실 글쓰기 화면: 수업 살펴보기일 때만 단추 → 본문 끝에 틀 · 또 누르면 그 자리로 → 안내 글자 · 빈 원리는 확인 요청을 막고 그 자리 → 채우면 요청 · 머리 시각 바뀜`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      const row = handRow(81, 'draft');
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] } });
      await page.goto(`${base}/admin/stories/#edit-81`);
      const body = page.locator('textarea[data-field="body"]');
      await body.waitFor();
      const picked = () => body.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd));
      const btn = page.locator('[data-format="concept"]');
      assert.equal(await btn.isVisible(), false, '센터 이모저모 글에 [참고 넣기]가 보입니다');
      await page.getByLabel('분류').selectOption('수업 살펴보기');
      assert.equal(await btn.isVisible(), true, '수업 살펴보기로 바꿨는데 [참고 넣기]가 없습니다');
      assert.equal((await btn.innerText()).trim(), CONCEPT_BODY_TEXT.button);
      await checkScreen(page, `[참고 넣기] 단추 ${width}`, width);
      await shot(page, `concept-body-before-${width}.png`);
      // 커서가 본문 가운데 있어도 본문 끝에 넣는다(가운데 넣으면 뒤 문단이 상자로 빨려 들어감) · 제목 안내 글자를 고른다
      await body.evaluate((el) => el.setSelectionRange(3, 3));
      await btn.click();
      const v1 = await body.inputValue();
      assert.equal(v1, `${row.body}\n\n${CONCEPT_SKELETON}\n`);
      assert.equal(await picked(), CONCEPT_BODY_TEXT.titleGuide);
      await page.locator('[data-admin-toast]', { hasText: CONCEPT_BODY_TEXT.inserted }).waitFor();
      await checkScreen(page, `[참고 넣기] 넣음 ${width}`, width);
      await shot(page, `concept-body-inserted-${width}.png`);
      // 또 누르면 넣지 않고 그 소제목 줄로
      await body.evaluate((el) => el.setSelectionRange(0, 0));
      await btn.click();
      assert.equal(await body.inputValue(), v1, '두 번째 [참고]를 넣었습니다');
      assert.equal(await picked(), `## [참고] ${CONCEPT_BODY_TEXT.titleGuide}`);
      await page.locator('[data-admin-toast]', { hasText: CONCEPT_BODY_TEXT.moved }).waitFor();
      // 안내 글자가 남은 채 확인 요청 → 막고 본문의 그 자리를 고름 · 고치는 법은 본문 칸 바로 아래(../field-error.ts) · 저장 요청 없음
      const req = page.getByRole('button', { name: '확인 요청', exact: true });
      await req.click();
      const fieldErr = page.locator('.adm-field--body [data-field-error]');
      await fieldErr.waitFor();
      assert.equal((await fieldErr.innerText()).trim(), CONCEPT_BODY_TEXT.guideLeft('[참고] 제목'));
      assert.equal(await body.getAttribute('aria-invalid'), 'true');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'body');
      assert.equal(await picked(), CONCEPT_BODY_TEXT.titleGuide);
      assert.equal(patches(log).length, 0, '안내 글자가 남았는데 저장 요청이 갔습니다');
      await checkBar(page, `[참고 넣기] 막힘 ${width}`, width, height);
      await shot(page, `concept-body-blocked-${width}.png`);
      // 안내 글자를 지우고 원리만 비우면 원리 소제목을 고르고 막는다
      let v = v1
        .replace(CONCEPT_BODY_TEXT.titleGuide, '[가짜] 증발')
        .replace(CONCEPT_BODY_TEXT.definitionGuide, '[가짜] 액체가 기체로 바뀌는 것입니다.')
        .replace(`${CONCEPT_BODY_TEXT.principleGuide}\n\n`, '')
        .replace(`- ${CONCEPT_BODY_TEXT.examplesGuide}`, '- [가짜] 젖은 빨래가 마릅니다.');
      await body.fill(v);
      await req.click();
      await page.waitForFunction((m) => document.querySelector('.adm-field--body [data-field-error]')?.textContent?.trim() === m, LOOK_CONCEPT_TEXT.needPrinciple);
      assert.equal(await picked(), '### 원리');
      assert.equal(patches(log).length, 0, '원리가 빈 [참고]인데 저장 요청이 갔습니다');
      // 채우면 요청(소제목 머리의 [참고]는 대괄호 확인을 묻지 않는다 — "[가짜]"는 묻는다)
      v = v.replace('### 원리\n\n', '### 원리\n\n[가짜] 열을 받으면 물이 수증기로 바뀝니다.\n\n');
      await body.fill(v);
      assert.equal(await page.locator('[data-post-edited]').innerText(), '마지막으로 고친 때 2026. 12. 15. 10:00');
      await req.click();
      const confirm = page.getByText('같은 버튼을 한 번 더 누르면', { exact: false });
      for (let i = 0; i < 200 && !patches(log).length; i++) {
        if (await confirm.count()) await req.click();
        await page.waitForTimeout(100);
      }
      const saved = patches(log).at(-1)?.body;
      const shown = await page.evaluate(() => [...document.querySelectorAll('[data-post-error], [data-field-error]')].filter((e) => !e.hidden && e.textContent.trim()).map((e) => e.textContent.trim()).join(' / '));
      assert.ok(saved, `확인 요청이 없습니다: ${shown}`);
      assert.equal(saved.status, 'pending');
      assert.equal(saved.category, '수업 살펴보기');
      assert.equal(saved.body, v.trimEnd(), '저장 본문(끝 빈 줄은 저장 때 정리)');
      // 확인 요청 뒤 머리: 확인 대기 · 요청 시각 · 마지막으로 고친 때(서버 시각)
      await page.waitForFunction(() => document.querySelector('[data-post-state]')?.getAttribute('data-post-state') === 'pending');
      assert.match(await page.locator('[data-post-edited]').innerText(), /^마지막으로 고친 때 2026\. 12\. 06\. /);
      await shot(page, `concept-body-requested-${width}.png`);
    });
  }

  await scenario('[참고 넣기] 360px 원장님 확인 대기: 안내 글자가 남은 손글 [참고]는 [공개]를 막고 고칠 곳을 알림', async () => {
    const page = await newPage(360);
    const row = handRow(82, 'pending', { category: '수업 살펴보기', body: `${handRow(82, 'pending').body}\n\n${CONCEPT_SKELETON}\n`, requested_at: '2026-12-15T01:00:00Z', requested_by: MANAGER.id });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] }, counts: { posts: 1 } });
    await page.goto(`${base}/admin/review/#post-82`);
    const note = page.locator('[data-review-concept-body]');
    await note.waitFor();
    assert.match(await note.innerText(), /\[참고\] 제목에 안내 글자가 남아 있습니다/);
    const publish = page.getByRole('button', { name: '공개', exact: true });
    const err = page.locator('[data-post-error]:not([hidden])');
    for (let i = 0; i < 4 && !/안내 글자/.test((await err.count()) ? await err.innerText() : ''); i++) {
      await publish.click();
      await page.waitForTimeout(150);
    }
    assert.match(await err.innerText(), /안내 글자가 남아 있습니다/);
    assert.equal(patches(log).length, 0, '안내 글자가 남았는데 공개 요청이 갔습니다');
    await shot(page, 'concept-body-review-360.png');
  });
}

/** 손으로 쓴 센터 이야기(틀 없음 · 사진 없음) */
function handRow(id, status, over = {}) {
  return {
    id, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '[가짜] 물이 끓는 모습을 본 수업', summary: '[가짜] 물을 끓여 보았습니다.',
    body: '[가짜] 물을 냄비에 담아 끓였습니다.', cover_url: null, images: [], attachments: [],
    pinned: false, consent_confirmed: false, status, published_at: null, requested_at: null, requested_by: null, reviewed_at: null, return_reason: null,
    author_id: MANAGER.id, template: null, template_data: null, created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T01:00:00Z', ...over,
  };
}
