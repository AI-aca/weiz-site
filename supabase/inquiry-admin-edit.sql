-- =====================================================================
-- 묶음 IE — 예약함에서 예약 내용 고치기 · 관리자가 직접 예약 넣기(전화 · 방문 예약)(Item 166 후속, 총괄 지시 2026-12-18).
--
-- ** 운영 DB 미적용. 총괄이 원장님께 여쭌 뒤 적용한다. 화면을 먼저 배포하고 이 파일은 나중에 — 화면은 이 묶음이 없으면 새 단추 둘([예약 내용 고치기] ·
--    [직접 예약 넣기])만 "준비 중"으로 막고 나머지는 지금처럼 움직인다. **
--   전제: 묶음 SX(seats-export.sql — 정원 자동 마감)가 적용된 DB. 묶음 MC(multi-center.sql)는 있어도 없어도 된다
--         (권한은 모두 can_manage 를 거친다 — MC 전에는 대표 센터만, MC 뒤에는 더 맡은 센터까지).
--
-- 만드는 것 · 바꾸는 것
--   IE-1 inquiries 칸 셋(기존 줄은 기본값 — 옮길 자료 없음. 방문자(anon)는 읽지 못한다 — 표 읽기 권한이 처음부터 없음):
--        entered_by uuid          직접 넣은 관리자 id(외래 키 없음 — 계정을 지워도 남음). 비면 방문자가 낸 예약
--        entered_by_name text     직접 넣은 관리자 이름(넣을 때의 이름 그대로)
--        privacy_method text      개인정보 동의 받은 방법: 'form'(방문자 양식에서 체크) · 'verbal'(관리자가 전화 · 방문으로 구두 안내함)
--        세 칸은 DB 트리거 inquiries_entry_stamp 가 정한다(화면 · Data API 가 보낸 값은 버림, 넣은 뒤에는 바뀌지 않음).
--        아래 IE-4 함수(inquiry_admin_create)로 넣은 예약만 관리자 입력이다 — 방문자 양식은 관리자가 로그인한 브라우저에서 내도 'form'.
--   IE-2 트리거 inquiries_entry_stamp(넣기 · 고치기 전): 위 세 칸을 정하고, 관리자가 넣거나 고친 희망 날짜가 일요일이면 거절한다
--        (원장님 결정 2026-12-18 — 다섯 센터 모두 평일 · 토요일만. 날짜를 바꾸지 않은 고치기 · 방문자 넣기는 보지 않는다 — 방문자 양식은 화면이 막는다).
--        센터 정기 휴무일(centers.hours 글)은 화면이 방문자 양식과 같은 규칙(lib/booking-more.ts closedWeekdays)으로 막는다 — 글을 DB 에서 읽어 가르지 않는다.
--   IE-3 inquiries_event_guard(묶음 SX 의 신청 접수 막기) 바꿈: 방문자 · 관리자 화면의 보통 넣기는 SX 와 똑같이 움직인다.
--        IE-4 함수가 "찬 일정이어도 넣음"(p_full_ok)으로 부른 넣기만, 그 센터를 맡은 관리자일 때, 정원이 찬 일정 · 마감된 일정 · 신청 기간이 끝난 일정에도 받는다
--        (설명회가 이미 시작한 일정은 거절 — '이미 시작했거나 지난 설명회입니다.'). 받은 뒤 정원에 닿았고 열린 일정이면 SX 처럼 'full' 로 닫는다.
--   IE-3b 트리거 inquiries_event_move(예약의 일정을 바꾸기 전 — before update of event_id): 지금은 일정을 바꾸는 고치기에 정원 확인이 없다(SX 는 넣기만 본다).
--        두 일정 줄을 id 순서로 잠그고(for update — 동시에 옮기기), 옮겨 갈 일정을 넣기와 같은 규칙으로 본다: 공개된 일정 · 같은 센터 또는 공통 일정 ·
--        마감 · 신청 기간 · 정원(취소 · 불참 예약은 자리를 차지하지 않으므로 보지 않음). p_full_ok 로 부른 고치기만 찬 일정 · 마감된 일정 · 기간 끝난 일정도 받는다.
--        옮겨 간 일정이 정원에 닿으면 SX 처럼 'full' 로 닫는다. 옮겨 오기 전 일정은 자리가 하나 비지만 저절로 다시 열지 않는다
--        (SX 의 취소와 같은 규칙 — 다시 받으려면 설명회 화면 [마감 풀기]. 화면이 그 사실을 알린다). 자리 수는 event_seat_count 가 그때그때 세므로 두 일정이 늘 맞다.
--        설명회 참석 예약은 일정을 비울 수 없고, 다른 종류 예약에는 일정을 붙일 수 없다(22023).
--   IE-4 함수(로그인한 관리자만 — authenticated, security invoker: 표 쓰기는 지금 RLS(inq_manage_* — can_manage)가 그대로 막는다):
--        inquiry_admin_ready() → 이 관리자가 쓸 수 있나(화면이 열 때 한 번 — 함수가 없으면 PGRST202 로 "준비 중").
--        inquiry_admin_update(예약 id, 고칠 값 jsonb, 찬 일정이어도 옮김 boolean) → 고칠 수 있는 칸만: 학생 이름 · 학교 · 학년 · 학부모 연락처 ·
--          희망 날짜 · 희망 시간 · 과목(진단 테스트) · 상담 방식(상담) · 일정(설명회 참석). 센터 · 종류 · 상태 · 메모 · 동의는 고치지 않는다
--          (상태 · 메모는 지금 상세 창 단추, 센터를 바꾸려면 예약을 새로 넣는다). 돌려주는 값 = { moved, from_closed }(옮기기 전 일정이 닫혀 있었나).
--        inquiry_admin_create(넣을 값 jsonb, 찬 일정이어도 넣음 boolean) → 새 예약 id. 방문자 양식과 같은 칸(종류별 — 설명회 참석은 희망 일시 · 관심 분야 없음)과
--          "전화 · 방문으로 구두 안내함"(privacy_verbal = true 여야 함). 상태는 새 예약(new) — 넣은 뒤 상세 창에서 바꾼다.
--        두 함수 모두 값 꼴(빈 칸 · 길이 · 연락처 숫자 · 종류에 맞는 칸)을 서버에서 다시 본다(22023). 학년 · 희망 시간의 목록은 화면이 본다(방문자 양식 목록과 같게 —
--          목록이 바뀌어도 이 파일을 고치지 않게). 권한이 없으면 42501(맡은 센터가 아님 · 없는 예약 — RLS 가 가린 줄은 없는 줄과 같다).
--        활동 로그: 지금 audit_row_change(묶음 AL)가 그대로 적는다 — 넣기 'inquiry.create'(예약(종류) 관리자 입력), 고치기 'inquiry.update'(바뀐 칸 이름만 —
--          값은 적지 않는다). 옮겨 간 일정이 정원에 닿아 닫히면 'event.autoclose'.
-- 바꾸지 않는 것: RLS 정책 · 표 권한(grant) · can_manage() · is_owner() · audit_* 함수 · event_seat_count · events_seats · inquiries_seats_restore ·
--   방문자 넣기 규칙(SX 와 같은 문구 · 같은 마감) · 보관 기간 작업 · 묶음 HV · ID · ER · MC 의 함수.
--
-- 적용 전 확인(이 파일 첫 블록이 스스로 본다 — 다르면 아무것도 바꾸지 않고 55000 으로 멈춘다):
--   * 묶음 SX 가 있음(events.closed_reason · event_seat_count(uuid) · inquiries_seats_restore 트리거)
--   * inquiries_event_guard 본문 md5 가 묶음 SX 값 또는 이 묶음 값(아래) — 다른 묶음이 가드를 바꿨으면 멈춘다
--   md5 = md5(replace(pg_get_functiondef(oid), E'\r', '')) — PGlite(PostgreSQL 17)에서 저장소 원본 위에서 잼:
--     SX 가드 5c624518d848e47eb6087ea096ebe6d6 · 이 묶음 가드 a680dedfacc092f32f9a2215405ea5e9
--   읽기 전용 확인 구문: select md5(replace(pg_get_functiondef('public.inquiries_event_guard()'::regprocedure), E'\r', ''));
--
-- 적용 차례(총괄 — [시험]은 저장하지 않고 [적용]만 운영을 바꾼다. mismatches 가 0 이 아니면 멈춘다):
--   0. [읽기] 위 읽기 전용 확인 구문 → 5c624518d848e47eb6087ea096ebe6d6(묶음 SX)인지 본다. 다르면 적용하지 말고 그 값을 워커에게 넘겨
--      운영 본문(pg_get_functiondef)과 저장소 SX-4 본문을 대조하게 한다. 위 md5 목록은 본문을 대조하기 전에는 늘리지 않는다.
--   1. [시험] supabase/tests/inquiry-admin-edit-test.sql → "INQUIRY_ADMIN_EDIT_TEST total=91 mismatches=0"(이 본문 + 시험 + 되돌림을 한 거래로, 끝은 rollback)
--   2. [적용] supabase/inquiry-admin-edit.sql(이 파일)
--   3. [확인] 아래 "적용 뒤 확인"(읽기 전용)
--   4. [확인] [마감 풀기]로 다시 연 일정(select id, capacity from public.events where over_capacity_ok and not is_closed;)이 있으면
--      자리 수(public.event_seat_count(id))를 한 번 본다 — 자리가 남은 채 연 일정은 다시 차는 순간 SX 처럼 또 닫힌다(시험 5xx).
--   묶음 MC 를 나중에 적용해도 이 묶음을 다시 실행할 필요는 없다(can_manage 하나로 함께 바뀐다).
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/inquiry-admin-edit.sql
--   다시 실행해도 안전하다(add column if not exists · drop constraint/trigger if exists · create or replace).
-- 적용 뒤 확인(읽기 전용):
--   select column_name, data_type, column_default from information_schema.columns where table_name = 'inquiries' and column_name in ('entered_by', 'entered_by_name', 'privacy_method');
--   select tgname from pg_trigger where tgrelid = 'public.inquiries'::regclass and tgname in ('inquiries_entry_stamp', 'inquiries_event_move');   → 2줄
--   select proname, proacl from pg_proc where proname like 'inquiry_admin_%';   → 넷(ready · update · create · check), authenticated 만 실행(anon 없음)
--   Data API(anon key): rpc/inquiry_admin_create → 401(42501)
-- 되돌리기: supabase/inquiry-admin-edit-revert.sql(관리자가 넣은 예약이 있으면 멈춘다 — 동의 방법 기록을 지우지 않게. 그 파일 머리말).
--   급히 멈출 때(관리자가 넣은 예약이 이미 있어 되돌림이 멈출 때): 함수 넷만 지운다 — 칸 · 기록 · 트리거는 그대로, 화면 두 단추는 "준비 중"(PGRST202).
--     begin; drop function if exists public.inquiry_admin_create(jsonb, boolean), public.inquiry_admin_update(uuid, jsonb, boolean),
--       public.inquiry_admin_ready(), public.inquiry_admin_check(text, jsonb, boolean); commit; notify pgrst, 'reload schema';
--     남는 트리거는 함수 없이 SX 와 같게 움직인다(넘기기 설정 값은 지운 함수만 켠다 · 옮기기는 정원을 본다). 다시 쓰려면 이 파일을 다시 실행한다(시험 PGlite).
-- 시험: supabase/tests/inquiry-admin-edit-test.sql(운영 · PGlite 같은 파일) · node --test supabase/tests/inquiry-admin-edit-pglite.test.mjs
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 함수 · 칸을 바로 알게
