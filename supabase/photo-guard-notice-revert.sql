-- =====================================================================
-- 묶음 PG 되돌림 — supabase/photo-guard-notice.sql 을 되돌린다.
--
-- ** 운영 DB 에서 실행하지 않았다(묶음 PG 를 적용한 뒤 되돌릴 때만 쓴다). **
--   되돌리면:
--     * 처음 확인 요청 · 공개 길의 사진 관문(트리거 posts_photo_guard)과 새 함수(photo_guard_body_urls · photo_guard_checks · photo_guard_ai_cover ·
--       photo_guard_whub · posts_photo_guard)를 지운다.
--     * 옛 사진 목록(표 photo_guard_kept)을 지운다 — 다시 적용하면 그때의 posts 로 새로 적는다(그 사이 들어온 사진도 옛 사진이 된다).
--     * post_edit_guard 가 묶음 ER(supabase/edit-requests.sql)의 모양으로 돌아간다 — 사진 가림 기록 검사는 센터 이야기 글만.
--   글 · 수정 요청 · 사진 · 활동 로그는 그대로다. 묶음 ER 이 없는 DB 면 아무것도 바꾸지 않고 55000 으로 멈춘다.
--   사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
notify pgrst, 'reload schema';
