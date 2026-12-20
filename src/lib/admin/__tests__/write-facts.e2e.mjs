/**
 * 글 만들기 — 요점 상자 틀 3종(일반 공지 · 수업 살펴보기 · 우수 학습노트) 입력 화면 가짜 응답 시험(글 자동화 8단계 W2, 계획서 Nb3Vx8Qm2Tc6Lr9 1-G).
 * editor.e2e.mjs 가 같은 미리보기 서버 · 브라우저로 이어서 부른다. 실제 DB · 보관함 · AI 를 부르지 않는다(도구는 mock.mjs).
 *
 * - 틀마다 두 길(360 · 1280): "가장 적게"(제목 · 필수 한 줄 · 본문) · "모두 넣기"(모든 칸) → 미리보기 → 확인 요청.
 *   저장 요청의 template_data = factsSaveData(틀, 넣은 값), category = 틀의 분류(센터 이야기), 걸음마다 캡처.
 * - 필수 칸이 비면 그 칸에 커서 + 칸 아래 고치는 법 · 칸을 떠나면 형식 문제를 칸 아래에(끝나는 시간)
 * - 목록 칸: Enter 로 다음 줄 · [위로][아래로] · [빼기] 뒤 [되살리기] · 줄 수 한도
 * - 수업 살펴보기 · 우수 학습노트: 사진 칸(가리기 도움말) · 서식 줄 [사진], 확인 요청 전에 사진을 가리기 화면으로 올림(수업 살펴보기 3장 · 학습노트 1장,
 *   photo-mask.e2e.mjs passMask — 가리기 누름은 누름 수에 넣지 않는다). 일반 공지: 사진 칸 도움말
 * - 나가기 전에 묻기(← 목록으로) · 임시저장(걸린 값이 있으면 막음, 넣은 값이 없으면 template_data null)
 * - 자판만으로 끝까지(틀 고르기 → 확인 요청)
 * - 가장 적게 길의 누름 수 → reports/write-facts/taps.json (환산은 계획서 Rw7Kp3Nx9Bq2Lt5 0-3 과 같게: 버튼 · 단추 1, 날짜 · 시간 3, 글자 칸 1 + 자판)
 * 캡처: reports/write-facts/*.png
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, OWNER, ROOT, checkScreen, mock } from './mock.mjs';
import { checkBar, request, stepNow, waitDrawn } from './write.e2e.mjs';
import { fakePhotos, passMask, waitMask } from './photo-mask.e2e.mjs';
import { factsSaveData } from '../../post-template.ts';
import { toneCheck } from '../../tone.ts';

const OUT = path.join(ROOT, 'reports', 'write-facts');

/** 틀 3종 · 두 길에 넣을 값(모두 [가짜]) */
export const FACTS = [
  {
    code: 'general_notice',
    type: 'notice',
    label: '일반 공지',
    auto: null,
    need: null,
    min: {},
    full: {
      kind: '휴원',
      start_date: '2027-03-02',
      end_date: '2027-03-04',
      start_time: '17:30',
      end_time: '19:00',
      target: '[가짜] 초등 전체 반',
      place: '[가짜] 송도센터 3층',
      todos: ['[가짜] 가정통신문을 확인합니다', '[가짜] 보강 날짜를 고릅니다', '[가짜] 준비물을 챙깁니다'],
    },
  },
  {
    code: 'class_look',
    type: 'story',
    label: '수업 살펴보기',
    auto: '수업 살펴보기',
    need: { key: 'lesson', label: '어떤 수업이었나요?' },
    min: { lesson: '[가짜] 자석의 성질을 실험으로 익힌 수업' },
    full: {
      lesson: '[가짜] 자석의 성질을 실험으로 익힌 수업',
      subject: '과학',
      grade: '초5~초6',
      activities: ['[가짜] 막대자석 두 개를 맞대 봅니다', '[가짜] 쇳가루 무늬를 그립니다', '[가짜] 나침반 바늘을 봅니다', '[가짜] 자석에 붙는 물건을 나눕니다', '[가짜] 결과를 표로 적습니다', '[가짜] 서로 설명해 봅니다'],
    },
  },
  {
    code: 'study_note',
    type: 'story',
    label: '학습노트 및 우수일기',
    auto: '학습노트 및 우수일기',
    need: { key: 'strength', label: '이 노트의 좋은 점은 무엇인가요?' },
    min: { strength: '[가짜] 개념마다 색을 나눠 한눈에 보입니다' },
    full: {
      strength: '[가짜] 개념마다 색을 나눠 한눈에 보입니다',
      subject: '수학',
      unit: '[가짜] 도형의 넓이',
      practice: ['[가짜] 공식을 그림 옆에 적어 봅니다', '[가짜] 틀린 문제를 다른 색으로 다시 풉니다', '[가짜] 단원 끝에 한 줄로 정리합니다', '[가짜] 친구에게 설명해 봅니다'],
    },
  },
];

