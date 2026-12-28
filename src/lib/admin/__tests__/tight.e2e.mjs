/**
 * 단추와 위 · 아래 글이 붙어 있던 자리(관리자 최종 점검 2026-12-28 "붙은 자리")의 간격. editor.e2e.mjs 가 묶음 tight 로 부른다.
 * 글 ↔ 단추 · 단추 줄끼리 8px, 단추 바로 아래 안내 · 되묻기 상자 16px(AdminLayout.astro "단추와 글 사이" 규칙).
 * 실제 DB · 보관함 · AI 를 부르지 않는다(mock.mjs). 자료는 모두 지어낸 것. 캡처: ADMIN_FIX_SHOTS 폴더를 줄 때만.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { SCREENS, tables } from '../../../../scripts/admin-audit/screens.mjs';
import { MANAGER, OWNER, checkScreen, mock } from './mock.mjs';
import { draft, fakeImages, lookRow, openMake } from './look-write.e2e.mjs';
import { month, openNl } from './newsletter.e2e.mjs';

const SHOTS = process.env.ADMIN_FIX_SHOTS;
const TEXT = 8;
const BOX = 16;

/** 관리자 점검 화면 목록(scripts/admin-audit/screens.mjs)의 장면을 센터 관리자로 연다 */
const audit = (key) => async (page, { base, ref }) => {
  const s = SCREENS.find((x) => x.key === key);
  const t = tables();
  if (s.centers) t.centers = structuredClone(s.centers);
  s.tables?.(t);
  await mock(page, ref, { admin: MANAGER, tables: t });
  await page.goto(base + s.path);
  if (s.path.includes('#')) await page.reload();
  await page.locator(s.ready).first().waitFor();
  await s.open?.(page);
};
const nlAsk = { ok: true, kind: 'questions', run_id: 801, tries_left: null, masked: 0, mode: 'fake', suspects: [], name_suspects: [], dropped: { questions: 0, choices: 0 }, questions: [
  { id: 'q1', text: '[가짜] 새 학기 준비물이 있습니까?', choices: ['[가짜] 교재만', '[가짜] 없음'] },
  { id: 'q2', text: '[가짜] 이번에 강조할 수업이 있습니까?', choices: [] },
] };
const newsletter = (answer) => async (page, { base, ref }) => {
  await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': () => answer } });
  await openNl(page, base);
  await month(page).selectOption('2027-05');
  await page.locator('[data-nl-ai-memo]').fill('[가짜] 새 학기 준비를 알립니다');
  await page.locator('[data-nl-ai-make]').click();
};

/** [이름, 캡처 이름, 여는 법, [위 요소, 아래 요소, 간격][]] */
export const SPOTS = [
  ['센터 정보: 정기 휴무 안내 글과 [센터 정보 저장]', 'center', audit('center'), [['[data-closed-days="missing"]', 'form > .adm-form__actions', TEXT]]],
  ['공지 고치기(수정 요청 중): 안내 글과 [내리기]', 'notice', audit('notice-edit-open'), [['[data-unpublish-box] .adm-help', '[data-unpublish-box] [data-action="unpublish"]', TEXT]]],
  ['설명회 보기 창: 단추 줄과 안내 글', 'event', audit('event-edit'), [['dialog[open] .adm-dialog__footer', 'dialog[open] [data-delete-note]', TEXT]]],
  ['합격 실적 고치기 창: 단추 줄과 안내 글', 'result', audit('result-edit'), [['dialog[open] .adm-dialog__footer', 'dialog[open] [data-delete-note]', TEXT]]],
  ['글 만들기 미리보기: 안내 글과 [주요 정보 고치기]', 'preview', audit('write-notice-preview'), [['[aria-labelledby="write-edit"] > .adm-help:not(.adm-write-side-help)', '[aria-labelledby="write-edit"] > [data-goto="info"]', TEXT]]],
  ['수업 살펴보기 미리보기: 되돌리기 · 주요 정보 고치기 · [참고] 단추 줄', 'look', async (page, { base, ref }) => {
    await fakeImages(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(97)], post_sources: [] }, functions: { 'ai-write': () => draft() } });
    await openMake(page, base, 97);
    await page.locator('[data-action="ai-make"]').click();
    await page.locator('[data-action="look-use"], [data-action="ai-use"]').first().click();
    await page.locator('[data-write-step="preview"]').waitFor();
  }, [
    ['[aria-labelledby="write-edit"] > .adm-help:not(.adm-write-side-help)', '[data-ai-undo]', TEXT],
    ['[data-ai-undo]', '[aria-labelledby="write-edit"] > [data-goto="info"]', TEXT],
    ['[data-concept-check] > .adm-card__actions', '[data-concept-card-note]', TEXT],
  ]],
  ['소식지: [AI 로 소식 문장 만들기]와 실패 안내 상자', 'nl-fail', newsletter({ ok: false, reason: 'busy', code: 'busy', message: '[가짜] 지금은 만들지 못했습니다.' }), [['.adm-form__actions:has([data-nl-ai-make])', '[data-nl-ai-fail]', BOX]]],
  ['소식지: [AI 로 소식 문장 만들기]와 되묻기 상자', 'nl-ask', newsletter(nlAsk), [['.adm-form__actions:has([data-nl-ai-make])', '[data-nl-ai-out] > :not([data-nl-ai-wait])', BOX]]],
  ['입시정보 만들기: [주요 정보 고치기]와 남은 횟수', 'admission', async (page, { base, ref }) => {
    await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] } });
    await page.goto(`${base}/admin/write/?from=admission`);
    await page.locator('[data-adm-category="과학고"]').click();
    await page.locator('[data-adm="topic"]').fill('[가짜] 과학고 전형 정리');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="make"]').waitFor();
  }, [['[data-adm-memo-where]', '[data-ai-tries]', TEXT]]],
];

