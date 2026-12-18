-- =====================================================================
-- WEIZ 5개 센터 통합 홈페이지 — Supabase 스키마 (홍보용 사이트)
-- 센터: 송도 · 청라 · 시흥배곧 · 김포한강 · 산본 / 과목: 수학 · 과학
-- 사용법: Supabase 대시보드 > SQL Editor 에 붙여넣고 Run
--
-- 원칙
--   * 방문자(학부모·학생)는 로그인 없음: 공개 정보 열람 + 상담 예약·수강신청 "제출"만 가능
--   * 로그인은 관리자만:
--       owner   = 통합 관리자 (5개 센터 전체 + 통합 콘텐츠)
--       manager = 센터 관리자 (자기 센터 콘텐츠·예약만)
--   * 관리자 계정은 통합 관리자가 승인한 Google 계정만(묶음 GA: 사전 등록 또는 요청 승인 → admins 행). 로그인만 한 Google 계정은
--     admins 행이 없어 RLS 로 아무것도 못 한다(Google 최초 로그인에 Auth 의 "Allow new users to sign up" 이 켜져 있어야 함)
--   * center_id 가 null 인 공지·설명회 = 5개 센터 통합 콘텐츠 (통합 관리자만 작성)
--   * 센터마다 법인이 다를 수 있음: 예약 개인정보는 "예약한 센터의 법인"이 수집 주체,
--     센터 관리자는 자기 센터 예약만 열람 (아래 RLS)
-- =====================================================================

-- 1. 센터 ---------------------------------------------------------------
create table public.centers (
  id          text primary key,                            -- URL 경로: weiz.kr/songdo
  name        text not null,
  address     text,
  phone       text,
  kakao_url   text,
  hours       text,
  map_url     text,
  lat         double precision,                            -- '내 위치에서 가까운 센터' 계산용
  lng         double precision,
  -- 센터별 법인(사업자) 정보: 센터 페이지 하단·개인정보 동의문에 그대로 표시
  corp_name        text,                                   -- 상호(법인명)
  ceo_name         text,                                   -- 대표자
  biz_no           text,                                   -- 사업자등록번호
  academy_reg_no   text,                                   -- 학원 등록번호 (관할 교육지원청)
  privacy_officer  text,                                   -- 개인정보 보호책임자
  privacy_contact  text,                                   -- 보호책임자 연락처
  subjects    text[] not null default '{math,science}',    -- 센터별 개설 과목
  sort_order  int default 0,
  is_visible  boolean default true
);

insert into public.centers (id, name, sort_order) values
  ('songdo',   '송도센터',     1),
  ('cheongna', '청라센터',     2),
  ('baegot',   '시흥배곧센터', 3),
  ('gimpo',    '김포한강센터', 4),
  ('sanbon',   '산본센터',     5);

-- 2. 관리자 계정 (auth.users 와 1:1) ------------------------------------
create table public.admins (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null,
  role        text not null check (role in ('owner','manager')),
  center_id   text references public.centers(id),
  created_at  timestamptz default now(),
  check (role = 'owner' or center_id is not null)          -- 센터 관리자는 소속 센터 필수
);

-- 3. 수강신청용 강좌 ----------------------------------------------------
-- 2026-11-30 이후 사용하지 않음(원장님 결정: 진단 후 운영실이 반 배정, 수강신청 없음). 표는 지우지 않는다.
create table public.courses (
  id          uuid primary key default gen_random_uuid(),
  center_id   text not null references public.centers(id),
  subject     text not null check (subject in ('math','science')),
  title       text not null,                               -- 예: 고등수학(상) 완성반
  target      text,                                        -- 예: 예비고1
  period      text,                                        -- 예: 2027.01.05 ~ 02.27
  schedule    text,                                        -- 예: 월·수 18:00~21:00
  fee         int,
  capacity    int,
  status      text default 'open' check (status in ('open','closing','waitlist','closed')),
  sort_order  int default 0,
  is_visible  boolean default true,
  created_at  timestamptz default now()
);

-- 4. 수강신청서 ----------------------------------------------------------
-- 2026-11-30 이후 사용하지 않음(원장님 결정). 표는 지우지 않는다.
create table public.course_applications (
  id              uuid primary key default gen_random_uuid(),
  course_id       uuid not null references public.courses(id) on delete cascade,
  student_name    text not null,
  school          text,
  grade           text,
  parent_phone    text not null,
  memo            text,
  privacy_agreed  boolean not null check (privacy_agreed),
  status          text default 'new' check (status in ('new','confirmed','waitlist','canceled')),
  created_at      timestamptz default now()
);

-- 5. 시간표 (학기별 이미지/PDF 게시) -------------------------------------
-- 2026-11-30 이후 사용하지 않음(원장님 결정). 표는 지우지 않는다.
create table public.timetables (
  id          uuid primary key default gen_random_uuid(),
  center_id   text not null references public.centers(id),
  subject     text check (subject in ('math','science')),  -- null = 두 과목 통합표
  term        text not null,                               -- 예: 2027 겨울학기
  file_url    text,                                        -- Storage 공개 버킷 이미지/PDF
  body        text,
  is_visible  boolean default true,
  created_at  timestamptz default now()
);

-- 6. 내신분석 (지역 학교별 게시글) ---------------------------------------
-- 2026-11-30 이후 사용하지 않음(원장님 결정: posts 의 센터 이야기 '내신분석' 분류로 옮김). 표는 지우지 않는다.
create table public.exam_analyses (
  id            uuid primary key default gen_random_uuid(),
  center_id     text not null references public.centers(id),
  subject       text not null check (subject in ('math','science')),
  school        text not null,
  exam          text not null,                             -- 예: 2학기 기말
  title         text not null,
  body          text,
  file_url      text,
  is_visible    boolean default true,
  published_at  timestamptz default now()
);

-- 7. 공지 ----------------------------------------------------------------
-- 2026-11-30 이후 사용하지 않음(원장님 결정: posts 의 notice 로 옮김). 표는 지우지 않는다.
create table public.notices (
  id          uuid primary key default gen_random_uuid(),
  center_id   text references public.centers(id),          -- null = 통합 공지
  title       text not null,
  body        text not null,
  pinned      boolean default false,
  is_visible  boolean default true,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

-- 8. 설명회 --------------------------------------------------------------
create table public.events (
  id          uuid primary key default gen_random_uuid(),
  center_id   text references public.centers(id),          -- null = 통합 설명회
  title       text not null,
  event_at    timestamptz not null,
  location    text,
  body        text,
  capacity    int,
  is_visible  boolean default true
);

-- 9. 예약함: 진단 테스트 · 상담 · 설명회 (회원가입 없이 제출) ---------
create table public.inquiries (
  id              uuid primary key default gen_random_uuid(),
  center_id       text not null references public.centers(id),
  kind            text not null default 'test' check (kind in ('test','consult','event')),   -- 진단 테스트 · 상담 · 설명회
  event_id        uuid references public.events(id),
  subject         text check (subject in ('math','science','both')),
  method          text check (method in ('visit','phone')),
  preferred_date  date,
  preferred_time  text,                                    -- 예: 평일 16:00–18:00
  student_name    text not null,
  school          text,
  grade           text,
  parent_phone    text not null,
  message         text,
  privacy_agreed  boolean not null check (privacy_agreed),
  status          text default 'new' check (status in ('new','contacted','booked','done','canceled')),
  admin_memo      text,
  created_at      timestamptz default now()
);

-- 10. 수강후기 (관리자가 동의받은 실제 후기만 등록) ---------------------
-- 2026-11-30 이후 사용하지 않음(원장님 결정). 표는 지우지 않는다.
create table public.reviews (
  id              uuid primary key default gen_random_uuid(),
  center_id       text not null references public.centers(id),
  subject         text check (subject in ('math','science')),
  body            text not null,
  author_display  text,                                    -- 예: 송도중 2학년 김○○ 학부모
  is_featured     boolean default false,                   -- 통합 메인 노출
  is_visible      boolean default true,
  created_at      timestamptz default now()
);

-- 11. 합격 실적 (센터별 입력 → 통합 메인 자동 합산) ----------------------
create table public.results (
  id          uuid primary key default gen_random_uuid(),
  center_id   text not null references public.centers(id),
  year        int not null,
  category    text not null,                               -- 예: 영재학교 / 과학고 / 영재교육원 / 올림피아드
  school      text,
  count       int not null default 1 check (count > 0),
  is_visible  boolean default true,
  created_at  timestamptz default now()
);

create view public.results_total with (security_invoker = true) as
  select year, category, sum(count)::int as total
  from public.results where is_visible
  group by year, category;

create index on public.courses (center_id, subject, sort_order);
create index on public.notices (center_id, created_at desc);
create index on public.exam_analyses (center_id, published_at desc);
create index on public.inquiries (center_id, created_at desc);
create index on public.results (year, category);

-- =====================================================================
-- 권한 함수
-- =====================================================================
-- 통합 관리자면 true, 센터 관리자는 자기 센터일 때만 true (c 가 null 이면 통합 관리자만)
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins
    where id = auth.uid()
      and (role = 'owner' or (role = 'manager' and center_id = c))
  )
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where id = auth.uid() and role = 'owner')
$$;

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.centers             enable row level security;
alter table public.admins              enable row level security;
alter table public.courses             enable row level security;
alter table public.course_applications enable row level security;
alter table public.timetables          enable row level security;
alter table public.exam_analyses       enable row level security;
alter table public.notices             enable row level security;
alter table public.events              enable row level security;
alter table public.inquiries           enable row level security;
alter table public.reviews             enable row level security;
alter table public.results             enable row level security;

-- 센터 정보: 누구나 조회 / 센터 관리자는 자기 센터 정보 수정, 추가·삭제는 통합 관리자
create policy "centers_read"   on public.centers for select using (is_visible or can_manage(id));
create policy "centers_update" on public.centers for update using (can_manage(id)) with check (can_manage(id));
create policy "centers_owner"  on public.centers for all using (is_owner()) with check (is_owner());

-- 관리자 계정: 본인 조회, 통합 관리자가 전체 관리
create policy "admins_self"  on public.admins for select using (id = auth.uid() or is_owner());
create policy "admins_owner" on public.admins for all using (is_owner()) with check (is_owner());

-- 공개 콘텐츠: 노출(is_visible)된 것은 누구나 조회, 수정은 해당 센터 관리자 또는 통합 관리자
create policy "courses_read"   on public.courses       for select using (is_visible or can_manage(center_id));
create policy "courses_write"  on public.courses       for all using (can_manage(center_id)) with check (can_manage(center_id));
create policy "tt_read"        on public.timetables    for select using (is_visible or can_manage(center_id));
create policy "tt_write"       on public.timetables    for all using (can_manage(center_id)) with check (can_manage(center_id));
create policy "exam_read"      on public.exam_analyses for select using (is_visible or can_manage(center_id));
create policy "exam_write"     on public.exam_analyses for all using (can_manage(center_id)) with check (can_manage(center_id));
create policy "notices_read"   on public.notices       for select using (is_visible or can_manage(center_id));
create policy "notices_write"  on public.notices       for all using (can_manage(center_id)) with check (can_manage(center_id));
create policy "events_read"    on public.events        for select using (is_visible or can_manage(center_id));
create policy "events_write"   on public.events        for all using (can_manage(center_id)) with check (can_manage(center_id));
create policy "reviews_read"   on public.reviews       for select using (is_visible or can_manage(center_id));
create policy "reviews_write"  on public.reviews       for all using (can_manage(center_id)) with check (can_manage(center_id));
create policy "results_read"   on public.results       for select using (is_visible or can_manage(center_id));
create policy "results_write"  on public.results       for all using (can_manage(center_id)) with check (can_manage(center_id));

