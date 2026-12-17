-- =====================================================================
-- 묶음 MR(media_referenced — 보관함 주소가 어느 글에라도 붙었는지) 시험. supabase/media-referenced.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(함수 · 표 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 MR 도 이 거래 안에서만 적용한다(본문은 supabase/media-referenced.sql 의 "묶음 MR 본문"과 글자 그대로 같다).
--   * 가짜 계정 3개(원장님 …f1 / 송도 운영실 …f2 / 관리자 아닌 계정 …f3, 이메일 @example.invalid), 가짜 글(번호 909001~909009 직접 지정,
--     제목 "[가짜] mr …")과 시험 도구(표 public._mr_result, 함수 public._mr_try · _mr_check)는 거래 안에서만 존재한다.
--   * 예약 · 문의 · 실적 등 개인정보 표는 읽지도 쓰지도 않는다.
-- 실행(승인 뒤에만):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/media-referenced-test.sql
-- 결과: 오류 문구 "MEDIA_REFERENCED_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 실행 뒤 확인(읽기 전용): media_path · media_referenced 함수 0(적용 전 DB), _mr 표 · 함수 0, 시험 계정(@example.invalid 의 …f1~f3) 0.
-- 번호: 1xx 원장님 · 3xx 송도 운영실 · 6xx 방문자 · 관리자 아님 · 비활성 관리자(603) · 8xx 끝 상태 · 9xx 되돌림 · 다시 적용
-- 전제: 묶음 GA(admins.is_active — supabase/google-auth.sql)가 적용된 DB(2026-12-17 보강, PR #219 채점 권고 #1).
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구 =====
create table public._mr_result (seq int, label text, expected text, got text);
grant select, insert on public._mr_result to anon, authenticated;

-- p_sql 결과(text[] 한 칸)를 글자로 견준다. 실패면 'fail:SQLSTATE'
create function public._mr_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare v text;
begin
  begin
    execute p_sql into v;
    insert into public._mr_result values (p_seq, p_label, p_expected, coalesce(v, 'null'));
  exception when others then
    insert into public._mr_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
create function public._mr_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._mr_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._mr_try(int, text, text, text) to anon, authenticated;
grant execute on function public._mr_check(int, text, boolean) to anon, authenticated;

-- ===== 묶음 MR 본문(supabase/media-referenced.sql 과 글자 그대로) =====
-- ---- 묶음 MR 본문 시작 ----
create or replace function public.media_path(u text) returns text
language plpgsql immutable set search_path = public, pg_temp as $mp$
declare
  marker constant text := '/storage/v1/object/public/media/';
  i int;
  p text;
  b bytea := ''::bytea;
  ch text;
begin
  if u is null or length(u) > 2048 then
    return null;                             -- 너무 긴 주소는 견주지 않는다(화면 orphans.ts mediaPath 도 같은 상한 — 지우지 않음 쪽)
  end if;
  i := strpos(u, marker);
  if i = 0 then
    return null;
  end if;
  p := split_part(substr(u, i + length(marker)), '?', 1);
  if strpos(p, '%') = 0 then
    return p;                                -- 인코딩이 없으면 그대로(빠른 길)
  end if;
  i := 1;
  while i <= length(p) loop
    ch := substr(p, i, 1);
    if ch = '%' then
      if substr(p, i + 1, 2) !~ '^[0-9A-Fa-f]{2}$' then
        return null;                         -- 깨진 %XX(화면의 decodeURIComponent 도 실패) — 견주지 않는다
      end if;
      b := b || decode(substr(p, i + 1, 2), 'hex');
      i := i + 3;
    else
      b := b || convert_to(ch, 'UTF8');
      i := i + 1;
    end if;
  end loop;
  return convert_from(b, 'UTF8');
exception when others then
  return null;                               -- UTF-8 이 아닌 바이트 등
end
$mp$;
revoke all on function public.media_path(text) from public, anon, authenticated;

create or replace function public.media_referenced(urls text[]) returns text[]
language plpgsql stable security definer set search_path = public, pg_temp as $mr$
begin
  if not exists (select 1 from public.admins where id = auth.uid() and is_active) then
    raise exception 'media_referenced: 관리자만 쓸 수 있습니다.' using errcode = '42501';
  end if;
  if urls is null or cardinality(urls) = 0 then
    return '{}'::text[];
  end if;
  if cardinality(urls) > 200 then
    raise exception 'media_referenced: 한 번에 200개까지입니다(%개).', cardinality(urls) using errcode = '22023';
  end if;
  return coalesce((
    select array_agg(distinct q.u order by q.u)
      from (select t.u, public.media_path(t.u) as mp from unnest(urls) as t(u)) as q   -- 주소마다 한 번만 셈
     where q.mp is not null
       and q.mp in (
         select public.media_path(x.v)
           from public.posts p
           cross join lateral (
             select p.cover_url
             union all
             select e ->> 'url' from jsonb_array_elements(case when jsonb_typeof(p.images) = 'array' then p.images else '[]'::jsonb end) e
             union all
             select e ->> 'thumb' from jsonb_array_elements(case when jsonb_typeof(p.images) = 'array' then p.images else '[]'::jsonb end) e
             union all
             select e ->> 'url' from jsonb_array_elements(case when jsonb_typeof(p.attachments) = 'array' then p.attachments else '[]'::jsonb end) e
           ) as x(v)
          where x.v is not null
       )
  ), '{}'::text[]);
end
$mr$;
revoke all on function public.media_referenced(text[]) from public, anon;
grant execute on function public.media_referenced(text[]) to authenticated;
-- ---- 묶음 MR 본문 끝 ----

-- ===== 가짜 계정 · 글(시스템 권한) =====
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000f1', 'mr-owner@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000f2', 'mr-songdo@example.invalid', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000f3', 'mr-nobody@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000f1', '[가짜] mr 원장', 'owner', null),
  ('00000000-0000-4000-8000-0000000000f2', '[가짜] mr 송도', 'manager', 'songdo');
-- 909001: 김포 임시저장 글(송도 운영실 눈에는 안 보임)에 송도 폴더 파일이 붙어 있다(원장님이 센터를 옮긴 경우)
insert into public.posts (id, type, center_id, title, body, status, cover_url, images, attachments) overriding system value values
  (909001, 'notice', 'gimpo', '[가짜] mr 옮긴 글', '[가짜] 본문', 'draft',
   'https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-cover.webp',
   '[{"url":"https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp","thumb":"https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.w800.webp","alt":""}]'::jsonb,
   '[{"url":"https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-f.pdf","name":"[가짜].pdf"}]'::jsonb);

-- ===== 1xx 원장님 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f1","role":"authenticated"}', true);
set local role authenticated;
select public._mr_try(101, 'O 붙은 것 · 안 붙은 것 섞음 → 붙은 것만', '{https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp}',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp',
     'https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-none.webp'])::text$q$);
