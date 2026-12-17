/**
 * 묶음 RN(supabase/role-names.sql)과 저장소 원본(schema.sql + result-entries.sql)을 실제 PostgreSQL(PGlite, PostgreSQL 17)에서 검증한다.
 *   - 원본만 적용한 결과 = 원본 + role-names.sql 적용 결과(함수 넷 본문 md5 같음 · 모두 새 값)
 *   - 옛 저장소 본문(role-names-revert.sql 적용 상태)에서 시작한 DB: 시험 SQL(role-names-test.sql) 123건 mismatches=0
 *   - 운영 옛 본문에서 시작한 DB(위 + 2026-12-18 총괄 읽기 전용 대조 원문 — 시험 SQL 의 "운영 본문 2026-12-18" fixture.
 *     posts_guard · results_guard 가 주석 · 빈 줄 없는 모양): 시험 SQL 123건 mismatches=0
 *   - 알려진 값이 아닌 본문에서 시작하면 묶음 본문의 확인 블록이 55000 으로 멈추는 것도 본다(헛시험 아님).
 * 운영 DB 에는 접속하지 않는다. Supabase 흉내: 역할 anon · authenticated · service_role, auth.users, auth.uid().
 * 실행: node --test supabase/tests/role-names-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const TEST_SQL = read('supabase/tests/role-names-test.sql');
const ROLE_NAMES_SQL = read('supabase/role-names.sql');
const REVERT_SQL = read('supabase/role-names-revert.sql');
const norm = TEST_SQL.replace(/\r\n/g, '\n');
const START = '-- ---- 운영 본문 2026-12-18 시작 ----\n';
const FIXTURE = norm.slice(norm.indexOf(START) + START.length, norm.indexOf('-- ---- 운영 본문 2026-12-18 끝 ----'));
const GUARD_NAMES = ['posts_guard', 'events_guard', 'results_guard', 'result_entries_guard'];
const NEW_MD5 = {
  posts_guard: 'e59ae10e3663a41efe40ad422abae71e',
  events_guard: '6d9c191cacd91450c797726efb169d38',
  results_guard: '60499abef7daa4c84d96ef6f3e392c0b',
  result_entries_guard: '4fc65d6924abc066f1984cd7519cb605',
};

const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_admin nologin;
create schema auth;
create table auth.users (
  id uuid primary key, email text, aud text, role text,
  email_confirmed_at timestamptz, banned_until timestamptz, raw_user_meta_data jsonb, raw_app_meta_data jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', ''), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create schema if not exists extensions;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

/** 저장소 DB 를 만들고 extra 를 실행한 뒤 시험 SQL 의 결과 글(예외)을 돌려준다 */
async function runTest(extra = '') {
  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUB);
    await db.exec(read('supabase/schema.sql'));
    await db.exec(read('supabase/result-entries.sql'));
    if (extra) await db.exec(extra);
    const md5 = async (name) =>
      (await db.query(`select md5(replace(pg_get_functiondef('public.${name}()'::regprocedure), E'\\r', '')) m`)).rows[0].m;
    const before = { posts: await md5('posts_guard'), results: await md5('results_guard') };
    let message = '';
    try {
      await db.exec(TEST_SQL);
    } catch (e) {
      message = String(e.message);
      // 결과는 예외로 오고 거래가 실패한 채 남는다 — 시험 SQL 끝의 rollback 과 같은 일을 한다
      await db.exec('rollback');
    }
    // 시험은 rollback 으로 끝나 아무것도 남기지 않는다
    assert.deepEqual({ posts: await md5('posts_guard'), results: await md5('results_guard') }, before, '시험 뒤 함수가 바뀌었다');
    return message;
  } finally {
    await db.close();
  }
}

async function guardMd5s(db) {
  const out = {};
  for (const name of GUARD_NAMES) {
    out[name] = (await db.query(`select md5(replace(pg_get_functiondef('public.${name}()'::regprocedure), E'\\r', '')) m`)).rows[0].m;
  }
  return out;
}

test('원본(schema.sql + result-entries.sql)만 적용한 결과 = 원본 + role-names.sql 적용 결과(함수 넷 본문 md5 같음 · 모두 새 값)', { timeout: 180_000 }, async () => {
  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUB);
    await db.exec(read('supabase/schema.sql'));
    await db.exec(read('supabase/result-entries.sql'));
    const fromSourceOnly = await guardMd5s(db);
    await db.exec(ROLE_NAMES_SQL);
    const afterRoleNames = await guardMd5s(db);
    assert.deepEqual(fromSourceOnly, afterRoleNames, '원본만 적용한 함수 본문 md5 와 role-names.sql 적용 뒤 md5 가 다름');
    assert.deepEqual(fromSourceOnly, NEW_MD5, '원본만 적용한 함수 본문 md5 가 기대 새 값과 다름');
  } finally {
    await db.close();
  }
});

test('옛 저장소 본문(role-names-revert.sql 적용 상태)에서 시작한 DB: 시험 SQL 전체 mismatches=0', { timeout: 180_000 }, async () => {
  const msg = await runTest(REVERT_SQL);
  assert.match(msg, /^ROLE_NAMES_TEST total=123 mismatches=0$/, msg);
});

test('운영 옛 본문(2026-12-18, 주석 · 빈 줄 없는 posts_guard · results_guard)에서 시작한 DB: 시험 SQL 전체 mismatches=0', { timeout: 180_000 }, async () => {
  assert.equal((FIXTURE.match(/CREATE OR REPLACE FUNCTION public\.\w+\(\)/g) ?? []).length, 2);
  const msg = await runTest(`${REVERT_SQL}\n${FIXTURE}`);
  assert.match(msg, /^ROLE_NAMES_TEST total=123 mismatches=0$/, msg);
});

test('알려진 값이 아닌 본문에서 시작하면 묶음 본문의 확인 블록이 55000 으로 멈춰 시험 SQL 이 통과 글을 내지 않는다(헛시험 아님)', { timeout: 180_000 }, async () => {
  const msg = await runTest(`${REVERT_SQL}\n${FIXTURE.replace('begin\n', 'begin \n')}`);
  assert.doesNotMatch(msg, /ROLE_NAMES_TEST/, msg);
  assert.match(msg, /^함수 본문이 알려진 값과 다릅니다: posts_guard\([0-9a-f]{8}\)\. 아무것도 바꾸지 않고 멈춥니다\.$/, msg);
});
