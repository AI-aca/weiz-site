-- =====================================================================
-- 묶음 SX — 설명회·간담회·행사 정원 자동 마감 + 예약 상태 "불참" + 명단 내려받기 기록(Item 166, 원장님 결정 2026-12-18).
--
-- ** 2026-12-18 운영 DB 적용됨(시험 줄: AUDIT_LOGS_TEST total=75 mismatches=0, SEATS_EXPORT_TEST total=95 mismatches=0, EDIT_REQUESTS_TEST total=108 mismatches=0). **
--   원장님 답: ① 정원이 다 차면 자동 마감, 관리자가 다시 열 수 있음 ② 센터 관리자도 자기 센터 예약 명단 내려받기 허용, 내려받은 기록을 남김
--             ③ 예약 상태에 "불참(안 옴)"을 따로 둠(새 예약 · 연락함 · 예약확정 · 완료 · 불참 · 취소).
--   전제: supabase/event-notice.sql(5A~5F-2) · supabase/audit-logs.sql(묶음 AL — 2026-12-18 이 PR 의 고침까지)이 적용된 DB.
--         events-target.sql(묶음 ET) · inquiries-hide.sql(묶음 HV)은 있어도 없어도 된다(이 묶음은 그 칸을 쓰지 않는다).
--
-- 바꾸는 것
--   SX-1 events 칸 둘(기존 줄은 기본값 — 옮길 자료 없음):
--        closed_reason text      마감 까닭: 'full'(정원이 차서 자동 마감) · 'manual'(관리자가 [마감]) · null(열림, 또는 이 묶음 전에 닫은 일정 = 관리자 마감으로 본다)
--        over_capacity_ok boolean 다시 연 일정: true 면 정원이 찬 채로도 받는다(관리자가 [마감]을 누를 때까지). 방문자(anon)는 두 칸 모두 읽지 못한다.
--        적용할 때 "이미 정원만큼 찼는데 열려 있는 일정"은 over_capacity_ok = true 로 둔다(지금처럼 계속 받는다 — 적용만으로 일정이 닫히지 않게).
--   SX-2 inquiries 상태 값 제한(inquiries_status_check)에 'no_show'(불참)를 더한다. 이름이 다른 옛 상태 제약(값에 contacted 가 든 것)은 지우고 이 이름 하나로 둔다.
--   SX-3 신청 수 함수 event_seat_count(일정): 취소(canceled) · 불참(no_show)을 뺀 신청 수. 숨긴 예약(묶음 HV)은 센다(예약함 숨기기는 화면 정리일 뿐 — 지금 관리자 화면 applyCount 와 같은 규칙).
--        안에서만 쓴다(방문자 · 관리자 모두 실행 권한 없음).
--   SX-4 inquiries_event_guard(신청 접수 막기 — 5E) 바꿈: 일정 줄을 잠가(for update) 같은 일정의 신청을 한 줄씩 받는다.
--        정원이 있는 일정에서 이 신청으로 정원만큼 차면 그 신청은 받고 일정을 닫는다(is_closed, closed_reason 'full').
--        이미 찬 일정(드묾)은 거절, 다시 연 일정(over_capacity_ok)은 정원을 넘어도 받는다. 정원이 없는 일정은 지금처럼 자동 마감 없음.
--        정원이 차서 닫힌 일정에 늦게 낸 신청은 '정원이 차서 신청이 마감된 설명회입니다.'(방문자 화면 "방금 마감되었습니다" + 센터 전화).
--        나머지 거절(공개 전 · 다른 센터 · 관리자 마감 · 신청 기간 끝)은 지금 문구 그대로.
--        신청 가드는 search_path 에 pg_temp 를 더하고 실행 권한을 거둔다(트리거로만 돈다 — 다른 security definer 함수와 같게).
--   SX-4b 트리거 inquiries_seats_restore(예약 상태 고친 뒤): 관리자가 취소 · 불참을 다른 상태로 되살려 신청 수가 정원에 닿으면
--        열린 일정(넘어 받기 꺼짐)을 'full' 로 닫는다(열린 채 방문자 신청마다 "방금 마감"으로 거절만 되는 일이 없게). 활동 로그는 event.autoclose.
--   SX-5 트리거 events_seats(일정 넣기 · 고치기 전 — events_guard 다음, events_touch 앞): 마감 까닭 · 넘어 받기는 DB 가 정한다(화면이 보낸 값은 버림).
--        새 일정은 까닭 없음 · 넘어 받기 꺼짐으로 넣는다.
--        [마감] → 'manual'. [마감 풀기] → 까닭 비움 + over_capacity_ok = true(다시 연 규칙: 자리가 남아 있으면 다시 차는 순간 또 저절로 마감,
--        정원이 찬 채로 열면 관리자가 [마감]을 누를 때까지 정원을 넘어 받는다). 열린 일정의 정원을 고치면 새 정원으로 다시 센다(넘어 받기 끔,
--        이미 새 정원만큼 찼으면 바로 'full' 마감). 신청 가드가 닫는 고치기(트리거 안의 고치기)는 그 값 그대로 둔다.
--   SX-6 명단 내려받기 기록 함수(로그인한 관리자만 — authenticated):
--        admin_export_check(종류, 센터) → 내려받을 수 있나(서버가 판정). 예약 명단: 센터 = 그 센터 관리자 · 총괄, 센터 비움(5개 센터 전체) = 총괄만. 합격 실적: 총괄만.
--        admin_export_log(종류, 센터, 건수, 조건) → 활동 로그 한 줄(audit_logs — inquiry.export · result.export). 누가(로그인한 계정 — admins 의 이름 · 권한) ·
--        언제(DB 시각) · 어느 센터 · 몇 건 · 어떤 조건을 서버가 적는다. 권한이 없으면 42501(다른 센터 이름으로 적을 수 없음), 조건 값이 정해진 꼴이 아니면 22023.
--        조건에는 찾는 글(이름 · 연락처 · 학교)을 적지 않는다 — "글자 찾기 씀"만. 다른 센터 일정을 조건에 넣으면 22023(그 제목을 적지 않음).
--        화면은 이 함수가 실패하면 파일을 주지 않는다.
--        건수는 화면이 읽은 줄 수(0~5000 — 예약함 내려받기 상한, 합격 실적은 0~100000)를 받는다(파일은 브라우저가 만든다 — 서버가 다시 세지 않음).
-- 바꾸지 않는 것
--   RLS 정책 · 표 권한(grant) · events_guard · same_content · event_pair_check · 짝 함수(event_notice_*) · can_manage() · is_owner() ·
--   audit_log_write(서버 함수 전용 그대로 — 새 함수가 안에서 부른다) · 방문자 공개 칸(새 두 칸은 방문자에게 주지 않음) · 보관 기간 작업.
--   활동 로그 표시 글(불참 · 정원이 차서 자동 마감)은 audit-logs.sql(묶음 AL) 쪽 고침이다 — 아래 적용 차례 2.
--
-- 적용 차례(총괄 — [시험]은 저장하지 않고 [적용]만 운영을 바꾼다. 어느 시험이든 mismatches 가 0 이 아니면 멈춘다):
--   1. [시험] supabase/tests/audit-logs-test.sql   → "AUDIT_LOGS_TEST total=75 mismatches=0"(운영 DB — 고친 AL 본문이 지금 운영 DB 에서도 그대로 통과하는지)
--   2. [적용] supabase/audit-logs.sql 다시 실행     (불참 · 자동 마감 표시 글. 다시 실행해도 안전 — 새 칸이 없으면 지금과 같은 기록)
--   3. [시험] supabase/tests/seats-export-test.sql → "SEATS_EXPORT_TEST total=95 mismatches=0"(이 묶음 본문 + 시험 + 되돌림을 한 거래로, 끝은 rollback)
--   4. [적용] supabase/seats-export.sql            (이 파일)
--   5. [확인] 아래 "적용 뒤 확인"(읽기 전용)
--   화면 코드(같은 PR)는 이 묶음이 없는 DB 에서도 지금처럼 움직인다(자동 마감 없음 · 불참 단추 없음 · 센터 관리자 내려받기 단추 없음).
--   그래서 배포 순서는 화면 먼저, SQL 나중이다. 적용하면 화면을 새로 열 때 새 규칙이 보인다.
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/seats-export.sql
--   다시 실행해도 안전하다(add column if not exists · drop constraint/trigger if exists · create or replace).
-- 되돌리기: supabase/seats-export-revert.sql(불참 예약이 있으면 멈춘다 — 먼저 다른 상태로 바꾼다).
-- 시험: supabase/tests/seats-export-test.sql(운영 · PGlite 같은 파일) · node --test supabase/tests/seats-export-pglite.test.mjs
-- 동시에 누르기: 같은 일정의 신청은 일정 줄 잠금(select … for update)으로 한 줄씩 들어간다. 먼저 들어간 신청이 마지막 자리를 채워 닫으면,
--   기다리던 신청은 잠금이 풀린 뒤 닫힌 일정 줄을 다시 읽어 거절된다(READ COMMITTED — 잠근 줄은 최신 값을 읽는다). 정원 확인을 화면에 기대지 않는다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 SX 본문 시작 ----
-- 짝 검사(지연 제약 트리거 event_pair_check)를 이 거래 안에서는 문장마다 돌린다 — 같은 거래에서 일정 줄을 고친 뒤(아래 옮길 자료)에도
-- 일정 표의 칸 · 트리거를 바꿀 수 있게(지연된 검사가 남아 있으면 alter table 이 멈춘다). 거래가 끝나면 원래대로 돌아간다.
set constraints all immediate;

