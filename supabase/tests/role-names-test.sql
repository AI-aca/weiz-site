-- =====================================================================
-- 묶음 RN(DB 트리거 안내 글의 옛 역할 이름 — supabase/role-names.sql) 시험. ** 묶음 RN 운영 DB 적용됨(2026-12-18) **
--   supabase/role-names.sql 의 본문 · supabase/role-names-revert.sql 의 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(함수 · 줄 · 계정).**
--   * 전체가 한 거래(begin)이고 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 RN 도 이 거래 안에서만 적용한다(본문은 두 파일의 "묶음 RN 본문" · "되돌림 RN 본문"과 글자 그대로 같다 —
--     supabase/tests/role-names-sql.test.mjs 가 확인).
--   * 가짜 계정 2개(이메일 @example.invalid)와 시험 도구(표 public._rn_result · _rn_before · _rn_trig_before, 함수 public._rn_try · _rn_check ·
--     _rn_md5 · _rn_trig_now · _rn_stop), 가짜 글 · 일정 · 실적 줄([가짜])은 거래 안에서만 존재한다.
-- 실행 대상: schema.sql + review-flow.sql + event-notice.sql + result-entries.sql 이 적용된 DB(운영 DB 는 모두 적용됨).
-- 실행(승인 뒤에만):
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/role-names-test.sql
-- 결과: 오류 문구 "ROLE_NAMES_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 번호: 1xx 적용 전(md5 옛 값 · 옛 안내 글) · 2xx 적용 뒤 md5 · 함수 설정 · 트리거 · 3xx 적용 뒤 새 안내 글(같은 오류 코드) ·
--       4xx 다시 적용 · 5xx 되돌림 뒤 md5 · 6xx 되돌림 뒤 옛 안내 글 · 7xx 본문이 다르면 멈춤(적용 · 되돌림 모두) ·
--       80xx~87xx 운영 본문(2026-12-18 읽기 전용 대조 — 주석 · 빈 줄 없는 posts_guard · results_guard) 위에서 적용 · 다시 적용 · 되돌림 · 모르는 본문이면 멈춤
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- ===== 시험 도구(거래 안에서만) =====
create table public._rn_result (seq int, label text, expected text, got text);
grant select, insert on public._rn_result to anon, authenticated, service_role;

-- p_sql 을 실행해 'ok:<바뀐 줄 수>' 또는 'fail:<SQLSTATE>:<안내 글>' 을 남긴다. 기대가 안내 글만이면 'fail:42501:' 를 앞에 붙여 비교한다
create function public._rn_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._rn_result values (p_seq, p_label, 'fail:42501:' || p_expected, 'ok:' || n);
  exception when others then
    insert into public._rn_result values (p_seq, p_label, 'fail:42501:' || p_expected, 'fail:' || sqlstate || ':' || sqlerrm);
  end;
end $f$;
create function public._rn_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._rn_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
create function public._rn_md5(p_name text) returns text
language sql stable as $f$
  select md5(replace(pg_get_functiondef(p.oid), E'\r', '')) from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.proname = p_name and p.pronargs = 0
$f$;
create function public._rn_trig_now() returns table (tgname text, tbl text, fn text, enabled text)
language sql stable as $f$
  select t.tgname::text, t.tgrelid::regclass::text, p.proname::text, t.tgenabled::text
    from pg_trigger t join pg_proc p on p.oid = t.tgfoid
   where not t.tgisinternal and p.pronamespace = 'public'::regnamespace
     and p.proname in ('posts_guard', 'events_guard', 'results_guard', 'result_entries_guard')
$f$;
-- 본문을 다르게 만든 뒤(p_tamper) 확인 블록(p_guard)이 55000 으로 멈추는지. 다르게 만든 것은 끝에 되돌린다(하위 거래 취소)
create function public._rn_stop(p_seq int, p_label text, p_tamper text, p_guard text) returns void
language plpgsql as $f$
declare v text;
begin
  begin
    execute p_tamper;
    begin
      execute p_guard;
      v := 'ok';
    exception when others then
      v := 'fail:' || sqlstate;
    end;
    raise exception 'rn undo' using errcode = 'P0R01';
  exception when sqlstate 'P0R01' then
    null;
  end;
  insert into public._rn_result values (p_seq, p_label, 'fail:55000', v);
end $f$;
grant execute on function public._rn_try(int, text, text, text) to anon, authenticated, service_role;
grant execute on function public._rn_check(int, text, boolean) to anon, authenticated, service_role;

-- 적용 전 함수 설정 · 트리거(적용 · 되돌림 뒤 같아야 한다)
create table public._rn_before as
  select p.oid, p.proname::text, p.prosecdef, p.proconfig, p.proacl, p.proowner, p.prolang from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.pronargs = 0
     and p.proname in ('posts_guard', 'events_guard', 'results_guard', 'result_entries_guard');
create table public._rn_trig_before as select * from public._rn_trig_now();

-- ===== 가짜 계정 · 자료(시스템 권한 — 트리거는 검사하지 않는다) =====
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000e0001', 'rn-owner@example.invalid',  'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000e0002', 'rn-songdo@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000e0001', '[가짜] 시험 총괄',   'owner',   null),
  ('00000000-0000-4000-8000-0000000e0002', '[가짜] 송도 관리자', 'manager', 'songdo');
insert into public.posts (id, type, center_id, title, status) overriding system value values
  (990002, 'story', 'songdo', '[가짜] rn 대기', 'pending'),
  (990003, 'story', 'songdo', '[가짜] rn 공개', 'published');
insert into public.events (id, center_id, kind, title, event_at, status) values
  ('00000000-0000-4000-8000-00000000e9e2', 'songdo', 'briefing', '[가짜] rn 공개 일정', now() + interval '10 days', 'published');
insert into public.result_entries (id, center_id, center_ids, category, institution, school_year, student_name, is_visible) values
  ('00000000-0000-4000-8000-00000000e9f1', 'songdo', '{songdo}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', false);

