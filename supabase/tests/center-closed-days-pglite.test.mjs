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

// ── 운영과 같은 차례(묶음 IE · HV · SX 가 있는 DB) 위에서 방문자(anon) · 센터 관리자로(채점 #269 권고 R4) ──

const STORAGE_STUB = `
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects to anon, authenticated, service_role;
`;

/** 운영 DB 와 같은 차례(inquiry-admin-edit-pglite.test.mjs 와 같은 목록) + 묶음 IE */
const SOURCES = [
  'supabase/schema.sql',
  'supabase/result-entries.sql',
  'supabase/ai-write.sql',
  'supabase/ai-extract.sql',
  'supabase/google-auth.sql',
  'supabase/inquiries-delete.sql',
  'supabase/storage-policies.sql',
  'supabase/events-target.sql',
  'supabase/inquiries-hide.sql',
  'supabase/seats-export.sql',
  'supabase/edit-requests.sql',
  'supabase/inquiry-admin-edit.sql',
];

const MANAGER = '00000000-0000-4000-8000-0000006cd001';
const asManager = (sql) => `begin;
  select set_config('request.jwt.claims', '{"sub":"${MANAGER}","role":"authenticated"}', true);
  set local role authenticated;
  ${sql}
  commit;`;
const asVisitor = (sql) => `begin; set local role anon; ${sql} commit;`;
const visit = (date, name, kind = 'test') => asVisitor(`insert into public.inquiries (center_id, kind, preferred_date, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', '${kind}', '${date}', '${name}', '송도초', '초3', '01012345678', true);`);

async function rejects(db, sql, re) {
  await assert.rejects(db.exec(sql), re);
  await db.exec('rollback').catch(() => {});
}

test('묶음 CD: 운영 차례(IE · HV · SX) 위에서 방문자 월요일 거절 · 화요일 받음 · 일요일은 IE 문구 · 관리자 상태 · 이름 고치기 · 숨기기 받음 · 다른 월요일로 옮기기 거절', { timeout: 180_000 }, async () => {
  const db = new PGlite();
  try {
    await db.exec(SUPABASE_STUB + STORAGE_STUB);
    for (const rel of SOURCES) await db.exec(read(rel));
    // 묶음 CD 전에 받은 송도 월요일 예약(지금 운영에 있을 수 있는 줄)
    await db.exec(`insert into public.inquiries (id, center_id, kind, preferred_date, student_name, school, grade, parent_phone, privacy_agreed)
      values ('00000000-0000-4000-8000-0000006cd101', 'songdo', 'test', '2099-01-05', '[가짜]전월', '송도초', '초3', '01012345678', true)`);
    await db.exec(`insert into auth.users (id, email) values ('${MANAGER}', 'cd-manager@example.invalid');
      insert into public.admins (id, name, role, center_id, is_active) values ('${MANAGER}', '[가짜]송도', 'manager', 'songdo', true);`);

    await db.exec(read('supabase/center-closed-days.sql'));
    // 처음 값은 다섯 센터 모두 {}(정기 휴무 없음 — 원장님 확정 2026-12-19)
    const seeds = await db.query(`select id, closed_weekdays from public.centers where id in ('songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon') order by id`);
    assert.deepEqual(seeds.rows.map((r) => [r.id, r.closed_weekdays]), [['baegot', []], ['cheongna', []], ['gimpo', []], ['sanbon', []], ['songdo', []]]);
    // 시험 자료(운영 값 아님): 막기 동작을 보려고 송도에 월요일 휴무를 골랐다고 친다
    await db.exec(`update public.centers set closed_weekdays = '{1}' where id = 'songdo'`);

    // 방문자: 송도 월요일 거절(정기 휴무 문구) · 화요일 받음 · 일요일은 이 묶음이 보지 않음(방문자 일요일은 양식이 막는다 — 지금 운영과 같음)
    await rejects(db, visit('2099-01-05', '[가짜]방문월'), /송도센터은\(는\) 월요일 정기휴무입니다/);
    await db.exec(visit('2099-01-06', '[가짜]방문화'));
    await db.exec(visit('2099-01-04', '[가짜]방문일'));
    let r = await db.query(`select student_name from public.inquiries where student_name like '[가짜]방문%' order by student_name`);
    assert.deepEqual(r.rows.map((x) => x.student_name), ['[가짜]방문일', '[가짜]방문화']);

    // 센터 관리자: 전에 받은 월요일 예약의 상태 · 메모 · 이름 고치기 · 숨기기는 받는다(날짜를 바꾸지 않음)
    const old = '00000000-0000-4000-8000-0000006cd101';
    await db.exec(asManager(`update public.inquiries set status = 'contacted', admin_memo = '[가짜] 전화함' where id = '${old}';`));
    await db.exec(asManager(`select public.inquiry_admin_update('${old}', '{"student_name":"[가짜]전월고침"}'::jsonb);`));
    await db.exec(asManager(`update public.inquiries set hidden_at = now() where id = '${old}';`));
    r = await db.query(`select status, student_name, hidden_at is not null as hidden, hidden_by from public.inquiries where id = '${old}'`);
    assert.deepEqual(r.rows[0], { status: 'contacted', student_name: '[가짜]전월고침', hidden: true, hidden_by: MANAGER });

    // 센터 관리자: 다른 월요일로 옮기기 · 월요일로 직접 넣기는 거절, 화요일로 옮기기는 받음
    await rejects(db, asManager(`select public.inquiry_admin_update('${old}', '{"preferred_date":"2099-01-12"}'::jsonb);`), /월요일 정기휴무입니다/);
    await rejects(
      db,
      asManager(`select public.inquiry_admin_create('{"center_id":"songdo","kind":"consult","method":"phone","preferred_date":"2099-01-12","preferred_time":"평일 14:00–16:00","student_name":"[가짜]넣기월","school":"송도초","grade":"초3","parent_phone":"01012345678","privacy_verbal":true}'::jsonb);`),
      /월요일 정기휴무입니다/,
    );
    // 관리자 일요일은 IE 의 일요일 문구(휴무 검사가 먼저 돌아도 일요일은 넘긴다)
    await rejects(db, asManager(`select public.inquiry_admin_update('${old}', '{"preferred_date":"2099-01-11"}'::jsonb);`), /일요일은 예약을 받지 않습니다/);
    await db.exec(asManager(`select public.inquiry_admin_update('${old}', '{"preferred_date":"2099-01-13"}'::jsonb);`));
    r = await db.query(`select preferred_date::text as d from public.inquiries where id = '${old}'`);
    assert.equal(r.rows[0].d, '2099-01-13');

    // 방문자는 휴무 칸을 고칠 수 없다(centers 고치기 정책 그대로)
    await db.exec(asVisitor(`update public.centers set closed_weekdays = '{}' where id = 'songdo';`)).catch(() => db.exec('rollback').catch(() => {}));
    r = await db.query(`select closed_weekdays from public.centers where id = 'songdo'`);
    assert.deepEqual(r.rows[0].closed_weekdays, [1]);
  } finally {
    await db.close();
  }
});
