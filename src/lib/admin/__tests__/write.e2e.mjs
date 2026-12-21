/**
 * 글 만들기 화면(/admin/write/, screens/write.ts) 가짜 응답 시험 — 실제 DB·보관함에 쓰지 않는다(도구는 mock.mjs).
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다(CI · npm run score:collect 의 editor-e2e 단계).
 *
 * - 운영실 × 틀 5종(학급개설안내 · 일반 공지 · 입시정보 · 수업 살펴보기 · 우수 학습노트) 틀 고르기 → 주요 정보 → 미리보기 → 확인 요청까지(360 · 1440)
 *   학급개설안내는 7단계 W4 부터 만들기(AI) 걸음이 더해진다 — 여기서는 AI 를 부르지 않고 직접 쓴 제목 · 본문으로 [다음](직접 쓰는 길). AI 화면은 ai-write.e2e.mjs.
 * - 준비 중 틀(설명회·간담회 · 실적 소식)은 누를 수 없음 · 소식지는 고를 수 있음(입력은 newsletter.e2e.mjs)
 * - 중간에 나간 뒤 다시 들어오면 그 걸음부터 이어 하기 · 목록의 "쓰던 새 글"
 * - 돌려보낸 글: 사유가 보이고 주요 정보부터 → 다시 확인 요청
 * - 자동 검사에 막힘(개인정보 모양) · 대괄호 글자는 한 번 더 누르면 요청
 * - 원장님 새 글: 마지막 걸음 [공개]
 * - 360px 고정 줄: 버튼 글자 꺾임 · 넘침 없음 · 높이 상한 · 초점 칸이 줄에 겹치지 않음, 화면 검사(axe · 가로 스크롤 · 44px · 16px)
 * - 6단계 채점 W1 ~ W6 · W11: 준비 중 틀 막기(모든 길) · 로그아웃 때 기기 보관본 지움 · 확인 대기 글 보관본 · 서버본이 더 새것일 때 묻기 ·
 *   걸음 이동 초점 · 0줄 까닭 문구 · 3걸음 [사진] 뒤 돌아오기
 * 캡처: reports/write/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { confirmMask, fakePhotos, passMask, waitMask } from './photo-mask.e2e.mjs';
import { writeWcScenarios } from './write-wc.e2e.mjs';

const OUT = path.join(ROOT, 'reports', 'write');

/**
 * 틀 4종: 영역 · 틀이 정하는 분류(센터 이야기 요점 상자 틀 — 분류 칸 없음, 글 자동화 8단계 W2) · 필수 한 줄(need: 칸 열쇠 · 칸 이름 · 넣을 값).
 * 요점 상자 틀의 칸 입력 · 두 길(가장 적게 / 모두 넣기)은 write-facts.e2e.mjs.
 */
export const READY = [
  { code: 'class_open', type: 'notice', label: '개강반' },
  { code: 'general_notice', type: 'notice', label: '일반 공지' },
  { code: 'class_look', type: 'story', label: '수업 살펴보기', auto: '수업 살펴보기', need: { key: 'lesson', label: '어떤 수업이었나요?', value: '[가짜] 분수의 덧셈을 그림으로 익힌 수업' } },
  { code: 'study_note', type: 'story', label: '학습노트 및 우수일기', auto: '학습노트 및 우수일기', need: { key: 'strength', label: '이 노트의 좋은 점은 무엇인가요?', value: '[가짜] 개념마다 색을 나눠 한눈에 보입니다' } },
];
export const SOON = ['result_news'];
/** 닫힌 틀: 센터 입시정보는 원장님이 통합으로 쓴다(글 자동화 8단계 계획서 Nb3Vx8Qm2Tc6Lr9 1-A (2) 안 A — post-template.ts templateReady 거짓). 안내 문구는 W2. */
export const CLOSED = ['admission_story'];

/** 버튼 묶음: 글자 한 줄 · 넘치지 않음 · 화면 안 · 겹치지 않음(admin-mock.e2e.mjs checkButtonRow 와 같은 기준) */
async function checkButtons(page, selector, label, width) {
  const boxes = await page.locator(selector).evaluateAll((els) =>
    els
      .filter((el) => el.checkVisibility())
      .map((el) => {
        const r = el.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
        return { t: el.textContent, x: r.x, y: r.y, w: r.width, hgt: r.height, lines, over: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 };
      }),
  );
  assert.ok(boxes.length > 0, `${label}: 버튼이 없습니다`);
  for (const [i, b] of boxes.entries()) {
    assert.equal(b.lines, 1, `${label}: [${b.t}] 글자가 ${b.lines}줄로 꺾임`);
    assert.ok(!b.over, `${label}: [${b.t}] 글자가 버튼을 넘침`);
    assert.ok(b.hgt >= 43.5, `${label}: [${b.t}] 높이 ${b.hgt}px`);
    assert.ok(b.x >= 0 && b.x + b.w <= width + 0.5, `${label}: [${b.t}] 화면 밖`);
    for (const o of boxes.slice(i + 1)) {
      const apart = o.x >= b.x + b.w - 0.5 || b.x >= o.x + o.w - 0.5 || o.y >= b.y + b.hgt - 0.5 || b.y >= o.y + o.hgt - 0.5;
      assert.ok(apart, `${label}: [${b.t}] · [${o.t}] 겹침`);
    }
  }
}

/** 지금 걸음(data-step-nav 의 aria-current) */
export const stepNow = (page) => page.locator('[data-step-nav] [aria-current="step"]').getAttribute('data-step');

/**
 * 미리보기 iframe 이 몇 번째 그리기 요청까지 다 그렸나(../editor/preview.ts 의 data-preview-drawn, 없으면 0).
 * 고치기 전에 읽어 두고 waitDrawn(page, 그 값)으로 "다음 요청을 다 그림"을 기다린다 — 정한 시간이 아니라 그리기 끝 신호를 기다린다.
 */
export const drawnNow = (page) => page.locator('[data-preview-frame]').evaluate((f) => Number(f.dataset.previewDrawn ?? 0));
export async function waitDrawn(page, after) {
  await page.waitForFunction(
    (a) => {
      const f = document.querySelector('[data-preview-frame]');
      return Boolean(f) && f.dataset.previewState === 'ready' && f.dataset.previewWant === f.dataset.previewDrawn && Number(f.dataset.previewDrawn) > a;
    },
    after,
  );
}

/** 전체 길이 캡처(고정 줄은 캡처에서만 맨 아래 제자리) */
export async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

/** 360px 고정 줄 높이 상한(화면 높이의 20%) · 버튼 · 초점 칸 겹침 */
export async function checkBar(page, label, width, height) {
  await checkButtons(page, '[data-post-actions] .adm-btn', label, width);
  if (width > 400) return;
  const barH = await page.locator('[data-post-actions]').evaluate((el) => el.getBoundingClientRect().height);
  assert.ok(barH <= height * 0.2, `${label}: 고정 줄 높이 ${Math.round(barH)}px(상한 ${Math.round(height * 0.2)}px)`);
  const fields = page.locator('[data-write-step] input:not([type=checkbox]):not([type=file]):not([type=hidden]), [data-write-step] textarea, [data-write-step] select');
  const n = await fields.count();
  const overlaps = [];
  for (let i = 0; i < n; i += 1) {
    const f = fields.nth(i);
    if (!(await f.isVisible())) continue;
    // 이미 초점이 있는 칸은 focus() 가 focusin 을 내지 않으므로 먼저 뺀다
    await page.evaluate(() => {
      document.activeElement?.blur();
      window.scrollTo(0, 0);
    });
    await f.focus();
    await page.waitForTimeout(100);
    const box = await f.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.getAttribute('data-field') || el.getAttribute('data-class-field') || el.id, top: Math.round(r.top), bottom: Math.round(r.bottom), barTop: Math.round(document.querySelector('[data-post-actions]').getBoundingClientRect().top) };
    });
    if (box.top < 0 || box.bottom > box.barTop) overlaps.push(box);
  }
  assert.deepEqual(overlaps, [], `${label}: 초점 받은 칸이 고정 줄에 겹치거나 화면 위로 넘어갑니다`);
}

