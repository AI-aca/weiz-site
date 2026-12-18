/** scripts/build/hidden-centers.mjs — 감춘 센터의 공유 미리보기 파일을 빌드 결과에서 빼는지(다듬기 7차 3-6) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dropHiddenCenterFiles, hiddenCenterIds } from './hidden-centers.mjs';

const CENTERS = [
  { id: 'songdo', name: '송도센터' },
  { id: 'sanbon', name: '산본센터' },
];

async function dist(files) {
  const dir = await mkdtemp(path.join(tmpdir(), 'weiz-hidden-build-'));
  for (const rel of files) {
    const full = path.join(dir, ...rel.split('/'));
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, 'x');
  }
  return dir;
}

test('센터 페이지가 없는 센터(감춤)의 /og/<id>.jpg 를 지우고, 보이는 센터 · 기본판은 남긴다', async () => {
  const dir = await dist(['songdo/index.html', 'og/songdo.jpg', 'og/sanbon.jpg', 'og/default.jpg']);
  try {
    assert.deepEqual(await hiddenCenterIds(dir, CENTERS), ['sanbon']);
    assert.deepEqual(await dropHiddenCenterFiles(dir, CENTERS), ['/og/sanbon.jpg']);
    assert.deepEqual((await readdir(path.join(dir, 'og'))).sort(), ['default.jpg', 'songdo.jpg']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('다시 켠 센터(페이지가 있음)는 그대로 · 센터 페이지가 하나도 없는 dist 는 아무것도 지우지 않음', async () => {
  const shown = await dist(['songdo/index.html', 'sanbon/index.html', 'og/sanbon.jpg']);
  const empty = await dist(['index.html', 'og/sanbon.jpg']);
  try {
    assert.deepEqual(await dropHiddenCenterFiles(shown, CENTERS), []);
    assert.deepEqual(await readdir(path.join(shown, 'og')), ['sanbon.jpg']);
    assert.deepEqual(await hiddenCenterIds(empty, CENTERS), []);
    assert.deepEqual(await dropHiddenCenterFiles(empty, CENTERS), []);
  } finally {
    await rm(shown, { recursive: true, force: true });
    await rm(empty, { recursive: true, force: true });
  }
});
