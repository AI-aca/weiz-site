-- =====================================================================
-- 글 자동화 9단계(합격 실적 학생별 줄) 시험 — supabase/result-entries.sql 의 묶음 본문 3개(9A~9C) + 시험 부분.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표 · 줄 · 권한 · 함수).**
--   * 전체가 한 거래(begin)이고, 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 가짜 계정 3개(원장님 …a9 / 송도 운영실 …b9 / 청라 운영실 …c9, 이메일 @example.invalid)를 거래 안에서만 넣는다.
--   * 시험 도구(표 public._t9_result, 함수 public._t9_try · _t9_check)도 거래 안에서만 존재한다.
--   * 시험 줄의 이름 · 학교는 모두 지어낸 [가짜] 값이다. 실제 학생 자료를 쓰지 않는다.
--
-- 실행 대상: **result-entries.sql 을 아직 적용하지 않은 DB**(이 파일이 묶음 본문을 거래 안에서 적용한다).
--   이미 적용된 DB 에서는 create table 이 "이미 있음" 오류로 멈춘다 — 아무것도 바뀌지 않는다.
-- 실행: SQL Editor 에 붙여넣고 Run, 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/result-entries-test.sql
--   (이 CLI 는 여러 문장을 한 거래로 보내고 마지막 문장 결과만 돌려준다 — 그래서 결과를 예외 문구로 받는다)
-- 결과: 오류 문구 "RESULT_ENTRIES_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 기록: 2026-12-08 운영 DB(미적용)에서 143건 일치(rollback). 실행 전후 public 표 · 함수 · 정책 · 트리거 · 제약 수, 표 권한 목록 해시,
--       admins 줄 수 같음, 새 표 · 보기 · 함수 · 정책 · 시험 계정 0(읽기 전용 조회).
-- 번호: 1xx 송도 운영실 · 2xx 운영실 뒤 확인 · 3xx 청라 운영실(다른 센터) · 4xx 원장님 · 5xx 가림 · 합계 · 6xx 방문자 · 8xx 권한 목록
-- 본문은 result-entries.sql 의 begin 과 commit 사이를 그대로 옮긴 것이다(묶음 머리의 lock_timeout 줄 제외 — 아래 한 번).
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';
-- ---- 묶음 9A 본문 ----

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


-- ---- 묶음 9B 본문 ----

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
      raise exception '실적 줄은 원장님만 지울 수 있습니다. 숨기기를 쓰세요.' using errcode = '42501';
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
      raise exception '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    if new.center_ids is distinct from array[new.center_id] then
      raise exception '운영실은 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 원장님께 요청하세요.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.center_id is distinct from old.center_id or new.center_ids is distinct from old.center_ids then
    raise exception '보일 센터는 원장님만 바꿀 수 있습니다.' using errcode = '42501';
  end if;
  if old.is_visible then
    if new.is_visible or (to_jsonb(old) - skip) is distinct from (to_jsonb(new) - skip) then
      raise exception '공개 중인 실적은 원장님만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif new.is_visible then
    raise exception '실적 공개는 원장님만 할 수 있습니다.' using errcode = '42501';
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


-- ---- 묶음 9C 본문 ----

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


-- ===== 9단계 시험 부분(이 앞에 묶음 9A~9C 본문이 붙는다) =====
create table public._t9_result (seq int, label text, expected text, got text, detail text);
grant select, insert on public._t9_result to anon, authenticated;

-- 문장을 돌리고 결과(ok:줄 수 / fail:오류 코드 문구)와 오류 DETAIL · HINT 를 적는다(DETAIL 은 실명 새는지 보려고)
create function public._t9_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint; d text; h text;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._t9_result values (p_seq, p_label, p_expected, 'ok:' || n, null);
  exception when others then
    get stacked diagnostics d = pg_exception_detail, h = pg_exception_hint;
    insert into public._t9_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100),
                                          nullif(coalesce(d, '') || coalesce(h, ''), ''));
  end;
end $f$;
create function public._t9_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._t9_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null'), null) $f$;
grant execute on function public._t9_try(int, text, text, text) to anon, authenticated;
grant execute on function public._t9_check(int, text, boolean) to anon, authenticated;

-- 가짜 계정 3개(거래 안에서만): 원장님 …a9 / 송도 운영실 …b9 / 청라 운영실 …c9
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a9', 't9-owner@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b9', 't9-songdo@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000c9', 't9-cheongna@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000a9', '시험 원장', 'owner',   null),
  ('00000000-0000-4000-8000-0000000000b9', '시험 송도', 'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000000000c9', '시험 청라', 'manager', 'cheongna');

