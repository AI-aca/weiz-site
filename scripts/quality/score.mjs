/**
 * npm run score — 점수표 가(화면·기능 품질, docs/18 2절)로 verify/routes.json 의 모든 경로를 채점한다.
 *
 * 읽는 것(먼저 npm run score:collect 로 만든다):
 *   reports/verify/report.json              verify(6개 폭) — 휴대폰 사용성·접근성·기능(열림·콘솔)
 *   reports/quality/static.json             정적 점검 — 내부 링크·금지 문구·본사 실적·비밀 키·동의 제약
 *   reports/quality/design-probe.json       디자인 기계 점검(360·1440)
 *   reports/placeholders.json               자리표시
 *   reports/quality/runs/*.json             check 5종·흐름 시험 결과
 *   reports/quality/lighthouse/summary.json Lighthouse 모든 경로(없으면 reports/lighthouse/summary.json 의 3개 페이지)
 *   --review <파일>                         판단 항목 검수 결과(JSON, docs/18 6절 형식). 없으면 판단 항목은 '미채점'
 *   "build": "fake" 경로(가짜 글이 있어야 생기는 정적 설명회 안내 글 · 상세)는 가짜 글 빌드에서 잰 짝 파일을 합쳐 읽는다:
 *   reports/verify-fake/report.json · reports/quality/static-fake.json · design-probe-fake.json · reports/placeholders-fake.json
 *
 * 쓰는 것: reports/quality/score.md(사람용 표) · score.json(기계용). --record <경로 앞부분> 이면 거기에도 .md·.json 을 쓴다.
 *
 * 종료 코드
 *   0 모든 경로 합격
 *   1 합격하지 못한 경로가 있음(총점 미달·항목 70% 미달·즉시 불합격·미채점)
 *
 * 속도 항목 제외: config 의 SPEED_EXCLUDED_ROUTES(측정 도구가 구조적으로 잴 수 없는 경로, 지금은 not-found 404 하나)는
 * 속도를 빼고 남은 항목 만점에 대한 비율로 100점 환산해 같은 합격선으로 판정한다(docs/18 2-4·5절, 2026-12-06 원장님 결정).
 *   --ci : 기계로 찾은 즉시 불합격(F2 비밀 키·F4 동의 제약·F5 본사 실적·F6 360px 가로 스크롤/기능 막힘)이 있거나 시험 기록이 빠졌을 때(시험 0개 포함)만 1.
 *          판단 항목이 없는 CI 에서 미채점·속도로 실패하지 않게 한다(Lighthouse 는 러너마다 흔들려 실패 조건이 아니다).
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ITEM_MIN_RATIO, PASS_TOTAL, REQUIRED_WIDTHS, REVIEW_ITEMS, REVIEW_WIDTHS, RULES, SHEET_A, SPEED_EXCLUDED_ROUTES } from './config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const round1 = (n) => Math.round(n * 10) / 10;
const clamp01 = (n) => Math.max(0, Math.min(1, n));

/** 측정값 → 세부 점수 한 줄 */
const d = (id, label, points, max, note) => ({ id, label, points: points === null ? null : round1(points), max, note });
const unscored = (id, label, max, note) => d(id, label, null, max, `미채점: ${note}`);

/** 항목 = 세부 점수 합. 하나라도 미채점이면 항목도 미채점(빈 점수를 만점으로 치지 않는다). */
function item(key, details, scale = 1) {
  const max = SHEET_A[key].max;
  const missing = details.some((x) => x.points === null);
  const score = missing ? null : round1(Math.min(max, details.reduce((n, x) => n + x.points, 0) * scale));
  return { label: SHEET_A[key].label, score, max, details };
}

// ── 입력 읽기 ───────────────────────────────────────────────

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

/** 배포용 빌드 결과 + 가짜 글 빌드 결과("build": "fake" 경로) 합치기. 한쪽이 없으면 있는 쪽 그대로. */
export function mergeVerify(a, b) {
  if (!a || !b) return a ?? b;
  return { ...a, passed: a.passed && b.passed, routes: [...(a.routes ?? []), ...(b.routes ?? [])], widths: (a.widths ?? []).filter((w) => (b.widths ?? []).includes(w)), failures: [...(a.failures ?? []), ...(b.failures ?? [])] };
}
export function mergeRoutes(a, b) {
  if (!a || !b) return a ?? b;
  return { ...a, routes: { ...(a.routes ?? {}), ...(b.routes ?? {}) } };
}
export function mergePages(a, b) {
  if (!a || !b) return a ?? b;
  const seen = new Set(a.map((p) => p.path));
  return [...a, ...b.filter((p) => !seen.has(p.path))];
}

/** ci.yml 이 나눠 도는 시험과 조각 수. ci.yml 의 matrix 와 같은지는 scripts/check/ci-parity.test.mjs 가 본다. */
export const SHARD_TOTALS = { verify: 3, 'editor-e2e': 3, 'reserve-e2e': 2 };

/**
 * ci.yml 이 조각 없이 남기는 기록(record.mjs <이름>). 하나라도 없으면 그 시험을 돌렸는지 알 수 없다(PR 357 채점 감점 1).
 * ci.yml 과 같은지는 scripts/check/ci-parity.test.mjs 가 본다.
 */
