-- =====================================================================
-- 묶음 ET — 설명회·간담회·행사 대상 학년(target_grades) · 재원생 대상(enrolled_only) 칸 추가(Item 165, 원장님 2026-12-18 승인).
--
-- ** 2026-12-18 운영 DB 적용(원장님 승인, 되돌림 시험 12/12). **
--   화면의 칸 없는 DB 대비(probeEventTargetCols · 칸 없음 42703 이면 잠금 · 방문자 화면 칸 없이 다시 읽기)는 그대로 둔다(다른 DB · 되돌린 DB 에서도 깨지지 않게).
--   전제: supabase/event-notice.sql(5A~5F-2) + supabase/event-notice-update.sql(5G)이 적용된 DB.
--   바꾸는 것:
--     1) public.events 에 두 칸 추가(기존 줄은 기본값 '{}', false — 옮길 자료 없음):
--        - target_grades text[] not null default '{}'   대상 학년(초1~고3 가운데 여러 개, 비면 제한 없음)
--        - enrolled_only boolean not null default false 재원생 대상 여부(기본 아님)
--     2) 값 검사 제약 events_target_grades_check(초1~고3 밖 값 · NULL 원소 · 13개 이상 거절).
--     3) 방문자(anon) 칸 단위 select 권한에 target_grades · enrolled_only 추가(capacity 는 여전히 회수 상태).
--     4) 짝 함수 event_notice_create · event_notice_update 가 p_event JSONB 의 target_grades · enrolled_only 를 읽고 쓰도록 확장.
--   바꾸지 않는 것:
--     - 기존 RLS · events_guard · same_content · event_pair_check · inquiries_event_guard.
--       * same_content 는 메타 칸만 빼고 비교하므로 target_grades · enrolled_only 는 자동으로 "내용"으로 보호된다(센터 관리자가 공개/대기 일정의 두 칸을 고치면 42501 거절).
--       * inquiries_event_guard 는 대상 학년 밖 학생도 예약을 막지 않는다(원장님 결정: 알려만 주고 예약은 받는다).
--   배포 순서: 화면 코드 병합·배포가 이 SQL 적용보다 먼저다(화면은 두 칸이 없는 DB에서도 오류 없이 지금처럼 동작한다).
--   사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
--   되돌리기: supabase/events-target-revert.sql
--   시험: supabase/tests/events-target-test.sql · node --test supabase/tests/events-target-pglite.test.mjs
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 ET 본문 시작 ----
alter table public.events
  add column if not exists target_grades text[] not null default '{}',
  add column if not exists enrolled_only boolean not null default false;

alter table public.events drop constraint if exists events_target_grades_check;
alter table public.events add constraint events_target_grades_check check (
  target_grades <@ array['초1','초2','초3','초4','초5','초6','중1','중2','중3','고1','고2','고3']::text[]
  and array_position(target_grades, null) is null
  and cardinality(target_grades) <= 12
);

grant select (target_grades, enrolled_only) on public.events to anon;

-- 짝 만들기: target_grades · enrolled_only 반영(없으면 기본값 '{}', false)
create or replace function public.event_notice_create(p_event jsonb, p_post jsonb, p_status text default 'draft')
returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  v_event uuid;
  v_post  bigint;
  v_center text := nullif(p_event->>'center_id', '');