export async function fillClass(page, n, v) {
  const r = page.locator(`[data-class-row="${n}"]`);
  await r.locator('[data-class-field="name"]').fill(v.name);
  await r.locator('[data-class-field="subject"]').selectOption(v.subject);
  if (v.grade) {
    const parts = v.grade.split('~');
    const allBtns = parts.every((g) => /^(?:초[1-6]|중[1-3]|고[1-3])$/.test(g));
    if (allBtns) {
      for (const g of parts) {
        const btn = r.locator(`[data-grade-btn="${g}"]`);
        if (await btn.isHidden()) await r.locator('[data-grade-more]').click();
        await btn.click();
      }
    } else {
      if ((await r.locator('[data-grade-custom-toggle]').getAttribute('aria-expanded')) !== 'true') {
        await r.locator('[data-grade-custom-toggle]').click();
      }
      await r.locator('[data-class-field="grade"]').fill(v.grade);
    }
  }
  for (const d of v.days) await r.locator(`[data-class-day="${d}"]`).check();
  if (v.start) {
    const preset = r.locator(`[data-time-pick="start"] [data-time-preset="${v.start}"]`);
    if (await preset.count()) await preset.click();
    else {
      const [hh, mm] = v.start.split(':');
      if ((await r.locator('[data-time-custom-toggle="start"]').getAttribute('aria-expanded')) !== 'true') {
        await r.locator('[data-time-custom-toggle="start"]').click();
      }
      await r.locator('[data-time-hour="start"]').selectOption(hh);
      await r.locator('[data-time-min="start"]').selectOption(mm);
    }
  }
  if (v.end || v.date || v.desc) {
    const more = r.locator('[data-class-more]');
    if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
    if (v.end) {
      const dur = r.locator('[data-time-pick="end"] [data-time-dur]', { hasText: `(${v.end})` });
      if (await dur.count()) await dur.first().click();
      else {
        const [hh, mm] = v.end.split(':');
        if ((await r.locator('[data-time-custom-toggle="end"]').getAttribute('aria-expanded')) !== 'true') {
          await r.locator('[data-time-custom-toggle="end"]').click();
        }
        await r.locator('[data-time-hour="end"]').selectOption(hh);
        await r.locator('[data-time-min="end"]').selectOption(mm);
      }
    }
    if (v.date) await r.locator('[data-class-field="start_date"]').fill(v.date);
    if (v.desc) await r.locator('[data-class-field="desc"]').fill(v.desc);
  }
}

/** 확인 요청(대괄호 글자는 한 번 더 누르면 요청 — 시험 자료의 "[가짜]") */
export async function request(page, label = '확인 요청') {
  const button = page.locator(`[data-post-actions] button`, { hasText: label });
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  await button.click();
  const done = page.locator('[data-write-done]');
  const confirm = page.getByText('같은 버튼을 한 번 더 누르면', { exact: false });
  await Promise.race([done.waitFor(), confirm.waitFor()]);
  if (!(await done.count())) await button.click();
  await done.waitFor();
}