export const SINGLE_RUNS = [
  'build', 'check-types', 'check-style', 'check-lint', 'check-rules', 'check-selftest', 'unit',
  'verify-selftest', 'check-tests', 'launch-build',
  'posts-e2e', 'modal-e2e', 'find-e2e', 'stall-selftest',
  'mask-e2e', 'mask-detect-e2e', 'make-from-e2e', 'ai-image-e2e', 'screen-trial-e2e',
  'admin-mock', 'admin-same', 'admin-badnet',
  'hub-e2e', 'from-center-e2e', 'center-fake', 'results-board', 'db-glyphs',
  'ui-same', 'ui-overlap', 'navy-contrast', 'ui-jump', 'ui-jump-roll', 'ui-narrow', 'ui-a11y', 'ui-webkit', 'forms-badnet', 'ui-speed',
  'forms-e2e', 'closed-build',
];
/** 시험이 아니어서(빌드 · 코드 검사 · 화면 검사) 시험 0개로 적히는 것이 정상인 기록. 그 밖의 기록이 0개면 시험이 돌지 않은 것으로 친다. 이름을 더하려면 ci-parity.test.mjs 의 목록도 고친다 */
export const UNCOUNTED_RUNS = new Set(['build', 'check-types', 'check-style', 'check-lint', 'check-rules', 'check-tests', 'launch-build', 'verify']);
/** 시험별 ✔ 줄 대신 끝에 센 수를 적는 화면 시험: 그 수(첫 묶음)가 없거나 0 이면 시험 0개로 친다(PR 363 채점 감점 1) */
export const PRINTED_COUNTS = {
  'admin-same': /^admin-same: (\d+)\/\d+ 통과/m,
  'ui-same': /^ui-same: (\d+)\/\d+ 통과/m,
  'ui-overlap': /^ui-overlap: (\d+)\/\d+ 통과/m,
  'ui-jump': /^ui-jump: (\d+)\/\d+ 통과/m,
  'navy-contrast': /통과: 글자 칸 (\d+)개/,
};

/** 기록에 적힌 시험 수. 떨어진 화면 시험은 "통과" 줄이 없으므로 세지 않는다(실패는 그 갈래가 이미 알린다) */
function testCount(rec, name) {
  const printed = PRINTED_COUNTS[name];
  if (!printed) return rec.tests?.length ?? 0;
  return rec.ok === false ? 1 : Number(printed.exec((rec.tail ?? []).join('\n'))?.[1] ?? 0);
}

/** 기록 하나의 흠: 없음(깨진 파일 포함) · 시험 0개. 멀쩡하면 '' */
const runFault = (rec, name) => (!rec ? '기록 없음' : !UNCOUNTED_RUNS.has(name) && !testCount(rec, name) ? '시험 0개' : '');

/** 조각 없이 도는 기록 가운데 없거나 시험이 0개인 것을 한 줄씩(--ci 에서만 본다 — PC 는 일부만 돌리기도 한다) */
export function missingSingles(runs, names = SINGLE_RUNS) {
  return names.map((base) => ({ base, fault: runFault(runs[base], base) })).filter((x) => x.fault).map(({ base, fault }) => ({ base, note: `${base}: ${fault}` }));
}

/**
 * 받지 못했거나 시험이 0개인 조각을 이름마다 한 줄로. 전체로 돈 기록(<이름>)이 있으면 조각이 없어도 된다(PC 의 ci:local).
 * @param {Record<string, unknown>} runs 합치기 전 기록
 * @returns {{ base: string, note: string }[]}
 */
export function missingShards(runs, totals = SHARD_TOTALS) {
  const out = [];
  for (const [base, total] of Object.entries(totals)) {
    if (runs[base]) continue;
    const bad = Array.from({ length: total }, (_, i) => ({ i: i + 1, fault: runFault(runs[`${base}-shard-${i + 1}`], base) })).filter((x) => x.fault);
    const why = ['기록 없음', '시험 0개'].map((f) => [f, bad.filter((x) => x.fault === f).map((x) => x.i)]).filter(([, n]) => n.length).map(([f, n]) => `${n.join(' · ')}번 ${f}`);
    if (bad.length) out.push({ base, note: `${base}: 조각 ${total}개 중 ${total - bad.length}개만 받음(${why.join(', ')})` });
  }
  return out;
}

/**
 * 조각으로 나눠 돈 시험 기록(<이름>-shard-<i>, 예: CI 글쓰기 시험 editor-e2e-shard-1 · -2)을 <이름> 하나로 합친다.
 * 시험 목록은 이어 붙이고, 조각 하나라도 실패면 실패. <이름> 기록이 이미 있으면(PC 에서 전체로 돈 기록) 그대로 둔다.
 * 있어야 할 조각(SHARD_TOTALS)이 빠졌거나 시험이 0개면 남은 조각이 다 통과했어도 실패로 치고 몇 개를 받았는지 적는다.
 */
export function mergeShardRuns(runs, totals = SHARD_TOTALS) {
  const out = { ...runs };
  const missing = new Map(missingShards(runs, totals).map((m) => [m.base, m.note]));
  const parts = new Map();
  for (const [id, rec] of Object.entries(runs)) {
    const m = /^(.+)-shard-(\d+)$/.exec(id);
    if (!m || !rec) continue;
    if (!parts.has(m[1])) parts.set(m[1], []);
    parts.get(m[1]).push([Number(m[2]), id, rec]);
  }
  for (const [base, list] of parts) {
    if (out[base]) continue;
    list.sort((a, b) => a[0] - b[0]);
    const recs = list.map(([, , r]) => r);
    out[base] = {
      id: base,
      shards: list.map(([, id]) => id),
      command: recs.map((r) => r.command).join(' ; '),
      exitCode: recs.find((r) => r.exitCode !== 0)?.exitCode ?? (missing.has(base) ? 1 : 0),
      ok: recs.every((r) => r.ok) && !missing.has(base),
      durationMs: Math.max(...recs.map((r) => r.durationMs ?? 0)),
      tests: recs.flatMap((r) => r.tests ?? []),
      tail: [...recs.flatMap((r) => r.tail ?? []), ...(missing.has(base) ? [missing.get(base)] : [])],
    };
  }
  return out;
}

