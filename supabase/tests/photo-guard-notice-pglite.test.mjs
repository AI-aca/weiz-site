/**
 * 묶음 PG(supabase/photo-guard-notice.sql · 되돌림 · 시험 SQL — 사진 가림 관문을 공지 · 입시정보까지, 처음 확인 요청 · 공개 길 트리거까지)를
 * 실제 PostgreSQL(PGlite)에서 검증한다. 운영 DB 에는 접속하지 않는다.
 * 실행: node --test supabase/tests/photo-guard-notice-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { parseBody } from '../../src/lib/post-body.ts';
import { bodyImageLines } from '../../src/lib/admin/template-gate.ts';
import { isPhotoCheck } from '../../src/lib/admin/editor/mask/record.ts';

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
const PRECHECK = read('supabase/photo-guard-notice-precheck.sql');
const BODY = between(APPLY, '-- ---- 묶음 PG 본문 시작 ----\n', '-- ---- 묶음 PG 본문 끝 ----', 'photo-guard-notice.sql');
const REVERT = between(REVERT_FILE, '-- ---- 되돌림 PG 본문 시작 ----\n', '-- ---- 되돌림 PG 본문 끝 ----', 'photo-guard-notice-revert.sql');
const TOTAL = 94;
const PASS = new RegExp(`^PHOTO_GUARD_TEST total=${TOTAL} mismatches=0$`);
/** 묶음 ER 의 post_edit_guard 정의(+ 권한 거둠 한 줄) */
const ER_GUARD = (() => {
  const a = ER.indexOf('create or replace function public.post_edit_guard(');
  const b = ER.indexOf('$g$;\n', a) + '$g$;\n'.length;
  return ER.slice(a, b) + 'revoke all on function public.post_edit_guard(jsonb, jsonb, jsonb, text) from public, anon, authenticated, service_role;\n';
})();

/**
 * 이 PR 의 첫 판(c6f56d0 — 채점 #317 이 깬 판)의 post_edit_guard: 묶음 ER 관문에 글 갈래 넓힘 · 사진 칸 밖 대표(아무 주소) 네 줄만 더한 것.
 * 고친 판의 새 시험이 그 판에서 떨어지는지(K1 · K2 · K3) 보려고 묶음 ER 정의에서 다시 만든다.
 */
const FIRST_PR_GUARD = (() => {
  const steps = [
    ['  v_oldbody text[];\n', '  v_oldbody text[];\n  v_outside boolean;\n'],
    ["  if p_cur ->> 'type' = 'story' and p_pv ?| ", "  if p_cur ->> 'type' in ('story', 'notice', 'admission') and p_pv ?| "],
    ["    if p_pv ? 'cover_url' and v_cover is not null and not (v_cover = any(v_urls)",
     "    v_outside := p_cur ->> 'type' <> 'story' and v_cover is not null and not v_cover = any(v_urls);\n    if p_pv ? 'cover_url' and v_cover is not null and not v_outside and not (v_cover = any(v_urls)"],
  ];
  let g = ER_GUARD;
  for (const [a, b] of steps) {
    assert.equal(g.split(a).length, 2, a);
    g = g.replace(a, () => b);
  }
  return g;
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
  assert.ok(APPLY.includes('** 운영 DB 적용됨(2026-12-25 운영 읽기 전용 점검으로 확인'), '머리말: 운영 적용됨');
  assert.ok(APPLY.includes(`"PHOTO_GUARD_TEST total=${TOTAL} mismatches=0"`), '머리말의 시험 건수가 이 시험과 같다');
});

const NEW_FUNCS = ['posts_photo_guard', 'photo_guard_body_urls', 'photo_guard_checks', 'photo_guard_ai_cover', 'photo_guard_whub'];

