-- =====================================================================
-- 묶음 IE 되돌림 — supabase/inquiry-admin-edit.sql 을 되돌린다.
--
-- ** 묶음 IE 는 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음). 이 파일은 IE 를 되돌릴 때만 쓴다. **
--   되돌리면: 관리자 함수 넷(inquiry_admin_ready · update · create · check)과 트리거 둘(inquiries_entry_stamp · inquiries_event_move)이 없어지고,
--   신청 가드(inquiries_event_guard)는 묶음 SX 본문(seats-export.sql SX-4) 글자 그대로 돌아간다. 칸 셋(entered_by · entered_by_name · privacy_method)도 지운다.
--   화면은 [예약 내용 고치기] · [직접 예약 넣기]를 다시 "준비 중"으로 막는다.
--   관리자가 직접 넣은 예약(entered_by 가 있거나 동의 방법이 구두 안내)이 한 건이라도 있으면 아무것도 바꾸지 않고 55000 으로 멈춘다 —
--   동의 받은 방법 기록을 지우지 않게(select count(*) from public.inquiries where entered_by is not null or privacy_method <> 'form';).
--   사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 되돌림 IE 본문 시작 ----
do $r$
declare
  v_left boolean := false;
begin
  -- 칸이 이미 없는 DB(두 번째 실행)에서도 돌게 칸이 있을 때만 센다
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inquiries' and column_name = 'privacy_method') then
    execute 'select exists (select 1 from public.inquiries where entered_by is not null or privacy_method <> ''form'')' into v_left;
  end if;
  if v_left then
    raise exception '관리자가 직접 넣은 예약이 남아 있어 되돌리지 않았습니다(동의 방법 기록을 지우지 않음).' using errcode = '55000';
  end if;
end
$r$;

drop function if exists public.inquiry_admin_create(jsonb, boolean);
drop function if exists public.inquiry_admin_update(uuid, jsonb, boolean);
drop function if exists public.inquiry_admin_check(text, jsonb, boolean);
drop function if exists public.inquiry_admin_ready();
drop trigger if exists inquiries_event_move on public.inquiries;
drop function if exists public.inquiries_event_move();
drop trigger if exists inquiries_entry_stamp on public.inquiries;
drop function if exists public.inquiries_entry_stamp();

-- 신청 가드: 묶음 SX(seats-export.sql SX-4) 본문 그대로
create or replace function public.inquiries_event_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e record;
  n int;
begin
  if new.event_id is null then return new; end if;
  -- 같은 일정의 신청은 일정 줄을 잠가 한 줄씩(마지막 자리를 두 사람이 함께 가져가지 않게)
  select center_id, status, is_closed, closed_reason, over_capacity_ok, capacity, event_at, apply_until into e
    from public.events where id = new.event_id for update;
  if not found or e.status <> 'published' then
    raise exception '신청할 수 없는 설명회입니다.' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '고른 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if e.is_closed then
    if e.closed_reason = 'full' then
      raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
  end if;
  if now() >= coalesce(e.apply_until, e.event_at) then
    raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
  end if;
  if e.capacity is not null and coalesce(new.status, 'new') not in ('canceled', 'no_show') then
    n := public.event_seat_count(new.event_id);
    if n >= e.capacity then
      if not e.over_capacity_ok then
        raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
      end if;
    elsif n + 1 >= e.capacity then
      update public.events
         set is_closed = true, closed_reason = 'full', closed_at = now(), closed_by = null, over_capacity_ok = false
       where id = new.event_id;
    end if;
  end if;
  return new;
end
$$;
revoke all on function public.inquiries_event_guard() from public, anon, authenticated;
drop trigger if exists inquiries_event_guard on public.inquiries;
create trigger inquiries_event_guard before insert on public.inquiries
  for each row execute function public.inquiries_event_guard();

alter table public.inquiries drop constraint if exists inquiries_privacy_method_chk;
alter table public.inquiries drop column if exists privacy_method, drop column if exists entered_by_name, drop column if exists entered_by;
-- ---- 되돌림 IE 본문 끝 ----

commit;
notify pgrst, 'reload schema';
