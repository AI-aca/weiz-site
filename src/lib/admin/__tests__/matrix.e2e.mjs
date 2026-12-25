/**
 * 글 종류 × 올리는 자료 표(2026-12-25)에서 메운 칸 — 가짜 응답, 실제 DB · AI 없음(도구는 mock.mjs). 자료는 모두 지어낸 것.
 *
 *   ① 사진 글 3종 × 글자 있는 PDF: 종류를 먼저 골라도 PDF 글자가 [AI 에게 전할 말]로(이 기기에서 뽑음 — AI 안 부름)
 *   ② 사진 글 × 스캔 PDF: 말없이 비우지 않고 [AI 로 PDF 읽고 넘기기] → PDF 만 보내고(사진은 안 보냄) 그 글 만들기로
 *   ③ AI 꺼짐 × 글자 있는 PDF: 본문 · 반 칸까지 · 스캔 · 암호 PDF 는 까닭과 할 일
 *   ④ 둘째 PDF 는 글자로 함께 읽고(AI 부르기 한 번), 글자가 없으면 까닭
 *   ⑤ 한글 + PDF 를 함께 읽은 뒤 넘기면 PDF 내용도 [AI 에게 전할 말]에
 *
 * editor.e2e.mjs 가 묶음 'matrix' 로 부른다. 캡처: reports/matrix/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, ROOT, checkScreen, mock } from './mock.mjs';
import { photo } from './fixtures.mjs';
import { fakeFaces } from './photo-mask.e2e.mjs';
import { extractFn } from './ai-off.e2e.mjs';
import { hwpxWithPics, pdfPage, pdfWithPics, pdfWithText } from './doc-image-fixtures.ts';

const OUT = path.join(ROOT, 'reports', 'matrix');
const limits = (enabled) => [{ id: 1, enabled, per_post_tries: 3 }];
const pdf = (name, bytes) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
const LINES = ['[가짜] 물의 상태 변화 실험', '얼음이 녹는 모습을 지켜보았습니다.'];
const CLASS_ROWS = [['반 이름', '과목', '학년', '요일'], ['가짜 심화반', '수학', '중1', '화, 목'], ['가짜 기본반', '과학', '초5', '월, 수']];
const calls = (log) => log.filter((l) => l.method === 'FN' && l.table === 'ai-extract' && l.body && 'source' in l.body);
const info = (page) => page.locator('[data-write-step="info"]');

export async function matrixScenarios({ scenario, newPage, ref, base }) {
  await mkdir(OUT, { recursive: true });
  const { default: sharp } = await import('sharp');
  const jpg = { bytes: new Uint8Array(await sharp({ create: { width: 640, height: 480, channels: 3, background: '#7a8899' } }).jpeg().toBuffer()), width: 640, height: 480 };
  const SCAN = pdf('스캔.pdf', pdfWithPics([{ line: '', jpg }]));
  const TEXT = pdf('수업.pdf', pdfWithText([pdfPage([...LINES, ['주', '내용'], ['1주', '가짜 얼음 놀이']])]));

  async function open(page, { on = true, kind = '', from = 'story', fn = extractFn(true) } = {}) {
    await fakeFaces(page);
    const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], events: [], post_sources: [], ai_limits: limits(on) }, functions: { 'ai-extract': fn }, keepInserts: true });
    await page.goto(`${base}/admin/make-from/?from=${from}`);
    await page.waitForFunction(() => document.querySelector('[data-mf-level="new"]') || document.querySelector('[data-ai-off]'));
    if (kind) await page.locator('[data-mf-hint]').selectOption(kind);
    return log;
  }
  /** 파일을 넣고 다 읽을 때까지 */
  async function put(page, files, n = files.length) {
    await page.locator('[data-mf-file]').first().setInputFiles(files);
    await page.waitForFunction((c) => !document.querySelector('[data-mf-picking]') && (document.querySelectorAll('[data-mf-chosen]').length >= c || document.querySelector('[data-mf-file-error]')), n);
  }
  /** 이름 물음이 뜨면 "이름이 아닙니다" 뒤 다시 */
  async function press(page, sel) {
    await page.locator(sel).first().click();
    await page.waitForTimeout(100);
    if (!(await page.locator('[data-ai-ask="input"]').count())) return;
    const no = page.locator('[data-ai-ask="input"] [data-action="ask-no"]');
    while (await no.count()) await no.first().click();
    await page.locator(sel).first().click();
  }
  async function memoOf(page) {
    const fact = info(page).locator('[data-fact-input]').first();
    if ((await fact.count()) && !(await fact.inputValue())) await fact.fill('[가짜] 한 줄');
    await page.getByRole('button', { name: '다음', exact: true }).click();
    await page.locator('[data-look-make]').waitFor();
    return page.locator('[data-look-make] [data-field="memo"]').inputValue();
  }
  const shot = async (page, name) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(OUT, name), fullPage: true });
  };

  for (const [kind, width] of [['class_look', 360], ['study_note', 1280], ['center_misc', 360]]) {
    await scenario(`표1225 ① ${width}px ${kind} × 글자 있는 PDF: 종류를 먼저 골라도 PDF 글자 · 표가 [AI 에게 전할 말]로(AI 안 부름)`, async () => {
      const page = await newPage(width);
      const log = await open(page, { kind });
      await put(page, [TEXT]);
      await checkScreen(page, `관문 PDF ${kind}`, width);
      await shot(page, `gate-pdf-${kind}-${width}.png`);
      await press(page, '[data-mf-gate-go]');
      await info(page).waitFor();
      const memo = await memoOf(page);
      assert.ok(memo.includes('얼음이 녹는 모습을 지켜보았습니다') && memo.includes('| 1주 | 가짜 얼음 놀이 |'), `PDF 글자가 넘어오지 않음: "${memo}"`);
      assert.equal(calls(log).length, 0);
    });
  }

  await scenario('표1225 ② 360px 수업 살펴보기 × 스캔 PDF + 사진: 못 뽑았다고 말하고 [AI 로 PDF 읽고 넘기기] → PDF 만 보내고 사진은 후보로', async () => {
    const page = await newPage(360);
    const log = await open(page, { kind: 'class_look' });
    await put(page, [SCAN, { name: '수업.jpg', mimeType: 'image/jpeg', buffer: await photo() }]);
    const gate = page.locator('[data-mf-gate="class_look"]');
    assert.equal(await gate.locator('[data-mf-gate-ai]').count(), 1, 'AI 로 읽고 넘길 길이 없음');
    assert.match(await gate.locator('[data-mf-gate-pdf="unread"]').innerText(), /스캔\.pdf.*글자를 뽑지 못했습니다/);
    await checkScreen(page, '관문 스캔 PDF', 360);
    await shot(page, 'gate-scan-360.png');
    await gate.locator('[data-mf-gate-ai]').click();
    await info(page).waitFor({ timeout: 40_000 });
    assert.deepEqual(calls(log).map((c) => (c.body.files ?? []).map((f) => f.mime)), [['application/pdf']], '사진까지 보냈거나 부른 수가 다름');
    assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '2', 'PDF 속 그림 · 넣은 사진이 후보에 없음');
    assert.match(await memoOf(page), /가짜 응답/, 'AI 가 읽은 글이 넘어오지 않음');
  });

  await scenario('표1225 ② 360px 학습노트 × 스캔 PDF 를 그대로 넘기면: 글자를 넣었다고 말하지 않는다', async () => {
    const page = await newPage(360);
    await open(page, { kind: 'study_note' });
    await put(page, [SCAN]);
    await press(page, '[data-mf-gate-go]');
    const note = await page.locator('[data-write-handoff-note]').innerText();
    assert.doesNotMatch(note, /글자를 \[AI 에게 전할 말\]에 넣었습니다/, `빈 칸인데 넣었다고 함: ${note}`);
    assert.match(note, /가져온 글자는 없습니다/);
  });

  for (const width of [360, 1280]) {
    await scenario(`표1225 ③ ${width}px AI 꺼짐 개강반 × 글자 있는 PDF: 반 표가 개설 반 칸으로 · 나머지 글은 본문으로`, async () => {
      const page = await newPage(width);
      const log = await open(page, { on: false, kind: 'class_open', from: 'notice' });
      await put(page, [pdf('반표.pdf', pdfWithText([pdfPage(['[가짜] 새 반 안내', ...CLASS_ROWS, '교재는 첫날 나눠 드립니다.'])]))]);
      const line = await page.locator('[data-mf-off-line="pdf"]').first().innerText();
      assert.match(line, /이 기기에서 PDF 글자 \d+자를 뽑았습니다/, line);
      await checkScreen(page, `AI 꺼짐 PDF ${width}`, width);
      await shot(page, `off-pdf-${width}.png`);
      await press(page, '[data-mf-direct]');
      await info(page).waitFor();
      assert.equal(await info(page).locator('[data-class-row]').count(), 2, 'PDF 반 표가 개설 반 칸에 없음');
      assert.match(await info(page).locator('textarea[data-field="body"]').inputValue(), /교재는 첫날 나눠 드립니다/);
      assert.doesNotMatch(await page.locator('[data-write-handoff-note]').innerText(), /가져오지 못했습니다/, '읽은 PDF 를 못 읽었다고 함');
      assert.equal(calls(log).length, 0);
    });
  }

  await scenario('표1225 ③ 360px AI 꺼짐: 스캔 PDF 는 까닭 · 할 일, 암호 PDF 는 넣지 않고 푸는 법', async () => {
    const page = await newPage(360);
    await open(page, { on: false, kind: 'general_notice', from: 'notice' });
    await put(page, [SCAN]);
    assert.match(await page.locator('[data-mf-off-line="pdf"]').first().innerText(), /스캔한 것.*글자를 뽑지 못했습니다.*메모 칸에 적어 주세요/);
    await page.locator('[data-mf-drop]').click();
    await put(page, [pdf('잠김.pdf', pdfWithText([pdfPage(LINES)], { locked: true }))]);
    assert.match(await page.locator('[data-mf-file-error]').innerText().catch(() => ''), /암호가 걸린 PDF.*암호를 풀고/, '암호 PDF 를 말없이 받음');
    assert.equal(await page.locator('[data-mf-chosen]').count(), 0);
  });

  await scenario('표1225 ④ 360px 일반 공지 × PDF 2개: 둘째는 글자로 함께(AI 한 번) · 글자 없는 둘째는 까닭', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await put(page, [TEXT, pdf('붙임.pdf', pdfWithText([pdfPage(['[가짜] 붙임 안내입니다', '셔틀은 3월 2일 오후 2시부터 후문 앞에 섭니다.'])]))]);
    assert.equal(await page.locator('[data-mf-chosen]').count(), 2, `둘째 PDF 를 넣지 못함: ${await page.locator('[data-mf-file-error]').innerText().catch(() => '')}`);
    await checkScreen(page, 'PDF 2개', 360);
    await shot(page, 'two-pdf-360.png');
    await press(page, '[data-mf-read]');
    await page.locator('[data-mf-before], [data-mf-stage="kind"]').first().waitFor({ timeout: 40_000 });
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    await page.locator('[data-mf-stage="kind"]').waitFor({ timeout: 40_000 });
    const sent = calls(log);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].body.files.map((f) => f.mime), ['application/pdf']);
    assert.match(sent[0].body.text, /후문 앞에 섭니다/);
    assert.doesNotMatch(sent[0].body.text, /얼음이 녹는/, '첫 PDF 를 파일과 글자로 두 번 보냄');
  });

  await scenario('표1225 ④ 360px 첫 PDF 에 날짜 · 시각 · 장소 · 대상이 있으면 둘째가 짧아도 읽기 전에 묻지 않는다', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await put(page, [pdf('안내.pdf', pdfWithText([pdfPage(['[가짜] 겨울 책 읽기 행사 안내', '일시: 2027년 3월 6일 오후 2시', '장소: 가짜 강의실 3층', '대상: 초등 학부모'])])), pdf('붙임.pdf', pdfWithText([pdfPage(['[가짜] 붙임 안내입니다', '셔틀은 후문 앞에 섭니다.'])]))]);
    assert.equal(await page.locator('[data-mf-chosen]').count(), 2);
    await press(page, '[data-mf-read]');
    await page.locator('[data-mf-before], [data-mf-stage="kind"]').first().waitFor({ timeout: 40_000 });
    assert.equal(await page.locator('[data-mf-before]').count(), 0, '첫 PDF 에 적힌 것을 다시 물음');
    assert.equal(calls(log).length, 1);
  });

  await scenario('표1225 ④ 360px 스캔한 둘째 PDF 는 넣지 않고 까닭과 할 일을 말한다', async () => {
    const page = await newPage(360);
    await open(page, { from: 'notice' });
    await put(page, [TEXT, SCAN]);
    assert.match(await page.locator('[data-mf-file-error]').innerText(), /글자가 없는 PDF.*캡처해 \[사진\/캡처\]로/);
    assert.equal(await page.locator('[data-mf-chosen]').count(), 1);
  });

  await scenario('표1225 ⑤ 360px 설명회 × 글자 있는 PDF: AI 가 돌려주지 않는 신청 마감도 PDF 글자에서 칸으로', async () => {
    const page = await newPage(360);
    const real = extractFn(true);
    const fn = async (body) => {
      const out = await real(body);
      if (out?.extracted?.facts) out.extracted.facts.event = { ...out.extracted.facts.event, date: { value: '2099-03-06', quote: '2099년 3월 6일', status: 'ok', guess: [], problem: null } };
      return out;
    };
    await open(page, { from: 'events', fn });
    await put(page, [pdf('안내.pdf', pdfWithText([pdfPage(['[가짜] 예비 중1 설명회 안내', '일시: 2099년 3월 6일 오후 2시', '장소: 가짜 강의실 3층', '대상: 초6 학부모', '신청 마감: 2099년 3월 4일'])]))]);
    await press(page, '[data-mf-read]');
    await page.locator('[data-mf-stage="kind"]').waitFor({ timeout: 40_000 });
    await page.locator('[data-mf-other] summary').click();
    await page.locator('[data-mf-kind="event_notice"]').click();
    await page.locator('[data-mf-stage="check"]').waitFor();
    for (let i = 0; i < 30 && (await page.locator('[data-mf-ok]').count()); i++) await page.locator('[data-mf-ok]').first().click();
    await page.locator('[data-mf-next]').click();
    await info(page).waitFor();
    assert.equal(await page.locator('[data-field="ev_apply"]').inputValue(), '2099-03-04', 'PDF 에 적힌 신청 마감이 칸에 없음');
  });

  await scenario('표1225 ⑤ 360px 한글 + PDF 를 읽은 뒤 센터 이모저모로: PDF 내용도 [AI 에게 전할 말]에', async () => {
    const page = await newPage(360);
    await open(page);
    await put(page, [{ name: '글.hwpx', mimeType: 'application/octet-stream', buffer: Buffer.from(hwpxWithPics(['[가짜] 3월 2일 교실 꾸미기', '눈 모양 종이를 오려 붙였습니다. 초5 아이들이 함께했습니다.'], [])) }, TEXT]);
    await press(page, '[data-mf-read]');
    await page.locator('[data-mf-before], [data-mf-stage="kind"]').first().waitFor({ timeout: 40_000 });
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
    await page.locator('[data-mf-stage="kind"]').waitFor({ timeout: 40_000 });
    await page.locator('[data-mf-other] summary').click();
    await page.locator('[data-mf-pass-look="center_misc"]').click();
    await info(page).waitFor();
    const memo = await memoOf(page);
    assert.match(memo, /종이를 오려 붙였습니다/);
    assert.match(memo, /얼음이 녹는 모습을/, '함께 넣은 PDF 내용이 빠짐');
  });
}
