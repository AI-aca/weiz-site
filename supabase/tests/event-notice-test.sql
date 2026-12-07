-- =====================================================================
-- 글 자동화 5단계(설명회·간담회) 시험 — 85건. supabase/event-notice.sql 의 묶음 본문 7개(5A~5F-2) + 시험 부분.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표·줄·권한).**
--   * 전체가 한 거래(begin)이고, 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 가짜 계정 3개(원장님 …a5 / 송도 운영실 …b5 / 청라 운영실 …c5, 이메일 @example.invalid)를 거래 안에서만 넣는다.
--   * 시험 도구(표 public._t5_result, 함수 public._t5_try·_t5_check)도 거래 안에서만 존재한다.
--   * 예외: 만들기 함수(event_notice_create)가 성공하는 2건(101·408)이 posts 번호 시퀀스를 2 쓴다(시퀀스는 rollback 으로 되돌아가지 않는다).
--
-- 실행 대상: **review-flow.sql 까지 적용되고 event-notice.sql 은 아직 적용하지 않은 DB**(이 파일이 묶음 본문을 거래 안에서 적용한다).
--   event-notice.sql 이 이미 적용된 DB(2026-12-07 이후 운영 DB)에서는 첫 제약 추가 문장이 "이미 있음" 오류로 멈춘다 — 아무것도 바뀌지 않는다.
--   시험은 5F-2(정원 회수)까지 넣은 최종 상태로 한다(617·618번이 정원 비공개를 확인). 운영 DB 에도 5F-2 가 적용됐다(2026-12-07).
-- 실행: SQL Editor 에 붙여넣고 Run, 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/event-notice-test.sql
--   (이 CLI 는 여러 문장을 한 거래로 보내고 마지막 문장 결과만 돌려준다 — 그래서 결과를 예외 문구로 받는다)
-- 결과: 오류 문구 "EVENT_NOTICE_TEST total=85 mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 기록: 2026-12-07 운영 DB(적용 전)에서 85건 일치. 실행 전후 표·칸·제약·트리거·함수·권한·줄 수 같음(시퀀스만 증가 → 적용 때 1로 되돌림).
-- 번호: 1xx 송도 운영실 · 2xx/5xx 값 확인 · 3xx 청라 운영실(남의 센터) · 4xx 원장님 · 6xx 방문자
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
-- ---- 묶음 1 본문 ----

alter table public.events
  add column if not exists kind        text not null default 'briefing',   -- briefing 설명회 / meeting 간담회 / other 그 밖의 행사
  add column if not exists ends_at     timestamptz,                         -- 끝나는 시각(없으면 시작 시각을 끝으로 본다)
  add column if not exists apply_until timestamptz,                         -- 신청 마감(없으면 시작 시각까지)
  add column if not exists target      text,                                -- 대상(예: 중1~중2 학부모)
  add column if not exists is_closed   boolean not null default false,      -- 마감(운영실 · 원장님이 누름). 자동 마감 없음
  add column if not exists closed_at   timestamptz,                         -- 마감 누른 시각(트리거만 적음)
  add column if not exists closed_by   uuid references auth.users(id) on delete set null,
  add column if not exists updated_at  timestamptz not null default now();  -- 고친 시각(트리거). 동시에 고치기 조건

alter table public.events add constraint events_kind_check   check (kind in ('briefing', 'meeting', 'other'));
alter table public.events add constraint events_title_len    check (char_length(title) between 1 and 200);
alter table public.events add constraint events_location_len check (location is null or char_length(location) <= 100);
alter table public.events add constraint events_target_len   check (target is null or char_length(target) <= 60);
alter table public.events add constraint events_capacity_chk check (capacity is null or capacity between 1 and 10000);
alter table public.events add constraint events_ends_chk     check (ends_at is null or ends_at > event_at);
alter table public.events add constraint events_apply_chk    check (apply_until is null or apply_until <= event_at);

create index if not exists events_list_idx on public.events (status, event_at);

create or replace function public.events_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end
$$;
-- 이름 순서: events_guard(g) 가 events_touch(t) 보다 먼저 돈다(같은 BEFORE 시점은 이름순)
drop trigger if exists events_touch on public.events;
create trigger events_touch before update on public.events
  for each row execute function public.events_touch();

