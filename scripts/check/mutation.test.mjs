/**
 * 헛시험 잡기(scripts/check-mutation.mjs, npm run check:tests) 자가 시험 — 하네스 고도화 2차 5번.
 * 임시 git 저장소에 "기준(main) → 작업 브랜치" 커밋을 만들어 실제로 돌려 본다:
 *   1. 느슨한 시험(소스를 되돌려도 통과) → 실패(종료 코드 1)
 *   2. 바뀐 값을 정확히 보는 시험(되돌리면 실패) → 통과(종료 코드 0)
 *   3. 원래 작업 폴더(미커밋 · 미추적 파일, node_modules 정션 대상)를 건드리지 않고 임시 worktree 를 모두 지움
 *   4. 예외: 문서 전용 skip · 새 파일 전용 skip · --allow-refactor · Refactor-Only 트레일러 warn(모두 종료 코드 0)
 *   4-2. 주석 · 빈 줄만 바뀐 소스는 되돌리지 않음 — 글자열 · 정규식 · 코드가 함께 바뀐 것은 여전히 되돌려 헛시험을 잡음
 *   5. 정적 헛단언 4종(assert.ok(true) · assert.equal(x, x) · 단언 없는 test() · 빈 catch 삼킴)
 * 시험 표본은 글자열로 적는다(check-mutation 은 글자열 안을 보지 않으므로 이 파일 자체는 걸리지 않는다).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as mutation from '../check-mutation.mjs';

const { classify, staticFindings } = mutation;

const SCRIPT = fileURLToPath(new URL('../check-mutation.mjs', import.meta.url));

function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('GIT_')) delete env[k];
  return { ...env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_TERMINAL_PROMPT: '0' };
}

/** 임시 저장소: main 에 소스 하나(값 'old'), 작업 브랜치 feat 로 옮겨 둔다 */
function makeRepo(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'weiz-mut-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = cleanEnv();
  const git = (...a) => {
    const r = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stdout}${r.stderr}`);
    return r.stdout.trim();
  };
  const write = (rel, text) => {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  };
  git('init', '-q', '-b', 'main');
  write('.gitignore', 'node_modules/\n');
  write('src/lib/value.mjs', "export function value() {\n  return 'old';\n}\n");
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'feat');
  const commit = (msg) => {
    git('add', '-A');
    git('commit', '-q', '-m', msg);
  };
  const run = (...args) => {
    const r = spawnSync(process.execPath, [SCRIPT, '--repo', dir, '--base', 'main', '--json', ...args], { cwd: dir, env, encoding: 'utf8' });
    let summary = null;
    try {
      summary = JSON.parse(r.stdout);
    } catch {
      /* 아래 assert 가 출력을 보여 준다 */
    }
    return { code: r.status, summary, out: `${r.stdout}${r.stderr}` };
  };
  return { dir, git, write, commit, run };
}

const FIX = "export function value() {\n  return 'new';\n}\n";

test('헛시험: 소스를 되돌려도 통과하는 느슨한 시험 → 실패(종료 코드 1) + 통과해 버린 시험 목록', (t) => {
  const r = makeRepo(t);
  r.write('src/lib/value.mjs', FIX);
  r.write('src/lib/value.test.mjs', "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { value } from './value.mjs';\ntest('글자를 돌려준다', () => {\n  assert.equal(typeof value(), 'string');\n});\n");
  r.commit('느슨한 시험');
  const res = r.run();
  assert.equal(res.code, 1, res.out);
  assert.equal(res.summary.stage2.status, 'fail', res.out);
  assert.deepEqual(res.summary.stage2.passedTests, ['src/lib/value.test.mjs']);
  assert.deepEqual(res.summary.static, [], '정적 헛단언은 없어야 함(2단계가 잡아야 하는 경우)');
});

test('진짜 시험: 되돌리면 실패하는 시험 → 통과(종료 코드 0), 되돌린 소스 목록', (t) => {
  const r = makeRepo(t);
  r.write('src/lib/value.mjs', FIX);
  r.write('src/lib/value.test.mjs', "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { value } from './value.mjs';\ntest('고친 값', () => {\n  assert.equal(value(), 'new');\n});\n");
  r.commit('진짜 시험');
  const res = r.run();
  assert.equal(res.code, 0, res.out);
  assert.equal(res.summary.stage2.status, 'pass', res.out);
  assert.deepEqual(res.summary.modifiedSources, ['src/lib/value.mjs']);
  assert.equal(res.summary.stage2.loadError, false);
});

test('원래 작업 폴더 무훼손: 미커밋 · 미추적 파일 · HEAD · worktree 수 · node_modules(정션 대상) 그대로, 임시 worktree 는 지워짐', (t) => {
  const r = makeRepo(t);
  r.write('src/lib/value.mjs', FIX);
  r.write('src/lib/value.test.mjs', "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { value } from './value.mjs';\ntest('고친 값', () => {\n  assert.equal(value(), 'new');\n});\n");
  r.commit('진짜 시험');
  // 미커밋 수정 · 미추적 파일 · node_modules(정션으로 이어질 원래 폴더)
  r.write('src/lib/value.mjs', "export function value() {\n  return 'uncommitted';\n}\n");
  r.write('notes.txt', '미추적 파일\n');
  r.write('node_modules/keep/index.js', 'module.exports = 1;\n');
  const before = {
    status: r.git('status', '--porcelain'),
    head: r.git('rev-parse', 'HEAD'),
    worktrees: r.git('worktree', 'list', '--porcelain'),
    value: readFileSync(path.join(r.dir, 'src/lib/value.mjs'), 'utf8'),
    notes: readFileSync(path.join(r.dir, 'notes.txt'), 'utf8'),
  };
  const res = r.run();
  assert.equal(res.code, 0, res.out);
  assert.equal(r.git('status', '--porcelain'), before.status);
  assert.equal(r.git('rev-parse', 'HEAD'), before.head);
  assert.equal(r.git('worktree', 'list', '--porcelain'), before.worktrees, '임시 worktree 가 남았습니다');
  assert.equal(readFileSync(path.join(r.dir, 'src/lib/value.mjs'), 'utf8'), before.value, '미커밋 수정이 바뀌었습니다(되돌림은 임시 worktree 에서만)');
  assert.equal(readFileSync(path.join(r.dir, 'notes.txt'), 'utf8'), before.notes);
  assert.ok(existsSync(path.join(r.dir, 'node_modules/keep/index.js')), '원래 node_modules 가 지워졌습니다(정션을 먼저 끊어야 함)');
});

test('예외 규칙: 문서 전용 skip · 새 파일 전용 skip · --allow-refactor · Refactor-Only 트레일러는 warn(모두 종료 코드 0)', (t) => {
  const docs = makeRepo(t);
  docs.write('docs/a.md', '# 문서\n');
  docs.write('AGENTS.md', '바뀜\n');
  docs.commit('문서');
  let res = docs.run();
  assert.equal(res.code, 0, res.out);
  assert.equal(res.summary.stage2.status, 'skip');
  assert.match(res.summary.stage2.why, /소스 변경 없음/);

  const added = makeRepo(t);
  added.write('src/lib/fresh.mjs', 'export const fresh = () => 1;\n');
  added.write('src/lib/fresh.test.mjs', "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { fresh } from './fresh.mjs';\ntest('새 함수', () => {\n  assert.equal(fresh(), 1);\n});\n");
  added.commit('새 파일');
  res = added.run();
  assert.equal(res.code, 0, res.out);
  assert.equal(res.summary.stage2.status, 'skip');
  assert.match(res.summary.stage2.why, /신규 파일 전용/);

  const refactor = makeRepo(t);
  refactor.write('src/lib/value.mjs', "export function value() {\n  const v = 'old';\n  return v;\n}\n");
  refactor.write('src/lib/value.test.mjs', "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { value } from './value.mjs';\ntest('값', () => {\n  assert.equal(value(), 'old');\n});\n");
  refactor.commit('정리');
  res = refactor.run();
  assert.equal(res.code, 1, `플래그 없이는 헛시험 의심: ${res.out}`);
  res = refactor.run('--allow-refactor');
  assert.equal(res.code, 0, res.out);
  assert.equal(res.summary.stage2.status, 'warn');
  assert.equal(res.summary.refactorSkipped, true);
  refactor.git('commit', '-q', '--allow-empty', '-m', '정리 계속', '-m', 'Refactor-Only: 동작 불변 이름 정리');
  res = refactor.run();
  assert.equal(res.code, 0, res.out);
  assert.equal(res.summary.refactorReason, '동작 불변 이름 정리');

  // 소스만 바뀌고 단위 시험 변경 0개 → warn(종료 0), 브라우저 시험은 2단계에서 빠짐
  assert.deepEqual(
    classify([
      { status: 'M', file: 'src/lib/a.ts' },
      { status: 'A', file: 'src/components/posts/tests/x.e2e.mjs' },
      { status: 'M', file: 'scripts/quality/tests/post-score.test.mjs' },
      { status: 'M', file: 'docs/18-quality-rubric.md' },
      { status: 'D', file: 'src/lib/gone.ts' },
    ]),
    { tests: ['scripts/quality/tests/post-score.test.mjs'], unitTests: [], excludedTests: [{ file: 'scripts/quality/tests/post-score.test.mjs', reason: '품질 채점 자가 시험(npm run score:selftest 단계)' }], modifiedSources: ['src/lib/a.ts'], addedSources: [] },
  );
});

const LOOSE = "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { value } from '../value.mjs';\ntest('느슨함', () => assert.equal(typeof value(), 'string'));\n";
const HEAD_NOTE = '/** 새 머리글 */\n\n';

test('주석 · 빈 줄만 바뀐 소스 + 바뀐 시험 → 2단계 skip(종료 코드 0), 까닭과 파일 이름을 남긴다', (t) => {
  const r = makeRepo(t);
  r.write('src/lib/value.mjs', `${HEAD_NOTE}export function value() {\n  // 옛 값\n  return 'old'; /* 그대로 */\n}\n`);
  r.write('src/lib/__tests__/value.test.mjs', LOOSE);
  r.commit('주석만');
  const { code, summary, out } = r.run();
  assert.equal(code, 0, out);
  assert.equal(summary.stage2.status, 'skip');
  assert.match(summary.stage2.why, /주석 · 빈 줄만/);
  assert.deepEqual([summary.modifiedSources, summary.commentOnlySources], [[], ['src/lib/value.mjs']]);
});