-- 시험 줄(시스템 권한). 이름 · 학교는 모두 지어낸 [가짜] 값.
--  e1 송도 → 송도·청라 영재학교 2027 공개   e2 송도 과학고 2026 공개      e3 송도 영재학교 2027 숨김
--  e4 청라 자사고 2026 공개                  e5 김포 → 김포·송도 영재교육원 연도 없음 공개(영문 이름, 앞뒤 공백)
--  e6 송도 경시대회 연도 없음 숨김           e7 송도 → 송도·김포·배곧 과학고 "2019 이전" 공개
insert into public.result_entries (id, center_id, center_ids, category, institution, detail, school_year, year_before,
                                   student_name, origin_school, origin_grade, is_priority, is_early, memo, import_batch, is_visible) values
  ('00000000-0000-4000-8000-0000000009e1', 'songdo',   '{songdo,cheongna}',      'gifted_school', '[가짜] 가람영재학교', null, 2027, false, '가나다',     '[가짜]가람중', 3, true,  false, '[가짜] 비고1', 't9', true),
  ('00000000-0000-4000-8000-0000000009e2', 'songdo',   '{songdo}',               'science_hs',    '[가짜] 나래과학고',   null, 2026, false, '가나다라',   '[가짜]나래중', 2, false, true,  null,           't9', true),
  ('00000000-0000-4000-8000-0000000009e3', 'songdo',   '{songdo}',               'gifted_school', '[가짜] 가람영재학교', null, 2027, false, '가나',       '[가짜]다솜중', 3, false, false, '[가짜] 비고3', 't9', false),
  ('00000000-0000-4000-8000-0000000009e4', 'cheongna', '{cheongna}',             'elite_hs',      '[가짜] 마루고',       null, 2026, false, '가',         '[가짜]마루중', 3, false, false, null,           't9', true),
  ('00000000-0000-4000-8000-0000000009e5', 'gimpo',    '{gimpo,songdo}',         'gifted_center', '[가짜] 바다영재원',   '[가짜] 수학', null, false, ' AB CD ', '[가짜]바다초', 5, false, false, null,         't9', true),
  ('00000000-0000-4000-8000-0000000009e6', 'songdo',   '{songdo}',               'contest',       '[가짜] KMC',          '[가짜] 대회', null, false, '라마바사아', '[가짜]사랑중', 1, false, false, null,         't9', false),
  ('00000000-0000-4000-8000-0000000009e7', 'songdo',   '{songdo,gimpo,baegot}',  'science_hs',    '[가짜] 나래과학고',   null, 2019, true,  '가나다',     '[가짜]아라중', 3, false, false, null,           't9', true);

-- ===== 이름 가림 · 값(시스템) =====
select public._t9_check(501, 'K 가림 3글자 가나다 → 가O다',             public.result_mask_name('가나다') = '가O다');
select public._t9_check(502, 'K 가림 4글자 가나다라 → 가OO라',          public.result_mask_name('가나다라') = '가OO라');
select public._t9_check(503, 'K 가림 2글자 가나 → 가O',                 public.result_mask_name('가나') = '가O');
select public._t9_check(504, 'K 가림 1글자 가 → O',                     public.result_mask_name('가') = 'O');
select public._t9_check(505, 'K 가림 5글자 라마바사아 → 라OOO아',        public.result_mask_name('라마바사아') = '라OOO아');
select public._t9_check(506, 'K 가림 영문 앞뒤 공백 " AB CD " → AOOOD',  public.result_mask_name(' AB CD ') = 'AOOOD');
select public._t9_check(507, 'K 생성 칸: 넣은 7줄의 가린 이름',
  (select string_agg(masked_name, ',' order by id) from public.result_entries where import_batch = 't9')
   = '가O다,가OO라,가O,O,AOOOD,라OOO아,가O다');
select public._t9_check(508, 'K 실명은 앞뒤 공백을 지워 저장',
  (select student_name = 'AB CD' from public.result_entries where id = '00000000-0000-4000-8000-0000000009e5'));
select public._t9_check(509, 'K 시스템 넣기 공개 줄: reviewed_at 적힘',
  (select bool_and((reviewed_at is not null) = is_visible) from public.result_entries where import_batch = 't9'));

