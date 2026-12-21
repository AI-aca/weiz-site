/**
 * 일반 공지 · 센터 이모저모 AI 글 만들기(원장님 요구 2026-12-16 — "가장 적게 넣어도 편하게, AI 는 결과가 눈에 띄게 좋아지는 곳에,
 * 정보가 모자라면 지어내지 않고 되묻기") 화면 시험. editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(묶음 ai-more).
 *
 * 서버 함수 ai-write 는 저장소의 실제 흐름(supabase/functions/ai-write/handler.ts handle)을 가짜 모드(AI_WRITE_MODE=fake — 제미나이를 부르지 않음)로
 * 이 시험 안에서 돌려 응답을 만든다(ai-image.e2e.mjs 와 같은 방법) — 화면 요청 · 서버 약속 · 기본 닫힘(AI_WRITE_TEMPLATES) · 검사가 함께 맞는지 본다.
 * 실제 DB · 보관함 · AI 에 닿지 않는다(도구는 mock.mjs). 시험 글자에는 "[가짜]"를 붙인다.
 *
 * 일반 공지(general_notice — 메모 한 덩어리 → 제목 · 요약 · 본문)
 *   G1 360 · 1280 통과: 본문을 비우고 [다음] → 만들기 첫 화면([AI 로 글 만들기] 보임 · [다음] 보조 · [AI 글 없이 직접 쓰기] 아래) →
 *      메모만 보냄(칸 값 · 전화번호 없음) → [이 글 쓰기] → 미리보기 → [AI 글 넣기 전으로 되돌리기] → 다시 [이 글 쓰기] → 확인 요청(원본 기록)
 *   G2 고장([가짜:고장]) · 닫힘(AI_WRITE_TEMPLATES 에 없음) · 걸림([가짜:불합격]) → 쉬운 말 · [AI 글 없이 직접 쓰기] → 직접 써서 확인 요청
 *   G3 늦음(12초 — 10초에 끊지 않음) · 메모 없이 누름(부르지 않음) · AI 없이 [다음] → 직접 쓰는 길 끝까지
 * 센터 이모저모(center_misc — 가린 사진 + 한 줄 → 짧은 글, DB 에는 template null · 분류 센터 이모저모)
 *   M1 360 · 1280 새 글: 틀 고르기 [센터 이모저모] → 사진 가리기 → [다음] → 만들기 첫 화면 → 한 줄 + 메모 → 먼저 임시저장(임시 제목 = 첫 줄 ·
 *      template null · 분류) → post_id 로 부름(line · memo 나눔) → 대표 사진 자동 → [이 글 쓰기] → 되돌리기 → 확인 요청 · 새로 고침해도 이 화면
 *   M2 되묻기 → 하나 고르고 하나 건너뜀 → 글 / 모두 건너뛰기 → 짧은 글
 *   M3 고장 · 닫힘 · 걸림(이름 · 학교 · 날짜 · 점수) → 쉬운 말 · [AI 글 없이 직접 쓰기] → 직접 써서 확인 요청 · 늦음 · 한 줄 없이 누름
 * 캡처: reports/ai-more/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, ROOT, SLOW_MS, checkScreen, mock, slow, supabaseOrigin } from './mock.mjs';
import { checkBar, request, stepNow, waitDrawn } from './write.e2e.mjs';
import { fakePhotos, passMask } from './photo-mask.e2e.mjs';
import { fakeImages } from './look-write.e2e.mjs';
import { WANT, assertFirstView, firstView } from './make-polish.mjs';
import { handle } from '../../../../supabase/functions/ai-write/handler.ts';
import { FAKE_PASS_GENERAL } from '../../../../supabase/functions/ai-write/fake.ts';

const OUT = path.join(ROOT, 'reports', 'ai-more');
/** 화면 시험이 바라는 문구(화면 모듈 값을 가져오지 않는다 — 고치기 전 코드로 돌려도 이 파일은 읽힌다) */
const WANT_MORE = {
  generalNoMemo: '무엇을 · 언제 · 누구에게 알리는지 AI 에게 전할 말에 적어 주세요.',
  miscNoLine: 'AI 에게 전할 말 첫 줄에 무슨 일이었는지 한 줄을 적어 주세요.',
  off: '지금은 AI 글 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  undone: 'AI 글을 넣기 전으로 되돌렸습니다.',
};
/** 미리보기 [AI 글 넣기 전으로 되돌리기] 도움말(수업 살펴보기 문구는 수업 살펴보기 글에서만 — 1221b G3) */
const undoHelp = (page) => page.locator('[data-ai-undo] .adm-help').textContent();
/** 되돌린 알림은 미리보기 옆 칸 안에 — 화면 아래에 떠 본문 칸 첫 줄을 덮는 알림(adm-toast)으로 띄우지 않는다(1221b G4) */
async function assertUndoneInline(page, where) {
  await page.locator('[data-ai-undone]', { hasText: WANT_MORE.undone }).waitFor();
  assert.equal(await page.locator('[data-admin-toast]:not([hidden])').count(), 0, `${where}: 되돌린 알림이 화면 위에 떠 본문 칸을 덮음`);
  assert.equal(await page.locator('[data-step-announce]').textContent(), WANT_MORE.undone, `${where}: 화면 읽기 도구 알림`);
}
const OPEN = { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open,general_notice,center_misc' };
const CLOSED = { AI_WRITE_MODE: 'fake', AI_WRITE_TEMPLATES: 'class_open' };
const STORE_BASE = 'https://fake.supabase.co/storage/v1/object/public/media/';
const STORE = `${STORE_BASE}songdo/posts/2026/`;
const u = (i, small = false) => `${STORE}${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}${small ? '.w800' : ''}.webp`;
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 7, 7]);

