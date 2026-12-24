-- =====================================================================
-- 되돌림 MC — 묶음 MC(supabase/multi-center.sql, 센터 관리자 여러 센터)를 적용 전 모양으로.
--
-- ** 묶음 MC 는 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음). 이 파일은 MC 를 되돌릴 때만 쓴다. **
--
-- 하는 일: can_manage · ai_run_begin 을 묶음 GA 본문(한 센터 — md5 a3b4e63ebeb8f17044ea70895a9fd8f6 · 738ecb92fafb9c70f75458eb69d9c171)으로,
--   함수 admin_centers_set · 정책 admin_centers_read · 표 admin_centers · admin_approvals.extra_center_ids 칸과 제약을 지운다.
-- 여러 센터가 정해진 사람이 있으면(admin_centers 줄 또는 extra_center_ids 가 빈 목록이 아닌 사전 등록이 1건이라도) 아무것도 바꾸지 않고 55000 으로 멈춘다.
--   그대로 되돌리면 그 사람은 대표 센터(admins.center_id) 1곳만 남고 더 맡은 센터의 글 · 예약 · 설명회 · 실적을 바로 못 본다(자료는 지워지지 않는다).
--   멈췄을 때 고르는 길:
--     ① 관리자 화면(관리자 계정)에서 그 사람들의 센터를 1곳으로 줄이고 다시 실행 — 누가 어느 센터를 잃는지 직접 정한다.
--     ② 대표 센터 1곳만 남기고 되돌리기 — 아래 begin; 바로 다음 줄에 이 한 줄을 넣고 실행:
--          set local weiz.mc_revert_keep_primary = 'yes';
--        지워지기 전 목록은 그 전에 읽기 전용으로 남겨 둔다:
--          select a.name, a.center_id as 대표, array_agg(x.center_id order by x.center_id) as 더_맡은
--            from public.admin_centers x join public.admins a on a.id = x.admin_id group by a.name, a.center_id;
--          select email, center_id, extra_center_ids from public.admin_approvals where cardinality(extra_center_ids) > 0;
-- 함수 본문이 알려진 값(이 묶음 값 · 옛 값)이 아니면 멈춘다(55000). 다시 실행해도 같은 결과(이미 되돌린 DB 에서는 같은 본문을 다시 넣고 지울 것은 없다).
-- 되돌린 뒤 서버 함수 · 화면은 그대로 둬도 된다(표가 없으면 한 센터 화면으로 동작 — 화면 · 서버 함수가 "표 없음"을 묶음 전으로 본다).
-- 확인(읽기 전용): 묶음 MC 머리말의 md5 구문 → can_manage a3b4e63ebeb8f17044ea70895a9fd8f6 · ai_run_begin 738ecb92fafb9c70f75458eb69d9c171,
--   select to_regclass('public.admin_centers');  → null
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
notify pgrst, 'reload schema';
