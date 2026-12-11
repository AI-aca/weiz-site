-- =====================================================================
-- 묶음 IA(입시정보 틀 admission_info 허용 — posts_template_type_check) 시험. supabase/admission-info.sql 의 본문 · 되돌림 본문 + 시험.
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다(제약 · 표 · 줄 · 권한 · 함수).**
--   * 전체가 한 거래(begin)이고, 저장 문(commit)이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--   * 묶음 IA 도 이 거래 안에서만 적용한다(본문은 supabase/admission-info.sql 의 "묶음 IA 본문"과 글자 그대로 같다).
--     되돌림 본문도 admission-info.sql 끝 주석의 "되돌림 IA 본문"에서 주석 머리(`--   `)만 뗀 것과 같다.
--   * 가짜 계정 2개(원장님 …e1 / 송도 운영실 …e2, 이메일 @example.invalid), 가짜 글(번호 908001~908099 직접 지정 — 글 번호
--     시퀀스를 쓰지 않는다, 제목 "[가짜] ia …")를 거래 안에서만 넣는다.
--   * 시험 도구(표 public._ia_result · _ia_state · _ia_sql, 함수 public._ia_try · _ia_check · _ia_snap)도 거래 안에서만 존재한다.
--   * 예약 · 문의 · 실적 등 개인정보 표는 읽지도 쓰지도 않는다.
--
-- 실행 대상: 묶음 IA 를 아직 적용하지 않은 DB(posts_template_type_check 가 review-flow.sql 묶음 B 그대로 — 2026-12-09 운영 DB).
--   이미 적용된 DB 에서는 001 이 불일치로 나온다(본문은 "이미 적용됨" 알림만 내고 넘어간다).
-- 실행(C:\dev\weiz-site 에서 — 승인 뒤에만):
--   npx --no-install supabase db query --remote=birijohbbhrysirxsjzy --yes -f <이 저장소>/supabase/tests/admission-info-test.sql
--   (이 CLI 는 여러 문장을 한 거래로 보내고 마지막 문장 결과만 돌려준다 — 그래서 결과를 예외 문구로 받는다)
-- 결과: 오류 문구 "ADMISSION_INFO_TEST total=N mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|라벨|기대|실제)이 이어서 나온다.
-- 실행 뒤 확인(읽기 전용, --read-only): posts_template_type_check 정의가 적용 전(v_old)과 같음, posts 제약 수 20 · 줄 수 그대로,
--   _ia 표 · 함수 0, 시험 계정(@example.invalid 의 …e1 · …e2) 0.
-- 기록: 2026-12-09 PGlite(PostgreSQL 17.5)에 운영 DB 의 posts 칸 · 제약 20개 · 트리거 5개 · 정책 · 권한 · 트리거 함수 본문을
--   옮긴 흉내 DB 에서 65건 일치.
--   2026-12-09 운영 DB(원장님 승인, 묶음 IA 미적용)에서 "ADMISSION_INFO_TEST total=65 mismatches=0"(rollback) 뒤 적용 완료.
--   2026-12-12 운영 DB(적용 완료 상태)에서 "ADMISSION_INFO_TEST total=65 mismatches=1"(001 적용 전 체크 1건만 불일치, 나머지 64건 일치 · rollback), 실행 전후 --read-only 20항목 변경 0건.
-- 번호: 0xx 처음 상태 · 1xx 원장님 새 글 · 2xx 값 확인(시스템 권한으로 다시 읽음) · 3xx 송도 운영실 · 4xx 원장님 고치기
--       5xx 시스템(SQL 편집기 · 마이그레이션 접속) · 6xx 방문자 · 8xx 끝 상태 · 9xx 되돌림 · 다시 적용
--   라벨 머리: Z 시스템 · O 원장님 · M 송도 운영실 · V 방문자 · C 값 확인 · R 되돌림 · A 다시 적용
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- ===== 시험 도구 =====
create table public._ia_result (seq int, label text, expected text, got text);
grant select, insert on public._ia_result to anon, authenticated;

