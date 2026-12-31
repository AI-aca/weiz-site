/**
 * 흰 사진 판정(src/lib/white-photo.ts, 2026-12-31) — 새하얀 포스터만 걸리고 기본 사진은 하나도 걸리지 않는다.
 * 실행: node --test src/lib/__tests__/white-photo.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { isWhitePhoto, WHITE_H, WHITE_W, whiteShare } from '../white-photo.ts';

const file = (rel: string) => fileURLToPath(new URL(`../../../${rel}`, import.meta.url));
const tiny = (src: string | Buffer) => sharp(src).resize(WHITE_W, WHITE_H, { fit: 'cover' }).flatten({ background: '#ffffff' }).toColourspace('srgb').raw().toBuffer();
const svg = (inner: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600">${inner}</svg>`);

test('공지 · 입시정보 기본 사진은 하나도 걸리지 않는다(보통 사진의 덮개는 바뀌지 않음)', async () => {
  const { photos } = JSON.parse(readFileSync(file('src/data/visuals.json'), 'utf8')).postDefaults as { photos: Record<string, string[]> };
  const names = Object.values(photos).flat();
  assert.ok(names.length >= 25);
  for (const name of names) {
    const share = whiteShare(await tiny(file(`public/img/${name}-900.webp`)), 3);
    assert.ok(share <= 0.05, `${name}: 거의 흰 점 ${(share * 100).toFixed(1)}% (10% 부터 진한 덮개)`);
  }
});

test('새하얀 그림 · 흰 바탕 포스터 · 투명 그림은 걸리고, 회색 · 어두운 그림은 걸리지 않는다', async () => {
  const lines = '<path d="M80 180h740M80 260h600M80 340h680M80 420h520M80 500h700" stroke="#222" stroke-width="22"/>';
  assert.ok(isWhitePhoto(await tiny(svg('<rect width="900" height="600" fill="#fff"/>')), 3), '흰 그림');
  assert.ok(isWhitePhoto(await tiny(svg(`<rect width="900" height="600" fill="#fff"/><rect width="900" height="90" fill="#f5c518"/>${lines}`)), 3), '흰 포스터');
  assert.ok(isWhitePhoto(await tiny(svg(lines)), 3), '투명 바탕');
  assert.ok(!isWhitePhoto(await tiny(svg('<rect width="900" height="600" fill="#d9d9d9"/>')), 3), '회색');
  assert.ok(!isWhitePhoto(await tiny(svg('<rect width="900" height="600" fill="#1e3d6e"/>')), 3), '남색');
  // 글자가 놓이지 않는 위쪽만 흰 사진
  assert.ok(!isWhitePhoto(await tiny(svg('<rect width="900" height="600" fill="#1e3d6e"/><rect width="900" height="120" fill="#fff"/>')), 3), '위쪽 띠만 흼');
  // RGBA 도 같은 값
  const rgba = await sharp(svg('<rect width="900" height="600" fill="#fff"/>')).resize(WHITE_W, WHITE_H).ensureAlpha().raw().toBuffer();
  assert.equal(whiteShare(rgba, 4), 1);
});
