/**
 * 묶음 ER(supabase/edit-requests.sql · 되돌림 · 시험 SQL — 공개된 글의 수정 요청)을 실제 PostgreSQL(PGlite)에서 검증한다.
 * 운영 DB 에는 접속하지 않는다.
 * 실행: node --test supabase/tests/edit-requests-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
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
`;

const APPLY = read('supabase/edit-requests.sql');
const REVERT_FILE = read('supabase/edit-requests-revert.sql');
const TEST = read('supabase/tests/edit-requests-test.sql');
const BODY = between(APPLY, '-- ---- 묶음 ER 본문 시작 ----\n', '-- ---- 묶음 ER 본문 끝 ----', 'edit-requests.sql');
const REVERT = between(REVERT_FILE, '-- ---- 되돌림 ER 본문 시작 ----\n', '-- ---- 되돌림 ER 본문 끝 ----', 'edit-requests-revert.sql');
const TOTAL = 108;
const PASS = new RegExp(`^EDIT_REQUESTS_TEST total=${TOTAL} mismatches=0$`);

/** 운영 DB 와 같은 차례: schema.sql(묶음 AL · GA · 5G 포함) 위에 묶음 ET(운영 적용됨) */
async function createBaseDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(read('supabase/schema.sql'));
  await db.exec(read('supabase/events-target.sql'));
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

test('시험 SQL 의 본문 · 되돌림 본문이 edit-requests.sql · edit-requests-revert.sql 과 글자 그대로 같다', () => {
  for (const [s, e] of [
    ['-- ---- 묶음 ER 본문 시작 ----\n', '-- ---- 묶음 ER 본문 끝 ----'],
    ['-- ---- 묶음 ER 본문 다시 시작 ----\n', '-- ---- 묶음 ER 본문 다시 끝 ----'],
    ['-- ---- 묶음 ER 본문 마지막 시작 ----\n', '-- ---- 묶음 ER 본문 마지막 끝 ----'],
  ]) {
    assert.equal(between(TEST, s, e, 'edit-requests-test.sql'), BODY, s.trim());
  }
  for (const [s, e] of [
    ['-- ---- 되돌림 ER 본문 시작 ----\n', '-- ---- 되돌림 ER 본문 끝 ----'],
    ['-- ---- 되돌림 ER 본문 다시 시작 ----\n', '-- ---- 되돌림 ER 본문 다시 끝 ----'],
  ]) {
    assert.equal(between(TEST, s, e, 'edit-requests-test.sql 되돌림'), REVERT, s.trim());
  }
  assert.ok(APPLY.includes('** 2026-12-18 운영 DB 적용됨(시험 줄: AUDIT_LOGS_TEST total=75 mismatches=0, SEATS_EXPORT_TEST total=95 mismatches=0, EDIT_REQUESTS_TEST total=108 mismatches=0). **'), '머리말: 운영 DB 적용 기록(시험 줄)');
  assert.ok(APPLY.includes(`"EDIT_REQUESTS_TEST total=${TOTAL} mismatches=0"`), '머리말의 시험 건수가 이 시험과 같다');
});

