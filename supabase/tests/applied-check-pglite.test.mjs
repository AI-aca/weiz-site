/**
 * 운영 적용 점검 SQL(supabase/applied-check.sql) 시험 — 가짜 DB(PGlite)에서만 돌린다. 운영 DB 에는 접속하지 않는다.
 *   node --test supabase/tests/applied-check-pglite.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { BUNDLES, NOT_BUNDLE, OUT, apply, buildSql, newDb } from './applied-check-build.mjs';

const sql = readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n');
/** 넣은 차례를 아는 것 · 모르는 것(자동 삭제 빼고) */
const ON = BUNDLES.filter((b) => !b.loose).map((b) => b.id);
const OFF = BUNDLES.filter((b) => b.loose && b.record !== 'never').map((b) => b.id);
/** 저장소 기록에 적용됨으로 적힌 것 · 아닌 것 */
const RECORDED = BUNDLES.filter((b) => b.record === 'on').map((b) => b.id);
const NOT_YET = BUNDLES.filter((b) => b.record !== 'on').map((b) => b.id);
const idOf = (file) => file.replace(/\.sql$/, '');

async function check(db) {
  const { rows } = await db.query(sql);
  const list = rows.map((r) => ({ part: r['구분'], name: r['묶음'], what: r['파일 · 이름'], count: r['확인'], verdict: r['판정'], same: r['기록과'], text: r['없는 것 · 다른 것'] }));
  const bundles = list.filter((r) => r.part === '1 묶음');
  return { list, bundles, of: (id) => bundles.find((r) => r.what === `${id}.sql`), stray: (kind) => list.find((r) => r.part === '2 저장소에 없는 것' && r.what === kind), detail: list.filter((r) => r.part === '3 자세히') };
}
/** 모두 있음이 아닌 묶음 → { 묶음: 판정 } */
const notFull = (r) => Object.fromEntries(r.bundles.filter((b) => b.verdict !== '모두 있음').map((b) => [idOf(b.what), b.verdict]));
const NONE = { 'inquiries-retention': '없음' };

