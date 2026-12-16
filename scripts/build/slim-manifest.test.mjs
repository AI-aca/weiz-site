/**
 * 브라우저 묶음의 정물 이미지 목록 줄이기(slim-manifest.mjs) 시험:
 * 이름 · ratio · widths 는 원래 목록과 같고(사진 주소 · srcset · 가로세로가 같음), bytes · source · note · $comment 는 빠진다.
 * 서버 빌드(ssr)와 다른 파일은 손대지 않는다.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import slimManifest, { slimManifestJson } from './slim-manifest.mjs';

const MANIFEST = new URL('../../src/data/image-manifest.json', import.meta.url);
const text = readFileSync(MANIFEST, 'utf8');
const full = JSON.parse(text).images;
const ID = 'C:/repo/src/data/image-manifest.json';

test('이름 · ratio · widths 는 원래 목록과 같고 나머지 칸은 빠진다', () => {
  const slim = JSON.parse(slimManifestJson(text));
  assert.deepEqual(Object.keys(slim), ['images']);
  assert.deepEqual(Object.keys(slim.images), Object.keys(full));
  assert.ok(Object.keys(full).length > 10);
  for (const [name, e] of Object.entries(full)) assert.deepEqual(slim.images[name], { ratio: e.ratio, widths: e.widths }, name);
  // 덜어 낸 만큼(첫 화면 JS 예산 — 원래 약 23KB 글자)
  assert.ok(slimManifestJson(text).length * 4 < text.length, `${slimManifestJson(text).length} / ${text.length}`);
});

test('브라우저 빌드의 image-manifest.json 만 바꾸고, 서버 빌드 · 다른 JSON 은 그대로', () => {
  const p = slimManifest();
  assert.equal(p.enforce, 'pre');
  assert.equal(JSON.parse(p.transform(text, ID, { ssr: false }).code).images['hero-wide']?.bytes, undefined);
  assert.equal(JSON.parse(p.transform(text, ID + '?import', undefined).code).images['hero-wide']?.source, undefined);
  assert.equal(JSON.parse(p.transform(text, 'C:\\repo\\src\\data\\image-manifest.json', {}).code).images['hero-wide']?.note, undefined);
  assert.equal(p.transform(text, ID, { ssr: true }), null);
  assert.equal(p.transform('{"a":1}', 'C:/repo/src/data/visuals.json', {}), null);
});
