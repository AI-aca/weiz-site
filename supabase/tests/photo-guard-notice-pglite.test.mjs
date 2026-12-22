/**
 * 묶음 PG(supabase/photo-guard-notice.sql · 되돌림 · 시험 SQL — 공개 글 수정 요청의 사진 가림 관문을 공지 · 입시정보까지)를
 * 실제 PostgreSQL(PGlite)에서 검증한다. 운영 DB 에는 접속하지 않는다.
 * 실행: node --test supabase/tests/photo-guard-notice-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const between = (text, start, end, label) => {
  const i = text.indexOf(start);
  const j = text.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, `${label}: 표시 줄(${start.trim()} … ${end.trim()})이 없다`);
  return text.slice(i + start.length, j);
};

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
`;

const ER = read('supabase/edit-requests.sql');
const APPLY = read('supabase/photo-guard-notice.sql');
const REVERT_FILE = read('supabase/photo-guard-notice-revert.sql');
const TEST = read('supabase/tests/photo-guard-notice-test.sql');
const BODY = between(APPLY, '-- ---- 묶음 PG 본문 시작 ----\n', '-- ---- 묶음 PG 본문 끝 ----', 'photo-guard-notice.sql');
const REVERT = between(REVERT_FILE, '-- ---- 되돌림 PG 본문 시작 ----\n', '-- ---- 되돌림 PG 본문 끝 ----', 'photo-guard-notice-revert.sql');
const TOTAL = 33;
const PASS = new RegExp(`^PHOTO_GUARD_TEST total=${TOTAL} mismatches=0$`);
/** 묶음 ER 의 post_edit_guard 정의(+ 권한 거둠 한 줄) */
const ER_GUARD = (() => {
  const a = ER.indexOf('create or replace function public.post_edit_guard(');
  const b = ER.indexOf('$g$;\n', a) + '$g$;\n'.length;
  return ER.slice(a, b) + 'revoke all on function public.post_edit_guard(jsonb, jsonb, jsonb, text) from public, anon, authenticated, service_role;\n';
})();

/** 운영 DB 와 같은 차례: schema.sql 위에 묶음 ET · ER(운영 적용됨) */
async function createBaseDb({ er = true } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(read('supabase/schema.sql'));
  await db.exec(read('supabase/events-target.sql'));
  if (er) await db.exec(ER);
  return db;
}

/** 결과를 예외로 돌려주는 시험 SQL 을 돌려 그 글을 받는다 */
async function runTest(db, sql) {
  try {
    await db.exec(sql);
  } catch (e) {
    await db.exec('rollback').catch(() => {});
    return String(e.message);
  }
  return '(예외 없음)';
}

test('시험 SQL 의 본문 · 되돌림 본문이 적용 · 되돌림 파일과 글자 그대로 같고, 되돌림은 묶음 ER 의 관문 그대로', () => {
  for (const [s, e] of [
    ['-- ---- 묶음 PG 본문 시작 ----\n', '-- ---- 묶음 PG 본문 끝 ----'],
    ['-- ---- 묶음 PG 본문 다시 시작 ----\n', '-- ---- 묶음 PG 본문 다시 끝 ----'],
    ['-- ---- 묶음 PG 본문 마지막 시작 ----\n', '-- ---- 묶음 PG 본문 마지막 끝 ----'],
  ]) {
    assert.equal(between(TEST, s, e, 'photo-guard-notice-test.sql'), BODY, s.trim());
  }
  assert.equal(between(TEST, '-- ---- 되돌림 PG 본문 시작 ----\n', '-- ---- 되돌림 PG 본문 끝 ----', '시험 되돌림'), REVERT);
  assert.ok(REVERT.endsWith(ER_GUARD), '되돌림 본문 끝은 묶음 ER 의 post_edit_guard 정의 그대로');
  assert.ok(APPLY.includes('** 운영 DB 에 적용하지 않았다(원장님 승인 뒤 총괄이 적용). **'), '머리말: 운영 미적용');
  assert.ok(APPLY.includes(`"PHOTO_GUARD_TEST total=${TOTAL} mismatches=0"`), '머리말의 시험 건수가 이 시험과 같다');
});