create function public._ia_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    set constraints all immediate;     -- 지연 검사(event_pair_check)를 지금 돌린다
    set constraints all deferred;
    insert into public._ia_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then           -- 이 블록 안의 변경은 모두 취소된다 = 실제 요청이 거절된 뒤와 같다
    insert into public._ia_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100));
  end;
end $f$;
create function public._ia_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$ insert into public._ia_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null')) $f$;
grant execute on function public._ia_try(int, text, text, text) to anon, authenticated;
grant execute on function public._ia_check(int, text, boolean) to anon, authenticated;

-- posts 의 제약(바꾸는 것 하나 빼고) · 트리거 · 정책 · 권한 · 트리거 함수 본문 · RLS 켬 여부를 한 줄씩 요약
create function public._ia_snap() returns table (k text, v text)
language sql as $f$
  select 'con_other', md5(string_agg(conname || ':' || pg_get_constraintdef(oid), '|' order by conname))
    from pg_constraint where conrelid = 'public.posts'::regclass and conname <> 'posts_template_type_check'
  union all
  select 'con_n', count(*)::text from pg_constraint where conrelid = 'public.posts'::regclass
  union all
  select 'trg', md5(string_agg(tgname || ':' || tgenabled::text || ':' || pg_get_triggerdef(oid), '|' order by tgname))
    from pg_trigger where tgrelid = 'public.posts'::regclass and not tgisinternal
  union all
  select 'pol', md5(string_agg(polname || ':' || polcmd::text || ':' || polroles::text || ':' || coalesce(pg_get_expr(polqual, polrelid), '')
                               || ':' || coalesce(pg_get_expr(polwithcheck, polrelid), ''), '|' order by polname))
    from pg_policy where polrelid = 'public.posts'::regclass
  union all
  select 'acl', (select coalesce(relacl::text, '') || ':' || relrowsecurity || ':' || relforcerowsecurity from pg_class where oid = 'public.posts'::regclass)
             || ':' || (select md5(string_agg(attname || '=' || coalesce(attacl::text, ''), '|' order by attnum))
                          from pg_attribute where attrelid = 'public.posts'::regclass and attnum > 0 and not attisdropped)
  union all
  select 'cols', md5(string_agg(attname || ':' || format_type(atttypid, atttypmod) || ':' || attnotnull, '|' order by attnum))
    from pg_attribute where attrelid = 'public.posts'::regclass and attnum > 0 and not attisdropped
  union all
  select 'fn', md5(string_agg(proname || ':' || pg_get_functiondef(oid), '|' order by proname))
    from pg_proc where pronamespace = 'public'::regnamespace
     and proname in ('posts_guard', 'posts_template_lock', 'posts_event_lock', 'posts_touch', 'event_pair_check', 'is_owner', 'can_manage', 'same_content')
  union all
  select 'rows', count(*)::text from public.posts
$f$;
create table public._ia_state as select * from public._ia_snap();

-- 되돌림 · 다시 적용 시험(9xx)이 부를 본문(글자 그대로 — 위 머리말 참고)
create table public._ia_sql (k text primary key, sql text not null);
insert into public._ia_sql values
  ('apply', $q$do $ia$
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
$ia$$q$),
  ('undo', $q$do $ia_undo$
declare
  v_old constant text := 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text))))';
  v_new constant text := 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text)) OR ((template = ''admission_info''::text) AND (type = ''admission''::text))))';
  v_def text;
  v_n bigint;
