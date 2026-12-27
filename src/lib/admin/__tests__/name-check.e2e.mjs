/**
 * 공개 버튼 자동 검사 "사람 이름으로 보이는 낱말" · 센터 위도 · 경도 범위 — 가짜 응답 화면 시험(도구 mock.mjs, 실제 DB 에 쓰지 않음).
 * 최종 점검 2부(2026-12-16) 꼭 고칠 것 1 · C 감점 1. 이름은 모두 지어낸 [가짜] 이름.
 *
 * - 글 만들기(/admin/write/) 운영실 × 360 · 1280: 이름 든 본문 → 확인 요청 걸음 자동 검사에 "사람 이름으로 보이는 낱말 2건" →
 *   답하기 전 [확인 요청] 막힘 → [이름이 아닙니다] 한 낱말 · [이름입니다 · 고치러 가기] 한 낱말(본문 칸으로 초점) → 고친 뒤 확인 요청.
 *   새 글은 먼저 임시저장 → post_sources.score.name_check.not_names 기록 → 확인 요청 순서.
 * - 원장님 확인 대기 화면 × 360 · 1280: 같은 줄. 기록된 "이름 아님" 답은 다시 묻지 않음 · [공개] 막힘 → [이름이 아닙니다] → [공개].
 *   W-HUB 에서 받은 글은 이 줄을 더하지 않는다(그 흐름 그대로 — 참고 경고만).
 * - 글쓰기 화면(#edit-) 원장님 360: 이름 든 임시저장 글 [공개] 막힘 → 답 → [공개].
 * - 센터 정보 360: 위도 999 는 칸 아래 안내 · 저장 안 함, 우리나라 밖 경도는 저장 뒤 경고 한 줄.
 *
 * 실행: editor.e2e.mjs 가 이어서 부른다. 혼자: npm run build 뒤 node src/lib/admin/__tests__/name-check.e2e.mjs
 * 캡처: reports/name-check/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CENTERS, MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { NAME_BLOCKED_TEXT, NAME_NOTE } from '../publish-check.ts';
import { nameKey } from '../name-known.ts';
import { COORD_TEXT } from '../center-coord.ts';

const OUT = path.join(ROOT, 'reports', 'name-check');
/** 전체 길이 캡처: 아래에 붙은 버튼 줄은 캡처에서만 제자리(맨 아래)에(editor.e2e.mjs fullShot 과 같음) */
async function shot(page, name) {
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static'));
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}
const BODY = '[가짜] 오늘은 자석 실험을 했습니다. 박서연 학생이 발표를 잘했습니다. 이도윤 학생은 질문을 많이 했습니다.';

function postRow(id, status, extra = {}) {
  return {
    id, type: 'story', center_id: 'songdo', category: '센터 이모저모', title: '[가짜] 자석 실험', summary: null, body: BODY, cover_url: null, images: [], attachments: [],
    pinned: false, consent_confirmed: false, status, published_at: null, requested_at: '2026-12-15T01:00:00Z', requested_by: MANAGER.id, reviewed_at: null, return_reason: null,
    author_id: MANAGER.id, template: null, template_data: null, created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T01:00:00Z', ...extra,
  };
}

/** 점수 · 상과 나란히 적은 목록 · 머리가 "최종 합격자"인 표(PR 427 채점). 가린 이름 · 대상 표의 말은 묻지 않는다 */
const ROW_BODY = '[가짜] 대회 결과를 알려 드립니다.\n\n- 김서율 98점\n- 이나래 금상\n- 박O온 97점\n- 수학 1등급\n\n| 최종 합격자 | 학교 |\n| --- | --- |\n| 한도담(가람중) | 나루고 |\n| 오O윤 | 나루고 |\n\n| 대상자 | 인원 |\n| --- | --- |\n| 중등 심화반 | 8명 |\n| 7세~초3 | 6명 |';
const ROW_WORDS = ['김서율', '이나래', '한도담'];
const GAP = process.env.NAME_GAP_SHOTS;
/** PR 427 이름 틈 앞뒤 캡처(NAME_GAP_SHOTS=<폴더>일 때만): 자동 검사 목록이 든 칸 */
async function gapShot(page, sel, name) {
  if (!GAP) return;
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static'));
  await page.locator(sel).first().screenshot({ path: path.join(GAP, name) });
}

const hitWords = (page, scope = '') => page.locator(`${scope} [data-check-kind="person_name"] [data-name-hit]`).evaluateAll((els) => els.map((e) => e.dataset.nameHit));
/** 글 만들기 화면: 확인 요청 걸음까지 [다음] */
async function toRequest(page) {
  for (let i = 0; i < 5 && !(await page.locator('[data-write-step="request"]').count()); i++) {
    await page.locator('[data-write-step]').first().waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.waitForTimeout(200);
  }
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
}
const upserts = (log) => log.filter((l) => l.method === 'POST' && l.table === 'post_sources');
/** 마지막 저장(post_sources) — 화면이 줄을 먼저 지우고 요청이 뒤따르므로 기록에 들어올 때까지 기다린다(느린 PC 에서 1280 경합, 2026-12-22 합쳐진 main 검사) */
async function lastUpsert(log, n = 1) {
  for (let i = 0; i < 100 && upserts(log).length < n; i++) await new Promise((r) => setTimeout(r, 100));
  return upserts(log).at(-1);
}

