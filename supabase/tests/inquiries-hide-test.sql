-- =====================================================================
-- 묶음 HV(예약 숨기기 — supabase/inquiries-hide.sql) 시험. ** 운영 DB 2026-12-18 03:38 적용 전에 돌린 시험(적용 뒤에 돌리면 적용 전 모양을 보는 번호가 어긋난다) **
--   supabase/inquiries-hide.sql 의 본문 · 되돌림 본문 + 묶음 ID(supabase/inquiries-delete.sql — 완전 삭제를 총괄만) 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(칸 · 트리거 · 정책 · 줄 · 계정 · 활동 로그).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 HV · ID 도 이 거래 안에서만 적용한다(본문은 두 파일의 본문 · 되돌림 본문과 글자 그대로 같다 — supabase/tests/inquiries-hide-sql.test.mjs 가 확인).
--   * 가짜 계정 4개(이메일 @example.invalid, id …0000000e0001~0004)와 시험 도구(표 public._hv_result · _hv_base, 보기 _hv_new, 함수 public._hv_try · _hv_check),
--     가짜 예약 줄([가짜] 이름 · 가짜 번호)은 거래 안에서만 존재한다.
-- 실행 대상: 묶음 GA(google-auth.sql) · 묶음 AL(audit-logs.sql — 2026-12-18 고친 audit_row_change)이 적용된 DB.
--   운영 DB 는 AL 을 2026-12-17 모양으로 적용했다. 그 상태에서 돌리면 H5xx(숨김 기록) 넷(501~504)이 "내용 수정"으로 적혀 불일치로 나온다 — 그래서
--   이 시험은 audit-logs.sql 을 다시 실행한 뒤(적용 순서 3), 묶음 HV · ID 를 적용하기 전(순서 5 · 6 전)에만 돌린다. 적용 뒤에 돌리면 1xx · 203 이 불일치.
--   적용 순서(docs/07 "예약 숨기기 · 완전 삭제 SQL 적용 순서", supabase/inquiries-hide.sql 머리말과 같다):
--     1 [시험] inquiries-delete-test.sql → 2 [시험] audit-logs-test.sql → 3 [적용] audit-logs.sql 다시 실행 → 4 [시험] 이 파일
--     → 5 [적용] inquiries-hide.sql → 6 [적용] inquiries-delete.sql → 7 [확인] 각 파일 머리말의 읽기 전용 확인.
-- 실행(승인 뒤에만):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/inquiries-hide-test.sql
-- 결과: 오류 문구 "INQUIRIES_HIDE_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 적용 전 · 2xx 적용 뒤 모양 · 3xx 숨기기 · 다시 보이기(센터 관리자 · 총괄 · 다른 센터 · 방문자) · 4xx 건수 ·
--       5xx 활동 로그 · 6xx 묶음 ID 와 함께(완전 삭제는 총괄만 — 숨긴 예약 · 보이는 예약) · 7xx 되돌림 · 다시 적용 · 8xx 다른 모양이면 멈춤
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._hv_result (seq int, label text, expected text, got text);
grant select, insert on public._hv_result to anon, authenticated, service_role;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>' 를 남긴다
create function public._hv_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._hv_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._hv_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
create function public._hv_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._hv_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._hv_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._hv_check(int, text, boolean) to anon, authenticated, service_role;

-- ===== 가짜 계정 =====
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000e0001', 'hv-owner@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000e0002', 'hv-songdo@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000e0003', 'hv-cheongna@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000e0004', 'hv-off@example.invalid',      'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id, is_active) values
  ('00000000-0000-4000-8000-0000000e0001', '[가짜] 시험 총괄',      'owner',   null,       true),
  ('00000000-0000-4000-8000-0000000e0002', '[가짜] 송도 관리자',    'manager', 'songdo',   true),
  ('00000000-0000-4000-8000-0000000e0003', '[가짜] 청라 관리자',    'manager', 'cheongna', true),
  ('00000000-0000-4000-8000-0000000e0004', '[가짜] 꺼진 총괄',      'owner',   null,       false);

