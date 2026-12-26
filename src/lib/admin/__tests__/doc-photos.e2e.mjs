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
import { MANAGER, checkScreen, mock, supabaseOrigin } from './mock.mjs';
import { confirmMask, fakeFaces, waitMask } from './photo-mask.e2e.mjs';
import { docxWithPics, fakeBytes, hwpxWithPics, pdfWithPics } from './doc-image-fixtures.ts';
import { confirmPdf } from './pdf-pick-steps.mjs';
import { handle as extractHandle } from '../../../../supabase/functions/ai-extract/handler.ts';

const NOW = new Date('2026-12-17T03:00:00Z');

/** 자료 읽기 가짜 모드(make-from.e2e.mjs extractFn 과 같은 deps, 지금 운영 판 — build 없음) */
function extractFn(kind = null) {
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
    // AI 가 고른 종류를 바꿔 본다(관문 종류 — 수업 살펴보기 등)
    if (kind && out?.extracted && 'source' in body) out.extracted.kind_suggest = kind;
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

/** ② 에서 그 종류를 골라 ③ 까지(노란 칸 · 빠진 칸은 모두 확인 · 나중에) */
async function pickKind(page, kind) {
  await page.locator('[data-mf-read]').click();
  await page.locator('[data-mf-before], [data-pdf-pick], [data-mf-stage="kind"], [data-mf-error]:not([hidden])').first().waitFor();
  if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
  // 올린 사진이 있으면 보내기 전에 고르는 화면이 뜬다(PR 391 문-2)
  if (await page.locator('[data-mf-chosen="image"]').count()) await confirmPdf(page);
  await page.locator('[data-mf-stage="kind"]').waitFor();
  if (!(await page.locator(`[data-mf-kind="${kind}"]`).isVisible())) await page.locator('[data-mf-other] summary').click();
  await page.locator(`[data-mf-kind="${kind}"]`).click();
  await page.locator('[data-mf-stage="check"]').waitFor();
  if (await page.locator('[data-mf-ok-all]').count()) await page.locator('[data-mf-ok-all]').click();
  for (let i = 0; i < 12 && (await page.locator('[data-mf-ok]:visible').count()); i++) await page.locator('[data-mf-ok]:visible').first().click();
  for (let i = 0; i < 5 && (await page.locator('[data-mf-missing-later]:visible').count()); i++) await page.locator('[data-mf-missing-later]:visible').first().click();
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
      // 이 가짜는 옛 서버 판(파일 하나 — 문서 속 그림은 보내지 못한다): 아래에서 요청에 그림이 없으므로 "AI 가 함께 읽고"라고 하면 거짓이다(실제 시험 12-24)
      assert.match(await line.textContent(), /^문서 속 그림 2장을 꺼냈습니다\. 그림 속 글자는 읽지 못하고, 다음 화면/);
      // 관리자 점검 draft-final-1221d G2: 사진 후보로 꺼낸 그림을 "읽지 않은 것: 그림"으로 적지 않고, 워드 · 한글 모두 같은 뜻 분명한 줄
      const chosen = page.locator('[data-mf-chosen]');
      const warns = await chosen.locator('[data-mf-chosen-warn] li').allTextContents();
      assert.ok(!warns.some((w) => w.includes('그림') || w.includes('이미지')), warns.join(' / '));
      // 최종 걸어 보기 1222 G8: 그림 줄과 어긋나는 말("AI 가 함께 읽고")이 없다(새 서버 판의 문구는 make-from.e2e.mjs "워드 속 글자 그림은 …")
      const helps = await chosen.locator('.adm-help').allTextContents();
      assert.equal(helps.filter((t) => t.includes('문서당 3장까지')).length, 0, helps.join(' / '));
      assert.match(await chosen.locator('[data-mf-doc-images]').textContent(), /^다른 그림의 글자가 필요하면/);
      assert.ok(!helps.some((t) => t.includes('그림 · 수식')), helps.join(' / '));
      // G1: 목록 점이 상자 안(상자 왼쪽 테두리 1 + 안 여백 12 + 점 자리 16 이상 뒤에 글자). .docx 는 머리글 줄이 있어 목록이 있다
      if (kind === 'docx') assert.ok(warns.length >= 1, '머리글 줄이 없어 목록을 볼 수 없음');
      if (warns.length) {
        const gap = await chosen.evaluate((box) => box.querySelector('[data-mf-chosen-warn] li').getBoundingClientRect().left - box.getBoundingClientRect().left);
        assert.ok(gap >= 29, `목록 점이 상자 테두리 위: 글자가 상자 왼쪽에서 ${gap}px`);
      }
      await shot(page, `doc-pics-chosen-${kind}-${width}.png`);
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
      assert.equal(await box.locator('h3').textContent(), '자료 그림 2장 — 사진 후보');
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
      // 닫은 사진은 말없이 사라지지 않고 후보로 돌아온다(PR 380 채점)
      assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1', '가리기를 닫은 사진이 후보로 돌아오지 않음');
      assert.match(await page.locator('[data-doc-pics-note]').textContent(), /사진 후보에 되돌려/);
    });
  }

  await scenario('아이폰 ⑨ 390px 자판으로 얼굴 가리기를 마치면 초점이 그 사진 칸에, 닫으면 사진 후보에 남는다(문서 처음으로 가지 않음)', async () => {
    const page = await newPage(390);
    await fakeFaces(page);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
    await toWrite(page, site, files.docx);
    const press = async (sel, key = 'Enter') => {
      await page.locator(sel).focus();
      await page.keyboard.press(key);
    };
    const where = () => page.evaluate(() => {
      const e = document.activeElement;
      if (!e || e === document.body) return '문서 처음';
      return e.closest('.adm-photo') ? '사진 칸' : e.closest('[data-doc-pics]') ? '사진 후보' : (e.id || e.tagName);
    });
    const settled = async (want, why) => {
      await page.waitForFunction((s) => document.activeElement?.closest(s), want === '사진 칸' ? '.adm-photo' : '[data-doc-pics]', { timeout: 4000 }).catch(() => undefined);
      assert.equal(await where(), want, why);
    };
    await press('[data-doc-pic="0"]', 'Space');
    await press('[data-doc-pics-use]');
    await waitMask(page);
    await press('[data-mask-confirm]', 'Space');
    await press('[data-mask-upload]');
    await page.locator('[data-mask-dialog]').waitFor({ state: 'detached' });
    await settled('사진 칸', '가리기를 마친 뒤 초점을 잃음');
    await page.locator('.adm-photo[data-status="ready"]').waitFor();
    await settled('사진 칸', '다 올린 뒤 초점을 잃음');

    await press('[data-doc-pic="0"]', 'Space');
    await press('[data-doc-pics-use]');
    await waitMask(page);
    await page.keyboard.press('Escape');
    await page.locator('[data-mask-dialog]').waitFor({ state: 'detached' });
    await settled('사진 후보', '가리기를 닫은 뒤 초점을 잃음');
  });

  // ── PDF 속 그림 → 사진 후보(원장님 요구 2026-12-22, 지난 조사 A6 — ../pdf-images.ts, 같이 둔 pdf.js) ─────────────
  const pdfPic = async (bg, w, h) => ({
    bytes: await sharp({ create: { width: w, height: h, channels: 3, background: bg } })
      .composite([{ input: { create: { width: Math.round(w / 3), height: Math.round(h / 3), channels: 3, background: '#ffffff' } }, left: Math.round(w / 3), top: Math.round(h / 3) }])
      .jpeg({ quality: 88 })
      .toBuffer(),
    width: w,
    height: h,
  });
  const pdfBytes = Buffer.from(
    pdfWithPics([
      { line: '[FAKE] Winter reading event', jpg: await pdfPic('#2050c0', 1200, 900), icon: await pdfPic('#20a040', 64, 64) },
      { line: '[FAKE] Event photos', jpg: await pdfPic('#c05020', 900, 1200) },
    ]),
  );
  for (const width of [360, 1280]) {
    await scenario(`자료로 만들기 ${width}px PDF 속 그림 → 사진 후보 2장(작은 기호 빼고) · PDF 만 AI 에 보냄(꺼낸 그림은 다시 보내지 않음) · 고른 1장은 갈래 물음 · 얼굴 가리기 거쳐 올림`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
      // 같이 둔 pdf.js 가 바깥으로 요청하지 않는지(이 사이트 · 가짜 Supabase 밖 요청 0)
      const outside = [];
      const own = [new URL(site).host, new URL(supabaseOrigin(ref)).host];
      page.on('request', (q) => {
        const u = new URL(q.url());
        if (/^https?:$/.test(u.protocol) && !own.includes(u.host)) outside.push(q.url());
      });
      await page.goto(`${site}/admin/make-from/`);
      await page.locator('[data-mf-stage="input"]').waitFor();
      await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 독서 행사.pdf', mimeType: 'application/pdf', buffer: pdfBytes });
      await page.locator('[data-mf-chosen="pdf"]').waitFor({ timeout: 60_000 });
      const line = page.locator('[data-mf-doc-pics]');
      assert.equal(await line.getAttribute('data-mf-doc-pics'), '2');
      assert.ok(await page.evaluate(() => performance.getEntriesByType('resource').some((e) => e.name.includes('/admin/vendor/pdfjs/6.5.438/pdf.worker.min.mjs'))), '같이 둔 pdf.js 일꾼을 받지 않음');
      assert.deepEqual(outside, [], '바깥 요청');
      assert.match(await line.textContent(), /^PDF 속 그림 2장을 꺼냈습니다\. 꺼낸 그림은 .* 뺀 것: 아주 작은 그림\(기호 · 선\) 1장\.$/);
      await shot(page, `pdf-pics-chosen-${width}.png`);
      await checkScreen(page, `PDF 그림 꺼냄 ${width}`, width);
      await page.locator('[data-mf-read]').click();
      await page.locator('[data-mf-before], [data-pdf-pick], [data-mf-stage="kind"], [data-mf-error]:not([hidden])').first().waitFor();
      if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
      await confirmPdf(page, { sent: () => fnCalls(log).length });
      await page.locator('[data-mf-stage="kind"]').waitFor();
      const sent = fnCalls(log);
      assert.equal(sent.length, 1);
      // 지금 판(파일 하나): PDF 한 개만 — 꺼낸 그림은 보내지 않는다
      assert.equal(sent[0].body.source, 'pdf');
      assert.equal(sent[0].body.file.mime, 'application/pdf');
      assert.equal(sent[0].body.files, undefined);
      await page.locator('[data-mf-keep]').click();
      await page.locator('[data-mf-stage="check"]').waitFor();
      // 노란 칸 · 빠진 칸은 모두 확인 · 나중에(pickKind 와 같이)
      if (await page.locator('[data-mf-ok-all]').count()) await page.locator('[data-mf-ok-all]').click();
      for (let i = 0; i < 12 && (await page.locator('[data-mf-ok]:visible').count()); i++) await page.locator('[data-mf-ok]:visible').first().click();
      for (let i = 0; i < 5 && (await page.locator('[data-mf-missing-later]:visible').count()); i++) await page.locator('[data-mf-missing-later]:visible').first().click();
      await page.locator('[data-mf-next]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      const box = page.locator('[data-doc-pics]');
      await box.waitFor();
      assert.equal(await box.getAttribute('data-doc-pics'), '2');
      assert.equal(await box.locator('img').count(), 2);
      await shot(page, `pdf-pics-box-${width}.png`);
      await box.locator('[data-doc-pic="0"]').check();
      await box.locator('[data-doc-pics-use]').click();
      await waitMask(page);
      // 갈래를 모르는 그림(PDF 속 그림은 AI 에 보내지 않았다) — 가리기 창 맨 위에서 묻는다
      assert.equal(await page.locator('[data-mask-kind]').count(), 1, 'PDF 속 그림에 갈래 물음이 없음');
      assert.equal(uploads(log).length, 0, '가리기 전 올림');
      await page.locator('[data-mask-kind-photo]').click();
      await confirmMask(page);
      await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1 && !document.querySelector('.adm-photo[data-status="working"]'), null, { timeout: 60_000 });
      assert.ok(uploads(log).length >= 1, '올리지 않음');
      assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1');
    });
  }

  await scenario('자료로 만들기 360px 그림이 많은 PDF(15쪽): 후보 12장을 채우면 뒤쪽은 훑지 않고 몇 쪽을 보지 않았는지 알림(채점 #319 −1)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
    const pics = [];
    for (let i = 0; i < 15; i++) pics.push({ line: `[FAKE] Page ${i + 1}`, jpg: await pdfPic(['#2050c0', '#c05020', '#208040'][i % 3], 640 + i * 8, 480) });
    await page.goto(`${site}/admin/make-from/`);
    await page.locator('[data-mf-stage="input"]').waitFor();
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 행사 사진 모음.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfWithPics(pics)) });
    await page.locator('[data-mf-chosen="pdf"]').waitFor({ timeout: 60_000 });
    const line = page.locator('[data-mf-doc-pics]');
    assert.equal(await line.getAttribute('data-mf-doc-pics'), '12');
    assert.match(await line.textContent(), /그림 12장을 채워 뒤 3쪽은 보지 않았습니다\.$/);
    assert.doesNotMatch(await line.textContent(), /넘는 그림/);
    await shot(page, 'pdf-pics-many-360.png');
  });

  await scenario('자료로 만들기 360px 앞 12쪽이 단색 그림인 PDF(22쪽): 상한 12장은 거른 뒤 그림으로 세어 뒤쪽 사진 10장을 찾고, "채워 … 보지 않았습니다"는 없다(채점 #320 −1)', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
    const plain = async (bg) => ({ bytes: await sharp({ create: { width: 200, height: 200, channels: 3, background: bg } }).jpeg({ quality: 88 }).toBuffer(), width: 200, height: 200 });
    const pics = [];
    for (let i = 0; i < 12; i++) pics.push({ line: `[FAKE] Plain ${i + 1}`, jpg: await plain(['#ffffff', '#eeeeee', '#dddddd'][i % 3]) });
    for (let i = 0; i < 10; i++) pics.push({ line: `[FAKE] Photo ${i + 1}`, jpg: await pdfPic(['#2050c0', '#c05020'][i % 2], 640 + i * 8, 480) });
    await page.goto(`${site}/admin/make-from/`);
    await page.locator('[data-mf-stage="input"]').waitFor();
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 표지 많은 안내.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfWithPics(pics)) });
    await page.locator('[data-mf-chosen="pdf"]').waitFor({ timeout: 60_000 });
    const line = page.locator('[data-mf-doc-pics]');
    assert.equal(await line.getAttribute('data-mf-doc-pics'), '10', '뒤쪽 사진을 찾지 못함');
    const text = await line.textContent();
    assert.match(text, /아주 작은 그림\(기호 · 선\) 12장/);
    assert.doesNotMatch(text, /채워 뒤/, '상한을 채우지 않았는데 뒤쪽을 보지 않았다고 알림');
  });

  await scenario('자료로 만들기 360px 그림 없는 문서: 사진 후보 상자 없음 · 그림 줄 없음', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
    const plain = { name: '[가짜] 안내.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(docxWithPics(LINES, [])) };
    await toWrite(page, site, plain);
    assert.equal(await page.locator('[data-doc-pics]').count(), 0);
  });

  const MEMO_MEET = '[가짜] 학부모 간담회 안내\n[가짜] 학부모님과 수업 방향을 이야기하는 자리입니다. 센터 강의실에서 엽니다.';
  const MEMO_EXAM = '[가짜] 중2 기말고사 수학 분석\n[가짜] 함수 단원 문항이 늘었고 서술형 비중이 커졌습니다. 다음 학기 대비 방향을 정리합니다.';

  // ── 스크린샷만(사진 · 캡처) · 간담회 종류 · 내신분석 넘기기(자료로 만들기 넓히기 2) ─────────────
  await scenario('자료로 만들기 360px 스크린샷만(지금 판 — 하나씩): 두 번째 캡처가 앞 캡처를 바꾸면 알림 · 읽은 캡처는 글 만들기 사진 후보 1장 → 고르면 얼굴 가리기 거쳐 올림', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
    const shotPng = await pic('#f0f0f0', 'png');
    await page.goto(`${site}/admin/make-from/`);
    await page.locator('[data-mf-level="old"]').waitFor();
    await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 캡처 1.png', mimeType: 'image/png', buffer: shotPng });
    await page.locator('[data-mf-chosen="image"]').waitFor();
    assert.equal(await page.locator('[data-mf-replaced]').count(), 0);
    assert.ok((await page.locator('[data-mf-chosen="image"]').textContent()).includes('사진 후보로 고를 수 있습니다'));
    await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 캡처 2.png', mimeType: 'image/png', buffer: shotPng });
    await page.locator('[data-mf-replaced]').waitFor();
    assert.equal(await page.locator('[data-mf-chosen]').count(), 1);
    assert.match(await page.locator('[data-mf-replaced]').textContent(), /^앞에 고른 자료\(\[가짜\] 캡처 1\.png\)는 뺐습니다\. 지금은 파일을 하나씩만 읽습니다/);
    await shot(page, 'shot-input-360.png');
    await fakeFaces(page);
    await page.locator('[data-mf-read]').click();
    await confirmPdf(page, { sent: () => fnCalls(log).length });
    await page.locator('[data-mf-stage="kind"]').waitFor();
    await page.locator('[data-mf-other] summary').click();
    await page.locator('[data-mf-kind="general_notice"]').click();
    await page.locator('[data-mf-stage="check"]').waitFor();
    if (await page.locator('[data-mf-ok-all]').count()) await page.locator('[data-mf-ok-all]').click();
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    const box = page.locator('[data-doc-pics]');
    await box.waitFor();
    assert.equal(await box.getAttribute('data-doc-pics'), '1');
    await shot(page, 'shot-box-360.png');
    assert.equal(uploads(log).length, 0, '고르지 않았는데 올림');
    await box.locator('[data-doc-pic="0"]').check();
    await box.locator('[data-doc-pics-use]').click();
    await waitMask(page);
    await confirmMask(page);
    await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1, null, { timeout: 60_000 });
    assert.ok(uploads(log).length >= 1);
  });

  await scenario('자료로 만들기 360px 간담회 자료 → 설명회·간담회·행사 틀 종류는 간담회(자료 글자로 — AI 를 부르지 않음)', async () => {
    const page = await newPage(360);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
    await page.goto(`${site}/admin/make-from/`);
    await page.getByLabel('메모 붙여넣기').fill(MEMO_MEET);
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-before], [data-mf-stage="kind"], [data-ai-ask="input"], [data-mf-error]:not([hidden])').first().waitFor();
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    await page.locator('[data-mf-stage="kind"]').waitFor();
    await page.locator('[data-mf-other] summary').click();
    await page.locator('[data-mf-kind="event_notice"]').click();
    await page.locator('[data-mf-stage="check"]').waitFor();
    if (await page.locator('[data-mf-ok-all]').count()) await page.locator('[data-mf-ok-all]').click();
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(await page.locator('[data-field="ev_kind"]').inputValue(), 'meeting', '간담회 자료가 설명회로 들어감');
    assert.equal(fnCalls(log).length, 1, '종류를 고르려 AI 를 더 부름');
    await shot(page, 'meeting-info-360.png');
  });

  await scenario('자료로 만들기 1280px ② [다른 종류] → 내신분석: 제목 · 본문 글자만 센터 이야기 글쓰기로(분류 내신분석 · 사진 0)', async () => {
    const page = await newPage(1280);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
    await page.goto(`${site}/admin/make-from/`);
    await page.getByLabel('메모 붙여넣기').fill(MEMO_EXAM);
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-before], [data-mf-stage="kind"], [data-ai-ask="input"], [data-mf-error]:not([hidden])').first().waitFor();
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    await page.locator('[data-mf-stage="kind"]').waitFor();
    await page.locator('[data-mf-other] summary').click();
    const pass = page.locator('[data-mf-pass="내신분석"]');
    assert.equal(await pass.textContent(), '내신분석 — 센터 이야기 글쓰기로');
    // 최종 걸어 보기 1222 E2: 센터 이모저모는 사진을 잃는 센터 이야기 대신 글 만들기([data-mf-pass-look])로
    assert.equal(await page.locator('[data-mf-pass]').count(), 1, '내신분석만');
    assert.equal(await page.locator('[data-mf-pass-look="center_misc"]').count(), 1);
    await shot(page, 'exam-kind-1280.png');
    await pass.click();
    await page.waitForURL(/\/admin\/stories\/#new$/);
    await page.locator('[data-post-form]').waitFor();
    assert.equal(await page.getByLabel('분류').inputValue(), '내신분석');
    assert.ok((await page.getByLabel(/제목(?! 얹지)/).inputValue()).length > 0, '제목이 넘어오지 않음');
    assert.ok((await page.locator('textarea[data-field="body"]').inputValue()).length > 0, '본문이 넘어오지 않음');
    assert.equal(await page.locator('.adm-photo').count(), 0);
    assert.equal(fnCalls(log).length, 1);
    await shot(page, 'exam-write-1280.png');
  });

  // ── 소식지도 사진 칸이 생김(원장님 요구 2026-12-22 — 예전 #293 "소식지에는 사진 칸이 없어 쓰지 않습니다" 대신 후보 상자) ─────────────
  const NOT_TO = '글자만 넘기는 [센터 이야기로 넘기기]로는 넘어가지 않습니다';
  for (const [width, src] of [
    [360, 'shot'],
    [1280, 'docx'],
  ]) {
    await scenario(`자료로 만들기 ${width}px ${src === 'shot' ? '스크린샷' : '그림 든 .docx'} → 소식지: ① 안내에 소식지 빠짐 없음 · ③ 안 씀 줄 없음 · 글 만들기 소식지 사진 칸 위에 후보 상자 · 고르기 전 올림 0`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
      await page.goto(`${site}/admin/make-from/`);
      await page.locator('[data-mf-stage="input"]').waitFor();
      if (src === 'shot') {
        await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 캡처.png', mimeType: 'image/png', buffer: await pic('#f4f4f4', 'png') });
        await page.locator('[data-mf-chosen="image"]').waitFor();
        const t = await page.locator('[data-mf-chosen="image"]').textContent();
        assert.ok(t.includes(NOT_TO) && !t.includes('사진 칸이 없는 소식지'), '① 사진 · 캡처 안내');
      } else {
        await page.locator('[data-mf-file]').setInputFiles(files.docx);
        await page.locator('[data-mf-doc-pics]').waitFor();
        const t = await page.locator('[data-mf-doc-pics]').textContent();
        assert.ok(t.includes(NOT_TO) && !t.includes('사진 칸이 없는 소식지'), '① 문서 그림 안내');
      }
      await shot(page, `nl-input-${width}.png`);
      const n = src === 'shot' ? '1' : '2';
      await pickKind(page, 'newsletter');
      assert.equal(await page.locator('[data-mf-pics-unused]').count(), 0, '③ 에 후보를 쓰지 않는다는 줄');
      // 자료에 날짜가 없으면 소식지 달을 고른다
      const month = page.locator('[data-mf-nl-month]');
      if ((await month.count()) && !(await month.inputValue())) await month.fill('2026-12');
      await shot(page, `nl-check-${width}.png`);
      await page.locator('[data-mf-next]').click();
      await page.locator('[data-write-step="info"]').waitFor();
      const box = page.locator('[data-doc-pics]');
      await box.waitFor();
      assert.equal(await box.getAttribute('data-doc-pics'), n);
      assert.equal(await page.locator('[data-doc-pics-unused]').count(), 0);
      await checkScreen(page, `소식지 사진 후보 ${width}`, width);
      await shot(page, `nl-write-${width}.png`);
      assert.equal(uploads(log).length, 0, '소식지인데 올림');
    });
  }

  await scenario('자료로 만들기 360px 사진 자료를 AI 가 수업 살펴보기(관문)로 봄: ② 관문 상자에 "넣은 사진 · 문서 속 그림 1장이 사진 후보로 넘어갑니다"', async () => {
    const page = await newPage(360);
    await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn('class_look') } });
    await fakeFaces(page);
    await page.goto(`${site}/admin/make-from/`);
    await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 수업 사진.png', mimeType: 'image/png', buffer: await pic('#e0e0e0', 'png') });
    await page.locator('[data-mf-chosen="image"]').waitFor();
    await page.locator('[data-mf-read]').click();
    await page.locator('[data-mf-before], [data-pdf-pick], [data-mf-stage="kind"], [data-mf-error]:not([hidden])').first().waitFor();
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    await confirmPdf(page);
    await page.locator('[data-mf-stage="kind"]').waitFor();
    const gate = page.locator('[data-mf-gate="class_look"]');
    await gate.waitFor();
    assert.equal(await gate.locator('[data-mf-gate-pics]').textContent(), '수업 살펴보기로 넣은 사진 · 문서 속 그림 1장이 사진 후보로 넘어갑니다.');
    await checkScreen(page, '관문 후보 알림 360', 360);
    await shot(page, 'gate-kind-360.png');
  });

  await scenario('자료로 만들기 1280px 열 수 없는 그림이 든 .docx: 후보에 "열 수 없는 그림 — 쓸 수 없습니다"(고를 수 없음) · 열리는 그림은 그대로 고름', async () => {
    const page = await newPage(1280);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
    // 머리만 PNG 인 깨진 그림(형식 검사는 지나지만 브라우저가 열지 못함) + 열리는 JPG
    const doc = docxWithPics(LINES, [
      { file: 'broken.png', bytes: fakeBytes('png', 6000) },
      { file: 'image2.jpeg', bytes: await pic('#2050c0', 'jpeg') },
    ]);
    await toWrite(page, site, { name: '[가짜] 깨진 그림.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(doc) });
    const box = page.locator('[data-doc-pics]');
    await box.waitFor();
    await box.locator('[data-doc-pic-bad]').waitFor();
    assert.equal(await box.locator('[data-doc-pic-bad]').count(), 1);
    assert.equal(await box.locator('[data-doc-pic-bad]').textContent(), '열 수 없는 그림 — 쓸 수 없습니다');
    assert.ok(await box.locator('[data-doc-pic="0"]').isDisabled(), '열 수 없는 그림을 고를 수 있음');
    assert.ok(!(await box.locator('[data-doc-pic="1"]').isDisabled()));
    // 장 수는 쓸 수 있는 그림만(전체 돌아보기 1221 고치면 좋은 것 3)
    assert.equal(await box.locator('h3').textContent(), '자료 그림 1장 — 사진 후보');
    assert.equal(await box.getAttribute('data-doc-pics'), '1');
    assert.equal(await box.locator('[data-doc-pics-empty]').isHidden(), true);
    await checkScreen(page, '열 수 없는 그림 1280', 1280);
    await shot(page, 'bad-pic-1280.png');
    await box.locator('[data-doc-pic="1"]').check();
    await box.locator('[data-doc-pics-use]').click();
    await waitMask(page);
    await confirmMask(page);
    await page.waitForFunction(() => document.querySelectorAll('.adm-photo[data-status="ready"]').length === 1, null, { timeout: 60_000 });
    assert.ok(uploads(log).length >= 1);
    assert.equal(await page.locator('.adm-photo[data-status="error"]').count(), 0, '열 수 없는 그림이 사진 칸에 들어감');
  });

  for (const width of [360, 1280]) {
    await scenario(`자료로 만들기 ${width}px 그림이 모두 열 수 없는 .docx: 후보 상자에 "쓸 수 있는 그림이 없습니다" 한 줄 · 장 수는 쓸 수 있는 것만(0) · 올리기 단추 잠김 · 올림 0`, async () => {
      const page = await newPage(width);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, functions: { 'ai-extract': extractFn() } });
      const doc = docxWithPics(LINES, [
        { file: 'broken1.png', bytes: fakeBytes('png', 6000) },
        { file: 'broken2.jpeg', bytes: fakeBytes('jpg', 5000) },
      ]);
      await toWrite(page, site, { name: '[가짜] 깨진 그림만.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(doc) });
      const box = page.locator('[data-doc-pics]');
      await box.waitFor();
      const empty = box.locator('[data-doc-pics-empty]');
      await empty.waitFor({ state: 'visible' });
      assert.equal(await empty.textContent(), '쓸 수 있는 그림이 없습니다. 자료 그림 2장 모두 열 수 없는 그림입니다. 사진은 아래 사진 칸에서 직접 올려 주세요.');
      assert.equal(await empty.getAttribute('role'), 'status');
      assert.equal(await box.locator('h3').textContent(), '자료 그림 — 쓸 수 있는 사진 후보 없음');
      assert.equal(await box.getAttribute('data-doc-pics'), '0');
      assert.equal(await box.locator('[data-doc-pic-bad]').count(), 2);
      assert.ok(await box.locator('[data-doc-pics-use]').isDisabled(), '고를 것이 없는데 올리기 단추가 눌림');
      assert.equal(await box.locator('[data-doc-pics-help]').count(), 1);
      assert.equal(await box.locator('[data-doc-pics-help]').isHidden(), true, '쓸 그림이 없는데 "고르고 누르세요" 도움말');
      assert.equal(uploads(log).length, 0);
      await checkScreen(page, `모두 열 수 없는 그림 ${width}`, width);
      await shot(page, `bad-all-${width}.png`);
    });
  }
}
