-- =====================================================================
-- 묶음 5G(event_notice_update — 짝 고치기를 한 거래로) 시험. supabase/event-notice-update.sql 의 본문 + 시험 부분.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(함수 · 표 · 줄 · 권한).**
--   * 전체가 한 거래(begin)이고, 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 시험할 함수 event_notice_update 도 이 거래 안에서만 만든다(본문은 supabase/event-notice-update.sql 과 글자 그대로 같다).
--   * 가짜 계정 3개(원장님 …a6 / 송도 운영실 …b6 / 청라 운영실 …c6, 이메일 @example.invalid), 가짜 일정 7건(제목 "t6 …"),
--     가짜 안내 글 7건(번호 906001~906007 직접 지정 — 글 번호 시퀀스를 쓰지 않는다)을 거래 안에서만 넣는다.
--   * 시험 도구(표 public._t6_result, 함수 public._t6_try · _t6_check)도 거래 안에서만 존재한다.
--
-- 실행 대상: event-notice.sql 5A~5F-2 가 적용되고 5G 는 아직 적용하지 않은 DB(2026-12-07 운영 DB).
-- 실행: npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/event-notice-update-test.sql
--   (이 CLI 는 여러 문장을 한 거래로 보내고 마지막 문장 결과만 돌려준다 — 그래서 결과를 예외 문구로 받는다)
-- 결과: 오류 문구 "EVENT_NOTICE_UPDATE_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 기록: 2026-12-07 운영 DB(5G 적용 전)에서 48건 일치. 실행 전후 줄 수 · 칸 · 제약 · 트리거 · 함수 · 권한 · 정책 · 색인 · 글 번호 시퀀스 같음, event_notice_update 없음.
-- 번호: 1xx 송도 운영실 · 3xx 청라 운영실(남의 센터) · 4xx 원장님 · 6xx 방문자 · 2xx/5xx 값 확인(시스템 권한으로 다시 읽음)
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- ---- 묶음 5G 본문 시작 ----
create or replace function public.event_notice_update(
  p_post bigint, p_event jsonb, p_post_values jsonb, p_status text default null,
  p_post_updated_at timestamptz default null, p_event_updated_at timestamptz default null)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_event uuid;
  e jsonb := coalesce(p_event, '{}'::jsonb);
  p jsonb := coalesce(p_post_values, '{}'::jsonb);
  n int;
begin
  if p_status is not null and p_status not in ('draft', 'pending', 'published') then
    raise exception '알 수 없는 상태입니다.' using errcode = '22023';
  end if;
  select event_id into v_event from public.posts where id = p_post and template = 'event_notice';
  if v_event is null then
    raise exception '안내 글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;

  update public.events set
         kind        = case when e ? 'kind'        then e->>'kind'                              else kind        end,
         title       = case when e ? 'title'       then e->>'title'                             else title       end,
         event_at    = case when e ? 'event_at'    then (e->>'event_at')::timestamptz           else event_at    end,
         ends_at     = case when e ? 'ends_at'     then nullif(e->>'ends_at', '')::timestamptz  else ends_at     end,
         apply_until = case when e ? 'apply_until' then nullif(e->>'apply_until', '')::timestamptz else apply_until end,
         location    = case when e ? 'location'    then nullif(e->>'location', '')              else location    end,
         target      = case when e ? 'target'      then nullif(e->>'target', '')                else target      end,
         capacity    = case when e ? 'capacity'    then nullif(e->>'capacity', '')::int         else capacity    end,
         body        = case when e ? 'body'        then nullif(e->>'body', '')                  else body        end,
         status      = coalesce(p_status, status)
   where id = v_event and (p_event_updated_at is null or updated_at = p_event_updated_at);
  get diagnostics n = row_count;
  if n = 0 then
    if p_event_updated_at is not null
       and exists (select 1 from public.events where id = v_event and updated_at is distinct from p_event_updated_at) then
      raise exception '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    raise exception '일정을 찾을 수 없거나 이 일정을 고칠 권한이 없습니다. 덮어쓰지 않았습니다.' using errcode = '42501';
  end if;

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
         template_data     = case when p ? 'template_data'     then nullif(p->'template_data', 'null'::jsonb)      else template_data     end,
         status            = coalesce(p_status, status)
   where id = p_post and (p_post_updated_at is null or updated_at = p_post_updated_at);
  get diagnostics n = row_count;
  if n = 0 then   -- 예외 → 위에서 고친 일정 줄도 함께 취소된다
    if p_post_updated_at is not null
       and exists (select 1 from public.posts where id = p_post and updated_at is distinct from p_post_updated_at) then
      raise exception '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    raise exception '글을 찾을 수 없거나 이 글을 고칠 권한이 없습니다. 덮어쓰지 않았습니다.' using errcode = '42501';
  end if;
