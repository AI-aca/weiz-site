-- =====================================================================
-- 묶음 AL(총괄 관리자 전용 활동 로그 — audit_logs · 자동 기록 트리거 · 기록 함수) 시험.
--   supabase/audit-logs.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표 · 함수 · 트리거 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 AL 도 이 거래 안에서만 적용한다(본문은 supabase/audit-logs.sql 의 "묶음 AL 본문" · "되돌림 AL 본문"과 글자 그대로 같다 —
--     supabase/tests/audit-logs-sql.test.mjs 가 확인).
--   * 가짜 계정 7개(이메일 @example.invalid, id …000000ad0001~ad0007 — 5~7 은 이름 빈 값 · 공백뿐 · 60자 넘음)와 시험 도구(표 public._al_result, 함수 public._al_try · _al_check),
--     가짜 글 · 일정 · 예약 · 합격 실적 줄([가짜] 표시)은 거래 안에서만 존재한다.
-- 실행 대상: 묶음 GA(google-auth.sql)가 적용된 DB. result_entries · ai_runs · ai_limits(9단계 · 7단계)가 없으면 그 번호(6xx · 7xx · 44x)는 건너뛴다(통과로 셈하지 않음).
-- 실행(승인 뒤에만):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/audit-logs-test.sql
-- 결과: 오류 문구 "AUDIT_LOGS_TEST total=N mismatches=0" 이면 통과. N 은 운영 DB 75(합격 실적 · AI 표가 있어 건너뛰는 번호 없음 — 2026-12-17 · 12-18),
--   PGlite(schema.sql 위 — 그 표들이 없어 6xx · 7xx · 44x 를 건너뜀) 60. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 표 · 권한 · 트리거 · 2xx 글 · 일정(원장님 · 운영실) · 3xx 예약함(방문자 접수 제외 · 개인정보 없음) · 4xx 센터 · 설정 · 상한 ·
--       5xx 고치기 · 지우기 · 비우기 막기 · 기록 함수 권한 · 가림 · 6xx 합격 실적 일괄 · 7xx AI 실행 · 8xx 읽기 권한(운영실 · 방문자 · 비활성 총괄) ·
--       9xx 되돌림 · 다시 적용
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._al_result (seq int, label text, expected text, got text);
grant select, insert on public._al_result to anon, authenticated, service_role;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>' 를 남긴다
create function public._al_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._al_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._al_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
create function public._al_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._al_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._al_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._al_check(int, text, boolean) to anon, authenticated, service_role;

-- ===== 묶음 AL 적용(거래 안에서만) =====
-- ---- 묶음 AL 본문 시작 ----
-- AL-1 표
create table if not exists public.audit_logs (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),   -- 트리거가 now() 로 적는다
  actor_id    uuid,                                 -- 외래 키 없음(계정을 지워도 남음). 시스템이면 null
  actor_name  text not null,                        -- 그때 관리자 이름(스냅샷)
  actor_role  text not null,                        -- owner · manager · system
  center_id   text,                                 -- 외래 키 없음(null = 통합 · 전체)
  category    text not null,                        -- post · event · inquiry · result · center · account · ai · system
  action      text not null,                        -- 예: post.publish · inquiry.status_change · account.disable
  target_type text not null,                        -- 표 이름(posts · inquiries …)
  target_id   text,                                 -- 대상 번호(글 번호 · uuid 등)
  summary     text not null,                        -- 가린 한 줄 요약(300자)
  meta        jsonb not null default '{}'::jsonb,   -- 비식별 부가 정보(바뀐 칸 이름 · 상태 전이 · 건수)
  constraint audit_logs_role_chk     check (actor_role in ('owner', 'manager', 'system')),
  constraint audit_logs_category_chk check (category in ('post', 'event', 'inquiry', 'result', 'center', 'account', 'ai', 'system')),
  constraint audit_logs_text_len     check (
    char_length(actor_name) between 1 and 60
    and char_length(action) between 1 and 60
    and char_length(target_type) between 1 and 40
    and (target_id is null or char_length(target_id) between 1 and 80)
    and (center_id is null or char_length(center_id) between 1 and 40)
    and char_length(summary) between 1 and 300
  ),
  constraint audit_logs_meta_chk     check (jsonb_typeof(meta) = 'object' and octet_length(meta::text) <= 4096)
);
create index if not exists audit_logs_created_idx          on public.audit_logs (created_at desc, id desc);
create index if not exists audit_logs_category_created_idx on public.audit_logs (category, created_at desc, id desc);
create index if not exists audit_logs_center_created_idx   on public.audit_logs (center_id, created_at desc, id desc);
create index if not exists audit_logs_actor_created_idx    on public.audit_logs (actor_id, created_at desc, id desc) where actor_id is not null;

-- AL-2 요약 글 2차 가림(휴대폰 · 주민등록번호 꼴 · 이메일 앞부분)
create or replace function public.audit_mask(p text) returns text
language sql immutable set search_path = public, pg_temp as $m$
  select regexp_replace(
           regexp_replace(
             regexp_replace(coalesce(p, ''), '\d{6}-?[1-4]\d{6}', '[가림]', 'g'),
             '01[016789][-. ]?\d{3,4}[-. ]?\d{4}', '[연락처]', 'g'),
           '([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@', '\1***@', 'g')
$m$;
revoke all on function public.audit_mask(text) from public, anon, authenticated, service_role;

-- AL-3 고치기 · 지우기 · 비우기 막기(모든 접속), 넣을 때 시각 · 가림 강제
create or replace function public.audit_logs_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $i$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';
  end if;
  new.created_at := now();
  new.summary := left(public.audit_mask(new.summary), 300);
  return new;
end
$i$;
revoke all on function public.audit_logs_immutable() from public, anon, authenticated, service_role;
drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable before insert or update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();

create or replace function public.audit_logs_no_truncate() returns trigger
language plpgsql set search_path = public, pg_temp as $n$
begin
  raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';
end
$n$;
revoke all on function public.audit_logs_no_truncate() from public, anon, authenticated, service_role;
drop trigger if exists audit_logs_no_truncate on public.audit_logs;
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.audit_logs_no_truncate();

-- AL-4 RLS · 권한: 활성 총괄 관리자만 읽는다. 쓰기 정책 없음.
alter table public.audit_logs enable row level security;
drop policy if exists "audit_logs_owner_read" on public.audit_logs;
create policy "audit_logs_owner_read" on public.audit_logs for select to authenticated
  using (public.is_owner());
revoke all on public.audit_logs from public, anon, authenticated, service_role;
revoke all on sequence public.audit_logs_id_seq from public, anon, authenticated, service_role;
grant select on public.audit_logs to authenticated, service_role;

-- AL-5 기록 함수(서버 함수 service_role 만 부른다)
create or replace function public.audit_log_write(
  p_actor_id    uuid,
  p_category    text,
  p_action      text,
  p_target_type text,
  p_target_id   text,
  p_center_id   text,
  p_summary     text,
  p_meta        jsonb default '{}'::jsonb,
  p_actor_role  text  default null,
  p_actor_name  text  default null
) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $w$
declare
  v_name  text := nullif(btrim(coalesce(p_actor_name, '')), '');
  v_role  text := p_actor_role;
  v_aname text;
  v_arole text;
  v_meta  jsonb := coalesce(p_meta, '{}'::jsonb);
  v_id    bigint;
begin
  if p_actor_id is not null and (v_name is null or v_role is null) then
    select a.name, a.role into v_aname, v_arole from public.admins a where a.id = p_actor_id;
    -- 관리자 이름이 빈 값 · 공백뿐이면 대체 이름(기록 제약 때문에 그 관리자의 저장이 되돌려지지 않게)
    v_name := coalesce(v_name, nullif(btrim(v_aname), ''));
    v_role := coalesce(v_role, v_arole);
  end if;
  if v_role is null or v_role not in ('owner', 'manager', 'system') then
    v_role := 'system';
  end if;
  v_name := left(coalesce(v_name, case when p_actor_id is null then '시스템' else '알 수 없는 계정' end), 60);
  if jsonb_typeof(v_meta) <> 'object' or octet_length(v_meta::text) > 4096 then
    v_meta := '{}'::jsonb;
  end if;
  insert into public.audit_logs (actor_id, actor_name, actor_role, center_id, category, action, target_type, target_id, summary, meta)
  values (p_actor_id, v_name, v_role, left(nullif(p_center_id, ''), 40), p_category, left(p_action, 60), left(p_target_type, 40),
          left(nullif(p_target_id, ''), 80), left(coalesce(nullif(btrim(p_summary), ''), p_action), 300), v_meta)
  returning id into v_id;
  return v_id;
end
$w$;
revoke all on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) to service_role;

-- AL-6 자동 기록: 관리자(JWT 역할 authenticated + admins 에 있는 계정)가 Data API 로 바꾼 줄
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $a$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_jwt    text;
  v_uid    uuid := auth.uid();
  v_name   text;
  v_role   text;
  v_old    jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new    jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row    jsonb;
  v_fields text[] := '{}';
  v_rest   text[];
  v_cat    text;
  v_act    text;
  v_sum    text;
  v_meta   jsonb := '{}'::jsonb;
  v_kind   text;
  v_title  text;
  v_from   text;
  v_to     text;
  v_center text;
  v_target text;
  v_pfx    text;