export async function writeScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });
  // 센터 이야기 틀의 확인 요청에 필요한 사진(가리기 화면을 거쳐 올림 — photo-mask.e2e.mjs): 수업 살펴보기 3장 · 학습노트 1장
  const fx = await fakePhotos();
  const needPhotos = (code) => [fx.four, fx.empty, fx.back].slice(0, { class_look: 3, study_note: 1 }[code] ?? 0);

  for (const width of [360, 1440]) {
    for (const t of READY) {
      await scenario(`글 만들기 ${width}px 운영실 · ${t.label}: 틀 고르기 → 주요 정보 → 미리보기 → 확인 요청`, async () => {
        const height = 844;
        const page = await newPage(width, { height });
        const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
        const shots = t.code === 'class_open' || (t.code === 'class_look' && width === 360);
        await page.goto(`${base}/admin/write/?from=${t.type}`);
        await page.locator('[data-write-step="pick"]').waitFor();
        assert.equal(await stepNow(page), 'pick');
        assert.deepEqual(await page.locator('[data-step-nav] li').allTextContents(), ['틀 고르기', '주요 정보', '미리보기', '확인 요청']);
        // W-C A1: 틀 고르기에는 [다음]이 없다 — 틀을 누르면 바로 주요 정보
        assert.equal(await page.getByRole('button', { name: '다음: 주요 정보 넣기' }).count(), 0, '틀 고르기에 [다음]');
        assert.deepEqual(await page.locator('[data-tpl-group="frequent"] [data-template]').evaluateAll((els) => els.map((e) => e.dataset.template)), ['class_open', 'event_notice', 'newsletter', 'general_notice']);
        if (t.code === 'class_open') {
          await checkScreen(page, `틀 고르기 ${width}`, width);
          await checkBar(page, `틀 고르기 ${width}`, width, height);
          await shot(page, `pick-${width}.png`);
        }
        await page.locator(`[data-template="${t.code}"]`).click();

        // 2. 주요 정보
        await page.locator('[data-write-step="info"]').waitFor();
        assert.equal(await stepNow(page), 'info');
        assert.equal(await page.getByLabel('센터', { exact: true }).count(), 0, '운영실에게 센터 칸');
        assert.equal(await page.getByLabel('AI 에게 전할 말').count(), 0, 'AI 전용 메모 칸이 있습니다');
        // 빈 칸으로 다음 → 막힘 · 제목 칸에 초점(학급개설안내는 제목을 만들기 걸음에서 AI 로 만들 수 있어 반 목록부터 본다)
        await page.getByRole('button', { name: '다음', exact: true }).click();
        if (t.code === 'class_open') {
          await page.getByText('반 목록을 고치세요', { exact: false }).waitFor();
          assert.equal(await page.getByText('제목을 입력하세요.').count(), 0, '학급개설안내 2걸음에서 제목을 요구함');
        } else if (t.code === 'class_look' || t.code === 'study_note') {
          // 수업 살펴보기(화면 P5) · 학습노트(관리자 점검 1220 (가) 1): 제목도 만들기 걸음에서 AI 로 만들 수 있어 필수 한 줄(어떤 수업)부터 본다
          await page.locator(`[data-fact-error="${t.need.key}"]:not([hidden])`).waitFor();
          assert.equal(await page.getByText('제목을 입력하세요.').count(), 0, `${t.label} 2걸음에서 제목을 요구함`);
        } else {
          // 일반 공지(원장님 요구 2026-12-16): 제목 · 본문을 비우고 [다음] → 만들기 걸음(AI 로 만들 수 있어 막지 않는다 — 설명회와 같음).
          // AI 를 부르지 않고 [이전]으로 돌아와 직접 쓴다(본문을 쓰면 [다음]은 만들기 걸음을 건너 미리보기로)
          await page.locator('[data-write-step="make"]').waitFor();
          assert.equal(await page.locator('[data-field-error]').count(), 0, '일반 공지 빈 칸 [다음]에 오류 문구');
          await page.getByRole('button', { name: '이전', exact: true }).click();
          await page.locator('[data-write-step="info"]').waitFor();
        }
        await page.getByLabel('제목').fill(`[가짜] ${t.label} 시험 글`);
        if (t.auto) {
          // 분류는 틀이 정한다: 분류 칸 없음 · 안내 한 줄
          assert.equal(await page.getByLabel('분류').count(), 0, '분류 칸이 있습니다');
          assert.equal(await page.locator('[data-auto-category]').getAttribute('data-auto-category'), t.auto);
        }
        if (t.need) {
          // 필수 한 줄이 비면: 그 칸에 커서 · 칸 바로 아래 고치는 법
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await page.locator(`[data-fact-error="${t.need.key}"]:not([hidden])`).waitFor();
          assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-fact-input')), t.need.key);
          // 고치는 법은 칸 아래 한 번만, 아래 줄에는 짧은 줄(재작업 #94 3)
          assert.equal(await page.locator('[data-post-error]').textContent(), '위에 고칠 칸이 1곳 있습니다. 칸 아래 안내대로 고쳐 주세요.');
          await page.getByLabel(t.need.label).fill(t.need.value);
        }
        if (t.code === 'class_open') {
          assert.equal(await page.locator('[data-class-panel] input[type="time"]').count(), 0, '영문 깨짐 방지: type=time 없음');
          assert.equal(await page.locator('[data-class-row="1"] [data-class-more]').getAttribute('aria-expanded'), 'false', '새 반은 선택 칸 접힘');
          await page.getByRole('button', { name: '다음', exact: true }).click();
          await page.getByText('반 목록을 고치세요', { exact: false }).waitFor();
          await fillClass(page, 1, { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start: '16:00', end: '17:30', date: '2027-06-07' });
          assert.equal(await page.locator('[data-class-field="start_date"]').first().getAttribute('type'), 'date', '날짜는 고르는 칸');
          // W-C A5: 본문 · 사진은 [더 넣기]로 접혀 있다(값이 없으면)
          assert.equal(await page.locator('[data-more="class_open"]').evaluate((d) => d.open), false, '학급개설안내 본문 · 사진이 펼쳐져 있습니다');
          await page.locator('[data-more="class_open"] > summary').click();
          await page.locator('[data-write-step] [data-field="body"]').fill('[가짜] 안내 문장입니다.');
        } else if (t.code === 'class_look' || t.code === 'study_note') {
          // 본문은 확인 요청 때만 본다(비우면 만들기 걸음에서 AI 로) — 여기서는 직접 쓴다
          await page.locator('[data-write-step] [data-field="body"]').fill(`가짜 시험 본문입니다. ${t.label}`);
          if (needPhotos(t.code).length) await passMask(page, needPhotos(t.code));
        } else {
          await page.locator('[data-write-step] [data-field="body"]').fill(`가짜 시험 본문입니다. ${t.label}`);
          if (needPhotos(t.code).length) await passMask(page, needPhotos(t.code));
        }
        if (shots) {
          await checkScreen(page, `주요 정보 ${t.label} ${width}`, width);
          await checkBar(page, `주요 정보 ${t.label} ${width}`, width, height);
          await shot(page, `info-${t.code}-${width}.png`);
        }
        await page.getByRole('button', { name: '다음', exact: true }).click();
        // 학습노트는 본문을 직접 쓰면 만들기 걸음을 건너뛴다(PR #288 채점 감점 — 직접 쓰기 걸음 수 그대로)
        if (t.code === 'class_open' || t.code === 'class_look') {
          // 만들기 걸음(AI): 부르지 않고 직접 쓴 제목 · 본문으로 다음
          await page.locator('[data-write-step="make"]').waitFor();
          assert.equal(await stepNow(page), 'make');
          assert.deepEqual(await page.locator('[data-step-nav] li').evaluateAll((els) => els.map((e) => e.dataset.step)), ['pick', 'info', 'make', 'preview', 'request']);
          assert.equal(await page.locator('[data-step-nav] [data-step="make"]').evaluate((e) => e.firstChild.textContent), '만들기');
          await page.getByRole('button', { name: '다음', exact: true }).click();
        }

        // 3. 미리보기: 방문자 글 페이지(같은 그리기 코드) · 여기서 고치면 미리보기에 바로
        await page.locator('[data-write-step="preview"]').waitFor();
        assert.equal(await stepNow(page), 'preview');
        const frame = page.frameLocator('[data-preview-frame]');
        await waitDrawn(page, 0);
        assert.equal(await frame.locator('h1').textContent(), `[가짜] ${t.label} 시험 글`);
        if (t.code === 'class_open') assert.ok(await frame.locator('.post-table--classes').count(), '반 표가 없습니다');
        assert.equal(await page.getByRole('button', { name: '다시 만들기' }).count(), 0, 'AI 다시 만들기 버튼이 있습니다');
        const before = await drawnNow(page);
        await page.locator('[data-write-step="preview"] [data-field="title"]').fill(`[가짜] ${t.label} 고친 제목`);
        await waitDrawn(page, before);
        assert.equal(await frame.locator('h1').textContent(), `[가짜] ${t.label} 고친 제목`);
        if (width === 1440) {
          await page.locator('[data-preview-width="100%"]').click();
          await page.locator('[data-preview-pane] .adm-preview-wrap[data-scaled]').waitFor();
          await page.locator('[data-preview-width="390px"]').click();
        }
        if (shots) {
          await checkScreen(page, `미리보기 ${t.label} ${width}`, width);
          await checkBar(page, `미리보기 ${t.label} ${width}`, width, height);
          await page.waitForTimeout(300);
          await shot(page, `preview-${t.code}-${width}.png`);
        }
        await page.getByRole('button', { name: '다음', exact: true }).click();

        // 4. 확인 요청: 자동 검사 결과 → [확인 요청]
        await page.locator('[data-write-step="request"]').waitFor();
        assert.equal(await stepNow(page), 'request');
        await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
        assert.equal(await page.locator('[data-check-kind="banned"]').getAttribute('data-state'), 'done');
        assert.equal(await page.locator('[data-check-kind="privacy"]').getAttribute('data-state'), 'done');
        if (t.code === 'class_open') assert.equal(await page.locator('[data-check-kind="template"]').getAttribute('data-state'), 'done');
        assert.equal(await page.getByRole('button', { name: '공개', exact: true }).count(), 0, '운영실에게 공개 버튼');
        if (shots) {
          await checkScreen(page, `확인 요청 ${t.label} ${width}`, width);
          await checkBar(page, `확인 요청 ${t.label} ${width}`, width, height);
          await shot(page, `request-${t.code}-${width}.png`);
        }
        await request(page);
        const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
        assert.equal(post.template, t.code);
        assert.equal(post.type, t.type);
        assert.equal(post.status, 'pending');
        assert.equal(post.center_id, 'songdo');
        assert.equal(post.title, `[가짜] ${t.label} 고친 제목`);
        if (t.auto) assert.equal(post.category, t.auto);
        if (t.code === 'class_open') assert.deepEqual(post.template_data.classes.map((c) => [c.name, c.start_time, c.end_time, c.start_date]), [['[가짜] 반 A', '16:00', '17:30', '2027-06-07']]);
        else if (t.code === 'class_look') assert.deepEqual(post.template_data, { lesson: t.need.value, subject: '', grade: '', activities: [], photo_checks: post.template_data.photo_checks });
        else if (t.code === 'study_note') assert.deepEqual(post.template_data, { strength: t.need.value, subject: '', unit: '', practice: [], photo_checks: post.template_data.photo_checks });
        else assert.equal(post.template_data, null, '넣은 칸이 없으면 틀 자료 없음');
        if (needPhotos(t.code).length) assert.deepEqual(post.template_data.photo_checks.map((c) => c.url), post.images.map((i) => i.url), '사진마다 가림 기록');
        await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
        assert.equal(await page.locator('[data-write-status]').getAttribute('data-write-status'), 'pending');
        assert.match(page.url(), /\/admin\/write\/\?id=501$/);
        const listName = t.type === 'story' ? '센터 이야기 목록으로' : '공지사항 목록으로';
        assert.equal(await page.getByRole('link', { name: listName }).getAttribute('href'), t.type === 'story' ? '/admin/stories/' : '/admin/notices/');
        if (shots) {
          await checkScreen(page, `요청 뒤 ${t.label} ${width}`, width);
          await checkBar(page, `요청 뒤 ${t.label} ${width}`, width, height);
          await shot(page, `done-${t.code}-${width}.png`);
        }
        // 이 기기 보관본은 지워졌다
        assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('weiz.admin.draft')).length), 0, '보관본이 남았습니다');
      });
    }
  }

  await scenario('글 만들기: 준비 중 틀(설명회·간담회 · 실적 소식)은 누를 수 없고 "준비 중입니다"', async () => {
    const page = await newPage(390);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/`);
    await page.locator('[data-write-step="pick"]').waitFor();
    // W-C A1: 지금 쓰지 않는 틀은 접힌 묶음 안에 있다
    assert.equal(await page.locator('[data-tpl-group="closed"]').evaluate((d) => d.open), false);
    await page.locator('[data-tpl-group="closed"] > summary').click();
    for (const code of SOON) {
      const b = page.locator(`[data-template="${code}"]`);
      assert.equal(await b.isDisabled(), true, `${code} 를 누를 수 있습니다`);
      assert.match(await b.textContent(), /준비 중입니다/);
      await b.click({ force: true });
      assert.equal(await b.getAttribute('aria-pressed'), 'false');
    }
    for (const code of CLOSED) {
      const b = page.locator(`[data-template="${code}"]`);
      assert.equal(await b.isDisabled(), true, `${code}(닫힌 틀)를 누를 수 있습니다`);
      // 닫힌 틀은 "준비 중"이 아니라 어디서 쓰는지 한 줄(post-template.ts ADMISSION_CLOSED_TEXT)
      assert.equal(await b.locator('[data-soon]').count(), 0, `${code}: 준비 중 표시`);
      assert.equal(await b.locator('[data-closed]').textContent(), '입시정보는 총괄 관리자가 통합으로 씁니다. 센터 이야기 화면에 자동으로 이어집니다.');
      assert.equal(await b.locator('.adm-tpl__d').count(), 0, '닫힌 틀에 예전 설명(재작업 #94 2)');
      await b.click({ force: true });
      assert.equal(await b.getAttribute('aria-pressed'), 'false');
    }
    for (const t of READY) assert.equal(await page.locator(`[data-template="${t.code}"]`).isDisabled(), false, `${t.code} 를 누를 수 없습니다`);
    assert.equal(await page.locator('[data-template="newsletter"]').isDisabled(), false, '소식지를 누를 수 없습니다');
    assert.doesNotMatch(await page.locator('[data-template="newsletter"]').textContent(), /준비 중입니다/);
    // 틀 8개 + [센터 이모저모](틀 값은 화면용 center_misc — 원장님 요구 2026-12-16)
    assert.equal(await page.locator('[data-template]').count(), 9);
    assert.equal(await stepNow(page), 'pick');
  });

  // 원장님 요구 2026-12-16: [센터 이모저모]는 직접 쓰기 화면으로 가는 링크가 아니라 이 화면의 카드(사진 + 한 줄로 AI 글 — ai-more.e2e.mjs)
  await scenario('글 만들기: [센터 이모저모] 카드 → 이 화면 주요 정보(분류는 센터 이모저모로 정해짐 · 만들기 걸음 있음) · 360 · 1280', async () => {
    for (const width of [360, 1280]) {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/`);
      await page.locator('[data-write-step="pick"]').waitFor();
      // 센터 이야기 묶음의 직접 쓰기 카드: 내신분석 · 내신 우수자(관리자 점검 1218 F2)
      const cards = page.locator('[data-tpl-group="story"] a[data-direct-category]');
      assert.deepEqual(await cards.evaluateAll((as) => as.map((a) => a.getAttribute('data-direct-category'))), ['내신분석', '내신 우수자']);
      // 틀 단추와 같은 묶음 · 같은 카드 모양(틀 단추 뒤, 직접 쓰기 카드 앞)
      const order = await page.locator('[data-tpl-group="story"] .adm-tpl').evaluateAll((els) => els.map((e) => e.getAttribute('data-template') ?? e.getAttribute('data-direct-category')));
      assert.deepEqual(order.slice(-3), ['center_misc', '내신분석', '내신 우수자'], order.join());
      const card = page.locator('[data-tpl-group="story"] [data-template="center_misc"]');
      assert.equal((await card.locator('.adm-tpl__t').textContent()).trim(), '센터 이모저모');
      await checkScreen(page, `틀 고르기 이모저모 카드 ${width}`, width);
      await shot(page, `pick-imojomo-${width}.png`);
      await card.click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(new URL(page.url()).pathname, '/admin/write/');
      assert.equal(await page.locator('[data-auto-category]').getAttribute('data-auto-category'), '센터 이모저모');
      assert.equal(await page.locator('[data-write-step="info"] [data-field="category"]').count(), 0, '분류 칸이 보임');
      assert.deepEqual(await page.locator('[data-step-nav] li').evaluateAll((els) => els.map((e) => e.dataset.step)), ['pick', 'info', 'make', 'preview', 'request']);
    }
  });

  await scenario('글 만들기: 센터 이야기에서 오면 센터 이야기 묶음이 맨 위, [내신분석] · [내신 우수자] 카드 → 분류를 채운 직접 쓰기(관리자 점검 1218 F2) · 360 · 1280', async () => {
    for (const width of [360, 1280]) {
      const page = await newPage(width);
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=story`);
      await page.locator('[data-write-step="pick"]').waitFor();
      const order = await page.locator('[data-tpl-group]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tpl-group')));
      assert.equal(order[0], 'story', `센터 이야기 묶음이 맨 위가 아닙니다(${order})`);
      // 맨 위 묶음이 화면 첫머리에 보인다(공지사항 틀보다 위)
      const y = async (sel) => (await page.locator(sel).boundingBox()).y;
      assert.ok((await y('[data-tpl-group="story"]')) < (await y('[data-tpl-group="frequent"]')));
      await checkScreen(page, `센터 이야기 틀 고르기 ${width}`, width);
      await shot(page, `pick-story-first-${width}.png`);
      for (const category of ['내신분석', '내신 우수자']) {
        await page.goto(`${base}/admin/write/?from=story`);
        await page.locator(`[data-tpl-group="story"] a[data-direct-category="${category}"]`).click();
        await page.waitForURL((u) => u.pathname === '/admin/stories/' && u.hash === '#new');
        const field = page.locator('[data-field="category"]');
        await field.waitFor();
        assert.equal(await field.inputValue(), category);
      }
      // 공지사항에서 오면 지금처럼 자주 쓰는 글이 맨 위
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-write-step="pick"]').waitFor();
      assert.equal(await page.locator('[data-tpl-group]').first().getAttribute('data-tpl-group'), 'frequent');
    }
  });

  await scenario('글 만들기: 중간에 나간 뒤 다시 들어오면 그 걸음부터 이어 하기(목록의 "쓰던 새 글")', async () => {
    const page = await newPage(390);
    const tables = { posts: [] };
    const log = await mock(page, ref, { admin: MANAGER, tables });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.getByLabel('제목').fill('[가짜] 쓰다 만 글');
    await page.locator('[data-write-step] [data-field="body"]').fill('쓰다 만 본문');
    await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
    // 목록으로 나갔다가
    await page.getByRole('link', { name: '← 목록으로' }).click();
    await page.locator('[data-local-write]').waitFor();
    assert.match(await page.locator('[data-local-write]').textContent(), /\[가짜\] 쓰다 만 글/);
    await page.locator('[data-local-write] a').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.getByLabel('제목').inputValue(), '[가짜] 쓰다 만 글');
    assert.equal(await page.locator('[data-write-step] [data-field="body"]').inputValue(), '쓰다 만 본문');
    await page.locator('[data-resume]').waitFor();
    // 미리보기 걸음에서 새로고침하면 미리보기 걸음으로
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await page.reload();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.equal(await stepNow(page), 'preview');
    assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0, '서버에 쓰지 않았어야 합니다');
    // 버리고 처음부터
    await page.locator('[data-resume-drop]').click();
    await page.locator('[data-write-step="pick"]').waitFor();
    assert.equal(await page.locator('[data-template][aria-pressed="true"]').count(), 0);

    // 서버에 임시저장한 글: 주소가 ?id= 로 바뀌고, 고치다 나가도 이어 하기
    await page.locator('[data-template="general_notice"]').click();
    await page.getByLabel('제목').fill('[가짜] 임시저장 글');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
    assert.match(page.url(), /\?id=501$/);
    const saved = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(saved.status, 'draft');
    // 가짜 응답은 새 줄을 표에 남기지 않으므로 다시 읽을 줄을 넣어 둔다(저장 응답과 같은 값)
    tables.posts.push({ ...saved, id: 501, created_at: '2026-11-30T00:00:00Z', updated_at: null });
    assert.equal(await page.getByRole('button', { name: '이전' }).count(), 0, '저장한 글은 틀 고르기로 돌아가지 않음');
    await page.locator('[data-write-step] [data-field="body"]').fill('저장 뒤 고친 본문');
    await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
    await page.reload();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-write-step] [data-field="body"]').inputValue(), '저장 뒤 고친 본문');
  });

  for (const width of [360, 1440]) {
    await scenario(`글 만들기 ${width}px: 돌려보낸 글은 사유가 보이고 주요 정보부터 → 다시 확인 요청`, async () => {
      const page = await newPage(width);
      const posts = [
        {
          id: 31, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 돌려보낸 학급 안내', summary: null, body: '안내 문장', images: [], attachments: [],
          cover_url: null, pinned: false, consent_confirmed: false, status: 'draft', published_at: null, updated_at: '2026-12-05T00:00:00Z', created_at: '2026-12-04T00:00:00Z',
          requested_at: '2026-12-04T01:00:00Z', reviewed_at: '2026-12-05T00:00:00Z', return_reason: '[가짜] 개강일을 확인해 주세요', template: 'class_open',
          template_data: { classes: [{ name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월'], start_time: '16:00', end_time: '', start_date: '2027-06-07', desc: '' }] },
        },
      ];
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts } });
      // 목록 카드의 [수정]이 글 만들기 화면으로
      await page.goto(`${base}/admin/notices/`);
      const edit = page.locator('[data-post-id="31"] a', { hasText: '고치기' });
      await edit.waitFor();
      assert.equal(await edit.getAttribute('href'), '/admin/write/?id=31');
      await edit.click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await stepNow(page), 'info');
      assert.match(await page.locator('[data-return-reason]').textContent(), /개강일을 확인해 주세요/);
      assert.equal(await page.locator('[data-step-nav] [data-step="pick"]').getAttribute('data-done'), '');
      await checkScreen(page, `돌려보낸 글 ${width}`, width);
      await shot(page, `returned-${width}.png`);
      await page.locator('[data-class-row="1"] [data-class-field="start_date"]').fill('2027-06-14');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      // 만들기(AI) 걸음은 건너뛴다(직접 쓴 글)
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await request(page);
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
      assert.equal(patch.body.status, 'pending');
      assert.equal(patch.body.template, undefined, '고칠 때 template 칸을 보냈습니다');
      assert.equal(patch.body.template_data.classes[0].start_date, '2027-06-14');
      assert.ok(patch.search.includes('updated_at=eq.'), '읽은 뒤 바뀌었는지 조건이 없습니다');
      await page.locator('[data-write-done="pending"]').waitFor();
      // 요청 취소하고 고치기 → 주요 정보로
      await page.getByRole('button', { name: '요청 취소하고 고치기' }).click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'posts').at(-1).body.status, 'draft');
    });
  }

  for (const width of [360, 1440]) {
    await scenario(`글 만들기 ${width}px: 자동 검사에 막힘(전화번호) — 요청을 보내지 않음`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=story`);
      await page.locator('[data-template="class_look"]').click();
      await page.getByLabel('제목').fill('가짜 시험 수업 살펴보기');
      await page.getByLabel('어떤 수업이었나요?').fill('가짜 시험 수업');
      await page.locator('[data-write-step] [data-field="body"]').fill('문의는 010-1234-5678 로 주세요.');
      await passMask(page, needPhotos('class_look'));
      await page.getByRole('button', { name: '다음', exact: true }).click();
      // 만들기 걸음(AI, 화면 P5)은 [다음]으로 지난다
      await page.locator('[data-write-step="make"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check="blocked"]').waitFor();
      assert.equal(await page.locator('[data-check-kind="privacy"]').getAttribute('data-state'), 'bad');
      await page.getByRole('button', { name: '확인 요청', exact: true }).click();
      await page.getByText('자동 검사에 걸려 확인 요청하지 않았습니다.', { exact: false }).waitFor();
      await page.getByRole('button', { name: '확인 요청', exact: true }).click();
      await page.getByText('자동 검사에 걸려 확인 요청하지 않았습니다.', { exact: false }).waitFor();
      assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0, '막혔는데 저장 요청이 갔습니다');
      await checkScreen(page, `검사 막힘 ${width}`, width);
      await checkBar(page, `검사 막힘 ${width}`, width, height);
      await shot(page, `blocked-${width}.png`);
      // 고치면 통과
      await page.getByRole('button', { name: '이전' }).click();
      await page.locator('[data-write-step="preview"] [data-field="body"]').fill('수업 모습을 전합니다.');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-check="ok"]').waitFor();
      await request(page);
    });
  }

  await scenario('글 만들기 1440px 원장님: 센터는 기본값 없이 고르기(통합도 보기 — 원장 결정 2026-12-21) · 마지막 걸음 [공개] → 공개했습니다', async () => {
    const page = await newPage(1440);
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-write-step="pick"]').waitFor();
    assert.deepEqual(await page.locator('[data-step-nav] li').allTextContents().then((x) => x.map((s) => s.replace(' (끝남)', ''))), ['틀 고르기', '주요 정보', '미리보기', '공개']);
    await page.locator('[data-template="general_notice"]').click();
    const center = page.locator('[data-write-step] [data-field="center_id"]');
    await center.waitFor();
    // 원장 결정 2026-12-21: 첫 보기는 "센터를 고르세요"(기본값 없음), 통합은 고르는 보기 하나
    assert.equal((await center.locator('option').first().textContent()).trim(), '센터를 고르세요');
    assert.equal(await center.inputValue(), '');
    assert.ok((await center.locator('option').allTextContents()).includes('통합 (5개 센터 전체)'), '글의 센터 칸 통합 이름이 머리글과 다름');
    await page.getByLabel('제목').fill('가짜 시험 통합 공지');
    await page.locator('[data-write-step] [data-field="body"]').fill('가짜 시험 본문입니다.');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    // 고르지 않고 [다음] → 센터 칸에서 멈춘다
    await page.locator('[data-post-error]:not([hidden]), [data-field-error]').first().waitFor();
    assert.match(await page.locator('[data-post-error]:not([hidden]), [data-field-error]').first().textContent(), /센터를 고르세요/);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'center_id');
    assert.equal(await page.locator('[data-write-step="info"]').count(), 1);
    await center.selectOption({ label: '통합 (5개 센터 전체)' });
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-check="ok"]').waitFor();
    assert.equal(await page.getByRole('button', { name: '확인 요청', exact: true }).count(), 0);
    await request(page, '공개');
    const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(post.status, 'published');
    assert.equal(post.center_id, null);
    await page.getByText('공개했습니다', { exact: true }).waitFor();
  });
  // 마지막 훑어보기 1221b G6: 머리글 센터 고르기와 글의 센터 칸이 통합을 같은 이름으로("5개 센터 전체" · "5개 센터 공통" 두 가지였다)
  for (const width of [360, 1280]) {
    await scenario(`글 만들기 ${width}px 원장님: 머리글 센터 고르기 · 글의 센터 칸의 통합 이름이 같음(1221b G6)`, async () => {
      const page = await newPage(width, { height: 844 });
      await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="general_notice"]').click();
      const center = page.locator('[data-write-step] [data-field="center_id"]');
      await center.waitFor();
      const head = (await page.locator('[data-admin-scope-select] option[value=""]').textContent()).trim();
      const hub = (await center.locator('option').allTextContents()).map((s) => s.trim()).filter((s) => s.startsWith('통합'));
      assert.equal(head, '통합 (5개 센터 전체)', `${width}: 머리글 통합 이름`);
      assert.deepEqual(hub, [head], `${width}: 글의 센터 칸 통합 이름이 머리글과 다름`);
      await center.selectOption({ label: head });
      await shot(page, `hub-name-${width}.png`);
    });
  }
  // PR #291 채점 막힘 2: 통합을 고른 새 공지를 기기 보관본으로 이어 쓰면(목록 → 이어 쓰기 · 새로 고침) 통합 그대로, 고르지 않은 보관본은 그대로 비어 있음
  for (const width of [360, 1280]) {
    await scenario(`PR291 막힘2 글 만들기 ${width}px 원장님: 통합을 고른 새 공지 → 기기 보관본 이어 쓰기 · 새로 고침에도 통합 그대로 · 고르지 않은 보관본은 "센터를 고르세요"`, async () => {
      const page = await newPage(width, { height: 844 });
      await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="general_notice"]').click();
      const center = page.locator('[data-write-step] [data-field="center_id"]');
      await center.waitFor();
      await center.selectOption({ label: '통합 (5개 센터 전체)' });
      await page.getByLabel('제목').fill('가짜 시험 통합 보관본');
      await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
      await page.waitForTimeout(800);
      await page.getByRole('link', { name: '← 목록으로' }).click();
      await page.locator('[data-local-write] a').click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await page.getByLabel('제목').inputValue(), '가짜 시험 통합 보관본');
      assert.equal(await center.inputValue(), 'hub', '이어 쓰기에서 통합이 비었습니다');
      await page.screenshot({ path: path.join(OUT, `pr291-hub-resume-${width}.png`) });
      await page.reload();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await center.inputValue(), 'hub', '새로 고침 뒤 통합이 비었습니다');
      await page.locator('[data-write-step] [data-field="body"]').fill('가짜 시험 본문입니다.');
      await page.getByRole('button', { name: '다음', exact: true }).click();
      await page.locator('[data-write-step="preview"]').waitFor();
      assert.equal(await page.locator('[data-field-error]').count(), 0);
      // 고르지 않은 보관본: 버리고 새로 → 고르지 않고 보관 → 이어 쓰기 → 그대로 "센터를 고르세요"
      await page.locator('[data-resume-drop]').click();
      await page.locator('[data-write-step="pick"]').waitFor();
      await page.locator('[data-template="general_notice"]').click();
      await center.waitFor();
      await page.getByLabel('제목').fill('가짜 시험 센터 안 고른 보관본');
      await page.getByText('이 기기에 자동 보관', { exact: false }).waitFor();
      await page.waitForTimeout(800);
      await page.reload();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await center.inputValue(), '', '고르지 않았는데 센터가 채워졌습니다');
    });
  }
  // 본문 서식 버튼(editor/body-field.ts — 글쓰기 화면과 같은 조각): 2걸음 · 3걸음 모두, 표 넣기는 360px 에서
  for (const width of [360, 1440]) {
    await scenario(`글 만들기 ${width}px: 2 · 3걸음 본문 서식 버튼(소제목 · 굵게 · 목록 · 링크 · 표 · 사진) → 미리보기에 같은 모양`, async () => {
      const height = 844;
      const page = await newPage(width, { height });
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-template="general_notice"]').click();
      await page.getByLabel('제목').fill('가짜 시험 서식 글');
      const area = page.locator('[data-write-step] [data-field="body"]');
      const bar = page.locator('[data-write-step] .adm-fmtbar [data-format]');
      assert.deepEqual(await bar.evaluateAll((els) => els.map((e) => e.getAttribute('data-format'))), ['heading', 'bold', 'bullet', 'ordered', 'link', 'table', 'photo']);
      await area.fill('수업 소개');
      await page.locator('[data-format="heading"]').click();
      assert.equal(await area.inputValue(), '## 수업 소개');
      // 표 넣기(360px 에서도 칸을 세로로 쌓은 입력)
      await area.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
      await page.locator('[data-format="table"]').click();
      const panel = page.locator('[data-table-panel]');
      await panel.waitFor();
      await panel.getByLabel('칸 수').selectOption('2');
      await panel.getByLabel('줄 수').selectOption('1');
      await panel.locator('[data-table-cell="h-0"]').fill('요일');
      await panel.locator('[data-table-cell="h-1"]').fill('시간');
      await panel.locator('[data-table-cell="0-0"]').fill('월');
      await panel.locator('[data-table-cell="0-1"]').fill('16:00');
      await checkScreen(page, `2걸음 표 넣기 ${width}`, width);
      if (width === 360) await shot(page, 'format-table-360.png');
      await panel.locator('[data-table-insert]').click();
      assert.equal(await area.inputValue(), '## 수업 소개\n\n| 요일 | 시간 |\n| --- | --- |\n| 월 | 16:00 |\n');
      await checkBar(page, `2걸음 서식 ${width}`, width, height);
      await page.getByRole('button', { name: '다음', exact: true }).click();

      // 3걸음: 같은 서식 버튼 · 고치면 미리보기에 바로
      await page.locator('[data-write-step="preview"]').waitFor();
      const area3 = page.locator('[data-write-step="preview"] [data-field="body"]');
      assert.equal(await area3.inputValue(), '## 수업 소개\n\n| 요일 | 시간 |\n| --- | --- |\n| 월 | 16:00 |\n');
      assert.equal(await page.locator('[data-write-step="preview"] .adm-fmtbar [data-format]').count(), 7);
      const frame = page.frameLocator('[data-preview-frame]');
      await waitDrawn(page, 0);
      assert.equal(await frame.locator('.post-body h2').first().textContent(), '수업 소개');
      assert.ok(await frame.locator('.post-body .post-table').count(), '본문 표가 없습니다');
      const before = await drawnNow(page);
      await area3.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length));
      await page.locator('[data-write-step="preview"] [data-format="bold"]').click();
      assert.match(await area3.inputValue(), /\*\*굵게 할 글자\*\*$/);
      await waitDrawn(page, before);
      assert.equal(await frame.locator('.post-body strong').first().textContent(), '굵게 할 글자');
      await page.locator('[data-write-step="preview"] [data-format="link"]').click();
      await page.locator('[data-write-step="preview"] [data-link-url]').fill('example.com');
      await page.locator('[data-write-step="preview"] [data-link-insert]').click();
      assert.match(await area3.inputValue(), /\[굵게 할 글자\]\(https:\/\/example\.com\/\)/);
      await checkScreen(page, `3걸음 서식 ${width}`, width);
      await checkBar(page, `3걸음 서식 ${width}`, width, height);
      if (width === 360) await shot(page, 'format-preview-360.png');
    });
  }

  // 360px 미리보기는 실제 휴대폰 폭 그대로(상자 여백 없음) — 방문자 화면 머리의 센터 이름이 잘리지 않는다
  await scenario('360px 미리보기 폭: 글 만들기 3걸음 · 확인 대기 글 확인 모두 iframe 360px · 센터 이름 잘림 없음', async () => {
    const check = async (page, label) => {
      const f = page.locator('[data-preview-pane] iframe');
      await f.evaluate((fr) => new Promise((r) => (fr.contentDocument?.readyState === 'complete' ? r() : fr.addEventListener('load', r))));
      const box = await f.evaluate((fr) => { const r = fr.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), inner: fr.contentWindow.innerWidth }; });
      assert.deepEqual(box, { x: 0, w: 360, inner: 360 }, `${label}: 미리보기 폭`);
      const name = page.frameLocator('[data-preview-pane] iframe').locator('.center-header__name').first();
      await name.waitFor();
      const cut = await name.evaluate((el) => ({ t: el.textContent, cut: el.scrollWidth > el.clientWidth + 1 }));
      assert.deepEqual(cut, { t: '송도센터', cut: false }, `${label}: 센터 이름이 잘림`);
      const doc = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(doc <= 360, `${label}: 가로 스크롤 ${doc}px`);
    };
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.getByLabel('제목').fill('가짜 시험 폭 확인');
    await page.locator('[data-write-step] [data-field="body"]').fill('가짜 시험 본문입니다.');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    await check(page, '글 만들기 3걸음');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'preview-width-360.png') });

    const owner = await newPage(360);
    const row = {
      id: 21, type: 'notice', center_id: 'songdo', category: null, title: '가짜 시험: 송도 12월 공지', summary: null, body: '가짜 시험 본문입니다.', cover_url: null, images: [], attachments: [],
      pinned: false, consent_confirmed: false, status: 'pending', published_at: null, requested_at: '2026-12-05T01:00:00Z', reviewed_at: null, return_reason: null,
      created_at: '2026-11-30T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
    };
    const t = { posts: [row], events: [], results: [] };
    await mock(owner, ref, { admin: OWNER, tables: t, counts: { posts: (q) => (q.includes('status=eq.pending') ? 1 : 0), events: 0, results: 0, inquiries: 0 }, filterState: true });
    await owner.goto(`${base}/admin/review/#post-21`);
    await owner.locator('[data-preview-pane] iframe').waitFor();
    await check(owner, '확인 대기 글 확인');
    await owner.waitForTimeout(300);
    await owner.screenshot({ path: path.join(OUT, 'review-preview-width-360.png') });
  });

  await scenario('글쓰기 화면(#new): 새 글은 틀을 고를 수 없음 — 공지사항 · 센터 이야기는 [글 만들기] 안내, 입시정보는 안내 없음', async () => {
    const page = await newPage(390);
    const log = await mock(page, ref, { admin: OWNER, tables: { posts: [] } });
    for (const [list, from] of [['notices', 'notice'], ['stories', 'story']]) {
      await page.goto(`${base}/admin/${list}/#new`);
      await page.reload();
      await page.getByLabel('제목').waitFor();
      assert.equal(await page.getByLabel('글 틀').count(), 0, `${list}: 글 틀 고르기 칸이 있습니다`);
      assert.equal(await page.locator('[data-template-fixed]').count(), 0);
      assert.equal(await page.locator('[data-template-note] a').getAttribute('href'), `/admin/write/?from=${from}`);
    }
    await page.goto(`${base}/admin/admission/#new`);
    await page.reload();
    await page.getByLabel('제목').waitFor();
    assert.equal(await page.locator('[data-template-note]').count(), 0);
    // 이 화면의 새 글 저장은 template 칸 없음(null)
    await page.goto(`${base}/admin/notices/#new`);
    await page.reload();
    await page.getByLabel('제목').fill('가짜 시험 틀 없는 글');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
    const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(post.template ?? null, null);
  });
  // ── 6단계 채점(docs/quality/2026-12-07-stage6.md) W1 ~ W6 · W11 ──────────────────────────────
  const DRAFT = 'weiz.admin.draft';
  const postRow = (o) => ({
    type: 'notice', center_id: 'songdo', category: null, summary: null, body: '가짜 시험 본문입니다.', images: [], attachments: [], cover_url: null, pinned: false,
    consent_confirmed: false, status: 'draft', published_at: null, requested_at: null, reviewed_at: null, return_reason: null, template_data: null,
    created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-05T00:00:00Z', ...o,
  });
  const draftOf = (o) => ({
    v: 1, savedAt: Date.now(), baseUpdatedAt: null, template: 'general_notice', templateData: null, cover: null, images: [], files: [], fresh: [], step: 'info',
    fields: { center_id: 'songdo', title: '[가짜] 기기 제목', category: '', summary: '', body: '가짜 시험 기기 본문', pinned: false, consent: false },
    ...o,
  });
  const putDraft = (page, key, d) => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [key, d]);
  const draftKeys = (page) => page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).sort(), DRAFT);
  const writes = (log) => log.filter((l) => l.table === 'posts' && l.method !== 'GET' && l.method !== 'HEAD');

  await scenario('W1 준비 중 틀: 서버 글 · 기기 보관값 어느 길로도 저장 · 확인 요청 · 공개되지 않음(글 만들기 · 글쓰기 · 확인 대기 화면)', async () => {
    // 운영실: 실적 소식 임시저장 글을 ?id= 로 열면 글쓰기 화면으로 넘어가고, 저장 · 확인 요청 버튼이 없다(설명회·간담회는 5단계에서 열림 — event.e2e.mjs)
    const page = await newPage(390);
    const posts = [postRow({ id: 61, type: 'story', title: '[가짜] 실적 소식 글', template: 'result_news' })];
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts } });
    await page.goto(`${base}/admin/write/?id=61`);
    await page.waitForURL(/\/admin\/stories\/#edit-61$/);
    await page.locator('[data-template-soon]').waitFor();
    assert.equal(await page.locator('[data-template-soon]').textContent(), '실적 소식 틀은 준비 중이라 저장 · 확인 요청 · 공개할 수 없습니다.');
    assert.deepEqual(await page.locator('[data-post-actions] button').allTextContents(), ['미리보기']);

    // 기기 보관값을 준비 중 틀로 고쳐 넣고 4걸음(확인 요청)으로: 틀을 버리고 1걸음부터, 서버에 쓰지 않음
    for (const code of [...SOON, ...CLOSED]) {
      await putDraft(page, `${DRAFT}:${MANAGER.id}:write:new`, draftOf({ template: code, step: 'request', fields: { ...draftOf({}).fields, body: '' } }));
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-write-step="pick"]').waitFor();
      assert.equal(await stepNow(page), 'pick', `${code}: 1걸음이 아닙니다`);
      assert.equal(await page.locator('[data-template][aria-pressed="true"]').count(), 0, `${code}: 준비 중 틀이 골라져 있습니다`);
      assert.equal(await stepNow(page), 'pick');
    }
    assert.deepEqual(writes(log), [], '준비 중 틀로 서버에 썼습니다');

    // 원장님: 실적 소식 확인 대기 글 — 글 만들기 → 글쓰기 화면([돌려보내기]만), 확인 대기 화면 [공개] → 막힘
    const owner = await newPage(390);
    const pending = postRow({ id: 62, type: 'story', title: '[가짜] 실적 소식 글', template: 'result_news', status: 'pending', requested_at: '2026-12-05T01:00:00Z' });
    const olog = await mock(owner, ref, {
      admin: OWNER,
      tables: { posts: [pending], events: [], results: [] },
      counts: { posts: (q) => (q.includes('status=eq.pending') ? 1 : 0), events: 0, results: 0, inquiries: 0 },
    });
    await owner.goto(`${base}/admin/write/?id=62`);
    await owner.waitForURL(/\/admin\/stories\/#edit-62$/);
    await owner.locator('[data-template-soon]').waitFor();
    assert.deepEqual(await owner.locator('[data-post-actions] button').allTextContents(), ['미리보기', '돌려보내기']);
    await owner.goto(`${base}/admin/review/#post-62`);
    await owner.getByRole('button', { name: '공개', exact: true }).click();
    await owner.getByText('실적 소식 틀은 준비 중이라 저장 · 확인 요청 · 공개할 수 없습니다.').waitFor();
    assert.deepEqual(writes(olog), [], '준비 중 틀 글을 공개했습니다');
  });

  await scenario('W2 공용 PC: 로그아웃하면 이 계정의 기기 보관본을 지움(건수를 묻고, 취소하면 그대로) · 다른 계정 것은 남음 · 7일 지난 보관본은 지움', async () => {
    const page = await newPage(390);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.getByLabel('제목').fill('[가짜] 김가짜 학생(중2) 성적');
    await page.locator('[data-write-step] [data-field="body"]').fill('가짜 시험 본문');
    // 자동 보관(0.6초)을 기다리지 않고 바로 로그아웃해도 건수에 든다
    const other = `${DRAFT}:00000000-0000-0000-0000-00000000000c:notice:new`;
    const old = `${DRAFT}:00000000-0000-0000-0000-00000000000d:story:new`;
    await putDraft(page, other, draftOf({}));
    await putDraft(page, old, draftOf({ savedAt: Date.now() - 8 * 24 * 60 * 60 * 1000 }));
    // 확인창: 첫 번째는 취소, 두 번째는 확인(시험 도구의 자동 수락 대신 window.confirm 을 바꿔 묻는 말을 받는다)
    await page.evaluate(() => {
      window.__asked = [];
      window.confirm = (m) => (window.__asked.push(m), window.__asked.length > 1);
    });
    await page.locator('[data-admin-logout]').click();
    await page.waitForTimeout(300);
    const asked = await page.evaluate(() => window.__asked);
    assert.match(asked[0] ?? '', /서버에 저장하지 않은 글 1건이 이 기기에 남아 있습니다\. 로그아웃하면 이 기기에서 지워집니다/);
    assert.ok((await draftKeys(page)).includes(`${DRAFT}:${MANAGER.id}:write:new`), '취소했는데 보관본이 지워졌습니다');
    assert.match(page.url(), /\/admin\/write\//);
    await page.locator('[data-admin-logout]').click();
    await page.waitForURL(/\/admin\/login\/$/);
    await page.locator('[data-login-google]').waitFor();
    const left = await draftKeys(page);
    assert.deepEqual(left, [other], `로그아웃 뒤 남은 보관본: ${left.join(', ')}`);
    const raw = await page.evaluate(() => JSON.stringify(localStorage));
    assert.doesNotMatch(raw, /김가짜 학생/, '로그아웃 뒤 쓰던 글이 평문으로 남았습니다');

    // 다른 계정(원장님)으로 같은 브라우저: 운영실의 남은 보관본은 보이지 않는다
    await putDraft(page, `${DRAFT}:${MANAGER.id}:write:new`, draftOf({ fields: { ...draftOf({}).fields, title: '[가짜] 운영실이 쓰던 글' } }));
    const owner = await page.context().newPage();
    await mock(owner, ref, { admin: OWNER, tables: { posts: [] } });
    await owner.goto(`${base}/admin/notices/`);
    await owner.locator('[data-post-list], .adm-list, [data-admin-body]').first().waitFor();
    await owner.waitForTimeout(300);
    assert.equal(await owner.locator('[data-local-write]').count(), 0, '다른 계정의 보관본이 보입니다');
    assert.doesNotMatch(await owner.locator('[data-admin-body]').textContent(), /운영실이 쓰던 글/);
    await owner.goto(`${base}/admin/write/?from=notice`);
    await owner.locator('[data-write-step="pick"]').waitFor();
    assert.equal(await owner.locator('[data-resume]').count(), 0);
  });

  // 관리자 점검 1220 가-1: 쓰다 둔 새 글이 4걸음(확인 요청)으로 남아 있어도 [새 ○○ 쓰기]에 이어 쓰기 안내 · 두 단추가 보이고, 다른 종류면 알린다
  for (const width of [360, 1280]) {
    await scenario(`점검1220 가-1 ${width}px: 확인 요청 걸음으로 남은 설명회 글 — [새 공지사항 쓰기]에도 이어 쓰기 안내 · 다른 종류 알림 · [버리고 처음부터](한 번 더 묻기)`, async () => {
      // 버리기 확인 창: 물은 글을 모으고, answer 대로 [확인] · [취소]
      const asked = [];
      let answer = false;
      const page = await newPage(width, {
        onDialog: (d) => {
          asked.push(d.message());
          return answer ? d.accept() : d.dismiss();
        },
      });
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [] } });
      await page.goto(`${base}/admin/notices/`);
      const key = `${DRAFT}:${MANAGER.id}:write:new`;
      const eventDraft = draftOf({
        template: 'event_notice',
        step: 'request',
        fields: { ...draftOf({}).fields, title: '[가짜] 겨울 설명회 안내', body: '가짜 시험 설명회 안내 본문입니다.' },
        templateData: {
          topics: ['가짜 시험 영재원 준비'],
          event: { kind: 'briefing', at: '2099-01-16T10:30', end: '12:00', apply: '2099-01-13', location: '가짜 시험 2층 작은 강의실', target: '중1~중2 학부모', target_grades: [], enrolled_only: false, capacity: '30' },
        },
      });
      await putDraft(page, key, eventDraft);
      await page.goto(`${base}/admin/write/?from=notice`);
      const box = page.locator('[data-resume]');
      await box.waitFor();
      assert.equal(await stepNow(page), 'request', '확인 요청 걸음으로 이어 쓴다(점검에서 본 상태)');
      assert.match(await box.textContent(), /자동 보관한 내용으로 이어 합니다\./);
      assert.equal(
        await box.locator('[data-resume-kind]').textContent(),
        '이 기기에 남은 글은 설명회·간담회·행사 글입니다. 공지사항 글을 쓰려면 이 글을 [서버에 두고 새 글 쓰기]로 임시저장하거나 [버리고 처음부터]를 누르세요.',
      );
      assert.deepEqual(await box.locator('button').allTextContents(), ['서버에 두고 새 글 쓰기', '버리고 처음부터']);
      await shot(page, `resume-request-${width}.png`);
      await checkScreen(page, `확인 요청 걸음 이어 쓰기 ${width}`, width);

      // 같은 종류(설명회 화면에서 연 새 글)면 다른 종류 알림은 없다
      await page.goto(`${base}/admin/write/?from=events&template=event_notice`);
      await page.locator('[data-resume]').waitFor();
      assert.equal(await page.locator('[data-resume-kind]').count(), 0);

      // 버리기는 한 번 더 묻는다: [취소]면 그대로, [확인]이면 지우고 처음부터(누른 종류의 틀 고르기)
      await page.goto(`${base}/admin/write/?from=notice`);
      await page.locator('[data-resume]').waitFor();
      await page.locator('[data-resume-drop]').click();
      assert.deepEqual(asked, ['이 기기에 남은 내용을 버릴까요? 되돌릴 수 없습니다.']);
      assert.deepEqual(await draftKeys(page), [key], '취소했는데 보관본이 지워졌습니다');
      answer = true;
      await page.locator('[data-resume-drop]').click();
      await page.locator('[data-write-step="pick"]').waitFor();
      assert.equal(await page.locator('[data-resume]').count(), 0);
      assert.deepEqual(await draftKeys(page), []);
      assert.deepEqual(writes(log), [], '이 흐름은 서버에 쓰지 않는다');
    });
  }

  await scenario('W3 확인 대기 글 + 남은 기기 보관본: 요청한 글 카드에 서버 제목, 보관본은 지움', async () => {
    const page = await newPage(390);
    const row = postRow({ id: 71, title: '[가짜] 서버 제목', template: 'general_notice', status: 'pending', requested_at: '2026-12-05T01:00:00Z' });
    const key = `${DRAFT}:${MANAGER.id}:notice:71`;
    await mock(page, ref, { admin: MANAGER, tables: { posts: [row] } });
    await page.goto(`${base}/admin/notices/`);
    await putDraft(page, key, draftOf({ baseUpdatedAt: row.updated_at, step: 'preview' }));
    await page.goto(`${base}/admin/write/?id=71`);
    await page.locator('[data-write-card]').waitFor();
    assert.equal(await stepNow(page), 'request');
    assert.equal(await page.locator('[data-write-card] .adm-card__title').textContent(), '[가짜] 서버 제목');
    assert.equal(await page.locator('[data-resume]').count(), 0);
    assert.deepEqual(await draftKeys(page), [], '확인 대기 글의 보관본이 남았습니다');
  });

  await scenario('W4 서버본이 더 새것: 어느 것으로 이어 할지 묻는다(묻기 전에는 칸 없음) — 이 기기 글 / 서버 글', async () => {
    const key = `${DRAFT}:${MANAGER.id}:notice:72`;
    const row = postRow({ id: 72, title: '[가짜] 서버에서 고친 제목', template: 'general_notice', updated_at: '2026-12-06T00:00:00Z' });
    const local = draftOf({ baseUpdatedAt: '2026-12-05T00:00:00Z' });
    for (const pick of ['local', 'server']) {
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [{ ...row }] } });
      await page.goto(`${base}/admin/notices/`);
      await putDraft(page, key, local);
      await page.goto(`${base}/admin/write/?id=72`);
      await page.locator('[data-conflict]').waitFor();
      assert.equal(await page.locator('[data-write-step]').count(), 0, '고르기 전에 칸이 보입니다');
      assert.match(await page.locator('[data-conflict]').textContent(), /자동 보관한 뒤 서버의 글이 바뀌었습니다/);
      if (pick === 'local') {
        await checkScreen(page, 'W4 고르기 360', 360);
        await shot(page, 'conflict-360.png');
      }
      await page.locator(pick === 'local' ? '[data-conflict-local]' : '[data-conflict-server]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      assert.equal(await page.getByLabel('제목').inputValue(), pick === 'local' ? '[가짜] 기기 제목' : '[가짜] 서버에서 고친 제목');
      if (pick === 'server') assert.deepEqual(await draftKeys(page), [], '서버 글을 골랐는데 보관본이 남았습니다');
      await page.getByRole('button', { name: '임시저장' }).click();
      await page.getByText('임시저장했습니다.', { exact: false }).waitFor();
      const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
      assert.equal(patch.body.title, pick === 'local' ? '[가짜] 기기 제목' : '[가짜] 서버에서 고친 제목');
      assert.ok(patch.search.includes('updated_at=eq.2026-12-06'), '방금 읽은 서버 글 조건이 아닙니다');
    }
  });

  // 일반 공지는 만들기(AI) 걸음이 더해져 5단계다(원장님 요구 2026-12-16) — 본문을 직접 쓰면 만들기 걸음을 건너 미리보기로
  await scenario('W5 걸음을 넘기면 새 걸음 제목에 초점 · 화면 읽기 도구에 "5단계 중 N단계" 알림', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    const now = () => page.evaluate(() => ({ title: document.activeElement?.hasAttribute('data-step-title') ? document.activeElement.textContent : document.activeElement?.tagName, say: document.querySelector('[data-step-announce]')?.textContent }));
    assert.deepEqual(await now(), { title: '5단계 중 2단계 주요 정보', say: '5단계 중 2단계 주요 정보' });
    await page.getByLabel('제목').fill('[가짜] 초점 시험');
    await page.locator('[data-write-step] [data-field="body"]').fill('가짜 시험 본문');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    assert.deepEqual(await now(), { title: '5단계 중 4단계 미리보기', say: '5단계 중 4단계 미리보기' });
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="request"]').waitFor();
    assert.deepEqual(await now(), { title: '5단계 중 5단계 확인 요청', say: '5단계 중 5단계 확인 요청' });
    await page.getByRole('button', { name: '이전' }).click();
    assert.equal((await now()).title, '5단계 중 4단계 미리보기');
    // 검사에 걸려 앞 걸음으로 가면 걸린 칸에 초점(미리보기 [이전]은 만들기 걸음 — AI 를 붙인 틀과 같음 — 한 번 더 [이전]으로 주요 정보)
    await page.getByRole('button', { name: '이전' }).click();
    await page.locator('[data-write-step="make"]').waitFor();
    await page.getByRole('button', { name: '이전' }).click();
    await page.getByLabel('제목').fill('');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-field')), 'title');
    await checkScreen(page, 'W5 2걸음 360', 360);
  });

  await scenario('W6 고치기가 0줄 — 서버 글이 그대로면 "다른 곳에서 먼저 바뀜"이 아니라 권한 · 없는 글 문구', async () => {
    const page = await newPage(390);
    const row = postRow({ id: 73, title: '[가짜] 권한 없는 글', template: 'general_notice' });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [row] } });
    // RLS 로 고치기가 0줄(읽기는 됨): PATCH 만 빈 결과로
    await page.route((u) => u.pathname.endsWith('/rest/v1/posts'), (route) => {
      const req = route.request();
      if (req.method() !== 'PATCH') return route.fallback();
      return (req.headers().accept ?? '').includes('vnd.pgrst.object')
        ? route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' } })
        : route.fulfill({ json: [] });
    });
    await page.goto(`${base}/admin/write/?id=73`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('글을 찾을 수 없거나 이 글을 고칠 권한이 없습니다. 덮어쓰지 않았습니다.', { exact: false }).waitFor();
    assert.equal(await page.getByText('다른 곳에서 먼저 바뀌었습니다', { exact: false }).count(), 0);
  });

  await scenario('W11 3걸음 [사진]: 2걸음에서 사진을 다 올리면 본문에 넣고 3걸음으로 돌아온다', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await page.getByLabel('제목').fill('[가짜] 사진 시험');
    await page.locator('[data-write-step] [data-field="body"]').fill('가짜 시험 본문');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-write-step="preview"]').waitFor();
    const jpeg = Buffer.from(
      await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 40;
        c.height = 30;
        const g = c.getContext('2d');
        g.fillStyle = '#3a6';
        g.fillRect(0, 0, 40, 30);
        return c.toDataURL('image/jpeg').split(',')[1];
      }),
      'base64',
    );
    const chooser = page.waitForEvent('filechooser');
    await page.locator('[data-write-step="preview"] [data-format="photo"]').click();
    await (await chooser).setFiles({ name: 'p1.jpg', mimeType: 'image/jpeg', buffer: jpeg });
    // 공지 사진도 가리기 창을 거친다(원장님 요구 2026-12-22)
    await waitMask(page);
    await confirmMask(page);
    await page.locator('[data-write-step="preview"]').waitFor({ timeout: 30_000 });
    assert.equal(await stepNow(page), 'preview');
    assert.match(await page.locator('[data-write-step="preview"] [data-field="body"]').inputValue(), /\[이미지 1\]/);
  });

  // 입력 쉽게 W-C(write-wc.e2e.mjs): 틀 한 번에 · 메모 → 칸 채우기 · 노란 칸 · 되돌리기 · 접기 · 지난 글 · 본문 도움말
  await writeWcScenarios({ scenario, newPage, ref, base });
}
