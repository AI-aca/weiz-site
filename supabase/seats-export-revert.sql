-- =====================================================================
-- 묶음 SX 되돌림 — supabase/seats-export.sql 을 되돌린다.
--
-- ** 운영 DB 에서 실행하지 않았다(묶음 SX 는 2026-12-18 운영 DB 적용됨 — 되돌릴 때만 쓴다). **
--   되돌리면: 자동 마감이 없어지고(신청 가드는 5E 그대로), 마감 까닭 · 넘어 받기 칸과 그 값이 사라지며(닫힌 일정은 닫힌 채 — is_closed 는 그대로),
--   취소 · 불참 되살리기 자동 마감 트리거와 명단 내려받기 기록 함수가 없어진다(화면은 센터 관리자 내려받기 단추를 감추고, 총괄 관리자는 기록 없이 지금처럼 내려받는다 — 이미 남은 기록은 그대로).
--   신청 가드의 실행 권한 회수(트리거 함수라 동작과 무관)는 그대로 둔다.
--   불참(no_show) 예약이 한 건이라도 있으면 아무것도 바꾸지 않고 55000 으로 멈춘다 — 먼저 예약함에서 다른 상태로 바꾼다
--   (select count(*) from public.inquiries where status = 'no_show';).
--   사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 되돌림 SX 본문 시작 ----
do $r$
begin
  if exists (select 1 from public.inquiries where status = 'no_show') then
    raise exception '불참 예약이 남아 있어 되돌리지 않았습니다. 먼저 다른 상태로 바꾸세요.' using errcode = '55000';
  end if;
end
$r$;

drop function if exists public.admin_export_log(text, text, int, jsonb);
drop function if exists public.admin_export_check(text, text);

-- 신청 가드: 5E(event-notice.sql) 본문 그대로
create or replace function public.inquiries_event_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  if new.event_id is null then return new; end if;
  select center_id, status, is_closed, event_at, apply_until into e from public.events where id = new.event_id;
  if not found or e.status <> 'published' then
    raise exception '신청할 수 없는 설명회입니다.' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '고른 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if e.is_closed then
    raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
  end if;
  if now() >= coalesce(e.apply_until, e.event_at) then
    raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists inquiries_event_guard on public.inquiries;
create trigger inquiries_event_guard before insert on public.inquiries
  for each row execute function public.inquiries_event_guard();

drop trigger if exists inquiries_seats_restore on public.inquiries;
drop function if exists public.inquiries_seats_restore();
drop trigger if exists events_seats on public.events;
drop function if exists public.events_seats();
drop function if exists public.event_seat_count(uuid);

alter table public.inquiries drop constraint if exists inquiries_status_check;
alter table public.inquiries add constraint inquiries_status_check
  check (status in ('new', 'contacted', 'booked', 'done', 'canceled'));

alter table public.events drop constraint if exists events_closed_reason_chk;
alter table public.events drop column if exists over_capacity_ok, drop column if exists closed_reason;
-- ---- 되돌림 SX 본문 끝 ----

commit;
notify pgrst, 'reload schema';