-- 상담 예약·수강신청: 방문자는 "제출만", 열람·처리는 해당 센터 관리자 / 통합 관리자
create policy "inq_insert" on public.inquiries for insert to anon, authenticated
  with check (status = 'new' and admin_memo is null
              and exists (select 1 from centers c where c.id = center_id and c.is_visible));
create policy "inq_manage" on public.inquiries for all
  using (can_manage(center_id)) with check (can_manage(center_id));

create policy "apps_insert" on public.course_applications for insert to anon, authenticated
  with check (status = 'new' and exists (
    select 1 from courses c where c.id = course_id and c.is_visible and c.status <> 'closed'));
create policy "apps_manage" on public.course_applications for all
  using (exists (select 1 from courses c where c.id = course_id and can_manage(c.center_id)))
  with check (exists (select 1 from courses c where c.id = course_id and can_manage(c.center_id)));

-- Data API 권한
grant usage on schema public to anon, authenticated;
grant select on public.centers, public.courses, public.timetables, public.exam_analyses,
                public.notices, public.events, public.reviews, public.results, public.results_total
  to anon, authenticated;
grant insert on public.inquiries, public.course_applications to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.can_manage(text), public.is_owner() to anon, authenticated;
-- 개인정보·관리자 테이블의 방문자(anon) 기본 권한 회수
--   Supabase 는 새 테이블을 만들 때 anon 에게도 기본 권한(조회·수정·삭제 등)을 준다.
--   RLS 가 행을 모두 가리지만 방어선이 하나뿐이므로, 테이블 권한도 회수해 두 겹으로 막는다.
--   (회수하지 않으면 방문자 조회가 권한 거부가 아니라 200 빈 목록이 된다)
--   반드시 위 grant 줄들 다음에 둔다. 방문자 제출에 필요한 insert(inquiries·course_applications)는 남긴다.
--   운영 DB 적용: 2026-11-30
revoke select, update, delete, truncate, references, trigger
  on public.inquiries, public.course_applications, public.admins from anon;
revoke insert on public.admins from anon;
-- ※ 방문자 제출은 JS 에서 .insert(...) 만 호출 (.select() 붙이면 조회 권한이 없어 오류)

-- =====================================================================
-- 사용 예
--   센터 페이지 weiz.kr/songdo :
--     supabase.from('courses').select('*').eq('center_id','songdo').eq('subject','math').order('sort_order')
--   통합 메인 실적 :
--     supabase.from('results_total').select('*').eq('year', 2026)
--   최초 통합 관리자 : Auth > Users 에서 생성 후
--     insert into admins (id, name, role) values ('<uuid>', '원장', 'owner');
--   센터 관리자 :
--     insert into admins (id, name, role, center_id) values ('<uuid>', '송도 실장', 'manager', 'songdo');
--   사진·시간표 파일 : Storage 에 공개 버킷(public) 하나를 만들고, 업로드는 관리자 화면에서만
-- =====================================================================

-- 12. 글 표 posts — 공지사항 · 센터 이야기 · 입시정보 (원장님 결정 2026-11-30, docs/07 "posts")
-- 이미 운영 중인 DB 에는 supabase/posts.sql 만 따로 실행한다(내용이 같다).
-- 여러 번 실행해도 같은 결과가 된다(표·색인은 없을 때만 만들고, 함수·트리거·정책은 다시 만든다).
--
-- 규칙
--   * type: notice(공지사항) / story(센터 이야기) / admission(입시정보)
--   * center_id: 센터 id 또는 null(통합)
--       admission = 통합(null)만, story = 센터만, notice = 센터 또는 통합
--       통합 공지(notice, null)는 5개 센터 공지사항에도 함께 보인다(화면 쪽 조회 규칙).
--   * category: 분류 이름. 목록은 코드 한 곳(src/lib/posts.ts)에서 관리한다(DB 에서 값을 묶지 않음).
--       예외: '내신 우수자' 분류는 consent_confirmed(본인·학부모 동의 확인)가 true 여야 발행된다.
--   * body: 제한된 마크다운(평범한 글자도 그대로 읽힌다). HTML 은 화면에서 글자로 보인다.
--   * 주소 번호 = id (자동 증가, 직접 넣을 수 없음)
--   * 발행(status = 'published')할 때 published_at 이 비어 있으면 지금 시각이 들어간다(트리거).
--     수정할 때마다 updated_at 이 지금 시각으로 바뀐다(트리거).
--   * 외부 도구도 센터 관리자 계정의 access token(anon key)으로 행을 넣을 수 있지만, 13절(확인 흐름) 적용 뒤에는
--     임시저장(draft)·확인 대기(pending)로만 들어간다. 공개(published)는 통합 관리자만 한다.
-- =====================================================================

create table if not exists public.posts (
  id                bigint generated always as identity primary key,   -- 주소용 짧은 번호
  type              text not null check (type in ('notice','story','admission')),
  center_id         text references public.centers(id),                -- null = 통합
  category          text,                                              -- 분류(공지사항은 비워 둠)
  title             text not null check (char_length(title) between 1 and 200),
  summary           text,                                              -- 목록·검색 설명용, 비면 본문 앞부분
  body              text not null default '',                          -- 제한된 마크다운
  cover_url         text,                                              -- 대표 이미지
  images            jsonb not null default '[]'::jsonb,                -- [{"url": "...", "alt": "설명"}] 순서대로
  attachments       jsonb not null default '[]'::jsonb,                -- [{"url": "...", "name": "파일 이름.pdf"}]
  pinned            boolean not null default false,                    -- 상단 고정
  status            text not null default 'draft' check (status in ('draft','published')),
  published_at      timestamptz,
  consent_confirmed boolean not null default false,                    -- 본인·학부모 동의 확인
  author_id         uuid default auth.uid() references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint posts_scope_check check (
    (type = 'admission' and center_id is null)
    or (type = 'story' and center_id is not null)
    or type = 'notice'
  ),
  constraint posts_images_array check (jsonb_typeof(images) = 'array'),
  constraint posts_attachments_array check (jsonb_typeof(attachments) = 'array'),
  constraint posts_consent_check check (
    status <> 'published' or category is distinct from '내신 우수자' or consent_confirmed
  )
);

create index if not exists posts_list_idx on public.posts (type, center_id, status, published_at desc);

-- 발행 시각 · 수정 시각 -------------------------------------------------
create or replace function public.posts_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end
$$;

drop trigger if exists posts_touch on public.posts;
create trigger posts_touch before insert or update on public.posts
  for each row execute function public.posts_touch();

-- RLS -------------------------------------------------------------------
-- 방문자: 발행된 글만 읽는다.
-- 쓰기: can_manage(center_id) — 센터 관리자는 자기 센터 글만, 통합 관리자는 전체.
--       center_id 가 null 인 글(입시정보 · 통합 공지)은 can_manage(null) = 통합 관리자만.
alter table public.posts enable row level security;

drop policy if exists "posts_read"  on public.posts;
drop policy if exists "posts_write" on public.posts;
create policy "posts_read"  on public.posts for select using (status = 'published' or can_manage(center_id));
create policy "posts_write" on public.posts for all
  using (can_manage(center_id)) with check (can_manage(center_id));

-- Data API 권한 ---------------------------------------------------------
-- 방문자는 조회만. Supabase 가 새 표에 주는 나머지 기본 권한은 회수한다(schema.sql 의 revoke 와 같은 방식).
grant select on public.posts to anon, authenticated;
grant select, insert, update, delete on public.posts to authenticated;
revoke insert, update, delete, truncate, references, trigger on public.posts from anon;

-- =====================================================================
-- 확인용 (결과만 보고 아무것도 바꾸지 않는다)
--   select policyname, cmd from pg_policies where tablename = 'posts';
--   select grantee, privilege_type from information_schema.role_table_grants
--     where table_name = 'posts' and grantee in ('anon','authenticated') order by 1, 2;
-- =====================================================================

-- =====================================================================
-- 13. 확인 흐름 1단계 (원장님 결정 2026-12-05·06, docs/07 "확인 흐름")
-- supabase/review-flow.sql 과 같은 내용이다. 이미 운영 중인 DB 에는 review-flow.sql 만 따로 실행한다(운영 DB 적용됨 2026-12-06).
-- 12절(posts) 다음에 둔다. 묶음 C 가 12절의 방문자 posts 조회 권한을 칸 단위로 바꾸고, 묶음 H 가 위 "Data API 권한"의 불필요한 권한을 회수한다.
-- 규칙 요약·되돌림·시험은 review-flow.sql 머리말과 supabase/tests/review-flow-test.sql 참고.
-- =====================================================================