export async function loadInputs({ root = ROOT, reviewFile = null, lighthouseFile = null } = {}) {
  const runsDir = path.join(root, 'reports', 'quality', 'runs');
  let runs = {};
  if (existsSync(runsDir)) {
    for (const f of await readdir(runsDir)) if (f.endsWith('.json')) runs[f.slice(0, -5)] = await readJson(path.join(runsDir, f));
  }
  const missing = [...missingShards(runs), ...missingSingles(runs)];
  runs = mergeShardRuns(runs);
  const lhQuality = path.join(root, 'reports', 'quality', 'lighthouse', 'summary.json');
  const lhBasic = path.join(root, 'reports', 'lighthouse', 'summary.json');
  const lhFile = lighthouseFile ?? (existsSync(lhQuality) ? lhQuality : lhBasic);
  return {
    routes: (await readJson(path.join(root, 'verify', 'routes.json'))).routes,
    map: await readJson(path.join(root, 'scripts', 'quality', 'route-map.json')),
    verify: mergeVerify(await readJson(path.join(root, 'reports', 'verify', 'report.json')), await readJson(path.join(root, 'reports', 'verify-fake', 'report.json'))),
    static: mergeRoutes(await readJson(path.join(root, 'reports', 'quality', 'static.json')), await readJson(path.join(root, 'reports', 'quality', 'static-fake.json'))),
    design: mergeRoutes(await readJson(path.join(root, 'reports', 'quality', 'design-probe.json')), await readJson(path.join(root, 'reports', 'quality', 'design-probe-fake.json'))),
    placeholders: mergePages(await readJson(path.join(root, 'reports', 'placeholders.json')), await readJson(path.join(root, 'reports', 'placeholders-fake.json'))),
    lighthouse: await readJson(lhFile),
    lighthouseFile: path.relative(root, lhFile).split(path.sep).join('/'),
    review: reviewFile ? await readJson(path.resolve(reviewFile)) : null,
    reviewFile,
    runs,
    missingRuns: missing,
  };
}

// ── 공통 도구 ───────────────────────────────────────────────

/** verify 가 이 경로를 6개 폭 모두 쟀는가 */
function verifyCovers(verify, route) {
  if (!verify) return '검사 결과 reports/verify/report.json 없음(npm run verify)';
  if (!verify.routes?.includes(route.path)) return `verify 가 ${route.path} 를 재지 않음`;
  const missing = REQUIRED_WIDTHS.filter((w) => !verify.widths?.includes(w));
  if (missing.length) return `verify 가 폭 ${missing.join('·')} 를 재지 않음`;
  return null;
}

const failuresOf = (verify, route, kind) => (verify?.failures ?? []).filter((f) => f.route === route.name && f.kind === kind);
const stripSize = (s) => s.replace(/\s*\(\d+×\d+\)$|\s*\([\d.]+px\)$/, '');

function findTests(runs, flow) {
  const rec = runs[flow.run];
  if (!rec) return { missing: true, note: `시험 기록 ${flow.run} 없음` };
  const tests = rec.tests.filter((t) => t.name.startsWith(flow.test));
  if (tests.length === 0) return { tests: [{ name: flow.test, ok: false }], note: `${flow.run} 에서 "${flow.test}" 시험을 찾지 못함(종료 코드 ${rec.exitCode})` };
  return { tests };
}

/** 검수 결과 파일의 판단 칸 */
function reviewed(review, routeName, group, id) {
  const def = REVIEW_ITEMS[group][id];
  const entry = review?.routes?.[routeName]?.[group]?.[id];
  if (!review) return unscored(id, def.label, def.points, '검수 결과 파일 없음(--review)');
  if (!entry || typeof entry.ok !== 'boolean') return unscored(id, def.label, def.points, '검수 결과에 이 칸이 없음');
  if (!String(entry.evidence ?? '').trim()) return unscored(id, def.label, def.points, '증거 없음(화면 캡처 또는 파일:줄)');
  return d(id, def.label, entry.ok ? def.points : 0, def.points, `${entry.ok ? '예' : '아니오'} — ${entry.evidence}`);
}

// ── 항목별 계산(docs/18 2절과 같은 식) ─────────────────────

export function scoreMobile(inp, route) {
  const R = RULES.mobile;
  const why = verifyCovers(inp.verify, route);
  if (why) return item('mobile', [unscored('overflow', '가로 스크롤', R.overflowMax, why), unscored('tap', '터치 44px', R.tapMax, why), unscored('input', '입력 16px', R.inputMax, why)]);
  const of = failuresOf(inp.verify, route, 'overflow');
  const ofW = [...new Set(of.map((f) => f.width))];
  const tap = [...new Set(failuresOf(inp.verify, route, 'tap').flatMap((f) => f.items.map(stripSize)))];
  const input = [...new Set(failuresOf(inp.verify, route, 'input').flatMap((f) => f.items.map(stripSize)))];
  return item('mobile', [
    d('overflow', '가로 스크롤(폭 하나당 -4)', R.overflowMax - Math.min(R.overflowMax, R.overflowPerWidth * ofW.length), R.overflowMax, ofW.length ? `폭 ${ofW.join('·')}: ${of[0].items[0]}` : '6개 폭 0건'),
    d('tap', '터치 44px 미달(요소 하나당 -1)', R.tapMax - Math.min(R.tapMax, R.tapPerElement * tap.length), R.tapMax, tap.length ? `${tap.length}개: ${tap.slice(0, 3).join(', ')}` : '0개'),
    d('input', '입력 글자 16px 미달(요소 하나당 -2)', R.inputMax - Math.min(R.inputMax, R.inputPerElement * input.length), R.inputMax, input.length ? `${input.length}개: ${input.slice(0, 3).join(', ')}` : '0개'),
  ]);
}