end
$$;

revoke execute on function public.event_notice_update(bigint, jsonb, jsonb, text, timestamptz, timestamptz) from public, anon;
grant  execute on function public.event_notice_update(bigint, jsonb, jsonb, text, timestamptz, timestamptz) to authenticated;
-- ---- 묶음 5G 본문 끝 ----

-- ===== 시험 도구 =====
create table public._t6_result (seq int, label text, expected text, got text);
grant select, insert on public._t6_result to anon, authenticated;

create function public._t6_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    set constraints all immediate;     -- 지연 검사(event_pair_check)를 지금 돌린다
    set constraints all deferred;
    insert into public._t6_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then           -- 이 블록 안의 변경(일정 · 글)은 모두 취소된다 = 실제 요청이 거절된 뒤와 같다
    insert into public._t6_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100));
  end;
end $f$;
create function public._t6_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._t6_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._t6_try(int, text, text, text) to anon, authenticated;
grant execute on function public._t6_check(int, text, boolean) to anon, authenticated;

-- 가짜 계정 3개(거래 안에서만)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a6', 't6-owner@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b6', 't6-songdo@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000c6', 't6-cheongna@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000a6', '시험 원장', 'owner',   null),
  ('00000000-0000-4000-8000-0000000000b6', '시험 송도', 'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000000000c6', '시험 청라', 'manager', 'cheongna');

-- 시험 짝(시스템 권한으로 넣음 — 트리거 검사 건너뜀)
--  f001/906001 송도 임시   f002/906002 송도 확인 대기   f003/906003 송도 공개   f004/906004 통합 공개
--  f005/906005 통합 임시   f006/906006 청라 임시        f007/906007 송도 임시
insert into public.events (id, center_id, kind, title, event_at, location, target, capacity, body, status) values
  ('00000000-0000-4000-8000-00000000f001', 'songdo',   'briefing', 't6 e1', now() + interval '10 days', '3층', '중1 학부모', 20, '일정 본문', 'draft'),
  ('00000000-0000-4000-8000-00000000f002', 'songdo',   'meeting',  't6 e2', now() + interval '10 days', '3층', null, 20, null, 'pending'),
  ('00000000-0000-4000-8000-00000000f003', 'songdo',   'briefing', 't6 e3', now() + interval '10 days', '3층', null, 20, null, 'published'),
  ('00000000-0000-4000-8000-00000000f004', null,       'briefing', 't6 e4', now() + interval '10 days', null,  null, null, null, 'published'),
  ('00000000-0000-4000-8000-00000000f005', null,       'briefing', 't6 e5', now() + interval '10 days', null,  null, null, null, 'draft'),
  ('00000000-0000-4000-8000-00000000f006', 'cheongna', 'briefing', 't6 e6', now() + interval '10 days', null,  null, 15, null, 'draft'),
  ('00000000-0000-4000-8000-00000000f007', 'songdo',   'other',    't6 e7', now() + interval '10 days', '2층', null, 10, null, 'draft');
