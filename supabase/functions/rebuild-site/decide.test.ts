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

test('센터·설명회·실적 학년도 보기 설정은 정적 페이지에 들어가므로 다시 빌드, 그 밖의 표는 하지 않는다', () => {
  assert.equal(decide({ type: 'UPDATE', table: 'centers', record: { id: 'songdo' } }).rebuild, true);
  assert.equal(decide({ type: 'INSERT', table: 'events', record: {} }).rebuild, true);
  // 학년도 보기 설정(원장님이 켬 · 끔 · 기간 바꿈) — /results/ 기간 버튼이 빌드 값
  assert.equal(decide({ type: 'INSERT', table: 'result_settings', record: { scope: 'all', year_view: true } }).rebuild, true);
  assert.equal(decide({ type: 'UPDATE', table: 'result_settings', record: { scope: 'songdo', year_view: false }, old_record: { scope: 'songdo', year_view: true } }).rebuild, true);
  // 옛 results 표는 빌드가 더 읽지 않는다
  assert.equal(decide({ type: 'DELETE', table: 'results', old_record: {} }).rebuild, false);
  assert.equal(decide({ type: 'INSERT', table: 'inquiries', record: {} }).rebuild, false);
  assert.equal(decide({ type: 'UPDATE', table: 'posts', schema: 'storage', record: post('published') }).rebuild, false);
});

// 실적 줄([가짜] 값). 공개였거나 지금 공개인 변경만 방문자 화면(숫자판 · 목록)을 바꾼다.
const entry = (is_visible: boolean) => ({ id: 'aaaaaaaa-0000-4000-8000-000000000901', center_ids: ['songdo'], masked_name: '가OO나', is_visible });

test('실적 줄: 공개 · 내림 · 공개 줄 고침 · 공개 줄 지움은 다시 빌드, 숨긴 줄끼리의 변경은 하지 않는다', () => {
  const run = (type: string, record: unknown, old_record: unknown) =>
    decide({ type, table: 'result_entries', schema: 'public', record: record as Record<string, unknown> | null, old_record: old_record as Record<string, unknown> | null });
  assert.equal(run('UPDATE', entry(true), entry(false)).rebuild, true, '공개');
  assert.equal(run('UPDATE', entry(false), entry(true)).rebuild, true, '내림');
  assert.equal(run('UPDATE', entry(true), entry(true)).rebuild, true, '공개 줄 고침');
  assert.equal(run('DELETE', null, entry(true)).rebuild, true, '공개 줄 지움');
  assert.equal(run('INSERT', entry(true), null).rebuild, true, '공개로 넣음');
  assert.equal(run('INSERT', entry(false), null).rebuild, false, '숨긴 줄 넣음(운영실 입력)');
  assert.equal(run('UPDATE', entry(false), entry(false)).rebuild, false, '숨긴 줄 고침');
  assert.equal(run('DELETE', null, entry(false)).rebuild, false, '숨긴 줄 지움');
  assert.equal(decide({ type: 'UPDATE', table: 'result_entries', schema: 'storage', record: entry(true) }).rebuild, false);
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
