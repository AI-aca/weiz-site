-- =====================================================================
-- 묶음 AE(AI 사용 목적 나누기 — ai_runs.purpose · ai_limits 목적별 하루 숫자 · ai_run_begin) 시험.
-- supabase/ai-extract.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(칸 · 제약 · 함수 · 표 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고, 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 AE 도 이 거래 안에서만 적용한다(본문은 supabase/ai-extract.sql 의 "묶음 AE 본문"과 글자 그대로 같다).
--     되돌림 본문도 ai-extract.sql 끝 주석의 "되돌림 AE 본문"에서 주석 머리(`--   `)만 뗀 것과 같다.
--   * 가짜 계정 5개(원장님 …f1 / 송도 운영실 …f2 · …f3 / 청라 운영실 …f4 · …f5, 이메일 @example.invalid)와
--     그 계정의 AI 기록(모두 [가짜], mode fake)을 거래 안에서만 넣는다. 상한 숫자도 거래 안에서만 바꾼다(시험용 값).
--   * 기존 AI 기록 줄(운영 DB 42줄)은 읽기만 한다. 되돌림 시험에서 가짜 계정 줄을 지울 때만 ai_runs_keep 트리거를 거래 안에서 잠깐 끈다
--     (기록을 지우지 않는다는 규칙을 시험 거래 밖으로 깨지 않는다 — 끝은 rollback).
--   * 시험 도구(표 public._ae_result · _ae_state · _ae_seq · _ae_sql · _ae_run, 함수 public._ae_try · _ae_check · _ae_begin · _ae_snap)도 거래 안에서만 존재한다.
--   * 예약 · 문의 · 실적 등 개인정보 표는 읽지도 쓰지도 않는다. 기존 기록의 메모 · 자료 칸은 md5 로만 대조한다(내용을 결과에 내지 않음).
--
-- 실행 대상: 묶음 AE 를 아직 적용하지 않은 DB(ai-write.sql 7A~7C 적용 상태 — 2026-12-09 운영 DB).
-- 실행(C:\dev\weiz-site 에서 — 승인 뒤에만):
--   npx --no-install supabase db query --remote=birijohbbhrysirxsjzy --yes -f <이 저장소>/supabase/tests/ai-extract-test.sql
--   (이 CLI 는 여러 문장을 한 거래로 보내고 마지막 문장 결과만 돌려준다 — 그래서 결과를 예외 문구로 받는다)
-- 결과: 오류 문구 "AI_EXTRACT_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호 생성기 ai_runs_id_seq 는 rollback 으로 돌아가지 않아, 끝에서 시작 값으로 setval 한다(거래와 상관없이 남음 — 시험 중 다른 기록이 생기지 않는 때(ai_limits 꺼짐)에 돌린다).
-- 실행 뒤 확인(읽기 전용, --read-only): ai_runs 에 purpose 칸 없음 · 42줄 · 번호 생성기 값 그대로, ai_limits 에 extract_ · image_ 칸 없음,
--   ai_run_begin 이 13개 인자 하나(md5 f8e29d337d8ba94e1d9bbf3752f31995), _ae 표 · 함수 0, 시험 계정(…f1~…f5) 0.
-- 2026-12-17 보강(PR #219 채점 권고 #1): 7C · AE 의 ai_run_begin 에 "and a.is_active"(묶음 GA 의 admins.is_active 필요) — md5 가 4ad9ba7a… → f8e29d33…,
--   9ee733af… → 738ecb92… 로 바뀌었고, 226(비활성 계정 → ai_not_admin)을 더했다. 아래 기록은 보강 전 값이다.
--   2026-12-17 PGlite(schema.sql(묶음 GA 포함) + ai-write.sql 7A~7C)에서 72건 중 69건 일치 — 불일치 006 · 310 · 907 은 흉내 DB 의 구조 요약 차이로,
--   보강 전 판(origin/main)도 같은 흉내 DB 에서 같은 3건이 어긋난다.
-- 기록: 2026-12-09 PGlite(PostgreSQL 17.5)에 ai-write.sql 7A~7C 를 그대로 적용한 흉내 DB(함수 7개 md5 가 운영 DB 와 같음)에서
--   71건 일치.
--   2026-12-09 운영 DB(원장님 승인, 묶음 AE 미적용)에서 "AI_EXTRACT_TEST total=71 mismatches=0"(rollback) 뒤 적용 완료.
--   2026-12-12 운영 DB(적용 완료 상태)에서 "AI_EXTRACT_TEST total=71 mismatches=1"(001 적용 전 체크 1건만 불일치, 나머지 70건 일치 · rollback), 실행 전후 --read-only 20항목 변경 0건.
-- 하루 상한 시험은 시험하는 날(한국 시간) 이미 있는 write 줄 수(Ws 송도 · Wt 전체)를 세어 숫자를 그 위로 잡는다 → 기존 줄이 있어도 같은 결과.
--   한국 시간 0시를 걸쳐 돌리면 하루 세기가 바뀌어 2xx 가 어긋날 수 있다(그때는 다시 돌린다).
-- 번호: 0xx 처음 · 적용 뒤 상태 · 1xx 상한 표 · 2xx 기록 시작(service_role) · 3xx 기록 줄 · 4xx 권한 · 9xx 되돌림 · 다시 적용
--   라벨 머리: Z 시스템 · L 상한 표(시스템) · S 서버 함수(service_role) · W 원장님 · M 송도 운영실 · V 방문자 · P 권한 목록
--             R 되돌림 · A 다시 적용
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- ===== 시험 도구 =====
create table public._ae_result (seq int, label text, expected text, got text, detail text);
grant select, insert on public._ae_result to anon, authenticated, service_role;

create function public._ae_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint; d text;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._ae_result values (p_seq, p_label, p_expected, 'ok:' || n, null);
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
    insert into public._ae_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100), d);
  end;
