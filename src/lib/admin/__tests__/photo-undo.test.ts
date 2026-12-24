/** 뺀 사진 되돌리기 규칙(DOM 없음) — editor/photo-undo.ts: 어느 것부터 되돌려도 처음 차례 · 본문의 [이미지 N] 자리로 돌아온다 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoUndo, placeOf, restoreBody, syncOrder, type PhotoUndo } from '../editor/photo-undo.ts';
import { remapImageRefs } from '../editor/format.ts';

const BODY = '첫 문단\n\n[이미지 1]\n\n둘째\n\n[이미지 2]\n\n[이미지 3 4]\n\n끝';
/** 사진 칸(photos.ts)이 하는 차례 그대로 흉내낸 것 */
function desk(urls: string[], body: string) {
  const undo: PhotoUndo<null> = createPhotoUndo();
  const s = { urls, body };
  const keep = () => (undo.order = syncOrder(undo.order, s.urls, undo.gone.map((g) => g.key)));
  return {
    s,
    undo,
    drop(url: string) {
      keep();
      const urlsBefore = s.urls;
      const before = s.body;
      s.urls = s.urls.filter((u) => u !== url);
      s.body = remapImageRefs(before, urlsBefore, s.urls);
      undo.gone.push({ key: url, item: null, url, n: urlsBefore.indexOf(url) + 1, cover: false, before, after: s.body, urlsBefore, urlsAfter: s.urls });
    },
    back(url: string) {
      keep();
      const text = restoreBody(undo.gone, undo.gone.findIndex((g) => g.key === url), s.body, s.urls);
      const next = s.urls.slice();
      next.splice(placeOf(undo.order, s.urls, url), 0, url);
      s.body = text ?? remapImageRefs(s.body, s.urls, next);
      s.urls = next;
      return text !== null;
    },
  };
}
const all = ['a', 'b', 'c', 'd'];
const orders = (xs: string[]): string[][] => (xs.length < 2 ? [xs] : xs.flatMap((x) => orders(xs.filter((y) => y !== x)).map((r) => [x, ...r])));

test('세 장을 어떤 차례로 빼고 어떤 차례로 되돌려도 사진 차례와 본문이 처음과 같다', () => {
  for (const out of orders(['a', 'b', 'd'])) {
    for (const back of orders(['a', 'b', 'd'])) {
      const d = desk(all, BODY);
      out.forEach((u) => d.drop(u));
      assert.deepEqual(d.s.urls, ['c']);
      for (const u of back) assert.equal(d.back(u), true);
      assert.deepEqual([d.s.urls, d.s.body], [all, BODY], `${out} → ${back}`);
      assert.equal(d.undo.gone.length, 0);
    }
  }
});

test('뺀 뒤 본문을 고쳤으면 고친 글을 덮지 않고 번호만 맞춘다', () => {
  const d = desk(all, BODY);
  d.drop('a');
  d.drop('b');
  d.s.body += '\n고친 글';
  assert.equal(d.back('a'), false);
  assert.deepEqual(d.s.urls, ['a', 'c', 'd']);
  assert.equal(d.s.body, '첫 문단\n\n\n둘째\n\n\n[이미지 2 3]\n\n끝\n고친 글');
  assert.equal(d.back('b'), false);
  assert.deepEqual(d.s.urls, all);
  assert.match(d.s.body, /\[이미지 3 4\][^]*고친 글$/);
});

test('뺀 뒤 사진 차례를 바꾸거나 새로 올려도 뺀 사진은 앞 사진 뒤로 돌아온다', () => {
  assert.deepEqual(syncOrder(['a', 'b', 'c'], ['c', 'a', 'x'], ['b']), ['c', 'b', 'a', 'x']);
  assert.equal(placeOf(['c', 'b', 'a', 'x'], ['c', 'a', 'x'], 'b'), 1);
  assert.equal(placeOf(['a'], ['a', 'x'], '모르는 사진'), 2);
});
