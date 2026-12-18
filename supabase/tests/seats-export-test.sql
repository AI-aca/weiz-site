-- =====================================================================
-- 묶음 SX(정원 자동 마감 · 예약 상태 불참 · 명단 내려받기 기록) 시험 — supabase/seats-export.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표 · 칸 · 함수 · 트리거 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 SX 도 이 거래 안에서만 적용한다(두 번 — 다시 실행해도 같은지). 본문은 supabase/seats-export.sql 의 "묶음 SX 본문",
--     되돌림은 supabase/seats-export-revert.sql 의 "되돌림 SX 본문"과 글자 그대로 같다(supabase/tests/seats-export-pglite.test.mjs 가 확인).
--   * 가짜 계정 5개(이메일 @example.invalid, id …00005a0001~5a0005)와 가짜 일정 6개 · 예약([가짜] 표시), 시험 도구(표 public._sx_result,
--     함수 public._sx_try · _sx_try_msg · _sx_check · _sx_apply · _sx_state)는 거래 안에서만 존재한다.
-- 실행 대상: 묶음 AL(audit-logs.sql — 이 PR 의 고침까지) · GA(google-auth.sql)가 적용된 DB. 운영 DB 와 PGlite(schema.sql 위) 모두 같은 수.
-- 실행(승인 뒤에만 — seats-export.sql 머리말 적용 차례 3):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/seats-export-test.sql
-- 결과: 오류 문구 "SEATS_EXPORT_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 칸 · 제약 · 권한 · 2xx 자동 마감 · 다시 열기 · 불참 · 3xx 명단 내려받기 기록(권한 · 조건 · 개인정보) · 9xx 되돌림 · 다시 적용
-- 동시에 누르기: 한 거래 안이라 두 접속을 동시에 띄울 수 없다(잠금 흔적 xmax 는 외래 키 확인도 남겨 가를 수 없다). 203 이 설치된 신청 가드가
--   일정 줄을 잠그는지(select … for update)를 보고, 잠근 줄을 기다린 신청이 닫힌 값을 읽어 거절되는 차례는 207 · 208(앞 신청이 끝난 뒤 들어온 늦은 신청)이 본다.
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._sx_result (seq int, label text, expected text, got text);
grant select, insert on public._sx_result to anon, authenticated, service_role;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>' 를 남긴다
create function public._sx_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._sx_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._sx_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
-- p_sql 이 거절될 때의 문구(방문자 화면이 이 문구로 안내를 고른다)
create function public._sx_try_msg(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
begin
  begin
    execute p_sql;
    insert into public._sx_result values (p_seq, p_label, p_expected, 'ok');
  exception when others then
    insert into public._sx_result values (p_seq, p_label, p_expected, sqlerrm);
  end;
end $f$;
create function public._sx_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._sx_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._sx_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._sx_try_msg(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._sx_check(int, text, boolean) to anon, authenticated, service_role;

-- ===== 시험 계정 · 일정(거래 안에서만) =====
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000005a0001', 'sx-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000005a0002', 'sx-songdo@example.invalid'),
  ('00000000-0000-4000-8000-0000005a0003', 'sx-cheongna@example.invalid'),
  ('00000000-0000-4000-8000-0000005a0004', 'sx-off@example.invalid'),
  ('00000000-0000-4000-8000-0000005a0005', 'sx-nobody@example.invalid');
insert into public.admins (id, name, role, center_id, is_active) values
  ('00000000-0000-4000-8000-0000005a0001', '[가짜]총괄', 'owner', null, true),
  ('00000000-0000-4000-8000-0000005a0002', '[가짜]송도', 'manager', 'songdo', true),
  ('00000000-0000-4000-8000-0000005a0003', '[가짜]청라', 'manager', 'cheongna', true),
  ('00000000-0000-4000-8000-0000005a0004', '[가짜]꺼진총괄', 'owner', null, false);
-- E1 정원 2 · E2 정원 없음 · E3 정원 3(정원 고치기) · E4 정원 1(이미 찬 채 열림) · E5 정원 1(관리자 입력) · E6 정원 1(적용 전에 이미 찬 채 열림 — 옮길 자료)
-- E7 청라(다른 센터 일정 제목 — 기록 조건) · E9 정원 1(센터 관리자가 취소를 되살림) · E8 은 시험 안에서 총괄이 새로 넣음
insert into public.events (id, center_id, title, event_at, status, capacity) values
  ('00000000-0000-4000-8000-0000005ae001', 'songdo', '[가짜]정원 2 설명회', now() + interval '30 days', 'published', 2),
  ('00000000-0000-4000-8000-0000005ae002', 'songdo', '[가짜]정원 없는 설명회', now() + interval '30 days', 'published', null),
  ('00000000-0000-4000-8000-0000005ae003', 'songdo', '[가짜]정원 3 설명회', now() + interval '30 days', 'published', 3),
  ('00000000-0000-4000-8000-0000005ae004', 'songdo', '[가짜]정원 1 설명회', now() + interval '30 days', 'published', 1),
  ('00000000-0000-4000-8000-0000005ae005', 'songdo', '[가짜]관리자 입력 설명회', now() + interval '30 days', 'published', 1),
  ('00000000-0000-4000-8000-0000005ae006', 'songdo', '[가짜]이미 찬 설명회', now() + interval '30 days', 'published', 1),
  ('00000000-0000-4000-8000-0000005ae007', 'cheongna', '[가짜]청라 비밀 설명회', now() + interval '30 days', 'published', null),
  ('00000000-0000-4000-8000-0000005ae009', 'songdo', '[가짜]되살리기 설명회', now() + interval '30 days', 'published', 1);

-- 적용 전(옛 가드 — 정원을 보지 않음)에 정원만큼 찬 채 열린 일정 · 다른 센터 예약 한 건
insert into public.inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values
  ('songdo', 'event', '00000000-0000-4000-8000-0000005ae006', '[가짜]먼저', '01000000000', true),
  ('cheongna', 'test', null, '[가짜]청라', '01000000000', true);

-- ===== 묶음 SX 적용(거래 안에서만 — 두 번) =====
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
-- ---- 묶음 SX 본문 다시 시작 ----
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
-- ---- 묶음 SX 본문 다시 끝 ----

-- 시험용 신청 한 줄(방문자 접수 칸)
create function public._sx_apply(p_event text) returns text
language sql as $f$
  select format($q$insert into public.inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed)
                  values ('songdo', 'event', %L, '[가짜]신청', '01000000000', true)$q$, p_event)
$f$;
grant execute on function public._sx_apply(text) to anon, authenticated;
create function public._sx_state(p_event text) returns text
language sql security definer as $f$
  select concat_ws('/', case when is_closed then 'closed' else 'open' end, coalesce(closed_reason, '-'),
                   case when over_capacity_ok then 'over' else 'cap' end,
                   (select count(*) from public.inquiries i where i.event_id = e.id and coalesce(i.status, 'new') not in ('canceled', 'no_show')))
    from public.events e where id = p_event::uuid
$f$;
grant execute on function public._sx_state(text) to anon, authenticated;

-- ===== 1xx 칸 · 제약 · 권한 =====
select public._sx_check(101, '일정 칸 둘(closed_reason · over_capacity_ok)',
  (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name in ('closed_reason', 'over_capacity_ok')));
select public._sx_check(102, '예약 상태 제약에 불참(no_show)',
  (select pg_get_constraintdef(oid) like '%no_show%' from pg_constraint where conrelid = 'public.inquiries'::regclass and conname = 'inquiries_status_check'));
select public._sx_check(103, '예약 상태 제약은 하나(옛 이름 남지 않음)',
  (select count(*) = 1 from pg_constraint where conrelid = 'public.inquiries'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%contacted%'));
select public._sx_check(104, '트리거 events_seats 있음',
  exists (select 1 from pg_trigger where tgrelid = 'public.events'::regclass and tgname = 'events_seats' and not tgisinternal));
select public._sx_try(105, '없는 상태 값 거절', 'fail:23514',
  $q$insert into public.inquiries (center_id, kind, student_name, parent_phone, privacy_agreed, status) values ('songdo', 'test', '[가짜]', '01000000000', true, 'gone')$q$);

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try(106, '방문자: 마감 까닭 칸 읽기 거절', 'fail:42501', $q$select closed_reason from public.events limit 1$q$);
select public._sx_try(107, '방문자: 신청 수 함수 거절', 'fail:42501', $q$select public.event_seat_count('00000000-0000-4000-8000-0000005ae001')$q$);
select public._sx_try(108, '방문자: 내려받기 기록 함수 거절', 'fail:42501', $q$select public.admin_export_log('inquiries', 'songdo', 1, '{}')$q$);
select public._sx_try(109, '방문자: 내려받기 확인 함수 거절', 'fail:42501', $q$select public.admin_export_check('inquiries', 'songdo')$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(110, '관리자: 신청 수 함수 직접 부르기 거절', 'fail:42501', $q$select public.event_seat_count('00000000-0000-4000-8000-0000005ae001')$q$);
reset role;
select public._sx_check(111, '신청 가드: search_path 에 pg_temp(다른 security definer 함수와 같게)',
  (select array_to_string(proconfig, ',') like '%search_path=public, pg_temp%' from pg_proc where oid = 'public.inquiries_event_guard()'::regprocedure));
select public._sx_check(112, '신청 가드: 방문자 · 로그인 역할 실행 권한 없음(트리거로만)',
  not has_function_privilege('anon', 'public.inquiries_event_guard()', 'execute')
  and not has_function_privilege('authenticated', 'public.inquiries_event_guard()', 'execute'));

-- ===== 2xx 자동 마감(방문자 접수) =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try(201, '정원 2: 첫 신청 받음', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae001'));
reset role;
select public._sx_check(202, '정원 2: 한 명이면 열림', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'open/-/cap/1');
select public._sx_check(203, '신청 가드는 일정 줄을 잠근다(같은 일정의 동시 접수는 한 줄씩 — select … for update)',
  (select pg_get_functiondef('public.inquiries_event_guard()'::regprocedure) like '%new.event_id for update%'));
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try(204, '정원 2: 마지막 자리 신청은 받음', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae001'));
reset role;
select public._sx_check(205, '정원 2: 다 차면 정원이 차서 마감(full)', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'closed/full/cap/2');
select public._sx_check(206, '자동 마감: 마감 시각은 적고 마감한 사람은 비움',
  (select closed_at is not null and closed_by is null from public.events where id = '00000000-0000-4000-8000-0000005ae001'));
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try(207, '정원 2: 늦은 신청은 거절', 'fail:42501', public._sx_apply('00000000-0000-4000-8000-0000005ae001'));
select public._sx_try_msg(208, '늦은 신청 거절 문구(방문자 화면 "방금 마감")', '정원이 차서 신청이 마감된 설명회입니다.', public._sx_apply('00000000-0000-4000-8000-0000005ae001'));
reset role;
select public._sx_check(209, '정원 2: 신청은 정원을 넘지 않음(2건)', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'closed/full/cap/2');

-- 취소 · 불참은 세지 않는다 → 자리 하나 남(닫힌 채 — 자동으로 다시 열지 않음)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(210, '송도 관리자: 상태를 불참으로', 'ok:1',
  $q$update public.inquiries set status = 'no_show' where id = (select id from public.inquiries where event_id = '00000000-0000-4000-8000-0000005ae001' order by created_at, id limit 1)$q$);
reset role;
select public._sx_check(211, '불참은 신청 수에서 뺌 · 닫힌 채', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'closed/full/cap/1');
select public._sx_check(212, '활동 로그: 상태 변경 글에 불참',
  exists (select 1 from public.audit_logs where action = 'inquiry.status_change' and summary like '%→ 불참%' and meta ->> 'to' = 'no_show'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(213, '송도 관리자 [마감 풀기]', 'ok:1', $q$update public.events set is_closed = false where id = '00000000-0000-4000-8000-0000005ae001'$q$);
reset role;
select public._sx_check(214, '다시 열면 까닭 비움 · 넘어 받기 켬', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'open/-/over/1');
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try(215, '자리가 남은 채 다시 연 일정: 다시 차는 신청은 받음', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae001'));
reset role;
select public._sx_check(216, '자리가 남은 채 다시 연 일정: 다시 차면 또 저절로 마감', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'closed/full/cap/2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(217, '찬 채로 [마감 풀기]', 'ok:1', $q$update public.events set is_closed = false where id = '00000000-0000-4000-8000-0000005ae001'$q$);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try(218, '찬 채로 다시 연 일정: 정원을 넘어도 받음(1)', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae001'));
select public._sx_try(219, '찬 채로 다시 연 일정: 정원을 넘어도 받음(2)', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae001'));
reset role;
select public._sx_check(220, '찬 채로 다시 연 일정: 관리자가 닫을 때까지 열림', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'open/-/over/4');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(221, '송도 관리자 [마감]', 'ok:1', $q$update public.events set is_closed = true where id = '00000000-0000-4000-8000-0000005ae001'$q$);
reset role;
select public._sx_check(222, '[마감]은 관리자 마감(manual) · 넘어 받기 끔', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'closed/manual/cap/4');
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try_msg(223, '관리자 마감 거절 문구는 지금 그대로', '신청이 마감된 설명회입니다.', public._sx_apply('00000000-0000-4000-8000-0000005ae001'));
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(224, '센터 관리자: 공개 일정의 마감 까닭을 보내면 거절(내용 칸)', 'fail:42501',
  $q$update public.events set closed_reason = 'full' where id = '00000000-0000-4000-8000-0000005ae001'$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0001","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(225, '총괄: 까닭 · 넘어 받기 칸을 보내도', 'ok:1',
  $q$update public.events set closed_reason = 'full', over_capacity_ok = true where id = '00000000-0000-4000-8000-0000005ae001'$q$);
reset role;
select public._sx_check(226, '…DB 가 정한 값 그대로(보낸 값은 버림)', public._sx_state('00000000-0000-4000-8000-0000005ae001') = 'closed/manual/cap/4');

-- 정원 없는 일정: 자동 마감 없음
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try(227, '정원 없음: 신청 1', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae002'));
select public._sx_try(228, '정원 없음: 신청 2', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae002'));
select public._sx_try(229, '정원 없음: 신청 3', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae002'));
reset role;
select public._sx_check(230, '정원 없음: 열린 채(자동 마감 없음)', public._sx_state('00000000-0000-4000-8000-0000005ae002') = 'open/-/cap/3');

-- 정원 고치기: 열린 일정의 정원을 신청 수 이하로 고치면 바로 마감(full)
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try(231, '정원 3: 신청 1', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae003'));
select public._sx_try(232, '정원 3: 신청 2', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae003'));
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0001","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(233, '총괄: 정원을 2로 고침', 'ok:1', $q$update public.events set capacity = 2 where id = '00000000-0000-4000-8000-0000005ae003'$q$);
reset role;
select public._sx_check(234, '정원을 신청 수로 줄이면 바로 정원이 차서 마감', public._sx_state('00000000-0000-4000-8000-0000005ae003') = 'closed/full/cap/2');

-- 이미 찬 채 열린 일정(취소를 되살려 생기는 드문 경우 — 정원 고치기 없이): 더 받지 않는다
insert into public.inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed, status)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000005ae004', '[가짜]취소', '01000000000', true, 'canceled');
update public.inquiries set status = 'new' where event_id = '00000000-0000-4000-8000-0000005ae004';
select public._sx_check(235, '취소를 되살려 정원에 닿으면 정원이 차서 마감(열린 채 거절만 되지 않게)', public._sx_state('00000000-0000-4000-8000-0000005ae004') = 'closed/full/cap/1');
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try_msg(236, '되살려 닫힌 일정은 "방금 마감" 문구로 거절', '정원이 차서 신청이 마감된 설명회입니다.', public._sx_apply('00000000-0000-4000-8000-0000005ae004'));
select public._sx_try(237, '적용 전에 이미 찬 채 열려 있던 일정: 지금처럼 계속 받음', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae006'));
reset role;
select public._sx_check(242, '적용 전에 찬 채 열린 일정은 넘어 받기로 옮김(적용만으로 닫지 않음)', public._sx_state('00000000-0000-4000-8000-0000005ae006') = 'open/-/over/2');

-- 관리자가 넣은 신청이 마지막 자리를 채우면: 활동 로그 "정원이 차서 자동 마감"
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(238, '송도 관리자: 마지막 자리 신청 넣기', 'ok:1', public._sx_apply('00000000-0000-4000-8000-0000005ae005'));
reset role;
select public._sx_check(239, '관리자 입력도 다 차면 자동 마감', public._sx_state('00000000-0000-4000-8000-0000005ae005') = 'closed/full/cap/1');
select public._sx_check(240, '활동 로그: event.autoclose "정원이 차서 자동 마감"',
  exists (select 1 from public.audit_logs where action = 'event.autoclose' and target_id = '00000000-0000-4000-8000-0000005ae005'
           and summary like '%정원이 차서 자동 마감%'));
select public._sx_check(241, '방문자 접수로 생긴 자동 마감은 활동 로그에 적지 않음(원장님 결정 — 관리자 활동만)',
  not exists (select 1 from public.audit_logs where action = 'event.autoclose' and target_id = '00000000-0000-4000-8000-0000005ae001'));

-- 새 일정: 마감 까닭 · 넘어 받기를 보내도 DB 가 비움(넣기에도 events_seats)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0001","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(243, '총괄: 까닭 full · 넘어 받기 켠 새 일정 넣기', 'ok:1',
  $q$insert into public.events (id, center_id, title, event_at, status, capacity, closed_reason, over_capacity_ok)
     values ('00000000-0000-4000-8000-0000005ae008', 'songdo', '[가짜]새 일정', now() + interval '40 days', 'draft', 2, 'full', true)$q$);
reset role;
select public._sx_check(244, '새 일정은 까닭 없음 · 넘어 받기 꺼짐(보낸 값은 버림)', public._sx_state('00000000-0000-4000-8000-0000005ae008') = 'open/-/cap/0');

-- 센터 관리자가 취소를 되살려 정원에 닿음 → 정원이 차서 마감 · 활동 로그
insert into public.inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed, status)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000005ae009', '[가짜]되살림', '01000000000', true, 'canceled');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(245, '송도 관리자: 취소를 예약확정으로 되살림', 'ok:1',
  $q$update public.inquiries set status = 'booked' where event_id = '00000000-0000-4000-8000-0000005ae009'$q$);
reset role;
select public._sx_check(246, '되살려 정원에 닿으면 정원이 차서 마감', public._sx_state('00000000-0000-4000-8000-0000005ae009') = 'closed/full/cap/1');
select public._sx_check(247, '활동 로그: 되살려 닫힌 것도 event.autoclose',
  exists (select 1 from public.audit_logs where action = 'event.autoclose' and target_id = '00000000-0000-4000-8000-0000005ae009'));

-- ===== 3xx 명단 내려받기 기록 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_check(301, '송도 관리자: 송도 예약 명단 내려받기 됨', public.admin_export_check('inquiries', 'songdo'));
select public._sx_check(302, '송도 관리자: 청라 예약 명단 안 됨', not public.admin_export_check('inquiries', 'cheongna'));
select public._sx_check(303, '송도 관리자: 5개 센터 전체 안 됨', not public.admin_export_check('inquiries', null));
select public._sx_check(304, '송도 관리자: 합격 실적 안 됨', not public.admin_export_check('results', null));
select public._sx_try(305, '송도 관리자: 송도 명단 기록', 'ok:1',
  $q$select public.admin_export_log('inquiries', 'songdo', 3, '{"status":"new","kind":"event","event":"00000000-0000-4000-8000-0000005ae001","received_from":"2026-12-01","received_to":"2026-12-31","visit_from":"2026-12-20","hidden":false,"search":true}')$q$);
select public._sx_try(306, '송도 관리자: 청라 이름으로 기록 거절', 'fail:42501', $q$select public.admin_export_log('inquiries', 'cheongna', 3, '{}')$q$);
select public._sx_try(307, '송도 관리자: 5개 센터 전체로 기록 거절', 'fail:42501', $q$select public.admin_export_log('inquiries', null, 3, '{}')$q$);
select public._sx_try(308, '송도 관리자: 합격 실적 기록 거절', 'fail:42501', $q$select public.admin_export_log('results', null, 3, '{}')$q$);
select public._sx_try(309, '송도 관리자: 다른 센터 예약은 읽히지 않음(RLS 그대로)', 'ok:0',
  $q$select 1 from public.inquiries where center_id = 'cheongna'$q$);
select public._sx_try(310, '찾는 글 같은 모르는 조건 거절', 'fail:22023', $q$select public.admin_export_log('inquiries', 'songdo', 3, '{"q":"김민수"}')$q$);
select public._sx_try(311, '틀린 상태 값 거절', 'fail:22023', $q$select public.admin_export_log('inquiries', 'songdo', 3, '{"status":"김민수"}')$q$);
select public._sx_try(312, '찾기 칸에 글 넣기 거절(참 · 거짓만)', 'fail:22023', $q$select public.admin_export_log('inquiries', 'songdo', 3, '{"search":"01012345678"}')$q$);
select public._sx_try(313, '건수 음수 거절', 'fail:22023', $q$select public.admin_export_log('inquiries', 'songdo', -1, '{}')$q$);
select public._sx_try(314, '건수 5001 거절(예약함 상한 5000)', 'fail:22023', $q$select public.admin_export_log('inquiries', 'songdo', 5001, '{}')$q$);
select public._sx_try(315, '모르는 종류 거절', 'fail:22023', $q$select public.admin_export_log('admins', 'songdo', 1, '{}')$q$);
select public._sx_try(316, '센터 관리자는 활동 로그를 읽지 못함', 'ok:0', $q$select 1 from public.audit_logs$q$);
reset role;
select public._sx_check(317, '기록: 누가(관리자 이름 · 권한 — DB 가 적음) · 어느 센터 · 몇 건 · 조건',
  exists (select 1 from public.audit_logs
           where action = 'inquiry.export' and category = 'inquiry' and target_type = 'inquiries'
             and actor_id = '00000000-0000-4000-8000-0000005a0002' and actor_name = '[가짜]송도' and actor_role = 'manager'
             and center_id = 'songdo' and created_at = now()
             and summary = '예약 명단 내려받기: 송도센터 3건'
             and (meta ->> 'rows')::int = 3
             and meta ->> 'conditions' = '설명회 [가짜]정원 2 설명회 · 종류 설명회·간담회·행사 참석 · 접수 2026-12-01 · 접수 ~2026-12-31 · 글자 찾기 씀(찾은 글은 적지 않음) · 상태 새 예약 · 희망 날짜 2026-12-20'));
select public._sx_check(318, '기록에 개인정보 · 찾는 글 없음', not exists (select 1 from public.audit_logs where action = 'inquiry.export' and (summary || meta::text) ~ '김민수|010\d'));
select public._sx_check(319, '함수는 행위자를 받지 않는다(인자 넷 — 이름 · 권한 · 시각은 서버가)',
  (select pronargs = 4 from pg_proc where proname = 'admin_export_log'));

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0001","role":"authenticated"}', true);
set local role authenticated;
select public._sx_check(320, '총괄: 5개 센터 전체 · 합격 실적 됨', public.admin_export_check('inquiries', null) and public.admin_export_check('results', null) and public.admin_export_check('inquiries', 'cheongna'));
select public._sx_try(321, '총괄: 전체 예약 명단 기록', 'ok:1', $q$select public.admin_export_log('inquiries', null, 10, '{"hidden":true}')$q$);
select public._sx_try(322, '총괄: 합격 실적 기록', 'ok:1', $q$select public.admin_export_log('results', 'songdo', 7, '{"center":"songdo","category":"science_hs","visible":"shown"}')$q$);
select public._sx_try(323, '총괄: 없는 센터 거절', 'fail:22023', $q$select public.admin_export_log('inquiries', 'nowhere', 1, '{}')$q$);
reset role;
select public._sx_check(324, '총괄 기록: 5개 센터 전체 · 숨긴 예약만',
  exists (select 1 from public.audit_logs where action = 'inquiry.export' and actor_role = 'owner' and center_id is null
           and summary = '예약 명단 내려받기: 5개 센터 전체 10건' and meta ->> 'conditions' = '숨긴 예약만'));
select public._sx_check(325, '합격 실적 기록: result.export · 조건',
  exists (select 1 from public.audit_logs where action = 'result.export' and category = 'result' and summary = '합격 실적 내려받기: 송도센터 7건'
           and meta ->> 'conditions' = '구분 science_hs · 보이는 센터 송도센터 · 공개만'));

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0002","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(328, '송도 관리자: 청라 일정을 조건에 넣은 기록 거절', 'fail:22023',
  $q$select public.admin_export_log('inquiries', 'songdo', 1, '{"event":"00000000-0000-4000-8000-0000005ae007"}')$q$);
reset role;
select public._sx_check(329, '다른 센터 일정 제목은 활동 로그에 적히지 않음', not exists (select 1 from public.audit_logs where (summary || meta::text) like '%청라 비밀%'));

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0004","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(326, '꺼진 총괄 계정: 기록 거절', 'fail:42501', $q$select public.admin_export_log('inquiries', null, 1, '{}')$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005a0005","role":"authenticated"}', true);
set local role authenticated;
select public._sx_try(327, '관리자가 아닌 로그인: 기록 거절', 'fail:42501', $q$select public.admin_export_log('inquiries', 'songdo', 1, '{}')$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 9xx 되돌림 · 다시 적용 =====
select public._sx_try(901, '불참 예약이 있으면 되돌림이 멈춤(아무것도 바꾸지 않음)', 'fail:55000', $rv$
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
$rv$);
select public._sx_check(902, '멈춘 되돌림 뒤에도 칸 · 함수 그대로',
  (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name in ('closed_reason', 'over_capacity_ok'))
  and to_regprocedure('public.admin_export_log(text, text, integer, jsonb)') is not null);
update public.inquiries set status = 'canceled' where status = 'no_show';
-- ---- 되돌림 SX 본문 다시 시작 ----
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
-- ---- 되돌림 SX 본문 다시 끝 ----
select public._sx_check(903, '되돌림: 칸 · 제약 · 트리거 · 함수 없음',
  (select count(*) = 0 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name in ('closed_reason', 'over_capacity_ok'))
  and not exists (select 1 from pg_trigger where tgrelid = 'public.events'::regclass and tgname = 'events_seats')
  and not exists (select 1 from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_seats_restore')
  and to_regprocedure('public.inquiries_seats_restore()') is null
  and to_regprocedure('public.admin_export_log(text, text, integer, jsonb)') is null
  and to_regprocedure('public.admin_export_check(text, text)') is null
  and to_regprocedure('public.event_seat_count(uuid)') is null);
select public._sx_check(904, '되돌림: 상태 제약은 불참 없는 다섯 값',
  (select pg_get_constraintdef(oid) not like '%no_show%' and pg_get_constraintdef(oid) like '%canceled%'
     from pg_constraint where conrelid = 'public.inquiries'::regclass and conname = 'inquiries_status_check'));
select public._sx_check(905, '되돌림: 닫힌 일정은 닫힌 채', (select is_closed from public.events where id = '00000000-0000-4000-8000-0000005ae001'));
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._sx_try_msg(906, '되돌림: 신청 가드는 5E 문구(정원 까닭 없음)', '신청이 마감된 설명회입니다.',
  $q$insert into public.inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed)
     values ('songdo', 'event', '00000000-0000-4000-8000-0000005ae005', '[가짜]신청', '01000000000', true)$q$);
reset role;
select set_config('request.jwt.claims', '', true);
-- ---- 묶음 SX 본문 마지막 시작 ----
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
-- ---- 묶음 SX 본문 마지막 끝 ----
select public._sx_check(907, '되돌린 뒤 다시 적용: 칸 · 트리거 · 함수 있음',
  (select count(*) = 2 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name in ('closed_reason', 'over_capacity_ok'))
  and exists (select 1 from pg_trigger where tgrelid = 'public.events'::regclass and tgname = 'events_seats')
  and exists (select 1 from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_seats_restore')
  and to_regprocedure('public.admin_export_log(text, text, integer, jsonb)') is not null);

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._sx_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._sx_result where got is distinct from expected;
  raise exception '%', format('SEATS_EXPORT_TEST total=%s mismatches=%s%s', n, x, case when x > 0 then E'\n' || r else '' end);
end $$;
rollback;
