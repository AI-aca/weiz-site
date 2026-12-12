/**
 * 올리기(git push) 전 자동 검사 — .githooks/pre-push 가 부른다(설치: npm run hooks:install).
 * 빠른 검사 두 가지를 돌리고, 하나라도 실패하면 push 를 막는다(종료 코드 1).
 *   1. 올릴 커밋에서 바뀐 파일 검사: check:staged --range origin/main --tip <올릴 커밋>
 *      (UTF-8 · BOM · 깨짐 문자 · rem · 비밀 키 꼴 · 없앤 기능 낱말 · node --check)
 *   2. 병합 충돌 미리 검사: check:conflicts --tip <올릴 커밋> (최신 origin/main 과 실제 충돌이면 실패, 열린 PR 과 파일 겹침은 경고만)
 * 두 검사를 모두 돌린 뒤 결과를 함께 알린다(첫 실패에서 멈추지 않음 — 고칠 것을 한 번에 본다).
 * git 이 표준 입력으로 주는 "<로컬 ref> <로컬 커밋> <원격 ref> <원격 커밋>" 줄에서 올릴 커밋을 읽는다. 손으로 실행하면 HEAD.
 * 원격 브랜치를 지우기만 하는 push(git push origin --delete <브랜치>)는 올릴 커밋이 없으므로 검사를 건너뛴다(PR #115 권고 1 — HEAD 로 대신 보지 않음).
 * 무거운 검사(타입 · eslint · 단위 시험)는 넣지 않는다: 올리기 전 묶음은 npm run ci:local -- --fast.
 *
 *   node scripts/pre-push-check.mjs [--base origin/main] [--no-fetch] [--no-prs]
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ZERO = /^0+$/;

/**
 * pre-push 표준 입력에서 올릴 커밋을 고른다(지우는 push 는 뺀다). 순수 함수 — 자가 시험이 부른다.
 * @param {string} stdin
 * @returns {string[]}
 */
export function pushedTips(stdin) {
  const tips = [];
  for (const line of stdin.replace(/\r/g, '').split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) continue;
    const sha = parts[1];
    if (ZERO.test(sha) || tips.includes(sha)) continue;
    tips.push(sha);
  }
  return tips;
}

/**
 * 지우기만 하는 push 인가: ref 줄이 하나 이상 있고 모든 줄의 로컬 커밋이 0000…. 순수 함수 — 자가 시험이 부른다.
 * 빈 입력(손으로 실행)은 false — 그때는 HEAD 를 본다.
 * @param {string} stdin
 */
export function isDeleteOnlyPush(stdin) {
  const lines = stdin.replace(/\r/g, '').split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 4);
  return lines.length > 0 && lines.every((p) => ZERO.test(p[1]));
}

function readStdin() {
  if (process.stdin.isTTY) return '';
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  const argv = process.argv.slice(2);
  const bi = argv.indexOf('--base');
  const base = bi >= 0 ? argv[bi + 1] : 'origin/main';
  if (bi >= 0 && (!base || base.startsWith('--'))) {
    console.error('사용법: node scripts/pre-push-check.mjs [--base origin/main] [--no-fetch] [--no-prs]');
    process.exit(2);
  }
  const started = Date.now();
  const stdin = readStdin();
  if (isDeleteOnlyPush(stdin)) {
    console.log('올리기 전 검사 건너뜀(브랜치 삭제만 하는 push — 올릴 커밋 없음)');
    return;
  }
  const fromGit = pushedTips(stdin);
  const tips = fromGit.length ? fromGit : ['HEAD'];
  const pass = argv.filter((a) => a === '--no-fetch' || a === '--no-prs');
  console.log(`올리기 전 검사(pre-push): ${tips.map((t) => t.slice(0, 7)).join(', ')} · 기준 ${base}`);

  /** @type {{ name: string, code: number }[]} */
  const results = [];
  tips.forEach((tip, i) => {
    // 충돌 검사가 먼저 origin/main 을 받아 오므로(한 번만) 바뀐 파일 검사도 최신 기준으로 본다
    const conflictArgs = ['--base', base, '--tip', tip, ...pass, ...(i > 0 ? ['--no-fetch'] : [])];
    const steps = [
      { name: 'check:conflicts', args: [path.join(HERE, 'check-conflicts.mjs'), ...conflictArgs] },
      { name: 'check:staged', args: [path.join(HERE, 'pre-commit-check.mjs'), '--range', base, '--tip', tip] },
    ];
    for (const s of steps) {
      const r = spawnSync(process.execPath, s.args, { stdio: ['ignore', 'inherit', 'inherit'] });
      results.push({ name: `${s.name}${tips.length > 1 ? `(${tip.slice(0, 7)})` : ''}`, code: r.status ?? 1 });
    }
  });

  const sec = ((Date.now() - started) / 1000).toFixed(1);
  const failed = results.filter((r) => r.code !== 0);
  if (failed.length) {
    console.error(`\n✗ 올리기(push)를 막았습니다: ${failed.map((r) => r.name).join(', ')} 실패. 위 줄의 원인을 고쳐 커밋한 뒤 다시 push 하세요. (${sec}초)`);
    process.exit(1);
  }
  console.log(`올리기 전 검사 통과(${results.map((r) => r.name).join(' · ')}, ${sec}초)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
