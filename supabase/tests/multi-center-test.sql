-- =====================================================================
-- 묶음 MC(센터 관리자 여러 센터) 시험 — supabase/multi-center.sql 의 본문 · 되돌림 본문(supabase/multi-center-revert.sql) + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표 · 칸 · 함수 · 정책 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 MC 도 이 거래 안에서만 적용한다(본문은 multi-center.sql · multi-center-revert.sql 의 본문과 글자 그대로 같다 —
--     supabase/tests/multi-center-sql.test.mjs 가 확인).
--   * 가짜 계정 3개(이메일 @example.invalid, id …0000006c0001~6c0003)와 가짜 줄(제목 · 이름 "MC시험", 송도 · 청라 · 시흥배곧 센터),
--     시험 도구(표 public._mc_result, 함수 public._mc_try · _mc_phase)는 거래 안에서만 존재한다. 기존 줄은 읽거나 고치지 않는다
--     (센터 줄은 name = name 으로 같은 값만 다시 쓰고 rollback).
--   * 쓰기 시험(글 · 예약 · 설명회 · 실적 넣기 · 센터 고치기 · 사진 칸)은 하나마다 작은 되돌림(예외)으로 끝나 다음 시험에 남지 않는다.
-- 실행(승인 뒤에만, 운영 DB 는 묶음 MC 적용 전에):
--   SQL Editor 에 붙여넣고 Run, 또는 npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/multi-center-test.sql
-- 결과: 오류 문구 "MULTI_CENTER_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 실행 뒤 확인(읽기 전용): select to_regclass('public.admin_centers'), to_regclass('public._mc_result');  → 둘 다 null(적용 전 DB),
--   select count(*) from auth.users where email like 'mc-test-%@example.invalid';  → 0
-- 사람: O 총괄 관리자, M1 송도 관리자(센터 1곳), M2 송도 관리자 + 청라 더 맡음(묶음 적용 뒤에만 줄이 생김). 세 번째 센터 = 시흥배곧(baegot).
-- 단계: 1xxx 묶음 전(M2 는 송도만) · 3xxx 묶음 뒤(M2 는 송도 · 청라) · 4xxx 더 맡은 센터 표 · 맞추기 함수 · 사전 등록 칸 · 비활성
--       5xxx 다시 적용 뒤 · 7xxx 되돌림(대표 센터만 남김) 뒤(M2 는 송도만) · 9xxx 함수 본문 md5 · 정책 수
-- 표마다(사람 3 × 센터 3): 글 읽기 · 넣기 · 고치기, 글 자료 · 조회 수 읽기, 예약 읽기 · 고치기, 설명회 읽기 · 넣기, 실적 입력(result_entries) 읽기 · 넣기,
--   옛 실적(results) 읽기, 센터 고치기, 사진 칸(storage.objects — 있으면), can_manage, 내려받기 확인(admin_export_check — 묶음 SX 가 있으면),
--   AI 호출 시작(ai_run_begin — service_role, 관리자 확인만 봄: 42501 이면 막힘).
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._mc_result (seq int, label text, expected text, got text);
grant select, insert on public._mc_result to anon, authenticated, service_role;

-- p_sql 을 p_role(p_uid) 로 실행해 'ok:<줄 수>' 또는 'fail:<SQLSTATE>' 를 남기고, 바뀐 것은 되돌린다(예외 MCOK0)
create function public._mc_try(p_seq int, p_label text, p_expected text, p_role text, p_uid uuid, p_sql text) returns void
language plpgsql as $f$
declare
  n bigint;
  v text;
