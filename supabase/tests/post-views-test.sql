-- =====================================================================
-- 묶음 PV(글 조회수 — post_views 표 · increment_post_view 함수) 시험. supabase/post-views.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표 · 함수 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 PV 도 이 거래 안에서만 적용한다(본문은 supabase/post-views.sql 의 "묶음 PV 본문"과 글자 그대로 같다 —
--     src/lib/admin/__tests__/post-views-sql.test.mjs 가 견준다).
--   * 가짜 계정 4개(원장님 …a1 / 송도 운영실 …a2 / 관리자 아닌 계정 …a3 / 비활성 송도 운영실 …a4, 이메일 @example.invalid),
--     가짜 글(번호 909101~909107 직접 지정, 제목 "[가짜] pv …")과 시험 도구(표 public._pv_result, 함수 public._pv_try · _pv_check)는
--     거래 안에서만 존재한다.
--   * 예약 · 문의 · 실적 등 개인정보 표는 읽지도 쓰지도 않는다.
-- 실행(승인 뒤에만):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/post-views-test.sql
-- 결과: 오류 문구 "POST_VIEWS_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 실행 뒤 확인(읽기 전용): post_views 표 · increment_post_view 함수 0(적용 전 DB), _pv 표 · 함수 0, 시험 계정(@example.invalid 의 …a1~a4) 0.
-- 번호: 1xx 표 · 제약 · 3xx 함수(방문자) · 2xx 방문자 표 차단 · 4xx 관리자 RLS · 쓰기 차단 · 8xx 끝 상태 · 9xx 되돌림 · 다시 적용
-- 전제: 묶음 GA(admins.is_active — supabase/google-auth.sql)가 적용된 DB.
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구 =====
create table public._pv_result (seq int, label text, expected text, got text);
grant select, insert on public._pv_result to anon, authenticated;

-- p_sql 결과(글자 한 칸)를 견준다. 실패면 'fail:SQLSTATE'
create function public._pv_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare v text;
begin
  begin
    execute p_sql into v;
    insert into public._pv_result values (p_seq, p_label, p_expected, coalesce(v, 'null'));
  exception when others then
    insert into public._pv_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
create function public._pv_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._pv_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._pv_try(int, text, text, text) to anon, authenticated;
grant execute on function public._pv_check(int, text, boolean) to anon, authenticated;

-- ===== 묶음 PV 본문(supabase/post-views.sql 과 글자 그대로) =====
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

-- ===== 가짜 계정 · 글(시스템 권한 — posts_guard 는 시스템을 검사하지 않음) =====
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 'pv-owner@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a2', 'pv-songdo@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a3', 'pv-nobody@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000a4', 'pv-off@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000a1', '[가짜] pv 원장', 'owner', null),
  ('00000000-0000-4000-8000-0000000000a2', '[가짜] pv 송도', 'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000000000a4', '[가짜] pv 쉬는 송도', 'manager', 'songdo');
update public.admins set is_active = false where id = '00000000-0000-4000-8000-0000000000a4';
insert into public.posts (id, type, center_id, title, body, status, published_at) overriding system value values
  (909101, 'notice', 'songdo', '[가짜] pv 송도 공개', '[가짜] 본문', 'published', now()),
  (909102, 'notice', 'cheongna', '[가짜] pv 청라 공개', '[가짜] 본문', 'published', now()),
  (909103, 'notice', null, '[가짜] pv 통합 공지', '[가짜] 본문', 'published', now()),
  (909104, 'admission', null, '[가짜] pv 입시정보', '[가짜] 본문', 'published', now()),
  (909105, 'notice', 'songdo', '[가짜] pv 송도 임시', '[가짜] 본문', 'draft', null),
  (909106, 'notice', 'songdo', '[가짜] pv 송도 대기', '[가짜] 본문', 'pending', null),
  (909107, 'notice', 'songdo', '[가짜] pv 지울 글', '[가짜] 본문', 'published', now());
-- 열람 전 글의 수정 시각(열람이 posts 를 건드리지 않는지 8xx 에서 견줌)
create temporary table _pv_before on commit drop as select id, updated_at from public.posts where id between 909101 and 909107;

-- ===== 1xx 표 · 제약(시스템) =====
select public._pv_check(101, 'S 표가 있고 RLS 켬', (select relrowsecurity from pg_class where oid = 'public.post_views'::regclass));
select public._pv_try(102, 'S views 음수는 거절(검사 제약)', 'fail:23514',
  $q$insert into public.post_views (post_id, views) values (909101, -1) returning 'x'$q$);
select public._pv_try(103, 'S 없는 글 번호는 거절(외래키)', 'fail:23503',
  $q$insert into public.post_views (post_id, views) values (999999999, 1) returning 'x'$q$);

