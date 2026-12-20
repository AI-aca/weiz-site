/**
 * 설명회·간담회 대상 학년 · 재원생 대상(묶음 ET supabase/events-target.sql) — PR #250 재채점(2차) 막음 #1 · #2 · #3 시험. 실제 DB 에 쓰지 않는다(mock.mjs).
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(묶음 'event-target'). 이 걸음만: EDITOR_ONLY="대상 칸"
 *
 *   #1 두 칸이 없는 DB(eventTarget:false) · 칸 확인 읽기 실패('fail') · 11초 넘김('hold'): 새 일정 · 공개된 일정 고치기 · 설명회 짝 글 · 확인 대기 ·
 *      고쳐서 공개 · 미리보기 · 목록 어디에서도 두 입력이 잠기고 값이 있는 것처럼 보이지 않는다. 잠긴 이유는 쉬운 말 한 줄(개발 용어 없음).
 *   #2 잠긴 칸에 [칸 채우기]가 값을 넣지 않는다(대상 글은 학년째 덧붙이는 말 칸에) · [고쳐서 공개](?from=review)에서 저장 안 됨 알림이 사라지지 않는다.
 *   #3 메모에 "재원생"이 든 긍정 · 부정 · 섞인 글 모두 체크는 켜지지 않고 체크 옆 알림만(잠긴 동안은 알림도 없음).
 *   두 칸이 있으면: 고른 학년 · 재원생 대상이 끝까지 저장되고 다시 열면 그대로 보인다(목록 배지 포함).
 * 캡처: reports/event-target/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { EV, NP } from './event.e2e.mjs';
import { request } from './write.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'event-target');
const LOCKED = '대상 학년 · 재원생 대상은 아직 준비 중이라 지금은 고를 수 없습니다. 대상은 "대상 덧붙이는 말" 칸에 적어 주세요.';
const LOST = '대상 학년 · 재원생 대상은 아직 준비 중이라 저장되지 않았습니다. 대상은 "대상 덧붙이는 말" 칸에 적어 주세요.';
const HINT_MEMO = '메모에 "재원생"이 있습니다. 재원생만 대상이면 체크해 주세요.';
/** 화면에 쓰면 안 되는 개발 용어(고칠 것 #1) */
const DEV_WORDS = /운영 DB|DB 적용|칸이 아직 적용|target_grades|enrolled_only|events-target|\.sql/;
const NEW_EVENT = '/admin/write/?from=events&template=event_notice';

const rpcs = (log, fn) => log.filter((l) => l.method === 'POST' && l.table === fn);
const gradeBtns = (page) => page.locator('[data-target-grades-pick] [data-grade-btn]');
const enrolled = (page) => page.locator('[data-field="ev_enrolled_only"]');
const lockNote = (page) => page.locator('[data-ev-target-db-missing]');
const hint = (page) => page.locator('[data-ev-enrolled-hint]');
const next = (page) => page.locator('[data-post-actions] [data-action="next"]').click();

/** 두 입력이 모두 잠겼고 눌린 학년 · 켜진 체크가 하나도 없다 */
async function assertLocked(page, label) {
  assert.equal(await lockNote(page).getAttribute('data-ev-target-db-missing'), 'missing', `${label}: 잠긴 이유 줄이 없습니다`);
  const note = await lockNote(page).textContent();
  assert.equal(note, LOCKED, label);
  assert.doesNotMatch(note, DEV_WORDS, `${label}: 개발 용어`);
  const btns = await gradeBtns(page).evaluateAll((els) => els.map((b) => ({ d: b.disabled, p: b.getAttribute('aria-pressed') })));
  assert.equal(btns.length, 12, label);
  assert.ok(btns.every((b) => b.d), `${label}: 열린 학년 단추가 있습니다`);
  assert.ok(btns.every((b) => b.p === 'false'), `${label}: 눌린 학년이 보입니다`);
  assert.equal(await page.locator('[data-target-grades-value]').isVisible(), false, `${label}: 고른 학년 글자가 보입니다`);
  assert.equal(await enrolled(page).isDisabled(), true, `${label}: 재원생 대상 체크가 열려 있습니다`);
  assert.equal(await enrolled(page).isChecked(), false, `${label}: 재원생 대상이 켜져 보입니다`);
  assert.equal(await hint(page).isVisible(), false, `${label}: 잠긴 칸에 재원생 알림이 보입니다`);
}

