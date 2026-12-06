-- =====================================================================
-- 확인 흐름 1단계 권한 시험(supabase/review-flow.sql 이 적용된 DB 에서) — 84건
--
-- **이 스크립트는 DB 에 아무것도 남기지 않는다.**
--   * 전체가 한 거래(begin)이고, 저장 문이 없다. 맨 끝은 결과를 담은 예외(raise exception)로 거래를 실패시키고 rollback 한다.
--     예외로 실패한 거래는 저장될 수 없다.
--   * 가짜 계정 3개(원장님 역할 …a1 / 송도 운영실 …b1 / 청라 운영실 …c1, 이메일 @example.invalid)를 거래 안에서만
--     auth.users·admins 에 넣는다. 진짜 계정은 읽지도 바꾸지도 않는다.
--   * 시험 글은 번호(900001~)를 직접 넣어 posts 번호 시퀀스를 쓰지 않는다(시퀀스는 rollback 으로 되돌아가지 않는다).
--   * 시험 도구(표 public._t1_result, 함수 public._t1_try·_t1_check)도 거래 안에서만 존재한다.
--
-- 실행: SQL Editor 에 붙여넣고 Run, 또는
--   npx --no-install supabase db query --remote=<project-ref> --yes -f supabase/tests/review-flow-test.sql
--   (이 CLI 는 여러 문장을 한 거래로 보내고 마지막 문장 결과만 돌려준다 — 그래서 결과를 예외 문구로 받는다)
-- 결과: 오류 문구 "REVIEW_FLOW_TEST total=84 mismatches=0" 이면 통과. 불일치가 있으면 그 줄(번호|기대|실제)이 이어서 나온다.
-- 확인: 실행 뒤 읽기 전용으로 표·줄 수가 실행 전과 같은지 본다(2026-12-06 운영 DB 에서 차이 0 확인).
-- 번호: 1xx 송도 운영실 · 2xx/5xx 값 확인 · 3xx 청라 운영실(남의 센터) · 4xx 원장님 · 6xx 방문자 · 7xx 지금 관리자 화면이 보내는 요청 모양(원장님)
-- =====================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

-- ===== 시험 도구(거래 안에서만 존재) =====
create table public._t1_result (seq int, label text, expected text, got text);
grant select, insert on public._t1_result to anon, authenticated;

create function public._t1_try(p_seq int, p_label text, p_expected text, p_sql text) returns void
language plpgsql as $f$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into public._t1_result values (p_seq, p_label, p_expected, 'ok:' || n);
  exception when others then
    insert into public._t1_result values (p_seq, p_label, p_expected, 'fail:' || sqlstate || ' ' || left(sqlerrm, 100));
  end;
end $f$;
create function public._t1_check(p_seq int, p_label text, p_ok boolean) returns void
language sql as $f$
  insert into public._t1_result values (p_seq, p_label, 'true', coalesce(p_ok::text, 'null'))
$f$;
grant execute on function public._t1_try(int, text, text, text) to anon, authenticated;
grant execute on function public._t1_check(int, text, boolean) to anon, authenticated;

-- 가짜 계정 3개(거래 안에서만)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-4000-8000-0000000000a1', 't1-owner@example.invalid',    'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000b1', 't1-songdo@example.invalid',   'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000c1', 't1-cheongna@example.invalid', 'authenticated', 'authenticated');
insert into public.admins (id, name, role, center_id) values
  ('00000000-0000-4000-8000-0000000000a1', '시험 원장', 'owner',   null),
  ('00000000-0000-4000-8000-0000000000b1', '시험 송도', 'manager', 'songdo'),
  ('00000000-0000-4000-8000-0000000000c1', '시험 청라', 'manager', 'cheongna');

-- 시험 글(시스템 권한). 번호를 직접 넣어 posts 번호 순서(시퀀스)를 쓰지 않는다
insert into public.posts (id, type, center_id, title, status) overriding system value values
  (900001, 'story', 'songdo',   '시험 임시', 'draft'),
  (900002, 'story', 'songdo',   '시험 대기', 'pending'),
  (900003, 'story', 'songdo',   '시험 공개', 'published'),
  (900004, 'story', 'cheongna', '청라 임시', 'draft');

