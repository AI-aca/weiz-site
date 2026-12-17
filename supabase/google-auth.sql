-- =====================================================================
-- 묶음 GA — 관리자 로그인 Google 권한 승인 전환(Item 149 PR 1, 원장님 승인 2026-12-17: 사전 등록 + 요청 승인 하이브리드)
--
-- ** 운영 DB 적용됨(2026-12-17 확인 — 총괄 읽기 전용 조회: admins.is_master · is_active 칸, admins_master_check, admins_guard 켜짐, admin_approvals 표,
--    can_manage · is_owner 와 정책 ai_limits_read 에 is_active 포함). 적용 시각은 기록이 없어 적지 않는다. **
--   시험: supabase/tests/google-auth-test.sql(이 묶음 본문 + 시험 + 되돌림 본문을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--   서버 함수: supabase/functions/invite-admin(claim · request_access · 승인 액션) — 이 묶음을 먼저 적용한 뒤 배포한다.
--
-- 만드는 것 · 바꾸는 것
--   GA-1 public.admins 칸 2개
--     * is_master boolean not null default false — 최초 마스터(slrudcast@gmail.com) 표시. 부분 유니크 인덱스 admins_single_master_uq 로 최대 1명.
--     * is_active boolean not null default true  — false 면 아래 권한 함수가 바로 false(JWT 만료 1시간을 기다리지 않음, 0초 차단).
--     * 표 제약 admins_master_check: check (not is_master or (role = 'owner' and is_active)) — 마스터는 활성 총괄만.
--       SQL Editor(postgres)에서 실수로 센터 관리자 · 비활성 줄을 마스터로 만들거나, 긴급 복구로 트리거를 끈 채 마스터를 강등 · 비활성화하는 것을 막는다(23514).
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
--   GA-5 admins 를 직접 읽는 기존 정책 · 함수에도 "and is_active"(0초 차단 — PR #219 채점 권고 #1). 이 파일 한 번 적용으로 함께 바뀐다.
--     * 정책 ai_limits_read(ai-write.sql 7B) — 비활성 관리자는 AI 상한 표를 읽지 못한다.
--     * 함수 ai_run_begin(ai-extract.sql 묶음 AE, 14개 인자) — 비활성 계정은 42501 ai_not_admin(AI 호출 횟수 차감 · 기록 줄 없음).
--       만든 뒤 pg_get_functiondef md5 = 738ecb92fafb9c70f75458eb69d9c171(ai-extract.sql 의 v_new_md5 와 같음).
--     * 함수 media_referenced(media-referenced.sql 묶음 MR) — 비활성 관리자는 42501. MR 이 적용된 DB 에서만 바꾼다(없으면 건너뜀 — 새로 만들지 않음).
--     * 전제: ai-write.sql 7A~7C · ai-extract.sql AE 적용 DB(운영 DB). 없으면 거래 전체가 멈춘다(바뀐 것 없음).
--     * 서버 함수 ai-write · ai-extract · ai-image 도 admins 의 is_active 를 읽어 false 면 403 으로 막는다 — 이 묶음을 먼저 적용한 뒤 배포한다
--       (적용 전 DB 에서는 is_active 칸이 없어 관리자 읽기가 실패한다 → 'db_read').
-- 바꾸지 않는 것: 다른 표 · 정책 · 함수 · 자료. 기존 admins 줄은 is_master false · is_active true 로 채워진다(지금과 같은 권한).
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/google-auth.sql
-- 다시 실행해도 안전하다(add column if not exists · create or replace · drop trigger/constraint/policy if exists · create table/index if not exists).
-- 마스터 지정(원장님이 Google 로 1회 로그인해 admins 에 들어온 뒤, SQL Editor 에서):
--   update public.admins a set is_master = true from auth.users u where a.id = u.id and lower(u.email) = 'slrudcast@gmail.com';
-- 적용 뒤 확인(읽기 전용):
--   select column_name, data_type, is_nullable, column_default from information_schema.columns
--    where table_schema = 'public' and table_name in ('admins', 'admin_approvals') order by table_name, ordinal_position;
--   select indexname, indexdef from pg_indexes where tablename = 'admins';
--   select tgname, tgenabled from pg_trigger where tgrelid in ('public.admins'::regclass, 'public.admin_approvals'::regclass) and not tgisinternal;
--   select relname, relrowsecurity, relacl from pg_class where relname = 'admin_approvals';   → relacl 에 anon · authenticated 없음
--   select prosrc like '%is_active%' from pg_proc where proname in ('can_manage', 'is_owner');  → 둘 다 true
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.admins'::regclass and conname = 'admins_master_check';  → 1줄
--   select proname, prosrc like '%is_active%' from pg_proc where proname in ('ai_run_begin', 'media_referenced');  → 둘 다 true
--   select md5(replace(pg_get_functiondef(oid), E'\r', '')) from pg_proc where proname = 'ai_run_begin';  → 738ecb92fafb9c70f75458eb69d9c171
--   select qual from pg_policies where policyname = 'ai_limits_read';  → is_active 포함
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

-- ---- 묶음 GA-5 본문 시작 ----
-- GA-5 admins 를 직접 읽는 기존 정책 · 함수도 비활성 관리자를 바로 막는다("and is_active" — 0초 차단, JWT 만료를 기다리지 않음).
--   전제: ai-write.sql 7A~7C · ai-extract.sql 묶음 AE 가 적용된 DB(운영 DB). 아니면 이 거래 전체가 멈춘다(바뀐 것 없음).
--   본문은 ai-write.sql 7B 의 ai_limits_read · ai-extract.sql 묶음 AE 의 ai_run_begin(들여쓰기까지 — pg_get_functiondef md5 가 같게) ·
--   media-referenced.sql 묶음 MR 의 media_referenced 와 글자 그대로 같다(supabase/functions/invite-admin/sql-sync.test.mjs 가 확인).
drop policy if exists "ai_limits_read" on public.ai_limits;
create policy "ai_limits_read" on public.ai_limits for select to authenticated
  using (exists (select 1 from public.admins a where a.id = auth.uid() and a.is_active));

  create or replace function public.ai_run_begin(
    p_user_id        uuid,
    p_user_role      text,
    p_center_id      text,
    p_post_id        bigint,
    p_template       text,
    p_model          text,
    p_thinking_level text,
    p_prompt_version text,
    p_mode           text,
    p_input_masked   jsonb,
    p_memo_masked    text,
    p_again_reason   text default null,
    p_masked_count   int  default 0,
    p_purpose        text default 'write',
    out run_id       bigint,
    out tries_left   int
  )
  language plpgsql security definer set search_path = public as $fn$
  declare
    lim      public.ai_limits%rowtype;
    day0     timestamptz := public.ai_day_start();
    used     int;
    n_user   int;
    n_center int;
    n_total  int;
    what     text;   -- 오류 DETAIL 앞말(write 는 빈 글자 — 지금 문구 그대로)
  begin
    if p_purpose is null or p_purpose not in ('write', 'extract', 'image') then
      raise exception 'ai_bad_purpose' using errcode = '22023', detail = '목적은 write · extract · image 중 하나입니다.';
    end if;

    -- 두 요청이 동시에 상한을 넘지 않게: 세기와 넣기를 한 잠금 안에서(거래가 끝나면 풀림). 목적과 상관없이 같은 잠금.
    perform pg_advisory_xact_lock(hashtext('public.ai_runs'));

    if not exists (select 1 from public.admins a
                    where a.id = p_user_id and a.is_active and a.role = p_user_role
                      and (a.role = 'owner' or a.center_id is not distinct from p_center_id)) then
      raise exception 'ai_not_admin' using errcode = '42501', detail = '관리자 계정 · 역할 · 센터가 맞지 않습니다.';
    end if;

    select * into lim from public.ai_limits where id = 1;
    if not found or not lim.enabled then
      raise exception 'ai_off' using detail = case p_purpose when 'write' then 'AI 문장 만들기가 꺼져 있습니다(ai_limits).'
                                                             when 'extract' then 'AI 자료 읽기가 꺼져 있습니다(ai_limits).'
                                                             else 'AI 이미지 만들기가 꺼져 있습니다(ai_limits).' end;
    end if;
    if p_purpose = 'write' then
      n_user := lim.per_user_day;     n_center := lim.per_center_day;     n_total := lim.total_day;     what := '';
    elsif p_purpose = 'extract' then
      n_user := lim.extract_user_day; n_center := lim.extract_center_day; n_total := lim.extract_total_day; what := '자료 읽기 · ';
    else
      n_user := lim.image_user_day;   n_center := lim.image_center_day;   n_total := lim.image_total_day;   what := '이미지 · ';
    end if;
    if n_user is null or n_center is null or n_total is null then
      raise exception 'ai_off' using detail = case p_purpose when 'write' then 'AI 문장 만들기가 꺼져 있습니다(ai_limits).'
                                                             when 'extract' then 'AI 자료 읽기가 꺼져 있습니다(ai_limits).'
                                                             else 'AI 이미지 만들기가 꺼져 있습니다(ai_limits).' end;
    end if;

    -- 글 1건당 횟수: 문장 만들기(write)만, 그 글의 write 줄만 센다
    if p_purpose = 'write' and p_post_id is not null then
      select count(*) into used from public.ai_runs where post_id = p_post_id and purpose = 'write';
      if used >= lim.per_post_tries then
        raise exception 'ai_limit_post' using detail = format('글 1건당 %s번 중 %s번을 썼습니다.', lim.per_post_tries, used);
      end if;
    end if;

    -- 하루 상한: 그 목적의 줄만, 그 목적의 숫자로
    select count(*) into used from public.ai_runs where user_id = p_user_id and purpose = p_purpose and created_at >= day0;
    if used >= n_user then
      raise exception 'ai_limit_user' using detail = format('%s사람별 하루 %s번 중 %s번을 썼습니다.', what, n_user, used);
    end if;

    if p_center_id is not null then
      select count(*) into used from public.ai_runs where center_id = p_center_id and purpose = p_purpose and created_at >= day0;
      if used >= n_center then
        raise exception 'ai_limit_center' using detail = format('%s센터별 하루 %s번 중 %s번을 썼습니다.', what, n_center, used);
      end if;
    end if;

    select count(*) into used from public.ai_runs where purpose = p_purpose and created_at >= day0;
    if used >= n_total then
      raise exception 'ai_limit_total' using detail = format('%s전체 하루 %s번 중 %s번을 썼습니다.', what, n_total, used);
    end if;

    insert into public.ai_runs (user_id, user_role, center_id, post_id, template, model, thinking_level, prompt_version, mode,
                                input_masked, memo_masked, again_reason, masked_count, purpose)
    values (p_user_id, p_user_role, p_center_id, p_post_id, p_template, p_model, p_thinking_level, p_prompt_version, p_mode,
            coalesce(p_input_masked, '{}'::jsonb), p_memo_masked, p_again_reason, coalesce(p_masked_count, 0), p_purpose)
    returning id into run_id;

    if p_purpose = 'write' and p_post_id is not null then
      select lim.per_post_tries - count(*) into tries_left from public.ai_runs where post_id = p_post_id and purpose = 'write';
    end if;
  end
  $fn$;
  revoke execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)
    from public, anon, authenticated;
  grant  execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)
    to service_role;

