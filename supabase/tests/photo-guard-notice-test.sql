-- =====================================================================
-- 묶음 PG(사진 가림 관문 — 공개 글 수정 요청을 공지 · 입시정보까지 + 처음 확인 요청 · 공개 길 트리거) 시험
--   — supabase/photo-guard-notice.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(함수 · 줄 · 권한 · 활동 로그 · 옛 사진 목록).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 PG 도 이 거래 안에서만 적용한다(두 번 — 다시 실행해도 같은지). 본문은 supabase/photo-guard-notice.sql 의 "묶음 PG 본문",
--     되돌림은 supabase/photo-guard-notice-revert.sql 의 "되돌림 PG 본문"과 글자 그대로 같다(supabase/tests/photo-guard-notice-pglite.test.mjs 가 확인).
--   * 가짜 계정 3개(이메일 @example.invalid, id …00005f0001~5f0003), 가짜 글(번호 95300001~95300099, [가짜] 표시) · 일정,
--     시험 도구(표 public._pg_result · _pg_flag, 함수 public._pg_try · _pg_check)는 거래 안에서만 존재한다.
-- 실행 대상: 묶음 ER(edit-requests.sql)이 적용된 DB. 운영 DB 와 PGlite(schema.sql + events-target.sql + edit-requests.sql 위) 모두 같은 수.
--   묶음 PG 를 이미 적용한 DB 에서 돌려도 같은 수다(시험 글의 옛 사진을 옛 사진 목록에 거래 안에서만 더한다).
-- 실행(승인 뒤에만 — photo-guard-notice.sql 머리말 적용 차례 2):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/photo-guard-notice-test.sql
-- 결과: 오류 문구 "PHOTO_GUARD_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 함수 · 권한 · 옛 사진 목록 · 2xx 센터 관리자 수정 요청(공지 · 설명회 · 소식지 · 개강반 · 옛 글 · 사진 없는 글 · 센터 이야기) ·
--       3xx 총괄 수정 요청 · 반영 · 4xx 채점 #317 K1(가림 기록 모양) · K2(본문 그림 줄) · 대표 · 5xx K3 처음 확인 요청 · 공개 길(트리거) ·
--       9xx 되돌림 · 다시 적용
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._pg_result (seq int, label text, expected text, got text);
grant select, insert on public._pg_result to anon, authenticated, service_role;
-- 이 거래 전에 옛 사진 목록이 없었나(처음 적용하는 DB 인가)
create table public._pg_flag as select to_regclass('public.photo_guard_kept') is null as fresh, 0::bigint as kept_n;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>' 를 남긴다
create function public._pg_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._pg_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._pg_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
create function public._pg_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._pg_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._pg_try(int, text, text, text) to anon, authenticated, service_role;
-- 표 · 함수가 없을 수도 있는 검사(묶음 PG 적용 전 DB)는 글로 받아 실행한다: 참이면 'true', 오류면 'fail:<SQLSTATE>'
create function public._pg_check_sql(p_seq int, p_label text, p_sql text) returns void
language plpgsql as $f$
declare v boolean;
begin
  begin
    execute p_sql into v;
    insert into public._pg_result values (p_seq, p_label, 'true', coalesce(v::text, 'null'));
  exception when others then
    insert into public._pg_result values (p_seq, p_label, 'true', 'fail:' || sqlstate);
  end;
end $f$;
grant execute on function public._pg_check(int, text, boolean) to anon, authenticated, service_role;

-- ===== 시험 계정 · 글 · 일정(거래 안에서만) =====
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000005f0001', 'pg-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000005f0002', 'pg-songdo@example.invalid'),
  ('00000000-0000-4000-8000-0000005f0003', 'pg-cheongna@example.invalid');
insert into public.admins (id, name, role, center_id, is_active) values
  ('00000000-0000-4000-8000-0000005f0001', '[가짜]총괄', 'owner', null, true),
  ('00000000-0000-4000-8000-0000005f0002', '[가짜]송도', 'manager', 'songdo', true),
  ('00000000-0000-4000-8000-0000005f0003', '[가짜]청라', 'manager', 'cheongna', true);
insert into public.events (id, center_id, kind, title, event_at, location, capacity, status) values
  ('00000000-0000-4000-8000-0000005fe001', 'songdo', 'briefing', '[가짜]송도 설명회', '2027-03-02 10:00+09', '[가짜]3층', 20, 'published');