export function scoreFunction(inp, route) {
  const R = RULES.function;
  const why = verifyCovers(inp.verify, route);
  const details = [];
  if (why) {
    details.push(unscored('open', '열림(응답 코드·섹션 id)', R.open, why), unscored('console', '콘솔 오류', R.console, why));
  } else {
    const open = [...failuresOf(inp.verify, route, 'status'), ...failuresOf(inp.verify, route, 'section')];
    details.push(d('open', '열림(응답 코드·섹션 id, 하나라도 실패면 0)', open.length ? 0 : R.open, R.open, open.length ? `폭 ${open[0].width}: ${open[0].items.join(', ')}` : '6개 폭 통과'));
    const con = failuresOf(inp.verify, route, 'console');
    details.push(d('console', '콘솔 오류((폭·모드) 한 칸당 -1)', Math.max(0, R.console - con.length), R.console, con.length ? `${con.length}칸: ${con[0].items[0].slice(0, 80)}` : '0건'));
  }
  const st = inp.static?.routes?.[route.name];
  if (!st) details.push(unscored('links', '내부 링크', R.links, '정적 점검 reports/quality/static.json 없음'));
  else if (st.missing) details.push(d('links', '내부 링크', 0, R.links, `빌드 결과에 페이지 파일 없음(${route.path})`));
  else details.push(d('links', '내부 링크 깨짐(하나당 -1)', Math.max(0, R.links - st.brokenLinks.length), R.links, st.brokenLinks.length ? `${st.brokenLinks.join(', ')}` : `링크 ${st.links}개 모두 이어짐`));

  const m = inp.map?.routes?.[route.name];
  if (m?.interactive === false) {
    // 사용자 흐름이 없는 읽기 전용 페이지: 흐름 시험 배점을 열림·콘솔·링크에 비례해 나눈다(20/12배)
    return item('function', details, SHEET_A.function.max / (R.open + R.console + R.links));
  }
  const flows = m?.flows ?? [];
  if (flows.length === 0) {
    details.push(unscored('flows', '흐름 시험', R.flows, '이 경로를 여는 자동 시험 없음(scripts/quality/route-map.json) — 시험 추가 필요'));
  } else {
    const found = flows.map((f) => findTests(inp.runs, f));
    const miss = found.find((x) => x.missing);
    if (miss) details.push(unscored('flows', '흐름 시험', R.flows, miss.note));
    else {
      const tests = found.flatMap((x) => x.tests);
      const ok = tests.filter((t) => t.ok).length;
      const failed = tests.filter((t) => !t.ok).map((t) => t.name);
      details.push(d('flows', '흐름 시험(8 × 통과/전체)', (R.flows * ok) / tests.length, R.flows, `${ok}/${tests.length} 통과${failed.length ? ` — 실패: ${failed.join(' / ')}` : ''}`));
    }
  }
  return item('function', details);
}

/** 제목 WEIZ Display(Pretendard Bold)·본문 Pretendard. 글 페이지의 'WEIZ Post Title·Text' 는 같은 Pretendard 원본에서 그 글의 글자만 뽑은 조각(src/lib/post-fonts.ts)이라 같은 글꼴로 본다. */
const ALLOWED_FONTS = new Set(['WEIZ Display', 'Pretendard', 'WEIZ Post Title', 'WEIZ Post Text']);

