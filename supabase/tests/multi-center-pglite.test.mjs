/**
 * 묶음 MC(supabase/multi-center.sql — 센터 관리자 여러 센터)와 되돌림 · 시험 SQL 을 실제 PostgreSQL(PGlite, PostgreSQL 17)에서 검증한다.
 *   - 저장소 원본(schema.sql · result-entries.sql · ai-write.sql · ai-extract.sql · google-auth.sql · inquiries-delete.sql · storage-policies.sql
 *     + 묶음 SX(seats-export.sql)가 있으면 그것까지) 위에서 시험 SQL 전체 mismatches=0
 *   - 묶음 본문을 빼고 시험 SQL 을 돌리면(고치기 전 코드) 떨어진다 — 헛시험 아님
 *   - 적용 · 다시 적용 · 되돌림의 md5 · 자료: 여러 센터가 정해진 사람이 있으면 되돌림이 55000 으로 멈추고 아무것도 바꾸지 않음,
 *     대표 센터만 남기는 한 줄을 넣으면 되돌아감, 되돌린 뒤 다시 되돌려도 · 다시 적용해도 같은 결과
 *   - 알려진 값이 아닌 함수 본문 · admins.center_id 를 읽는 새 함수가 있으면 묶음이 55000 으로 멈춤
 * 운영 DB 에는 접속하지 않는다. Supabase 흉내: 역할 anon · authenticated · service_role, auth.users, auth.uid(), storage.objects.
 * 실행: node --test supabase/tests/multi-center-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const path = (rel) => new URL(`../../${rel}`, import.meta.url);
const read = (rel) => readFileSync(path(rel), 'utf8');
const BUNDLE = read('supabase/multi-center.sql');
const REVERT = read('supabase/multi-center-revert.sql');
// Windows 새 체크아웃(core.autocrlf)은 CRLF — 잘라 내기 · 줄 맞추기가 같게 LF 로
const TEST_SQL = read('supabase/tests/multi-center-test.sql').replace(/\r\n/g, '\n');
const KEEP_PRIMARY = "set local weiz.mc_revert_keep_primary = 'yes';";
const MD5 = {
  can_manage: { old: 'a3b4e63ebeb8f17044ea70895a9fd8f6', new: 'fd5cda67a8baee2af76560e192106c88' },
  ai_run_begin: { old: '738ecb92fafb9c70f75458eb69d9c171', new: 'fe78bcbb66b2a5ad0c0925a001cc2bd5' },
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

const SOURCES = [
  'supabase/schema.sql',
  'supabase/result-entries.sql',
  'supabase/ai-write.sql',
  'supabase/ai-extract.sql',
  'supabase/google-auth.sql',
  'supabase/inquiries-delete.sql',
  'supabase/storage-policies.sql',
  // 묶음 SX(내려받기 확인 admin_export_check — PR #256)가 병합되면 함께 시험한다
  'supabase/seats-export.sql',
  // 운영 적용됨: 설명회 대상 칸(묶음 ET) · 공개 글 수정 요청(묶음 ER — 센터 판단은 can_manage 를 거친다, PR #259)
  'supabase/events-target.sql',
  'supabase/edit-requests.sql',
].filter((rel) => existsSync(path(rel)));

async function freshDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const rel of SOURCES) await db.exec(read(rel));
  return db;
}

/** sql 을 실행하고 오류 글을 돌려준다(오류가 없으면 ''). 실패한 거래는 rollback 으로 닫는다 */
async function run(db, sql) {
  try {
    await db.exec(sql);
    return '';
  } catch (e) {
    await db.exec('rollback').catch(() => {});
    return String(e.message);
  }
}

async function md5s(db) {
  const { rows } = await db.query(`select p.proname, md5(replace(pg_get_functiondef(p.oid), E'\\r', '')) m from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('can_manage', 'ai_run_begin') order by 1`);
  return Object.fromEntries(rows.map((r) => [r.proname, r.m]));
}

const has = async (db, rel) => (await db.query(`select to_regclass('${rel}') is not null as ok`)).rows[0].ok;
const M2 = '00000000-0000-4000-8000-0000006c0003';