test('보안 조각: 권한을 주지 않는다 · 새 함수는 모두 search_path 고정 · 실행 권한 거둠 · 표는 옛 사진 목록 하나(행 보안 · 권한 거둠) · 트리거는 posts_photo_guard 하나', () => {
  assert.equal(/\bgrant\b/.test(BODY), false, '권한을 주지 않는다');
  const fns = [...BODY.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(fns.sort(), [...NEW_FUNCS, 'post_edit_guard'].sort());
  for (const name of fns) {
    const at = BODY.indexOf(`create or replace function public.${name}(`);
    const sig = BODY.slice(at, BODY.indexOf('\n', BODY.indexOf(' as $', at)));
    assert.match(sig, /set search_path = public, pg_temp as \$/, name);
    assert.match(BODY, new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated, service_role;`), name);
  }
  // 보안 정의자는 관문 둘(옛 사진 목록을 읽는 트리거 · 묶음 ER 관문)뿐
  assert.equal((BODY.match(/security definer/g) ?? []).length, 2);
  assert.ok(BODY.includes('create or replace function public.post_edit_guard(p_cur jsonb, p_pv jsonb, p_evv jsonb, p_step text) returns void\nlanguage plpgsql stable security definer set search_path = public, pg_temp as $g$'));
  assert.equal((BODY.match(/\bcreate table\b/g) ?? []).length, 1);
  assert.ok(BODY.includes('alter table public.photo_guard_kept enable row level security;'));
  assert.ok(BODY.includes('revoke all on table public.photo_guard_kept from public, anon, authenticated, service_role;'));
  assert.equal((BODY.match(/\bcreate trigger\b/g) ?? []).length, 1);
  assert.ok(BODY.includes('create trigger posts_photo_guard before insert or update on public.posts\n  for each row execute function public.posts_photo_guard();'));
  assert.equal(/\b(create|alter|drop) policy\b|alter table public\.posts\b|\bdrop table\b/.test(BODY), false, '정책 · posts 표 · 다른 표는 바꾸지 않는다');
  // 옛 사진 목록은 처음 적용할 때만 만들고 적는다(다시 적용해도 그대로)
  assert.match(BODY, /if to_regclass\('public\.photo_guard_kept'\) is null then\n    create table public\.photo_guard_kept/);
});

test('K2: DB 본문 그림 줄 읽기(photo_guard_body_urls) = 방문자 화면 parseBody = 화면 관문 bodyImageLines', { timeout: 120_000 }, async () => {
  const db = await createBaseDb();
  try {
    await db.exec(APPLY);
    const u = (n) => `https://example.invalid/p${n}.webp`;
    const bodies = [
      `글\n![a](${u(1)})`, `  ![a](${u(2)})`, `\t![a](${u(3)})`, `본문\r![a](${u(4)})`, `\u00a0![a](${u(5)})`, `\ufeff![a](${u(6)})\u3000`,
      `![a](${u(7)})\r\n![b](${u(8)})\r\n\r\n![c](${u(9)})`, `![a](${u(10)} )`, `![a](${u(11)}) 글`, `글 ![a](${u(12)})`, `![a]b](${u(13)})`,
      `\u2028![a](${u(14)})`, `\v\f![a](${u(15)})`, `\u200b![a](${u(16)})`, `![](${u(17)})`, `![a\u00a0b](${u(18)})`, `![a](${u(19)}\u00a0x)`, '', '글만',
    ];
    for (const body of bodies) {
      const drawn = parseBody(body).blocks.flatMap((b) => (b.t === 'img' ? [b.src] : b.t === 'gallery' ? b.items.map((i) => i.src) : []));
      const screen = bodyImageLines(body).map((l) => l.url);
      const r = await db.query('select public.photo_guard_body_urls($1) as u', [body]);
      assert.deepEqual(r.rows[0].u, drawn, JSON.stringify(body));
      assert.deepEqual(screen, drawn, JSON.stringify(body));
    }
  } finally {
    await db.close();
  }
});

test('K1: DB 가림 기록 모양 검사(photo_guard_checks) = 화면 isPhotoCheck — 한 줄이라도 틀리면 목록 전체를 받지 않는다', { timeout: 120_000 }, async () => {
  const db = await createBaseDb();
  try {
    await db.exec(APPLY);
    const ok = { url: 'https://example.invalid/a.webp', faces: 1, boxes: 0, auto: 1, none: false };
    const rows = [
      ok, { ...ok, faces: 0, auto: 0, none: true }, { ...ok, boxes: 3 }, {}, null, 'https://example.invalid/a.webp', 3, [], { url: null }, { url: '' },
      { url: ok.url }, { ...ok, auto: 2 }, { ...ok, none: true }, { ...ok, faces: 1.5 }, { ...ok, faces: '1' }, { ...ok, faces: -1 }, { ...ok, faces: 10001 },
      { ...ok, none: 'false' }, { ...ok, url: 5 }, { ...ok, faces: 10000, auto: 10000 },
    ];
    for (const row of rows) {
      const r = await db.query('select public.photo_guard_checks($1::jsonb) as c', [JSON.stringify([ok, row])]);
      assert.deepEqual(r.rows[0].c, isPhotoCheck(row) ? [ok.url, row.url] : null, JSON.stringify(row));
    }
    for (const [v, want] of [[null, []], ['null', []], ['{}', null], ['"x"', null], ['[]', []]]) {
      const r = await db.query('select public.photo_guard_checks($1::jsonb) as c', [v]);
      assert.deepEqual(r.rows[0].c, want, String(v));
    }
  } finally {
    await db.close();
  }
});

/** 시험 SQL 에서 적용 본문을 빼고(앞 준비 · 1xx~5xx · 결과만) 돌려 어긋난 번호를 받는다 */
async function mismatchesWithout(db) {
  const head = TEST.slice(0, TEST.indexOf('-- ===== 묶음 PG 적용(거래 안에서만'));
  const tests = TEST.slice(TEST.indexOf('-- ===== 1xx 함수 · 권한'), TEST.indexOf('-- ===== 9xx 되돌림'));
  const tail = TEST.slice(TEST.indexOf('-- ===== 결과('));
  const msg = await runTest(db, `${head}${tests}${tail}`);
  assert.doesNotMatch(msg, /mismatches=0$/, msg.slice(0, 400));
  return { msg, bad: msg.split('\n').slice(1).map((l) => Number(l.split('|')[0])) };
}
/** 채점 #317 이 깬 입력(K1 · K2 · K3 · 대표) — 고친 판에서만 맞는 줄 */
const GRADED = [401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 414, 421, 422, 423, 424, 425, 431, 314, 501, 503, 507, 510, 511, 513, 515, 516, 521, 525, 527, 528];
/** 옛 글 · 임시저장 글 · 사진 없는 글 · 센터 이야기(그대로) — 고치기 전에도 맞는 줄(새 검사가 운영 글을 막지 않음) */
const STEADY = [210, 211, 212, 213, 220, 221, 240, 241, 242, 426, 432, 433, 504, 505, 506, 509, 512, 514, 517, 522, 523, 524, 526, 529, 541];

test('고치기 전에는 시험이 떨어진다(헛시험 아님): 묶음 ER 만 · 이 PR 첫 판(c6f56d0) 모두 채점 #317 의 깨는 입력이 통과해 어긋난다', { timeout: 180_000 }, async () => {
  const er = await createBaseDb();
  try {
    const { msg, bad } = await mismatchesWithout(er);
    for (const seq of [201, 203, 204, 214, 230, 232, 233, 301, 303, 310, ...GRADED]) assert.ok(bad.includes(seq), `ER: ${seq} 는 고치기 전 어긋나야 한다: ${msg.slice(0, 600)}`);
    for (const seq of STEADY) assert.equal(bad.includes(seq), false, `ER: ${seq} 는 고치기 전에도 맞다`);
  } finally {
    await er.close();
  }
  const first = await createBaseDb();
  try {
    await first.exec(`begin;\n${FIRST_PR_GUARD}commit;`);
    const { msg, bad } = await mismatchesWithout(first);
    for (const seq of GRADED) assert.ok(bad.includes(seq), `첫 판: ${seq} 는 어긋나야 한다(채점 #317 이 깬 입력): ${msg.slice(0, 600)}`);
    for (const seq of [...STEADY, 201, 203, 204, 214, 230, 232, 233, 301, 303, 310]) assert.equal(bad.includes(seq), false, `첫 판: ${seq} 는 첫 판에서도 맞다`);
  } finally {
    await first.close();
  }
});

test('시험 SQL 전체(적용 · 다시 적용 · 시험 · 되돌림 · 다시 적용)가 PGlite 에서 모두 맞고 아무것도 남기지 않는다', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    const msg = await runTest(db, TEST);
    assert.match(msg, PASS, msg);
    const r = await db.query(
      `select to_regclass('public._pg_result') as t, to_regclass('public.photo_guard_kept') as k,
              (select count(*)::int from public.posts where id between 95300001 and 95300099) as n,
              (select count(*)::int from pg_trigger where tgname = 'posts_photo_guard') as trg,
              (select count(*)::int from pg_proc where proname = any($1::text[])) as fns,
              (select prosrc like '%''story'', ''notice'', ''admission''%' from pg_proc where proname = 'post_edit_guard') as widened`,
      [NEW_FUNCS],
    );
    assert.deepEqual(r.rows[0], { t: null, k: null, n: 0, trg: 0, fns: 0, widened: false });
  } finally {
    await db.close();
  }
});

