-- =====================================================================
-- 묶음 TU — 센터별 교습비 표(center_tuition): 총괄 관리자가 관리자 화면 "교습비 안내"(/admin/tuition/)에서 고친다(총괄 지시 2026-12-25).
--
-- ** 운영 DB 적용됨 — 2026-12-25, 원장님 승인 뒤 총괄 적용. 적용 뒤 확인: 줄 수 시흥배곧 8 · 청라 6 · 김포한강 17 · 송도 32, 정책 3 · 트리거 2 켜짐. **
--    표가 없는 DB 에서는 방문자 화면 · 관리자 화면이 저장소의 값(src/data/tuition.json)을 그대로 보이고, 관리자 화면은 보기만 된다.
--   전제: schema.sql(centers · is_owner() · can_manage()) · audit-logs.sql(audit_log_write()). 다른 묶음은 있어도 없어도 된다.
--
-- 만드는 것
--   TU-1 표 center_tuition(센터마다 한 줄): 기준일 · 줄(차례대로 [과정 이름, 금액]) · 바로 앞 판(되돌리기용 한 판) · 고친 시각.
--        징수단위는 적지 않는다 — 모두 "월"이다(원장님 규칙). 기준일은 자료에 없으면 비운다.
--   TU-2 권한: 방문자 · 로그인한 계정 모두 표에서는 보이는 센터의 지금 값(center_id · as_of · rows)만 읽는다.
--        바로 앞 판 · 고친 시각은 함수 center_tuition_private(센터)로만 — 그 센터를 관리하는 사람(총괄 · 맡은 센터 관리자)에게만 준다. 승인 전 · 비활성 계정은 0줄.
--        넣기 · 고치기는 총괄 관리자만, 지우기는 아무도 못 한다. 바로 앞 판은 총괄도 직접 못 적고, 고친 시각은 트리거가 적는다.
--   TU-3 트리거 center_tuition_guard: 표 규칙(1~100줄 · 이름 60자 · 알파벳 대문자 · 금액 꼴 · 범위의 앞이 뒤보다 작음 · 이름과 금액이 똑같은 줄 없음)에
--        어긋나면 거절(22023). 화면이 읽은 고친 시각을 updated_at 에 실어 보내면 지금 것과 견줘, 다르면 거절(PT409 = HTTP 409 — 다른 곳에서 먼저 고침).
--        고치면 앞 값을 바로 앞 판에 옮긴다. 바뀐 것이 없으면 그대로 둔다.
--   TU-4 트리거 audit_center_tuition: 관리자가 넣거나 고치면 활동 기록 한 줄(고침 · 되돌림, 줄 수 · 더한 줄 · 뺀 줄 수).
--   TU-5 처음 값: 저장소의 네 센터 값(src/data/tuition.json) 그대로. 송도는 기준일이 없다. 이미 줄이 있는 센터는 건드리지 않는다.
-- 바꾸지 않는 것: 다른 표 · 정책 · 함수.
--
-- 사용법: SQL Editor 에 통째로 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다(관리자가 고친 값이 그대로).
-- 되돌리기: supabase/center-tuition-revert.sql
-- 시험: node --test supabase/tests/center-tuition-pglite.test.mjs
-- 적용 뒤 확인:
--   select center_id, as_of, jsonb_array_length(rows) as n from public.center_tuition order by center_id;
--     → baegot 2025-09-11 8 · cheongna 2024-07-01 6 · gimpo 2025-09-11 17 · songdo (빈 값) 32
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- TU-1 표
create table if not exists public.center_tuition (
  center_id  text primary key references public.centers (id) on delete cascade,
  as_of      date,                                -- 자료에 적힌 기준일(없으면 null — 화면에 적지 않는다)
  rows       jsonb not null,                      -- [["과정 이름","160,000"], ["과정 이름","200,000~220,000"], …] 보이는 차례
  prev_as_of date,                                -- 바로 앞 판(되돌리기용)
  prev_rows  jsonb,                               -- null = 아직 고친 적 없음
  updated_at timestamptz not null default now()
);
comment on table public.center_tuition is '센터별 교습비 등 안내(묶음 TU). 징수단위는 모두 월. 총괄 관리자만 고친다. 방문자 화면은 사이트를 새로 올릴 때 읽는다';

-- TU-2 권한
alter table public.center_tuition enable row level security;
revoke all on public.center_tuition from public, anon, authenticated;
grant select (center_id, as_of, rows) on public.center_tuition to anon, authenticated;
-- updated_at 고치기는 읽은 시각을 실어 보내는 데만 쓴다(적히는 값은 늘 트리거가 정한다)
grant insert (center_id, as_of, rows), update (as_of, rows, updated_at) on public.center_tuition to authenticated;