end $f$;
create function public._ae_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._ae_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null'), null) $f$;
grant execute on function public._ae_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._ae_check(int, text, boolean) to anon, authenticated, service_role;

-- 기록 시작을 부르고 번호를 이름표로 남긴다. p_purpose = '-' 이면 지금 서버 함수 ai-write 처럼 p_purpose 없이(13개 인자) 부른다.
create table public._ae_run (tag text primary key, run_id bigint, tries_left int);
grant select, insert on public._ae_run to service_role;
create function public._ae_begin(p_seq int, p_label text, p_expected text, p_tag text,
                                 p_user uuid, p_role text, p_center text, p_post bigint, p_purpose text) returns void
language plpgsql as $f$
declare r record; d text;
begin
  begin
    if p_purpose = '-' then
      select * into r from public.ai_run_begin(p_user_id => p_user, p_user_role => p_role, p_center_id => p_center, p_post_id => p_post,
        p_template => 'class_open', p_model => '[가짜] 모델', p_thinking_level => 'low', p_prompt_version => '[가짜] p1', p_mode => 'fake',
        p_input_masked => '{"자료":"[가짜] 자료"}'::jsonb, p_memo_masked => '[가짜] 메모', p_again_reason => null, p_masked_count => 0);
    else
      execute format($s$select * from public.ai_run_begin(%L, %L, %L, %s, 'class_open', '[가짜] 모델', 'low', '[가짜] p1', 'fake',
                        '{"자료":"[가짜] 자료"}'::jsonb, '[가짜] 메모', null, 0, %L)$s$,
                     p_user, p_role, p_center, coalesce(p_post::text, 'null'), p_purpose) into r;
    end if;
    insert into public._ae_run values (p_tag, r.run_id, r.tries_left);
    insert into public._ae_result values (p_seq, p_label, p_expected, 'ok:' || coalesce(r.tries_left::text, 'null'), null);
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
    insert into public._ae_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100), d);
  end;
end $f$;
grant execute on function public._ae_begin(int, text, text, text, uuid, text, text, bigint, text) to service_role;

-- ai_runs · ai_limits 의 구조 · 권한 · 다른 함수 · 기존 줄을 한 줄씩 요약(묶음 AE 가 더하는 칸 · 제약 · ai_run_begin 은 뺀다)
create function public._ae_snap() returns table (k text, v text)
language sql as $f$
  with new_cols(n) as (values ('purpose'), ('extract_user_day'), ('extract_center_day'), ('extract_total_day'),
                              ('image_user_day'), ('image_center_day'), ('image_total_day')),
       fake(u) as (values ('00000000-0000-4000-8000-0000000000f1'::uuid), ('00000000-0000-4000-8000-0000000000f2'::uuid),
                          ('00000000-0000-4000-8000-0000000000f3'::uuid), ('00000000-0000-4000-8000-0000000000f4'::uuid),
                          ('00000000-0000-4000-8000-0000000000f5'::uuid))
  select 'con', md5(string_agg(conrelid::regclass::text || '.' || conname || ':' || pg_get_constraintdef(oid), '|' order by conrelid::regclass::text, conname))
    from pg_constraint where conrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass)
     and conname not in ('ai_runs_purpose_chk', 'ai_limits_purpose_numbers_chk')
  union all
  select 'cols', md5(string_agg(attrelid::regclass::text || '.' || attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull::text
                                || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ':' || coalesce(attacl::text, ''),
                                '|' order by attrelid::regclass::text, attnum))
    from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
   where attrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass) and attnum > 0 and not attisdropped
     and attname not in (select n from new_cols)
  union all
  select 'tbl', string_agg(relname || ':' || coalesce(relacl::text, '') || ':' || relrowsecurity::text || ':' || relforcerowsecurity::text, '|' order by relname)
    from pg_class where oid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass, 'public.ai_runs_id_seq'::regclass)
  union all
  select 'idx', md5(string_agg(pg_get_indexdef(indexrelid), '|' order by indexrelid::regclass::text))
    from pg_index where indrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass)
  union all
  select 'trg', md5(string_agg(tgrelid::regclass::text || '.' || tgname || ':' || tgenabled::text || ':' || pg_get_triggerdef(oid), '|' order by tgrelid::regclass::text, tgname))
    from pg_trigger where tgrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass) and not tgisinternal
  union all
  select 'pol', md5(string_agg(polrelid::regclass::text || '.' || polname || ':' || polcmd::text || ':' || polroles::text || ':'
                               || coalesce(pg_get_expr(polqual, polrelid), '') || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), ''),
                               '|' order by polrelid::regclass::text, polname))
    from pg_policy where polrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass)
  union all
  select 'fn', md5(string_agg(proname || ':' || md5(replace(pg_get_functiondef(oid), E'\r', '')) || ':' || coalesce(proacl::text, ''), '|' order by proname))
    from pg_proc where pronamespace = 'public'::regnamespace and proname like 'ai\_%' and proname <> 'ai_run_begin'
  union all
  select 'rows', count(*)::text || ':' || coalesce(md5(string_agg((to_jsonb(r) - 'purpose')::text, '|' order by id)), '')
    from public.ai_runs r where user_id not in (select u from fake)
  union all
  select 'lim', (select (to_jsonb(l) - array(select n from new_cols))::text from public.ai_limits l)
