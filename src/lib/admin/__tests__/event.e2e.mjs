/**
 * 설명회·간담회 5단계 화면 ② · ④ · ⑤ 가짜 응답 시험 — 실제 DB 에 쓰지 않는다(도구 mock.mjs, DB 규칙 db-rules.mjs: 5B 마감 · 5C 짝 · 5D 함수).
 * admin-mock.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI 의 admin-mock 단계).
 *
 *   ② 운영실 입력: 틀 열림 · DB 제약과 같은 화면 검사(신청 마감 ≤ 행사 날짜, 끝 > 시작, 정원 1~10000) · 신청 마감 날짜 → 23:59 / 당일이면 시작 시각 ·
 *      event_notice_create(상태 pending) · 운영실 공개 버튼 없음 · 설명회 화면 [새 설명회] 없음 · 기기 보관 이어 하기
 *   ④ 원장님 확인: 확인 대기 한 줄("일정 1건 함께 공개") · 건수 한 번 · 일정 값 · 일정 글자 칸 자동 검사 · [공개]는 함수(PATCH 0건) ·
 *      사유 없는 돌려보내기 거절 · 동시에 고치기(두 줄 updated_at) · 지우기는 함수
 *   ⑤ 마감 · 신청 수: "신청 n / 정원 m" · 정원이 차도 자동으로 닫지 않음 · 운영실 공개 일정 [마감](is_closed 만, updated_at 조건) · 고치기 불가 ·
 *      공개 짝 [내리기]는 함수 · 통합 일정은 원장님에게만 버튼
 * 캡처: reports/event/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { rpcCall } from './db-rules.mjs';
import { checkBar, request, shot } from './write.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'event');

export const EV = (o = {}) => ({
  id: 'ev-a', center_id: 'songdo', kind: 'briefing', title: '가짜 시험 겨울 설명회', event_at: '2099-01-16T01:30:00Z', ends_at: '2099-01-16T03:00:00Z',
  apply_until: '2099-01-13T14:59:00Z', location: '가짜 시험 3층 강의실', target: '중1~중2 학부모', capacity: 20, body: null, is_visible: false,
  is_closed: false, closed_at: null, closed_by: null, status: 'draft', published_at: null, requested_at: null, reviewed_at: null, return_reason: null,
  updated_at: '2026-12-05T00:00:00Z', ...o,
});
export const NP = (o = {}) => ({
  id: 801, type: 'notice', center_id: 'songdo', category: null, title: '가짜 시험 겨울 설명회', summary: null, body: '가짜 시험 안내 문장입니다.',
  cover_url: null, images: [], attachments: [], pinned: false, consent_confirmed: false, template: 'event_notice',
  template_data: { topics: ['가짜 시험 영재원 준비'] }, event_id: 'ev-a', status: 'draft', published_at: null, requested_at: null, reviewed_at: null,
  return_reason: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z', ...o,
});
const pair = (status, ev = {}, post = {}) => {
  const vis = status === 'published';
  const at = vis ? { published_at: '2026-12-04T00:00:00Z' } : status === 'pending' ? { requested_at: '2026-12-04T00:00:00Z' } : {};
  return { posts: [NP({ status, ...at, ...post })], events: [EV({ status, is_visible: vis, ...at, ...ev })] };
};
const rpcs = (log, fn) => log.filter((l) => l.method === 'POST' && l.table === fn);
const patches = (log) => log.filter((l) => l.method === 'PATCH');
const CONFLICT = '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.';

async function fillEvent(page, v) {
  // W-C A5: 끝 시각 · 신청 마감 · 다루는 내용 · 사진은 [더 넣기] 안 — 넣을 값이 있으면 먼저 펼친다(정원은 접기 밖 — 관리자 점검 1219 B-5)
  if (v.end !== undefined || v.apply !== undefined) await openMore(page);
  if (v.kind) await page.locator('[data-field="ev_kind"]').selectOption(v.kind);
  if (v.title !== undefined) await page.locator('[data-field="title"]').fill(v.title);
  if (v.at !== undefined) await page.locator('[data-field="ev_at"]').fill(v.at);
  if (v.end !== undefined) await page.locator('[data-field="ev_end"]').fill(v.end);
  if (v.apply !== undefined) await page.locator('[data-field="ev_apply"]').fill(v.apply);
  if (v.location !== undefined) await page.locator('[data-field="ev_location"]').fill(v.location);
  if (v.target !== undefined) await page.locator('[data-field="ev_target"]').fill(v.target);
  if (v.capacity !== undefined) await page.locator('[data-field="ev_capacity"]').fill(v.capacity);
}
/** 설명회 [더 넣기] 펼치기(이미 펼쳐져 있으면 그대로) */
async function openMore(page) {
  const d = page.locator('[data-more="event_notice"]');
  if (!(await d.evaluate((x) => x.open))) await d.locator('> summary').click();
}
const next = (page) => page.locator('[data-post-actions] [data-action="next"]').click();
// 칸 글 하나뿐이면 묶음 상자는 숨기고 칸 아래 글만 보인다(PR #149 후속) — 보이는 상자 또는 첫 칸 글
const errorText = (page) => page.locator('[data-post-error]:not([hidden]), [data-field-error]').first().textContent();

/** 관리자 미리보기 iframe 안 방문자 일정 상자: 일시 · 넘긴 글자들이 있고 정원은 없다 */
async function visitorBox(page, texts, file) {
  const box = page.frameLocator('iframe[data-preview-frame]').locator('[data-ev="box"]');
  await box.waitFor({ timeout: 15_000 });
  const t = await box.textContent();
  assert.match(t, /일시/);
  for (const x of texts) assert.ok(t.includes(x), `미리보기 일정 상자에 ${x} 없음: ${t}`);
  assert.doesNotMatch(t, /정원/, '미리보기 일정 상자에 정원이 보입니다');
  // 캡처: iframe 안을 일정 상자까지 내려 미리보기 칸만 찍는다
  await box.scrollIntoViewIfNeeded();
  const hideBar = (v) => page.evaluate((x) => document.querySelectorAll('[data-post-actions]').forEach((el) => (el.style.visibility = x)), v);
  await hideBar('hidden'); // 고정 버튼 줄이 미리보기 칸 위를 덮지 않게 캡처하는 동안만
  await page.locator('iframe[data-preview-frame]').screenshot({ path: path.join(OUT, file) });
  await hideBar('');
}