-- media_referenced 는 묶음 MR 을 적용한 DB 에서만 바꾼다(MR 미적용 DB 에 새로 만들지 않는다 — MR 은 따로 승인 · 적용).
--   MR 을 이 묶음 뒤에 적용하면 media-referenced.sql 본문에 이미 "and is_active" 가 있다. 실행 권한은 create or replace 라 그대로 남는다.
do $ga5$
begin
  if to_regprocedure('public.media_referenced(text[])') is not null then
    execute $sql$
create or replace function public.media_referenced(urls text[]) returns text[]
language plpgsql stable security definer set search_path = public, pg_temp as $mr$
begin
  if not exists (select 1 from public.admins where id = auth.uid() and is_active) then
    raise exception 'media_referenced: 관리자만 쓸 수 있습니다.' using errcode = '42501';
  end if;
  if urls is null or cardinality(urls) = 0 then
    return '{}'::text[];
  end if;
  if cardinality(urls) > 200 then
    raise exception 'media_referenced: 한 번에 200개까지입니다(%개).', cardinality(urls) using errcode = '22023';
  end if;
  return coalesce((
    select array_agg(distinct q.u order by q.u)
      from (select t.u, public.media_path(t.u) as mp from unnest(urls) as t(u)) as q   -- 주소마다 한 번만 셈
     where q.mp is not null
       and q.mp in (
         select public.media_path(x.v)
           from public.posts p
           cross join lateral (
             select p.cover_url
             union all
             select e ->> 'url' from jsonb_array_elements(case when jsonb_typeof(p.images) = 'array' then p.images else '[]'::jsonb end) e
             union all
             select e ->> 'thumb' from jsonb_array_elements(case when jsonb_typeof(p.images) = 'array' then p.images else '[]'::jsonb end) e
             union all
             select e ->> 'url' from jsonb_array_elements(case when jsonb_typeof(p.attachments) = 'array' then p.attachments else '[]'::jsonb end) e
           ) as x(v)
          where x.v is not null
       )
  ), '{}'::text[]);
