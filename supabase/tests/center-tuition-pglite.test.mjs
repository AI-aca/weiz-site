/**
 * 묶음 TU(supabase/center-tuition.sql · 되돌림)를 실제 PostgreSQL(PGlite)에서 검증한다. 운영 DB 에는 접속하지 않는다.
 *   접근 규칙(방문자 읽기만 · 총괄만 쓰기) · 표 규칙 · 바로 앞 판 · 활동 기록 · 처음 값이 저장소와 같음 · 다시 적용 · 되돌림
 * 실행: node --test supabase/tests/center-tuition-pglite.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { ACTORS, APPLIED, as, openDb } from './access-db.mjs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const DATA = JSON.parse(read('src/data/tuition.json'));
const SQL = read('supabase/center-tuition.sql');
const json = (rows) => `'${JSON.stringify(rows)}'::jsonb`;
const ROW = [['[가짜]수학A', '160,000']];

let db;
before(async () => {
  // 묶음 TS 는 TU 표 위에 얹는 것이라 함께 빼고, 아래 묶음 TS 시험에서 넣어 앞뒤를 견준다
  db = await openDb(APPLIED.filter((f) => !['center-tuition', 'center-tuition-seen'].includes(f)));
  await assert.rejects(db.query('select 1 from public.center_tuition'), /does not exist/, '적용 전에는 표가 없어야 한다(헛시험 아님)');
  await db.exec(SQL);
  await db.exec(SQL); // 다시 실행해도 안전
});
after(() => db?.close());

const values = async () => (await db.query('select center_id, as_of::text as as_of, rows from public.center_tuition order by center_id')).rows;
const seed = () => Object.keys(DATA).sort().map((id) => ({ center_id: id, as_of: DATA[id].asOf, rows: DATA[id].rows.map(([c, f]) => [c, f]) }));

test('처음 값이 저장소의 네 센터 값과 줄 · 차례 · 글자까지 같고 송도 기준일은 비어 있다', async () => {
  assert.deepEqual(await values(), seed());
  assert.equal((await db.query('select 1 from public.center_tuition where prev_rows is not null')).rows.length, 0);
});

test('읽기: 방문자는 보이는 센터의 지금 값만, 바로 앞 판은 못 읽는다', async () => {
  assert.equal((await as(db, 'visitor', 'select center_id, as_of, rows from center_tuition')).n, 4);
  for (const col of ['prev_rows', 'prev_as_of', 'updated_at', '*']) assert.equal((await as(db, 'visitor', `select ${col} from center_tuition`)).error, '42501', col);
  await db.exec(`update public.centers set is_visible = false where id = 'songdo'`);
  assert.equal((await as(db, 'visitor', `select center_id from center_tuition where center_id = 'songdo'`)).n, 0);
  assert.equal((await as(db, 'outsider', `select center_id from center_tuition where center_id = 'songdo'`)).n, 0);
  assert.equal((await as(db, 'managerA', `select rows from center_tuition where center_id = 'songdo'`)).n, 1);
  assert.equal((await as(db, 'owner', `select rows from center_tuition where center_id = 'songdo'`)).n, 1);
  await db.exec(`update public.centers set is_visible = true where id = 'songdo'`);
});

test('바로 앞 판 · 고친 시각은 그 센터를 관리하는 사람만 읽는다 — 승인 전 · 비활성 계정과 방문자는 지금 공개 값만(PR 387 채점)', async () => {
  await db.exec('begin');
  await db.exec(`update public.center_tuition set rows = ${json(ROW)} where center_id in ('songdo', 'cheongna')`);
  await db.exec('commit');
  try {
    for (const actor of ['outsider', 'disabled', 'managerA', 'managerAB', 'owner']) {
      assert.equal((await as(db, actor, 'select center_id, as_of, rows from center_tuition')).n, 4, `${actor} 지금 값`);
      for (const col of ['prev_rows', 'prev_as_of', 'updated_at', '*']) assert.equal((await as(db, actor, `select ${col} from center_tuition`)).error, '42501', `${actor} ${col}`);
    }
    const seen = async (actor, center) => (await as(db, actor, `select 1 from center_tuition_private('${center}') where prev_rows is not null and updated_at is not null`)).n;
    assert.equal((await as(db, 'visitor', `select * from center_tuition_private('songdo')`)).error, '42501');
    for (const [actor, songdo, cheongna] of [['outsider', 0, 0], ['disabled', 0, 0], ['managerA', 1, 0], ['managerAB', 1, 1], ['owner', 1, 1]]) {
      assert.deepEqual([await seen(actor, 'songdo'), await seen(actor, 'cheongna')], [songdo, cheongna], actor);
    }
  } finally {
    for (const id of ['songdo', 'cheongna']) await db.exec(`delete from public.center_tuition where center_id = '${id}'`);
    await db.exec(SQL);
  }
});

test('읽은 고친 시각이 지금 것과 다르면 덮어쓰지 않는다(PT409). 같으면 되고, 새 시각은 트리거가 적는다', async () => {
  const at = (await db.query(`select updated_at::text as at from public.center_tuition where center_id = 'songdo'`)).rows[0].at;
  const update = (t) => `update center_tuition set rows = ${json(ROW)}, updated_at = '${t}' where center_id = 'songdo'`;
  assert.equal((await as(db, 'owner', update('2020-01-01T00:00:00Z'))).error, 'PT409');
  assert.equal((await as(db, 'owner', update(at))).n, 1);
  const [now] = await ownerRun([update(at)], `select updated_at > '${at}'::timestamptz as later from public.center_tuition where center_id = 'songdo'`);
  assert.equal(now.later, true);
});

test('쓰기: 총괄만 넣고 고친다. 아무도 못 지우고, 바로 앞 판 · 센터는 직접 못 적는다', async () => {
  const update = `update center_tuition set rows = ${json(ROW)} where center_id = 'songdo'`;
  const insert = `insert into center_tuition (center_id, rows) values ('sanbon', ${json(ROW)})`;
  assert.equal((await as(db, 'owner', update)).n, 1);
  assert.equal((await as(db, 'owner', insert)).n, 1);
  for (const actor of ['managerA', 'managerAB', 'disabled', 'outsider']) {
    assert.equal((await as(db, actor, update)).n, 0, `${actor} 고치기`);
    assert.equal((await as(db, actor, insert)).error, '42501', `${actor} 넣기`);
  }
  assert.equal((await as(db, 'visitor', update)).error, '42501');
  assert.equal((await as(db, 'visitor', insert)).error, '42501');
  for (const actor of ['visitor', 'managerA', 'owner']) assert.equal((await as(db, actor, `delete from center_tuition where center_id = 'songdo'`)).error, '42501', `${actor} 지우기`);
  for (const set of [`prev_rows = ${json(ROW)}`, `center_id = 'sanbon'`]) assert.equal((await as(db, 'owner', `update center_tuition set ${set} where center_id = 'songdo'`)).error, '42501', set);
});

test('표 규칙에 어긋나면 거절한다', async () => {
  const bad = {
    '빈 표': [],
    '101줄': Array.from({ length: 101 }, (_, i) => [`과정${i}`, '160,000']),
    '칸 셋(교습시간)': [['과정', '160,000', '월']],
    '숫자 금액': [['과정', 160000]],
    '빈 이름': [['', '160,000']],
    '앞뒤 빈칸': [[' 과정', '160,000']],
    '61자': [['가'.repeat(61), '160,000']],
    '소문자': [['수학Ga', '160,000']],
    '쉼표 없는 금액': [['과정', '160000']],
    '쉼표 자리 틀림': [['과정', '16,0000']],
    '원 붙임': [['과정', '160,000원']],
    '글자 금액': [['과정', '문의']],
    '거꾸로 범위': [['과정', '220,000~200,000']],
    '같은 값 범위': [['과정', '200,000~200,000']],
    '이름 · 금액이 똑같은 줄': [['과정', '160,000'], ['다른 과정', '170,000'], ['과정', '160,000']],
  };
  for (const [what, rows] of Object.entries(bad)) assert.equal((await as(db, 'owner', `update center_tuition set rows = ${json(rows)} where center_id = 'songdo'`)).error, '22023', what);
  for (const rows of ['{}', 'null', '"x"']) assert.equal((await as(db, 'owner', `update center_tuition set rows = '${rows}'::jsonb where center_id = 'songdo'`)).error, '22023', rows);
  // 이름만 같거나 금액만 같은 줄은 된다(지금 자료에도 있다)
  assert.equal((await as(db, 'owner', `update center_tuition set rows = ${json([['과정', '160,000'], ['과정', '1,170,000'], ['과정B', '200,000~220,000']])} where center_id = 'songdo'`)).n, 1);
});

const LOG = `select actor_name, center_id, category, action, target_type, target_id, summary, meta from public.audit_logs where target_type = 'center_tuition' order by id`;
/** 총괄로 여러 문장을 이어서(거래 하나) 하고, 끝에 관리 역할로 읽은 줄 */
async function ownerRun(sqls, look) {
  await db.exec('begin');
  try {
    await db.exec(`set local role authenticated; select set_config('request.jwt.claims', '${JSON.stringify({ sub: ACTORS.owner.id, role: 'authenticated' })}', true);`);
    for (const s of sqls) await db.exec(s);
    await db.exec('reset role');
    return (await db.query(look)).rows;
  } finally {
    await db.exec('rollback');
  }
}

