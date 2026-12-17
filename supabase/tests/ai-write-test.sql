-- =====================================================================
-- 글 자동화 7단계(AI 글쓰기 기록 · 상한) 시험 — supabase/ai-write.sql 의 묶음 본문 3개(7A~7C) + 시험 부분.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표 · 줄 · 권한 · 함수 · 정책).**
--   * 전체가 한 거래(begin)이고, 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 가짜 계정 3개(원장님 …a7 / 송도 운영실 …b7 / 청라 운영실 …c7, 이메일 @example.invalid)를 거래 안에서만 넣는다.
--   * 시험 도구(표 public._t7_result · _t7_run, 함수 public._t7_try · _t7_check · _t7_begin)도 거래 안에서만 존재한다.
--   * 상한 숫자(사람 3 · 센터 4 · 전체 5 · 글 2, 뒤에 원장님이 사람 4 · 전체 6 으로 고침)는 시험용 값이고 거래 안에서만 넣는다.
--     실제 처음 값은 정하지 않았다(계획서 1-D: 승인 지점 A5 에서 원장님이 정함). 적용하면 처음 줄은 숫자 없음 · 꺼짐이다.
--   * 기록 자료 · 메모는 모두 지어낸 [가짜] 값이다. 예약 · 문의 등 개인정보 표는 읽지도 쓰지도 않는다.
--
-- 실행 대상: **ai-write.sql 을 아직 적용하지 않은 DB**(이 파일이 묶음 본문을 거래 안에서 적용한다).
--   2026-12-17 보강(PR #219 채점 권고 #1): 7B · 7C 에 "and a.is_active" — 묶음 GA(admins.is_active)가 적용된 DB 여야 한다. 214 · 605 · 606(비활성 계정) 추가.
--   2026-12-17 PGlite(schema.sql — 묶음 GA 포함)에서 131건 중 130건 일치(001 은 흉내 DB 의 접속이 슈퍼유저라 어긋남 — 보강 전 판도 같음).
--   이미 적용된 DB 에서는 create table 이 "이미 있음" 오류로 멈춘다 — 아무것도 바뀌지 않는다.
-- 실행: SQL Editor 에 붙여넣고 Run, 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/ai-write-test.sql
--   (이 CLI 는 여러 문장을 한 거래로 보내고 마지막 문장 결과만 돌려준다 — 그래서 결과를 예외 문구로 받는다)
-- 결과: 오류 문구 "AI_WRITE_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 기록: 2026-12-08 운영 DB(미적용)에서 128건 일치(rollback). 실행 전후 public 표 · 보기 수(17) · 함수 수(21) · 정책 수(31) · 트리거 수(13)
--       · 제약 수(97), 표 권한 목록 해시, admins 줄 수(1) 같음, ai_ · _t7 표 · 함수 · 정책 · 시험 계정 0(읽기 전용 조회).
--       첫 실행은 126건 중 125건 일치였다(옛 813: 제약 오류 DETAIL 에 가린 메모가 보임 — RLS 를 건너뛰는 서버 함수 접속에서만. 813 · 814 · 815 로 나눠 기록).
-- 번호: 0xx 처음 상태 · 1xx 꺼짐 · 상한 표 · 2xx 상한 세기 · 3xx 기록 마침 · 지우지 않음 · 4xx 원장님 · 5xx 송도 운영실
--       6xx 청라 운영실(다른 센터) · 7xx 방문자 · 8xx 권한 목록
--   라벨 머리: Z 시스템 확인 · S 서버 함수(service_role) · L 상한 표(시스템) · O 표 소유자(postgres) · W 원장님 · M 송도 운영실
--             C 청라 운영실 · V 방문자 · P 권한 목록
-- 본문은 ai-write.sql 의 begin 과 commit 사이를 그대로 옮긴 것이다(묶음 머리의 lock_timeout 줄 제외 — 아래 한 번).
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
-- ---- 묶음 7A 본문 ----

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


-- ---- 묶음 7B 본문 ----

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


-- ---- 묶음 7C 본문 ----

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


-- ===== 7단계 시험 부분(이 앞에 묶음 7A~7C 본문이 붙는다) =====
create table public._t7_result (seq int, label text, expected text, got text, detail text);
grant select, insert on public._t7_result to anon, authenticated, service_role;

-- 문장을 돌리고 결과(ok:줄 수 / fail:오류 코드 문구)와 오류 DETAIL 을 적는다
create function public._t7_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint; d text;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._t7_result values (p_seq, p_label, p_expected, 'ok:' || n, null);
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
    insert into public._t7_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100), d);
  end;
end $f$;
create function public._t7_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._t7_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null'), null) $f$;
grant execute on function public._t7_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._t7_check(int, text, boolean) to anon, authenticated, service_role;