-- SX-1 일정 칸 둘
alter table public.events
  add column if not exists closed_reason    text,
  add column if not exists over_capacity_ok boolean not null default false;
alter table public.events drop constraint if exists events_closed_reason_chk;
alter table public.events add constraint events_closed_reason_chk check (closed_reason is null or closed_reason in ('full', 'manual'));

-- SX-2 예약 상태에 불참(no_show)
do $c$
declare r record;
begin
  for r in select conname from pg_constraint
            where conrelid = 'public.inquiries'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%contacted%' loop
    execute format('alter table public.inquiries drop constraint %I', r.conname);
  end loop;
end
$c$;
alter table public.inquiries add constraint inquiries_status_check
  check (status in ('new', 'contacted', 'booked', 'done', 'no_show', 'canceled'));

-- SX-3 신청 수(취소 · 불참 제외, 숨긴 예약은 셈)
create or replace function public.event_seat_count(p_event uuid) returns int
language sql stable security definer set search_path = public, pg_temp as $n$
  select count(*)::int from public.inquiries
   where event_id = p_event and coalesce(status, 'new') not in ('canceled', 'no_show')
$n$;
revoke all on function public.event_seat_count(uuid) from public, anon, authenticated;

-- SX-5 마감 까닭 · 넘어 받기(트리거를 먼저 떼고 옮길 자료를 고친 뒤 다시 붙인다 — 다시 실행해도 같은 결과)
drop trigger if exists events_seats on public.events;
update public.events e
   set over_capacity_ok = true
 where not e.is_closed and not e.over_capacity_ok and e.capacity is not null
   and public.event_seat_count(e.id) >= e.capacity;

