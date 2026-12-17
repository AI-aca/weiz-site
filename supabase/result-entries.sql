-- =====================================================================
-- 글 자동화 9단계 — 합격 실적을 학생별 줄로: 새 표 result_entries · 합계 보기 · 실적 설정
-- (계획서 2026-12-08 + 원장님 결정 2026-12-08, docs/07 "합격 실적 학생별 줄(result_entries)")
--
-- ** 운영 DB 2026-12-08 적용. ** 9A → 9B → 9C 순서로, 묶음마다 이 파일의 begin … commit 한 덩어리씩(표 2 · 보기 1 · 함수 5 · 정책 4, 줄 0).
--   적용 전에 같은 날 운영 DB 에서 한 거래로 적용 · 시험 · 되돌림으로 확인했다(supabase/tests/result-entries-test.sql).
--   옛 표 results · results_total · results_guard 지우기(9D)는 이 파일에 없다 — 화면이 새 표로 다 옮겨 배포된 뒤 따로.
--
-- 전제: schema.sql 1~13절 + review-flow.sql + event-notice.sql 이 적용된 DB(운영 DB 2026-12-07 상태).
--       이 파일은 기존 표 · 함수 · 정책을 바꾸지 않는다(same_content 도 그대로 — 새 표는 자기 비교를 쓴다).
-- 사용법: SQL Editor 에 붙여넣고 Run, 또는 묶음 하나씩. **이미 적용된 DB 에 다시 실행하지 않는다**(create table 이 "이미 있음"으로 멈춘다).
-- 되돌리기: 각 묶음 끝 주석의 "되돌림" SQL 을 역순(9C → 9B → 9A)으로.
--
-- 규칙 요약
--   * 한 합격 = 한 줄. 함께 보일 센터는 center_ids(1~5개, center_id 포함, 중복 없음, centers 에 있음). 통합 숫자는 줄을 한 번만 센다.
--   * 실명 student_name 은 필수. 가린 이름 masked_name 은 사람이 넣지 않고 실명에서 자동으로 만든다(생성 칸, result_mask_name).
--       앞뒤 공백 제거 뒤 3글자 이상: 첫 글자 + 가운데 모두 'O' + 끝 글자 / 2글자: 첫 글자 + 'O' / 1글자: 'O'. 한글이 아닌 이름도 같다.
--   * 실명 · 비고(memo) · 가져온 묶음(import_batch) · 기록 칸은 표에서 직접 읽을 수 없다(anon · authenticated 모두 칸 권한 없음).
--       관리자는 함수 result_entries_private 로만 읽고, 그 함수는 줄의 center_id 를 관리하는 사람(원장님 · 그 센터 운영실)에게만 준다.
--       center_ids 에만 든 다른 센터 운영실은 방문자와 같은 칸(+ center_id · updated_at)만 본다.
--   * 운영실: 숨긴 줄만 넣고 고친다(center_ids = {자기 센터}). 공개 줄은 숨기기만. 보일 센터 바꾸기 · 공개 · 지우기는 원장님만.
--   * 합계는 공개 줄을 세는 보기 result_entry_totals(scope 'all' = 통합, 센터 id = 그 센터가 center_ids 에 든 줄).
--   * 학년도 보기 설정은 result_settings(누구나 읽기, 쓰기는 원장님만).
--   * SQL Editor · 마이그레이션(역할이 anon/authenticated 가 아닌 접속)은 운영실 규칙을 건너뛴다(results_guard 와 같음).
--     값 검사(제약 · 보일 센터 검사 · 이름 가림)는 모든 접속에 적용된다.
--
-- 쓰는 말: 운영실 = 센터 관리자(manager), 원장님 = 통합 관리자(owner).
-- =====================================================================