-- 기록 시작을 부르고 번호를 이름표로 남긴다(뒤 시험이 번호를 찾게)
create table public._t7_run (tag text primary key, run_id bigint, tries_left int);
grant select, insert on public._t7_run to service_role;
create function public._t7_begin(p_seq int, p_label text, p_expected text, p_tag text,
                                 p_user uuid, p_role text, p_center text, p_post bigint, p_mode text default 'fake') returns void
language plpgsql as $f$
declare r record; d text;
begin
  begin
    select * into r from public.ai_run_begin(p_user, p_role, p_center, p_post, 'class_open', '[가짜] 모델', 'low', '[가짜] p1', p_mode,
                                             '{"자료":"[가짜] 수학 반 한 줄 설명"}'::jsonb, '[가짜] 메모 [학생] [전화번호]', null, 2);
    insert into public._t7_run values (p_tag, r.run_id, r.tries_left);
    insert into public._t7_result values (p_seq, p_label, p_expected, 'ok:' || coalesce(r.tries_left::text, 'null'), null);
  exception when others then
    get stacked diagnostics d = pg_exception_detail;
    insert into public._t7_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100), d);
  end;
end $f$;
grant execute on function public._t7_begin(int, text, text, text, uuid, text, text, bigint, text) to anon, authenticated, service_role;

-- 가짜 계정 3개(거래 안에서만): 원장님 …a7 / 송도 운영실 …b7 / 청라 운영실 …c7
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a7', 't7-owner@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b7', 't7-songdo@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000c7', 't7-cheongna@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000a7', '[가짜] 시험 원장', 'owner',   null),
  ('00000000-0000-4000-8000-0000000000b7', '[가짜] 시험 송도', 'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000000000c7', '[가짜] 시험 청라', 'manager', 'cheongna');

-- ===== 0xx 처음 상태 · 시험 접속 =====
select public._t7_check(1, 'Z 시험 접속은 postgres(표 소유자, 슈퍼유저 아님)',
  current_user = 'postgres' and not (select rolsuper from pg_roles where rolname = current_user)
  and (select relowner::regrole::text = 'postgres' from pg_class where oid = 'public.ai_runs'::regclass));
select public._t7_check(2, 'Z ai_limits 처음 줄: 1줄 · 숫자 없음 · 3번 · 꺼짐',
  (select count(*) = 1 from public.ai_limits)
  and (select per_user_day is null and per_center_day is null and total_day is null and per_post_tries = 3 and not enabled
         from public.ai_limits where id = 1));
select public._t7_check(3, 'Z ai_runs 0줄', (select count(*) = 0 from public.ai_runs));
select public._t7_check(4, 'Z 하루 시작 = 한국 시간 0시',
  public.ai_day_start() <= now() and public.ai_day_start() > now() - interval '1 day'
  and to_char(public.ai_day_start() at time zone 'Asia/Seoul', 'HH24:MI:SS') = '00:00:00');