export function scoreDesign(inp, route, review) {
  const probe = inp.design?.routes?.[route.name];
  const details = [];
  const widths = REVIEW_WIDTHS.map((w) => probe?.widths?.[w]);
  if (!probe || widths.some((x) => !x)) {
    const why = !inp.design ? '디자인 점검 reports/quality/design-probe.json 없음' : `폭 ${REVIEW_WIDTHS.join('·')} 결과 없음`;
    for (const [id, label] of [['D1', '토큰 밖 색'], ['D2', '글꼴'], ['D3', '제목 위계'], ['D4', '모서리'], ['D5', '장식']]) details.push(unscored(id, label, 2, why));
  } else {
    const per = (fn) => REVIEW_WIDTHS.map((w, i) => fn(widths[i], w)).filter(Boolean);
    const colors = per((x, w) => (x.colors.length ? `${w}px ${x.colors.map((c) => `${c.color}×${c.count}(${c.examples[0]})`).join(', ')}` : null));
    details.push(d('D1', '토큰(--c-*) 밖 색 0건', colors.length ? 0 : 2, 2, colors.join(' / ') || '0건'));
    const fonts = per((x, w) => {
      const bad = x.fonts.filter((f) => !ALLOWED_FONTS.has(f.family));
      return bad.length ? `${w}px ${bad.map((f) => `${f.family}(${f.examples[0]})`).join(', ')}` : null;
    });
    details.push(d('D2', '글꼴은 제목 WEIZ Display·본문 Pretendard 두 가지만', fonts.length ? 0 : 2, 2, fonts.join(' / ') || '두 가지만'));
    const heads = per((x, w) => (x.headings.h1 !== 1 || x.headings.skips.length ? `${w}px h1 ${x.headings.h1}개${x.headings.skips.length ? `, 건너뜀 ${x.headings.skips.join('; ')}` : ''}` : null));
    details.push(d('D3', '제목 위계(h1 1개, 단계 건너뜀 0)', heads.length ? 0 : 2, 2, heads.join(' / ') || 'h1 1개, 건너뜀 없음'));
    const radius = per((x, w) => (x.radius.length ? `${w}px ${x.radius.slice(0, 3).join(', ')}` : null));
    details.push(d('D4', '둥글기는 확정 값만(칸 18·사진 20·작은 상자 12px·알약, 관리자는 14·10px)', radius.length ? 0 : 2, 2, radius.join(' / ') || '0건'));
    const decor = per((x, w) => {
      const bad = x.decor.filter((s) => !s.startsWith('무늬(선)'));
      return bad.length ? `${w}px ${bad.slice(0, 3).join(', ')}` : null;
    });
    const pattern = per((x) => x.decor.find((s) => s.startsWith('무늬(선)')) ?? null);
    details.push(d('D5', '장식 금지(그림자·확정 밖 그라데이션·이모지 0)', decor.length ? 0 : 2, 2, (decor.join(' / ') || '0건') + (pattern.length ? ` (참고: ${pattern[0]})` : '')));
  }
  for (const id of Object.keys(REVIEW_ITEMS.design)) details.push(reviewed(review, route.name, 'design', id));
  return item('design', details);
}

export function scoreSpeed(inp, route) {
  const R = RULES.speed;
  const pages = inp.lighthouse?.pages ?? [];
  const p = pages.find((x) => x.key === route.name) ?? pages.find((x) => x.path === route.path);
  if (!p) {
    const why = inp.lighthouse ? `Lighthouse 결과(${inp.lighthouseFile})에 이 경로 없음 — npm run lighthouse -- --pages routes --out reports/quality/lighthouse` : 'Lighthouse 결과 없음';
    return item('speed', [unscored('perf', '성능 점수', R.perf.max, why), unscored('lcp', 'LCP', R.lcp.max, why)]);
  }
  const runs = p.scores?.length ?? 0;
  const perf = R.perf.max * clamp01((p.medianScore - R.perf.zeroAt) / (R.perf.fullAt - R.perf.zeroAt));
  const lcp = p.median.lcp;
  const lcpPts = R.lcp.max * clamp01((R.lcp.zeroAtMs - lcp) / (R.lcp.zeroAtMs - R.lcp.fullAtMs));
  const note = `${runs}회 가운데, 흔들림 ${p.min}~${p.max}`;
  if (runs < 5) {
    return item('speed', [unscored('perf', '성능 점수', R.perf.max, `${runs}회만 잼(5회 가운데 값 필요)`), unscored('lcp', 'LCP', R.lcp.max, `${runs}회만 잼`)]);
  }
  if (lcp == null || !Number.isFinite(lcp)) {
    // Lighthouse 가 측정하지 못한 경로(성능 0·LCP 없음)는 0점이 아니라 미채점이다.
    // 구조적으로 잴 수 없는 경로(SPEED_EXCLUDED_ROUTES, 예: not-found 404)는 scoreRoute 에서 속도 항목을 빼므로 여기 오지 않는다.
    const why = `Lighthouse 가 측정하지 못함(LCP 없음, 성능 ${p.medianScore}${route.status && route.status !== 200 ? ` · 응답 ${route.status}` : ''})`;
    return item('speed', [unscored('perf', '성능 점수', R.perf.max, why), unscored('lcp', 'LCP', R.lcp.max, why)]);
  }
  if (p.max - p.min > R.maxSpread) {
    const why = `흔들림 ${p.min}~${p.max}(${R.maxSpread}점 초과) — 다시 잴 것`;
    return item('speed', [unscored('perf', '성능 점수', R.perf.max, why), unscored('lcp', 'LCP', R.lcp.max, why)]);
  }
  return item('speed', [
    d('perf', '모바일 성능 점수(50→0점, 90 이상→10점, 선형)', perf, R.perf.max, `${p.medianScore}점(${note})`),
    d('lcp', '첫 화면 표시 LCP(4.0초→0점, 2.5초 이하→5점, 선형)', lcpPts, R.lcp.max, `${(lcp / 1000).toFixed(2)}s`),
  ]);
}

/**
 * 속도 항목을 빼는 경로인가(docs/18 2-4, 2026-12-06 원장님 결정). 측정 도구가 구조적으로 잴 수 없는 경로만:
 * config 의 SPEED_EXCLUDED_ROUTES 에 이름이 있고 응답 코드까지 같아야 한다. 일시적 측정 실패는 해당하지 않는다(미채점 그대로).
 */
export function speedExclusion(route) {
  const ex = SPEED_EXCLUDED_ROUTES[route.name];
  if (!ex || route.status !== ex.status) return null;
  return ex;
}

/** 뺀 항목: 점수도 미채점도 아니다. 총점 계산·70% 판정에서 빠진다. */
function excludedItem(key, ex) {
  const max = SHEET_A[key].max;
  const note = `제외: ${ex.reason} — 속도 항목을 빼고 남은 항목으로 판정(${ex.decided} 결정, docs/18 2-4)`;
  return { label: SHEET_A[key].label, score: null, max, excluded: true, details: [{ id: 'excluded', label: '속도 항목 제외', points: null, max, excluded: true, note }] };
}

