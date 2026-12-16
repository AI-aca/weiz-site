/**
 * 연결(../supabase.ts)이 요청 종류마다 거는 시간 제한 시험 — 가짜 시계, 네트워크 없음.
 * 2026-12-17: 모든 요청에 10초를 걸어 AI 글 만들기(60~100초)가 10.0초에 끊기던 것(net::ERR_ABORTED)을 다시 못 지나가게.
 * 실행: node --test src/lib/__tests__/supabase-timeout.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUNCTION_TIMEOUT_MS, REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS, makeFetchWithTimeout, timeoutFor } from '../supabase.ts';
import { AI_WAIT_MS } from '../admin/ai-write.ts';
import { AI_IMAGE_WAIT_MS } from '../admin/ai-image.ts';

const BASE = 'https://abcd.supabase.co';

/** 가짜 시계: now 를 앞으로 돌리면 그때까지 찬 제한 신호를 끊는다 */
function fakeClock() {
  let now = 0;
  const timers: { at: number; ctrl: AbortController }[] = [];
  const timeout = (ms: number): AbortSignal => {
    const ctrl = new AbortController();
    timers.push({ at: now + ms, ctrl });
    return ctrl.signal;
  };
  const tick = (ms: number) => {
    now += ms;
    for (const t of timers) if (!t.ctrl.signal.aborted && t.at <= now) t.ctrl.abort(new DOMException('signal timed out', 'TimeoutError'));
  };
  return { timeout, tick };
}

/** 가짜 fetch: 받은 signal 을 모으고 영원히 기다린다(끊기면 거절) */
function hangingFetch() {
  const signals: AbortSignal[] = [];
  const fn: typeof fetch = (_input, init) => {
    const signal = init?.signal as AbortSignal;
    signals.push(signal);
    return new Promise<Response>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  };
  return { fn, signals };
}

test('주소 종류마다 제한: 서버 함수 160초 · 보관함 올리기 120초 · 그 밖 10초', () => {
  assert.equal(timeoutFor(`${BASE}/functions/v1/ai-write`, 'POST'), FUNCTION_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/functions/v1/ai-extract`, 'POST'), FUNCTION_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/functions/v1/ai-image`, 'POST'), FUNCTION_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/functions/v1/invite-admin`, 'POST'), FUNCTION_TIMEOUT_MS);
  // 보관함: 올리기(POST) · 바꿔 올리기(PUT) · 서명 주소로 올리기
  assert.equal(timeoutFor(`${BASE}/storage/v1/object/media/songdo/posts/2026/12/a.webp`, 'POST'), UPLOAD_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/storage/v1/object/media/songdo/posts/2026/12/a.webp`, 'PUT'), UPLOAD_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/storage/v1/object/upload/sign/media/a.webp?token=x`, 'put'), UPLOAD_TIMEOUT_MS);
  // 보관함이라도 올리기가 아닌 것은 10초
  assert.equal(timeoutFor(`${BASE}/storage/v1/object/media`, 'DELETE'), REQUEST_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/storage/v1/object/list/media`, 'POST'), REQUEST_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/storage/v1/object/public/media/a.webp`, 'GET'), REQUEST_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/storage/v1/object/move`, 'POST'), REQUEST_TIMEOUT_MS);
  // 조회 · 저장 · 로그인
  assert.equal(timeoutFor(`${BASE}/rest/v1/posts?select=*`), REQUEST_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/rest/v1/bookings`, 'POST'), REQUEST_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/rest/v1/rpc/functions_v1`, 'POST'), REQUEST_TIMEOUT_MS);
  assert.equal(timeoutFor(`${BASE}/auth/v1/token?grant_type=password`, 'POST'), REQUEST_TIMEOUT_MS);
  assert.equal(timeoutFor('주소 아님'), REQUEST_TIMEOUT_MS);
  assert.equal(REQUEST_TIMEOUT_MS, 10_000);
});

test('바닥 제한은 부르는 쪽 제한보다 길다(부르는 쪽의 "늦음" 안내가 먼저 온다)', () => {
  for (const [name, ms] of Object.entries({ AI_WAIT_MS, AI_IMAGE_WAIT_MS })) {
    assert.ok(FUNCTION_TIMEOUT_MS > ms, `${name} ${ms} < ${FUNCTION_TIMEOUT_MS}`);
  }
  // 10MB 를 1Mbps 로 올리는 시간(약 84초)보다 길다
  assert.ok(UPLOAD_TIMEOUT_MS > ((10 * 1024 * 1024 * 8) / 1_000_000) * 1000);
});

test('가짜 시계: 서버 함수 요청은 12초 · 100초에 끊기지 않고 160초에 끊긴다', async () => {
  const clock = fakeClock();
  const net = hangingFetch();
  const f = makeFetchWithTimeout(clock.timeout, net.fn);
  const p = f(`${BASE}/functions/v1/ai-write`, { method: 'POST', body: '{}' });
  const out = p.then(() => 'resolved', (e: unknown) => (e as DOMException).name);
  clock.tick(12_000);
  assert.equal(net.signals[0].aborted, false, '12초: 서버 함수는 아직 기다린다');
  clock.tick(88_000);
  assert.equal(net.signals[0].aborted, false, '100초: 아직 기다린다');
  clock.tick(60_000);
  assert.equal(net.signals[0].aborted, true, '160초: 바닥 제한에서 끊긴다');
  assert.equal(await out, 'TimeoutError');
});

test('가짜 시계: 조회 · 로그인은 10초에 끊긴다', () => {
  const clock = fakeClock();
  const net = hangingFetch();
  const f = makeFetchWithTimeout(clock.timeout, net.fn);
  void f(`${BASE}/rest/v1/posts`).catch(() => undefined);
  void f(new Request(`${BASE}/auth/v1/token`, { method: 'POST', body: '{}' })).catch(() => undefined);
  clock.tick(9_999);
  assert.deepEqual(net.signals.map((s) => s.aborted), [false, false]);
  clock.tick(1);
  assert.deepEqual(net.signals.map((s) => s.aborted), [true, true]);
});

test('가짜 시계: 보관함 올리기는 10초를 넘겨도 기다리고 120초에 끊긴다 · 지우기는 10초', () => {
  const clock = fakeClock();
  const net = hangingFetch();
  const f = makeFetchWithTimeout(clock.timeout, net.fn);
  void f(`${BASE}/storage/v1/object/media/songdo/posts/a.pdf`, { method: 'POST', body: 'x' }).catch(() => undefined);
  void f(`${BASE}/storage/v1/object/media`, { method: 'DELETE', body: '{}' }).catch(() => undefined);
  clock.tick(10_000);
  assert.deepEqual(net.signals.map((s) => s.aborted), [false, true]);
  clock.tick(110_000);
  assert.deepEqual(net.signals.map((s) => s.aborted), [true, true]);
});

test('부르는 쪽 signal 이 먼저 끊으면 그 까닭으로 끊긴다(서버 함수)', async () => {
  const clock = fakeClock();
  const net = hangingFetch();
  const f = makeFetchWithTimeout(clock.timeout, net.fn);
  const caller = new AbortController();
  const out = f(`${BASE}/functions/v1/ai-image`, { method: 'POST', signal: caller.signal }).then(
    () => 'resolved',
    (e: unknown) => (e as Error).name,
  );
  clock.tick(30_000);
  assert.equal(net.signals[0].aborted, false);
  caller.abort(new DOMException('caller', 'AbortError'));
  assert.equal(net.signals[0].aborted, true);
  assert.equal(await out, 'AbortError');
});