export async function tightScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    for (const [name, file, open, pairs] of SPOTS) {
      await scenario(`붙은자리1228 ${width}px ${name}`, async () => {
        const page = await newPage(width);
        await open(page, { base, ref });
        await page.locator(pairs[0][1]).first().waitFor({ timeout: 30_000 });
        const got = [];
        for (const [up, down] of pairs) {
          const a = await page.locator(up).first().boundingBox();
          const b = await page.locator(down).first().boundingBox();
          got.push(Math.round(b.y - (a.y + a.height)));
        }
        console.log(`  붙은자리 ${width} ${name}: ${got.join(' · ')}px`);
        if (SHOTS) {
          await page.locator(pairs[0][1]).first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await page.screenshot({ path: path.join(SHOTS, `tight-${file}-${width}.png`) });
        }
        assert.deepEqual(got, pairs.map((p) => p[2]), '단추와 글 사이 간격');
        await checkScreen(page, `붙은자리 ${file} ${width}`, width);
      });
    }
    await scenario(`붙은자리1228 ${width}px 소식지 되묻기: [모두 건너뛰고 짧게 만들기] 한 번이면 답 없이 보낸다`, async () => {
      const page = await newPage(width);
      const sent = [];
      // 늦은 답: "AI 가 쓰는 중" 줄이 먼저 뜬 뒤 상자가 온다
      const fn = async (body) => {
        sent.push(body);
        await new Promise((r) => setTimeout(r, 300));
        return body.step === 'first' ? nlAsk : { ok: false, reason: 'busy', code: 'busy', message: '[가짜] 여기까지' };
      };
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': fn } });
      await openNl(page, base);
      await month(page).selectOption('2027-05');
      await page.locator('[data-nl-ai-memo]').fill('[가짜] 새 학기 준비를 알립니다');
      await page.locator('[data-nl-ai-make]').click();
      await page.locator('[data-nl-ai-out] > :not([data-nl-ai-wait])').first().waitFor();
      assert.equal(await page.locator('[data-nl-ai] [data-look-ask]').count(), 1, '사진 글과 같은 되묻기 상자가 아닙니다');
      await page.locator('[data-look-skipall]').click();
      await page.locator('[data-nl-ai-fail]').waitFor();
      assert.deepEqual([sent.length, sent[1].step, sent[1].data.answers.map((a) => a.answer)], [2, 'answers', [null, null]]);
    });
    await scenario(`붙은자리1228 ${width}px 소식지 공휴일 [휴원]: 고른 바탕이 둥근 테두리 밖으로 나오지 않는다`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await openNl(page, base);
      await month(page).selectOption('2027-05');
      const segs = page.locator('[data-nl-holiday="2027-05-05"] .adm-nl-segs');
      await segs.locator('label', { hasText: '휴원' }).click();
      const corner = await segs.evaluate((el) => {
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        // 모서리에서 2px 안쪽: 둥글게 잘렸으면 단추(label)가 아니다. 가운데는 단추
        const hit = (x, y) => Boolean(document.elementFromPoint(x, y)?.closest('.adm-nl-segs label'));
        return { corners: [hit(r.right - 2, r.top + 2), hit(r.right - 2, r.bottom - 2), hit(r.left + 2, r.top + 2), hit(r.left + 2, r.bottom - 2)], middle: hit(r.right - 20, r.top + r.height / 2) };
      });
      assert.deepEqual(corner, { corners: [false, false, false, false], middle: true });
    });
  }
}