begin
  if p_status not in ('draft', 'pending', 'published') then
    raise exception '알 수 없는 상태입니다.' using errcode = '22023';
  end if;
  insert into public.events (center_id, kind, title, event_at, ends_at, apply_until, location, target, target_grades, enrolled_only, capacity, body, status)
  values (v_center,
          coalesce(nullif(p_event->>'kind', ''), 'briefing'),
          p_event->>'title',
          (p_event->>'event_at')::timestamptz,
          nullif(p_event->>'ends_at', '')::timestamptz,
          nullif(p_event->>'apply_until', '')::timestamptz,
          nullif(p_event->>'location', ''),
          nullif(p_event->>'target', ''),
          case when jsonb_typeof(p_event->'target_grades') = 'array'
               then array(select jsonb_array_elements_text(p_event->'target_grades'))
               else '{}'::text[] end,
          coalesce((p_event->>'enrolled_only')::boolean, false),
          nullif(p_event->>'capacity', '')::int,
          nullif(p_event->>'body', ''),
          p_status)
  returning id into v_event;

  insert into public.posts (type, center_id, category, title, summary, body, cover_url, images, attachments, pinned,
                            template, template_data, event_id, status)
  values ('notice', v_center,
          nullif(p_post->>'category', ''),
          p_post->>'title',
          nullif(p_post->>'summary', ''),
          coalesce(p_post->>'body', ''),
          nullif(p_post->>'cover_url', ''),
          coalesce(p_post->'images', '[]'::jsonb),
          coalesce(p_post->'attachments', '[]'::jsonb),
          coalesce((p_post->>'pinned')::boolean, false),
          'event_notice',
          p_post->'template_data',
          v_event,
          p_status)
  returning id into v_post;
  return v_post;
end
$$;

-- 짝 고치기: p_event 에 target_grades · enrolled_only 키가 있을 때만 갱신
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
         kind          = case when e ? 'kind'          then e->>'kind'                              else kind          end,
         title         = case when e ? 'title'         then e->>'title'                             else title         end,
         event_at      = case when e ? 'event_at'      then (e->>'event_at')::timestamptz           else event_at      end,
         ends_at       = case when e ? 'ends_at'       then nullif(e->>'ends_at', '')::timestamptz  else ends_at       end,
         apply_until   = case when e ? 'apply_until'   then nullif(e->>'apply_until', '')::timestamptz else apply_until end,
         location      = case when e ? 'location'      then nullif(e->>'location', '')              else location      end,
         target        = case when e ? 'target'        then nullif(e->>'target', '')                else target        end,
         target_grades = case when e ? 'target_grades' then
                           case when jsonb_typeof(e->'target_grades') = 'array'
                                then array(select jsonb_array_elements_text(e->'target_grades'))
                                else '{}'::text[] end
                         else target_grades end,
         enrolled_only = case when e ? 'enrolled_only' then coalesce((e->>'enrolled_only')::boolean, false) else enrolled_only end,
         capacity      = case when e ? 'capacity'      then nullif(e->>'capacity', '')::int         else capacity      end,
         body          = case when e ? 'body'          then nullif(e->>'body', '')                  else body          end,
         status        = coalesce(p_status, status)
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
  if n = 0 then
    if p_post_updated_at is not null
       and exists (select 1 from public.posts where id = p_post and updated_at is distinct from p_post_updated_at) then
      raise exception '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
    end if;
    raise exception '글을 찾을 수 없거나 이 글을 고칠 권한이 없습니다. 덮어쓰지 않았습니다.' using errcode = '42501';
  end if;
end
$$;

revoke execute on function public.event_notice_create(jsonb, jsonb, text) from public, anon;
grant  execute on function public.event_notice_create(jsonb, jsonb, text) to authenticated;
revoke execute on function public.event_notice_update(bigint, jsonb, jsonb, text, timestamptz, timestamptz) from public, anon;
grant  execute on function public.event_notice_update(bigint, jsonb, jsonb, text, timestamptz, timestamptz) to authenticated;
-- ---- 묶음 ET 본문 끝 ----

commit;
notify pgrst, 'reload schema';

-- 적용 뒤 확인(읽기 전용):
--   select column_name, data_type, is_nullable, column_default from information_schema.columns
--    where table_schema = 'public' and table_name = 'events' and column_name in ('target_grades', 'enrolled_only') order by 1;
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.events'::regclass and conname = 'events_target_grades_check';
--   select attname, attacl from pg_attribute where attrelid = 'public.events'::regclass and attname in ('target_grades', 'enrolled_only', 'capacity') order by 1;
