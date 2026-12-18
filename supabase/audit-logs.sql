-- =====================================================================
-- 묶음 AL — 총괄 관리자 전용 활동 로그(Item 155, 원장님 승인 2026-12-17 1안: 관리자 활동만 기록 · 방문자 예약 접수 제외 · 보관 기한 없음)
--
-- ** 운영 DB 적용됨 — 2026-12-17 21:53(원장님 승인, 총괄 적용. 적용 전 되돌림 시험 75/75 통과). **
--   적용 뒤 서버 함수 invite-admin · whub-ingest 를 다시 설치했다(활동 로그 기록). rebuild-site 는 아직 설치하지 않았다(정식 공개 때 — docs/17 3절).
--   ** 2026-12-18 고침(운영 DB 적용됨 — 2026-12-18 03:38(원장님 승인, 총괄 적용 — audit-logs.sql 다시 실행 → inquiries-hide.sql → inquiries-delete.sql 순서, 시험 셋 모두 mismatches=0, 적용 뒤 확인 통과)): audit_row_change 에 예약 숨기기 · 다시 보이기 줄(inquiry.hide · inquiry.unhide — 묶음 HV supabase/inquiries-hide.sql 의
--     hidden_at 칸)을 더했다. 묶음 HV 를 적용하기 전에 이 파일을 한 번 더 실행한다(다시 실행해도 안전 —
--     순서는 docs/07 "예약 숨기기 · 완전 삭제 SQL 적용 순서" 3번). 칸이 없는 DB 에서는 새 줄이 걸리지 않아 지금과 같다. **
--   ** 2026-12-18 고침 2(2026-12-18 운영 DB 적용됨(시험 줄: AUDIT_LOGS_TEST total=75 mismatches=0, SEATS_EXPORT_TEST total=95 mismatches=0, EDIT_REQUESTS_TEST total=108 mismatches=0) — audit-logs.sql 다시 실행, 묶음 SX supabase/seats-export.sql 적용 차례 1 · 2): audit_row_change 의 예약 상태 글에 불참(no_show),
--     일정 마감 줄에 "정원이 차서 자동 마감"(event.autoclose — 묶음 SX 의 closed_reason = 'full')을 더했다. 칸 · 값이 없는 DB 에서는 지금과 같은 기록. **
--   선행: 묶음 GA(supabase/google-auth.sql — is_owner() 의 is_active 0초 차단)를 먼저 적용한다.
--   시험: supabase/tests/audit-logs-test.sql(이 묶음 본문 + 시험 + 되돌림 본문을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--   본문 같음 확인: supabase/tests/audit-logs-sql.test.mjs(이 파일 · schema.sql · 시험 SQL 의 본문이 글자 그대로 같은지).
--   계획서: weiz-qa/reviews/activity-logs/Lk8Qx3Np9Vm2Tz6.md(안 B — 별도 append-only 표).
--
-- 만드는 것
--   AL-1 표 public.audit_logs(누가 · 언제 · 어느 센터 · 무엇을 · 어떤 대상 · 한 줄 요약 · 비식별 부가 정보)
--     * 외래 키 없음 — 관리자 계정 · 글 · 예약이 지워져도 기록은 남는다. 보관 기한 없음(원장님 결정 — 지우는 작업을 두지 않는다).
--     * 색인: 시각순 · 종류 · 센터 · 관리자별(모두 created_at desc, id desc — 화면 /admin/logs/ 의 키셋 페이지 넘김).
--   AL-2 함수 audit_mask(text): 요약 글의 휴대폰 번호 → [연락처], 주민등록번호 꼴 → [가림], 이메일 앞부분 → 두 글자 + ***(2차 안전망). 보조 · 트리거 함수는 실행 권한을 모두 회수(안에서만 쓴다).
--   AL-3 지키기(모든 접속 — postgres · service_role 포함): 트리거 audit_logs_immutable(고치기 · 지우기 42501, 넣을 때 시각 now() · 요약 가림 강제),
--        audit_logs_no_truncate(비우기 42501).
--   AL-4 RLS · 권한: 읽기 정책 하나(audit_logs_owner_read — is_owner(): 활성 총괄 관리자만). 넣기 · 고치기 · 지우기 정책 없음.
--        표 · 번호 생성기 권한을 모두 회수하고 읽기만 준다(authenticated · service_role). 방문자(anon)는 권한 없음(42501).
--   AL-5 기록 함수 audit_log_write(...)(security definer): 서버 함수(service_role)만 부른다. 브라우저(anon · authenticated)는 부를 수 없다.
--        관리자 이름 · 역할은 admins 에서 그때 이름으로 적는다(스냅샷). 서버 함수 invite-admin(계정) · whub-ingest(W-HUB 수신) · rebuild-site(수동 재빌드)가 쓴다.
--   AL-6 자동 기록 트리거(관리자가 Data API 로 바꾼 것만 — JWT 역할 authenticated 이고 admins 에 있는 계정)
--     * 줄마다: posts · events · inquiries · results · result_settings · centers · ai_limits(audit_row_change)
--     * 문장마다: result_entries(audit_result_entries — 일괄 붙여넣기 200줄도 한 줄로: result.bulk_import 건수 · 묶음 표시)
--     * AI 실행: ai_runs 의 결과가 정해질 때(started → passed · rejected · failed) 한 줄(audit_ai_run — 서버 함수 ai_run_finish 경유)
--     * 적지 않는 것: 방문자 예약 접수(anon 의 inquiries 넣기 — 원장님 결정), 서버 함수(service_role) · SQL Editor · 예약 파기 작업의 표 쓰기,
--       내용이 같은 고치기(고친 시각만 바뀜). 표가 없는 DB(result_entries · ai_limits 등 묶음 미적용)는 그 트리거만 건너뛴다.
--   개인정보: 요약에는 예약자 실명 · 학부모 연락처 · 문의 · 메모 원문 · 합격자 실명을 넣지 않는다(예약은 종류 · 상태 전이, 합격 실적은 가린 이름 masked_name,
--     글 · 일정은 제목 60자). meta 에는 바뀐 칸 이름 · 상태 전이 · 건수만.
-- 바꾸지 않는 것: 기존 표 · 칸 · 정책 · 함수(ai_runs · whub_ingest_logs · admin_approvals 의 구조와 권한 그대로). 트리거만 더한다.
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/audit-logs.sql
-- 다시 실행해도 안전하다(create table/index if not exists · create or replace · drop trigger/policy if exists).
--   result-entries.sql · ai-write.sql 등 다른 묶음을 이 묶음 뒤에 적용했다면 이 파일을 한 번 더 실행해야 그 표에도 트리거가 붙는다.
-- 적용 뒤 확인(읽기 전용):
--   select relname, relrowsecurity, relacl from pg_class where relname in ('audit_logs', 'audit_logs_id_seq');   → anon 없음, authenticated=r
--   select policyname, cmd, roles, qual from pg_policies where tablename = 'audit_logs';                         → audit_logs_owner_read 1줄
--   select tgrelid::regclass, tgname from pg_trigger where not tgisinternal and tgname like 'audit\_%' order by 1, 2;
--   select proname, prosecdef, proacl from pg_proc where proname like 'audit\_%' order by 1;                     → audit_log_write 는 service_role 만
--   Data API(anon key): audit_logs?select=id → 401(42501) · rpc/audit_log_write → 401
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 표 · 함수를 바로 알게

-- =====================================================================
-- 되돌림(필요할 때만). 서버 함수(invite-admin · whub-ingest · rebuild-site)는 기록 함수가 없어도 본래 일을 마치므로 먼저 되돌리지 않아도 된다.
--   ** 경고: 표를 지우면 쌓인 활동 로그가 모두 사라진다(복구 불가). 되돌리기 전에 반드시 센다: select count(*) from public.audit_logs; **
--   begin;
--   -- ---- 되돌림 AL 본문 시작 ----
--   do $ral$
--   declare
--     t text;
--   begin
--     foreach t in array array['posts', 'events', 'inquiries', 'results', 'result_settings', 'centers', 'ai_limits'] loop
--       if to_regclass('public.' || t) is not null then
--         execute format('drop trigger if exists audit_row_change on public.%I', t);
--       end if;
--     end loop;
--     if to_regclass('public.result_entries') is not null then
--       drop trigger if exists audit_result_entries_ins on public.result_entries;
--       drop trigger if exists audit_result_entries_upd on public.result_entries;
--       drop trigger if exists audit_result_entries_del on public.result_entries;
--     end if;
--     if to_regclass('public.ai_runs') is not null then
--       drop trigger if exists audit_ai_run on public.ai_runs;
--     end if;
--   end
--   $ral$;
--   drop function if exists public.audit_ai_run();
--   drop function if exists public.audit_result_entries();
--   drop function if exists public.audit_row_change();
--   drop function if exists public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text);
--   drop table if exists public.audit_logs;
--   drop function if exists public.audit_logs_no_truncate();
--   drop function if exists public.audit_logs_immutable();
--   drop function if exists public.audit_mask(text);
--   -- ---- 되돌림 AL 본문 끝 ----
--   commit;
--   notify pgrst, 'reload schema';
-- =====================================================================
