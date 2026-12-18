/**
 * 묶음 SX(supabase/seats-export.sql · 되돌림 · 시험 SQL — 정원 자동 마감 · 불참 · 명단 내려받기 기록)를 실제 PostgreSQL(PGlite)에서 검증한다.
 * 운영 DB 에는 접속하지 않는다.
 * 실행: node --test supabase/tests/seats-export-pglite.test.mjs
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

const APPLY = read('supabase/seats-export.sql');
const REVERT_FILE = read('supabase/seats-export-revert.sql');
const TEST = read('supabase/tests/seats-export-test.sql');
const BODY = between(APPLY, '-- ---- 묶음 SX 본문 시작 ----\n', '-- ---- 묶음 SX 본문 끝 ----', 'seats-export.sql');
const REVERT = between(REVERT_FILE, '-- ---- 되돌림 SX 본문 시작 ----\n', '-- ---- 되돌림 SX 본문 끝 ----', 'seats-export-revert.sql');
const TOTAL = 95;
const PASS = new RegExp(`^SEATS_EXPORT_TEST total=${TOTAL} mismatches=0$`);

/** 운영 DB 와 같은 차례: schema.sql(묶음 AL 포함) 위에 묶음 ET · HV */
async function createBaseDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(read('supabase/schema.sql'));
  await db.exec(read('supabase/events-target.sql'));
  await db.exec(read('supabase/inquiries-hide.sql'));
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

test('시험 SQL 의 본문 · 되돌림 본문이 seats-export.sql · seats-export-revert.sql 과 글자 그대로 같다', () => {
  for (const [s, e] of [
    ['-- ---- 묶음 SX 본문 시작 ----\n', '-- ---- 묶음 SX 본문 끝 ----'],
    ['-- ---- 묶음 SX 본문 다시 시작 ----\n', '-- ---- 묶음 SX 본문 다시 끝 ----'],
    ['-- ---- 묶음 SX 본문 마지막 시작 ----\n', '-- ---- 묶음 SX 본문 마지막 끝 ----'],
  ]) {
    assert.equal(between(TEST, s, e, 'seats-export-test.sql'), BODY, s.trim());
  }
  for (const [s, e] of [
    ['-- ---- 되돌림 SX 본문 시작 ----\n', '-- ---- 되돌림 SX 본문 끝 ----'],
    ['-- ---- 되돌림 SX 본문 다시 시작 ----\n', '-- ---- 되돌림 SX 본문 다시 끝 ----'],
  ]) {
    assert.equal(between(TEST, s, e, 'seats-export-test.sql 되돌림'), REVERT, s.trim());
  }
  assert.ok(APPLY.includes('** 2026-12-18 운영 DB 적용됨(시험 줄: AUDIT_LOGS_TEST total=75 mismatches=0, SEATS_EXPORT_TEST total=95 mismatches=0, EDIT_REQUESTS_TEST total=108 mismatches=0). **'), '머리말: 운영 DB 적용 기록(시험 줄)');
  assert.ok(APPLY.includes(`"SEATS_EXPORT_TEST total=${TOTAL} mismatches=0"`), '머리말의 시험 건수가 이 시험과 같다');
});

