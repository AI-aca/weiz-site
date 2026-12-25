/**
 * npm run check:tests — 헛시험 잡기(하네스 고도화 2차 5번). PR #105 의 "항상 통과하는 시험"을 채점자가 읽어서 찾던 것을 기계로 옮겼다.
 *
 * 1단계 정적 헛단언(1초 안): 기준(origin/main) 뒤에 추가 · 수정된 시험 파일(*.test.ts|mjs|js)에서
 *   - 늘 참인 단언: assert.ok(true) · assert(true) · assert.equal(x, x)(같은 이름 · 같은 글자를 견줌)
 *   - 단언 없는 시험: test(…) / it(…) 본문에 assert · expect · 단언 도우미(파일 안에서 assert 를 부르는 함수) 호출이 0건
 *   - 실패 삼킴: try { … assert … } catch {} (빈 catch 가 단언 실패를 지움)
 *   글자열 · 주석 안의 글자는 보지 않는다(시험 표본을 글자열로 적은 자가 시험이 걸리지 않게).
 * 2단계 되돌림 검증: 임시 폴더에 git worktree add --detach 로 HEAD 를 꺼내고, 그 안에서만 수정(M)된 소스를 기준 커밋으로 되돌린 뒤
 *   바뀐 단위 시험을 돌린다. 시험이 실패하면 통과(바뀐 동작을 시험이 실제로 본다), 그대로 통과하면 실패(헛시험 의심).
 *   원래 작업 폴더는 건드리지 않는다(git stash · 파일 덮어쓰기 없음). node_modules 는 정션(복사 없음)으로 잇고,
 *   정리할 때 정션을 먼저 끊은 뒤(원래 node_modules 보호) worktree 를 지운다. 중단(Ctrl+C) 때도 정리한다.
 *
 * 예외(거짓 실패를 막음, 종료 코드 0):
 *   - 소스 변경 0개(문서 · 설정 · 자산만) → skip
 *   - 시험만 바뀜 → 1단계만
 *   - 소스는 바뀌었는데 단위 시험 변경 0개 → warn
 *   - 주석 · 빈 줄만 바뀐 소스 → 되돌리지 않음(동작이 같아 시험이 떨어질 수 없다). 그런 소스뿐이면 2단계 skip. 글자열 · 템플릿 · 정규식 안이 바뀐 것은 코드가 바뀐 것
 *   - 새 소스(A)만 → 1단계만(지우면 모듈을 못 찾아 늘 실패하므로 판별력이 없다)
 *   - --allow-refactor 또는 커밋 트레일러 "Refactor-Only: <사유>" → 2단계 헛시험 의심을 warn 으로(채점자 확인 대상, 요약에 refactorSkipped)
 *   - 브라우저 · 운영 DB · 품질 자가 시험(unit-tests.mjs excludeReason) → 2단계에서 빼고 목록만 찍는다
 *
 *   node scripts/check-mutation.mjs [--base origin/main] [--repo <폴더>] [--allow-refactor] [--static-only] [--json]
 * 종료 코드: 0 통과 · 건너뜀 · 경고, 1 헛단언 또는 헛시험 의심, 2 사용법 · 환경 오류. 외부 패키지 없음.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, rmdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { excludeReason, TEST_FILE, UNIT_ROOTS } from './check/unit-tests.mjs';

const HERE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = '사용법: node scripts/check-mutation.mjs [--base origin/main] [--repo <폴더>] [--allow-refactor] [--static-only] [--json]';
/** 되돌린 시험 한 번의 상한(시험이 멈춰도 정리까지 가게) */
const RUN_TIMEOUT_MS = 10 * 60 * 1000;

// ── 1단계: 정적 헛단언 ──

/** commentsOnly 로 지울 때의 표시: 주석 글자 · 템플릿 글자열 안의 줄바꿈 */
const GONE = '\u0000';
const TPL_NL = '\u0001';

/**
 * 글자열 · 주석 · 정규식 글자를 같은 길이의 공백으로 지운다(줄 · 자리 유지). 글자열 따옴표는 남긴다.
 * commentsOnly: 주석만 GONE 으로 지우고 글자열 · 정규식은 그대로 둔다(템플릿 안 줄바꿈은 TPL_NL — codeOf 가 쓴다).
 */
