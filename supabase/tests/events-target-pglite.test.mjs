/**
 * 묶음 ET(supabase/events-target.sql · 되돌림 · 시험 SQL)를 실제 PostgreSQL(PGlite, PostgreSQL 17)에서 검증한다.
 * 운영 DB 에는 접속하지 않는다.
 * 실행: node --test supabase/tests/events-target-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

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

async function createBaseDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(read('supabase/schema.sql'));
  await db.exec(read('supabase/result-entries.sql'));
  return db;
}

test('적용 전 DB에서 시험 SQL은 실패하고(헛시험 아님), 묶음 ET 적용 · 재실행 뒤에는 전체 mismatches=0, 되돌림까지 안전하다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    const applySql = read('supabase/events-target.sql');
    const revertSql = read('supabase/events-target-revert.sql');
    const testSql = read('supabase/tests/events-target-test.sql');

    // 1) 적용 전에는 시험 SQL이 컬럼 없음 등으로 실패해야 한다(헛시험 방지)
    let beforeMsg = '';
    try {
      await db.exec(testSql);
    } catch (e) {
      beforeMsg = String(e.message);
      await db.exec('rollback');
    }
    assert.doesNotMatch(beforeMsg, /^EVENTS_TARGET_TEST total=\d+ mismatches=0$/, '적용 전 DB에서 시험이 통과하면 안 된다');

    // 2) 적용 1회 + 다시 실행 1회(idempotent)
    await db.exec(applySql);
    await db.exec(applySql);

    // 3) 시험 SQL 실행(끝은 rollback)
    let afterMsg = '';
    try {
      await db.exec(testSql);
    } catch (e) {
      afterMsg = String(e.message);
      await db.exec('rollback');
    }
    assert.match(afterMsg, /^EVENTS_TARGET_TEST total=12 mismatches=0$/, afterMsg);

    // 4) 되돌림 1회 + 다시 실행 1회(idempotent) → 두 칸과 제약 제거 확인
    await db.exec(revertSql);
    await db.exec(revertSql);
    const cols = await db.query(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name in ('target_grades', 'enrolled_only')`,
    );
    assert.equal(cols.rows.length, 0, '되돌림 뒤 두 칸이 남아 있으면 안 된다');

    // 5) 되돌림 뒤 다시 적용해도 통과
    await db.exec(applySql);
    let reapplyMsg = '';
    try {
      await db.exec(testSql);
    } catch (e) {
      reapplyMsg = String(e.message);
      await db.exec('rollback');
    }
    assert.match(reapplyMsg, /^EVENTS_TARGET_TEST total=12 mismatches=0$/, reapplyMsg);
  } finally {
    await db.close();
  }
});
