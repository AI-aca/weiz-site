/**
 * 묶음 CD(supabase/center-closed-days.sql · 되돌림 · 시험 SQL)를 실제 PostgreSQL(PGlite, PostgreSQL 17)에서 검증한다.
 * 운영 DB 에는 접속하지 않는다.
 * 실행: node --test supabase/tests/center-closed-days-pglite.test.mjs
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

const PASS = /^CENTER_CLOSED_DAYS_TEST total=12 mismatches=0$/;

async function runTest(db, sql) {
  try {
    await db.exec(sql);
  } catch (e) {
    await db.exec('rollback').catch(() => {});
    return String(e.message);
  }
  return '';
}

test('묶음 CD: 적용 전 시험은 실패(헛시험 아님) · 적용 · 다시 적용 뒤 12/12 · 되돌림 뒤 칸 · 트리거 없음 · 다시 적용해도 통과', { timeout: 180_000 }, async () => {
  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUB);
    await db.exec(read('supabase/schema.sql'));
    const applySql = read('supabase/center-closed-days.sql');
    const revertSql = read('supabase/center-closed-days-revert.sql');
    const testSql = read('supabase/tests/center-closed-days-test.sql');

    assert.doesNotMatch(await runTest(db, testSql), PASS, '적용 전 DB에서 시험이 통과하면 안 된다');

    await db.exec(applySql);
    await db.exec(applySql);
    const after = await runTest(db, testSql);
    assert.match(after, PASS, after);

    // 관리자가 고른 값은 다시 실행해도 그대로
    await db.exec(`update public.centers set closed_weekdays = '{2}' where id = 'songdo'`);
    await db.exec(applySql);
    const kept = await db.query(`select closed_weekdays from public.centers where id = 'songdo'`);
    assert.deepEqual(kept.rows[0].closed_weekdays, [2]);

    await db.exec(revertSql);
    await db.exec(revertSql);
    const cols = await db.query(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'centers' and column_name = 'closed_weekdays'`);
    assert.equal(cols.rows.length, 0, '되돌림 뒤 칸이 남음');
    const trg = await db.query(`select tgname from pg_trigger where tgname = 'inquiries_closed_day_guard'`);
    assert.equal(trg.rows.length, 0, '되돌림 뒤 트리거가 남음');
    // 되돌린 DB 에서 월요일 예약을 받는다(지금 운영과 같음 — 막기는 화면의 글 읽기)
    await db.exec(`insert into public.inquiries (center_id, kind, preferred_date, student_name, parent_phone, privacy_agreed) values ('songdo', 'test', '2099-01-05', '가짜되돌림', '01000000011', true)`);

    await db.exec(applySql);
    const again = await runTest(db, testSql);
    assert.match(again, PASS, again);
  } finally {
    await db.close();
  }
});
