/**
 * 자료로 만들기 W-H 가짜 응답 시험(실제 DB · 보관함 · AI 에 닿지 않는다. 도구는 mock.mjs).
 * 서버 함수 ai-extract 는 저장소의 실제 흐름(supabase/functions/ai-extract/handler.ts handle)을 가짜 모드(AI_EXTRACT_MODE=fake — 제미나이 부르지 않음)로
 * 이 시험 안에서 돌려 응답을 만든다 — 요청 · 응답 약속이 화면과 서버에서 같은지 함께 본다.
 *
 * - ① 자료 넣기: 파일 · 사진 · 메모 한 화면, .hwp 안내, PDF · 사진 개인정보 안내, 보내기 전 가리기(전화번호), 사람 이름 물음 → name_answers
 * - ② AI 제안(학급개설안내) · [다른 종류 ▾] · [이대로]
 * - ③ 노란 칸(짐작) · [맞음] 전 다음 막기 · "자료의 어디서" → 원문 자리 · 글에 넣지 않은 것 · 비우기 · [처음부터 다시] · [직접 쓰기로 바꾸기]
 * - ④ 글 만들기로 넘기기: 반 칸 · 제목 · 본문 이어받기, 기기 보관본에 자료 원문 없음, 확인 요청 때 post_sources.input.extract(가린 원문 · 사실 조각)
 * - ⑤ 원장님 확인 화면: 원문 · 만든 글 나란히(360 탭 · 1280 두 칸), 사실 조각 → 원문 자리 강조
 * - .docx(이 기기에서 글자 뽑기) · PDF(파일째, 칸은 "확인 필요") · 배포 전(404) 안내
 * 360 · 1280 두 폭, 화면 검사(axe · 가로 스크롤 · 44px · 16px). 캡처: MF_SHOT_DIR(기본 reports/make-from/)
 *
 * 실행: node scripts/build-fake.mjs 뒤  PUBLIC_SUPABASE_URL=http://127.0.0.1:54329 node --test --test-concurrency=1 src/lib/admin/__tests__/make-from.e2e.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { MANAGER, OWNER, ROOT, checkScreen, mock, startPreview, supabaseRef } from './mock.mjs';
import { photo } from './fixtures.mjs';
import { handle } from '../../../../supabase/functions/ai-extract/handler.ts';

const OUT = process.env.MF_SHOT_DIR ? path.resolve(process.env.MF_SHOT_DIR) : path.join(ROOT, 'reports', 'make-from');
const NOW = new Date('2026-12-09T03:00:00Z');
const PHONE = '010-1234-5678';
const M1 = '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시';

/** 서버 함수 가짜 모드(파일 받기 열림) — 부른 사람은 MANAGER(송도) */
function extractFn({ admin = { role: 'manager', center_id: 'songdo' } } = {}) {
  const deps = {
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' },
    userId: async () => 'u',
    admin: async () => admin,
    centerName: async (c) => ({ songdo: '송도센터', cheongna: '청라센터' })[c] ?? null,
    centerNames: async () => ['송도센터', '청라센터', '시흥배곧센터', '김포한강센터', '산본센터'],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: 501, tries_left: null }, error: null }),
    finish: async () => ({ error: null }),
    fetch: async () => new Response('{}'),
    now: () => NOW.getTime(),
    sleep: async () => {},
    log: () => {},
  };
  return async (body) => (await handle('POST', 'Bearer t', async () => body, deps)).body;
}