begin
  select pg_get_constraintdef(oid) into v_def
    from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check';
  if v_def = v_old then
    raise notice '되돌림 IA: 이미 되돌려져 있습니다. 바꾸지 않았습니다.';
    return;
  end if;
  if v_def is distinct from v_new then
    raise exception '되돌림 IA: posts_template_type_check 가 예상과 다릅니다. 바꾸지 않았습니다. 지금 정의: %', coalesce(v_def, '(없음)')
      using errcode = '55000';
  end if;
  lock table public.posts in access exclusive mode;   -- 세는 동안 새 글이 들어오지 않게
  select count(*) into v_n from public.posts where template = 'admission_info';
  if v_n > 0 then
    raise exception '되돌림 IA: admission_info 글이 %건 있어 되돌리지 않습니다.', v_n using errcode = 'P0001';
  end if;

  alter table public.posts drop constraint posts_template_type_check;
  alter table public.posts add constraint posts_template_type_check check (
    template is null
    or (template in ('newsletter', 'class_open', 'event_notice', 'general_notice') and type = 'notice')
    or (template in ('result_news', 'admission_story', 'class_look', 'study_note') and type = 'story')
  );

  select pg_get_constraintdef(oid) into v_def
    from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check' and convalidated;
  if v_def is distinct from v_old then
    raise exception '되돌림 IA: 되돌린 뒤 정의가 예상과 다릅니다(거래 전체 취소). 정의: %', coalesce(v_def, '(없음)') using errcode = '55000';
  end if;
end
$ia_undo$$q$);

select public._ia_check(1, 'Z 적용 전: posts_template_type_check 가 review-flow.sql 묶음 B 그대로(admission 짝 없음)',
  (select pg_get_constraintdef(oid) = 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text))))'
     from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check'));
select public._ia_check(2, 'Z 적용 전: 시험 글 번호 908001~908099 · 시험 계정 없음',
  not exists (select 1 from public.posts where id between 908001 and 908099)
  and not exists (select 1 from auth.users where id in ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e2')));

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

select public._ia_check(3, 'Z 적용 뒤: 정의에 admission_info ↔ admission 짝 · 검사 끝남(convalidated) · 이름 같은 제약 하나',
  (select count(*) = 1 and bool_and(convalidated) and bool_and(pg_get_constraintdef(oid) like '%((template = ''admission_info''::text) AND (type = ''admission''::text))%')
     from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check'));

-- 가짜 계정 2개(거래 안에서만)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000e1', 'ia-owner@example.invalid',  'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000e2', 'ia-songdo@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000e1', '시험 원장', 'owner',   null),
  ('00000000-0000-4000-8000-0000000000e2', '시험 송도', 'manager', 'songdo');

-- ===== 원장님: 새 글 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select public._ia_try(101, 'O 통합 입시정보 + admission_info 임시저장', 'ok:1',
  $q$insert into public.posts (id, type, center_id, category, title, summary, body, status, template, template_data) overriding system value
     values (908001, 'admission', null, '과학고', '[가짜] ia 글1', '[가짜] 요약', '[가짜] 본문', 'draft', 'admission_info',
             '{"topic":"[가짜] 전형 정리","schools":["[가짜] 가나과학고"],"schedule":[{"what":"[가짜] 원서 접수","start":"2027-04-01"}]}')$q$);
select public._ia_try(102, 'O 통합 입시정보 + admission_info 바로 공개', 'ok:1',
  $q$insert into public.posts (id, type, center_id, category, title, body, status, template, template_data) overriding system value
     values (908002, 'admission', null, '영재학교', '[가짜] ia 글2', '[가짜] 본문', 'published', 'admission_info', '{}')$q$);
select public._ia_try(103, 'O 통합 입시정보 틀 없음(직접 쓰기 길 그대로)', 'ok:1',
  $q$insert into public.posts (id, type, center_id, title, body, status) overriding system value
     values (908003, 'admission', null, '[가짜] ia 글3', '[가짜] 본문', 'draft')$q$);
select public._ia_try(104, 'O 센터 이야기 + admission_info', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908004, 'story', 'songdo', '[가짜] ia x', 'draft', 'admission_info')$q$);
select public._ia_try(105, 'O 통합 공지 + admission_info', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908005, 'notice', null, '[가짜] ia x', 'draft', 'admission_info')$q$);
select public._ia_try(106, 'O 입시정보 + class_open', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908006, 'admission', null, '[가짜] ia x', 'draft', 'class_open')$q$);
select public._ia_try(107, 'O 입시정보 + admission_story(센터 이야기 틀)', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908007, 'admission', null, '[가짜] ia x', 'draft', 'admission_story')$q$);
select public._ia_try(108, 'O 입시정보 + 대소문자 다른 Admission_Info', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908008, 'admission', null, '[가짜] ia x', 'draft', 'Admission_Info')$q$);
select public._ia_try(109, 'O 입시정보 + admission_info + 센터 송도(posts_scope_check)', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908009, 'admission', 'songdo', '[가짜] ia x', 'draft', 'admission_info')$q$);
select public._ia_try(110, 'O admission_info + 일정 연결(posts_event_link_check)', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template, event_id) overriding system value
     values (908010, 'admission', null, '[가짜] ia x', 'draft', 'admission_info', '00000000-0000-4000-8000-00000000ee01')$q$);
