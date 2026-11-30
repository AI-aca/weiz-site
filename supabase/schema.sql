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
--   * 관리자 계정은 통합 관리자가 발급 (Auth 설정에서 "Allow new users to sign up" 끄기)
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
--   * 외부 도구도 행 하나를 insert 하면 글이 된다(센터 관리자 계정의 access token, anon key 사용).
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
