-- =====================================================================
-- 확인 흐름 1단계 — 글·일정 "확인 대기" 상태, 공개는 통합 관리자만, 글 틀 칸, 운영실 원본 표, 표 권한 정리
-- (원장님 결정 2026-12-05·06, docs/07 "확인 흐름")
-- 운영 DB 적용: 적용됨(2026-12-06, 묶음 A→B→C→D→E→F→H 를 묶음마다 한 거래로). schema.sql 맨 아래에도 같은 내용이 있다.
-- 사용법: posts.sql 까지 적용된 DB 에서 SQL Editor 에 붙여넣고 Run. 묶음마다 begin … commit 이다.
--         **이미 적용된 DB 에 다시 실행하지 않는다**(제약 추가 문장이 "이미 있음" 오류로 멈춘다 — 멈추면 그 묶음은 통째로 취소된다).
-- 되돌리기: 각 묶음 끝 주석의 "되돌림" SQL 을 역순(H→F→E→D→C→B→A)으로. 2026-12-06 시험에서 되돌림 뒤 상태가 적용 전과 같음을 확인했다
--           (posts·admins 의 권한 목록에서 anon 항목의 표시 순서만 바뀜, 권한 내용은 같음).
-- 시험: supabase/tests/review-flow-test.sql (가짜 계정만 쓰고 끝은 되돌림 — 운영 DB 에 남는 것 없음)
--
-- 규칙 요약
--   * posts.status, events.status: draft(임시저장) / pending(확인 대기) / published(공개)
--   * 센터 관리자(manager): 자기 센터만(RLS). 새 글·임시저장·확인 요청·요청 취소·공개 글 내리기·한 번도 공개되지 않은 임시저장 글 지우기.
--     공개, 확인 대기·공개 글 고치기, 공개된 적 있는 글 지우기는 DB 가 거절한다(트리거 posts_guard / events_guard).
--   * 통합 관리자(owner): 모든 전이. 돌려보내기(확인 대기 → 임시저장)는 return_reason 필수.
--   * 확인 기록 칸(requested_*, reviewed_*, return_reason)과 작성자(author_id)는 트리거만 적는다(화면이 보낸 값은 버림).
--   * events.is_visible 은 트리거가 status 를 따라 맞춘다(방문자 조회·정책은 지금처럼 is_visible 을 본다).
--     상태는 그대로이고 is_visible 만 바꾸면 그 뜻(켬=공개, 끔=임시저장)으로 상태를 바꾼다(지금 관리자 화면 호환).
--   * results: 센터 관리자는 숨긴 줄만 넣고 고친다. 공개(is_visible=true)·공개 줄 고치기·지우기는 통합 관리자만. (학생별 줄 구조는 9단계)
--   * 방문자(anon)는 posts 의 공개용 19칸만 칸 단위로 읽는다 → 방문자 코드에서 posts select('*') 금지(npm run check 가 검사).
--   * SQL Editor·마이그레이션(역할이 anon/authenticated 가 아닌 접속)은 트리거 검사를 건너뛴다. 서버 함수는 부른 사람 토큰으로 저장한다.
-- =====================================================================