test('저장소 원본 위에서 시험 SQL(묶음 전 · 뒤 · 다시 적용 · 되돌림, 사람 3 × 센터 3 × 표마다) 전체 mismatches=0', { timeout: 300_000 }, async () => {
  const db = await freshDb();
  try {
    const msg = await run(db, TEST_SQL);
    assert.match(msg, /^MULTI_CENTER_TEST total=\d+ mismatches=0\n?$/, msg);
    const total = Number(/total=(\d+)/.exec(msg)[1]);
    assert.ok(total >= 400, `시험 건수가 너무 적다: ${total}`);
    // docs/07 에 적은 결과 줄과 같아야 한다: 묶음 SX 없는 DB 607 · SX 를 먼저 적용한 DB 643(내려받기 확인 36건)
    assert.equal(total, existsSync(path('supabase/seats-export.sql')) ? 643 : 607, msg);
    // 시험은 아무것도 남기지 않는다
    assert.equal(await has(db, 'public.admin_centers'), false);
    assert.equal(await has(db, 'public._mc_result'), false);
    assert.deepEqual(await md5s(db), { ai_run_begin: MD5.ai_run_begin.old, can_manage: MD5.can_manage.old });
  } finally {
    await db.close();
  }
});

test('고치기 전 코드(묶음 본문을 뺀 시험 SQL)에서는 떨어진다 — 헛시험 아님', { timeout: 300_000 }, async () => {
  const db = await freshDb();
  try {
    const cut = (text, a, b) => text.slice(0, text.indexOf(a) + a.length) + '\n' + text.slice(text.indexOf(b));
    let sql = cut(TEST_SQL, '-- ---- 묶음 MC 본문 시작 ----', '-- ---- 묶음 MC 본문 끝 ----');
    sql = cut(sql, '-- ---- 묶음 MC 본문 다시 시작 ----', '-- ---- 묶음 MC 본문 다시 끝 ----');
    // 맞추기 함수 · 표가 없으니 그 줄은 "센터 1곳" 관리자 그대로 두고 화면 시험만 남긴다
    sql = sql.replace(/select public\.admin_centers_set\('00000000-0000-4000-8000-0000006c0003', array\['cheongna', 'songdo'\]\);\n/, '');
    sql = sql.slice(0, sql.indexOf('-- ===== 4xxx')) + sql.slice(sql.indexOf('-- ===== 결과'));
    const msg = await run(db, sql);
    const m = /^MULTI_CENTER_TEST total=(\d+) mismatches=(\d+)/.exec(msg);
    assert.ok(m, msg);
    // 묶음 뒤 단계에서 M2 의 청라(글 · 예약 · 설명회 · 실적 · 센터 · 사진 · can_manage · AI) 시험이 떨어져야 한다
    assert.ok(Number(m[2]) >= 12, `떨어진 건수가 적다: ${m[2]}\n${msg}`);
    assert.match(msg, /묶음 뒤 M2 cheongna 글 읽기\|ok:1\|ok:0/);
    assert.match(msg, /묶음 뒤 M2 cheongna 예약 읽기\|ok:1\|ok:0/);
    assert.match(msg, /묶음 뒤 M2 cheongna 설명회 넣기\(임시저장\)\|ok:1\|fail:42501/);
    assert.match(msg, /묶음 뒤 M2 cheongna 실적 입력 넣기\(숨김\)\|ok:1\|fail:42501/);
    assert.doesNotMatch(msg, /M2 baegot/);
  } finally {
    await db.close();
  }
});

test('적용 · 다시 적용 · 되돌림: 여러 센터가 정해진 사람이 있으면 되돌림이 멈추고, 한 줄을 넣으면 대표 센터만 남기고 되돌아간다', { timeout: 300_000 }, async () => {
  const db = await freshDb();
  try {
    assert.equal(await run(db, BUNDLE), '');
    assert.deepEqual(await md5s(db), { ai_run_begin: MD5.ai_run_begin.new, can_manage: MD5.can_manage.new });
    await db.exec(`insert into auth.users (id, email) values ('${M2}', 'm2@example.invalid');
      insert into public.admins (id, name, role, center_id) values ('${M2}', '둘', 'manager', 'songdo');`);
    await db.exec('set role service_role');
    const set = await db.query(`select public.admin_centers_set('${M2}', array['cheongna', 'songdo']) as r`);
    await db.exec('reset role');
    assert.deepEqual(set.rows[0].r, ['songdo', 'cheongna']);

    // 다시 적용: 같은 md5, 자료 그대로
    assert.equal(await run(db, BUNDLE), '');
    assert.deepEqual(await md5s(db), { ai_run_begin: MD5.ai_run_begin.new, can_manage: MD5.can_manage.new });
    assert.equal((await db.query(`select count(*)::int n from public.admin_centers where admin_id = '${M2}'`)).rows[0].n, 1);

    // 되돌림: 멈춤 · 바뀐 것 없음
    const stop = await run(db, REVERT);
    assert.match(stop, /^여러 센터가 정해진 관리자 1명 · 사전 등록 0건이 있습니다\./, stop);
    assert.deepEqual(await md5s(db), { ai_run_begin: MD5.ai_run_begin.new, can_manage: MD5.can_manage.new });
    assert.equal(await has(db, 'public.admin_centers'), true);

    // 대표 센터만 남기고 되돌림
    const keep = REVERT.replace("set local lock_timeout = '5s';", `set local lock_timeout = '5s';\n${KEEP_PRIMARY}`);
    assert.equal(await run(db, keep), '');
    assert.deepEqual(await md5s(db), { ai_run_begin: MD5.ai_run_begin.old, can_manage: MD5.can_manage.old });
    assert.equal(await has(db, 'public.admin_centers'), false);
    assert.equal((await db.query(`select center_id from public.admins where id = '${M2}'`)).rows[0].center_id, 'songdo');

    // 되돌린 뒤 다시 되돌림 · 다시 적용
    assert.equal(await run(db, REVERT), '');
    assert.deepEqual(await md5s(db), { ai_run_begin: MD5.ai_run_begin.old, can_manage: MD5.can_manage.old });
    assert.equal(await run(db, BUNDLE), '');
    assert.deepEqual(await md5s(db), { ai_run_begin: MD5.ai_run_begin.new, can_manage: MD5.can_manage.new });
  } finally {
    await db.close();
  }
});

