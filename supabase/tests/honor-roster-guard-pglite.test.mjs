/**
 * 묶음 HR(supabase/honor-roster-guard.sql · 되돌림 · 미리 보기 · 시험 SQL)를 실제 PostgreSQL(PGlite, PostgreSQL 17)에서 검증한다.
 * 대조 시험: 같은 표본 본문을 화면 검사(src/lib/admin/publish-check.ts — roster_name · roster_score)와 DB 판정(honor_roster_problems)에
 * 돌려, DB 가 막는 글은 화면도 막는다(화면에서 통과하는 글이 DB 에서 막히지 않는다)를 확인한다. 운영 DB 에는 접속하지 않는다.
 * 이름 · 학교는 모두 지어낸 [가짜].
 * 실행: node --test supabase/tests/honor-roster-guard-pglite.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { HONOR_CATEGORY, postCheckFields, publishCheck } from '../../src/lib/admin/publish-check.ts';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

// 운영에서 돌리는 시험 SQL 은 Supabase SQL 실행 계정이 바꿀 수 없는 설정(session_replication_role — 42501)을 쓰지 않는다(2026-12-19 운영 실행에서 멈춤).
// 트리거를 건너뛰어야 하면 그 트리거만 alter table … disable/enable trigger 로(이 거래 안에서만 — google-auth-test · ai-extract-test 와 같음).
test('묶음 HR 시험 SQL: 운영 실행 계정이 못 바꾸는 session_replication_role 을 쓰지 않는다', () => {
  const sql = read('supabase/tests/honor-roster-guard-test.sql').replace(/--[^\n]*/g, '');
  assert.doesNotMatch(sql, /session_replication_role/);
  assert.match(sql, /alter table public\.posts disable trigger posts_honor_roster_guard/);
  assert.match(sql, /alter table public\.posts enable trigger posts_honor_roster_guard/);
});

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

async function createBaseDb() {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  await db.exec(read('supabase/schema.sql'));
  await db.exec(read('supabase/result-entries.sql'));
  return db;
}

async function runTest(db, sql) {
  try {
    await db.exec(sql);
  } catch (e) {
    await db.exec('rollback');
    return String(e.message);
  }
  return '';
}

const T = (head, ...rows) => [head, head.replace(/[^|]+/g, ' --- '), ...rows].join('\n');
const R = (title, head, ...rows) => [`::: 명단: ${title}`, T(head, ...rows), ':::'].join('\n');
const NBSP = '\u00a0';
const IDEO = '\u3000';
const ZW = '\u200b';

