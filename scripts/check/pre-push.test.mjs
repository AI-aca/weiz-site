/**
 * 올리기 전 훅(.githooks/pre-push → scripts/pre-push-check.mjs) · 설치(scripts/install-hooks.mjs) 자가 시험.
 * 임시 저장소와 임시 원격(bare)을 만들어 실제 git push 를 해 본다:
 *   - 설치하면 core.hooksPath=.githooks, 워커 작업공간(git worktree)에도 같은 훅이 걸린다
 *   - 일부러 넣은 잘못(BOM · 없앤 기능 낱말 · 병합 충돌)이 있으면 push 가 막히고(원격에 브랜치가 생기지 않음) 원인을 찍는다
 *   - 고치면 push 가 통과한다
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isDeleteOnlyPush, pushedTips } from '../pre-push-check.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const REAL_CHECK = path.join(REPO, 'scripts', 'pre-push-check.mjs');
const INSTALL = path.join(REPO, 'scripts', 'install-hooks.mjs');
// 가짜 비밀 키 · 없앤 기능 낱말이 이 시험 파일 자체에 걸리지 않게 실행 중에 조립한다
const BANNED = ['수강', '신청 탭'].join('');

function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('GIT_')) delete env[k];
  return { ...env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_TERMINAL_PROMPT: '0' };
}

/** 임시 원격(bare) + 작업 저장소. 훅 파일 · .gitattributes 는 진짜 저장소 것을 복사하고, 검사 스크립트는 진짜 것을 부르는 한 줄 대리 파일 */
function makeRepos() {
  const top = mkdtempSync(path.join(tmpdir(), 'weiz-prepush-'));
  const env = cleanEnv();
  const remote = path.join(top, 'remote.git');
  const work = path.join(top, 'work');
  const gitIn = (cwd) => (...a) => spawnSync('git', ['-c', 'commit.gpgsign=false', ...a], { cwd, env, encoding: 'utf8' });
  const ok = (r, what) => {
    assert.equal(r.status, 0, `${what}: ${r.stdout}${r.stderr}`);
    return r.stdout.trim();
  };
  ok(spawnSync('git', ['init', '-q', '--bare', '-b', 'main', remote], { env, encoding: 'utf8' }), 'init bare');
  mkdirSync(work);
  const git = gitIn(work);
  ok(git('init', '-q', '-b', 'main'), 'init');
  mkdirSync(path.join(work, '.githooks'));
  mkdirSync(path.join(work, 'scripts'));
  mkdirSync(path.join(work, 'docs'));
  copyFileSync(path.join(REPO, '.githooks', 'pre-push'), path.join(work, '.githooks', 'pre-push'));
  copyFileSync(path.join(REPO, '.gitattributes'), path.join(work, '.gitattributes'));
  writeFileSync(
    path.join(work, 'scripts', 'pre-push-check.mjs'),
    `import { spawnSync } from 'node:child_process';\nconst r = spawnSync(process.execPath, [${JSON.stringify(REAL_CHECK)}, '--no-prs'], { stdio: 'inherit' });\nprocess.exit(r.status ?? 1);\n`,
  );
  writeFileSync(path.join(work, 'docs', 'a.md'), '# 안내\n\n예약 흐름.\n');
  ok(git('add', '.'), 'add');
  ok(git('update-index', '--chmod=+x', '.githooks/pre-push'), 'chmod');
  ok(git('commit', '-q', '-m', 'base'), 'commit');
  ok(git('remote', 'add', 'origin', remote), 'remote');
  ok(git('push', '-q', 'origin', 'main'), 'push main(훅 설치 전)');
  ok(git('fetch', '-q', 'origin'), 'fetch');
  const install = (cwd) => spawnSync(process.execPath, [INSTALL], { cwd, env, encoding: 'utf8' });
  const remoteHas = (branch) => spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: remote, env }).status === 0;
  return { top, work, env, git, gitIn, ok, install, remoteHas, done: () => rmSync(top, { recursive: true, force: true }) };
}

test('pushedTips: 올릴 커밋만(지우는 push · 중복 제외), 빈 입력은 빈 목록', () => {
  const z = '0'.repeat(40);
  const a = 'a'.repeat(40);
  const b = 'b'.repeat(40);
  assert.deepEqual(pushedTips(`refs/heads/x ${a} refs/heads/x ${z}\r\nrefs/heads/y ${a} refs/heads/y ${b}\n(delete) ${z} refs/heads/old ${b}\n`), [a]);
  assert.deepEqual(pushedTips(''), []);
});

