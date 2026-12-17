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

test('묶음 GA 본문: 마스터는 활성 총괄만(표 제약 admins_master_check), 되돌림은 제약 · ai_limits_read 를 칸보다 먼저 되돌린다', () => {
  assert.ok(BODY.includes("alter table public.admins add constraint admins_master_check check (not is_master or (role = 'owner' and is_active));"));
  assert.ok(BODY.includes('alter table public.admins drop constraint if exists admins_master_check;'), '다시 적용해도 안전');
  const dropCol = REVERT.indexOf('alter table public.admins drop column if exists is_active;');
  for (const stmt of ['alter table public.admins drop constraint if exists admins_master_check;', 'drop policy if exists "ai_limits_read" on public.ai_limits;']) {
    const at = REVERT.indexOf(stmt);
    assert.ok(at >= 0 && at < dropCol, stmt);
  }
});

/** 정책 · 함수 본문 조각(줄바꿈 \n). 시작 글자부터 끝 글자 앞까지 */
const piece = (text, start, end, label) => start + between(text, start, end, label);

test('묶음 GA-5: ai_limits_read · ai_run_begin · media_referenced 가 ai-write.sql 7B · ai-extract.sql AE · media-referenced.sql MR 과 글자 그대로 같고 is_active 를 본다', () => {
  const GA5 = between(SRC, '-- ---- 묶음 GA-5 본문 시작 ----\n', '-- ---- 묶음 GA-5 본문 끝 ----', 'google-auth.sql GA-5');
  assert.equal(SRC.indexOf('-- ---- 묶음 GA-5 본문 끝 ----') < SRC.indexOf('\ncommit;'), true, 'GA-5 는 묶음 GA 와 같은 거래 안');
  const policy = 'create policy "ai_limits_read" on public.ai_limits for select to authenticated\n  using (exists (select 1 from public.admins a where a.id = auth.uid() and a.is_active));';
  assert.ok(read('ai-write.sql').includes(policy), 'ai-write.sql 7B');
  assert.ok(read('tests/ai-write-test.sql').includes(policy), 'ai-write-test.sql 7B');
  assert.ok(GA5.includes('drop policy if exists "ai_limits_read" on public.ai_limits;\n' + policy), 'GA-5 정책');

  const AE = read('ai-extract.sql');
  const aeFn = piece(AE, '  create function public.ai_run_begin(\n', '  revoke execute on function public.ai_run_begin(', 'ai-extract.sql AE');
  const gaFn = piece(GA5, '  create or replace function public.ai_run_begin(\n', '  revoke execute on function public.ai_run_begin(', 'GA-5 ai_run_begin');
  assert.equal(gaFn.replace('create or replace function', 'create function'), aeFn, 'GA-5 ai_run_begin = AE 본문(md5 같게 들여쓰기까지)');
  assert.ok(aeFn.includes('where a.id = p_user_id and a.is_active and a.role = p_user_role'), 'AE 관리자 확인에 is_active');
  assert.ok(GA5.includes('grant  execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)\n    to service_role;'));
  const md5 = (s) => s.match(/v_new_md5 constant text := '([0-9a-f]{32})'/)[1];
  assert.ok(SRC.includes(md5(AE)), 'google-auth.sql 머리말의 md5 = ai-extract.sql v_new_md5');
  assert.ok(read('ai-write.sql').includes('where a.id = p_user_id and a.is_active and a.role = p_user_role'), 'ai-write.sql 7C');

  const mrFn = piece(read('media-referenced.sql'), 'create or replace function public.media_referenced(urls text[])', '\n$mr$;', 'media-referenced.sql MR');
  const gaMr = piece(GA5, 'create or replace function public.media_referenced(urls text[])', '\n$mr$\n$sql$;', 'GA-5 media_referenced');
  assert.equal(gaMr, mrFn, 'GA-5 media_referenced = MR 본문');
  assert.ok(mrFn.includes('from public.admins where id = auth.uid() and is_active) then'), 'MR 관리자 확인에 is_active');
  assert.ok(GA5.includes("if to_regprocedure('public.media_referenced(text[])') is not null then"), 'MR 미적용 DB 에는 만들지 않음');
  assert.ok(read('tests/media-referenced-test.sql').includes(mrFn), 'media-referenced-test.sql 본문');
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
