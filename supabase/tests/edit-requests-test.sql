-- =====================================================================
-- 묶음 ER(공개된 글의 수정 요청) 시험 — supabase/edit-requests.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(표 · 칸 · 함수 · 줄 · 권한 · 활동 로그).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 ER 도 이 거래 안에서만 적용한다(두 번 — 다시 실행해도 같은지). 본문은 supabase/edit-requests.sql 의 "묶음 ER 본문",
--     되돌림은 supabase/edit-requests-revert.sql 의 "되돌림 ER 본문"과 글자 그대로 같다(supabase/tests/edit-requests-pglite.test.mjs 가 확인).
--   * 가짜 계정 5개(이메일 @example.invalid, id …00005e0001~5e0005), 가짜 글 8개(번호 95000001~95000008, [가짜] 표시) · 일정 1개,
--     시험 도구(표 public._er_result, 함수 public._er_try · _er_check)는 거래 안에서만 존재한다.
-- 실행 대상: 묶음 AL(audit-logs.sql) · GA(google-auth.sql) · 5G(event-notice-update.sql)가 적용된 DB. 운영 DB 와 PGlite(schema.sql 위) 모두 같은 수.
-- 실행(승인 뒤에만 — edit-requests.sql 머리말 적용 차례 1):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/edit-requests-test.sql
-- 결과: 오류 문구 "EDIT_REQUESTS_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 표 · 권한 · 2xx 보내기(센터 · 상태 · 같은 값 · 동시에) · 3xx 돌려보내기 · 다시 보내기 · 거두기 · 4xx 반영(글 · 설명회 짝 · 그 사이 총괄 고침 · 내린 글) ·
--       5xx 활동 로그 · 9xx 되돌림 · 다시 적용
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._er_result (seq int, label text, expected text, got text);
grant select, insert on public._er_result to anon, authenticated, service_role;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>' 를 남긴다
create function public._er_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._er_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._er_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate);
  end;
end $f$;
create function public._er_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._er_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._er_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._er_check(int, text, boolean) to anon, authenticated, service_role;

-- ===== 시험 계정 · 글 · 일정(거래 안에서만) =====
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000005e0001', 'er-owner@example.invalid'),
  ('00000000-0000-4000-8000-0000005e0002', 'er-songdo@example.invalid'),
  ('00000000-0000-4000-8000-0000005e0003', 'er-cheongna@example.invalid'),
  ('00000000-0000-4000-8000-0000005e0004', 'er-off@example.invalid'),
  ('00000000-0000-4000-8000-0000005e0005', 'er-nobody@example.invalid');
insert into public.admins (id, name, role, center_id, is_active) values
  ('00000000-0000-4000-8000-0000005e0001', '[가짜]총괄', 'owner', null, true),
  ('00000000-0000-4000-8000-0000005e0002', '[가짜]송도', 'manager', 'songdo', true),
  ('00000000-0000-4000-8000-0000005e0003', '[가짜]청라', 'manager', 'cheongna', true),
  ('00000000-0000-4000-8000-0000005e0004', '[가짜]꺼진총괄', 'owner', null, false);
insert into public.events (id, center_id, kind, title, event_at, location, capacity, status) values
  ('00000000-0000-4000-8000-0000005ee001', 'songdo', 'briefing', '[가짜]송도 설명회', '2027-03-02 10:00+09', '[가짜]3층', 20, 'published');
-- P1 송도 공지(공개) · P2 송도 센터 이야기(공개, 사진 1) · P3 송도 공지(임시저장) · P4 청라 공지(공개) · P5 통합 공지(공개)
-- P6 송도 설명회 안내 글(공개, 일정 E1 짝) · P7 송도 공지(공개 — 같은 값 보내기) · P8 송도 공지(공개 — 반영 전에 내림 · 지움)
insert into public.posts (id, type, center_id, category, title, summary, body, images, status, published_at, template, event_id) overriding system value values
  (95000001, 'notice', 'songdo', null, '[가짜]송도 공지', '[가짜]요약', '[가짜]본문 하나', '[]', 'published', now(), null, null),
  (95000002, 'story', 'songdo', '센터 이모저모', '[가짜]송도 이야기', null, '[가짜]이야기 본문', '[{"url":"https://example.invalid/a.webp","alt":"[가짜]"}]', 'published', now(), null, null),
  (95000003, 'notice', 'songdo', null, '[가짜]송도 임시', null, '[가짜]임시 본문', '[]', 'draft', null, null, null),
  (95000004, 'notice', 'cheongna', null, '[가짜]청라 공지', null, '[가짜]청라 본문', '[]', 'published', now(), null, null),
  (95000005, 'notice', null, null, '[가짜]통합 공지', null, '[가짜]통합 본문', '[]', 'published', now(), null, null),
  (95000006, 'notice', 'songdo', null, '[가짜]송도 설명회', null, '[가짜]설명회 본문', '[]', 'published', now(), 'event_notice', '00000000-0000-4000-8000-0000005ee001'),
  (95000007, 'notice', 'songdo', null, '[가짜]같은 값', null, '[가짜]같은 본문', '[]', 'published', now(), null, null),
  (95000008, 'notice', 'songdo', null, '[가짜]내릴 글', null, '[가짜]내릴 본문', '[]', 'published', now(), null, null);

-- ===== 묶음 ER 적용(거래 안에서만 — 두 번: 다시 실행해도 같은지) =====
-- ---- 묶음 ER 본문 시작 ----
-- ER-1 표
create table if not exists public.post_edit_requests (
  post_id         bigint primary key references public.posts(id) on delete cascade,   -- 글 하나에 요청 하나. 글을 지우면 요청도 사라진다
  status          text not null default 'open',            -- open 수정 요청 중 / returned 돌려보냄
  post_values     jsonb not null default '{}'::jsonb,      -- 바꿀 글 칸(공개 글과 다른 칸만)
  event_values    jsonb,                                   -- 바꿀 일정 칸(설명회·간담회 안내 글만, 없으면 null)
  base_updated_at timestamptz,                             -- 요청할 때 읽은 공개 글의 고친 시각(그 뒤 총괄이 고쳤는지 화면이 알린다)
  requested_by    uuid references auth.users(id) on delete set null,
  requested_at    timestamptz not null default now(),
  return_reason   text,                                    -- 돌려보낸 사유(돌려보냄일 때만)
  reviewed_by     uuid references auth.users(id) on delete set null,
  reviewed_at     timestamptz,
  updated_at      timestamptz not null default now(),      -- 동시에 누르기 조건
  constraint post_edit_requests_status_chk check (status in ('open', 'returned')),
  constraint post_edit_requests_post_chk   check (jsonb_typeof(post_values) = 'object' and octet_length(post_values::text) <= 400000),
  constraint post_edit_requests_event_chk  check (event_values is null or (jsonb_typeof(event_values) = 'object' and octet_length(event_values::text) <= 20000)),
  constraint post_edit_requests_reason_chk check (
    (status = 'returned') = (return_reason is not null)
    and (return_reason is null or char_length(return_reason) between 1 and 300)
  )
);
create index if not exists post_edit_requests_list_idx on public.post_edit_requests (status, requested_at);

-- ER-2 RLS · 권한
alter table public.post_edit_requests enable row level security;
drop policy if exists "post_edit_requests_read" on public.post_edit_requests;
create policy "post_edit_requests_read" on public.post_edit_requests for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)));
revoke all on public.post_edit_requests from public, anon, authenticated, service_role;
grant select on public.post_edit_requests to authenticated;

-- ER-3 보조: 보낸 글 칸 가운데 공개 글(p_cur = to_jsonb(posts 줄))과 다른 칸만, 반영 때와 같은 꼴로 고쳐 돌려준다(event_notice_update 5G 와 같은 규칙)
create or replace function public.post_edit_post_changes(p_vals jsonb, p_cur jsonb) returns jsonb
language sql immutable security definer set search_path = public, pg_temp as $c$
  select coalesce(jsonb_object_agg(x.k, x.v), '{}'::jsonb)
    from (
      select k, case
          when k in ('category', 'summary', 'cover_url') then coalesce(to_jsonb(nullif(p_vals ->> k, '')), 'null'::jsonb)
          when k = 'title' then coalesce(to_jsonb(p_vals ->> k), 'null'::jsonb)
          when k = 'body' then to_jsonb(coalesce(p_vals ->> k, ''))
          when k in ('images', 'attachments') then coalesce(nullif(p_vals -> k, 'null'::jsonb), '[]'::jsonb)
          when k in ('pinned', 'consent_confirmed') then to_jsonb(coalesce((p_vals ->> k)::boolean, false))
          else p_vals -> k   -- template_data(null 이면 JSON null)
        end as v
        from jsonb_object_keys(coalesce(p_vals, '{}'::jsonb)) as k
       where k in ('category', 'title', 'summary', 'body', 'cover_url', 'images', 'attachments', 'pinned', 'consent_confirmed', 'template_data')
    ) x
   where x.v is distinct from coalesce(p_cur -> x.k, 'null'::jsonb)
