-- =====================================================================
-- 공개 직전 샘플 정리 2/2 — 지우기
--
-- ** 운영 DB 에서 실행하지 않았다. 원장님이 목록(1/2)을 확인하신 뒤 총괄이 쓴다. 순서는 docs/17 "1-7". **
-- ** 지우는 줄은 같은 거래 안에서 launch_backup.rows 에 먼저 떠 둔다 → 잘못 지웠으면 launch-clean-restore.sql 로 되돌린다. **
--    launch_backup 은 방문자 · 관리자 화면(Data API)에서 보이지 않는 따로 둔 칸이다. 시험 예약의 이름 · 연락처도 들어가므로 확인이 끝나면 지운다(docs/17 순서표).
--    사진 파일은 여기 들어가지 않는다 — 보관함에서 지우면 되돌릴 수 없으니 맨 마지막에 지운다.
--
-- 지우는 것: 아래 v_list 에 적힌 글 · 일정, v_bookings 에 적힌 예약, 그 글의 조회수 · 수정 요청 · 원본 자료(글과 함께 지워진다).
-- 그대로 두는 것: 나머지 모두. 합격 실적 · 센터 정보 · 관리자 권한 · 활동 기록 · AI 기록 · 적지 않은 예약 · 적지 않은 글.
--   교습비는 DB 가 아니라 코드(src/lib/tuition.ts)에 있어 닿지 않는다. W-HUB 수신 기록은 줄이 남고 글 번호 칸만 빈다.
--   활동 기록에는 남지 않는다(SQL Editor 에서 한 일은 적지 않는 규칙). 지우기 결과 표를 따로 보관한다.
--
-- 사용법
--   1. 목록 파일(launch-clean-list.sql)의 "6 붙여넣을 값" 두 줄을 아래 v_list · v_bookings 에 붙여넣는다.
--      남길 글 · 일정이 있으면 그 번호를 뺀다. 안내 글과 일정은 둘 다 넣거나 둘 다 뺀다.
--      예약은 시험 예약으로 확인한 것만 넣는다. 처음 값은 빈 칸이고, 묶인 예약이 남아 있으면 지우지 않고 멈춘다.
--   2. v_expect_* 에 원장님께 알린 수를 손으로 적는다(붙여넣은 값이 잘렸는지 여기서 드러난다).
--   3. v_mode 는 '연습' 그대로 Run → "연습 끝" 오류 글에 지우기 전 · 후 줄 수가 나온다. 모두 되돌려져 바뀐 것이 없다.
--   4. 수가 맞으면 v_mode 를 정확히 '지우기' 로 바꾸고 Run(빈칸이 붙거나 다른 낱말이면 연습으로 돈다) → 결과 표가 나온다. CSV 로 보관한다.
--
-- 멈추는 때(한 거래라 아무것도 바뀌지 않는다): 적은 수와 다름 · 목록을 뽑은 뒤 글이 고쳐지거나 지워짐 · 묶인 예약이 남음 ·
--   안내 글과 일정 가운데 하나만 적음 · 일정에 묶이지 않은 예약을 적음 · 지우지 않을 줄이 하나라도 바뀜(public 의 모든 표를 앞뒤로 견준다).
-- =====================================================================
begin isolation level repeatable read;
set local lock_timeout = '5s';
drop table if exists pg_temp.launch_clean_result;
create temp table launch_clean_result ("표" text, "지우기 전" bigint, "지운 수" bigint, "지운 뒤" bigint) on commit preserve rows;

do $clean$
declare
  -- ===== 여기만 고친다 =====
  v_mode            constant text  := '연습';        -- 정확히 '지우기' 일 때만 지운다. 그 밖의 값 · 빈 값 · null 은 모두 연습(되돌림)
  v_expect_posts    constant int   := null;          -- 지울 글 수
  v_expect_events   constant int   := null;          -- 지울 일정 수
  v_expect_bookings constant int   := null;          -- 지울 시험 예약 수(없으면 0)
  v_list            constant jsonb := '{"글": {}, "일정": {}}';
  v_bookings        constant jsonb := '{}';
  -- ===== 여기까지 =====
  v_posts  bigint[];
  v_events uuid[];
  v_books  uuid[];
  v_n      bigint;
  v_all    bigint;
  v_hash   numeric;
  v_txt    text;
  v_state  jsonb := '{}';
  v_keep   text;
  v_row    text;
  t        text;