create or replace function public.events_seats() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $s$
declare
  n int;
begin
  -- 새 일정: 까닭 없음 · 넘어 받기 꺼짐(화면 · Data API 가 보낸 값은 버림 — 닫힌 채 넣은 일정은 관리자 마감으로 본다)
  if tg_op = 'INSERT' then
    new.closed_reason := null;
    new.over_capacity_ok := false;
    return new;
  end if;
  -- 신청 가드(inquiries_event_guard) · 되살리기(inquiries_seats_restore)가 정원이 차서 닫는 고치기: 그 값 그대로
  if pg_trigger_depth() > 1 then
    return new;
  end if;
  -- 관리자 화면 · 짝 함수 · SQL 이 바꾼 것: 까닭과 넘어 받기는 DB 가 정한다(보낸 값은 버림)
  new.closed_reason := old.closed_reason;
  new.over_capacity_ok := old.over_capacity_ok;
  if new.is_closed and not old.is_closed then
    new.closed_reason := 'manual';
    new.over_capacity_ok := false;
  elsif old.is_closed and not new.is_closed then
    -- 다시 연 규칙: 자리가 남았으면 다시 차는 순간 또 닫히고(가드), 찬 채로 열었으면 [마감]을 누를 때까지 넘어 받는다
    new.closed_reason := null;
    new.over_capacity_ok := true;
  elsif not new.is_closed and new.capacity is distinct from old.capacity then
    -- 열린 일정의 정원을 고침: 새 정원으로 다시 센다
    new.over_capacity_ok := false;
    if new.capacity is not null then
      n := public.event_seat_count(new.id);
      if n >= new.capacity then
        new.is_closed := true;
        new.closed_reason := 'full';
        new.closed_at := now();
        new.closed_by := null;
      end if;
    end if;
  end if;
  return new;