test('이미 적용한 DB 에서 시험을 다시 돌려도 같은 결과(옛 사진 목록이 있을 때)', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  try {
    await db.exec(APPLY);
    const msg = await runTest(db, TEST);
    assert.match(msg, PASS, msg);
  } finally {
    await db.close();
  }
});

test('적용 파일 두 번 · 되돌림 두 번 · 다시 적용(옛 사진 목록은 처음 것 그대로), 묶음 ER 이 없는 DB 에서는 적용 · 되돌림 모두 아무것도 바꾸지 않고 멈춤', { timeout: 180_000 }, async () => {
  const db = await createBaseDb();
  const state = async () =>
    (
      await db.query(
        `select (select prosrc like '%''story'', ''notice'', ''admission''%' from pg_proc where proname = 'post_edit_guard') as widened,
                (select count(*)::int from pg_trigger where tgname = 'posts_photo_guard') as trg,
                to_regclass('public.photo_guard_kept') is not null as kept`,
      )
    ).rows[0];
  try {
    await db.exec(`insert into public.posts (id, type, center_id, title, body, images, status) overriding system value values
      (95300501, 'notice', 'songdo', '[가짜]옛 글', E'[가짜]본문\n  ![사진](https://example.invalid/k1.webp)', '[{"url":"https://example.invalid/k2.webp"}]', 'draft')`);
    await db.exec(APPLY);
    const kept1 = (await db.query('select array_agg(url order by url) as u from public.photo_guard_kept')).rows[0].u;
    assert.deepEqual(kept1, ['https://example.invalid/k1.webp', 'https://example.invalid/k2.webp']);
    await db.exec(`update public.posts set images = '[{"url":"https://example.invalid/k3.webp"}]' where id = 95300501`);
    await db.exec(APPLY);
    assert.deepEqual((await db.query('select array_agg(url order by url) as u from public.photo_guard_kept')).rows[0].u, kept1, '다시 적용해도 옛 사진 목록 그대로');
    assert.deepEqual(await state(), { widened: true, trg: 1, kept: true });
    await db.exec(REVERT_FILE);
    await db.exec(REVERT_FILE);
    assert.deepEqual(await state(), { widened: false, trg: 0, kept: false });
    const fns = (await db.query('select count(*)::int as n from pg_proc where proname = any($1::text[])', [NEW_FUNCS])).rows[0].n;
    assert.equal(fns, 0);
    await db.exec(APPLY);
    assert.deepEqual(await state(), { widened: true, trg: 1, kept: true });
  } finally {
    await db.close();
  }
  const bare = await createBaseDb({ er: false });
  try {
    await assert.rejects(bare.exec(APPLY), /묶음 ER\(supabase\/edit-requests\.sql\)이 없는 DB 라 적용하지 않았습니다/);
    await bare.exec('rollback').catch(() => {});
    await assert.rejects(bare.exec(REVERT_FILE), /되돌릴 것이 없습니다/);
    await bare.exec('rollback').catch(() => {});
    const r = await bare.query(
      `select (select count(*)::int from pg_proc where proname = any($1::text[]) or proname = 'post_edit_guard') as n,
              to_regclass('public.photo_guard_kept') as k, (select count(*)::int from pg_trigger where tgname = 'posts_photo_guard') as trg`,
      [NEW_FUNCS],
    );
    assert.deepEqual(r.rows[0], { n: 0, k: null, trg: 0 });
  } finally {
    await bare.close();
  }
});

