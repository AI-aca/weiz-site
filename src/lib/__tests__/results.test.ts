/**
 * 합격 실적 방문자 공용 코드(src/lib/results.ts) 시험.
 * 조회 · 쓰기는 supabase-js 가 쓰는 질의 도구(@supabase/postgrest-js — sb.from · sb.rpc 와 같은 요청)를 가짜 DB 규칙(verify/fake-results.mjs)에
 * 연결해 시험한다(칸 권한 · RLS · 표 없음까지 실제와 같게). Supabase 클라이언트 생성은 src/lib/supabase.ts 한 곳이라(eslint) 여기서는 만들지 않는다.
 * 실행: node --test src/lib/__tests__/results.test.ts (DB 접속 없음, 자료는 verify/fake-data.mjs 의 [가짜] 줄)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PostgrestClient } from '@supabase/postgrest-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CATEGORY_INFO,
  centerBoardCells,
  compareYear,
  countEm,
  countEntries,
  countTotals,
  defaultSettings,
  ENTRY_PUBLIC_COLUMNS,
  entriesForScope,
  withVisibleCenters,
  entryMarks,
  formatCount,
  groupEntries,
  HUB_BOARD_CATEGORIES,
  hubBoardCells,
  inPeriod,
  isMissingRelation,
  originLabel,
  periodOptions,
  readResultEntries,
  readResultSettings,
  readResultTotals,
  RESULT_CATEGORIES,
  RESULTS_PREPARING,
  SETTINGS_PUBLIC_COLUMNS,
  sumCounts,
  toResultEntry,
  toResultSettings,
  toResultTotal,
  yearKey,
  yearLabel,
  yearShort,
  type ResultEntry,
  type ResultSettings,
} from '../results.ts';
import * as fakeRules from '../../../verify/fake-results.mjs';
import * as fakeData from '../../../verify/fake-data.mjs';

type Admin = { id: string; role: 'owner' | 'manager'; center_id: string | null } | null;
type Tables = Record<string, unknown[]>;

// 시험 도우미(.mjs)의 모양을 여기서 적는다(JSDoc 없이 추론된 인자 형이 좁아서)
const fakeFetch = fakeRules.fakeFetch as unknown as (o: { admin: Admin; tables: Tables; log?: { method: string; url: string }[] }) => typeof fetch;
const FAKE_TABLES = fakeData.FAKE_TABLES as unknown as Tables;
const FAKE_RESULT_ENTRIES = fakeData.FAKE_RESULT_ENTRIES as unknown as Record<string, unknown>[];
const withoutResultTables = fakeData.withoutResultTables as unknown as (t: Tables) => Tables;

const copy = (t: Tables): Tables => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, (v as object[]).map((r) => structuredClone(r))]));

/** supabase-js 의 질의 도구를 가짜 DB 규칙(verify/fake-results.mjs fakeFetch)에 연결. 보낸 요청은 log 에 남는다 */
function fakeClient(admin: Admin, tables: Tables) {
  const log: { method: string; url: string }[] = [];
  const sb = new PostgrestClient('http://fake.local/rest/v1', { fetch: fakeFetch({ admin, tables, log }) }) as unknown as SupabaseClient;
  return { sb, log };
}

const { ANON_SELECT, entryTotals } = fakeRules;
const FAKE_RESULT_SETTINGS_ON = fakeData.FAKE_RESULT_SETTINGS_ON as unknown as Record<string, unknown>[];
const OWNER: Admin = { id: '00000000-0000-4000-8000-0000000000a1', role: 'owner', center_id: null };
const visible = (FAKE_RESULT_ENTRIES as Record<string, unknown>[]).filter((r) => r.is_visible === true);

// ── 구분 · 글자 ─────────────────────────────────────────

test('구분 다섯 · 이름은 한 곳 · 통합 숫자판도 다섯 구분(소유자 요청 2026-12-11)', () => {
  assert.deepEqual([...RESULT_CATEGORIES], ['gifted_school', 'science_hs', 'elite_hs', 'gifted_center', 'contest']);
  assert.equal(CATEGORY_INFO.elite_hs.label, '자사고·외고·국제고');
  assert.equal(CATEGORY_INFO.contest.unit, '건');
  assert.ok(RESULT_CATEGORIES.filter((c) => c !== 'contest').every((c) => CATEGORY_INFO[c].unit === '명'));
  assert.deepEqual([...HUB_BOARD_CATEGORIES], [...RESULT_CATEGORIES]);
});