-- ===== 3xx 함수: 방문자(anon) =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._pv_try(301, 'V 공개 글 1회차 — 돌려주는 값 없음(void)', '', $q$select coalesce(public.increment_post_view(909101)::text, '')$q$);
select public._pv_try(302, 'V 공개 글 2회차', '', $q$select coalesce(public.increment_post_view(909101)::text, '')$q$);
select public._pv_try(303, 'V 청라 공개 글', '', $q$select coalesce(public.increment_post_view(909102)::text, '')$q$);
select public._pv_try(304, 'V 통합 공지', '', $q$select coalesce(public.increment_post_view(909103)::text, '')$q$);
select public._pv_try(305, 'V 입시정보', '', $q$select coalesce(public.increment_post_view(909104)::text, '')$q$);
select public._pv_try(306, 'V 임시저장 글 — 오류 없이 끝', '', $q$select coalesce(public.increment_post_view(909105)::text, '')$q$);
select public._pv_try(307, 'V 확인 대기 글 — 오류 없이 끝', '', $q$select coalesce(public.increment_post_view(909106)::text, '')$q$);
select public._pv_try(308, 'V 없는 글 — 오류 없이 끝', '', $q$select coalesce(public.increment_post_view(999999999)::text, '')$q$);
select public._pv_try(309, 'V null — 오류 없이 끝', '', $q$select coalesce(public.increment_post_view(null)::text, '')$q$);
select public._pv_try(310, 'V 0 — 오류 없이 끝', '', $q$select coalesce(public.increment_post_view(0)::text, '')$q$);
select public._pv_try(311, 'V 음수 — 오류 없이 끝', '', $q$select coalesce(public.increment_post_view(-5)::text, '')$q$);
select public._pv_try(312, 'V 지울 글 한 번', '', $q$select coalesce(public.increment_post_view(909107)::text, '')$q$);

-- ===== 2xx 방문자: 표 직접 접근 차단 =====
select public._pv_try(201, 'V 읽기 거절', 'fail:42501', $q$select count(*)::text from public.post_views$q$);
select public._pv_try(202, 'V 넣기 거절', 'fail:42501', $q$insert into public.post_views (post_id, views) values (909102, 100) returning 'x'$q$);
select public._pv_try(203, 'V 고치기 거절', 'fail:42501', $q$update public.post_views set views = 100 returning 'x'$q$);
select public._pv_try(204, 'V 지우기 거절', 'fail:42501', $q$delete from public.post_views returning 'x'$q$);
reset role;

-- 함수가 올린 결과(시스템이 본다): 공개 글만, 909101 은 2
select public._pv_try(350, 'Z 함수 결과: 공개 글 5개만 줄이 생김',
  '909101:2,909102:1,909103:1,909104:1,909107:1',
  $q$select string_agg(post_id || ':' || views, ',' order by post_id) from public.post_views where post_id between 909101 and 909107$q$);

-- ===== 4xx 관리자(authenticated) =====
-- 원장님: 전부(통합 공지 · 입시정보 포함)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select public._pv_try(401, 'O 원장님은 모든 글 조회수',
  '909101,909102,909103,909104,909107',
  $q$select string_agg(post_id::text, ',' order by post_id) from public.post_views where post_id between 909101 and 909107$q$);
select public._pv_try(402, 'O 원장님도 함수 실행 권한 없음(본인 열람 제외)', 'fail:42501', $q$select coalesce(public.increment_post_view(909101)::text, '')$q$);
select public._pv_try(403, 'O 원장님 넣기 거절', 'fail:42501', $q$insert into public.post_views (post_id, views) values (909105, 5) returning 'x'$q$);
select public._pv_try(404, 'O 원장님 고치기 거절', 'fail:42501', $q$update public.post_views set views = 999 where post_id = 909101 returning 'x'$q$);
select public._pv_try(405, 'O 원장님 지우기 거절', 'fail:42501', $q$delete from public.post_views where post_id = 909101 returning 'x'$q$);
select public._pv_try(406, 'O posts 와 이어 읽기(대시보드 조회 꼴)', '909101:[가짜] pv 송도 공개',
  $q$select v.post_id || ':' || p.title from public.post_views v join public.posts p on p.id = v.post_id where v.post_id between 909101 and 909107 order by v.views desc, v.post_id limit 1$q$);
reset role;

-- 송도 운영실: 송도 글만(청라 · 통합 공지 · 입시정보는 0)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a2","role":"authenticated"}', true);
set local role authenticated;
select public._pv_try(411, 'M 송도 운영실은 송도 글만', '909101,909107',
  $q$select string_agg(post_id::text, ',' order by post_id) from public.post_views where post_id between 909101 and 909107$q$);
select public._pv_try(412, 'M 청라 · 통합 · 입시정보 0줄', '0',
  $q$select count(*)::text from public.post_views where post_id in (909102, 909103, 909104)$q$);