$f$;
create table public._ae_state as select * from public._ae_snap();
-- 번호 생성기(ai_runs_id_seq)는 rollback 으로 돌아가지 않는다 → 시작 값을 적어 두고 끝에서 setval 로 되돌린다(setval 도 거래와 상관없이 남는다)
create table public._ae_seq as select last_value, is_called from public.ai_runs_id_seq;

-- 되돌림 · 다시 적용 시험(9xx)이 부를 본문(글자 그대로 — 위 머리말 참고)
create table public._ae_sql (k text primary key, sql text not null);
insert into public._ae_sql values
  ('apply', $q$do $ae$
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
$ae$$q$),
  ('undo', $q$do $ae_undo$
declare
  v_old_md5 constant text := 'f8e29d337d8ba94e1d9bbf3752f31995';
  v_new_md5 constant text := '738ecb92fafb9c70f75458eb69d9c171';
  v_old regprocedure := to_regprocedure('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)');
  v_new regprocedure := to_regprocedure('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)');
  v_has_col boolean := exists (select 1 from pg_attribute where attrelid = 'public.ai_runs'::regclass and attname = 'purpose' and not attisdropped);
  v_n bigint;
begin
  if not v_has_col and v_new is null and v_old is not null and md5(replace(pg_get_functiondef(v_old), E'\r', '')) = v_old_md5 then
    raise notice '되돌림 AE: 이미 되돌려져 있습니다. 바꾸지 않았습니다.';
    return;
  end if;
  if not v_has_col or v_old is not null or v_new is null or md5(replace(pg_get_functiondef(v_new), E'\r', '')) <> v_new_md5 then
    raise exception '되돌림 AE: ai_runs · ai_limits · ai_run_begin 이 묶음 AE 적용 상태와 다릅니다. 바꾸지 않았습니다.'
      using errcode = '55000';
  end if;
  lock table public.ai_runs in exclusive mode;   -- 세는 동안 새 기록이 들어오지 않게(읽기는 됨)
  execute 'select count(*) from public.ai_runs where purpose <> ''write''' into v_n;
  if v_n > 0 then
    raise exception '되돌림 AE: 목적이 write 가 아닌 AI 기록이 %건 있어 되돌리지 않습니다.', v_n using errcode = 'P0001';
  end if;

  drop function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text);
  execute $old$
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
  out run_id       bigint,
  out tries_left   int
)
language plpgsql security definer set search_path = public as $$
declare
  lim   public.ai_limits%rowtype;
  day0  timestamptz := public.ai_day_start();
  used  int;
begin
  -- 두 요청이 동시에 상한을 넘지 않게: 세기와 넣기를 한 잠금 안에서(거래가 끝나면 풀림)
  perform pg_advisory_xact_lock(hashtext('public.ai_runs'));

  if not exists (select 1 from public.admins a
                  where a.id = p_user_id and a.is_active and a.role = p_user_role
                    and (a.role = 'owner' or a.center_id is not distinct from p_center_id)) then
    raise exception 'ai_not_admin' using errcode = '42501', detail = '관리자 계정 · 역할 · 센터가 맞지 않습니다.';
  end if;

  select * into lim from public.ai_limits where id = 1;
  if not found or not lim.enabled
     or lim.per_user_day is null or lim.per_center_day is null or lim.total_day is null then
    raise exception 'ai_off' using detail = 'AI 문장 만들기가 꺼져 있습니다(ai_limits).';
  end if;

  if p_post_id is not null then
    select count(*) into used from public.ai_runs where post_id = p_post_id;
    if used >= lim.per_post_tries then
      raise exception 'ai_limit_post' using detail = format('글 1건당 %s번 중 %s번을 썼습니다.', lim.per_post_tries, used);
    end if;
  end if;

  select count(*) into used from public.ai_runs where user_id = p_user_id and created_at >= day0;
  if used >= lim.per_user_day then
    raise exception 'ai_limit_user' using detail = format('사람별 하루 %s번 중 %s번을 썼습니다.', lim.per_user_day, used);
  end if;

  if p_center_id is not null then
    select count(*) into used from public.ai_runs where center_id = p_center_id and created_at >= day0;
    if used >= lim.per_center_day then
      raise exception 'ai_limit_center' using detail = format('센터별 하루 %s번 중 %s번을 썼습니다.', lim.per_center_day, used);
    end if;
  end if;

  select count(*) into used from public.ai_runs where created_at >= day0;
  if used >= lim.total_day then
    raise exception 'ai_limit_total' using detail = format('전체 하루 %s번 중 %s번을 썼습니다.', lim.total_day, used);
  end if;

  insert into public.ai_runs (user_id, user_role, center_id, post_id, template, model, thinking_level, prompt_version, mode,
                              input_masked, memo_masked, again_reason, masked_count)
  values (p_user_id, p_user_role, p_center_id, p_post_id, p_template, p_model, p_thinking_level, p_prompt_version, p_mode,
          coalesce(p_input_masked, '{}'::jsonb), p_memo_masked, p_again_reason, coalesce(p_masked_count, 0))
  returning id into run_id;

  if p_post_id is not null then
    select lim.per_post_tries - count(*) into tries_left from public.ai_runs where post_id = p_post_id;
  end if;
