/**
 * 관리자 실제 상황 따라가기 12-25(센터 관리자의 아침 · 총괄 관리자 · 실수 되돌리기) 가짜 응답 시험. 실제 DB 에 닿지 않는다.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계). 일부만: ONLY=상황1225.
 *   ① 직접 예약 넣기 · 고치기: 일요일 · 휴무일을 고르면 [넣기] 전에 날짜 칸 아래 까닭(받는 날로 바꾸면 사라짐)
 *   ② 예약 상태를 바꾼 뒤 초점이 그 상태 단추에 남음
 *   ③ 일정 날짜를 잘못 넣음: 칸 아래 요일 · 지난 날짜 알림, 공개 때 한 번 더 묻기(글 만들기 · 일정 창), 날짜를 바로 고치면 묻지 않음
 *   ④ 사진을 잘못 뺌: [되돌리기]로 사진 · 대표 · 본문 자리까지, 저장하면 거둠
 *   ③-2 오늘 하는 중인 일정은 지났다고 하지 않음 · 오늘 안에서 끝났으면 "지난 시각"   ④-2 뺀 사진마다 [되돌리기] · 걸음을 옮겨도 남음   ④-3 잇달아 빼도 줄 글이 서로 다름
 *   ⑤-2 관리자 목록 · 사전 등록 카드에서 고르던 것도 남음
 *   ⑤ 계정 화면: 다른 카드를 처리해도 고르던 센터가 남음 · 초점   ⑥ 대시보드 [수정 요청 보기] 44px
 * 캡처: reports/admin-mock/day-*.png
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { CENTERS, MANAGER, OWNER, ROOT, checkScreen, mock, supabaseOrigin } from './mock.mjs';
import { ACCOUNTS, tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';
import { FAKE_HOURS_MON_CLOSED } from '../../../../verify/fake-data.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `day-${name}.png`) });
const SUNDAY = '일요일은 예약을 받지 않습니다(다섯 센터 모두 평일 · 토요일만). 다른 날짜를 골라 주세요.';
const MONDAY = '송도센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.';
/** 없던 것을 기다리다 30초를 넘기지 않고 단언으로 떨어지게: 화면이 할 일을 끝낼 짧은 시간만 준다 */
const settle = (page) => page.waitForTimeout(400);
const textOf = async (loc) => ((await loc.count()) ? ((await loc.first().textContent()) ?? '') : '');