-- ===== 방문자(anon) =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._t9_try(601, 'V 공개 칸 읽기(14칸)',                'ok:5', $q$select id, center_ids, category, institution, detail, school_year, year_before, masked_name, origin_school, origin_grade, is_priority, is_early, sort_key, is_visible from result_entries$q$);
select public._t9_try(602, 'V 실명 칸 읽기',                       'fail:42501', $q$select student_name from result_entries$q$);
select public._t9_try(603, 'V select *',                           'fail:42501', $q$select * from result_entries$q$);
select public._t9_try(604, 'V 실명으로 거르기(where)',              'fail:42501', $q$select id from result_entries where student_name = '가나다'$q$);
select public._t9_try(605, 'V 실명으로 정렬(order by)',             'fail:42501', $q$select id from result_entries order by student_name$q$);
select public._t9_try(606, 'V 행 전체(to_jsonb)',                   'fail:42501', $q$select to_jsonb(r) from result_entries r$q$);
select public._t9_try(607, 'V 실명 글자 수로 추측(length)',         'fail:42501', $q$select id from result_entries where length(student_name) > 0$q$);
select public._t9_try(608, 'V 비고 칸',                             'fail:42501', $q$select memo from result_entries$q$);
select public._t9_try(609, 'V 가져온 묶음 칸',                      'fail:42501', $q$select import_batch from result_entries$q$);
select public._t9_try(610, 'V 넣은 센터 칸',                        'fail:42501', $q$select center_id from result_entries$q$);
select public._t9_try(611, 'V 공개 기록 칸',                        'fail:42501', $q$select reviewed_by from result_entries$q$);
select public._t9_try(612, 'V 숨긴 줄은 0줄',                       'ok:0', $q$select id from result_entries where id in ('00000000-0000-4000-8000-0000000009e3', '00000000-0000-4000-8000-0000000009e6')$q$);
select public._t9_try(613, 'V 실명 함수 부르기',                    'fail:42501', $q$select * from public.result_entries_private()$q$);
select public._t9_try(614, 'V 실명 함수(번호 주고)',                 'fail:42501', $q$select * from public.result_entries_private(array['00000000-0000-4000-8000-0000000009e1']::uuid[])$q$);
select public._t9_try(615, 'V 가림 함수 부르기',                    'fail:42501', $q$select public.result_mask_name('x')$q$);
select public._t9_try(616, 'V 넣기',                                'fail:42501', $q$insert into result_entries (center_id, center_ids, category, institution, student_name) values ('songdo', '{songdo}', 'contest', 'x', 'x')$q$);
select public._t9_try(617, 'V 고치기',                              'fail:42501', $q$update result_entries set is_visible = false$q$);
select public._t9_try(618, 'V 지우기',                              'fail:42501', $q$delete from result_entries$q$);
select public._t9_try(619, 'V 합계 보기 읽기',                      'ok', $q$select scope, category, school_year, year_before, n from result_entry_totals$q$);
select public._t9_try(620, 'V 합계 보기 쓰기(묶음 보기라 쓸 수 없음)', 'fail:55000', $q$delete from result_entry_totals$q$);
select public._t9_try(621, 'V 설정 읽기',                           'ok:0', $q$select scope, year_view, periods, current_year, range_from, updated_at from result_settings$q$);
select public._t9_try(622, 'V 설정 쓴 사람 칸',                      'fail:42501', $q$select updated_by from result_settings$q$);
select public._t9_try(623, 'V 설정 쓰기',                           'fail:42501', $q$insert into result_settings (scope) values ('all')$q$);
select public._t9_try(624, 'V 실명 칸 통계(pg_stats) 0줄',           'ok:0', $q$select attname from pg_stats where schemaname = 'public' and tablename = 'result_entries' and attname in ('student_name', 'memo', 'import_batch')$q$);
-- 합계(방문자 눈): 겹친 줄 한 번 · 숨긴 줄 빠짐 · 센터별
select public._t9_check(520, 'T 통합: 공개 5줄(e1 두 센터에 걸쳐도 1)',  (select sum(n) = 5 from public.result_entry_totals where scope = 'all'));
select public._t9_check(521, 'T 통합 영재학교 2027 = 1(숨긴 e3 빠짐)',   (select n = 1 from public.result_entry_totals where scope = 'all' and category = 'gifted_school' and school_year = 2027));
select public._t9_check(522, 'T 송도 4(e1 · e2 · e5 · e7)',             (select sum(n) = 4 from public.result_entry_totals where scope = 'songdo'));
select public._t9_check(523, 'T 청라 2(e1 · e4)',                        (select sum(n) = 2 from public.result_entry_totals where scope = 'cheongna'));
select public._t9_check(524, 'T 김포 2(e5 · e7)',                        (select sum(n) = 2 from public.result_entry_totals where scope = 'gimpo'));
select public._t9_check(525, 'T 배곧 1(e7) · 산본 없음',                 (select sum(n) = 1 from public.result_entry_totals where scope = 'baegot')
                                                                        and not exists (select 1 from public.result_entry_totals where scope = 'sanbon'));
