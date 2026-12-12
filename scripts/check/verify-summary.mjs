/**
 * npm run check:summary — 작성 담당의 ci:local 결과 요약(reports/ci-local/summary.json)을 채점자가 믿어도 되는지 기계로 가린다(하네스 고도화 2차 9번).
 * 7가지를 모두 만족해야 같은 묶음을 다시 돌리지 않는다(하나라도 어긋나면 종료 코드 1 + 위반 이름 — 채점자는 ci:local 을 직접 다시 돌린다):
 *   1. 파일이 있고 JSON 으로 읽힘                         missing_file · invalid_json
 *   2. summary.tool === 'ci:local'                       wrong_tool
 *   3. summary.commit === 채점할 HEAD(40자 전체)           commit_mismatch
 *   4. clean === true 이고 dirtyFiles 가 빈 목록           dirty_worktree
 *   5. ok === true 이고 모든 단계 status === 'pass'         not_ok
 *   6. only · simulateFail · simulateFlaky 가 모두 null    partial_run
 *   7. 모드: 화면 PR(--ui, 또는 기준 뒤 바뀐 파일에 .astro · .css · src/components/ · src/pages/)이면 with-e2e…,
 *      그 밖이면 default… 또는 with-e2e…('fast' · 'admin-e2e' 단독은 PR 최종 채점에 쓰지 않음)   mode_insufficient
 * 통과해도 채점자가 직접 하는 것(독립성): 바뀐 코드 정독 · 경계 시험, 화면 PR 의 캡처 확인, docs/18 판단 칸(J1~J10 · F1~F6).
 * flaky 가 비어 있지 않으면 채점표 머리에 그 단계 이름을 적는다(docs/quality/review-template.md).
 *
 *   node scripts/check/verify-summary.mjs [--summary <경로>] [--head <SHA>] [--repo <폴더>] [--ui | --no-ui] [--base origin/main] [--json]
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const USAGE = '사용법: node scripts/check/verify-summary.mjs [--summary <경로>] [--head <SHA>] [--repo <폴더>] [--ui | --no-ui] [--base origin/main] [--json]';

/** 화면 PR 로 보는 바뀐 파일 */
export const UI_FILE = /\.(astro|css)$|^src\/components\/|^src\/pages\//;

/** @typedef {{ code: string, message: string }} Violation */

/**
 * 요약 파일 읽기. 순수에 가까움(파일만 읽음).
 * @returns {{ summary: any, violations: Violation[] }}
 */
export function loadSummary(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return { summary: null, violations: [{ code: 'missing_file', message: `요약 파일이 없습니다: ${file} — 작성 작업공간의 reports/ci-local/summary.json 절대 경로를 받거나 ci:local 을 직접 돌리세요.` }] };
  }
  try {
    return { summary: JSON.parse(text), violations: [] };
  } catch (e) {
    return { summary: null, violations: [{ code: 'invalid_json', message: `요약 파일이 JSON 이 아닙니다(${String(e.message ?? e).slice(0, 80)}).` }] };
  }
}

/**
 * 7조건 검사(1번은 loadSummary). 순수 함수 — 자가 시험(scripts/check/verify-summary.test.mjs)이 부른다.
 * @param {any} s summary.json 내용
 * @param {{ head: string, ui: boolean }} opts
 * @returns {{ ok: boolean, violations: Violation[] }}
 */
export function verifySummary(s, { head, ui }) {
  /** @type {Violation[]} */
  const v = [];
  if (!s || typeof s !== 'object') return { ok: false, violations: [{ code: 'invalid_json', message: '요약이 객체가 아닙니다.' }] };
  if (s.tool !== 'ci:local') v.push({ code: 'wrong_tool', message: `tool 이 'ci:local' 이 아닙니다(${JSON.stringify(s.tool)}).` });
  if (typeof head !== 'string' || !/^[0-9a-f]{40}$/.test(head)) v.push({ code: 'commit_mismatch', message: `채점할 HEAD 가 40자 SHA 가 아닙니다(${JSON.stringify(head)}).` });
  else if (s.commit !== head) v.push({ code: 'commit_mismatch', message: `요약의 commit ${String(s.commit).slice(0, 12)} ≠ 채점할 HEAD ${head.slice(0, 12)} — 다른 커밋에서 돌린 결과입니다.` });
  if (s.clean !== true || !Array.isArray(s.dirtyFiles) || s.dirtyFiles.length !== 0) {
    v.push({ code: 'dirty_worktree', message: `작업 폴더가 깨끗하지 않을 때 돌린 결과입니다(clean=${JSON.stringify(s.clean)}, dirtyFiles ${Array.isArray(s.dirtyFiles) ? s.dirtyFiles.length : '없음'}개).` });
  }
  const steps = Array.isArray(s.steps) ? s.steps : [];
  const bad = steps.filter((st) => st?.status !== 'pass').map((st) => `${st?.name}:${st?.status}`);
  if (s.ok !== true || steps.length === 0 || bad.length) v.push({ code: 'not_ok', message: `전체 통과가 아닙니다(ok=${JSON.stringify(s.ok)}${steps.length ? '' : ', 단계 0개'}${bad.length ? `, ${bad.join(', ')}` : ''}).` });
  const partial = ['only', 'simulateFail', 'simulateFlaky'].filter((k) => s[k] !== null);
  if (partial.length) v.push({ code: 'partial_run', message: `일부만 · 일부러 실패시킨 실행입니다(${partial.map((k) => `${k}=${JSON.stringify(s[k])}`).join(', ')}).` });
  const mode = String(s.mode ?? '');
  const e2e = mode.startsWith('with-e2e');
  const enough = ui ? e2e : e2e || mode.startsWith('default');
  if (!enough) v.push({ code: 'mode_insufficient', message: `모드 ${JSON.stringify(s.mode)} 는 ${ui ? '화면 PR(with-e2e 필요)' : '비화면 PR(default 또는 with-e2e 필요)'} 채점에 모자랍니다.` });
  return { ok: v.length === 0, violations: v };
}