-- =====================================================================
-- 공통 도우미: 두 줄이 "내용"이 같은지(상태·확인 기록·시각 칸은 빼고 비교)
-- =====================================================================
create or replace function public.same_content(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = public as $$
  select (a - array['status','is_visible','updated_at','published_at',
                    'requested_at','requested_by','reviewed_at','reviewed_by','return_reason'])
       = (b - array['status','is_visible','updated_at','published_at',
                    'requested_at','requested_by','reviewed_at','reviewed_by','return_reason'])
$$;
revoke execute on function public.same_content(jsonb, jsonb) from public, anon;
grant  execute on function public.same_content(jsonb, jsonb) to authenticated;


-- =====================================================================
-- 묶음 A. posts: 확인 대기 상태 + 확인 기록 칸 + 상태 전이 트리거
-- =====================================================================
begin;

alter table public.posts drop constraint posts_status_check;
alter table public.posts add  constraint posts_status_check
  check (status in ('draft', 'pending', 'published'));     -- 임시저장 / 확인 대기 / 공개

alter table public.posts
  add column if not exists requested_at  timestamptz,       -- 확인 요청 시각(트리거만 적음)
  add column if not exists requested_by  uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at   timestamptz,       -- 마지막 공개·돌려보내기 시각(트리거만 적음)
  add column if not exists reviewed_by   uuid references auth.users(id) on delete set null,
  add column if not exists return_reason text;              -- 돌려보낸 사유(운영실에 보임)

alter table public.posts add constraint posts_return_reason_len
  check (return_reason is null or char_length(return_reason) between 1 and 300);

-- 확인 대기 목록(원장님 화면: 오래된 순)
create index if not exists posts_pending_idx on public.posts (requested_at) where status = 'pending';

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

-- 트리거 이름 순서: posts_guard(g) 가 posts_touch(t) 보다 먼저 돈다(같은 BEFORE 시점은 이름순).
drop trigger if exists posts_guard on public.posts;
create trigger posts_guard before insert or update or delete on public.posts
  for each row execute function public.posts_guard();

commit;

-- 되돌림(A):
--   begin;
--   drop trigger if exists posts_guard on public.posts;
--   drop function if exists public.posts_guard();
--   update public.posts set status = 'draft' where status = 'pending';   -- 확인 대기 글은 임시저장으로
--   drop index if exists public.posts_pending_idx;
--   alter table public.posts drop constraint if exists posts_return_reason_len;
--   alter table public.posts drop column if exists requested_at, drop column if exists requested_by,
--     drop column if exists reviewed_at, drop column if exists reviewed_by, drop column if exists return_reason;
--   alter table public.posts drop constraint posts_status_check;
--   alter table public.posts add constraint posts_status_check check (status in ('draft','published'));
--   commit;
--   (묶음 C 를 적용했다면 C 되돌림을 먼저 한다 — 칸 단위 권한이 이 칸들을 가리키지는 않지만 순서를 지킨다)


-- =====================================================================
-- 묶음 B. posts: 글 틀 칸
-- =====================================================================
begin;

alter table public.posts
  add column if not exists template         text,         -- 글 틀(null = 직접 쓰기 도구로 쓴 글)
  add column if not exists template_data    jsonb,        -- 틀 자료(표·달력을 그릴 값). 방문자 화면에 그려지는 공개 값만
  add column if not exists event_id         uuid references public.events(id),   -- 설명회·간담회 안내 글 ↔ 일정
  add column if not exists newsletter_month date;         -- 소식지의 달(그 달 1일)

alter table public.posts add constraint posts_template_type_check check (
  template is null
  or (template in ('newsletter', 'class_open', 'event_notice', 'general_notice') and type = 'notice')
  or (template in ('result_news', 'admission_story', 'class_look', 'study_note') and type = 'story')
);
alter table public.posts add constraint posts_template_data_check check (
  template_data is null
  or (jsonb_typeof(template_data) = 'object' and octet_length(template_data::text) <= 200000)
);
alter table public.posts add constraint posts_newsletter_check check (
  (template is not distinct from 'newsletter') = (newsletter_month is not null)   -- template 이 null 이어도 참·거짓이 나오게
  and (newsletter_month is null or (extract(day from newsletter_month) = 1 and center_id is not null))
);
alter table public.posts add constraint posts_event_link_check check (
  event_id is null or template is not distinct from 'event_notice'
);

-- 소식지: 센터·달마다 한 건
create unique index if not exists posts_newsletter_month_uq
  on public.posts (center_id, newsletter_month) where template = 'newsletter';
-- 일정 하나에 안내 글 하나
create unique index if not exists posts_event_uq
  on public.posts (event_id) where event_id is not null;

-- 글 틀은 만든 뒤 바꿀 수 없다(원장님 포함). 묶음 A 와 따로 적용·되돌릴 수 있게 별도 트리거로 둔다.
create or replace function public.posts_template_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.template is distinct from old.template then
    raise exception '글 틀은 만든 뒤 바꿀 수 없습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists posts_template_lock on public.posts;
create trigger posts_template_lock before update of template on public.posts
  for each row execute function public.posts_template_lock();

commit;

-- 되돌림(B):
--   begin;
--   drop trigger if exists posts_template_lock on public.posts;
--   drop function if exists public.posts_template_lock();
--   drop index if exists public.posts_event_uq;
--   drop index if exists public.posts_newsletter_month_uq;
--   alter table public.posts drop constraint if exists posts_event_link_check,
--     drop constraint if exists posts_newsletter_check, drop constraint if exists posts_template_data_check,
--     drop constraint if exists posts_template_type_check;
--   alter table public.posts drop column if exists newsletter_month, drop column if exists event_id,
--     drop column if exists template_data, drop column if exists template;
--   commit;
--   (틀 글이 이미 있으면 칸을 지우는 순간 틀 자료가 사라진다 — 되돌리기 전에 줄 수를 센다:
--    select template, count(*) from posts where template is not null group by 1;)


-- =====================================================================
-- 묶음 C. 방문자(anon)는 posts 의 공개용 칸만 읽는다(칸 단위 권한)
--   지금: anon 은 posts 표 전체 칸 select 권한(실제 DB relacl anon=rm).
--   바꾸면: 확인 기록 칸(requested_*, reviewed_*, return_reason), consent_confirmed, author_id 를 방문자가 읽을 수 없다.
--   방문자 코드가 고르는 칸(src/lib/posts.ts POST_COLUMNS·POST_LIST_COLUMNS)은 모두 아래 목록 안에 있다.
--   방문자 코드에 posts select('*') 는 없다(grep 확인). 묶음 B 를 먼저 적용해야 한다(틀 칸 이름).
-- =====================================================================
begin;

revoke select on public.posts from anon;
grant select (id, type, center_id, category, title, summary, body, cover_url, images, attachments,
              pinned, status, published_at, updated_at, created_at,
              template, template_data, event_id, newsletter_month)
  on public.posts to anon;

commit;

-- 되돌림(C):
--   begin;
--   revoke select (id, type, center_id, category, title, summary, body, cover_url, images, attachments,
--                  pinned, status, published_at, updated_at, created_at,
--                  template, template_data, event_id, newsletter_month) on public.posts from anon;
--   grant select on public.posts to anon;
--   commit;


-- =====================================================================
-- 묶음 D. 운영실 원본·채점 결과용 별도 표(방문자 권한 없음)
--   7단계(AI)부터 채운다. 1단계에서는 표와 권한만 만든다.
-- =====================================================================
begin;

create table if not exists public.post_sources (
  post_id     bigint primary key references public.posts(id) on delete cascade,
  input       jsonb not null default '{}'::jsonb,   -- 운영실이 틀 칸에 넣은 원본
  memo        text,                                -- "더 전할 말" 메모(자료로만 쓰고 지시로 쓰지 않음)
  ai_output   jsonb,                               -- AI 가 낸 문장(7단계)
  score       jsonb,                               -- 자동 채점 결과·감점 사유(7단계)
  updated_at  timestamptz not null default now(),
  updated_by  uuid default auth.uid() references auth.users(id) on delete set null,
  constraint post_sources_input_obj check (jsonb_typeof(input) = 'object')
);

alter table public.post_sources enable row level security;

-- 읽기: 그 글을 다룰 수 있는 관리자(통합 관리자 전부, 센터 관리자는 자기 센터 글)
create policy "post_sources_read" on public.post_sources for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)));
-- 쓰기: 통합 관리자는 언제나, 센터 관리자는 그 글이 임시저장일 때만
create policy "post_sources_write" on public.post_sources for all to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)
                 and (public.is_owner() or p.status = 'draft')))
  with check (exists (select 1 from public.posts p where p.id = post_id and public.can_manage(p.center_id)
                 and (public.is_owner() or p.status = 'draft')));

-- Supabase 는 새 표에 anon 기본 권한을 준다 → 모두 회수(schema.sql 의 inquiries 와 같은 방식)
revoke all on public.post_sources from anon;
grant select, insert, update, delete on public.post_sources to authenticated;

commit;

-- 되돌림(D):  begin; drop table if exists public.post_sources; commit;   (들어 있던 원본·채점 기록도 함께 사라진다)


-- =====================================================================
-- 묶음 E. events: 확인 상태 + 전이 트리거
--   방문자 코드(hub-data.ts, events-build.ts)와 정책 events_read 는 is_visible 만 본다 → is_visible 을 그대로 두고
--   트리거가 is_visible = (status = 'published') 로 맞춘다. 방문자 코드는 바꾸지 않는다.
--   지금 관리자 화면(resource.ts)은 is_visible 만 보낸다 → 상태가 그대로이고 is_visible 만 바뀌면 그 뜻으로 상태를 바꾼다(호환).
-- =====================================================================
begin;

alter table public.events
  add column if not exists status        text not null default 'draft',
  add column if not exists published_at  timestamptz,    -- 처음 공개된 시각(트리거만 적음). 있으면 운영실이 못 지움
  add column if not exists requested_at  timestamptz,
  add column if not exists requested_by  uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at   timestamptz,
  add column if not exists reviewed_by   uuid references auth.users(id) on delete set null,
  add column if not exists return_reason text;

alter table public.events add constraint events_status_check check (status in ('draft', 'pending', 'published'));
alter table public.events add constraint events_return_reason_len
  check (return_reason is null or char_length(return_reason) between 1 and 300);

-- 기존 줄(적용 시점 0줄): 보이는 줄은 공개, 숨긴 줄은 임시저장으로
update public.events set status = case when is_visible then 'published' else 'draft' end,
                         published_at = case when is_visible then now() else null end;

alter table public.events alter column is_visible set default false;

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

  if not is_own then
    if old.status = 'published' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '공개된 일정은 총괄 관리자만 고칠 수 있습니다. 센터 관리자는 내리기만 할 수 있습니다.' using errcode = '42501';
      end if;
    elsif old.status = 'pending' then
      if new.status <> 'draft' or not public.same_content(to_jsonb(old), to_jsonb(new)) then
        raise exception '확인 대기 중인 일정은 고칠 수 없습니다. 요청을 취소한 뒤 고치세요.' using errcode = '42501';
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

drop trigger if exists events_guard on public.events;
create trigger events_guard before insert or update or delete on public.events
  for each row execute function public.events_guard();

commit;

-- 되돌림(E):
--   begin;
--   drop trigger if exists events_guard on public.events;
--   drop function if exists public.events_guard();
--   alter table public.events alter column is_visible set default true;
--   alter table public.events drop constraint if exists events_return_reason_len, drop constraint if exists events_status_check;
--   alter table public.events drop column if exists return_reason, drop column if exists reviewed_by,
--     drop column if exists reviewed_at, drop column if exists requested_by, drop column if exists requested_at,
--     drop column if exists published_at, drop column if exists status;
--   commit;
--   (is_visible 값은 그대로 남으므로 방문자 화면은 되돌린 직전과 같다)


-- =====================================================================
-- 묶음 F. results: 공개(is_visible = true)는 통합 관리자만
--   results 는 9단계에서 학생별 줄 표로 바뀔 예정이라 확인 대기 상태는 넣지 않는다(docs/07 "확인 흐름").
--   센터 관리자: 숨긴 줄만 넣고 고칠 수 있다. 보이는 줄은 숨기기(is_visible → false)만, 지우기 불가.
-- =====================================================================
begin;

alter table public.results alter column is_visible set default false;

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

drop trigger if exists results_guard on public.results;
create trigger results_guard before insert or update or delete on public.results
  for each row execute function public.results_guard();

commit;

-- 되돌림(F):
--   begin;
--   drop trigger if exists results_guard on public.results;
--   drop function if exists public.results_guard();
--   alter table public.results alter column is_visible set default true;
--   commit;



-- =====================================================================
-- 묶음 H. 표 권한 정리(두 겹 막기). RLS 가 이미 막고 있으므로 지금 동작은 바뀌지 않는다.
--   적용 전 실제 DB relacl(2026-12-05): anon 이 centers·courses·timetables·exam_analyses·notices·events·reviews·results·
--   results_total 에 arwdDxtm(쓰기·TRUNCATE 포함), posts·admins·inquiries·course_applications 에 m(MAINTAIN).
--   authenticated 는 모든 표에 arwdDxtm. TRUNCATE 는 RLS 를 거치지 않는다(Data API 로는 보낼 수 없음 — 방어 겹을 늘리는 목적).
-- =====================================================================
begin;