select public._pv_try(413, 'M 함수 실행 권한 없음', 'fail:42501', $q$select coalesce(public.increment_post_view(909101)::text, '')$q$);
select public._pv_try(414, 'M 고치기 거절', 'fail:42501', $q$update public.post_views set views = 0 where post_id = 909101 returning 'x'$q$);
reset role;

-- 관리자 아닌 로그인 계정 · 비활성 관리자: 0줄
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a3","role":"authenticated"}', true);
set local role authenticated;
select public._pv_try(421, 'N 관리자 아닌 계정 0줄', '0', $q$select count(*)::text from public.post_views where post_id between 909101 and 909107$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a4","role":"authenticated"}', true);
set local role authenticated;
select public._pv_try(422, 'N 비활성 송도 운영실 0줄', '0', $q$select count(*)::text from public.post_views where post_id between 909101 and 909107$q$);
reset role;

-- ===== 8xx 끝 상태(시스템) =====
select set_config('request.jwt.claims', '', true);
select public._pv_check(801, 'Z 열람이 posts 를 건드리지 않음(수정 시각 그대로)',
  (select bool_and(p.updated_at = b.updated_at) and count(*) = 7 from public.posts p join _pv_before b on b.id = p.id));
select public._pv_check(802, 'Z increment_post_view: security definer · search_path 고정 · void',
  (select prosecdef and proconfig = array['search_path=public, pg_temp'] and prorettype = 'void'::regtype
     from pg_proc where oid = 'public.increment_post_view(bigint)'::regprocedure));
select public._pv_check(803, 'Z 실행 권한: anon 예 · authenticated 아니오 · PUBLIC 아니오',
  has_function_privilege('anon', 'public.increment_post_view(bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.increment_post_view(bigint)', 'execute')
  and not exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.increment_post_view(bigint)'::regprocedure and a.grantee = 0));
select public._pv_check(804, 'Z 표 권한: anon 없음 · authenticated 는 select 만',
  not has_table_privilege('anon', 'public.post_views', 'select')
  and not has_table_privilege('anon', 'public.post_views', 'insert')
  and has_table_privilege('authenticated', 'public.post_views', 'select')
  and not has_table_privilege('authenticated', 'public.post_views', 'insert')
  and not has_table_privilege('authenticated', 'public.post_views', 'update')
  and not has_table_privilege('authenticated', 'public.post_views', 'delete')
  and not has_table_privilege('authenticated', 'public.post_views', 'truncate'));
-- 글을 지우면 조회수 줄도 사라짐(on delete cascade)
delete from public.posts where id = 909107;
select public._pv_check(805, 'Z 글 지우면 조회수 줄도 지워짐', (select count(*) = 0 from public.post_views where post_id = 909107));

-- ===== 9xx 되돌림 · 다시 적용 =====
-- ---- 되돌림 PV 본문 시작 ----
drop function if exists public.increment_post_view(bigint);
drop table if exists public.post_views;
-- ---- 되돌림 PV 본문 끝 ----
select public._pv_check(901, 'R 되돌림 뒤 함수 · 표 없음',
  (select count(*) = 0 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'increment_post_view')
  and to_regclass('public.post_views') is null);
-- 다시 적용(본문과 같은 문 — 여러 번 실행해도 안전한지)
create table if not exists public.post_views (
  post_id    bigint primary key references public.posts(id) on delete cascade,
  views      bigint not null default 0 check (views >= 0),
  updated_at timestamptz not null default now()
);
alter table public.post_views enable row level security;
drop policy if exists "post_views_read" on public.post_views;
create policy "post_views_read" on public.post_views
  for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)));
revoke all on public.post_views from public, anon, authenticated;
grant select on public.post_views to authenticated;
create or replace function public.increment_post_view(p_post_id bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_post_id is null or p_post_id <= 0 then return; end if;
  if not exists (select 1 from public.posts where id = p_post_id and status = 'published') then return; end if;
  insert into public.post_views (post_id, views, updated_at) values (p_post_id, 1, now())
  on conflict (post_id) do update set views = public.post_views.views + 1, updated_at = now();
end
$$;
revoke all on function public.increment_post_view(bigint) from public, anon, authenticated;
grant execute on function public.increment_post_view(bigint) to anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._pv_try(902, 'R 다시 적용 뒤 방문자 집계 됨', '', $q$select coalesce(public.increment_post_view(909101)::text, '')$q$);
reset role;
select public._pv_try(903, 'R 다시 적용 뒤 새 줄 1', '909101:1',
  $q$select string_agg(post_id || ':' || views, ',') from public.post_views where post_id between 909101 and 909107$q$);

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._pv_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 200), E'\n' order by seq)
    into x, r
    from public._pv_result where got is distinct from expected;
  raise exception E'POST_VIEWS_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
