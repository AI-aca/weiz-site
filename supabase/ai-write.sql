-- =====================================================================
-- 글 자동화 7단계 — AI 글쓰기 기록: 지우지 않는 기록 표 ai_runs · 사용 횟수 상한 ai_limits · 기록 함수 ai_run_begin / ai_run_finish
-- (계획서 2026-12-08 1-D · 1-E, docs/07 "AI 글쓰기 기록(ai_runs) · 상한(ai_limits)")
--
-- ** 운영 DB 2026-12-08 적용(7A → 7B → 7C). ** 그 전에 같은 날 운영 DB 에서 한 거래로 적용 · 시험 · 되돌림을 했다(supabase/tests/ai-write-test.sql).
--   적용은 소유자 승인 뒤 7A → 7B → 7C 순서로, 묶음마다 이 파일의 begin … commit 한 덩어리씩 했다.
--   이 함수를 쓰는 서버 함수: supabase/functions/ai-write(미배포 — docs/07 "AI 글쓰기 서버 함수 ai-write").
--
-- 전제: schema.sql(admins · centers · can_manage · is_owner) + review-flow.sql 이 적용된 DB(운영 DB 2026-12-08 상태).
--       이 파일은 기존 표 · 함수 · 정책을 바꾸지 않는다(post_sources 도 그대로).
-- 2026-12-17 보강(PR #219 채점 권고 #1 — 비활성 관리자 0초 차단): 7B ai_limits_read · 7C ai_run_begin 의 admins 조회에 "and a.is_active".
--   admins.is_active 는 묶음 GA(supabase/google-auth.sql — schema.sql 에 포함)가 만든다. 새 DB 는 schema.sql 다음에 이 파일을 적용한다.
--   운영 DB 는 이 파일을 다시 실행하지 않는다 — google-auth.sql 의 GA-5 가 ai_limits_read 와 ai_run_begin(ai-extract.sql 묶음 AE 판)을 바꾼다.
-- 사용법: SQL Editor 에 붙여넣고 Run, 또는 묶음 하나씩. **이미 적용된 DB 에 다시 실행하지 않는다**(create table 이 "이미 있음"으로 멈춘다).
-- 되돌리기: 각 묶음 끝 주석의 "되돌림" SQL 을 역순(7C → 7B → 7A)으로. **7A 는 기록이 생긴 뒤에는 되돌리지 않는다**(7A 끝 경고).
--
-- 규칙 요약
--   * ai_runs = AI 를 한 번 부를 때마다 한 줄. 누구도 지우지 못한다(트리거가 DELETE · TRUNCATE 를 모든 역할에서 거절 + 권한도 없음).
--     줄은 'started' 로만 생기고, 'started' 줄을 한 번만 결과(passed · rejected · failed)로 마친다. 마친 줄은 고칠 수 없다.
--     외래 키 없음(계정 · 글이 지워져도 기록이 남게).
--   * 읽기: 원장님 전체, 운영실은 center_id 가 자기 센터인 줄(can_manage). 방문자(anon) 권한 없음. 다른 센터 줄은 RLS 가 돌려주지 않는다.
--   * 쓰기: 표에 직접 쓰는 권한은 아무 API 역할(anon · authenticated · service_role)에도 없다. 기록 함수 2개(security definer)로만.
--     기록 함수 실행 권한은 service_role 에만(서버 함수가 사용자를 JWT 로 확인한 뒤 secret 키 접속으로 부른다).
--   * ai_limits = 한 줄(id 1). 사람별 하루 · 센터별 하루 · 전체 하루 · 글 1건당 횟수 · 켜기. 처음 줄은 숫자 없음(null) · 꺼짐.
--     숫자 셋이 모두 있어야 켤 수 있다(제약). 꺼져 있거나 숫자가 없으면 ai_run_begin 이 'ai_off' 를 낸다. 읽기 관리자, 고치기 원장님만.
--   * 하루 = 한국 시간 0시부터(ai_day_start()). 세는 것 = 그날 ai_runs 줄 수(결과와 상관없이 부른 횟수). 글 1건당 횟수는 날짜 없이 그 글의 줄 수.
--   * 한계(사실): DB 소유자 접속(SQL Editor 의 postgres)은 트리거를 끄거나 표를 지울 수 있다. 이것은 사람이 하는 일이라 기록으로 막지 못한다.
--
-- 쓰는 말: 운영실 = 센터 관리자(manager), 원장님 = 통합 관리자(owner).
-- =====================================================================


-- =====================================================================
-- 묶음 7A. 기록 표 ai_runs · 제약 · 색인 · 지우지 않음 트리거 · 읽기 정책 · 권한
-- =====================================================================
begin;
set local lock_timeout = '5s';

create table public.ai_runs (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),             -- 시작 시각(트리거가 now() 로 적음)
  finished_at     timestamptz,                                    -- 마친 시각(트리거가 적음)
  user_id         uuid not null,                                  -- 부른 사람(외래 키 없음)
  user_role       text not null,                                  -- owner · manager(부를 때의 역할)
  center_id       text,                                           -- 글의 센터(null = 통합, 원장님만). 외래 키 없음
  post_id         bigint,                                         -- 글 번호(저장 전이면 null). 외래 키 없음
  template        text not null,                                  -- 틀 이름(class_open · event_notice …)
  model           text not null,                                  -- 모델 이름
  thinking_level  text,                                           -- 생각 정도(low · medium · high …)
  prompt_version  text not null,                                  -- 프롬프트 판
  mode            text not null,                                  -- fake(가짜 응답) · live(실제 호출)
  input_masked    jsonb not null default '{}'::jsonb,             -- AI 에 넘긴 자료(가린 뒤)
  memo_masked     text,                                           -- 메모(가린 뒤)
  again_reason    text,                                           -- [다시 만들기] 사유(가린 뒤)
  masked_count    int not null default 0,                         -- 가린 곳 수
  outcome         text not null default 'started',                -- started → passed · rejected · failed
  output_masked   jsonb,                                          -- AI 가 낸 제목 · 요약 · 문단(가린 뒤)
  checks          jsonb,                                          -- 기계 검사 결과(걸린 규칙 · 문장)
  error_code      text,                                           -- 실패 사유 코드
  http_status     int,                                            -- 제미나이 응답 상태
  latency_ms      int,                                            -- 걸린 시간
  tokens_prompt   int,                                            -- usageMetadata.promptTokenCount
  tokens_output   int,                                            -- usageMetadata.candidatesTokenCount
  tokens_thought  int,                                            -- usageMetadata.thoughtsTokenCount
  constraint ai_runs_role_chk      check (user_role in ('owner', 'manager') and (user_role = 'owner' or center_id is not null)),
  constraint ai_runs_mode_chk      check (mode in ('fake', 'live')),
  constraint ai_runs_outcome_chk   check (outcome in ('started', 'passed', 'rejected', 'failed')),
  constraint ai_runs_finished_chk  check ((outcome = 'started') = (finished_at is null)),
  constraint ai_runs_text_len      check (char_length(template) between 1 and 40 and char_length(model) between 1 and 80
                                          and char_length(prompt_version) between 1 and 40
                                          and (thinking_level is null or char_length(thinking_level) between 1 and 20)
                                          and (center_id is null or char_length(center_id) between 1 and 40)),
  constraint ai_runs_memo_len      check ((memo_masked is null or char_length(memo_masked) <= 2000)
                                          and (again_reason is null or char_length(again_reason) <= 200)),
  constraint ai_runs_json_size     check (octet_length(input_masked::text) <= 20000
                                          and (output_masked is null or octet_length(output_masked::text) <= 20000)
                                          and (checks is null or octet_length(checks::text) <= 20000)),
  constraint ai_runs_error_len     check (error_code is null or char_length(error_code) between 1 and 60),
  constraint ai_runs_numbers_chk   check (masked_count >= 0
                                          and (http_status is null or http_status between 100 and 599)
                                          and (latency_ms is null or latency_ms >= 0)
                                          and (tokens_prompt is null or tokens_prompt >= 0)
                                          and (tokens_output is null or tokens_output >= 0)
                                          and (tokens_thought is null or tokens_thought >= 0))
);

