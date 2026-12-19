-- =====================================================================
-- 묶음 HR 시험 SQL — supabase/honor-roster-guard.sql 을 한 거래 안에서 검증하고 rollback 으로 끝낸다.
-- ** 운영 미적용. 실행 뒤 DB 에 남는 것은 없다. ** 이름 · 학교는 모두 지어낸 [가짜].
-- 실행: node --test supabase/tests/honor-roster-guard-pglite.test.mjs
-- =====================================================================
begin;
set local lock_timeout = '5s';

do $$
declare
  v_total int := 0;
  v_bad   int := 0;
  v_err   text;
  v_msg   text;
  v_id    bigint;
  v_old   bigint;
  v_roster_bad  text := E'[가짜] 소개\n\n::: 명단: 수학 · 2명\n| 이름 | 학교 | 학년 | 점수 |\n| --- | --- | --- | --- |\n| 김민수 | 가짜중 | 중2 | 98 |\n| 이O진 | 가짜중 | 중2 | 85 |\n:::';
  v_roster_ok   text := E'[가짜] 소개\n\n::: 명단 펼침: 수학 · 2명\n| 이름 | 학교 | 학년 | 점수 |\n| --- | --- | --- | --- |\n| 김O수 | 가짜중 | 중2 | 98 |\n| JOOOO | 가짜중 | 중2 | 90 |\n:::';
  v_table_bad   text := E'| 이름 | 학교 | 점수 |\n| --- | --- | --- |\n| 김민수 | 가짜중 | 95 |\n| 박O연 | 가짜중 | 95점 |';
  v_p     text[];