test('훅 설치 → 잘못이 든 커밋은 push 가 막히고 원인을 찍음 → 고치면 통과', (t) => {
  const r = makeRepos();
  t.after(r.done);
  const inst = r.install(r.work);
  assert.equal(inst.status, 0, inst.stdout + inst.stderr);
  assert.equal(r.ok(r.git('config', '--local', '--get', 'core.hooksPath'), 'config'), '.githooks');

  r.ok(r.git('switch', '-q', '-c', 'feat'), 'switch');
  writeFileSync(path.join(r.work, 'docs', 'a.md'), `# 안내\n\n${BANNED}에서 신청하세요.\n`);
  writeFileSync(path.join(r.work, 'docs', 'b.md'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('# BOM\n')]));
  r.ok(r.git('add', '.'), 'add');
  r.ok(r.git('commit', '-q', '-m', 'bad'), 'commit');
  const blocked = r.git('push', 'origin', 'feat');
  assert.notEqual(blocked.status, 0, '잘못이 있는데 push 가 통과함');
  const out = blocked.stdout + blocked.stderr;
  assert.match(out, /올리기\(push\)를 막았습니다: check:staged 실패/);
  assert.match(out, /docs\/a\.md:3 {2}\[removed-features\]/);
  assert.match(out, /docs\/b\.md:1 {2}\[utf8-no-bom\]/);
  assert.equal(r.remoteHas('feat'), false, '막혔는데 원격에 브랜치가 생김');

  writeFileSync(path.join(r.work, 'docs', 'a.md'), '# 안내\n\n예약하기에서 신청하세요.\n');
  writeFileSync(path.join(r.work, 'docs', 'b.md'), '# BOM 없음\n');
  r.ok(r.git('commit', '-q', '-am', 'fix'), 'commit fix');
  const passed = r.git('push', 'origin', 'feat');
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.match(passed.stdout + passed.stderr, /올리기 전 검사 통과/);
  assert.equal(r.remoteHas('feat'), true);
});

test('워커 작업공간(git worktree)에도 같은 훅이 걸림: origin/main 과 충돌하면 push 가 막힘', (t) => {
  const r = makeRepos();
  t.after(r.done);
  assert.equal(r.install(r.work).status, 0);
  const wt = path.join(r.top, 'wt');
  r.ok(r.git('worktree', 'add', '-q', '-b', 'feat2', wt), 'worktree add');
  const g2 = r.gitIn(wt);
  // 작업공간에서도 설치를 한 번 더 불러도 같은 설정(멱등)
  assert.equal(r.install(wt).status, 0);
  assert.equal(r.ok(g2('rev-parse', '--git-path', 'hooks'), 'git-path').replace(/\\/g, '/').endsWith('.githooks'), true);

  // main 이 같은 줄을 먼저 바꿔 원격에 올림(훅 통과 — 깨끗한 변경)
  writeFileSync(path.join(r.work, 'docs', 'a.md'), '# 안내\n\n예약 흐름(main).\n');
  r.ok(r.git('commit', '-q', '-am', 'main change'), 'main commit');
  r.ok(r.git('push', '-q', 'origin', 'main'), 'push main');
  // 작업공간은 옛 main 위에서 같은 줄을 다르게 바꿈 → 충돌
  writeFileSync(path.join(wt, 'docs', 'a.md'), '# 안내\n\n예약 흐름(작업).\n');
  r.ok(g2('commit', '-q', '-am', 'wt change'), 'wt commit');
  const blocked = g2('push', 'origin', 'feat2');
  assert.notEqual(blocked.status, 0, '충돌이 있는데 push 가 통과함');
  const out = blocked.stdout + blocked.stderr;
  assert.match(out, /충돌하는 파일 1개/);
  assert.match(out, /check:conflicts 실패/);
  assert.equal(r.remoteHas('feat2'), false);
});

test('설치: 다른 훅 폴더가 이미 있으면 바꾸지 않음(--force 로만), --uninstall 은 .githooks 일 때만 지움', (t) => {
  const r = makeRepos();
  t.after(r.done);
  r.ok(r.git('config', '--local', 'core.hooksPath', 'other-hooks'), 'set other');
  const refused = r.install(r.work);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /이미 다른 훅 폴더/);
  assert.equal(r.ok(r.git('config', '--get', 'core.hooksPath'), 'get'), 'other-hooks');
  assert.equal(spawnSync(process.execPath, [INSTALL, '--force'], { cwd: r.work, env: r.env }).status, 0);
  assert.equal(r.ok(r.git('config', '--get', 'core.hooksPath'), 'get'), '.githooks');
  assert.equal(spawnSync(process.execPath, [INSTALL, '--uninstall'], { cwd: r.work, env: r.env }).status, 0);
  assert.equal(r.git('config', '--local', '--get', 'core.hooksPath').status, 1, '설정이 남아 있음');
});

test('isDeleteOnlyPush: 원격 브랜치를 지우기만 하는 push 는 검사를 건너뛴다(HEAD 로 대신 보지 않음, PR #115 권고 1)', () => {
  const a = 'a'.repeat(40);
  const z = '0'.repeat(40);
  assert.equal(isDeleteOnlyPush(`(delete) ${z} refs/heads/old ${a}\n`), true);
  assert.equal(isDeleteOnlyPush(`(delete) ${z} refs/heads/old ${a}\r\n(delete) ${z} refs/heads/older ${a}\n`), true);
  assert.equal(isDeleteOnlyPush(`refs/heads/x ${a} refs/heads/x ${z}\n(delete) ${z} refs/heads/old ${a}\n`), false, '올릴 커밋이 섞이면 검사');
  assert.equal(isDeleteOnlyPush(''), false, '손으로 실행(빈 입력)은 HEAD 검사');
  // 실제 스크립트: 지우기 줄만 주면 HEAD 를 보지 않고 종료 코드 0
  const r = spawnSync(process.execPath, [REAL_CHECK, '--no-fetch', '--no-prs'], { input: `(delete) ${z} refs/heads/old ${a}\n`, encoding: 'utf8', env: cleanEnv() });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.match(r.stdout, /검사 건너뜀\(브랜치 삭제/);
  assert.doesNotMatch(r.stdout, /check:conflicts|check:staged/);
});
