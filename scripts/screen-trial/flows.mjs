/**
 * 화면 단추 시험의 세 흐름 — 사람처럼 360 폭에서 단추를 누른다(서버 함수를 직접 부르지 않는다).
 *   a. 자료로 만들기: F6(종이 소식지 사진) 올리기 → [읽기] → [이대로] → 노란 칸 [맞음] → [다음] → 소식지 글 만들기 → 시험 달 · [임시저장]
 *   b. 자료로 만들기: F14(글자 그림이 든 워드) 올리기 → [읽기] → [이대로] → [맞음] → [다음] → 안내 글 만들기 → 제목 "[시험] …" · [임시저장]
 *   c. 일반 공지 글 만들기: 고정 메모("겨울방학 동안" · "3층 세미나실") → [AI 로 글 만들기] → 결과 → [이 글 쓰기] → 제목 "[시험] …" · [임시저장]
 * 걸음마다 누른 것 · 시각 · 캡처를 rec.steps 에, 요청은 문지기(gate.mjs)가 rec.requests 에 적는다.
 * AI 를 기다리는 동안 PROGRESS_MARKS(11초 · 59초)에 진행 표시가 보이는지 보고 캡처한다(12-17 의 10초 끊김을 다시 보려고).
 * 사진 · 문서는 올리기 전에 그림 막이(make-from-trial/drawn.mjs — 고정 폴더 · sha256 고정 목록)를 지나야 한다.
 */
import path from 'node:path';
import { scrub, TRIAL_MARK, trialMonth } from './lib.mjs';

/** 기다리는 동안 진행 표시를 보는 때(ms) */
export const PROGRESS_MARKS = Object.freeze([11_000, 59_000]);
/** 결과를 기다리는 상한(화면 제한 150초 + 여유) */
export const RESULT_WAIT_MS = 200_000;

/** 고정 메모(흐름 c) — 총괄 지시의 두 낱말을 그대로 넣는다 */
export const FLOW_C_MEMO = '[시험] 겨울방학 동안 토요일 자습실을 3층 세미나실로 옮깁니다. 1월 9일부터 2월 27일까지, 오전 10시부터 오후 1시까지 엽니다. 전체 학부모님께 알립니다.';

export const FLOW_TITLES = Object.freeze({
  a: '자료로 만들기 F6 종이 소식지 사진 → 소식지 글 만들기',
  b: '자료로 만들기 F14 그림 든 워드 → 안내 글 만들기',
  c: '일반 공지 글 만들기 메모 → [AI 로 글 만들기]',
});

const visible = async (loc) => (await loc.count()) > 0 && (await loc.first().isVisible().catch(() => false));
const text = async (loc) => ((await loc.count()) ? ((await loc.first().innerText().catch(() => '')) ?? '') : '');

/**
 * 흐름 기록 만들기. ctx = { page, base, out, secrets, guard, files, live }
 * files.f6 / files.f14 = { rel, bytes, name } (그림 막이를 지난 것만 올린다)
 */
export function recorder(ctx, flow) {
  const rec = { flow, title: FLOW_TITLES[flow], outcome: '시작 안 함', shown: '', error: '', text: '', draft: null, steps: [], requests: [], progress: [], asked: [], faces: [] };
  let n = 0;
  rec.step = async (what, { shot = true } = {}) => {
    n += 1;
    const file = shot ? `${flow}-${String(n).padStart(2, '0')}.png` : null;
    if (file) await snap(ctx, path.join(ctx.out, file));
    rec.steps.push({ what: scrub(what, ctx.secrets), at: new Date().toISOString(), shot: file });
  };
  return rec;
}

/** 캡처: 화면에 보이는 비밀 값(시험 계정 주소)을 가린 뒤 찍는다 */
async function snap(ctx, file) {
  const { page, secrets } = ctx;
  await page
    .evaluate((list) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t = w.nextNode(); t; t = w.nextNode()) for (const s of list) if (s && t.nodeValue.includes(s)) t.nodeValue = t.nodeValue.split(s).join('[가림]');
      for (const el of document.querySelectorAll('input, textarea')) for (const s of list) if (s && el.value.includes(s)) el.value = el.value.split(s).join('[가림]');
    }, secrets.filter((s) => typeof s === 'string' && s.length >= 4 && !s.startsWith('eyJ')))
    .catch(() => {});
  // 쪽 전체(아래 고정 줄은 잠깐 제자리로 — 관리자 화면 시험의 shot 과 같게)
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static')).catch(() => {});
  await page.screenshot({ path: file, fullPage: true }).catch(() => {});
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position')).catch(() => {});
}