end
$mr$
$sql$;
  end if;
end
$ga5$;
-- ---- 묶음 GA-5 본문 끝 ----

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 칸을 바로 알게

-- =====================================================================
-- 되돌림(필요할 때만). 서버 함수(invite-admin)를 먼저 이전 판으로 되돌린 뒤 실행한다.
--   admin_approvals 의 사전 등록 · 대기 요청 기록과 admins.is_master · is_active 값은 지워진다(비활성 관리자는 다시 권한이 생긴다 —
--   되돌리기 전에 비활성 계정을 지우거나 Auth 차단(ban)이 걸려 있는지 확인한다).
--   GA-5: 정책 ai_limits_read 는 아래 본문이 묶음 GA 전 모양으로 되돌린다(칸을 지우려면 먼저 되돌려야 함). 함수 ai_run_begin · media_referenced 는
--   is_active 칸이 없으면 부를 때 42703 으로 멈춘다(막힌 쪽으로 실패) — 되살리려면 git 이력(2daa90f)의 ai-extract.sql 묶음 AE 의 ai_run_begin ·
--   media-referenced.sql 묶음 MR 의 media_referenced 를 SQL Editor 에서 다시 실행한다(서버 함수 ai-write · ai-extract · ai-image 도 이전 판으로).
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
--   do $r$
--   begin
--     -- GA-5 의 ai_limits_read 는 admins.is_active 칸에 기대므로 칸을 지우기 전에 묶음 GA 전 모양으로 되돌린다(표가 없는 DB 는 건너뜀)
--     if to_regclass('public.ai_limits') is not null then
--       drop policy if exists "ai_limits_read" on public.ai_limits;
--       create policy "ai_limits_read" on public.ai_limits for select to authenticated
--         using (exists (select 1 from public.admins a where a.id = auth.uid()));
--     end if;
--   end
--   $r$;
--   alter table public.admins drop constraint if exists admins_master_check;
--   drop index if exists public.admins_single_master_uq;
--   alter table public.admins drop column if exists is_active;
--   alter table public.admins drop column if exists is_master;
--   -- ---- 되돌림 GA 본문 끝 ----
--   commit;
--   notify pgrst, 'reload schema';
-- =====================================================================
