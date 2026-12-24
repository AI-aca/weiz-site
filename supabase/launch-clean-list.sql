-- =====================================================================
-- 공개 직전 샘플 정리 1/2 — 목록 보기(읽기 전용)
--
-- ** 운영 DB 에서 실행하지 않았다. 공개 직전에 총괄이 쓴다. 순서는 docs/17 "1-7". **
--
-- 하는 일: 지금 있는 글(임시저장 포함) · 일정과 그에 딸린 것을 표 하나로 보여 준다. select 하나라서 아무것도 바꾸지 않는다.
-- 사용법: Supabase SQL Editor 에 이 파일을 통째로 붙여넣고 Run → 표를 CSV 로 내려받아 둔다.
--   SQL Editor 가 줄 수를 100줄로 자르면 [No limit] 로 바꾸고 다시 실행한다("0 합계"의 수와 줄 수가 맞는지 본다).
--
-- 표의 구분
--   0 합계                지울 것의 수. 지우기 파일(2/2)의 "기대한 수"에 손으로 옮겨 적는다
--   1 글 · 2 일정         글과 일정 전부(샘플인지 아닌지는 DB 가 모른다 — 남길 것이 있으면 사람이 고른다)
--   3 일정에 묶인 예약    이름은 첫 글자만, 연락처는 보이지 않는다. 시험 예약인지 관리자 예약함에서 확인한다.
--                         숨긴 예약도 나온다("딸린 것"에 "숨긴 예약") — 예약함 기본 목록에는 없으니 숨긴 예약까지 켜고 본다
--   4 사진 · 첨부 파일    위 글 · 일정이 쓰는 보관함(media) 파일 경로. SQL 로는 지워지지 않아 따로 지운다(docs/17)
--   5 지우지 않는 기록    글 번호가 적힌 AI 기록 · W-HUB 수신 기록. 지우지 않는다(AI 기록은 DB 가 지우기를 막는다)
--   6 붙여넣을 값         지우기 파일에 붙여넣는 값. 글 · 일정마다 번호와 지문(제목 · 상태 · 고친 시각)이 들어 있다
--
-- 일정 표에는 만든 날 칸이 없다 → 짝 안내 글을 만든 날, 없으면 "기록 없음".
-- 전제: 수정 요청(edit-requests.sql) · 조회수(post-views.sql) · AI 기록(ai-write.sql)이 적용된 DB(운영 적용됨). W-HUB 표는 없어도 된다.
-- =====================================================================
with
post_row as (
  select p.*, coalesce(c.name, '통합') as center_name,
         case p.type when 'notice' then '공지' when 'story' then '센터 이야기' when 'admission' then '입시정보' else p.type end as type_name,
         md5(concat_ws('|', p.id, p.title, p.status, extract(epoch from p.updated_at))) as fp
    from public.posts p left join public.centers c on c.id = p.center_id
),
event_row as (
  select e.*, coalesce(c.name, '통합') as center_name,
         case e.kind when 'briefing' then '설명회' when 'meeting' then '간담회' else '그 밖의 행사' end as kind_name,
         (select p.id from public.posts p where p.event_id = e.id) as post_id,
         (select p.created_at from public.posts p where p.event_id = e.id) as made_at,
         md5(concat_ws('|', e.id, e.title, e.status, extract(epoch from e.updated_at))) as fp
    from public.events e left join public.centers c on c.id = e.center_id
),
booking as (
  select i.*, coalesce(c.name, i.center_id) as center_name, e.title as event_title,
         -- 숨김 칸(inquiries-hide.sql)이 없는 DB 에서도 돌게 줄을 jsonb 로 바꿔 본다
         (to_jsonb(i) ->> 'hidden_at') is not null as was_hidden,
         md5(concat_ws('|', i.id, i.status, i.student_name, extract(epoch from i.created_at))) as fp
    from public.inquiries i
    join public.events e on e.id = i.event_id
    left join public.centers c on c.id = i.center_id
),
-- 글 · 일정 · 수정 요청 · 원본 자료의 모든 칸에서 보관함 주소를 찾는다(대표 이미지 · 작은 판 · 본문 그림 · 틀 자료 · 첨부)
src as (
  select '글 ' || p.id as owner, to_jsonb(p)::text as txt from public.posts p
  union all select '글 ' || r.post_id || ' 수정 요청', to_jsonb(r)::text from public.post_edit_requests r
  union all select '글 ' || s.post_id || ' 원본 자료', to_jsonb(s)::text from public.post_sources s
  union all select '일정 ' || left(e.id::text, 8), to_jsonb(e)::text from public.events e
),
file as (
  select m[1] as path, string_agg(distinct src.owner, ', ' order by src.owner) as owners
    from src, lateral regexp_matches(src.txt, '/storage/v1/object/public/media/([^"''?#\s()<>\\]+)', 'g') as m
   group by m[1]
),
rows_ as (
  select 0 as ord, 1::bigint as n, '0 합계' as "구분", '' as "센터", '글' as "종류", (select count(*)::text from post_row) as "번호",
         '공개 ' || (select count(*) from post_row where status = 'published') || ' · 확인 대기 ' || (select count(*) from post_row where status = 'pending')
           || ' · 임시저장 ' || (select count(*) from post_row where status = 'draft') as "제목", '' as "상태", '' as "만든 날", '' as "딸린 것"
  union all select 0, 2, '0 합계', '', '일정', (select count(*)::text from event_row), '', '', '', ''
  union all select 0, 3, '0 합계', '', '일정에 묶인 예약', (select count(*)::text from booking), '숨긴 예약 ' || (select count(*) from booking where was_hidden) || '건 포함 · 일정에 묶이지 않은 예약 ' || (select count(*) from public.inquiries where event_id is null) || '건은 목록에 없다(지우지 않음)', '', '', ''
  union all select 0, 4, '0 합계', '', '사진 · 첨부 파일', (select count(*)::text from file), '', '', '', ''
  union all
  select 1, row_number() over (order by p.id), '1 글', p.center_name, p.type_name || coalesce(' · ' || p.category, ''), p.id::text, p.title,
         case p.status when 'published' then '공개' when 'pending' then '확인 대기' when 'draft' then '임시저장' else p.status end,
         to_char(p.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
         concat_ws(' · ',
           '일정 ' || left(p.event_id::text, 8),
           '조회 ' || (select v.views from public.post_views v where v.post_id = p.id),
           (select '수정 요청(' || case r.status when 'open' then '요청 중' else '돌려보냄' end || ')' from public.post_edit_requests r where r.post_id = p.id),
           (select '원본 자료' from public.post_sources s where s.post_id = p.id),
           (select '파일 ' || count(distinct m[1]) from regexp_matches(to_jsonb(p)::text, '/storage/v1/object/public/media/([^"''?#\s()<>\\]+)', 'g') as m having count(*) > 0))
    from post_row p
  union all
  select 2, row_number() over (order by e.event_at, e.id), '2 일정', e.center_name, e.kind_name, e.id::text, e.title,
         case e.status when 'published' then '공개' when 'pending' then '확인 대기' when 'draft' then '임시저장' else e.status end,
         coalesce(to_char(e.made_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'), '기록 없음'),
         concat_ws(' · ', '일시 ' || to_char(e.event_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI'), '안내 글 ' || e.post_id,
           (select '예약 ' || count(*) || coalesce('(숨긴 예약 ' || nullif(count(*) filter (where b.was_hidden), 0) || ')', '') from booking b where b.event_id = e.id having count(*) > 0))
    from event_row e
  union all
  select 3, row_number() over (order by b.created_at, b.id), '3 일정에 묶인 예약', b.center_name, '예약', b.id::text,
         left(b.student_name, 1) || '○○ — ' || b.event_title,
         case b.status when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else b.status end,
         to_char(b.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'), '일정 ' || left(b.event_id::text, 8) || case when b.was_hidden then ' · 숨긴 예약' else '' end
    from booking b
  union all
  select 4, row_number() over (order by f.path), '4 사진 · 첨부 파일', split_part(f.path, '/', 1), '파일', '', f.path, '', '', f.owners from file f
  union all
  select 5, 1, '5 지우지 않는 기록', '', 'AI 기록', (select count(*)::text from public.ai_runs a where a.post_id in (select id from public.posts)), '이 글들에서 쓴 AI 기록(그대로 남음)', '', '', ''
  union all
  -- W-HUB 표는 운영 DB 에 아직 없다. 없는 표를 바로 적으면 이 파일이 멈추므로, 있을 때만 세어 본다
  select 5, 2, '5 지우지 않는 기록', '', 'W-HUB 수신 기록',
         (xpath('//n/text()', query_to_xml('select count(post_id) as n from public.whub_ingest_logs', false, false, '')))[1]::text,
         '기록은 남고 글 번호 칸만 빈다', '', '', ''
   where to_regclass('public.whub_ingest_logs') is not null
  union all
  select 6, 1, '6 붙여넣을 값', '', '글 · 일정', '',
         jsonb_build_object(
           '글',   coalesce((select jsonb_object_agg(id::text, fp) from post_row), '{}'::jsonb),
           '일정', coalesce((select jsonb_object_agg(id::text, fp) from event_row), '{}'::jsonb))::text, '', '', '지우기 파일의 v_list 에'
  union all
  select 6, 2, '6 붙여넣을 값', '', '예약', '',
         coalesce((select jsonb_object_agg(id::text, fp) from booking), '{}'::jsonb)::text, '', '', '시험 예약으로 확인한 것만 남겨 v_bookings 에'
)
select "구분", "센터", "종류", "번호", "제목", "상태", "만든 날", "딸린 것" from rows_ order by ord, n;