-- ===== 송도 운영실 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select public._t1_try(101, 'M1 새 글 임시저장',            'ok:1', $q$insert into posts (id, type, center_id, title) overriding system value values (900011,'story','songdo','m1')$q$);
select public._t1_try(102, 'M1b 작성자 칸 속이기',         'ok:1', $q$insert into posts (id, type, center_id, title, author_id) overriding system value values (900012,'story','songdo','m1b','00000000-0000-4000-8000-0000000000a1')$q$);
select public._t1_try(103, 'M2 새 글 바로 확인 요청',      'ok:1', $q$insert into posts (id, type, center_id, title, status) overriding system value values (900013,'story','songdo','m2','pending')$q$);
select public._t1_try(104, 'M3 새 글 바로 공개',           'fail', $q$insert into posts (id, type, center_id, title, status) overriding system value values (900014,'story','songdo','m3','published')$q$);
select public._t1_try(105, 'M0 원본 표 쓰기(임시 글)',     'ok:1', $q$insert into post_sources (post_id, input) values (900001,'{}')$q$);
select public._t1_try(106, 'M4 임시→확인 요청',            'ok:1', $q$update posts set status='pending' where id=900001$q$);
select public._t1_try(107, 'M4b 원본 표 쓰기(대기 글)',    'fail', $q$insert into post_sources (post_id, input) values (900002,'{}')$q$);
select public._t1_try(108, 'M5 대기 중 내용 고치기',       'fail', $q$update posts set title='x' where id=900002$q$);
select public._t1_try(109, 'M6 대기→요청 취소',            'ok:1', $q$update posts set status='draft' where id=900002$q$);
select public._t1_try(110, 'M7 임시→공개',                 'fail', $q$update posts set status='published' where id=900002$q$);
select public._t1_try(111, 'M8 공개 글 고치기',            'fail', $q$update posts set title='x' where id=900003$q$);
select public._t1_try(112, 'M9 공개 글 내리면서 고치기',   'fail', $q$update posts set status='draft', title='x' where id=900003$q$);
select public._t1_try(113, 'M10 공개 글 내리기',           'ok:1', $q$update posts set status='draft' where id=900003$q$);
select public._t1_try(114, 'M20 내린 글 고치기',           'ok:1', $q$update posts set title='내린 뒤 고침' where id=900003$q$);
select public._t1_try(115, 'M21 내린 글 다시 확인 요청',   'ok:1', $q$update posts set status='pending' where id=900003$q$);
select public._t1_try(116, 'M11 공개됐던 글 지우기',       'fail', $q$delete from posts where id=900003$q$);
select public._t1_try(117, 'M11b 공개된 적 없는 임시 글 지우기', 'ok:1', $q$delete from posts where id=900011$q$);
select public._t1_try(118, 'M12 확인자 칸 속이기',         'ok:1', $q$update posts set reviewed_by='00000000-0000-4000-8000-0000000000a1' where id=900002$q$);
select public._t1_try(119, 'M13 남의 센터 글 고치기',      'ok:0', $q$update posts set title='x' where id=900004$q$);
select public._t1_try(120, 'M14 남의 센터로 새 글',        'fail', $q$insert into posts (id, type, center_id, title) overriding system value values (900015,'story','cheongna','m14')$q$);
select public._t1_try(121, 'M15 실적 보이게 넣기',         'fail', $q$insert into results (center_id, year, category, count, is_visible) values ('songdo',2027,'과학고',1,true)$q$);
select public._t1_try(122, 'M16 실적 숨겨 넣기',           'ok:1', $q$insert into results (center_id, year, category, count) values ('songdo',2027,'과학고',1)$q$);
select public._t1_try(123, 'M16b 숨긴 실적 공개로 바꾸기', 'fail', $q$update results set is_visible=true where center_id='songdo'$q$);
select public._t1_try(124, 'M17 일정 보이게 넣기(옛 화면)','fail', $q$insert into events (center_id, title, event_at, is_visible) values ('songdo','e17',now()+interval '7 days',true)$q$);
select public._t1_try(125, 'M18 일정 확인 요청',           'ok:1', $q$insert into events (center_id, title, event_at, status) values ('songdo','e18',now()+interval '7 days','pending')$q$);
select public._t1_try(126, 'M18b 대기 일정 고치기',        'fail', $q$update events set title='x' where center_id='songdo'$q$);
select public._t1_try(127, 'B1 소식지 넣기',               'ok:1', $q$insert into posts (id, type, center_id, title, template, newsletter_month, template_data) overriding system value values (900016,'notice','songdo','5월 소식지','newsletter','2027-05-01','{"weeks":[]}')$q$);
select public._t1_try(128, 'B2 같은 달 소식지 두 번째',    'fail', $q$insert into posts (id, type, center_id, title, template, newsletter_month) overriding system value values (900017,'notice','songdo','5월 소식지 2','newsletter','2027-05-01')$q$);
select public._t1_try(129, 'B3 센터 이야기 틀을 공지로',   'fail', $q$insert into posts (id, type, center_id, title, template) overriding system value values (900018,'notice','songdo','b3','class_look')$q$);
select public._t1_try(130, 'B4 틀 바꾸기',                 'fail', $q$update posts set template='class_open', newsletter_month=null where id=900016$q$);
select public._t1_try(131, 'B5 일반 글에 일정 연결',       'fail', $q$update posts set event_id=(select id from events where title='e18') where id=900012$q$);
select public._t1_try(132, 'B6 소식지 아닌 글에 달',       'fail', $q$update posts set newsletter_month='2027-06-01' where id=900012$q$);
select public._t1_try(133, 'B7 소식지 달이 1일이 아님',    'fail', $q$insert into posts (id, type, center_id, title, template, newsletter_month) overriding system value values (900020,'notice','songdo','b7','newsletter','2027-07-15')$q$);
reset role;

