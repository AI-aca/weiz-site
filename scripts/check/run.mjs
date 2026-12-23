/**
 * npm run check:rules — scripts/check/rules.mjs 의 규칙을 src·public 과 빌드 결과(dist)에 적용한다.
 * dist 가 없으면 빌드 결과 검사는 건너뛰고 그 사실을 출력한다(CI 는 build 뒤에 실행).
 * dist 가 있으면 감춘 센터(센터 페이지가 없는 센터)의 이름 · 주소 · 전화 · id 가 방문자 HTML · JS · 자료 파일에 없는지(scripts/check/hidden-centers.mjs)도 본다.
 * dist 가 있으면 방문자 페이지가 받는 HTML · JS 에 합격 실적 실명 칸 · 실명 함수 이름이 없는지(scripts/check/private-names.mjs)와 성능 예산(scripts/check/budget.mjs: 첫 화면 JS·preload 글꼴·첫 화면 이미지·렌더를 막는 CSS·첫 화면 제목 글자의 preload 조각 포함·첫 화면 뒤 칸 그리기 미룸)도 검사한다.
 * dist 와 상관없이 서버 함수용 복사본(supabase/functions/_shared)이 원본(src/lib)과 같은지도 본다(scripts/check/shared-copy.mjs).
 * ci-local 단계가 모두 GitHub 검사(ci.yml)에 있거나 빠진 까닭이 적혀 있는지도 본다(scripts/check/ci-parity.mjs).
 * src · public · supabase · scripts · docs 의 글자 파일이 UTF-8(BOM 없음)이고 깨짐 문자(U+FFFD)가 없는지도 본다(scripts/check/encoding.mjs).
 * 조사 괄호(josa-paren)는 src 와 서버 함수(supabase/functions, _shared 빼고)의 코드 글자를 본다(주석 · 시험 제외).
 * 없앤 기능 낱말(removed-features)은 src · dist 와 함께 HANDOFF.md · AGENTS.md · docs/*.md · scripts(검사 폴더 제외)도 본다(scripts/check/removed-features.mjs).
 *   --require-dist : dist 가 없으면 실패로 처리
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isJosaParenTarget, rules } from './rules.mjs';
import { BUDGET, BUDGET_WARN_RATIO, budgetWarnings, checkBudget } from './budget.mjs';
import { checkPrivateNames } from './private-names.mjs';
import { checkHiddenCenters } from './hidden-centers.mjs';
import { checkHeaders } from './headers.mjs';
import { checkSharedCopies, SHARED_COPY_FILES } from './shared-copy.mjs';
import { checkEncoding, ENCODING_ROOTS, isEncodingTarget } from './encoding.mjs';
import { isRemovedFeaturesTarget } from './removed-features.mjs';
import { checkCiParity } from './ci-parity.mjs';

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
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules') continue;
      out.push(...(await walk(full)));
    }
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
// 문서 · 스크립트는 없앤 기능 낱말 규칙만 본다(다른 규칙의 applies 는 src · public · dist 만 고른다)
for (const r of ['docs', 'scripts']) {
  if (await exists(path.join(ROOT, r))) files.push(...(await walk(path.join(ROOT, r))).filter((f) => isRemovedFeaturesTarget(path.relative(ROOT, f).split(path.sep).join('/'))));
}
// 서버 함수(supabase/functions, _shared 복사본 빼고)는 조사 괄호 규칙만 본다(서버가 돌려주는 글자)
if (await exists(path.join(ROOT, 'supabase/functions'))) files.push(...(await walk(path.join(ROOT, 'supabase/functions'))).filter((f) => isJosaParenTarget(path.relative(ROOT, f).split(path.sep).join('/'))));
for (const r of ['HANDOFF.md', 'AGENTS.md']) if (await exists(path.join(ROOT, r))) files.push(path.join(ROOT, r));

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

for (const f of await checkSharedCopies(ROOT)) {
  count += 1;
  console.error(`${f.file}  [shared-copy] ${f.message}`);
}

// ci-local 단계가 GitHub 검사(ci.yml)에 있거나 빠진 까닭이 적혀 있는지(scripts/check/ci-parity.mjs)
for (const f of checkCiParity(await readFile(path.join(ROOT, 'scripts/ci-local.mjs'), 'utf8'), await readFile(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8'))) {
  count += 1;
  console.error(`scripts/ci-local.mjs  [ci-parity] ${f.message}`);
}

// 인코딩(UTF-8 BOM 없음 · 깨짐 문자 U+FFFD): dist 는 빌드 결과라 보지 않는다
let encodingFiles = 0;
for (const r of ENCODING_ROOTS) {
  if (!(await exists(path.join(ROOT, r)))) continue;
  for (const full of await walk(path.join(ROOT, r))) {
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    if (!isEncodingTarget(rel)) continue;
    encodingFiles += 1;
    for (const f of checkEncoding(rel, await readFile(full))) {
      count += 1;
      console.error(`${rel}:${f.line}  [${f.rule}] ${f.message}`);
    }
  }
}

/** 한도의 95% 를 넘은 예산(통과지만 알림 — 끝 줄 아래에 눈에 띄게 찍는다) */
let budgetWarn = [];
let budgetNote = `, 서버 함수용 복사본 ${SHARED_COPY_FILES.length}개, 인코딩 검사 글자 파일 ${encodingFiles}개`;
if (hasDist) {
  const { findings, pages } = await checkBudget(path.join(ROOT, 'dist'));
  for (const f of findings) {
    count += 1;
    console.error(`dist${f.file}  [perf-budget] ${f.message}`);
  }
  budgetWarn = budgetWarnings(pages);
  const maxJs = Math.max(...pages.map((p) => p.js));
  const maxFont = Math.max(...pages.map((p) => p.fontBytes));
  const maxImage = Math.max(...pages.map((p) => p.imageMax ?? 0));
  const maxCss = Math.max(...pages.map((p) => p.css ?? 0));
  const priv = await checkPrivateNames(path.join(ROOT, 'dist'));
  for (const f of priv.findings) {
    count += 1;
    console.error(`dist${f.file}  [result-private-dist] ${f.message}`);
  }
  const hid = await checkHiddenCenters(path.join(ROOT, 'dist'));
  for (const f of hid.findings) {
    count += 1;
    console.error(`dist${f.file}  [hidden-center-dist] ${f.message}`);
  }
  // 배포 응답 머리(dist/_headers — /_covers/ 1년 immutable · /fonts/ 하루, 마지막 점검 1223b N1)
  const hdr = await checkHeaders(path.join(ROOT, 'dist'));
  for (const f of hdr.findings) {
    count += 1;
    console.error(`dist${f.file}  [headers-dist] ${f.message}`);
  }
  budgetNote += `, 응답 머리 검사: 작은 판 ${hdr.covers}개`;
  budgetNote += `, 감춘 센터 검사: ${hid.hidden.length ? hid.hidden.join(' · ') : '없음'}${hid.skipped ? '(센터 페이지 없음 — 건너뜀)' : ''}`;
  budgetNote += `, 실명 길 검사: 방문자 페이지 ${priv.pages}개 · 스크립트 ${priv.scripts}개, 성능 예산:`;
  budgetNote += ` 첫 화면 JS 최대 ${(maxJs / 1024).toFixed(1)}/${BUDGET.firstScreenJsGzip / 1024}KB gzip · preload 글꼴 최대 ${(maxFont / 1024).toFixed(1)}/${BUDGET.preloadFontBytes / 1024}KB · 첫 화면 이미지 최대 ${(maxImage / 1024).toFixed(1)}/${BUDGET.firstScreenImageBytes / 1024}KB · 렌더를 막는 CSS 최대 ${(maxCss / 1024).toFixed(1)}/${BUDGET.renderBlockingCssGzip / 1024}KB gzip`;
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
for (const w of budgetWarn) {
  const kb = (n) => `${(n / 1024).toFixed(2)}KB`;
  console.warn(
    `⚠⚠ [perf-budget 알림] ${w.label} ${kb(w.value)} / 한도 ${kb(w.limit)} (${((w.value / w.limit) * 100).toFixed(1)}%, ${w.url}) — 한도의 ${BUDGET_WARN_RATIO * 100}% 를 넘었습니다. ` +
      '통과지만 다음 변경이 조금만 늘어도 막힙니다. 늘기 전에 덜어 내세요(한도를 올려 맞추지 않습니다, docs/09).',
  );
}