begin
  if v_expect_posts is null or v_expect_events is null or v_expect_bookings is null then
    raise exception '지울 수(v_expect_posts · v_expect_events · v_expect_bookings)를 적지 않아 멈췄습니다.';
  end if;
  if coalesce(jsonb_typeof(v_list -> '글'), '') <> 'object' or coalesce(jsonb_typeof(v_list -> '일정'), '') <> 'object' or jsonb_typeof(v_bookings) <> 'object' then
    raise exception 'v_list · v_bookings 의 모양이 목록 파일이 준 값과 다릅니다.';
  end if;
  select coalesce(array_agg(k::bigint), '{}') into v_posts  from jsonb_object_keys(v_list -> '글') k;
  select coalesce(array_agg(k::uuid), '{}')   into v_events from jsonb_object_keys(v_list -> '일정') k;
  select coalesce(array_agg(k::uuid), '{}')   into v_books  from jsonb_object_keys(v_bookings) k;
  if cardinality(v_posts) <> v_expect_posts or cardinality(v_events) <> v_expect_events or cardinality(v_books) <> v_expect_bookings then
    raise exception '기대한 수와 다릅니다. 글 %(적은 수 %) · 일정 %(%) · 예약 %(%)',
      cardinality(v_posts), v_expect_posts, cardinality(v_events), v_expect_events, cardinality(v_books), v_expect_bookings;
  end if;

  -- 목록을 뽑은 뒤 바뀐 것이 없는가(번호마다 지문을 맞대 본다)
  select string_agg(k, ', ') into v_txt from jsonb_each_text(v_list -> '글') x(k, fp)
   where not exists (select 1 from public.posts p where p.id = x.k::bigint and md5(concat_ws('|', p.id, p.title, p.status, extract(epoch from p.updated_at))) = x.fp);
  if v_txt is not null then raise exception '목록을 뽑은 뒤 바뀌거나 없어진 글이 있습니다: %. 목록부터 다시 뽑으세요.', v_txt; end if;
  select string_agg(k, ', ') into v_txt from jsonb_each_text(v_list -> '일정') x(k, fp)
   where not exists (select 1 from public.events e where e.id = x.k::uuid and md5(concat_ws('|', e.id, e.title, e.status, extract(epoch from e.updated_at))) = x.fp);
  if v_txt is not null then raise exception '목록을 뽑은 뒤 바뀌거나 없어진 일정이 있습니다: %. 목록부터 다시 뽑으세요.', v_txt; end if;
  select string_agg(k, ', ') into v_txt from jsonb_each_text(v_bookings) x(k, fp)
   where not exists (select 1 from public.inquiries i where i.id = x.k::uuid and i.event_id = any(v_events)
                        and md5(concat_ws('|', i.id, i.status, i.student_name, extract(epoch from i.created_at))) = x.fp);
  if v_txt is not null then raise exception '지울 일정에 묶이지 않았거나 목록을 뽑은 뒤 바뀐 예약이 있습니다: %', v_txt; end if;

  -- 안내 글과 일정은 짝이다
  select string_agg(p.id::text, ', ') into v_txt from public.posts p
   where p.event_id is not null and (p.id = any(v_posts)) <> (p.event_id = any(v_events));
  if v_txt is not null then raise exception '안내 글과 일정 가운데 하나만 적혀 있습니다. 글 번호: %', v_txt; end if;
  select count(*) into v_n from public.inquiries i where i.event_id = any(v_events) and i.id <> all(v_books);
  if v_n > 0 then
    raise exception '지울 일정에 묶인 예약 %건이 v_bookings 에 없습니다. 시험 예약인지 확인하세요. 실제 예약이면 그 일정을 목록에서 뺍니다.', v_n;
  end if;

  -- 지우기 전: 모든 표의 줄 수와, 남길 줄의 지문
  for t in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition order by 1 loop
    execute format('select count(*) from public.%I', t) into v_all;
    v_keep := case
      when t = 'posts' then 'x.id <> all($1)'
      when t = 'events' then 'x.id <> all($2)'
      when t = 'inquiries' then 'x.id <> all($3)'
      when t in ('post_views', 'post_edit_requests', 'post_sources') then 'x.post_id <> all($1)'
      else 'true' end;
    v_row := case when t = 'whub_ingest_logs' then '(to_jsonb(x) - ''post_id'')::text' else 'x::text' end;
    execute format('select count(*), coalesce(sum(hashtextextended(%s, 0)::numeric), 0) from public.%I x where %s', v_row, t, v_keep)
      into v_n, v_hash using v_posts, v_events, v_books;
    v_state := v_state || jsonb_build_object(t, jsonb_build_object('all', v_all, 'keep', v_n, 'hash', v_hash::text, 'row', v_row));
  end loop;

  -- 떠 두기(launch-clean-restore.sql 이 읽는다). 연습이면 이것도 함께 되돌려진다
  create schema if not exists launch_backup;
  revoke all on schema launch_backup from public, anon, authenticated, service_role;
  create table if not exists launch_backup.rows (taken_at timestamptz not null, tbl text not null, id text not null, row jsonb not null);
  revoke all on launch_backup.rows from public, anon, authenticated, service_role;
  insert into launch_backup.rows
    select now(), 'events', x.id::text, to_jsonb(x) from public.events x where x.id = any(v_events)
    union all select now(), 'posts', x.id::text, to_jsonb(x) from public.posts x where x.id = any(v_posts)
    union all select now(), 'inquiries', x.id::text, to_jsonb(x) from public.inquiries x where x.id = any(v_books)
    union all select now(), 'post_views', x.post_id::text, to_jsonb(x) from public.post_views x where x.post_id = any(v_posts)
    union all select now(), 'post_edit_requests', x.post_id::text, to_jsonb(x) from public.post_edit_requests x where x.post_id = any(v_posts)
    union all select now(), 'post_sources', x.post_id::text, to_jsonb(x) from public.post_sources x where x.post_id = any(v_posts);
  if to_regclass('public.whub_ingest_logs') is not null then
    execute 'insert into launch_backup.rows select now(), ''whub_ingest_logs'', x.id::text, jsonb_build_object(''id'', x.id, ''post_id'', x.post_id) from public.whub_ingest_logs x where x.post_id = any($1)' using v_posts;
  end if;

  -- 지우기
  delete from public.inquiries where id = any(v_books);
  get diagnostics v_n = row_count;
  if v_n <> v_expect_bookings then raise exception '지운 예약 수가 다릅니다: %(기대 %)', v_n, v_expect_bookings; end if;
  delete from public.posts where id = any(v_posts);
  get diagnostics v_n = row_count;
  if v_n <> v_expect_posts then raise exception '지운 글 수가 다릅니다: %(기대 %)', v_n, v_expect_posts; end if;
  delete from public.events where id = any(v_events);
  get diagnostics v_n = row_count;
  if v_n <> v_expect_events then raise exception '지운 일정 수가 다릅니다: %(기대 %)', v_n, v_expect_events; end if;
  -- 미뤄 둔 짝 확인(event_pair_check)을 여기서 돌린다
  set constraints all immediate;

  -- 지운 뒤: 남은 줄이 "남길 줄"과 똑같은가
  for t in select jsonb_object_keys(v_state) order by 1 loop
    execute format('select count(*), coalesce(sum(hashtextextended(%s, 0)::numeric), 0) from public.%I x', v_state -> t ->> 'row', t) into v_n, v_hash;
    if v_n <> (v_state -> t ->> 'keep')::bigint or v_hash <> (v_state -> t ->> 'hash')::numeric then
      raise exception '지우지 않을 줄이 바뀌어 되돌립니다. 표: %(남길 줄 %, 남은 줄 %)', t, v_state -> t ->> 'keep', v_n;
    end if;
    insert into launch_clean_result values (t, (v_state -> t ->> 'all')::bigint, (v_state -> t ->> 'all')::bigint - v_n, v_n);
  end loop;

  -- is distinct from: null 도 '지우기' 가 아닌 값으로 친다(= · not in 은 null 이면 어느 쪽도 아니어서 그대로 지웠다)
  if v_mode is distinct from '지우기' then
    select string_agg(format('%s %s → %s', "표", "지우기 전", "지운 뒤"), E'\n' order by "지운 수" desc, "표") into v_txt from launch_clean_result;
    raise exception E'연습 끝 — 모두 되돌렸습니다. 바뀐 것은 없습니다(v_mode: %).\n%', coalesce(quote_literal(v_mode), 'null'), v_txt;
  end if;
end
$clean$;

commit;

-- 결과 표(지운 것이 있는 표가 위로)
select * from launch_clean_result order by "지운 수" desc, "표";
