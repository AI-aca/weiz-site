/**
 * 센터 합격 실적 칸 화면 값 시험(가짜 자료 verify/fake-data.mjs — 모두 지어낸 [가짜] 값).
 * 실행: node --test src/components/center/tests/results-view.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FAKE_RESULT_ENTRIES } from '../../../../verify/fake-data.mjs';
import { entryTotals } from '../../../../verify/fake-results.mjs';
import { RESULTS_PREPARING, defaultSettings, toResultEntry, toResultTotal, type ResultSettings } from '../../../lib/results.ts';
import { centerResultsView, combineLoads, rowNote, toPeriod } from '../lib/results-view.ts';

/** 방문자가 받는 모양: 공개 줄만, 공개 14칸(실명 칸 없음) */
const ENTRIES = FAKE_RESULT_ENTRIES.filter((r: { is_visible: boolean }) => r.is_visible)
  .map(toResultEntry)
  .filter((e): e is NonNullable<typeof e> => e !== null);
const TOTALS = entryTotals(FAKE_RESULT_ENTRIES)
  .map(toResultTotal)
  .filter((t): t is NonNullable<typeof t> => t !== null);

const load = (centerId: string, settings: ResultSettings = defaultSettings(centerId)) =>
  combineLoads(centerId, { ok: true, data: TOTALS.filter((t) => t.scope === centerId) }, { ok: true, data: ENTRIES.filter((e) => e.center_ids.includes(centerId)) }, { ok: true, data: settings });

const names = (v: ReturnType<typeof centerResultsView>) => v.groups.flatMap((g) => g.schools.flatMap((s) => s.years.flatMap((y) => y.entries.map((e) => e.masked_name))));

test('송도: 숫자판은 0 이 아닌 구분만, 줄 목록과 숫자가 같고 숨긴 줄 · 다른 센터 줄이 없다', () => {
  const v = centerResultsView(load('songdo'), 'songdo');
  assert.equal(v.preparing, false);
  assert.deepEqual(
    v.cells.map((c) => [c.label, c.n, c.unit]),
    [
      ['영재학교', 5, '명'],
      ['과학고', 3, '명'],
      ['영재교육원', 3, '명'],
      ['경시대회', 2, '건'],
    ],
  );
  // 자사고·외고·국제고(청라만)는 0 이라 칸이 없다
  assert.ok(!v.cells.some((c) => c.category === 'elite_hs'));
  for (const g of v.groups) assert.equal(g.count, v.cells.find((c) => c.category === g.code)?.n, `${g.label} 띠 숫자 = 숫자판`);
  assert.equal(names(v).length, 13);
  for (const hidden of FAKE_RESULT_ENTRIES.filter((r: { is_visible: boolean }) => !r.is_visible)) {
    assert.ok(!names(v).includes(hidden.masked_name), `숨긴 줄 ${hidden.masked_name}`);
  }
  assert.equal(v.periods.length, 0, '설정 끔 → 기간 버튼 없음');
  assert.equal(v.periodLabel, '역대 누적');
  assert.equal(v.hasMarks, true);
});

test('청라 · 김포 · 배곧: 여러 센터에 보이는 줄은 그 센터마다 한 번', () => {
  const cheongna = centerResultsView(load('cheongna'), 'cheongna');
  assert.deepEqual(
    cheongna.cells.map((c) => [c.category, c.n]),
    [
      ['gifted_school', 1],
      ['science_hs', 1],
      ['elite_hs', 2],
    ],
  );
  const gimpo = centerResultsView(load('gimpo'), 'gimpo');
  assert.deepEqual(
    gimpo.cells.map((c) => [c.category, c.n]),
    [
      ['gifted_school', 2],
      ['science_hs', 1],
    ],
  );
  const baegot = centerResultsView(load('baegot'), 'baegot');
  assert.deepEqual(
    baegot.cells.map((c) => [c.category, c.n]),
    [['science_hs', 1]],
  );
  assert.equal(baegot.groups[0].schools[0].years[0].short, '2019 이전');
});

test('산본(줄 없음) · 표 없음 · 오류 · 설정 없음 → 준비 중', () => {
  assert.equal(centerResultsView(load('sanbon'), 'sanbon').preparing, true);
  const missing = combineLoads('songdo', { ok: false, reason: 'missing' }, { ok: false, reason: 'missing' }, { ok: false, reason: 'missing' });
  assert.deepEqual(missing, { ok: false, reason: 'missing' });
  assert.equal(centerResultsView(missing, 'songdo').preparing, true);
  assert.equal(centerResultsView({ ok: false, reason: 'unconfigured' }, 'songdo').preparing, true);
  // 줄은 읽었는데 합계 보기만 실패해도 준비 중(숫자판과 목록이 어긋나지 않게)
  const half = combineLoads('songdo', { ok: false, reason: 'error' }, { ok: true, data: ENTRIES }, { ok: true, data: defaultSettings('songdo') });
  assert.equal(centerResultsView(half, 'songdo').preparing, true);
  assert.equal(RESULTS_PREPARING, '준비 중입니다');
});

test('설정 읽기만 실패하면 기본값(역대 누적만)으로 그린다', () => {
  const v = centerResultsView(
    combineLoads('songdo', { ok: true, data: TOTALS.filter((t) => t.scope === 'songdo') }, { ok: true, data: ENTRIES }, { ok: false, reason: 'error' }),
    'songdo',
  );
  assert.equal(v.preparing, false);
  assert.equal(v.periods.length, 0);
});

test('설정 켬: 기간 버튼 · 올해만 숫자와 줄(연도 없음 · 이전 줄 빠짐)', () => {
  const on: ResultSettings = { scope: 'songdo', year_view: true, periods: ['this_year', 'last_year', 'range'], current_year: 2027, range_from: 2025 };
  const all = centerResultsView(load('songdo', on), 'songdo');
  assert.deepEqual(
    all.periods.map((p) => p.label),
    ['역대 누적', '2027학년도', '2026학년도', '2025~2027'],
  );
  const now = centerResultsView(load('songdo', on), 'songdo', 'this_year');
  assert.equal(now.period, 'this_year');
  assert.equal(now.periodLabel, '2027학년도');
  for (const g of now.groups) {
    assert.equal(g.count, now.cells.find((c) => c.category === g.code)?.n);
    for (const s of g.schools) for (const y of s.years) assert.equal(y.key, '2027');
  }
  // 설정에 없는 기간을 고르면 역대 누적
  assert.equal(centerResultsView(load('songdo'), 'songdo', 'this_year').period, 'all');
});

test('줄 옆 작은 글자 · 기간 글자', () => {
  assert.equal(rowNote({ detail: '[가짜] 금상', origin_school: '[가짜]가람중', origin_grade: 3 }), '[가짜] 금상 · [가짜]가람중3');
  assert.equal(rowNote({ detail: null, origin_school: null, origin_grade: null }), null);
  assert.equal(toPeriod('range'), 'range');
  assert.equal(toPeriod('x'), 'all');
  assert.equal(toPeriod(undefined), 'all');
});