update public.events set published_at = now() - interval '3 days' where status = 'published' and title like 't6 e%';
insert into public.posts (id, type, center_id, title, summary, body, status, template, event_id, template_data) overriding system value values
  (906001, 'notice', 'songdo',   't6 글1', '요약1', '본문1', 'draft',     'event_notice', '00000000-0000-4000-8000-00000000f001', '{"topics":["가"]}'),
  (906002, 'notice', 'songdo',   't6 글2', null,    '본문2', 'pending',   'event_notice', '00000000-0000-4000-8000-00000000f002', '{}'),
  (906003, 'notice', 'songdo',   't6 글3', null,    '본문3', 'published', 'event_notice', '00000000-0000-4000-8000-00000000f003', '{}'),
  (906004, 'notice', null,       't6 글4', null,    '본문4', 'published', 'event_notice', '00000000-0000-4000-8000-00000000f004', '{}'),
  (906005, 'notice', null,       't6 글5', null,    '본문5', 'draft',     'event_notice', '00000000-0000-4000-8000-00000000f005', '{}'),
  (906006, 'notice', 'cheongna', 't6 글6', null,    '본문6', 'draft',     'event_notice', '00000000-0000-4000-8000-00000000f006', '{}'),
  (906007, 'notice', 'songdo',   't6 글7', null,    '본문7', 'draft',     'event_notice', '00000000-0000-4000-8000-00000000f007', '{}');
update public.posts set published_at = now() - interval '3 days' where status = 'published' and title like 't6 글%';
set constraints all immediate;   -- 준비 자료가 짝 규칙에 맞는지(어긋나면 여기서 거래 전체가 실패)
set constraints all deferred;
select public._t6_check(1, 'S0 준비: 짝 7개, 상태 · 센터 같음',
  (select count(*) = 7 and bool_and(p.status = e.status and p.center_id is not distinct from e.center_id)
     from public.posts p join public.events e on e.id = p.event_id where p.id between 906001 and 906007));
select public._t6_check(2, 'S0 시험 전: 함수 5G 는 이 거래에서 만든 것 하나',
  (select count(*) = 1 from pg_proc where proname = 'event_notice_update' and pronamespace = 'public'::regnamespace));

-- ===== 송도 운영실 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b6","role":"authenticated"}', true);
set local role authenticated;
select public._t6_try(101, 'M 임시 짝 고치기(상태 그대로)', 'ok',
  $q$select public.event_notice_update(906001, '{"title":"t6 e1 고침","location":"4층","capacity":25,"center_id":"cheongna"}'::jsonb, '{"title":"t6 글1 고침","summary":"","template_data":{"topics":["나"]}}'::jsonb)$q$);
reset role;
select public._t6_check(201, 'C 101: 두 줄 고침 · 둘 다 임시 · 보내지 않은 칸 그대로 · 센터 그대로 · 빈 요약은 null',
  (select e.title = 't6 e1 고침' and e.location = '4층' and e.capacity = 25 and e.target = '중1 학부모' and e.body = '일정 본문'
          and e.center_id = 'songdo' and p.center_id = 'songdo' and e.status = 'draft' and p.status = 'draft'
          and p.title = 't6 글1 고침' and p.summary is null and p.body = '본문1' and p.template_data = '{"topics":["나"]}'::jsonb
     from public.posts p join public.events e on e.id = p.event_id where p.id = 906001));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b6","role":"authenticated"}', true);
set local role authenticated;
select public._t6_try(102, 'M 임시 짝 고쳐서 확인 요청(updated_at 맞음)', 'ok',
  $q$select public.event_notice_update(906001, '{"target":"중2 학부모"}'::jsonb, '{"body":"본문1 고침"}'::jsonb, 'pending',
       (select updated_at from posts where id = 906001), (select updated_at from events where id = '00000000-0000-4000-8000-00000000f001'))$q$);
reset role;
select public._t6_check(202, 'C 102: 두 줄 pending · 요청자 운영실 · 내용 고침',
  (select e.status = 'pending' and p.status = 'pending' and e.target = '중2 학부모' and p.body = '본문1 고침'
          and e.requested_by = '00000000-0000-4000-8000-0000000000b6' and p.requested_by = '00000000-0000-4000-8000-0000000000b6'
     from public.posts p join public.events e on e.id = p.event_id where p.id = 906001));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b6","role":"authenticated"}', true);
