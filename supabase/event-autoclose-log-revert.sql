-- =====================================================================
-- 묶음 AC 되돌리기 — supabase/event-autoclose-log.sql 이 만든 트리거와 함수를 지운다.
-- ** 묶음 AC 는 운영 DB 에 적용됨(2026-12-28). 이 파일은 되돌릴 때만 쓴다. **
--   지운 뒤에는 방문자 신청으로 찬 자동 마감이 활동 로그에 남지 않는다. 이미 남은 기록과 자동 마감 자체는 그대로다. 다시 실행해도 안전하다.
-- 시험: node --test supabase/tests/event-autoclose-log-pglite.test.mjs(적용 → 되돌림 → 다시 적용)
-- =====================================================================
begin;
set local lock_timeout = '5s';

drop trigger if exists audit_event_autoclose on public.events;
drop function if exists public.audit_event_autoclose();
drop function if exists public.audit_by_admin();

commit;