/**
 * AI 결과 기다리기: done(결과) · error(오류 · 늦음) 가운데 먼저 보이는 것. 그동안 PROGRESS_MARKS 에 progress 가 보이는지 적고 캡처.
 * 돌려줌 'result' | 'error' | 'timeout'
 */
async function waitAi(ctx, rec, { progress, done, error, label, ask = null }) {
  const { page } = ctx;
  const t0 = Date.now();
  const marks = [...PROGRESS_MARKS];
  for (;;) {
    // 보내기 전 물음(애매한 그림): 보내지 않고 기다린다 — 부른 쪽이 답하고 다시 누른다
    if (ask && (await visible(page.locator(ask)))) return 'ask';
    if (await visible(page.locator(done))) return 'result';
    if (await visible(page.locator(error))) return 'error';
    const ms = Date.now() - t0;
    if (marks.length && ms >= marks[0]) {
      const at = marks.shift();
      const shown = await visible(page.locator(progress));
      rec.progress.push({ at, shown, text: scrub(await text(page.locator(progress)), ctx.secrets) });
      await rec.step(`${label} — ${Math.round(at / 1000)}초째: 진행 표시 ${shown ? '보임' : '안 보임'}`);
    }
    if (ms > RESULT_WAIT_MS) return 'timeout';
    await page.waitForTimeout(250);
  }
}

/** 답하지 않은 사람 이름 물음 줄의 [이름이 아닙니다](ai-ask.ts askBox — 자료로 만들기 ③ · 글 만들기 AI 결과 같은 상자) */
export const ASK_NO = '[data-ai-ask] [data-ai-ask-answer=""] [data-action="ask-no"]';

/**
 * 사람 이름 물음에 [이름이 아닙니다]로 답한다 — 시험 자료(F6 · F14 · 고정 메모)에는 실제 이름이 없다(총괄 지시 msg_e2baf4a4d202 5).
 * 답하지 않으면 [이어서 글 만들기] · [다음]이 눌리지 않는다. 물은 낱말은 rec.asked 와 걸음에 남긴다(가짜 이름 판단은 사람이 보고서로 다시 본다).
 */
async function answerNotNames(ctx, rec, where) {
  const { page } = ctx;
  const words = [];
  for (let i = 0; i < 30; i++) {
    const b = page.locator(ASK_NO).first();
    if (!(await visible(b))) break;
    const w = await b.locator('xpath=ancestor::li[1]//strong').first().textContent().catch(() => '');
    await b.click();
    words.push(scrub(String(w ?? '').trim().replace(/^"|"$/g, ''), ctx.secrets));
    await page.waitForTimeout(100);
  }
  if (!words.length) return;
  rec.asked.push(...words.map((word) => ({ where, word })));
  await rec.step(`${where} 사람 이름 물음 ${words.length}개(${words.join(' · ')}) → 모두 [이름이 아닙니다]`);
}

/** 얼굴인지 애매한 그림 물음(자료로 만들기 ① — 총괄 결정 12-23)의 답하지 않은 줄 */
export const FACE_ASK_OPEN = '[data-mf-face-ask]:not([data-mf-face-ask="0"])';

/**
 * 애매한 그림 물음에 [사람이 없습니다 — 글자를 읽습니다]로 답한다 — 시험 자료(F14 포스터 · 오시는 길)는 프로그램이 그린 글자 그림이라 사람이 없다.
 * 그 그림은 글자 읽기에만 쓰인다(사진으로 넣는 길은 화면이 지금처럼 얼굴 가리기를 거친다). 물은 그림 이름은 rec.faces · 걸음 줄에 남긴다.
 */
async function answerFaces(ctx, rec) {
  const { page } = ctx;
  const names = [];
  for (let i = 0; i < 10; i++) {
    const b = page.locator('[data-mf-face-answer=""] [data-mf-face-no]').first();
    if (!(await visible(b))) break;
    names.push(scrub(String((await b.locator('xpath=ancestor::li[1]').locator('.adm-ask__word').first().textContent().catch(() => '')) ?? '').trim(), ctx.secrets));
    await b.click();
    await page.waitForTimeout(100);
  }
  rec.faces.push(...names);
  await rec.step(`① 얼굴인지 애매한 그림 ${names.length}장(${names.join(' · ')}) → 모두 [사람이 없습니다 — 글자를 읽습니다]`);
}

