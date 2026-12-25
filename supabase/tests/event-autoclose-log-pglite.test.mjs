/**
 * 묶음 AC(supabase/event-autoclose-log.sql · 되돌림)를 실제 PostgreSQL(PGlite)에서 검증한다. 운영 DB 에는 접속하지 않는다.
 *   방문자 신청으로 찬 자동 마감 한 줄 · 관리자가 한 일은 두 번 적지 않음 · 신청한 사람은 적지 않음 · 기록이 실패해도 예약은 접수 · 다시 적용 · 되돌림
 * 실행: node --test supabase/tests/event-autoclose-log-pglite.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { ACTORS, APPLIED, PENDING, openDb, rowId } from './access-db.mjs';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const SQL = read('event-autoclose-log.sql');
const REVERT = read('event-autoclose-log-revert.sql');
const EVENT = rowId('songdo', true);
const NAME = '가짜신청이';
const PHONE = '01000000077';
const book = (status = '') => `insert into inquiries (center_id, kind, event_id, student_name, grade, parent_phone, privacy_agreed${status && ', status'}) values ('songdo', 'event', '${EVENT}', '${NAME}', '중1', '${PHONE}', true${status && `, '${status}'`})`;

let db;
before(async () => {
  db = await openDb([...APPLIED, ...PENDING.filter((f) => f !== 'event-autoclose-log')]);
});
after(() => db?.close());

/** 한 거래에서 [누가, SQL] 을 차례로 하고, 일정과 새로 남은 일정 기록을 읽은 뒤 되돌린다 */
async function run(steps, setup = '') {
  await db.exec('begin');
  try {
    const last = (await db.query('select coalesce(max(id), 0)::int as id from public.audit_logs')).rows[0].id;
    await db.exec(`update public.events set capacity = 2 where id = '${EVENT}'; ${setup}`);
    for (const [actor, sql] of steps) {
      const { id } = ACTORS[actor];
      const role = id ? 'authenticated' : 'anon';
      await db.exec(`set local role ${role}; select set_config('request.jwt.claims', '${JSON.stringify(id ? { sub: id, role } : { role })}', true);`);
      await db.exec(sql);
      await db.exec(`reset role; select set_config('request.jwt.claims', '', true);`);
    }
    return {
      event: (await db.query(`select is_closed, closed_reason from public.events where id = '${EVENT}'`)).rows[0],
      booked: (await db.query(`select count(*)::int as n from public.inquiries where event_id = '${EVENT}'`)).rows[0].n,
      logs: (await db.query(`select * from public.audit_logs where id > ${last} and target_type = 'events' order by id`)).rows,
    };
  } finally {
    await db.exec('rollback');
  }
}
const FULL = { is_closed: true, closed_reason: 'full' };
const visitors = [['visitor', book()], ['visitor', book()]];

test('적용 전: 방문자 신청으로 차서 닫혀도 기록이 없다(헛시험 아님)', async () => {
  const r = await run(visitors);
  assert.deepEqual(r.event, FULL);
  assert.deepEqual(r.logs, []);
  await db.exec(SQL);
  await db.exec(SQL); // 다시 실행해도 안전
});

test('방문자가 마지막 자리를 채우면 한 줄: 시스템 · 정원이 차서 자동 마감 · 제목 · 센터. 신청한 사람은 적지 않는다', async () => {
  const one = await run(visitors.slice(0, 1));
  assert.deepEqual([one.event.is_closed, one.logs.length], [false, 0], '아직 차지 않았는데 적음');
  const { event, logs } = await run(visitors);
  assert.deepEqual(event, FULL);
  assert.equal(logs.length, 1);
  const [l] = logs;
  assert.deepEqual([l.action, l.category, l.actor_id, l.actor_name, l.actor_role, l.center_id, l.target_id], ['event.autoclose', 'event', null, '시스템', 'system', 'songdo', EVENT]);
  assert.equal(l.summary, '설명회·간담회 정원이 차서 자동 마감: [가짜] 설명회');
  assert.doesNotMatch(JSON.stringify(l), new RegExp(`${NAME}|${PHONE}`));
});

test('관리자가 한 일은 지금처럼 그 관리자 이름으로 한 줄뿐이다(되살려서 참 · 손으로 마감 · 다시 열기)', async () => {
  const id = 'cccccccc-0000-4000-8000-000000000001';
  const canceled = `insert into public.inquiries (id, center_id, kind, event_id, student_name, grade, parent_phone, privacy_agreed, status)
    values ('${id}', 'songdo', 'event', '${EVENT}', '${NAME}', '중1', '${PHONE}', true, 'canceled');`;
  const back = await run([visitors[0], ['managerA', `update inquiries set status = 'booked' where id = '${id}'`]], canceled);
  assert.deepEqual(back.event, FULL);
  assert.deepEqual(back.logs.map((l) => [l.action, l.actor_id]), [['event.autoclose', ACTORS.managerA.id]]);
  const hand = await run([['managerA', `update events set is_closed = true where id = '${EVENT}'`], ['managerA', `update events set is_closed = false where id = '${EVENT}'`]]);
  assert.deepEqual(hand.logs.map((l) => l.action), ['event.close', 'event.reopen']);
});

test('기록이 실패해도 방문자 예약은 접수되고 일정은 닫힌다', async () => {
  const r = await run(visitors, `create or replace function public.audit_log_write(uuid, text, text, text, text, text, text, jsonb default '{}'::jsonb, text default null, text default null)
    returns bigint language plpgsql as $x$ begin raise exception '가짜 고장'; end $x$;`.replace(/\(uuid.*?null\)/s, `(p_actor_id uuid, p_category text, p_action text, p_target_type text, p_target_id text, p_center_id text, p_summary text,
      p_meta jsonb default '{}'::jsonb, p_actor_role text default null, p_actor_name text default null)`));
  assert.deepEqual([r.event, r.booked, r.logs], [FULL, 2, []]);
});

test('방문자 · 관리자가 함수를 바로 부를 수 없다', async () => {
  const { rows } = await db.query(`select r as role from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.audit_event_autoclose()', 'execute') or has_function_privilege(r, 'public.audit_by_admin()', 'execute')`);
  assert.deepEqual(rows, []);
});

test('되돌리면 지금과 같고, 다시 넣으면 다시 적는다', async () => {
  await db.exec(REVERT);
  await db.exec(REVERT);
  const off = await run(visitors);
  assert.deepEqual([off.event, off.logs], [FULL, []]);
  await db.exec(SQL);
  assert.equal((await run(visitors)).logs.length, 1);
});
