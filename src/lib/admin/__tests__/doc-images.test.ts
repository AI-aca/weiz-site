/**
 * 문서 속 그림 꺼내기(../doc-images.ts) 단위 시험 — 가짜 .docx · .hwpx · .hwp(doc-image-fixtures.ts).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOC_IMAGE_LIMITS, docImagesLine, extractDocImages, pickImages, resolveTarget, sniffImage } from '../doc-images.ts';
import { extractDocx } from '../doc-extract.ts';
import { extractHwp } from '../hwp-extract.ts';
import { docxWithPics, fakeBytes, hwpWithPics, hwpxWithPics } from './doc-image-fixtures.ts';

const PNG = fakeBytes('png', 6000);
const JPG = fakeBytes('jpg', 5000);
const LINES = ['[가짜] 겨울 특강 안내', '[가짜] 수업 사진을 함께 보냅니다.'];

test('형식 고르기: JPG · PNG · WebP 만, EMF 등은 null', () => {
  assert.equal(sniffImage(PNG), 'image/png');
  assert.equal(sniffImage(JPG), 'image/jpeg');
  assert.equal(sniffImage(fakeBytes('webp', 100)), 'image/webp');
  assert.equal(sniffImage(fakeBytes('emf', 100)), null);
});

test('경로 풀기: word 기준 상대 · 절대', () => {
  assert.equal(resolveTarget('word', 'media/image1.png'), 'word/media/image1.png');
  assert.equal(resolveTarget('word', '../word/media/Image2.PNG'), 'word/media/image2.png');
  assert.equal(resolveTarget('word', '/word/media/x.jpg'), 'word/media/x.jpg');
});

test('.docx: 본문 그림만 본문 차례로 꺼냄 — 머리글 로고 · 부르지 않는 그림은 뺌, 글자 읽기는 그대로', async () => {
  const doc = docxWithPics(LINES, [
    { file: 'image1.png', bytes: PNG },
    { file: 'logo.png', bytes: fakeBytes('png', 4000), where: 'header' },
    { file: 'image2.jpeg', bytes: JPG },
    { file: 'unused.png', bytes: fakeBytes('png', 3000), where: 'none' },
  ]);
  const r = await extractDocImages(doc, 'docx');
  assert.deepEqual(r.images.map((i) => [i.name, i.type, i.bytes.byteLength]), [
    ['media/image1.png', 'image/png', 6000],
    ['media/image2.jpeg', 'image/jpeg', 5000],
  ]);
  const text = await extractDocx(doc);
  assert.ok(text.ok && text.text.includes('겨울 특강 안내'));
});

test('.hwpx: 본문 그림만 — 머리글 묶음 안 그림은 뺌', async () => {
  const doc = hwpxWithPics(LINES, [
    { file: 'image1.png', bytes: PNG },
    { file: 'image2.png', bytes: fakeBytes('png', 4000), where: 'header' },
    { file: 'image3.jpg', bytes: JPG },
  ]);
  const r = await extractDocImages(doc, 'hwpx');
  assert.deepEqual(r.images.map((i) => [i.name, i.type]), [
    ['BinData/image1.png', 'image/png'],
    ['BinData/image3.jpg', 'image/jpeg'],
  ]);
  const text = await extractHwp(doc);
  assert.ok(text.ok && text.text.includes('겨울 특강 안내'));
});

test('.hwp: BinData 그림(압축 문서 · 압축 안 한 문서 모두)', async () => {
  for (const compressed of [true, false]) {
    const doc = hwpWithPics(LINES, [
      { file: 'a.png', bytes: PNG },
      { file: 'b.jpg', bytes: JPG },
    ], compressed);
    const r = await extractDocImages(doc, 'hwp');
    assert.deepEqual(r.images.map((i) => [i.name, i.type, i.bytes.byteLength]), [
      ['BIN0001.png', 'image/png', 6000],
      ['BIN0002.jpg', 'image/jpeg', 5000],
    ], `compressed=${compressed}`);
    const text = await extractHwp(doc);
    assert.ok(text.ok && text.text.includes('겨울 특강 안내'), `compressed=${compressed}`);
  }
});

test('.hwp 압축 문서 속 10MB 넘는 그림: "형식이 달라"가 아니라 "10MB 넘는 그림"으로 셈(#292 채점 감점)', async () => {
  const doc = hwpWithPics(LINES, [
    { file: 'a.png', bytes: PNG },
    { file: 'big.png', bytes: fakeBytes('png', DOC_IMAGE_LIMITS.maxBytes + 1024 * 1024) },
  ], true);
  const r = await extractDocImages(doc, 'hwp');
  assert.deepEqual(r.images.map((i) => i.name), ['BIN0001.png']);
  assert.deepEqual(r.skipped, { format: 0, tiny: 0, big: 1, many: 0 });
  assert.ok(docImagesLine(r).includes('10MB 넘는 그림 1장'), docImagesLine(r));
});

test('상한: 형식 · 아주 작은 그림 · 장 수 · 한 장 크기 — 뺀 수를 세고 안내 한 줄에 적음', () => {
  const many = Array.from({ length: DOC_IMAGE_LIMITS.count + 2 }, (_, i) => ({ name: `p${i}.png`, bytes: PNG }));
  const r = pickImages([
    { name: 'x.emf', bytes: fakeBytes('emf', 5000) },
    { name: 'dot.png', bytes: fakeBytes('png', 500) },
    { name: 'huge.png', bytes: null },
    ...many,
  ]);
  assert.equal(r.images.length, DOC_IMAGE_LIMITS.count);
  assert.deepEqual(r.skipped, { format: 1, tiny: 1, big: 1, many: 2 });
  const line = docImagesLine(r);
  assert.ok(line.startsWith(`문서 속 그림 ${DOC_IMAGE_LIMITS.count}장을 꺼냈습니다.`), line);
  assert.ok(line.includes('형식이 달라 읽지 못한 그림 1장') && line.includes('12장을 넘는 그림 2장'), line);
});

test('읽지 못하는 파일은 빈 결과(던지지 않음)', async () => {
  const r = await extractDocImages(new Uint8Array([1, 2, 3]), 'docx');
  assert.equal(r.images.length, 0);
  assert.equal(docImagesLine(r), '문서 속 그림에서 사진 후보로 쓸 그림을 찾지 못했습니다.');
});