test('주석과 함께 코드 · 글자열이 바뀌면 여전히 헛시험을 잡는다(주석만 바뀐 다른 파일이 섞여 있어도)', (t) => {
  const r = makeRepo(t);
  r.write('src/lib/value.mjs', `${HEAD_NOTE}export function value() {\n  return 'new';\n}\n`);
  r.write('src/lib/__tests__/value.test.mjs', LOOSE);
  r.commit('값 바꿈 + 주석');
  const { code, summary, out } = r.run();
  assert.equal(code, 1, out);
  assert.equal(summary.stage2.status, 'fail');
  assert.deepEqual([summary.modifiedSources, summary.commentOnlySources], [['src/lib/value.mjs'], []]);
});

test('주석만인지 판정: 글자열 · 템플릿 · 정규식 안의 // 와 빈 줄, .astro 는 코드로 본다', () => {
  const same = (a, b, f = 'src/a.ts') => mutation.isCommentOnly?.(f, a, b);
  assert.equal(same('const a = 1;\n', '// 설명\nconst a = 1; // 끝\n\n'), true);
  assert.equal(same('/* 옛 */\r\nconst a = 1;\r\n', '/* 새\n 줄 */\nconst a = 1;\n'), true);
  assert.equal(same('const a = `${b /* 옛 */} // x`;', 'const a = `${b /* 새 */} // x`;'), true);
  for (const [a, b] of [
    ['const a = 1;', 'const a = 2; // 주석'],
    ["const u = 'http://a';", "const u = 'http://b';"],
    ['const u = `// 옛`;', 'const u = `// 새`;'],
    ['const u = `a\n\nb`;', 'const u = `a\nb`;'],
    ['const u = `a \nb`;', 'const u = `a\nb`;'],
    ['const r = /https?:\\/\\/a/;', 'const r = /https?:\\/\\/b/;'],
    ['const r = /[/]/* 1;', 'const r = /[/]/* 2;'],
    ['a();\nb();', '// a();\nb();'],
    // 조건 괄호 뒤의 정규식(PR 381 채점) — 조건이 겹 괄호여도
    ['if (x) /[//]a/.test(y);', 'if (x) /[//]b/.test(y);'],
    ['while (f(x)) /[//]a/.test(y);', 'while (f(x)) /[//]b/.test(y);'],
    ['if (x) y(); else /[//]a/.test(y);', 'if (x) y(); else /[//]b/.test(y);'],
  ])
    assert.equal(same(a, b), false, `${a} → ${b}`);
  // 나눗셈 뒤의 주석은 여전히 주석
  assert.equal(same('const r = (a + b) / 2; // 옛', 'const r = (a + b) / 2; // 새'), true);
  assert.equal(same('const r = f(a) / g(b); // 옛', 'const r = f(a) / g(b); // 새'), true);
  assert.equal(same('<a href="//x">가</a>', '<a href="//y">나</a>', 'src/a.astro'), false);
});

