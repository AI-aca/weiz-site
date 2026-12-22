-- =====================================================================
-- 묶음 PG(공개 글 수정 요청의 사진 가림 관문을 공지 · 입시정보까지) 시험 — supabase/photo-guard-notice.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(함수 · 줄 · 권한 · 활동 로그).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 PG 도 이 거래 안에서만 적용한다(두 번 — 다시 실행해도 같은지). 본문은 supabase/photo-guard-notice.sql 의 "묶음 PG 본문",
--     되돌림은 supabase/photo-guard-notice-revert.sql 의 "되돌림 PG 본문"과 글자 그대로 같다(supabase/tests/photo-guard-notice-pglite.test.mjs 가 확인).
--   * 가짜 계정 3개(이메일 @example.invalid, id …00005f0001~5f0003), 가짜 글 14개(번호 95300001~95300014, [가짜] 표시) · 일정 1개,
--     시험 도구(표 public._pg_result, 함수 public._pg_try · _pg_check)는 거래 안에서만 존재한다.
-- 실행 대상: 묶음 ER(edit-requests.sql)이 적용된 DB. 운영 DB 와 PGlite(schema.sql + events-target.sql + edit-requests.sql 위) 모두 같은 수.
-- 실행(승인 뒤에만 — photo-guard-notice.sql 머리말 적용 차례 2):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/photo-guard-notice-test.sql
-- 결과: 오류 문구 "PHOTO_GUARD_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 함수 · 권한 · 2xx 센터 관리자 보내기(공지 · 설명회 · 소식지 · 개강반 · 옛 글 · 사진 없는 글 · 센터 이야기) ·
--       3xx 총괄 보내기 · 반영(입시정보 · 묶음 PG 전에 쌓인 요청) · 9xx 되돌림 · 다시 적용
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._pg_result (seq int, label text, expected text, got text);
grant select, insert on public._pg_result to anon, authenticated, service_role;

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
-- 글(모두 공개): 01 공지(사진 없음) · 02 옛 공지(사진 1, 가림 기록 없음 — 운영의 [샘플] · [시험] 사진 글 꼴) · 03 공지(사진 없음 — 글자만)
--   04 설명회 안내 글(일정 짝) · 05 소식지 · 06 개강반 · 07 통합 입시정보 · 08 · 09 공지(묶음 PG 전에 쌓인 요청) · 10 센터 이야기 · 11 청라 공지
--   12 · 13 · 14 공지(되돌림 · 다시 적용 시험)
insert into public.posts (id, type, center_id, category, title, body, images, cover_url, status, published_at, template, template_data, event_id, newsletter_month) overriding system value values
  (95300001, 'notice', 'songdo', null, '[가짜]공지', '[가짜]공지 본문', '[]', null, 'published', now(), null, null, null, null),
  (95300002, 'notice', 'songdo', null, '[가짜]옛 사진 공지', E'[가짜]옛 본문\n![사진](https://example.invalid/old-a.webp)', '[{"url":"https://example.invalid/old-a.webp","alt":"[가짜]"},{"url":"https://example.invalid/old-b.webp","alt":"[가짜]"}]', 'https://example.invalid/old-a.webp', 'published', now(), 'general_notice', '{"memo":"[가짜]"}', null, null),
  (95300003, 'notice', 'songdo', null, '[가짜]글자 공지', '[가짜]글자 본문', '[]', null, 'published', now(), null, null, null, null),
  (95300004, 'notice', 'songdo', null, '[가짜]설명회', '[가짜]설명회 본문', '[]', null, 'published', now(), 'event_notice', '{"topics":["[가짜]주제"]}', '00000000-0000-4000-8000-0000005fe001', null),
  (95300005, 'notice', 'songdo', null, '[가짜]소식지', '[가짜]소식지 본문', '[]', null, 'published', now(), 'newsletter', null, null, '2027-01-01'),
  (95300006, 'notice', 'songdo', null, '[가짜]개강반', '[가짜]개강반 본문', '[]', null, 'published', now(), 'class_open', null, null, null),
  (95300007, 'admission', null, null, '[가짜]통합 입시정보', '[가짜]입시 본문', '[]', null, 'published', now(), null, null, null, null),
  (95300008, 'notice', 'songdo', null, '[가짜]쌓인 요청(가림 없음)', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null),
  (95300009, 'notice', 'songdo', null, '[가짜]쌓인 요청(가림 있음)', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null),
  (95300010, 'story', 'songdo', '센터 이모저모', '[가짜]이야기', '[가짜]이야기 본문', '[]', null, 'published', now(), null, null, null, null),
  (95300011, 'notice', 'cheongna', null, '[가짜]청라 공지', '[가짜]청라 본문', '[]', null, 'published', now(), null, null, null, null),
  (95300012, 'notice', 'songdo', null, '[가짜]되돌림 공지', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null),
  (95300013, 'notice', 'songdo', null, '[가짜]다시 적용 공지', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null),
  (95300014, 'story', 'songdo', '센터 이모저모', '[가짜]되돌림 이야기', '[가짜]본문', '[]', null, 'published', now(), null, null, null, null);
