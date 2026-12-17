-- =====================================================================
-- 글 자동화 5단계 — 설명회·간담회: 일정 보강 + 안내 글 연결
-- (원장님 결정 2026-12-07, docs/07 "설명회·간담회 일정(events)", docs/06 "설명회 신청 조건")
-- 운영 DB 적용: 5A→5B→5C→5D→5E→5F-1 적용됨(2026-12-07, 묶음마다 한 거래로, lock_timeout 5s).
--               5F-2(방문자 정원 칸 회수)도 적용됨(2026-12-07, 방문자 화면 코드 변경 PR #64 병합 뒤). 확인 결과는 아래 5F-2 머리말.
--               적용 직후 posts 가 0줄인 것을 같은 문장에서 확인하고 글 번호 시퀀스를 1부터로 되돌렸다:
--                 select case when (select count(*) from public.posts) = 0 then setval('public.posts_id_seq', 1, false)::text else 'SKIPPED' end;
-- 전제: supabase/review-flow.sql(묶음 A~H)이 적용된 DB. schema.sql 맨 아래(14절)에도 같은 내용이 있다.
-- 사용법: SQL Editor 에 붙여넣고 Run. 묶음마다 begin … commit 이다.
--         **이미 적용된 DB 에 다시 실행하지 않는다**(제약 추가 문장이 "이미 있음" 오류로 멈춘다 — 멈추면 그 묶음은 통째로 취소된다).
-- 되돌리기: 각 묶음 끝 주석의 "되돌림" SQL 을 역순(5F-2 → 5F-1 → 5E → 5D → 5C → 5B → 5A)으로.
-- 시험: supabase/tests/event-notice-test.sql (묶음 본문 7개 + 시험 85건을 한 거래로, 끝은 되돌림).
--       2026-12-07 운영 DB 에서 적용 전에 돌려 85건 일치, 1단계 회귀(review-flow-test.sql) 84건 일치.
-- 덧붙임: 묶음 5G(짝 고치기 함수 event_notice_update)는 따로 supabase/event-notice-update.sql — 2026-12-07 운영 DB 적용(소유자 승인).
--         schema.sql 14절 끝에도 같은 본문이 있다. 관리자 화면의 저장된 짝 고치기는 이 함수 한 번을 부른다.
--
-- 규칙 요약
--   * events 새 칸: kind(briefing 설명회 / meeting 간담회 / other 행사), ends_at, apply_until, target, is_closed·closed_at·closed_by, updated_at.
--   * 마감(is_closed)은 운영실(자기 센터)·원장님이 공개·확인 대기 일정에서도 바꾼다. 통합 일정(center_id null) 마감은 원장님만.
--     자동 마감 없음. closed_at·closed_by 는 트리거만 적는다.
--   * 안내 글(posts.template = 'event_notice', 설명회·간담회 틀)은 일정 하나와 짝(event_id 필수). 짝은 상태·센터가 같아야 하고 거래 끝(commit)에 검사한다
--     (지연 제약 트리거 event_pair_check). 그래서 짝은 함수 event_notice_create / event_notice_set_status / event_notice_delete 로 함께 다룬다.
--   * 신청(inquiries) 중 설명회 신청(kind = 'event')은 event_id 필수. 공개 전·마감·신청 마감 지남·지난 일정·남의 센터 일정이면 DB 가 거절
--     (트리거 inquiries_event_guard).
--   * 방문자(anon)는 events 의 공개용 칸만 칸 단위로 읽는다(5F-1: 16칸 → 5F-2 적용 뒤 15칸, capacity 제외) → 방문자 코드에서 events select('*') 금지(npm run check 가 검사).
--   * SQL Editor·마이그레이션(역할이 anon/authenticated 가 아닌 접속)은 트리거 검사를 건너뛴다(review-flow.sql 과 같음).
--
-- 쓰는 말: 운영실 = 센터 관리자(manager), 원장님 = 통합 관리자(owner).
-- =====================================================================


-- =====================================================================
-- 묶음 5A. events 칸 · 제약 · 고친 시각 트리거, 공통 비교 함수에 마감 칸 제외 추가
--   기존 줄 0(2026-12-07 조회) → 옮길 자료 없음.
-- =====================================================================
begin;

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

commit;

-- 되돌림(5A):
--   begin;
--   create or replace function public.same_content(a jsonb, b jsonb) returns boolean
--   language sql immutable set search_path = public as $f$
--     select (a - array['status','is_visible','updated_at','published_at',
--                       'requested_at','requested_by','reviewed_at','reviewed_by','return_reason'])
--          = (b - array['status','is_visible','updated_at','published_at',
--                       'requested_at','requested_by','reviewed_at','reviewed_by','return_reason'])
--   $f$;
--   drop trigger if exists events_touch on public.events;
--   drop function if exists public.events_touch();
--   drop index if exists public.events_list_idx;
--   alter table public.events drop constraint if exists events_apply_chk, drop constraint if exists events_ends_chk,
--     drop constraint if exists events_capacity_chk, drop constraint if exists events_target_len,
--     drop constraint if exists events_location_len, drop constraint if exists events_title_len,
--     drop constraint if exists events_kind_check;
--   alter table public.events drop column if exists updated_at, drop column if exists closed_by, drop column if exists closed_at,
--     drop column if exists is_closed, drop column if exists target, drop column if exists apply_until,
--     drop column if exists ends_at, drop column if exists kind;
--   commit;
--   (칸을 지우면 그 칸 값도 사라진다 — 되돌리기 전에 줄 수를 센다: select count(*) from events;)
--   (same_content 를 되돌리기 전에 5B 를 먼저 되돌린다)


-- =====================================================================
-- 묶음 5B. events_guard 바꾸기 — 마감(is_closed)은 공개 · 확인 대기 일정에서도 운영실이 바꿀 수 있다
--   review-flow.sql 묶음 E 의 함수와 다른 곳(나머지는 같음):
--     ① 마감 칸: 화면이 보낸 closed_at · closed_by 는 버리고, is_closed 가 바뀔 때만 트리거가 적는다.
--     ② 운영실 · 공개/확인 대기 일정: "상태 그대로 + 내용 그대로(마감 칸만 다름)"을 허용한다(= [마감] / [마감 풀기]).
-- =====================================================================
begin;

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
      raise exception '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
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
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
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
          raise exception '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.' using errcode = '42501';
        else
          raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
        end if;
      end if;
    elsif new.status = 'published' then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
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

commit;

-- 되돌림(5B): review-flow.sql 묶음 E 의 "create or replace function public.events_guard() … $$;" 를 그대로 다시 실행한다.
--   (begin; <묶음 E 함수 본문>; commit;) — 운영실 문구 "운영실은 내리기만 할 수 있습니다" 로 돌아가고 [마감]은 원장님만 된다.


-- =====================================================================
-- 묶음 5C. 안내 글 ↔ 일정 연결 규칙(DB 가 강제)
--   ① 설명회·간담회 틀 글은 일정 연결이 필수, 연결은 만든 뒤 바꿀 수 없다.
--   ② 연결된 글과 일정은 상태(임시저장 · 확인 대기 · 공개)와 센터가 늘 같다 — 거래가 끝날 때(지연 검사) 본다.
--      그래서 한쪽만 바꾸는 요청(Data API 한 번 = 거래 한 번)은 거절되고, 둘을 함께 바꾸는 5D 함수만 통과한다.
--   ③ 연결된 글만 지우기 거절(일정과 함께 지움 — 5D). 일정만 지우기는 posts.event_id 외래키가 이미 막는다.
-- =====================================================================
begin;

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

commit;

-- 되돌림(5C):
--   begin;
--   drop trigger if exists event_pair_check on public.events;
--   drop trigger if exists event_pair_check on public.posts;
--   drop function if exists public.event_pair_check();
--   drop trigger if exists posts_event_lock on public.posts;
--   drop function if exists public.posts_event_lock();
--   alter table public.posts drop constraint if exists posts_event_required;
--   commit;
--   (5D 를 먼저 되돌린다)


-- =====================================================================
-- 묶음 5D. 일정 + 안내 글을 한 번에 다루는 함수(부른 사람 권한 = security invoker)
--   RLS · posts_guard · events_guard 가 부른 사람 기준으로 그대로 판정한다(운영실 공개는 트리거가 거절).
--   방문자(anon)는 부를 수 없다.
-- =====================================================================
begin;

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

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 함수를 바로 알게

-- 되돌림(5D):
--   begin;
--   drop function if exists public.event_notice_delete(bigint);
--   drop function if exists public.event_notice_set_status(bigint, text, text, timestamptz, timestamptz);
--   drop function if exists public.event_notice_create(jsonb, jsonb, text);
--   commit;
--   notify pgrst, 'reload schema';


-- =====================================================================
-- 묶음 5E. 신청(inquiries) 접수 막기 — 공개 전 · 마감 · 신청 마감 지남 · 남의 센터 일정이면 DB 가 거절
--   지금(사실): inq_insert 정책은 센터 공개 여부만 보고 event_id 는 보지 않는다 → 숨긴 · 지난 일정 번호로도 신청이 들어간다.
--   트리거 함수는 security definer(방문자는 숨긴 일정을 읽을 수 없으므로). 역할을 가리지 않고 모든 넣기에 건다.
-- =====================================================================
begin;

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

commit;

-- 되돌림(5E):
--   begin;
--   drop trigger if exists inquiries_event_guard on public.inquiries;
--   drop function if exists public.inquiries_event_guard();
--   drop index if exists public.inquiries_event_idx;
--   alter table public.inquiries drop constraint if exists inquiries_event_kind_check;
--   commit;


-- =====================================================================
-- 묶음 5F-1. 방문자(anon)는 events 의 공개용 칸만 읽는다(칸 단위 권한 — posts 묶음 C 와 같은 방식)
--   지금(사실, relacl): anon 이 events 표 전체 select(r). 공개 일정의 requested_by · reviewed_by(관리자 계정 id)를 방문자가 읽을 수 있다.
--   방문자 코드가 고르는 칸: hub-data.ts EVENT_COLUMNS(id, center_id, title, event_at, location, body, capacity) · 조건 is_visible,
--   booking.ts(id, title, event_at, center_id) — 모두 아래 목록 안. 3묶음 화면이 쓸 새 칸(kind, ends_at, apply_until, target, is_closed)도 넣는다.
--   capacity 는 지금 방문자 코드가 읽으므로 5F-1 에서는 남기고, 5F-2 에서 회수한다(원장님 결정: 정원 비공개).
-- =====================================================================
begin;

revoke select on public.events from anon;
grant select (id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body, capacity,
              is_visible, is_closed, status, published_at, updated_at)
  on public.events to anon;

commit;

-- 되돌림(5F-1):
--   begin;
--   revoke select (id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body, capacity,
--                  is_visible, is_closed, status, published_at, updated_at) on public.events from anon;
--   grant select on public.events to anon;
--   commit;


-- =====================================================================
-- 묶음 5F-2. 방문자에게 정원(capacity) 숨기기 — 원장님 결정(2026-12-07): 정원은 운영실만 본다.
--   운영 DB 적용됨(2026-12-07, 소유자 승인). 선행 조건이던 방문자 코드 변경(정원 읽기 · 표시 없앰)은 PR #64 로 병합된 뒤 적용했다
--     (방문자 조회 칸: src/lib/post-event.ts EVENT_PUBLIC_COLUMNS, src/components/hub/hub-data.ts EVENT_COLUMNS, src/lib/booking.ts —
--     모두 capacity 없음. 다시 들어오지 않게 npm run check 규칙 events-capacity-visitor 가 검사한다).
--   적용 뒤 방문자 공개 칸 15개: id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body,
--     is_visible, is_closed, status, published_at, updated_at.
--   적용 뒤 확인(2026-12-07, Data API): anon 의 capacity 조회 401(권한 없음), 나머지 15칸 조회 200,
--     authenticated(관리자)의 capacity 읽기는 그대로(운영실 화면 "신청 n / 정원 m").
-- =====================================================================
begin;

revoke select (capacity) on public.events from anon;

commit;

-- 되돌림(5F-2):  begin; grant select (capacity) on public.events to anon; commit;


-- =====================================================================
-- 적용 뒤 확인(읽기 전용)
-- =====================================================================
--   select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'events' order by ordinal_position;
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid in ('public.events'::regclass, 'public.inquiries'::regclass, 'public.posts'::regclass) order by 1;
--   select tgrelid::regclass, tgname, tgdeferrable, tginitdeferred from pg_trigger where not tgisinternal and tgrelid::regclass::text in ('posts','events','inquiries') order by 1, 2;
--   select proname, prosecdef, proacl from pg_proc where proname like 'event%' or proname = 'inquiries_event_guard';
--   select attname, attacl from pg_attribute where attrelid = 'public.events'::regclass and attacl is not null;
--   select relname, relacl from pg_class where relname in ('events','inquiries');
