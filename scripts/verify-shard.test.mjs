/**
 * verify 묶음 나누기(--shard i/n) · 합치기(--merge) 자가 시험 — 브라우저 · dist 없이 순수 함수만 본다.
 * CI(.github/workflows/ci.yml)는 verify 를 묶음 3개로 나눠 동시에 돌리고 채점 작업이 합친다. 나눠도 검사 범위가 그대로인지
 * (모든 경로를 한 번씩), 합친 결과로 품질 채점의 즉시 불합격(F6 360px 가로 스크롤 · 기능 막힘)이 그대로 잡히는지 확인한다.
 *   node --test scripts/verify-shard.test.mjs   (단위 시험 자동 탐색 — npm run test:unit 에 들어 있다)
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FIX, mergeShardReports, parseShard, shardDirName, shardRoutes } from './verify.mjs';
import { routeInstant, siteInstant } from './quality/score.mjs';
import { REQUIRED_WIDTHS } from './quality/config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('--shard 값 읽기: "i/n" 만 받고 잘못된 값은 예외(조용히 일부만 재지 않게)', () => {
  assert.equal(parseShard(null), null, '옵션이 없으면 null(지금처럼 전부)');
  assert.deepEqual(parseShard('2/3'), { index: 2, total: 3 });
  assert.deepEqual(parseShard(' 1/1 '), { index: 1, total: 1 });
  for (const bad of ['', '0/3', '4/3', '1/0', 'a/b', '1-3', '1/3/2', '--fake']) {
    assert.throws(() => parseShard(bad), /--shard 값이 잘못됐습니다/, `"${bad}" 는 예외`);
  }
  assert.equal(shardDirName({ index: 2, total: 3 }), 'shard-2-of-3');
});

test('묶음 나누기: n 묶음을 합치면 원래 경로 목록과 같고 겹치지 않는다(실제 verify/routes.json)', async () => {
  const config = JSON.parse(await readFile(path.join(ROOT, 'verify', 'routes.json'), 'utf8'));
  const routes = config.routes.filter((r) => r.build !== 'fake');
  assert.ok(routes.length > 3, '경로가 묶음 수보다 많아야 시험이 뜻이 있다');
  assert.equal(shardRoutes(routes, null), routes, '옵션이 없으면 같은 목록 그대로');
  for (const total of [1, 2, 3, 4, routes.length + 2]) {
    const parts = Array.from({ length: total }, (_, i) => shardRoutes(routes, { index: i + 1, total }));
    const names = parts.flat().map((r) => r.name);
    assert.equal(names.length, routes.length, `${total} 묶음: 경로 수가 같다`);
    assert.equal(new Set(names).size, routes.length, `${total} 묶음: 겹치는 경로 없음`);
    assert.deepEqual([...names].sort(), routes.map((r) => r.name).sort(), `${total} 묶음: 빠진 경로 없음`);
    const sizes = parts.map((p) => p.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${total} 묶음: 묶음 크기 차이 1 이하(${sizes.join('·')})`);
  }
});

const shardReport = (index, total, routes, failures = [], extra = {}) => ({
  passed: failures.length === 0,
  routes,
  widths: REQUIRED_WIDTHS,
  heightsByWidth: { 360: [640, 800] },
  coverOnlyWidths: [1280],
  strictFocus: true,
  failures,
  focusWarnings: [],
  timing: { totalSeconds: 100 * index, coveredSeconds: 10, focusSeconds: 5 },
  shard: { index, total },
  ...extra,
});

test('묶음 합치기: 경로 · 실패를 모으고 모두 통과일 때만 통과', () => {
  const merged = mergeShardReports([shardReport(2, 2, ['/b/']), shardReport(1, 2, ['/a/'])]);
  assert.equal(merged.passed, true);
  assert.deepEqual(merged.routes, ['/a/', '/b/'], '묶음 번호 순서');
  assert.deepEqual(merged.widths, REQUIRED_WIDTHS);
  assert.deepEqual(merged.coverOnlyWidths, [1280]);
  assert.deepEqual(merged.missingShards, []);
  assert.equal(merged.timing.totalSeconds, 200, '전체 시간 = 가장 긴 묶음(동시에 돌므로)');
  assert.equal(merged.shards.length, 2);

  const fail = { route: 'b', path: '/b/', width: 768, kind: 'tap', items: ['a.x (40×40)'] };
  const bad = mergeShardReports([shardReport(1, 2, ['/a/']), shardReport(2, 2, ['/b/'], [fail])]);
  assert.equal(bad.passed, false);
  assert.deepEqual(bad.failures, [fail]);
});

test('묶음 합치기: 빠진 묶음 · 묶음 수 불일치 · 겹친 번호는 실패로 남긴다', () => {
  const missing = mergeShardReports([shardReport(1, 3, ['/a/']), shardReport(3, 3, ['/c/'])]);
  assert.equal(missing.passed, false);
  assert.deepEqual(missing.missingShards, ['2/3']);
  assert.equal(mergeShardReports([]).passed, false, '묶음이 하나도 없으면 실패');
  assert.equal(mergeShardReports([shardReport(1, 2, ['/a/']), shardReport(2, 3, ['/b/'])]).passed, false, '묶음 수가 다르면 실패');
  assert.equal(mergeShardReports([shardReport(1, 1, ['/a/']), shardReport(1, 1, ['/a/'])]).passed, false, '같은 번호가 둘이면 실패');
  const narrow = mergeShardReports([shardReport(1, 2, ['/a/']), shardReport(2, 2, ['/b/'], [], { widths: [360] })]);
  assert.deepEqual(narrow.widths, [360], '한 묶음이 덜 잰 폭은 빠진다(채점에서 미채점으로 드러남)');
});

test('합친 결과로 품질 채점 즉시 불합격(F6)이 한 번에 잰 결과와 똑같이 잡힌다', () => {
  const routes = [
    { name: 'a', path: '/a/' },
    { name: 'b', path: '/b/' },
    { name: 'c', path: '/c/' },
  ];
  const failures = [
    { route: 'b', path: '/b/', width: 360, kind: 'overflow', items: ['div.wide (400px)'] },
    { route: 'c', path: '/c/', width: 360, kind: 'section', items: ['#reserve'] },
    { route: 'a', path: '/a/', width: 1440, kind: 'overflow', items: ['div.x (1500px)'] },
  ];
  const whole = { passed: false, routes: routes.map((r) => r.path), widths: REQUIRED_WIDTHS, failures };
  const merged = mergeShardReports(
    [1, 2, 3].map((i) => shardReport(i, 3, shardRoutes(routes, { index: i, total: 3 }).map((r) => r.path), failures.filter((f) => f.path === routes[i - 1].path))),
  );
  const inpOf = (verify) => ({ routes, verify, static: null, design: null, placeholders: null, lighthouse: null, review: null, runs: {}, map: { routes: {} } });
  const instants = (verify) => routes.map((r) => routeInstant(inpOf(verify), r, null).map((f) => `${r.name}:${f.id}:${f.reason}`)).flat();
  assert.deepEqual(instants(merged), instants(whole), '경로별 즉시 불합격이 같다');
  assert.deepEqual(instants(merged), ['b:F6:360px 가로 스크롤: div.wide (400px)', 'c:F6:360px 기능 막힘: #reserve']);
  // 사이트 전체 즉시 불합격(F2 · F4)은 정적 점검 결과를 그대로 읽는다(묶음과 무관) — 합친 verify 를 넣어도 같다
  const st = { routes: {}, site: { secrets: [{ kind: 'service_role', file: 'dist/x.js', line: 1 }], consentConstraint: false } };
  const ids = (verify) => siteInstant({ ...inpOf(verify), static: st }, null).fails.map((f) => f.id);
  assert.deepEqual(ids(merged), ids(whole));
  assert.deepEqual(ids(merged), ['F2', 'F4']);
});

test('verify 불합격 종류마다 고치는 방향 글(FIX)이 있다 — 빠지면 보고서 · 콘솔에 "undefined" 로 찍힘(PR #246 채점 권고)', async () => {
  const src = await readFile(path.join(ROOT, 'scripts/verify.mjs'), 'utf8');
  const kinds = [...new Set([...src.matchAll(/\bfail\(\s*route\s*,\s*width\s*,\s*'(\w+)'/g)].map((m) => m[1]))];
  assert.ok(kinds.includes('formGap') && kinds.includes('overflow'), `찾은 종류: ${kinds.join(', ')}`);
  for (const kind of kinds) assert.equal(typeof FIX[kind], 'string', `FIX 에 ${kind} 안내가 없음`);
  for (const kind of kinds) assert.ok(FIX[kind].length > 20, kind);
});
