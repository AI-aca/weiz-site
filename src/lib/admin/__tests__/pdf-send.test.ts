/**
 * PDF 를 AI 에 보내기 전 쪽 고르기의 규칙 · 글 · 다시 묶기(../pdf-send.ts) — PR 391 재작업 (다). 자료는 모두 지어낸 것.
 * 실제로 쪽을 그려 보이고 고르는 것은 matrix.e2e.mjs · text-pic.e2e.mjs 가 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as send from '../pdf-send.ts';

const { PDF_SEND_TEXT, pageFaces, pdfOfPictures } = send;
const planPdf = send.planPdf as (c: unknown, pick?: unknown) => unknown;
const check = (pages: number, o: Partial<send.PdfCheck> = {}): send.PdfCheck & { unseen: never[] } => ({ pages, pics: [], faces: [], hidden: [], unsure: [], noTool: false, unseen: [], ...o });

test('그림이 든 쪽이 있으면 얼굴을 못 찾았어도 묻는다 — 고르지 않은 쪽이 하나라도 있으면 보내지 않는다', () => {
  const c = check(4, { pics: [2, 4] });
  assert.deepEqual(planPdf(c), { kind: 'ask' });
  assert.deepEqual(planPdf(c, { keep: [], drop: [] }), { kind: 'ask' });
  assert.deepEqual(planPdf(c, { keep: [2], drop: [] }), { kind: 'ask' }, '4쪽을 고르지 않았는데 보냄');
  assert.deepEqual(planPdf(c, { keep: [2, 4], drop: [4] }), { kind: 'ask' }, '두 가지로 고른 쪽을 보냄');
  assert.deepEqual(planPdf(c, { keep: [2, 4], drop: [] }), { kind: 'all' });
  assert.deepEqual(planPdf(c, { keep: [4], drop: [2] }), { kind: 'keep', keep: [1, 3, 4] });
  assert.deepEqual(planPdf(check(2, { pics: [1, 2] }), { keep: [], drop: [1, 2] }), { kind: 'none', why: 'empty' });
});

test('그림이 한 장도 없는 PDF 는 묻지 않고 그대로 · 열지 못한 PDF 는 보내지 않는다', () => {
  assert.deepEqual(planPdf(check(30)), { kind: 'all' });
  assert.deepEqual(planPdf(check(0)), { kind: 'none', why: 'open' });
  assert.deepEqual(planPdf(check(0), { keep: [1], drop: [] }), { kind: 'none', why: 'open' });
});

test('얼굴이 찾아진 쪽 · 보여 줄 수 없는 쪽은 넣기로 골라도 보내지 않는다', () => {
  const c = check(5, { pics: [2, 3, 4, 5], faces: [2], hidden: [{ page: 5, why: 'image' }] });
  assert.deepEqual(planPdf(c), { kind: 'ask' });
  assert.deepEqual(planPdf(c, { keep: [2, 3, 4, 5], drop: [] }), { kind: 'keep', keep: [1, 3, 4] });
  // 글자 쪽과 얼굴 쪽뿐이어도 무엇이 빠지는지 보인 뒤에
  assert.deepEqual(planPdf(check(2, { pics: [2], faces: [2] })), { kind: 'ask' });
  assert.deepEqual(planPdf(check(2, { pics: [1, 2], faces: [1, 2] })), { kind: 'none', why: 'faces' });
  assert.deepEqual(planPdf(check(1, { pics: [1], hidden: [{ page: 1, why: 'image' }] })), { kind: 'none', why: 'image' });
  assert.deepEqual(planPdf(check(1, { pics: [1], hidden: [{ page: 1, why: 'late' }] })), { kind: 'none', why: 'empty' });
  assert.match(PDF_SEND_TEXT.none.image, /이 기기에서 열지 못해 보내지 않았습니다/);
});

test('쪽의 찾은 상자: 점수가 하나라도 0.5 이상이면 얼굴 · 모두 낮으면(도장 · 무늬) 정하지 않고 사람에게 · 점수를 모르면 얼굴', () => {
  assert.equal(pageFaces([]), 'none');
  assert.equal(pageFaces([{ score: 0.31 }, { score: 0.62 }]), 'face');
  assert.equal(pageFaces([{ score: 0.47 }]), 'unsure');
  assert.equal(pageFaces([{}]), 'face');
});

test('글: 빼고 보낸 쪽마다 까닭(얼굴 · 빼기로 고름 · 보여 주지 못함)', () => {
  const c = check(9, { pics: [2, 3, 5, 9], faces: [2, 3], hidden: [{ page: 9, why: 'image' }] });
  const left = PDF_SEND_TEXT.left(c, { keep: [], drop: [5] });
  assert.match(left, /PDF 의 2~3쪽은 사람 얼굴이 있어 보내지 않았습니다\. PDF 의 5쪽은 빼기로 골라 보내지 않았습니다\. PDF 의 9쪽은 이 기기에서 열지 못한 그림이 있어 보내지 않았습니다\. 그 쪽에만 있던 내용은 직접 적어 주세요\.$/);
  assert.doesNotMatch(PDF_SEND_TEXT.left(c, { keep: [5], drop: [] }), /5쪽/);
  // 까닭마다 다른 말(PR 391 세 번째 채점 감점 2)
  assert.match(PDF_SEND_TEXT.left(check(45, { pics: [1, 41, 42], hidden: [{ page: 41, why: 'many' }, { page: 42, why: 'late' }] })), /41쪽은 그림이 든 쪽을 한 번에 40쪽까지만 보므로 보내지 않았습니다\. PDF 의 42쪽은 시간 안에 열지 못해 보내지 않았습니다/);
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