export function maskCode(text, commentsOnly = false) {
  const out = text.split('');
  const blank = (from, to, comment = false) => {
    if (commentsOnly && !comment) {
      for (let k = from; k < to; k += 1) if (out[k] === '\n') out[k] = TPL_NL;
      return;
    }
    for (let k = from; k < to; k += 1) if (out[k] !== '\n') out[k] = comment && commentsOnly ? GONE : ' ';
  };
  let i = 0;
  /** 템플릿 글자열 안 ${ … } 깊이 */
  const tpl = [];
  let prev = ''; // 마지막 의미 글자(정규식 / 나눗셈 구분)
  /** 열린 소괄호마다: if · while · for 의 조건 괄호인가(그 닫는 괄호 뒤의 / 는 나눗셈이 아니라 정규식) */
  const heads = [];
  let afterHead = false;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (tpl.length && c === '}' && tpl[tpl.length - 1] === 0) {
      // ${ … } 가 끝나고 템플릿 글자열로 돌아간다
      tpl.pop();
      i = scanTemplate(i + 1);
      continue;
    }
    if (c === '{' && tpl.length) tpl[tpl.length - 1] += 1;
    if (c === '}' && tpl.length) tpl[tpl.length - 1] -= 1;
    if (c === '/' && n === '/') {
      const end = text.indexOf('\n', i);
      const e = end < 0 ? text.length : end;
      blank(i, e, true);
      i = e;
      continue;
    }
    if (c === '/' && n === '*') {
      const end = text.indexOf('*/', i + 2);
      const e = end < 0 ? text.length : end + 2;
      blank(i, e, true);
      i = e;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      blank(i + 1, Math.min(j, text.length));
      i = j + 1;
      prev = c;
      continue;
    }
    if (c === '`') {
      i = scanTemplate(i + 1);
      prev = '`';
      continue;
    }
    if (c === '/' && (prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || (prev === ')' && afterHead) || /\b(?:return|typeof|case|of|in|do|else|throw|void|delete|await|yield)$/.test(text.slice(Math.max(0, i - 16), i).trimEnd()))) {
      // 정규식 글자
      let j = i + 1;
      let cls = false;
      while (j < text.length && text[j] !== '\n') {
        if (text[j] === '\\') j += 2;
        else {
          if (text[j] === '[') cls = true;
          else if (text[j] === ']') cls = false;
          else if (text[j] === '/' && !cls) break;
          j += 1;
        }
      }
      if (j < text.length && text[j] === '/') {
        blank(i + 1, j);
        i = j + 1;
        prev = '/';
        continue;
      }
    }
    if (c === '(') heads.push(/(?:^|[^\w$.])(?:if|while|for(?:\s+await)?|with)$/.test(text.slice(Math.max(0, i - 16), i).trimEnd()));
    else if (c === ')') afterHead = heads.pop() ?? false;
    if (!/\s/.test(c)) prev = c;
    i += 1;
  }
  return out.join('');

  /** 템플릿 글자열 본문을 지우고 닫는 ` 다음 자리 또는 ${ 다음 자리를 돌려준다 */
  function scanTemplate(start) {
    let j = start;
    while (j < text.length) {
      if (text[j] === '\\') {
        blank(j, Math.min(j + 2, text.length));
        j += 2;
        continue;
      }
      if (text[j] === '`') return j + 1;
      if (text[j] === '$' && text[j + 1] === '{') {
        tpl.push(0);
        return j + 2;
      }
      blank(j, j + 1);
      j += 1;
    }
    return j;
  }
}

/** 주석 · 빈 줄 · 줄 끝 빈칸을 뺀 코드. 글자열 · 템플릿 · 정규식 안은 글자 그대로 */
function codeOf(text) {
  return maskCode(text.replace(/\r\n/g, '\n'), true)
    .replaceAll(GONE, '')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l !== '')
    .join('\n');
}
/** 주석 · 빈 줄만 바뀌었는가. .astro(마크업의 // 를 가릴 수 없음) · .json 은 늘 코드로 본다. 순수 함수 — 자가 시험이 부른다 */
export const isCommentOnly = (file, before, after) => /\.(?:ts|mts|cts|mjs|cjs|js)$/.test(file) && codeOf(before) === codeOf(after);

