-- =====================================================================
-- 묶음 AC — 방문자 신청으로 정원이 차서 자동 마감된 일을 활동 로그에 한 줄 남긴다(총괄 지시 2026-12-25).
--
-- ** 운영 DB 적용됨 — 2026-12-28, 원장님 승인 뒤 총괄 적용. 적용 뒤 확인(읽기 전용): 트리거 audit_event_autoclose 있음, applied-check.sql 에서 5/5. **
--    넣지 않은 DB 에서는 지금 그대로다: 관리자가 한 일(직접 넣기 · 되살리기)로 찬 것만 활동 로그에 남고, 방문자 신청으로 찬 것은 남지 않는다. 화면 코드는 바꾸지 않는다.
--   전제: audit-logs.sql(audit_log_write()) · seats-export.sql(events.closed_reason). 다른 묶음은 있어도 없어도 된다.
--
-- 까닭: audit_row_change(묶음 AL)는 로그인한 관리자가 바꾼 것만 적는다(원장님 결정 2026-12-17 — 방문자 예약 접수는 적지 않음).
--   방문자가 마지막 자리를 채우면 일정이 저절로 닫히는데 그 일도 방문자 접속이라 빠진다.
-- 만드는 것
--   AC-1 함수 audit_event_autoclose() · audit_by_admin() · 트리거 events.audit_event_autoclose: 열린 일정이 "정원이 차서"(closed_reason = 'full') 닫혔고
--        그 접속이 관리자가 아닐 때만 event.autoclose 한 줄. 누가 = 시스템. 관리자가 한 일은 audit_row_change 가 이미 적으므로 두 번 적지 않는다.
--        적는 것: 일정 제목 · 센터 · 시각. 적지 않는 것: 신청한 사람(이름 · 연락처 · 예약 번호).
--        기록에 실패해도 방문자 예약은 그대로 접수된다(경고만 남긴다).
-- 바꾸지 않는 것: audit_row_change · 정원 규칙(묶음 SX) · 다른 표 · 정책 · 권한. 이미 지난 자동 마감은 거슬러 적지 않는다.
--
-- 사용법: SQL Editor 에 통째로 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
-- 되돌리기: supabase/event-autoclose-log-revert.sql(이미 남은 기록은 그대로)
-- 시험: node --test supabase/tests/event-autoclose-log-pglite.test.mjs
-- 적용 뒤 확인:
--   select tgname from pg_trigger where tgrelid = 'public.events'::regclass and tgname = 'audit_event_autoclose';   → 1줄
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- 지금 접속이 관리자인가(audit_row_change 와 같은 판정). 따로 둔 까닭: 묶음 MC 는 관리자 표와 센터를 함께 읽는 모르는 함수가 있으면 멈춘다
create or replace function public.audit_by_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $ac$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role', '') = 'authenticated'
     and exists (select 1 from public.admins a where a.id = auth.uid())
$ac$;
revoke all on function public.audit_by_admin() from public, anon, authenticated, service_role;

create or replace function public.audit_event_autoclose() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $ac$
begin
  -- 관리자가 한 일은 audit_row_change 가 적는다
  if public.audit_by_admin() then
    return null;
  end if;
  begin
    perform public.audit_log_write(null, 'event', 'event.autoclose', 'events', new.id::text, new.center_id,
      format('설명회·간담회 정원이 차서 자동 마감: %s', left(coalesce(new.title, ''), 60)),
      jsonb_build_object('fields', jsonb_build_array('closed_reason', 'is_closed')), 'system', null);
  exception when others then
    raise warning '자동 마감 기록 실패(%)', sqlstate;   -- 예약 접수는 막지 않는다
  end;
  return null;
end
$ac$;
revoke all on function public.audit_event_autoclose() from public, anon, authenticated, service_role;

drop trigger if exists audit_event_autoclose on public.events;
create trigger audit_event_autoclose after update on public.events
  for each row when (not old.is_closed and new.is_closed and new.closed_reason = 'full')
  execute function public.audit_event_autoclose();

commit;
