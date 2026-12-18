/**
 * 관리자 글 목록 찾기 조건(src/lib/admin/post-find.ts, 운영 점검 1차 Item 166 가-9) 시험.
 * 실행: node --test src/lib/admin/__tests__/post-find.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { POST_FIND_WORDS, postFindFilter, postFindWords } from '../post-find.ts';

test('낱말마다 제목 · 요약 · 본문 가운데 하나, 낱말끼리는 모두', () => {
  assert.equal(postFindFilter('겨울방학'), 'and(or(title.ilike.*겨울방학*,summary.ilike.*겨울방학*,body.ilike.*겨울방학*))');
  assert.equal(
    postFindFilter(' 겨울  특강 '),
    'and(or(title.ilike.*겨울*,summary.ilike.*겨울*,body.ilike.*겨울*),or(title.ilike.*특강*,summary.ilike.*특강*,body.ilike.*특강*))',
  );
});

test('PostgREST · LIKE 특수 글자는 조건을 깨지 않게 공백으로, 빈 말이면 조건 없음', () => {
  assert.deepEqual(postFindWords('행사(100%), a_b*c."d":e\\f'), ['행사', '100', 'a', 'b', 'c', 'd', 'e', 'f'].slice(0, POST_FIND_WORDS));
  assert.equal(postFindFilter('%%,()'), null);
  assert.equal(postFindFilter(''), null);
});
