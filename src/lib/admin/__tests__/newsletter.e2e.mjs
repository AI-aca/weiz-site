/**
 * 글 만들기 · 소식지 입력(/admin/write/, editor/newsletter.ts) 가짜 응답 시험 — 실제 DB 에 쓰지 않는다(도구는 mock.mjs).
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI · npm run score:collect 의 editor-e2e 단계).
 *
 * - 운영실 처음부터 끝까지(360 · 1440): 달 고르기 → 공휴일 자동 · 정상수업/휴원 → 주차(겹침 · 달 밖 즉시 알림) → 일정 → 납부 → 소식 카드(표) →
 *   미리보기(방문자 소식지와 같은 그리기) → 확인 요청(소식지 자료 맞음) → 저장 값
 * - 1440: 달력 날짜를 눌러 그 날 일정 넣기
 * - 공휴일 있는 달(2027-05) · 없는 달(2027-04)
 * - 같은 센터 · 같은 달 소식지가 이미 있을 때 5가지 상태 · 원장님 · 저장 직전에 생긴 경우(23505)
 * - 일정 0건 · 30건, 달 바꾸기(넣은 일정이 있으면 묻고, 지우지 않음), 검사 막힘, 원장님 [공개], 이 기기 이어 하기, 돌려보낸 소식지 다시 요청
 * 시험 자료 글자에는 "[가짜]"를 붙인다. 오늘은 2026-12-07(한국)로 고정한다(달 목록이 날짜에 따라 바뀌지 않게).
 * 캡처: reports/write/nl-*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { checkBar, request, shot, stepNow } from './write.e2e.mjs';
import { newsletterWdScenarios } from './newsletter-wd.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'write');
const TODAY = new Date('2026-12-07T09:00:00+09:00');

/** 글 만들기 → 소식지 → 주요 정보 */
export async function openNl(page, base) {
  await page.clock.setFixedTime(TODAY);
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="newsletter"]').click();
  await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
}

export const month = (page) => page.locator('[data-nl-month]');
const fold = (page, key) => page.locator(`[data-nl-fold="${key}"]`);
async function openFold(page, key) {
  const f = fold(page, key);
  if ((await f.getAttribute('open')) === null) await f.locator('> summary').click();
}
async function pickHoliday(page, date, open) {
  await page.locator(`[data-nl-holiday="${date}"] label`, { hasText: open ? '정상수업' : '휴원' }).click();
}
async function addWeek(page, start, end) {
  await openFold(page, 'weeks');
  await page.locator('[data-nl-week-add]').click();
  const row = page.locator('[data-nl-week]').last();
  await row.locator('input[data-nl-field$="-start"]').fill(start);
  await row.locator('input[data-nl-field$="-end"]').fill(end);
}
/** 아래 목록(휴대폰 · PC 오른쪽 같은 목록)으로 일정 한 건 */
async function addEvent(page, e) {
  await openFold(page, 'events');
  await page.locator('[data-nl-event-add]').click();
  const row = page.locator('[data-nl-events] [data-nl-editing]');
  await row.locator('select[data-nl-field$="-kind"]').selectOption(e.kind);
  await row.locator('input[data-nl-field$="-start"]').fill(e.start);
  if (e.end) await row.locator('input[data-nl-field$="-end"]').fill(e.end);
  await row.locator('input[data-nl-field$="-title"]').fill(e.title);
  if (e.target) await row.locator('input[data-nl-field$="-target"]').fill(e.target);
  await row.locator('[data-nl-event-close]').click();
}
const postsOf = (log, method) => log.filter((l) => l.method === method && l.table === 'posts');

/** 소식지 한 줄(표에 미리 넣는 글) */
function nlRow(over = {}) {
  return {
    id: 61, type: 'notice', center_id: 'songdo', category: null, title: '2027년 5월 소식지', summary: '송도센터 5월 소식지 — 주요 일정 1건', body: '', images: [], attachments: [],
    cover_url: null, pinned: false, consent_confirmed: false, status: 'draft', published_at: null, updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-04T00:00:00Z',
    requested_at: null, reviewed_at: null, return_reason: null, template: 'newsletter', newsletter_month: '2027-05-01',
    template_data: {
      month: '2027-05', weeks: [], pay: null,
      holidays: [{ date: '2027-05-01', name: '노동절', open: true }, { date: '2027-05-05', name: '어린이날', open: false }, { date: '2027-05-13', name: '부처님 오신 날', open: false }],
      events: [{ start: '2027-05-20', end: '', kind: 'exam', title: '[가짜] 단원 평가', target: '', note: '' }],
      cards: [],
    },
    ...over,
  };
}