-- =====================================================================
-- 공통 도우미: 두 줄이 "내용"이 같은지(상태·확인 기록·시각 칸은 빼고 비교)
-- =====================================================================
create or replace function public.same_content(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = public as $$
  select (a - array['status','is_visible','updated_at','published_at',
                    'requested_at','requested_by','reviewed_at','reviewed_by','return_reason'])
       = (b - array['status','is_visible','updated_at','published_at',
                    'requested_at','requested_by','reviewed_at','reviewed_by','return_reason'])
$$;
revoke execute on function public.same_content(jsonb, jsonb) from public, anon;
grant  execute on function public.same_content(jsonb, jsonb) to authenticated;


-- =====================================================================
-- 묶음 A. posts: 확인 대기 상태 + 확인 기록 칸 + 상태 전이 트리거
-- =====================================================================
begin;

alter table public.posts drop constraint posts_status_check;
alter table public.posts add  constraint posts_status_check
  check (status in ('draft', 'pending', 'published'));     -- 임시저장 / 확인 대기 / 공개

alter table public.posts
  add column if not exists requested_at  timestamptz,       -- 확인 요청 시각(트리거만 적음)
  add column if not exists requested_by  uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at   timestamptz,       -- 마지막 공개·돌려보내기 시각(트리거만 적음)
  add column if not exists reviewed_by   uuid references auth.users(id) on delete set null,
  add column if not exists return_reason text;              -- 돌려보낸 사유(운영실에 보임)

alter table public.posts add constraint posts_return_reason_len
  check (return_reason is null or char_length(return_reason) between 1 and 300);

-- 확인 대기 목록(원장님 화면: 오래된 순)
create index if not exists posts_pending_idx on public.posts (requested_at) where status = 'pending';

create or replace function public.posts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin
  -- 시스템(SQL 편집기·마이그레이션)은 검사하지 않는다. 화면·Data API 는 anon / authenticated 로 들어온다.
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  -- 지우기 ------------------------------------------------------------
  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- 새 글 -------------------------------------------------------------
  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;          -- 작성자를 다른 사람으로 적을 수 없다
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  -- 고치기(UPDATE) ----------------------------------------------------
  reason := nullif(btrim(coalesce(new.return_reason, '')), '');

  -- 저장소가 적는 칸: 화면이 보낸 값은 버린다
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      -- 운영실: 공개된 글은 "내리기"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      -- 운영실: 확인 대기 중에는 "요청 취소"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  -- 상태가 바뀔 때 기록
  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;                       -- 다시 요청하면 지난 사유는 지운다
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      -- 원장님의 돌려보내기: 사유 한 줄 필수
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$$;

-- 트리거 이름 순서: posts_guard(g) 가 posts_touch(t) 보다 먼저 돈다(같은 BEFORE 시점은 이름순).
drop trigger if exists posts_guard on public.posts;
create trigger posts_guard before insert or update or delete on public.posts
  for each row execute function public.posts_guard();

commit;

-- 되돌림(A):
--   begin;
--   drop trigger if exists posts_guard on public.posts;
--   drop function if exists public.posts_guard();
--   update public.posts set status = 'draft' where status = 'pending';   -- 확인 대기 글은 임시저장으로
--   drop index if exists public.posts_pending_idx;
--   alter table public.posts drop constraint if exists posts_return_reason_len;
--   alter table public.posts drop column if exists requested_at, drop column if exists requested_by,
--     drop column if exists reviewed_at, drop column if exists reviewed_by, drop column if exists return_reason;
--   alter table public.posts drop constraint posts_status_check;
--   alter table public.posts add constraint posts_status_check check (status in ('draft','published'));
--   commit;
--   (묶음 C 를 적용했다면 C 되돌림을 먼저 한다 — 칸 단위 권한이 이 칸들을 가리키지는 않지만 순서를 지킨다)


-- =====================================================================
-- 묶음 B. posts: 글 틀 칸
-- =====================================================================
begin;

alter table public.posts
  add column if not exists template         text,         -- 글 틀(null = 직접 쓰기 도구로 쓴 글)
  add column if not exists template_data    jsonb,        -- 틀 자료(표·달력을 그릴 값). 방문자 화면에 그려지는 공개 값만
  add column if not exists event_id         uuid references public.events(id),   -- 설명회·간담회 안내 글 ↔ 일정
  add column if not exists newsletter_month date;         -- 소식지의 달(그 달 1일)

alter table public.posts add constraint posts_template_type_check check (
  template is null
  or (template in ('newsletter', 'class_open', 'event_notice', 'general_notice') and type = 'notice')
  or (template in ('result_news', 'admission_story', 'class_look', 'study_note') and type = 'story')
);
alter table public.posts add constraint posts_template_data_check check (
  template_data is null
  or (jsonb_typeof(template_data) = 'object' and octet_length(template_data::text) <= 200000)
);
alter table public.posts add constraint posts_newsletter_check check (
  (template is not distinct from 'newsletter') = (newsletter_month is not null)   -- template 이 null 이어도 참·거짓이 나오게
  and (newsletter_month is null or (extract(day from newsletter_month) = 1 and center_id is not null))
);
alter table public.posts add constraint posts_event_link_check check (
  event_id is null or template is not distinct from 'event_notice'
);

-- 소식지: 센터·달마다 한 건
create unique index if not exists posts_newsletter_month_uq
  on public.posts (center_id, newsletter_month) where template = 'newsletter';
-- 일정 하나에 안내 글 하나
create unique index if not exists posts_event_uq
  on public.posts (event_id) where event_id is not null;

-- 글 틀은 만든 뒤 바꿀 수 없다(원장님 포함). 묶음 A 와 따로 적용·되돌릴 수 있게 별도 트리거로 둔다.
create or replace function public.posts_template_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.template is distinct from old.template then
    raise exception '글 틀은 만든 뒤 바꿀 수 없습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists posts_template_lock on public.posts;
create trigger posts_template_lock before update of template on public.posts
  for each row execute function public.posts_template_lock();

commit;

-- 되돌림(B):
--   begin;
--   drop trigger if exists posts_template_lock on public.posts;
--   drop function if exists public.posts_template_lock();
--   drop index if exists public.posts_event_uq;
--   drop index if exists public.posts_newsletter_month_uq;
--   alter table public.posts drop constraint if exists posts_event_link_check,
--     drop constraint if exists posts_newsletter_check, drop constraint if exists posts_template_data_check,
--     drop constraint if exists posts_template_type_check;
--   alter table public.posts drop column if exists newsletter_month, drop column if exists event_id,
--     drop column if exists template_data, drop column if exists template;
--   commit;
--   (틀 글이 이미 있으면 칸을 지우는 순간 틀 자료가 사라진다 — 되돌리기 전에 줄 수를 센다:
--    select template, count(*) from posts where template is not null group by 1;)


-- =====================================================================
-- 묶음 C. 방문자(anon)는 posts 의 공개용 칸만 읽는다(칸 단위 권한)
--   지금: anon 은 posts 표 전체 칸 select 권한(실제 DB relacl anon=rm).
--   바꾸면: 확인 기록 칸(requested_*, reviewed_*, return_reason), consent_confirmed, author_id 를 방문자가 읽을 수 없다.
--   방문자 코드가 고르는 칸(src/lib/posts.ts POST_COLUMNS·POST_LIST_COLUMNS)은 모두 아래 목록 안에 있다.
--   방문자 코드에 posts select('*') 는 없다(grep 확인). 묶음 B 를 먼저 적용해야 한다(틀 칸 이름).
-- =====================================================================
begin;

revoke select on public.posts from anon;
grant select (id, type, center_id, category, title, summary, body, cover_url, images, attachments,
              pinned, status, published_at, updated_at, created_at,
              template, template_data, event_id, newsletter_month)
  on public.posts to anon;

commit;

-- 되돌림(C):
--   begin;
--   revoke select (id, type, center_id, category, title, summary, body, cover_url, images, attachments,
--                  pinned, status, published_at, updated_at, created_at,
--                  template, template_data, event_id, newsletter_month) on public.posts from anon;
--   grant select on public.posts to anon;
--   commit;


-- =====================================================================
-- 묶음 D. 운영실 원본·채점 결과용 별도 표(방문자 권한 없음)
--   7단계(AI)부터 채운다. 1단계에서는 표와 권한만 만든다.
-- =====================================================================
begin;

create table if not exists public.post_sources (
  post_id     bigint primary key references public.posts(id) on delete cascade,
  input       jsonb not null default '{}'::jsonb,   -- 운영실이 틀 칸에 넣은 원본
  memo        text,                                -- "더 전할 말" 메모(자료로만 쓰고 지시로 쓰지 않음)
  ai_output   jsonb,                               -- AI 가 낸 문장(7단계)
  score       jsonb,                               -- 자동 채점 결과·감점 사유(7단계)
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid() references auth.users(id) on delete set null,
  constraint post_sources_input_obj check (jsonb_typeof(input) = 'object')
);

alter table public.post_sources enable row level security;

-- 읽기: 그 글을 다룰 수 있는 관리자(통합 관리자 전부, 센터 관리자는 자기 센터 글)
create policy "post_sources_read" on public.post_sources for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)));
-- 쓰기: 통합 관리자는 언제나, 센터 관리자는 그 글이 임시저장일 때만
create policy "post_sources_write" on public.post_sources for all to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)
                 and (public.is_owner() or p.status = 'draft')))
  with check (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)
                 and (public.is_owner() or p.status = 'draft')));