export function scoreA11y(inp, route) {
  const R = RULES.a11y;
  const why = verifyCovers(inp.verify, route);
  if (why) return item('a11y', [unscored('axe', 'axe', 10, why)]);
  const axe = failuresOf(inp.verify, route, 'axe');
  const ids = [...new Set(axe.flatMap((f) => f.items.map((s) => s.split(':')[0])))];
  const reducedW = [...new Set(failuresOf(inp.verify, route, 'reduced').map((f) => f.width))];
  const animW = [...new Set(failuresOf(inp.verify, route, 'animation').map((f) => f.width))];
  const axePen = R.axePerRule * ids.length;
  const redPen = Math.min(R.reducedMax, R.reducedPerWidth * reducedW.length);
  const aniPen = Math.min(R.animationMax, R.animationPerWidth * animW.length);
  return item('a11y', [
    d('axe', '자동 접근성 검사 axe(대비·그림 설명·화면 읽기) — 위반 규칙 하나당 -3', Math.max(0, 10 - axePen), 10, ids.length ? `${ids.join(', ')} (폭 ${[...new Set(axe.map((f) => f.width))].join('·')})` : '6개 폭 위반 0'),
    d('reduced', '동작 줄이기에서 숨은 채 남는 요소(폭 하나당 -2, 최대 -4)', -redPen, 0, reducedW.length ? `폭 ${reducedW.join('·')}` : '0건'),
    d('animation', '3초 넘게 끝나지 않는 애니메이션(폭 하나당 -1, 최대 -2)', -aniPen, 0, animW.length ? `폭 ${animW.join('·')}` : '0건'),
  ]);
}

function placeholderPath(route) {
  if (route.status === 404) return '/404.html';
  return new URL(route.path, 'http://x').pathname;
}

export function scoreContent(inp, route, review) {
  const details = [];
  const st = inp.static?.routes?.[route.name];
  if (!st || st.missing) details.push(unscored('M1', '금지 문구', RULES.content.banned, '정적 점검 없음'));
  else details.push(d('M1', '금지 문구(docs/11 6절) 0건이면 2', st.banned.length ? 0 : RULES.content.banned, RULES.content.banned, st.banned.join(', ') || '0건'));
  if (!inp.placeholders) details.push(unscored('M2', '자리표시', 2, 'reports/placeholders.json 없음(npm run placeholders)'));
  else {
    const page = inp.placeholders.find((p) => p.path === placeholderPath(route));
    const n = page ? page.items.length : 0;
    const pts = RULES.content.placeholders.find((r) => n <= r.upTo).points;
    details.push(d('M2', '자리표시(0개 2점, 1~5개 1점, 6개 이상 0점)', pts, 2, n ? `${n}개: ${page.items.slice(0, 3).map((i) => i.text).join(', ')}${n > 3 ? ' …' : ''}` : '0개'));
  }
  for (const id of Object.keys(REVIEW_ITEMS.content)) details.push(reviewed(review, route.name, 'content', id));
  return item('content', details);
}

export function scoreCode(inp, route, review) {
  const R = RULES.code;
  const details = R.checks.map((id) => {
    const rec = inp.runs[id];
    if (!rec) return unscored(id, `${id} 통과`, R.perCheck, `기록 없음(npm run score:collect)`);
    return d(id, `${id} 통과`, rec.ok ? R.perCheck : 0, R.perCheck, rec.ok ? '통과' : `실패(종료 코드 ${rec.exitCode}) ${rec.tail.filter(Boolean).slice(-2).join(' ').slice(0, 120)}`);
  });
  for (const id of Object.keys(REVIEW_ITEMS.code)) details.push(reviewed(review, route.name, 'code', id));
  return item('code', details);
}

// ── 즉시 불합격 ─────────────────────────────────────────────

/** 경로별 기계 점검: F5 본사 실적 · F6 360px 가로 스크롤·기능 막힘. 검수 결과의 F1(지어낸 사실)도 여기서 본다. */
export function routeInstant(inp, route, review) {
  const out = [];
  const at360 = (kind) => failuresOf(inp.verify, route, kind).filter((f) => f.width === 360);
  const of = at360('overflow');
  if (of.length) out.push({ id: 'F6', machine: true, reason: `360px 가로 스크롤: ${of[0].items[0]}` });
  const blocked = [...at360('status'), ...at360('section')];
  if (blocked.length) out.push({ id: 'F6', machine: true, reason: `360px 기능 막힘: ${blocked[0].items.join(', ')}` });
  const ex = at360('console').flatMap((f) => f.items).filter((s) => s.startsWith('스크립트 예외'));
  if (ex.length) out.push({ id: 'F6', machine: true, reason: `360px 스크립트 예외: ${ex[0].slice(0, 100)}` });
  const hq = inp.static?.routes?.[route.name]?.hqClaims ?? [];
  if (hq.length) out.push({ id: 'F5', machine: true, reason: `본사 실적 수치 의심: ${hq.join(' / ')}` });
  const f1 = review?.routes?.[route.name]?.instant?.F1;
  if (f1?.violation === true) out.push({ id: 'F1', machine: false, reason: `지어낸 사실: ${f1.evidence}` });
  return out;
}

