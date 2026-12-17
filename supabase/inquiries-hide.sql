-- =====================================================================
-- 묶음 HV — 예약(inquiries) 숨기기(Item 160 두 단계 중 1단계, 원장님 말씀 2026-12-18 00:45 "지우기(삭제) 하면 숨김처리로 안되나?").
--
-- ** 운영 DB 적용됨 — 2026-12-18 03:38(원장님 승인, 총괄 적용 — audit-logs.sql 다시 실행 → inquiries-hide.sql → inquiries-delete.sql 순서, 시험 셋 모두 mismatches=0, 적용 뒤 확인 통과). **
--   두 단계: ① 숨기기(이 묶음) — 센터 관리자(자기 센터) · 총괄 관리자. 예약함 기본 목록 · 건수 · 대시보드 "새 예약" 숫자에서 빠지고
--            DB 에는 그대로 남는다. [숨긴 예약 보기] → [다시 보이기]로 되돌린다.
--          ② 완전 삭제 — 총괄 관리자만(묶음 ID supabase/inquiries-delete.sql 이 DB 에서 막는다). 되돌릴 수 없다.
--   화면: src/lib/admin/inquiry-hide.ts · inquiry-delete.ts · submissions.ts. 이 묶음이 없는 DB(칸 없음)에서는 화면이 칸 없음 오류(42703 · PGRST204)를
--     알아보고 숨기기 단추와 [숨긴 예약 보기]를 감춘 채 지금처럼 모든 예약을 보인다(쉬운 말 한 줄 안내).
--   시험: supabase/tests/inquiries-hide-test.sql(이 묶음 본문 · 되돌림 본문 + 묶음 ID 본문 + 시험을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--   본문 같음 확인: supabase/tests/inquiries-hide-sql.test.mjs(이 파일 · 시험 SQL 의 본문이 글자 그대로 같은지).
--
-- 만드는 것
--   HV-1 칸 둘: hidden_at(숨긴 시각, 비면 보이는 예약) · hidden_by(숨긴 관리자 id — 외래 키 없음, 계정을 지워도 남음).
--   HV-2 트리거 inquiries_hidden_stamp(넣기 · 고치기 전): 시각과 사람은 DB 가 적는다 — 브라우저가 보낸 값을 믿지 않는다.
--     * 넣기: 두 칸을 비운다(방문자 접수 · 관리자 입력 모두 보이는 채로 들어온다).
--     * 보이는 예약을 숨김: hidden_at = now(), hidden_by = auth.uid()(SQL Editor 면 null).
--     * 다시 보이기(hidden_at 을 비움): hidden_by 도 비운다.
--     * 이미 숨긴 예약을 또 숨기거나 hidden_by 만 고치려 하면: 처음 숨긴 시각 · 사람을 그대로 둔다.
--   HV-3 색인 inquiries_visible_idx(센터 · 접수 최신순, 보이는 예약만) — 예약함 기본 목록 · 건수.
-- 누가 숨기나(정책은 바꾸지 않는다): 숨기기는 hidden_at 고치기다. 지금 고치기 정책(inq_manage — 묶음 ID 적용 뒤 inq_manage_update)이
--   can_manage(center_id) 라서 센터 관리자는 자기 센터 예약만, 총괄 관리자는 모든 예약을 숨기거나 다시 보인다. 다른 센터 예약은 0줄(오류 없이 막힘).
--   방문자(anon)는 고치기 정책이 없어 숨길 수 없다. 완전 삭제(지우기)는 이 묶음과 상관없이 묶음 ID 가 총괄 관리자만으로 좁힌다.
-- 활동 로그: audit-logs.sql 의 audit_row_change(2026-12-18 고침)가 숨기기는 inquiry.hide "예약(종류) 숨김", 다시 보이기는 inquiry.unhide
--   "예약(종류) 다시 보이기"로 한 줄씩 적는다(이름 · 연락처 · 메모 없음, meta 는 종류만). 완전 삭제는 inquiry.delete. 막힌 숨기기(0줄)는 적지 않는다.
--   ** 이 묶음보다 먼저 supabase/audit-logs.sql 을 한 번 더 실행한다(아래 적용 순서 3 — 다시 실행해도 안전, 칸이 없을 때는 새 줄이 걸리지 않음). **
--   하지 않으면 숨기기가 "예약(종류) 내용 수정"으로 적히고, 이 묶음의 시험(순서 4)도 H5xx(숨김 기록) 넷(501~504)이 불일치로 나온다.
-- 바꾸지 않는 것: 정책 · 표 권한(grant) · can_manage() · is_owner() · 방문자 접수 정책 inq_insert · 보관 기간 작업(inquiries-retention.sql —
--   숨긴 예약도 3년이 지나면 그대로 파기) · 설명회 신청 수(event-pair.ts applyCount — 숨겨도 신청 수에는 남는다, 취소만 뺀다).
--
-- 멈춤: hidden_at · hidden_by 칸이 이미 있는데 모양(timestamptz · uuid)이 다르면 아무것도 바꾸지 않고 55000 으로 멈춘다.
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다(add column if not exists · create or replace · drop trigger if exists).
-- 적용 순서(총괄 — docs/07 "예약 숨기기 · 완전 삭제 SQL 적용 순서"와 같다. [시험]은 저장하지 않고 [적용]만 운영을 바꾼다):
--   1. [시험] supabase/tests/inquiries-delete-test.sql  → "INQUIRIES_DELETE_TEST total=32 mismatches=0"
--   2. [시험] supabase/tests/audit-logs-test.sql        → "AUDIT_LOGS_TEST total=60 mismatches=0"
--   3. [적용] supabase/audit-logs.sql 다시 실행          (HV 칸이 아직 없어 기록은 지금과 같다)
--   4. [시험] supabase/tests/inquiries-hide-test.sql    → "INQUIRIES_HIDE_TEST total=42 mismatches=0"
--   5. [적용] supabase/inquiries-hide.sql              (이 파일)
--   6. [적용] supabase/inquiries-delete.sql
--   7. [확인] 아래 "적용 뒤 확인"과 inquiries-delete.sql 머리말의 확인(읽기 전용)
--   시험은 적용 전에만 돌린다 — 4 는 "적용 전" 모양(101 · 102 칸 없음, 203 정책 inq_insert · inq_manage)을 확인하므로 5 · 6 뒤에 돌리면 불일치가 난다.
--   어느 시험이든 mismatches 가 0 이 아니면 멈추고 다음 걸음으로 가지 않는다.
-- 적용 뒤 확인(읽기 전용):
--   select column_name, data_type from information_schema.columns where table_name = 'inquiries' and column_name like 'hidden%';  → 2줄
--   select tgname from pg_trigger where tgrelid = 'public.inquiries'::regclass and not tgisinternal order by 1;                   → inquiries_hidden_stamp 포함
--   select count(*) from public.inquiries where hidden_at is not null;                                                             → 적용 직후 0
-- 되돌리기(아래 "되돌림 HV 본문" — 주석을 벗겨 begin … commit 으로 실행). ** 숨긴 표시가 모두 사라진다(숨긴 예약이 다시 보인다). 예약 줄은 지우지 않는다. **
--   -- ---- 되돌림 HV 본문 시작 ----
--   drop trigger if exists inquiries_hidden_stamp on public.inquiries;
--   drop function if exists public.inquiries_hidden_stamp();
--   drop index if exists public.inquiries_visible_idx;
--   alter table public.inquiries drop column if exists hidden_by;
--   alter table public.inquiries drop column if exists hidden_at;
--   -- ---- 되돌림 HV 본문 끝 ----
-- 적용 뒤 schema.sql 의 inquiries 표에도 두 칸 · 트리거를 맞추는 후속 PR 을 낸다(지금은 운영 DB 와 같은 모양 그대로 둔다).
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