begin
  v_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '');
  -- 방문자 예약 접수(anon) · 서버 함수(service_role) · SQL Editor · 예약 파기 작업은 적지 않는다(원장님 결정 2026-12-17)
  if v_jwt <> 'authenticated' or v_uid is null then
    return null;
  end if;
  select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;
  if v_role is null then
    return null;
  end if;

  v_row := coalesce(v_new, v_old);
  v_center := v_row ->> 'center_id';
  v_target := v_row ->> 'id';
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_fields
      from jsonb_object_keys(v_new) as k
     where k not in ('updated_at', 'updated_by', 'published_at', 'requested_at', 'requested_by', 'reviewed_at', 'reviewed_by',
                     'closed_at', 'closed_by', 'masked_name')
       and (v_new -> k) is distinct from (v_old -> k);
    if cardinality(v_fields) = 0 then
      return null;   -- 고친 시각만 바뀜
    end if;
  end if;

  if tg_table_name in ('posts', 'events') then
    v_pfx := case tg_table_name when 'posts' then 'post' else 'event' end;
    v_cat := v_pfx;
    v_title := left(coalesce(v_row ->> 'title', ''), 60);
    v_kind := case
      when tg_table_name = 'events' then '설명회·간담회'
      when v_row ->> 'type' = 'notice' then '공지사항'
      when v_row ->> 'type' = 'story' then '센터 이야기'
      when v_row ->> 'type' = 'admission' then '입시정보'
      else '글' end;
    if tg_table_name = 'posts' then
      v_meta := jsonb_build_object('type', v_row ->> 'type');
    end if;
    if tg_op = 'INSERT' then
      v_act := v_pfx || '.create';
      v_sum := format('%s 새로 만듦: %s', v_kind, v_title);
      v_meta := v_meta || jsonb_build_object('to', v_new ->> 'status');
    elsif tg_op = 'DELETE' then
      v_act := v_pfx || '.delete';
      v_sum := format('%s 삭제: %s', v_kind, v_title);
    else
      v_from := v_old ->> 'status';
      v_to := v_new ->> 'status';
      if v_from is distinct from v_to then
        v_act := v_pfx || case
          when v_to = 'pending' then '.request_review'
          when v_to = 'published' then '.publish'
          when v_from = 'pending' and v_to = 'draft' and nullif(v_new ->> 'return_reason', '') is not null then '.return'
          when v_from = 'pending' and v_to = 'draft' then '.cancel_request'
          when v_from = 'published' then '.unpublish'
          else '.status_change' end;
        v_sum := format('%s %s: %s', v_kind, case split_part(v_act, '.', 2)
          when 'request_review' then '확인 요청'
          when 'publish' then '공개'
          when 'return' then '돌려보냄'
          when 'cancel_request' then '확인 요청 취소'
          when 'unpublish' then '내림'
          else '상태 변경' end, v_title);
        v_meta := v_meta || jsonb_build_object('from', v_from, 'to', v_to);
      elsif tg_table_name = 'events' and (v_new -> 'is_closed') is distinct from (v_old -> 'is_closed') then
        -- 정원이 차서 닫힘(묶음 SX supabase/seats-export.sql 의 closed_reason — 칸이 없는 DB 에서는 걸리지 않는다)
        v_act := case when (v_new ->> 'is_closed')::boolean and v_new ->> 'closed_reason' = 'full' then 'event.autoclose'
                      when (v_new ->> 'is_closed')::boolean then 'event.close' else 'event.reopen' end;
        v_sum := format('%s %s: %s', v_kind, case v_act when 'event.autoclose' then '정원이 차서 자동 마감' when 'event.close' then '신청 마감' else '신청 다시 받기' end, v_title);
      else
        v_act := v_pfx || '.update';
        v_sum := format('%s 고침: %s', v_kind, v_title);
      end if;
      v_meta := v_meta || jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'inquiries' then
    v_kind := case v_row ->> 'kind' when 'test' then '진단 테스트' when 'consult' then '상담' when 'event' then '설명회·간담회 참석' else '예약' end;
    v_meta := jsonb_build_object('kind', v_row ->> 'kind');
    if tg_op = 'INSERT' then
      perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.create', 'inquiries', v_target, v_center,
        format('예약(%s) 관리자 입력', v_kind), v_meta, v_role, v_name);
    elsif tg_op = 'DELETE' then
      perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.delete', 'inquiries', v_target, v_center,
        format('예약(%s) 삭제', v_kind), v_meta, v_role, v_name);
    else
      if 'status' = any(v_fields) then
        v_from := v_old ->> 'status';
        v_to := v_new ->> 'status';
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.status_change', 'inquiries', v_target, v_center,
          format('예약(%s) 상태 변경: %s → %s', v_kind,
            case v_from when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else coalesce(v_from, '없음') end,
            case v_to when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else coalesce(v_to, '없음') end),
          v_meta || jsonb_build_object('from', v_from, 'to', v_to), v_role, v_name);
      end if;
      if 'admin_memo' = any(v_fields) then
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.memo_update', 'inquiries', v_target, v_center,
          format('예약(%s) 관리자 메모 수정', v_kind), v_meta, v_role, v_name);
      end if;
      -- 숨기기 · 다시 보이기(묶음 HV — supabase/inquiries-hide.sql 의 hidden_at · hidden_by 칸. 칸이 없는 DB 에서는 걸리지 않는다)
      if 'hidden_at' = any(v_fields) then
        perform public.audit_log_write(v_uid, 'inquiry',
          case when v_new ->> 'hidden_at' is null then 'inquiry.unhide' else 'inquiry.hide' end, 'inquiries', v_target, v_center,
          format('예약(%s) %s', v_kind, case when v_new ->> 'hidden_at' is null then '다시 보이기' else '숨김' end), v_meta, v_role, v_name);
      end if;
      v_rest := array(select f from unnest(v_fields) as f where f not in ('status', 'admin_memo', 'hidden_at', 'hidden_by'));
      if cardinality(v_rest) > 0 then
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.update', 'inquiries', v_target, v_center,
          format('예약(%s) 내용 수정', v_kind), v_meta || jsonb_build_object('fields', to_jsonb(v_rest)), v_role, v_name);
      end if;
    end if;
    return null;

  elsif tg_table_name = 'results' then
    v_cat := 'result';
    v_title := left(concat_ws(' ', v_row ->> 'year', v_row ->> 'category', nullif(v_row ->> 'school', ''), (v_row ->> 'count') || '명'), 120);
    if tg_op = 'INSERT' then
      v_act := 'result.create';
      v_sum := format('합격 실적 추가: %s', v_title);
    elsif tg_op = 'DELETE' then
      v_act := 'result.delete';
      v_sum := format('합격 실적 삭제: %s', v_title);
    elsif 'is_visible' = any(v_fields) then
      v_act := case when (v_new ->> 'is_visible')::boolean then 'result.publish' else 'result.hide' end;
      v_sum := format('합격 실적 %s: %s', case when (v_new ->> 'is_visible')::boolean then '공개' else '숨김' end, v_title);
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    else
      v_act := 'result.update';
      v_sum := format('합격 실적 고침: %s', v_title);
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'result_settings' then
    v_cat := 'result';
    v_act := 'result_settings.update';
    v_target := v_row ->> 'scope';
    v_center := (select c.id from public.centers c where c.id = v_row ->> 'scope');
    v_sum := format('합격 실적 보기 설정 변경(%s)', coalesce((select c.name from public.centers c where c.id = v_row ->> 'scope'), v_row ->> 'scope'));
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'centers' then
    v_cat := 'center';
    v_center := v_row ->> 'id';
    v_act := case tg_op when 'INSERT' then 'center.create' when 'DELETE' then 'center.delete' else 'center.update' end;
    v_sum := format('센터 정보 %s: %s', case tg_op when 'INSERT' then '추가' when 'DELETE' then '삭제' else '수정' end, left(coalesce(v_row ->> 'name', v_center), 60));
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'ai_limits' then
    v_cat := 'ai';
    v_act := 'ai_limits.update';
    v_center := null;
    if tg_op = 'UPDATE' and 'enabled' = any(v_fields) then
      v_sum := case when (v_new ->> 'enabled')::boolean then 'AI 사용 켬(상한 설정)' else 'AI 사용 끔(상한 설정)' end;
    else
      v_sum := 'AI 사용 상한 변경';
    end if;
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  else
    return null;
  end if;

  perform public.audit_log_write(v_uid, v_cat, v_act, tg_table_name, v_target, v_center, v_sum, v_meta, v_role, v_name);
  return null;
end
$a$;
revoke all on function public.audit_row_change() from public, anon, authenticated, service_role;

-- 합격 실적 학생별 줄(result_entries): 문장마다 한 번 — 한 줄이면 그 줄(가린 이름), 여러 줄이면 건수 한 줄(일괄 붙여넣기 · 일괄 공개)
create or replace function public.audit_result_entries() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $r$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_jwt    text;
  v_uid    uuid := auth.uid();
  v_name   text;
  v_role   text;
  v_n      int;
  v_one    jsonb;
  v_prev   jsonb;
  v_center text;
  v_batch  text;
  v_label  text;
  v_on     int;
  v_off    int;
  v_fields text[];
  v_skip   constant text[] := array['updated_at', 'reviewed_at', 'reviewed_by', 'masked_name'];
begin
  v_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '');
  if v_jwt <> 'authenticated' or v_uid is null then
    return null;
  end if;
  select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;
  if v_role is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    select count(*)::int, (array_agg(to_jsonb(n)))[1],
           case when count(distinct n.center_id) = 1 then min(n.center_id) end,
           case when count(distinct n.import_batch) = 1 then min(n.import_batch) end
      into v_n, v_one, v_center, v_batch
      from new_rows n;
  elsif tg_op = 'DELETE' then
    select count(*)::int, (array_agg(to_jsonb(o)))[1],
           case when count(distinct o.center_id) = 1 then min(o.center_id) end,
           case when count(distinct o.import_batch) = 1 then min(o.import_batch) end
      into v_n, v_one, v_center, v_batch
      from old_rows o;
  else
    select count(*)::int, (array_agg(to_jsonb(n)))[1], (array_agg(to_jsonb(o)))[1],
           case when count(distinct n.center_id) = 1 then min(n.center_id) end,
           count(*) filter (where n.is_visible and not o.is_visible)::int,
           count(*) filter (where o.is_visible and not n.is_visible)::int
      into v_n, v_one, v_prev, v_center, v_on, v_off
      from new_rows n join old_rows o on o.id = n.id
     where (to_jsonb(n) - v_skip) is distinct from (to_jsonb(o) - v_skip);
  end if;
  if coalesce(v_n, 0) = 0 then
    return null;
  end if;

  if v_n = 1 then
    v_label := left(concat_ws(' ', v_one ->> 'school_year',
      case v_one ->> 'category' when 'gifted_school' then '영재학교' when 'science_hs' then '과학고' when 'elite_hs' then '자사고·외고·국제고'
        when 'gifted_center' then '영재교육원' when 'contest' then '경시대회' else v_one ->> 'category' end,
      v_one ->> 'institution', '(' || (v_one ->> 'masked_name') || ')'), 200);
    if tg_op = 'INSERT' then
      perform public.audit_log_write(v_uid, 'result', 'result.create', 'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 추가: %s', v_label), jsonb_build_object('count', 1), v_role, v_name);
    elsif tg_op = 'DELETE' then
      perform public.audit_log_write(v_uid, 'result', 'result.delete', 'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 삭제: %s', v_label), jsonb_build_object('count', 1), v_role, v_name);
    else
      select coalesce(array_agg(k order by k), '{}') into v_fields
        from jsonb_object_keys(v_one) as k
       where not (k = any(v_skip)) and (v_one -> k) is distinct from (v_prev -> k);
      perform public.audit_log_write(v_uid, 'result',
        case when v_on = 1 then 'result.publish' when v_off = 1 then 'result.hide' else 'result.update' end,
        'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 %s: %s', case when v_on = 1 then '공개' when v_off = 1 then '숨김' else '고침' end, v_label),
        jsonb_build_object('count', 1, 'fields', to_jsonb(v_fields)), v_role, v_name);
    end if;
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform public.audit_log_write(v_uid, 'result', 'result.bulk_import', 'result_entries', v_batch, v_center,
      format('합격 실적 %s줄 붙여넣기%s', v_n, coalesce('(묶음 ' || v_batch || ')', '')),
      jsonb_build_object('count', v_n, 'import_batch', v_batch), v_role, v_name);
  elsif tg_op = 'DELETE' then
    perform public.audit_log_write(v_uid, 'result', 'result.bulk_delete', 'result_entries', v_batch, v_center,
      format('합격 실적 %s줄 삭제%s', v_n, coalesce('(묶음 ' || v_batch || ')', '')),
      jsonb_build_object('count', v_n, 'import_batch', v_batch), v_role, v_name);
  else
    perform public.audit_log_write(v_uid, 'result',
      case when v_on = v_n then 'result.bulk_publish' when v_off = v_n then 'result.bulk_hide' else 'result.bulk_update' end,
      'result_entries', null, v_center,
      format('합격 실적 %s줄 %s', v_n, case when v_on = v_n then '공개' when v_off = v_n then '숨김' else '고침' end),
      jsonb_build_object('count', v_n, 'published', v_on, 'hidden', v_off), v_role, v_name);
  end if;
  return null;
end
$r$;
revoke all on function public.audit_result_entries() from public, anon, authenticated, service_role;

-- AI 실행(ai_runs): 결과가 정해질 때 한 줄(서버 함수 ai_run_finish 가 started → passed · rejected · failed 로 바꿈)
create or replace function public.audit_ai_run() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $ai$
declare
  v_row     jsonb := to_jsonb(new);
  v_purpose text := coalesce(to_jsonb(new) ->> 'purpose', 'write');
begin
  perform public.audit_log_write(new.user_id, 'ai', 'ai.' || v_purpose, 'ai_runs', new.id::text, new.center_id,
    format('AI %s: %s',
      case v_purpose when 'write' then '문장 만들기' when 'extract' then '자료 읽기' when 'image' then '이미지 만들기' else v_purpose end,
      case new.outcome when 'passed' then '통과' when 'rejected' then '검사에 걸림' when 'failed' then '실패' else new.outcome end),
    jsonb_build_object('purpose', v_purpose, 'outcome', new.outcome, 'template', v_row ->> 'template', 'post_id', v_row -> 'post_id'),
    new.user_role, null);
  return null;
end
$ai$;
revoke all on function public.audit_ai_run() from public, anon, authenticated, service_role;

-- 트리거 붙이기(표가 없는 DB 는 그 표만 건너뜀 — 다른 묶음을 나중에 적용했으면 이 파일을 다시 실행)
do $al$
declare
  t text;