-- 공통 비교: 마감 칸(is_closed · closed_at · closed_by)도 "내용"에서 뺀다. posts · results 에는 없는 칸이라 두 표 판정은 그대로.
create or replace function public.same_content(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = public as $$
  select (a - array['status','is_visible','updated_at','published_at',
                    'requested_at','requested_by','reviewed_at','reviewed_by','return_reason',
                    'is_closed','closed_at','closed_by'])
       = (b - array['status','is_visible','updated_at','published_at',
                    'requested_at','requested_by','reviewed_at','reviewed_by','return_reason',
                    'is_closed','closed_at','closed_by'])
$$;

-- ---- 묶음 2 본문 ----

create or replace function public.events_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid    uuid := auth.uid();
  is_own boolean;
  reason text;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op <> 'DELETE' then new.is_visible := (new.status = 'published'); end if;
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 일정은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    -- 호환: 상태 없이 "보이기"만 켜서 넣으면 공개 요청으로 본다
    if new.status = 'draft' and coalesce(new.is_visible, false) then new.status := 'published'; end if;
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null; new.return_reason := null;
    new.published_at := null;
    -- 마감 기록(①)
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
    if new.status = 'published' and not is_own then
      raise exception '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.published_at := now();
    end if;
    new.is_visible := (new.status = 'published');
    return new;
  end if;

  -- UPDATE
  -- 호환: 상태는 그대로이고 "보이기"만 바뀌면 그 뜻으로 상태를 바꾼다
  if new.status = old.status and new.is_visible is distinct from old.is_visible then
    new.status := case when coalesce(new.is_visible, false) then 'published' else 'draft' end;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.requested_at  := old.requested_at;  new.requested_by := old.requested_by;
  new.reviewed_at   := old.reviewed_at;   new.reviewed_by  := old.reviewed_by;
  new.return_reason := old.return_reason; new.published_at := old.published_at;
  -- 마감 기록(①): 화면이 보낸 값은 버리고, 바뀔 때만 적는다
  new.closed_at := old.closed_at; new.closed_by := old.closed_by;
  if new.is_closed is distinct from old.is_closed then
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
  end if;

  if not is_own then
    if old.status in ('published', 'pending') then
      -- 운영실: 내용은 그대로. 상태는 그대로(마감만 바꿈) 또는 임시저장(내리기 · 요청 취소)만(②)
      if not (new.status = 'draft' or new.status = old.status)
         or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        if old.status = 'published' then
          raise exception '공개된 일정은 원장님만 고칠 수 있습니다. 운영실은 내리기와 마감만 할 수 있습니다.' using errcode = '42501';
        else
          raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
        end if;
      end if;
    elsif new.status = 'published' then
      raise exception '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid; new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.return_reason := null;
      new.published_at := coalesce(old.published_at, now());
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason; new.reviewed_at := now(); new.reviewed_by := uid;
    end if;
  end if;

  new.is_visible := (new.status = 'published');
  return new;
end
$$;
-- 트리거 events_guard 는 그대로(함수만 바뀜)

-- ---- 묶음 3 본문 ----

alter table public.posts add constraint posts_event_required check (
  template is distinct from 'event_notice' or event_id is not null
);

create or replace function public.posts_event_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.event_id is distinct from old.event_id then
    raise exception '안내 글의 일정 연결은 바꿀 수 없습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists posts_event_lock on public.posts;
create trigger posts_event_lock before update of event_id on public.posts
  for each row execute function public.posts_event_lock();

-- 지연 검사: 행의 "지금" 값을 다시 읽어 본다(같은 거래 안에서 여러 번 바뀐 경우 대비). RLS 와 무관하게 읽도록 security definer.
create or replace function public.event_pair_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p record;
  e record;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'DELETE' then
      if old.event_id is not null and exists (select 1 from public.events where id = old.event_id) then
        raise exception '설명회·간담회 안내 글만 따로 지울 수 없습니다. 일정과 함께 지우세요.' using errcode = '23503';
      end if;
      return null;
    end if;
    select id, center_id, status, event_id into p from public.posts where id = new.id;
  else
    select id, center_id, status, event_id into p from public.posts where event_id = new.id;
  end if;
  if not found or p.event_id is null then return null; end if;
  select id, center_id, status into e from public.events where id = p.event_id;
  if not found then return null; end if;
  if e.center_id is distinct from p.center_id then
    raise exception '안내 글과 일정의 센터가 다릅니다.' using errcode = '23514';
  end if;
  if e.status <> p.status then
    raise exception '안내 글과 일정은 함께 확인 요청 · 공개 · 내리기 합니다.' using errcode = '23514';
  end if;
  return null;
end
$$;

drop trigger if exists event_pair_check on public.posts;
create constraint trigger event_pair_check after insert or update or delete on public.posts
  deferrable initially deferred for each row execute function public.event_pair_check();
drop trigger if exists event_pair_check on public.events;
create constraint trigger event_pair_check after insert or update on public.events
  deferrable initially deferred for each row execute function public.event_pair_check();

-- ---- 묶음 4 본문 ----

-- 만들기: 일정 1건 + 안내 글 1건. 센터는 일정 값 하나를 두 줄에 함께 쓴다. 돌려주는 값 = 글 번호.
create or replace function public.event_notice_create(p_event jsonb, p_post jsonb, p_status text default 'draft')
returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  v_event uuid;
  v_post  bigint;
  v_center text := nullif(p_event->>'center_id', '');
begin
  if p_status not in ('draft', 'pending', 'published') then
    raise exception '알 수 없는 상태입니다.' using errcode = '22023';
  end if;
  insert into public.events (center_id, kind, title, event_at, ends_at, apply_until, location, target, capacity, body, status)
  values (v_center,
          coalesce(nullif(p_event->>'kind', ''), 'briefing'),
          p_event->>'title',
          (p_event->>'event_at')::timestamptz,
          nullif(p_event->>'ends_at', '')::timestamptz,
          nullif(p_event->>'apply_until', '')::timestamptz,
          nullif(p_event->>'location', ''),
          nullif(p_event->>'target', ''),
          nullif(p_event->>'capacity', '')::int,
          nullif(p_event->>'body', ''),
          p_status)
  returning id into v_event;

  insert into public.posts (type, center_id, category, title, summary, body, cover_url, images, attachments, pinned,
                            template, template_data, event_id, status)
  values ('notice', v_center,
          nullif(p_post->>'category', ''),
          p_post->>'title',
          nullif(p_post->>'summary', ''),
          coalesce(p_post->>'body', ''),
          nullif(p_post->>'cover_url', ''),
          coalesce(p_post->'images', '[]'::jsonb),
          coalesce(p_post->'attachments', '[]'::jsonb),
          coalesce((p_post->>'pinned')::boolean, false),
          'event_notice',
          p_post->'template_data',
          v_event,
          p_status)
  returning id into v_post;
  return v_post;
end
$$;

-- 상태 바꾸기: request(확인 요청) · cancel(요청 취소) · unpublish(내리기) · publish(공개) · return(돌려보내기, 사유)
--   두 줄의 updated_at 을 읽은 값과 비교해(주면) 그 사이 바뀌었으면 아무것도 바꾸지 않는다.
create or replace function public.event_notice_set_status(
  p_post bigint, p_action text, p_reason text default null,
  p_post_updated_at timestamptz default null, p_event_updated_at timestamptz default null)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_status text;
  v_event  uuid;
  n        int;
begin
  v_status := case p_action
    when 'request' then 'pending' when 'publish' then 'published'
    when 'cancel' then 'draft' when 'unpublish' then 'draft' when 'return' then 'draft' end;
  if v_status is null then
    raise exception '알 수 없는 동작입니다.' using errcode = '22023';
  end if;
  select event_id into v_event from public.posts where id = p_post and template = 'event_notice';
  if v_event is null then
    raise exception '안내 글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;

  update public.events
     set status = v_status,
         return_reason = case when p_action = 'return' then p_reason else return_reason end
   where id = v_event and (p_event_updated_at is null or updated_at = p_event_updated_at);
  get diagnostics n = row_count;
  if n = 0 then
    raise exception '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;

  update public.posts
     set status = v_status,
         return_reason = case when p_action = 'return' then p_reason else return_reason end
   where id = p_post and (p_post_updated_at is null or updated_at = p_post_updated_at);
  get diagnostics n = row_count;
  if n = 0 then
    raise exception '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
end
$$;

-- 지우기: 글 → 일정 순서. 신청이 붙은 일정은 inquiries.event_id 외래키가 막아 둘 다 남는다(내리기를 쓴다).
create or replace function public.event_notice_delete(p_post bigint) returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_event uuid;
  n       int;
begin
  select event_id into v_event from public.posts where id = p_post and template = 'event_notice';
  if v_event is null then
    raise exception '안내 글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.inquiries where event_id = v_event) then   -- 부른 사람이 볼 수 있는 신청만 센다(RLS)
    raise exception '신청이 있는 설명회·간담회는 지울 수 없습니다. 내리기를 쓰세요.' using errcode = '23503';
  end if;
  delete from public.posts where id = p_post;
  get diagnostics n = row_count;
  if n = 0 then raise exception '안내 글을 지우지 못했습니다.' using errcode = 'P0001'; end if;
  delete from public.events where id = v_event;   -- 다른 센터 신청이 남아 있으면 외래키 오류로 전체 취소
end
$$;

revoke execute on function public.event_notice_create(jsonb, jsonb, text) from public, anon;
revoke execute on function public.event_notice_set_status(bigint, text, text, timestamptz, timestamptz) from public, anon;
revoke execute on function public.event_notice_delete(bigint) from public, anon;
grant  execute on function public.event_notice_create(jsonb, jsonb, text) to authenticated;
grant  execute on function public.event_notice_set_status(bigint, text, text, timestamptz, timestamptz) to authenticated;
grant  execute on function public.event_notice_delete(bigint) to authenticated;

-- ---- 묶음 5 본문 ----

alter table public.inquiries add constraint inquiries_event_kind_check check (
  (kind = 'event') = (event_id is not null)          -- 설명회 신청이면 일정 필수, 다른 종류면 일정 없음
);

create index if not exists inquiries_event_idx on public.inquiries (event_id) where event_id is not null;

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

-- ---- 묶음 6 본문 ----

revoke select on public.events from anon;
grant select (id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body, capacity,
              is_visible, is_closed, status, published_at, updated_at)
  on public.events to anon;

-- ---- 묶음 7 본문 ----

revoke select (capacity) on public.events from anon;

-- ===== 5단계 시험 부분(이 앞에 묶음 5A~5F-2 본문이 붙는다) =====
create table public._t5_result (seq int, label text, expected text, got text);
grant select, insert on public._t5_result to anon, authenticated;

create function public._t5_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    set constraints all immediate;     -- 지연 검사(5C)를 지금 돌린다
    set constraints all deferred;
    insert into public._t5_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._t5_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100));
  end;
