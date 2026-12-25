-- =====================================================================
-- 글 표 posts — 공지사항 · 센터 이야기 · 입시정보 (원장님 결정 2026-11-30, docs/07 "posts")
-- 사용법: schema.sql 이 이미 적용된 DB 에서 SQL Editor 에 붙여넣고 Run.
--         여러 번 실행해도 같은 결과가 된다(표·색인은 없을 때만 만들고, 함수·트리거·정책은 다시 만든다).
--         schema.sql 맨 아래에도 같은 내용이 들어 있다.
--
-- 규칙
--   * type: notice(공지사항) / story(센터 이야기) / admission(입시정보)
--   * center_id: 센터 id 또는 null(통합)
--       admission = 통합(null)만, story = 센터만, notice = 센터 또는 통합
--       통합 공지(notice, null)는 5개 센터 공지사항에도 함께 보인다(화면 쪽 조회 규칙).
--   * category: 분류 이름. 목록은 코드 한 곳(src/lib/posts.ts)에서 관리한다(DB 에서 값을 묶지 않음).
--       예외: '내신 우수자' 분류는 consent_confirmed(본인·학부모 동의 확인)가 true 여야 발행된다.
--   * body: 제한된 마크다운(평범한 글자도 그대로 읽힌다). HTML 은 화면에서 글자로 보인다.
--   * 주소 번호 = id (자동 증가, 직접 넣을 수 없음)
--   * 발행(status = 'published')할 때 published_at 이 비어 있으면 지금 시각이 들어간다(트리거).
--     수정할 때마다 updated_at 이 지금 시각으로 바뀐다(트리거).
--   * 외부 도구도 센터 관리자 계정의 access token(anon key)으로 행을 넣을 수 있지만, supabase/review-flow.sql(확인 흐름,
--     운영 DB 적용됨 2026-12-06) 뒤에는 임시저장(draft)·확인 대기(pending)로만 들어간다. 공개(published)는 통합 관리자만 한다.
--     상태 값도 review-flow.sql 이 draft/pending/published 로 늘린다(아래 표 정의는 처음 만들 때의 모양).
--   * **review-flow.sql 을 적용한 DB 에는 이 파일을 다시 실행하지 않는다.** 아래 "grant select on public.posts to anon" 이
--     방문자 칸 제한(review-flow 묶음 C)을 풀어 돌려보낸 사유 등 내부 칸이 방문자에게 열린다.
--     이미 실행했다면 applied-check.sql 머리말의 "이미 다시 돌렸다면" 아래 두 문장(review-flow 묶음 C 의 revoke · grant)을 곧바로 넣는다.
-- =====================================================================

create table if not exists public.posts (
  id                bigint generated always as identity primary key,   -- 주소용 짧은 번호
  type              text not null check (type in ('notice','story','admission')),
  center_id         text references public.centers(id),                -- null = 통합
  category          text,                                              -- 분류(공지사항은 비워 둠)
  title             text not null check (char_length(title) between 1 and 200),
  summary           text,                                              -- 목록·검색 설명용, 비면 본문 앞부분
  body              text not null default '',                          -- 제한된 마크다운
  cover_url         text,                                              -- 대표 이미지
  images            jsonb not null default '[]'::jsonb,                -- [{"url": "...", "alt": "설명"}] 순서대로
  attachments       jsonb not null default '[]'::jsonb,                -- [{"url": "...", "name": "파일 이름.pdf"}]
  pinned            boolean not null default false,                    -- 상단 고정
  status            text not null default 'draft' check (status in ('draft','published')),
  published_at      timestamptz,
  consent_confirmed boolean not null default false,                    -- 본인·학부모 동의 확인
  author_id         uuid default auth.uid() references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint posts_scope_check check (
    (type = 'admission' and center_id is null)
    or (type = 'story' and center_id is not null)
    or type = 'notice'
  ),
  constraint posts_images_array check (jsonb_typeof(images) = 'array'),
  constraint posts_attachments_array check (jsonb_typeof(attachments) = 'array'),
  constraint posts_consent_check check (
    status <> 'published' or category is distinct from '내신 우수자' or consent_confirmed
  )
);

create index if not exists posts_list_idx on public.posts (type, center_id, status, published_at desc);

-- 발행 시각 · 수정 시각 -------------------------------------------------
create or replace function public.posts_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end
$$;

drop trigger if exists posts_touch on public.posts;
create trigger posts_touch before insert or update on public.posts
  for each row execute function public.posts_touch();

-- RLS -------------------------------------------------------------------
-- 방문자: 발행된 글만 읽는다.
-- 쓰기: can_manage(center_id) — 센터 관리자는 자기 센터 글만, 통합 관리자는 전체.
--       center_id 가 null 인 글(입시정보 · 통합 공지)은 can_manage(null) = 통합 관리자만.
alter table public.posts enable row level security;

drop policy if exists "posts_read"  on public.posts;
drop policy if exists "posts_write" on public.posts;
create policy "posts_read"  on public.posts for select using (status = 'published' or can_manage(center_id));
create policy "posts_write" on public.posts for all
  using (can_manage(center_id)) with check (can_manage(center_id));

-- Data API 권한 ---------------------------------------------------------
-- 방문자는 조회만. Supabase 가 새 표에 주는 나머지 기본 권한은 회수한다(schema.sql 의 revoke 와 같은 방식).
grant select on public.posts to anon, authenticated;
grant select, insert, update, delete on public.posts to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.posts from anon;

-- =====================================================================
-- 확인용 (결과만 보고 아무것도 바꾸지 않는다)
--   select policyname, cmd from pg_policies where tablename = 'posts';
--   select grantee, privilege_type from information_schema.role_table_grants
--     where table_name = 'posts' and grantee in ('anon','authenticated') order by 1, 2;
-- =====================================================================