end
$s$;
revoke all on function public.events_seats() from public, anon, authenticated;
-- 이름 순서: events_guard(g) → events_seats(s) → events_touch(t). guard 가 내용 · 권한을 먼저 본다(센터 관리자가 까닭 칸을 보내면 same_content 가 거절).
create trigger events_seats before insert or update on public.events
  for each row execute function public.events_seats();

-- SX-4 신청 접수 막기 + 자동 마감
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

-- SX-4b 취소 · 불참을 되살려 정원에 닿으면 자동 마감(열린 채 신청마다 거절만 되는 일이 없게)
create or replace function public.inquiries_seats_restore() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $r$
declare
  e record;
begin
  if new.event_id is null
     or coalesce(old.status, 'new') not in ('canceled', 'no_show')
     or coalesce(new.status, 'new') in ('canceled', 'no_show') then
    return null;
  end if;
  select is_closed, over_capacity_ok, capacity into e from public.events where id = new.event_id for update;
  if found and not e.is_closed and not e.over_capacity_ok and e.capacity is not null
     and public.event_seat_count(new.event_id) >= e.capacity then
    update public.events
       set is_closed = true, closed_reason = 'full', closed_at = now(), closed_by = null, over_capacity_ok = false
     where id = new.event_id;
  end if;
  return null;
end
$r$;
revoke all on function public.inquiries_seats_restore() from public, anon, authenticated;
drop trigger if exists inquiries_seats_restore on public.inquiries;
create trigger inquiries_seats_restore after update of status on public.inquiries
  for each row execute function public.inquiries_seats_restore();

-- SX-6 명단 내려받기: 할 수 있나 · 기록
create or replace function public.admin_export_check(p_kind text, p_center text default null) returns boolean
language sql stable security definer set search_path = public, pg_temp as $x$
  select auth.uid() is not null and case
    when p_kind = 'inquiries' and p_center is null then public.is_owner()
    when p_kind = 'inquiries' then public.can_manage(p_center)
    when p_kind = 'results' then public.is_owner()
    else false end
$x$;

create or replace function public.admin_export_log(p_kind text, p_center text, p_count int, p_filters jsonb default '{}'::jsonb)
returns bigint
language plpgsql security definer set search_path = public, pg_temp as $l$
declare
  v_uid   uuid := auth.uid();
  f       jsonb := coalesce(p_filters, '{}'::jsonb);
  v_key   text;
  v_parts text[] := '{}';
  v_val   text;
  v_title text;
  v_where text;
  v_max   int := case p_kind when 'results' then 100000 else 5000 end;