create index ai_runs_created_idx on public.ai_runs (created_at);
create index ai_runs_user_idx    on public.ai_runs (user_id, created_at);
create index ai_runs_center_idx  on public.ai_runs (center_id, created_at);
create index ai_runs_post_idx    on public.ai_runs (post_id) where post_id is not null;

-- 지우지 않음(모든 접속 — service_role · postgres 포함):
--   INSERT: 'started' 로만, 결과 칸 비움, 시각은 DB 가 적음.
--   UPDATE: 'started' 줄을 결과(passed · rejected · failed)로 한 번만. 바뀔 수 있는 칸은 결과 칸뿐. 마친 시각은 DB 가 적음.
--   DELETE: 거절.
create or replace function public.ai_runs_keep() returns trigger
language plpgsql set search_path = public as $$
declare
  -- 마칠 때 바뀔 수 있는 칸
  result_cols text[] := array['outcome', 'finished_at', 'output_masked', 'checks', 'error_code', 'http_status',
                              'latency_ms', 'tokens_prompt', 'tokens_output', 'tokens_thought'];
begin
  if tg_op = 'DELETE' then
    raise exception 'AI 기록은 지울 수 없습니다.' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.outcome is distinct from 'started' or new.output_masked is not null or new.checks is not null
       or new.error_code is not null or new.http_status is not null or new.latency_ms is not null
       or new.tokens_prompt is not null or new.tokens_output is not null or new.tokens_thought is not null then
      raise exception 'AI 기록은 시작(started) 상태로만 만들 수 있습니다.' using errcode = '42501';
    end if;
    new.created_at := now();
    new.finished_at := null;
    return new;
  end if;

  -- UPDATE
  if old.outcome <> 'started' then
    raise exception '마친 AI 기록은 고칠 수 없습니다.' using errcode = '42501';
  end if;
  if new.outcome = 'started' then
    raise exception 'AI 기록은 결과(passed · rejected · failed)로만 마칠 수 있습니다.' using errcode = '42501';
  end if;
  if (to_jsonb(old) - result_cols) is distinct from (to_jsonb(new) - result_cols) then
    raise exception 'AI 기록은 결과 칸만 적을 수 있습니다.' using errcode = '42501';
  end if;
  new.finished_at := now();
  return new;