select public._ia_try(111, 'O admission_info + 소식지 달(posts_newsletter_check)', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template, newsletter_month) overriding system value
     values (908011, 'admission', null, '[가짜] ia x', 'draft', 'admission_info', '2027-01-01')$q$);
select public._ia_try(112, 'O admission_info + 틀 자료가 객체 아님(posts_template_data_check)', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template, template_data) overriding system value
     values (908012, 'admission', null, '[가짜] ia x', 'draft', 'admission_info', '[1]')$q$);
select public._ia_try(113, 'O admission_info + 작성자를 운영실로 적어 보냄(트리거 · 기본값 판정)', 'ok:1',
  $q$insert into public.posts (id, type, center_id, title, status, template, author_id, reviewed_by) overriding system value
     values (908013, 'admission', null, '[가짜] ia 글13', 'draft', 'admission_info',
             '00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000e2')$q$);
reset role;
select public._ia_check(201, 'C 101: 틀 · 영역 · 통합 · 임시 · 작성자 원장님(기본값 auth.uid) · 확인 기록 빔 · 공개 시각 없음 · 틀 자료 그대로',
  (select type = 'admission' and center_id is null and template = 'admission_info' and status = 'draft'
          and author_id = '00000000-0000-4000-8000-0000000000e1' and published_at is null
          and requested_at is null and requested_by is null and reviewed_at is null and reviewed_by is null
          and template_data -> 'schedule' -> 0 ->> 'what' = '[가짜] 원서 접수'
     from public.posts where id = 908001));
select public._ia_check(202, 'C 102: 공개 · 공개 시각 · 확인자 원장님(posts_guard · posts_touch)',
  (select status = 'published' and published_at is not null and reviewed_at is not null
          and reviewed_by = '00000000-0000-4000-8000-0000000000e1' and author_id = '00000000-0000-4000-8000-0000000000e1'
     from public.posts where id = 908002));
select public._ia_check(203, 'C 101~113: 들어간 줄은 101 · 102 · 103 · 113 넷뿐',
  (select array_agg(id order by id) = array[908001, 908002, 908003, 908013]::bigint[] from public.posts where id between 908001 and 908099));
select public._ia_check(204, 'C 113: 원장님은 작성자를 보낸 값으로 적을 수 있고(지금 규칙 그대로) 확인자는 트리거가 지움',
  (select author_id = '00000000-0000-4000-8000-0000000000e2' and reviewed_by is null from public.posts where id = 908013));

-- ===== 원장님: 고치기 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select public._ia_try(401, 'O 만든 뒤 틀 떼기(admission_info → null)', 'fail:42501',
  $q$update public.posts set template = null where id = 908001$q$);
select public._ia_try(402, 'O 만든 뒤 틀 바꾸기(admission_info → class_open)', 'fail:42501',
  $q$update public.posts set template = 'class_open' where id = 908001$q$);
select public._ia_try(403, 'O 직접 쓴 입시정보에 나중에 틀 붙이기(null → admission_info)', 'fail:42501',
  $q$update public.posts set template = 'admission_info' where id = 908003$q$);
select public._ia_try(404, 'O 같은 틀 값을 함께 보내며 제목 · 틀 자료 고치기', 'ok:1',
  $q$update public.posts set template = 'admission_info', title = '[가짜] ia 글1 고침', template_data = '{"topic":"[가짜] 고침"}' where id = 908001$q$);