test('고치면 앞 값이 바로 앞 판에 남고, 그 값으로 되돌리면 처음과 같다. 활동 기록에 고침 · 되돌림이 남는다', async () => {
  const old = DATA.cheongna.rows.map(([c, f]) => [c, f]);
  const next = [...old.slice(1), ['[가짜]새 과정', '200,000~220,000']];
  const change = `update center_tuition set rows = ${json(next)}, as_of = '2026-12-25' where center_id = 'cheongna'`;
  const back = `update center_tuition set rows = ${json(old)}, as_of = '2024-07-01' where center_id = 'cheongna'`;
  const look = `select as_of::text as as_of, rows, prev_as_of::text as prev_as_of, prev_rows from public.center_tuition where center_id = 'cheongna'`;
  assert.deepEqual(await ownerRun([change], look), [{ as_of: '2026-12-25', rows: next, prev_as_of: '2024-07-01', prev_rows: old }]);
  assert.deepEqual(await ownerRun([change, back], look), [{ as_of: '2024-07-01', rows: old, prev_as_of: '2026-12-25', prev_rows: next }]);
  // 바뀐 것이 없는 저장은 바로 앞 판을 지우지 않고 기록도 남기지 않는다
  assert.deepEqual(await ownerRun([change, change], look), await ownerRun([change], look));
  const line = { actor_name: '가짜총괄', center_id: 'cheongna', category: 'center', target_type: 'center_tuition', target_id: 'cheongna' };
  const meta = { fields: ['as_of', 'rows'], count: 6, added: 1, removed: 1 };
  assert.deepEqual(await ownerRun([change, change, back], LOG), [
    { ...line, action: 'tuition.update', summary: '교습비 고침: 청라센터', meta },
    { ...line, action: 'tuition.revert', summary: '교습비 되돌림: 청라센터', meta },
  ]);
  assert.deepEqual((await db.query(LOG)).rows, [], '처음 값 · SQL Editor 는 활동 기록에 남지 않는다');
});

