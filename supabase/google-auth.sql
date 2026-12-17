-- =====================================================================
-- 묶음 GA — 관리자 로그인 Google 권한 승인 전환(Item 149 PR 1, 원장님 승인 2026-12-17: 사전 등록 + 요청 승인 하이브리드)
--
-- ** 운영 DB 에는 아직 적용하지 않았다(PR 채점 · 병합 뒤 총괄이 원장님 확인 하에 적용). **
--   시험: supabase/tests/google-auth-test.sql(이 묶음 본문 + 시험 + 되돌림 본문을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--   서버 함수: supabase/functions/invite-admin(claim · request_access · 승인 액션) — 이 묶음을 먼저 적용한 뒤 배포한다.
--
-- 만드는 것 · 바꾸는 것
--   GA-1 public.admins 칸 2개
--     * is_master boolean not null default false — 최초 마스터(slrudcast@gmail.com) 표시. 부분 유니크 인덱스 admins_single_master_uq 로 최대 1명.
--     * is_active boolean not null default true  — false 면 아래 권한 함수가 바로 false(JWT 만료 1시간을 기다리지 않음, 0초 차단).
--   GA-2 public.can_manage(c) · public.is_owner() 에 "and is_active" 를 더한다(나머지 판정 그대로, 권한 · security definer · search_path 그대로).
--   GA-3 트리거 admins_guard(BEFORE INSERT · UPDATE · DELETE, 모든 역할 — postgres 포함)
--     * 마스터 행(is_master = true): 삭제 · 강등(role <> 'owner') · is_master 해제 · 비활성화(is_active = false) · id 변경 막음.
--     * is_master 를 켜는 것(INSERT · UPDATE)은 SQL Editor(postgres 등)만 — anon · authenticated · service_role 은 막음.
--     * 마지막 활성 총괄 관리자(role = 'owner' and is_active)의 삭제 · 강등 · 비활성화 막음(동시 요청은 advisory 잠금으로 한 줄씩).
--       auth.users 에서 그 계정을 지우는 것도(on delete cascade) 같은 이유로 실패한다.
--     * 긴급 복구(SQL Editor 에서만): begin; alter table public.admins disable trigger admins_guard; … ; alter table public.admins enable trigger admins_guard; commit;
--   GA-4 표 public.admin_approvals — 사전 등록(pre_approved) · 승인 대기 요청(pending) · 거절(rejected)을 한 표에.
--     * email 기본 키(소문자 · 앞뒤 공백 없음 · 3~254자). pending 은 user_id 필수, pre_approved 는 role 필수(manager 면 center_id 필수).
--     * RLS 켬 + 정책 없음 + anon · authenticated · PUBLIC 권한 전부 회수 → 서버 함수(service_role, RLS 우회)만 읽고 쓴다(권한은 명시해서 준다).
--     * updated_at 은 UPDATE 때 트리거(admin_approvals_touch)가 now() 로 고친다.
-- 바꾸지 않는 것: 다른 표 · 정책 · 함수 · 자료. 기존 admins 줄은 is_master false · is_active true 로 채워진다(지금과 같은 권한).
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/google-auth.sql
-- 다시 실행해도 안전하다(add column if not exists · create or replace · drop trigger if exists · create table/index if not exists).
-- 마스터 지정(원장님이 Google 로 1회 로그인해 admins 에 들어온 뒤, SQL Editor 에서):
--   update public.admins a set is_master = true from auth.users u where a.id = u.id and lower(u.email) = 'slrudcast@gmail.com';
-- 적용 뒤 확인(읽기 전용):
--   select column_name, data_type, is_nullable, column_default from information_schema.columns
--    where table_schema = 'public' and table_name in ('admins', 'admin_approvals') order by table_name, ordinal_position;
--   select indexname, indexdef from pg_indexes where tablename = 'admins';
--   select tgname, tgenabled from pg_trigger where tgrelid in ('public.admins'::regclass, 'public.admin_approvals'::regclass) and not tgisinternal;
--   select relname, relrowsecurity, relacl from pg_class where relname = 'admin_approvals';   → relacl 에 anon · authenticated 없음
--   select prosrc like '%is_active%' from pg_proc where proname in ('can_manage', 'is_owner');  → 둘 다 true
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 GA 본문 시작 ----
-- GA-1 admins 칸
alter table public.admins add column if not exists is_master boolean not null default false;
alter table public.admins add column if not exists is_active boolean not null default true;
create unique index if not exists admins_single_master_uq on public.admins (is_master) where is_master;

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

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 칸을 바로 알게

-- =====================================================================
-- 되돌림(필요할 때만). 서버 함수(invite-admin)를 먼저 이전 판으로 되돌린 뒤 실행한다.
--   admin_approvals 의 사전 등록 · 대기 요청 기록과 admins.is_master · is_active 값은 지워진다(비활성 관리자는 다시 권한이 생긴다 —
--   되돌리기 전에 비활성 계정을 지우거나 Auth 차단(ban)이 걸려 있는지 확인한다).
--   begin;
--   -- ---- 되돌림 GA 본문 시작 ----
--   drop table if exists public.admin_approvals;
--   drop function if exists public.admin_approvals_touch();
--   drop trigger if exists admins_guard on public.admins;
--   drop function if exists public.admins_guard();
--   create or replace function public.can_manage(c text) returns boolean
--   language sql stable security definer set search_path = public as $$
--     select exists (
--       select 1 from admins
--       where id = auth.uid()
--         and (role = 'owner' or (role = 'manager' and center_id = c))
--     )
--   $$;
--   create or replace function public.is_owner() returns boolean
--   language sql stable security definer set search_path = public as $$
--     select exists (select 1 from admins where id = auth.uid() and role = 'owner')
--   $$;
--   drop index if exists public.admins_single_master_uq;
--   alter table public.admins drop column if exists is_active;
--   alter table public.admins drop column if exists is_master;
--   -- ---- 되돌림 GA 본문 끝 ----
--   commit;
--   notify pgrst, 'reload schema';
-- =====================================================================