-- ===== 1xx 꺼짐 · 숫자 없음(서버 함수 = service_role) =====
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select public._t7_begin(101, 'S 꺼짐(처음 상태) → ai_off', 'fail:P0001 ai_off', 'x101', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', 9001);
reset role;
select public._t7_try(102, 'L 숫자 없이 켜기 → 제약', 'fail:23514', $q$update public.ai_limits set enabled = true$q$);
-- 숫자만 넣고 꺼 둔 채(시험용 값, 거래 안에서만)
select public._t7_try(103, 'L 시험용 숫자 넣기(꺼짐 그대로)', 'ok:1',
  $q$update public.ai_limits set per_user_day = 3, per_center_day = 4, total_day = 5, per_post_tries = 2$q$);
set local role service_role;
select public._t7_begin(104, 'S 숫자 있어도 꺼짐 → ai_off', 'fail:P0001 ai_off', 'x104', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', 9001);
reset role;
select public._t7_try(105, 'L 켜기', 'ok:1', $q$update public.ai_limits set enabled = true$q$);
select public._t7_try(106, 'L 켠 채 숫자 지우기 → 제약', 'fail:23514', $q$update public.ai_limits set total_day = null$q$);
select public._t7_try(107, 'L 음수 → 제약', 'fail:23514', $q$update public.ai_limits set per_user_day = -1$q$);
select public._t7_try(108, 'L 글 1건당 0번 → 제약', 'fail:23514', $q$update public.ai_limits set per_post_tries = 0$q$);
select public._t7_try(109, 'L 둘째 줄 넣기 → 거절', 'fail:23505', $q$insert into public.ai_limits (id) values (1)$q$);
select public._t7_try(110, 'L id 2 줄 넣기 → 제약', 'fail:23514', $q$insert into public.ai_limits (id) values (2)$q$);
select public._t7_try(111, 'L 시스템도 줄 지우기 거절(트리거)', 'fail:42501 AI 상한 줄은', $q$delete from public.ai_limits$q$);
select public._t7_try(112, 'L 시스템도 TRUNCATE 거절(트리거)', 'fail:42501 AI 상한 줄은', $q$truncate public.ai_limits$q$);

-- 어제(한국 시간) 줄 하나: 하루 상한에 세지 않는지 보려고. 트리거를 거래 안에서만 끄고 넣는다(소유자 접속의 한계도 함께 보임).
alter table public.ai_runs disable trigger ai_runs_keep;
insert into public.ai_runs (created_at, user_id, user_role, center_id, post_id, template, model, prompt_version, mode, memo_masked)
values (public.ai_day_start() - interval '1 second', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', null,
        'class_open', '[가짜] 모델', '[가짜] p1', 'fake', '[가짜] 어제 메모');
alter table public.ai_runs enable trigger ai_runs_keep;
select public._t7_check(113, 'Z 어제 줄 1줄 · 트리거 다시 켜짐',
  (select count(*) = 1 from public.ai_runs where created_at < public.ai_day_start())
  and (select tgenabled = 'O' from pg_trigger where tgname = 'ai_runs_keep'));

-- ===== 2xx 상한(시험용 값: 사람 3 · 센터 4 · 전체 5 · 글 2) =====
set local role service_role;
select public._t7_begin(200, 'S mode 이상한 값 → 제약(줄 안 생김)', 'fail:23514', 'x200', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', null, 'xx');
select public._t7_begin(201, 'S 송도 운영실 글 9001 첫째 → 남은 1', 'ok:1', 'r1', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', 9001);
select public._t7_begin(202, 'S 같은 글 둘째 → 남은 0', 'ok:0', 'r2', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', 9001);
select public._t7_begin(203, 'S 같은 글 셋째 → 글 상한', 'fail:P0001 ai_limit_post', 'x203', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', 9001);
select public._t7_begin(204, 'S 저장 전 글(post null) → 남은 null', 'ok:null', 'r4', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', null);
select public._t7_begin(205, 'S 넷째(어제 줄은 안 셈) → 사람 상한', 'fail:P0001 ai_limit_user', 'x205', '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', 9002);
select public._t7_begin(206, 'S 원장님 송도 글 → 센터 4번째 통과', 'ok:1', 'r6', '00000000-0000-4000-8000-0000000000a7', 'owner', 'songdo', 9003);
select public._t7_begin(207, 'S 원장님 송도 글 또 → 센터 상한', 'fail:P0001 ai_limit_center', 'x207', '00000000-0000-4000-8000-0000000000a7', 'owner', 'songdo', 9004);
select public._t7_begin(208, 'S 청라 운영실 → 전체 5번째 통과', 'ok:1', 'r8', '00000000-0000-4000-8000-0000000000c7', 'manager', 'cheongna', 9005);
select public._t7_begin(209, 'S 원장님 청라 → 전체 상한', 'fail:P0001 ai_limit_total', 'x209', '00000000-0000-4000-8000-0000000000a7', 'owner', 'cheongna', 9006);
select public._t7_begin(210, 'S 송도 운영실이 청라 센터로 → 계정 불일치', 'fail:42501 ai_not_admin', 'x210', '00000000-0000-4000-8000-0000000000b7', 'manager', 'cheongna', 9007);
select public._t7_begin(211, 'S 운영실이 owner 라고 → 계정 불일치', 'fail:42501 ai_not_admin', 'x211', '00000000-0000-4000-8000-0000000000b7', 'owner', 'songdo', 9007);
select public._t7_begin(212, 'S 없는 계정 → 계정 불일치', 'fail:42501 ai_not_admin', 'x212', '00000000-0000-4000-8000-0000000000d7', 'owner', null, 9007);
select public._t7_begin(213, 'S 운영실 센터 null → 계정 불일치', 'fail:42501 ai_not_admin', 'x213', '00000000-0000-4000-8000-0000000000c7', 'manager', null, 9007);
reset role;
-- 비활성(is_active false, 묶음 GA) 계정은 역할 · 센터가 맞아도 계정 불일치(0초 차단). 거래 안에서만 끄고 다시 켠다.
update public.admins set is_active = false where id = '00000000-0000-4000-8000-0000000000c7';
set local role service_role;
select public._t7_begin(214, 'S 비활성 청라 운영실 → 계정 불일치(줄 안 생김)', 'fail:42501 ai_not_admin', 'x214', '00000000-0000-4000-8000-0000000000c7', 'manager', 'cheongna', 9007);
reset role;
update public.admins set is_active = true where id = '00000000-0000-4000-8000-0000000000c7';
select public._t7_check(215, 'Z 상한 거절 때는 줄이 생기지 않음(어제 1 + 통과 5 = 6줄)', (select count(*) = 6 from public.ai_runs));
select public._t7_check(216, 'Z 오류 DETAIL 에 상한 숫자 · 쓴 수(사람 3번 중 3번)',
  (select detail like '%3번 중 3번%' from public._t7_result where seq = 205));
select public._t7_check(217, 'Z 기록 시작 뒤 이 거래가 그 잠금(advisory)을 쥠',
  exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
            and objid::bigint = (hashtext('public.ai_runs')::bigint & 4294967295)));
select public._t7_check(218, 'Z 함수 본문이 잠금 → 세기 → 넣기 순서',
  (select position('pg_advisory_xact_lock' in prosrc) between 1 and position('count(*)' in prosrc)
          and position('count(*)' in prosrc) < position('insert into public.ai_runs' in prosrc)
     from pg_proc where proname = 'ai_run_begin'));
select public._t7_check(219, 'Z 새 줄: started · 마친 시각 없음 · 칸 그대로',
  (select bool_and(r.outcome = 'started' and r.finished_at is null and r.mode = 'fake' and r.masked_count = 2
                   and r.memo_masked = '[가짜] 메모 [학생] [전화번호]' and r.template = 'class_open')
     from public.ai_runs r join public._t7_run t on t.run_id = r.id));
-- 하루 상한을 원장님이 늘리면 다시 통과(아래 4xx 에서 원장님 고치기 시험 뒤 다시 부름)

-- ===== 3xx 기록 마침 =====
set local role service_role;
select public._t7_try(301, 'S r1 passed 로 마침', 'ok',
  format($q$select public.ai_run_finish(%s, 'passed', '{"title":"[가짜] 제목","summary":"[가짜] 요약","paragraphs":["[가짜] 문단"]}'::jsonb,
          '{"passed":true,"hits":[]}'::jsonb, null, 200, 1234, 100, 50, 25)$q$, (select run_id from public._t7_run where tag = 'r1')));
select public._t7_try(302, 'S r1 두 번 마침 → 거절', 'fail:P0001 ai_run_not_open',
  format($q$select public.ai_run_finish(%s, 'failed')$q$, (select run_id from public._t7_run where tag = 'r1')));
select public._t7_try(303, 'S r2 를 started 로 마침 → 거절', 'fail:22023 ai_bad_outcome',
  format($q$select public.ai_run_finish(%s, 'started')$q$, (select run_id from public._t7_run where tag = 'r2')));
select public._t7_try(304, 'S r2 rejected 로 마침', 'ok',
  format($q$select public.ai_run_finish(%s, 'rejected', '{"title":"[가짜] 제목"}'::jsonb, '{"passed":false,"hits":[{"rule":"[가짜]"}]}'::jsonb)$q$,
         (select run_id from public._t7_run where tag = 'r2')));
select public._t7_try(305, 'S r4 failed(시간 초과) 로 마침', 'ok',
  format($q$select public.ai_run_finish(%s, 'failed', null, null, 'timeout', 504, 110000)$q$, (select run_id from public._t7_run where tag = 'r4')));
select public._t7_try(306, 'S 없는 번호 마침 → 거절', 'fail:P0001 ai_run_not_open', $q$select public.ai_run_finish(-1, 'passed')$q$);
select public._t7_try(307, 'S 결과 null → 거절', 'fail:22023 ai_bad_outcome',
  format($q$select public.ai_run_finish(%s, null)$q$, (select run_id from public._t7_run where tag = 'r6')));
select public._t7_try(308, 'S 상태 칸 범위 밖(http 999) → 제약', 'fail:23514',
  format($q$select public.ai_run_finish(%s, 'failed', null, null, 'x', 999)$q$, (select run_id from public._t7_run where tag = 'r6')));
select public._t7_try(309, 'S 서버 함수도 표에 직접 넣기 → 권한 없음', 'fail:42501',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode) values ('00000000-0000-4000-8000-0000000000a7', 'owner', null, 'x', 'x', 'x', 'fake')$q$);
select public._t7_try(310, 'S 서버 함수도 표 직접 고치기 → 권한 없음', 'fail:42501', $q$update public.ai_runs set outcome = 'failed'$q$);
select public._t7_try(311, 'S 서버 함수도 지우기 → 권한 없음', 'fail:42501', $q$delete from public.ai_runs$q$);
select public._t7_try(312, 'S 서버 함수도 TRUNCATE → 권한 없음', 'fail:42501', $q$truncate public.ai_runs$q$);
select public._t7_try(313, 'S 서버 함수 읽기(모든 줄, RLS 건너뜀)', 'ok:6', $q$select id from public.ai_runs$q$);
select public._t7_try(314, 'S 서버 함수 상한 읽기', 'ok:1', $q$select enabled from public.ai_limits$q$);
select public._t7_try(315, 'S 서버 함수 상한 고치기 → 권한 없음', 'fail:42501', $q$update public.ai_limits set enabled = false$q$);
reset role;
select public._t7_check(316, 'Z r1 passed · 마친 시각 · 토큰 · 결과 칸',
  (select outcome = 'passed' and finished_at is not null and tokens_prompt = 100 and tokens_output = 50 and tokens_thought = 25
          and http_status = 200 and latency_ms = 1234 and output_masked ->> 'title' = '[가짜] 제목' and (checks ->> 'passed')::boolean
     from public.ai_runs where id = (select run_id from public._t7_run where tag = 'r1')));
select public._t7_check(317, 'Z r2 rejected · r4 failed timeout 504 · r6 아직 started',
  (select outcome = 'rejected' from public.ai_runs where id = (select run_id from public._t7_run where tag = 'r2'))
  and (select outcome = 'failed' and error_code = 'timeout' and http_status = 504 from public.ai_runs where id = (select run_id from public._t7_run where tag = 'r4'))
  and (select outcome = 'started' from public.ai_runs where id = (select run_id from public._t7_run where tag = 'r6')));

-- 지우지 않음: 표 소유자(postgres) 접속도 트리거가 막는다
select public._t7_try(320, 'O 소유자 지우기 → 트리거 거절', 'fail:42501 AI 기록은 지울', $q$delete from public.ai_runs$q$);
select public._t7_try(321, 'O 소유자 한 줄 지우기 → 트리거 거절', 'fail:42501 AI 기록은 지울',
  format($q$delete from public.ai_runs where id = %s$q$, (select run_id from public._t7_run where tag = 'r6')));
select public._t7_try(322, 'O 소유자 TRUNCATE → 트리거 거절', 'fail:42501 AI 기록은 지울', $q$truncate public.ai_runs$q$);
select public._t7_try(323, 'O 마친 줄 결과 바꾸기 → 거절', 'fail:42501 마친 AI 기록은',
  format($q$update public.ai_runs set outcome = 'failed' where id = %s$q$, (select run_id from public._t7_run where tag = 'r1')));
select public._t7_try(324, 'O 마친 줄 메모 바꾸기 → 거절', 'fail:42501 마친 AI 기록은',
  format($q$update public.ai_runs set memo_masked = 'x' where id = %s$q$, (select run_id from public._t7_run where tag = 'r2')));
select public._t7_try(325, 'O started 줄 사람 바꾸기 → 거절', 'fail:42501 AI 기록은 결과 칸만',
  format($q$update public.ai_runs set outcome = 'failed', user_id = '00000000-0000-4000-8000-0000000000c7' where id = %s$q$, (select run_id from public._t7_run where tag = 'r6')));
select public._t7_try(326, 'O started 줄을 started 그대로 고치기 → 거절', 'fail:42501 AI 기록은 결과(',
  format($q$update public.ai_runs set tokens_prompt = 1 where id = %s$q$, (select run_id from public._t7_run where tag = 'r6')));
select public._t7_try(327, 'O 결과 상태로 바로 넣기 → 거절', 'fail:42501 AI 기록은 시작',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode, outcome, finished_at) values ('00000000-0000-4000-8000-0000000000a7', 'owner', null, 'x', 'x', 'x', 'fake', 'passed', now())$q$);
select public._t7_try(328, 'O 시작 상태지만 토큰 채워 넣기 → 거절', 'fail:42501 AI 기록은 시작',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode, tokens_prompt) values ('00000000-0000-4000-8000-0000000000a7', 'owner', null, 'x', 'x', 'x', 'fake', 5)$q$);
select public._t7_try(329, 'O 운영실 센터 null 줄 → 제약', 'fail:23514',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode) values ('00000000-0000-4000-8000-0000000000b7', 'manager', null, 'x', 'x', 'x', 'fake')$q$);
-- service_role 에 지우기 권한을 거래 안에서만 줘도 트리거가 막는지
grant delete, truncate on public.ai_runs to service_role;
set local role service_role;
select public._t7_try(330, 'S (권한을 줘도) 서버 함수 지우기 → 트리거 거절', 'fail:42501 AI 기록은 지울', $q$delete from public.ai_runs$q$);
select public._t7_try(331, 'S (권한을 줘도) 서버 함수 TRUNCATE → 트리거 거절', 'fail:42501 AI 기록은 지울', $q$truncate public.ai_runs$q$);
reset role;
revoke delete, truncate on public.ai_runs from service_role;
select public._t7_check(332, 'Z 지우기 시도 뒤에도 6줄', (select count(*) = 6 from public.ai_runs));

-- ===== 4xx 원장님(owner) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a7","role":"authenticated"}', true);
set local role authenticated;
select public._t7_try(401, 'W 기록 전체 읽기(6줄)', 'ok:6', $q$select * from public.ai_runs$q$);
select public._t7_try(402, 'W 기록 넣기 → 권한 없음', 'fail:42501',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode) values ('00000000-0000-4000-8000-0000000000a7', 'owner', null, 'x', 'x', 'x', 'fake')$q$);
select public._t7_try(403, 'W 기록 고치기 → 권한 없음', 'fail:42501', $q$update public.ai_runs set outcome = 'failed'$q$);
select public._t7_try(404, 'W 기록 지우기 → 권한 없음', 'fail:42501', $q$delete from public.ai_runs$q$);
select public._t7_try(405, 'W 기록 TRUNCATE → 권한 없음', 'fail:42501', $q$truncate public.ai_runs$q$);
select public._t7_try(406, 'W 기록 시작 함수 → 권한 없음', 'fail:42501',
  $q$select public.ai_run_begin('00000000-0000-4000-8000-0000000000a7', 'owner', null, null, 'class_open', 'x', null, 'x', 'fake', '{}'::jsonb, null)$q$);
select public._t7_try(407, 'W 기록 마침 함수 → 권한 없음', 'fail:42501',
  format($q$select public.ai_run_finish(%s, 'passed')$q$, (select run_id from public._t7_run where tag = 'r6')));
select public._t7_try(408, 'W 상한 읽기', 'ok:1', $q$select * from public.ai_limits$q$);
select public._t7_try(409, 'W 상한 고치기(사람 3 → 4 · 전체 5 → 6)', 'ok:1', $q$update public.ai_limits set per_user_day = 4, total_day = 6$q$);
select public._t7_try(410, 'W 상한 쓴 사람 칸 직접 쓰기 → 권한 없음', 'fail:42501', $q$update public.ai_limits set updated_by = null$q$);
select public._t7_try(411, 'W 상한 줄 넣기 → 권한 없음', 'fail:42501', $q$insert into public.ai_limits (id) values (1)$q$);
select public._t7_try(412, 'W 상한 줄 지우기 → 권한 없음', 'fail:42501', $q$delete from public.ai_limits$q$);
select public._t7_try(413, 'W 상한 숫자 없이 켜 두기 → 제약', 'fail:23514', $q$update public.ai_limits set per_center_day = null$q$);
reset role;
select public._t7_check(414, 'Z 원장님이 고친 줄: 쓴 사람 = 원장님 · 고친 시각',
  (select per_user_day = 4 and total_day = 6 and updated_by = '00000000-0000-4000-8000-0000000000a7' and updated_at <= now()
     from public.ai_limits where id = 1));
set local role service_role;
select public._t7_begin(415, 'S 원장님이 늘린 뒤 송도 운영실 다시 → 사람은 통과, 센터 4 에 걸림', 'fail:P0001 ai_limit_center', 'x415',
                        '00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', 9010);
select public._t7_begin(416, 'S 청라 운영실 둘째 → 통과(전체 6번째)', 'ok:1', 'r16', '00000000-0000-4000-8000-0000000000c7', 'manager', 'cheongna', 9011);
select public._t7_begin(417, 'S 청라 운영실 셋째 → 전체 상한(6)', 'fail:P0001 ai_limit_total', 'x417', '00000000-0000-4000-8000-0000000000c7', 'manager', 'cheongna', 9012);
reset role;

-- ===== 5xx 송도 운영실(manager) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b7","role":"authenticated"}', true);
set local role authenticated;
select public._t7_try(501, 'M 자기 센터 기록만(어제 · r1 · r2 · r4 · r6 = 5)', 'ok:5', $q$select id, center_id, outcome, memo_masked from public.ai_runs$q$);
select public._t7_try(502, 'M 다른 센터(청라) 줄 0건', 'ok:0', $q$select id from public.ai_runs where center_id = 'cheongna'$q$);
select public._t7_try(503, 'M 센터 아닌 줄로 거르기도 송도만', 'ok:0', $q$select id from public.ai_runs where center_id is distinct from 'songdo'$q$);
select public._t7_try(504, 'M 기록 넣기 → 권한 없음', 'fail:42501',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode) values ('00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', 'x', 'x', 'x', 'fake')$q$);
select public._t7_try(505, 'M 기록 고치기 → 권한 없음', 'fail:42501', $q$update public.ai_runs set outcome = 'failed' where center_id = 'songdo'$q$);
select public._t7_try(506, 'M 기록 지우기 → 권한 없음', 'fail:42501', $q$delete from public.ai_runs where center_id = 'songdo'$q$);
select public._t7_try(507, 'M 기록 TRUNCATE → 권한 없음', 'fail:42501', $q$truncate public.ai_runs$q$);
select public._t7_try(508, 'M 기록 시작 함수 → 권한 없음', 'fail:42501',
  $q$select public.ai_run_begin('00000000-0000-4000-8000-0000000000b7', 'manager', 'songdo', null, 'class_open', 'x', null, 'x', 'fake', '{}'::jsonb, null)$q$);