drop policy if exists "center_tuition_read" on public.center_tuition;
create policy "center_tuition_read" on public.center_tuition for select to anon, authenticated
  using (exists (select 1 from public.centers c where c.id = center_id and c.is_visible) or public.can_manage(center_id));
drop policy if exists "center_tuition_owner_insert" on public.center_tuition;
create policy "center_tuition_owner_insert" on public.center_tuition for insert to authenticated with check (public.is_owner());
drop policy if exists "center_tuition_owner_update" on public.center_tuition;
create policy "center_tuition_owner_update" on public.center_tuition for update to authenticated using (public.is_owner()) with check (public.is_owner());

-- 관리자 화면이 읽는 길: 바로 앞 판 · 고친 시각까지
create or replace function public.center_tuition_private(p_center text)
returns table (center_id text, as_of date, rows jsonb, prev_as_of date, prev_rows jsonb, updated_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $tu$
  select t.center_id, t.as_of, t.rows, t.prev_as_of, t.prev_rows, t.updated_at
    from public.center_tuition t
   where t.center_id = p_center and public.can_manage(t.center_id)
$tu$;
revoke all on function public.center_tuition_private(text) from public, anon, authenticated, service_role;
grant execute on function public.center_tuition_private(text) to authenticated;

-- TU-3 표 규칙 · 바로 앞 판
create or replace function public.center_tuition_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $tu$
declare
  v_row  jsonb;
  v_name text;
  v_fee  text;
  v_low  bigint;
  v_high bigint;
  v_n    int := 0;
begin
  if tg_op = 'UPDATE' and new.updated_at is distinct from old.updated_at then
    raise exception '그 사이 다른 곳에서 먼저 고쳤습니다.' using errcode = 'PT409';
  end if;
  if tg_op = 'UPDATE' and new.rows = old.rows and new.as_of is not distinct from old.as_of then
    return old;
  end if;
  if jsonb_typeof(new.rows) <> 'array' or jsonb_array_length(new.rows) not between 1 and 100 then
    raise exception '교습비 표는 1줄부터 100줄까지 넣을 수 있습니다.' using errcode = '22023';
  end if;
  for v_row in select value from jsonb_array_elements(new.rows) loop
    v_n := v_n + 1;
    if jsonb_typeof(v_row) <> 'array' or jsonb_array_length(v_row) <> 2
       or jsonb_typeof(v_row -> 0) <> 'string' or jsonb_typeof(v_row -> 1) <> 'string' then
      raise exception '%번째 줄의 꼴이 맞지 않습니다.', v_n using errcode = '22023';
    end if;
    v_name := v_row ->> 0;
    v_fee := v_row ->> 1;
    if v_name <> btrim(v_name) or char_length(v_name) not between 1 and 60 or v_name ~ '[a-z[:cntrl:]]' then
      raise exception '%번째 줄의 과정 이름을 확인하세요(60자까지, 알파벳은 대문자).', v_n using errcode = '22023';
    end if;
    if v_fee !~ '^[1-9][0-9]{0,2}(,[0-9]{3}){1,2}(~[1-9][0-9]{0,2}(,[0-9]{3}){1,2})?$' then
      raise exception '%번째 줄의 금액을 확인하세요(예: 160,000 또는 200,000~220,000).', v_n using errcode = '22023';
    end if;
    v_low := replace(split_part(v_fee, '~', 1), ',', '')::bigint;
    v_high := nullif(replace(split_part(v_fee, '~', 2), ',', ''), '')::bigint;
    if v_high is not null and v_low >= v_high then
      raise exception '%번째 줄의 금액 범위는 앞이 뒤보다 작아야 합니다.', v_n using errcode = '22023';
    end if;
  end loop;
  if (select count(distinct value) from jsonb_array_elements(new.rows)) <> v_n then
    raise exception '과정 이름과 금액이 똑같은 줄이 있습니다.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    new.center_id := old.center_id;
    new.prev_as_of := old.as_of;
    new.prev_rows := old.rows;
  else
    new.prev_as_of := null;
    new.prev_rows := null;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end
$tu$;
revoke all on function public.center_tuition_guard() from public, anon, authenticated;
drop trigger if exists center_tuition_guard on public.center_tuition;
create trigger center_tuition_guard before insert or update on public.center_tuition
  for each row execute function public.center_tuition_guard();

-- TU-4 활동 기록
create or replace function public.audit_center_tuition() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $tu$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_uid    uuid := auth.uid();
  v_center text;
  v_back   boolean := false;
  v_before jsonb := '[]'::jsonb;
  v_fields text[] := '{}';
  v_plus   int;
  v_minus  int;
begin
  -- 관리자 화면에서 한 일만(SQL Editor · 처음 값은 적지 않는다 — audit_row_change 와 같게)
  if coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '') <> 'authenticated'
     or not public.is_owner() then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if new.rows = old.rows and new.as_of is not distinct from old.as_of then
      return null;
    end if;
    v_before := old.rows;
    v_back := old.prev_rows is not null and new.rows = old.prev_rows and new.as_of is not distinct from old.prev_as_of;
    if new.as_of is distinct from old.as_of then
      v_fields := v_fields || 'as_of'::text;
    end if;
  end if;
  if new.rows <> v_before then
    v_fields := v_fields || 'rows'::text;
  end if;
  select count(*) into v_plus from jsonb_array_elements(new.rows) n where not v_before @> jsonb_build_array(n.value);
  select count(*) into v_minus from jsonb_array_elements(v_before) o where not new.rows @> jsonb_build_array(o.value);
  select c.name into v_center from public.centers c where c.id = new.center_id;
  perform public.audit_log_write(
    v_uid, 'center', case when v_back then 'tuition.revert' else 'tuition.update' end, 'center_tuition', new.center_id, new.center_id,
    format('교습비 %s: %s', case when v_back then '되돌림' else '고침' end, coalesce(v_center, new.center_id)),
    jsonb_build_object('fields', to_jsonb(v_fields), 'count', jsonb_array_length(new.rows), 'added', v_plus, 'removed', v_minus));
  return null;
