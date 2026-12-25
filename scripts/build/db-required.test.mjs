/**
 * DB 조회가 실패한 빌드는 정식 주소로 나가지 않는다(db-required.mjs). 통신 없이 fetch 를 바꿔 본다.
 * 실행: node --test scripts/build/db-required.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../../astro.config.mjs';

const REST = 'https://fake-ref.supabase.co/rest/v1';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** 빌드 한 번: 요청들을 보낸 뒤 끝낸다. 돌려주는 값 = 막은 까닭(막지 않으면 null) · 알림 */
async function build(site, answers) {
  const step = config.integrations.flat().find((x) => x.name === 'weiz-db-required');
  assert.ok(step, 'DB 조회 실패를 보는 빌드 단계가 없음 — 글이 0건인 사이트가 그대로 배포된다');
  const real = globalThis.fetch;
  const warned = [];
  let stopped = null;
  try {
    globalThis.fetch = async (url) => {
      const a = answers.find(([u]) => String(url).endsWith(u))[1];
      if (a instanceof Error) throw a;
      return Array.isArray(a) ? json(a) : json({ message: '[가짜]' }, a);
    };
    const stub = globalThis.fetch;
    step.hooks['astro:config:done']({ config: { site } });
    step.hooks['astro:build:start']({});
    for (const [u] of answers) await globalThis.fetch(u.startsWith('http') ? u : `${REST}/${u}`).then((r) => r.text(), () => {});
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

test('없는 칸(400)이라 칸을 줄여 다시 읽은 표 · DB 가 아닌 요청은 세지 않는다. 다른 표가 되었다고 500 을 잊지도 않는다', async () => {
  assert.equal((await build(SITE, [['events?select=a,b', 400], ['events?select=a', []]])).stopped, null);
  assert.equal((await build(SITE, [['https://img.example.com/a.jpg', 404], ...OK])).stopped, null);
  assert.match((await build(SITE, [['posts?select=a', 500], ['posts?select=b', []], ...OK])).stopped ?? '(막지 않음)', /posts\(500\)/);
});
