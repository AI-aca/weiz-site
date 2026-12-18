-- =====================================================================
-- 묶음 ER 되돌림 — supabase/edit-requests.sql 을 되돌린다.
--
-- ** 운영 DB 에서 실행하지 않았다(묶음 ER 은 2026-12-18 운영 DB 적용됨 — 되돌릴 때만 쓴다). **
--   되돌리면: 수정 요청 표 · 함수 여섯이 없어진다. 공개 글 · 일정 · 활동 로그는 그대로다(이미 반영된 고침과 남은 기록은 남는다).
--   화면은 표가 없음을 보고 묶음 전처럼 움직인다(센터 관리자에게 공개 글은 [내리기]만).
--   남은 수정 요청(수정 요청 중 · 돌려보냄)이 한 건이라도 있으면 아무것도 바꾸지 않고 55000 으로 멈춘다 —
--   먼저 총괄이 반영하거나 돌려보내고, 센터 관리자가 거둔다(select count(*) from public.post_edit_requests;).
--   (요청 내용을 버려도 된다고 정했으면 그때만: delete from public.post_edit_requests; 뒤에 이 파일을 실행한다.)
--   사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다(표가 없으면 확인을 건너뛴다).
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 되돌림 ER 본문 시작 ----
do $r$
declare
  v_left boolean := false;
begin
  -- 표가 없으면(이미 되돌림) 건너뛴다. 표 이름을 글자로 넘겨 표가 없을 때도 이 블록이 읽히게 한다
  if to_regclass('public.post_edit_requests') is not null then
    execute 'select exists (select 1 from public.post_edit_requests)' into v_left;
  end if;
  if v_left then
    raise exception '남은 수정 요청이 있어 되돌리지 않았습니다. 먼저 반영하거나 돌려보낸 뒤 거두세요.' using errcode = '55000';
  end if;
end
$r$;

drop function if exists public.post_edit_request_apply(bigint, timestamptz, timestamptz, timestamptz, boolean);
drop function if exists public.post_edit_request_apply(bigint, timestamptz);
drop function if exists public.post_edit_request_return(bigint, text, timestamptz);
drop function if exists public.post_edit_request_withdraw(bigint, timestamptz);
drop function if exists public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz);
drop function if exists public.post_edit_event_changes(jsonb, jsonb);
drop function if exists public.post_edit_post_changes(jsonb, jsonb);
drop function if exists public.post_edit_guard(jsonb, jsonb, jsonb, text);
drop table if exists public.post_edit_requests;
-- ---- 되돌림 ER 본문 끝 ----

commit;
notify pgrst, 'reload schema';