end
$tu$;
revoke all on function public.audit_center_tuition() from public, anon, authenticated, service_role;
drop trigger if exists audit_center_tuition on public.center_tuition;
create trigger audit_center_tuition after insert or update on public.center_tuition
  for each row execute function public.audit_center_tuition();

-- TU-5 처음 값(저장소 src/data/tuition.json 그대로 — 시험이 글자까지 견준다)
insert into public.center_tuition (center_id, as_of, rows) values
  ('songdo', null, '[
    ["초등단과(수학)","160,000"],
    ["초등단과(수학)","170,000"],
    ["초등단과(수학)","360,000"],
    ["초등단과(과학)","160,000"],
    ["초등단과(과학)","170,000"],
    ["초등단과(과학)","360,000"],
    ["중등단과(수학)","160,000"],
    ["중등단과(수학)","300,000"],
    ["중등단과(수학)","380,000"],
    ["중등단과(수학)","480,000"],
    ["고등단과(수학)","380,000"],
    ["고등단과(수학)","220,000"],
    ["고등단과(수학)","320,000"],
    ["고등단과(과학)","420,000"],
    ["고등단과(과학)","320,000"],
    ["초등수학단과1","200,000"],
    ["초등수학단과2","190,000"],
    ["초등수학단과3","200,000"],
    ["중등수학단과1","200,000"],
    ["초등과학단과1","200,000"],
    ["초등과학단과2","190,000"],
    ["중등과학단과1","210,000"],
    ["중등과학단과2","200,000"],
    ["중등과학단과3","400,000"],
    ["단과초등수학GA","200,000~220,000"],
    ["단과초등수학GB","210,000~230,000"],
    ["단과초등과학WA","200,000~220,000"],
    ["단과초등과학WB","210,000~230,000"],
    ["단과중등과학C","210,000~230,000"],
    ["단과초등수학C1","150,000~170,000"],
    ["초등수학C2","260,000~280,000"],
    ["고등과학","250,000~270,000"]
  ]'),
  ('cheongna', '2024-07-01', '[
    ["중등교과 수학","480,000"],
    ["중등교과 과학","160,000"],
    ["중등 내신대비","260,000"],
    ["고등교과 수학","390,000"],
    ["고등교과 과학","170,000"],
    ["고등 내신대비","270,000"]
  ]'),
  ('baegot', '2025-09-11', '[
    ["초등수학A","180,000"],
    ["초등수학B","280,000"],
    ["초등과학A","170,000"],
    ["초등과학B","180,000"],
    ["초등과학C","190,000"],
    ["중등과학A","200,000"],
    ["중등수학A","310,000"],
    ["중등수학B","200,000"]
  ]'),
  ('gimpo', '2025-09-11', '[
    ["초등단과 수학","160,000"],
    ["초등단과 수학","170,000"],
    ["초등단과 수학","180,000"],
    ["초등단과 수학","190,000"],
    ["초등단과 수학","200,000"],
    ["초등단과 과학","160,000"],
    ["초등단과 과학","170,000"],
    ["초등단과 과학","180,000"],
    ["초등단과 과학","190,000"],
    ["초등단과 과학","200,000"],
    ["중등단과 수학","190,000"],
    ["중등단과 수학","300,000"],
    ["중등단과 과학","200,000"],
    ["중등단과 과학A","210,000"],
    ["중등단과 과학B","230,000"],
    ["중등단과 과학","300,000"],
    ["고등단과 과학","240,000"]
  ]')
on conflict (center_id) do nothing;

commit;
