-- =====================================================================
-- 예약(inquiries) 보관 기간 지키기: 접수 3년이 지난 예약을 하루 한 번 지운다.
--
-- ** 운영 DB 에 적용하지 않음(원장님 결정 2026-12-17). 이 파일은 아무 DB 에도 실행하지 않았고, 공개 날 할 일도 아니다. **
--    보관 문구는 "예약 접수일로부터 3년"(삭제 요청 시 즉시 파기) 그대로다. 3년이 지난 예약은 관리자가 직접 지우는 일로 남는다(자동 삭제 없음, 삭제 요청을 받으면 바로 지운다). 지우는 방법: 예약함 상세 맨 아래 [이 예약 지우기](확인 창 한 번 더, Item 160 — docs/08 예약함). 누가 지우는지는 원장님 답을 기다리는 중이라 화면 상수(src/lib/admin/inquiry-delete.ts INQUIRY_DELETE_RULE) 기본값 "총괄 관리자만"이다. 지금 DB 정책 inq_manage 는 센터 관리자에게도 자기 센터 지우기를 허용하므로, "총괄 관리자만"으로 정하면 지우기만 is_owner() 로 좁히는 supabase/inquiries-delete.sql(묶음 ID, 운영 DB 미적용)을 적용한다.
--    나중에 자동 삭제를 쓰기로 다시 정하면 그때 원장님 승인을 받아 이 파일을 쓴다(본문은 준비된 그대로).
-- 보관 기간 1년 → 3년 변경(원장님 확정 2026-12-17): 이 파일의 글자만 바꿨다.
--
-- 왜: 예약 동의 묶음과 개인정보처리방침이 "예약 접수일로부터 3년" 보관을 약속한다(src/lib/privacy.ts RETENTION_YEARS,
--     docs/11 2절). 기간이 지난 개인정보는 지체 없이 파기해야 한다(개인정보 보호법 제21조①).
--     아래 interval '3 year' 는 RETENTION_YEARS 와 같아야 한다(src/lib/__tests__/privacy.test.ts 가 본다).
--
-- 전제(총괄이 운영 DB 를 읽기 전용으로 조회, 2026-12-15 15:49): pg_cron 1.6.4 를 설치할 수 있으나 아직 설치되어 있지 않다.
--      운영 DB 의 inquiries 는 0건이다.
-- 사용법: SQL Editor 에 붙여넣고 Run(한 거래). 다시 실행해도 같은 결과(create or replace · 같은 이름 예약은 바뀜).
-- 바꾸지 않는 것: 표 · 칸 · 제약 · 트리거 · RLS 정책. inquiries 를 가리키는 외래키는 없다(지워도 다른 표가 막히지 않음).
--
-- 규칙
--   inquiries_purge_expired() → 지운 줄 수(integer)
--   * created_at 이 지금부터 3년보다 앞선 inquiries 줄을 지운다. created_at 이 비어 있는 줄은 건드리지 않는다.
--   * security definer(만든 사람 = postgres 권한)로 RLS 를 넘어 모든 센터의 줄을 지운다.
--     그래서 실행 권한은 PUBLIC · anon · authenticated 모두 회수한다(예약 작업과 SQL Editor 만 부른다).
--   * 하루 한 번 18:30 UTC(한국 시각 새벽 3시 30분)에 pg_cron 이 부른다. 작업 이름 'inquiries-retention'.
--
-- 적용 뒤 확인(읽기 전용):
--   select extname, extversion from pg_extension where extname = 'pg_cron';
--   select jobname, schedule, command, active from cron.job where jobname = 'inquiries-retention';
--   select proname, prosecdef, proacl from pg_proc where proname = 'inquiries_purge_expired';
--   select count(*) from public.inquiries where created_at < now() - interval '3 year';   -- 다음 날부터 0
--   select status, return_message, start_time from cron.job_run_details
--     where jobid = (select jobid from cron.job where jobname = 'inquiries-retention') order by start_time desc limit 5;
-- =====================================================================
begin;

create extension if not exists pg_cron with schema pg_catalog;

create or replace function public.inquiries_purge_expired() returns integer
  language plpgsql
  security definer
  set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  delete from public.inquiries
   where created_at < now() - interval '3 year';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.inquiries_purge_expired() from public, anon, authenticated;

select cron.schedule('inquiries-retention', '30 18 * * *', $$select public.inquiries_purge_expired()$$);

commit;

-- =====================================================================
-- 되돌리기(필요할 때만, 한 거래). 지운 예약은 되살릴 수 없다(Supabase 백업에서만).
--
-- begin;
-- select cron.unschedule('inquiries-retention');
-- drop function if exists public.inquiries_purge_expired();
-- -- pg_cron 을 다른 작업이 쓰지 않을 때만:
-- -- drop extension if exists pg_cron;
-- commit;
-- =====================================================================