begin
  if p_kind is null or p_kind not in ('inquiries', 'results') then
    raise exception '알 수 없는 내려받기입니다.' using errcode = '22023';
  end if;
  if not public.admin_export_check(p_kind, p_center) then
    raise exception '이 명단을 내려받을 권한이 없습니다.' using errcode = '42501';
  end if;
  if p_count is null or p_count < 0 or p_count > v_max then
    raise exception '내려받은 건수가 맞지 않습니다.' using errcode = '22023';
  end if;
  if jsonb_typeof(f) <> 'object' then
    raise exception '조건 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  -- 조건: 정해진 이름 · 꼴만 받아 서버가 쉬운 말로 적는다(찾는 글은 받지 않는다)
  for v_key in select k from jsonb_object_keys(f) as k order by k loop
    v_val := f ->> v_key;
    if p_kind = 'inquiries' and v_key = 'status' and v_val in ('new', 'contacted', 'booked', 'done', 'no_show', 'canceled') then
      v_parts := v_parts || ('상태 ' || case v_val when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정'
                                                  when 'done' then '완료' when 'no_show' then '불참' else '취소' end);
    elsif p_kind = 'inquiries' and v_key = 'kind' and v_val in ('test', 'consult', 'event') then
      v_parts := v_parts || ('종류 ' || case v_val when 'test' then '진단 테스트' when 'consult' then '상담' else '설명회·간담회·행사 참석' end);
    elsif p_kind = 'inquiries' and v_key = 'event' and v_val ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      -- 다른 센터 일정의 제목은 적지 않는다(센터 관리자가 남의 일정 id 를 넣으면 거절)
      if exists (select 1 from public.events where id = v_val::uuid and p_center is not null and center_id is not null and center_id <> p_center) then
        raise exception '조건 꼴이 맞지 않습니다: event' using errcode = '22023';
      end if;
      select left(title, 40) into v_title from public.events where id = v_val::uuid;
      v_parts := v_parts || ('설명회 ' || coalesce(v_title, '(지워진 일정)'));
    elsif p_kind = 'inquiries' and v_key in ('received_from', 'received_to', 'visit_from', 'visit_to') and v_val ~ '^\d{4}-\d{2}-\d{2}$' then
      v_parts := v_parts || ((case v_key when 'received_from' then '접수 ' when 'received_to' then '접수 ~'
                                         when 'visit_from' then '희망 날짜 ' else '희망 날짜 ~' end) || v_val);
    elsif p_kind = 'inquiries' and v_key = 'hidden' and jsonb_typeof(f -> v_key) = 'boolean' then
      if (f ->> v_key)::boolean then v_parts := v_parts || '숨긴 예약만'::text; end if;
    elsif p_kind = 'inquiries' and v_key = 'search' and jsonb_typeof(f -> v_key) = 'boolean' then
      if (f ->> v_key)::boolean then v_parts := v_parts || '글자 찾기 씀(찾은 글은 적지 않음)'::text; end if;
    elsif p_kind = 'results' and v_key = 'center' and exists (select 1 from public.centers c where c.id = v_val) then
      v_parts := v_parts || ('보이는 센터 ' || (select c.name from public.centers c where c.id = v_val));
    elsif p_kind = 'results' and v_key = 'category' and v_val ~ '^[a-z_]{1,30}$' then
      v_parts := v_parts || ('구분 ' || v_val);
    elsif p_kind = 'results' and v_key = 'visible' and v_val in ('shown', 'hidden') then
      v_parts := v_parts || (case v_val when 'shown' then '공개만' else '숨김만' end);
    else
      raise exception '조건 꼴이 맞지 않습니다: %', left(v_key, 20) using errcode = '22023';
    end if;
  end loop;
  if p_center is not null and not exists (select 1 from public.centers c where c.id = p_center) then
    raise exception '없는 센터입니다.' using errcode = '22023';
  end if;
  v_where := coalesce((select c.name from public.centers c where c.id = p_center), '5개 센터 전체');
  return public.audit_log_write(
    v_uid,
    case p_kind when 'inquiries' then 'inquiry' else 'result' end,
    case p_kind when 'inquiries' then 'inquiry.export' else 'result.export' end,
    p_kind, null, p_center,
    format('%s 내려받기: %s %s건', case p_kind when 'inquiries' then '예약 명단' else '합격 실적' end, v_where, p_count),
    jsonb_build_object('rows', p_count, 'conditions', coalesce(nullif(array_to_string(v_parts, ' · '), ''), '조건 없음(전체)')),
    null, null);
end
$l$;
revoke all on function public.admin_export_check(text, text) from public, anon;
revoke all on function public.admin_export_log(text, text, int, jsonb) from public, anon;
grant execute on function public.admin_export_check(text, text) to authenticated;
grant execute on function public.admin_export_log(text, text, int, jsonb) to authenticated;
-- ---- 묶음 SX 본문 끝 ----

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 함수 · 칸을 바로 알게

-- 적용 뒤 확인(읽기 전용):
--   select column_name, data_type, column_default from information_schema.columns
--    where table_schema = 'public' and table_name = 'events' and column_name in ('closed_reason', 'over_capacity_ok') order by 1;      → 2줄
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.inquiries'::regclass and conname = 'inquiries_status_check';  → no_show 포함
--   select tgname from pg_trigger where tgrelid = 'public.events'::regclass and not tgisinternal order by 1;                                 → events_seats 포함
--   select tgname from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_seats_restore';                       → 1줄
--   select proname, prosecdef, proacl from pg_proc where proname in ('event_seat_count', 'events_seats', 'admin_export_check', 'admin_export_log', 'inquiries_event_guard', 'inquiries_seats_restore');
--     → event_seat_count · events_seats · inquiries_event_guard · inquiries_seats_restore 는 anon · authenticated 실행 권한 없음, admin_export_* 는 authenticated 만
--   select attname, attacl from pg_attribute where attrelid = 'public.events'::regclass and attname in ('closed_reason', 'over_capacity_ok');  → anon 없음
--   select id, title, capacity, public.event_seat_count(id) as n from public.events where over_capacity_ok;   → 적용 때 이미 찬 채 열려 있던 일정(지금처럼 계속 받음)
--   Data API(anon key): rpc/admin_export_log · rpc/admin_export_check → 401
