-- =====================================================================
-- 묶음 PG 적용 전 확인(읽기 전용) — supabase/photo-guard-notice.sql 을 운영에 적용하기 전에 총괄이 돌린다.
--
-- ** 읽기 전용: 표 · 함수 · 권한을 만들거나 바꾸지 않는다(select 하나, 읽기 전용 거래). 묶음 PG 함수가 아직 없어도 돌아간다. **
--   전제: 묶음 ER(supabase/edit-requests.sql — post_edit_requests 표)이 있는 DB.
--
-- 무엇을 세나(묶음 PG 본문과 같은 규칙을 이 파일 안에 그대로 옮겨 적음 — 본문 규칙을 바꾸면 여기도 같이 고친다):
--   * 막힐 열린 수정 요청: 센터 이야기 · 공지 · 입시정보 글의 열린(open) 수정 요청 가운데, 적용 뒤 총괄이 [반영]하면
--     새 post_edit_guard 가 거절할 것(가림 기록 모양 틀림 · 사진 칸 모양 틀림 · 주소 없는 사진 · 가림 기록 없는 새 사진 ·
--     대표 규칙 · 본문의 새 그림 줄 — 앞 빈칸 · 탭 · NBSP · CR 로 나눈 줄 포함). 개인정보 모양 검사는 묶음 ER 그대로라 세지 않는다.
--   * 막힐 글: 센터 이야기 · 공지 · 입시정보 글 가운데 확인 요청 · 공개로 바꿀 때 새 트리거(posts_photo_guard)가 거절할 것.
--     옛 사진은 적용 때 옛 사진 목록에 모두 적히므로, 여기서 막히는 것은 모양이 틀린 가림 기록 · 사진 칸 · 주소 없는 사진뿐이다.
--     (공개 글을 공개 그대로 두는 동안은 트리거가 보지 않는다 — 내렸다가 다시 요청 · 공개할 때 걸린다.)
--   * 열린 수정 요청 수 · 돌려보낸 요청 수(참고), 적용 때 옛 사진 목록(photo_guard_kept)에 적힐 주소 수.
-- 결과 읽기: 줄 갈래(kind)가 '합계' 인 줄이 앞에 오고, 그 뒤에 막힐 요청 · 글 하나마다 한 줄(post_id · 까닭).
--   '막힐 열린 수정 요청' · '막힐 글' 합계가 0 이 아니면, 적용 전에 그 요청을 돌려보내거나 글을 고친다(또는 막히는 것을 알고 적용).
--   '옛 사진 주소' 합계는 적용 뒤 select count(*) from public.photo_guard_kept; 와 같아야 한다(적용 사이에 사진이 바뀌지 않았다면).
-- 사용법: SQL Editor 에 붙여넣고 Run, 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/photo-guard-notice-precheck.sql
-- =====================================================================
begin;
set transaction read only;