-- =====================================================================
-- 묶음 9A. 표 result_entries · 제약 · 색인 · 이름 가림 함수 · 값 검사 트리거
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- 가린 이름 만들기(생성 칸에 쓰므로 immutable). 실명은 넣을 때 앞뒤 공백을 지운 값으로 저장된다(아래 트리거).
create or replace function public.result_mask_name(n text) returns text
language sql immutable strict set search_path = '' as $$
  select case
    when char_length(btrim(n)) = 0 then ''
    when char_length(btrim(n)) = 1 then 'O'
    when char_length(btrim(n)) = 2 then left(btrim(n), 1) || 'O'
    else left(btrim(n), 1) || repeat('O', char_length(btrim(n)) - 2) || right(btrim(n), 1)
  end
$$;

create table public.result_entries (
  id            uuid primary key default gen_random_uuid(),
  center_id     text not null references public.centers(id),     -- 넣은 센터(권한 기준)
  center_ids    text[] not null,                                  -- 함께 보일 센터(center_id 포함)
  category      text not null,                                    -- gifted_school 영재학교 · science_hs 과학고 · elite_hs 자사고·외고·국제고 · gifted_center 영재교육원 · contest 경시대회
  institution   text not null,                                    -- 합격 학교 · 기관 · 대회
  detail        text,                                             -- 영재교육원 과정 · 대회 정식 이름 등
  school_year   smallint,                                         -- 합격 학년도(null = 연도 없음)
  year_before   boolean not null default false,                   -- true = "school_year 이전" 묶음
  student_name  text not null,                                    -- 실명(방문자 · 다른 센터 운영실 읽기 불가)
  masked_name   text generated always as (public.result_mask_name(student_name)) stored,  -- 가린 이름(자동)
  origin_school text,                                             -- 출신 학교 줄임 이름
  origin_grade  smallint,                                         -- 출신 학년 1~6
  is_priority   boolean not null default false,                   -- 우선선발
  is_early      boolean not null default false,                   -- 조기합격
  memo          text,                                             -- 비고(방문자 읽기 불가)
  sort_key      int,                                              -- 같은 학교 · 학년도 안 순서
  import_batch  text,                                             -- 가져온 묶음 표시(되돌리기용, 방문자 읽기 불가)
  is_visible    boolean not null default false,                   -- 공개
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),               -- 고친 시각(트리거). 동시에 고치기 조건
  reviewed_at   timestamptz,                                      -- 마지막 공개 · 숨기기 시각(트리거만)
  reviewed_by   uuid references auth.users(id) on delete set null,  -- 그 사람(트리거만)
  constraint result_entries_category_chk    check (category in ('gifted_school', 'science_hs', 'elite_hs', 'gifted_center', 'contest')),
  constraint result_entries_center_ids_chk  check (cardinality(center_ids) between 1 and 5 and center_id = any(center_ids)
                                                   and array_position(center_ids, null) is null),
  constraint result_entries_institution_len check (char_length(institution) between 1 and 60 and btrim(institution) <> ''),
  constraint result_entries_detail_len      check (detail is null or (char_length(detail) between 1 and 40 and btrim(detail) <> '')),
  constraint result_entries_year_chk        check (school_year is null or school_year between 2000 and 2100),
  constraint result_entries_year_before_chk check (not year_before or school_year is not null),
  constraint result_entries_name_chk        check (student_name = btrim(student_name) and char_length(student_name) between 1 and 20
                                                   and student_name !~ '[[:cntrl:]]'),
  constraint result_entries_origin_len      check (origin_school is null or (char_length(origin_school) between 1 and 20 and btrim(origin_school) <> '')),
  constraint result_entries_grade_chk       check (origin_grade is null or origin_grade between 1 and 6),
  constraint result_entries_memo_len        check (memo is null or char_length(memo) <= 300),
  constraint result_entries_batch_len       check (import_batch is null or char_length(import_batch) between 1 and 40)
);

