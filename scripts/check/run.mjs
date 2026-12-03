/**
 * npm run check:rules — scripts/check/rules.mjs 의 규칙을 src·public 과 빌드 결과(dist)에 적용한다.
 * dist 가 없으면 빌드 결과 검사는 건너뛰고 그 사실을 출력한다(CI 는 build 뒤에 실행).
 * dist 가 있으면 성능 예산(scripts/check/budget.mjs: 첫 화면 JS·preload 글꼴·첫 화면 이미지·렌더를 막는 CSS·첫 화면 제목 글자의 preload 조각 포함·첫 화면 뒤 칸 그리기 미룸)도 검사한다.
 *   --require-dist : dist 가 없으면 실패로 처리
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rules } from './rules.mjs';
import { BUDGET, checkBudget } from './budget.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const requireDist = process.argv.includes('--require-dist');

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

const roots = ['src', 'public'];
const hasDist = await exists(path.join(ROOT, 'dist'));
if (hasDist) roots.push('dist');

const files = [];
for (const r of roots) {
  if (await exists(path.join(ROOT, r))) files.push(...(await walk(path.join(ROOT, r))));
}

let count = 0;
for (const full of files) {
  const rel = path.relative(ROOT, full).split(path.sep).join('/');
  const applicable = rules.filter((rule) => rule.applies(rel));
  if (applicable.length === 0) continue;
  const text = await readFile(full, 'utf8');
  for (const rule of applicable) {
    for (const f of rule.check(rel, text)) {
      count += 1;
      console.error(`${rel}:${f.line}  [${rule.id}] ${f.message}`);
    }
  }
}

let budgetNote = '';
if (hasDist) {
  const { findings, pages } = await checkBudget(path.join(ROOT, 'dist'));
  for (const f of findings) {
    count += 1;
    console.error(`dist${f.file}  [perf-budget] ${f.message}`);
  }
  const maxJs = Math.max(...pages.map((p) => p.js));
  const maxFont = Math.max(...pages.map((p) => p.fontBytes));
  const maxImage = Math.max(...pages.map((p) => p.imageMax ?? 0));
  const maxCss = Math.max(...pages.map((p) => p.css ?? 0));
  budgetNote = `, 성능 예산: 첫 화면 JS 최대 ${(maxJs / 1024).toFixed(1)}/${BUDGET.firstScreenJsGzip / 1024}KB gzip · preload 글꼴 최대 ${(maxFont / 1024).toFixed(1)}/${BUDGET.preloadFontBytes / 1024}KB · 첫 화면 이미지 최대 ${(maxImage / 1024).toFixed(1)}/${BUDGET.firstScreenImageBytes / 1024}KB · 렌더를 막는 CSS 최대 ${(maxCss / 1024).toFixed(1)}/${BUDGET.renderBlockingCssGzip / 1024}KB gzip`;
}

if (!hasDist) {
  const msg = 'dist 가 없어 빌드 결과 검사(service_role·viewport·금지 문구·성능 예산)를 건너뛰었습니다. npm run build 후 다시 실행하세요.';
  if (requireDist) {
    console.error(msg);
    process.exit(1);
  }
  console.warn(msg);
}

if (count > 0) {
  console.error(`\n저장소 규칙 위반 ${count}건. 각 줄의 안내대로 고친 뒤 npm run check 를 다시 실행하세요.`);
  process.exit(1);
}
console.log(`저장소 규칙 검사 통과 (${rules.length}개 규칙, 파일 ${files.length}개${hasDist ? ', dist 포함' : ''}${budgetNote})`);