select public._t9_check(526, 'T 다섯 구분 묶음이 따로 나옴(통합 4구분 공개)', (select count(distinct category) = 4 from public.result_entry_totals where scope = 'all'));
select public._t9_check(527, 'T "이전" 묶음은 year_before 로 구분',      (select n = 1 from public.result_entry_totals where scope = 'all' and category = 'science_hs' and school_year = 2019 and year_before));
select public._t9_check(528, 'T 연도 없는 줄도 셈(영재교육원)',          (select n = 1 from public.result_entry_totals where scope = 'all' and category = 'gifted_center' and school_year is null));
reset role;

-- ===== 송도 운영실 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b9","role":"authenticated"}', true);
set local role authenticated;
select public._t9_try(101, 'M 숨긴 줄 넣기(자기 센터)',             'ok:1', $q$insert into result_entries (id, center_id, center_ids, category, institution, school_year, student_name, origin_school, origin_grade, memo) values ('00000000-0000-4000-8000-0000000009f1', 'songdo', '{songdo}', 'elite_hs', '[가짜] 마루고', 2027, '하나둘셋', '[가짜]가람중', 3, '[가짜] 운영실 비고')$q$);
select public._t9_try(102, 'M 공개로 넣기',                         'fail:42501', $q$insert into result_entries (center_id, center_ids, category, institution, student_name, is_visible) values ('songdo', '{songdo}', 'contest', 'x', '가나다', true)$q$);
select public._t9_try(103, 'M 보일 센터에 다른 센터 넣기',          'fail:42501', $q$insert into result_entries (center_id, center_ids, category, institution, student_name) values ('songdo', '{songdo,cheongna}', 'contest', 'x', '가나다')$q$);
select public._t9_try(104, 'M 다른 센터로 넣기',                     'fail:42501', $q$insert into result_entries (center_id, center_ids, category, institution, student_name) values ('cheongna', '{cheongna}', 'contest', 'x', '가나다')$q$);
select public._t9_try(105, 'M 가린 이름 직접 넣기',                  'fail:428C9', $q$insert into result_entries (center_id, center_ids, category, institution, student_name, masked_name) values ('songdo', '{songdo}', 'contest', 'x', '가나다', '가O다')$q$);
select public._t9_try(106, 'M 숨긴 자기 줄 고치기',                  'ok:1', $q$update result_entries set institution = '[가짜] 가람영재학교 본교', origin_grade = 2 where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(107, 'M 숨긴 줄 공개',                        'fail:42501', $q$update result_entries set is_visible = true where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(108, 'M 공개 줄 내용 고치기',                  'fail:42501', $q$update result_entries set institution = 'x' where id = '00000000-0000-4000-8000-0000000009e2'$q$);
select public._t9_try(109, 'M 공개 줄 실명 고치기',                  'fail:42501', $q$update result_entries set student_name = '가나다마' where id = '00000000-0000-4000-8000-0000000009e2'$q$);
select public._t9_try(110, 'M 공개 줄 숨기기',                      'ok:1', $q$update result_entries set is_visible = false where id = '00000000-0000-4000-8000-0000000009e2'$q$);
select public._t9_try(111, 'M 숨긴 자기 줄 지우기(원장님만)',        'fail:42501', $q$delete from result_entries where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(112, 'M 공개 줄 지우기',                      'fail:42501', $q$delete from result_entries where id = '00000000-0000-4000-8000-0000000009e1'$q$);
select public._t9_try(113, 'M 숨긴 자기 줄 보일 센터 늘리기',        'fail:42501', $q$update result_entries set center_ids = '{songdo,gimpo}' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(114, 'M 숨긴 자기 줄 다른 센터로 옮기기',      'fail:42501', $q$update result_entries set center_id = 'cheongna', center_ids = '{cheongna}' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(115, 'M 공개 기록 칸 쓰기(칸 권한 없음)',      'fail:42501', $q$update result_entries set reviewed_by = '00000000-0000-4000-8000-0000000000a9' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(116, 'M 표에서 실명 읽기(함수로만)',           'fail:42501', $q$select student_name from result_entries where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(117, 'M 표에서 비고 읽기',                     'fail:42501', $q$select memo from result_entries$q$);
select public._t9_try(118, 'M select *',                            'fail:42501', $q$select * from result_entries$q$);
select public._t9_try(119, 'M 관리자 칸 읽기(공개 + 자기 숨김)',     'ok:8', $q$select id, center_id, updated_at, masked_name, is_visible from result_entries$q$);
select public._t9_try(120, 'M 남의 센터 줄(김포 e5, 송도에 보임) 숨기기', 'ok:0', $q$update result_entries set is_visible = false where id = '00000000-0000-4000-8000-0000000009e5'$q$);
select public._t9_try(121, 'M 설정 쓰기',                           'fail:42501', $q$insert into result_settings (scope) values ('songdo')$q$);
select public._t9_try(122, 'M 빈 실명',                             'fail:23514', $q$insert into result_entries (center_id, center_ids, category, institution, student_name) values ('songdo', '{songdo}', 'contest', 'x', '   ')$q$);
select public._t9_try(123, 'M 학년 9(제약) — 오류에 실명 안 나옴',   'fail:23514', $q$insert into result_entries (center_id, center_ids, category, institution, student_name, origin_grade) values ('songdo', '{songdo}', 'contest', 'x', '비밀하나', 9)$q$);
select public._t9_try(124, 'M 실명 빼고 넣기(not null) — 오류에 값 안 나옴', 'fail:23502', $q$insert into result_entries (center_id, center_ids, category, institution, memo) values ('songdo', '{songdo}', 'contest', 'x', '비밀둘')$q$);
select public._t9_try(125, 'M 고친 시각 조건 맞으면 고침',           'ok:1', $q$update result_entries set sort_key = 3 where id = '00000000-0000-4000-8000-0000000009e3' and updated_at = (select updated_at from result_entries where id = '00000000-0000-4000-8000-0000000009e3')$q$);
select public._t9_try(126, 'M 고친 시각 조건 다르면 0줄',            'ok:0', $q$update result_entries set sort_key = 4 where id = '00000000-0000-4000-8000-0000000009e3' and updated_at = '2000-01-01T00:00:00Z'$q$);
select public._t9_check(130, 'M 실명 함수: 자기 센터 줄 6개(e1 e2 e3 e6 e7 + 101), 실명 보임',
  (select count(*) = 6 and bool_and(student_name is not null) from public.result_entries_private()));
select public._t9_check(131, 'M 실명 함수: 송도에 보이는 김포 줄 e5 는 빠짐',
  (select count(*) = 0 from public.result_entries_private(array['00000000-0000-4000-8000-0000000009e5']::uuid[])));
select public._t9_check(132, 'M 실명 함수: 101 실명 · 비고 그대로',
  (select student_name = '하나둘셋' and memo = '[가짜] 운영실 비고' from public.result_entries_private(array['00000000-0000-4000-8000-0000000009f1']::uuid[])));
reset role;
select public._t9_check(201, 'C 101: 가린 이름 하OO셋 · 숨김 · 기록 없음',
  (select masked_name = '하OO셋' and not is_visible and reviewed_at is null from public.result_entries where id = '00000000-0000-4000-8000-0000000009f1'));
select public._t9_check(202, 'C 106: 고친 값 · 고친 시각 바뀜',
  (select institution = '[가짜] 가람영재학교 본교' and origin_grade = 2 and updated_at >= created_at from public.result_entries where id = '00000000-0000-4000-8000-0000000009e3'));
select public._t9_check(203, 'C 110: 숨긴 e2 내용 그대로 · 숨긴 사람 송도 운영실',
  (select not is_visible and institution = '[가짜] 나래과학고' and student_name = '가나다라'
          and reviewed_by = '00000000-0000-4000-8000-0000000000b9' from public.result_entries where id = '00000000-0000-4000-8000-0000000009e2'));
select public._t9_check(204, 'C 111 · 112: 지우기 거절 뒤 줄 그대로',
  (select count(*) = 2 from public.result_entries where id in ('00000000-0000-4000-8000-0000000009e1', '00000000-0000-4000-8000-0000000009e3')));
select public._t9_check(205, 'C 120: 김포 e5 공개 그대로',
  (select is_visible from public.result_entries where id = '00000000-0000-4000-8000-0000000009e5'));

-- ===== 청라 운영실(다른 센터 — e1 은 송도가 넣고 청라에도 보이는 줄) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c9","role":"authenticated"}', true);
set local role authenticated;
select public._t9_try(301, 'O2 청라에 보이는 송도 줄 e1 방문자 칸 읽기', 'ok:1', $q$select id, center_ids, masked_name, origin_school from result_entries where id = '00000000-0000-4000-8000-0000000009e1'$q$);
select public._t9_try(302, 'O2 e1 실명 표에서 읽기',                'fail:42501', $q$select student_name from result_entries where id = '00000000-0000-4000-8000-0000000009e1'$q$);
select public._t9_try(303, 'O2 e1 실명으로 거르기',                  'fail:42501', $q$select id from result_entries where student_name like '가%'$q$);
select public._t9_try(304, 'O2 e1 숨기기',                          'ok:0', $q$update result_entries set is_visible = false where id = '00000000-0000-4000-8000-0000000009e1'$q$);
select public._t9_try(305, 'O2 e1 지우기',                          'ok:0', $q$delete from result_entries where id = '00000000-0000-4000-8000-0000000009e1'$q$);
select public._t9_try(306, 'O2 송도 숨긴 줄 e3 읽기',                'ok:0', $q$select id from result_entries where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(307, 'O2 e1 비고 읽기',                       'fail:42501', $q$select memo from result_entries where id = '00000000-0000-4000-8000-0000000009e1'$q$);
select public._t9_try(308, 'O2 자기 센터 숨긴 줄 넣기',             'ok:1', $q$insert into result_entries (id, center_id, center_ids, category, institution, student_name) values ('00000000-0000-4000-8000-0000000009f2', 'cheongna', '{cheongna}', 'gifted_center', '[가짜] 바다영재원', '나다라')$q$);
select public._t9_try(309, 'O2 송도 숨긴 줄 e3 고치기',              'ok:0', $q$update result_entries set memo = 'x' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_check(310, 'O2 실명 함수: e1 은 빠짐',
  (select count(*) = 0 from public.result_entries_private(array['00000000-0000-4000-8000-0000000009e1']::uuid[])));
select public._t9_check(311, 'O2 실명 함수: 청라 center_id 줄만(e4 · 308)',
  (select count(*) = 2 and bool_and(student_name in ('가', '나다라')) from public.result_entries_private()));
reset role;

-- ===== 원장님 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a9","role":"authenticated"}', true);
set local role authenticated;
select public._t9_try(401, 'A 숨긴 줄 공개(e3)',                    'ok:1', $q$update result_entries set is_visible = true where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(402, 'A 보일 센터 더하기(e3 → 송도·김포)',     'ok:1', $q$update result_entries set center_ids = '{songdo,gimpo}' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(403, 'A 실명 고치기(가림 다시 만듦)',          'ok:1', $q$update result_entries set student_name = '가나다라마바' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(404, 'A 지우기(e6)',                          'ok:1', $q$delete from result_entries where id = '00000000-0000-4000-8000-0000000009e6'$q$);
select public._t9_try(405, 'A 공개로 바로 넣기 · 여러 센터',         'ok:1', $q$insert into result_entries (id, center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('00000000-0000-4000-8000-0000000009f3', 'sanbon', '{sanbon,songdo}', 'contest', '[가짜] KMO', 2026, '바사', true)$q$);
select public._t9_try(406, 'A 여러 줄 한 번에 공개(101 · 308)',      'ok:2', $q$update result_entries set is_visible = true where id in ('00000000-0000-4000-8000-0000000009f1', '00000000-0000-4000-8000-0000000009f2')$q$);
select public._t9_try(407, 'A 표에서 실명 읽기(원장님도 함수로)',     'fail:42501', $q$select student_name from result_entries$q$);
select public._t9_try(408, 'A 가린 이름 직접 고치기',                'fail:428C9', $q$update result_entries set masked_name = '가O다' where id = '00000000-0000-4000-8000-0000000009e1'$q$);
select public._t9_try(409, 'A 보일 센터에 넣은 센터 빠짐',          'fail:23514', $q$update result_entries set center_ids = '{gimpo}' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(410, 'A 보일 센터 없는 센터',                 'fail:23503', $q$update result_entries set center_ids = '{songdo,nowhere}' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(411, 'A 보일 센터 중복',                      'fail:23514', $q$update result_entries set center_ids = '{songdo,songdo}' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(412, 'A 보일 센터 빈 목록',                   'fail:23514', $q$update result_entries set center_ids = '{}' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(413, 'A 보일 센터에 null',                    'fail:23514', $q$update result_entries set center_ids = array['songdo', null] where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(414, 'A 구분 코드 밖',                        'fail:23514', $q$update result_entries set category = 'olympiad' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(415, 'A "이전"인데 학년도 없음',               'fail:23514', $q$update result_entries set school_year = null, year_before = true where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(416, 'A 학년도 1999',                         'fail:23514', $q$update result_entries set school_year = 1999 where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(417, 'A 합격 학교 빈칸',                       'fail:23514', $q$update result_entries set institution = '  ' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(418, 'A 실명 21글자',                         'fail:23514', $q$update result_entries set student_name = repeat('가', 21) where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(419, 'A 실명에 줄바꿈',                       'fail:23514', $q$update result_entries set student_name = E'가나\n다' where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(420, 'A 비고 301자',                          'fail:23514', $q$update result_entries set memo = repeat('x', 301) where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(421, 'A 출신 학교 21자',                      'fail:23514', $q$update result_entries set origin_school = repeat('x', 21) where id = '00000000-0000-4000-8000-0000000009e3'$q$);
select public._t9_try(422, 'A 설정 통합 넣기',                       'ok:1', $q$insert into result_settings (scope, year_view, periods, current_year, range_from) values ('all', true, '{this_year,range}', 2027, 2024)$q$);
select public._t9_try(423, 'A 설정 센터 넣기(끔)',                   'ok:1', $q$insert into result_settings (scope) values ('songdo')$q$);
select public._t9_try(424, 'A 설정 없는 범위',                       'fail:23503', $q$insert into result_settings (scope) values ('nowhere')$q$);
select public._t9_try(425, 'A 설정 버튼 코드 밖',                    'fail:23514', $q$insert into result_settings (scope, periods) values ('gimpo', '{all_time}')$q$);
select public._t9_try(426, 'A 설정 기간 묶음인데 시작 없음',          'fail:23514', $q$insert into result_settings (scope, year_view, periods, current_year) values ('gimpo', true, '{range}', 2027)$q$);
select public._t9_try(427, 'A 설정 켰는데 올해 학년도 없음',          'fail:23514', $q$insert into result_settings (scope, year_view) values ('gimpo', true)$q$);
select public._t9_try(428, 'A 설정 시작이 올해보다 뒤',               'fail:23514', $q$insert into result_settings (scope, year_view, periods, current_year, range_from) values ('gimpo', true, '{range}', 2025, 2026)$q$);
select public._t9_try(429, 'A 설정 고치기',                         'ok:1', $q$update result_settings set year_view = false, periods = '{}' where scope = 'all'$q$);
select public._t9_try(430, 'A 설정 지우기',                         'ok:1', $q$delete from result_settings where scope = 'songdo'$q$);
select public._t9_check(440, 'A 실명 함수: 남은 줄 전부(e6 지움 → 9줄)',
  (select count(*) = 9 and bool_and(student_name is not null) from public.result_entries_private()));
reset role;
select public._t9_check(450, 'C 401 · 403: e3 공개 · 공개한 사람 원장님 · 가린 이름 가OOOO바',
  (select is_visible and reviewed_by = '00000000-0000-4000-8000-0000000000a9' and masked_name = '가OOOO바' and center_ids = '{songdo,gimpo}'
     from public.result_entries where id = '00000000-0000-4000-8000-0000000009e3'));
select public._t9_check(451, 'C 404: e6 지워짐',
  (select count(*) = 0 from public.result_entries where id = '00000000-0000-4000-8000-0000000009e6'));
select public._t9_check(452, 'C 429: 설정 쓴 사람 · 시각 트리거가 적음',
  (select updated_by = '00000000-0000-4000-8000-0000000000a9' and not year_view from public.result_settings where scope = 'all'));

-- ===== 방문자 2(바뀐 뒤 합계 · 설정) =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
-- 공개 줄: e1 e3 e4 e5 e7 f1 f2 f3 = 8 (e2 숨김, e6 지움)
select public._t9_check(530, 'T2 통합 8줄',                               (select sum(n) = 8 from public.result_entry_totals where scope = 'all'));
select public._t9_check(531, 'T2 통합 영재학교 2027 = 2(e1 · e3)',         (select n = 2 from public.result_entry_totals where scope = 'all' and category = 'gifted_school' and school_year = 2027));
select public._t9_check(532, 'T2 통합 과학고 2026 없음(e2 숨김)',          not exists (select 1 from public.result_entry_totals where scope = 'all' and category = 'science_hs' and school_year = 2026));
select public._t9_check(533, 'T2 송도 6(e1 e3 e5 e7 f1 f3)',               (select sum(n) = 6 from public.result_entry_totals where scope = 'songdo'));
select public._t9_check(534, 'T2 김포 3(e3 e5 e7)',                       (select sum(n) = 3 from public.result_entry_totals where scope = 'gimpo'));
select public._t9_check(535, 'T2 청라 3(e1 e4 f2) · 산본 1(f3)',          (select sum(n) = 3 from public.result_entry_totals where scope = 'cheongna')
                                                                         and (select sum(n) = 1 from public.result_entry_totals where scope = 'sanbon'));
select public._t9_check(536, 'T2 통합 = 줄 수, 센터 합 > 통합(겹침 한 번)',
  (select sum(n) from public.result_entry_totals where scope = 'all') = 8
  and (select sum(n) from public.result_entry_totals where scope <> 'all') = 14);
select public._t9_try(625, 'V2 설정 읽기(통합 1줄)',                 'ok:1', $q$select scope, year_view, periods, current_year, range_from from result_settings$q$);
select public._t9_try(626, 'V2 공개 칸 읽기 8줄',                    'ok:8', $q$select id, masked_name from result_entries$q$);
reset role;

-- ===== 권한 목록(시스템, 읽기) =====
select public._t9_check(801, 'P anon 실명 · 비고 · 묶음 · 넣은 센터 · 기록 칸 권한 없음',
  not (has_column_privilege('anon', 'public.result_entries', 'student_name', 'select')
       or has_column_privilege('anon', 'public.result_entries', 'memo', 'select')
       or has_column_privilege('anon', 'public.result_entries', 'import_batch', 'select')
       or has_column_privilege('anon', 'public.result_entries', 'center_id', 'select')
       or has_column_privilege('anon', 'public.result_entries', 'reviewed_by', 'select')
       or has_column_privilege('anon', 'public.result_entries', 'created_at', 'select')));
select public._t9_check(802, 'P anon 읽을 수 있는 칸은 정확히 14칸',
  (select count(*) = 14 from pg_attribute a where a.attrelid = 'public.result_entries'::regclass and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('anon', 'public.result_entries', a.attname, 'select')));
select public._t9_check(803, 'P authenticated 실명 · 비고 표 읽기 권한 없음',
  not (has_column_privilege('authenticated', 'public.result_entries', 'student_name', 'select')
       or has_column_privilege('authenticated', 'public.result_entries', 'memo', 'select')));
select public._t9_check(804, 'P anon 표 쓰기 · TRUNCATE 없음, authenticated TRUNCATE 없음',
  not (has_table_privilege('anon', 'public.result_entries', 'insert') or has_table_privilege('anon', 'public.result_entries', 'update')
       or has_table_privilege('anon', 'public.result_entries', 'delete') or has_table_privilege('anon', 'public.result_entries', 'truncate')
       or has_table_privilege('authenticated', 'public.result_entries', 'truncate')
       or has_table_privilege('anon', 'public.result_entry_totals', 'insert') or has_table_privilege('anon', 'public.result_settings', 'insert')));
select public._t9_check(805, 'P 실명 함수: anon 실행 불가 · authenticated 가능 · security definer',
  not has_function_privilege('anon', 'public.result_entries_private(uuid[])', 'execute')
  and has_function_privilege('authenticated', 'public.result_entries_private(uuid[])', 'execute')
  and (select prosecdef from pg_proc where oid = 'public.result_entries_private(uuid[])'::regprocedure));
select public._t9_check(806, 'P 합계 보기 칸: scope · category · school_year · year_before · n 뿐',
  (select string_agg(attname, ',' order by attnum) = 'scope,category,school_year,year_before,n'
     from pg_attribute where attrelid = 'public.result_entry_totals'::regclass and attnum > 0));
select public._t9_check(807, 'P 합계 보기 security_invoker',
  (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'public.result_entry_totals'::regclass));
select public._t9_check(808, 'P anon 이 실행할 수 있는 새 함수 없음(result% 함수)',
  not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'result%'
                and proname <> 'results_guard' and has_function_privilege('anon', oid, 'execute')));
select public._t9_check(809, 'P anon 설정 쓴 사람 칸 권한 없음',
  not has_column_privilege('anon', 'public.result_settings', 'updated_by', 'select'));
select public._t9_check(810, 'P 정책 4개 · 두 표 RLS 켜짐',
  (select count(*) = 4 from pg_policies where tablename in ('result_entries', 'result_settings'))
  and (select bool_and(relrowsecurity) from pg_class where oid in ('public.result_entries'::regclass, 'public.result_settings'::regclass)));
-- 통계로 새는 길: ANALYZE 뒤 시스템은 실명 칸 통계가 있지만 anon(624)은 0줄이었다 — 지금 시스템 쪽이 있는지 확인
analyze public.result_entries;
set local role anon;
select public._t9_try(627, 'V3 ANALYZE 뒤 실명 칸 통계(pg_stats) 0줄', 'ok:0', $q$select attname from pg_stats where schemaname = 'public' and tablename = 'result_entries' and attname = 'student_name'$q$);
reset role;
select public._t9_check(811, 'P (대조) 시스템은 ANALYZE 뒤 실명 칸 통계가 보임',
  exists (select 1 from pg_stats where schemaname = 'public' and tablename = 'result_entries' and attname = 'student_name'));
select public._t9_check(812, 'P 오류 문구 · DETAIL · HINT 어디에도 시험 실명이 없음',
  not exists (select 1 from public._t9_result
               where coalesce(got, '') || coalesce(detail, '') ~ '(가나다|가나|하나둘셋|비밀하나|비밀둘|AB CD|라마바사아|나다라|바사)'
                 and label not like 'K %'));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._t9_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 90), E'\n' order by seq)
    into x, r
    from public._t9_result where not (got = expected or got like expected || ':%' or got like expected || ' %');
  raise exception E'RESULT_ENTRIES_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
