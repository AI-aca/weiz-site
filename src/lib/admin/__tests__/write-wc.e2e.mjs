/**
 * 입력 쉽게 W-C 가짜 응답 시험(write.e2e.mjs 가 이어서 부른다 — editor.e2e.mjs 한 번에 함께 돈다).
 * 계획서 Rw7Kp3Nx9Bq2Lt5 1-3 A1 · A5 · A6 · A7, 1-4(메모 → 칸 채우기 · 노란 칸), 1-7(안내 문구 · 되돌리기), 1-11 M1 · M4 · M5 · M7.
 *
 * - 틀 고르기: 자주 쓰는 4개가 위, 지금 쓰지 않는 틀은 접힘, 틀을 누르면 바로 주요 정보(누름 1번)
 * - 학급개설안내: 빈 메모 막기 → 메모(M1 + 전화번호) → 개인정보 경고 · 칸 채우기 · 노란 칸 3곳 · 출처 · 다음 막기 → [맞음] → 다음 걸음
 *   · [채우기 되돌리기] · 손으로 넣은 칸은 덮어쓰지 않음 + [메모 값 쓰기] · 기기 보관본에 메모 글자 없음 · 새로 고침 뒤에도 노란 칸이 막음
 * - 설명회 · 간담회: [더 넣기] 접힘 → 메모로 일시 · 장소 · 대상 · 정원 채움(정원 칸이 든 접기는 펼쳐짐) · 일시 노란 칸
 * - 지난 글에서 반 가져오기: 같은 센터 글만 묻고, 개강일은 비운다
 * - 본문 도움말: 한 줄 + [자세히] 접기
 * 360 · 1280 두 폭, 화면 검사(axe · 가로 스크롤 · 44px · 16px). 캡처: reports/write/wc/(WC_SHOT_DIR 로 바꿀 수 있음)
 * 기준 날짜: 브라우저 시계를 2026-12-09(한국 낮)으로 고정한다(연도 없는 "3월 2일" → 2027-03-02 짐작이 흔들리지 않게).
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, ROOT, checkScreen, mock } from './mock.mjs';
import { AI_TEXT } from '../ai-write.ts';

const OUT = process.env.WC_SHOT_DIR ? path.resolve(process.env.WC_SHOT_DIR) : path.join(ROOT, 'reports', 'write', 'wc');
const NOW = new Date('2026-12-09T03:00:00Z');
const M1 = '3월 2일 개강 중1 심화수학 화목 5시~7시';
const PHONE = '010-1234-5678';
const HELP = '핵심 정보를 적거나 붙여 넣으세요. 대충 써도 됩니다. 학생 이름 · 전화번호는 적지 마세요.';

async function shotWc(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

const row1 = (page) => page.locator('[data-class-row="1"]');
const guessCount = (page) => page.locator('[data-memo-mark="guess"]').count();
// 칸 글 하나뿐이면 상자는 숨기고 칸 아래 글만(PR #149 후속) — 보이는 상자 또는 첫 칸 글
const errorNow = (page) => page.locator('[data-post-error]:not([hidden]), [data-field-error]').first().textContent();
/** [더 넣기] 왼쪽 글자가 한 줄인지(줄마다 글자 상자 하나 — 채점 103 작음 1) */
const moreLabelLines = (page, key) =>
  page.locator(`[data-more="${key}"] > summary > .adm-more-fold__t`).evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
  });
const resultNow = (page) => page.locator('[data-memo-result="ok"]').textContent();
const draftText = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).map((k) => localStorage.getItem(k)).join('\n'));

