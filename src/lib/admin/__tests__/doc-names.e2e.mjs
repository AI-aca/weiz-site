/**
 * AI 없이 문서 글자를 본문에 넣는 길의 사람 이름(PR 380 채점 1번째 불합격, 2026-12-25) — 가짜 응답, 실제 DB · AI 없음. 이름은 모두 지어낸 것.
 * 참가자 줄("참가자: 이하은, 정도윤, 김서준")과 이름 열 표가 든 한글 문서를 넣고 [직접 쓰기]를 누른 뒤 가는 길마다,
 * 가리지 않은 이름이 확인 요청 · 공개로 나가지 않는지 본다. 물음은 AI 가 켜져 있을 때와 같은 상자(ai-ask.ts).
 *
 * ai-off-walk.e2e.mjs 가 이어서 부른다(묶음 'ai-off-walk'). 캡처: reports/ai-off-walk/names-*.png
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { fakeFaces, markedPerson, waitMask } from './photo-mask.e2e.mjs';
import { extractFn } from './ai-off.e2e.mjs';
import { docxWithPics } from './doc-image-fixtures.ts';
import { hp, hwpx, sec, t, tbl, tc } from './hwp-fixtures.ts';

const OUT = path.join(ROOT, 'reports', 'ai-off-walk');
const OFF = [{ id: 1, enabled: false, per_post_tries: 3 }];
const ON = [{ id: 1, enabled: true, per_post_tries: 3 }];
const NAMES = /이하은|정도윤|김서준|박다온|최이안|010-1234/;
const LINE = '참가자: 이하은, 정도윤, 김서준';
const ROWS = [['이름', '학년', '점수', '연락처'], ['박다온', '중1', '95', '010-1234-5678'], ['최이안', '중2', '90', '010-1234-5679']];
const DOC = { name: '대회 결과.hwpx', mimeType: 'application/octet-stream', buffer: Buffer.from(hwpx([sec(
  ['[가짜] 겨울 수학 대회 결과 안내', '12월에 연 센터 수학 대회 결과를 알려 드립니다.', LINE].map((s) => hp(t(s))).join('')
  + hp(tbl(3, 4, ROWS.map((r, i) => r.map((c, j) => tc(i, j, c)).join('')))),
)])) };
const RAW = `[가짜] 겨울 수학 대회 결과를 알려 드립니다.\n${LINE}\n\n| 이름 | 학년 |\n| --- | --- |\n| 박다온 | 중1 |\n| 최이안 | 중2 |`;

const info = (page) => page.locator('[data-write-step="info"]');
const bodyOf = (page) => info(page).locator('textarea[data-field="body"]');
const step = (page) => page.locator('[data-write-step]').getAttribute('data-write-step');
const out = (log) => log.filter((l) => l.method !== 'GET' && l.method !== 'HEAD' && l.method !== 'FN' && (l.body?.status === 'pending' || l.body?.status === 'published' || /pending|published/.test(l.body?.p_status ?? '')));
async function shot(page, name) {
  await page.evaluate(() => (window.scrollTo(0, 0), document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static')));
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

const lines = (name, ...xs) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(hwpx([sec(xs.map((s) => hp(t(s))).join(''))])) });
/** 자료로 만들기에 문서를 넣는다 */
async function put(page, base, kind = 'general_notice', from = 'notice', doc = DOC) {
  await page.goto(`${base}/admin/make-from/?from=${from}`);
  await page.locator('[data-ai-off], [data-mf-level="new"]').first().waitFor();
  await page.locator('[data-mf-hint]').selectOption(kind);
  await page.locator('[data-mf-file]').first().setInputFiles([doc]);
  await page.locator('[data-mf-chosen]').first().waitFor();
  await page.waitForFunction(() => /글자/.test(document.querySelector('[data-mf-chosen]')?.textContent ?? ''));
}
/** [직접 쓰기]를 눌러 뜬 화면: 'people'(열 확인) · 'ask'(이름 물음) · 'info'(글 만들기) */
async function direct(page) {
  // 이미 떠 있던 물음 상자는 다시 그려진 것(새 상자)으로 센다
  await page.evaluate(() => document.querySelector('[data-ai-ask="input"]')?.setAttribute('data-old', ''));
  await page.locator('[data-mf-direct]').click();
  await page.waitForFunction(() => document.querySelector('[data-write-step="info"]') || document.querySelector('[data-mf-error]:not([hidden])')?.textContent || document.querySelector('[data-ai-ask="input"]:not([data-old])'));
  if (await info(page).count()) return 'info';
  return (await page.locator('[data-mf-people-ok]').count()) ? 'people' : 'ask';
}
/** 열 확인 → 이름 물음까지. 고치기 전 코드는 묻지 않고 넘어가므로 여기서 단언으로 떨어진다 */
async function toAsk(page) {
  assert.equal(await direct(page), 'people', '이름 · 연락처 열을 확인하지 않고 본문에 넣음');
  assert.deepEqual(await page.locator('[data-mf-people-col]').evaluateAll((els) => els.map((e) => e.checked)), [true, true], '처음 값이 "넣지 않음"이 아님');
  await page.locator('[data-mf-people-ok]').click();
  assert.equal(await direct(page), 'ask', '이름을 묻지 않고 본문에 넣음');
  assert.deepEqual(await page.locator('[data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['이하은', '정도윤', '김서준']);
}
/** 주요 정보 → 확인 요청 걸음 → 단추를 세 번까지 누른다. 나간 줄과 화면 글을 돌려준다 */
async function send(page, log, button = '확인 요청') {
  const title = info(page).locator('[data-field="title"]');
  if ((await title.count()) && !(await title.inputValue())) await title.fill('[가짜] 겨울 수학 대회 결과');
  const center = info(page).locator('select[data-field="center_id"]');
  if ((await center.count()) && !(await center.inputValue())) await center.selectOption('songdo');
  for (let i = 0; i < 4 && (await step(page)) !== 'request'; i += 1) {
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.waitForTimeout(300);
  }
  assert.equal(await step(page), 'request', `확인 요청 걸음에 못 감: ${(await page.locator('[data-write-step]').innerText()).slice(0, 300)}`);
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  const go = page.locator('[data-post-actions] button', { hasText: button });
  for (let i = 0; i < 3 && !(await page.locator('[data-write-done]').count()); i += 1) {
    if ((await go.count()) && (await go.isEnabled())) await go.click();
    await page.waitForTimeout(400);
  }
  return out(log);
}
const sentMasked = (rows) => {
  assert.ok(rows.length, '확인 요청이 나가지 않음');
  assert.doesNotMatch(JSON.stringify(rows), NAMES, '가리지 않은 이름이 나감');
};
async function sentBlocked(page, rows) {
  assert.equal(rows.length, 0, `가리지 않은 이름이 확인 요청 · 공개로 나감: ${JSON.stringify(rows).slice(0, 300)}`);
  assert.equal(await page.locator('[data-write-done]').count(), 0);
  assert.match(await page.locator('[data-post-error]:not([hidden])').innerText(), /이름/, '왜 안 되는지 없음');
  assert.deepEqual((await page.locator('[data-write-check] [data-name-hit]').evaluateAll((els) => els.map((e) => e.dataset.nameHit))).sort(), ['김서준', '박다온', '이하은', '정도윤', '최이안'].sort());
  assert.ok(await page.locator('[data-write-check] [data-action="name-yes"]').count(), '무엇을 하면 되는지(고치러 가기) 없음');
}
const row = (id, extra = {}) => ({
  id, type: 'notice', center_id: 'songdo', category: '공지', title: '[가짜] 겨울 수학 대회 결과', summary: null, body: RAW, cover_url: null, images: [], attachments: [], pinned: false, consent_confirmed: false,
  status: 'draft', published_at: null, requested_at: null, requested_by: null, reviewed_at: null, return_reason: null, author_id: MANAGER.id, template: 'general_notice', template_data: null,
  created_at: '2026-12-20T00:00:00Z', updated_at: '2026-12-20T00:00:00Z', ...extra,
});

export async function docNamesScenarios({ scenario, newPage, ref, base }) {
  const open = async (width, admin, { on = false, posts = [] } = {}) => {
    const page = await newPage(width);
    const probe = extractFn(true);
    const log = await mock(page, ref, { admin, tables: { posts, events: [], post_sources: [], ai_limits: on ? ON : OFF }, functions: { 'ai-extract': probe }, keepInserts: true });
    return { page, log };
  };

  // PR 427 채점: 점수와 나란히 적은 목록 · "최종 합격자" 머리 아래도 본문에 옮기기 전에 묻는다
  for (const width of [360, 1280])
    await scenario(`이름 틈 ${width}px 자료로 만들기 [직접 쓰기]: "이름 98점" 줄은 옮기기 전에 묻고, 답하지 않으면 가려서 넣는다`, async () => {
      const { page } = await open(width, MANAGER);
      await put(page, base, 'general_notice', 'notice', lines('점수 안내.hwpx', '[가짜] 시험 결과를 알려 드립니다.', '김서율 98점', '이나래 금상', '수학 1등급', '중등 심화반 중2'));
      const at = await direct(page);
      if (process.env.NAME_GAP_SHOTS) await page.screenshot({ path: path.join(process.env.NAME_GAP_SHOTS, `make-from-${width}.png`), fullPage: true });
      assert.equal(at, 'ask', '이름을 묻지 않고 본문에 넣음');
      assert.deepEqual(await page.locator('[data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['김서율', '이나래']);
      assert.equal(await direct(page), 'info');
      const body = await bodyOf(page).inputValue();
      assert.doesNotMatch(body, /김서율|이나래/);
      assert.match(body, /김O율 98점/);
      assert.match(body, /중등 심화반 중2/);
    });

  for (const width of [360, 1280]) {
    for (const [who, admin, button] of [['센터 관리자', MANAGER, '확인 요청'], ['총괄 관리자', OWNER, '공개']]) {
      await scenario(`AI 없이 문서의 이름 ${width}px ${who}: 열 확인 · 이름 물음 → 답하지 않고 건너뜀 → 가린 꼴로 들어가 [${button}]`, async () => {
        const { page, log } = await open(width, admin);
        await put(page, base);
        await toAsk(page);
        await checkScreen(page, `문서 이름 물음 ${width}`, width);
        await shot(page, `names-ask-${admin.role}-${width}.png`);
        assert.match(await page.locator('[data-ai-ask-help]').innerText(), /답하지 않은 낱말은 가려서 넣습니다/);
        assert.equal(await direct(page), 'info');
        const v = await bodyOf(page).inputValue();
        assert.match(v, /참가자: 이O은, 정O윤, 김O준/);
        assert.doesNotMatch(v, NAMES);
        assert.match(v, /\| 학년 \| 점수 \|/, '이름 · 연락처 아닌 열까지 사라짐');
        await shot(page, `names-info-${admin.role}-${width}.png`);
        sentMasked(await send(page, log, button));
      });
    }
  }

  await scenario('AI 없이 문서의 이름 360px: [이름이 아닙니다]로 답한 낱말만 그대로 두고, 확인 요청에서 다시 묻지 않는다', async () => {
    const { page, log } = await open(360, MANAGER);
    await put(page, base);
    await toAsk(page);
    await page.locator('[data-ai-ask-item="정도윤"] [data-action="ask-no"]').click();
    await page.locator('[data-ai-ask-item="이하은"] [data-action="ask-yes"]').click();
    assert.match(await page.locator('[data-ai-ask-left]').innerText(), /답하지 않은 낱말 1개/);
    assert.equal(await direct(page), 'info');
    assert.match(await bodyOf(page).inputValue(), /참가자: 이O은, 정도윤, 김O준/);
    const rows = await send(page, log);
    assert.ok(rows.length, '이름이 아니라고 답한 낱말 때문에 막힘');
    assert.doesNotMatch(JSON.stringify(rows), /이하은|김서준|박다온|최이안|010-1234/);
  });

  await scenario('AI 없이 문서의 이름 360px: 이름 열의 체크를 풀어도(표를 그대로) 이름은 묻고 가린 꼴로, 연락처는 [전화번호]로', async () => {
    const { page, log } = await open(360, MANAGER);
    await put(page, base);
    assert.equal(await direct(page), 'people', '이름 · 연락처 열을 확인하지 않고 본문에 넣음');
    for (const box of await page.locator('[data-mf-people-col]').all()) await box.uncheck();
    await page.locator('[data-mf-people-ok]').click();
    assert.equal(await direct(page), 'ask');
    assert.equal(await page.locator('[data-ai-ask-item]').count(), 5);
    assert.equal(await page.locator('[data-action="ask-all-yes"]').count(), 1);
    await page.locator('[data-action="ask-all-yes"]').click();
    assert.equal(await page.locator('[data-ai-ask-answer="yes"]').count(), 5);
    assert.equal(await direct(page), 'info');
    const v = await bodyOf(page).inputValue();
    assert.match(v, /박O온/);
    assert.doesNotMatch(v, NAMES);
    assert.doesNotMatch(v, /연락처/, '연락처 열이 본문에 들어감');
    sentMasked(await send(page, log));
  });

  await scenario('AI 없이 문서의 이름 360px: 물음을 두고 떠났다 뒤로 와도 · 글 만들기에서 뒤로 갔다 와도 가리지 않은 이름이 남지 않는다', async () => {
    const { page, log } = await open(360, MANAGER);
    await put(page, base);
    await toAsk(page);
    const kept = () => page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    await page.goto(`${base}/admin/`);
    assert.doesNotMatch(await kept(), NAMES, '물음을 닫았는데 이름이 기기에 남음');
    await page.goBack();
    await page.locator('[data-mf-hint]').waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(), NAMES);
    // 다시 넣고 건너뛰어 글 만들기로 간 뒤 → 뒤로 → 앞으로
    await put(page, base);
    await toAsk(page);
    assert.equal(await direct(page), 'info');
    await info(page).locator('[data-field="title"]').fill('[가짜] 겨울 수학 대회 결과');
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('weiz.admin.draft')));
    await page.goto(`${base}/admin/`);
    await page.goBack();
    await page.goto(`${base}/admin/write/?from=notice`);
    await info(page).waitFor();
    assert.match(await bodyOf(page).inputValue(), /이O은/);
    assert.doesNotMatch(await kept(), NAMES);
    sentMasked(await send(page, log));
  });

  await scenario('AI 없이 문서의 이름 360px: 새로 고침 뒤 이어 써도 가린 꼴 그대로 확인 요청', async () => {
    const { page, log } = await open(360, MANAGER);
    await put(page, base);
    await toAsk(page);
    assert.equal(await direct(page), 'info');
    await info(page).locator('[data-field="title"]').fill('[가짜] 겨울 수학 대회 결과');
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('weiz.admin.draft')));
    await page.reload();
    await info(page).waitFor();
    assert.equal(await page.locator('[data-resume]').count(), 1);
    const v = await bodyOf(page).inputValue();
    assert.match(v, /이O은/);
    assert.doesNotMatch(v, NAMES);
    sentMasked(await send(page, log));
  });

  await scenario('AI 없이 문서의 이름 360px: 가리지 않은 이름을 다시 적고 임시저장 · 새로 고침 뒤에도 [확인 요청]이 막힌다', async () => {
    const { page, log } = await open(360, MANAGER);
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await info(page).locator('[data-field="title"]').fill('[가짜] 겨울 수학 대회 결과');
    await bodyOf(page).fill(RAW);
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('weiz.admin.draft')));
    await page.reload();
    await info(page).waitFor();
    assert.equal(await bodyOf(page).inputValue(), RAW);
    await sentBlocked(page, await send(page, log));
  });

  for (const [who, admin, button] of [['센터 관리자', MANAGER, '확인 요청'], ['총괄 관리자', OWNER, '공개']]) {
    await scenario(`AI 없이 문서의 이름 360px ${who}: 이름이 든 임시저장 글을 불러오면 [${button}]이 막히고 까닭 · 할 일이 보인다`, async () => {
      const { page, log } = await open(360, admin, { posts: [row(9301)] });
      await page.goto(`${base}/admin/write/?id=9301`);
      await info(page).waitFor();
      await sentBlocked(page, await send(page, log, button));
      await checkScreen(page, '이름 막힘', 360);
      await shot(page, `names-block-${admin.role}-360.png`);
    });
  }

  const STUCK = lines('결과.hwpx', '[가짜] 겨울 대회 안내', '참가자: 이솔, 정도윤, 김별', '결승에는 이솔만 올랐습니다.', '김별처럼 꾸준히 연습해 봅시다.', '가짜중정도윤 학생이 1등입니다.');
  const LEFT = /이솔|정도윤|김별/;
  for (const [how, admin, button] of [['모두 [이름입니다]로 답함', OWNER, '공개'], ['답하지 않음', MANAGER, '확인 요청']])
    await scenario(`AI 없이 문서의 이름 360px: 조사 · 다른 글자에 붙은 이름까지 가려서 [${button}] — ${how}(PR 380 재채점)`, async () => {
      const { page, log } = await open(360, admin);
      await put(page, base, 'general_notice', 'notice', STUCK);
      assert.equal(await direct(page), 'ask');
      if (admin === OWNER) for (const w of ['이솔', '정도윤', '김별']) await page.locator(`[data-ai-ask-item="${w}"] [data-action="ask-yes"]`).click();
      assert.equal(await direct(page), 'info');
      assert.doesNotMatch(await bodyOf(page).inputValue(), LEFT);
      const rows = await send(page, log, button);
      assert.ok(rows.length, '나가지 않음');
      assert.doesNotMatch(JSON.stringify(rows), LEFT, '이름이 다른 자리에 남아 나감');
    });

  await scenario('AI 없이 문서의 이름 360px: 가린 이름을 본문 · 제목에 손으로 다시 적으면 막힌다 — 임시저장하고 다시 열어도(PR 380 재채점)', async () => {
    const { page, log } = await open(360, MANAGER);
    await put(page, base, 'general_notice', 'notice', STUCK);
    assert.equal(await direct(page), 'ask');
    assert.equal(await direct(page), 'info');
    await info(page).locator('[data-field="title"]').fill('[가짜] 김별네 겨울 대회');
    await bodyOf(page).fill(`${await bodyOf(page).inputValue()}\n\n이번에도 이솔만 남았습니다.`);
    const stopped = async (rows) => {
      assert.equal(rows.length, 0, `다시 적은 이름이 나감: ${JSON.stringify(rows).slice(0, 300)}`);
      assert.deepEqual((await page.locator('[data-write-check] [data-name-hit]').evaluateAll((els) => els.map((e) => e.dataset.nameHit))).sort(), ['김별', '이솔']);
    };
    await stopped(await send(page, log));
    await page.getByRole('button', { name: '임시저장', exact: true }).click();
    await page.waitForTimeout(800);
    const kept = log.filter((l) => /post_sources/.test(l.url ?? l.path ?? l.table ?? '') && l.method !== 'GET');
    assert.ok(kept.length, '이름으로 정해진 값을 기록하지 않음');
    assert.doesNotMatch(JSON.stringify(kept), LEFT, '이름 글자를 기록에 남김');
    await page.goto(`${base}/admin/write/?id=501`);
    await info(page).waitFor();
    assert.match(await bodyOf(page).inputValue(), /이솔만 남았습니다/);
    await stopped(await send(page, log));
  });

  for (const [label, doc] of [
    ['한글', lines('명단.hwpx', '[가짜] 겨울 대회 안내', '수상자 명단', '1. 이하은', '2. 정도윤', '3. 김서준', '다음 주에 상장을 드립니다.')],
    ['워드', { name: '명단.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(docxWithPics(['[가짜] 겨울 대회 안내', '참가자', '이하은', '정도윤', '김서준'], [])) }],
  ])
    await scenario(`AI 없이 문서의 이름 360px: ${label} 문서에 한 줄에 한 명씩 적은 명단은 모두 묻고 가린다(PR 380 재채점)`, async () => {
      const { page, log } = await open(360, MANAGER);
      await put(page, base, 'general_notice', 'notice', doc);
      assert.equal(await direct(page), 'ask');
      assert.deepEqual(await page.locator('[data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['이하은', '정도윤', '김서준']);
      assert.equal(await direct(page), 'info');
      sentMasked(await send(page, log));
    });

  for (const width of [360, 1280])
    for (const [kind, label] of [['general_notice', '일반 공지'], ['newsletter', '소식지']])
      await scenario(`AI 없이 문서의 이름 ${width}px: 답하지 않아 가려진 낱말을 ${label}에서 한 번 눌러 되돌린다(PR 380 재채점)`, async () => {
        const { page, log } = await open(width, MANAGER);
        await put(page, base, kind, 'notice', lines('소식.hwpx', '3월 중순 교사 연수', '참가자: 이하은, 정도윤', '연수 자료는 이하은에게 받으세요.'));
        assert.equal(await direct(page), 'ask');
        await page.locator('[data-ai-ask-item="이하은"] [data-action="ask-yes"]').click();
        assert.equal(await direct(page), 'info');
        if (kind === 'newsletter') await page.locator('[data-nl-month]').selectOption('2027-03');
        const area = kind === 'newsletter' ? page.locator('[data-nl-memo]') : bodyOf(page);
        assert.match(await area.inputValue(), /연O 자료는 이O은에게/);
        assert.equal(await page.locator('[data-hidden-names]').count(), 1, '가려서 넣은 낱말을 되돌릴 자리가 없음');
        assert.match(await page.locator('[data-hidden-names]').innerText(), /가려서 넣은 낱말 .*되돌리세요/);
        const left = () => page.locator('[data-hidden-word]').evaluateAll((els) => els.map((e) => e.dataset.hiddenWord));
        assert.ok((await left()).includes('연수') && !(await left()).includes('이하은'), String(await left()));
        await page.locator('[data-hidden-names]').scrollIntoViewIfNeeded();
        await checkScreen(page, `되돌리기 줄 ${label}`, width);
        await shot(page, `names-undo-${kind}-${width}.png`);
        await page.locator('[data-hidden-word="연수"]').click();
        assert.match(await area.inputValue(), /교사 연수\s+참가자: 이O은, 정O윤\s+연수 자료는 이O은에게/);
        assert.ok(!(await left()).includes('연수'));
        if (kind === 'newsletter') return;
        const rows = await send(page, log);
        assert.ok(rows.length, '되돌린 낱말 때문에 막힘');
        assert.doesNotMatch(JSON.stringify(rows), /이하은|정도윤/);
      });

  await scenario('AI 켜짐 · 문서의 이름 360px: [자료 읽기]도 [직접 쓰기]도 같은 열 확인 · 이름 물음을 거친다', async () => {
    const { page, log } = await open(360, MANAGER, { on: true });
    await put(page, base);
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-people-ok]').waitFor({ timeout: 5000 }).catch(() => {});
    assert.equal(await page.locator('[data-mf-people-ok]').count(), 1, '이름 · 연락처 열을 확인하지 않고 보냄');
    await page.locator('[data-mf-people-ok]').click();
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-ai-ask="input"], [data-mf-before]').first().waitFor();
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    await page.locator('[data-ai-ask="input"]').waitFor();
    assert.equal(await page.locator('[data-ai-ask-item]').count(), 3);
    assert.equal(log.filter((l) => l.method === 'FN' && l.body && 'source' in l.body).length, 0, '답하기 전에 AI 로 보냄');
    await direct(page);
    if (!(await info(page).count())) await direct(page);
    const v = await bodyOf(page).inputValue();
    assert.match(v, /이O은, 정O윤, 김O준/);
    sentMasked(await send(page, log));
  });

  await scenario('AI 없이 사진 360px: 가리기 화면을 그만두면 사진이 후보로 돌아오고 알린다 — 다시 골라 가리기를 열 수 있다', async () => {
    const page = await newPage(360);
    await fakeFaces(page);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], post_sources: [], ai_limits: OFF }, functions: { 'ai-extract': extractFn(true) }, keepInserts: true });
    await page.goto(`${base}/admin/make-from/?from=story`);
    await page.locator('[data-ai-off]').first().waitFor();
    await page.locator('[data-mf-hint]').selectOption('class_look');
    await page.locator('[data-mf-photo]').first().setInputFiles([await markedPerson()]);
    await page.locator('[data-mf-chosen]').first().waitFor();
    await page.locator('[data-mf-direct]').click();
    await info(page).waitFor();
    for (let i = 0; i < 2; i += 1) {
      await page.locator('[data-doc-pic="0"]').check();
      await page.locator('[data-doc-pics-use]').click();
      await waitMask(page);
      await page.locator('[data-mask-close]').click();
      const sure = page.locator('[data-mask-ask]:not([hidden]) [data-mask-ask-yes]');
      if (await sure.isVisible().catch(() => false)) await sure.click();
      await page.waitForFunction(() => !document.querySelector('[data-mask-dialog]'));
      await page.waitForTimeout(300);
      assert.equal(await page.locator('[data-doc-pic]').count(), 1, '그만둔 사진이 말없이 사라짐');
      assert.match(await page.locator('[data-doc-pics-note]').innerText(), /사진 1장은 올리지 않고 사진 후보에 되돌려/);
      assert.equal(log.files.size, 0, '가리지 않은 사진이 올라감');
    }
    await checkScreen(page, '되돌아온 사진 후보', 360);
    await shot(page, 'names-photo-back-360.png');
  });
}
