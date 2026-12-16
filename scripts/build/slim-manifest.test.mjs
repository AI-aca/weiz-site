/**
 * 브라우저 묶음의 정물 이미지 목록 줄이기(slim-manifest.mjs) 시험:
 * 이름 · ratio · widths 는 원래 목록과 같고(사진 주소 · srcset · 가로세로가 같음), bytes · source · note · $comment 는 빠진다.
 * 서버 빌드(ssr)와 다른 파일은 손대지 않는다.
 * 방어선: 브라우저 빌드가 목록을 한 번도 줄이지 않고 끝나면(파일 이름이 바뀜) 빌드를 멈춘다.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import slimManifest, { NOT_SLIMMED, slimManifestJson } from './slim-manifest.mjs';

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

/** Vite 환경 API 의 한 빌드(client · ssr)를 흉내 낸다: buildStart → transform(들) → buildEnd */
function build(p, { env = 'client', command = 'build', ids = [ID] } = {}) {
  const ctx = {
    environment: { name: env, config: { consumer: env === 'client' ? 'client' : 'server' } },
    error(m) {
      throw new Error(m);
    },
  };
  p.configResolved({ command, build: {} });
  p.buildStart.call(ctx);
  for (const id of ids) p.transform.call(ctx, text, id, { ssr: env !== 'client' });
  p.buildEnd.call(ctx);
}

test('방어선: 목록 파일 이름이 바뀌어 브라우저 빌드가 한 번도 줄이지 않으면 빌드를 멈춘다', () => {
  // 일부러 이름을 바꾼 목록(image-manifest-v2.json) — 예전에는 조용히 통과하고 첫 화면 JS 만 늘었다
  assert.throws(() => build(slimManifest(), { ids: ['C:/repo/src/data/image-manifest-v2.json', 'C:/repo/src/lib/images.ts'] }), (e) => e.message === NOT_SLIMMED);
  assert.throws(() => build(slimManifest(), { ids: [] }), (e) => e.message === NOT_SLIMMED);
  // 맞는 이름이면 통과
  assert.doesNotThrow(() => build(slimManifest()));
  // 서버 빌드 · 개발 서버는 보지 않는다
  assert.doesNotThrow(() => build(slimManifest(), { env: 'ssr', ids: [] }));
  assert.doesNotThrow(() => build(slimManifest(), { env: 'prerender', ids: [] }));
  assert.doesNotThrow(() => build(slimManifest(), { command: 'serve', ids: [] }));
  // 같은 플러그인을 쓰는 환경마다 따로 센다(ssr 이 먼저 줄인 수로 client 를 넘기지 않음)
  const p = slimManifest();
  build(p);
  assert.throws(() => build(p, { ids: [] }), (e) => e.message === NOT_SLIMMED, '앞 빌드의 수가 남아 다음 브라우저 빌드를 넘김');
  // 빌드가 이미 다른 오류로 멈췄으면 덧붙이지 않는다
  const q = slimManifest();
  q.configResolved({ command: 'build', build: {} });
  const ctx = { environment: { name: 'client', config: { consumer: 'client' } }, error: (m) => assert.fail(m) };
  q.buildStart.call(ctx);
  q.buildEnd.call(ctx, new Error('앞선 오류'));
});

test('방어선: 브라우저 코드(src/lib/images.ts)가 읽는 목록 파일이 실제로 있고 플러그인이 그 경로를 줄인다', () => {
  const images = readFileSync(new URL('../../src/lib/images.ts', import.meta.url), 'utf8');
  const m = /from '([^']*image-manifest[^']*\.json)'/.exec(images);
  assert.ok(m, 'src/lib/images.ts 에서 image-manifest JSON import 를 못 찾음 — 이름이 바뀌면 slim-manifest.mjs 도 같이');
  const file = fileURLToPath(new URL(m[1], new URL('../../src/lib/images.ts', import.meta.url)));
  assert.ok(existsSync(file), file);
  assert.notEqual(slimManifest().transform(text, file, {}), null, `플러그인이 ${file} 를 줄이지 않음`);
});