end
$$;
create trigger ai_runs_keep before insert or update or delete on public.ai_runs
  for each row execute function public.ai_runs_keep();

create or replace function public.ai_runs_no_truncate() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'AI 기록은 지울 수 없습니다.' using errcode = '42501';
end
$$;
create trigger ai_runs_no_truncate before truncate on public.ai_runs
  for each statement execute function public.ai_runs_no_truncate();

-- 읽기: 원장님 전체, 운영실 자기 센터(center_id null = 통합은 원장님만). 쓰기 정책은 두지 않는다(쓰기는 함수로만).
alter table public.ai_runs enable row level security;
create policy "ai_runs_read" on public.ai_runs for select to authenticated
  using (can_manage(center_id));

-- 권한: Supabase 기본 권한을 모두 회수하고 관리자 읽기만 준다. service_role 은 읽기만(쓰기는 함수로).
revoke all on public.ai_runs from anon, authenticated, service_role;
grant select on public.ai_runs to authenticated, service_role;
revoke all on sequence public.ai_runs_id_seq from anon, authenticated, service_role;
revoke execute on function public.ai_runs_keep() from public, anon, authenticated, service_role;
revoke execute on function public.ai_runs_no_truncate() from public, anon, authenticated, service_role;

commit;

-- 되돌림(7A):
--   ** 경고: 실제 적용 뒤 기록이 한 줄이라도 생긴 뒤에는 이 되돌림을 쓰지 않는다 — 지우지 않기로 한 AI 기록이 모두 사라진다. **
--   ** 고칠 일이 있으면 칸 · 제약을 더하는 새 묶음으로 한다. 되돌리기 전에 반드시 센다: select count(*) from public.ai_runs;  (0 이어야 한다) **
--   begin;
--   drop table if exists public.ai_runs;                  -- 트리거 · 정책 · 색인 · 제약 · 번호 생성기도 함께 지워진다
--   drop function if exists public.ai_runs_no_truncate();
--   drop function if exists public.ai_runs_keep();
--   commit;
--   (7B · 7C 를 먼저 되돌린다)


