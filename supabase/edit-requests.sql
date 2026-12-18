-- =====================================================================
-- 묶음 ER — 공개된 글의 "수정 요청"(Item 166, 원장님 결정 2026-12-18 "글은 그대로 보이고 수정 요청 → 총괄 확인 뒤 바뀜").
--
-- ** 2026-12-18 운영 DB 적용됨(시험 줄: AUDIT_LOGS_TEST total=75 mismatches=0, SEATS_EXPORT_TEST total=95 mismatches=0, EDIT_REQUESTS_TEST total=108 mismatches=0). **
--   센터 관리자가 공개된 글(공지사항 · 센터 이야기 · 설명회·간담회 안내 글과 그 일정)을 고쳐 보내면
--     * 방문자에게는 고치기 전 글이 그대로 보인다(posts · events 는 바뀌지 않는다).
--     * 고친 내용은 이 표(post_edit_requests)에 "수정 요청"으로 따로 저장된다 — 글 하나에 요청 하나(post_id 가 기본 키).
--     * 총괄 관리자가 [반영]하면 그때 공개 글(과 짝 일정)이 바뀌고 요청 줄은 지워진다. [돌려보내기](사유 한 줄)하면 공개 글은 그대로, 요청은 "돌려보냄"으로 남는다.
--     * 요청한 센터 관리자는 "수정 요청 중 / 돌려보냄(사유)"을 보고 다시 고쳐 보내거나(같은 줄을 고침 — 다시 "수정 요청 중") 요청을 거둔다(줄을 지움).
--   총괄 관리자가 직접 고치는 길(posts_guard · event_notice_update)은 바꾸지 않는다 — 지금처럼 바로 바뀐다.
--   전제: review-flow.sql(A~H) · event-notice.sql(5A~5F-2) · event-notice-update.sql(5G) · google-auth.sql(GA — can_manage · is_owner 의 is_active) ·
--         audit-logs.sql(AL — audit_log_write)이 적용된 DB(운영 DB 는 모두 적용됨). events-target.sql(ET) · seats-export.sql(SX)은 있어도 없어도 된다.
--
-- 만드는 것
--   ER-1 표 public.post_edit_requests(글 번호 · 상태 open/returned · 바꿀 글 칸 · 바꿀 일정 칸 · 읽은 글 시각 · 요청한 사람 · 시각 · 돌려보낸 사유 · 확인한 사람 · 시각)
--        * 바꿀 칸은 "공개 글과 다른 칸"만 담는다(같은 값은 서버가 뺀다 — 반영 때 그 사이 총괄이 고친 다른 칸을 옛 값으로 덮지 않게).
--          글 칸: category · title · summary · body · cover_url · images · attachments · consent_confirmed · template_data(짝 함수 5G 와 같은 열 칸에서 pinned 를 뺌)
--          일정 칸(설명회·간담회 안내 글만): kind · title · event_at · ends_at · apply_until · location · target · target_grades · enrolled_only · capacity · body
--          센터 · 상태 · 틀 · 연결 · 맨 위 고정 같은 관리 칸은 받지 않는다(맨 위 고정을 바꾸려 하면 거절 — 총괄만).
--   ER-2 RLS · 권한: 읽기 정책 하나 — 그 글을 다룰 수 있는 관리자(can_manage(글의 센터): 총괄 관리자는 전부, 센터 관리자는 자기 센터 글의 요청만).
--        넣기 · 고치기 · 지우기 정책 없음, 표 권한은 읽기(authenticated)만. 방문자(anon)는 권한 없음(42501 — 요청 내용을 읽지 못함).
--        센터 확인은 기존 can_manage() 를 거친다(admins.center_id 를 직접 읽지 않는다).
--   ER-3 함수 넷(security definer · search_path public, pg_temp · 실행 권한 authenticated · service_role 만 — anon · public 없음):
--        post_edit_request_submit(글, 글 칸, 일정 칸, 읽은 글 시각, 읽은 요청 시각) → 요청 시각  보내기 · 다시 보내기(can_manage, 공개 글만)
--        post_edit_request_withdraw(글, 읽은 요청 시각)                                      거두기(can_manage)
--        post_edit_request_return(글, 사유, 읽은 요청 시각)                                   돌려보내기(총괄만 — 함수 안에서 is_owner())
--        post_edit_request_apply(글, 읽은 요청 시각, 본 글 시각, 본 일정 시각, 다시 봄 확인)  반영(총괄만 — 함수 안에서 is_owner()). 설명회 안내 글은
--          짝 함수 event_notice_update(5G)로 글 · 일정을 한 거래로 바꾼다. 그 밖의 글은 같은 규칙의 UPDATE 한 번.
--        동시에 누르기: 글 줄 · 요청 줄(· 일정 줄)을 잠그고(for update), 읽은 시각이 다르면 P0001(다른 곳에서 먼저 바뀜 — 덮어쓰지 않음).
--        반영은 총괄이 비교 화면에서 본 글 · 일정 시각이 지금과 같을 때만, 요청을 만든 뒤 글 · 일정이 바뀌었으면(총괄이 직접 고침 등)
--        "바뀐 곳을 다시 보았다"는 확인(p_stale_ok)이 있을 때만 한다(P0001 — 조용히 덮어쓰지 않음).
--        맨 위 고정(pinned)은 요청으로 바꾸지 않는다(바꾸려 하면 22023 — 총괄만).
--        보조 함수 셋(post_edit_post_changes · post_edit_event_changes — 다른 칸만 고르기, post_edit_guard — 개인정보 모양 · 센터 이야기 새 사진의
--        가림 기록 검사, 보내기 · 반영 둘 다에서 22023)은 실행 권한을 모두 거둔다(안에서만). 사람 이름은 총괄 확인 화면 검사가 막는다.
--   ER-4 활동 로그(audit_logs, 총괄만 읽음): post.edit_request(요청 · 다시 요청) · post.edit_withdraw(거둠) · post.edit_return(돌려보냄) ·
--        post.edit_apply(반영) 한 줄씩. 반영하면 글 · 일정이 바뀐 줄(post.update · event.update — audit_row_change)도 함께 남는다.
--        요약은 글 갈래 + 제목 60자, meta 는 바뀐 칸 이름만(사유 · 본문 원문은 적지 않는다).
-- 바꾸지 않는 것: posts · events 표 · 칸 · 제약 · 트리거(posts_guard · events_guard · event_pair_check 포함) · 정책 · 방문자 칸 권한,
--   can_manage() · is_owner() · audit_log_write · event_notice_*, 보관함 정책. 이 묶음을 넣기 전(2026-12-18 적용 전 운영) 화면은 표가 없음(PGRST205)을 보고 지금처럼 움직인다.
--
-- 적용 차례(총괄 — [시험]은 저장하지 않고 [적용]만 운영을 바꾼다. mismatches 가 0 이 아니면 멈춘다):
--   1. [시험] supabase/tests/edit-requests-test.sql → "EDIT_REQUESTS_TEST total=108 mismatches=0"(이 묶음 본문 + 시험 + 되돌림을 한 거래로, 끝은 rollback)
--   2. [적용] supabase/edit-requests.sql(이 파일)
--   3. [확인] 아래 "적용 뒤 확인"(읽기 전용)
--   화면 코드(같은 PR)는 이 묶음이 없는 DB 에서도 지금처럼 움직인다(센터 관리자에게 공개 글은 [내리기]만, 수정 요청 단추 · 목록 없음).
--   그래서 배포 순서는 화면 먼저, SQL 나중이다. 적용하면 화면을 새로 열 때 [수정 요청 보내기]가 보인다.
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/edit-requests.sql
--   다시 실행해도 안전하다(create table/index if not exists · drop policy if exists · create or replace · 권한을 같은 모양으로 다시 줌).
-- 되돌리기: supabase/edit-requests-revert.sql(남은 요청이 있으면 멈춘다 — 먼저 반영하거나 돌려보낸 뒤 거둔다).
-- 시험: supabase/tests/edit-requests-test.sql(운영 · PGlite 같은 파일) · node --test supabase/tests/edit-requests-pglite.test.mjs
-- 적용 뒤 확인(읽기 전용):
--   select relname, relrowsecurity, relacl from pg_class where relname = 'post_edit_requests';           → rls true, anon 없음, authenticated=r
--   select policyname, cmd, roles from pg_policies where tablename = 'post_edit_requests';               → post_edit_requests_read(select, authenticated) 1줄
--   select proname, prosecdef, proconfig, proacl from pg_proc where proname like 'post\_edit\_%' order by 1;
--     → 함수 7개 모두 prosecdef true · {search_path=public,pg_temp}, request 넷은 authenticated=X · service_role=X(anon 없음), changes 둘 · guard 는 소유자만
--   Data API(anon key): post_edit_requests?select=post_id → 401(42501) · rpc/post_edit_request_apply → 401
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 ER 본문 시작 ----
-- ER-1 표
create table if not exists public.post_edit_requests (
  post_id         bigint primary key references public.posts(id) on delete cascade,   -- 글 하나에 요청 하나. 글을 지우면 요청도 사라진다
  status          text not null default 'open',            -- open 수정 요청 중 / returned 돌려보냄
  post_values     jsonb not null default '{}'::jsonb,      -- 바꿀 글 칸(공개 글과 다른 칸만)
  event_values    jsonb,                                   -- 바꿀 일정 칸(설명회·간담회 안내 글만, 없으면 null)
  base_updated_at timestamptz,                             -- 요청할 때 공개 글의 고친 시각(그 뒤 글이 바뀌었으면 반영 전에 다시 보게 한다)
  base_event_updated_at timestamptz,                       -- 요청할 때 짝 일정의 고친 시각(설명회·간담회 안내 글만)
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
-- 다시 실행: 앞 모양으로 만든 표에도 칸을 더한다
alter table public.post_edit_requests add column if not exists base_event_updated_at timestamptz;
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
          when k = 'consent_confirmed' then to_jsonb(coalesce((p_vals ->> k)::boolean, false))
          else p_vals -> k   -- template_data(null 이면 JSON null)
        end as v
        from jsonb_object_keys(coalesce(p_vals, '{}'::jsonb)) as k
       where k in ('category', 'title', 'summary', 'body', 'cover_url', 'images', 'attachments', 'consent_confirmed', 'template_data')   -- 상단 고정(pinned)은 받지 않는다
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
-- 화면 검사와 같은 뜻의 마지막 관문(화면을 거치지 않고 함수를 바로 불러도): 바뀐 칸의 개인정보 모양 · 센터 이야기 새 사진의 가림 기록.
--   p_cur = 지금 공개 글(to_jsonb), p_pv · p_evv = 바뀐 칸. 걸리면 22023(보내기: 보내지 않음, 반영: 반영하지 않음 — p_step).
--   개인정보: 주민번호 · 이메일 모양, 센터 대표 전화(centers.phone) 밖의 전화번호(src/lib/privacy-patterns.ts 와 같은 모양, 보이지 않는 글자는 지우고 본다).
--   사진: 센터 이야기 글에 새로 넣은 사진 · 대표 이미지 · 본문 그림 줄은 가림 기록(template_data.photo_checks)이 있어야 한다(이미 공개된 사진은 그대로 둔다).
--   사람 이름은 DB 가 가리지 못한다 — 총괄 확인 화면의 이름 검사가 막는다(screens/edit-requests.ts).
create or replace function public.post_edit_guard(p_cur jsonb, p_pv jsonb, p_evv jsonb, p_step text) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $g$
declare
  v_tail   text := case when p_step = 'apply' then '반영하지 않았습니다. 돌려보내 고치게 하세요.' else '보내지 않았습니다. 고친 뒤 다시 보내세요.' end;
  v_texts  text[];
  v_allow  text[];
  t        text;
  m        text[];
  v_imgs   jsonb;
  v_td     jsonb;
  v_old    text[];
  v_urls   text[];
  v_chk    text[];
  v_cover  text;
  v_oldbody text[];
begin
  v_texts := array[p_pv ->> 'title', p_pv ->> 'summary', p_pv ->> 'body', p_evv ->> 'title', p_evv ->> 'location', p_evv ->> 'target', p_evv ->> 'body']
          || coalesce((select array_agg(x) from jsonb_array_elements_text(
               case when jsonb_typeof(p_pv -> 'template_data' -> 'topics') = 'array' then p_pv -> 'template_data' -> 'topics' else '[]'::jsonb end) x), '{}');
  select coalesce(array_agg(distinct g[1] || '-' || g[2] || '-' || g[3]), '{}') into v_allow
    from public.centers c, regexp_matches(coalesce(c.phone, ''), '(?<![0-9])(0[0-9]{1,2})[-.[:space:]]?([0-9]{3,4})[-.[:space:]]?([0-9]{4})(?![0-9])', 'g') g;
  foreach t in array v_texts loop
    continue when t is null or t = '';
    t := regexp_replace(t, '[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]', '', 'g');
    if t ~ '[0-9]{6}-[1-4][0-9]{6}' then
      raise exception '주민번호 모양이 있어 %', v_tail using errcode = '22023';
    end if;
    if t ~ '[[:alnum:]_.+-]+@[[:alnum:]_-]+\.[[:alnum:]_.]+' then
      raise exception '이메일 주소 모양이 있어 %', v_tail using errcode = '22023';
    end if;
    for m in select regexp_matches(t, '(?<![0-9])(0[0-9]{1,2})[-.[:space:]]?([0-9]{3,4})[-.[:space:]]?([0-9]{4})(?![0-9])', 'g') loop
      if not (m[1] || '-' || m[2] || '-' || m[3]) = any(v_allow) then
        raise exception '센터 대표 전화가 아닌 전화번호 모양(%)이 있어 %', m[1] || '-' || m[2] || '-' || m[3], v_tail using errcode = '22023';
      end if;
    end loop;
  end loop;

  if p_cur ->> 'type' = 'story' and p_pv ?| array['images', 'cover_url', 'body', 'template_data'] then
    v_imgs := case when p_pv ? 'images' then p_pv -> 'images' else p_cur -> 'images' end;
    v_td := case when p_pv ? 'template_data' then p_pv -> 'template_data' else p_cur -> 'template_data' end;
    select coalesce(array_agg(i ->> 'url'), '{}') into v_old
      from jsonb_array_elements(case when jsonb_typeof(p_cur -> 'images') = 'array' then p_cur -> 'images' else '[]'::jsonb end) i;
    select coalesce(array_agg(i ->> 'url'), '{}') into v_urls
      from jsonb_array_elements(case when jsonb_typeof(v_imgs) = 'array' then v_imgs else '[]'::jsonb end) i;
    select coalesce(array_agg(c ->> 'url'), '{}') into v_chk
      from jsonb_array_elements(case when jsonb_typeof(v_td -> 'photo_checks') = 'array' then v_td -> 'photo_checks' else '[]'::jsonb end) c;
    if exists (select 1 from unnest(v_urls) u where u is null or not (u = any(v_old) or u = any(v_chk))) then
      raise exception '얼굴 가리기를 거치지 않은 새 사진이 있어 %', v_tail using errcode = '22023';
    end if;
    v_cover := nullif(p_pv ->> 'cover_url', '');
    if p_pv ? 'cover_url' and v_cover is not null and not (v_cover = any(v_urls) and (v_cover = any(v_old) or v_cover = any(v_chk))) then
      raise exception '대표 이미지가 가리기를 거친 사진이 아니어서 %', v_tail using errcode = '22023';
    end if;
    if p_pv ? 'body' then
      select coalesce(array_agg(g[1]), '{}') into v_oldbody
        from regexp_matches(coalesce(p_cur ->> 'body', ''), '^!\[[^]\n]*\]\(([^)[:space:]]+)\)[[:space:]]*$', 'gn') g;
      if exists (select 1 from regexp_matches(coalesce(p_pv ->> 'body', ''), '^!\[[^]\n]*\]\(([^)[:space:]]+)\)[[:space:]]*$', 'gn') g
                  where not g[1] = any(v_oldbody) and not (g[1] = any(v_urls) and (g[1] = any(v_old) or g[1] = any(v_chk)))) then
        raise exception '본문의 새 그림 줄이 가리기를 거친 사진이 아니어서 %', v_tail using errcode = '22023';
      end if;
    end if;
  end if;
end
$g$;
revoke all on function public.post_edit_guard(jsonb, jsonb, jsonb, text) from public, anon, authenticated, service_role;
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
  -- 상단 고정은 총괄만 바꾼다(수정 요청으로 바꾸지 않음 — 같은 값은 그냥 둔다)
  if p_post_values ? 'pinned' and coalesce((p_post_values ->> 'pinned')::boolean, false) is distinct from coalesce((v_post ->> 'pinned')::boolean, false) then
    raise exception '맨 위 고정은 수정 요청으로 바꿀 수 없습니다. 총괄 관리자에게 부탁하세요.' using errcode = '22023';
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
  perform public.post_edit_guard(v_post, v_pv, v_evv, 'submit');

  select * into v_req from public.post_edit_requests r where r.post_id = p_post for update;
  if found then
    -- 글 하나에 요청 하나: 이미 있는 요청을 모르고 보내면(다른 기기 · 다른 관리자) 덮어쓰지 않는다
    if p_request_updated_at is null or v_req.updated_at is distinct from p_request_updated_at then
      raise exception '이 글의 수정 요청이 다른 곳에서 먼저 바뀌었습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    update public.post_edit_requests
       set status = 'open', post_values = v_pv, event_values = v_evv, base_updated_at = (v_post ->> 'updated_at')::timestamptz,
           base_event_updated_at = (v_ev ->> 'updated_at')::timestamptz,
           requested_by = v_uid, requested_at = now(), return_reason = null, reviewed_by = null, reviewed_at = null, updated_at = now()
     where post_id = p_post
     returning updated_at into v_at;
  else
    if p_request_updated_at is not null then
      raise exception '수정 요청이 이미 반영되었거나 거둬졌습니다. 보내지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    insert into public.post_edit_requests (post_id, status, post_values, event_values, base_updated_at, base_event_updated_at, requested_by)
    values (p_post, 'open', v_pv, v_evv, (v_post ->> 'updated_at')::timestamptz, (v_ev ->> 'updated_at')::timestamptz, v_uid)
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
--   p_post_updated_at · p_event_updated_at: 총괄이 비교 화면에서 본 공개 글 · 일정의 고친 시각. 그 사이 바뀌었으면 P0001(조용히 덮어쓰지 않음).
--   요청을 만든 뒤 공개 글 · 일정이 바뀌었으면(총괄이 직접 고침 등) p_stale_ok(바뀐 곳을 다시 보았다는 확인) 없이 반영하지 않는다(P0001).
-- 앞 모양(글 · 요청 시각 둘)은 지운다 — 고친 시각 없이 부르는 길을 남기지 않는다
drop function if exists public.post_edit_request_apply(bigint, timestamptz);
create or replace function public.post_edit_request_apply(
  p_post bigint, p_request_updated_at timestamptz, p_post_updated_at timestamptz,
  p_event_updated_at timestamptz default null, p_stale_ok boolean default false)
returns void
language plpgsql security definer set search_path = public, pg_temp as $a$
declare
  v_uid  uuid := auth.uid();
  v_post jsonb;
  v_ev   jsonb;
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
  if p_post_updated_at is null or p_request_updated_at is null then
    raise exception '비교 화면에서 본 공개 글 시각이 없어 반영하지 않았습니다. 화면을 새로 열어 확인하세요.' using errcode = '22023';
  end if;
  if (v_post ->> 'updated_at')::timestamptz is distinct from p_post_updated_at then
    raise exception '비교 화면을 연 뒤 공개 글이 바뀌었습니다. 반영하지 않았습니다. 다시 열어 바뀐 곳을 확인하세요.' using errcode = 'P0001';
  end if;
  if v_post ->> 'template' = 'event_notice' then
    select to_jsonb(e) into v_ev from public.events e where e.id = (v_post ->> 'event_id')::uuid for update;
    if (v_ev ->> 'updated_at')::timestamptz is distinct from p_event_updated_at then
      raise exception '비교 화면을 연 뒤 일정이 바뀌었습니다. 반영하지 않았습니다. 다시 열어 바뀐 곳을 확인하세요.' using errcode = 'P0001';
    end if;
  end if;
  if not coalesce(p_stale_ok, false)
     and ((v_post ->> 'updated_at')::timestamptz is distinct from v_req.base_updated_at
          or (v_ev is not null and (v_ev ->> 'updated_at')::timestamptz is distinct from v_req.base_event_updated_at)) then
    raise exception '요청을 만든 뒤 공개 글이 바뀌었습니다. 반영하지 않았습니다. 바뀐 곳을 다시 보고 반영하거나 돌려보내세요.' using errcode = 'P0001';
  end if;

  p := v_req.post_values;
  perform public.post_edit_guard(v_post, p, v_req.event_values, 'apply');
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
revoke all on function public.post_edit_request_apply(bigint, timestamptz, timestamptz, timestamptz, boolean) from public, anon;
grant execute on function public.post_edit_request_submit(bigint, jsonb, jsonb, timestamptz, timestamptz) to authenticated;
grant execute on function public.post_edit_request_withdraw(bigint, timestamptz) to authenticated;
grant execute on function public.post_edit_request_return(bigint, text, timestamptz) to authenticated;
grant execute on function public.post_edit_request_apply(bigint, timestamptz, timestamptz, timestamptz, boolean) to authenticated;
-- ---- 묶음 ER 본문 끝 ----

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 표 · 함수를 바로 알게
