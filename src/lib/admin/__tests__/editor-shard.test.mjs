/**
 * 글쓰기 시험 조각 나누기(editor-shard.mjs) 단위 시험: 조각 1/3 ~ 3/3 의 합이 editor.e2e.mjs 의 묶음 전부이고 겹치는 묶음이 없다.
 * editor.e2e.mjs 는 브라우저를 띄우므로 불러오지 않고 글로 읽는다(묶음 이름 · 감싸지 않은 모듈 호출).
 * 시나리오 이름 단위의 확인은 EDITOR_LIST=1 EDITOR_SHARD=1/3 ~ 3/3 으로 목록을 찍어 본다(가짜 글 빌드 필요 — 이 시험 밖).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EDITOR_GROUPS, EDITOR_SHARD_TOTAL, inShard, parseShard } from './editor-shard.mjs';

const src = readFileSync(new URL('./editor.e2e.mjs', import.meta.url), 'utf8');
const groupsInSource = [...src.matchAll(/\bgroup\('([a-z0-9-]+)'/g)].map((m) => m[1]);
const all = Object.keys(EDITOR_GROUPS);
const shards = Array.from({ length: EDITOR_SHARD_TOTAL }, (_, i) => ({ index: i + 1, total: EDITOR_SHARD_TOTAL }));

test('EDITOR_SHARD 읽기: 비면 전체, 1/3 ~ 3/3 만 받고 틀린 값은 오류', () => {
  assert.equal(parseShard(undefined), null);
  assert.equal(parseShard(''), null);
  assert.equal(parseShard('  '), null);
  assert.deepEqual(parseShard('1/3'), { index: 1, total: 3 });
  assert.deepEqual(parseShard(' 2 / 3 '), { index: 2, total: 3 });
  assert.deepEqual(parseShard('3/3'), { index: 3, total: 3 });
  for (const bad of ['0/3', '4/3', '1/2', '1', 'a/b', '1/2/3', '-1/3']) assert.throws(() => parseShard(bad), /EDITOR_SHARD/, bad);
});

test('editor.e2e.mjs 의 묶음은 EDITOR_GROUPS 와 같다(빠짐 · 남음 · 두 번 없음)', () => {
  assert.match(src, /let current = 'editor';/, '이 파일 시나리오의 묶음 editor');
  assert.equal(new Set(groupsInSource).size, groupsInSource.length, `같은 묶음 이름을 두 번 씀: ${groupsInSource}`);
  assert.deepEqual(['editor', ...groupsInSource].sort(), [...all].sort());
});

test('editor.e2e.mjs 의 모듈 시나리오 호출은 모두 group(…) 안에 있다', () => {
  const bare = src.split(/\r?\n/).filter((l) => /^\s*await\s+\w+Scenarios\(/.test(l));
  assert.deepEqual(bare, [], 'group 으로 감싸지 않은 호출은 editor 묶음으로 잘못 나뉜다');
  const imported = [...src.matchAll(/^import \{ (\w+Scenarios) \} from/gm)].map((m) => m[1]);
  const wrapped = [...src.matchAll(/group\('[a-z0-9-]+', \(\) => (\w+Scenarios)\(/g)].map((m) => m[1]);
  assert.deepEqual([...wrapped].sort(), [...imported].sort(), '불러온 시나리오 모듈마다 group 하나');
});

test('조각 1/3 + 2/3 + 3/3 = 전체 묶음, 겹침 0, 빈 조각 없음', () => {
  for (const [g, n] of Object.entries(EDITOR_GROUPS)) assert.ok(Number.isInteger(n) && n >= 1 && n <= EDITOR_SHARD_TOTAL, `${g}: 조각 번호 ${n}`);
  const picked = shards.map((s) => all.filter((g) => inShard(g, s)));
  for (const [i, gs] of picked.entries()) assert.ok(gs.length > 0, `조각 ${i + 1} 이 비었음`);
  const flat = picked.flat();
  assert.equal(flat.length, all.length, '겹치는 묶음이 있음');
  assert.deepEqual([...flat].sort(), [...all].sort(), '빠진 묶음이 있음');
  // 조각이 없으면 전체
  assert.deepEqual(all.filter((g) => inShard(g, null)), all);
});

/** editor.e2e.mjs 의 group 함수 본문을 그대로 꺼내 SHARD 만 바꿔 만든다(브라우저 없이 실제 코드로 확인) */
const groupSrc = /^async function group\(name, run\) \{\r?\n[\s\S]*?\r?\n\}/m.exec(src)?.[0];
function makeGroup(SHARD, GROUP_ONLY = null) {
  return new Function('inShard', 'SHARD', 'GROUP_ONLY', `let current = 'editor';\n${groupSrc}\nreturn group;`)(inShard, SHARD, GROUP_ONLY);
}

test('group(): 다른 조각 묶음은 모듈 run() 을 부르지 않고, 조각이 없으면 모두 부른다', async () => {
  assert.ok(groupSrc, 'editor.e2e.mjs 에 async function group(name, run) 이 없음');
  for (const shard of [null, ...shards]) {
    const group = makeGroup(shard);
    const ran = [];
    for (const g of all.filter((x) => x !== 'editor')) await group(g, async () => ran.push(g));
    const want = all.filter((g) => g !== 'editor' && inShard(g, shard));
    assert.deepEqual(ran, want, `조각 ${shard ? `${shard.index}/${shard.total}` : '없음'}`);
  }
  // 조각 1/3 에서 write-facts(2번 조각) 모듈은 불리지 않는다 — 빈 taps.json · 폴더 · 가짜 사진 준비가 돌지 않음
  let called = false;
  await makeGroup({ index: 1, total: 3 })('write-facts', async () => {
    called = true;
  });
  assert.equal(called, false);
  // EDITOR_GROUP(혼자 돌리기 — 한 번에 10분 안으로 나눌 때): 적은 묶음만 부른다
  const ran = [];
  const only = makeGroup(null, ['write', 'newsletter']);
  for (const g of all.filter((x) => x !== 'editor')) await only(g, async () => ran.push(g));
  assert.deepEqual(ran, all.filter((g) => g === 'write' || g === 'newsletter'));
});

test('group(): 모르는 묶음은 조각이 있든 없든 run() 전에 오류', async () => {
  for (const shard of [null, ...shards]) {
    let called = false;
    await assert.rejects(
      makeGroup(shard)('no-such-group', async () => {
        called = true;
      }),
      /EDITOR_GROUPS/,
    );
    assert.equal(called, false);
  }
});

test('모르는 묶음은 조각이 있든 없든 오류', () => {
  assert.throws(() => inShard('no-such-group', null), /EDITOR_GROUPS/);
  assert.throws(() => inShard('no-such-group', { index: 1, total: 3 }), /EDITOR_GROUPS/);
});