select public._ia_try(405, 'O 영역을 센터 이야기로(틀은 그대로)', 'fail:23514',
  $q$update public.posts set type = 'story', center_id = 'songdo' where id = 908001$q$);
select public._ia_try(406, 'O 영역을 통합 공지로(틀은 그대로)', 'fail:23514',
  $q$update public.posts set type = 'notice' where id = 908001$q$);
select public._ia_try(407, 'O 틀 자료를 배열로', 'fail:23514',
  $q$update public.posts set template_data = '[1]' where id = 908001$q$);
select public._ia_try(408, 'O 작성자 · 요청자 바꿔 보내기(트리거가 버림)', 'ok:1',
  $q$update public.posts set author_id = '00000000-0000-4000-8000-0000000000e2', requested_by = '00000000-0000-4000-8000-0000000000e2' where id = 908001$q$);
select public._ia_try(409, 'O 확인 요청(임시 → 확인 대기)', 'ok:1',
  $q$update public.posts set status = 'pending' where id = 908001$q$);
select public._ia_try(410, 'O 공개(확인 대기 → 공개)', 'ok:1',
  $q$update public.posts set status = 'published' where id = 908001$q$);
select public._ia_try(411, 'O 공개 글 틀 자료 고치기', 'ok:1',
  $q$update public.posts set template_data = '{"topic":"[가짜] 공개 뒤 고침"}' where id = 908002$q$);
reset role;
select public._ia_check(205, 'C 401~411: 틀 그대로 · 고친 제목 · 작성자 원장님 그대로 · 요청자 원장님(409) · 공개 · 확인자 원장님',
  (select template = 'admission_info' and type = 'admission' and center_id is null and title = '[가짜] ia 글1 고침'
          and template_data = '{"topic":"[가짜] 고침"}'::jsonb
          and author_id = '00000000-0000-4000-8000-0000000000e1' and requested_by = '00000000-0000-4000-8000-0000000000e1'
          and status = 'published' and published_at is not null and reviewed_by = '00000000-0000-4000-8000-0000000000e1'
     from public.posts where id = 908001));
select public._ia_check(206, 'C 403: 직접 쓴 글은 틀 없음 그대로 · 411: 공개 글 틀 자료 고침',
  (select template is null from public.posts where id = 908003)
  and (select template_data = '{"topic":"[가짜] 공개 뒤 고침"}'::jsonb and status = 'published' from public.posts where id = 908002));

-- ===== 송도 운영실 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000e2","role":"authenticated"}', true);
set local role authenticated;
select public._ia_try(301, 'M 통합 입시정보 + admission_info 새 글(RLS — 통합 글은 원장님만)', 'fail:42501',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908021, 'admission', null, '[가짜] ia x', 'draft', 'admission_info')$q$);
select public._ia_try(302, 'M 입시정보 + admission_info + 자기 센터(posts_scope_check)', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908022, 'admission', 'songdo', '[가짜] ia x', 'draft', 'admission_info')$q$);
select public._ia_try(303, 'M 센터 이야기 + admission_info', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908023, 'story', 'songdo', '[가짜] ia x', 'draft', 'admission_info')$q$);
select public._ia_try(304, 'M 센터 이야기 + admission_story 확인 요청(기존 틀 길 그대로)', 'ok:1',
  $q$insert into public.posts (id, type, center_id, title, status, template, author_id) overriding system value
     values (908024, 'story', 'songdo', '[가짜] ia 글24', 'pending', 'admission_story', '00000000-0000-4000-8000-0000000000e1')$q$);
select public._ia_try(305, 'M 원장님 입시정보 공개 글 고치기(RLS — 0줄)', 'ok:0',
  $q$update public.posts set title = '[가짜] ia x' where id in (908001, 908002)$q$);
select public._ia_try(306, 'M 원장님 입시정보 글 지우기(RLS — 0줄)', 'ok:0',
  $q$delete from public.posts where id in (908001, 908002, 908003, 908013)$q$);