test('보안 조각: 관문 함수 하나만 바꾸고 권한을 주지 않는다 · 바뀐 곳은 글 갈래와 대표 이미지 규칙뿐', () => {
  assert.equal(/\bgrant\b/.test(BODY), false, '권한을 주지 않는다');
  assert.equal((BODY.match(/create or replace function/g) ?? []).length, 1);
  assert.ok(BODY.includes('create or replace function public.post_edit_guard(p_cur jsonb, p_pv jsonb, p_evv jsonb, p_step text) returns void\nlanguage plpgsql stable security definer set search_path = public, pg_temp as $g$'));
  assert.ok(BODY.includes('revoke all on function public.post_edit_guard(jsonb, jsonb, jsonb, text) from public, anon, authenticated, service_role;'));
  assert.equal(/\b(create|alter|drop) (table|policy|trigger)\b/.test(BODY), false, '표 · 정책 · 트리거는 바꾸지 않는다');
  // 묶음 ER 의 관문과 다른 줄은 글 갈래 · 대표 이미지(사진 칸 밖) 규칙과 그 설명뿐
  const fn = BODY.slice(BODY.indexOf('create or replace function public.post_edit_guard('));
  const oldLines = new Set(ER_GUARD.split('\n'));
  const added = fn.split('\n').filter((l) => !oldLines.has(l));
  assert.deepEqual(
    added.filter((l) => !l.trim().startsWith('--')),
    [
      '  v_outside boolean;',
      "  if p_cur ->> 'type' in ('story', 'notice', 'admission') and p_pv ?| array['images', 'cover_url', 'body', 'template_data'] then",
      "    v_outside := p_cur ->> 'type' <> 'story' and v_cover is not null and not v_cover = any(v_urls);",
      "    if p_pv ? 'cover_url' and v_cover is not null and not v_outside and not (v_cover = any(v_urls) and (v_cover = any(v_old) or v_cover = any(v_chk))) then",
    ],
  );
});

test('적용 전 DB(묶음 ER 만)에서는 시험이 떨어진다(헛시험 아님): 본문 없이 시험 부분만 돌리면 공지 · 입시정보 줄이 어긋난다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    const head = TEST.slice(0, TEST.indexOf('-- ===== 묶음 PG 적용(거래 안에서만'));
    const tests = TEST.slice(TEST.indexOf('-- ===== 1xx 함수 · 권한 ====='), TEST.indexOf('-- ===== 9xx 되돌림'));
    const tail = TEST.slice(TEST.indexOf('-- ===== 결과('));
    const msg = await runTest(db, `${head}${tests}${tail}`);
    assert.doesNotMatch(msg, /mismatches=0$/, msg.slice(0, 400));
    // 어긋난 줄: 공지 · 설명회 · 소식지 · 개강반 · 입시정보 · 쌓인 요청의 사진 거절(센터 이야기 · 옛 글 · 사진 없는 글 줄은 전에도 맞음)
    const bad = msg.split('\n').slice(1).map((l) => Number(l.split('|')[0]));
    for (const seq of [201, 203, 204, 214, 230, 232, 233, 301, 303, 310]) assert.ok(bad.includes(seq), `${seq} 는 고치기 전 어긋나야 한다: ${msg.slice(0, 600)}`);
    for (const seq of [210, 211, 212, 213, 220, 221, 240, 241, 242]) assert.equal(bad.includes(seq), false, `${seq} 는 고치기 전에도 맞다`);
  } finally {
    await db.close();
  }
});

test('시험 SQL 전체(적용 · 다시 적용 · 시험 · 되돌림 · 다시 적용)가 PGlite 에서 모두 맞다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    const msg = await runTest(db, TEST);
    assert.match(msg, PASS, msg);
    // 시험은 아무것도 남기지 않는다
    const r = await db.query(
      `select to_regclass('public._pg_result') as t, (select count(*)::int from public.posts where id between 95300001 and 95300014) as n,
              (select prosrc like '%''story'', ''notice'', ''admission''%' from pg_proc where proname = 'post_edit_guard') as widened`,
    );
    assert.deepEqual(r.rows[0], { t: null, n: 0, widened: false });
  } finally {
    await db.close();
  }
});

test('적용 파일 두 번 · 되돌림 두 번 · 다시 적용, 묶음 ER 이 없는 DB 에서는 적용 · 되돌림 모두 아무것도 바꾸지 않고 멈춤', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  const widened = async () => (await db.query(`select prosrc like '%''story'', ''notice'', ''admission''%' as w from pg_proc where proname = 'post_edit_guard'`)).rows[0].w;
  try {
    await db.exec(APPLY);
    await db.exec(APPLY);
    assert.equal(await widened(), true);
    await db.exec(REVERT_FILE);
    await db.exec(REVERT_FILE);
    assert.equal(await widened(), false);
    await db.exec(APPLY);
    assert.equal(await widened(), true);
  } finally {
    await db.close();
  }
  const bare = await createBaseDb({ er: false });
  try {
    await assert.rejects(bare.exec(APPLY), /묶음 ER\(supabase\/edit-requests\.sql\)이 없는 DB 라 적용하지 않았습니다/);
    await bare.exec('rollback').catch(() => {});
    await assert.rejects(bare.exec(REVERT_FILE), /되돌릴 것이 없습니다/);
    await bare.exec('rollback').catch(() => {});
    const r = await bare.query(`select count(*)::int as n from pg_proc where proname = 'post_edit_guard'`);
    assert.equal(r.rows[0].n, 0);
  } finally {
    await bare.close();
  }
});