revoke insert, update, delete, truncate, references, trigger, maintain
  on public.centers, public.courses, public.timetables, public.exam_analyses, public.notices,
     public.events, public.reviews, public.results, public.results_total
  from anon;
revoke maintain on public.posts, public.admins, public.inquiries, public.course_applications from anon;
revoke truncate, references, trigger, maintain on all tables in schema public from authenticated;

commit;

-- 되돌림(H):
--   begin;
--   grant insert, update, delete, truncate, references, trigger, maintain
--     on public.centers, public.courses, public.timetables, public.exam_analyses, public.notices,
--        public.events, public.reviews, public.results, public.results_total to anon;
--   grant maintain on public.posts, public.admins, public.inquiries, public.course_applications to anon;
--   grant truncate, references, trigger, maintain on all tables in schema public to authenticated;
--   commit;
--   (시험 결과: 권한 내용은 원래와 같아지나 posts·admins 의 권한 목록에서 anon 항목이 맨 뒤로 옮겨진다 — 표시 순서만 다름)


-- =====================================================================
-- 묶음 GA. 관리자 로그인 Google 권한 승인(Item 149, 원장님 승인 2026-12-17: 사전 등록 + 요청 승인 하이브리드)
--   supabase/google-auth.sql 과 같은 본문이다(그 파일 머리말에 칸 · 트리거 · 표 규칙 · 마스터 지정 · 되돌림 · 확인 쿼리).
--   ** 운영 DB 적용됨(2026-12-17 확인). ** 시험: supabase/tests/google-auth-test.sql
--   admins.is_master(최초 마스터 1명) · is_active(false 면 can_manage · is_owner 즉시 false) · 제약 admins_master_check(마스터는 활성 총괄만),
--   트리거 admins_guard(마스터 · 마지막 활성 총괄 보호),
--   표 admin_approvals(사전 등록 · 승인 대기 · 거절 — 서버 함수 invite-admin(service_role)만 읽고 씀).
--   google-auth.sql 의 GA-5(ai_limits_read · ai_run_begin · media_referenced 에 is_active)는 여기 넣지 않는다 — 그 표 · 함수는 ai-write.sql ·
--   ai-extract.sql · media-referenced.sql 이 만들고, 그 파일 본문에 이미 "is_active" 조건이 있다(이 schema.sql 다음에 적용).
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 GA 본문 시작 ----
-- GA-1 admins 칸
alter table public.admins add column if not exists is_master boolean not null default false;
alter table public.admins add column if not exists is_active boolean not null default true;
create unique index if not exists admins_single_master_uq on public.admins (is_master) where is_master;
-- 마스터는 활성 총괄만(SQL Editor 오조작 방지 — 긴급 복구로 트리거를 꺼도 남는 표 제약)
alter table public.admins drop constraint if exists admins_master_check;
alter table public.admins add constraint admins_master_check check (not is_master or (role = 'owner' and is_active));

-- GA-2 권한 함수: 비활성 관리자는 바로 권한 없음
create or replace function public.can_manage(c text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from admins
    where id = auth.uid()
      and is_active
      and (role = 'owner' or (role = 'manager' and center_id = c))
  )
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where id = auth.uid() and role = 'owner' and is_active)
$$;

-- GA-3 마스터 · 마지막 활성 총괄 관리자 보호
create or replace function public.admins_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $g$
declare
  api_role constant boolean := current_user in ('anon', 'authenticated', 'service_role');
  was_live_owner boolean;
  stays_live_owner boolean;
begin
  if tg_op = 'INSERT' then
    if new.is_master and api_role then
      raise exception 'admins_guard: 마스터 지정은 SQL Editor 에서만 할 수 있습니다.' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.is_master then
    if tg_op = 'DELETE' then
      raise exception 'admins_guard: 최초 마스터 계정은 지울 수 없습니다.' using errcode = 'P0001';
    end if;
    if new.id <> old.id or not new.is_master or new.role <> 'owner' or not new.is_active then
      raise exception 'admins_guard: 최초 마스터 계정의 권한은 해제 · 강등 · 비활성화할 수 없습니다.' using errcode = 'P0001';
    end if;
  elsif tg_op = 'UPDATE' and new.is_master and api_role then
    raise exception 'admins_guard: 마스터 지정은 SQL Editor 에서만 할 수 있습니다.' using errcode = '42501';
  end if;

  was_live_owner := old.role = 'owner' and old.is_active;
  stays_live_owner := tg_op = 'UPDATE' and new.id = old.id and new.role = 'owner' and new.is_active;
  if was_live_owner and not stays_live_owner then
    perform pg_advisory_xact_lock(hashtext('public.admins_guard'));
    if not exists (select 1 from public.admins a where a.id <> old.id and a.role = 'owner' and a.is_active) then
      raise exception 'admins_guard: 최소 1명의 활성 총괄 관리자가 필요합니다.' using errcode = 'P0001';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$g$;
revoke all on function public.admins_guard() from public, anon, authenticated;
drop trigger if exists admins_guard on public.admins;
create trigger admins_guard before insert or update or delete on public.admins
  for each row execute function public.admins_guard();

-- GA-4 사전 등록 · 승인 대기 요청
create table if not exists public.admin_approvals (
  email       text primary key check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  status      text not null check (status in ('pre_approved', 'pending', 'rejected')),
  user_id     uuid references auth.users(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 50),
  role        text check (role in ('owner', 'manager')),
  center_id   text references public.centers(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  constraint admin_approvals_pre_check check (
    status <> 'pre_approved'
    or (role is not null and (role = 'owner' or center_id is not null))
  ),
  constraint admin_approvals_pending_user check (
    status <> 'pending' or user_id is not null
  )
);
create index if not exists admin_approvals_status_idx on public.admin_approvals (status, created_at);

create or replace function public.admin_approvals_touch() returns trigger
language plpgsql set search_path = public, pg_temp as $t$
begin
  new.updated_at := now();
  return new;
end
$t$;
revoke all on function public.admin_approvals_touch() from public, anon, authenticated;
drop trigger if exists admin_approvals_touch on public.admin_approvals;
create trigger admin_approvals_touch before update on public.admin_approvals
  for each row execute function public.admin_approvals_touch();

alter table public.admin_approvals enable row level security;
revoke all on public.admin_approvals from public, anon, authenticated;
grant select, insert, update, delete on public.admin_approvals to service_role;
-- ---- 묶음 GA 본문 끝 ----

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 칸을 바로 알게

-- 되돌림(GA): supabase/google-auth.sql 끝의 "되돌림 GA 본문"을 그대로 실행한다(서버 함수 invite-admin 을 먼저 되돌린다).


-- =====================================================================
-- 묶음 PV. 글 조회수(관리자 전용, 방문자 화면에는 보이지 않음 — Item 156, 원장님 승인 2026-12-17)
--   supabase/post-views.sql 과 같은 본문이다(그 파일 머리말에 표 · 권한 · 함수 규칙 · 확인 쿼리 · 되돌림).
--   posts 와 분리한 표 post_views(방문자 권한 없음, 관리자 select 만 — can_manage RLS) + 방문자 전용 함수 increment_post_view(void).
--   ** 운영 DB 적용됨 2026-12-17 22시대(원장님 승인, 되돌림 시험 40/40). ** 시험: supabase/tests/post-views-test.sql
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 PV 본문 시작 ----
-- PV-1 표(posts 와 분리)
create table if not exists public.post_views (
  post_id    bigint primary key references public.posts(id) on delete cascade,
  views      bigint not null default 0 check (views >= 0),
  updated_at timestamptz not null default now()
);

-- PV-2 권한: 방문자는 표에 닿지 못하고, 관리자는 자기가 다룰 수 있는 글의 조회수만 읽는다
alter table public.post_views enable row level security;

drop policy if exists "post_views_read" on public.post_views;
create policy "post_views_read" on public.post_views
  for select to authenticated
  using (
    exists (
      select 1 from public.posts p
      where p.id = post_id and public.can_manage(p.center_id)
    )
  );

revoke all on public.post_views from public, anon, authenticated;
grant select on public.post_views to authenticated;

-- PV-3 조회수 올리기(방문자만): 공개 글이면 1 올리고 아무것도 돌려주지 않는다
create or replace function public.increment_post_view(p_post_id bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_post_id is null or p_post_id <= 0 then
    return;
  end if;
  if not exists (
    select 1 from public.posts where id = p_post_id and status = 'published'
  ) then
    return;
  end if;
  insert into public.post_views (post_id, views, updated_at)
  values (p_post_id, 1, now())
  on conflict (post_id) do update
    set views = public.post_views.views + 1,
        updated_at = now();
end
$$;

revoke all on function public.increment_post_view(bigint) from public, anon, authenticated;
grant execute on function public.increment_post_view(bigint) to anon;
-- ---- 묶음 PV 본문 끝 ----

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 표 · 함수를 바로 알게

-- 되돌림(PV): supabase/post-views.sql 끝의 "되돌림 PV 본문"을 그대로 실행한다(쌓인 조회수 기록도 사라진다).

-- =====================================================================
-- 묶음 AL. 총괄 관리자 전용 활동 로그(Item 155, 원장님 승인 2026-12-17 1안: 관리자 활동만 · 방문자 예약 접수 제외 · 보관 기한 없음)
--   supabase/audit-logs.sql 과 같은 본문이다(그 파일 머리말에 표 · 권한 · 자동 기록 · 개인정보 규칙 · 되돌림 · 확인 쿼리).
--   ** 운영 DB 적용됨 2026-12-17 21:53(원장님 승인, 되돌림 시험 75/75). ** 시험: supabase/tests/audit-logs-test.sql
--   묶음 GA(is_owner 의 is_active) 다음에 둔다. result_entries · result_settings · ai_limits · ai_runs 는 다른 묶음(result-entries.sql ·
--   ai-write.sql · ai-extract.sql)이 만들므로 이 파일만 실행하면 그 표의 트리거는 건너뛴다 — 그 묶음들 뒤에 audit-logs.sql 을 실행한다.
-- =====================================================================
begin;
set local lock_timeout = '5s';

-- ---- 묶음 AL 본문 시작 ----
-- AL-1 표
create table if not exists public.audit_logs (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),   -- 트리거가 now() 로 적는다
  actor_id    uuid,                                 -- 외래 키 없음(계정을 지워도 남음). 시스템이면 null
  actor_name  text not null,                        -- 그때 관리자 이름(스냅샷)
  actor_role  text not null,                        -- owner · manager · system
  center_id   text,                                 -- 외래 키 없음(null = 통합 · 전체)
  category    text not null,                        -- post · event · inquiry · result · center · account · ai · system
  action      text not null,                        -- 예: post.publish · inquiry.status_change · account.disable
  target_type text not null,                        -- 표 이름(posts · inquiries …)
  target_id   text,                                 -- 대상 번호(글 번호 · uuid 등)
  summary     text not null,                        -- 가린 한 줄 요약(300자)
  meta        jsonb not null default '{}'::jsonb,   -- 비식별 부가 정보(바뀐 칸 이름 · 상태 전이 · 건수)
  constraint audit_logs_role_chk     check (actor_role in ('owner', 'manager', 'system')),
  constraint audit_logs_category_chk check (category in ('post', 'event', 'inquiry', 'result', 'center', 'account', 'ai', 'system')),
  constraint audit_logs_text_len     check (
    char_length(actor_name) between 1 and 60
    and char_length(action) between 1 and 60
    and char_length(target_type) between 1 and 40
    and (target_id is null or char_length(target_id) between 1 and 80)
    and (center_id is null or char_length(center_id) between 1 and 40)
    and char_length(summary) between 1 and 300
  ),
  constraint audit_logs_meta_chk     check (jsonb_typeof(meta) = 'object' and octet_length(meta::text) <= 4096)
);
create index if not exists audit_logs_created_idx          on public.audit_logs (created_at desc, id desc);
create index if not exists audit_logs_category_created_idx on public.audit_logs (category, created_at desc, id desc);
create index if not exists audit_logs_center_created_idx   on public.audit_logs (center_id, created_at desc, id desc);
create index if not exists audit_logs_actor_created_idx    on public.audit_logs (actor_id, created_at desc, id desc) where actor_id is not null;

-- AL-2 요약 글 2차 가림(휴대폰 · 주민등록번호 꼴 · 이메일 앞부분)
create or replace function public.audit_mask(p text) returns text
language sql immutable set search_path = public, pg_temp as $m$
  select regexp_replace(
           regexp_replace(
             regexp_replace(coalesce(p, ''), '\d{6}-?[1-4]\d{6}', '[가림]', 'g'),
             '01[016789][-. ]?\d{3,4}[-. ]?\d{4}', '[연락처]', 'g'),
           '([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@', '\1***@', 'g')
$m$;
revoke all on function public.audit_mask(text) from public, anon, authenticated, service_role;

-- AL-3 고치기 · 지우기 · 비우기 막기(모든 접속), 넣을 때 시각 · 가림 강제
create or replace function public.audit_logs_immutable() returns trigger
language plpgsql set search_path = public, pg_temp as $i$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';
  end if;
  new.created_at := now();
  new.summary := left(public.audit_mask(new.summary), 300);
  return new;
end
$i$;
revoke all on function public.audit_logs_immutable() from public, anon, authenticated, service_role;
drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable before insert or update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();

create or replace function public.audit_logs_no_truncate() returns trigger
language plpgsql set search_path = public, pg_temp as $n$
begin
  raise exception '활동 로그는 수정하거나 삭제할 수 없습니다.' using errcode = '42501';
end
$n$;
revoke all on function public.audit_logs_no_truncate() from public, anon, authenticated, service_role;
drop trigger if exists audit_logs_no_truncate on public.audit_logs;
create trigger audit_logs_no_truncate before truncate on public.audit_logs
  for each statement execute function public.audit_logs_no_truncate();

-- AL-4 RLS · 권한: 활성 총괄 관리자만 읽는다. 쓰기 정책 없음.
alter table public.audit_logs enable row level security;
drop policy if exists "audit_logs_owner_read" on public.audit_logs;
create policy "audit_logs_owner_read" on public.audit_logs for select to authenticated
  using (public.is_owner());
revoke all on public.audit_logs from public, anon, authenticated, service_role;
revoke all on sequence public.audit_logs_id_seq from public, anon, authenticated, service_role;
grant select on public.audit_logs to authenticated, service_role;

-- AL-5 기록 함수(서버 함수 service_role 만 부른다)
create or replace function public.audit_log_write(
  p_actor_id    uuid,
  p_category    text,
  p_action      text,
  p_target_type text,
  p_target_id   text,
  p_center_id   text,
  p_summary     text,
  p_meta        jsonb default '{}'::jsonb,
  p_actor_role  text  default null,
  p_actor_name  text  default null
) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $w$
declare
  v_name  text := nullif(btrim(coalesce(p_actor_name, '')), '');
  v_role  text := p_actor_role;
  v_aname text;
  v_arole text;
  v_meta  jsonb := coalesce(p_meta, '{}'::jsonb);
  v_id    bigint;
begin
  if p_actor_id is not null and (v_name is null or v_role is null) then
    select a.name, a.role into v_aname, v_arole from public.admins a where a.id = p_actor_id;
    -- 관리자 이름이 빈 값 · 공백뿐이면 대체 이름(기록 제약 때문에 그 관리자의 저장이 되돌려지지 않게)
    v_name := coalesce(v_name, nullif(btrim(v_aname), ''));
    v_role := coalesce(v_role, v_arole);
  end if;
  if v_role is null or v_role not in ('owner', 'manager', 'system') then
    v_role := 'system';
  end if;
  v_name := left(coalesce(v_name, case when p_actor_id is null then '시스템' else '알 수 없는 계정' end), 60);
  if jsonb_typeof(v_meta) <> 'object' or octet_length(v_meta::text) > 4096 then
    v_meta := '{}'::jsonb;
  end if;
  insert into public.audit_logs (actor_id, actor_name, actor_role, center_id, category, action, target_type, target_id, summary, meta)
  values (p_actor_id, v_name, v_role, left(nullif(p_center_id, ''), 40), p_category, left(p_action, 60), left(p_target_type, 40),
          left(nullif(p_target_id, ''), 80), left(coalesce(nullif(btrim(p_summary), ''), p_action), 300), v_meta)
  returning id into v_id;
  return v_id;
end
$w$;
revoke all on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb, text, text) to service_role;