begin
  -- (1) 판정 함수: 명단 블록 실명 · 90점 미만(자리만, 이름 글자 없음)
  v_total := v_total + 1;
  v_p := public.honor_roster_problems(v_roster_bad);
  if v_p is distinct from array['명단 1번째 1째 줄 이름', '명단 1번째 2째 줄 점수'] then v_bad := v_bad + 1; raise notice '(1) %', v_p; end if;

  -- (2) 가린 이름 · 90점 이상 명단은 걸리지 않는다
  v_total := v_total + 1;
  if cardinality(public.honor_roster_problems(v_roster_ok)) <> 0 then v_bad := v_bad + 1; raise notice '(2)'; end if;

  -- (3) 이름 머리 칸 표: 실명 · "95점"(숫자 아님)
  v_total := v_total + 1;
  v_p := public.honor_roster_problems(v_table_bad);
  if v_p is distinct from array['본문 1번째 표 1째 줄 이름', '본문 1번째 표 2째 줄 점수'] then v_bad := v_bad + 1; raise notice '(3) %', v_p; end if;

  -- (4) 화면보다 느슨하게: 옛 3칸 명단(점수 칸 없음)의 가린 이름 · 머리 줄이 학생인 표 · 나눔 줄 없는 | 줄 · 학생 줄 첫 낱말 · 굵게 칸은 보지 않는다
  v_total := v_total + 1;
  if cardinality(public.honor_roster_problems(E'::: 명단: 옛 명단\n| 이름 | 학교 | 학년 |\n| --- | --- | --- |\n| 김O수 | 가짜중 | 중2 |\n:::\n\n| 김민수 | 가짜중 | 2 | 85 |\n| --- | --- | --- | --- |\n\n| 김민수 | 가짜중 | 95 |\n\n- 김민수 가짜중 수학 98\n\n| 이름 | 점수 |\n| --- | --- |\n| **김민수** | 95 |')) <> 0 then
    v_bad := v_bad + 1; raise notice '(4)';
  end if;

  -- (5) 머리 칸 낱말이 아닌 칸이 있는 표(학생 줄로 보는 표)는 보지 않는다 · 이름 머리 칸 "성함" · "학생 이름"은 본다
  v_total := v_total + 1;
  if cardinality(public.honor_roster_problems(E'| 이름 | 특이사항 |\n| --- | --- |\n| 김민수 | 없음 |')) <> 0
     or public.honor_roster_problems(E'| 순번 | 성함 | 점수 |\n| --- | --- | --- |\n| 1 | 김민수 | 95 |') is distinct from array['본문 1번째 표 1째 줄 이름']
     or public.honor_roster_problems(E'| 학생 이름 | 성적 |\n| --- | --- |\n| 김O수 | 89.99 |') is distinct from array['본문 1번째 표 1째 줄 점수'] then
    v_bad := v_bad + 1; raise notice '(5)';
  end if;

  -- (6) 점수 칸: 빈 칸 · 100 초과 · 글자 · 소수 셋째 자리는 걸리고, 90 · 100 · 95.5 는 지나간다. \| 칸 · 줄바꿈 CRLF 도 같은 규칙
  v_total := v_total + 1;
  v_p := public.honor_roster_problems(E'::: 명단: 가 · 7명\r\n| 이름 | 점수 |\r\n| --- | --- |\r\n| 김O수 |  |\r\n| 김O수 | 101 |\r\n| 김O수 | 구십 |\r\n| 김O수 | 95.555 |\r\n| 김O수 | 90 |\r\n| 김O수 | 100 |\r\n| 김O\\|수 | 95.5 |\r\n:::');
  if v_p is distinct from array['명단 1번째 1째 줄 점수', '명단 1번째 2째 줄 점수', '명단 1번째 3째 줄 점수', '명단 1번째 4째 줄 점수'] then v_bad := v_bad + 1; raise notice '(6) %', v_p; end if;

  -- (7) 임시저장 · 확인 대기는 막지 않는다(실명 명단이어도)
  v_total := v_total + 1;
  begin
    insert into public.posts (type, center_id, category, title, body, status, consent_confirmed)
    values ('story', 'songdo', '내신 우수자', '[가짜] 우수자', v_roster_bad, 'draft', true) returning id into v_id;
    update public.posts set status = 'pending' where id = v_id;
  exception when others then
    v_bad := v_bad + 1; raise notice '(7) %', sqlerrm;
  end;

  -- (8) 공개로 바꾸면 23514 로 거절, 알림에 이름 글자 없음 · 자리는 있음
  v_total := v_total + 1;
  v_err := ''; v_msg := '';
  begin
    update public.posts set status = 'published' where id = v_id;
  exception when others then
    v_err := sqlstate; v_msg := sqlerrm;
  end;
  if v_err <> '23514' or v_msg like '%김민수%' or v_msg not like '%명단 1번째 1째 줄 이름%' then v_bad := v_bad + 1; raise notice '(8) % %', v_err, v_msg; end if;

  -- (9) 처음부터 공개로 넣어도 거절
  v_total := v_total + 1;
  v_err := '';
  begin
    insert into public.posts (type, center_id, category, title, body, status, consent_confirmed)
    values ('story', 'songdo', '내신 우수자', '[가짜] 우수자', v_table_bad, 'published', true);
  exception when others then
    v_err := sqlstate;
  end;
  if v_err <> '23514' then v_bad := v_bad + 1; raise notice '(9) %', v_err; end if;

  -- (10) 고친 본문(가린 이름 · 90점 이상)이면 공개된다
  v_total := v_total + 1;
  begin
    update public.posts set body = v_roster_ok, status = 'published' where id = v_id;
  exception when others then
    v_bad := v_bad + 1; raise notice '(10) %', sqlerrm;
  end;

  -- (11) 공개 글의 본문을 실명 명단으로 고치면 거절
  v_total := v_total + 1;
  v_err := '';
  begin
    update public.posts set body = v_roster_bad where id = v_id;
  exception when others then
    v_err := sqlstate;
  end;
  if v_err <> '23514' then v_bad := v_bad + 1; raise notice '(11) %', v_err; end if;

  -- (12) 이미 공개된 옛 글(관문 전에 들어간 글): 본문을 고치지 않는 변경(맨 위 고정)은 막지 않는다
  v_total := v_total + 1;
  -- 관문 전에 들어간 글 흉내: 이 관문 트리거만 잠깐 끈다(이 거래 안에서만 — rollback 으로 끝남).
  -- session_replication_role 은 Supabase SQL 실행 계정이 바꿀 수 없어(42501) 운영에서 멈췄다(2026-12-19). 다른 묶음 시험(google-auth-test · ai-extract-test)과 같은 방식.
  -- posts 에는 미룬 검사 트리거(event_pair_check)가 있어, 앞서 넣은 글의 미룬 검사가 남아 있으면 alter table 이 거절된다 — 먼저 지금 돌린다.
  set constraints all immediate;
  execute 'alter table public.posts disable trigger posts_honor_roster_guard';
  insert into public.posts (type, center_id, category, title, body, status, consent_confirmed)
  values ('story', 'songdo', '내신 우수자', '[가짜] 옛 글', v_roster_bad, 'published', true) returning id into v_old;
  execute 'alter table public.posts enable trigger posts_honor_roster_guard';
  set constraints all deferred;
  begin
    update public.posts set pinned = true where id = v_old;
  exception when others then
    v_bad := v_bad + 1; raise notice '(12) %', sqlerrm;
  end;

  -- (13) 다른 분류(센터 이모저모)의 같은 본문은 공개된다 · 분류를 내신 우수자로 바꾸면 거절
  v_total := v_total + 1;
  v_err := '';
  begin
    insert into public.posts (type, center_id, category, title, body, status)
    values ('story', 'songdo', '센터 이모저모', '[가짜] 이모저모', v_roster_bad, 'published') returning id into v_id;
    begin
      update public.posts set category = '내신 우수자', consent_confirmed = true where id = v_id;
    exception when others then
      v_err := sqlstate;
    end;
  exception when others then
    v_err := 'insert ' || sqlerrm;
  end;
  if v_err <> '23514' then v_bad := v_bad + 1; raise notice '(13) %', v_err; end if;

  -- (14) 트리거 · 함수가 있다
  v_total := v_total + 1;
  if not exists (select 1 from pg_trigger where tgname = 'posts_honor_roster_guard' and tgrelid = 'public.posts'::regclass) then v_bad := v_bad + 1; end if;

  -- (15) 실행 권한(고침 4차 나): 함수 여섯 개 모두 anon · authenticated 가 부를 수 없고 service_role 은 부른다. 트리거 함수는 security definer
  v_total := v_total + 1;
  if exists (
       select 1 from unnest(array['public.honor_roster_trim(text)', 'public.honor_roster_cells(text)', 'public.honor_roster_bad_name(text)',
                                  'public.honor_roster_bad_score(text)', 'public.honor_roster_problems(text)', 'public.posts_honor_roster_guard()']) f
        where has_function_privilege('anon', f, 'execute') or has_function_privilege('authenticated', f, 'execute') or not has_function_privilege('service_role', f, 'execute'))
     or not (select prosecdef from pg_proc where oid = 'public.posts_honor_roster_guard()'::regprocedure) then
    v_bad := v_bad + 1; raise notice '(15)';
  end if;

  -- (16) 명단 여는 줄은 화면 규칙과 같다(고침 4차 2): 제목이 기호로 시작해도 명단 — 점수 칸은 "점수" 머리 칸만, 이름 칸은 그대로 본다
  v_total := v_total + 1;
  if cardinality(public.honor_roster_problems(E'::: 명단: [2학기] 수학\n| 이름 | 학교 | 성적 |\n| --- | --- | --- |\n| 김O수 | 가짜중 | 85 |\n:::')) <> 0
     or cardinality(public.honor_roster_problems(E'::: 명단: ★ 수학\n| 이름 | 내신 점수 |\n| --- | --- |\n| 김O수 | A |\n:::')) <> 0
     or public.honor_roster_problems(E'::: 명단: (가)\n| 이름 | 성적 |\n| --- | --- |\n| 김민수 | 85 |\n:::') is distinct from array['명단 1번째 1째 줄 이름'] then
    v_bad := v_bad + 1; raise notice '(16)';
  end if;

  -- (17) 안전망(채점 271 권고 2): 화면이 명단으로 보지 않는 ::: 줄("::: 명단 안내" · "::: 명단" · ":::명단 목록") + 실명 표 + 닫는 줄은 본문 표 규칙으로 막고,
  --      보이지 않는 글자만 다른 여는 줄("::: 명단" + U+180E + ": 수학")은 지금처럼 건너뛴다
  v_total := v_total + 1;
  if public.honor_roster_problems(E'::: 명단 안내\n| 이름 | 점수 |\n| --- | --- |\n| 김민수 | 95 |\n:::') is distinct from array['본문 1번째 표 1째 줄 이름']
     or public.honor_roster_problems(E'::: 명단\n| 이름 | 점수 |\n| --- | --- |\n| 김민수 | 95 |\n:::') is distinct from array['본문 1번째 표 1째 줄 이름']
     or public.honor_roster_problems(E':::명단 목록\n| 이름 | 점수 |\n| --- | --- |\n| 김민수 | 95 |\n:::') is distinct from array['본문 1번째 표 1째 줄 이름']
     or cardinality(public.honor_roster_problems(E'::: 명단\u180e: 수학\n| 이름 | 점수 |\n| --- | --- |\n| 김민수 | 95 |\n:::')) <> 0 then
    v_bad := v_bad + 1; raise notice '(17)';
  end if;

  raise exception 'HONOR_ROSTER_TEST total=% mismatches=%', v_total, v_bad using errcode = 'P0001';
end
$$;

rollback;
