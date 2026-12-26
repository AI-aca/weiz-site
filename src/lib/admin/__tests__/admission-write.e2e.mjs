/**
 * 통합 입시정보 글 만들기(입시정보 계획서 Jd4Rq8Vn2Hx6Tk3 1-I W-E) 가짜 응답 시험 — 서버 함수 ai-write 를 부르지 않는다.
 * Playwright 가 /functions/v1/ai-write 요청을 가로채 PR #111 모양(sections · allowed)의 가짜 응답을 돌려준다(mock.mjs functions['ai-write']).
 * 실제 DB · AI API 에 닿지 않는다. 시험 값은 "[가짜]" 값, 가짜 AI 문장은 대괄호를 쓸 수 없어 "가짜" 를 붙인다.
 *
 * - 원장님: 입시정보 목록 [AI 로 쓰기] → 분류 · 주제 두 칸만 → 만들기 → [이 글 쓰기] → 미리보기 → 공개(통합 글 · 틀 자료 · 원본 기록)
 * - 운영실: /admin/write/?from=admission 은 막힘 · 틀 고르기에 입시정보 틀 없음
 * - 접힌 칸(학교 · 일정 · 요점 · 참고 글 · 출처): 보낸 요청에 날짜 · 시간 · 출처 없음, 참고 글은 가려 보냄
 * - 참고 자료에만 있는 값(노란 표시): [문장에서 찾기] · 확인 칸을 누르기 전에는 공개 막음
 * - 입시정보 목록 [직접 쓰기](#new)는 지금 글쓰기 화면 그대로
 * 화면마다 axe · 가로 스크롤 · 44px · 16px(checkScreen). 캡처: ADMISSION_SHOT_DIR(없으면 reports/admission-we) — 360 · 1280
 *
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 혼자 돌리기: node scripts/build-fake.mjs 후
 *   PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 node src/lib/admin/__tests__/admission-write.e2e.mjs
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { request, waitDrawn } from './write.e2e.mjs';
import { WANT as MAKE_TEXT, assertFirstView, cap, directLanding, firstView } from './make-polish.mjs';

const OUT = process.env.ADMISSION_SHOT_DIR ? path.resolve(process.env.ADMISSION_SHOT_DIR) : path.join(ROOT, 'reports', 'admission-we');
const WIDTHS = [360, 1280];
const HEIGHT = 844;

const TOPIC = '[가짜] 2027학년도 과학고 자기주도학습전형 정리';
const SCHOOL = '가짜경기북과학고';
const REF_SCHOOL = '가짜남부과학고';

/** PR #111 성공 응답 모양(sections · body · allowed). 화면은 allowed 를 다시 계산한다(서버 값은 쓰지 않음) */
function passed(sections, n = 1) {
  return {
    ok: true,
    run_id: 300 + n,
    title: '가짜 응답 전형 흐름 정리',
    summary: '가짜 응답입니다. 전형 순서와 준비할 점을 정리했습니다.',
    body: sections.map((s) => `## ${s.heading}\n\n${s.text}`).join('\n\n'),
    sections,
    checks: { passed: true, hits: [], allowed: [] },
    allowed: [],
    tries_left: null,
    masked: 0,
    mode: 'fake',
    suspects: [],
  };
}
const PLAIN = [
  { heading: '전형 흐름', text: '가짜 응답입니다. 서류 평가를 거친 뒤 면담으로 이어지는 흐름입니다.' },
  { heading: '준비할 점', text: '가짜 응답입니다. 탐구 경험을 차근차근 정리해 두면 면담에서 자기 생각을 말하기 쉽습니다.' },
];
const WITH_REF = [
  { heading: '전형 흐름', text: `가짜 응답입니다. ${SCHOOL} 전형은 서류 평가를 거친 뒤 면담으로 이어집니다.` },
  { heading: '함께 볼 학교', text: `가짜 응답입니다. ${REF_SCHOOL}도 비슷한 흐름으로 뽑습니다.` },
];

const aiCalls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-write');
const writes = (log) => log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD');

async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