-- AL-6 자동 기록: 관리자(JWT 역할 authenticated + admins 에 있는 계정)가 Data API 로 바꾼 줄
create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $a$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_jwt    text;
  v_uid    uuid := auth.uid();
  v_name   text;
  v_role   text;
  v_old    jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new    jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row    jsonb;
  v_fields text[] := '{}';
  v_rest   text[];
  v_cat    text;
  v_act    text;
  v_sum    text;
  v_meta   jsonb := '{}'::jsonb;
  v_kind   text;
  v_title  text;
  v_from   text;
  v_to     text;
  v_center text;
  v_target text;
  v_pfx    text;
begin
  v_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '');
  -- 방문자 예약 접수(anon) · 서버 함수(service_role) · SQL Editor · 예약 파기 작업은 적지 않는다(원장님 결정 2026-12-17)
  if v_jwt <> 'authenticated' or v_uid is null then
    return null;
  end if;
  select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;
  if v_role is null then
    return null;
  end if;

  v_row := coalesce(v_new, v_old);
  v_center := v_row ->> 'center_id';
  v_target := v_row ->> 'id';
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_fields
      from jsonb_object_keys(v_new) as k
     where k not in ('updated_at', 'updated_by', 'published_at', 'requested_at', 'requested_by', 'reviewed_at', 'reviewed_by',
                     'closed_at', 'closed_by', 'masked_name')
       and (v_new -> k) is distinct from (v_old -> k);
    if cardinality(v_fields) = 0 then
      return null;   -- 고친 시각만 바뀜
    end if;
  end if;

  if tg_table_name in ('posts', 'events') then
    v_pfx := case tg_table_name when 'posts' then 'post' else 'event' end;
    v_cat := v_pfx;
    v_title := left(coalesce(v_row ->> 'title', ''), 60);
    v_kind := case
      when tg_table_name = 'events' then '설명회·간담회'
      when v_row ->> 'type' = 'notice' then '공지사항'
      when v_row ->> 'type' = 'story' then '센터 이야기'
      when v_row ->> 'type' = 'admission' then '입시정보'
      else '글' end;
    if tg_table_name = 'posts' then
      v_meta := jsonb_build_object('type', v_row ->> 'type');
    end if;
    if tg_op = 'INSERT' then
      v_act := v_pfx || '.create';
      v_sum := format('%s 새로 만듦: %s', v_kind, v_title);
      v_meta := v_meta || jsonb_build_object('to', v_new ->> 'status');
    elsif tg_op = 'DELETE' then
      v_act := v_pfx || '.delete';
      v_sum := format('%s 삭제: %s', v_kind, v_title);
    else
      v_from := v_old ->> 'status';
      v_to := v_new ->> 'status';
      if v_from is distinct from v_to then
        v_act := v_pfx || case
          when v_to = 'pending' then '.request_review'
          when v_to = 'published' then '.publish'
          when v_from = 'pending' and v_to = 'draft' and nullif(v_new ->> 'return_reason', '') is not null then '.return'
          when v_from = 'pending' and v_to = 'draft' then '.cancel_request'
          when v_from = 'published' then '.unpublish'
          else '.status_change' end;
        v_sum := format('%s %s: %s', v_kind, case split_part(v_act, '.', 2)
          when 'request_review' then '확인 요청'
          when 'publish' then '공개'
          when 'return' then '돌려보냄'
          when 'cancel_request' then '확인 요청 취소'
          when 'unpublish' then '내림'
          else '상태 변경' end, v_title);
        v_meta := v_meta || jsonb_build_object('from', v_from, 'to', v_to);
      elsif tg_table_name = 'events' and (v_new -> 'is_closed') is distinct from (v_old -> 'is_closed') then
        -- 정원이 차서 닫힘(묶음 SX supabase/seats-export.sql 의 closed_reason — 칸이 없는 DB 에서는 걸리지 않는다)
        v_act := case when (v_new ->> 'is_closed')::boolean and v_new ->> 'closed_reason' = 'full' then 'event.autoclose'
                      when (v_new ->> 'is_closed')::boolean then 'event.close' else 'event.reopen' end;
        v_sum := format('%s %s: %s', v_kind, case v_act when 'event.autoclose' then '정원이 차서 자동 마감' when 'event.close' then '신청 마감' else '신청 다시 받기' end, v_title);
      else
        v_act := v_pfx || '.update';
        v_sum := format('%s 고침: %s', v_kind, v_title);
      end if;
      v_meta := v_meta || jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'inquiries' then
    v_kind := case v_row ->> 'kind' when 'test' then '진단 테스트' when 'consult' then '상담' when 'event' then '설명회·간담회 참석' else '예약' end;
    v_meta := jsonb_build_object('kind', v_row ->> 'kind');
    if tg_op = 'INSERT' then
      perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.create', 'inquiries', v_target, v_center,
        format('예약(%s) 관리자 입력', v_kind), v_meta, v_role, v_name);
    elsif tg_op = 'DELETE' then
      perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.delete', 'inquiries', v_target, v_center,
        format('예약(%s) 삭제', v_kind), v_meta, v_role, v_name);
    else
      if 'status' = any(v_fields) then
        v_from := v_old ->> 'status';
        v_to := v_new ->> 'status';
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.status_change', 'inquiries', v_target, v_center,
          format('예약(%s) 상태 변경: %s → %s', v_kind,
            case v_from when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else coalesce(v_from, '없음') end,
            case v_to when 'new' then '새 예약' when 'contacted' then '연락함' when 'booked' then '예약확정' when 'done' then '완료' when 'no_show' then '불참' when 'canceled' then '취소' else coalesce(v_to, '없음') end),
          v_meta || jsonb_build_object('from', v_from, 'to', v_to), v_role, v_name);
      end if;
      if 'admin_memo' = any(v_fields) then
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.memo_update', 'inquiries', v_target, v_center,
          format('예약(%s) 관리자 메모 수정', v_kind), v_meta, v_role, v_name);
      end if;
      -- 숨기기 · 다시 보이기(묶음 HV — supabase/inquiries-hide.sql 의 hidden_at · hidden_by 칸. 칸이 없는 DB 에서는 걸리지 않는다)
      if 'hidden_at' = any(v_fields) then
        perform public.audit_log_write(v_uid, 'inquiry',
          case when v_new ->> 'hidden_at' is null then 'inquiry.unhide' else 'inquiry.hide' end, 'inquiries', v_target, v_center,
          format('예약(%s) %s', v_kind, case when v_new ->> 'hidden_at' is null then '다시 보이기' else '숨김' end), v_meta, v_role, v_name);
      end if;
      v_rest := array(select f from unnest(v_fields) as f where f not in ('status', 'admin_memo', 'hidden_at', 'hidden_by'));
      if cardinality(v_rest) > 0 then
        perform public.audit_log_write(v_uid, 'inquiry', 'inquiry.update', 'inquiries', v_target, v_center,
          format('예약(%s) 내용 수정', v_kind), v_meta || jsonb_build_object('fields', to_jsonb(v_rest)), v_role, v_name);
      end if;
    end if;
    return null;

  elsif tg_table_name = 'results' then
    v_cat := 'result';
    v_title := left(concat_ws(' ', v_row ->> 'year', v_row ->> 'category', nullif(v_row ->> 'school', ''), (v_row ->> 'count') || '명'), 120);
    if tg_op = 'INSERT' then
      v_act := 'result.create';
      v_sum := format('합격 실적 추가: %s', v_title);
    elsif tg_op = 'DELETE' then
      v_act := 'result.delete';
      v_sum := format('합격 실적 삭제: %s', v_title);
    elsif 'is_visible' = any(v_fields) then
      v_act := case when (v_new ->> 'is_visible')::boolean then 'result.publish' else 'result.hide' end;
      v_sum := format('합격 실적 %s: %s', case when (v_new ->> 'is_visible')::boolean then '공개' else '숨김' end, v_title);
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    else
      v_act := 'result.update';
      v_sum := format('합격 실적 고침: %s', v_title);
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'result_settings' then
    v_cat := 'result';
    v_act := 'result_settings.update';
    v_target := v_row ->> 'scope';
    v_center := (select c.id from public.centers c where c.id = v_row ->> 'scope');
    v_sum := format('합격 실적 보기 설정 변경(%s)', coalesce((select c.name from public.centers c where c.id = v_row ->> 'scope'), v_row ->> 'scope'));
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'centers' then
    v_cat := 'center';
    v_center := v_row ->> 'id';
    v_act := case tg_op when 'INSERT' then 'center.create' when 'DELETE' then 'center.delete' else 'center.update' end;
    v_sum := format('센터 정보 %s: %s', case tg_op when 'INSERT' then '추가' when 'DELETE' then '삭제' else '수정' end, left(coalesce(v_row ->> 'name', v_center), 60));
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  elsif tg_table_name = 'ai_limits' then
    v_cat := 'ai';
    v_act := 'ai_limits.update';
    v_center := null;
    if tg_op = 'UPDATE' and 'enabled' = any(v_fields) then
      v_sum := case when (v_new ->> 'enabled')::boolean then 'AI 사용 켬(상한 설정)' else 'AI 사용 끔(상한 설정)' end;
    else
      v_sum := 'AI 사용 상한 변경';
    end if;
    if tg_op = 'UPDATE' then
      v_meta := jsonb_build_object('fields', to_jsonb(v_fields));
    end if;

  else
    return null;
  end if;

  perform public.audit_log_write(v_uid, v_cat, v_act, tg_table_name, v_target, v_center, v_sum, v_meta, v_role, v_name);
  return null;
