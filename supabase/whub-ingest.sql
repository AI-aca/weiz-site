-- =====================================================================
-- W-HUB 내신 분석 · 우수자 이미지 수신 멱등 기록 표 whub_ingest_logs (항목 100, 설계 design-prep.md 1절)
--
-- ** 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인, 적용한 날짜 기록 없음). 다시 실행하지 않는다(표가 이미 있어 멈춘다). **
--
-- 전제: schema.sql + posts.sql + review-flow.sql 적용 완료 DB(centers · posts 표가 있음).
-- 쓰는 곳: Edge Function supabase/functions/whub-ingest(service_role 접속) 하나뿐.
--   - 요청 하나마다 idempotency_key 로 줄을 먼저 넣고(processing), 끝나면 succeeded · failed 로 고친다.
--   - 같은 키가 다시 오면 unique 위반(23505)으로 알아채고 기존 줄을 읽어 같은 글 번호를 돌려준다(새 글 없음).
--
-- 바뀌는 것: 새 표 public.whub_ingest_logs · 색인 2개 · RLS 켬(정책 0개) · 권한(service_role 만 select · insert · update).
-- 바꾸지 않는 것: 기존 표(posts · centers · post_sources · ai_runs · ai_limits 등) · 트리거(posts_guard · posts_touch ·
--   posts_template_lock · ai_runs_keep 등) · 정책 · 저장소 버킷 설정. 줄을 지우거나 고치지 않는다.
--
-- 권한
--   * RLS 를 켜고 정책을 두지 않는다 → anon(방문자) · authenticated(센터 관리자 · 통합 관리자) 는 줄을 하나도 볼 수 없다.
--   * 표 권한도 public · anon · authenticated 에서 모두 거둔다(Data API 로 부르면 42501 permission denied).
--   * service_role 은 RLS 를 건너뛰고, 아래 grant 범위(select · insert · update)만 쓴다. delete · truncate 는 주지 않는다(기록 보존).
--
-- 칸 설명
--   idempotency_key  W-HUB 가 보낸 멱등 키(1~128자, unique)
--   kind             exam_analysis(내신 분석) | exam_honors(내신 우수자 그림) | exam_honors_list(내신 우수자 명단 — 2026-12-14 추가)
--   center_id        센터 코드(centers.id)
--   payload_sha256   요청 본문(키 순서를 맞춘 JSON)의 SHA-256 16진수 64자 — 같은 키 · 다른 내용(409)을 가린다
--   status           processing(처리 중) | succeeded(글 만듦) | rejected(예약 — 지금 함수는 쓰지 않음) | failed(저장소 · 글 넣기 실패)
--   post_id          만든 글 번호. 글을 지우면 null 이 된다(on delete set null)
--   storage_path     유형 B 이미지 저장 경로(media 버킷 안 {center_id}/exams/{hash}.{ext})
--   guard_summary    안전장치 경고 요약(수 · 규칙 이름만. 글자 원문 · 개인정보 없음, 8KB 까지)
--   http_status      돌려준 HTTP 상태 · error_code 실패 코드(60자까지)
--
-- 유형 C(exam_honors_list) 추가(2026-12-14): 위 kind 제약에 값 하나만 더했다. 운영 DB 에는 이 파일의 지금 모양이 들어가 있다(2026-12-25 운영 읽기 전용 점검으로 확인).
--   다른 DB(개발용 등)에 옛 제약(exam_analysis · exam_honors 둘)으로 이미 적용했다면, 유형 C 요청은 기록 선점에서 23514 로 막혀 500 log_failed 가 된다.
--   그때는 원장님 승인 뒤 아래 한 거래만 실행한다(줄을 고치지 않음, 제약만 바꿈):
--     begin; set local lock_timeout = '5s';
--     alter table public.whub_ingest_logs drop constraint whub_ingest_logs_kind_chk,
--       add constraint whub_ingest_logs_kind_chk check (kind in ('exam_analysis', 'exam_honors', 'exam_honors_list'));
--     commit;
--
-- 설계 초안과 다른 점(1곳): 초안의 제약 "status <> 'succeeded' or post_id is not null" 은 넣지 않는다.
--   post_id 는 on delete set null 이라, 관리자가 W-HUB 글을 지우면 succeeded 줄의 post_id 가 null 이 되며 그 제약에 걸려
--   글 지우기 자체가 실패한다. succeeded 에 글 번호를 함께 적는 것은 함수(handler.ts)가 지킨다.
--
-- 사용법: SQL Editor 에 붙여넣고 Run(begin … commit 한 거래). 표가 이미 있으면 create table 에서 멈추고 아무것도 바뀌지 않는다.
-- 잠금: 새 표만 만든다(centers · posts 는 외래 키를 걸 때 잠깐 공유 잠금). 5초 안에 잠금을 못 얻으면 멈춘다(바뀐 것 없음).
-- =====================================================================
begin;
set local lock_timeout = '5s';