end
$$;
$old$;
  revoke execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)
    from public, anon, authenticated;
  grant  execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)
    to service_role;

  alter table public.ai_limits drop constraint ai_limits_purpose_numbers_chk,
    drop column extract_user_day, drop column extract_center_day, drop column extract_total_day,
    drop column image_user_day, drop column image_center_day, drop column image_total_day;
  alter table public.ai_runs drop constraint ai_runs_purpose_chk, drop column purpose;   -- 줄은 그대로(칸만 지움)

  if md5(replace(pg_get_functiondef('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)'::regprocedure), E'\r', ''))
     <> v_old_md5 then
    raise exception '되돌림 AE: 다시 만든 ai_run_begin 이 적용 전과 다릅니다(거래 전체 취소).' using errcode = '55000';
  end if;
end
$ae_undo$$q$);

select public._ae_check(1, 'Z 적용 전: purpose 칸 · 목적별 숫자 칸 없음, ai_run_begin 은 7C 본문(13개 인자) 하나',
  not exists (select 1 from pg_attribute where attrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass) and not attisdropped
                and attname in ('purpose', 'extract_user_day', 'extract_center_day', 'extract_total_day', 'image_user_day', 'image_center_day', 'image_total_day'))
  and (select count(*) = 1 and bool_and(md5(replace(pg_get_functiondef(oid), E'\r', '')) = 'f8e29d337d8ba94e1d9bbf3752f31995')
         from pg_proc where pronamespace = 'public'::regnamespace and proname = 'ai_run_begin'));
select public._ae_check(2, 'Z 적용 전: 시험 계정 없음 · 기존 기록 모두 마침(started 0)',
  not exists (select 1 from auth.users where id::text like '00000000-0000-4000-8000-0000000000f_')
  and not exists (select 1 from public.ai_runs where outcome = 'started'));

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