select public._ia_check(307, 'M 읽기: 원장님 입시정보는 공개 글(908001 · 908002)만 보임',
  (select array_agg(id order by id) = array[908001, 908002]::bigint[] from public.posts where id in (908001, 908002, 908003, 908013)));
reset role;
select public._ia_check(207, 'C 304: 운영실 글 작성자는 운영실(보낸 값 버림) · 확인 대기 · 요청자 운영실',
  (select author_id = '00000000-0000-4000-8000-0000000000e2' and status = 'pending'
          and requested_by = '00000000-0000-4000-8000-0000000000e2' and template = 'admission_story'
     from public.posts where id = 908024));
select public._ia_check(208, 'C 305 · 306 뒤: 원장님 글 4건 그대로',
  (select count(*) = 4 and bool_and(title like '[가짜] ia 글%') from public.posts where id in (908001, 908002, 908003, 908013)));

-- ===== 시스템(SQL 편집기 · 마이그레이션 접속 — posts_guard 는 건너뛰지만 제약 · 틀 잠금은 그대로) =====
select public._ia_try(501, 'Z 센터 이야기 + admission_info', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908031, 'story', 'songdo', '[가짜] ia x', 'draft', 'admission_info')$q$);
select public._ia_try(502, 'Z 통합 공지 + class_open(다른 틀 짝 그대로)', 'ok:1',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908032, 'notice', null, '[가짜] ia 글32', 'draft', 'class_open')$q$);
select public._ia_try(503, 'Z 센터 이야기 + result_news(다른 틀 짝 그대로)', 'ok:1',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908033, 'story', 'songdo', '[가짜] ia 글33', 'draft', 'result_news')$q$);
select public._ia_try(504, 'Z 만든 뒤 틀 떼기(posts_template_lock 은 시스템에도 적용)', 'fail:42501',
  $q$update public.posts set template = null where id = 908001$q$);
select public._ia_try(505, 'Z 공지 + 틀 없음 · 센터 이야기 + 틀 없음(그대로)', 'ok:2',
  $q$insert into public.posts (id, type, center_id, title, status) overriding system value
     values (908034, 'notice', 'songdo', '[가짜] ia 글34', 'draft'), (908035, 'story', 'songdo', '[가짜] ia 글35', 'draft')$q$);

-- ===== 방문자 =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._ia_check(601, 'V 읽기: 공개된 입시정보 틀 글만(908001 · 908002), 틀 · 틀 자료 칸을 읽을 수 있음',
  (select array_agg(id order by id) = array[908001, 908002]::bigint[] and bool_and(template = 'admission_info' and template_data is not null)
     from public.posts where id between 908001 and 908099 and type = 'admission'));
select public._ia_try(602, 'V 입시정보 + admission_info 새 글', 'fail:42501',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908041, 'admission', null, '[가짜] ia x', 'draft', 'admission_info')$q$);
reset role;

-- ===== 끝 상태(바꾼 제약 하나 말고는 그대로) =====
select public._ia_check(801, 'Z 끝: posts_template_type_check = 묶음 IA 의 v_new · 검사 끝남',
  (select pg_get_constraintdef(oid) = 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text)) OR ((template = ''admission_info''::text) AND (type = ''admission''::text))))'
          and convalidated
     from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check'));
select public._ia_check(802, 'Z 끝: 다른 제약 · 제약 수 · 트리거 · 정책 · 권한 · 칸 · 트리거 함수 본문 같음',
  not exists (select k, v from public._ia_state where k <> 'rows' except select k, v from public._ia_snap() where k <> 'rows'));
select public._ia_check(803, 'Z 끝: 시험 줄 말고는 posts 줄 수 같음',
  (select count(*) from public.posts where id not between 908001 and 908099)::text = (select v from public._ia_state where k = 'rows'));

-- ===== 되돌림 · 다시 적용(시스템) =====
select public._ia_try(901, 'R admission_info 글이 있으면 되돌리지 않음', 'fail:P0001',
  (select sql from public._ia_sql where k = 'undo'));
