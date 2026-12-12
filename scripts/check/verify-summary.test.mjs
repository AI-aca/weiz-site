/**
 * summary.json 검증(scripts/check/verify-summary.mjs, npm run check:summary) 자가 시험 — 하네스 고도화 2차 9번.
 * 일부러 어긋난 요약을 넣어 위반 이름이 나오는지, 7조건을 모두 채운 요약만 통과하는지 본다.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadSummary, verifySummary } from './verify-summary.mjs';

const SCRIPT = fileURLToPath(new URL('./verify-summary.mjs', import.meta.url));
const HEAD = 'a'.repeat(40);

/** 7조건을 모두 채운 요약(ci-local.mjs 가 쓰는 꼴) */
const good = (over = {}) => ({
  tool: 'ci:local',
  mode: 'default',
  live: false,
  simulateFail: null,
  simulateFlaky: null,
  only: null,
  retry: true,
  ok: true,
  flaky: [],
  verdict: '전체 통과 (2단계, 3.0초)',
  commit: HEAD,
  branch: 'AI-aca/x',
  clean: true,
  dirtyFiles: [],
  seconds: 3,
  steps: [
    { name: 'build', status: 'pass', seconds: 1 },
    { name: 'unit', status: 'pass', seconds: 2 },
  ],
  ...over,
});
const codes = (s, opts = { head: HEAD, ui: false }) => verifySummary(s, opts).violations.map((v) => v.code);

function runCli(t, content, ...args) {
  const dir = mkdtempSync(path.join(tmpdir(), 'weiz-summary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'summary.json');
  if (content !== undefined) writeFileSync(file, content);
  const r = spawnSync(process.execPath, [SCRIPT, '--summary', file, '--head', HEAD, ...args], { encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

test('7조건 모두 충족 → 통과(종료 코드 0), flaky 는 채점표에 적으라고 알림', (t) => {
  assert.deepEqual(codes(good()), []);
  assert.deepEqual(codes(good({ mode: 'with-e2e+capture' })), []);
  const r = runCli(t, JSON.stringify(good({ flaky: ['posts-e2e'] })), '--no-ui');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /7조건 통과/);
  assert.match(r.out, /flaky.*posts-e2e/);
});

test('commit 이 채점할 HEAD 와 다르면 commit_mismatch(앞 7자만 같아도 실패)', () => {
  assert.deepEqual(codes(good({ commit: 'b'.repeat(40) })), ['commit_mismatch']);
  assert.deepEqual(codes(good({ commit: `${'a'.repeat(7)}${'b'.repeat(33)}` })), ['commit_mismatch']);
  assert.deepEqual(codes(good(), { head: 'aaaaaaa', ui: false }), ['commit_mismatch']);
  assert.deepEqual(codes(good({ tool: 'capture' })), ['wrong_tool']);
});

test('깨끗하지 않은 작업 폴더 · 일부만 돌린 실행 → dirty_worktree · partial_run', () => {
  assert.deepEqual(codes(good({ clean: false, dirtyFiles: [' M src/a.ts'] })), ['dirty_worktree']);
  assert.deepEqual(codes(good({ dirtyFiles: [' M src/a.ts'] })), ['dirty_worktree']);
  assert.deepEqual(codes(good({ only: ['unit'] })), ['partial_run']);
  assert.deepEqual(codes(good({ simulateFail: 'unit', ok: false, steps: [{ name: 'unit', status: 'fail' }] })), ['not_ok', 'partial_run']);
  assert.deepEqual(codes(good({ simulateFlaky: 'posts-e2e' })), ['partial_run']);
});

test('ok 가 아님 · 실패 · 건너뜀 단계 · 파일 없음 · 깨진 JSON → not_ok · missing_file · invalid_json(종료 코드 1)', (t) => {
  assert.deepEqual(codes(good({ ok: false })), ['not_ok']);
  assert.deepEqual(codes(good({ steps: [{ name: 'build', status: 'pass' }, { name: 'verify', status: 'skip' }] })), ['not_ok']);
  assert.deepEqual(codes(good({ steps: [] })), ['not_ok']);
  assert.deepEqual(loadSummary(path.join(tmpdir(), 'weiz-없는-파일', 'summary.json')).violations.map((v) => v.code), ['missing_file']);
  let r = runCli(t, undefined, '--no-ui');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[missing_file\]/);
  r = runCli(t, '{"tool": "ci:local",', '--no-ui');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[invalid_json\]/);
});

test('화면 PR(--ui)은 with-e2e 만, 비화면 PR 은 default · with-e2e — fast · admin-e2e 단독은 mode_insufficient', (t) => {
  const ui = { head: HEAD, ui: true };
  assert.deepEqual(codes(good({ mode: 'fast' }), ui), ['mode_insufficient']);
  assert.deepEqual(codes(good({ mode: 'default' }), ui), ['mode_insufficient']);
  assert.deepEqual(codes(good({ mode: 'default+capture' }), ui), ['mode_insufficient']);
  assert.deepEqual(codes(good({ mode: 'with-e2e' }), ui), []);
  assert.deepEqual(codes(good({ mode: 'with-e2e+admin' }), ui), []);
  assert.deepEqual(codes(good({ mode: 'fast' })), ['mode_insufficient']);
  assert.deepEqual(codes(good({ mode: 'admin-e2e' })), ['mode_insufficient']);
  const r = runCli(t, JSON.stringify(good({ mode: 'default' })), '--ui');
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /\[mode_insufficient\]/);
});