-- =====================================================================
-- 묶음 7B. 상한 표 ai_limits(한 줄) · 한 줄 유지 트리거 · 정책 · 권한
-- =====================================================================
begin;
set local lock_timeout = '5s';

create table public.ai_limits (
  id              smallint primary key default 1,                 -- 늘 1(한 줄)
  per_user_day    int,                                            -- 사람별 하루(null = 아직 정하지 않음)
  per_center_day  int,                                            -- 센터별 하루
  total_day       int,                                            -- 전체 하루
  per_post_tries  int not null default 3,                         -- 글 1건당 만들기 횟수(계획서 1-0: 3번)
  enabled         boolean not null default false,                 -- 비상 스위치(false = AI 를 쓸 수 없음)
  updated_at      timestamptz not null default now(),             -- 트리거만
  updated_by      uuid,                                           -- 트리거만(외래 키 없음)
  constraint ai_limits_one_row     check (id = 1),
  constraint ai_limits_numbers_chk check ((per_user_day is null or per_user_day >= 0)
                                          and (per_center_day is null or per_center_day >= 0)
                                          and (total_day is null or total_day >= 0)
                                          and per_post_tries >= 1),
  constraint ai_limits_enabled_need check (not enabled
                                           or (per_user_day is not null and per_center_day is not null and total_day is not null))
);

-- 고친 시각 · 사람은 트리거가 적고, 줄은 지우지 못한다(모든 접속).
create or replace function public.ai_limits_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'AI 상한 줄은 지울 수 없습니다. 끄려면 enabled 를 false 로 바꾸세요.' using errcode = '42501';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end
$$;
create trigger ai_limits_touch before insert or update or delete on public.ai_limits
  for each row execute function public.ai_limits_touch();

create or replace function public.ai_limits_no_truncate() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'AI 상한 줄은 지울 수 없습니다.' using errcode = '42501';
end
$$;
create trigger ai_limits_no_truncate before truncate on public.ai_limits
  for each statement execute function public.ai_limits_no_truncate();

-- 처음 줄: 꺼짐, 숫자 없음(원장님이 승인 지점 A5 에서 정한다 — 숫자를 미리 넣지 않는다)
insert into public.ai_limits (id) values (1);

alter table public.ai_limits enable row level security;
create policy "ai_limits_read" on public.ai_limits for select to authenticated
  using (exists (select 1 from public.admins a where a.id = auth.uid() and a.is_active));
create policy "ai_limits_write" on public.ai_limits for update to authenticated
  using (is_owner()) with check (is_owner());

revoke all on public.ai_limits from anon, authenticated, service_role;
grant select on public.ai_limits to authenticated, service_role;
grant update (per_user_day, per_center_day, total_day, per_post_tries, enabled) on public.ai_limits to authenticated;
revoke execute on function public.ai_limits_touch() from public, anon, authenticated, service_role;
revoke execute on function public.ai_limits_no_truncate() from public, anon, authenticated, service_role;

commit;

-- 되돌림(7B):
--   begin;
--   drop table if exists public.ai_limits;                -- 정책 · 트리거도 함께
--   drop function if exists public.ai_limits_no_truncate();
--   drop function if exists public.ai_limits_touch();
--   commit;
--   (7C 를 먼저 되돌린다)


-- =====================================================================
-- 묶음 7C. 기록 함수 ai_run_begin · ai_run_finish(security definer, 실행은 service_role 만) · 하루 시작 ai_day_start
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- 한국 시간 오늘 0시(timestamptz)
create or replace function public.ai_day_start() returns timestamptz
language sql stable set search_path = '' as $$
  select date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'
$$;

