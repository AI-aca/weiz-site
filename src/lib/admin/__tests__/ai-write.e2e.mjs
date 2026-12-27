/**
 * 글 만들기 "만들기" 걸음(AI, 글 자동화 7단계 W4) 가짜 응답 시험 — 서버 함수 ai-write 를 부르지 않는다.
 * Playwright 가 /functions/v1/ai-write 요청을 가로채 계획서 Ai7Nq4Wd9Kx2Lm6 1-B 모양의 가짜 응답을 돌려준다(mock.mjs functions['ai-write']).
 * 실제 DB · AI API 에 닿지 않는다. 시험 글은 "[가짜]" 값, 가짜 AI 문장은 대괄호를 쓸 수 없어(원칙 1 ⑧) "가짜" 를 붙인다.
 *
 * - 만들기 걸음 → 성공 → [이 글 쓰기] → 미리보기 → 확인 요청: 보낸 요청(사실 값 없음 · 가린 메모) · 저장 순서(임시저장 → post_sources → 확인 요청)
 * - 메모는 기기에 자동 보관하지 않음(보관본 · 다시 열기)
 * - 실패 화면: 꺼짐(off · 함수 없음 404) · 키(key) · 우리 한도(limit_ours) · 구글 한도(limit_google) · 느린 응답(timeout · HTTP 504) → 계획서 1-F 문구 + [AI 글 없이 직접 쓰기]
 * - 자동 검사에 걸림 1 · 2번째(고칠 점 적고 다시 만들기) → 3번째(남은 0번) 화면 → [AI 글을 고쳐 쓰기]
 * - 성공 응답이라도 화면 검사(원칙 1)에 걸리면 걸림으로 보임
 * - 만드는 중: 버튼 잠김 · "글을 만드는 중입니다(최대 2분)" · 두 번 눌러도 한 번만 부름
 * - 원장님에게만 더 보이는 줄(결제 · 기록 번호)
 * - 원장님 확인 화면의 "AI 가 쓴 글"(지금 글과 같음 / 고침)
 * - 걸린 초안 남음 검사: [AI 글을 고쳐 쓰기] 그대로면 확인 요청(운영실) · 공개(원장님 새 글 · 확인 화면 · 글 목록 편집기) 막음, 띄어쓰기만 바꿔도 막음, 고치면 통과
 * - 재확인 구멍: 보이지 않는 글자 1자 끼우기 · 다른 칸으로 옮기기 · 저장 전 새로 고침(운영실 · 원장님)도 막음
 * - HTTP 401 은 본문 모양과 관계없이 로그인 만료(게이트웨이 Invalid JWT)
 * - 통신 끊김 · 시간 초과 뒤 되찾기(aiRecoverScenarios — 계획서 Kq7Vm2Rx9Tn4Wb8): 서버가 만드는 중이면 [AI 로 글 만들기] 숨김 · [결과 불러오기],
 *   서버 기록(passed)으로 글 되찾기(추가 호출 0), 다른 메모의 기록은 불러오지 않음, 걸림 기록은 남은 횟수만. 되찾기만: AI_RECOVER_ONLY=1
 * 화면마다 axe · 가로 스크롤 · 44px · 16px(checkScreen), 360px 고정 줄(checkBar). 캡처 reports/write/ai-*.png (360 · 390)
 *
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 혼자 돌리기: npm run build(가짜 주소 빌드) 후
 *   PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 node src/lib/admin/__tests__/ai-write.e2e.mjs
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANAGER, OWNER, ROOT, SLOW_MS, checkScreen, mock, slow } from './mock.mjs';
import { checkBar, fillClass, request, shot, stepNow, waitDrawn } from './write.e2e.mjs';
import { AI_TEXT, FAIL_TEXT } from '../ai-write.ts';
import { fakeImages, lookRow } from './look-write.e2e.mjs';
import { tables as auditTables } from '../../../../scripts/admin-audit/screens.mjs';
import { STORY_CATEGORIES } from '../../posts.ts';
import { handle as aiWriteHandle } from '../../../../supabase/functions/ai-write/handler.ts';
import { WANT as MAKE_TEXT, assertFirstView, cap, directLanding, firstView } from './make-polish.mjs';

const OUT = path.join(ROOT, 'reports', 'write');
const WIDTHS = [360, 390];
const HEIGHT = 844;

/** 계획서 1-F 문구(화면 ../ai-write.ts FAIL_TEXT 와 같아야 함) */
const FAIL = {
  off: '지금은 AI 글 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  key: '지금은 AI 글 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  billing: '지금은 AI 글 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.',
  limit_ours: '오늘 만들기 횟수를 다 썼습니다. 밤 12시가 지나면 다시 쓸 수 있습니다. 지금은 직접 써 주세요.',
  limit_google: '요청이 몰려 잠시 쓸 수 없습니다. 잠시 뒤 다시 누르거나 직접 써 주세요.',
  timeout: '응답이 늦어 멈췄습니다. 다시 누르거나 직접 써 주세요.',
  auth: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
};
const POST_LIMIT = '이 글의 만들기 횟수를 다 썼습니다. 아래 글을 직접 고쳐 쓰거나 새로 써 주세요.';
const FINAL = '자동 검사를 3번 통과하지 못했습니다. [AI 글을 고쳐 쓰기]로 아래 글을 고치거나 [AI 글 없이 직접 쓰기]로 새로 써 주세요.';

const MEMO = '[가짜] 여름 특강 반을 새로 엽니다. 문의 010-1234-5678';
/** 걸린 초안 본문 · 이유(아래 REJECTED) */
const REJ_BODY = '가짜 안내입니다. 토요일 오전에 시작합니다.';
const REJ_WHY = '원칙 1: AI 글에는 요일 · 때를 쓰지 않습니다.';
/** 화면에 보이는 이유 — 옛 서버 응답 · 옛 기록의 "원칙 1:" 같은 내부 용어는 빼고 보인다(2026-12-09) */
const REJ_SHOWN = 'AI 글에는 요일 · 때를 쓰지 않습니다.';
/** 걸린 문장 남음 막음 문구(../ai-sources.ts LEFT_TEXT.blocked 와 같아야 함) */
const LEFT_BLOCKED = (act) => `AI 초안에서 자동 검사에 걸린 문장이 고치지 않은 채 남아 있어 ${act}하지 않았습니다. 위 "AI 초안에서 걸렸던 문장" 목록의 문장을 고치거나 지운 뒤 다시 누르세요.`;
const PASSED = (n, left) => ({
  ok: true,
  run_id: 100 + n,
  title: '가짜 학급 개설 안내',
  summary: '가짜 새 반을 안내합니다.',
  body: '가짜 안내 문장입니다. 반 정보는 아래 표에서 확인해 주세요.\n\n가짜 이어지는 문단입니다.',
  checks: { passed: true, hits: [] },
  tries_left: left,
  masked: 0,
  mode: 'fake',
});
const REJECTED = (n, left) => ({
  ok: false,
  reason: 'rejected',
  run_id: 200 + n,
  draft: { title: '가짜 여름 특강 안내', summary: '가짜 요약입니다.', body: REJ_BODY },
  hits: [{ rule: 'day_time', field: 'body', sentence: REJ_BODY, match: '토요일', why: REJ_WHY }],
  tries_left: left,
  masked: 0,
  mode: 'fake',
});

/** 운영실 새 학급개설안내 → 반 한 줄 → 만들기 걸음 */
async function toMake(page, base) {
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="class_open"]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
  assert.equal(await stepNow(page), 'make');
}

/** 원장님 새 학급개설안내(통합) → 만들기 걸음 */
async function ownerToMake(page, base) {
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="class_open"]').click();
  // 원장 결정 2026-12-21: 통합은 기본값이 아니라 고르는 보기
  await page.locator('[data-write-step="info"] [data-field="center_id"]').selectOption({ label: '통합 (5개 센터 전체)' });
  await fillClass(page, 1, { name: '[가짜] 반 A', subject: '과학', grade: '중1', days: ['토'], start: '10:00', end: '', date: '' });
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
}


/** 설명회·간담회·행사 AI(관리자 점검 1220 (가) 2) — 서버 handler.ts 성공 응답 모양 */
const EV_PASSED = (left) => ({
  ok: true,
  run_id: 301,
  title: '가짜 학습 계획 세우기 설명회 안내',
  summary: '가짜 학습 계획 세우기을 소개하는 자리입니다.',
  body: '가짜 안내 문장입니다. 학습 계획 세우기을 소개합니다.\n\n가짜 이어지는 문단입니다.',
  checks: { passed: true, hits: [] },
  tries_left: left,
  masked: 0,
  mode: 'fake',
});
/** 일정 칸 값 — AI 에게 가면 안 되는 값(날짜 · 시각 · 장소 · 대상 · 정원) */
const EV_FACTS = ['2099-03-02', '14:30', '가짜 시험 3층 강의실', '중1~중2 학부모', '"30"'];
/** 운영실 새 설명회: 일정 칸 · 다루는 내용만 넣고(제목 · 본문 비움) [다음] → 만들기 걸음 */
async function evToMake(page, base) {
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="event_notice"]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.locator('[data-field="ev_at"]').fill('2099-03-02T14:30');
  await page.locator('[data-field="ev_location"]').fill('가짜 시험 3층 강의실');
  await page.locator('[data-field="ev_target"]').fill('중1~중2 학부모');
  await page.locator('[data-field="ev_capacity"]').fill('30');
  // 다루는 내용은 [더 넣기] 접기 안
  await page.locator('[data-more="event_notice"] > summary').click();
  await page.locator('[data-topics-add]').click();
  await page.locator('[data-topic] input').first().fill('가짜 시험 학습 계획 세우기 소개');
  assert.match(await page.locator('[data-write-step="info"] [data-field="title"]').locator('xpath=ancestor::*[contains(@class,"adm-field")][1]').textContent(), /AI 로 만들면 지금은 비워 두어도 됩니다\. 다음 걸음에서 AI 가 채웁니다/);
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
  assert.equal(await stepNow(page), 'make');
}

const makeBtn = (page) => page.locator('[data-ai-make]');
const aiCalls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-write');