$c$;
-- 보낸 일정 칸 가운데 지금 일정(p_cur = to_jsonb(events 줄))과 다른 칸만(값은 보낸 그대로 — event_notice_update 가 같은 규칙으로 받는다)
create or replace function public.post_edit_event_changes(p_vals jsonb, p_cur jsonb) returns jsonb
language sql immutable security definer set search_path = public, pg_temp as $c$
  select coalesce(jsonb_object_agg(k, p_vals -> k), '{}'::jsonb)
    from jsonb_object_keys(coalesce(p_vals, '{}'::jsonb)) as k
   where k in ('kind', 'title', 'event_at', 'ends_at', 'apply_until', 'location', 'target', 'target_grades', 'enrolled_only', 'capacity', 'body')
     and case
       when k in ('event_at', 'ends_at', 'apply_until') then nullif(p_vals ->> k, '')::timestamptz is distinct from (p_cur ->> k)::timestamptz
       when k in ('location', 'target', 'body') then nullif(p_vals ->> k, '') is distinct from (p_cur ->> k)
       when k = 'capacity' then nullif(p_vals ->> k, '')::int is distinct from (p_cur ->> k)::int
       when k = 'target_grades' then coalesce(nullif(p_vals -> k, 'null'::jsonb), '[]'::jsonb) is distinct from coalesce(p_cur -> k, '[]'::jsonb)
       when k = 'enrolled_only' then coalesce((p_vals ->> k)::boolean, false) is distinct from coalesce((p_cur ->> k)::boolean, false)
       else (p_vals ->> k) is distinct from (p_cur ->> k)   -- kind · title
     end
$c$;
revoke all on function public.post_edit_post_changes(jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.post_edit_event_changes(jsonb, jsonb) from public, anon, authenticated, service_role;

-- 보내기 · 다시 보내기
create or replace function public.post_edit_request_submit(
  p_post bigint, p_post_values jsonb, p_event_values jsonb default null,
  p_base_updated_at timestamptz default null, p_request_updated_at timestamptz default null)
returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $s$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  v_ev   jsonb;
  v_pv   jsonb;
  v_evv  jsonb;
  v_req  public.post_edit_requests%rowtype;
  v_at   timestamptz;
  v_kind text;
begin
  if v_uid is null then
    raise exception '로그인한 관리자만 수정 요청을 보낼 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post for update;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  if not public.can_manage(v_post ->> 'center_id') then
    raise exception '이 글에 수정 요청을 보낼 권한이 없습니다.' using errcode = '42501';
  end if;
  if v_post ->> 'status' <> 'published' then
    raise exception '공개 중인 글에만 수정 요청을 보냅니다. 공개 전 글은 바로 고치세요.' using errcode = '55000';
  end if;
  if p_base_updated_at is not null and (v_post ->> 'updated_at')::timestamptz is distinct from p_base_updated_at then
    raise exception '다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if p_post_values is not null and jsonb_typeof(p_post_values) <> 'object'
     or p_event_values is not null and jsonb_typeof(p_event_values) <> 'object' then
    raise exception '보낸 값의 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  v_pv := public.post_edit_post_changes(p_post_values, v_post);
  if (v_pv ? 'images' and jsonb_typeof(v_pv -> 'images') <> 'array')
     or (v_pv ? 'attachments' and jsonb_typeof(v_pv -> 'attachments') <> 'array')
     or (v_pv ? 'template_data' and jsonb_typeof(v_pv -> 'template_data') not in ('object', 'null'))
     or (v_pv ? 'title' and coalesce(char_length(v_pv ->> 'title'), 0) not between 1 and 200) then
    raise exception '보낸 값의 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  if v_post ->> 'template' = 'event_notice' then
    select to_jsonb(e) into v_ev from public.events e where e.id = (v_post ->> 'event_id')::uuid;
    v_evv := nullif(public.post_edit_event_changes(p_event_values, coalesce(v_ev, '{}'::jsonb)), '{}'::jsonb);
  elsif coalesce(p_event_values, '{}'::jsonb) <> '{}'::jsonb then
    raise exception '일정 칸은 설명회·간담회 안내 글에만 있습니다.' using errcode = '22023';
  end if;
  if v_pv = '{}'::jsonb and v_evv is null then
    raise exception '바뀐 내용이 없습니다. 고친 뒤 보내세요.' using errcode = '22023';
  end if;

  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if found then
    -- 글 하나에 요청 하나: 이미 있는 요청을 모르고 보내면(다른 기기 · 다른 관리자) 덮어쓰지 않는다
    if p_request_updated_at is null or v_req.updated_at is distinct from p_request_updated_at then
      raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    update public.post_edit_requests
       set status = 'open', post_values = v_pv, event_values = v_evv, base_updated_at = (v_post ->> 'updated_at')::timestamptz,
           requested_by = v_uid, requested_at = now(), return_reason = null, reviewed_by = null, reviewed_at = null, updated_at = now()
     where post_id = p_post
     returning updated_at into v_at;
  else
    if p_request_updated_at is not null then
      raise exception '수정 요청이 이미 반영되었거나 거둬졌습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    insert into public.post_edit_requests (post_id, status, post_values, event_values, base_updated_at, requested_by)
    values (p_post, 'open', v_pv, v_evv, (v_post ->> 'updated_at')::timestamptz, v_uid)
    returning updated_at into v_at;
  end if;

  v_kind := case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_request', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청: %s', v_kind, left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type',
      'fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(v_pv) k), '[]'::jsonb),
      'event_fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(coalesce(v_evv, '{}'::jsonb)) k), '[]'::jsonb)),
    null, null);
  return v_at;
end
$s$;

-- 거두기(요청한 센터의 관리자 · 총괄)
create or replace function public.post_edit_request_withdraw(p_post bigint, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $w$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  n int;
begin
  if v_uid is null then
    raise exception '로그인한 관리자만 수정 요청을 거둘 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  if not public.can_manage(v_post ->> 'center_id') then
    raise exception '이 글의 수정 요청을 거둘 권한이 없습니다.' using errcode = '42501';
  end if;
  delete from public.post_edit_requests
   where post_id = p_post and (p_request_updated_at is null or updated_at = p_request_updated_at);
  get diagnostics n = row_count;
  if n = 0 then
    if exists (select 1 from public.post_edit_requests where post_id = p_post) then
      raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 거두지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    raise exception '거둘 수정 요청이 없습니다. 이미 반영되었거나 거둬졌습니다.' using errcode = 'P0002';
  end if;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_withdraw', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 거둠: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type'), null, null);
end
$w$;

-- 돌려보내기(총괄만, 사유 한 줄)
create or replace function public.post_edit_request_return(p_post bigint, p_reason text, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $r$
declare
  v_uid    uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_post   jsonb;
  v_req    public.post_edit_requests%rowtype;
begin
  if not public.is_owner() then
    raise exception '수정 요청은 총괄 관리자만 돌려보낼 수 있습니다.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
  end if;
  if char_length(v_reason) > 300 then
    raise exception '돌려보낸 사유는 300자까지 적을 수 있습니다.' using errcode = '23514';
  end if;
  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if not found then
    raise exception '돌려보낼 수정 요청이 없습니다. 거둬졌거나 이미 반영되었습니다.' using errcode = 'P0002';
  end if;
  if p_request_updated_at is not null and v_req.updated_at is distinct from p_request_updated_at then
    raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 돌려보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if v_req.status <> 'open' then
    raise exception '이미 돌려보낸 수정 요청입니다.' using errcode = '55000';
  end if;
  update public.post_edit_requests
     set status = 'returned', return_reason = v_reason, reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
   where post_id = p_post;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_return', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 돌려보냄: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type'), null, null);
end
$r$;