/** 대조 표본: [본문, 화면 · DB 모두 막아야 하는가(true) | 화면만 막아도 됨(null) | 둘 다 통과(false)] */
const SAMPLES = [
  // 명단 블록
  [R('수학 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| 김민수 | 가짜중 | 중2 | 98 |'), true],
  [R('수학 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| 김O수 | 가짜중 | 중2 | 85 |'), true],
  [R('수학 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| 김O수 | 가짜중 | 중2 | 95점 |'), true],
  [R('수학 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| 김O수 | 가짜중 | 중2 |  |'), true],
  [R('수학 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| 김O수 | 가짜중 | 중2 | 101 |'), true],
  [R('수학 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| James | 가짜중 | 중2 | 95 |'), true],
  [R('수학 · 2명', '| 이름 | 학교 | 학년 | 점수 |', '| 김O수 | 가짜중 | 중2 | 95.5 |', '| JOOOO | 가짜고 | 고1 | 90 |'), false],
  [R('옛 명단 · 1명', '| 이름 | 학교 | 학년 |', '| 김O수 | 가짜중 | 중2 |'), false],
  [R('수학 · 1명', '| 이름 | 점수 |', '| 김○수 | 95 |'), null],
  [R('수학 · 1명', '| 이름 | 점수 |', '| 김o수 | 95 |'), null],
  [R('수학 · 1명', '| 이름 | 점수 |', '| 김민수2 | 95 |'), null],
  [R('수학 · 1명', '| 이름 | 점수 |', `| 김O수 | 95${NBSP} |`), false],
  [R('수학 · 1명', '| 이름 | 점수 |', `| 김O수 | ${IDEO}96 |`), false],
  [R('수학 · 1명', '| 이름 | 점수 |', `| 김${ZW}민수 | 95 |`), true],
  [R('수학 · 1명', '| 이름 | 점수 |', '| 김O수 | 89.99 |'), true],
  [R('수학 · 1명', '| 이름 | 점수 |', '| 김O수 | 95.555 |'), true],
  [R('수학 · 1명', '| 이름 | 점수 |', '| 김O수 | ９５ |'), null],
  [R('수학 · 1명', '| 이름 | 학교 | 학년 | 과목 | 점수 |', '| 김민수 | 가짜중 | 중2 | 수학 | 95 |'), null], // 5칸: 명단이 아니라 보통 표
  [`::: 명단: 수학\n${T('| 이름 | 점수 |', '| 김민수 | 95 |')}`, true], // 닫는 줄 없음: 보통 표 — 화면 · DB 모두 이름 머리 칸 표로 막는다(고침 5차, 안전망이 보지 않던 꼴)
  [`::: 명단\n${T('| 이름 | 점수 |', '| 김민수 | 95 |')}`, true], // 쌍점 없는 여는 줄 + 닫는 줄 없음
  [`::: 명단\u180e: 수학\n${T('| 이름 | 점수 |', '| 김민수 | 85 |')}`, true], // 안전망 꼴 + 닫는 줄 없음: 보통 표로 본다
  [`::: 명단\n${T('| 이름 | 점수 |', '| 김O수 | 95 |')}\n:::`, false], // 쌍점 없는 여는 줄 + 닫는 줄: 화면은 보통 표 · DB 는 안전망(느슨)
  [`::: 명단:\n${T('| 이름 | 점수 |', '| 김O수 | 95 |')}\n:::`, false],
  [R('수학 · 1명', '| 이름 | 점수 |', '| 김\\|민수 | 95 |'), null],
  // 본문 표
  [T('| 이름 | 학교 | 점수 |', '| 김민수 | 가짜중 | 95 |'), true],
  [T('| 성명 | 성적 |', '| 김O수 | 85 |'), true],
  [T('| 순번 | 성함 | 점수 |', '| 1 | 박서연 | 95 |'), true],
  [T('| 학생 이름 | 학교명 | 내신 점수 |', '| 김O수 | 가짜중 | 구십 |'), true],
  [T('| 이름 | 학교 | 점수 |', '| 김O수 | 가짜중 | 95 |', '| 남OO수 | 가짜고 | 100 |'), false],
  [T('| 이름 | 등급 |', '| 김O수 | 1 |'), false],
  [T('| 학교 | 인원 |', '| 가짜중 | 3 |'), false],
  [T('| 이름 | 특이사항 |', '| 김민수 | 없음 |'), null],
  [T('| 이름 | 점수 |', '| **김민수** | 95 |'), null],
  [T('| 이름 | 점수 |', '| [김민수](https://example.com) | 95 |'), null],
  [T('| **이름** | 점수 |', '| 김민수 | 95 |'), null],
  [T(`| 학생${IDEO}이름 | 점수 |`, '| 김민수 | 95 |'), null],
  [T('| 김민수 | 가짜중 | 2 | 85 |'), null],
  ['| 김민수 | 가짜중 | 2 | 95 |\n| 이O진 | 가짜중 | 2 | 85 |', null],
  ['- 김민수 가짜중 수학 98', null],
  ['올해 수학 평균 96점', false],
  [T('| 구분 | 학교 | 점수 |', '| 김민수 | 가짜중 | 95 |'), null],
  [`${T('| 이름 | 점수 |', '| 김O수 | 95 |')}\n| 김민수 | 85 |`, true], // 표에 이어진 | 줄은 표의 줄
  [`[가짜] 소개\r\n\r\n${R('수학 · 1명', '| 이름 | 점수 |', '| 김민수 | 95 |').replace(/\n/g, '\r\n')}`, true],
  // 명단 여는 줄 제목이 기호로 시작 · 점수 머리 칸이 "성적" · "내신 점수"(독립 채점 271 막는 문제 2 — 옛 DB 규칙은 보통 표로 보아 막았다)
  [R('[2학기] 수학', '| 이름 | 학교 | 성적 |', '| 김O수 | 가짜중 | 85 |'), false],
  [R('★ 수학', '| 이름 | 내신 점수 |', '| 김O수 | A |'), false],
  [R('(가)', '| 이름 | 학교 | 학년 | 성적 |', '| 김O수 | 가짜중 | 중2 | 85 |'), false],
  [R(`${IDEO}[2학기] 수학`, '| 이름 | 성적 |', '| 김O수 | 85 |'), false],
  [`::: 명단\u180e: 수학\n${T('| 이름 | 성적 |', '| 김O수 | 85 |')}\n:::`, false], // 화면은 서식 문자를 지워 명단으로 본다 · DB 는 안전망(보이지 않는 글자를 지우면 여는 줄 규칙과 맞음)
  // 채점 271 권고 2: 화면이 명단으로 보지 않는 ::: 줄 + 실명 표 + 닫는 줄 — DB 도 본문 표 규칙으로 막는다(옛 안전망은 건너뜀)
  [R('', '| 이름 | 점수 |', '| 김민수 | 95 |').replace('::: 명단: ', '::: 명단 안내'), true],
  [R('', '| 이름 | 점수 |', '| 김민수 | 95 |').replace('::: 명단: ', '::: 명단'), true],
  [R('', '| 이름 | 점수 |', '| 김민수 | 95 |').replace('::: 명단: ', ':::명단 목록'), true],
  [R('', '| 이름 | 학교 | 학년 | 과목 | 점수 |', '| 김민수 | 가짜중 | 중2 | 수학 | 95 |').replace('::: 명단: ', '::: 명단\u180e: 수학'), null], // 5칸: 화면도 보통 표
  // 안전망 그대로: 보이지 않는 글자 하나 차이 + 실명 명단 + 닫는 줄 — 화면은 명단으로 보아 막고 DB 는 지나감(느슨)
  [R('', '| 이름 | 점수 |', '| 김민수 | 95 |').replace('::: 명단: ', '::: 명단\u180e: 수학'), null],
  [R('', '| 이름 | 점수 |', '| 김민수 | 95 |').replace('::: 명단: ', '::: 명\u200b단: 수학'), null],
  [`:::${NBSP}명단${IDEO}펼침${NBSP}:${IDEO}<수학>\n${T('| 이름 | 성적 |', '| 김O수 | 85 |')}\n:::`, false],
  [R('[2학기] 수학', '| 이름 | 성적 |', '| 김민수 | 95 |'), true],
  [R('★ 수학', '| 이름 | 점수 |', '| 김O수 | 85 |'), true],
  ['', false],
];