/** 한국 시간 오늘에서 이틀 뒤부터 처음 오는 그 요일(0=일) */
function nextDow(dow) {
  const d = new Date(Date.now() + 9 * 3_600_000 + 2 * 86_400_000);
  while (d.getUTCDay() !== dow) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
/** 1년 전 오늘(연도를 잘못 고른 꼴) */
const lastYear = () => new Date(Date.now() - 350 * 86_400_000).toISOString().slice(0, 10);

function bundle() {
  const t = auditTables();
  t.inquiry_edit_bundle = {};
  t.seats_bundle = {};
  for (const e of t.events) Object.assign(e, { closed_reason: null, over_capacity_ok: false });
  for (const r of t.inquiries) Object.assign(r, { privacy_method: 'form', entered_by: null, entered_by_name: null });
  t.centers = CENTERS.map((c) => ({ ...c, hours: c.id === 'songdo' ? FAKE_HOURS_MON_CLOSED : '월–토 운영 (일 휴무)' }));
  return t;
}
const focusText = (page) => page.evaluate(() => (document.activeElement === document.body ? '(없음)' : (document.activeElement?.textContent ?? '').trim()));

export async function adminDayScenarios({ scenario, newPage, ref, base }) {
  await scenario('상황1225 ⓪ 시험 도구: 화면 파일을 통신 없이 받음(이 PC 의 10초 멈춤이 파일마다 겹치지 않게)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: bundle() });
    /** 미리보기 서버까지 다녀온 파일(메모리에서 답한 것은 서버 주소가 없다) */
    const far = [];
    const got = [];
    const count = (r) => { if (r.url().startsWith(base)) got.push(r.serverAddr().then((a) => (a ? far.push(new URL(r.url()).pathname) : null))); };
    page.on('response', count);
    await page.goto(`${base}/admin/write/?id=11`);
    await page.locator('[data-photos]').waitFor();
    // 듣기를 멈춘 뒤 센다: 늦게 온 응답의 주소를 묻는 사이 쪽을 닫으면 받는 곳 없는 오류로 시험 전체가 멈춘다(PR 400 의 GitHub 검사)
    page.off('response', count);
    await Promise.all(got);
    assert.ok(got.length > 10, `화면 파일을 세지 못함(${got.length})`);
    assert.deepEqual(far, [], '화면 파일이 미리보기 서버로 나감');
    await page.context().close();
  });

  for (const width of [360, 1280]) {
    await scenario(`상황1225 ① ${width}px 직접 예약 넣기: 일요일 · 휴무일을 고르면 넣기 전에 까닭, 받는 날이면 사라짐`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: bundle() });
      await page.goto(`${base}/admin/inquiries/`);
      await page.locator('[data-create-open]').click();
      const dialog = page.locator('[data-create-dialog]');
      await dialog.locator('[data-create-kind="test"]').check();
      const date = dialog.locator('input[type=date]');
      const day = dialog.locator('[data-day-problem]');
      await date.fill(nextDow(0));
      await date.dispatchEvent('change');
      await settle(page);
      assert.equal(await textOf(day), SUNDAY, '일요일을 골랐는데 까닭이 없음');
      assert.equal(await day.isVisible(), true);
      assert.equal(await date.getAttribute('aria-invalid'), 'true');
      await day.scrollIntoViewIfNeeded();
      await checkScreen(page, `직접 넣기 일요일 ${width}`, width);
      await shot(page, `create-sunday-${width}`);
      await date.fill(nextDow(1));
      await date.dispatchEvent('change');
      await settle(page);
      assert.equal(await textOf(day), MONDAY, '센터 휴무일');
      await date.fill(nextDow(3));
      await date.dispatchEvent('change');
      await settle(page);
      assert.equal(await day.isVisible(), false, '받는 날인데 까닭이 남음');
      assert.equal(await date.getAttribute('aria-invalid'), null);
      // 그대로 일요일로 넣기를 누르면 같은 글이 한 번만
      await date.fill(nextDow(0));
      await date.dispatchEvent('change');
      await settle(page);
      await dialog.locator('[data-create-save]').click();
      await settle(page);
      assert.equal(await dialog.getByText(SUNDAY).count(), 1, '같은 글이 두 번 보임');
      await page.context().close();
    });

    await scenario(`상황1225 ② ${width}px 예약 상태를 바꾼 뒤 초점이 바꾼 단추에 남음 · 고치기 양식도 일요일을 바로 알림(날짜를 그대로 두면 말 없음)`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: bundle() });
      await page.goto(`${base}/admin/inquiries/`);
      await page.locator('.adm-card--button', { hasText: '가짜학생' }).first().click();
      const dialog = page.locator('dialog[open]');
      await dialog.getByRole('button', { name: '예약확정', exact: true }).focus();
      await page.keyboard.press('Enter');
      await dialog.getByText('상태를 "예약확정"').waitFor();
      assert.equal(await focusText(page), '예약확정', '상태를 바꾼 뒤 초점을 잃음');
      await dialog.locator('[data-edit-open]').click();
      const form = dialog.locator('[data-edit-form]');
      const day = form.locator('[data-day-problem]');
      await settle(page);
      assert.equal(await day.isVisible(), false, '날짜를 바꾸지 않았는데 알림이 있음');
      await form.locator('input[type=date]').fill(nextDow(0));
      await form.locator('input[type=date]').dispatchEvent('change');
      await settle(page);
      assert.equal(await textOf(day), SUNDAY);
      await page.context().close();
    });

    await scenario(`상황1225 ③ ${width}px 설명회 글: 지난 해 날짜는 칸 아래 요일 · 지난 날짜로 알리고, 공개는 한 번 더 누를 때만`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: OWNER, tables: bundle() });
      await page.goto(`${base}/admin/write/?from=events&template=event_notice`);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="center_id"]').selectOption('songdo');
      await page.getByLabel(/제목(?! 얹지)/).first().fill('겨울 설명회 안내');
      const at = page.locator('[data-field="ev_at"]');
      await at.fill(`${lastYear()}T14:00`);
      await at.dispatchEvent('change');
      await settle(page);
      const note = page.locator('[data-event-at-note]');
      assert.match(await textOf(note), /^\d{4}\. \d{2}\. \d{2}\.\([일월화수목금토]\) 14:00 — 이미 지난 날짜입니다\./, '칸 아래 요일 · 지난 날짜 알림이 없음');
      await at.scrollIntoViewIfNeeded();
      await checkScreen(page, `설명회 지난 날짜 ${width}`, width);
      await shot(page, `event-past-${width}`);
      await page.locator('[data-field="body"]').fill('학부모님께 설명회를 안내합니다. 많은 참석 바랍니다.');
      const next = page.getByRole('button', { name: '다음', exact: true });
      await next.click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await next.click();
      await page.locator('[data-write-check="confirm"], [data-write-check="ok"]').waitFor();
      const publish = page.locator('[data-post-actions]').getByRole('button', { name: '공개', exact: true });
      const made = () => log.filter((l) => l.table === 'event_notice_create').length;
      await publish.click();
      await page.waitForTimeout(900);
      assert.equal(made(), 0, '지난 날짜 일정이 묻지 않고 공개됨');
      assert.match(await textOf(page.locator('[data-post-error]')), /일정 날짜가 이미 지났습니다\(\d{4}\. .*한 번 더 누르면 그대로 공개합니다\.$/);
      assert.equal(await page.locator('[data-check-kind="past_event"][data-state="warn"]').count(), 1);
      await checkScreen(page, `설명회 지난 날짜 확인 ${width}`, width);
      await shot(page, `event-past-confirm-${width}`);
      await publish.click();
      await page.waitForTimeout(900);
      assert.equal(made(), 1, '한 번 더 눌러도 공개되지 않음');
      await page.context().close();
    });
  }

  await scenario('상황1225 ③ 360px 앞날 설명회는 묻지 않고 바로 공개 · 센터 관리자의 확인 요청도 지난 날짜면 한 번 묻는다', async () => {
    for (const [admin, day, asked, name] of [
      [OWNER, '2099-01-15', false, '공개'],
      [MANAGER, lastYear(), true, '확인 요청'],
    ]) {
      const page = await newPage(360);
      const log = await mock(page, ref, { admin, tables: bundle() });
      await page.goto(`${base}/admin/write/?from=events&template=event_notice`);
      await page.locator('[data-write-step="info"]').waitFor();
      if (admin === OWNER) await page.locator('[data-field="center_id"]').selectOption('songdo');
      await page.getByLabel(/제목(?! 얹지)/).first().fill('겨울 설명회 안내');
      await page.locator('[data-field="ev_at"]').fill(`${day}T14:00`);
      await page.locator('[data-field="body"]').fill('학부모님께 설명회를 안내합니다. 많은 참석 바랍니다.');
      const next = page.getByRole('button', { name: '다음', exact: true });
      await next.click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await next.click();
      await page.locator('[data-write-check="confirm"], [data-write-check="ok"]').waitFor();
      await page.locator('[data-post-actions]').getByRole('button', { name, exact: true }).click();
      await page.waitForTimeout(900);
      assert.equal(log.filter((l) => l.table === 'event_notice_create').length, asked ? 0 : 1, `${name} ${day}`);
      if (asked) assert.match(await textOf(page.locator('[data-post-error]')), /이미 지났습니다.*그대로 확인 요청합니다\.$/);
      await page.context().close();
    }
  });

  await scenario('상황1225 ③ 360px 일정 고치기 창: 공개 일정을 지난 날짜로 고치면 한 번 묻고, 이미 지난 공개 일정의 장소만 고치면 묻지 않음', async () => {
    const past = `${lastYear()}T05:00:00Z`;
    for (const [label, startAt, fill, asked] of [
      ['날짜를 지난 해로', '2099-01-10T05:00:00Z', async (d) => d.locator('input[type=datetime-local]').fill(`${lastYear()}T14:00`), true],
      ['지난 일정의 장소만', past, async (d) => d.getByLabel('장소').fill('[가짜] 5층'), false],
    ]) {
      const page = await newPage(360);
      const t = bundle();
      const ev = t.events.find((r) => r.id === 'ev-1');
      Object.assign(ev, { event_at: startAt, title: '겨울 설명회', location: '3층 강의실' });
      if (!asked) ev.body = null;
      const log = await mock(page, ref, { admin: OWNER, tables: t });
      await page.goto(`${base}/admin/events/`);
      await page.locator('.adm-card', { hasText: '겨울 설명회' }).locator('button[data-row-edit]').click();
      const dialog = page.locator('dialog[open]');
      await dialog.waitFor();
      await fill(dialog);
      await dialog.getByRole('button', { name: '고쳐서 공개', exact: true }).click();
      await page.waitForTimeout(900);
      const errors = await dialog.locator('.adm-form__error:visible').allTextContents().catch(() => []);
      const sent = log.filter((l) => l.method === 'PATCH' && l.table === 'events').length;
      if (asked) {
        assert.equal(sent, 0, `${label}: 묻지 않고 보냄`);
        assert.match(errors.join(' '), /일정 날짜가 이미 지났습니다/);
        await dialog.getByRole('button', { name: '고쳐서 공개', exact: true }).click();
        await page.waitForTimeout(900);
        assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'events').length, 1, '한 번 더 눌러도 저장되지 않음');
      } else assert.ok(!/이미 지났/.test(errors.join(' ')), `${label}: ${errors.join(' ')}`);
      await page.context().close();
    }
  });

  for (const width of [360, 1280]) {
    await scenario(`상황1225 ④ ${width}px 사진을 잘못 뺌: 알림 + [되돌리기] → 사진 · 대표 · 본문 자리 그대로, 저장하면 [되돌리기]를 거둠`, async () => {
      const page = await newPage(width);
      const t = bundle();
      const url = (n) => `${supabaseOrigin()}/storage/v1/object/public/media/songdo/${n}.webp`;
      const body = '첫 문단\n\n[이미지 1]\n\n둘째 문단\n\n[이미지 2]';
      Object.assign(t.posts.find((r) => r.id === 11), { title: '방학 안내', body, images: [{ url: url('a'), alt: '' }, { url: url('b'), alt: '' }], cover_url: url('a') });
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/notices/#edit-11`);
      const photos = page.locator('[data-photos]');
      await photos.locator('[data-remove]').first().waitFor();
      const area = page.locator('[data-field="body"]');
      const shown = () => area.evaluate((e) => e.value);
      const cover = () => photos.locator('[data-cover][aria-pressed="true"]').count();
      const first = await shown();
      assert.equal(await cover(), 1);
      await photos.locator('[data-remove]').first().focus();
      await page.keyboard.press('Enter');
      await settle(page);
      assert.equal(await photos.locator('[data-remove]').count(), 1);
      assert.notEqual(await shown(), first);
      const undo = photos.locator('[data-photo-undo]');
      assert.equal((await undo.count()) && (await undo.isVisible()), true, '사진을 뺀 뒤 [되돌리기]가 없음');
      assert.equal(await textOf(photos.locator('[data-photo-removed-text]')), '1번 사진을 뺐습니다.');
      assert.equal(await focusText(page), '되돌리기', '뺀 뒤 초점을 잃음');
      await undo.scrollIntoViewIfNeeded();
      await checkScreen(page, `사진 뺀 뒤 ${width}`, width);
      await shot(page, `photo-undo-${width}`);
      await undo.click();
      await settle(page);
      assert.equal(await photos.locator('[data-remove]').count(), 2, '사진이 돌아오지 않음');
      assert.equal(await shown(), first, '본문의 사진 자리가 돌아오지 않음');
      assert.equal(await cover(), 1, '대표가 돌아오지 않음');
      assert.equal(await undo.isVisible(), false);
      // 뺀 채 저장하면 파일이 지워지므로 [되돌리기]를 거둔다
      await photos.locator('[data-remove]').last().click();
      await settle(page);
      await page.locator('[data-post-actions]').getByRole('button', { name: '임시저장', exact: true }).click();
      await page.waitForTimeout(900);
      const saved = log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1);
      assert.deepEqual(saved?.body.images.map((i) => i.url), [url('a')]);
      assert.equal(await page.locator('[data-photo-undo]:visible').count(), 0, '저장한 뒤에도 [되돌리기]가 있음(파일은 지워짐)');
      await page.context().close();
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`상황1225 ④-3 ${width}px 사진을 잇달아 뺌: 줄 글과 단추 이름이 서로 다름(처음 차례 · 사진 설명)`, async () => {
      const page = await newPage(width);
      const t = bundle();
      const url = (n) => `${supabaseOrigin()}/storage/v1/object/public/media/songdo/${n}.webp`;
      Object.assign(t.posts.find((r) => r.id === 11), { title: '방학 안내', body: '본문', images: ['a', 'b', 'c', 'd'].map((n) => ({ url: url(n), alt: n === 'd' ? '교구로 만든 다리를 친구들과 함께 살펴보는 모습입니다' : '' })), cover_url: url('b') });
      await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/notices/#edit-11`);
      const photos = page.locator('[data-photos]');
      await photos.locator('[data-remove]').first().waitFor();
      for (const k of [0, 1, 1]) {
        await photos.locator('[data-remove]').nth(k).click();
        await settle(page);
      }
      assert.deepEqual(await photos.locator('[data-photo-removed-text]').allTextContents(), ['처음 1번 사진을 뺐습니다.', '처음 3번 사진을 뺐습니다.', '처음 4번 사진을 뺐습니다. (교구로 만든 다리를 친구들과 함께 살…)']);
      const labels = await photos.locator('[data-photo-undo]').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')));
      assert.deepEqual(labels, ['처음 1번 사진 되돌리기', '처음 3번 사진 되돌리기', '처음 4번 사진 되돌리기']);
      await photos.locator('[data-photo-removed]').scrollIntoViewIfNeeded();
      await checkScreen(page, `사진 잇달아 뺀 뒤 ${width}`, width);
      await shot(page, `photo-undo-names-${width}`);
      await photos.locator('[data-photo-undo]').nth(1).click();
      await settle(page);
      assert.equal(await photos.locator('[data-remove]').count(), 2);
      assert.match(await textOf(photos.locator('[data-photo-removed-text]').first()), /^처음 1번 사진을/);
      await page.context().close();
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`상황1225 ③-2 ${width}px 오늘 하는 중인 일정: 칸 아래도 공개도 지났다고 하지 않음 · 끝 시각까지 지났으면 "지난 시각" · 일정 고치기 창도 같음`, async () => {
      const page = await newPage(width);
      await page.clock.setFixedTime(new Date('2026-12-28T06:00:00Z')); // 한국 15:00
      const t = bundle();
      Object.assign(t.events.find((r) => r.id === 'ev-1'), { event_at: '2026-12-28T05:00:00Z', ends_at: '2026-12-28T08:00:00Z', title: '겨울 설명회', location: '3층 강의실', status: 'draft', is_visible: false, published_at: null, body: null });
      const log = await mock(page, ref, { admin: OWNER, tables: t });
      await page.goto(`${base}/admin/write/?from=events&template=event_notice`);
      await page.locator('[data-write-step="info"]').waitFor();
      const at = page.locator('[data-field="ev_at"]');
      const end = page.locator('[data-field="ev_end"]');
      const note = page.locator('[data-event-at-note]');
      const put = async (loc, v) => {
        await loc.evaluate((el, value) => {
          el.value = value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }, v);
      };
      await put(at, '2026-12-28T14:00');
      await put(end, '17:00');
      assert.equal(await textOf(note), '2026. 12. 28.(월) 14:00', '하는 중인 일정을 지났다고 함');
      await put(end, '14:30');
      assert.equal(await textOf(note), '2026. 12. 28.(월) 14:00 — 이미 지난 시각입니다. 시각을 다시 보세요.');
      await put(end, '');
      await put(at, '2026-12-28T15:30');
      assert.equal(await textOf(note), '2026. 12. 28.(월) 15:30', '오늘 뒤 시각을 지났다고 함');
      await put(at, '2025-12-28T14:00');
      await at.scrollIntoViewIfNeeded();
      assert.match(await textOf(note), /이미 지난 날짜입니다/);
      // 일정 고치기 창(끝 시각 칸 없음 — 저장된 끝 시각으로 본다)
      await page.goto(`${base}/admin/events/`);
      await page.locator('.adm-card', { hasText: '겨울 설명회' }).locator('button[data-row-edit]').click();
      const dialog = page.locator('dialog[open]');
      await dialog.waitFor();
      assert.equal(await textOf(dialog.locator('[data-event-at-note]')), '2026. 12. 28.(월) 14:00', '고치기 창: 하는 중인 일정을 지났다고 함');
      await checkScreen(page, `하는 중 일정 ${width}`, width);
      await shot(page, `event-now-${width}`);
      await dialog.getByLabel('장소').fill('[가짜] 5층');
      await dialog.getByRole('button', { name: '고쳐서 공개', exact: true }).or(dialog.getByRole('button', { name: '공개', exact: true })).first().click();
      await page.waitForTimeout(900);
      const errors = await dialog.locator('.adm-form__error:visible').allTextContents().catch(() => []);
      assert.ok(!/이미 지났/.test(errors.join(' ')), errors.join(' '));
      assert.ok(log.some((l) => l.method === 'PATCH' && l.table === 'events') || /\[/.test(errors.join(' ')), `묻지 않았는데 보내지도 않음: ${errors.join(' ')}`);
      await page.context().close();
    });

    await scenario(`상황1225 ④-2 ${width}px 사진을 잇달아 뺌: 뺀 사진마다 [되돌리기], [다음] → [이전] 뒤에도 남고, 어느 것부터 되돌려도 차례 · 대표 · 본문 자리 그대로, 저장하면 거둠`, async () => {
      const page = await newPage(width);
      const t = bundle();
      const url = (n) => `${supabaseOrigin()}/storage/v1/object/public/media/songdo/${n}.webp`;
      const body = '첫 문단\n\n[이미지 1]\n\n둘째 문단\n\n[이미지 2 3]\n\n끝 문단입니다.';
      const urls = ['a', 'b', 'c'].map(url);
      Object.assign(t.posts.find((r) => r.id === 11), { title: '방학 안내', body, template: 'general_notice', status: 'draft', published_at: null, images: urls.map((u, i) => ({ url: u, alt: `[가짜] 설명 ${i + 1}` })), cover_url: urls[0], template_data: { photo_checks: urls.map((u) => ({ url: u, faces: 1, boxes: 0, auto: 1, none: false })) } });
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/write/?id=11`);
      const photos = page.locator('[data-photos]');
      await photos.locator('[data-remove]').nth(2).waitFor();
      const shown = () => page.locator('[data-field="body"]').evaluate((e) => e.value);
      const alts = () => photos.locator('[data-alt]').evaluateAll((els) => els.map((e) => e.value));
      const first = await shown();
      await photos.locator('[data-remove]').first().click();
      await photos.locator('[data-remove]').first().click();
      await settle(page);
      const undo = photos.locator('[data-photo-undo]');
      assert.equal(await undo.count(), 2, '뺀 사진마다 [되돌리기]가 있어야 함');
      assert.deepEqual(await alts(), ['[가짜] 설명 3']);
      assert.equal(await textOf(photos.locator('[data-photo-removed-help]')), '글을 저장하거나 이 화면을 떠나면 되돌릴 수 없습니다.');
      await undo.first().scrollIntoViewIfNeeded();
      await checkScreen(page, `사진 두 장 뺀 뒤 ${width}`, width);
      const sizes = await undo.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      assert.ok(sizes.every((x) => x >= 44), sizes.join());
      await shot(page, `photo-undo-many-${width}`);
      // 걸음을 옮겼다 돌아와도 남는다
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      for (const step of ['make', 'info']) {
        await page.getByRole('button', { name: '이전', exact: true }).click();
        await page.locator(`[data-write-step="${step}"]`).waitFor();
      }
      await settle(page);
      assert.equal(await undo.count(), 2, '걸음을 옮기니 [되돌리기]가 사라짐');
      await undo.first().click(); // 먼저 뺀 1번부터
      await settle(page);
      assert.deepEqual(await alts(), ['[가짜] 설명 1', '[가짜] 설명 3']);
      assert.equal(await undo.count(), 1);
      await undo.first().click();
      await settle(page);
      assert.deepEqual(await alts(), ['[가짜] 설명 1', '[가짜] 설명 2', '[가짜] 설명 3']);
      assert.equal(await shown(), first, '본문의 사진 자리가 돌아오지 않음');
      assert.equal(await photos.locator('.adm-photo').first().locator('[data-cover][aria-pressed="true"]').count(), 1, '대표가 돌아오지 않음');
      assert.equal(await photos.locator('[data-photo-check="missing"]').count(), 0, '가림 기록이 돌아오지 않음');
      await photos.locator('[data-remove]').last().click();
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.', { exact: false }).first().waitFor();
      assert.deepEqual(log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body.images.map((i) => i.url), urls.slice(0, 2));
      assert.equal(await page.locator('[data-photo-undo]').count(), 0, '저장한 뒤에도 [되돌리기]가 있음(파일은 지워짐)');
      await page.context().close();
    });
  }

  for (const multi of [true, false]) {
    await scenario(`상황1225 ⑤-2 360px 계정(센터 ${multi ? '여러 곳' : '한 곳'}): 관리자 목록 카드 · 사전 등록 고치기에서 고르던 것도 다른 사람을 처리한 뒤 남고, 저장하면 저장한 값으로`, async () => {
      const page = await newPage(360);
      const acc = { ...ACCOUNTS.list(), ...(multi ? { multi_center: true } : {}) };
      const other = { ...acc.admins[1], id: '00000000-0000-4000-8000-0000000000aa', email: 'other@example.test', name: '[가짜] 다른 실장' };
      acc.admins = [...acc.admins, other];
      const functions = {
        list: () => structuredClone(acc),
        reject_request: (b) => {
          acc.pending = acc.pending.filter((x) => x.email !== b.email);
          return { ok: true };
        },
        update: (b) => {
          Object.assign(acc.admins.find((a) => a.id === b.user_id), { role: b.role, center_id: b.center_id, center_ids: b.center_ids });
          return { ok: true };
        },
      };
      await mock(page, ref, { admin: OWNER, tables: bundle(), functions });
      await page.goto(`${base}/admin/accounts/`);
      const mine = page.locator(`[data-admin-card="${MANAGER.email}"]`);
      const his = page.locator('[data-admin-card="other@example.test"]');
      const pre = page.locator('[data-pre-card="pre@example.test"]');
      await mine.waitFor();
      await mine.getByLabel('권한').selectOption('owner');
      if (multi) await his.getByLabel('청라센터').check();
      else await his.getByLabel('소속 센터(센터 관리자만)').selectOption('cheongna');
      await pre.locator('summary').click();
      await pre.getByLabel('이름(화면 표시용)').fill('[가짜] 고치던 이름');
      await page.locator('[data-pending-card="req@example.test"]').getByRole('button', { name: '거절' }).click();
      await page.locator('[data-pending-card="req@example.test"]').waitFor({ state: 'detached' });
      await mine.waitFor();
      await settle(page);
      assert.equal(await mine.getByLabel('권한').inputValue(), 'owner', '관리자 카드에서 바꾸던 권한이 되돌아감');
      const picked = () => (multi ? his.getByLabel('청라센터').isChecked() : his.getByLabel('소속 센터(센터 관리자만)').inputValue().then((v) => v === 'cheongna'));
      assert.equal(await picked(), true, '관리자 카드에서 고르던 센터가 되돌아감');
      assert.equal(await pre.getByLabel('이름(화면 표시용)').inputValue(), '[가짜] 고치던 이름');
      assert.equal(await pre.locator('details').evaluate((d) => d.open), true);
      // 저장한 카드는 저장한 값, 나머지는 고르던 값 그대로
      await his.getByRole('button', { name: '권한 저장' }).click();
      await page.getByText('권한을 바꿨습니다.').waitFor();
      await settle(page);
      assert.equal(await picked(), true);
      assert.equal(await mine.getByLabel('권한').inputValue(), 'owner');
      await checkScreen(page, `계정 고르던 값 ${multi}`, 360);
      await page.context().close();
    });
  }

  await scenario('상황1225 ⑤ 360px 계정: 다른 요청을 거절해도 고르던 센터가 남고, 처리 뒤 초점이 남은 건수 · 그 사람 카드 단추로', async () => {
    const page = await newPage(360);
    const acc = { ...ACCOUNTS.list(), multi_center: true };
    acc.pending = [acc.pending[0], { ...acc.pending[0], email: 'req2@example.test', name: '[가짜] 둘째 요청' }];
    const functions = {
      list: () => structuredClone(acc),
      reject_request: (b) => {
        acc.pending = acc.pending.filter((x) => x.email !== b.email);
        return { ok: true };
      },
      disable: (b) => {
        acc.admins.find((a) => a.id === b.user_id).disabled = true;
        return { ok: true };
      },
    };
    await mock(page, ref, { admin: OWNER, tables: bundle(), functions });
    await page.goto(`${base}/admin/accounts/`);
    const second = page.locator('[data-pending-card="req2@example.test"]');
    await second.getByLabel('청라센터').check();
    await page.locator('[data-pending-card="req@example.test"]').getByRole('button', { name: '거절' }).click();
    await page.locator('[data-pending-card="req@example.test"]').waitFor({ state: 'detached' });
    await second.waitFor();
    await settle(page);
    assert.equal(await second.getByLabel('청라센터').isChecked(), true, '고르던 센터가 지워짐');
    assert.match(await focusText(page), /^1건/, '거절 뒤 초점을 잃음');
    await checkScreen(page, '계정 거절 뒤 360', 360);
    const card = page.locator(`[data-admin-card="${MANAGER.email}"]`);
    await card.getByRole('button', { name: '비활성화' }).click();
    await card.getByRole('button', { name: '다시 활성화' }).waitFor();
    await settle(page);
    assert.equal(await focusText(page), '다시 활성화', '비활성화 뒤 초점을 잃음');
    await page.context().close();
  });

  await scenario('상황1225 ⑥ 360px 총괄 대시보드: 수정 요청 한 줄의 [수정 요청 보기]도 44px', async () => {
    const page = await newPage(360);
    const t = bundle();
    t.post_edit_requests = [{ post_id: 13, status: 'open', post_values: { title: '고침' }, event_values: null, requested_by: MANAGER.id, requested_at: '2026-12-06T01:00:00Z', created_at: '2026-12-06T01:00:00Z', updated_at: '2026-12-06T01:00:00Z', base_updated_at: '2026-12-06T00:00:00Z', return_reason: null }];
    await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/`);
    const link = page.getByRole('link', { name: '수정 요청 보기' });
    await link.waitFor();
    const box = await link.boundingBox();
    assert.ok(box.height >= 43.5 && box.width >= 43.5, `[수정 요청 보기] ${Math.round(box.width)}x${Math.round(box.height)}px`);
    await link.scrollIntoViewIfNeeded();
    await shot(page, 'dash-edit-360');
    await page.context().close();
  });
}