/**
 * 서버 함수(가짜 모드)를 이 시험 안에서 돌린다. 부른 사람은 송도 센터 관리자, 저장된 글은 mock 표(tables.posts — 화면이 넣은 글 포함)에서 읽는다.
 * base = 저장소 공개 주소 앞부분(서버 photoGate 가 사진 주소를 이것과 대조한다)
 */
function aiFn(tables, { env = OPEN, base = STORE_BASE } = {}) {
  let run = 600;
  const deps = {
    env,
    userId: async () => 'u-songdo',
    admin: async () => ({ role: 'manager', center_id: 'songdo' }),
    centerName: async (c) => ({ songdo: '송도센터' })[c] ?? null,
    post: async (id) => {
      const r = (tables.posts ?? []).find((x) => x.id === id);
      return r ? { center_id: r.center_id ?? null, template: r.template ?? null, category: r.category ?? null, photo_checks: r.template_data?.photo_checks ?? null } : null;
    },
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: (run += 1), tries_left: 2 }, error: null }),
    finish: async () => ({ error: null }),
    fetch: async () => {
      throw new Error('가짜 모드에서 실제 fetch 를 부름');
    },
    now: () => Date.now(),
    sleep: async () => {},
    log: () => {},
    mediaBase: base,
    photo: async () => WEBP,
    askedBefore: async () => false,
  };
  return async (body) => {
    const r = await handle('POST', 'Bearer t', async () => body, deps);
    return { http: r.status, body: r.body };
  };
}

const calls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-write').map((l) => l.body);
const sources = (log) => log.filter((l) => l.table === 'post_sources' && l.method !== 'GET' && l.method !== 'HEAD');
const patches = (log) => log.filter((l) => l.method === 'PATCH' && l.table === 'posts');
const makeBtn = (page) => page.locator('[data-action="ai-make"]');
const direct = (page) => page.locator('[data-ai-direct-row] [data-action="ai-direct"]');
async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

// ── 일반 공지 ─────────────────────────────────────────────

const G_MEMO = '[가짜] 시설 점검으로 하루 쉽니다. 전체 학부모님께 알립니다. 문의 010-1234-5678';

