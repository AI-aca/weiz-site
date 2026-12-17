-- =====================================================================
-- AI 사용 목적 나누기 — 묶음 AE. ai_runs 에 목적(purpose: write 문장 만들기 · extract 자료 읽기 · image 이미지) 칸,
-- ai_limits 에 목적별 하루 숫자, ai_run_begin 이 글 1건당 횟수는 write 만 · 하루 상한은 목적별로 세게.
-- (계획서 Rw7Kp3Nx9Bq2Lt5.md 1-4 "상한 · 비용" · 1-8, 원장님 질문 Q2 "자료 읽기 횟수를 따로 셀까요")
--
-- ** 운영 DB 적용 완료(2026-12-09 적용, 2026-12-12 --read-only 재확인). **
--   2026-12-09 운영 DB 시험(원장님 승인): supabase/tests/ai-extract-test.sql 71건 일치 · rollback 후 적용.
--   2026-12-12 운영 DB 재시험(적용 완료 상태): 001 적용 전 체크 1건 제외 70건 일치 · rollback, 전후 --read-only 20항목 변경 0건.
--   시험: supabase/tests/ai-extract-test.sql(이 묶음 본문 + 되돌림 본문 + 시험을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--
-- 전제(2026-12-09 운영 DB 읽기 전용 조회로 확인):
--   * supabase/ai-write.sql 7A~7C 적용됨. ai_runs 42줄(모두 마침), ai_limits 1줄(꺼짐 · 하루 숫자 없음 · 글 1건당 3).
--   * ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int) 의
--     pg_get_functiondef md5 = f8e29d337d8ba94e1d9bbf3752f31995(ai-write.sql 7C 본문 그대로). 다르면 이 묶음은 아무것도 바꾸지 않고 멈춘다.
--     (2026-12-09 운영 DB 의 7C md5 는 아래 is_active 보강 전 값 4ad9ba7a3e3e812286261cfb9665e74c 였다.)
-- 2026-12-17 보강(PR #219 채점 권고 #1 — 비활성 관리자 0초 차단): 7C · 이 묶음의 ai_run_begin 관리자 확인에 "and a.is_active".
--   md5: 7C 4ad9ba7a… → f8e29d33…, 이 묶음 9ee733af364d0aeba064459f6496113b → 738ecb92fafb9c70f75458eb69d9c171(PGlite 17 에서 잼 — 이전 두 값도 PGlite 에서 운영 DB 와 같게 나옴).
--   운영 DB 반영은 supabase/google-auth.sql 의 GA-5(이 묶음과 같은 ai_run_begin 본문)로 한다. GA-5 적용 뒤 이 파일을 다시 실행하면 "이미 적용",
--   GA-5 적용 전 운영 DB(AE md5 9ee733af…)에서 다시 실행하면 55000 으로 멈춘다(바뀐 것 없음). admins.is_active 는 묶음 GA 가 만든다.
--
-- 바뀌는 것
--   * ai_runs.purpose text not null default 'write' + 제약 ai_runs_purpose_chk(write · extract · image).
--     칸을 더할 때 줄을 고치지 않는다(상수 기본값 — 표를 다시 쓰지 않고, 트리거 ai_runs_keep 도 돌지 않는다).
--     기존 줄 42개는 'write' 로 읽힌다(지금까지는 문장 만들기만 있었다). 줄을 지우거나 고치지 않는다.
--     목적은 마친 뒤 · 마칠 때 바꿀 수 없다(ai_runs_keep 의 결과 칸 목록에 없음 — 트리거는 그대로).
--   * ai_limits 에 목적별 하루 숫자 6칸(extract_user_day · extract_center_day · extract_total_day ·
--     image_user_day · image_center_day · image_total_day, 처음 null = 그 목적은 꺼짐) + 제약 ai_limits_purpose_numbers_chk(0 이상).
--     원장님 고치기 권한(칸 단위 update)을 새 칸에도 준다. 지금 칸(per_user_day · per_center_day · total_day)은 write 숫자 그대로.
--     enabled 는 모든 목적의 비상 스위치 그대로. ai_limits_enabled_need(켜려면 write 숫자 셋 필요)도 그대로.
--   * ai_run_begin: 맨 끝에 p_purpose text default 'write' 를 더한 함수로 바꾼다(옛 함수는 지운다 — 같은 이름 두 개면
--     Data API 가 고르지 못한다). 지금 서버 함수 ai-write 는 p_purpose 를 보내지 않으므로 그대로 write 로 기록된다.
--       - p_purpose 가 write · extract · image 가 아니거나 null → 22023 'ai_bad_purpose'(줄 안 생김)
--       - 꺼짐, 또는 그 목적의 하루 숫자 셋 중 하나라도 null → P0001 'ai_off'(DETAIL 에 목적 이름)
--       - 글 1건당 횟수(per_post_tries): purpose = write 일 때만, 그 글의 write 줄만 센다. tries_left 도 write 만(다른 목적은 null).
--       - 사람별 · 센터별 · 전체 하루: 그 목적의 줄만, 그 목적의 숫자로. 오류 이름은 지금과 같다(ai_limit_user · ai_limit_center ·
--         ai_limit_total) — DETAIL 앞에 목적 이름(write 는 지금 문구 그대로).
--       - 잠금(pg_advisory_xact_lock) · 계정 확인 · 'started' 줄 · 실행 권한(service_role 만)은 지금과 같다.
-- 바꾸지 않는 것: ai_runs · ai_limits 의 다른 칸 · 제약 · 색인 · 트리거 · 정책 · 표 권한, ai_run_finish · ai_day_start ·
--   ai_runs_keep · ai_runs_no_truncate · ai_limits_touch · ai_limits_no_truncate, 자료(줄).
-- Data API 함수 목록: 운영 DB 에 DDL 감시 이벤트 트리거 pgrst_ddl_watch 가 있어 적용 뒤 스키마 캐시가 저절로 새로 고쳐진다(2026-12-09 조회).
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/ai-extract.sql
-- 다시 실행해도 안전하다: 이미 적용된 DB 면 알림만 내고 바꾸지 않는다. 적용 전 · 적용 뒤 어느 모양도 아니면 아무것도 바꾸지 않고 멈춘다(55000).
-- 잠금: ai_runs · ai_limits 에 배타 잠금(칸 더하기). 줄 수가 적어 바로 끝난다. 5초 안에 잠금을 못 얻으면 멈춘다(바뀐 것 없음).
-- 적용 뒤 확인(읽기 전용):
--   select purpose, count(*) from public.ai_runs group by 1;                       → write 42(적용 전 줄 수와 같음)
--   select extract_user_day, extract_center_day, extract_total_day, image_user_day, image_center_day, image_total_day,
--          per_user_day, per_center_day, total_day, per_post_tries, enabled from public.ai_limits;   → 새 칸 null, 나머지 적용 전 그대로
--   select p.oid::regprocedure, prosecdef, proacl from pg_proc p where proname = 'ai_run_begin';
--     → ai_run_begin(uuid,text,text,bigint,text,text,text,text,text,jsonb,text,text,integer,text) 하나 · true · service_role 만
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 AE 본문 시작 ----
do $ae$
declare
  v_old_md5 constant text := 'f8e29d337d8ba94e1d9bbf3752f31995';   -- ai-write.sql 7C 의 ai_run_begin
  v_new_md5 constant text := '738ecb92fafb9c70f75458eb69d9c171';   -- 이 묶음의 ai_run_begin
  v_old regprocedure := to_regprocedure('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)');
  v_new regprocedure := to_regprocedure('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)');
  v_has_col boolean := exists (select 1 from pg_attribute where attrelid = 'public.ai_runs'::regclass and attname = 'purpose' and not attisdropped);
begin
  if v_has_col and v_old is null and v_new is not null and md5(replace(pg_get_functiondef(v_new), E'\r', '')) = v_new_md5 then
    raise notice '묶음 AE: 이미 적용되어 있습니다. 바꾸지 않았습니다.';
    return;
  end if;
  if v_has_col or v_new is not null or v_old is null or md5(replace(pg_get_functiondef(v_old), E'\r', '')) <> v_old_md5
     or exists (select 1 from pg_attribute where attrelid = 'public.ai_limits'::regclass and not attisdropped
                  and attname in ('extract_user_day', 'extract_center_day', 'extract_total_day',
                                  'image_user_day', 'image_center_day', 'image_total_day')) then
    raise exception '묶음 AE: ai_runs · ai_limits · ai_run_begin 이 ai-write.sql 7A~7C 적용 상태와 다릅니다. 바꾸지 않았습니다.'
      using errcode = '55000';
  end if;

  -- 기록 표: 목적 칸(기존 줄은 write 로 읽힘 — 줄을 고치지 않는다)
  alter table public.ai_runs add column purpose text not null default 'write';   -- write 문장 만들기 · extract 자료 읽기 · image 이미지
  alter table public.ai_runs add constraint ai_runs_purpose_chk check (purpose in ('write', 'extract', 'image'));

  -- 상한 표: 목적별 하루 숫자(null = 그 목적은 꺼짐). write 는 지금 칸(per_user_day · per_center_day · total_day) 그대로.
  alter table public.ai_limits
    add column extract_user_day   int,                            -- 자료 읽기 사람별 하루
    add column extract_center_day int,                            -- 자료 읽기 센터별 하루
    add column extract_total_day  int,                            -- 자료 읽기 전체 하루
    add column image_user_day     int,                            -- 이미지 사람별 하루
    add column image_center_day   int,                            -- 이미지 센터별 하루
    add column image_total_day    int;                            -- 이미지 전체 하루
  alter table public.ai_limits add constraint ai_limits_purpose_numbers_chk check (
    (extract_user_day is null or extract_user_day >= 0) and (extract_center_day is null or extract_center_day >= 0)
    and (extract_total_day is null or extract_total_day >= 0)
    and (image_user_day is null or image_user_day >= 0) and (image_center_day is null or image_center_day >= 0)
    and (image_total_day is null or image_total_day >= 0));
  grant update (extract_user_day, extract_center_day, extract_total_day, image_user_day, image_center_day, image_total_day)
    on public.ai_limits to authenticated;

  -- 기록 시작 함수: 옛 함수를 지우고 p_purpose 를 더한 함수로(같은 이름 두 개를 두지 않는다)
  drop function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int);
  create function public.ai_run_begin(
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

  if md5(replace(pg_get_functiondef('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)'::regprocedure), E'\r', ''))
     <> v_new_md5 then
    raise exception '묶음 AE: 만든 ai_run_begin 이 예상과 다릅니다(거래 전체 취소).' using errcode = '55000';
  end if;
end
$ae$;
-- ---- 묶음 AE 본문 끝 ----

commit;

-- 되돌림(AE): 칸 · 제약 · 함수만 적용 전으로 돌린다. ai_runs · ai_limits 의 줄은 지우지 않는다(기록 표는 지우지 않는다는 규칙).
--   * purpose 가 write 가 아닌 기록이 한 건이라도 있으면 아무것도 바꾸지 않고 멈춘다(P0001) — 칸을 지우면 그 기록의 목적이
--     사라지고, 되돌린 함수가 그 줄을 문장 만들기 횟수로 세기 때문이다. 그때는 되돌리지 말고 고칠 일을 새 묶음으로 한다.
--   * ai_limits 의 목적별 숫자(새 6칸)는 칸과 함께 사라진다(줄은 남음). 되돌리기 전에 값을 적어 둔다:
--     select extract_user_day, extract_center_day, extract_total_day, image_user_day, image_center_day, image_total_day from public.ai_limits;
--   * 이미 되돌린 DB 면 알림만 낸다. 적용 전 · 적용 뒤 어느 모양도 아니면 멈춘다(55000).
--   * ai_run_begin 은 ai-write.sql 7C 본문 그대로 다시 만들고, 만든 뒤 md5 가 적용 전과 같은지 본다.
--   begin;
--   set local lock_timeout = '5s';
--   -- ---- 되돌림 AE 본문 시작 ----
--   do $ae_undo$
--   declare
--     v_old_md5 constant text := 'f8e29d337d8ba94e1d9bbf3752f31995';
--     v_new_md5 constant text := '738ecb92fafb9c70f75458eb69d9c171';
--     v_old regprocedure := to_regprocedure('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)');
--     v_new regprocedure := to_regprocedure('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)');
--     v_has_col boolean := exists (select 1 from pg_attribute where attrelid = 'public.ai_runs'::regclass and attname = 'purpose' and not attisdropped);
--     v_n bigint;
--   begin
--     if not v_has_col and v_new is null and v_old is not null and md5(replace(pg_get_functiondef(v_old), E'\r', '')) = v_old_md5 then
--       raise notice '되돌림 AE: 이미 되돌려져 있습니다. 바꾸지 않았습니다.';
--       return;
--     end if;
--     if not v_has_col or v_old is not null or v_new is null or md5(replace(pg_get_functiondef(v_new), E'\r', '')) <> v_new_md5 then
--       raise exception '되돌림 AE: ai_runs · ai_limits · ai_run_begin 이 묶음 AE 적용 상태와 다릅니다. 바꾸지 않았습니다.'
--         using errcode = '55000';
--     end if;
--     lock table public.ai_runs in exclusive mode;   -- 세는 동안 새 기록이 들어오지 않게(읽기는 됨)
--     execute 'select count(*) from public.ai_runs where purpose <> ''write''' into v_n;
--     if v_n > 0 then
--       raise exception '되돌림 AE: 목적이 write 가 아닌 AI 기록이 %건 있어 되돌리지 않습니다.', v_n using errcode = 'P0001';
--     end if;
--
--     drop function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text);
--     execute $old$
--   create or replace function public.ai_run_begin(
--     p_user_id        uuid,
--     p_user_role      text,
--     p_center_id      text,
--     p_post_id        bigint,
--     p_template       text,
--     p_model          text,
--     p_thinking_level text,
--     p_prompt_version text,
--     p_mode           text,
--     p_input_masked   jsonb,
--     p_memo_masked    text,
--     p_again_reason   text default null,
--     p_masked_count   int  default 0,
--     out run_id       bigint,
--     out tries_left   int
--   )
--   language plpgsql security definer set search_path = public as $$
--   declare
--     lim   public.ai_limits%rowtype;
--     day0  timestamptz := public.ai_day_start();
--     used  int;
--   begin
--     -- 두 요청이 동시에 상한을 넘지 않게: 세기와 넣기를 한 잠금 안에서(거래가 끝나면 풀림)
--     perform pg_advisory_xact_lock(hashtext('public.ai_runs'));
--
--     if not exists (select 1 from public.admins a
--                     where a.id = p_user_id and a.is_active and a.role = p_user_role
--                       and (a.role = 'owner' or a.center_id is not distinct from p_center_id)) then
--       raise exception 'ai_not_admin' using errcode = '42501', detail = '관리자 계정 · 역할 · 센터가 맞지 않습니다.';
--     end if;
--
--     select * into lim from public.ai_limits where id = 1;
--     if not found or not lim.enabled
--        or lim.per_user_day is null or lim.per_center_day is null or lim.total_day is null then
--       raise exception 'ai_off' using detail = 'AI 문장 만들기가 꺼져 있습니다(ai_limits).';
--     end if;
--
--     if p_post_id is not null then
--       select count(*) into used from public.ai_runs where post_id = p_post_id;
--       if used >= lim.per_post_tries then
--         raise exception 'ai_limit_post' using detail = format('글 1건당 %s번 중 %s번을 썼습니다.', lim.per_post_tries, used);
--       end if;
--     end if;
--
--     select count(*) into used from public.ai_runs where user_id = p_user_id and created_at >= day0;
--     if used >= lim.per_user_day then
--       raise exception 'ai_limit_user' using detail = format('사람별 하루 %s번 중 %s번을 썼습니다.', lim.per_user_day, used);
--     end if;
--
--     if p_center_id is not null then
--       select count(*) into used from public.ai_runs where center_id = p_center_id and created_at >= day0;
--       if used >= lim.per_center_day then
--         raise exception 'ai_limit_center' using detail = format('센터별 하루 %s번 중 %s번을 썼습니다.', lim.per_center_day, used);
--       end if;
--     end if;
--
--     select count(*) into used from public.ai_runs where created_at >= day0;
--     if used >= lim.total_day then
--       raise exception 'ai_limit_total' using detail = format('전체 하루 %s번 중 %s번을 썼습니다.', lim.total_day, used);
--     end if;
--
--     insert into public.ai_runs (user_id, user_role, center_id, post_id, template, model, thinking_level, prompt_version, mode,
--                                 input_masked, memo_masked, again_reason, masked_count)
--     values (p_user_id, p_user_role, p_center_id, p_post_id, p_template, p_model, p_thinking_level, p_prompt_version, p_mode,
--             coalesce(p_input_masked, '{}'::jsonb), p_memo_masked, p_again_reason, coalesce(p_masked_count, 0))
--     returning id into run_id;
--
--     if p_post_id is not null then
--       select lim.per_post_tries - count(*) into tries_left from public.ai_runs where post_id = p_post_id;
--     end if;
--   end
--   $$;
--   $old$;
--     revoke execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)
--       from public, anon, authenticated;
--     grant  execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)
--       to service_role;
--
--     alter table public.ai_limits drop constraint ai_limits_purpose_numbers_chk,
--       drop column extract_user_day, drop column extract_center_day, drop column extract_total_day,
--       drop column image_user_day, drop column image_center_day, drop column image_total_day;
--     alter table public.ai_runs drop constraint ai_runs_purpose_chk, drop column purpose;   -- 줄은 그대로(칸만 지움)
--
--     if md5(replace(pg_get_functiondef('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)'::regprocedure), E'\r', ''))
--        <> v_old_md5 then
--       raise exception '되돌림 AE: 다시 만든 ai_run_begin 이 적용 전과 다릅니다(거래 전체 취소).' using errcode = '55000';
--     end if;
--   end
--   $ae_undo$;
--   -- ---- 되돌림 AE 본문 끝 ----
--   commit;