create table public.whub_ingest_logs (
  id              bigint generated always as identity primary key,
  idempotency_key text not null,
  kind            text not null,
  center_id       text not null references public.centers(id),
  payload_sha256  text not null,
  status          text not null default 'processing',
  post_id         bigint references public.posts(id) on delete set null,
  storage_path    text,
  guard_summary   jsonb,
  http_status     int,
  error_code      text,
  created_at      timestamptz not null default now(),
  finished_at     timestamptz,
  constraint whub_ingest_logs_key_uq        unique (idempotency_key),
  constraint whub_ingest_logs_key_len       check (char_length(idempotency_key) between 1 and 128),
  constraint whub_ingest_logs_kind_chk      check (kind in ('exam_analysis', 'exam_honors', 'exam_honors_list')),
  constraint whub_ingest_logs_sha_chk       check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  constraint whub_ingest_logs_status_chk    check (status in ('processing', 'succeeded', 'rejected', 'failed')),
  constraint whub_ingest_logs_finished_chk  check ((status = 'processing') = (finished_at is null)),
  constraint whub_ingest_logs_storage_len   check (storage_path is null or char_length(storage_path) between 1 and 256),
  constraint whub_ingest_logs_guard_chk     check (guard_summary is null or (jsonb_typeof(guard_summary) = 'object' and octet_length(guard_summary::text) <= 8192)),
  constraint whub_ingest_logs_http_chk      check (http_status is null or http_status between 100 and 599),
  constraint whub_ingest_logs_error_len     check (error_code is null or char_length(error_code) between 1 and 60)
);

comment on table public.whub_ingest_logs is 'W-HUB 수신 멱등 기록(항목 100). service_role 전용 — Edge Function whub-ingest 만 쓴다.';

create index whub_ingest_logs_center_created_idx
  on public.whub_ingest_logs (center_id, created_at desc);
create index whub_ingest_logs_post_idx
  on public.whub_ingest_logs (post_id) where post_id is not null;

-- RLS 켬: 정책을 두지 않아 anon · authenticated 는 모두 막힌다. service_role 은 BYPASSRLS 로 아래 grant 범위만 쓴다.
alter table public.whub_ingest_logs enable row level security;

revoke all on public.whub_ingest_logs from public, anon, authenticated, service_role;
revoke all on sequence public.whub_ingest_logs_id_seq from public, anon, authenticated, service_role;

grant select, insert, update on public.whub_ingest_logs to service_role;
grant usage, select on sequence public.whub_ingest_logs_id_seq to service_role;

commit;

-- =====================================================================
-- 적용 뒤 읽기 전용 확인
--   select relname, relrowsecurity, relacl from pg_class
--    where relnamespace = 'public'::regnamespace and relname = 'whub_ingest_logs';          -- relrowsecurity = true
--   select policyname, cmd, roles from pg_policies
--    where schemaname = 'public' and tablename = 'whub_ingest_logs';                         -- 0행(정책 없음 = 기본 거부)
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_schema = 'public' and table_name = 'whub_ingest_logs' order by 1, 2;       -- service_role 만 INSERT · SELECT · UPDATE
--   Data API: anon 키 · authenticated 토큰으로 GET /rest/v1/whub_ingest_logs?select=id → 401/403(42501 permission denied)
-- =====================================================================

-- =====================================================================
-- 되돌림(whub-ingest) — 주석으로만 둔다. 실행할 때는 아래 줄의 주석 머리(`-- `)를 떼고 붙여넣는다.
-- 경고: 운영 수신 기록이 생긴 뒤에는 되돌리지 않는다(기록이 사라진다 — 복구 불가). 실행 전 반드시 건수를 확인한다:
--   select count(*) from public.whub_ingest_logs;   -- 0 이어야 안전. 0 이 아니면 되돌리지 않고 원장님께 보고한다
-- 표를 지우면 색인 · 제약 · 권한 · 번호 생성기도 함께 지워진다. posts · centers · 저장소 파일은 그대로 남는다.
--
-- begin;
-- set local lock_timeout = '5s';
-- drop table if exists public.whub_ingest_logs;
-- commit;
-- =====================================================================
