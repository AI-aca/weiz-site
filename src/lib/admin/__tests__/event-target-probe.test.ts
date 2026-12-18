/**
 * 대상 학년 · 재원생 대상 칸 확인(event-pair.ts probeEventTargetCols, PR #250 재채점 막음 #1).
 * 칸이 있을 때만 true. 칸 없음(42703) · 읽기 실패 · 던진 오류 · 늦은 응답(기본 11초)은 모두 false — "있다"고 치지 않는다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { EVENT_TARGET_PROBE_MS, probeEventTargetCols } from '../event-pair.ts';

type Reply = { data: unknown; error: { code?: string; message: string } | null };

/** from('events').select(cols).limit(n) 만 흉내 — 고른 칸 · 줄 수를 남긴다 */
function fake(answer: () => Promise<Reply>): { client: SupabaseClient; asked: { table: string; cols: string; limit: number }[] } {
  const asked: { table: string; cols: string; limit: number }[] = [];
  const client = {
    from: (table: string) => ({
      select: (cols: string) => ({
        limit: (n: number) => {
          asked.push({ table, cols, limit: n });
          return answer();
        },
      }),
    }),
  } as unknown as SupabaseClient;
  return { client, asked };
}

test('칸 확인: 오류 없이 답이 오면 true — 두 칸만 1줄까지 읽는다', async () => {
  const f = fake(async () => ({ data: [], error: null }));
  assert.equal(await probeEventTargetCols(f.client), true);
  assert.deepEqual(f.asked, [{ table: 'events', cols: 'target_grades,enrolled_only', limit: 1 }]);
});

test('칸 확인: 칸 없는 DB(42703) · 권한 · 읽기 실패 · 던진 오류는 false', async () => {
  for (const error of [
    { code: '42703', message: 'column events.target_grades does not exist' },
    { code: '42501', message: 'permission denied for table events' },
    { message: 'Failed to fetch' },
  ]) {
    assert.equal(await probeEventTargetCols(fake(async () => ({ data: null, error })).client), false, error.message);
  }
  assert.equal(await probeEventTargetCols(fake(async () => Promise.reject(new Error('network'))).client), false);
});

test('칸 확인: 기다리는 시간은 11초, 넘기면 false(늦게 온 true 는 버린다)', async (t) => {
  assert.equal(EVENT_TARGET_PROBE_MS, 11_000);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer: (r: Reply) => void = () => {};
  const f = fake(() => new Promise<Reply>((r) => (answer = r)));
  const p = probeEventTargetCols(f.client);
  t.mock.timers.tick(10_999);
  await Promise.resolve();
  let settled: boolean | null = null;
  void p.then((v) => (settled = v));
  await Promise.resolve();
  assert.equal(settled, null, '11초 전에는 기다린다');
  t.mock.timers.tick(1);
  assert.equal(await p, false, '11초가 지나면 잠근 쪽(false)');
  answer({ data: [], error: null });
  assert.equal(await p, false, '늦게 온 답은 버린다');
});

test('칸 확인: 11초 안에 온 답은 그대로', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer: (r: Reply) => void = () => {};
  const p = probeEventTargetCols(fake(() => new Promise<Reply>((r) => (answer = r))).client);
  t.mock.timers.tick(10_000);
  answer({ data: [{ target_grades: [], enrolled_only: false }], error: null });
  assert.equal(await p, true);
});