-- 글(묶음 PG 적용 전부터 있던 글 — 운영의 글 꼴): 01 공지(사진 없음) · 02 옛 공지(사진 2, 가림 기록 없음 — 운영의 [샘플] · [시험] 사진 글 꼴) · 03 공지(사진 없음 — 글자만)
--   04 설명회 안내 글(일정 짝) · 05 소식지 · 06 개강반 · 07 통합 입시정보 · 08 · 09 · 25 공지(묶음 PG 전에 쌓인 요청) · 10 센터 이야기 · 11 청라 공지
--   12 · 13 · 14 공지(되돌림 · 다시 적용 시험) · 15 옛 공개 공지(앞 빈칸 그림 줄 — 내리기 → 다시 요청) · 16 옛 임시저장 공지(가림 기록 없는 사진)
--   17 옛 확인 대기 공지(가림 기록 없는 사진) · 18 임시저장 공지(사진 없음) · 19 임시저장 센터 이야기 · 23 공개 공지(총괄 직접 고치기)
--   24 · 26 공지(K1 · K2 · 대표 수정 요청) · 27 옛 공개 공지(사진 칸 밖 옛 대표)
insert into public.posts (id, type, center_id, category, title, body, images, cover_url, status, published_at, template, template_data, event_id, newsletter_month, author_id) overriding system value values
  (95300001, 'notice', 'songdo', null, '[가짜]공지', '[가짜]공지 본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300002, 'notice', 'songdo', null, '[가짜]옛 사진 공지', E'[가짜]옛 본문\n![사진](https://example.invalid/old-a.webp)', '[{"url":"https://example.invalid/old-a.webp","alt":"[가짜]"},{"url":"https://example.invalid/old-b.webp","alt":"[가짜]"}]', 'https://example.invalid/old-a.webp', 'published', now(), 'general_notice', '{"memo":"[가짜]"}', null, null, null),
  (95300003, 'notice', 'songdo', null, '[가짜]글자 공지', '[가짜]글자 본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300004, 'notice', 'songdo', null, '[가짜]설명회', '[가짜]설명회 본문', '[]', null, 'published', now(), 'event_notice', '{"topics":["[가짜]주제"]}', '00000000-0000-4000-8000-0000005fe001', null, null),
  (95300005, 'notice', 'songdo', null, '[가짜]소식지', '[가짜]소식지 본문', '[]', null, 'published', now(), 'newsletter', null, null, '2027-01-01', null),
  (95300006, 'notice', 'songdo', null, '[가짜]개강반', '[가짜]개강반 본문', '[]', null, 'published', now(), 'class_open', null, null, null, null),
  (95300007, 'admission', null, null, '[가짜]통합 입시정보', '[가짜]입시 본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300008, 'notice', 'songdo', null, '[가짜]쌓인 요청(가림 없음)', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300009, 'notice', 'songdo', null, '[가짜]쌓인 요청(가림 있음)', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300010, 'story', 'songdo', '센터 이모저모', '[가짜]이야기', '[가짜]이야기 본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300011, 'notice', 'cheongna', null, '[가짜]청라 공지', '[가짜]청라 본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300012, 'notice', 'songdo', null, '[가짜]되돌림 공지', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300013, 'notice', 'songdo', null, '[가짜]다시 적용 공지', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300014, 'story', 'songdo', '센터 이모저모', '[가짜]되돌림 이야기', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300015, 'notice', 'songdo', null, '[가짜]옛 공개 공지(내리기)', E'[가짜]옛 본문\n  ![사진](https://example.invalid/old-p15.webp)', '[{"url":"https://example.invalid/old-p15.webp","alt":"[가짜]"}]', 'https://example.invalid/old-p15.webp', 'published', now(), null, null, null, null, '00000000-0000-4000-8000-0000005f0002'),
  (95300016, 'notice', 'songdo', null, '[가짜]옛 임시저장 공지', '[가짜]본문', '[{"url":"https://example.invalid/old-d16.webp","alt":"[가짜]"}]', null, 'draft', null, null, null, null, null, '00000000-0000-4000-8000-0000005f0002'),
  (95300017, 'notice', 'songdo', null, '[가짜]옛 확인 대기 공지', '[가짜]본문', '[{"url":"https://example.invalid/old-p17.webp","alt":"[가짜]"}]', null, 'pending', null, null, null, null, null, '00000000-0000-4000-8000-0000005f0002'),
  (95300018, 'notice', 'songdo', null, '[가짜]임시저장 공지', '[가짜]본문', '[]', null, 'draft', null, null, null, null, null, '00000000-0000-4000-8000-0000005f0002'),
  (95300019, 'story', 'songdo', '센터 이모저모', '[가짜]임시저장 이야기', '[가짜]본문', '[]', null, 'draft', null, null, null, null, null, '00000000-0000-4000-8000-0000005f0002'),
  (95300023, 'notice', 'songdo', null, '[가짜]총괄 직접 고치기 공지', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300024, 'notice', 'songdo', null, '[가짜]K1 · K2 공지', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300025, 'notice', 'songdo', null, '[가짜]쌓인 요청(앞 빈칸 그림 줄)', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300026, 'notice', 'songdo', null, '[가짜]AI 대표 공지', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null, null),
  (95300027, 'notice', 'songdo', null, '[가짜]옛 대표 공지', '[가짜]본문', '[]', 'https://example.invalid/old-cover27.webp', 'published', now(), null, null, null, null, null);
-- 묶음 PG 전에 쌓인 수정 요청(운영에 남아 있을 수 있는 꼴): 08 은 가림 기록 없는 새 사진, 09 는 가림 기록 있는 새 사진, 25 는 앞 빈칸으로 숨긴 새 그림 줄(채점 #317 B24)
insert into public.post_edit_requests (post_id, status, post_values, base_updated_at, requested_by) values
  (95300008, 'open', '{"images":[{"url":"https://example.invalid/raw8.webp"}]}', (select updated_at from public.posts where id = 95300008), '00000000-0000-4000-8000-0000005f0002'),
  (95300009, 'open', '{"images":[{"url":"https://example.invalid/new9.webp"}],"template_data":{"photo_checks":[{"url":"https://example.invalid/new9.webp","faces":1,"boxes":0,"auto":1,"none":false}]}}',
   (select updated_at from public.posts where id = 95300009), '00000000-0000-4000-8000-0000005f0002'),
  (95300025, 'open', '{"body":"[가짜]본문\n  ![사진](https://example.invalid/raw25.webp)"}', (select updated_at from public.posts where id = 95300025), '00000000-0000-4000-8000-0000005f0002');

-- ===== 묶음 PG 적용(거래 안에서만 — 두 번: 다시 실행해도 같은지) =====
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
-- 이미 묶음 PG 를 적용한 DB 에서 돌릴 때: 시험 글의 옛 사진(위에서 넣은 글)을 거래 안에서만 옛 사진 목록에 더한다(처음 적용이면 이미 들어 있어 아무것도 안 함)
do $s$
begin
  if to_regclass('public.photo_guard_kept') is not null then
    execute $x$insert into public.photo_guard_kept (url)
      select distinct s.u from (
        select i ->> 'url' as u from public.posts p, jsonb_array_elements(p.images) i where p.id between 95300001 and 95300099
        union all select p.cover_url from public.posts p where p.id between 95300001 and 95300099
        union all select b from public.posts p, unnest(public.photo_guard_body_urls(p.body)) b where p.id between 95300001 and 95300099
      ) s where s.u is not null and s.u <> ''
      on conflict (url) do nothing$x$;
    execute 'update public._pg_flag set kept_n = (select count(*) from public.photo_guard_kept)';
  end if;
end
$s$;
-- 두 번째 적용 전에 생긴 사진(시스템이 넣은 글)은 다시 적용해도 옛 사진 목록에 오르지 않아야 한다
insert into public.posts (id, type, center_id, title, body, images, status, author_id) overriding system value values
  (95300090, 'notice', 'songdo', '[가짜]적용 뒤 글', '[가짜]본문', '[{"url":"https://example.invalid/after-apply.webp"}]', 'draft', '00000000-0000-4000-8000-0000005f0002');
-- ---- 묶음 PG 본문 다시 시작 ----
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
-- ---- 묶음 PG 본문 다시 끝 ----

-- ===== 1xx 함수 · 권한 · 옛 사진 목록 =====
select public._pg_check(101, '관문 함수는 하나 · 보안 정의자 · search_path 고정',
  (select count(*) = 1 and bool_and(prosecdef) and bool_and(proconfig @> array['search_path=public, pg_temp']) from pg_proc where proname = 'post_edit_guard'));
select public._pg_check(102, '관문 함수 실행 권한: 로그인 · 방문자 없음(안에서만)',
  not has_function_privilege('authenticated', 'public.post_edit_guard(jsonb, jsonb, jsonb, text)', 'execute')
  and not has_function_privilege('anon', 'public.post_edit_guard(jsonb, jsonb, jsonb, text)', 'execute'));
select public._pg_check(103, '새 함수 다섯(트리거 · 본문 그림 줄 · 가림 기록 · AI 대표 · W-HUB)은 search_path 고정 · 로그인 · 방문자 실행 권한 없음',
  (select count(*) = 5
          and bool_and(proconfig @> array['search_path=public, pg_temp'])
          and bool_and(not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute'))
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('posts_photo_guard', 'photo_guard_body_urls', 'photo_guard_checks', 'photo_guard_ai_cover', 'photo_guard_whub')));
select public._pg_check(104, '트리거 posts_photo_guard 하나(posts, before insert or update) · 트리거 함수만 보안 정의자',
  (select count(*) = 1 from pg_trigger where tgname = 'posts_photo_guard' and tgrelid = 'public.posts'::regclass and not tgisinternal)
  and (select prosecdef from pg_proc where proname = 'posts_photo_guard')
  and not (select bool_or(prosecdef) from pg_proc where proname in ('photo_guard_body_urls', 'photo_guard_checks', 'photo_guard_ai_cover', 'photo_guard_whub')));
select public._pg_check_sql(105, '옛 사진 목록: 행 보안 켜짐 · 로그인 · 방문자 읽기 · 쓰기 권한 없음', $c$select
  (select relrowsecurity from pg_class where oid = to_regclass('public.photo_guard_kept'))
  and not has_table_privilege('authenticated', 'public.photo_guard_kept', 'select')
  and not has_table_privilege('anon', 'public.photo_guard_kept', 'select')
  and not has_table_privilege('authenticated', 'public.photo_guard_kept', 'insert')$c$);
select public._pg_check_sql(106, '옛 사진 목록: 적용 전 글의 사진 · 대표 · 본문 그림 줄(앞 빈칸 줄 포함) 주소가 들어 있음 · 쌓인 요청의 새 사진은 없음', $c$select
  (select count(*) = 6 from public.photo_guard_kept where url in (
     'https://example.invalid/old-a.webp', 'https://example.invalid/old-b.webp', 'https://example.invalid/old-p15.webp',
     'https://example.invalid/old-d16.webp', 'https://example.invalid/old-p17.webp', 'https://example.invalid/old-cover27.webp'))
  and not exists (select 1 from public.photo_guard_kept where url in ('https://example.invalid/raw8.webp', 'https://example.invalid/raw25.webp'))$c$);
select public._pg_check_sql(107, '다시 적용해도 옛 사진 목록은 처음 그대로(그 사이 생긴 주소를 올리지 않음)', $c$select
  not exists (select 1 from public.photo_guard_kept where url = 'https://example.invalid/after-apply.webp')
  and ((select fresh from public._pg_flag) or (select count(*) from public.photo_guard_kept) = (select kept_n from public._pg_flag))$c$);

-- ===== 2xx 센터 관리자 보내기 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005f0002","role":"authenticated"}', true);
set local role authenticated;
select public._pg_try(201, '공지: 가림 기록 없는 새 사진이면 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300001, '{"images":[{"url":"https://example.invalid/raw1.webp"}]}')$q$);
select public._pg_try(202, '공지: 가림 기록 있는 새 사진 · 본문 그림 줄이면 보냄', 'ok:1',
  $q$select public.post_edit_request_submit(95300001, '{"images":[{"url":"https://example.invalid/new1.webp"}],"body":"[가짜]공지 본문\n![사진](https://example.invalid/new1.webp)","template_data":{"photo_checks":[{"url":"https://example.invalid/new1.webp","faces":0,"boxes":0,"auto":0,"none":true}]}}')$q$);
select public._pg_try(203, '공지: 본문에 가림 기록 없는 그림 줄을 새로 넣으면 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300001, '{"body":"[가짜]공지 본문\n![사진](https://example.invalid/raw-body.webp)"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300001))$q$);
select public._pg_try(204, '공지: 사진 칸의 가림 기록 없는 사진을 대표로 고르면 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300001, '{"images":[{"url":"https://example.invalid/new1.webp"},{"url":"https://example.invalid/raw-c.webp"}],"cover_url":"https://example.invalid/raw-c.webp","template_data":{"photo_checks":[{"url":"https://example.invalid/new1.webp","faces":0,"boxes":0,"auto":0,"none":true}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300001))$q$);
-- 옛 공지(공개된 사진에 가림 기록 없음): 사진을 새로 넣지 않는 고치기는 그대로 된다
select public._pg_try(210, '옛 사진 공지: 제목만 고침', 'ok:1',
  $q$select public.post_edit_request_submit(95300002, '{"title":"[가짜]옛 사진 공지 새 제목"}')$q$);
select public._pg_try(211, '옛 사진 공지: 본문 글자 고침(옛 그림 줄 그대로)', 'ok:1',
  $q$select public.post_edit_request_submit(95300002, '{"body":"[가짜]고친 본문\n![사진](https://example.invalid/old-a.webp)"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300002))$q$);
select public._pg_try(212, '옛 사진 공지: 사진 차례 바꾸기 · 하나 빼기 · 옛 대표 그대로', 'ok:1',
  $q$select public.post_edit_request_submit(95300002, '{"images":[{"url":"https://example.invalid/old-a.webp"}],"cover_url":"https://example.invalid/old-a.webp"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300002))$q$);
select public._pg_try(213, '옛 사진 공지: 틀 자료만 고침', 'ok:1',
  $q$select public.post_edit_request_submit(95300002, '{"template_data":{"memo":"[가짜]새 메모"}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300002))$q$);
select public._pg_try(214, '옛 사진 공지: 가림 기록 없는 새 사진을 더하면 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300002, '{"images":[{"url":"https://example.invalid/old-a.webp"},{"url":"https://example.invalid/raw2.webp"}]}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300002))$q$);
-- 사진 없는 글: 영향 없음
select public._pg_try(220, '사진 없는 공지: 제목 · 본문 고침', 'ok:1',
  $q$select public.post_edit_request_submit(95300003, '{"title":"[가짜]글자 공지 새 제목","body":"[가짜]글자 새 본문"}')$q$);
select public._pg_try(221, '사진 없는 공지: 사진 칸 밖 대표 이미지(AI 대표 이미지 ai-{uuid}.webp)는 받음', 'ok:1',
  $q$select public.post_edit_request_submit(95300003, '{"cover_url":"https://fakeproj.supabase.co/storage/v1/object/public/media/songdo/posts/2026/ai-00000001-aaaa-4bbb-8ccc-000000000001.webp"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300003))$q$);
-- 공지 틀마다
select public._pg_try(230, '설명회 안내 글: 가림 기록 없는 새 사진 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300004, '{"images":[{"url":"https://example.invalid/raw4.webp"}]}')$q$);
select public._pg_try(231, '설명회 안내 글: 가림 기록 있는 새 사진 + 주제 고침이면 보냄', 'ok:1',
  $q$select public.post_edit_request_submit(95300004, '{"images":[{"url":"https://example.invalid/new4.webp"}],"template_data":{"topics":["[가짜]새 주제"],"photo_checks":[{"url":"https://example.invalid/new4.webp","faces":2,"boxes":0,"auto":2,"none":false}]}}')$q$);
select public._pg_try(232, '소식지: 가림 기록 없는 새 사진 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300005, '{"images":[{"url":"https://example.invalid/raw5.webp"}]}')$q$);
select public._pg_try(233, '개강반: 가림 기록 없는 새 사진 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300006, '{"images":[{"url":"https://example.invalid/raw6.webp"}]}')$q$);
select public._pg_try(240, '센터 이야기: 가림 기록 없는 새 사진 거절(묶음 ER 그대로)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300010, '{"images":[{"url":"https://example.invalid/raw10.webp"}]}')$q$);
select public._pg_try(241, '센터 이야기: 사진 칸 밖 대표 이미지는 지금처럼 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300010, '{"cover_url":"https://fakeproj.supabase.co/storage/v1/object/public/media/songdo/posts/2026/ai-00000001-aaaa-4bbb-8ccc-000000000001.webp"}')$q$);
select public._pg_try(242, '다른 센터 글은 지금처럼 권한 없음', 'fail:42501',
  $q$select public.post_edit_request_submit(95300011, '{"title":"[가짜]남의 글"}')$q$);

-- ===== 4xx 채점 #317 K1 · K2 · 대표(센터 관리자 수정 요청) =====
-- K1: url 없는 기록 줄 하나로 NULL 비교가 되어 검사가 꺼지던 꼴(채점 probe-b 표 · B5 · F1 · F2) — 모두 거절
select public._pg_try(401, 'K1 새 사진 + photo_checks [{}]', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw401.webp"}],"template_data":{"photo_checks":[{}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(402, 'K1 새 사진 + photo_checks [null]', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw402.webp"}],"template_data":{"photo_checks":[null]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(403, 'K1 새 사진 + photo_checks [{"url":null}]', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw403.webp"}],"template_data":{"photo_checks":[{"url":null}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(404, 'K1 새 사진 + photo_checks 가 주소 글자 배열(B5)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw404.webp"}],"template_data":{"photo_checks":["https://example.invalid/raw404.webp"]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(405, 'K1 새 사진 3장 + [{}] 하나', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw405a.webp"},{"url":"https://example.invalid/raw405b.webp"},{"url":"https://example.invalid/raw405c.webp"}],"template_data":{"photo_checks":[{}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(406, 'K1 사진 칸의 기록 없는 사진을 대표로 + [{}]', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw406.webp"}],"cover_url":"https://example.invalid/raw406.webp","template_data":{"photo_checks":[{}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(407, 'K1 기록 줄에 url 만(F1)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw407.webp"}],"template_data":{"photo_checks":[{"url":"https://example.invalid/raw407.webp"}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(408, 'K1 기록 숫자 모양 틀림 auto > faces(F2)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw408.webp"}],"template_data":{"photo_checks":[{"url":"https://example.invalid/raw408.webp","faces":0,"boxes":0,"auto":3,"none":true}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(409, 'K1 기록 none 이 숫자와 어긋남(얼굴 1 · none true)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw409.webp"}],"template_data":{"photo_checks":[{"url":"https://example.invalid/raw409.webp","faces":1,"boxes":0,"auto":1,"none":true}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(410, 'K1 맞는 기록 + 모양 틀린 줄 하나(맞는 줄이 있어도 거절)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/new410.webp"}],"template_data":{"photo_checks":[{"url":"https://example.invalid/new410.webp","faces":1,"boxes":0,"auto":1,"none":false},{}]}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(411, 'K1 사진 줄에 url 없음(B8)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"alt":"[가짜]"}]}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(412, 'K1 사진 칸이 목록이 아님(객체)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":{"url":"https://example.invalid/raw412.webp"}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(413, 'K1 photo_checks 가 목록이 아님({})(B4)', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"images":[{"url":"https://example.invalid/raw413.webp"}],"template_data":{"photo_checks":{}}}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(414, 'K1 센터 이야기의 같은 구멍(묶음 ER 때부터) — [{}] 도 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300010, '{"images":[{"url":"https://example.invalid/raw414.webp"}],"template_data":{"photo_checks":[{}]}}')$q$);
-- K2: 앞 빈칸 · 탭 · CR · NBSP · BOM 으로 숨긴 본문 그림 줄(방문자 화면은 그린다) — 모두 거절(B11~B14 · B24)
select public._pg_try(421, 'K2 앞 빈칸 두 칸 그림 줄', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"body":"[가짜]본문\n  ![사진](https://example.invalid/raw421.webp)"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(422, 'K2 앞 탭 그림 줄', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"body":"[가짜]본문\n\t![사진](https://example.invalid/raw422.webp)"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(423, 'K2 CR 하나로 나눈 그림 줄', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"body":"[가짜]본문\r![사진](https://example.invalid/raw423.webp)"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(424, 'K2 앞 NBSP 그림 줄', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"body":"[가짜]본문\n\u00a0![사진](https://example.invalid/raw424.webp)"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(425, 'K2 앞 BOM · 뒤 전각 빈칸 그림 줄', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"body":"[가짜]본문\n\ufeff![사진](https://example.invalid/raw425.webp)\u3000"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(426, 'K2 옛 본문의 앞 빈칸 그림 줄은 옛 줄로 보아 그대로(글자만 고침)', 'ok:1',
  $q$select public.post_edit_request_submit(95300015, '{"body":"[가짜]고친 옛 본문\n  ![사진](https://example.invalid/old-p15.webp)"}')$q$);
-- 대표: 공지 · 입시정보의 사진 칸 밖 대표는 AI 대표 이미지 꼴이거나 공개 글의 지금 대표 그대로만
select public._pg_try(431, '대표: 사진 칸 밖 아무 주소(가리지 않은 사진)는 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300024, '{"cover_url":"https://example.invalid/raw-cover431.webp"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300024))$q$);
select public._pg_try(432, '대표: 사진 칸 밖 AI 대표 이미지(ai-{uuid}.webp)는 받음', 'ok:1',
  $q$select public.post_edit_request_submit(95300026, '{"cover_url":"https://fakeproj.supabase.co/storage/v1/object/public/media/songdo/posts/2026/ai-00000002-aaaa-4bbb-8ccc-000000000002.webp"}')$q$);
select public._pg_try(433, '대표: 옛 글의 사진 칸 밖 대표를 그대로 두고 제목만 고침', 'ok:1',
  $q$select public.post_edit_request_submit(95300027, '{"title":"[가짜]옛 대표 공지 새 제목","cover_url":"https://example.invalid/old-cover27.webp"}')$q$);
reset role;
select public._pg_check(250, '거절한 요청은 남지 않음 · 보낸 요청은 남음',
  not exists (select 1 from public.post_edit_requests where post_id in (95300005, 95300006, 95300010, 95300024))
  and (select count(*) = 7 from public.post_edit_requests where post_id in (95300001, 95300002, 95300003, 95300004, 95300015, 95300026, 95300027)));

-- ===== 3xx 총괄 보내기 · 반영 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005f0001","role":"authenticated"}', true);
set local role authenticated;
select public._pg_try(301, '총괄 · 입시정보: 가림 기록 없는 새 사진 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300007, '{"images":[{"url":"https://example.invalid/raw7.webp"}]}')$q$);
select public._pg_try(302, '총괄 · 입시정보: 가림 기록 있는 새 사진이면 보냄', 'ok:1',
  $q$select public.post_edit_request_submit(95300007, '{"images":[{"url":"https://example.invalid/new7.webp"}],"template_data":{"photo_checks":[{"url":"https://example.invalid/new7.webp","faces":0,"boxes":1,"auto":0,"none":false}]}}')$q$);
select public._pg_try(303, '총괄 · 공지 보내기도 같은 관문', 'fail:22023',
  $q$select public.post_edit_request_submit(95300006, '{"images":[{"url":"https://example.invalid/raw6.webp"}]}')$q$);
select public._pg_try(310, '묶음 PG 전에 쌓인 요청(가림 기록 없는 새 사진)은 반영하지 않음', 'fail:22023',
  $q$select public.post_edit_request_apply(95300008, (select updated_at from public.post_edit_requests where post_id = 95300008), (select updated_at from public.posts where id = 95300008))$q$);
select public._pg_try(311, '쌓인 요청이라도 가림 기록이 있으면 반영', 'ok:1',
  $q$select public.post_edit_request_apply(95300009, (select updated_at from public.post_edit_requests where post_id = 95300009), (select updated_at from public.posts where id = 95300009))$q$);
select public._pg_try(312, '센터 관리자가 보낸 공지 요청(가림 기록 있음) 반영', 'ok:1',
  $q$select public.post_edit_request_apply(95300001, (select updated_at from public.post_edit_requests where post_id = 95300001), (select updated_at from public.posts where id = 95300001))$q$);
select public._pg_try(313, '옛 사진 공지 요청(새 사진 없음) 반영', 'ok:1',
  $q$select public.post_edit_request_apply(95300002, (select updated_at from public.post_edit_requests where post_id = 95300002), (select updated_at from public.posts where id = 95300002))$q$);
select public._pg_try(314, '쌓인 요청의 앞 빈칸 그림 줄(채점 #317 B24)은 반영하지 않음', 'fail:22023',
  $q$select public.post_edit_request_apply(95300025, (select updated_at from public.post_edit_requests where post_id = 95300025), (select updated_at from public.posts where id = 95300025))$q$);
select public._pg_try(315, '옛 대표 그대로 둔 요청 반영(반영 때도 같은 규칙)', 'ok:1',
  $q$select public.post_edit_request_apply(95300027, (select updated_at from public.post_edit_requests where post_id = 95300027), (select updated_at from public.posts where id = 95300027))$q$);
reset role;
select public._pg_check(320, '반영 못 한 글은 그대로 · 요청도 그대로(돌려보낼 수 있음)',
  (select images = '[]'::jsonb from public.posts where id = 95300008)
  and exists (select 1 from public.post_edit_requests where post_id = 95300008 and status = 'open')
  and (select body = '[가짜]본문' from public.posts where id = 95300025)
  and exists (select 1 from public.post_edit_requests where post_id = 95300025 and status = 'open'));
select public._pg_check(321, '반영한 글은 바뀜(사진 · 가림 기록) · 요청 지움',
  (select images -> 0 ->> 'url' = 'https://example.invalid/new9.webp' and template_data -> 'photo_checks' -> 0 ->> 'url' = 'https://example.invalid/new9.webp' from public.posts where id = 95300009)
  and (select images -> 0 ->> 'url' = 'https://example.invalid/new1.webp' from public.posts where id = 95300001)
  and (select template_data = '{"memo":"[가짜]새 메모"}'::jsonb from public.posts where id = 95300002)
  and not exists (select 1 from public.post_edit_requests where post_id in (95300001, 95300002, 95300009, 95300027)));

-- ===== 5xx 채점 #317 K3: 처음 확인 요청 · 공개 길(트리거 posts_photo_guard) =====
-- 센터 관리자
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005f0002","role":"authenticated"}', true);
set local role authenticated;
select public._pg_try(501, 'G1 임시저장 글에 가림 기록 없는 사진을 넣고 확인 요청 → 거절', 'fail:22023',
  $q$update public.posts set images = '[{"url":"https://example.invalid/raw501.webp"}]', status = 'pending' where id = 95300018$q$);
select public._pg_try(502, '임시저장 글: 가림 기록 있는 사진으로 확인 요청 → 됨', 'ok:1',
  $q$update public.posts set images = '[{"url":"https://example.invalid/new502.webp"}]', template_data = '{"photo_checks":[{"url":"https://example.invalid/new502.webp","faces":1,"boxes":0,"auto":1,"none":false}]}', status = 'pending' where id = 95300018$q$);
select public._pg_try(503, 'G5 가림 기록 없는 사진으로 새 글 확인 요청 → 거절', 'fail:22023',
  $q$insert into public.posts (type, center_id, title, body, images, status) values ('notice', 'songdo', '[가짜]새 글', '[가짜]본문', '[{"url":"https://example.invalid/raw503.webp"}]', 'pending')$q$);
select public._pg_try(504, '가림 기록 있는 사진으로 새 글 확인 요청 → 됨', 'ok:1',
  $q$insert into public.posts (type, center_id, title, body, images, template_data, status) values ('notice', 'songdo', '[가짜]새 글', E'[가짜]본문\n![사진](https://example.invalid/new504.webp)', '[{"url":"https://example.invalid/new504.webp"}]', '{"photo_checks":[{"url":"https://example.invalid/new504.webp","faces":0,"boxes":0,"auto":0,"none":true}]}', 'pending')$q$);
select public._pg_try(505, '내리기 우회 ①: 옛 공개 글 내리기(→ 임시저장, 내용 그대로)는 됨', 'ok:1',
  $q$update public.posts set status = 'draft' where id = 95300015$q$);
select public._pg_try(506, '내리기 우회 ②: 임시저장에서 가림 기록 없는 사진 더하기(임시저장은 보지 않음)', 'ok:1',
  $q$update public.posts set images = '[{"url":"https://example.invalid/old-p15.webp"},{"url":"https://example.invalid/raw506.webp"}]' where id = 95300015$q$);
select public._pg_try(507, '내리기 우회 ③: 그대로 확인 요청 → 거절(채점 #317 K3)', 'fail:22023',
  $q$update public.posts set status = 'pending' where id = 95300015$q$);
select public._pg_try(508, '옛 공개 글을 내렸다 옛 사진 · 앞 빈칸 옛 그림 줄 · 옛 대표 그대로 다시 요청 → 됨', 'ok:1',
  $q$update public.posts set images = '[{"url":"https://example.invalid/old-p15.webp"}]', status = 'pending' where id = 95300015$q$);
select public._pg_try(509, '옛 임시저장 글(가림 기록 없는 옛 사진) 확인 요청 → 됨', 'ok:1',
  $q$update public.posts set status = 'pending' where id = 95300016$q$);
select public._pg_try(510, '센터 이야기 임시저장: photo_checks [null] 로 확인 요청 → 거절', 'fail:22023',
  $q$update public.posts set images = '[{"url":"https://example.invalid/raw510.webp"}]', template_data = '{"photo_checks":[null]}', status = 'pending' where id = 95300019$q$);
select public._pg_try(511, 'K2 새 글: 탭으로 숨긴 본문 그림 줄 → 거절', 'fail:22023',
  $q$insert into public.posts (type, center_id, title, body, images, template_data, status) values ('notice', 'songdo', '[가짜]새 글', E'[가짜]본문\n\t![사진](https://example.invalid/raw511.webp)', '[{"url":"https://example.invalid/new511.webp"}]', '{"photo_checks":[{"url":"https://example.invalid/new511.webp","faces":0,"boxes":0,"auto":0,"none":true}]}', 'pending')$q$);
select public._pg_try(512, '새 글: 본문에 옛 사진 그림 줄(이미 공개된 사진) → 됨', 'ok:1',
  $q$insert into public.posts (type, center_id, title, body, images, status) values ('notice', 'songdo', '[가짜]새 글', E'[가짜]본문\n![사진](https://example.invalid/old-a.webp)', '[]', 'pending')$q$);
select public._pg_try(513, '새 공지: 사진 칸 밖 대표가 아무 주소 → 거절', 'fail:22023',
  $q$insert into public.posts (type, center_id, title, body, cover_url, status) values ('notice', 'songdo', '[가짜]새 글', '[가짜]본문', 'https://example.invalid/raw513.webp', 'pending')$q$);
select public._pg_try(514, '새 공지: 사진 칸 밖 AI 대표 이미지 → 됨', 'ok:1',
  $q$insert into public.posts (type, center_id, title, body, cover_url, status) values ('notice', 'songdo', '[가짜]새 글', '[가짜]본문', 'https://fakeproj.supabase.co/storage/v1/object/public/media/songdo/posts/2026/ai-00000003-aaaa-4bbb-8ccc-000000000003.webp', 'pending')$q$);
select public._pg_try(515, '새 센터 이야기: 사진 칸 밖 AI 대표 이미지 → 거절(센터 이야기는 가린 사진만)', 'fail:22023',
  $q$insert into public.posts (type, center_id, category, title, body, cover_url, status) values ('story', 'songdo', '센터 이모저모', '[가짜]새 글', '[가짜]본문', 'https://fakeproj.supabase.co/storage/v1/object/public/media/songdo/posts/2026/ai-00000003-aaaa-4bbb-8ccc-000000000003.webp', 'pending')$q$);
select public._pg_try(516, '설명회 안내 글 만들기(event_notice_create)로 가림 기록 없는 사진 확인 요청 → 거절', 'fail:22023',
  $q$select public.event_notice_create('{"center_id":"songdo","kind":"briefing","title":"[가짜]새 설명회","event_at":"2027-04-01T10:00:00+09:00","capacity":10}', '{"title":"[가짜]새 설명회 글","body":"[가짜]본문","images":[{"url":"https://example.invalid/raw516.webp"}],"template":"event_notice","template_data":{"topics":["[가짜]주제"]}}', 'pending')$q$);
select public._pg_try(517, '확인 대기 글 요청 취소(→ 임시저장)는 보지 않음', 'ok:1',
  $q$update public.posts set status = 'draft' where id = 95300016$q$);
reset role;
-- 시스템(서버 함수 service_role · SQL 편집기)이 넣은 확인 대기 글: W-HUB 내신 우수자 그림 · 다른 센터 경로 · 가림 기록 없는 사진
insert into public.posts (id, type, center_id, category, title, body, images, status, consent_confirmed, author_id) overriding system value values
  (95300020, 'story', 'songdo', '내신 우수자', '[가짜]W-HUB 우수자', '[가짜]본문', '[{"url":"https://fakeproj.supabase.co/storage/v1/object/public/media/songdo/exams/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.jpg"}]', 'pending', true, null),
  (95300021, 'story', 'songdo', '내신 우수자', '[가짜]W-HUB 남의 센터 경로', '[가짜]본문', '[{"url":"https://fakeproj.supabase.co/storage/v1/object/public/media/cheongna/exams/0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef.jpg"}]', 'pending', true, null),
  (95300022, 'notice', 'songdo', null, '[가짜]가림 없는 확인 대기', '[가짜]본문', '[{"url":"https://example.invalid/raw522.webp"}]', 'pending', false, '00000000-0000-4000-8000-0000005f0002');
-- 총괄
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005f0001","role":"authenticated"}', true);
set local role authenticated;
select public._pg_try(521, 'G2 가림 기록 없는 사진이 든 확인 대기 글을 공개 → 거절', 'fail:22023',
  $q$update public.posts set status = 'published' where id = 95300022$q$);
select public._pg_try(522, '옛 확인 대기 글(가림 기록 없는 옛 사진) 공개 → 됨', 'ok:1',
  $q$update public.posts set status = 'published' where id = 95300017$q$);
select public._pg_try(523, '가림 기록 있는 확인 대기 글 공개 → 됨', 'ok:1',
  $q$update public.posts set status = 'published' where id = 95300018$q$);
select public._pg_try(524, 'W-HUB 내신 우수자 그림(그 글 센터 exams 경로) 공개 → 됨', 'ok:1',
  $q$update public.posts set status = 'published' where id = 95300020$q$);
select public._pg_try(525, 'W-HUB 꼴이라도 다른 센터 경로면 공개 → 거절', 'fail:22023',
  $q$update public.posts set status = 'published' where id = 95300021$q$);
select public._pg_try(526, 'G4 총괄이 공개 글을 공개 상태로 직접 고치기는 보지 않음(총괄 권한 — 화면 관문만)', 'ok:1',
  $q$update public.posts set images = '[{"url":"https://example.invalid/raw526.webp"}]' where id = 95300023$q$);
select public._pg_try(527, '총괄이 가림 기록 없는 사진으로 새 글을 바로 공개 → 거절', 'fail:22023',
  $q$insert into public.posts (type, center_id, title, body, images, status) values ('notice', 'songdo', '[가짜]바로 공개', '[가짜]본문', '[{"url":"https://example.invalid/raw527.webp"}]', 'published')$q$);
select public._pg_try(528, '총괄이 photo_checks [{}] 로 새 입시정보를 바로 공개 → 거절', 'fail:22023',
  $q$insert into public.posts (type, center_id, title, body, images, template_data, status) values ('admission', null, '[가짜]바로 공개', '[가짜]본문', '[{"url":"https://example.invalid/raw528.webp"}]', '{"photo_checks":[{}]}', 'published')$q$);
select public._pg_try(529, '총괄 돌려보내기(확인 대기 → 임시저장)는 보지 않음', 'ok:1',
  $q$update public.posts set status = 'draft', return_reason = '[가짜]사진을 가려 주세요' where id = 95300022$q$);
reset role;
select public._pg_try(541, '시스템(SQL 편집기 · 서버 함수)은 보지 않음(posts_guard 와 같은 기준)', 'ok:1',
  $q$update public.posts set status = 'published' where id = 95300021$q$);
select public._pg_check(550, '거절한 확인 요청 · 공개는 글을 바꾸지 않음',
  (select status = 'pending' from public.posts where id = 95300015)
  and (select status = 'draft' and images = '[]'::jsonb from public.posts where id = 95300019)
  and (select status = 'draft' from public.posts where id = 95300022)
  and not exists (select 1 from public.posts where title = '[가짜]바로 공개')
  and not exists (select 1 from public.posts where images @> '[{"url":"https://example.invalid/raw503.webp"}]'));

-- ===== 9xx 되돌림 · 다시 적용 =====
-- 되돌리면 센터 이야기만(묶음 ER 그대로) · 트리거 없음: 공지의 가림 기록 없는 새 사진이 다시 들어간다
-- ---- 되돌림 PG 본문 시작 ----
do $p$
begin
  if to_regprocedure('public.post_edit_guard(jsonb, jsonb, jsonb, text)') is null then
    raise exception '묶음 ER(supabase/edit-requests.sql)이 없는 DB 라 되돌릴 것이 없습니다.' using errcode = '55000';
  end if;
end
$p$;
drop trigger if exists posts_photo_guard on public.posts;
drop function if exists public.posts_photo_guard();
drop function if exists public.photo_guard_body_urls(text);
drop function if exists public.photo_guard_checks(jsonb);
drop function if exists public.photo_guard_ai_cover(text);
drop function if exists public.photo_guard_whub(text, text);
drop table if exists public.photo_guard_kept;
-- 묶음 ER 의 post_edit_guard 그대로(supabase/edit-requests.sql 과 글자 그대로 같다 — photo-guard-notice-pglite.test.mjs 가 확인)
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

  if p_cur ->> 'type' = 'story' and p_pv ?| array['images', 'cover_url', 'body', 'template_data'] then
    v_imgs := case when p_pv ? 'images' then p_pv -> 'images' else p_cur -> 'images' end;
    v_td := case when p_pv ? 'template_data' then p_pv -> 'template_data' else p_cur -> 'template_data' end;
    select coalesce(array_agg(i ->> 'url'), '{}') into v_old
      from jsonb_array_elements(case when jsonb_typeof(p_cur -> 'images') = 'array' then p_cur -> 'images' else '[]'::jsonb end) i;
    select coalesce(array_agg(i ->> 'url'), '{}') into v_urls
      from jsonb_array_elements(case when jsonb_typeof(v_imgs) = 'array' then v_imgs else '[]'::jsonb end) i;
    select coalesce(array_agg(c ->> 'url'), '{}') into v_chk
      from jsonb_array_elements(case when jsonb_typeof(v_td -> 'photo_checks') = 'array' then v_td -> 'photo_checks' else '[]'::jsonb end) c;
    if exists (select 1 from unnest(v_urls) u where u is null or not (u = any(v_old) or u = any(v_chk))) then
      raise exception '얼굴 가리기를 거치지 않은 새 사진이 있어 %', v_tail using errcode = '22023';
    end if;
    v_cover := nullif(p_pv ->> 'cover_url', '');
    if p_pv ? 'cover_url' and v_cover is not null and not (v_cover = any(v_urls) and (v_cover = any(v_old) or v_cover = any(v_chk))) then
      raise exception '대표 이미지가 가리기를 거친 사진이 아니어서 %', v_tail using errcode = '22023';
    end if;
    if p_pv ? 'body' then
      select coalesce(array_agg(g[1]), '{}') into v_oldbody
        from regexp_matches(coalesce(p_cur ->> 'body', ''), '^!\[[^]\n]*\]\(([^)[:space:]]+)\)[[:space:]]*$', 'gn') g;
      if exists (select 1 from regexp_matches(coalesce(p_pv ->> 'body', ''), '^!\[[^]\n]*\]\(([^)[:space:]]+)\)[[:space:]]*$', 'gn') g
                  where not g[1] = any(v_oldbody) and not (g[1] = any(v_urls) and (g[1] = any(v_old) or g[1] = any(v_chk)))) then
        raise exception '본문의 새 그림 줄이 가리기를 거친 사진이 아니어서 %', v_tail using errcode = '22023';
      end if;
    end if;
  end if;
end
$g$;
revoke all on function public.post_edit_guard(jsonb, jsonb, jsonb, text) from public, anon, authenticated, service_role;
-- ---- 되돌림 PG 본문 끝 ----
select public._pg_check(900, '되돌린 뒤: 트리거 · 새 함수 · 옛 사진 목록이 없음',
  not exists (select 1 from pg_trigger where tgname = 'posts_photo_guard')
  and not exists (select 1 from pg_proc where proname in ('posts_photo_guard', 'photo_guard_body_urls', 'photo_guard_checks', 'photo_guard_ai_cover', 'photo_guard_whub'))
  and to_regclass('public.photo_guard_kept') is null);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005f0002","role":"authenticated"}', true);
set local role authenticated;
select public._pg_try(901, '되돌린 뒤: 공지 가림 기록 없는 새 사진도 보냄(묶음 ER 모양)', 'ok:1',
  $q$select public.post_edit_request_submit(95300012, '{"images":[{"url":"https://example.invalid/raw12.webp"}]}')$q$);
select public._pg_try(902, '되돌린 뒤: 센터 이야기는 그대로 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300014, '{"images":[{"url":"https://example.invalid/raw14.webp"}]}')$q$);
select public._pg_try(904, '되돌린 뒤: 가림 기록 없는 사진으로 새 글 확인 요청도 됨(트리거 없음)', 'ok:1',
  $q$insert into public.posts (type, center_id, title, body, images, status) values ('notice', 'songdo', '[가짜]되돌림 새 글', '[가짜]본문', '[{"url":"https://example.invalid/raw904.webp"}]', 'pending')$q$);
reset role;
-- ---- 묶음 PG 본문 마지막 시작 ----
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
-- ---- 묶음 PG 본문 마지막 끝 ----
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005f0002","role":"authenticated"}', true);
set local role authenticated;
select public._pg_try(903, '다시 적용한 뒤: 공지 가림 기록 없는 새 사진 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300013, '{"images":[{"url":"https://example.invalid/raw13.webp"}]}')$q$);
select public._pg_try(905, '다시 적용한 뒤: 가림 기록 없는 새 사진으로 새 글 확인 요청 거절', 'fail:22023',
  $q$insert into public.posts (type, center_id, title, body, images, status) values ('notice', 'songdo', '[가짜]다시 적용 새 글', '[가짜]본문', '[{"url":"https://example.invalid/raw905.webp"}]', 'pending')$q$);
reset role;

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._pg_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._pg_result where got is distinct from expected;
  raise exception '%', format('PHOTO_GUARD_TEST total=%s mismatches=%s%s', n, x, case when x > 0 then E'\n' || r else '' end);
end $$;
rollback;