/** 입시정보 목록 → [AI 로 쓰기] → 주요 정보 걸음(입시정보 칸) */
async function openFromList(page, base) {
  await page.goto(`${base}/admin/admission/`);
  const ai = page.getByRole('link', { name: 'AI 로 쓰기' });
  assert.equal(await ai.getAttribute('href'), '/admin/write/?from=admission');
  await ai.click();
  await page.locator('[data-adm-fields]').waitFor();
  assert.equal(await page.locator('[data-step-nav] [aria-current="step"]').getAttribute('data-step'), 'info', '틀 고르기를 건너뛰고 주요 정보부터');
}

/** 필수 두 칸 */
async function fillRequired(page) {
  await page.locator('[data-adm-category="과학고"]').click();
  await page.locator('[data-adm="topic"]').fill(TOPIC);
}

async function toMake(page) {
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor();
}

/** 공개 · 확인 요청이 끝나지 않으면 화면의 막음 문구를 실패 까닭으로 */
async function done(page, label) {
  try {
    await request(page, label);
  } catch (err) {
    const say = await page.locator('[data-post-error]:not([hidden]), [data-field-error]').allTextContents();
    throw new Error(`${label} 안 됨: ${say.join(' / ') || '(문구 없음)'}`, { cause: err });
  }
}

async function toRequestStep(page) {
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
}

const errorNow = async (page) => {
  // 칸 글 하나뿐이면 상자는 숨기고 칸 아래 글만(PR #149 후속) — 보이는 상자 또는 첫 칸 글
  const err = page.locator('[data-post-error]:not([hidden]), [data-field-error]').first();
  await err.waitFor();
  return (await err.textContent()).trim();
};