-- 반영(총괄만): 요청한 칸만 공개 글(과 짝 일정)에 넣고 요청 줄을 지운다. 실패하면 거래 전체가 취소된다(글 · 일정 · 요청 모두 그대로).
create or replace function public.post_edit_request_apply(p_post bigint, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $a$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  v_req  public.post_edit_requests%rowtype;
  p      jsonb;
begin
  if not public.is_owner() then
    raise exception '수정 요청은 총괄 관리자만 반영할 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(x) into v_post from public.posts x where x.id = p_post for update;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if not found then
    raise exception '반영할 수정 요청이 없습니다. 거둬졌거나 이미 반영되었습니다.' using errcode = 'P0002';
  end if;
  if p_request_updated_at is not null and v_req.updated_at is distinct from p_request_updated_at then
    raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 반영하지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if v_req.status <> 'open' then
    raise exception '돌려보낸 수정 요청은 반영할 수 없습니다. 센터 관리자가 다시 보내면 반영할 수 있습니다.' using errcode = '55000';
  end if;
  if v_post ->> 'status' <> 'published' then
    raise exception '이 글은 지금 공개 중이 아니라 반영하지 않았습니다. 돌려보내 주세요.' using errcode = '55000';
  end if;

  p := v_req.post_values;
  if v_post ->> 'template' = 'event_notice' then
    -- 설명회·간담회 안내 글: 일정 · 글을 짝 함수(5G)로 한 거래에(상태는 그대로)
    perform public.event_notice_update(p_post, coalesce(v_req.event_values, '{}'::jsonb), p, null, null, null);
  elsif p <> '{}'::jsonb then
    update public.posts set
           category          = case when p ? 'category'          then nullif(p->>'category', '')                     else category          end,
           title             = case when p ? 'title'             then p->>'title'                                    else title             end,
           summary           = case when p ? 'summary'           then nullif(p->>'summary', '')                      else summary           end,
           body              = case when p ? 'body'              then coalesce(p->>'body', '')                       else body              end,
           cover_url         = case when p ? 'cover_url'         then nullif(p->>'cover_url', '')                    else cover_url         end,
           images            = case when p ? 'images'            then coalesce(nullif(p->'images', 'null'::jsonb), '[]'::jsonb)      else images      end,
           attachments       = case when p ? 'attachments'       then coalesce(nullif(p->'attachments', 'null'::jsonb), '[]'::jsonb) else attachments end,
           pinned            = case when p ? 'pinned'            then coalesce((p->>'pinned')::boolean, false)            else pinned            end,
           consent_confirmed = case when p ? 'consent_confirmed' then coalesce((p->>'consent_confirmed')::boolean, false) else consent_confirmed end,
           template_data     = case when p ? 'template_data'     then nullif(p->'template_data', 'null'::jsonb)      else template_data     end
     where id = p_post;
  end if;
  delete from public.post_edit_requests where post_id = p_post;

  perform public.audit_log_write(v_uid, 'post', 'post.edit_apply', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 반영: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(coalesce(p ->> 'title', v_post ->> 'title'), 60)),
    jsonb_build_object('type', v_post ->> 'type',
      'fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(p) k), '[]'::jsonb),
      'event_fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(coalesce(v_req.event_values, '{}'::jsonb)) k), '[]'::jsonb)),
    null, null);
end
$a$;

revoke all on function public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz) from public, anon;
revoke all on function public.post_edit_request_withdraw(bigint, timestamptz) from public, anon;
revoke all on function public.post_edit_request_return(bigint, text, timestamptz) from public, anon;
revoke all on function public.post_edit_request_apply(bigint, timestamptz) from public, anon;
grant execute on function public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz) to authenticated;
grant execute on function public.post_edit_request_withdraw(bigint, timestamptz) to authenticated;
grant execute on function public.post_edit_request_return(bigint, text, timestamptz) to authenticated;
grant execute on function public.post_edit_request_apply(bigint, timestamptz) to authenticated;
-- ---- 묶음 ER 본문 끝 ----
-- ---- 묶음 ER 본문 다시 시작 ----
-- ER-1 표
create table if not exists public.post_edit_requests (
  post_id         bigint primary key references public.posts(id) on delete cascade,   -- 글 하나에 요청 하나. 글을 지우면 요청도 사라진다
  status          text not null default 'open',            -- open 수정 요청 중 / returned 돌려보냄
  post_values     jsonb not null default '{}'::jsonb,      -- 바꿀 글 칸(공개 글과 다른 칸만)
  event_values    jsonb,                                   -- 바꿀 일정 칸(설명회·간담회 안내 글만, 없으면 null)
  base_updated_at timestamptz,                             -- 요청할 때 읽은 공개 글의 고친 시각(그 뒤 총괄이 고쳤는지 화면이 알린다)
  requested_by    uuid references auth.users(id) on delete set null,
  requested_at    timestamptz not null default now(),
  return_reason   text,                                    -- 돌려보낸 사유(돌려보냄일 때만)
  reviewed_by     uuid references auth.users(id) on delete set null,
  reviewed_at     timestamptz,
  updated_at      timestamptz not null default now(),      -- 동시에 누르기 조건
  constraint post_edit_requests_status_chk check (status in ('open', 'returned')),
  constraint post_edit_requests_post_chk   check (jsonb_typeof(post_values) = 'object' and octet_length(post_values::text) <= 400000),
  constraint post_edit_requests_event_chk  check (event_values is null or (jsonb_typeof(event_values) = 'object' and octet_length(event_values::text) <= 20000)),
  constraint post_edit_requests_reason_chk check (
    (status = 'returned') = (return_reason is not null)
    and (return_reason is null or char_length(return_reason) between 1 and 300)
  )
);
create index if not exists post_edit_requests_list_idx on public.post_edit_requests (status, requested_at);

-- ER-2 RLS · 권한
alter table public.post_edit_requests enable row level security;
drop policy if exists "post_edit_requests_read" on public.post_edit_requests;
create policy "post_edit_requests_read" on public.post_edit_requests for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)));
revoke all on public.post_edit_requests from public, anon, authenticated, service_role;
grant select on public.post_edit_requests to authenticated;

-- ER-3 보조: 보낸 글 칸 가운데 공개 글(p_cur = to_jsonb(posts 줄))과 다른 칸만, 반영 때와 같은 꼴로 고쳐 돌려준다(event_notice_update 5G 와 같은 규칙)
create or replace function public.post_edit_post_changes(p_vals jsonb, p_cur jsonb) returns jsonb
language sql immutable security definer set search_path = public, pg_temp as $c$
  select coalesce(jsonb_object_agg(x.k, x.v), '{}'::jsonb)
    from (
      select k, case
          when k in ('category', 'summary', 'cover_url') then coalesce(to_jsonb(nullif(p_vals ->> k, '')), 'null'::jsonb)
          when k = 'title' then coalesce(to_jsonb(p_vals ->> k), 'null'::jsonb)
          when k = 'body' then to_jsonb(coalesce(p_vals ->> k, ''))
          when k in ('images', 'attachments') then coalesce(nullif(p_vals -> k, 'null'::jsonb), '[]'::jsonb)
          when k in ('pinned', 'consent_confirmed') then to_jsonb(coalesce((p_vals ->> k)::boolean, false))
          else p_vals -> k   -- template_data(null 이면 JSON null)
        end as v
        from jsonb_object_keys(coalesce(p_vals, '{}'::jsonb)) as k
       where k in ('category', 'title', 'summary', 'body', 'cover_url', 'images', 'attachments', 'pinned', 'consent_confirmed', 'template_data')
    ) x
   where x.v is distinct from coalesce(p_cur -> x.k, 'null'::jsonb)
$c$;
-- 보낸 일정 칸 가운데 지금 일정(p_cur = to_jsonb(events 줄))과 다른 칸만(값은 보낸 그대로 — event_notice_update 가 같은 규칙으로 받는다)
create or replace function public.post_edit_event_changes(p_vals jsonb, p_cur jsonb) returns jsonb
language sql immutable security definer set search_path = public, pg_temp as $c$
  select coalesce(jsonb_object_agg(k, p_vals -> k), '{}'::jsonb)
    from jsonb_object_keys(coalesce(p_vals, '{}'::jsonb)) as k
   where k in ('kind', 'title', 'event_at', 'ends_at', 'apply_until', 'location', 'target', 'target_grades', 'enrolled_only', 'capacity', 'body')
     and case
       when k in ('event_at', 'ends_at', 'apply_until') then nullif(p_vals ->> k, '')::timestamptz is distinct from (p_cur ->> k)::timestamptz
       when k in ('location', 'target', 'body') then nullif(p_vals ->> k, '') is distinct from (p_cur ->> k)
       when k = 'capacity' then nullif(p_vals ->> k, '')::int is distinct from (p_cur ->> k)::int
       when k = 'target_grades' then coalesce(nullif(p_vals -> k, 'null'::jsonb), '[]'::jsonb) is distinct from coalesce(p_cur -> k, '[]'::jsonb)
       when k = 'enrolled_only' then coalesce((p_vals ->> k)::boolean, false) is distinct from coalesce((p_cur ->> k)::boolean, false)
       else (p_vals ->> k) is distinct from (p_cur ->> k)   -- kind · title
     end
$c$;
revoke all on function public.post_edit_post_changes(jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.post_edit_event_changes(jsonb, jsonb) from public, anon, authenticated, service_role;

-- 보내기 · 다시 보내기
create or replace function public.post_edit_request_submit(
  p_post bigint, p_post_values jsonb, p_event_values jsonb default null,
  p_base_updated_at timestamptz default null, p_request_updated_at timestamptz default null)
returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $s$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  v_ev   jsonb;
  v_pv   jsonb;
  v_evv  jsonb;
  v_req  public.post_edit_requests%rowtype;
  v_at   timestamptz;
  v_kind text;
begin
  if v_uid is null then
    raise exception '로그인한 관리자만 수정 요청을 보낼 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post for update;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  if not public.can_manage(v_post ->> 'center_id') then
    raise exception '이 글에 수정 요청을 보낼 권한이 없습니다.' using errcode = '42501';
  end if;
  if v_post ->> 'status' <> 'published' then
    raise exception '공개 중인 글에만 수정 요청을 보냅니다. 공개 전 글은 바로 고치세요.' using errcode = '55000';
  end if;
  if p_base_updated_at is not null and (v_post ->> 'updated_at')::timestamptz is distinct from p_base_updated_at then
    raise exception '다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if p_post_values is not null and jsonb_typeof(p_post_values) <> 'object'
     or p_event_values is not null and jsonb_typeof(p_event_values) <> 'object' then
    raise exception '보낸 값의 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  v_pv := public.post_edit_post_changes(p_post_values, v_post);
  if (v_pv ? 'images' and jsonb_typeof(v_pv -> 'images') <> 'array')
     or (v_pv ? 'attachments' and jsonb_typeof(v_pv -> 'attachments') <> 'array')
     or (v_pv ? 'template_data' and jsonb_typeof(v_pv -> 'template_data') not in ('object', 'null'))
     or (v_pv ? 'title' and coalesce(char_length(v_pv ->> 'title'), 0) not between 1 and 200) then
    raise exception '보낸 값의 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  if v_post ->> 'template' = 'event_notice' then
    select to_jsonb(e) into v_ev from public.events e where e.id = (v_post ->> 'event_id')::uuid;
    v_evv := nullif(public.post_edit_event_changes(p_event_values, coalesce(v_ev, '{}'::jsonb)), '{}'::jsonb);
  elsif coalesce(p_event_values, '{}'::jsonb) <> '{}'::jsonb then
    raise exception '일정 칸은 설명회·간담회 안내 글에만 있습니다.' using errcode = '22023';
  end if;
  if v_pv = '{}'::jsonb and v_evv is null then
    raise exception '바뀐 내용이 없습니다. 고친 뒤 보내세요.' using errcode = '22023';
  end if;

  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if found then
    -- 글 하나에 요청 하나: 이미 있는 요청을 모르고 보내면(다른 기기 · 다른 관리자) 덮어쓰지 않는다
    if p_request_updated_at is null or v_req.updated_at is distinct from p_request_updated_at then
      raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    update public.post_edit_requests
       set status = 'open', post_values = v_pv, event_values = v_evv, base_updated_at = (v_post ->> 'updated_at')::timestamptz,
           requested_by = v_uid, requested_at = now(), return_reason = null, reviewed_by = null, reviewed_at = null, updated_at = now()
     where post_id = p_post
     returning updated_at into v_at;
  else
    if p_request_updated_at is not null then
      raise exception '수정 요청이 이미 반영되었거나 거둬졌습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    insert into public.post_edit_requests (post_id, status, post_values, event_values, base_updated_at, requested_by)
    values (p_post, 'open', v_pv, v_evv, (v_post ->> 'updated_at')::timestamptz, v_uid)
    returning updated_at into v_at;
  end if;

  v_kind := case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_request', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청: %s', v_kind, left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type',
      'fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(v_pv) k), '[]'::jsonb),
      'event_fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(coalesce(v_evv, '{}'::jsonb)) k), '[]'::jsonb)),
    null, null);
  return v_at;
