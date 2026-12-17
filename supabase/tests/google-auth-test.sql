-- =====================================================================
-- 묶음 GA(관리자 Google 권한 승인 — admins.is_master · is_active, admins_guard, admin_approvals) 시험.
--   supabase/google-auth.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(칸 · 표 · 함수 · 트리거 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 GA 도 이 거래 안에서만 적용한다(본문은 supabase/google-auth.sql 의 "묶음 GA 본문" · "되돌림 GA 본문"과 글자 그대로 같다 —
--     supabase/functions/invite-admin/sql-sync.test.mjs 가 확인).
--   * 가짜 계정 6개(이메일 @example.invalid, id …000000ca0001~ca0006)와 시험 도구(표 public._ga_result, 함수 public._ga_try · _ga_check)는
--     거래 안에서만 존재한다. 예약 · 문의 · 실적 · 글 등 다른 표는 읽지도 쓰지도 않는다.
--   * "마지막 활성 총괄 관리자" 판정은 DB 전체를 세므로, 시험 전에 기존 admins 줄을 이 거래 안에서만 지운다(묶음 GA 적용 전 · 후 DB 모두).
--     거래는 끝에서 반드시 실패하므로 rollback 으로 그대로 돌아온다(auth.users 는 건드리지 않음). 실행 중(수 초) 관리자 줄이 잠긴다.
-- 실행(승인 뒤에만):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/google-auth-test.sql
-- 결과: 오류 문구 "GOOGLE_AUTH_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 실행 뒤 확인(읽기 전용): admin_approvals 표 없음(적용 전 DB), _ga 표 · 함수 0, 시험 계정(@example.invalid 의 …ca0001~ca0006) 0, admins 줄 수 그대로.
-- 번호: 1xx 칸 · 제약 · 2xx 사전 등록 · 요청 · 승인 · 거절(서버 함수 역할 service_role) · 3xx 마지막 활성 총괄 관리자 ·
--       4xx 최초 마스터(391~395 · 441~445 표 제약 admins_master_check — SQL Editor 오조작 · 트리거 끈 긴급 복구 중에도 막음) ·
--       5xx 비활성 즉시 차단 · 6xx anon · authenticated 의 admin_approvals 차단 · 9xx 되돌림 · 다시 적용
-- GA-5(ai_limits_read · ai_run_begin · media_referenced 의 is_active)는 이 시험에 넣지 않는다 — ai-write-test.sql 214 · 606, ai-extract-test.sql 226,
--   media-referenced-test.sql 603 이 본다. 되돌림 본문은 ai_limits 표가 있으면 ai_limits_read 를 묶음 GA 전 모양으로 되돌린 뒤 칸을 지운다(906).
-- 기록: 2026-12-17 PGlite(운영 흉내 — PR #219 전 schema.sql + ai-write · ai-extract · media-referenced 적용 뒤 google-auth.sql 2회, 그리고 schema.sql 만)에서 105건 일치.
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._ga_result (seq int, label text, expected text, got text);
grant select, insert on public._ga_result to anon, authenticated, service_role;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>' 를 남긴다
create function public._ga_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._ga_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._ga_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
create function public._ga_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._ga_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._ga_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._ga_check(int, text, boolean) to anon, authenticated, service_role;

-- 기존 admins 줄은 이 거래 안에서만 지운다(머리말 참고 — rollback 으로 돌아옴). 묶음 GA 가 이미 적용된 DB 면
-- 보호 트리거를 이 거래 안에서만 잠시 끄고 지운 뒤 다시 켠다(끄고 켜는 것도 rollback 으로 돌아옴).
do $$
begin
  if exists (select 1 from pg_trigger where tgrelid = 'public.admins'::regclass and tgname = 'admins_guard') then
    execute 'alter table public.admins disable trigger admins_guard';
    delete from public.admins;
    execute 'alter table public.admins enable trigger admins_guard';
  else
    delete from public.admins;
  end if;
end $$;

-- ===== 묶음 GA 적용(거래 안에서만) =====
-- ---- 묶음 GA 본문 시작 ----
-- GA-1 admins 칸
alter table public.admins add column if not exists is_master boolean not null default false;
alter table public.admins add column if not exists is_active boolean not null default true;
create unique index if not exists admins_single_master_uq on public.admins (is_master) where is_master;
-- 마스터는 활성 총괄만(SQL Editor 오조작 방지 — 긴급 복구로 트리거를 꺼도 남는 표 제약)
alter table public.admins drop constraint if exists admins_master_check;
alter table public.admins add constraint admins_master_check check (not is_master or (role = 'owner' and is_active));

-- GA-2 권한 함수: 비활성 관리자는 바로 권한 없음
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins
    where id = auth.uid()
      and is_active
      and (role = 'owner' or (role = 'manager' and center_id = c))
  )
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where id = auth.uid() and role = 'owner' and is_active)
$$;

-- GA-3 마스터 · 마지막 활성 총괄 관리자 보호
create or replace function public.admins_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $g$
declare
  api_role constant boolean := current_user in ('anon', 'authenticated', 'service_role');
  was_live_owner boolean;
  stays_live_owner boolean;
