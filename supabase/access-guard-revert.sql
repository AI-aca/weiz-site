-- =====================================================================
-- 묶음 AG 되돌리기 — supabase/access-guard.sql 이 만든 트리거 둘 · 함수 둘을 지운다. 줄은 건드리지 않는다.
-- ** 운영 DB 미적용(묶음 AG 를 적용한 뒤에만 쓴다). ** 되돌리면 막던 일 셋이 다시 열린다. 다시 실행해도 안전하다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

drop trigger if exists inquiries_access_guard on public.inquiries;
drop function if exists public.inquiries_access_guard();
drop trigger if exists centers_access_guard on public.centers;
drop function if exists public.centers_access_guard();

commit;