end
$s$;

-- 거두기(요청한 센터의 관리자 · 총괄)
create or replace function public.post_edit_request_withdraw(p_post bigint, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $w$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  n int;
begin
  if v_uid is null then
    raise exception '로그인한 관리자만 수정 요청을 거둘 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  if not public.can_manage(v_post ->> 'center_id') then
    raise exception '이 글의 수정 요청을 거둘 권한이 없습니다.' using errcode = '42501';
  end if;
  delete from public.post_edit_requests
   where post_id = p_post and (p_request_updated_at is null or updated_at = p_request_updated_at);
  get diagnostics n = row_count;
  if n = 0 then
    if exists (select 1 from public.post_edit_requests where post_id = p_post) then
      raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 거두지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    raise exception '거둘 수정 요청이 없습니다. 이미 반영되었거나 거둬졌습니다.' using errcode = 'P0002';
  end if;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_withdraw', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 거둠: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type'), null, null);
end
$w$;

-- 돌려보내기(총괄만, 사유 한 줄)
create or replace function public.post_edit_request_return(p_post bigint, p_reason text, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $r$
declare
  v_uid    uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_post   jsonb;
  v_req    public.post_edit_requests%rowtype;
begin
  if not public.is_owner() then
    raise exception '수정 요청은 총괄 관리자만 돌려보낼 수 있습니다.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
  end if;
  if char_length(v_reason) > 300 then
    raise exception '돌려보낸 사유는 300자까지 적을 수 있습니다.' using errcode = '23514';
  end if;
  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if not found then
    raise exception '돌려보낼 수정 요청이 없습니다. 거둬졌거나 이미 반영되었습니다.' using errcode = 'P0002';
  end if;
  if p_request_updated_at is not null and v_req.updated_at is distinct from p_request_updated_at then
    raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 돌려보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if v_req.status <> 'open' then
    raise exception '이미 돌려보낸 수정 요청입니다.' using errcode = '55000';
  end if;
  update public.post_edit_requests
     set status = 'returned', return_reason = v_reason, reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
   where post_id = p_post;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_return', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 돌려보냄: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type'), null, null);
end
$r$;

-- 반영(총괄만): 요청한 칸만 공개 글(과 짝 일정)에 넣고 요청 줄을 지운다. 실패하면 거래 전체가 취소된다(글 · 일정 · 요청 모두 그대로).
create or replace function public.post_edit_request_apply(p_post bigint, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $a$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  v_req  public.post_edit_requests%rowtype;
  p      jsonb;
begin
  if not public.is_owner() then
    raise exception '수정 요청은 총괄 관리자만 반영할 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(x) into v_post from public.posts x where x.id = p_post for update;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if not found then
    raise exception '반영할 수정 요청이 없습니다. 거둬졌거나 이미 반영되었습니다.' using errcode = 'P0002';
  end if;
  if p_request_updated_at is not null and v_req.updated_at is distinct from p_request_updated_at then
    raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 반영하지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if v_req.status <> 'open' then
    raise exception '돌려보낸 수정 요청은 반영할 수 없습니다. 센터 관리자가 다시 보내면 반영할 수 있습니다.' using errcode = '55000';
  end if;
  if v_post ->> 'status' <> 'published' then
    raise exception '이 글은 지금 공개 중이 아니라 반영하지 않았습니다. 돌려보내 주세요.' using errcode = '55000';
  end if;

  p := v_req.post_values;
  if v_post ->> 'template' = 'event_notice' then
    -- 설명회·간담회 안내 글: 일정 · 글을 짝 함수(5G)로 한 거래에(상태는 그대로)
    perform public.event_notice_update(p_post, coalesce(v_req.event_values, '{}'::jsonb), p, null, null, null);
  elsif p <> '{}'::jsonb then
    update public.posts set
           category          = case when p ? 'category'          then nullif(p->>'category', '')                     else category          end,
           title             = case when p ? 'title'             then p->>'title'                                    else title             end,
           summary           = case when p ? 'summary'           then nullif(p->>'summary', '')                      else summary           end,
           body              = case when p ? 'body'              then coalesce(p->>'body', '')                       else body              end,
           cover_url         = case when p ? 'cover_url'         then nullif(p->>'cover_url', '')                    else cover_url         end,
           images            = case when p ? 'images'            then coalesce(nullif(p->'images', 'null'::jsonb), '[]'::jsonb)      else images      end,
           attachments       = case when p ? 'attachments'       then coalesce(nullif(p->'attachments', 'null'::jsonb), '[]'::jsonb) else attachments end,
           pinned            = case when p ? 'pinned'            then coalesce((p->>'pinned')::boolean, false)            else pinned            end,
           consent_confirmed = case when p ? 'consent_confirmed' then coalesce((p->>'consent_confirmed')::boolean, false) else consent_confirmed end,
           template_data     = case when p ? 'template_data'     then nullif(p->'template_data', 'null'::jsonb)      else template_data     end
     where id = p_post;
  end if;
  delete from public.post_edit_requests where post_id = p_post;

  perform public.audit_log_write(v_uid, 'post', 'post.edit_apply', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 반영: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(coalesce(p ->> 'title', v_post ->> 'title'), 60)),
    jsonb_build_object('type', v_post ->> 'type',
      'fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(p) k), '[]'::jsonb),
      'event_fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(coalesce(v_req.event_values, '{}'::jsonb)) k), '[]'::jsonb)),
    null, null);
end
$a$;

revoke all on function public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz) from public, anon;
revoke all on function public.post_edit_request_withdraw(bigint, timestamptz) from public, anon;
revoke all on function public.post_edit_request_return(bigint, text, timestamptz) from public, anon;
revoke all on function public.post_edit_request_apply(bigint, timestamptz) from public, anon;
grant execute on function public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz) to authenticated;
grant execute on function public.post_edit_request_withdraw(bigint, timestamptz) to authenticated;
grant execute on function public.post_edit_request_return(bigint, text, timestamptz) to authenticated;
grant execute on function public.post_edit_request_apply(bigint, timestamptz) to authenticated;
-- ---- 묶음 ER 본문 다시 끝 ----

-- ===== 1xx 표 · 권한 =====
select public._er_check(101, '표 있음 · RLS 켬', (select relrowsecurity from pg_class where oid = 'public.post_edit_requests'::regclass));
select public._er_check(102, '방문자(anon)는 표 권한 없음', not has_table_privilege('anon', 'public.post_edit_requests', 'select')
  and not has_table_privilege('anon', 'public.post_edit_requests', 'insert'));
select public._er_check(103, '관리자(authenticated)는 읽기만', has_table_privilege('authenticated', 'public.post_edit_requests', 'select')
  and not has_table_privilege('authenticated', 'public.post_edit_requests', 'insert')
  and not has_table_privilege('authenticated', 'public.post_edit_requests', 'update')
  and not has_table_privilege('authenticated', 'public.post_edit_requests', 'delete'));
select public._er_check(104, '정책은 읽기 하나(authenticated)', (select count(*) = 1 and bool_and(cmd = 'SELECT') from pg_policies where tablename = 'post_edit_requests'));
select public._er_check(105, '함수 6개 모두 security definer · search_path public, pg_temp',
  (select count(*) = 6 and bool_and(p.prosecdef) and bool_and(replace(array_to_string(p.proconfig, ''), ' ', '') = 'search_path=public,pg_temp')
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'post\_edit\_%'));
select public._er_check(106, '방문자는 요청 함수 넷을 부를 수 없음',
  not has_function_privilege('anon', 'public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.post_edit_request_withdraw(bigint, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.post_edit_request_return(bigint, text, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.post_edit_request_apply(bigint, timestamptz)', 'execute'));
select public._er_check(107, '관리자는 요청 함수 넷을 부름',
  has_function_privilege('authenticated', 'public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz)', 'execute')
  and has_function_privilege('authenticated', 'public.post_edit_request_withdraw(bigint, timestamptz)', 'execute')
  and has_function_privilege('authenticated', 'public.post_edit_request_return(bigint, text, timestamptz)', 'execute')
  and has_function_privilege('authenticated', 'public.post_edit_request_apply(bigint, timestamptz)', 'execute'));
