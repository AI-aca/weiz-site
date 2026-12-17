/**
 * 사진 칸 [바꾸기](editor/photos.ts · photo-swap.ts · format.ts swapRefs): 한 장만 새 파일로 바꾸면 순서 · 설명 · 대표 · 본문 [이미지 n](묶음 줄 포함)은 그대로이고,
 * 옛 파일(원본 + 작은 판)은 저장할 때 지금 규칙(review.ts mediaToRemove)대로 지워지며 새 파일은 지우지 않는다.
 * 실행: node --test src/lib/admin/__tests__/photo-swap.test.ts. 주소는 모두 가짜.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swapCover, swapImage } from '../editor/photo-swap.ts';
import { remapImageRefs, swapRefs } from '../editor/format.ts';
import { mediaToRemove, type MediaSet } from '../review.ts';
import type { PostImage } from '../../posts.ts';

const U = (p: string) => `https://example.test/storage/v1/object/public/media/songdo/posts/2026/${p}`;
const img = (n: number) => ({ url: U(`p${n}.webp`), thumb: U(`p${n}.w800.webp`), alt: `[가짜] 사진 ${n} 설명`, width: 1600, height: 1200 });
const NEW = { url: U('n9.webp'), thumb: U('n9.w800.webp'), width: 1200, height: 1600 };
const BODY = '[가짜] 첫 문단\n\n[이미지 2]\n\n[가짜] 단계 사진\n\n[이미지 2 3]\n\n[이미지 1]';

/** photos.ts swap() 과 같은 차례: 2번 사진(0부터 1)을 새 파일로 */
function swapSecond(images: PostImage[] = [img(1), img(2), img(3)], cover: string | null = img(1).url) {
  const before = images.map((i) => i.url);
  const old = images[1];
  const next = images.map((i, k) => (k === 1 ? swapImage(i, NEW) : i));
  return { old, images: next, cover: swapCover(cover, old.url, NEW.url), refsBefore: swapRefs(before, old.url, NEW.url), after: next.map((i) => i.url) };
}

test('바꾸기 뒤 목록: 그 자리만 새 파일 · 순서 · 설명 그대로, 작은 판 · 크기는 새 것', () => {
  const r = swapSecond();
  assert.deepEqual(r.images.map((i) => i.url), [U('p1.webp'), NEW.url, U('p3.webp')], '순서 · 자리');
  assert.deepEqual(r.images.map((i) => i.alt), ['[가짜] 사진 1 설명', '[가짜] 사진 2 설명', '[가짜] 사진 3 설명'], '설명 그대로');
  assert.deepEqual([r.images[1].thumb, r.images[1].width, r.images[1].height], [NEW.thumb, 1200, 1600]);
  // 새 작은 판이 없으면 옛 작은 판을 들고 가지 않는다(옛 그림이 남아 보이지 않게)
  const noThumb = swapImage(img(2), { url: NEW.url, width: 10, height: 10 });
  assert.equal('thumb' in noThumb, false);
  assert.equal(noThumb.alt, '[가짜] 사진 2 설명');
});

test('바꾸기 뒤 대표: 바꾼 사진이 대표면 새 주소로 따라가고, 다른 사진이 대표면 그대로', () => {
  assert.equal(swapSecond(undefined, img(2).url).cover, NEW.url);
  assert.equal(swapSecond(undefined, img(1).url).cover, img(1).url);
  assert.equal(swapSecond(undefined, null).cover, null);
});

test('바꾸기 뒤 본문: [이미지 2] · 묶음 줄 [이미지 2 3] 번호가 그대로(옛 주소 목록을 넘기면 지워지는 것과 견줌)', () => {
  const r = swapSecond();
  assert.equal(remapImageRefs(BODY, r.refsBefore, r.after), BODY, '번호 그대로');
  // 까닭: 옛 목록을 그대로 넘기면 바꾼 사진이 "빠진" 것으로 보여 줄이 지워지고 번호가 당겨진다
  assert.notEqual(remapImageRefs(BODY, [img(1).url, img(2).url, img(3).url], r.after), BODY);
});

test('지울 파일 고르기: 저장된 옛 파일(원본 + 작은 판)은 mediaToRemove 에 들어가고 새 파일은 들어가지 않는다', () => {
  const original: MediaSet = { cover: img(2).url, images: [img(1), img(2), img(3)], files: [] };
  const r = swapSecond(original.images, original.cover);
  const kept: MediaSet = { cover: r.cover, images: r.images, files: [] };
  const gone = mediaToRemove(original, kept, [NEW.url, NEW.thumb]);
  assert.deepEqual(gone.sort(), [U('p2.w800.webp'), U('p2.webp')].sort(), '옛 원본 + 작은 판만(대표도 따라가서 대표로 남지 않음)');
  assert.ok(!gone.includes(NEW.url) && !gone.includes(NEW.thumb), '새 파일은 남김');
});

test('지울 파일 고르기: 이번에 올리고 저장 안 한 사진을 다시 바꾸면 그 파일도 저장할 때 지운다(fresh) · 마지막 새 파일은 남김', () => {
  const original: MediaSet = { cover: null, images: [img(1)], files: [] };
  const first = { url: U('n1.webp'), thumb: U('n1.w800.webp'), alt: '[가짜] 새 사진', width: 1600, height: 1200 };
  const second = swapImage(first, NEW);
  const kept: MediaSet = { cover: null, images: [img(1), second], files: [] };
  const gone = mediaToRemove(original, kept, [first.url, first.thumb, NEW.url, NEW.thumb]);
  assert.deepEqual(gone.sort(), [first.thumb, first.url].sort());
  assert.equal(second.alt, '[가짜] 새 사진');
});
