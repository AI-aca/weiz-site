-- =====================================================================
-- 입시정보 AI — 묶음 IA. 통합 입시정보 글(type admission)에 글 틀 admission_info 를 붙일 수 있게 posts_template_type_check 하나만 바꾼다.
--
-- ** 운영 DB 적용 완료(2026-12-09 적용, 2026-12-12 --read-only 재확인). **
--   2026-12-09 운영 DB 시험(원장님 승인): supabase/tests/admission-info-test.sql 65건 일치 · rollback 후 적용.
--   2026-12-12 운영 DB 재시험(적용 완료 상태): 001 적용 전 체크 1건 제외 64건 일치 · rollback, 전후 --read-only 20항목 변경 0건.
--   시험: supabase/tests/admission-info-test.sql(이 묶음 본문 + 되돌림 본문 + 시험을 한 거래로, 끝은 rollback — DB 에 남는 것 없음).
--   적용하면 schema.sql 13절 묶음 B 의 posts_template_type_check 도 같은 모양으로 고친다(적용 기록과 함께, 따로 PR).
--
-- 왜(계획서 1-H, 총괄 채택 2026-12-09):
--   지금 제약은 notice 틀 4개 · story 틀 4개만 있고 type admission 에 붙일 틀 코드가 없다 → 입시정보 글은 template 이 반드시 null.
--   입시정보 틀 자료(template_data = 일정 표 등)를 저장하고, 서버 함수 ai-write 의 글 확인(post.template === req.template)과
--   글 만들기 화면의 틀 길을 그대로 쓰려면 admission ↔ admission_info 짝이 제약에 있어야 한다.
--
-- 전제(2026-12-09 운영 DB 읽기 전용 조회로 확인):
--   * posts_template_type_check 정의가 아래 v_old 와 글자 그대로 같다(review-flow.sql 묶음 B 그대로).
--   * posts 0줄(admission 0, template 있는 글 0). 제약을 다시 붙일 때 모든 줄을 검사하지만 지금은 0줄이다.
--   * posts_scope_check: admission 은 center_id null 만 → admission_info 글도 통합(원장님) 글만 된다(RLS can_manage(null) = 원장님만).
-- 바꾸지 않는 것: 칸 · 다른 제약 19개(posts 제약은 모두 20개) · 트리거(posts_guard · posts_template_lock · posts_event_lock · posts_touch · event_pair_check)
--   · 정책(posts_read · posts_write) · 권한 · 함수 · 자료. ai_runs · ai_limits · post_sources 도 그대로(template 은 자유 글자, jsonb 칸).
--   틀은 만든 뒤 바꿀 수 없다(posts_template_lock) — 직접 쓴 입시정보 글(template null)에 나중에 틀을 붙이거나 떼는 길은 없다.
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래), 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/admission-info.sql
-- 다시 실행해도 안전하다: 이미 적용된 DB 면 알림만 내고 바꾸지 않는다. 정의가 v_old · v_new 둘 다 아니면 아무것도 바꾸지 않고 멈춘다(55000).
-- 잠금: 제약을 바꾸는 동안 posts 에 배타 잠금(ACCESS EXCLUSIVE). 0줄이라 바로 끝난다. 5초 안에 잠금을 못 얻으면 멈춘다(바뀐 것 없음).
-- 적용 뒤 확인(읽기 전용):
--   select pg_get_constraintdef(oid), convalidated from pg_constraint
--    where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check';   → v_new 와 같음, true
--   select count(*) from pg_constraint where conrelid = 'public.posts'::regclass;            → 20(적용 전과 같음)
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 IA 본문 시작 ----
do $ia$
declare
  v_old constant text := 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text))))';
  v_new constant text := 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text)) OR ((template = ''admission_info''::text) AND (type = ''admission''::text))))';
  v_def text;
