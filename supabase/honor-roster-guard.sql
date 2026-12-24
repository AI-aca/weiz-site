-- =====================================================================
-- 묶음 HR — 내신 우수자 글 공개 관문(DB 마지막 문, 관리자 고침 3차 5 · Item 166).
--
-- ** 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음). **
--   전제: supabase/schema.sql(posts · posts_consent_check) + supabase/review-flow.sql(확인 대기 상태)가 적용된 DB.
--   왜: 화면 검사(src/lib/admin/publish-check.ts rosterHits · honorHits)를 거치지 않고 REST · SQL 로 저장해도
--       내신 우수자 글이 가리지 않은 명단으로 "공개"되지 않게 한다(PR #266 채점 — 화면 검사에 빈틈이 있으면 뒤에서 막아 줄 곳이 없었다).
--   바꾸는 것:
--     1) 함수 넷(모두 immutable, 표 · 자료를 읽거나 쓰지 않는다):
--        - honor_roster_trim(text)            앞뒤 빈칸 지우기(자바스크립트 trim 과 같은 빈칸 목록)
--        - honor_roster_cells(text)           표 한 줄 → 칸(src/lib/body-table.ts splitTableRow 와 같은 규칙 — \| 는 칸 안의 |)
--        - honor_roster_bad_name(text)        이름 칸이 "확실히" 가린 꼴이 아닌가(한글만 2~20자 · 영문만 2~20자이고 김O현 · JOOOO 꼴이 아님)
--        - honor_roster_bad_score(text)       점수 칸이 "확실히" 틀렸나(빈 칸 · 0~100 숫자이고 90 미만 또는 100 초과 · "95점" · 글자만 · 소수 셋째 자리 · "-")
--        - honor_roster_problems(text)        본문에서 걸린 곳 목록(줄 자리만 — 이름 글자는 적지 않는다)
--     2) 트리거 함수 posts_honor_roster_guard + 트리거 posts_honor_roster_guard(posts, before insert or update, 줄마다):
--        분류가 '내신 우수자'이고 공개(published)로 바뀌거나 공개 글의 본문 · 분류가 바뀔 때 honor_roster_problems 가 비어 있지 않으면
--        23514 로 거절한다. 임시저장(draft) · 확인 대기(pending) · 공개 글의 본문 밖 칸(맨 위 고정 등)만 바꾸는 것은 막지 않는다.
--     3) 실행 권한: 함수 여섯 개를 public · anon · authenticated 에서 거두고 service_role 에만 준다(REST /rpc 로 직접 부르지 못하게).
--        트리거 함수는 security definer(함수 주인 권한)라 authenticated 의 글 저장에서도 그대로 돈다.
--   보는 규칙(화면의 확실한 것만 — 화면에서 통과하는 글이 DB 에서 막히면 안 된다. supabase/tests/honor-roster-guard-pglite.test.mjs 가 같은 표본을 두 쪽에 돌린다):
--     - 접는 명단(::: 명단: 제목 + 2~4칸 표 + :::): 첫 칸(이름)과 머리 칸이 "점수"인 칸.
--     - 본문 표(머리 줄 + 나눔 줄): 머리 줄이 머리 칸 낱말(이름 · 학교 · 학년 · 점수 …)로만 되어 있고 이름 머리 칸(이름 · 성명 · 성함 · 학생 · 학생 이름 · 학생명)이
--       있는 표의 이름 칸과 "점수 · 성적"이 든 머리 칸.
--     - 화면보다 느슨하게만 본다: 굵게(**) · 링크([ ](…))가 든 표 칸, 보이지 않는 글자가 남은 칸, 한글 · 영문만이 아닌 이름(김민수2 등)은 보지 않는다.
--       학생 줄 첫 낱말 검사("- 김민수 가짜중 수학 98")는 화면에만 있다.
--   바꾸지 않는 것: posts 의 칸 · 제약 · RLS · 다른 트리거(posts_touch · posts_guard), 이미 공개된 글(본문을 고치지 않으면 다시 보지 않는다).
--   배포 순서: 화면 코드(PR admin-fix-3) 배포 뒤. 적용 전에 supabase/honor-roster-guard-audit.sql 로 지금 공개 글이 걸리는지 먼저 본다.
--   사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
--   되돌리기: supabase/honor-roster-guard-revert.sql
--   시험: supabase/tests/honor-roster-guard-test.sql · node --test supabase/tests/honor-roster-guard-pglite.test.mjs
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 HR 본문 시작 ----
create or replace function public.honor_roster_trim(p text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(coalesce(p, ''),
    '^[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$',
    '', 'g')
$$;

create or replace function public.honor_roster_cells(p_line text) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  s text := public.honor_roster_trim(p_line);
  v_mark constant text := chr(57344);
  v_out text[] := '{}';
  c text;
begin
  if left(s, 1) = '|' then s := substr(s, 2); end if;
  if right(s, 1) = '|' and right(s, 2) <> '\|' then s := left(s, -1); end if;
  foreach c in array string_to_array(replace(s, '\|', v_mark), '|') loop
    v_out := v_out || public.honor_roster_trim(replace(c, v_mark, '|'));
  end loop;
  return v_out;
end
$$;

create or replace function public.honor_roster_bad_name(p text) returns boolean
language sql immutable set search_path = public as $$
  select p ~ '^[가-힣]{2,20}$' or (p ~ '^[A-Za-z]{2,20}$' and p !~ '^[A-Za-z]O+$')
$$;

create or replace function public.honor_roster_bad_score(p text) returns boolean
language sql immutable set search_path = public as $$
  select p = ''
      or (p ~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' and (p::numeric < 90 or p::numeric > 100))
      or p ~ '^[0-9]+(\.[0-9]+)? ?점$'
      or p ~ '^[0-9]+\.[0-9]{3,}$'
      or p ~ '^[0-9]{7,}$'
      or p ~ '^[가-힣A-Za-z]+$'
      or p = '-'
$$;

create or replace function public.honor_roster_problems(p_body text) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  v_lines text[];
  n int;
  i int;
  j int;
  v_end int;
  v_span int[];
  v_head text[];
  v_row text[];
  v_cell text;
  v_name int;
  v_score int;
  v_roster int := 0;
  v_table int := 0;
  v_out text[] := '{}';
begin
  -- 보이지 않는 글자(제어 문자 · 서식 문자 일부)를 지운다(화면 stripHidden 이 지우는 것의 일부 — 남은 글자가 있으면 그 칸은 보지 않는 쪽)
  v_lines := string_to_array(
    replace(replace(regexp_replace(coalesce(p_body, ''),
      '[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff]', '', 'g'),
      E'\r\n', E'\n'), E'\r', E'\n'),
    E'\n');
  n := coalesce(array_length(v_lines, 1), 0);
  v_span := array_fill(0, array[greatest(n, 1)]);
  -- 표 범위(body-table.ts tableSpans): | 로 시작하는 줄 + 칸 수가 같은 나눔 줄 + 이어지는 | 줄
  i := 1;
  while i < n loop
    if left(public.honor_roster_trim(v_lines[i]), 1) = '|' then
      v_head := public.honor_roster_cells(v_lines[i]);
      v_row := public.honor_roster_cells(v_lines[i + 1]);
      if left(public.honor_roster_trim(v_lines[i + 1]), 1) = '|'
         and cardinality(v_row) = cardinality(v_head)
         and not exists (select 1 from unnest(v_row) x where x !~ '^:?-+:?$') then
        v_end := i + 1;
        while v_end < n and left(public.honor_roster_trim(v_lines[v_end + 1]), 1) = '|' loop
          v_end := v_end + 1;
        end loop;
        v_span[i] := v_end;
        i := v_end + 1;
        continue;
      end if;
    end if;
    i := i + 1;
  end loop;

  -- 본문 해석(post-body.ts parseBody)과 같은 차례: 접는 명단 → 표
  i := 1;
  while i <= n loop
    -- 접는 명단: 여는 줄 바로 아래가 2~4칸 표이고 표 바로 아래가 닫는 줄(:::).
    -- 여는 줄은 화면(post-body.ts ROSTER_OPEN ^:::\s*명단(\s+펼침)?\s*:\s*(\S.*)$)과 같은 규칙 — 빈칸 목록은 자바스크립트 \s, 제목 첫 글자는 빈칸이 아닌 무엇이든("[2학기] 수학" · "★ 수학", 고침 4차 2)
    if public.honor_roster_trim(v_lines[i]) ~ '^:::[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*명단([ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+펼침)?[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*:[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*[^ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff][^\u2028\u2029]*$'
       and i < n and v_span[i + 1] > 0 then
      v_end := v_span[i + 1];
      v_head := public.honor_roster_cells(v_lines[i + 1]);
      if v_end < n and public.honor_roster_trim(v_lines[v_end + 1]) = ':::' and cardinality(v_head) between 2 and 4 then
        v_roster := v_roster + 1;
        v_score := array_position(v_head, '점수');
        for j in i + 3 .. v_end loop
          v_row := public.honor_roster_cells(v_lines[j]);
          if public.honor_roster_bad_name(coalesce(v_row[1], '')) then
            v_out := v_out || format('명단 %s번째 %s째 줄 이름', v_roster, j - i - 2);
          end if;
          if v_score is not null and public.honor_roster_bad_score(coalesce(v_row[v_score], '')) then
            v_out := v_out || format('명단 %s번째 %s째 줄 점수', v_roster, j - i - 2);
          end if;
        end loop;
        i := v_end + 2;
        continue;
      end if;
    end if;
    -- 안전망(고침 4차 2 · 5차 · 채점 271 권고 2): 여는 줄에서 보이지 않는 글자(제어 문자 · 서식 문자 Cf 전부 — 화면 stripHidden 과 같은 목록)를 지우면
    -- 위 여는 줄 규칙과 맞고, 바로 아래 2~4칸 표가 닫는 줄(:::)로 끝나면 화면은 명단으로 본다 — 그 표는 보지 않는다(DB 는 화면보다 느슨하게만).
    -- 그 밖의 ::: 줄("::: 명단 안내" · "::: 명단" · ":::명단 목록")은 화면도 보통 표로 보므로 아래 본문 표 규칙으로 본다
    if i < n and v_span[i + 1] > 0 and v_span[i + 1] < n and public.honor_roster_trim(v_lines[v_span[i + 1] + 1]) = ':::'
       and cardinality(public.honor_roster_cells(v_lines[i + 1])) between 2 and 4
       and public.honor_roster_trim(regexp_replace(v_lines[i], '[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]', '', 'g')) ~ '^:::[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*명단([ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+펼침)?[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*:[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*[^ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff][^\u2028\u2029]*$' then
      i := v_span[i + 1] + 1;
      continue;
    end if;
    -- 본문 표: 머리 줄이 머리 칸 낱말로만 되어 있고 이름 머리 칸이 있을 때만(굵게 · 링크가 든 머리 칸이 있으면 보지 않음)
    if v_span[i] > 0 then
      v_end := v_span[i];
      v_table := v_table + 1;
      v_head := public.honor_roster_cells(v_lines[i]);
      if not exists (select 1 from unnest(v_head) x where x like '%**%' or x like '%](%')
         and exists (select 1 from unnest(v_head) x where x <> '')
         and not exists (
           select 1 from unnest(v_head) x
            where x <> ''
              and x !~* '^(학생[ \t]*)?(이름|성명|성함)$|^학생명?$|^(학교|학교명|학년|반|학급|순번|연번|과목|점수|성적|등급|순위|번호|비고|구분|과정|시험|내신|학기|합계|평균|총점|인원|명|No\.?|#)$'
              and x !~ '점수|성적') then
        v_name := (select min(k) from generate_subscripts(v_head, 1) k where v_head[k] ~ '^(학생[ \t]*)?(이름|성명|성함)$|^학생명?$');
        v_score := (select min(k) from generate_subscripts(v_head, 1) k where v_head[k] ~ '점수|성적');
        if v_name is not null then
          for j in i + 2 .. v_end loop
            v_row := public.honor_roster_cells(v_lines[j]);
            v_cell := coalesce(v_row[v_name], '');
            if v_cell not like '%**%' and v_cell not like '%](%' and public.honor_roster_bad_name(v_cell) then
              v_out := v_out || format('본문 %s번째 표 %s째 줄 이름', v_table, j - i - 1);
            end if;
            if v_score is not null then
              v_cell := coalesce(v_row[v_score], '');
              if v_cell not like '%**%' and v_cell not like '%](%' and public.honor_roster_bad_score(v_cell) then
                v_out := v_out || format('본문 %s번째 표 %s째 줄 점수', v_table, j - i - 1);
              end if;
            end if;
          end loop;
        end if;
      end if;
      i := v_end + 1;
      continue;
    end if;
    i := i + 1;
  end loop;
  return v_out;
end
$$;

create or replace function public.posts_honor_roster_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v text[];
begin
  if new.status is distinct from 'published' or new.category is distinct from '내신 우수자' then
    return new;
  end if;
  -- 이미 공개된 글에서 본문 · 분류를 바꾸지 않으면(맨 위 고정 · 조회 등) 다시 보지 않는다(옛 글을 묶지 않게)
  if tg_op = 'UPDATE' and old.status = 'published' and old.body is not distinct from new.body and old.category is not distinct from new.category then
    return new;
  end if;
  v := public.honor_roster_problems(new.body);
  if cardinality(v) > 0 then
    raise exception '내신 우수자 명단에 가린 꼴이 아닌 이름이나 90점 미만 · 숫자가 아닌 점수가 있어 공개하지 않았습니다(%). 관리자 화면에서 고친 뒤 다시 공개하세요.',
      array_to_string(v[1:3], ', ') || case when cardinality(v) > 3 then format(' 외 %s곳', cardinality(v) - 3) else '' end
      using errcode = '23514';
  end if;
  return new;
end
$$;

drop trigger if exists posts_honor_roster_guard on public.posts;
create trigger posts_honor_roster_guard before insert or update on public.posts
  for each row execute function public.posts_honor_roster_guard();

-- 실행 권한(고침 4차 나): 함수는 트리거로만 쓴다. 방문자(anon) · 로그인 사용자(authenticated)가 REST(/rpc)로 직접 부르지 못하게 거둔다.
-- 트리거 함수는 security definer(함수 주인 권한)라 거둔 뒤에도 authenticated 의 글 저장에서 그대로 돈다(도우미 함수는 주인 권한으로 부른다).
revoke execute on function public.honor_roster_trim(text), public.honor_roster_cells(text), public.honor_roster_bad_name(text),
  public.honor_roster_bad_score(text), public.honor_roster_problems(text), public.posts_honor_roster_guard() from public, anon, authenticated;
grant execute on function public.honor_roster_trim(text), public.honor_roster_cells(text), public.honor_roster_bad_name(text),
  public.honor_roster_bad_score(text), public.honor_roster_problems(text), public.posts_honor_roster_guard() to service_role;
-- ---- 묶음 HR 본문 끝 ----

commit;