-- 묶음 PG 전에 쌓인 수정 요청(운영에 남아 있을 수 있는 꼴): 08 은 가림 기록 없는 새 사진, 09 는 가림 기록 있는 새 사진
insert into public.post_edit_requests (post_id, status, post_values, base_updated_at, requested_by) values
  (95300008, 'open', '{"images":[{"url":"https://example.invalid/raw8.webp"}]}', (select updated_at from public.posts where id = 95300008), '00000000-0000-4000-8000-0000005f0002'),
  (95300009, 'open', '{"images":[{"url":"https://example.invalid/new9.webp"}],"template_data":{"photo_checks":[{"url":"https://example.invalid/new9.webp","faces":1,"boxes":0,"auto":1,"none":false}]}}',
   (select updated_at from public.posts where id = 95300009), '00000000-0000-4000-8000-0000005f0002');

-- ===== 묶음 PG 적용(거래 안에서만 — 두 번: 다시 실행해도 같은지) =====
-- ---- 묶음 PG 본문 시작 ----
do $p$
begin
  if to_regprocedure('public.post_edit_guard(jsonb, jsonb, jsonb, text)') is null then
    raise exception '묶음 ER(supabase/edit-requests.sql)이 없는 DB 라 적용하지 않았습니다.' using errcode = '55000';
  end if;
end
$p$;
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
    -- 공지 · 입시정보는 사진 칸 밖의 대표 이미지(AI 대표 이미지)를 받는다 — 사진 칸에 있는 대표만 가림 기록을 본다(화면 photoGate 3과 같음)
    v_outside := p_cur ->> 'type' <> 'story' and v_cover is not null and not v_cover = any(v_urls);
    if p_pv ? 'cover_url' and v_cover is not null and not v_outside and not (v_cover = any(v_urls) and (v_cover = any(v_old) or v_cover = any(v_chk))) then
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
-- ---- 묶음 PG 본문 끝 ----
-- ---- 묶음 PG 본문 다시 시작 ----
do $p$
begin
  if to_regprocedure('public.post_edit_guard(jsonb, jsonb, jsonb, text)') is null then
    raise exception '묶음 ER(supabase/edit-requests.sql)이 없는 DB 라 적용하지 않았습니다.' using errcode = '55000';
  end if;
end
$p$;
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
    -- 공지 · 입시정보는 사진 칸 밖의 대표 이미지(AI 대표 이미지)를 받는다 — 사진 칸에 있는 대표만 가림 기록을 본다(화면 photoGate 3과 같음)
    v_outside := p_cur ->> 'type' <> 'story' and v_cover is not null and not v_cover = any(v_urls);
    if p_pv ? 'cover_url' and v_cover is not null and not v_outside and not (v_cover = any(v_urls) and (v_cover = any(v_old) or v_cover = any(v_chk))) then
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
-- ---- 묶음 PG 본문 다시 끝 ----

-- ===== 1xx 함수 · 권한 =====
select public._pg_check(101, '관문 함수는 하나 · 보안 정의자 · search_path 고정',
  (select count(*) = 1 and bool_and(prosecdef) and bool_and(proconfig @> array['search_path=public, pg_temp']) from pg_proc where proname = 'post_edit_guard'));