export async function admissionWriteScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  // ── 관리자 점검 ai-side-1221(다섯 흐름 나란히 보기) — 입시정보(B). 360x780(점검 화면 높이) 먼저
  for (const [width, height] of [[360, 780], [1280, 800]]) {
    await scenario(`점검1221 입시정보 ${width}px K1 · K2 · G1 · G6 · G11: [임시저장]은 늘 보이고 제목 전에는 까닭 · 칸 이름 · 만들기 첫 화면 · AI 없이 [다음] = 직접 쓰기 길`, async () => {
      const page = await newPage(width, { height });
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, functions: { 'ai-write': () => passed(PLAIN) } });
      await openFromList(page, base);
      const draftBtn = page.locator('[data-post-actions] [data-action="draft"]');
      await cap(page, `B-${width}-info-first.png`);
      assert.equal(await draftBtn.count(), 1, '주요 정보 걸음에 [임시저장] 없음(G6)');
      await draftBtn.click();
      assert.equal(await errorNow(page), MAKE_TEXT.draftNeedsTitle);
      assert.equal(writes(log).length, 0, '제목 없이 저장함');
      await cap(page, `B-${width}-draft-why.png`);
      assert.equal(await page.getByLabel(MAKE_TEXT.memoLabel).count(), 1, '메모 칸 이름(G1)');
      await fillRequired(page);
      await toMake(page);
      const view = await firstView(page);
      await cap(page, `B-${width}-make-first.png`);
      await cap(page, `B-${width}-make-full.png`, true);
      assertFirstView(assert, view, `B ${width}`);
      assert.equal(await page.locator('[data-post-actions] [data-action="draft"]').count(), 1, '만들기 걸음에 [임시저장] 없음(G6)');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      const a = await directLanding(page);
      await cap(page, `B-${width}-direct-next.png`);
      assert.deepEqual(a, { errors: 0, focus: 'body', focusInView: true }, '[다음] 뒤');
      await toMake(page);
      await page.getByRole('button', { name: MAKE_TEXT.direct }).click();
      assert.deepEqual(await directLanding(page), a, '[AI 글 없이 직접 쓰기] 뒤가 [다음] 뒤와 다름');
      assert.equal(aiCalls(log).length, 0);
    });
  }

  for (const width of WIDTHS) {
    await scenario(`입시정보 AI ${width}px 원장님: 목록 [AI 로 쓰기] → 분류 · 주제 두 칸만 → 만들기 → [이 글 쓰기] → 미리보기 → 공개(통합 글 · 원본 기록)`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => passed(PLAIN) } });
      await openFromList(page, base);
      // 접힌 칸은 처음에 접혀 있고, 제목 칸 · 센터 칸은 이 걸음에 없다
      assert.equal(await page.locator('details[data-adm="more"]').evaluate((d) => d.open), false);
      assert.equal(await page.getByLabel('제목', { exact: true }).count(), 0, '주요 정보 걸음에 제목 칸');
      // 머리 상태 줄: 영역 이름과 틀 분류 이름이 같으면 한 번만(PR #124 채점 권고 2)
      const status = (await page.locator('[data-status-line]').textContent()).replace(/\s+/g, ' ');
      assert.ok(!status.includes('입시정보 · 입시정보'), status);
      await checkScreen(page, `입시정보 주요 정보 ${width}`, width);
      await shot(page, `admission-info-${width}.png`);

      // 분류 없이 다음 → 분류 안내 · 초점
      await page.locator('[data-adm="topic"]').fill(TOPIC);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      assert.equal(await errorNow(page), '어떤 입시인지 분류 버튼 하나를 눌러 주세요.');
      await fillRequired(page);
      await toMake(page);
      assert.equal(await page.locator('[data-ai-intro]').count(), 1);
      assert.equal(await page.locator('[data-adm-memo-where]').count(), 1, '메모 칸 대신 주요 정보에서 넣는다는 안내');
      await checkScreen(page, `입시정보 만들기 ${width}`, width);

      await page.locator('[data-ai-make]').click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      const sent = aiCalls(log)[0].body;
      assert.equal(sent.template, 'admission_info');
      assert.equal(sent.center_id, null);
      assert.deepEqual(sent.data, { category: '과학고', topic: TOPIC, schools: [], schedules: [], points: [], reference: '' });
      assert.equal(sent.memo, '');
      assert.equal(await page.locator('[data-ai-allowed="make"]').count(), 1, '이름 · 값 확인 상자');
      await checkScreen(page, `입시정보 만들기 성공 ${width}`, width);
      await shot(page, `admission-make-${width}.png`);

      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      const frame = page.frameLocator('[data-preview-frame]');
      assert.equal(await frame.locator('h1').textContent(), '가짜 응답 전형 흐름 정리');
      const body = await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue();
      assert.ok(body.startsWith('## 전형 흐름'), body);
      assert.equal(await page.locator('[data-ai-allowed="preview"]').count(), 1);
      await checkScreen(page, `입시정보 미리보기 ${width}`, width);
      await shot(page, `admission-preview-${width}.png`);

      await toRequestStep(page);
      assert.equal(await page.locator('[data-ai-allowed="request"]').count(), 1);
      assert.equal(await page.locator('[data-allowed-confirm]').count(), 0, '노란 표시가 없으면 확인 칸 없음');
      await checkScreen(page, `입시정보 공개 걸음 ${width}`, width);
      await shot(page, `admission-request-${width}.png`);
      await done(page, '공개');
      const post = writes(log).find((l) => l.table === 'posts' && l.method === 'POST').body;
      assert.equal(post.type, 'admission');
      assert.equal(post.center_id, null);
      assert.equal(post.template, 'admission_info');
      assert.equal(post.category, '과학고');
      assert.equal(post.status, 'published');
      assert.equal(post.template_data.topic, TOPIC);
      assert.ok(!JSON.stringify(post.template_data).includes('memo') && !JSON.stringify(post.template_data).includes('reference'), '메모 · 참고 글을 틀 자료에 저장함');
      const src = writes(log).find((l) => l.table === 'post_sources' && l.method === 'POST')?.body;
      assert.ok(src, '원본 기록 없음');
      assert.equal(src.input.template, 'admission_info');
      assert.ok(Array.isArray(src.ai_output.allowed), '원본 기록에 허용 낱말 목록');
    });
  }

  await scenario('입시정보 AI 360px 운영실: ?from=admission 은 막힘 · 틀 고르기에 입시정보 틀 없음(원장님에게는 있음)', async () => {
    const page = await newPage(360, { height: HEIGHT });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-write': () => passed(PLAIN) } });
    await page.goto(`${base}/admin/write/?from=admission`);
    await page.locator('[data-adm-owner-only]').waitFor();
    assert.equal(await page.locator('[data-adm-fields]').count(), 0);
    await checkScreen(page, '입시정보 운영실 막힘 360', 360);
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="class_open"]').waitFor();
    assert.equal(await page.locator('[data-template="admission_info"]').count(), 0, '운영실 틀 고르기에 입시정보 틀');
    assert.equal(aiCalls(log).length, 0);

    const owner = await newPage(360, { height: HEIGHT });
    await mock(owner, ref, { admin: OWNER, tables: { posts: [] } });
    await owner.goto(`${base}/admin/write/?from=notice`);
    await owner.locator('[data-template="admission_info"]').waitFor();
  });

  for (const width of WIDTHS) {
    await scenario(`입시정보 AI ${width}px: 접힌 칸(학교 · 일정 · 요점 · 참고 글 · 출처) → 보낸 요청에 날짜 · 시간 · 출처 없음, 참고 자료에만 있는 값은 확인 칸을 눌러야 공개`, async () => {
      const page = await newPage(width, { height: HEIGHT });
      const log = await mock(page, ref, { admin: OWNER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-write': () => passed(WITH_REF) } });
      await openFromList(page, base);
      await fillRequired(page);
      await page.locator('details[data-adm="more"] > summary').click();
      for (const key of ['schools', 'schedules', 'points']) await page.locator(`[data-adm-add="${key}"]`).click();
      await page.locator('[data-adm="schools.0"]').fill(SCHOOL);
      await page.locator('[data-adm="schedules.0.label"]').fill('1단계 서류 평가');
      await page.locator('[data-adm="schedules.0.start_date"]').fill('2026-04-01');
      await page.locator('[data-adm="schedules.0.time"]').fill('10:00');
      await page.locator('[data-adm="schedules.0.note"]').fill('온라인 접수');
      await page.locator('[data-adm="points.0"]').fill('서류 평가 뒤 면담');
      await page.locator('[data-adm="reference"]').fill(`[가짜] ${REF_SCHOOL}도 같은 흐름으로 뽑습니다. 문의 031-000-0000`);
      await page.locator('[data-adm="source_name"]').fill('[가짜] 학교 모집 요강');
      await page.locator('[data-adm="source_url"]').fill('https://example.com/guide');
      // 일정 줄 날짜 · 끝 날 / 시간 · 덧붙임: 360px 은 한 줄에 하나(값이 잘리지 않게 — PR #124 채점 막음 2), 1280px 은 둘
      // 세 칸을 한 번에 잰다: boundingBox 를 칸마다 따로 부르면 그 사이에 화면이 굴러(마지막 칸 초점 뒤 editor/viewport.ts 가
      // 두 프레임 뒤 scrollBy) 두 칸의 y 가 서로 다른 순간 값이 된다 — 실행 49320516902 에서 1280px 이 한 번 떨어짐.
      const { start, end, time } = await page.locator('[data-adm-sched="0"]').evaluate((li) => {
        const box = (key) => {
          const r = li.querySelector(`[data-adm="schedules.0.${key}"]`).getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        };
        return { start: box('start_date'), end: box('end_date'), time: box('time') };
      });
      if (width < 768) {
        assert.ok(end.y > start.y + start.height - 1, `360px 날짜 · 끝 날이 한 줄에 둘: ${JSON.stringify([start, end])}`);
        assert.ok(start.width >= 200 && time.width >= 200, `날짜 · 시간 칸 폭 ${start.width} · ${time.width}`);
      } else {
        assert.ok(Math.abs(end.y - start.y) < 2, `1280px 날짜 · 끝 날이 한 줄에 둘이 아님: ${JSON.stringify([start, end])}`);
      }
      const radius = await page.locator('[data-adm-sched="0"]').evaluate((e) => getComputedStyle(e).borderTopLeftRadius);
      assert.equal(radius, '0px', '관리자 모서리(--radius 0px)');
      await checkScreen(page, `입시정보 접힌 칸 ${width}`, width);
      await shot(page, `admission-info-more-${width}.png`);
      await toMake(page);
      await page.locator('[data-ai-make]').click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      const sent = aiCalls(log)[0].body;
      assert.deepEqual(sent.data.schools, [SCHOOL]);
      assert.deepEqual(sent.data.schedules, [{ label: '1단계 서류 평가', note: '온라인 접수' }]);
      assert.deepEqual(sent.data.points, ['서류 평가 뒤 면담']);
      assert.ok(sent.data.reference.includes('[전화번호]'), sent.data.reference);
      for (const raw of ['2026-04-01', '10:00', 'example.com', '모집 요강', '031-000-0000']) assert.ok(!JSON.stringify(sent).includes(raw), `보내지 않을 값 ${raw}`);
      // 만들기 결과: 노란 표시(참고 자료에만 있음)
      const yellow = page.locator('[data-ai-allowed="make"] [data-allowed-yellow]');
      assert.equal(await yellow.count(), 1);
      assert.ok((await yellow.textContent()).includes(REF_SCHOOL));
      await shot(page, `admission-make-yellow-${width}.png`);

      await page.getByRole('button', { name: '이 글 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      // [문장에서 찾기] → 미리보기 문장에 밑줄
      await page.locator('[data-ai-allowed="preview"] [data-allowed-find]').first().click();
      await page.locator('[data-ai-allowed="preview"] [data-allowed-say]', { hasText: '밑줄' }).waitFor();
      const marks = await page.frameLocator('[data-preview-frame]').locator('mark[data-adm-find]').count();
      assert.ok(marks >= 1, `밑줄 ${marks}`);
      await checkScreen(page, `입시정보 미리보기 노란 표시 ${width}`, width);
      await shot(page, `admission-preview-yellow-${width}.png`);

      await toRequestStep(page);
      await page.locator('[data-post-actions] button', { hasText: '공개' }).click();
      assert.equal(await errorNow(page), '노란 표시(참고 자료에만 있는 값)가 맞는지 확인한 뒤 "노란 표시 값이 맞는지 확인했습니다" 칸을 눌러 주세요.');
      assert.deepEqual(writes(log), [], '확인 전에 저장함');
      await checkScreen(page, `입시정보 공개 막음 ${width}`, width);
      await shot(page, `admission-request-blocked-${width}.png`);
      await page.locator('[data-allowed-confirm]').check();
      await done(page, '공개');
      const post = writes(log).find((l) => l.table === 'posts' && l.method === 'POST').body;
      assert.equal(post.status, 'published');
      assert.deepEqual(post.template_data.schools, [SCHOOL]);
      assert.equal(post.template_data.schedules[0].start_date, '2026-04-01', '일정 날짜는 틀 자료에 저장');
      assert.equal(post.template_data.source_url, 'https://example.com/guide');
      assert.ok(!JSON.stringify(post).includes('031-000-0000'), '참고 글을 글에 저장함');
      const src = writes(log).find((l) => l.table === 'post_sources' && l.method === 'POST').body;
      assert.ok(src.ai_output.allowed.some((a) => a.fromReference === true), JSON.stringify(src.ai_output.allowed));
    });
  }

  await scenario('입시정보 360px 원장님: 목록 [직접 쓰기](#new)는 지금 글쓰기 화면 그대로', async () => {
    const page = await newPage(360, { height: HEIGHT });
    await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
    await page.goto(`${base}/admin/admission/`);
    const direct = page.getByRole('link', { name: '직접 쓰기' });
    assert.equal(await direct.getAttribute('href'), '#new');
    await direct.click();
    await page.getByLabel(/제목(?! 얹지)/).first().waitFor();
    assert.ok(page.url().endsWith('/admin/admission/#new'), page.url());
    assert.equal(await page.locator('[data-adm-fields]').count(), 0);
    await checkScreen(page, '입시정보 직접 쓰기 360', 360);
  });
}

// 혼자 돌릴 때(editor.e2e.mjs 밖)
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright');
  const { startPreview, supabaseRef } = await import('./mock.mjs');
  const ref = await supabaseRef();
  const server = await startPreview(Number(process.env.AI_MOCK_PORT ?? 0));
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
    await admissionWriteScenarios({ scenario, newPage, ref, base: server.base });
  } finally {
    await browser.close();
    server.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n입시정보 글 만들기 가짜 응답 시험: ${results.length - failed.length}/${results.length} 통과`);
  if (failed.length) process.exit(1);
}