begin
  foreach t in array array['posts', 'events', 'inquiries', 'results', 'result_settings', 'centers', 'ai_limits'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_row_change on public.%I', t);
      execute format('create trigger audit_row_change after insert or update or delete on public.%I '
                     'for each row execute function public.audit_row_change()', t);
    end if;
  end loop;
  if to_regclass('public.result_entries') is not null then
    drop trigger if exists audit_result_entries_ins on public.result_entries;
    drop trigger if exists audit_result_entries_upd on public.result_entries;
    drop trigger if exists audit_result_entries_del on public.result_entries;
    create trigger audit_result_entries_ins after insert on public.result_entries
      referencing new table as new_rows for each statement execute function public.audit_result_entries();
    create trigger audit_result_entries_upd after update on public.result_entries
      referencing old table as old_rows new table as new_rows for each statement execute function public.audit_result_entries();
    create trigger audit_result_entries_del after delete on public.result_entries
      referencing old table as old_rows for each statement execute function public.audit_result_entries();
  end if;
  if to_regclass('public.ai_runs') is not null then
    drop trigger if exists audit_ai_run on public.ai_runs;
    create trigger audit_ai_run after update on public.ai_runs
      for each row when (old.outcome = 'started' and new.outcome is distinct from 'started')
      execute function public.audit_ai_run();
  end if;
end
$al$;
-- ---- 묶음 AL 본문 끝 ----
-- 다시 적용해도 안전(같은 결과)
-- ---- 묶음 AL 본문 다시 시작 ----
-- AL-1 표
create table if not exists public.audit_logs (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),   -- 트리거가 now() 로 적는다
  actor_id    uuid,                                 -- 외래 키 없음(계정을 지워도 남음). 시스템이면 null
  actor_name  text not null,                        -- 그때 관리자 이름(스냅샷)
  actor_role  text not null,                        -- owner · manager · system
  center_id   text,                                 -- 외래 키 없음(null = 통합 · 전체)
  category    text not null,                        -- post · event · inquiry · result · center · account · ai · system
  action      text not null,                        -- 예: post.publish · inquiry.status_change · account.disable
  target_type text not null,                        -- 표 이름(posts · inquiries …)
  target_id   text,                                 -- 대상 번호(글 번호 · uuid 등)
  summary     text not null,                        -- 가린 한 줄 요약(300자)
  meta        jsonb not null default '{}'::jsonb,   -- 비식별 부가 정보(바뀐 칸 이름 · 상태 전이 · 건수)
  constraint audit_logs_role_chk     check (actor_role in ('owner', 'manager', 'system')),
  constraint audit_logs_category_chk check (category in ('post', 'event', 'inquiry', 'result', 'center', 'account', 'ai', 'system')),
  constraint audit_logs_text_len     check (
    char_length(actor_name) between 1 and 60
    and char_length(action) between 1 and 60
    and char_length(target_type) between 1 and 40
    and (target_id is null or char_length(target_id) between 1 and 80)
    and (center_id is null or char_length(center_id) between 1 and 40)
    and char_length(summary) between 1 and 300
  ),
  constraint audit_logs_meta_chk     check (jsonb_typeof(meta) = 'object' and octet_length(meta::text) <= 4096)
);
create index if not exists audit_logs_created_idx          on public.audit_logs (created_at desc, id desc);
create index if not exists audit_logs_category_created_idx on public.audit_logs (category, created_at desc, id desc);
create index if not exists audit_logs_center_created_idx   on public.audit_logs (center_id, created_at desc, id desc);
create index if not exists audit_logs_actor_created_idx    on public.audit_logs (actor_id, created_at desc, id desc) where actor_id is not null;

-- AL-2 요약 글 2차 가림(휴대폰 · 주민등록번호 꼴 · 이메일 앞부분)
create or replace function public.audit_mask(p text) returns text
language sql immutable set search_path = public, pg_temp as $m$
  select regexp_replace(
           regexp_replace(
             regexp_replace(coalesce(p, ''), '\d{6}-?[1-4]\d{6}', '[가림]', 'g'),
             '01[016789][-. ]?\d{3,4}[-. ]?\d{4}', '[연락처]', 'g'),
           '([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@', '\1***@', 'g')
$m$;
revoke all on function public.audit_mask(text) from public, anon, authenticated, service_role;

-- AL-3 고치기 · 지우기 · 비우기 막기(모든 접속), 넣을 때 시각 · 가림 강제
create or replace function public.audit_logs_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $i$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';
  end if;
  new.created_at := now();
  new.summary := left(public.audit_mask(new.summary), 300);
  return new;
end
$i$;
revoke all on function public.audit_logs_immutable() from public, anon, authenticated, service_role;
drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable before insert or update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();

create or replace function public.audit_logs_no_truncate() returns trigger
language plpgsql set search_path = public, pg_temp as $n$
begin
  raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';
end
$n$;
revoke all on function public.audit_logs_no_truncate() from public, anon, authenticated, service_role;
drop trigger if exists audit_logs_no_truncate on public.audit_logs;
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.audit_logs_no_truncate();

-- AL-4 RLS · 권한: 활성 총괄 관리자만 읽는다. 쓰기 정책 없음.
alter table public.audit_logs enable row level security;
drop policy if exists "audit_logs_owner_read" on public.audit_logs;
create policy "audit_logs_owner_read" on public.audit_logs for select to authenticated
  using (public.is_owner());
revoke all on public.audit_logs from public, anon, authenticated, service_role;
revoke all on sequence public.audit_logs_id_seq from public, anon, authenticated, service_role;
grant select on public.audit_logs to authenticated, service_role;

-- AL-5 기록 함수(서버 함수 service_role 만 부른다)
create or replace function public.audit_log_write(
  p_actor_id    uuid,
  p_category    text,
  p_action      text,
  p_target_type text,
  p_target_id   text,
  p_center_id   text,
  p_summary     text,
  p_meta        jsonb default '{}'::jsonb,
  p_actor_role  text  default null,
  p_actor_name  text  default null
) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $w$
declare
  v_name  text := nullif(btrim(coalesce(p_actor_name, '')), '');
  v_role  text := p_actor_role;
  v_aname text;
  v_arole text;
  v_meta  jsonb := coalesce(p_meta, '{}'::jsonb);
  v_id    bigint;
begin
  if p_actor_id is not null and (v_name is null or v_role is null) then
    select a.name, a.role into v_aname, v_arole from public.admins a where a.id = p_actor_id;
    -- 관리자 이름이 빈 값 · 공백뿐이면 대체 이름(기록 제약 때문에 그 관리자의 저장이 되돌려지지 않게)
    v_name := coalesce(v_name, nullif(btrim(v_aname), ''));
    v_role := coalesce(v_role, v_arole);
  end if;
  if v_role is null or v_role not in ('owner', 'manager', 'system') then
    v_role := 'system';
  end if;
  v_name := left(coalesce(v_name, case when p_actor_id is null then '시스템' else '알 수 없는 계정' end), 60);
  if jsonb_typeof(v_meta) <> 'object' or octet_length(v_meta::text) > 4096 then
    v_meta := '{}'::jsonb;
  end if;
  insert into public.audit_logs (actor_id, actor_name, actor_role, center_id, category, action, target_type, target_id, summary, meta)
  values (p_actor_id, v_name, v_role, left(nullif(p_center_id, ''), 40), p_category, left(p_action, 60), left(p_target_type, 40),
          left(nullif(p_target_id, ''), 80), left(coalesce(nullif(btrim(p_summary), ''), p_action), 300), v_meta)
  returning id into v_id;
  return v_id;
end
$w$;
revoke all on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) to service_role;

-- AL-6 자동 기록: 관리자(JWT 역할 authenticated + admins 에 있는 계정)가 Data API 로 바꾼 줄
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $a$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_jwt    text;
  v_uid    uuid := auth.uid();
  v_name   text;
  v_role   text;
  v_old    jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new    jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row    jsonb;
  v_fields text[] := '{}';
  v_rest   text[];
  v_cat    text;
  v_act    text;
  v_sum    text;
  v_meta   jsonb := '{}'::jsonb;
  v_kind   text;
  v_title  text;
  v_from   text;
  v_to     text;
  v_center text;
  v_target text;
  v_pfx    text;
begin
  v_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '');
  -- 방문자 예약 접수(anon) · 서버 함수(service_role) · SQL Editor · 예약 파기 작업은 적지 않는다(원장님 결정 2026-12-17)
  if v_jwt <> 'authenticated' or v_uid is null then
    return null;
  end if;
  select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;
  if v_role is null then
    return null;
  end if;

  v_row := coalesce(v_new, v_old);
  v_center := v_row ->> 'center_id';
  v_target := v_row ->> 'id';
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_fields
      from jsonb_object_keys(v_new) as k
     where k not in ('updated_at', 'updated_by', 'published_at', 'requested_at', 'requested_by', 'reviewed_at', 'reviewed_by',
                     'closed_at', 'closed_by', 'masked_name')
       and (v_new -> k) is distinct from (v_old -> k);
    if cardinality(v_fields) = 0 then
      return null;   -- 고친 시각만 바뀜
    end if;
  end if;

  if tg_table_name in ('posts', 'events') then
    v_pfx := case tg_table_name when 'posts' then 'post' else 'event' end;
    v_cat := v_pfx;
    v_title := left(coalesce(v_row ->> 'title', ''), 60);
    v_kind := case
      when tg_table_name = 'events' then '설명회·간담회'
      when v_row ->> 'type' = 'notice' then '공지사항'
      when v_row ->> 'type' = 'story' then '센터 이야기'
      when v_row ->> 'type' = 'admission' then '입시정보'
      else '글' end;
    if tg_table_name = 'posts' then
      v_meta := jsonb_build_object('type', v_row ->> 'type');
    end if;
    if tg_op = 'INSERT' then
      v_act := v_pfx || '.create';
      v_sum := format('%s 새로 만듦: %s', v_kind, v_title);
      v_meta := v_meta || jsonb_build_object('to', v_new ->> 'status');
    elsif tg_op = 'DELETE' then
      v_act := v_pfx || '.delete';
      v_sum := format('%s 삭제: %s', v_kind, v_title);
    else
      v_from := v_old ->> 'status';
      v_to := v_new ->> 'status';
      if v_from is distinct from v_to then
        v_act := v_pfx || case
          when v_to = 'pending' then '.request_review'
          when v_to = 'published' then '.publish'
          when v_from = 'pending' and v_to = 'draft' and nullif(v_new ->> 'return_reason', '') is not null then '.return'
          when v_from = 'pending' and v_to = 'draft' then '.cancel_request'
          when v_from = 'published' then '.unpublish'
          else '.status_change' end;
        v_sum := format('%s %s: %s', v_kind, case split_part(v_act, '.', 2)
          when 'request_review' then '확인 요청'
          when 'publish' then '공개'
          when 'return' then '돌려보냄'
          when 'cancel_request' then '확인 요청 취소'
          when 'unpublish' then '내림'
          else '상태 변경' end, v_title);
        v_meta := v_meta || jsonb_build_object('from', v_from, 'to', v_to);
      elsif tg_table_name = 'events' and (v_new -> 'is_closed') is distinct from (v_old -> 'is_closed') then
        -- 정원이 차서 닫힘(묶음 SX supabase/seats-export.sql 의 closed_reason — 칸이 없는 DB 에서는 걸리지 않는다)
        v_act := case when (v_new ->> 'is_closed')::boolean and v_new ->> 'closed_reason' = 'full' then 'event.autoclose'
                      when (v_new ->> 'is_closed')::boolean then 'event.close' else 'event.reopen' end;
        v_sum := format('%s %s: %s', v_kind, case v_act when 'event.autoclose' then '정원이 차서 자동 마감' when 'event.close' then '신청 마감' else '신청 다시 받기' end, v_title);
      else
        v_act := v_pfx || '.update';
        v_sum := format('%s 고침: %s', v_kind, v_title);
      end if;
      v_meta := v_meta || jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'inquiries' then
    v_kind := case v_row ->> 'kind' when 'test' then '진단 테스트' when 'consult' then '상담' when 'event' then '설명회·간담회 참석' else '예약' end;
    v_meta := jsonb_build_object('kind', v_row ->> 'kind');
    if tg_op = 'INSERT' then
      perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.create', 'inquiries', v_target, v_center,
        format('예약(%s) 관리자 입력', v_kind), v_meta, v_role, v_name);
    elsif tg_op = 'DELETE' then
      perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.delete', 'inquiries', v_target, v_center,
        format('예약(%s) 삭제', v_kind), v_meta, v_role, v_name);
    else
      if 'status' = any(v_fields) then
        v_from := v_old ->> 'status';
        v_to := v_new ->> 'status';
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.status_change', 'inquiries', v_target, v_center,
          format('예약(%s) 상태 변경: %s → %s', v_kind,
            case v_from when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else coalesce(v_from, '없음') end,
            case v_to when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else coalesce(v_to, '없음') end),
          v_meta || jsonb_build_object('from', v_from, 'to', v_to), v_role, v_name);
      end if;
      if 'admin_memo' = any(v_fields) then
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.memo_update', 'inquiries', v_target, v_center,
          format('예약(%s) 관리자 메모 수정', v_kind), v_meta, v_role, v_name);
      end if;
      -- 숨기기 · 다시 보이기(묶음 HV — supabase/inquiries-hide.sql 의 hidden_at · hidden_by 칸. 칸이 없는 DB 에서는 걸리지 않는다)
      if 'hidden_at' = any(v_fields) then
        perform public.audit_log_write(v_uid, 'inquiry',
          case when v_new ->> 'hidden_at' is null then 'inquiry.unhide' else 'inquiry.hide' end, 'inquiries', v_target, v_center,
          format('예약(%s) %s', v_kind, case when v_new ->> 'hidden_at' is null then '다시 보이기' else '숨김' end), v_meta, v_role, v_name);
      end if;
      v_rest := array(select f from unnest(v_fields) as f where f not in ('status', 'admin_memo', 'hidden_at', 'hidden_by'));
      if cardinality(v_rest) > 0 then
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.update', 'inquiries', v_target, v_center,
          format('예약(%s) 내용 수정', v_kind), v_meta || jsonb_build_object('fields', to_jsonb(v_rest)), v_role, v_name);
      end if;
    end if;
    return null;

  elsif tg_table_name = 'results' then
    v_cat := 'result';
    v_title := left(concat_ws(' ', v_row ->> 'year', v_row ->> 'category', nullif(v_row ->> 'school', ''), (v_row ->> 'count') || '명'), 120);
    if tg_op = 'INSERT' then
      v_act := 'result.create';
      v_sum := format('합격 실적 추가: %s', v_title);
    elsif tg_op = 'DELETE' then
      v_act := 'result.delete';
      v_sum := format('합격 실적 삭제: %s', v_title);
    elsif 'is_visible' = any(v_fields) then
      v_act := case when (v_new ->> 'is_visible')::boolean then 'result.publish' else 'result.hide' end;
      v_sum := format('합격 실적 %s: %s', case when (v_new ->> 'is_visible')::boolean then '공개' else '숨김' end, v_title);
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    else
      v_act := 'result.update';
      v_sum := format('합격 실적 고침: %s', v_title);
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'result_settings' then
    v_cat := 'result';
    v_act := 'result_settings.update';
    v_target := v_row ->> 'scope';
    v_center := (select c.id from public.centers c where c.id = v_row ->> 'scope');
    v_sum := format('합격 실적 보기 설정 변경(%s)', coalesce((select c.name from public.centers c where c.id = v_row ->> 'scope'), v_row ->> 'scope'));
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'centers' then
    v_cat := 'center';
    v_center := v_row ->> 'id';
    v_act := case tg_op when 'INSERT' then 'center.create' when 'DELETE' then 'center.delete' else 'center.update' end;
    v_sum := format('센터 정보 %s: %s', case tg_op when 'INSERT' then '추가' when 'DELETE' then '삭제' else '수정' end, left(coalesce(v_row ->> 'name', v_center), 60));
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'ai_limits' then
    v_cat := 'ai';
    v_act := 'ai_limits.update';
    v_center := null;
    if tg_op = 'UPDATE' and 'enabled' = any(v_fields) then
      v_sum := case when (v_new ->> 'enabled')::boolean then 'AI 사용 켬(상한 설정)' else 'AI 사용 끔(상한 설정)' end;
    else
      v_sum := 'AI 사용 상한 변경';
    end if;
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  else
    return null;
  end if;

  perform public.audit_log_write(v_uid, v_cat, v_act, tg_table_name, v_target, v_center, v_sum, v_meta, v_role, v_name);
  return null;
