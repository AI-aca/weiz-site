/**
 * AI 스위치 읽기(../ai-switch.ts readAiEnabled — 관리자 점검 1218 F1): false 일 때만 꺼짐, 못 읽음 · 줄 없음 · 모양이 다름 · 늦음은 null.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readAiEnabled } from '../ai-switch.ts';

/** 가짜 Supabase: from('ai_limits').select('enabled').eq('id', 1).maybeSingle() 만 */
function fake(reply: () => Promise<{ data: unknown; error: unknown }>, seen: string[] = []): SupabaseClient {
  return {
    from: (table: string) => ({
      select: (cols: string) => ({
        eq: (col: string, v: unknown) => ({
          maybeSingle: () => {
            seen.push(`${table}:${cols}:${col}=${String(v)}`);
            return reply();
          },
        }),
      }),
    }),
  } as unknown as SupabaseClient;
}

test('readAiEnabled: enabled 값 그대로(true · false), ai_limits.enabled 한 칸만 읽는다', async () => {
  const seen: string[] = [];
  assert.equal(await readAiEnabled(fake(async () => ({ data: { enabled: false }, error: null }), seen)), false);
  assert.equal(await readAiEnabled(fake(async () => ({ data: { enabled: true }, error: null }))), true);
  assert.deepEqual(seen, ['ai_limits:enabled:id=1']);
});

test('readAiEnabled: 못 읽음 · 줄 없음 · 모양이 다름 · 던짐 · 늦음은 null(꺼짐으로 단정하지 않음)', async () => {
  assert.equal(await readAiEnabled(fake(async () => ({ data: null, error: { message: 'permission denied' } }))), null);
  assert.equal(await readAiEnabled(fake(async () => ({ data: null, error: null }))), null);
  assert.equal(await readAiEnabled(fake(async () => ({ data: { enabled: 'false' }, error: null }))), null);
  assert.equal(await readAiEnabled(fake(async () => ({ data: {}, error: null }))), null);
  assert.equal(await readAiEnabled(fake(async () => Promise.reject(new Error('network')))), null);
  const late = fake(() => new Promise((r) => setTimeout(() => r({ data: { enabled: false }, error: null }), 200)));
  assert.equal(await readAiEnabled(late, 20), null);
});