/** open 자리의 여는 괄호와 짝인 닫는 괄호 자리(지운 글자 기준). 못 찾으면 -1 */
function matchBracket(masked, open) {
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const o = masked[open];
  const cl = pairs[o];
  let depth = 0;
  for (let k = open; k < masked.length; k += 1) {
    if (masked[k] === o) depth += 1;
    else if (masked[k] === cl && --depth === 0) return k;
  }
  return -1;
}

const lineAt = (text, index) => text.slice(0, index).split('\n').length;
/** 단언으로 치는 호출. playwright 의 waitFor · waitForURL 등은 조건이 안 맞으면 시간 초과로 던지므로 단언으로 본다 */
const ASSERT_CALL = /\bassert\b|\bexpect\s*\(|\bt\.assert\b|\.rejects\s*\(|\.throws\s*\(|\.waitFor(?:URL|Selector|Function|Event|Response|Request)?\s*\(/;

/** 파일 안에서 단언을 부르는 함수 이름(단언 도우미). function f() {…assert…} · const f = (…) => {…assert…} */
function assertHelpers(masked) {
  const names = new Set();
  const re = /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(|\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b[^(]*\(|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g;
  for (let round = 0; round < 3; round += 1) {
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(masked))) {
      const name = m[1] ?? m[2];
      const brace = masked.indexOf('{', re.lastIndex);
      const semi = masked.indexOf('\n', re.lastIndex);
      // 한 줄 화살표 함수(중괄호 없음)는 그 줄을 본문으로 본다
      const oneLine = /=>\s*[^{\s]/.test(masked.slice(m.index, semi < 0 ? undefined : semi));
      const body = oneLine ? masked.slice(re.lastIndex, semi < 0 ? undefined : semi) : brace < 0 ? '' : masked.slice(brace, matchBracket(masked, brace) + 1);
      if (ASSERT_CALL.test(body) || [...names].some((h) => new RegExp(`\\b${h.replace(/\$/g, '\\$')}\\s*\\(`).test(body))) names.add(name);
    }
  }
  return names;
}

/**
 * 시험 파일 한 개의 헛단언. 순수 함수 — 자가 시험(scripts/check/mutation.test.mjs)이 부른다.
 * @param {string} text
 * @returns {{ line: number, kind: 'always-true' | 'same-operands' | 'no-assert' | 'swallowed', message: string }[]}
 */
export function staticFindings(text) {
  const masked = maskCode(text);
  /** @type {{ line: number, kind: 'always-true' | 'same-operands' | 'no-assert' | 'swallowed', message: string }[]} */
  const out = [];
  let m;

  const alwaysTrue = /\bassert(?:\.ok|\.strict\.ok)?\s*\(\s*(?:true|1|!0|!!1)\s*[,)]/g;
  while ((m = alwaysTrue.exec(masked))) out.push({ line: lineAt(text, m.index), kind: 'always-true', message: `늘 참인 단언 "${text.slice(m.index, m.index + m[0].length).trim()}" — 실제 결과 값을 견주세요.` });

  const eq = /\bassert(?:\.strict)?\.(?:strictEqual|equal|deepEqual|deepStrictEqual)\s*\(/g;
  while ((m = eq.exec(masked))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(masked, open);
    if (close < 0) continue;
    const args = splitArgs(text, masked, open + 1, close);
    if (args.length >= 2 && args[0] && args[0] === args[1] && /^(?:[\w$.]+|'[^']*'|"[^"]*"|-?\d[\d.]*)$/.test(args[0])) {
      out.push({ line: lineAt(text, m.index), kind: 'same-operands', message: `같은 값끼리 견줌 "${args[0]}" — 늘 통과합니다. 한쪽을 시험할 함수의 결과로 바꾸세요.` });
    }
  }

  const helpers = assertHelpers(masked);
  const helperCall = helpers.size ? new RegExp(`\\b(?:${[...helpers].map((h) => h.replace(/\$/g, '\\$')).join('|')})\\s*\\(`) : null;
  const testCall = /(?:^|[^\w$.])(?:test|it)(?:\.only|\.skip|\.todo)?\s*\(/gm;
  while ((m = testCall.exec(masked))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(masked, open);
    if (close < 0) continue;
    if (/\.(?:skip|todo)\s*\($/.test(m[0])) continue;
    const call = masked.slice(open, close + 1);
    const arrow = call.search(/=>\s*\{|\bfunction\b[^{]*\{/);
    if (arrow < 0) continue; // 본문 없는 시험(test.todo 꼴 · 함수 참조)
    const bodyOpen = open + call.indexOf('{', arrow);
    const bodyClose = matchBracket(masked, bodyOpen);
    if (bodyClose < 0) continue;
    const body = masked.slice(bodyOpen, bodyClose + 1);
    // 안에 하위 시험(t.test · test)이 있으면 그 하위 시험이 따로 걸린다
    if (/(?:^|[^\w$])(?:t\.test|test|it)\s*\(/.test(body.slice(1))) continue;
    if (ASSERT_CALL.test(body) || (helperCall && helperCall.test(body))) continue;
    out.push({ line: lineAt(text, m.index + (/^[^\w$.]/.test(m[0]) ? 1 : 0)), kind: 'no-assert', message: '단언(assert · expect · 단언 도우미)이 하나도 없는 시험 — 예외만 안 나면 통과합니다. 결과 값을 assert 로 견주세요.' });
  }

  const tryRe = /\btry\s*\{/g;
  while ((m = tryRe.exec(masked))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(masked, open);
    if (close < 0) continue;
    const after = /^\s*catch\s*(?:\([^)]*\))?\s*\{/.exec(masked.slice(close + 1));
    if (!after) continue;
    const cOpen = close + 1 + after[0].length - 1;
    const cClose = matchBracket(masked, cOpen);
    if (cClose < 0) continue;
    if (masked.slice(cOpen + 1, cClose).trim() !== '') continue;
    if (!ASSERT_CALL.test(masked.slice(open, close + 1))) continue;
    out.push({ line: lineAt(text, m.index), kind: 'swallowed', message: 'try 안의 단언 실패를 빈 catch {} 가 지웁니다 — 시험이 늘 통과합니다. catch 를 없애거나 assert.throws · assert.rejects 를 쓰세요.' });
  }
  return out.sort((a, b) => a.line - b.line);
}

/** 괄호 안 인자를 쉼표로 나눠 원래 글자로 돌려준다(겹친 괄호 안 쉼표는 나누지 않음) */
function splitArgs(text, masked, from, to) {
  const args = [];
  let depth = 0;
  let start = from;
  for (let k = from; k < to; k += 1) {
    const c = masked[k];
    if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (c === ',' && depth === 0) {
      args.push(text.slice(start, k).trim());
      start = k + 1;
    }
  }
  args.push(text.slice(start, to).trim());
  return args;
}

// ── 분류 ──

const CODE_EXT = /\.(ts|tsx|mts|cts|mjs|cjs|js|astro|json)$/;
const isUnder = (rel, roots) => roots.some((r) => rel === r || rel.startsWith(`${r}/`));

/**
 * 바뀐 파일을 나눈다. 순수 함수 — 자가 시험이 부른다.
 * @param {{ status: string, file: string }[]} changes git diff --name-status(--no-renames)
 * @param {(rel: string) => string} readText 시험 파일 내용(excludeReason 이 playwright import 를 본다)
 */
export function classify(changes, readText = () => '') {
  const tests = [];
  const unitTests = [];
  const excludedTests = [];
  const modifiedSources = [];
  const addedSources = [];
  for (const { status, file } of changes) {
    if (status !== 'A' && status !== 'M') continue;
    if (TEST_FILE.test(file)) {
      tests.push(file);
      if (!isUnder(file, UNIT_ROOTS)) continue;
      const reason = excludeReason(file, readText(file));
      if (reason) excludedTests.push({ file, reason });
      else unitTests.push(file);
      continue;
    }
    if (/(^|\/)(__tests__|tests)\//.test(file) || /\.e2e\./.test(file)) continue; // 시험 도우미 · 표본
    if (!isUnder(file, ['src', 'scripts', 'supabase/functions'])) continue; // docs · public · verify · reports · 설정
    if (!CODE_EXT.test(file) || file.endsWith('.md')) continue;
    (status === 'M' ? modifiedSources : addedSources).push(file);
  }
  return { tests, unitTests, excludedTests, modifiedSources, addedSources };
}

// ── git ──

function cleanEnv() {
  const env = { ...process.env };
  // 훅(pre-push) 안에서 불려도 임시 worktree 의 git 이 바깥 GIT_DIR · GIT_INDEX_FILE 을 따라가지 않게
  for (const k of Object.keys(env)) if (k.startsWith('GIT_') && k !== 'GIT_TERMINAL_PROMPT') delete env[k];
  // 바깥이 node --test 안이면(자가 시험 · ci:local unit) 안쪽 node --test 가 부모에게만 보고하고 종료 코드 0 을 내므로 지운다
  delete env.NODE_TEST_CONTEXT;
  return env;
}

function gitIn(cwd) {
  return (...args) => {
    const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd, encoding: 'utf8', env: cleanEnv(), maxBuffer: 64 * 1024 * 1024 });
    return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim(), raw: r.stdout ?? '' };
  };
}

/** name-status -z 출력: 상태\0파일\0 … */
function parseNameStatus(raw) {
  const parts = raw.split('\0').filter((p) => p !== '');
  const out = [];
  for (let k = 0; k + 1 < parts.length; k += 2) out.push({ status: parts[k][0], file: parts[k + 1] });
  return out;
}

// ── 2단계: 임시 worktree ──

/** 정션(또는 링크)을 끊는다. 대상 폴더(원래 node_modules)는 건드리지 않는다. */
function unlinkJunction(p) {
  try {
    unlinkSync(p);
  } catch {
    try {
      rmdirSync(p); // Windows 정션은 rmdir 로도 끊긴다(비어 있지 않아도 링크만 지움)
    } catch {
      /* 없으면 그만 */
    }
  }
}

function makeCleanup(repo, tmpDir, junction) {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    // 1) 정션을 먼저 끊는다: worktree remove · rm 이 정션을 따라가 원래 node_modules 를 지우는 일을 막는다
    if (junction) unlinkJunction(junction);
    const git = gitIn(repo);
    git('worktree', 'remove', '--force', tmpDir);
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* 남은 폴더는 prune 뒤에도 남을 수 있다 — 임시 폴더라 OS 가 지운다 */
    }
    git('worktree', 'prune');
  };
}

/**
 * @returns {{ status: 'pass' | 'fail' | 'warn', code: number | null, output: string, loadError: boolean }}
 */
function revertAndRun(repo, base, modifiedSources, unitTests) {
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'weiz-mutation-'));
  const git = gitIn(repo);
  let junction = null;
  const cleanup = makeCleanup(repo, tmpDir, null);
  const onSignal = (sig) => {
    cleanupWithJunction();
    process.exit(sig === 'SIGINT' ? 130 : 143);
  };
  const cleanupWithJunction = () => {
    if (junction) unlinkJunction(junction);
    cleanup();
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    // mkdtemp 가 만든 빈 폴더에 worktree 를 바로 만든다(빈 폴더면 git 이 받아 준다)
    const add = git('worktree', 'add', '--detach', tmpDir, 'HEAD');
    if (!add.ok) throw new Error(`git worktree add 실패: ${add.err}`);
    const nm = path.join(repo, 'node_modules');
    if (existsSync(nm)) {
      junction = path.join(tmpDir, 'node_modules');
      symlinkSync(nm, junction, 'junction');
    }
    const co = gitIn(tmpDir)('checkout', base, '--', ...modifiedSources);
    if (!co.ok) throw new Error(`기준 커밋으로 되돌리기 실패: ${co.err}`);
    const r = spawnSync(process.execPath, ['--test', ...unitTests], { cwd: tmpDir, encoding: 'utf8', env: { ...cleanEnv(), FORCE_COLOR: '0', NO_COLOR: '1' }, timeout: RUN_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 });
    const output = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    const loadError = /ERR_MODULE_NOT_FOUND|does not provide an export named|SyntaxError/.test(output);
    return { status: r.status === 0 ? 'fail' : 'pass', code: r.status, output, loadError };
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    cleanupWithJunction();
  }
}

// ── 실행 ──

/**
 * @param {{ repo?: string, base?: string, allowRefactor?: boolean, staticOnly?: boolean }} opts
 */
export function checkMutation(opts = {}) {
  const repo = path.resolve(opts.repo ?? HERE_ROOT);
  const git = gitIn(repo);
  const top = git('rev-parse', '--show-toplevel');
  if (!top.ok) return { exit: 2, summary: { error: `git 저장소가 아닙니다: ${repo}` } };
  let baseRef = opts.base ?? 'origin/main';
  if (!opts.base && !git('rev-parse', '--verify', '--quiet', baseRef).ok) baseRef = 'main';
  if (!git('rev-parse', '--verify', '--quiet', baseRef).ok) return { exit: 2, summary: { error: `기준 ${baseRef} 을(를) 찾지 못했습니다(--base 로 주세요).` } };
  const base = git('merge-base', baseRef, 'HEAD').out;
  const head = git('rev-parse', 'HEAD').out;
  const diff = git('diff', '--no-renames', '--name-status', '-z', `${base}...HEAD`);
  if (!diff.ok) return { exit: 2, summary: { error: `git diff 실패: ${diff.err}` } };
  const changes = parseNameStatus(diff.raw);
  const read = (rel) => {
    const r = gitIn(repo)('show', `HEAD:${rel}`);
    return r.ok ? r.raw : '';
  };
  const cls = classify(changes, read);
  const readBase = (rel) => {
    const r = git('show', `${base}:${rel}`);
    return r.ok ? r.raw : null;
  };
  const commentOnlySources = cls.modifiedSources.filter((f) => {
    const before = readBase(f);
    return before !== null && isCommentOnly(f, before, read(f));
  });
  cls.modifiedSources = cls.modifiedSources.filter((f) => !commentOnlySources.includes(f));
  const trailers = git('log', '--format=%(trailers:key=Refactor-Only,valueonly)', `${base}..HEAD`).out.split('\n').map((s) => s.trim()).filter(Boolean);
  const refactorReason = opts.allowRefactor ? '--allow-refactor' : trailers[0] ?? null;

  /** @type {Record<string, unknown>} */
  const summary = { tool: 'check:tests', base: baseRef, baseCommit: base, head, ...cls, commentOnlySources, static: [], stage2: null, notes: [] };
  const notes = /** @type {string[]} */ (summary.notes);
  let exit = 0;

  // 1단계
  const staticHits = [];
  for (const f of cls.tests) for (const h of staticFindings(read(f))) staticHits.push({ file: f, ...h });
  summary.static = staticHits;
  if (staticHits.length) exit = 1;

  // 2단계
  const stage2 = (status, why, extra = {}) => (summary.stage2 = { status, why, ...extra });
  if (opts.staticOnly) stage2('skip', '--static-only');
  else if (cls.modifiedSources.length === 0 && cls.addedSources.length === 0) stage2('skip', commentOnlySources.length ? '소스는 주석 · 빈 줄만 바뀜(1단계만)' : cls.tests.length ? '소스 변경 없음(시험만 바뀜 — 1단계만)' : '소스 변경 없음');
  else if (cls.modifiedSources.length === 0) stage2('skip', '신규 파일 전용(새 소스는 지우면 모듈을 못 찾아 늘 실패 — 1단계만)');
  else if (cls.unitTests.length === 0) {
    stage2('warn', `관련 단위 시험 변경 없음(수정된 소스 ${cls.modifiedSources.length}개)`);
  } else {
    let r;
    try {
      r = revertAndRun(repo, base, cls.modifiedSources, cls.unitTests);
    } catch (e) {
      return { exit: 2, summary: { ...summary, error: String(e?.message ?? e) } };
    }
    const tail = r.output.replace(/\r/g, '').split('\n').filter((l) => /^(?:not ok|ℹ (?:tests|pass|fail))\b/.test(l.trim())).slice(0, 12);
    if (r.status === 'pass') {
      stage2('pass', `수정된 소스를 기준으로 되돌리자 단위 시험이 실패함(종료 코드 ${r.code})${r.loadError ? ' — 모듈 로드 · 구문 오류로 실패: 판별력이 약할 수 있음' : ''}`, { loadError: r.loadError, tail });
      if (r.loadError) notes.push('되돌린 소스에 새 export 가 없어서 시험이 불러오기 단계에서 실패했습니다. 동작을 견주는 단언이 있는지 채점자가 한 번 봅니다.');
    } else if (refactorReason) {
      stage2('warn', `되돌려도 시험이 통과 — 리팩터링 전용(${refactorReason})이라 경고로 둠`, { passedTests: cls.unitTests, tail });
      summary.refactorSkipped = true;
      summary.refactorReason = refactorReason;
    } else {
      stage2('fail', '수정된 소스를 기준으로 되돌려도 단위 시험이 모두 통과 — 헛시험 의심(바뀐 동작을 보는 단언이 없음)', { passedTests: cls.unitTests, tail });
      exit = 1;
    }
  }
  if (commentOnlySources.length) notes.push(`주석 · 빈 줄만 바뀌어 되돌리지 않은 소스: ${commentOnlySources.join(', ')}`);
  if (cls.excludedTests.length) notes.push(`2단계에서 뺀 시험 ${cls.excludedTests.length}개(브라우저 · 운영 DB · 품질 자가 시험 — 서버 · 가짜 DB 필요)`);
  summary.ok = exit === 0;
  return { exit, summary };
}

function print(summary) {
  const s = summary;
  console.log(`헛시험 잡기(check:tests) · 기준 ${s.base} ${String(s.baseCommit).slice(0, 7)} → HEAD ${String(s.head).slice(0, 7)}`);
  console.log(`  바뀐 시험 ${s.tests.length}개(단위 ${s.unitTests.length}) · 수정 소스 ${s.modifiedSources.length}개 · 새 소스 ${s.addedSources.length}개`);
  if (s.static.length) {
    console.error(`✗ 1단계 헛단언 ${s.static.length}건`);
    for (const h of s.static) console.error(`  ${h.file}:${h.line}  [${h.kind}] ${h.message}`);
  } else console.log(`✓ 1단계 헛단언 0건(시험 파일 ${s.tests.length}개)`);
  const st = s.stage2;
  const mark = { pass: '✓', skip: '-', warn: '!', fail: '✗' }[st.status];
  (st.status === 'fail' ? console.error : console.log)(`${mark} 2단계 되돌림 검증 ${st.status}: ${st.why}`);
  if (st.passedTests) for (const f of st.passedTests) console.error(`  되돌려도 통과: ${f}`);
  if (st.status !== 'skip' && st.status !== 'warn' && s.modifiedSources.length) console.log(`  되돌린 소스: ${s.modifiedSources.join(', ')}`);
  for (const e of s.excludedTests) console.log(`  뺀 시험: ${e.file} — ${e.reason}`);
  for (const n of s.notes) console.log(`  참고: ${n}`);
  console.log(s.ok ? '헛시험 잡기 통과' : '헛시험 잡기 실패 — 위 줄의 시험을 고치세요(바뀐 소스의 동작을 결과 값으로 견주는 단언).');
}

function main() {
  const argv = process.argv.slice(2);
  const known = new Set(['--base', '--repo', '--allow-refactor', '--static-only', '--json']);
  const val = (flag) => {
    const i = argv.indexOf(flag);
    if (i < 0) return undefined;
    const v = argv[i + 1];
    if (!v || v.startsWith('--')) {
      console.error(USAGE);
      process.exit(2);
    }
    return v;
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (!known.has(argv[i])) {
      console.error(`알 수 없는 옵션 ${argv[i]}\n${USAGE}`);
      process.exit(2);
    }
    if (argv[i] === '--base' || argv[i] === '--repo') i += 1;
  }
  const { exit, summary } = checkMutation({ base: val('--base'), repo: val('--repo'), allowRefactor: argv.includes('--allow-refactor'), staticOnly: argv.includes('--static-only') });
  if (argv.includes('--json')) console.log(JSON.stringify(summary, null, 2));
  else if (summary.error) console.error(`✗ ${summary.error}`);
  else print(summary);
  process.exit(exit);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