/** 자료로 만들기 ③ → ④: 이름 물음 [이름이 아닙니다] · 노란 칸 [맞음] 모두 · 빠진 칸은 [나중에 넣기] · [다음] */
async function checkToWrite(ctx, rec) {
  const { page } = ctx;
  await answerNotNames(ctx, rec, '③');
  for (let i = 0; i < 40 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
  if (await visible(page.locator('[data-mf-missing-later]'))) await page.locator('[data-mf-missing-later]').click();
  await rec.step('③ 노란 칸 [맞음] 모두 · 빠진 칸 [나중에 넣기]');
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor({ timeout: 60_000 });
}

/** 저장이 막혔을 때 보이는 글: 아래 오류 줄 · 칸 아래 오류 */
const SAVE_ERROR = '[data-post-error]:not([hidden]):not(:empty), [data-field-error]:not([hidden]):not(:empty), [data-fact-error]:not([hidden]):not(:empty), .adm-field__error:not([hidden]):not(:empty)';

/**
 * 미리보기 칸(따로 읽는 쪽 — editor/preview.ts)이 [시험] 제목의 글을 다 그릴 때까지. 기다리지 않고 찍으면 칸이 비어 보인다(실제 판 12-23 · 12-24 c-06).
 * 돌려줌: 그려졌으면 true, 30초 안에 안 그려지면 false
 */
const previewDrawn = (page) =>
  page
    .waitForFunction(
      (mark) => {
        const f = document.querySelector('iframe[data-preview-frame][data-preview-state="ready"]');
        return Boolean(f?.contentDocument?.querySelector('[data-post-article]')?.innerText.includes(mark));
      },
      TRIAL_MARK,
      { timeout: 30_000 },
    )
    .then(() => true, () => false);

/** 보이는 오류 글(SAVE_ERROR) 목록 */
const errorTexts = (page) => page.locator(SAVE_ERROR).allInnerTexts().then((a) => a.map((t) => t.trim()).filter(Boolean)).catch(() => []);

/**
 * 글 만들기 [임시저장] → 주소 ?id= (저장됨) 또는 막힘(누른 뒤 새로 뜬 오류 줄 · 칸 오류).
 * 누르기 전부터 보이던 칸 알림(개강반 [나중에 넣기] 뒤 "대상 학년: 비어 있습니다" — 임시저장은 된다)은 막힘으로 보지 않는다(실제 판 12-23 흐름 b: posts 201 인데 막힘으로 적음).
 * 30초 안에 저장도 새 오류도 없으면: 오류가 보이면 막힘, 아니면 답 없음.
 */
async function saveDraft(ctx, rec) {
  const { page } = ctx;
  const before = await errorTexts(page);
  await page.locator('[data-action="draft"]').first().click();
  // 소식지: 시험 달(12달 뒤)은 일정의 달과 다르므로 화면이 "소식지 달을 바꿀까요?"를 묻는다 — 시험 달을 지키려고 [그대로 임시저장]
  const ask = page.locator('[data-nl-month-ask]');
  if ((await page.locator('[data-nl-panel]').count()) && (await ask.waitFor({ timeout: 3000 }).then(() => true, () => false))) {
    const said = await text(ask.locator('.adm-return-box__t'));
    await ask.locator('[data-nl-month-keep]').click();
    await rec.step(`달 물음 "${scrub(said, ctx.secrets)}" → [그대로 임시저장](시험 달을 지킴 — 일정이 달 밖이라 공개하면 본문이 보이지 않는 글입니다. 공개하지 마세요)`);
  }
  const r = await Promise.race([
    // 저장되면 주소가 ?id=<글 번호> 로 바뀐다(history.replaceState — 쪽 다시 읽기 없음)
    page.waitForFunction(() => /[?&]id=\d+/.test(location.search), null, { timeout: 30_000 }).then(() => 'saved'),
    // 막힘: 누른 뒤 새로 뜬 아래 오류 줄 또는 칸 아래 오류(필수 칸 — 예: 설명회 일시)
    page
      .waitForFunction(
        ([sel, old]) => [...document.querySelectorAll(sel)].some((el) => el.offsetParent !== null && el.innerText.trim() && !old.includes(el.innerText.trim())),
        [SAVE_ERROR, before],
        { timeout: 30_000 },
      )
      .then(() => 'error'),
  ]).catch(async () => ((await errorTexts(page)).length ? 'error' : 'timeout'));
  if (r === 'saved') {
    // 저장 뒤 AI 원본 기록(post_sources)까지 보낸 다음에 "임시저장했습니다" 알림이 뜬다 — 그때까지 기다리고, 보낸 요청이 다 끝나게 잠깐 더
    await page.locator('[data-admin-toast]', { hasText: '임시저장했습니다' }).waitFor({ timeout: 30_000 }).catch(() => {});
    for (let i = 0; i < 20 && rec.requests.some((q) => q.end === null && !q.note.startsWith('막음')); i++) await page.waitForTimeout(250);
  }
  const id = /[?&]id=(\d+)/.exec(page.url())?.[1] ?? null;
  // 제목: 문지기가 보낸 값(소식지는 제목 칸이 없다)
  if (r === 'saved') rec.draft = { id, title: scrub(rec.sentTitle ?? '', ctx.secrets) };
  const why = (await errorTexts(page)).join(' / ');
  if (why && r === 'error') rec.shown = scrub(why, ctx.secrets).slice(0, 300);
  // 저장됐어도 남은 칸 알림(확인 요청 · 공개 전에 채울 칸)은 걸음 줄에 함께 적는다
  await rec.step(r === 'saved' ? `[임시저장] → 글 ${id}${why ? ` · 남은 칸 알림: ${scrub(why, ctx.secrets)}` : ''}` : `[임시저장] → ${r === 'error' ? `막힘: ${scrub(why, ctx.secrets)}` : '30초 안에 답 없음'}`);
  return r;
}

/** 자료로 만들기 ①~④(흐름 a · b 공통) */
async function makeFrom(ctx, rec, { input, file, want }) {
  const { page, base } = ctx;
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-level]').first().waitFor({ timeout: 30_000 });
  const level = await page.locator('[data-mf-level]').first().getAttribute('data-mf-level');
  await rec.step(`① 자료로 만들기 열기(서버 판 ${level})`);
  if (level === 'off') {
    rec.outcome = '자료 읽기 꺼짐';
    rec.shown = scrub(await text(page.locator('[data-mf-stage="input"]')), ctx.secrets).slice(0, 300);
    return false;
  }
  ctx.guard(file);
  await page.locator(input).setInputFiles({ name: file.name, mimeType: file.mime, buffer: Buffer.from(file.bytes) });
  await page.locator('[data-mf-chosen]').first().waitFor({ timeout: 60_000 });
  await rec.step(`① ${file.name} 올림(그림 막이 통과)`);
  await page.locator('[data-mf-read]').click();
  await page.locator('[data-mf-before], [data-mf-wait], [data-mf-stage="kind"], [data-mf-error]:not([hidden])').first().waitFor({ timeout: 60_000 });
  if (await visible(page.locator('[data-mf-before]'))) {
    await rec.step('① [읽기] → "빠진 것만" 물음 → [이대로 읽기]');
    await page.locator('[data-mf-before-skip]').click();
  } else await rec.step('① [읽기]', { shot: false });
  const wait = { progress: '[data-mf-wait]', done: '[data-mf-stage="kind"]', error: '[data-mf-error]:not([hidden]):not(:empty)', label: '자료 읽는 중' };
  let got = await waitAi(ctx, rec, { ...wait, ask: FACE_ASK_OPEN });
  if (got === 'ask') {
    await answerFaces(ctx, rec);
    await page.locator('[data-mf-read]').click();
    await rec.step('① 다시 [읽기]', { shot: false });
    got = await waitAi(ctx, rec, wait);
  }
  if (got !== 'result') {
    rec.outcome = got === 'timeout' ? '결과 안 옴(도구 상한)' : '화면에 오류';
    rec.shown = scrub(await text(page.locator('[data-mf-error]')), ctx.secrets);
    await rec.step(`① 읽기 → ${rec.outcome}`);
    return false;
  }
  rec.shown = scrub(await text(page.locator('[data-mf-stage="kind"]')), ctx.secrets).slice(0, 400);
  await rec.step('② AI 제안 보임');
  await page.locator('[data-mf-keep]').click();
  await page.locator('[data-mf-stage="check"]').waitFor({ timeout: 30_000 });
  const template = await page.locator('[data-mf-stage]').first().getAttribute('data-mf-template');
  rec.text = scrub(await text(page.locator('[data-mf-made]')), ctx.secrets).slice(0, 2000);
  // ③ 칸(값 · "자료에 없어 비워 두었습니다") — 보고서 result.json 에
  rec.fields = scrub((await page.locator('[data-mf-field]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / '), ctx.secrets).slice(0, 2000);
  await rec.step(`② [이대로] → ③ 확인(틀 ${template}${want.includes(template) ? '' : ` — 기대 ${want.join('/')}`})`);
  await checkToWrite(ctx, rec);
  await rec.step(`④ 글 만들기로 넘김(${template})`);
  return template;
}

export async function flowA(ctx, rec) {
  const template = await makeFrom(ctx, rec, { input: '[data-mf-photo]', file: ctx.files.f6, want: ['newsletter'] });
  if (!template) return rec;
  const { page } = ctx;
  if (template === 'newsletter') {
    const month = trialMonth();
    // 달을 바꾸면 "새 달 밖이 되는 날짜는 지우지 않고 남겨 둡니다 … 바꿀까요?" 확인 창 — [확인](지우는 것 없음)
    ctx.dialogs.accept = true;
    await page.locator('[data-nl-month]').selectOption(month);
    ctx.dialogs.accept = false;
    const asked = ctx.dialogs.seen.at(-1);
    await rec.step(`④ 소식지 달 ${month}(고를 수 있는 마지막 달 — 시험 글이 그 달 자리를 차지)${asked ? ` · 확인 창 "${asked}" [확인]` : ''}`);
  } else await fillTitle(ctx, rec);
  const r = await saveDraft(ctx, rec);
  rec.outcome = r === 'saved' ? '끝까지 감(임시저장)' : `임시저장 ${r}`;
  return rec;
}

async function fillTitle(ctx, rec) {
  const t = ctx.page.locator('[data-write-step] [data-field="title"]').first();
  if (!(await t.count())) return;
  const now = (await t.inputValue()).trim();
  await t.fill(now.startsWith(TRIAL_MARK) ? now : `${TRIAL_MARK} ${now || '화면 단추 시험'}`.trim());
  await rec.step('제목 칸에 "[시험]" 머리', { shot: false });
}

export async function flowB(ctx, rec) {
  const template = await makeFrom(ctx, rec, { input: '[data-mf-file]', file: ctx.files.f14, want: ['event_notice', 'general_notice'] });
  if (!template) return rec;
  await fillTitle(ctx, rec);
  const r = await saveDraft(ctx, rec);
  rec.outcome = r === 'saved' ? '끝까지 감(임시저장)' : `임시저장 ${r}`;
  return rec;
}

export async function flowC(ctx, rec) {
  const { page, base } = ctx;
  await page.goto(`${base}/admin/write/?from=notice`);
  await page.locator('[data-template="general_notice"]').click();
  await page.locator('[data-write-step="info"]').waitFor({ timeout: 30_000 });
  await rec.step('일반 공지 틀 고름');
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="make"]').waitFor({ timeout: 30_000 });
  await page.getByLabel('AI 에게 전할 말').fill(FLOW_C_MEMO);
  await rec.step('만들기 걸음 — 고정 메모 넣음');
  await page.locator('[data-action="ai-make"]').click();
  const got = await waitAi(ctx, rec, { progress: '[data-ai-busy]:not([hidden])', done: '[data-ai-result]', error: '[data-post-error]:not([hidden]):not(:empty)', label: '글 만드는 중' });
  if (got !== 'result') {
    rec.outcome = got === 'timeout' ? '결과 안 옴(도구 상한)' : '화면에 오류';
    rec.shown = scrub(await text(page.locator('[data-post-error]')), ctx.secrets);
    await rec.step(`[AI 로 글 만들기] → ${rec.outcome}`);
    return rec;
  }
  const result = await page.locator('[data-ai-result]').first().getAttribute('data-ai-result');
  rec.text = scrub(await text(page.locator('[data-ai-result]')), ctx.secrets).slice(0, 3000);
  rec.shown = `결과 ${result}`;
  await rec.step(`[AI 로 글 만들기] → 결과 보임(${result})`);
  await answerNotNames(ctx, rec, 'AI 가 쓴 글');
  if (result !== 'passed') {
    rec.outcome = `결과 ${result} — 임시저장 안 함`;
    return rec;
  }
  await page.locator('[data-action="ai-use"]').first().click();
  await page.locator('[data-write-step="preview"]').waitFor({ timeout: 30_000 });
  await fillTitle(ctx, rec);
  await rec.step(`[이 글 쓰기] → 미리보기(${(await previewDrawn(page)) ? '글이 보임' : '30초 안에 글이 안 보임'})`);
  const r = await saveDraft(ctx, rec);
  rec.outcome = r === 'saved' ? '끝까지 감(임시저장)' : `임시저장 ${r}`;
  return rec;
}

export const FLOW_FNS = Object.freeze({ a: flowA, b: flowB, c: flowC });
