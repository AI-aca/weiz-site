-- =====================================================================
-- 묶음 HR 되돌림 — supabase/honor-roster-guard.sql 을 되돌린다.
--
-- ** 묶음 HR 은 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음). 이 파일은 HR 을 되돌릴 때만 쓴다. **
--   지우는 것: 트리거 posts_honor_roster_guard, 함수 posts_honor_roster_guard · honor_roster_problems · honor_roster_bad_score ·
--             honor_roster_bad_name · honor_roster_cells · honor_roster_trim. 표 · 자료는 바꾸지 않는다(지울 자료 없음).
--   사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 되돌림 HR 본문 시작 ----
drop trigger if exists posts_honor_roster_guard on public.posts;
drop function if exists public.posts_honor_roster_guard();
drop function if exists public.honor_roster_problems(text);
drop function if exists public.honor_roster_bad_score(text);
drop function if exists public.honor_roster_bad_name(text);
drop function if exists public.honor_roster_cells(text);
drop function if exists public.honor_roster_trim(text);
-- ---- 되돌림 HR 본문 끝 ----

commit;