-- 기록 시작: 잠금 → 부른 사람 확인 → 상한 확인 → 'started' 줄 → 번호 · 남은 횟수.
--   오류(PostgREST 응답의 code / message):
--     P0001 ai_off            ai_limits 가 꺼져 있거나 숫자가 없음 → 화면 reason 'off'
--     P0001 ai_limit_post     글 1건당 횟수를 다 씀(post_id 가 있을 때만 셈)   → 'limit_ours'
--     P0001 ai_limit_user     사람별 하루 상한                                → 'limit_ours'
--     P0001 ai_limit_center   센터별 하루 상한(center_id 가 있을 때만 셈)      → 'limit_ours'
--     P0001 ai_limit_total    전체 하루 상한                                  → 'limit_ours'
--     42501 ai_not_admin      admins 에 그 사람 · 역할 · 센터가 맞는 줄이 없음  → 'error'
--     23514 · 23502           칸 값이 제약에 맞지 않음(mode · 길이 등)          → 'input'
--   오류 DETAIL 에 상한 숫자와 쓴 수를 적는다(원장님 화면용). 메모 · 자료는 오류에 넣지 않는다.
--   tries_left = 이 줄까지 센 뒤 그 글에 남은 횟수(post_id 가 null 이면 null).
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

-- 기록 마침: 'started' 줄을 한 번만 결과로. 결과 칸 외에는 바꾸지 않는다(트리거도 막음).
--   오류: P0001 ai_run_not_open(없는 번호 · 이미 마친 줄), 22023 ai_bad_outcome(passed · rejected · failed 가 아님).
create or replace function public.ai_run_finish(
  p_run_id          bigint,
  p_outcome         text,
  p_output_masked   jsonb default null,
  p_checks          jsonb default null,
  p_error_code      text  default null,
  p_http_status     int   default null,
  p_latency_ms      int   default null,
  p_tokens_prompt   int   default null,
  p_tokens_output   int   default null,
  p_tokens_thought  int   default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_outcome is null or p_outcome not in ('passed', 'rejected', 'failed') then
    raise exception 'ai_bad_outcome' using errcode = '22023', detail = '결과는 passed · rejected · failed 중 하나입니다.';
  end if;
  update public.ai_runs
     set outcome = p_outcome, output_masked = p_output_masked, checks = p_checks, error_code = p_error_code,
         http_status = p_http_status, latency_ms = p_latency_ms,
         tokens_prompt = p_tokens_prompt, tokens_output = p_tokens_output, tokens_thought = p_tokens_thought
   where id = p_run_id and outcome = 'started';
  if not found then
    raise exception 'ai_run_not_open' using detail = '없는 기록이거나 이미 마친 기록입니다.';
  end if;
end
$$;

revoke execute on function public.ai_day_start() from public, anon;
grant  execute on function public.ai_day_start() to authenticated, service_role;
revoke execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)
  from public, anon, authenticated;
grant  execute on function public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int)
  to service_role;
revoke execute on function public.ai_run_finish(bigint, text, jsonb, jsonb, text, int, int, int, int, int)
  from public, anon, authenticated;
grant  execute on function public.ai_run_finish(bigint, text, jsonb, jsonb, text, int, int, int, int, int)
  to service_role;

commit;

-- 되돌림(7C):
--   begin;
--   drop function if exists public.ai_run_finish(bigint, text, jsonb, jsonb, text, int, int, int, int, int);
--   drop function if exists public.ai_run_begin(uuid, text, text, bigint, text, text, text, text, text, jsonb, text, text, int);
--   drop function if exists public.ai_day_start();
--   commit;


-- =====================================================================
-- 적용 뒤 확인(읽기 전용)
-- =====================================================================
--   select relname, relkind, relrowsecurity, relacl from pg_class where relnamespace = 'public'::regnamespace and relname like 'ai\_%' order by 1;
--   select tablename, policyname, cmd, roles from pg_policies where tablename in ('ai_runs', 'ai_limits') order by 1, 2;
--   select tgname from pg_trigger where not tgisinternal and tgrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass) order by 1;
--   select proname, prosecdef, proacl from pg_proc where pronamespace = 'public'::regnamespace and proname like 'ai\_%' order by 1;
--   select id, per_user_day, per_center_day, total_day, per_post_tries, enabled from public.ai_limits;   -- 1 · null · null · null · 3 · false
--   Data API(anon key): ai_runs?select=id 401(42501) · ai_limits?select=id 401 · rpc/ai_run_begin 401 · rpc/ai_run_finish 401
