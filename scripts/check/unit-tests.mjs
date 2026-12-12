/**
 * 단위 시험 자동 탐색 — CI(.github/workflows/ci.yml)와 npm run ci:local 이 같은 목록을 쓰게 한 곳에서 정한다.
 * 시험 파일을 새로 만들면 목록을 고치지 않아도 여기서 찾는다(목록이 어긋나 새 시험이 빠지는 일을 막음).
 *
 * 찾는 곳: src · scripts · supabase 아래 *.test.ts · *.test.mjs · *.test.js
 * 빼는 것(까닭은 EXCLUDE 의 글):
 *   - 브라우저 시험: 이름에 .e2e. 가 있거나 playwright 를 불러오는 파일(가짜 글 빌드 · 미리보기 서버가 필요 — ci:local --with-e2e 단계)
 *   - 운영 DB 조회 시험: 이름에 -live. 가 있는 파일(ci:local --with-live 에서만)
 *   - 품질 채점 자가 시험(scripts/quality/tests): npm run score:selftest 단계가 따로 돌린다
 *
 *   node scripts/check/unit-tests.mjs           목록만 출력(빠진 파일과 까닭 포함)
 *   node scripts/check/unit-tests.mjs --run     node --test 로 실행(브라우저 시험이 아니라 node 기본 동시 실행)
 */
import { spawn } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const UNIT_ROOTS = ['src', 'scripts', 'supabase'];
export const TEST_FILE = /\.test\.(ts|mjs|js)$/;

/** 빼는 규칙(순서대로 처음 맞는 까닭을 쓴다). 순수 함수 — 자가 시험(scripts/check/selftest.mjs)이 부른다. */
export function excludeReason(rel, text = '') {
  if (rel.startsWith('scripts/quality/tests/')) return '품질 채점 자가 시험(npm run score:selftest 단계)';
  if (/\.e2e\./.test(rel)) return '브라우저 시험(ci:local --with-e2e)';
  if (/-live\./.test(rel)) return '운영 DB 조회 시험(ci:local --with-live)';
  if (/from\s+['"](?:@axe-core\/)?playwright['"]|import\(\s*['"]playwright['"]\s*\)/.test(text)) return '브라우저 시험 — playwright 사용(ci:local --with-e2e)';
  return null;
}

async function walk(dir) {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

/** @returns {Promise<{ files: string[], excluded: { file: string, reason: string }[] }>} 저장소 기준 경로(/ 구분), 이름순 */
export async function discoverUnitTests(root = ROOT) {
  const files = [];
  const excluded = [];
  for (const r of UNIT_ROOTS) {
    for (const full of await walk(path.join(root, r))) {
      const rel = path.relative(root, full).split(path.sep).join('/');
      if (!TEST_FILE.test(rel)) continue;
      const reason = excludeReason(rel, await readFile(full, 'utf8'));
      if (reason) excluded.push({ file: rel, reason });
      else files.push(rel);
    }
  }
  files.sort();
  excluded.sort((a, b) => a.file.localeCompare(b.file));
  return { files, excluded };
}

async function main() {
  const { files, excluded } = await discoverUnitTests();
  if (!process.argv.includes('--run')) {
    console.log(`단위 시험 ${files.length}개`);
    for (const f of files) console.log(`  ${f}`);
    console.log(`\n뺀 파일 ${excluded.length}개`);
    for (const e of excluded) console.log(`  ${e.file}  — ${e.reason}`);
    return;
  }
  if (files.length === 0) {
    console.error('단위 시험 파일을 하나도 찾지 못했습니다(탐색 규칙 확인).');
    process.exit(1);
  }
  console.log(`단위 시험 ${files.length}개 실행(뺀 파일 ${excluded.length}개: node scripts/check/unit-tests.mjs 로 목록 확인)`);
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, ['--test', ...files], { cwd: ROOT, stdio: 'inherit' });
    child.on('exit', (c) => resolve(c ?? 1));
  });
  process.exit(code);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