set local role authenticated;
select public._t6_try(103, 'M 확인 대기 짝 고치기',        'fail:42501',
  $q$select public.event_notice_update(906002, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(104, 'M 공개 짝 고치기(상태 그대로)', 'fail:42501',
  $q$select public.event_notice_update(906003, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(105, 'M 공개 짝 고쳐서 공개',        'fail:42501',
  $q$select public.event_notice_update(906003, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb, 'published')$q$);
select public._t6_try(106, 'M 글 칸만 고치기(공개 짝)',     'fail:42501',
  $q$select public.event_notice_update(906003, '{}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(107, 'M 임시 짝 고쳐서 공개',        'fail:42501',
  $q$select public.event_notice_update(906007, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb, 'published')$q$);
select public._t6_try(108, 'M 통합 임시 짝(글이 안 보임)',  'fail:P0002',
  $q$select public.event_notice_update(906005, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(109, 'M 통합 공개 짝(일정 RLS)',     'fail:42501',
  $q$select public.event_notice_update(906004, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(110, 'M 일정 쪽 updated_at 낡음',     'fail:P0001',
  $q$select public.event_notice_update(906007, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb, null,
       (select updated_at from posts where id = 906007), '2000-01-01T00:00:00Z')$q$);
select public._t6_try(111, 'M 글 쪽 updated_at 낡음(일정은 맞음)', 'fail:P0001',
  $q$select public.event_notice_update(906007, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb, 'pending',
       '2000-01-01T00:00:00Z', (select updated_at from events where id = '00000000-0000-4000-8000-00000000f007'))$q$);
select public._t6_try(112, 'M 일정 제약 위반(끝 시각이 시작보다 앞)', 'fail:23514',
  $q$select public.event_notice_update(906007, '{"title":"t6 x","event_at":"2099-05-15T10:00:00+09:00","ends_at":"2099-05-15T09:00:00+09:00"}'::jsonb, '{"title":"t6 x"}'::jsonb, 'pending')$q$);
select public._t6_try(113, 'M 글 제약 위반(빈 제목, 일정은 맞음)', 'fail:23514',
  $q$select public.event_notice_update(906007, '{"title":"t6 x","location":"5층"}'::jsonb, '{"title":""}'::jsonb, 'pending')$q$);
select public._t6_try(114, 'M 글 틀 자료가 객체 아님(일정은 맞음)', 'fail:23514',
  $q$select public.event_notice_update(906007, '{"title":"t6 x"}'::jsonb, '{"template_data":[1]}'::jsonb)$q$);
select public._t6_try(115, 'M 일정 종류 아무 값',           'fail:23514',
  $q$select public.event_notice_update(906007, '{"kind":"party"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(116, 'M 알 수 없는 상태',             'fail:22023',
  $q$select public.event_notice_update(906007, '{}'::jsonb, '{}'::jsonb, 'open')$q$);
select public._t6_try(117, 'M 짝 아닌 · 없는 글 번호',       'fail:P0002',
  $q$select public.event_notice_update(999999999, '{}'::jsonb, '{}'::jsonb)$q$);
reset role;
select public._t6_check(203, 'C 103~117 뒤: 확인 대기 · 공개 · 통합 짝 그대로',
  (select bool_and(p.title = 't6 글' || (p.id - 906000) and e.title = 't6 e' || (p.id - 906000) and p.status = e.status)
     from public.posts p join public.events e on e.id = p.event_id where p.id in (906002, 906003, 906004, 906005)));
select public._t6_check(204, 'C 110~115 뒤: 906007 두 줄 모두 그대로(제목 · 장소 · 종류 · 끝 시각 · 틀 자료 · 임시)',
  (select e.title = 't6 e7' and e.location = '2층' and e.kind = 'other' and e.ends_at is null and e.status = 'draft'
          and p.title = 't6 글7' and p.template_data = '{}'::jsonb and p.status = 'draft'
     from public.posts p join public.events e on e.id = p.event_id where p.id = 906007));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b6","role":"authenticated"}', true);
set local role authenticated;
select public._t6_try(118, 'M 확인 대기 짝 요청 취소(기존 set_status 그대로)', 'ok',
  $q$select public.event_notice_set_status(906001, 'cancel')$q$);
select public._t6_try(119, 'M 요청 취소한 짝 다시 고쳐서 확인 요청', 'ok',
  $q$select public.event_notice_update(906001, '{"title":"t6 e1 둘째"}'::jsonb, '{"title":"t6 글1 둘째"}'::jsonb, 'pending')$q$);
reset role;
select public._t6_check(205, 'C 119: 두 줄 pending · 둘째 제목',
  (select e.status = 'pending' and p.status = 'pending' and e.title = 't6 e1 둘째' and p.title = 't6 글1 둘째'
     from public.posts p join public.events e on e.id = p.event_id where p.id = 906001));

-- ===== 청라 운영실(남의 센터) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c6","role":"authenticated"}', true);
set local role authenticated;
select public._t6_try(301, 'X 송도 임시 짝 고치기(글이 안 보임)', 'fail:P0002',
  $q$select public.event_notice_update(906007, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(302, 'X 송도 공개 짝 고치기(일정 RLS)',     'fail:42501',
  $q$select public.event_notice_update(906003, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(303, 'X 송도 공개 짝, 일정 updated_at 맞게 줘도', 'fail:42501',
  $q$select public.event_notice_update(906003, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb, null,
       (select updated_at from posts where id = 906003), (select updated_at from events where id = '00000000-0000-4000-8000-00000000f003'))$q$);
select public._t6_try(304, 'X 자기 센터 임시 짝 고쳐서 확인 요청', 'ok',
  $q$select public.event_notice_update(906006, '{"title":"t6 e6 청라"}'::jsonb, '{"title":"t6 글6 청라"}'::jsonb, 'pending')$q$);
reset role;
select public._t6_check(206, 'C 301~304: 송도 짝 그대로, 청라 짝 pending · 고침',
  (select (select title from public.events where id = '00000000-0000-4000-8000-00000000f003') = 't6 e3'
      and (select title from public.posts where id = 906003) = 't6 글3'
      and (select title from public.events where id = '00000000-0000-4000-8000-00000000f007') = 't6 e7'
      and (select e.status = 'pending' and p.status = 'pending' and e.title = 't6 e6 청라' and p.title = 't6 글6 청라'
             from public.posts p join public.events e on e.id = p.event_id where p.id = 906006)));

-- ===== 원장님 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a6","role":"authenticated"}', true);
set local role authenticated;
select public._t6_try(401, 'O 공개 짝 고치기(고쳐서 공개 — 상태 그대로)', 'ok',
  $q$select public.event_notice_update(906003, '{"title":"t6 e3 고침","location":"강당"}'::jsonb, '{"title":"t6 글3 고침","body":"본문3 고침"}'::jsonb, 'published',
       (select updated_at from posts where id = 906003), (select updated_at from events where id = '00000000-0000-4000-8000-00000000f003'))$q$);
reset role;
select public._t6_check(501, 'C 401: 두 줄 공개 · 고침 · 처음 공개 시각 그대로 · 보이기',
  (select e.status = 'published' and p.status = 'published' and e.is_visible and e.title = 't6 e3 고침' and e.location = '강당'
          and p.title = 't6 글3 고침' and p.body = '본문3 고침'
          and e.published_at < now() - interval '2 days' and p.published_at < now() - interval '2 days'
     from public.posts p join public.events e on e.id = p.event_id where p.id = 906003));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a6","role":"authenticated"}', true);
set local role authenticated;
select public._t6_try(402, 'O 확인 대기 짝 고쳐서 공개',     'ok',
  $q$select public.event_notice_update(906002, '{"title":"t6 e2 고침"}'::jsonb, '{"title":"t6 글2 고침"}'::jsonb, 'published')$q$);
select public._t6_try(403, 'O 통합 공개 짝 고치기',          'ok',
  $q$select public.event_notice_update(906004, '{"title":"t6 e4 고침"}'::jsonb, '{"title":"t6 글4 고침"}'::jsonb)$q$);
select public._t6_try(404, 'O 통합 임시 짝 고쳐서 공개',     'ok',
  $q$select public.event_notice_update(906005, '{"title":"t6 e5 고침"}'::jsonb, '{"title":"t6 글5 고침"}'::jsonb, 'published')$q$);
select public._t6_try(405, 'O 확인 대기 짝을 고쳐서 임시저장(사유 없는 돌려보내기)', 'fail:23514',
  $q$select public.event_notice_update(906001, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb, 'draft')$q$);
select public._t6_try(406, 'O 공개 짝 일정 쪽 updated_at 낡음', 'fail:P0001',
  $q$select public.event_notice_update(906003, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb, null,
       (select updated_at from posts where id = 906003), '2000-01-01T00:00:00Z')$q$);
select public._t6_try(407, 'O 공개 짝 글 쪽 updated_at 낡음', 'fail:P0001',
  $q$select public.event_notice_update(906003, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb, null,
       '2000-01-01T00:00:00Z', (select updated_at from events where id = '00000000-0000-4000-8000-00000000f003'))$q$);
select public._t6_try(408, 'O 공개 짝 일정 제약 위반(신청 마감이 시작보다 뒤)', 'fail:23514',
  $q$select public.event_notice_update(906003, '{"title":"t6 x","event_at":"2099-05-15T10:00:00+09:00","apply_until":"2099-05-16T10:00:00+09:00"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
select public._t6_try(409, 'O 공개 짝 글 제약 위반(빈 제목)', 'fail:23514',
  $q$select public.event_notice_update(906003, '{"title":"t6 x"}'::jsonb, '{"title":""}'::jsonb)$q$);
select public._t6_try(410, 'O 공개 짝 내리기(기존 set_status 그대로)', 'ok',
  $q$select public.event_notice_set_status(906004, 'unpublish')$q$);
reset role;
select public._t6_check(502, 'C 402 · 404: 두 줄 공개 · 확인자 원장님 · 고침',
  (select bool_and(e.status = 'published' and p.status = 'published' and e.reviewed_by = '00000000-0000-4000-8000-0000000000a6'
                   and p.reviewed_by = '00000000-0000-4000-8000-0000000000a6' and e.title like '% 고침' and p.title like '% 고침')
     from public.posts p join public.events e on e.id = p.event_id where p.id in (906002, 906005)));
select public._t6_check(503, 'C 403 · 410: 통합 짝 고침 뒤 두 줄 함께 내려감',
  (select e.status = 'draft' and p.status = 'draft' and e.title = 't6 e4 고침' and p.title = 't6 글4 고침'
     from public.posts p join public.events e on e.id = p.event_id where p.id = 906004));
select public._t6_check(504, 'C 405~409 뒤: 906001 pending 그대로 · 906003 은 401 값 그대로',
  (select (select e.status = 'pending' and p.status = 'pending' and e.title = 't6 e1 둘째' and p.title = 't6 글1 둘째'
             from public.posts p join public.events e on e.id = p.event_id where p.id = 906001)
      and (select e.title = 't6 e3 고침' and e.apply_until is null and p.title = 't6 글3 고침'
             from public.posts p join public.events e on e.id = p.event_id where p.id = 906003)));

-- ===== 방문자 =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._t6_try(601, 'V 고치기 함수 부르기',           'fail:42501',
  $q$select public.event_notice_update(906003, '{"title":"t6 x"}'::jsonb, '{"title":"t6 x"}'::jsonb)$q$);
reset role;

-- ===== 끝 확인 =====
select public._t6_check(505, 'C 모든 시험 짝: 상태 · 센터 같음(짝 어긋남 없음)',
  (select bool_and(p.status = e.status and p.center_id is not distinct from e.center_id)
     from public.posts p join public.events e on e.id = p.event_id where p.id between 906001 and 906007));
select public._t6_check(506, 'C 권한: 실행은 authenticated, anon · PUBLIC 없음, invoker',
  (select not prosecdef
          and has_function_privilege('authenticated', oid, 'execute')
          and not has_function_privilege('anon', oid, 'execute')
          and not exists (select 1 from aclexplode(proacl) a where a.grantee = 0)
     from pg_proc where proname = 'event_notice_update' and pronamespace = 'public'::regnamespace));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._t6_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 90), E'\n' order by seq)
    into x, r
    from public._t6_result where not (got = expected or got like expected || ':%' or got like expected || ' %');
  raise exception E'EVENT_NOTICE_UPDATE_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