export async function writeWcScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1280]) {
    await scenario(`W-C ${width}px 틀 고르기: 자주 쓰는 4개 위 · 안 쓰는 틀 접힘 · 누르면 바로 주요 정보`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-write-step="pick"]').waitFor();
      assert.deepEqual(await page.locator('[data-tpl-group="frequent"] [data-template]').evaluateAll((els) => els.map((e) => e.dataset.template)), ['class_open', 'event_notice', 'newsletter', 'general_notice']);
      assert.equal(await page.locator('[data-tpl-group="closed"]').evaluate((d) => d.tagName === 'DETAILS' && !d.open), true, '안 쓰는 틀이 접혀 있지 않습니다');
      assert.equal(await page.locator('[data-post-actions] [data-action="next"]').count(), 0, '틀 고르기에 [다음]이 있습니다');
      await checkScreen(page, `W-C 틀 고르기 ${width}`, width);
      await shotWc(page, `1-pick-${width}.png`);
      await page.locator('[data-template="general_notice"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      // 본문 도움말(A7): 한 줄 + [자세히]. 일반 공지는 AI 로 만들 수 있어 앞에 한 줄(원장님 요구 2026-12-16)
      const help = await page.locator('[data-write-step] [data-field="body"]').evaluate((el) => document.getElementById(`${el.id}-help`)?.textContent);
      assert.equal(help, '비워 두면 다음 걸음에서 AI 로 만들 수 있습니다. 소제목 · 굵게 · 목록은 위 단추로 넣습니다.');
      const more = page.locator('[data-write-step] [data-body-help-more]');
      assert.equal(await more.evaluate((d) => d.open), false);
      await more.locator('summary').click();
      assert.match(await more.textContent(), /## 소제목/);
      // 메모 칸은 학급개설안내 · 설명회만
      assert.equal(await page.locator('[data-memo-fill]').count(), 0, '일반 공지에 메모 채우기 칸');
      await checkScreen(page, `W-C 본문 도움말 ${width}`, width);
    });

    await scenario(`W-C ${width}px 학급개설안내 메모 → 칸 채우기 · 노란 칸 · [맞음] · 되돌리기 · 손 값 지킴 · 보관본`, async () => {
      const page = await newPage(width);
      await page.clock.setFixedTime(NOW);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="class_open"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      const box = page.locator('[data-memo-fill]');
      // 메모 칸이 주요 정보 맨 위(상태 줄 바로 뒤)
      assert.equal(await page.locator('[data-write-step="info"] > *').nth(1).getAttribute('data-memo-fill'), '');
      assert.ok((await box.textContent()).includes(HELP), '메모 칸 안내 문구');
      // 본문 · 사진은 접힘(A5)
      assert.equal(await page.locator('[data-more="class_open"]').evaluate((d) => d.open), false);
      assert.equal(await moreLabelLines(page, 'class_open'), 1, '[더 넣기] 글자가 두 줄로 꺾입니다');

      // M5 빈 메모: 막고 쉬운 안내
      await box.getByRole('button', { name: '칸 채우기' }).click();
      assert.equal(await page.locator('[data-memo-result="error"]').textContent(), '메모가 비어 있습니다. 반 정보나 일정을 적어 주세요.');
      assert.equal(await page.locator('[data-memo-undo]').count(), 0);
      await page.locator('[data-field="fill_memo"]').fill('안녕하세요');
      await box.getByRole('button', { name: '칸 채우기' }).click();
      assert.match(await page.locator('[data-memo-result="error"]').textContent(), /찾지 못했습니다/);

      // M1 + 전화번호(M7): 개인정보 경고, 칸에는 넣지 않음
      await page.locator('[data-field="fill_memo"]').fill(`${M1} 문의 ${PHONE}`);
      await page.locator('[data-memo-personal]:not([hidden])').waitFor();
      assert.match(await page.locator('[data-memo-personal]').textContent(), /1곳/);
      await box.getByRole('button', { name: '칸 채우기' }).click();
      await page.locator('[data-memo-result="ok"]').waitFor();
      assert.equal(await resultNow(page), '칸 7개를 채웠습니다. 노란 칸 3곳을 확인해 주세요. 맞으면 [맞음]을 눌러 주세요.');
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-memo-result')), true, '결과 줄로 초점');
      const r = row1(page);
      assert.equal(await r.locator('[data-class-field="name"]').inputValue(), '중1 심화수학');
      assert.equal(await r.locator('[data-class-field="subject"]').inputValue(), '수학');
      assert.equal(await r.locator('[data-grade-btn="중1"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await r.locator('[data-class-day="화"]').isChecked(), true);
      assert.equal(await r.locator('[data-class-day="목"]').isChecked(), true);
      assert.equal(await r.locator('[data-class-field="start_date"]').inputValue(), '2027-03-02');
      assert.equal(await r.locator('[data-class-more-body]').isVisible(), true, '노란 칸이 든 [더 넣기]가 접혀 있습니다');
      assert.equal(await guessCount(page), 3);
      assert.deepEqual(await page.locator('[data-memo-mark="guess"]').evaluateAll((els) => els.map((e) => e.dataset.memoKey).sort()), ['0.end_time', '0.start_date', '0.start_time']);
      assert.match(await page.locator('[data-memo-key="0.start_date"]').textContent(), /연도 짐작/);
      assert.match(await page.locator('[data-memo-key="0.start_time"]').textContent(), /오후로 읽음/);
      assert.equal(await page.locator('[data-memo-key="0.days"]').textContent(), '메모: "화목"');
      assert.ok(!(await page.locator('[data-class-panel]').textContent()).includes(PHONE), '전화번호가 칸에 들어갔습니다');
      await checkScreen(page, `W-C 학급 채운 뒤 ${width}`, width);
      await shotWc(page, `2-class-filled-${width}.png`);

      // 노란 칸이 남으면 다음 걸음으로 가지 않는다 → 첫 노란 칸 [맞음]으로 초점
      await page.getByRole('button', { name: '다음', exact: true }).click();
      assert.equal(await errorNow(page), '노란 칸 3곳을 아직 확인하지 않았습니다. 맞으면 [맞음]을, 아니면 [고치기]를 누르세요.');
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-memo-ok')), true, '[맞음]으로 초점이 가지 않았습니다');
      assert.equal(await page.locator('[data-write-step="info"]').count(), 1);
      // 기기 보관본: 남은 노란 칸(칸 이름 · 값 · 짐작)만, 메모 글자 · 원문 조각 · 전화번호 없음
      await page.locator('[data-autosave]', { hasText: '이 기기에 자동 보관' }).first().waitFor();
      const kept = await draftText(page);
      assert.ok(!kept.includes(PHONE) && !kept.includes('5시~7시') && !kept.includes('3월 2일'), '보관본에 메모 글자가 있습니다');
      assert.match(kept, /"fill":\[/);

      // [고치기]: 그 칸으로 초점 — 값을 바꾸면 노란 칸이 사라진다
      await page.locator('[data-memo-fix="0.start_date"]').click();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-class-field')), 'start_date');
      // [맞음] 두 번 + 날짜 하나는 그대로 [맞음]
      await page.locator('[data-memo-ok="0.start_time"]').click();
      assert.equal(await guessCount(page), 2);
      // 결과 줄도 남은 노란 칸 수를 따라간다(채점 103 작음 2)
      assert.equal(await resultNow(page), '칸 7개를 채웠습니다. 노란 칸 2곳을 확인해 주세요. 맞으면 [맞음]을 눌러 주세요.');
      await page.locator('[data-memo-ok="0.end_time"]').click();
      await page.locator('[data-memo-ok="0.start_date"]').click();
      assert.equal(await guessCount(page), 0);
      assert.equal(await page.locator('[data-memo-key="0.start_time"]').textContent(), '메모: "5시~7시"', '확인한 칸에는 출처만');
      assert.equal(await resultNow(page), '칸 7개를 채웠습니다. 노란 칸을 모두 확인했습니다.');
      await checkScreen(page, `W-C 학급 [맞음] 뒤 ${width}`, width);
      await shotWc(page, `3-class-confirmed-${width}.png`);

      // 반 순서가 바뀌면 표시가 그 반을 따라간다(채점 103 작음 4) — 옆 반(같은 값)에 "메모: …"가 붙지 않는다
      await page.locator('[data-class-add]').click();
      await row1(page).locator('[data-class-down]').click();
      assert.equal(await page.locator('[data-class-row="1"] [data-memo-mark]').count(), 0, '새 반에 표시가 남았습니다');
      assert.equal(await page.locator('[data-class-row="2"] [data-memo-key="1.start_time"]').textContent(), '메모: "5시~7시"', '옮긴 반을 표시가 따라가지 않았습니다');
      await page.locator('[data-class-row="2"] [data-class-up]').click();
      await page.locator('[data-class-row="2"] [data-class-drop]').click();
      assert.equal(await page.locator('[data-class-row="1"] [data-memo-key="0.start_time"]').count(), 1);
      // 확인한 반을 복사: 복사본은 가져간 값의 표시를 확인한 채로 가져간다(노란 칸 없음), 비운 개강일은 표시 없음
      await row1(page).locator('[data-class-copy]').click();
      assert.equal(await page.locator('[data-class-row="2"] [data-memo-mark="guess"]').count(), 0, '확인한 칸이 복사본에서 다시 노란 칸');
      assert.equal(await page.locator('[data-class-row="2"] [data-memo-key="1.start_time"]').textContent(), '메모: "5시~7시"');
      assert.equal(await page.locator('[data-class-row="2"] [data-memo-key="1.start_date"]').count(), 0, '비운 개강일에 표시');
      await row1(page).locator('[data-class-drop]').click();
      assert.equal(await page.locator('[data-class-row]').count(), 1);
      assert.equal(await row1(page).locator('[data-class-field="name"]').inputValue(), '중1 심화수학');
      assert.equal(await guessCount(page), 0);
      assert.equal(await row1(page).locator('[data-memo-key="0.start_date"]').count(), 0, '뺀 반의 개강일 표시가 복사본에 붙었습니다');

      // [채우기 되돌리기]: 채우기 직전(빈 반)으로 한 번에
      await page.locator('[data-memo-undo]').click();
      assert.equal(await page.locator('[data-memo-result="ok"]').textContent(), '채우기 전 값으로 되돌렸습니다.');
      assert.equal(await row1(page).locator('[data-class-field="name"]').inputValue(), '');
      assert.equal(await page.locator('[data-memo-mark]').count(), 0);
      assert.equal(await page.locator('[data-memo-undo]').count(), 0);
      assert.equal(await page.locator('[data-field="fill_memo"]').inputValue(), `${M1} 문의 ${PHONE}`, '메모 글자는 남는다');
      await shotWc(page, `3b-class-undone-${width}.png`);

      // 손으로 넣은 칸은 덮어쓰지 않는다 → "메모 값과 다릅니다 [메모 값 쓰기]"
      await row1(page).locator('[data-class-field="name"]').fill('[가짜] 손으로 넣은 반');
      await box.getByRole('button', { name: '칸 채우기' }).click();
      await page.locator('[data-memo-result="ok"]').waitFor();
      assert.equal(await row1(page).locator('[data-class-field="name"]').inputValue(), '[가짜] 손으로 넣은 반');
      const differs = page.locator('[data-memo-key="0.name"][data-memo-mark="differs"]');
      assert.match(await differs.textContent(), /메모 값과 다릅니다/);
      await differs.getByRole('button', { name: /메모 값 쓰기/ }).click();
      assert.equal(await row1(page).locator('[data-class-field="name"]').inputValue(), '중1 심화수학');
      assert.equal(await page.locator('[data-memo-key="0.name"]').getAttribute('data-memo-mark'), 'filled');

      // 새로 고침: 남은 노란 칸은 보관본에서 되살아나 다음을 막는다(원문 조각 없이)
      await page.locator('[data-autosave]', { hasText: '이 기기에 자동 보관' }).first().waitFor();
      await page.waitForTimeout(700);
      await page.reload();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await guessCount(page), 3);
      assert.equal(await page.locator('[data-field="fill_memo"]').inputValue(), '', '메모는 새로 고침 뒤 남지 않는다');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      assert.match(await errorNow(page), /노란 칸 3곳/);
      // 확인 안 한 노란 칸이 있는 반을 복사 → 원래 반 빼기: 복사본의 짐작 값(시작 · 끝 시간)은 노란 칸 그대로라 [다음]이 막힌다
      // (재채점 103 작음 — 짐작 값이 확인 없이 넘어가는 길이 없어야 한다). 개강일은 복사 때 비우므로 표시 없음.
      await row1(page).locator('[data-class-copy]').click();
      assert.deepEqual(await page.locator('[data-class-row="2"] [data-memo-mark="guess"]').evaluateAll((els) => els.map((e) => e.dataset.memoKey).sort()), ['1.end_time', '1.start_time']);
      await row1(page).locator('[data-class-drop]').click();
      assert.equal(await page.locator('[data-class-row]').count(), 1);
      assert.equal(await guessCount(page), 2, '복사본에 노란 칸이 없습니다');
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 메모 채우기 시험');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      assert.match(await errorNow(page), /노란 칸 2곳/);
      assert.equal(await page.locator('[data-write-step="info"]').count(), 1, '노란 칸이 남았는데 다음 걸음으로 갔습니다');
      // 복사본 노란 칸 [맞음]은 복사본만 확인한다(원래 반과 표시를 나눠 가짐)
      for (const k of ['0.start_time', '0.end_time']) await page.locator(`[data-memo-ok="${k}"]`).click();
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 메모 채우기 시험');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
    });

    await scenario(`W-C ${width}px 개강반 메모 머리 줄: 반이 아니라 "칸에 넣지 않은 곳" · 공통 개강일은 노란 칸 · [노란 칸 n곳 모두 맞음] · 되돌리기`, async () => {
      const page = await newPage(width);
      await page.clock.setFixedTime(NOW);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="class_open"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      const memo = '[가짜] 2027년 3월 개강반 (모두 3월 2일 개강)\n초5 수학 사고력반 월 수 16:00-17:30\n초6 수학 심화반 화 목 17:00-18:30\n중1 과학 개념반 금 18:00-19:40';
      await page.locator('[data-field="fill_memo"]').fill(memo);
      await page.locator('[data-memo-fill]').getByRole('button', { name: '칸 채우기' }).click();
      await page.locator('[data-memo-result="ok"]').waitFor();
      // 머리 줄은 반이 되지 않는다: 반 3개, 반 이름에 "개강반" 없음
      assert.equal(await page.locator('[data-class-row]').count(), 3);
      const names = await page.locator('[data-class-field="name"]').evaluateAll((els) => els.map((e) => e.value));
      assert.deepEqual(names, ['초5 수학 사고력반', '초6 수학 심화반', '중1 과학 개념반']);
      assert.match(await page.locator('[data-memo-notes]').textContent(), /2027년 3월 개강반 \(모두 3월 2일 개강\)" — 과목 · 학년 · 요일 · 시간 가운데 둘 이상이 없어 반으로 넣지 않았습니다/);
      // 공통 개강일: 세 반 모두 노란 칸(여러 반 공통)
      const dates = await page.locator('[data-class-field="start_date"]').evaluateAll((els) => els.map((e) => e.value));
      assert.deepEqual(dates, ['2027-03-02', '2027-03-02', '2027-03-02']);
      for (const k of ['0.start_date', '1.start_date', '2.start_date']) assert.match(await page.locator(`[data-memo-key="${k}"]`).textContent(), /여러 반 공통/);
      const n = await guessCount(page);
      assert.ok(n >= 3, `노란 칸 ${n}곳`);
      // [노란 칸 n곳 모두 맞음]: 단추에 수 · 누르면 노란 칸 0 · 다음 걸음으로 갈 수 있음
      const all = page.locator('[data-memo-ok-all]');
      assert.equal(await all.textContent(), `노란 칸 ${n}곳 모두 맞음`);
      await checkScreen(page, `W-C 모두 맞음 ${width}`, width);
      await shotWc(page, `5-ok-all-before-${width}.png`);
      await all.click();
      assert.equal(await guessCount(page), 0);
      assert.equal(await page.locator('[data-memo-ok-all]').count(), 0);
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-memo-ok-all-undo')), true, '[모두 맞음 되돌리기]로 초점');
      await shotWc(page, `5-ok-all-after-${width}.png`);
      // 되돌리기: 같은 칸이 다시 노란 칸
      await page.locator('[data-memo-ok-all-undo]').click();
      assert.equal(await guessCount(page), n);
      assert.equal(await page.locator('[data-memo-ok-all]').textContent(), `노란 칸 ${n}곳 모두 맞음`);
      await page.locator('[data-memo-ok-all]').click();
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 모두 맞음 시험');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
    });

    await scenario(`W-C ${width}px 설명회 [더 넣기] 접힘 → 메모로 일정 칸 채우기 · 일시 노란 칸`, async () => {
      const page = await newPage(width);
      await page.clock.setFixedTime(NOW);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="event_notice"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      const fold = page.locator('[data-more="event_notice"]');
      assert.equal(await fold.evaluate((d) => d.open), false, '설명회 선택 칸이 펼쳐져 있습니다');
      assert.equal(await moreLabelLines(page, 'event_notice'), 1, '[더 넣기] 글자가 두 줄로 꺾입니다');
      for (const f of ['ev_end', 'ev_apply']) assert.equal(await page.locator(`[data-field="${f}"]`).isVisible(), false, `${f} 가 보입니다`);
      // 정원은 접기 밖, 대상 학년 바로 아래(관리자 점검 1219 B-5) + 한 줄 안내
      assert.equal(await page.locator('[data-field="ev_capacity"]').isVisible(), true, '정원 칸이 접혀 있습니다');
      assert.match(await page.locator('[data-field="ev_capacity"]').locator('xpath=ancestor::*[contains(@class,"adm-field")][1]').textContent(), /비우면 정원 없이 받습니다 · 넣으면 차는 순간 저절로 마감됩니다/);
      assert.equal(await page.locator('[data-field="ev_at"]').isVisible(), true);
      await checkScreen(page, `W-C 설명회 접힘 ${width}`, width);
      await shotWc(page, `4-event-folded-${width}.png`);
      await page.locator('[data-field="fill_memo"]').fill('1월 16일 토 10시반 3층 강의실 중1~2 학부모 정원 30명');
      await page.locator('[data-memo-fill]').getByRole('button', { name: '칸 채우기' }).click();
      await page.locator('[data-memo-result="ok"]').waitFor();
      assert.equal(await page.locator('[data-field="ev_at"]').inputValue(), '2027-01-16T10:30');
      assert.equal(await page.locator('[data-field="ev_location"]').inputValue(), '3층 강의실');
      assert.equal(await page.locator('[data-field="ev_target"]').inputValue(), '학부모');
      assert.equal(await page.locator('[data-target-grades-pick] [data-grade-btn="중1"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('[data-target-grades-pick] [data-grade-btn="중2"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('[data-field="ev_capacity"]').inputValue(), '30');
      // 메모가 채운 칸(일시 · 장소 · 대상 · 정원)은 모두 접기 밖이라 접기는 그대로(정원 — B-5)
      assert.equal(await fold.evaluate((d) => d.open), false, '채운 칸이 없는 접기가 펼쳐졌습니다');
      assert.equal(await moreLabelLines(page, 'event_notice'), 1, '[더 넣기] 글자가 두 줄로 꺾입니다');
      assert.equal(await page.locator('[data-memo-key="ev.end"]').textContent(), '메모에 없음');
      assert.deepEqual(await page.locator('[data-memo-mark="guess"]').evaluateAll((els) => els.map((e) => e.dataset.memoKey)), ['ev.at']);
      assert.match(await page.locator('[data-memo-key="ev.at"]').textContent(), /메모: "1월 16일 · 10시반"/);
      await checkScreen(page, `W-C 설명회 채운 뒤 ${width}`, width);
      await shotWc(page, `4b-event-filled-${width}.png`);
      // 노란 칸 → 막힘, [맞음] 뒤에는 본문 검사로 넘어간다
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 설명회 메모 시험');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      assert.match(await errorNow(page), /노란 칸 1곳/);
      await page.locator('[data-memo-ok="ev.at"]').click();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      // 본문이 비면 만들기 걸음(AI)으로 간다 — 본문 필수에 막히지 않는다(관리자 점검 1220 (가) 2)
      await page.locator('[data-write-step="make"]').waitFor();
    });

    await scenario(`W-C ${width}px 점검1228 설명회 메모 → 종류도 채움(간담회 · 행사) · 되돌리기 · 직접 고른 종류는 덮지 않고 알리기만`, async () => {
      const page = await newPage(width);
      await page.clock.setFixedTime(NOW);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
      const open = async () => {
        await page.goto(`${base}/admin/write/?from=notice`);
        await page.locator('[data-template="event_notice"]').click();
        await page.locator('[data-write-step="info"]').waitFor();
      };
      const kind = page.locator('[data-field="ev_kind"]');
      const mark = page.locator('[data-memo-key="ev.kind"]');
      const run = async (memo) => {
        await page.locator('[data-field="fill_memo"]').fill(memo);
        await page.locator('[data-memo-fill-run]').click();
        await page.locator('[data-memo-result]').waitFor();
      };
      await open();
      await run('겨울 학부모 간담회\n1월 16일 오후 2시');
      assert.equal(await page.locator('[data-field="title"]').inputValue(), '겨울 학부모 간담회');
      assert.equal(await kind.inputValue(), 'meeting', '제목은 간담회인데 종류가 다릅니다');
      assert.equal(await mark.getAttribute('data-memo-mark'), 'filled');
      assert.match(await mark.textContent(), /메모: "겨울 학부모 간담회"/);
      await checkScreen(page, `종류 채움 ${width}`, width);
      await page.locator('[data-memo-undo]').click();
      assert.equal(await kind.inputValue(), 'briefing', '되돌리기가 종류도 되돌린다');
      await run('겨울 과학 체험 행사\n1월 16일 오후 2시');
      assert.equal(await kind.inputValue(), 'other');
      await page.locator('[data-memo-undo]').click();
      // 직접 고른 뒤(처음 값과 같은 설명회로 다시 고른 것도 고른 것)
      await kind.selectOption('other');
      await kind.selectOption('briefing');
      await run('겨울 학부모 간담회\n1월 16일 오후 2시');
      assert.equal(await kind.inputValue(), 'briefing', '고른 종류를 덮었습니다');
      assert.equal(await mark.getAttribute('data-memo-mark'), 'differs');
      assert.match(await mark.textContent(), /메모 값과 다릅니다\(간담회\)/);
      await checkScreen(page, `종류 다름 ${width}`, width);
      await page.locator('[data-memo-use="ev.kind"]').click();
      assert.equal(await kind.inputValue(), 'meeting');
      assert.equal(await mark.getAttribute('data-memo-mark'), 'filled');
    });

    await scenario(`W-C ${width}px 종류1228 "설명회 대신 간담회" → 간담회 · 두 종류가 남는 메모 → 노란 칸 [맞음] · 고른 종류는 그대로`, async () => {
      const page = await newPage(width);
      await page.clock.setFixedTime(NOW);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="event_notice"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      const kind = page.locator('[data-field="ev_kind"]');
      const mark = page.locator('[data-memo-key="ev.kind"]');
      const run = async (memo) => {
        await page.locator('[data-field="fill_memo"]').fill(memo);
        await page.locator('[data-memo-fill-run]').click();
        await page.locator('[data-memo-result]').waitFor();
      };
      await run('이번에는 설명회 대신 간담회를 엽니다\n1월 16일 오후 2시');
      await shotWc(page, `kind-instead-${width}.png`);
      const instead = await kind.inputValue();
      await page.locator('[data-memo-undo]').click();
      await run('겨울 설명회 및 간담회\n1월 16일 오후 2시');
      await shotWc(page, `kind-both-${width}.png`);
      assert.equal(instead, 'meeting', '"설명회 대신 간담회"인데 종류가 간담회가 아닙니다');
      assert.equal(await kind.inputValue(), 'briefing');
      assert.equal(await mark.getAttribute('data-memo-mark'), 'guess', '두 종류가 남는데 노란 칸이 아닙니다');
      assert.match(await mark.textContent(), /종류 짐작/);
      await checkScreen(page, `종류 짐작 ${width}`, width);
      // 확인하기 전에 다시 채워도 노란 칸이 사라지지 않는다
      await page.locator('[data-memo-fill-run]').click();
      assert.equal(await mark.getAttribute('data-memo-mark'), 'guess', '다시 채우니 확인 없이 노란 칸이 사라졌습니다');
      // 확인 전에는 다음 걸음으로 가지 않는다(제목 짐작과 같은 방식)
      await page.locator('[data-action="next"]').click();
      assert.equal(await page.locator('[data-write-step="info"]').count(), 1, '확인 전에 다음 걸음으로 갔습니다');
      await page.locator('[data-memo-ok="ev.kind"]').click();
      assert.equal(await mark.getAttribute('data-memo-mark'), 'filled');
      // [맞음]을 누른 종류는 사람이 고른 것: 다른 메모로 덮지 않는다
      await run('겨울 학부모 간담회\n1월 16일 오후 2시');
      assert.equal(await kind.inputValue(), 'briefing', '확인한 종류를 덮었습니다');
      assert.equal(await mark.getAttribute('data-memo-mark'), 'differs');
    });

    await scenario(`W-C ${width}px 되돌리기1228 [모두 맞음] → 손으로 고침 → [모두 맞음 되돌리기] → 다시 채우기: 손으로 고른 종류 · 제목 · 일시를 덮지 않음`, async () => {
      let page;
      const BOTH = '겨울 설명회와 간담회를 엽니다\n1월 16일 오후 2시';
      const MEETING = '겨울 학부모 간담회\n1월 16일 오후 2시';
      let kind;
      let title;
      let at;
      let mark;
      const run = async (memo) => {
        await page.locator('[data-field="fill_memo"]').fill(memo);
        await page.locator('[data-memo-fill-run]').click();
        await page.locator('[data-memo-result]').waitFor();
      };
      /** 두 종류가 든 메모로 채우고 → [모두 맞음] → 손으로 한 일(byHand) → [모두 맞음 되돌리기] → 다시 채우기 */
      const flow = async (byHand, memo) => {
        // 순서마다 새 창(앞 순서의 기기 보관본이 되살아나지 않게)
        await page?.context().close();
        page = await newPage(width);
        await page.clock.setFixedTime(NOW);
        await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
        kind = page.locator('[data-field="ev_kind"]');
        title = page.locator('[data-field="title"]');
        at = page.locator('[data-field="ev_at"]');
        mark = page.locator('[data-memo-key="ev.kind"]');
        await page.goto(`${base}/admin/write/?from=notice`);
        await page.locator('[data-template="event_notice"]').click();
        await page.locator('[data-write-step="info"]').waitFor();
        await run(BOTH);
        assert.deepEqual([await kind.inputValue(), await mark.getAttribute('data-memo-mark')], ['briefing', 'guess']);
        await page.locator('[data-memo-ok-all]').click();
        await byHand();
        await page.locator('[data-memo-ok-all-undo]').click();
        await run(memo);
      };
      const lost = [];
      const want = async (what, loc, value) => {
        const got = await loc.inputValue();
        if (got !== value) lost.push(`${what}: ${value} → ${got}`);
      };
      await flow(async () => {
        await kind.selectOption('meeting');
        await title.fill('[가짜] 손으로 적은 제목');
        await at.fill('2027-02-20T10:00');
      }, BOTH);
      await want('다른 종류로 고름', kind, 'meeting');
      await want('제목', title, '[가짜] 손으로 적은 제목');
      await want('일시', at, '2027-02-20T10:00');
      // 다른 종류를 골랐다가 메모와 같은 값으로 다시 고른 것도 손으로 고른 것
      await flow(async () => {
        await kind.selectOption('meeting');
        await kind.selectOption('briefing');
      }, MEETING);
      await want('메모와 같은 값으로 다시 고름', kind, 'briefing');
      assert.deepEqual(lost, [], '손으로 고른 값을 메모로 덮었습니다');
      assert.equal(await mark.getAttribute('data-memo-mark'), 'differs');
      // 손대지 않았으면 되돌린 뒤 확인 전으로 돌아가 다른 메모로 다시 읽는다
      await flow(async () => {}, MEETING);
      assert.equal(await kind.inputValue(), 'meeting', '확인을 되돌렸는데 종류를 다시 읽지 않습니다');
    });

    await scenario(`W-C ${width}px 점검1220 가-7 설명회 메모 → 제목도 채움(행사 이름 줄은 그대로 · 섞인 줄은 노란 칸) · 못 찾으면 제목 칸에 무엇을 넣을지 · [다음]에서 제목에 막히지 않음`, async () => {
      const page = await newPage(width);
      await page.clock.setFixedTime(NOW);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="event_notice"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      const run = async (memo) => {
        await page.locator('[data-field="fill_memo"]').fill(memo);
        await page.locator('[data-memo-fill]').getByRole('button', { name: '칸 채우기' }).click();
        await page.locator('[data-memo-result]').waitFor();
      };
      // 1) 행사 이름이 없는 메모: 제목은 비운 채 제목 칸 아래 "메모에 없음" + 무엇을 넣을지
      await run('1월 16일 토 10시반 3층 강의실 중1~2 학부모 정원 30명');
      assert.equal(await page.locator('[data-field="title"]').inputValue(), '');
      const hint = page.locator('[data-memo-key="ev.title"] [data-memo-hint="ev.title"]');
      assert.equal(await hint.isVisible(), true, '제목 칸에 무엇을 넣을지가 없습니다');
      assert.match(await hint.textContent(), /^메모에서 행사 이름\(설명회 · 간담회 · 행사 …\)을 찾지 못했습니다\. 제목 칸에 적어 주세요\. 예: /);
      const near = await page.evaluate(() => {
        const t = document.querySelector('[data-field="title"]').getBoundingClientRect();
        const m = document.querySelector('[data-memo-key="ev.title"]').getBoundingClientRect();
        return m.top >= t.bottom - 1 && m.top - t.bottom < 120;
      });
      assert.equal(near, true, '알림이 제목 칸 바로 아래가 아닙니다');
      await checkScreen(page, `가-7 제목 없음 ${width}`, width);
      await shotWc(page, `7-event-title-missing-${width}.png`);
      // 제목 칸에 적으면 알림이 걷힌다
      await page.locator('[data-field="title"]').fill('[가짜] 손으로 적은 제목');
      assert.equal(await page.locator('[data-memo-key="ev.title"]').count(), 0, '제목을 적어도 "메모에 없음"이 남습니다');
      await page.locator('[data-field="title"]').fill('');
      await page.locator('[data-memo-undo]').click();
      // 1-2) PR #287 채점 B1: 행사 이름은 없고 행사 낱말이 든 안내 줄만 있음 → 그 줄을 제목으로 넣지 않고 "메모에 없음"
      await run('1월 10일 오후 2시 3층\n행사 당일 주차 어려움');
      assert.equal(await page.locator('[data-field="title"]').inputValue(), '', '안내 줄이 제목으로 들어갔습니다');
      assert.equal(await page.locator('[data-memo-key="ev.title"] [data-memo-hint="ev.title"]').isVisible(), true, '제목 칸에 무엇을 넣을지가 없습니다');
      await shotWc(page, `7-event-title-notice-${width}.png`);
      await page.locator('[data-memo-undo]').click();
      // 2) 행사 이름만 든 줄: 제목을 채우고 노란 칸 아님
      await run('겨울방학 영재원 대비 설명회\n1월 16일 토 오전 10시 30분\n3층 강의실\n중1~2 학부모 정원 30명');
      assert.equal(await page.locator('[data-field="title"]').inputValue(), '겨울방학 영재원 대비 설명회');
      assert.equal(await page.locator('[data-memo-mark="guess"][data-memo-key="ev.title"]').count(), 0);
      await page.locator('[data-memo-undo]').click();
      assert.equal(await page.locator('[data-field="title"]').inputValue(), '', '되돌리기가 제목을 되돌리지 않습니다');
      // 3) 한 줄에 섞임: 떼어 낸 이름을 노란 칸으로 — [맞음] 전에는 [다음]이 막히고, 맞음 뒤에는 제목에 막히지 않는다
      await run('1/16(토) 10:30 겨울방학 입시 설명회, 장소 3층 강의실, 정원 30명');
      assert.equal(await page.locator('[data-field="title"]').inputValue(), '겨울방학 입시 설명회');
      const mark = page.locator('[data-memo-mark="guess"][data-memo-key="ev.title"]');
      assert.equal(await mark.isVisible(), true, '제목 짐작이 노란 칸이 아닙니다');
      assert.match(await mark.textContent(), /제목 짐작/);
      await shotWc(page, `7-event-title-guess-${width}.png`);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      assert.match(await errorNow(page), /노란 칸 \d곳/);
      while (await page.locator('[data-memo-ok]').count()) await page.locator('[data-memo-ok]').first().click();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      // 제목 · 본문에 막히지 않고 만들기 걸음(AI)으로 간다(본문은 AI 가 쓴다 — (가) 2)
      await page.locator('[data-write-step="make"]').waitFor();
      assert.equal(await page.locator('[data-write-step="make"] [data-ai-intro]').textContent(), AI_TEXT.eventIntro);
      await checkScreen(page, `가-7 제목 확인 뒤 ${width}`, width);
    });

    await scenario(`W-C ${width}px 지난 글에서 반 가져오기: 같은 센터 글 · 개강일 비움`, async () => {
      const page = await newPage(width);
      const old = {
        id: 41,
        type: 'notice',
        template: 'class_open',
        center_id: 'songdo',
        status: 'published',
        title: '[가짜] 지난 학급개설안내',
        updated_at: '2026-09-01T00:00:00Z',
        template_data: { classes: [{ name: '[가짜] 지난 반', subject: '수학', grade: '중2', days: ['화', '목'], start_time: '17:00', end_time: '19:00', start_date: '2026-09-01', desc: '[가짜] 한 줄 설명' }] },
      };
      const other = { ...old, id: 42, center_id: 'cheongna', title: '[가짜] 다른 센터 글', template_data: { classes: [{ ...old.template_data.classes[0], name: '[가짜] 다른 센터 반' }] } };
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [old, other] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="class_open"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-past-open]').click();
      await page.locator('[data-past-post="41"]').waitFor();
      assert.equal(await page.locator('[data-past-post="42"]').count(), 0, '다른 센터 글이 보입니다');
      assert.ok(log.some((l) => l.method === 'GET' && l.table === 'posts' && l.search.includes('template=eq.class_open') && l.search.includes('center_id=eq.songdo')), '같은 센터 · 학급개설안내로 묻지 않았습니다');
      await checkScreen(page, `W-C 지난 글 ${width}`, width);
      await page.locator('[data-past-class="41-0"]').click();
      const r = row1(page);
      assert.equal(await r.locator('[data-class-field="name"]').inputValue(), '[가짜] 지난 반');
      assert.equal(await r.locator('[data-class-field="start_date"]').inputValue(), '', '개강일을 가져왔습니다');
      assert.equal(await r.locator('[data-class-field="desc"]').inputValue(), '[가짜] 한 줄 설명');
      assert.equal(await page.locator('[data-class-row]').count(), 1, '빈 반 하나는 가져온 반으로 바뀐다');
      assert.match(await page.locator('[data-past-say]').textContent(), /개강일은 비워 두었습니다/);
      // 이름이 "반"으로 끝나면 "반"을 겹쳐 붙이지 않는다(채점 103 작음 3)
      assert.match(await page.locator('[data-past-say]').textContent(), /^반 1에 "\[가짜\] 지난 반"을 넣었습니다\./);
      assert.doesNotMatch(await page.locator('[data-past-say]').textContent(), /반" 반/);
      await page.locator('[data-past-class="41-0"]').click();
      assert.equal(await page.locator('[data-class-row]').count(), 2, '두 번째는 뒤에 더한다');
      await shotWc(page, `5-past-${width}.png`);
    });
  }
}