export async function nameCheckScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  // PR 427 채점: 목록 줄 "이름 98점" · 머리가 "최종 합격자"인 표 — 공개로 가는 네 화면이 같은 낱말을 묻고, 답하기 전에는 보내지 않는다
  for (const width of [360, 1280]) {
    const loaded = (page, sel) => page.waitForFunction((s) => document.querySelector(s) && !document.querySelector(`${s} [data-check-loading], ${s}[data-write-check="loading"]`), sel);
    await scenario(`이름 틈 ${width}px 글 만들기 운영실: 점수 목록 · 최종 합격자 표의 이름을 묻고 확인 요청을 막는다`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="general_notice"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 대회 결과 안내');
      await page.locator('[data-write-step] [data-field="body"]').fill(ROW_BODY);
      await toRequest(page);
      await gapShot(page, '[data-write-check]', `write-${width}.png`);
      assert.deepEqual(await hitWords(page, '[data-write-check]'), ROW_WORDS);
      await checkScreen(page, `이름 틈 글 만들기 ${width}`, width);
      for (let i = 0; i < 2; i++) await page.locator('[data-post-actions] button', { hasText: '확인 요청' }).click();
      assert.equal(await page.locator('[data-post-error]').textContent(), NAME_BLOCKED_TEXT.replace('공개하지 않았습니다', '확인 요청하지 않았습니다'));
      assert.equal(log.filter((l) => l.table === 'posts' && l.method !== 'GET').length, 0, '답하기 전에 글이 저장되었습니다');
    });
    for (const [what, category] of [['보통 글', '센터 이모저모'], ['내신 우수자', '내신 우수자']]) {
      await scenario(`이름 틈 ${width}px 글쓰기 원장님 ${what}: [공개]를 두 번 눌러도 답하기 전에는 공개하지 않는다`, async () => {
        const page = await newPage(width);
        // 내신 우수자의 점수로 끝나는 줄은 명단 규칙(roster_name)이 묻지 않고 막는다 — 여기서는 그 규칙이 못 보던 상 줄 · 합격자 표만
        const honor = category === '내신 우수자';
        const body = honor ? ROW_BODY.replace('- 김서율 98점\n', '') : ROW_BODY;
        const log = await mock(page, ref, { admin: OWNER, tables: { posts: [postRow(49, 'draft', { requested_at: null, requested_by: null, category, consent_confirmed: true, body })], post_sources: [] } });
        await page.goto(`${base}/admin/stories/#edit-49`);
        const publish = page.getByRole('button', { name: '공개', exact: true });
        await publish.click();
        await page.locator('[data-check-report]').waitFor();
        await gapShot(page, '[data-check-report]', `posts-${honor ? 'honor-' : ''}${width}.png`);
        assert.deepEqual(await hitWords(page, '[data-check-report]'), honor ? ROW_WORDS.slice(1) : ROW_WORDS);
        await publish.click();
        await page.waitForTimeout(300);
        assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'posts').length, 0, '가리지 않은 이름이 공개로 나갔습니다');
      });
    }
    await scenario(`이름 틈 ${width}px 총괄 확인 대기: 같은 낱말을 묻고 [공개]를 막는다 → 모두 답하면 공개`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [postRow(50, 'pending', { body: ROW_BODY })], post_sources: [] }, counts: { posts: 1 } });
      await page.goto(`${base}/admin/review/#post-50`);
      await loaded(page, '[data-review-check]');
      await page.locator('[data-review-check] [data-check-kind="person_name"]').waitFor();
      await gapShot(page, '[data-review-check]', `review-${width}.png`);
      assert.deepEqual(await hitWords(page, '[data-review-check]'), ROW_WORDS);
      const publish = page.getByRole('button', { name: '공개', exact: true });
      for (let i = 0; i < 2; i++) await publish.click();
      assert.equal(await page.locator('[data-post-error]').textContent(), NAME_BLOCKED_TEXT);
      assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '가리지 않은 이름이 공개로 나갔습니다');
      for (const w of ROW_WORDS) {
        await page.locator(`[data-review-check] [data-name-hit="${w}"] [data-action="name-no"]`).click();
        await page.locator(`[data-review-check] [data-name-no="${w}"]`).waitFor();
      }
      await publish.click();
      await page.getByText('같은 버튼을 한 번 더 누르면', { exact: false }).waitFor();
      await publish.click();
      await page.waitForFunction(() => location.hash === '');
      assert.equal(log.find((l) => l.method === 'PATCH' && l.table === 'posts').body.status, 'published');
    });
    await scenario(`이름 틈 ${width}px 총괄 수정 요청: 바꾼 본문의 같은 낱말을 묻고 [반영]을 막는다`, async () => {
      const page = await newPage(width);
      const t = {
        posts: [postRow(51, 'published', { body: '[가짜] 본문입니다.', published_at: '2026-12-10T00:00:00Z' })], post_sources: [], events: [],
        post_edit_requests: [{ post_id: 51, status: 'open', post_values: { body: ROW_BODY }, event_values: null, base_updated_at: '2026-12-15T01:00:00Z', requested_by: MANAGER.id, requested_at: '2026-12-16T00:00:00Z', return_reason: null, reviewed_at: null, updated_at: '2026-12-16T00:00:00Z' }],
      };
      const log = await mock(page, ref, { admin: OWNER, tables: t });
      await page.goto(`${base}/admin/review/#edit-51`);
      await page.locator('[data-edit-check="hits"]').waitFor();
      await gapShot(page, '[data-edit-check]', `edit-request-${width}.png`);
      assert.deepEqual(await hitWords(page, '[data-edit-check]'), ROW_WORDS);
      for (let i = 0; i < 2; i++) {
        await page.locator('[data-action="edit-apply"]').click();
        await page.waitForTimeout(300);
      }
      assert.match(await page.locator('[data-edit-error]').textContent(), /사람 이름으로 보이는 낱말이 있어 반영하지 않았습니다/);
      assert.equal(log.filter((l) => l.table === 'post_edit_request_apply').length, 0, '가리지 않은 이름이 반영되었습니다');
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`사람 이름 ${width}px 글 만들기 운영실: 이름 든 본문 → 자동 검사 줄 → 답하기 전 막힘 → 이름 아님 · 고치러 가기 → 확인 요청`, async () => {
      const page = await newPage(width, { height: width === 360 ? 800 : 900 });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="general_notice"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 자석 실험 안내');
      await page.locator('[data-write-step] [data-field="body"]').fill(BODY);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="request"]').waitFor();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      const item = page.locator('[data-write-check] [data-check-kind="person_name"]');
      assert.equal(await item.getAttribute('data-state'), 'bad');
      assert.equal(await item.locator('.adm-progress__t').textContent(), '사람 이름으로 보이는 낱말 2건');
      assert.equal(await item.locator('[data-check-note]').textContent(), NAME_NOTE);
      assert.deepEqual(await hitWords(page, '[data-write-check]'), ['박서연', '이도윤']);
      // 앞뒤 글과 함께(낱말에 표시)
      assert.equal(await item.locator('[data-name-hit="박서연"] mark').textContent(), '박서연');
      assert.equal(await item.locator('[data-name-hit="박서연"] .adm-ask__ctx').textContent(), '박서연 학생이 발표를 잘했습니다.');
      assert.equal(await page.locator('[data-write-check]').getAttribute('data-write-check'), 'blocked');
      await checkScreen(page, `이름 줄 ${width}`, width);
      await shot(page, `write-names-${width}.png`);

      // 답하기 전: [확인 요청] 막힘(두 번 눌러도)
      const req = page.locator('[data-post-actions] button', { hasText: '확인 요청' });
      for (let i = 0; i < 2; i++) {
        await req.click();
        await page.locator('[data-post-error]:not([hidden])').waitFor();
        assert.equal(await page.locator('[data-post-error]').textContent(), NAME_BLOCKED_TEXT.replace('공개하지 않았습니다', '확인 요청하지 않았습니다'));
      }
      assert.equal(log.filter((l) => l.table === 'posts' && l.method !== 'GET').length, 0, '답하기 전에 글이 저장되었습니다');

      // [이름이 아닙니다]: 그 낱말은 다시 묻지 않는다(답한 낱말 줄 + [답 바꾸기])
      await item.locator('[data-name-hit="이도윤"] [data-action="name-no"]').click();
      await page.waitForFunction(() => document.querySelectorAll('[data-write-check] [data-name-hit]').length === 1);
      assert.deepEqual(await hitWords(page, '[data-write-check]'), ['박서연']);
      assert.equal(await page.locator('[data-write-check] [data-name-no="이도윤"]').count(), 1);
      assert.equal(await page.locator('[data-write-check] [data-check-kind="person_name"] .adm-progress__t').textContent(), '사람 이름으로 보이는 낱말 1건');
      await shot(page, `write-names-answered-${width}.png`);

      // [이름입니다 · 고치러 가기]: 주요 정보 걸음의 본문 칸으로 초점 + 칸 아래 안내
      await page.locator('[data-write-check] [data-name-hit="박서연"] [data-action="name-yes"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'body');
      await page.getByText('"박서연" — 사람 이름이면 지우거나', { exact: false }).first().waitFor();
      await page.locator('[data-write-step] [data-field="body"]').fill(BODY.replace('박서연 학생이', '박O연 학생이'));
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      // 가린 꼴(박O연)은 묻지 않고, "이름 아님" 답(이도윤)은 다시 묻지 않는다
      assert.deepEqual(await hitWords(page, '[data-write-check]'), []);
      assert.equal(await page.locator('[data-write-check] [data-check-kind="person_name"]').getAttribute('data-state'), 'done');
      await shot(page, `write-names-ok-${width}.png`);

      const button = page.locator('[data-post-actions] button', { hasText: '확인 요청' });
      await button.click();
      const done = page.locator('[data-write-done]');
      await Promise.race([done.waitFor(), page.getByText('같은 버튼을 한 번 더 누르면', { exact: false }).waitFor()]);
      if (!(await done.count())) await button.click();
      await done.waitFor();
      // 새 글: 임시저장 → "이름 아님" 기록 → 확인 요청
      const writes = log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD');
      assert.deepEqual(writes.map((l) => `${l.method} ${l.table}`), ['POST posts', 'POST post_sources', 'PATCH posts']);
      assert.equal(writes[0].body.status, 'draft');
      // [고치러 가기]를 누른 낱말은 맞춰 보기용 값으로만 남는다(이름 글자는 기록하지 않음 — ../name-known.ts)
      assert.deepEqual(writes[1].body, { post_id: 501, score: { name_check: { not_names: ['이도윤'], name_keys: [nameKey('박서연')] } } });
      assert.equal(writes[2].body.status, 'pending');
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`사람 이름 ${width}px 원장님 확인 대기: 같은 줄 · 기록된 답은 다시 묻지 않음 · 공개 막힘 → 이름 아님 → 공개`, async () => {
      const page = await newPage(width);
      const t = {
        posts: [postRow(41, 'pending')],
        post_sources: [{ post_id: 41, input: {}, memo: null, ai_output: null, score: { name_check: { not_names: ['이도윤'] } } }],
      };
      const log = await mock(page, ref, { admin: OWNER, tables: t, counts: { posts: 1 } });
      await page.goto(`${base}/admin/review/#post-41`);
      await page.locator('[data-review-check] [data-check-kind="person_name"]').waitFor();
      assert.deepEqual(await hitWords(page, '[data-review-check]'), ['박서연']);
      assert.equal(await page.locator('[data-review-check] [data-name-no="이도윤"]').count(), 1, '기록된 답이 보이지 않습니다');
      // 재작업 1(4): 자동 검사 이름 줄에 나온 낱말은 아래 참고 경고에 다시 보이지 않는다(남는 것이 없으면 사람 이름 줄 없음)
      await page.locator('[data-review-warn]:not([data-review-warn="loading"])').waitFor();
      assert.equal(await page.locator('[data-review-warn] [data-warn-kind="sure"]').count(), 0, '참고 경고에 같은 이름이 다시 나옴');
      assert.equal(await page.locator('[data-review-warn] [data-warn-kind="names"]').count(), 0, '참고 경고 이름 줄이 남음');
      assert.equal(await page.locator('[data-review-warn] [data-warn-hit="sure"], [data-review-warn] [data-warn-hit="names"]').count(), 0);
      await page.locator('[data-preview-pane] iframe').evaluate((fr) => new Promise((r) => (fr.contentDocument?.readyState === 'complete' ? r() : fr.addEventListener('load', r))));
      await checkScreen(page, `확인 대기 이름 줄 ${width}`, width);
      await shot(page, `review-names-${width}.png`);
      await page.getByRole('button', { name: '공개', exact: true }).click();
      await page.locator('[data-post-error]:not([hidden])').waitFor();
      assert.equal(await page.locator('[data-post-error]').textContent(), NAME_BLOCKED_TEXT);
      assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '이름 줄이 남았는데 공개 요청이 갔습니다');
      await page.locator('[data-review-check] [data-name-hit="박서연"] [data-action="name-no"]').click();
      await page.waitForFunction(() => !document.querySelector('[data-review-check] [data-name-hit]'));
      await page.waitForFunction(() => document.querySelectorAll('[data-review-check] [data-name-no]').length === 2);
      // 항목 10: 낱말에 모두 답하면 단추 위 "사람 이름으로 보이는 낱말이 있어 …" 줄이 사라진다
      await page.locator('[data-post-error]').waitFor({ state: 'hidden' });
      const saved = await lastUpsert(log);
      assert.deepEqual(saved.body, { post_id: 41, score: { name_check: { not_names: ['이도윤', '박서연'] } } });
      // 남은 것은 대괄호 글자("[가짜]")뿐 — 한 번 더 누르면 공개
      await page.getByRole('button', { name: '공개', exact: true }).click();
      await page.getByText('같은 버튼을 한 번 더 누르면', { exact: false }).waitFor();
      await page.getByRole('button', { name: '공개', exact: true }).click();
      await page.waitForFunction(() => location.hash === '');
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
      assert.equal(patch.body.status, 'published');
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`사람 이름 ${width}px 확인 대기 [이름입니다 · 고치러 가기] → 편집 화면이 열리자마자 그 칸 초점 + 칸 아래 안내`, async () => {
      const page = await newPage(width);
      const row = postRow(44, 'pending', { summary: '[가짜] 오늘 한지후 학생이 설명했습니다.' });
      await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] }, counts: { posts: 1 } });
      await page.goto(`${base}/admin/review/#post-44`);
      await page.locator('[data-review-check] [data-name-hit="한지후"]').waitFor();
      await page.locator('[data-review-check] [data-name-hit="한지후"] [data-action="name-yes"]').click();
      await page.waitForURL(/\/admin\/stories\/\?from=review&name_fix=/);
      const tip = '"한지후" — 사람 이름이면 지우거나 가린 꼴(예: 김O현)로 바꾼 뒤 다시 누르세요.';
      await page.locator('[data-field-error]').getByText(tip).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'summary', '요약 칸에 초점이 없습니다');
      // 칸 바로 아래(글 만들기 화면과 같은 모양 — field-error.ts)
      assert.equal(await page.locator('[data-field="summary"]').evaluate((el) => el.closest('.adm-field')?.querySelector('[data-field-error]')?.textContent ?? ''), tip);
      // 요약을 비웠을 때 쓰이는 것(post-description.ts)을 그대로 적는다(PR 434 채점)
      assert.match(await page.locator('[data-field="summary"]').evaluate((el) => el.closest('.adm-field').textContent), /검색 · 공유 설명에는 본문의 문장을 씁니다\(표 · 목록 줄은 뺍니다\)/);
      await shot(page, `review-fix-opened-${width}.png`);
    });
  }

  await scenario('사람 이름 360px 글쓰기 #new 운영실: "이름이 아닙니다" 답 → 임시저장으로 넣고 기록 → 확인 요청(원장님 확인 대기에서 다시 묻지 않게)', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true });
    await page.goto(`${base}/admin/stories/#new`);
    await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 발표 수업');
    await page.getByLabel('분류').selectOption('센터 이모저모');
    await page.locator('textarea[data-field="body"]').fill('[가짜] 하윤이가 발표 순서를 정했습니다.');
    const req = page.locator('[data-post-actions] button', { hasText: '확인 요청' });
    await req.click();
    await page.locator('[data-check-report] [data-name-hit="하윤"]').waitFor();
    assert.equal(log.filter((l) => l.table === 'posts' && l.method !== 'GET').length, 0, '답하기 전에 저장됨');
    await page.locator('[data-check-report] [data-name-hit="하윤"] [data-action="name-no"]').click();
    await page.locator('[data-check-report] [data-name-no="하윤"]').waitFor();
    await req.click();
    for (let i = 0; i < 50 && !log.some((l) => l.method === 'PATCH' && l.table === 'posts'); i++) await page.waitForTimeout(100);
    const writes = log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD');
    assert.deepEqual(writes.map((l) => `${l.method} ${l.table}`), ['POST posts', 'POST post_sources', 'PATCH posts']);
    assert.equal(writes[0].body.status, 'draft');
    assert.deepEqual(writes[1].body.score, { name_check: { not_names: ['하윤'] } });
    assert.equal(writes[2].body.status, 'pending');
    await shot(page, 'posts-new-answered-360.png');
  });

  // 항목 11: 사진 설명 · 반 한 줄 설명 · 틀 칸에 있는 낱말은 그 칸으로 간다(예전에는 본문 칸)
  for (const c of [
    { label: '사진 설명', word: '오태린', path: 'stories', row: postRow(45, 'pending', { images: [{ url: 'https://example.test/x.webp', alt: '[가짜] 오태린 학생이 비커를 봅니다' }] }), focus: (el) => el.hasAttribute('data-alt') },
    {
      label: '반 한 줄 설명', word: '윤가온', path: 'notices',
      row: postRow(46, 'pending', { type: 'notice', category: null, body: '[가짜] 새 반 안내입니다.', template: 'class_open', template_data: { classes: [{ name: '[가짜] 심화반', subject: '수학', grade: '중1', days: ['월'], start_time: '17:00', end_time: '', start_date: '', desc: '[가짜] 윤가온 학생이 추천한 반' }] } }),
      focus: (el) => el.getAttribute('data-class-field') === 'desc',
    },
    {
      label: '어떤 수업이었나요?', word: '서하준', path: 'stories',
      row: postRow(47, 'pending', { category: '수업 살펴보기', body: '[가짜] 실험 수업입니다.', template: 'class_look', template_data: { lesson: '[가짜] 서하준 학생과 함께 한 실험', activities: [] } }),
      focus: (el) => el.getAttribute('data-fact-input') === 'lesson',
    },
  ]) {
    await scenario(`사람 이름 360px 확인 대기 [이름입니다 · 고치러 가기] — ${c.label} 칸의 낱말은 그 칸으로(본문 칸 아님)`, async () => {
      const page = await newPage(360);
      await mock(page, ref, { admin: OWNER, tables: { posts: [c.row], post_sources: [] }, counts: { posts: 1 } });
      await page.goto(`${base}/admin/review/#post-${c.row.id}`);
      await page.locator(`[data-review-check] [data-name-hit="${c.word}"]`).waitFor();
      await page.locator(`[data-review-check] [data-name-hit="${c.word}"] [data-action="name-yes"]`).click();
      await page.waitForURL(new RegExp(`/admin/${c.path}/\\?from=review&name_fix=`));
      const tip = `"${c.word}" — 사람 이름이면 지우거나 가린 꼴(예: 김O현)로 바꾼 뒤 다시 누르세요.`;
      await page.locator('[data-field-error]').getByText(tip).first().waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), null, '본문 · 제목 칸으로 갔습니다');
      const ok = await page.evaluate(`(${c.focus.toString()})(document.activeElement)`);
      assert.equal(ok, true, `${c.label} 칸에 초점이 없습니다`);
      assert.match(await page.evaluate(() => document.activeElement?.value ?? ''), new RegExp(c.word));
      await shot(page, `review-fix-${c.row.id}-360.png`);
    });
  }

  // 2차(채점 B6): 글 만들기 화면(write.ts goNameFix)도 낱말이 든 틀 칸으로 간다(본문 칸 아님)
  await scenario('사람 이름 360px 글 만들기 운영실 일반 공지: 장소 칸의 낱말 [이름입니다 · 고치러 가기] → 장소 칸 초점(본문 칸 아님)', async () => {
    const page = await newPage(360, { height: 800 });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 교실 옮김 안내');
    await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 이번 주부터 교실을 옮깁니다.');
    const place = page.locator('[data-fact-input="place"]');
    if (!(await place.isVisible())) await page.locator('[data-write-step="info"] details:has([data-fact-input="place"]) > summary').click();
    await place.fill('[가짜] 윤가온 학생 반 옆 교실');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    await page.locator('[data-write-check] [data-name-hit="윤가온"] [data-action="name-yes"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByText('"윤가온" — 사람 이름이면 지우거나', { exact: false }).first().waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), null, '본문 · 제목 칸으로 갔습니다');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-fact-input')), 'place', '장소 칸에 초점이 없습니다');
    await shot(page, 'write-fix-place-360.png');
  });

  // 항목 12: 글쓰기 #new 에서 "이름이 아닙니다" 답 기록에 실패하면 다른 화면과 같은 안내(글은 저장되고 확인 대기에서 다시 묻는다)
  await scenario('사람 이름 360px 글쓰기 #new 운영실: 답 기록 실패(권한) — 확인 요청은 되고 "답을 저장하지 못했습니다" 안내가 보인다', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, reject: ({ table }) => (table === 'post_sources' ? '[가짜] 권한 없음' : null) });
    await page.goto(`${base}/admin/stories/#new`);
    await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 발표 수업');
    await page.getByLabel('분류').selectOption('센터 이모저모');
    await page.locator('textarea[data-field="body"]').fill('[가짜] 하윤이가 발표 순서를 정했습니다.');
    const req = page.locator('[data-post-actions] button', { hasText: '확인 요청' });
    await req.click();
    await page.locator('[data-check-report] [data-name-hit="하윤"] [data-action="name-no"]').click();
    await page.locator('[data-check-report] [data-name-no="하윤"]').waitFor();
    await req.click();
    for (let i = 0; i < 50 && !log.some((l) => l.method === 'PATCH' && l.table === 'posts'); i++) await page.waitForTimeout(100);
    assert.equal(log.find((l) => l.method === 'PATCH' && l.table === 'posts')?.body.status, 'pending');
    await page.locator('[data-post-error]:not([hidden])', { hasText: '"이름이 아닙니다" 답을 저장하지 못했습니다' }).waitFor();
    await shot(page, 'posts-new-save-failed-360.png');
  });

  await scenario('사람 이름 360px 확인 대기: 이름 줄과 사진 가림 관문(#159)이 함께 — [공개]는 이름 줄 먼저, 답한 뒤 "가린 곳 없음" 사진 열어 보기', async () => {
    const page = await newPage(360, { height: 740 });
    const STORE = 'https://fake.supabase.co/storage/v1/object/public/media/songdo/posts/2026/';
    const u = (i, small = false) => `${STORE}${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}${small ? '.w800' : ''}.webp`;
    const row = postRow(45, 'pending', {
      category: '수업 살펴보기',
      template: 'class_look',
      template_data: { lesson: '[가짜] 비율을 그림으로 익힌 수업', photo_checks: [{ url: u(1), faces: 2, boxes: 0, auto: 2, none: false }, { url: u(2), faces: 0, boxes: 0, auto: 0, none: true }, { url: u(3), faces: 1, boxes: 0, auto: 1, none: false }] },
      images: [1, 2, 3].map((i) => ({ url: u(i), alt: '', width: 1600, height: 1200, thumb: u(i, true) })),
      cover_url: u(1),
      body: '[이미지 1 2]\n[가짜] 박서연 학생이 비율 그림을 설명했습니다.',
    });
    const { default: sharp } = await import('sharp');
    const tiny = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#7a8899' } }).webp().toBuffer();
    await page.route((url) => url.href.startsWith('https://fake.supabase.co/'), (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: tiny }));
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] }, counts: { posts: 1 } });
    await page.goto(`${base}/admin/review/#post-45`);
    await page.locator('[data-review-photos]').waitFor();
    await page.locator('[data-review-check] [data-name-hit="박서연"]').waitFor();
    await shot(page, 'review-names-photos-360.png');
    const publish = page.getByRole('button', { name: '공개', exact: true });
    // 1) 이름 줄이 먼저(자동 검사 — 사진 관문보다 앞)
    await publish.click();
    await page.locator('[data-post-error]:not([hidden])').waitFor();
    assert.equal(await page.locator('[data-post-error]').textContent(), NAME_BLOCKED_TEXT);
    // 2) 답한 뒤에는 사진 관문: "가린 곳 없음" 사진으로 초점
    await page.locator('[data-review-check] [data-name-hit="박서연"] [data-action="name-no"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-review-check] [data-name-hit]'));
    await publish.click();
    await page.getByText('같은 버튼을 한 번 더 누르면', { exact: false }).waitFor();
    await publish.click();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-photo-open') === '2');
    assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '두 관문이 남았는데 공개 요청이 갔습니다');
  });

  await scenario('사람 이름 360px 원장님 확인 대기: W-HUB 에서 받은 글은 이름 줄을 더하지 않는다(그 흐름 그대로)', async () => {
    const page = await newPage(360);
    const row = postRow(42, 'pending', { category: '내신분석', requested_by: null, author_id: null });
    await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] }, counts: { posts: 1 } });
    await page.goto(`${base}/admin/review/#post-42`);
    await page.locator('[data-review-from="whub"]').waitFor();
    await page.locator('[data-review-warn]:not([data-review-warn="loading"])').waitFor();
    assert.equal(await page.locator('[data-review-check] [data-check-kind="person_name"]').count(), 0);
    // [공개]로 막혀 검사 목록을 다시 그려도 이름 검사를 안 한 글에 "사람 이름으로 보이는 낱말 없음"을 넣지 않는다(#186 채점 막는 문제 1)
    await page.getByRole('button', { name: '공개', exact: true }).click();
    await page.locator('[data-post-error]:not([hidden])').waitFor();
    assert.equal(await page.locator('[data-review-check] [data-check-kind="person_name"]').count(), 0, 'W-HUB 글 [공개] 뒤 사람 이름 줄');
    await shot(page, 'review-whub-after-publish-360.png');
  });

  await scenario('사람 이름 360px 글쓰기 화면(#edit-) 원장님: 이름 든 글 [공개] 막힘 → 이름 아님 → 공개', async () => {
    const page = await newPage(360);
    const row = postRow(43, 'draft', { requested_at: null, requested_by: null, body: '[가짜] 정하람 어린이가 만든 모형을 함께 살펴보았습니다.' });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] } });
    await page.goto(`${base}/admin/stories/#edit-43`);
    const publish = page.getByRole('button', { name: '공개', exact: true });
    await publish.click();
    await page.locator('[data-check-report] [data-check-kind="person_name"]').waitFor();
    assert.deepEqual(await hitWords(page, '[data-check-report]'), ['정하람']);
    assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'posts').length, 0);
    await shot(page, 'posts-names-360.png');
    await page.locator('[data-check-report] [data-name-hit="정하람"] [data-action="name-no"]').click();
    await page.waitForFunction(() => document.querySelector('[data-check-report] [data-name-no="정하람"]'));
    // 항목 10: 답이 모두 끝나면 단추 위 "사람 이름으로 보이는 낱말이 있어 …" 줄을 지운다
    await page.locator('[data-post-error]').waitFor({ state: 'hidden' });
    assert.deepEqual((await lastUpsert(log)).body, { post_id: 43, score: { name_check: { not_names: ['정하람'] } } });
    // 남은 것은 대괄호 글자("[가짜]")뿐 — 한 번 더 누르면 공개
    await publish.click();
    await page.getByText('같은 버튼을 한 번 더 누르면', { exact: false }).waitFor();
    await publish.click();
    for (let i = 0; i < 50 && !log.some((l) => l.method === 'PATCH' && l.table === 'posts'); i++) await page.waitForTimeout(100);
    const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
    assert.ok(patch, '공개 요청이 가지 않았습니다');
    assert.equal(patch.body.status, 'published');
  });

  // 관리자 작은 고침 1: 글 만들기 화면에서도 사진 설명 · 반 한 줄 설명의 낱말은 그 칸으로 간다 — 반 칸 [더 넣기]를 접어 두었어도(주요 정보 걸음을 다시 그리면 값 있는 칸은 펼쳐 둔다) 그 칸 초점
  for (const width of [360, 1280]) {
    await scenario(`사람 이름 ${width}px 글 만들기 운영실 반 안내(임시저장 글): 반 한 줄 설명의 낱말 [이름입니다 · 고치러 가기] → 그 칸 초점(접어 둔 [더 넣기]는 펼침)`, async () => {
      const page = await newPage(width, { height: width === 360 ? 800 : 900 });
      const row = postRow(48, 'draft', {
        type: 'notice', category: null, requested_at: null, requested_by: null, body: '[가짜] 새 반 안내입니다.', template: 'class_open',
        template_data: { classes: [{ name: '[가짜] 심화반', subject: '수학', grade: '중1', days: ['월'], start_time: '17:00', end_time: '', start_date: '', desc: '[가짜] 윤가온 학생이 추천한 반' }] },
      });
      await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] } });
      await page.goto(`${base}/admin/write/?id=48`);
      await toRequest(page);
      await page.locator('[data-write-check] [data-name-hit="윤가온"]').waitFor();
      const isDesc = () => page.evaluate(() => document.activeElement?.getAttribute('data-class-field') === 'desc' && !document.activeElement.closest('[hidden]'));
      await page.locator('[data-write-check] [data-name-hit="윤가온"] [data-action="name-yes"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await isDesc(), true, '반 한 줄 설명 칸에 초점이 없습니다');
      // [더 넣기]를 접고 다시 확인 요청 걸음으로 → 다시 [고치러 가기]: 펼친 뒤 그 칸
      await page.locator('[data-class-row="1"] [data-class-more]').click();
      assert.equal(await page.locator('[data-class-row="1"] [data-class-more-body]').isHidden(), true);
      await toRequest(page);
      await page.locator('[data-write-check] [data-name-hit="윤가온"] [data-action="name-yes"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByText('"윤가온" — 사람 이름이면 지우거나', { exact: false }).first().waitFor();
      assert.equal(await isDesc(), true, '접어 둔 반 한 줄 설명 칸을 펼치지 않았습니다');
      await shot(page, `write-fix-class-desc-${width}.png`);
    });
  }

  await scenario('사람 이름 360px 글 만들기 운영실 일반 공지(임시저장 글): 사진 설명의 낱말 [이름입니다 · 고치러 가기] → 그 사진 설명 칸 초점', async () => {
    const page = await newPage(360, { height: 800 });
    const STORE = 'https://fake.supabase.co/storage/v1/object/public/media/songdo/posts/2026/';
    const url = `${STORE}00000001-aaaa-4bbb-8ccc-000000000001.webp`;
    const { default: sharp } = await import('sharp');
    const tiny = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#7a8899' } }).webp().toBuffer();
    await page.route((u) => u.href.startsWith('https://fake.supabase.co/'), (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: tiny }));
    const row = postRow(49, 'draft', { type: 'notice', category: null, template: 'general_notice', template_data: {}, requested_at: null, requested_by: null, body: '[이미지 1]\n[가짜] 실험 수업입니다.', images: [{ url, alt: '[가짜] 오태린 학생이 비커를 봅니다', width: 1600, height: 1200 }], cover_url: url });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] } });
    await page.goto(`${base}/admin/write/?id=49`);
    await toRequest(page);
    await page.locator('[data-write-check] [data-name-hit="오태린"] [data-action="name-yes"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByText('"오태린" — 사람 이름이면 지우거나', { exact: false }).first().waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-alt')), true, '사진 설명 칸에 초점이 없습니다');
    assert.match(await page.evaluate(() => document.activeElement?.value ?? ''), /오태린/);
    await shot(page, 'write-fix-photo-alt-360.png');
  });

  // 관리자 작은 고침 2 · 3: 글 만들기 새 글 — 답을 모두 하면 "확인 요청하지 않았습니다" 줄이 사라지고, 답 기록에 실패해도 확인 요청은 되고 완료 화면에 안내 한 줄
  for (const width of [360, 1280]) {
    await scenario(`사람 이름 ${width}px 글 만들기 운영실 새 글: 답하면 막힘 줄이 사라짐 · 답 기록 실패(권한) — 확인 요청은 되고 "답을 저장하지 못했습니다" 안내`, async () => {
      const page = await newPage(width, { height: width === 360 ? 800 : 900 });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, reject: ({ table }) => (table === 'post_sources' ? '[가짜] 권한 없음' : null) });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="general_notice"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 발표 수업');
      await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 하윤이가 발표 순서를 정했습니다.');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check] [data-name-hit="하윤"]').waitFor();
      const req = page.locator('[data-post-actions] button', { hasText: '확인 요청' });
      await req.click();
      await page.locator('[data-post-error]:not([hidden])').waitFor();
      await page.locator('[data-write-check] [data-name-hit="하윤"] [data-action="name-no"]').click();
      await page.locator('[data-write-check] [data-name-no="하윤"]').waitFor();
      // 2: 답이 모두 끝나면 막힘 줄은 다음 누름을 기다리지 않고 사라진다
      await page.locator('[data-post-error]').waitFor({ state: 'hidden' });
      await req.click();
      const done = page.locator('[data-write-done]');
      await Promise.race([done.waitFor(), page.getByText('같은 버튼을 한 번 더 누르면', { exact: false }).waitFor()]);
      if (!(await done.count())) await req.click();
      await done.waitFor();
      assert.equal(log.find((l) => l.method === 'PATCH' && l.table === 'posts')?.body.status, 'pending');
      // 3: 완료 화면에 기록 실패 안내 한 줄(확인 요청은 막지 않는다)
      await page.locator('[data-post-error]:not([hidden])', { hasText: '"이름이 아닙니다" 답을 저장하지 못했습니다' }).waitFor();
      await checkScreen(page, `글 만들기 답 기록 실패 ${width}`, width);
      await shot(page, `write-new-save-failed-${width}.png`);
    });
  }

  // 관리자 작은 고침 4: 확인 대기 — 이름으로 보이는 낱말이 없는 글도 자동 검사에 "사람 이름으로 보이는 낱말 없음" ✓ 한 줄(다른 검사와 같은 꼴)
  for (const width of [360, 1280]) {
    await scenario(`사람 이름 ${width}px 원장님 확인 대기: 걸린 낱말이 없는 글도 "사람 이름으로 보이는 낱말 없음" 한 줄`, async () => {
      const page = await newPage(width);
      const row = postRow(50, 'pending', { body: '[가짜] 오늘은 자석 실험을 했습니다. 모두 질문을 많이 했습니다.' });
      await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] }, counts: { posts: 1 } });
      await page.goto(`${base}/admin/review/#post-50`);
      const item = page.locator('[data-review-check] [data-check-kind="person_name"]');
      await item.waitFor();
      assert.equal(await item.getAttribute('data-state'), 'done');
      assert.equal(await item.locator('.adm-progress__t').textContent(), '사람 이름으로 보이는 낱말 없음');
      assert.equal(await item.locator('[data-name-hit], [data-check-note]').count(), 0);
      await page.locator('[data-preview-pane] iframe').evaluate((fr) => new Promise((r) => (fr.contentDocument?.readyState === 'complete' ? r() : fr.addEventListener('load', r))));
      await checkScreen(page, `확인 대기 이름 없음 ${width}`, width);
      await shot(page, `review-names-none-${width}.png`);
    });
  }

  await scenario('센터 정보 360px: 위도 999 는 칸 아래 안내 · 저장 안 함, 우리나라 밖 경도는 저장 뒤 경고 한 줄', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { centers: [{ ...CENTERS[0], lat: null, lng: null, subjects: ['math'] }] } });
    await page.goto(`${base}/admin/center/`);
    await page.getByLabel('위도').fill('999');
    await page.getByRole('button', { name: '저장' }).click();
    await page.locator('[data-field-error]').getByText(COORD_TEXT.lat).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.closest('.adm-field')?.querySelector('label')?.firstChild?.textContent), '위도');
    assert.equal(log.filter((l) => l.method === 'PATCH').length, 0, '범위 밖 위도가 저장되었습니다');
    await shot(page, 'center-lat-999-360.png');
    await page.getByLabel('위도').fill('37.38');
    await page.getByLabel('경도').fill('37.38');
    await page.getByRole('button', { name: '저장' }).click();
    await page.locator('[data-coord-warn]').waitFor();
    assert.equal(await page.locator('[data-coord-warn]').textContent(), COORD_TEXT.korea);
    const patch = log.find((l) => l.method === 'PATCH' && l.table === 'centers');
    assert.equal(patch.body.lat, 37.38);
    assert.equal(patch.body.lng, 37.38);
    await shot(page, 'center-lng-warn-360.png');
  });
}

