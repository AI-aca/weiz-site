/**
 * npm run check:conflicts — 병합 충돌 미리 검사. 작업 폴더 · 스테이징 · 브랜치를 건드리지 않는다.
 *   1. 최신 origin/main 을 받아(git fetch origin main) 지금 커밋(HEAD)과 실제로 합쳐 보면 충돌하는지:
 *      git merge-tree --write-tree (git 2.38 이상) — 합친 결과를 git 객체로만 만들고 작업 폴더에는 쓰지 않는다.
 *      충돌이 있으면 파일 목록을 찍고 종료 코드 1(채점의 "막음: main 과 병합 충돌"을 올리기 전에 잡는다).
 *   2. 열려 있는 다른 PR(gh pr list --state open)과 바뀐 파일이 겹치는지: 경고만(종료 코드를 바꾸지 않음).
 *      먼저 병합되는 쪽에 따라 다시 맞춰야 할 수 있다는 알림이다.
 * 안전 폴백: 오프라인이라 fetch 가 안 되면 마지막으로 받은 origin/main 으로 검사하고 그 사실을 찍는다.
 *            gh 가 없거나 로그인 · 네트워크 실패면 PR 겹침 확인만 건너뛰고 그 사실을 찍는다.
 *
 *   npm run check:conflicts
 *   npm run check:conflicts -- --base origin/main   기준(기본 origin/main)
 *   npm run check:conflicts -- --tip <커밋>         HEAD 대신 그 커밋(pre-push 훅이 올리는 커밋을 넘긴다)
 *   npm run check:conflicts -- --no-fetch           받지 않고 지금 있는 기준으로
 *   npm run check:conflicts -- --no-prs             열린 PR 겹침 확인을 하지 않음
 * 외부 패키지 없이 git · gh 명령만 쓴다. 순수 함수(parseMergeTree · prOverlaps)는 자가 시험(scripts/check/conflicts.test.mjs)이 부른다.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * git merge-tree --write-tree --name-only --no-messages 결과를 읽는다.
 * 종료 코드 0 = 깨끗이 합쳐짐, 1 = 충돌(첫 줄 트리 · 다음 줄부터 충돌 파일), 그 밖 = 오류.
 * @returns {{ ok: true, conflicts: string[] } | { ok: false, conflicts: string[] } | { error: string }}
 */
export function parseMergeTree(code, stdout, stderr = '') {
  const lines = stdout.replace(/\r/g, '').split('\n');
  if (code === 0) return { ok: true, conflicts: [] };
  if (code === 1) {
    const conflicts = [];
    for (const l of lines.slice(1)) {
      if (!l.trim()) break; // 빈 줄 뒤는 안내 글
      if (!conflicts.includes(l)) conflicts.push(l);
    }
    return { ok: false, conflicts };
  }
  return { error: (stderr || stdout).trim().split('\n')[0] || `종료 코드 ${code}` };
}

/**
 * 열린 PR 과 바뀐 파일이 겹치는 곳.
 * @param {string[]} mine 이 브랜치에서 바뀐 파일
 * @param {{ number: number, title: string, headRefName: string, files?: { path: string }[] }[]} prs gh pr list --json 결과
 * @param {string} branch 지금 브랜치(자기 PR 은 뺀다)
 */
export function prOverlaps(mine, prs, branch) {
  const set = new Set(mine);
  const out = [];
  for (const pr of prs) {
    if (pr.headRefName === branch) continue;
    const files = (pr.files ?? []).map((f) => f.path).filter((p) => set.has(p));
    if (files.length) out.push({ number: pr.number, title: pr.title, branch: pr.headRefName, files });
  }
  return out;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, ...opts });
  return { code: r.error ? -1 : r.status ?? -1, stdout: r.stdout ?? '', stderr: r.error ? String(r.error.message) : r.stderr ?? '' };
}

function argValue(argv, flag, fallback) {
  const i = argv.indexOf(flag);
  if (i < 0) return fallback;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) {
    console.error(`${flag} 뒤에 값이 필요합니다. 사용법: npm run check:conflicts -- [--base origin/main] [--tip <커밋>] [--no-fetch] [--no-prs]`);
    process.exit(2);
  }
  return v;
}

