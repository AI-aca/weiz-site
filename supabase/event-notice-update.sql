-- =====================================================================
-- 글 자동화 5단계 — 묶음 5G. 설명회·간담회 짝(일정 + 안내 글) 고치기를 한 거래로: event_notice_update
--
-- ** 2026-12-07 운영 DB 적용(소유자 승인). **
--   적용 뒤 읽기 전용 조회: 함수 1개, security invoker, 실행 권한 authenticated(anon · PUBLIC 없음), posts · events · inquiries 줄 수 그대로.
--   적용 전 2026-12-07 운영 DB 에서 시험: supabase/tests/event-notice-update-test.sql(이 묶음 본문 + 시험 48건을 한 거래로, 끝은 되돌림) → 48건 일치.
--   schema.sql 14절 끝에 같은 본문이 있다(src/lib/admin/__tests__/db-rules.test.mjs 가 두 본문이 같은지 본다).
--   관리자 화면(src/lib/admin/screens/write.ts saveEvent → src/lib/admin/event-pair.ts updatePair)의 저장된 짝 고치기 · 고쳐서 확인 요청 ·
--   고쳐서 공개가 이 함수 한 번을 부른다. 가짜 응답 시험의 같은 판정: src/lib/admin/__tests__/db-rules.mjs rpcCall.
--
-- 왜(독립 채점 docs/quality/2026-12-07-stage5.md 2절 · "다음 재작업" 4):
--   이 함수 전에는 저장된 짝을 고칠 때 화면이 PATCH events → PATCH posts 를 따로 보냈다(요청 둘 = 거래 둘).
--   글 PATCH 가 실패하면 일정만 새 값으로 남았고, event_pair_check 는 상태 · 센터만 보므로 막지 않았다
--   (공개 짝이면 방문자가 새 일정 값과 옛 글 제목 · 본문을 함께 보게 된다).
--
-- 전제: supabase/event-notice.sql 5A~5F-2 가 적용된 DB(운영 DB 2026-12-07 적용됨).
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). create or replace 라 다시 실행해도 같은 함수가 된다.
-- 바꾸지 않는 것: 표 · 칸 · 제약 · 트리거 · 정책 · 자료, 기존 함수(event_notice_create · set_status · delete) 동작.
--
-- 함수 규칙
--   event_notice_update(p_post, p_event, p_post_values, p_status, p_post_updated_at, p_event_updated_at) → 없음(void)
--   * 부른 사람 권한(security invoker): RLS · posts_guard · events_guard · 제약 · 지연 검사 event_pair_check 가 그대로 판정한다.
--     (운영실이 확인 대기 · 공개 짝 내용을 고치거나 공개하면 트리거가 42501 로 거절, 통합 짝은 원장님만 — RLS)
--   * 일정 줄 → 글 줄 순서로 UPDATE 한 번씩. 어느 쪽이든 거절 · 충돌이면 예외 → 거래 전체 취소(두 줄 모두 그대로).
--   * 내용: p_event · p_post_values 에 **있는 키만** 바꾼다(없는 키는 그대로 = 지금 화면의 PATCH 와 같은 뜻).
--       일정 키: kind, title, event_at, ends_at, apply_until, location, target, capacity, body
--       글 키:   category, title, summary, body, cover_url, images, attachments, pinned, consent_confirmed, template_data
--       그 밖의 키(center_id · status · type · template · event_id · updated_at 등)는 무시한다 — 센터 · 틀 · 연결은 바꾸지 않는다.
--       (지금 화면은 위 키만 골라 보낸다 — event-pair.ts UPDATE_EVENT_KEYS · UPDATE_POST_KEYS)
--       빈 글자는 event_notice_create 와 같게 null 로 받는다(title 은 그대로 — 빈 제목은 제약이 거절).
--   * 상태: p_status(draft · pending · published, null = 그대로)를 같은 UPDATE 에서 두 줄에 함께 적는다
--       → "고치기"(null) · "고쳐서 확인 요청"(pending) · "고쳐서 공개"(published) 가 한 거래. 한쪽만 바뀌는 길이 없다.
--       돌려보내기(사유) · 요청 취소 · 내리기는 지금처럼 event_notice_set_status 를 쓴다(내용을 바꾸지 않는 동작).
--   * 동시에 고치기: 두 줄의 updated_at 을 주면 그 값과 같을 때만 바꾼다. 다르면 둘 다 바꾸지 않고
--       '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.'(P0001, event_notice_set_status 와 같은 문구 · 코드).
--   * 줄이 안 바뀐 까닭이 충돌이 아니면(권한 · RLS) 42501 '… 고칠 권한이 없습니다. 덮어쓰지 않았습니다.'
--   * 실행 권한: authenticated 만(방문자 anon 불가) — 기존 함수 3개와 같다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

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

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 함수를 바로 알게

-- 되돌림(5G): 함수 하나만 지운다(표 · 자료 변경 없음). 화면이 이 함수를 부르게 바뀐 뒤라면 화면을 먼저 되돌린다.
--   begin;
--   drop function if exists public.event_notice_update(bigint, jsonb, jsonb, text, timestamptz, timestamptz);
--   commit;
--   notify pgrst, 'reload schema';

-- 적용 뒤 확인(읽기 전용):
--   select proname, prosecdef, proacl, pg_get_function_identity_arguments(oid) from pg_proc where proname = 'event_notice_update';
--     기대: prosecdef false(invoker), proacl 에 anon · PUBLIC 없음, authenticated 있음
