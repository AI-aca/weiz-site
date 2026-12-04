/**
 * 명령 하나를 실행하고 결과(종료 코드, 시험별 통과·실패)를 reports/quality/runs/<이름>.json 에 남긴다.
 * 출력은 그대로 화면에 보이고, 종료 코드도 그대로 돌려준다(CI 단계의 성공·실패가 바뀌지 않는다).
 *
 *   node scripts/quality/record.mjs <이름> -- <명령> [인자…]
 *   예: node scripts/quality/record.mjs posts-e2e -- node --test src/components/posts/tests/posts.e2e.mjs
 *
 * 시험 이름은 출력 줄에서 읽는다: node --test(spec) 의 "✔ 이름" / "✖ 이름",
 * 가짜 응답 시험(admin-mock·editor)의 "✓ 이름" / "✗ 이름".
 */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const RUNS_DIR = path.join(ROOT, 'reports', 'quality', 'runs');

/** 색 제어 문자(ESC[…m)를 지운다. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** 출력에서 시험 결과 줄을 뽑는다(순수 함수 — 자가 시험 대상). */
export function parseTests(output) {
  const tests = [];
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.replace(ANSI, '');
    const m = /^\s*([✔✓✖✗])\s+(.+?)(?:\s+\(\d+(?:\.\d+)?m?s\))?\s*$/.exec(line);
    if (!m) continue;
    const name = m[2].trim();
    // node --test 의 끝 요약("✖ failing tests:")은 시험이 아니다.
    if (/^failing tests:?$/.test(name)) continue;
    tests.push({ name, ok: m[1] === '✔' || m[1] === '✓' });
  }
  // node --test 는 실패한 시험을 끝 요약에 한 번 더 적는다. 같은 이름은 한 번만 센다(실패가 하나라도 있으면 실패).
  const byName = new Map();
  for (const t of tests) byName.set(t.name, byName.has(t.name) ? byName.get(t.name) && t.ok : t.ok);
  return [...byName].map(([name, ok]) => ({ name, ok }));
}

async function main() {
  const argv = process.argv.slice(2);
  const sep = argv.indexOf('--');
  if (sep !== 1 || argv.length < 3) {
    console.error('사용법: node scripts/quality/record.mjs <이름> -- <명령> [인자…]');
    process.exit(2);
  }
  const id = argv[0];
  const [cmd, ...args] = argv.slice(2);
  const started = Date.now();
  let output = '';
  const code = await new Promise((resolve) => {
    // npm·npx 는 윈도에서 .cmd 라서 셸로 실행한다. 인자는 따옴표로 감싸 넘긴다.
    const quoted = [cmd, ...args].map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)).join(' ');
    const child = spawn(quoted, { cwd: ROOT, shell: true, stdio: ['inherit', 'pipe', 'pipe'], env: process.env });
    child.stdout.on('data', (d) => {
      process.stdout.write(d);
      output += d;
    });
    child.stderr.on('data', (d) => {
      process.stderr.write(d);
      output += d;
    });
    child.on('close', (c) => resolve(c ?? 1));
  });
  const lines = output.replace(ANSI, '').split(/\r?\n/);
  const result = {
    id,
    command: [cmd, ...args].join(' '),
    exitCode: code,
    ok: code === 0,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    tests: parseTests(output),
    tail: lines.slice(-60),
  };
  await mkdir(RUNS_DIR, { recursive: true });
  await writeFile(path.join(RUNS_DIR, `${id}.json`), JSON.stringify(result, null, 2));
  process.exit(code);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
