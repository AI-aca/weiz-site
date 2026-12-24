-- =====================================================================
-- 묶음 CD 되돌리기 — supabase/center-closed-days.sql 이 만든 것을 지운다.
-- ** 묶음 CD 는 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음). 이 파일은 CD 를 되돌릴 때만 쓴다. **
--   지우는 것: 트리거 inquiries_closed_day_guard · 함수 inquiries_closed_day_guard() · 제약 centers_closed_weekdays_check · 칸 centers.closed_weekdays.
--   고른 휴무 요일 값은 사라진다 — 화면은 칸이 없는 DB 에서 운영 요일 글(centers.hours)을 읽어 지금처럼 막는다(글은 건드리지 않음).
--   예약 줄은 건드리지 않는다. 다시 실행해도 안전하다.
-- 시험: node --test supabase/tests/center-closed-days-pglite.test.mjs(적용 → 되돌림 → 다시 적용)
-- =====================================================================
begin;
set local lock_timeout = '5s';

drop trigger if exists inquiries_closed_day_guard on public.inquiries;
drop function if exists public.inquiries_closed_day_guard();
alter table public.centers drop constraint if exists centers_closed_weekdays_check;
alter table public.centers drop column if exists closed_weekdays;

commit;
