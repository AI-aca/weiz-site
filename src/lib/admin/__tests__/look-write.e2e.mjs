/**
 * 수업 살펴보기 AI 글 만들기(화면 P5 PR-2 — 계획서 Kc7Lq2Wx9Tn4Rb8 4 · 6절) 가짜 응답 시험.
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 실제 DB · 보관함 · AI 를 부르지 않는다(ai-write 응답은 mock.mjs functions).
 * 응답 모양은 supabase/functions/ai-write/handler.ts 머리말 "수업 살펴보기" 표 그대로.
 *
 * 1. 충분한 자료(360 · 1280): 만들기 → 글(통과) → 묶음 줄 작은 사진 · [참고] 안내 → [이 글 쓰기] → 미리보기 노란 확인 칸 → 확인 요청(post_sources 기록)
 * 2. 자료 적음 → 되묻기 → 답함(360 · 1280): 물음 상자(고르기 · 한 줄 답) · 답 전 [이 답으로 글 만들기] 막힘 · 나갈 때 한 번 알림 →
 *    answers 걸음(자료표 · 답) → 글 → 자료 줄 빼기 → 고칠 점 다시 만들기(again — 같은 답 · 뺀 줄 빼고)
 * 3. 모두 건너뛰기 → 짧은 글 안내
 * 4. 이름 확인: 물음 걸음의 자료표 이름 의심(name_suspects) → 답 전 막힘 → "이름 아님" → name_answers 로 다시 실음 → 글 쪽 이름 물음 → [이 글 쓰기]
 * 5. 짧음 경고(look_body_short) + 부른 뒤 사진 차례 바꿈 → [이미지 n] 이 같은 사진을 가리킴(#159)
 * 6. 걸림(불합격) → 다시 만들기 → 한도(ai_limit_post) → [AI 글 없이 직접 쓰기]
 * 7. 스위치 꺼짐(template_closed) · 함수 없음(404) · 옛 서버(약속 밖 응답) → 쉬운 말, 직접 써서 확인 요청까지(본문은 확인 요청 때만 필수)
 * 8. 새 글: 저장 전이면 먼저 임시저장(제목이 비면 "어떤 수업" 줄을 임시 제목으로) 뒤 post_id 로 부름
 * 9. 대표 사진(Item 147 후속 — cover_index): 대표가 비면 AI 가 고른 사진으로 지정 → 사진 칸 [대표로]로 바꾸면 다시 써도 그대로 ·
 *    저장된 글의 대표(cover_url)는 덮어쓰지 않음 · AI 는 한 번만
 * 10. 학습노트 및 우수일기(관리자 점검 1220 (가) 1 — 같은 길, 틀 study_note): 충분한 자료(360 · 1280) · 늦은 응답(되묻기 → 답) ·
 *     꺼짐 → 직접 쓰기 · 한도 실패 → 직접 쓰기로 계속 · 사진 0장 / 7장 → 처음부터 까닭 + [사진 올리러 가기] · 새 글(임시 제목 = 좋은 점 줄)
 * 11. 학습노트 학생 정보(PR #288 채점 B1): AI 글에 사진의 학교 · 반 · 등급 · 등수 → 화면 재검사가 걸림(서버가 통과시켜도) → [이 글 쓰기] 없음 ·
 *     [AI 글을 고쳐 쓰기]로 넣으면 그 문장을 고치기 전에는 확인 요청이 막힘 → 고치면 요청(360 · 1280) / 사람이 칸에 넣은 학교 · 반은 그대로 통과
 * 시험 글자에는 "[가짜]"를 붙인다. 캡처: reports/look-write/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, SLOW_MS, checkScreen, mock, slow } from './mock.mjs';
import { checkBar, request, stepNow, waitDrawn } from './write.e2e.mjs';
import { fakePhotos, passMask } from './photo-mask.e2e.mjs';
import { LOOK_TEXT, NOTE_TEXT } from '../ai-look.ts';
import { failText } from '../ai-write.ts';
import { LOOK_CONCEPT_TEXT } from '../editor/look-concept.ts';
import { WANT as MAKE_TEXT, assertFirstView, cap, directLanding, firstView } from './make-polish.mjs';

const OUT = path.join(ROOT, 'reports', 'look-write');
const STORE = 'https://fake.supabase.co/storage/v1/object/public/media/songdo/posts/2026/';
const u = (i, small = false) => `${STORE}${String(i).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}${small ? '.w800' : ''}.webp`;
const CHECKS = [1, 2, 3].map((i) => ({ url: u(i), faces: 1, boxes: 0, auto: 1, none: false }));
const IMAGES = [1, 2, 3].map((i) => ({ url: u(i), alt: '', width: 1600, height: 1200, thumb: u(i, true) }));

const CONCEPT = {
  title: '[가짜] 상태 변화란?',
  card: { kind: 'compare', left: { label: '[가짜] 얼음', line: '[가짜] 모양이 그대로' }, right: { label: '[가짜] 물', line: '[가짜] 그릇 모양을 따름' }, band: '[가짜] 열이 모습을 바꿉니다' },
  definition: '[가짜] 물질이 고체 · 액체 · 기체로 모습을 바꾸는 것을 상태 변화라고 합니다.',
  principle: '[가짜] 열을 받으면 알갱이 사이가 멀어집니다.',
  examples: ['[가짜] 젖은 빨래가 마릅니다.'],
  ai: true,
};
const FACTS = [
  { photo: 1, scene: '[가짜] 비커에 얼음을 담음', tools: ['비커'], printed: '', handwriting: '' },
  { photo: 2, scene: '[가짜] 얼음이 반쯤 녹음', tools: ['비커'], printed: '', handwriting: '' },
  { photo: 3, scene: '[가짜] 물이 끓음', tools: ['알코올램프'], printed: '', handwriting: '' },
];
const BODY = [
  '[가짜] 얼음이 물로 바뀌는 모습을 보았습니다.',
  '[이미지 1 2]\n[가짜] 비커에 얼음을 담고 녹는 모습을 지켜보았습니다.',
  '[이미지 3]\n[가짜] 물이 끓는 모습도 보았습니다.',
  '[가짜] 상태 변화를 눈으로 확인했습니다.',
].join('\n\n');
const QUESTIONS = [
  { id: 'q1', text: '[가짜] 학생들은 몇 학년인가요?', choices: ['초5', '초6'] },
  { id: 'q2', text: '[가짜] 실험 결과는 어땠나요?', choices: [] },
];

let runs = 900;
const common = (over = {}) => ({ run_id: (runs += 1), facts: FACTS, groups: [], dropped: [], tries_left: 2, masked: 0, mode: 'fake', asked_before: false, suspects: [], ...over });
export const draft = (over = {}) => ({
  ok: true,
  kind: 'draft',
  title: '[가짜] 얼음이 녹는 모습을 본 수업',
  summary: '[가짜] 얼음이 물로 바뀌는 모습을 보았습니다.',
  body: BODY,
  concept: CONCEPT,
  parts: {},
  evidence: [],
  allowed: [],
  checks: { passed: true, hits: [] },
  name_suspects: [],
  short: false,
  ...common(),
  ...over,
});
export const questions = (over = {}) => ({ ok: true, kind: 'questions', questions: QUESTIONS, name_suspects: [], ...common(), ...over });

export function lookRow(id, over = {}, data = {}) {
  return {
    id, type: 'story', center_id: 'songdo', category: '수업 살펴보기', title: '[가짜] 물의 상태 변화', summary: '', body: '', cover_url: null, images: IMAGES, attachments: [],
    pinned: false, consent_confirmed: false, status: 'draft', published_at: null, requested_at: null, requested_by: null, reviewed_at: null, return_reason: null,
    author_id: MANAGER.id, template: 'class_look',
    template_data: { lesson: '[가짜] 물의 상태 변화', subject: '과학', grade: '', activities: ['[가짜] 얼음 녹이기', '[가짜] 물 끓이기'], photo_checks: CHECKS, ...data },
    created_at: '2026-12-15T00:00:00Z', updated_at: '2026-12-15T01:00:00Z', ...over,
  };
}

const calls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-write').map((l) => l.body);
export async function fakeImages(page) {
  const { default: sharp } = await import('sharp');
  const tiny = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#7a8899' } }).webp().toBuffer();
  await page.route((url) => url.href.startsWith('https://fake.supabase.co/'), (r) => r.fulfill({ status: 200, contentType: 'image/webp', body: tiny }));
}
async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}
/** 저장한 글을 열어 주요 정보 → 만들기 걸음 */
export async function openMake(page, base, id) {
  await page.goto(`${base}/admin/write/?id=${id}`);
  await page.locator('[data-write-step="info"] [data-story-fields]').waitFor();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-look-make]').waitFor();
  assert.equal(await stepNow(page), 'make');
}
const make = (page) => page.locator('[data-action="ai-make"]').click();