select public._er_check(108, '보조 함수 둘은 아무도 부르지 못함(안에서만)',
  not has_function_privilege('authenticated', 'public.post_edit_post_changes(jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.post_edit_post_changes(jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.post_edit_event_changes(jsonb, jsonb)', 'execute')
  and not has_function_privilege('service_role', 'public.post_edit_event_changes(jsonb, jsonb)', 'execute'));
select public._er_check(109, '글 하나에 요청 하나(기본 키 post_id) · 글을 지우면 요청도',
  (select pg_get_constraintdef(c.oid) = 'PRIMARY KEY (post_id)' from pg_constraint c where c.conrelid = 'public.post_edit_requests'::regclass and c.contype = 'p')
  and (select confdeltype = 'c' from pg_constraint c where c.conrelid = 'public.post_edit_requests'::regclass and c.contype = 'f' and c.confrelid = 'public.posts'::regclass));

-- ===== 2xx 보내기 =====
-- 방문자
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._er_try(201, '방문자 보내기 거절', 'fail:42501', $q$select public.post_edit_request_submit(95000001, '{"title":"[가짜]방문자"}')$q$);
select public._er_try(202, '방문자 요청 읽기 거절', 'fail:42501', $q$select * from public.post_edit_requests$q$);
reset role;

-- 관리자가 아닌 로그인 계정
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0005","role":"authenticated"}', true);
set local role authenticated;
select public._er_try(203, '관리자 아닌 계정 보내기 거절', 'fail:42501', $q$select public.post_edit_request_submit(95000001, '{"title":"[가짜]남"}')$q$);
reset role;

-- 송도 센터 관리자
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0002","role":"authenticated"}', true);
set local role authenticated;
select public._er_try(204, '공개 글 직접 고치기는 지금처럼 거절(posts_guard)', 'fail:42501', $q$update public.posts set title = '[가짜]직접' where id = 95000001$q$);
select public._er_try(205, '송도 공개 글 보내기(제목만 바꿈, 본문은 같은 값)', 'ok:1',
  $q$select public.post_edit_request_submit(95000001, '{"title":"[가짜]송도 공지 새 제목","body":"[가짜]본문 하나","summary":"[가짜]요약"}', null,
       (select updated_at from public.posts where id = 95000001))$q$);
select public._er_check(206, '보낸 뒤에도 공개 글은 그대로', (select title = '[가짜]송도 공지' from public.posts where id = 95000001));
select public._er_check(207, '요청에는 바뀐 칸(제목)만 · 수정 요청 중 · 요청한 사람',
  (select status = 'open' and post_values = '{"title":"[가짜]송도 공지 새 제목"}'::jsonb and event_values is null
          and requested_by = '00000000-0000-4000-8000-0000005e0002'
     from public.post_edit_requests where post_id = 95000001));
select public._er_try(208, '이미 있는 요청을 모르고 다시 보내면 거절(덮어쓰지 않음)', 'fail:P0001',
  $q$select public.post_edit_request_submit(95000001, '{"title":"[가짜]덮어쓰기"}')$q$);
select public._er_try(209, '읽은 요청 시각으로 다시 보내기', 'ok:1',
  $q$select public.post_edit_request_submit(95000001, '{"title":"[가짜]송도 공지 새 제목 2","body":"[가짜]본문 둘"}', null, null,
       (select updated_at from public.post_edit_requests where post_id = 95000001))$q$);
select public._er_check(210, '다시 보낸 값으로 바뀜(제목 · 본문)',
  (select post_values = '{"title":"[가짜]송도 공지 새 제목 2","body":"[가짜]본문 둘"}'::jsonb from public.post_edit_requests where post_id = 95000001));
select public._er_try(211, '임시저장 글에는 보내지 않음', 'fail:55000', $q$select public.post_edit_request_submit(95000003, '{"title":"[가짜]임시 새"}')$q$);
select public._er_try(212, '다른 센터 글 거절', 'fail:42501', $q$select public.post_edit_request_submit(95000004, '{"title":"[가짜]청라 새"}')$q$);
select public._er_try(213, '통합 글 거절(총괄만 다룸)', 'fail:42501', $q$select public.post_edit_request_submit(95000005, '{"title":"[가짜]통합 새"}')$q$);
select public._er_try(214, '같은 값만 보내면 거절', 'fail:22023',
  $q$select public.post_edit_request_submit(95000007, '{"title":"[가짜]같은 값","body":"[가짜]같은 본문","summary":"","images":[],"pinned":false}')$q$);
select public._er_try(215, '일반 글에 일정 칸 거절', 'fail:22023', $q$select public.post_edit_request_submit(95000007, '{"title":"[가짜]새"}', '{"location":"[가짜]"}')$q$);
select public._er_try(216, '읽은 글 시각이 다르면 거절', 'fail:P0001',
  $q$select public.post_edit_request_submit(95000007, '{"title":"[가짜]새"}', null, '2000-01-01 00:00+00')$q$);
select public._er_try(217, '사진 칸 꼴이 틀리면 거절', 'fail:22023', $q$select public.post_edit_request_submit(95000007, '{"images":{"url":"x"}}')$q$);
select public._er_try(218, '빈 제목 거절', 'fail:22023', $q$select public.post_edit_request_submit(95000007, '{"title":""}')$q$);
select public._er_try(219, '받지 않는 칸(상태 · 센터)만 보내면 바뀐 내용 없음', 'fail:22023',
  $q$select public.post_edit_request_submit(95000007, '{"status":"draft","center_id":"cheongna","template":"newsletter"}')$q$);
select public._er_try(220, '표에 직접 넣기 거절', 'fail:42501', $q$insert into public.post_edit_requests (post_id) values (95000007)$q$);
select public._er_try(221, '표 직접 고치기 거절', 'fail:42501', $q$update public.post_edit_requests set status = 'open'$q$);
select public._er_try(222, '표 직접 지우기 거절', 'fail:42501', $q$delete from public.post_edit_requests$q$);
select public._er_try(223, '센터 관리자는 반영 못 함', 'fail:42501', $q$select public.post_edit_request_apply(95000001)$q$);
select public._er_try(224, '센터 관리자는 돌려보내기 못 함', 'fail:42501', $q$select public.post_edit_request_return(95000001, '[가짜]사유')$q$);
-- 설명회 짝 · 내릴 글 · 이야기 글 요청
select public._er_try(225, '설명회 안내 글: 글 제목 + 일정 날짜 · 장소(정원은 같은 값)', 'ok:1',
  $q$select public.post_edit_request_submit(95000006, '{"title":"[가짜]송도 설명회 바뀜"}',
       '{"event_at":"2027-03-09T10:00:00+09:00","location":"[가짜]5층","capacity":20,"kind":"briefing","ends_at":""}')$q$);
select public._er_check(226, '설명회 요청의 일정 칸은 바뀐 칸만(날짜 · 장소)',
  (select event_values = '{"event_at":"2027-03-09T10:00:00+09:00","location":"[가짜]5층"}'::jsonb from public.post_edit_requests where post_id = 95000006));
select public._er_check(227, '보낸 뒤에도 일정은 그대로', (select event_at = '2027-03-02 10:00+09' and location = '[가짜]3층' from public.events where id = '00000000-0000-4000-8000-0000005ee001'));
select public._er_try(228, '이야기 글 본문 · 사진 빼기 요청', 'ok:1', $q$select public.post_edit_request_submit(95000002, '{"body":"[가짜]이야기 새 본문","images":[]}')$q$);
select public._er_try(229, '내릴 글 요청', 'ok:1', $q$select public.post_edit_request_submit(95000008, '{"title":"[가짜]내릴 글 새"}')$q$);
reset role;

-- 청라 센터 관리자
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0003","role":"authenticated"}', true);
set local role authenticated;
select public._er_try(230, '청라 관리자 자기 글 보내기', 'ok:1', $q$select public.post_edit_request_submit(95000004, '{"summary":"[가짜]청라 요약"}')$q$);
select public._er_check(231, '청라 관리자는 청라 요청만 읽음', (select count(*) = 1 from public.post_edit_requests where post_id between 95000001 and 95000008));
select public._er_try(232, '청라 관리자는 송도 요청을 거두지 못함', 'fail:42501', $q$select public.post_edit_request_withdraw(95000001)$q$);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0002","role":"authenticated"}', true);
set local role authenticated;
select public._er_check(233, '송도 관리자는 송도 요청만 읽음(청라 요청 안 보임)',
  (select count(*) = 4 and bool_and(post_id <> 95000004) from public.post_edit_requests where post_id between 95000001 and 95000008));
reset role;

-- 꺼진 총괄
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0004","role":"authenticated"}', true);
set local role authenticated;
select public._er_try(234, '꺼진 총괄은 반영 못 함', 'fail:42501', $q$select public.post_edit_request_apply(95000001)$q$);
select public._er_check(235, '꺼진 총괄은 요청을 읽지 못함', (select count(*) = 0 from public.post_edit_requests));
reset role;

