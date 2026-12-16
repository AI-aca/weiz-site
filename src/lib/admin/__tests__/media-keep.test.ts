/**
 * 저장 뒤 보관함 정리(review.ts mediaToRemove · publishedOnce — 지우는 일은 editor/post-form.ts cleanupMedia).
 * 이 사이트 사진은 학생이 찍힌 수업 사진 · 공책 · 명단 그림이다. 학부모가 "사진을 내려 달라"고 해서 글에서 빼면
 * 공개된 적이 있는 글이라도 저장 직후 보관함에서 바로 지운다(남기는 규칙을 다시 넣으면 아래 시험이 실패한다).
 * 실행: node --test src/lib/admin/__tests__/media-keep.test.ts. 주소는 모두 가짜.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mediaToRemove, publishedOnce, type MediaSet } from '../review.ts';

const U = (p: string) => `https://example.test/storage/v1/object/public/media/songdo/posts/2026/${p}`;
const img = (n: number) => ({ url: U(`p${n}.webp`), thumb: U(`p${n}.w800.webp`), alt: '', width: 1600, height: 1200 });
const original: MediaSet = { cover: U('p3.webp'), images: [img(1), img(2)], files: [{ url: U('a.pdf'), name: '[가짜] 안내.pdf' }] };
/** 사진 2 · 대표 이미지 · 첨부를 뺀 글 */
const kept: MediaSet = { cover: null, images: [img(1)], files: [] };
const fresh = [U('n1.webp'), U('n1.w800.webp'), U('n2.webp')];
/** 이번에 올려 글에 넣은 새 사진(n2) */
const keptWithNew: MediaSet = { ...kept, images: [img(1), { ...img(9), url: U('n2.webp'), thumb: null as unknown as string }] };

test('공개 글에서 뺀 사진은 저장 직후 보관함 지우기 요청이 나간다(원본 + 작은 판) — 내려 달라는 요청은 바로 효과가 있어야 함', () => {
  // 공개 여부를 받지 않는다: 공개 글 · 내린 글 · 임시저장 모두 같은 목록
  assert.equal(mediaToRemove.length, 3, '공개 여부로 남기는 인자를 다시 넣지 않는다');
  const gone = mediaToRemove(original, kept, []);
  assert.ok(gone.includes(U('p2.webp')), '뺀 사진 원본');
  assert.ok(gone.includes(U('p2.w800.webp')), '뺀 사진 작은 판');
  assert.ok(gone.includes(U('p3.webp')), '뺀 대표 이미지');
  assert.ok(gone.includes(U('a.pdf')), '뺀 첨부');
  assert.ok(!gone.includes(U('p1.webp')) && !gone.includes(U('p1.w800.webp')), '남은 사진은 지우지 않음');
  assert.deepEqual(gone.sort(), [U('a.pdf'), U('p2.w800.webp'), U('p2.webp'), U('p3.webp')].sort());
});

test('글에 넣지 않은 새 파일도 함께 지우고, 글에 넣은 새 파일은 남긴다', () => {
  assert.deepEqual(mediaToRemove(original, keptWithNew, fresh).sort(), [U('a.pdf'), U('n1.w800.webp'), U('n1.webp'), U('p2.w800.webp'), U('p2.webp'), U('p3.webp')].sort());
  // 새 글(옛 파일 없음)
  assert.deepEqual(mediaToRemove({ cover: null, images: [], files: [] }, keptWithNew, fresh), [U('n1.webp'), U('n1.w800.webp')]);
});

test('대표 이미지가 사진 칸에 남은 사진이면 대표 이미지만 빼도 지우지 않는다', () => {
  const o: MediaSet = { cover: U('p1.webp'), images: [img(1)], files: [] };
  assert.deepEqual(mediaToRemove(o, { cover: null, images: [img(1)], files: [] }, []), []);
});

test('publishedOnce(관리 화면 안내 줄): 지금 공개 · 내렸지만 공개된 적 있음이면 참, 새 글 · 공개된 적 없는 글은 거짓', () => {
  assert.equal(publishedOnce({ status: 'published', published_at: '2026-12-01T00:00:00Z' }), true);
  assert.equal(publishedOnce({ status: 'published', published_at: null }), true);
  assert.equal(publishedOnce({ status: 'draft', published_at: '2026-12-01T00:00:00Z' }), true, '내린 글');
  assert.equal(publishedOnce({ status: 'pending', published_at: '2026-12-01T00:00:00Z' }), true);
  assert.equal(publishedOnce({ status: 'draft', published_at: null }), false);
  assert.equal(publishedOnce({ status: 'pending', published_at: null }), false);
  assert.equal(publishedOnce(null), false, '새 글');
  assert.equal(publishedOnce(undefined), false);
  assert.equal(publishedOnce({ status: 'draft', published_at: '' }), false);
});
