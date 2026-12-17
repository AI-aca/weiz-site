-- =====================================================================
-- 묶음 ID(예약 지우기를 총괄 관리자만으로 — supabase/inquiries-delete.sql) 시험. ** 운영 DB 2026-12-18 03:38 적용 전에 돌린 시험(적용 뒤에 돌리면 적용 전 모양을 보는 번호가 어긋난다) **
--   supabase/inquiries-delete.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(정책 · 줄 · 계정 · 활동 로그).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 ID 도 이 거래 안에서만 적용한다(본문은 supabase/inquiries-delete.sql 의 "묶음 ID 본문" · "되돌림 ID 본문"과 글자 그대로 같다 —
--     supabase/tests/inquiries-delete-sql.test.mjs 가 확인).
--   * 가짜 계정 4개(이메일 @example.invalid, id …000000id0001~0004)와 시험 도구(표 public._id_result · _id_before · _id_base, 함수 public._id_try · _id_check),
--     가짜 예약 줄([가짜] 이름 · 가짜 번호)은 거래 안에서만 존재한다.
-- 실행 대상: 묶음 GA(google-auth.sql — admins.is_active) · 묶음 AL(audit-logs.sql — 활동 로그)이 적용된 DB(운영 DB 는 둘 다 적용됨).
-- 실행(승인 뒤에만):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/inquiries-delete-test.sql
-- 결과: 오류 문구 "INQUIRIES_DELETE_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 적용 전(지금 정책 inq_manage) · 2xx 적용 뒤 정책 모양 · 3xx 적용 뒤 넣기 · 읽기 · 고치기 그대로 · 4xx 적용 뒤 지우기 ·
--       5xx 활동 로그 · 외래 키 · 6xx 되돌림 · 7xx 다시 적용 · 8xx 다른 모양이면 멈춤
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._id_result (seq int, label text, expected text, got text);
grant select, insert on public._id_result to anon, authenticated, service_role;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>' 를 남긴다
create function public._id_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._id_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._id_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
create function public._id_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._id_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._id_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._id_check(int, text, boolean) to anon, authenticated, service_role;

-- 적용 전 정책 모양(되돌림 뒤 같아야 한다)
create table public._id_before as
  select policyname::text, cmd, roles::text as roles, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'inquiries';

-- ===== 가짜 계정 =====
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000d0001', 'id-owner@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000d0002', 'id-songdo@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000d0003', 'id-cheongna@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000d0004', 'id-off@example.invalid',      'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id, is_active) values
  ('00000000-0000-4000-8000-0000000d0001', '[가짜] 시험 총괄',      'owner',   null,       true),
  ('00000000-0000-4000-8000-0000000d0002', '[가짜] 송도 관리자',    'manager', 'songdo',   true),
  ('00000000-0000-4000-8000-0000000d0003', '[가짜] 청라 관리자',    'manager', 'cheongna', true),
  ('00000000-0000-4000-8000-0000000d0004', '[가짜] 꺼진 총괄',      'owner',   null,       false);

-- 가짜 예약(방문자 접수와 같은 길 — anon 넣기)
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
insert into public.inquiries (id, center_id, kind, subject, student_name, parent_phone, privacy_agreed) values
  ('00000000-0000-4000-8000-00000000d101', 'songdo',   'test',    'math',    '[가짜]홍길동', '01012345678', true),
  ('00000000-0000-4000-8000-00000000d102', 'songdo',   'consult', 'science', '[가짜]김하나', '01098765432', true),
  ('00000000-0000-4000-8000-00000000d103', 'songdo',   'test',    'both',    '[가짜]이두리', '01055556666', true),
  ('00000000-0000-4000-8000-00000000d104', 'cheongna', 'test',    'math',    '[가짜]박세나', '01077778888', true),
  ('00000000-0000-4000-8000-00000000d105', 'songdo',   'test',    'math',    '[가짜]최네모', '01011112222', true),
  ('00000000-0000-4000-8000-00000000d106', 'songdo',   'test',    'math',    '[가짜]정다섯', '01033334444', true);
reset role;
select set_config('request.jwt.claims', '', true);
update public.inquiries set admin_memo = '[가짜] 010-9999-8888 어머니 통화' where id = '00000000-0000-4000-8000-00000000d101';

