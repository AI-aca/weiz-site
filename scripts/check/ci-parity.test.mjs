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

test('verify-selftest · check-tests 는 GitHub 검사에 있다 — 예외가 아니고, ci.yml 에서 빼면 잡힌다', () => {
  for (const step of ['verify-selftest', 'check-tests']) {
    assert.equal(CI_PARITY_EXCEPT[step], undefined, `${step} 가 예외 목록에 남아 있음`);
    const cut = yml.replace(new RegExp(`record\\.mjs ${step}(?![a-z0-9-])`, 'g'), 'record.mjs removed');
    assert.notEqual(cut, yml, `${step} 가 ci.yml 에 없음`);
    assert.deepEqual(checkCiParity(local, cut).map((f) => f.step), [step]);
  }
});