/** 사이트 전체: F2 비밀 키 · F3 권한 · F4 동의. 반환: { fails, unchecked } */
export function siteInstant(inp, review) {
  const fails = [];
  const unchecked = [];
  if (!inp.static) unchecked.push('F2 비밀 키(정적 점검 없음)', 'F4 동의(정적 점검 없음)');
  else {
    for (const s of inp.static.site.secrets) fails.push({ id: 'F2', machine: true, reason: `비밀 키 노출 의심 ${s.kind}: ${s.file}:${s.line}` });
    if (!inp.static.site.consentConstraint) fails.push({ id: 'F4', machine: true, reason: 'supabase/posts.sql 에 posts_consent_check(동의 확인 없이 내신 우수자 발행 금지) 제약 없음' });
  }
  const testGroup = (list, id, label) => {
    for (const flow of list ?? []) {
      const r = findTests(inp.runs, flow);
      if (r.missing) {
        unchecked.push(`${id} ${label}(${r.note})`);
        return;
      }
      const bad = r.tests.filter((t) => !t.ok);
      if (bad.length) fails.push({ id, machine: false, reason: `${label} 시험 실패(위반 의심): ${bad.map((t) => t.name).join(' / ')}` });
    }
  };
  testGroup(inp.map?.site?.permissionTests, 'F3', '권한');
  testGroup(inp.map?.site?.consentTests, 'F4', '동의 확인');
  const f3 = review?.site?.F3;
  if (!f3 || typeof f3.violation !== 'boolean' || !String(f3.evidence ?? '').trim()) unchecked.push('F3 권한(검수 결과 site.F3 — DB 권한 규칙 검토 증거 필요)');
  else if (f3.violation) fails.push({ id: 'F3', machine: false, reason: `권한: ${f3.evidence}` });
  return { fails, unchecked };
}

// ── 경로 채점 ───────────────────────────────────────────────

export function scoreRoute(inp, route, site) {
  const review = inp.review;
  const speedEx = speedExclusion(route);
  const items = {
    mobile: scoreMobile(inp, route),
    function: scoreFunction(inp, route),
    design: scoreDesign(inp, route, review),
    speed: speedEx ? excludedItem('speed', speedEx) : scoreSpeed(inp, route),
    a11y: scoreA11y(inp, route),
    content: scoreContent(inp, route, review),
    code: scoreCode(inp, route, review),
  };
  const instant = [...routeInstant(inp, route, review), ...site.fails];
  const counted = Object.entries(items).filter(([, v]) => !v.excluded);
  const excluded = Object.entries(items).filter(([, v]) => v.excluded).map(([k]) => k);
  const unscoredItems = counted.filter(([, v]) => v.score === null).map(([k]) => k);
  const known = counted.map(([, v]) => v).filter((v) => v.score !== null);
  const knownSum = round1(known.reduce((n, v) => n + v.score, 0));
  // 뺀 항목이 있으면 남은 항목 배점 합에 대한 비율로 100점 환산한다(docs/18 5절).
  const countedMax = counted.reduce((n, [, v]) => n + v.max, 0);
  const total = unscoredItems.length ? null : excluded.length ? round1((knownSum / countedMax) * 100) : knownSum;
  const low = counted.filter(([, v]) => v.score !== null && v.score < v.max * ITEM_MIN_RATIO).map(([k]) => k);
  const reasons = [];
  for (const k of excluded) reasons.push(`${items[k].label} 항목 제외${total !== null ? `: 남은 ${countedMax}점 만점 ${knownSum}점 → 100점 환산 ${total}` : ''}`);
  for (const f of instant) reasons.push(`즉시 불합격 ${f.id}: ${f.reason}`);
  for (const u of site.unchecked) reasons.push(`미확인 ${u}`);
  for (const k of low) reasons.push(`${items[k].label} ${items[k].score}/${items[k].max} (배점 70% 미달)`);
  for (const k of unscoredItems) reasons.push(`${items[k].label} 미채점`);
  if (total !== null && total < PASS_TOTAL) reasons.push(`총점 ${total} < ${PASS_TOTAL}`);
  const pass = instant.length === 0 && site.unchecked.length === 0 && unscoredItems.length === 0 && low.length === 0 && total >= PASS_TOTAL;
  const verdict = instant.length ? '불합격(즉시)' : pass ? '합격' : unscoredItems.length || site.unchecked.length ? '판정 보류(미채점)' : '불합격';
  return { name: route.name, path: route.path, items, total, knownSum, countedMax, excluded, unscored: unscoredItems, lowItems: low, instant, pass, verdict, reasons };
}

export function scoreAll(inp) {
  const site = siteInstant(inp, inp.review);
  const results = inp.routes.map((r) => scoreRoute(inp, r, site));
  return { site, results };
}

// ── 출력 ───────────────────────────────────────────────────

const fmt = (it) => (it.excluded ? '제외' : it.score === null ? '미채점' : `${it.score}`);

/** 총점 칸: 뺀 항목이 있으면 환산 근거를 함께 적는다. */
function totalCell(r) {
  const ex = r.excluded.map((k) => r.items[k].label).join('·');
  if (r.total === null) return `미채점(채점된 항목 합 ${r.knownSum}${ex ? `, ${ex} 항목 제외` : ''})`;
  return ex ? `${r.total}(${ex} 항목 제외: ${r.knownSum}/${r.countedMax} 환산)` : `${r.total}`;
}

