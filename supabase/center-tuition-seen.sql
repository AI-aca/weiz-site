-- =====================================================================
-- 묶음 TS — 교습비 표를 고칠 때 읽은 시각(updated_at)을 꼭 함께 보내게 한다(총괄 지시 2026-12-25).
--
-- ** 운영 DB 적용됨 — 2026-12-28, 원장님 승인 뒤 총괄 적용. 적용 뒤 확인(읽기 전용): 트리거 center_tuition_a_seen · center_tuition_b_need 있음, applied-check.sql 에서 4/4. **
--   전제: center-tuition.sql(묶음 TU, 운영 2026-12-25 적용).
--
-- 왜: 묶음 TU 의 트리거는 "보낸 updated_at 이 지금 것과 다르면" 거절한다(PT409). 시각을 아예 보내지 않으면 트리거에는 지금 값 그대로 보여서
--   그 사이 다른 사람이 고친 것을 모른 채 덮어쓴다. 관리자 화면은 늘 시각을 보내므로 화면에서는 일어나지 않는다 — 화면을 거치지 않고 저장할 때만이다.
-- 만드는 것
--   TS-1 함수 center_tuition_seen() 과 트리거 둘. center_tuition_a_seen 은 고치는 문장에 updated_at 이 적혀 있을 때만 돌아 표시를 남기고,
--        center_tuition_b_need 는 표시가 없으면 거절한다(PT428 = HTTP 428). 이름 차례(a → b → guard)대로 돌아 시각을 견주는 것은 지금처럼 묶음 TU 가 한다.
--        로그인한 계정(authenticated)만 본다. SQL Editor 에서 고칠 때는 전처럼 시각 없이 된다.
-- 바꾸지 않는 것: 표 · 자료 · 정책 · 권한 · 묶음 TU 의 함수. 넣기(insert)도 그대로다.
--
-- 사용법: SQL Editor 에 통째로 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
--   center-tuition.sql 을 다시 실행해도 이 묶음은 그대로 남는다. 표를 지우는 center-tuition-revert.sql 을 쓸 때는 center-tuition-seen-revert.sql 을 먼저 돌린다.
-- 되돌리기: supabase/center-tuition-seen-revert.sql
-- 시험: node --test supabase/tests/center-tuition-pglite.test.mjs
-- 적용 뒤 확인(읽기 전용): select tgname from pg_trigger where tgrelid = 'public.center_tuition'::regclass and tgname in ('center_tuition_a_seen', 'center_tuition_b_need');
--     → 두 줄
-- =====================================================================
begin;
set local lock_timeout = '5s';

create or replace function public.center_tuition_seen() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $ts$
begin
  if tg_argv[0] = 'mark' then
    perform set_config('weiz.tuition_seen', old.center_id, true);
    return new;
  end if;
  if current_user = 'authenticated' and coalesce(current_setting('weiz.tuition_seen', true), '') <> old.center_id then
    raise exception '화면에서 읽은 시각(updated_at)을 함께 보내야 교습비를 고칠 수 있습니다.' using errcode = 'PT428';
  end if;
  perform set_config('weiz.tuition_seen', '', true);
  return new;
end
$ts$;
revoke all on function public.center_tuition_seen() from public, anon, authenticated, service_role;

drop trigger if exists center_tuition_a_seen on public.center_tuition;
create trigger center_tuition_a_seen before update of updated_at on public.center_tuition
  for each row execute function public.center_tuition_seen('mark');
drop trigger if exists center_tuition_b_need on public.center_tuition;
create trigger center_tuition_b_need before update on public.center_tuition
  for each row execute function public.center_tuition_seen('need');

commit;
