-- =====================================================================
-- 묶음 HR 미리 보기 — 지금 DB 의 내신 우수자 글 가운데 묶음 HR(supabase/honor-roster-guard.sql) 규칙에 걸리는 글(읽기만).
--
-- ** 묶음 HR 을 넣기 전에 보던 조회(HR 은 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음)) — 실행은 총괄이 한다. 끝은 rollback 이라 DB 에 남는 것이 없다. **
--   하는 일: 이 거래 안에서만 있는 임시 함수(pg_temp — 접속이 끝나면 사라짐)로 묶음 HR 과 같은 판정을 하고, 걸린 글의 번호 · 센터 · 상태 · 걸린 자리를 보인다.
--           표 · 글은 읽기만 한다(insert · update · delete 없음). 이름 글자는 보이지 않는다(자리만).
--   읽는 법: 결과 1 = 상태별 내신 우수자 글 수와 걸린 글 수. 결과 2 = 걸린 글 목록.
--           공개(published) 글이 걸리면 묶음 HR 적용 뒤 그 글의 본문을 고칠 때 공개 관문에 막힌다(본문을 고치지 않으면 그대로 공개 상태).
--           임시저장 · 확인 대기 글이 걸리면 공개할 때 막힌다(지금 화면 검사도 막는 글).
--   함수 본문은 supabase/honor-roster-guard.sql 과 같다(이름 앞 public. → pg_temp. 만 다름 — 시험이 맞춘다).
--   사용법: SQL Editor 에 붙여넣고 Run. 결과가 두 개 나온다(편집기가 마지막 결과만 보이면 두 select 를 하나씩 실행).
-- =====================================================================
begin;

create or replace function pg_temp.honor_roster_trim(p text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(coalesce(p, ''),
    '^[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$',
    '', 'g')
$$;

create or replace function pg_temp.honor_roster_cells(p_line text) returns text[]
language plpgsql immutable set search_path = public as $$
declare
  s text := pg_temp.honor_roster_trim(p_line);
  v_mark constant text := chr(57344);
  v_out text[] := '{}';
  c text;
begin
  if left(s, 1) = '|' then s := substr(s, 2); end if;
  if right(s, 1) = '|' and right(s, 2) <> '\|' then s := left(s, -1); end if;
  foreach c in array string_to_array(replace(s, '\|', v_mark), '|') loop
    v_out := v_out || pg_temp.honor_roster_trim(replace(c, v_mark, '|'));
  end loop;
  return v_out;
end
$$;

create or replace function pg_temp.honor_roster_bad_name(p text) returns boolean
language sql immutable set search_path = public as $$
  select p ~ '^[가-힣]{2,20}$' or (p ~ '^[A-Za-z]{2,20}$' and p !~ '^[A-Za-z]O+$')
$$;

create or replace function pg_temp.honor_roster_bad_score(p text) returns boolean
language sql immutable set search_path = public as $$
  select p = ''
      or (p ~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' and (p::numeric < 90 or p::numeric > 100))
      or p ~ '^[0-9]+(\.[0-9]+)? ?점$'
      or p ~ '^[0-9]+\.[0-9]{3,}$'
      or p ~ '^[0-9]{7,}$'
      or p ~ '^[가-힣A-Za-z]+$'
      or p = '-'
$$;

create or replace function pg_temp.honor_roster_problems(p_body text) returns text[]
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
    if left(pg_temp.honor_roster_trim(v_lines[i]), 1) = '|' then
      v_head := pg_temp.honor_roster_cells(v_lines[i]);
      v_row := pg_temp.honor_roster_cells(v_lines[i + 1]);
      if left(pg_temp.honor_roster_trim(v_lines[i + 1]), 1) = '|'
         and cardinality(v_row) = cardinality(v_head)
         and not exists (select 1 from unnest(v_row) x where x !~ '^:?-+:?$') then
        v_end := i + 1;
        while v_end < n and left(pg_temp.honor_roster_trim(v_lines[v_end + 1]), 1) = '|' loop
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
    if pg_temp.honor_roster_trim(v_lines[i]) ~ '^:::[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*명단([ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+펼침)?[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*:[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*[^ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff][^\u2028\u2029]*$'
       and i < n and v_span[i + 1] > 0 then
      v_end := v_span[i + 1];
      v_head := pg_temp.honor_roster_cells(v_lines[i + 1]);
      if v_end < n and pg_temp.honor_roster_trim(v_lines[v_end + 1]) = ':::' and cardinality(v_head) between 2 and 4 then
        v_roster := v_roster + 1;
        v_score := array_position(v_head, '점수');
        for j in i + 3 .. v_end loop
          v_row := pg_temp.honor_roster_cells(v_lines[j]);
          if pg_temp.honor_roster_bad_name(coalesce(v_row[1], '')) then
            v_out := v_out || format('명단 %s번째 %s째 줄 이름', v_roster, j - i - 2);
          end if;
          if v_score is not null and pg_temp.honor_roster_bad_score(coalesce(v_row[v_score], '')) then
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
    if i < n and v_span[i + 1] > 0 and v_span[i + 1] < n and pg_temp.honor_roster_trim(v_lines[v_span[i + 1] + 1]) = ':::'
       and cardinality(pg_temp.honor_roster_cells(v_lines[i + 1])) between 2 and 4
       and pg_temp.honor_roster_trim(regexp_replace(v_lines[i], '[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u0600-\u0605\u061c\u06dd\u070f\u0890\u0891\u08e2\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0001\U000e0020-\U000e007f]', '', 'g')) ~ '^:::[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*명단([ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+펼침)?[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*:[ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*[^ \t\n\r\v\f\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff][^\u2028\u2029]*$' then
      i := v_span[i + 1] + 1;
      continue;
    end if;
    -- 본문 표: 머리 줄이 머리 칸 낱말로만 되어 있고 이름 머리 칸이 있을 때만(굵게 · 링크가 든 머리 칸이 있으면 보지 않음)
    if v_span[i] > 0 then
      v_end := v_span[i];
      v_table := v_table + 1;
      v_head := pg_temp.honor_roster_cells(v_lines[i]);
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
            v_row := pg_temp.honor_roster_cells(v_lines[j]);
            v_cell := coalesce(v_row[v_name], '');
            if v_cell not like '%**%' and v_cell not like '%](%' and pg_temp.honor_roster_bad_name(v_cell) then
              v_out := v_out || format('본문 %s번째 표 %s째 줄 이름', v_table, j - i - 1);
            end if;
            if v_score is not null then
              v_cell := coalesce(v_row[v_score], '');
              if v_cell not like '%**%' and v_cell not like '%](%' and pg_temp.honor_roster_bad_score(v_cell) then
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

-- 결과 1: 상태별 글 수 · 걸린 글 수
select p.status as 상태, count(*) as 내신_우수자_글, count(*) filter (where cardinality(pg_temp.honor_roster_problems(p.body)) > 0) as 걸린_글
  from public.posts p
 where p.category = '내신 우수자'
 group by p.status
 order by p.status;

-- 결과 2: 걸린 글(번호 · 센터 · 상태 · 고친 시각 · 걸린 곳 수 · 처음 다섯 자리)
select p.id as 글_번호, p.center_id as 센터, p.status as 상태, p.updated_at as 고친_시각,
       cardinality(pg_temp.honor_roster_problems(p.body)) as 걸린_곳,
       array_to_string((pg_temp.honor_roster_problems(p.body))[1:5], ', ') as 자리
  from public.posts p
 where p.category = '내신 우수자'
   and cardinality(pg_temp.honor_roster_problems(p.body)) > 0
 order by p.status, p.id;

rollback;