end
$a$;
revoke all on function public.audit_row_change() from public, anon, authenticated, service_role;

-- 합격 실적 학생별 줄(result_entries): 문장마다 한 번 — 한 줄이면 그 줄(가린 이름), 여러 줄이면 건수 한 줄(일괄 붙여넣기 · 일괄 공개)
create or replace function public.audit_result_entries() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $r$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_jwt    text;
  v_uid    uuid := auth.uid();
  v_name   text;
  v_role   text;
  v_n      int;
  v_one    jsonb;
  v_prev   jsonb;
  v_center text;
  v_batch  text;
  v_label  text;
  v_on     int;
  v_off    int;
  v_fields text[];
  v_skip   constant text[] := array['updated_at', 'reviewed_at', 'reviewed_by', 'masked_name'];
begin
  v_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '');
  if v_jwt <> 'authenticated' or v_uid is null then
    return null;
  end if;
  select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;
  if v_role is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    select count(*)::int, (array_agg(to_jsonb(n)))[1],
           case when count(distinct n.center_id) = 1 then min(n.center_id) end,
           case when count(distinct n.import_batch) = 1 then min(n.import_batch) end
      into v_n, v_one, v_center, v_batch
      from new_rows n;
  elsif tg_op = 'DELETE' then
    select count(*)::int, (array_agg(to_jsonb(o)))[1],
           case when count(distinct o.center_id) = 1 then min(o.center_id) end,
           case when count(distinct o.import_batch) = 1 then min(o.import_batch) end
      into v_n, v_one, v_center, v_batch
      from old_rows o;
  else
    select count(*)::int, (array_agg(to_jsonb(n)))[1], (array_agg(to_jsonb(o)))[1],
           case when count(distinct n.center_id) = 1 then min(n.center_id) end,
           count(*) filter (where n.is_visible and not o.is_visible)::int,
           count(*) filter (where o.is_visible and not n.is_visible)::int
      into v_n, v_one, v_prev, v_center, v_on, v_off
      from new_rows n join old_rows o on o.id = n.id
     where (to_jsonb(n) - v_skip) is distinct from (to_jsonb(o) - v_skip);
  end if;
  if coalesce(v_n, 0) = 0 then
    return null;
  end if;

  if v_n = 1 then
    v_label := left(concat_ws(' ', v_one ->> 'school_year',
      case v_one ->> 'category' when 'gifted_school' then '영재학교' when 'science_hs' then '과학고' when 'elite_hs' then '자사고·외고·국제고'
        when 'gifted_center' then '영재교육원' when 'contest' then '경시대회' else v_one ->> 'category' end,
      v_one ->> 'institution', '(' || (v_one ->> 'masked_name') || ')'), 200);
    if tg_op = 'INSERT' then
      perform public.audit_log_write(v_uid, 'result', 'result.create', 'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 추가: %s', v_label), jsonb_build_object('count', 1), v_role, v_name);
    elsif tg_op = 'DELETE' then
      perform public.audit_log_write(v_uid, 'result', 'result.delete', 'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 삭제: %s', v_label), jsonb_build_object('count', 1), v_role, v_name);
    else
      select coalesce(array_agg(k order by k), '{}') into v_fields
        from jsonb_object_keys(v_one) as k
       where not (k = any(v_skip)) and (v_one -> k) is distinct from (v_prev -> k);
      perform public.audit_log_write(v_uid, 'result',
        case when v_on = 1 then 'result.publish' when v_off = 1 then 'result.hide' else 'result.update' end,
        'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 %s: %s', case when v_on = 1 then '공개' when v_off = 1 then '숨김' else '고침' end, v_label),
        jsonb_build_object('count', 1, 'fields', to_jsonb(v_fields)), v_role, v_name);
    end if;
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform public.audit_log_write(v_uid, 'result', 'result.bulk_import', 'result_entries', v_batch, v_center,
      format('합격 실적 %s줄 붙여넣기%s', v_n, coalesce('(묶음 ' || v_batch || ')', '')),
      jsonb_build_object('count', v_n, 'import_batch', v_batch), v_role, v_name);
  elsif tg_op = 'DELETE' then
    perform public.audit_log_write(v_uid, 'result', 'result.bulk_delete', 'result_entries', v_batch, v_center,
      format('합격 실적 %s줄 삭제%s', v_n, coalesce('(묶음 ' || v_batch || ')', '')),
      jsonb_build_object('count', v_n, 'import_batch', v_batch), v_role, v_name);
  else
    perform public.audit_log_write(v_uid, 'result',
      case when v_on = v_n then 'result.bulk_publish' when v_off = v_n then 'result.bulk_hide' else 'result.bulk_update' end,
      'result_entries', null, v_center,
      format('합격 실적 %s줄 %s', v_n, case when v_on = v_n then '공개' when v_off = v_n then '숨김' else '고침' end),
      jsonb_build_object('count', v_n, 'published', v_on, 'hidden', v_off), v_role, v_name);
  end if;
  return null;
end
$r$;
revoke all on function public.audit_result_entries() from public, anon, authenticated, service_role;

-- AI 실행(ai_runs): 결과가 정해질 때 한 줄(서버 함수 ai_run_finish 가 started → passed · rejected · failed 로 바꿈)
create or replace function public.audit_ai_run() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $ai$
declare
  v_row     jsonb := to_jsonb(new);
  v_purpose text := coalesce(to_jsonb(new) ->> 'purpose', 'write');
begin
  perform public.audit_log_write(new.user_id, 'ai', 'ai.' || v_purpose, 'ai_runs', new.id::text, new.center_id,
    format('AI %s: %s',
      case v_purpose when 'write' then '문장 만들기' when 'extract' then '자료 읽기' when 'image' then '이미지 만들기' else v_purpose end,
      case new.outcome when 'passed' then '통과' when 'rejected' then '검사에 걸림' when 'failed' then '실패' else new.outcome end),
    jsonb_build_object('purpose', v_purpose, 'outcome', new.outcome, 'template', v_row ->> 'template', 'post_id', v_row -> 'post_id'),
    new.user_role, null);
  return null;
end
$ai$;
revoke all on function public.audit_ai_run() from public, anon, authenticated, service_role;

-- 트리거 붙이기(표가 없는 DB 는 그 표만 건너뜀 — 다른 묶음을 나중에 적용했으면 이 파일을 다시 실행)
do $al$
declare
  t text;
begin
  foreach t in array array['posts', 'events', 'inquiries', 'results', 'result_settings', 'centers', 'ai_limits'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_row_change on public.%I', t);
      execute format('create trigger audit_row_change after insert or update or delete on public.%I '
                     'for each row execute function public.audit_row_change()', t);
    end if;
  end loop;
  if to_regclass('public.result_entries') is not null then
    drop trigger if exists audit_result_entries_ins on public.result_entries;
    drop trigger if exists audit_result_entries_upd on public.result_entries;
    drop trigger if exists audit_result_entries_del on public.result_entries;
    create trigger audit_result_entries_ins after insert on public.result_entries
      referencing new table as new_rows for each statement execute function public.audit_result_entries();
    create trigger audit_result_entries_upd after update on public.result_entries
      referencing old table as old_rows new table as new_rows for each statement execute function public.audit_result_entries();
    create trigger audit_result_entries_del after delete on public.result_entries
      referencing old table as old_rows for each statement execute function public.audit_result_entries();
  end if;
  if to_regclass('public.ai_runs') is not null then
    drop trigger if exists audit_ai_run on public.ai_runs;
    create trigger audit_ai_run after update on public.ai_runs
      for each row when (old.outcome = 'started' and new.outcome is distinct from 'started')
      execute function public.audit_ai_run();
  end if;
end
$al$;
-- ---- 묶음 AL 본문 다시 끝 ----

-- ===== 가짜 계정 =====
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-000000ad0001', 'al-owner@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ad0002', 'al-songdo@example.invalid',  'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ad0003', 'al-owner2@example.invalid',  'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ad0004', 'al-cheongna@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ad0005', 'al-noname@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ad0006', 'al-blank@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-000000ad0007', 'al-longname@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-000000ad0001', '[가짜] 시험 원장',   'owner',   null),
  ('00000000-0000-4000-8000-000000ad0002', '[가짜] 송도 실장',   'manager', 'songdo'),
  ('00000000-0000-4000-8000-000000ad0003', '[가짜] 총괄 2',      'owner',   null),
  ('00000000-0000-4000-8000-000000ad0004', '[가짜] 청라 실장',   'manager', 'cheongna'),
  -- 이름이 빈 값 · 공백뿐 · 60자 넘는 관리자(admins.name 은 not null 만 — 길이 검사 없음)
  ('00000000-0000-4000-8000-000000ad0005', '',                   'owner',   null),
  ('00000000-0000-4000-8000-000000ad0006', '   ',                'owner',   null),
  ('00000000-0000-4000-8000-000000ad0007', '[가짜]' || repeat('긴', 70), 'owner', null);
-- 시험 전 기록 수(이미 쌓인 DB 에서도 늘어난 만큼만 본다)
create table public._al_base as select coalesce(max(id), 0) as max_id from public.audit_logs;
grant select on public._al_base to anon, authenticated, service_role;
create view public._al_new as select l.* from public.audit_logs l where l.id > (select max_id from public._al_base);
grant select on public._al_new to authenticated, service_role;

-- ===== 1xx 표 · 권한 · 트리거 =====
select public._al_check(101, 'T1 RLS 켬 · 정책 1개(SELECT is_owner)',
  (select relrowsecurity from pg_class where oid = 'public.audit_logs'::regclass)
  and (select count(*) = 1 from pg_policies where schemaname = 'public' and tablename = 'audit_logs')
  and (select cmd = 'SELECT' and qual like '%is_owner()%' from pg_policies where tablename = 'audit_logs' and policyname = 'audit_logs_owner_read'));
select public._al_check(102, 'T2 anon 권한 없음 · authenticated 는 읽기만',
  not has_table_privilege('anon', 'public.audit_logs', 'select')
  and not has_table_privilege('anon', 'public.audit_logs', 'insert')
  and has_table_privilege('authenticated', 'public.audit_logs', 'select')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'insert')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'update')
  and not has_table_privilege('authenticated', 'public.audit_logs', 'delete')
  and not has_table_privilege('service_role', 'public.audit_logs', 'insert')
  and not has_table_privilege('service_role', 'public.audit_logs', 'delete')
  and not has_sequence_privilege('authenticated', 'public.audit_logs_id_seq', 'usage'));
