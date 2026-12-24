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

test('창 안 예약 시험(reserve-e2e)도 조각마다 한 갈래 — 조각 수가 reserve-shard.mjs 와 같고, 같은 갈래의 예약 폼 · 정기 휴무 시험은 있는 조각에서 한 번만 돈다', async () => {
  const { RESERVE_SHARD_TOTAL } = await import('../../src/components/posts/tests/reserve-shard.mjs');
  const job = /\n {2}e2e-forms:\n([\s\S]*?)(?=\n {2}[a-z0-9-]+:\n|\n {2}# |$)/.exec(yml.replace(/\r\n/g, '\n'))?.[1] ?? '';
  const want = Array.from({ length: RESERVE_SHARD_TOTAL }, (_, i) => i + 1);
  assert.deepEqual(/\n\s+shard: \[([\d, ]+)\]/.exec(job)?.[1].split(',').map((s) => Number(s.trim())), want, '조각 번호 목록');
  assert.match(job, new RegExp(`RESERVE_SHARD: \\$\\{\\{ matrix\\.shard \\}\\}/${RESERVE_SHARD_TOTAL}\\n`), '조각 환경 변수');
  assert.match(job, /record\.mjs reserve-e2e-shard-\$\{\{ matrix\.shard \}\} -- node --test --test-concurrency=1 src\/components\/posts\/tests\/reserve\.e2e\.mjs/);
  const once = [...job.matchAll(/matrix\.shard == (\d+)/g)].map((m) => Number(m[1]));
  assert.equal(once.length, 2, '한 번만 도는 시험 2개(예약 폼 · 정기 휴무 칸 빌드)');
  for (const n of once) assert.ok(want.includes(n), `없는 조각 ${n} — 그 시험은 아무 데서도 돌지 않는다`);
  const cut = yml.replace(/record\.mjs reserve-e2e-shard-/g, 'record.mjs removed-');
  assert.deepEqual(checkCiParity(local, cut).map((f) => f.step), ['reserve-e2e']);
});

test('품질 채점(score)은 결과를 올리는 갈래를 모두 기다린다(빠지면 그 갈래 기록 없이 채점할 수 있다)', () => {
  const text = yml.replace(/\r\n/g, '\n');
  const jobs = text.slice(text.indexOf('\njobs:\n') + 6).split(/\n(?= {2}[a-z0-9-]+:\n)/).map((t) => t.replace(/^\n/, ''));
  const uploads = jobs.filter((t) => /- [*&]upload-part\n/.test(`${t}\n`)).map((t) => /^ {2}([a-z0-9-]+):/.exec(t)[1]);
  assert.ok(uploads.length >= 13, uploads.join(', '));
  const needs = /\n {4}needs: \[([^\]]+)\]/.exec(text)[1].split(',').map((s) => s.trim());
  assert.deepEqual([...needs].sort(), [...uploads].sort());
});

test('품질 채점이 아는 조각 수(SHARD_TOTALS)는 ci.yml 에서 조각으로 기록하는 시험 · 조각 번호와 같다', async () => {
  const { SHARD_TOTALS } = await import('../quality/score.mjs');
  const jobs = yml.replace(/\r\n/g, '\n').split(/\n(?= {2}[a-z0-9-]+:\n)/);
  const found = {};
  for (const job of jobs) {
    const nums = /\n\s+shard: \[([\d, ]+)\]/.exec(job)?.[1].split(',').map((s) => Number(s.trim()));
    for (const m of job.matchAll(/record\.mjs ([a-z0-9-]+)-shard-\$\{\{ matrix\.shard \}\}/g)) {
      assert.deepEqual(nums, nums?.map((_, i) => i + 1), m[1]);
      found[m[1]] = nums.length;
    }
  }
  assert.deepEqual(found, SHARD_TOTALS);
});

