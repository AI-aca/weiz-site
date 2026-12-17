-- =====================================================================
-- 묶음 RN — DB 트리거 안내 글의 옛 역할 이름을 총괄 관리자 · 센터 관리자로(Item 131).
--
-- ** 운영 DB 적용됨 — 2026-12-18(원장님 승인, 총괄 적용). **
--   글자만 바꾼다: 트리거 함수 넷(posts_guard · events_guard · results_guard · result_entries_guard)의 raise exception 안내 글
--     원장님만 → 총괄 관리자만 · 원장님께 → 총괄 관리자에게 · 운영실은 → 센터 관리자는(관리자 화면 머리글 · 메뉴와 같은 역할 이름, Item 131).
--   바꾸지 않는 것: 동작(조건 · 순서 · 오류 코드 42501 · 23514), 함수 이름 · 인자 · 반환, language, search_path(public), security(invoker 그대로),
--     실행 권한(create or replace 는 권한 · 주인을 그대로 둔다), 트리거, 함수 안 주석(옛 이름 그대로 — md5 대조 기준이라 건드리지 않는다).
--   화면은 DB 안내 글을 그대로 보여 줄 뿐 글자로 판별하지 않는다(src/lib/admin/dom.ts errorText — 한글이면 그대로, 코드 42501 로 판별) —
--     적용 전 DB(옛 글)에서도 적용 뒤 DB(새 글)에서도 화면은 같게 동작한다.
--   함수 본문 원본: posts_guard · results_guard = supabase/review-flow.sql, events_guard = supabase/event-notice.sql,
--     result_entries_guard = supabase/result-entries.sql(각 파일의 마지막 정의 — schema.sql 에 이어 붙인 것과 같다).
--   md5 대조: md5(replace(pg_get_functiondef(oid), E'\r', '')) — 2026-12-18 PGlite(PostgreSQL 17)에서 schema.sql + result-entries.sql 위에서 잰 값.
--     옛 값  posts_guard 6d0f3324dd0518d25052dd20db0c89ed · events_guard 34cab33231097b0382934197b14adcb1 · results_guard 3775edc901e339814acac07531e89767 · result_entries_guard dc5c4003853ae9b03a0456630869edcd
--     새 값  posts_guard e59ae10e3663a41efe40ad422abae71e · events_guard 6d9c191cacd91450c797726efb169d38 · results_guard 60499abef7daa4c84d96ef6f3e392c0b · result_entries_guard 4fc65d6924abc066f1984cd7519cb605
--     운영 옛 값  posts_guard 01cbd6aa6f371a955cc25beb942736a7 · results_guard 5325eaf35cd33d7a788e7d50a04102b0
--       (2026-12-18 총괄이 운영 DB 를 읽기 전용으로 대조한 값. 운영의 두 함수는 저장소 옛 본문에서 주석 줄 · 줄 끝 주석 · 빈 줄만 빠진 모양이고
--        실행되는 글은 같다 — supabase/tests/role-names-sql.test.mjs 가 주석 · 빈 줄을 뺀 줄 대조로 확인. events_guard · result_entries_guard 는 저장소 옛 값과 같다.)
--     적용 · 되돌림 모두 함수 넷이 알려진 값(저장소 옛 값 · 운영 옛 값 · 새 값) 가운데 하나일 때만 바꾼다.
--     모르는 값이면(누가 SQL Editor 에서 고쳤거나, pg_get_functiondef 출력 모양이 다르면) 아무것도 바꾸지 않고 55000 으로 멈춘다.
--     멈추면 적용하지 말고, 아래 읽기 전용 확인 구문으로 지금 md5 를 재어 개발에 알린다.
--   시험: supabase/tests/role-names-test.sql(이 묶음 본문 · 되돌림 본문 + 시험을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--   본문 같음 확인: supabase/tests/role-names-sql.test.mjs(이 파일 · 되돌림 파일 · 시험 SQL 의 본문이 글자 그대로 같은지,
--     함수 정의가 저장소 원본과 raise exception 줄의 글자만 다른지).
-- 적용 전 확인(읽기 전용 — 넷 모두 옛 값(저장소 또는 운영)이어야 적용, 새 값이면 이미 적용됨):
--   select p.proname, md5(replace(pg_get_functiondef(p.oid), E'\r', '')) from pg_proc p
--    where p.pronamespace = 'public'::regnamespace and p.pronargs = 0
--      and p.proname in ('posts_guard', 'events_guard', 'results_guard', 'result_entries_guard') order by 1;
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다(이미 새 값이면 같은 정의를 다시 넣는다).
-- 적용 뒤 확인: 위 구문이 넷 모두 새 값.
-- 되돌리기: supabase/role-names-revert.sql(저장소 옛 정의로, 같은 md5 대조). 되돌리면 운영의 posts_guard · results_guard 는 운영 옛 본문이 아니라
--   저장소 옛 본문(주석 · 빈 줄이 붙은 모양, md5 = 저장소 옛 값)이 된다. 실행되는 글은 같다.
-- 원본 SQL(review-flow.sql · event-notice.sql · result-entries.sql · schema.sql)도 이 묶음 모양(새 역할 이름)으로 맞췄다. 새 DB 는 원본만 적용해도 운영과 같은 함수 본문(새 값)이 된다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
