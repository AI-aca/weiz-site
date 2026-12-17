-- =====================================================================
-- 묶음 ID — 예약(inquiries) 완전 삭제(지우기)를 총괄 관리자만으로 좁힌다(Item 160 두 단계 중 2단계 — 1단계 숨기기는 supabase/inquiries-hide.sql).
--
-- ** 운영 DB 적용됨 — 2026-12-18 03:38(원장님 승인, 총괄 적용 — audit-logs.sql 다시 실행 → inquiries-hide.sql → inquiries-delete.sql 순서, 시험 셋 모두 mismatches=0, 적용 뒤 확인 통과). 원장님 답 2026-12-18: 예약 지우기는 "총괄 관리자만", 00:45 "'진짜 지우기(완전 삭제)'는 관리자만". **
--   * 화면(src/lib/admin/inquiry-delete.ts INQUIRY_DELETE_RULE = 'owner')은 센터 관리자에게 [완전 삭제]를 보이지 않지만(센터 관리자는 [숨기기]만),
--     화면만 숨기는 것은 막은 것이 아니다 — 지금 정책 inq_manage(for all)는 센터 관리자에게도
--     자기 센터 예약 지우기를 허용한다(Data API 로 바로 DELETE 하면 지워진다).
--   * 적용 순서(묶음 HV 와 함께): docs/07 "예약 숨기기 · 완전 삭제 SQL 적용 순서". 이 묶음은 6번(HV 적용 뒤) — HV 시험(4번)이 적용 전 정책 이름을 보므로 그 앞에 적용하지 않는다.
--   * 적용 전 DB 에서도 화면은 정상 동작한다(총괄 관리자는 어느 쪽 정책에서도 지울 수 있고, 지운 줄 수로 결과를 가린다).
--   시험: supabase/tests/inquiries-delete-test.sql(이 묶음 본문 · 되돌림 본문 + 시험을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--   본문 같음 확인: supabase/tests/inquiries-delete-sql.test.mjs(이 파일 · 시험 SQL 의 본문이 글자 그대로 같은지).
--
-- 바꾸는 것: 정책 inq_manage(for all — 읽기 · 넣기 · 고치기 · 지우기 모두 can_manage(center_id)) 하나를 넷으로 나눈다.
--   inq_manage_select  읽기     using (can_manage(center_id))                                 ← 그대로
--   inq_manage_insert  넣기     with check (can_manage(center_id))                            ← 그대로
--   inq_manage_update  고치기   using (can_manage(center_id)) with check (can_manage(center_id)) ← 그대로
--   inq_delete_owner   지우기   using (is_owner())                                            ← 좁힘(센터 관리자 · 꺼진 총괄은 0줄)
--   역할(to)은 inq_manage 와 같이 적지 않는다(PUBLIC — anon 은 can_manage · is_owner 가 거짓이라 통과하지 못함).
-- 바꾸지 않는 것: 방문자 예약 접수 정책 inq_insert, 표 · 칸 · 제약 · 트리거 · 표 권한(grant), can_manage() · is_owner() 함수,
--   보관 기간 작업(inquiries-retention.sql — postgres 로 돌아 RLS 밖, 3년 지난 예약 파기 그대로).
-- 지울 때 함께 일어나는 일(2026-12-18 저장소 확인 · 시험 SQL 에서 확인):
--   * 예약을 가리키는 외래 키는 없다 — 다른 표의 줄이 함께 지워지거나 지우기가 막히지 않는다.
--   * 예약이 가리키는 설명회(event_id → events)는 그대로 남는다.
--   * 활동 로그(audit-logs.sql audit_row_change)가 inquiry.delete 한 줄을 적는다. 요약은 "예약(종류) 삭제", meta 는 종류(kind)만 —
--     학생 이름 · 학부모 연락처 · 문의 · 관리자 메모는 넣지 않는다.
--
-- 멈춤: 정책이 지금 저장소 모양(inq_insert + inq_manage)도, 이 묶음을 적용한 모양(inq_insert + 넷)도 아니면 아무것도 바꾸지 않고 55000 으로 멈춘다.
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다(이미 적용한 모양이면 같은 정책을 다시 만든다).
-- 적용 뒤 확인(읽기 전용):
--   select policyname, cmd, roles, qual, with_check from pg_policies where tablename = 'inquiries' order by 1;
--     → inq_delete_owner(DELETE, is_owner()) · inq_insert · inq_manage_insert · inq_manage_select · inq_manage_update, inq_manage 없음
-- 되돌리기(아래 "되돌림 ID 본문" — 주석을 벗겨 begin … commit 으로 실행. 정책 inq_manage 하나로 돌아간다).
--   -- ---- 되돌림 ID 본문 시작 ----
--   drop policy if exists "inq_delete_owner" on public.inquiries;
--   drop policy if exists "inq_manage_update" on public.inquiries;
--   drop policy if exists "inq_manage_insert" on public.inquiries;
--   drop policy if exists "inq_manage_select" on public.inquiries;
--   drop policy if exists "inq_manage" on public.inquiries;
--   create policy "inq_manage" on public.inquiries for all
--     using (can_manage(center_id)) with check (can_manage(center_id));
--   -- ---- 되돌림 ID 본문 끝 ----
-- 적용 뒤 schema.sql 의 inq_manage 줄도 이 묶음 모양으로 맞춘다(지금은 운영 DB 와 같은 inq_manage 그대로 둔다).
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