select public._al_check(103, 'T3 기록 함수는 service_role 만',
  has_function_privilege('service_role', 'public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text)', 'execute'));
select public._al_check(104, 'T4 지키기 트리거 2개 · 자동 기록 트리거(글 · 일정 · 예약 · 센터)',
  (select count(*) = 2 from pg_trigger where tgrelid = 'public.audit_logs'::regclass and not tgisinternal)
  and (select count(*) = 4 from pg_trigger where tgname = 'audit_row_change'
        and tgrelid in ('public.posts'::regclass, 'public.events'::regclass, 'public.inquiries'::regclass, 'public.centers'::regclass)));
-- 보조 · 트리거 함수: PUBLIC · anon · authenticated 실행 권한 없음(기본 PUBLIC 실행 회수 — proacl 이 비어 있으면 PUBLIC 실행 허용이므로 비어 있지 않아야 함)
select public._al_check(105, 'T5 보조 · 트리거 함수 실행 권한 회수(PUBLIC · anon · authenticated)',
  (select count(*) = 6 from pg_proc p
     where p.oid in (to_regprocedure('public.audit_mask(text)'), to_regprocedure('public.audit_logs_immutable()'),
                     to_regprocedure('public.audit_logs_no_truncate()'), to_regprocedure('public.audit_row_change()'),
                     to_regprocedure('public.audit_result_entries()'), to_regprocedure('public.audit_ai_run()'))
       and p.proacl is not null
       and not exists (select 1 from aclexplode(p.proacl) x where x.grantee = 0 and x.privilege_type = 'EXECUTE')
       and not has_function_privilege('anon', p.oid, 'execute')
       and not has_function_privilege('authenticated', p.oid, 'execute')));
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._al_try(106, 'T6 방문자가 가림 함수 부르기(rpc/audit_mask)', 'fail:42501', $q$select public.audit_mask('x')$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0001","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(107, 'T7 관리자가 가림 함수 부르기', 'fail:42501', $q$select public.audit_mask('x')$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 2xx 글 · 일정 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0001","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(201, 'P1 원장님 통합 공지 새로 만듦', 'ok:1',
  $q$insert into public.posts (type, center_id, title, body, status) values ('notice', null, '[가짜] 활동 로그 시험 공지', '본문', 'draft')$q$);
reset role;
select public._al_check(202, 'P2 post.create 1줄 · 이름 스냅샷 · 역할 owner · 대상 posts',
  (select count(*) = 1 from public._al_new where action = 'post.create'
     and actor_name = '[가짜] 시험 원장' and actor_role = 'owner' and category = 'post' and target_type = 'posts'
     and center_id is null and summary = '공지사항 새로 만듦: [가짜] 활동 로그 시험 공지' and meta ->> 'type' = 'notice'));
set local role authenticated;
select public._al_try(203, 'P3 원장님 공개', 'ok:1',
  $q$update public.posts set status = 'published' where title = '[가짜] 활동 로그 시험 공지'$q$);
select public._al_try(204, 'P4 원장님 제목 고침', 'ok:1',
  $q$update public.posts set title = '[가짜] 활동 로그 시험 공지 2' where title = '[가짜] 활동 로그 시험 공지'$q$);
select public._al_try(205, 'P5 같은 값으로 고침(고친 시각만 바뀜)', 'ok:1',
  $q$update public.posts set title = title where title = '[가짜] 활동 로그 시험 공지 2'$q$);
reset role;
select public._al_check(206, 'P6 post.publish(draft→published) · post.update(fields=title) · 같은 값 고침은 기록 없음',
  (select count(*) = 1 from public._al_new where action = 'post.publish' and meta ->> 'from' = 'draft' and meta ->> 'to' = 'published')
  and (select count(*) = 1 from public._al_new where action = 'post.update' and meta -> 'fields' = '["title"]'::jsonb)
  and (select count(*) = 3 from public._al_new where category = 'post'));

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0002","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(211, 'P11 송도 운영실 센터 이야기 확인 요청으로 넣기', 'ok:1',
  $q$insert into public.posts (type, center_id, category, title, body, status) values ('story', 'songdo', '수업 이야기', '[가짜] 운영실 이야기', '본문', 'pending')$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0001","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(212, 'P12 원장님 돌려보내기(사유)', 'ok:1',
  $q$update public.posts set status = 'draft', return_reason = '[가짜] 사진을 바꿔 주세요' where title = '[가짜] 운영실 이야기'$q$);
select public._al_try(213, 'P13 원장님 공지 삭제', 'ok:1',
  $q$delete from public.posts where title = '[가짜] 활동 로그 시험 공지 2'$q$);
reset role;
select public._al_check(214, 'P14 운영실 넣기 기록(manager · songdo) · 돌려보냄(post.return) · 삭제(post.delete)',
  (select count(*) = 1 from public._al_new where action = 'post.create' and actor_role = 'manager' and actor_name = '[가짜] 송도 실장'
     and center_id = 'songdo' and meta ->> 'to' = 'pending')
  and (select count(*) = 1 from public._al_new where action = 'post.return' and summary = '센터 이야기 돌려보냄: [가짜] 운영실 이야기'
     and summary not like '%사진을 바꿔%')
  and (select count(*) = 1 from public._al_new where action = 'post.delete' and summary = '공지사항 삭제: [가짜] 활동 로그 시험 공지 2'));

set local role authenticated;
select public._al_try(221, 'E1 원장님 일정 새로 만듦', 'ok:1',
  $q$insert into public.events (center_id, title, event_at, status, is_visible) values ('songdo', '[가짜] 활동 로그 설명회', now() + interval '10 days', 'draft', false)$q$);
reset role;
select public._al_check(222, 'E2 event.create · 대상 events · 센터 songdo',
  (select count(*) = 1 from public._al_new where action = 'event.create' and target_type = 'events' and center_id = 'songdo'
     and summary = '설명회·간담회 새로 만듦: [가짜] 활동 로그 설명회'));

-- ===== 3xx 예약함 =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._al_try(301, 'I1 방문자 예약 접수', 'ok:1',
  $q$insert into public.inquiries (id, center_id, kind, subject, student_name, parent_phone, privacy_agreed)
     values ('00000000-0000-4000-8000-00000000a301', 'songdo', 'test', 'math', '[가짜]홍길동', '01012345678', true)$q$);
reset role;
select public._al_check(302, 'I2 방문자 예약 접수는 적지 않음(원장님 결정)',
  (select count(*) = 0 from public._al_new where category = 'inquiry'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0002","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(303, 'I3 송도 운영실 상태 변경', 'ok:1',
  $q$update public.inquiries set status = 'contacted' where id = '00000000-0000-4000-8000-00000000a301'$q$);
select public._al_try(304, 'I4 송도 운영실 메모(연락처 · 이름 포함)', 'ok:1',
  $q$update public.inquiries set admin_memo = '[가짜] 010-9999-8888 홍길동 어머니 통화' where id = '00000000-0000-4000-8000-00000000a301'$q$);
reset role;
select public._al_check(305, 'I5 inquiry.status_change 요약 · 센터 · 상태 전이',
  (select count(*) = 1 from public._al_new where action = 'inquiry.status_change'
     and summary = '예약(진단 테스트) 상태 변경: 새 예약 → 연락함' and center_id = 'songdo'
     and target_id = '00000000-0000-4000-8000-00000000a301' and meta = '{"kind": "test", "from": "new", "to": "contacted"}'::jsonb));
select public._al_check(306, 'I6 inquiry.memo_update — 메모 원문 없음',
  (select count(*) = 1 from public._al_new where action = 'inquiry.memo_update' and summary = '예약(진단 테스트) 관리자 메모 수정'));
select public._al_check(307, 'I7 예약 기록 어디에도 이름 · 연락처 · 메모 원문 없음',
  (select count(*) = 0 from public._al_new where category = 'inquiry'
     and (summary || meta::text) ~ '(홍길동|5678|8888|9999|통화)'));
select set_config('request.jwt.claims', '', true);
select public._al_try(308, 'I8 SQL Editor(JWT 없음)의 고치기', 'ok:1',
  $q$update public.inquiries set status = 'done' where id = '00000000-0000-4000-8000-00000000a301'$q$);
select public._al_check(309, 'I9 SQL Editor · 예약 파기 작업은 적지 않음',
  (select count(*) = 2 from public._al_new where category = 'inquiry'));

-- ===== 4xx 센터 · 설정 · 상한 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0002","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(401, 'C1 송도 운영실 센터 정보 고침', 'ok:1',
  $q$update public.centers set hours = coalesce(hours, '') || ' [가짜]' where id = 'songdo'$q$);
reset role;
select public._al_check(402, 'C2 center.update · 바뀐 칸 이름만',
  (select count(*) = 1 from public._al_new where action = 'center.update' and center_id = 'songdo' and target_id = 'songdo'
     and meta -> 'fields' = '["hours"]'::jsonb and summary like '센터 정보 수정: %'));
do $d$
begin
  if to_regclass('public.ai_limits') is not null then
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0001","role":"authenticated"}', true);
    execute 'set local role authenticated';
    perform public._al_try(441, 'L1 원장님 AI 상한 고침', 'ok:1', $q$update public.ai_limits set per_post_tries = per_post_tries + 1 where id = 1$q$);
    execute 'reset role';
    perform public._al_check(442, 'L2 ai_limits.update(category ai)',
      (select count(*) = 1 from public._al_new where action = 'ai_limits.update' and category = 'ai' and meta -> 'fields' = '["per_post_tries"]'::jsonb));
  end if;
end $d$;

-- ===== 5xx 고치기 · 지우기 · 비우기 막기 · 기록 함수 =====
select set_config('request.jwt.claims', '', true);
select public._al_try(501, 'X1 표 소유자(postgres) 고치기', 'fail:42501', $q$update public.audit_logs set summary = 'x'$q$);
select public._al_try(502, 'X2 표 소유자 지우기', 'fail:42501', $q$delete from public.audit_logs$q$);
select public._al_try(503, 'X3 표 소유자 비우기', 'fail:42501', $q$truncate public.audit_logs$q$);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0001","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(504, 'X4 원장님이 표에 직접 넣기', 'fail:42501',
  $q$insert into public.audit_logs (actor_name, actor_role, category, action, target_type, summary) values ('위조', 'owner', 'system', 'x', 'x', 'x')$q$);
select public._al_try(505, 'X5 원장님이 기록 함수 부르기', 'fail:42501',
  $q$select public.audit_log_write(null, 'system', 'x', 'x', null, null, '위조')$q$);
select public._al_try(506, 'X6 원장님 고치기(권한 없음)', 'fail:42501', $q$update public.audit_logs set summary = 'x'$q$);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._al_try(507, 'X7 방문자 기록 함수 부르기', 'fail:42501',
  $q$select public.audit_log_write(null, 'system', 'x', 'x', null, null, '위조')$q$);
reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select public._al_try(508, 'X8 서버 함수가 표에 직접 넣기', 'fail:42501',
  $q$insert into public.audit_logs (actor_name, actor_role, category, action, target_type, summary) values ('위조', 'system', 'system', 'x', 'x', 'x')$q$);
select public._al_try(509, 'X9 서버 함수가 지우기', 'fail:42501', $q$delete from public.audit_logs$q$);
select public._al_try(510, 'X10 서버 함수 기록 함수(연락처 · 이메일 · 주민번호 꼴 포함)', 'ok:1',
  $q$select public.audit_log_write(null, 'system', 'whub.ingest', 'whub_ingest_logs', '77', 'songdo',
       '[가짜] 010-1234-5678 hong@example.com 900101-1234567 확인', '{"status":"succeeded"}'::jsonb)$q$);
select public._al_try(511, 'X11 서버 함수 기록 함수(관리자 id — 이름 · 역할은 admins 에서)', 'ok:1',
  $q$select public.audit_log_write('00000000-0000-4000-8000-000000ad0002', 'account', 'account.update', 'admins',
       '00000000-0000-4000-8000-000000ad0002', 'songdo', '관리자 정보 변경')$q$);
reset role;
select public._al_check(512, 'X12 2차 가림: [연락처] · ho***@ · [가림], 원문 없음 · 시스템 이름',
  (select count(*) = 1 from public._al_new where action = 'whub.ingest' and actor_role = 'system' and actor_name = '시스템' and actor_id is null
     and summary = '[가짜] [연락처] ho***@example.com [가림] 확인'));
select public._al_check(513, 'X13 관리자 id 로 부르면 그때 이름 · 역할 스냅샷',
  (select count(*) = 1 from public._al_new where action = 'account.update' and actor_name = '[가짜] 송도 실장' and actor_role = 'manager'));
select public._al_check(514, 'X14 지키기 뒤 기록 줄 수 그대로(고치기 · 지우기 · 비우기 0줄)',
  (select count(*) >= 12 from public._al_new) and (select count(*) = 0 from public._al_new where summary = 'x'));

-- ===== 55x 이름이 빈 값 · 공백뿐 · 60자 넘는 관리자도 저장 · 기록됨(행 트리거) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0005","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(551, 'N1 이름 빈 관리자 글 저장', 'ok:1',
  $q$insert into public.posts (type, center_id, title, body, status) values ('notice', null, '[가짜] 이름 빈 관리자 글', '본문', 'draft')$q$);
select public._al_try(552, 'N2 이름 빈 관리자 글 고침', 'ok:1',
  $q$update public.posts set title = '[가짜] 이름 빈 관리자 글 2' where title = '[가짜] 이름 빈 관리자 글'$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0006","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(553, 'N3 이름 공백뿐인 관리자 글 저장', 'ok:1',
  $q$insert into public.posts (type, center_id, title, body, status) values ('notice', null, '[가짜] 이름 공백 관리자 글', '본문', 'draft')$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0007","role":"authenticated"}', true);
set local role authenticated;
select public._al_try(554, 'N4 이름 60자 넘는 관리자 글 저장', 'ok:1',
  $q$insert into public.posts (type, center_id, title, body, status) values ('notice', null, '[가짜] 이름 긴 관리자 글', '본문', 'draft')$q$);
reset role;
select set_config('request.jwt.claims', '', true);
select public._al_check(555, 'N5 빈 · 공백 이름 → 대체 이름(알 수 없는 계정) · 역할 owner · 3줄',
  (select count(*) = 3 from public._al_new
     where actor_id in ('00000000-0000-4000-8000-000000ad0005', '00000000-0000-4000-8000-000000ad0006')
       and actor_name = '알 수 없는 계정' and actor_role = 'owner' and action in ('post.create', 'post.update')));
select public._al_check(556, 'N6 60자 넘는 이름 → 앞 60자로 자름',
  (select count(*) = 1 from public._al_new where actor_id = '00000000-0000-4000-8000-000000ad0007' and action = 'post.create'
     and actor_name = left('[가짜]' || repeat('긴', 70), 60) and char_length(actor_name) = 60));
select public._al_check(557, 'N7 글 3개 저장됨(기록 제약으로 되돌려지지 않음)',
  (select count(*) = 3 from public.posts where title in ('[가짜] 이름 빈 관리자 글 2', '[가짜] 이름 공백 관리자 글', '[가짜] 이름 긴 관리자 글')));
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select public._al_try(558, 'N8 서버 함수 기록: 이름 빈 관리자 id · 이름 공백으로 넘김', 'ok:1',
  $q$select public.audit_log_write('00000000-0000-4000-8000-000000ad0005', 'account', 'account.update', 'admins',
       '00000000-0000-4000-8000-000000ad0005', null, '[가짜] 이름 빈 관리자 재개', '{}'::jsonb, null, '   ')$q$);
reset role;
select set_config('request.jwt.claims', '', true);
select public._al_check(559, 'N9 서버 함수 기록도 대체 이름',
  (select count(*) = 1 from public._al_new where action = 'account.update' and actor_id = '00000000-0000-4000-8000-000000ad0005' and actor_name = '알 수 없는 계정' and actor_role = 'owner'));

-- ===== 6xx 합격 실적 학생별 줄(일괄 붙여넣기 한 줄) =====
do $d$
begin
  if to_regclass('public.result_entries') is null then
    return;
  end if;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0001","role":"authenticated"}', true);
  execute 'set local role authenticated';
  perform public._al_try(601, 'R1 원장님 3줄 한 번에 붙여넣기', 'ok:3',
    $q$insert into public.result_entries (id, center_id, center_ids, category, institution, school_year, student_name, import_batch)
       values ('00000000-0000-4000-8000-00000000b601', 'songdo', '{songdo}', 'science_hs', '[가짜]과학고', 2026, '가짜철수', 'al-b1'),
              ('00000000-0000-4000-8000-00000000b602', 'songdo', '{songdo}', 'science_hs', '[가짜]과학고', 2026, '가짜영희', 'al-b1'),
              ('00000000-0000-4000-8000-00000000b603', 'songdo', '{songdo}', 'gifted_school', '[가짜]영재고', 2026, '가짜민수', 'al-b1')$q$);
  perform public._al_try(602, 'R2 원장님 한 줄 공개', 'ok:1',
    $q$update public.result_entries set is_visible = true where id = '00000000-0000-4000-8000-00000000b601'$q$);
  perform public._al_try(603, 'R3 원장님 3줄 지우기', 'ok:3',
    $q$delete from public.result_entries where id in ('00000000-0000-4000-8000-00000000b601', '00000000-0000-4000-8000-00000000b602', '00000000-0000-4000-8000-00000000b603')$q$);
  execute 'reset role';
  perform public._al_check(604, 'R4 붙여넣기 3줄 → result.bulk_import 1줄(건수 · 묶음)',
    (select count(*) = 1 from public._al_new where action = 'result.bulk_import' and (meta ->> 'count')::int = 3
       and meta ->> 'import_batch' = 'al-b1' and center_id = 'songdo')
    and (select count(*) = 0 from public._al_new where action = 'result.create'));
  perform public._al_check(605, 'R5 한 줄 공개 → result.publish · 가린 이름만(실명 없음)',
    (select count(*) = 1 from public._al_new where action = 'result.publish' and summary = '합격 실적 공개: 2026 과학고 [가짜]과학고 (가OO수)'
       and summary not like '%가짜철수%'));
  perform public._al_check(606, 'R6 3줄 지우기 → result.bulk_delete 1줄',
    (select count(*) = 1 from public._al_new where action = 'result.bulk_delete' and (meta ->> 'count')::int = 3));
  perform public._al_check(607, 'R7 합격 실적 기록 어디에도 실명 없음',
    (select count(*) = 0 from public._al_new where category = 'result' and (summary || meta::text) ~ '가짜(철수|영희|민수)'));
end $d$;

-- ===== 65x 이름이 빈 값 · 공백뿐 · 60자 넘는 관리자 합격 실적 저장(문장 트리거) =====
do $d$
begin
  if to_regclass('public.result_entries') is null then
    return;
  end if;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0005","role":"authenticated"}', true);
  execute 'set local role authenticated';
  perform public._al_try(651, 'RN1 이름 빈 관리자 합격 실적 한 줄', 'ok:1',
    $q$insert into public.result_entries (id, center_id, center_ids, category, institution, school_year, student_name, import_batch)
       values ('00000000-0000-4000-8000-00000000b651', 'songdo', '{songdo}', 'science_hs', '[가짜]과학고', 2026, '가짜하나', null)$q$);
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0006","role":"authenticated"}', true);
  execute 'set local role authenticated';
  perform public._al_try(652, 'RN2 이름 공백뿐인 관리자 합격 실적 2줄 붙여넣기', 'ok:2',
    $q$insert into public.result_entries (id, center_id, center_ids, category, institution, school_year, student_name, import_batch)
       values ('00000000-0000-4000-8000-00000000b652', 'songdo', '{songdo}', 'science_hs', '[가짜]과학고', 2026, '가짜두나', 'al-bn'),
              ('00000000-0000-4000-8000-00000000b653', 'songdo', '{songdo}', 'science_hs', '[가짜]과학고', 2026, '가짜세나', 'al-bn')$q$);
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0007","role":"authenticated"}', true);
  execute 'set local role authenticated';
  perform public._al_try(653, 'RN3 이름 60자 넘는 관리자 합격 실적 3줄 지우기', 'ok:3',
    $q$delete from public.result_entries where id in ('00000000-0000-4000-8000-00000000b651', '00000000-0000-4000-8000-00000000b652', '00000000-0000-4000-8000-00000000b653')$q$);
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform public._al_check(654, 'RN4 문장 트리거 기록: 빈 · 공백 → 대체 이름, 긴 이름 → 앞 60자',
    (select count(*) = 1 from public._al_new where action = 'result.create' and actor_id = '00000000-0000-4000-8000-000000ad0005' and actor_name = '알 수 없는 계정')
    and (select count(*) = 1 from public._al_new where action = 'result.bulk_import' and actor_id = '00000000-0000-4000-8000-000000ad0006' and actor_name = '알 수 없는 계정')
    and (select count(*) = 1 from public._al_new where action = 'result.bulk_delete' and actor_id = '00000000-0000-4000-8000-000000ad0007'
           and actor_name = left('[가짜]' || repeat('긴', 70), 60)));
end $d$;

-- ===== 7xx AI 실행(서버 함수 ai_run_finish → 한 줄) =====
do $d$
declare v_run bigint;
begin
  if to_regclass('public.ai_runs') is null or to_regprocedure('public.ai_run_finish(bigint, text, jsonb, jsonb, text, int, int, int, int, int)') is null then
    return;
  end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.ai_runs (user_id, user_role, center_id, template, model, prompt_version, mode)
    values ('00000000-0000-4000-8000-000000ad0002', 'manager', 'songdo', 'class_open', '[가짜]모델', 'v0', 'fake')
    returning id into v_run;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
  perform public._al_try(701, 'A1 서버 함수 AI 기록 마침(passed)', 'ok:1',
    format('select public.ai_run_finish(%s, %L)', v_run, 'passed'));
  execute 'reset role';
  perform public._al_check(702, 'A2 ai.write 1줄 · 부른 사람 이름 · 역할 · 센터',
    (select count(*) = 1 from public._al_new where action = 'ai.write' and category = 'ai' and target_id = v_run::text
       and actor_name = '[가짜] 송도 실장' and actor_role = 'manager' and center_id = 'songdo' and summary = 'AI 문장 만들기: 통과'));
end $d$;

-- ===== 8xx 읽기 권한 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0001","role":"authenticated"}', true);
set local role authenticated;
select public._al_check(801, 'V1 활성 총괄 관리자는 읽는다', (select count(*) > 0 from public.audit_logs));
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0002","role":"authenticated"}', true);
set local role authenticated;
select public._al_check(802, 'V2 센터 관리자는 0줄(자기 센터 기록도)', (select count(*) = 0 from public.audit_logs));
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._al_try(803, 'V3 방문자 읽기 거절', 'fail:42501', $q$select count(*) from public.audit_logs$q$);
reset role;
select set_config('request.jwt.claims', '', true);
update public.admins set is_active = false where id = '00000000-0000-4000-8000-000000ad0003';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000ad0003","role":"authenticated"}', true);
set local role authenticated;
select public._al_check(804, 'V4 비활성 총괄 관리자는 0줄(0초 차단)', (select count(*) = 0 from public.audit_logs));
reset role;
select set_config('request.jwt.claims', '', true);
select public._al_check(805, 'V5 관리자 계정 표(admins) 고치기는 트리거 기록 없음(서버 함수가 적음 — 이중 기록 막기)',
  (select count(*) = 0 from public._al_new where target_type = 'admins' and action <> 'account.update'));

-- ===== 9xx 되돌림 · 다시 적용 =====
drop view public._al_new;
drop table public._al_base;
-- ---- 되돌림 AL 본문 시작 ----
do $ral$
declare
  t text;
begin
  foreach t in array array['posts', 'events', 'inquiries', 'results', 'result_settings', 'centers', 'ai_limits'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_row_change on public.%I', t);
    end if;
  end loop;
  if to_regclass('public.result_entries') is not null then
    drop trigger if exists audit_result_entries_ins on public.result_entries;
    drop trigger if exists audit_result_entries_upd on public.result_entries;
    drop trigger if exists audit_result_entries_del on public.result_entries;
  end if;
  if to_regclass('public.ai_runs') is not null then
    drop trigger if exists audit_ai_run on public.ai_runs;
  end if;
end
$ral$;
drop function if exists public.audit_ai_run();
drop function if exists public.audit_result_entries();
drop function if exists public.audit_row_change();
drop function if exists public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text);
drop table if exists public.audit_logs;
drop function if exists public.audit_logs_no_truncate();
drop function if exists public.audit_logs_immutable();
drop function if exists public.audit_mask(text);
-- ---- 되돌림 AL 본문 끝 ----
select public._al_check(901, 'R1 되돌림 뒤 표 · 함수 · 트리거 없음',
  to_regclass('public.audit_logs') is null
  and (select count(*) = 0 from pg_proc where proname in ('audit_log_write', 'audit_row_change', 'audit_result_entries', 'audit_ai_run',
                                                          'audit_logs_immutable', 'audit_logs_no_truncate', 'audit_mask'))
  and (select count(*) = 0 from pg_trigger where tgname like 'audit\_%'));
-- ---- 묶음 AL 본문 마지막 시작 ----
-- AL-1 표
create table if not exists public.audit_logs (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),   -- 트리거가 now() 로 적는다
  actor_id    uuid,                                 -- 외래 키 없음(계정을 지워도 남음). 시스템이면 null
  actor_name  text not null,                        -- 그때 관리자 이름(스냅샷)
  actor_role  text not null,                        -- owner · manager · system
  center_id   text,                                 -- 외래 키 없음(null = 통합 · 전체)
  category    text not null,                        -- post · event · inquiry · result · center · account · ai · system
  action      text not null,                        -- 예: post.publish · inquiry.status_change · account.disable
  target_type text not null,                        -- 표 이름(posts · inquiries …)
  target_id   text,                                 -- 대상 번호(글 번호 · uuid 등)
  summary     text not null,                        -- 가린 한 줄 요약(300자)
  meta        jsonb not null default '{}'::jsonb,   -- 비식별 부가 정보(바뀐 칸 이름 · 상태 전이 · 건수)
  constraint audit_logs_role_chk     check (actor_role in ('owner', 'manager', 'system')),
  constraint audit_logs_category_chk check (category in ('post', 'event', 'inquiry', 'result', 'center', 'account', 'ai', 'system')),
  constraint audit_logs_text_len     check (
    char_length(actor_name) between 1 and 60
    and char_length(action) between 1 and 60
    and char_length(target_type) between 1 and 40
    and (target_id is null or char_length(target_id) between 1 and 80)
    and (center_id is null or char_length(center_id) between 1 and 40)
    and char_length(summary) between 1 and 300
  ),
  constraint audit_logs_meta_chk     check (jsonb_typeof(meta) = 'object' and octet_length(meta::text) <= 4096)
);
create index if not exists audit_logs_created_idx          on public.audit_logs (created_at desc, id desc);
create index if not exists audit_logs_category_created_idx on public.audit_logs (category, created_at desc, id desc);
create index if not exists audit_logs_center_created_idx   on public.audit_logs (center_id, created_at desc, id desc);
create index if not exists audit_logs_actor_created_idx    on public.audit_logs (actor_id, created_at desc, id desc) where actor_id is not null;

-- AL-2 요약 글 2차 가림(휴대폰 · 주민등록번호 꼴 · 이메일 앞부분)
create or replace function public.audit_mask(p text) returns text
language sql immutable set search_path = public, pg_temp as $m$
  select regexp_replace(
           regexp_replace(
             regexp_replace(coalesce(p, ''), '\d{6}-?[1-4]\d{6}', '[가림]', 'g'),
             '01[016789][-. ]?\d{3,4}[-. ]?\d{4}', '[연락처]', 'g'),
           '([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@', '\1***@', 'g')
$m$;
revoke all on function public.audit_mask(text) from public, anon, authenticated, service_role;

-- AL-3 고치기 · 지우기 · 비우기 막기(모든 접속), 넣을 때 시각 · 가림 강제
create or replace function public.audit_logs_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $i$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';
  end if;
  new.created_at := now();
  new.summary := left(public.audit_mask(new.summary), 300);
  return new;
end
$i$;
revoke all on function public.audit_logs_immutable() from public, anon, authenticated, service_role;
drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable before insert or update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();

create or replace function public.audit_logs_no_truncate() returns trigger
language plpgsql set search_path = public, pg_temp as $n$
begin
  raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';
end
$n$;
revoke all on function public.audit_logs_no_truncate() from public, anon, authenticated, service_role;
drop trigger if exists audit_logs_no_truncate on public.audit_logs;
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.audit_logs_no_truncate();

-- AL-4 RLS · 권한: 활성 총괄 관리자만 읽는다. 쓰기 정책 없음.
alter table public.audit_logs enable row level security;
drop policy if exists "audit_logs_owner_read" on public.audit_logs;
create policy "audit_logs_owner_read" on public.audit_logs for select to authenticated
  using (public.is_owner());
revoke all on public.audit_logs from public, anon, authenticated, service_role;
revoke all on sequence public.audit_logs_id_seq from public, anon, authenticated, service_role;
grant select on public.audit_logs to authenticated, service_role;

-- AL-5 기록 함수(서버 함수 service_role 만 부른다)
create or replace function public.audit_log_write(
  p_actor_id    uuid,
  p_category    text,
  p_action      text,
  p_target_type text,
  p_target_id   text,
  p_center_id   text,
  p_summary     text,
  p_meta        jsonb default '{}'::jsonb,
  p_actor_role  text  default null,
  p_actor_name  text  default null
) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $w$
declare
  v_name  text := nullif(btrim(coalesce(p_actor_name, '')), '');
  v_role  text := p_actor_role;
  v_aname text;
  v_arole text;
  v_meta  jsonb := coalesce(p_meta, '{}'::jsonb);
  v_id    bigint;
begin
  if p_actor_id is not null and (v_name is null or v_role is null) then
    select a.name, a.role into v_aname, v_arole from public.admins a where a.id = p_actor_id;
    -- 관리자 이름이 빈 값 · 공백뿐이면 대체 이름(기록 제약 때문에 그 관리자의 저장이 되돌려지지 않게)
    v_name := coalesce(v_name, nullif(btrim(v_aname), ''));
    v_role := coalesce(v_role, v_arole);
  end if;
  if v_role is null or v_role not in ('owner', 'manager', 'system') then
    v_role := 'system';
  end if;
  v_name := left(coalesce(v_name, case when p_actor_id is null then '시스템' else '알 수 없는 계정' end), 60);
  if jsonb_typeof(v_meta) <> 'object' or octet_length(v_meta::text) > 4096 then
    v_meta := '{}'::jsonb;
  end if;
  insert into public.audit_logs (actor_id, actor_name, actor_role, center_id, category, action, target_type, target_id, summary, meta)
  values (p_actor_id, v_name, v_role, left(nullif(p_center_id, ''), 40), p_category, left(p_action, 60), left(p_target_type, 40),
          left(nullif(p_target_id, ''), 80), left(coalesce(nullif(btrim(p_summary), ''), p_action), 300), v_meta)
  returning id into v_id;
  return v_id;
end
$w$;
revoke all on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) to service_role;

-- AL-6 자동 기록: 관리자(JWT 역할 authenticated + admins 에 있는 계정)가 Data API 로 바꾼 줄
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $a$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_jwt    text;
  v_uid    uuid := auth.uid();
  v_name   text;
  v_role   text;
  v_old    jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new    jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row    jsonb;
  v_fields text[] := '{}';
  v_rest   text[];
  v_cat    text;
  v_act    text;
  v_sum    text;
  v_meta   jsonb := '{}'::jsonb;
  v_kind   text;
  v_title  text;
  v_from   text;
  v_to     text;
  v_center text;
  v_target text;
  v_pfx    text;
begin
  v_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '');
  -- 방문자 예약 접수(anon) · 서버 함수(service_role) · SQL Editor · 예약 파기 작업은 적지 않는다(원장님 결정 2026-12-17)
  if v_jwt <> 'authenticated' or v_uid is null then
    return null;
  end if;
  select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;
  if v_role is null then
    return null;
  end if;

  v_row := coalesce(v_new, v_old);
  v_center := v_row ->> 'center_id';
  v_target := v_row ->> 'id';
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_fields
      from jsonb_object_keys(v_new) as k
     where k not in ('updated_at', 'updated_by', 'published_at', 'requested_at', 'requested_by', 'reviewed_at', 'reviewed_by',
                     'closed_at', 'closed_by', 'masked_name')
       and (v_new -> k) is distinct from (v_old -> k);
    if cardinality(v_fields) = 0 then
      return null;   -- 고친 시각만 바뀜
    end if;
  end if;

  if tg_table_name in ('posts', 'events') then
    v_pfx := case tg_table_name when 'posts' then 'post' else 'event' end;
    v_cat := v_pfx;
    v_title := left(coalesce(v_row ->> 'title', ''), 60);
    v_kind := case
      when tg_table_name = 'events' then '설명회·간담회'
      when v_row ->> 'type' = 'notice' then '공지사항'
      when v_row ->> 'type' = 'story' then '센터 이야기'
      when v_row ->> 'type' = 'admission' then '입시정보'
      else '글' end;
    if tg_table_name = 'posts' then
      v_meta := jsonb_build_object('type', v_row ->> 'type');
    end if;
    if tg_op = 'INSERT' then
      v_act := v_pfx || '.create';
      v_sum := format('%s 새로 만듦: %s', v_kind, v_title);
      v_meta := v_meta || jsonb_build_object('to', v_new ->> 'status');
    elsif tg_op = 'DELETE' then
      v_act := v_pfx || '.delete';
      v_sum := format('%s 삭제: %s', v_kind, v_title);
    else
      v_from := v_old ->> 'status';
      v_to := v_new ->> 'status';
      if v_from is distinct from v_to then
        v_act := v_pfx || case
          when v_to = 'pending' then '.request_review'
          when v_to = 'published' then '.publish'
          when v_from = 'pending' and v_to = 'draft' and nullif(v_new ->> 'return_reason', '') is not null then '.return'
          when v_from = 'pending' and v_to = 'draft' then '.cancel_request'
          when v_from = 'published' then '.unpublish'
          else '.status_change' end;
        v_sum := format('%s %s: %s', v_kind, case split_part(v_act, '.', 2)
          when 'request_review' then '확인 요청'
          when 'publish' then '공개'
          when 'return' then '돌려보냄'
          when 'cancel_request' then '확인 요청 취소'
          when 'unpublish' then '내림'
          else '상태 변경' end, v_title);
        v_meta := v_meta || jsonb_build_object('from', v_from, 'to', v_to);
      elsif tg_table_name = 'events' and (v_new -> 'is_closed') is distinct from (v_old -> 'is_closed') then
        -- 정원이 차서 닫힘(묶음 SX supabase/seats-export.sql 의 closed_reason — 칸이 없는 DB 에서는 걸리지 않는다)
        v_act := case when (v_new ->> 'is_closed')::boolean and v_new ->> 'closed_reason' = 'full' then 'event.autoclose'
                      when (v_new ->> 'is_closed')::boolean then 'event.close' else 'event.reopen' end;
        v_sum := format('%s %s: %s', v_kind, case v_act when 'event.autoclose' then '정원이 차서 자동 마감' when 'event.close' then '신청 마감' else '신청 다시 받기' end, v_title);
      else
        v_act := v_pfx || '.update';
        v_sum := format('%s 고침: %s', v_kind, v_title);
      end if;
      v_meta := v_meta || jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'inquiries' then
    v_kind := case v_row ->> 'kind' when 'test' then '진단 테스트' when 'consult' then '상담' when 'event' then '설명회·간담회 참석' else '예약' end;
    v_meta := jsonb_build_object('kind', v_row ->> 'kind');
    if tg_op = 'INSERT' then
      perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.create', 'inquiries', v_target, v_center,
        format('예약(%s) 관리자 입력', v_kind), v_meta, v_role, v_name);
    elsif tg_op = 'DELETE' then
      perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.delete', 'inquiries', v_target, v_center,
        format('예약(%s) 삭제', v_kind), v_meta, v_role, v_name);
    else
      if 'status' = any(v_fields) then
        v_from := v_old ->> 'status';
        v_to := v_new ->> 'status';
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.status_change', 'inquiries', v_target, v_center,
          format('예약(%s) 상태 변경: %s → %s', v_kind,
            case v_from when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else coalesce(v_from, '없음') end,
            case v_to when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else coalesce(v_to, '없음') end),
          v_meta || jsonb_build_object('from', v_from, 'to', v_to), v_role, v_name);
      end if;
      if 'admin_memo' = any(v_fields) then
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.memo_update', 'inquiries', v_target, v_center,
          format('예약(%s) 관리자 메모 수정', v_kind), v_meta, v_role, v_name);
      end if;
      -- 숨기기 · 다시 보이기(묶음 HV — supabase/inquiries-hide.sql 의 hidden_at · hidden_by 칸. 칸이 없는 DB 에서는 걸리지 않는다)
      if 'hidden_at' = any(v_fields) then
        perform public.audit_log_write(v_uid, 'inquiry',
          case when v_new ->> 'hidden_at' is null then 'inquiry.unhide' else 'inquiry.hide' end, 'inquiries', v_target, v_center,
          format('예약(%s) %s', v_kind, case when v_new ->> 'hidden_at' is null then '다시 보이기' else '숨김' end), v_meta, v_role, v_name);
      end if;
      v_rest := array(select f from unnest(v_fields) as f where f not in ('status', 'admin_memo', 'hidden_at', 'hidden_by'));
      if cardinality(v_rest) > 0 then
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.update', 'inquiries', v_target, v_center,
          format('예약(%s) 내용 수정', v_kind), v_meta || jsonb_build_object('fields', to_jsonb(v_rest)), v_role, v_name);
      end if;
    end if;
    return null;

  elsif tg_table_name = 'results' then
    v_cat := 'result';
    v_title := left(concat_ws(' ', v_row ->> 'year', v_row ->> 'category', nullif(v_row ->> 'school', ''), (v_row ->> 'count') || '명'), 120);
    if tg_op = 'INSERT' then
      v_act := 'result.create';
      v_sum := format('합격 실적 추가: %s', v_title);
    elsif tg_op = 'DELETE' then
      v_act := 'result.delete';
      v_sum := format('합격 실적 삭제: %s', v_title);
    elsif 'is_visible' = any(v_fields) then
      v_act := case when (v_new ->> 'is_visible')::boolean then 'result.publish' else 'result.hide' end;
      v_sum := format('합격 실적 %s: %s', case when (v_new ->> 'is_visible')::boolean then '공개' else '숨김' end, v_title);
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    else
      v_act := 'result.update';
      v_sum := format('합격 실적 고침: %s', v_title);
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'result_settings' then
    v_cat := 'result';
    v_act := 'result_settings.update';
    v_target := v_row ->> 'scope';
    v_center := (select c.id from public.centers c where c.id = v_row ->> 'scope');
    v_sum := format('합격 실적 보기 설정 변경(%s)', coalesce((select c.name from public.centers c where c.id = v_row ->> 'scope'), v_row ->> 'scope'));
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'centers' then
    v_cat := 'center';
    v_center := v_row ->> 'id';
    v_act := case tg_op when 'INSERT' then 'center.create' when 'DELETE' then 'center.delete' else 'center.update' end;
    v_sum := format('센터 정보 %s: %s', case tg_op when 'INSERT' then '추가' when 'DELETE' then '삭제' else '수정' end, left(coalesce(v_row ->> 'name', v_center), 60));
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'ai_limits' then
    v_cat := 'ai';
    v_act := 'ai_limits.update';
    v_center := null;
    if tg_op = 'UPDATE' and 'enabled' = any(v_fields) then
      v_sum := case when (v_new ->> 'enabled')::boolean then 'AI 사용 켬(상한 설정)' else 'AI 사용 끔(상한 설정)' end;
    else
      v_sum := 'AI 사용 상한 변경';
    end if;
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  else
    return null;
  end if;

  perform public.audit_log_write(v_uid, v_cat, v_act, tg_table_name, v_target, v_center, v_sum, v_meta, v_role, v_name);
  return null;
