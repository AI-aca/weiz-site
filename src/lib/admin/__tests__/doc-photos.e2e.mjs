/**
 * 자료로 만들기 — 문서 속 그림을 사진 후보로(원장님 요구 2026-12-09 · 12-16, ../doc-images.ts). 가짜 응답 시험(실제 DB · 보관함 · AI 에 닿지 않는다).
 *
 * 가짜 문서(.docx · .hwpx — doc-image-fixtures.ts, 글자 · 그림 모두 이 시험이 만든 것)에 본문 그림 2장 + 머리글 로고 1장을 넣고:
 *   ① 자료 넣기: "문서 속 그림 2장을 꺼냈습니다" 한 줄(로고는 빼고), AI 요청에는 그림 · 파일이 없다
 *   ④ 글 만들기 사진 칸: "문서 속 그림 2장 — 사진 후보" 상자. 고르지 않으면 아무것도 올리지 않는다(올리기 0)
 *   한 장 고르기 → 얼굴 가리기 화면이 열림(일반 공지도) → 확인 → 가린 그림 1장만 올라감 → [대표로] → 대표 사진 · 후보 1장 남음
 *   가리기 화면을 닫으면 그 장은 올리지 않는다
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import sharp from 'sharp';
import { MANAGER, checkScreen, mock } from './mock.mjs';
import { confirmMask, waitMask } from './photo-mask.e2e.mjs';
import { docxWithPics, hwpxWithPics } from './doc-image-fixtures.ts';
import { handle as extractHandle } from '../../../../supabase/functions/ai-extract/handler.ts';

const NOW = new Date('2026-12-17T03:00:00Z');

/** 자료 읽기 가짜 모드(make-from.e2e.mjs extractFn 과 같은 deps, 지금 운영 판 — build 없음) */
function extractFn() {
  const deps = {
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' },
    userId: async () => 'u',
    admin: async () => ({ role: 'manager', center_id: 'songdo' }),
    centerName: async (c) => ({ songdo: '송도센터' })[c] ?? null,
    centerNames: async () => ['송도센터', '청라센터', '시흥배곧센터', '김포한강센터', '산본센터'],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: 501, tries_left: null }, error: null }),
    finish: async () => ({ error: null }),
    fetch: async () => {
      throw new Error('가짜 모드에서 실제 fetch 를 부름');
    },
    now: () => NOW.getTime(),
    sleep: async () => {},
    log: () => {},
  };
  return async (body) => {
    const out = (await extractHandle('POST', 'Bearer t', async () => body, deps)).body;
    if (out && typeof out === 'object') delete out.build;
    return out;
  };
}

/** 가짜 그림(색 판 + 가운데 네모) — 가리기 화면이 열 수 있는 진짜 JPG · PNG */
const pic = (bg, fmt) =>
  sharp({ create: { width: 900, height: 600, channels: 3, background: bg } })
    .composite([{ input: { create: { width: 300, height: 200, channels: 3, background: '#ffffff' } }, left: 300, top: 200 }])
    [fmt]()
    .toBuffer();

const LINES = ['[가짜] 겨울 방학 독서 행사 안내', '[가짜] 행사 사진을 함께 붙입니다. 학부모님께서 참고해 주세요.', '[가짜] 자세한 내용은 센터로 문의해 주세요.'];

