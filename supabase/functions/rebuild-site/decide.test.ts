/**
 * rebuild-site 판단 규칙 시험. 실행: node --test supabase/functions/rebuild-site/decide.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, safeEqual } from './decide.ts';

const post = (status: string) => ({ id: 1, status });

test('글: 발행 상태가 걸린 변경만 다시 빌드한다', () => {
  assert.equal(decide({ type: 'INSERT', table: 'posts', schema: 'public', record: post('published') }).rebuild, true);
  assert.equal(decide({ type: 'INSERT', table: 'posts', schema: 'public', record: post('draft') }).rebuild, false);
  assert.equal(decide({ type: 'UPDATE', table: 'posts', record: post('published'), old_record: post('draft') }).rebuild, true);
  assert.equal(decide({ type: 'UPDATE', table: 'posts', record: post('draft'), old_record: post('published') }).rebuild, true);
  assert.equal(decide({ type: 'UPDATE', table: 'posts', record: post('published'), old_record: post('published') }).rebuild, true);
  assert.equal(decide({ type: 'UPDATE', table: 'posts', record: post('draft'), old_record: post('draft') }).rebuild, false);
  assert.equal(decide({ type: 'DELETE', table: 'posts', record: null, old_record: post('published') }).rebuild, true);
  assert.equal(decide({ type: 'DELETE', table: 'posts', record: null, old_record: post('draft') }).rebuild, false);
});

test('센터·설명회·실적은 정적 페이지에 들어가므로 다시 빌드, 그 밖의 표는 하지 않는다', () => {
  assert.equal(decide({ type: 'UPDATE', table: 'centers', record: { id: 'songdo' } }).rebuild, true);
  assert.equal(decide({ type: 'INSERT', table: 'events', record: {} }).rebuild, true);
  assert.equal(decide({ type: 'DELETE', table: 'results', old_record: {} }).rebuild, true);
  assert.equal(decide({ type: 'INSERT', table: 'inquiries', record: {} }).rebuild, false);
  assert.equal(decide({ type: 'UPDATE', table: 'posts', schema: 'storage', record: post('published') }).rebuild, false);
});

test('수동 요청과 알 수 없는 본문', () => {
  assert.equal(decide({ type: 'MANUAL' }).rebuild, true);
  assert.equal(decide({}).rebuild, false);
  assert.equal(decide({ type: 'TRUNCATE', table: 'posts' }).rebuild, false);
});

test('비밀 값 비교', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.equal(safeEqual('', 'a'), false);
});