-- 활동 로그 기준(이미 쌓인 DB 에서도 늘어난 만큼만 본다)
create table public._id_base as select coalesce(max(id), 0) as max_id from public.audit_logs;
create view public._id_new as select l.* from public.audit_logs l where l.id > (select max_id from public._id_base);

-- ===== 1xx 적용 전(지금 정책 inq_manage — 센터 관리자도 자기 센터 지우기 허용) =====
select public._id_check(101, 'B1 적용 전 정책: inq_insert · inq_manage(ALL, can_manage) 둘',
  (select count(*) = 2 from public._id_before)
  and exists (select 1 from public._id_before where policyname = 'inq_manage' and cmd = 'ALL' and qual = 'can_manage(center_id)'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000d0002","role":"authenticated"}', true);
set local role authenticated;
select public._id_try(102, 'B2 적용 전: 송도 관리자가 자기 센터 예약 지우기 → 지워짐(이 묶음이 막을 것)', 'ok:1',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d106'$q$);
select public._id_try(103, 'B3 적용 전: 송도 관리자가 청라 예약 지우기 → 0줄', 'ok:0',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d104'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 묶음 ID 적용(거래 안에서만) =====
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

-- 적용 뒤 정책 모양(다시 적용 뒤 같아야 한다)
create table public._id_after as
  select policyname::text, cmd, roles::text as roles, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'inquiries';

-- ===== 2xx 적용 뒤 정책 모양 =====
select public._id_check(201, 'P1 정책 다섯: inq_insert 그대로 + 읽기 · 넣기 · 고치기(can_manage) + 지우기(is_owner), inq_manage 없음',
  (select count(*) = 5 from public._id_after)
  and not exists (select 1 from public._id_after where policyname = 'inq_manage')
  and exists (select 1 from public._id_after a, public._id_before b where a.policyname = 'inq_insert' and b.policyname = 'inq_insert'
                and a.cmd = b.cmd and a.roles = b.roles and a.qual is not distinct from b.qual and a.with_check = b.with_check)
  and exists (select 1 from public._id_after where policyname = 'inq_manage_select' and cmd = 'SELECT' and roles = '{public}' and qual = 'can_manage(center_id)' and with_check is null)
  and exists (select 1 from public._id_after where policyname = 'inq_manage_insert' and cmd = 'INSERT' and roles = '{public}' and qual is null and with_check = 'can_manage(center_id)')
  and exists (select 1 from public._id_after where policyname = 'inq_manage_update' and cmd = 'UPDATE' and roles = '{public}' and qual = 'can_manage(center_id)' and with_check = 'can_manage(center_id)')
  and exists (select 1 from public._id_after where policyname = 'inq_delete_owner' and cmd = 'DELETE' and roles = '{public}' and qual = 'is_owner()' and with_check is null));
select public._id_check(202, 'P2 표 권한 그대로(anon 넣기만 · authenticated 읽기/넣기/고치기/지우기)',
  has_table_privilege('anon', 'public.inquiries', 'insert')
  and not has_table_privilege('anon', 'public.inquiries', 'select')
  and not has_table_privilege('anon', 'public.inquiries', 'delete')
  and has_table_privilege('authenticated', 'public.inquiries', 'select,insert,update,delete')
  and (select relrowsecurity from pg_class where oid = 'public.inquiries'::regclass));

-- ===== 3xx 적용 뒤 넣기 · 읽기 · 고치기 그대로 =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._id_try(301, 'K1 방문자 예약 접수 그대로', 'ok:1',
  $q$insert into public.inquiries (center_id, kind, subject, student_name, parent_phone, privacy_agreed) values ('songdo', 'test', 'math', '[가짜]방문자', '01000000000', true)$q$);
select public._id_try(302, 'K2 방문자 읽기 · 지우기는 표 권한 없음(42501) 그대로', 'fail:42501',
  $q$delete from public.inquiries where center_id = 'songdo'$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000d0002","role":"authenticated"}', true);
set local role authenticated;
select public._id_check(303, 'K3 송도 관리자 읽기: 자기 센터 줄만(청라 줄 안 보임)',
  (select count(*) from public.inquiries where id::text like '00000000-0000-4000-8000-00000000d1%') = 4
  and not exists (select 1 from public.inquiries where center_id = 'cheongna' and id = '00000000-0000-4000-8000-00000000d104'));
select public._id_try(304, 'K4 송도 관리자 상태 고치기(자기 센터)', 'ok:1',
  $q$update public.inquiries set status = 'contacted' where id = '00000000-0000-4000-8000-00000000d102'$q$);
select public._id_try(305, 'K5 송도 관리자 메모 고치기(자기 센터)', 'ok:1',
  $q$update public.inquiries set admin_memo = '[가짜] 메모' where id = '00000000-0000-4000-8000-00000000d102'$q$);
select public._id_try(306, 'K6 송도 관리자가 청라 예약 고치기 → 0줄', 'ok:0',
  $q$update public.inquiries set status = 'contacted' where id = '00000000-0000-4000-8000-00000000d104'$q$);
select public._id_try(307, 'K7 송도 관리자 관리자 입력(자기 센터 넣기)', 'ok:1',
  $q$insert into public.inquiries (center_id, kind, subject, student_name, parent_phone, privacy_agreed, status, admin_memo) values ('songdo', 'consult', 'math', '[가짜]전화예약', '01000000001', true, 'contacted', '[가짜] 전화로 받음')$q$);
select public._id_try(308, 'K8 송도 관리자가 청라로 넣기 → 정책 거절', 'fail:42501',
  $q$insert into public.inquiries (center_id, kind, subject, student_name, parent_phone, privacy_agreed, status, admin_memo) values ('cheongna', 'consult', 'math', '[가짜]다른센터', '01000000002', true, 'contacted', '[가짜]')$q$);
select public._id_try(309, 'K9 송도 관리자가 고치며 청라로 옮기기 → 정책 거절', 'fail:42501',
  $q$update public.inquiries set center_id = 'cheongna' where id = '00000000-0000-4000-8000-00000000d102'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 4xx 적용 뒤 지우기 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000d0002","role":"authenticated"}', true);
set local role authenticated;
select public._id_try(401, 'D1 송도 관리자가 자기 센터 예약 지우기 → 0줄(오류 없이 막힘)', 'ok:0',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d103'$q$);
select public._id_check(402, 'D2 송도 관리자에게 그 줄이 아직 보인다(화면은 0줄 + 다시 읽힘 = 권한 밖)',
  exists (select 1 from public.inquiries where id = '00000000-0000-4000-8000-00000000d103'));
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000d0004","role":"authenticated"}', true);
set local role authenticated;
select public._id_try(403, 'D3 꺼진 총괄 계정 지우기 → 0줄', 'ok:0',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d103'$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000d0001","role":"authenticated"}', true);
set local role authenticated;
select public._id_try(404, 'D4 총괄 관리자가 송도 예약 지우기(메모 · 연락처 있는 줄)', 'ok:1',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d101'$q$);
select public._id_try(405, 'D5 총괄 관리자가 청라 예약 지우기', 'ok:1',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d104'$q$);
select public._id_try(406, 'D6 이미 지운 줄 다시 지우기 → 0줄', 'ok:0',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d101'$q$);
select public._id_check(407, 'D7 이미 지운 줄은 다시 읽어도 없다(화면은 0줄 + 없음 = 이미 지워짐)',
  not exists (select 1 from public.inquiries where id = '00000000-0000-4000-8000-00000000d101'));
reset role;
select set_config('request.jwt.claims', '', true);
select public._id_check(408, 'D8 남은 줄: 송도 d102 · d103 · d105 (d101 · d104 지움, d106 은 적용 전 B2 에서 지움)',
  (select array_agg(right(id::text, 4) order by id) from public.inquiries where id::text like '00000000-0000-4000-8000-00000000d1%') = array['d102', 'd103', 'd105']);

-- ===== 5xx 활동 로그 · 외래 키 =====
select public._id_check(501, 'L1 inquiry.delete: 총괄 지우기 2줄 · 요약 "예약(종류) 삭제" · 대상 · 센터 · 역할',
  (select count(*) = 2 from public._id_new where action = 'inquiry.delete' and actor_role = 'owner' and actor_name = '[가짜] 시험 총괄')
  and exists (select 1 from public._id_new where action = 'inquiry.delete' and target_type = 'inquiries'
                and target_id = '00000000-0000-4000-8000-00000000d101' and center_id = 'songdo' and category = 'inquiry'
                and summary = '예약(진단 테스트) 삭제' and meta = '{"kind": "test"}'::jsonb)
  and exists (select 1 from public._id_new where action = 'inquiry.delete' and target_id = '00000000-0000-4000-8000-00000000d104' and center_id = 'cheongna'));
select public._id_check(502, 'L2 막힌 지우기(0줄)는 기록 없음 · 적용 전 B2(관리자 지우기)는 manager 로 1줄',
  (select count(*) = 3 from public._id_new where action = 'inquiry.delete')
  and exists (select 1 from public._id_new where action = 'inquiry.delete' and actor_role = 'manager' and target_id = '00000000-0000-4000-8000-00000000d106')
  and not exists (select 1 from public._id_new where action = 'inquiry.delete' and target_id = '00000000-0000-4000-8000-00000000d103'));
select public._id_check(503, 'L3 예약 기록 어디에도 이름 · 연락처 · 메모 원문 없음',
  (select count(*) = 0 from public._id_new where category = 'inquiry'
     and (actor_name || summary || meta::text) ~ '(홍길동|김하나|박세나|정다섯|이두리|5678|8888|9999|7777|3333|통화|어머니|010-)'));
select public._id_check(504, 'L4 예약을 가리키는 외래 키 없음(지워도 다른 표가 함께 지워지거나 막히지 않음)',
  not exists (select 1 from pg_constraint where contype = 'f' and confrelid = 'public.inquiries'::regclass));
select public._id_check(505, 'L5 예약이 가리키는 쪽(events)은 외래 키만 — 예약을 지워도 설명회는 남는다',
  (select count(*) = 1 from pg_constraint where contype = 'f' and conrelid = 'public.inquiries'::regclass and confrelid = 'public.events'::regclass));

-- ===== 6xx 되돌림 =====
-- ---- 되돌림 ID 본문 시작 ----
drop policy if exists "inq_delete_owner" on public.inquiries;
drop policy if exists "inq_manage_update" on public.inquiries;
drop policy if exists "inq_manage_insert" on public.inquiries;
drop policy if exists "inq_manage_select" on public.inquiries;
drop policy if exists "inq_manage" on public.inquiries;
create policy "inq_manage" on public.inquiries for all
  using (can_manage(center_id)) with check (can_manage(center_id));
-- ---- 되돌림 ID 본문 끝 ----
select public._id_check(601, 'R1 되돌림 뒤 정책이 적용 전과 같다(inq_insert · inq_manage)',
  (select count(*) from (
     (select policyname::text, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'inquiries'
      except select * from public._id_before)
     union all
     (select * from public._id_before
      except select policyname::text, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'inquiries')) d) = 0);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000d0002","role":"authenticated"}', true);
set local role authenticated;
select public._id_try(602, 'R2 되돌림 뒤: 송도 관리자가 자기 센터 예약을 다시 지울 수 있다', 'ok:1',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d105'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 7xx 다시 적용(두 번 — 되돌린 모양에서 · 이미 적용한 모양에서) =====
-- ---- 묶음 ID 본문 다시 시작 ----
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
-- ---- 묶음 ID 본문 다시 끝 ----
-- ---- 묶음 ID 본문 마지막 시작 ----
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
-- ---- 묶음 ID 본문 마지막 끝 ----
select public._id_check(701, 'A1 다시 적용(되돌린 모양 → 적용 → 또 적용) 뒤 정책이 처음 적용 뒤와 같다',
  (select count(*) from (
     (select policyname::text, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'inquiries'
      except select * from public._id_after)
     union all
     (select * from public._id_after
      except select policyname::text, cmd, roles::text, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'inquiries')) d) = 0);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000d0002","role":"authenticated"}', true);
set local role authenticated;
select public._id_try(702, 'A2 다시 적용 뒤: 송도 관리자 지우기 0줄', 'ok:0',
  $q$delete from public.inquiries where id = '00000000-0000-4000-8000-00000000d103'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 8xx 다른 모양이면 멈춤(정책을 하나 더 둔 DB) =====
create policy "inq_extra_test" on public.inquiries for select using (false);
select public._id_try(801, 'S1 모르는 정책이 있으면 묶음 ID 의 확인 블록이 55000 으로 멈춤(바꾸지 않음)', 'fail:55000', $q$do $id$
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
$id$$q$);
drop policy "inq_extra_test" on public.inquiries;

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._id_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._id_result where got <> expected;
  raise exception E'INQUIRIES_DELETE_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
