/**
 * 글 조회수 묶음 PV(Item 156) — SQL 세 곳이 같은 본문인지, 가짜 응답의 DB 규칙(./db-rules.mjs)이 그 SQL 과 같은지.
 *   supabase/post-views.sql(적용 파일) · supabase/schema.sql(전체) · supabase/tests/post-views-test.sql(무흔적 시험)
 * 검사 규칙 post-views-visitor(scripts/check/rules.mjs)와 화면 연결(글 화면 · 바로 보기 창 · 관리자 목록 · 대시보드)도 본다.
 * 실행: node --test src/lib/admin/__tests__/post-views-sql.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { postViewsRead, rpcCall } from './db-rules.mjs';
import { rules } from '../../../../scripts/check/rules.mjs';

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

// ── 검사 규칙(scripts/check/rules.mjs post-views-visitor)과 화면 연결 ─────────────────────

const src = (p) => readFileSync(new URL(`../../../../${p}`, import.meta.url), 'utf8').replace(/\r/g, '');

test('검사 규칙 post-views-visitor: 방문자 코드의 표 읽기는 잡고, 관리자 · 시험 · 함수 부르기는 통과', () => {
  const rule = rules.find((r) => r.id === 'post-views-visitor');
  assert.ok(rule, 'post-views-visitor 규칙이 없습니다');
  const run = (file, code) => (rule.applies(file) ? rule.check(file, code).length : 0);
  assert.equal(run('src/lib/post-views.ts', "await sb.from('post_views').select('views');"), 1);
  assert.equal(run('src/components/posts/PostArticle.astro', '<script>sb.from( `post_views` )</script>'), 1);
  assert.equal(run('src/components/hub/x.ts', 'a.from("post_views"); b.from("post_views")'), 2);
  assert.equal(run('src/lib/admin/post-views.ts', "supabase.from('post_views').select('post_id,views')"), 0);
  assert.equal(run('src/lib/admin/__tests__/x.e2e.mjs', "sb.from('post_views')"), 0);
  assert.equal(run('src/lib/post-views.ts', "sb.rpc('increment_post_view', { p_post_id: 1 }); // post_views"), 0);
  // 지금 방문자 코드(집계 · 글 화면 · 바로 보기 창)는 표를 읽지 않는다
  for (const f of ['src/lib/post-views.ts', 'src/components/posts/PostArticle.astro', 'src/components/posts/modal.ts']) {
    assert.equal(run(f, src(f)), 0, `${f} 가 post_views 를 읽음`);
  }
});

test('화면 연결: 글 화면(정적 · 대체 주소) · 바로 보기 창은 집계를 부르고, 관리자 목록 · 대시보드는 조회수를 읽는다', () => {
  const article = src('src/components/posts/PostArticle.astro');
  assert.match(article, /data-post-id=\{post \? String\(post\.id\) : undefined\}/, '정적 글 article 에 글 번호');
  assert.match(article, /import\('\.\.\/\.\.\/lib\/post-views'\)\.then\(\s*\(m\) => m\.recordPostView\(id\)/, '집계 조각을 동적 import(첫 화면 JS 밖)');
  assert.match(article, /if \(preview\) return;\n\s*\/\/[^\n]*\n\s*countView\(post\.id\);/, '대체 주소: 미리보기가 끝난 뒤에만');
  assert.match(article, /\[data-mode="static"\]\[data-post-id\]'\);\n\s*if \(staticPost\) countView\(Number\(staticPost\.dataset\.postId\)\);/, '정적 글');
  const modal = src('src/components/posts/modal.ts');
  assert.match(modal, /ui\.body\.replaceChildren\(article\);[\s\S]{0,200}if \(!detail\) recordPostView\(Number\(article\.dataset\.postId\)\);/, '바로 보기 창: 글을 넣은 뒤(안내 글 없는 일정은 글이 아니라 세지 않음)');
  assert.match(modal, /const detail = article\.hasAttribute\('data-event-detail'\);/, '안내 글 없는 일정 판정');
  assert.doesNotMatch(modal.slice(modal.indexOf('function load('), modal.indexOf('function load(') + 1500), /recordPostView/, '미리 받기(load)에서 셈');
  const posts = src('src/lib/admin/screens/posts.ts');
  // 묶음 ER: 같은 자리에서 수정 요청(readEditRequests)도 함께 읽는다
  assert.match(posts, /await Promise\.all\(\[readEventKinds\(page\), readViews\(page\)(, readEditRequests\(page\))?\]\);/);
  assert.match(posts, /viewLine\(row, published\)/);
  const dash = src('src/lib/admin/screens/dashboard.ts');
  assert.match(dash, /readTopViews\(ctx\.supabase, ctx\.scope\)/);
  assert.match(dash, /'조회수 많은 글'/);
  assert.match(dash, /notice\(emptyText\('조회수가 쌓인 글', false\)\)/, '빈 목록 문구는 D8 꼴(dom.ts emptyText)');
});
