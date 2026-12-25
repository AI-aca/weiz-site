/**
 * DB 조회가 실패한 빌드는 정식 주소로 나가지 않는다(db-required.mjs). 통신 없이 fetch 를 바꿔 본다.
 * 실행: node --test scripts/build/db-required.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../../astro.config.mjs';

const REST = 'https://fake-ref.supabase.co/rest/v1';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** 빌드 한 번: 요청들을 차례로 보낸 뒤 끝낸다. 요청 = [주소, 답, 다시 물은 번호(postgrest-js 의 X-Retry-Count)]. 돌려주는 값 = 막은 까닭(막지 않으면 null) · 알림 */
async function build(site, answers) {
  const step = config.integrations.flat().find((x) => x.name === 'weiz-db-required');
  assert.ok(step, 'DB 조회 실패를 보는 빌드 단계가 없음 — 글이 0건인 사이트가 그대로 배포된다');
  const real = globalThis.fetch;
  const warned = [];
  let stopped = null;
  let now;
  try {
    globalThis.fetch = async () => {
      const a = now;
      if (a instanceof Error) throw a;
      if (a instanceof Response) return a;
      return Array.isArray(a) ? json(a) : json({ message: '[가짜]' }, a);
    };
    const stub = globalThis.fetch;
    step.hooks['astro:config:done']({ config: { site } });
    step.hooks['astro:build:start']({});
    for (const [u, a, nth] of answers) {
      now = a;
      await globalThis.fetch(u.startsWith('http') ? u : `${REST}/${u}`, nth ? { headers: { 'X-Retry-Count': String(nth) } } : undefined).then((r) => r.text()).catch(() => {});
    }
    try {
      step.hooks['astro:build:done']({ logger: { warn: (m) => warned.push(m), info() {} } });
    } catch (e) {
      stopped = e.message;
    }
    assert.equal(globalThis.fetch, stub, 'fetch 를 되돌리지 않음');
  } finally {
    globalThis.fetch = real;
  }
  return { stopped, warned };
}
const SITE = 'https://weiz-launch-check.kr';
const OK = [['centers?select=*', [{ id: 'songdo' }]], ['posts?select=id', []]];

test('모두 읽었으면(글 0건이어도) 지나간다', async () => {
  assert.deepEqual(await build(SITE, OK), { stopped: null, warned: [] });
});

test('정식 주소: 응답 없음 · 401 · 500 · 센터 0곳이면 막고, 무엇을 못 읽었는지 · 할 일을 적는다', async () => {
  for (const [bad, said] of [
    [['posts?select=id', new Error('ETIMEDOUT')], /posts\(응답 없음\)/],
    [['events?select=id', 401], /events\(401\)/],
    [['result_entries?select=id', 500], /result_entries\(500\)/],
    [['centers?select=*', []], /centers\(0줄\)/],
  ]) {
    const { stopped } = await build(SITE, [['posts?select=x', []], bad]);
    assert.match(stopped ?? '(막지 않음)', said);
    assert.match(stopped, /지금 공개된 사이트는 그대로입니다.*Supabase 상태/);
  }
});

test('테스트 주소 · 주소 없음은 알림만', async () => {
  for (const site of ['https://weiz-check.pages.dev', undefined]) {
    const r = await build(site, [['posts?select=id', 500]]);
    assert.equal(r.stopped, null);
    assert.match(r.warned.join(), /posts\(500\)/);
  }
});

const LIST = 'posts?select=id,title,body&status=eq.published&limit=5000';
const TITLES = ['posts?select=event_id,title&status=eq.published&type=eq.notice', []];

test('글 목록이 400 · 404 로 실패하면 뒤에 다른 posts 조회가 되어도 막는다(글 0건 사이트)', async () => {
  for (const status of [400, 404]) {
    const { stopped } = await build(SITE, [OK[0], [LIST, status], TITLES]);
    assert.match(stopped ?? '(막지 않음)', new RegExp(`posts\\(${status}\\)`));
  }
});