-- 시스템 권한으로 값 확인
select public._t1_check(201, 'C1 작성자는 로그인한 운영실로 저장', (select author_id = '00000000-0000-4000-8000-0000000000b1' from posts where id=900012));
select public._t1_check(202, 'C2 확인 요청 시각·요청자 DB 기록', (select requested_at is not null and requested_by = '00000000-0000-4000-8000-0000000000b1' from posts where id=900013));
select public._t1_check(203, 'C3 운영실이 넣은 확인자 값은 버려짐', (select reviewed_by is null from posts where id=900002));
select public._t1_check(204, 'C4 남의 센터 글 그대로', (select title = '청라 임시' from posts where id=900004));
select public._t1_check(205, 'C5 대기 일정은 방문자에게 숨김(is_visible=false)', (select is_visible = false and status = 'pending' from events where title='e18'));
select public._t1_check(206, 'C6 공개됐던 글은 내린 뒤에도 published_at 유지', (select published_at is not null and status = 'pending' from posts where id=900003));

-- ===== 청라 운영실 =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
set local role authenticated;
select public._t1_try(301, 'X1 송도 임시 글 읽기',          'ok:0', $q$select id from posts where id=900002$q$);
select public._t1_try(302, 'X2 송도 글 고치기',              'ok:0', $q$update posts set title='x' where id=900002$q$);
select public._t1_try(303, 'X3 송도 원본 표 읽기',           'ok:0', $q$select post_id from post_sources$q$);
select public._t1_try(304, 'X4 송도 일정 공개',              'ok:0', $q$update events set status='published' where center_id='songdo'$q$);
reset role;