begin
  if tg_op = 'INSERT' then
    if new.is_master and api_role then
      raise exception 'admins_guard: 마스터 지정은 SQL Editor 에서만 할 수 있습니다.' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.is_master then
    if tg_op = 'DELETE' then
      raise exception 'admins_guard: 최초 마스터 계정은 지울 수 없습니다.' using errcode = 'P0001';
    end if;
    if new.id <> old.id or not new.is_master or new.role <> 'owner' or not new.is_active then
      raise exception 'admins_guard: 최초 마스터 계정의 권한은 해제 · 강등 · 비활성화할 수 없습니다.' using errcode = 'P0001';
    end if;
  elsif tg_op = 'UPDATE' and new.is_master and api_role then
    raise exception 'admins_guard: 마스터 지정은 SQL Editor 에서만 할 수 있습니다.' using errcode = '42501';
  end if;

  was_live_owner := old.role = 'owner' and old.is_active;
  stays_live_owner := tg_op = 'UPDATE' and new.id = old.id and new.role = 'owner' and new.is_active;
  if was_live_owner and not stays_live_owner then
    perform pg_advisory_xact_lock(hashtext('public.admins_guard'));
    if not exists (select 1 from public.admins a where a.id <> old.id and a.role = 'owner' and a.is_active) then
      raise exception 'admins_guard: 최소 1명의 활성 총괄 관리자가 필요합니다.' using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$g$;
revoke all on function public.admins_guard() from public, anon, authenticated;
drop trigger if exists admins_guard on public.admins;
create trigger admins_guard before insert or update or delete on public.admins
  for each row execute function public.admins_guard();

-- GA-4 사전 등록 · 승인 대기 요청
create table if not exists public.admin_approvals (
  email       text primary key check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  status      text not null check (status in ('pre_approved', 'pending', 'rejected')),
  user_id     uuid references auth.users(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 50),
  role        text check (role in ('owner', 'manager')),
  center_id   text references public.centers(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  constraint admin_approvals_pre_check check (
    status <> 'pre_approved'
    or (role is not null and (role = 'owner' or center_id is not null))
  ),
  constraint admin_approvals_pending_user check (
    status <> 'pending' or user_id is not null
  )
);
create index if not exists admin_approvals_status_idx on public.admin_approvals (status, created_at);

create or replace function public.admin_approvals_touch() returns trigger
language plpgsql set search_path = public, pg_temp as $t$
begin
  new.updated_at := now();
  return new;
end
$t$;
revoke all on function public.admin_approvals_touch() from public, anon, authenticated;
drop trigger if exists admin_approvals_touch on public.admin_approvals;
create trigger admin_approvals_touch before update on public.admin_approvals
  for each row execute function public.admin_approvals_touch();

alter table public.admin_approvals enable row level security;
revoke all on public.admin_approvals from public, anon, authenticated;
grant select, insert, update, delete on public.admin_approvals to service_role;
-- ---- 묶음 GA 본문 끝 ----

-- 같은 본문을 한 번 더(다시 실행해도 안전한지) — 칸 · 인덱스 · 트리거가 겹치지 않아야 한다
-- ---- 묶음 GA 본문 다시 시작 ----
-- GA-1 admins 칸
alter table public.admins add column if not exists is_master boolean not null default false;
alter table public.admins add column if not exists is_active boolean not null default true;
create unique index if not exists admins_single_master_uq on public.admins (is_master) where is_master;
-- 마스터는 활성 총괄만(SQL Editor 오조작 방지 — 긴급 복구로 트리거를 꺼도 남는 표 제약)
alter table public.admins drop constraint if exists admins_master_check;
alter table public.admins add constraint admins_master_check check (not is_master or (role = 'owner' and is_active));

-- GA-2 권한 함수: 비활성 관리자는 바로 권한 없음
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins
    where id = auth.uid()
      and is_active
      and (role = 'owner' or (role = 'manager' and center_id = c))
  )
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where id = auth.uid() and role = 'owner' and is_active)
$$;

-- GA-3 마스터 · 마지막 활성 총괄 관리자 보호
create or replace function public.admins_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $g$
declare
  api_role constant boolean := current_user in ('anon', 'authenticated', 'service_role');
  was_live_owner boolean;
  stays_live_owner boolean;
begin
  if tg_op = 'INSERT' then
    if new.is_master and api_role then
      raise exception 'admins_guard: 마스터 지정은 SQL Editor 에서만 할 수 있습니다.' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.is_master then
    if tg_op = 'DELETE' then
      raise exception 'admins_guard: 최초 마스터 계정은 지울 수 없습니다.' using errcode = 'P0001';
    end if;
    if new.id <> old.id or not new.is_master or new.role <> 'owner' or not new.is_active then
      raise exception 'admins_guard: 최초 마스터 계정의 권한은 해제 · 강등 · 비활성화할 수 없습니다.' using errcode = 'P0001';
    end if;
  elsif tg_op = 'UPDATE' and new.is_master and api_role then
    raise exception 'admins_guard: 마스터 지정은 SQL Editor 에서만 할 수 있습니다.' using errcode = '42501';
  end if;

  was_live_owner := old.role = 'owner' and old.is_active;
  stays_live_owner := tg_op = 'UPDATE' and new.id = old.id and new.role = 'owner' and new.is_active;
  if was_live_owner and not stays_live_owner then
    perform pg_advisory_xact_lock(hashtext('public.admins_guard'));
    if not exists (select 1 from public.admins a where a.id <> old.id and a.role = 'owner' and a.is_active) then
      raise exception 'admins_guard: 최소 1명의 활성 총괄 관리자가 필요합니다.' using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$g$;