test('보안 조각: 방문자 권한 없음 · 쓰기 정책 없음 · 센터 확인은 can_manage · 반영 · 돌려보내기는 함수 안에서 is_owner', () => {
  assert.equal(/grant [^;]*\bto anon\b/.test(BODY), false, '방문자에게 권한을 주지 않는다');
  assert.ok(BODY.includes('revoke all on public.post_edit_requests from public, anon, authenticated, service_role;'));
  assert.ok(BODY.includes('grant select on public.post_edit_requests to authenticated;'));
  assert.equal((BODY.match(/create policy/g) ?? []).length, 1, '정책은 읽기 하나');
  assert.ok(BODY.includes('for select to authenticated\n  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)));'));
  assert.equal(/admins/.test(BODY), false, 'admins 표를 직접 읽지 않는다(센터 확인은 can_manage · is_owner)');
  assert.equal((BODY.match(/security definer set search_path = public, pg_temp as/g) ?? []).length, 7, '함수 7개 모두 search_path 고정');
  assert.equal((BODY.match(/security definer set search_path = public as/g) ?? []).length, 0);
  for (const fn of ['post_edit_request_return', 'post_edit_request_apply']) {
    const def = BODY.slice(BODY.indexOf(`create or replace function public.${fn}(`));
    assert.match(def.slice(0, 1200), /if not public\.is_owner\(\) then/, `${fn} 는 함수 안에서 총괄을 확인한다`);
  }
  assert.equal(/create or replace function public\.(posts_guard|events_guard|same_content|can_manage|is_owner|audit_log_write|event_notice_update|media_referenced)\(/.test(BODY), false, '가드 · 권한 함수를 다시 만들지 않는다');
  assert.equal(/alter table public\.(posts|events)\b/.test(BODY), false, '글 · 일정 표는 바꾸지 않는다');
});

test('활동 로그 화면이 새 작업 이름(수정 요청 · 거둠 · 돌려보냄 · 반영)을 쉬운 말로 보인다', async () => {
  const { ACTION_LABEL } = await import('../../src/lib/admin/logs.ts');
  for (const a of ['post.edit_request', 'post.edit_withdraw', 'post.edit_return', 'post.edit_apply']) {
    assert.ok(BODY.includes(`'${a}'`), `SQL 에 ${a}`);
    assert.ok(ACTION_LABEL[a], `화면 작업 이름 없음: ${a}`);
  }
});

test('적용 전 DB 에서는 시험이 떨어진다(헛시험 아님): 본문 없이 시험 부분만 돌리면 통과하지 않는다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    const head = TEST.slice(0, TEST.indexOf('-- ===== 묶음 ER 적용(거래 안에서만'));
    const tests = TEST.slice(TEST.indexOf('-- ===== 1xx 표 · 권한 ====='), TEST.indexOf('-- ===== 9xx 되돌림'));
    const tail = TEST.slice(TEST.indexOf('-- ===== 결과('));
    const msg = await runTest(db, `${head}${tests}${tail}`);
    assert.doesNotMatch(msg, /mismatches=0$/, msg.slice(0, 400));
  } finally {
    await db.close();
  }
});

test('시험 SQL 전체(적용 · 다시 적용 · 시험 · 되돌림 · 다시 적용)가 PGlite 에서 모두 맞다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    const msg = await runTest(db, TEST);
    assert.match(msg, PASS, msg);
    // 시험은 아무것도 남기지 않는다
    const r = await db.query(`select to_regclass('public.post_edit_requests') as t, (select count(*)::int from public.posts where id between 95000001 and 95000009) as n`);
    assert.equal(r.rows[0].t, null);
    assert.equal(r.rows[0].n, 0);
  } finally {
    await db.close();
  }
});

test('적용 파일 두 번 · 남은 요청이 있으면 되돌림이 멈춤 · 비우면 되돌림 두 번 · 다시 적용', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    await db.exec(APPLY);
    await db.exec(APPLY);
    await db.exec(`insert into public.posts (id, type, center_id, title, body, status, published_at) overriding system value values (95100001, 'notice', 'songdo', '[가짜]', '[가짜]', 'published', now());
                   insert into public.post_edit_requests (post_id, post_values) values (95100001, '{"title":"[가짜]새"}');`);
    await assert.rejects(db.exec(REVERT_FILE), /남은 수정 요청이 있어 되돌리지 않았습니다/);
    await db.exec('rollback').catch(() => {});
    let r = await db.query(`select count(*)::int as n from public.post_edit_requests`);
    assert.equal(r.rows[0].n, 1, '멈춘 되돌림은 아무것도 바꾸지 않는다');
    await db.exec('delete from public.post_edit_requests');
    await db.exec(REVERT_FILE);
    await db.exec(REVERT_FILE);
    r = await db.query(`select to_regclass('public.post_edit_requests') as t, (select count(*)::int from pg_proc where proname like 'post\\_edit\\_%') as n`);
    assert.equal(r.rows[0].t, null);
    assert.equal(r.rows[0].n, 0);
    await db.exec(APPLY);
    r = await db.query(`select count(*)::int as n from pg_proc where proname like 'post\\_edit\\_%'`);
    assert.equal(r.rows[0].n, 7);
  } finally {
    await db.close();
  }
});