function git(repo, ...args) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: repo, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** 기준 뒤 바뀐 파일에 화면 파일이 있는가(기준을 못 찾으면 null) */
export function detectUi(repo, base) {
  const out = git(repo, 'diff', '--name-only', `${base}...HEAD`);
  if (out === null) return null;
  return out.split('\n').filter(Boolean).some((f) => UI_FILE.test(f));
}

function main() {
  const argv = process.argv.slice(2);
  const flags = new Set(['--ui', '--no-ui', '--json']);
  const valued = new Set(['--summary', '--head', '--repo', '--base']);
  /** @type {Record<string, string>} */
  const opt = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (flags.has(argv[i])) continue;
    if (valued.has(argv[i]) && argv[i + 1] && !argv[i + 1].startsWith('--')) {
      opt[argv[i]] = argv[i + 1];
      i += 1;
      continue;
    }
    console.error(`${argv[i]}: 알 수 없는 옵션이거나 값이 없습니다.\n${USAGE}`);
    process.exit(2);
  }
  if (argv.includes('--ui') && argv.includes('--no-ui')) {
    console.error(`--ui 와 --no-ui 는 함께 쓸 수 없습니다.\n${USAGE}`);
    process.exit(2);
  }
  const repo = path.resolve(opt['--repo'] ?? ROOT);
  const file = path.resolve(opt['--summary'] ?? path.join(repo, 'reports', 'ci-local', 'summary.json'));
  const head = opt['--head'] ?? git(repo, 'rev-parse', 'HEAD') ?? '';
  let ui = argv.includes('--ui') ? true : argv.includes('--no-ui') ? false : null;
  let uiNote = ui === null ? '' : ' (옵션으로 정함)';
  if (ui === null) {
    const base = opt['--base'] ?? 'origin/main';
    ui = detectUi(repo, base);
    uiNote = ui === null ? ` (${base} 를 찾지 못해 화면 PR 로 봄 — --no-ui 로 바꿀 수 있음)` : ` (${base} 뒤 바뀐 파일로 판단)`;
    ui ??= true; // 모르면 엄격하게
  }
  const loaded = loadSummary(file);
  const result = loaded.summary ? verifySummary(loaded.summary, { head, ui }) : { ok: false, violations: loaded.violations };
  const s = loaded.summary;
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ ok: result.ok, file, head, ui, violations: result.violations, flaky: s?.flaky ?? [], mode: s?.mode ?? null, seconds: s?.seconds ?? null }, null, 2));
  } else {
    console.log(`summary.json 검증 · ${path.relative(process.cwd(), file) || file} · HEAD ${head.slice(0, 12)} · ${ui ? '화면' : '비화면'} PR${uiNote}`);
    if (result.ok) {
      console.log(`✓ 7조건 통과 — 같은 묶음을 다시 돌리지 않아도 됩니다(commit=${s.commit.slice(0, 7)} · clean=true · mode=${s.mode} · ok=true · ${s.seconds}초).`);
      if (s.flaky?.length) console.log(`! flaky(다시 돌려 통과한 단계): ${s.flaky.join(', ')} — 채점표 머리에 적으세요.`);
      console.log('  직접 할 것: 바뀐 코드 정독 · 경계 시험, 화면 PR 캡처 확인, docs/18 판단 칸(J1~J10 · F1~F6).');
    } else {
      console.error(`✗ 재실행 생략 불가 ${result.violations.length}건 — ci:local 을 직접 다시 돌리세요.`);
      for (const x of result.violations) console.error(`  [${x.code}] ${x.message}`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