const LIST_KEYS = new Set(['todos', 'activities', 'practice']);
const CHOICE_KEYS = new Set(['kind', 'subject']);

/** 전체 길이 캡처(고정 줄은 캡처에서만 맨 아래 제자리) */
async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

/** 본문 칸 아래 도움말(본문 칸 id + "-help") */
const bodyHelp = (page) => page.locator('[data-write-step] [data-field="body"]').first().evaluate((el) => document.getElementById(`${el.id}-help`)?.textContent ?? '');

/** 누름 세기(계획서 Rw7Kp3Nx9Bq2Lt5 0-3 환산: 버튼 · 단추 1, 날짜 · 시간 3, 글자 칸 1 + 자판) */
function counter() {
  const c = { buttons: 0, choices: 0, dates: 0, times: 0, texts: 0, chars: 0 };
  return {
    c,
    click: async (loc) => {
      c.buttons += 1;
      await loc.click();
    },
    choose: async (loc) => {
      c.choices += 1;
      await loc.click();
    },
    fill: async (loc, value, kind = 'text') => {
      if (kind === 'date') c.dates += 1;
      else if (kind === 'time') c.times += 1;
      else {
        c.texts += 1;
        c.chars += value.length;
      }
      await loc.fill(value);
    },
    taps: () => c.buttons + c.choices + c.dates * 3 + c.times * 3 + c.texts,
  };
}

/** 칸 하나 채우기(칸 종류는 열쇠로) — 목록 칸은 첫 줄을 쓰고 Enter 로 다음 줄을 만들어 쓴다 */
async function fillFact(page, t, key, value) {
  const scope = page.locator(`[data-fact="${key}"]`);
  if (CHOICE_KEYS.has(key)) return t.choose(scope.locator(`[data-fact-choice="${value}"]`));
  if (LIST_KEYS.has(key)) {
    for (const [i, line] of value.entries()) {
      const input = scope.locator(`[data-fact-line="${i + 1}"]`);
      await t.fill(input, line);
      if (i < value.length - 1) {
        await input.press('Enter');
        await scope.locator(`[data-fact-line="${i + 2}"]`).waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-fact-line')), String(i + 2), `${key}: Enter 뒤 다음 줄에 커서`);
      }
    }
    return;
  }
  const kind = key.endsWith('_date') ? 'date' : key.endsWith('_time') ? 'time' : 'text';
  return t.fill(scope.locator(`[data-fact-input="${key}"]`), value, kind);
}

/** 화면의 목록 줄 값 */
const lines = (page, key) => page.locator(`[data-fact="${key}"] [data-fact-line]`).evaluateAll((els) => els.map((e) => e.value));

