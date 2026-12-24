-- =====================================================================
-- 묶음 MC — 센터 관리자 한 사람에게 센터를 여러 곳 정해 주기(Item 166, 원장님 결정 2026-12-18 "한 사람에게 여러 센터를 정해 줄 수 있어야 함").
--
-- ** 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음). 화면은 이 묶음이 없어도 지금처럼 동작한다. **
--
-- 뜻: 센터 관리자(admins.role = 'manager')가 맡은 센터 = 대표 센터(admins.center_id, 지금 칸 그대로) + 더 맡은 센터(새 표 admin_centers).
--     총괄 관리자는 지금처럼 모든 센터(더 맡은 센터 줄은 보지 않는다). 기존 관리자(센터 1곳)는 admin_centers 줄이 없으므로 적용 뒤에도 그대로다.
--
-- 만드는 것 · 바꾸는 것
--   MC-1 표 public.admin_centers(admin_id → admins.id on delete cascade, center_id → centers.id, 기본 키 두 칸)
--        RLS 켬. 읽기: 로그인한 관리자 자신의 줄 · 총괄 관리자(정책 admin_centers_read). 쓰기 정책 없음 —
--        anon · authenticated · PUBLIC 권한 회수, authenticated 는 select 만, 쓰기는 서버 함수(service_role, invite-admin)만.
--   MC-2 admin_approvals.extra_center_ids text[] not null default '{}' — 사전 등록에 더 맡을 센터(대표 센터 center_id 는 그대로).
--        제약 admin_approvals_extra_check: null 없음 · 4곳까지 · 비어 있지 않으면 센터 관리자 사전 등록이고 대표 센터와 겹치지 않음.
--   MC-3 함수 public.admin_centers_set(관리자 id, 맡을 센터 목록) — service_role 만 실행. 한 거래로
--        대표 센터(지금 대표 센터가 목록에 있으면 그대로, 없으면 목록에서 centers.sort_order 가 가장 앞선 곳)와 더 맡은 센터 줄을 맞춘다.
--        총괄 관리자에게는 빈 목록만(더 맡은 센터 줄을 지움). 센터 관리자에게 빈 목록 · 없는 센터는 22023 으로 거절. 돌려주는 값 = 맡은 센터(sort_order 순).
--   MC-4 public.can_manage(c) — "대표 센터 = c" 에 "또는 admin_centers 에 (나, c) 줄이 있음"을 더한다(나머지 판정 · security definer · search_path · 권한 그대로).
--        can_manage 를 쓰는 정책 32개(public 표 28개 — centers · posts · post_sources · post_views · notices · events · courses · course_applications ·
--        timetables · exam_analyses · reviews · results · result_entries · inquiries(inq_manage_select · insert · update) · ai_runs,
--        storage.objects 의 media_admin_select · insert · update · delete 4개)와 함수 result_entries_private · admin_export_check(묶음 SX — 적용된 DB 에서)가
--        이 함수 하나로 함께 바뀐다. 정책 글은 건드리지 않는다.
--   MC-5 public.ai_run_begin(14개 인자, AI 서버 함수가 service_role 로 부름) — 관리자 확인 줄의 "대표 센터 = p_center_id" 에
--        "또는 admin_centers 에 (그 사람, p_center_id) 줄이 있음"을 더한다(그 줄 말고 글자 그대로 — 아래 md5).
-- 바꾸지 않는 것: admins 표 · 칸 · 제약 · admins_guard, 정책 글, 트리거(result_entries_guard 의 "센터 관리자는 자기 센터만 보일 센터로" — 대표 · 더 맡은 센터
--   상관없이 그 줄의 center_id 한 곳만 그대로), audit_* 함수(admins 에서 이름 · 역할만 읽는다), is_owner, 자료.
--
-- 적용 전 확인(이 파일 첫 블록이 스스로 본다 — 하나라도 다르면 아무것도 바꾸지 않고 55000 으로 멈춘다):
--   * can_manage(text) 본문 md5 가 묶음 GA 값 a3b4e63ebeb8f17044ea70895a9fd8f6 또는 이 묶음 값 fd5cda67a8baee2af76560e192106c88
--   * ai_run_begin(14개 인자) 본문 md5 가 묶음 GA-5 값 738ecb92fafb9c70f75458eb69d9c171 또는 이 묶음 값 fe78bcbb66b2a5ad0c0925a001cc2bd5
--   * admins 를 읽으면서 center_id 를 쓰는 함수가 알려진 것뿐(can_manage · ai_run_begin · admin_centers_set · audit_log_write · audit_row_change · audit_result_entries ·
--     묶음 IE 의 inquiries_entry_stamp — 관리자 이름만 읽고 센터 판정은 can_manage 를 부르므로 이 묶음이 바꿀 것이 없다)
--   * admins 를 직접 읽는 정책이 ai_limits_read(센터 판정 없음) · admin_centers_read 뿐
--   md5 = md5(replace(pg_get_functiondef(oid), E'\r', '')) — 2026-12-18 PGlite(PostgreSQL 17)에서 저장소 원본(schema.sql · ai-write.sql · ai-extract.sql · google-auth.sql) 위에서 잼.
--   읽기 전용 확인 구문(적용 전에 총괄이 운영 DB 에서 — 위 값과 같아야 적용):
--     select p.proname, md5(replace(pg_get_functiondef(p.oid), E'\r', '')) from pg_proc p
--      where p.pronamespace = 'public'::regnamespace and p.proname in ('can_manage', 'ai_run_begin') order by 1;
--     select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'admins' and p.prosrc ~ 'center_id' order by 1;
--     select schemaname, tablename, policyname from pg_policies where coalesce(qual, '') ~ 'admins' or coalesce(with_check, '') ~ 'admins';
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 같은 결과다(create table/index if not exists · add column if not exists ·
--   drop constraint/policy if exists · create or replace — 이미 적용된 DB 에서는 같은 정의를 다시 넣고 자료는 그대로).
-- 적용 뒤 확인(읽기 전용):
--   위 md5 구문 → can_manage fd5cda67a8baee2af76560e192106c88 · ai_run_begin fe78bcbb66b2a5ad0c0925a001cc2bd5
--   select relname, relrowsecurity, relacl from pg_class where relname = 'admin_centers';   → RLS true, anon 없음, authenticated 는 r(select)만
--   select policyname, cmd, roles, qual from pg_policies where tablename = 'admin_centers';   → admin_centers_read 1줄(SELECT, authenticated)
--   select proacl from pg_proc where proname = 'admin_centers_set';                          → service_role 만 실행
--   select column_name, data_type, column_default from information_schema.columns where table_name = 'admin_approvals' and column_name = 'extra_center_ids';
-- 시험: supabase/tests/multi-center-test.sql — 이 본문 + 시험 + 되돌림 본문을 한 거래로, 끝은 rollback(DB 에 남는 것 없음). 결과는 마지막 오류 글
--   "MULTI_CENTER_TEST total=… mismatches=0" 한 줄. PGlite 자동 시험: supabase/tests/multi-center-pglite.test.mjs · 본문 같음: multi-center-sql.test.mjs.
-- 되돌리기: supabase/multi-center-revert.sql(여러 센터가 정해진 사람이 있으면 멈춘다 — 그 파일 머리말).
-- 주의: 이 묶음 뒤에 google-auth.sql(묶음 GA)을 다시 실행하면 can_manage · ai_run_begin 이 한 센터 모양으로 돌아간다
--   (더 맡은 센터가 안 보이는 쪽 — 남의 센터가 보이지는 않는다). 그때는 이 파일을 다시 실행한다
--   (묶음 IE 가 이미 있어도 된다 — 더 맡은 센터 줄 · 예약 자료는 그대로. 시험: applied-check-pglite.test.mjs "다시 넣기").
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 표 · 칸 · 함수를 바로 알게
