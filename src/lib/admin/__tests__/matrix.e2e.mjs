/**
 * 글 종류 × 올리는 자료 표(2026-12-25)에서 메운 칸 — 가짜 응답, 실제 DB · AI 없음(도구는 mock.mjs). 자료는 모두 지어낸 것.
 *
 *   ① 사진 글 3종 × 글자 있는 PDF: 종류를 먼저 골라도 PDF 글자가 [AI 에게 전할 말]로(이 기기에서 뽑음 — AI 안 부름)
 *   ② 사진 글 × 스캔 PDF: 말없이 비우지 않고 [AI 로 PDF 읽고 넘기기] → PDF 만 보내고(사진은 안 보냄) 그 글 만들기로
 *   ③ AI 꺼짐 × 글자 있는 PDF: 본문 · 반 칸까지 · 스캔 · 암호 PDF 는 까닭과 할 일
 *   ④ 둘째 PDF 는 글자로 함께 읽고(AI 부르기 한 번), 글자가 없으면 까닭
 *   ⑤ 한글 + PDF 를 함께 읽은 뒤 넘기면 PDF 내용도 [AI 에게 전할 말]에
 *   재작업391: 다 읽지 못한 PDF 를 다 읽었다고 하지 않기 · AI 에 보내는 것과 말이 같기 · 얼굴이 든 PDF 쪽은 보내지 않기(얼굴은 FACE_MARK 색 가짜 그림)
 *
 * editor.e2e.mjs 가 묶음 'matrix' 로 부른다. 캡처: reports/matrix/*.png
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { MANAGER, ROOT, checkScreen, mock } from './mock.mjs';
import { photo } from './fixtures.mjs';
import { fakeFaces, fakePhotos, markedPerson } from './photo-mask.e2e.mjs';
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
    await page.locator('[data-mf-before], [data-mf-stage="kind"], [data-pdf-face-ask]').first().waitFor({ timeout: 60_000 });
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
    assert.match(line, /PDF 와 함께 넣은 문서 글 · 메모도 AI 에 보내고.*따로 넣은 사진은 보내지 않습니다.*사람 얼굴이 있는 PDF 쪽도 보내지 않습니다/, `단추 옆 글: "${line}"`);
    assert.match(await page.locator('[data-mf-chosen="image"] [data-mf-chosen-send]').innerText(), /AI 에 보내지 않고 사진 후보로만/, '사진 줄은 보낸다고 말함');
    await checkScreen(page, '관문 함께 보냄', 360);
    await shot(page, 'gate-send-360.png');
    await press(page, '[data-mf-gate-ai]');
    await info(page).waitFor({ timeout: 40_000 });
    const { files, text } = calls(log).at(-1).body;
    assert.deepEqual(files.map((f) => f.mime), ['application/pdf']);
    assert.ok(text.includes('메모에 적은 준비물') && text.includes('종이를 오려 붙였습니다'), '말한 것을 보내지 않음');
    assert.match(await noteOf(page), /AI 가 자료를 읽고 정리한 글.*자료의 글자.*적힌 그대로가 아니니/);
    const memo = await memoOf(page);
    assert.ok(memo.includes('가짜 응답') && memo.includes('종이를 오려 붙였습니다'), memo);
  });

  await scenario('재작업391 (다) 360px 수업 살펴보기 × 얼굴이 든 PDF: [AI 로 PDF 읽고 넘기기]가 얼굴이 있는 쪽을 빼고 보내고 그 쪽을 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { kind: 'class_look' });
    await put(page, [MIXED]);
    assert.equal(await page.locator('[data-mf-gate-ai]').count(), 1, '일부 쪽만 읽은 PDF 를 AI 로 읽는 길이 없음');
    await press(page, '[data-mf-gate-ai]');
    await info(page).waitFor({ timeout: 60_000 });
    noFace(sentPdf(log), 2);
    assert.match(await noteOf(page), LEFT);
    await checkScreen(page, '얼굴 쪽 뺌', 360);
    await shot(page, 'face-left-360.png');
  });

  await scenario('재작업391 (다) 1280px 일반 공지 [자료 읽기] × 얼굴이 든 PDF: 같은 규칙 · ② 에 뺀 쪽', async () => {
    const page = await newPage(1280);
    const log = await open(page, { from: 'notice' });
    await put(page, [MIXED]);
    await toKind(page);
    await page.locator('[data-mf-stage="kind"]').waitFor({ timeout: 60_000 });
    noFace(sentPdf(log), 2);
    assert.match(await page.locator('[data-mf-pdf-left]').innerText(), LEFT);
    await checkScreen(page, '② 얼굴 쪽 뺌', 1280);
    await shot(page, 'face-kind-1280.png');
  });

  await scenario('재작업391 (다) 360px 모든 쪽에 얼굴이 있는 PDF: 보내지 않고 까닭을 말한다', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await put(page, [pdf('사진뿐.pdf', pdfWithText([[], []], { pics: [person, person] }))]);
    await press(page, '[data-mf-read]');
    await page.locator('[data-mf-file-error], [data-mf-error]:not([hidden]), [data-mf-stage="kind"]').first().waitFor({ timeout: 60_000 });
    assert.equal(calls(log).length, 0, '얼굴 사진뿐인 PDF 를 보냄');
    assert.match(await page.locator('[data-mf-file-error]').innerText(), /모든 쪽에 사람 얼굴이 있어 보내지 않았습니다/);
  });

  await scenario('재작업391 (다) 360px 얼굴 찾기를 쓸 수 없는 기기: 보내기 전에 "이 PDF 에 학생 얼굴 사진이 없습니다" 확인 → 답하면 보냄 · 빼고 보내기', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await page.route('**/admin/vendor/mediapipe/*/vision_bundle.mjs', (r) => r.abort());
    const file = pdf('스캔둘.pdf', pdfWithText([FULL, []], { pics: [null, jpg] }));
    await put(page, [file]);
    await toKind(page);
    await page.locator('[data-pdf-face-ask], [data-mf-stage="kind"]').first().waitFor({ timeout: 60_000 });
    assert.equal(calls(log).length, 0, '확인을 받지 않고 보냄');
    const ask = page.locator('[data-pdf-face-ask]');
    assert.match(await ask.innerText(), /얼굴 찾기를 쓸 수 없어 2쪽을 보지 못했습니다\. 아직 보내지 않았습니다/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'pdf-face-h', '물음으로 초점이 가지 않음');
    await checkScreen(page, '얼굴 확인 물음', 360);
    await shot(page, 'face-ask-360.png');
    await ask.getByRole('button', { name: '이 PDF 에 학생 얼굴 사진이 없습니다' }).click();
    await page.locator('[data-mf-stage="kind"]').waitFor({ timeout: 60_000 });
    assert.ok(sentPdf(log).equals(file.buffer), '확인했는데 다른 파일을 보냄');
    assert.equal(await page.locator('[data-mf-pdf-left]').count(), 0);
  });

  await scenario('재작업391 (다) 360px 이 기기에서 열지 못하는 PDF: 얼굴이 없다고 치지 않고 보내기 전에 묻는다', async () => {
    const page = await newPage(360);
    const log = await open(page, { from: 'notice' });
    await put(page, [{ name: '깨짐.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 32)]) }]);
    await toKind(page);
    await page.locator('[data-pdf-face-ask], [data-mf-stage="kind"]').first().waitFor({ timeout: 60_000 });
    assert.equal(calls(log).length, 0, '확인을 받지 않고 보냄');
    assert.match(await page.locator('[data-pdf-face-ask]').innerText(), /열지 못해 사람 얼굴이 있는지 보지 못했습니다/);
    assert.equal(await page.locator('[data-pdf-face-answer="drop"]').count(), 0);
  });

  await scenario('재작업391 (다) 1280px 얼굴 찾기를 쓸 수 없는 기기에서 [확인하지 못한 쪽만 빼고 보내기]: 그 쪽을 빼고 보내고 말한다', async () => {
    const page = await newPage(1280);
    const log = await open(page, { from: 'notice' });
    await page.route('**/admin/vendor/mediapipe/*/vision_bundle.mjs', (r) => r.abort());
    await put(page, [MIXED]);
    await toKind(page);
    await page.locator('[data-pdf-face-ask], [data-mf-stage="kind"]').first().waitFor({ timeout: 60_000 });
    assert.equal(calls(log).length, 0, '확인을 받지 않고 보냄');
    await checkScreen(page, '얼굴 확인 물음', 1280);
    await page.locator('[data-pdf-face-answer="drop"]').click();
    await page.locator('[data-mf-stage="kind"]').waitFor({ timeout: 60_000 });
    noFace(sentPdf(log), 1);
    assert.match(await page.locator('[data-mf-pdf-left]').innerText(), /2~3쪽은 사람 얼굴이 있는지 확인하지 못해 보내지 않았습니다/);
  });

  // 실제 얼굴 찾기 도구 + 저장소 밖 가상 인물 그림(photo-mask.e2e.mjs scene — 없는 기기 · CI 는 건너뜀)
  const { eight } = await fakePhotos();
  if (eight.real) {
    await scenario('재작업391 (다) 360px 실제 얼굴 찾기 도구 × 가상 인물 그림이 든 PDF: 그 쪽만 빠진다', async () => {
      const small = async (f) => ({ bytes: new Uint8Array(await sharp(f.buffer).resize(1200, 900, { fit: 'cover' }).jpeg().toBuffer()), width: 1200, height: 900 });
      // 종이를 찍은 꼴의 쪽 넷(글 · 표 · 도장 동그라미 · 막대그래프)은 얼굴로 잘못 보지 않아야 한다
      const paper = async (more) => ({ bytes: new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="100%" height="100%" fill="#f3f0e8"/>${Array.from({ length: 12 }, (_, i) => `<text x="80" y="${100 + i * 50}" font-size="28" fill="#333">[가짜] ${i + 1}번째 줄에 적은 안내 글입니다. 준비물과 시각을 적어 둡니다.</text>`).join('')}${more}</svg>`)).jpeg().toBuffer()), width: 1200, height: 900 });
      const papers = await Promise.all([
        paper(''),
        paper('<g stroke="#444" fill="none"><rect x="80" y="720" width="900" height="120"/><path d="M80 780H980M380 720V840M680 720V840"/></g>'),
        paper('<circle cx="1000" cy="780" r="60" fill="none" stroke="#c22" stroke-width="8"/>'),
        paper('<g fill="#3a6ea5"><rect x="200" y="760" width="60" height="100"/><rect x="300" y="720" width="60" height="140"/></g>'),
      ]);
      const page = await newPage(360);
      const log = await mock(page, ref, { admin: MANAGER, tables: { posts: [], ai_limits: limits(true) }, functions: { 'ai-extract': extractFn(true) } });
      await page.goto(`${base}/admin/write/?template=class_look`);
      const bad = await small(eight);
      await page.locator('[data-doc-read-input]').setInputFiles(pdf('가상.pdf', pdfWithPics([papers[0], bad, ...papers.slice(1)].map((p) => ({ line: 'FAKE', jpg: p })))));
      const done = page.locator('[data-text-pics-done="doc"]');
      await page.locator('[data-text-pics-done="doc"], [data-pdf-face-ask], [data-doc-read-error]').first().waitFor({ timeout: 90_000 });
      // 낮은 점수로 잡힌 쪽이 있으면 묻는다 — 어느 쪽이든 얼굴 쪽(2쪽)은 빠진다
      if (await page.locator('[data-pdf-face-ask]').count()) {
        assert.match(await page.locator('[data-pdf-face-ask]').innerText(), /2쪽은 사람 얼굴이 있어 보내지 않습니다/);
        await page.locator('[data-pdf-face-answer="sure"]').click();
        await done.waitFor({ timeout: 60_000 });
      }
      const bytes = sentPdf(log);
      assert.ok(!bytes.includes(Buffer.from(bad.bytes)), '얼굴이 있는 쪽을 보냄');
      assert.match(bytes.toString('latin1'), /\/Count 4 /);
      assert.match(await done.innerText(), LEFT);
    });
  }

  for (const width of [360, 1280]) {
    await scenario(`재작업391 (다) ${width}px 글 만들기 [문서 올리기(PDF)] × 얼굴이 든 PDF: 얼굴이 있는 쪽을 빼고 보내고 말한다`, async () => {
      const page = await newPage(width);
      const log = await open(page);
      await page.goto(`${base}/admin/write/?template=class_look`);
      await page.locator('[data-doc-read-input]').setInputFiles(MIXED);
      const done = page.locator('[data-text-pics-done="doc"]');
      await done.waitFor({ timeout: 60_000 });
      noFace(sentPdf(log), 2);
      assert.match(await done.innerText(), LEFT);
      await checkScreen(page, `문서 올리기 얼굴 쪽 뺌 ${width}`, width);
      await shot(page, `write-face-left-${width}.png`);
    });
  }

  await scenario('재작업391 (다) 360px [문서 올리기(PDF)] · 얼굴 찾기를 쓸 수 없는 기기: 확인을 받은 뒤에만 보내고, 사진 후보는 한 번만', async () => {
    const page = await newPage(360);
    const log = await open(page);
    await page.route('**/admin/vendor/mediapipe/*/vision_bundle.mjs', (r) => r.abort());
    await page.goto(`${base}/admin/write/?template=class_look`);
    await page.locator('[data-doc-read-input]').setInputFiles(SCAN);
    await page.locator('[data-pdf-face-ask], [data-text-pics-done="doc"]').first().waitFor({ timeout: 60_000 });
    assert.equal(calls(log).length, 0, '확인을 받지 않고 보냄');
    await checkScreen(page, '문서 올리기 확인 물음', 360);
    await shot(page, 'write-face-ask-360.png');
    await page.locator('[data-pdf-face-answer="sure"]').click();
    await page.locator('[data-text-pics-done="doc"]').waitFor({ timeout: 60_000 });
    assert.ok(sentPdf(log).equals(SCAN.buffer));
    assert.equal(await page.locator('[data-doc-pics]').getAttribute('data-doc-pics'), '1');
  });
}