export async function aiWriteScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  // ── 사이트 채점 1227b 5절: 설명 글과 "AI 에게 전할 말" 이름표 사이 = 다른 칸 사이와 같은 16px
  const SHOTS = process.env.ADMIN_FIX_SHOTS;
  const pick = async (page, tpl, from) => {
    await page.goto(`${base}/admin/write/?from=${from}`);
    await page.locator(`[data-template="${tpl}"]`).click();
    await page.locator('[data-write-step="info"]').waitFor();
  };
  const nextToMake = async (page) => {
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="make"]').waitFor();
  };
  const newToMake = async (page, tpl) => (await pick(page, tpl, 'notice'), nextToMake(page));
  const savedToMake = async (page, query) => (await page.goto(`${base}/admin/write/?${query}`), nextToMake(page));
  for (const width of [360, 1280]) {
    // AI 에게 글을 적어 보내는 칸이 있는 글 종류 모두(../ai-write.ts AI_TEMPLATES 여섯 + 센터 이모저모 + 소식지). 입시정보의 칸은 주요 정보 걸음에 있다
    for (const [kind, file, open] of [
      ['개강반', 'class', (page) => toMake(page, base)],
      ['일반 공지', 'general', (page) => newToMake(page, 'general_notice')],
      ['설명회', 'event', (page) => evToMake(page, base)],
      ['수업 살펴보기', 'look', (page) => savedToMake(page, 'id=85')],
      ['학습노트', 'note', (page) => savedToMake(page, 'id=86')],
      ['센터 이모저모', 'misc', (page) => savedToMake(page, 'id=87&misc=1')],
      ['소식지', 'newsletter', (page) => pick(page, 'newsletter', 'notice')],
      ['입시정보', 'admission', async (page) => {
        // 입시정보는 틀 고르기를 건너뛰고 주요 정보부터 열린다
        await page.goto(`${base}/admin/write/?from=admission`);
        await page.locator('[data-adm-fields]').waitFor();
      }],
    ]) {
      await scenario(`간격1228 ${width}px ${kind} AI 칸: 설명 글과 "AI 에게 전할 말" 이름표 사이가 다른 칸과 같은 16px`, async () => {
        const page = await newPage(width, { height: 844 });
        await fakeImages(page);
        const posts = [
          lookRow(85),
          lookRow(86, { category: '학습노트 및 우수일기', template: 'study_note' }, { lesson: undefined, activities: undefined, strength: '[가짜] 개념을 색으로 나눠 정리' }),
          lookRow(87, { category: '센터 이모저모', template: null }, { lesson: undefined, subject: undefined, grade: undefined, activities: undefined }),
        ];
        await mock(page, ref, { admin: kind === '입시정보' ? OWNER : MANAGER, tables: { posts, post_sources: [], events: [] }, functions: { 'ai-write': () => PASSED(1, 2) } });
        await open(page);
        const memo = page.locator('textarea[data-field="memo"], [data-nl-ai] .adm-field textarea').first();
        await memo.waitFor();
        // 이름표 윗선 - 그 칸 바로 위에 보이는 것의 아랫선
        const got = await memo.evaluate((el) => {
          const box = el.closest('.adm-field');
          let up = box.previousElementSibling;
          while (up && !up.getClientRects().length) up = up.previousElementSibling;
          const label = document.querySelector(`label[for="${el.id}"]`);
          return { gap: up ? Math.round(label.getBoundingClientRect().top - up.getBoundingClientRect().bottom) : null, label: label.textContent, up: up?.className ?? null };
        });
        console.log(`  간격 ${width} ${kind}: ${got.gap}px (위: ${got.up}, 이름표: ${got.label})`);
        if (SHOTS) await memo.locator('xpath=ancestor::*[self::section or self::fieldset or @data-adm-fields][1]').screenshot({ path: path.join(SHOTS, `ai-${file}-${width}.png`) });
        assert.equal(got.gap, 16, `설명 글과 이름표 사이 ${got.gap}px`);
        await checkScreen(page, `간격 ${kind} ${width}`, width);
      });
    }
    await scenario(`분류1228 ${width}px 센터 이야기 목록: 분류 이름표 · 그림 자리 글이 사이트의 한글 분류 이름(가짜 자료)`, async () => {
      const page = await newPage(width);
      const t = auditTables();
      t.posts = t.posts.filter((p) => p.type === 'story');
      await mock(page, ref, { admin: MANAGER, tables: t });
      await page.goto(`${base}/admin/stories/`);
      await page.locator('[data-post-id]').first().waitFor();
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `stories-${width}.png`), fullPage: true });
      const badges = await page.locator('[data-post-id] .adm-badge:not([class*="adm-badge--"])').allTextContents();
      assert.ok(badges.length > 0, '분류 이름표가 없음');
      for (const b of badges) assert.ok(STORY_CATEGORIES.includes(b), `목록에 "${b}" 이름표`);
      for (const f of await page.locator('[data-post-id] .adm-post-card__face-text').allTextContents()) assert.doesNotMatch(f, /[A-Za-z]/, `그림 자리에 "${f}"`);
    });
  }

  // ── 관리자 점검 ai-side-1221(다섯 흐름 나란히 보기) — 개강반(A) · 설명회(D). 360x780(점검 화면 높이) 먼저
  for (const [width, height] of [[360, 780], [1280, 800]]) {
    for (const flow of ['A', 'D']) {
      await scenario(`점검1221 ${flow === 'A' ? '개강반' : '설명회'} ${width}px K1 · K2 · G1 · G11: 만들기 첫 화면에 [AI 로 글 만들기] · [다음]은 보조 · [AI 글 없이 직접 쓰기] 줄 · 칸 이름 · AI 없이 [다음] = 직접 쓰기 길`, async () => {
        const page = await newPage(width, { height });
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] }, functions: { 'ai-write': () => (flow === 'A' ? PASSED(1, 2) : EV_PASSED(2)) } });
        if (flow === 'A') await toMake(page, base);
        else await evToMake(page, base);
        const view = await firstView(page);
        await cap(page, `${flow}-${width}-make-first.png`);
        await cap(page, `${flow}-${width}-make-full.png`, true);
        assertFirstView(assert, view, `${flow} ${width}`);
        assert.equal(await page.getByLabel(MAKE_TEXT.memoLabel).count(), 1, '메모 칸 이름(G1)');
        // AI 없이 아래 [다음] → [AI 글 없이 직접 쓰기]와 같은 곳(본문 칸) · 오류 문구 없음
        await page.getByRole('button', { name: '다음', exact: true }).click();
        const a = await directLanding(page);
        await cap(page, `${flow}-${width}-direct-next.png`);
        assert.deepEqual(a, { errors: 0, focus: 'body', focusInView: true }, '[다음] 뒤');
        await page.getByRole('button', { name: '다음', exact: true }).click();
        await page.locator('[data-write-step="make"]').waitFor();
        await page.getByRole('button', { name: MAKE_TEXT.direct }).click();
        const b = await directLanding(page);
        assert.deepEqual(b, a, '[AI 글 없이 직접 쓰기] 뒤가 [다음] 뒤와 다름');
        assert.equal(aiCalls(log).length, 0);
      });
    }
  }

  await scenario('점검1221 개강반 360px G3 · G4 · G7: 고장 뒤 [AI 로 글 만들기] 위 · [AI 글 없이 직접 쓰기] 아래(같은 이름) · 걸림은 [AI 글을 고쳐 쓰기] + [AI 글 없이 직접 쓰기] · 원장님 오류 상자는 접힘', async () => {
    const page = await newPage(360, { height: 780 });
    let reply = { ok: false, reason: 'limit_google', code: 'http_503_unavailable', message: '[가짜] 서버 설명', run_id: 900, tries_left: 2, masked: 0 };
    await mock(page, ref, { admin: OWNER, tables: { posts: [] }, functions: { 'ai-write': () => reply } });
    await ownerToMake(page, base);
    await makeBtn(page).click();
    await page.locator('[data-ai-result="failed-limit_google"]').waitFor();
    await cap(page, 'A-360-broken.png', true);
    const v = await firstView(page);
    assert.equal(v.directBelow, true, '고장 뒤 [AI 글 없이 직접 쓰기]가 [AI 로 글 만들기] 아래가 아님');
    assert.equal(v.directCount, 1);
    assert.equal(await page.getByRole('button', { name: '직접 쓰기로 계속' }).count(), 0, '옛 이름');
    // 총괄 관리자에게만 보이는 오류 상자: 접힌 "자세한 오류 정보" — 코드 · 서버 설명 · 기록 번호
    const owner = page.locator('[data-ai-owner]');
    assert.equal(await owner.evaluate((el) => el.tagName), 'DETAILS');
    assert.equal(await owner.evaluate((el) => el.open), false);
    assert.equal((await owner.locator('summary').textContent()).trim(), MAKE_TEXT.ownerFail);
    const text = await owner.textContent();
    for (const want of ['코드: http_503_unavailable', '서버 설명: [가짜] 서버 설명', '기록 번호 900']) assert.ok(text.includes(want), `${want} 없음: ${text}`);
    // 걸림: [AI 글을 고쳐 쓰기](AI 글을 넣고 고침) · [AI 글 없이 직접 쓰기](본문 칸으로) 이름이 결과를 말한다
    reply = REJECTED(2, 1);
    await makeBtn(page).click();
    await page.locator('[data-ai-result="rejected"]').waitFor();
    await cap(page, 'A-360-reject.png', true);
    assert.equal(await page.getByRole('button', { name: MAKE_TEXT.fix }).count(), 1);
    assert.equal(await page.getByRole('button', { name: MAKE_TEXT.direct }).count(), 1);
    assert.equal(await page.getByRole('button', { name: '직접 고쳐 쓰기', exact: true }).count(), 0, '옛 이름');
  });

  for (const [width, height] of [[360, 780], [1280, 800]]) {
    await scenario(`점검1221 개강반 ${width}px G10: [이 글 쓰기] 뒤 미리보기 [AI 글 넣기 전으로 되돌리기](한 번) → 넣기 전 제목 · 요약 · 본문`, async () => {
      const page = await newPage(width, { height });
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': () => PASSED(1, 2) } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="class_open"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
      await page.locator('[data-write-step="info"] [data-field="title"]').fill('[가짜] 손으로 쓴 제목');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      const title = page.locator('[data-write-step="preview"] [data-field="title"]');
      assert.equal(await title.inputValue(), PASSED(1, 2).title);
      const undo = page.getByRole('button', { name: MAKE_TEXT.undo });
      await undo.scrollIntoViewIfNeeded();
      await cap(page, `A-${width}-undo.png`);
      assert.equal(await undo.count(), 1, '되돌리기 단추 없음');
      // 학급개설안내: 제목 · 요약 · 본문만(수업 살펴보기 말 없음 — 1221b G3)
      assert.doesNotMatch(await page.locator('[data-ai-undo] .adm-help').textContent(), /수업 살펴보기|\[참고\]|대표 사진/, `학급개설안내 ${width}: 되돌리기 도움말`);
      await undo.click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.equal(await title.inputValue(), '[가짜] 손으로 쓴 제목');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), '');
      assert.equal(await page.getByRole('button', { name: MAKE_TEXT.undo }).count(), 0, '한 번 뒤에도 단추');
      await cap(page, `A-${width}-undone.png`);
    });
  }

  // PR #291 채점 막힘 1: 되돌리기는 [이 글 쓰기]가 덮어쓴 제목 · 요약 · 본문만 — AI 뒤 사람이 고친 반 이름은 그대로
  for (const [width, height] of [[360, 780], [1280, 800]]) {
    await scenario(`PR291 막힘1 개강반 ${width}px G10: AI 뒤 고친 반 이름은 [AI 글 넣기 전으로 되돌리기] 뒤에도 그대로 · 제목 · 본문만 넣기 전으로`, async () => {
      const page = await newPage(width, { height });
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': () => PASSED(1, 2) } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="class_open"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      // AI 를 넣은 뒤 주요 정보에서 반 이름을 고친다
      await page.locator('[data-write-step="preview"] [data-goto="info"]').first().click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.locator('[data-class-row="1"] [data-class-field="name"]').fill('[가짜] 고친 반');
      for (let i = 0; i < 3 && !(await page.locator('[data-write-step="preview"]').count()); i += 1) {
        await page.getByRole('button', { name: '다음', exact: true }).click();
        await page.waitForTimeout(300);
      }
      await page.locator('[data-write-step="preview"]').waitFor();
      const undo = page.getByRole('button', { name: MAKE_TEXT.undo });
      await undo.scrollIntoViewIfNeeded();
      await undo.click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').inputValue(), '', '제목이 넣기 전으로 돌아오지 않음');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), '');
      await cap(page, `A-${width}-undo-keep.png`);
      await page.locator('[data-write-step="preview"] [data-goto="info"]').first().click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await page.locator('[data-class-row="1"] [data-class-field="name"]').inputValue(), '[가짜] 고친 반', 'AI 뒤 고친 반 이름까지 되돌림');
      await cap(page, `A-${width}-undo-keep-info.png`);
    });
  }

  for (const width of WIDTHS) {
    await scenario(`AI 만들기 ${width}px: 메모 → 성공 → [이 글 쓰기] → 미리보기 → 확인 요청(사실 값 안 보냄 · 가린 메모 · 임시저장 → 원본 기록 → 요청)`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => PASSED(1, 2) } });
      await toMake(page, base);
      assert.deepEqual(await page.locator('[data-step-nav] li').evaluateAll((els) => els.map((e) => e.dataset.step)), ['pick', 'info', 'make', 'preview', 'request']);
          assert.equal(await page.locator('[data-step-nav] [data-step="make"]').evaluate((e) => e.firstChild.textContent), '만들기');
      await page.getByLabel('AI 에게 전할 말').fill(MEMO);
      await page.locator('[data-ai-masked]', { hasText: '1곳' }).waitFor();
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '3');
      await checkScreen(page, `만들기 ${width}`, width);
      await checkBar(page, `만들기 ${width}`, width, HEIGHT);
      await shot(page, `ai-make-${width}.png`);
      // 메모는 이 기기 보관본에 들어가지 않는다(자동 보관 0.6초 뒤에도)
      await page.waitForTimeout(900);
      const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).map((k) => localStorage.getItem(k)).join('\n'));
      assert.ok(!stored.includes('여름 특강'), '메모가 기기 보관본에 들어감');

      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      const sent = aiCalls(log)[0].body;
      assert.equal(sent.template, 'class_open');
      assert.equal(sent.center_id, 'songdo');
      assert.equal(sent.post_id, null);
      assert.deepEqual(sent.data, { classes: [{ subject: '수학', desc: '' }] }, '과목 · 한 줄 설명만 보내야 함');
      for (const fact of ['반 A', '초5', '16:00', '17:30', '2027-06-07']) assert.ok(!JSON.stringify(sent).includes(fact), `사실 값 ${fact} 를 보냄`);
      assert.ok(!sent.memo.includes('010-1234-5678') && sent.memo.includes('[전화번호]'), '메모를 가리지 않고 보냄');
      assert.equal('again_reason' in sent, false);
      assert.equal(sent.screen_masked, 1, '화면이 먼저 가린 수(전화번호 1곳)를 보내지 않음');
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '2');
      assert.equal(await page.locator('[data-ai-draft] dd').first().textContent(), '가짜 학급 개설 안내');
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-ai-result-title')), true, '결과 제목으로 초점');
      await checkScreen(page, `만들기 성공 ${width}`, width);
      await checkBar(page, `만들기 성공 ${width}`, width, HEIGHT);
      await shot(page, `ai-passed-${width}.png`);

      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      const frame = page.frameLocator('[data-preview-frame]');
      assert.equal(await frame.locator('h1').textContent(), '가짜 학급 개설 안내');
      assert.ok(await frame.locator('.post-table--classes').count(), '반 표가 없습니다');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), PASSED(1, 2).body);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      // 저장 순서: 새 글 임시저장(POST) → post_sources(POST upsert) → 확인 요청(PATCH pending)
      const order = log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD').map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`);
      assert.deepEqual(order, ['POST posts draft', 'POST post_sources', 'PATCH posts pending']);
      const src = log.find((l) => l.table === 'post_sources' && l.method === 'POST').body;
      assert.equal(src.post_id, 501);
      assert.deepEqual(src.input, { template: 'class_open', data: { classes: [{ subject: '수학', desc: '' }] } });
      assert.ok(src.memo.includes('[전화번호]') && !src.memo.includes('010-1234-5678'), '원본 기록의 메모를 가리지 않음');
      assert.deepEqual(src.ai_output, { run_id: 101, run_ids: [101], title: '가짜 학급 개설 안내', summary: '가짜 새 반을 안내합니다.', body: PASSED(1, 2).body, passed: true, hits: [] });
      const patch = log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body;
      assert.equal(patch.title, '가짜 학급 개설 안내');
      await page.locator('[data-write-done="pending"]').waitFor();
    });
  }


  // ── 설명회·간담회·행사 AI(관리자 점검 1220 (가) 2): 제목 · 본문 없이 만들기 걸음 → 종류 · 다루는 내용 · 더 전할 말만 보냄 → [이 글 쓰기] → 일정 상자는 일정 칸 값 그대로
  for (const width of [360, 1280]) {
    await scenario(`설명회 AI ${width}px 점검1220 가-2: 제목 · 본문 비우고 [다음] → 만들기 → 성공 → [이 글 쓰기] → 미리보기(일정 상자는 일정 칸 값) → 확인 요청(임시저장 짝 → 원본 기록 → 요청)`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const tables = { posts: [], events: [], post_sources: [] };
      const log = await mock(page, ref, { admin: MANAGER, tables, keepInserts: true, functions: { 'ai-write': () => EV_PASSED(2) } });
      await evToMake(page, base);
      assert.deepEqual(await page.locator('[data-step-nav] li').evaluateAll((els) => els.map((e) => e.dataset.step)), ['pick', 'info', 'make', 'preview', 'request']);
      assert.equal(await page.locator('[data-ai-intro]').textContent(), AI_TEXT.eventIntro);
      await page.getByLabel('AI 에게 전할 말').fill('[가짜] 주차는 건물 뒤편입니다. 문의 010-1234-5678');
      await checkScreen(page, `설명회 만들기 ${width}`, width);
      await checkBar(page, `설명회 만들기 ${width}`, width, HEIGHT);
      await shot(page, `ai-event-make-${width}.png`);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      const sent = aiCalls(log)[0].body;
      assert.equal(sent.template, 'event_notice');
      assert.equal(sent.center_id, 'songdo');
      assert.deepEqual(sent.data, { kind: 'briefing', topics: ['가짜 시험 학습 계획 세우기 소개'] }, '종류 · 다루는 내용만 보내야 함');
      for (const fact of EV_FACTS) assert.ok(!JSON.stringify(sent).includes(fact), `일정 값 ${fact} 를 보냄`);
      assert.ok(sent.memo.includes('[전화번호]') && !sent.memo.includes('010-1234-5678'), '메모를 가리지 않고 보냄');
      await checkScreen(page, `설명회 만들기 성공 ${width}`, width);
      await shot(page, `ai-event-passed-${width}.png`);
      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      const frame = page.frameLocator('[data-preview-frame]');
      assert.equal(await frame.locator('h1').textContent(), EV_PASSED(2).title);
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), EV_PASSED(2).body);
      // 날짜 · 시각 · 장소는 AI 가 아니라 일정 칸이 그린다(지금 규칙 그대로)
      assert.match(await page.locator('[data-ev-summary]').textContent(), /2099\. 03\. 02\.\(월\) 14:30/);
      const box = frame.locator('[data-ev="box"]');
      await box.waitFor({ timeout: 15_000 });
      assert.match(await box.textContent(), /가짜 시험 3층 강의실/);
      await checkScreen(page, `설명회 AI 미리보기 ${width}`, width);
      await shot(page, `ai-event-preview-${width}.png`);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const order = log.filter((l) => ['event_notice_create', 'event_notice_update', 'post_sources'].includes(l.table) && l.method !== 'GET' && l.method !== 'HEAD').map((l) => `${l.table}${l.body?.p_status ? ` ${l.body.p_status}` : l.body?.p_status_to ? ` ${l.body.p_status_to}` : ''}`);
      assert.equal(order[0], 'event_notice_create draft', order.join(' / '));
      assert.equal(order[1], 'post_sources', order.join(' / '));
      assert.equal(order.length, 3, order.join(' / '));
      const created = log.find((l) => l.table === 'event_notice_create').body;
      assert.equal(created.p_event.title, EV_PASSED(2).title, '일정 제목도 AI 가 쓴 제목');
      assert.equal(created.p_post.body, EV_PASSED(2).body);
      const src = log.find((l) => l.table === 'post_sources' && l.method === 'POST').body;
      assert.deepEqual(src.input, { template: 'event_notice', data: { kind: 'briefing', topics: ['가짜 시험 학습 계획 세우기 소개'] } });
      assert.equal(src.ai_output.title, EV_PASSED(2).title);
      assert.equal(src.ai_output.passed, true);
      await page.locator('[data-write-done="pending"]').waitFor();
      assert.equal(tables.posts[0].status, 'pending');
      assert.equal(tables.events[0].status, 'pending');
    });
  }

  await scenario(`설명회 AI 360px 점검1220 가-2 늦은 응답(${SLOW_MS / 1000}초): 만드는 중 줄 · 버튼 잠김 → 끊지 않고 글을 받는다`, async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] }, functions: { 'ai-write': slow(() => EV_PASSED(2)) } });
    await evToMake(page, base);
    await makeBtn(page).click();
    await page.locator('[data-ai-busy]:not([hidden])', { hasText: AI_TEXT.busy }).waitFor();
    assert.equal(await makeBtn(page).isDisabled(), true, '만드는 중 버튼이 잠기지 않음');
    await page.locator('[data-ai-result]').waitFor({ timeout: SLOW_MS + 20_000 });
    assert.equal(await page.locator('[data-ai-result]').getAttribute('data-ai-result'), 'passed', await page.locator('[data-ai-result]').innerText());
    assert.equal(aiCalls(log).length, 1);
  });

  for (const f of [
    { name: 'off', reply: { ok: false, reason: 'off', code: 'template_closed', message: '[가짜] 서버 문구', run_id: null, tries_left: null, masked: 0 }, retry: false },
    { name: 'limit_google', reply: { ok: false, reason: 'limit_google', code: 'http_429', message: '[가짜] 서버 문구', run_id: 7, tries_left: 2, masked: 0 }, retry: true },
  ]) {
    await scenario(`설명회 AI 360px 점검1220 가-2 실패(${f.name}) → 쉬운 말 · [AI 글 없이 직접 쓰기] → 직접 쓴 제목 · 본문으로 미리보기(직접 쓰는 길 그대로)`, async () => {
      const page = await newPage(360, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => f.reply } });
      await evToMake(page, base);
      await makeBtn(page).click();
      await page.locator(`[data-ai-result="failed-${f.name}"]`).waitFor();
      assert.equal(await page.locator('[data-ai-fail]').textContent(), FAIL[f.name] ?? FAIL_TEXT[f.name]);
      assert.equal(await makeBtn(page).count(), f.retry ? 1 : 0);
      await checkScreen(page, `설명회 AI 실패 ${f.name} 360`, 360);
      if (f.name === 'off') await shot(page, 'ai-event-off-360.png');
      await page.getByRole('button', { name: AI_TEXT.direct }).click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'body', '본문 칸으로 가지 않음');
      await page.locator('[data-write-step="info"] [data-field="title"]').fill('[가짜] 직접 쓴 설명회 제목');
      await page.locator('[data-write-step="info"] textarea[data-field="body"]').fill('[가짜] 직접 쓴 안내 문장입니다.');
      // 본문을 직접 썼으면 만들기 걸음을 건너 미리보기로(지금 길 그대로)
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      assert.equal(await page.frameLocator('[data-preview-frame]').locator('h1').textContent(), '[가짜] 직접 쓴 설명회 제목');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      assert.equal(log.filter((l) => l.table === 'post_sources' && l.method !== 'GET').length, 0, 'AI 글을 쓰지 않았는데 post_sources 기록');
      await page.locator('[data-write-done="pending"]').waitFor();
    });
  }

  // 관리자 점검 ai-side-1221 K2: AI 없이 [다음]은 [AI 글 없이 직접 쓰기]와 같은 곳(본문 칸) · 같은 꼴(오류 문구 없음)
  await scenario('설명회 AI 360px 점검1221 K2 만들기 걸음에서 AI 없이 [다음] → [AI 글 없이 직접 쓰기]와 같게 본문 칸(오류 없음 · AI 를 부르지 않음)', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] }, functions: { 'ai-write': () => EV_PASSED(2) } });
    await evToMake(page, base);
    const errN = () => page.locator('[data-post-error]:not([hidden]), [data-field-error]').count();
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-field'));
    // AI 를 쓰기 전 아래 [다음]은 진한 단추가 아니다(K1)
    assert.equal(await page.locator('[data-post-actions] [data-action="next"]').evaluate((b) => b.classList.contains('adm-btn--primary')), false, '[다음]이 진한 단추');
    assert.equal(await page.locator('[data-action="ai-make"]').evaluate((b) => b.classList.contains('adm-btn--primary')), true);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await errN(), 0, '오류 문구가 보입니다');
    assert.equal(await focused(), 'body');
    const viaNext = await page.evaluate(() => document.activeElement?.getBoundingClientRect().top);
    // [AI 글 없이 직접 쓰기]도 같은 곳 · 같은 꼴
    await page.locator('[data-write-step="info"] [data-field="title"]').fill('[가짜] 직접 쓴 제목');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="make"]').waitFor();
    assert.equal(await page.locator('[data-ai-direct-row]').count(), 1);
    await page.getByRole('button', { name: 'AI 글 없이 직접 쓰기' }).click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await errN(), 0);
    assert.equal(await focused(), 'body');
    assert.ok(Math.abs((await page.evaluate(() => document.activeElement?.getBoundingClientRect().top)) - viaNext) < 2, '같은 자리가 아닙니다');
    assert.equal(aiCalls(log).length, 0);
  });

  await scenario('AI 만들기 360px: 메모는 다시 열면 비어 있다(기기 보관 안 함) · 만드는 중 버튼 잠김 · 두 번 눌러도 한 번', async () => {
    const page = await newPage(360, { height: HEIGHT });
    let release;
    const gate = new Promise((r) => (release = r));
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': async () => (await gate, PASSED(1, 2)) } });
    await toMake(page, base);
    await page.getByLabel('AI 에게 전할 말').fill(MEMO);
    await makeBtn(page).click();
    await page.locator('[data-ai-busy]:not([hidden])', { hasText: '글을 만드는 중입니다(최대 2분)' }).waitFor();
    assert.equal(await makeBtn(page).isDisabled(), true, '만드는 중 버튼이 잠기지 않음');
    assert.equal(await page.locator('[data-post-actions] [data-action="next"]').isDisabled(), true);
    await makeBtn(page).click({ force: true }).catch(() => {});
    await shot(page, 'ai-busy-360.png');
    release();
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.equal(aiCalls(log).length, 1, '두 번 불렀습니다');
    // 다시 열기: 걸음 · 반 목록은 이어지지만 메모는 비어 있다
    await page.waitForTimeout(800);
    await page.reload();
    await page.locator('[data-write-step="make"]').waitFor();
    assert.equal(await page.getByLabel('AI 에게 전할 말').inputValue(), '', '메모가 남음');
    assert.equal(await page.locator('[data-ai-result]').count(), 0);
  });

  // 2026-12-17: 연결의 공통 10초 제한이 서버 함수에도 걸려 실제 AI(60~100초)가 10.0초에 끊기고 "글을 만들지 못했습니다" 가 보이던 것
  await scenario(`AI 만들기 360px 늦은 응답(${SLOW_MS / 1000}초): 10초에 끊지 않고 결과를 받는다 · 남은 횟수는 서버 값 · [이 글 쓰기]로 칸 · 미리보기에 반영`, async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': slow(() => PASSED(1, 2)) } });
    await toMake(page, base);
    await makeBtn(page).click();
    await page.locator('[data-ai-result]').waitFor({ timeout: SLOW_MS + 20_000 });
    assert.equal(await page.locator('[data-ai-result]').getAttribute('data-ai-result'), 'passed', await page.locator('[data-ai-result]').innerText());
    assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '2');
    assert.equal(aiCalls(log).length, 1);
    assert.equal(log.filter((l) => l.method === 'FN-ABORTED').length, 0, '화면이 서버 함수 요청을 먼저 끊음');
    // 늦게 받은 결과도 [이 글 쓰기]로 제목 · 본문 칸에 들어가고 미리보기에 보인다(관리자 점검 1218 못 본 것 3)
    await page.getByRole('button', { name: '이 글 쓰기' }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await waitDrawn(page, 0);
    assert.equal(await page.frameLocator('[data-preview-frame]').locator('h1').textContent(), '가짜 학급 개설 안내');
    assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), PASSED(1, 2).body);
  });

  const FAILS = [
    // 서버(PR #83) 실패 모양: { ok: false, reason, code, message, run_id, tries_left, masked } — HTTP 200, 로그인 실패만 401
    { name: 'off', reply: { ok: false, reason: 'off', code: 'mode_off', message: '[가짜] 서버 문구', run_id: null, tries_left: null, masked: 0 }, retry: false },
    { name: 'off-closed', reason: 'off', reply: { ok: false, reason: 'off', code: 'template_closed', message: '[가짜] 서버 문구', run_id: null, tries_left: null, masked: 0 }, retry: false },
    { name: 'auth', reply: { http: 401, body: { ok: false, reason: 'auth', code: 'auth', message: '[가짜] 서버 문구', run_id: null, tries_left: null, masked: 0 } }, retry: false },
    // 게이트웨이가 JWT 를 거절하면 서버 함수 본문이 아닌 { code: 401, message } 로 온다 — 그래도 로그인 만료
    { name: 'auth-gateway', reason: 'auth', reply: { http: 401, body: { code: 401, message: 'Invalid JWT' } }, retry: false },
    { name: 'limit-post', reason: 'limit_ours', text: POST_LIMIT, reply: { ok: false, reason: 'limit_ours', code: 'ai_limit_post', message: '[가짜] 서버 문구', run_id: null, tries_left: 0, masked: 0 }, retry: false },
    { name: 'off-404', reason: 'off', reply: null, retry: false },
    { name: 'key', reply: { http: 502, body: { ok: false, reason: 'key', message: '[가짜] 401 authentication', run_id: 31 } }, retry: false },
    { name: 'limit_ours', reply: { http: 429, body: { ok: false, reason: 'limit_ours', message: '[가짜] 오늘 사람별 상한', run_id: null } }, retry: false },
    { name: 'limit_google', reply: { ok: false, reason: 'limit_google', message: '[가짜] 429 rate_limit_exceeded', run_id: 32 }, retry: true },
    { name: 'timeout', reply: { ok: false, reason: 'timeout', message: '[가짜] 110초', run_id: 33 }, retry: true },
    { name: 'timeout-504', reason: 'timeout', reply: { http: 504, body: null }, retry: true },
  ];
  for (const width of WIDTHS) {
    for (const f of FAILS) {
      const reason = f.reason ?? f.name;
      await scenario(`AI 만들기 ${width}px 실패 ${f.name}: 1-F 문구 · ${f.retry ? '다시 누를 수 있음' : '다시 누르기 없음'} · [AI 글 없이 직접 쓰기] → 2걸음 본문`, async () => {
        const page = await newPage(width, { height: HEIGHT });
        const functions = f.reply === null ? {} : { 'ai-write': () => f.reply };
        await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions });
        await toMake(page, base);
        await makeBtn(page).click();
        const box = page.locator(`[data-ai-result="failed-${reason}"]`);
        await box.waitFor();
        assert.equal(await page.locator('[data-ai-fail]').textContent(), f.text ?? FAIL[reason]);
        assert.ok(!(await page.locator('[data-ai-result]').textContent()).includes('서버 문구'), '서버 message 를 운영실 화면에 씀');
        assert.equal(await page.locator('[data-ai-owner]').count(), 0, '운영실에게 원장님 줄이 보임');
        assert.equal(await makeBtn(page).count(), f.retry ? 1 : 0, '다시 누르기 버튼');
        const real = !f.name.includes('-');
        if (real) {
          await checkScreen(page, `실패 ${f.name} ${width}`, width);
          await checkBar(page, `실패 ${f.name} ${width}`, width, HEIGHT);
          await shot(page, `ai-fail-${f.name}-${width}.png`);
        }
        await page.getByRole('button', { name: 'AI 글 없이 직접 쓰기' }).click();
        await page.locator('[data-write-step="info"]').waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'body', '본문 칸에 초점');
        // 직접 쓴 글로 끝까지 갈 수 있다(만들기 걸음은 [다음]으로 지나감)
        await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 직접 쓴 학급 안내');
        await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 직접 쓴 안내 문장입니다.');
        await page.getByRole('button', { name: '다음', exact: true }).click();
        await page.locator('[data-write-step="make"]').waitFor();
        await page.getByRole('button', { name: '다음', exact: true }).click();
        await page.locator('[data-write-step="preview"]').waitFor();
      });
    }
  }

  for (const width of WIDTHS) {
    await scenario(`AI 만들기 ${width}px: 자동 검사에 걸림 1 · 2번째(고칠 점) → 3번째 화면 → [AI 글을 고쳐 쓰기]`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      let n = 0;
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': () => REJECTED(++n, 3 - n) } });
      await toMake(page, base);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="rejected"]').waitFor();
      assert.equal(await page.locator('[data-ai-hits]').getAttribute('data-ai-hits'), '1');
      assert.match(await page.locator('[data-ai-hit]').first().textContent(), /본문 · 요일 · 때: "토요일"/);
      assert.equal(await page.locator('[data-ai-final]').count(), 0);
      assert.equal(await makeBtn(page).textContent(), '고칠 점 적고 다시 만들기(남은 2번)');
      await checkScreen(page, `걸림 1번째 ${width}`, width);
      await checkBar(page, `걸림 1번째 ${width}`, width, HEIGHT);
      await shot(page, `ai-rejected-1-${width}.png`);
      await page.getByLabel('고칠 점').fill('[가짜] 요일을 빼 주세요');
      await makeBtn(page).click();
      await page.locator('[data-ai-tries="1"]').waitFor();
      assert.equal(aiCalls(log)[1].body.again_reason, '[가짜] 요일을 빼 주세요');
      assert.equal(await makeBtn(page).textContent(), '고칠 점 적고 다시 만들기(남은 1번)');
      await makeBtn(page).click();
      await page.locator('[data-ai-final]').waitFor();
      assert.equal(await page.locator('[data-ai-final]').textContent(), FINAL);
      assert.equal(await makeBtn(page).count(), 0, '3번째 뒤에도 다시 만들기');
      assert.equal(aiCalls(log).length, 3);
      assert.equal('again_reason' in aiCalls(log)[2].body, false, '빈 고칠 점을 보냄');
      await checkScreen(page, `3번째 ${width}`, width);
      await checkBar(page, `3번째 ${width}`, width, HEIGHT);
      await shot(page, `ai-final-${width}.png`);
      await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').inputValue(), '가짜 여름 특강 안내');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), '가짜 안내입니다. 토요일 오전에 시작합니다.');
    });
  }

  await scenario('AI 만들기 360px: 성공 응답이라도 화면 검사(원칙 1 숫자)에 걸리면 걸림으로 보인다', async () => {
    const page = await newPage(360, { height: HEIGHT });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': () => ({ ...PASSED(1, 2), body: '가짜 안내입니다. 개강은 3월입니다.' }) } });
    await toMake(page, base);
    await makeBtn(page).click();
    await page.locator('[data-ai-result="rejected"]').waitFor();
    assert.equal(await page.getByRole('button', { name: '이 글 쓰기' }).count(), 0);
    assert.ok((await page.locator('[data-ai-hit]').evaluateAll((els) => els.map((e) => e.dataset.aiHit))).includes('digit'));
  });

  for (const width of WIDTHS) {
    await scenario(`AI 만들기 ${width}px 원장님: 실패(결제)에 원장님에게만 보이는 줄(확인할 곳 · 서버 설명 · 기록 번호)`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      await mock(page, ref, {
        admin: OWNER,
        tables: { posts: [] },
        functions: { 'ai-write': () => ({ ok: false, reason: 'billing', code: 'http_402', message: '[가짜] 402 payment_required', run_id: 41, tries_left: null, masked: 0 }) },
      });
      await ownerToMake(page, base);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="failed-billing"]').waitFor();
      const owner = await page.locator('[data-ai-owner]').textContent();
      assert.match(owner, /구글 결제\(Prepay 잔액 · 결제 연결\)를 확인하세요\./);
      assert.match(owner, /서버 설명: \[가짜\] 402 payment_required/);
      assert.match(owner, /기록 번호 41/);
      assert.match(owner, /코드: http_402/);
      await checkScreen(page, `원장님 결제 ${width}`, width);
      await shot(page, `ai-owner-billing-${width}.png`);
    });
  }

  await scenario('AI 만들기 360px 원장님: 3번째 걸림 화면에 기록 번호 3개', async () => {
    const page = await newPage(360, { height: HEIGHT });
    let n = 0;
    await mock(page, ref, { admin: OWNER, tables: { posts: [] }, functions: { 'ai-write': () => REJECTED(++n, 3 - n) } });
    await ownerToMake(page, base);
    for (let i = 0; i < 3; i += 1) {
      await makeBtn(page).click();
      await page.locator(`[data-ai-tries="${2 - i}"]`).waitFor();
    }
    await page.locator('[data-ai-final]').waitFor();
    assert.match(await page.locator('[data-ai-owner]').textContent(), /기록 번호 201 · 202 · 203/);
  });

  // 걸린 초안 남음 검사(총괄 결정 2026-12-08, ../ai-sources.ts leftoverHits): [AI 글을 고쳐 쓰기]로 넣은 걸린 초안의 문장이 그대로면 요청 · 공개를 막는다
  const writes = (log) => log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD');
  const toRequestStep = async (page) => {
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  };
  const backToPreview = async (page) => {
    await page.locator('[data-post-actions] [data-action="prev"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
  };
  const previewBody = (page) => page.locator('[data-write-step="preview"] [data-field="body"]');
  const errorNow = async (page) => {
    const err = page.locator('[data-post-error]:not([hidden])');
    await err.waitFor();
    return (await err.textContent()).trim();
  };

  for (const width of WIDTHS) {
    await scenario(`걸린 초안 남음 ${width}px 운영실: [AI 글을 고쳐 쓰기] 그대로 → 확인 요청 막음(남은 문장 목록) · 띄어쓰기만 바꿔도 막음 → 고치면 요청 · 기록에 걸린 곳`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => REJECTED(1, 2) } });
      await toMake(page, base);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="rejected"]').waitFor();
      await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await toRequestStep(page);
      const item = page.locator('[data-check-kind="ai-left"]');
      assert.equal(await item.getAttribute('data-ai-left-count'), '1');
      assert.equal(await item.getAttribute('data-state'), 'bad');
      assert.equal((await item.locator('.adm-progress__t').textContent()).trim(), 'AI 초안에서 걸렸던 문장 1곳이 그대로 남음');
      assert.equal(
        (await item.locator('[data-ai-left]').first().textContent()).trim(),
        `본문 · 요일 · 때: "토요일" — ${REJ_SHOWN} 문장: "${REJ_BODY}"`,
      );
      assert.ok(!(await page.locator('main').textContent()).includes('원칙'), '화면에 내부 용어("원칙")가 보임');
      assert.equal(await page.locator('[data-write-check]').getAttribute('data-write-check'), 'blocked');
      await page.locator('[data-post-actions] [data-action="request"]').click();
      assert.equal(await errorNow(page), LEFT_BLOCKED('확인 요청'));
      assert.deepEqual(writes(log), [], '막았는데 저장함');
      await checkScreen(page, `걸린 초안 남음 막음 ${width}`, width);
      await checkBar(page, `걸린 초안 남음 막음 ${width}`, width, HEIGHT);
      await shot(page, `ai-left-blocked-${width}.png`);

      // 띄어쓰기 · 줄바꿈 · 문장부호만 바꿈 → 그래도 막음
      await backToPreview(page);
      await previewBody(page).fill('가짜 안내입니다.  토요일\n오전에 시작합니다');
      await toRequestStep(page);
      assert.equal(await page.locator('[data-check-kind="ai-left"]').getAttribute('data-ai-left-count'), '1');
      await page.locator('[data-post-actions] [data-action="request"]').click();
      assert.equal(await errorNow(page), LEFT_BLOCKED('확인 요청'));
      assert.deepEqual(writes(log), [], '띄어쓰기만 바꾼 글을 저장함');

      // 사람이 걸린 낱말을 고침 → 통과
      await backToPreview(page);
      await previewBody(page).fill('가짜 안내입니다. 주말 오전에 시작합니다.');
      await toRequestStep(page);
      assert.equal(await page.locator('[data-check-kind="ai-left"]').getAttribute('data-state'), 'done');
      assert.equal((await page.locator('[data-check-kind="ai-left"] .adm-progress__t').textContent()).trim(), 'AI 초안에서 걸렸던 문장 모두 고침');
      await request(page);
      assert.deepEqual(writes(log).map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`), ['POST posts draft', 'POST post_sources', 'PATCH posts pending']);
      const out = writes(log).find((l) => l.table === 'post_sources').body.ai_output;
      assert.equal(out.passed, false);
      assert.equal(out.body, REJ_BODY, '기록은 AI 초안 그대로');
      assert.deepEqual(out.hits, [{ rule: 'day_time', field: 'body', sentence: REJ_BODY, match: '토요일', label: `본문 · 요일 · 때: "토요일" — ${REJ_SHOWN}` }]);
    });
  }

  await scenario('걸린 초안 남음 360px 원장님: 새 글 [공개] 막음 → 고치면 공개(공개 뒤 원본 기록)', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => REJECTED(1, 2) } });
    await ownerToMake(page, base);
    await makeBtn(page).click();
    await page.locator('[data-ai-result="rejected"]').waitFor();
    await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await toRequestStep(page);
    await page.locator('[data-post-actions] [data-action="publish"]').click();
    assert.equal(await errorNow(page), LEFT_BLOCKED('공개'));
    assert.deepEqual(writes(log), [], '막았는데 저장함');
    await backToPreview(page);
    await previewBody(page).fill('가짜 안내입니다. 주말 오전에 시작합니다.');
    await toRequestStep(page);
    await request(page, '공개');
    const done = writes(log).map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`);
    assert.ok(done.includes('POST posts published'), done.join(', '));
    assert.equal(done.at(-1), 'POST post_sources');
  });

  // 메모에 없는 추천 말(unsupported_fit)은 알림만(PR 433 채점): 서버 함수(가짜 제미나이) → 결과 화면 노란 상자 → [이 글 쓰기] → 확인 요청 · 공개까지 막지 않는다
  const FIT_LINE = '꼼꼼히 공부하려는 학생에게 잘 맞습니다.';
  const fitFn = (admin) => async (body) =>
    (
      await aiWriteHandle('POST', 'Bearer t', async () => body, {
        env: { AI_WRITE_MODE: 'live', GEMINI_API_KEY: '[가짜]', AI_WRITE_TEMPLATES: 'class_open' },
        userId: async () => 'u',
        admin: async () => ({ role: admin.role, center_id: admin.center_id }),
        centerName: async () => '송도센터',
        post: async () => null,
        schoolNames: async () => [],
        begin: async () => ({ data: { run_id: 101, tries_left: 2 }, error: null }),
        finish: async () => ({ error: null }),
        fetch: async () => {
          const out = { title: '개념을 말로 풀어 보는 수학 반', summary: '풀이를 공책에 쓰고 다시 풀어 보는 수학 반입니다.', paragraphs: ['교과서 개념을 자기 말로 설명해 봅니다.', FIT_LINE] };
          return { status: 200, text: async () => JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(out) }] }, finishReason: 'STOP', index: 0 }] }) };
        },
        now: () => 0,
        sleep: async () => {},
        log: () => {},
      })
    ).body;
  for (const [width, admin] of [[360, MANAGER], [1280, MANAGER], [360, OWNER], [1280, OWNER]]) {
    const owner = admin === OWNER;
    await scenario(`추천 말 알림 ${width}px ${owner ? '원장님' : '운영실'}: 노란 상자에 한 줄 · 걸린 문장만 보이고 [이 글 쓰기] → ${owner ? '공개' : '확인 요청'}까지 막지 않는다`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': fitFn(admin) } });
      await (owner ? ownerToMake : toMake)(page, base);
      await makeBtn(page).click();
      await page.locator('[data-ai-result]').waitFor();
      assert.equal(await page.locator('[data-ai-result]').getAttribute('data-ai-result'), 'passed', '추천 말 때문에 막힘');
      const box = page.locator('[data-ai-tone-warns]');
      assert.equal(await box.locator('.adm-progress__t').textContent(), '확인할 곳 1곳 — 쓰기 · 공개는 막지 않습니다');
      assert.deepEqual(await box.locator('li').allTextContents(), [`본문 · 추천 말: "꼼꼼히 공부하려는 학생에게 잘 맞습니다" — 메모에 없는 추천 말이 있는지 확인해 주세요. 문장: "${FIT_LINE}"`]);
      await checkScreen(page, `추천 말 알림 ${width}`, width);
      await shot(page, `ai-fit-${owner ? 'owner' : 'manager'}-${width}.png`);
      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await toRequestStep(page);
      await request(page, owner ? '공개' : undefined);
      const done = writes(log).map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`);
      assert.ok(done.includes(owner ? 'POST posts published' : 'PATCH posts pending'), done.join(', '));
      const out = writes(log).find((l) => l.table === 'post_sources').body.ai_output;
      assert.ok(out.body.includes(FIT_LINE), '추천 문장이 남은 채로 저장되어야 함');
      assert.deepEqual([out.passed, out.hits], [true, []]);
    });
  }

  // 재확인 구멍 1 · 2 · 3(2026-12-08): 보이지 않는 글자 끼우기 · 저장 전 새로 고침 · 다른 칸으로 옮기기
  const toFixed = async (page, owner = false) => {
    if (owner) await ownerToMake(page, base);
    else await toMake(page, base);
    await makeBtn(page).click();
    await page.locator('[data-ai-result="rejected"]').waitFor();
    await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
  };
  const leftCount = (page) => page.locator('[data-check-kind="ai-left"]').getAttribute('data-ai-left-count');

  // PR #89 3차 새 문제 1: 막는 걸림 + 의심(사람 이름일 수 있음)이 섞인 불합격 — 의심은 알림으로만, 막는 문장만 고치면 확인 요청이 열린다
  const MIX_BODY = `${REJ_BODY}\n\n오랜 한결의 학생 발표회입니다.`;
  const SUS = { rule: 'person_name_suspect', field: 'body', sentence: '오랜 한결의 학생 발표회입니다.', match: '한결의', why: '사람 이름일 수 있는 꼴입니다(막지 않음). 이름이면 빼세요.' };
  const MIXED = (style) => ({
    ...REJECTED(1, 2),
    draft: { title: '가짜 여름 특강 안내', summary: '가짜 요약입니다.', body: MIX_BODY },
    ...(style === 'new'
      ? { hits: [{ rule: 'day_time', field: 'body', sentence: REJ_BODY, match: '토요일', why: REJ_WHY, level: 'block' }], warns: [{ ...SUS, level: 'warn' }] }
      : { hits: [{ rule: 'day_time', field: 'body', sentence: REJ_BODY, match: '토요일', why: REJ_WHY }, SUS] }),
  });
  for (const style of ['new', 'old']) {
    await scenario(`의심 + 막음 360px(${style === 'new' ? '새 응답 warns' : '옛 응답 hits 에 섞임'}): 걸린 곳 1 · 의심 알림 1, 막는 문장만 고치면 확인 요청 → 기록에 의심 없음`, async () => {
      const page = await newPage(360, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => MIXED(style) } });
      await toMake(page, base);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="rejected"]').waitFor();
      assert.equal(await page.locator('[data-ai-hits]').getAttribute('data-ai-hits'), '1');
      assert.equal(await page.locator('[data-ai-warns]').getAttribute('data-ai-warns'), '1');
      assert.equal(await page.locator('[data-ai-ask="output"] [data-ai-ask-item="한결의"]').count(), 1);
      // 5차 새 문제 5: 답하지 않은 의심이 있으면 [AI 글을 고쳐 쓰기]도 멈춘다 → "이름이 아닙니다"로 답한 뒤 넣는다
      await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
      assert.equal(await stepNow(page), 'make', '답 전에 초안을 넣음');
      await page.locator('[data-ai-ask="output"] [data-ai-ask-item="한결의"]').getByRole('button', { name: '이름이 아닙니다' }).click();
      await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await toRequestStep(page);
      assert.equal(await leftCount(page), '1', '토요일 문장 그대로');
      await backToPreview(page);
      await previewBody(page).fill('가짜 안내입니다. 주말 오전에 시작합니다.\n\n오랜 한결의 학생 발표회입니다.');
      await toRequestStep(page);
      assert.equal(await leftCount(page), '0', '의심 문장은 남아도 막지 않음');
      await request(page);
      const src = writes(log).find((l) => l.table === 'post_sources');
      assert.ok(src, '원본 기록');
      assert.deepEqual(src.body.ai_output.hits.map((x) => x.rule), ['day_time']);
    });
  }

  // PR #89 4차: 사람 이름 의심은 보내기 전에 묻는다(docs/07 "이름 검사 방침"). 모두 답해야 보내고, "이름입니다"는 가려 보내며 서버에 낱말을 넘긴다
  const ASK_MEMO = '원장 가짜민 발표, 다해 학생 결석, 김가짜 학생 참여';
  const askItem = (page, kind, key) => page.locator(`[data-ai-ask="${kind}"] [data-ai-ask-item="${key}"]`);
  const keptDrafts = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).map((k) => localStorage.getItem(k)).join('\n'));
  for (const width of [360, 1280]) {
    await scenario(`이름 물음 ${width}px: [만들기] → 의심 낱말마다 묻고(문맥 · 칸) 답 없으면 보내지 않음 → 이름 · 이름 아님 · 답 바꾸기(키보드) → 가려 보냄 · 답 낱말은 보관본에 없음`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => PASSED(1, 2) } });
      await toMake(page, base);
      await page.getByLabel('AI 에게 전할 말').fill(ASK_MEMO);
      await makeBtn(page).click();
      await page.locator('[data-ai-ask="input"]').waitFor();
      assert.equal(aiCalls(log).length, 0, '답 없이 보냄');
      assert.deepEqual(await page.locator('[data-ai-ask="input"] [data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['가짜민', '다해']);
      assert.equal(await page.locator('[data-ai-ask-left]').getAttribute('data-ai-ask-left'), '2');
      assert.match(await askItem(page, 'input', '가짜민').innerText(), /원장\s*가짜민\s*발표/);
      assert.ok(!(await page.locator('[data-ai-ask="input"]').innerText()).includes('김가짜'), '확실 이름은 묻지 않고 문맥에도 가려 보인다');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.action), 'ask-yes', '첫 물음으로 초점');
      await checkScreen(page, `이름 물음 ${width}`, width);
      await shot(page, `ai-ask-${width}.png`);
      // 답하지 않고 다시 눌러도 보내지 않는다
      await makeBtn(page).click();
      assert.equal(aiCalls(log).length, 0);
      // 키보드로 첫 낱말 "이름입니다"(초점이 다음 물음으로 옮겨 간다)
      await page.keyboard.press('Enter');
      assert.equal(await askItem(page, 'input', '가짜민').getAttribute('data-ai-ask-answer'), 'yes');
      assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-ai-ask-item]')?.dataset.aiAskItem), '다해');
      // 다해: 이름입니다 → 답 바꾸기 → 이름이 아닙니다
      await askItem(page, 'input', '다해').getByRole('button', { name: '이름입니다 · 가리고 보냅니다' }).click();
      await askItem(page, 'input', '다해').getByRole('button', { name: '답 바꾸기' }).click();
      assert.equal(await askItem(page, 'input', '다해').getAttribute('data-ai-ask-answer'), '');
      await askItem(page, 'input', '다해').getByRole('button', { name: '이름이 아닙니다' }).click();
      assert.equal(await page.locator('[data-ai-ask-left]').getAttribute('data-ai-ask-left'), '0');
      await page.getByText('모두 답했습니다.', { exact: false }).waitFor();
      await shot(page, `ai-ask-done-${width}.png`);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      const sent = aiCalls(log)[0].body;
      assert.equal(sent.memo, '원장 [이름] 발표, 다해 학생 결석, [학생] 학생 참여');
      assert.deepEqual(sent.name_answers, { names: ['가짜민'], not_names: ['다해'] });
      // 같은 낱말은 다시 묻지 않는다(다시 만들기 — 답 기억)
      await makeBtn(page).click();
      // 부르기 전 기록 조회(되찾기 — 읽기만)가 먼저 돌므로 두 번째 호출 · 다시 그림을 기다린다
      for (let i = 0; i < 50 && aiCalls(log).length < 2; i += 1) await page.waitForTimeout(100);
      await page.locator('[data-ai-result="passed"]').waitFor();
      await page.locator('[data-action="ai-make"]:not([disabled])').waitFor();
      assert.equal(aiCalls(log).length, 2);
      assert.equal(await page.locator('[data-ai-ask-left]').getAttribute('data-ai-ask-left'), '0');
      await page.waitForTimeout(900);
      const kept = await keptDrafts(page);
      assert.ok(!kept.includes('가짜민') && !kept.includes('name_answers'), '답 낱말이 기기 보관본에 들어감');
    });
  }

  // flow-fix-d (가): 이름 물음이 답을 기다리는 동안 진한 단추는 [이름입니다 · 가리고 보냅니다]뿐 — [AI 로 글 만들기]는 옅게(누를 수는 있음), 아래 [다음]은 옅게 · 막힘 · 까닭은 물음 안내.
  // 갇히는 길이 없게: 먼저 답해 주세요 뒤 · 임시저장 뒤 · [이전] 왕복 뒤에도 같은 상태, 모두 답하면 원래대로 · 답 바꾸기면 다시 막힘.
  const nextBtn = (page) => page.locator('[data-post-actions] [data-action="next"]');
  const darkOthers = (page, answer) => page.locator('.adm-btn--primary:visible').evaluateAll((els, sel) => els.filter((e) => !e.matches(sel)).map((e) => e.textContent), answer);
  const held = async (page, why) => {
    assert.equal(await nextBtn(page).isDisabled(), true, `${why}: [다음]이 눌림`);
    assert.doesNotMatch(await nextBtn(page).getAttribute('class'), /adm-btn--primary/, why);
    assert.equal(await nextBtn(page).getAttribute('aria-describedby'), await page.locator('[data-ai-ask="input"] [data-ai-ask-help]').getAttribute('id'), why);
    assert.deepEqual(await darkOthers(page, '[data-action="ask-yes"]'), [], `${why}: 답 단추 밖에 진한 단추`);
    assert.equal(await makeBtn(page).isDisabled(), false, `${why}: [AI 로 글 만들기]는 잠그지 않는다`);
  };
  const free = async (page, why) => {
    assert.equal(await nextBtn(page).isDisabled(), false, `${why}: [다음]이 막힘`);
    // AI 를 쓰기 전 진한 단추는 [AI 로 글 만들기] 하나(관리자 점검 ai-side-1221 K1 — 아래 [다음]은 보조 단추)
    assert.doesNotMatch(await nextBtn(page).getAttribute('class'), /adm-btn--primary/, why);
    assert.equal(await nextBtn(page).getAttribute('aria-describedby'), null, why);
    assert.match(await makeBtn(page).getAttribute('class'), /adm-btn--primary/, why);
  };
  for (const width of [360, 1280]) {
    await scenario(`이름 물음 · 진한 단추 1개 ${width}px: 답 전 [다음] 막힘(먼저 답해 주세요 · 임시저장 · 이전 왕복 뒤에도) → 모두 답하면 풀림 → 답 바꾸기면 다시 막힘`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => PASSED(1, 2) } });
      await toMake(page, base);
      await free(page, '물음 전');
      await page.getByLabel('AI 에게 전할 말').fill(ASK_MEMO);
      await makeBtn(page).click();
      await page.locator('[data-ai-ask="input"]').waitFor();
      await held(page, '물음이 열림');
      await shot(page, `name-hold-${width}.png`);
      await makeBtn(page).click();
      await page.locator('[data-ai-ask-first]').waitFor();
      await held(page, '먼저 답해 주세요 뒤');
      // [이전] 왕복(제목을 넣고 돌아옴 — 임시저장은 제목이 있어야 저장된다)
      await page.locator('[data-post-actions] [data-action="prev"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 이름 물음 단추 시험');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.locator('[data-ai-ask="input"]').waitFor();
      await held(page, '이전 왕복 뒤');
      // 임시저장(바쁨 → 다시 그림) 뒤에도 막힌 채
      await page.locator('[data-post-actions] [data-action="draft"]').click();
      await page.getByText('임시저장했습니다', { exact: false }).first().waitFor();
      await page.locator('[data-write-step="make"] [data-ai-ask="input"]').waitFor();
      await held(page, '임시저장 뒤');
      await askItem(page, 'input', '가짜민').getByRole('button', { name: '이름입니다 · 가리고 보냅니다' }).click();
      await held(page, '하나 남음');
      await askItem(page, 'input', '다해').getByRole('button', { name: '이름이 아닙니다' }).click();
      await free(page, '모두 답함');
      await askItem(page, 'input', '다해').getByRole('button', { name: '답 바꾸기' }).click();
      await held(page, '답 바꾸기');
      await askItem(page, 'input', '다해').getByRole('button', { name: '이름이 아닙니다' }).click();
      await free(page, '다시 답함');
      await shot(page, `name-hold-done-${width}.png`);
      assert.equal(aiCalls(log).length, 0);
      // 메모에서 의심 낱말을 지워도 풀린 채(물음이 사라짐)
      await page.getByLabel('AI 에게 전할 말').fill('원장 가짜민 발표, 다해 학생 결석, 새 낱말 우가짜 발표');
      if (await page.locator('[data-ai-ask="input"] [data-ai-ask-answer=""]').count()) await held(page, '메모로 새 물음');
      await page.getByLabel('AI 에게 전할 말').fill('사고력 중심 수학 심화 수업입니다.');
      await page.waitForFunction(() => !document.querySelector('[data-ai-ask="input"]'));
      await free(page, '물음이 사라짐');
      await nextBtn(page).click();
      await page.locator('[data-write-step="preview"]').waitFor();
    });
  }
  await scenario('이름 물음 · 진한 단추 1개 360px 오류 뒤 · [직접 쓰기] 왕복: 답하고 보냈는데 실패해도 [다음]은 풀린 채 · 새 낱말이면 다시 막힘', async () => {
    const page = await newPage(360, { height: HEIGHT });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => ({ ok: false, reason: 'error', code: 'upstream', message: '[가짜] 서버 문구', run_id: null, tries_left: 2, masked: 0 }) } });
    await toMake(page, base);
    await page.getByLabel('AI 에게 전할 말').fill('담임 엄사온이 수업을 안내합니다.');
    await makeBtn(page).click();
    await page.locator('[data-ai-ask="input"]').waitFor();
    await held(page, '보내기 전 물음');
    await askItem(page, 'input', '엄사온').getByRole('button', { name: '이름이 아닙니다' }).click();
    await makeBtn(page).click();
    await page.locator('[data-ai-result^="failed"]').waitFor();
    assert.equal(await nextBtn(page).isDisabled(), false, '오류 뒤 [다음]이 막힘');
    // 메모에 새 의심 낱말 → 다시 막힘 → [직접 쓰기] → 주요 정보 → [다음] → 만들기: 같은 물음 · 여전히 막힘 → 답하면 풀림
    await page.getByLabel('AI 에게 전할 말').fill('담임 엄사온이 수업을 안내합니다. 원장 여아미 인사.');
    await page.waitForFunction(() => document.querySelectorAll('[data-ai-ask="input"] [data-ai-ask-answer=""]').length === 1);
    assert.equal(await nextBtn(page).isDisabled(), true, '새 물음인데 [다음]이 눌림');
    await page.locator('[data-ai-direct-row] [data-action="ai-direct"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="make"] [data-ai-ask="input"]').waitFor();
    assert.equal(await nextBtn(page).isDisabled(), true, '[직접 쓰기] 왕복 뒤 물음이 남았는데 [다음]이 눌림');
    await askItem(page, 'input', '여아미').getByRole('button', { name: '이름입니다 · 가리고 보냅니다' }).click();
    assert.equal(await nextBtn(page).isDisabled(), false, '모두 답했는데 [다음]이 막힘');
    assert.match(await nextBtn(page).getAttribute('class'), /adm-btn--primary/);
  });

  await scenario('이름 물음 · AI 문장 쪽 360px: 의심(서버만 잡은 것 포함)을 묻고 답 전에는 [이 글 쓰기] 안 됨, "이름입니다" → 걸림 · 답 바꾸기 → 통과, "이름이 아닙니다" → 쓰기', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const body = '원장 가짜솔 인사가 있습니다. 반 정보는 아래 표에서 확인해 주세요.\n\n가짜 이어지는 문단입니다.';
    const serverOnly = { rule: 'person_name_suspect', field: 'summary', sentence: '가짜 새 반을 안내합니다.', match: '가짜별', why: '사람 이름일 수 있는 꼴입니다.', level: 'warn' };
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => ({ ...PASSED(1, 2), body, checks: { passed: true, hits: [serverOnly] } }) } });
    await toMake(page, base);
    await makeBtn(page).click();
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.deepEqual(await page.locator('[data-ai-ask="output"] [data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['가짜별', '가짜솔']);
    // AI 문장 쪽 물음도 같은 규칙: [이 글 쓰기]는 옅게(누르면 물음으로), [다음]은 막힘 · 까닭은 물음 안내
    assert.equal(await nextBtn(page).isDisabled(), true, 'AI 문장 이름 물음 답 전에 [다음]이 눌림');
    assert.equal(await nextBtn(page).getAttribute('aria-describedby'), await page.locator('[data-ai-ask="output"] [data-ai-ask-help]').getAttribute('id'));
    assert.deepEqual(await darkOthers(page, '[data-action="ask-yes"]'), []);
    await page.getByRole('button', { name: '이 글 쓰기' }).click();
    assert.equal(await stepNow(page), 'make', '답 전에 문장을 씀');
    await askItem(page, 'output', '가짜솔').getByRole('button', { name: '이름입니다', exact: true }).click();
    await page.locator('[data-ai-result="rejected"]').waitFor();
    assert.ok(Number(await page.locator('[data-ai-hits]').getAttribute('data-ai-hits')) >= 1);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.action), 'ask-yes', '남은 물음으로 초점');
    await checkScreen(page, '이름 물음 AI 문장 360', 360);
    await shot(page, 'ai-ask-out-360.png');
    await askItem(page, 'output', '가짜솔').getByRole('button', { name: '답 바꾸기' }).click();
    await page.locator('[data-ai-result="passed"]').waitFor();
    for (const key of ['가짜솔', '가짜별']) await askItem(page, 'output', key).getByRole('button', { name: '이름이 아닙니다' }).click();
    assert.equal(await page.locator('[data-ai-ask="output"] [data-ai-ask-left]').getAttribute('data-ai-ask-left'), '0');
    assert.equal(await nextBtn(page).isDisabled(), false, '모두 답했는데 [다음]이 막힘');
    assert.match(await page.getByRole('button', { name: '이 글 쓰기' }).getAttribute('class'), /adm-btn--primary/);
    await page.getByRole('button', { name: '이 글 쓰기' }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
  });

  // PR #89 5차: 답 전에 누르면 보이는 한 줄 + 첫 물음으로 초점(단추는 잠그지 않음), 메모를 고치면 물음을 바로 다시 본다(지운 낱말의 물음은 사라짐)
  for (const width of [360, 1280]) {
    await scenario(`이름 물음 · 5차 ${width}px: 답 전 [만들기] → "먼저 답해 주세요" 한 줄 · 초점, 메모에서 낱말을 지우면 물음이 사라지고 바로 보낼 수 있다`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => PASSED(1, 2) } });
      await toMake(page, base);
      await page.getByLabel('AI 에게 전할 말').fill('담임 엄사온이 수업을 안내합니다.');
      await makeBtn(page).click();
      await page.locator('[data-ai-ask="input"]').waitFor();
      await makeBtn(page).click();
      const first = page.locator('[data-ai-ask-first]');
      await first.waitFor();
      assert.equal(await first.innerText(), '사람 이름인지 먼저 답해 주세요.');
      assert.equal(await first.getAttribute('role'), 'alert');
      assert.equal(await makeBtn(page).isDisabled(), false, '단추는 잠그지 않는다');
      assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-ai-ask-item]')?.dataset.aiAskItem), '엄사온', '첫 물음으로 초점');
      // 한 줄은 물음 상자 바로 위
      assert.equal(await page.evaluate(() => document.querySelector('[data-ai-ask-first]')?.nextElementSibling?.matches('[data-ai-ask="input"]')), true);
      assert.equal(aiCalls(log).length, 0);
      await checkScreen(page, `답 전 누름 ${width}`, width);
      await shot(page, `ai-ask-first-${width}.png`);
      // 메모를 고쳐 의심 낱말을 지우면 물음 · 안내가 바로 사라진다
      await page.getByLabel('AI 에게 전할 말').fill('사고력 중심 수학 심화 수업입니다.');
      await page.waitForFunction(() => !document.querySelector('[data-ai-ask="input"]') && !document.querySelector('[data-ai-ask-first]'));
      await shot(page, `ai-ask-memo-${width}.png`);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      assert.equal(aiCalls(log).length, 1);
      assert.ok(!('name_answers' in aiCalls(log)[0].body), '지운 낱말의 답을 보냄');
      // 다른 의심 낱말로 바꾸면 그 낱말만 묻는다(옛 낱말 없음)
      await page.getByLabel('AI 에게 전할 말').fill('담임 엄사온이 수업을 안내합니다.');
      await makeBtn(page).click();
      await page.locator('[data-ai-ask="input"]').waitFor();
      await page.getByLabel('AI 에게 전할 말').fill('원장 여아미 인사 뒤 담임 엄사온이 안내합니다.');
      await page.waitForFunction(() => document.querySelectorAll('[data-ai-ask="input"] [data-ai-ask-item]').length === 2);
      assert.deepEqual(await page.locator('[data-ai-ask="input"] [data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['여아미', '엄사온']);
      await page.getByLabel('AI 에게 전할 말').fill('원장 여아미 인사가 있습니다.');
      await page.waitForFunction(() => document.querySelectorAll('[data-ai-ask="input"] [data-ai-ask-item]').length === 1);
      assert.deepEqual(await page.locator('[data-ai-ask="input"] [data-ai-ask-item]').evaluateAll((els) => els.map((e) => e.dataset.aiAskItem)), ['여아미']);
    });

    await scenario(`이름 물음 · 5차 ${width}px: 불합격 초안에 답하지 않은 AI 문장 의심이 있으면 [AI 글을 고쳐 쓰기]도 멈추고 묻는다(알림 띠는 화면 너비 안)`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const warn = { rule: 'person_name_suspect', field: 'body', sentence: '원장 가짜솔 인사가 있습니다.', match: '가짜솔', why: '사람 이름일 수 있는 꼴입니다.', level: 'warn' };
      await mock(page, ref, {
        admin: MANAGER,
        tables: { posts: [], post_sources: [] },
        keepInserts: true,
        functions: { 'ai-write': () => ({ ...REJECTED(1, 0), draft: { title: '가짜 여름 특강 안내', summary: '가짜 요약입니다.', body: `${REJ_BODY}\n\n원장 가짜솔 인사가 있습니다.` }, warns: [warn] }) },
      });
      await toMake(page, base);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="rejected"]').waitFor();
      await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
      assert.equal(await stepNow(page), 'make', '답 전에 초안을 넣음');
      const toast = page.locator('.adm-toast');
      await toast.waitFor();
      assert.match(await toast.innerText(), /사람 이름인지 먼저 답해 주세요/);
      const box = await toast.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width, `알림 띠가 화면 밖 ${JSON.stringify(box)}`);
      assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-ai-ask="output"]') !== null), true, 'AI 문장 물음으로 초점');
      await checkScreen(page, `AI 문장 쪽 ${width}`, width);
      await shot(page, `ai-ask-out-fix-${width}.png`);
      await askItem(page, 'output', '가짜솔').getByRole('button', { name: '이름이 아닙니다' }).click();
      await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
    });
  }

  await scenario('이름 물음 · 서버 확인 필요 360px: 화면이 못 찾은 의심을 서버가 찾으면(reason confirm) 횟수를 쓰지 않고 묻는다 → 답해 다시 보냄', async () => {
    const page = await newPage(360, { height: HEIGHT });
    let n = 0;
    const log = await mock(page, ref, {
      admin: MANAGER,
      tables: { posts: [], post_sources: [] },
      keepInserts: true,
      functions: {
        'ai-write': () =>
          ++n === 1
            ? { ok: false, reason: 'confirm', code: 'name_confirm', message: '[가짜] 확인', run_id: null, tries_left: null, masked: 0, suspects: [{ text: '가짜솔', field: 'memo', index: 0, end: 3, why: '서버 판단' }] }
            : PASSED(1, 2),
      },
    });
    await toMake(page, base);
    await page.getByLabel('AI 에게 전할 말').fill('가짜솔 메모입니다');
    await makeBtn(page).click();
    await askItem(page, 'input', '가짜솔').waitFor();
    assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '3', '확인 필요는 횟수를 쓰지 않음');
    assert.equal(await page.locator('[data-ai-result]').count(), 0);
    await askItem(page, 'input', '가짜솔').getByRole('button', { name: '이름입니다 · 가리고 보냅니다' }).click();
    await makeBtn(page).click();
    await page.locator('[data-ai-result="passed"]').waitFor();
    const sent = aiCalls(log)[1].body;
    assert.ok(!sent.memo.includes('가짜솔'), sent.memo);
    assert.deepEqual(sent.name_answers, { names: ['가짜솔'], not_names: [] });
  });

  await scenario('걸린 초안 남음 360px: 걸린 문장에 보이지 않는 글자 1자(U+034F · U+3164 · U+FE0F · U+2800)를 끼워도 확인 요청 막음', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => REJECTED(1, 2) } });
    await toFixed(page);
    for (const code of [0x034f, 0x3164, 0xfe0f, 0x2800]) {
      const ch = String.fromCharCode(code);
      await previewBody(page).fill(REJ_BODY.replace('토요일', `토${ch}요일`));
      await toRequestStep(page);
      assert.equal(await leftCount(page), '1', `U+${code.toString(16)}`);
      await page.locator('[data-post-actions] [data-action="request"]').click();
      assert.equal(await errorNow(page), LEFT_BLOCKED('확인 요청'));
      await backToPreview(page);
    }
    assert.deepEqual(writes(log), [], '막았는데 저장함');
  });

  await scenario('걸린 초안 남음 360px: 걸린 문장을 다른 칸(본문 → 제목 · 요약)으로 옮겨도 막음 → 옮긴 문장을 고치면 요청', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => REJECTED(1, 2) } });
    await toFixed(page);
    const title = page.locator('[data-write-step="preview"] [data-field="title"]');
    // 걸린 문장(REJ_BODY) 전체를 제목 끝으로 옮기고 본문은 새로 씀
    await title.fill(`가짜 여름 특강 안내 ${REJ_BODY}`);
    await previewBody(page).fill('가짜 새 본문입니다.');
    await toRequestStep(page);
    assert.equal(await leftCount(page), '1', '본문 → 제목');
    await page.locator('[data-post-actions] [data-action="request"]').click();
    assert.equal(await errorNow(page), LEFT_BLOCKED('확인 요청'));
    await backToPreview(page);
    await title.fill('가짜 여름 특강 안내');
    await page.locator('[data-write-step="preview"] [data-field="summary"]').fill(REJ_BODY);
    await toRequestStep(page);
    assert.equal(await leftCount(page), '1', '본문 → 요약');
    await page.locator('[data-post-actions] [data-action="request"]').click();
    assert.equal(await errorNow(page), LEFT_BLOCKED('확인 요청'));
    assert.deepEqual(writes(log), [], '막았는데 저장함');
    await backToPreview(page);
    await page.locator('[data-write-step="preview"] [data-field="summary"]').fill('가짜 안내입니다. 주말 오전에 시작합니다.');
    await toRequestStep(page);
    assert.equal(await leftCount(page), '0');
    await request(page);
  });

  /** 저장 전 새로 고침: 자동 보관(0.6초) 뒤 다시 열고 확인 요청 걸음까지 */
  const reloadToRequest = async (page) => {
    await page.waitForTimeout(900);
    await page.reload();
    await page.locator('[data-write-step="preview"], [data-write-step="request"]').first().waitFor();
    if (await page.locator('[data-write-step="preview"]').count()) await toRequestStep(page);
    else await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  };

  for (const width of WIDTHS) {
    await scenario(`걸린 초안 남음 ${width}px 운영실: 저장 전 새로 고침 뒤에도 막음 → 고치면 임시저장 → 원본 기록(걸린 곳 · 메모 없음) → 확인 요청`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => REJECTED(1, 2) } });
      await toMake(page, base);
      await page.getByLabel('AI 에게 전할 말').fill(MEMO);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="rejected"]').waitFor();
      await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await toRequestStep(page);
      await reloadToRequest(page);
      const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).map((k) => localStorage.getItem(k)).join('\n'));
      assert.ok(stored.includes('"hits"'), '보관본에 걸린 곳이 없음');
      assert.ok(!stored.includes('여름 특강 반을') && !stored.includes('[전화번호]'), '메모가 기기 보관본에 들어감');
      assert.equal(await leftCount(page), '1');
      await page.locator('[data-post-actions] [data-action="request"]').click();
      assert.equal(await errorNow(page), LEFT_BLOCKED('확인 요청'));
      assert.deepEqual(writes(log), [], '막았는데 저장함');
      await checkScreen(page, `새로 고침 뒤 막음 ${width}`, width);
      await shot(page, `ai-left-reload-blocked-${width}.png`);
      await backToPreview(page);
      await previewBody(page).fill('가짜 안내입니다. 주말 오전에 시작합니다.');
      await toRequestStep(page);
      await request(page);
      assert.deepEqual(writes(log).map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`), ['POST posts draft', 'POST post_sources', 'PATCH posts pending']);
      const src = writes(log).find((l) => l.table === 'post_sources').body;
      assert.equal(src.ai_output.passed, false);
      assert.equal(src.ai_output.body, REJ_BODY);
      assert.equal(src.ai_output.hits.length, 1);
      assert.deepEqual(src.input, { template: 'class_open', data: { classes: [{ subject: '수학', desc: '' }] } }, '주요 정보로 다시 만든 보낸 자료');
      // 서버 기록(ai_runs)도 읽지 못하면 메모는 빈 값 · 빈 까닭(memo_lost)을 남긴다
      assert.equal(src.memo, null, '새로 고침 뒤 메모는 없음(기기에 보관하지 않음)');
      assert.equal(src.ai_output.memo_lost, true, '메모가 빈 까닭을 남기지 않음');
    });
  }

  await scenario('걸린 초안 남음 360px 운영실: 저장 전 새로 고침 뒤 원본 기록 메모는 서버 기록(ai_runs · 가린 뒤 글)에서 다시 읽는다', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const masked = '[가짜] 여름 특강 반을 새로 엽니다. 문의 [전화번호]';
    const log = await mock(page, ref, {
      admin: MANAGER, tables: { posts: [], post_sources: [], ai_runs: [{ id: 201, memo_masked: masked }] }, keepInserts: true, functions: { 'ai-write': () => REJECTED(1, 2) },
    });
    await toMake(page, base);
    await page.getByLabel('AI 에게 전할 말').fill(MEMO);
    await makeBtn(page).click();
    await page.locator('[data-ai-result="rejected"]').waitFor();
    await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await toRequestStep(page);
    await reloadToRequest(page);
    const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).map((k) => localStorage.getItem(k)).join('\n'));
    assert.ok(!stored.includes('여름 특강 반을') && !stored.includes('[전화번호]'), '메모가 기기 보관본에 들어감');
    await backToPreview(page);
    await previewBody(page).fill('가짜 안내입니다. 주말 오전에 시작합니다.');
    await toRequestStep(page);
    await request(page);
    // 메모 다시 읽기(id=eq.) — 부르기 전 되찾기 조회(purpose=eq.write …)와 따로 본다
    const read = log.find((l) => l.table === 'ai_runs' && l.method === 'GET' && /[?&]id=eq\./.test(l.search));
    assert.ok(read, 'ai_runs 를 읽지 않음');
    assert.ok(read.search.includes('id=eq.201'), read.search);
    assert.ok(read.search.includes('select=memo_masked'), `가린 뒤 메모 말고 다른 칸을 읽음: ${read.search}`);
    const src = writes(log).find((l) => l.table === 'post_sources').body;
    assert.equal(src.memo, masked, '서버 기록의 메모를 넣지 않음');
    assert.equal('memo_lost' in src.ai_output, false);
  });

  await scenario('걸린 초안 남음 360px 원장님: 저장 전 새로 고침 뒤에도 새 글 [공개] 막음 → 고치면 공개 · 원본 기록', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => REJECTED(1, 2) } });
    await toFixed(page, true);
    await toRequestStep(page);
    await reloadToRequest(page);
    assert.equal(await leftCount(page), '1');
    await page.locator('[data-post-actions] [data-action="publish"]').click();
    assert.equal(await errorNow(page), LEFT_BLOCKED('공개'));
    assert.deepEqual(writes(log), [], '막았는데 저장함');
    await backToPreview(page);
    await previewBody(page).fill('가짜 안내입니다. 주말 오전에 시작합니다.');
    await toRequestStep(page);
    await request(page, '공개');
    const done = writes(log).map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`);
    assert.ok(done.includes('POST posts published'), done.join(', '));
    assert.equal(done.at(-1), 'POST post_sources');
  });

  // 저장된 확인 대기 글(원장님): 확인 화면 [공개] · 글 목록 편집기([고쳐서 공개]가 오는 곳)
  const leftPost = (body) => ({
    id: 42, type: 'notice', center_id: 'songdo', category: null, title: '가짜 여름 특강 안내', summary: '가짜 요약입니다.', body, images: [], attachments: [],
    cover_url: null, pinned: false, consent_confirmed: false, status: 'pending', published_at: null, updated_at: '2026-12-08T01:00:00Z', created_at: '2026-12-08T00:00:00Z',
    requested_at: '2026-12-08T01:00:00Z', template: 'class_open',
    template_data: { classes: [{ name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월'], start_time: '16:00', end_time: '', start_date: '2027-06-07', desc: '' }] },
  });
  // 옛 기록: 걸린 곳 설명(label)에 "원칙 1:" 이 들어 있다 — 화면은 빼고 보인다
  const leftSources = (over = {}) => [{
    post_id: 42,
    input: { template: 'class_open', data: { classes: [{ subject: '수학', desc: '' }] } },
    memo: null,
    ai_output: {
      run_id: 201, run_ids: [201], title: '가짜 여름 특강 안내', summary: '가짜 요약입니다.', body: REJ_BODY, passed: false,
      hits: [{ rule: 'day_time', field: 'body', sentence: REJ_BODY, match: '토요일', label: `본문 · 요일 · 때: "토요일" — ${REJ_WHY}` }],
      ...over,
    },
  }];
  const patches = (log) => log.filter((l) => l.method === 'PATCH' && l.table === 'posts');
  /** 누르고, 대괄호 확인(시험 반 이름 [가짜])이 나오면 한 번 더 누른다 */
  const pressThrough = async (page, selector, done) => {
    await page.locator(selector).click();
    const confirm = page.getByText('같은 버튼을 한 번 더 누르면', { exact: false });
    await Promise.race([done(), confirm.waitFor()]);
    if (await confirm.isVisible()) {
      await page.locator(selector).click();
      await done();
    }
  };

  for (const width of WIDTHS) {
    await scenario(`확인 대기 ${width}px: 걸린 초안을 넣은 글 — 걸렸던 규칙 · 그대로 남은 문장 수 · [공개] 막음`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [leftPost(REJ_BODY)], post_sources: leftSources() } });
      await page.goto(`${base}/admin/review/#post-42`);
      const ai = page.locator('[data-review-ai="fixed"]');
      await ai.waitFor();
      assert.equal((await ai.locator('[data-ai-note]').textContent()).trim(), '자동 검사에 걸린 AI 초안을 넣은 글입니다. 지금 글은 AI 글과 같습니다.');
      assert.ok(!(await ai.textContent()).includes('운영실이'), '쓴 사람을 운영실로 단정');
      assert.equal(await ai.locator('[data-ai-rules]').getAttribute('data-ai-rules'), '1');
      assert.match(await ai.locator('[data-ai-rules] .adm-progress__t').textContent(), /AI 초안이 걸렸던 규칙/);
      assert.equal((await ai.locator('[data-ai-rule="day_time"]').textContent()).trim(), `본문 · 요일 · 때: "토요일" — ${REJ_SHOWN} 문장: "${REJ_BODY}"`);
      assert.ok(!(await page.locator('main').textContent()).includes('원칙'), '화면에 내부 용어("원칙")가 보임');
      assert.equal(await page.locator('[data-memo-lost]').count(), 0, '빈 까닭 기록이 없는데 "메모 기록 없음"을 보임');
      assert.equal((await ai.locator('[data-ai-left-count="1"]').textContent()).trim(), '지금 글에 초안 그대로 남은 걸린 문장: 1곳');
      assert.deepEqual(await ai.locator('[data-ai-same]').evaluateAll((els) => els.map((e) => e.textContent)), ['지금 글과 같음', '지금 글과 같음', '지금 글과 같음']);
      await page.locator('[data-post-actions] [data-action="publish"]').click();
      assert.equal(await errorNow(page), 'AI 초안에서 검사에 걸린 문장이 고치지 않은 채 남아 있어 공개하지 않았습니다. [고쳐서 공개]로 그 문장을 고치거나 지우세요.');
      assert.deepEqual(patches(log), [], '막았는데 공개함');
      await checkScreen(page, `확인 대기 걸린 초안 ${width}`, width);
      // 고정 버튼 줄을 풀고 찍는다(막음 문구가 가리지 않게)
      await shot(page, `ai-review-left-${width}.png`);
    });
  }

  await scenario('확인 대기 360px: 메모가 빈 까닭(운영실이 저장 전에 새로 고침) — "메모 기록 없음" 을 보인다', async () => {
    const page = await newPage(360, { height: HEIGHT });
    await mock(page, ref, { admin: OWNER, tables: { posts: [leftPost('가짜 안내입니다. 주말 오전에 시작합니다.')], post_sources: leftSources({ memo_lost: true }) } });
    await page.goto(`${base}/admin/review/#post-42`);
    const lost = page.locator('[data-review-source] [data-memo-lost]');
    await lost.waitFor();
    assert.equal((await lost.textContent()).trim(), '메모 기록 없음 — 센터 관리자가 저장하기 전에 화면을 새로 고쳐 메모가 사라졌습니다(메모는 기기에 보관하지 않습니다).');
    await checkScreen(page, '확인 대기 메모 기록 없음 360', 360);
    await lost.scrollIntoViewIfNeeded();
    await shot(page, 'ai-review-memo-lost-360.png');
  });

  await scenario('확인 대기 360px: 걸린 문장을 사람이 고친 글 — 남은 문장 없음 · 고침 표시 · [공개] 됨', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const fixed = '가짜 안내입니다. 주말 오전에 시작합니다.';
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [leftPost(fixed)], post_sources: leftSources() } });
    await page.goto(`${base}/admin/review/#post-42`);
    const ai = page.locator('[data-review-ai="fixed"]');
    await ai.waitFor();
    assert.equal((await ai.locator('[data-ai-note]').textContent()).trim(), '자동 검사에 걸린 AI 초안을 넣은 글입니다. 지금 글은 AI 글에서 고친 곳이 있습니다.');
    assert.equal((await ai.locator('[data-ai-left-count="0"]').textContent()).trim(), '지금 글에 초안 그대로 남은 걸린 문장: 없음');
    assert.equal((await ai.locator('[data-ai-same="changed"]').textContent()).trim(), '고침');
    await pressThrough(page, '[data-post-actions] [data-action="publish"]', () => page.waitForFunction(() => location.hash === ''));
    assert.equal(patches(log).at(-1).body.status, 'published');
  });

  await scenario('글 목록 편집기 360px 원장님: 확인 대기 글 [공개] · [고쳐서 공개] 그대로면 막음 → 고치면 고쳐서 공개', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [leftPost(REJ_BODY)], post_sources: leftSources() } });
    await page.goto(`${base}/admin/notices/?from=review#edit-42`);
    const publish = page.locator('[data-post-actions] [data-action="publish"]');
    await publish.waitFor();
    await publish.click();
    assert.equal(await errorNow(page), LEFT_BLOCKED('공개'));
    assert.equal(await page.locator('[data-ai-left-report]').getAttribute('data-ai-left-report'), '1');
    assert.match(await page.locator('[data-ai-left-report] [data-ai-left="day_time"]').textContent(), /본문 · 요일 · 때: "토요일"/);
    await page.locator('[data-post-actions] [data-action="fix-publish"]').click();
    assert.equal(await errorNow(page), LEFT_BLOCKED('고쳐서 공개'));
    assert.deepEqual(patches(log), [], '막았는데 공개함');
    await page.locator('[data-field="body"]').first().fill('가짜 안내입니다. 주말 오전에 시작합니다.');
    await pressThrough(page, '[data-post-actions] [data-action="fix-publish"]', () => page.waitForURL(/\/admin\/review\/$/));
    assert.equal(patches(log).at(-1).body.status, 'published');
  });

  // 원장님 확인 화면: post_sources.ai_output → "AI 가 쓴 글"(지금 글과 같음 / 고침)
  for (const width of WIDTHS) {
    await scenario(`확인 대기 ${width}px: AI 가 쓴 글 표시 · 칸마다 같음 / 고침 · AI 에 보낸 자료 · 메모`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const post = {
        id: 41, type: 'notice', center_id: 'songdo', category: null, title: '가짜 학급 개설 안내', summary: '[가짜] 사람이 고친 요약', body: '가짜 안내 문장입니다.', images: [], attachments: [],
        cover_url: null, pinned: false, consent_confirmed: false, status: 'pending', published_at: null, updated_at: '2026-12-08T01:00:00Z', created_at: '2026-12-08T00:00:00Z',
        requested_at: '2026-12-08T01:00:00Z', template: 'class_open',
        template_data: { classes: [{ name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월'], start_time: '16:00', end_time: '', start_date: '2027-06-07', desc: '' }] },
      };
      const sources = [{
        post_id: 41,
        input: { template: 'class_open', data: { classes: [{ subject: '수학', desc: '[가짜] 사고력' }] } },
        memo: '[가짜] 여름 특강 안내 [전화번호]',
        ai_output: { run_id: 102, run_ids: [101, 102], title: '가짜 학급 개설 안내', summary: '가짜 새 반을 안내합니다.', body: '가짜 안내 문장입니다.', passed: true, hits: [] },
      }];
      await mock(page, ref, { admin: OWNER, tables: { posts: [post], post_sources: sources } });
      await page.goto(`${base}/admin/review/#post-41`);
      const ai = page.locator('[data-review-ai="passed"]');
      await ai.waitFor();
      assert.deepEqual(await ai.locator('[data-ai-same]').evaluateAll((els) => els.map((e) => e.dataset.aiSame)), ['same', 'changed', 'same']);
      assert.equal(await ai.locator('[data-ai-said="요약"]').textContent(), '가짜 새 반을 안내합니다.');
      assert.equal(await ai.locator('[data-ai-now="요약"]').textContent(), '[가짜] 사람이 고친 요약');
      assert.match(await ai.locator('[data-ai-runs]').textContent(), /기록 번호 101 · 102/);
      assert.equal((await ai.locator('[data-ai-note]').textContent()).trim(), '자동 검사를 통과한 AI 글입니다. 지금 글은 AI 글에서 고친 곳이 있습니다.');
      assert.equal((await ai.locator('[data-ai-same="changed"]').textContent()).trim(), '고침');
      assert.equal(await ai.locator('[data-ai-rules]').count(), 0, '통과한 문장에 걸렸던 규칙 칸');
      assert.ok(!(await ai.textContent()).includes('운영실이'), '쓴 사람을 운영실로 단정');
      const src = await page.locator('[data-review-source]').textContent();
      assert.match(src, /AI 에 보낸 반 자료/);
      assert.match(src, /수학 · \[가짜\] 사고력/);
      assert.match(src, /\[가짜\] 여름 특강 안내 \[전화번호\]/);
      await checkScreen(page, `확인 대기 AI 문장 ${width}`, width);
      await ai.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(OUT, `ai-review-${width}.png`), fullPage: true });
    });
  }

  await aiRecoverScenarios({ scenario, newPage, ref, base });
}