create index result_entries_visible_idx on public.result_entries (is_visible, category);
create index result_entries_center_idx  on public.result_entries (center_id, is_visible);
create index result_entries_centers_gin on public.result_entries using gin (center_ids);

-- 값 검사(모든 접속): 실명 앞뒤 공백 지움, 보일 센터 중복 · 없는 센터 거절, 고친 시각.
-- 이름 순서: result_entries_check(c) → result_entries_guard(g, 9B). 같은 BEFORE 시점은 이름순.
-- security definer: 숨긴 센터도 있는지 볼 수 있게(centers RLS 와 무관하게). 오류 문구에 이름 · 값을 넣지 않는다.
create or replace function public.result_entries_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.student_name := btrim(new.student_name);
  if exists (select 1 from unnest(new.center_ids) c group by c having count(*) > 1) then
    raise exception '보일 센터에 같은 센터가 두 번 있습니다.' using errcode = '23514';
  end if;
  -- null 칸은 제약(result_entries_center_ids_chk)이 거절한다
  if exists (select 1 from unnest(new.center_ids) c where c is not null and not exists (select 1 from public.centers x where x.id = c)) then
    raise exception '보일 센터에 없는 센터가 있습니다.' using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end
$$;
create trigger result_entries_check before insert or update on public.result_entries
  for each row execute function public.result_entries_check();

-- 방문자 · 관리자 모두 처음에는 아무 권한 없음(Supabase 기본 권한 회수). 9B 가 칸 단위로 준다.
revoke all on public.result_entries from anon, authenticated;
revoke execute on function public.result_mask_name(text) from public, anon;
grant  execute on function public.result_mask_name(text) to authenticated;
revoke execute on function public.result_entries_check() from public, anon, authenticated;

commit;

-- 되돌림(9A): 줄이 있으면 먼저 센다 — select count(*) from public.result_entries;
--   begin;
--   drop table if exists public.result_entries;          -- 트리거 · 색인 · 제약도 함께 지워진다
--   drop function if exists public.result_entries_check();
--   drop function if exists public.result_mask_name(text);
--   commit;
--   (9B · 9C 를 먼저 되돌린다)


-- =====================================================================
-- 묶음 9B. RLS · 운영실 규칙 트리거 · 칸 단위 권한 · 실명 읽기 함수
-- =====================================================================
begin;
set local lock_timeout = '5s';

alter table public.result_entries enable row level security;
create policy "result_entries_read"  on public.result_entries for select
  using (is_visible or can_manage(center_id));
create policy "result_entries_write" on public.result_entries for all to authenticated
  using (can_manage(center_id)) with check (can_manage(center_id));

-- 운영실 규칙 + 공개 기록(reviewed_*). results_guard(묶음 F)와 같은 판정에 보일 센터 규칙 · 지우기 원장님만을 더했다.
create or replace function public.result_entries_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  api  boolean := current_user in ('anon', 'authenticated');
  -- "내용 그대로" 비교에서 빼는 칸(공개 · 기록 · 고친 시각 · 생성 칸)
  skip text[] := array['is_visible', 'updated_at', 'reviewed_at', 'reviewed_by', 'masked_name'];