revoke all on function public.admins_guard() from public, anon, authenticated;
drop trigger if exists admins_guard on public.admins;
create trigger admins_guard before insert or update or delete on public.admins
  for each row execute function public.admins_guard();

-- GA-4 사전 등록 · 승인 대기 요청
create table if not exists public.admin_approvals (
  email       text primary key check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  status      text not null check (status in ('pre_approved', 'pending', 'rejected')),
  user_id     uuid references auth.users(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 50),
  role        text check (role in ('owner', 'manager')),
  center_id   text references public.centers(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  constraint admin_approvals_pre_check check (
    status <> 'pre_approved'
    or (role is not null and (role = 'owner' or center_id is not null))
  ),
  constraint admin_approvals_pending_user check (
    status <> 'pending' or user_id is not null
  )
);
create index if not exists admin_approvals_status_idx on public.admin_approvals (status, created_at);

create or replace function public.admin_approvals_touch() returns trigger
language plpgsql set search_path = public, pg_temp as $t$
begin
  new.updated_at := now();
  return new;
end
$t$;
revoke all on function public.admin_approvals_touch() from public, anon, authenticated;
drop trigger if exists admin_approvals_touch on public.admin_approvals;
create trigger admin_approvals_touch before update on public.admin_approvals
  for each row execute function public.admin_approvals_touch();

alter table public.admin_approvals enable row level security;
revoke all on public.admin_approvals from public, anon, authenticated;
grant select, insert, update, delete on public.admin_approvals to service_role;
-- ---- 묶음 GA 본문 다시 끝 ----

-- ===== 가짜 계정(거래 안에서만) =====
--   ca0001 원장(총괄, 나중에 마스터) · ca0002 총괄 2 · ca0003 송도 운영실 · ca0004 Google 요청자 · ca0005 사전 등록 대상 · ca0006 관리자 아님
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-000000ca0001', 'ga-owner@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ca0002', 'ga-owner2@example.invalid',  'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ca0003', 'ga-songdo@example.invalid',  'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ca0004', 'ga-request@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ca0005', 'ga-pre@example.invalid',     'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ca0006', 'ga-other@example.invalid',   'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-000000ca0001', '시험 원장',   'owner',   null),
  ('00000000-0000-4000-8000-000000ca0002', '시험 총괄 2', 'owner',   null),
  ('00000000-0000-4000-8000-000000ca0003', '시험 송도',   'manager', 'songdo');

-- ===== 1xx 칸 · 제약 =====
select public._ga_check(101, 'C1 새 줄 기본값 is_master false · is_active true',
  (select bool_and(not is_master and is_active) from public.admins));
select public._ga_check(102, 'C2 칸이 한 번씩만(두 번 적용해도)',
  (select count(*) = 2 from information_schema.columns
    where table_schema = 'public' and table_name = 'admins' and column_name in ('is_master', 'is_active')));
select public._ga_check(103, 'C3 admins_guard 트리거 1개 · admin_approvals_touch 1개',
  (select count(*) = 2 from pg_trigger where not tgisinternal and tgname in ('admins_guard', 'admin_approvals_touch')));
select public._ga_check(104, 'C4 admin_approvals RLS 켜짐',
  (select relrowsecurity from pg_class where oid = 'public.admin_approvals'::regclass));
select public._ga_check(105, 'C5 admins_master_check 제약 1개(두 번 적용해도) · 마스터는 활성 총괄만',
  (select count(*) = 1 from pg_constraint where conrelid = 'public.admins'::regclass and contype = 'c' and conname = 'admins_master_check')
  and (select pg_get_constraintdef(oid) like '%is_master%owner%is_active%' from pg_constraint
        where conrelid = 'public.admins'::regclass and conname = 'admins_master_check'));
select public._ga_try(111, 'C11 대문자 이메일 막음', 'fail:23514',
  $q$insert into public.admin_approvals (email, status, name, role) values ('GA-X@example.invalid', 'pre_approved', '가', 'owner')$q$);
select public._ga_try(112, 'C12 앞뒤 공백 이메일 막음', 'fail:23514',
  $q$insert into public.admin_approvals (email, status, name, role) values (' ga-x@example.invalid', 'pre_approved', '가', 'owner')$q$);
select public._ga_try(113, 'C13 없는 상태 값 막음', 'fail:23514',
  $q$insert into public.admin_approvals (email, status, name, role) values ('ga-x@example.invalid', 'approved', '가', 'owner')$q$);
select public._ga_try(114, 'C14 사전 등록인데 역할 없음 막음', 'fail:23514',
  $q$insert into public.admin_approvals (email, status, name) values ('ga-x@example.invalid', 'pre_approved', '가')$q$);
select public._ga_try(115, 'C15 사전 등록 센터 관리자인데 센터 없음 막음', 'fail:23514',
  $q$insert into public.admin_approvals (email, status, name, role) values ('ga-x@example.invalid', 'pre_approved', '가', 'manager')$q$);
select public._ga_try(116, 'C16 요청(pending)인데 user_id 없음 막음', 'fail:23514',
  $q$insert into public.admin_approvals (email, status, name) values ('ga-x@example.invalid', 'pending', '가')$q$);
select public._ga_try(117, 'C17 빈 이름 막음', 'fail:23514',
  $q$insert into public.admin_approvals (email, status, name, role) values ('ga-x@example.invalid', 'pre_approved', '  ', 'owner')$q$);
select public._ga_try(118, 'C18 없는 역할 값 막음', 'fail:23514',
  $q$insert into public.admin_approvals (email, status, name, role) values ('ga-x@example.invalid', 'pre_approved', '가', 'center_admin')$q$);
select public._ga_try(119, 'C19 없는 센터 막음', 'fail:23503',
  $q$insert into public.admin_approvals (email, status, name, role, center_id) values ('ga-x@example.invalid', 'pre_approved', '가', 'manager', 'nowhere')$q$);

-- ===== 2xx 사전 등록 · 요청 · 승인 · 거절(서버 함수 invite-admin 이 쓰는 service_role 로) =====
set local role service_role;
select public._ga_try(201, 'F1 사전 등록(센터 관리자)', 'ok:1',
  $q$insert into public.admin_approvals (email, status, name, role, center_id) values ('ga-pre@example.invalid', 'pre_approved', '시험 사전', 'manager', 'songdo')$q$);
select public._ga_try(202, 'F2 사전 등록(총괄 관리자, 센터 없음)', 'ok:1',
  $q$insert into public.admin_approvals (email, status, name, role) values ('ga-pre-owner@example.invalid', 'pre_approved', '시험 사전 총괄', 'owner')$q$);
select public._ga_try(203, 'F3 같은 이메일 두 번 막음(기본 키)', 'fail:23505',
  $q$insert into public.admin_approvals (email, status, name, role) values ('ga-pre-owner@example.invalid', 'pre_approved', '다시', 'owner')$q$);
-- 첫 Google 로그인(claim): admins 에 넣고 사전 등록 줄을 지운다
select public._ga_try(204, 'F4 사전 등록 → 자동 편입(admins 추가)', 'ok:1',
  $q$insert into public.admins (id, name, role, center_id) select '00000000-0000-4000-8000-000000ca0005', name, role, center_id from public.admin_approvals where email = 'ga-pre@example.invalid' and status = 'pre_approved'$q$);
select public._ga_try(205, 'F5 사전 등록 줄 지움', 'ok:1',
  $q$delete from public.admin_approvals where email = 'ga-pre@example.invalid' and status = 'pre_approved'$q$);
select public._ga_try(206, 'F6 사전 등록 취소', 'ok:1',
  $q$delete from public.admin_approvals where email = 'ga-pre-owner@example.invalid' and status = 'pre_approved'$q$);
-- 미등록 Google 계정의 권한 요청 → 승인
select public._ga_try(211, 'F11 권한 요청(pending)', 'ok:1',
  $q$insert into public.admin_approvals (email, status, user_id, name) values ('ga-request@example.invalid', 'pending', '00000000-0000-4000-8000-000000ca0004', '시험 요청자')$q$);
select public._ga_try(212, 'F12 요청 승인(admins 추가, 역할 · 센터 지정)', 'ok:1',
  $q$insert into public.admins (id, name, role, center_id) select user_id, name, 'manager', 'cheongna' from public.admin_approvals where email = 'ga-request@example.invalid' and status = 'pending'$q$);
select public._ga_try(213, 'F13 요청 줄 지움', 'ok:1',
  $q$delete from public.admin_approvals where email = 'ga-request@example.invalid' and status = 'pending'$q$);
-- 다른 요청 → 거절
select public._ga_try(221, 'F21 권한 요청(관리자 아닌 계정)', 'ok:1',
  $q$insert into public.admin_approvals (email, status, user_id, name, created_at, updated_at) values ('ga-other@example.invalid', 'pending', '00000000-0000-4000-8000-000000ca0006', '시험 다른', now() - interval '1 day', now() - interval '1 day')$q$);
select public._ga_try(222, 'F22 요청 거절', 'ok:1',
  $q$update public.admin_approvals set status = 'rejected', reviewed_by = '00000000-0000-4000-8000-000000ca0001' where email = 'ga-other@example.invalid' and status = 'pending'$q$);
reset role;
select public._ga_check(207, 'F7 편입된 계정: 송도 관리자 · 활성 · 마스터 아님',
  (select role = 'manager' and center_id = 'songdo' and is_active and not is_master from public.admins where id = '00000000-0000-4000-8000-000000ca0005'));
select public._ga_check(214, 'F14 승인된 계정: 청라 관리자',
  (select role = 'manager' and center_id = 'cheongna' from public.admins where id = '00000000-0000-4000-8000-000000ca0004'));
select public._ga_check(215, 'F15 사전 등록 · 요청 줄이 남지 않음(거절 1건만)',
  (select count(*) = 1 from public.admin_approvals where email like 'ga-%@example.invalid'));
select public._ga_check(223, 'F23 거절 줄: 상태 · 확인한 사람 · updated_at 자동 갱신(created_at 은 그대로)',
  (select status = 'rejected' and reviewed_by = '00000000-0000-4000-8000-000000ca0001' and updated_at = now() and created_at < now()
     from public.admin_approvals where email = 'ga-other@example.invalid'));
-- 요청한 계정이 auth.users 에서 지워지면 요청 줄도 사라진다
delete from auth.users where id = '00000000-0000-4000-8000-000000ca0006';
select public._ga_check(224, 'F24 계정 삭제 → 요청 줄도 삭제(on delete cascade)',
  (select count(*) = 0 from public.admin_approvals where email = 'ga-other@example.invalid'));

-- ===== 3xx 마지막 활성 총괄 관리자 보호(아직 마스터 없음 — 마스터 규칙과 떼어 본다) =====
select public._ga_try(301, 'L1 총괄 2 비활성(다른 활성 총괄 있음)', 'ok:1',
  $q$update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(302, 'L2 마지막 활성 총괄 비활성 막음', 'fail:P0001',
  $q$update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(303, 'L3 마지막 활성 총괄 강등 막음', 'fail:P0001',
  $q$update public.admins set role = 'manager', center_id = 'songdo' where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(304, 'L4 마지막 활성 총괄 삭제 막음', 'fail:P0001',
  $q$delete from public.admins where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(305, 'L5 마지막 활성 총괄의 auth 계정 삭제도 막음(cascade)', 'fail:P0001',
  $q$delete from auth.users where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(306, 'L6 마지막 활성 총괄 이름 고치기는 됨', 'ok:1',
  $q$update public.admins set name = '시험 원장님' where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(307, 'L7 비활성 총괄을 운영실로 강등은 됨(활성 총괄 수 그대로)', 'ok:1',
  $q$update public.admins set role = 'manager', center_id = 'gimpo' where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(308, 'L8 운영실을 활성 총괄로 승격 · 다시 활성', 'ok:1',
  $q$update public.admins set role = 'owner', center_id = null, is_active = true where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(309, 'L9 활성 총괄이 둘이면 한 명 강등 됨', 'ok:1',
  $q$update public.admins set role = 'manager', center_id = 'songdo' where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(310, 'L10 다시 남은 한 명(총괄 2) 삭제 막음', 'fail:P0001',
  $q$delete from public.admins where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(311, 'L11 원장 다시 총괄로', 'ok:1',
  $q$update public.admins set role = 'owner', center_id = null where id = '00000000-0000-4000-8000-000000ca0001'$q$);
-- 총괄 관리자(로그인 사용자)가 Data API 로 직접 바꿔도 같은 보호(트리거는 역할과 상관없이 돈다)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0002","role":"authenticated"}', true);
set local role authenticated;
select public._ga_try(321, 'L21 총괄 2 가 원장 비활성(다른 활성 총괄 있음)', 'ok:1',
  $q$update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(322, 'L22 총괄 2 가 마지막 활성 총괄인 자기 자신 강등 막음', 'fail:P0001',
  $q$update public.admins set role = 'manager', center_id = 'songdo' where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(323, 'L23 총괄 2 가 원장 다시 활성', 'ok:1',
  $q$update public.admins set is_active = true where id = '00000000-0000-4000-8000-000000ca0001'$q$);
reset role;

-- ===== 4xx 최초 마스터 보호 =====
-- 표 제약 admins_master_check(마스터는 활성 총괄만): SQL Editor(postgres) 오조작도 막는다. 아직 마스터 없음.
select public._ga_try(391, 'K1 SQL Editor 실수: 센터 관리자를 마스터로 → 제약 막음', 'fail:23514',
  $q$update public.admins set is_master = true where id = '00000000-0000-4000-8000-000000ca0003'$q$);
select public._ga_try(392, 'K2 SQL Editor 실수: 비활성으로 바꾸며 마스터로 → 제약 막음', 'fail:23514',
  $q$update public.admins set is_master = true, is_active = false where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(393, 'K3 SQL Editor 실수: 마스터 지정과 함께 강등 → 제약 막음', 'fail:23514',
  $q$update public.admins set is_master = true, role = 'manager', center_id = 'songdo' where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(394, 'K4 SQL Editor 실수: 센터 관리자 마스터 줄 새로 넣기 → 제약 막음', 'fail:23514',
  $q$insert into public.admins (id, name, role, center_id, is_master) values ('00000000-0000-4000-8000-000000ca0006', '가', 'manager', 'songdo', true)$q$);
select public._ga_check(395, 'K5 K1~K4 뒤 마스터 없음 · 줄 그대로(총괄 2 활성 · 송도 운영실)',
  (select count(*) = 0 from public.admins where is_master)
  and (select is_active and role = 'owner' from public.admins where id = '00000000-0000-4000-8000-000000ca0002')
  and (select role = 'manager' from public.admins where id = '00000000-0000-4000-8000-000000ca0003')
  and not exists (select 1 from public.admins where id = '00000000-0000-4000-8000-000000ca0006'));
select public._ga_try(401, 'M1 SQL Editor(postgres)에서 마스터 지정', 'ok:1',
  $q$update public.admins set is_master = true where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(402, 'M2 마스터 두 명 막음(유니크 인덱스)', 'fail:23505',
  $q$update public.admins set is_master = true where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(403, 'M3 마스터 삭제 막음', 'fail:P0001',
  $q$delete from public.admins where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(404, 'M4 마스터 강등 막음', 'fail:P0001',
  $q$update public.admins set role = 'manager', center_id = 'songdo' where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(405, 'M5 마스터 해제 막음', 'fail:P0001',
  $q$update public.admins set is_master = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(406, 'M6 마스터 비활성 막음(다른 활성 총괄이 있어도)', 'fail:P0001',
  $q$update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(407, 'M7 마스터 auth 계정 삭제 막음(cascade)', 'fail:P0001',
  $q$delete from auth.users where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(408, 'M8 마스터 이름 고치기는 됨', 'ok:1',
  $q$update public.admins set name = '시험 마스터' where id = '00000000-0000-4000-8000-000000ca0001'$q$);
-- 다른 총괄 관리자(로그인 사용자 · Data API)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0002","role":"authenticated"}', true);
set local role authenticated;
select public._ga_try(411, 'M11 총괄 2 가 마스터 비활성 막음', 'fail:P0001',
  $q$update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(412, 'M12 총괄 2 가 마스터 강등 막음', 'fail:P0001',
  $q$update public.admins set role = 'manager', center_id = 'songdo' where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(413, 'M13 총괄 2 가 마스터 삭제 막음', 'fail:P0001',
  $q$delete from public.admins where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(414, 'M14 총괄 2 가 마스터 해제 막음', 'fail:P0001',
  $q$update public.admins set is_master = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(415, 'M15 로그인 사용자는 마스터 지정 못 함(자기 자신)', 'fail:42501',
  $q$update public.admins set is_master = true where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(416, 'M16 로그인 사용자는 마스터로 새 줄 못 넣음', 'fail:42501',
  $q$insert into public.admins (id, name, role, is_master) values ('00000000-0000-4000-8000-000000ca0004', '가', 'owner', true)$q$);
reset role;
set local role service_role;
select public._ga_try(421, 'M21 서버 함수(service_role)도 마스터 비활성 막음', 'fail:P0001',
  $q$update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(422, 'M22 서버 함수(service_role)도 마스터 지정 못 함', 'fail:42501',
  $q$update public.admins set is_master = true where id = '00000000-0000-4000-8000-000000ca0002'$q$);
select public._ga_try(423, 'M23 서버 함수(service_role)도 마스터 삭제 막음', 'fail:P0001',
  $q$delete from public.admins where id = '00000000-0000-4000-8000-000000ca0001'$q$);
reset role;
select public._ga_check(431, 'M31 마스터 줄 그대로(총괄 · 활성 · 마스터)',
  (select role = 'owner' and is_active and is_master from public.admins where id = '00000000-0000-4000-8000-000000ca0001'));
-- 긴급 복구(SQL Editor 에서 트리거를 거래 안에서 끔) 중에도 표 제약이 마스터 강등 · 비활성화를 막는다. 트리거는 바로 다시 켠다.
alter table public.admins disable trigger admins_guard;
select public._ga_try(441, 'K11 트리거 끔: 마스터 강등 → 제약 막음', 'fail:23514',
  $q$update public.admins set role = 'manager', center_id = 'songdo' where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(442, 'K12 트리거 끔: 마스터 비활성 → 제약 막음', 'fail:23514',
  $q$update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(443, 'K13 트리거 끔: 마스터 해제와 함께 비활성은 됨(제약은 마스터만 봄 — 긴급 복구 길)', 'ok:1',
  $q$update public.admins set is_master = false, is_active = false where id = '00000000-0000-4000-8000-000000ca0001'$q$);
select public._ga_try(444, 'K14 트리거 끔: 원래대로(마스터 · 활성)', 'ok:1',
  $q$update public.admins set is_master = true, is_active = true where id = '00000000-0000-4000-8000-000000ca0001'$q$);
alter table public.admins enable trigger admins_guard;
select public._ga_check(445, 'K15 트리거 다시 켜짐 · 마스터 줄 그대로',
  (select tgenabled = 'O' from pg_trigger where tgrelid = 'public.admins'::regclass and tgname = 'admins_guard')
  and (select role = 'owner' and is_active and is_master from public.admins where id = '00000000-0000-4000-8000-000000ca0001'));

-- ===== 5xx 비활성 즉시 차단(권한 함수) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0003","role":"authenticated"}', true);
set local role authenticated;
select public._ga_check(501, 'A1 활성 송도 운영실 can_manage(songdo) true', public.can_manage('songdo'));
select public._ga_check(502, 'A2 송도 운영실 can_manage(cheongna) false', not public.can_manage('cheongna'));
select public._ga_check(503, 'A3 송도 운영실 is_owner false', not public.is_owner());
reset role;
update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0003';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0003","role":"authenticated"}', true);
set local role authenticated;
select public._ga_check(504, 'A4 비활성 송도 운영실 can_manage(songdo) 바로 false', not public.can_manage('songdo'));
select public._ga_try(505, 'A5 비활성 송도 운영실 센터 정보 고치기 0줄', 'ok:0',
  $q$update public.centers set name = name where id = 'songdo'$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0002","role":"authenticated"}', true);
set local role authenticated;
select public._ga_check(511, 'A11 활성 총괄 2 is_owner true', public.is_owner());
select public._ga_check(512, 'A12 활성 총괄 2 can_manage(null) true', public.can_manage(null));
reset role;
update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ca0002';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0002","role":"authenticated"}', true);
set local role authenticated;
select public._ga_check(513, 'A13 비활성 총괄 2 is_owner 바로 false', not public.is_owner());
select public._ga_check(514, 'A14 비활성 총괄 2 can_manage(songdo) 바로 false', not public.can_manage('songdo'));
select public._ga_try(515, 'A15 비활성 총괄 2 관리자 줄 고치기 0줄(RLS)', 'ok:0',
  $q$update public.admins set name = '가' where id = '00000000-0000-4000-8000-000000ca0004'$q$);
reset role;

-- ===== 6xx admin_approvals 는 서버 함수만 =====
insert into public.admin_approvals (email, status, user_id, name) values
  ('ga-request2@example.invalid', 'pending', '00000000-0000-4000-8000-000000ca0004', '시험 요청 2');
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._ga_try(601, 'P1 방문자 조회 막음', 'fail:42501', $q$select * from public.admin_approvals$q$);
select public._ga_try(602, 'P2 방문자 넣기 막음', 'fail:42501',
  $q$insert into public.admin_approvals (email, status, user_id, name) values ('ga-x@example.invalid', 'pending', '00000000-0000-4000-8000-000000ca0004', '가')$q$);
select public._ga_try(603, 'P3 방문자 고치기 막음', 'fail:42501', $q$update public.admin_approvals set status = 'pre_approved', role = 'owner'$q$);
select public._ga_try(604, 'P4 방문자 지우기 막음', 'fail:42501', $q$delete from public.admin_approvals$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0004","role":"authenticated"}', true);
set local role authenticated;
select public._ga_try(611, 'P11 로그인 사용자(요청자) 조회 막음', 'fail:42501', $q$select * from public.admin_approvals$q$);
select public._ga_try(612, 'P12 로그인 사용자 스스로 사전 등록 막음', 'fail:42501',
  $q$insert into public.admin_approvals (email, status, name, role) values ('ga-x@example.invalid', 'pre_approved', '가', 'owner')$q$);
select public._ga_try(613, 'P13 로그인 사용자 자기 요청을 승인 상태로 고치기 막음', 'fail:42501',
  $q$update public.admin_approvals set status = 'pre_approved', role = 'owner' where email = 'ga-request2@example.invalid'$q$);
select public._ga_try(614, 'P14 로그인 사용자 지우기 막음', 'fail:42501', $q$delete from public.admin_approvals$q$);
select public._ga_try(615, 'P15 로그인 사용자 스스로 admins 넣기 막음(RLS)', 'fail:42501',
  $q$insert into public.admins (id, name, role) values ('00000000-0000-4000-8000-000000ca0004', '가', 'owner')$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0001","role":"authenticated"}', true);
set local role authenticated;
select public._ga_check(620, 'P20 활성 마스터는 is_owner true', public.is_owner());
select public._ga_try(621, 'P21 총괄 관리자도 표 직접 조회 막음(서버 함수만)', 'fail:42501', $q$select * from public.admin_approvals$q$);
select public._ga_try(622, 'P22 총괄 관리자도 표 직접 고치기 막음', 'fail:42501', $q$update public.admin_approvals set name = '가'$q$);
reset role;
select public._ga_check(631, 'P31 admin_approvals 권한에 anon · authenticated · PUBLIC 없음',
  (select not exists (
     select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
      where c.oid = 'public.admin_approvals'::regclass
        and (a.grantee = 0 or a.grantee in (select oid from pg_roles where rolname in ('anon', 'authenticated'))))));
select public._ga_check(632, 'P32 요청 줄 그대로(1건, pending)',
  (select count(*) = 1 from public.admin_approvals where email = 'ga-request2@example.invalid' and status = 'pending'));

-- ===== 9xx 되돌림 · 다시 적용 =====
-- ---- 되돌림 GA 본문 시작 ----
drop table if exists public.admin_approvals;
drop function if exists public.admin_approvals_touch();
drop trigger if exists admins_guard on public.admins;
drop function if exists public.admins_guard();
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins
    where id = auth.uid()
      and (role = 'owner' or (role = 'manager' and center_id = c))
  )
$$;
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where id = auth.uid() and role = 'owner')
$$;
do $r$
begin
  -- GA-5 의 ai_limits_read 는 admins.is_active 칸에 기대므로 칸을 지우기 전에 묶음 GA 전 모양으로 되돌린다(표가 없는 DB 는 건너뜀)
  if to_regclass('public.ai_limits') is not null then
    drop policy if exists "ai_limits_read" on public.ai_limits;
    create policy "ai_limits_read" on public.ai_limits for select to authenticated
      using (exists (select 1 from public.admins a where a.id = auth.uid()));
  end if;
end
$r$;
alter table public.admins drop constraint if exists admins_master_check;
drop index if exists public.admins_single_master_uq;
alter table public.admins drop column if exists is_active;
alter table public.admins drop column if exists is_master;
-- ---- 되돌림 GA 본문 끝 ----
select public._ga_check(901, 'R1 되돌림 뒤 admin_approvals 표 없음', to_regclass('public.admin_approvals') is null);
select public._ga_check(902, 'R2 되돌림 뒤 admins 칸 2개 없음',
  (select count(*) = 0 from information_schema.columns
    where table_schema = 'public' and table_name = 'admins' and column_name in ('is_master', 'is_active')));
select public._ga_check(903, 'R3 되돌림 뒤 트리거 · 함수 없음',
  (select count(*) = 0 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('admins_guard', 'admin_approvals_touch')));
select public._ga_check(904, 'R4 되돌림 뒤 권한 함수에 is_active 없음',
  (select bool_and(prosrc not like '%is_active%') from pg_proc where pronamespace = 'public'::regnamespace and proname in ('can_manage', 'is_owner')));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ca0002","role":"authenticated"}', true);
set local role authenticated;
select public._ga_check(905, 'R5 되돌림 뒤 총괄 2 는 다시 총괄(예전 판정)', public.is_owner());
reset role;
select public._ga_check(906, 'R6 되돌림 뒤 admins_master_check 없음 · ai_limits_read(있으면) 에 is_active 없음',
  not exists (select 1 from pg_constraint where conrelid = 'public.admins'::regclass and conname = 'admins_master_check')
  and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ai_limits' and policyname = 'ai_limits_read'
                    and qual like '%is_active%'));
-- ---- 묶음 GA 본문 마지막 시작 ----
-- GA-1 admins 칸
alter table public.admins add column if not exists is_master boolean not null default false;
alter table public.admins add column if not exists is_active boolean not null default true;
create unique index if not exists admins_single_master_uq on public.admins (is_master) where is_master;
-- 마스터는 활성 총괄만(SQL Editor 오조작 방지 — 긴급 복구로 트리거를 꺼도 남는 표 제약)
alter table public.admins drop constraint if exists admins_master_check;
alter table public.admins add constraint admins_master_check check (not is_master or (role = 'owner' and is_active));

-- GA-2 권한 함수: 비활성 관리자는 바로 권한 없음
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins
    where id = auth.uid()
      and is_active
      and (role = 'owner' or (role = 'manager' and center_id = c))
  )
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where id = auth.uid() and role = 'owner' and is_active)
$$;

-- GA-3 마스터 · 마지막 활성 총괄 관리자 보호
create or replace function public.admins_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $g$
declare
  api_role constant boolean := current_user in ('anon', 'authenticated', 'service_role');
  was_live_owner boolean;
  stays_live_owner boolean;
begin
  if tg_op = 'INSERT' then
    if new.is_master and api_role then
      raise exception 'admins_guard: 마스터 지정은 SQL Editor 에서만 할 수 있습니다.' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.is_master then
    if tg_op = 'DELETE' then
      raise exception 'admins_guard: 최초 마스터 계정은 지울 수 없습니다.' using errcode = 'P0001';
    end if;
    if new.id <> old.id or not new.is_master or new.role <> 'owner' or not new.is_active then
      raise exception 'admins_guard: 최초 마스터 계정의 권한은 해제 · 강등 · 비활성화할 수 없습니다.' using errcode = 'P0001';
    end if;
  elsif tg_op = 'UPDATE' and new.is_master and api_role then
    raise exception 'admins_guard: 마스터 지정은 SQL Editor 에서만 할 수 있습니다.' using errcode = '42501';
  end if;

  was_live_owner := old.role = 'owner' and old.is_active;
  stays_live_owner := tg_op = 'UPDATE' and new.id = old.id and new.role = 'owner' and new.is_active;
  if was_live_owner and not stays_live_owner then
    perform pg_advisory_xact_lock(hashtext('public.admins_guard'));
    if not exists (select 1 from public.admins a where a.id <> old.id and a.role = 'owner' and a.is_active) then
      raise exception 'admins_guard: 최소 1명의 활성 총괄 관리자가 필요합니다.' using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$g$;
revoke all on function public.admins_guard() from public, anon, authenticated;
drop trigger if exists admins_guard on public.admins;
create trigger admins_guard before insert or update or delete on public.admins
  for each row execute function public.admins_guard();

-- GA-4 사전 등록 · 승인 대기 요청
create table if not exists public.admin_approvals (
  email       text primary key check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  status      text not null check (status in ('pre_approved', 'pending', 'rejected')),
  user_id     uuid references auth.users(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 50),
  role        text check (role in ('owner', 'manager')),
  center_id   text references public.centers(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  constraint admin_approvals_pre_check check (
    status <> 'pre_approved'
    or (role is not null and (role = 'owner' or center_id is not null))
  ),
  constraint admin_approvals_pending_user check (
    status <> 'pending' or user_id is not null
  )
);
create index if not exists admin_approvals_status_idx on public.admin_approvals (status, created_at);

create or replace function public.admin_approvals_touch() returns trigger
language plpgsql set search_path = public, pg_temp as $t$
begin
  new.updated_at := now();
  return new;
end
$t$;
revoke all on function public.admin_approvals_touch() from public, anon, authenticated;
drop trigger if exists admin_approvals_touch on public.admin_approvals;
create trigger admin_approvals_touch before update on public.admin_approvals
  for each row execute function public.admin_approvals_touch();

alter table public.admin_approvals enable row level security;
revoke all on public.admin_approvals from public, anon, authenticated;
grant select, insert, update, delete on public.admin_approvals to service_role;
-- ---- 묶음 GA 본문 마지막 끝 ----
select public._ga_check(911, 'R11 다시 적용 뒤 칸 · 표 · 트리거 있음',
  (select count(*) = 2 from information_schema.columns
    where table_schema = 'public' and table_name = 'admins' and column_name in ('is_master', 'is_active'))
  and to_regclass('public.admin_approvals') is not null
  and (select count(*) = 2 from pg_trigger where not tgisinternal and tgname in ('admins_guard', 'admin_approvals_touch')));
select public._ga_check(912, 'R12 다시 적용 뒤 기존 줄은 활성 · 마스터 없음',
  (select bool_and(is_active and not is_master) from public.admins));
select public._ga_check(913, 'R13 다시 적용 뒤 admins_master_check 1개',
  (select count(*) = 1 from pg_constraint where conrelid = 'public.admins'::regclass and conname = 'admins_master_check'));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._ga_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._ga_result where got <> expected;
  raise exception E'GOOGLE_AUTH_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
