/**
 * npm run check:staged — 커밋 전 1~2초 경량 검사. 스테이징된 파일(git add 한 내용)만 본다.
 *   1. UTF-8(BOM 없음) · 깨짐 문자(U+FFFD) 없음 (scripts/check/encoding.mjs 와 같은 검사)
 *   2. CSS rem 금지: .css 파일, .astro · .html 의 <style> 과 style="…" 속성
 *   3. 비밀 키 꼴 없음: scripts/quality/static-probe.mjs 의 패턴 + Google API 키(AIza…) · Supabase 개인 토큰(sbp_…)
 *   4. .js · .mjs · .cjs 구문 검사(node --check)
 *   5. 없앤 기능 낱말(카카오톡 상담 · 수강신청 · 수강후기 · 시간표 · 내신분석 칸 — scripts/check/removed-features.mjs, check:rules 와 같은 검사)
 *
 *   npm run check:staged                 스테이징된 파일
 *   npm run check:staged -- --changed    아직 add 하지 않은 수정 파일 · 새 파일까지(작업 폴더 내용)
 *   npm run check:staged -- --range origin/main   그 기준과 갈라진 뒤 커밋에서 바뀐 파일의 HEAD 내용(올릴 내용 — pre-push 훅이 씁니다)
 *     --tip <커밋>   --range 와 함께: HEAD 대신 그 커밋까지(git push 가 올리는 커밋)
 *
 * 커밋 전 훅은 설치하지 않는다. 올리기 전 훅(pre-push)은 npm run hooks:install 로 설치한다(scripts/install-hooks.mjs).
 * 전체 검사는 npm run check, 올리기 전 묶음은 npm run ci:local -- --fast.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkEncoding, isTextFile } from './check/encoding.mjs';
import { secretFindings } from './quality/static-probe.mjs';
import { checkRemovedFeatures } from './check/removed-features.mjs';

// 검사할 저장소: 지금 폴더의 git 작업 폴더(워커 작업공간 · 자가 시험의 임시 저장소). git 밖이면 이 파일이 있는 저장소
const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
const ROOT = top.status === 0 && top.stdout.trim() ? path.resolve(top.stdout.trim()) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JS_SYNTAX = /\.(js|mjs|cjs)$/;
// 같이 둔 남의 파일(받은 바이트 그대로)은 고치지 않으므로 보지 않는다(.gitattributes 의 -text 와 같은 범위)
const VENDOR = /^public\/admin\/vendor\//;

const REM = /(?<![\w-])\d*\.?\d+rem\b/g;

/** CSS 부분에서 rem 을 찾는다(주석 제외). 순수 함수 — 자가 시험이 부른다. */
export function remFindings(rel, text) {
  const out = [];
  const lineOf = (i) => text.slice(0, i).split('\n').length;
  /** @param {number} start @param {string} css */
  const scan = (start, css) => {
    const clean = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
    for (const m of clean.matchAll(REM)) out.push({ line: lineOf(start + m.index), message: `rem 단위(${m[0]})는 쓸 수 없습니다. px 를 쓰세요.` });
  };
  if (/\.(css|scss)$/.test(rel)) scan(0, text);
  else if (/\.(astro|html)$/.test(rel)) {
    for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) scan(m.index + m[0].indexOf(m[1]), m[1]);
    for (const m of text.matchAll(/\sstyle\s*=\s*(["'])([^"']*)\1/gi)) scan(m.index + m[0].indexOf(m[2]), m[2]);
  }
  return out.sort((x, y) => x.line - y.line);
}

/** static-probe 의 비밀 키 꼴 + 이 검사에서 더 보는 꼴. 순수 함수. */
export function stagedSecretFindings(rel, text) {
  const out = secretFindings(rel, text).map((f) => ({ line: f.line, message: `비밀 키 꼴(${f.kind})이 있습니다. 값을 지우고 .env 등 저장소 밖에 두세요.` }));
  const lineOf = (i) => text.slice(0, i).split('\n').length;
  const extra = [
    [/\bAIza[0-9A-Za-z_-]{35}\b/g, 'Google API 키'],
    [/\bsbp_[0-9a-f]{40}\b/g, 'Supabase 개인 토큰'],
  ];
  for (const [re, kind] of extra) {
    for (const m of text.matchAll(re)) out.push({ line: lineOf(m.index), message: `비밀 키 꼴(${kind})이 있습니다. 값을 지우고 .env 등 저장소 밖에 두세요.` });
  }
  return out;
}

/** 파일 하나의 바이트 검사(구문 검사 제외). 순수 함수 — 자가 시험이 부른다. */
export function checkStagedFile(rel, bytes) {
  if (VENDOR.test(rel) || !isTextFile(rel)) return [];
  const raw = checkEncoding(rel, bytes);
  const findings = raw.map((f) => ({ rule: f.rule, line: f.line, message: f.message }));
  // UTF-8 이 아닌 바이트가 있으면(몇 행이든 — BOM 만 있는 것과 구분) 글자 검사(rem · 비밀 키)는 의미 없어 여기서 끝낸다
  if (raw.some((f) => f.invalidUtf8)) return findings;
  const text = Buffer.from(bytes).toString('utf8');
  for (const f of remFindings(rel, text)) findings.push({ rule: 'no-rem', ...f });
  for (const f of stagedSecretFindings(rel, text)) findings.push({ rule: 'no-secret', ...f });
  for (const f of checkRemovedFeatures(rel, text)) findings.push({ rule: 'removed-features', ...f });
  return findings;
}

function git(args, input) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: ROOT, input, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} 실패: ${r.stderr?.toString()}`);
  return r.stdout;
}

const splitZ = (buf) => buf.toString('utf8').split('\0').filter(Boolean);

/** git 객체 내용 바이트를 git cat-file --batch 한 번으로 읽는다. prefix ':' = 스테이징 내용(index), '<커밋>:' = 그 커밋 */
function readStaged(files, prefix = ':') {
  if (files.length === 0) return new Map();
  const out = git(['cat-file', '--batch'], files.map((f) => `${prefix}${f}`).join('\n') + '\n');
  const map = new Map();
  let pos = 0;
  for (const f of files) {
    const nl = out.indexOf(0x0a, pos);
    const header = out.subarray(pos, nl).toString('utf8');
    pos = nl + 1;
    const m = /^\S+ \S+ (\d+)$/.exec(header);
    if (!m) continue; // missing 등
    const size = Number(m[1]);
    map.set(f, out.subarray(pos, pos + size));
    pos += size + 1;
  }
  return map;
}

function nodeCheck(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--check', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('exit', (code) => resolve(code === 0 ? null : err.trim()));
  });
}

async function main() {
  const started = Date.now();
  const changed = process.argv.includes('--changed');
  const rangeIdx = process.argv.indexOf('--range');
  const range = rangeIdx >= 0 ? process.argv[rangeIdx + 1] : null;
  const tipIdx = process.argv.indexOf('--tip');
  const tip = tipIdx >= 0 ? process.argv[tipIdx + 1] : 'HEAD';
  if ((rangeIdx >= 0 && (!range || range.startsWith('--'))) || (tipIdx >= 0 && (rangeIdx < 0 || !tip || tip.startsWith('--')))) {
    console.error('사용법: npm run check:staged -- --range <기준> [--tip <커밋>]  (예: --range origin/main)');
    process.exit(2);
  }
  let files;
  /** @type {Map<string, Buffer>} */
  let contents;
  if (range) {
    files = splitZ(git(['diff', '--name-only', '--diff-filter=ACMR', '-z', `${range}...${tip}`]));
    contents = readStaged(files, `${tip}:`);
  } else if (changed) {
    files = [...new Set([...splitZ(git(['diff', '--name-only', '--diff-filter=ACMR', '-z', 'HEAD'])), ...splitZ(git(['ls-files', '--others', '--exclude-standard', '-z']))])];
    contents = new Map();
    for (const f of files) contents.set(f, await readFile(path.join(ROOT, f)).catch(() => Buffer.alloc(0)));
  } else {
    files = splitZ(git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']));
    contents = readStaged(files);
  }
  const what = range ? `${range} 뒤 커밋에서 바뀐 파일` : changed ? '수정 · 새 파일' : '스테이징된 파일';
  if (files.length === 0) {
    console.log(`검사할 ${what}이 없습니다.${changed || range ? '' : ' (git add 뒤에 실행하거나 --changed 로 작업 폴더 수정 파일을 보세요)'}`);
    return;
  }

  let count = 0;
  const report = (rel, f) => {
    count += 1;
    console.error(`${rel}:${f.line}  [${f.rule}] ${f.message}`);
  };
  const syntaxTargets = [];
  for (const rel of files) {
    const bytes = contents.get(rel);
    if (!bytes) continue;
    for (const f of checkStagedFile(rel, bytes)) report(rel, f);
    if (JS_SYNTAX.test(rel) && !VENDOR.test(rel)) syntaxTargets.push(rel);
  }

  if (syntaxTargets.length) {
    // 스테이징 내용 그대로 검사하려고 임시 폴더에 같은 확장자로 써서 node --check 한다(동시 실행)
    const dir = await mkdtemp(path.join(tmpdir(), 'weiz-staged-'));
    try {
      const results = await Promise.all(
        syntaxTargets.map(async (rel, i) => {
          const tmp = path.join(dir, `${i}${path.extname(rel)}`);
          await writeFile(tmp, contents.get(rel));
          return [rel, await nodeCheck(tmp)];
        }),
      );
      for (const [rel, err] of results) {
        if (!err) continue;
        const line = /:(\d+)\r?\n/.exec(err)?.[1] ?? '1';
        const reason = err.split(/\r?\n/).find((l) => /Error/.test(l)) ?? err.split(/\r?\n/)[0];
        report(rel, { rule: 'node-check', line, message: `구문 오류: ${reason}` });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  const sec = ((Date.now() - started) / 1000).toFixed(1);
  if (count > 0) {
    console.error(`\n커밋 전 검사: ${what} ${files.length}개에서 ${count}건. 고친 뒤 다시 git add 하고 실행하세요. (${sec}초)`);
    process.exit(1);
  }
  console.log(`커밋 전 검사 통과: ${what} ${files.length}개(구문 검사 ${syntaxTargets.length}개) — UTF-8 · BOM · U+FFFD · rem · 비밀 키 꼴 · 없앤 기능 낱말 · node --check (${sec}초)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
