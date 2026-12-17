/**
 * ci-local ↔ ci.yml 맞대기(ci-parity.mjs) 단위 시험: 지금 저장소의 두 파일이 맞고,
 * 2026-12-17 GitHub 에 넣은 verify-selftest · check-tests 는 예외 목록에 없으며 ci.yml 에서 빼면 잡힌다.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CI_PARITY_EXCEPT, checkCiParity } from './ci-parity.mjs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const local = read('scripts/ci-local.mjs');
const yml = read('.github/workflows/ci.yml');

test('저장소의 ci-local 단계는 모두 ci.yml 에 있거나 빠진 까닭이 적혀 있다', () => {
  assert.deepEqual(checkCiParity(local, yml), []);
});

test('글쓰기 시험(editor-e2e)은 ci.yml 에서 조각마다 한 갈래 — 조각 수가 editor-shard.mjs 와 같고, 조각 기록을 빼면 잡힌다', async () => {
  const { EDITOR_SHARD_TOTAL } = await import('../../src/lib/admin/__tests__/editor-shard.mjs');
  const job = /\n {2}e2e-editor:\n([\s\S]*?)(?=\n {2}[a-z0-9-]+:\n|\n# |$)/.exec(yml.replace(/\r\n/g, '\n'))?.[1] ?? '';
  assert.notEqual(job, '', 'ci.yml 에 e2e-editor 작업이 없음');
  const want = Array.from({ length: EDITOR_SHARD_TOTAL }, (_, i) => i + 1);
  assert.deepEqual(/\n\s+shard: \[([\d, ]+)\]/.exec(job)?.[1].split(',').map((s) => Number(s.trim())), want, '조각 번호 목록');
  assert.match(job, new RegExp(`EDITOR_SHARD: \\$\\{\\{ matrix\\.shard \\}\\}/${EDITOR_SHARD_TOTAL}\\n`), '조각 환경 변수');
  assert.match(job, /record\.mjs editor-e2e-shard-\$\{\{ matrix\.shard \}\} -- node src\/lib\/admin\/__tests__\/editor\.e2e\.mjs/);
  const cut = yml.replace(/record\.mjs editor-e2e-shard-/g, 'record.mjs removed-');
  assert.deepEqual(checkCiParity(local, cut).map((f) => f.step), ['editor-e2e']);
});

test('verify-selftest · check-tests 는 GitHub 검사에 있다 — 예외가 아니고, ci.yml 에서 빼면 잡힌다', () => {
  for (const step of ['verify-selftest', 'check-tests']) {
    assert.equal(CI_PARITY_EXCEPT[step], undefined, `${step} 가 예외 목록에 남아 있음`);
    const cut = yml.replace(new RegExp(`record\\.mjs ${step}(?![a-z0-9-])`, 'g'), 'record.mjs removed');
    assert.notEqual(cut, yml, `${step} 가 ci.yml 에 없음`);
    assert.deepEqual(checkCiParity(local, cut).map((f) => f.step), [step]);
  }
});