// ── 아주 작은 .docx(저장 방식 ZIP + word/document.xml) ───────────
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function docx(inner) {
  const xml = Buffer.from(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${inner}</w:body></w:document>`,
  );
  const name = Buffer.from('word/document.xml');
  const crc = crc32(xml);
  const lfh = Buffer.alloc(30);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt32LE(crc, 14);
  lfh.writeUInt32LE(xml.length, 18);
  lfh.writeUInt32LE(xml.length, 22);
  lfh.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(xml.length, 20);
  cd.writeUInt32LE(xml.length, 24);
  cd.writeUInt16LE(name.length, 28);
  const local = Buffer.concat([lfh, name, xml]);
  const central = Buffer.concat([cd, name]);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, eocd]);
}
const P = (t, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const TC = (t) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const TBL = (rows) => `<w:tbl>${rows.map((r) => `<w:tr>${r.map(TC).join('')}</w:tr>`).join('')}</w:tbl>`;
const DOCX = docx(
  [
    P('[가짜] 겨울 독서 행사 운영안', 'Title'),
    P('행사 소개', 'Heading1'),
    P('[가짜] 겨울방학 동안 책을 함께 읽는 행사입니다.'),
    P('진행 방법', 'Heading1'),
    P('[가짜] 매주 한 권을 읽고 이야기를 나눕니다.'),
    TBL([
      ['주', '읽을 책'],
      ['1주', '[가짜] 책 하나'],
      ['2주', '[가짜] 책 둘'],
    ]),
    TBL([
      ['구분', '내용'],
      ['준비물', '[가짜] 공책'],
    ]),
  ].join(''),
);
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n%[가짜]\n'), Buffer.alloc(300, 32)]);

async function shot(page, name) {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelector('[data-post-actions]')?.style.setProperty('position', 'static');
  });
  await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  await page.evaluate(() => document.querySelector('[data-post-actions]')?.style.removeProperty('position'));
}

const stage = (page, s) => page.locator(`[data-mf-stage="${s}"]`).waitFor();
const errorText = (page) => page.locator('[data-mf-error]:not([hidden])').textContent();
const fnCalls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-extract');
const draftText = (page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('weiz.admin.draft'))
      .map((k) => localStorage.getItem(k))
      .join('\n'),
  );

let ref;
let server;
let browser;
let base;

const newPage = async (width, { height = 844 } = {}) => {
  const mobile = width < 1024;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOW);
  page.on('pageerror', (e) => console.error(`  [pageerror] ${e.message}`));
  page.on('dialog', (d) => d.accept());
  return page;
};

test.before(async () => {
  ref = await supabaseRef();
  await mkdir(OUT, { recursive: true });
  server = await startPreview(Number(process.env.MF_MOCK_PORT ?? 0));
  base = server.base;
  browser = await chromium.launch({ args: ['--lang=ko-KR'] });
});
test.after(async () => {
  await browser?.close();
  server?.kill();
});

for (const width of [360, 1280]) {
  test(`${width}px 메모 → ① 가리기 · .hwp 안내 → ② AI 제안 → ③ 노란 칸 · 자료의 어디서 → 글 만들기 반 칸 이어받기 · 보관본에 원문 없음`, async () => {
    const page = await newPage(width);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
    await page.goto(`${base}/admin/make-from/`);
    await stage(page, 'input');
    assert.equal(await page.locator('.adm-h1').textContent(), '자료로 만들기');
    for (const name of ['파일 고르기', '사진/캡처']) assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1, name);
    assert.ok((await page.locator('[data-mf-privacy]').textContent()).includes('학생 이름 · 전화번호가 든 자료는 올리지 마세요'));
    assert.equal(await page.locator('[data-mf-photo]').getAttribute('capture'), 'environment');
    await checkScreen(page, `① 자료 넣기 ${width}`, width);
    await shot(page, `1-input-${width}.png`);

    // 빈 자료
    await page.locator('[data-mf-read]').click();
    assert.equal(await errorText(page), '파일을 고르거나 메모를 붙여 넣어 주세요.');
    // 한글 파일: 쉬운 안내(보내지 않음)
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 공문.hwp', mimeType: 'application/octet-stream', buffer: Buffer.from('[가짜]') });
    assert.equal(await errorText(page), '한글(.hwp) 파일은 [파일] → [PDF로 저장]한 뒤 올려 주세요.');
    await checkScreen(page, `.hwp 안내 ${width}`, width);
    await shot(page, `2-hwp-${width}.png`);
    await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 공문.hwpx', mimeType: 'application/octet-stream', buffer: Buffer.from('[가짜]') });
    assert.equal(await errorText(page), '한글(.hwp) 파일은 [파일] → [PDF로 저장]한 뒤 올려 주세요.');
    assert.equal(fnCalls(log).length, 0);

    // 메모 + 전화번호 → 가려서 보냄
    await page.getByLabel('메모 붙여넣기').fill(`${M1} 문의 ${PHONE}`);
    await page.locator('[data-mf-read]').click();
    await stage(page, 'kind');
    const sent = fnCalls(log)[0].body;
    assert.equal(sent.source, 'memo');
    assert.equal(sent.center_id, 'songdo');
    assert.equal(sent.post_id, null);
    assert.ok(!sent.text.includes(PHONE) && sent.text.includes('[전화번호]'), sent.text);
    assert.equal(sent.screen_masked, 1);

    // ② AI 제안
    assert.equal(await page.locator('[data-mf-suggest]').getAttribute('data-mf-suggest'), 'class_open');
    assert.match(await page.locator('[data-mf-suggest]').textContent(), /AI 제안: 학급개설안내/);
    await page.locator('[data-mf-other] summary').click();
    const kinds = await page.locator('[data-mf-kind]').evaluateAll((els) => els.map((e) => e.dataset.mfKind));
    assert.ok(kinds.includes('general_notice') && kinds.includes('event_notice') && kinds.includes('class_look'), kinds.join());
    assert.ok(!kinds.includes('newsletter'), '소식지를 고를 수 있음');
    await checkScreen(page, `② AI 제안 ${width}`, width);
    await shot(page, `3-kind-${width}.png`);
    await page.locator('[data-mf-keep]').click();

    // ③ 노란 칸
    await stage(page, 'check');
    const yellow = await page.locator('[data-mf-yellow]').evaluateAll((els) => els.map((e) => e.dataset.mfYellow));
    assert.deepEqual(yellow.sort(), ['c.0.end_time', 'c.0.start_date', 'c.0.start_time']);
    assert.match(await page.locator('[data-mf-yellow="c.0.start_date"]').textContent(), /연도 짐작/);
    assert.match(await page.locator('[data-mf-field="c.0.grade"]').textContent(), /자료: "중1"/);
    assert.equal(await page.locator('[data-mf-omitted]').count(), 1);
    // 다음 막기
    await page.locator('[data-mf-next]').click();
    assert.match(await errorText(page), /노란 칸 3곳을 아직 확인하지 않았습니다/);
    assert.equal(await page.locator('[data-mf-stage="check"]').count(), 1);
    // 자료의 어디서 → 원문 자리 강조
    await page.locator('[data-mf-field="c.0.days"] [data-mf-quote]').click();
    const active = page.locator('[data-source-mark][data-active]');
    assert.equal(await active.textContent(), '화목');
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-source-mark')), true, '원문 자리로 초점');
    assert.ok((await page.locator('[data-source-text]').textContent()).includes('[전화번호]'), '원문은 가린 뒤 글자');
    await checkScreen(page, `③ 확인 ${width}`, width);
    await shot(page, `4-check-${width}.png`);
    // 끝 시각은 비우고, 나머지는 [맞음]
    await page.locator('[data-mf-clear="c.0.end_time"]').click();
    assert.match(await page.locator('[data-mf-field="c.0.end_time"]').textContent(), /—/);
    await page.locator('[data-mf-ok="c.0.start_time"]').click();
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.mfOk), 'c.0.start_date', '다음 노란 칸으로 초점');
    await page.locator('[data-mf-ok="c.0.start_date"]').click();
    assert.equal(await page.locator('[data-mf-yellow]').count(), 0);
    assert.equal(await page.locator('[data-mf-pending]').getAttribute('data-mf-pending'), '0');
    await shot(page, `5-check-done-${width}.png`);

    // ④ 글 만들기 주요 정보로
    await page.locator('[data-mf-next]').click();
    await page.locator('[data-write-step="info"]').waitFor();
    assert.equal(new URL(page.url()).pathname, '/admin/write/');
    const r = page.locator('[data-class-row="1"]');
    assert.equal(await r.locator('[data-class-field="name"]').inputValue(), '중1 심화수학');
    assert.equal(await r.locator('[data-class-field="subject"]').inputValue(), '수학');
    assert.equal(await r.locator('[data-class-field="start_date"]').inputValue(), '2027-03-02');
    assert.equal(await r.locator('[data-class-field="end_time"]').inputValue(), '', '비운 칸은 빈칸');
    assert.equal(await page.locator('.adm-h1').textContent(), '글 만들기');
    await page.waitForTimeout(800);
    const kept = await draftText(page);
    assert.ok(kept.includes('class_open'), '기기 보관본이 없음(새로 고침 대비)');
    assert.ok(!kept.includes('[전화번호]') && !kept.includes('문의'), '자료 원문이 기기 보관본에 남음');
    await checkScreen(page, `④ 글 만들기 이어받기 ${width}`, width);
    await shot(page, `6-write-info-${width}.png`);
  });
}

test('360px .docx → 이 기기에서 글자만 보냄 · 자유 글 → 일반 공지 · 글에 넣지 않은 것 → 확인 요청 때 post_sources 에 가린 원문 · 사실 조각', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await stage(page, 'input');
  await page
    .locator('[data-mf-file]')
    .setInputFiles({ name: '[가짜] 운영안.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: DOCX });
  await page.locator('[data-mf-chosen="docx"]').waitFor();
  assert.match(await page.locator('[data-mf-chosen-note]').textContent(), /표 2개/);
  await page.locator('[data-mf-read]').click();
  await stage(page, 'kind');
  const sent = fnCalls(log)[0].body;
  assert.equal(sent.source, 'docx');
  assert.equal(sent.file, undefined, '워드 파일 자체를 보냄');
  assert.ok(sent.text.includes('# 행사 소개') && sent.text.includes('| 주 | 읽을 책 |'), sent.text);
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'general_notice');
  assert.equal(await page.locator('[data-mf-yellow]').count(), 0);
  const omitted = page.locator('details[data-mf-omitted]');
  assert.ok(Number(await omitted.getAttribute('data-mf-omitted')) > 0, '글에 넣지 않은 것 목록이 없음');
  await omitted.locator('summary').click();
  await checkScreen(page, '③ 워드 확인 360', 360);
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  const body = await page.locator('[data-write-step="info"] [data-field="body"]').inputValue();
  assert.ok(body.includes('| 주 | 읽을 책 |'), body);
  // 미리보기 → 확인 요청
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-step="preview"]').waitFor();
  await page.getByRole('button', { name: '다음', exact: true }).click();
  await page.locator('[data-write-check]:not([data-write-check="loading"])').waitFor();
  await page.locator('[data-post-actions] [data-action="request"]').click();
  // [가짜] 대괄호 글자는 한 번 더 누르면 진행(자동 검사의 대괄호 확인)
  const err = page.locator('[data-post-error]:not([hidden])');
  await err.waitFor();
  assert.match(await err.textContent(), /대괄호 글자가 있습니다/);
  await page.locator('[data-post-actions] [data-action="request"]').click();
  await page.locator('[data-write-done]').waitFor();
  const writes = log.filter((l) => (l.table === 'posts' || l.table === 'post_sources') && l.method !== 'GET' && l.method !== 'HEAD');
  assert.deepEqual(
    writes.map((l) => `${l.method} ${l.table}${l.body?.status ? ` ${l.body.status}` : ''}`),
    ['POST posts draft', 'POST post_sources', 'PATCH posts pending'],
  );
  const src = writes[1].body;
  assert.equal(src.input.template, 'general_notice');
  assert.equal(src.input.extract.v, 1);
  assert.equal(src.input.extract.source, 'docx');
  assert.equal(src.input.extract.text, sent.text, '보낸 가린 글이 원문');
  assert.equal(src.input.extract.run_id, 501);
  for (const f of src.input.extract.facts) assert.ok(sent.text.replace(/\s+/g, ' ').includes(f.quote.replace(/\s+/g, ' ')), `자료에 없는 글자: ${f.quote}`);
  assert.equal(src.memo, null);
  assert.equal(src.ai_output.from, 'extract');
  assert.equal(src.ai_output.run_id, 501);
});

test('360px PDF → 파일째 · 칸은 "확인 필요"(노란 칸) → [직접 쓰기로 바꾸기]는 틀 고르기부터, 본문에 문장 · 표', async () => {
  const page = await newPage(360);
  const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await page.locator('[data-mf-file]').setInputFiles({ name: '[가짜] 안내.pdf', mimeType: 'application/pdf', buffer: PDF });
  await page.locator('[data-mf-chosen="pdf"]').waitFor();
  assert.match(await page.locator('[data-mf-chosen]').textContent(), /학생 이름 · 전화번호가 든 자료는 올리지 마세요/);
  await page.locator('[data-mf-read]').click();
  await stage(page, 'kind');
  const sent = fnCalls(log)[0].body;
  assert.deepEqual([sent.source, sent.file.mime, sent.text], ['pdf', 'application/pdf', undefined]);
  assert.equal(Buffer.from(sent.file.data, 'base64').subarray(0, 5).toString(), '%PDF-');
  await page.locator('[data-mf-keep]').click();
  await stage(page, 'check');
  const yellow = await page.locator('[data-mf-yellow]').count();
  assert.ok(yellow > 0, 'PDF 칸이 노란 칸이 아님');
  assert.match(await page.locator('[data-mf-yellow]').first().textContent(), /파일에서 읽은 값이라/);
  assert.equal(await page.locator('[data-source-notext]').count(), 1, 'PDF 는 원문 글자 없음 안내');
  const factsTitle = await page.locator('[data-source-view] .adm-progress__t').first().textContent();
  assert.equal(factsTitle, '사실 조각', 'PDF 에 "누르면 원문의 그 자리로" 제목');
  await checkScreen(page, '③ PDF 확인 360', 360);
  await shot(page, '7-check-pdf-360.png');
  await page.locator('[data-mf-to-direct]').click();
  await page.locator('[data-write-step="pick"]').waitFor();
  assert.equal(await page.locator('[data-make-from-link]').count(), 1, '틀 고르기에 자료로 만들기 진입 링크');
});

test('360px 설명회로 만든 자료 글: 저장 전 새로 고침에도 기기 보관본에 자료 표시(from extract)가 남음 · 자료 원문은 없음', async () => {
  const page = await newPage(360);
  await mock(page, ref, { admin: MANAGER, tables: { posts: [], post_sources: [], events: [] }, keepInserts: true, functions: { 'ai-extract': extractFn() } });
  await page.goto(`${base}/admin/make-from/`);
  await stage(page, 'input');
  await page.getByLabel('메모 붙여넣기').fill(`${M1} 문의 ${PHONE}`);
  await page.locator('[data-mf-read]').click();
  await stage(page, 'kind');
  await page.locator('[data-mf-other] summary').click();
  await page.locator('[data-mf-kind="event_notice"]').click();
  await stage(page, 'check');
  assert.equal(await page.locator('[data-mf-stage]').getAttribute('data-mf-template'), 'event_notice');
  for (let i = 0; i < 20 && (await page.locator('[data-mf-ok]').count()) > 0; i++) await page.locator('[data-mf-ok]').first().click();
  assert.equal(await page.locator('[data-mf-yellow]').count(), 0);
  await page.locator('[data-mf-next]').click();
  await page.locator('[data-write-step="info"]').waitFor();
  await page.waitForTimeout(800);
  const stored = () =>
    page.evaluate(() =>
      Object.keys(localStorage)
        .filter((k) => k.startsWith('weiz.admin.draft'))
        .map((k) => JSON.parse(localStorage.getItem(k) ?? 'null')),
    );
  const before = await stored();
  assert.equal(before.length, 1);
  assert.equal(before[0].template, 'event_notice');
  assert.equal(before[0].ai?.from, 'extract', '설명회 자료 글의 보관본에 자료 표시가 없음');
  assert.ok(!JSON.stringify(before).includes('[전화번호]'), '자료 원문이 기기 보관본에 남음');
  // 새로 고침 → 보관본으로 이어 하기 → 다시 보관해도 자료 표시 유지
  await page.reload();
  await page.locator('[data-resume]').waitFor();
  await page.locator('[data-write-step="info"] [data-field="title"]').fill('[가짜] 설명회 새 제목');
  await page.waitForTimeout(800);
  const after = await stored();
  assert.equal(after[0].fields.title, '[가짜] 설명회 새 제목', '새로 고침 뒤 다시 보관되지 않음');
  assert.equal(after[0].ai?.from, 'extract', '새로 고침 뒤 자료 표시가 사라짐');
  assert.equal(after[0].ai?.run_id, 501);
});

test('360px 사진 → 1600px 로 줄여 인라인 · 사람 이름 물음 → name_answers · 배포 전(404) 안내 · [처음부터 다시]', async () => {
  const page = await newPage(360);
  let n = 0;
  const real = extractFn();
  const log = await mock(page, ref, {
    admin: MANAGER,
    tables: { posts: [] },
    functions: { 'ai-extract': async (b) => (++n === 1 ? { http: 404, body: { code: 'NOT_FOUND' } } : real(b)) },
  });
  await page.goto(`${base}/admin/make-from/`);
  await page.getByLabel('메모 붙여넣기').fill('[가짜] 민준이가 발표했습니다. 중1 수학반 3월 2일 개강');
  await page.locator('[data-mf-read]').click();
  // 보내기 전에 묻는다(서버에 가지 않음)
  await page.locator('[data-ai-ask="input"] [data-ai-ask-item]').first().waitFor();
  assert.equal(fnCalls(log).length, 0);
  await checkScreen(page, '이름 물음 360', 360);
  await page.locator('[data-ai-ask="input"] [data-action="ask-no"]').first().click();
  await page.locator('[data-mf-read]').click();
  assert.equal(await errorText(page), '지금은 자료 읽기를 쓸 수 없습니다. [직접 쓰기]로 칸에 직접 넣어 주세요.');
  assert.deepEqual(fnCalls(log)[0].body.name_answers.not_names.length, 1);
  await page.locator('[data-mf-read]').click();
  await stage(page, 'kind');
  await page.locator('[data-mf-restart]').click();
  await stage(page, 'input');
  // 사진: 4032×3024 → 긴 변 1600
  await page.getByLabel('메모 붙여넣기').fill('');
  await page.locator('[data-mf-photo]').setInputFiles({ name: '[가짜] 캡처.jpg', mimeType: 'image/jpeg', buffer: await photo() });
  await page.locator('[data-mf-chosen="image"]').waitFor();
  await page.locator('[data-mf-read]').click();
  await stage(page, 'kind');
  const sent = fnCalls(log).at(-1).body;
  assert.equal(sent.source, 'image');
  const dims = await page.evaluate(async (b64) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/webp;base64,${b64}`)).blob());
    return [bmp.width, bmp.height];
  }, sent.file.data);
  assert.equal(Math.max(...dims), 1600, dims.join('x'));
});

