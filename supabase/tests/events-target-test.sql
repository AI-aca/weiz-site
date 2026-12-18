-- =====================================================================
-- 묶음 ET 시험 SQL — supabase/events-target.sql 과 되돌림을 한 거래 안에서 검증하고 rollback 으로 끝낸다.
-- ** 운영 DB 미적용. 실행 뒤 DB 에 남는 것은 없다. **
-- 실행: node --test supabase/tests/events-target-pglite.test.mjs
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- 1) 가짜 관리자 · 센터 준비(시험 거래 안에서만 존재)
do $$
declare
  v_owner uuid := '11111111-0000-4000-8000-000000000001';
  v_mgr   uuid := '11111111-0000-4000-8000-000000000002';
begin
  insert into auth.users (id, email) values (v_owner, 'owner@test.local'), (v_mgr, 'mgr@test.local') on conflict (id) do nothing;
  insert into public.admins (id, role, center_id, name) values (v_owner, 'owner', null, '테스트총괄'), (v_mgr, 'manager', 'songdo', '테스트센터') on conflict (id) do nothing;
end
$$;

-- 2) 검증: 컬럼 · 제약 · 권한 · RLS · 트리거 · 짝 함수 · 예약 접수
do $$
declare
  v_owner   uuid := '11111111-0000-4000-8000-000000000001';
  v_mgr     uuid := '11111111-0000-4000-8000-000000000002';
  v_total   int := 0;
  v_bad     int := 0;
  v_err     text;
  v_post_id bigint;
  v_ev_id   uuid;
  v_grades  text[];
  v_enr     boolean;
  v_cnt     int;
