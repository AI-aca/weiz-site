/**
 * 저장 뒤 보관함 정리(review.ts mediaToRemove · keepsOldMedia — 지우는 일은 editor/post-form.ts cleanupMedia) — 공개된 적이 있는 글의 옛 사진 · 첨부 · 대표 이미지는 남기고,
 * 서버 글에 붙은 적 없는 새 파일 · 공개된 적 없는 글의 옛 파일은 지금처럼 지운다.
 * 실행: node --test src/lib/admin/__tests__/media-keep.test.ts. 주소는 모두 가짜.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepsOldMedia, mediaToRemove, type MediaSet } from '../review.ts';

const U = (p: string) => `https://example.test/storage/v1/object/public/media/songdo/posts/2026/${p}`;
const img = (n: number) => ({ url: U(`p${n}.webp`), thumb: U(`p${n}.w800.webp`), alt: '', width: 1600, height: 1200 });
const original: MediaSet = { cover: U('p1.webp'), images: [img(1), img(2)], files: [{ url: U('a.pdf'), name: '[가짜] 안내.pdf' }] };
/** 사진 2 · 대표 이미지 · 첨부를 뺀 글 */
const kept: MediaSet = { cover: null, images: [img(1)], files: [] };
const fresh = [U('n1.webp'), U('n1.w800.webp'), U('n2.webp')];
/** 이번에 올려 글에 넣은 새 사진(n2) */
const keptWithNew: MediaSet = { ...kept, images: [img(1), { ...img(9), url: U('n2.webp'), thumb: null as unknown as string }] };

test('공개된 적이 있는 글: 글에서 뺀 옛 사진(원본 · 작은 판) · 대표 이미지 · 첨부는 지우지 않고, 글에 넣지 않은 새 파일만 지운다', () => {
  assert.deepEqual(mediaToRemove(original, keptWithNew, fresh, true), [U('n1.webp'), U('n1.w800.webp')]);
  assert.deepEqual(mediaToRemove(original, kept, [], true), []);
});

test('한 번도 공개 안 된 글: 지금처럼 글에서 뺀 옛 파일과 넣지 않은 새 파일을 모두 지운다(대표 이미지가 남은 사진이면 남김)', () => {
  assert.deepEqual(mediaToRemove(original, keptWithNew, fresh, false).sort(), [U('a.pdf'), U('n1.w800.webp'), U('n1.webp'), U('p2.w800.webp'), U('p2.webp')].sort());
  // 대표 이미지(p1)는 사진 칸에 남아 있으므로 지우지 않는다
  assert.ok(!mediaToRemove(original, kept, [], false).includes(U('p1.webp')));
  // 새 글(옛 파일 없음)
  assert.deepEqual(mediaToRemove({ cover: null, images: [], files: [] }, keptWithNew, fresh, false), [U('n1.webp'), U('n1.w800.webp')]);
});

test('keepsOldMedia: 지금 공개 · 내렸지만 공개된 적 있음(published_at)이면 남김, 새 글 · 공개된 적 없는 임시저장 · 확인 대기 · 돌려받은 글은 정리', () => {
  assert.equal(keepsOldMedia({ status: 'published', published_at: '2026-12-01T00:00:00Z' }), true);
  assert.equal(keepsOldMedia({ status: 'published', published_at: null }), true);
  assert.equal(keepsOldMedia({ status: 'draft', published_at: '2026-12-01T00:00:00Z' }), true, '내린 글');
  assert.equal(keepsOldMedia({ status: 'pending', published_at: '2026-12-01T00:00:00Z' }), true, '공개된 적 있는 글을 다시 확인 요청');
  assert.equal(keepsOldMedia({ status: 'draft', published_at: null }), false);
  assert.equal(keepsOldMedia({ status: 'pending', published_at: null }), false);
  assert.equal(keepsOldMedia({ status: 'draft', published_at: null, return_reason: '[가짜] 사유' }), false, '돌려받은 글(공개된 적 없음)');
  assert.equal(keepsOldMedia(null), false, '새 글');
  assert.equal(keepsOldMedia(undefined), false);
  assert.equal(keepsOldMedia({ status: 'draft', published_at: '' }), false);
});
