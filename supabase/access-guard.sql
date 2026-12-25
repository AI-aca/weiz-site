-- =====================================================================
-- 묶음 AG — 센터 관리자 · 방문자가 화면을 거치지 않고(Data API) 할 수 있던 일 셋을 DB 에서 막는다.
--
-- ** 운영 DB 적용됨 — 2026-12-25, 원장님 승인 뒤 총괄 적용. 적용 뒤 읽기 전용 확인: 트리거 2개 있음, 적용 점검(applied-check.sql) 6/6. **
--   (2026-12-25 접근 규칙 점검에서 가짜 DB 로 직접 해 보고 찾음 — supabase/tests/access-matrix-pglite.test.mjs)
--
-- 막는 것
--   AG-1 센터(centers): 보이기(is_visible) · 표시 순서(sort_order) · 센터 이름(name) · 센터 코드(id)는 총괄 관리자만.
--        지금은 정책 centers_update 가 자기 센터 줄이면 모든 칸을 고치게 해, 센터 관리자가 자기 센터를 사이트에서 감추거나
--        (그 센터 예약 접수도 함께 멈춘다) 순서 · 이름을 바꿀 수 있다. 화면(센터 정보)에서는 총괄에게만 있는 칸이다.
--        주소 · 전화 · 운영시간 · 좌표 · 과목 · 법인 정보 · 휴무 요일은 지금처럼 센터 관리자도 고친다.
--   AG-2 예약(inquiries) 고치기: 다른 센터의 일정에 붙이기 금지. 지금은 넣기만 센터를 견주고(inquiries_event_guard) 고치기는 견주지 않아,
--        센터 관리자가 자기 예약을 다른 센터 설명회에 붙이면 그 설명회 자리(신청 수)를 차지한다.
--        묶음 IE(inquiry-admin-edit.sql)의 inquiries_event_move 도 일정을 바꿀 때 막는다. 이 묶음은 IE 를 적용하기 전에도 막고,
--        IE 를 적용한 뒤에는 "센터만 바꾸기"(두 센터를 맡은 관리자)까지 함께 막는다. 글은 IE 와 같다.
--   AG-3 예약 접수 시각(created_at): DB 가 적는다. 지금은 방문자가 넣을 때 · 센터 관리자가 고칠 때 마음대로 적을 수 있어
--        목록 차례 · 이번 달 건수 · 보관 기간이 틀어질 수 있다.
--
-- 바꾸지 않는 것: 정책 · 표 권한 · 칸 · 제약 · 있던 트리거와 함수. 이미 들어 있는 줄도 건드리지 않는다.
-- 누구에게 걸리나: Data API 로 들어온 요청(역할 anon · authenticated)만. SQL Editor · service_role(서버 함수) · 보관 기간 작업은 그대로.
-- 차례: 다른 묶음과 상관없이 아무 때나 적용할 수 있다(묶음 IE · CD · MC 를 먼저 하든 나중에 하든 같다). 화면 코드는 바뀌지 않는다.
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
-- 적용 뒤 확인(읽기 전용): select tgrelid::regclass, tgname from pg_trigger where tgname in ('centers_access_guard', 'inquiries_access_guard'); → 2줄
-- 되돌리기: supabase/access-guard-revert.sql
-- 시험: node --test supabase/tests/access-matrix-pglite.test.mjs
-- =====================================================================
begin;
set local lock_timeout = '5s';

create or replace function public.centers_access_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then return new; end if;
  if new.id is distinct from old.id or new.name is distinct from old.name
     or new.is_visible is distinct from old.is_visible or new.sort_order is distinct from old.sort_order then
    raise exception '센터 보이기 · 표시 순서 · 이름은 총괄 관리자만 바꿀 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.centers_access_guard() from public, anon, authenticated;

drop trigger if exists centers_access_guard on public.centers;
create trigger centers_access_guard before update on public.centers
  for each row execute function public.centers_access_guard();

create or replace function public.inquiries_access_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  v_center text;
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    return new;
  end if;
  new.created_at := old.created_at;
  if new.event_id is not null
     and (new.event_id is distinct from old.event_id or new.center_id is distinct from old.center_id) then
    -- 요청한 사람의 눈으로 읽는다: 다른 센터의 공개 전 일정은 보이지 않아 "없음"으로 막힌다
    select center_id into v_center from public.events where id = new.event_id;
    if not found then
      raise exception '옮길 수 없는 설명회입니다(공개되지 않았거나 없음).' using errcode = '42501';
    end if;
    if v_center is not null and v_center is distinct from new.center_id then
      raise exception '이 예약 센터의 설명회가 아닙니다.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.inquiries_access_guard() from public, anon, authenticated;

drop trigger if exists inquiries_access_guard on public.inquiries;
create trigger inquiries_access_guard before insert or update on public.inquiries
  for each row execute function public.inquiries_access_guard();

commit;