export async function eventScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  for (const width of [360, 1440]) {
    await scenario(`설명회 ② 운영실 입력 ${width}px: 틀 열림 · DB 제약과 같은 검사 · 신청 마감 23:59 · event_notice_create(확인 대기) · 공개 버튼 없음`, async () => {
      const page = await newPage(width);
      const tables = { posts: [], events: [] };
      const log = await mock(page, ref, { admin: MANAGER, tables });
      await page.goto(`${base}/admin/write/?from=notice`);
      const tpl = page.locator('[data-template="event_notice"]');
      assert.equal(await tpl.getAttribute('data-ready'), 'true', '설명회·간담회 틀이 아직 준비 중입니다');
      assert.equal(await tpl.isDisabled(), false);
      await tpl.click();
      await page.locator('[data-write-step="info"]').waitFor();
      // 종류 이름(원장님 결정: 그 밖의 행사 → "행사")
      assert.deepEqual(await page.locator('[data-field="ev_kind"] option').allTextContents(), ['설명회', '간담회', '행사']);
      assert.equal(await page.locator('[data-field="center_id"]').count(), 0, '운영실에게 센터 고르기가 보입니다');

      // DB 제약과 같은 검사: 서버 요청 없이 화면에서 먼저 막는다
      await fillEvent(page, { title: '가짜 시험 봄 설명회', at: '2099-03-02T14:30', end: '14:00' });
      await next(page);
      assert.equal(await errorText(page), '끝 시각은 시작 시각보다 늦어야 합니다.');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'ev_end');
      await fillEvent(page, { end: '16:00', apply: '2099-03-03' });
      await next(page);
      assert.equal(await errorText(page), '신청 마감은 행사 날짜보다 늦을 수 없습니다.');
      await fillEvent(page, { apply: '2099-02-27', capacity: '0' });
      await page.locator('[data-post-actions] [data-action="draft"]').click();
      assert.match(await errorText(page), /정원은 1~10000 사이 숫자로/);
      assert.equal(rpcs(log, 'event_notice_create').length, 0, '검사에 걸렸는데 저장 요청이 갔습니다');

      await fillEvent(page, { capacity: '20', location: '가짜 시험 3층 강의실', target: '중1~중2 학부모' });
      await page.locator('[data-topics-add]').click();
      await page.locator('[data-topic] input').first().fill('가짜 시험 영재원 선발 과정');
      await page.locator('[data-topics-add]').click();
      await page.locator('[data-topic] input').nth(1).fill('가짜 시험 학습 계획');
      // 본문 없이 다음 → 만들기 걸음(AI — 관리자 점검 1220 (가) 2). AI 없이 [다음]을 누르면 [AI 글 없이 직접 쓰기]와 같게
      // 오류 문구 없이 정보 걸음 본문 칸으로 간다(관리자 점검 1221 K2)
      await next(page);
      await page.locator('[data-write-step="make"]').waitFor();
      await next(page);
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await page.locator('[data-post-error]:not([hidden]), [data-field-error]').count(), 0, 'AI 없이 [다음]에 오류 문구가 보입니다');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'body');
      await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('가짜 시험 안내 문장입니다.');
      await checkScreen(page, `설명회 입력 ${width}`, width);
      await checkBar(page, `설명회 입력 ${width}`, width, 844);
      await shot(page, `write-info-${width}.png`);
      await next(page);
      await page.locator('[data-write-step="preview"]').waitFor();
      // 요약을 비웠을 때 쓰이는 것(post-description.ts)을 그대로 적는다 — 짝 일정이 있는 글은 일정 칸(PR 434 채점)
      const sum = page.locator('[data-write-step="preview"] .adm-field', { has: page.locator('[data-field="summary"]') });
      assert.match(await sum.textContent(), /검색 · 공유 설명에 쓰입니다\. 비우면 일정의 일시 · 장소 · 대상을 씁니다\./);
      assert.doesNotMatch(await sum.textContent(), /카드/, '설명회 카드에는 요약이 보이지 않는다');
      assert.match(await page.locator('[data-ev-summary]').textContent(), /2099\. 03\. 02\.\(월\) 14:30 – 16:00/);
      // 미리보기 iframe 안: 방문자와 같은 일시 · 장소 · 대상 상자(post-event.ts) — 정원은 보이지 않는다
      await visitorBox(page, ['가짜 시험 3층 강의실', '중1~중2 학부모'], `write-preview-box-${width}.png`);
      await checkScreen(page, `설명회 미리보기 ${width}`, width);
      await shot(page, `write-preview-${width}.png`);
      await next(page);
      await page.locator('[data-write-step="request"]').waitFor();
      // 운영실: 마지막 버튼은 [확인 요청] — [공개] 없음
      assert.deepEqual(await page.locator('[data-post-actions] button').allTextContents(), ['이전', '임시저장', '확인 요청']);
      await shot(page, `write-request-${width}.png`);
      await request(page);
      const created = rpcs(log, 'event_notice_create');
      assert.equal(created.length, 1);
      assert.equal(created[0].body.p_status, 'pending');
      assert.deepEqual(created[0].body.p_event, {
        center_id: 'songdo', kind: 'briefing', title: '가짜 시험 봄 설명회', event_at: '2099-03-02T05:30:00.000Z', ends_at: '2099-03-02T07:00:00.000Z',
        apply_until: '2099-02-27T14:59:00.000Z', location: '가짜 시험 3층 강의실', target: '중1~중2 학부모', target_grades: [], enrolled_only: false, capacity: 20,
      });
      assert.deepEqual(created[0].body.p_post.template_data, { topics: ['가짜 시험 영재원 선발 과정', '가짜 시험 학습 계획'] });
      assert.equal(patches(log).length, 0, '만들기에 고치기 요청이 섞였습니다');
      assert.equal(tables.events[0].status, 'pending');
      assert.equal(tables.posts[0].status, 'pending');
      assert.equal(tables.posts[0].event_id, tables.events[0].id);
      await page.locator('[data-write-done="pending"]').waitFor();
      await shot(page, `write-done-${width}.png`);
    });
  }

  await scenario('설명회 ② 신청 마감: 행사 당일을 고르면 시작 시각, 비우면 null · 임시저장(draft) · 기기 보관 뒤 이어 하기', async () => {
    const page = await newPage(390);
    const tables = { posts: [], events: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="event_notice"]').click();
    await fillEvent(page, { kind: 'other', title: '가짜 시험 행사', at: '2099-05-15T10:30', apply: '2099-05-15', location: '가짜 시험 강당' });
    // 자동 보관(0.6초) 뒤 다시 열면 일정 칸까지 이어 한다
    await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.includes(':write:new')));
    await page.reload();
    await page.locator('[data-resume]').waitFor();
    assert.equal(await page.locator('[data-field="ev_location"]').inputValue(), '가짜 시험 강당');
    assert.equal(await page.locator('[data-field="ev_kind"]').inputValue(), 'other');
    await page.locator('[data-post-actions] [data-action="draft"]').click();
    await page.getByText('임시저장했습니다', { exact: false }).waitFor();
    const body = rpcs(log, 'event_notice_create')[0].body;
    assert.equal(body.p_status, 'draft');
    assert.equal(body.p_event.apply_until, '2099-05-15T01:30:00.000Z', '당일 신청 마감은 시작 시각');
    assert.equal(body.p_event.kind, 'other');
    assert.equal(body.p_event.ends_at, null);
    // 저장된 짝 고치기: event_notice_update 한 번(두 줄 + 두 줄의 읽은 updated_at — 동시에 고치기 보호). PATCH 없음.
    const made = { post: { ...tables.posts[0] }, event: { ...tables.events[0] } };
    await page.locator('[data-field="ev_apply"]').fill('');
    await page.locator('[data-post-actions] [data-action="draft"]').click();
    await page.waitForFunction(() => document.querySelector('[data-admin-toast]')?.textContent?.includes('임시저장'));
    await page.waitForFunction(() => !document.querySelector('[data-post-actions] [data-action="draft"]')?.disabled);
    assert.equal(patches(log).length, 0, '저장된 짝 고치기가 PATCH 로 갔습니다(한쪽씩)');
    const calls = rpcs(log, 'event_notice_update');
    assert.equal(calls.length, 1);
    const u = calls[0].body;
    assert.equal(u.p_post, made.post.id);
    assert.equal(u.p_status, null, '임시저장은 상태 그대로(null)');
    assert.equal(u.p_post_updated_at, made.post.updated_at, '글의 읽은 updated_at 을 보내지 않았습니다');
    assert.equal(u.p_event_updated_at, made.event.updated_at, '일정의 읽은 updated_at 을 보내지 않았습니다');
    assert.equal(u.p_event.apply_until, null);
    assert.equal('center_id' in u.p_event, false, '저장된 짝의 센터를 보냈습니다');
    assert.equal('status' in u.p_post_values, false, '글 칸에 상태를 보냈습니다');
    assert.equal('center_id' in u.p_post_values, false);
    assert.equal(tables.events[0].apply_until, null, '일정에 반영되지 않았습니다');
    assert.deepEqual([tables.events[0].status, tables.posts[0].status], ['draft', 'draft']);
  });

  await scenario('설명회 ② 설명회 화면: [새 설명회] 대화상자 없음 → 글 만들기(설명회·간담회 틀 골라진 채 주요 정보) · ← 목록으로 · 뒤로 가기는 설명회 목록 · 짝 일정은 [안내 글 열기]', async () => {
    const page = await newPage(360);
    const t = pair('draft');
    await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/events/`);
    await page.locator('[data-apply]').first().waitFor();
    assert.equal(await page.getByRole('button', { name: '새 일정' }).count(), 0);
    assert.equal(await page.locator('[data-new-link]').getAttribute('href'), '/admin/write/?from=events&template=event_notice');
    assert.equal(await page.locator('.adm-card [data-row-edit]').getAttribute('href'), '/admin/write/?id=801&from=events');
    assert.equal(await page.locator('[data-standalone]').count(), 0);
    // 누르면 틀을 다시 고르지 않고 설명회·간담회 주요 정보 걸음으로(재작업 2)
    await page.locator('[data-new-link]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-template]').count(), 0, '틀 고르기가 다시 나옵니다');
    assert.deepEqual(await page.locator('[data-field="ev_kind"] option').allTextContents(), ['설명회', '간담회', '행사']);
    const back = page.getByRole('link', { name: '← 목록으로' });
    assert.equal(await back.getAttribute('href'), '/admin/events/');
    assert.equal(await page.locator('.adm-nav__link[aria-current="page"]').getAttribute('href'), '/admin/events/');
    await page.goBack();
    await page.waitForURL(/\/admin\/events\/$/);
    await page.locator('[data-new-link]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await back.click();
    await page.waitForURL(/\/admin\/events\/$/);
    // 저장된 짝 글도: 설명회 화면 [안내 글 열기]로 열면 설명회 목록이 지금 위치 · 돌아갈 곳(Item 131 후속)
    await page.locator('.adm-card [data-row-edit]').click();
    await page.waitForURL(/\/admin\/write\/\?id=801&from=events$/);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.getByRole('link', { name: '← 목록으로' }).getAttribute('href'), '/admin/events/');
    assert.equal(await page.locator('.adm-nav__link[aria-current="page"]').getAttribute('href'), '/admin/events/');
    await page.getByRole('link', { name: '← 목록으로' }).click();
    await page.waitForURL(/\/admin\/events\/$/);
    // 공지사항 목록에서 연 같은 짝 글(from 없음)은 공지사항 목록
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.getByRole('link', { name: '← 목록으로' }).getAttribute('href'), '/admin/notices/');
    assert.equal(await page.locator('.adm-nav__link[aria-current="page"]').getAttribute('href'), '/admin/notices/');
  });

  // PR #243 채점 막는 문제 1 · 고칠 것 1 · 2: 설명회 화면에서 연 짝 글은 저장 · 새로 고침 · 저장 완료 화면 · 짝 지우기 · 불러오기 실패 뒤에도 설명회 목록으로
  const listBtn = (page) => page.locator('[data-action="list"]');
  const requestPair = async (page) => {
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    await next(page);
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    await page.locator('[data-post-actions] button', { hasText: '확인 요청' }).click();
    await listBtn(page).waitFor();
  };
  for (const width of [360, 1280]) {
    await scenario(`설명회 ② 설명회 화면에서 연 짝 글 ${width}px: 임시저장 뒤 주소에 from=events · 새로 고침 뒤 목록 · 확인 요청 완료 화면 목록 단추 = 설명회 목록`, async () => {
      const page = await newPage(width);
      const t = pair('draft');
      const log = await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/write/?id=801&from=events`);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="ev_target"]').fill('가짜 시험 학부모');
      await page.locator('[data-post-actions] [data-action="draft"]').click();
      await page.waitForFunction(() => document.querySelector('[data-admin-toast]')?.textContent?.includes('임시저장'));
      assert.equal(rpcs(log, 'event_notice_update').length, 1);
      assert.equal(new URL(page.url()).search, '?id=801&from=events', '저장 뒤 주소에서 from=events 가 사라졌습니다');
      await page.reload();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await page.getByRole('link', { name: '← 목록으로' }).getAttribute('href'), '/admin/events/');
      assert.equal(await page.locator('.adm-nav__link[aria-current="page"]').getAttribute('href'), '/admin/events/');
      await requestPair(page);
      assert.equal(t.posts[0].status, 'pending');
      assert.equal(await listBtn(page).getAttribute('href'), '/admin/events/');
      assert.equal((await listBtn(page).textContent()).trim(), '설명회·간담회·행사 목록으로');
      assert.equal(await page.locator('[data-action="new"]').last().getAttribute('href'), '/admin/write/?from=events&template=event_notice');
      assert.equal(await page.locator('.adm-nav__link[aria-current="page"]').getAttribute('href'), '/admin/events/');
      await checkScreen(page, `설명회 짝 글 확인 요청 완료(설명회에서) ${width}`, width);
      await listBtn(page).click();
      await page.waitForURL(/\/admin\/events\/$/);
    });
  }

  await scenario('설명회 ② 공지사항에서 연 짝 글: 임시저장 뒤 주소 · 확인 요청 완료 화면 목록 단추 = 공지사항 목록', async () => {
    const page = await newPage(390);
    const t = pair('draft');
    await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-field="ev_target"]').fill('가짜 시험 학부모');
    await page.locator('[data-post-actions] [data-action="draft"]').click();
    await page.waitForFunction(() => document.querySelector('[data-admin-toast]')?.textContent?.includes('임시저장'));
    assert.equal(new URL(page.url()).search, '?id=801');
    await requestPair(page);
    assert.equal(await listBtn(page).getAttribute('href'), '/admin/notices/');
    assert.equal((await listBtn(page).textContent()).trim(), '공지사항 목록으로');
    assert.equal(await page.locator('[data-action="new"]').last().getAttribute('href'), '/admin/write/?from=notice');
  });

  await scenario('설명회 ② 설명회 화면에서 연 짝 글: 원장님 [지우기] 뒤 설명회 목록 · 글 · 일정 불러오기 실패의 [목록으로]도 설명회 목록', async () => {
    const page = await newPage(390);
    const t = pair('draft');
    await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/write/?id=801&from=events`);
    await page.locator('[data-pair-manage] [data-action="delete"]').click();
    await page.waitForURL(/\/admin\/events\/$/);
    assert.equal(t.posts.length, 0);
    // 글 없음(지운 뒤 같은 주소)
    await page.goto(`${base}/admin/write/?id=801&from=events`);
    await page.getByText('글을 찾을 수 없습니다', { exact: false }).waitFor();
    assert.equal(await page.getByRole('link', { name: '목록으로', exact: true }).getAttribute('href'), '/admin/events/');
    // 일정 없음(짝 일정만 사라짐)
    const page2 = await newPage(390);
    await mock(page2, ref, { admin: OWNER, tables: { posts: pair('draft').posts, events: [] } });
    await page2.goto(`${base}/admin/write/?id=801&from=events`);
    await page2.getByText('일정을 불러오지 못했습니다', { exact: false }).waitFor();
    assert.equal(await page2.getByRole('link', { name: '목록으로', exact: true }).getAttribute('href'), '/admin/events/');
    await page2.goto(`${base}/admin/write/?id=801`);
    await page2.getByText('일정을 불러오지 못했습니다', { exact: false }).waitFor();
    assert.equal(await page2.getByRole('link', { name: '목록으로', exact: true }).getAttribute('href'), '/admin/notices/');
  });

  for (const width of [360, 1440]) {
    await scenario(`설명회 ⑤ 신청 수 ${width}px: "신청 n / 정원 m" · 정원이 차도 자동으로 닫지 않음 · 운영실 공개 일정 [마감](is_closed 만 · updated_at 조건)`, async () => {
      const page = await newPage(width);
      const t = pair('published');
      // 신청 20건(취소 · 불참 제외 조건으로 센다 — DB event_seat_count 와 같은 규칙) — 정원 20
      const log = await mock(page, ref, { admin: MANAGER, tables: t, counts: { inquiries: (s) => (s.includes('event_id=eq.ev-a') && s.includes('status=not.in.(canceled,no_show)') ? 20 : 99) } });
      await page.goto(`${base}/admin/events/`);
      const card = page.locator('.adm-card').first();
      await card.locator('[data-apply-count="20"]').waitFor();
      assert.equal(await card.locator('[data-apply-count]').textContent(), '신청 20 / 정원 20');
      assert.equal(await card.locator('[data-full]').textContent(), '정원 다 참');
      await card.locator('[data-full-help]').waitFor();
      // 신청 수는 count head 조회만(신청자 칸을 읽지 않는다)
      assert.equal(log.filter((l) => l.table === 'inquiries' && l.method !== 'HEAD').length, 0, '신청자 줄을 읽었습니다');
      // 자동으로 닫지 않음: 화면을 연 것만으로 쓰기 없음
      assert.equal(patches(log).length, 0, '정원이 찼다고 저절로 닫았습니다');
      assert.equal(t.events[0].is_closed, false);
      await checkScreen(page, `설명회 목록(신청 수) ${width}`, width);
      await page.screenshot({ path: path.join(OUT, `events-list-${width}.png`), fullPage: true });
      // [마감]
      await card.locator('[data-row-action="close"]').click();
      await page.getByText('마감했습니다', { exact: false }).waitFor();
      const p = patches(log)[0];
      assert.deepEqual(p.body, { is_closed: true });
      assert.ok(p.search.includes('updated_at=eq.2026-12-05T00:00:00Z'), p.search);
      assert.equal(t.events[0].is_closed, true);
      assert.equal(t.events[0].status, 'published', '마감이 공개 상태를 바꿨습니다');
      assert.equal(t.events[0].closed_by, MANAGER.id, '마감한 사람은 트리거가 적는다');
      await page.locator('.adm-card').first().locator('[data-row-action="reopen"]').waitFor();
      await page.screenshot({ path: path.join(OUT, `events-closed-${width}.png`), fullPage: true });
      // [마감 풀기]
      await page.locator('.adm-card').first().locator('[data-row-action="reopen"]').click();
      await page.getByText('마감을 풀었습니다', { exact: false }).waitFor();
      assert.equal(t.events[0].is_closed, false);
    });
  }

  await scenario('설명회 ⑤ 운영실: 공개 짝은 고칠 수 없음(글 만들기 화면은 상태 안내 · [내리기]) · [내리기]는 함수 · 직접 고치기는 DB 거절', async () => {
    const page = await newPage(360);
    const t = pair('published');
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-done], [data-write-step="request"]').first().waitFor();
    assert.equal(await page.locator('[data-write-step="info"]').count(), 0, '운영실에게 공개 짝의 입력 칸이 열렸습니다');
    assert.equal(await page.locator('[data-lock-note]').textContent(), '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.');
    await checkScreen(page, '설명회 공개 짝(운영실)', 360);
    await page.screenshot({ path: path.join(OUT, 'manager-published-360.png'), fullPage: true });
    // 공개 일정 고치기를 직접 보내면 DB 가 거절한다 — db-rules.test.mjs(5B) 가 본다. 화면에는 그 길이 없다.
    await page.locator('[data-action="unpublish"]').click();
    await page.getByText('내렸습니다', { exact: false }).waitFor();
    const call = rpcs(log, 'event_notice_set_status')[0];
    assert.equal(call.body.p_action, 'unpublish');
    assert.equal(call.body.p_post_updated_at, '2026-12-05T00:00:00Z');
    assert.equal(call.body.p_event_updated_at, '2026-12-05T00:00:00Z');
    assert.equal(patches(log).length, 0, '내리기가 한쪽씩 고치기로 갔습니다');
    assert.equal(t.posts[0].status, 'draft');
    assert.equal(t.events[0].status, 'draft');
  });

  await scenario('설명회 ⑤ 통합 일정: 원장님에게만 [마감] · 운영실 목록에는 나오지 않음(자기 센터만)', async () => {
    const owner = await newPage(390);
    const t = pair('published', { center_id: null }, { center_id: null });
    await mock(owner, ref, { admin: OWNER, tables: t });
    await owner.goto(`${base}/admin/events/`);
    await owner.locator('.adm-card [data-row-action="close"]').waitFor();
    assert.equal(await owner.locator('.adm-card [data-row-action="unpublish-pair"]').count(), 1);
    const mgr = await newPage(390);
    const log = await mock(mgr, ref, { admin: MANAGER, tables: pair('published', { center_id: null }, { center_id: null }) });
    await mgr.goto(`${base}/admin/events/`);
    await mgr.locator('.adm-count, .adm-notice').first().waitFor();
    assert.ok(log.find((l) => l.method === 'GET' && l.table === 'events').search.includes('center_id=eq.songdo'));
  });

  await scenario('설명회 ⑤ 동시에 고치기: 연 뒤 다른 곳에서 일정이 바뀌면 [마감]은 덮어쓰지 않음', async () => {
    const page = await newPage(390);
    const t = pair('published');
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/events/`);
    await page.locator('.adm-card [data-row-action="close"]').waitFor();
    t.events[0].updated_at = '2026-12-06T08:00:00Z';
    await page.locator('.adm-card [data-row-action="close"]').click();
    await page.getByText(CONFLICT).waitFor();
    assert.equal(t.events[0].is_closed, false);
    assert.equal(patches(log).length, 1);
  });

  await scenario('설명회 ④ 확인 대기: 짝은 한 줄("일정 1건 함께 공개") · 건수 한 번 · 일정 값 · 장소 전화번호 막힘 · 사유 없는 돌려보내기 거절 · 사유 있으면 함수', async () => {
    for (const width of [360, 1440]) {
      const page = await newPage(width);
      const t = pair('pending', { location: '가짜 시험 강당 010-2345-6789' });
      const counts = {
        posts: (s) => (s.includes('status=eq.pending') ? t.posts.filter((r) => r.status === 'pending' && (!s.includes('template=eq.') || s.includes(`template=eq.${r.template}`))).length : 0),
        events: (s) => (s.includes('status=eq.pending') ? t.events.filter((r) => r.status === 'pending').length : 0),
        results: 0,
        inquiries: 0,
      };
      const log = await mock(page, ref, { admin: OWNER, tables: t, counts, filterState: true });
      await page.goto(`${base}/admin/review/`);
      await page.locator('[data-queue-item]').first().waitFor();
      assert.deepEqual(await page.locator('[data-queue-item]').evaluateAll((els) => els.map((e) => e.getAttribute('data-queue-item'))), ['notice-801'], '짝 일정이 따로 한 줄로 나왔습니다');
      assert.equal(await page.locator('[data-queue-item] [data-pair]').textContent(), '일정 1건 함께 공개');
      await page.waitForFunction(() => document.querySelector('[data-review-count]')?.textContent?.startsWith('1'));
      await checkScreen(page, `확인 대기 짝 ${width}`, width);
      await page.screenshot({ path: path.join(OUT, `review-queue-${width}.png`), fullPage: true });
      // 짝 일정 주소로 와도 안내 글 확인으로
      await page.goto(`${base}/admin/review/#event-ev-a`);
      await page.waitForFunction(() => location.hash === '#post-801');
      await page.locator('[data-review-event]').waitFor();
      assert.match(await page.locator('[data-review-event]').textContent(), /중1~중2 학부모/);
      assert.match(await page.locator('[data-review-head]').textContent(), /일정 1건 함께 공개/);
      // 구역 제목은 머리 줄("일정 1건 함께 공개")과 말이 겹치지 않게
      assert.equal(await page.locator('#adm-ev-h').textContent(), '함께 공개할 일정');
      await visitorBox(page, ['가짜 시험 강당', '중1~중2 학부모'], `review-preview-box-${width}.png`);
      // 자동 검사에 일정 글자 칸(장소)
      assert.match(await page.locator('[data-review-check]').textContent(), /장소/);
      await page.getByRole('button', { name: '공개', exact: true }).click();
      await page.locator('[data-post-error]:not([hidden])').waitFor();
      assert.equal(rpcs(log, 'event_notice_set_status').length, 0, '전화번호가 든 일정을 공개했습니다');
      // 사유 없는 돌려보내기
      await page.getByRole('button', { name: '돌려보내기' }).click();
      assert.equal(await page.locator('[data-field-error]').first().textContent(), '돌려보낼 때는 사유를 한 줄 적어 주세요.');
      assert.equal(rpcs(log, 'event_notice_set_status').length, 0);
      await checkScreen(page, `일정 확인 ${width}`, width);
      // 본문 바로가기 띠가 긴 화면 캡처 중간에 그려지지 않는다(문서 맨 위 밖에 숨김)
      assert.ok(await page.locator('.skip-link').evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY <= 0), '본문 바로가기 띠가 문서 안에 그려집니다');
      await page.screenshot({ path: path.join(OUT, `review-item-${width}.png`), fullPage: true });
      await page.locator('[data-return-input]').fill('가짜 시험 장소에서 전화번호를 빼 주세요');
      await page.getByRole('button', { name: '돌려보내기' }).click();
      await page.waitForFunction(() => location.hash === '');
      const call = rpcs(log, 'event_notice_set_status')[0];
      assert.equal(call.body.p_action, 'return');
      assert.equal(call.body.p_reason, '가짜 시험 장소에서 전화번호를 빼 주세요');
      assert.equal(patches(log).length, 0, '돌려보내기가 한쪽씩 고치기로 갔습니다');
      assert.equal(t.posts[0].status, 'draft');
      assert.equal(t.events[0].status, 'draft');
      assert.equal(t.events[0].return_reason, '가짜 시험 장소에서 전화번호를 빼 주세요');
      await page.close();
    }
  });

  await scenario('설명회 ④ 원장님 [공개]: 함수 하나로 두 줄 공개(PATCH 0건) · 연 뒤 일정이 바뀌면 덮어쓰지 않음 · 글쓰기 화면 #edit 는 글 만들기로', async () => {
    const page = await newPage(390);
    const t = pair('pending');
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/review/#post-801`);
    await page.locator('[data-review-event]').waitFor();
    // 동시에 고치기: 연 뒤 다른 곳에서 일정이 바뀜 → 함수가 아무것도 바꾸지 않음
    t.events[0].updated_at = '2026-12-06T08:00:00Z';
    await page.getByRole('button', { name: '공개', exact: true }).click();
    await page.locator('[data-post-error]:not([hidden])').getByText(CONFLICT).waitFor();
    assert.equal(t.posts[0].status, 'pending');
    assert.equal(t.events[0].status, 'pending');
    // 다시 열면 공개
    await page.reload();
    await page.locator('[data-review-event]').waitFor();
    await page.getByRole('button', { name: '공개', exact: true }).click();
    await page.waitForFunction(() => location.hash === '');
    assert.equal(t.posts[0].status, 'published');
    assert.equal(t.events[0].status, 'published');
    assert.equal(patches(log).length, 0, '공개가 한쪽씩 고치기로 갔습니다');
    assert.equal(rpcs(log, 'event_notice_set_status').filter((l) => l.body.p_action === 'publish').length, 2);
    // 글쓰기 화면 #edit-801 은 글 만들기 화면으로 넘긴다(글만 따로 바꾸지 않게)
    await page.goto(`${base}/admin/notices/#edit-801`);
    await page.waitForURL(/\/admin\/write\/\?id=801/);
    await page.locator('[data-pair-manage]').waitFor();
  });

  await scenario('설명회 ④ 원장님 [고쳐서 공개] · [지우기]: 글 만들기 화면에서 내용 두 줄 + 공개를 event_notice_update 한 번 · 지우기는 event_notice_delete', async () => {
    const page = await newPage(390);
    const t = pair('pending');
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/write/?id=801&from=review`);
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-ev-center]').textContent(), '송도센터', '저장된 짝의 센터를 고를 수 있습니다');
    await page.locator('[data-field="ev_target"]').fill('초5~중2 학부모');
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    await next(page);
    await page.locator('[data-write-step="request"]').waitFor();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    await page.locator('[data-post-actions] [data-action="fix-publish"]').click();
    await page.waitForURL(/\/admin\/review\/$/);
    assert.equal(t.events[0].target, '초5~중2 학부모');
    assert.equal(t.events[0].status, 'published');
    assert.equal(t.posts[0].status, 'published');
    assert.deepEqual(log.filter((l) => l.method === 'PATCH' || l.method === 'POST').map((l) => `${l.method} ${l.table}${l.body?.p_status ? ` ${l.body.p_status}` : ''}`), [
      'POST event_notice_update published',
    ]);
    const u = rpcs(log, 'event_notice_update')[0].body;
    assert.equal(u.p_event.target, '초5~중2 학부모');
    assert.deepEqual([u.p_post_updated_at, u.p_event_updated_at], ['2026-12-05T00:00:00Z', '2026-12-05T00:00:00Z']);
    // 지우기
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-pair-manage] [data-action="delete"]').click();
    await page.waitForURL(/\/admin\/notices\//);
    assert.equal(rpcs(log, 'event_notice_delete').length, 1);
    assert.equal(t.posts.length, 0);
    assert.equal(t.events.length, 0);
  });

  await scenario('설명회 ④ 지우기: 신청이 있으면 DB 거절 문구 그대로(내리기를 쓰세요)', async () => {
    const page = await newPage(390);
    const t = { ...pair('published'), inquiries: [{ id: 'q1', center_id: 'songdo', event_id: 'ev-a', status: 'new' }] };
    await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-pair-manage] [data-action="delete"]').click();
    // DB 가 보낸 한국어 거절 문구는 그대로 보인다(supabase/event-notice.sql — 운영 DB 문구는 이 PR 범위 밖이라 그대로)
    await page.getByText('신청이 있는 설명회·간담회는 지울 수 없습니다. 내리기를 쓰세요.').waitFor();
    assert.equal(t.posts.length, 1);
  });

  // ── 재채점 재작업 #67(owner-fix.e2e.mjs N1 · N4 · N6)이 설명회·간담회 틀에서도 그대로 되는지 ─────────────
  const DRAFT = 'weiz.admin.draft';
  const draftKeys = (page) => page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).sort(), DRAFT);
  const waitStored = (page) => page.locator('[data-autosave]', { hasText: '이 기기에 자동 보관' }).first().waitFor();

  await scenario('설명회 #67 N1: 원장님이 확인 대기 짝을 고치다 새로 고침 → 보관본을 지우지 않고 이어 쓰기(일정 칸까지) → [고쳐서 공개]에 이어 쓴 값', async () => {
    const page = await newPage(390);
    const t = pair('pending');
    const log = await mock(page, ref, { admin: OWNER, tables: t });
    await page.goto(`${base}/admin/write/?id=801&from=review`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-field="ev_target"]').fill('초5~중2 학부모');
    await page.locator('[data-topic] input').first().fill('가짜 시험 새로 고침 전 내용');
    await waitStored(page);
    assert.deepEqual(await draftKeys(page), [`${DRAFT}:${OWNER.id}:notice:801`]);
    await page.reload();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-resume]').waitFor();
    assert.equal(await page.locator('[data-field="ev_target"]').inputValue(), '초5~중2 학부모', '새로 고침 뒤 일정 칸을 잃었습니다');
    assert.equal(await page.locator('[data-topic] input').first().inputValue(), '가짜 시험 새로 고침 전 내용');
    assert.deepEqual(await draftKeys(page), [`${DRAFT}:${OWNER.id}:notice:801`], '새로 고침 뒤 보관본이 지워졌습니다');
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    await next(page);
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    await page.locator('[data-post-actions] [data-action="fix-publish"]').click();
    await page.waitForURL(/\/admin\/review\/$/);
    assert.equal(t.events[0].target, '초5~중2 학부모');
    assert.deepEqual(t.posts[0].template_data.topics, ['가짜 시험 새로 고침 전 내용']);
    assert.equal(rpcs(log, 'event_notice_update').at(-1).body.p_status, 'published');
    assert.equal(rpcs(log, 'event_notice_set_status').length, 0, '고쳐서 공개가 상태 함수를 따로 불렀습니다');
    assert.deepEqual(await draftKeys(page), [], '공개 뒤 보관본이 남았습니다');
  });

  await scenario('설명회 #67 N4: 새 설명회를 쓰다 다른 탭에서 로그아웃 → 이 탭도 보관을 멈추고 평문(일정 칸 포함)이 남지 않음', async () => {
    const a = await newPage(1440);
    await mock(a, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
    await a.goto(`${base}/admin/write/?from=notice`);
    await a.locator('[data-template="event_notice"]').click();
    await fillEvent(a, { title: '가짜 시험 탭A 설명회', at: '2099-05-15T10:30', location: '가짜 시험 탭A 강당', target: '김가짜 학생 학부모' });
    await waitStored(a);
    const b = await a.context().newPage();
    b.on('dialog', (d) => d.accept());
    await mock(b, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
    await b.goto(`${base}/admin/notices/`);
    await b.locator('[data-admin-logout]').click();
    await b.waitForURL(/\/admin\/login\/$/);
    await a.getByText('다른 탭에서 로그아웃했습니다').waitFor();
    // 숨은 일정 칸에 더 써도 보관하지 않는다
    await a.locator('[data-field="ev_location"]').evaluate((el) => {
      el.value = '가짜 시험 로그아웃 뒤 탭A 장소';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await a.waitForTimeout(900);
    assert.deepEqual(await draftKeys(b), [], '로그아웃 뒤 이 탭이 다시 보관했습니다');
    await a.close({ runBeforeUnload: true });
    await b.waitForTimeout(300);
    assert.deepEqual(await draftKeys(b), [], '탭을 닫을 때 다시 보관했습니다');
    assert.doesNotMatch(await b.evaluate(() => JSON.stringify(localStorage)), /탭A|김가짜/, '평문이 남았습니다');
  });

  await scenario('설명회 #67 N6: 일정 장소 · 대상의 폭 없는 글자(010(U+200B)-2345-6789 · a(U+200B)@b.com)도 확인 요청 자동 검사에 걸림', async () => {
    const ZW = String.fromCharCode(0x200b);
    const page = await newPage(390);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="event_notice"]').click();
    await fillEvent(page, { title: '가짜 시험 폭 없는 글자', at: '2099-05-15T10:30', location: `가짜 시험 강당 010${ZW}-2345-6789`, target: `문의 a${ZW}@b.com` });
    await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('가짜 시험 안내 문장입니다.');
    await next(page);
    await page.locator('[data-write-step="preview"]').waitFor();
    await next(page);
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    assert.equal(await page.locator('[data-check-kind="privacy"]').getAttribute('data-state'), 'bad');
    assert.equal(await page.locator('[data-check-kind="privacy"] [data-check-hit]').count(), 2);
    assert.match(await page.locator('[data-check-kind="privacy"]').innerText(), /장소/);
    await page.locator('[data-post-actions] button', { hasText: '확인 요청' }).click();
    await page.getByText('자동 검사에 걸려 확인 요청하지 않았습니다', { exact: false }).waitFor();
    assert.equal(rpcs(log, 'event_notice_create').length, 0, '걸린 설명회를 요청했습니다');
  });

  await scenario('설명회 운영실 · 통합 공개 짝: 아무것도 할 수 없음을 사실대로 안내(내리기 · 마감도 원장님만) · 버튼 · 쓰기 0건', async () => {
    const page = await newPage(390);
    const log = await mock(page, ref, { admin: MANAGER, tables: pair('published', { center_id: null }, { center_id: null }) });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-lock-note]').waitFor();
    assert.equal(await page.locator('[data-lock-note]').textContent(), '5개 센터 통합 일정은 총괄 관리자만 고치거나 내리거나 마감할 수 있습니다.');
    assert.equal(await page.locator('[data-action="unpublish"]').count(), 0, '운영실에게 통합 짝 [내리기]가 보입니다');
    assert.equal(await page.locator('[data-write-step="info"]').count(), 0);
    assert.equal(log.filter((l) => l.method === 'PATCH' || (l.method === 'POST' && !/^(token|user)$/.test(l.table))).length, 0);
    await checkScreen(page, '설명회 통합 공개 짝(운영실)', 390);
    await page.screenshot({ path: path.join(OUT, 'manager-common-published-390.png'), fullPage: true });
  });

  // 채점 stage5 다음 재작업 4: 저장된 짝 고치기는 event_notice_update 한 번(한 거래). 그 사이 한쪽이 바뀌었으면(두 줄 중 하나의 updated_at 이 다름)
  // 함수가 거절하고 두 줄 모두 그대로다 — 예전의 "일정만 저장된" 중간 상태가 없다. 문구는 그 사실 + DB 의 충돌 문구 그대로.
  for (const [status, admin, action, side, width] of [
    ['published', OWNER, 'fix-publish', 'posts', 360],
    ['draft', MANAGER, 'request', 'events', 1440],
  ]) {
    await scenario(`설명회 저장된 짝 고치기 실패(${status} · ${side === 'posts' ? '글' : '일정'} 쪽이 그 사이 바뀜) ${width}px: 함수 한 번 · 두 줄 모두 그대로 · "일정과 안내 글 둘 다 저장하지 않았습니다" · 기기 보관`, async () => {
      const page = await newPage(width);
      page.on('dialog', (d) => d.accept());
      const t = pair(status);
      const before = JSON.stringify(t);
      const log = await mock(page, ref, { admin, tables: t });
      await page.goto(`${base}/admin/write/?id=801`);
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-field="ev_location"]').fill('가짜 시험 바뀐 장소 5층');
      await page.locator('[data-field="title"]').fill('가짜 시험 겨울 설명회(장소 변경)');
      await next(page);
      await page.locator('[data-write-step="preview"]').waitFor();
      await next(page);
      await page.locator('[data-write-step="request"]').waitFor();
      await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor().catch(() => undefined);
      t[side][0].updated_at = '2026-12-06T09:59:00Z'; // 그 사이 다른 곳에서 한쪽만 바뀜
      const changed = JSON.stringify(t);
      await page.locator(`[data-post-actions] [data-action="${action}"]`).click();
      const msg = await page.locator('[data-post-error]:not([hidden])').textContent({ timeout: 10_000 });
      assert.equal(msg, `일정과 안내 글 둘 다 저장하지 않았습니다. ${CONFLICT} 쓰던 내용은 이 기기에 남아 있습니다.`);
      assert.notEqual(changed, before);
      assert.equal(JSON.stringify(t), changed, '거절된 고치기가 줄을 바꿨습니다(두 줄 모두 그대로여야 함)');
      assert.equal(t.events[0].location, '가짜 시험 3층 강의실', '일정이 바뀌었습니다');
      assert.equal(t.posts[0].title, '가짜 시험 겨울 설명회', '글이 바뀌었습니다');
      assert.deepEqual([t.events[0].status, t.posts[0].status], [status, status]);
      assert.equal(patches(log).length, 0, '한쪽씩 고치기(PATCH)가 남아 있습니다');
      assert.equal(rpcs(log, 'event_notice_update').length, 1);
      assert.equal(rpcs(log, 'event_notice_set_status').length, 0, '고치기 실패 뒤 상태 함수를 불렀습니다');
      const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft') && k.endsWith(':notice:801')));
      assert.equal(kept.length, 1, '쓰던 내용을 기기에 보관하지 않았습니다');
      await checkScreen(page, `설명회 고치기 실패(${status})`, width);
      await page.screenshot({ path: path.join(OUT, `update-fail-${status}-${width}.png`), fullPage: true });
    });
  }

  await scenario('설명회 저장된 짝 고치기: 함수가 없으면(PGRST202) 함수 없음 문구 · 두 줄 그대로', async () => {
    const page = await newPage(390);
    const t = pair('draft');
    const before = JSON.stringify(t);
    const log = await mock(page, ref, { admin: MANAGER, tables: t, missingRpc: ['event_notice_update'] });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-field="ev_location"]').fill('가짜 시험 바뀐 장소 5층');
    await page.locator('[data-post-actions] [data-action="draft"]').click();
    const msg = await page.locator('[data-post-error]:not([hidden])').textContent({ timeout: 10_000 });
    assert.equal(msg, '설명회 저장 기능을 서버에서 찾지 못했습니다. 저장하지 않았습니다. 총괄 관리자에게 알리세요. 쓰던 내용은 이 기기에 남아 있습니다.');
    assert.equal(JSON.stringify(t), before);
    assert.equal(patches(log).length, 0);
  });

  // 채점 stage5-rework 다음 재작업 F: 고치기 실패 — 권한(42501) · 제약(23514) · 형변환(22P02) · 응답 잃음 뒤 다시 누름
  /** 저장된 짝(임시)을 열어 장소를 바꾸고 [임시 저장]을 누른다. prepare(t, page) 는 누르기 전에 표 · 경로를 바꾼다. */
  async function failedUpdate(prepare) {
    const page = await newPage(390);
    const t = pair('draft');
    const log = await mock(page, ref, { admin: MANAGER, tables: t });
    await page.goto(`${base}/admin/write/?id=801`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-field="ev_location"]').fill('가짜 시험 바뀐 장소 5층');
    await prepare?.(t, page);
    const before = JSON.stringify(t);
    await page.locator('[data-post-actions] [data-action="draft"]').click();
    const msg = await page.locator('[data-post-error]:not([hidden])').textContent({ timeout: 20_000 });
    const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft') && k.endsWith(':notice:801')));
    return { page, t, log, before, msg, kept };
  }

  await scenario('설명회 저장된 짝 고치기: 권한 거절(42501) — "둘 다 저장하지 않았습니다" + DB 문구 · 두 줄 그대로 · 기기 보관', async () => {
    // 연 뒤 일정이 이 운영실이 다룰 수 없는 줄이 됨(다른 센터 · 비공개) → 함수의 update … where can_manage 가 0줄 → 42501
    const r = await failedUpdate((t) => {
      t.events[0].center_id = 'cheongna';
    });
    assert.equal(r.msg, '일정과 안내 글 둘 다 저장하지 않았습니다. 일정을 찾을 수 없거나 이 일정을 고칠 권한이 없습니다. 덮어쓰지 않았습니다. 쓰던 내용은 이 기기에 남아 있습니다.');
    assert.equal(JSON.stringify(r.t), r.before, '거절된 고치기가 줄을 바꿨습니다');
    assert.equal(r.t.events[0].location, '가짜 시험 3층 강의실');
    assert.equal(rpcs(r.log, 'event_notice_update').length, 1);
    assert.equal(patches(r.log).length, 0);
    assert.equal(r.kept.length, 1, '쓰던 내용을 기기에 보관하지 않았습니다');
  });

  for (const [code, message] of [
    ['23514', 'new row for relation "events" violates check constraint "events_capacity_chk"'],
    ['22P02', 'invalid input syntax for type integer: "12.0"'],
  ]) {
    await scenario(`설명회 저장된 짝 고치기: 정원 ${code === '23514' ? '제약(23514)' : '형변환(22P02)'} 거절 — 한국어 정원 문구 · 영어 원문 없음 · 두 줄 그대로`, async () => {
      // 화면이 먼저 정수 1~10000 만 보내므로 이 DB 거절은 화면 검사와 DB 가 어긋날 때만 난다 — 그 응답을 그대로 흉내 낸다(함수는 거래 전체 취소)
      const r = await failedUpdate((_t, page) =>
        page.route('**/rest/v1/rpc/event_notice_update', (route) => route.fulfill({ status: 400, json: { code, message, details: null, hint: null } })),
      );
      assert.equal(r.msg, '일정과 안내 글 둘 다 저장하지 않았습니다. 정원은 1~10000 사이 숫자로 적으세요. 쓰던 내용은 이 기기에 남아 있습니다.');
      assert.doesNotMatch(r.msg, /invalid|violates|저장하지 못했습니다:/);
      assert.equal(JSON.stringify(r.t), r.before);
      assert.equal(r.kept.length, 1);
    });
  }

  await scenario('설명회 저장된 짝 고치기: 응답도 확인도 잃은 요청(서버는 저장) 뒤 남이 더 고쳤으면, 다시 눌러도 덮어쓰지 않고 앞 요청이 저장됐을 수 있다고 알림(남이 고치지 않았으면 이어 저장 — admin-badnet)', async () => {
    let calls = 0;
    let cut = true;
    const r = await failedUpdate(async (t, page) => {
      // 저장됐는지 다시 읽는 것도 닿지 않는다
      await page.route('**/rest/v1/{posts,events}?*', (route) => (cut && calls ? route.abort('failed') : route.fallback()));
      await page.route('**/rest/v1/rpc/event_notice_update', async (route) => {
        calls += 1;
        if (calls > 1) return route.fallback(); // 두 번째부터는 가짜 DB(mock.mjs) 그대로 — 두 줄 updated_at 이 바뀌어 P0001
        // 첫 요청: 서버(가짜 DB 규칙)는 저장하고 응답만 끊긴다
        const done = rpcCall({ fn: 'event_notice_update', args: JSON.parse(route.request().postData() ?? '{}'), admin: MANAGER, tables: t, now: '2026-12-06T08:30:00Z' });
        assert.equal(done.error ?? null, null, '첫 요청이 가짜 DB 에서 저장되지 않았습니다');
        return route.abort('failed');
      });
    });
    assert.equal(r.msg, '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요. 쓰던 내용은 이 기기에 남아 있습니다.');
    assert.equal(r.t.events[0].location, '가짜 시험 바뀐 장소 5층', '첫 요청이 서버에 저장된 상태여야 합니다');
    cut = false;
    Object.assign(r.t.events[0], { capacity: 77, updated_at: '2026-12-06T09:00:00Z' });
    const saved = JSON.stringify(r.t);
    await r.page.locator('[data-post-actions] [data-action="draft"]').click();
    await r.page.waitForFunction(() => /앞 저장 요청/.test(document.querySelector('[data-post-error]:not([hidden])')?.textContent ?? ''), null, { timeout: 10_000 });
    const msg = await r.page.locator('[data-post-error]:not([hidden])').textContent();
    assert.equal(msg, '이번 요청은 저장하지 않았습니다(일정 · 안내 글 둘 다 그대로). 연결이 끊겼던 앞 저장 요청이 이미 저장됐을 수 있습니다. 다시 열어 확인하세요. 쓰던 내용은 이 기기에 남아 있습니다.');
    assert.doesNotMatch(msg ?? '', /다른 곳/);
    assert.equal(calls, 2);
    assert.equal(JSON.stringify(r.t), saved, '두 번째 요청이 줄을 바꿨습니다');
    await checkScreen(r.page, '설명회 고치기 응답 잃음 뒤 충돌', 390);
    await r.page.screenshot({ path: path.join(OUT, 'update-lost-then-conflict-390.png'), fullPage: true });
  });
}
