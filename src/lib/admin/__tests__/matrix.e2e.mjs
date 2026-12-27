/**
 * 글 종류 × 올리는 자료 표(2026-12-25)에서 메운 칸 — 가짜 응답, 실제 DB · AI 없음(도구는 mock.mjs). 자료는 모두 지어낸 것.
 *
 *   ① 사진 글 3종 × 글자 있는 PDF: 종류를 먼저 골라도 PDF 글자가 [AI 에게 전할 말]로(이 기기에서 뽑음 — AI 안 부름)
 *   ② 사진 글 × 스캔 PDF: 말없이 비우지 않고 [AI 로 PDF 읽고 넘기기] → PDF 만 보내고(사진은 안 보냄) 그 글 만들기로
 *   ③ AI 꺼짐 × 글자 있는 PDF: 본문 · 반 칸까지 · 스캔 · 암호 PDF 는 까닭과 할 일
 *   ④ 둘째 PDF 는 글자로 함께 읽고(AI 부르기 한 번), 글자가 없으면 까닭
 *   ⑤ 한글 + PDF 를 함께 읽은 뒤 넘기면 PDF 내용도 [AI 에게 전할 말]에
 *   재작업391: 다 읽지 못한 PDF 를 다 읽었다고 하지 않기 · AI 에 보내는 것과 말이 같기 · 그림이 든 PDF 쪽은 사람이 보고 고른 것만 보내기(얼굴은 FACE_MARK 색 가짜 그림)
 *
 * editor.e2e.mjs 가 묶음 'matrix' 로 부른다. 캡처: reports/matrix/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, ROOT, checkScreen, mock } from './mock.mjs';
import { photo } from './fixtures.mjs';
import { fakeFaces, fakePhotos, markedPerson, waitMask } from './photo-mask.e2e.mjs';
import { extractFn } from './ai-off.e2e.mjs';
import { docxWithPics, hwpWithPics, hwpxWithPics, pdfPage, pdfWithPics, pdfWithText } from './doc-image-fixtures.ts';
import { confirmPdf, waitPick } from './pdf-pick-steps.mjs';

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
    await page.waitForFunction(() => document.querySelector('[data-mf-level="new"], [data-mf-level="old"]') || document.querySelector('[data-ai-off]'));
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
    await confirmPdf(page, { sent: () => calls(log).length });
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
  // ── PR 391 재작업: 다 읽지 못한 PDF · 보내는 것과 말 · 얼굴이 든 PDF ─────────────
  const person = { bytes: new Uint8Array((await markedPerson(595, 842)).buffer), width: 595, height: 842 };
  const FULL = pdfPage([...LINES, '[가짜] 관찰한 것을 표로 적고 까닭을 이야기했습니다. 다음 시간에는 소금물로 같은 실험을 해 봅니다.', '준비물은 앞치마와 필기구입니다. 가짜 실험실 2층에서 만납니다. 끝나는 시각은 같습니다.']);
  /** 1쪽 글 · 2쪽 사람 사진(가짜) · 3쪽 스캔 */
  const MIXED = pdf('섞임.pdf', pdfWithText([FULL, [], []], { pics: [null, person, jpg] }));
  const sentPdf = (log) => Buffer.from(calls(log).at(-1).body.files.find((f) => f.mime === 'application/pdf').data, 'base64');
  const noFace = (bytes, pages) => {
    assert.ok(!bytes.includes(Buffer.from(person.bytes)), '얼굴이 있는 쪽의 사진이 보낸 PDF 에 들어 있음');
    assert.match(bytes.toString('latin1'), new RegExp(`/Count ${pages} `));
  };
  const noteOf = (page) => page.locator('[data-write-handoff-note]').innerText();
  const LEFT = /PDF 의 2쪽은 사람 얼굴이 있어 보내지 않았습니다/;
  const toKind = async (page) => {
    await press(page, '[data-mf-read]');
    await page.locator('[data-mf-before], [data-mf-stage="kind"], [data-pdf-pick], [data-pdf-face-ask], [data-mf-file-error], [data-mf-error]:not([hidden])').first().waitFor({ timeout: 60_000 });
    if (await page.locator('[data-mf-before]').count()) await page.locator('[data-mf-before-skip]').click();
  };

  await scenario('재작업391 (가) 360px 센터 이모저모 × 일부 쪽이 스캔인 PDF: 관문 · 넘겨받은 화면이 읽은 쪽과 못 읽은 쪽 · 까닭을 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { kind: 'center_misc' });
    await put(page, [pdf('일부.pdf', pdfWithText([FULL, [], []], { pics: [null, jpg, jpg] }))]);
    const gate = await page.locator('[data-mf-gate]').innerText();
    assert.match(gate, /일부\.pdf: PDF 3쪽 가운데 1쪽의 글자만 뽑아 넘깁니다\. 2~3쪽은 글자가 없는 그림 쪽\(스캔 등\)이라 읽지 못했습니다/, gate);
    assert.equal(await page.locator('[data-mf-gate-ai]').count(), 1, '못 읽은 쪽을 AI 로 읽는 길이 없음');
    await checkScreen(page, '관문 일부 스캔', 360);
    await shot(page, 'gate-part-360.png');
    await press(page, '[data-mf-gate-go]');
    const note = await noteOf(page);
    assert.match(note, /일부\.pdf: 2~3쪽은 글자가 없는 그림 쪽\(스캔 등\)이라 읽지 못했습니다/, note);
    await shot(page, 'note-part-360.png');
    assert.equal(calls(log).length, 0);
  });

  await scenario('재작업391 (가) 1280px 학습노트 × 70쪽 PDF: 61쪽 뒤를 보지 않았다고 관문 · 넘겨받은 화면이 말한다', async () => {
    const page = await newPage(1280);
    await open(page, { kind: 'study_note' });
    await put(page, [pdf('긴글.pdf', pdfWithText(Array.from({ length: 70 }, (_, i) => pdfPage([`[가짜] ${i + 1}번째 노트입니다`]))))]);
    assert.match(await page.locator('[data-mf-gate]').innerText(), /PDF 70쪽 가운데 1~60쪽의 글자만 뽑아 넘깁니다\. 61~70쪽은 한 번에 60쪽까지만 읽어 보지 않았습니다/);
    await checkScreen(page, '관문 70쪽', 1280);
    await press(page, '[data-mf-gate-go]');
    assert.match(await noteOf(page), /61~70쪽은 한 번에 60쪽까지만 읽어 보지 않았습니다/);
  });

  await scenario('재작업391 (가) 360px AI 꺼짐 × 일부 쪽이 스캔인 PDF: 자료 줄 · [직접 쓰기] 뒤 안내가 못 읽은 쪽을 말한다', async () => {
    const page = await newPage(360);
    await open(page, { on: false, kind: 'general_notice', from: 'notice' });
    await put(page, [pdf('일부.pdf', pdfWithText([FULL, []], { pics: [null, jpg] }))]);
    assert.match(await page.locator('[data-mf-off-line="pdf"]').first().innerText(), /PDF 2쪽 가운데 1쪽의 글자 \d+자를 뽑았습니다\. 2쪽은 글자가 없는 그림 쪽/);
    await press(page, '[data-mf-direct]');
    assert.match(await noteOf(page), /일부\.pdf: 2쪽은 글자가 없는 그림 쪽\(스캔 등\)이라 읽지 못했습니다/);
  });

  await scenario('재작업391 (나) 360px 수업 살펴보기 × 스캔 PDF + 한글 + 메모 + 사진: 단추 옆 글이 보내는 것과 같고, 넘긴 글이 AI 정리 글임을 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { kind: 'class_look' });
    await page.locator('[data-mf-memo]').fill('[가짜] 메모에 적은 준비물 안내입니다.');
    await put(page, [SCAN, { name: '글.hwpx', mimeType: 'application/octet-stream', buffer: Buffer.from(hwpxWithPics(['[가짜] 교실 꾸미기', '눈 모양 종이를 오려 붙였습니다.'], [])) }, { name: '수업.jpg', mimeType: 'image/jpeg', buffer: await photo() }]);
    const line = await page.locator('[data-mf-gate-send]').innerText({ timeout: 3000 }).catch(() => '');
    assert.match(line, /PDF 와 함께 넣은 문서 글 · 메모도 AI 에 보내고.*따로 넣은 사진은 보내지 않습니다.*그림이 든 PDF 쪽은 보내기 전에 보여 드리고, 넣기로 고른 쪽만 보냅니다/, `단추 옆 글: "${line}"`);
    assert.match(await page.locator('[data-mf-chosen="image"] [data-mf-chosen-send]').innerText(), /AI 에 보내지 않고 사진 후보로만/, '사진 줄은 보낸다고 말함');
    await checkScreen(page, '관문 함께 보냄', 360);
    await shot(page, 'gate-send-360.png');
    await press(page, '[data-mf-gate-ai]');
    await confirmPdf(page, { sent: () => calls(log).length });
    await info(page).waitFor({ timeout: 40_000 });
    const { files, text } = calls(log).at(-1).body;
    assert.deepEqual(files.map((f) => f.mime), ['application/pdf']);
    assert.ok(text.includes('메모에 적은 준비물') && text.includes('종이를 오려 붙였습니다'), '말한 것을 보내지 않음');
    assert.match(await noteOf(page), /AI 가 자료를 읽고 정리한 글.*자료의 글자.*적힌 그대로가 아니니/);
    const memo = await memoOf(page);
    assert.ok(memo.includes('가짜 응답') && memo.includes('종이를 오려 붙였습니다'), memo);
  });

  const sentN = (log) => () => calls(log).length;
  const stageKind = (page) => page.locator('[data-mf-stage="kind"]').waitFor({ timeout: 60_000 });
  /** 얼굴 찾기가 찾지 못하는 사진(가짜 — 작은 얼굴 · 옆얼굴 · 마스크처럼 상자 0개) */
  const missed = { bytes: new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: '#88aa66' } }).jpeg().toBuffer()), width: 800, height: 600 };
  const hasMissed = (bytes) => bytes.includes(Buffer.from(missed.bytes));
  const SMALL = [60, 500, 112, 84];
  /** 1쪽 글 · 2쪽 작은 사진(찾기가 놓침) · 3쪽 글 */
  const TINY = pdf('작은사진.pdf', pdfWithText([FULL, FULL, FULL], { pics: [null, { ...missed, at: SMALL }, null] }));

  await scenario('재작업391 (다-2) 360px 수업 살펴보기 × 얼굴이 든 PDF: 얼굴 쪽은 처음부터 뺌 · 다시 넣을 수 없음, 고른 쪽만 보내고 뺀 쪽을 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { kind: 'class_look' });
    await put(page, [MIXED]);
    await press(page, '[data-mf-gate-ai]');
    const box = await waitPick(page, sentN(log));
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'pdf-face-h', '고르는 화면으로 초점이 가지 않음');
    assert.match(await box.locator('[data-pdf-page="2"]').innerText(), /뺌[\s\S]*사람 얼굴을 찾아 뺐습니다\. 다시 넣을 수 없습니다/);
    assert.equal(await box.locator('[data-pdf-page="2"] [data-pdf-choose]').count(), 0, '얼굴이 찾아진 쪽을 다시 넣을 수 있음');
    assert.match(await box.locator('[data-pdf-pick-plain]').innerText(), /1쪽은 글자만 있어 그대로 보냅니다/);
    await checkScreen(page, '쪽 고르기 얼굴', 360);
    await shot(page, 'pick-face-360.png');
    await confirmPdf(page, { sent: sentN(log) });
    await info(page).waitFor({ timeout: 60_000 });
    noFace(sentPdf(log), 2);
    assert.match(await noteOf(page), LEFT);
    await shot(page, 'face-left-360.png');
  });

  for (const [width, path_] of [[360, 'gate'], [1280, 'read'], [360, 'write'], [1280, 'write']]) {
    const NAME = { gate: '[AI 로 PDF 읽고 넘기기]', read: '[자료 읽기]', write: '글 만들기 [문서 올리기(PDF)]' }[path_];
    await scenario(`재작업391 (다-1) ${width}px ${NAME} × 얼굴 찾기가 놓친 작은 사진: 고르기 전에는 0쪽, 빼기로 고른 쪽은 실리지 않는다`, async () => {
      const page = await newPage(width);
      const log = await open(page, path_ === 'gate' ? { kind: 'class_look' } : { from: 'notice' });
      const file = path_ === 'gate' ? pdf('작은사진.pdf', pdfWithText([FULL, [], []], { pics: [null, { ...missed, at: SMALL }, jpg] })) : TINY;
      if (path_ === 'write') {
        await page.goto(`${base}/admin/write/?template=class_look`);
        await page.locator('[data-doc-read-input]').setInputFiles(file);
      } else {
        await put(page, [file]);
        if (path_ === 'gate') await press(page, '[data-mf-gate-ai]');
        else await toKind(page);
      }
      const box = await waitPick(page, sentN(log));
      // 고르지 않고 눌러도 · 여러 번 눌러도 나가지 않는다
      await box.locator('[data-pdf-pick-send]').dblclick();
      await page.waitForTimeout(400);
      assert.equal(calls(log).length, 0, '고르지 않았는데 보냄');
      assert.match(await box.locator('[data-pdf-pick-say]').innerText(), /아직 고르지 않은 쪽이 있습니다/);
      // 크게 보기: 쪽 그림과 그 쪽에 든 작은 사진을 크게
      await box.locator('[data-pdf-see="2"]').click();
      const big = page.locator('[data-pdf-big="2"]');
      assert.equal(await big.locator('img').count(), 2, '작게 놓인 사진을 크게 보여 주지 않음');
      await page.waitForFunction(() => [...document.querySelectorAll('[data-pdf-big] img')].every((i) => i.complete && i.naturalWidth > 700));
      await shot(page, `pick-big-${path_}-${width}.png`);
      await big.locator('[data-pdf-big-close]').click();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-pdf-see')), '2');
      await checkScreen(page, `쪽 고르기 ${path_}`, width);
      await shot(page, `pick-${path_}-${width}.png`);
      await confirmPdf(page, { drop: [2], sent: sentN(log) });
      const done = path_ === 'write' ? page.locator('[data-text-pics-done="doc"]') : path_ === 'gate' ? page.locator('[data-write-handoff-note]') : page.locator('[data-mf-pdf-left]');
      await done.waitFor({ timeout: 60_000 });
      const bytes = sentPdf(log);
      assert.ok(!hasMissed(bytes), '빼기로 고른 쪽의 사진을 보냄');
      assert.match(bytes.toString('latin1'), /\/Count 2 /);
      assert.equal(calls(log).length, 1);
      assert.match(await done.innerText(), /PDF 의 2쪽은 빼기로 골라 보내지 않았습니다/);
    });
  }

  await scenario('재작업391 (다-1) 360px 확인을 건너뛰는 길: [자료 읽기] 다시 누름 · 둘째 PDF 로 바꿈 · 실패 뒤 다시 시도 · 단추 연타', async () => {
    const page = await newPage(360);
    let fail = true;
    const real = extractFn(true);
    const fn = (body) => (fail && 'source' in body ? { http: 500, body: { error: 'server' } } : real(body));
    const log = await open(page, { from: 'notice', fn });
    await put(page, [TINY]);
    await toKind(page);
    assert.equal(calls(log).length, 0, '확인을 받지 않고 보냄');
    let box = await waitPick(page, sentN(log));
    await box.locator('[data-pdf-page="2"] [data-pdf-choose="keep"]').click();
    // 고르는 화면을 둔 채 [자료 읽기]를 다시 눌러도 다시 묻는다(고른 표시는 남는다)
    await page.locator('[data-mf-read]').click();
    box = await waitPick(page, sentN(log));
    assert.equal(await box.locator('[data-pdf-page="2"] [data-pdf-choose="keep"]').getAttribute('aria-pressed'), 'true', '고른 것이 사라짐');
    // 둘째 PDF 로 바꾸면 처음부터
    await page.locator('[data-mf-item="0"] [data-mf-drop]').click();
    assert.equal(await page.locator('[data-pdf-pick]').count(), 0, '뺀 PDF 의 고르는 화면이 남음');
    await put(page, [pdf('둘째.pdf', pdfWithText([FULL, FULL, FULL], { pics: [{ ...missed, at: SMALL }, null, null] }))]);
    await toKind(page);
    box = await waitPick(page, sentN(log));
    assert.equal(await box.locator('[data-pdf-choose][aria-pressed="true"]').count(), 0, '앞 PDF 의 고름이 둘째 PDF 에 남음');
    // 연타해도 한 번만
    await box.locator('[data-pdf-page="1"] [data-pdf-choose="keep"]').click();
    await box.locator('[data-pdf-pick-send]').dblclick();
    await page.locator('[data-mf-error]:not([hidden])').first().waitFor({ timeout: 60_000 });
    assert.equal(calls(log).length, 1, '두 번 보냄');
    // 실패 뒤 다시 시도: 고른 표시가 남은 화면에서 다시 확인해야 나간다
    fail = false;
    await page.locator('[data-mf-read]').click();
    box = await waitPick(page, () => calls(log).length - 1);
    await box.locator('[data-pdf-pick-send]').click();
    await stageKind(page);
    assert.equal(calls(log).length, 2);
  });

  await scenario('재작업391 (다-3) 360px 그림이 든 쪽이 많은 PDF(45쪽): 12쪽씩 나눠 보이고 40쪽 뒤는 보내지 않는다고 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await put(page, [pdf('많음.pdf', pdfWithText(Array.from({ length: 45 }, () => []), { pics: Array.from({ length: 45 }, () => jpg) }))]);
    await toKind(page);
    const box = await waitPick(page, sentN(log));
    assert.equal(await box.locator('[data-pdf-page]').count(), 12);
    assert.match(await box.locator('[data-pdf-pick-many]').innerText(), /한 번에 40쪽까지 봅니다\. 뒤의 41~45쪽은 보내지 않습니다/);
    // 첫 묶음만 고르고 누르면 고르지 않은 쪽으로 데려간다
    await box.locator('[data-pdf-all="keep"]').click();
    await box.locator('[data-pdf-pick-send]').click();
    assert.match(await box.locator('[data-pdf-pick-say]').innerText(), /13~40쪽/);
    assert.match(await box.locator('[data-pdf-batch-now]').innerText(), /40쪽 가운데 13~24번째/);
    assert.equal(calls(log).length, 0);
    await checkScreen(page, '쪽 고르기 많음', 360);
    await shot(page, 'pick-many-360.png');
    await confirmPdf(page, { drop: [3], sent: sentN(log) });
    await stageKind(page);
    // 앞 묶음으로 돌아가지 않으므로 3쪽은 첫 묶음에서 넣기로 고른 그대로다
    assert.match(sentPdf(log).toString('latin1'), /\/Count 40 /);
    assert.match(await page.locator('[data-mf-pdf-left]').innerText(), /41~45쪽은 그림이 든 쪽을 한 번에 40쪽까지만 보므로 보내지 않았습니다/);
  });

  await scenario('재작업391 (다-3) 360px 글자만 있는 PDF 는 묻지 않고 보낸다 · 모두 빼면 보내지 않는다', async () => {
    const page = await newPage(360);
    const log = await open(page);
    await page.goto(`${base}/admin/write/?template=class_look`);
    await page.locator('[data-doc-read-input]').setInputFiles(TEXT);
    await page.locator('[data-text-pics-done="doc"]').waitFor({ timeout: 60_000 });
    assert.ok(sentPdf(log).equals(TEXT.buffer));
    await page.locator('[data-doc-read-input]').setInputFiles(SCAN);
    const box = await waitPick(page, () => calls(log).length - 1);
    await box.locator('[data-pdf-all="drop"]').click();
    await box.locator('[data-pdf-pick-send]').click();
    assert.match(await box.locator('[data-pdf-pick-say]').innerText(), /모두 빼면 보낼 쪽이 없습니다/);
    assert.equal(calls(log).length, 1);
  });

  await scenario('재작업391 (다) 360px 모든 쪽에 얼굴이 있는 PDF: 보내지 않고 까닭을 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await put(page, [pdf('사진뿐.pdf', pdfWithText([[], []], { pics: [person, { ...person, at: SMALL }] }))]);
    await press(page, '[data-mf-read]');
    await page.locator('[data-mf-file-error], [data-mf-error]:not([hidden]), [data-mf-stage="kind"], [data-pdf-pick]').first().waitFor({ timeout: 60_000 });
    assert.equal(calls(log).length, 0, '얼굴 사진뿐인 PDF 를 보냄');
    // 둘째 쪽 얼굴은 작게 놓여 쪽 전체를 그려서는 찾지 못한다 — 그 자리만 크게 그려 찾는다
    assert.match(await page.locator('[data-mf-file-error]').innerText({ timeout: 3000 }).catch(() => ''), /모든 쪽에 사람 얼굴이 있어 보내지 않았습니다/);
  });

  await scenario('재작업391 (다) 360px 얼굴 찾기를 쓸 수 없는 기기: 그렇다고 말하고 쪽을 고르게 한다 → 모두 넣으면 파일 그대로', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await page.route('**/admin/vendor/mediapipe/*/vision_bundle.mjs', (r) => r.abort());
    const file = pdf('스캔둘.pdf', pdfWithText([FULL, []], { pics: [null, jpg] }));
    await put(page, [file]);
    await toKind(page);
    const box = await waitPick(page, sentN(log));
    assert.match(await box.locator('[data-pdf-pick-notool]').innerText(), /얼굴 찾기를 쓸 수 없어 .* 직접 봐 주세요/);
    await checkScreen(page, '쪽 고르기 도구 없음', 360);
    await confirmPdf(page, { sent: sentN(log) });
    await stageKind(page);
    assert.ok(sentPdf(log).equals(file.buffer), '모두 넣기로 골랐는데 다른 파일을 보냄');
    assert.equal(await page.locator('[data-mf-pdf-left]').count(), 0);
  });

  await scenario('재작업391 (다) 360px 이 기기에서 열지 못하는 PDF: 볼 수 없으니 보내지 않고 할 일을 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await put(page, [{ name: '깨짐.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 32)]) }]);
    await toKind(page);
    await page.locator('[data-pdf-face-ask], [data-pdf-pick], [data-mf-file-error], [data-mf-stage="kind"]').first().waitFor({ timeout: 60_000 });
    assert.equal(calls(log).length, 0, '보지 못한 PDF 를 보냄');
    assert.match(await page.locator('[data-mf-file-error]').innerText({ timeout: 3000 }).catch(() => ''), /이 기기에서 열지 못해 .* 보내지 않았습니다\..*그림\(JPG\)으로/);
  });

  await scenario('재작업391 (나) 360px PDF 를 올린 뒤 메모 · 한글 문서를 더하고 빼면 단추 옆 글도 그때마다 보내는 것과 같다', async () => {
    const page = await newPage(360);
    const log = await open(page, { kind: 'center_misc' });
    const line = () => page.locator('[data-mf-gate-send]').innerText({ timeout: 3000 });
    /** 안내 글이 보낸다고 말한 것 */
    const said = (t) => ({ memo: /와 함께 넣은 [^.]*메모/.test(t), docs: /와 함께 넣은 [^.]*문서 글/.test(t) });
    await put(page, [SCAN]);
    assert.deepEqual(said(await line()), { memo: false, docs: false });
    await page.locator('[data-mf-memo]').fill('[가짜] 나중에 적은 메모입니다.');
    assert.deepEqual(said(await line()), { memo: true, docs: false }, '메모를 적었는데 안내에 없음');
    await page.locator('[data-mf-memo]').fill('');
    assert.deepEqual(said(await line()), { memo: false, docs: false }, '메모를 지웠는데 보낸다고 함');
    await page.locator('[data-mf-memo]').fill('[가짜] 다시 적은 메모입니다.');
    await put(page, [{ name: '글.hwpx', mimeType: 'application/octet-stream', buffer: Buffer.from(hwpxWithPics(['[가짜] 교실 꾸미기', '눈 모양 종이를 오려 붙였습니다.'], [])) }], 2);
    assert.deepEqual(said(await line()), { memo: true, docs: true });
    await shot(page, 'gate-memo-after-360.png');
    // 보내기 직전 글과 요청 본문을 견준다(문서를 넣은 채 · 뺀 뒤)
    const compare = async (n) => {
      const before = said(await line());
      await press(page, '[data-mf-gate-ai]');
      await confirmPdf(page, { sent: () => calls(log).length - n });
      await info(page).waitFor({ timeout: 40_000 });
      const text = calls(log).at(-1).body.text ?? '';
      assert.deepEqual(before, { memo: text.includes('다시 적은 메모'), docs: text.includes('종이를 오려 붙였습니다') }, `안내와 보낸 것이 다름: ${text}`);
      return before;
    };
    await page.locator('[data-mf-item="1"] [data-mf-drop]').click();
    assert.deepEqual(await compare(0), { memo: true, docs: false });
  });

  // 실제 얼굴 찾기 도구 + 저장소 밖 가상 인물 그림(photo-mask.e2e.mjs scene — 없는 기기 · CI 는 건너뜀)
  const { eight, side, four } = await fakePhotos();
  if (eight.real) {
    await scenario('재작업391 (다-4) 360px 실제 얼굴 찾기 도구 × 정면 8명 · 4명 · 옆얼굴을 폭 4cm 로 넣은 PDF: 고르기 전에 0쪽 · 찾은 쪽은 잠김 · 뺀 쪽은 실리지 않는다', async () => {
      const small = async (f) => ({ bytes: new Uint8Array(await sharp(f.buffer).resize(1600, 1200, { fit: 'cover' }).jpeg().toBuffer()), width: 1600, height: 1200, at: SMALL });
      const faces = await Promise.all([eight, side, four].map(small));
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_limits: limits(true) }, functions: { 'ai-extract': extractFn(true) } });
      await page.goto(`${base}/admin/write/?template=class_look`);
      await page.locator('[data-doc-read-input]').setInputFiles(pdf('가상.pdf', pdfWithText([FULL, FULL, FULL, FULL], { pics: [null, ...faces] })));
      const box = await waitPick(page, sentN(log));
      await shot(page, 'pick-real-360.png');
      assert.equal(await box.locator('[data-pdf-page="2"]').getAttribute('data-locked'), 'face', '작게 넣은 정면 8명을 찾지 못함');
      await confirmPdf(page, { drop: [2, 3, 4], sent: sentN(log) });
      await page.locator('[data-text-pics-done="doc"]').waitFor({ timeout: 60_000 });
      const bytes = sentPdf(log);
      for (const f of faces) assert.ok(!bytes.includes(Buffer.from(f.bytes)), '뺀 쪽의 사진을 보냄');
      assert.match(bytes.toString('latin1'), /\/Count 1 /);
    });
  }

  await scenario('재작업391 (다) 360px [문서 올리기(PDF)] · 얼굴 찾기를 쓸 수 없는 기기: 고른 뒤에만 보내고, 사진 후보는 한 번만', async () => {
    const page = await newPage(360);
    const log = await open(page);
    await page.route('**/admin/vendor/mediapipe/*/vision_bundle.mjs', (r) => r.abort());
    await page.goto(`${base}/admin/write/?template=class_look`);
    await page.locator('[data-doc-read-input]').setInputFiles(SCAN);
    await confirmPdf(page, { sent: sentN(log) });
    await page.locator('[data-text-pics-done="doc"]').waitFor({ timeout: 60_000 });
    assert.ok(sentPdf(log).equals(SCAN.buffer));
    assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1');
  });

  // ── PR 391 세 번째 채점: AI 로 나가는 문 하나(../ai-gate.ts) — 확인하지 않은 그림은 어디서 왔든 0장 ─────────────
  /** 지금까지 보낸 모든 요청에 든 그림 수(PDF 빼고) · 한 요청의 그림 */
  const picsOf = (c) => [...(c?.body.files ?? []), ...(c?.body.file ? [c.body.file] : [])].filter((f) => f.mime !== 'application/pdf');
  const sentPics = (log) => calls(log).flatMap(picsOf).length;
  /** 스캔한 종이 그림(가짜) — 글자가 있을 만한 크기, 얼굴 찾기는 아무것도 찾지 못함(잡음은 스캔한 종이처럼 파일이 커지게) */
  const paper = async (rows = 3) => (await sharp({ create: { width: 1240, height: 1754, channels: 3, background: '#f7f5ef', noise: { type: 'gaussian', mean: 235, sigma: 12 } } }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1754"><g fill="#333">${Array.from({ length: rows }, (_, i) => `<rect x="100" y="${150 + i * 70}" width="${900 - i * 40}" height="24"/>`).join('')}</g></svg>`) }]).jpeg().toBuffer());
  const paperPic = { bytes: new Uint8Array(await paper()), width: 1240, height: 1754 };
  /** 고르는 화면 · 끝난 화면 · 오류 가운데 먼저 뜨는 것까지 */
  const settled = async (page) => {
    const end = '[data-pdf-pick], [data-mf-stage="kind"], [data-write-handoff-note], [data-text-pics-done], [data-text-pics-error], [data-mf-file-error], [data-mf-error]:not([hidden]):not(:empty)';
    await page.locator(`[data-mf-before], ${end}`).first().waitFor({ timeout: 60_000 });
    if (!(await page.locator('[data-mf-before]').count())) return;
    await page.locator('[data-mf-before-skip]').click();
    await page.locator(end).first().waitFor({ timeout: 60_000 });
  };

  for (const [width, gate] of [[360, false], [1280, false], [360, true]]) {
    await scenario(`재작업391 (문) ${width}px 둘째 PDF 의 스캔 쪽 그림: ${gate ? '[AI 로 PDF 읽고 넘기기]' : '[자료 읽기]'} 로 보낸 요청에 그림 0장(글자만) · 못 읽은 쪽을 말한다`, async () => {
      const page = await newPage(width);
      const log = await open(page, gate ? { kind: 'class_look' } : { from: 'notice' });
      const first = gate ? SCAN : TEXT;
      await put(page, [first, pdf('둘째.pdf', pdfWithText([FULL, []], { pics: [null, paperPic] }))]);
      assert.equal(await page.locator('[data-mf-chosen]').count(), 2);
      await press(page, gate ? '[data-mf-gate-ai]' : '[data-mf-read]');
      await settled(page);
      assert.equal(sentPics(log), 0, '보여 주지 않은 둘째 PDF 의 그림을 보냄');
      // 첫 PDF 는 쪽을 고르고 보낸다
      if (await page.locator('[data-pdf-pick]').count()) {
        assert.equal(calls(log).length, 0);
        await confirmPdf(page);
      }
      await page.locator(gate ? '[data-write-handoff-note]' : '[data-mf-stage="kind"]').waitFor({ timeout: 60_000 });
      assert.deepEqual(calls(log).map((c) => (c.body.files ?? []).map((f) => f.mime)), [['application/pdf']]);
      assert.match(calls(log)[0].body.text, /소금물로 같은 실험/, '둘째 PDF 의 글자가 빠짐');
      assert.match(await page.locator('main').innerText(), /둘째\.pdf[\s\S]*2쪽/, '둘째 PDF 의 못 읽은 쪽을 말하지 않음');
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`고침1226 ① ${width}px 사진 글에서 PDF 쪽을 고르는 동안 진한 단추는 [확인하고 보내기] 하나 · 실패하면 다시 [글 만들기에서 … 쓰기]`, async () => {
      const page = await newPage(width);
      const log = await open(page, { kind: 'class_look', fn: (b) => ('source' in b ? { http: 500, body: { error: 'server' } } : extractFn(true)(b)) });
      await put(page, [SCAN]);
      const strong = () => page.locator('main .adm-btn--primary:visible').allInnerTexts();
      const go = (await strong())[0];
      assert.match(go, /글 만들기에서/);
      await press(page, '[data-mf-gate-ai]');
      await waitPick(page);
      const during = await strong();
      if (process.env.FIX_SHOTS) await page.screenshot({ path: `${process.env.FIX_SHOTS}/pick-${width}.png` });
      assert.deepEqual(during, ['확인하고 보내기'], '고르는 동안 진한 단추가 둘');
      await confirmPdf(page);
      await page.locator('[data-mf-error]:not([hidden]):not(:empty)').waitFor({ timeout: 60_000 });
      assert.equal(calls(log).length, 1);
      assert.deepEqual(await strong(), [go], '실패한 뒤 진한 단추');
    });

    await scenario(`고침1226 ② ${width}px PDF 둘 중 첫째를 빼면 남은 PDF 의 그림 든 쪽도 고르기에 나오고, 고르기 전에는 보내지 않는다`, async () => {
      const page = await newPage(width);
      const log = await open(page, { from: 'notice' });
      await put(page, [TEXT, pdf('둘째.pdf', pdfWithText([FULL, []], { pics: [null, paperPic] }))]);
      assert.equal(await page.locator('[data-mf-chosen="txt"]').count(), 1);
      await page.locator('[data-mf-item="0"] [data-mf-drop]').click();
      assert.equal(await page.locator('[data-mf-chosen]').count(), 1);
      if (process.env.FIX_SHOTS) await page.locator('[data-mf-item="0"]').screenshot({ path: `${process.env.FIX_SHOTS}/second-pdf-${width}.png` });
      assert.doesNotMatch(await page.locator('[data-mf-item="0"]').innerText(), /글자만 보냅니다|그림 속 글자는 읽지 않습니다/, '아직 글자만 보낸다고 말함');
      await press(page, '[data-mf-read]');
      await settled(page);
      assert.equal(calls(log).length, 0, '고르기 전에 보냄');
      const box = page.locator('[data-pdf-pick]');
      assert.equal(await box.count(), 1, '남은 PDF 의 그림을 고르게 하지 않음');
      assert.equal(await box.locator('[data-pdf-page]').count(), 1);
      await confirmPdf(page);
      await stageKind(page);
      assert.deepEqual(calls(log).map((c) => (c.body.files ?? []).map((f) => f.mime)), [['application/pdf']], '남은 PDF 를 파일로 보내지 않음');
    });
  }
  await scenario('고침1226 ② 360px 이름 열을 뺀 PDF 는 첫째를 빼도 글자만 보내고(뺀 열이 파일로 나가지 않게) 까닭을 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await put(page, [TEXT, pdf('명단.pdf', pdfWithText([pdfPage(['[가짜] 겨울 캠프 준비물 안내', ['이름', '연락처', '준비물'], ['가짜하', '010-0000-0000', '물통'], ['가짜나', '010-0000-0001', '모자']])]))]);
    assert.equal(await page.locator('[data-mf-people-ok]').count(), 1, '시험 전제: 이름 열을 고르게 함');
    await page.locator('[data-mf-people-ok]').click();
    await page.locator('[data-mf-item="0"] [data-mf-drop]').click();
    assert.equal(await page.locator('[data-mf-chosen="txt"]').count(), 1, '이름 열이 든 PDF 를 파일째 보내게 됨');
    assert.match(await page.locator('[data-mf-item="0"]').innerText(), /열이 있는 PDF 라 글자만 보냅니다/);
    await press(page, '[data-mf-read]');
    await settled(page);
    await stageKind(page);
    const sent = JSON.stringify(calls(log).map((c) => c.body));
    assert.doesNotMatch(sent, /가짜하|010-0000|application\/pdf/, '뺀 열이나 PDF 파일이 나감');
  });

  // PR 412 채점: 첫째를 빼면 새 안내가 못 읽은 쪽 안내를 지웠고, AI 가 꺼진 화면에서도 "보냅니다"라고 했다
  for (const width of [360, 1280]) {
    for (const on of [true, false]) {
      await scenario(`고침1228 ${width}px AI ${on ? '켜짐' : '꺼짐'} · 이름 열과 스캔한 쪽이 든 둘째 PDF: 첫째를 빼도 못 읽은 쪽을 말하고, ${on ? '글자만 보낸다' : '보낸다고 하지 않는다'}`, async () => {
        const page = await newPage(width);
        const log = await open(page, { on, kind: on ? '' : 'general_notice', from: 'notice' });
        const list = pdf('명단.pdf', pdfWithText([pdfPage(['[가짜] 겨울 캠프 준비물 안내', ['이름', '연락처', '준비물'], ['가짜하', '010-0000-0000', '물통'], ['가짜나', '010-0000-0001', '모자']]), []], { pics: [null, paperPic] }));
        await put(page, [TEXT, list]);
        const ok = page.locator('[data-mf-people-ok]');
        if (await ok.count()) await ok.click();
        const unread = /2쪽은 글자가 없는 그림 쪽\(스캔 등\)이라 읽지 못했습니다\./;
        assert.match(await page.locator('[data-mf-item="1"]').innerText(), unread, '시험 전제: 빼기 전에는 말한다');
        await page.locator('[data-mf-item="0"] [data-mf-drop]').click();
        const item = page.locator('[data-mf-item="0"]');
        if (process.env.FIX_SHOTS) await item.screenshot({ path: `${process.env.FIX_SHOTS}/kept-${on ? 'on' : 'off'}-${width}.png` });
        const text = await item.innerText();
        if (!on) {
          assert.match(text, /아무 곳에도 보내지 않았습니다/);
          assert.doesNotMatch(text, /보냅니다/, '보내지 않는다면서 보낸다고 말함');
        }
        assert.match(text, unread, '첫째를 빼자 못 읽은 쪽 안내가 사라짐');
        assert.match(text, on ? /열이 있는 PDF 라 글자만 보냅니다\. 그림 속 글자는 읽지 않습니다\. 2쪽은/ : /열이 있는 PDF 라 글자만 가져갑니다\. 그림 속 글자는 읽지 않습니다\. 2쪽은/);
        assert.equal(calls(log).length, 0);
        await checkScreen(page, `남은 PDF 안내 ${width} ${on}`, width);
      });
    }
  }

  for (const width of [360, 1280]) {
    await scenario(`고침1228 ${width}px 이름 열이 든 긴 둘째 PDF: 첫째를 빼도 뒷부분이 잘렸다는 안내가 남는다`, async () => {
      const page = await newPage(width);
      await open(page, { from: 'notice' });
      const line = '[가짜] 겨울 캠프 준비물과 하루 일정을 길게 적은 안내 글입니다. 물통과 모자와 필기구를 챙겨 주세요. ';
      const long = Array.from({ length: 24 }, (_, p) => pdfPage(Array.from({ length: 32 }, (_, i) => `${p + 1}-${i + 1} ${line}`), 6));
      await put(page, [TEXT, pdf('긴 명단.pdf', pdfWithText([pdfPage([['이름', '연락처', '준비물'], ['가짜하', '010-0000-0000', '물통'], ['가짜나', '010-0000-0001', '모자']]), ...long]))]);
      await page.locator('[data-mf-people-ok]').click();
      const cut = /뒷부분은 [\d,]+자에서 잘렸습니다\./;
      const said = cut.exec(await page.locator('[data-mf-item="1"]').innerText())?.[0];
      assert.ok(said, '시험 전제: 빼기 전에는 말한다');
      await page.locator('[data-mf-item="0"] [data-mf-drop]').click();
      const item = page.locator('[data-mf-item="0"]');
      if (process.env.FIX_SHOTS) await item.screenshot({ path: `${process.env.FIX_SHOTS}/cut-${width}.png` });
      const text = await item.innerText();
      assert.match(text, /열이 있는 PDF 라 글자만 보냅니다/);
      assert.ok(text.includes(said), `첫째를 빼자 잘렸다는 안내가 사라짐: ${text}`);
      await checkScreen(page, `잘린 PDF 안내 ${width}`, width);
    });

    await scenario(`고침1228 ${width}px 첫째 PDF 를 뺄 때 화면 낭독기 알림: AI 가 켜졌으면 "AI 가 읽습니다", 꺼졌으면 이 기기에서 뽑은 것만`, async () => {
      for (const on of [true, false]) {
        const page = await newPage(width);
        await open(page, { on, kind: on ? '' : 'general_notice', from: 'notice' });
        await put(page, [TEXT, pdf('둘째.pdf', pdfWithText([FULL, []], { pics: [null, paperPic] }))]);
        await page.locator('[data-mf-item="0"] [data-mf-drop]').click();
        const live = page.locator('[aria-live]', { hasText: '수업.pdf: 뺐습니다' });
        assert.equal(await live.count(), 1);
        const said = await live.textContent();
        if (on) assert.match(said, /둘째\.pdf: 이제 그림 속 글자까지 AI 가 읽습니다/);
        else {
          assert.doesNotMatch(said, /AI/, `AI 가 꺼졌는데 읽는다고 알림: ${said}`);
          assert.match(said, /둘째\.pdf: 이 기기에서 PDF 2쪽 가운데 1쪽의 글자 \d+자를 뽑았습니다\. 2쪽은/);
        }
        await page.close();
      }
    });
  }

  for (const [width, kind] of [[360, 'docx'], [1280, 'hwpx'], [360, 'hwp']]) {
    await scenario(`재작업391 (문) ${width}px .${kind} 속 스캔 그림 2장: 고르기 전에는 0장(연타 · 다시 누름) · 넣기로 고른 그림만 · 뺀 그림 수를 말한다`, async () => {
      const page = await newPage(width);
      const log = await open(page, { from: 'notice' });
      const make = { docx: docxWithPics, hwpx: hwpxWithPics, hwp: hwpWithPics }[kind];
      const file = { name: `스캔.${kind}`, mimeType: 'application/octet-stream', buffer: Buffer.from(make(['[가짜] 겨울 책 읽기 행사 안내', '[가짜] 자세한 것은 아래 그림에 있습니다.'], [{ file: 'image1.jpg', bytes: paperPic.bytes }, { file: 'image2.jpg', bytes: new Uint8Array(await paper(8)) }])) };
      await put(page, [file]);
      await press(page, '[data-mf-read]');
      await settled(page);
      assert.equal(sentPics(log), 0, '보여 주지 않은 문서 속 그림을 보냄');
      let box = await waitPick(page, sentN(log));
      assert.equal(await box.locator('[data-pdf-page]').count(), 2);
      assert.equal(await box.locator('[data-pdf-choose][aria-pressed="true"]').count(), 0, '처음부터 골라 둠');
      await box.locator('[data-pdf-pick-send]').dblclick();
      await page.locator('[data-mf-read]').click();
      box = await waitPick(page, sentN(log));
      await checkScreen(page, `그림 고르기 ${kind}`, width);
      await shot(page, `pick-pic-${kind}-${width}.png`);
      // 크게 본 그림이 곧 보내는 그림
      await box.locator('[data-pdf-see="1"]').click();
      const pixels = (loc) => loc.evaluate(async (i) => {
        await i.decode();
        const c = Object.assign(document.createElement('canvas'), { width: i.naturalWidth, height: i.naturalHeight });
        c.getContext('2d').drawImage(i, 0, 0);
        return c.toDataURL('image/png');
      });
      const big = await pixels(page.locator('[data-pdf-big] img').first());
      await page.locator('[data-pdf-big-close]').click();
      await confirmPdf(page, { drop: [2], sent: sentN(log) });
      await stageKind(page);
      assert.equal(calls(log).length, 1);
      const got = picsOf(calls(log)[0]);
      assert.equal(got.length, 1, '뺀 그림을 보냄');
      await page.evaluate((src) => document.body.append(Object.assign(document.createElement('img'), { src, id: 'sent-pic' })), `data:${got[0].mime};base64,${got[0].data}`);
      assert.ok((await pixels(page.locator('#sent-pic'))) === big, '본 그림과 다른 것을 보냄');
      assert.match(await page.locator('[data-mf-pics-unread]').innerText(), /^그림 1장은 보내지 않았습니다/);
    });
  }

  for (const build of [true, false]) {
    await scenario(`재작업391 (문) 360px 직접 올린 사진(${build ? '새' : '옛'} 서버): 고르기 전에는 0장 · 모두 빼면 보내지 않고 까닭을 말한다 → 넣기로 바꾸면 그 사진만 · 실패 뒤에는 다시 확인`, async () => {
      const page = await newPage(360);
      let fail = true;
      const real = extractFn(build);
      const log = await open(page, { from: 'notice', fn: (b) => (fail && 'source' in b ? { http: 500, body: { error: 'server' } } : real(b)) });
      await page.locator('[data-mf-photo]').first().setInputFiles({ name: '안내문.jpg', mimeType: 'image/jpeg', buffer: await photo() });
      await page.locator('[data-mf-chosen="image"]').waitFor();
      await press(page, '[data-mf-read]');
      await settled(page);
      assert.equal(sentPics(log), 0, '보여 주지 않은 사진을 보냄');
      await confirmPdf(page, { drop: [1], sent: sentN(log) });
      await page.locator('[data-mf-file-error]').waitFor({ timeout: 60_000 });
      assert.match(await page.locator('[data-mf-file-error]').innerText(), /그림을 모두 빼서 보낼 것이 없습니다/);
      assert.equal(calls(log).length, 0, '뺀 사진을 보냄');
      if (!(await page.locator('[data-pdf-pick]').count())) await page.locator('[data-mf-read]').click();
      await confirmPdf(page, { sent: sentN(log) });
      await page.locator('[data-mf-error]:not([hidden]):not(:empty)').waitFor({ timeout: 60_000 });
      assert.equal(sentPics(log), 1);
      // 실패 뒤 [자료 읽기]: 다시 확인하기 전에는 나가지 않는다
      fail = false;
      await page.locator('[data-mf-read]').click();
      await waitPick(page, () => calls(log).length - 1);
      await confirmPdf(page, { drop: [1] });
      await page.locator('[data-mf-file-error]').waitFor({ timeout: 60_000 });
      assert.equal(calls(log).length, 1, '앞에서 넣기로 했다가 뺀 사진을 보냄');
    });
  }

  // 네 번째 채점 재현: 실패 → [빼기] → 진한 단추를 다시 누름 → 앞서 확인한 [넣기]로 되돌아가 나갔다
  const jpgs = await Promise.all([[800, 1000], [900, 700], [1000, 800]].map(async ([w, h], i) => ({ name: `안내문${i + 1}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(await sharp({ create: { width: w, height: h, channels: 3, background: ['#dfe7d2', '#d2dfe7', '#e7d2df'][i] } }).jpeg().toBuffer()) })));
  const choice = (page, n) => page.locator(`[data-pdf-page="${n}"]`).getAttribute('data-pick');
  const failOnce = () => {
    const real = extractFn(true);
    let n = 0;
    return (b) => ('source' in b && (n += 1) === 1 ? { http: 500, body: { error: 'server' } } : real(b));
  };
  const until = async (page, log, n) => {
    for (let i = 0; i < 600 && calls(log).length < n; i += 1) await page.waitForTimeout(50);
    assert.equal(calls(log).length, n);
  };
  /** 나머지 고르지 않은 그림은 넣기 → 확인 */
  const confirmRest = async (page) => {
    const box = await waitPick(page);
    for (const card of await box.locator('[data-pdf-page][data-pick=""]').all()) await card.locator('[data-pdf-choose="keep"]').click();
    await box.locator('[data-pdf-pick-send]').click();
  };
  for (const [width, how] of [[360, '다시 누름'], [1280, '다시 누름'], [360, '사진을 더함'], [360, '사진을 뺌']]) {
    await scenario(`재작업391 (되) ${width}px 자료로 만들기 × 실패 뒤 [빼기]로 바꾼 사진: ${how}에도 [빼기]로 남고 나가지 않는다`, async () => {
      const page = await newPage(width);
      const log = await open(page, { from: 'notice', fn: failOnce() });
      const more = how === '사진을 뺌' ? jpgs : jpgs.slice(0, 2);
      await page.locator('[data-mf-photo]').first().setInputFiles(more);
      await page.waitForFunction((n) => document.querySelectorAll('[data-mf-chosen="image"]').length === n, more.length);
      await press(page, '[data-mf-read]');
      await settled(page);
      await confirmPdf(page, { sent: sentN(log) });
      await page.locator('[data-mf-error]:not([hidden]):not(:empty)').waitFor({ timeout: 60_000 });
      const [gone, ...rest] = picsOf(calls(log)[0]).map((f) => f.data);
      assert.equal(rest.length, more.length - 1);
      await page.locator('[data-mf-read]').click();
      const box = await waitPick(page);
      await box.locator('[data-pdf-page="1"] [data-pdf-choose="drop"]').click();
      const main = await page.locator('main .adm-btn--primary:visible').allInnerTexts();
      if (how === '다시 누름') await page.locator('[data-mf-read]').click();
      else if (how === '사진을 더함') {
        await page.locator('[data-mf-photo]').first().setInputFiles([jpgs[2]]);
        await page.waitForFunction(() => document.querySelectorAll('[data-mf-chosen="image"]').length === 3);
        await confirmRest(page);
      } else {
        await page.locator('[data-mf-chosen="image"]').nth(2).getByRole('button', { name: /빼기/ }).click();
        await page.waitForFunction(() => document.querySelectorAll('[data-mf-chosen="image"]').length === 2);
        await page.locator('[data-mf-read]').click();
      }
      await page.waitForTimeout(500);
      await waitPick(page);
      const shown = await choice(page, 1);
      await shot(page, `back-${width}-${how.replace(/ /g, '')}.png`);
      await confirmRest(page);
      await until(page, log, 2);
      const second = picsOf(calls(log)[1]).map((f) => f.data);
      assert.ok(!second.includes(gone), '사람이 [빼기]로 바꾼 사진을 보냄');
      assert.equal(second.length, how === '사진을 더함' ? 2 : 1);
      assert.equal(shown, 'drop', '사람이 누른 [빼기]가 [넣기]로 되돌아감');
      assert.deepEqual(main, ['확인하고 보내기'], '고르는 동안 진한 단추가 둘');
    });
  }

  await scenario('재작업391 (되) 360px 글 만들기 [그림 글자 읽기] × 실패 뒤 [빼기]로 바꾼 그림: 다시 눌러도 [빼기]로 남고 나가지 않는다', async () => {
    const page = await newPage(360);
    const log = await open(page, { fn: failOnce() });
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await info(page).waitFor();
    const fold = page.locator('[data-more]').filter({ has: page.locator('[data-photo-input]') });
    if ((await fold.count()) && !(await fold.evaluate((d) => d.open))) await fold.locator('> summary').click();
    await page.locator('[data-photo-input]').setInputFiles(jpgs.slice(0, 2));
    for (let i = 0; i < 2; i += 1) {
      await waitMask(page);
      await page.locator('[data-mask-kind-text]').click();
      await page.waitForTimeout(300);
    }
    const readBtn = page.locator('[data-text-pics-read]');
    await readBtn.click();
    await confirmPdf(page, { sent: sentN(log) });
    await page.locator('[data-text-pics-error]').waitFor({ timeout: 60_000 });
    const [gone] = picsOf(calls(log)[0]).map((f) => f.data);
    assert.equal(sentPics(log), 2);
    await readBtn.click();
    await page.locator('[data-pdf-pick]').waitFor();
    await page.locator('[data-pdf-page="1"] [data-pdf-choose="drop"]').click();
    await readBtn.click();
    await page.waitForTimeout(500);
    await page.locator('[data-pdf-pick]').waitFor();
    const shown = await choice(page, 1);
    await page.locator('[data-pdf-pick-send]').click();
    await until(page, log, 2);
    assert.ok(!picsOf(calls(log)[1]).some((f) => f.data === gone), '사람이 [빼기]로 바꾼 그림을 보냄');
    assert.equal(sentPics(log), 3);
    assert.equal(shown, 'drop', '사람이 누른 [빼기]가 [넣기]로 되돌아감');
  });

  await scenario('재작업391 (문-3) 360px 스캔 그림 6장이 든 워드: 보여 주지 못한 그림까지 보내지 않았다고 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    const pics = await Promise.all(Array.from({ length: 6 }, async (_, i) => ({ file: `image${i + 1}.jpg`, bytes: new Uint8Array(await paper(3 + i)) })));
    await put(page, [{ name: '스캔.docx', mimeType: 'application/octet-stream', buffer: Buffer.from(docxWithPics(['[가짜] 겨울 책 읽기 행사 안내', '[가짜] 자세한 것은 아래 그림에 있습니다.'], pics)) }]);
    await press(page, '[data-mf-read]');
    await settled(page);
    const seen = await page.locator('[data-pdf-page]').count();
    await confirmPdf(page, { sent: sentN(log) });
    await stageKind(page);
    assert.equal(sentPics(log), seen);
    assert.ok(seen < 6);
    assert.equal(await page.locator('[data-mf-pics-unread]').count(), 1, '보내지 않은 그림을 말하지 않음');
    assert.match(await page.locator('[data-mf-pics-unread]').innerText(), new RegExp(`^그림 ${6 - seen}장은 보내지 않았습니다\\(한 번에 보낼 수 있는 수를 넘어 보여 드리지 못한 ${6 - seen}장 포함\\)`));
  });

  await scenario('재작업391 (문) 360px 글 만들기 [그림 글자 읽기]: 고르기 전에는 0장 · 모두 빼면 부르지 않고 그림을 보내지 않았다고 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page);
    await page.goto(`${base}/admin/write/?from=notice`);
    await page.locator('[data-template="general_notice"]').click();
    await info(page).waitFor();
    const fold = page.locator('[data-more]').filter({ has: page.locator('[data-photo-input]') });
    if ((await fold.count()) && !(await fold.evaluate((d) => d.open))) await fold.locator('> summary').click();
    await page.locator('[data-photo-input]').setInputFiles({ name: '안내문.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(paperPic.bytes) });
    await waitMask(page);
    await page.locator('[data-mask-kind-text]').click();
    await page.locator('[data-text-pics-read]').click();
    await settled(page);
    assert.equal(sentPics(log), 0, '보여 주지 않은 그림을 보냄');
    await confirmPdf(page, { drop: [1], sent: sentN(log) });
    await page.locator('[data-text-pics-error]').waitFor({ timeout: 60_000 });
    assert.match(await page.locator('[data-text-pics-error]').innerText(), /그림 1장은 보내지 않았습니다/);
    assert.equal(calls(log).length, 0);
  });
}