end $f$;
create function public._t5_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._t5_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._t5_try(int, text, text, text) to anon, authenticated;
grant execute on function public._t5_check(int, text, boolean) to anon, authenticated;

-- 가짜 계정 3개(거래 안에서만)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a5', 't5-owner@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b5', 't5-songdo@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000c5', 't5-cheongna@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000a5', '시험 원장', 'owner',   null),
  ('00000000-0000-4000-8000-0000000000b5', '시험 송도', 'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000000000c5', '시험 청라', 'manager', 'cheongna');

-- 시험 일정(시스템 권한)
--  e001 송도 임시+글 / e002 송도 공개+글 / e003 통합 공개+글 / e004 송도 공개 단독(신청 받음) / e005 송도 공개 지난 행사
--  e006 송도 임시 단독 / e007 송도 공개 마감됨 / e008 송도 공개 신청 마감 지남 / e009 송도 확인 대기+글 / e010 통합 공개 단독
insert into public.events (id, center_id, kind, title, event_at, apply_until, capacity, status, is_closed) values
  ('00000000-0000-4000-8000-00000000e001', 'songdo',  'meeting',  't5 e1', now() + interval '10 days', null, 20, 'draft',     false),
  ('00000000-0000-4000-8000-00000000e002', 'songdo',  'briefing', 't5 e2', now() + interval '10 days', null, 20, 'published', false),
  ('00000000-0000-4000-8000-00000000e003', null,      'briefing', 't5 e3', now() + interval '10 days', null, null, 'published', false),
  ('00000000-0000-4000-8000-00000000e004', 'songdo',  'briefing', 't5 e4', now() + interval '10 days', now() + interval '8 days', 20, 'published', false),
  ('00000000-0000-4000-8000-00000000e005', 'songdo',  'briefing', 't5 e5', now() - interval '1 day',   null, 20, 'published', false),
  ('00000000-0000-4000-8000-00000000e006', 'songdo',  'other',    't5 e6', now() + interval '10 days', null, 20, 'draft',     false),
  ('00000000-0000-4000-8000-00000000e007', 'songdo',  'briefing', 't5 e7', now() + interval '10 days', null, 20, 'published', true),
  ('00000000-0000-4000-8000-00000000e008', 'songdo',  'briefing', 't5 e8', now() + interval '10 days', now() - interval '1 hour', 20, 'published', false),
  ('00000000-0000-4000-8000-00000000e009', 'songdo',  'meeting',  't5 e9', now() + interval '12 days', null, 15, 'pending',   false),
  ('00000000-0000-4000-8000-00000000e010', null,      'briefing', 't5 e10', now() + interval '12 days', null, null, 'published', false);