-- ===== 원장님(가짜 owner) =====
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select public._t1_try(401, 'O1 돌려보내기(사유 없음)',      'fail', $q$update posts set status='draft' where id=900001$q$);
select public._t1_try(402, 'O2 돌려보내기(사유 있음)',      'ok:1', $q$update posts set status='draft', return_reason='개강일 확인' where id=900001$q$);
select public._t1_try(403, 'O3 임시 글 바로 공개',           'ok:1', $q$update posts set status='published' where id=900002$q$);
select public._t1_try(404, 'O4 공개 글 고치기',              'ok:1', $q$update posts set title='고침' where id=900002$q$);
select public._t1_try(405, 'O5 공개 글 지우기',              'ok:1', $q$delete from posts where id=900002$q$);
select public._t1_try(406, 'O6 실적 공개',                   'ok:1', $q$update results set is_visible=true where center_id='songdo'$q$);
select public._t1_try(407, 'O7 대기 일정 공개',              'ok:1', $q$update events set status='published' where title='e18'$q$);
select public._t1_try(408, 'O8 옛 화면 방식으로 일정 숨기기','ok:1', $q$update events set is_visible=false where title='e18'$q$);
select public._t1_try(409, 'O9 원장님 입시정보 바로 공개',   'ok:1', $q$insert into posts (id, type, center_id, title, status) overriding system value values (900019,'admission',null,'o9','published')$q$);
select public._t1_try(410, 'O10 확인 대기 글 공개',          'ok:1', $q$update posts set status='published' where id=900003$q$);
select public._t1_try(411, 'O11 소식지 틀 바꾸기(원장님도 불가)', 'fail', $q$update posts set template='class_open', newsletter_month=null where id=900016$q$);
reset role;

select public._t1_check(501, 'C7 돌려보낸 사유·확인자 DB 기록', (select return_reason = '개강일 확인' and reviewed_by = '00000000-0000-4000-8000-0000000000a1' and status='draft' from posts where id=900001));
select public._t1_check(502, 'C8 일정 공개 뒤 숨김: 상태 임시저장, is_visible=false, published_at 유지', (select status='draft' and is_visible=false and published_at is not null from events where title='e18'));
select public._t1_check(503, 'C9 원장님이 공개한 글의 확인자 기록', (select status='published' and reviewed_by = '00000000-0000-4000-8000-0000000000a1' and return_reason is null from posts where id=900003));

-- ===== 방문자 =====
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select public._t1_try(601, 'V1 공개 칸 읽기',                'ok:2', $q$select id, title, status, template, template_data, event_id, newsletter_month from posts$q$);
select public._t1_try(602, 'V2 돌려보낸 사유 칸 읽기',       'fail', $q$select return_reason from posts$q$);
select public._t1_try(603, 'V3 글 쓰기',                     'fail', $q$insert into posts (type, center_id, title) values ('story','songdo','v')$q$);
select public._t1_try(604, 'V4 원본 표 읽기',                'fail', $q$select * from post_sources$q$);
select public._t1_try(605, 'V5 일정 쓰기',                   'fail', $q$insert into events (center_id, title, event_at) values ('songdo','v',now())$q$);
select public._t1_try(606, 'V6 동의 확인 칸 읽기',           'fail', $q$select consent_confirmed from posts$q$);
select public._t1_try(607, 'V7 실적 쓰기',                   'fail', $q$insert into results (center_id, year, category, count) values ('songdo',2027,'과학고',1)$q$);
select public._t1_try(608, 'V8 select * (칸 제한 뒤 거절됨)','fail', $q$select * from posts$q$);
select public._t1_try(609, 'V9 방문자 코드 목록 칸 읽기',    'ok:2', $q$select id,type,center_id,category,title,summary,cover_url,pinned,published_at from posts where status='published'$q$);
select public._t1_try(610, 'V10 방문자 코드 본문 칸 읽기',   'ok:2', $q$select id,type,center_id,category,title,summary,body,cover_url,images,attachments,pinned,status,published_at,updated_at,created_at from posts where status='published'$q$);
select public._t1_try(611, 'V11 공개 일정 읽기',             'ok:0', $q$select id from events where is_visible$q$);
select public._t1_try(612, 'V12 공개 실적 합계 읽기',        'ok:1', $q$select * from results_total$q$);
reset role;

