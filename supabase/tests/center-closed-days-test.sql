-- =====================================================================
-- 묶음 CD 시험 SQL — supabase/center-closed-days.sql 을 한 거래 안에서 검증하고 rollback 으로 끝낸다.
-- ** 운영 DB 미적용. 실행 뒤 DB 에 남는 것은 없다. **
-- 실행: node --test supabase/tests/center-closed-days-pglite.test.mjs
-- 날짜: 2099-01-05 = 월요일, 2099-01-06 = 화요일, 2099-01-04 = 일요일, 2099-01-10 = 토요일
-- =====================================================================
begin;
set local lock_timeout = '5s';

do $$
declare
  v_total int := 0;
  v_bad   int := 0;
  v_err   text;
  v_msg   text;
  v_id    uuid;
  v_days  smallint[];
  v_cnt   int;
begin
  -- (1) 칸이 있다
  v_total := v_total + 1;
  select count(*) into v_cnt from information_schema.columns
   where table_schema = 'public' and table_name = 'centers' and column_name = 'closed_weekdays';
  if v_cnt <> 1 then v_bad := v_bad + 1; raise notice '(1) 칸 없음'; end if;

  -- (2) 처음 값: 다섯 센터 모두 {}(정기 휴무 없음 — 월~토 운영, 원장님 확정 2026-12-19)
  v_total := v_total + 1;
  select count(*) into v_cnt from public.centers
   where id in ('songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon') and closed_weekdays = '{}';
  if v_cnt <> 5 then v_bad := v_bad + 1; raise notice '(2) 처음 값 %', v_cnt; end if;

  -- 시험 자료(운영 값 아님 — 이 거래 안에서만, rollback): 막기 동작을 보려고 송도 · 김포한강은 월요일 휴무를 골랐다고 치고, 산본은 고르지 않음(null)으로 둔다
  update public.centers set closed_weekdays = '{1}' where id in ('songdo', 'gimpo');
  update public.centers set closed_weekdays = null where id = 'sanbon';

  -- (3) 송도 월요일 넣기 → 22023 · 문구
  v_total := v_total + 1;
  v_err := null;
  begin
    insert into public.inquiries (center_id, kind, preferred_date, student_name, parent_phone, privacy_agreed)
    values ('songdo', 'test', '2099-01-05', '가짜월', '01000000001', true);
  exception when others then
    v_err := sqlstate;
    v_msg := sqlerrm;
  end;
  if v_err is distinct from '22023' or v_msg <> '송도센터은(는) 월요일 정기휴무입니다. 다른 날짜를 골라 주세요.' then
    v_bad := v_bad + 1; raise notice '(3) % %', v_err, v_msg;
  end if;

  -- (4) 송도 화요일 · 토요일 넣기 → 받음
  v_total := v_total + 1;
  begin
    insert into public.inquiries (center_id, kind, preferred_date, student_name, parent_phone, privacy_agreed)
    values ('songdo', 'test', '2099-01-06', '가짜화', '01000000002', true), ('songdo', 'consult', '2099-01-10', '가짜토', '01000000003', true);
  exception when others then
    v_bad := v_bad + 1; raise notice '(4) %', sqlerrm;
  end;

  -- (5) 청라(없음) 월요일 · 산본(null — 서버는 보지 않음) 월요일 → 받음
  v_total := v_total + 1;
  begin
    insert into public.inquiries (center_id, kind, preferred_date, student_name, parent_phone, privacy_agreed)
    values ('cheongna', 'test', '2099-01-05', '가짜청라', '01000000004', true), ('sanbon', 'test', '2099-01-05', '가짜산본', '01000000005', true);
  exception when others then
    v_bad := v_bad + 1; raise notice '(5) %', sqlerrm;
  end;

  -- (6) 희망 날짜 없는 예약(설명회 참석 꼴) · 일요일(다른 규칙)은 보지 않는다
  v_total := v_total + 1;
  begin
    insert into public.inquiries (center_id, kind, preferred_date, student_name, parent_phone, privacy_agreed)
    values ('songdo', 'consult', null, '가짜날짜없음', '01000000006', true), ('songdo', 'test', '2099-01-04', '가짜일', '01000000007', true);
  exception when others then
    v_bad := v_bad + 1; raise notice '(6) %', sqlerrm;
  end;

  -- (7) 화요일 예약을 월요일로 고치기 → 거절
  v_total := v_total + 1;
  select id into v_id from public.inquiries where student_name = '가짜화';
  v_err := null;
  begin
    update public.inquiries set preferred_date = '2099-01-05' where id = v_id;
  exception when others then
    v_err := sqlstate;
  end;
  if v_err is distinct from '22023' then v_bad := v_bad + 1; raise notice '(7) %', v_err; end if;

  -- (8) 예전에 받은 월요일 예약(휴무 고르기 전)의 상태 · 메모 고치기는 막지 않는다
  v_total := v_total + 1;
  update public.centers set closed_weekdays = null where id = 'gimpo';
  insert into public.inquiries (center_id, kind, preferred_date, student_name, parent_phone, privacy_agreed)
  values ('gimpo', 'test', '2099-01-05', '가짜옛월', '01000000008', true) returning id into v_id;
  update public.centers set closed_weekdays = '{1}' where id = 'gimpo';
  begin
    update public.inquiries set status = 'contacted', admin_memo = '가짜 메모' where id = v_id;
  exception when others then
    v_bad := v_bad + 1; raise notice '(8) %', sqlerrm;
  end;

  -- (9) 센터를 휴무 센터로 옮기면 그 센터 규칙(청라 월요일 → 송도 월요일 거절)
  v_total := v_total + 1;
  select id into v_id from public.inquiries where student_name = '가짜청라';
  v_err := null;
  begin
    update public.inquiries set center_id = 'songdo' where id = v_id;
  exception when others then
    v_err := sqlstate;
  end;
  if v_err is distinct from '22023' then v_bad := v_bad + 1; raise notice '(9) %', v_err; end if;

  -- (10) 제약: 일요일(0) · 7 · null 원소 거절, 빈 배열 · 여러 요일 받음
  v_total := v_total + 1;
  v_cnt := 0;
  begin update public.centers set closed_weekdays = '{0}' where id = 'baegot'; exception when check_violation then v_cnt := v_cnt + 1; end;
  begin update public.centers set closed_weekdays = '{7}' where id = 'baegot'; exception when check_violation then v_cnt := v_cnt + 1; end;
  begin update public.centers set closed_weekdays = array[1, null]::smallint[] where id = 'baegot'; exception when check_violation then v_cnt := v_cnt + 1; end;
  update public.centers set closed_weekdays = '{1,6}' where id = 'baegot';
  select closed_weekdays into v_days from public.centers where id = 'baegot';
  if v_cnt <> 3 or v_days <> '{1,6}' then v_bad := v_bad + 1; raise notice '(10) % %', v_cnt, v_days; end if;

  -- (11) 휴무를 바꾸면 바로 따른다: 배곧 토요일 거절, 송도 {} 로 바꾸면 월요일 받음
  v_total := v_total + 1;
  v_err := null;
  begin
    insert into public.inquiries (center_id, kind, preferred_date, student_name, parent_phone, privacy_agreed)
    values ('baegot', 'test', '2099-01-10', '가짜배곧토', '01000000009', true);
  exception when others then
    v_err := sqlstate;
  end;
  update public.centers set closed_weekdays = '{}' where id = 'songdo';
  begin
    insert into public.inquiries (center_id, kind, preferred_date, student_name, parent_phone, privacy_agreed)
    values ('songdo', 'test', '2099-01-05', '가짜월다시', '01000000010', true);
  exception when others then
    v_err := coalesce(v_err, '') || '+songdo';
  end;
  if v_err is distinct from '22023' then v_bad := v_bad + 1; raise notice '(11) %', v_err; end if;

  -- (12) 함수는 방문자 · 로그인 사용자가 직접 부를 수 없다(트리거로만)
  v_total := v_total + 1;
  if has_function_privilege('anon', 'public.inquiries_closed_day_guard()', 'execute')
     or has_function_privilege('authenticated', 'public.inquiries_closed_day_guard()', 'execute') then
    v_bad := v_bad + 1; raise notice '(12) 실행 권한';
  end if;

  raise exception 'CENTER_CLOSED_DAYS_TEST total=% mismatches=%', v_total, v_bad using errcode = 'P0001';
end
$$;

rollback;
