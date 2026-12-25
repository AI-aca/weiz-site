/**
 * 공개 직전 샘플 정리(supabase/launch-clean-list.sql · launch-clean-delete.sql)를 실제 PostgreSQL(PGlite)에서 가짜 자료로 검증한다.
 * 운영 DB 에는 접속하지 않는다. 파일을 글자 그대로 돌리고, 사람이 고치는 칸(v_mode · v_expect_* · v_list · v_bookings)만 바꿔 넣는다.
 * 실행: node --test supabase/tests/launch-clean-pglite.test.mjs
 */
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const LIST = read('supabase/launch-clean-list.sql');
const DELETE = read('supabase/launch-clean-delete.sql');
const RESTORE = existsSync(new URL('../launch-clean-restore.sql', import.meta.url)) ? read('supabase/launch-clean-restore.sql') : '';
const restore = (mode = '되돌리기', only = {}) => RESTORE.replace(`v_mode constant text  := '연습';`, `v_mode constant text  := '${mode}';`).replace(`v_only constant jsonb := '{}';`, `v_only constant jsonb := '${JSON.stringify(only)}';`);

const SUPABASE_STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role supabase_admin nologin;
create schema auth;
create table auth.users (id uuid primary key, email text, aud text, role text, email_confirmed_at timestamptz, banned_until timestamptz,
  raw_user_meta_data jsonb, raw_app_meta_data jsonb, created_at timestamptz default now(), updated_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', ''), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create schema if not exists extensions;
`;
/** 운영 DB 에 적용된 묶음 */
const LIVE = ['schema', 'result-entries', 'ai-write', 'events-target', 'edit-requests', 'inquiries-hide', 'seats-export', 'media-referenced'];
/** 아직 적용되지 않은 묶음 — 공개 날까지 적용될 수 있어 함께도 본다 */
const LATER = ['whub-ingest', 'photo-guard-notice', 'center-closed-days'];

const EV = (n) => `00000000-0000-4000-8000-0000000000${n}`;
const BK = (n) => `00000000-0000-4000-9000-0000000000${n}`;
const MEDIA = 'https://fake.supabase.co/storage/v1/object/public/media/';

async function createDb(later) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const f of [...LIVE, ...(later ? LATER : [])]) await db.exec(read(`supabase/${f}.sql`));
  // 사진 관문은 화면에서 넣을 때의 일이라 가짜 자료를 넣는 동안만 트리거를 쉬게 한다
  await db.exec(`
    set session_replication_role = replica;
    insert into public.events (id, center_id, title, event_at, status, is_visible) values
      ('${EV(11)}', 'songdo', '[가짜] 송도 설명회', '2027-01-10 14:00+09', 'published', true),
      ('${EV(12)}', null, '[가짜] 통합 간담회', '2027-01-20 14:00+09', 'draft', false);
    insert into public.posts (id, type, center_id, category, title, body, status, published_at, template, event_id, cover_url, images, attachments, created_at) overriding system value values
      (1, 'notice', 'songdo', null, '[가짜] 공지', '글\n![그림](${MEDIA}songdo/posts/2026/body.webp)\n끝', 'published', now(), null, null, null, '[]', '[]', '2026-12-01 03:00+09'),
      (2, 'story', 'songdo', '수업 이야기', '[가짜] 이야기', '글', 'draft', null, null, null, '${MEDIA}songdo/posts/2026/cover.webp',
        '[{"url":"${MEDIA}songdo/posts/2026/a.webp","thumb":"${MEDIA}songdo/posts/2026/a-s.webp"}]', '[{"url":"${MEDIA}songdo/posts/2026/f.pdf?download=1","name":"[가짜].pdf"}]', '2026-12-02 03:00+09'),
      (3, 'admission', null, '입시 뉴스', '[가짜] 입시', '글', 'pending', null, null, null, null, '[]', '[]', '2026-12-03 03:00+09'),
      (4, 'notice', 'songdo', null, '[가짜] 송도 설명회 안내', '글', 'published', now(), 'event_notice', '${EV(11)}', null, '[]', '[]', '2026-12-04 03:00+09'),
      (5, 'notice', null, null, '[가짜] 통합 간담회 안내', '글', 'draft', null, 'event_notice', '${EV(12)}', null, '[]', '[]', '2026-12-05 03:00+09');
    insert into public.post_views (post_id, views) values (1, 7), (4, 3);
    insert into public.post_edit_requests (post_id, post_values) values (1, '{"cover_url":"${MEDIA}songdo/posts/2026/new.webp"}');
    insert into public.post_sources (post_id) values (2);
    insert into public.inquiries (id, center_id, kind, event_id, student_name, parent_phone, privacy_agreed) values
      ('${BK(21)}', 'songdo', 'event', '${EV(11)}', '가짜학생', '010-0000-0000', true),
      ('${BK(22)}', 'songdo', 'test', null, '남길학생', '010-0000-0001', true);
    insert into public.results (center_id, year, category, count) values ('songdo', 2026, '[가짜] 과학고', 2);
    insert into public.ai_runs (user_id, user_role, center_id, post_id, template, model, prompt_version, mode) values ('${EV(99)}', 'owner', 'songdo', 1, 'x', 'fake', '1', 'fake');
    insert into public.audit_logs (category, action, target_type, target_id, actor_name, actor_role, summary) values ('post', 'post.create', 'posts', '1', '[가짜]', 'owner', '[가짜] 글 추가');
    ${later ? `insert into public.whub_ingest_logs (idempotency_key, kind, center_id, payload_sha256, status, post_id, finished_at) values ('k', 'exam_honors', 'songdo', repeat('a', 64), 'succeeded', 2, now());` : ''}
    set session_replication_role = origin;`);
  return db;
}

const without = (o, key) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
const list = async (db) => (await db.query(LIST)).rows;
const paste = (rows) => rows.filter((r) => r['구분'] === '6 붙여넣을 값').map((r) => JSON.parse(r['제목']));
/** 사람이 고치는 칸만 바꾼 지우기 파일 */
function fill({ mode = '지우기', posts, events, bookings, list: l, books }) {
  const put = (sql, from, to) => {
    assert.equal(sql.split(from).length, 2, `고칠 칸이 한 번 있어야 한다: ${from}`);
    return sql.replace(from, () => to);
  };
  let sql = DELETE;
  sql = put(sql, `v_mode            constant text  := '연습';`, `v_mode            constant text  := ${mode === null ? 'null' : `'${mode}'`};`);
  sql = put(sql, 'v_expect_posts    constant int   := null;', `v_expect_posts    constant int   := ${posts};`);
  sql = put(sql, 'v_expect_events   constant int   := null;', `v_expect_events   constant int   := ${events};`);
  sql = put(sql, 'v_expect_bookings constant int   := null;', `v_expect_bookings constant int   := ${bookings};`);
  sql = put(sql, `'{"글": {}, "일정": {}}'`, `'${JSON.stringify(l)}'`);
  return put(sql, `v_bookings        constant jsonb := '{}'`, `v_bookings        constant jsonb := '${JSON.stringify(books)}'`);
}
async function fails(db, sql) {
  try {
    await db.exec(sql);
  } catch (e) {
    await db.exec('rollback').catch(() => {});
    return String(e.message);
  }
  return '(예외 없음)';
}
const TABLES = ['posts', 'events', 'inquiries', 'post_views', 'post_edit_requests', 'post_sources', 'results', 'centers', 'ai_runs', 'audit_logs'];
async function dump(db) {
  const out = {};
  for (const t of TABLES) out[t] = (await db.query(`select to_jsonb(x) as r from public.${t} x order by to_jsonb(x)::text`)).rows.map((x) => x.r);
  return out;
}

for (const later of [false, true]) {
  describe(later ? '아직 적용하지 않은 묶음까지 있는 DB' : '운영 DB 와 같은 묶음', () => {
    let db;
    let base;
    let rows;
    let L;
    let B;
    before(async () => {
      db = await createDb(later);
      base = await dump(db);
      rows = await list(db);
      [L, B] = paste(rows);
    });
    after(() => db.close());
    const full = (o = {}) => fill({ posts: 5, events: 2, bookings: 1, list: L, books: B, ...o });
    const stops = async (o, message, prep) => {
      if (prep) await db.exec(prep);
      const was = await dump(db);
      assert.match(await fails(db, typeof o === 'string' ? o : full(o)), message);
      assert.deepEqual(await dump(db), was, '멈추면 아무것도 바뀌지 않는다');
    };

    test('목록: 글(임시저장 포함) · 일정 · 묶인 예약 · 파일 경로 · 남는 기록을 보여 주고 아무것도 바꾸지 않는다', async () => {
      const of = (k) => rows.filter((r) => r['구분'].startsWith(k));
      assert.deepEqual(of('0').map((r) => [r['종류'], r['번호']]), [['글', '5'], ['일정', '2'], ['일정에 묶인 예약', '1'], ['사진 · 첨부 파일', '6']]);
      assert.equal(of('0')[0]['제목'], '공개 2 · 확인 대기 1 · 임시저장 2');
      assert.deepEqual(of('1').map((r) => [r['센터'], r['종류'], r['번호'], r['제목'], r['상태'], r['만든 날']]), [
        ['송도센터', '공지', '1', '[가짜] 공지', '공개', '2026-12-01'],
        ['송도센터', '센터 이야기 · 수업 이야기', '2', '[가짜] 이야기', '임시저장', '2026-12-02'],
        ['통합', '입시정보 · 입시 뉴스', '3', '[가짜] 입시', '확인 대기', '2026-12-03'],
        ['송도센터', '공지', '4', '[가짜] 송도 설명회 안내', '공개', '2026-12-04'],
        ['통합', '공지', '5', '[가짜] 통합 간담회 안내', '임시저장', '2026-12-05'],
      ]);
      assert.deepEqual(of('1').slice(0, 2).map((r) => r['딸린 것']), ['조회 7 · 수정 요청(요청 중) · 파일 1', '원본 자료 · 파일 4']);
      assert.deepEqual(of('2').map((r) => [r['센터'], r['번호'], r['상태'], r['만든 날'], r['딸린 것']]), [
        ['송도센터', EV(11), '공개', '2026-12-04', '일시 2027-01-10 14:00 · 안내 글 4 · 예약 1'],
        ['통합', EV(12), '임시저장', '2026-12-05', '일시 2027-01-20 14:00 · 안내 글 5'],
      ]);
      assert.deepEqual(of('3').map((r) => [r['번호'], r['제목'], r['상태']]), [[BK(21), '가○○ — [가짜] 송도 설명회', '새 예약']]);
      assert.deepEqual(of('4').map((r) => r['제목']).sort(), ['a-s.webp', 'a.webp', 'body.webp', 'cover.webp', 'f.pdf', 'new.webp'].map((f) => `songdo/posts/2026/${f}`));
      assert.deepEqual(of('5').map((r) => [r['종류'], r['번호']]), [['AI 기록', '1'], ...(later ? [['W-HUB 수신 기록', '1']] : [])]);
      assert.doesNotMatch(JSON.stringify(rows), /010-|가짜학생|남길학생/, '이름 전체 · 연락처는 보이지 않는다');
      assert.deepEqual(await dump(db), base);
      await db.exec(`begin read only; ${LIST} commit;`);
    });

    test('고치지 않은 파일 · 수가 다름 · 빠진 예약 · 짝이 하나만 · 일정에 묶이지 않은 예약 · 모양이 다르면 멈춘다', async () => {
      await stops(DELETE, /지울 수\(.*를 적지 않아 멈췄습니다/);
      await stops({ posts: 4 }, /기대한 수와 다릅니다\. 글 5\(적은 수 4\)/);
      await stops({ books: {}, bookings: 0 }, /묶인 예약 1건이 v_bookings 에 없습니다/);
      await stops({ list: { ...L, 글: without(L['글'], '5') }, posts: 4 }, /하나만 적혀 있습니다\. 글 번호: 5/);
      await stops({ list: { ...L, 일정: without(L['일정'], EV(12)) }, events: 1 }, /하나만 적혀 있습니다\. 글 번호: 5/);
      // 지문이 맞아도 일정에 묶이지 않은 예약(실제 예약)은 받지 않는다
      const real = (await db.query(`select md5(concat_ws('|', i.id, i.status, i.student_name, extract(epoch from i.created_at))) as fp from public.inquiries i where i.id = '${BK(22)}'`)).rows[0].fp;
      await stops({ books: { ...B, [BK(22)]: real }, bookings: 2 }, /묶이지 않았거나 .*예약이 있습니다/);
      await stops({ list: { 글: L['글'] } }, /모양이 목록 파일이 준 값과 다릅니다/);
    });

    test('연습: 지우기 전 · 후 줄 수를 알리고 모두 되돌린다', async () => {
      await stops({ mode: '연습' }, /^연습 끝 — 모두 되돌렸습니다[\s\S]*posts 5 → 0[\s\S]*results 1 → 1/);
    });

    test('정확히 지우기 라고 적지 않으면 null · 빈 값 · 모르는 값 모두 연습이 된다', async () => {
      for (const mode of [null, '', ' ', '지워', '지우기 ', ' 지우기', '삭제', 'delete']) await stops({ mode }, /^연습 끝 — 모두 되돌렸습니다/);
    });

    test('숨긴 예약도 목록 · 건수에 나오고 숨긴 예약이라고 적힌다', async () => {
      await db.exec(`update public.inquiries set hidden_at = now() where id = '${BK(21)}'`);
      const now = await list(db);
      const of = (k) => now.filter((r) => r['구분'].startsWith(k));
      assert.deepEqual([of('0')[2]['번호'], of('0')[2]['제목']], ['1', '숨긴 예약 1건 포함 · 일정에 묶이지 않은 예약 1건은 목록에 없다(지우지 않음)']);
      assert.match(of('2')[0]['딸린 것'], /예약 1\(숨긴 예약 1\)$/);
      assert.deepEqual(of('3').map((r) => [r['번호'], r['딸린 것']]), [[BK(21), '일정 00000000 · 숨긴 예약']]);
      await db.exec(`update public.inquiries set hidden_at = null where id = '${BK(21)}'`);
      assert.doesNotMatch((await list(db)).find((r) => r['구분'].startsWith('3'))['딸린 것'], /숨긴/);
    });

    test('지우지 않을 줄이 바뀌면 되돌린다: 글을 지울 때 합격 실적을 건드리는 트리거를 심어 본다', async () => {
      await db.exec(`create function public._bad() returns trigger language plpgsql as $$ begin update public.results set count = count + 1; return null; end $$;
        create trigger zz_bad after delete on public.posts for each statement execute function public._bad();`);
      await stops({}, /지우지 않을 줄이 바뀌어 되돌립니다\. 표: results/);
      await db.exec('drop trigger zz_bad on public.posts; drop function public._bad();');
    });

    test('트리거가 지우기를 막아 줄 수가 모자라면 되돌린다', async () => {
      await db.exec(`create function public._skip() returns trigger language plpgsql as $$ begin return case when old.id = 3 then null else old end; end $$;
        create trigger zz_skip before delete on public.posts for each row execute function public._skip();`);
      await stops({}, /지운 글 수가 다릅니다: 4\(기대 5\)/);
      await db.exec('drop trigger zz_skip on public.posts; drop function public._skip();');
    });

    test('목록을 뽑은 뒤 고친 글 · 일정이 있거나 상태가 바뀐 예약이 있으면 멈춘다', async () => {
      await stops({}, /바뀌거나 없어진 글이 있습니다: 3\./, `update public.posts set title = '[가짜] 고친 제목' where id = 3`);
      [L, B] = paste(await list(db));
      await stops({}, /바뀌거나 없어진 일정이 있습니다: .*12\./, `update public.events set title = '[가짜] 고친 일정' where id = '${EV(12)}'`);
      [L, B] = paste(await list(db));
      await stops({}, /묶이지 않았거나 목록을 뽑은 뒤 바뀐 예약이 있습니다/, `update public.inquiries set status = 'contacted' where id = '${BK(21)}'`);
      [L, B] = paste(await list(db));
    });

    test('되돌리기: 모두 지운 뒤 떠 둔 것으로 글 · 일정 · 예약 · 딸린 것이 번호 · 시각까지 처음과 같다(트리거 · 활동 기록도 그대로)', async () => {
      const triggers = async () => (await db.query(`select tgrelid::regclass::text as t, tgname, tgenabled from pg_trigger where not tgisinternal order by 1, 2`)).rows;
      const links = async () => (later ? (await db.query('select id, post_id from public.whub_ingest_logs order by id')).rows : []);
      const was = [await dump(db), await triggers(), await links()];
      assert.ok(RESTORE.includes('launch_backup.rows'), '되돌리기 파일이 있어야 한다');
      assert.match(await fails(db, restore()), /떠 둔 것이 없습니다/);
      await db.exec(full());
      assert.deepEqual((await dump(db)).posts, []);
      const mid = await dump(db);
      assert.match(await fails(db, restore('연습')), /^연습 끝 — 바뀐 것은 없습니다[^]*posts 떠 둔 줄 5 · 다시 넣을 줄 5/);
      assert.deepEqual(await dump(db), mid);
      // 방문자 · 관리자 · 서버 함수는 떠 둔 것을 읽지 못한다(시험 예약의 이름 · 연락처)
      for (const role of ['anon', 'authenticated', 'service_role']) assert.match(await fails(db, `begin; set local role ${role}; select * from launch_backup.rows; commit;`), /permission denied/, role);
      // 짝 가운데 하나만 적으면 멈춘다
      assert.match(await fails(db, restore('되돌리기', { events: [EV(11)] })), /짝 안내 글을 적지 않았습니다/);
      assert.match(await fails(db, restore('되돌리기', { posts: ['4'] })), /foreign key|외래/);
      assert.match(await fails(db, restore('되돌리기', { post: ['4'] })), /모르는 표 이름/);
      assert.deepEqual(await dump(db), mid);
      // 일부만: 글 하나와 딸린 조회수 · 수정 요청
      await db.exec(restore('되돌리기', { posts: ['1'] }));
      const part = await dump(db);
      assert.deepEqual([part.posts.map((p) => p.id), part.post_views.length, part.post_edit_requests.length, part.events.length], [[1], 1, 1, 0]);
      const r = await db.exec(restore());
      assert.deepEqual(r.at(-1).rows.slice(0, 3).map((x) => [x['표'], Number(x['떠 둔 줄']), Number(x['다시 넣은 줄'])]), [['events', 2, 2], ['posts', 5, 4], ['inquiries', 1, 1]]);
      assert.deepEqual([await dump(db), await triggers(), await links()], was);
      await db.exec(restore()); // 두 번 돌려도 그대로
      assert.deepEqual([await dump(db), await triggers(), await links()], was);
      await db.exec('drop schema launch_backup cascade');
    });

    test('목록에서 뺀 글과 목록을 뽑은 뒤 올라온 글 · 일정에 묶이지 않은 예약 · 나머지 표는 그대로 남는다', async () => {
      await db.exec(`insert into public.posts (id, type, center_id, title, body, status) overriding system value values (6, 'notice', 'songdo', '[가짜] 진짜 첫 글', '글', 'draft')`);
      const was = await dump(db);
      const r = await db.exec(full({ list: { ...L, 글: without(L['글'], '3') }, posts: 4 }));
      const result = Object.fromEntries(r.at(-1).rows.map((x) => [x['표'], [x['지우기 전'], x['지운 수'], x['지운 뒤']].map(Number)]));
      assert.deepEqual(['posts', 'events', 'inquiries', 'post_views', 'post_edit_requests', 'post_sources', 'results', 'centers'].map((t) => result[t]),
        [[6, 4, 2], [2, 2, 0], [2, 1, 1], [2, 2, 0], [1, 1, 0], [1, 1, 0], [1, 0, 1], [5, 0, 5]]);
      const now = await dump(db);
      assert.deepEqual(now.posts, was.posts.filter((p) => p.id === 3 || p.id === 6));
      assert.deepEqual(now.inquiries, was.inquiries.filter((i) => i.id === BK(22)));
      for (const t of ['results', 'centers', 'ai_runs', 'audit_logs']) assert.deepEqual(now[t], was[t], t);
      if (later) assert.deepEqual((await db.query('select status, post_id from public.whub_ingest_logs')).rows, [{ status: 'succeeded', post_id: null }]);
    });

    test('모두 지운 뒤에도 목록이 열리고 0 을 보인다', async () => {
      const [l, b] = paste(await list(db));
      await db.exec(fill({ posts: 2, events: 0, bookings: 0, list: l, books: b }));
      const again = await list(db);
      assert.deepEqual(again.filter((r) => r['구분'] === '0 합계').map((r) => r['번호']), ['0', '0', '0', '0']);
      assert.deepEqual(paste(again), [{ 글: {}, 일정: {} }, {}]);
    });
  });
}

test('예행연습 스크립트의 DB 걸음이 지금 적용 기록(applied-check-build.mjs)으로 끝까지 간다', () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/launch-rehearsal.mjs', import.meta.url)), '--db'], { encoding: 'utf8', timeout: 120_000 });
  assert.equal(run.status, 0, run.stderr.slice(-600));
  assert.match(run.stdout, /✓ 8\. 떠 둔 것 지우기/);
});