end
$a$;
revoke all on function public.audit_row_change() from public, anon, authenticated, service_role;

-- 합격 실적 학생별 줄(result_entries): 문장마다 한 번 — 한 줄이면 그 줄(가린 이름), 여러 줄이면 건수 한 줄(일괄 붙여넣기 · 일괄 공개)
create or replace function public.audit_result_entries() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $r$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_jwt    text;
  v_uid    uuid := auth.uid();
  v_name   text;
  v_role   text;
  v_n      int;
  v_one    jsonb;
  v_prev   jsonb;
  v_center text;
  v_batch  text;
  v_label  text;
  v_on     int;
  v_off    int;
  v_fields text[];
  v_skip   constant text[] := array['updated_at', 'reviewed_at', 'reviewed_by', 'masked_name'];
begin
  v_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '');
  if v_jwt <> 'authenticated' or v_uid is null then
    return null;
  end if;
  select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;
  if v_role is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    select count(*)::int, (array_agg(to_jsonb(n)))[1],
           case when count(distinct n.center_id) = 1 then min(n.center_id) end,
           case when count(distinct n.import_batch) = 1 then min(n.import_batch) end
      into v_n, v_one, v_center, v_batch
      from new_rows n;
  elsif tg_op = 'DELETE' then
    select count(*)::int, (array_agg(to_jsonb(o)))[1],
           case when count(distinct o.center_id) = 1 then min(o.center_id) end,
           case when count(distinct o.import_batch) = 1 then min(o.import_batch) end
      into v_n, v_one, v_center, v_batch
      from old_rows o;
  else
    select count(*)::int, (array_agg(to_jsonb(n)))[1], (array_agg(to_jsonb(o)))[1],
           case when count(distinct n.center_id) = 1 then min(n.center_id) end,
           count(*) filter (where n.is_visible and not o.is_visible)::int,
           count(*) filter (where o.is_visible and not n.is_visible)::int
      into v_n, v_one, v_prev, v_center, v_on, v_off
      from new_rows n join old_rows o on o.id = n.id
     where (to_jsonb(n) - v_skip) is distinct from (to_jsonb(o) - v_skip);
  end if;
  if coalesce(v_n, 0) = 0 then
    return null;
  end if;

  if v_n = 1 then
    v_label := left(concat_ws(' ', v_one ->> 'school_year',
      case v_one ->> 'category' when 'gifted_school' then '영재학교' when 'science_hs' then '과학고' when 'elite_hs' then '자사고·외고·국제고'
        when 'gifted_center' then '영재교육원' when 'contest' then '경시대회' else v_one ->> 'category' end,
      v_one ->> 'institution', '(' || (v_one ->> 'masked_name') || ')'), 200);
    if tg_op = 'INSERT' then
      perform public.audit_log_write(v_uid, 'result', 'result.create', 'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 추가: %s', v_label), jsonb_build_object('count', 1), v_role, v_name);
    elsif tg_op = 'DELETE' then
      perform public.audit_log_write(v_uid, 'result', 'result.delete', 'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 삭제: %s', v_label), jsonb_build_object('count', 1), v_role, v_name);
    else
      select coalesce(array_agg(k order by k), '{}') into v_fields
        from jsonb_object_keys(v_one) as k
       where not (k = any(v_skip)) and (v_one -> k) is distinct from (v_prev -> k);
      perform public.audit_log_write(v_uid, 'result',
        case when v_on = 1 then 'result.publish' when v_off = 1 then 'result.hide' else 'result.update' end,
        'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 %s: %s', case when v_on = 1 then '공개' when v_off = 1 then '숨김' else '고침' end, v_label),
        jsonb_build_object('count', 1, 'fields', to_jsonb(v_fields)), v_role, v_name);
    end if;
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform public.audit_log_write(v_uid, 'result', 'result.bulk_import', 'result_entries', v_batch, v_center,
      format('합격 실적 %s줄 붙여넣기%s', v_n, coalesce('(묶음 ' || v_batch || ')', '')),
      jsonb_build_object('count', v_n, 'import_batch', v_batch), v_role, v_name);
  elsif tg_op = 'DELETE' then
    perform public.audit_log_write(v_uid, 'result', 'result.bulk_delete', 'result_entries', v_batch, v_center,
      format('합격 실적 %s줄 삭제%s', v_n, coalesce('(묶음 ' || v_batch || ')', '')),
      jsonb_build_object('count', v_n, 'import_batch', v_batch), v_role, v_name);
  else
    perform public.audit_log_write(v_uid, 'result',
      case when v_on = v_n then 'result.bulk_publish' when v_off = v_n then 'result.bulk_hide' else 'result.bulk_update' end,
      'result_entries', null, v_center,
      format('합격 실적 %s줄 %s', v_n, case when v_on = v_n then '공개' when v_off = v_n then '숨김' else '고침' end),
      jsonb_build_object('count', v_n, 'published', v_on, 'hidden', v_off), v_role, v_name);
  end if;
  return null;