-- 시스템 권한 넣기는 트리거가 처음 공개 시각을 적지 않으므로(검사 건너뜀) 공개 일정에 직접 적는다(실제 공개와 같은 모양)
update public.events set published_at = now() where status = 'published' and title like 't5 e%';
insert into public.posts (id, type, center_id, title, status, template, event_id, template_data) overriding system value values
  (905001, 'notice', 'songdo', 't5 글1', 'draft',     'event_notice', '00000000-0000-4000-8000-00000000e001', '{}'),
  (905002, 'notice', 'songdo', 't5 글2', 'published', 'event_notice', '00000000-0000-4000-8000-00000000e002', '{}'),
  (905003, 'notice', null,     't5 글3', 'published', 'event_notice', '00000000-0000-4000-8000-00000000e003', '{}'),
  (905004, 'notice', 'songdo', 't5 글4', 'pending',   'event_notice', '00000000-0000-4000-8000-00000000e009', '{}');
set constraints all immediate;   -- 준비 자료가 연결 규칙에 맞는지(어긋나면 여기서 거래 전체가 실패)
set constraints all deferred;
select public._t5_check(1, 'S0 준비: 공개 일정은 is_visible=true, 임시·대기는 false',
  (select bool_and(is_visible = (status = 'published')) from public.events where title like 't5 e%'));