/** 되찾기 문구(../ai-write.ts AI_TEXT.recover* 와 같아야 함) */
const RECOVER = {
  started: '앞서 누른 요청을 아직 만드는 중입니다. 잠시 뒤 [결과 불러오기]를 눌러 확인해 주세요.',
  passed: '통신이 끊겼지만 서버에서 만든 글을 불러왔습니다.',
  rejected: '앞서 누른 요청은 자동 검사에 걸렸습니다. 다시 눌러 새로 만들 수 있습니다.',
};
const REC_PARAS = ['가짜 서버 기록 안내 문장입니다. 반 정보는 아래 표에서 확인해 주세요.', '가짜 서버 기록 이어지는 문단입니다.'];
const REC_SECTIONS = [
  { heading: '전형 흐름', text: '가짜 응답입니다. 서류 평가를 거친 뒤 면담으로 이어지는 흐름입니다.' },
  { heading: '준비할 점', text: '가짜 응답입니다. 탐구 경험을 차근차근 정리해 두면 면담에서 자기 생각을 말하기 쉽습니다.' },
];
const ADM_TOPIC = '[가짜] 2027학년도 과학고 자기주도학습전형 정리';

/** 서버 함수가 받은 요청으로 만든 ai_runs 줄(가짜 — 서버 ai_run_begin 이 적는 칸과 같은 이름) */
function runRow(body, admin, over = {}) {
  return {
    id: 901,
    user_id: admin.id,
    purpose: 'write',
    template: body.template,
    center_id: body.center_id,
    post_id: body.post_id,
    created_at: new Date().toISOString(),
    finished_at: null,
    outcome: 'started',
    output_masked: null,
    checks: null,
    mode: 'fake',
    error_code: null,
    memo_masked: body.memo,
    again_reason: body.again_reason ?? null,
    input_masked: { template: body.template, center: body.center_id === null ? '통합' : '송도센터', ...body.data },
    ...over,
  };
}
const finished = (over) => ({ finished_at: new Date().toISOString(), checks: { passed: true, hits: [], hit_count: 0 }, ...over });