test('방문자 칸 목록 = DB anon 14칸, 관리자 칸 = 16칸(가짜 규칙과 같음)', () => {
  const cols = (s: string) => s.split(',').map((x) => x.trim()).sort();
  assert.deepEqual(cols(ENTRY_PUBLIC_COLUMNS), [...ANON_SELECT].sort());
  assert.equal(cols(SETTINGS_PUBLIC_COLUMNS).includes('updated_by'), false);
});

test('학년도 글자 · 순서("2019 이전" · 연도 없음)', () => {
  const y = (school_year: number | null, year_before = false) => ({ school_year, year_before });
  assert.equal(yearLabel(y(2027)), '2027학년도');
  assert.equal(yearLabel(y(2019, true)), '2019 이전');
  assert.equal(yearLabel(y(null)), '학년도 미기재');
  assert.equal(yearShort(y(2027)), '2027');
  assert.equal(yearShort(y(2019, true)), '2019 이전');
  assert.equal(yearShort(y(null)), '미기재');
  assert.equal(yearKey(y(2019, true)), '2019-');
  const list = [y(null), y(2019, true), y(2020), y(2027), y(2018, true), y(2026)].sort(compareYear);
  assert.deepEqual(list.map(yearShort), ['2027', '2026', '2020', '2019 이전', '2018 이전', '미기재']);
});

test('출신 · 표시', () => {
  assert.equal(originLabel({ origin_school: '[가짜]가람중', origin_grade: 3 }), '[가짜]가람중3');
  assert.equal(originLabel({ origin_school: '[가짜]가람중', origin_grade: null }), '[가짜]가람중');
  assert.equal(originLabel({ origin_school: null, origin_grade: 3 }), null);
  assert.deepEqual(entryMarks({ is_priority: true, is_early: true }).map((m) => m.short), ['우', '조']);
  assert.deepEqual(entryMarks({ is_priority: false, is_early: false }), []);
});

test('DB 줄 → 자료: 틀린 줄은 빠지고, "이전"은 학년도가 있어야', () => {
  assert.equal(toResultEntry({ id: 'x', category: 'olympiad', institution: 'a', masked_name: 'O' }), null);
  assert.equal(toResultEntry({ id: 'x', category: 'contest', institution: ' ', masked_name: 'O' }), null);
  const e = toResultEntry({ id: 'x', category: 'contest', institution: ' a ', masked_name: 'O', year_before: true, school_year: null, center_ids: ['songdo', 3] });
  assert.ok(e && e.year_before === false && e.institution === 'a' && e.center_ids.join() === 'songdo');
  assert.equal(toResultTotal({ scope: 'all', category: 'contest', n: -1 }), null);
  const s = toResultSettings({ year_view: true, periods: ['range', 'x', 'this_year'], current_year: 2027, range_from: 2030 }, 'all');
  assert.deepEqual(s, { scope: 'all', year_view: true, periods: ['this_year', 'range'], current_year: 2027, range_from: null });
  assert.equal(toResultSettings({ year_view: true }, 'all').year_view, false, '올해 학년도 없이 켜진 설정은 끔으로');
});

// ── 기간 · 세기 · 묶기 ───────────────────────────────────

const entries = visible.map(toResultEntry).filter((e): e is ResultEntry => e !== null);
const allEntries = (FAKE_RESULT_ENTRIES as unknown[]).map(toResultEntry).filter((e): e is ResultEntry => e !== null);
const totals = (entryTotals(FAKE_RESULT_ENTRIES) as unknown[]).map(toResultTotal).filter((t) => t !== null);
const ON: ResultSettings = toResultSettings(FAKE_RESULT_SETTINGS_ON[0], 'all');

test('기간 버튼 · 기간 판정', () => {
  assert.deepEqual(periodOptions(defaultSettings('all')).map((p) => p.key), ['all']);
  assert.deepEqual(periodOptions(ON).map((p) => p.label), ['역대 누적', '2027학년도', '2026학년도', '2025~2027']);
  assert.equal(periodOptions(ON)[3].long, '2025~2027학년도');
  const y = (school_year: number | null, year_before = false) => ({ school_year, year_before });
  assert.equal(inPeriod(y(null), 'all', ON), true);
  assert.equal(inPeriod(y(2027), 'this_year', ON), true);
  assert.equal(inPeriod(y(2026), 'last_year', ON), true);
  assert.equal(inPeriod(y(2027, true), 'this_year', ON), false, '"이전" 묶음은 역대 누적에만');
  assert.equal(inPeriod(y(2024), 'range', ON), false);
  assert.equal(inPeriod(y(2025), 'range', ON), true);
  assert.equal(inPeriod(y(null), 'range', ON), false);
  assert.equal(inPeriod(y(2027), 'this_year', defaultSettings('all')), false, '올해 학년도 없음 → 기간에 안 듦');
});