export async function lookWriteScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });

  // 1. 충분한 자료
  for (const width of [360, 1280]) {
    await scenario(`수업 살펴보기 AI ${width}px 충분한 자료: 만들기 → 글(통과) → [이 글 쓰기] → [참고] 확인 → 확인 요청`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      await fakeImages(page);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(81)], post_sources: [] }, functions: { 'ai-write': () => draft() } });
      await openMake(page, base, 81);
      assert.equal(await page.locator('[data-look-thin]').isHidden(), true, '한 일이 있는데 "자료 적음" 줄');
      assert.match(await page.locator('[data-ai-intro]').innerText(), /3장/);
      await checkScreen(page, `만들기 ${width}`, width);
      await checkBar(page, `만들기 ${width}`, width, height);
      await shot(page, `make-${width}.png`);
      await make(page);
      await page.locator('[data-ai-result="passed"]').waitFor();
      const [first] = calls(log);
      assert.equal(first.template, 'class_look');
      assert.equal(first.step, 'first');
      assert.equal(first.post_id, 81);
      assert.deepEqual(first.data.photos, IMAGES.map((i) => i.url), '사진 주소는 posts.images 차례 그대로');
      assert.equal(first.data.facts, undefined);
      assert.deepEqual(first.data.activities, ['[가짜] 얼음 녹이기', '[가짜] 물 끓이기']);
      assert.equal(patches(log).length, 0, '저장한 글이면 다시 저장하지 않고 부른다');
      // 묶음 줄은 작은 사진 줄로(번호 대신 그림)
      assert.deepEqual(await page.locator('[data-look-group]').evaluateAll((els) => els.map((e) => [e.dataset.lookGroup, e.querySelectorAll('img').length])), [['1 2', 2], ['3', 1]]);
      await page.locator('[data-look-concept]').waitFor();
      assert.equal(await page.locator('[data-ai-tries]').getAttribute('data-ai-tries'), '2');
      await checkScreen(page, `만들기 결과 ${width}`, width);
      await checkBar(page, `만들기 결과 ${width}`, width, height);
      await shot(page, `result-passed-${width}.png`);
      await page.locator('[data-action="ai-use"]').click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').inputValue(), '[가짜] 얼음이 녹는 모습을 본 수업');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), BODY);
      assert.equal(await page.locator('[data-concept-check]').getAttribute('data-concept-state'), 'waiting', 'AI [참고]는 확인 필요(노란 칸)');
      await page.getByLabel('읽었고 맞습니다').check();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const saved = patches(log).at(-1).body;
      assert.equal(saved.body, BODY);
      assert.deepEqual(saved.template_data.concept, { ...CONCEPT, checked_by_teacher: true });
      const src = log.filter((l) => l.table === 'post_sources' && l.method !== 'GET').at(-1)?.body;
      assert.ok(src, 'post_sources 기록이 없습니다');
      assert.equal(src.input.template, 'class_look');
      assert.equal(src.ai_output.passed, true);
      assert.equal(src.ai_output.run_id, runs);
    });
  }

  // 2. 자료 적음 → 되묻기 → 답함
  for (const width of [360, 1280]) {
    await scenario(`수업 살펴보기 AI ${width}px 자료 적음 → 되묻기 → 답함 → 자료 줄 빼기 → 고칠 점 다시 만들기`, async () => {
      const height = 844;
      const dialogs = [];
      const page = await newPage(width, {
        height,
        onDialog: (d) => {
          dialogs.push(d.message());
          return d.message() === LOOK_TEXT.leave ? d.dismiss() : d.accept();
        },
      });
      await fakeImages(page);
      const answer = { first: questions(), answers: draft(), again: draft({ title: '[가짜] 다시 만든 제목', tries_left: 0 }) };
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(82, {}, { activities: [] })], post_sources: [] }, functions: { 'ai-write': (b) => answer[b.step] } });
      await openMake(page, base, 82);
      assert.equal(await page.locator('[data-look-thin]').isVisible(), true, '자료가 적은데 안내 줄이 없습니다');
      // 관리자 작은 고침 7: 안내 줄은 [AI 로 글 만들기] 단추보다 위(먼저 읽힘 — 읽는 순서 · 화면 위치 둘 다)
      const thinBox = await page.locator('[data-look-thin]').boundingBox();
      const makeBox = await page.locator('[data-ai-make]').boundingBox();
      assert.ok(thinBox && makeBox && thinBox.y + thinBox.height <= makeBox.y, `안내 줄이 단추 아래: ${JSON.stringify({ thinBox, makeBox })}`);
      assert.equal(await page.locator('[data-look-thin]').evaluate((el) => !!(el.compareDocumentPosition(document.querySelector('[data-ai-make]')) & Node.DOCUMENT_POSITION_FOLLOWING)), true);
      await make(page);
      await page.locator('[data-look-ask]').waitFor();
      await page.waitForFunction(() => document.activeElement?.hasAttribute('data-look-ask-title'));
      assert.equal(await page.locator('[data-look-q]').count(), 2);
      assert.equal(await page.locator('[data-ai-make]').count(), 0, '물음에 답하는 중에 [만들기] 단추');
      // 진한 단추는 상자 안 [이 답으로 글 만들기] 하나: 아래 [다음]은 옅은 단추 · 막힘 · 상자 안내를 까닭으로(자료로 만들기 [읽기]와 같음)
      assert.deepEqual(await page.locator('.adm-btn--primary:visible').evaluateAll((els) => els.map((e) => e.textContent)), [LOOK_TEXT.useAnswers], '되묻기 중 진한 단추가 둘 이상');
      const next = page.locator('[data-post-actions] [data-action="next"]');
      assert.equal(await next.isDisabled(), true, '되묻기 중 [다음]을 누를 수 있음');
      assert.equal(await next.getAttribute('aria-describedby'), 'look-ask-help');
      assert.match(await page.locator('#look-ask-help').innerText(), /모르면 건너뛰세요/);
      // 고르는 답이 없는 물음(q2)은 한 줄 칸이 처음부터 열림 · 고르는 답이 있는 물음(q1)은 그대로 [직접 한 줄로]
      assert.equal(await page.locator('[data-look-q="q2"] [data-look-own]').count(), 0, '고르는 답 0개 물음에 [직접 한 줄로]');
      assert.equal(await page.locator('[data-look-q="q2"] [data-look-own-input]').isVisible(), true);
      assert.equal(await page.locator('[data-look-q="q2"] [data-look-skip]').isVisible(), true);
      assert.equal(await page.locator('[data-look-q="q1"] [data-look-own]').count(), 1);
      assert.equal(await page.locator('[data-look-q="q1"] [data-look-own-input]').count(), 0);
      // 답 전 [이 답으로 글 만들기]: 막고 첫 물음으로
      await page.locator('[data-look-use]').click();
      await page.locator('[data-look-ask-error]:not([hidden])').waitFor();
      assert.equal(calls(log).length, 1);
      await checkScreen(page, `되묻기 ${width}`, width);
      await checkBar(page, `되묻기 ${width}`, width, height);
      await shot(page, `questions-${width}.png`);
      // 나갈 때 한 번 알림(취소하면 그대로)
      await page.getByRole('link', { name: '← 목록으로' }).click();
      assert.deepEqual(dialogs, [LOOK_TEXT.leave]);
      assert.equal(await stepNow(page), 'make');
      // q1 고르기, q2 한 줄 답
      await page.locator('[data-look-q="q1"] [data-look-choice="1"]').click();
      assert.equal(await page.locator('[data-look-q="q1"] [data-look-choice="1"]').getAttribute('aria-pressed'), 'true');
      await page.locator('[data-look-q="q2"] [data-look-own-input]').fill('[가짜] 얼음이 10분 만에 녹았다');
      assert.equal(await page.locator('[data-look-left]').innerText(), LOOK_TEXT.askLeft(0));
      await page.locator('[data-look-use]').click();
      await page.locator('[data-ai-result="passed"]').waitFor();
      // 상자가 닫히면 [다음]은 원래대로(진한 단추 · 누를 수 있음)
      assert.equal(await next.isDisabled(), false, '답한 뒤에도 [다음]이 막힘');
      assert.match(await next.getAttribute('class'), /adm-btn--primary/);
      assert.equal(await next.getAttribute('aria-describedby'), null);
      const second = calls(log)[1];
      assert.equal(second.step, 'answers');
      assert.deepEqual(second.data.facts, FACTS, '자료표를 그대로 돌려보낸다');
      assert.deepEqual(second.data.answers, [
        { id: 'q1', question: QUESTIONS[0].text, answer: '초6' },
        { id: 'q2', question: QUESTIONS[1].text, answer: '[가짜] 얼음이 10분 만에 녹았다' },
      ]);
      // 자료 줄 빼기 → 고칠 점 → 다시 만들기(again: 같은 답 · 뺀 줄 빼고)
      await page.locator('[data-look-facts] > summary').click();
      await page.locator('[data-look-fact-drop="2"]').click();
      assert.equal(await page.locator('[data-look-fact-drop="2"]').getAttribute('aria-pressed'), 'true');
      await page.locator('[data-field="again_reason"]').fill('[가짜] 끓는 장면은 빼 주세요');
      await page.locator('[data-ai-make="again"]').click();
      await page.locator('[data-ai-draft] dd', { hasText: '[가짜] 다시 만든 제목' }).waitFor();
      const third = calls(log)[2];
      assert.equal(third.step, 'again');
      assert.equal(third.again_reason, '[가짜] 끓는 장면은 빼 주세요');
      assert.deepEqual(third.data.facts, FACTS.slice(0, 2));
      assert.deepEqual(third.data.answers, second.data.answers, '물음 답을 again 에도 다시 보낸다');
      assert.equal(await page.locator('[data-ai-make]').count(), 0, '남은 횟수 0 인데 다시 만들기');
      await shot(page, `result-again-${width}.png`);
    });
  }

  // 2026-12-17: 연결의 공통 10초 제한이 서버 함수에도 걸려 [AI 로 글 만들기]가 10.0초에 끊기던 것(실제 화면 확인) — 되묻기 · 답 응답 둘 다 늦게
  await scenario(`수업 살펴보기 AI 360px 늦은 응답(${SLOW_MS / 1000}초씩): 되묻기 → 답 → 글을 끊지 않고 받는다`, async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const answer = { first: questions(), answers: draft() };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(83, {}, { activities: [] })], post_sources: [] }, functions: { 'ai-write': slow((b) => answer[b.step]) } });
    await openMake(page, base, 83);
    await make(page);
    await page.locator('[data-look-ask], [data-ai-result]').first().waitFor({ timeout: SLOW_MS + 20_000 });
    assert.equal(await page.locator('[data-ai-result]').count(), 0, '되묻기 대신 결과 상자(늦음 · 실패)가 보임');
    await page.locator('[data-look-q="q1"] [data-look-choice="1"]').click();
    await page.locator('[data-look-q="q2"] [data-look-own-input]').fill('[가짜] 얼음이 10분 만에 녹았다');
    await page.locator('[data-look-use]').click();
    await page.locator('[data-ai-result]').waitFor({ timeout: SLOW_MS + 20_000 });
    assert.equal(await page.locator('[data-ai-result]').getAttribute('data-ai-result'), 'passed', await page.locator('[data-ai-result]').innerText());
    assert.deepEqual(calls(log).map((b) => b.step), ['first', 'answers']);
    assert.equal(log.filter((l) => l.method === 'FN-ABORTED').length, 0, '화면이 서버 함수 요청을 먼저 끊음');
  });

  // 3. 모두 건너뛰기 → 짧은 글
  await scenario('수업 살펴보기 AI 360px 되묻기 모두 건너뛰기 → 짧은 글 안내', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const answer = { first: questions(), answers: draft({ short: true, short_message: '[가짜] 자료가 적어 짧게', concept: null }) };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(83, {}, { activities: [] })], post_sources: [] }, functions: { 'ai-write': (b) => answer[b.step] } });
    await openMake(page, base, 83);
    await make(page);
    await page.locator('[data-look-ask]').waitFor();
    // 하나만 건너뜀 → 건너뛴 곳 안내
    await page.locator('[data-look-q="q2"] [data-look-skip]').click();
    await page.locator('[data-look-skip-note]:not([hidden])').waitFor();
    assert.equal(await page.locator('[data-look-q="q2"] [data-look-own-input]').count(), 0, '건너뛴 물음에 한 줄 칸이 열려 있음');
    // 임시저장(바쁨 → 풀림) 뒤에도 [다음]은 막힌 채
    await page.locator('[data-post-actions] [data-action="draft"]').click();
    await page.waitForFunction(() => !document.querySelector('[data-post-actions] [data-action="draft"]')?.disabled);
    assert.equal(await page.locator('[data-post-actions] [data-action="next"]').isDisabled(), true, '임시저장 뒤 되묻기 중 [다음]이 풀림');
    await page.locator('[data-look-skipall]').click();
    await page.locator('[data-look-short]').waitFor();
    assert.equal(await page.locator('[data-post-actions] [data-action="next"]').isDisabled(), false, '모두 건너뛴 뒤에도 [다음]이 막힘');
    assert.deepEqual(calls(log)[1].data.answers.map((a) => a.answer), [null, null]);
    assert.equal(await page.locator('[data-look-concept]').count(), 0, '[참고]가 없는 글에 [참고] 안내');
    await checkScreen(page, '짧은 글 360', 360);
    await shot(page, 'result-short-360.png');
  });

  // 3-1. 긴 고르는 답(서버 한도 30자 — look-prompt.ts): 360 · 320 에서 두 줄이 되어도 글이 단추 테두리에 닿지 않는다(방문자 점검 1220 나-2 —
  //      전에는 높이 44px · 위아래 여백 0 이라 두 줄(39px)이 테두리와 2px 남짓). 한 줄 답은 44px 그대로
  for (const width of [360, 320]) {
    await scenario(`수업 살펴보기 AI ${width}px 되묻기: 30자 고르는 답은 두 줄이어도 단추 안 위아래 6px 이상 띄움 · 높이 44px 이상`, async () => {
      const page = await newPage(width);
      await fakeImages(page);
      const LONG = '[가짜] 비커 · 알코올램프 · 온도계 · 삼각플라스크';
      assert.ok(LONG.length >= 29 && LONG.length <= 30, `시험 답 길이 ${LONG.length}`);
      const first = questions({ questions: [{ id: 'q1', text: '[가짜] 어떤 도구를 썼나요?', choices: [LONG, '초5'] }] });
      await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(86, {}, { activities: [] })], post_sources: [] }, functions: { 'ai-write': () => first } });
      await openMake(page, base, 86);
      await make(page);
      await page.locator('[data-look-ask]').waitFor();
      const boxes = await page.locator('[data-look-q="q1"] .adm-look-q__choice').evaluateAll((els) =>
        els.map((el) => {
          const b = el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(el);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0);
          const top = Math.min(...rects.map((r) => r.top));
          const bottom = Math.max(...rects.map((r) => r.bottom));
          return { text: el.textContent, h: b.height, lines: new Set(rects.map((r) => Math.round(r.top))).size, gapTop: top - b.top, gapBottom: b.bottom - bottom };
        }),
      );
      const long = boxes.find((b) => b.text === LONG);
      assert.ok(long && long.lines >= 2, `${width}: 긴 답이 두 줄이 아님(시험 조건) ${JSON.stringify(long)}`);
      for (const b of boxes) {
        assert.ok(b.h >= 44, `${width}: 단추 높이 44px 미만 ${JSON.stringify(b)}`);
        assert.ok(b.gapTop >= 6 && b.gapBottom >= 6, `${width}: 글이 단추 테두리에 붙음 ${JSON.stringify(b)}`);
      }
      assert.equal(Math.round(boxes.find((b) => b.text === '초5').h), 44, `${width}: 한 줄 답 단추는 44px 그대로`);
      await checkScreen(page, `긴 고르는 답 ${width}`, width);
      await shot(page, `questions-long-choice-${width}.png`);
    });
  }

  // 4. 이름 확인(물음 걸음 자료표 의심 → 글 쪽 이름 물음)
  await scenario('수업 살펴보기 AI 360px 이름 확인: 자료표 이름 의심 → 답 전 막힘 → "이름 아님" 실어 보냄 → 글 이름 물음 → [이 글 쓰기]', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const facts = [{ ...FACTS[0], scene: '[가짜] 가온이가 비커에 얼음을 담음' }, FACTS[1], FACTS[2]];
    const sentence = '[가짜] 다온이 비커를 들었습니다.';
    const answer = {
      first: questions({ facts, name_suspects: [{ field: 'fact', where: 'facts', item: 0, word: '가온이' }] }),
      answers: {
        ok: false, reason: 'confirm', code: 'name_confirm', message: '[가짜] 이름 확인', kind: 'draft',
        draft: { title: '[가짜] 얼음 수업', summary: '', body: `${sentence}\n\n[이미지 1 2 3]`, concept: null, parts: {} },
        hits: [{ rule: 'name_suspect', field: 'body', where: 'step1', sentence, match: '다온', why: '[가짜] 이름일 수 있음' }],
        warns: [], name_suspects: [{ field: 'body', where: 'step1', word: '다온' }], evidence: [], allowed: [], short: false, ...common({ facts }),
      },
    };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(84)], post_sources: [] }, functions: { 'ai-write': (b) => answer[b.step] } });
    await openMake(page, base, 84);
    await make(page);
    await page.locator('[data-look-ask]').waitFor();
    // 자료표의 이름 의심은 물음 상자 위 이름 물음 상자로
    await page.locator('[data-ai-ask="input"] [data-ai-ask-item="가온이"]').waitFor();
    await page.locator('[data-look-q="q1"] [data-look-choice="0"]').click();
    await page.locator('[data-look-q="q2"] [data-look-skip]').click();
    await page.locator('[data-look-use]').click();
    await page.locator('[data-ai-ask-first]').waitFor();
    assert.equal(calls(log).length, 1, '이름 물음에 답하기 전에 보냄');
    await checkScreen(page, '되묻기 이름 물음 360', 360);
    await shot(page, 'questions-names-360.png');
    await page.locator('[data-ai-ask-item="가온이"] [data-action="ask-no"]').click();
    // 완료 줄은 이 걸음의 단추 이름으로(#178 채점 권고 1)
    assert.equal(await page.locator('[data-ai-ask="input"] [data-ai-ask-left]').innerText(), LOOK_TEXT.nameDoneAnswers);
    assert.match(await page.locator('[data-look-ask] .adm-help').first().innerText(), /새로 고침하면 고른 답이 사라집니다/);
    await page.locator('[data-look-use]').click();
    await page.locator('[data-ai-result="names"]').waitFor();
    const sent = calls(log)[1];
    assert.equal(sent.step, 'answers');
    assert.deepEqual(sent.name_answers, { names: [], not_names: ['가온이'] }, '"이름 아님" 답을 다음 걸음에 다시 실어 보낸다');
    // 글 쪽 이름 물음: 답 전에는 [이 글 쓰기]가 물음으로 보낸다
    await page.locator('[data-look-names]').waitFor();
    await page.locator('[data-action="ai-use"]').click();
    assert.equal(await stepNow(page), 'make');
    await shot(page, 'result-names-360.png');
    await page.locator('[data-ai-ask="output"] [data-action="ask-no"]').click();
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.match(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), /다온이 비커를/);
  });

  // 5. 짧음 경고 + 부른 뒤 사진 차례 바꿈
  await scenario('수업 살펴보기 AI 1280px 짧음 경고 · 부른 뒤 사진 차례를 바꿔도 [이미지 n] 이 같은 사진(#159)', async () => {
    const page = await newPage(1280);
    await fakeImages(page);
    const res = draft({ concept: null, checks: { passed: true, hits: [{ rule: 'look_body_short', field: 'body', where: 'body', sentence: '', match: '180자', why: '' }] } });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(85)], post_sources: [] }, functions: { 'ai-write': () => res } });
    await openMake(page, base, 85);
    await make(page);
    await page.locator('[data-look-body-short="180자"]').waitFor();
    await shot(page, 'result-body-short-1280.png');
    // 주요 정보로 돌아가 3번 사진을 한 칸 앞으로(a b c → a c b)
    await page.getByRole('button', { name: '이전', exact: true }).click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByRole('button', { name: '3번 사진 위로' }).click();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.deepEqual(await page.locator('[data-look-group]').evaluateAll((els) => els.map((e) => e.dataset.lookGroup)), ['1 3', '2'], '결과 칸 사진 줄도 지금 차례로');
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    const body = await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue();
    assert.ok(body.includes('[이미지 1 3]\n[가짜] 비커에'), body);
    assert.ok(body.includes('[이미지 2]\n[가짜] 물이 끓는'), body);
  });

  // 6. 걸림 → 다시 만들기 → 한도
  await scenario('수업 살펴보기 AI 360px 걸림(불합격) → 다시 만들기 → 한도 → 직접 쓰기로 계속', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const rejected = {
      ok: false, reason: 'rejected', kind: 'draft', draft: { title: '[가짜] 3번 해 본 수업', summary: '', body: BODY, concept: null, parts: {} },
      hits: [{ rule: 'digit', field: 'title', where: 'title', sentence: '[가짜] 3번 해 본 수업', match: '3', why: '[가짜] 근거 없는 숫자' }], warns: [], evidence: [], allowed: [], name_suspects: [], short: false, ...common(),
    };
    const answer = { first: rejected, again: { http: 429, body: { ok: false, reason: 'limit_ours', code: 'ai_limit_post', message: '[가짜] 한도', run_id: null, tries_left: 0 } } };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(86)], post_sources: [] }, functions: { 'ai-write': (b) => answer[b.step] } });
    await openMake(page, base, 86);
    await make(page);
    await page.locator('[data-ai-result="rejected"]').waitFor();
    await page.locator('[data-ai-hit="digit"]').waitFor();
    assert.equal(await page.locator('[data-action="ai-fix"]').count(), 1);
    await checkScreen(page, '걸림 360', 360);
    await shot(page, 'result-rejected-360.png');
    await page.locator('[data-ai-make="again"]').click();
    await page.locator('[data-ai-result="failed-limit_ours"]').waitFor();
    assert.equal(calls(log).length, 2);
    assert.equal(await page.locator('[data-ai-make]').count(), 0, '한도인데 다시 만들기');
    assert.equal(await page.locator('[data-ai-fail]').innerText(), failText({ reason: 'limit_ours', code: 'ai_limit_post' }), '한도 쉬운 말');
    await shot(page, 'result-limit-360.png');
    await page.locator('[data-ai-direct-row] [data-action="ai-direct"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-field') === 'body');
  });

  // 7. 꺼짐 · 함수 없음 · 옛 서버 → 직접 써서 확인 요청
  const offCases = [
    { label: '스위치 꺼짐', fn: () => ({ http: 503, body: { ok: false, reason: 'off', code: 'template_closed', message: '[가짜] 닫힘', run_id: null } }), want: 'failed-off', retry: false },
    { label: '함수 없음(404)', fn: null, want: 'failed-off', retry: false },
    { label: '옛 서버(약속 밖 응답)', fn: () => ({ ok: true, title: '[가짜] 옛 모양', summary: '', body: '[가짜] 옛 본문', checks: { passed: true, hits: [] }, run_id: 1 }), want: 'failed-error', retry: true },
  ];
  for (const c of offCases) {
    await scenario(`수업 살펴보기 AI 360px ${c.label} → 쉬운 말 · 직접 써서 확인 요청(본문은 확인 요청 때만 필수)`, async () => {
      const page = await newPage(360);
      await fakeImages(page);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(87)], post_sources: [] }, functions: c.fn ? { 'ai-write': c.fn } : {} });
      await openMake(page, base, 87);
      await make(page);
      await page.locator(`[data-ai-result="${c.want}"]`).waitFor();
      assert.equal(await page.locator('[data-ai-make]').count(), c.retry ? 1 : 0);
      assert.equal(await page.locator('[data-ai-owner]').count(), 0, '운영실에게 원장님 줄');
      if (c.label === '스위치 꺼짐') {
        await checkScreen(page, '꺼짐 360', 360);
        await shot(page, 'result-off-360.png');
      }
      // 본문이 비어도 미리보기까지는 간다 → [다음]에서 본문 필수
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.getByText('본문을 적으세요.').first().waitFor();
      assert.equal(await stepNow(page), 'preview');
      await page.locator('[data-write-step="preview"] [data-field="body"]').fill('[가짜] 직접 쓴 본문입니다.\n\n[이미지 1 2 3]');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      assert.equal(patches(log).at(-1).body.body, '[가짜] 직접 쓴 본문입니다.\n\n[이미지 1 2 3]');
      assert.equal(log.filter((l) => l.table === 'post_sources' && l.method !== 'GET').length, 0, 'AI 글을 쓰지 않았는데 post_sources 기록');
    });
  }

  // 7-2. 사진이 모자람(관리자 점검 1220 (가) 8): 만들기 걸음이 처음부터 까닭 + [사진 올리러 가기] — [AI 로 글 만들기]는 없다
  for (const n of [0, 2]) {
    for (const width of n ? [360] : [360, 1280]) {
      await scenario(`수업 살펴보기 AI ${width}px 점검1220 가-8 사진 ${n}장: 만들기 걸음이 처음부터 "3장 이상 올려야" + [사진 올리러 가기] · [AI 로 글 만들기] 없음 · 직접 쓰기는 그대로`, async () => {
        const page = await newPage(width);
        await fakeImages(page);
        const row = lookRow(88, { images: IMAGES.slice(0, n) }, { photo_checks: CHECKS.slice(0, n) });
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] }, functions: { 'ai-write': () => draft() } });
        await openMake(page, base, 88);
        const few = page.locator(`[data-look-make] [data-look-few="${n}"]`);
        assert.equal(await few.isVisible(), true, '모자란 까닭 줄이 없습니다');
        assert.equal((await few.locator('p').textContent()).trim(), LOOK_TEXT.needPhotos(n));
        assert.match(LOOK_TEXT.needPhotos(n), /^수업 사진을 3장 이상 올려야 AI 로 만들 수 있습니다\./);
        assert.equal(await page.locator('[data-action="ai-make"]').count(), 0, '[AI 로 글 만들기]가 보입니다');
        assert.equal(await page.locator('[data-ai-intro]').count(), 0, '"사진 n장으로 글을 만듭니다"가 보입니다');
        assert.equal(await page.locator('[data-action="ai-direct"]').isVisible(), true, '[직접 쓰기]가 없습니다');
        await checkScreen(page, `가-8 사진 ${n}장 ${width}`, width);
        await shot(page, `make-few-photos-${n}-${width}.png`);
        await page.getByRole('button', { name: LOOK_TEXT.goPhotos }).click();
        await page.locator('[data-write-step="info"]').waitFor();
        assert.equal(await stepNow(page), 'info');
        assert.equal(await page.evaluate(() => !!document.activeElement?.closest('[data-photos]')), true, '사진 칸으로 가지 않았습니다');
        assert.equal(calls(log).length, 0, 'AI 를 불렀습니다');
      });
    }
  }

  // 8. 새 글: 먼저 임시저장(임시 제목) 뒤 부름
  await scenario('수업 살펴보기 AI 360px 새 글: 만들기를 누르면 먼저 임시저장(제목이 비면 "어떤 수업" 줄) → post_id 로 부름 → [이 글 쓰기]는 묻지 않고 바꿈', async () => {
    const dialogs = [];
    const page = await newPage(360, { onDialog: (d) => (dialogs.push(d.message()), d.accept()) });
    const fx = await fakePhotos();
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-write': () => draft() } });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-template="class_look"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-fact="lesson"] [data-fact-input]').fill('[가짜] 새 글 수업');
    await passMask(page, [fx.four, fx.empty, fx.back]);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-look-make]').waitFor();
    await make(page);
    await page.locator('[data-ai-result="passed"]').waitFor();
    const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(post.status, 'draft');
    assert.equal(post.title, '[가짜] 새 글 수업', '임시 제목 = 어떤 수업 줄');
    const [call] = calls(log);
    assert.equal(call.post_id, 501);
    assert.equal(call.data.photos.length, 3);
    assert.deepEqual(call.data.photos, post.images.map((i) => i.url));
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.deepEqual(dialogs, [], '임시 제목뿐인데 바꿀지 물음');
    assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').inputValue(), '[가짜] 얼음이 녹는 모습을 본 수업');
  });

  // 9. 대표 사진 자동 선정(Item 147 후속, 원장님 2026-12-17)
  await scenario('수업 살펴보기 AI 360px 대표 사진: 비면 AI 가 고른 사진(cover_index) → 사진 칸 [대표로]로 바꾸면 그대로 · 저장된 대표는 덮어쓰지 않음', async () => {
    const page = await newPage(360, { onDialog: (d) => d.accept() });
    await fakeImages(page);
    const res = draft({ concept: null, cover_index: 2 });
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(86), lookRow(87, { cover_url: u(3) })], post_sources: [] }, functions: { 'ai-write': () => res } });
    const coverAt = () => page.locator('[data-write-step="info"] .adm-photo').evaluateAll((els) => els.flatMap((e, i) => (e.classList.contains('adm-photo--cover') ? [i + 1] : [])));
    const back = async (to) => {
      await page.getByRole('button', { name: '이전', exact: true }).click();
      await page.locator(`[data-write-step="${to}"]`).waitFor();
    };
    // (가) 대표가 빈 글: 결과 칸에 AI 가 고른 2번 → [이 글 쓰기] → 사진 칸 대표 2번
    await openMake(page, base, 86);
    await make(page);
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.equal(await page.locator('[data-look-cover]').getAttribute('data-look-cover'), '2');
    assert.equal(await page.locator('[data-look-cover] img').getAttribute('src'), u(2, true));
    await checkScreen(page, '대표 사진 결과 360', 360);
    await shot(page, 'result-cover-360.png');
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await back('make');
    await back('info');
    assert.deepEqual(await coverAt(), [2], 'AI 가 고른 사진이 대표');
    // 사람이 3번을 [대표로] → 다시 [이 글 쓰기]를 눌러도 3번 그대로
    await page.locator('[data-write-step="info"] .adm-photo').nth(2).locator('[data-cover]').click();
    assert.deepEqual(await coverAt(), [3]);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.equal(await page.locator('[data-look-cover]').getAttribute('data-look-cover'), 'keep');
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await request(page);
    assert.equal(patches(log).at(-1).body.cover_url, u(3), '사람이 고른 대표');
    assert.equal(calls(log).length, 1, 'AI 는 한 번만 부른다');
    // (나) 저장된 대표(3번)가 있는 글: AI 가 2번을 골라도 그대로
    await openMake(page, base, 87);
    await make(page);
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.equal(await page.locator('[data-look-cover]').getAttribute('data-look-cover'), 'keep');
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await request(page);
    const saved = patches(log).at(-1).body;
    assert.equal(saved.cover_url, u(3), '저장된 대표를 덮어쓰지 않는다');
  });

  // 10. 학습노트 및 우수일기(관리자 점검 1220 (가) 1): 수업 살펴보기와 같은 길 — 틀만 study_note, [참고] 없음, 사진 1~6장
  const NOTE_IMAGES = IMAGES.slice(0, 2);
  const NOTE_CHECKS = CHECKS.slice(0, 2);
  const NOTE_DATA = { strength: '[가짜] 개념을 색으로 나눠 정리', subject: '수학', unit: '[가짜] 일차방정식', practice: ['[가짜] 색펜 두 개로 나누기'] };
  const NOTE_BODY = ['[가짜] 일차방정식 풀이 순서를 노트에 정리했습니다.', '[이미지 1 2]\n[가짜] 개념은 파란색, 예제는 빨간색으로 나눴습니다.', '[가짜] 집에서는 색펜 두 개로 나눠 적어 보세요.'].join('\n\n');
  const noteDraft = (over = {}) => draft({ title: '[가짜] 색으로 나눈 일차방정식 노트', summary: '[가짜] 풀이 순서를 색으로 나눠 정리한 노트입니다.', body: NOTE_BODY, concept: null, cover_index: 1, ...over });
  const noteRow = (id, over = {}, data = {}) =>
    lookRow(id, { category: '학습노트 및 우수일기', title: '[가짜] 일차방정식 노트', template: 'study_note', images: NOTE_IMAGES, ...over }, { lesson: undefined, grade: undefined, activities: undefined, ...NOTE_DATA, photo_checks: NOTE_CHECKS, ...data });
  for (const width of [360, 1280]) {
    await scenario(`학습노트 AI ${width}px 점검1220 가-1 충분한 자료: 만들기 → 글(통과) → [이 글 쓰기] → 확인 요청(post_sources study_note)`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      await fakeImages(page);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [noteRow(91)], post_sources: [] }, functions: { 'ai-write': () => noteDraft() } });
      await openMake(page, base, 91);
      assert.equal((await page.locator('[data-ai-intro]').textContent()).trim(), NOTE_TEXT.intro(2, 1));
      assert.equal(await page.locator('[data-look-few]').count(), 0);
      await checkScreen(page, `학습노트 만들기 ${width}`, width);
      await checkBar(page, `학습노트 만들기 ${width}`, width, height);
      await shot(page, `note-make-${width}.png`);
      await make(page);
      await page.locator('[data-ai-result="passed"]').waitFor();
      const [first] = calls(log);
      assert.equal(first.template, 'study_note');
      assert.equal(first.step, 'first');
      assert.equal(first.post_id, 91);
      assert.deepEqual(first.data, { strength: NOTE_DATA.strength, subject: '수학', unit: NOTE_DATA.unit, practice: NOTE_DATA.practice, photos: NOTE_IMAGES.map((i) => i.url) });
      assert.equal(await page.locator('[data-look-concept]').count(), 0, '학습노트에 [참고] 안내');
      await checkScreen(page, `학습노트 결과 ${width}`, width);
      await shot(page, `note-result-${width}.png`);
      await page.locator('[data-action="ai-use"]').click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').inputValue(), '[가짜] 색으로 나눈 일차방정식 노트');
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), NOTE_BODY);
      assert.equal(await page.locator('[data-concept-check]').count(), 0);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const saved = patches(log).at(-1).body;
      assert.equal(saved.body, NOTE_BODY);
      assert.equal(saved.template_data.concept, undefined);
      assert.equal(saved.template_data.strength, NOTE_DATA.strength);
      const src = log.filter((l) => l.table === 'post_sources' && l.method !== 'GET').at(-1)?.body;
      assert.ok(src, 'post_sources 기록이 없습니다');
      assert.equal(src.input.template, 'study_note');
      assert.equal(src.input.data.strength, NOTE_DATA.strength);
      assert.equal(src.ai_output.passed, true);
    });
  }

  // 11. 되돌리기 확인 창(초안 보고 알려진 한계): 실제로 되돌리는 것만 — 수업 살펴보기 [참고] · AI 가 고른 대표 사진(아직 대표일 때만), 학습노트는 대표 사진만
  const undoCoverAt = (page) => page.locator('[data-write-step="info"] .adm-photo').evaluateAll((els) => els.flatMap((e, i) => (e.classList.contains('adm-photo--cover') ? [i + 1] : [])));
  /** 미리보기 [AI 글 넣기 전으로 되돌리기]를 눌러 확인 창 글을 받는다 */
  const undoDialog = async (page, dialogs, name) => {
    const undo = page.getByRole('button', { name: MAKE_TEXT.undo });
    assert.equal(await undo.count(), 1, '되돌리기 단추 없음');
    await undo.scrollIntoViewIfNeeded();
    if (name) await shot(page, name);
    const n = dialogs.length;
    await undo.click();
    await page.locator('[data-ai-undone]').waitFor();
    assert.equal(dialogs.length, n + 1, '되돌리기 확인 창이 한 번 떠야');
    return dialogs.at(-1);
  };
  const toInfo = async (page) => {
    for (const to of ['make', 'info']) {
      await page.getByRole('button', { name: '이전', exact: true }).click();
      await page.locator(`[data-write-step="${to}"]`).waitFor();
    }
  };
  for (const width of [360, 1280]) {
    await scenario(`수업 살펴보기 AI ${width}px 되돌리기 확인 창: [이 글 쓰기]가 [참고] · 대표 사진(2번)을 넣음 → 확인 창이 [참고] · AI 가 고른 대표 사진도 되돌린다고 말함 → 실제로 [참고] · 대표가 넣기 전으로`, async () => {
      const dialogs = [];
      const page = await newPage(width, { height: 844, onDialog: (d) => (dialogs.push(d.message()), d.accept()) });
      await fakeImages(page);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(88)], post_sources: [] }, functions: { 'ai-write': () => draft({ cover_index: 2 }) } });
      await openMake(page, base, 88);
      await make(page);
      await page.locator('[data-ai-result="passed"]').waitFor();
      await page.locator('[data-action="ai-use"]').click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      assert.equal(await page.locator('[data-concept-check]').count(), 1, 'AI [참고]가 들어감');
      const ask = await undoDialog(page, dialogs, `undo-ask-look-${width}.png`);
      assert.match(ask, /제목 · 요약 · 본문 · \[참고\]로 되돌릴까요\?/, `${width}: 확인 창에 [참고]`);
      assert.match(ask, /AI 가 고른 대표 사진도 넣기 전으로 돌아갑니다/, `${width}: 확인 창에 대표 사진`);
      assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').inputValue(), '[가짜] 물의 상태 변화');
      assert.equal(await page.locator('[data-concept-check]').count(), 0, '[참고]도 넣기 전(없음)으로');
      await checkScreen(page, `되돌린 뒤 ${width}`, width);
      await shot(page, `undo-done-look-${width}.png`);
      await toInfo(page);
      assert.deepEqual(await undoCoverAt(page), [], '대표도 넣기 전(없음)으로');
    });
  }
  await scenario('수업 살펴보기 AI 360px 되돌리기 확인 창: [이 글 쓰기] 뒤 사람이 3번을 [대표로] → 확인 창은 대표 사진을 말하지 않음 · 대표 3번 그대로', async () => {
    const dialogs = [];
    const page = await newPage(360, { onDialog: (d) => (dialogs.push(d.message()), d.accept()) });
    await fakeImages(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(89)], post_sources: [] }, functions: { 'ai-write': () => draft({ cover_index: 2 }) } });
    await openMake(page, base, 89);
    await make(page);
    await page.locator('[data-ai-result="passed"]').waitFor();
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await toInfo(page);
    assert.deepEqual(await undoCoverAt(page), [2], 'AI 가 고른 사진이 대표');
    await page.locator('[data-write-step="info"] .adm-photo').nth(2).locator('[data-cover]').click();
    assert.deepEqual(await undoCoverAt(page), [3]);
    // 만들기 걸음에서 [이 글 쓰기]를 다시 누르지 않고 [다음]으로 미리보기까지(되돌리기는 처음 넣은 글 기준)
    for (const to of ['make', 'preview']) {
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator(`[data-write-step="${to}"]`).waitFor();
    }
    const ask = await undoDialog(page, dialogs, 'undo-ask-look-kept-360.png');
    assert.match(ask, /· \[참고\]로 되돌릴까요\?/);
    assert.doesNotMatch(ask, /대표 사진/, '사람이 바꾼 대표는 되돌리지 않으니 말하지 않는다');
    await toInfo(page);
    assert.deepEqual(await undoCoverAt(page), [3], '사람이 고른 대표 그대로');
  });
  await scenario('학습노트 AI 360px 되돌리기 확인 창: [참고] 말 없이 AI 가 고른 대표 사진만', async () => {
    const dialogs = [];
    const page = await newPage(360, { onDialog: (d) => (dialogs.push(d.message()), d.accept()) });
    await fakeImages(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [noteRow(92)], post_sources: [] }, functions: { 'ai-write': () => noteDraft({ cover_index: 2 }) } });
    await openMake(page, base, 92);
    await make(page);
    await page.locator('[data-ai-result="passed"]').waitFor();
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    const ask = await undoDialog(page, dialogs, 'undo-ask-note-360.png');
    assert.doesNotMatch(ask, /\[참고\]/, '학습노트에 [참고] 말');
    assert.match(ask, /제목 · 요약 · 본문으로 되돌릴까요\? AI 가 고른 대표 사진도 넣기 전으로 돌아갑니다\. 제목 · 요약 · 본문에서/);
    await toInfo(page);
    assert.deepEqual(await undoCoverAt(page), [], '대표도 넣기 전(없음)으로');
  });

  await scenario(`학습노트 AI 360px 점검1220 가-1 늦은 응답(${SLOW_MS / 1000}초씩): 되묻기 → 답 → 글을 끊지 않고 받는다`, async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const answer = { first: questions(), answers: noteDraft() };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [noteRow(92, {}, { practice: [] })], post_sources: [] }, functions: { 'ai-write': slow((b) => answer[b.step]) } });
    await openMake(page, base, 92);
    assert.equal(await page.locator('[data-look-thin]').isVisible(), true, '자료가 적은데 안내 줄이 없습니다');
    assert.equal((await page.locator('[data-look-thin]').textContent()).trim(), NOTE_TEXT.thin);
    await make(page);
    await page.locator('[data-look-ask], [data-ai-result]').first().waitFor({ timeout: SLOW_MS + 20_000 });
    assert.equal(await page.locator('[data-ai-result]').count(), 0, '되묻기 대신 결과 상자(늦음 · 실패)가 보임');
    assert.equal((await page.locator('[data-ai-busy]').textContent()).trim(), NOTE_TEXT.busy);
    await page.locator('[data-look-q="q1"] [data-look-choice="1"]').click();
    await page.locator('[data-look-q="q2"] [data-look-skip]').click();
    await page.locator('[data-look-use]').click();
    await page.locator('[data-ai-result]').waitFor({ timeout: SLOW_MS + 20_000 });
    assert.equal(await page.locator('[data-ai-result]').getAttribute('data-ai-result'), 'passed', await page.locator('[data-ai-result]').innerText());
    assert.deepEqual(calls(log).map((b) => [b.template, b.step]), [['study_note', 'first'], ['study_note', 'answers']]);
    assert.deepEqual(calls(log)[1].data.answers.map((a) => a.answer), ['초6', null]);
    assert.equal(log.filter((l) => l.method === 'FN-ABORTED').length, 0, '화면이 서버 함수 요청을 먼저 끊음');
  });

  const noteFails = [
    { label: '스위치 꺼짐(기본 닫힘)', fn: () => ({ http: 503, body: { ok: false, reason: 'off', code: 'template_closed', message: '[가짜] 닫힘', run_id: null } }), want: 'failed-off' },
    { label: '한도(구글)', fn: () => ({ http: 429, body: { ok: false, reason: 'limit_google', code: 'ai_limit_google', message: '[가짜] 한도', run_id: 5, tries_left: 2 } }), want: 'failed-limit_google' },
  ];
  for (const c of noteFails) {
    await scenario(`학습노트 AI 360px 점검1220 가-1 ${c.label} → 쉬운 말 · [AI 글 없이 직접 쓰기] → 직접 써서 확인 요청`, async () => {
      const page = await newPage(360);
      await fakeImages(page);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [noteRow(93)], post_sources: [] }, functions: { 'ai-write': c.fn } });
      await openMake(page, base, 93);
      await make(page);
      await page.locator(`[data-ai-result="${c.want}"]`).waitFor();
      await shot(page, `note-${c.want}-360.png`);
      await page.locator('[data-ai-direct-row] [data-action="ai-direct"]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-field') === 'body');
      await page.locator('[data-write-step="info"] [data-field="body"]').fill('[가짜] 직접 쓴 노트 글입니다.\n\n[이미지 1 2]');
      // 본문을 직접 썼으면 만들기 걸음을 건너뛰고 미리보기로(PR #288 채점 감점 — 직접 쓰기 걸음 수 그대로)
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.equal(await page.locator('[data-look-make]').count(), 0);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      assert.equal(patches(log).at(-1).body.body, '[가짜] 직접 쓴 노트 글입니다.\n\n[이미지 1 2]');
      assert.equal(log.filter((l) => l.table === 'post_sources' && l.method !== 'GET').length, 0, 'AI 글을 쓰지 않았는데 post_sources 기록');
    });
  }

  for (const n of [0, 7]) {
    for (const width of n ? [360] : [360, 1280]) {
      await scenario(`학습노트 AI ${width}px 점검1220 가-1 사진 ${n}장: 만들기 걸음이 처음부터 까닭 + [사진 올리러 가기] · [AI 로 글 만들기] 없음`, async () => {
        const page = await newPage(width);
        await fakeImages(page);
        const imgs = Array.from({ length: n }, (_, i) => ({ url: u(i + 1), alt: '', width: 1600, height: 1200, thumb: u(i + 1, true) }));
        const checks = imgs.map((i) => ({ url: i.url, faces: 0, boxes: 0, auto: 0, none: true }));
        const row = noteRow(94, { images: imgs }, { photo_checks: checks });
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] }, functions: { 'ai-write': () => noteDraft() } });
        await openMake(page, base, 94);
        const few = page.locator(`[data-look-make] [data-look-few="${n}"]`);
        assert.equal(await few.isVisible(), true, '까닭 줄이 없습니다');
        assert.equal((await few.locator('p').textContent()).trim(), NOTE_TEXT.needPhotos(n));
        assert.equal(await page.locator('[data-action="ai-make"]').count(), 0, '[AI 로 글 만들기]가 보입니다');
        assert.equal(await page.locator('[data-action="ai-direct"]').isVisible(), true, '[직접 쓰기]가 없습니다');
        await checkScreen(page, `학습노트 사진 ${n}장 ${width}`, width);
        await shot(page, `note-few-photos-${n}-${width}.png`);
        await page.getByRole('button', { name: LOOK_TEXT.goPhotos }).click();
        await page.locator('[data-write-step="info"]').waitFor();
        assert.equal(await page.evaluate(() => !!document.activeElement?.closest('[data-photos]')), true, '사진 칸으로 가지 않았습니다');
        assert.equal(calls(log).length, 0, 'AI 를 불렀습니다');
      });
    }
  }

  // 11. 학습노트 학생 정보(PR #288 채점 B1)
  const SCHOOL_LINE = '한빛중 3반 학생이 단원 평가에서 A+ 등급과 반 2등을 받은 노트입니다.';
  const SCHOOL_BODY = ['[가짜] 일차방정식 풀이 순서를 노트에 정리했습니다.', `[이미지 1 2]\n${SCHOOL_LINE}`, '[가짜] 집에서는 색펜 두 개로 나눠 적어 보세요.'].join('\n\n');
  const LEFT_BLOCKED = (act) => `AI 초안에서 자동 검사에 걸린 문장이 고치지 않은 채 남아 있어 ${act}하지 않았습니다. 위 "AI 초안에서 걸렸던 문장" 목록의 문장을 고치거나 지운 뒤 다시 누르세요.`;
  for (const width of [360, 1280]) {
    await scenario(`학습노트 AI ${width}px 채점288 B1 사진의 학교 · 반 · 등급 · 등수를 옮긴 글: 화면 재검사 걸림 → [AI 글을 고쳐 쓰기] → 고치기 전 확인 요청 막힘(한 문장은 한 줄 · 위 목록 안내) → 조사 하나만 고쳐도 막힘 → 낱말을 지우면 요청`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      await fakeImages(page);
      // 서버가 통과시킨 응답(옛 서버 · 서버 규칙을 피한 꼴)이어도 화면이 같은 규칙으로 다시 본다
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [noteRow(95)], post_sources: [] }, functions: { 'ai-write': () => noteDraft({ body: SCHOOL_BODY }) } });
      await openMake(page, base, 95);
      await make(page);
      await page.locator('[data-ai-result="rejected"]').waitFor();
      assert.deepEqual(await page.locator('[data-ai-hit]').evaluateAll((els) => els.map((e) => e.dataset.aiHit)), ['note_school', 'note_class', 'note_grade', 'note_grade', 'note_score']);
      const first = (await page.locator('[data-ai-hit="note_school"]').textContent()).trim();
      assert.equal(first, `본문 · 학교 이름: "한빛중" — 학교 이름은 글에 쓰지 않습니다. 노트 사진에 보여도 옮기지 않습니다. 이 부분을 지워 주세요. 문장: "${SCHOOL_LINE}"`);
      assert.equal(await page.locator('[data-action="ai-use"]').count(), 0, '걸린 글에 [이 글 쓰기]');
      await checkScreen(page, `학습노트 학생 정보 걸림 ${width}`, width);
      await shot(page, `note-school-rejected-${width}.png`);
      await page.getByRole('button', { name: 'AI 글을 고쳐 쓰기' }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      const item = page.locator('[data-check-kind="ai-left"]');
      await item.waitFor();
      assert.equal(await item.getAttribute('data-state'), 'bad');
      // 재채점 권고 1: 같은 문장에 걸린 다섯 곳은 한 줄(문장은 한 번) · 막음 문구의 목록은 문구보다 위에 있다
      assert.equal(await item.getAttribute('data-ai-left-count'), '1');
      assert.equal((await item.locator('.adm-progress__t').textContent()).trim(), 'AI 초안에서 걸렸던 문장 1곳이 그대로 남음');
      const rows = item.locator('[data-ai-left]');
      assert.equal(await rows.count(), 1);
      assert.equal(await rows.first().getAttribute('data-ai-left'), 'note_school note_class note_grade note_score');
      assert.equal((await rows.first().textContent()).split(SCHOOL_LINE).length - 1, 1, '문장이 여러 번 보임');
      await page.locator('[data-post-actions] [data-action="request"]').click();
      const err = page.locator('[data-post-error]:not([hidden])');
      await err.waitFor();
      assert.equal((await err.textContent()).trim(), LEFT_BLOCKED('확인 요청'));
      assert.ok((await item.boundingBox()).y < (await err.boundingBox()).y, '목록이 막음 문구 위에 있지 않습니다');
      assert.equal(patches(log).filter((l) => l.body.status === 'pending').length, 0, '막았는데 확인 요청함');
      await checkBar(page, `학습노트 학생 정보 막힘 ${width}`, width, height);
      await shot(page, `note-school-blocked-${width}.png`);
      // 재채점 권고 3: 조사 하나만 고침(학생이 → 학생의) — 걸린 낱말이 그대로라 여전히 막음
      await page.getByRole('button', { name: '이전', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.locator('[data-write-step="preview"] [data-field="body"]').fill(SCHOOL_BODY.replace(SCHOOL_LINE, SCHOOL_LINE.replace('학생이', '학생의')));
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-check-kind="ai-left"][data-state="bad"]').waitFor();
      await page.locator('[data-post-actions] [data-action="request"]').click();
      await page.locator('[data-post-error]:not([hidden])').waitFor();
      assert.equal((await page.locator('[data-post-error]:not([hidden])').textContent()).trim(), LEFT_BLOCKED('확인 요청'));
      assert.equal(patches(log).filter((l) => l.body.status === 'pending').length, 0, '조사만 고친 글을 확인 요청함');
      // 사람이 그 문장을 고침 → 요청
      await page.getByRole('button', { name: '이전', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.locator('[data-write-step="preview"] [data-field="body"]').fill(SCHOOL_BODY.replace(SCHOOL_LINE, '[가짜] 단원마다 틀린 문제를 다시 풀어 적은 노트입니다.'));
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-check-kind="ai-left"][data-state="done"]').waitFor();
      await request(page);
      const src = log.filter((l) => l.table === 'post_sources' && l.method !== 'GET').at(-1)?.body;
      assert.equal(src.ai_output.passed, false);
      assert.ok(src.ai_output.hits.some((h) => h.rule === 'note_school' && h.match === '한빛중'), '기록에 걸린 곳');
    });
  }

  await scenario('학습노트 AI 360px 채점288 B1 사람이 좋은 점 칸에 넣은 학교 · 반은 막지 않는다 → [이 글 쓰기]', async () => {
    const page = await newPage(360);
    await fakeImages(page);
    const line = '한빛중 3반 대표로 뽑힌 노트입니다.';
    const log = await mock(page, ref, {
      admin: MANAGER,
      tables: { posts: [noteRow(96, {}, { strength: '[가짜] 한빛중 3반 대표 노트' })], post_sources: [] },
      functions: { 'ai-write': () => noteDraft({ body: `${NOTE_BODY}\n\n${line}` }) },
    });
    await openMake(page, base, 96);
    await make(page);
    await page.locator('[data-ai-result="passed"]').waitFor();
    assert.equal(await page.locator('[data-ai-hit]').count(), 0);
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.equal(calls(log)[0].data.strength, '[가짜] 한빛중 3반 대표 노트');
  });

  await scenario('학습노트 AI 360px 점검1220 가-1 새 글: 좋은 점 줄을 임시 제목으로 먼저 임시저장 → post_id 로 부름 → [이 글 쓰기]', async () => {
    const dialogs = [];
    const page = await newPage(360, { onDialog: (d) => (dialogs.push(d.message()), d.accept()) });
    const fx = await fakePhotos();
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-write': () => noteDraft() } });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-template="study_note"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    await page.locator('[data-fact="strength"] [data-fact-input]').fill('[가짜] 새 노트 좋은 점');
    await passMask(page, [fx.empty]);
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-look-make]').waitFor();
    await make(page);
    await page.locator('[data-ai-result="passed"]').waitFor();
    const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(post.status, 'draft');
    assert.equal(post.template, 'study_note');
    assert.equal(post.title, '[가짜] 새 노트 좋은 점', '임시 제목 = 좋은 점 줄');
    const [call] = calls(log);
    assert.equal(call.template, 'study_note');
    assert.equal(call.data.strength, '[가짜] 새 노트 좋은 점');
    assert.deepEqual(call.data.photos, post.images.map((i) => i.url));
    await page.locator('[data-action="ai-use"]').click();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.deepEqual(dialogs, [], '임시 제목뿐인데 바꿀지 물음');
    assert.equal(await page.locator('[data-write-step="preview"] [data-field="title"]').inputValue(), '[가짜] 색으로 나눈 일차방정식 노트');
  });
  // ── 관리자 점검 ai-side-1221(다섯 흐름 나란히 보기) — 수업 살펴보기(C) · 학습노트(E). 360x780(점검 화면 높이) 먼저
  for (const [width, height] of [[360, 780], [1280, 800]]) {
    for (const flow of ['C', 'E']) {
      await scenario(`점검1221 ${flow === 'C' ? '수업 살펴보기' : '학습노트'} ${width}px K1 · K2 · G1 · G11: 만들기 첫 화면에 [AI 로 글 만들기] · [다음]은 보조 · [AI 글 없이 직접 쓰기] · 칸 이름 · AI 없이 [다음] = 직접 쓰기 길`, async () => {
        const page = await newPage(width, { height });
        await fakeImages(page);
        const id = flow === 'C' ? 181 : 182;
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [flow === 'C' ? lookRow(id) : noteRow(id)], post_sources: [] }, functions: { 'ai-write': () => draft() } });
        await openMake(page, base, id);
        const view = await firstView(page);
        await cap(page, `${flow}-${width}-make-first.png`);
        await cap(page, `${flow}-${width}-make-full.png`, true);
        assertFirstView(assert, view, `${flow} ${width}`);
        assert.equal(await page.getByLabel(MAKE_TEXT.memoLabel).count(), 1, '메모 칸 이름(G1)');
        await page.getByRole('button', { name: '다음', exact: true }).click();
        const a = await directLanding(page);
        await cap(page, `${flow}-${width}-direct-next.png`);
        assert.deepEqual(a, { errors: 0, focus: 'body', focusInView: true }, '[다음] 뒤');
        await page.getByRole('button', { name: '다음', exact: true }).click();
        await page.locator('[data-look-make]').waitFor();
        await page.getByRole('button', { name: MAKE_TEXT.direct }).click();
        assert.deepEqual(await directLanding(page), a, '[AI 글 없이 직접 쓰기] 뒤가 [다음] 뒤와 다름');
        assert.equal(calls(log).length, 0);
      });
    }
  }

  for (const width of [360, 1280]) {
    await scenario(`점검1221 수업 살펴보기 ${width}px G2 · G5: 통과 문구는 다섯 흐름 같은 한 줄 · [참고] 확인 전 [다음] 위에 까닭 → 누르면 확인 칸으로`, async () => {
      const height = width === 360 ? 780 : 800;
      const page = await newPage(width, { height });
      await fakeImages(page);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(183)], post_sources: [] }, functions: { 'ai-write': () => draft() } });
      await openMake(page, base, 183);
      await make(page);
      await page.locator('[data-ai-result="passed"]').waitFor();
      await page.locator('[data-ai-passed]').scrollIntoViewIfNeeded();
      await cap(page, `C-${width}-passed.png`);
      assert.equal((await page.locator('[data-ai-passed]').textContent()).trim(), MAKE_TEXT.passed);
      await page.locator('[data-action="ai-use"]').click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await waitDrawn(page, 0);
      // 아래로 내려 본문을 고치다 [다음]을 누르는 사람(점검 C-360-mgr-preview-blocked)
      await page.locator('[data-write-step="preview"] [data-field="body"]').scrollIntoViewIfNeeded();
      const note = page.locator('[data-step-note]');
      assert.equal((await note.textContent()).trim(), MAKE_TEXT.conceptWait, '[다음] 위 까닭 줄');
      await cap(page, `C-${width}-concept-wait.png`);
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.waitForFunction(() => document.activeElement?.closest('[data-concept-check]') !== null);
      const inView = await page.evaluate(() => {
        const r = document.activeElement.getBoundingClientRect();
        const bar = document.querySelector('[data-post-actions]').getBoundingClientRect().top;
        return r.top >= 0 && r.bottom <= bar;
      });
      await cap(page, `C-${width}-concept-go.png`);
      assert.equal(inView, true, '확인 칸이 화면 밖');
      assert.equal(await page.locator('[data-write-step="preview"]').count(), 1);
      await page.getByLabel(LOOK_CONCEPT_TEXT.ok).check();
      assert.notEqual((await page.locator('[data-step-note]').textContent().catch(() => '')).trim(), MAKE_TEXT.conceptWait, '확인 뒤에도 까닭 줄');
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`점검1221 수업 살펴보기 ${width}px G9: 되묻기 [이 답으로 글 만들기] 바로 위에 답하지 않은 물음 번호 · 카드마다 "답하지 않음"`, async () => {
      const height = width === 360 ? 780 : 800;
      const page = await newPage(width, { height });
      await fakeImages(page);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [lookRow(184, {}, { activities: [] })], post_sources: [] }, functions: { 'ai-write': (b) => (b.step === 'first' ? questions() : draft()) } });
      await openMake(page, base, 184);
      await make(page);
      await page.locator('[data-look-ask]').waitFor();
      const near = page.locator('[data-look-left-near]');
      await page.locator('[data-look-use]').scrollIntoViewIfNeeded();
      await cap(page, `C-${width}-ask-open.png`);
      assert.equal((await near.textContent()).trim(), MAKE_TEXT.askOpen([1, 2]));
      assert.equal(await page.locator('[data-look-open-mark]:not([hidden])').count(), 2);
      // 위 단추 바로 위(같은 화면에서 읽힌다)
      const nb = await near.boundingBox();
      const ub = await page.locator('[data-look-use]').boundingBox();
      assert.ok(nb && ub && nb.y + nb.height <= ub.y && ub.y - (nb.y + nb.height) < 40, `남은 물음 줄이 단추 바로 위가 아님 ${JSON.stringify({ nb, ub })}`);
      await page.locator('[data-look-q="q1"] [data-look-skip]').click();
      assert.equal((await near.textContent()).trim(), MAKE_TEXT.askOpen([2]));
      assert.equal(await page.locator('[data-look-q="q1"] [data-look-open-mark]:not([hidden])').count(), 0);
      await page.locator('[data-look-q="q2"] [data-look-own-input]').fill('[가짜] 결론을 적었습니다');
      assert.equal((await near.textContent()).trim(), MAKE_TEXT.askOpen([]));
      assert.equal(await page.locator('[data-look-open-mark]:not([hidden])').count(), 0);
      await page.locator('[data-look-use]').scrollIntoViewIfNeeded();
      await cap(page, `C-${width}-ask-done.png`);
    });
  }

  await scenario('점검1221 학습노트 360px G7: 원장님 고장 상자는 접힌 "자세한 오류 정보"에 코드 · 서버 설명 · 기록 번호(개강반과 같은 내용) · [AI 글 없이 직접 쓰기] 하나', async () => {
    const page = await newPage(360, { height: 780 });
    await fakeImages(page);
    const reply = { ok: false, reason: 'error', code: 'http_503_unavailable', message: '[가짜] 서버 설명', run_id: 900, tries_left: 2, masked: 0 };
    await mock(page, ref, { admin: OWNER, tables: { posts: [noteRow(185, { author_id: OWNER.id })], post_sources: [] }, functions: { 'ai-write': () => reply } });
    await openMake(page, base, 185);
    await make(page);
    await page.locator('[data-ai-result^="failed"]').waitFor();
    await cap(page, 'E-360-broken.png', true);
    const owner = page.locator('[data-ai-owner]');
    assert.equal(await owner.evaluate((el) => el.tagName), 'DETAILS');
    assert.equal(await owner.evaluate((el) => el.open), false);
    assert.equal((await owner.locator('summary').textContent()).trim(), MAKE_TEXT.ownerFail);
    const text = await owner.textContent();
    for (const want of ['코드: http_503_unavailable', '서버 설명: [가짜] 서버 설명', '기록 번호 900']) assert.ok(text.includes(want), `${want} 없음: ${text}`);
    const v = await firstView(page);
    assert.equal(v.directCount, 1);
    assert.equal(v.directBelow, true, '고장 뒤 [AI 글 없이 직접 쓰기]가 [AI 로 글 만들기] 아래가 아님');
  });

}

const patches = (log) => log.filter((l) => l.table === 'posts' && l.method === 'PATCH');