begin
  if tg_op = 'DELETE' then
    if api and not public.is_owner() then
      raise exception '실적 줄은 총괄 관리자만 지울 수 있습니다. 숨기기를 쓰세요.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- 공개 기록: 화면이 보낸 값은 버리고, 공개 여부가 바뀔 때만 적는다
  if tg_op = 'INSERT' then
    new.reviewed_at := null; new.reviewed_by := null;
    if new.is_visible then new.reviewed_at := now(); new.reviewed_by := auth.uid(); end if;
  else
    new.reviewed_at := old.reviewed_at; new.reviewed_by := old.reviewed_by;
    if new.is_visible is distinct from old.is_visible then new.reviewed_at := now(); new.reviewed_by := auth.uid(); end if;
  end if;

  if not api or public.is_owner() then
    return new;
  end if;

  -- 운영실
  if tg_op = 'INSERT' then
    if new.is_visible then
      raise exception '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    if new.center_ids is distinct from array[new.center_id] then
      raise exception '센터 관리자는 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 총괄 관리자에게 요청하세요.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.center_id is distinct from old.center_id or new.center_ids is distinct from old.center_ids then
    raise exception '보일 센터는 총괄 관리자만 바꿀 수 있습니다.' using errcode = '42501';
  end if;
  if old.is_visible then
    if new.is_visible or (to_jsonb(old) - skip) is distinct from (to_jsonb(new) - skip) then
      raise exception '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif new.is_visible then
    raise exception '실적 공개는 총괄 관리자만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger result_entries_guard before insert or update or delete on public.result_entries
  for each row execute function public.result_entries_guard();
revoke execute on function public.result_entries_guard() from public, anon, authenticated;

-- 칸 단위 권한(표 전체 select 없음 → select * · 칸 없는 select · 행 전체 참조는 거절)
--   방문자(anon) 14칸. 실명 · 비고 · 가져온 묶음 · 넣은 센터 · 기록 칸 없음.
grant select (id, center_ids, category, institution, detail, school_year, year_before, masked_name,
              origin_school, origin_grade, is_priority, is_early, sort_key, is_visible)
  on public.result_entries to anon, authenticated;
--   관리자(authenticated)는 + 넣은 센터 · 고친 시각(목록 · 동시에 고치기 조건). 실명은 표에서 못 읽는다 — 아래 함수로.
grant select (center_id, updated_at) on public.result_entries to authenticated;
grant insert (id, center_id, center_ids, category, institution, detail, school_year, year_before, student_name,
              origin_school, origin_grade, is_priority, is_early, memo, sort_key, import_batch, is_visible)
  on public.result_entries to authenticated;
grant update (center_id, center_ids, category, institution, detail, school_year, year_before, student_name,
              origin_school, origin_grade, is_priority, is_early, memo, sort_key, import_batch, is_visible)
  on public.result_entries to authenticated;
grant delete on public.result_entries to authenticated;

-- 실명 · 비고 · 기록 읽기: 줄의 center_id 를 관리하는 사람(원장님 · 그 센터 운영실)에게만. 다른 줄은 빠진다(오류 아님).
--   p_ids 가 null 이면 볼 수 있는 줄 전부.
create or replace function public.result_entries_private(p_ids uuid[] default null)
returns table (id uuid, student_name text, memo text, import_batch text,
               created_at timestamptz, reviewed_at timestamptz, reviewed_by uuid)
language sql stable security definer set search_path = public as $$
  select e.id, e.student_name, e.memo, e.import_batch, e.created_at, e.reviewed_at, e.reviewed_by
    from public.result_entries e
   where public.can_manage(e.center_id)
     and (p_ids is null or e.id = any(p_ids))
$$;
revoke execute on function public.result_entries_private(uuid[]) from public, anon;
grant  execute on function public.result_entries_private(uuid[]) to authenticated;

commit;

-- 되돌림(9B):
--   begin;
--   drop function if exists public.result_entries_private(uuid[]);
--   revoke all on public.result_entries from anon, authenticated;
--   drop trigger if exists result_entries_guard on public.result_entries;
--   drop function if exists public.result_entries_guard();
--   drop policy if exists "result_entries_write" on public.result_entries;
--   drop policy if exists "result_entries_read" on public.result_entries;
--   alter table public.result_entries disable row level security;
--   commit;


