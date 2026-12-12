/**
 * npm run hooks:install — 저장소의 git 훅 폴더(.githooks)를 쓰게 한다: git config --local core.hooksPath .githooks
 * 지금 들어 있는 훅: pre-push(올리기 전 빠른 검사 — scripts/pre-push-check.mjs). 커밋 전 훅은 없다.
 *
 * 워커 작업공간(git worktree)도 한 번에 적용된다: --local 설정은 모든 작업공간이 같이 쓰는 저장소 설정에 들어가고,
 * 상대 경로 .githooks 는 훅을 실행하는 그 작업공간의 맨 위 폴더 기준이라 각 작업공간이 자기 브랜치의 .githooks 를 쓴다
 * (.githooks 가 없는 옛 브랜치에서는 훅이 없어 그냥 넘어간다).
 *
 *   npm run hooks:install                  설치(이미 다른 훅 폴더가 설정돼 있으면 바꾸지 않고 알린다)
 *   npm run hooks:install -- --force       다른 훅 폴더 설정이 있어도 .githooks 로 바꾼다
 *   npm run hooks:install -- --uninstall   설정을 지운다(.githooks 일 때만)
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOOKS_DIR = '.githooks';

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { code: r.status ?? 1, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
}

function main() {
  const argv = process.argv.slice(2);
  const top = git(process.cwd(), 'rev-parse', '--show-toplevel');
  if (top.code !== 0) {
    console.error('git 저장소 안에서 실행하세요.');
    process.exit(2);
  }
  const root = path.resolve(top.out);
  const current = git(root, 'config', '--local', '--get', 'core.hooksPath').out;

  if (argv.includes('--uninstall')) {
    if (current === HOOKS_DIR) {
      git(root, 'config', '--local', '--unset', 'core.hooksPath');
      console.log('git 훅 설정을 지웠습니다(core.hooksPath). 이제 push 전 자동 검사가 돌지 않습니다.');
    } else console.log(`지울 설정이 없습니다(core.hooksPath=${current || '없음'}).`);
    return;
  }

  const hook = path.join(root, HOOKS_DIR, 'pre-push');
  if (!existsSync(hook)) {
    console.error(`${HOOKS_DIR}/pre-push 가 없습니다. 최신 main 을 받은 뒤 다시 실행하세요.`);
    process.exit(1);
  }
  if (current && current !== HOOKS_DIR && !argv.includes('--force')) {
    console.error(`이미 다른 훅 폴더를 씁니다(core.hooksPath=${current}). 바꾸려면 npm run hooks:install -- --force`);
    process.exit(1);
  }
  const set = git(root, 'config', '--local', 'core.hooksPath', HOOKS_DIR);
  if (set.code !== 0) {
    console.error(`설정하지 못했습니다: ${set.err}`);
    process.exit(1);
  }
  try {
    chmodSync(hook, 0o755); // macOS · Linux 에서 실행 권한(Windows 는 git 이 sh 로 실행)
  } catch {
    /* 권한을 바꿀 수 없는 파일 시스템 */
  }
  // 작업공간마다 따로 둔 설정(extensions.worktreeConfig)이 덮어쓰면 알린다
  const effective = git(root, 'config', '--get', 'core.hooksPath').out;
  if (effective !== HOOKS_DIR) console.warn(`! 이 작업공간 전용 설정이 core.hooksPath=${effective} 로 덮어씁니다. git config --worktree --unset core.hooksPath 로 지우세요.`);
  const where = git(root, 'rev-parse', '--git-path', 'hooks').out;
  console.log(`git 훅 설치: core.hooksPath=${HOOKS_DIR} (지금 작업공간의 훅 폴더 ${where}). 모든 작업공간(git worktree)이 같이 씁니다.`);
  console.log('이제 git push 때마다 scripts/pre-push-check.mjs 가 바뀐 파일 검사 · 병합 충돌 검사를 돌리고, 실패하면 push 를 막습니다.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