test('세기: 합계 보기에서 센 수 = 줄에서 센 수(범위 · 기간마다) · 통합은 한 번 · 숨긴 줄 빠짐', () => {
  for (const scope of ['all', 'songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']) {
    for (const period of ['all', 'this_year', 'last_year', 'range'] as const) {
      assert.deepEqual(countTotals(totals, scope, period, { ...ON, scope }), countEntries(allEntries, scope, period, { ...ON, scope }), `${scope} ${period}`);
    }
  }
  assert.equal(sumCounts(countTotals(totals, 'all')), visible.length, '통합 = 공개 줄 수');
  const centerSum = ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon'].reduce((n, c) => n + sumCounts(countTotals(totals, c)), 0);
  assert.ok(centerSum > visible.length, '여러 센터 줄 때문에 센터 합 > 통합');
  assert.equal(sumCounts(countTotals(totals, 'sanbon')), 0);
  const hub = hubBoardCells(totals);
  assert.deepEqual(hub.map((c) => c.category), ['gifted_school', 'science_hs', 'elite_hs', 'gifted_center', 'contest']);
  assert.deepEqual(hub.map((c) => c.short), ['영재학교', '과학고', '자사·외·국제고', '영재교육원', '경시대회']);
  assert.equal(hub[4].unit, '건');
  assert.equal(hub[0].n, visible.filter((r) => r.category === 'gifted_school').length);
  const songdo = centerBoardCells(totals, 'songdo');
  assert.equal(songdo.length, 5);
  assert.equal(songdo.find((c) => c.category === 'contest')?.unit, '건');
});

test('묶기: 구분 → 학교(줄 수 · 이름 순) → 학년도(내림 → 이전 → 없음) → sort_key · 이름', () => {
  const g = groupEntries(allEntries);
  assert.deepEqual(g.map((c) => c.code), ['gifted_school', 'science_hs', 'elite_hs', 'gifted_center', 'contest']);
  assert.equal(g.reduce((n, c) => n + c.count, 0), visible.length, '숨긴 줄 빠짐');
  const gs = g[0];
  assert.deepEqual(gs.schools.map((s) => s.institution), ['[가짜] 가람영재학교', '[가짜] 나루과학영재학교']);
  assert.deepEqual(gs.schools[0].years.map((y) => y.short), ['2027', '2026', '2019 이전']);
  assert.equal(gs.schools[0].years[0].entries.length, 2);
  const center = g.find((c) => c.code === 'gifted_center');
  assert.ok(center?.schools.some((s) => s.years.some((y) => y.label === '학년도 미기재')));
  const songdo = groupEntries(allEntries, { scope: 'songdo' });
  assert.ok(songdo.every((c) => c.schools.every((s) => s.years.every((y) => y.entries.every((e) => e.center_ids.includes('songdo'))))));
  assert.deepEqual(groupEntries(allEntries, { scope: 'sanbon' }), []);
  const thisYear = groupEntries(allEntries, { period: 'this_year', settings: ON });
  assert.ok(thisYear.every((c) => c.schools.every((s) => s.years.every((y) => y.key === '2027'))));
  assert.deepEqual(entriesForScope(entries, 'cheongna').map((e) => e.center_ids.includes('cheongna')), entriesForScope(entries, 'cheongna').map(() => true));
});

// ── 조회(방문자) ────────────────────────────────────────

test('방문자 조회: 칸을 적어 읽고 공개 줄만 · 센터 거르기 · 합계 · 설정', async () => {
  const { sb, log } = fakeClient(null, copy(FAKE_TABLES));
  const all = await readResultEntries(sb);
  assert.ok(all.ok);
  assert.equal(all.data.length, visible.length);
  assert.ok(log.every((r) => !/select=\*|student_name|memo/.test(r.url)), JSON.stringify(log));
  const songdo = await readResultEntries(sb, { scope: 'songdo' });
  assert.ok(songdo.ok && songdo.data.length === visible.filter((r) => (r.center_ids as string[]).includes('songdo')).length);
  assert.ok(log.some((r) => r.url.includes('center_ids=cs.{songdo}')));
  const gc = await readResultEntries(sb, { scope: 'all', category: 'gifted_center' });
  assert.ok(gc.ok && gc.data.every((e) => e.category === 'gifted_center'));
  const t = await readResultTotals(sb);
  assert.ok(t.ok && sumCounts(countTotals(t.data, 'all')) === visible.length);
  const one = await readResultTotals(sb, 'songdo');
  assert.ok(one.ok && one.data.every((x) => x.scope === 'songdo'));
  const s = await readResultSettings(sb, 'all');
  assert.ok(s.ok);
  assert.deepEqual(s.data, defaultSettings('all'), '설정 줄이 없으면 끔');
  const on = await readResultSettings(fakeClient(null, { ...copy(FAKE_TABLES), result_settings: FAKE_RESULT_SETTINGS_ON }).sb, 'all');
  assert.ok(on.ok && on.data.year_view && on.data.current_year === 2027);
});