-- 가짜 예약(방문자 접수와 같은 길 — anon 넣기)
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
insert into public.inquiries (id, center_id, kind, subject, student_name, parent_phone, privacy_agreed) values
  ('00000000-0000-4000-8000-00000000e101', 'songdo',   'test',    'math',    '[가짜]홍길동', '01012345678', true),
  ('00000000-0000-4000-8000-00000000e102', 'songdo',   'consult', 'science', '[가짜]김하나', '01098765432', true),
  ('00000000-0000-4000-8000-00000000e103', 'songdo',   'test',    'both',    '[가짜]이두리', '01055556666', true),
  ('00000000-0000-4000-8000-00000000e104', 'cheongna', 'test',    'math',    '[가짜]박세나', '01077778888', true),
  ('00000000-0000-4000-8000-00000000e105', 'songdo',   'test',    'math',    '[가짜]최네모', '01011112222', true),
  ('00000000-0000-4000-8000-00000000e106', 'cheongna', 'test',    'math',    '[가짜]정다섯', '01033334444', true);
reset role;
select set_config('request.jwt.claims', '', true);
update public.inquiries set admin_memo = '[가짜] 010-9999-8888 어머니 통화' where id = '00000000-0000-4000-8000-00000000e101';

-- 활동 로그 기준(이미 쌓인 DB 에서도 늘어난 만큼만 본다)
create table public._hv_base as select coalesce(max(id), 0) as max_id from public.audit_logs;
create view public._hv_new as select l.* from public.audit_logs l where l.id > (select max_id from public._hv_base);

-- ===== 1xx 적용 전 =====
select public._hv_check(101, 'B1 적용 전: 숨김 칸 · 트리거 없음',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inquiries' and column_name in ('hidden_at', 'hidden_by'))
  and not exists (select 1 from pg_trigger where tgname = 'inquiries_hidden_stamp'));
select public._hv_try(102, 'B2 적용 전: 숨김 칸으로 거르면 칸 없음(42703 — 화면은 이것을 보고 숨기기를 감춘다)', 'fail:42703',
  $q$select count(*) from public.inquiries where hidden_at is null$q$);

-- ===== 묶음 HV 적용(거래 안에서만) =====
-- ---- 묶음 HV 본문 시작 ----
do $hv$
declare
  v_bad int;
begin
  select count(*) into v_bad from information_schema.columns
   where table_schema = 'public' and table_name = 'inquiries'
     and ((column_name = 'hidden_at' and data_type <> 'timestamp with time zone')
       or (column_name = 'hidden_by' and data_type <> 'uuid'));
  if v_bad <> 0 then
    raise exception '예약 표의 숨김 칸(hidden_at · hidden_by) 모양이 저장소와 다릅니다(%칸). 아무것도 바꾸지 않고 멈춥니다.', v_bad
      using errcode = '55000';
  end if;
end
$hv$;
alter table public.inquiries add column if not exists hidden_at timestamptz;
alter table public.inquiries add column if not exists hidden_by uuid;
comment on column public.inquiries.hidden_at is '숨긴 시각(비면 보이는 예약). 예약함 기본 목록 · 건수에서 빠진다. DB 트리거 inquiries_hidden_stamp 가 적는다(묶음 HV)';
comment on column public.inquiries.hidden_by is '숨긴 관리자 id(외래 키 없음). DB 트리거 inquiries_hidden_stamp 가 auth.uid() 로 적는다(묶음 HV)';

create or replace function public.inquiries_hidden_stamp() returns trigger
language plpgsql set search_path = public as $hv$
begin
  if tg_op = 'INSERT' then
    new.hidden_at := null;
    new.hidden_by := null;
  elsif new.hidden_at is null then
    new.hidden_by := null;
  elsif old.hidden_at is null then
    new.hidden_at := now();
    new.hidden_by := auth.uid();
  else
    new.hidden_at := old.hidden_at;
    new.hidden_by := old.hidden_by;
  end if;
  return new;