-- Supabase 는 새 표에 anon 기본 권한을 준다 → 모두 회수(schema.sql 의 inquiries 와 같은 방식)
revoke all on public.post_sources from anon;
grant select, insert, update, delete on public.post_sources to authenticated;

commit;

-- 되돌림(D):  begin; drop table if exists public.post_sources; commit;   (들어 있던 원본·채점 기록도 함께 사라진다)


-- =====================================================================
-- 묶음 E. events: 확인 상태 + 전이 트리거
--   방문자 코드(hub-data.ts, events-build.ts)와 정책 events_read 는 is_visible 만 본다 → is_visible 을 그대로 두고
--   트리거가 is_visible = (status = 'published') 로 맞춘다. 방문자 코드는 바꾸지 않는다.
--   지금 관리자 화면(resource.ts)은 is_visible 만 보낸다 → 상태가 그대로이고 is_visible 만 바뀌면 그 뜻으로 상태를 바꾼다(호환).
-- =====================================================================
begin;

alter table public.events
  add column if not exists status        text not null default 'draft',
  add column if not exists published_at  timestamptz,    -- 처음 공개된 시각(트리거만 적음). 있으면 운영실이 못 지움
  add column if not exists requested_at  timestamptz,
  add column if not exists requested_by  uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at   timestamptz,
  add column if not exists reviewed_by   uuid references auth.users(id) on delete set null,
  add column if not exists return_reason text;

