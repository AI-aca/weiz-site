/**
 * 관리자 글 조회수(src/lib/admin/post-views.ts, Item 156) 시험 — 가짜 연결(DB 없음).
 * 목록 문구(공개 글만 · 0회 · 자리 쉼표), 한 번에 읽기(글마다 따로 읽지 않음), 대시보드 조회(센터 범위 · 공개 · 순서 · 5건), 실패 처리.
 * 실행: node --test src/lib/admin/__tests__/post-views.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { TOP_VIEWS, readPostViews, readTopViews, viewsCount, viewsText } from '../post-views.ts';

type Call = [string, ...unknown[]];

/** 부른 차례를 적고, 끝(await)에서 result 를 돌려주는 가짜 조회 사슬 */
function fakeClient(result: { data?: unknown; error?: unknown } | (() => never)) {
  const calls: Call[] = [];
  const chain: Record<string, unknown> = {};
  for (const name of ['from', 'select', 'in', 'eq', 'gt', 'order', 'limit']) {
    chain[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return chain;
    };
  }
  chain.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => {
    try {
      const r = typeof result === 'function' ? result() : result;
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }).then(ok, bad);
    } catch (e) {
      return Promise.reject(e).then(ok, bad);
    }
  };
  return { client: chain as unknown as SupabaseClient, calls };
}

test('목록 문구: 공개 글은 0회도, 임시저장 · 확인 대기는 조회가 쌓였을 때만, 못 읽으면 없음', () => {
  assert.equal(viewsText(12, true), '조회 12회');
  assert.equal(viewsText(0, true), '조회 0회');
  assert.equal(viewsText(1234567, true), '조회 1,234,567회');
  assert.equal(viewsText(0, false), null);
  assert.equal(viewsText(3, false), '조회 3회', '내린 글처럼 공개된 적이 있어 조회가 쌓인 글');
  assert.equal(viewsText(undefined, true), null);
  assert.equal(viewsText(Number.NaN, true), null);
  assert.equal(viewsCount(1000), '조회 1,000회');
});

test('readPostViews: 한 쪽 글 번호를 한 번에(in) 읽고, 줄 없는 글은 빠진다', async () => {
  const { client, calls } = fakeClient({ data: [{ post_id: 31, views: 128 }, { post_id: 33, views: '7' }, { post_id: 'x', views: 1 }, { post_id: 34, views: -1 }] });
  const got = await readPostViews(client, [31, 32, 33, 31, 0, -2, 1.5]);
  assert.deepEqual([...(got ?? new Map())], [[31, 128], [33, 7]]);
  assert.deepEqual(calls, [
    ['from', 'post_views'],
    ['select', 'post_id,views'],
    ['in', 'post_id', [31, 32, 33]],
  ]);
});

test('readPostViews: 글이 없으면 읽지 않고, 실패(표 없음 · 권한) · 던짐이면 null', async () => {
  const empty = fakeClient({ data: [] });
  assert.deepEqual([...((await readPostViews(empty.client, [])) ?? [1])], []);
  assert.deepEqual(empty.calls, [], '글이 없는데 읽음');
  const fail = fakeClient({ error: { code: '42P01', message: 'relation "public.post_views" does not exist' } });
  assert.equal(await readPostViews(fail.client, [1]), null);
  const thrown = fakeClient(() => {
    throw new Error('회선 끊김');
  });
  assert.equal(await readPostViews(thrown.client, [1]), null);
});

test('readTopViews: 공개 글 · 조회 1회 이상 · 많은 순 · 5건, 센터를 고르면 그 센터 글만', async () => {
  const rows = [
    { post_id: 31, views: 128, posts: { id: 31, type: 'notice', center_id: 'songdo', title: '[가짜] 겨울 특강', status: 'published' } },
    { post_id: 41, views: 40, posts: [{ id: 41, type: 'story', center_id: 'songdo', title: '', status: 'published' }] },
    { post_id: 51, views: 9, posts: { id: 51, type: 'admission', center_id: null, title: '[가짜] 입시', status: 'published' } },
    { post_id: 61, views: 3, posts: { id: 61, type: 'unknown', center_id: null, title: 'x', status: 'published' } },
    { post_id: 71, views: 2, posts: null },
  ];
  const scoped = fakeClient({ data: rows });
  const { items, error } = await readTopViews(scoped.client, 'songdo');
  assert.equal(error, null);
  assert.deepEqual(items, [
    { id: 31, type: 'notice', centerId: 'songdo', title: '[가짜] 겨울 특강', views: 128 },
    { id: 41, type: 'story', centerId: 'songdo', title: '(제목 없음)', views: 40 },
    { id: 51, type: 'admission', centerId: null, title: '[가짜] 입시', views: 9 },
  ]);
  assert.deepEqual(scoped.calls, [
    ['from', 'post_views'],
    ['select', 'post_id,views,posts!inner(id,type,center_id,title,status)'],
    ['gt', 'views', 0],
    ['eq', 'posts.status', 'published'],
    ['eq', 'posts.center_id', 'songdo'],
    ['order', 'views', { ascending: false }],
    ['order', 'post_id', { ascending: false }],
    ['limit', TOP_VIEWS],
  ]);
  assert.equal(TOP_VIEWS, 5);

  const all = fakeClient({ data: [] });
  assert.deepEqual((await readTopViews(all.client, null)).items, []);
  assert.ok(!all.calls.some((c) => c[0] === 'eq' && c[1] === 'posts.center_id'), '전체 보기에 센터 조건이 붙음');
});

test('readTopViews: 실패 · 던짐은 error 로(대시보드는 그 칸에만 안내)', async () => {
  const fail = fakeClient({ error: { message: 'permission denied for table post_views' } });
  assert.deepEqual(await readTopViews(fail.client, null), { items: [], error: { message: 'permission denied for table post_views' } });
  const thrown = fakeClient(() => {
    throw new Error('회선 끊김');
  });
  assert.deepEqual(await readTopViews(thrown.client, null), { items: [], error: { message: '회선 끊김' } });
});
