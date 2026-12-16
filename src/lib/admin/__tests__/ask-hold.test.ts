/**
 * 진한 단추 한 종류 규칙(../ask-hold.ts, flow-fix-d (가)) 시험:
 * - holdOf: 이름 물음이 답을 기다리면 보내기 · 쓰기 단추를 옅게 + [다음]을 그 안내로 막고, 되묻기만 열려 있으면 [다음]만 막는다.
 * - 물음 상자(askBox · questionBox)를 그리는 관리자 화면은 모두 applyHold 로 단추 모양을 맞춘다(새 화면이 빠뜨리지 않게).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { holdOf } from '../ask-hold.ts';

test('holdOf: 이름 물음이 먼저, 되묻기는 [다음]만, 둘 다 없으면 원래대로', () => {
  assert.deepEqual(holdOf(null, null), { dim: false, reason: null });
  assert.deepEqual(holdOf('ask-1-help', null), { dim: true, reason: 'ask-1-help' });
  assert.deepEqual(holdOf('ask-1-help', 'look-ask-help'), { dim: true, reason: 'ask-1-help' }, '이름 물음 안내가 먼저');
  assert.deepEqual(holdOf(null, 'look-ask-help'), { dim: false, reason: 'look-ask-help' }, '되묻기 상자의 [이 답으로 글 만들기]는 진한 채');
  assert.deepEqual(holdOf(''), { dim: true, reason: '' }, '안내 글 id 를 못 찾아도 막는다');
});

test('물음 상자를 그리는 화면은 모두 applyHold 로 [다음] · 진한 단추를 맞춘다', () => {
  const dir = new URL('../screens/', import.meta.url);
  const screens = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  const withBox = screens.filter((f) => /\b(askBox|questionBox)\(/.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(withBox.sort(), ['make-from-input.ts', 'make-from.ts', 'write.ts']);
  for (const f of withBox) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.match(src, /applyHold\(/, `${f}: 물음 상자가 있는데 applyHold 가 없음`);
    assert.match(src, /waitingAsk\(/, `${f}: 답을 기다리는 이름 물음을 보지 않음`);
  }
  // 수업 살펴보기 되묻기 [이 답으로 글 만들기] · 글 만들기 [AI 로 글 만들기] · [이 글 쓰기] · 자료로 만들기 [읽기]는 옅게 할 단추로 표시
  const write = readFileSync(new URL('write.ts', dir), 'utf8');
  assert.ok((write.match(/HOLD_PRIMARY|holdBtn\(/g) ?? []).length >= 5, 'write.ts 진한 단추 표시가 모자람');
  assert.match(readFileSync(new URL('make-from-input.ts', dir), 'utf8'), /\[HOLD_PRIMARY\]/);
  assert.match(readFileSync(new URL('../ai-question.ts', import.meta.url), 'utf8'), /\[HOLD_PRIMARY\]/);
  // 물음 상자 안내 글에 id(막힌 [다음]이 까닭으로 읽는다) · 답할 때마다 onDrawn
  const ask = readFileSync(new URL('../ai-ask.ts', import.meta.url), 'utf8');
  assert.match(ask, /'data-ai-ask-help': ''/);
  assert.match(ask, /o\.onDrawn\?\.\(\)/);
});
