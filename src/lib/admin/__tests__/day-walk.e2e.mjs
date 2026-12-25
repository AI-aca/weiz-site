/**
 * 하루 따라가기 2026-12-25 — 센터 관리자 · 총괄 관리자가 이어서 하는 일의 줄기에서 막히거나 말없이 빠지던 곳. 가짜 응답, 실제 DB · AI 없음.
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 일부만: ONLY=하루1225. 자료로 만들기에서 넘어오는 신청 마감은 make-from.e2e.mjs.
 *   ① 메모의 "신청 마감" 줄이 행사 일시를 비우지 않고 마감 칸으로   ② 비운 마감은 비웠다고 보임(미리보기 · 총괄 확인)
 *   ③ 총괄 [고쳐서 공개]도 사진 확인을 거침(글쓰기 · 글 만들기 화면)   ④ 사진을 고른 채 화면이 닫힘: 몇 장이 빠졌는지
 *   ⑤ 쓰다 둔 새 글을 대시보드에서 바로   ⑥ 설명회 목록에 수정 요청 돌려보냄 · 사유   ⑦ 날짜를 바꾼 수정 요청을 보낸 화면에 신청자 연락 안내
 *   ⑧ 공개한 화면에 [사이트에서 보기]   ⑨ 로그인 권한 확인 실패 글   ⑩ 본문을 쓴 수업 살펴보기는 만들기 걸음으로 되돌아가지 않음
 *   ⑪ 총괄이 임시저장 글 · 새 글을 바로 공개할 때 · 공개 글에 새 사진을 더할 때도 사진 확인   ⑫ 행사 날짜를 바꾸면 신청 마감도 확인하라고 알림
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { EV, NP } from './event.e2e.mjs';
import { fakeImages, lookRow } from './look-write.e2e.mjs';
import { confirmMask, fakeFaces, fakePhotos, passMask, waitMask } from './photo-mask.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'admin-mock');
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `walk-${name}.png`) });
const settle = (page) => page.waitForTimeout(500);
const textOf = async (loc) => ((await loc.count()) ? ((await loc.first().textContent()) ?? '') : '');
const next = (page) => page.locator('[data-post-actions] [data-action="next"]').click();
const checked = (page) => page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
const saves = (log) => log.filter((l) => (l.method === 'PATCH' && l.table === 'posts') || (l.method === 'POST' && l.table.startsWith('event_notice_')));
/** 시험 글의 [가짜] 대괄호는 한 번 더 누르면 넘어간다 */
const pressTwice = async (page, go, done) => {
  await go.click();
  await page.waitForTimeout(900);
  if (!(await done())) await go.click();
  await page.waitForTimeout(900);
};
const MEMO = '[가짜] 겨울 학부모 간담회\n일시: 2099년 1월 20일 오전 10시 30분 ~ 12시\n장소: 가짜 상담실\n신청 마감: 2099년 1월 18일까지\n정원 12명';