end
$r$;
revoke all on function public.audit_result_entries() from public, anon, authenticated, service_role;

-- AI 실행(ai_runs): 결과가 정해질 때 한 줄(서버 함수 ai_run_finish 가 started → passed · rejected · failed 로 바꿈)
create or replace function public.audit_ai_run() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $ai$
declare
  v_row     jsonb := to_jsonb(new);
  v_purpose text := coalesce(to_jsonb(new) ->> 'purpose', 'write');
begin
  perform public.audit_log_write(new.user_id, 'ai', 'ai.' || v_purpose, 'ai_runs', new.id::text, new.center_id,
    format('AI %s: %s',
      case v_purpose when 'write' then '문장 만들기' when 'extract' then '자료 읽기' when 'image' then '이미지 만들기' else v_purpose end,
      case new.outcome when 'passed' then '통과' when 'rejected' then '검사에 걸림' when 'failed' then '실패' else new.outcome end),
    jsonb_build_object('purpose', v_purpose, 'outcome', new.outcome, 'template', v_row ->> 'template', 'post_id', v_row -> 'post_id'),
    new.user_role, null);
  return null;
end
$ai$;
revoke all on function public.audit_ai_run() from public, anon, authenticated, service_role;

-- 트리거 붙이기(표가 없는 DB 는 그 표만 건너뜀 — 다른 묶음을 나중에 적용했으면 이 파일을 다시 실행)
do $al$
declare
  t text;
