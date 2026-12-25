/**
 * 관리자 화면 걷기 12-23 4절 "보지 못한 것" 가운데 가짜 판으로 볼 수 있는 글 틀을 틀 고르기부터 끝(확인 요청 · 공개)까지 걷는다.
 * 실제 AI · 운영 DB 없음(AI 는 부르지 않는 길 — [AI 글 없이 직접 쓰기]). editor.e2e.mjs 가 묶음 'walk-write' 로 부른다.
 *   - 2-7 틀 고르기 걸음 안내(틀에 따라 걸음 수가 다름)
 *   - 센터 관리자: [내신분석] · [내신 우수자] 카드 → 직접 쓰기 → 확인 요청, [센터 이모저모] 카드 → AI 없이 → 확인 요청
 *   - 총괄 관리자: [입시정보] 틀 → AI 없이 직접 쓰기 → 공개
 * 소식지는 newsletter.e2e.mjs "소식지 360px 운영실: … → 확인 요청"이 틀 고르기부터 끝까지 걷는다.
 * 캡처: reports/write/walk-*.png
 */
import assert from 'node:assert/strict';
import { MANAGER, OWNER, checkScreen, mock } from './mock.mjs';
import { request, shot as fullShot } from './write.e2e.mjs';
import { WANT as MAKE_TEXT, directLanding } from './make-polish.mjs';

const shot = (page, name) => fullShot(page, `walk-${name}.png`);
const posted = (log) => log.filter((l) => l.method === 'POST' && l.table === 'posts').map((l) => l.body);
const PICK_NOTE = '틀을 고르세요. 틀에 따라 걸음 수가 다릅니다 — AI 로 글을 만드는 틀은 "만들기" 걸음이 하나 더 있습니다.';

/** 직접 쓰기 화면(센터 이야기 #new)의 버튼을 누르고(대괄호 글자 확인이 나오면 한 번 더) 끝 글을 기다린다 */
async function pressUntil(page, button, done) {
  const error = page.locator('[data-post-error]:not([hidden])');
  await button.click();
  await Promise.race([done.waitFor(), error.waitFor()]);
  if (!(await done.count()) && /한 번 더 누르면/.test(await error.innerText())) {
    await button.click();
    await done.waitFor();
  }
  if (!(await done.count())) throw new Error(`끝나지 않음: ${await error.innerText()}`);
}

