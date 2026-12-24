-- =====================================================================
-- 묶음 PG — 사진 가림 관문(DB 마지막 잠금)을 공지 · 입시정보까지, 그리고 처음 확인 요청 · 공개 길까지 넓힌다
-- (PR 311 뒤 — 공지 · 입시정보 사진도 화면에서 얼굴 가리기를 거침. 채점 #317 K1 · K2 · K3 고침).
--
-- ** 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음). **
--   전제: 묶음 ER(supabase/edit-requests.sql — 2026-12-18 운영 DB 적용됨)이 있는 DB. 없으면 아무것도 바꾸지 않고 55000 으로 멈춘다.
--
-- 이 관문이 막는 것과 못 막는 것:
--   * 막는 것: 화면을 거치지 않거나 옛 화면 · 버그로 들어온 "가림 기록이 없는 새 사진", 모양이 틀린 가림 기록, 화면이 못 보는 본문 그림 줄.
--   * 못 막는 것: 모양이 맞게 꾸민 가림 기록. 가림 기록은 화면이 스스로 적는 값이고 DB 는 사진 화소를 볼 수 없다 — 이 관문은 실수 · 옛 화면 막기이지
--     악의 막기가 아니다(채점 #317 F3). 바깥 주소의 호스트도 DB 는 모른다(사이트 주소를 DB 가 알지 못함).
--
-- 바꾸는 것(모두 이 파일 한 거래):
--   (1) 수정 요청 관문 post_edit_guard(보내기 post_edit_request_submit · 반영 post_edit_request_apply 안에서만 — 실행 권한 없음):
--       * 사진 검사를 type in ('story', 'notice', 'admission') 로 넓힌다(화면 template-gate.ts maskedPhotos 와 같은 글 갈래).
--       * K1: 가림 기록(template_data.photo_checks)에 모양이 틀린 줄([{}] · [null] · {"url":null} · 글자 · 숫자 모양 틀림)이 하나라도 있으면 거절.
--             화면 record.ts isPhotoCheck 와 같은 모양(url 글자 · faces · boxes · auto 정수 0~10000 · auto ≤ faces · none = (faces + boxes = 0)).
--             비교는 NULL 이 섞이지 않은 목록끼리만 한다(url 없는 사진 줄 · 옛 사진의 빈 url 은 빼거나 거절) — 센터 이야기의 같은 구멍도 함께 닫힌다.
--       * K2: 본문 그림 줄은 방문자 화면(src/lib/post-body.ts parseBody)이 그리는 규칙 그대로 읽는다 — CR · CRLF · LF 모두 줄 나눔,
--             줄 앞뒤 공백(탭 · NBSP · BOM · 유니코드 공백 — JS trim 과 같은 글자)을 떼고 ![설명](주소) 한 줄 전체. photo_guard_body_urls.
--             화면 관문(template-gate.ts bodyImageLines)도 같은 규칙으로 맞췄다. 까닭: 실제로 그려지는 것은 방문자 화면 규칙이므로,
--             검사가 그보다 좁으면(지금 DB 처럼 앞 공백 · CR 줄을 못 봄) 검사를 지난 그림이 공개 글에 그려진다. 더 엄한 쪽 = 그려지는 규칙.
--       * 대표 이미지: 공지 · 입시정보의 사진 칸 밖 대표는 AI 대표 이미지 꼴(…/media/{센터}/posts/{연도}/ai-{uuid}.webp — ai-image.ts uploadCover)
--         이거나 공개 글의 지금 대표 그대로일 때만 받는다(화면 photoGate aiCoverUrl 과 같음). 센터 이야기는 지금 그대로(사진 칸의 가린 사진만).
--       * 이미 공개된 사진(공개 글의 images · 본문 그림 줄 · 대표)은 가림 기록이 없어도 그대로 둔다 — 옛 글의 글자 고치기 · 사진 빼기 · 차례 바꾸기는 막지 않는다.
--   (2) K3: 처음 확인 요청 · 공개 길 — 새 트리거 posts_photo_guard(posts, before insert or update):
--       센터 이야기 · 공지 · 입시정보 글이 확인 대기(pending) · 공개(published)로 바뀌는 순간(새 글로 바로 넣는 것 포함)에 사진 칸 · 대표 · 본문 그림 줄을 본다.
--       센터 관리자의 "내리기 → 임시저장에서 사진 바꾸기 → 확인 요청"도 여기서 걸린다(채점 #317 K3).
--       * 옛 사진: 이 묶음을 처음 적용할 때 posts 의 모든 사진 · 대표 · 본문 그림 주소를 옛 사진 목록(photo_guard_kept)에 한 번 적는다.
--         그 목록의 주소는 가림 기록 없이도 통과 — 운영의 공개 글 · 임시저장 글 · 확인 대기 글을 내렸다 다시 요청하거나 공개해도 막히지 않는다.
--         다시 적용해도 목록은 처음 그대로다(새로 생긴 주소를 옛 사진으로 올리지 않음). 되돌리면 목록도 지운다.
--       * W-HUB 내신 우수자 그림(작성자 없음 · 분류 '내신 우수자' · …/media/{그 글 센터}/exams/{sha256}.{jpg|png|webp})은 화면 whubImage 처럼 기록 없이 통과.
--       * 보지 않는 것: 총괄이 공개 글을 그대로 공개 상태에서 직접 고치기(총괄 권한 — 화면 photoGate 만), 임시저장 · 돌려보내기 · 요청 취소,
--         시스템(SQL 편집기 · 서버 함수 service_role) — posts_guard 와 같은 기준(부른 역할이 anon · authenticated 일 때만).
--   * 개인정보 모양 검사 · 다른 함수 · 표 · 정책 · 다른 트리거는 바꾸지 않는다. 새 함수는 모두 실행 권한을 거둔다(트리거 · 관문 안에서만).
-- 적용 차례(총괄 — [시험]은 저장하지 않고 [적용]만 운영을 바꾼다. mismatches 가 0 이 아니면 멈춘다):
--   1. [확인] supabase/photo-guard-notice-precheck.sql(읽기 전용) — 막힐 글 · 열린 수정 요청 수. 0 이 아니면 그 글 · 요청을 먼저 돌려보내거나 고친다.
--   2. [시험] supabase/tests/photo-guard-notice-test.sql → "PHOTO_GUARD_TEST total=94 mismatches=0"(이 묶음 본문 + 시험 + 되돌림을 한 거래로, 끝은 rollback)
--   3. [적용] supabase/photo-guard-notice.sql(이 파일)
--   4. [확인] select count(*) from pg_trigger where tgname = 'posts_photo_guard';   → 1
--            select count(*) from public.photo_guard_kept;                           → 1 의 "옛 사진 주소 수"와 같다
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/photo-guard-notice.sql
--   다시 실행해도 안전하다(create or replace · 트리거 다시 만듦 · 옛 사진 목록은 처음 것 그대로 · 권한을 같은 모양으로 다시 거둠).
-- 되돌리기: supabase/photo-guard-notice-revert.sql(트리거 · 새 함수 · 옛 사진 목록을 지우고 post_edit_guard 를 묶음 ER 의 모양으로 — 센터 이야기만).
-- 시험: supabase/tests/photo-guard-notice-test.sql(운영 · PGlite 같은 파일) · node --test supabase/tests/photo-guard-notice-pglite.test.mjs
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 PG 본문 시작 ----
do $p$
begin
  if to_regprocedure('public.post_edit_guard(jsonb, jsonb, jsonb, text)') is null then
    raise exception '묶음 ER(supabase/edit-requests.sql)이 없는 DB 라 적용하지 않았습니다.' using errcode = '55000';
  end if;
end
$p$;

-- K2: 본문 그림 줄 주소 — 방문자 화면 parseBody(src/lib/post-body.ts)와 같은 규칙(CR · CRLF · LF 줄 나눔, 줄 앞뒤 JS trim 공백을 뗀 뒤 IMAGE_LINE 한 줄 전체)
create or replace function public.photo_guard_body_urls(p_body text) returns text[]
language sql immutable set search_path = public, pg_temp as $f$
  select coalesce(array_agg(m[1] order by s.n), '{}')
    from regexp_split_to_table(regexp_replace(coalesce(p_body, ''), E'\r\n?', E'\n', 'g'), E'\n') with ordinality as s(l, n),
         lateral regexp_match(
           regexp_replace(s.l, '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g'),
           '^!\[[^]\n]*\]\(([^)\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+)\)$') as m
   where m is not null
$f$;
revoke all on function public.photo_guard_body_urls(text) from public, anon, authenticated, service_role;

-- K1: 가림 기록 목록의 주소. 화면 record.ts isPhotoCheck 와 같은 모양만 받는다 — 틀린 줄이 하나라도 있거나 목록이 아니면 null(관문이 거절).
--   값이 없으면(null) 빈 목록. 돌려주는 목록에는 NULL 이 없다.
create or replace function public.photo_guard_checks(p jsonb) returns text[]
language sql immutable set search_path = public, pg_temp as $f$
  select case
    when p is null or jsonb_typeof(p) = 'null' then '{}'::text[]
    when jsonb_typeof(p) <> 'array' then null
    when exists (
      select 1 from jsonb_array_elements(p) c
       where not coalesce(case
         when jsonb_typeof(c) = 'object' and jsonb_typeof(c -> 'url') = 'string' and c ->> 'url' <> ''
          and jsonb_typeof(c -> 'none') = 'boolean'
          and jsonb_typeof(c -> 'faces') = 'number' and jsonb_typeof(c -> 'boxes') = 'number' and jsonb_typeof(c -> 'auto') = 'number'
          and (c ->> 'faces') ~ '^[0-9]{1,5}$' and (c ->> 'boxes') ~ '^[0-9]{1,5}$' and (c ->> 'auto') ~ '^[0-9]{1,5}$'
         then (c ->> 'faces')::int <= 10000 and (c ->> 'boxes')::int <= 10000 and (c ->> 'auto')::int <= (c ->> 'faces')::int
              and (c ->> 'none')::boolean = ((c ->> 'faces')::int + (c ->> 'boxes')::int = 0)
         else false end, false)) then null
    else coalesce((select array_agg(c ->> 'url') from jsonb_array_elements(p) c), '{}')
  end
$f$;
revoke all on function public.photo_guard_checks(jsonb) from public, anon, authenticated, service_role;

-- AI 대표 이미지 주소 꼴(ai-image.ts uploadCover — media.ts AI_COVER_PREFIX, 화면 template-gate.ts aiCoverUrl 과 같은 경로)
create or replace function public.photo_guard_ai_cover(p text) returns boolean
language sql immutable set search_path = public, pg_temp as $f$
  select coalesce(p ~ '^https?://[^/?#]+/storage/v1/object/public/media/[^/?#]+/posts/[0-9]{4}/ai-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp([?#].*)?$', false)
$f$;
revoke all on function public.photo_guard_ai_cover(text) from public, anon, authenticated, service_role;

-- W-HUB 내신 우수자 그림 경로(whub-ingest storagePath — {그 글 센터}/exams/{sha256 64자}.{jpg|png|webp}, 화면 template-gate.ts whubImage 와 같음)
create or replace function public.photo_guard_whub(p_url text, p_center text) returns boolean
language sql immutable set search_path = public, pg_temp as $f$
  select coalesce(p_center is not null
     and p_url ~ '^https?://[^/?#]+/storage/v1/object/public/media/[^/?#]+/exams/[0-9a-f]{64}\.(jpg|png|webp)$'
     and split_part(substring(p_url from '/storage/v1/object/public/media/(.*)$'), '/', 1) = p_center, false)
$f$;
revoke all on function public.photo_guard_whub(text, text) from public, anon, authenticated, service_role;

-- 옛 사진 목록: 처음 적용할 때만 만들고 한 번 적는다(다시 적용해도 그대로 — 새로 생긴 주소를 옛 사진으로 올리지 않는다)
do $p$
begin
  if to_regclass('public.photo_guard_kept') is null then
    create table public.photo_guard_kept (url text primary key, kept_at timestamptz not null default now());
    insert into public.photo_guard_kept (url)
      select distinct s.u from (
        select i ->> 'url' as u
          from public.posts p, jsonb_array_elements(case when jsonb_typeof(p.images) = 'array' then p.images else '[]'::jsonb end) i
        union all
        select p.cover_url from public.posts p
        union all
        select b from public.posts p, unnest(public.photo_guard_body_urls(p.body)) b
      ) s
       where s.u is not null and s.u <> '';
  end if;
end
$p$;
alter table public.photo_guard_kept enable row level security;
revoke all on table public.photo_guard_kept from public, anon, authenticated, service_role;

-- 화면 검사와 같은 뜻의 마지막 관문(묶음 ER 과 같음): 바뀐 칸의 개인정보 모양 · 센터 이야기 · 공지 · 입시정보 새 사진의 가림 기록.
create or replace function public.post_edit_guard(p_cur jsonb, p_pv jsonb, p_evv jsonb, p_step text) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $g$
declare
  v_tail   text := case when p_step = 'apply' then '반영하지 않았습니다. 돌려보내 고치게 하세요.' else '보내지 않았습니다. 고친 뒤 다시 보내세요.' end;
  v_texts  text[];
  v_allow  text[];
  t        text;
  m        text[];
  v_imgs   jsonb;
  v_td     jsonb;
  v_old    text[];
  v_urls   text[];
  v_chk    text[];
  v_cover  text;
  v_oldbody text[];
  v_outside boolean;
begin
  v_texts := array[p_pv ->> 'title', p_pv ->> 'summary', p_pv ->> 'body', p_evv ->> 'title', p_evv ->> 'location', p_evv ->> 'target', p_evv ->> 'body']
          || coalesce((select array_agg(x) from jsonb_array_elements_text(
               case when jsonb_typeof(p_pv -> 'template_data' -> 'topics') = 'array' then p_pv -> 'template_data' -> 'topics' else '[]'::jsonb end) x), '{}');
  select coalesce(array_agg(distinct g[1] || '-' || g[2] || '-' || g[3]), '{}') into v_allow
    from public.centers c, regexp_matches(coalesce(c.phone, ''), '(?<![0-9])(0[0-9]{1,2})[-.[:space:]]?([0-9]{3,4})[-.[:space:]]?([0-9]{4})(?![0-9])', 'g') g;
  foreach t in array v_texts loop
    continue when t is null or t = '';
    t := regexp_replace(t, '[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]', '', 'g');
    if t ~ '[0-9]{6}-[1-4][0-9]{6}' then
      raise exception '주민번호 모양이 있어 %', v_tail using errcode = '22023';
    end if;
    if t ~ '[[:alnum:]_.+-]+@[[:alnum:]_-]+\.[[:alnum:]_.]+' then
      raise exception '이메일 주소 모양이 있어 %', v_tail using errcode = '22023';
    end if;
    for m in select regexp_matches(t, '(?<![0-9])(0[0-9]{1,2})[-.[:space:]]?([0-9]{3,4})[-.[:space:]]?([0-9]{4})(?![0-9])', 'g') loop
      if not (m[1] || '-' || m[2] || '-' || m[3]) = any(v_allow) then
        raise exception '센터 대표 전화가 아닌 전화번호 모양(%)이 있어 %', m[1] || '-' || m[2] || '-' || m[3], v_tail using errcode = '22023';
      end if;
    end loop;
  end loop;

  -- 사진 가림 기록: 센터 이야기 · 공지(개강반 · 설명회·간담회 · 행사 · 일반 공지 · 소식지) · 입시정보(묶음 PG — 화면 photoGate maskedPhotos 와 같은 글 갈래)
  if p_cur ->> 'type' in ('story', 'notice', 'admission') and p_pv ?| array['images', 'cover_url', 'body', 'template_data'] then
    v_imgs := case when p_pv ? 'images' then p_pv -> 'images' else p_cur -> 'images' end;
    v_td := case when p_pv ? 'template_data' then p_pv -> 'template_data' else p_cur -> 'template_data' end;
    -- K1: 가림 기록 · 사진 칸의 모양이 틀리면 거절(NULL 이 섞이면 비교가 꺼지던 것 — 목록에 NULL 을 넣지 않는다)
    v_chk := public.photo_guard_checks(case when jsonb_typeof(v_td) = 'object' then v_td -> 'photo_checks' else null end);
    if v_chk is null then
      raise exception '사진 가림 기록의 모양이 틀려 %', v_tail using errcode = '22023';
    end if;
    if v_imgs is not null and jsonb_typeof(v_imgs) not in ('array', 'null') then
      raise exception '사진 칸의 모양이 틀려 %', v_tail using errcode = '22023';
    end if;
    select coalesce(array_agg(i ->> 'url'), '{}') into v_old
      from jsonb_array_elements(case when jsonb_typeof(p_cur -> 'images') = 'array' then p_cur -> 'images' else '[]'::jsonb end) i
     where nullif(i ->> 'url', '') is not null;
    select coalesce(array_agg(i ->> 'url'), '{}') into v_urls
      from jsonb_array_elements(case when jsonb_typeof(v_imgs) = 'array' then v_imgs else '[]'::jsonb end) i;
    if exists (select 1 from unnest(v_urls) u where u is null or u = '' or not coalesce(u = any(v_old) or u = any(v_chk), false)) then
      raise exception '얼굴 가리기를 거치지 않은 새 사진이 있어 %', v_tail using errcode = '22023';
    end if;
    v_cover := nullif(p_pv ->> 'cover_url', '');
    -- 공지 · 입시정보는 사진 칸 밖의 대표로 AI 대표 이미지(ai-{uuid}.webp)나 공개 글의 지금 대표 그대로만 받는다 — 사진 칸에 있는 대표는 가림 기록을 본다(화면 photoGate 3과 같음)
    v_outside := coalesce(p_cur ->> 'type' <> 'story' and v_cover is not null and not v_cover = any(v_urls)
                 and (public.photo_guard_ai_cover(v_cover) or v_cover = nullif(p_cur ->> 'cover_url', '')), false);
    if p_pv ? 'cover_url' and v_cover is not null and not v_outside
       and not coalesce(v_cover = any(v_urls) and (v_cover = any(v_old) or v_cover = any(v_chk)), false) then
      raise exception '대표 이미지가 가리기를 거친 사진이 아니어서 %', v_tail using errcode = '22023';
    end if;
    -- K2: 본문 그림 줄은 방문자 화면이 그리는 규칙 그대로(photo_guard_body_urls) — 옛 본문도 같은 규칙으로 뽑아 옛 줄은 그대로 둔다
    if p_pv ? 'body' then
      v_oldbody := public.photo_guard_body_urls(p_cur ->> 'body');
      if exists (select 1 from unnest(public.photo_guard_body_urls(p_pv ->> 'body')) b
                  where not b = any(v_oldbody) and not coalesce(b = any(v_urls) and (b = any(v_old) or b = any(v_chk)), false)) then
        raise exception '본문의 새 그림 줄이 가리기를 거친 사진이 아니어서 %', v_tail using errcode = '22023';
      end if;
    end if;
  end if;
end
$g$;
revoke all on function public.post_edit_guard(jsonb, jsonb, jsonb, text) from public, anon, authenticated, service_role;

-- K3: 처음 확인 요청 · 공개 길의 사진 가림 관문(트리거). 보안 정의자(옛 사진 목록을 읽음)라 current_user 는 함수 주인이므로,
--   부른 쪽 역할은 거래의 role 설정(PostgREST 가 요청마다 set local role 로 정함)으로 본다 — posts_guard 의 "anon · authenticated 만"과 같은 기준.
create or replace function public.posts_photo_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $t$
declare
  v_tail text := '확인 요청 · 공개를 하지 않았습니다. 사진 칸에서 얼굴 가리기를 거친 뒤 다시 하세요.';
  v_urls text[];
  v_chk  text[];
  v_kept text[];
  v_cover text;
  v_whub boolean;
begin
  if coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then
    return new;
  end if;
  if new.type is null or new.type not in ('story', 'notice', 'admission') or new.status is null or new.status not in ('pending', 'published') then
    return new;
  end if;
  -- 상태가 확인 대기 · 공개로 바뀔 때만(새 글로 바로 넣는 것 포함). 공개 글을 공개 상태 그대로 고치기(총괄)는 보지 않는다
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  v_chk := public.photo_guard_checks(case when jsonb_typeof(new.template_data) = 'object' then new.template_data -> 'photo_checks' else null end);
  if v_chk is null then
    raise exception '사진 가림 기록의 모양이 틀려 %', v_tail using errcode = '22023';
  end if;
  if new.images is not null and jsonb_typeof(new.images) not in ('array', 'null') then
    raise exception '사진 칸의 모양이 틀려 %', v_tail using errcode = '22023';
  end if;
  select coalesce(array_agg(i ->> 'url'), '{}') into v_urls
    from jsonb_array_elements(case when jsonb_typeof(new.images) = 'array' then new.images else '[]'::jsonb end) i;
  if exists (select 1 from unnest(v_urls) u where u is null or u = '') then
    raise exception '주소가 없는 사진이 있어 %', v_tail using errcode = '22023';
  end if;
  v_cover := nullif(new.cover_url, '');
  select coalesce(array_agg(k.url), '{}') into v_kept
    from public.photo_guard_kept k
   where k.url = any(array_remove(v_urls || v_cover || public.photo_guard_body_urls(new.body), null));
  v_whub := coalesce(new.author_id is null and new.category = '내신 우수자', false);
  -- 사진 칸: 가림 기록이 있거나, 이 묶음 전부터 있던 사진(옛 사진 목록)이거나, W-HUB 내신 우수자 그림
  if exists (select 1 from unnest(v_urls) u
              where not coalesce(u = any(v_chk) or u = any(v_kept) or (v_whub and public.photo_guard_whub(u, new.center_id)), false)) then
    raise exception '얼굴 가리기를 거치지 않은 사진이 있어 %', v_tail using errcode = '22023';
  end if;
  -- 대표: 사진 칸의 사진(위에서 모두 통과) · 옛 사진 · 공지 · 입시정보의 AI 대표 이미지
  if v_cover is not null
     and not coalesce(v_cover = any(v_urls) or v_cover = any(v_kept) or (new.type <> 'story' and public.photo_guard_ai_cover(v_cover)), false) then
    raise exception '대표 이미지가 가리기를 거친 사진이 아니어서 %', v_tail using errcode = '22023';
  end if;
  -- 본문 그림 줄(방문자 화면 규칙): 사진 칸의 사진이거나 옛 사진
  if exists (select 1 from unnest(public.photo_guard_body_urls(new.body)) b
              where not coalesce(b = any(v_urls) or b = any(v_kept), false)) then
    raise exception '본문 그림 줄이 가리기를 거친 사진이 아니어서 %', v_tail using errcode = '22023';
  end if;
  return new;
end
$t$;
revoke all on function public.posts_photo_guard() from public, anon, authenticated, service_role;
-- 트리거 이름 차례: posts_guard(g) 다음에 돈다(같은 BEFORE 시점은 이름순 — 상태 · 권한 판정 뒤에 사진을 본다)
drop trigger if exists posts_photo_guard on public.posts;
create trigger posts_photo_guard before insert or update on public.posts
  for each row execute function public.posts_photo_guard();
-- ---- 묶음 PG 본문 끝 ----

commit;
notify pgrst, 'reload schema';