test('정적 헛단언 4종을 잡고, 정상 시험 · 글자열 안 표본 · 단언 도우미는 통과', () => {
  const bad = [
    "test('a', () => {\n  assert.ok(true);\n});",
    "test('b', () => {\n  const x = f();\n  assert.equal(x, x);\n});",
    "test('c', () => {\n  f();\n});",
    "test('d', () => {\n  try {\n    assert.equal(f(), 2);\n  } catch {}\n});",
  ].join('\n');
  const kinds = staticFindings(bad).map((h) => `${h.kind}@${h.line}`);
  assert.deepEqual(kinds, ['always-true@2', 'same-operands@6', 'no-assert@8', 'swallowed@12']);

  const good = [
    "const check = (r) => {\n  assert.equal(r.code, 0);\n};",
    "test('도우미', () => {\n  check(run());\n});",
    "test('글자열 안 표본', () => {\n  const sample = 'assert.ok(true)';\n  assert.equal(staticFindings(sample).length, 1);\n});",
    "test('예외', async () => {\n  await assert.rejects(f());\n  try {\n    g();\n  } catch {}\n});",
    "test('하위 시험', async (t) => {\n  await t.test('안', () => {\n    assert.ok(f());\n  });\n});",
  ].join('\n');
  assert.deepEqual(staticFindings(good), []);
});