export async function writeFactsScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });
  const photos = await fakePhotos();
  const taps = [];

  for (const width of [360, 1280]) {
    for (const f of FACTS) {
      for (const way of ['min', 'full']) {
        await scenario(`요점 상자 틀 ${width}px ${f.label} · ${way === 'min' ? '가장 적게' : '모두 넣기'}: 주요 정보 → 미리보기 → 확인 요청`, async () => {
          const height = 844;
          const page = await newPage(width, { height });
          const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
          const t = counter();
          const pre = `${f.code}-${way}`;
          await page.goto(`${base}/admin/write/?from=${f.type}`);
          await page.locator('[data-write-step="pick"]').waitFor();
          if (way === 'min') await shot(page, `${pre}-1-pick-${width}.png`);
          // W-C A1: 틀을 누르면 바로 주요 정보([다음] 없음)
          await t.click(page.locator(`[data-template="${f.code}"]`));
          await page.locator('[data-write-step="info"]').waitFor();
          assert.equal(await page.locator(`[data-story-fields="${f.code}"]`).count(), 1, '요점 칸 조각이 없습니다');

          // 분류 · 사진 칸
          assert.equal(await page.getByLabel('분류').count(), 0, '분류 칸이 있습니다');
          if (f.auto) assert.equal(await page.locator('[data-auto-category]').getAttribute('data-auto-category'), f.auto);
          if (f.code === 'general_notice') {
            assert.equal(await page.locator('[data-photo-help]').textContent(), '학원 · 수업 · 사람이 보이는 사진은 올리지 않습니다.');
            assert.equal(await page.locator('[data-photo-wait]').count(), 0);
          } else {
            // 얼굴 가리기 도구 연결(계획서 Kc7Lq2Wx9Tn4Rb8 P3): 사진 칸 + 가리기 도움말 + 서식 줄 [사진]
            assert.equal(await page.locator('[data-photos]').count(), 1, '사진 칸이 없습니다');
            assert.equal(await page.locator('[data-photos-help="masked"]').count(), 1, '가리기 도움말');
            assert.equal(await page.locator('[data-photo-wait]').count(), 0);
            assert.equal(await page.locator('[data-write-step="info"] [data-format="photo"]').count(), 1, '서식 줄에 [사진] 없음');
          }
          // 처음 연 화면에는 고치는 법이 보이지 않는다(빈 칸을 빨간 글자로 늘어놓지 않음)
          assert.equal(await page.locator('[data-fact-error]:not([hidden])').count(), 0, '처음부터 걸린 곳 표시');
          // 목록 칸은 빈 줄 하나로 시작(바로 쓰게)
          for (const key of Object.keys(f.full).filter((k) => LIST_KEYS.has(k))) assert.deepEqual(await lines(page, key), ['']);
          await shot(page, `${pre}-2-info-${width}.png`);

          await t.fill(page.getByLabel('제목'), `[가짜] ${f.label} ${way === 'min' ? '짧은' : '모두 넣은'} 시험 글`);
          await t.fill(page.locator('[data-write-step] [data-field="body"]'), `가짜 시험 본문입니다. ${f.label}`);

          if (f.need) {
            // 필수 한 줄을 비우고 다음 → 그 칸에 커서 · 칸 바로 아래 고치는 법(이 누름은 세지 않는다)
            await page.getByRole('button', { name: '다음', exact: true }).click();
            const err = page.locator(`[data-fact-error="${f.need.key}"]`);
            await err.waitFor({ state: 'visible' });
            assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-fact-input')), f.need.key, '걸린 칸에 커서');
            assert.match(await err.textContent(), /한 줄 써 주세요/);
            // 고치는 법은 칸 아래 한 번만 — 아래 줄은 짧은 줄, 칸은 칸 아래 글을 읽게 이어 둔다(재작업 #94 3)
            assert.equal(await page.locator('[data-post-error]').textContent(), '위에 고칠 칸이 1곳 있습니다. 칸 아래 안내대로 고쳐 주세요.');
            const errId = await err.getAttribute('id');
            assert.ok((await page.locator(`[data-fact-input="${f.need.key}"]`).getAttribute('aria-describedby')).split(' ').includes(errId), '칸 ↔ 칸 아래 글');
            assert.equal(await page.locator(`[data-fact-input="${f.need.key}"]`).getAttribute('aria-invalid'), 'true');
            assert.equal(await stepNow(page), 'info');
            if (way === 'min') await shot(page, `${pre}-2b-info-error-${width}.png`);
          }

          const input = way === 'min' ? f.min : f.full;
          for (const [key, value] of Object.entries(input)) {
            if (way === 'full' && key === 'end_time') {
              // 칸을 떠나면 형식 문제를 칸 아래에: 시작보다 이른 끝나는 시간 → 고치면 사라짐
              const end = page.locator('[data-fact-input="end_time"]');
              await end.fill('17:00');
              await end.blur();
              const err = page.locator('[data-fact-error="end_time"]');
              await err.waitFor({ state: 'visible' });
              assert.equal(await err.textContent(), '끝나는 시간은 시작 시간보다 늦어야 합니다. 다시 골라 주세요.');
              // 두 칸 줄의 글은 반쪽 칸이 아니라 줄 전체 폭(재작업 #94 4)
              const pairW = await page.locator('[data-fact-pair="start_time"]').evaluate((e) => e.getBoundingClientRect().width);
              const errBox = await err.evaluate((e) => ({ w: e.getBoundingClientRect().width, lines: (() => {
                const cs = getComputedStyle(e);
                return Math.round((e.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / parseFloat(cs.lineHeight));
              })() }));
              assert.ok(errBox.w >= pairW - 1, `끝나는 시간 글 폭 ${errBox.w} < 줄 폭 ${pairW}`);
              assert.ok(errBox.lines <= 2, `끝나는 시간 글 ${errBox.lines}줄`);
              if (width === 360) await shot(page, `${pre}-3a-info-time-error-${width}.png`);
            }
            await fillFact(page, t, key, value);
          }
          if (f.need) await page.locator(`[data-fact-error="${f.need.key}"]`).waitFor({ state: 'hidden' });
          assert.equal(await page.locator('[data-fact-error]:not([hidden])').count(), 0, '고친 뒤에도 걸린 곳 표시');

          if (way === 'full') {
            // 목록: 줄 수 한도 · 순서 바꾸기 · 빼기 → 되살리기(누름 수에는 넣지 않는다)
            const key = Object.keys(f.full).find((k) => LIST_KEYS.has(k));
            const want = f.full[key];
            const scope = page.locator(`[data-fact="${key}"]`);
            const max = { todos: 3, activities: 6, practice: 4 }[key];
            assert.equal(await scope.locator('[data-fact-add]').isDisabled(), want.length >= max, `${key}: 줄 더하기 잠금`);
            if (want.length >= max) {
              await scope.locator(`[data-fact-line="${want.length}"]`).press('Enter');
              assert.equal(await scope.locator('[data-fact-line]').count(), max, `${key}: 한도를 넘는 줄`);
            }
            await scope.locator('[data-fact-row="1"] [data-fact-down]').click();
            assert.deepEqual(await lines(page, key), [want[1], want[0], ...want.slice(2)]);
            assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-fact-down')), true, '옮긴 뒤 같은 버튼에 초점');
            await scope.locator('[data-fact-row="2"] [data-fact-up]').click();
            assert.deepEqual(await lines(page, key), want);
            await scope.locator('[data-fact-row="2"] [data-fact-drop]').click();
            assert.deepEqual(await lines(page, key), [want[0], ...want.slice(2)]);
            const undo = scope.locator('[data-fact-undo]');
            await undo.waitFor();
            assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-fact-undo')), true, '빼기 뒤 [되살리기]에 초점');
            assert.match(await scope.locator('[data-fact-status]').textContent(), /^2번째 줄을 뺐습니다\./);
            if (width === 360) await shot(page, `${pre}-3b-info-undo-${width}.png`);
            await undo.click();
            assert.deepEqual(await lines(page, key), want, '되살린 줄이 제자리에');
            assert.equal(await scope.locator('[data-fact-undo]').count(), 0);
          }

          // 확인 요청에 필요한 사진: 가리기 화면을 거쳐 올림(누름 수에는 넣지 않는다)
          const need = { class_look: 3, study_note: 1 }[f.code] ?? 0;
          if (need) await passMask(page, [photos.four, photos.empty, photos.back].slice(0, need));
          await checkScreen(page, `요점 칸 ${f.label} ${way} ${width}`, width);
          await checkBar(page, `요점 칸 ${f.label} ${way} ${width}`, width, height);
          await shot(page, `${pre}-3-info-filled-${width}.png`);

          // 미리보기: 방문자 화면과 같은 그리기(요점 상자)
          await t.click(page.getByRole('button', { name: '다음', exact: true }));
          if (f.code === 'class_look' || f.code === 'study_note') {
            // 수업 살펴보기 · 학습노트(관리자 점검 1220 (가) 1)는 만들기 걸음(AI, 화면 P5)을 지난다 — 직접 쓴 글이면 [다음] 한 번
            await page.locator('[data-write-step="make"]').waitFor();
            await t.click(page.getByRole('button', { name: '다음', exact: true }));
          }
          await page.locator('[data-write-step="preview"]').waitFor();
          await waitDrawn(page, 0);
          const frame = page.frameLocator('[data-preview-frame]');
          const box = frame.locator('.post-facts');
          if (way === 'min' && f.code === 'general_notice') {
            assert.equal(await box.count(), 0, '아무 칸도 넣지 않았는데 요점 상자');
            assert.equal(await frame.locator('.post-facts-tag').count(), 0);
          } else {
            assert.equal(await box.count(), 1, '요점 상자가 없습니다');
            const rows = await box.locator('dt').allTextContents();
            if (way === 'min') assert.deepEqual(rows, f.code === 'class_look' ? ['수업'] : ['좋은 점']);
            else assert.ok(rows.length >= 3, `요점 줄 ${rows.length}개`);
          }
          if (way === 'full') {
            const key = Object.keys(f.full).find((k) => LIST_KEYS.has(k));
            assert.deepEqual(await frame.locator('.post-body li').allTextContents().then((x) => x.filter((s) => f.full[key].includes(s))), f.full[key], '목록이 미리보기에 그대로');
          }
          if (f.code !== 'general_notice') assert.equal(await frame.locator('.post-cta-box').count(), 1, '예약 상자');
          await page.waitForTimeout(300);
          await shot(page, `${pre}-4-preview-${width}.png`);
          if (f.code !== 'general_notice') assert.match(await page.locator('.adm-review__side').innerText(), /목록 · 사진은 2단계 주요 정보에서 고칩니다/, '3단계 글 고치기 안내');
          if (width === 360 && way === 'full') {
            // 360 미리보기 안을 요점 상자까지 내려 찍는다 — 상자가 미리보기 폭 안에 그려졌는지(재작업 #94 6)
            // 바깥 화면은 미리보기 틀 맨 위로, 틀 안은 요점 상자가 머리 줄 바로 아래 오게
            await page.locator('[data-preview-frame]').evaluate((e) => e.scrollIntoView({ block: 'start' }));
            await box.evaluate((e) => {
              const head = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
              window.scrollBy(0, e.getBoundingClientRect().top - Math.max(0, head) - 8);
            });
            const at = await box.evaluate((e) => {
              const r = e.getBoundingClientRect();
              return { top: r.top, bottom: r.bottom, w: r.width, h: r.height, vw: document.documentElement.clientWidth, vh: innerHeight };
            });
            assert.ok(at.w > 0 && at.h > 0, '요점 상자 크기 0');
            assert.ok(at.w <= at.vw, `요점 상자 폭 ${at.w} > 미리보기 폭 ${at.vw}`);
            assert.ok(at.top >= 0 && at.top < at.vh, `요점 상자가 미리보기 화면 밖(top ${at.top})`);
            await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.setProperty('visibility', 'hidden'));
            await page.screenshot({ path: path.join(OUT, `${pre}-4b-preview-facts-360.png`) });
            await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('visibility'));
          }

          // 확인 요청
          await t.click(page.getByRole('button', { name: '다음', exact: true }));
          await page.locator('[data-write-step="request"]').waitFor();
          await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
          assert.equal(await page.locator('[data-write-problem]').count(), 0, '검사 문제');
          await shot(page, `${pre}-5-request-${width}.png`);
          t.c.buttons += 1; // [확인 요청](대괄호 글자 때문에 생긴 두 번째 누름은 세지 않는다 — 계획서 0-3 과 같게)
          await request(page);
          const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
          assert.equal(post.template, f.code);
          assert.equal(post.type, f.type);
          assert.equal(post.status, 'pending');
          assert.equal(post.category, f.auto, '분류');
          // 사진 가림 기록(photo_checks)은 사진이 있을 때 붙는다 — 나머지는 factsSaveData 그대로
          const { photo_checks: savedChecks, ...savedFacts } = post.template_data ?? {};
          assert.deepEqual(post.template_data === null ? null : savedFacts, factsSaveData(f.code, input), '저장 요청의 template_data = factsSaveData(넣은 값) + photo_checks');
          assert.equal(savedChecks?.length ?? 0, post.images.length, '사진마다 가림 기록');
          if (way === 'min' && f.code === 'general_notice') assert.equal(post.template_data, null);
          await page.getByText('총괄 관리자에게 확인을 요청했습니다').first().waitFor();
          // 완료 화면에는 떠 있는 알림을 띄우지 않고(상태 줄을 가렸다) 화면 읽기 도구에만 알린다(재작업 #94 8)
          assert.equal(await page.locator('[data-admin-toast]:visible').count(), 0, '완료 화면에 떠 있는 알림');
          assert.equal(await page.locator('[data-step-announce]').textContent(), '총괄 관리자에게 확인을 요청했습니다.');
          await shot(page, `${pre}-6-done-${width}.png`);
          if (way === 'min') taps.push({ template: f.code, label: f.label, width, steps: f.code === 'class_look' || f.code === 'study_note' ? 5 : 4, ...t.c, taps: t.taps() });
        });
      }
    }
  }

  // 항목 8(송도 샘플 2026-12-16): 원장님이 확인 대기 · 공개 틀 글을 고칠 때도 틀 칸이 보인다(글쓰기 화면 #edit-, 설명회 틀 글과 같게)
  const factsRow = (over) => ({
    id: 71, type: 'story', center_id: 'songdo', category: '수업 살펴보기', title: '[가짜] 확인 대기 수업 살펴보기', summary: '', body: '[가짜] 본문입니다.', images: [], attachments: [],
    cover_url: null, pinned: false, consent_confirmed: false, status: 'pending', published_at: null, updated_at: '2026-12-15T00:00:00Z', created_at: '2026-12-14T00:00:00Z',
    requested_at: '2026-12-15T00:00:00Z', reviewed_at: null, return_reason: null, author_id: MANAGER.id, requested_by: MANAGER.id, template: 'class_look',
    template_data: { lesson: '[가짜] 물이 끓는 동안의 온도', subject: '과학', grade: '중1', activities: ['[가짜] 온도를 잽니다'], points: ['[가짜] 요점 한 줄'] },
    ...over,
  });
  for (const width of [360, 1280]) {
    await scenario(`요점 상자 틀 ${width}px 원장님 고치기(#edit-): 수업 살펴보기 · 일반 공지 틀 칸이 보이고, 고친 값이 [고쳐서 공개]에 실린다 · 걸린 틀 칸이면 막힘`, async () => {
      const page = await newPage(width);
      const tables = { posts: [factsRow(), factsRow({ id: 72, type: 'notice', category: null, title: '[가짜] 확인 대기 일반 공지', template: 'general_notice', template_data: { kind: '휴원', place: '[가짜] 3층', points: ['[가짜] 요점'] } })] };
      const log = await mock(page, ref, { admin: OWNER, tables });
      await page.goto(`${base}/admin/stories/?from=review#edit-71`);
      const panel = page.locator('[data-story-fields]');
      await panel.waitFor();
      assert.equal(await page.getByLabel('어떤 수업이었나요?').inputValue(), '[가짜] 물이 끓는 동안의 온도');
      assert.equal(await page.locator('[data-fact="activities"] [data-fact-line="1"]').inputValue(), '[가짜] 온도를 잽니다');
      await checkScreen(page, `원장님 고치기 틀 칸 ${width}`, width);
      await page.screenshot({ path: path.join(OUT, `owner-fix-facts-${width}.png`), fullPage: true });
      // 걸린 틀 칸(필수 비움)이면 막고 그 칸으로 — 요청 없음
      await page.getByLabel('어떤 수업이었나요?').fill('');
      await page.locator('[data-post-actions] [data-action="fix-publish"]').click();
      await page.locator('[data-fact-error="lesson"]').waitFor({ state: 'visible' });
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-fact-input')), 'lesson');
      assert.equal(log.filter((l) => l.method === 'PATCH' && l.table === 'posts').length, 0, '걸린 틀 칸으로 저장 요청');

      // 일반 공지(사진 가리기 대상 아님): 장소를 고쳐 [고쳐서 공개] → 틀 자료에 실림, 이 화면에 칸이 없는 정리 그림(points)은 그대로
      const p2 = await newPage(width);
      const log2 = await mock(p2, ref, { admin: OWNER, tables: { posts: [tables.posts[1]] } });
      await p2.goto(`${base}/admin/notices/#edit-72`);
      await p2.locator('[data-story-fields]').waitFor();
      await p2.getByLabel('장소').fill('[가짜] 4층 강의실');
      const btn = p2.locator('[data-post-actions] [data-action="fix-publish"]');
      await btn.click();
      for (let i = 0; i < 50 && !log2.some((l) => l.method === 'PATCH' && l.table === 'posts'); i++) {
        if (await p2.getByText('같은 버튼을 한 번 더 누르면', { exact: false }).count()) await btn.click();
        await p2.waitForTimeout(100);
      }
      const patch = log2.find((l) => l.method === 'PATCH' && l.table === 'posts');
      assert.ok(patch, '고쳐서 공개 요청이 가지 않았습니다');
      assert.equal(patch.body.status, 'published');
      assert.equal(patch.body.template_data.place, '[가짜] 4층 강의실');
      assert.equal(patch.body.template_data.kind, '휴원');
      assert.deepEqual(patch.body.template_data.points, ['[가짜] 요점']);
    });
  }

  // 2차(PR #167 보고 "원래 있던 문제"): 글 만들기 화면(write.ts)에서 틀 글을 다시 저장해도 정리 그림(points · timeline)을 잃지 않는다
  await scenario('요점 상자 틀 360px 글 만들기 화면에서 다시 저장: 칸이 없는 정리 그림(points · timeline)은 그대로 실린다', async () => {
    const page = await newPage(360);
    const visuals = { points: ['[가짜] 요점 하나', '[가짜] 요점 둘'], timeline: [{ date: '2027-03-02', label: '[가짜] 휴원 시작' }, { date: '2027-03-05', end_date: '2027-03-06', label: '[가짜] 보강' }] };
    const row = {
      id: 74, type: 'notice', center_id: 'songdo', category: null, title: '[가짜] 임시저장 일반 공지', summary: '', body: '[가짜] 본문입니다.', images: [], attachments: [],
      cover_url: null, pinned: false, consent_confirmed: false, status: 'draft', published_at: null, updated_at: '2026-12-15T00:00:00Z', created_at: '2026-12-14T00:00:00Z',
      requested_at: null, reviewed_at: null, return_reason: null, author_id: MANAGER.id, requested_by: null, template: 'general_notice',
      template_data: { kind: '휴원', place: '[가짜] 3층', ...visuals },
    };
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [row] } });
    await page.goto(`${base}/admin/write/?id=74`);
    await page.locator('[data-write-step="info"] [data-story-fields]').waitFor();
    // 칸을 고친 뒤(입력 값이 state 로 바로 들어가는 길) 임시저장
    await page.getByLabel('장소').fill('[가짜] 4층 강의실');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다', { exact: false }).first().waitFor();
    const patch = log.find((l) => l.method === 'PATCH' && l.table === 'posts');
    assert.ok(patch, '임시저장 요청이 없습니다');
    assert.equal(patch.body.template_data.place, '[가짜] 4층 강의실');
    assert.equal(patch.body.template_data.kind, '휴원');
    assert.deepEqual(patch.body.template_data.points, visuals.points);
    assert.deepEqual(patch.body.template_data.timeline, visuals.timeline);
  });

  await scenario('요점 상자 틀: 화면 글자(틀 설명 · 칸 안내) 말투 — 해요체 · 금지 부탁 어미 · 느낌표 없음', async () => {
    const page = await newPage(390);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-write-step="pick"]').waitFor();
    const texts = [];
    for (const f of FACTS) texts.push(await page.locator(`[data-template="${f.code}"] .adm-tpl__d`).textContent());
    await page.locator('[data-template="class_look"]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    texts.push(...(await page.locator('[data-facts-note], [data-auto-category], [data-photos-help]').allTextContents()));
    texts.push(await bodyHelp(page));
    assert.ok(texts.length >= 6);
    const bad = ['haeyo', 'request_ending', 'request_formal', 'exclamation', 'literary', 'address'];
    for (const s of texts) assert.deepEqual(toneCheck({ body: s }).hits.filter((x) => bad.includes(x.rule)), [], `말투: ${s}`);
  });

  await scenario('요점 상자 틀 360px: ← 목록으로 — 저장하지 않은 내용이 있으면 먼저 묻고, 취소하면 그대로', async () => {
    const asked = [];
    let answer = false;
    const page = await newPage(360, {
      onDialog: (d) => {
        asked.push(d.message());
        return answer ? d.accept() : d.dismiss();
      },
    });
    await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-template="class_look"]').click();
    await page.getByLabel('어떤 수업이었나요?').fill('[가짜] 나가기 시험');
    await page.getByRole('link', { name: '← 목록으로' }).click();
    assert.equal(asked.length, 1, '묻지 않았습니다');
    assert.match(asked[0], /^서버에 저장하지 않은 내용이 있습니다\. 쓰던 내용은 이 기기에 남아/);
    assert.equal(await stepNow(page), 'info');
    assert.equal(await page.getByLabel('어떤 수업이었나요?').inputValue(), '[가짜] 나가기 시험');
    answer = true;
    await page.getByRole('link', { name: '← 목록으로' }).click();
    await page.waitForURL(/\/admin\/stories\/$/);
    assert.equal(asked.length, 2);
  });

  await scenario('요점 상자 틀 390px 임시저장: 넣은 값이 걸리면 막고 그 칸으로, 넣은 값이 없으면 template_data null', async () => {
    const page = await newPage(390);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-template="class_look"]').click();
    await page.getByLabel('제목').fill('[가짜] 임시저장 시험');
    await page.locator('[data-fact="activities"] [data-fact-line="1"]').fill('[가짜] 한 일만 넣음');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.locator('[data-fact-error="lesson"]').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-fact-input')), 'lesson');
    assert.equal(log.filter((l) => l.method === 'POST' && l.table === 'posts').length, 0, '걸린 값으로 저장 요청');
    await page.getByLabel('어떤 수업이었나요?').fill('[가짜] 임시저장 수업');
    await page.getByRole('button', { name: '임시저장' }).click();
    await page.getByText('임시저장했습니다', { exact: false }).first().waitFor();
    const saved = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    assert.equal(saved.status, 'draft');
    assert.equal(saved.category, '수업 살펴보기');
    assert.deepEqual(saved.template_data, factsSaveData('class_look', { lesson: '[가짜] 임시저장 수업', activities: ['[가짜] 한 일만 넣음'] }));

    const p2 = await newPage(390);
    const log2 = await mock(p2, ref, { admin: MANAGER, tables: { posts: [] } });
    await p2.goto(`${base}/admin/write/?from=notice`);
    await p2.locator('[data-template="general_notice"]').click();
    await p2.getByLabel('제목').fill('[가짜] 제목만 넣은 공지');
    await p2.getByRole('button', { name: '임시저장' }).click();
    await p2.getByText('임시저장했습니다', { exact: false }).first().waitFor();
    assert.equal(log2.find((l) => l.method === 'POST' && l.table === 'posts').body.template_data, null);
  });

  await scenario('요점 상자 틀 1280px: 자판만으로 틀 고르기 → 칸 · 목록(Enter · 빼기 · 되살리기) → 미리보기 → 확인 요청', async () => {
    const page = await newPage(1280);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
    await page.goto(`${base}/admin/write/?from=story`);
    await page.locator('[data-write-step="pick"]').waitFor();
    /** Tab 을 눌러 sel 에 초점이 올 때까지(최대 200번) */
    const tabTo = async (sel) => {
      for (let i = 0; i < 200; i += 1) {
        if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, sel)) return;
        await page.keyboard.press('Tab');
      }
      throw new Error(`자판으로 닿지 않음: ${sel}`);
    };
    await tabTo('[data-template="class_look"]');
    await page.keyboard.press('Enter');
    await page.locator('[data-write-step="info"]').waitFor();
    await tabTo('[data-field="title"]');
    await page.keyboard.type('[가짜] 자판 시험 글');
    await tabTo('[data-fact-input="lesson"]');
    await page.keyboard.type('[가짜] 자판으로 쓴 수업');
    await tabTo('[data-fact-choice="수학"]');
    await page.keyboard.press('Space');
    assert.equal(await page.locator('[data-fact-choice="수학"]').getAttribute('aria-pressed'), 'true');
    await tabTo('[data-fact-input="grade"]');
    await page.keyboard.type('초5');
    await tabTo('[data-fact="activities"] [data-fact-line="1"]');
    await page.keyboard.type('[가짜] 첫째 줄');
    await page.keyboard.press('Enter');
    await page.keyboard.type('[가짜] 둘째 줄');
    await page.keyboard.press('Enter');
    await page.keyboard.type('[가짜] 셋째 줄');
    assert.deepEqual(await lines(page, 'activities'), ['[가짜] 첫째 줄', '[가짜] 둘째 줄', '[가짜] 셋째 줄']);
    await tabTo('[data-fact-row="2"] [data-fact-drop]');
    await page.keyboard.press('Enter');
    assert.deepEqual(await lines(page, 'activities'), ['[가짜] 첫째 줄', '[가짜] 셋째 줄']);
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-fact-undo')), true);
    await page.keyboard.press('Enter');
    assert.deepEqual(await lines(page, 'activities'), ['[가짜] 첫째 줄', '[가짜] 둘째 줄', '[가짜] 셋째 줄']);
    await tabTo('[data-field="body"]');
    await page.keyboard.type('가짜 시험 본문입니다. 자판으로 썼습니다.');
    // 사진 3장: 파일 고르기 창은 운영체제 창이라 시험이 파일을 넣고, 가리기 화면은 자판으로(확인 칸 Space → [이 사진 올리기] Enter)
    await page.locator('[data-photo-input]').setInputFiles([photos.four, photos.empty, photos.back]);
    for (let i = 0; i < 3; i += 1) {
      await waitMask(page);
      const step = await page.locator('[data-mask-step]').textContent();
      await tabTo('[data-mask-confirm]');
      await page.keyboard.press('Space');
      await tabTo('[data-mask-upload]');
      await page.keyboard.press('Enter');
      if (await page.locator('[data-mask-ask]:not([hidden])').isVisible()) {
        await tabTo('[data-mask-ask-yes]');
        await page.keyboard.press('Enter');
      }
      await page.waitForFunction((b) => !document.querySelector('[data-mask-dialog]') || document.querySelector('[data-mask-step]')?.textContent !== b, step);
    }
    await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 3 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
    await tabTo('[data-post-actions] [data-action="next"]');
    await page.keyboard.press('Enter');
    // 만들기 걸음(AI, 화면 P5): 직접 쓴 글이면 [다음]
    await page.locator('[data-write-step="make"]').waitFor();
    await tabTo('[data-post-actions] [data-action="next"]');
    await page.keyboard.press('Enter');
    await page.locator('[data-write-step="preview"]').waitFor();
    await waitDrawn(page, 0);
    await tabTo('[data-post-actions] [data-action="next"]');
    await page.keyboard.press('Enter');
    await page.locator('[data-write-step="request"]').waitFor();
    await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
    await tabTo('[data-post-actions] [data-action="request"]');
    await page.keyboard.press('Enter');
    const done = page.locator('[data-write-done]');
    const again = page.getByText('같은 버튼을 한 번 더 누르면', { exact: false });
    await Promise.race([done.waitFor(), again.waitFor()]);
    if (!(await done.count())) {
      await tabTo('[data-post-actions] [data-action="request"]');
      await page.keyboard.press('Enter');
    }
    await done.waitFor();
    const post = log.find((l) => l.method === 'POST' && l.table === 'posts').body;
    const { photo_checks: keyChecks, ...keyFacts } = post.template_data;
    assert.equal(keyChecks.length, 3, '사진 3장의 가림 기록');
    assert.deepEqual(
      keyFacts,
      factsSaveData('class_look', { lesson: '[가짜] 자판으로 쓴 수업', subject: '수학', grade: '초5', activities: ['[가짜] 첫째 줄', '[가짜] 둘째 줄', '[가짜] 셋째 줄'] }),
    );
    await shot(page, 'keyboard-done-1280.png');
  });

  await writeFile(path.join(OUT, 'taps.json'), `${JSON.stringify(taps, null, 2)}\n`);
}