-- ===== 송도 운영실 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(101, 'M 만들기 임시저장',              'ok', $q$select public.event_notice_create('{"center_id":"songdo","kind":"meeting","title":"t5 새 간담회","event_at":"2099-05-15T10:30:00+09:00","ends_at":"2099-05-15T12:00:00+09:00","apply_until":"2099-05-13T23:59:00+09:00","location":"3층","target":"중1~중2 학부모","capacity":"20"}'::jsonb, '{"title":"t5 새 간담회 안내","body":"본문","template_data":{"topics":["평가"]}}'::jsonb, 'draft')$q$);
select public._t5_try(102, 'M 만들기 바로 공개',             'fail', $q$select public.event_notice_create('{"center_id":"songdo","title":"t5 x","event_at":"2099-05-15T10:30:00+09:00"}'::jsonb, '{"title":"t5 x"}'::jsonb, 'published')$q$);
select public._t5_try(103, 'M 만들기 통합(센터 비움)',        'fail', $q$select public.event_notice_create('{"center_id":"","title":"t5 x","event_at":"2099-05-15T10:30:00+09:00"}'::jsonb, '{"title":"t5 x"}'::jsonb, 'draft')$q$);
select public._t5_try(104, 'M 짝 확인 요청',                 'ok', $q$select public.event_notice_set_status(905001, 'request')$q$);
reset role;
select public._t5_check(204, 'C 확인 요청 뒤 두 줄 pending · 요청자 기록',
  (select p.status = 'pending' and e.status = 'pending' and e.requested_by = '00000000-0000-4000-8000-0000000000b5'
          and p.requested_by = '00000000-0000-4000-8000-0000000000b5'
     from public.posts p join public.events e on e.id = p.event_id where p.id = 905001));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(105, 'M 글만 요청 취소(짝 어긋남)',     'fail:23514', $q$update posts set status = 'draft' where id = 905001$q$);
