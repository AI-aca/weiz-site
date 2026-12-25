/**
 * 문서 속 그림 꺼내기(../doc-images.ts) 단위 시험 — 가짜 .docx · .hwpx · .hwp(doc-image-fixtures.ts).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOC_IMAGE_LIMITS, DOC_READ, docImagesLine, pdfImagesLine, extractDocImages, imageDims, pickDocReads, pickImages, readable, resolveTarget, sniffImage } from '../doc-images.ts';
import { MF_FILES_TEXT } from '../make-from-files.ts';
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

// ── 문서 속 그림 글자 읽기(원장님 요구 2026-12-22 "당연히 글자 읽어야 함") ──────────

/** 가로 · 세로 · 크기가 든 가짜 PNG(IHDR + 채움) */
const pngSized = (width: number, height: number, bytes = 40 * 1024): Uint8Array => {
  const b = new Uint8Array(bytes);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
};
/** 가로 · 세로가 든 가짜 JPEG(APP0 뒤 SOF0) */
const jpgSized = (width: number, height: number, bytes = 40 * 1024): Uint8Array => {
  const b = new Uint8Array(bytes);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255]);
  return b;
};

test('imageDims: PNG · JPEG(SOF) 가로 · 세로, 모르는 형식 · 잘린 머리는 null', () => {
  assert.deepEqual(imageDims(pngSized(1131, 1600)), { width: 1131, height: 1600 });
  assert.deepEqual(imageDims(jpgSized(1600, 1200)), { width: 1600, height: 1200 });
  assert.equal(imageDims(fakeBytes('emf', 5000)), null);
  assert.equal(imageDims(new Uint8Array([0xff, 0xd8, 0xff])), null);
});

test('글자 읽기 고르기: 아주 작은 그림 · 선 · 띠 · 작은 파일은 빼고 큰 것부터 문서당 3장 · 남은 자리까지, 문서 차례로', () => {
  assert.equal(readable({ bytes: pngSized(1131, 1600) }), true, '포스터');
  assert.equal(readable({ bytes: pngSized(120, 120) }), false, '아이콘');
  assert.equal(readable({ bytes: pngSized(1600, 200) }), false, '띠(짧은 변 300 아래)');
  assert.equal(readable({ bytes: pngSized(1600, 400) }), false, '가늘고 긴 그림(4:1)');
  assert.equal(readable({ bytes: pngSized(800, 600, 4 * 1024) }), false, '작은 파일(20KB 아래)');
  const imgs = [pngSized(120, 120), pngSized(800, 600), pngSized(1600, 1200), pngSized(1600, 200), jpgSized(1131, 1600), pngSized(900, 900)].map((bytes) => ({ bytes }));
  assert.deepEqual(pickDocReads(imgs, 5), [2, 4, 5], '큰 셋(1600×1200 · 1131×1600 · 900×900)을 문서 차례로');
  assert.deepEqual(pickDocReads(imgs, 1), [2], '남은 자리 1');
  assert.deepEqual(pickDocReads(imgs, 0), []);
  assert.equal(DOC_READ.perDoc, 3);
});

test('안내 글: 문서 속 그림은 글자가 있을 만한 그림을 문서당 3장까지 보여 주고 넣기로 고른 것만 읽는다(예전 "AI 가 읽지 않습니다" 없음)', () => {
  const line = docImagesLine({ images: [{ name: 'a.png', type: 'image/png', bytes: pngSized(800, 600) }], skipped: { format: 0, big: 0, many: 0, tiny: 0 } });
  assert.match(line, /^문서 속 그림 1장을 꺼냈습니다. 글자가 있을 만한 그림은 문서당 3장까지 보내기 전에 보여 드리고 넣기로 고른 것만 AI 가 읽고/);
  assert.match(MF_FILES_TEXT.docImages, /^문서 속 그림 가운데 글자가 있을 만한 그림은 문서당 3장까지 보내기 전에 보여 드리고, 넣기로 고른 그림만 AI 가 함께 읽습니다/);
  for (const s of [line, MF_FILES_TEXT.docImages]) assert.doesNotMatch(s, /AI 가 읽지 않|AI 에 보내지 않/);
});

test('PDF 안내 한 줄: 후보 상한을 채워 보지 않은 뒤쪽 수를 지어낸 "넘는 그림 n장" 대신 쪽 수로 알린다(채점 #319 권고 — 큰 PDF 를 끝까지 훑지 않음)', () => {
  const img = { name: 'p1-1.jpg', type: 'image/jpeg' as const, bytes: new Uint8Array(4) };
  const full = { images: Array.from({ length: DOC_IMAGE_LIMITS.count }, () => img), skipped: { format: 0, big: 0, many: 0, tiny: 1 }, pagesLeft: 10 };
  assert.match(pdfImagesLine(full), / 뺀 것: 아주 작은 그림\(기호 · 선\) 1장\. 그림 12장을 채워 뒤 10쪽은 보지 않았습니다\.$/);
  assert.doesNotMatch(pdfImagesLine(full), /넘는 그림/);
  assert.doesNotMatch(pdfImagesLine({ ...full, pagesLeft: undefined }), /보지 않았습니다/);
  assert.doesNotMatch(pdfImagesLine({ ...full, pagesLeft: 0 }), /보지 않았습니다/);
});

test('읽지 못하는 파일은 빈 결과(던지지 않음)', async () => {
  const r = await extractDocImages(new Uint8Array([1, 2, 3]), 'docx');
  assert.equal(r.images.length, 0);
  assert.equal(docImagesLine(r), '문서 속 그림에서 사진 후보로 쓸 그림을 찾지 못했습니다.');
});
