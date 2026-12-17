/**
 * AI 스위치 읽기(../ai-switch.ts readAiEnabled — 관리자 점검 1218 F1): false 일 때만 꺼짐, 못 읽음 · 줄 없음 · 모양이 다름 · 늦음은 null.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AI_OFF_TEXT, readAiEnabled } from '../ai-switch.ts';
import { ADM_TEXT } from '../editor/admission-fields.ts';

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

test('AI 꺼짐 문구: 입시정보 꺼짐 안내 · 자료로 만들기 메모 유지 안내가 준비되어 있고, 입시정보 꺼짐 칸 안내에는 AI 문구가 없다', () => {
  assert.match(AI_OFF_TEXT.writeAdmission, /미리보기/);
  assert.match(AI_OFF_TEXT.makeFromKeep, /메모/);
  for (const text of [ADM_TEXT.introOff, ADM_TEXT.schedulesHelpOff, ADM_TEXT.referenceHelpOff]) {
    assert.doesNotMatch(text, /AI/, `입시정보 꺼짐 문구에 AI 남음: ${text}`);
  }
});