-- ===== 지금 관리자 화면이 보내는 요청 모양(원장님 계정) =====
-- 글: src/lib/admin/screens/posts.ts save()/remove() — 칸 전체 + status, insert/update 뒤 select('*'), delete by id
-- 설명회·실적: src/lib/admin/resource.ts — 폼 칸 전체(center_id 포함) insert/update, 목록의 보이기 바꾸기 update({is_visible}), delete by id
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select public._t1_try(701, 'AD1 글 임시저장(새 글)',     'ok:1', $q$insert into posts (id, type, center_id, category, title, summary, body, cover_url, images, attachments, pinned, consent_confirmed, status) overriding system value values (900031,'notice','songdo',null,'관리자 모양','요약','본문',null,'[]','[]',false,false,'draft') returning *$q$);
select public._t1_try(702, 'AD2 글 발행',                'ok:1', $q$update posts set type='notice', center_id='songdo', category=null, title='관리자 모양', summary='요약', body='본문', cover_url=null, images='[]', attachments='[]', pinned=false, consent_confirmed=false, status='published' where id=900031 returning *$q$);
select public._t1_try(703, 'AD3 발행 글 저장(고치기)',   'ok:1', $q$update posts set type='notice', center_id='songdo', category=null, title='관리자 모양 고침', summary='요약', body='본문2', cover_url=null, images='[]', attachments='[]', pinned=true, consent_confirmed=false, status='published' where id=900031 returning *$q$);
select public._t1_try(704, 'AD4 발행 취소',              'ok:1', $q$update posts set type='notice', center_id='songdo', category=null, title='관리자 모양 고침', summary='요약', body='본문2', cover_url=null, images='[]', attachments='[]', pinned=true, consent_confirmed=false, status='draft' where id=900031 returning *$q$);
select public._t1_try(705, 'AD5 글 삭제',                'ok:1', $q$delete from posts where id=900031$q$);
select public._t1_try(706, 'AD6 통합 설명회 넣기(보이기 켬)', 'ok:1', $q$insert into events (center_id, title, event_at, location, capacity, body, is_visible) values (null,'ad6',now()+interval '10 days','장소',20,'내용',true)$q$);
select public._t1_try(707, 'AD7 설명회 저장(폼 전체)',   'ok:1', $q$update events set center_id=null, title='ad6', event_at=now()+interval '11 days', location='장소2', capacity=30, body='내용2', is_visible=true where title='ad6'$q$);
select public._t1_try(708, 'AD8 설명회 숨기기(목록 버튼)', 'ok:1', $q$update events set is_visible=false where title='ad6'$q$);
select public._t1_try(709, 'AD9 설명회 다시 보이기',      'ok:1', $q$update events set is_visible=true where title='ad6'$q$);
select public._t1_try(710, 'AD10 설명회 삭제',            'ok:1', $q$delete from events where title='ad6'$q$);
select public._t1_try(711, 'AD11 실적 넣기(보이기 켬)',   'ok:1', $q$insert into results (center_id, year, category, school, count, is_visible) values ('cheongna',2027,'영재학교','시험학교',2,true)$q$);
select public._t1_try(712, 'AD12 실적 저장(폼 전체)',     'ok:1', $q$update results set center_id='cheongna', year=2027, category='영재학교', school='시험학교2', count=3, is_visible=true where school='시험학교'$q$);
select public._t1_try(713, 'AD13 실적 숨기기(목록 버튼)', 'ok:1', $q$update results set is_visible=false where school='시험학교2'$q$);
select public._t1_try(714, 'AD14 실적 다시 보이기',       'ok:1', $q$update results set is_visible=true where school='시험학교2'$q$);
select public._t1_try(715, 'AD15 실적 삭제',              'ok:1', $q$delete from results where school='시험학교2'$q$);
reset role;

-- ===== 결과(예외로 돌려받고 거래 실패 → 아무것도 남지 않음) =====
do $$
declare r text; n int; x int;
begin
  select count(*) into n from public._t1_result;
  select count(*), string_agg(seq || '|' || label || '|' || expected || '|' || left(got, 80), E'\n' order by seq)
    into x, r
    from public._t1_result where not (got = expected or got like expected || ':%');
  raise exception E'REVIEW_FLOW_TEST total=% mismatches=%\n%', n, x, coalesce(r, '');
end $$;
rollback;
