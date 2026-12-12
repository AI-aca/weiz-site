/**
 * 병합 충돌 미리 검사(scripts/check-conflicts.mjs) 자가 시험 — 임시 git 저장소에서 실제 충돌은 잡고, 충돌이 없으면 통과하는지.
 * 작업 폴더 · HEAD 를 건드리지 않는지, 오프라인(fetch 실패) · gh 실패에서도 막히지 않고 알리는지도 본다.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseMergeTree, prOverlaps } from '../check-conflicts.mjs';

const SCRIPT = fileURLToPath(new URL('../check-conflicts.mjs', import.meta.url));

/** 바깥 git 설정 · 훅 환경 변수(GIT_DIR 등)가 섞이지 않게 한 환경 */
function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('GIT_')) delete env[k];
  return { ...env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_TERMINAL_PROMPT: '0' };
}

function makeRepo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'weiz-conflicts-'));
  const env = cleanEnv();
  const git = (...a) => {
    const r = spawnSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { cwd: dir, env, encoding: 'utf8' });
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const write = (f, s) => writeFileSync(path.join(dir, f), s);
  git('init', '-q', '-b', 'main');
  write('a.txt', '하나\n둘\n셋\n');
  write('b.txt', 'b\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env, encoding: 'utf8' });
  return { dir, git, write, run, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('parseMergeTree: 0 = 깨끗, 1 = 충돌 파일 목록(중복 · 안내 글 제외), 그 밖 = 오류', () => {
  assert.deepEqual(parseMergeTree(0, 'abc123\n'), { ok: true, conflicts: [] });
  assert.deepEqual(parseMergeTree(1, 'abc123\r\na.txt\r\na.txt\r\nsrc/b.ts\r\n\r\nAuto-merging a.txt\r\n'), { ok: false, conflicts: ['a.txt', 'src/b.ts'] });
  assert.deepEqual(parseMergeTree(128, '', 'fatal: refusing to merge unrelated histories\n'), { error: 'fatal: refusing to merge unrelated histories' });
});

test('prOverlaps: 자기 브랜치 PR 은 빼고, 같은 파일을 고치는 열린 PR 만', () => {
  const prs = [
    { number: 1, title: '나', headRefName: 'me', files: [{ path: 'a.ts' }] },
    { number: 2, title: '겹침', headRefName: 'other', files: [{ path: 'a.ts' }, { path: 'z.ts' }] },
    { number: 3, title: '안 겹침', headRefName: 'x', files: [{ path: 'q.ts' }] },
    { number: 4, title: '파일 정보 없음', headRefName: 'y' },
  ];
  assert.deepEqual(prOverlaps(['a.ts', 'b.ts'], prs, 'me'), [{ number: 2, title: '겹침', branch: 'other', files: ['a.ts'] }]);
  assert.deepEqual(prOverlaps([], prs, 'me'), []);
});

test('임시 저장소: 같은 줄을 서로 다르게 고치면 충돌로 실패(종료 1, 파일 이름), 작업 폴더 · HEAD 는 그대로', (t) => {
  const r = makeRepo();
  t.after(r.done);
  r.git('switch', '-q', '-c', 'feat');
  r.write('a.txt', '하나\n둘(작업)\n셋\n');
  r.git('commit', '-q', '-am', 'feat');
  r.git('switch', '-q', 'main');
  r.write('a.txt', '하나\n둘(main)\n셋\n');
  r.git('commit', '-q', '-am', 'main');
  r.git('switch', '-q', 'feat');
  const head = r.git('rev-parse', 'HEAD');
  const res = r.run('--base', 'main', '--no-fetch', '--no-prs');
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stderr, /충돌하는 파일 1개/);
  assert.match(res.stderr, /^\s+a\.txt$/m);
  assert.equal(r.git('rev-parse', 'HEAD'), head, 'HEAD 가 바뀌었음');
  assert.equal(r.git('status', '--porcelain'), '', '작업 폴더가 바뀌었음');
});

test('임시 저장소: 다른 파일을 고치면 충돌 없음으로 통과(종료 0), 기준이 앞선 커밋 수도 알림', (t) => {
  const r = makeRepo();
  t.after(r.done);
  r.git('switch', '-q', '-c', 'feat');
  r.write('a.txt', '하나\n둘(작업)\n셋\n');
  r.git('commit', '-q', '-am', 'feat');
  r.git('switch', '-q', 'main');
  r.write('b.txt', 'b(main)\n');
  r.git('commit', '-q', '-am', 'main');
  r.git('switch', '-q', 'feat');
  const res = r.run('--base', 'main', '--no-fetch', '--no-prs');
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /충돌 없음\(기준이 1커밋 앞섬\)/);
});

test('오프라인 폴백: origin 을 받지 못해도 마지막 origin/main 으로 검사하고 알림, gh 실패는 PR 확인만 건너뜀', (t) => {
  const r = makeRepo();
  t.after(r.done);
  r.git('remote', 'add', 'origin', path.join(r.dir, '없는-원격'));
  r.git('update-ref', 'refs/remotes/origin/main', 'main');
  r.git('switch', '-q', '-c', 'feat');
  r.write('b.txt', 'b(작업)\n');
  r.git('commit', '-q', '-am', 'feat');
  const res = r.run(); // 기본: --base origin/main, fetch 시도, gh pr list 시도
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.match(res.stdout, /origin\/main 받기 실패/);
  assert.match(res.stdout, /열린 PR 겹침 확인을 건너뛰었습니다/);
  assert.match(res.stdout, /충돌 없음/);
});

test('값 없는 옵션 · 없는 기준은 종료 2 로 안내', (t) => {
  const r = makeRepo();
  t.after(r.done);
  assert.equal(r.run('--base').status, 2);
  const res = r.run('--base', 'origin/없음', '--no-fetch', '--no-prs');
  assert.equal(res.status, 2);
  assert.match(res.stderr, /기준 커밋\(origin\/없음\)이 없습니다/);
});
