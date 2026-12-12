/**
 * 캡처 비교(scripts/capture-diff.mjs) 단위 시험 — 하네스 2차 2번 자가 시험 5건.
 * 그림은 메모리에서 sharp 로 만든다(브라우저 · 파일 없음).
 *   node --test scripts/capture-diff.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { captureMatrix, compareImages, FULL_VIEWPORTS, SUB_VIEWPORTS, toMarkdown } from './capture-diff.mjs';

const W = 100;
const H = 80;

/** 단색 RGBA 그림에 paint(data, x, y) 로 화소를 바꿔 PNG 로 */
async function png(paint = () => {}, w = W, h = H) {
  const data = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      data[i] = 240;
      data[i + 1] = 240;
      data[i + 2] = 245;
      data[i + 3] = 255;
      paint(data, x, y, i);
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

test('1. 같은 그림은 그대로(SHA-256 일치)', async () => {
  const a = await png();
  const b = Buffer.from(a);
  const r = await compareImages(a, b);
  assert.equal(r.status, 'unchanged');
  assert.equal(r.diffPixels, 0);
});

test('2. 채널 ±2 미세 흔들림은 허용 오차 안 — 그대로', async () => {
  const a = await png();
  const b = await png((d, x, y, i) => {
    if ((x + y) % 3 === 0) {
      d[i] += 2;
      d[i + 2] -= 2;
    }
  });
  const r = await compareImages(b, a);
  assert.notEqual(r.sha256, undefined);
  assert.equal(r.status, 'unchanged');
  assert.equal(r.diffPixels, 0);
});

test('3. 12×10 영역 색이 바뀌면 changed + 화소 수 · 비율 · 바뀐 영역', async () => {
  const a = await png();
  const b = await png((d, x, y, i) => {
    if (x >= 20 && x < 32 && y >= 30 && y < 40) {
      d[i] = 10;
      d[i + 1] = 30;
      d[i + 2] = 90;
    }
  });
  const r = await compareImages(b, a);
  assert.equal(r.status, 'changed');
  assert.equal(r.diffPixels, 120);
  assert.equal(r.diffRatio, 120 / (W * H));
  assert.deepEqual(r.bbox, { minX: 20, minY: 30, maxX: 31, maxY: 39 });
  const md = toMarkdown({ baseline: { commit: 'abc1234', updatedAt: 'x' }, current: { commit: 'def5678' }, items: [{ id: 'hub-360x640-fold-slide-2', ...r }, { id: 'hub-360x640-bottom', status: 'unchanged' }], baselineDir: 'B', outDir: 'O' });
  assert.match(md, /달라진 장 1장/);
  assert.match(md, /\| hub-360x640-fold-slide-2 \| changed \| 1\.50% \| \(20,30\)-\(31,39\)/);
  assert.doesNotMatch(md, /hub-360x640-bottom/);
});

test('4. 크기가 다르면 size-changed', async () => {
  const r = await compareImages(await png(() => {}, W, H + 20), await png());
  assert.equal(r.status, 'size-changed');
  assert.equal(r.size, `${W}×${H} → ${W}×${H + 20}`);
});

test('5. 기준선에 없으면 added, 이번에 없으면 removed · 찍을 목록은 감춘 센터를 빼고 장면 크기를 고정', async () => {
  const a = await png();
  assert.equal((await compareImages(a, null)).status, 'added');
  assert.equal((await compareImages(null, a)).status, 'removed');
  await assert.rejects(() => compareImages(null, null));
  const routes = [
    { name: 'hub', path: '/' },
    { name: 'center-songdo', center: 'songdo', path: '/songdo/' },
    { name: 'center-sanbon', center: 'sanbon', path: '/sanbon/' },
    { name: 'results', path: '/results/' },
    { name: 'privacy', path: '/privacy/' },
    { name: 'hub-results', path: '/', build: 'fake' },
  ];
  const m = captureMatrix(routes, { hiddenIds: ['sanbon'] });
  assert.deepEqual(m.map((x) => x.name), ['hub', 'center-songdo', 'results']);
  assert.equal(m[0].viewports, FULL_VIEWPORTS);
  assert.equal(m[2].viewports, SUB_VIEWPORTS);
  assert.deepEqual(captureMatrix(routes, { hiddenIds: ['sanbon'], fake: true }).map((x) => x.name), ['hub', 'center-songdo', 'results', 'hub-results']);
  assert.deepEqual(captureMatrix(routes, { only: ['privacy'] }).map((x) => x.name), ['privacy']);
});