export function toMarkdown(out, meta) {
  const L = [];
  L.push(`# 품질 채점 결과 — 점수표 가(화면·기능)`);
  L.push('');
  L.push(`- 일시: ${meta.date} · 커밋: ${meta.commit ?? '미확인'} · 기준: docs/18-quality-rubric.md · 합격선: 총점 ${PASS_TOTAL} 이상 + 모든 항목 배점 ${ITEM_MIN_RATIO * 100}% 이상 + 즉시 불합격 0건`);
  L.push(`- 검수 결과 파일: ${meta.reviewFile ?? '없음(판단 항목 미채점)'} · Lighthouse: ${meta.lighthouseFile}`);
  for (const m of meta.missingRuns ?? []) L.push(`- **시험 기록 빠짐** ${m.note}`);
  const pass = out.results.filter((r) => r.pass).length;
  L.push(`- 결과: 경로 ${out.results.length}개 중 합격 ${pass}, 불합격 ${out.results.filter((r) => r.verdict.startsWith('불합격')).length}, 판정 보류 ${out.results.filter((r) => r.verdict.startsWith('판정 보류')).length}`);
  const exRoutes = out.results.filter((r) => r.excluded.length);
  if (exRoutes.length) L.push(`- 항목 제외 경로(docs/18 2-4·5절): ${exRoutes.map((r) => `${r.name}(${r.excluded.map((k) => r.items[k].label).join('·')} 항목 제외)`).join(', ')}`);
  if (out.site.fails.length || out.site.unchecked.length) {
    L.push('');
    L.push('## 사이트 전체 즉시 불합격 점검');
    L.push('');
    for (const f of out.site.fails) L.push(`- **위반 ${f.id}**: ${f.reason}`);
    for (const u of out.site.unchecked) L.push(`- 미확인 ${u}`);
  }
  L.push('');
  L.push('## 경로별 점수');
  L.push('');
  const keys = Object.keys(SHEET_A);
  L.push(`| 경로 | ${keys.map((k) => `${SHEET_A[k].label}(${SHEET_A[k].max})`).join(' | ')} | 총점 | 판정 |`);
  L.push(`|---|${keys.map(() => '---').join('|')}|---|---|`);
  for (const r of out.results) {
    const cells = keys.map((k) => {
      const it = r.items[k];
      const low = it.score !== null && it.score < it.max * ITEM_MIN_RATIO;
      return low ? `**${fmt(it)}**` : fmt(it);
    });
    L.push(`| ${r.name} \`${r.path}\` | ${cells.join(' | ')} | ${totalCell(r)} | ${r.verdict} |`);
  }
  L.push('');
  L.push('굵은 점수 = 배점 70% 미달. 제외 = 측정 도구가 구조적으로 잴 수 없어 그 항목을 빼고 남은 항목 만점에 대한 비율로 100점 환산(docs/18 2-4·5절).');
  L.push('');
  L.push('## 경로별 감점 사유');
  for (const r of out.results) {
    L.push('');
    L.push(`### ${r.name} \`${r.path}\` — ${r.verdict}`);
    L.push('');
    for (const reason of r.reasons) L.push(`- ${reason}`);
    for (const k of keys) {
      for (const x of r.items[k].details) {
        if (x.excluded) L.push(`  - ${x.label}(배점 ${x.max}) — ${x.note}`);
        else if (x.points === null || x.points < x.max) L.push(`  - ${r.items[k].label} ${x.id} ${x.label}: ${x.points ?? '미채점'}/${x.max} — ${x.note}`);
      }
    }
  }
  L.push('');
  return L.join('\n');
}

async function gitCommit() {
  try {
    const { execFileSync } = await import('node:child_process');
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

function arg(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : null;
}

async function main() {
  const ci = process.argv.includes('--ci');
  // --root: 다른 폴더의 기록으로 채점한다(자가 시험이 실제 명령의 종료 코드를 본다)
  const root = path.resolve(arg('--root') ?? ROOT);
  const inp = await loadInputs({ root, reviewFile: arg('--review'), lighthouseFile: arg('--lighthouse') });
  const out = scoreAll(inp);
  const meta = { date: new Date().toISOString(), commit: await gitCommit(), reviewFile: inp.reviewFile, lighthouseFile: inp.lighthouseFile, ci, missingRuns: ci ? inp.missingRuns : [] };
  const md = toMarkdown(out, meta);
  const json = JSON.stringify({ meta, passTotal: PASS_TOTAL, itemMinRatio: ITEM_MIN_RATIO, ...out }, null, 2);
  const dir = path.join(root, 'reports', 'quality');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'score.md'), md);
  await writeFile(path.join(dir, 'score.json'), json);
  const record = arg('--record');
  if (record) {
    await mkdir(path.dirname(path.resolve(record)), { recursive: true });
    await writeFile(`${path.resolve(record)}.md`, md);
    await writeFile(`${path.resolve(record)}.json`, json);
  }
  // 화면에는 표만
  console.log(md.split('\n## 경로별 감점 사유')[0]);
  console.log(`자세한 감점 사유: reports/quality/score.md${record ? `, ${record}.md` : ''}`);

  const machineInstant = [...out.site.fails, ...out.results.flatMap((r) => r.instant)].filter((f) => f.machine);
  if (ci) {
    if (machineInstant.length) {
      console.error(`\n기계로 찾은 즉시 불합격 ${machineInstant.length}건 — docs/18 3절`);
      process.exit(1);
    }
    if (inp.missingRuns.length) {
      console.error(`\n시험 기록이 빠졌습니다 — ${inp.missingRuns.map((m) => m.note).join(', ')}`);
      process.exit(1);
    }
    return;
  }
  if (out.results.some((r) => !r.pass)) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