/**
 * 통신 끊김 · 시간 초과 뒤 되찾기(계획서 Kq7Vm2Rx9Tn4Wb8 — ../ai-recover.ts). 서버 함수는 가짜(mock functions['ai-write'])가 응답 대신 504 · 끊김을 내며
 * 가짜 표 ai_runs 에 줄을 남긴다. 실제 AI · DB 에 닿지 않는다. 캡처 reports/write/ai-recover-*.png
 */
export async function aiRecoverScenarios({ scenario, newPage, ref, base, widths = WIDTHS }) {
  await mkdir(OUT, { recursive: true });
  for (const width of widths) {
    await scenario(`AI 되찾기 ${width}px 학급개설안내: 504 → 서버가 만드는 중(started) — [AI 로 글 만들기] 숨김 → [결과 불러오기]로 글 되찾음(추가 호출 0) → 미리보기 → 확인 요청`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const runs = [];
      const log = await mock(page, ref, {
        admin: MANAGER,
        tables: { posts: [], post_sources: [], ai_runs: runs },
        keepInserts: true,
        functions: { 'ai-write': (body) => (runs.push(runRow(body, MANAGER, { id: 901 })), { http: 504, body: null }) },
      });
      await toMake(page, base);
      await page.getByLabel('AI 에게 전할 말').fill(MEMO);
      await makeBtn(page).click();
      const wait = page.locator('[data-ai-recover="started"]');
      await wait.waitFor();
      assert.equal(await wait.locator('[data-ai-recover-note]').textContent(), RECOVER.started);
      assert.equal(await makeBtn(page).count(), 0, '서버가 만드는 중인데 [AI 로 글 만들기]가 보임');
      assert.equal(await page.locator('[data-ai-result]').count(), 0, '다시 누르라는 실패 상자가 남음');
      const recoverBtn = page.getByRole('button', { name: '결과 불러오기' });
      assert.ok((await recoverBtn.boundingBox()).height >= 44, '[결과 불러오기] 터치 높이 44px 미만');
      const read = log.find((l) => l.table === 'ai_runs' && l.method === 'GET' && l.search.includes('purpose=eq.write'));
      assert.ok(read, '기록을 읽지 않음');
      for (const part of [`user_id=eq.${MANAGER.id}`, 'template=eq.class_open', 'center_id=eq.songdo', 'post_id=is.null', 'order=created_at.desc', 'limit=5']) assert.ok(read.search.includes(part), `${part} 없음: ${read.search}`);
      await checkScreen(page, `되찾기 만드는 중 ${width}`, width);
      await shot(page, `ai-recover-started-${width}.png`);
      // 아직 만드는 중이면 그대로(서버 함수를 부르지 않음)
      const reads = () => log.filter((l) => l.table === 'ai_runs' && l.method === 'GET').length;
      const before = reads();
      await recoverBtn.click();
      for (let i = 0; i < 50 && reads() === before; i += 1) await page.waitForTimeout(100);
      assert.ok(reads() > before, '[결과 불러오기]가 기록을 읽지 않음');
      await page.locator('[data-ai-recover="started"] [data-action="ai-recover"]:not([disabled])').waitFor();
      assert.equal(await page.locator('[data-ai-recover-note]').textContent(), RECOVER.started);
      // 서버가 끝냄 → [결과 불러오기]
      Object.assign(runs[0], finished({ outcome: 'passed', output_masked: { title: '가짜 서버 기록 학급 안내', summary: '가짜 서버 기록 요약입니다.', paragraphs: REC_PARAS } }));
      await page.getByRole('button', { name: '결과 불러오기' }).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      assert.equal(await page.locator('[data-ai-recover-notice]').textContent(), RECOVER.passed);
      assert.equal(await page.locator('[data-ai-recover]').count(), 0);
      assert.equal(aiCalls(log).length, 1, '되찾는 동안 서버 함수를 다시 부름');
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '2', '남은 횟수를 맞추지 않음');
      assert.equal(await page.locator('[data-ai-draft] dd').first().textContent(), '가짜 서버 기록 학급 안내');
      assert.equal(await makeBtn(page).textContent(), '고칠 점 적고 다시 만들기(남은 2번)');
      assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-ai-result-title')), true, '결과 제목으로 초점');
      await checkScreen(page, `되찾기 불러옴 ${width}`, width);
      await shot(page, `ai-recover-passed-${width}.png`);
      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      assert.equal(await page.frameLocator('[data-preview-frame]').locator('h1').textContent(), '가짜 서버 기록 학급 안내');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), REC_PARAS.join('\n\n'));
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const src = log.find((l) => l.table === 'post_sources' && l.method === 'POST').body;
      assert.equal(src.ai_output.run_id, 901, '되찾은 글의 기록 번호');
      assert.deepEqual(src.ai_output.run_ids, [901]);
      assert.equal(src.ai_output.passed, true);
      assert.equal(aiCalls(log).length, 1);
    });

    await scenario(`AI 되찾기 ${width}px 입시정보 원장님(통합 · center null): 통신 끊김 직후 서버 기록(passed)을 바로 되찾음 — 실패 화면 없음 · 소제목 본문 · 확인 상자 · 추가 호출 0`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const runs = [];
      const log = await mock(page, ref, {
        admin: OWNER,
        tables: { posts: [], post_sources: [], ai_runs: runs },
        functions: {
          'ai-write': (body) => {
            runs.push(runRow(body, OWNER, { id: 902, ...finished({ outcome: 'passed', output_masked: { title: '가짜 응답 전형 흐름 정리', summary: '가짜 응답입니다. 전형 순서를 정리했습니다.', sections: REC_SECTIONS }, checks: { passed: true, hits: [], hit_count: 0, allowed: [], allowed_count: 0 } }) }));
            return { abort: 'failed' };
          },
        },
      });
      await page.goto(`${base}/admin/write/?from=admission`);
      await page.locator('[data-adm-fields]').waitFor();
      await page.locator('[data-adm-category="과학고"]').click();
      await page.locator('[data-adm="topic"]').fill(ADM_TOPIC);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      assert.equal(await page.locator('[data-ai-recover-notice]').textContent(), RECOVER.passed);
      assert.equal(await page.locator('[data-ai-fail]').count(), 0, '실패 화면이 보임');
      assert.equal(aiCalls(log).length, 1, '되찾는 동안 서버 함수를 다시 부름');
      const read = log.find((l) => l.table === 'ai_runs' && l.method === 'GET' && l.search.includes('purpose=eq.write'));
      assert.ok(read.search.includes('center_id=is.null') && read.search.includes('template=eq.admission_info') && read.search.includes(`user_id=eq.${OWNER.id}`), read.search);
      const body = await page.locator('[data-ai-draft] dd').nth(2).textContent();
      assert.ok(body.startsWith('## 전형 흐름'), body);
      assert.equal(await page.locator('[data-ai-allowed="make"]').count(), 1, '이름 · 값 확인 상자');
      assert.match(await page.locator('[data-ai-owner]').textContent(), /기록 번호 902/);
      await checkScreen(page, `되찾기 입시정보 ${width}`, width);
      await shot(page, `ai-recover-admission-${width}.png`);
      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.ok((await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue()).startsWith('## 전형 흐름'));
    });

    await scenario(`AI 되찾기 ${width}px 새 글(post_id null): 같은 사람 · 같은 틀의 다른 메모로 만든 passed 기록은 불러오지 않고 그대로 부른다`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const other = runRow({ template: 'class_open', center_id: 'songdo', post_id: null, memo: '[가짜] 다른 탭에서 쓴 메모', data: { classes: [{ subject: '수학', desc: '' }] } }, MANAGER, {
        id: 903,
        ...finished({ outcome: 'passed', output_masked: { title: '가짜 다른 탭 글', summary: '', paragraphs: ['가짜 다른 탭 문단입니다.'] } }),
      });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_runs: [other] }, functions: { 'ai-write': () => PASSED(1, null) } });
      await toMake(page, base);
      await page.getByLabel('AI 에게 전할 말').fill(MEMO);
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      assert.equal(aiCalls(log).length, 1, '요청이 다른데 부르지 않음');
      assert.equal(await page.locator('[data-ai-draft] dd').first().textContent(), '가짜 학급 개설 안내', '다른 메모의 기록을 불러옴');
      assert.equal(await page.locator('[data-ai-recover-notice]').count(), 0);
      assert.ok(log.some((l) => l.table === 'ai_runs' && l.method === 'GET' && l.search.includes('post_id=is.null')), '부르기 전 기록을 보지 않음');
      await checkScreen(page, `되찾기 다른 요청 ${width}`, width);
    });

    await scenario(`AI 되찾기 ${width}px 저장된 글: 504 뒤 기록이 rejected 면 초안 없이 남은 횟수만 서버 셈(per_post_tries − 기록 수)으로 → 다시 누르면 새로 부름`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      // 같은 글의 10분 전 기록(조회 시간 밖 — 횟수에만 들어감)
      const old = runRow({ template: 'class_open', center_id: 'songdo', post_id: 501, memo: '', data: { classes: [] } }, MANAGER, { id: 880, created_at: new Date(Date.now() - 600_000).toISOString(), ...finished({ outcome: 'passed' }) });
      const runs = [old];
      let n = 0;
      const log = await mock(page, ref, {
        admin: MANAGER,
        tables: { posts: [], post_sources: [], ai_runs: runs, ai_limits: [{ id: 1, per_post_tries: 3 }] },
        keepInserts: true,
        functions: {
          'ai-write': (body) => {
            n += 1;
            if (n > 1) return PASSED(2, 0);
            runs.push(runRow(body, MANAGER, { id: 904, ...finished({ outcome: 'rejected', output_masked: { title: '가짜 걸린 글', summary: '', paragraphs: [REJ_BODY] }, checks: { passed: false, hits: [{ rule: 'day_time', field: 'body', sentence: REJ_BODY, match: '토요일' }], hit_count: 1 } }) }));
            return { http: 504, body: null };
          },
        },
      });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="class_open"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
      await page.getByLabel(/제목(?! 얹지)/).fill('[가짜] 되찾기 횟수 시험');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.locator('[data-post-actions] [data-action="draft"]').click();
      await page.getByText('임시저장했습니다', { exact: false }).first().waitFor();
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByLabel('AI 에게 전할 말').fill(MEMO);
      await makeBtn(page).click();
      await page.locator('[data-ai-recover-notice]').waitFor();
      assert.equal(aiCalls(log)[0].body.post_id, 501, '저장된 글 번호로 부르지 않음');
      assert.equal(await page.locator('[data-ai-recover-notice]').textContent(), RECOVER.rejected);
      assert.equal(await page.locator('[data-ai-draft]').count(), 0, '걸린 초안을 되찾음');
      assert.equal(await page.locator('[data-ai-recover]').count(), 0);
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '1', '남은 횟수를 서버 셈(3 − 2)으로 맞추지 않음');
      const count = log.find((l) => l.table === 'ai_runs' && l.method === 'HEAD');
      assert.ok(count && count.search.includes('post_id=eq.501') && count.search.includes('purpose=eq.write'), count?.search);
      assert.equal(await makeBtn(page).count(), 1, '다시 누를 수 없음');
      // 상단 안내 하나만 — 504 실패 상자(글을 만들지 못했습니다 · 응답이 늦어 멈췄습니다)를 함께 두지 않는다(PR #206 채점 권고 1)
      assert.equal(await page.locator('[data-ai-result]').count(), 0, '되찾기 안내와 실패 상자가 겹쳐 보임');
      assert.equal(await page.getByText(FAIL.timeout, { exact: false }).count(), 0, '응답이 늦어 멈췄습니다 문구가 남음');
      assert.equal(await page.getByText('글을 만들지 못했습니다', { exact: false }).count(), 0, '실패 상자 제목이 남음');
      await checkScreen(page, `되찾기 걸림 횟수 ${width}`, width);
      await shot(page, `ai-recover-rejected-${width}.png`);
      // 다시 누르면: 받은 기록(904)은 빼고 보므로 막지 않고 새로 부른다
      await makeBtn(page).click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      assert.equal(aiCalls(log).length, 2);
      assert.equal(await page.locator('[data-ai-recover-notice]').count(), 0, '앞선 요청 안내가 남음');
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '0');
    });
  }
}