test('품질 채점이 기다리는 기록(SINGLE_RUNS)은 ci.yml 이 조각 없이 남기는 기록과 같다 — 시험을 더하거나 빼면 목록도 고친다', async () => {
  const { SINGLE_RUNS, SHARD_TOTALS, UNCOUNTED_RUNS, PRINTED_COUNTS } = await import('../quality/score.mjs');
  const found = [...yml.matchAll(/^[^#\n]*record\.mjs ([a-z0-9-]+) -- /gm)].map((m) => m[1]);
  assert.deepEqual([...found].sort(), [...SINGLE_RUNS].sort());
  const known = new Set([...SINGLE_RUNS, ...Object.keys(SHARD_TOTALS)]);
  assert.deepEqual([...UNCOUNTED_RUNS, ...Object.keys(PRINTED_COUNTS)].filter((n) => !known.has(n)), [], '없어진 이름');
  // 시험을 세지 않는 이름은 시험이 아닌 것만: 진짜 시험을 넣으면 0개로 끝나도 초록이 된다(PR 363 채점 감점 1)
  assert.deepEqual([...UNCOUNTED_RUNS].sort(), ['build', 'check-lint', 'check-rules', 'check-style', 'check-tests', 'check-types', 'launch-build', 'verify']);
});

test('실패를 삼키는 꼴(|| true · || : · || exit 0 · set +e)은 ci.yml 에 없고, 채점은 정해 둔 명령 그대로다(PR 363 채점 감점 2)', () => {
  const text = yml.replace(/\r\n/g, '\n').replace(/^\s*#.*$/gm, '');
  const swallow = (t) => t.split('\n').filter((l) => /\|\|\s*(?:true|:|exit 0|echo)(?=\s|$|"|')|;\s*(?:true|exit 0)\s*$|\bset \+e\b/.test(l));
  assert.deepEqual(swallow(text), []);
  assert.match(text, /\n {8}run: npm run score -- --ci\n/);
  assert.equal(swallow(text.replace('npm run score -- --ci', 'npm run score -- --ci || true')).length, 1);
});

/** "실패해도 이어서"를 붙인 자리의 단계 이름(단계가 아니라 갈래에 붙었으면 "갈래") */
const carriesOn = (text) => {
  const out = [];
  let step = '';
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (/^ {2}[a-z0-9-]+:$/.test(line)) step = '갈래';
    if (/^ {6}- /.test(line)) step = '';
    step = /^ {6}(?:- | {2})name: (.+)$/.exec(line)?.[1] ?? step;
    if (/^\s*(?:- )?continue-on-error:/.test(line)) out.push(step);
  }
  return out;
};

test('"실패해도 이어서"(continue-on-error)는 실패로 치지 않기로 한 두 단계에만 — 채점 · 시험 단계에 붙으면 잡힌다(PR 357 채점 감점 4)', () => {
  const ALLOWED = ['Lighthouse 기록(실패로 치지 않음)', 'verify 묶음 합치기'];
  assert.deepEqual(carriesOn(yml), ALLOWED);
  const on = yml.replace(/\r\n/g, '\n').replace('        run: npm run score -- --ci', '        continue-on-error: true\n        run: npm run score -- --ci');
  assert.deepEqual(carriesOn(on), [...ALLOWED, '품질 채점(기계 칸, 결과 reports/quality/score.md)']);
  const job = yml.replace(/\r\n/g, '\n').replace('    name: 품질 채점(기계 칸)\n', '    name: 품질 채점(기계 칸)\n    continue-on-error: true\n');
  assert.deepEqual(carriesOn(job), [ALLOWED[0], '갈래', ALLOWED[1]]);
});

test('품질 채점(score)은 점수표를 올린 뒤 맨 끝에서 앞 갈래 결과를 본다 — 조각 하나가 떨어지면 이 칸도 빨갛다', () => {
  const job = /\n {2}score:\n([\s\S]*)$/.exec(yml.replace(/\r\n/g, '\n'))[1];
  assert.match(job, /name: reports\n[\s\S]*\n {6}- name: [^\n]+\n {8}if: always\(\)\n {8}env:\n {10}NEEDS: \$\{\{ toJSON\(needs\) \}\}\n {8}run: node scripts\/quality\/needs\.mjs\s*$/);
});

test('verify-selftest · check-tests 는 GitHub 검사에 있다 — 예외가 아니고, ci.yml 에서 빼면 잡힌다', () => {
  for (const step of ['verify-selftest', 'check-tests']) {
    assert.equal(CI_PARITY_EXCEPT[step], undefined, `${step} 가 예외 목록에 남아 있음`);
    const cut = yml.replace(new RegExp(`record\\.mjs ${step}(?![a-z0-9-])`, 'g'), 'record.mjs removed');
    assert.notEqual(cut, yml, `${step} 가 ci.yml 에 없음`);
    assert.deepEqual(checkCiParity(local, cut).map((f) => f.step), [step]);
  }
});