test('묶음 전 확인: 모르는 can_manage 본문 · admins.center_id 를 읽는 새 함수 · 정책이 있으면 아무것도 바꾸지 않고 55000', { timeout: 300_000 }, async () => {
  const db = await freshDb();
  try {
    // 함수 본문이 한 글자 다르면
    await db.exec(`create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where id = auth.uid() and is_active and (role = 'owner' or (role = 'manager' and center_id = c)))
$$;`);
    const a = await run(db, BUNDLE);
    assert.match(a, /^알려진 모양과 다릅니다: can_manage\([0-9a-f]{8}\)\. 아무것도 바꾸지 않고 멈춥니다\.$/, a);
    assert.equal(await has(db, 'public.admin_centers'), false);
  } finally {
    await db.close();
  }
  const db2 = await freshDb();
  try {
    await db2.exec(`create function public.my_center() returns text language sql stable as $$ select center_id from public.admins where id = auth.uid() $$;
      create policy "mc_probe" on public.centers for select using (exists (select 1 from public.admins a where a.id = auth.uid()));`);
    const b = await run(db2, BUNDLE);
    assert.match(b, /함수 my_center\(admins · center_id 를 읽음\)/, b);
    assert.match(b, /정책 centers\.mc_probe\(admins 를 읽음\)/, b);
    assert.equal(await has(db2, 'public.admin_centers'), false);
  } finally {
    await db2.close();
  }
});

test('여러 센터 · 공개 글 수정 요청(묶음 ER, 운영 적용됨): 두 센터 관리자는 맡은 두 센터의 공개 글에 요청 · 거두기, 맡지 않은 센터 글은 42501 · 묶음 전에는 대표 센터만', { timeout: 300_000 }, async () => {
  const db = await freshDb();
  try {
    assert.equal(await has(db, 'public.post_edit_requests'), true, '묶음 ER 이 없다');
    await db.exec(`
      insert into auth.users (id, email, aud, role) values ('${M2}', 'mc-er-m2@example.invalid', 'authenticated', 'authenticated');
      insert into public.admins (id, name, role, center_id) values ('${M2}', 'MC 둘', 'manager', 'songdo');
      insert into public.posts (type, center_id, title, status, published_at)
        select 'notice', c, 'MC 수정 요청 ' || c, 'published', now() from unnest(array['songdo', 'cheongna', 'baegot']) as t(c);`);
    const submit = async (center) => {
      const { rows } = await db.query(`select id from public.posts where title = 'MC 수정 요청 ${center}'`);
      const sql = `begin;
        select set_config('request.jwt.claims', json_build_object('sub', '${M2}', 'role', 'authenticated')::text, true);
        set local role authenticated;
        select public.post_edit_request_submit(${rows[0].id}, jsonb_build_object('title', 'MC 고친 제목 ${center}'));
        select public.post_edit_request_withdraw(${rows[0].id});
        commit;`;
      const msg = await run(db, sql);
      return msg === '' ? 'ok' : /권한이 없습니다/.test(msg) ? '42501' : msg;
    };
    // 묶음 MC 전: 대표 센터(송도)만
    assert.deepEqual([await submit('songdo'), await submit('cheongna'), await submit('baegot')], ['ok', '42501', '42501']);
    assert.equal(await run(db, BUNDLE), '');
    await db.exec(`select public.admin_centers_set('${M2}', array['songdo', 'cheongna'])`);
    // 묶음 MC 뒤: 맡은 두 센터, 맡지 않은 배곧은 그대로 막힘
    assert.deepEqual([await submit('songdo'), await submit('cheongna'), await submit('baegot')], ['ok', 'ok', '42501']);
  } finally {
    await db.close();
  }
});