// 혼자 돌릴 때(editor.e2e.mjs 밖)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright');
  const { startPreview, supabaseRef } = await import('./mock.mjs');
  // 포트: AI_MOCK_PORT 를 주면 그 포트(차 있으면 멈춤), 없으면 빈 포트를 고른다(고정 포트 4407 이 다른 작업공간의 서버와 겹쳐 남의 서버를 시험하던 일 — PR #89 2차)
  const ref = await supabaseRef();
  const server = await startPreview(Number(process.env.AI_MOCK_PORT ?? 0));
  const BASE = server.base;
  // 직원 PC 꼴(한국어 날짜·시간 칸)로 찍는다
  const { trackPages } = await import('../../../../scripts/lib/close-pages.mjs');
  const browser = await chromium.launch({ args: ['--lang=ko-KR'] });
  const pages = trackPages(browser); // 연 창은 장면마다(떨어진 때도) 닫는다
  const results = [];
  const scenario = async (name, fn) => {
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
    // AI_RECOVER_ONLY=1: 되찾기 시험만(AI_RECOVER_WIDTHS=360,1280 처럼 폭을 바꿀 수 있음 — 캡처용)
    if (process.env.AI_RECOVER_ONLY) {
      const widths = (process.env.AI_RECOVER_WIDTHS ?? '').split(',').map(Number).filter((n) => n > 0);
      await aiRecoverScenarios({ scenario, newPage, ref, base: BASE, ...(widths.length ? { widths } : {}) });
    } else await aiWriteScenarios({ scenario, newPage, ref, base: BASE });
  } finally {
    await browser.close();
    server.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\nAI 만들기 가짜 응답 시험: ${results.length - failed.length}/${results.length} 통과`);
  if (failed.length) process.exit(1);
}
