/**
 * 묶음 RN 시험 SQL(supabase/tests/role-names-test.sql)을 실제 PostgreSQL(PGlite, PostgreSQL 17 — 브라우저 · Node 용)에서 돌린다.
 *   - 저장소 본문에서 시작한 DB(schema.sql + result-entries.sql)
 *   - 운영 본문에서 시작한 DB(위 + 2026-12-18 총괄 읽기 전용 대조 원문 — 시험 SQL 의 "운영 본문 2026-12-18" fixture.
 *     posts_guard · results_guard 가 주석 · 빈 줄 없는 모양)
 * 두 경우 모두 "ROLE_NAMES_TEST total=N mismatches=0" 이어야 한다(총괄이 운영 DB 에서 시험 SQL 을 그대로 돌려도 통과).
 * 알려진 값이 아닌 본문에서 시작하면 묶음 본문의 확인 블록이 55000 으로 멈추는 것도 본다(헛시험 아님).
 * 운영 DB 에는 접속하지 않는다. Supabase 흉내: 역할 anon · authenticated · service_role, auth.users, auth.uid().
 * 실행: node --test supabase/tests/role-names-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const TEST_SQL = read('supabase/tests/role-names-test.sql');
const norm = TEST_SQL.replace(/\r\n/g, '\n');
const START = '-- ---- 운영 본문 2026-12-18 시작 ----\n';
const FIXTURE = norm.slice(norm.indexOf(START) + START.length, norm.indexOf('-- ---- 운영 본문 2026-12-18 끝 ----'));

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

test('저장소 본문에서 시작한 DB: 시험 SQL 전체 mismatches=0', { timeout: 180_000 }, async () => {
  const msg = await runTest();
  assert.match(msg, /^ROLE_NAMES_TEST total=123 mismatches=0$/, msg);
});

test('운영 본문(2026-12-18, 주석 · 빈 줄 없는 posts_guard · results_guard)에서 시작한 DB: 시험 SQL 전체 mismatches=0', { timeout: 180_000 }, async () => {
  assert.equal((FIXTURE.match(/CREATE OR REPLACE FUNCTION public\.\w+\(\)/g) ?? []).length, 2);
  const msg = await runTest(FIXTURE);
  assert.match(msg, /^ROLE_NAMES_TEST total=123 mismatches=0$/, msg);
});

test('알려진 값이 아닌 본문에서 시작하면 묶음 본문의 확인 블록이 55000 으로 멈춰 시험 SQL 이 통과 글을 내지 않는다(헛시험 아님)', { timeout: 180_000 }, async () => {
  const msg = await runTest(FIXTURE.replace('begin\n', 'begin \n'));
  assert.doesNotMatch(msg, /ROLE_NAMES_TEST/, msg);
  assert.match(msg, /^함수 본문이 알려진 값과 다릅니다: posts_guard\([0-9a-f]{8}\)\. 아무것도 바꾸지 않고 멈춥니다\.$/, msg);
});