describe('운영 적용 점검 SQL', () => {
  let db;
  before(async () => {
    db = await newDb();
  });
  after(() => db?.close());
  /** 한 거래 안에서 묶음을 얹고 점검한 뒤 되돌린다 */
  const inDb = async (ids, then = '', path = '') => {
    await db.exec('begin');
    try {
      for (const id of ids) await apply(db, id);
      if (then) await db.exec(then);
      if (path) await db.exec(`set local search_path to ${path}`);
      return await check(db);
    } finally {
      await db.exec('rollback');
    }
  };

  test('파일이 지금 저장소의 SQL 로 만든 것과 같다(묶음을 고쳤으면 applied-check-build.mjs --write)', async () => {
    assert.ok((await buildSql()) === sql, 'applied-check.sql 이 묶음 SQL 과 어긋났습니다. node supabase/tests/applied-check-build.mjs --write 로 다시 만드세요.');
  });

  test('저장소의 SQL 파일은 모두 묶음 목록에 있거나 묶음이 아닌 것으로 적혀 있다', () => {
    const files = readdirSync(new URL('../', import.meta.url)).filter((f) => f.endsWith('.sql') && !NOT_BUNDLE.test(f));
    assert.deepEqual(files.sort(), BUNDLES.map((b) => b.file).sort());
  });

  test('읽기만 한다: 문장 하나 · 읽기 전용 거래에서 돌아간다', async () => {
    const body = sql.replace(/^--.*$/gm, '').trim();
    assert.match(body, /^with /);
    assert.equal(body.match(/;\s*$/gm).length, 1, '문장이 하나가 아닙니다(SQL Editor 는 마지막 결과만 보여 준다)');
    await db.exec('begin transaction read only');
    try {
      assert.equal((await check(db)).bundles.length, BUNDLES.length);
    } finally {
      await db.exec('rollback');
    }
  });

  test('빈 DB → 모두 없음', async () => {
    assert.deepEqual([...new Set((await inDb([])).bundles.map((b) => b.verdict))], ['없음']);
  });

  test('저장소 기록대로 → 적용한 것은 모두 있음 · 나머지는 없음 · 기록과 같음 · 저장소에 없는 것 0', async () => {
    const r = await inDb(RECORDED);
    assert.deepEqual(notFull(r), Object.fromEntries(NOT_YET.map((id) => [id, '없음'])));
    assert.equal(r.list[0].verdict, '기록과 모두 같음');
    assert.deepEqual(r.bundles.filter((b) => !b.same.startsWith('같음')), []);
    for (const k of ['정책', '함수', '트리거']) assert.equal(r.stray(k).count, '0', r.stray(k).text);
    // 한 화면: 전체 1줄 + 묶음 줄 + 저장소에 없는 것 3줄뿐
    assert.equal(r.list.length, BUNDLES.length + 4);
    assert.deepEqual(r.list.slice(1, BUNDLES.length + 1).map((x) => x.part), BUNDLES.map(() => '1 묶음'));
  });

  test('묶음을 모두 넣으면 → 모두 있음(넣는 차례를 바꿔도 · search_path 가 달라도)', async () => {
    assert.deepEqual(notFull(await inDb([...ON, ...OFF])), NONE);
    const [mc, ...rest] = OFF;
    assert.equal(mc, 'multi-center');
    const r = await inDb([...ON, mc, ...rest.reverse()], '', 'pg_catalog');
    assert.deepEqual(notFull(r), NONE);
    for (const k of ['정책', '함수', '트리거']) assert.equal(r.stray(k).count, '0', r.stray(k).text);
    assert.match((await inDb(ON)).of(mc).same, /★ 다름/, '기록(적용됨)과 다르다고 알려야 합니다');
  });

  describe('묶음 하나를 빼면 그 묶음만 없음', () => {
    // 뒤 묶음의 전제라 혼자 뺄 수 없는 것: 함께 뺄 묶음을 적는다
    const WITH = {
      schema: null,
      posts: null,
      'review-flow': null,
      'event-notice': null,
      'result-entries': ['role-names'],
      'ai-write': ['ai-extract', 'google-auth', 'multi-center', 'inquiry-admin-edit'],
      'google-auth': ['multi-center', 'inquiry-admin-edit'],
      'seats-export': ['inquiry-admin-edit'],
      'edit-requests': ['photo-guard-notice'],
    };
    // 다른 판정이 맞는 것과 까닭
    const OTHER = {
      // 대상 학년 ET 가 같은 함수를 통째로 다시 만들어, 빠졌는지 가릴 수 없고 빠져도 달라지는 것이 없다
      'event-notice-update': { 'event-notice-update': '모두 있음' },
      // 활동 기록 AL 은 그때 있는 표에만 트리거를 건다 — 표를 나중에 넣으면 AL 을 다시 돌려야 한다(docs/07)
      // 역할 이름 RN 이 바꾸는 함수 넷 중 셋은 다른 묶음 것이라 남는다
      'result-entries': { 'audit-logs': '일부만', 'role-names': '일부만' },
      'ai-write': { 'audit-logs': '일부만' },
    };
    for (const id of [...ON, ...OFF]) {
      if (WITH[id] === null) continue;
      test(id, async () => {
        const out = [id, ...(WITH[id] ?? [])];
        // 역할 이름 RN 은 앞 묶음 파일에 이미 합쳐져 있어 빼는 대신 되돌림 파일로 옛 모양을 만든다
        const r = await inDb(id === 'role-names' ? [...ON, ...OFF, 'role-names-revert'] : [...ON, ...OFF].filter((x) => !out.includes(x)));
        const want = { ...Object.fromEntries(out.map((x) => [x, '없음'])), ...OTHER[id], ...NONE };
        assert.deepEqual(notFull(r), Object.fromEntries(Object.entries(want).filter(([, v]) => v !== '모두 있음')), JSON.stringify(r.bundles.filter((b) => b.verdict === '일부만')));
      });
    }
  });

  test('되돌림 파일을 돌리면 다시 없음', async () => {
    for (const id of ['multi-center', 'center-closed-days', 'inquiry-admin-edit', 'honor-roster-guard', 'photo-guard-notice']) {
      const r = await inDb([...ON, id, `${id}-revert`]);
      assert.equal(r.of(id).verdict, '없음', `${id}: ${r.of(id).count} ${r.of(id).text}`);
    }
  });

  test('정책 하나가 옛 조건이면 → 그 묶음만 일부만, 이름과 지금 글 · 저장소 글을 보인다', async () => {
    const r = await inDb(ON, `drop policy "inq_manage_update" on public.inquiries;
      create policy "inq_manage_update" on public.inquiries for update using (can_manage(center_id));`);
    assert.equal(r.of('inquiries-delete').verdict, '일부만');
    assert.equal(r.of('inquiries-delete').count, '4/5');
    assert.match(r.of('inquiries-delete').text, /정책 inquiries\.inq_manage_update\(다름\)/);
    assert.deepEqual(Object.keys(notFull(r)).filter((x) => !OFF.includes(x)), ['inquiries-delete', 'inquiries-retention']);
    const d = r.detail.find((x) => x.what === '정책 inquiries.inq_manage_update');
    assert.match(d.text, /지금: .*using.*\n저장소: .*with check/);
  });

  test('앞 묶음이 만든 옛 정책 · 옛 함수 그대로면 "옛 판" · "남음"으로 가른다', async () => {
    const limits = await inDb(ON, `drop policy "ai_limits_read" on public.ai_limits;
      create policy "ai_limits_read" on public.ai_limits for select to authenticated using (exists (select 1 from public.admins a where a.id = auth.uid()));`);
    assert.match(limits.of('google-auth').text, /정책 ai_limits\.ai_limits_read\(옛 판\)/);
    assert.equal(limits.of('ai-write').verdict, '모두 있음');
    const left = await inDb(ON, 'create policy "inq_manage" on public.inquiries for all using (can_manage(center_id));');
    assert.match(left.of('inquiries-delete').text, /정책 inquiries\.inq_manage\(남음\)/);
    const names = await inDb([...ON, 'role-names-revert']);
    assert.equal(names.of('role-names').verdict, '없음');
    assert.equal(names.of('review-flow').verdict, '모두 있음');
  });

  test('작은 어긋남을 잡는다: 줄 단위 보안 끔 · 트리거 끔 · 방문자 권한 · 칸 · 함수 본문 · 보관함 공개', async () => {
    const cases = [
      ['alter table public.inquiries disable row level security', 'schema', /표 inquiries\(다름\)/],
      ['alter table public.posts disable trigger posts_guard', 'review-flow', /트리거 posts\.posts_guard\(다름\)/],
      ['grant select on public.audit_logs to anon', 'audit-logs', /표 권한 audit_logs\(다름\)/],
      ['grant select (capacity) on public.events to anon', null, null],
      ['alter table public.inquiries drop column hidden_by', 'inquiries-hide', /칸 inquiries\.hidden_by\(없음\)/],
      [`create or replace function public.is_owner() returns boolean language sql stable security definer set search_path = public as 'select true'`, 'google-auth', /함수 is_owner\(\)\(다름\)/],
      [`update storage.buckets set public = not public where id = 'media'`, 'storage-policies', /버킷 media\(다름\)/],
    ];
    for (const [change, id, want] of cases) {
      const r = await inDb(ON, change);
      if (id) {
        assert.equal(r.of(id).verdict, '일부만', change);
        assert.match(r.of(id).text, want, change);
      } else assert.match(r.stray('칸 권한')?.text ?? '', /events\.capacity/, change);
    }
  });

  test('운영에만 있는 정책 · 함수 · 트리거 · 표를 알려 준다', async () => {
    const r = await inDb(ON, `create policy "gajja_all" on public.inquiries for select using (true);
      create function public.gajja_fn() returns trigger language plpgsql as 'begin return new; end';
      create trigger gajja_trg before insert on public.posts for each row execute function public.gajja_fn();
      create trigger gajja_auth after insert on auth.users for each row execute function public.gajja_fn();
      create table public.gajja_table (id int primary key);`);
    assert.equal(r.stray('정책').text, 'inquiries.gajja_all');
    assert.equal(r.stray('함수').text, 'gajja_fn()');
    assert.equal(r.stray('트리거').text, 'auth.users.gajja_auth, posts.gajja_trg');
    assert.equal(r.stray('표').text, 'gajja_table');
    assert.equal(r.stray('칸'), undefined, '없는 표의 칸은 표 이름 하나로 갈음한다');
    assert.match(r.list[0].text, /정책 1 · 함수 1 · 트리거 2/);
    assert.match(r.detail.find((d) => d.what === '정책 inquiries.gajja_all').text, /using true/);
  });

  test('함수의 줄바꿈(CRLF) · 주석 · 들여쓰기만 다른 것은 다름으로 보지 않는다', async () => {
    const r = await inDb(ON, `do $do$ declare d text; begin
      select pg_get_functiondef('public.can_manage(text)'::regprocedure) into d;
      execute replace(replace(d, E'\\n', E'\\r\\n'), '$function$' || E'\\r\\n', '$function$' || E'\\r\\n  -- 가짜 주석\\r\\n');
      select prosrc into d from pg_proc where oid = 'public.can_manage(text)'::regprocedure;
      if d !~ E'\\r' or d !~ '가짜 주석' then raise exception '시험 준비가 틀렸습니다'; end if;
    end $do$`);
    assert.equal(r.of('google-auth').verdict, '모두 있음', r.of('google-auth').text);
  });

  test('넣는 차례: 여러 센터 MC 는 예약 고치기 IE 보다 먼저여야 한다(뒤에 넣으면 아무것도 바꾸지 않고 멈춤)', async () => {
    await assert.rejects(inDb([...ON, 'inquiry-admin-edit', 'multi-center']), /multi-center\.sql: 알려진 모양과 다릅니다: 함수 inquiries_entry_stamp/);
  });
});