async function docFiles() {
  const [a, b, logo] = await Promise.all([pic('#2050c0', 'jpeg'), pic('#c05020', 'png'), pic('#20a040', 'png')]);
  const pics = [
    { file: 'image1.jpeg', bytes: a },
    { file: 'logo.png', bytes: logo, where: 'header' },
    { file: 'image2.png', bytes: b },
  ];
  return {
    docx: { name: '[가짜] 독서 행사.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(docxWithPics(LINES, pics)) },
    hwpx: { name: '[가짜] 독서 행사.hwpx', mimeType: 'application/octet-stream', buffer: Buffer.from(hwpxWithPics(LINES, pics)) },
  };
}

const fnCalls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-extract' && l.body && 'source' in l.body);
const uploads = (log) => log.filter((l) => l.table === 'storage' && l.method !== 'DELETE' && l.method !== 'GET');

/** ① 파일 → 읽기 → ② [이대로] → ③ [이어서 글 만들기] → 글 만들기 주요 정보 */
async function toWrite(page, site, file) {
  await page.goto(`${site}/admin/make-from/`);
  await page.locator('[data-mf-stage="input"]').waitFor();
  await page.locator('[data-mf-file]').setInputFiles(file);
  await page.locator('[data-mf-chosen]').waitFor();
  await page.locator('[data-mf-read]').click();
  await page.locator('[data-mf-before], [data-mf-stage="kind"], [data-mf-error]:not([hidden])').first().waitFor();
  if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
  await page.locator('[data-mf-stage="kind"]').waitFor();
  await page.locator('[data-mf-keep]').click();
  await page.locator('[data-mf-stage="check"]').waitFor();
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
}

/** 캡처(DOC_SHOT_DIR 가 있을 때만 — 보고서 전후 캡처) */
async function shot(page, name) {
  const dir = process.env.DOC_SHOT_DIR;
  if (!dir) return;
  await page.screenshot({ path: path.join(dir, name), fullPage: true });
}

export async function docPhotoScenarios({ scenario, newPage, ref, base: site }) {
  const files = await docFiles();
  for (const [width, kind] of [
    [360, 'docx'],
    [1280, 'hwpx'],
  ]) {
    await scenario(`자료로 만들기 ${width}px .${kind} 문서 속 그림 → 사진 후보 2장(머리글 로고 빼고) · 고르지 않으면 올리지 않음 · 고른 1장만 얼굴 가리기 거쳐 올림 → 대표 사진`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
      await page.goto(`${site}/admin/make-from/`);
      await page.locator('[data-mf-stage="input"]').waitFor();
      await page.locator('[data-mf-file]').setInputFiles(files[kind]);
      await page.locator('[data-mf-chosen]').waitFor();
      await shot(page, `doc-pics-input-${width}.png`);
      const line = page.locator('[data-mf-doc-pics]');
      assert.equal(await line.count(), 1, '문서 속 그림 줄이 없음');
      assert.equal(await line.getAttribute('data-mf-doc-pics'), '2');
      assert.match(await line.textContent(), /^문서 속 그림 2장을 꺼냈습니다\. AI 에 보내지 않고/);
      await page.locator('[data-mf-read]').click();
      await page.locator('[data-mf-before], [data-mf-stage="kind"], [data-mf-error]:not([hidden])').first().waitFor();
      if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
      await page.locator('[data-mf-stage="kind"]').waitFor();
      const sent = fnCalls(log)[0].body;
      assert.equal(sent.source, 'docx');
      assert.equal(sent.file, undefined, '문서 파일을 보냄');
      assert.equal(sent.files, undefined, '그림 파일을 보냄');
      assert.ok(!JSON.stringify(sent).includes('base64') && JSON.stringify(sent).length < 20000, '그림 바이트가 요청에 들어감');
      await page.locator('[data-mf-keep]').click();
      await page.locator('[data-mf-stage="check"]').waitFor();
      await page.locator('[data-mf-next]').click();
      await page.locator('[data-write-step="info"]').waitFor();

      const box = page.locator('[data-doc-pics]');
      await box.waitFor();
      assert.equal(await box.getAttribute('data-doc-pics'), '2');
      assert.equal(await box.locator('h3').textContent(), '문서 속 그림 2장 — 사진 후보');
      assert.equal(await box.locator('img').count(), 2);
      assert.ok(await box.isVisible(), '후보 상자가 접혀 보이지 않음');
      await checkScreen(page, `문서 그림 후보 ${width}`, width);
      await shot(page, `doc-pics-box-${width}.png`);
      // 고르지 않고 누르면 안내만(아무것도 올리지 않음)
      await box.locator('[data-doc-pics-use]').click();
      assert.equal(await page.locator('[data-doc-pics-note]').textContent(), '올릴 그림을 먼저 고르세요.');
      assert.equal(await page.locator('[data-mask-dialog]').count(), 0);
      assert.equal(uploads(log).length, 0, '고르지 않았는데 올림');

      // 두 번째 그림 하나만 고름 → 얼굴 가리기 화면(일반 공지도) → 확인 → 가린 그림 한 장만 올라감
      await box.locator('[data-doc-pic="1"]').check();
      assert.equal(await box.locator('[data-doc-pics-use]').textContent(), '고른 그림 1장 올리기(얼굴 가리기 거침)');
      await box.locator('[data-doc-pics-use]').click();
      await waitMask(page);
      assert.equal(uploads(log).length, 0, '가리기 전 올림');
      await shot(page, `doc-pics-mask-${width}.png`);
      await confirmMask(page);
      await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
      assert.ok(uploads(log).length >= 1, '올리지 않음');
      // 남은 후보 1장
      assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1');
      // 대표로
      await page.locator('.adm-photo[data-status="ready"]').getByRole('button', { name: '대표로' }).click();
      assert.equal(await page.locator('.adm-photo--cover').count(), 1);
      await shot(page, `doc-pics-cover-${width}.png`);

      // 남은 한 장: 가리기 화면을 닫으면 올리지 않는다
      const before = uploads(log).length;
      await page.locator('[data-doc-pic="0"]').check();
      await page.locator('[data-doc-pics-use]').click();
      await waitMask(page);
      await page.keyboard.press('Escape');
      await page.locator('[data-mask-dialog]').waitFor({ state: 'detached' });
      await page.waitForTimeout(300);
      assert.equal(uploads(log).length, before, '가리기를 닫았는데 올림');
      assert.equal(await page.locator('.adm-photo').count(), 1);
      assert.equal(await page.locator('[data-doc-pics]').count(), 0, '다 넘긴 뒤에도 후보 상자');
    });
  }

  await scenario('자료로 만들기 360px 그림 없는 문서: 사진 후보 상자 없음 · 그림 줄 없음', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
    const plain = { name: '[가짜] 안내.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(docxWithPics(LINES, [])) };
    await toWrite(page, site, plain);
    assert.equal(await page.locator('[data-doc-pics]').count(), 0);
  });
}