end
$a$;
revoke all on function public.audit_row_change() from public, anon, authenticated, service_role;

-- 합격 실적 학생별 줄(result_entries): 문장마다 한 번 — 한 줄이면 그 줄(가린 이름), 여러 줄이면 건수 한 줄(일괄 붙여넣기 · 일괄 공개)
create or replace function public.audit_result_entries() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $r$
declare
  v_claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_jwt    text;
  v_uid    uuid := auth.uid();
  v_name   text;
  v_role   text;
  v_n      int;
  v_one    jsonb;
  v_prev   jsonb;
  v_center text;
  v_batch  text;
  v_label  text;
  v_on     int;
  v_off    int;
  v_fields text[];
  v_skip   constant text[] := array['updated_at', 'reviewed_at', 'reviewed_by', 'masked_name'];
begin
  v_jwt := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), v_claims ->> 'role', '');
  if v_jwt <> 'authenticated' or v_uid is null then
    return null;
  end if;
  select a.name, a.role into v_name, v_role from public.admins a where a.id = v_uid;
  if v_role is null then
    return null;
  end if;

  if tg_op = 'INSERT' then
    select count(*)::int, (array_agg(to_jsonb(n)))[1],
           case when count(distinct n.center_id) = 1 then min(n.center_id) end,
           case when count(distinct n.import_batch) = 1 then min(n.import_batch) end
      into v_n, v_one, v_center, v_batch
      from new_rows n;
  elsif tg_op = 'DELETE' then
    select count(*)::int, (array_agg(to_jsonb(o)))[1],
           case when count(distinct o.center_id) = 1 then min(o.center_id) end,
           case when count(distinct o.import_batch) = 1 then min(o.import_batch) end
      into v_n, v_one, v_center, v_batch
      from old_rows o;
  else
    select count(*)::int, (array_agg(to_jsonb(n)))[1], (array_agg(to_jsonb(o)))[1],
           case when count(distinct n.center_id) = 1 then min(n.center_id) end,
           count(*) filter (where n.is_visible and not o.is_visible)::int,
           count(*) filter (where o.is_visible and not n.is_visible)::int
      into v_n, v_one, v_prev, v_center, v_on, v_off
      from new_rows n join old_rows o on o.id = n.id
     where (to_jsonb(n) - v_skip) is distinct from (to_jsonb(o) - v_skip);
  end if;
  if coalesce(v_n, 0) = 0 then
    return null;
  end if;

  if v_n = 1 then
    v_label := left(concat_ws(' ', v_one ->> 'school_year',
      case v_one ->> 'category' when 'gifted_school' then '영재학교' when 'science_hs' then '과학고' when 'elite_hs' then '자사고·외고·국제고'
        when 'gifted_center' then '영재교육원' when 'contest' then '경시대회' else v_one ->> 'category' end,
      v_one ->> 'institution', '(' || (v_one ->> 'masked_name') || ')'), 200);
    if tg_op = 'INSERT' then
      perform public.audit_log_write(v_uid, 'result', 'result.create', 'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 추가: %s', v_label), jsonb_build_object('count', 1), v_role, v_name);
    elsif tg_op = 'DELETE' then
      perform public.audit_log_write(v_uid, 'result', 'result.delete', 'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 삭제: %s', v_label), jsonb_build_object('count', 1), v_role, v_name);
    else
      select coalesce(array_agg(k order by k), '{}') into v_fields
        from jsonb_object_keys(v_one) as k
       where not (k = any(v_skip)) and (v_one -> k) is distinct from (v_prev -> k);
      perform public.audit_log_write(v_uid, 'result',
        case when v_on = 1 then 'result.publish' when v_off = 1 then 'result.hide' else 'result.update' end,
        'result_entries', v_one ->> 'id', v_center,
        format('합격 실적 %s: %s', case when v_on = 1 then '공개' when v_off = 1 then '숨김' else '고침' end, v_label),
        jsonb_build_object('count', 1, 'fields', to_jsonb(v_fields)), v_role, v_name);
    end if;
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform public.audit_log_write(v_uid, 'result', 'result.bulk_import', 'result_entries', v_batch, v_center,
      format('합격 실적 %s줄 붙여넣기%s', v_n, coalesce('(묶음 ' || v_batch || ')', '')),
      jsonb_build_object('count', v_n, 'import_batch', v_batch), v_role, v_name);
  elsif tg_op = 'DELETE' then
    perform public.audit_log_write(v_uid, 'result', 'result.bulk_delete', 'result_entries', v_batch, v_center,
      format('합격 실적 %s줄 삭제%s', v_n, coalesce('(묶음 ' || v_batch || ')', '')),
      jsonb_build_object('count', v_n, 'import_batch', v_batch), v_role, v_name);
  else
    perform public.audit_log_write(v_uid, 'result',
      case when v_on = v_n then 'result.bulk_publish' when v_off = v_n then 'result.bulk_hide' else 'result.bulk_update' end,
      'result_entries', null, v_center,
      format('합격 실적 %s줄 %s', v_n, case when v_on = v_n then '공개' when v_off = v_n then '숨김' else '고침' end),
      jsonb_build_object('count', v_n, 'published', v_on, 'hidden', v_off), v_role, v_name);
  end if;
  return null;
end
$r$;
revoke all on function public.audit_result_entries() from public, anon, authenticated, service_role;

-- AI 실행(ai_runs): 결과가 정해질 때 한 줄(서버 함수 ai_run_finish 가 started → passed · rejected · failed 로 바꿈)
create or replace function public.audit_ai_run() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $ai$
declare
  v_row     jsonb := to_jsonb(new);
  v_purpose text := coalesce(to_jsonb(new) ->> 'purpose', 'write');
begin
  perform public.audit_log_write(new.user_id, 'ai', 'ai.' || v_purpose, 'ai_runs', new.id::text, new.center_id,
    format('AI %s: %s',
      case v_purpose when 'write' then '문장 만들기' when 'extract' then '자료 읽기' when 'image' then '이미지 만들기' else v_purpose end,
      case new.outcome when 'passed' then '통과' when 'rejected' then '검사에 걸림' when 'failed' then '실패' else new.outcome end),
    jsonb_build_object('purpose', v_purpose, 'outcome', new.outcome, 'template', v_row ->> 'template', 'post_id', v_row -> 'post_id'),
    new.user_role, null);
  return null;
end
$ai$;
revoke all on function public.audit_ai_run() from public, anon, authenticated, service_role;

-- 트리거 붙이기(표가 없는 DB 는 그 표만 건너뜀 — 다른 묶음을 나중에 적용했으면 이 파일을 다시 실행)
do $al$
declare
  t text;
