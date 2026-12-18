-- =====================================================================
-- 묶음 IE(예약 내용 고치기 · 관리자 직접 예약 넣기) 시험 — supabase/inquiry-admin-edit.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표 · 칸 · 함수 · 트리거 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 IE 도 이 거래 안에서만 적용한다(두 번 — 다시 실행해도 같은지). 본문은 supabase/inquiry-admin-edit.sql 의 "묶음 IE 본문",
--     되돌림은 supabase/inquiry-admin-edit-revert.sql 의 "되돌림 IE 본문"과 글자 그대로 같다(supabase/tests/inquiry-admin-edit-pglite.test.mjs 가 확인).
--   * 가짜 계정 4개(이메일 @example.invalid, id …00006e0001~6e0004)와 가짜 일정 · 예약([가짜] 표시), 시험 도구(표 public._ie_result,
--     함수 public._ie_try · _ie_try_msg · _ie_check)는 거래 안에서만 존재한다.
-- 실행 대상: 묶음 SX(seats-export.sql)가 적용된 DB. 묶음 MC(multi-center.sql)는 있어도 없어도 같은 수 — 더 맡은 센터 시험(204 · 416)은
--   MC 가 있으면 "된다", 없으면 "42501" 을 기대한다(MC 전에는 대표 센터만). 운영 DB 와 PGlite 모두 같은 수.
-- 실행(승인 뒤에만 — inquiry-admin-edit.sql 머리말 적용 차례 1):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/inquiry-admin-edit-test.sql
-- 결과: 오류 문구 "INQUIRY_ADMIN_EDIT_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 칸 · 권한 · 2xx 직접 넣기 · 3xx 넣기와 정원 · 4xx 고치기 · 일정 옮기기 · 9xx 되돌림 · 다시 적용
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._ie_result (seq int, label text, expected text, got text);
grant select, insert on public._ie_result to anon, authenticated, service_role;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>' 를 남긴다
create function public._ie_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._ie_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._ie_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
-- p_sql 이 거절될 때의 문구(관리자 화면이 이 문구로 안내 · 확인 창을 고른다)
create function public._ie_try_msg(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
begin
  begin
    execute p_sql;
    insert into public._ie_result values (p_seq, p_label, p_expected, 'ok');
  exception when others then
    insert into public._ie_result values (p_seq, p_label, p_expected, sqlerrm);
  end;
end $f$;
create function public._ie_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._ie_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._ie_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._ie_try_msg(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._ie_check(int, text, boolean) to anon, authenticated, service_role;

-- ===== 시험 계정 · 일정 · 예약(거래 안에서만) =====
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000006e0001', 'ie-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000006e0002', 'ie-songdo@example.invalid'),
  ('00000000-0000-4000-8000-0000006e0003', 'ie-cheongna@example.invalid'),
  ('00000000-0000-4000-8000-0000006e0004', 'ie-nobody@example.invalid');
insert into public.admins (id, name, role, center_id, is_active) values
  ('00000000-0000-4000-8000-0000006e0001', '[가짜]총괄', 'owner', null, true),
  ('00000000-0000-4000-8000-0000006e0002', '[가짜]송도', 'manager', 'songdo', true),
  ('00000000-0000-4000-8000-0000006e0003', '[가짜]청라', 'manager', 'cheongna', true);
-- 묶음 MC 가 있으면 송도 관리자가 시흥배곧을 더 맡는다(없으면 대표 센터만 — 204 · 416 의 기대가 바뀜)
do $mc$
begin
  if to_regclass('public.admin_centers') is not null then
    execute $q$insert into public.admin_centers (admin_id, center_id) values ('00000000-0000-4000-8000-0000006e0002', 'baegot')$q$;
  end if;
end
$mc$;
-- 넣기: E1 정원 1(가득 차 자동 마감됨) · E2 관리자 마감 · E3 신청 기간 끝 · E4 이미 시작 · E5 청라 · E6 정원 1 열림 · E7 정원 2(방문자 SX 규칙)
-- 옮기기: M1 정원 2 · M2 정원 1 빈 · M3 정원 1(가득 차 마감됨) · M4 공통(센터 없음) · M5 청라
-- 다시 연 일정(5xx — [마감 풀기] 뒤 다시 차면 또 저절로 마감, SX 와 같게): R1 정원 2 방문자 · R2 정원 2 관리자 넣기 · R3 정원 1 옮기기 · R4 옮길 예약이 있는 곳 · R5 정원 1 찬 채로 다시 엶
insert into public.events (id, center_id, title, event_at, apply_until, status, capacity, is_closed) values
  ('00000000-0000-4000-8000-0000006ee001', 'songdo', '[가짜]찬 설명회', now() + interval '30 days', null, 'published', 1, false),
  ('00000000-0000-4000-8000-0000006ee002', 'songdo', '[가짜]관리자 마감 설명회', now() + interval '30 days', null, 'published', 5, true),
  ('00000000-0000-4000-8000-0000006ee003', 'songdo', '[가짜]기간 끝 설명회', now() + interval '30 days', now() - interval '1 day', 'published', 5, false),
  ('00000000-0000-4000-8000-0000006ee004', 'songdo', '[가짜]시작한 설명회', now() - interval '1 hour', null, 'published', 5, false),
  ('00000000-0000-4000-8000-0000006ee005', 'cheongna', '[가짜]청라 설명회', now() + interval '30 days', null, 'published', 5, false),
  ('00000000-0000-4000-8000-0000006ee006', 'songdo', '[가짜]정원 1 설명회', now() + interval '30 days', null, 'published', 1, false),
  ('00000000-0000-4000-8000-0000006ee007', 'songdo', '[가짜]정원 2 설명회', now() + interval '30 days', null, 'published', 2, false),
  ('00000000-0000-4000-8000-0000006ee011', 'songdo', '[가짜]옮기기 정원 2', now() + interval '20 days', null, 'published', 2, false),
  ('00000000-0000-4000-8000-0000006ee012', 'songdo', '[가짜]옮기기 정원 1 빈', now() + interval '20 days', null, 'published', 1, false),
  ('00000000-0000-4000-8000-0000006ee013', 'songdo', '[가짜]옮기기 정원 1 찬', now() + interval '20 days', null, 'published', 1, false),
  ('00000000-0000-4000-8000-0000006ee014', null, '[가짜]공통 설명회', now() + interval '20 days', null, 'published', 10, false),
  ('00000000-0000-4000-8000-0000006ee015', 'cheongna', '[가짜]옮기기 청라', now() + interval '20 days', null, 'published', 10, false),
  ('00000000-0000-4000-8000-0000006ee021', 'songdo', '[가짜]다시 연 정원 2(방문자)', now() + interval '25 days', null, 'published', 2, false),
  ('00000000-0000-4000-8000-0000006ee022', 'songdo', '[가짜]다시 연 정원 2(관리자)', now() + interval '25 days', null, 'published', 2, false),
  ('00000000-0000-4000-8000-0000006ee023', 'songdo', '[가짜]다시 연 정원 1(옮기기)', now() + interval '25 days', null, 'published', 1, false),
  ('00000000-0000-4000-8000-0000006ee024', 'songdo', '[가짜]다시 연 일정으로 옮길 곳', now() + interval '25 days', null, 'published', 10, false),
  ('00000000-0000-4000-8000-0000006ee025', 'songdo', '[가짜]찬 채로 다시 연 정원 1', now() + interval '25 days', null, 'published', 1, false);
-- E1 · M3 를 정원만큼 채운다(신청 가드가 'full' 로 닫음) · 옮길 예약 · 고칠 예약
insert into public.inquiries (id, center_id, kind, event_id, preferred_date, preferred_time, subject, student_name, school, grade, parent_phone, privacy_agreed, status) values
  ('00000000-0000-4000-8000-0000006ea001', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee001', null, null, null, '[가짜]먼저', '송도초', '초3', '01000000000', true, 'new'),
  ('00000000-0000-4000-8000-0000006ea013', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee013', null, null, null, '[가짜]찬자리', '송도초', '초3', '01000000000', true, 'new'),
  ('00000000-0000-4000-8000-0000006ea101', 'songdo', 'test', null, current_date + 8 - extract(dow from current_date)::int, '평일 16:00–18:00', 'math', '[가짜]고칠', '송도초', '초4', '01011112222', true, 'new'),
  ('00000000-0000-4000-8000-0000006ea102', 'cheongna', 'test', null, current_date + 8 - extract(dow from current_date)::int, '평일 16:00–18:00', 'math', '[가짜]청라', '청라초', '초4', '01011112222', true, 'new'),
  ('00000000-0000-4000-8000-0000006ea103', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee011', null, null, null, '[가짜]옮길', '송도초', '초5', '01033334444', true, 'new'),
  ('00000000-0000-4000-8000-0000006ea104', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee011', null, null, null, '[가짜]취소한', '송도초', '초5', '01033334444', true, 'canceled'),
  ('00000000-0000-4000-8000-0000006ea105', 'baegot', 'consult', null, current_date + 8 - extract(dow from current_date)::int, '평일 16:00–18:00', null, '[가짜]배곧', '배곧초', '초6', '01055556666', true, 'new');
update public.inquiries set method = 'phone' where id = '00000000-0000-4000-8000-0000006ea105';
-- R1 · R2 · R3 · R5 를 정원만큼 채워 'full' 로 닫고, R4 에 옮길 예약 셋
insert into public.inquiries (id, center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed, status) values ('00000000-0000-4000-8000-0000006ea211', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee021', '[가짜]R1가', '송도초', '초3', '01000000000', true, 'new');
insert into public.inquiries (id, center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed, status) values ('00000000-0000-4000-8000-0000006ea212', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee021', '[가짜]R1나', '송도초', '초3', '01000000000', true, 'new');
insert into public.inquiries (id, center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed, status) values ('00000000-0000-4000-8000-0000006ea221', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee022', '[가짜]R2가', '송도초', '초3', '01000000000', true, 'new');
insert into public.inquiries (id, center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed, status) values ('00000000-0000-4000-8000-0000006ea222', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee022', '[가짜]R2나', '송도초', '초3', '01000000000', true, 'new');
insert into public.inquiries (id, center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed, status) values ('00000000-0000-4000-8000-0000006ea231', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee023', '[가짜]R3가', '송도초', '초3', '01000000000', true, 'new');
insert into public.inquiries (id, center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed, status) values ('00000000-0000-4000-8000-0000006ea241', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee024', '[가짜]R4가', '송도초', '초3', '01000000000', true, 'new');
insert into public.inquiries (id, center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed, status) values ('00000000-0000-4000-8000-0000006ea242', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee024', '[가짜]R4나', '송도초', '초3', '01000000000', true, 'new');
insert into public.inquiries (id, center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed, status) values ('00000000-0000-4000-8000-0000006ea251', 'songdo', 'event', '00000000-0000-4000-8000-0000006ee025', '[가짜]R5가', '송도초', '초3', '01000000000', true, 'new');

-- ===== 묶음 IE 적용(거래 안에서만 — 두 번) =====
-- ---- 묶음 IE 본문 시작 ----
do $ie$
declare
  v_guard text;
begin
  if to_regprocedure('public.event_seat_count(uuid)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'closed_reason')
     or not exists (select 1 from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_seats_restore') then
    raise exception '묶음 SX(seats-export.sql)가 먼저 적용되어야 합니다. 아무것도 바꾸지 않고 멈춥니다.' using errcode = '55000';
  end if;
  v_guard := md5(replace(pg_get_functiondef('public.inquiries_event_guard()'::regprocedure), E'\r', ''));
  if v_guard not in ('5c624518d848e47eb6087ea096ebe6d6', 'a680dedfacc092f32f9a2215405ea5e9') then
    raise exception '신청 가드(inquiries_event_guard) 본문이 저장소의 묶음 SX · IE 와 다릅니다(md5 %). 아무것도 바꾸지 않고 멈춥니다.', v_guard
      using errcode = '55000';
  end if;
end
$ie$;

-- IE-1 칸 셋
alter table public.inquiries
  add column if not exists entered_by      uuid,
  add column if not exists entered_by_name text,
  add column if not exists privacy_method  text not null default 'form';
alter table public.inquiries drop constraint if exists inquiries_privacy_method_chk;
alter table public.inquiries add constraint inquiries_privacy_method_chk check (privacy_method in ('form', 'verbal'));
comment on column public.inquiries.entered_by is '직접 넣은 관리자 id(외래 키 없음). 비면 방문자 예약. DB 트리거 inquiries_entry_stamp 가 적는다(묶음 IE)';
comment on column public.inquiries.entered_by_name is '직접 넣은 관리자 이름(넣을 때 그대로). DB 트리거 inquiries_entry_stamp 가 적는다(묶음 IE)';
comment on column public.inquiries.privacy_method is '개인정보 동의 방법: form(방문자 양식 체크) · verbal(관리자가 전화 · 방문으로 구두 안내함). DB 트리거가 정한다(묶음 IE)';

-- IE-2 관리자 입력 표시 · 일요일 막기
create or replace function public.inquiries_entry_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $st$
declare
  v_uid uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    new.entered_by := old.entered_by;
    new.entered_by_name := old.entered_by_name;
    new.privacy_method := old.privacy_method;
    if new.preferred_date is distinct from old.preferred_date and new.preferred_date is not null
       and extract(dow from new.preferred_date) = 0 then
      raise exception '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.' using errcode = '22023';
    end if;
    return new;
  end if;
  if coalesce(current_setting('weiz.inquiry_admin_entry', true), '') = 'on'
     and v_uid is not null and public.can_manage(new.center_id) then
    new.entered_by := v_uid;
    new.entered_by_name := (select left(nullif(btrim(a.name), ''), 60) from public.admins a where a.id = v_uid);
    new.privacy_method := 'verbal';
    if new.preferred_date is not null and extract(dow from new.preferred_date) = 0 then
      raise exception '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.' using errcode = '22023';
    end if;
  else
    new.entered_by := null;
    new.entered_by_name := null;
    new.privacy_method := 'form';
  end if;
  return new;
end
$st$;
revoke all on function public.inquiries_entry_stamp() from public, anon, authenticated;
drop trigger if exists inquiries_entry_stamp on public.inquiries;
create trigger inquiries_entry_stamp before insert or update on public.inquiries
  for each row execute function public.inquiries_entry_stamp();

-- IE-3 신청 접수 막기 + 자동 마감(SX 와 같고, 관리자가 "찬 일정이어도 넣음"으로 부른 넣기만 넘김)
create or replace function public.inquiries_event_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e record;
  n int;
  v_over boolean;
begin
  if new.event_id is null then return new; end if;
  -- 관리자가 확인하고 넣는 넣기(inquiry_admin_create 의 p_full_ok): 그 센터를 맡은 관리자만
  v_over := coalesce(current_setting('weiz.inquiry_full_ok', true), '') = 'on'
            and auth.uid() is not null and public.can_manage(new.center_id);
  -- 같은 일정의 신청은 일정 줄을 잠가 한 줄씩(마지막 자리를 두 사람이 함께 가져가지 않게)
  select center_id, status, is_closed, closed_reason, over_capacity_ok, capacity, event_at, apply_until into e
    from public.events where id = new.event_id for update;
  if not found or e.status <> 'published' then
    raise exception '신청할 수 없는 설명회입니다.' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '고른 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if v_over then
    if now() >= e.event_at then
      raise exception '이미 시작했거나 지난 설명회입니다.' using errcode = '42501';
    end if;
  else
    if e.is_closed then
      if e.closed_reason = 'full' then
        raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
      end if;
      raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if now() >= coalesce(e.apply_until, e.event_at) then
      raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
    end if;
  end if;
  if e.capacity is not null and coalesce(new.status, 'new') not in ('canceled', 'no_show') then
    n := public.event_seat_count(new.event_id);
    if n >= e.capacity and not e.over_capacity_ok and not v_over then
      raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if not e.is_closed and n < e.capacity and n + 1 >= e.capacity then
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

-- IE-3b 예약을 다른 일정으로 옮기기(정원 · 마감 · 기간 · 센터)
create or replace function public.inquiries_event_move() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $mv$
declare
  e record;
  n int;
  v_over boolean;
begin
  if new.event_id is not distinct from old.event_id then return new; end if;
  if new.kind = 'event' and new.event_id is null then
    raise exception '설명회 참석 예약은 일정을 비울 수 없습니다.' using errcode = '22023';
  end if;
  if new.kind <> 'event' and new.event_id is not null then
    raise exception '설명회 참석 예약만 일정을 고를 수 있습니다.' using errcode = '22023';
  end if;
  if new.event_id is null then return new; end if;
  v_over := coalesce(current_setting('weiz.inquiry_full_ok', true), '') = 'on'
            and auth.uid() is not null and public.can_manage(new.center_id);
  -- 두 일정 줄을 id 순서로 잠근다(두 관리자가 서로 반대로 옮겨도 엇갈려 멈추지 않게)
  perform 1 from public.events where id in (old.event_id, new.event_id) order by id for update;
  select center_id, status, is_closed, closed_reason, over_capacity_ok, capacity, event_at, apply_until into e
    from public.events where id = new.event_id;
  if not found or e.status <> 'published' then
    raise exception '옮길 수 없는 설명회입니다(공개되지 않았거나 없음).' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '이 예약 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if v_over then
    if now() >= e.event_at then
      raise exception '이미 시작했거나 지난 설명회입니다.' using errcode = '42501';
    end if;
  else
    if e.is_closed then
      if e.closed_reason = 'full' then
        raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
      end if;
      raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if now() >= coalesce(e.apply_until, e.event_at) then
      raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
    end if;
  end if;
  if e.capacity is not null and coalesce(new.status, 'new') not in ('canceled', 'no_show') then
    n := public.event_seat_count(new.event_id);
    if n >= e.capacity and not e.over_capacity_ok and not v_over then
      raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if not e.is_closed and n < e.capacity and n + 1 >= e.capacity then
      update public.events
         set is_closed = true, closed_reason = 'full', closed_at = now(), closed_by = null, over_capacity_ok = false
       where id = new.event_id;
    end if;
  end if;
  return new;
end
$mv$;
revoke all on function public.inquiries_event_move() from public, anon, authenticated;
drop trigger if exists inquiries_event_move on public.inquiries;
create trigger inquiries_event_move before update of event_id on public.inquiries
  for each row execute function public.inquiries_event_move();

-- IE-4 관리자 함수
create or replace function public.inquiry_admin_ready() returns boolean
language sql stable security definer set search_path = public, pg_temp as $rd$
  select auth.uid() is not null and exists (select 1 from public.admins a where a.id = auth.uid() and coalesce(a.is_active, true))
$rd$;

-- 값 꼴 확인(두 함수가 함께 쓴다 — 안에서만)
create or replace function public.inquiry_admin_check(p_kind text, v jsonb, p_new boolean) returns void
language plpgsql immutable set search_path = public, pg_temp as $ck$
declare
  k text;
  t text;
begin
  for k in select x from jsonb_object_keys(v) as x loop
    if jsonb_typeof(v -> k) not in ('string', 'null', 'boolean') then
      raise exception '값 꼴이 맞지 않습니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  if p_new or v ? 'student_name' then
    t := btrim(coalesce(v ->> 'student_name', ''));
    if char_length(t) < 2 or char_length(t) > 20 then
      raise exception '학생 이름은 2~20자로 적어 주세요.' using errcode = '22023';
    end if;
  end if;
  if p_new or v ? 'grade' then
    t := btrim(coalesce(v ->> 'grade', ''));
    if t = '' or char_length(t) > 20 then
      raise exception '학년을 골라 주세요.' using errcode = '22023';
    end if;
  end if;
  if (p_new or v ? 'school') and char_length(btrim(coalesce(v ->> 'school', ''))) > 40 then
    raise exception '학교 이름은 40자 이내로 적어 주세요.' using errcode = '22023';
  end if;
  if (p_new or v ? 'parent_phone') and coalesce(v ->> 'parent_phone', '') !~ '^01[016789][0-9]{7,8}$' then
    raise exception '학부모 휴대전화 번호를 확인해 주세요.' using errcode = '22023';
  end if;
  if p_kind = 'event' then
    if (p_new or v ? 'event_id') and coalesce(v ->> 'event_id', '') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception '참석할 설명회를 골라 주세요.' using errcode = '22023';
    end if;
    if nullif(v ->> 'preferred_date', '') is not null or nullif(v ->> 'preferred_time', '') is not null
       or nullif(v ->> 'subject', '') is not null or nullif(v ->> 'method', '') is not null or nullif(v ->> 'message', '') is not null then
      raise exception '설명회 참석 예약은 희망 일시 · 과목 · 상담 방식 · 관심 분야를 받지 않습니다.' using errcode = '22023';
    end if;
  else
    if nullif(v ->> 'event_id', '') is not null then
      raise exception '설명회 참석 예약만 일정을 고를 수 있습니다.' using errcode = '22023';
    end if;
    if (p_new or v ? 'preferred_date') and coalesce(v ->> 'preferred_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception '희망 날짜를 골라 주세요.' using errcode = '22023';
    end if;
    if (p_new or v ? 'preferred_time') and (btrim(coalesce(v ->> 'preferred_time', '')) = '' or char_length(v ->> 'preferred_time') > 40) then
      raise exception '희망 시간을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind = 'test' and (p_new or v ? 'subject') and coalesce(v ->> 'subject', '') not in ('math', 'science', 'both') then
      raise exception '과목을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind <> 'test' and nullif(v ->> 'subject', '') is not null then
      raise exception '과목은 진단 테스트 예약만 받습니다.' using errcode = '22023';
    end if;
    if p_kind = 'consult' and (p_new or v ? 'method') and coalesce(v ->> 'method', '') not in ('visit', 'phone') then
      raise exception '상담 방식을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind <> 'consult' and nullif(v ->> 'method', '') is not null then
      raise exception '상담 방식은 상담 예약만 받습니다.' using errcode = '22023';
    end if;
    if char_length(coalesce(v ->> 'message', '')) > 500 then
      raise exception '관심 분야는 500자 이내로 적어 주세요.' using errcode = '22023';
    end if;
  end if;
end
$ck$;
-- 두 함수가 부른 사람 권한으로 돌므로 authenticated 에게 실행을 준다(값만 보고 아무것도 읽거나 쓰지 않는다)
revoke all on function public.inquiry_admin_check(text, jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_check(text, jsonb, boolean) to authenticated;

create or replace function public.inquiry_admin_update(p_id uuid, p_values jsonb, p_full_ok boolean default false) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $up$
declare
  v jsonb := coalesce(p_values, '{}'::jsonb);
  r record;
  k text;
  v_from_closed boolean := false;
  v_moved boolean := false;
begin
  if auth.uid() is null then
    raise exception '로그인한 관리자만 고칠 수 있습니다.' using errcode = '42501';
  end if;
  if jsonb_typeof(v) <> 'object' then
    raise exception '값 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  for k in select x from jsonb_object_keys(v) as x loop
    if k not in ('student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'preferred_time', 'subject', 'method', 'event_id') then
      raise exception '고칠 수 없는 칸입니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  -- RLS(inq_manage_select — can_manage)가 가린 줄은 없는 줄과 같다
  select id, kind, center_id, event_id into r from public.inquiries where id = p_id;
  if not found then
    raise exception '고칠 수 없는 예약입니다(이미 지워졌거나 맡은 센터 예약이 아님).' using errcode = '42501';
  end if;
  perform public.inquiry_admin_check(r.kind, v, false);
  if v ? 'event_id' and nullif(v ->> 'event_id', '')::uuid is distinct from r.event_id then
    v_moved := true;
    select coalesce(is_closed, false) into v_from_closed from public.events where id = r.event_id;
    v_from_closed := coalesce(v_from_closed, false);
  end if;
  perform set_config('weiz.inquiry_full_ok', case when p_full_ok then 'on' else '' end, true);
  update public.inquiries set
    student_name   = case when v ? 'student_name' then btrim(v ->> 'student_name') else student_name end,
    school         = case when v ? 'school' then btrim(coalesce(v ->> 'school', '')) else school end,
    grade          = case when v ? 'grade' then btrim(v ->> 'grade') else grade end,
    parent_phone   = case when v ? 'parent_phone' then v ->> 'parent_phone' else parent_phone end,
    preferred_date = case when v ? 'preferred_date' then nullif(v ->> 'preferred_date', '')::date else preferred_date end,
    preferred_time = case when v ? 'preferred_time' then btrim(v ->> 'preferred_time') else preferred_time end,
    subject        = case when v ? 'subject' then nullif(v ->> 'subject', '') else subject end,
    method         = case when v ? 'method' then nullif(v ->> 'method', '') else method end,
    event_id       = case when v ? 'event_id' then nullif(v ->> 'event_id', '')::uuid else event_id end
  where id = p_id;
  if not found then
    perform set_config('weiz.inquiry_full_ok', '', true);
    raise exception '고칠 수 없는 예약입니다(이미 지워졌거나 맡은 센터 예약이 아님).' using errcode = '42501';
  end if;
  perform set_config('weiz.inquiry_full_ok', '', true);
  return jsonb_build_object('moved', v_moved, 'from_closed', v_moved and v_from_closed);
end
$up$;
revoke all on function public.inquiry_admin_update(uuid, jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_update(uuid, jsonb, boolean) to authenticated;

create or replace function public.inquiry_admin_create(p_values jsonb, p_full_ok boolean default false) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $cr$
declare
  v jsonb := coalesce(p_values, '{}'::jsonb);
  k text;
  v_kind text;
  v_center text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception '로그인한 관리자만 넣을 수 있습니다.' using errcode = '42501';
  end if;
  if jsonb_typeof(v) <> 'object' then
    raise exception '값 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  for k in select x from jsonb_object_keys(v) as x loop
    if k not in ('center_id', 'kind', 'event_id', 'subject', 'method', 'preferred_date', 'preferred_time',
                 'student_name', 'school', 'grade', 'parent_phone', 'message', 'privacy_verbal') then
      raise exception '넣을 수 없는 칸입니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  v_kind := v ->> 'kind';
  v_center := nullif(v ->> 'center_id', '');
  if v_kind is null or v_kind not in ('test', 'consult', 'event') then
    raise exception '예약 종류를 골라 주세요.' using errcode = '22023';
  end if;
  if v_center is null or not public.can_manage(v_center) then
    raise exception '맡은 센터에만 예약을 넣을 수 있습니다.' using errcode = '42501';
  end if;
  if coalesce(v -> 'privacy_verbal', 'false'::jsonb) <> 'true'::jsonb then
    raise exception '개인정보 수집 · 이용을 전화 · 방문으로 안내했는지 체크해 주세요.' using errcode = '22023';
  end if;
  perform public.inquiry_admin_check(v_kind, v - 'privacy_verbal' - 'center_id' - 'kind', true);
  perform set_config('weiz.inquiry_admin_entry', 'on', true);
  perform set_config('weiz.inquiry_full_ok', case when p_full_ok then 'on' else '' end, true);
  insert into public.inquiries (center_id, kind, event_id, subject, method, preferred_date, preferred_time,
                                student_name, school, grade, parent_phone, message, privacy_agreed)
  values (v_center, v_kind,
          case when v_kind = 'event' then (v ->> 'event_id')::uuid end,
          case when v_kind = 'test' then v ->> 'subject' end,
          case when v_kind = 'consult' then v ->> 'method' end,
          case when v_kind <> 'event' then (v ->> 'preferred_date')::date end,
          case when v_kind <> 'event' then btrim(v ->> 'preferred_time') end,
          btrim(v ->> 'student_name'), btrim(coalesce(v ->> 'school', '')), btrim(v ->> 'grade'), v ->> 'parent_phone',
          case when v_kind <> 'event' then nullif(btrim(coalesce(v ->> 'message', '')), '') end,
          true)
  returning id into v_id;
  perform set_config('weiz.inquiry_admin_entry', '', true);
  perform set_config('weiz.inquiry_full_ok', '', true);
  return v_id;
end
$cr$;
revoke all on function public.inquiry_admin_create(jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_create(jsonb, boolean) to authenticated;
revoke all on function public.inquiry_admin_ready() from public, anon;
grant execute on function public.inquiry_admin_ready() to authenticated;
-- ---- 묶음 IE 본문 끝 ----
-- ---- 묶음 IE 본문 다시 시작 ----
do $ie$
declare
  v_guard text;
begin
  if to_regprocedure('public.event_seat_count(uuid)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'closed_reason')
     or not exists (select 1 from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_seats_restore') then
    raise exception '묶음 SX(seats-export.sql)가 먼저 적용되어야 합니다. 아무것도 바꾸지 않고 멈춥니다.' using errcode = '55000';
  end if;
  v_guard := md5(replace(pg_get_functiondef('public.inquiries_event_guard()'::regprocedure), E'\r', ''));
  if v_guard not in ('5c624518d848e47eb6087ea096ebe6d6', 'a680dedfacc092f32f9a2215405ea5e9') then
    raise exception '신청 가드(inquiries_event_guard) 본문이 저장소의 묶음 SX · IE 와 다릅니다(md5 %). 아무것도 바꾸지 않고 멈춥니다.', v_guard
      using errcode = '55000';
  end if;
end
$ie$;

-- IE-1 칸 셋
alter table public.inquiries
  add column if not exists entered_by      uuid,
  add column if not exists entered_by_name text,
  add column if not exists privacy_method  text not null default 'form';
alter table public.inquiries drop constraint if exists inquiries_privacy_method_chk;
alter table public.inquiries add constraint inquiries_privacy_method_chk check (privacy_method in ('form', 'verbal'));
comment on column public.inquiries.entered_by is '직접 넣은 관리자 id(외래 키 없음). 비면 방문자 예약. DB 트리거 inquiries_entry_stamp 가 적는다(묶음 IE)';
comment on column public.inquiries.entered_by_name is '직접 넣은 관리자 이름(넣을 때 그대로). DB 트리거 inquiries_entry_stamp 가 적는다(묶음 IE)';
comment on column public.inquiries.privacy_method is '개인정보 동의 방법: form(방문자 양식 체크) · verbal(관리자가 전화 · 방문으로 구두 안내함). DB 트리거가 정한다(묶음 IE)';

-- IE-2 관리자 입력 표시 · 일요일 막기
create or replace function public.inquiries_entry_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $st$
declare
  v_uid uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    new.entered_by := old.entered_by;
    new.entered_by_name := old.entered_by_name;
    new.privacy_method := old.privacy_method;
    if new.preferred_date is distinct from old.preferred_date and new.preferred_date is not null
       and extract(dow from new.preferred_date) = 0 then
      raise exception '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.' using errcode = '22023';
    end if;
    return new;
  end if;
  if coalesce(current_setting('weiz.inquiry_admin_entry', true), '') = 'on'
     and v_uid is not null and public.can_manage(new.center_id) then
    new.entered_by := v_uid;
    new.entered_by_name := (select left(nullif(btrim(a.name), ''), 60) from public.admins a where a.id = v_uid);
    new.privacy_method := 'verbal';
    if new.preferred_date is not null and extract(dow from new.preferred_date) = 0 then
      raise exception '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.' using errcode = '22023';
    end if;
  else
    new.entered_by := null;
    new.entered_by_name := null;
    new.privacy_method := 'form';
  end if;
  return new;
end
$st$;
revoke all on function public.inquiries_entry_stamp() from public, anon, authenticated;
drop trigger if exists inquiries_entry_stamp on public.inquiries;
create trigger inquiries_entry_stamp before insert or update on public.inquiries
  for each row execute function public.inquiries_entry_stamp();

-- IE-3 신청 접수 막기 + 자동 마감(SX 와 같고, 관리자가 "찬 일정이어도 넣음"으로 부른 넣기만 넘김)
create or replace function public.inquiries_event_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e record;
  n int;
  v_over boolean;
begin
  if new.event_id is null then return new; end if;
  -- 관리자가 확인하고 넣는 넣기(inquiry_admin_create 의 p_full_ok): 그 센터를 맡은 관리자만
  v_over := coalesce(current_setting('weiz.inquiry_full_ok', true), '') = 'on'
            and auth.uid() is not null and public.can_manage(new.center_id);
  -- 같은 일정의 신청은 일정 줄을 잠가 한 줄씩(마지막 자리를 두 사람이 함께 가져가지 않게)
  select center_id, status, is_closed, closed_reason, over_capacity_ok, capacity, event_at, apply_until into e
    from public.events where id = new.event_id for update;
  if not found or e.status <> 'published' then
    raise exception '신청할 수 없는 설명회입니다.' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '고른 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if v_over then
    if now() >= e.event_at then
      raise exception '이미 시작했거나 지난 설명회입니다.' using errcode = '42501';
    end if;
  else
    if e.is_closed then
      if e.closed_reason = 'full' then
        raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
      end if;
      raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if now() >= coalesce(e.apply_until, e.event_at) then
      raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
    end if;
  end if;
  if e.capacity is not null and coalesce(new.status, 'new') not in ('canceled', 'no_show') then
    n := public.event_seat_count(new.event_id);
    if n >= e.capacity and not e.over_capacity_ok and not v_over then
      raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if not e.is_closed and n < e.capacity and n + 1 >= e.capacity then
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

-- IE-3b 예약을 다른 일정으로 옮기기(정원 · 마감 · 기간 · 센터)
create or replace function public.inquiries_event_move() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $mv$
declare
  e record;
  n int;
  v_over boolean;
begin
  if new.event_id is not distinct from old.event_id then return new; end if;
  if new.kind = 'event' and new.event_id is null then
    raise exception '설명회 참석 예약은 일정을 비울 수 없습니다.' using errcode = '22023';
  end if;
  if new.kind <> 'event' and new.event_id is not null then
    raise exception '설명회 참석 예약만 일정을 고를 수 있습니다.' using errcode = '22023';
  end if;
  if new.event_id is null then return new; end if;
  v_over := coalesce(current_setting('weiz.inquiry_full_ok', true), '') = 'on'
            and auth.uid() is not null and public.can_manage(new.center_id);
  -- 두 일정 줄을 id 순서로 잠근다(두 관리자가 서로 반대로 옮겨도 엇갈려 멈추지 않게)
  perform 1 from public.events where id in (old.event_id, new.event_id) order by id for update;
  select center_id, status, is_closed, closed_reason, over_capacity_ok, capacity, event_at, apply_until into e
    from public.events where id = new.event_id;
  if not found or e.status <> 'published' then
    raise exception '옮길 수 없는 설명회입니다(공개되지 않았거나 없음).' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '이 예약 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if v_over then
    if now() >= e.event_at then
      raise exception '이미 시작했거나 지난 설명회입니다.' using errcode = '42501';
    end if;
  else
    if e.is_closed then
      if e.closed_reason = 'full' then
        raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
      end if;
      raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if now() >= coalesce(e.apply_until, e.event_at) then
      raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
    end if;
  end if;
  if e.capacity is not null and coalesce(new.status, 'new') not in ('canceled', 'no_show') then
    n := public.event_seat_count(new.event_id);
    if n >= e.capacity and not e.over_capacity_ok and not v_over then
      raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if not e.is_closed and n < e.capacity and n + 1 >= e.capacity then
      update public.events
         set is_closed = true, closed_reason = 'full', closed_at = now(), closed_by = null, over_capacity_ok = false
       where id = new.event_id;
    end if;
  end if;
  return new;
end
$mv$;
revoke all on function public.inquiries_event_move() from public, anon, authenticated;
drop trigger if exists inquiries_event_move on public.inquiries;
create trigger inquiries_event_move before update of event_id on public.inquiries
  for each row execute function public.inquiries_event_move();

-- IE-4 관리자 함수
create or replace function public.inquiry_admin_ready() returns boolean
language sql stable security definer set search_path = public, pg_temp as $rd$
  select auth.uid() is not null and exists (select 1 from public.admins a where a.id = auth.uid() and coalesce(a.is_active, true))
$rd$;

-- 값 꼴 확인(두 함수가 함께 쓴다 — 안에서만)
create or replace function public.inquiry_admin_check(p_kind text, v jsonb, p_new boolean) returns void
language plpgsql immutable set search_path = public, pg_temp as $ck$
declare
  k text;
  t text;
begin
  for k in select x from jsonb_object_keys(v) as x loop
    if jsonb_typeof(v -> k) not in ('string', 'null', 'boolean') then
      raise exception '값 꼴이 맞지 않습니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  if p_new or v ? 'student_name' then
    t := btrim(coalesce(v ->> 'student_name', ''));
    if char_length(t) < 2 or char_length(t) > 20 then
      raise exception '학생 이름은 2~20자로 적어 주세요.' using errcode = '22023';
    end if;
  end if;
  if p_new or v ? 'grade' then
    t := btrim(coalesce(v ->> 'grade', ''));
    if t = '' or char_length(t) > 20 then
      raise exception '학년을 골라 주세요.' using errcode = '22023';
    end if;
  end if;
  if (p_new or v ? 'school') and char_length(btrim(coalesce(v ->> 'school', ''))) > 40 then
    raise exception '학교 이름은 40자 이내로 적어 주세요.' using errcode = '22023';
  end if;
  if (p_new or v ? 'parent_phone') and coalesce(v ->> 'parent_phone', '') !~ '^01[016789][0-9]{7,8}$' then
    raise exception '학부모 휴대전화 번호를 확인해 주세요.' using errcode = '22023';
  end if;
  if p_kind = 'event' then
    if (p_new or v ? 'event_id') and coalesce(v ->> 'event_id', '') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception '참석할 설명회를 골라 주세요.' using errcode = '22023';
    end if;
    if nullif(v ->> 'preferred_date', '') is not null or nullif(v ->> 'preferred_time', '') is not null
       or nullif(v ->> 'subject', '') is not null or nullif(v ->> 'method', '') is not null or nullif(v ->> 'message', '') is not null then
      raise exception '설명회 참석 예약은 희망 일시 · 과목 · 상담 방식 · 관심 분야를 받지 않습니다.' using errcode = '22023';
    end if;
  else
    if nullif(v ->> 'event_id', '') is not null then
      raise exception '설명회 참석 예약만 일정을 고를 수 있습니다.' using errcode = '22023';
    end if;
    if (p_new or v ? 'preferred_date') and coalesce(v ->> 'preferred_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception '희망 날짜를 골라 주세요.' using errcode = '22023';
    end if;
    if (p_new or v ? 'preferred_time') and (btrim(coalesce(v ->> 'preferred_time', '')) = '' or char_length(v ->> 'preferred_time') > 40) then
      raise exception '희망 시간을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind = 'test' and (p_new or v ? 'subject') and coalesce(v ->> 'subject', '') not in ('math', 'science', 'both') then
      raise exception '과목을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind <> 'test' and nullif(v ->> 'subject', '') is not null then
      raise exception '과목은 진단 테스트 예약만 받습니다.' using errcode = '22023';
    end if;
    if p_kind = 'consult' and (p_new or v ? 'method') and coalesce(v ->> 'method', '') not in ('visit', 'phone') then
      raise exception '상담 방식을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind <> 'consult' and nullif(v ->> 'method', '') is not null then
      raise exception '상담 방식은 상담 예약만 받습니다.' using errcode = '22023';
    end if;
    if char_length(coalesce(v ->> 'message', '')) > 500 then
      raise exception '관심 분야는 500자 이내로 적어 주세요.' using errcode = '22023';
    end if;
  end if;
end
$ck$;
-- 두 함수가 부른 사람 권한으로 돌므로 authenticated 에게 실행을 준다(값만 보고 아무것도 읽거나 쓰지 않는다)
revoke all on function public.inquiry_admin_check(text, jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_check(text, jsonb, boolean) to authenticated;

create or replace function public.inquiry_admin_update(p_id uuid, p_values jsonb, p_full_ok boolean default false) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $up$
declare
  v jsonb := coalesce(p_values, '{}'::jsonb);
  r record;
  k text;
  v_from_closed boolean := false;
  v_moved boolean := false;
begin
  if auth.uid() is null then
    raise exception '로그인한 관리자만 고칠 수 있습니다.' using errcode = '42501';
  end if;
  if jsonb_typeof(v) <> 'object' then
    raise exception '값 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  for k in select x from jsonb_object_keys(v) as x loop
    if k not in ('student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'preferred_time', 'subject', 'method', 'event_id') then
      raise exception '고칠 수 없는 칸입니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  -- RLS(inq_manage_select — can_manage)가 가린 줄은 없는 줄과 같다
  select id, kind, center_id, event_id into r from public.inquiries where id = p_id;
  if not found then
    raise exception '고칠 수 없는 예약입니다(이미 지워졌거나 맡은 센터 예약이 아님).' using errcode = '42501';
  end if;
  perform public.inquiry_admin_check(r.kind, v, false);
  if v ? 'event_id' and nullif(v ->> 'event_id', '')::uuid is distinct from r.event_id then
    v_moved := true;
    select coalesce(is_closed, false) into v_from_closed from public.events where id = r.event_id;
    v_from_closed := coalesce(v_from_closed, false);
  end if;
  perform set_config('weiz.inquiry_full_ok', case when p_full_ok then 'on' else '' end, true);
  update public.inquiries set
    student_name   = case when v ? 'student_name' then btrim(v ->> 'student_name') else student_name end,
    school         = case when v ? 'school' then btrim(coalesce(v ->> 'school', '')) else school end,
    grade          = case when v ? 'grade' then btrim(v ->> 'grade') else grade end,
    parent_phone   = case when v ? 'parent_phone' then v ->> 'parent_phone' else parent_phone end,
    preferred_date = case when v ? 'preferred_date' then nullif(v ->> 'preferred_date', '')::date else preferred_date end,
    preferred_time = case when v ? 'preferred_time' then btrim(v ->> 'preferred_time') else preferred_time end,
    subject        = case when v ? 'subject' then nullif(v ->> 'subject', '') else subject end,
    method         = case when v ? 'method' then nullif(v ->> 'method', '') else method end,
    event_id       = case when v ? 'event_id' then nullif(v ->> 'event_id', '')::uuid else event_id end
  where id = p_id;
  if not found then
    perform set_config('weiz.inquiry_full_ok', '', true);
    raise exception '고칠 수 없는 예약입니다(이미 지워졌거나 맡은 센터 예약이 아님).' using errcode = '42501';
  end if;
  perform set_config('weiz.inquiry_full_ok', '', true);
  return jsonb_build_object('moved', v_moved, 'from_closed', v_moved and v_from_closed);
end
$up$;
revoke all on function public.inquiry_admin_update(uuid, jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_update(uuid, jsonb, boolean) to authenticated;

create or replace function public.inquiry_admin_create(p_values jsonb, p_full_ok boolean default false) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $cr$
declare
  v jsonb := coalesce(p_values, '{}'::jsonb);
  k text;
  v_kind text;
  v_center text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception '로그인한 관리자만 넣을 수 있습니다.' using errcode = '42501';
  end if;
  if jsonb_typeof(v) <> 'object' then
    raise exception '값 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  for k in select x from jsonb_object_keys(v) as x loop
    if k not in ('center_id', 'kind', 'event_id', 'subject', 'method', 'preferred_date', 'preferred_time',
                 'student_name', 'school', 'grade', 'parent_phone', 'message', 'privacy_verbal') then
      raise exception '넣을 수 없는 칸입니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  v_kind := v ->> 'kind';
  v_center := nullif(v ->> 'center_id', '');
  if v_kind is null or v_kind not in ('test', 'consult', 'event') then
    raise exception '예약 종류를 골라 주세요.' using errcode = '22023';
  end if;
  if v_center is null or not public.can_manage(v_center) then
    raise exception '맡은 센터에만 예약을 넣을 수 있습니다.' using errcode = '42501';
  end if;
  if coalesce(v -> 'privacy_verbal', 'false'::jsonb) <> 'true'::jsonb then
    raise exception '개인정보 수집 · 이용을 전화 · 방문으로 안내했는지 체크해 주세요.' using errcode = '22023';
  end if;
  perform public.inquiry_admin_check(v_kind, v - 'privacy_verbal' - 'center_id' - 'kind', true);
  perform set_config('weiz.inquiry_admin_entry', 'on', true);
  perform set_config('weiz.inquiry_full_ok', case when p_full_ok then 'on' else '' end, true);
  insert into public.inquiries (center_id, kind, event_id, subject, method, preferred_date, preferred_time,
                                student_name, school, grade, parent_phone, message, privacy_agreed)
  values (v_center, v_kind,
          case when v_kind = 'event' then (v ->> 'event_id')::uuid end,
          case when v_kind = 'test' then v ->> 'subject' end,
          case when v_kind = 'consult' then v ->> 'method' end,
          case when v_kind <> 'event' then (v ->> 'preferred_date')::date end,
          case when v_kind <> 'event' then btrim(v ->> 'preferred_time') end,
          btrim(v ->> 'student_name'), btrim(coalesce(v ->> 'school', '')), btrim(v ->> 'grade'), v ->> 'parent_phone',
          case when v_kind <> 'event' then nullif(btrim(coalesce(v ->> 'message', '')), '') end,
          true)
  returning id into v_id;
  perform set_config('weiz.inquiry_admin_entry', '', true);
  perform set_config('weiz.inquiry_full_ok', '', true);
  return v_id;
end
$cr$;
revoke all on function public.inquiry_admin_create(jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_create(jsonb, boolean) to authenticated;
revoke all on function public.inquiry_admin_ready() from public, anon;
grant execute on function public.inquiry_admin_ready() to authenticated;
-- ---- 묶음 IE 본문 다시 끝 ----
-- ===== 1xx 칸 · 권한 =====
select public._ie_check(101, '칸 셋(entered_by · entered_by_name · privacy_method) 있음',
  (select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'inquiries'
     and column_name in ('entered_by', 'entered_by_name', 'privacy_method')));
select public._ie_check(102, '기존 예약은 방문자 양식 동의(form) · 넣은 사람 없음',
  (select bool_and(privacy_method = 'form' and entered_by is null) from public.inquiries where student_name like '[가짜]%'));
select public._ie_check(103, '두 번 적용해도 트리거 · 제약은 하나씩',
  (select count(*) = 2 from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname in ('inquiries_entry_stamp', 'inquiries_event_move'))
  and (select count(*) = 1 from pg_constraint where conrelid = 'public.inquiries'::regclass and conname = 'inquiries_privacy_method_chk'));
select public._ie_check(104, '방문자(anon)는 관리자 함수 셋을 실행할 수 없다',
  not has_function_privilege('anon', 'public.inquiry_admin_create(jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.inquiry_admin_update(uuid, jsonb, boolean)', 'execute')
  and not has_function_privilege('anon', 'public.inquiry_admin_ready()', 'execute'));
select public._ie_check(105, '관리자(authenticated)는 실행할 수 있다 · 트리거 함수는 아무도 못 부름',
  has_function_privilege('authenticated', 'public.inquiry_admin_create(jsonb, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.inquiry_admin_update(uuid, jsonb, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.inquiries_entry_stamp()', 'execute')
  and not has_function_privilege('authenticated', 'public.inquiries_event_move()', 'execute')
  and not has_function_privilege('authenticated', 'public.inquiries_event_guard()', 'execute'));

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006e0002","role":"authenticated"}', true);
set local role authenticated;
select public._ie_check(106, '센터 관리자: 준비됨(inquiry_admin_ready)', public.inquiry_admin_ready());
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006e0004","role":"authenticated"}', true);
set local role authenticated;
select public._ie_check(107, '관리자 아닌 로그인 계정: 준비 안 됨', not public.inquiry_admin_ready());
reset role;

-- ===== 2xx 직접 넣기 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006e0002","role":"authenticated"}', true);
set local role authenticated;
select public._ie_try(201, '송도 관리자: 송도 진단 테스트 직접 넣기', 'ok:1', format($q$
  select public.inquiry_admin_create(jsonb_build_object('center_id', 'songdo', 'kind', 'test', 'subject', 'math',
    'preferred_date', %L, 'preferred_time', '토요일 오전', 'student_name', '[가짜]전화예약', 'school', '송도초', 'grade', '초2',
    'parent_phone', '01012345678', 'message', '관심 분야: 수학 교과', 'privacy_verbal', true))$q$,
  (current_date + 13 - extract(dow from current_date)::int)::text));
select public._ie_try_msg(202, '구두 안내 체크 없이 넣기 → 거절', '개인정보 수집 · 이용을 전화 · 방문으로 안내했는지 체크해 주세요.', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee006","student_name":"[가짜]동의없음","school":"송도초","grade":"초2","parent_phone":"01012345678"}'::jsonb)$q$);
select public._ie_try(203, '맡지 않은 센터(청라)에 넣기 → 42501', 'fail:42501', $q$
  select public.inquiry_admin_create('{"center_id":"cheongna","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee005","student_name":"[가짜]남의센터","school":"청라초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try(204, '더 맡은 센터(시흥배곧)에 넣기 — 묶음 MC 가 있으면 됨, 없으면 42501',
  case when to_regclass('public.admin_centers') is null then 'fail:42501' else 'ok:1' end, format($q$
  select public.inquiry_admin_create(jsonb_build_object('center_id', 'baegot', 'kind', 'consult', 'method', 'visit',
    'preferred_date', %L, 'preferred_time', '평일 14:00–16:00', 'student_name', '[가짜]배곧전화', 'school', '배곧초', 'grade', '초5',
    'parent_phone', '01012345678', 'privacy_verbal', true))$q$, (current_date + 8 - extract(dow from current_date)::int)::text));
select public._ie_try_msg(205, '일요일 희망 날짜 → 거절', '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.', format($q$
  select public.inquiry_admin_create(jsonb_build_object('center_id', 'songdo', 'kind', 'test', 'subject', 'math',
    'preferred_date', %L, 'preferred_time', '평일 14:00–16:00', 'student_name', '[가짜]일요일', 'school', '송도초', 'grade', '초2',
    'parent_phone', '01012345678', 'privacy_verbal', true))$q$, (current_date + 7 - extract(dow from current_date)::int)::text));
select public._ie_try(206, '설명회 참석에 희망 날짜 → 22023', 'fail:22023', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee006","preferred_date":"2030-01-07","student_name":"[가짜]날짜","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try(207, '진단 테스트에 과목 없음 → 22023', 'fail:22023', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"test","preferred_date":"2030-01-07","preferred_time":"평일 14:00–16:00","student_name":"[가짜]과목","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try(208, '모르는 칸(status) → 22023', 'fail:22023', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee006","status":"booked","student_name":"[가짜]상태","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try(209, '연락처 꼴 틀림 → 22023', 'fail:22023', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee006","student_name":"[가짜]연락처","school":"송도초","grade":"초2","parent_phone":"02-123","privacy_verbal":true}'::jsonb)$q$);
-- 관리자가 로그인한 브라우저에서 방문자 양식으로 낸 예약(함수를 거치지 않은 넣기): 관리자 입력이 아니다
select public._ie_try(210, '관리자 세션의 보통 넣기(방문자 양식 길)', 'ok:1', $q$
  insert into public.inquiries (center_id, kind, preferred_date, preferred_time, subject, student_name, school, grade, parent_phone, privacy_agreed, entered_by, privacy_method)
  values ('songdo', 'test', '2030-01-07', '평일 14:00–16:00', 'math', '[가짜]양식길', '송도초', '초2', '01012345678', true, '00000000-0000-4000-8000-0000006e0002', 'verbal')$q$);
reset role;
select public._ie_check(211, '직접 넣은 예약: 넣은 사람 id · 이름 · 구두 안내 · 새 예약',
  (select entered_by = '00000000-0000-4000-8000-0000006e0002' and entered_by_name = '[가짜]송도' and privacy_method = 'verbal' and status = 'new' and privacy_agreed
     from public.inquiries where student_name = '[가짜]전화예약'));
select public._ie_check(212, '함수를 거치지 않은 넣기: 보낸 넣은 사람 · 동의 방법은 버림(form)',
  (select entered_by is null and entered_by_name is null and privacy_method = 'form' from public.inquiries where student_name = '[가짜]양식길'));
select public._ie_check(213, '활동 로그: 예약(진단 테스트) 관리자 입력 — 송도 관리자',
  exists (select 1 from public.audit_logs l join public.inquiries i on i.id::text = l.target_id
           where i.student_name = '[가짜]전화예약' and l.action = 'inquiry.create' and l.summary = '예약(진단 테스트) 관리자 입력'
             and l.actor_id = '00000000-0000-4000-8000-0000006e0002'));
select public._ie_check(214, '거절된 넣기는 남지 않음(동의 없음 · 남의 센터 · 일요일)',
  not exists (select 1 from public.inquiries where student_name in ('[가짜]동의없음', '[가짜]남의센터', '[가짜]일요일', '[가짜]날짜', '[가짜]과목', '[가짜]상태', '[가짜]연락처')));
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._ie_try(215, '방문자(anon): 관리자 넣기 함수 → 42501', 'fail:42501', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee006","student_name":"[가짜]방문자","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
-- 방문자가 관리자 입력 표시를 흉내 내도(설정 값까지) DB 가 버린다
select set_config('weiz.inquiry_admin_entry', 'on', true);
select public._ie_try(216, '방문자 양식 넣기(관리자 입력 흉내)', 'ok:1', $q$
  insert into public.inquiries (center_id, kind, preferred_date, preferred_time, subject, student_name, school, grade, parent_phone, privacy_agreed, entered_by, entered_by_name, privacy_method)
  values ('songdo', 'test', '2030-01-07', '평일 14:00–16:00', 'math', '[가짜]흉내', '송도초', '초2', '01012345678', true, '00000000-0000-4000-8000-0000006e0002', '[가짜]송도', 'verbal')$q$);
select set_config('weiz.inquiry_admin_entry', '', true);
reset role;
select public._ie_check(217, '방문자 흉내는 form · 넣은 사람 없음',
  (select entered_by is null and entered_by_name is null and privacy_method = 'form' from public.inquiries where student_name = '[가짜]흉내'));

-- ===== 3xx 넣기와 정원 · 마감(설명회 참석) =====
select public._ie_check(300, '준비: E1 은 정원이 차서 자동 마감됨',
  (select is_closed and closed_reason = 'full' from public.events where id = '00000000-0000-4000-8000-0000006ee001'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006e0002","role":"authenticated"}', true);
set local role authenticated;
select public._ie_try_msg(301, '찬 일정에 넣기(확인 없이) → 정원 문구', '정원이 차서 신청이 마감된 설명회입니다.', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee001","student_name":"[가짜]찬곳","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try(302, '찬 일정에 넣기(관리자가 확인함)', 'ok:1', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee001","student_name":"[가짜]찬곳","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb, true)$q$);
select public._ie_try_msg(303, '관리자 마감 일정(확인 없이) → 마감 문구', '신청이 마감된 설명회입니다.', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee002","student_name":"[가짜]마감곳","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try(304, '관리자 마감 일정(확인함)', 'ok:1', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee002","student_name":"[가짜]마감곳","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb, true)$q$);
select public._ie_try_msg(305, '신청 기간 끝(확인 없이) → 기간 문구', '신청 기간이 끝난 설명회입니다.', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee003","student_name":"[가짜]기간곳","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try(306, '신청 기간 끝(확인함)', 'ok:1', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee003","student_name":"[가짜]기간곳","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb, true)$q$);
select public._ie_try_msg(307, '이미 시작한 일정은 확인해도 거절', '이미 시작했거나 지난 설명회입니다.', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee004","student_name":"[가짜]지난곳","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb, true)$q$);
select public._ie_try_msg(308, '다른 센터 일정은 확인해도 거절', '고른 센터의 설명회가 아닙니다.', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee005","student_name":"[가짜]남의곳","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb, true)$q$);
select public._ie_try(309, '정원 1 열린 일정에 넣기', 'ok:1', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee006","student_name":"[가짜]마지막자리","school":"","grade":"유치부(7세)","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_check(310, '함수가 끝나면 넘기기 설정은 꺼져 있다', coalesce(current_setting('weiz.inquiry_full_ok', true), '') = '' and coalesce(current_setting('weiz.inquiry_admin_entry', true), '') = '');
reset role;
select public._ie_check(311, '찬 일정에 넣은 뒤: E1 닫힌 채 full · 신청 2',
  (select is_closed and closed_reason = 'full' and public.event_seat_count(id) = 2 from public.events where id = '00000000-0000-4000-8000-0000006ee001'));
select public._ie_check(312, '관리자 마감 일정은 까닭 그대로(manual) · 신청 1',
  (select is_closed and coalesce(closed_reason, 'manual') = 'manual' and public.event_seat_count(id) = 1 from public.events where id = '00000000-0000-4000-8000-0000006ee002'));
select public._ie_check(313, '정원 1 일정은 관리자 넣기로 자동 마감(full)',
  (select is_closed and closed_reason = 'full' from public.events where id = '00000000-0000-4000-8000-0000006ee006'));
select public._ie_check(314, '자동 마감 활동 로그(event.autoclose)',
  exists (select 1 from public.audit_logs where action = 'event.autoclose' and target_id = '00000000-0000-4000-8000-0000006ee006'));
-- 방문자는 SX 와 똑같다: 설정 값을 흉내 내도 넘기지 못한다
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select set_config('weiz.inquiry_full_ok', 'on', true);
select public._ie_try_msg(315, '방문자: 찬 일정(넘기기 흉내) → 정원 문구', '정원이 차서 신청이 마감된 설명회입니다.', $q$
  insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000006ee001', '[가짜]방문자찬곳', '송도초', '초2', '01012345678', true)$q$);
select public._ie_try_msg(316, '방문자: 기간 끝 일정 → 기간 문구', '신청 기간이 끝난 설명회입니다.', $q$
  insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000006ee003', '[가짜]방문자기간', '송도초', '초2', '01012345678', true)$q$);
select set_config('weiz.inquiry_full_ok', '', true);
select public._ie_try(317, '방문자: 정원 2 일정 첫 신청', 'ok:1', $q$
  insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000006ee007', '[가짜]방문1', '송도초', '초2', '01012345678', true)$q$);
select public._ie_try(318, '방문자: 정원 2 일정 둘째 신청(이것으로 마감)', 'ok:1', $q$
  insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000006ee007', '[가짜]방문2', '송도초', '초2', '01012345678', true)$q$);
select public._ie_try_msg(319, '방문자: 셋째 신청 → 정원 문구', '정원이 차서 신청이 마감된 설명회입니다.', $q$
  insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000006ee007', '[가짜]방문3', '송도초', '초2', '01012345678', true)$q$);
reset role;
select public._ie_check(320, '방문자 넣기는 관리자 입력이 아님(form)',
  (select bool_and(privacy_method = 'form' and entered_by is null) from public.inquiries where student_name in ('[가짜]방문1', '[가짜]방문2')));

-- ===== 4xx 고치기 · 일정 옮기기 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006e0002","role":"authenticated"}', true);
set local role authenticated;
select public._ie_try(401, '송도 관리자: 이름 · 연락처 · 학년 · 학교 · 희망 일시 · 과목 고치기', 'ok:1', format($q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea101', jsonb_build_object('student_name', ' [가짜]고친이름 ',
    'parent_phone', '01099998888', 'grade', '초5', 'school', '송도중', 'preferred_date', %L, 'preferred_time', '토요일 오후', 'subject', 'both'))$q$,
  (current_date + 13 - extract(dow from current_date)::int)::text));
select public._ie_try(402, '맡지 않은 센터(청라) 예약 고치기 → 42501', 'fail:42501', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea102', '{"student_name":"[가짜]남의예약"}'::jsonb)$q$);
select public._ie_try_msg(403, '일요일로 고치기 → 거절', '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.', format($q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea101', jsonb_build_object('preferred_date', %L))$q$,
  (current_date + 14 - extract(dow from current_date)::int)::text));
select public._ie_try(404, '센터 고치기 → 22023', 'fail:22023', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea101', '{"center_id":"cheongna"}'::jsonb)$q$);
select public._ie_try(405, '상태 고치기(이 함수로는 안 됨) → 22023', 'fail:22023', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea101', '{"status":"booked"}'::jsonb)$q$);
select public._ie_try(406, '진단 테스트에 일정 붙이기 → 22023', 'fail:22023', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea101', '{"event_id":"00000000-0000-4000-8000-0000006ee012"}'::jsonb)$q$);
select public._ie_try(407, '이름 1자 → 22023', 'fail:22023', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea101', '{"student_name":"가"}'::jsonb)$q$);
select public._ie_try(408, '보통 고치기로 넣은 사람 · 동의 방법 바꾸기(버려짐)', 'ok:1', $q$
  update public.inquiries set entered_by = '00000000-0000-4000-8000-0000006e0002', privacy_method = 'verbal' where id = '00000000-0000-4000-8000-0000006ea101'$q$);
select public._ie_try(409, '옮기기: 정원 2(M1) → 정원 1 빈(M2)', 'ok:1', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea103', '{"event_id":"00000000-0000-4000-8000-0000006ee012"}'::jsonb)$q$);
select public._ie_try_msg(410, '옮기기: 찬 일정(M3, 확인 없이) → 정원 문구', '정원이 차서 신청이 마감된 설명회입니다.', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea103', '{"event_id":"00000000-0000-4000-8000-0000006ee013"}'::jsonb)$q$);
select public._ie_check(411, '옮기기 돌려주는 값: 옮김 · 옮기기 전 일정(M2)이 닫혀 있었음',
  (select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea103', '{"event_id":"00000000-0000-4000-8000-0000006ee013"}'::jsonb, true)
     = '{"moved": true, "from_closed": true}'::jsonb));
select public._ie_try_msg(412, '옮기기: 다른 센터 일정 → 거절', '이 예약 센터의 설명회가 아닙니다.', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea103', '{"event_id":"00000000-0000-4000-8000-0000006ee015"}'::jsonb, true)$q$);
select public._ie_try_msg(413, '함수를 거치지 않은 일정 바꾸기도 정원을 본다(M2 는 닫힘)', '정원이 차서 신청이 마감된 설명회입니다.', $q$
  update public.inquiries set event_id = '00000000-0000-4000-8000-0000006ee012' where id = '00000000-0000-4000-8000-0000006ea103'$q$);
select public._ie_try(414, '설명회 참석 예약의 일정 비우기 → 22023', 'fail:22023', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea103', '{"event_id":null}'::jsonb)$q$);
select public._ie_try(415, '취소한 예약 옮기기: 공통 일정(M4) — 취소는 자리를 세지 않음', 'ok:1', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea104', '{"event_id":"00000000-0000-4000-8000-0000006ee014"}'::jsonb)$q$);
select public._ie_try(416, '더 맡은 센터(시흥배곧) 예약 고치기 — 묶음 MC 가 있으면 됨, 없으면 42501',
  case when to_regclass('public.admin_centers') is null then 'fail:42501' else 'ok:1' end, $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea105', '{"method":"visit"}'::jsonb)$q$);
select public._ie_try(417, '옮기기: 공통 일정(M4)', 'ok:1', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea103', '{"event_id":"00000000-0000-4000-8000-0000006ee014"}'::jsonb)$q$);
select public._ie_try(427, '진단 테스트에 빈 일정 글("") → 빈 일정으로 봄(영문 22P02 아님)', 'ok:1', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea101', '{"event_id":""}'::jsonb)$q$);
select public._ie_try(428, '설명회 참석 예약에 빈 희망 날짜("") → 빈 날짜로 봄(영문 22007 아님)', 'ok:1', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea103', '{"preferred_date":""}'::jsonb)$q$);
reset role;
select public._ie_check(418, '고친 값(이름 앞뒤 빈칸 지움 · 연락처 · 학년 · 학교 · 희망 일시 · 과목)',
  (select student_name = '[가짜]고친이름' and parent_phone = '01099998888' and grade = '초5' and school = '송도중'
          and extract(dow from preferred_date) = 6 and preferred_time = '토요일 오후' and subject = 'both'
     from public.inquiries where id = '00000000-0000-4000-8000-0000006ea101'));
select public._ie_check(419, '보통 고치기는 넣은 사람 · 동의 방법을 바꾸지 못함',
  (select entered_by is null and privacy_method = 'form' from public.inquiries where id = '00000000-0000-4000-8000-0000006ea101'));
select public._ie_check(420, '고친 활동 로그(inquiry.update — 바뀐 칸 이름만)',
  exists (select 1 from public.audit_logs where action = 'inquiry.update' and target_id = '00000000-0000-4000-8000-0000006ea101'
            and meta -> 'fields' ?& array['student_name', 'parent_phone', 'grade', 'school', 'preferred_date', 'preferred_time', 'subject']
            and actor_id = '00000000-0000-4000-8000-0000006e0002'
            and position('01099998888' in meta::text) = 0));
select public._ie_check(421, '두 일정 자리 수가 맞다: M1 0 · M2 0(닫힌 채 — 저절로 다시 열지 않음) · M3 1(넘겨 옮겨 온 예약이 다시 나감) · M4 1(취소 1건은 세지 않음)',
  (select public.event_seat_count('00000000-0000-4000-8000-0000006ee011') = 0
      and public.event_seat_count('00000000-0000-4000-8000-0000006ee012') = 0
      and public.event_seat_count('00000000-0000-4000-8000-0000006ee013') = 1
      and public.event_seat_count('00000000-0000-4000-8000-0000006ee014') = 1));
select public._ie_check(422, 'M2 는 옮겨 와 정원에 닿아 full 로 닫힌 뒤 그대로 닫힘',
  (select is_closed and closed_reason = 'full' from public.events where id = '00000000-0000-4000-8000-0000006ee012'));
select public._ie_check(423, '청라 예약은 그대로', (select student_name = '[가짜]청라' from public.inquiries where id = '00000000-0000-4000-8000-0000006ea102'));
select public._ie_check(424, '더 맡은 센터 예약: 묶음 MC 가 있으면 바뀜, 없으면 그대로',
  (select method = case when to_regclass('public.admin_centers') is null then 'phone' else 'visit' end
     from public.inquiries where id = '00000000-0000-4000-8000-0000006ea105'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006e0001","role":"authenticated"}', true);
set local role authenticated;
select public._ie_try(425, '총괄: 청라 예약 고치기', 'ok:1', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea102', '{"grade":"초6"}'::jsonb)$q$);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._ie_try(426, '방문자(anon): 고치기 함수 → 42501', 'fail:42501', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea101', '{"student_name":"[가짜]방문자"}'::jsonb)$q$);
reset role;

-- ===== 5xx [마감 풀기]로 다시 연 일정(SX 규칙 — 자리가 남은 채 다시 열면 다시 차는 순간 또 저절로 마감, 찬 채로 다시 열면 [마감]까지 넘겨 받음) =====
select public._ie_check(501, '처음: R1 · R2 · R3 · R5 는 정원이 차 full 로 닫힘',
  (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'closed/full/2' from public.events where id = '00000000-0000-4000-8000-0000006ee021') and (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'closed/full/2' from public.events where id = '00000000-0000-4000-8000-0000006ee022')
  and (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'closed/full/1' from public.events where id = '00000000-0000-4000-8000-0000006ee023') and (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'closed/full/1' from public.events where id = '00000000-0000-4000-8000-0000006ee025'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006e0002","role":"authenticated"}', true);
set local role authenticated;
select public._ie_try(502, '송도 관리자: R1 · R2 예약 하나씩 취소', 'ok:2', $q$
  update public.inquiries set status = 'canceled' where id in ('00000000-0000-4000-8000-0000006ea212', '00000000-0000-4000-8000-0000006ea222')$q$);
select public._ie_try(503, '송도 관리자: R3 예약을 R4 로 옮겨 냄(R3 는 닫힌 채)', 'ok:1', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea231', '{"event_id":"00000000-0000-4000-8000-0000006ee024"}'::jsonb)$q$);
select public._ie_try(504, '송도 관리자: R1 · R2 · R3 · R5 [마감 풀기]', 'ok:4', $q$
  update public.events set is_closed = false where id in ('00000000-0000-4000-8000-0000006ee021', '00000000-0000-4000-8000-0000006ee022', '00000000-0000-4000-8000-0000006ee023', '00000000-0000-4000-8000-0000006ee025')$q$);
reset role;
select public._ie_check(505, '다시 연 뒤: 넘어 받기 켜짐 · R1 · R2 1자리 · R3 0자리 남음 · R5 찬 채',
  (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'open/over/1' from public.events where id = '00000000-0000-4000-8000-0000006ee021') and (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'open/over/1' from public.events where id = '00000000-0000-4000-8000-0000006ee022')
  and (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'open/over/0' from public.events where id = '00000000-0000-4000-8000-0000006ee023') and (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'open/over/1' from public.events where id = '00000000-0000-4000-8000-0000006ee025'));
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._ie_try(506, '방문자: 다시 연 R1 에 신청(다시 참)', 'ok:1', $q$
  insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000006ee021', '[가짜]R1다', '송도초', '초2', '01012345678', true)$q$);
select public._ie_try_msg(507, '방문자: R1 다음 신청 → 정원 문구(또 저절로 마감)', '정원이 차서 신청이 마감된 설명회입니다.', $q$
  insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000006ee021', '[가짜]R1라', '송도초', '초2', '01012345678', true)$q$);
select public._ie_try(508, '방문자: 찬 채로 다시 연 R5 는 넘겨 받음', 'ok:1', $q$
  insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
  values ('songdo', 'event', '00000000-0000-4000-8000-0000006ee025', '[가짜]R5나', '송도초', '초2', '01012345678', true)$q$);
reset role;
select public._ie_check(509, 'R1 은 다시 차서 full 로 닫힘 · 2자리(정원을 넘지 않음)', (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'closed/full/2' from public.events where id = '00000000-0000-4000-8000-0000006ee021'));
select public._ie_check(510, 'R5 는 [마감]을 누를 때까지 열린 채 넘겨 받음(2/1)', (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'open/over/2' from public.events where id = '00000000-0000-4000-8000-0000006ee025'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000006e0002","role":"authenticated"}', true);
set local role authenticated;
select public._ie_try(511, '관리자 넣기: 다시 연 R2 에 넣음(다시 참)', 'ok:1', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee022","student_name":"[가짜]R2다","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try_msg(512, '관리자 넣기: R2 다음(확인 없이) → 정원 문구', '정원이 차서 신청이 마감된 설명회입니다.', $q$
  select public.inquiry_admin_create('{"center_id":"songdo","kind":"event","event_id":"00000000-0000-4000-8000-0000006ee022","student_name":"[가짜]R2라","school":"송도초","grade":"초2","parent_phone":"01012345678","privacy_verbal":true}'::jsonb)$q$);
select public._ie_try(513, '옮기기: R4 예약을 다시 연 R3 로(다시 참)', 'ok:1', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea241', '{"event_id":"00000000-0000-4000-8000-0000006ee023"}'::jsonb)$q$);
select public._ie_try_msg(514, '옮기기: R4 다른 예약을 R3 로(확인 없이) → 정원 문구', '정원이 차서 신청이 마감된 설명회입니다.', $q$
  select public.inquiry_admin_update('00000000-0000-4000-8000-0000006ea242', '{"event_id":"00000000-0000-4000-8000-0000006ee023"}'::jsonb)$q$);
reset role;
select public._ie_check(515, 'R2 · R3 는 다시 차서 full 로 닫힘(R2 2/2 · R3 1/1)',
  (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'closed/full/2' from public.events where id = '00000000-0000-4000-8000-0000006ee022') and (select concat_ws('/', case when is_closed then 'closed' else 'open' end, closed_reason, case when over_capacity_ok then 'over' end, public.event_seat_count(id)) = 'closed/full/1' from public.events where id = '00000000-0000-4000-8000-0000006ee023'));

-- ===== 9xx 되돌림 · 다시 적용 =====
-- 관리자가 넣은 예약이 있으면 되돌림이 멈춘다(동의 방법 기록) — PGlite 시험이 파일로 확인한다. 여기서는 그 예약을 지운 뒤 되돌린다
delete from public.inquiries where entered_by is not null or privacy_method <> 'form';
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
select public._ie_check(901, '되돌린 뒤: 칸 · 트리거 · 함수 없음',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'inquiries'
                and column_name in ('entered_by', 'entered_by_name', 'privacy_method'))
  and not exists (select 1 from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname in ('inquiries_entry_stamp', 'inquiries_event_move'))
  and to_regprocedure('public.inquiry_admin_update(uuid, jsonb, boolean)') is null
  and to_regprocedure('public.inquiry_admin_create(jsonb, boolean)') is null
  and to_regprocedure('public.inquiry_admin_ready()') is null);
select public._ie_check(902, '되돌린 뒤 신청 가드는 묶음 SX 본문(md5)',
  md5(replace(pg_get_functiondef('public.inquiries_event_guard()'::regprocedure), E'\r', '')) = '5c624518d848e47eb6087ea096ebe6d6');
-- ---- 묶음 IE 본문 마지막 시작 ----
do $ie$
declare
  v_guard text;
begin
  if to_regprocedure('public.event_seat_count(uuid)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'closed_reason')
     or not exists (select 1 from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname = 'inquiries_seats_restore') then
    raise exception '묶음 SX(seats-export.sql)가 먼저 적용되어야 합니다. 아무것도 바꾸지 않고 멈춥니다.' using errcode = '55000';
  end if;
  v_guard := md5(replace(pg_get_functiondef('public.inquiries_event_guard()'::regprocedure), E'\r', ''));
  if v_guard not in ('5c624518d848e47eb6087ea096ebe6d6', 'a680dedfacc092f32f9a2215405ea5e9') then
    raise exception '신청 가드(inquiries_event_guard) 본문이 저장소의 묶음 SX · IE 와 다릅니다(md5 %). 아무것도 바꾸지 않고 멈춥니다.', v_guard
      using errcode = '55000';
  end if;
end
$ie$;

-- IE-1 칸 셋
alter table public.inquiries
  add column if not exists entered_by      uuid,
  add column if not exists entered_by_name text,
  add column if not exists privacy_method  text not null default 'form';
alter table public.inquiries drop constraint if exists inquiries_privacy_method_chk;
alter table public.inquiries add constraint inquiries_privacy_method_chk check (privacy_method in ('form', 'verbal'));
comment on column public.inquiries.entered_by is '직접 넣은 관리자 id(외래 키 없음). 비면 방문자 예약. DB 트리거 inquiries_entry_stamp 가 적는다(묶음 IE)';
comment on column public.inquiries.entered_by_name is '직접 넣은 관리자 이름(넣을 때 그대로). DB 트리거 inquiries_entry_stamp 가 적는다(묶음 IE)';
comment on column public.inquiries.privacy_method is '개인정보 동의 방법: form(방문자 양식 체크) · verbal(관리자가 전화 · 방문으로 구두 안내함). DB 트리거가 정한다(묶음 IE)';

-- IE-2 관리자 입력 표시 · 일요일 막기
create or replace function public.inquiries_entry_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $st$
declare
  v_uid uuid := auth.uid();
begin
  if tg_op = 'UPDATE' then
    new.entered_by := old.entered_by;
    new.entered_by_name := old.entered_by_name;
    new.privacy_method := old.privacy_method;
    if new.preferred_date is distinct from old.preferred_date and new.preferred_date is not null
       and extract(dow from new.preferred_date) = 0 then
      raise exception '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.' using errcode = '22023';
    end if;
    return new;
  end if;
  if coalesce(current_setting('weiz.inquiry_admin_entry', true), '') = 'on'
     and v_uid is not null and public.can_manage(new.center_id) then
    new.entered_by := v_uid;
    new.entered_by_name := (select left(nullif(btrim(a.name), ''), 60) from public.admins a where a.id = v_uid);
    new.privacy_method := 'verbal';
    if new.preferred_date is not null and extract(dow from new.preferred_date) = 0 then
      raise exception '일요일은 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.' using errcode = '22023';
    end if;
  else
    new.entered_by := null;
    new.entered_by_name := null;
    new.privacy_method := 'form';
  end if;
  return new;
end
$st$;
revoke all on function public.inquiries_entry_stamp() from public, anon, authenticated;
drop trigger if exists inquiries_entry_stamp on public.inquiries;
create trigger inquiries_entry_stamp before insert or update on public.inquiries
  for each row execute function public.inquiries_entry_stamp();

-- IE-3 신청 접수 막기 + 자동 마감(SX 와 같고, 관리자가 "찬 일정이어도 넣음"으로 부른 넣기만 넘김)
create or replace function public.inquiries_event_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e record;
  n int;
  v_over boolean;
begin
  if new.event_id is null then return new; end if;
  -- 관리자가 확인하고 넣는 넣기(inquiry_admin_create 의 p_full_ok): 그 센터를 맡은 관리자만
  v_over := coalesce(current_setting('weiz.inquiry_full_ok', true), '') = 'on'
            and auth.uid() is not null and public.can_manage(new.center_id);
  -- 같은 일정의 신청은 일정 줄을 잠가 한 줄씩(마지막 자리를 두 사람이 함께 가져가지 않게)
  select center_id, status, is_closed, closed_reason, over_capacity_ok, capacity, event_at, apply_until into e
    from public.events where id = new.event_id for update;
  if not found or e.status <> 'published' then
    raise exception '신청할 수 없는 설명회입니다.' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '고른 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if v_over then
    if now() >= e.event_at then
      raise exception '이미 시작했거나 지난 설명회입니다.' using errcode = '42501';
    end if;
  else
    if e.is_closed then
      if e.closed_reason = 'full' then
        raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
      end if;
      raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if now() >= coalesce(e.apply_until, e.event_at) then
      raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
    end if;
  end if;
  if e.capacity is not null and coalesce(new.status, 'new') not in ('canceled', 'no_show') then
    n := public.event_seat_count(new.event_id);
    if n >= e.capacity and not e.over_capacity_ok and not v_over then
      raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if not e.is_closed and n < e.capacity and n + 1 >= e.capacity then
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

-- IE-3b 예약을 다른 일정으로 옮기기(정원 · 마감 · 기간 · 센터)
create or replace function public.inquiries_event_move() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $mv$
declare
  e record;
  n int;
  v_over boolean;
begin
  if new.event_id is not distinct from old.event_id then return new; end if;
  if new.kind = 'event' and new.event_id is null then
    raise exception '설명회 참석 예약은 일정을 비울 수 없습니다.' using errcode = '22023';
  end if;
  if new.kind <> 'event' and new.event_id is not null then
    raise exception '설명회 참석 예약만 일정을 고를 수 있습니다.' using errcode = '22023';
  end if;
  if new.event_id is null then return new; end if;
  v_over := coalesce(current_setting('weiz.inquiry_full_ok', true), '') = 'on'
            and auth.uid() is not null and public.can_manage(new.center_id);
  -- 두 일정 줄을 id 순서로 잠근다(두 관리자가 서로 반대로 옮겨도 엇갈려 멈추지 않게)
  perform 1 from public.events where id in (old.event_id, new.event_id) order by id for update;
  select center_id, status, is_closed, closed_reason, over_capacity_ok, capacity, event_at, apply_until into e
    from public.events where id = new.event_id;
  if not found or e.status <> 'published' then
    raise exception '옮길 수 없는 설명회입니다(공개되지 않았거나 없음).' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '이 예약 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if v_over then
    if now() >= e.event_at then
      raise exception '이미 시작했거나 지난 설명회입니다.' using errcode = '42501';
    end if;
  else
    if e.is_closed then
      if e.closed_reason = 'full' then
        raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
      end if;
      raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if now() >= coalesce(e.apply_until, e.event_at) then
      raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
    end if;
  end if;
  if e.capacity is not null and coalesce(new.status, 'new') not in ('canceled', 'no_show') then
    n := public.event_seat_count(new.event_id);
    if n >= e.capacity and not e.over_capacity_ok and not v_over then
      raise exception '정원이 차서 신청이 마감된 설명회입니다.' using errcode = '42501';
    end if;
    if not e.is_closed and n < e.capacity and n + 1 >= e.capacity then
      update public.events
         set is_closed = true, closed_reason = 'full', closed_at = now(), closed_by = null, over_capacity_ok = false
       where id = new.event_id;
    end if;
  end if;
  return new;
end
$mv$;
revoke all on function public.inquiries_event_move() from public, anon, authenticated;
drop trigger if exists inquiries_event_move on public.inquiries;
create trigger inquiries_event_move before update of event_id on public.inquiries
  for each row execute function public.inquiries_event_move();

-- IE-4 관리자 함수
create or replace function public.inquiry_admin_ready() returns boolean
language sql stable security definer set search_path = public, pg_temp as $rd$
  select auth.uid() is not null and exists (select 1 from public.admins a where a.id = auth.uid() and coalesce(a.is_active, true))
$rd$;

-- 값 꼴 확인(두 함수가 함께 쓴다 — 안에서만)
create or replace function public.inquiry_admin_check(p_kind text, v jsonb, p_new boolean) returns void
language plpgsql immutable set search_path = public, pg_temp as $ck$
declare
  k text;
  t text;
begin
  for k in select x from jsonb_object_keys(v) as x loop
    if jsonb_typeof(v -> k) not in ('string', 'null', 'boolean') then
      raise exception '값 꼴이 맞지 않습니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  if p_new or v ? 'student_name' then
    t := btrim(coalesce(v ->> 'student_name', ''));
    if char_length(t) < 2 or char_length(t) > 20 then
      raise exception '학생 이름은 2~20자로 적어 주세요.' using errcode = '22023';
    end if;
  end if;
  if p_new or v ? 'grade' then
    t := btrim(coalesce(v ->> 'grade', ''));
    if t = '' or char_length(t) > 20 then
      raise exception '학년을 골라 주세요.' using errcode = '22023';
    end if;
  end if;
  if (p_new or v ? 'school') and char_length(btrim(coalesce(v ->> 'school', ''))) > 40 then
    raise exception '학교 이름은 40자 이내로 적어 주세요.' using errcode = '22023';
  end if;
  if (p_new or v ? 'parent_phone') and coalesce(v ->> 'parent_phone', '') !~ '^01[016789][0-9]{7,8}$' then
    raise exception '학부모 휴대전화 번호를 확인해 주세요.' using errcode = '22023';
  end if;
  if p_kind = 'event' then
    if (p_new or v ? 'event_id') and coalesce(v ->> 'event_id', '') !~ '^[0-9a-fA-F-]{36}$' then
      raise exception '참석할 설명회를 골라 주세요.' using errcode = '22023';
    end if;
    if nullif(v ->> 'preferred_date', '') is not null or nullif(v ->> 'preferred_time', '') is not null
       or nullif(v ->> 'subject', '') is not null or nullif(v ->> 'method', '') is not null or nullif(v ->> 'message', '') is not null then
      raise exception '설명회 참석 예약은 희망 일시 · 과목 · 상담 방식 · 관심 분야를 받지 않습니다.' using errcode = '22023';
    end if;
  else
    if nullif(v ->> 'event_id', '') is not null then
      raise exception '설명회 참석 예약만 일정을 고를 수 있습니다.' using errcode = '22023';
    end if;
    if (p_new or v ? 'preferred_date') and coalesce(v ->> 'preferred_date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception '희망 날짜를 골라 주세요.' using errcode = '22023';
    end if;
    if (p_new or v ? 'preferred_time') and (btrim(coalesce(v ->> 'preferred_time', '')) = '' or char_length(v ->> 'preferred_time') > 40) then
      raise exception '희망 시간을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind = 'test' and (p_new or v ? 'subject') and coalesce(v ->> 'subject', '') not in ('math', 'science', 'both') then
      raise exception '과목을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind <> 'test' and nullif(v ->> 'subject', '') is not null then
      raise exception '과목은 진단 테스트 예약만 받습니다.' using errcode = '22023';
    end if;
    if p_kind = 'consult' and (p_new or v ? 'method') and coalesce(v ->> 'method', '') not in ('visit', 'phone') then
      raise exception '상담 방식을 골라 주세요.' using errcode = '22023';
    end if;
    if p_kind <> 'consult' and nullif(v ->> 'method', '') is not null then
      raise exception '상담 방식은 상담 예약만 받습니다.' using errcode = '22023';
    end if;
    if char_length(coalesce(v ->> 'message', '')) > 500 then
      raise exception '관심 분야는 500자 이내로 적어 주세요.' using errcode = '22023';
    end if;
  end if;
end
$ck$;
-- 두 함수가 부른 사람 권한으로 돌므로 authenticated 에게 실행을 준다(값만 보고 아무것도 읽거나 쓰지 않는다)
revoke all on function public.inquiry_admin_check(text, jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_check(text, jsonb, boolean) to authenticated;

create or replace function public.inquiry_admin_update(p_id uuid, p_values jsonb, p_full_ok boolean default false) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $up$
declare
  v jsonb := coalesce(p_values, '{}'::jsonb);
  r record;
  k text;
  v_from_closed boolean := false;
  v_moved boolean := false;
begin
  if auth.uid() is null then
    raise exception '로그인한 관리자만 고칠 수 있습니다.' using errcode = '42501';
  end if;
  if jsonb_typeof(v) <> 'object' then
    raise exception '값 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  for k in select x from jsonb_object_keys(v) as x loop
    if k not in ('student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'preferred_time', 'subject', 'method', 'event_id') then
      raise exception '고칠 수 없는 칸입니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  -- RLS(inq_manage_select — can_manage)가 가린 줄은 없는 줄과 같다
  select id, kind, center_id, event_id into r from public.inquiries where id = p_id;
  if not found then
    raise exception '고칠 수 없는 예약입니다(이미 지워졌거나 맡은 센터 예약이 아님).' using errcode = '42501';
  end if;
  perform public.inquiry_admin_check(r.kind, v, false);
  if v ? 'event_id' and nullif(v ->> 'event_id', '')::uuid is distinct from r.event_id then
    v_moved := true;
    select coalesce(is_closed, false) into v_from_closed from public.events where id = r.event_id;
    v_from_closed := coalesce(v_from_closed, false);
  end if;
  perform set_config('weiz.inquiry_full_ok', case when p_full_ok then 'on' else '' end, true);
  update public.inquiries set
    student_name   = case when v ? 'student_name' then btrim(v ->> 'student_name') else student_name end,
    school         = case when v ? 'school' then btrim(coalesce(v ->> 'school', '')) else school end,
    grade          = case when v ? 'grade' then btrim(v ->> 'grade') else grade end,
    parent_phone   = case when v ? 'parent_phone' then v ->> 'parent_phone' else parent_phone end,
    preferred_date = case when v ? 'preferred_date' then nullif(v ->> 'preferred_date', '')::date else preferred_date end,
    preferred_time = case when v ? 'preferred_time' then btrim(v ->> 'preferred_time') else preferred_time end,
    subject        = case when v ? 'subject' then nullif(v ->> 'subject', '') else subject end,
    method         = case when v ? 'method' then nullif(v ->> 'method', '') else method end,
    event_id       = case when v ? 'event_id' then nullif(v ->> 'event_id', '')::uuid else event_id end
  where id = p_id;
  if not found then
    perform set_config('weiz.inquiry_full_ok', '', true);
    raise exception '고칠 수 없는 예약입니다(이미 지워졌거나 맡은 센터 예약이 아님).' using errcode = '42501';
  end if;
  perform set_config('weiz.inquiry_full_ok', '', true);
  return jsonb_build_object('moved', v_moved, 'from_closed', v_moved and v_from_closed);
end
$up$;
revoke all on function public.inquiry_admin_update(uuid, jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_update(uuid, jsonb, boolean) to authenticated;

create or replace function public.inquiry_admin_create(p_values jsonb, p_full_ok boolean default false) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $cr$
declare
  v jsonb := coalesce(p_values, '{}'::jsonb);
  k text;
  v_kind text;
  v_center text;
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception '로그인한 관리자만 넣을 수 있습니다.' using errcode = '42501';
  end if;
  if jsonb_typeof(v) <> 'object' then
    raise exception '값 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  for k in select x from jsonb_object_keys(v) as x loop
    if k not in ('center_id', 'kind', 'event_id', 'subject', 'method', 'preferred_date', 'preferred_time',
                 'student_name', 'school', 'grade', 'parent_phone', 'message', 'privacy_verbal') then
      raise exception '넣을 수 없는 칸입니다: %', left(k, 30) using errcode = '22023';
    end if;
  end loop;
  v_kind := v ->> 'kind';
  v_center := nullif(v ->> 'center_id', '');
  if v_kind is null or v_kind not in ('test', 'consult', 'event') then
    raise exception '예약 종류를 골라 주세요.' using errcode = '22023';
  end if;
  if v_center is null or not public.can_manage(v_center) then
    raise exception '맡은 센터에만 예약을 넣을 수 있습니다.' using errcode = '42501';
  end if;
  if coalesce(v -> 'privacy_verbal', 'false'::jsonb) <> 'true'::jsonb then
    raise exception '개인정보 수집 · 이용을 전화 · 방문으로 안내했는지 체크해 주세요.' using errcode = '22023';
  end if;
  perform public.inquiry_admin_check(v_kind, v - 'privacy_verbal' - 'center_id' - 'kind', true);
  perform set_config('weiz.inquiry_admin_entry', 'on', true);
  perform set_config('weiz.inquiry_full_ok', case when p_full_ok then 'on' else '' end, true);
  insert into public.inquiries (center_id, kind, event_id, subject, method, preferred_date, preferred_time,
                                student_name, school, grade, parent_phone, message, privacy_agreed)
  values (v_center, v_kind,
          case when v_kind = 'event' then (v ->> 'event_id')::uuid end,
          case when v_kind = 'test' then v ->> 'subject' end,
          case when v_kind = 'consult' then v ->> 'method' end,
          case when v_kind <> 'event' then (v ->> 'preferred_date')::date end,
          case when v_kind <> 'event' then btrim(v ->> 'preferred_time') end,
          btrim(v ->> 'student_name'), btrim(coalesce(v ->> 'school', '')), btrim(v ->> 'grade'), v ->> 'parent_phone',
          case when v_kind <> 'event' then nullif(btrim(coalesce(v ->> 'message', '')), '') end,
          true)
  returning id into v_id;
  perform set_config('weiz.inquiry_admin_entry', '', true);
  perform set_config('weiz.inquiry_full_ok', '', true);
  return v_id;
end
$cr$;
revoke all on function public.inquiry_admin_create(jsonb, boolean) from public, anon;
grant execute on function public.inquiry_admin_create(jsonb, boolean) to authenticated;
revoke all on function public.inquiry_admin_ready() from public, anon;
grant execute on function public.inquiry_admin_ready() to authenticated;
-- ---- 묶음 IE 본문 마지막 끝 ----
select public._ie_check(903, '되돌린 뒤 다시 적용: 칸 · 트리거 · 함수 있음 · 가드 md5',
  (select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'inquiries'
     and column_name in ('entered_by', 'entered_by_name', 'privacy_method'))
  and to_regprocedure('public.inquiry_admin_create(jsonb, boolean)') is not null
  and md5(replace(pg_get_functiondef('public.inquiries_event_guard()'::regprocedure), E'\r', '')) = 'a680dedfacc092f32f9a2215405ea5e9');

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._ie_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._ie_result where got is distinct from expected;
  raise exception '%', format('INQUIRY_ADMIN_EDIT_TEST total=%s mismatches=%s%s', n, x, case when x > 0 then E'\n' || r else '' end);
end $$;
rollback;
