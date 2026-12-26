/**
 * 창 안 예약 시험 조각 나누기(reserve-shard.mjs) 단위 시험: 조각의 합이 전체 · 겹침 0 · 고른 무게.
 * reserve.e2e.mjs 는 브라우저를 띄우므로 불러오지 않고 글로 읽는다. 실제 건수의 합은 CI 기록의 "창 안 예약 시험 조각" 줄로 본다.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HEAVY, RESERVE_SHARD_TOTAL, parseReserveShard, secondsOf, shardTests } from './reserve-shard.mjs';

const src = readFileSync(new URL('./reserve.e2e.mjs', import.meta.url), 'utf8');
/** 시험 이름(글로 읽은 것 — 되풀이로 만드는 시험은 앞부분 하나) */
const names = [...src.matchAll(/^\s*test\((['"`])(.+?)\1/gm)].map((m) => m[2]);
const shards = Array.from({ length: RESERVE_SHARD_TOTAL }, (_, i) => ({ index: i + 1, total: RESERVE_SHARD_TOTAL }));
const run = (list, shard) => {
  const got = [];
  const { test: t, count } = shardTests((name) => got.push(name), shard);
  for (const n of list) t(n, () => undefined);
  return { got, count };
};

test('RESERVE_SHARD 읽기: 비면 전체, 틀린 값은 오류', () => {
  for (const none of [undefined, '', '  ']) assert.equal(parseReserveShard(none), null);
  for (const s of shards) assert.deepEqual(parseReserveShard(` ${s.index} / ${s.total} `), s);
  const n = RESERVE_SHARD_TOTAL;
  for (const bad of [`0/${n}`, `${n + 1}/${n}`, `1/${n + 1}`, '1', 'a/b', `1/${n}/3`]) assert.throws(() => parseReserveShard(bad), /RESERVE_SHARD/, bad);
});

test('조각의 합 = 전체, 겹침 0, 차례 그대로(이름이 같은 시험이 있어도)', () => {
  assert.ok(names.length > 40, `시험 이름 ${names.length}개`);
  const list = [...names, names[0], names[0]];
  assert.deepEqual(run(list, null).got, list, '조각이 없으면 전체');
  const parts = shards.map((s) => run(list, s));
  assert.deepEqual(parts.flatMap((p) => p.got).sort(), [...list].sort());
  for (const p of parts) {
    assert.ok(p.got.length > 0, '빈 조각');
    assert.deepEqual(p.count, { mine: p.got.length, other: list.length - p.got.length });
  }
});

test('시험에 옵션(시간 제한 등)을 함께 적어도 내용 · 옵션이 그대로 넘어간다(PR 354 채점 −1.5)', () => {
  const got = [];
  const { test: t } = shardTests((...args) => got.push(args), null);
  const body = () => undefined;
  t('옵션 있음', { timeout: 1000 }, body);
  t('옵션 없음', body);
  assert.deepEqual(got, [['옵션 있음', { timeout: 1000 }, body], ['옵션 없음', body]]);
});

test('조각마다 무게가 비슷하다(가장 무거운 시험 하나 안쪽 차이) · HEAVY 에 적은 시험은 실제로 있다', () => {
  const load = shards.map((s) => run(names, s).got.reduce((sum, n) => sum + secondsOf(n), 0));
  assert.ok(Math.max(...load) - Math.min(...load) <= Math.max(...HEAVY.map(([, s]) => s)), load.join(' · '));
  for (const [part] of HEAVY) assert.ok(src.includes(part), `HEAVY "${part}" 와 맞는 시험이 reserve.e2e.mjs 에 없음`);
});

test('reserve.e2e.mjs 의 시험은 모두 나누기를 거친다(node:test 의 test 를 바로 쓰지 않음)', () => {
  assert.match(src, /import \{ test as nodeTest, before, after, afterEach \} from 'node:test';/);
  assert.match(src, /const \{ test, count \} = shardTests\(nodeTest, SHARD\);/);
  assert.equal(src.match(/\bnodeTest\b/g).length, 2, 'nodeTest 는 들여오기와 나누기 두 곳에만');
});