export async function walkWriteScenarios({ scenario, newPage, ref, base }) {
  // ── 2-7 틀 고르기의 걸음 안내 ──
  await scenario('걸어 보기1223 2-7 360px 틀 고르기: 고르기 전 안내가 "틀에 따라 걸음 수가 다릅니다"(1/4 → 2/5 로 바뀌어도 놀라지 않게)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/`);
    await page.locator('[data-write-step="pick"]').waitFor();
    assert.equal(await page.locator('[data-step-note]').textContent(), PICK_NOTE);
  });

  // ── 내신분석 · 내신 우수자: 틀 고르기 카드 → 직접 쓰기 → 확인 요청 ──
  for (const width of [360, 1280]) {
    await scenario(`걸어 보기1223 ${width}px 센터 관리자 [내신분석] 카드 → 직접 쓰기(분류 채워짐) → 제목 · 본문 표 → 미리보기 → 확인 요청(센터 이야기 · 내신분석 · 확인 대기)`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=story`);
      await page.locator('[data-tpl-group="story"] a[data-direct-category="내신분석"]').click();
      await page.waitForURL((u) => u.pathname === '/admin/stories/' && u.hash === '#new');
      await page.getByLabel(/제목(?! 얹지)/).waitFor();
      assert.equal(await page.locator('[data-field="category"]').inputValue(), '내신분석');
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 2027 1학기 중간고사 가짜중 수학 내신 분석');
      await page.getByLabel('본문', { exact: true }).fill('[가짜] 이번 시험은 함수 단원 비중이 컸습니다.\n\n| 단원 | 문항 수 |\n| --- | --- |\n| 함수 | 8 |\n| 도형 | 6 |');
      await page.getByRole('button', { name: '미리보기' }).click();
      const preview = page.frameLocator('[data-preview-frame]');
      await preview.locator('.post-body table').first().waitFor();
      await page.getByRole('button', { name: '닫기' }).click();
      await checkScreen(page, `내신분석 직접 쓰기 ${width}`, width);
      if (width === 360) await shot(page, 'exam-analysis-360');
      await pressUntil(page, page.getByRole('button', { name: '확인 요청', exact: true }), page.getByText('총괄 관리자에게 확인을 요청했습니다').first());
      const [post] = posted(log);
      assert.equal(post.type, 'story');
      assert.equal(post.center_id, 'songdo');
      assert.equal(post.category, '내신분석');
      assert.equal(post.status, 'pending');
    });
  }

  await scenario('걸어 보기1223 360px 센터 관리자 [내신 우수자] 카드 → 직접 쓰기(분류 채워짐) → 가린 이름 표 · 동의 확인 → 확인 요청', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-tpl-group="story"] a[data-direct-category="내신 우수자"]').click();
    await page.waitForURL((u) => u.pathname === '/admin/stories/' && u.hash === '#new');
    await page.getByLabel(/제목(?! 얹지)/).waitFor();
    assert.equal(await page.locator('[data-field="category"]').inputValue(), '내신 우수자');
    await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 2027 1학기 중간고사 내신 우수자');
    const table = '| 이름 | 학교 | 학년 | 점수 |\n| --- | --- | --- | --- |\n| 김O현 | 가짜중 | 중2 | 98 |\n| 이O | 가짜중 | 중3 | 96 |';
    await page.getByLabel('본문', { exact: true }).fill(`[가짜] 90점 이상 우수 성적을 거둔 학생들입니다.\n\n${table}`);
    // 동의 확인 없이는 막힘(저장 요청 없음)
    await page.getByRole('button', { name: '확인 요청', exact: true }).click();
    await page.locator('[data-field-error]').getByText('확인 요청 전에 [본인·학부모 동의를 받았습니다]에 체크해 주세요.', { exact: true }).waitFor();
    assert.equal(posted(log).length, 0);
    await page.getByLabel('본인·학부모 동의를 받았습니다.').check();
    await checkScreen(page, '내신 우수자 직접 쓰기 360', 360);
    await shot(page, 'honors-360');
    await pressUntil(page, page.getByRole('button', { name: '확인 요청', exact: true }), page.getByText('총괄 관리자에게 확인을 요청했습니다').first());
    const [post] = posted(log);
    assert.equal(post.category, '내신 우수자');
    assert.equal(post.consent_confirmed, true);
    assert.equal(post.status, 'pending');
  });

  // ── 센터 이모저모: 카드 → 만들기 → AI 없이 → 확인 요청 ──
  for (const width of [360, 1280]) {
    await scenario(`걸어 보기1223 ${width}px 센터 관리자 [센터 이모저모] 카드 → 주요 정보 → 만들기 → [AI 글 없이 직접 쓰기] → 제목 · 본문 → 미리보기 → 확인 요청(AI 부르지 않음)`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] } });
      await page.goto(`${base}/admin/write/?from=story`);
      await page.locator('[data-tpl-group="story"] [data-template="center_misc"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 송도센터 겨울 책 읽기 주간');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByRole('button', { name: MAKE_TEXT.direct }).click();
      await directLanding(page);
      await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('[가짜] 이번 주는 센터에서 함께 책을 읽었습니다. 아이들이 고른 책을 소개하는 시간도 가졌습니다.');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await checkScreen(page, `센터 이모저모 확인 요청 걸음 ${width}`, width);
      if (width === 360) await shot(page, 'misc-request-360');
      await request(page);
      await page.locator('[data-write-done="pending"]').waitFor();
      const [post] = posted(log);
      assert.equal(post.type, 'story');
      assert.equal(post.category, '센터 이모저모');
      assert.equal(post.status, 'pending');
      assert.equal(log.filter((l) => l.method === 'FN' && l.table === 'ai-write').length, 0, 'AI 를 부름');
    });
  }

  // ── 통합 입시정보(총괄): 틀 → AI 없이 직접 쓰기 → 공개 ──
  for (const width of [360, 1280]) {
    await scenario(`걸어 보기1223 ${width}px 총괄 틀 고르기 [입시정보] → 분류 · 주제 → 만들기 → [AI 글 없이 직접 쓰기] → 제목 · 본문 → 미리보기 → 공개(통합 글 · AI 부르지 않음)`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, keepInserts: true });
      await page.goto(`${base}/admin/write/`);
      await page.locator('[data-tpl-group="admission"] [data-template="admission_info"]').click();
      await page.locator('[data-adm-fields]').waitFor();
      await page.locator('[data-adm-category="과학고"]').click();
      await page.locator('[data-adm="topic"]').fill('[가짜] 2027학년도 과학고 자기주도학습전형 정리');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByRole('button', { name: MAKE_TEXT.direct }).click();
      await directLanding(page);
      await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('## 전형 흐름\n\n[가짜] 서류 평가를 거친 뒤 면담으로 이어지는 흐름입니다.');
      // 본문을 직접 썼으면 [다음]은 미리보기로(방금 떠난 만들기 걸음으로 되돌아가지 않음)
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor({ timeout: 5000 }).catch(() => {});
      assert.equal(await page.locator('[data-step-nav] [aria-current="step"]').getAttribute('data-step'), 'preview', '본문을 쓴 뒤 [다음]이 만들기 걸음으로 되돌아감');
      // 입시정보 제목 칸은 미리보기 걸음에 있다(주요 정보 걸음에는 없음)
      await page.locator('[data-write-step="preview"] [data-field="title"]').fill('[가짜] 과학고 자기주도학습전형 흐름');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await checkScreen(page, `입시정보 공개 걸음 ${width}`, width);
      if (width === 360) await shot(page, 'admission-request-360');
      await request(page, '공개');
      const [post] = posted(log);
      assert.equal(post.type, 'admission');
      assert.equal(post.center_id, null);
      assert.equal(post.template, 'admission_info');
      assert.equal(post.status, 'published');
      assert.equal(log.filter((l) => l.method === 'FN' && l.table === 'ai-write').length, 0, 'AI 를 부름');
    });
  }
}
