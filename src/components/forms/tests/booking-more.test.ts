/**
 * src/lib/booking-more.ts 단위 시험(운영 점검 Item 166 가) 1 · 2 · 4 · 5) — DB 없음.
 * 실행: node --test src/components/forms/tests/booking-more.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fallback from '../../../data/centers.fallback.json' with { type: 'json' };
import {
  allowRepeat,
  closedText,
  closedWeekdays,
  dateText,
  forgetSubmit,
  kstNow,
  NO_SLOT_TEXT,
  rememberSubmit,
  scheduleErrors,
  slotFit,
  slotsFor,
  summaryEvent,
  summaryRows,
  weekdayOf,
} from '../../../lib/booking-more.ts';
import { spamCheck, toInquiryRow, type InquiryInput } from '../../../lib/booking.ts';

const hoursOf = (id: string) => (fallback as { id: string; hours?: string }[]).find((c) => c.id === id)?.hours ?? null;

test('쉬는 요일: 센터 정보의 운영 요일 글에서 읽는다(코드에 적어 두지 않음)', () => {
  assert.deepEqual(closedWeekdays(hoursOf('songdo')), [0, 1], '송도 일 · 월');
  assert.deepEqual(closedWeekdays(hoursOf('gimpo')), [0, 1], '김포한강 일 · 월');
  assert.deepEqual(closedWeekdays(hoursOf('sanbon')), [0, 1], '산본 일 · 월');
  assert.deepEqual(closedWeekdays(hoursOf('baegot')), [0], '시흥배곧 일');
  assert.deepEqual(closedWeekdays(hoursOf('cheongna')), [], '청라 매일 운영');
  // 글이 바뀌면 따라간다
  assert.deepEqual(closedWeekdays('월–금 운영'), [0, 6], '휴무 말이 없으면 운영 요일 밖');
  assert.deepEqual(closedWeekdays('화–토 운영 (일 · 월 휴무)'), [0, 1]);
  assert.equal(closedWeekdays(null), null, '없으면 막지 않음');
  assert.equal(closedWeekdays('[운영 시간]'), null, '읽을 수 없으면 막지 않음');
});

test('한국 시간: 기기 시간대와 상관없이 UTC+9', () => {
  assert.deepEqual(kstNow(Date.parse('2026-12-18T15:30:00Z')), { date: '2026-12-19', minutes: 30 });
  assert.deepEqual(kstNow(Date.parse('2026-12-18T05:00:00Z')), { date: '2026-12-18', minutes: 14 * 60 });
  assert.equal(weekdayOf('2026-12-20'), 0);
  assert.equal(weekdayOf('2026-12-19'), 6);
  assert.equal(weekdayOf('x'), null);
  assert.equal(dateText('2026-12-22'), '12월 22일(화)');
});

test('희망 시간: 평일 날짜에는 평일 시간만, 토요일에는 토요일 시간만, 일요일에는 없음', () => {
  const far = Date.parse('2026-12-01T00:00:00Z');
  assert.deepEqual(slotsFor('2026-12-22', far), ['평일 14:00–16:00', '평일 16:00–18:00', '평일 18:00–20:00']);
  assert.deepEqual(slotsFor('2026-12-19', far), ['토요일 오전', '토요일 오후']);
  assert.deepEqual(slotsFor('2026-12-20', far), []);
  assert.equal(slotFit('2026-12-22', '토요일 오전', far), 'day');
  assert.equal(slotFit('2026-12-19', '평일 14:00–16:00', far), 'day');
});

test('희망 시간: 오늘(한국 시간) 이미 시작한 시간대는 고를 수 없다', () => {
  // 2026-12-22(화) 한국 15:00
  const now = Date.parse('2026-12-22T06:00:00Z');
  assert.equal(slotFit('2026-12-22', '평일 14:00–16:00', now), 'past');
  assert.equal(slotFit('2026-12-22', '평일 16:00–18:00', now), 'ok');
  assert.equal(slotFit('2026-12-23', '평일 14:00–16:00', now), 'ok', '내일은 그대로');
  // 2026-12-19(토) 한국 12:30 — 오전 · 오후 모두 지남(정오 기준)
  const sat = Date.parse('2026-12-19T03:30:00Z');
  assert.deepEqual(slotsFor('2026-12-19', sat), []);
  // 2026-12-19(토) 한국 11:00 — 둘 다 남음
  assert.deepEqual(slotsFor('2026-12-19', Date.parse('2026-12-19T02:00:00Z')), ['토요일 오전', '토요일 오후']);
});

const songdo = { name: '송도센터', closed: closedWeekdays(hoursOf('songdo')) };
const cheongna = { name: '청라센터', closed: closedWeekdays(hoursOf('cheongna')) };
const baegot = { name: '시흥배곧센터', closed: closedWeekdays(hoursOf('baegot')) };
const NOW = Date.parse('2026-12-18T01:00:00Z'); // 2026-12-18(금) 한국 10:00

test('날짜 검사: 센터가 쉬는 요일은 막고, 쉬지 않는 센터에는 "상담 불가"를 내지 않는다', () => {
  const mon = { kind: 'test', preferred_date: '2026-12-21', preferred_time: '평일 14:00–16:00' };
  assert.deepEqual(scheduleErrors(mon, songdo, NOW), { preferred_date: '송도센터는 일 · 월요일 정기휴무입니다. 다른 날짜를 골라 주세요.' });
  assert.deepEqual(scheduleErrors(mon, baegot, NOW), {}, '배곧은 월요일 운영');
  assert.deepEqual(scheduleErrors(mon, cheongna, NOW), {});
  const sun = { kind: 'consult', preferred_date: '2026-12-20', preferred_time: '평일 14:00–16:00' };
  assert.equal(scheduleErrors(sun, baegot, NOW).preferred_date, '시흥배곧센터는 일요일 정기휴무입니다. 다른 날짜를 골라 주세요.');
  // 청라는 일요일에 쉬지 않음 — 휴무 안내 대신 "고를 시간이 없음"(일요일 시간대는 원장님 답을 기다림)
  assert.deepEqual(scheduleErrors(sun, cheongna, NOW), { preferred_time: NO_SLOT_TEXT });
  assert.equal(closedText('청라센터', [0]), '청라센터는 일요일 정기휴무입니다. 다른 날짜를 골라 주세요.');
});

test('날짜 검사: 요일과 맞지 않는 시간 · 지난 시간 · 지난 날짜(한국 시간) · 설명회는 보지 않음', () => {
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: '2026-12-22', preferred_time: '토요일 오전' }, songdo, NOW).preferred_time, '12월 22일(화)에는 고를 수 없는 시간입니다. 희망 시간을 다시 골라 주세요.');
  assert.deepEqual(scheduleErrors({ kind: 'test', preferred_date: '2026-12-19', preferred_time: '토요일 오전' }, songdo, NOW), {});
  const late = Date.parse('2026-12-18T12:00:00Z'); // 금 한국 21:00
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: '2026-12-18', preferred_time: '평일 14:00–16:00' }, songdo, late).preferred_time, NO_SLOT_TEXT);
  const mid = Date.parse('2026-12-18T07:30:00Z'); // 금 한국 16:30
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: '2026-12-18', preferred_time: '평일 16:00–18:00' }, songdo, mid).preferred_time, '오늘 이미 지난 시간입니다. 희망 시간을 다시 골라 주세요.');
  assert.deepEqual(scheduleErrors({ kind: 'test', preferred_date: '2026-12-18', preferred_time: '평일 18:00–20:00' }, songdo, mid), {});
  // 기기 날짜는 아직 17일이어도 한국은 18일
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: '2026-12-17', preferred_time: '평일 14:00–16:00' }, songdo, NOW).preferred_date, '오늘 이후 날짜를 선택해 주세요.');
  assert.deepEqual(scheduleErrors({ kind: 'event', preferred_date: '2026-12-21', preferred_time: '토요일 오전' }, songdo, NOW), {});
  assert.deepEqual(scheduleErrors({ kind: 'test', preferred_date: '2026-12-21', preferred_time: '' }, undefined, NOW), {}, '센터를 모르면 막지 않음');
});

const input: InquiryInput = {
  kind: 'test',
  event_id: '',
  center_id: 'songdo',
  subject: 'math',
  method: 'visit',
  preferred_date: '2026-12-22',
  preferred_time: '평일 16:00–18:00',
  student_name: '홍길동',
  school: '송도중',
  grade: '중1',
  parent_phone: '010-1234-5678',
  interests: [],
  interest_other: '',
  privacy_agreed: true,
};

test('다른 자녀: 학생 이름이 다르면 1분 제한을 넘기고, 같은 내용 · 기록 없음은 전처럼 막는다', () => {
  forgetSubmit();
  const first = toInquiryRow(input);
  assert.equal(allowRepeat(first), false, '이 화면에서 보낸 기록이 없으면 막는다(새로 고침)');
  rememberSubmit(first);
  assert.equal(allowRepeat(first), false, '같은 학생 · 같은 내용');
  const sibling = toInquiryRow({ ...input, student_name: '홍길순', school: '송도초', grade: '초5' });
  assert.equal(allowRepeat(sibling), true, '다른 자녀');
  // spamCheck 에 넘기는 값: 넘기면 lastSubmitAt=null → ok, 막으면 repeat
  const t = 100_000;
  assert.equal(spamCheck({ honeypot: '', loadedAt: 0, now: t, lastSubmitAt: allowRepeat(sibling) ? null : t - 10_000 }), 'ok');
  assert.equal(spamCheck({ honeypot: '', loadedAt: 0, now: t, lastSubmitAt: allowRepeat(first) ? null : t - 10_000 }), 'repeat');
  forgetSubmit();
});

test('접수 요약: 진단 테스트 · 상담은 희망 날짜 · 시간, 설명회는 일정 · 일시 · 장소', () => {
  assert.deepEqual(summaryRows(toInquiryRow(input), '송도센터'), [
    ['센터', '송도센터'],
    ['예약 종류', '진단 테스트'],
    ['학생 이름', '홍길동'],
    ['희망 날짜', '12월 22일(화)'],
    ['희망 시간', '평일 16:00–18:00'],
  ]);
  assert.equal(summaryRows(toInquiryRow({ ...input, kind: 'consult' }), '청라센터')[1][1], '상담');
  const ev = summaryEvent({ title: '겨울방학 설명회', event_at: '2027-01-09T05:00:00Z', ends_at: '2027-01-09T06:30:00Z', location: '송도센터 7층', kind: 'meeting' });
  const rows = summaryRows(toInquiryRow({ ...input, kind: 'event', event_id: 'e1' }), '송도센터', ev);
  assert.deepEqual(rows.map((r) => r[0]), ['센터', '예약 종류', '학생 이름', '일정', '일시', '장소']);
  assert.equal(rows[1][1], '간담회 참석');
  assert.equal(rows[3][1], '겨울방학 설명회');
  assert.match(rows[4][1].replace(/[\u00a0\u2060]/g, ' '), /1월 +9일 *\(토\) 14:00/);
  assert.equal(rows[5][1], '송도센터 7층');
});