begin
  select pg_get_constraintdef(oid) into v_def
    from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check';
  if v_def = v_new then
    raise notice '묶음 IA: 이미 적용되어 있습니다. 바꾸지 않았습니다.';
    return;
  end if;
  if v_def is distinct from v_old then
    raise exception '묶음 IA: posts_template_type_check 가 예상과 다릅니다. 바꾸지 않았습니다. 지금 정의: %', coalesce(v_def, '(없음)')
      using errcode = '55000';
  end if;

  alter table public.posts drop constraint posts_template_type_check;
  alter table public.posts add constraint posts_template_type_check check (
    template is null
    or (template in ('newsletter', 'class_open', 'event_notice', 'general_notice') and type = 'notice')
    or (template in ('result_news', 'admission_story', 'class_look', 'study_note') and type = 'story')
    or (template in ('admission_info') and type = 'admission')
  );

  select pg_get_constraintdef(oid) into v_def
    from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check' and convalidated;
  if v_def is distinct from v_new then
    raise exception '묶음 IA: 바꾼 뒤 정의가 예상과 다릅니다(거래 전체 취소). 정의: %', coalesce(v_def, '(없음)') using errcode = '55000';
  end if;
end
$ia$;
-- ---- 묶음 IA 본문 끝 ----

commit;

-- 되돌림(IA): admission_info 글이 0건일 때만. 한 건이라도 있으면 아무것도 바꾸지 않고 멈춘다(P0001) —
--   그 글을 먼저 지우거나(공개된 적 있으면 원장님만), 되돌리지 말고 고칠 일을 새 묶음으로 한다.
--   이미 되돌린 DB 면 알림만 낸다. 정의가 v_old · v_new 둘 다 아니면 멈춘다(55000).
--   글을 지운 거래와 같은 거래에서 돌리지 않는다: 지운 줄의 지연 검사(event_pair_check)가 남아 있으면 ALTER TABLE 이
--   55006 "pending trigger events" 로 멈춘다(바뀐 것 없음 — 2026-12-09 흉내 DB 시험에서 확인). 지우기는 먼저 commit 한 뒤 따로 돌린다.
--   begin;
--   set local lock_timeout = '5s';
--   -- ---- 되돌림 IA 본문 시작 ----
--   do $ia_undo$
--   declare
--     v_old constant text := 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text))))';
--     v_new constant text := 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text)) OR ((template = ''admission_info''::text) AND (type = ''admission''::text))))';
--     v_def text;
--     v_n bigint;
--   begin
--     select pg_get_constraintdef(oid) into v_def
--       from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check';
--     if v_def = v_old then
--       raise notice '되돌림 IA: 이미 되돌려져 있습니다. 바꾸지 않았습니다.';
--       return;
--     end if;
--     if v_def is distinct from v_new then
--       raise exception '되돌림 IA: posts_template_type_check 가 예상과 다릅니다. 바꾸지 않았습니다. 지금 정의: %', coalesce(v_def, '(없음)')
--         using errcode = '55000';
--     end if;
--     lock table public.posts in access exclusive mode;   -- 세는 동안 새 글이 들어오지 않게
--     select count(*) into v_n from public.posts where template = 'admission_info';
--     if v_n > 0 then
--       raise exception '되돌림 IA: admission_info 글이 %건 있어 되돌리지 않습니다.', v_n using errcode = 'P0001';
--     end if;
--
--     alter table public.posts drop constraint posts_template_type_check;
--     alter table public.posts add constraint posts_template_type_check check (
--       template is null
--       or (template in ('newsletter', 'class_open', 'event_notice', 'general_notice') and type = 'notice')
--       or (template in ('result_news', 'admission_story', 'class_look', 'study_note') and type = 'story')
--     );
--
--     select pg_get_constraintdef(oid) into v_def
--       from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check' and convalidated;
--     if v_def is distinct from v_old then
--       raise exception '되돌림 IA: 되돌린 뒤 정의가 예상과 다릅니다(거래 전체 취소). 정의: %', coalesce(v_def, '(없음)') using errcode = '55000';
--     end if;
--   end
--   $ia_undo$;
--   -- ---- 되돌림 IA 본문 끝 ----
--   commit;
