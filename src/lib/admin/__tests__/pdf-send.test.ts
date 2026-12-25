/**
 * PDF 를 AI 에 보내기 전 얼굴 보기의 규칙 · 글 · 다시 묶기(../pdf-send.ts) — PR 391 재작업 (다). 자료는 모두 지어낸 것.
 * 실제로 쪽을 그려 얼굴을 찾는 것은 matrix.e2e.mjs · text-pic.e2e.mjs 가 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDF_SEND_TEXT, pageFaces, pdfOfPictures, planPdf, type PdfFaceCheck } from '../pdf-send.ts';

const check = (pages: number, faces: number[] = [], unseen: PdfFaceCheck['unseen'] = []): PdfFaceCheck => ({ pages, faces, unseen });

test('얼굴이 찾아진 쪽은 어떤 답으로도 보내지 않는다 — 나머지 쪽만, 모두 얼굴이면 보내지 않음', () => {
  for (const answer of [undefined, 'sure', 'drop'] as const) {
    assert.deepEqual(planPdf(check(4, [2]), answer), { kind: 'keep', keep: [1, 3, 4] });
    assert.deepEqual(planPdf(check(2, [1, 2]), answer), { kind: 'none' });
  }
  const mixed = check(4, [2], [{ page: 4, why: 'image' }]);
  assert.deepEqual(planPdf(mixed), { kind: 'ask', canDrop: true });
  assert.deepEqual(planPdf(mixed, 'drop'), { kind: 'keep', keep: [1, 3] });
  assert.deepEqual(planPdf(mixed, 'sure'), { kind: 'keep', keep: [1, 3, 4] });
  assert.match(PDF_SEND_TEXT.ask(mixed), /^2쪽은 사람 얼굴이 있어 보내지 않습니다\. 4쪽에는 이 기기에서 열지 못한 그림이 있습니다/);
  assert.doesNotMatch(PDF_SEND_TEXT.left(mixed, 'sure'), /4쪽/);
});

test('쪽의 찾은 상자: 점수가 하나라도 0.5 이상이면 얼굴 · 모두 낮으면(도장 · 무늬) 정하지 않고 묻는다 · 점수를 모르면 얼굴', () => {
  assert.equal(pageFaces([]), 'none');
  assert.equal(pageFaces([{ score: 0.31 }, { score: 0.62 }]), 'face');
  assert.equal(pageFaces([{ score: 0.47 }]), 'unsure');
  assert.equal(pageFaces([{ score: 0.31 }, { score: 0.37 }, { score: 0.35 }]), 'unsure');
  assert.equal(pageFaces([{}]), 'face');
});

test('모두 보았고 얼굴이 없으면 그대로 · 못 본 쪽이 있으면 보내기 전에 묻는다', () => {
  assert.deepEqual(planPdf(check(3)), { kind: 'all' });
  const late = check(3, [], [{ page: 3, why: 'late' }]);
  assert.deepEqual(planPdf(late), { kind: 'ask', canDrop: true });
  assert.deepEqual(planPdf(late, 'sure'), { kind: 'all' });
  assert.deepEqual(planPdf(late, 'drop'), { kind: 'keep', keep: [1, 2] });
  const tool = check(2, [], [{ page: 1, why: 'tool' }, { page: 2, why: 'tool' }]);
  assert.deepEqual(planPdf(tool), { kind: 'ask', canDrop: false });
  assert.deepEqual(planPdf(tool, 'drop'), { kind: 'ask', canDrop: false }, '보낼 쪽이 없는데 뺀다는 답으로 통과');
  // 열지 못한 PDF(0쪽)를 "얼굴 없음"으로 치지 않는다
  assert.deepEqual(planPdf(check(0)), { kind: 'ask', canDrop: false });
});

test('글: 뺀 쪽과 까닭 · 확인 물음', () => {
  assert.match(PDF_SEND_TEXT.left(check(4, [2, 3])), /PDF 의 2~3쪽은 사람 얼굴이 있어 보내지 않았습니다\. 그 쪽에만 있던 내용은 직접 적어 주세요\.$/);
  assert.match(PDF_SEND_TEXT.left(check(4, [2], [{ page: 4, why: 'small' }])), /4쪽은 사람 얼굴이 있는지 확인하지 못해 보내지 않았습니다/);
  assert.match(PDF_SEND_TEXT.ask(check(2, [], [{ page: 1, why: 'tool' }, { page: 2, why: 'tool' }])), /얼굴 찾기를 쓸 수 없어 1~2쪽을 보지 못했습니다\. 아직 보내지 않았습니다/);
  assert.equal(PDF_SEND_TEXT.sure, '이 PDF 에 학생 얼굴 사진이 없습니다');
});

test('다시 묶은 PDF: 쪽 수 · 자리표(xref)가 맞고 준 그림 말고는 아무것도 들어 있지 않다', () => {
  const jpeg = (n: number) => Uint8Array.from([0xff, 0xd8, n, n, n, 0xff, 0xd9]);
  const out = Buffer.from(pdfOfPictures([{ jpeg: jpeg(1), width: 10, height: 20, w: 595, h: 842 }, { jpeg: jpeg(2), width: 30, height: 20, w: 842, h: 595 }]));
  const s = out.toString('latin1');
  assert.match(s, /\/Count 2 /);
  assert.equal(s.match(/\/DCTDecode/g)?.length, 2);
  assert.ok(out.includes(Buffer.from(jpeg(1))) && out.includes(Buffer.from(jpeg(2))));
  const at = Number(/startxref\n(\d+)/.exec(s)?.[1]);
  assert.equal(s.slice(at, at + 4), 'xref');
  const rows = [...s.slice(at).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(rows.length, 8);
  rows.forEach((o, i) => assert.ok(s.slice(o).startsWith(`${i + 1} 0 obj`), `객체 ${i + 1} 자리`));
});
