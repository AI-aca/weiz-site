-- =====================================================================
-- 묶음 PV — 글 조회수(관리자 전용, 방문자 화면에는 보이지 않음). Item 156, 원장님 승인 2026-12-17(계획서 p7v4k9m2q8x3n5r 권고안).
--
-- ** 운영 DB 적용됨 — 2026-12-17 22시대(원장님 승인, 총괄 적용. 적용 전 되돌림 시험 40/40 통과). **
--   시험: supabase/tests/post-views-test.sql(이 묶음 본문 + 시험 + 되돌림 본문을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--   화면: 방문자 열람 집계 src/lib/post-views.ts(함수 increment_post_view 만 부름), 관리자 글 목록(src/lib/admin/screens/posts.ts) ·
--         대시보드(src/lib/admin/screens/dashboard.ts)가 post_views 를 읽는다. 적용 전 DB(개발 DB 등)에서는 화면이 조회수만 빼고 그대로 동작한다
--         (방문자: 함수 없음 404 를 조용히 넘김, 관리자: 표 없음 오류면 조회수 문구 생략 · 대시보드 칸만 안내).
--
-- 만드는 것
--   PV-1 표 public.post_views(post_id 기본 키 → posts(id) on delete cascade, views bigint >= 0, updated_at)
--     * posts 에 칸을 더하지 않는다: 열람마다 posts 를 UPDATE 하면 posts_touch 가 updated_at 을 바꿔 관리자 화면의
--       동시 수정 검사(updatePostIfSame — updated_at 일치 조건)가 깨지고 posts_guard · event_pair_check 가 돈다.
--       방문자 posts 조회(묶음 C 칸 단위 권한) · 정적 빌드(posts-build.ts)에도 조회수가 섞일 길이 없다.
--   PV-2 권한(두 겹)
--     * 방문자(anon) · PUBLIC: 표 권한 전부 회수 → 읽기 · 쓰기 모두 42501.
--     * 로그인(authenticated): select 만(관리자도 직접 INSERT · UPDATE · DELETE 로 조회수를 바꿀 수 없음).
--     * RLS post_views_read: posts 와 이어 can_manage(p.center_id) — 총괄은 전부(통합 공지 · 입시정보 포함),
--       센터 관리자는 자기 센터 글만, 비활성(is_active = false — 묶음 GA) · 관리자 아닌 계정은 0줄.
--   PV-3 함수 public.increment_post_view(p_post_id bigint) returns void — security definer, search_path 고정
--     * 공개(status = 'published') 글만 1 올린다. 없는 글 · 비공개 글 · null · 0 이하는 오류 없이 그냥 끝낸다(비공개 글이 있는지 알려 주지 않음).
--     * 돌려주는 값이 없다(void) — 방문자가 응답으로 조회수를 알아낼 수 없다.
--     * 실행 권한은 anon 만. 로그인한 관리자가 같은 브라우저에서 [사이트에서 보기]로 열어도(authenticated 토큰) 42501 로 막혀
--       본인 열람이 조회수에 들지 않는다(화면은 오류를 조용히 넘김).
-- 바꾸지 않는 것: posts 를 비롯한 다른 표 · 정책 · 함수 · 자료.
-- 전제: 묶음 GA(can_manage 의 is_active — supabase/google-auth.sql). GA 전 DB 에서도 만들어지지만 비활성 판정은 GA 뒤부터.
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/post-views.sql
-- 다시 실행해도 안전하다(create table if not exists · drop policy if exists · create or replace · revoke/grant).
-- 적용 뒤 확인(읽기 전용):
--   select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'post_views' order by ordinal_position;
--   select relname, relrowsecurity, relacl from pg_class where relname = 'post_views';   → relacl 에 anon 없음, authenticated=r 만
--   select policyname, cmd, roles, qual from pg_policies where tablename = 'post_views';  → post_views_read 1줄(SELECT, authenticated)
--   select proname, prosecdef, proconfig, proacl, prorettype::regtype from pg_proc where proname = 'increment_post_view';
--     → prosecdef true · search_path=public, pg_temp · 실행 권한 anon 만 · void
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 PV 본문 시작 ----
-- PV-1 표(posts 와 분리)
create table if not exists public.post_views (
  post_id    bigint primary key references public.posts(id) on delete cascade,
  views      bigint not null default 0 check (views >= 0),
  updated_at timestamptz not null default now()
);

-- PV-2 권한: 방문자는 표에 닿지 못하고, 관리자는 자기가 다룰 수 있는 글의 조회수만 읽는다
alter table public.post_views enable row level security;

drop policy if exists "post_views_read" on public.post_views;
create policy "post_views_read" on public.post_views
  for select to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id and public.can_manage(p.center_id)
    )
  );

revoke all on public.post_views from public, anon, authenticated;
grant select on public.post_views to authenticated;

-- PV-3 조회수 올리기(방문자만): 공개 글이면 1 올리고 아무것도 돌려주지 않는다
create or replace function public.increment_post_view(p_post_id bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_post_id is null or p_post_id <= 0 then
    return;
  end if;
  if not exists (
    select 1 from public.posts where id = p_post_id and status = 'published'
  ) then
    return;
  end if;
  insert into public.post_views (post_id, views, updated_at)
  values (p_post_id, 1, now())
  on conflict (post_id) do update
    set views = public.post_views.views + 1,
        updated_at = now();
end
$$;

revoke all on function public.increment_post_view(bigint) from public, anon, authenticated;
grant execute on function public.increment_post_view(bigint) to anon;
-- ---- 묶음 PV 본문 끝 ----

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 표 · 함수를 바로 알게

-- =====================================================================
-- 되돌림(필요할 때만). 쌓인 조회수 기록도 함께 사라진다(되살릴 수 없음). 화면은 되돌리지 않아도 된다
-- (방문자 집계는 함수 없음을 조용히 넘기고, 관리자 화면은 조회수 문구만 빠진다).
--   begin;
--   -- ---- 되돌림 PV 본문 시작 ----
--   drop function if exists public.increment_post_view(bigint);
--   drop table if exists public.post_views;
--   -- ---- 되돌림 PV 본문 끝 ----
--   commit;
--   notify pgrst, 'reload schema';
-- =====================================================================