end
$hv$;
revoke all on function public.inquiries_hidden_stamp() from public, anon, authenticated, service_role;
drop trigger if exists inquiries_hidden_stamp on public.inquiries;
create trigger inquiries_hidden_stamp before insert or update on public.inquiries
  for each row execute function public.inquiries_hidden_stamp();
create index if not exists inquiries_visible_idx on public.inquiries (center_id, created_at desc) where hidden_at is null;
-- ---- 묶음 HV 본문 끝 ----

-- ===== 2xx 적용 뒤 모양 =====
select public._hv_check(201, 'P1 칸 둘: hidden_at timestamptz · hidden_by uuid, 둘 다 비어 있을 수 있음',
  (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'inquiries'
     and ((column_name = 'hidden_at' and data_type = 'timestamp with time zone' and is_nullable = 'YES')
       or (column_name = 'hidden_by' and data_type = 'uuid' and is_nullable = 'YES'))));
select public._hv_check(202, 'P2 기존 예약은 모두 보이는 채(hidden_at 비어 있음)',
  not exists (select 1 from public.inquiries where hidden_at is not null or hidden_by is not null));
select public._hv_check(203, 'P3 트리거(넣기 · 고치기 전) · 색인(보이는 예약만) · 정책 그대로(inq_insert · inq_manage)',
  exists (select 1 from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_hidden_stamp' and not tgisinternal)
  and exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'inquiries_visible_idx' and indexdef like '%WHERE (hidden_at IS NULL)%')
  and (select array_agg(policyname::text order by policyname) from pg_policies where schemaname = 'public' and tablename = 'inquiries') = array['inq_insert', 'inq_manage']);
select public._hv_check(204, 'P4 트리거 함수는 브라우저 역할이 부를 수 없다',
  not has_function_privilege('anon', 'public.inquiries_hidden_stamp()', 'execute')
  and not has_function_privilege('authenticated', 'public.inquiries_hidden_stamp()', 'execute'));

-- ===== 3xx 숨기기 · 다시 보이기 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._hv_try(301, 'H1 송도 관리자가 자기 센터 예약 숨기기', 'ok:1',
  $q$update public.inquiries set hidden_at = now() where id = '00000000-0000-4000-8000-00000000e101' and hidden_at is null$q$);
select public._hv_check(302, 'H2 숨긴 시각 · 숨긴 사람(송도 관리자)을 DB 가 적는다',
  exists (select 1 from public.inquiries where id = '00000000-0000-4000-8000-00000000e101' and hidden_at is not null
            and hidden_by = '00000000-0000-4000-8000-0000000e0002'));
select public._hv_try(303, 'H3 이미 숨긴 예약 다시 숨기기(화면 조건 hidden_at is null) → 0줄', 'ok:0',
  $q$update public.inquiries set hidden_at = now() where id = '00000000-0000-4000-8000-00000000e101' and hidden_at is null$q$);
select public._hv_try(304, 'H4 송도 관리자가 청라 예약 숨기기 → 0줄(오류 없이 막힘)', 'ok:0',
  $q$update public.inquiries set hidden_at = now() where id = '00000000-0000-4000-8000-00000000e104'$q$);
select public._hv_try(305, 'H5 숨긴 사람을 남으로 꾸며 숨기기 → 숨겨지되 사람은 자기 자신으로 적힘', 'ok:1',
  $q$update public.inquiries set hidden_at = '2000-01-01', hidden_by = '00000000-0000-4000-8000-0000000e0001' where id = '00000000-0000-4000-8000-00000000e102'$q$);
select public._hv_check(306, 'H6 꾸민 값 무시: 시각은 지금(2000년 아님) · 사람은 송도 관리자',
  exists (select 1 from public.inquiries where id = '00000000-0000-4000-8000-00000000e102'
            and hidden_at > now() - interval '1 hour' and hidden_by = '00000000-0000-4000-8000-0000000e0002'));