/** 운영실 새 일반 공지: 알림 한눈에 날짜 한 칸만 넣고(제목 · 본문 비움) [다음] → 만들기 걸음 */
async function genToMake(page, base) {
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="general_notice"]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
  assert.equal(await stepNow(page), 'make');
}
/** AI 없이 쓰는 길: [AI 글 없이 직접 쓰기] → 본문 칸 → 제목 · 본문 → 미리보기 → 확인 요청 */
async function directToRequest(page, log, { title, body }) {
  await direct(page).click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-field') === 'body');
  assert.equal(await page.locator('[data-post-error]:not([hidden]), [data-field-error]').count(), 0, '직접 쓰기 길에 오류 문구');
  if (title !== null) await page.locator('[data-write-step="info"] [data-field="title"]').fill(title);
  await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill(body);
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="preview"]').waitFor();
  await waitDrawn(page, 0);
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await request(page);
  await page.locator('[data-write-done="pending"]').waitFor();
  assert.equal(sources(log).length, 0, 'AI 글을 쓰지 않았는데 post_sources 기록');
}

// ── 센터 이모저모 ─────────────────────────────────────────

const LINE = '[가짜] 겨울 맞이 교실 꾸미기';
const IMAGES = [1, 2, 3].map((i) => ({ url: u(i), alt: '', width: 1600, height: 1200, thumb: u(i, true) }));
const CHECKS = [1, 2, 3].map((i) => ({ url: u(i), faces: 1, boxes: 0, auto: 1, none: false }));
/** 이 화면에서 만든 이모저모 임시저장 글(template null · 분류 센터 이모저모 · 가린 사진 3장) */
function miscRow(id, over = {}) {
  return {
    id, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: LINE, summary: '', body: '', cover_url: null, images: IMAGES, attachments: [],
    pinned: false, consent_confirmed: false, status: 'draft', published_at: null, requested_at: null, requested_by: null, reviewed_at: null, return_reason: null,
    author_id: MANAGER.id, template: null, template_data: { photo_checks: CHECKS },
    created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T01:00:00Z', ...over,
  };
}
/** 저장된 이모저모 글을 이 화면(?misc=1)으로 열어 [다음] → 만들기 걸음 */
async function miscOpenMake(page, base, id) {
  await page.goto(`${base}/admin/write/?id=${id}&misc=1`);
  await page.locator('[data-write-step="info"]').waitFor();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-look-make]').waitFor();
  assert.equal(await stepNow(page), 'make');
}
const memoField = (page) => page.getByLabel(WANT.memoLabel);
/** 메모 칸 이름표의 (필수) · (선택) 표시(비우면 만들지 않는 틀은 (필수) — 1221b G2) */
const memoMark = (page) => memoField(page).evaluate((el) => document.querySelector(`label[for="${el.id}"] .adm-req`)?.textContent.trim() ?? null);