begin
  -- (1) 컬럼 존재 및 기본값 확인
  v_total := v_total + 1;
  select count(*) into v_cnt from information_schema.columns
   where table_schema = 'public' and table_name = 'events' and column_name in ('target_grades', 'enrolled_only');
  if v_cnt <> 2 then v_bad := v_bad + 1; end if;

  -- (2) 제약: 유효한 학년 · 빈 배열 허용
  v_total := v_total + 1;
  begin
    insert into public.events (center_id, kind, title, event_at, target_grades, enrolled_only, status)
    values ('songdo', 'briefing', '유효 일정', '2099-05-15T01:30:00Z', array['초5','초6','중1'], true, 'published')
    returning id into v_ev_id;
  exception when others then
    v_bad := v_bad + 1;
  end;

  -- (3) 제약: 목록 밖 학년 거절(23514)
  v_total := v_total + 1;
  v_err := '';
  begin
    insert into public.events (center_id, kind, title, event_at, target_grades, status)
    values ('songdo', 'briefing', '잘못된 학년', '2099-05-15T01:30:00Z', array['유치부'], 'draft');
  exception when others then
    v_err := sqlstate;
  end;
  if v_err <> '23514' then v_bad := v_bad + 1; end if;

  -- (4) 제약: NULL 원소 거절(23514)
  v_total := v_total + 1;
  v_err := '';
  begin
    insert into public.events (center_id, kind, title, event_at, target_grades, status)
    values ('songdo', 'briefing', '널 원소', '2099-05-15T01:30:00Z', array['초5', null], 'draft');
  exception when others then
    v_err := sqlstate;
  end;
  if v_err <> '23514' then v_bad := v_bad + 1; end if;

  -- (5) 제약: 13개 초과 거절(23514)
  v_total := v_total + 1;
  v_err := '';
  begin
    insert into public.events (center_id, kind, title, event_at, target_grades, status)
    values ('songdo', 'briefing', '초과 배열', '2099-05-15T01:30:00Z',
            array['초1','초2','초3','초4','초5','초6','중1','중2','중3','고1','고2','고3','초1'], 'draft');
  exception when others then
    v_err := sqlstate;
  end;
  if v_err <> '23514' then v_bad := v_bad + 1; end if;

  -- (6) 방문자(anon): target_grades · enrolled_only 읽기 성공, capacity 읽기 거절(42501)
  execute 'set local role anon';
  v_total := v_total + 1;
  begin
    select target_grades, enrolled_only into v_grades, v_enr from public.events where id = v_ev_id;
    if v_grades <> array['초5','초6','중1'] or v_enr is not true then v_bad := v_bad + 1; end if;
  exception when others then
    v_bad := v_bad + 1;
  end;

  v_total := v_total + 1;
  v_err := '';
  begin
    perform capacity from public.events where id = v_ev_id;
  exception when others then
    v_err := sqlstate;
  end;
  if v_err <> '42501' then v_bad := v_bad + 1; end if;

  -- (7) 방문자(anon): 대상 학년(초5~중1)이 아닌 학생(초4)도 예약 접수 허용(막지 않음)
  v_total := v_total + 1;
  begin
    insert into public.inquiries (center_id, kind, event_id, student_name, school, grade, parent_phone, privacy_agreed)
    values ('songdo', 'event', v_ev_id, '김민수', '송도초', '초4', '01012345678', true);
  exception when others then
    v_bad := v_bad + 1;
  end;
  execute 'reset role';

  -- (8) 짝 함수 event_notice_create (총괄 관리자): target_grades · enrolled_only 저장
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_total := v_total + 1;
  begin
    v_post_id := public.event_notice_create(
      jsonb_build_object(
        'center_id', 'songdo', 'kind', 'meeting', 'title', '짝 간담회',
        'event_at', '2099-06-10T01:30:00Z', 'target', '학부모',
        'target_grades', jsonb_build_array('중1', '중2'), 'enrolled_only', true
      ),
      jsonb_build_object('title', '짝 간담회 안내', 'body', '본문'),
      'published'
    );
    select e.target_grades, e.enrolled_only into v_grades, v_enr
      from public.posts p join public.events e on e.id = p.event_id where p.id = v_post_id;
    if v_grades <> array['중1','중2'] or v_enr is not true then v_bad := v_bad + 1; end if;
  exception when others then
    v_bad := v_bad + 1;
  end;

  -- (9) 짝 함수 event_notice_update (총괄 관리자): 키 생략 시 기존 값 유지, 키 전달 시 갱신
  v_total := v_total + 1;
  begin
    perform public.event_notice_update(v_post_id, jsonb_build_object('location', '2층'), '{}'::jsonb, null, null, null);
    select e.target_grades, e.enrolled_only into v_grades, v_enr
      from public.posts p join public.events e on e.id = p.event_id where p.id = v_post_id;
    if v_grades <> array['중1','중2'] or v_enr is not true then v_bad := v_bad + 1; end if;

    perform public.event_notice_update(v_post_id, jsonb_build_object('target_grades', jsonb_build_array('고1'), 'enrolled_only', false), '{}'::jsonb, null, null, null);
    select e.target_grades, e.enrolled_only into v_grades, v_enr
      from public.posts p join public.events e on e.id = p.event_id where p.id = v_post_id;
    if v_grades <> array['고1'] or v_enr is not false then v_bad := v_bad + 1; end if;
  exception when others then
    v_bad := v_bad + 1;
  end;

  -- (10) 센터 관리자: 공개 일정의 target_grades · enrolled_only 수정 시도 → events_guard(same_content) 가 42501 거절
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr::text, 'role', 'authenticated')::text, true);
  v_total := v_total + 1;
  v_err := '';
  begin
    update public.events set enrolled_only = false where id = v_ev_id;
  exception when others then
    v_err := sqlstate;
  end;
  if v_err <> '42501' then v_bad := v_bad + 1; end if;

  v_total := v_total + 1;
  v_err := '';
  begin
    update public.events set target_grades = array['초1'] where id = v_ev_id;
  exception when others then
    v_err := sqlstate;
  end;
  if v_err <> '42501' then v_bad := v_bad + 1; end if;
  execute 'reset role';

  raise exception 'EVENTS_TARGET_TEST total=% mismatches=%', v_total, v_bad using errcode = 'P0001';
end
$$;

rollback;