test('보안 조각: 일정 줄 잠금 · 내부 함수 권한 회수 · 기록 함수는 행위자를 받지 않음 · 방문자 칸 권한 없음', () => {
  assert.ok(BODY.includes('from public.events where id = new.event_id for update;'), '신청 가드는 일정 줄을 잠근다(동시에 누르기)');
  assert.ok(BODY.includes('revoke all on function public.event_seat_count(uuid) from public, anon, authenticated;'));
  assert.ok(BODY.includes('revoke all on function public.events_seats() from public, anon, authenticated;'));
  assert.ok(BODY.includes('revoke all on function public.inquiries_event_guard() from public, anon, authenticated;'), '신청 가드 실행 권한 회수');
  assert.ok(BODY.includes('revoke all on function public.inquiries_seats_restore() from public, anon, authenticated;'), '되살리기 트리거 함수 실행 권한 회수');
  assert.ok(BODY.includes('create trigger events_seats before insert or update on public.events'), '새 일정에도 까닭 · 넘어 받기를 DB 가 정함');
  assert.equal((BODY.match(/security definer set search_path = public as/g) ?? []).length, 0, 'security definer 함수는 모두 pg_temp 를 붙인다');
  assert.ok(BODY.includes('revoke all on function public.admin_export_log(text, text, int, jsonb) from public, anon;'));
  assert.ok(BODY.includes('grant execute on function public.admin_export_log(text, text, int, jsonb) to authenticated;'));
  assert.equal(/grant [^;]*\bto anon\b/.test(BODY), false, '방문자에게 새 권한을 주지 않는다');
  assert.equal(/create policy|drop policy/.test(BODY), false, 'RLS 정책은 바꾸지 않는다');
  assert.equal(/create or replace function public\.(events_guard|same_content|can_manage|is_owner|audit_log_write|event_pair_check)\(/.test(BODY), false, '가드 · 권한 함수를 다시 만들지 않는다');
});

test('활동 로그 화면이 새 작업 이름(정원 자동 마감 · 명단 내려받기)과 불참을 쉬운 말로 보인다', async () => {
  const { ACTION_LABEL, detailLines } = await import('../../src/lib/admin/logs.ts');
  for (const a of ['event.autoclose', 'inquiry.export', 'result.export']) {
    assert.ok(BODY.includes(`'${a}'`) || read('supabase/audit-logs.sql').includes(`'${a}'`), `SQL 에 ${a}`);
    assert.ok(ACTION_LABEL[a], `화면 작업 이름 없음: ${a}`);
  }
  const lines = detailLines({ action: 'inquiry.export', target_type: 'inquiries', target_id: null, category: 'inquiry', meta: { rows: 3, conditions: '상태 불참 · 글자 찾기 씀(찾은 글은 적지 않음)' } });
  assert.deepEqual(lines.slice(2), [['내려받은 건수', '3건'], ['조건', '상태 불참 · 글자 찾기 씀(찾은 글은 적지 않음)']]);
  const st = detailLines({ action: 'inquiry.status_change', target_type: 'inquiries', target_id: 'x', category: 'inquiry', meta: { from: 'booked', to: 'no_show' } });
  assert.deepEqual(st[2], ['상태', '예약확정 → 불참']);
});

test('적용 전 DB 에서는 시험이 떨어진다(헛시험 아님): 본문 없이 시험 부분만 돌리면 통과하지 않는다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    // 본문 두 번(적용 · 다시)을 빼고 돌린다 — 되돌림 · 마지막 적용 단계 앞까지만
    const head = TEST.slice(0, TEST.indexOf('-- ===== 묶음 SX 적용(거래 안에서만'));
    const tests = TEST.slice(TEST.indexOf('-- 시험용 신청 한 줄'), TEST.indexOf('-- ===== 9xx 되돌림'));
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
    const cols = await db.query(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'closed_reason'`);
    assert.equal(cols.rows.length, 0);
  } finally {
    await db.close();
  }
});

test('적용 파일 두 번 · 되돌림 파일 두 번 · 다시 적용이 오류 없이 돈다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    await db.exec(APPLY);
    await db.exec(APPLY);
    let r = await db.query(`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name in ('closed_reason', 'over_capacity_ok')`);
    assert.equal(r.rows[0].n, 2);
    r = await db.query(`select count(*)::int as n from pg_constraint where conrelid = 'public.inquiries'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%contacted%'`);
    assert.equal(r.rows[0].n, 1, '상태 제약은 두 번 적용해도 하나');
    await db.exec(REVERT_FILE);
    await db.exec(REVERT_FILE);
    r = await db.query(`select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name in ('closed_reason', 'over_capacity_ok')`);
    assert.equal(r.rows[0].n, 0);
    await db.exec(APPLY);
    r = await db.query(`select count(*)::int as n from pg_trigger where tgrelid = 'public.events'::regclass and tgname = 'events_seats'`);
    assert.equal(r.rows[0].n, 1);
  } finally {
    await db.close();
  }
});