export async function dayWalkScenarios({ scenario, newPage, ref, base }) {
  for (const width of [360, 1280]) {
    await scenario(`하루1225 ① ② ${width}px 메모의 신청 마감 줄: 행사 일시가 비지 않고 마감 칸이 채워져 펼쳐짐 · 비우면 "정하지 않음"이라고 보임`, async () => {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], post_sources: [] } });
      await page.goto(`${base}/admin/write/?from=events&template=event_notice`);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByLabel('메모 붙여넣기').fill(MEMO);
      await page.getByRole('button', { name: '칸 채우기', exact: true }).click();
      await settle(page);
      const apply = page.locator('[data-field="ev_apply"]');
      assert.equal(await page.locator('[data-field="ev_at"]').inputValue(), '2099-01-20T10:30', '마감 줄 때문에 행사 일시가 비었음');
      assert.equal(await apply.inputValue(), '2099-01-18', '신청 마감이 칸으로 이어지지 않음');
      assert.equal(await apply.isVisible(), true, '채운 마감 칸이 접혀 있음');
      assert.doesNotMatch(await textOf(page.locator('[data-write-step="info"]')), /메모에 날짜가 없어/);
      await apply.scrollIntoViewIfNeeded();
      await checkScreen(page, `신청 마감 채움 ${width}`, width);
      await shot(page, `deadline-${width}`);
      await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('[가짜] 안내 문장입니다.');
      await next(page);
      const sum = page.locator('[data-ev-summary]');
      await sum.waitFor();
      assert.match(await textOf(sum), /신청 마감2099\. 01\. 18\./);
      await page.locator('[data-goto="info"]').click();
      await apply.fill('');
      await next(page);
      await sum.waitFor();
      assert.match(await textOf(sum), /신청 마감정하지 않음\(시작 시각까지 받음/, '비운 마감이 정한 값처럼 보임');
    });

    for (const [what, line, ask, buttons, want] of [
      ['이미 지난 날', '신청 마감: 2020년 11월 1일', /2020년 11월 1일은 이미 지났습니다\. 그대로 쓸까요\?/, ['그대로 쓰기'], '2020-11-01'],
      ['날짜가 둘', '신청 마감: 2099년 1월 14일 또는 15일', /날짜가 둘 이상/, ['2099년 1월 14일', '2099년 1월 15일'], '2099-01-15'],
    ]) {
      await scenario(`하루1225 ① ${width}px 메모의 신청 마감이 ${what}: 넣지 않고 칸 아래에서 되묻고, 눌러야 들어감`, async () => {
        const page = await newPage(width);
        await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], post_sources: [] } });
        await page.goto(`${base}/admin/write/?from=events&template=event_notice`);
        await page.locator('[data-write-step="info"]').waitFor();
        await page.getByLabel('메모 붙여넣기').fill(MEMO.replace(/신청 마감.*/, line));
        await page.getByRole('button', { name: '칸 채우기', exact: true }).click();
        await settle(page);
        const apply = page.locator('[data-field="ev_apply"]');
        assert.equal(await apply.inputValue(), '', '묻지 않고 넣음');
        assert.equal(await page.locator('[data-field="ev_at"]').inputValue(), '2099-01-20T10:30');
        const note = page.locator('[data-ev-deadline-note]');
        assert.equal(await note.isVisible(), true, '되묻는 말이 보이지 않음');
        assert.match(await textOf(note), ask);
        assert.deepEqual(await note.locator('button').allTextContents(), buttons);
        await note.scrollIntoViewIfNeeded();
        await checkScreen(page, `마감 되묻기 ${what} ${width}`, width);
        await shot(page, `deadline-ask-${buttons.length}-${width}`);
        await note.locator('button').last().click();
        assert.equal(await apply.inputValue(), want);
        assert.equal(await note.isVisible(), false, '답했는데 계속 물음');
        await page.locator('[data-memo-undo]').click();
        await settle(page);
        assert.equal(await apply.inputValue(), '');
        assert.equal(await note.locator('visible=true').count(), 0, '채우기를 되돌렸는데 마감 물음이 남음');
      });
    }

    await scenario(`하루1225 ② ${width}px 총괄 확인 화면: 비운 신청 마감은 "정하지 않음(시작 시각까지 받음)"`, async () => {
      const page = await newPage(width);
      const at = { status: 'pending', requested_at: '2026-12-04T00:00:00Z' };
      await mock(page, ref, { admin: OWNER, tables: { posts: [NP(at)], events: [EV({ ...at, apply_until: null })], post_sources: [] } });
      await page.goto(`${base}/admin/review/#post-801`);
      const box = page.locator('[data-review-event]');
      await box.waitFor();
      assert.match(await textOf(box), /신청 마감정하지 않음\(시작 시각까지 받음/);
      await box.scrollIntoViewIfNeeded();
      await checkScreen(page, `확인 화면 빈 마감 ${width}`, width);
      await shot(page, `review-deadline-${width}`);
    });

    for (const [where, template, status] of [['글 만들기 화면', 'event_notice', 'pending'], ['글쓰기 화면', null, 'pending'], ['글 만들기 화면', 'event_notice', 'draft'], ['글쓰기 화면', null, 'draft']]) {
      const draft = status === 'draft';
      await scenario(`하루1225 ${draft ? '⑪' : '③'} ${width}px ${where} 총괄 ${draft ? '임시저장 글 [공개]' : '[고쳐서 공개]'}: 센터가 올린 사진을 보고 확인해야 공개됨`, async () => {
        const page = await newPage(width);
        await fakeImages(page);
        const at = draft ? { status } : { status, requested_at: '2026-12-15T01:00:00Z', requested_by: MANAGER.id };
        const look = lookRow(81, { ...at, body: '가짜 본문입니다.', template: null, category: '센터 이모저모' });
        const photo_checks = look.template_data.photo_checks.map((c, i) => (i === 1 ? { ...c, faces: 0, boxes: 0, auto: 0, none: true } : c));
        look.template_data = { photo_checks };
        const row = template ? NP({ ...at, id: 81, images: look.images, template_data: { topics: [], photo_checks } }) : look;
        const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row], events: [EV(at)], post_sources: [] } });
        await page.goto(template ? `${base}/admin/write/?id=81&from=review` : `${base}/admin/stories/#edit-81`);
        const go = page.locator(`[data-action="${draft ? 'publish' : 'fix-publish'}"]`);
        if (template) {
          await page.locator('[data-write-step="info"]').waitFor();
          // 주요 정보 → (만들기) → 미리보기 → 공개 걸음
          for (let i = 0; i < 3 && !(await go.count()); i++) {
            await next(page);
            await settle(page);
          }
          await checked(page);
        } else await go.waitFor();
        await go.click();
        await page.waitForTimeout(900);
        assert.equal(saves(log).length, 0, '센터가 올린 사진을 보지 않았는데 공개됨');
        assert.match(await textOf(page.locator('[data-post-error]')), /"가린 곳 없음" 사진은 한 번 크게 열어 봐야/);
        await checkScreen(page, `고쳐서 공개 사진 확인 ${where} ${width}`, width);
        await shot(page, `photo-seen-${template ?? 'plain'}${draft ? '-draft' : ''}-${width}`);
        await page.locator('[data-photo-review="none"] [data-photo-open]').click();
        await page.locator('[data-photo-big-close]').click();
        await go.click();
        await settle(page);
        assert.equal(saves(log).length, 0, '확인 칸을 켜지 않았는데 공개됨');
        assert.equal(await page.getByText(/^(?:고쳐서 )?공개하려면 확인이 필요합니다/).locator('visible=true').count(), 1, '확인 칸을 켜라는 말이 없음');
        await page.locator('[data-photo-seen]').check();
        await pressTwice(page, go, async () => saves(log).length > 0);
        assert.ok(saves(log).length > 0, '확인을 마쳤는데 공개되지 않음');
      });
    }

    for (const who of ['총괄 임시저장 글', '센터 관리자 공개 글']) {
      await scenario(`하루1225 ⑫ ${width}px ${who}: 설명회 날짜를 바꾸면 신청 마감도 확인하라고 알리고, 막지 않고 한 번 눌러 닫음`, async () => {
        const page = await newPage(width);
        const owner = who.startsWith('총괄');
        const at = owner ? {} : { status: 'published', published_at: '2026-12-04T00:00:00Z' };
        // 저장된 값: 행사 2099-01-16 10:30, 신청 마감 2099-01-13
        await mock(page, ref, { admin: owner ? OWNER : MANAGER, tables: { posts: [NP(at)], events: [EV({ ...at, is_visible: !owner })], post_sources: [], post_edit_requests: [], inquiries: [] }, counts: { inquiries: 0 } });
        await page.goto(`${base}/admin/write/?id=801`);
        const when = page.locator('[data-field="ev_at"]');
        await when.waitFor();
        const note = page.locator('[data-ev-apply-check]');
        assert.equal((await textOf(note)).trim(), '', '바꾸지 않았는데 알림');
        await when.fill('2099-01-23T10:30');
        assert.match(await textOf(note), /신청 마감도 확인해 주세요.*2099년 1월 13일.*바꾸기 전에 정한 날/, '날짜를 바꿨는데 신청 마감 알림이 없음');
        await note.scrollIntoViewIfNeeded();
        await checkScreen(page, `신청 마감 확인 알림 ${who} ${width}`, width);
        await shot(page, `apply-check-${owner ? 'owner' : 'manager'}-${width}`);
        await when.fill('2099-01-12T10:30');
        assert.match(await textOf(note), /행사 날짜보다 늦습니다/);
        await when.fill('2099-01-16T10:30');
        assert.equal((await textOf(note)).trim(), '', '날짜를 되돌렸는데 알림이 남음');
        await when.fill('2099-01-23T10:30');
        await note.locator('button').click();
        assert.equal((await textOf(note)).trim(), '', '눌러도 닫히지 않음');
        await next(page);
        await page.locator('[data-write-step="preview"], [data-write-step="make"]').first().waitFor();
        // 돌아와도 다시 묻지 않고, 마감을 고친 뒤 날짜를 또 바꾸면 다시 알린다
        for (let i = 0; i < 3 && !(await when.count()); i++) {
          await page.getByRole('button', { name: '이전', exact: true }).click();
          await settle(page);
        }
        assert.equal((await textOf(note)).trim(), '', '확인한 것을 다시 물음');
        await when.fill('2099-01-30T10:30');
        assert.match(await textOf(note), /신청 마감도 확인해 주세요/);
        await page.locator('[data-field="ev_apply"]').fill('2099-01-28');
        assert.equal((await textOf(note)).trim(), '', '마감을 고쳤는데 알림이 남음');
      });
    }

    await scenario(`하루1225 ④ ⑤ ${width}px 사진 3장을 고르고 1장만 올린 채 화면이 닫힘: 대시보드 [이어 하기] → 2장이 빠졌다고 알림`, async () => {
      const page = await newPage(width);
      await fakeFaces(page);
      await fakeImages(page);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], inquiries: [], post_sources: [] }, counts: { inquiries: 0 } });
      await page.goto(`${base}/admin/write/?from=story`);
      await page.locator('[data-template="class_look"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="title"]').fill('[가짜] 분수 수업');
      const fx = await fakePhotos();
      await page.locator('[data-photo-input]').setInputFiles([fx.empty, fx.back, fx.side]);
      await waitMask(page);
      await confirmMask(page);
      await waitMask(page);
      await page.waitForTimeout(900);
      await page.goto(`${base}/admin/`);
      await page.locator('[data-stat]').first().waitFor();
      const kept = page.locator('[data-dashboard-kept]');
      assert.match(await textOf(kept), /쓰다 둔 새 글: \[가짜\] 분수 수업/, '첫 화면에 쓰다 둔 글이 보이지 않음');
      await checkScreen(page, `대시보드 쓰다 둔 글 ${width}`, width);
      await shot(page, `dashboard-kept-${width}`);
      await kept.locator('a').click();
      await page.locator('[data-resume]').waitFor();
      assert.match(await textOf(page.locator('[data-photos-left]')), /고른 사진 가운데 2장은 .*다시 골라 주세요/, '빠진 사진을 알리지 않음');
      await checkScreen(page, `빠진 사진 알림 ${width}`, width);
      await shot(page, `photos-left-${width}`);
    });

    await scenario(`하루1225 ⑥ ⑦ ${width}px 센터 관리자: 설명회 목록에 수정 요청 돌려보냄과 사유 · 장소를 바꾼 요청을 보낸 화면에 신청자 연락 안내`, async () => {
      const page = await newPage(width);
      const pub = { status: 'published', published_at: '2026-12-04T00:00:00Z' };
      const t = {
        posts: [NP(pub)],
        events: [EV({ ...pub, is_visible: true })],
        inquiries: [],
        post_sources: [],
        post_edit_requests: [{ post_id: 801, status: 'returned', post_values: {}, event_values: { location: '[가짜] 5층' }, base_updated_at: '2026-12-05T00:00:00Z', base_event_updated_at: '2026-12-05T00:00:00Z', requested_by: MANAGER.id, requested_at: '2026-12-06T03:00:00Z', return_reason: '[가짜] 층수를 다시 확인', reviewed_at: '2026-12-06T04:00:00Z', updated_at: '2026-12-06T04:00:00Z' }],
      };
      await mock(page, ref, { admin: MANAGER, tables: t, counts: { inquiries: 2 } });
      await page.goto(`${base}/admin/events/`);
      await page.locator('[data-apply="ev-a"]').waitFor();
      assert.equal(await textOf(page.locator('[data-edit-badge="returned"]')), '수정 요청 돌려보냄', '설명회 목록에 돌려보낸 표시가 없음');
      assert.equal(await textOf(page.locator('[data-edit-return-reason]')), '수정 요청을 돌려보낸 사유: [가짜] 층수를 다시 확인');
      await checkScreen(page, `설명회 목록 돌려보낸 요청 ${width}`, width);
      await shot(page, `events-returned-${width}`);
      await page.goto(`${base}/admin/write/?id=801&from=events`);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="ev_location"]').fill('[가짜] 4층 강의실');
      await next(page);
      await page.locator('[data-write-step="preview"]').waitFor();
      await next(page);
      await checked(page);
      const send = page.locator('[data-action="edit-request"]');
      await send.click();
      await settle(page);
      // 대괄호 글자는 한 번 더 누르면 보낸다
      if (!(await page.locator('[data-write-done="edit-request"]').count())) await send.click();
      await page.locator('[data-write-done="edit-request"]').waitFor();
      await settle(page);
      assert.match(await textOf(page.locator('[data-event-moved-text]')), /장소가 바뀝니다\. 신청자 2명에게 바뀐 내용을 따로 연락/, '보낸 화면에 신청자 연락 안내가 없음');
      await checkScreen(page, `수정 요청 보낸 뒤 연락 안내 ${width}`, width);
      await shot(page, `asked-moved-${width}`);
    });

    await scenario(`하루1225 ⑧ ⑩ ${width}px 본문을 직접 쓴 수업 살펴보기는 [다음]이 미리보기로 · 공개한 화면에 [사이트에서 보기]`, async () => {
      const page = await newPage(width);
      await fakeImages(page);
      await mock(page, ref, { admin: OWNER, tables: { posts: [lookRow(82, { body: '[이미지 1]' }), lookRow(83, { body: '[이미지 1]\n가짜 본문입니다.', author_id: OWNER.id })], post_sources: [] } });
      // 사진 자리만 있는 본문은 쓴 것이 아니다 — AI 만들기 걸음 그대로
      await page.goto(`${base}/admin/write/?id=82`);
      await page.locator('[data-write-step="info"]').waitFor();
      await next(page);
      await settle(page);
      assert.equal(await page.locator('[data-write-step]').first().getAttribute('data-write-step'), 'make');
      await page.goto(`${base}/admin/write/?id=83`);
      await page.locator('[data-write-step="info"]').waitFor();
      await next(page);
      await settle(page);
      assert.equal(await page.locator('[data-write-step]').first().getAttribute('data-write-step'), 'preview', '본문을 썼는데 만들기 걸음으로 되돌아감');
      await next(page);
      await checked(page);
      await page.locator('[data-photo-seen]').check();
      await pressTwice(page, page.locator('[data-action="publish"]'), () => page.locator('[data-write-done]').count());
      await page.locator('[data-write-done="published"]').waitFor();
      const view = page.locator('[data-action="view-site"]');
      assert.equal(await view.count(), 1, '공개한 글을 볼 길이 없음');
      assert.equal(await view.getAttribute('href'), '/songdo/stories/83/');
      await checkScreen(page, `공개한 화면 ${width}`, width);
      await shot(page, `published-${width}`);
    });
  }

  await scenario('하루1225 ⑪ 360px 총괄 새 공지: 직접 올린 사진도 확인해야 공개됨', async () => {
    const page = await newPage(360);
    await fakeFaces(page);
    await fakeImages(page);
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [], events: [], post_sources: [] }, keepInserts: true });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-write-step] [data-field="center_id"]').selectOption('songdo');
    await page.getByLabel(/제목(?! 얹지)/).fill('가짜 새 공지');
    await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('가짜 본문입니다.');
    await passMask(page, [(await fakePhotos()).empty]);
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    await next(page);
    await checked(page);
    const go = page.locator('[data-action="publish"]');
    const posted = () => log.filter((l) => l.method === 'POST' && l.table === 'posts').length;
    await pressTwice(page, go, async () => posted() > 0);
    assert.equal(posted(), 0, '새 글의 사진을 확인하지 않았는데 공개됨');
    await page.locator('[data-photo-review="none"] [data-photo-open]').click();
    await page.locator('[data-photo-big-close]').click();
    await page.locator('[data-photo-seen]').check();
    await pressTwice(page, go, async () => posted() > 0);
    assert.equal(posted(), 1, '확인을 마쳤는데 공개되지 않음');
  });

  await scenario('하루1225 ⑪ 360px 총괄 공개 글: 사진을 그대로 두면 묻지 않고, 새 사진을 더하면 확인해야 공개됨', async () => {
    const page = await newPage(360);
    await fakeFaces(page);
    await fakeImages(page);
    const row = lookRow(84, { status: 'published', published_at: '2026-12-16T00:00:00Z', body: '가짜 본문입니다.', template: null, category: '센터 이모저모' });
    row.template_data = { photo_checks: row.template_data.photo_checks };
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [row], post_sources: [] } });
    await page.goto(`${base}/admin/stories/#edit-84`);
    const go = page.locator('[data-action="fix-publish"]');
    await go.waitFor();
    assert.equal(await page.locator('[data-review-photos]').count(), 0, '공개된 사진 그대로인데 다시 물음');
    await passMask(page, [(await fakePhotos()).empty]);
    await pressTwice(page, go, async () => saves(log).length > 0);
    assert.equal(saves(log).length, 0, '새로 더한 사진을 확인하지 않았는데 공개됨');
    assert.equal(await page.locator('[data-review-photos]').count(), 1);
  });

  await scenario('하루1225 ⑨ 360px 로그인: 서버가 까닭을 알 수 없는 오류를 주면 "저장하지 못했습니다"가 아니라 권한 확인 실패로', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: null, oauth: { id: MANAGER.id, email: MANAGER.email }, functions: { claim: () => ({ http: 500, body: { error: 'unexpected failure' } }) } });
    await page.goto(`${base}/admin/login/`);
    await page.getByRole('button', { name: /Google/ }).click();
    await page.getByText(/못했습니다/).first().waitFor();
    const said = await textOf(page.getByText(/못했습니다/));
    assert.equal(said.trim(), '권한을 확인하지 못했습니다. 잠시 뒤 다시 로그인하세요.');
    await checkScreen(page, '로그인 권한 확인 실패 360', 360);
  });
}