-- ===== 1xx 적용 전 =====
select public._rn_check(101, '적용 전 posts_guard md5 = 옛 값(저장소 또는 운영)', public._rn_md5('posts_guard') in ('6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7'));
select public._rn_check(102, '적용 전 events_guard md5 = 옛 값', public._rn_md5('events_guard') = '34cab33231097b0382934197b14adcb1');
select public._rn_check(103, '적용 전 results_guard md5 = 옛 값(저장소 또는 운영)', public._rn_md5('results_guard') in ('3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0'));
select public._rn_check(104, '적용 전 result_entries_guard md5 = 옛 값', public._rn_md5('result_entries_guard') = 'dc5c4003853ae9b03a0456630869edcd');
-- ===== 1xx 적용 전: 송도 관리자가 막히는 경우 — 오류 코드 42501 그대로, 안내 글은 옛 이름 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._rn_try(110, '1-1 글: 새 글 바로 공개', '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.posts (id, type, center_id, title, status) overriding system value values (990011, 'story', 'songdo', 'rn', 'published')$q$);
select public._rn_try(111, '1-2 글: 공개 글 고치기', '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.', $q$update public.posts set title = 'rn2' where id = 990003$q$);
select public._rn_try(112, '1-3 글: 확인 대기 글 지우기', '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.', $q$delete from public.posts where id = 990002$q$);
select public._rn_try(113, '1-4 일정: 새 일정 바로 공개', '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.events (center_id, kind, title, event_at, status) values ('songdo', 'briefing', 'rn', now() + interval '10 days', 'published')$q$);
select public._rn_try(114, '1-5 일정: 공개 일정 고치기', '공개된 일정은 원장님만 고칠 수 있습니다. 운영실은 내리기와 마감만 할 수 있습니다.', $q$update public.events set title = 'rn2' where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(115, '1-6 일정: 공개된 적 있는 일정 지우기', '확인 대기 중이거나 공개된 적이 있는 일정은 원장님만 지울 수 있습니다.', $q$delete from public.events where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(116, '1-7 옛 실적: 바로 공개', '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.results (center_id, year, category, is_visible) values ('songdo', 2026, '[가짜] 과학고', true)$q$);
select public._rn_try(117, '1-8 실적 줄: 바로 공개', '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', true)$q$);
select public._rn_try(118, '1-9 실적 줄: 다른 센터 함께 넣기', '운영실은 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 원장님께 요청하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo,cheongna}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', false)$q$);
select public._rn_try(119, '1-10 실적 줄: 보일 센터 바꾸기', '보일 센터는 원장님만 바꿀 수 있습니다.', $q$update public.result_entries set center_ids = '{songdo,cheongna}' where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
select public._rn_try(120, '1-11 실적 줄: 지우기', '실적 줄은 원장님만 지울 수 있습니다. 숨기기를 쓰세요.', $q$delete from public.result_entries where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 묶음 RN 적용(거래 안에서만) =====
-- ---- 묶음 RN 본문 시작 ----
do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;
create or replace function public.posts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin
  -- 시스템(SQL 편집기·마이그레이션)은 검사하지 않는다. 화면·Data API 는 anon / authenticated 로 들어온다.
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  -- 지우기 ------------------------------------------------------------
  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- 새 글 -------------------------------------------------------------
  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;          -- 작성자를 다른 사람으로 적을 수 없다
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  -- 고치기(UPDATE) ----------------------------------------------------
  reason := nullif(btrim(coalesce(new.return_reason, '')), '');

  -- 저장소가 적는 칸: 화면이 보낸 값은 버린다
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      -- 운영실: 공개된 글은 "내리기"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      -- 운영실: 확인 대기 중에는 "요청 취소"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  -- 상태가 바뀔 때 기록
  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;                       -- 다시 요청하면 지난 사유는 지운다
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      -- 원장님의 돌려보내기: 사유 한 줄 필수
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$$;
create or replace function public.events_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid    uuid := auth.uid();
  is_own boolean;
  reason text;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op <> 'DELETE' then new.is_visible := (new.status = 'published'); end if;
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    -- 호환: 상태 없이 "보이기"만 켜서 넣으면 공개 요청으로 본다
    if new.status = 'draft' and coalesce(new.is_visible, false) then new.status := 'published'; end if;
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null; new.return_reason := null;
    new.published_at := null;
    -- 마감 기록(①)
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
    if new.status = 'published' and not is_own then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.published_at := now();
    end if;
    new.is_visible := (new.status = 'published');
    return new;
  end if;

  -- UPDATE
  -- 호환: 상태는 그대로이고 "보이기"만 바뀌면 그 뜻으로 상태를 바꾼다
  if new.status = old.status and new.is_visible is distinct from old.is_visible then
    new.status := case when coalesce(new.is_visible, false) then 'published' else 'draft' end;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.requested_at  := old.requested_at;  new.requested_by := old.requested_by;
  new.reviewed_at   := old.reviewed_at;   new.reviewed_by  := old.reviewed_by;
  new.return_reason := old.return_reason; new.published_at := old.published_at;
  -- 마감 기록(①): 화면이 보낸 값은 버리고, 바뀔 때만 적는다
  new.closed_at := old.closed_at; new.closed_by := old.closed_by;
  if new.is_closed is distinct from old.is_closed then
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
  end if;

  if not is_own then
    if old.status in ('published', 'pending') then
      -- 운영실: 내용은 그대로. 상태는 그대로(마감만 바꿈) 또는 임시저장(내리기 · 요청 취소)만(②)
      if not (new.status = 'draft' or new.status = old.status)
         or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        if old.status = 'published' then
          raise exception '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.' using errcode = '42501';
        else
          raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
        end if;
      end if;
    elsif new.status = 'published' then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid; new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.return_reason := null;
      new.published_at := coalesce(old.published_at, now());
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason; new.reviewed_at := now(); new.reviewed_by := uid;
    end if;
  end if;

  new.is_visible := (new.status = 'published');
  return new;
end
$$;
create or replace function public.results_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 총괄 관리자만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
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
do $rn$
declare
  r record;
begin
  -- 적용 뒤 확인: 바꾼 뒤 본문 md5 가 기대값과 같아야 한다(다르면 거래째 취소).
  for r in
    select x.name, x.m_want, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                                from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', 'e59ae10e3663a41efe40ad422abae71e'),
    ('events_guard', '6d9c191cacd91450c797726efb169d38'),
    ('results_guard', '60499abef7daa4c84d96ef6f3e392c0b'),
    ('result_entries_guard', '4fc65d6924abc066f1984cd7519cb605')
      ) as x(name, m_want)
  loop
    if r.m_now is distinct from r.m_want then
      raise exception '바꾼 뒤 % 본문 md5 가 기대와 다릅니다(%). 거래를 취소합니다.', r.name, coalesce(left(r.m_now, 8), '없음') using errcode = '55000';
    end if;
  end loop;
end
$rn$;
-- ---- 묶음 RN 본문 끝 ----

-- ===== 2xx 적용 뒤 =====
select public._rn_check(201, '적용 뒤 posts_guard md5 = 새 값', public._rn_md5('posts_guard') = 'e59ae10e3663a41efe40ad422abae71e');
select public._rn_check(202, '적용 뒤 events_guard md5 = 새 값', public._rn_md5('events_guard') = '6d9c191cacd91450c797726efb169d38');
select public._rn_check(203, '적용 뒤 results_guard md5 = 새 값', public._rn_md5('results_guard') = '60499abef7daa4c84d96ef6f3e392c0b');
select public._rn_check(204, '적용 뒤 result_entries_guard md5 = 새 값', public._rn_md5('result_entries_guard') = '4fc65d6924abc066f1984cd7519cb605');
select public._rn_check(205, '적용 뒤 함수 넷의 security · search_path · 실행 권한 · 주인 · 언어 · 인자가 적용 전과 같음',
  (select count(*) = 4 from public._rn_before b join pg_proc p on p.oid = b.oid
    where p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl is not distinct from b.proacl
      and p.proowner = b.proowner and p.prolang = b.prolang and p.pronargs = 0 and p.prorettype = 'trigger'::regtype));
select public._rn_check(206, '적용 뒤 함수 넷을 부르는 트리거가 적용 전과 같음(이름 · 표 · 켜짐)',
  (select count(*) from public._rn_trig_now()) = (select count(*) from public._rn_trig_before)
  and not exists (select * from public._rn_trig_now() except select * from public._rn_trig_before));
select public._rn_check(207, '적용 뒤 함수 넷의 raise exception 글에 원장 · 운영실 · 실장 없음',
  not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.pronargs = 0
     and p.proname in ('posts_guard', 'events_guard', 'results_guard', 'result_entries_guard')
     and p.prosrc ~ 'raise exception ''[^'']*(원장|운영실|실장)'));

-- ===== 3xx 적용 뒤: 송도 관리자가 막히는 경우 — 오류 코드 42501 그대로, 안내 글은 새 이름 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._rn_try(310, '3-1 글: 새 글 바로 공개', '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.posts (id, type, center_id, title, status) overriding system value values (990011, 'story', 'songdo', 'rn', 'published')$q$);
select public._rn_try(311, '3-2 글: 공개 글 고치기', '공개된 글은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.', $q$update public.posts set title = 'rn2' where id = 990003$q$);
select public._rn_try(312, '3-3 글: 확인 대기 글 지우기', '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.', $q$delete from public.posts where id = 990002$q$);
select public._rn_try(313, '3-4 일정: 새 일정 바로 공개', '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.events (center_id, kind, title, event_at, status) values ('songdo', 'briefing', 'rn', now() + interval '10 days', 'published')$q$);
select public._rn_try(314, '3-5 일정: 공개 일정 고치기', '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.', $q$update public.events set title = 'rn2' where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(315, '3-6 일정: 공개된 적 있는 일정 지우기', '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.', $q$delete from public.events where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(316, '3-7 옛 실적: 바로 공개', '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.results (center_id, year, category, is_visible) values ('songdo', 2026, '[가짜] 과학고', true)$q$);
select public._rn_try(317, '3-8 실적 줄: 바로 공개', '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', true)$q$);
select public._rn_try(318, '3-9 실적 줄: 다른 센터 함께 넣기', '센터 관리자는 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 총괄 관리자에게 요청하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo,cheongna}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', false)$q$);
select public._rn_try(319, '3-10 실적 줄: 보일 센터 바꾸기', '보일 센터는 총괄 관리자만 바꿀 수 있습니다.', $q$update public.result_entries set center_ids = '{songdo,cheongna}' where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
select public._rn_try(320, '3-11 실적 줄: 지우기', '실적 줄은 총괄 관리자만 지울 수 있습니다. 숨기기를 쓰세요.', $q$delete from public.result_entries where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 4xx 다시 적용(이미 새 값 — 같은 정의를 다시 넣는다) =====
-- ---- 묶음 RN 본문 다시 시작 ----
do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;
create or replace function public.posts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin
  -- 시스템(SQL 편집기·마이그레이션)은 검사하지 않는다. 화면·Data API 는 anon / authenticated 로 들어온다.
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  -- 지우기 ------------------------------------------------------------
  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- 새 글 -------------------------------------------------------------
  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;          -- 작성자를 다른 사람으로 적을 수 없다
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  -- 고치기(UPDATE) ----------------------------------------------------
  reason := nullif(btrim(coalesce(new.return_reason, '')), '');

  -- 저장소가 적는 칸: 화면이 보낸 값은 버린다
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      -- 운영실: 공개된 글은 "내리기"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      -- 운영실: 확인 대기 중에는 "요청 취소"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  -- 상태가 바뀔 때 기록
  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;                       -- 다시 요청하면 지난 사유는 지운다
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      -- 원장님의 돌려보내기: 사유 한 줄 필수
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$$;
create or replace function public.events_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid    uuid := auth.uid();
  is_own boolean;
  reason text;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op <> 'DELETE' then new.is_visible := (new.status = 'published'); end if;
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    -- 호환: 상태 없이 "보이기"만 켜서 넣으면 공개 요청으로 본다
    if new.status = 'draft' and coalesce(new.is_visible, false) then new.status := 'published'; end if;
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null; new.return_reason := null;
    new.published_at := null;
    -- 마감 기록(①)
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
    if new.status = 'published' and not is_own then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.published_at := now();
    end if;
    new.is_visible := (new.status = 'published');
    return new;
  end if;

  -- UPDATE
  -- 호환: 상태는 그대로이고 "보이기"만 바뀌면 그 뜻으로 상태를 바꾼다
  if new.status = old.status and new.is_visible is distinct from old.is_visible then
    new.status := case when coalesce(new.is_visible, false) then 'published' else 'draft' end;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.requested_at  := old.requested_at;  new.requested_by := old.requested_by;
  new.reviewed_at   := old.reviewed_at;   new.reviewed_by  := old.reviewed_by;
  new.return_reason := old.return_reason; new.published_at := old.published_at;
  -- 마감 기록(①): 화면이 보낸 값은 버리고, 바뀔 때만 적는다
  new.closed_at := old.closed_at; new.closed_by := old.closed_by;
  if new.is_closed is distinct from old.is_closed then
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
  end if;

  if not is_own then
    if old.status in ('published', 'pending') then
      -- 운영실: 내용은 그대로. 상태는 그대로(마감만 바꿈) 또는 임시저장(내리기 · 요청 취소)만(②)
      if not (new.status = 'draft' or new.status = old.status)
         or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        if old.status = 'published' then
          raise exception '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.' using errcode = '42501';
        else
          raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
        end if;
      end if;
    elsif new.status = 'published' then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid; new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.return_reason := null;
      new.published_at := coalesce(old.published_at, now());
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason; new.reviewed_at := now(); new.reviewed_by := uid;
    end if;
  end if;

  new.is_visible := (new.status = 'published');
  return new;
end
$$;
create or replace function public.results_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 총괄 관리자만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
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
do $rn$
declare
  r record;
begin
  -- 적용 뒤 확인: 바꾼 뒤 본문 md5 가 기대값과 같아야 한다(다르면 거래째 취소).
  for r in
    select x.name, x.m_want, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                                from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', 'e59ae10e3663a41efe40ad422abae71e'),
    ('events_guard', '6d9c191cacd91450c797726efb169d38'),
    ('results_guard', '60499abef7daa4c84d96ef6f3e392c0b'),
    ('result_entries_guard', '4fc65d6924abc066f1984cd7519cb605')
      ) as x(name, m_want)
  loop
    if r.m_now is distinct from r.m_want then
      raise exception '바꾼 뒤 % 본문 md5 가 기대와 다릅니다(%). 거래를 취소합니다.', r.name, coalesce(left(r.m_now, 8), '없음') using errcode = '55000';
    end if;
  end loop;
end
$rn$;
-- ---- 묶음 RN 본문 다시 끝 ----
select public._rn_check(401, '다시 적용 뒤 posts_guard md5 = 새 값', public._rn_md5('posts_guard') = 'e59ae10e3663a41efe40ad422abae71e');
select public._rn_check(402, '다시 적용 뒤 events_guard md5 = 새 값', public._rn_md5('events_guard') = '6d9c191cacd91450c797726efb169d38');
select public._rn_check(403, '다시 적용 뒤 results_guard md5 = 새 값', public._rn_md5('results_guard') = '60499abef7daa4c84d96ef6f3e392c0b');
select public._rn_check(404, '다시 적용 뒤 result_entries_guard md5 = 새 값', public._rn_md5('result_entries_guard') = '4fc65d6924abc066f1984cd7519cb605');

-- ===== 묶음 RN 되돌림 =====
-- ---- 되돌림 RN 본문 시작 ----
do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 되돌리기 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;
create or replace function public.posts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin
  -- 시스템(SQL 편집기·마이그레이션)은 검사하지 않는다. 화면·Data API 는 anon / authenticated 로 들어온다.
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  -- 지우기 ------------------------------------------------------------
  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- 새 글 -------------------------------------------------------------
  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;          -- 작성자를 다른 사람으로 적을 수 없다
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  -- 고치기(UPDATE) ----------------------------------------------------
  reason := nullif(btrim(coalesce(new.return_reason, '')), '');

  -- 저장소가 적는 칸: 화면이 보낸 값은 버린다
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      -- 운영실: 공개된 글은 "내리기"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      -- 운영실: 확인 대기 중에는 "요청 취소"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  -- 상태가 바뀔 때 기록
  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;                       -- 다시 요청하면 지난 사유는 지운다
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      -- 원장님의 돌려보내기: 사유 한 줄 필수
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$$;
create or replace function public.events_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid    uuid := auth.uid();
  is_own boolean;
  reason text;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op <> 'DELETE' then new.is_visible := (new.status = 'published'); end if;
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 일정은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    -- 호환: 상태 없이 "보이기"만 켜서 넣으면 공개 요청으로 본다
    if new.status = 'draft' and coalesce(new.is_visible, false) then new.status := 'published'; end if;
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null; new.return_reason := null;
    new.published_at := null;
    -- 마감 기록(①)
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
    if new.status = 'published' and not is_own then
      raise exception '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.published_at := now();
    end if;
    new.is_visible := (new.status = 'published');
    return new;
  end if;

  -- UPDATE
  -- 호환: 상태는 그대로이고 "보이기"만 바뀌면 그 뜻으로 상태를 바꾼다
  if new.status = old.status and new.is_visible is distinct from old.is_visible then
    new.status := case when coalesce(new.is_visible, false) then 'published' else 'draft' end;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.requested_at  := old.requested_at;  new.requested_by := old.requested_by;
  new.reviewed_at   := old.reviewed_at;   new.reviewed_by  := old.reviewed_by;
  new.return_reason := old.return_reason; new.published_at := old.published_at;
  -- 마감 기록(①): 화면이 보낸 값은 버리고, 바뀔 때만 적는다
  new.closed_at := old.closed_at; new.closed_by := old.closed_by;
  if new.is_closed is distinct from old.is_closed then
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
  end if;

  if not is_own then
    if old.status in ('published', 'pending') then
      -- 운영실: 내용은 그대로. 상태는 그대로(마감만 바꿈) 또는 임시저장(내리기 · 요청 취소)만(②)
      if not (new.status = 'draft' or new.status = old.status)
         or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        if old.status = 'published' then
          raise exception '공개된 일정은 원장님만 고칠 수 있습니다. 운영실은 내리기와 마감만 할 수 있습니다.' using errcode = '42501';
        else
          raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
        end if;
      end if;
    elsif new.status = 'published' then
      raise exception '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid; new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.return_reason := null;
      new.published_at := coalesce(old.published_at, now());
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason; new.reviewed_at := now(); new.reviewed_by := uid;
    end if;
  end if;

  new.is_visible := (new.status = 'published');
  return new;
end
$$;
create or replace function public.results_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 원장님만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 원장님만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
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
do $rn$
declare
  r record;
begin
  -- 되돌린 뒤 확인: 바꾼 뒤 본문 md5 가 기대값과 같아야 한다(다르면 거래째 취소).
  for r in
    select x.name, x.m_want, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                                from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', '6d0f3324dd0518d25052dd20db0c89ed'),
    ('events_guard', '34cab33231097b0382934197b14adcb1'),
    ('results_guard', '3775edc901e339814acac07531e89767'),
    ('result_entries_guard', 'dc5c4003853ae9b03a0456630869edcd')
      ) as x(name, m_want)
  loop
    if r.m_now is distinct from r.m_want then
      raise exception '바꾼 뒤 % 본문 md5 가 기대와 다릅니다(%). 거래를 취소합니다.', r.name, coalesce(left(r.m_now, 8), '없음') using errcode = '55000';
    end if;
  end loop;
end
$rn$;
-- ---- 되돌림 RN 본문 끝 ----

-- ===== 5xx 되돌림 뒤 =====
select public._rn_check(501, '되돌림 뒤 posts_guard md5 = 옛 값', public._rn_md5('posts_guard') = '6d0f3324dd0518d25052dd20db0c89ed');
select public._rn_check(502, '되돌림 뒤 events_guard md5 = 옛 값', public._rn_md5('events_guard') = '34cab33231097b0382934197b14adcb1');
select public._rn_check(503, '되돌림 뒤 results_guard md5 = 옛 값', public._rn_md5('results_guard') = '3775edc901e339814acac07531e89767');
select public._rn_check(504, '되돌림 뒤 result_entries_guard md5 = 옛 값', public._rn_md5('result_entries_guard') = 'dc5c4003853ae9b03a0456630869edcd');
select public._rn_check(505, '되돌림 뒤 함수 넷의 security · search_path · 실행 권한 · 주인 · 언어 · 인자가 적용 전과 같음',
  (select count(*) = 4 from public._rn_before b join pg_proc p on p.oid = b.oid
    where p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl is not distinct from b.proacl
      and p.proowner = b.proowner and p.prolang = b.prolang and p.pronargs = 0 and p.prorettype = 'trigger'::regtype));
select public._rn_check(506, '되돌림 뒤 함수 넷을 부르는 트리거가 적용 전과 같음(이름 · 표 · 켜짐)',
  (select count(*) from public._rn_trig_now()) = (select count(*) from public._rn_trig_before)
  and not exists (select * from public._rn_trig_now() except select * from public._rn_trig_before));

-- ===== 6xx 되돌림 뒤: 송도 관리자가 막히는 경우 — 오류 코드 42501 그대로, 안내 글은 옛 이름 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._rn_try(610, '6-1 글: 새 글 바로 공개', '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.posts (id, type, center_id, title, status) overriding system value values (990011, 'story', 'songdo', 'rn', 'published')$q$);
select public._rn_try(611, '6-2 글: 공개 글 고치기', '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.', $q$update public.posts set title = 'rn2' where id = 990003$q$);
select public._rn_try(612, '6-3 글: 확인 대기 글 지우기', '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.', $q$delete from public.posts where id = 990002$q$);
select public._rn_try(613, '6-4 일정: 새 일정 바로 공개', '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.events (center_id, kind, title, event_at, status) values ('songdo', 'briefing', 'rn', now() + interval '10 days', 'published')$q$);
select public._rn_try(614, '6-5 일정: 공개 일정 고치기', '공개된 일정은 원장님만 고칠 수 있습니다. 운영실은 내리기와 마감만 할 수 있습니다.', $q$update public.events set title = 'rn2' where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(615, '6-6 일정: 공개된 적 있는 일정 지우기', '확인 대기 중이거나 공개된 적이 있는 일정은 원장님만 지울 수 있습니다.', $q$delete from public.events where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(616, '6-7 옛 실적: 바로 공개', '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.results (center_id, year, category, is_visible) values ('songdo', 2026, '[가짜] 과학고', true)$q$);
select public._rn_try(617, '6-8 실적 줄: 바로 공개', '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', true)$q$);
select public._rn_try(618, '6-9 실적 줄: 다른 센터 함께 넣기', '운영실은 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 원장님께 요청하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo,cheongna}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', false)$q$);
select public._rn_try(619, '6-10 실적 줄: 보일 센터 바꾸기', '보일 센터는 원장님만 바꿀 수 있습니다.', $q$update public.result_entries set center_ids = '{songdo,cheongna}' where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
select public._rn_try(620, '6-11 실적 줄: 지우기', '실적 줄은 원장님만 지울 수 있습니다. 숨기기를 쓰세요.', $q$delete from public.result_entries where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ===== 7xx 본문이 저장소와 다르면 멈춤(바꾼 것은 시험 안에서 되돌린다) =====
select public._rn_stop(701, '적용 확인: posts_guard search_path 를 바꿈 → 55000', $t$alter function public.posts_guard() set search_path = public, pg_temp$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_stop(702, '적용 확인: events_guard 본문 주석 한 글자를 바꿈 → 55000', $t$do $d$ begin execute replace(pg_get_functiondef('public.events_guard()'::regprocedure), '-- 호환', '-- 호환 '); end $d$$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_stop(703, '적용 확인: result_entries_guard 가 없음 → 55000', $t$drop function public.result_entries_guard() cascade$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_stop(711, '되돌림 확인: posts_guard search_path 를 바꿈 → 55000', $t$alter function public.posts_guard() set search_path = public, pg_temp$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 되돌리기 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_stop(712, '되돌림 확인: events_guard 본문 주석 한 글자를 바꿈 → 55000', $t$do $d$ begin execute replace(pg_get_functiondef('public.events_guard()'::regprocedure), '-- 호환', '-- 호환 '); end $d$$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 되돌리기 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_stop(713, '되돌림 확인: result_entries_guard 가 없음 → 55000', $t$drop function public.result_entries_guard() cascade$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 되돌리기 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_check(7201, '멈춤 시험 뒤 그대로 posts_guard md5 = 옛 값', public._rn_md5('posts_guard') = '6d0f3324dd0518d25052dd20db0c89ed');
select public._rn_check(7202, '멈춤 시험 뒤 그대로 events_guard md5 = 옛 값', public._rn_md5('events_guard') = '34cab33231097b0382934197b14adcb1');
select public._rn_check(7203, '멈춤 시험 뒤 그대로 results_guard md5 = 옛 값', public._rn_md5('results_guard') = '3775edc901e339814acac07531e89767');
select public._rn_check(7204, '멈춤 시험 뒤 그대로 result_entries_guard md5 = 옛 값', public._rn_md5('result_entries_guard') = 'dc5c4003853ae9b03a0456630869edcd');

-- ===== 80xx~87xx 운영 본문(2026-12-18 총괄 읽기 전용 대조, pg_get_functiondef 원문) 위에서 =====
-- 운영의 posts_guard · results_guard 는 저장소 옛 본문에서 주석 줄 · 줄 끝 주석 · 빈 줄만 빠진 모양이다. 그 본문을 넣고 같은 묶음을 돌린다.
-- ---- 운영 본문 2026-12-18 시작 ----
CREATE OR REPLACE FUNCTION public.posts_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$function$
;
CREATE OR REPLACE FUNCTION public.results_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 원장님만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 원장님만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$function$
;
-- ---- 운영 본문 2026-12-18 끝 ----
select public._rn_check(8001, '운영 본문 posts_guard md5 = 운영 옛 값', public._rn_md5('posts_guard') = '01cbd6aa6f371a955cc25beb942736a7');
select public._rn_check(8002, '운영 본문 results_guard md5 = 운영 옛 값', public._rn_md5('results_guard') = '5325eaf35cd33d7a788e7d50a04102b0');
-- ===== 80xx 운영 본문 위(적용 전): 송도 관리자가 막히는 경우 — 오류 코드 42501 그대로, 안내 글은 옛 이름 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._rn_try(8010, '80-1 글: 새 글 바로 공개', '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.posts (id, type, center_id, title, status) overriding system value values (990011, 'story', 'songdo', 'rn', 'published')$q$);
select public._rn_try(8011, '80-2 글: 공개 글 고치기', '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.', $q$update public.posts set title = 'rn2' where id = 990003$q$);
select public._rn_try(8012, '80-3 글: 확인 대기 글 지우기', '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.', $q$delete from public.posts where id = 990002$q$);
select public._rn_try(8013, '80-4 일정: 새 일정 바로 공개', '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.events (center_id, kind, title, event_at, status) values ('songdo', 'briefing', 'rn', now() + interval '10 days', 'published')$q$);
select public._rn_try(8014, '80-5 일정: 공개 일정 고치기', '공개된 일정은 원장님만 고칠 수 있습니다. 운영실은 내리기와 마감만 할 수 있습니다.', $q$update public.events set title = 'rn2' where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(8015, '80-6 일정: 공개된 적 있는 일정 지우기', '확인 대기 중이거나 공개된 적이 있는 일정은 원장님만 지울 수 있습니다.', $q$delete from public.events where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(8016, '80-7 옛 실적: 바로 공개', '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.results (center_id, year, category, is_visible) values ('songdo', 2026, '[가짜] 과학고', true)$q$);
select public._rn_try(8017, '80-8 실적 줄: 바로 공개', '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', true)$q$);
select public._rn_try(8018, '80-9 실적 줄: 다른 센터 함께 넣기', '운영실은 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 원장님께 요청하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo,cheongna}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', false)$q$);
select public._rn_try(8019, '80-10 실적 줄: 보일 센터 바꾸기', '보일 센터는 원장님만 바꿀 수 있습니다.', $q$update public.result_entries set center_ids = '{songdo,cheongna}' where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
select public._rn_try(8020, '80-11 실적 줄: 지우기', '실적 줄은 원장님만 지울 수 있습니다. 숨기기를 쓰세요.', $q$delete from public.result_entries where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
reset role;
select set_config('request.jwt.claims', '', true);

-- ---- 묶음 RN 본문 운영 시작 ----
do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;
create or replace function public.posts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin
  -- 시스템(SQL 편집기·마이그레이션)은 검사하지 않는다. 화면·Data API 는 anon / authenticated 로 들어온다.
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  -- 지우기 ------------------------------------------------------------
  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- 새 글 -------------------------------------------------------------
  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;          -- 작성자를 다른 사람으로 적을 수 없다
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  -- 고치기(UPDATE) ----------------------------------------------------
  reason := nullif(btrim(coalesce(new.return_reason, '')), '');

  -- 저장소가 적는 칸: 화면이 보낸 값은 버린다
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      -- 운영실: 공개된 글은 "내리기"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      -- 운영실: 확인 대기 중에는 "요청 취소"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  -- 상태가 바뀔 때 기록
  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;                       -- 다시 요청하면 지난 사유는 지운다
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      -- 원장님의 돌려보내기: 사유 한 줄 필수
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$$;
create or replace function public.events_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid    uuid := auth.uid();
  is_own boolean;
  reason text;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op <> 'DELETE' then new.is_visible := (new.status = 'published'); end if;
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    -- 호환: 상태 없이 "보이기"만 켜서 넣으면 공개 요청으로 본다
    if new.status = 'draft' and coalesce(new.is_visible, false) then new.status := 'published'; end if;
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null; new.return_reason := null;
    new.published_at := null;
    -- 마감 기록(①)
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
    if new.status = 'published' and not is_own then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.published_at := now();
    end if;
    new.is_visible := (new.status = 'published');
    return new;
  end if;

  -- UPDATE
  -- 호환: 상태는 그대로이고 "보이기"만 바뀌면 그 뜻으로 상태를 바꾼다
  if new.status = old.status and new.is_visible is distinct from old.is_visible then
    new.status := case when coalesce(new.is_visible, false) then 'published' else 'draft' end;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.requested_at  := old.requested_at;  new.requested_by := old.requested_by;
  new.reviewed_at   := old.reviewed_at;   new.reviewed_by  := old.reviewed_by;
  new.return_reason := old.return_reason; new.published_at := old.published_at;
  -- 마감 기록(①): 화면이 보낸 값은 버리고, 바뀔 때만 적는다
  new.closed_at := old.closed_at; new.closed_by := old.closed_by;
  if new.is_closed is distinct from old.is_closed then
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
  end if;

  if not is_own then
    if old.status in ('published', 'pending') then
      -- 운영실: 내용은 그대로. 상태는 그대로(마감만 바꿈) 또는 임시저장(내리기 · 요청 취소)만(②)
      if not (new.status = 'draft' or new.status = old.status)
         or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        if old.status = 'published' then
          raise exception '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.' using errcode = '42501';
        else
          raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
        end if;
      end if;
    elsif new.status = 'published' then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid; new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.return_reason := null;
      new.published_at := coalesce(old.published_at, now());
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason; new.reviewed_at := now(); new.reviewed_by := uid;
    end if;
  end if;

  new.is_visible := (new.status = 'published');
  return new;
end
$$;
create or replace function public.results_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 총괄 관리자만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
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
do $rn$
declare
  r record;
begin
  -- 적용 뒤 확인: 바꾼 뒤 본문 md5 가 기대값과 같아야 한다(다르면 거래째 취소).
  for r in
    select x.name, x.m_want, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                                from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', 'e59ae10e3663a41efe40ad422abae71e'),
    ('events_guard', '6d9c191cacd91450c797726efb169d38'),
    ('results_guard', '60499abef7daa4c84d96ef6f3e392c0b'),
    ('result_entries_guard', '4fc65d6924abc066f1984cd7519cb605')
      ) as x(name, m_want)
  loop
    if r.m_now is distinct from r.m_want then
      raise exception '바꾼 뒤 % 본문 md5 가 기대와 다릅니다(%). 거래를 취소합니다.', r.name, coalesce(left(r.m_now, 8), '없음') using errcode = '55000';
    end if;
  end loop;
end
$rn$;
-- ---- 묶음 RN 본문 운영 끝 ----
select public._rn_check(8101, '운영 본문에서 적용 뒤 posts_guard md5 = 새 값', public._rn_md5('posts_guard') = 'e59ae10e3663a41efe40ad422abae71e');
select public._rn_check(8102, '운영 본문에서 적용 뒤 events_guard md5 = 새 값', public._rn_md5('events_guard') = '6d9c191cacd91450c797726efb169d38');
select public._rn_check(8103, '운영 본문에서 적용 뒤 results_guard md5 = 새 값', public._rn_md5('results_guard') = '60499abef7daa4c84d96ef6f3e392c0b');
select public._rn_check(8104, '운영 본문에서 적용 뒤 result_entries_guard md5 = 새 값', public._rn_md5('result_entries_guard') = '4fc65d6924abc066f1984cd7519cb605');
select public._rn_check(8105, '운영 본문에서 적용 뒤 함수 넷의 security · search_path · 실행 권한 · 주인 · 언어 · 인자가 적용 전과 같음',
  (select count(*) = 4 from public._rn_before b join pg_proc p on p.oid = b.oid
    where p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl is not distinct from b.proacl
      and p.proowner = b.proowner and p.prolang = b.prolang and p.pronargs = 0 and p.prorettype = 'trigger'::regtype));
select public._rn_check(8106, '운영 본문에서 적용 뒤 함수 넷을 부르는 트리거가 적용 전과 같음(이름 · 표 · 켜짐)',
  (select count(*) from public._rn_trig_now()) = (select count(*) from public._rn_trig_before)
  and not exists (select * from public._rn_trig_now() except select * from public._rn_trig_before));
-- ===== 82xx 운영 본문에서 적용 뒤: 송도 관리자가 막히는 경우 — 오류 코드 42501 그대로, 안내 글은 새 이름 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._rn_try(8210, '82-1 글: 새 글 바로 공개', '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.posts (id, type, center_id, title, status) overriding system value values (990011, 'story', 'songdo', 'rn', 'published')$q$);
select public._rn_try(8211, '82-2 글: 공개 글 고치기', '공개된 글은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.', $q$update public.posts set title = 'rn2' where id = 990003$q$);
select public._rn_try(8212, '82-3 글: 확인 대기 글 지우기', '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.', $q$delete from public.posts where id = 990002$q$);
select public._rn_try(8213, '82-4 일정: 새 일정 바로 공개', '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.events (center_id, kind, title, event_at, status) values ('songdo', 'briefing', 'rn', now() + interval '10 days', 'published')$q$);
select public._rn_try(8214, '82-5 일정: 공개 일정 고치기', '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.', $q$update public.events set title = 'rn2' where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(8215, '82-6 일정: 공개된 적 있는 일정 지우기', '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.', $q$delete from public.events where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(8216, '82-7 옛 실적: 바로 공개', '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.results (center_id, year, category, is_visible) values ('songdo', 2026, '[가짜] 과학고', true)$q$);
select public._rn_try(8217, '82-8 실적 줄: 바로 공개', '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', true)$q$);
select public._rn_try(8218, '82-9 실적 줄: 다른 센터 함께 넣기', '센터 관리자는 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 총괄 관리자에게 요청하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo,cheongna}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', false)$q$);
select public._rn_try(8219, '82-10 실적 줄: 보일 센터 바꾸기', '보일 센터는 총괄 관리자만 바꿀 수 있습니다.', $q$update public.result_entries set center_ids = '{songdo,cheongna}' where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
select public._rn_try(8220, '82-11 실적 줄: 지우기', '실적 줄은 총괄 관리자만 지울 수 있습니다. 숨기기를 쓰세요.', $q$delete from public.result_entries where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
reset role;
select set_config('request.jwt.claims', '', true);
-- ---- 묶음 RN 본문 운영 다시 시작 ----
do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;
create or replace function public.posts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin
  -- 시스템(SQL 편집기·마이그레이션)은 검사하지 않는다. 화면·Data API 는 anon / authenticated 로 들어온다.
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  -- 지우기 ------------------------------------------------------------
  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- 새 글 -------------------------------------------------------------
  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;          -- 작성자를 다른 사람으로 적을 수 없다
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  -- 고치기(UPDATE) ----------------------------------------------------
  reason := nullif(btrim(coalesce(new.return_reason, '')), '');

  -- 저장소가 적는 칸: 화면이 보낸 값은 버린다
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      -- 운영실: 공개된 글은 "내리기"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      -- 운영실: 확인 대기 중에는 "요청 취소"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  -- 상태가 바뀔 때 기록
  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;                       -- 다시 요청하면 지난 사유는 지운다
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      -- 원장님의 돌려보내기: 사유 한 줄 필수
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$$;
create or replace function public.events_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid    uuid := auth.uid();
  is_own boolean;
  reason text;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op <> 'DELETE' then new.is_visible := (new.status = 'published'); end if;
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 일정은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    -- 호환: 상태 없이 "보이기"만 켜서 넣으면 공개 요청으로 본다
    if new.status = 'draft' and coalesce(new.is_visible, false) then new.status := 'published'; end if;
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null; new.return_reason := null;
    new.published_at := null;
    -- 마감 기록(①)
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
    if new.status = 'published' and not is_own then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.published_at := now();
    end if;
    new.is_visible := (new.status = 'published');
    return new;
  end if;

  -- UPDATE
  -- 호환: 상태는 그대로이고 "보이기"만 바뀌면 그 뜻으로 상태를 바꾼다
  if new.status = old.status and new.is_visible is distinct from old.is_visible then
    new.status := case when coalesce(new.is_visible, false) then 'published' else 'draft' end;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.requested_at  := old.requested_at;  new.requested_by := old.requested_by;
  new.reviewed_at   := old.reviewed_at;   new.reviewed_by  := old.reviewed_by;
  new.return_reason := old.return_reason; new.published_at := old.published_at;
  -- 마감 기록(①): 화면이 보낸 값은 버리고, 바뀔 때만 적는다
  new.closed_at := old.closed_at; new.closed_by := old.closed_by;
  if new.is_closed is distinct from old.is_closed then
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
  end if;

  if not is_own then
    if old.status in ('published', 'pending') then
      -- 운영실: 내용은 그대로. 상태는 그대로(마감만 바꿈) 또는 임시저장(내리기 · 요청 취소)만(②)
      if not (new.status = 'draft' or new.status = old.status)
         or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        if old.status = 'published' then
          raise exception '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기와 마감만 할 수 있습니다.' using errcode = '42501';
        else
          raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
        end if;
      end if;
    elsif new.status = 'published' then
      raise exception '일정 공개는 총괄 관리자만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid; new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.return_reason := null;
      new.published_at := coalesce(old.published_at, now());
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason; new.reviewed_at := now(); new.reviewed_by := uid;
    end if;
  end if;

  new.is_visible := (new.status = 'published');
  return new;
end
$$;
create or replace function public.results_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 총괄 관리자만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 총괄 관리자만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 총괄 관리자만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 총괄 관리자만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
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
do $rn$
declare
  r record;
begin
  -- 적용 뒤 확인: 바꾼 뒤 본문 md5 가 기대값과 같아야 한다(다르면 거래째 취소).
  for r in
    select x.name, x.m_want, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                                from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', 'e59ae10e3663a41efe40ad422abae71e'),
    ('events_guard', '6d9c191cacd91450c797726efb169d38'),
    ('results_guard', '60499abef7daa4c84d96ef6f3e392c0b'),
    ('result_entries_guard', '4fc65d6924abc066f1984cd7519cb605')
      ) as x(name, m_want)
  loop
    if r.m_now is distinct from r.m_want then
      raise exception '바꾼 뒤 % 본문 md5 가 기대와 다릅니다(%). 거래를 취소합니다.', r.name, coalesce(left(r.m_now, 8), '없음') using errcode = '55000';
    end if;
  end loop;
end
$rn$;
-- ---- 묶음 RN 본문 운영 다시 끝 ----
select public._rn_check(8301, '운영 본문에서 다시 적용 뒤 posts_guard md5 = 새 값', public._rn_md5('posts_guard') = 'e59ae10e3663a41efe40ad422abae71e');
select public._rn_check(8302, '운영 본문에서 다시 적용 뒤 events_guard md5 = 새 값', public._rn_md5('events_guard') = '6d9c191cacd91450c797726efb169d38');
select public._rn_check(8303, '운영 본문에서 다시 적용 뒤 results_guard md5 = 새 값', public._rn_md5('results_guard') = '60499abef7daa4c84d96ef6f3e392c0b');
select public._rn_check(8304, '운영 본문에서 다시 적용 뒤 result_entries_guard md5 = 새 값', public._rn_md5('result_entries_guard') = '4fc65d6924abc066f1984cd7519cb605');
-- ---- 되돌림 RN 본문 운영 시작 ----
do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 되돌리기 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;
create or replace function public.posts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin
  -- 시스템(SQL 편집기·마이그레이션)은 검사하지 않는다. 화면·Data API 는 anon / authenticated 로 들어온다.
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  -- 지우기 ------------------------------------------------------------
  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  -- 새 글 -------------------------------------------------------------
  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;          -- 작성자를 다른 사람으로 적을 수 없다
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  -- 고치기(UPDATE) ----------------------------------------------------
  reason := nullif(btrim(coalesce(new.return_reason, '')), '');

  -- 저장소가 적는 칸: 화면이 보낸 값은 버린다
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      -- 운영실: 공개된 글은 "내리기"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      -- 운영실: 확인 대기 중에는 "요청 취소"(→ 임시저장)만, 내용은 그대로
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  -- 상태가 바뀔 때 기록
  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;                       -- 다시 요청하면 지난 사유는 지운다
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      -- 원장님의 돌려보내기: 사유 한 줄 필수
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$$;
create or replace function public.events_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  uid    uuid := auth.uid();
  is_own boolean;
  reason text;
begin
  if current_user not in ('anon', 'authenticated') then
    if tg_op <> 'DELETE' then new.is_visible := (new.status = 'published'); end if;
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 일정은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    -- 호환: 상태 없이 "보이기"만 켜서 넣으면 공개 요청으로 본다
    if new.status = 'draft' and coalesce(new.is_visible, false) then new.status := 'published'; end if;
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null; new.return_reason := null;
    new.published_at := null;
    -- 마감 기록(①)
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
    if new.status = 'published' and not is_own then
      raise exception '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.published_at := now();
    end if;
    new.is_visible := (new.status = 'published');
    return new;
  end if;

  -- UPDATE
  -- 호환: 상태는 그대로이고 "보이기"만 바뀌면 그 뜻으로 상태를 바꾼다
  if new.status = old.status and new.is_visible is distinct from old.is_visible then
    new.status := case when coalesce(new.is_visible, false) then 'published' else 'draft' end;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.requested_at  := old.requested_at;  new.requested_by := old.requested_by;
  new.reviewed_at   := old.reviewed_at;   new.reviewed_by  := old.reviewed_by;
  new.return_reason := old.return_reason; new.published_at := old.published_at;
  -- 마감 기록(①): 화면이 보낸 값은 버리고, 바뀔 때만 적는다
  new.closed_at := old.closed_at; new.closed_by := old.closed_by;
  if new.is_closed is distinct from old.is_closed then
    if new.is_closed then new.closed_at := now(); new.closed_by := uid;
    else new.closed_at := null; new.closed_by := null; end if;
  end if;

  if not is_own then
    if old.status in ('published', 'pending') then
      -- 운영실: 내용은 그대로. 상태는 그대로(마감만 바꿈) 또는 임시저장(내리기 · 요청 취소)만(②)
      if not (new.status = 'draft' or new.status = old.status)
         or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        if old.status = 'published' then
          raise exception '공개된 일정은 원장님만 고칠 수 있습니다. 운영실은 내리기와 마감만 할 수 있습니다.' using errcode = '42501';
        else
          raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
        end if;
      end if;
    elsif new.status = 'published' then
      raise exception '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid; new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now(); new.reviewed_by := uid; new.return_reason := null;
      new.published_at := coalesce(old.published_at, now());
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason; new.reviewed_at := now(); new.reviewed_by := uid;
    end if;
  end if;

  new.is_visible := (new.status = 'published');
  return new;
end
$$;
create or replace function public.results_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  -- UPDATE
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 원장님만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 원장님만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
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
do $rn$
declare
  r record;
begin
  -- 되돌린 뒤 확인: 바꾼 뒤 본문 md5 가 기대값과 같아야 한다(다르면 거래째 취소).
  for r in
    select x.name, x.m_want, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                                from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', '6d0f3324dd0518d25052dd20db0c89ed'),
    ('events_guard', '34cab33231097b0382934197b14adcb1'),
    ('results_guard', '3775edc901e339814acac07531e89767'),
    ('result_entries_guard', 'dc5c4003853ae9b03a0456630869edcd')
      ) as x(name, m_want)
  loop
    if r.m_now is distinct from r.m_want then
      raise exception '바꾼 뒤 % 본문 md5 가 기대와 다릅니다(%). 거래를 취소합니다.', r.name, coalesce(left(r.m_now, 8), '없음') using errcode = '55000';
    end if;
  end loop;
end
$rn$;
-- ---- 되돌림 RN 본문 운영 끝 ----
select public._rn_check(8401, '운영 본문에서 되돌림 뒤(저장소 옛 본문) posts_guard md5 = 옛 값', public._rn_md5('posts_guard') = '6d0f3324dd0518d25052dd20db0c89ed');
select public._rn_check(8402, '운영 본문에서 되돌림 뒤(저장소 옛 본문) events_guard md5 = 옛 값', public._rn_md5('events_guard') = '34cab33231097b0382934197b14adcb1');
select public._rn_check(8403, '운영 본문에서 되돌림 뒤(저장소 옛 본문) results_guard md5 = 옛 값', public._rn_md5('results_guard') = '3775edc901e339814acac07531e89767');
select public._rn_check(8404, '운영 본문에서 되돌림 뒤(저장소 옛 본문) result_entries_guard md5 = 옛 값', public._rn_md5('result_entries_guard') = 'dc5c4003853ae9b03a0456630869edcd');
select public._rn_check(8405, '운영 본문에서 되돌림 뒤 함수 넷의 security · search_path · 실행 권한 · 주인 · 언어 · 인자가 적용 전과 같음',
  (select count(*) = 4 from public._rn_before b join pg_proc p on p.oid = b.oid
    where p.prosecdef = b.prosecdef and p.proconfig is not distinct from b.proconfig and p.proacl is not distinct from b.proacl
      and p.proowner = b.proowner and p.prolang = b.prolang and p.pronargs = 0 and p.prorettype = 'trigger'::regtype));
select public._rn_check(8406, '운영 본문에서 되돌림 뒤 함수 넷을 부르는 트리거가 적용 전과 같음(이름 · 표 · 켜짐)',
  (select count(*) from public._rn_trig_now()) = (select count(*) from public._rn_trig_before)
  and not exists (select * from public._rn_trig_now() except select * from public._rn_trig_before));
-- ===== 85xx 운영 본문에서 되돌림 뒤: 송도 관리자가 막히는 경우 — 오류 코드 42501 그대로, 안내 글은 옛 이름 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000e0002","role":"authenticated"}', true);
set local role authenticated;
select public._rn_try(8510, '85-1 글: 새 글 바로 공개', '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.posts (id, type, center_id, title, status) overriding system value values (990011, 'story', 'songdo', 'rn', 'published')$q$);
select public._rn_try(8511, '85-2 글: 공개 글 고치기', '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.', $q$update public.posts set title = 'rn2' where id = 990003$q$);
select public._rn_try(8512, '85-3 글: 확인 대기 글 지우기', '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.', $q$delete from public.posts where id = 990002$q$);
select public._rn_try(8513, '85-4 일정: 새 일정 바로 공개', '일정 공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.', $q$insert into public.events (center_id, kind, title, event_at, status) values ('songdo', 'briefing', 'rn', now() + interval '10 days', 'published')$q$);
select public._rn_try(8514, '85-5 일정: 공개 일정 고치기', '공개된 일정은 원장님만 고칠 수 있습니다. 운영실은 내리기와 마감만 할 수 있습니다.', $q$update public.events set title = 'rn2' where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(8515, '85-6 일정: 공개된 적 있는 일정 지우기', '확인 대기 중이거나 공개된 적이 있는 일정은 원장님만 지울 수 있습니다.', $q$delete from public.events where id = '00000000-0000-4000-8000-00000000e9e2'$q$);
select public._rn_try(8516, '85-7 옛 실적: 바로 공개', '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.results (center_id, year, category, is_visible) values ('songdo', 2026, '[가짜] 과학고', true)$q$);
select public._rn_try(8517, '85-8 실적 줄: 바로 공개', '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', true)$q$);
select public._rn_try(8518, '85-9 실적 줄: 다른 센터 함께 넣기', '운영실은 자기 센터만 보일 센터로 넣을 수 있습니다. 다른 센터 추가는 원장님께 요청하세요.', $q$insert into public.result_entries (center_id, center_ids, category, institution, school_year, student_name, is_visible) values ('songdo', '{songdo,cheongna}', 'science_hs', '[가짜] 나래과학고', 2026, '가나다', false)$q$);
select public._rn_try(8519, '85-10 실적 줄: 보일 센터 바꾸기', '보일 센터는 원장님만 바꿀 수 있습니다.', $q$update public.result_entries set center_ids = '{songdo,cheongna}' where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
select public._rn_try(8520, '85-11 실적 줄: 지우기', '실적 줄은 원장님만 지울 수 있습니다. 숨기기를 쓰세요.', $q$delete from public.result_entries where id = '00000000-0000-4000-8000-00000000e9f1'$q$);
reset role;
select set_config('request.jwt.claims', '', true);
-- 운영 본문을 한 글자 바꾼(모르는) 본문이면 적용 · 되돌림 모두 멈춘다
select public._rn_stop(8601, '적용 확인: 운영 posts_guard 본문 한 글자 다름 → 55000', $t$CREATE OR REPLACE FUNCTION public.posts_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin 
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$function$
$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_stop(8602, '적용 확인: 운영 results_guard 본문 한 글자 다름 → 55000', $t$CREATE OR REPLACE FUNCTION public.results_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin 
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 원장님만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 원장님만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$function$
$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 적용 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_stop(8611, '되돌림 확인: 운영 posts_guard 본문 한 글자 다름 → 55000', $t$CREATE OR REPLACE FUNCTION public.posts_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  uid      uuid    := auth.uid();
  is_own   boolean;
  reason   text;
begin 
  if current_user not in ('anon', 'authenticated') then
    return coalesce(new, old);
  end if;
  is_own := public.is_owner();

  if tg_op = 'DELETE' then
    if not is_own and (old.status <> 'draft' or old.published_at is not null) then
      raise exception '확인 대기 중이거나 공개된 적이 있는 글은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    new.requested_at := null; new.requested_by := null;
    new.reviewed_at  := null; new.reviewed_by  := null;
    new.return_reason := null;
    if not is_own then
      new.author_id    := uid;
      new.published_at := null;
      if new.status = 'published' then
        raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
      end if;
    end if;
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
    return new;
  end if;

  reason := nullif(btrim(coalesce(new.return_reason, '')), '');
  new.author_id     := old.author_id;
  new.requested_at  := old.requested_at;
  new.requested_by  := old.requested_by;
  new.reviewed_at   := old.reviewed_at;
  new.reviewed_by   := old.reviewed_by;
  new.return_reason := old.return_reason;
  if not is_own then
    new.published_at := old.published_at;
  end if;

  if not is_own then
    if old.status = 'published' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 글은 원장님만 고칠 수 있습니다. 운영실은 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 글은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
      end if;
    elsif new.status = 'published' then
      raise exception '공개는 원장님만 할 수 있습니다. 확인 요청으로 저장하세요.' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      new.requested_at := now(); new.requested_by := uid;
      new.return_reason := null;
    elsif new.status = 'published' then
      new.reviewed_at := now();  new.reviewed_by := uid;
      new.return_reason := null;
    elsif new.status = 'draft' and old.status = 'pending' and is_own then
      if reason is null then
        raise exception '돌려보낼 때는 사유를 한 줄 적어 주세요.' using errcode = '23514';
      end if;
      new.return_reason := reason;
      new.reviewed_at := now();  new.reviewed_by := uid;
    end if;
  end if;

  return new;
end
$function$
$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 되돌리기 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_stop(8612, '되돌림 확인: 운영 results_guard 본문 한 글자 다름 → 55000', $t$CREATE OR REPLACE FUNCTION public.results_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin 
  if current_user not in ('anon', 'authenticated') or public.is_owner() then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if coalesce(old.is_visible, false) then
      raise exception '공개 중인 실적은 원장님만 지울 수 있습니다.' using errcode = '42501';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if coalesce(new.is_visible, false) then
      raise exception '실적 공개는 원장님만 할 수 있습니다. 숨긴 상태로 저장하세요.' using errcode = '42501';
    end if;
    return new;
  end if;
  if coalesce(old.is_visible, false) then
    if coalesce(new.is_visible, false) or not public.same_content(to_jsonb(old), to_jsonb(new)) then
      raise exception '공개 중인 실적은 원장님만 고칠 수 있습니다. 숨기기만 할 수 있습니다.' using errcode = '42501';
    end if;
  elsif coalesce(new.is_visible, false) then
    raise exception '실적 공개는 원장님만 할 수 있습니다.' using errcode = '42501';
  end if;
  return new;
end
$function$
$t$, $g$do $rn$
declare
  r record;
  v_bad text := '';
begin
  -- 되돌리기 전 확인: 함수 넷의 지금 본문 md5(pg_get_functiondef, 줄바꿈 CR 뺌)가 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나여야 한다.
  -- 하나라도 모르는 값이거나 함수가 없으면 아무것도 바꾸지 않고 멈춘다.
  for r in
    select x.name, x.known, (select md5(replace(pg_get_functiondef(p.oid), E'\r', ''))
                               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = x.name and p.pronargs = 0) as m_now
      from (values
    ('posts_guard', array['6d0f3324dd0518d25052dd20db0c89ed', '01cbd6aa6f371a955cc25beb942736a7', 'e59ae10e3663a41efe40ad422abae71e']),
    ('events_guard', array['34cab33231097b0382934197b14adcb1', '6d9c191cacd91450c797726efb169d38']),
    ('results_guard', array['3775edc901e339814acac07531e89767', '5325eaf35cd33d7a788e7d50a04102b0', '60499abef7daa4c84d96ef6f3e392c0b']),
    ('result_entries_guard', array['dc5c4003853ae9b03a0456630869edcd', '4fc65d6924abc066f1984cd7519cb605'])
      ) as x(name, known)
  loop
    if r.m_now is null or not (r.m_now = any (r.known)) then
      v_bad := v_bad || format(' %s(%s)', r.name, coalesce(left(r.m_now, 8), '없음'));
    end if;
  end loop;
  if v_bad <> '' then
    raise exception '함수 본문이 알려진 값과 다릅니다:%. 아무것도 바꾸지 않고 멈춥니다.', v_bad using errcode = '55000';
  end if;
end
$rn$;$g$);
select public._rn_check(8701, '운영 멈춤 시험 뒤 그대로 posts_guard md5 = 옛 값', public._rn_md5('posts_guard') = '6d0f3324dd0518d25052dd20db0c89ed');
select public._rn_check(8702, '운영 멈춤 시험 뒤 그대로 events_guard md5 = 옛 값', public._rn_md5('events_guard') = '34cab33231097b0382934197b14adcb1');
select public._rn_check(8703, '운영 멈춤 시험 뒤 그대로 results_guard md5 = 옛 값', public._rn_md5('results_guard') = '3775edc901e339814acac07531e89767');
select public._rn_check(8704, '운영 멈춤 시험 뒤 그대로 result_entries_guard md5 = 옛 값', public._rn_md5('result_entries_guard') = 'dc5c4003853ae9b03a0456630869edcd');

-- ===== 결과 =====
do $r$
declare
  v_total int;
  v_bad int;
  v_list text;
begin
  select count(*), count(*) filter (where expected is distinct from got) into v_total, v_bad from public._rn_result;
  select string_agg(format('%s|%s|%s|%s', seq, label, expected, got), E'\n' order by seq) into v_list
    from public._rn_result where expected is distinct from got;
  raise exception '%', format('ROLE_NAMES_TEST total=%s mismatches=%s%s', v_total, v_bad, coalesce(E'\n' || v_list, ''));
end
$r$;

rollback;