select public._t7_try(509, 'M 기록 마침 함수 → 권한 없음', 'fail:42501',
  format($q$select public.ai_run_finish(%s, 'passed')$q$, (select run_id from public._t7_run where tag = 'r6')));
select public._t7_try(510, 'M 상한 읽기(남은 횟수 보이기)', 'ok:1', $q$select per_user_day, per_center_day, total_day, per_post_tries, enabled from public.ai_limits$q$);
select public._t7_try(511, 'M 상한 고치기 → 0줄(RLS: 원장님만)', 'ok:0', $q$update public.ai_limits set enabled = false$q$);
select public._t7_try(512, 'M 상한 줄 지우기 → 권한 없음', 'fail:42501', $q$delete from public.ai_limits$q$);
select public._t7_try(513, 'M 하루 시작 함수', 'ok:1', $q$select public.ai_day_start()$q$);
reset role;
select public._t7_check(514, 'Z 운영실이 고치려 한 뒤에도 켜짐 그대로', (select enabled from public.ai_limits where id = 1));

-- ===== 6xx 청라 운영실(다른 센터) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c7","role":"authenticated"}', true);
set local role authenticated;
select public._t7_try(601, 'C 자기 센터 줄만(r8 · r16 = 2)', 'ok:2', $q$select id from public.ai_runs$q$);
select public._t7_try(602, 'C 송도 줄 0건', 'ok:0', $q$select id from public.ai_runs where center_id = 'songdo'$q$);
select public._t7_try(603, 'C 송도 줄 번호로 집어 읽기 0건', 'ok:0',
  format($q$select memo_masked from public.ai_runs where id = %s$q$, (select run_id from public._t7_run where tag = 'r1')));