export async function aiMoreScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  // ── G1 일반 공지 통과
  for (const [width, height] of [[360, 780], [1280, 800]]) {
    await scenario(`일반 공지 AI ${width}px: 본문 비우고 [다음] → 만들기 첫 화면 → 메모만 보냄 → [이 글 쓰기] → 되돌리기 → 다시 쓰기 → 확인 요청(원본 기록)`, async () => {
      const page = await newPage(width, { height });
      const tables = { posts: [], post_sources: [] };
      const log = await mock(page, ref, { admin: MANAGER, tables, keepInserts: true, functions: { 'ai-write': aiFn(tables) } });
      await genToMake(page, base);
      assert.deepEqual(await page.locator('[data-step-nav] li').evaluateAll((els) => els.map((e) => e.dataset.step)), ['pick', 'info', 'make', 'preview', 'request']);
      assertFirstView(assert, await firstView(page), `일반 공지 ${width}`);
      assert.match(await page.locator('[data-ai-intro]').textContent(), /무엇을 · 언제 · 누구에게/);
      await checkScreen(page, `일반 공지 만들기 ${width}`, width);
      await checkBar(page, `일반 공지 만들기 ${width}`, width, height);
      await shot(page, `general-make-${width}.png`);
      await memoField(page).fill(G_MEMO);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      const [sent] = calls(log);
      assert.equal(sent.template, 'general_notice');
      assert.equal(sent.center_id, 'songdo');
      assert.deepEqual(sent.data, {}, '칸 값은 보내지 않는다');
      assert.ok(sent.memo.includes('[전화번호]') && !sent.memo.includes('010-1234-5678'), '메모를 가리지 않고 보냄');
      assert.ok((await page.getByText(WANT.passed).count()) > 0, '통과 문구 없음');
      await checkScreen(page, `일반 공지 통과 ${width}`, width);
      await shot(page, `general-passed-${width}.png`);
      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      const title = page.locator('[data-write-step="preview"] [data-field="title"]');
      assert.equal(await title.inputValue(), FAKE_PASS_GENERAL.title);
      assert.equal(await page.frameLocator('[data-preview-frame]').locator('h1').textContent(), FAKE_PASS_GENERAL.title);
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), FAKE_PASS_GENERAL.paragraphs.join('\n\n'));
      // 되돌리기(한 번) → 비어 있던 칸 → 만들기 걸음에서 다시 [이 글 쓰기]
      const undo = page.getByRole('button', { name: WANT.undo });
      assert.equal(await undo.count(), 1, '되돌리기 단추 없음');
      assert.doesNotMatch(await undoHelp(page), /수업 살펴보기|\[참고\]|대표 사진/, `일반 공지 ${width}: 되돌리기 도움말에 다른 틀 말`);
      await undo.click();
      assert.equal(await title.inputValue(), '');
      await assertUndoneInline(page, `일반 공지 ${width}`);
      await shot(page, `general-undone-${width}.png`);
      await page.getByRole('button', { name: '이전', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.equal(await title.inputValue(), FAKE_PASS_GENERAL.title);
      await checkScreen(page, `일반 공지 미리보기 ${width}`, width);
      await shot(page, `general-preview-${width}.png`);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      await page.locator('[data-write-done="pending"]').waitFor();
      const post = tables.posts[0];
      assert.equal(post.template, 'general_notice');
      assert.equal(post.status, 'pending');
      assert.equal(post.title, FAKE_PASS_GENERAL.title);
      const src = sources(log).at(-1).body;
      assert.equal(src.input.template, 'general_notice');
      assert.equal(src.ai_output.passed, true);
      assert.equal(calls(log).length, 1, 'AI 는 한 번만');
    });
  }

  // ── G2 고장 · 닫힘 · 걸림 → 직접 쓰기 끝까지
  const genFails = [
    { name: '고장', memo: `${G_MEMO} [가짜:고장]`, env: OPEN, want: 'failed-error' },
    { name: '닫힘', memo: G_MEMO, env: CLOSED, want: 'failed-off', text: WANT_MORE.off },
    { name: '걸림', memo: `${G_MEMO} [가짜:불합격]`, env: OPEN, want: 'rejected' },
  ];
  for (const f of genFails) {
    await scenario(`일반 공지 AI 360px ${f.name}: 쉬운 말 · [AI 글 없이 직접 쓰기] 한 줄 → 직접 쓴 제목 · 본문으로 확인 요청`, async () => {
      const page = await newPage(360, { height: 780 });
      const tables = { posts: [], post_sources: [] };
      const log = await mock(page, ref, { admin: MANAGER, tables, keepInserts: true, functions: { 'ai-write': aiFn(tables, { env: f.env }) } });
      await genToMake(page, base);
      await memoField(page).fill(f.memo);
      await makeBtn(page).click();
      await page.locator(`[data-ai-result="${f.want}"]`).waitFor();
      if (f.text) assert.equal((await page.locator('[data-ai-fail]').textContent()).trim(), f.text);
      if (f.want === 'rejected') {
        assert.equal(await page.locator('[data-action="ai-use"]').count(), 0, '걸린 글에 [이 글 쓰기]');
        assert.equal(await page.getByRole('button', { name: WANT.fix }).count(), 1, '[AI 글을 고쳐 쓰기] 없음');
      }
      assert.equal(await direct(page).count(), 1);
      assert.equal((await direct(page).textContent()).trim(), WANT.direct);
      await checkScreen(page, `일반 공지 ${f.name} 360`, 360);
      await shot(page, `general-${f.want}-360.png`);
      await directToRequest(page, log, { title: '[가짜] 직접 쓴 공지 제목', body: '[가짜] 직접 쓴 공지 본문입니다.' });
      assert.equal(tables.posts[0].template, 'general_notice');
    });
  }

  // ── G3 늦음 · 메모 없음 · AI 없이 [다음]
  await scenario(`일반 공지 AI 360px 늦은 응답(${SLOW_MS / 1000}초): 만드는 중 줄 · 단추 잠김 → 10초에 끊지 않고 글을 받는다`, async () => {
    const page = await newPage(360, { height: 780 });
    const tables = { posts: [], post_sources: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables, functions: { 'ai-write': slow(aiFn(tables)) } });
    await genToMake(page, base);
    await memoField(page).fill(G_MEMO);
    await makeBtn(page).click();
    await page.locator('[data-ai-busy]:not([hidden])').waitFor();
    assert.equal(await makeBtn(page).isDisabled(), true, '만드는 중 단추가 잠기지 않음');
    await page.locator('[data-ai-result]').waitFor({ timeout: SLOW_MS + 20_000 });
    assert.equal(await page.locator('[data-ai-result]').getAttribute('data-ai-result'), 'passed', await page.locator('[data-ai-result]').innerText());
    assert.equal(calls(log).length, 1);
    assert.equal(log.filter((l) => l.method === 'FN-ABORTED').length, 0, '화면이 서버 함수 요청을 먼저 끊음');
  });

  await scenario('일반 공지 AI 360px 메모 없이 [AI 로 글 만들기] → 부르지 않고 메모 칸으로 · AI 없이 [다음] → 직접 쓰는 길 끝까지', async () => {
    const page = await newPage(360, { height: 780 });
    const tables = { posts: [], post_sources: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables, keepInserts: true, functions: { 'ai-write': aiFn(tables) } });
    await genToMake(page, base);
    assert.equal(await memoMark(page), '(필수)', '일반 공지: 비우면 만들지 않는데 (선택)으로 보임');
    await makeBtn(page).click();
    // 칸 아래 오류 글(../field-error.ts — 칸에 보이면 아래 상자는 숨는다)
    await page.locator('[data-field-error]', { hasText: WANT_MORE.generalNoMemo }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'memo', '메모 칸으로 가지 않음');
    assert.equal(calls(log).length, 0, '메모 없이 AI 를 부름');
    await shot(page, 'general-no-memo-360.png');
    // AI 없이 [다음] = [AI 글 없이 직접 쓰기](본문 칸, 오류 없음)
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-field') === 'body');
    await page.locator('[data-write-step="info"] [data-field="title"]').fill('[가짜] AI 없이 쓴 공지');
    await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('[가짜] AI 없이 쓴 본문입니다.');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await request(page);
    await page.locator('[data-write-done="pending"]').waitFor();
    assert.equal(calls(log).length, 0);
    assert.equal(sources(log).length, 0);
  });

  // ── M1 이모저모 새 글 통과
  for (const [width, height] of [[360, 780], [1280, 800]]) {
    await scenario(`센터 이모저모 AI ${width}px 새 글: [센터 이모저모] → 사진 가리기 → 만들기 첫 화면 → 한 줄 + 메모 → 임시저장(틀 없음 · 분류) → 부름 → 대표 사진 → [이 글 쓰기] → 되돌리기 → 확인 요청`, async () => {
      const page = await newPage(width, { height });
      const fx = await fakePhotos();
      const tables = { posts: [], post_sources: [] };
      const log = await mock(page, ref, {
        admin: MANAGER, tables, keepInserts: true,
        functions: { 'ai-write': aiFn(tables, { base: `${supabaseOrigin()}/storage/v1/object/public/media/` }) },
      });
      await page.goto(`${base}/admin/write/?from=story`);
      await page.locator('[data-tpl-group="story"] [data-template="center_misc"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await page.locator('[data-auto-category]').getAttribute('data-auto-category'), '센터 이모저모');
      await passMask(page, [fx.four, fx.empty]);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-look-make]').waitFor();
      assertFirstView(assert, await firstView(page), `이모저모 ${width}`);
      assert.match(await page.locator('[data-ai-intro]').textContent(), /사진 2장/);
      await checkScreen(page, `이모저모 만들기 ${width}`, width);
      await checkBar(page, `이모저모 만들기 ${width}`, width, height);
      await shot(page, `misc-make-${width}.png`);
      await memoField(page).fill(`${LINE}\n[가짜] 창문과 게시판을 함께 꾸몄습니다.`);
      await makeBtn(page).click();
      await page.locator('[data-ai-result]').waitFor();
      assert.equal(await page.locator('[data-ai-result]').getAttribute('data-ai-result'), 'passed', await page.locator('[data-ai-result]').innerText());
      // 부르기 전에 임시저장: DB 에는 template null · 분류 센터 이모저모, 임시 제목 = 첫 줄
      const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
      assert.equal(post.template ?? null, null);
      assert.equal(post.category, '센터 이모저모');
      assert.equal(post.type, 'story');
      assert.equal(post.status, 'draft');
      assert.equal(post.title, LINE, '임시 제목 = 첫 줄');
      assert.equal(post.template_data.photo_checks.length, 2, '가림 기록');
      const [call] = calls(log);
      assert.equal(call.template, 'center_misc');
      assert.equal(call.post_id, tables.posts[0].id);
      assert.equal(call.data.line, LINE);
      assert.equal(call.memo, '[가짜] 창문과 게시판을 함께 꾸몄습니다.');
      assert.deepEqual(call.data.photos, post.images.map((i) => i.url));
      assert.ok(new URL(page.url()).search.includes('misc=1'), `주소에 misc=1 없음: ${page.url()}`);
      // 대표 사진 자동(가짜 응답 cover_index 2)
      assert.equal(await page.locator('[data-look-cover]').getAttribute('data-look-cover'), '2');
      await checkScreen(page, `이모저모 통과 ${width}`, width);
      await shot(page, `misc-passed-${width}.png`);
      await page.locator('[data-action="ai-use"]').click();
      await page.locator('[data-write-step="preview"]').waitFor();
      const title = page.locator('[data-write-step="preview"] [data-field="title"]');
      assert.equal(await title.inputValue(), '가짜 응답 새로 꾸민 센터 교실');
      const body = await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue();
      assert.ok(body.length >= 40 && body.length <= 400, `본문 길이 ${body.length}`);
      assert.match(body, /\[이미지 \d/);
      // 되돌리기(한 번): 임시 제목으로
      const undo = page.getByRole('button', { name: WANT.undo });
      assert.equal(await undo.count(), 1, '되돌리기 단추 없음');
      const help = await undoHelp(page);
      assert.doesNotMatch(help, /수업 살펴보기|\[참고\]/, `이모저모 ${width}: 되돌리기 도움말에 수업 살펴보기 말`);
      assert.match(help, /AI 가 고른 대표 사진/, `이모저모 ${width}: 대표 사진도 되돌림`);
      await undo.click();
      assert.equal(await title.inputValue(), LINE);
      await assertUndoneInline(page, `이모저모 ${width}`);
      await shot(page, `misc-undone-${width}.png`);
      await page.getByRole('button', { name: '이전', exact: true }).click();
      await page.locator('[data-look-make]').waitFor();
      await page.locator('[data-action="ai-use"]').click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      await checkScreen(page, `이모저모 미리보기 ${width}`, width);
      await shot(page, `misc-preview-${width}.png`);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      await page.locator('[data-write-done="pending"]').waitFor();
      const saved = tables.posts[0];
      assert.equal(saved.status, 'pending');
      assert.equal(saved.template ?? null, null);
      assert.equal(saved.category, '센터 이모저모');
      assert.equal(saved.cover_url, saved.images[1].url, 'AI 가 고른 대표 사진');
      const src = sources(log).at(-1).body;
      assert.equal(src.input.template, 'center_misc');
      assert.equal(src.input.data.line, LINE);
      assert.equal(calls(log).length, 1, 'AI 는 한 번만');
    });
  }

  // ── M2 되묻기
  await scenario('센터 이모저모 AI 360px 되묻기: 물음 2개(건너뛰기 있음) → 하나 고르고 하나 건너뜀 → 글 · 새로 고침해도 이 화면(?misc=1)', async () => {
    const page = await newPage(360, { height: 780 });
    await fakeImages(page);
    const tables = { posts: [miscRow(71)], post_sources: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables, functions: { 'ai-write': aiFn(tables) } });
    await miscOpenMake(page, base, 71);
    await memoField(page).fill(`${LINE}\n[가짜:되묻기]`);
    await makeBtn(page).click();
    await page.locator('[data-look-q="q1"]').waitFor();
    assert.equal(await page.locator('[data-look-q]').count(), 2);
    assert.equal(await page.locator('[data-look-skipall]').isVisible(), true, '[모두 건너뛰고 짧게 만들기] 없음');
    await checkScreen(page, '이모저모 되묻기 360', 360);
    await shot(page, 'misc-questions-360.png');
    await page.locator('[data-look-q="q1"] [data-look-choice="0"]').click();
    await page.locator('[data-look-q="q2"] [data-look-skip]').click();
    await page.locator('[data-look-use]').click();
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.deepEqual(calls(log).map((b) => [b.template, b.step]), [['center_misc', 'first'], ['center_misc', 'answers']]);
    assert.deepEqual(calls(log)[1].data.answers.map((a) => a.answer), ['계절 맞이 교실 꾸미기', null]);
    assert.equal(calls(log)[1].data.line, LINE);
    await shot(page, 'misc-answered-360.png');
    // 저장된 이모저모 글은 ?misc=1 로 이 화면에서 다시 열린다(그 표시가 없으면 지금처럼 센터 이야기 글쓰기 화면)
    await page.reload();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-auto-category]').getAttribute('data-auto-category'), '센터 이모저모');
    await page.goto(`${base}/admin/write/?id=71`);
    await page.waitForURL((x) => x.pathname === '/admin/stories/' && x.hash === '#edit-71');
  });

  await scenario('센터 이모저모 AI 360px 되묻기 → 모두 건너뛰기 → 짧은 글(지어내지 않음)', async () => {
    const page = await newPage(360, { height: 780 });
    await fakeImages(page);
    const tables = { posts: [miscRow(72)], post_sources: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables, functions: { 'ai-write': aiFn(tables) } });
    await miscOpenMake(page, base, 72);
    await memoField(page).fill(`${LINE}\n[가짜:되묻기]`);
    await makeBtn(page).click();
    await page.locator('[data-look-skipall]').waitFor();
    await page.locator('[data-look-skipall]').click();
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.deepEqual(calls(log)[1].data.answers.map((a) => a.answer), [null, null]);
    assert.equal(await page.locator('[data-action="ai-use"]').count(), 1);
    await shot(page, 'misc-skipall-360.png');
  });

  // ── M3 고장 · 닫힘 · 걸림 → 직접 쓰기 끝까지
  const miscFails = [
    { name: '고장', mark: '[가짜:고장]', env: OPEN, want: 'failed-error' },
    { name: '닫힘', mark: '', env: CLOSED, want: 'failed-off', text: WANT_MORE.off },
    { name: '걸림', mark: '[가짜:섞임]', env: OPEN, want: 'rejected' },
  ];
  for (const f of miscFails) {
    await scenario(`센터 이모저모 AI 360px ${f.name}: 쉬운 말 · [AI 글 없이 직접 쓰기] 한 줄 → 직접 쓴 본문으로 확인 요청`, async () => {
      const page = await newPage(360, { height: 780 });
      await fakeImages(page);
      const tables = { posts: [miscRow(73)], post_sources: [] };
      const log = await mock(page, ref, { admin: MANAGER, tables, functions: { 'ai-write': aiFn(tables, { env: f.env }) } });
      await miscOpenMake(page, base, 73);
      await memoField(page).fill(`${LINE}${f.mark ? `\n${f.mark}` : ''}`);
      await makeBtn(page).click();
      await page.locator(`[data-ai-result="${f.want}"]`).waitFor();
      if (f.text) assert.equal((await page.locator('[data-ai-fail]').textContent()).trim(), f.text);
      if (f.want === 'rejected') {
        const rules = await page.locator('[data-ai-hit]').evaluateAll((els) => els.map((e) => e.dataset.aiHit));
        // 지어낸 점수 · 숫자(날짜) · 학교 이름(서버 noteRuleHits · 원칙 1 — 화면 재검사도 같은 규칙)
        for (const r of ['note_score', 'digit']) assert.ok(rules.includes(r), `${r} 없음: ${rules.join()}`);
        assert.ok(rules.includes('note_school') || rules.includes('school'), `학교 걸림 없음: ${rules.join()}`);
        assert.equal(await page.locator('[data-action="ai-use"]').count(), 0, '걸린 글에 [이 글 쓰기]');
        assert.equal(await page.getByRole('button', { name: WANT.fix }).count(), 1, '[AI 글을 고쳐 쓰기] 없음');
      }
      assert.equal((await direct(page).textContent()).trim(), WANT.direct);
      await checkScreen(page, `이모저모 ${f.name} 360`, 360);
      await shot(page, `misc-${f.want}-360.png`);
      await directToRequest(page, log, { title: null, body: '[가짜] 직접 쓴 이모저모 글입니다.\n\n[이미지 1 2]' });
      assert.equal(patches(log).at(-1).body.body, '[가짜] 직접 쓴 이모저모 글입니다.\n\n[이미지 1 2]');
      assert.equal(patches(log).at(-1).body.category, '센터 이모저모');
    });
  }

  await scenario(`센터 이모저모 AI 360px 늦은 응답(${SLOW_MS / 1000}초): 10초에 끊지 않고 글을 받는다`, async () => {
    const page = await newPage(360, { height: 780 });
    await fakeImages(page);
    const tables = { posts: [miscRow(74)], post_sources: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables, functions: { 'ai-write': slow(aiFn(tables)) } });
    await miscOpenMake(page, base, 74);
    await memoField(page).fill(LINE);
    await makeBtn(page).click();
    await page.locator('[data-ai-busy]:not([hidden])').waitFor();
    await page.locator('[data-ai-result]').waitFor({ timeout: SLOW_MS + 20_000 });
    assert.equal(await page.locator('[data-ai-result]').getAttribute('data-ai-result'), 'passed', await page.locator('[data-ai-result]').innerText());
    assert.equal(calls(log).length, 1);
    assert.equal(log.filter((l) => l.method === 'FN-ABORTED').length, 0, '화면이 서버 함수 요청을 먼저 끊음');
  });

  await scenario('센터 이모저모 AI 360px 한 줄 없이 [AI 로 글 만들기] → 부르지 않고 메모 칸으로 · AI 없이 [다음] → 직접 쓰는 길 끝까지', async () => {
    const page = await newPage(360, { height: 780 });
    await fakeImages(page);
    const tables = { posts: [miscRow(75)], post_sources: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables, functions: { 'ai-write': aiFn(tables) } });
    await miscOpenMake(page, base, 75);
    assert.equal(await memoMark(page), '(필수)', '센터 이모저모: 한 줄 없이 만들지 않는데 (선택)으로 보임');
    await makeBtn(page).click();
    await page.locator('[data-field-error]', { hasText: WANT_MORE.miscNoLine }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'memo', '메모 칸으로 가지 않음');
    assert.equal(calls(log).length, 0, '한 줄 없이 AI 를 부름');
    await shot(page, 'misc-no-line-360.png');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-field') === 'body');
    await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('[가짜] AI 없이 쓴 이모저모입니다.\n\n[이미지 1]');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await request(page);
    await page.locator('[data-write-done="pending"]').waitFor();
    assert.equal(calls(log).length, 0);
    assert.equal(sources(log).length, 0);
  });
}