select public._pg_check(102, '관문 함수 실행 권한: 로그인 · 방문자 없음(안에서만)',
  not has_function_privilege('authenticated', 'public.post_edit_guard(jsonb, jsonb, jsonb, text)', 'execute')
  and not has_function_privilege('anon', 'public.post_edit_guard(jsonb, jsonb, jsonb, text)', 'execute'));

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
select public._pg_try(221, '사진 없는 공지: 사진 칸 밖 대표 이미지(AI 대표 이미지)는 받음', 'ok:1',
  $q$select public.post_edit_request_submit(95300003, '{"cover_url":"https://example.invalid/ai-cover.webp"}', null, null, (select updated_at from public.post_edit_requests where post_id = 95300003))$q$);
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
  $q$select public.post_edit_request_submit(95300010, '{"cover_url":"https://example.invalid/ai-cover.webp"}')$q$);
select public._pg_try(242, '다른 센터 글은 지금처럼 권한 없음', 'fail:42501',
  $q$select public.post_edit_request_submit(95300011, '{"title":"[가짜]남의 글"}')$q$);
reset role;
select public._pg_check(250, '거절한 요청은 남지 않음 · 보낸 요청은 남음',
  not exists (select 1 from public.post_edit_requests where post_id in (95300005, 95300006, 95300010))
  and (select count(*) = 4 from public.post_edit_requests where post_id in (95300001, 95300002, 95300003, 95300004)));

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
reset role;
select public._pg_check(320, '반영 못 한 글은 그대로 · 요청도 그대로(돌려보낼 수 있음)',
  (select images = '[]'::jsonb from public.posts where id = 95300008)
  and exists (select 1 from public.post_edit_requests where post_id = 95300008 and status = 'open'));
select public._pg_check(321, '반영한 글은 바뀜(사진 · 가림 기록) · 요청 지움',
  (select images -> 0 ->> 'url' = 'https://example.invalid/new9.webp' and template_data -> 'photo_checks' -> 0 ->> 'url' = 'https://example.invalid/new9.webp' from public.posts where id = 95300009)
  and (select images -> 0 ->> 'url' = 'https://example.invalid/new1.webp' from public.posts where id = 95300001)
  and (select template_data = '{"memo":"[가짜]새 메모"}'::jsonb from public.posts where id = 95300002)
  and not exists (select 1 from public.post_edit_requests where post_id in (95300001, 95300002, 95300009)));

-- ===== 9xx 되돌림 · 다시 적용 =====
-- 되돌리면 센터 이야기만(묶음 ER 그대로): 공지의 가림 기록 없는 새 사진이 다시 들어간다
-- ---- 되돌림 PG 본문 시작 ----
do $p$
begin
  if to_regprocedure('public.post_edit_guard(jsonb, jsonb, jsonb, text)') is null then
    raise exception '묶음 ER(supabase/edit-requests.sql)이 없는 DB 라 되돌릴 것이 없습니다.' using errcode = '55000';
  end if;
end
$p$;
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
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005f0002","role":"authenticated"}', true);
set local role authenticated;
select public._pg_try(901, '되돌린 뒤: 공지 가림 기록 없는 새 사진도 보냄(묶음 ER 모양)', 'ok:1',
  $q$select public.post_edit_request_submit(95300012, '{"images":[{"url":"https://example.invalid/raw12.webp"}]}')$q$);
select public._pg_try(902, '되돌린 뒤: 센터 이야기는 그대로 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300014, '{"images":[{"url":"https://example.invalid/raw14.webp"}]}')$q$);
reset role;
-- ---- 묶음 PG 본문 마지막 시작 ----
do $p$
begin
  if to_regprocedure('public.post_edit_guard(jsonb, jsonb, jsonb, text)') is null then
    raise exception '묶음 ER(supabase/edit-requests.sql)이 없는 DB 라 적용하지 않았습니다.' using errcode = '55000';
  end if;
end
$p$;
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
    -- 공지 · 입시정보는 사진 칸 밖의 대표 이미지(AI 대표 이미지)를 받는다 — 사진 칸에 있는 대표만 가림 기록을 본다(화면 photoGate 3과 같음)
    v_outside := p_cur ->> 'type' <> 'story' and v_cover is not null and not v_cover = any(v_urls);
    if p_pv ? 'cover_url' and v_cover is not null and not v_outside and not (v_cover = any(v_urls) and (v_cover = any(v_old) or v_cover = any(v_chk))) then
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
-- ---- 묶음 PG 본문 마지막 끝 ----
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005f0002","role":"authenticated"}', true);
set local role authenticated;
select public._pg_try(903, '다시 적용한 뒤: 공지 가림 기록 없는 새 사진 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95300013, '{"images":[{"url":"https://example.invalid/raw13.webp"}]}')$q$);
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