export async function newsletterScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1440]) {
    await scenario(`소식지 ${width}px 운영실: 달 · 공휴일 → 주차 → 일정 → 납부 → 소식 카드 → 미리보기 → 확인 요청`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await openNl(page, base);
      // 센터는 고정 글자, 제목 · 요약 칸 없음, 달은 고르기 전 빈 값(시안 예시 날짜를 기본값으로 쓰지 않음)
      assert.equal(await page.locator('[data-nl-center]').textContent(), '송도센터');
      assert.equal(await page.locator('[data-write-step] [data-field="title"]').count(), 0, '제목 칸이 있습니다');
      assert.equal(await page.locator('[data-write-step] [data-field="summary"]').count(), 0, '요약 칸이 있습니다');
      assert.equal(await month(page).inputValue(), '');
      const months = await month(page).locator('option').evaluateAll((os) => os.map((o) => o.value));
      assert.deepEqual([months[0], months[1], months.at(-1)], ['', '2026-11', '2027-12'], `달 목록: ${months.join(',')}`);
      await page.locator('[data-nl-pick-month]').waitFor();
      // 달 없이 다음 → 막힘 · 달 칸에 초점
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.getByText('달을 고르세요.', { exact: true }).first().waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-nl-month')), true);
      assert.equal(await stepNow(page), 'info');

      // 달 → 그 달 공휴일 자동(정상수업 · 휴원은 고르기 전 비어 있음)
      await month(page).selectOption('2027-05');
      await page.locator('[data-nl-holiday]').first().waitFor();
      assert.deepEqual(await page.locator('[data-nl-holiday]').evaluateAll((els) => els.map((e) => e.getAttribute('data-nl-holiday'))), ['2027-05-01', '2027-05-03', '2027-05-05', '2027-05-13']);
      assert.equal(await page.locator('[data-nl-holiday] input:checked').count(), 0, '정상수업 · 휴원이 미리 골라져 있습니다');
      assert.match(await page.locator('[data-nl-extra-holiday]').textContent(), /자료에 없는 휴일\(임시공휴일 · 센터 자체 휴원\)/);
      // 최종 걸어 보기 1222 G7: 고르지 않은 공휴일이 있으면 접힌 머리에 고를 날 수("자동으로 들어옴"이면 손댈 곳으로 보이지 않음)
      assert.equal(await page.locator('[data-nl-summary="holidays"]').textContent(), '4일 · 4일 정상수업 · 휴원 고르기');
      await pickHoliday(page, '2027-05-01', true);
      await pickHoliday(page, '2027-05-03', false);
      await pickHoliday(page, '2027-05-05', false);
      assert.equal(await page.locator('[data-nl-summary="holidays"]').textContent(), '4일 · 1일 정상수업 · 휴원 고르기');
      await pickHoliday(page, '2027-05-13', false);
      assert.equal(await page.locator('[data-nl-summary="holidays"]').textContent(), '4일 · 자동으로 들어옴');
      if (width === 1440) {
        // 휴원 날은 달력 칸이 검게
        assert.match((await page.locator('[data-nl-day="5"]').evaluate((b) => b.closest('td').className)) ?? '', /is-closed/);
      }
      await checkScreen(page, `소식지 달 · 공휴일 ${width}`, width);
      await shot(page, `nl-month-${width}.png`);

      // 주차: 빈 줄에서 시작(자동 나누기 없음), 겹침 · 달 밖은 넣는 즉시 알림
      await openFold(page, 'weeks');
      assert.equal(await page.locator('[data-nl-week]').count(), 0);
      assert.equal(await page.locator('[data-nl-summary="weeks"]').textContent(), '지정 안 함');
      await addWeek(page, '2027-05-03', '2027-05-08');
      await addWeek(page, '2027-05-06', '2027-05-12');
      await page.locator('[data-nl-week-problem]', { hasText: '1주차와 날짜가 겹칩니다' }).waitFor();
      await page.locator('[data-nl-week="2"] input[data-nl-field$="-start"]').fill('2027-05-10');
      await page.locator('[data-nl-week="2"] input[data-nl-field$="-end"]').fill('2027-05-15');
      await page.locator('[data-nl-week-problem]').waitFor({ state: 'detached' });
      await addWeek(page, '2027-05-31', '2027-06-04');
      await page.locator('[data-nl-week-problem]', { hasText: '소식지의 달(2027-05) 밖의 날짜입니다' }).waitFor();
      await page.locator('[data-nl-outside]').waitFor();
      await checkScreen(page, `소식지 주차 알림 ${width}`, width);
      await shot(page, `nl-weeks-${width}.png`);
      await page.getByRole('button', { name: '3주차 빼기' }).click();
      assert.equal(await page.locator('[data-nl-week-problem]').count(), 0);
      assert.equal(await page.locator('[data-nl-outside]').count(), 0);
      assert.equal(await page.locator('[data-nl-summary="weeks"]').textContent(), '2개 지정');

      // 일정: 한 건씩, 날짜 순으로 보임
      await addEvent(page, { kind: 'event', start: '2027-05-22', title: '[가짜] 학부모 상담 주간', end: '2027-05-26', target: '[가짜] 전 학년' });
      await addEvent(page, { kind: 'exam', start: '2027-05-11', title: '[가짜] 단원 평가' });
      assert.deepEqual(
        await page.locator('[data-nl-events] > [data-nl-event] .adm-card__title').allTextContents(),
        ['[가짜] 단원 평가', '[가짜] 학부모 상담 주간'],
        '날짜 순서',
      );
      // 고치기 → 다시 닫기
      await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-title"]').fill('[가짜] 단원 평가(수학)');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      assert.equal(await page.locator('[data-nl-summary="events"]').textContent(), '2건');
      if (width === 1440) {
        // 달력에서 넣기: 날짜를 누르면 오른쪽에 그 날 칸 → + 이 날에 일정 넣기
        await page.locator('[data-nl-day="14"]').click();
        const panel = page.locator('[data-nl-daypanel="14"]');
        await panel.waitFor();
        assert.match(await panel.locator('h2').textContent(), /5월 14일\(금\) · 일정 0건/);
        await panel.locator('[data-nl-day-add]').click();
        await panel.locator('select[data-nl-field$="-kind"]').selectOption('term');
        await panel.locator('input[data-nl-field$="-title"]').fill('[가짜] 여름 특강 개강');
        assert.match(await page.locator('[data-nl-day="14"]').textContent(), /여름 특강 개강/);
        assert.equal(await page.locator('[data-nl-day="14"]').getAttribute('aria-pressed'), 'true');
      } else {
        await addEvent(page, { kind: 'term', start: '2027-05-14', title: '[가짜] 여름 특강 개강' });
      }
      // 30자 넘는 대상 등은 칸이 막는다(maxlength) — 칸 개수만 확인
      await checkScreen(page, `소식지 일정 ${width}`, width);
      await shot(page, `nl-events-${width}.png`);

      // 수강료 납부
      await openFold(page, 'pay');
      assert.equal(await page.locator('[data-nl-summary="pay"]').textContent(), '넣지 않음');
      await page.locator('[data-nl-field="pay-start"]').fill('2027-05-24');
      await page.locator('[data-nl-field="pay-end"]').fill('2027-05-28');
      await page.locator('[data-nl-field="pay-text"]').fill('[가짜] 6월 수강료 납부');
      assert.equal(await page.locator('[data-nl-summary="pay"]').textContent(), '5월 24일–28일');

      // 소식 카드: 제목 · 기간 · 대상 · 설명 · 표, 순서 바꾸기
      await openFold(page, 'cards');
      await page.locator('[data-nl-card-add]').click();
      let card = page.locator('[data-nl-cards] [data-nl-editing]');
      await card.locator('[data-nl-field="c0-title"]').fill('[가짜] 여름 특강 안내');
      await card.locator('[data-nl-field="c0-period"]').fill('7월 첫 주부터');
      await card.locator('[data-nl-field="c0-target"]').fill('[가짜] 중1~중3');
      await card.locator('[data-nl-field="c0-desc"]').fill('[가짜] 설명 문장입니다.');
      await card.locator('[data-nl-card-table-add]').click();
      const table = card.locator('[data-nl-card-table]');
      await table.locator('[data-table-cell="h-0"]').fill('반');
      await table.locator('[data-table-cell="h-1"]').fill('시간');
      await table.locator('[data-table-cell="0-0"]').fill('[가짜] 중1');
      await table.locator('[data-table-cell="0-1"]').fill('16:00');
      await checkScreen(page, `소식지 소식 카드 ${width}`, width);
      await shot(page, `nl-cards-${width}.png`);
      await card.locator('[data-nl-card-close]').click();
      await page.locator('[data-nl-card-add]').click();
      card = page.locator('[data-nl-cards] [data-nl-editing]');
      await card.locator('[data-nl-field="c1-title"]').fill('[가짜] 독서 노트');
      await card.locator('[data-nl-card-up]').click();
      assert.deepEqual(await page.locator('[data-nl-cards] > [data-nl-card]').evaluateAll((els) => els.map((e) => e.querySelector('legend, .adm-card__title')?.textContent)), ['소식 01', '02 [가짜] 여름 특강 안내']);
      await page.locator('[data-nl-cards] [data-nl-editing] [data-nl-card-close]').click();
      assert.equal(await page.locator('[data-nl-summary="cards"]').textContent(), '2개');
      assert.equal(await page.locator('[data-nl-problems] [data-nl-problem]').count(), 0, '맞지 않는 곳이 남았습니다');
      await checkBar(page, `소식지 주요 정보 ${width}`, width, height);
      await page.getByRole('button', { name: '다음', exact: true }).click();

      // 3. 미리보기: 방문자 소식지와 같은 그리기 · 제목 · 요약은 자동
      await page.locator('[data-write-step="preview"]').waitFor();
      const frame = page.frameLocator('[data-preview-frame]');
      await frame.locator('h1', { hasText: '2027년 5월 소식지' }).waitFor();
      await frame.locator('.post-nl-cal').first().waitFor();
      assert.match(await frame.locator('body').textContent(), /여름 특강 개강/);
      assert.equal(await page.locator('[data-nl-auto-title]').textContent(), '2027년 5월 소식지');
      assert.equal(await page.locator('[data-nl-auto-summary]').textContent(), '송도센터 2027년 5월 소식지 — 주요 일정 3건');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').count(), 0);
      assert.equal(await page.getByRole('button', { name: '다시 만들기' }).count(), 0);
      if (width === 1440) {
        await page.locator('[data-preview-width="100%"]').click();
        await page.locator('[data-preview-pane] .adm-preview-wrap[data-scaled]').waitFor();
        await page.waitForTimeout(300);
        await shot(page, 'nl-preview-pc-1440.png');
        await page.locator('[data-preview-width="390px"]').click();
      }
      await checkScreen(page, `소식지 미리보기 ${width}`, width);
      await checkBar(page, `소식지 미리보기 ${width}`, width, height);
      await page.waitForTimeout(300);
      await shot(page, `nl-preview-${width}.png`);
      await page.getByRole('button', { name: '다음', exact: true }).click();

      // 4. 확인 요청: 소식지 자료 맞음 + 금지 표현 · 개인정보 · 대괄호
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      const tpl = page.locator('[data-check-kind="template"]');
      assert.equal(await tpl.getAttribute('data-state'), 'done');
      assert.equal(await tpl.locator('.adm-progress__t').textContent(), '소식지 자료 맞음');
      assert.equal(await page.locator('[data-check-kind="banned"]').getAttribute('data-state'), 'done');
      assert.equal(await page.locator('[data-check-kind="privacy"]').getAttribute('data-state'), 'done');
      assert.equal(await page.getByRole('button', { name: '공개', exact: true }).count(), 0);
      await checkScreen(page, `소식지 확인 요청 ${width}`, width);
      await checkBar(page, `소식지 확인 요청 ${width}`, width, height);
      await shot(page, `nl-request-${width}.png`);
      await request(page);
      const post = postsOf(log, 'POST')[0].body;
      assert.equal(post.template, 'newsletter');
      assert.equal(post.type, 'notice');
      assert.equal(post.status, 'pending');
      assert.equal(post.center_id, 'songdo');
      assert.equal(post.newsletter_month, '2027-05-01');
      assert.equal(post.title, '2027년 5월 소식지');
      assert.equal(post.summary, '송도센터 2027년 5월 소식지 — 주요 일정 3건');
      const d = post.template_data;
      assert.equal(d.month, '2027-05');
      assert.deepEqual(d.holidays.map((x) => [x.date, x.open]), [['2027-05-01', true], ['2027-05-03', false], ['2027-05-05', false], ['2027-05-13', false]]);
      assert.deepEqual(d.weeks, [{ start: '2027-05-03', end: '2027-05-08' }, { start: '2027-05-10', end: '2027-05-15' }]);
      assert.deepEqual(d.events.map((e) => [e.start, e.end, e.kind, e.title]).sort(), [
        ['2027-05-11', '', 'exam', '[가짜] 단원 평가(수학)'],
        ['2027-05-14', '', 'term', '[가짜] 여름 특강 개강'],
        ['2027-05-22', '2027-05-26', 'event', '[가짜] 학부모 상담 주간'],
      ]);
      assert.deepEqual(d.pay, { start: '2027-05-24', end: '2027-05-28', text: '[가짜] 6월 수강료 납부' });
      assert.deepEqual(d.cards.map((c) => c.title), ['[가짜] 독서 노트', '[가짜] 여름 특강 안내']);
      assert.deepEqual(d.cards[1].table, { head: ['반', '시간'], rows: [['[가짜] 중1', '16:00']] });
      await page.locator('[data-write-done="pending"]').waitFor();
      assert.match(page.url(), /\/admin\/write\/\?id=501$/);
      await shot(page, `nl-done-${width}.png`);
      assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).length), 0, '보관본이 남았습니다');
    });
  }

  await scenario('소식지: 공휴일 없는 달(2027-04)은 "든 날이 없습니다" · 일정 0건으로 확인 요청', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await month(page).selectOption('2027-04');
    await page.locator('[data-nl-no-holiday="none"]').waitFor();
    assert.equal(await page.locator('[data-nl-holiday]').count(), 0);
    assert.equal(await page.locator('[data-nl-summary="holidays"]').textContent(), '0일 · 자동으로 들어옴');
    await page.locator('[data-nl-no-event]').waitFor();
    // 4월 → 5월: 고른 공휴일 · 넣은 일정이 없으니 묻지 않고 바뀌고 공휴일이 들어온다
    await month(page).selectOption('2027-05');
    await page.locator('[data-nl-holiday="2027-05-05"]').waitFor();
    await month(page).selectOption('2027-04');
    await page.locator('[data-nl-no-holiday="none"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.frameLocator('[data-preview-frame]').locator('h1', { hasText: '2027년 4월 소식지' }).waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await request(page);
    const post = postsOf(log, 'POST')[0].body;
    assert.equal(post.newsletter_month, '2027-04-01');
    assert.deepEqual([post.template_data.events, post.template_data.holidays, post.template_data.pay], [[], [], null]);
    assert.equal(post.summary, '송도센터 2027년 4월 소식지 — 주요 일정 0건');
  });

  await scenario('소식지 360px: 이름이 날짜 글자와 같은 공휴일("1월 1일")은 관리 화면 · 미리보기 모두 날짜를 두 번 적지 않음', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await month(page).selectOption('2027-01');
    await page.locator('[data-nl-holiday="2027-01-01"]').waitFor();
    // 관리 화면: "1월 1일(금) 1월 1일" 이 아니라 날짜 한 번
    assert.equal((await page.locator('[data-nl-holiday="2027-01-01"] .adm-nl-holi__t').textContent())?.trim(), '1월 1일(금)');
    await pickHoliday(page, '2027-01-01', false);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    const frame = page.frameLocator('[data-preview-frame]');
    await frame.locator('h1', { hasText: '2027년 1월 소식지' }).waitFor();
    const text = (await frame.locator('body').innerText()).replace(/\s+/g, ' ');
    assert.ok(!text.includes('1월 1일(금) 1월 1일'), text);
    assert.deepEqual(await frame.locator('.post-nl-ag__t').allTextContents(), ['공휴일']);
  });

  await scenario('소식지: 일정이 있는데 달을 바꾸면 묻고(취소하면 그대로), 바꿔도 지우지 않고 "달 밖" 알림 → 모두 빼기', async () => {
    const dialogs = [];
    let answer = false;
    const page = await newPage(360, {
      onDialog: (d) => {
        dialogs.push(d.message());
        return answer ? d.accept() : d.dismiss();
      },
    });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await month(page).selectOption('2027-05');
    await pickHoliday(page, '2027-05-05', false);
    await addEvent(page, { kind: 'exam', start: '2027-05-20', title: '[가짜] 단원 평가' });
    // 취소 → 5월 그대로
    await month(page).selectOption('2027-06');
    assert.equal(dialogs.length, 1, '묻지 않았습니다');
    assert.match(dialogs[0], /지우지 않고 남겨 둡니다/);
    assert.match(dialogs[0], /공휴일은 2027년 6월 것으로 바뀝니다/);
    assert.equal(await month(page).inputValue(), '2027-05');
    assert.equal(await page.locator('[data-nl-holiday="2027-05-05"] input:checked').count(), 1);
    // 확인 → 6월, 일정은 남고 달 밖 알림
    answer = true;
    await month(page).selectOption('2027-06');
    assert.equal(await month(page).inputValue(), '2027-06');
    assert.equal(await page.locator('[data-nl-events] > [data-nl-event]').count(), 1, '일정이 말없이 지워졌습니다');
    await page.locator('[data-nl-outside="1"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.getByText('소식지 자료를 고치세요', { exact: false }).first().waitFor();
    assert.equal(await stepNow(page), 'info');
    await checkScreen(page, '소식지 달 밖 360', 360);
    await shot(page, 'nl-outside-360.png');
    await page.locator('[data-nl-drop-outside]').click();
    assert.match(dialogs.at(-1), /되돌릴 수 없습니다/);
    await page.locator('[data-nl-outside]').waitFor({ state: 'detached' });
    assert.equal(await page.locator('[data-nl-events] > [data-nl-event]').count(), 0);
    assert.equal(postsOf(log, 'POST').length, 0);
  });

  for (const width of [360, 1440]) {
    await scenario(`소식지 ${width}px: 일정은 모두 2월인데 달이 12월 — 임시저장 전에 되묻고, 바꾸면 2월 · 그대로면 12월로 저장(실제 시험 12-23)`, async () => {
      for (const change of [true, false]) {
        const page = await newPage(width, { onDialog: (d) => d.accept() });
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        await openNl(page, base);
        await month(page).selectOption('2027-02');
        await addEvent(page, { kind: 'exam', start: '2027-02-20', title: '[가짜] 단원 평가' });
        await addEvent(page, { kind: 'event', start: '2027-02-27', title: '[가짜] 발표회' });
        await month(page).selectOption('2027-12');
        assert.equal(await page.locator('[data-nl-outside] [data-nl-month-change]').count(), 1, '달 밖 상자에 [2월로 바꾸기]가 없음');
        await page.locator('[data-action="draft"]').first().click();
        const ask = page.locator('[data-nl-month-ask="2027-02"]');
        await ask.waitFor();
        assert.match(await ask.textContent(), /일정이 모두 2월입니다\. 소식지 달을 2월로 바꿀까요\?/);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'nl-month-ask-h');
        assert.equal(postsOf(log, 'POST').length, 0, '묻기 전에 저장함');
        if (change) {
          await checkScreen(page, `소식지 달 물음 ${width}`, width);
          await shot(page, `nl-month-ask-${width}.png`);
        }
        await ask.locator(change ? '[data-nl-month-change]' : '[data-nl-month-keep]').click();
        await page.waitForFunction(() => /[?&]id=\d+/.test(location.search));
        const sent = postsOf(log, 'POST');
        assert.equal(sent.length, 1);
        assert.equal(sent[0].body.newsletter_month, change ? '2027-02-01' : '2027-12-01');
        assert.equal(sent[0].body.template_data.month, change ? '2027-02' : '2027-12');
        assert.equal(sent[0].body.template_data.events.length, 2, '일정이 빠짐');
        if (!change) {
          // 한 번 답한 것은 다시 묻지 않는다
          await page.locator('[data-action="draft"]').first().click();
          await page.waitForFunction(() => document.querySelector('[data-admin-toast]')?.textContent.includes('임시저장'));
          assert.equal(await page.locator('[data-nl-month-ask]').count(), 0, '답했는데 다시 물음');
        }
      }
    });
  }

  // 같은 센터 · 같은 달 소식지가 이미 있을 때(운영실): 새로 만들지 않음 · 그 글 열기 · 임시저장도 막힘(유일 색인 오류로 끝나지 않게)
  const EXIST = [
    { kind: 'draft', row: {}, label: '임시저장', text: /이어서 고칩니다/ },
    { kind: 'returned', row: { return_reason: '[가짜] 날짜 확인', requested_at: '2026-12-04T01:00:00Z', reviewed_at: '2026-12-05T00:00:00Z' }, label: '돌려보냄', text: /고친 뒤 다시 확인 요청합니다/ },
    { kind: 'unpublished', row: { published_at: '2026-12-01T00:00:00Z' }, label: '내린 글', text: /이어서 고칩니다/ },
    { kind: 'pending', row: { status: 'pending', requested_at: '2026-12-05T01:00:00Z' }, label: '확인 대기', text: /새로 만들 수 없습니다\. .*요청을 취소/ },
    { kind: 'published', row: { status: 'published', published_at: '2026-12-01T00:00:00Z' }, label: '공개', text: /새로 만들 수 없습니다\. .*총괄 관리자만 고칠 수 있습니다/ },
  ];
  for (const e of EXIST) {
    await scenario(`소식지: 같은 달 소식지가 이미 있음(${e.label}) — 안내 · 다음 · 임시저장 막힘 · [그 소식지 열기]`, async () => {
      const width = e.kind === 'pending' ? 1440 : 360;
      const page = await newPage(width);
      const tables = { posts: [nlRow(e.row), nlRow({ id: 62, center_id: 'cheongna' }), nlRow({ id: 63, newsletter_month: '2027-04-01', template_data: { ...nlRow().template_data, month: '2027-04', holidays: [], events: [] } })] };
      const log = await mock(page, ref, { admin: MANAGER, tables });
      await openNl(page, base);
      await month(page).selectOption('2027-04');
      await page.locator('[data-nl-exists]').waitFor();
      await month(page).selectOption('2027-06');
      await page.locator('[data-nl-exists]').waitFor({ state: 'detached' });
      await month(page).selectOption('2027-05');
      const box = page.locator(`[data-nl-exists="${e.kind}"]`);
      await box.waitFor();
      assert.match(await box.textContent(), new RegExp(`송도센터 2027년 5월 소식지가 이미 있습니다\\(${e.label}\\)`));
      assert.match(await box.textContent(), e.text);
      assert.equal(await box.locator('[data-nl-exists-open]').getAttribute('href'), '/admin/write/?id=61');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.getByText('2027년 5월 소식지가 이미 있습니다. 새로 만들 수 없습니다. 위의 [그 소식지 열기]로 그 글을 여세요.', { exact: false }).first().waitFor();
      assert.equal(await stepNow(page), 'info');
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('2027년 5월 소식지가 이미 있습니다. 새로 만들 수 없습니다. 위의 [그 소식지 열기]로 그 글을 여세요.', { exact: false }).first().waitFor();
      assert.equal(postsOf(log, 'POST').length + postsOf(log, 'PATCH').length, 0, '같은 달인데 저장 요청이 갔습니다');
      if (e.kind === 'pending' || e.kind === 'returned') {
        await checkScreen(page, `같은 달 ${e.label} ${width}`, width);
        await shot(page, `nl-exists-${e.kind}-${width}.png`);
      }
      await box.locator('[data-nl-exists-open]').click();
      // 공개된 글은 글 만들기 화면이 아니라 목록의 글쓰기 화면(운영실은 내리기만)으로 넘어간다
      if (e.kind === 'published') await page.waitForURL(/\/admin\/notices\/#edit-61$/);
      else await page.waitForURL(/\?id=61$/);
      if (e.kind === 'draft' || e.kind === 'returned' || e.kind === 'unpublished') {
        await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
        assert.equal(await month(page).inputValue(), '2027-05');
        // 자기 글은 "이미 있음"으로 보이지 않는다
        await page.waitForTimeout(300);
        assert.equal(await page.locator('[data-nl-exists]').count(), 0, '자기 글을 이미 있는 글로 봅니다');
      }
    });
  }

  await scenario('소식지 360px: 같은 달 소식지가 360 화면에도 · 360 · 1440 캡처(확인 대기)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [nlRow({ status: 'pending', requested_at: '2026-12-05T01:00:00Z' })] } });
    await openNl(page, base);
    await month(page).selectOption('2027-05');
    await page.locator('[data-nl-exists="pending"]').waitFor();
    await checkScreen(page, '같은 달 확인 대기 360', 360);
    await shot(page, 'nl-exists-pending-360.png');
  });

  await scenario('소식지: 저장 직전에 다른 기기가 같은 달을 만들었으면(23505) 오류 문구 대신 안내 · 쓰던 내용은 이 기기에', async () => {
    const page = await newPage(390);
    const tables = { posts: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables });
    // 찾을 때는 없고(빈 목록) 저장할 때는 있는 경우: 찾기 응답만 빈 목록으로 덮는다
    let hide = true;
    await page.route(
      (u) => u.pathname.endsWith('/rest/v1/posts') && u.searchParams.has('template'),
      (route) => (hide && route.request().method() === 'GET' ? route.fulfill({ json: [] }) : route.fallback()),
    );
    await openNl(page, base);
    await month(page).selectOption('2027-04');
    tables.posts.push(nlRow({ id: 71, newsletter_month: '2027-04-01' }));
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.locator('[data-post-error]:not([hidden]), [data-field-error]').getByText('쓰던 내용은 이 기기에 남아 있습니다', { exact: false }).first().waitFor();
    assert.equal(await page.getByText('duplicate key', { exact: false }).count(), 0, 'DB 오류 문구가 보입니다');
    assert.equal(postsOf(log, 'POST').length, 1);
    hide = false;
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.locator('[data-nl-exists="draft"]').waitFor();
    assert.equal(postsOf(log, 'POST').length, 1, '있는 줄을 알고도 저장 요청이 갔습니다');
    assert.ok(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('weiz.admin.draft'))), '이 기기 보관본이 없습니다');
  });

  await scenario('소식지 원장님: 센터 고르기(통합 없음) · 다른 센터 같은 달은 됨 · 공개된 같은 달은 "[그 소식지 열기]로 … 고친 뒤 [고쳐서 공개]" · 마지막 [공개]', async () => {
    const page = await newPage(1440);
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [nlRow({ status: 'published', published_at: '2026-12-01T00:00:00Z' })] } });
    await openNl(page, base);
    const center = page.locator('[data-write-step] [data-field="center_id"]');
    await center.waitFor();
    const names = await center.locator('option').allTextContents();
    assert.ok(!names.some((x) => x.startsWith('통합')), `통합이 있습니다: ${names}`);
    await center.selectOption('songdo');
    await month(page).selectOption('2027-05');
    const box = page.locator('[data-nl-exists="published"]');
    await box.waitFor();
    assert.match(await box.textContent(), /\[그 소식지 열기\]로 그 글을 열어 고친 뒤 \[고쳐서 공개\]합니다/);
    await center.selectOption('cheongna');
    await box.waitFor({ state: 'detached' });
    await pickHoliday(page, '2027-05-01', true);
    await pickHoliday(page, '2027-05-03', false);
    await pickHoliday(page, '2027-05-05', false);
    await pickHoliday(page, '2027-05-13', false);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check="ok"]').waitFor();
    assert.equal(await page.getByRole('button', { name: '확인 요청', exact: true }).count(), 0);
    await request(page, '공개');
    const post = postsOf(log, 'POST')[0].body;
    assert.equal(post.status, 'published');
    assert.equal(post.center_id, 'cheongna');
    assert.equal(post.summary, '청라센터 2027년 5월 소식지 — 주요 일정 0건');
    await page.getByText('공개했습니다', { exact: true }).waitFor();
  });

  for (const width of [360, 1440]) {
    await scenario(`소식지 ${width}px: 일정 30건 — 목록 · 달력 · 미리보기 · 확인 요청`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      const kinds = ['closed', 'exam', 'event', 'term', 'pay'];
      const events = Array.from({ length: 30 }, (_, i) => ({ start: `2027-04-${String(30 - i).padStart(2, '0')}`, end: '', kind: kinds[i % 5], title: `[가짜] 일정 ${30 - i}`, target: '', note: '' }));
      const row = nlRow({ id: 81, newsletter_month: '2027-04-01', template_data: { month: '2027-04', weeks: [], pay: null, holidays: [], events, cards: [] } });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row] } });
      await page.clock.setFixedTime(TODAY);
      await page.goto(`${base}/admin/write/?id=81`);
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      assert.equal(await page.locator('[data-nl-summary="events"]').textContent(), '30건');
      const titles = await page.locator('[data-nl-events] > [data-nl-event] .adm-card__title').allTextContents();
      assert.equal(titles.length, 30);
      assert.deepEqual([titles[0], titles[29]], ['[가짜] 일정 1', '[가짜] 일정 30'], '날짜 순서');
      if (width === 1440) assert.match(await page.locator('[data-nl-day="30"]').textContent(), /일정 30/);
      await checkScreen(page, `일정 30건 ${width}`, width);
      await checkBar(page, `일정 30건 ${width}`, width, height);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.frameLocator('[data-preview-frame]').locator('.post-nl-cal').first().waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const patch = postsOf(log, 'PATCH').at(-1).body;
      assert.equal(patch.status, 'pending');
      assert.equal(patch.template_data.events.length, 30);
      assert.equal(patch.summary, '송도센터 2027년 4월 소식지 — 주요 일정 30건');
    });
  }

  for (const width of [360, 1440]) {
    await scenario(`소식지 ${width}px: 자동 검사에 막힘(일정 내용에 전화번호) — 요청을 보내지 않음`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await openNl(page, base);
      await month(page).selectOption('2027-04');
      await addEvent(page, { kind: 'event', start: '2027-04-10', title: '문의 010-1234-5678' });
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check="blocked"]').waitFor();
      assert.equal(await page.locator('[data-check-kind="privacy"]').getAttribute('data-state'), 'bad');
      assert.equal(await page.locator('[data-check-kind="template"]').getAttribute('data-state'), 'done');
      await page.getByRole('button', { name: '확인 요청', exact: true }).click();
      await page.getByText('자동 검사에 걸려 확인 요청하지 않았습니다.', { exact: false }).waitFor();
      assert.equal(postsOf(log, 'POST').length, 0, '막혔는데 저장 요청이 갔습니다');
      await checkBar(page, `소식지 검사 막힘 ${width}`, width, height);
      await shot(page, `nl-blocked-${width}.png`);
    });
  }

  await scenario('소식지 360px: 자료가 틀리면(공휴일 안 고름 · 일정 내용 빈 칸) 확인 요청 걸음에 "맞지 않는 곳 N건" · 요청 안 감 · 임시저장은 됨', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await month(page).selectOption('2027-05');
    await openFold(page, 'events');
    await page.locator('[data-nl-event-add]').click();
    await page.locator('[data-nl-events] [data-nl-editing] select').selectOption('exam');
    await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-start"]').fill('2027-05-20');
    // 다음 → 막힘 · 첫 문제 칸(공휴일)에 초점
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-nl-problems][data-state="bad"]').waitFor();
    assert.match(await page.locator('[data-nl-problems]').textContent(), /맞지 않는 곳 5건/); // 공휴일 4일(5/1 · 5/3 대체공휴일 · 5/5 · 5/13) 안 고름 + 일정 내용 빈 칸
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-nl-holiday-open')), 'open');
    // 임시저장은 됨
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
    const saved = postsOf(log, 'POST')[0].body;
    assert.equal(saved.status, 'draft');
    assert.equal(saved.template_data.holidays[0].open, null);
    await shot(page, 'nl-problems-360.png');
  });

  await scenario('소식지: 이 기기에 이어 하기(달 · 공휴일 · 일정이 그대로)', async () => {
    const page = await newPage(390);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await month(page).selectOption('2027-05');
    await pickHoliday(page, '2027-05-05', false);
    await addEvent(page, { kind: 'event', start: '2027-05-08', title: '[가짜] 어버이날 편지 쓰기' });
    await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
    await page.reload();
    await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
    await page.locator('[data-resume]').waitFor();
    assert.equal(await month(page).inputValue(), '2027-05');
    assert.equal(await page.locator('[data-nl-holiday="2027-05-05"] input[value="closed"]').isChecked(), true);
    assert.deepEqual(await page.locator('[data-nl-events] .adm-card__title').allTextContents(), ['[가짜] 어버이날 편지 쓰기']);
    assert.equal(postsOf(log, 'POST').length, 0);
  });

  for (const width of [360, 1440]) {
    await scenario(`소식지 ${width}px: 돌려보낸 소식지 — 사유 · 주요 정보부터 → 고쳐서 다시 확인 요청`, async () => {
      const page = await newPage(width);
      const row = nlRow({ id: 91, return_reason: '[가짜] 단원 평가 날짜를 확인해 주세요', requested_at: '2026-12-04T01:00:00Z', reviewed_at: '2026-12-05T00:00:00Z' });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row] } });
      await page.clock.setFixedTime(TODAY);
      await page.goto(`${base}/admin/write/?id=91`);
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      assert.match(await page.locator('[data-return-reason]').textContent(), /단원 평가 날짜를 확인해 주세요/);
      await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-start"]').fill('2027-05-21');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const patch = postsOf(log, 'PATCH').at(-1);
      assert.equal(patch.body.status, 'pending');
      assert.equal(patch.body.template, undefined, '고칠 때 template 칸을 보냈습니다');
      assert.equal(patch.body.template_data.events[0].start, '2027-05-21');
      assert.ok(patch.search.includes('updated_at=eq.'));
      await page.locator('[data-write-done="pending"]').waitFor();
    });
  }

  // ── 4단계-다 채점(docs/quality/2026-12-07-stage4c.md) R2 · R3 · R4 · R5 · R6 · R7 · R8 · R11 ──────────────

  // R6: 채점 탐침(2026-12-07-stage4c-probe-r6.mjs) — 글쓰기 화면 주소로 자료가 맞지 않는 임시저장 소식지를 열어 원장님 [공개]
  await scenario('소식지 R6: 글쓰기 화면 주소(#edit-61)로 맞지 않는 소식지를 열어도 [공개]로 공개되지 않는다(글 만들기 화면 · 같은 관문)', async () => {
    const page = await newPage(390);
    const bad = nlRow({
      summary: '',
      template_data: { month: '2027-05', weeks: [], pay: null, holidays: [{ date: '2027-05-05', name: '어린이날', open: null }], events: [{ start: '2027-06-20', end: '', kind: 'exam', title: '달 밖 일정', target: '', note: '' }], cards: [] },
    });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [bad] } });
    await page.clock.setFixedTime(TODAY);
    await page.goto(`${base}/admin/notices/#edit-61`);
    await page.waitForURL(/\/admin\/write\/\?id=61$/);
    await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
    // 탐침처럼 [공개] · [고쳐서 공개]를 두 번 눌러 본다(이 걸음에는 없음)
    for (let k = 0; k < 2; k += 1) await page.getByRole('button', { name: /^공개$|고쳐서 공개/ }).first().click({ timeout: 1000 }).catch(() => {});
    // 끝 걸음까지 가려 해도 막힘
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.getByText('소식지 자료를 고치세요', { exact: false }).first().waitFor();
    assert.equal(await stepNow(page), 'info');
    assert.equal(postsOf(log, 'PATCH').filter((l) => l.body.status === 'published').length, 0, '맞지 않는 소식지가 공개되었습니다');
  });

  await scenario('소식지 R6: 확인 대기 화면 [공개]도 같은 관문 — 맞지 않는 소식지는 공개하지 않음', async () => {
    const page = await newPage(1440);
    const bad = nlRow({ status: 'pending', requested_at: '2026-12-05T01:00:00Z', template_data: { ...nlRow().template_data, events: [{ start: '2027-06-20', end: '', kind: 'exam', title: '[가짜] 달 밖 일정', target: '', note: '' }] } });
    const tables = { posts: [bad], events: [], results: [] };
    const log = await mock(page, ref, { admin: OWNER, tables, counts: { posts: (q) => (q.includes('status=eq.pending') ? 1 : 0), events: 0, results: 0, inquiries: 0 }, filterState: true });
    await page.goto(`${base}/admin/review/#post-61`);
    await page.locator('[data-review-template="bad"]').waitFor();
    // 대괄호 글자("[가짜]")는 한 번 더 누르면 지나가고, 그 다음 틀 자료 관문에서 막힌다
    await page.locator('[data-post-actions] [data-action="publish"]').click();
    await page.locator('[data-post-actions] [data-action="publish"]').click();
    await page.getByText('틀 자료를 고친 뒤 공개하세요', { exact: false }).waitFor();
    assert.equal(postsOf(log, 'PATCH').length, 0, '맞지 않는 소식지가 공개되었습니다');
  });

  // R2: 원장님이 공개된 소식지를 내리지 않고 소식지 입력 조각으로 고쳐 [고쳐서 공개](글쓰기 화면과 같은 이름 — 예전 [저장], 항목 9)
  for (const width of [360, 1440]) {
    await scenario(`소식지 R2 ${width}px 원장님: 공개 소식지 목록 [수정] → 소식지 입력 → 일정 날짜 고치기 → 미리보기 → [고쳐서 공개](검사 · 자료 검증) — 공개 그대로`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      const pub = nlRow({ status: 'published', published_at: '2026-12-01T00:00:00Z', reviewed_at: '2026-12-01T00:00:00Z' });
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [pub] } });
      await page.clock.setFixedTime(TODAY);
      await page.goto(`${base}/admin/notices/`);
      await page.locator('[data-post-id="61"] a', { hasText: '고치기' }).click();
      await page.waitForURL(/\/admin\/write\/\?id=61$/);
      await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
      assert.equal(await stepNow(page), 'info');
      assert.equal(await page.getByRole('button', { name: '임시저장' }).count(), 0, '공개 소식지에 임시저장(=내리기) 버튼');
      assert.equal(await page.locator('[data-write-step] [data-field="center_id"]').inputValue(), 'songdo');
      await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
      await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-start"]').fill('2027-05-21');
      await page.locator('[data-nl-events] [data-nl-editing] [data-nl-event-close]').click();
      await checkScreen(page, `원장님 공개 소식지 고치기 ${width}`, width);
      await checkBar(page, `원장님 공개 소식지 고치기 ${width}`, width, height);
      await shot(page, `nl-owner-fix-info-${width}.png`);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.frameLocator('[data-preview-frame]').locator('.post-nl-cal').first().waitFor();
      assert.equal(await page.getByRole('button', { name: '임시저장' }).count(), 0);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
      assert.equal(await page.locator('[data-check-kind="template"]').getAttribute('data-state'), 'done');
      assert.equal(await page.getByRole('button', { name: '공개', exact: true }).count(), 0);
      await checkScreen(page, `원장님 공개 소식지 저장 ${width}`, width);
      await checkBar(page, `원장님 공개 소식지 저장 ${width}`, width, height);
      await shot(page, `nl-owner-fix-save-${width}.png`);
      // 마지막 단추 이름: 글쓰기 화면 · 확인 대기 화면과 같은 [고쳐서 공개](예전 [저장]이 남지 않음)
      assert.equal(await page.locator('[data-post-actions] button', { hasText: /^저장$/ }).count(), 0, '[저장] 단추가 남았습니다');
      await request(page, '고쳐서 공개');
      const patch = postsOf(log, 'PATCH').at(-1);
      assert.equal(patch.body.status, 'published');
      assert.equal(patch.body.template, undefined);
      assert.equal(patch.body.title, '2027년 5월 소식지');
      assert.equal(patch.body.template_data.events[0].start, '2027-05-21');
      assert.equal(patch.body.newsletter_month, '2027-05-01');
      await page.getByText('고쳐서 공개했습니다', { exact: true }).waitFor();
      assert.equal(postsOf(log, 'PATCH').filter((l) => l.body.status === 'draft').length, 0, '내린 적이 있습니다');
      await shot(page, `nl-owner-fix-done-${width}.png`);
    });
  }

  // 2차: 원장님 공개 소식지 고치기에도 글쓰기 화면(공개 글 [내리기] [고쳐서 공개])과 같은 [내리기]
  await scenario('소식지 R2 360px 원장님 공개 소식지: 마지막 걸음에 [내리기] → 묻고 임시저장으로(상태만 바꿈)', async () => {
    const dialogs = [];
    const page = await newPage(360, { onDialog: (d) => { dialogs.push(d.message()); d.accept(); } });
    const pub = nlRow({ status: 'published', published_at: '2026-12-01T00:00:00Z', reviewed_at: '2026-12-01T00:00:00Z' });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [pub] } });
    await page.clock.setFixedTime(TODAY);
    await page.goto(`${base}/admin/write/?id=61`);
    await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    const down = page.locator('[data-post-actions] [data-action="unpublish"]');
    assert.equal(await down.textContent(), '내리기');
    await checkScreen(page, '원장님 공개 소식지 내리기 360', 360);
    await checkBar(page, '원장님 공개 소식지 내리기 360', 360, 844);
    await shot(page, 'nl-owner-unpublish-360.png');
    await down.click();
    await page.getByText('내렸습니다', { exact: false }).first().waitFor();
    assert.equal(dialogs.at(-1), '내릴까요? 방문자 화면에서 이 글이 빠집니다. 이 화면에서 고친 내용은 저장하지 않습니다.');
    const patches = postsOf(log, 'PATCH');
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0].body, { status: 'draft' });
    // 운영실이 여는 확인 대기 소식지 · 원장님 임시저장 소식지에는 [내리기]가 없다
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-action="unpublish"]').count(), 0);
  });

  await scenario('소식지 R2: 공개 소식지를 원장님이 망가뜨리면(공휴일 고르지 않음) [고쳐서 공개]가 막힘 · 운영실은 지금처럼 글쓰기 화면(내리기만)', async () => {
    const page = await newPage(390);
    const pub = nlRow({ status: 'published', published_at: '2026-12-01T00:00:00Z' });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [pub] } });
    await page.clock.setFixedTime(TODAY);
    await page.goto(`${base}/admin/write/?id=61`);
    await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
    // 이벤트 내용을 비우면 [다음]에서 막힘
    await page.getByRole('button', { name: '[가짜] 단원 평가 고치기' }).click();
    await page.locator('[data-nl-events] [data-nl-editing] input[data-nl-field$="-title"]').fill('');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.getByText('소식지 자료를 고치세요', { exact: false }).first().waitFor();
    assert.equal(postsOf(log, 'PATCH').length, 0);
    const mgr = await newPage(390);
    await mock(mgr, ref, { admin: MANAGER, tables: { posts: [nlRow({ status: 'published', published_at: '2026-12-01T00:00:00Z' })] } });
    await mgr.goto(`${base}/admin/write/?id=61`);
    await mgr.waitForURL(/\/admin\/notices\/#edit-61$/);
    await mgr.getByRole('button', { name: '내리기' }).waitFor();
    assert.equal(await mgr.locator('[data-nl-panel]').count(), 0);
  });

  await scenario('소식지 R2: 확인 대기 화면 [고쳐서 공개] → 소식지 입력 → [고쳐서 공개] → 확인 대기 화면으로', async () => {
    const page = await newPage(1440);
    const row = nlRow({ status: 'pending', requested_at: '2026-12-05T01:00:00Z' });
    const tables = { posts: [row], events: [], results: [] };
    const log = await mock(page, ref, { admin: OWNER, tables, counts: { posts: (q) => (q.includes('status=eq.pending') ? 1 : 0), events: 0, results: 0, inquiries: 0 }, filterState: true });
    await page.clock.setFixedTime(TODAY);
    await page.goto(`${base}/admin/review/#post-61`);
    await page.locator('[data-post-actions] [data-action="fix-publish"]').click();
    await page.waitForURL(/\/admin\/write\/\?id=61&from=review$/);
    await page.locator('[data-write-step="info"] [data-nl-panel]').waitFor();
    await pickHoliday(page, '2027-05-01', false);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await request(page, '고쳐서 공개').catch(() => {});
    await page.waitForURL(/\/admin\/review\/$/);
    const patch = postsOf(log, 'PATCH').at(-1);
    assert.equal(patch.body.status, 'published');
    assert.equal(patch.body.template_data.holidays[0].open, false);
  });

  // R4: 일정 문제는 날짜 · 내용으로 부른다(화면은 날짜순)
  await scenario('소식지 R4: 맞지 않는 일정은 "N번째"가 아니라 날짜 · 내용으로 불린다', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await month(page).selectOption('2027-04');
    await addEvent(page, { kind: 'exam', start: '2027-04-28', title: '[가짜] 늦은 일정' });
    await addEvent(page, { kind: 'event', start: '2027-04-02', title: '[가짜] 이른 일정' });
    await addEvent(page, { kind: 'event', start: '2027-04-01', title: '' });
    await page.getByRole('button', { name: '다음', exact: true }).click();
    const items = await page.locator('[data-nl-problems] [data-nl-problem]').allTextContents();
    assert.deepEqual(items, ['4월 1일(목) 일정 · 내용: 비어 있습니다.']);
    assert.equal(await page.locator('[data-nl-events] > [data-nl-event]').first().locator('.adm-card__title, input[data-nl-field$="-title"]').count() > 0, true);
    assert.doesNotMatch(await page.locator('[data-post-error]').textContent(), /번째 일정/);
  });

  // R5: 운영실은 기기 보관본의 센터가 아니라 자기 센터
  await scenario('소식지 R5: 기기 보관본의 센터를 바꿔도 운영실 화면 · 저장은 자기 센터', async () => {
    const page = await newPage(390);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await month(page).selectOption('2027-04');
    await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
    // 나갈 때 화면이 보관본을 다시 쓰므로, 다시 열 때 앱보다 먼저 보관본의 센터를 바꾼다
    await page.addInitScript(() => {
      for (const k of Object.keys(localStorage).filter((x) => x.startsWith('weiz.admin.draft'))) {
        const d = JSON.parse(localStorage.getItem(k));
        if (d?.fields) d.fields.center_id = 'cheongna';
        localStorage.setItem(k, JSON.stringify(d));
      }
    });
    await page.reload();
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((x) => x.startsWith('weiz.admin.draft')).map((k) => JSON.parse(localStorage.getItem(k)).fields?.center_id).join()), 'cheongna', '보관본을 바꾸지 못했습니다');
    await page.locator('[data-nl-center]').waitFor();
    assert.equal(await page.locator('[data-nl-center]').textContent(), '송도센터');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
    assert.equal(postsOf(log, 'POST')[0].body.center_id, 'songdo');
  });

  // R7: 공휴일을 고르지 않아도 미리보기는 보인다(그 날은 빼고), 확인 요청에서 막힘 · 관리자 달력은 어느 쪽 표시도 아님
  await scenario('소식지 R7 1440px: 공휴일 고르기 전에도 미리보기 · 달력은 점선 "고르기 전" · 확인 요청 걸음에서 막힘', async () => {
    const page = await newPage(1440);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await openNl(page, base);
    await month(page).selectOption('2027-05');
    const day5 = page.locator('[data-nl-day="5"]');
    assert.equal(await day5.locator('.adm-nl-m--unset').count(), 1);
    assert.equal(await day5.locator('.adm-nl-m--open').count(), 0);
    assert.match(await day5.textContent(), /어린이날 · 고르기 전/);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    // 2027년 5월 공휴일 4일(노동절 · 대체공휴일(노동절) · 어린이날 · 부처님 오신 날, src/data/holidays.json)을 아무것도 고르지 않음
    assert.equal(await page.locator('[data-nl-preview-unset]').getAttribute('data-nl-preview-unset'), '4');
    await page.frameLocator('[data-preview-frame]').locator('.post-nl-cal').first().waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.getByText('소식지 자료를 고치세요', { exact: false }).first().waitFor();
    assert.equal(await stepNow(page), 'info');
    assert.equal(postsOf(log, 'POST').length, 0);
  });

  // R8: 일정 30건 목록 높이
  await scenario('소식지 R8 360px: 일정 30건 목록이 짧아짐(접힌 일정 한 장 높이 · 화면 높이)', async () => {
    const page = await newPage(360);
    const kinds = ['closed', 'exam', 'event', 'term', 'pay'];
    const events = Array.from({ length: 30 }, (_, i) => ({ start: `2027-04-${String(30 - i).padStart(2, '0')}`, end: '', kind: kinds[i % 5], title: `[가짜] 일정 ${30 - i}`, target: '[가짜] 전 학년', note: '' }));
    await mock(page, ref, { admin: MANAGER, tables: { posts: [nlRow({ id: 82, newsletter_month: '2027-04-01', template_data: { month: '2027-04', weeks: [], pay: null, holidays: [], events, cards: [] } })] } });
    await page.clock.setFixedTime(TODAY);
    await page.goto(`${base}/admin/write/?id=82`);
    await page.locator('[data-nl-events]').waitFor();
    const hs = await page.locator('[data-nl-events] > [data-nl-event]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    // 고치기 전(종류 · 제목 · 날짜 · 버튼 줄이 따로) 한 장 약 164px → 종류 · 날짜 한 줄 + 내용, 버튼은 오른쪽(대상까지 있으면 3줄)
    assert.ok(Math.max(...hs) <= 110, `일정 한 장 높이 ${Math.max(...hs)}px`);
    const list = await page.locator('[data-nl-events]').evaluate((e) => e.getBoundingClientRect().height);
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    console.log(`  [R8] 일정 30건 목록 ${Math.round(list)}px · 화면 ${total}px`);
    assert.ok(list <= 3600, `목록 높이 ${list}px`);
    await checkScreen(page, '일정 30건 짧은 목록 360', 360);
  });

  // R11: 저장 값으로 방문자 화면(대체 주소)을 열어 미리보기와 대조 · 시간대
  for (const [width, tz] of [[360, 'America/Los_Angeles'], [1440, 'Pacific/Kiritimati']]) {
    await scenario(`소식지 R11 ${width}px ${tz}: 저장 값 → 방문자 화면 글자가 미리보기와 같음 · 날짜 밀림 없음`, async () => {
      const page = await newPage(width, { tz });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await openNl(page, base);
      await month(page).selectOption('2027-10');
      await pickHoliday(page, '2027-10-03', false);
      await pickHoliday(page, '2027-10-04', false);
      await pickHoliday(page, '2027-10-09', true);
      await pickHoliday(page, '2027-10-11', true);
      await addEvent(page, { kind: 'exam', start: '2027-10-28', end: '2027-10-30', title: '[가짜] 기말 평가', target: '[가짜] 중1' });
      await addEvent(page, { kind: 'event', start: '2027-10-01', title: '[가짜] <b>&amp;</b> "주간"' });
      await page.getByRole('button', { name: '다음', exact: true }).click();
      const frame = page.frameLocator('[data-preview-frame]');
      await frame.locator('.post-nl-cal').first().waitFor();
      const previewText = await frame.locator('[data-f="body"]').innerText();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const saved = postsOf(log, 'POST')[0].body;
      assert.deepEqual(saved.template_data.events.map((e) => [e.start, e.end]), [['2027-10-28', '2027-10-30'], ['2027-10-01', '']]);
      // 방문자 화면: 저장된 줄을 공개 글로 돌려준다(가짜 응답)
      const v = await newPage(width, { tz });
      const pub = { ...saved, id: 990, created_at: '2026-12-07T00:00:00Z', updated_at: '2026-12-07T00:00:00Z', status: 'published', published_at: '2026-12-07T00:30:00Z' };
      await v.route((u) => u.href.includes('/rest/v1/posts'), (route) => route.fulfill({ json: route.request().url().includes('id=eq.990') ? [pub] : [] }));
      await v.goto(`${base}/songdo/notices/view/?no=990`);
      await v.locator('[data-f="body"] [class*="post-nl"]').first().waitFor({ timeout: 15000 });
      const visitorText = await v.locator('[data-f="body"]').innerText();
      const norm = (t) => t.replace(/\s+/g, ' ').trim();
      assert.equal(norm(visitorText), norm(previewText), '미리보기와 방문자 화면 글자가 다릅니다');
      assert.match(visitorText, /10월 1일\(금\)|10\. ?1/);
      assert.match(visitorText, /<b>&amp;<\/b> "주간"/);
      assert.equal(await v.locator('h1').first().innerText(), '2027년 10월 소식지');
      // Q3: 저장할 때 만든 요약(목록 카드) = 방문자 화면 검색 설명(templateSummary) — 공휴일 4일은 세지 않고 운영실이 넣은 일정 2건만
      assert.equal(saved.summary, '송도센터 2027년 10월 소식지 — 주요 일정 2건');
      await v.locator('meta[name="description"][content*="소식지"]').waitFor({ state: 'attached', timeout: 10000 });
      assert.equal(await v.locator('meta[name="description"]').getAttribute('content'), saved.summary, '저장한 요약과 방문자 화면 검색 설명이 다릅니다');
      await v.context().close();
    });
  }

  // 입력 쉽게 W-D: 지난달 소식지 가져오기 · 일정 한 줄 메모 → 일정 줄(newsletter-wd.e2e.mjs)
  await newsletterWdScenarios({ scenario, newPage, ref, base });
}