select public._ae_check(3, 'Z 적용 뒤: purpose text not null 기본 write · 제약 · 기존 줄 모두 write',
  (select format_type(atttypid, atttypmod) = 'text' and attnotnull and pg_get_expr(d.adbin, d.adrelid) = '''write''::text'
     from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where attrelid = 'public.ai_runs'::regclass and attname = 'purpose')
  and (select pg_get_constraintdef(oid) = 'CHECK ((purpose = ANY (ARRAY[''write''::text, ''extract''::text, ''image''::text])))' and convalidated
         from pg_constraint where conrelid = 'public.ai_runs'::regclass and conname = 'ai_runs_purpose_chk')
  and not exists (select 1 from public.ai_runs where purpose <> 'write'));
select public._ae_check(4, 'Z 적용 뒤: ai_limits 새 6칸 int · 모두 null · 제약 검사 끝남',
  (select count(*) = 6 and bool_and(format_type(atttypid, atttypmod) = 'integer' and not attnotnull)
     from pg_attribute where attrelid = 'public.ai_limits'::regclass and not attisdropped
      and attname in ('extract_user_day', 'extract_center_day', 'extract_total_day', 'image_user_day', 'image_center_day', 'image_total_day'))
  and (select extract_user_day is null and extract_center_day is null and extract_total_day is null
              and image_user_day is null and image_center_day is null and image_total_day is null from public.ai_limits where id = 1)
  and exists (select 1 from pg_constraint where conrelid = 'public.ai_limits'::regclass and conname = 'ai_limits_purpose_numbers_chk' and convalidated));
select public._ae_check(5, 'Z 적용 뒤: ai_run_begin 은 14개 인자 하나 · security definer · search_path=public · 마지막 인자 기본 write',
  (select count(*) = 1
          and bool_and(oid::regprocedure::text = 'ai_run_begin(uuid,text,text,bigint,text,text,text,text,text,jsonb,text,text,integer,text)'
                       and prosecdef and proconfig = array['search_path=public'] and pg_get_function_arguments(oid) like '%p_purpose text DEFAULT ''write''::text%'
                       and md5(replace(pg_get_functiondef(oid), E'\r', '')) = '738ecb92fafb9c70f75458eb69d9c171')
     from pg_proc where pronamespace = 'public'::regnamespace and proname = 'ai_run_begin'));
select public._ae_check(6, 'Z 적용 뒤: 다른 칸 · 제약 · 색인 · 트리거 · 정책 · 표 권한 · 다른 ai_ 함수 · 기존 줄 · 상한 줄 값 그대로',
  not exists (select k, v from public._ae_state except select k, v from public._ae_snap()));

-- 가짜 계정 5개(거래 안에서만)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000f1', 'ae-owner@example.invalid',     'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000f2', 'ae-songdo@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000f3', 'ae-songdo2@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000f4', 'ae-cheongna@example.invalid',  'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000f5', 'ae-cheongna2@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000f1', '[가짜] 시험 원장',  'owner',   null),
  ('00000000-0000-4000-8000-0000000000f2', '[가짜] 시험 송도',  'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000000000f3', '[가짜] 시험 송도2', 'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000000000f4', '[가짜] 시험 청라',  'manager', 'cheongna'),
  ('00000000-0000-4000-8000-0000000000f5', '[가짜] 시험 청라2', 'manager', 'cheongna');

-- ===== 1xx 상한 표(시스템) =====
select public._ae_try(101, 'L 자료 읽기 숫자 음수 → 제약', 'fail:23514', $q$update public.ai_limits set extract_user_day = -1$q$);
select public._ae_try(102, 'L 이미지 숫자 음수 → 제약', 'fail:23514', $q$update public.ai_limits set image_total_day = -1$q$);
-- 시험용 숫자(거래 안에서만): write 사람 3 · 센터 Ws+3 · 전체 Wt+4 · 글 2 / 자료 읽기 1 · 2 · 3 / 이미지 없음(꺼짐)
select public._ae_try(103, 'L 시험용 숫자 넣고 켜기', 'ok:1',
  $q$update public.ai_limits set
       per_user_day = 3,
       per_center_day = (select count(*) from public.ai_runs where center_id = 'songdo' and purpose = 'write' and created_at >= public.ai_day_start()) + 3,
       total_day = (select count(*) from public.ai_runs where purpose = 'write' and created_at >= public.ai_day_start()) + 4,
       per_post_tries = 2, extract_user_day = 1, extract_center_day = 2, extract_total_day = 3, enabled = true$q$);
select public._ae_check(104, 'L 켠 뒤: 이미지 숫자 없음(null)이어도 켜짐 유지(ai_limits_enabled_need 는 write 숫자만 봄)',
  (select enabled and image_user_day is null from public.ai_limits where id = 1));

-- ===== 2xx 기록 시작(서버 함수 = service_role) =====
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select public._ae_begin(201, 'S 송도 운영실 write 글 990101 첫째 → 남은 1', 'ok:1', 'w1',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', 990101, 'write');
select public._ae_begin(202, 'S 송도 운영실 extract 같은 글 → 글 횟수 안 셈(남은 null)', 'ok:null', 'e1',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', 990101, 'extract');
select public._ae_begin(203, 'S 송도 운영실 write 같은 글 둘째 → 남은 0(extract 는 안 셈)', 'ok:0', 'w2',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', 990101, 'write');
select public._ae_begin(204, 'S write 같은 글 셋째 → 글 상한', 'fail:P0001 ai_limit_post', 'x204',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', 990101, 'write');
select public._ae_begin(205, 'S 송도 운영실 extract 둘째 → 자료 읽기 사람 상한(1)', 'fail:P0001 ai_limit_user', 'x205',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', null, 'extract');
select public._ae_begin(206, 'S image(숫자 없음) → ai_off', 'fail:P0001 ai_off', 'x206',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', null, 'image');
select public._ae_begin(207, 'S 원장님 통합 글 990103, p_purpose 없이(지금 ai-write 모양) → write · 남은 1', 'ok:1', 'w3',
  '00000000-0000-4000-8000-0000000000f1', 'owner', null, 990103, '-');
select public._ae_begin(208, 'S 송도 운영실 write 셋째(사람 · 센터 · 전체 모두 extract 줄을 세지 않아야 통과)', 'ok:null', 'w4',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', null, 'write');
select public._ae_begin(209, 'S 송도 운영실 write 넷째 → 사람 상한(3)', 'fail:P0001 ai_limit_user', 'x209',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', null, 'write');
select public._ae_begin(210, 'S 송도 운영실2 write → 센터 상한(Ws+3)', 'fail:P0001 ai_limit_center', 'x210',
  '00000000-0000-4000-8000-0000000000f3', 'manager', 'songdo', null, 'write');
select public._ae_begin(211, 'S 원장님 통합 write → 전체 상한(Wt+4)', 'fail:P0001 ai_limit_total', 'x211',
  '00000000-0000-4000-8000-0000000000f1', 'owner', null, null, 'write');
select public._ae_begin(212, 'S 원장님 송도 extract → 통과(write 상한이 차도 자료 읽기는 따로)', 'ok:null', 'e2',
  '00000000-0000-4000-8000-0000000000f1', 'owner', 'songdo', null, 'extract');
select public._ae_begin(213, 'S 송도 운영실2 extract → 자료 읽기 센터 상한(2)', 'fail:P0001 ai_limit_center', 'x213',
  '00000000-0000-4000-8000-0000000000f3', 'manager', 'songdo', null, 'extract');
select public._ae_begin(214, 'S 청라 운영실 extract → 통과(기존 write 줄은 자료 읽기 센터 · 전체에 안 셈)', 'ok:null', 'e3',
  '00000000-0000-4000-8000-0000000000f4', 'manager', 'cheongna', null, 'extract');
select public._ae_begin(215, 'S 청라 운영실2 extract → 자료 읽기 전체 상한(3)', 'fail:P0001 ai_limit_total', 'x215',
  '00000000-0000-4000-8000-0000000000f5', 'manager', 'cheongna', null, 'extract');
reset role;
select public._ae_try(216, 'L 이미지 숫자 1 · 1 · 1', 'ok:1',
  $q$update public.ai_limits set image_user_day = 1, image_center_day = 1, image_total_day = 1$q$);
set local role service_role;
select public._ae_begin(217, 'S 원장님 통합 image 글 990101 → 통과 · 남은 null(글 횟수 안 셈)', 'ok:null', 'i1',
  '00000000-0000-4000-8000-0000000000f1', 'owner', null, 990101, 'image');
select public._ae_begin(218, 'S 송도 운영실 image → 이미지 전체 상한(1)', 'fail:P0001 ai_limit_total', 'x218',
  '00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', null, 'image');
select public._ae_begin(219, 'S 목적 대문자 Write → ai_bad_purpose', 'fail:22023 ai_bad_purpose', 'x219',
  '00000000-0000-4000-8000-0000000000f1', 'owner', null, null, 'Write');
select public._ae_begin(220, 'S 목적 null → ai_bad_purpose', 'fail:22023 ai_bad_purpose', 'x220',
  '00000000-0000-4000-8000-0000000000f1', 'owner', null, null, null);
select public._ae_begin(221, 'S 송도 운영실2 가 청라 센터로 extract → 계정 불일치', 'fail:42501 ai_not_admin', 'x221',
  '00000000-0000-4000-8000-0000000000f3', 'manager', 'cheongna', null, 'extract');
reset role;
-- 비활성(is_active false, 묶음 GA) 계정은 역할 · 센터가 맞아도 계정 불일치(0초 차단). 거래 안에서만 끄고 다시 켠다.
update public.admins set is_active = false where id = '00000000-0000-4000-8000-0000000000f3';
set local role service_role;
select public._ae_begin(226, 'S 비활성 송도 운영실2 자기 센터 extract → 계정 불일치(줄 안 생김)', 'fail:42501 ai_not_admin', 'x226',
  '00000000-0000-4000-8000-0000000000f3', 'manager', 'songdo', null, 'extract');
reset role;
update public.admins set is_active = true where id = '00000000-0000-4000-8000-0000000000f3';
select public._ae_try(222, 'L 끄기', 'ok:1', $q$update public.ai_limits set enabled = false$q$);
set local role service_role;
select public._ae_begin(223, 'S 꺼짐 → extract ai_off', 'fail:P0001 ai_off', 'x223',
  '00000000-0000-4000-8000-0000000000f4', 'manager', 'cheongna', null, 'extract');
select public._ae_begin(224, 'S 꺼짐 → write ai_off', 'fail:P0001 ai_off', 'x224',
  '00000000-0000-4000-8000-0000000000f4', 'manager', 'cheongna', null, 'write');
select public._ae_begin(225, 'S 꺼짐 → image ai_off', 'fail:P0001 ai_off', 'x225',
  '00000000-0000-4000-8000-0000000000f4', 'manager', 'cheongna', null, 'image');
reset role;
select public._ae_check(230, 'Z DETAIL: write 문구는 지금 그대로 · 자료 읽기 · 이미지는 앞말 · 꺼짐 문구에 목적',
  (select detail = '사람별 하루 3번 중 3번을 썼습니다.' from public._ae_result where seq = 209)
  and (select detail = '자료 읽기 · 사람별 하루 1번 중 1번을 썼습니다.' from public._ae_result where seq = 205)
  and (select detail = '자료 읽기 · 센터별 하루 2번 중 2번을 썼습니다.' from public._ae_result where seq = 213)
  and (select detail = '이미지 · 전체 하루 1번 중 1번을 썼습니다.' from public._ae_result where seq = 218)
  and (select detail = 'AI 이미지 만들기가 꺼져 있습니다(ai_limits).' from public._ae_result where seq = 206)
  and (select detail = 'AI 자료 읽기가 꺼져 있습니다(ai_limits).' from public._ae_result where seq = 223)
  and (select detail = 'AI 문장 만들기가 꺼져 있습니다(ai_limits).' from public._ae_result where seq = 224)
  and (select detail = '글 1건당 2번 중 2번을 썼습니다.' from public._ae_result where seq = 204));

-- ===== 3xx 기록 줄 =====
select public._ae_check(301, 'Z 생긴 줄: write 4(201 · 203 · 207 · 208) · extract 3(202 · 212 · 214) · image 1(217), 모두 started · 거절 때는 줄 없음',
  (select count(*) filter (where purpose = 'write') = 4 and count(*) filter (where purpose = 'extract') = 3
          and count(*) filter (where purpose = 'image') = 1 and count(*) = 8 and bool_and(outcome = 'started')
     from public.ai_runs where user_id::text like '00000000-0000-4000-8000-0000000000f_')
  and (select array_agg(r.purpose order by t.tag) = array['extract', 'extract', 'extract', 'image', 'write', 'write', 'write', 'write']
         from public._ae_run t join public.ai_runs r on r.id = t.run_id));
select public._ae_check(302, 'Z 207(p_purpose 없이 부름) 줄은 write · 글 990103 · 통합',
  (select r.purpose = 'write' and r.post_id = 990103 and r.center_id is null
     from public._ae_run t join public.ai_runs r on r.id = t.run_id where t.tag = 'w3'));
set local role service_role;
select public._ae_try(303, 'S extract 줄(e1) 마침(ai_run_finish 그대로)', 'ok',
  format($q$select public.ai_run_finish(%s, 'passed', '{"fields":["[가짜] 칸"]}'::jsonb, '{"passed":true}'::jsonb, null, 200, 10, 1, 1, 1)$q$,
         (select run_id from public._ae_run where tag = 'e1')));
reset role;
select public._ae_check(304, 'Z 303 뒤: e1 은 passed · 목적 extract 그대로',
  (select r.outcome = 'passed' and r.purpose = 'extract' and r.finished_at is not null
     from public._ae_run t join public.ai_runs r on r.id = t.run_id where t.tag = 'e1'));
select public._ae_try(305, 'Z 마친 줄 목적 바꾸기 → 거절(ai_runs_keep, 시스템 포함)', 'fail:42501 마친 AI 기록은',
  format($q$update public.ai_runs set purpose = 'write' where id = %s$q$, (select run_id from public._ae_run where tag = 'e1')));
select public._ae_try(306, 'Z 시작 줄 목적만 바꾸기 → 거절', 'fail:42501 AI 기록은 결과(passed',
  format($q$update public.ai_runs set purpose = 'write' where id = %s$q$, (select run_id from public._ae_run where tag = 'e2')));
select public._ae_try(307, 'Z 마치면서 목적도 바꾸기 → 거절(결과 칸만)', 'fail:42501 AI 기록은 결과 칸만',
  format($q$update public.ai_runs set outcome = 'passed', purpose = 'write' where id = %s$q$, (select run_id from public._ae_run where tag = 'e3')));
select public._ae_try(308, 'Z 목적 아무 값으로 직접 넣기 → 제약', 'fail:23514',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode, purpose)
     values ('00000000-0000-4000-8000-0000000000f1', 'owner', null, 'class_open', '[가짜] 모델', '[가짜] p1', 'fake', 'other')$q$);
select public._ae_try(309, 'Z extract 줄 지우기 → 거절(지우지 않음)', 'fail:42501 AI 기록은 지울 수',
  $q$delete from public.ai_runs where purpose = 'extract'$q$);
select public._ae_check(310, 'Z 기존 줄(가짜 계정 아닌 줄) · 다른 구조 · 다른 함수 그대로',
  not exists (select k, v from public._ae_state where k <> 'lim' except select k, v from public._ae_snap() where k <> 'lim'));

-- ===== 4xx 권한 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
set local role authenticated;
select public._ae_try(401, 'W 원장님이 기록 시작 함수 직접 부르기 → 권한 없음', 'fail:42501',
  $q$select public.ai_run_begin('00000000-0000-4000-8000-0000000000f1', 'owner', null, null, 'class_open', 'm', 'low', 'p', 'fake', '{}'::jsonb, null, null, 0, 'extract')$q$);
select public._ae_try(402, 'W 원장님 자료 읽기 · 이미지 숫자 고치기', 'ok:1',
  $q$update public.ai_limits set extract_user_day = 5, extract_center_day = 6, extract_total_day = 7, image_user_day = 1, image_center_day = 2, image_total_day = 3 where id = 1$q$);
select public._ae_try(403, 'W 원장님 자료 읽기 숫자 음수 → 제약', 'fail:23514',
  $q$update public.ai_limits set extract_total_day = -1 where id = 1$q$);
select public._ae_check(404, 'W 원장님은 목적 칸을 읽음(통합 줄 포함)',
  (select count(*) = 8 and count(*) filter (where purpose = 'image') = 1 from public.ai_runs where user_id::text like '00000000-0000-4000-8000-0000000000f_'));
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f2","role":"authenticated"}', true);
set local role authenticated;
select public._ae_try(405, 'M 운영실 자료 읽기 숫자 고치기 → 0줄(RLS — 원장님만)', 'ok:0',
  $q$update public.ai_limits set extract_user_day = 99 where id = 1$q$);
select public._ae_check(406, 'M 운영실은 자기 센터 줄만 읽음(송도 write 3 · extract 2)',
  (select count(*) = 5 and bool_and(center_id = 'songdo') and count(*) filter (where purpose = 'extract') = 2
     from public.ai_runs where user_id::text like '00000000-0000-4000-8000-0000000000f_'));
select public._ae_try(407, 'M 운영실 기록 직접 넣기 → 권한 없음', 'fail:42501',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode, purpose)
     values ('00000000-0000-4000-8000-0000000000f2', 'manager', 'songdo', 'class_open', 'm', 'p', 'fake', 'extract')$q$);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._ae_try(408, 'V 방문자 기록 목적 읽기 → 권한 없음', 'fail:42501', $q$select purpose from public.ai_runs limit 1$q$);
select public._ae_try(409, 'V 방문자 상한 표 읽기 → 권한 없음', 'fail:42501', $q$select extract_user_day from public.ai_limits$q$);
reset role;
select public._ae_check(410, 'Z 402 · 405 뒤: 원장님 값 그대로(운영실 0줄)',
  (select extract_user_day = 5 and extract_center_day = 6 and extract_total_day = 7 and image_user_day = 1 and image_center_day = 2 and image_total_day = 3
     from public.ai_limits where id = 1));
select public._ae_check(411, 'P 실행 권한: service_role 만(authenticated · anon · PUBLIC 없음)',
  (select has_function_privilege('service_role', oid, 'execute') and not has_function_privilege('authenticated', oid, 'execute')
          and not has_function_privilege('anon', oid, 'execute') and not exists (select 1 from aclexplode(proacl) a where a.grantee = 0)
     from pg_proc where pronamespace = 'public'::regnamespace and proname = 'ai_run_begin'));
select public._ae_check(412, 'P 칸 권한: authenticated 는 새 6칸 고치기 가능 · purpose 고치기 · 넣기 없음, service_role 은 purpose 읽기만',
  (select bool_and(has_column_privilege('authenticated', 'public.ai_limits', c, 'update'))
     from unnest(array['extract_user_day', 'extract_center_day', 'extract_total_day', 'image_user_day', 'image_center_day', 'image_total_day']) c)
  and not has_column_privilege('authenticated', 'public.ai_runs', 'purpose', 'update')
  and not has_column_privilege('authenticated', 'public.ai_runs', 'purpose', 'insert')
  and not has_column_privilege('anon', 'public.ai_runs', 'purpose', 'select')
  and has_column_privilege('service_role', 'public.ai_runs', 'purpose', 'select')
  and not has_column_privilege('service_role', 'public.ai_runs', 'purpose', 'update')
  and not has_column_privilege('service_role', 'public.ai_limits', 'extract_user_day', 'update'));

-- ===== 9xx 되돌림 · 다시 적용(시스템) =====
select public._ae_try(901, 'R write 아닌 기록이 있으면 되돌리지 않음', 'fail:P0001',
  (select sql from public._ae_sql where k = 'undo'));
select public._ae_check(902, 'R 901 뒤: purpose 칸 · 새 함수 그대로',
  exists (select 1 from pg_attribute where attrelid = 'public.ai_runs'::regclass and attname = 'purpose' and not attisdropped)
  and to_regprocedure('public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int, text)') is not null);
-- 가짜 계정 기록만 지운다(거래 안에서만 트리거를 끄고 — 끝은 rollback). 기존 줄은 건드리지 않는다.
alter table public.ai_runs disable trigger ai_runs_keep;
delete from public.ai_runs where user_id::text like '00000000-0000-4000-8000-0000000000f_';
alter table public.ai_runs enable trigger ai_runs_keep;
select public._ae_try(903, 'R write 아닌 기록 0건 → 되돌림', 'ok',
  (select sql from public._ae_sql where k = 'undo'));
select public._ae_check(904, 'R 903 뒤: 칸 · 제약 없음, ai_run_begin 은 7C 본문(md5 같음) 하나 · 실행 권한 service_role 만, 나머지 · 기존 줄 그대로',
  not exists (select 1 from pg_attribute where attrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass) and not attisdropped
                and attname in ('purpose', 'extract_user_day', 'extract_center_day', 'extract_total_day', 'image_user_day', 'image_center_day', 'image_total_day'))
  and not exists (select 1 from pg_constraint where conname in ('ai_runs_purpose_chk', 'ai_limits_purpose_numbers_chk'))
  and (select count(*) = 1 and bool_and(md5(replace(pg_get_functiondef(oid), E'\r', '')) = 'f8e29d337d8ba94e1d9bbf3752f31995'
                                        and proacl::text = '{postgres=X/postgres,service_role=X/postgres}')
         from pg_proc where pronamespace = 'public'::regnamespace and proname = 'ai_run_begin')
  and not exists (select k, v from public._ae_state where k <> 'lim' except select k, v from public._ae_snap() where k <> 'lim'));
select public._ae_try(905, 'R 되돌림 두 번째(이미 되돌림 — 알림만)', 'ok',
  (select sql from public._ae_sql where k = 'undo'));
select public._ae_try(906, 'A 다시 적용', 'ok',
  (select sql from public._ae_sql where k = 'apply'));
select public._ae_check(907, 'A 906 뒤: purpose 칸 · 새 함수(md5 같음) · 기존 줄 모두 write · 나머지 그대로',
  exists (select 1 from pg_attribute where attrelid = 'public.ai_runs'::regclass and attname = 'purpose' and not attisdropped)
  and not exists (select 1 from public.ai_runs where purpose <> 'write')
  and (select count(*) = 1 and bool_and(md5(replace(pg_get_functiondef(oid), E'\r', '')) = '738ecb92fafb9c70f75458eb69d9c171')
         from pg_proc where pronamespace = 'public'::regnamespace and proname = 'ai_run_begin')
  and not exists (select k, v from public._ae_state where k <> 'lim' except select k, v from public._ae_snap() where k <> 'lim'));
select public._ae_try(908, 'A 다시 적용 두 번째(이미 적용 — 알림만)', 'ok',
  (select sql from public._ae_sql where k = 'apply'));
select public._ae_try(909, 'R 다시 되돌림', 'ok',
  (select sql from public._ae_sql where k = 'undo'));
alter function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int) set work_mem = '1MB';   -- 7C 와 다르게(거래 안에서만)
select public._ae_try(910, 'A ai_run_begin 이 7C 와 다르면 적용하지 않음', 'fail:55000',
  (select sql from public._ae_sql where k = 'apply'));
select public._ae_try(911, 'R 적용 전 · 뒤 어느 모양도 아니면 되돌리지 않음', 'fail:55000',
  (select sql from public._ae_sql where k = 'undo'));
select public._ae_check(912, 'Z 910 · 911 뒤: purpose 칸 없음 · 13개 인자 함수 하나(바꾼 것 없음)',
  not exists (select 1 from pg_attribute where attrelid = 'public.ai_runs'::regclass and attname = 'purpose' and not attisdropped)
  and (select count(*) = 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'ai_run_begin'
         and oid::regprocedure::text = 'ai_run_begin(uuid,text,text,bigint,text,text,text,text,text,jsonb,text,text,integer)'));

-- ===== 번호 생성기 되돌림(시험 줄이 쓴 번호를 다음 실제 기록이 다시 쓰게) =====
select setval('public.ai_runs_id_seq', last_value, is_called) from public._ae_seq;
select public._ae_check(990, 'Z 끝: ai_runs 번호 생성기가 시험 전 값',
  (select s.last_value = q.last_value and s.is_called = q.is_called from public.ai_runs_id_seq s, public._ae_seq q));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._ae_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 90) || coalesce(' | ' || left(detail, 80), ''), E'\n' order by seq)
    into x, r
    from public._ae_result where not (got = expected or got like expected || ':%' or got like expected || ' %');
  raise exception E'AI_EXTRACT_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
