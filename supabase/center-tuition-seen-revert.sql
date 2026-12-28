-- =====================================================================
-- 묶음 TS 되돌리기 — supabase/center-tuition-seen.sql 이 만든 트리거 둘과 함수 하나를 지운다. 표와 자료는 그대로다.
-- ** 묶음 TS 는 운영 DB 에 적용됨(2026-12-28). 이 파일은 되돌릴 때만 쓴다. ** 다시 실행해도 안전하다.
-- 시험: node --test supabase/tests/center-tuition-pglite.test.mjs
-- =====================================================================
begin;
set local lock_timeout = '5s';

drop trigger if exists center_tuition_a_seen on public.center_tuition;
drop trigger if exists center_tuition_b_need on public.center_tuition;
drop function if exists public.center_tuition_seen();

commit;
