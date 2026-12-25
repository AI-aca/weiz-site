/**
 * 글마다 "사진 위에 제목 얹지 않기"(src/lib/cover-plain.ts — posts.template_data.cover_plain)가 새 DB 칸 · 새 규칙 없이 도는지 실제 PostgreSQL(PGlite)에서 본다.
 * 운영 DB 에는 접속하지 않는다. 운영에 적용된 SQL 만(access-db.mjs APPLIED) 얹은 DB 다.
 * 실행: node --test supabase/tests/cover-plain-pglite.test.mjs
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { APPLIED, as, openDb } from './access-db.mjs';

const EVENT = `{"center_id":"songdo","kind":"briefing","title":"[가짜] 설명회","event_at":"2099-01-16T10:30:00+09:00","location":"[가짜] 강의실","target_grades":[]}`;
const values = (data) => `{"title":"[가짜] 설명회","body":"[가짜] 본문","template_data":${JSON.stringify(data)}}`;
let db;
before(async () => {
  db = await openDb(APPLIED);
  await db.exec(`insert into public.posts (id, type, center_id, title, body, template, template_data, status, published_at) overriding system value values
    (901, 'notice', 'songdo', '[가짜] 켠 공지', '본문', null, '{"cover_plain":true}', 'published', now()),
    (902, 'notice', 'songdo', '[가짜] 끈 공지', '본문', null, null, 'published', now()),
    (903, 'notice', 'songdo', '[가짜] 켠 임시 글', '본문', null, '{"cover_plain":true}', 'draft', null);`);
});
after(() => db?.close());

test('방문자는 공개 글의 켠 표시를 읽는다(목록 조회 칸 template_data->>cover_plain) — 공개 전 글은 보이지 않는다', async () => {
  const r = await as(db, 'visitor', `select id, template_data->>'cover_plain' as cover_plain from public.posts where id in (901, 902, 903) order by id`);
  assert.deepEqual(r.rows, [{ id: 901, cover_plain: 'true' }, { id: 902, cover_plain: null }]);
});

test('센터 관리자: 자기 센터 공지에 켠 값을 넣고 고칠 수 있다(틀 없는 글 · 틀 있는 글)', async () => {
  for (const [template, data] of [['null', '{"cover_plain":true}'], ["'general_notice'", '{"kind":"안내","cover_plain":true}'], ["'newsletter'", '{"month":"2099-01","cover_plain":true}']]) {
    const month = template === "'newsletter'" ? "'2099-01-01'" : 'null';
    const r = await as(db, 'managerA', `insert into public.posts (type, center_id, title, body, template, newsletter_month, template_data) values ('notice', 'songdo', '[가짜]', '본문', ${template}, ${month}, '${data}') returning template_data`, { check: true });
    assert.equal(r.error, undefined, `${template}: ${r.message}`);
    assert.deepEqual(r.rows[0].template_data, JSON.parse(data));
  }
  const off = await as(db, 'managerA', `update public.posts set template_data = null where id = 903 returning template_data`, { check: true });
  assert.deepEqual(off.rows, [{ template_data: null }]);
});

test('설명회 안내 저장 함수(event_notice_create)가 켠 값을 그대로 옮긴다', async () => {
  const data = { topics: ['[가짜] 내용'], cover_plain: true };
  const r = await as(db, 'managerA', `select * from public.event_notice_create('${EVENT}'::jsonb, '${values(data)}'::jsonb)`, {
    check: true,
    after: `select template_data from public.posts where template = 'event_notice'`,
  });
  assert.equal(r.error, undefined, r.message);
  assert.deepEqual(r.rows, [{ template_data: data }]);
});

test('수정 요청: 센터 관리자가 켠 값만 보내면 요청에 그 칸만 남고, 총괄이 반영하면 공개 글이 바뀐다', async () => {
  await db.exec('begin');
  try {
    const login = async (who) => {
      const { ACTORS } = await import('./access-db.mjs');
      await db.exec(`reset role; set local role authenticated; select set_config('request.jwt.claims', '${JSON.stringify({ sub: ACTORS[who].id, role: 'authenticated' })}', true);`);
    };
    await login('managerA');
    await db.query(`select public.post_edit_request_submit(902, '{"title":"[가짜] 끈 공지","template_data":{"cover_plain":true}}'::jsonb)`);
    const req = (await db.query('select post_values, updated_at::text as at from public.post_edit_requests where post_id = 902')).rows[0];
    assert.deepEqual(req.post_values, { template_data: { cover_plain: true } });
    const post = (await db.query('select template_data, updated_at::text as at from public.posts where id = 902')).rows[0];
    assert.equal(post.template_data, null, '보냈는데 공개 글이 바로 바뀜');
    await login('owner');
    await db.query(`select public.post_edit_request_apply(902, '${req.at}'::timestamptz, '${post.at}'::timestamptz)`);
    assert.deepEqual((await db.query('select template_data from public.posts where id = 902')).rows, [{ template_data: { cover_plain: true } }]);
  } finally {
    await db.exec('rollback');
  }
});
