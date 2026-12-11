/**
 * 학급개설안내 칸 줄이기(W-B) 단위 시험:
 * - 학년 단추(grade-pick.ts): 단일 · 범위 · 순서 자동 정렬 · 해제 · 기존 값 복원 · validateClassOpen 100% 호환
 * - 시간 단추(time-pick.ts): 프리셋 · 끝 시각 자동 계산 · 자정 경계 · 5분 단위 + 비정형 분 복원
 * - 반 복사 · 선택 칸 접기(classes.ts): 개강일 비움 · 바로 아래 삽입 · 최대 반 개수 제한 · 선택 칸 값 유무 판정
 *
 * 실행: node --test src/lib/admin/__tests__/grade-time-pick.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_GRADES,
  EXTRA_GRADES,
  MAIN_GRADES,
  gradeOrder,
  isBetweenGrades,
  needsExtraGrades,
  parseGrade,
  toggleGrade,
} from '../editor/grade-pick.ts';
import {
  START_TIME_PRESETS,
  addMinutes,
  endDurationOptions,
  formatTime,
  hourOptions,
  isValidTime,
  minuteOptions,
  parseTime,
} from '../editor/time-pick.ts';
import {
  copyClass,
  duplicateClassAt,
  emptyClass,
  hasOptionalClassValues,
  optionalClassSummary,
} from '../editor/classes.ts';
import { MAX_CLASSES, validateClassOpen } from '../../post-template.ts';

// ── A3 학년 단추(grade-pick.ts) ───────────────────────────────

test('학년 해석(parseGrade): 빈 값 · 단일 · 범위 · 잘못된 값 복원', () => {
  assert.deepEqual(parseGrade(''), { kind: 'empty', selected: [] });
  assert.deepEqual(parseGrade('   '), { kind: 'empty', selected: [] });
  assert.deepEqual(parseGrade('중1'), { kind: 'single', selected: ['중1'] });
  assert.deepEqual(parseGrade(' 초5 '), { kind: 'single', selected: ['초5'] });
  assert.deepEqual(parseGrade('중1~중2'), { kind: 'range', selected: ['중1', '중2'] });
  assert.deepEqual(parseGrade('초1~고3'), { kind: 'range', selected: ['초1', '고3'] });
  // 역순 · 같은 학년 범위 · 형식 밖 값은 custom 으로 보존
  assert.equal(parseGrade('중2~중1').kind, 'custom');
  assert.equal(parseGrade('중1~중1').kind, 'custom');
  assert.deepEqual(parseGrade('5학년'), { kind: 'custom', selected: [], raw: '5학년' });
  assert.equal(gradeOrder('초1'), 0);
  assert.equal(gradeOrder('고3'), 11);
  assert.equal(gradeOrder('대1'), -1);
});

test('학년 단추 누름(toggleGrade): 단일 · 범위 · 순서 자동 정렬 · 해제 · 새 단일', () => {
  // 빈 값 → 단일
  assert.equal(toggleGrade('', '중1'), '중1');
  // 단일 → 같은 단추 다시 누르면 해제
  assert.equal(toggleGrade('중1', '중1'), '');
  // 단일 → 다른 단추 누르면 범위(낮은 학년~높은 학년 순서 자동 정렬)
  assert.equal(toggleGrade('중1', '중2'), '중1~중2');
  assert.equal(toggleGrade('중2', '중1'), '중1~중2');
  assert.equal(toggleGrade('고1', '초5'), '초5~고1');
  // 범위 → 양 끝 중 하나 누르면 해제해 남은 쪽 단일
  assert.equal(toggleGrade('중1~중2', '중1'), '중2');
  assert.equal(toggleGrade('중1~중2', '중2'), '중1');
  // 범위 → 다른 단추 누르면 그 학년 단일로 새로 고름
  assert.equal(toggleGrade('중1~중2', '초6'), '초6');
  // 형식 밖 기존 값에서 단추 누르면 새 단일로 교체
  assert.equal(toggleGrade('5학년', '초5'), '초5');
});

test('학년 단추: 추가 학년 자동 펼침 · 범위 사이 표시 · validateClassOpen 100% 호환', () => {
  assert.deepEqual([...MAIN_GRADES], ['초5', '초6', '중1', '중2', '중3', '고1']);
  assert.deepEqual([...EXTRA_GRADES], ['초1', '초2', '초3', '초4', '고2', '고3']);
  assert.equal(needsExtraGrades(parseGrade('중1~중2')), false);
  assert.equal(needsExtraGrades(parseGrade('초4~중1')), true);
  assert.equal(needsExtraGrades(parseGrade('고2')), true);

  const range = parseGrade('초5~중1');
  assert.equal(isBetweenGrades('초6', range), true);
  assert.equal(isBetweenGrades('초5', range), false);
  assert.equal(isBetweenGrades('중1', range), false);
  assert.equal(isBetweenGrades('중2', range), false);

  // 모든 단일 학년 및 모든 유효 범위가 validateClassOpen 통과
  for (let i = 0; i < ALL_GRADES.length; i += 1) {
    const g1 = ALL_GRADES[i];
    const r1 = validateClassOpen({
      classes: [{ ...emptyClass(), name: '반', subject: '수학', grade: g1, days: ['월'], start_time: '16:00' }],
    });
    assert.equal(r1.kind === 'class_open' && r1.ok, true, `${g1} 통과`);
    for (let j = i + 1; j < ALL_GRADES.length; j += 1) {
      const rangeStr = `${g1}~${ALL_GRADES[j]}`;
      const r2 = validateClassOpen({
        classes: [{ ...emptyClass(), name: '반', subject: '수학', grade: rangeStr, days: ['월'], start_time: '16:00' }],
      });
      assert.equal(r2.kind === 'class_open' && r2.ok, true, `${rangeStr} 통과`);
    }
  }
});

// ── A4 시간 단추(time-pick.ts) ────────────────────────────────

test('시간 해석 · 계산(addMinutes): 프리셋 · 끝 시각 계산 · 자정 경계', () => {
  assert.deepEqual([...START_TIME_PRESETS], ['15:00', '16:00', '17:00', '18:00', '19:00']);
  assert.equal(isValidTime('00:00'), true);
  assert.equal(isValidTime('23:59'), true);
  assert.equal(isValidTime('24:00'), false);
  assert.equal(isValidTime('5:30'), false);
  assert.equal(isValidTime(''), false);
  assert.deepEqual(parseTime('17:30'), { hour: 17, minute: 30 });
  assert.equal(parseTime('99:00'), null);
  assert.equal(formatTime(9, 5), '09:05');

  assert.equal(addMinutes('15:00', 90), '16:30');
  assert.equal(addMinutes('15:00', 120), '17:00');
  assert.equal(addMinutes('15:00', 180), '18:00');
  assert.equal(addMinutes('17:30', 90), '19:00');
  // 자정 경계: 23:59 까지 허용, 24:00 이상은 null
  assert.equal(addMinutes('22:29', 90), '23:59');
  assert.equal(addMinutes('22:30', 90), null);
  assert.equal(addMinutes('22:00', 120), null);
  assert.equal(addMinutes('21:00', 180), null);
  assert.equal(addMinutes('', 90), null);
  assert.equal(addMinutes('5:30', 90), null);
});

test('끝 시각 옵션 · 시/분 목록: 비정형 분(예: 17분) 보존', () => {
  const opts = endDurationOptions('17:00');
  assert.deepEqual(
    opts.map((o) => [o.label, o.time]),
    [
      ['1시간 30분 뒤', '18:30'],
      ['2시간 뒤', '19:00'],
      ['3시간 뒤', '20:00'],
    ],
  );
  const late = endDurationOptions('22:00');
  assert.deepEqual(
    late.map((o) => o.time),
    ['23:30', null, null],
  );
  assert.equal(hourOptions().length, 24);
  assert.equal(hourOptions()[0], '00');
  assert.equal(hourOptions()[23], '23');
  assert.equal(minuteOptions().length, 12);
  assert.equal(minuteOptions(15).length, 12);
  const customMin = minuteOptions(17);
  assert.equal(customMin.length, 13);
  assert.equal(customMin[customMin.indexOf('15') + 1], '17');
});

// ── A5 선택 칸 접기 · A8 반 복사(classes.ts) ─────────────────

test('선택 칸 값 유무 · 요약(hasOptionalClassValues · optionalClassSummary)', () => {
  const empty = emptyClass();
  assert.equal(hasOptionalClassValues(empty), false);
  assert.equal(optionalClassSummary(empty), '끝 시각 · 개강일 · 한 줄 설명');

  const withEnd = { ...empty, end_time: '19:00' };
  assert.equal(hasOptionalClassValues(withEnd), true);
  assert.equal(optionalClassSummary(withEnd), '끝 19:00');

  const withAll = { ...empty, end_time: '19:00', start_date: '2027-03-02', desc: '심화반' };
  assert.equal(hasOptionalClassValues(withAll), true);
  assert.equal(optionalClassSummary(withAll), '끝 19:00 · 개강 2027-03-02 · 설명 있음');
});

test('반 복사(copyClass · duplicateClassAt): 개강일 비움 · 바로 아래 삽입 · 최대 반 개수 제한', () => {
  const src = {
    name: '[가짜] 중1 심화수학',
    subject: '수학',
    grade: '중1',
    days: ['화', '목'],
    start_time: '17:00',
    end_time: '19:00',
    start_date: '2027-03-02',
    desc: '[가짜] 주 2회 수업',
  };
  const copied = copyClass(src);
  assert.deepEqual(copied, {
    name: '[가짜] 중1 심화수학',
    subject: '수학',
    grade: '중1',
    days: ['화', '목'],
    start_time: '17:00',
    end_time: '19:00',
    start_date: '',
    desc: '[가짜] 주 2회 수업',
  });
  // 요일 배열은 독립 복사
  copied.days.push('토');
  assert.deepEqual(src.days, ['화', '목']);

  const second = { ...emptyClass(), name: '[가짜] 반 2' };
  const res = duplicateClassAt([src, second], 0);
  assert.ok(res !== null);
  assert.equal(res.insertedAt, 1);
  assert.equal(res.rows.length, 3);
  assert.equal(res.rows[1].name, src.name);
  assert.equal(res.rows[1].start_date, '');
  assert.equal(res.rows[2].name, '[가짜] 반 2');

  // 최대 개수 제한(MAX_CLASSES)에서는 복사 불가(null)
  const full = Array.from({ length: MAX_CLASSES }, (_, i) => ({ ...emptyClass(), name: `반 ${i + 1}` }));
  assert.equal(duplicateClassAt(full, 0), null);
  assert.equal(duplicateClassAt([src], -1), null);
  assert.equal(duplicateClassAt([src], 1), null);
});