select public._t7_try(604, 'C 송도 줄 지우기 → 권한 없음', 'fail:42501', $q$delete from public.ai_runs where center_id = 'songdo'$q$);
select public._t7_try(605, 'C 활성 계정은 상한 읽기 1줄', 'ok:1', $q$select enabled from public.ai_limits$q$);
reset role;
-- 비활성(is_active false, 묶음 GA) 운영실은 상한도 읽지 못한다(ai_limits_read 의 and a.is_active — 0초 차단). 거래 안에서만 끄고 다시 켠다.
update public.admins set is_active = false where id = '00000000-0000-4000-8000-0000000000c7';
set local role authenticated;
select public._t7_try(606, 'C 비활성 계정은 상한 읽기 0줄', 'ok:0', $q$select enabled from public.ai_limits$q$);
reset role;
update public.admins set is_active = true where id = '00000000-0000-4000-8000-0000000000c7';

-- ===== 7xx 방문자(anon) =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._t7_try(701, 'V 기록 읽기 → 권한 없음', 'fail:42501', $q$select id from public.ai_runs$q$);
select public._t7_try(702, 'V 기록 칸 하나 읽기 → 권한 없음', 'fail:42501', $q$select memo_masked from public.ai_runs$q$);
select public._t7_try(703, 'V 기록 넣기 → 권한 없음', 'fail:42501',
  $q$insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode) values ('00000000-0000-4000-8000-0000000000a7', 'owner', null, 'x', 'x', 'x', 'fake')$q$);