/** 화면 검사가 막는가(명단 이름 · 점수 줄) */
const screenBlocks = (body) => publishCheck(postCheckFields({ title: '[가짜] 우수자', summary: null, body, category: HONOR_CATEGORY })).some((x) => x.kind === 'roster_name' || x.kind === 'roster_score');

test('묶음 HR: 적용 전 시험 실패(헛시험 아님) · 적용 · 재실행 뒤 mismatches=0 · 대조 시험 · 미리 보기 · 되돌림', { timeout: 240_000 }, async () => {
  const db = await createBaseDb();
  try {
    const applySql = read('supabase/honor-roster-guard.sql');
    const revertSql = read('supabase/honor-roster-guard-revert.sql');
    const auditSql = read('supabase/honor-roster-guard-audit.sql');
    const testSql = read('supabase/tests/honor-roster-guard-test.sql');

    // 1) 적용 전에는 시험 SQL 이 실패해야 한다
    assert.doesNotMatch(await runTest(db, testSql), /^HONOR_ROSTER_TEST total=\d+ mismatches=0$/);

    // 2) 적용 1회 + 다시 실행 1회
    await db.exec(applySql);
    await db.exec(applySql);
    assert.match(await runTest(db, testSql), /^HONOR_ROSTER_TEST total=17 mismatches=0$/);

    // 3) 대조: DB 가 막으면 화면도 막는다. 표본의 기대(true · false)와 두 쪽이 맞는다
    for (const [body, want] of SAMPLES) {
      const { rows } = await db.query('select public.honor_roster_problems($1) as p', [body]);
      const dbBlocks = rows[0].p.length > 0;
      const screen = screenBlocks(body);
      assert.ok(!dbBlocks || screen, `DB 만 막습니다(화면은 통과): ${JSON.stringify(body)} → ${rows[0].p.join(', ')}`);
      if (want === true) assert.ok(dbBlocks && screen, `둘 다 막아야 합니다: ${JSON.stringify(body)} (DB ${dbBlocks} · 화면 ${screen})`);
      if (want === false) assert.ok(!dbBlocks && !screen, `둘 다 통과해야 합니다: ${JSON.stringify(body)} (DB ${dbBlocks} · 화면 ${screen})`);
      if (dbBlocks) assert.ok(!rows[0].p.join(' ').match(/김민수|박서연|James/), '자리에 이름 글자를 적었습니다');
    }

    // 3-1) 여는 줄 × 표 × 닫는 줄 조합(권고 2): DB 만 막는 꼴이 없다(화면에서 통과하는 글은 DB 에서도 통과)
    const OPENERS = ['::: 명단: 수학', '::: 명단 펼침: 수학', '::: 명단:', '::: 명단', '::: 명단 안내', ':::명단 목록', '::: 명단\u180e: 수학', '::: 명\u200b단: 수학',
      '::: 명단:\u00ad[2학기]', `:::${NBSP}명단${IDEO}:${IDEO}★`, '::: 명단 펼침:', '::: 명단펼침: 수학', '::: 명 단: 수학', ':::  명단 :  수학', '\u200b::: 명단: 수학', '::: 명단: 수학 \u2028 끝'];
    const HEADS = ['| 이름 | 점수 |', '| 이름 | 학교 | 학년 | 점수 |', '| 이름 | 성적 |', '| 성명 | 학교 | 학년 | 과목 | 점수 |', '| 학교 | 점수 |'];
    const ROWS = ['김민수 | 95', '김O수 | 85', '김O수 | 95', '김민수 | 85', 'JOOOO | A'];
    let combos = 0;
    for (const o of OPENERS) for (const hd of HEADS) for (const rw of ROWS) for (const close of [true, false]) {
      const cols = hd.split('|').length - 2;
      const cells = rw.split(' | ');
      const row = `| ${[cells[0], ...Array(Math.max(0, cols - 2)).fill('가짜중'), cells[1]].slice(0, cols).join(' | ')} |`;
      const body = [o, T(hd, row), ...(close ? [':::'] : [])].join('\n');
      const { rows } = await db.query('select public.honor_roster_problems($1) as p', [body]);
      combos += 1;
      assert.ok(!(rows[0].p.length > 0) || screenBlocks(body), `DB 만 막습니다(화면은 통과): ${JSON.stringify(body)} → ${rows[0].p.join(', ')}`);
    }
    assert.equal(combos, 800);

    // 4) 미리 보기: 함수 본문이 적용 파일과 같고(이름 앞만 pg_temp), 걸린 글만 보인다 · 끝은 rollback(임시 함수 없음)
    const fnPart = (sql, schema) => sql.slice(sql.indexOf(`create or replace function ${schema}.honor_roster_trim`), sql.indexOf(schema === 'public' ? 'create or replace function public.posts_honor_roster_guard' : '-- 결과 1')).trim();
    assert.equal(fnPart(auditSql, 'pg_temp'), fnPart(applySql, 'public').replaceAll('public.honor_roster_', 'pg_temp.honor_roster_'), '미리 보기의 함수 본문이 적용 파일과 다릅니다');
    assert.doesNotMatch(auditSql.replace(/--.*$/gm, ''), /\b(insert|update|delete|alter|drop|truncate|commit)\b/i, '미리 보기에 쓰기 문장이 있습니다');
    await db.exec(`
      set session_replication_role = replica;
      insert into public.posts (type, center_id, category, title, body, status, consent_confirmed) values
        ('story', 'songdo', '내신 우수자', '[가짜] 옛 공개 글', $b$${SAMPLES[0][0]}$b$, 'published', true),
        ('story', 'songdo', '내신 우수자', '[가짜] 바른 글', $b$${SAMPLES[6][0]}$b$, 'published', true),
        ('story', 'songdo', '센터 이모저모', '[가짜] 다른 분류', $b$${SAMPLES[0][0]}$b$, 'published', false);
      set session_replication_role = origin;
    `);
    const results = await db.exec(auditSql);
    const tables = results.filter((r) => r.fields?.length);
    assert.equal(tables.length, 2, '미리 보기 결과가 두 개가 아닙니다');
    assert.deepEqual(tables[0].rows.map((r) => [r['상태'], Number(r['내신_우수자_글']), Number(r['걸린_글'])]), [['published', 2, 1]]);
    assert.equal(tables[1].rows.length, 1);
    assert.equal(tables[1].rows[0]['자리'], '명단 1번째 1째 줄 이름');
    const temp = await db.query(`select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname like 'pg_temp%' and p.proname like 'honor_roster_%'`);
    assert.equal(temp.rows[0].n, 0, '미리 보기 뒤 임시 함수가 남았습니다');

    // 5) 되돌림 1회 + 다시 실행 1회 → 트리거 · 함수 없음, 실명 명단 공개가 다시 들어간다(되돌린 DB = 적용 전)
    await db.exec(revertSql);
    await db.exec(revertSql);
    const left = await db.query(`select count(*)::int as n from pg_proc where proname like 'honor_roster_%' or proname = 'posts_honor_roster_guard'`);
    assert.equal(left.rows[0].n, 0);
    await db.exec(`insert into public.posts (type, center_id, category, title, body, status, consent_confirmed) values ('story', 'songdo', '내신 우수자', '[가짜] 되돌린 뒤', $b$${SAMPLES[0][0]}$b$, 'published', true)`);

    // 5-1) 실행 권한(고침 4차 나): anon · authenticated 는 함수를 직접 부르지 못한다. authenticated 로 글을 저장해도 트리거는 돈다(23514 — 42501 아님)
    await db.exec(applySql);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query("select public.honor_roster_problems('x')"), (e) => e.code === '42501', `${role} 가 판정 함수를 부릅니다`);
      await db.exec('reset role');
    }
    await db.exec('create role hr_probe bypassrls; grant authenticated to hr_probe; grant insert, select on public.posts to hr_probe; grant usage, select on all sequences in schema public to hr_probe;');
    await db.exec('set role hr_probe');
    try {
      const ins = (body) => db.query("insert into public.posts (type, center_id, category, title, body, status, consent_confirmed) values ('story', 'songdo', '내신 우수자', '[가짜] 권한', $1, 'published', true)", [body]);
      await assert.rejects(ins(SAMPLES[0][0]), (e) => e.code === '23514', 'authenticated 저장에서 트리거가 23514 로 막지 않습니다');
      await ins(SAMPLES[6][0]);
    } finally {
      await db.exec('reset role');
    }
    await db.exec(revertSql);

    // 6) 되돌림 뒤 다시 적용해도 통과
    await db.exec(applySql);
    assert.match(await runTest(db, testSql), /^HONOR_ROSTER_TEST total=17 mismatches=0$/);
  } finally {
    await db.close();
  }
});