select public._hv_try(307, 'H7 숨긴 사람 칸만 고치기 → 줄은 고쳐지나 값은 그대로', 'ok:1',
  $q$update public.inquiries set hidden_by = '00000000-0000-4000-8000-0000000e0003' where id = '00000000-0000-4000-8000-00000000e102'$q$);
select public._hv_check(308, 'H8 숨긴 사람 그대로(송도 관리자)',
  exists (select 1 from public.inquiries where id = '00000000-0000-4000-8000-00000000e102' and hidden_by = '00000000-0000-4000-8000-0000000e0002'));
select public._hv_try(309, 'H9 송도 관리자가 자기 센터 예약 다시 보이기', 'ok:1',
  $q$update public.inquiries set hidden_at = null where id = '00000000-0000-4000-8000-00000000e102' and hidden_at is not null$q$);
select public._hv_check(310, 'H10 다시 보이면 숨긴 사람도 비움',
  exists (select 1 from public.inquiries where id = '00000000-0000-4000-8000-00000000e102' and hidden_at is null and hidden_by is null));
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0003","role":"authenticated"}', true);
set local role authenticated;
select public._hv_try(311, 'H11 청라 관리자가 송도의 숨긴 예약 다시 보이기 → 0줄', 'ok:0',
  $q$update public.inquiries set hidden_at = null where id = '00000000-0000-4000-8000-00000000e101'$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0001","role":"authenticated"}', true);
set local role authenticated;
select public._hv_try(312, 'H12 총괄 관리자가 청라 예약 숨기기', 'ok:1',
  $q$update public.inquiries set hidden_at = now() where id = '00000000-0000-4000-8000-00000000e104' and hidden_at is null$q$);
select public._hv_try(313, 'H13 총괄 관리자가 송도 예약 숨기기 + 메모 같이 고치기', 'ok:1',
  $q$update public.inquiries set hidden_at = now(), admin_memo = '[가짜] 중복 접수' where id = '00000000-0000-4000-8000-00000000e103' and hidden_at is null$q$);
select public._hv_try(314, 'H14 총괄 관리자가 청라 예약 다시 보이기', 'ok:1',
  $q$update public.inquiries set hidden_at = null where id = '00000000-0000-4000-8000-00000000e104' and hidden_at is not null$q$);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._hv_try(315, 'H15 방문자가 숨긴 채로 접수해도 들어가되', 'ok:1',
  $q$insert into public.inquiries (id, center_id, kind, subject, student_name, parent_phone, privacy_agreed, hidden_at, hidden_by) values ('00000000-0000-4000-8000-00000000e107', 'songdo', 'test', 'math', '[가짜]방문자', '01000000000', true, now(), '00000000-0000-4000-8000-0000000e0001')$q$);
select public._hv_try(316, 'H16 방문자 숨기기(고치기)는 표 권한 없음', 'fail:42501',
  $q$update public.inquiries set hidden_at = now() where center_id = 'songdo'$q$);
reset role;
select set_config('request.jwt.claims', '', true);
select public._hv_check(317, 'H17 방문자가 보낸 숨김 값은 버려져 보이는 예약으로 들어감',
  exists (select 1 from public.inquiries where id = '00000000-0000-4000-8000-00000000e107' and hidden_at is null and hidden_by is null));
select public._hv_check(318, 'H18 고친 뒤 상태: e101 · e103 숨김, e102 · e104 · e105 · e106 · e107 보임, 메모 고침',
  (select array_agg(right(id::text, 4) order by id) from public.inquiries where id::text like '00000000-0000-4000-8000-00000000e1%' and hidden_at is not null) = array['e101', 'e103']
  and (select admin_memo from public.inquiries where id = '00000000-0000-4000-8000-00000000e103') = '[가짜] 중복 접수');

-- ===== 4xx 건수(예약함 기본 목록 · 대시보드 "새 예약" — 숨긴 예약 빠짐) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._hv_check(401, 'C1 송도 관리자 보이는 예약 3건(e102 · e105 · e107), 숨긴 예약 2건(e101 · e103)',
  (select count(*) from public.inquiries where id::text like '00000000-0000-4000-8000-00000000e1%' and hidden_at is null) = 3
  and (select count(*) from public.inquiries where id::text like '00000000-0000-4000-8000-00000000e1%' and hidden_at is not null) = 2);
select public._hv_check(402, 'C2 송도 "새 예약"(status new, 숨김 뺌) 3건 — 숨김 빼지 않으면 5건',
  (select count(*) from public.inquiries where id::text like '00000000-0000-4000-8000-00000000e1%' and status = 'new' and hidden_at is null) = 3
  and (select count(*) from public.inquiries where id::text like '00000000-0000-4000-8000-00000000e1%' and status = 'new') = 5);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 5xx 활동 로그 =====
select public._hv_check(501, 'L1 inquiry.hide: 송도 관리자 2줄(e101 · e102) · 총괄 2줄(e104 · e103) · 요약 "예약(종류) 숨김" · meta 종류만',
  (select count(*) = 2 from public._hv_new where action = 'inquiry.hide' and actor_role = 'manager' and actor_name = '[가짜] 송도 관리자')
  and (select count(*) = 2 from public._hv_new where action = 'inquiry.hide' and actor_role = 'owner')
  and exists (select 1 from public._hv_new where action = 'inquiry.hide' and target_id = '00000000-0000-4000-8000-00000000e101' and center_id = 'songdo'
                and category = 'inquiry' and target_type = 'inquiries' and summary = '예약(진단 테스트) 숨김' and meta = '{"kind": "test"}'::jsonb)
  and exists (select 1 from public._hv_new where action = 'inquiry.hide' and target_id = '00000000-0000-4000-8000-00000000e102' and summary = '예약(상담) 숨김'));
select public._hv_check(502, 'L2 inquiry.unhide: e102(송도 관리자) · e104(총괄) · 요약 "예약(종류) 다시 보이기"',
  (select count(*) = 2 from public._hv_new where action = 'inquiry.unhide')
  and exists (select 1 from public._hv_new where action = 'inquiry.unhide' and target_id = '00000000-0000-4000-8000-00000000e102' and actor_role = 'manager' and summary = '예약(상담) 다시 보이기')
  and exists (select 1 from public._hv_new where action = 'inquiry.unhide' and target_id = '00000000-0000-4000-8000-00000000e104' and actor_role = 'owner' and center_id = 'cheongna'));
select public._hv_check(503, 'L3 숨기기는 "내용 수정"(inquiry.update)으로 따로 적지 않고, 숨긴 사람 칸만 고친 것(H7)도 적지 않음 · 숨기며 메모 고침은 숨김 + 메모 두 줄',
  not exists (select 1 from public._hv_new where action = 'inquiry.update')
  and exists (select 1 from public._hv_new where action = 'inquiry.memo_update' and target_id = '00000000-0000-4000-8000-00000000e103')
  and (select count(*) = 2 from public._hv_new where target_id = '00000000-0000-4000-8000-00000000e103'));
select public._hv_check(504, 'L4 막힌 숨기기 · 다시 보이기(0줄 — H3 · H4 · H11)와 방문자 접수는 기록 없음',
  (select count(*) = 4 from public._hv_new where action = 'inquiry.hide')
  and not exists (select 1 from public._hv_new where action in ('inquiry.hide', 'inquiry.unhide') and actor_role = 'manager' and center_id = 'cheongna')
  and not exists (select 1 from public._hv_new where action = 'inquiry.create'));
select public._hv_check(505, 'L5 예약 기록 어디에도 이름 · 연락처 · 메모 원문 없음',
  (select count(*) = 0 from public._hv_new where category = 'inquiry'
     and (actor_name || summary || meta::text) ~ '(홍길동|김하나|박세나|정다섯|이두리|최네모|5678|8888|9999|3333|통화|어머니|중복|010-)'));

-- ===== 6xx 묶음 ID 와 함께(완전 삭제는 총괄 관리자만 — 숨긴 예약에서도 보이는 예약에서도) =====
-- ---- 묶음 ID 본문 시작 ----
do $id$
declare
  v_old int;
  v_new int;
  v_other int;
begin
  select count(*) into v_old from pg_policies
   where schemaname = 'public' and tablename = 'inquiries' and policyname = 'inq_manage'
     and cmd = 'ALL' and roles = '{public}' and qual = 'can_manage(center_id)' and with_check = 'can_manage(center_id)';
  select count(*) into v_new from pg_policies
   where schemaname = 'public' and tablename = 'inquiries' and roles = '{public}'
     and ((policyname = 'inq_manage_select' and cmd = 'SELECT' and qual = 'can_manage(center_id)' and with_check is null)
       or (policyname = 'inq_manage_insert' and cmd = 'INSERT' and qual is null and with_check = 'can_manage(center_id)')
       or (policyname = 'inq_manage_update' and cmd = 'UPDATE' and qual = 'can_manage(center_id)' and with_check = 'can_manage(center_id)')
       or (policyname = 'inq_delete_owner' and cmd = 'DELETE' and qual = 'is_owner()' and with_check is null));
  select count(*) into v_other from pg_policies
   where schemaname = 'public' and tablename = 'inquiries'
     and policyname not in ('inq_insert', 'inq_manage', 'inq_manage_select', 'inq_manage_insert', 'inq_manage_update', 'inq_delete_owner');
  if v_other <> 0 or not ((v_old = 1 and v_new = 0) or (v_old = 0 and v_new = 4)) then
    raise exception '예약함 정책이 저장소와 다릅니다(inq_manage %건 · 나눈 정책 %건 · 그 밖 %건). 아무것도 바꾸지 않고 멈춥니다.', v_old, v_new, v_other
      using errcode = '55000';
  end if;
end
$id$;
drop policy if exists "inq_manage" on public.inquiries;
drop policy if exists "inq_manage_select" on public.inquiries;
drop policy if exists "inq_manage_insert" on public.inquiries;
drop policy if exists "inq_manage_update" on public.inquiries;
drop policy if exists "inq_delete_owner" on public.inquiries;
create policy "inq_manage_select" on public.inquiries for select
  using (can_manage(center_id));
create policy "inq_manage_insert" on public.inquiries for insert
  with check (can_manage(center_id));
create policy "inq_manage_update" on public.inquiries for update
  using (can_manage(center_id)) with check (can_manage(center_id));
create policy "inq_delete_owner" on public.inquiries for delete
  using (is_owner());
-- ---- 묶음 ID 본문 끝 ----
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._hv_try(601, 'D1 송도 관리자가 자기 센터 숨긴 예약 완전 삭제 → 0줄', 'ok:0',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000e101'$q$);
select public._hv_try(602, 'D2 송도 관리자가 자기 센터 보이는 예약 완전 삭제 → 0줄', 'ok:0',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000e105'$q$);
select public._hv_try(603, 'D3 묶음 ID 뒤에도 송도 관리자 숨기기 그대로', 'ok:1',
  $q$update public.inquiries set hidden_at = now() where id = '00000000-0000-4000-8000-00000000e105' and hidden_at is null$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0001","role":"authenticated"}', true);
set local role authenticated;
select public._hv_try(604, 'D4 총괄 관리자가 숨긴 예약 완전 삭제', 'ok:1',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000e101'$q$);
select public._hv_try(605, 'D5 총괄 관리자가 보이는 예약 완전 삭제(삭제 요청 즉시 파기)', 'ok:1',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000e106'$q$);
reset role;
select set_config('request.jwt.claims', '', true);
select public._hv_check(606, 'D6 inquiry.delete 2줄(총괄) · 막힌 완전 삭제는 기록 없음',
  (select count(*) = 2 from public._hv_new where action = 'inquiry.delete' and actor_role = 'owner')
  and not exists (select 1 from public._hv_new where action = 'inquiry.delete' and actor_role = 'manager')
  and exists (select 1 from public._hv_new where action = 'inquiry.delete' and target_id = '00000000-0000-4000-8000-00000000e101' and summary = '예약(진단 테스트) 삭제'));

-- ===== 7xx 되돌림 · 다시 적용 =====
-- ---- 되돌림 HV 본문 시작 ----
drop trigger if exists inquiries_hidden_stamp on public.inquiries;
drop function if exists public.inquiries_hidden_stamp();
drop index if exists public.inquiries_visible_idx;
alter table public.inquiries drop column if exists hidden_by;
alter table public.inquiries drop column if exists hidden_at;
-- ---- 되돌림 HV 본문 끝 ----
select public._hv_check(701, 'R1 되돌림 뒤 칸 · 트리거 · 함수 · 색인 없음, 예약 줄은 그대로(지운 e101 · e106 빼고 6줄)',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inquiries' and column_name in ('hidden_at', 'hidden_by'))
  and not exists (select 1 from pg_trigger where tgname = 'inquiries_hidden_stamp')
  and not exists (select 1 from pg_proc where proname = 'inquiries_hidden_stamp')
  and not exists (select 1 from pg_indexes where indexname = 'inquiries_visible_idx')
  and (select count(*) = 5 from public.inquiries where id::text like '00000000-0000-4000-8000-00000000e1%'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._hv_try(702, 'R2 되돌림 뒤 상태 고치기 그대로', 'ok:1',
  $q$update public.inquiries set status = 'contacted' where id = '00000000-0000-4000-8000-00000000e102'$q$);
reset role;
select set_config('request.jwt.claims', '', true);
-- ---- 묶음 HV 본문 다시 시작 ----
do $hv$
declare
  v_bad int;
begin
  select count(*) into v_bad from information_schema.columns
   where table_schema = 'public' and table_name = 'inquiries'
     and ((column_name = 'hidden_at' and data_type <> 'timestamp with time zone')
       or (column_name = 'hidden_by' and data_type <> 'uuid'));
  if v_bad <> 0 then
    raise exception '예약 표의 숨김 칸(hidden_at · hidden_by) 모양이 저장소와 다릅니다(%칸). 아무것도 바꾸지 않고 멈춥니다.', v_bad
      using errcode = '55000';
  end if;
end
$hv$;
alter table public.inquiries add column if not exists hidden_at timestamptz;
alter table public.inquiries add column if not exists hidden_by uuid;
comment on column public.inquiries.hidden_at is '숨긴 시각(비면 보이는 예약). 예약함 기본 목록 · 건수에서 빠진다. DB 트리거 inquiries_hidden_stamp 가 적는다(묶음 HV)';
comment on column public.inquiries.hidden_by is '숨긴 관리자 id(외래 키 없음). DB 트리거 inquiries_hidden_stamp 가 auth.uid() 로 적는다(묶음 HV)';

create or replace function public.inquiries_hidden_stamp() returns trigger
language plpgsql set search_path = public as $hv$
begin
  if tg_op = 'INSERT' then
    new.hidden_at := null;
    new.hidden_by := null;
  elsif new.hidden_at is null then
    new.hidden_by := null;
  elsif old.hidden_at is null then
    new.hidden_at := now();
    new.hidden_by := auth.uid();
  else
    new.hidden_at := old.hidden_at;
    new.hidden_by := old.hidden_by;
  end if;
  return new;
end
$hv$;
revoke all on function public.inquiries_hidden_stamp() from public, anon, authenticated, service_role;
drop trigger if exists inquiries_hidden_stamp on public.inquiries;
create trigger inquiries_hidden_stamp before insert or update on public.inquiries
  for each row execute function public.inquiries_hidden_stamp();
create index if not exists inquiries_visible_idx on public.inquiries (center_id, created_at desc) where hidden_at is null;
-- ---- 묶음 HV 본문 다시 끝 ----
-- ---- 묶음 HV 본문 마지막 시작 ----
do $hv$
declare
  v_bad int;
begin
  select count(*) into v_bad from information_schema.columns
   where table_schema = 'public' and table_name = 'inquiries'
     and ((column_name = 'hidden_at' and data_type <> 'timestamp with time zone')
       or (column_name = 'hidden_by' and data_type <> 'uuid'));
  if v_bad <> 0 then
    raise exception '예약 표의 숨김 칸(hidden_at · hidden_by) 모양이 저장소와 다릅니다(%칸). 아무것도 바꾸지 않고 멈춥니다.', v_bad
      using errcode = '55000';
  end if;
end
$hv$;
alter table public.inquiries add column if not exists hidden_at timestamptz;
alter table public.inquiries add column if not exists hidden_by uuid;
comment on column public.inquiries.hidden_at is '숨긴 시각(비면 보이는 예약). 예약함 기본 목록 · 건수에서 빠진다. DB 트리거 inquiries_hidden_stamp 가 적는다(묶음 HV)';
comment on column public.inquiries.hidden_by is '숨긴 관리자 id(외래 키 없음). DB 트리거 inquiries_hidden_stamp 가 auth.uid() 로 적는다(묶음 HV)';

create or replace function public.inquiries_hidden_stamp() returns trigger
language plpgsql set search_path = public as $hv$
begin
  if tg_op = 'INSERT' then
    new.hidden_at := null;
    new.hidden_by := null;
  elsif new.hidden_at is null then
    new.hidden_by := null;
  elsif old.hidden_at is null then
    new.hidden_at := now();
    new.hidden_by := auth.uid();
  else
    new.hidden_at := old.hidden_at;
    new.hidden_by := old.hidden_by;
  end if;
  return new;
end
$hv$;
revoke all on function public.inquiries_hidden_stamp() from public, anon, authenticated, service_role;
drop trigger if exists inquiries_hidden_stamp on public.inquiries;
create trigger inquiries_hidden_stamp before insert or update on public.inquiries
  for each row execute function public.inquiries_hidden_stamp();
create index if not exists inquiries_visible_idx on public.inquiries (center_id, created_at desc) where hidden_at is null;
-- ---- 묶음 HV 본문 마지막 끝 ----
select public._hv_check(703, 'A1 다시 적용 두 번 뒤: 칸 둘 · 트리거 하나 · 색인 하나, 모두 보이는 채',
  (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'inquiries' and column_name in ('hidden_at', 'hidden_by'))
  and (select count(*) = 1 from pg_trigger where tgname = 'inquiries_hidden_stamp')
  and (select count(*) = 1 from pg_indexes where indexname = 'inquiries_visible_idx')
  and not exists (select 1 from public.inquiries where hidden_at is not null));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._hv_try(704, 'A2 다시 적용 뒤 송도 관리자 숨기기', 'ok:1',
  $q$update public.inquiries set hidden_at = now() where id = '00000000-0000-4000-8000-00000000e102' and hidden_at is null$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 8xx 다른 모양이면 멈춤(hidden_at 이 글자 칸인 DB) =====
alter table public.inquiries drop column hidden_at cascade;
alter table public.inquiries add column hidden_at text;
select public._hv_try(801, 'S1 숨김 칸 모양이 다르면 묶음 HV 의 확인 블록이 55000 으로 멈춤(바꾸지 않음)', 'fail:55000', $q$do $hv$
declare
  v_bad int;
begin
  select count(*) into v_bad from information_schema.columns
   where table_schema = 'public' and table_name = 'inquiries'
     and ((column_name = 'hidden_at' and data_type <> 'timestamp with time zone')
       or (column_name = 'hidden_by' and data_type <> 'uuid'));
  if v_bad <> 0 then
    raise exception '예약 표의 숨김 칸(hidden_at · hidden_by) 모양이 저장소와 다릅니다(%칸). 아무것도 바꾸지 않고 멈춥니다.', v_bad
      using errcode = '55000';
  end if;
end
$hv$$q$);

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._hv_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._hv_result where got <> expected;
  raise exception E'INQUIRIES_HIDE_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
