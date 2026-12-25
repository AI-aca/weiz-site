-- =====================================================================
-- 운영 DB 에 어느 SQL 묶음이 들어가 있나 — 읽기 전용 점검(select 하나). 아무것도 바꾸지 않는다.
--
-- ** 손으로 고치지 않는다. ** 저장소의 SQL 에서 만든 파일이다: node supabase/tests/applied-check-build.mjs --write
--   (고칠 글은 supabase/tests/applied-check-head.sql, 묶음 목록은 applied-check-build.mjs 의 BUNDLES)
--
-- 사용법: SQL Editor 에 통째로 붙여넣고 Run. 결과는 표 하나다(위에서부터 차례대로 본다). 내려받을 때는 CSV 로.
--   첫 줄     몇 묶음이 저장소 기록과 같은지
--   1 묶음    묶음마다 한 줄. 확인 = 표식 몇 개 중 몇 개가 있나 · 판정 = 모두 있음 / 일부만 / 없음 · 기록과 = 파일 머리말에 적힌 것과 같은가(★ 다름만 보면 된다)
--   2 저장소에 없는 것   운영에는 있는데 저장소의 어느 SQL 에도 없는 정책 · 함수 · 트리거(그 밖의 갈래는 있을 때만)
--   3 자세히   "일부만"인 묶음에서 없거나 다른 것 하나하나(60줄까지) · 저장소에 없는 정책의 조건 글
-- 상태 말: 없음 = 그 이름이 없다 · 옛 판 = 앞 묶음이 만든 모양 그대로다 · 다름 = 이름은 있는데 저장소의 어느 판과도 다르다 · 남음 = 이 묶음이 지웠어야 할 옛 것이 있다
--   뒤 묶음이 다시 바꾼 것은 세지 않는다. 글을 견줄 때 빈칸 · 줄바꿈 · 함수 본문의 주석은 보지 않는다.
-- 보지 않는 것: 표에 든 자료(센터 값 · AI 상한 숫자 등) · 서버 함수(Edge Functions) · 관리 화면 설정 · service_role 권한 · 순번(sequence) 권한 · 사진 목록 표(storage.objects)의 줄 단위 보안이 켜졌는지 · pg_cron 작업 목록
-- 주의: "다름"은 틀렸다는 뜻이 아니다. 조건 글은 DB 판(버전)이 풀어 쓴 것이라 뜻이 같아도 글자가 다를 수 있다 — 3 자세히의 글을 눈으로 견준다.
-- "없음"인 묶음을 넣을 때의 차례(가짜 DB 에서 하나씩 빼고 · 바꿔 넣어 확인):
--   여러 센터 MC 는 구글 로그인 GA, 예약 고치기 IE · 자동 마감 기록 AC 는 정원 SX, 사진 가림 PG 는 수정 요청 ER 이 먼저. MC 와 IE 는 어느 쪽이 먼저여도 된다.
-- 앞 묶음을 다시 돌리면 뒤 묶음이 바꾼 함수가 옛 모양으로 돌아간다. 바로 이어서 뒤 묶음을 다시 넣는다(운영처럼 모두 들어간 가짜 DB 에서 네 쌍을 그대로 해 보아
--   모양과 자료가 처음과 같음을 확인 — 되돌림 파일은 쓰지 않는다. IE 되돌림은 예약의 "직접 넣은 관리자 · 동의 방법" 칸을 지운다):
--     google-auth.sql → multi-center.sql   (그 사이 더 맡은 센터가 안 보인다)
--     seats-export.sql → inquiry-admin-edit.sql   ·   edit-requests.sql → photo-guard-notice.sql   ·   event-notice-update.sql → events-target.sql
--   posts.sql 은 다시 돌리지 않는다(방문자가 글 표의 모든 칸을 읽게 된다 — 이 점검에서는 확인 흐름의 "표 권한 posts"로 나온다).
--     이미 다시 돌렸다면 아래 한 거래를 곧바로 넣는다(review-flow.sql 묶음 C 와 같은 두 문장 — review-flow.sql 은 통째로 다시 돌릴 수 없다). 달라지는 것은 이 권한 하나뿐이고 글 자료는 그대로다.
--     revoke 만 넣으면 칸 권한까지 함께 지워져 방문자 화면에 글이 안 나오므로 두 문장을 반드시 같이 넣는다. 넣은 뒤 이 점검을 다시 돌려 "기록과 모두 같음"을 본다.
--       begin;
--       revoke select on public.posts from anon;
--       grant select (id, type, center_id, category, title, summary, body, cover_url, images, attachments, pinned, status, published_at,
--         updated_at, created_at, template, template_data, event_id, newsletter_month) on public.posts to anon;
--       commit;
-- 시험: node --test supabase/tests/applied-check-pglite.test.mjs
-- =====================================================================
with bundle(no, name, file, record) as (values
  /*BUNDLES*/
),
-- 표식: 묶음 번호 · 갈래 · 이름 · 모양(글의 md5 앞 12자, null = 이 묶음이 지운 것) · 뒤 묶음도 똑같이 만드는 것인가(1 이면 있어도 이 묶음이 들어갔다는 증거로 세지 않는다)
mark(no, kind, name, h, shared) as (values
  /*MARKS*/
),
-- 저장소의 정책 조건 글(자세히에서 견주어 보라고)
policy_text(no, name, want) as (values
  /*POLICIES*/
),
actual as materialized (
  select kind, name, left(md5(val), 12) as h, shown from (
  /*ACTUAL*/
  ) x
),
one as (
  select m.no, m.kind, m.name, bool_or(m.h is null) as gone, bool_or(m.shared = 1) as shared, array_agg(m.h) as hs, max(a.h) as h, max(a.shown) as shown
    from mark m left join actual a on a.kind = m.kind and a.name = m.name
   group by m.no, m.kind, m.name
),
judged as (
  select o.*, case
      when exists (select 1 from mark l where l.kind = o.kind and l.name = o.name and l.no > o.no and l.h is not distinct from o.h) then '뒤 묶음'
      when o.h is null and o.gone then '있음'
      when o.h = any (o.hs) or (o.h is not null and 'any' = any (o.hs)) then '있음'
      when o.gone then '남음'
      when o.h is null then '없음'
      when exists (select 1 from mark l where l.kind = o.kind and l.name = o.name and l.no < o.no and l.h = o.h) then '옛 판'
      else '다름' end as st
    from one o
),
summed as (
  select b.no, b.name, b.file, b.record,
         count(*) filter (where j.st <> '뒤 묶음') as total,
         count(*) filter (where j.st = '있음') as found,
         -- "없음"은 이 묶음이 만드는 것이 하나도 없을 때(지우기만 한 것이 우연히 맞는 것은 세지 않는다)
         count(*) filter (where j.st = '있음' and not j.gone and not j.shared) as made,
         -- 권한이 다른 것만으로는 이 묶음이 일부 들어갔다고 보지 않는다(묶음 전의 권한일 수 있다)
         count(*) filter (where j.st = '다름' and j.kind not in ('표 권한', '칸 권한', '함수 권한')) as differ,
         string_agg(j.kind || ' ' || j.name || '(' || j.st || ')', ', ' order by j.kind collate "C", j.name collate "C") filter (where j.st in ('없음', '옛 판', '다름', '남음') and j.nth <= 6) as bad,
         count(*) filter (where j.st in ('없음', '옛 판', '다름', '남음')) as bad_count
    from bundle b join (select x.*, row_number() over (partition by x.no, x.st in ('있음', '뒤 묶음')
                                                       order by x.st = '없음', x.kind collate "C", x.name collate "C") as nth from judged x) j on j.no = b.no
   group by b.no, b.name, b.file, b.record
),
verdict as (
  select s.*, case when s.bad_count = 0 then '모두 있음' when s.made = 0 and s.differ = 0 then '없음' else '일부만' end as v from summed s
),
compared as (
  select v.*, (v.v = case v.record when 'on' then '모두 있음' else '없음' end) as same from verdict v
),
stray as (
  select a.* from actual a
   where a.kind not in ('표 권한', '함수 권한', '확장')
     and not exists (select 1 from mark m where m.kind = a.kind and m.name = a.name)
     -- 저장소에 없는 표의 칸 · 제약은 표 이름 하나로 갈음한다
     and (a.kind not in ('칸', '칸 권한', '제약') or exists (select 1 from mark m where m.kind = '표' and m.name = split_part(a.name, '.', 1)))
),
detail as (
  select j.no, v.name as bundle, v.file, j.kind || ' ' || j.name as what, j.st,
         concat_ws(E'\n', '지금: ' || left(j.shown, 600), '저장소: ' || p.want) as t,
         row_number() over (order by j.no, j.st = '없음', j.kind collate "C", j.name collate "C") as nth, count(*) over () as n
    from judged j join verdict v on v.no = j.no left join policy_text p on j.kind = '정책' and p.no = j.no and p.name = j.name
   where v.v = '일부만' and j.st in ('없음', '옛 판', '다름', '남음')
),
result(part, ord, a, b, c, d, e, f) as (
  select 0, 0, '전체', '', count(*) filter (where same) || '/' || count(*), case when bool_and(same) then '기록과 모두 같음' else '기록과 다른 묶음 ' || count(*) filter (where not same) end,
         '', coalesce('다른 묶음: ' || string_agg(name, ', ' order by no) filter (where not same) || ' · ', '')
         || '저장소에 없는 정책 ' || (select count(*) from stray where kind = '정책') || ' · 함수 ' || (select count(*) from stray where kind = '함수') || ' · 트리거 ' || (select count(*) from stray where kind = '트리거')
    from compared
  union all
  select 1, no, name, file, found || '/' || total, v,
         case when same then '같음' else '★ 다름' end || case record when 'on' then ' (적용됨)' when 'off' then ' (미적용)' else ' (넣지 않기로 함)' end,
         case when v = '일부만' or (v = '없음' and record = 'on') then bad || case when bad_count > 6 then ' 외 ' || bad_count - 6 else '' end when total = 0 then '뒤 묶음이 모두 다시 만듦' else '' end
    from compared
  union all
  select 2, k.ord, '저장소에 없는 것', k.kind, count(s.name)::text, case when count(s.name) = 0 then '없음' else '있음 — 확인 필요' end, '',
         coalesce(string_agg(s.name, ', ' order by s.name collate "C"), '')
    from (values (1, '정책'), (2, '함수'), (3, '트리거'), (4, '표'), (5, '보기'), (6, '칸'), (7, '제약'), (8, '색인'), (9, '버킷'), (10, '칸 권한')) k(ord, kind) left join stray s on s.kind = k.kind
   group by k.ord, k.kind having k.ord <= 3 or count(s.name) > 0
  union all
  select 3, 0, '자세히', '정책 ' || s.name, '', '저장소에 없음', '', '지금: ' || left(s.shown, 600) from stray s where s.kind = '정책'
  union all
  select 3, d.nth, '자세히 · ' || d.bundle, d.what, '', d.st, d.file, d.t from detail d where d.nth <= 60
  union all
  select 3, 61, '자세히', '', '', '더 있음', '', '줄이 많아 60줄까지만 보임(모두 ' || max(d.n) || ')' from detail d having max(d.n) > 60
)
select case part when 0 then '전체' when 1 then '1 묶음' when 2 then '2 저장소에 없는 것' else '3 자세히' end as "구분",
       case part when 1 then ord::text else '' end as "번호",
       a as "묶음", b as "파일 · 이름", c as "확인", d as "판정", e as "기록과", f as "없는 것 · 다른 것"
  from result order by part, ord, b collate "C";