test('묶음 TS(운영 2026-12-28 적용): 총괄이 읽은 시각 없이 고치면 거절한다. 시각을 보내면 지금처럼 되고, 다르면 PT409, SQL Editor 는 그대로, 되돌리면 전과 같다', async () => {
  const TS = read('supabase/center-tuition-seen.sql');
  const back = read('supabase/center-tuition-seen-revert.sql');
  const at = async (id) => (await db.query(`select updated_at::text as at from public.center_tuition where center_id = '${id}'`)).rows[0].at;
  const update = (id, t) => `update center_tuition set rows = ${json(ROW)}${t ? `, updated_at = '${t}'` : ''} where center_id = '${id}'`;
  const [songdo, gimpo] = [await at('songdo'), await at('gimpo')];
  assert.equal((await as(db, 'owner', update('songdo'))).n, 1, '넣기 전: 시각 없이도 고쳐진다(이 묶음이 막는 틈)');
  await db.exec(TS);
  await db.exec(TS);
  try {
    assert.equal((await as(db, 'owner', update('songdo'))).error, 'PT428');
    assert.equal((await as(db, 'owner', `update center_tuition set rows = ${json(ROW)}`)).error, 'PT428', '여러 줄 한꺼번에');
    assert.equal((await as(db, 'owner', update('songdo', songdo))).n, 1);
    assert.equal((await as(db, 'owner', update('songdo', '2020-01-01T00:00:00Z'))).error, 'PT409');
    assert.equal((await as(db, 'owner', `update center_tuition set rows = ${json(ROW)}, updated_at = null where center_id = 'songdo'`)).error, 'PT409');
    // 한 거래에서 앞 문장이 보낸 시각이 뒤 문장까지 봐주지 않는다(같은 센터 · 다른 센터)
    for (const id of ['songdo', 'gimpo']) await assert.rejects(ownerRun([update('songdo', songdo), update(id)], 'select 1'), { code: 'PT428' }, id);
    await ownerRun([update('songdo', songdo), update('gimpo', gimpo)], 'select 1');
    assert.equal((await as(db, 'owner', `insert into center_tuition (center_id, rows) values ('sanbon', ${json(ROW)})`)).n, 1, '넣기는 그대로');
    assert.equal((await as(db, 'managerA', update('songdo', songdo))).n, 0);
    await db.exec('begin');
    await db.exec(update('songdo'));
    await db.exec('rollback');
    for (const role of ['anon', 'authenticated']) assert.equal((await db.query(`select has_function_privilege('${role}', 'public.center_tuition_seen()', 'execute') as x`)).rows[0].x, false, role);
  } finally {
    await db.exec(back);
    await db.exec(back);
  }
  assert.equal((await as(db, 'owner', update('songdo'))).n, 1);
});

test('다시 적용해도 고친 값이 그대로이고, 되돌리면 표 · 함수가 없어지고, 다시 적용하면 처음 값으로 선다', async () => {
  await db.exec(`update public.center_tuition set rows = ${json(ROW)} where center_id = 'gimpo'`);
  await db.exec(SQL);
  assert.deepEqual((await values()).find((r) => r.center_id === 'gimpo').rows, ROW);
  const revert = read('supabase/center-tuition-revert.sql');
  await db.exec(revert);
  await db.exec(revert);
  assert.deepEqual((await db.query(`select proname from pg_proc where proname ~ 'tuition' union all select relname from pg_class where relname ~ 'tuition'`)).rows, []);
  await db.exec(SQL);
  assert.deepEqual(await values(), seed());
});
