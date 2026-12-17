-- =====================================================================
-- 묶음 MR — 보관함 파일 주소가 어느 글에라도 붙어 있는지(센터와 상관없이) 알려 주는 읽기 전용 함수 media_referenced.
--
-- ** 운영 DB 적용됨 — 2026-12-18 00:25 총괄 읽기 전용 조회로 확인(적용 시각 기록 없음). **
--   시험: supabase/tests/media-referenced-test.sql(이 묶음 본문 + 되돌림 본문 + 시험을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--
-- 왜(PR #201 채점 [B1], 2026-12-17):
--   관리자 화면은 기한(7일)이 지나 버린 기기 보관본에만 있던 새 사진 · 첨부를, 서버의 어느 글에도 붙지 않았을 때만 보관함에서 지운다
--   (src/lib/admin/editor/orphans.ts sweepOrphans). 운영실(manager)은 posts_read 정책상 다른 센터의 공개 전 글을 읽을 수 없어,
--   원장님이 공개 전 글을 다른 센터로 옮긴 경우 그 글에 붙은 파일을 "어디에도 안 붙음"으로 보고 지울 수 있다.
--   이 함수는 넘긴 주소 가운데 붙은 것만 돌려준다 — 글 내용 · 번호 · 센터 · 상태는 돌려주지 않는다(다른 센터 글이 그 파일을 쓴다는 사실 말고는 새지 않는다).
--   함수가 없는 DB(적용 전)에서는 운영실 쪽 정리가 아무것도 지우지 않고 쉰다(원장님 쪽 정리는 글을 직접 읽어 그대로 돈다).
--
-- 만드는 것: 함수 2개
--   * public.media_path(u text) returns text — 공개 주소에서 보관함 경로(…/object/public/media/ 뒤, ? 앞, %XX 디코드)를 뽑는다.
--     화면의 pathFromPublicUrl(src/lib/admin/media.ts)과 같은 규칙. 보관함 주소가 아니거나 디코드가 깨지면 null. 실행 권한: 아무에게도 주지 않음(아래 함수 안에서만).
--   * public.media_referenced(urls text[]) returns text[] — security definer, search_path 고정.
--     - admins 표에 있는 활성(is_active) 로그인 관리자만(아니면 42501). anon · public 실행 권한 없음, authenticated 만.
--       is_active 조건은 2026-12-17 보강(PR #219 채점 권고 #1 — 비활성 관리자 0초 차단). 칸은 묶음 GA(supabase/google-auth.sql)가 만든다 —
--       묶음 GA 를 먼저 적용한다(이 묶음이 GA 보다 먼저 적용돼 있으면 google-auth.sql 의 GA-5 가 이 함수를 같은 본문으로 바꾼다).
--     - 한 번에 200개까지(넘으면 22023). null · 빈 배열이면 빈 배열.
--     - 2048자 넘는 주소 · 깨진 %XX 는 견주지 않는다(돌려주지 않음 — 화면은 지우지 않음. 화면 orphans.ts mediaPath 도 같은 상한). % 가 없으면 바로 경로를 돌려준다.
--     - posts 의 cover_url · images[].url · images[].thumb · attachments[].url 를 모두(상태 · 센터 무관) 보관함 경로로 바꿔,
--       넘긴 주소 가운데 경로가 같은 것만 넘긴 글자 그대로 돌려준다(겹치면 한 번).
-- 바꾸지 않는 것: 표 · 칸 · 정책 · 다른 함수 · 보관함 정책 · 자료.
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/media-referenced.sql
-- 다시 실행해도 안전하다(create or replace · 권한도 같은 모양으로 다시 줌).
-- 적용 뒤 확인(읽기 전용):
--   select p.proname, p.prosecdef, p.proconfig, p.proacl from pg_proc p
--    where p.pronamespace = 'public'::regnamespace and p.proname in ('media_path', 'media_referenced');
--     → media_referenced: prosecdef true · proconfig {search_path=public,pg_temp} · proacl 에 authenticated=X 만(anon · PUBLIC 없음)
--     → media_path: prosecdef false · proacl 에 소유자만
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;

-- =====================================================================
-- 되돌림(필요할 때만 — 함수 2개를 지운다. 표 · 자료는 그대로). 지우면 운영실 쪽 정리는 다시 쉰다(지우지 않음).
--   begin;
--   -- ---- 되돌림 MR 본문 시작 ----
--   drop function if exists public.media_referenced(text[]);
--   drop function if exists public.media_path(text);
--   -- ---- 되돌림 MR 본문 끝 ----
--   commit;
-- =====================================================================
