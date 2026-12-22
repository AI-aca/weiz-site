/**
 * 그림 막이(drawn.mjs — 채점 #320 −1) 시험. 네트워크 · 키 없음, 임시 폴더만.
 * 실행: node --test scripts/make-from-trial/drawn.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DRAWN_PIC_SHA256, DRAWN_ROOTS, DRAWN_SHA256, drawnGuard, IMAGE_TYPES, sha256 } from './drawn.mjs';

test('고정 목록: 열쇠는 고정 폴더 이름/폴더 안 경로, 값은 sha256 64자 — 저장소 폴더는 고정 폴더가 아니다', () => {
  for (const [k, v] of Object.entries(DRAWN_SHA256)) {
    assert.ok(Object.keys(DRAWN_ROOTS).includes(k.split('/')[0]), k);
    assert.match(v, /^[0-9a-f]{64}$/, k);
  }
  for (const v of DRAWN_PIC_SHA256) assert.match(v, /^[0-9a-f]{64}$/);
  const repo = path.resolve(import.meta.dirname, '../..');
  for (const p of Object.values(DRAWN_ROOTS)) assert.equal(path.resolve(p).toLowerCase().startsWith(repo.toLowerCase()), false, p);
  assert.deepEqual([...IMAGE_TYPES].sort(), ['jpeg', 'jpg', 'pdf', 'png', 'scanpdf', 'webp']);
});

test('막이: 폴더 밖 경로(.. · 절대 경로)는 목록에 같은 값이 있어도 거절, 문서 속 그림은 목록에 있는 바이트만', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'mft-drawn-'));
  const bytes = new TextEncoder().encode('[가짜] 그림 바이트');
  const g = drawnGuard({ root: dir, roots: { t: dir }, files: { 't/files/a.png': sha256(bytes), 't/../x.png': sha256(bytes) }, pics: [sha256(bytes)] });
  assert.equal(g.root, 't');
  assert.doesNotThrow(() => g.file('files/a.png', bytes));
  assert.doesNotThrow(() => g.file('files\\a.png', bytes), '윈도 구분자도 같은 열쇠');
  assert.throws(() => g.file('../x.png', bytes), /묶음 폴더 밖/);
  assert.throws(() => g.file('files/../../x.png', bytes), /묶음 폴더 밖/);
  assert.throws(() => g.file('/files/a.png', bytes), /묶음 폴더 밖/);
  assert.throws(() => g.file('files/a.png', new Uint8Array([1, 2, 3])), /sha256 이 고정 목록과 다릅니다/);
  assert.equal(g.pic(bytes), true);
  assert.equal(g.pic(new Uint8Array([1])), false);
  // 고정 폴더가 아니면 무엇이든 거절
  const other = drawnGuard({ root: path.join(dir, 'files'), roots: { t: dir }, files: { 't/files/a.png': sha256(bytes) } });
  assert.equal(other.root, null);
  assert.throws(() => other.file('a.png', bytes), /고정 폴더/);
});