-- ===== 3xx 돌려보내기 · 다시 보내기 · 거두기 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0001","role":"authenticated"}', true);
set local role authenticated;
select public._er_check(301, '총괄은 모든 요청을 읽음', (select count(*) = 5 from public.post_edit_requests where post_id between 95000001 and 95000008));
select public._er_try(302, '사유 없이 돌려보내기 거절', 'fail:23514', $q$select public.post_edit_request_return(95000001, '  ')$q$);
select public._er_try(303, '사유 301자 거절', 'fail:23514', $q$select public.post_edit_request_return(95000001, repeat('가', 301))$q$);
select public._er_try(304, '읽은 요청 시각이 다르면 돌려보내지 않음', 'fail:P0001', $q$select public.post_edit_request_return(95000001, '[가짜]사유', '2000-01-01 00:00+00')$q$);
select public._er_try(305, '돌려보내기(사유 한 줄)', 'ok:1', $q$select public.post_edit_request_return(95000001, ' [가짜]제목을 줄여 주세요 ')$q$);
select public._er_check(306, '돌려보냄 · 사유 · 확인한 사람, 공개 글 그대로',
  (select status = 'returned' and return_reason = '[가짜]제목을 줄여 주세요' and reviewed_by = '00000000-0000-4000-8000-0000005e0001' and reviewed_at is not null
     from public.post_edit_requests where post_id = 95000001)
  and (select title = '[가짜]송도 공지' from public.posts where id = 95000001));
select public._er_try(307, '두 번 돌려보내기 거절', 'fail:55000', $q$select public.post_edit_request_return(95000001, '[가짜]또')$q$);
select public._er_try(308, '돌려보낸 요청은 반영 못 함', 'fail:55000', $q$select public.post_edit_request_apply(95000001)$q$);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0002","role":"authenticated"}', true);
set local role authenticated;
select public._er_check(309, '센터 관리자가 돌려보낸 사유를 읽음',
  (select status = 'returned' and return_reason = '[가짜]제목을 줄여 주세요' from public.post_edit_requests where post_id = 95000001));
select public._er_try(310, '돌려보낸 요청을 고쳐 다시 보내기', 'ok:1',
  $q$select public.post_edit_request_submit(95000001, '{"title":"[가짜]짧은 제목"}', null, null,
       (select updated_at from public.post_edit_requests where post_id = 95000001))$q$);
select public._er_check(311, '다시 보내면 수정 요청 중 · 사유 · 확인 기록 지움',
  (select status = 'open' and return_reason is null and reviewed_by is null and reviewed_at is null and post_values = '{"title":"[가짜]짧은 제목"}'::jsonb
     from public.post_edit_requests where post_id = 95000001));
select public._er_try(312, '읽은 요청 시각이 다르면 거두지 않음', 'fail:P0001', $q$select public.post_edit_request_withdraw(95000002, '2000-01-01 00:00+00')$q$);
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0003","role":"authenticated"}', true);
set local role authenticated;
select public._er_try(313, '청라 관리자 요청 거두기', 'ok:1', $q$select public.post_edit_request_withdraw(95000004)$q$);
select public._er_check(314, '거둔 요청은 없어지고 글은 그대로',
  (select count(*) = 0 from public.post_edit_requests where post_id = 95000004)
  and (select summary is null from public.posts where id = 95000004));
select public._er_try(315, '두 번 거두기 거절', 'fail:P0002', $q$select public.post_edit_request_withdraw(95000004)$q$);
reset role;

-- ===== 4xx 반영 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0001","role":"authenticated"}', true);
set local role authenticated;
select public._er_try(401, '읽은 요청 시각이 다르면 반영하지 않음', 'fail:P0001', $q$select public.post_edit_request_apply(95000001, '2000-01-01 00:00+00')$q$);
select public._er_try(402, '반영(읽은 요청 시각)', 'ok:1',
  $q$select public.post_edit_request_apply(95000001, (select updated_at from public.post_edit_requests where post_id = 95000001))$q$);
select public._er_check(403, '반영하면 공개 글이 바뀜(제목) · 다른 칸 · 상태 그대로 · 요청 지움',
  (select title = '[가짜]짧은 제목' and body = '[가짜]본문 하나' and summary = '[가짜]요약' and status = 'published' from public.posts where id = 95000001)
  and not exists (select 1 from public.post_edit_requests where post_id = 95000001));
select public._er_try(404, '두 번 반영 거절', 'fail:P0002', $q$select public.post_edit_request_apply(95000001)$q$);
-- 그 사이 총괄이 직접 고침(지금처럼 바로 바뀜) → 반영은 요청한 칸만
select public._er_try(405, '총괄이 공개 글을 직접 고침(지금처럼 바로)', 'ok:1', $q$update public.posts set title = '[가짜]총괄이 고친 제목' where id = 95000002$q$);
select public._er_try(406, '이야기 글 요청 반영', 'ok:1', $q$select public.post_edit_request_apply(95000002)$q$);
select public._er_check(407, '요청한 칸(본문 · 사진)만 바뀌고 총괄이 고친 제목은 그대로',
  (select title = '[가짜]총괄이 고친 제목' and body = '[가짜]이야기 새 본문' and images = '[]'::jsonb from public.posts where id = 95000002));
-- 설명회 짝
select public._er_try(408, '설명회 안내 글 요청 반영', 'ok:1', $q$select public.post_edit_request_apply(95000006)$q$);
select public._er_check(409, '일정 날짜 · 장소와 글 제목이 함께 바뀜 · 정원 · 공개 그대로',
  (select event_at = '2027-03-09 10:00+09' and location = '[가짜]5층' and capacity = 20 and status = 'published' and is_visible
     from public.events where id = '00000000-0000-4000-8000-0000005ee001')
  and (select title = '[가짜]송도 설명회 바뀜' and status = 'published' from public.posts where id = 95000006));
reset role;
-- 반영 전에 센터 관리자가 내린 글
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0002","role":"authenticated"}', true);
set local role authenticated;
select public._er_try(410, '센터 관리자 내리기(지금처럼)', 'ok:1', $q$update public.posts set status = 'draft' where id = 95000008$q$);
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000005e0001","role":"authenticated"}', true);
set local role authenticated;
select public._er_try(411, '공개 중이 아닌 글은 반영하지 않음', 'fail:55000', $q$select public.post_edit_request_apply(95000008)$q$);
select public._er_check(412, '반영하지 않은 글 · 요청 그대로',
  (select title = '[가짜]내릴 글' from public.posts where id = 95000008)
  and exists (select 1 from public.post_edit_requests where post_id = 95000008 and status = 'open'));
select public._er_try(413, '글을 지우면 요청도 사라짐', 'ok:1', $q$delete from public.posts where id = 95000008$q$);
select public._er_check(414, '지운 글의 요청 없음', not exists (select 1 from public.post_edit_requests where post_id = 95000008));
reset role;

-- ===== 5xx 활동 로그(총괄만 읽음 — 시험은 시스템으로 본다) =====
select public._er_check(501, '요청 기록: 송도 관리자 · 센터 · 바뀐 칸 이름',
  (select count(*) >= 1 from public.audit_logs where action = 'post.edit_request' and target_id = '95000001'
     and actor_role = 'manager' and center_id = 'songdo' and meta -> 'fields' = '["title"]'::jsonb));
select public._er_check(502, '요청 기록 수(성공한 보내기 · 다시 보내기 7번)',
  (select count(*) = 7 from public.audit_logs where action = 'post.edit_request' and target_id like '9500000_'));
select public._er_check(503, '돌려보냄 기록 1 · 총괄',
  (select count(*) = 1 and bool_and(actor_role = 'owner') from public.audit_logs where action = 'post.edit_return' and target_id like '9500000_'));
select public._er_check(504, '거둠 기록 1 · 청라',
  (select count(*) = 1 and bool_and(center_id = 'cheongna') from public.audit_logs where action = 'post.edit_withdraw' and target_id like '9500000_'));
select public._er_check(505, '반영 기록 3 · 총괄 · 설명회는 일정 칸 이름',
  (select count(*) = 3 and bool_and(actor_role = 'owner') from public.audit_logs where action = 'post.edit_apply' and target_id like '9500000_')
  and exists (select 1 from public.audit_logs where action = 'post.edit_apply' and target_id = '95000006' and meta -> 'event_fields' = '["event_at", "location"]'::jsonb));
select public._er_check(506, '반영하면 글 고침 기록(post.update)도 남음',
  exists (select 1 from public.audit_logs where action = 'post.update' and target_id = '95000001' and actor_role = 'owner'));
select public._er_check(507, '사유 · 본문 원문은 기록에 없음',
  not exists (select 1 from public.audit_logs where target_id like '9500000_' and action like 'post.edit\_%'
              and (summary like '%줄여 주세요%' or meta::text like '%줄여 주세요%' or meta::text like '%이야기 새 본문%')));
select public._er_check(508, '거절된 시도는 기록 없음(다른 센터 · 같은 값)',
  not exists (select 1 from public.audit_logs where action = 'post.edit_request' and target_id in ('95000003', '95000005', '95000007')));

-- ===== 9xx 되돌림 · 다시 적용 =====
-- 남은 요청(P1~P8 은 모두 반영 · 거둠 · 지움) — 되돌림은 남은 줄이 없어야 돈다(남은 줄이 있으면 멈추는 것은 PGlite 시험이 본다)
select public._er_check(901, '되돌리기 전 남은 시험 요청 없음', not exists (select 1 from public.post_edit_requests where post_id between 95000001 and 95000008));
-- 운영 DB 에 이 시험 밖의 요청이 있으면 되돌림 본문이 멈춘다 — 시험 거래 안에서만 비운다(rollback 으로 되살아남)
delete from public.post_edit_requests;
-- ---- 되돌림 ER 본문 시작 ----
do $r$
declare
  v_left boolean := false;
begin
  -- 표가 없으면(이미 되돌림) 건너뛴다. 표 이름을 글자로 넘겨 표가 없을 때도 이 블록이 읽히게 한다
  if to_regclass('public.post_edit_requests') is not null then
    execute 'select exists (select 1 from public.post_edit_requests)' into v_left;
  end if;
  if v_left then
    raise exception '남은 수정 요청이 있어 되돌리지 않았습니다. 먼저 반영하거나 돌려보낸 뒤 거두세요.' using errcode = '55000';
  end if;