reset role;

-- ===== 3xx 송도 운영실 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f2","role":"authenticated"}', true);
set local role authenticated;
select public._mr_try(300, 'M 김포 임시 글은 표로는 안 보임(전제)', '0', $q$select count(*)::text from public.posts where id = 909001$q$);
select public._mr_try(301, 'M 안 보이는 다른 센터 글에 붙은 원본 → 붙음', '{https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp}',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp'])::text$q$);
select public._mr_try(302, 'M 작은 판 · 대표 이미지 · 첨부도 붙음(돌려주는 순서는 글자 순)',
  '{https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.w800.webp,https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-cover.webp,https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-f.pdf}',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-f.pdf',
     'https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.w800.webp',
     'https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-cover.webp'])::text$q$);
select public._mr_try(303, 'M 쿼리 · %XX 인코딩이 달라도 경로가 같으면 붙음(넘긴 글자 그대로 돌려줌)',
  '{https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr%2Da.webp?t=1}',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr%2Da.webp?t=1'])::text$q$);
select public._mr_try(304, 'M 안 붙음 · 보관함 주소 아님 · 깨진 %XX → 빈 배열', '{}',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-none.webp',
     'https://example.invalid/mr-a.webp', 'https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr%ZZa.webp'])::text$q$);
select public._mr_try(305, 'M null → 빈 배열', '{}', $q$select public.media_referenced(null)::text$q$);
select public._mr_try(309, 'M 빈 배열 → 빈 배열', '{}', $q$select public.media_referenced('{}'::text[])::text$q$);
select public._mr_try(306, 'M 200개는 됨', '{}',
  $q$select public.media_referenced(array(select 'https://x.supabase.co/storage/v1/object/public/media/songdo/n' || g || '.webp' from generate_series(1, 200) g))::text$q$);
