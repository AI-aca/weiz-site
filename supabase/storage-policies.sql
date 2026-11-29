-- =====================================================================
-- Storage: 공개 버킷 'media' + 업로드 권한 정책 (T4, docs/07 "Storage")
-- 사용법: schema.sql 을 먼저 실행한 뒤 Supabase 대시보드 > SQL Editor 에 붙여넣고 Run
--         (여러 번 실행해도 같은 결과가 되도록 작성했다)
--
-- 경로 규칙: media/{center_id}/timetables/…, media/{center_id}/exams/…, media/{center_id}/photos/…,
--            media/common/…  (통합 콘텐츠)
-- 권한
--   * 읽기: 공개 버킷이라 공개 주소(/storage/v1/object/public/media/…)로 누구나 볼 수 있다.
--   * 올리기·바꾸기·지우기: 경로 첫 폴더를 center_id 로 보고 can_manage(첫 폴더) 일 때만.
--       - 센터 관리자: 자기 센터 폴더만
--       - 통합 관리자: 모든 폴더 + common
--       - common 폴더는 어떤 센터 id 와도 같지 않으므로 통합 관리자만 쓸 수 있다.
--   * 목록 조회(select): 관리자만, 자기 권한 폴더만 (방문자는 공개 주소로만 접근)
-- =====================================================================

-- 1. 버킷 ---------------------------------------------------------------
-- 크기 10MB, 형식은 관리자 화면이 올리는 것만(이미지는 브라우저에서 WebP 로 바꿔 올리고, 변환 못 하는 브라우저는 JPEG)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 10485760,
        array['image/webp', 'image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- 2. 정책 ---------------------------------------------------------------
-- can_manage(text) 는 schema.sql 의 권한 함수(security definer). 첫 폴더 = (storage.foldername(name))[1]
drop policy if exists "media_admin_select" on storage.objects;
drop policy if exists "media_admin_insert" on storage.objects;
drop policy if exists "media_admin_update" on storage.objects;
drop policy if exists "media_admin_delete" on storage.objects;

create policy "media_admin_select" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.can_manage((storage.foldername(name))[1]));

create policy "media_admin_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.can_manage((storage.foldername(name))[1]));

create policy "media_admin_update" on storage.objects for update to authenticated
  using      (bucket_id = 'media' and public.can_manage((storage.foldername(name))[1]))
  with check (bucket_id = 'media' and public.can_manage((storage.foldername(name))[1]));

create policy "media_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.can_manage((storage.foldername(name))[1]));

-- =====================================================================
-- 확인용 (SQL Editor 에서 실행, 결과만 보고 아무것도 바꾸지 않는다)
--   select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'media';
--   select policyname, cmd from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname like 'media_%';
-- =====================================================================
