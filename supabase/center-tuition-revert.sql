-- =====================================================================
-- 묶음 TU 되돌리기 — supabase/center-tuition.sql 이 만든 것을 지운다.
-- ** 묶음 TU 는 운영 DB 에 적용됨(2026-12-25). 돌리기 전에 고친 값을 옮겨 두고, 묶음 TS(center-tuition-seen.sql, 2026-12-28 적용됨)의 center-tuition-seen-revert.sql 을 먼저 돌린다. **
--   표가 없으면 정식 주소 배포가 멈춘다(scripts/build/db-required.mjs) — 되돌린 채 배포하려면 그 검사도 함께 고쳐야 한다.
--   지우는 것: 표 center_tuition(관리자가 고친 교습비 값과 바로 앞 판이 함께 사라진다) · 함수 center_tuition_private(text) · center_tuition_guard() · audit_center_tuition().
--   지운 뒤 사이트를 새로 올리면 방문자 화면은 저장소의 값(src/data/tuition.json)으로 돌아간다 — 그 사이 고친 값이 있으면 먼저 그 파일에 옮긴다.
--     고친 값 보기: select center_id, as_of, rows from public.center_tuition order by center_id;
--   활동 기록은 남는다. 다시 실행해도 안전하다.
-- 시험: node --test supabase/tests/center-tuition-pglite.test.mjs(적용 → 되돌림 → 다시 적용)
-- =====================================================================
begin;
set local lock_timeout = '5s';

drop table if exists public.center_tuition;
drop function if exists public.center_tuition_private(text);
drop function if exists public.center_tuition_guard();
drop function if exists public.audit_center_tuition();

commit;
