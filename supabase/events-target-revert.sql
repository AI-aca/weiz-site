-- =====================================================================
-- 묶음 ET 되돌림 — supabase/events-target.sql 을 되돌린다.
--
-- ** 운영 DB 에서 실행하지 않았다(묶음 ET 는 2026-12-18 운영 DB 적용됨 — 되돌릴 때만 쓴다). **
--   주의: target_grades · enrolled_only 칸을 지우면 그 칸에 저장된 값도 함께 사라진다.
--   사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 다시 실행해도 안전하다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 되돌림 ET 본문 시작 ----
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
  insert into public.events (center_id, kind, title, event_at, ends_at, apply_until, location, target, capacity, body, status)
  values (v_center,
          coalesce(nullif(p_event->>'kind', ''), 'briefing'),
          p_event->>'title',
          (p_event->>'event_at')::timestamptz,
          nullif(p_event->>'ends_at', '')::timestamptz,
          nullif(p_event->>'apply_until', '')::timestamptz,
          nullif(p_event->>'location', ''),
          nullif(p_event->>'target', ''),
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

do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'target_grades') then
    revoke select (target_grades) on public.events from anon;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'events' and column_name = 'enrolled_only') then
    revoke select (enrolled_only) on public.events from anon;
  end if;
end
$$;

alter table public.events drop constraint if exists events_target_grades_check;
alter table public.events
  drop column if exists enrolled_only,
  drop column if exists target_grades;
-- ---- 되돌림 ET 본문 끝 ----

commit;
notify pgrst, 'reload schema';