end
$r$;

drop function if exists public.post_edit_request_apply(bigint, timestamptz);
drop function if exists public.post_edit_request_return(bigint, text, timestamptz);
drop function if exists public.post_edit_request_withdraw(bigint, timestamptz);
drop function if exists public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz);
drop function if exists public.post_edit_event_changes(jsonb, jsonb);
drop function if exists public.post_edit_post_changes(jsonb, jsonb);
drop table if exists public.post_edit_requests;
-- ---- 되돌림 ER 본문 끝 ----
select public._er_check(902, '되돌리면 표 · 함수 없음',
  to_regclass('public.post_edit_requests') is null
  and not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'post\_edit\_%'));
select public._er_check(903, '되돌려도 글 · 일정은 반영된 그대로',
  (select title = '[가짜]짧은 제목' from public.posts where id = 95000001)
  and (select location = '[가짜]5층' from public.events where id = '00000000-0000-4000-8000-0000005ee001'));
-- ---- 되돌림 ER 본문 다시 시작 ----
do $r$
declare
  v_left boolean := false;
begin
  -- 표가 없으면(이미 되돌림) 건너뛴다. 표 이름을 글자로 넘겨 표가 없을 때도 이 블록이 읽히게 한다
  if to_regclass('public.post_edit_requests') is not null then
    execute 'select exists (select 1 from public.post_edit_requests)' into v_left;
  end if;
  if v_left then
    raise exception '남은 수정 요청이 있어 되돌리지 않았습니다. 먼저 반영하거나 돌려보낸 뒤 거두세요.' using errcode = '55000';
  end if;
end
$r$;

drop function if exists public.post_edit_request_apply(bigint, timestamptz);
drop function if exists public.post_edit_request_return(bigint, text, timestamptz);
drop function if exists public.post_edit_request_withdraw(bigint, timestamptz);
drop function if exists public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz);
drop function if exists public.post_edit_event_changes(jsonb, jsonb);
drop function if exists public.post_edit_post_changes(jsonb, jsonb);
drop table if exists public.post_edit_requests;
-- ---- 되돌림 ER 본문 다시 끝 ----
select public._er_check(904, '되돌림 두 번도 오류 없음', to_regclass('public.post_edit_requests') is null);
-- ---- 묶음 ER 본문 마지막 시작 ----
-- ER-1 표
create table if not exists public.post_edit_requests (
  post_id         bigint primary key references public.posts(id) on delete cascade,   -- 글 하나에 요청 하나. 글을 지우면 요청도 사라진다
  status          text not null default 'open',            -- open 수정 요청 중 / returned 돌려보냄
  post_values     jsonb not null default '{}'::jsonb,      -- 바꿀 글 칸(공개 글과 다른 칸만)
  event_values    jsonb,                                   -- 바꿀 일정 칸(설명회·간담회 안내 글만, 없으면 null)
  base_updated_at timestamptz,                             -- 요청할 때 읽은 공개 글의 고친 시각(그 뒤 총괄이 고쳤는지 화면이 알린다)
  requested_by    uuid references auth.users(id) on delete set null,
  requested_at    timestamptz not null default now(),
  return_reason   text,                                    -- 돌려보낸 사유(돌려보냄일 때만)
  reviewed_by     uuid references auth.users(id) on delete set null,
  reviewed_at     timestamptz,
  updated_at      timestamptz not null default now(),      -- 동시에 누르기 조건
  constraint post_edit_requests_status_chk check (status in ('open', 'returned')),
  constraint post_edit_requests_post_chk   check (jsonb_typeof(post_values) = 'object' and octet_length(post_values::text) <= 400000),
  constraint post_edit_requests_event_chk  check (event_values is null or (jsonb_typeof(event_values) = 'object' and octet_length(event_values::text) <= 20000)),
  constraint post_edit_requests_reason_chk check (
    (status = 'returned') = (return_reason is not null)
    and (return_reason is null or char_length(return_reason) between 1 and 300)
  )
);
create index if not exists post_edit_requests_list_idx on public.post_edit_requests (status, requested_at);

-- ER-2 RLS · 권한
alter table public.post_edit_requests enable row level security;
drop policy if exists "post_edit_requests_read" on public.post_edit_requests;
create policy "post_edit_requests_read" on public.post_edit_requests for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)));
revoke all on public.post_edit_requests from public, anon, authenticated, service_role;
grant select on public.post_edit_requests to authenticated;

-- ER-3 보조: 보낸 글 칸 가운데 공개 글(p_cur = to_jsonb(posts 줄))과 다른 칸만, 반영 때와 같은 꼴로 고쳐 돌려준다(event_notice_update 5G 와 같은 규칙)
create or replace function public.post_edit_post_changes(p_vals jsonb, p_cur jsonb) returns jsonb
language sql immutable security definer set search_path = public, pg_temp as $c$
  select coalesce(jsonb_object_agg(x.k, x.v), '{}'::jsonb)
    from (
      select k, case
          when k in ('category', 'summary', 'cover_url') then coalesce(to_jsonb(nullif(p_vals ->> k, '')), 'null'::jsonb)
          when k = 'title' then coalesce(to_jsonb(p_vals ->> k), 'null'::jsonb)
          when k = 'body' then to_jsonb(coalesce(p_vals ->> k, ''))
          when k in ('images', 'attachments') then coalesce(nullif(p_vals -> k, 'null'::jsonb), '[]'::jsonb)
          when k in ('pinned', 'consent_confirmed') then to_jsonb(coalesce((p_vals ->> k)::boolean, false))
          else p_vals -> k   -- template_data(null 이면 JSON null)
        end as v
        from jsonb_object_keys(coalesce(p_vals, '{}'::jsonb)) as k
       where k in ('category', 'title', 'summary', 'body', 'cover_url', 'images', 'attachments', 'pinned', 'consent_confirmed', 'template_data')
    ) x
   where x.v is distinct from coalesce(p_cur -> x.k, 'null'::jsonb)
$c$;
-- 보낸 일정 칸 가운데 지금 일정(p_cur = to_jsonb(events 줄))과 다른 칸만(값은 보낸 그대로 — event_notice_update 가 같은 규칙으로 받는다)
create or replace function public.post_edit_event_changes(p_vals jsonb, p_cur jsonb) returns jsonb
language sql immutable security definer set search_path = public, pg_temp as $c$
  select coalesce(jsonb_object_agg(k, p_vals -> k), '{}'::jsonb)
    from jsonb_object_keys(coalesce(p_vals, '{}'::jsonb)) as k
   where k in ('kind', 'title', 'event_at', 'ends_at', 'apply_until', 'location', 'target', 'target_grades', 'enrolled_only', 'capacity', 'body')
     and case
       when k in ('event_at', 'ends_at', 'apply_until') then nullif(p_vals ->> k, '')::timestamptz is distinct from (p_cur ->> k)::timestamptz
       when k in ('location', 'target', 'body') then nullif(p_vals ->> k, '') is distinct from (p_cur ->> k)
       when k = 'capacity' then nullif(p_vals ->> k, '')::int is distinct from (p_cur ->> k)::int
       when k = 'target_grades' then coalesce(nullif(p_vals -> k, 'null'::jsonb), '[]'::jsonb) is distinct from coalesce(p_cur -> k, '[]'::jsonb)
       when k = 'enrolled_only' then coalesce((p_vals ->> k)::boolean, false) is distinct from coalesce((p_cur ->> k)::boolean, false)
       else (p_vals ->> k) is distinct from (p_cur ->> k)   -- kind · title
     end