select public._ia_check(902, 'R 901 뒤: 정의는 v_new 그대로',
  (select pg_get_constraintdef(oid) like '%admission_info%' from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check'));
delete from public.posts where id between 908001 and 908099 and template = 'admission_info';
set constraints all immediate;   -- 지운 줄의 지연 검사(event_pair_check)를 지금 끝낸다. 남은 지연 검사가 있으면 같은 거래의 ALTER TABLE 이 55006 으로 멈춘다
set constraints all deferred;
select public._ia_try(903, 'R admission_info 글 0건 → 되돌림', 'ok',
  (select sql from public._ia_sql where k = 'undo'));
select public._ia_check(904, 'R 903 뒤: 정의가 적용 전(review-flow.sql 묶음 B)과 글자 그대로 같음 · 나머지 요약 같음',
  (select pg_get_constraintdef(oid) = 'CHECK (((template IS NULL) OR ((template = ANY (ARRAY[''newsletter''::text, ''class_open''::text, ''event_notice''::text, ''general_notice''::text])) AND (type = ''notice''::text)) OR ((template = ANY (ARRAY[''result_news''::text, ''admission_story''::text, ''class_look''::text, ''study_note''::text])) AND (type = ''story''::text))))'
          and convalidated
     from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check')
  and not exists (select k, v from public._ia_state where k <> 'rows' except select k, v from public._ia_snap() where k <> 'rows'));
select public._ia_try(905, 'R 되돌린 뒤 입시정보 + admission_info 는 다시 거절', 'fail:23514',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908051, 'admission', null, '[가짜] ia x', 'draft', 'admission_info')$q$);
select public._ia_try(906, 'R 되돌림 두 번째(이미 되돌림 — 알림만)', 'ok',
  (select sql from public._ia_sql where k = 'undo'));
select public._ia_try(907, 'A 다시 적용', 'ok',
  (select sql from public._ia_sql where k = 'apply'));
select public._ia_try(908, 'A 다시 적용 두 번째(이미 적용 — 알림만)', 'ok',
  (select sql from public._ia_sql where k = 'apply'));
select public._ia_try(909, 'A 다시 적용 뒤 입시정보 + admission_info', 'ok:1',
  $q$insert into public.posts (id, type, center_id, title, status, template) overriding system value
     values (908052, 'admission', null, '[가짜] ia 글52', 'draft', 'admission_info')$q$);
select public._ia_check(910, 'A 끝: 정의 v_new · 나머지 요약 같음',
  (select pg_get_constraintdef(oid) like '%((template = ''admission_info''::text) AND (type = ''admission''::text))%'
     from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check')
  and not exists (select k, v from public._ia_state where k <> 'rows' except select k, v from public._ia_snap() where k <> 'rows'));
alter table public.posts drop constraint posts_template_type_check;   -- 정의를 엉뚱하게 바꿔 놓고(거래 안에서만)
alter table public.posts add constraint posts_template_type_check check (template is null or type = 'notice') not valid;
select public._ia_try(911, 'A 정의가 v_old · v_new 둘 다 아니면 적용하지 않음', 'fail:55000',
  (select sql from public._ia_sql where k = 'apply'));
select public._ia_try(912, 'R 정의가 v_old · v_new 둘 다 아니면 되돌리지 않음', 'fail:55000',
  (select sql from public._ia_sql where k = 'undo'));
select public._ia_check(913, 'Z 911 · 912 뒤: 엉뚱한 정의 그대로(둘 다 아무것도 바꾸지 않음)',
  (select pg_get_constraintdef(oid) = 'CHECK (((template IS NULL) OR (type = ''notice''::text))) NOT VALID'
     from pg_constraint where conrelid = 'public.posts'::regclass and conname = 'posts_template_type_check'));

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._ia_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 90), E'\n' order by seq)
    into x, r
    from public._ia_result where not (got = expected or got like expected || ':%' or got like expected || ' %');
  raise exception E'ADMISSION_INFO_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
