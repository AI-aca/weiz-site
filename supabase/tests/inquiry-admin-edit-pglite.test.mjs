/**
 * 묶음 IE(supabase/inquiry-admin-edit.sql · 되돌림 · 시험 SQL — 예약 내용 고치기 · 관리자 직접 예약 넣기)를 실제 PostgreSQL(PGlite)에서 검증한다.
 *   - 운영 DB 와 같은 차례(schema.sql 위에 GA · ID · ET · HV · SX · ER) 위에서 시험 SQL 전체 mismatches=0 — 묶음 MC 전 · 뒤 두 번(같은 total)
 *   - 묶음 본문을 빼고 시험 SQL 을 돌리면(고치기 전 코드) 떨어진다 — 헛시험 아님
 *   - 적용 두 번 · 되돌림 두 번 · 다시 적용, 관리자가 넣은 예약이 있으면 되돌림이 55000 으로 멈춤, 되돌린 가드는 SX 본문 글자 그대로
 *   - 급히 멈추기(머리말 구문 — 함수 넷만 지움): 칸 · 기록 · 트리거는 남고 방문자 신청은 SX 처럼, 다시 적용하면 돌아옴
 * 운영 DB 에는 접속하지 않는다.
 * 실행: node --test supabase/tests/inquiry-admin-edit-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const path = (rel) => new URL(`../../${rel}`, import.meta.url);
// Windows 새 체크아웃(core.autocrlf)은 CRLF — 잘라 내기 · 줄 맞추기가 같게 LF 로
const read = (rel) => readFileSync(path(rel), 'utf8').replace(/\r\n/g, '\n');
const between = (text, start, end, label) => {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, `${label}: 표시 줄(${start.trim()} … ${end.trim()})이 없다`);
  return text.slice(i + start.length, j);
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

/** 운영 DB 와 같은 차례(운영 적용된 묶음까지). 묶음 MC 는 따로 더한다 */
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
].filter((rel) => existsSync(path(rel)));

const APPLY = read('supabase/inquiry-admin-edit.sql');
const REVERT_FILE = read('supabase/inquiry-admin-edit-revert.sql');
const TEST = read('supabase/tests/inquiry-admin-edit-test.sql');
const SX = read('supabase/seats-export.sql');
const BODY = between(APPLY, '-- ---- 묶음 IE 본문 시작 ----\n', '-- ---- 묶음 IE 본문 끝 ----', 'inquiry-admin-edit.sql');
const REVERT = between(REVERT_FILE, '-- ---- 되돌림 IE 본문 시작 ----\n', '-- ---- 되돌림 IE 본문 끝 ----', 'inquiry-admin-edit-revert.sql');
const TOTAL = 91;
const PASS = new RegExp(`^INQUIRY_ADMIN_EDIT_TEST total=${TOTAL} mismatches=0$`);
const GUARD_MD5 = `select md5(replace(pg_get_functiondef('public.inquiries_event_guard()'::regprocedure), E'\\r', '')) as m`;

async function createBaseDb({ multi = false } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const rel of SOURCES) await db.exec(read(rel));
  if (multi) await db.exec(read('supabase/multi-center.sql'));
  return db;
}

/** 결과를 예외로 돌려주는 시험 SQL 을 돌려 그 글을 받는다 */
async function runTest(db, sql) {
  try {
    await db.exec(sql);
  } catch (e) {
    await db.exec('rollback').catch(() => {});
    return String(e.message);
  }
  return '(예외 없음)';
}

