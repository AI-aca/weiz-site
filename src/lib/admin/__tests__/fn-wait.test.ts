/**
 * 서버 함수를 부르는 쪽 제한과 연결(../../supabase.ts)의 바닥 제한 관계 시험 — 네트워크 없음.
 * 바닥 제한이 부르는 쪽 제한보다 짧으면 "응답이 늦어" 안내 대신 통신 오류가 먼저 보인다(2026-12-17 10.0초 끊김과 같은 꼴).
 * 실행: node --test src/lib/admin/__tests__/fn-wait.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FUNCTION_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from '../../supabase.ts';
import { AI_WAIT_MS } from '../ai-write.ts';
import { AI_IMAGE_WAIT_MS } from '../ai-image.ts';
import { ACCOUNTS_WAIT_MS } from '../accounts.ts';

test('바닥 제한(서버 함수 160초)은 부르는 쪽 제한보다 길다 — 부르는 쪽의 "늦음" 안내가 먼저 온다', () => {
  for (const [name, ms] of Object.entries({ AI_WAIT_MS, AI_IMAGE_WAIT_MS, ACCOUNTS_WAIT_MS })) {
    assert.ok(FUNCTION_TIMEOUT_MS > ms, `${name} ${ms}ms 가 바닥 제한 ${FUNCTION_TIMEOUT_MS}ms 보다 길다`);
  }
});

test('AI 를 부르는 쪽 제한은 서버가 AI 를 멈추는 110초보다 길고, 공통 10초보다 길다', () => {
  for (const [name, ms] of Object.entries({ AI_WAIT_MS, AI_IMAGE_WAIT_MS })) {
    assert.ok(ms > 110_000, `${name} ${ms}ms`);
    assert.ok(ms > REQUEST_TIMEOUT_MS, name);
  }
  assert.ok(ACCOUNTS_WAIT_MS > REQUEST_TIMEOUT_MS, '계정 함수(초대 메일)는 예전 공통 10초보다 길게');
});