test('방문자 조회: 관리자가 로그인한 브라우저에서도 숨긴 줄은 안 나온다(is_visible 조건)', async () => {
  const { sb } = fakeClient(OWNER, copy(FAKE_TABLES));
  const r = await readResultEntries(sb);
  assert.ok(r.ok && r.data.every((e) => e.is_visible) && r.data.length === visible.length);
});

test('방문자 조회: 1000줄 넘으면 나눠 받는다', async () => {
  const many = Array.from({ length: 2345 }, (_, i) => ({ ...(FAKE_RESULT_ENTRIES[0] as object), id: `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, '0')}` }));
  const { sb, log } = fakeClient(null, { ...copy(FAKE_TABLES), result_entries: many });
  const r = await readResultEntries(sb);
  assert.ok(r.ok && r.data.length === 2345);
  assert.equal(log.filter((x) => x.url.includes('/result_entries')).length, 3);
});

test('표 없음(운영 DB 적용 전) · 설정 없음 · 실패: 깨지지 않고 이유를 돌려준다 → "준비 중입니다"', async () => {
  const { sb } = fakeClient(null, withoutResultTables(copy(FAKE_TABLES)));
  for (const r of [await readResultEntries(sb), await readResultTotals(sb), await readResultSettings(sb, 'all')]) {
    assert.deepEqual(r, { ok: false, reason: 'missing' });
  }
  assert.deepEqual(await readResultEntries(null), { ok: false, reason: 'unconfigured' });
  const broken = new PostgrestClient('http://fake.local/rest/v1', { fetch: async () => { throw new TypeError('Failed to fetch'); } }) as unknown as SupabaseClient;
  assert.deepEqual(await readResultTotals(broken), { ok: false, reason: 'error' });
  assert.equal(RESULTS_PREPARING, '준비 중입니다');
  assert.ok(isMissingRelation({ code: 'PGRST205' }) && isMissingRelation({ code: '42P01' }) && !isMissingRelation({ code: '42501' }));
});

test('숫자판 숫자 글자: 1,000 이상 천 단위 쉼표 · 글자 폭(--num-em)', () => {
  assert.deepEqual([0, 7, 999, 1000, 1234, 12345, 123456, 1234567].map(formatCount), ['0', '7', '999', '1,000', '1,234', '12,345', '123,456', '1,234,567']);
  assert.equal(countEm('999'), 1.902);
  assert.equal(countEm('1,234'), 2.798);
  assert.equal(countEm('12,345'), 3.432);
  assert.equal(countEm('123,456'), 4.066);
});

test('감춘 센터 id 빼기(withVisibleCenters): 줄은 그대로 · 보이는 센터 id 만 남김 · 다시 켜면 그대로 · 원본은 바꾸지 않음(다듬기 7차 3-6)', () => {
  const rows = [{ id: 'a', center_ids: ['sanbon'] }, { id: 'b', center_ids: ['sanbon', 'songdo'] }, { id: 'c', center_ids: ['gimpo'] }];
  const out = withVisibleCenters(rows, ['songdo', 'cheongna', 'baegot', 'gimpo']);
  assert.deepEqual(out, [{ id: 'a', center_ids: [] }, { id: 'b', center_ids: ['songdo'] }, { id: 'c', center_ids: ['gimpo'] }]);
  assert.equal(entriesForScope(out, 'all').length, 3, '통합 숫자(줄 수)는 그대로');
  assert.deepEqual(entriesForScope(out, 'sanbon'), [], '감춘 센터 범위는 0줄');
  assert.equal(out[2], rows[2], '바뀌지 않는 줄은 같은 객체');
  assert.deepEqual(rows[1].center_ids, ['sanbon', 'songdo'], '원본은 그대로');
  assert.deepEqual(withVisibleCenters(rows, ['songdo', 'sanbon', 'gimpo']).map((r) => r.center_ids), [['sanbon'], ['sanbon', 'songdo'], ['gimpo']], '다시 켜면 그대로');
});