test('시험 SQL 의 본문 · 되돌림 본문이 적용 파일 · 되돌림 파일과 글자 그대로 같다 · 머리말의 건수', () => {
  for (const [s, e] of [
    ['-- ---- 묶음 IE 본문 시작 ----\n', '-- ---- 묶음 IE 본문 끝 ----'],
    ['-- ---- 묶음 IE 본문 다시 시작 ----\n', '-- ---- 묶음 IE 본문 다시 끝 ----'],
    ['-- ---- 묶음 IE 본문 마지막 시작 ----\n', '-- ---- 묶음 IE 본문 마지막 끝 ----'],
  ]) {
    assert.equal(between(TEST, s, e, 'inquiry-admin-edit-test.sql'), BODY, s.trim());
  }
  assert.equal(between(TEST, '-- ---- 되돌림 IE 본문 시작 ----\n', '-- ---- 되돌림 IE 본문 끝 ----', '시험 되돌림'), REVERT);
  assert.ok(APPLY.includes('** 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인'));
  assert.ok(APPLY.includes(`"INQUIRY_ADMIN_EDIT_TEST total=${TOTAL} mismatches=0"`), '머리말의 시험 건수가 이 시험과 같다');
});

test('되돌림의 신청 가드는 묶음 SX(seats-export.sql SX-4) 본문 글자 그대로', () => {
  const sxGuard = SX.slice(SX.indexOf('create or replace function public.inquiries_event_guard()'), SX.indexOf('-- SX-4b')).trimEnd();
  assert.ok(sxGuard.length > 500);
  assert.ok(REVERT.includes(sxGuard));
});

test('보안 조각: 관리자 함수는 부른 사람 권한(RLS 그대로) · 방문자 권한 없음 · 트리거 함수 권한 회수 · 정책 그대로', () => {
  assert.match(BODY, /function public\.inquiry_admin_update\([^)]*\) returns jsonb\nlanguage plpgsql security invoker/);
  assert.match(BODY, /function public\.inquiry_admin_create\([^)]*\) returns uuid\nlanguage plpgsql security invoker/);
  for (const fn of ['inquiries_entry_stamp()', 'inquiries_event_guard()', 'inquiries_event_move()']) {
    assert.ok(BODY.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), fn);
  }
  for (const fn of ['inquiry_admin_update(uuid, jsonb, boolean)', 'inquiry_admin_create(jsonb, boolean)', 'inquiry_admin_ready()', 'inquiry_admin_check(text, jsonb, boolean)']) {
    assert.ok(BODY.includes(`revoke all on function public.${fn} from public, anon;`), fn);
    assert.ok(BODY.includes(`grant execute on function public.${fn} to authenticated;`), fn);
  }
  assert.equal(/grant [^;]*\bto anon\b/.test(BODY), false, '방문자에게 새 권한을 주지 않는다');
  assert.equal(/create policy|drop policy/.test(BODY), false, 'RLS 정책은 바꾸지 않는다');
  assert.equal(/create or replace function public\.(can_manage|is_owner|audit_log_write|audit_row_change|event_seat_count|events_seats|inquiries_seats_restore)\(/.test(BODY), false);
  assert.equal((BODY.match(/security definer set search_path = public as/g) ?? []).length, 0, 'security definer 함수는 모두 pg_temp 를 붙인다');
  assert.ok(BODY.includes('from public.events where id in (old.event_id, new.event_id) order by id for update;'), '옮기기는 두 일정 줄을 id 순서로 잠근다');
});

test('적용 전 DB 에서는 시험이 떨어진다(헛시험 아님): 본문 없이 시험 부분만 돌리면 통과하지 않는다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    const head = TEST.slice(0, TEST.indexOf('-- ===== 묶음 IE 적용(거래 안에서만'));
    const tests = TEST.slice(TEST.indexOf('-- ===== 1xx 칸 · 권한'), TEST.indexOf('-- ===== 9xx 되돌림'));
    const tail = TEST.slice(TEST.indexOf('-- ===== 결과('));
    const msg = await runTest(db, `${head}${tests}${tail}`);
    assert.doesNotMatch(msg, /mismatches=0$/, msg.slice(0, 400));
  } finally {
    await db.close();
  }
});

