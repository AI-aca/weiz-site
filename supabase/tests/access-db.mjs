/**
 * 접근 규칙 시험용 가짜 DB(PGlite) — 운영과 같은 차례로 SQL 을 얹고, 가짜 계정 여섯과 센터마다 가짜 줄을 넣는다. 운영 DB 에는 접속하지 않는다.
 * 쓰는 곳: access-matrix-pglite.test.mjs
 */
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

/** Supabase 가 처음부터 갖춘 것(역할 · auth · storage · 새 표의 기본 권한)의 흉내 */
const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role supabase_admin nologin;
create schema auth;
create table auth.users (
  id uuid primary key, email text, aud text, role text,
  email_confirmed_at timestamptz, banned_until timestamptz, raw_user_meta_data jsonb, raw_app_meta_data jsonb,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', ''), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '')
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create schema if not exists extensions;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects to anon, authenticated, service_role;
`;

/** 운영 DB 에 적용된 것으로 적힌 SQL(파일 머리말 · applied-check-build.mjs 의 'on' 기준). 묶음 AG(access-guard)는 시험마다 얹으므로 적지 않는다 */
export const APPLIED = [
  'schema', 'result-entries', 'ai-write', 'ai-extract', 'admission-info', 'google-auth', 'storage-policies', 'media-referenced',
  'inquiries-hide', 'inquiries-delete', 'audit-logs', 'role-names', 'events-target', 'seats-export', 'edit-requests',
  'multi-center', 'center-closed-days', 'inquiry-admin-edit', 'honor-roster-guard', 'photo-guard-notice', 'whub-ingest', 'center-tuition',
  'center-tuition-seen', 'event-autoclose-log',
];
/** 아직 운영에 적용하지 않은 것으로 적힌 SQL */
export const PENDING = [];

const uid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
/** 시험하는 사람. centers = 맡은 센터(null 이면 관리자가 아님, '*' 이면 전부) */
export const ACTORS = {
  visitor: { label: '방문자(로그인 없음)', id: null, centers: [] },
  outsider: { label: '승인 안 된 구글 계정', id: uid(1), centers: [] },
  managerA: { label: '센터 관리자(송도)', id: uid(2), centers: ['songdo'] },
  managerAB: { label: '센터 관리자(송도 · 청라)', id: uid(3), centers: ['songdo', 'cheongna'] },
  disabled: { label: '비활성 센터 관리자(송도)', id: uid(4), centers: [] },
  owner: { label: '총괄 관리자', id: uid(5), centers: '*' },
};
export const CENTERS = ['songdo', 'cheongna', 'baegot'];

/** 가짜 줄 번호: 센터 · 공개 여부마다 하나 */
export const rowId = (center, open) => `aaaaaaaa-0000-4000-8000-0000000000${CENTERS.indexOf(center)}${open ? 1 : 0}`;
export const postId = (center, open) => 100 + CENTERS.indexOf(center) * 10 + (open ? 1 : 0);

export async function openDb(files) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const f of files) await db.exec(read(`${f}.sql`));
  const multi = files.includes('multi-center');
  const sql = [];
  for (const [key, a] of Object.entries(ACTORS)) if (a.id) sql.push(`insert into auth.users (id, email, email_confirmed_at) values ('${a.id}', '${key.toLowerCase()}@example.com', now());`);
  sql.push(`insert into public.admins (id, name, role, center_id, is_active) values
    ('${ACTORS.owner.id}', '가짜총괄', 'owner', null, true), ('${ACTORS.managerA.id}', '가짜송도', 'manager', 'songdo', true),
    ('${ACTORS.managerAB.id}', '가짜두곳', 'manager', 'songdo', true), ('${ACTORS.disabled.id}', '가짜쉼', 'manager', 'songdo', false);`);
  if (multi) sql.push(`insert into public.admin_centers (admin_id, center_id) values ('${ACTORS.managerAB.id}', 'cheongna');`);
  sql.push(`insert into public.admin_approvals (email, status, name) values ('wait@example.com', 'rejected', '가짜대기');`);
  for (const c of CENTERS) {
    for (const open of [false, true]) {
      const id = rowId(c, open);
      const p = postId(c, open);
      const status = open ? 'published' : 'draft';
      const at = open ? 'now()' : 'null';
      sql.push(`
        insert into public.courses (id, center_id, subject, title, is_visible) values ('${id}', '${c}', 'math', '[가짜] 강좌', ${open});
        insert into public.course_applications (id, course_id, student_name, parent_phone, privacy_agreed) values ('${id}', '${id}', '가짜학생', '01000000000', true);
        insert into public.timetables (id, center_id, term, is_visible) values ('${id}', '${c}', '[가짜] 학기', ${open});
        insert into public.exam_analyses (id, center_id, subject, school, exam, title, is_visible) values ('${id}', '${c}', 'math', '[가짜] 학교', '[가짜] 시험', '[가짜] 분석', ${open});
        insert into public.notices (id, center_id, title, body, is_visible) values ('${id}', '${c}', '[가짜] 공지', '본문', ${open});
        insert into public.reviews (id, center_id, body, is_visible) values ('${id}', '${c}', '[가짜] 후기', ${open});
        insert into public.results (id, center_id, year, category, is_visible) values ('${id}', '${c}', 2026, '영재학교', ${open});
        insert into public.events (id, center_id, title, event_at, status, published_at, capacity) values ('${id}', '${c}', '[가짜] 설명회', now() + interval '9 days', '${status}', ${at}, 30);
        insert into public.posts (id, type, center_id, category, title, body, status, published_at) overriding system value
          values (${p}, 'story', '${c}', '센터 이모저모', '[가짜] 글', '본문', '${status}', ${at});
        insert into public.post_sources (post_id, input, memo) values (${p}, '{}', '[가짜] 메모');
        insert into public.post_views (post_id, views) values (${p}, 3);
        insert into public.result_entries (id, center_id, center_ids, category, institution, school_year, student_name, is_visible)
          values ('${id}', '${c}', array['${c}'], 'gifted_school', '[가짜] 영재학교', 2026, '가짜학생', ${open});
        insert into storage.objects (id, bucket_id, name) values ('${id}', 'media', '${c}/photos/${open ? 1 : 0}.webp');`);
    }
    sql.push(`
      insert into public.inquiries (id, center_id, kind, student_name, parent_phone, privacy_agreed) values ('${rowId(c, false)}', '${c}', 'consult', '가짜학생', '01000000000', true);
      insert into public.post_edit_requests (post_id, status, post_values, base_updated_at, requested_by) values (${postId(c, true)}, 'open', '{"title":"[가짜] 고침"}', now(), '${ACTORS.owner.id}');
      insert into public.ai_runs (user_id, user_role, center_id, template, model, mode, purpose, prompt_version) values ('${ACTORS.owner.id}', 'owner', '${c}', 'general_notice', 'fake', 'fake', 'write', 'fake');`);
  }
  sql.push(`
    insert into public.events (id, center_id, title, event_at, status) values ('aaaaaaaa-0000-4000-8000-000000000099', null, '[가짜] 통합 설명회', now() + interval '9 days', 'draft');
    insert into public.posts (id, type, center_id, category, title, body, status) overriding system value values (199, 'notice', null, '일반 공지', '[가짜] 통합 글', '본문', 'draft');
    select public.audit_log_write('${ACTORS.owner.id}', 'account', 'account.update', 'admins', null, null, '[가짜] 기록', '{}'::jsonb, null, null);`);
  if (files.includes('whub-ingest')) sql.push(`insert into public.whub_ingest_logs (idempotency_key, kind, center_id, payload_sha256, status) values ('fake-key-0001', 'exam_analysis', 'songdo', repeat('a', 64), 'processing');`);
  for (const s of sql) {
    try {
      await db.exec(s);
    } catch (e) {
      throw new Error(`가짜 줄 넣기 실패: ${e.message}\n${s.slice(0, 500)}`);
    }
  }
  return db;
}

/** 그 사람으로 한 문장을 돌리고 되돌린다 → { n: 닿은 줄 수, rows(after 를 주면 그 뒤에 관리 역할로 읽은 줄) } 또는 { error: 코드 } */
export async function as(db, actor, sql, { check = false, after = '' } = {}) {
  const a = ACTORS[actor];
  const role = a.id ? 'authenticated' : 'anon';
  await db.exec('begin');
  try {
    await db.exec(`set local role ${role}; select set_config('request.jwt.claims', '${JSON.stringify(a.id ? { sub: a.id, role } : { role })}', true);`);
    const r = await db.query(sql);
    if (check) await db.exec('set constraints all immediate'); // 거래 끝에 보는 검사(안내 글과 일정의 짝)까지
    const n = r.affectedRows || r.rows.length;
    if (!after) return { n, rows: r.rows };
    await db.exec('reset role');
    return { n, rows: (await db.query(after)).rows };
  } catch (e) {
    return { error: e.code ?? 'error', message: e.message };
  } finally {
    await db.exec('rollback');
  }
}