async function main() {
  const argv = process.argv.slice(2);
  const base = argValue(argv, '--base', 'origin/main');
  const tip = argValue(argv, '--tip', 'HEAD');
  const started = Date.now();
  const top = run('git', ['rev-parse', '--show-toplevel']);
  if (top.code !== 0) {
    console.error('git 저장소 안에서 실행하세요.');
    process.exit(2);
  }
  const cwd = path.resolve(top.stdout.trim());
  const git = (...a) => run('git', ['-c', 'core.quotepath=false', ...a], { cwd });
  const notes = [];

  // 1) 기준 받기(실패해도 막지 않음 — 마지막으로 받은 기준으로)
  const remoteRef = /^([^/]+)\/(.+)$/.exec(base);
  if (!argv.includes('--no-fetch') && remoteRef && git('remote').stdout.split('\n').includes(remoteRef[1])) {
    const f = run('git', ['fetch', '--quiet', '--no-tags', remoteRef[1], remoteRef[2]], { cwd, timeout: 30_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    if (f.code !== 0) notes.push(`! ${base} 받기 실패(오프라인 등: ${f.stderr.trim().split('\n')[0] || '시간 초과'}) — 마지막으로 받은 ${base} 로 검사합니다.`);
  }
  if (git('rev-parse', '--verify', '--quiet', `${base}^{commit}`).code !== 0) {
    console.error(`기준 커밋(${base})이 없습니다. git fetch origin main 뒤에 다시 실행하거나 --base 를 주세요.`);
    process.exit(2);
  }
  if (git('rev-parse', '--verify', '--quiet', `${tip}^{commit}`).code !== 0) {
    console.error(`커밋(${tip})을 찾지 못했습니다.`);
    process.exit(2);
  }

  // 2) 실제 병합 시험(작업 폴더에 쓰지 않음)
  const mt = git('merge-tree', '--write-tree', '--name-only', '--no-messages', base, tip);
  let result = parseMergeTree(mt.code, mt.stdout, mt.stderr);
  if ('error' in result && /unknown option|usage: git merge-tree/i.test(mt.stderr)) {
    console.error(`이 git 은 merge-tree --write-tree 를 지원하지 않습니다(git 2.38 이상 필요: ${git('--version').stdout.trim()}). git 을 올린 뒤 다시 실행하세요.`);
    process.exit(2);
  }
  if ('error' in result) {
    console.error(`병합 시험을 하지 못했습니다: ${result.error}`);
    process.exit(2);
  }
  const behind = Number(git('rev-list', '--count', `${tip}..${base}`).stdout.trim() || 0);

  // 3) 열린 PR 과 파일 겹침(경고만)
  let overlaps = [];
  if (!argv.includes('--no-prs')) {
    const mine = git('diff', '--name-only', `${base}...${tip}`).stdout.split('\n').map((s) => s.trim()).filter(Boolean);
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
    if (mine.length) {
      const gh = run('gh', ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title,headRefName,files'], { cwd, timeout: 30_000 });
      let prs = null;
      if (gh.code === 0) {
        try {
          prs = JSON.parse(gh.stdout);
        } catch {
          prs = null;
        }
      }
      if (prs) overlaps = prOverlaps(mine, prs, branch);
      else notes.push(`! 열린 PR 겹침 확인을 건너뛰었습니다(gh 없음 · 로그인 · 네트워크: ${gh.stderr.trim().split('\n')[0] || `종료 코드 ${gh.code}`}).`);
    }
  }

  for (const n of notes) console.log(n);
  for (const o of overlaps) {
    console.log(`! 열린 PR #${o.number}(${o.branch})와 같은 파일을 고칩니다: ${o.files.slice(0, 8).join(', ')}${o.files.length > 8 ? ` 외 ${o.files.length - 8}개` : ''} — 먼저 병합되는 쪽에 맞춰 다시 맞춰야 할 수 있습니다.`);
  }
  const sec = ((Date.now() - started) / 1000).toFixed(1);
  if (!result.ok) {
    console.error(`✗ ${base} 에 합치면 충돌하는 파일 ${result.conflicts.length}개:`);
    for (const f of result.conflicts) console.error(`    ${f}`);
    console.error(`고치는 법: git fetch origin main → git merge ${base}(또는 rebase) → 충돌을 풀고 커밋 → 다시 검사. (${sec}초)`);
    process.exit(1);
  }
  console.log(`병합 충돌 검사 통과: ${base} 에 합쳐도 충돌 없음${behind ? `(기준이 ${behind}커밋 앞섬)` : ''}${overlaps.length ? ` · 열린 PR 겹침 경고 ${overlaps.length}건` : ''} (${sec}초)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