test('적용 전 확인 SQL(읽기 전용): 아무것도 바꾸지 않고, 막힐 열린 수정 요청 · 막힐 글이 적용 뒤 실제 관문 · 트리거의 거절과 같고, 옛 사진 주소 수가 적용 뒤 목록 수와 같다', { timeout: 180_000 }, async () => {
  assert.equal(/\b(create|insert|update|delete|alter|drop|grant|revoke|truncate)\b/i.test(PRECHECK.replace(/^--.*$/gm, '')), false, '읽기 전용');
  assert.match(PRECHECK, /^begin;\nset transaction read only;\n/m);
  const db = await createBaseDb();
  const U = (n) => `https://example.invalid/pc${n}.webp`;
  const ok = (u) => ({ url: u, faces: 1, boxes: 0, auto: 1, none: false });
  const posts = [
    // id, type, status, body, images, cover, template_data
    [95300601, 'notice', 'published', `글\n![a](${U(1)})`, [{ url: U(2) }], U(2), {}],
    [95300602, 'admission', 'published', '글', [{ url: U(3) }], null, {}],
    [95300603, 'story', 'published', '글', [{ url: U(4) }], null, {}],
    [95300604, 'notice', 'published', '글', [], null, {}],
    [95300605, 'notice', 'published', '글', [], null, {}],
    [95300606, 'notice', 'published', '글', [], U(9), {}],
    [95300607, 'notice', 'published', '글', [], null, {}],
    [95300611, 'story', 'draft', '글', [{ url: U(20) }], null, { photo_checks: [{}] }],
    [95300612, 'notice', 'draft', '글', [{ url: U(21) }, {}], null, {}],
    [95300613, 'admission', 'pending', `  ![a](${U(22)})`, [{ url: U(23) }], null, { photo_checks: [ok(U(23))] }],
    [95300614, 'notice', 'draft', '글', [{ url: U(24) }], null, { photo_checks: 'x' }],
    [95300615, 'story', 'draft', '글', [{ url: U(25) }], null, {}], // 옛 임시저장(기록 없는 옛 사진) → 통과
  ];
  const reqs = [
    [95300601, { body: `글\n![a](${U(1)})\n\t![b](${U(30)})` }], // K2 새 그림 줄(탭) → 막힘
    [95300602, { images: [{ url: U(3) }, { url: U(31) }], template_data: { photo_checks: [ok(U(31)), {}] } }], // K1 → 막힘
    [95300603, { images: [{ url: U(4) }, { url: U(32) }], template_data: { photo_checks: [ok(U(32))] } }], // 기록 있음 → 통과
    [95300604, { images: [{}] }], // 주소 없는 사진 → 막힘
    [95300605, { cover_url: 'https://example.invalid/outside.webp' }], // 바깥 대표 → 막힘
    [95300606, { cover_url: U(9), title: '[가짜]제목' }], // 지금 대표 그대로 · 제목 → 통과
    [95300607, { title: '[가짜]제목만' }], // 사진 칸 없음 → 세지 않음
  ];
  try {
    await db.exec(`insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000005f0001', 'pg-owner@example.invalid');
      insert into public.admins (id, name, role, center_id, is_active) values ('00000000-0000-4000-8000-0000005f0001', '[가짜]총괄', 'owner', null, true);`);
    for (const [id, type, status, body, images, cover, td] of posts) {
      await db.query(
        `insert into public.posts (id, type, center_id, title, body, images, cover_url, status, template_data) overriding system value
         values ($1, $2, case when $2 = 'admission' then null else 'songdo' end, '[가짜]글', $3, $4::jsonb, $5, $6, $7::jsonb)`,
        [id, type, body, JSON.stringify(images), cover, status, JSON.stringify(td)],
      );
    }
    for (const [id, pv] of reqs) {
      await db.query(`insert into public.post_edit_requests (post_id, status, post_values) values ($1, 'open', $2::jsonb)`, [id, JSON.stringify(pv)]);
    }
    await db.query(`insert into public.post_edit_requests (post_id, status, post_values, return_reason) values (95300615, 'returned', '{}', '[가짜]사유')`);
    const run = async () => {
      const res = await db.exec(PRECHECK);
      const rows = res.find((r) => r.fields?.length === 3).rows;
      return rows;
    };
    const rows = await run();
    assert.equal((await db.query("select to_regclass('public.photo_guard_kept') as k")).rows[0].k, null, '확인 SQL 은 아무것도 만들지 않는다');
    const sum = rows.filter((r) => r.kind === '합계').map((r) => r.why);
    const blockedReq = rows.filter((r) => r.kind === '막힐 열린 수정 요청').map((r) => [Number(r.post_id), r.why]);
    const blockedPost = rows.filter((r) => r.kind === '막힐 글').map((r) => [Number(r.post_id), r.why]);
    assert.deepEqual(blockedReq, [
      [95300601, '본문의 새 그림 줄'],
      [95300602, '가림 기록 모양 틀림'],
      [95300604, '주소 없는 사진 · 가림 기록 없는 새 사진'],
      [95300605, '대표 이미지 규칙'],
    ]);
    assert.deepEqual(blockedPost, [
      [95300611, '가림 기록 모양 틀림(draft)'],
      [95300612, '주소 없는 사진(draft)'],
      [95300614, '가림 기록 모양 틀림(draft)'],
    ]);
    const keptN = Number(sum[4].match(/^옛 사진 주소 (\d+)/)[1]);
    assert.deepEqual(sum.slice(0, 4), ['막힐 열린 수정 요청 4', '막힐 글 3', '열린 수정 요청 7 (센터 이야기 · 공지 · 입시정보 7)', '돌려보낸 수정 요청 1']);

    await db.exec(APPLY);
    assert.equal((await db.query('select count(*)::int as n from public.photo_guard_kept')).rows[0].n, keptN, '옛 사진 주소 수 = 적용 뒤 목록 수');
    // 적용 뒤 실제 관문(반영 때와 같은 부름)이 거절하는 요청 = 확인 SQL 의 막힐 요청
    const guardRejects = [];
    for (const [id] of reqs) {
      try {
        await db.query(
          `select public.post_edit_guard(to_jsonb(p), r.post_values, r.event_values, 'apply')
             from public.posts p join public.post_edit_requests r on r.post_id = p.id where p.id = $1`,
          [id],
        );
      } catch (e) {
        assert.equal(e.code, '22023', String(e.message));
        guardRejects.push(id);
      }
    }
    assert.deepEqual(guardRejects, blockedReq.map(([id]) => id));
    // 적용 뒤 총괄(authenticated)이 임시저장 → 확인 대기로 바꾸면 트리거가 거절하는 글 = 확인 SQL 의 막힐 글(옛 사진 글은 통과)
    const trigRejects = [];
    for (const [id, , status] of posts) {
      if (status === 'pending') continue;
      try {
        await db.transaction(async (tx) => {
          if (status === 'published') await tx.query("update public.posts set status = 'draft' where id = $1", [id]);
          await tx.query("select set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-4000-8000-0000005f0001\",\"role\":\"authenticated\"}', true)");
          await tx.exec('set local role authenticated');
          const r = await tx.query("update public.posts set status = 'pending' where id = $1", [id]);
          assert.equal(r.affectedRows, 1, `${id} 를 바꾸지 못함`);
          throw new Error('rollback');
        });
      } catch (e) {
        if (e.message !== 'rollback') {
          assert.equal(e.code, '22023', String(e.message));
          trigRejects.push(id);
        }
      }
    }
    assert.deepEqual(trigRejects, blockedPost.map(([id]) => id));
    // 이미 적용한 DB 에서도 돌아가고 옛 사진 목록을 건드리지 않는다
    const again = await run();
    assert.match(again.find((r) => r.why.startsWith('옛 사진 주소')).why, /이미 적용됨/);
  } finally {
    await db.close();
  }
});