select public._t5_try(106, 'M 짝 요청 취소',                 'ok', $q$select public.event_notice_set_status(905001, 'cancel')$q$);
select public._t5_try(107, 'M 짝 공개',                      'fail', $q$select public.event_notice_set_status(905001, 'publish')$q$);
select public._t5_try(108, 'M 일정만 확인 요청(짝 어긋남)',   'fail:23514', $q$update events set status = 'pending' where id = '00000000-0000-4000-8000-00000000e001'$q$);
select public._t5_try(109, 'M 공개 일정 마감',               'ok:1', $q$update events set is_closed = true where id = '00000000-0000-4000-8000-00000000e002'$q$);
reset role;
select public._t5_check(201, 'C 마감 기록(마감자 · 시각)',
  (select is_closed and closed_by = '00000000-0000-4000-8000-0000000000b5' and closed_at is not null and status = 'published' and is_visible
     from public.events where id = '00000000-0000-4000-8000-00000000e002'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(110, 'M 마감하면서 제목 고치기',        'fail:42501', $q$update events set is_closed = true, title = 'x' where id = '00000000-0000-4000-8000-00000000e002'$q$);
select public._t5_try(111, 'M 마감 풀기',                    'ok:1', $q$update events set is_closed = false where id = '00000000-0000-4000-8000-00000000e002'$q$);
select public._t5_try(112, 'M 공개 일정 정원 고치기',         'fail:42501', $q$update events set capacity = 30 where id = '00000000-0000-4000-8000-00000000e002'$q$);
select public._t5_try(113, 'M 마감 기록 칸 속이기',           'ok:1', $q$update events set closed_by = '00000000-0000-4000-8000-0000000000a5', closed_at = now() where id = '00000000-0000-4000-8000-00000000e002'$q$);
reset role;
select public._t5_check(202, 'C 마감 풀면 기록 지움 · 속인 값 버려짐',
  (select not is_closed and closed_at is null and closed_by is null from public.events where id = '00000000-0000-4000-8000-00000000e002'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(114, 'M 옛 고친 시각으로 내리기',       'fail', $q$select public.event_notice_set_status(905002, 'unpublish', null, null, '2000-01-01T00:00:00Z')$q$);
select public._t5_try(115, 'M 짝 내리기',                    'ok', $q$select public.event_notice_set_status(905002, 'unpublish')$q$);
reset role;
select public._t5_check(203, 'C 내린 뒤 두 줄 draft · is_visible false · 처음 공개 시각 유지',
  (select p.status = 'draft' and e.status = 'draft' and not e.is_visible and e.published_at is not null
     from public.posts p join public.events e on e.id = p.event_id where p.id = 905002));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(116, 'M 연결된 글만 지우기',            'fail:23503', $q$delete from posts where id = 905001$q$);
select public._t5_try(117, 'M 짝 함께 지우기(공개된 적 없음)', 'ok', $q$select public.event_notice_delete(905001)$q$);
select public._t5_try(118, 'M 공개된 적 있는 짝 지우기',      'fail', $q$select public.event_notice_delete(905002)$q$);
select public._t5_try(119, 'M 글의 일정 연결 바꾸기',         'fail:42501', $q$update posts set event_id = '00000000-0000-4000-8000-00000000e006' where id = 905002$q$);
select public._t5_try(120, 'M 일정 없는 안내 글',             'fail:23514', $q$insert into posts (id, type, center_id, title, template) overriding system value values (905011, 'notice', 'songdo', 't5 x', 'event_notice')$q$);
select public._t5_try(121, 'M 끝 시각이 시작보다 앞',         'fail:23514', $q$update events set ends_at = event_at - interval '1 hour' where id = '00000000-0000-4000-8000-00000000e006'$q$);
select public._t5_try(122, 'M 신청 마감이 시작보다 뒤',       'fail:23514', $q$update events set apply_until = event_at + interval '1 hour' where id = '00000000-0000-4000-8000-00000000e006'$q$);
select public._t5_try(123, 'M 종류 아무 값',                  'fail:23514', $q$update events set kind = 'party' where id = '00000000-0000-4000-8000-00000000e006'$q$);
select public._t5_try(124, 'M 정원 0',                        'fail:23514', $q$update events set capacity = 0 where id = '00000000-0000-4000-8000-00000000e006'$q$);
select public._t5_try(125, 'M 임시 단독 일정 고치기',         'ok:1', $q$update events set ends_at = event_at + interval '90 minutes', target = '초등 학부모' where id = '00000000-0000-4000-8000-00000000e006'$q$);
select public._t5_try(126, 'M 통합 일정 마감',               'ok:0', $q$update events set is_closed = true where id = '00000000-0000-4000-8000-00000000e003'$q$);
select public._t5_try(127, 'M 단독 공개 일정 마감',          'ok:1', $q$update events set is_closed = true where id = '00000000-0000-4000-8000-00000000e004'$q$);
select public._t5_try(128, 'M 단독 공개 일정 마감 풀기',     'ok:1', $q$update events set is_closed = false where id = '00000000-0000-4000-8000-00000000e004'$q$);
select public._t5_try(129, 'M 확인 대기 일정 마감(내용 그대로)', 'ok:1', $q$update events set is_closed = true where id = '00000000-0000-4000-8000-00000000e009'$q$);
select public._t5_try(130, 'M 확인 대기 일정 마감 풀기',     'ok:1', $q$update events set is_closed = false where id = '00000000-0000-4000-8000-00000000e009'$q$);
select public._t5_try(131, 'M 공개 단독 일정 바로 내리기(옛 화면 보이기 끔)', 'ok:1', $q$update events set is_visible = false where id = '00000000-0000-4000-8000-00000000e007'$q$);
select public._t5_try(132, 'M 내린 일정 다시 공개',           'fail:42501', $q$update events set status = 'published' where id = '00000000-0000-4000-8000-00000000e007'$q$);
reset role;
select public._t5_check(205, 'C 만든 짝(101): 같은 센터 · draft · 틀 · 연결',
  (select p.center_id = 'songdo' and e.center_id = 'songdo' and p.status = 'draft' and e.status = 'draft' and p.template = 'event_notice'
          and e.kind = 'meeting' and e.target = '중1~중2 학부모' and e.capacity = 20 and p.author_id = '00000000-0000-4000-8000-0000000000b5'
     from public.posts p join public.events e on e.id = p.event_id where p.title = 't5 새 간담회 안내'));
select public._t5_check(206, 'C 고친 시각이 있음', (select bool_and(updated_at is not null) from public.events where title like 't5%'));
-- 131 에서 내린 e007 을 다시 공개 상태로(시스템) — 방문자 시험(마감 일정)에 쓴다
update public.events set status = 'published' where id = '00000000-0000-4000-8000-00000000e007';

-- ===== 청라 운영실 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(301, 'X 송도 짝 상태 바꾸기',           'fail', $q$select public.event_notice_set_status(905002, 'request')$q$);
select public._t5_try(302, 'X 송도 일정 마감',               'ok:0', $q$update events set is_closed = true where id = '00000000-0000-4000-8000-00000000e004'$q$);
select public._t5_try(303, 'X 송도 짝 지우기',               'fail', $q$select public.event_notice_delete(905002)$q$);
reset role;

-- ===== 원장님 1 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(401, 'O 돌려보내기(사유 없음)',          'fail:23514', $q$select public.event_notice_set_status(905004, 'return')$q$);
select public._t5_try(402, 'O 돌려보내기(사유)',              'ok', $q$select public.event_notice_set_status(905004, 'return', '일시 확인')$q$);
reset role;
select public._t5_check(501, 'C 돌려보낸 뒤 두 줄 draft · 같은 사유 · 확인자',
  (select p.status = 'draft' and e.status = 'draft' and p.return_reason = '일시 확인' and e.return_reason = '일시 확인'
          and e.reviewed_by = '00000000-0000-4000-8000-0000000000a5'
     from public.posts p join public.events e on e.id = p.event_id where p.id = 905004));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(403, 'O 짝 공개',                       'ok', $q$select public.event_notice_set_status(905004, 'publish')$q$);
reset role;
select public._t5_check(502, 'C 공개 뒤 두 줄 published · is_visible · 확인자 · 사유 지움',
  (select p.status = 'published' and e.status = 'published' and e.is_visible and e.published_at is not null and p.published_at is not null
          and e.reviewed_by = '00000000-0000-4000-8000-0000000000a5' and e.return_reason is null and p.return_reason is null
     from public.posts p join public.events e on e.id = p.event_id where p.id = 905004));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(404, 'O 공개 일정 고치기',              'ok:1', $q$update events set title = 't5 e9 고침', capacity = 18 where id = '00000000-0000-4000-8000-00000000e009'$q$);
select public._t5_try(405, 'O 공개 일정만 내리기(짝 어긋남)', 'fail:23514', $q$update events set status = 'draft' where id = '00000000-0000-4000-8000-00000000e009'$q$);
select public._t5_try(406, 'O 신청 없는 공개 짝 지우기(통합)', 'ok', $q$select public.event_notice_delete(905003)$q$);
select public._t5_try(407, 'O 연결된 일정만 지우기',          'fail:23503', $q$delete from events where id = '00000000-0000-4000-8000-00000000e002'$q$);
select public._t5_try(408, 'O 통합 짝 바로 공개로 만들기',    'ok', $q$select public.event_notice_create('{"center_id":"","kind":"briefing","title":"t5 통합 설명회","event_at":"2099-06-01T14:00:00+09:00"}'::jsonb, '{"title":"t5 통합 설명회 안내"}'::jsonb, 'published')$q$);
select public._t5_try(409, 'O 연결된 일정 센터 바꾸기',       'fail:23514', $q$update events set center_id = 'cheongna' where id = '00000000-0000-4000-8000-00000000e002'$q$);
select public._t5_try(410, 'O 통합 일정 마감',               'ok:1', $q$update events set is_closed = true where title = 't5 통합 설명회'$q$);
reset role;
select public._t5_check(503, 'C 통합 짝(408): 둘 다 센터 없음 · 공개 · 마감자 원장님',
  (select p.center_id is null and e.center_id is null and p.status = 'published' and e.status = 'published' and e.is_closed
          and e.closed_by = '00000000-0000-4000-8000-0000000000a5'
     from public.posts p join public.events e on e.id = p.event_id where e.title = 't5 통합 설명회'));
select public._t5_check(504, 'C 지운 짝(406) 둘 다 없음',
  (select not exists (select 1 from public.posts where id = 905003) and not exists (select 1 from public.events where id = '00000000-0000-4000-8000-00000000e003')));

-- ===== 방문자 =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._t5_try(601, 'V 공개 단독 일정 신청',            'ok:1', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'event', '00000000-0000-4000-8000-00000000e004', '시험', '010-0000-0000', true)$q$);
select public._t5_try(602, 'V 남의 센터로 신청',               'fail:42501', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('cheongna', 'event', '00000000-0000-4000-8000-00000000e004', '시험', '010-0000-0000', true)$q$);
select public._t5_try(603, 'V 원장님이 공개한 짝 일정 신청',   'ok:1', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'event', '00000000-0000-4000-8000-00000000e009', '시험', '010-0000-0000', true)$q$);
select public._t5_try(604, 'V 임시저장 일정 신청',             'fail:42501', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'event', '00000000-0000-4000-8000-00000000e006', '시험', '010-0000-0000', true)$q$);
select public._t5_try(605, 'V 지난 행사 신청',                 'fail:42501', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'event', '00000000-0000-4000-8000-00000000e005', '시험', '010-0000-0000', true)$q$);
select public._t5_try(606, 'V 마감 일정 신청',                 'fail:42501', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'event', '00000000-0000-4000-8000-00000000e007', '시험', '010-0000-0000', true)$q$);
select public._t5_try(607, 'V 신청 마감 지난 일정 신청',       'fail:42501', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'event', '00000000-0000-4000-8000-00000000e008', '시험', '010-0000-0000', true)$q$);
select public._t5_try(608, 'V 통합 일정 신청(청라에서)',       'ok:1', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('cheongna', 'event', '00000000-0000-4000-8000-00000000e010', '시험', '010-0000-0000', true)$q$);
select public._t5_try(609, 'V 설명회 신청인데 일정 없음',      'fail:23514', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'event', null, '시험', '010-0000-0000', true)$q$);
select public._t5_try(610, 'V 진단 테스트에 일정 붙임',        'fail:23514', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'test', '00000000-0000-4000-8000-00000000e004', '시험', '010-0000-0000', true)$q$);
select public._t5_try(611, 'V 진단 테스트 신청(일정 없음)',    'ok:1', $q$insert into inquiries (center_id, kind, student_name, parent_phone, privacy_agreed) values ('songdo', 'test', '시험', '010-0000-0000', true)$q$);
select public._t5_try(612, 'V 없는 일정 번호로 신청',          'fail', $q$insert into inquiries (center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values ('songdo', 'event', '00000000-0000-4000-8000-00000000ffff', '시험', '010-0000-0000', true)$q$);
select public._t5_try(613, 'V 공개 칸 읽기(새 화면 칸, 정원 없음)', 'ok', $q$select id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body, is_closed, status, published_at, updated_at from events where is_visible$q$);
select public._t5_try(614, 'V 확인자 칸 읽기',                 'fail:42501', $q$select reviewed_by from events$q$);
select public._t5_try(615, 'V select * 일정',                  'fail:42501', $q$select * from events$q$);
select public._t5_try(616, 'V 마감자 칸 읽기',                 'fail:42501', $q$select closed_by from events$q$);
select public._t5_try(617, 'V 정원 칸 읽기(원장님 결정: 비공개)', 'fail:42501', $q$select capacity from events$q$);
select public._t5_try(618, 'V 지금 방문자 코드 EVENT_COLUMNS(정원 포함) — 5F-2 뒤 거절됨(적용 순서 근거)', 'fail:42501', $q$select id, center_id, title, event_at, location, body, capacity from events where is_visible and event_at >= now()$q$);
select public._t5_try(619, 'V 예약 양식 칸',                   'ok', $q$select id, title, event_at, center_id from events where event_at >= now()$q$);
select public._t5_try(620, 'V 숨긴 일정은 0줄',               'ok:0', $q$select id from events where id = '00000000-0000-4000-8000-00000000e006'$q$);
select public._t5_try(621, 'V 만들기 함수 부르기',             'fail:42501', $q$select public.event_notice_create('{}'::jsonb, '{}'::jsonb)$q$);
select public._t5_try(622, 'V 상태 함수 부르기',               'fail:42501', $q$select public.event_notice_set_status(905002, 'publish')$q$);
select public._t5_try(623, 'V 일정 마감 쓰기',                 'fail:42501', $q$update events set is_closed = true$q$);
select public._t5_try(624, 'V 안내 글 연결 칸 읽기',           'ok', $q$select id, event_id, template from posts where template = 'event_notice'$q$);
reset role;
select public._t5_check(505, 'C 방문자 신청 4건만 들어감(601·603·608·611)',
  (select count(*) = 4 from public.inquiries where student_name = '시험' and parent_phone = '010-0000-0000'));

-- ===== 원장님 2 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a5","role":"authenticated"}', true);
set local role authenticated;
select public._t5_try(421, 'O 신청 있는 짝 지우기',           'fail:23503', $q$select public.event_notice_delete(905004)$q$);
select public._t5_try(422, 'O 신청 있는 짝 내리기',           'ok', $q$select public.event_notice_set_status(905004, 'unpublish')$q$);
select public._t5_try(423, 'O 옛 화면 방식 단독 일정 보이기 끔', 'ok:1', $q$update events set is_visible = false where id = '00000000-0000-4000-8000-00000000e004'$q$);
reset role;
select public._t5_check(506, 'C 내린 짝: 두 줄 draft, 신청은 남음',
  (select p.status = 'draft' and e.status = 'draft' and exists (select 1 from public.inquiries i where i.event_id = e.id)
     from public.posts p join public.events e on e.id = p.event_id where p.id = 905004));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._t5_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 90), E'\n' order by seq)
    into x, r
    from public._t5_result where not (got = expected or got like expected || ':%' or got like expected || ' %');
  raise exception E'EVENT_NOTICE_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