select public._t7_try(704, 'V 기록 고치기 → 권한 없음', 'fail:42501', $q$update public.ai_runs set outcome = 'failed'$q$);
select public._t7_try(705, 'V 기록 지우기 → 권한 없음', 'fail:42501', $q$delete from public.ai_runs$q$);
select public._t7_try(706, 'V 기록 TRUNCATE → 권한 없음', 'fail:42501', $q$truncate public.ai_runs$q$);
select public._t7_try(707, 'V 상한 읽기 → 권한 없음', 'fail:42501', $q$select enabled from public.ai_limits$q$);
select public._t7_try(708, 'V 상한 고치기 → 권한 없음', 'fail:42501', $q$update public.ai_limits set enabled = false$q$);
select public._t7_try(709, 'V 기록 시작 함수 → 권한 없음', 'fail:42501',
  $q$select public.ai_run_begin('00000000-0000-4000-8000-0000000000a7', 'owner', null, null, 'class_open', 'x', null, 'x', 'fake', '{}'::jsonb, null)$q$);
select public._t7_try(710, 'V 기록 마침 함수 → 권한 없음', 'fail:42501', $q$select public.ai_run_finish(1, 'passed')$q$);
select public._t7_try(711, 'V 하루 시작 함수 → 권한 없음', 'fail:42501', $q$select public.ai_day_start()$q$);
select public._t7_try(712, 'V 기록 칸 통계(pg_stats) 0줄', 'ok:0', $q$select attname from pg_stats where schemaname = 'public' and tablename = 'ai_runs'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 8xx 권한 목록(시스템, 읽기) =====
select public._t7_check(801, 'P anon: 두 표 어떤 권한도 없음',
  not exists (select 1 from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
               where has_table_privilege('anon', 'public.ai_runs', p) or has_table_privilege('anon', 'public.ai_limits', p)));
select public._t7_check(802, 'P authenticated: ai_runs 는 읽기만',
  has_table_privilege('authenticated', 'public.ai_runs', 'select')
  and not exists (select 1 from unnest(array['insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
                   where has_table_privilege('authenticated', 'public.ai_runs', p)));
select public._t7_check(803, 'P service_role: ai_runs 는 읽기만(쓰기는 함수로)',
  has_table_privilege('service_role', 'public.ai_runs', 'select')
  and not exists (select 1 from unnest(array['insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
                   where has_table_privilege('service_role', 'public.ai_runs', p)));
select public._t7_check(804, 'P authenticated: ai_limits 읽기 + 숫자 · 켜기 5칸 고치기만, 넣기 · 지우기 · TRUNCATE 없음',
  has_table_privilege('authenticated', 'public.ai_limits', 'select')
  and not exists (select 1 from unnest(array['insert', 'delete', 'truncate', 'references', 'trigger']) p
                   where has_table_privilege('authenticated', 'public.ai_limits', p))
  and (select string_agg(attname, ',' order by attnum) = 'per_user_day,per_center_day,total_day,per_post_tries,enabled'
         from pg_attribute where attrelid = 'public.ai_limits'::regclass and attnum > 0
           and has_column_privilege('authenticated', 'public.ai_limits', attname, 'update')));
select public._t7_check(805, 'P service_role: ai_limits 읽기만',
  has_table_privilege('service_role', 'public.ai_limits', 'select')
  and not exists (select 1 from unnest(array['insert', 'update', 'delete', 'truncate']) p
                   where has_table_privilege('service_role', 'public.ai_limits', p)));
select public._t7_check(806, 'P 번호 생성기: API 역할 권한 없음',
  not exists (select 1 from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['usage', 'select', 'update']) p
               where has_sequence_privilege(r, 'public.ai_runs_id_seq', p)));
select public._t7_check(807, 'P 기록 함수 2개: service_role 만 실행 · security definer · search_path 고정',
  (select bool_and(not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('authenticated', oid, 'execute')
                   and has_function_privilege('service_role', oid, 'execute') and prosecdef
                   and proconfig @> array['search_path=public'])
     from pg_proc where pronamespace = 'public'::regnamespace and proname in ('ai_run_begin', 'ai_run_finish'))
  and (select count(*) = 2 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('ai_run_begin', 'ai_run_finish')));
select public._t7_check(808, 'P 트리거 함수 4개: 아무 API 역할도 실행 못 함 · definer 아님',
  (select count(*) = 4 and bool_and(not prosecdef
                                    and not has_function_privilege('anon', oid, 'execute')
                                    and not has_function_privilege('authenticated', oid, 'execute')
                                    and not has_function_privilege('service_role', oid, 'execute'))
     from pg_proc where pronamespace = 'public'::regnamespace
      and proname in ('ai_runs_keep', 'ai_runs_no_truncate', 'ai_limits_touch', 'ai_limits_no_truncate')));
select public._t7_check(809, 'P anon 이 실행할 수 있는 ai_ 함수 없음',
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'ai\_%'
                and has_function_privilege('anon', oid, 'execute')));
select public._t7_check(810, 'P 정책 3개(ai_runs 읽기 1 · ai_limits 읽기 · 고치기 2) · RLS 켜짐 · 쓰기 정책 없는 ai_runs',
  (select count(*) = 3 from pg_policies where tablename in ('ai_runs', 'ai_limits'))
  and (select count(*) = 1 from pg_policies where tablename = 'ai_runs' and cmd = 'SELECT')
  and (select bool_and(relrowsecurity) from pg_class where oid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass)));
select public._t7_check(811, 'P 트리거 4개(행 · TRUNCATE) 모두 켜짐',
  (select count(*) = 4 and bool_and(tgenabled = 'O') from pg_trigger
    where not tgisinternal and tgrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass)));
select public._t7_check(812, 'P 외래 키 없음(ai_runs · ai_limits)',
  not exists (select 1 from pg_constraint where contype = 'f' and conrelid in ('public.ai_runs'::regclass, 'public.ai_limits'::regclass)));
select public._t7_check(813, 'P 함수 · 트리거가 낸 오류 문구 · DETAIL 에 메모 글자가 없음(제약 23514 제외)',
  not exists (select 1 from public._t7_result where got not like 'fail:23514%' and coalesce(got, '') || coalesce(detail, '') like '%메모%'));
select public._t7_check(814, 'P (대조) 제약 오류의 DETAIL(Failing row)은 RLS 를 건너뛰는 서버 함수 접속에 줄 내용(가린 메모)을 보인다 — W3 는 DB 오류 DETAIL 을 응답에 넣지 않는다',
  exists (select 1 from public._t7_result where seq = 200 and detail like '%[가짜] 메모%'));
select public._t7_check(815, 'P 방문자 · 운영실 · 원장님(7xx · 5xx · 6xx · 4xx) 오류에는 기록 줄 내용이 없음',
  not exists (select 1 from public._t7_result where seq between 400 and 799 and coalesce(got, '') || coalesce(detail, '') like '%[가짜]%'));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._t7_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 90), E'\n' order by seq)
    into x, r
    from public._t7_result where not (got = expected or got like expected || ':%' or got like expected || ' %' or got like expected || '%' and expected like '% %');
  raise exception E'AI_WRITE_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
