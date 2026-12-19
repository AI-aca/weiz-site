-- =====================================================================
-- 묶음 CD — 센터 정기 휴무 요일 칸(centers.closed_weekdays)(관리자 점검 1219 D-3, 총괄 지시 2026-12-19).
--
-- ** 운영 DB 미적용. 총괄이 원장님께 여쭌 뒤 적용한다. 화면을 먼저 배포하고 이 파일은 나중에 —
--    화면은 이 칸이 없는 DB(또는 칸이 비어 있는 센터)에서 지금처럼 운영 요일 글(centers.hours)을 읽어 쉬는 요일을 정한다(lib/booking-more.ts centerClosedDays). **
--   왜: 지금은 "운영시간" 글의 표현(예: "(일 정기휴무)")을 읽어 휴무 요일을 정한다. 글을 다르게 쓰면(예: "월요일은 쉽니다") 읽지 못해
--       휴무일 예약이 조용히 다시 열린다. 요일을 따로 고르는 칸을 두고 방문자 예약 · 관리자 예약 고치기 · 서버 검사가 모두 그 값을 쓴다.
--   전제: schema.sql(centers · inquiries). 다른 묶음은 있어도 없어도 된다.
--
-- 만드는 것 · 바꾸는 것
--   CD-1 centers.closed_weekdays smallint[] (null 허용): 정기 휴무 요일(1=월 … 6=토). 일요일(0)은 넣지 않는다 — 일요일은 늘 막힌다(원장님 결정 2026-12-18,
--        방문자 양식 · 관리자 화면 · 묶음 IE 트리거가 따로 막음). null = 아직 고르지 않음(화면은 운영 요일 글 읽기로 물러남), '{}' = 정기 휴무 없음.
--        제약 centers_closed_weekdays_check: 1~6 밖 값 · null 원소 거절. 임시 휴원일(명절 등) 칸은 만들지 않는다(원장님: 공휴일 · 명절에도 여는 날이 많음).
--        읽기 권한: centers 표 읽기(centers_read — 방문자는 공개 센터만)를 그대로 따른다(칸 단위 권한 없음). 고치기도 지금 centers_update(can_manage)
--        · centers_owner 그대로 — 센터 정보 화면에서 운영시간 글을 고치던 사람이 같은 범위에서 고친다(권한이 넓어지지 않음).
--   CD-2 처음 값: 다섯 센터(송도 · 청라 · 시흥배곧 · 김포한강 · 산본) 모두 '{}'(정기 휴무 없음 — 월~토 운영, 일요일만 쉼).
--        원장님 확정 2026-12-19. 운영 글(centers.hours)도 다섯 센터 모두 "월–금 · 토 운영 (일 정기휴무)"이고,
--        시험 src/components/forms/tests/closed-days.test.ts 가 글 읽기 결과(일요일만)와 견준다.
--        (12-01 에 본사 사이트에서 옮긴 "일 · 월 정기휴무"(송도 · 김포한강 · 산본) · "매일 운영"(청라)은 틀린 값이었다.)
--        이미 값이 있는 센터는 건드리지 않는다(다시 실행해도 관리자가 고른 값이 그대로).
--   CD-3 트리거 inquiries_closed_day_guard(예약 넣기 · 희망 날짜나 센터를 바꾸는 고치기 전): 희망 날짜의 요일이 그 센터의 closed_weekdays 에 있으면 거절(22023).
--        칸이 null 인 센터 · 희망 날짜가 없는 예약(설명회 참석) · 일요일(다른 규칙이 막음)은 보지 않는다.
--        상태 · 메모만 바꾸는 고치기는 보지 않는다(예전에 받은 휴무일 예약도 그대로 처리할 수 있게).
-- 바꾸지 않는 것: RLS 정책 · 표 권한(grant) · can_manage() · is_owner() · centers.hours · 묶음 IE 의 inquiries_entry_stamp(일요일 막기) · SX · HV · MC 함수.
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
-- 되돌리기: supabase/center-closed-days-revert.sql
-- 시험: supabase/tests/center-closed-days-test.sql · node --test supabase/tests/center-closed-days-pglite.test.mjs
-- 적용 뒤 확인:
--   select id, closed_weekdays from public.centers order by sort_order;            → songdo {} · cheongna {} · baegot {} · gimpo {} · sanbon {}
--   select tgname from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_closed_day_guard';   → 1줄
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- CD-1 칸 · 제약
alter table public.centers add column if not exists closed_weekdays smallint[];
alter table public.centers drop constraint if exists centers_closed_weekdays_check;
alter table public.centers add constraint centers_closed_weekdays_check check (
  closed_weekdays is null
  or (closed_weekdays <@ array[1, 2, 3, 4, 5, 6]::smallint[] and array_position(closed_weekdays, null) is null)
);
comment on column public.centers.closed_weekdays is
  '정기 휴무 요일(1=월 … 6=토, 일요일은 늘 막힘). null = 고르지 않음(화면은 hours 글 읽기), {} = 없음. 트리거 inquiries_closed_day_guard 가 예약을 막는다(묶음 CD)';

-- CD-2 처음 값(값이 없는 센터만)
update public.centers set closed_weekdays = '{}' where id in ('songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon') and closed_weekdays is null;

-- CD-3 예약 막기
create or replace function public.inquiries_closed_day_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $cd$
declare
  v_days smallint[];
  v_name text;
  v_dow  int;
begin
  if new.preferred_date is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.preferred_date is not distinct from old.preferred_date and new.center_id is not distinct from old.center_id then
    return new;
  end if;
  v_dow := extract(dow from new.preferred_date)::int;
  if v_dow = 0 then
    return new;
  end if;
  select c.closed_weekdays, c.name into v_days, v_name from public.centers c where c.id = new.center_id;
  if v_days is not null and v_dow = any (v_days) then
    raise exception '%은(는) %요일 정기휴무입니다. 다른 날짜를 골라 주세요.',
      coalesce(v_name, '이 센터'), (array['일', '월', '화', '수', '목', '금', '토'])[v_dow + 1]
      using errcode = '22023';
  end if;
  return new;
end
$cd$;
revoke all on function public.inquiries_closed_day_guard() from public, anon, authenticated;

drop trigger if exists inquiries_closed_day_guard on public.inquiries;
create trigger inquiries_closed_day_guard
  before insert or update of preferred_date, center_id on public.inquiries
  for each row execute function public.inquiries_closed_day_guard();

commit;