async function memoFill(page, memo) {
  await page.locator('[data-field="fill_memo"]').fill(memo);
  await page.locator('[data-memo-fill-run]').click();
  await page.locator('[data-memo-result]').waitFor();
}

/** 미리보기 걸음: 바깥 일정 요약 · iframe 방문자 상자 어디에도 재원생 안내 · 대상 학년이 없다 */
async function assertPreviewClean(page, label) {
  await page.locator('[data-write-step="preview"]').waitFor();
  const outer = await page.locator('[data-ev-summary]').textContent();
  assert.doesNotMatch(outer, /재원생/, `${label}: 바깥 요약에 재원생`);
  const box = page.frameLocator('iframe[data-preview-frame]').locator('[data-ev="box"]');
  await box.waitFor({ timeout: 15_000 });
  const inner = await page.frameLocator('iframe[data-preview-frame]').locator('body').textContent();
  assert.doesNotMatch(inner, /재원생 중심/, `${label}: 미리보기에 재원생 안내`);
}

async function shot(page, name) {
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static'));
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

export async function eventTargetScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1280]) {
    await scenario(`대상 칸 없음 ${width}px 새 일정: 처음부터 잠금 · 메모 채우기가 두 칸을 건드리지 않음 · 미리보기 · 공개에 값 없음`, async () => {
      const page = await newPage(width);
      const t = { posts: [], events: [] };
      const log = await mock(page, ref, { admin: OWNER, tables: t, eventTarget: false });
      await page.goto(`${base}${NEW_EVENT}`);
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(log.probes, 1, '칸 확인을 하지 않았습니다');
      await assertLocked(page, '새 일정 처음');
      await checkScreen(page, `대상 칸 없음 새 일정 ${width}`, width);
      await shot(page, `locked-new-${width}.png`);
      // 잠긴 칸을 눌러도 바뀌지 않는다
      // 그 칸에 바로 누름을 보낸다(force 클릭은 화면 좌표를 눌러, 칸이 아래 고정 줄 뒤에 오면 [이전]을 누른다 — 정원 칸이 [더 넣기] 밖으로 나와 1280 에서 그렇게 됨)
      await gradeBtns(page).first().evaluate((el) => el.click());
      await enrolled(page).evaluate((el) => el.click());
      await assertLocked(page, '잠긴 칸 누름');
      // #2: 메모 채우기 — 학년 · 재원생 대상은 그대로, 대상 글은 학년째 덧붙이는 말 칸에, 알림 없음
      await memoFill(page, '2027년 2월 10일 14시 세미나실 재원생 전용 초5~중1 학부모');
      await assertLocked(page, '잠긴 채 메모 채우기');
      assert.match(await page.locator('[data-field="ev_target"]').inputValue(), /초5~중1/);
      await page.locator('[data-field="title"]').fill('[가짜] 칸 없는 DB 새 설명회');
      // 원장 결정 2026-12-21: 총괄 관리자의 새 글은 센터를 기본값 없이 고른다(통합도 보기)
      await page.locator('[data-write-step="info"] [data-field="center_id"]').selectOption({ label: '통합 (5개 센터 공통)' });
      await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('가짜 시험 안내 문장입니다.');
      await next(page);
      await assertPreviewClean(page, '새 일정 미리보기');
      await shot(page, `locked-new-preview-${width}.png`);
      await next(page);
      await page.locator('[data-write-step="request"]').waitFor();
      await request(page, '공개');
      const c = rpcs(log, 'event_notice_create');
      assert.equal(c.length, 1);
      assert.deepEqual([c[0].body.p_event.target_grades, c[0].body.p_event.enrolled_only], [[], false], '잠긴 값이 저장 요청에 실렸습니다');
      assert.match(c[0].body.p_event.target, /초5~중1/, '메모의 학년이 덧붙이는 말로 옮겨지지 않았습니다');
      // 보낸 값이 없으니 "저장되지 않았습니다" 알림도 없다
      assert.equal(await page.getByText(LOST).count(), 0);
      assert.doesNotMatch(await page.locator('body').textContent(), DEV_WORDS);
    });
  }

  await scenario('대상 칸 없음: 공개된 일정 고치기 · 설명회 짝 글 · 확인 대기 · 고쳐서 공개 · 목록 — 잠금, 값 없음, 개발 용어 없음', async () => {
    const page = await newPage(360);
    // 공개된 일정(원장님 고치기, 확인 대기에서 옴)
    let t = { posts: [NP({ status: 'published', published_at: '2026-12-04T00:00:00Z' })], events: [EV({ status: 'published', is_visible: true, published_at: '2026-12-04T00:00:00Z' })] };
    await mock(page, ref, { admin: OWNER, tables: t, eventTarget: false });
    await page.goto(`${base}/admin/write/?id=801&from=review`);
    await page.locator('[data-write-step="info"]').waitFor();
    await assertLocked(page, '공개된 일정 고치기');
    await memoFill(page, '2027년 5월 15일 14시 세미나실 재원생 전용 초5~중1 학부모');
    await assertLocked(page, '공개된 일정 메모 채우기');
    await next(page);
    await assertPreviewClean(page, '공개된 일정 미리보기');
    await page.close();

    // 설명회 짝 글(운영실, 설명회 화면에서 연 임시저장 짝)
    const p2 = await newPage(360);
    t = { posts: [NP()], events: [EV()] };
    const log = await mock(p2, ref, { admin: MANAGER, tables: t, eventTarget: false });
    await p2.goto(`${base}/admin/write/?id=801&from=events`);
    await p2.locator('[data-write-step="info"]').waitFor();
    await assertLocked(p2, '설명회 짝 글');
    await p2.locator('[data-post-actions] [data-action="draft"]').click();
    await p2.getByText('임시저장했습니다', { exact: false }).first().waitFor();
    const u = rpcs(log, 'event_notice_update');
    assert.equal(u.length, 1);
    assert.deepEqual([u[0].body.p_event.target_grades, u[0].body.p_event.enrolled_only], [[], false]);
    assert.equal(await p2.getByText(LOST).count(), 0, '보내지 않은 값으로 저장 안 됨 알림이 떴습니다');
    await p2.close();

    // 확인 대기 · 목록: 두 칸이 없는 줄은 "재원생 대상" 줄 · 배지 없음
    const p3 = await newPage(360);
    t = { posts: [NP({ status: 'pending', requested_at: '2026-12-04T00:00:00Z' })], events: [EV({ status: 'pending', requested_at: '2026-12-04T00:00:00Z' })] };
    await mock(p3, ref, { admin: OWNER, tables: t, eventTarget: false, filterState: true });
    await p3.goto(`${base}/admin/review/#post-801`);
    await p3.locator('[data-review-event]').waitFor();
    assert.doesNotMatch(await p3.locator('[data-review-event]').textContent(), /재원생/, '확인 대기에 재원생 대상 줄이 보입니다');
    await p3.goto(`${base}/admin/events/`);
    await p3.locator('.adm-card').first().waitFor();
    assert.doesNotMatch(await p3.locator('.adm-card').first().textContent(), /재원생/, '목록에 재원생 배지가 보입니다');
    assert.doesNotMatch(await p3.locator('body').textContent(), DEV_WORDS);
    await p3.close();
  });

  await scenario('대상 칸 확인 읽기 실패 · 11초 넘김: "있다"고 치지 않고 잠금(늦게 온 답도 버림)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: OWNER, tables: { posts: [], events: [] }, eventTarget: 'fail' });
    await page.goto(`${base}${NEW_EVENT}`);
    await page.locator('[data-write-step="info"]').waitFor();
    await assertLocked(page, '읽기 실패');
    await page.close();

    const p2 = await newPage(360);
    await p2.clock.install();
    const log = await mock(p2, ref, { admin: OWNER, tables: { posts: [], events: [] }, eventTarget: 'hold' });
    await p2.goto(`${base}${NEW_EVENT}`);
    for (let i = 0; i < 100 && log.probes === 0; i++) await p2.waitForTimeout(50);
    assert.equal(log.probes, 1, '칸 확인 요청이 없습니다');
    await p2.locator('p.adm-count[role="status"]', { hasText: '불러오는 중…' }).waitFor();
    assert.equal(await p2.locator('[data-write-step="info"]').count(), 0, '칸 확인 전에 설명회 칸을 그렸습니다');
    await p2.clock.runFor(10_000);
    assert.equal(await p2.locator('[data-write-step="info"]').count(), 0, '11초 전에 그렸습니다');
    await p2.clock.runFor(1_100);
    await p2.locator('[data-write-step="info"]').waitFor();
    await assertLocked(p2, '11초 넘김');
    log.releaseProbe();
    await p2.waitForTimeout(300);
    await assertLocked(p2, '늦게 온 답 뒤');
    await p2.close();

    // 틀 고르기부터 연 새 글: 설명회 틀을 누르면 확인이 끝난 뒤 연다(그 전에 열린 칸이 보이지 않음)
    const p3 = await newPage(360);
    await p3.clock.install();
    const log3 = await mock(p3, ref, { admin: MANAGER, tables: { posts: [], events: [] }, eventTarget: 'hold' });
    await p3.goto(`${base}/admin/write/?from=notice`);
    await p3.locator('[data-template="event_notice"]').click();
    assert.equal(await p3.locator('[data-write-step="info"]').count(), 0, '칸 확인 전에 설명회 칸을 그렸습니다');
    await p3.clock.runFor(11_100);
    await p3.locator('[data-write-step="info"]').waitFor();
    await assertLocked(p3, '틀 고르기 · 11초 넘김');
    log3.releaseProbe();
    await p3.close();
  });

  for (const width of [360, 1280]) {
    await scenario(`대상 칸 ${width}px 재원생 알림: 긍정 · 부정 · 섞인 메모 모두 체크는 꺼진 채 알림만, 직접 켜면 알림이 사라짐`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
      await page.goto(`${base}${NEW_EVENT}`);
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await lockNote(page).count(), 0, '칸이 있는데 잠겼습니다');
      assert.equal(await hint(page).isVisible(), false);
      for (const memo of [
        '2027년 2월 10일 14시 세미나실 재원생 전용 초5~중1 학부모',
        '2027년 3월 10일 14시 세미나실 재원생 대상이 아닙니다 초5~중1 학부모',
        '2027년 3월 10일 14시 세미나실 재원생 학부모 및 일반 학부모 초5~중1',
        '2027년 3월 10일 14시 세미나실 재원생 · 타원생 모두 초5~중1 학부모',
      ]) {
        await memoFill(page, memo);
        assert.equal(await enrolled(page).isChecked(), false, `체크가 켜졌습니다: ${memo}`);
        assert.equal(await hint(page).isVisible(), true, `알림이 없습니다: ${memo}`);
        assert.equal(await hint(page).textContent(), HINT_MEMO);
        assert.equal(await enrolled(page).getAttribute('aria-describedby'), await hint(page).getAttribute('id'));
      }
      await shot(page, `hint-${width}.png`);
      // "재원생"이 없는 메모: 알림 없음
      await memoFill(page, '2027년 3월 10일 14시 세미나실 초5~중1 학부모');
      assert.equal(await hint(page).isVisible(), false, '재원생이 없는데 알림');
      await memoFill(page, '2027년 3월 10일 14시 세미나실 재원생 대상이 아닙니다 초5~중1 학부모');
      await enrolled(page).check();
      assert.equal(await hint(page).isVisible(), false, '직접 켠 뒤에도 알림이 남았습니다');
    });
  }

  await scenario('대상 칸 있음: 새 일정에서 고른 학년 · 재원생 대상이 공개까지 저장되고 다시 열면 그대로 · 목록 배지', async () => {
    const page = await newPage(360);
    const t = { posts: [], events: [] };
    const log = await mock(page, ref, { admin: OWNER, tables: t, keepInserts: true });
    await page.goto(`${base}${NEW_EVENT}`);
    await page.locator('[data-write-step="info"]').waitFor();
    for (const g of ['초5', '초6', '중1']) await page.locator(`[data-target-grades-pick] [data-grade-btn="${g}"]`).click();
    await enrolled(page).check();
    await page.locator('[data-field="title"]').fill('[가짜] 재원생 설명회');
    await page.locator('[data-field="ev_at"]').fill('2099-03-02T14:30');
    await page.locator('[data-field="ev_target"]').fill('학부모');
    // 원장 결정 2026-12-21: 총괄 관리자의 새 글은 센터를 기본값 없이 고른다(통합도 보기)
    await page.locator('[data-write-step="info"] [data-field="center_id"]').selectOption({ label: '통합 (5개 센터 공통)' });
    await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('가짜 시험 안내 문장입니다.');
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.match(await page.locator('[data-ev-summary]').textContent(), /재원생 중심의 설명회입니다/);
    await next(page);
    await request(page, '공개');
    const c = rpcs(log, 'event_notice_create')[0].body;
    assert.deepEqual([c.p_event.target_grades, c.p_event.enrolled_only], [['초5', '초6', '중1'], true]);
    assert.deepEqual([t.events[0].target_grades, t.events[0].enrolled_only], [['초5', '초6', '중1'], true]);
    assert.equal(await page.getByText(LOST).count(), 0);
    // 다시 열기
    await page.goto(`${base}/admin/write/?id=${t.posts[0].id}&from=events`);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await lockNote(page).count(), 0);
    assert.deepEqual(
      await gradeBtns(page).evaluateAll((els) => els.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.gradeBtn)),
      ['초5', '초6', '중1'],
    );
    assert.equal(await enrolled(page).isChecked(), true);
    await page.goto(`${base}/admin/events/`);
    await page.locator('.adm-card').first().waitFor();
    assert.match(await page.locator('.adm-card').first().textContent(), /재원생 대상/);
  });

  await scenario('대상 칸이 저장 중에 사라진 DB: [고쳐서 공개](?from=review)가 알림을 삼키지 않고 이 화면에 남긴다', async () => {
    const page = await newPage(360);
    const t = {
      posts: [NP({ status: 'pending', requested_at: '2026-12-04T00:00:00Z' })],
      events: [EV({ status: 'pending', requested_at: '2026-12-04T00:00:00Z', target_grades: [], enrolled_only: false })],
    };
    const log = await mock(page, ref, { admin: OWNER, tables: t, eventTarget: 'lost' });
    await page.goto(`${base}/admin/write/?id=801&from=review`);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await lockNote(page).count(), 0);
    await page.locator('[data-target-grades-pick] [data-grade-btn="중1"]').click();
    await enrolled(page).check();
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    await next(page);
    await page.locator('[data-write-step="request"]').waitFor();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    await page.locator('[data-post-actions] [data-action="fix-publish"]').click();
    await page.locator('[data-post-error]:not([hidden])', { hasText: LOST }).waitFor();
    assert.match(page.url(), /\/admin\/write\//, '알림을 두고 확인 대기로 옮겨 갔습니다');
    assert.equal(rpcs(log, 'event_notice_update').length, 1);
    assert.equal(t.posts[0].status, 'published');
  });
}