for (const width of [360, 1280]) {
  test(`${width}px 원장님 확인 화면: 자료 원문 · 만든 글 나란히(좁으면 탭, 넓으면 두 칸) · 사실 조각 → 원문 자리, 자료 기록 없는 글은 그대로`, async () => {
    const page = await newPage(width);
    const text = `${M1}\n문의 [전화번호]\n\n[가짜] 둘째 문단입니다.`;
    const row = {
      id: 61,
      type: 'notice',
      center_id: 'songdo',
      category: '학급 안내',
      template: 'class_open',
      template_data: {
        classes: [{ name: '중1 심화수학', subject: '수학', grade: '중1', days: ['화', '목'], start_time: '17:00', end_time: '19:00', start_date: '2027-03-02', desc: '' }],
      },
      title: '[가짜] 중1 심화수학 새 반',
      summary: null,
      body: '[가짜] 본문',
      cover_url: null,
      images: [],
      attachments: [],
      pinned: false,
      consent_confirmed: false,
      status: 'pending',
      published_at: null,
      requested_at: '2026-12-08T01:00:00Z',
      reviewed_at: null,
      return_reason: null,
      created_at: '2026-12-08T00:00:00Z',
      updated_at: '2026-12-08T01:00:00Z',
    };
    const plain = { ...row, id: 62, title: '[가짜] 직접 쓴 글', template: 'general_notice', template_data: null };
    const sources = [
      {
        post_id: 61,
        input: {
          template: 'class_open',
          extract: {
            v: 1,
            source: 'memo',
            text,
            run_id: 501,
            facts: [
              { label: '반 1 요일', value: '화,목', quote: '화목' },
              { label: '반 1 개강일', value: '2027-03-02', quote: '3월 2일' },
              { label: '요점 1', value: '[가짜] 없는 글자', quote: '자료에 없는 글자' },
            ],
            omitted: [],
          },
        },
        memo: null,
        ai_output: { run_id: 501, run_ids: [501], title: '[가짜] 중1 심화수학 새 반', summary: '', body: '[가짜] 본문', passed: true, hits: [], from: 'extract' },
      },
    ];
    await mock(page, ref, { admin: OWNER, tables: { posts: [row, plain], post_sources: sources, events: [], results: [] } });
    await page.goto(`${base}/admin/review/#post-61`);
    const cmp = page.locator('[data-compare]');
    await cmp.waitFor();
    assert.equal(await page.locator('.adm-review').evaluate((el) => el.classList.contains('adm-review--src')), true);
    const visible = (key) => page.locator(`[data-compare-pane="${key}"]`).isVisible();
    if (width < 1024) {
      assert.equal(await page.locator('[data-compare-tabs]').isVisible(), true);
      assert.deepEqual([await visible('source'), await visible('made')], [false, true], '처음은 만든 글');
      await page.locator('[data-compare-tab="source"]').click();
      assert.deepEqual([await visible('source'), await visible('made')], [true, false]);
      assert.equal(await page.locator('[data-compare-tab="source"]').getAttribute('aria-pressed'), 'true');
    } else {
      assert.equal(await page.locator('[data-compare-tabs]').isVisible(), false);
      assert.deepEqual([await visible('source'), await visible('made')], [true, true]);
      const [a, b] = await page.locator('[data-compare-pane]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
      assert.ok(a.right <= b.left && Math.abs(a.top - b.top) < 2, '두 칸이 나란히가 아님');
    }
    assert.equal(await page.locator('[data-source-fact-missing]').count(), 1, '원문에 없는 조각 표시');
    assert.equal(await page.locator('[data-review-source]').count(), 0, '자료 기록을 칸 이름 그대로 늘어놓음');
    await page.locator('[data-source-fact="1"]').click();
    assert.equal(await page.locator('[data-source-mark][data-active]').textContent(), '3월 2일');
    await page.locator('[data-preview-pane] iframe').evaluate((f) => new Promise((r) => (f.contentDocument?.readyState === 'complete' ? r() : f.addEventListener('load', r))));
    await checkScreen(page, `원장님 확인 원문 나란히 ${width}`, width);
    await shot(page, `8-review-${width}.png`);
    if (width < 1024) {
      await page.locator('[data-compare-tab="made"]').click();
      await shot(page, `8-review-made-${width}.png`);
    }
    // 자료 기록 없는 글: 지금처럼 미리보기만
    await page.goto(`${base}/admin/review/#post-62`);
    await page.reload();
    await page.locator('[data-preview-pane]').waitFor();
    assert.equal(await page.locator('[data-compare]').count(), 0);
    assert.equal(await page.locator('.adm-review--src').count(), 0);
  });
}
