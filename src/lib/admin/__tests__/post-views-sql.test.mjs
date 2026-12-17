/**
 * 글 조회수 묶음 PV(Item 156) — SQL 세 곳이 같은 본문인지, 가짜 응답의 DB 규칙(./db-rules.mjs)이 그 SQL 과 같은지.
 *   supabase/post-views.sql(적용 파일) · supabase/schema.sql(전체) · supabase/tests/post-views-test.sql(무흔적 시험)
 * 실행: node --test src/lib/admin/__tests__/post-views-sql.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { postViewsRead, rpcCall } from './db-rules.mjs';

const read = (p) => readFileSync(new URL(`../../../../supabase/${p}`, import.meta.url), 'utf8').replace(/\r/g, '');
const PV = read('post-views.sql');
const SCHEMA = read('schema.sql');
const TEST = read('tests/post-views-test.sql');

const between = (s, from, to) => {
  const a = s.indexOf(from);
  const b = s.indexOf(to);
  assert.ok(a >= 0 && b > a, `${from} … ${to} 표시가 없습니다`);
  return s.slice(a, b);
};
const body = (s) => between(s, '-- ---- 묶음 PV 본문 시작 ----', '-- ---- 묶음 PV 본문 끝 ----');
/** 되돌림 본문(post-views.sql 은 주석 "--   " 안에 있다) */
const undo = (s) =>
  between(s, '-- ---- 되돌림 PV 본문 시작 ----', '-- ---- 되돌림 PV 본문 끝 ----')
    .split('\n')
    .map((l) => l.replace(/^--\s{3}/, ''))
    .join('\n');

test('묶음 PV 본문: post-views.sql = schema.sql = 시험 SQL(글자 그대로)', () => {
  assert.equal(body(SCHEMA), body(PV), 'schema.sql 의 PV 본문이 supabase/post-views.sql 과 다릅니다');
  assert.equal(body(TEST), body(PV), 'supabase/tests/post-views-test.sql 의 PV 본문이 supabase/post-views.sql 과 다릅니다');
  assert.equal(undo(TEST), undo(PV), '되돌림 본문이 다릅니다');
});

test('묶음 PV 규칙: 방문자 권한 없음 · 관리자 select 만 · can_manage RLS · 함수는 anon 만 · void · definer · search_path', () => {
  const b = body(PV);
  assert.match(b, /create table if not exists public\.post_views \(\n\s+post_id\s+bigint primary key references public\.posts\(id\) on delete cascade,/);
  assert.match(b, /views\s+bigint not null default 0 check \(views >= 0\)/);
  assert.match(b, /alter table public\.post_views enable row level security;/);
  assert.match(b, /for select to authenticated[\s\S]*public\.can_manage\(p\.center_id\)/);
  assert.match(b, /revoke all on public\.post_views from public, anon, authenticated;\ngrant select on public\.post_views to authenticated;/);
  assert.doesNotMatch(b, /grant (insert|update|delete|all)[^;]*post_views/i, '관리자에게 쓰기 권한');
  assert.match(b, /returns void\nlanguage plpgsql\nsecurity definer\nset search_path = public, pg_temp/);
  assert.match(b, /status = 'published'/);
  assert.match(b, /revoke all on function public\.increment_post_view\(bigint\) from public, anon, authenticated;\ngrant execute on function public\.increment_post_view\(bigint\) to anon;/);
  assert.doesNotMatch(b, /alter table public\.posts\b/, 'posts 에 조회수 칸을 더함');
  assert.doesNotMatch(b, /update public\.posts/, '열람이 posts 를 고침');
  // 시험 SQL 은 commit 없이 rollback(무흔적)
  assert.ok(!/^\s*commit;/m.test(TEST), '시험 SQL 에 commit');
  assert.match(TEST, /raise exception E'POST_VIEWS_TEST total=% mismatches=%/);
  assert.match(TEST.trimEnd(), /rollback;$/);
});

const POSTS = [
  { id: 31, type: 'notice', center_id: 'songdo', title: '[가짜] 송도', status: 'published' },
  { id: 32, type: 'notice', center_id: 'cheongna', title: '[가짜] 청라', status: 'published' },
  { id: 33, type: 'notice', center_id: null, title: '[가짜] 통합', status: 'published' },
  { id: 34, type: 'notice', center_id: 'songdo', title: '[가짜] 임시', status: 'draft' },
  { id: 35, type: 'notice', center_id: 'songdo', title: '[가짜] 대기', status: 'pending' },
];
const OWNER = { id: 'o', role: 'owner', center_id: null };
const MANAGER = { id: 'm', role: 'manager', center_id: 'songdo' };

test('가짜 규칙 increment_post_view: 방문자 · 공개 글만 1 올림, 관리자는 42501(본인 열람 제외)', () => {
  const tables = { posts: POSTS.map((p) => ({ ...p })) };
  const call = (admin, id) => rpcCall({ fn: 'increment_post_view', args: { p_post_id: id }, admin, tables, now: '2026-12-17T00:00:00Z' });
  assert.deepEqual(call(null, 31), { data: null });
  assert.deepEqual(call(null, 31), { data: null });
  for (const id of [34, 35, 999, 0, -1, null]) assert.deepEqual(call(null, id), { data: null });
  assert.deepEqual(tables.post_views.map((r) => [r.post_id, r.views]), [[31, 2]]);
  assert.equal(call(OWNER, 31).error.code, '42501');
  assert.equal(call(MANAGER, 32).error.code, '42501');
  assert.deepEqual(tables.post_views.map((r) => [r.post_id, r.views]), [[31, 2]], '관리자 열람이 셈에 들어감');
});

test('가짜 규칙 post_views 읽기: 방문자 42501 · 총괄 전부 · 센터 관리자 자기 센터만 · in · 잇기 · 순서 · 줄 수', () => {
  const tables = { posts: POSTS, post_views: [{ post_id: 31, views: 5 }, { post_id: 32, views: 50 }, { post_id: 33, views: 9 }, { post_id: 34, views: 1 }] };
  const q = (admin, search) => postViewsRead({ admin, tables, params: new URLSearchParams(search) });
  assert.equal(q(null, 'select=post_id,views').error.code, '42501');
  assert.deepEqual(q(OWNER, 'select=post_id,views&post_id=in.(31,32,33)').data.map((r) => r.post_id), [31, 32, 33]);
  assert.deepEqual(q(MANAGER, 'select=post_id,views&post_id=in.(31,32,33)').data, [{ post_id: 31, views: 5 }]);
  const top = q(OWNER, 'select=post_id,views,posts!inner(id,type,center_id,title,status)&views=gt.0&posts.status=eq.published&order=views.desc,post_id.desc&limit=2').data;
  assert.deepEqual(top, [
    { post_id: 32, views: 50, posts: { id: 32, type: 'notice', center_id: 'cheongna', title: '[가짜] 청라', status: 'published' } },
    { post_id: 33, views: 9, posts: { id: 33, type: 'notice', center_id: null, title: '[가짜] 통합', status: 'published' } },
  ]);
  assert.deepEqual(
    q(OWNER, 'select=post_id,views,posts!inner(id,center_id)&posts.center_id=eq.songdo&order=views.desc').data.map((r) => r.post_id),
    [31, 34],
  );
});
