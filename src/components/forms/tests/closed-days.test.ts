/**
 * 센터 정기 휴무 요일 칸(관리자 점검 1219 D-3 — 묶음 CD supabase/center-closed-days.sql · lib/booking-more.ts centerClosedDays) 단위 시험. DB 없음.
 * - 칸이 있으면 그 값(일요일은 늘 막힘), 칸이 없거나 비었으면(옛 DB) 운영 요일 글 읽기로 물러남
 * - SQL 의 처음 값이 지금 운영 글(centers.fallback.json — DB 와 같은 값)에서 읽히는 값과 같은지
 * 실행: node --test --experimental-strip-types src/components/forms/tests/closed-days.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import fallback from '../../../data/centers.fallback.json' with { type: 'json' };
import { centerClosedDays, closedText, closedWeekdays, closedWeekdaysColumn, scheduleErrors } from '../../../lib/booking-more.ts';
import { scheduleCenter } from '../../../lib/admin/inquiry-edit.ts';

const hoursOf = (id: string) => (fallback as { id: string; hours?: string }[]).find((c) => c.id === id)?.hours ?? null;
const SQL = readFileSync(new URL('../../../../supabase/center-closed-days.sql', import.meta.url), 'utf8');

test('칸이 있으면 칸 값 + 일요일, 글과 달라도 칸을 따른다', () => {
  assert.deepEqual(centerClosedDays({ closed_weekdays: [1], hours: '매일 운영' }), [0, 1]);
  assert.deepEqual(centerClosedDays({ closed_weekdays: [], hours: '화–토 운영 (일 · 월 정기휴무)' }), [0], '빈 칸 = 정기 휴무 없음(글의 월요일은 보지 않음)');
  assert.deepEqual(centerClosedDays({ closed_weekdays: [6, 2, 2], hours: null }), [0, 2, 6], '중복 · 차례 맞춤');
  // 글을 다르게 써서 읽지 못해도 칸이 있으면 막는다(보고서 D-3 — 휴무일 예약이 조용히 다시 열리던 것)
  assert.equal(closedWeekdays('월요일은 쉽니다'), null);
  assert.deepEqual(centerClosedDays({ closed_weekdays: [1], hours: '월요일은 쉽니다' }), [0, 1]);
});

test('칸이 없는 DB · 고르지 않은 센터(null)는 지금처럼 글 읽기', () => {
  assert.deepEqual(centerClosedDays({ hours: hoursOf('songdo') }), [0, 1]);
  assert.deepEqual(centerClosedDays({ closed_weekdays: null, hours: hoursOf('baegot') }), [0]);
  assert.equal(centerClosedDays({ closed_weekdays: undefined, hours: '[운영 시간]' }), null, '못 읽으면 막지 않음 그대로');
  assert.equal(closedWeekdaysColumn('{1}'), null, '배열이 아니면 고르지 않음');
  assert.deepEqual(closedWeekdaysColumn([0, 1, 7, '3']), [1, 3], '1~6 밖 값은 버림');
});

test('SQL 처음 값 = 지금 운영 글에서 읽히는 값(송도 · 김포한강 월요일, 청라 · 시흥배곧 없음)', () => {
  const seeds = new Map<string, number[]>();
  for (const m of SQL.matchAll(/update public\.centers set closed_weekdays = '\{([\d,]*)\}' where id in \(([^)]*)\) and closed_weekdays is null;/g)) {
    const days = m[1] ? m[1].split(',').map(Number) : [];
    for (const id of m[2].split(',').map((s) => s.trim().replace(/'/g, ''))) seeds.set(id, days);
  }
  assert.deepEqual([...seeds.keys()].sort(), ['baegot', 'cheongna', 'gimpo', 'songdo']);
  assert.deepEqual(seeds.get('songdo'), [1]);
  assert.deepEqual(seeds.get('gimpo'), [1]);
  assert.deepEqual(seeds.get('cheongna'), []);
  assert.deepEqual(seeds.get('baegot'), []);
  for (const [id, days] of seeds) {
    const fromText = closedWeekdays(hoursOf(id));
    assert.ok(fromText, `${id} 글을 읽지 못함`);
    assert.deepEqual(centerClosedDays({ closed_weekdays: days, hours: null }), [0, ...days], id);
    // 칸으로 옮겨도 막는 날이 같다(일요일은 칸 밖 — 늘 막힘)
    assert.deepEqual([0, ...days], [...new Set([0, ...fromText])].sort((a, b) => a - b), `${id}: 칸 ${days} · 글 ${fromText}`);
  }
});

test('관리자 예약 고치기 · 넣기도 같은 값(scheduleCenter) — 칸이 있으면 휴무 안내, 글만 있으면 지금처럼', () => {
  const monday = '2099-01-05';
  const withCol = scheduleCenter({ name: '청라센터', hours: hoursOf('cheongna'), closed_weekdays: [1] });
  assert.deepEqual(withCol?.closed, [0, 1]);
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: monday, preferred_time: '' }, withCol, Date.parse('2098-12-20T00:00:00Z')).preferred_date, closedText('청라센터', [0, 1]));
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: monday, preferred_time: '' }, scheduleCenter({ name: '청라센터', hours: hoursOf('cheongna') }), Date.parse('2098-12-20T00:00:00Z')).preferred_date, undefined, '글만 있으면 청라 월요일은 받음');
  const textOnly = scheduleCenter({ name: '청라센터', hours: hoursOf('cheongna') });
  assert.deepEqual(textOnly?.closed, []);
});
