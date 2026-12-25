-- =====================================================================
-- 공개 직전 샘플 정리 — 잘못 지웠을 때 되돌리기
--
-- ** 운영 DB 에서 실행하지 않았다. launch-clean-delete.sql 을 '지우기' 로 돌린 뒤에만 쓴다. 순서는 docs/17 "되돌리기". **
--
-- 하는 일: 지우기 파일이 launch_backup.rows 에 떠 둔 글 · 일정 · 예약 · 조회수 · 수정 요청 · 원본 자료를 번호 · 시각까지 그대로 다시 넣는다.
--   W-HUB 수신 기록에서 비워진 글 번호 칸도 다시 채운다. 이미 있는 번호는 건드리지 않는다(두 번 돌려도 된다).
-- 되돌리지 못하는 것: 보관함(Storage)에서 지운 사진 · 첨부 파일. 그래서 파일은 맨 마지막에 지운다.
-- 일부만 되돌리기: v_only 에 표 이름과 번호를 적는다. 안내 글과 일정은 짝이라 둘 다 적는다.
--   예) '{"posts": ["4"], "events": ["00000000-0000-4000-8000-000000000011"]}'  — 비우면('{}') 떠 둔 것 전부
-- 사용법: '연습' 그대로 Run → "연습 끝" 글의 수를 본다 → 정확히 '되돌리기' 로 바꿔 Run → 결과 표 → 사이트를 다시 빌드 · 배포한다.
--   넣는 동안만 그 표들의 트리거를 쉬게 한다(시각 · 상태를 새로 적거나 활동 기록을 남기지 않게). 한 거래라 멈추면 아무것도 바뀌지 않는다.
-- 떠 둔 것 지우기(확인이 다 끝난 뒤, 시험 예약의 이름 · 연락처가 들어 있다): drop schema launch_backup cascade;
-- =====================================================================
begin;
set local lock_timeout = '5s';
drop table if exists pg_temp.launch_restore_result;
create temp table launch_restore_result ("표" text, "떠 둔 줄" bigint, "다시 넣은 줄" bigint, "지금 줄" bigint) on commit preserve rows;

do $restore$
declare
  -- ===== 여기만 고친다 =====
  v_mode constant text  := '연습';        -- 정확히 '되돌리기' 일 때만 넣는다. 그 밖의 값은 모두 연습
  v_only constant jsonb := '{}';
  -- ===== 여기까지 =====
  v_tables constant text[] := array['events', 'posts', 'inquiries', 'post_views', 'post_edit_requests', 'post_sources', 'whub_ingest_logs'];
  t      text;
  v_key  text;
  v_cols text;
  v_n    bigint;
  v_all  bigint;
  v_now  bigint;
  v_txt  text;
begin
  if to_regclass('launch_backup.rows') is null then
    raise exception '떠 둔 것이 없습니다(launch_backup.rows). launch-clean-delete.sql 을 ''지우기'' 로 돌린 DB 에서만 쓸 수 있습니다.';
  end if;
  select string_agg(k, ', ') into v_txt from jsonb_object_keys(v_only) k where k <> all(v_tables);
  if v_txt is not null then raise exception 'v_only 에 모르는 표 이름이 있습니다: %', v_txt; end if;
  -- 쉬고 있던 트리거가 있으면 다시 켤 때 상태가 달라지므로 멈춘다
  select string_agg(tgrelid::regclass || '.' || tgname, ', ') into v_txt from pg_trigger
   where not tgisinternal and tgenabled <> 'O' and tgrelid in (select to_regclass('public.' || x) from unnest(v_tables) x);
  if v_txt is not null then raise exception '이미 꺼져 있는 트리거가 있어 멈췄습니다: %', v_txt; end if;

  foreach t in array v_tables loop
    if to_regclass('public.' || t) is not null then execute format('alter table public.%I disable trigger user', t); end if;
  end loop;

  create temp table launch_pick on commit drop as
    select distinct on (r.tbl, r.id) r.tbl, r.id, r.row from launch_backup.rows r
     where v_only = '{}'::jsonb
        or (v_only -> r.tbl) ? r.id
        -- 글에 딸린 것은 글 번호를 따라간다
        or (r.tbl in ('post_views', 'post_edit_requests', 'post_sources') and (v_only -> 'posts') ? r.id)
        or (r.tbl = 'whub_ingest_logs' and (v_only -> 'posts') ? (r.row ->> 'post_id'))
     order by r.tbl, r.id, r.taken_at desc;

  foreach t in array v_tables loop
    continue when to_regclass('public.' || t) is null;
    select count(*) into v_all from launch_pick where tbl = t;
    if t = 'whub_ingest_logs' then
      execute 'update public.whub_ingest_logs w set post_id = (b.row ->> ''post_id'')::bigint from launch_pick b
                where b.tbl = ''whub_ingest_logs'' and w.id::text = b.id and w.post_id is null and exists (select 1 from public.posts p where p.id = (b.row ->> ''post_id'')::bigint)';
    else
      v_key := case when t in ('post_views', 'post_edit_requests', 'post_sources') then 'post_id' else 'id' end;
      select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols from pg_attribute
       where attrelid = ('public.' || t)::regclass and attnum > 0 and not attisdropped and attgenerated = '';
      execute format('insert into public.%1$I (%2$s) overriding system value
                        select %2$s from (select (jsonb_populate_record(null::public.%1$I, b.row)).* from launch_pick b where b.tbl = %3$L) x
                         where not exists (select 1 from public.%1$I y where y.%4$I = x.%4$I)', t, v_cols, t, v_key);
    end if;
    get diagnostics v_n = row_count;
    execute format('select count(*) from public.%I', t) into v_now;
    insert into launch_restore_result values (t, v_all, v_n, v_now);
  end loop;

  select string_agg(p.id::text, ', ') into v_txt from public.posts p where p.event_id is null and p.template = 'event_notice'
     and exists (select 1 from launch_pick b where b.tbl = 'posts' and b.id = p.id::text and b.row ->> 'event_id' is not null);
  if v_txt is not null then raise exception '일정과 떨어진 안내 글이 있습니다: %', v_txt; end if;
  select string_agg(e.id::text, ', ') into v_txt from public.events e
    join launch_pick b on b.tbl = 'events' and b.id = e.id::text
   where not exists (select 1 from public.posts p where p.event_id = e.id)
     and exists (select 1 from launch_backup.rows r where r.tbl = 'posts' and r.row ->> 'event_id' = e.id::text);
  if v_txt is not null then raise exception '일정만 되돌리고 짝 안내 글을 적지 않았습니다: %', v_txt; end if;

  foreach t in array v_tables loop
    if to_regclass('public.' || t) is not null then execute format('alter table public.%I enable trigger user', t); end if;
  end loop;

  if v_mode is distinct from '되돌리기' then
    select string_agg(format('%s 떠 둔 줄 %s · 다시 넣을 줄 %s', "표", "떠 둔 줄", "다시 넣은 줄"), E'\n') into v_txt from launch_restore_result;
    raise exception E'연습 끝 — 바뀐 것은 없습니다(v_mode: %).\n%', coalesce(quote_literal(v_mode), 'null'), v_txt;
  end if;
end
$restore$;

commit;

select * from launch_restore_result;