test('실적 · 센터 · 일정도 하나라도 실패하면 막는다: 같은 표의 다른 조건 · 칸을 줄인 다른 표 · 같은 주소를 따로 물은 것이 되어도', async () => {
  for (const [bad, good, said] of [
    [['result_entries?select=id,school', 400], ['result_entries?select=id', []], /result_entries\(400\)/],
    [['centers?select=id,name', 404], ['centers?select=id', [{ id: 'songdo' }]], /centers\(404\)/],
    [['events?select=id,target_grades&is_visible=eq.true', 400], ['events?select=id&is_visible=eq.true&limit=1', []], /events\(400\)/],
    [['events?select=id&is_visible=eq.true', 400], ['events?select=title&is_visible=eq.true', []], /events\(400\)/],
    [[LIST, 400], [LIST, []], /posts\(400\)/],
  ]) {
    assert.match((await build(SITE, [bad, good])).stopped ?? '(막지 않음)', said, `${bad[0]} → ${good[0]}`);
  }
});

test('답을 받다가 끊겨도 막는다', async () => {
  const cut = new Response(new ReadableStream({ start: (c) => c.error(new Error('끊김')) }));
  assert.match((await build(SITE, [OK[0], [LIST, cut]])).stopped ?? '(막지 않음)', /posts\(응답 없음\)/);
});

test('통신 도구가 스스로 다시 물어 받은 것은 세지 않는다. 끝까지 안 되면 막는다', async () => {
  const down = new Error('ECONNRESET');
  assert.equal((await build(SITE, [[LIST, down], [LIST, 503, 1], [LIST, [], 2]])).stopped, null);
  assert.match((await build(SITE, [[LIST, 503], [LIST, 503, 1], [LIST, 503, 2], [LIST, 503, 3], TITLES])).stopped ?? '(막지 않음)', /posts\(503\)/);
});

test('테스트 주소는 글 목록이 400 이어도 알림만', async () => {
  const r = await build('https://weiz.pages.dev', [OK[0], [LIST, 400], TITLES]);
  assert.equal(r.stopped, null);
  assert.match(r.warned.join(), /posts\(400\)/);
});

test('없는 칸(400)이라 칸만 줄여 다시 읽은 일정 · DB 가 아닌 요청은 세지 않는다. 다른 표가 되었다고 500 을 잊지도 않는다', async () => {
  assert.equal((await build(SITE, [['events?select=a,b&is_visible=eq.true', 400], ['events?select=a&is_visible=eq.true', []]])).stopped, null);
  assert.equal((await build(SITE, [['https://img.example.com/a.jpg', 404], ...OK])).stopped, null);
  assert.match((await build(SITE, [['posts?select=a', 500], ['posts?select=b', []], ...OK])).stopped ?? '(막지 않음)', /posts\(500\)/);
});

test('교습비 표가 없다는 답도 막는다(묶음 TU 운영 적용 2026-12-25 — 넣기 전의 예외를 걷음). 테스트 주소는 알림만', async () => {
  const none = (code) => json({ code, message: '[가짜]' }, 404);
  const TU = 'center_tuition?select=center_id,as_of,rows';
  for (const code of ['PGRST205', '42P01', 'PGRST125']) assert.match((await build(SITE, [...OK, [TU, none(code)]])).stopped ?? '(막지 않음)', /center_tuition\(404\)/, code);
  assert.deepEqual(await build(SITE, [...OK, [TU, []]]), { stopped: null, warned: [] });
  const r = await build('https://weiz.pages.dev', [...OK, [TU, none('PGRST205')]]);
  assert.equal(r.stopped, null);
  assert.match(r.warned.join(), /center_tuition\(404\)/);
  assert.match((await build(SITE, [...OK, [TU, 500]])).stopped ?? '(막지 않음)', /center_tuition\(500\)/);
  assert.match((await build(SITE, [...OK, ['posts?select=id', none('PGRST205')]])).stopped ?? '(막지 않음)', /posts\(404\)/);
});
