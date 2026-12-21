/**
 * 설명회 메모 제목 읽기(readEventTitle) 고정 묶음 32개(PR #287 재채점 Gx8Tn3Wq6Rb1Kz5 의 26개 + 숫자 · 점으로 시작하는 줄 6개 — ./event-title-set.mjs).
 * 화면 원본(../memo-parse.ts)과 서버 복사본(supabase/functions/ai-extract/memo-rules.ts) 둘 다 같은 결과여야 한다.
 * want: 'name:<값>' 확인 없이 그 값 | 'guess' 노란 칸 | 'guess:<값>' 노란 칸에 그 값 | 'none' 제목 없음 | 'a|b' 둘 중 하나 | 'not:<값>' 확인 없이 그 값이 아니어야
 * 따로: node --test src/lib/admin/__tests__/event-title-set.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as screen from '../memo-parse.ts';
import * as server from '../../../../supabase/functions/ai-extract/memo-rules.ts';
import { LIMITS, PREV, REAL } from './event-title-set.mjs';

const BASE = { base: '2026-12-21' };
const SET = [...PREV, ...REAL, ...LIMITS].map(([id, memo, want]) => [id, memo, want] as [string, string, string]);

function got(read: (memo: string, o: { base: string }) => { title?: { value: string; guess: readonly string[] } }, memo: string): string {
  const t = read(memo, BASE).title;
  return !t ? 'none' : t.guess.length ? `guess:${t.value}` : `name:${t.value}`;
}
const pass = (want: string, g: string) =>
  want.split('|').some((w) => (w.startsWith('not:') ? g !== `name:${w.slice(4)}` : w === 'guess' ? g.startsWith('guess:') : w === g));

test('고정 묶음은 32개(지난 보고 14 + 운영실 메모 꼴 12 + 숫자 · 점으로 시작하는 줄 6)', () => {
  assert.equal(SET.length, 32);
  assert.equal(new Set(SET.map((x) => x[0])).size, 32);
});

for (const [name, read] of [
  ['화면 원본 memo-parse.ts', screen.readEvent],
  ['서버 복사본 memo-rules.ts', server.readEvent],
] as const) {
  test(`${name}: 고정 묶음 32개가 모두 기대와 맞다`, () => {
    const bad = SET.map(([id, memo, want]) => ({ id, want, got: got(read, memo) })).filter((x) => !pass(x.want, x.got));
    assert.deepEqual(bad, []);
  });
}

test('화면 원본과 서버 복사본의 제목 결과(값 · 짐작)가 32개 모두 같다', () => {
  for (const [id, memo] of SET) assert.deepEqual(server.readEvent(memo, BASE).title, screen.readEvent(memo, BASE).title, id);
});