-- =====================================================================
-- 묶음 9C. 합계 보기 result_entry_totals · 실적 설정 result_settings
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- 공개 줄 수. scope 'all' = 통합(한 줄 한 번), 센터 id = 그 센터가 center_ids 에 든 줄.
-- 다섯 구분을 모두 낸다(통합 메인 숫자판이 영재학교 · 과학고만 고르는 것은 화면 몫). 0 인 묶음은 줄이 없다.
create view public.result_entry_totals with (security_invoker = true) as
  select 'all'::text as scope, category, school_year, year_before, count(*)::int as n
    from public.result_entries
   where is_visible
   group by category, school_year, year_before
  union all
  select c.id, e.category, e.school_year, e.year_before, count(*)::int
    from public.result_entries e cross join lateral unnest(e.center_ids) as c(id)
   where e.is_visible
   group by c.id, e.category, e.school_year, e.year_before;
revoke all on public.result_entry_totals from anon, authenticated;
grant select on public.result_entry_totals to anon, authenticated;

-- 학년도 보기 설정. scope 'all' = 통합 /results/, 센터 id = 그 센터. 줄이 없으면 화면은 기본값(끔 = 역대 누적만).
create table public.result_settings (
  scope        text primary key,
  year_view    boolean not null default false,
  periods      text[] not null default '{}',                     -- 켰을 때 버튼: this_year · last_year · range
  current_year smallint,                                         -- "올해로 볼 학년도"
  range_from   smallint,                                         -- 기간 묶음 시작(끝 = current_year)
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users(id) on delete set null,
  constraint result_settings_periods_chk check (periods <@ array['this_year', 'last_year', 'range']::text[]
                                                and array_position(periods, null) is null),
  constraint result_settings_year_chk    check (current_year is null or current_year between 2000 and 2100),
  constraint result_settings_range_chk   check (range_from is null or (current_year is not null and range_from between 2000 and current_year)),
  constraint result_settings_range_need  check (not ('range' = any(periods)) or range_from is not null),
  constraint result_settings_year_need   check (not year_view or current_year is not null)
);

create or replace function public.result_settings_touch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.scope <> 'all' and not exists (select 1 from public.centers x where x.id = new.scope) then
    raise exception '설정 범위는 all 또는 센터 id 입니다.' using errcode = '23503';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end
$$;
create trigger result_settings_touch before insert or update on public.result_settings
  for each row execute function public.result_settings_touch();
revoke execute on function public.result_settings_touch() from public, anon, authenticated;

alter table public.result_settings enable row level security;
create policy "result_settings_read"  on public.result_settings for select using (true);
create policy "result_settings_write" on public.result_settings for all to authenticated
  using (is_owner()) with check (is_owner());

revoke all on public.result_settings from anon, authenticated;
grant select (scope, year_view, periods, current_year, range_from, updated_at) on public.result_settings to anon;
grant select, insert, update, delete on public.result_settings to authenticated;

commit;

-- 되돌림(9C):
--   begin;
--   drop table if exists public.result_settings;          -- 정책 · 트리거도 함께
--   drop function if exists public.result_settings_touch();
--   drop view if exists public.result_entry_totals;
--   commit;


-- =====================================================================
-- 적용 뒤 확인(읽기 전용)
-- =====================================================================
--   select relname, relkind, relrowsecurity, relacl from pg_class where relnamespace = 'public'::regnamespace and relname like 'result%' order by 1;
--   select attname, attacl from pg_attribute where attrelid = 'public.result_entries'::regclass and attacl is not null order by attnum;
--   select tablename, policyname, cmd, roles from pg_policies where tablename in ('result_entries', 'result_settings') order by 1, 2;
--   select tgname from pg_trigger where not tgisinternal and tgrelid in ('public.result_entries'::regclass, 'public.result_settings'::regclass) order by 1;
--   select proname, prosecdef, proacl from pg_proc where pronamespace = 'public'::regnamespace and proname like 'result%' order by 1;
--   select has_column_privilege('anon', 'public.result_entries', 'student_name', 'select');   -- false 여야 한다
--   Data API(anon key): result_entries?select=id,masked_name 200 · ?select=student_name 401(42501) · ?select=* 401 · rpc/result_entries_private 401