begin
  foreach t in array array['posts', 'events', 'inquiries', 'results', 'result_settings', 'centers', 'ai_limits'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_row_change on public.%I', t);
      execute format('create trigger audit_row_change after insert or update or delete on public.%I '
                     'for each row execute function public.audit_row_change()', t);
    end if;
  end loop;
  if to_regclass('public.result_entries') is not null then
    drop trigger if exists audit_result_entries_ins on public.result_entries;
    drop trigger if exists audit_result_entries_upd on public.result_entries;
    drop trigger if exists audit_result_entries_del on public.result_entries;
    create trigger audit_result_entries_ins after insert on public.result_entries
      referencing new table as new_rows for each statement execute function public.audit_result_entries();
    create trigger audit_result_entries_upd after update on public.result_entries
      referencing old table as old_rows new table as new_rows for each statement execute function public.audit_result_entries();
    create trigger audit_result_entries_del after delete on public.result_entries
      referencing old table as old_rows for each statement execute function public.audit_result_entries();
  end if;
  if to_regclass('public.ai_runs') is not null then
    drop trigger if exists audit_ai_run on public.ai_runs;
    create trigger audit_ai_run after update on public.ai_runs
      for each row when (old.outcome = 'started' and new.outcome is distinct from 'started')
      execute function public.audit_ai_run();
  end if;
end
$al$;
-- ---- 묶음 AL 본문 끝 ----

commit;
notify pgrst, 'reload schema';

-- 되돌림(AL): supabase/audit-logs.sql 끝의 "되돌림 AL 본문"을 그대로 실행한다(쌓인 활동 로그가 모두 지워진다 — 먼저 센다).

-- =====================================================================
-- 적용 뒤 확인(읽기 전용)
-- =====================================================================
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.posts'::regclass order by 1;
--   select tgrelid::regclass, tgname from pg_trigger where not tgisinternal and tgrelid::regclass::text in ('posts','events','results') order by 1, 2;
--   select relname, relacl from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','v') order by 1;
--   select attname, attacl from pg_attribute where attrelid = 'public.posts'::regclass and attacl is not null;
--   select policyname, cmd, roles from pg_policies where tablename = 'post_sources';

-- =====================================================================
-- 14. 설명회·간담회: 일정 보강 + 안내 글 연결 (글 자동화 5단계, 원장님 결정 2026-12-07, docs/07 "설명회·간담회 일정(events)")
-- supabase/event-notice.sql 과 같은 내용이다. 이미 운영 중인 DB 에는 event-notice.sql 만 따로 실행한다
-- (운영 DB 적용됨 2026-12-07: 5A~5F-1, 그리고 5F-2(방문자 정원 칸 회수)도 적용됨 2026-12-07 — 방문자 화면 코드 변경 PR #64 병합 뒤).
-- 묶음 5G(짝 고치기 함수 event_notice_update)는 supabase/event-notice-update.sql 과 같은 본문을 이 절 끝에 둔다(운영 DB 적용됨 2026-12-07).
-- 13절(확인 흐름) 다음에 둔다. 묶음 5B 가 13절의 events_guard 를 바꾸고, 묶음 5F-1 이 방문자 events 조회 권한을 칸 단위로 바꾼다.
-- 규칙 요약·되돌림·시험은 event-notice.sql 머리말과 supabase/tests/event-notice-test.sql 참고.
-- =====================================================================

-- =====================================================================
-- 묶음 5A. events 칸 · 제약 · 고친 시각 트리거, 공통 비교 함수에 마감 칸 제외 추가
--   기존 줄 0(2026-12-07 조회) → 옮길 자료 없음.
-- =====================================================================
begin;

alter table public.events
  add column if not exists kind        text not null default 'briefing',   -- briefing 설명회 / meeting 간담회 / other 그 밖의 행사
  add column if not exists ends_at     timestamptz,                         -- 끝나는 시각(없으면 시작 시각을 끝으로 본다)
  add column if not exists apply_until timestamptz,                         -- 신청 마감(없으면 시작 시각까지)
  add column if not exists target      text,                                -- 대상(예: 중1~중2 학부모)
  add column if not exists is_closed   boolean not null default false,      -- 마감(운영실 · 원장님이 누름). 자동 마감 없음
  add column if not exists closed_at   timestamptz,                         -- 마감 누른 시각(트리거만 적음)
  add column if not exists closed_by   uuid references auth.users(id) on delete set null,
  add column if not exists updated_at  timestamptz not null default now();  -- 고친 시각(트리거). 동시에 고치기 조건

alter table public.events add constraint events_kind_check   check (kind in ('briefing', 'meeting', 'other'));
alter table public.events add constraint events_title_len    check (char_length(title) between 1 and 200);
alter table public.events add constraint events_location_len check (location is null or char_length(location) <= 100);
alter table public.events add constraint events_target_len   check (target is null or char_length(target) <= 60);
alter table public.events add constraint events_capacity_chk check (capacity is null or capacity between 1 and 10000);
alter table public.events add constraint events_ends_chk     check (ends_at is null or ends_at > event_at);
alter table public.events add constraint events_apply_chk    check (apply_until is null or apply_until <= event_at);

create index if not exists events_list_idx on public.events (status, event_at);

create or replace function public.events_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end
$$;
-- 이름 순서: events_guard(g) 가 events_touch(t) 보다 먼저 돈다(같은 BEFORE 시점은 이름순)
drop trigger if exists events_touch on public.events;
create trigger events_touch before update on public.events
  for each row execute function public.events_touch();

-- 공통 비교: 마감 칸(is_closed · closed_at · closed_by)도 "내용"에서 뺀다. posts · results 에는 없는 칸이라 두 표 판정은 그대로.
create or replace function public.same_content(a jsonb, b jsonb) returns boolean
language sql immutable set search_path = public as $$
  select (a - array['status','is_visible','updated_at','published_at',
                    'requested_at','requested_by','reviewed_at','reviewed_by','return_reason',
                    'is_closed','closed_at','closed_by'])
       = (b - array['status','is_visible','updated_at','published_at',
                    'requested_at','requested_by','reviewed_at','reviewed_by','return_reason',
                    'is_closed','closed_at','closed_by'])
$$;

commit;

-- 되돌림(5A):
--   begin;
--   create or replace function public.same_content(a jsonb, b jsonb) returns boolean
--   language sql immutable set search_path = public as $f$
--     select (a - array['status','is_visible','updated_at','published_at',
--                       'requested_at','requested_by','reviewed_at','reviewed_by','return_reason'])
--          = (b - array['status','is_visible','updated_at','published_at',
--                       'requested_at','requested_by','reviewed_at','reviewed_by','return_reason'])
--   $f$;
--   drop trigger if exists events_touch on public.events;
--   drop function if exists public.events_touch();
--   drop index if exists public.events_list_idx;
--   alter table public.events drop constraint if exists events_apply_chk, drop constraint if exists events_ends_chk,
--     drop constraint if exists events_capacity_chk, drop constraint if exists events_target_len,
--     drop constraint if exists events_location_len, drop constraint if exists events_title_len,
--     drop constraint if exists events_kind_check;
--   alter table public.events drop column if exists updated_at, drop column if exists closed_by, drop column if exists closed_at,
--     drop column if exists is_closed, drop column if exists target, drop column if exists apply_until,
--     drop column if exists ends_at, drop column if exists kind;
--   commit;
--   (칸을 지우면 그 칸 값도 사라진다 — 되돌리기 전에 줄 수를 센다: select count(*) from events;)
--   (same_content 를 되돌리기 전에 5B 를 먼저 되돌린다)


-- =====================================================================
-- 묶음 5B. events_guard 바꾸기 — 마감(is_closed)은 공개 · 확인 대기 일정에서도 운영실이 바꿀 수 있다
--   review-flow.sql 묶음 E 의 함수와 다른 곳(나머지는 같음):
--     ① 마감 칸: 화면이 보낸 closed_at · closed_by 는 버리고, is_closed 가 바뀔 때만 트리거가 적는다.
--     ② 운영실 · 공개/확인 대기 일정: "상태 그대로 + 내용 그대로(마감 칸만 다름)"을 허용한다(= [마감] / [마감 풀기]).
-- =====================================================================
begin;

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
-- 트리거 events_guard 는 그대로(함수만 바뀜)

commit;

-- 되돌림(5B): review-flow.sql 묶음 E 의 "create or replace function public.events_guard() … $$;" 를 그대로 다시 실행한다.
--   (begin; <묶음 E 함수 본문>; commit;) — 운영실 문구 "운영실은 내리기만 할 수 있습니다" 로 돌아가고 [마감]은 원장님만 된다.


-- =====================================================================
-- 묶음 5C. 안내 글 ↔ 일정 연결 규칙(DB 가 강제)
--   ① 설명회·간담회 틀 글은 일정 연결이 필수, 연결은 만든 뒤 바꿀 수 없다.
--   ② 연결된 글과 일정은 상태(임시저장 · 확인 대기 · 공개)와 센터가 늘 같다 — 거래가 끝날 때(지연 검사) 본다.
--      그래서 한쪽만 바꾸는 요청(Data API 한 번 = 거래 한 번)은 거절되고, 둘을 함께 바꾸는 5D 함수만 통과한다.
--   ③ 연결된 글만 지우기 거절(일정과 함께 지움 — 5D). 일정만 지우기는 posts.event_id 외래키가 이미 막는다.
-- =====================================================================
begin;

alter table public.posts add constraint posts_event_required check (
  template is distinct from 'event_notice' or event_id is not null
);

create or replace function public.posts_event_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.event_id is distinct from old.event_id then
    raise exception '안내 글의 일정 연결은 바꿀 수 없습니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists posts_event_lock on public.posts;
create trigger posts_event_lock before update of event_id on public.posts
  for each row execute function public.posts_event_lock();

-- 지연 검사: 행의 "지금" 값을 다시 읽어 본다(같은 거래 안에서 여러 번 바뀐 경우 대비). RLS 와 무관하게 읽도록 security definer.
create or replace function public.event_pair_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p record;
  e record;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'DELETE' then
      if old.event_id is not null and exists (select 1 from public.events where id = old.event_id) then
        raise exception '설명회·간담회 안내 글만 따로 지울 수 없습니다. 일정과 함께 지우세요.' using errcode = '23503';
      end if;
      return null;
    end if;
    select id, center_id, status, event_id into p from public.posts where id = new.id;
  else
    select id, center_id, status, event_id into p from public.posts where event_id = new.id;
  end if;
  if not found or p.event_id is null then return null; end if;
  select id, center_id, status into e from public.events where id = p.event_id;
  if not found then return null; end if;
  if e.center_id is distinct from p.center_id then
    raise exception '안내 글과 일정의 센터가 다릅니다.' using errcode = '23514';
  end if;
  if e.status <> p.status then
    raise exception '안내 글과 일정은 함께 확인 요청 · 공개 · 내리기 합니다.' using errcode = '23514';
  end if;
  return null;
end
$$;

drop trigger if exists event_pair_check on public.posts;
create constraint trigger event_pair_check after insert or update or delete on public.posts
  deferrable initially deferred for each row execute function public.event_pair_check();
drop trigger if exists event_pair_check on public.events;
create constraint trigger event_pair_check after insert or update on public.events
  deferrable initially deferred for each row execute function public.event_pair_check();

commit;

-- 되돌림(5C):
--   begin;
--   drop trigger if exists event_pair_check on public.events;
--   drop trigger if exists event_pair_check on public.posts;
--   drop function if exists public.event_pair_check();
--   drop trigger if exists posts_event_lock on public.posts;
--   drop function if exists public.posts_event_lock();
--   alter table public.posts drop constraint if exists posts_event_required;
--   commit;
--   (5D 를 먼저 되돌린다)


-- =====================================================================
-- 묶음 5D. 일정 + 안내 글을 한 번에 다루는 함수(부른 사람 권한 = security invoker)
--   RLS · posts_guard · events_guard 가 부른 사람 기준으로 그대로 판정한다(운영실 공개는 트리거가 거절).
--   방문자(anon)는 부를 수 없다.
-- =====================================================================
begin;

-- 만들기: 일정 1건 + 안내 글 1건. 센터는 일정 값 하나를 두 줄에 함께 쓴다. 돌려주는 값 = 글 번호.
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

-- 상태 바꾸기: request(확인 요청) · cancel(요청 취소) · unpublish(내리기) · publish(공개) · return(돌려보내기, 사유)
--   두 줄의 updated_at 을 읽은 값과 비교해(주면) 그 사이 바뀌었으면 아무것도 바꾸지 않는다.
create or replace function public.event_notice_set_status(
  p_post bigint, p_action text, p_reason text default null,
  p_post_updated_at timestamptz default null, p_event_updated_at timestamptz default null)
returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_status text;
  v_event  uuid;
  n        int;
begin
  v_status := case p_action
    when 'request' then 'pending' when 'publish' then 'published'
    when 'cancel' then 'draft' when 'unpublish' then 'draft' when 'return' then 'draft' end;
  if v_status is null then
    raise exception '알 수 없는 동작입니다.' using errcode = '22023';
  end if;
  select event_id into v_event from public.posts where id = p_post and template = 'event_notice';
  if v_event is null then
    raise exception '안내 글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;

  update public.events
     set status = v_status,
         return_reason = case when p_action = 'return' then p_reason else return_reason end
   where id = v_event and (p_event_updated_at is null or updated_at = p_event_updated_at);
  get diagnostics n = row_count;
  if n = 0 then
    raise exception '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;

  update public.posts
     set status = v_status,
         return_reason = case when p_action = 'return' then p_reason else return_reason end
   where id = p_post and (p_post_updated_at is null or updated_at = p_post_updated_at);
  get diagnostics n = row_count;
  if n = 0 then
    raise exception '다른 곳에서 먼저 바뀌었습니다. 덮어쓰지 않았습니다. 다시 열어 확인하세요.' using errcode = 'P0001';
  end if;
end
$$;

-- 지우기: 글 → 일정 순서. 신청이 붙은 일정은 inquiries.event_id 외래키가 막아 둘 다 남는다(내리기를 쓴다).
create or replace function public.event_notice_delete(p_post bigint) returns void
language plpgsql security invoker set search_path = public as $$
declare
  v_event uuid;
  n       int;
begin
  select event_id into v_event from public.posts where id = p_post and template = 'event_notice';
  if v_event is null then
    raise exception '안내 글을 찾을 수 없습니다.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.inquiries where event_id = v_event) then   -- 부른 사람이 볼 수 있는 신청만 센다(RLS)
    raise exception '신청이 있는 설명회·간담회는 지울 수 없습니다. 내리기를 쓰세요.' using errcode = '23503';
  end if;
  delete from public.posts where id = p_post;
  get diagnostics n = row_count;
  if n = 0 then raise exception '안내 글을 지우지 못했습니다.' using errcode = 'P0001'; end if;
  delete from public.events where id = v_event;   -- 다른 센터 신청이 남아 있으면 외래키 오류로 전체 취소
end
$$;

revoke execute on function public.event_notice_create(jsonb, jsonb, text) from public, anon;
revoke execute on function public.event_notice_set_status(bigint, text, text, timestamptz, timestamptz) from public, anon;
revoke execute on function public.event_notice_delete(bigint) from public, anon;
grant  execute on function public.event_notice_create(jsonb, jsonb, text) to authenticated;
grant  execute on function public.event_notice_set_status(bigint, text, text, timestamptz, timestamptz) to authenticated;
grant  execute on function public.event_notice_delete(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';   -- Data API 가 새 함수를 바로 알게

-- 되돌림(5D):
--   begin;
--   drop function if exists public.event_notice_delete(bigint);
--   drop function if exists public.event_notice_set_status(bigint, text, text, timestamptz, timestamptz);
--   drop function if exists public.event_notice_create(jsonb, jsonb, text);
--   commit;
--   notify pgrst, 'reload schema';


-- =====================================================================
-- 묶음 5E. 신청(inquiries) 접수 막기 — 공개 전 · 마감 · 신청 마감 지남 · 남의 센터 일정이면 DB 가 거절
--   지금(사실): inq_insert 정책은 센터 공개 여부만 보고 event_id 는 보지 않는다 → 숨긴 · 지난 일정 번호로도 신청이 들어간다.
--   트리거 함수는 security definer(방문자는 숨긴 일정을 읽을 수 없으므로). 역할을 가리지 않고 모든 넣기에 건다.
-- =====================================================================
begin;

alter table public.inquiries add constraint inquiries_event_kind_check check (
  (kind = 'event') = (event_id is not null)          -- 설명회 신청이면 일정 필수, 다른 종류면 일정 없음
);

create index if not exists inquiries_event_idx on public.inquiries (event_id) where event_id is not null;

create or replace function public.inquiries_event_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  e record;
begin
  if new.event_id is null then return new; end if;
  select center_id, status, is_closed, event_at, apply_until into e from public.events where id = new.event_id;
  if not found or e.status <> 'published' then
    raise exception '신청할 수 없는 설명회입니다.' using errcode = '42501';
  end if;
  if e.center_id is not null and e.center_id is distinct from new.center_id then
    raise exception '고른 센터의 설명회가 아닙니다.' using errcode = '42501';
  end if;
  if e.is_closed then
    raise exception '신청이 마감된 설명회입니다.' using errcode = '42501';
  end if;
  if now() >= coalesce(e.apply_until, e.event_at) then
    raise exception '신청 기간이 끝난 설명회입니다.' using errcode = '42501';
  end if;
  return new;
end
$$;
drop trigger if exists inquiries_event_guard on public.inquiries;
create trigger inquiries_event_guard before insert on public.inquiries
  for each row execute function public.inquiries_event_guard();

commit;

-- 되돌림(5E):
--   begin;
--   drop trigger if exists inquiries_event_guard on public.inquiries;
--   drop function if exists public.inquiries_event_guard();
--   drop index if exists public.inquiries_event_idx;
--   alter table public.inquiries drop constraint if exists inquiries_event_kind_check;
--   commit;


-- =====================================================================
-- 묶음 5F-1. 방문자(anon)는 events 의 공개용 칸만 읽는다(칸 단위 권한 — posts 묶음 C 와 같은 방식)
--   지금(사실, relacl): anon 이 events 표 전체 select(r). 공개 일정의 requested_by · reviewed_by(관리자 계정 id)를 방문자가 읽을 수 있다.
--   방문자 코드가 고르는 칸: hub-data.ts EVENT_COLUMNS(id, center_id, title, event_at, location, body, capacity) · 조건 is_visible,
--   booking.ts(id, title, event_at, center_id) — 모두 아래 목록 안. 3묶음 화면이 쓸 새 칸(kind, ends_at, apply_until, target, is_closed)도 넣는다.
--   capacity 는 지금 방문자 코드가 읽으므로 5F-1 에서는 남기고, 5F-2 에서 회수한다(원장님 결정: 정원 비공개).
-- =====================================================================
begin;

revoke select on public.events from anon;
grant select (id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body, capacity,
              is_visible, is_closed, status, published_at, updated_at)
  on public.events to anon;

commit;

-- 되돌림(5F-1):
--   begin;
--   revoke select (id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body, capacity,
--                  is_visible, is_closed, status, published_at, updated_at) on public.events from anon;
--   grant select on public.events to anon;
--   commit;


-- =====================================================================
-- 묶음 5F-2. 방문자에게 정원(capacity) 숨기기 — 원장님 결정(2026-12-07): 정원은 운영실만 본다.
--   운영 DB 적용됨(2026-12-07, 소유자 승인). 선행 조건이던 방문자 코드 변경(정원 읽기 · 표시 없앰)은 PR #64 로 병합된 뒤 적용했다
--     (방문자 조회 칸: src/lib/post-event.ts EVENT_PUBLIC_COLUMNS, src/components/hub/hub-data.ts EVENT_COLUMNS, src/lib/booking.ts —
--     모두 capacity 없음. 다시 들어오지 않게 npm run check 규칙 events-capacity-visitor 가 검사한다).
--   적용 뒤 방문자 공개 칸 15개: id, center_id, kind, title, event_at, ends_at, apply_until, location, target, body,
--     is_visible, is_closed, status, published_at, updated_at.
--   적용 뒤 확인(2026-12-07, Data API): anon 의 capacity 조회 401(권한 없음), 나머지 15칸 조회 200,
--     authenticated(관리자)의 capacity 읽기는 그대로(운영실 화면 "신청 n / 정원 m").
-- =====================================================================
begin;

revoke select (capacity) on public.events from anon;

commit;

-- 되돌림(5F-2):  begin; grant select (capacity) on public.events to anon; commit;

-- =====================================================================
-- 묶음 5G. 설명회·간담회 짝(일정 + 안내 글) 고치기를 한 거래로: event_notice_update
--   supabase/event-notice-update.sql 과 같은 본문이다(그 파일 머리말에 함수 규칙 · 오류 코드 · 시험 기록).
--   운영 DB 적용됨(2026-12-07, 소유자 승인). 적용 뒤 읽기 전용 조회: 함수 1개, security invoker, 실행 권한 authenticated(anon · PUBLIC 없음),
--   posts · events · inquiries 줄 수 그대로.
--   부른 사람 권한(RLS · posts_guard · events_guard · 제약 · event_pair_check 가 그대로 판정). 일정 줄 → 글 줄 UPDATE, 어느 쪽이든 실패면
--   거래 전체 취소(두 줄 모두 그대로). 보낸 키만 바꾸고 센터 · 틀 · 연결은 바꾸지 않는다. 상태(p_status, null = 그대로)는 두 줄에 함께.
--   관리자 화면(src/lib/admin/screens/write.ts saveEvent)의 저장된 짝 고치기 · 고쳐서 확인 요청 · 고쳐서 공개가 이 함수 한 번을 부른다.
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

-- 되돌림(5G): 함수 하나만 지운다(표 · 자료 변경 없음). 화면이 이 함수를 부르므로 화면을 먼저 되돌린다.
--   begin;
--   drop function if exists public.event_notice_update(bigint, jsonb, jsonb, text, timestamptz, timestamptz);
--   commit;
--   notify pgrst, 'reload schema';


-- =====================================================================
-- 적용 뒤 확인(읽기 전용)
-- =====================================================================
--   select column_name, data_type, is_nullable, column_default from information_schema.columns where table_name = 'events' order by ordinal_position;
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid in ('public.events'::regclass, 'public.inquiries'::regclass, 'public.posts'::regclass) order by 1;
--   select tgrelid::regclass, tgname, tgdeferrable, tginitdeferred from pg_trigger where not tgisinternal and tgrelid::regclass::text in ('posts','events','inquiries') order by 1, 2;
--   select proname, prosecdef, proacl from pg_proc where proname like 'event%' or proname = 'inquiries_event_guard';
--   select attname, attacl from pg_attribute where attrelid = 'public.events'::regclass and attacl is not null;
--   select relname, relacl from pg_class where relname in ('events','inquiries');