begin
  foreach t in array array['posts', 'events', 'inquiries', 'results', 'result_settings', 'centers', 'ai_limits'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_row_change on public.%I', t);
      execute format('create trigger audit_row_change after insert or update or delete on public.%I '
                     'for each row execute function public.audit_row_change()', t);
    end if;
  end loop;
  if to_regclass('public.result_entries') is not null then
    drop trigger if exists audit_result_entries_ins on public.result_entries;
    drop trigger if exists audit_result_entries_upd on public.result_entries;
    drop trigger if exists audit_result_entries_del on public.result_entries;
    create trigger audit_result_entries_ins after insert on public.result_entries
      referencing new table as new_rows for each statement execute function public.audit_result_entries();
    create trigger audit_result_entries_upd after update on public.result_entries
      referencing old table as old_rows new table as new_rows for each statement execute function public.audit_result_entries();
    create trigger audit_result_entries_del after delete on public.result_entries
      referencing old table as old_rows for each statement execute function public.audit_result_entries();
  end if;
  if to_regclass('public.ai_runs') is not null then
    drop trigger if exists audit_ai_run on public.ai_runs;
    create trigger audit_ai_run after update on public.ai_runs
      for each row when (old.outcome = 'started' and new.outcome is distinct from 'started')
      execute function public.audit_ai_run();
  end if;
end
$al$;
-- ---- 묶음 AL 본문 마지막 끝 ----
select public._al_check(911, 'R11 다시 적용 뒤 표 · 정책 · 트리거 있음 · 빈 표',
  to_regclass('public.audit_logs') is not null
  and (select count(*) = 1 from pg_policies where tablename = 'audit_logs')
  and (select count(*) = 4 from pg_trigger where tgname = 'audit_row_change'
        and tgrelid in ('public.posts'::regclass, 'public.events'::regclass, 'public.inquiries'::regclass, 'public.centers'::regclass))
  and (select count(*) = 0 from public.audit_logs));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._al_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._al_result where got <> expected;
  raise exception E'AUDIT_LOGS_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
