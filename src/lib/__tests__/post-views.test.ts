/**
 * 방문자 글 열람 집계(src/lib/post-views.ts, Item 156) 시험 — 가짜 환경(브라우저 · DB 없음).
 * 다섯 겹 가드(글 번호 · 미리보기 / 관리자 본인 · 자동화 · 숨은 탭 · 같은 탭 한 번)와 오류 삼킴을 본다.
 * 실행: node --test src/lib/__tests__/post-views.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUTH_KEY, VIEW_KEY_PREFIX, VIEW_RPC, createViewRecorder, type ViewEnv } from '../post-views.ts';

interface Fake {
  env: ViewEnv;
  calls: { fn: string; args: Record<string, unknown> }[];
  store: Map<string, string>;
  /** 숨은 탭에서 기다리는 듣기 */
  listeners: (() => void)[];
  set(patch: Partial<State>): void;
}
interface State {
  preview: boolean;
  automated: boolean;
  admin: boolean;
  visible: boolean;
  storageBroken: boolean;
  rpc: 'ok' | 'error' | 'throw' | 'reject';
  client: boolean;
}

function fake(init: Partial<State> = {}): Fake {
  const state: State = { preview: false, automated: false, admin: false, visible: true, storageBroken: false, rpc: 'ok', client: true, ...init };
  const calls: Fake['calls'] = [];
  const store = new Map<string, string>();
  const listeners: (() => void)[] = [];
  const storage = {
    getItem: (k: string) => {
      if (state.storageBroken) throw new Error('SecurityError');
      return store.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (state.storageBroken) throw new Error('QuotaExceededError');
      store.set(k, v);
    },
  };
  const env: ViewEnv = {
    inPreview: () => state.preview,
    automated: () => state.automated,
    adminSession: () => state.admin,
    visible: () => state.visible,
    onVisible: (fn) => listeners.push(fn),
    storage: () => storage,
    ready: () => Promise.resolve(),
    client: async () =>
      state.client
        ? {
            rpc: (fn: string, args: Record<string, unknown>) => {
              calls.push({ fn, args });
              if (state.rpc === 'throw') throw new Error('회선 끊김');
              if (state.rpc === 'reject') return Promise.reject(new Error('fetch failed'));
              return Promise.resolve({ error: state.rpc === 'error' ? { code: '42501', message: 'permission denied' } : null });
            },
          }
        : null,
  };
  return { env, calls, store, listeners, set: (patch) => Object.assign(state, patch) };
}

/** 약속 사슬(ready → client → rpc)이 끝나기를 기다린다 */
const flush = () => new Promise((r) => setTimeout(r, 0));

test('공개 글 열람: 함수 increment_post_view 를 글 번호로 한 번 부르고, 같은 탭 기록을 남긴다', async () => {
  const f = fake();
  createViewRecorder(f.env)(31);
  await flush();
  assert.deepEqual(f.calls, [{ fn: VIEW_RPC, args: { p_post_id: 31 } }]);
  assert.equal(VIEW_RPC, 'increment_post_view');
  assert.equal(f.store.get(`${VIEW_KEY_PREFIX}31`), '1');
});

test('글 번호 검사: 0 · 음수 · 소수 · NaN · 안전하지 않은 정수는 부르지 않음', async () => {
  const f = fake();
  const rec = createViewRecorder(f.env);
  for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) rec(bad);
  await flush();
  assert.deepEqual(f.calls, []);
  assert.equal(f.store.size, 0);
});

test('관리자 미리보기 · 관리자 로그인 세션 · 자동화 브라우저는 세지 않음', async () => {
  for (const patch of [{ preview: true }, { admin: true }, { automated: true }] as Partial<State>[]) {
    const f = fake(patch);
    createViewRecorder(f.env)(7);
    await flush();
    assert.deepEqual(f.calls, [], JSON.stringify(patch));
    assert.equal(f.store.size, 0, `${JSON.stringify(patch)}: 기록도 남기지 않음`);
  }
});

test('같은 탭 한 번: 같은 글을 거듭 열어도 1번, 다른 글은 각각 1번', async () => {
  const f = fake();
  const rec = createViewRecorder(f.env);
  rec(5);
  rec(5);
  await flush();
  rec(5);
  rec(6);
  await flush();
  assert.deepEqual(
    f.calls.map((c) => c.args.p_post_id),
    [5, 6],
  );
});

test('같은 탭 기록은 새 집계기(쪽 다시 읽기)에도 이어진다 — sessionStorage', async () => {
  const f = fake();
  createViewRecorder(f.env)(9);
  await flush();
  createViewRecorder(f.env)(9);
  await flush();
  assert.equal(f.calls.length, 1);
});

test('sessionStorage 를 못 쓰면 모듈 기억으로 한 번만', async () => {
  const f = fake({ storageBroken: true });
  const rec = createViewRecorder(f.env);
  rec(11);
  await flush();
  rec(11);
  rec(11);
  await flush();
  assert.equal(f.calls.length, 1);
});

test('숨은 탭: 보일 때 한 번만(듣기를 겹쳐 달지 않음)', async () => {
  const f = fake({ visible: false });
  const rec = createViewRecorder(f.env);
  rec(21);
  rec(21);
  await flush();
  assert.equal(f.calls.length, 0, '숨은 동안 부름');
  assert.equal(f.listeners.length, 1, '같은 글에 듣기가 겹침');
  f.set({ visible: true });
  f.listeners[0]();
  await flush();
  assert.deepEqual(
    f.calls.map((c) => c.args.p_post_id),
    [21],
  );
});

test('오류(권한 42501 · 던짐 · 거절 · 연결 없음)는 조용히 넘기고 처리되지 않은 거절이 없다', async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    for (const patch of [{ rpc: 'error' }, { rpc: 'throw' }, { rpc: 'reject' }, { client: false }] as Partial<State>[]) {
      const f = fake(patch);
      assert.doesNotThrow(() => createViewRecorder(f.env)(3));
      await flush();
      await flush();
      assert.equal(f.calls.length, patch.client === false ? 0 : 1, JSON.stringify(patch));
    }
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
  assert.deepEqual(unhandled, []);
});

test('환경 자체가 던져도 화면에 오류를 내지 않는다', () => {
  const f = fake();
  f.env.inPreview = () => {
    throw new Error('parent 접근 막힘');
  };
  assert.doesNotThrow(() => createViewRecorder(f.env)(1));
});

test('관리자 로그인 세션 열쇠: supabase-js 기본 이름(sb-{프로젝트}-auth-token)만', () => {
  assert.ok(AUTH_KEY.test('sb-abcdefghijklmnopqrst-auth-token'));
  assert.ok(!AUTH_KEY.test('weiz:pv:3'));
  assert.ok(!AUTH_KEY.test('sb-abc-auth-token-code-verifier'));
  assert.ok(!AUTH_KEY.test('weiz.admin.scope'));
});