begin
  begin
    perform set_config('request.jwt.claims',
      case when p_uid is null then json_build_object('role', p_role)::text
           else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
    execute format('set local role %I', p_role);
    execute p_sql;
    get diagnostics n = row_count;
    raise exception using errcode = 'MCOK0', message = n::text;
  exception
    when sqlstate 'MCOK0' then v := 'ok:' || sqlerrm;
    when others then v := 'fail:' || sqlstate;
  end;
  insert into public._mc_result values (p_seq, p_label, p_expected, v);
end $f$;

create function public._mc_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._mc_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;

-- 사람 3 × 센터 3 의 표마다 시험. p_m2 = M2 가 맡았다고 볼 센터
create function public._mc_phase(p_base int, p_phase text, p_m2 text[]) returns void
language plpgsql as $f$
declare
  u record;
  c text;
  ci int := 0;
  ok boolean;
  s int;
  l text;
  pid bigint;
begin
  for u in
    select * from (values (0, 'O', '00000000-0000-4000-8000-0000006c0001'::uuid, 'owner'),
                          (1, 'M1', '00000000-0000-4000-8000-0000006c0002'::uuid, 'manager'),
                          (2, 'M2', '00000000-0000-4000-8000-0000006c0003'::uuid, 'manager')) as t(i, who, id, role)
  loop
    ci := 0;
    foreach c in array array['songdo', 'cheongna', 'baegot'] loop
      ok := u.who = 'O' or (u.who = 'M1' and c = 'songdo') or (u.who = 'M2' and c = any (p_m2));
      s := p_base + u.i * 100 + ci * 30;
      l := format('%s %s %s ', p_phase, u.who, c);
      select id into pid from public.posts where title = 'MC시험 글 ' || c;
      perform public._mc_try(s + 1, l || '글 읽기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format('select 1 from public.posts where id = %s', pid));
      perform public._mc_try(s + 2, l || '글 넣기(임시저장)', case when ok then 'ok:1' else 'fail:42501' end, 'authenticated', u.id,
        format($q$insert into public.posts (type, center_id, title, status) values ('notice', %L, 'MC시험 새 글', 'draft')$q$, c));
      perform public._mc_try(s + 3, l || '글 고치기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format($q$update public.posts set summary = 'MC시험 고침' where id = %s$q$, pid));
      perform public._mc_try(s + 4, l || '글 자료 읽기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format('select 1 from public.post_sources where post_id = %s', pid));
      perform public._mc_try(s + 5, l || '글 조회 수 읽기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format('select 1 from public.post_views where post_id = %s', pid));
      perform public._mc_try(s + 6, l || '예약 읽기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format($q$select 1 from public.inquiries where student_name = 'MC시험' and center_id = %L$q$, c));
      perform public._mc_try(s + 7, l || '예약 고치기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format($q$update public.inquiries set status = 'contacted' where student_name = 'MC시험' and center_id = %L$q$, c));
      perform public._mc_try(s + 8, l || '설명회 읽기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format($q$select 1 from public.events where title = 'MC시험 설명회' and center_id = %L$q$, c));
      perform public._mc_try(s + 9, l || '설명회 넣기(임시저장)', case when ok then 'ok:1' else 'fail:42501' end, 'authenticated', u.id,
        format($q$insert into public.events (center_id, title, event_at, status) values (%L, 'MC시험 새 설명회', now() + interval '30 days', 'draft')$q$, c));
      perform public._mc_try(s + 10, l || '실적 입력 읽기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format($q$select id from public.result_entries where institution = 'MC시험 대회' and center_id = %L$q$, c));
      perform public._mc_try(s + 11, l || '실적 입력 넣기(숨김)', case when ok then 'ok:1' else 'fail:42501' end, 'authenticated', u.id,
        format($q$insert into public.result_entries (center_id, center_ids, category, institution, student_name, is_visible)
                  values (%L, array[%L], 'contest', 'MC시험 대회', 'MC새줄', false)$q$, c, c));
      perform public._mc_try(s + 12, l || '옛 실적 읽기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format($q$select 1 from public.results where category = 'MC시험' and center_id = %L$q$, c));
      perform public._mc_try(s + 13, l || '센터 정보 고치기', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format('update public.centers set name = name where id = %L', c));
      perform public._mc_try(s + 14, l || 'can_manage', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
        format('select 1 where public.can_manage(%L)', c));
      if to_regclass('storage.objects') is not null then
        perform public._mc_try(s + 15, l || '사진 칸 넣기', case when ok then 'ok:1' else 'fail:42501' end, 'authenticated', u.id,
          format($q$insert into storage.objects (bucket_id, name) values ('media', %L)$q$, c || '/mc-test/x.webp'));
      end if;
      if to_regprocedure('public.admin_export_check(text, text)') is not null then
        perform public._mc_try(s + 16, l || '예약 명단 내려받기 확인', case when ok then 'ok:1' else 'ok:0' end, 'authenticated', u.id,
          format($q$select 1 where public.admin_export_check('inquiries', %L)$q$, c));
      end if;
      -- AI 호출 시작: 관리자 확인(42501 ai_not_admin)만 본다. 통과하면 그 뒤(AI 꺼짐 · 상한 · 넣기)는 무엇이든 "막히지 않음"
      perform public._mc_try(s + 17, l || 'AI 호출 시작(관리자 확인)', case when ok then 'pass' else 'fail:42501' end, 'service_role', null,
        format($q$select public.ai_run_begin(%L::uuid, %L, %L, null, 'general_notice', 'mc-test', 'low', 'mc', 'write', '{}'::jsonb, null)$q$,
               u.id, u.role, case when u.who = 'O' then null else c end));
      update public._mc_result set got = 'pass' where seq = s + 17 and got <> 'fail:42501';
      ci := ci + 1;
    end loop;
  end loop;
end $f$;
grant execute on function public._mc_try(int, text, text, text, uuid, text), public._mc_check(int, text, boolean) to anon, authenticated, service_role;

-- ===== 가짜 계정 · 가짜 줄(거래 안에서만) =====
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000006c0001', 'mc-test-owner@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000006c0002', 'mc-test-m1@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000006c0003', 'mc-test-m2@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000006c0001', 'MC시험 총괄', 'owner', null),
  ('00000000-0000-4000-8000-0000006c0002', 'MC시험 송도', 'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000006c0003', 'MC시험 둘', 'manager', 'songdo');
insert into public.posts (type, center_id, title, status)
  select 'notice', c, 'MC시험 글 ' || c, 'draft' from unnest(array['songdo', 'cheongna', 'baegot']) as t(c);
insert into public.post_sources (post_id) select id from public.posts where title like 'MC시험 글 %';
insert into public.post_views (post_id) select id from public.posts where title like 'MC시험 글 %';
insert into public.inquiries (center_id, kind, student_name, parent_phone, privacy_agreed)
  select c, 'test', 'MC시험', '010-0000-0000', true from unnest(array['songdo', 'cheongna', 'baegot']) as t(c);
insert into public.events (center_id, title, event_at, status)
  select c, 'MC시험 설명회', now() + interval '30 days', 'draft' from unnest(array['songdo', 'cheongna', 'baegot']) as t(c);
insert into public.result_entries (center_id, center_ids, category, institution, student_name, is_visible)
  select c, array[c], 'contest', 'MC시험 대회', 'MC시험', false from unnest(array['songdo', 'cheongna', 'baegot']) as t(c);
insert into public.results (center_id, year, category, is_visible)
  select c, 2026, 'MC시험', false from unnest(array['songdo', 'cheongna', 'baegot']) as t(c);

-- ===== 1xxx 묶음 전: 모두 지금과 같음(M2 는 대표 센터 송도만) =====
select public._mc_phase(1000, '묶음 전', array['songdo']);
create temp table _mc_policies on commit drop as
  select schemaname, tablename, policyname, cmd, roles::text as roles, qual, with_check from pg_policies
   where coalesce(qual, '') ~ 'can_manage' or coalesce(with_check, '') ~ 'can_manage';

-- ===== 묶음 MC 적용(거래 안에서만) =====
-- ---- 묶음 MC 본문 시작 ----
do $mc$
declare
  v_bad text := '';
  r record;
begin
  -- 적용 전 확인: 함수 둘이 알려진 본문(옛 값 · 이 묶음 값)인지, admins.center_id 를 읽는 다른 함수 · 정책이 없는지
  for r in
    select x.sig, x.known, (select md5(replace(pg_get_functiondef(to_regprocedure(x.sig)), E'\r', ''))
                              where to_regprocedure(x.sig) is not null) as m_now
      from (values
    ('public.can_manage(text)', array['a3b4e63ebeb8f17044ea70895a9fd8f6', 'fd5cda67a8baee2af76560e192106c88']),
    ('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)',
       array['738ecb92fafb9c70f75458eb69d9c171', 'fe78bcbb66b2a5ad0c0925a001cc2bd5'])
      ) as x(sig, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', replace(split_part(r.sig, '(', 1), 'public.', ''), coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  for r in
    select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'admins' and p.prosrc ~ 'center_id'
       and p.proname not in ('can_manage', 'ai_run_begin', 'admin_centers_set', 'audit_log_write', 'audit_row_change', 'audit_result_entries', 'inquiries_entry_stamp')
  loop
    v_bad := v_bad || format(' 함수 %s(admins · center_id 를 읽음)', r.proname);
  end loop;
  for r in
    select schemaname, tablename, policyname from pg_policies
     where (coalesce(qual, '') ~ 'admins' or coalesce(with_check, '') ~ 'admins')
       and not (schemaname = 'public' and policyname in ('ai_limits_read', 'admin_centers_read'))
  loop
    v_bad := v_bad || format(' 정책 %s.%s(admins 를 읽음)', r.tablename, r.policyname);
  end loop;
  if v_bad <> '' then
    raise exception '알려진 모양과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$mc$;

-- MC-1 더 맡은 센터
create table if not exists public.admin_centers (
  admin_id   uuid not null references public.admins(id) on delete cascade,
  center_id  text not null references public.centers(id),
  created_at timestamptz not null default now(),
  primary key (admin_id, center_id)
);
create index if not exists admin_centers_center_idx on public.admin_centers (center_id);
alter table public.admin_centers enable row level security;
revoke all on public.admin_centers from public, anon, authenticated;
grant select on public.admin_centers to authenticated;
grant select, insert, update, delete on public.admin_centers to service_role;
drop policy if exists "admin_centers_read" on public.admin_centers;
create policy "admin_centers_read" on public.admin_centers for select to authenticated
  using (admin_id = auth.uid() or public.is_owner());

-- MC-2 사전 등록에 더 맡을 센터
alter table public.admin_approvals add column if not exists extra_center_ids text[] not null default '{}';
alter table public.admin_approvals drop constraint if exists admin_approvals_extra_check;
alter table public.admin_approvals add constraint admin_approvals_extra_check check (
  array_position(extra_center_ids, null) is null
  and cardinality(extra_center_ids) <= 4
  and (cardinality(extra_center_ids) = 0
       or (role = 'manager' and center_id is not null and not (center_id = any (extra_center_ids))))
);

-- MC-3 맡은 센터 맞추기(서버 함수 invite-admin 이 service_role 로 부른다)
create or replace function public.admin_centers_set(p_admin uuid, p_centers text[]) returns text[]
language plpgsql set search_path = public, pg_temp as $set$
declare
  a         public.admins%rowtype;
  v_set     text[];
  v_primary text;
begin
  select * into a from public.admins where id = p_admin for update;
  if not found then
    raise exception 'admin_centers_set: 관리자 목록에 없는 계정입니다.' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(distinct c), '{}') into v_set from unnest(coalesce(p_centers, '{}')) as t(c) where c is not null;
  if a.role = 'owner' then
    if cardinality(v_set) > 0 then
      raise exception 'admin_centers_set: 총괄 관리자에게는 센터를 정하지 않습니다.' using errcode = '22023';
    end if;
    delete from public.admin_centers where admin_id = p_admin;
    return '{}'::text[];
  end if;
  if cardinality(v_set) = 0 then
    raise exception 'admin_centers_set: 센터 관리자는 센터가 1곳 이상 있어야 합니다.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_set) as t(c) where not exists (select 1 from public.centers x where x.id = t.c)) then
    raise exception 'admin_centers_set: 없는 센터가 있습니다.' using errcode = '22023';
  end if;
  v_primary := case when a.center_id = any (v_set) then a.center_id
                    else (select x.id from public.centers x where x.id = any (v_set) order by x.sort_order, x.id limit 1) end;
  if v_primary is distinct from a.center_id then
    update public.admins set center_id = v_primary where id = p_admin;
  end if;
  delete from public.admin_centers where admin_id = p_admin and (center_id = v_primary or not (center_id = any (v_set)));
  insert into public.admin_centers (admin_id, center_id)
    select p_admin, t.c from unnest(v_set) as t(c) where t.c <> v_primary
    on conflict do nothing;
  return (select array_agg(x.id order by x.sort_order, x.id) from public.centers x where x.id = any (v_set));
end
$set$;
revoke all on function public.admin_centers_set(uuid, text[]) from public, anon, authenticated;
grant execute on function public.admin_centers_set(uuid, text[]) to service_role;

-- MC-4 권한 함수: 대표 센터 또는 더 맡은 센터
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins a
    where a.id = auth.uid()
      and a.is_active
      and (a.role = 'owner'
           or (a.role = 'manager'
               and (a.center_id = c
                    or exists (select 1 from admin_centers x where x.admin_id = a.id and x.center_id = c))))
  )
$$;

-- MC-5 AI 호출 시작: 그 사람이 맡은 센터(대표 · 더 맡은)의 글이면 통과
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
                      and (a.role = 'owner' or a.center_id is not distinct from p_center_id
                           or exists (select 1 from public.admin_centers x where x.admin_id = a.id and x.center_id = p_center_id))) then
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
-- ---- 묶음 MC 본문 끝 ----
-- M2 에게 청라를 더 맡긴다(서버 함수 invite-admin 과 같은 길 — service_role 로 맞추기 함수)
set local role service_role;
select public.admin_centers_set('00000000-0000-4000-8000-0000006c0003', array['cheongna', 'songdo']);
reset role;

-- ===== 3xxx 묶음 뒤: M2 는 송도 · 청라, 시흥배곧은 막힘. O · M1 은 그대로 =====
select public._mc_phase(3000, '묶음 뒤', array['songdo', 'cheongna']);

-- ===== 4xxx 더 맡은 센터 표 · 맞추기 함수 · 사전 등록 칸 · 비활성 =====
select public._mc_check(4001, '대표 센터는 그대로 송도', (select center_id = 'songdo' from public.admins where id = '00000000-0000-4000-8000-0000006c0003'));
select public._mc_check(4002, '더 맡은 센터 줄은 청라 1줄(대표 센터는 줄 없음)',
  (select array_agg(center_id) = array['cheongna'] from public.admin_centers where admin_id = '00000000-0000-4000-8000-0000006c0003'));
select public._mc_try(4003, 'M2 는 자기 줄을 읽음', 'ok:1', 'authenticated', '00000000-0000-4000-8000-0000006c0003',
  $q$select 1 from public.admin_centers where admin_id = '00000000-0000-4000-8000-0000006c0003'$q$);
select public._mc_try(4004, 'M1 은 남의 줄을 못 읽음', 'ok:0', 'authenticated', '00000000-0000-4000-8000-0000006c0002',
  $q$select 1 from public.admin_centers where admin_id = '00000000-0000-4000-8000-0000006c0003'$q$);
select public._mc_try(4005, '총괄은 읽음', 'ok:1', 'authenticated', '00000000-0000-4000-8000-0000006c0001',
  $q$select 1 from public.admin_centers where admin_id = '00000000-0000-4000-8000-0000006c0003'$q$);
select public._mc_try(4006, '로그인 안 한 사람(anon)은 표를 못 읽음', 'fail:42501', 'anon', null, 'select 1 from public.admin_centers');
select public._mc_try(4007, 'M2 가 스스로 센터를 더하지 못함', 'fail:42501', 'authenticated', '00000000-0000-4000-8000-0000006c0003',
  $q$insert into public.admin_centers (admin_id, center_id) values ('00000000-0000-4000-8000-0000006c0003', 'baegot')$q$);
select public._mc_try(4008, '총괄도 화면에서 직접 쓰지 못함(서버 함수만)', 'fail:42501', 'authenticated', '00000000-0000-4000-8000-0000006c0001',
  $q$insert into public.admin_centers (admin_id, center_id) values ('00000000-0000-4000-8000-0000006c0002', 'baegot')$q$);
select public._mc_try(4009, '맞추기 함수는 로그인한 관리자가 못 부름', 'fail:42501', 'authenticated', '00000000-0000-4000-8000-0000006c0001',
  $q$select public.admin_centers_set('00000000-0000-4000-8000-0000006c0002', array['songdo', 'baegot'])$q$);
select public._mc_try(4010, '맞추기: 송도를 빼면 대표 센터가 청라(센터 차례 앞)로, 더 맡은 센터 줄은 시흥배곧', 'ok:0', 'service_role', null,
  $q$do $d$ declare v text[]; begin
       v := public.admin_centers_set('00000000-0000-4000-8000-0000006c0003', array['baegot', 'cheongna']);
       if v is distinct from array['cheongna', 'baegot']
          or (select center_id from public.admins where id = '00000000-0000-4000-8000-0000006c0003') is distinct from 'cheongna'
          or (select array_agg(center_id) from public.admin_centers where admin_id = '00000000-0000-4000-8000-0000006c0003') is distinct from array['baegot'] then
         raise exception using errcode = 'MCBAD';
       end if;
     end $d$$q$);
select public._mc_try(4011, '맞추기: 센터 관리자에게 빈 목록은 거절', 'fail:22023', 'service_role', null,
  $q$select public.admin_centers_set('00000000-0000-4000-8000-0000006c0003', '{}')$q$);
select public._mc_try(4012, '맞추기: 없는 센터는 거절', 'fail:22023', 'service_role', null,
  $q$select public.admin_centers_set('00000000-0000-4000-8000-0000006c0003', array['songdo', 'mc-none'])$q$);
select public._mc_try(4013, '맞추기: 총괄에게 센터는 거절', 'fail:22023', 'service_role', null,
  $q$select public.admin_centers_set('00000000-0000-4000-8000-0000006c0001', array['songdo'])$q$);
select public._mc_try(4014, '맞추기: 한 곳만 주면 더 맡은 센터 줄이 비어 지금과 같은 한 센터 관리자', 'ok:0', 'service_role', null,
  $q$do $d$ declare v text[]; begin
       v := public.admin_centers_set('00000000-0000-4000-8000-0000006c0003', array['songdo']);
       if v is distinct from array['songdo']
          or exists (select 1 from public.admin_centers where admin_id = '00000000-0000-4000-8000-0000006c0003') then
         raise exception using errcode = 'MCBAD';
       end if;
     end $d$$q$);
do $$
declare v text;
begin
  begin
    update public.admins set is_active = false where id = '00000000-0000-4000-8000-0000006c0003';
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006c0003","role":"authenticated"}', true);
    set local role authenticated;
    v := (public.can_manage('songdo') or public.can_manage('cheongna'))::text;
    raise exception using errcode = 'MCOK0', message = v;
  exception when sqlstate 'MCOK0' then v := sqlerrm;
  end;
  insert into public._mc_result values (4016, '비활성 M2 는 대표 · 더 맡은 센터 모두 막힘(can_manage 거짓)', 'false', v);
end $$;
select public._mc_try(4017, '사전 등록: 더 맡을 센터에 대표 센터를 겹쳐 넣지 못함', 'fail:23514', 'service_role', null,
  $q$insert into public.admin_approvals (email, status, name, role, center_id, extra_center_ids)
     values ('mc-test-pre1@example.invalid', 'pre_approved', 'MC시험', 'manager', 'songdo', array['songdo', 'cheongna'])$q$);
select public._mc_try(4018, '사전 등록: 총괄에게 더 맡을 센터를 넣지 못함', 'fail:23514', 'service_role', null,
  $q$insert into public.admin_approvals (email, status, name, role, center_id, extra_center_ids)
     values ('mc-test-pre2@example.invalid', 'pre_approved', 'MC시험', 'owner', null, array['cheongna'])$q$);
insert into public.admin_approvals (email, status, name, role, center_id, extra_center_ids)
  values ('mc-test-pre3@example.invalid', 'pre_approved', 'MC시험', 'manager', 'songdo', array['cheongna']);
select public._mc_check(4019, '사전 등록: 센터 관리자 대표 송도 + 더 맡을 청라',
  (select extra_center_ids = array['cheongna'] from public.admin_approvals where email = 'mc-test-pre3@example.invalid'));
select public._mc_check(4020, '기존 사전 등록 줄은 빈 목록', (select coalesce(bool_and(extra_center_ids = '{}'), true) from public.admin_approvals where email <> 'mc-test-pre3@example.invalid'));
select public._mc_check(4021, 'admin_centers: RLS 켬 · anon 권한 없음 · authenticated 는 읽기만',
  (select relrowsecurity from pg_class where oid = 'public.admin_centers'::regclass)
  and not has_table_privilege('anon', 'public.admin_centers', 'select')
  and has_table_privilege('authenticated', 'public.admin_centers', 'select')
  and not has_table_privilege('authenticated', 'public.admin_centers', 'insert, update, delete'));
select public._mc_check(4022, '맞추기 함수 실행 권한은 service_role 만',
  has_function_privilege('service_role', 'public.admin_centers_set(uuid, text[])', 'execute')
  and not has_function_privilege('authenticated', 'public.admin_centers_set(uuid, text[])', 'execute')
  and not has_function_privilege('anon', 'public.admin_centers_set(uuid, text[])', 'execute'));
select public._mc_check(4023, '관리자를 지우면 더 맡은 센터 줄도 지워짐(on delete cascade)',
  (select confdeltype = 'c' from pg_constraint where conrelid = 'public.admin_centers'::regclass and contype = 'f'
     and confrelid = 'public.admins'::regclass));

-- ===== 묶음 MC 다시 적용(같은 결과) =====
-- ---- 묶음 MC 본문 다시 시작 ----
do $mc$
declare
  v_bad text := '';
  r record;
begin
  -- 적용 전 확인: 함수 둘이 알려진 본문(옛 값 · 이 묶음 값)인지, admins.center_id 를 읽는 다른 함수 · 정책이 없는지
  for r in
    select x.sig, x.known, (select md5(replace(pg_get_functiondef(to_regprocedure(x.sig)), E'\r', ''))
                              where to_regprocedure(x.sig) is not null) as m_now
      from (values
    ('public.can_manage(text)', array['a3b4e63ebeb8f17044ea70895a9fd8f6', 'fd5cda67a8baee2af76560e192106c88']),
    ('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)',
       array['738ecb92fafb9c70f75458eb69d9c171', 'fe78bcbb66b2a5ad0c0925a001cc2bd5'])
      ) as x(sig, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', replace(split_part(r.sig, '(', 1), 'public.', ''), coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  for r in
    select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'admins' and p.prosrc ~ 'center_id'
       and p.proname not in ('can_manage', 'ai_run_begin', 'admin_centers_set', 'audit_log_write', 'audit_row_change', 'audit_result_entries', 'inquiries_entry_stamp')
  loop
    v_bad := v_bad || format(' 함수 %s(admins · center_id 를 읽음)', r.proname);
  end loop;
  for r in
    select schemaname, tablename, policyname from pg_policies
     where (coalesce(qual, '') ~ 'admins' or coalesce(with_check, '') ~ 'admins')
       and not (schemaname = 'public' and policyname in ('ai_limits_read', 'admin_centers_read'))
  loop
    v_bad := v_bad || format(' 정책 %s.%s(admins 를 읽음)', r.tablename, r.policyname);
  end loop;
  if v_bad <> '' then
    raise exception '알려진 모양과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$mc$;

-- MC-1 더 맡은 센터
create table if not exists public.admin_centers (
  admin_id   uuid not null references public.admins(id) on delete cascade,
  center_id  text not null references public.centers(id),
  created_at timestamptz not null default now(),
  primary key (admin_id, center_id)
);
create index if not exists admin_centers_center_idx on public.admin_centers (center_id);
alter table public.admin_centers enable row level security;
revoke all on public.admin_centers from public, anon, authenticated;
grant select on public.admin_centers to authenticated;
grant select, insert, update, delete on public.admin_centers to service_role;
drop policy if exists "admin_centers_read" on public.admin_centers;
create policy "admin_centers_read" on public.admin_centers for select to authenticated
  using (admin_id = auth.uid() or public.is_owner());

-- MC-2 사전 등록에 더 맡을 센터
alter table public.admin_approvals add column if not exists extra_center_ids text[] not null default '{}';
alter table public.admin_approvals drop constraint if exists admin_approvals_extra_check;
alter table public.admin_approvals add constraint admin_approvals_extra_check check (
  array_position(extra_center_ids, null) is null
  and cardinality(extra_center_ids) <= 4
  and (cardinality(extra_center_ids) = 0
       or (role = 'manager' and center_id is not null and not (center_id = any (extra_center_ids))))
);

-- MC-3 맡은 센터 맞추기(서버 함수 invite-admin 이 service_role 로 부른다)
create or replace function public.admin_centers_set(p_admin uuid, p_centers text[]) returns text[]
language plpgsql set search_path = public, pg_temp as $set$
declare
  a         public.admins%rowtype;
  v_set     text[];
  v_primary text;
begin
  select * into a from public.admins where id = p_admin for update;
  if not found then
    raise exception 'admin_centers_set: 관리자 목록에 없는 계정입니다.' using errcode = 'P0002';
  end if;
  select coalesce(array_agg(distinct c), '{}') into v_set from unnest(coalesce(p_centers, '{}')) as t(c) where c is not null;
  if a.role = 'owner' then
    if cardinality(v_set) > 0 then
      raise exception 'admin_centers_set: 총괄 관리자에게는 센터를 정하지 않습니다.' using errcode = '22023';
    end if;
    delete from public.admin_centers where admin_id = p_admin;
    return '{}'::text[];
  end if;
  if cardinality(v_set) = 0 then
    raise exception 'admin_centers_set: 센터 관리자는 센터가 1곳 이상 있어야 합니다.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_set) as t(c) where not exists (select 1 from public.centers x where x.id = t.c)) then
    raise exception 'admin_centers_set: 없는 센터가 있습니다.' using errcode = '22023';
  end if;
  v_primary := case when a.center_id = any (v_set) then a.center_id
                    else (select x.id from public.centers x where x.id = any (v_set) order by x.sort_order, x.id limit 1) end;
  if v_primary is distinct from a.center_id then
    update public.admins set center_id = v_primary where id = p_admin;
  end if;
  delete from public.admin_centers where admin_id = p_admin and (center_id = v_primary or not (center_id = any (v_set)));
  insert into public.admin_centers (admin_id, center_id)
    select p_admin, t.c from unnest(v_set) as t(c) where t.c <> v_primary
    on conflict do nothing;
  return (select array_agg(x.id order by x.sort_order, x.id) from public.centers x where x.id = any (v_set));
end
$set$;
revoke all on function public.admin_centers_set(uuid, text[]) from public, anon, authenticated;
grant execute on function public.admin_centers_set(uuid, text[]) to service_role;

-- MC-4 권한 함수: 대표 센터 또는 더 맡은 센터
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins a
    where a.id = auth.uid()
      and a.is_active
      and (a.role = 'owner'
           or (a.role = 'manager'
               and (a.center_id = c
                    or exists (select 1 from admin_centers x where x.admin_id = a.id and x.center_id = c))))
  )
$$;

-- MC-5 AI 호출 시작: 그 사람이 맡은 센터(대표 · 더 맡은)의 글이면 통과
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
                      and (a.role = 'owner' or a.center_id is not distinct from p_center_id
                           or exists (select 1 from public.admin_centers x where x.admin_id = a.id and x.center_id = p_center_id))) then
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
-- ---- 묶음 MC 본문 다시 끝 ----
select public._mc_check(5001, '다시 적용 뒤 M2 의 더 맡은 센터 줄 그대로(청라)',
  (select array_agg(center_id) = array['cheongna'] from public.admin_centers where admin_id = '00000000-0000-4000-8000-0000006c0003'));
select public._mc_check(5002, '다시 적용 뒤 사전 등록 칸 값 그대로',
  (select extra_center_ids = array['cheongna'] from public.admin_approvals where email = 'mc-test-pre3@example.invalid'));
select public._mc_phase(5100, '다시 적용 뒤', array['songdo', 'cheongna']);

-- ===== 9xxx 함수 본문 · 정책 =====
select public._mc_check(9001, '적용 뒤 can_manage md5 = 이 묶음 값',
  (select md5(replace(pg_get_functiondef('public.can_manage(text)'::regprocedure), E'\r', '')) = 'fd5cda67a8baee2af76560e192106c88'));
select public._mc_check(9002, '적용 뒤 ai_run_begin md5 = 이 묶음 값',
  (select md5(replace(pg_get_functiondef('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)'::regprocedure), E'\r', '')) = 'fe78bcbb66b2a5ad0c0925a001cc2bd5'));
select public._mc_check(9003, 'can_manage 를 쓰는 정책 글 · 수 그대로(묶음 전과 같음)',
  (select count(*) = 0 from (
     (select schemaname, tablename, policyname, cmd, roles::text, qual, with_check from pg_policies
       where coalesce(qual, '') ~ 'can_manage' or coalesce(with_check, '') ~ 'can_manage'
      except select * from _mc_policies)
     union all
     (select * from _mc_policies
      except select schemaname, tablename, policyname, cmd, roles::text, qual, with_check from pg_policies)) d)
  and (select count(*) >= 27 from _mc_policies where schemaname = 'public'));

-- ===== 되돌림(대표 센터만 남김) =====
-- 여러 센터가 정해진 사람(M2 · 사전 등록 1건)이 있으므로 머리말 ②의 한 줄로 되돌린다(없으면 55000 으로 멈춤 — PGlite 시험이 따로 확인)
set local weiz.mc_revert_keep_primary = 'yes';
-- ---- 되돌림 MC 본문 시작 ----
do $mcr$
declare
  v_bad   text := '';
  v_extra int := 0;
  v_pre   int := 0;
  r record;
begin
  for r in
    select x.sig, x.known, (select md5(replace(pg_get_functiondef(to_regprocedure(x.sig)), E'\r', ''))
                              where to_regprocedure(x.sig) is not null) as m_now
      from (values
    ('public.can_manage(text)', array['a3b4e63ebeb8f17044ea70895a9fd8f6', 'fd5cda67a8baee2af76560e192106c88']),
    ('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)',
       array['738ecb92fafb9c70f75458eb69d9c171', 'fe78bcbb66b2a5ad0c0925a001cc2bd5'])
      ) as x(sig, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', replace(split_part(r.sig, '(', 1), 'public.', ''), coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
  if to_regclass('public.admin_centers') is not null then
    execute 'select count(distinct admin_id) from public.admin_centers' into v_extra;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'admin_approvals' and column_name = 'extra_center_ids') then
    execute 'select count(*) from public.admin_approvals where cardinality(extra_center_ids) > 0' into v_pre;
  end if;
  if (v_extra > 0 or v_pre > 0) and coalesce(current_setting('weiz.mc_revert_keep_primary', true), '') <> 'yes' then
    raise exception '여러 센터가 정해진 관리자 %명 · 사전 등록 %건이 있습니다. 되돌리면 대표 센터 1곳만 남습니다. 아무것도 바꾸지 않고 멈춥니다(파일 머리말 ① · ②).',
      v_extra, v_pre using errcode = '55000';
  end if;
  if v_extra > 0 or v_pre > 0 then
    raise notice '대표 센터 1곳만 남기고 되돌립니다: 관리자 %명 · 사전 등록 %건.', v_extra, v_pre;
  end if;
end
$mcr$;

-- GA-2 권한 함수(한 센터)
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins
    where id = auth.uid()
      and is_active
      and (role = 'owner' or (role = 'manager' and center_id = c))
  )
$$;

-- GA-5 AI 호출 시작(한 센터)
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

drop function if exists public.admin_centers_set(uuid, text[]);
drop table if exists public.admin_centers;
alter table public.admin_approvals drop constraint if exists admin_approvals_extra_check;
alter table public.admin_approvals drop column if exists extra_center_ids;
-- ---- 되돌림 MC 본문 끝 ----
select public._mc_check(7001, '되돌림 뒤 표 · 함수 · 칸 없음',
  to_regclass('public.admin_centers') is null and to_regprocedure('public.admin_centers_set(uuid, text[])') is null
  and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'admin_approvals' and column_name = 'extra_center_ids'));
select public._mc_check(7002, '되돌림 뒤 can_manage · ai_run_begin = 묶음 GA 본문',
  (select md5(replace(pg_get_functiondef('public.can_manage(text)'::regprocedure), E'\r', '')) = 'a3b4e63ebeb8f17044ea70895a9fd8f6')
  and (select md5(replace(pg_get_functiondef('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)'::regprocedure), E'\r', '')) = '738ecb92fafb9c70f75458eb69d9c171'));
select public._mc_check(7003, '되돌림 뒤 사전 등록 줄은 대표 센터(송도)로 남음',
  (select center_id = 'songdo' from public.admin_approvals where email = 'mc-test-pre3@example.invalid'));
select public._mc_phase(7100, '되돌림 뒤', array['songdo']);
select public._mc_check(7004, '되돌림 뒤 정책 글 · 수 그대로',
  (select count(*) = 0 from (
     (select schemaname, tablename, policyname, cmd, roles::text, qual, with_check from pg_policies
       where coalesce(qual, '') ~ 'can_manage' or coalesce(with_check, '') ~ 'can_manage'
      except select * from _mc_policies)
     union all
     (select * from _mc_policies
      except select schemaname, tablename, policyname, cmd, roles::text, qual, with_check from pg_policies)) d));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._mc_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._mc_result where got is distinct from expected;
  raise exception E'MULTI_CENTER_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
