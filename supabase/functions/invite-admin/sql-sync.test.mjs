/**
 * 묶음 GA(supabase/google-auth.sql) 본문이 시험(supabase/tests/google-auth-test.sql) · 전체 스키마(supabase/schema.sql)에
 * 글자 그대로 같은지, 그리고 함수(handler.ts)가 쓰는 칸 · 값이 SQL 과 맞는지 본다. SQL 실행 시험은 google-auth-test.sql(DB 에서).
 * 실행: node --test supabase/functions/invite-admin/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PENDING_LIMIT } from './handler.ts';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (text, start, end, label) => {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, `${label}: 표시 줄(${start.trim()} … ${end.trim()})이 없다`);
  return text.slice(i + start.length, j);
};

const SRC = read('google-auth.sql');
const BODY = between(SRC, '-- ---- 묶음 GA 본문 시작 ----\n', '-- ---- 묶음 GA 본문 끝 ----', 'google-auth.sql');
const REVERT = between(SRC, '--   -- ---- 되돌림 GA 본문 시작 ----\n', '--   -- ---- 되돌림 GA 본문 끝 ----', 'google-auth.sql 되돌림')
  .split('\n')
  .map((line) => line.replace(/^--   /, ''))
  .join('\n');

test('묶음 GA 본문이 시험 SQL(세 번: 적용 · 다시 적용 · 되돌림 뒤 적용)과 schema.sql 에 글자 그대로 같다', () => {
  const t = read('tests/google-auth-test.sql');
  for (const [s, e] of [
    ['-- ---- 묶음 GA 본문 시작 ----\n', '-- ---- 묶음 GA 본문 끝 ----'],
    ['-- ---- 묶음 GA 본문 다시 시작 ----\n', '-- ---- 묶음 GA 본문 다시 끝 ----'],
    ['-- ---- 묶음 GA 본문 마지막 시작 ----\n', '-- ---- 묶음 GA 본문 마지막 끝 ----'],
  ]) {
    assert.equal(between(t, s, e, 'google-auth-test.sql'), BODY, s.trim());
  }
  assert.equal(between(read('schema.sql'), '-- ---- 묶음 GA 본문 시작 ----\n', '-- ---- 묶음 GA 본문 끝 ----', 'schema.sql'), BODY);
});

test('되돌림 GA 본문(google-auth.sql 끝의 주석)이 시험 SQL 의 되돌림과 같다', () => {
  const t = read('tests/google-auth-test.sql');
  assert.equal(between(t, '-- ---- 되돌림 GA 본문 시작 ----\n', '-- ---- 되돌림 GA 본문 끝 ----', 'google-auth-test.sql 되돌림'), REVERT);
  for (const stmt of ['drop table if exists public.admin_approvals;', 'drop trigger if exists admins_guard on public.admins;', 'alter table public.admins drop column if exists is_master;']) {
    assert.ok(REVERT.includes(stmt), stmt);
  }
});

test('묶음 GA 본문: 계획서 2절의 핵심 조각이 모두 있다(칸 · 인덱스 · 권한 함수 is_active · 트리거 · 표 · RLS · 권한 회수)', () => {
  for (const piece of [
    'add column if not exists is_master boolean not null default false',
    'add column if not exists is_active boolean not null default true',
    'create unique index if not exists admins_single_master_uq on public.admins (is_master) where is_master;',
    "and role = 'owner' and is_active)",
    "      and is_active\n      and (role = 'owner' or (role = 'manager' and center_id = c))",
    'create trigger admins_guard before insert or update or delete on public.admins',
    "status      text not null check (status in ('pre_approved', 'pending', 'rejected'))",
    'email       text primary key check (email = lower(btrim(email))',
    'constraint admin_approvals_pre_check check (',
    'constraint admin_approvals_pending_user check (',
    'alter table public.admin_approvals enable row level security;',
    'revoke all on public.admin_approvals from public, anon, authenticated;',
  ]) {
    assert.ok(BODY.includes(piece), piece);
  }
  assert.equal(/create policy[^;]*admin_approvals/.test(BODY), false, 'admin_approvals 에는 정책을 두지 않는다(서버 함수만)');
  assert.equal(/grant [^;]*admin_approvals[^;]* to (anon|authenticated)/.test(BODY), false);
});

test('함수가 쓰는 칸 · 상태 값이 SQL 과 맞는다', () => {
  const index = read('functions/invite-admin/index.ts');
  const handler = read('functions/invite-admin/handler.ts');
  const cols = (name) => index.match(new RegExp(`${name} = '([^']+)'`))[1].split(',');
  for (const c of cols('ADMIN_COLUMNS')) assert.ok(/^(id|name|role|center_id|created_at)$/.test(c) || BODY.includes(`column if not exists ${c} `), `admins.${c}`);
  for (const c of cols('APPROVAL_COLUMNS')) assert.ok(new RegExp(`\\n  ${c} +`).test(BODY), `admin_approvals.${c}`);
  for (const s of ['pre_approved', 'pending', 'rejected']) assert.ok(handler.includes(`'${s}'`), s);
  assert.equal(PENDING_LIMIT, 50);
});