select public._mr_try(307, 'M 201개는 거절', 'fail:22023',
  $q$select public.media_referenced(array(select 'https://x.supabase.co/storage/v1/object/public/media/songdo/n' || g || '.webp' from generate_series(1, 201) g))::text$q$);
select public._mr_try(310, 'M 2048자 넘는 주소는 견주지 않음(붙었다고도 안 붙었다고도 안 함 → 화면은 지우지 않음)', '{}',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp?' || repeat('x', 2048)])::text$q$);
select public._mr_try(308, 'M media_path 는 직접 못 부름', 'fail:42501', $q$select public.media_path('https://x.supabase.co/storage/v1/object/public/media/a')$q$);
reset role;

-- ===== 6xx 방문자 · 관리자 아닌 계정 =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._mr_try(601, 'V 방문자 실행 권한 없음', 'fail:42501',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp'])::text$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f3","role":"authenticated"}', true);
set local role authenticated;
select public._mr_try(602, 'N 관리자 아닌 로그인 계정 거절', 'fail:42501',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp'])::text$q$);
reset role;
-- 비활성(is_active false, 묶음 GA) 관리자도 거절(0초 차단). 거래 안에서만 끄고 다시 켠다.
update public.admins set is_active = false where id = '00000000-0000-4000-8000-0000000000f2';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000f2","role":"authenticated"}', true);
set local role authenticated;
select public._mr_try(603, 'N 비활성 송도 운영실 거절', 'fail:42501',
  $q$select public.media_referenced(array['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/mr-a.webp'])::text$q$);
reset role;
update public.admins set is_active = true where id = '00000000-0000-4000-8000-0000000000f2';

-- ===== 8xx 끝 상태(시스템) =====
select set_config('request.jwt.claims', '', true);
select public._mr_check(801, 'Z media_referenced: security definer · search_path 고정',
  (select prosecdef and proconfig = array['search_path=public, pg_temp'] from pg_proc where oid = 'public.media_referenced(text[])'::regprocedure));
select public._mr_check(802, 'Z media_referenced 실행 권한: authenticated 예 · anon 아니오 · PUBLIC 아니오',
  has_function_privilege('authenticated', 'public.media_referenced(text[])', 'execute')
  and not has_function_privilege('anon', 'public.media_referenced(text[])', 'execute')
  and not exists (select 1 from pg_proc p, aclexplode(p.proacl) a where p.oid = 'public.media_referenced(text[])'::regprocedure and a.grantee = 0));
select public._mr_check(803, 'Z 글은 그대로(909001 한 줄, 칸 바뀜 없음)',
  (select count(*) = 1 and bool_and(title = '[가짜] mr 옮긴 글' and status = 'draft') from public.posts where id = 909001));

-- ===== 9xx 되돌림 · 다시 적용 =====
-- ---- 되돌림 MR 본문 시작 ----
drop function if exists public.media_referenced(text[]);
drop function if exists public.media_path(text);
-- ---- 되돌림 MR 본문 끝 ----
select public._mr_check(901, 'R 되돌림 뒤 함수 2개 없음',
  (select count(*) = 0 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('media_path', 'media_referenced')));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._mr_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 200), E'\n' order by seq)
    into x, r
    from public._mr_result where got is distinct from expected;
  raise exception E'MEDIA_REFERENCED_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