for (const multi of [false, true]) {
  test(`시험 SQL 전체(적용 · 다시 적용 · 시험 · 되돌림 · 다시 적용)가 모두 맞다 — 묶음 MC ${multi ? '뒤' : '전'}`, { timeout: 240_000 }, async () => {
    const db = await createBaseDb({ multi });
    try {
      const msg = await runTest(db, TEST);
      assert.match(msg, PASS, msg);
      // 시험은 아무것도 남기지 않는다
      const cols = await db.query(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'inquiries' and column_name = 'privacy_method'`);
      assert.equal(cols.rows.length, 0);
    } finally {
      await db.close();
    }
  });
}

test('적용 두 번 · 되돌림(관리자가 넣은 예약이 있으면 멈춤) · 되돌림 두 번 · 다시 적용', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    const sxMd5 = (await db.query(GUARD_MD5)).rows[0].m;
    await db.exec(APPLY);
    await db.exec(APPLY);
    let r = await db.query(`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = 'inquiries' and column_name in ('entered_by', 'entered_by_name', 'privacy_method')`);
    assert.equal(r.rows[0].n, 3);
    // 관리자가 넣은 예약 한 건(동의 방법 구두 안내)
    await db.exec(`
      insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000006f0001', 'ie-file@example.invalid');
      insert into public.admins (id, name, role, center_id, is_active) values ('00000000-0000-4000-8000-0000006f0001', '[가짜]송도', 'manager', 'songdo', true);
      begin;
      select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006f0001","role":"authenticated"}', true);
      set local role authenticated;
      select public.inquiry_admin_create('{"center_id":"songdo","kind":"consult","method":"phone","preferred_date":"2030-01-07","preferred_time":"평일 14:00–16:00","student_name":"[가짜]파일","school":"송도초","grade":"초3","parent_phone":"01012345678","privacy_verbal":true}'::jsonb);
      commit;
    `);
    r = await db.query(`select privacy_method, entered_by_name from public.inquiries where student_name = '[가짜]파일'`);
    assert.deepEqual(r.rows[0], { privacy_method: 'verbal', entered_by_name: '[가짜]송도' });
    await assert.rejects(db.exec(REVERT_FILE), /관리자가 직접 넣은 예약이 남아 있어/);
    await db.exec('rollback').catch(() => {});
    r = await db.query(`select count(*)::int as n from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_entry_stamp'`);
    assert.equal(r.rows[0].n, 1, '멈춘 되돌림은 아무것도 바꾸지 않는다');
    await db.exec(`delete from public.inquiries where student_name = '[가짜]파일'`);
    await db.exec(REVERT_FILE);
    await db.exec(REVERT_FILE);
    r = await db.query(`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = 'inquiries' and column_name in ('entered_by', 'entered_by_name', 'privacy_method')`);
    assert.equal(r.rows[0].n, 0);
    assert.equal((await db.query(GUARD_MD5)).rows[0].m, sxMd5, '되돌린 가드는 SX 와 같은 md5');
    await db.exec(APPLY);
    r = await db.query(`select count(*)::int as n from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname in ('inquiries_entry_stamp', 'inquiries_event_move')`);
    assert.equal(r.rows[0].n, 2);
  } finally {
    await db.close();
  }
});

test('급히 멈추기(머리말의 함수 넷만 지우기): 칸 · 기록 · 트리거는 남고, 방문자 신청은 SX 처럼 · 다시 적용하면 돌아옴', { timeout: 180_000 }, async () => {
  const m = APPLY.match(/--     (begin; drop function[\s\S]*?notify pgrst, 'reload schema';)/);
  assert.ok(m, '머리말에 급히 멈추는 구문이 있다');
  const STOP = m[1].replace(/\n--\s+/g, ' ');
  const FNS = ['inquiry_admin_create(jsonb, boolean)', 'inquiry_admin_update(uuid, jsonb, boolean)', 'inquiry_admin_ready()', 'inquiry_admin_check(text, jsonb, boolean)'];
  const fnCount = async () => (await db.query(`select ${FNS.map((f) => `(to_regprocedure('public.${f}') is not null)::int`).join(' + ')} as n`)).rows[0].n;
  const db = await createBaseDb();
  try {
    await db.exec(APPLY);
    const ieMd5 = (await db.query(GUARD_MD5)).rows[0].m;
    await db.exec(`
      insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000006f0002', 'ie-stop@example.invalid');
      insert into public.admins (id, name, role, center_id, is_active) values ('00000000-0000-4000-8000-0000006f0002', '[가짜]송도', 'manager', 'songdo', true);
      insert into public.events (id, center_id, title, event_at, apply_until, status, capacity, is_closed) values
        ('00000000-0000-4000-8000-0000006fe001', 'songdo', '[가짜]급히 멈춘 뒤 정원 2', now() + interval '30 days', null, 'published', 2, false);
      begin;
      select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006f0002","role":"authenticated"}', true);
      set local role authenticated;
      select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006fe001","student_name":"[가짜]멈춤전","school":"송도초","grade":"초3","parent_phone":"01012345678","privacy_verbal":true}'::jsonb);
      commit;
    `);
    assert.equal(await fnCount(), 4);
    await db.exec(STOP);
    assert.equal(await fnCount(), 0, '함수 넷이 없어진다(화면은 준비 중)');
    let r = await db.query(`select privacy_method, entered_by_name from public.inquiries where student_name = '[가짜]멈춤전'`);
    assert.deepEqual(r.rows[0], { privacy_method: 'verbal', entered_by_name: '[가짜]송도' }, '관리자 입력 기록은 남는다');
    r = await db.query(`select count(*)::int as n from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname in ('inquiries_entry_stamp', 'inquiries_event_move', 'inquiries_event_guard')`);
    assert.equal(r.rows[0].n, 3);
    assert.equal((await db.query(GUARD_MD5)).rows[0].m, ieMd5);
    // 방문자 신청: 정원 2 의 둘째에서 저절로 마감, 셋째는 거절(SX 와 같음) · 방문자가 넘기기 설정 값을 흉내 내도 넘기지 못함
    const visit = (name) => `begin; set local role anon; select set_config('weiz.inquiry_full_ok', 'on', true);
      insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
      values ('songdo', 'event', '00000000-0000-4000-8000-0000006fe001', '${name}', '송도초', '초2', '01012345678', true); commit;`;
    await db.exec(visit('[가짜]멈춤뒤1'));
    r = await db.query(`select is_closed, closed_reason from public.events where id = '00000000-0000-4000-8000-0000006fe001'`);
    assert.deepEqual(r.rows[0], { is_closed: true, closed_reason: 'full' });
    await assert.rejects(db.exec(visit('[가짜]멈춤뒤2')), /정원이 차서 신청이 마감된 설명회입니다/);
    await db.exec('rollback').catch(() => {});
    r = await db.query(`select privacy_method from public.inquiries where student_name = '[가짜]멈춤뒤1'`);
    assert.equal(r.rows[0].privacy_method, 'form');
    await db.exec(APPLY);
    assert.equal(await fnCount(), 4, '다시 적용하면 함수가 돌아온다');
  } finally {
    await db.close();
  }
});

test('묶음 SX 가 없거나 가드가 다르면 아무것도 바꾸지 않고 멈춘다(55000)', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    await db.exec(`create or replace function public.inquiries_event_guard() returns trigger language plpgsql as $$ begin return new; end $$;`);
    await assert.rejects(db.exec(APPLY), /신청 가드\(inquiries_event_guard\) 본문이 저장소의 묶음 SX · IE 와 다릅니다/);
    await db.exec('rollback').catch(() => {});
    const r = await db.query(`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = 'inquiries' and column_name = 'privacy_method'`);
    assert.equal(r.rows[0].n, 0);
  } finally {
    await db.close();
  }
});
