-- =====================================================================
-- 묶음 PG — 공개 글 수정 요청의 사진 가림 관문을 공지 · 입시정보까지 넓힌다(PR 311 뒤 — 공지 · 입시정보 사진도 화면에서 얼굴 가리기를 거침).
--
-- ** 운영 DB 에 적용하지 않았다(원장님 승인 뒤 총괄이 적용). **
--   전제: 묶음 ER(supabase/edit-requests.sql — 2026-12-18 운영 DB 적용됨)이 있는 DB. 없으면 아무것도 바꾸지 않고 55000 으로 멈춘다.
--
-- 지금(묶음 ER) 규칙: post_edit_guard(보조 함수, 실행 권한 없음 — 수정 요청 보내기 post_edit_request_submit · 반영 post_edit_request_apply 안에서만)가
--   "센터 이야기"(posts.type = 'story') 글의 수정 요청에서만, 새로 넣은 사진 · 대표 이미지 · 본문 그림 줄에 가림 기록(template_data.photo_checks 의 url)을 요구한다.
--   공지(notice — 개강반 · 설명회·간담회 · 행사 · 일반 공지 · 소식지) · 입시정보(admission)는 사진 검사가 없다.
-- 바꾸는 것: post_edit_guard 한 함수만(create or replace — 같은 이름 · 같은 인자 · 같은 권한).
--   * 사진 검사를 type in ('story', 'notice', 'admission') 로 넓힌다(화면 src/lib/admin/template-gate.ts maskedPhotos 와 같은 글 갈래).
--   * 대표 이미지: 공지 · 입시정보는 사진 칸 밖의 대표(AI 대표 이미지)를 받는다 — 사진 칸에 있는 사진을 대표로 고르면 가림 기록을 본다
--     (화면 photoGate 3 과 같음). 센터 이야기는 지금 그대로(사진 칸의 가린 사진만).
--   * 이미 공개된 사진(공개 글의 images · 본문 그림 줄)은 가림 기록이 없어도 그대로 둔다 — 옛 글의 글자 고치기 · 사진 빼기 · 차례 바꾸기는 막지 않는다.
--   * 개인정보 모양 검사 · 센터 이야기 규칙 · 다른 함수 · 표 · 정책 · 트리거는 바꾸지 않는다.
-- 바꾸지 않는 것(알려진 한계): 처음 공개(확인 요청 → 총괄 공개, posts_guard)와 총괄이 직접 고치기에는 DB 사진 검사가 없다(센터 이야기도 같음 —
--   화면 photoGate 만 막는다). 이 묶음은 묶음 ER 과 같은 길(공개 글 수정 요청 보내기 · 반영)만 넓힌다.
-- 적용 차례(총괄 — [시험]은 저장하지 않고 [적용]만 운영을 바꾼다. mismatches 가 0 이 아니면 멈춘다):
--   1. [확인] 남은 수정 요청 중 공지 · 입시정보 사진을 바꾼 것(적용하면 그 요청은 반영 때 막힐 수 있다 — 돌려보내 다시 보내게 한다):
--        select r.post_id, p.type, p.title from public.post_edit_requests r join public.posts p on p.id = r.post_id
--         where p.type in ('notice', 'admission') and r.post_values ?| array['images', 'cover_url', 'body', 'template_data'];
--   2. [시험] supabase/tests/photo-guard-notice-test.sql → "PHOTO_GUARD_TEST total=33 mismatches=0"(이 묶음 본문 + 시험 + 되돌림을 한 거래로, 끝은 rollback)
--   3. [적용] supabase/photo-guard-notice.sql(이 파일)
--   4. [확인] select prosrc like '%''story'', ''notice'', ''admission''%' from pg_proc where proname = 'post_edit_guard';   → true
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/photo-guard-notice.sql
--   다시 실행해도 안전하다(create or replace · 권한을 같은 모양으로 다시 거둠).
-- 되돌리기: supabase/photo-guard-notice-revert.sql(post_edit_guard 를 묶음 ER 의 모양으로 다시 만든다 — 센터 이야기만).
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

commit;
notify pgrst, 'reload schema';
