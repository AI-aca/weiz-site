/**
 * 설명 글 바로 아래에 오는 안내 상자의 위 간격(사이트 채점 1227b 뒤 남은 것): 다른 안내 상자 위와 같은 16px.
 * 상황마다 실제로 그 상자가 나타나게 한 뒤 "바로 위에 보이는 글의 아랫선 ~ 상자 윗선"을 잰다. editor.e2e.mjs 가 묶음 help-box 로 부른다.
 * 짧은 글 안내만 바로 위가 검사 결과 한 줄("자동 검사를 통과했습니다")이다.
 * 실제 DB · 보관함 · AI 를 부르지 않는다(mock.mjs). 자료는 모두 지어낸 것. 캡처: ADMIN_FIX_SHOTS 폴더를 줄 때만.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import sharp from 'sharp';
import { MANAGER, checkScreen, mock } from './mock.mjs';
import { draft, fakeImages, lookRow, openMake, questions } from './look-write.e2e.mjs';
import { asText, open as openText, poster } from './text-pic.e2e.mjs';
import { month, openNl } from './newsletter.e2e.mjs';
import { extractFn, openBeforeBox } from './ai-off.e2e.mjs';
import { fixTables, seatCounts } from './admin-fix2.e2e.mjs';
import { fakeFaces } from './photo-mask.e2e.mjs';
import { pdfWithPics } from './doc-image-fixtures.ts';

const GAP = 16;
const SHOTS = process.env.ADMIN_FIX_SHOTS;
const make = (page) => page.locator('[data-action="ai-make"]').click();

export async function helpBoxScenarios({ scenario, newPage, ref, base }) {
  /** 저장한 사진 글 → 만들기 걸음 */
  const look = async (page, row, ai = () => draft()) => {
    await fakeImages(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [row], post_sources: [] }, functions: { 'ai-write': ai } });
    if (row.category !== '센터 이모저모') return openMake(page, base, row.id);
    // 센터 이모저모는 따로 적을 칸이 없어 바로 [다음]
    await page.goto(`${base}/admin/write/?id=${row.id}&misc=1`);
    await page.locator('[data-write-step="info"]').waitFor();
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-look-make]').waitFor();
  };
  const mf = async (page) => {
    await fakeFaces(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], post_sources: [] }, functions: { 'ai-extract': extractFn(true) } });
    await page.goto(`${base}/admin/make-from/?from=story`);
  };
  const CASES = [
    ['학습노트 만들기 안내', 'note', '[data-look-thin]', (page) =>
      look(page, lookRow(91, { category: '학습노트 및 우수일기', template: 'study_note' }, { lesson: undefined, activities: undefined, strength: '[가짜] 개념을 색으로 나눠 정리' }))],
    ['수업 살펴보기 자료 적음 안내', 'thin', '[data-look-thin]', (page) => look(page, lookRow(92, {}, { activities: [] }))],
    ['수업 살펴보기 이름 물음 알림', 'ask-first', '[data-ai-ask-first]', async (page) => {
      await look(page, lookRow(93));
      await page.locator('[data-look-make] [data-field="memo"]').fill('담임 엄사온이 수업을 안내합니다.');
      await make(page);
      await page.locator('[data-ai-ask="input"]').waitFor();
      await make(page);
    }],
    ['수업 살펴보기 [참고] 안내', 'concept', '[data-look-concept]', async (page) => {
      await look(page, lookRow(94));
      await make(page);
    }],
    ['수업 살펴보기 짧은 글 안내', 'short', '[data-look-short]', async (page) => {
      const answer = { first: questions(), answers: draft({ short: true, short_message: '[가짜] 자료가 적어 짧게', concept: null }) };
      await look(page, lookRow(95, {}, { activities: [] }), (b) => answer[b.step]);
      await make(page);
      await page.locator('[data-look-skipall]').click();
    }],
    ['센터 이모저모 적어 둔 글 옮기기', 'carry', '[data-ai-carry]', async (page) => {
      await look(page, lookRow(96, { category: '센터 이모저모', template: null }, { lesson: undefined, subject: undefined, grade: undefined, activities: undefined }));
      await page.locator('[data-look-make] [data-field="memo"]').fill('[가짜] 얼음을 만져 보았습니다.');
      await page.locator('[data-action="ai-direct"]').click();
    }],
    ['일반 공지 그림 읽기 실패', 'text-pic', '[data-text-pics-error]', async (page) => {
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] }, functions: { 'ai-extract': extractFn(true) } });
      await fakeFaces(page);
      await page.route(/\/_astro\/text-pic-call\.[\w-]+\.js$/, (r) => r.abort());
      await openText(page, base, 'general_notice');
      await asText(page, [await poster(1)]);
      await page.locator('[data-text-pics-read]').click();
    }],
    ['소식지 미리보기 공휴일 안내', 'nl-preview', '[data-nl-preview-unset]', async (page) => {
      await mock(page, ref, { admin: MANAGER, tables: { posts: [] } });
      await openNl(page, base);
      await month(page).selectOption('2027-05');
      await page.getByRole('button', { name: '다음', exact: true }).click();
    }],
    ['자료로 만들기 되묻기', 'mf-before', '[data-mf-before]', async (page) => {
      await mf(page);
      await openBeforeBox(page, '[가짜] 중1 수학', '[가짜] 중1 심화반');
    }],
    ['자료로 만들기 PDF 쪽 고르기', 'mf-pdf', '[data-mf-stage] > [data-pdf-pick]', async (page) => {
      await mf(page);
      const jpg = { bytes: new Uint8Array(await sharp({ create: { width: 640, height: 480, channels: 3, background: '#7a8899' } }).jpeg().toBuffer()), width: 640, height: 480 };
      await page.locator('[data-mf-level="new"]').waitFor();
      await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 스캔.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfWithPics([{ line: '', jpg }])) });
      await page.waitForFunction(() => !document.querySelector('[data-mf-picking]') && document.querySelector('[data-mf-chosen]'));
      await page.locator('[data-mf-read]').click();
    }],
    ['상담 신청 메모가 바뀐 안내', 'memo', '[data-memo-changed]', async (page) => {
      const t = fixTables();
      await mock(page, ref, { admin: MANAGER, tables: t, counts: seatCounts(t) });
      await page.goto(`${base}/admin/inquiries/`);
      const card = page.locator('.adm-list .adm-card', { hasText: '가짜학생' }).first();
      await card.click();
      await page.locator('dialog[open] textarea').fill('[가짜] 내일 다시 전화');
      // 저장하지 않고 창을 닫은 사이 다른 관리자가 서버 메모를 바꿈
      t.inquiries.find((r) => r.student_name === '가짜학생').admin_memo = '[가짜] 다른 관리자가 통화함';
      await page.reload();
      await card.click();
    }],
  ];
  for (const width of [360, 1280]) {
    for (const [name, file, box, open] of CASES) {
      await scenario(`상자1228 ${width}px ${name}: 설명 글 바로 아래 안내 상자 위 간격이 다른 안내 상자와 같은 ${GAP}px`, async () => {
        const page = await newPage(width);
        await open(page);
        const el = page.locator(box).first();
        await el.waitFor({ timeout: 60_000 });
        const got = await el.evaluate((b) => {
          const seen = (e) => e.getClientRects().length > 0 && e.getBoundingClientRect().height > 0;
          let up = null;
          for (let n = b; n && !up; n = n.parentElement) {
            up = n.previousElementSibling;
            while (up && !seen(up)) up = up.previousElementSibling;
          }
          while (up.tagName !== 'P' && up.lastElementChild && seen(up.lastElementChild)) up = up.lastElementChild;
          return { gap: Math.round(b.getBoundingClientRect().top - up.getBoundingClientRect().bottom), help: Boolean(up.closest('.adm-help, [data-ai-passed]')), up: up.outerHTML.slice(0, 80) };
        });
        console.log(`  상자 ${width} ${name}: ${got.gap}px`);
        if (SHOTS) {
          await el.evaluate((b) => b.scrollIntoView({ block: 'center' }));
          await page.screenshot({ path: path.join(SHOTS, `box-${file}-${width}.png`) });
        }
        assert.ok(got.help, `상자 바로 위가 설명 글이 아님: ${got.up}`);
        assert.equal(got.gap, GAP, `설명 글과 안내 상자 사이 ${got.gap}px`);
        await checkScreen(page, `상자 ${name} ${width}`, width);
      });
    }
  }
}