// 혼자 돌리기(npm run build 뒤): 미리보기 서버 · 브라우저를 직접 띄운다
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright');
  const { startPreview, supabaseRef } = await import('./mock.mjs');
  const server = await startPreview(Number(process.env.NAME_CHECK_PORT ?? 0));
  const { trackPages } = await import('../../../../scripts/lib/close-pages.mjs');
  const browser = await chromium.launch();
  const pages = trackPages(browser); // 연 창은 장면마다(떨어진 때도) 닫는다
  const results = [];
  const only = process.env.NAME_CHECK_ONLY ?? '';
  const scenario = async (name, fn) => {
    if (only && !name.includes(only)) return;
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`✓ ${name}`);
    } catch (err) {
      results.push({ name, ok: false });
      console.error(`✗ ${name}\n  ${err.stack ?? err}`);
    } finally {
      await pages.closeAll();
    }
  };
  const newPage = async (width, { height = 844 } = {}) => {
    const mobile = width < 1024;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'ko-KR' });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`  [pageerror] ${e.message}`));
    page.on('dialog', (d) => d.accept());
    return page;
  };
  try {
    await nameCheckScenarios({ scenario, newPage, ref: await supabaseRef(), base: server.base });
  } finally {
    await browser.close();
    server.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n사람 이름 · 위도 경도 시험: ${results.length - failed.length}/${results.length} 통과. 캡처: reports/name-check/`);
  if (failed.length) process.exit(1);
}