with
-- 본문 그림 줄(방문자 화면 parseBody 규칙 — 묶음 PG photo_guard_body_urls 와 같음): 글 · 요청 본문 하나마다 주소 목록
req as (
  select r.post_id, r.post_values as pv, to_jsonb(p) as cur, p.type
    from public.post_edit_requests r join public.posts p on p.id = r.post_id
   where r.status = 'open' and p.type in ('story', 'notice', 'admission')
     and r.post_values ?| array['images', 'cover_url', 'body', 'template_data']
),
req1 as (
  select q.*,
         case when q.pv ? 'images' then q.pv -> 'images' else q.cur -> 'images' end as imgs,
         case when q.pv ? 'template_data' then q.pv -> 'template_data' else q.cur -> 'template_data' end as td
    from req q
),
req2 as (
  select q.*, case when jsonb_typeof(q.td) = 'object' then q.td -> 'photo_checks' end as pc from req1 q
),
-- 가림 기록 모양(화면 record.ts isPhotoCheck 와 같음 — 묶음 PG photo_guard_checks): 틀리면 chk 가 null
req3 as (
  select q.*,
    case
      when q.pc is null or jsonb_typeof(q.pc) = 'null' then '{}'::text[]
      when jsonb_typeof(q.pc) <> 'array' then null
      when exists (
        select 1 from jsonb_array_elements(q.pc) c
         where not coalesce(case
           when jsonb_typeof(c) = 'object' and jsonb_typeof(c -> 'url') = 'string' and c ->> 'url' <> ''
            and jsonb_typeof(c -> 'none') = 'boolean'
            and jsonb_typeof(c -> 'faces') = 'number' and jsonb_typeof(c -> 'boxes') = 'number' and jsonb_typeof(c -> 'auto') = 'number'
            and (c ->> 'faces') ~ '^[0-9]{1,5}$' and (c ->> 'boxes') ~ '^[0-9]{1,5}$' and (c ->> 'auto') ~ '^[0-9]{1,5}$'
           then (c ->> 'faces')::int <= 10000 and (c ->> 'boxes')::int <= 10000 and (c ->> 'auto')::int <= (c ->> 'faces')::int
                and (c ->> 'none')::boolean = ((c ->> 'faces')::int + (c ->> 'boxes')::int = 0)
           else false end, false)) then null
      else coalesce((select array_agg(c ->> 'url') from jsonb_array_elements(q.pc) c), '{}')
    end as chk,
    (select coalesce(array_agg(i ->> 'url'), '{}')
       from jsonb_array_elements(case when jsonb_typeof(q.cur -> 'images') = 'array' then q.cur -> 'images' else '[]'::jsonb end) i
      where nullif(i ->> 'url', '') is not null) as old,
    (select coalesce(array_agg(i ->> 'url'), '{}')
       from jsonb_array_elements(case when jsonb_typeof(q.imgs) = 'array' then q.imgs else '[]'::jsonb end) i) as urls,
    nullif(q.pv ->> 'cover_url', '') as cover
    from req2 q
),
-- 본문 그림 줄: 요청 본문(새) · 공개 글 본문(옛)
body_lines as (
  select x.post_id, x.side, m[1] as u
    from (
      select q.post_id, 'new' as side, q.pv ->> 'body' as body from req q where q.pv ? 'body'
      union all
      select q.post_id, 'old', q.cur ->> 'body' from req q where q.pv ? 'body'
    ) x,
    lateral regexp_split_to_table(regexp_replace(coalesce(x.body, ''), E'\r\n?', E'\n', 'g'), E'\n') as s(l),
    lateral regexp_match(
      regexp_replace(s.l, '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g'),
      '^!\[[^]\n]*\]\(([^)\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+)\)$') as m
   where m is not null
),
req_bad as (
  select q.post_id,
    case
      when q.chk is null then '가림 기록 모양 틀림'
      when q.imgs is not null and jsonb_typeof(q.imgs) not in ('array', 'null') then '사진 칸 모양 틀림'
      when exists (select 1 from unnest(q.urls) u where u is null or u = '' or not coalesce(u = any(q.old) or u = any(q.chk), false))
        then '주소 없는 사진 · 가림 기록 없는 새 사진'
      when q.pv ? 'cover_url' and q.cover is not null
       and not coalesce(q.type <> 'story' and not q.cover = any(q.urls)
             and (q.cover ~ '^https?://[^/?#]+/storage/v1/object/public/media/[^/?#]+/posts/[0-9]{4}/ai-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp([?#].*)?$'
                  or q.cover = nullif(q.cur ->> 'cover_url', '')), false)
       and not coalesce(q.cover = any(q.urls) and (q.cover = any(q.old) or q.cover = any(q.chk)), false)
        then '대표 이미지 규칙'
      when exists (select 1 from body_lines n
                    where n.post_id = q.post_id and n.side = 'new'
                      and not exists (select 1 from body_lines o where o.post_id = q.post_id and o.side = 'old' and o.u = n.u)
                      and not coalesce(n.u = any(q.urls) and (n.u = any(q.old) or n.u = any(q.chk)), false))
        then '본문의 새 그림 줄'
    end as why
    from req3 q
),
-- 확인 요청 · 공개로 바꿀 때 트리거가 거절할 글(옛 사진은 모두 목록에 적히므로 모양만 본다)
post_bad as (
  select p.id as post_id,
    case
      when jsonb_typeof(p.template_data) = 'object' and p.template_data ? 'photo_checks'
       and jsonb_typeof(p.template_data -> 'photo_checks') <> 'null'
       and (jsonb_typeof(p.template_data -> 'photo_checks') <> 'array'
            or exists (
              select 1 from jsonb_array_elements(p.template_data -> 'photo_checks') c
               where not coalesce(case
                 when jsonb_typeof(c) = 'object' and jsonb_typeof(c -> 'url') = 'string' and c ->> 'url' <> ''
                  and jsonb_typeof(c -> 'none') = 'boolean'
                  and jsonb_typeof(c -> 'faces') = 'number' and jsonb_typeof(c -> 'boxes') = 'number' and jsonb_typeof(c -> 'auto') = 'number'
                  and (c ->> 'faces') ~ '^[0-9]{1,5}$' and (c ->> 'boxes') ~ '^[0-9]{1,5}$' and (c ->> 'auto') ~ '^[0-9]{1,5}$'
                 then (c ->> 'faces')::int <= 10000 and (c ->> 'boxes')::int <= 10000 and (c ->> 'auto')::int <= (c ->> 'faces')::int
                      and (c ->> 'none')::boolean = ((c ->> 'faces')::int + (c ->> 'boxes')::int = 0)
                 else false end, false)))
        then '가림 기록 모양 틀림(' || p.status || ')'
      when p.images is not null and jsonb_typeof(p.images) not in ('array', 'null') then '사진 칸 모양 틀림(' || p.status || ')'
      when jsonb_typeof(p.images) = 'array'
       and exists (select 1 from jsonb_array_elements(p.images) i where nullif(i ->> 'url', '') is null)
        then '주소 없는 사진(' || p.status || ')'
    end as why
    from public.posts p
   where p.type in ('story', 'notice', 'admission')
),
-- 적용 때 옛 사진 목록에 적힐 주소(묶음 PG 본문의 처음 적기와 같음)
kept as (
  select distinct s.u from (
    select i ->> 'url' as u
      from public.posts p, jsonb_array_elements(case when jsonb_typeof(p.images) = 'array' then p.images else '[]'::jsonb end) i
    union all
    select p.cover_url from public.posts p
    union all
    select m[1]
      from public.posts p,
      lateral regexp_split_to_table(regexp_replace(coalesce(p.body, ''), E'\r\n?', E'\n', 'g'), E'\n') as s(l),
      lateral regexp_match(
        regexp_replace(s.l, '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$', '', 'g'),
        '^!\[[^]\n]*\]\(([^)\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+)\)$') as m
     where m is not null
  ) s
   where s.u is not null and s.u <> ''
)
select kind, post_id, why from (
  select 1 as o, '합계' as kind, null::bigint as post_id, '막힐 열린 수정 요청 ' || (select count(*) from req_bad where why is not null) as why
  union all select 2, '합계', null, '막힐 글 ' || (select count(*) from post_bad where why is not null)
  union all select 3, '합계', null, '열린 수정 요청 ' || (select count(*) from public.post_edit_requests where status = 'open')
                                     || ' (센터 이야기 · 공지 · 입시정보 '
                                     || (select count(*) from public.post_edit_requests r join public.posts p on p.id = r.post_id
                                          where r.status = 'open' and p.type in ('story', 'notice', 'admission')) || ')'
  union all select 4, '합계', null, '돌려보낸 수정 요청 ' || (select count(*) from public.post_edit_requests where status = 'returned')
  union all select 5, '합계', null, '옛 사진 주소 ' || (select count(*) from kept)
                                     || case when to_regclass('public.photo_guard_kept') is not null then ' (이미 적용됨 — 지금 목록 그대로 둠)' else '' end
  union all select 6, '막힐 열린 수정 요청', post_id, why from req_bad where why is not null
  union all select 7, '막힐 글', post_id, why from post_bad where why is not null
) t
order by o, post_id;

rollback;
