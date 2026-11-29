-- =====================================================================
-- 개발용 샘플 데이터 — 운영 DB에 넣지 말 것
-- 모든 값은 가짜이며 '[샘플]' 표시가 붙어 있다. 화면 개발·QA 용도.
-- schema.sql 실행 후 개발용 Supabase 프로젝트에서만 실행.
-- =====================================================================

update public.centers set
  address = '[샘플] 주소', phone = '000-0000-0000', hours = '[샘플] 평일 14:00–22:00 · 토 10:00–18:00',
  corp_name = '[샘플] 법인명', ceo_name = '[샘플]', biz_no = '000-00-00000', academy_reg_no = '[샘플] 제0000호',
  privacy_officer = '[샘플]', privacy_contact = '000-0000-0000';

-- 좌표는 거리 계산 테스트용 대략값(정확한 위치 아님)
update public.centers set lat = 37.39, lng = 126.64 where id = 'songdo';
update public.centers set lat = 37.53, lng = 126.64 where id = 'cheongna';
update public.centers set lat = 37.37, lng = 126.73 where id = 'baegot';
update public.centers set lat = 37.64, lng = 126.67 where id = 'gimpo';
update public.centers set lat = 37.36, lng = 126.93 where id = 'sanbon';

insert into public.results (center_id, year, category, count) values
  ('songdo',   2026, '[샘플] 영재학교', 1), ('cheongna', 2026, '[샘플] 영재학교', 1),
  ('baegot',   2026, '[샘플] 과학고',   1), ('gimpo',    2026, '[샘플] 영재교육원', 1),
  ('sanbon',   2026, '[샘플] 올림피아드', 1), ('songdo',  2025, '[샘플] 과학고', 1);

insert into public.courses (center_id, subject, title, target, period, schedule, status, sort_order) values
  ('songdo', 'math',    '[샘플] 고등수학(상) 완성반', '예비고1', '[샘플] 기간', '[샘플] 요일 시간', 'open', 1),
  ('songdo', 'math',    '[샘플] 심화 · 경시 대비반', '중2',     '[샘플] 기간', '[샘플] 요일 시간', 'closing', 2),
  ('songdo', 'science', '[샘플] 통합과학 · 물리 선행', '예비고1', '[샘플] 기간', '[샘플] 요일 시간', 'open', 1),
  ('songdo', 'science', '[샘플] 과학고 대비 심화반', '중3',     '[샘플] 기간', '[샘플] 요일 시간', 'waitlist', 2),
  ('sanbon', 'math',    '[샘플] 사고력 수학', '초6',             '[샘플] 기간', '[샘플] 요일 시간', 'closed', 1);

insert into public.notices (center_id, title, body, pinned) values
  (null,     '[샘플] 통합 공지 제목', '[샘플] 통합 공지 본문', true),
  ('songdo', '[샘플] 송도센터 공지 제목', '[샘플] 본문', false);

insert into public.events (center_id, title, event_at, location) values
  (null,     '[샘플] 통합 입시설명회', now() + interval '14 days', '[샘플] 장소'),
  ('songdo', '[샘플] 송도센터 설명회', now() + interval '7 days',  '[샘플] 장소');

insert into public.exam_analyses (center_id, subject, school, exam, title, body) values
  ('songdo', 'math', '[샘플] 학교명', '2학기 기말', '[샘플] 학교명 2학기 기말 분석', '[샘플] 본문');

insert into public.reviews (center_id, subject, body, author_display, is_featured) values
  ('songdo', 'math', '[샘플] 후기 본문 — 실제 후기 아님', '[샘플] 학교 · 학년', true),
  ('sanbon', 'science', '[샘플] 후기 본문 — 실제 후기 아님', '[샘플] 학교 · 학년', true);