$c$;
revoke all on function public.post_edit_post_changes(jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.post_edit_event_changes(jsonb, jsonb) from public, anon, authenticated, service_role;

-- 보내기 · 다시 보내기
create or replace function public.post_edit_request_submit(
  p_post bigint, p_post_values jsonb, p_event_values jsonb default null,
  p_base_updated_at timestamptz default null, p_request_updated_at timestamptz default null)
returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $s$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  v_ev   jsonb;
  v_pv   jsonb;
  v_evv  jsonb;
  v_req  public.post_edit_requests%rowtype;
  v_at   timestamptz;
  v_kind text;
begin
  if v_uid is null then
    raise exception '로그인한 관리자만 수정 요청을 보낼 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post for update;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  if not public.can_manage(v_post ->> 'center_id') then
    raise exception '이 글에 수정 요청을 보낼 권한이 없습니다.' using errcode = '42501';
  end if;
  if v_post ->> 'status' <> 'published' then
    raise exception '공개 중인 글에만 수정 요청을 보냅니다. 공개 전 글은 바로 고치세요.' using errcode = '55000';
  end if;
  if p_base_updated_at is not null and (v_post ->> 'updated_at')::timestamptz is distinct from p_base_updated_at then
    raise exception '다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if p_post_values is not null and jsonb_typeof(p_post_values) <> 'object'
     or p_event_values is not null and jsonb_typeof(p_event_values) <> 'object' then
    raise exception '보낸 값의 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  v_pv := public.post_edit_post_changes(p_post_values, v_post);
  if (v_pv ? 'images' and jsonb_typeof(v_pv -> 'images') <> 'array')
     or (v_pv ? 'attachments' and jsonb_typeof(v_pv -> 'attachments') <> 'array')
     or (v_pv ? 'template_data' and jsonb_typeof(v_pv -> 'template_data') not in ('object', 'null'))
     or (v_pv ? 'title' and coalesce(char_length(v_pv ->> 'title'), 0) not between 1 and 200) then
    raise exception '보낸 값의 꼴이 맞지 않습니다.' using errcode = '22023';
  end if;
  if v_post ->> 'template' = 'event_notice' then
    select to_jsonb(e) into v_ev from public.events e where e.id = (v_post ->> 'event_id')::uuid;
    v_evv := nullif(public.post_edit_event_changes(p_event_values, coalesce(v_ev, '{}'::jsonb)), '{}'::jsonb);
  elsif coalesce(p_event_values, '{}'::jsonb) <> '{}'::jsonb then
    raise exception '일정 칸은 설명회·간담회 안내 글에만 있습니다.' using errcode = '22023';
  end if;
  if v_pv = '{}'::jsonb and v_evv is null then
    raise exception '바뀐 내용이 없습니다. 고친 뒤 보내세요.' using errcode = '22023';
  end if;

  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if found then
    -- 글 하나에 요청 하나: 이미 있는 요청을 모르고 보내면(다른 기기 · 다른 관리자) 덮어쓰지 않는다
    if p_request_updated_at is null or v_req.updated_at is distinct from p_request_updated_at then
      raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    update public.post_edit_requests
       set status = 'open', post_values = v_pv, event_values = v_evv, base_updated_at = (v_post ->> 'updated_at')::timestamptz,
           requested_by = v_uid, requested_at = now(), return_reason = null, reviewed_by = null, reviewed_at = null, updated_at = now()
     where post_id = p_post
     returning updated_at into v_at;
  else
    if p_request_updated_at is not null then
      raise exception '수정 요청이 이미 반영되었거나 거둬졌습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    insert into public.post_edit_requests (post_id, status, post_values, event_values, base_updated_at, requested_by)
    values (p_post, 'open', v_pv, v_evv, (v_post ->> 'updated_at')::timestamptz, v_uid)
    returning updated_at into v_at;
  end if;

  v_kind := case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_request', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청: %s', v_kind, left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type',
      'fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(v_pv) k), '[]'::jsonb),
      'event_fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(coalesce(v_evv, '{}'::jsonb)) k), '[]'::jsonb)),
    null, null);
  return v_at;
end
$s$;

-- 거두기(요청한 센터의 관리자 · 총괄)
create or replace function public.post_edit_request_withdraw(p_post bigint, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $w$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  n int;
begin
  if v_uid is null then
    raise exception '로그인한 관리자만 수정 요청을 거둘 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  if not public.can_manage(v_post ->> 'center_id') then
    raise exception '이 글의 수정 요청을 거둘 권한이 없습니다.' using errcode = '42501';
  end if;
  delete from public.post_edit_requests
   where post_id = p_post and (p_request_updated_at is null or updated_at = p_request_updated_at);
  get diagnostics n = row_count;
  if n = 0 then
    if exists (select 1 from public.post_edit_requests where post_id = p_post) then
      raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 거두지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    raise exception '거둘 수정 요청이 없습니다. 이미 반영되었거나 거둬졌습니다.' using errcode = 'P0002';
  end if;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_withdraw', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 거둠: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type'), null, null);
end
$w$;

-- 돌려보내기(총괄만, 사유 한 줄)
create or replace function public.post_edit_request_return(p_post bigint, p_reason text, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $r$
declare
  v_uid    uuid := auth.uid();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_post   jsonb;
  v_req    public.post_edit_requests%rowtype;
begin
  if not public.is_owner() then
    raise exception '수정 요청은 총괄 관리자만 돌려보낼 수 있습니다.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
  end if;
  if char_length(v_reason) > 300 then
    raise exception '돌려보낸 사유는 300자까지 적을 수 있습니다.' using errcode = '23514';
  end if;
  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if not found then
    raise exception '돌려보낼 수정 요청이 없습니다. 거둬졌거나 이미 반영되었습니다.' using errcode = 'P0002';
  end if;
  if p_request_updated_at is not null and v_req.updated_at is distinct from p_request_updated_at then
    raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 돌려보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if v_req.status <> 'open' then
    raise exception '이미 돌려보낸 수정 요청입니다.' using errcode = '55000';
  end if;
  update public.post_edit_requests
     set status = 'returned', return_reason = v_reason, reviewed_by = v_uid, reviewed_at = now(), updated_at = now()
   where post_id = p_post;
  select to_jsonb(p) into v_post from public.posts p where p.id = p_post;
  perform public.audit_log_write(v_uid, 'post', 'post.edit_return', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 돌려보냄: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(v_post ->> 'title', 60)),
    jsonb_build_object('type', v_post ->> 'type'), null, null);
end
$r$;

-- 반영(총괄만): 요청한 칸만 공개 글(과 짝 일정)에 넣고 요청 줄을 지운다. 실패하면 거래 전체가 취소된다(글 · 일정 · 요청 모두 그대로).
create or replace function public.post_edit_request_apply(p_post bigint, p_request_updated_at timestamptz default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $a$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  v_req  public.post_edit_requests%rowtype;
  p      jsonb;
begin
  if not public.is_owner() then
    raise exception '수정 요청은 총괄 관리자만 반영할 수 있습니다.' using errcode = '42501';
  end if;
  select to_jsonb(x) into v_post from public.posts x where x.id = p_post for update;
  if v_post is null then
    raise exception '글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if not found then
    raise exception '반영할 수정 요청이 없습니다. 거둬졌거나 이미 반영되었습니다.' using errcode = 'P0002';
  end if;
  if p_request_updated_at is not null and v_req.updated_at is distinct from p_request_updated_at then
    raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 반영하지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
  if v_req.status <> 'open' then
    raise exception '돌려보낸 수정 요청은 반영할 수 없습니다. 센터 관리자가 다시 보내면 반영할 수 있습니다.' using errcode = '55000';
  end if;
  if v_post ->> 'status' <> 'published' then
    raise exception '이 글은 지금 공개 중이 아니라 반영하지 않았습니다. 돌려보내 주세요.' using errcode = '55000';
  end if;

  p := v_req.post_values;
  if v_post ->> 'template' = 'event_notice' then
    -- 설명회·간담회 안내 글: 일정 · 글을 짝 함수(5G)로 한 거래에(상태는 그대로)
    perform public.event_notice_update(p_post, coalesce(v_req.event_values, '{}'::jsonb), p, null, null, null);
  elsif p <> '{}'::jsonb then
    update public.posts set
           category          = case when p ? 'category'          then nullif(p->>'category', '')                     else category          end,
           title             = case when p ? 'title'             then p->>'title'                                    else title             end,
           summary           = case when p ? 'summary'           then nullif(p->>'summary', '')                      else summary           end,
           body              = case when p ? 'body'              then coalesce(p->>'body', '')                       else body              end,
           cover_url         = case when p ? 'cover_url'         then nullif(p->>'cover_url', '')                    else cover_url         end,
           images            = case when p ? 'images'            then coalesce(nullif(p->'images', 'null'::jsonb), '[]'::jsonb)      else images      end,
           attachments       = case when p ? 'attachments'       then coalesce(nullif(p->'attachments', 'null'::jsonb), '[]'::jsonb) else attachments end,
           pinned            = case when p ? 'pinned'            then coalesce((p->>'pinned')::boolean, false)            else pinned            end,
           consent_confirmed = case when p ? 'consent_confirmed' then coalesce((p->>'consent_confirmed')::boolean, false) else consent_confirmed end,
           template_data     = case when p ? 'template_data'     then nullif(p->'template_data', 'null'::jsonb)      else template_data     end
     where id = p_post;
  end if;
  delete from public.post_edit_requests where post_id = p_post;

  perform public.audit_log_write(v_uid, 'post', 'post.edit_apply', 'posts', p_post::text, v_post ->> 'center_id',
    format('%s 수정 요청 반영: %s',
      case v_post ->> 'type' when 'notice' then '공지사항' when 'story' then '센터 이야기' when 'admission' then '입시정보' else '글' end,
      left(coalesce(p ->> 'title', v_post ->> 'title'), 60)),
    jsonb_build_object('type', v_post ->> 'type',
      'fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(p) k), '[]'::jsonb),
      'event_fields', coalesce((select jsonb_agg(k order by k) from jsonb_object_keys(coalesce(v_req.event_values, '{}'::jsonb)) k), '[]'::jsonb)),
    null, null);
end
$a$;

revoke all on function public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz) from public, anon;
revoke all on function public.post_edit_request_withdraw(bigint, timestamptz) from public, anon;
revoke all on function public.post_edit_request_return(bigint, text, timestamptz) from public, anon;
revoke all on function public.post_edit_request_apply(bigint, timestamptz) from public, anon;
grant execute on function public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz) to authenticated;
grant execute on function public.post_edit_request_withdraw(bigint, timestamptz) to authenticated;
grant execute on function public.post_edit_request_return(bigint, text, timestamptz) to authenticated;
grant execute on function public.post_edit_request_apply(bigint, timestamptz) to authenticated;
-- ---- 묶음 ER 본문 마지막 끝 ----
select public._er_check(905, '되돌린 뒤 다시 적용: 표 · 정책 · 함수 있음',
  to_regclass('public.post_edit_requests') is not null
  and (select count(*) = 1 from pg_policies where tablename = 'post_edit_requests')
  and (select count(*) = 6 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'post\_edit\_%'));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._er_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._er_result where got is distinct from expected;
  raise exception '%', format('EDIT_REQUESTS_TEST total=%s mismatches=%s%s', n, x, case when x > 0 then E'\n' || r else '' end);
end $$;
rollback;