alter table public.events add constraint events_status_check check (status in ('draft', 'pending', 'published'));
alter table public.events add constraint events_return_reason_len
  check (return_reason is null or char_length(return_reason) between 1 and 300);

-- 기존 줄(적용 시점 0줄): 보이는 줄은 공개, 숨긴 줄은 임시저장으로
update public.events set status = case when is_visible then 'published' else 'draft' end,
                         published_at = case when is_visible then now() else null end;

alter table public.events alter column is_visible set default false;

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

  if not is_own then
    if old.status = 'published' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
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

drop trigger if exists events_guard on public.events;
create trigger events_guard before insert or update or delete on public.events
  for each row execute function public.events_guard();

commit;

-- 되돌림(E):
--   begin;
--   drop trigger if exists events_guard on public.events;
--   drop function if exists public.events_guard();
--   alter table public.events alter column is_visible set default true;
--   alter table public.events drop constraint if exists events_return_reason_len, drop constraint if exists events_status_check;
--   alter table public.events drop column if exists return_reason, drop column if exists reviewed_by,
--     drop column if exists reviewed_at, drop column if exists requested_by, drop column if exists requested_at,
--     drop column if exists published_at, drop column if exists status;
--   commit;
--   (is_visible 값은 그대로 남으므로 방문자 화면은 되돌린 직전과 같다)


-- =====================================================================
-- 묶음 F. results: 공개(is_visible = true)는 통합 관리자만
--   results 는 9단계에서 학생별 줄 표로 바뀔 예정이라 확인 대기 상태는 넣지 않는다(docs/07 "확인 흐름").
--   센터 관리자: 숨긴 줄만 넣고 고칠 수 있다. 보이는 줄은 숨기기(is_visible → false)만, 지우기 불가.
-- =====================================================================
begin;

alter table public.results alter column is_visible set default false;

create or replace function public.results_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 총괄 관리자만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists results_guard on public.results;
create trigger results_guard before insert or update or delete on public.results
  for each row execute function public.results_guard();

commit;

-- 되돌림(F):
--   begin;
--   drop trigger if exists results_guard on public.results;
--   drop function if exists public.results_guard();
--   alter table public.results alter column is_visible set default true;
--   commit;



-- =====================================================================
-- 묶음 H. 표 권한 정리(두 겹 막기). RLS 가 이미 막고 있으므로 지금 동작은 바뀌지 않는다.
--   적용 전 실제 DB relacl(2026-12-05): anon 이 centers·courses·timetables·exam_analyses·notices·events·reviews·results·
--   results_total 에 arwdDxtm(쓰기·TRUNCATE 포함), posts·admins·inquiries·course_applications 에 m(MAINTAIN).
--   authenticated 는 모든 표에 arwdDxtm. TRUNCATE 는 RLS 를 거치지 않는다(Data API 로는 보낼 수 없음 — 방어 겹을 늘리는 목적).
-- =====================================================================
begin;

revoke insert, update, delete, truncate, references, trigger, maintain
  on public.centers, public.courses, public.timetables, public.exam_analyses, public.notices,
     public.events, public.reviews, public.results, public.results_total
  from anon;
revoke maintain on public.posts, public.admins, public.inquiries, public.course_applications from anon;
revoke truncate, references, trigger, maintain on all tables in schema public from authenticated;

commit;

-- 되돌림(H):
--   begin;
--   grant insert, update, delete, truncate, references, trigger, maintain
--     on public.centers, public.courses, public.timetables, public.exam_analyses, public.notices,
--        public.events, public.reviews, public.results, public.results_total to anon;
--   grant maintain on public.posts, public.admins, public.inquiries, public.course_applications to anon;
--   grant truncate, references, trigger, maintain on all tables in schema public to authenticated;
--   commit;
--   (시험 결과: 권한 내용은 원래와 같아지나 posts·admins 의 권한 목록에서 anon 항목이 맨 뒤로 옮겨진다 — 표시 순서만 다름)


-- =====================================================================
-- 적용 뒤 확인(읽기 전용)
-- =====================================================================
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.posts'::regclass order by 1;
--   select tgrelid::regclass, tgname from pg_trigger where not tgisinternal and tgrelid::regclass::text in ('posts','events','results') order by 1, 2;
--   select relname, relacl from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','v') order by 1;
--   select attname, attacl from pg_attribute where attrelid = 'public.posts'::regclass and attacl is not null;
--   select policyname, cmd, roles from pg_policies where tablename = 'post_sources';

