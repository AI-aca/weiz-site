/**
 * src/lib/booking-more.ts 단위 시험(운영 점검 Item 166 가) 1 · 2 · 4 · 5) — DB 없음.
 * 실행: node --test src/components/forms/tests/booking-more.test.ts
 */
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fallback from '../../../data/centers.fallback.json' with { type: 'json' };
import * as bookingMore from '../../../lib/booking-more.ts';
import { FAKE_HOURS_MON_CLOSED } from '../../../../verify/fake-data.mjs';
import {
  closedText,
  closedWeekdays,
  dateText,
  forgetSubmit,
  kstNow,
  bookingErrors,
  noSlotText,
  SIBLING_MAX_PER_MINUTE,
  SUNDAY_TEXT,
  RECENT_SUBMIT_KEY,
  rememberSubmit,
  endSend,
  heldSend,
  holdSame,
  SUBMIT_NOTICE,
  startSend,
  unknownText,
  SEND_MAX_MS,
  repeatBlock,
  fillWaitMs,
  scheduleErrors,
  slotFit,
  slotsFor,
  timeChoices,
  summaryEvent,
  summaryRows,
  weekdayOf,
} from '../../../lib/booking-more.ts';
import { kstToday, validateInquiry, type InquiryInput } from '../../../lib/booking.ts';
import { spamCheck, toInquiryRow } from '../../../lib/booking-submit.ts';

test('timeChoices(관리자 점검 1220 나-2 — 방문자 양식 · 관리자 직접 넣기가 같이 씀): 날짜 없음 → 모두, 토요일 → 토요일 시간, 평일 → 평일 시간, 정기 휴무 요일 · 일요일 → 없음', () => {
  const now = Date.parse('2026-12-20T00:00:00Z'); // 한국 시간 12월 20일(일) 오전 9시
  const open = { name: '송도센터', closed: [0] };
  assert.deepEqual(timeChoices('', open, now), ['평일 14:00–16:00', '평일 16:00–18:00', '평일 18:00–20:00', '토요일 오전', '토요일 오후']);
  assert.deepEqual(timeChoices('2026-12-26', open, now), ['토요일 오전', '토요일 오후'], '토요일(12월 26일)');
  assert.deepEqual(timeChoices('2026-12-28', open, now), ['평일 14:00–16:00', '평일 16:00–18:00', '평일 18:00–20:00'], '월요일');
  assert.deepEqual(timeChoices('2026-12-27', open, now), [], '일요일');
  assert.deepEqual(timeChoices('2026-12-30', { name: '송도센터', closed: [0, 3] }, now), [], '정기 휴무 수요일');
  assert.deepEqual(timeChoices('2026-12-30', undefined, now), ['평일 14:00–16:00', '평일 16:00–18:00', '평일 18:00–20:00'], '센터를 모르면 요일로만');
});

/** 가짜 자료: 일 · 월 정기휴무 센터 글(실제 다섯 센터는 일요일만 쉼 — 월요일 휴무 장면은 이 글로 만든다) */
const FAKE_MON_CLOSED = FAKE_HOURS_MON_CLOSED;
const hoursOf = (id: string) => (fallback as { id: string; hours?: string }[]).find((c) => c.id === id)?.hours ?? null;

test('쉬는 요일: 센터 정보의 운영 요일 글에서 읽는다(코드에 적어 두지 않음)', () => {
  // 다섯 센터 모두 월~토 운영 · 일요일만 정기휴무(원장님 확정 2026-12-19 — 12-01 에 옮긴 "일 · 월" · "매일 운영"은 틀린 값이었음)
  for (const id of ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']) assert.deepEqual(closedWeekdays(hoursOf(id)), [0], `${id} 일요일만`);
  // 월요일도 쉬는 · 매일 여는 센터 글(가짜 자료 — 운영 값에 기대지 않음)
  assert.deepEqual(closedWeekdays(FAKE_MON_CLOSED), [0, 1]);
  assert.deepEqual(closedWeekdays('매일 운영 (월–일)'), []);
  // 글이 바뀌면 따라간다
  assert.deepEqual(closedWeekdays('월–금 운영'), [0, 6], '휴무 말이 없으면 운영 요일 밖');
  assert.deepEqual(closedWeekdays('화–토 운영 (일 · 월 휴무)'), [0, 1]);
  assert.equal(closedWeekdays(null), null, '없으면 막지 않음');
  assert.equal(closedWeekdays('[운영 시간]'), null, '읽을 수 없으면 막지 않음');
});

test('쉬는 요일: "요일" · "평일" · "공휴일" 의 "일"자를 일요일로 읽지 않고, 못 알아보면 막지 않는다(독립 채점 #254 권고 1)', () => {
  assert.deepEqual(closedWeekdays('월요일 휴무'), [1]);
  assert.deepEqual(closedWeekdays('매주 일요일 · 월요일 휴무'), [0, 1]);
  assert.deepEqual(closedWeekdays('평일 운영'), [0, 6], '평일 = 월–금');
  assert.deepEqual(closedWeekdays('평일 · 토요일 운영'), [0]);
  assert.deepEqual(closedWeekdays('화–금 · 토 운영 (공휴일 휴무)'), [0, 1], '공휴일 휴무는 요일이 아님 — 운영 요일로');
  assert.deepEqual(closedWeekdays('화–토 운영 (일 · 월 · 공휴일 휴무)'), [0, 1]);
  assert.deepEqual(closedWeekdays('공휴일 및 일요일 휴무'), [0]);
  assert.deepEqual(closedWeekdays('화–토 운영, 일 · 월 휴무'), [0, 1], '괄호 없이 써도');
  assert.deepEqual(closedWeekdays('매일 운영 (공휴일 휴무)'), []);
  assert.equal(closedWeekdays('매월 첫째 월요일 휴무'), null, '못 알아보면 막지 않음');
  assert.equal(closedWeekdays('수업 있는 날 운영'), null);
  assert.equal(closedWeekdays('평일 14:00–22:00 운영'), null);
});

test('한국 시간: 기기 시간대와 상관없이 UTC+9', () => {
  // 뉴질랜드(UTC+13) 기기에서 한국 2026-12-18 22:00 — 기기 날짜는 19일이어도 한국 오늘은 18일(독립 채점 #254 권고 2)
  assert.equal(kstToday(Date.parse('2026-12-18T13:00:00Z')), '2026-12-18');
  assert.equal(kstToday(Date.parse('2026-12-18T15:00:00Z')), '2026-12-19');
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
const monClosed = { name: '가짜월휴무센터', closed: closedWeekdays(FAKE_MON_CLOSED) };
const cheongna = { name: '청라센터', closed: closedWeekdays(hoursOf('cheongna')) };
const baegot = { name: '시흥배곧센터', closed: closedWeekdays(hoursOf('baegot')) };
const NOW = Date.parse('2026-12-18T01:00:00Z'); // 2026-12-18(금) 한국 10:00

test('날짜 검사: 센터가 쉬는 요일은 막고, 쉬지 않는 센터에는 "상담 불가"를 내지 않는다', () => {
  const mon = { kind: 'test', preferred_date: '2026-12-21', preferred_time: '평일 14:00–16:00' };
  assert.deepEqual(scheduleErrors(mon, monClosed, NOW), { preferred_date: '가짜월휴무센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.' });
  assert.deepEqual(scheduleErrors(mon, songdo, NOW), {}, '송도는 월요일 운영');
  assert.deepEqual(scheduleErrors(mon, baegot, NOW), {}, '배곧은 월요일 운영');
  assert.deepEqual(scheduleErrors(mon, cheongna, NOW), {});
  const sun = { kind: 'consult', preferred_date: '2026-12-20', preferred_time: '평일 14:00–16:00' };
  assert.equal(scheduleErrors(sun, baegot, NOW).preferred_date, SUNDAY_TEXT, '일요일은 어느 센터나 같은 안내');
  assert.equal(scheduleErrors({ ...mon, preferred_date: '2026-12-21' }, { name: '시흥배곧센터', closed: [1] }, NOW).preferred_date, '시흥배곧센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.', '센터가 쉬는 다른 요일은 그대로');
  // 일요일은 다섯 센터 모두 온라인 예약을 받지 않음(원장님 2026-12-18) — 일요일은 "휴무" · "상담 불가"가 아니라 같은 일요일 안내
  assert.deepEqual(scheduleErrors(sun, cheongna, NOW), { preferred_date: SUNDAY_TEXT });
  assert.equal(SUNDAY_TEXT, '일요일은 온라인 예약을 받지 않습니다. 평일 · 토요일 날짜를 골라 주세요.');
  assert.doesNotMatch(SUNDAY_TEXT, /불가|휴무/);
  // 고른 날의 요일만 · 띄어 쓴 "정기 휴무"(통합 점검 2 4-1 · 4-2)
  assert.equal(closedText('송도센터', 3), '송도센터는 수요일 정기 휴무입니다. 다른 날짜를 골라 주세요.');
  assert.equal(closedText('청라센터', 1), '청라센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.');
});

test('날짜 검사: 요일과 맞지 않는 시간 · 지난 시간 · 지난 날짜(한국 시간) · 설명회는 보지 않음', () => {
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: '2026-12-22', preferred_time: '토요일 오전' }, songdo, NOW).preferred_time, '12월 22일(화)에는 고를 수 없는 시간입니다. 희망 시간을 다시 골라 주세요.');
  assert.deepEqual(scheduleErrors({ kind: 'test', preferred_date: '2026-12-19', preferred_time: '토요일 오전' }, songdo, NOW), {});
  const late = Date.parse('2026-12-18T12:00:00Z'); // 금 한국 21:00
  assert.deepEqual(scheduleErrors({ kind: 'test', preferred_date: '2026-12-18', preferred_time: '평일 14:00–16:00' }, songdo, late), { preferred_date: noSlotText('송도센터') });
  assert.equal(noSlotText('송도센터'), '이 날짜는 온라인으로 시간을 고를 수 없습니다. 송도센터로 전화해 주세요.');
  assert.deepEqual(scheduleErrors({ kind: 'test', preferred_date: '2026-12-18', preferred_time: '' }, songdo, late), { preferred_date: noSlotText('송도센터') }, '시간을 비워도 날짜 오류를 먼저');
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

test('보내기 오류: 날짜에 걸린 날(일요일 · 쉬는 날 · 고를 시간 없음)에는 "희망 시간을 선택해 주세요."를 내지 않는다(막음 1)', () => {
  const v = { ...input, center_id: 'cheongna', preferred_date: '2026-12-20', preferred_time: '' };
  const base = validateInquiry(v, '2026-12-18', ['cheongna', 'songdo']);
  assert.equal(base.preferred_time, '희망 시간을 선택해 주세요.', '형식 검사만이면 모순된 오류');
  const errors = bookingErrors(base, v, cheongna, NOW);
  assert.equal(errors.preferred_date, SUNDAY_TEXT);
  assert.equal(errors.preferred_time, undefined);
  // 고를 시간이 있는 날에 비워 두면 전처럼 "선택해 주세요"
  const wed = { ...v, preferred_date: '2026-12-23' };
  assert.equal(bookingErrors(validateInquiry(wed, '2026-12-18', ['cheongna']), wed, cheongna, NOW).preferred_time, '희망 시간을 선택해 주세요.');
});

/** 브라우저 저장소 흉내(같은 브라우저의 다른 화면 · 새로 연 화면이 같이 씀) */
function memStore() {
  const map = new Map<string, string>();
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}

test('1분 다시 보내기(방문자 점검 1220 가-1): 다른 화면 · 새로 연 화면에서도 같은 예약만 막고, 내용이 다른 예약(학생 이름 · 종류 · 일정 · 센터)은 바로 보낸다', () => {
  forgetSubmit();
  const store = memStore();
  const t = 1_000_000;
  const first = toInquiryRow(input);
  assert.equal(repeatBlock(first, t, store), null, '보낸 기록이 없으면 보낸다');
  rememberSubmit(first, t, store);
  forgetSubmit(); // 다른 화면 · 새로 연 화면(이 화면 메모리 없음, 저장소만 같음)
  assert.equal(repeatBlock(first, t + 10_000, store), 'same', '같은 예약 — 다른 화면에서도 막는다');
  assert.equal(repeatBlock(toInquiryRow({ ...input, parent_phone: '010-9999-8888', school: '다른중' }), t + 10_000, store), 'same', '연락처 · 학교만 다르면 같은 예약');
  assert.equal(repeatBlock(toInquiryRow({ ...input, student_name: ' 홍 길동 ' }), t + 10_000, store), 'same', '이름의 빈칸만 다르면 같은 예약');
  for (const [why, other] of [
    ['학생 이름', { student_name: '홍길순' }],
    ['예약 종류', { kind: 'consult' }],
    ['희망 날짜', { preferred_date: '2026-12-23' }],
    ['희망 시간', { preferred_time: '평일 14:00–16:00' }],
    ['센터', { center_id: 'cheongna' }],
  ] as const)
    assert.equal(repeatBlock(toInquiryRow({ ...input, ...other }), t + 10_000, store), null, `${why}가 다르면 다른 화면에서도 바로 보낸다`);
  const ev = (id: string) => toInquiryRow({ ...input, kind: 'event', event_id: id });
  rememberSubmit(ev('e1'), t + 20_000, store);
  assert.equal(repeatBlock(ev('e1'), t + 21_000, store), 'same', '같은 일정 참석');
  assert.equal(repeatBlock(ev('e2'), t + 21_000, store), null, '다른 일정 참석');
  assert.equal(repeatBlock(first, t + 60_000, store), null, '1분이 지나면 같은 예약도 보낸다');
  // 3초 안 누름은 남은 시간만 기다린다(fillWaitMs — 다시 누르게 하지 않음)
  assert.equal(fillWaitMs(t, t + 500), 2_500);
  assert.equal(fillWaitMs(t, t + 3_000), 0);
  assert.equal(fillWaitMs(t, t + 60_000), 0);
  assert.equal(fillWaitMs(t, t - 10_000), 3_000, '기기 시계가 거꾸로 가도 3초 넘게 기다리지 않음');
  // spamCheck 에 넘기는 값: 막으면 lastSubmitAt=지금 → repeat, 보내면 null → ok
  assert.equal(spamCheck({ honeypot: '', loadedAt: 0, now: t, lastSubmitAt: t }), 'repeat');
  // 저장소에는 비교용 해시와 시각만 — 이름 · 연락처 · 학교 글자는 없다
  const saved = store.map.get(RECENT_SUBMIT_KEY) ?? '';
  for (const pii of ['홍길동', '01012345678', '010-1234-5678', '송도중']) assert.ok(!saved.includes(pii), `저장소에 ${pii}`);
  assert.deepEqual(JSON.parse(saved).map((r: { at: number }) => Object.keys(r)), [['at', 'k'], ['at', 'k']]);
  forgetSubmit();
});

test('1분 다시 보내기: 번갈아 넣어도 앞서 보낸 내용은 막고, 1분 안 건수에 상한(독립 채점 #254 권고 4), 저장소가 막혀도 이 화면 기억으로', () => {
  for (const store of [memStore(), null]) {
    forgetSubmit();
    const t0 = 1_000_000;
    const row = (name: string) => toInquiryRow({ ...input, student_name: name });
    rememberSubmit(row('가'), t0, store);
    rememberSubmit(row('나'), t0 + 1_000, store);
    assert.equal(repeatBlock(row('가'), t0 + 2_000, store), 'same', 'A → B → A 는 막는다');
    assert.equal(SIBLING_MAX_PER_MINUTE, 4);
    rememberSubmit(row('다'), t0 + 3_000, store);
    assert.equal(repeatBlock(row('라'), t0 + 4_000, store), null, '1분 안 3건 — 4건째까지');
    rememberSubmit(row('라'), t0 + 4_000, store);
    assert.equal(repeatBlock(row('마'), t0 + 5_000, store), 'many', '1분 안 4건 — 상한');
    assert.equal(repeatBlock(row('마'), t0 + 61_000, store), null, '1분이 지나 앞 건이 빠지면 다시');
  }
  // 깨진 저장소 값은 없는 것으로, 막힌 저장소(읽기 · 쓰기가 예외)도 예외 없이 이 화면 기억으로
  const broken = { getItem: () => '{not json', setItem: () => {} };
  forgetSubmit();
  assert.equal(repeatBlock(toInquiryRow(input), 1, broken), null);
  const blocked = { getItem: (): string => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.doesNotThrow(() => rememberSubmit(toInquiryRow(input), 1, blocked));
  assert.equal(repeatBlock(toInquiryRow(input), 2, blocked), 'same');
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
  const blank = summaryRows(toInquiryRow({ ...input, kind: 'event', event_id: 'e1' }), '송도센터', { ...ev, location: '  ' });
  assert.deepEqual(blank.map((r) => r[0]), ['센터', '예약 종류', '학생 이름', '일정', '일시'], '장소가 비면 줄 없음');
});

test('접수 완료의 [오시는 길]: 진단 테스트 · 상담은 그 센터 지도, 설명회는 없음', () => {
  const at = (kind: string, center_id = 'songdo') => bookingMore.mapHref?.(toInquiryRow({ ...input, kind, center_id }));
  assert.equal(at('test'), '/songdo/#map');
  assert.equal(at('consult', 'cheongna'), '/cheongna/#map');
  assert.equal(at('event'), null);
});

test('보내는 중 · 결과를 모르는 예약: 같은 예약만 막고(다른 이름 · 연락처 · 일정은 보냄), 답이 오면 풀리고, 모르면 1분 동안 막는다 — 저장소에는 해시 · 시각만(PR 336 재채점 E1)', () => {
  const box = new Map<string, string>();
  const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
  const row = toInquiryRow({ kind: 'test', event_id: '', center_id: 'songdo', subject: 'math', method: '', preferred_date: '2026-12-30', preferred_time: '평일 14:00–16:00', student_name: '가짜학생', school: '가짜중', grade: '중1', parent_phone: '010-0000-0000', interests: [], interest_other: '', privacy_agreed: true });
  const t = 1_000_000;
  for (const s of [store, null]) {
    forgetSubmit();
    assert.equal(heldSend(row, t, s), null);
    const id = startSend(row, { name: '송도센터', phone: null }, t, s);
    assert.equal(heldSend(row, t + 5_000, s), 'sending');
    assert.equal(repeatBlock(row, t + 5_000, s), null, '아직 접수된 예약으로 세지 않음');
    assert.equal(heldSend({ ...row, student_name: '가짜동생' }, t + 5_000, s), null);
    assert.equal(heldSend({ ...row, parent_phone: '010-0000-0001' }, t + 5_000, s), null);
    assert.equal(heldSend({ ...row, preferred_date: '2026-12-31' }, t + 5_000, s), null);
    assert.equal(heldSend(row, t + SEND_MAX_MS, s), 'unknown', '보낸 화면이 사라짐');
    endSend(id, 'unknown', t + 10_000, s);
    assert.equal(heldSend(row, t + 60_000, s), 'unknown');
    assert.equal(heldSend(row, t + 70_000, s), null, '1분 뒤에는 보냄');
    const id2 = startSend(row, { name: '송도센터', phone: null }, t + 80_000, s);
    endSend(id2, 'done', t + 81_000, s);
    assert.equal(heldSend(row, t + 81_000, s), null);
  }
  startSend(row, { name: '송도센터', phone: null }, t, store);
  assert.doesNotMatch([...box.values()].join(), /가짜|0000-0000|01000000000|songdo|송도/, '이름 · 연락처 글자를 남기지 않음');
  // 다른 화면이 표시를 지우면 이 화면에서도 풀린다
  box.clear();
  assert.equal(heldSend(row, t + 1, store), null);
  forgetSubmit();
});

test('같은 예약을 다시 보내면 같은 번호(id) — 서버가 두 번째를 23505 로 거절하면 접수된 것으로 알린다(나쁜 통신 걷기 2026-12-26)', async () => {
  const { sendOnce } = bookingMore;
  assert.equal(typeof sendOnce, 'function', '예약 한 건을 같은 번호로 내보내는 sendOnce 가 있어야 함');
  const box = new Map<string, string>();
  const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
  const row = toInquiryRow({ ...input, kind: 'test' });
  const center = { name: '송도센터', phone: null };
  const ids: string[] = [];
  let answer: { error: { code?: string; message: string } | null; status: number } = { error: null, status: 201 };
  const client = { from: () => ({ insert: async (r: { id?: string }) => (ids.push(r.id ?? ''), answer) }) } as unknown as Parameters<typeof sendOnce>[0];
  const send = async (next: typeof answer, who = row, s: typeof store | null = store) => ((answer = next), sendOnce(client, who, center, s));
  const lost = { error: { message: 'fetch failed' }, status: 0 };
  const dup = { error: { code: '23505', message: 'duplicate key' }, status: 409 };
  const full = { error: { code: '42501', message: '정원' }, status: 403 };
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  try {
    for (const s of [store, null]) {
      forgetSubmit();
      box.clear();
      ids.length = 0;
      assert.equal((await send(lost, row, s)).unknown, true);
      mock.timers.setTime(Date.now() + 61_000);
      assert.equal(heldSend(row, Date.now(), s), null, '1분 뒤에는 다시 보낼 수 있음');
      const refused = await send(full, row, s);
      assert.deepEqual([refused.ok, refused.unknown], [false, true], '앞서 보낸 것이 접수돼 있을 수 있으므로 거절돼도 모름');
      mock.timers.setTime(Date.now() + 61_000);
      assert.equal((await send(dup, row, s)).ok, true);
      assert.equal(new Set(ids).size, 1, '세 번 모두 같은 번호');
      assert.match(ids[0], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      // 접수된 뒤 · 다른 예약은 새 번호
      await send({ error: null, status: 201 }, row, s);
      await send(full, { ...row, student_name: '가짜동생' }, s);
      assert.equal(new Set(ids).size, 3);
      // 서버가 받지 않은 것이 확실하면 막지 않고 거절 까닭도 그대로 돌려준다
      const again = { ...row, student_name: '가짜동생' };
      assert.equal(heldSend(again, Date.now(), s), null);
      assert.equal((await send(full, again, s)).unknown, undefined);
      assert.equal(new Set(ids).size, 3, '받지 않은 예약도 같은 번호를 이어 씀');
    }
    // 하루가 지나면 번호를 잊는다
    await send(lost);
    const old = ids.at(-1);
    mock.timers.setTime(Date.now() + 24 * 60 * 60_000 + 1);
    await send(lost);
    assert.notEqual(ids.at(-1), old);
  } finally {
    mock.timers.reset();
    forgetSubmit();
  }
});

test('답을 잃은 뒤 내용을 고쳐 다시 보냄: 앞 예약이 이미 접수돼 있으면 고친 내용이 가지 않았다고 알린다 · 고치지 않았거나 이번 것이 접수됐으면 알리지 않는다(PR 407 채점)', async () => {
  const { sendOnce } = bookingMore;
  assert.equal(typeof sendOnce, 'function');
  const test1 = toInquiryRow({ ...input, kind: 'test', subject: 'math', interests: [], interest_other: '' });
  const consult = toInquiryRow({ ...input, kind: 'consult', method: 'visit' });
  const edits = [
    [test1, { subject: 'science' }],
    [test1, { grade: '중2' }],
    [test1, { school: '[가짜]나래중' }],
    [test1, { message: '관심 분야: 수학 교과' }],
    [consult, { method: 'phone' }],
  ] as [typeof test1, Partial<typeof test1>][];
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  try {
    for (const blocked of [false, true])
      for (const [row, change] of edits) {
        const box = new Map<string, string>();
        const store = blocked ? null : { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
        const rows = new Map<string, unknown>();
        let mode = 'lost';
        const insert = async (r: { id: string }) => {
          if (mode === 'cut') return { error: { message: 'fetch failed' }, status: 0 };
          if (rows.has(r.id)) return { error: { code: '23505', message: 'duplicate key' }, status: 409 };
          rows.set(r.id, r);
          return mode === 'lost' ? { error: { message: 'fetch failed' }, status: 0 } : { error: null, status: 201 };
        };
        const client = { from: () => ({ insert }) } as unknown as Parameters<typeof sendOnce>[0];
        const send = async (how: string, who = row) => {
          mode = how;
          mock.timers.setTime(Date.now() + 61_000);
          const out = await sendOnce(client, who, { name: '송도센터', phone: null }, store);
          return [out.ok, (out as { edited?: boolean }).edited === true];
        };
        const what = `${JSON.stringify(change)}${blocked ? ' 저장소 막힘' : ''}`;
        forgetSubmit();
        await send('lost');
        assert.doesNotMatch([...box.values()].join(), /홍길동|송도중|나래중|01012345678|수학|science|phone/, '견줄 값은 해시만');
        assert.deepEqual(await send('ok', { ...row, ...change }), [true, true], `고친 내용이 가지 않음: ${what}`);
        assert.equal(rows.size, 1, '두 번 접수 0');
        // 고치지 않고 다시 보냄
        forgetSubmit();
        box.clear();
        rows.clear();
        await send('lost');
        assert.deepEqual(await send('ok'), [true, false], `고친 것 없음: ${what}`);
        // 앞 것이 서버에 닿지 않았으면 고친 내용이 그대로 접수된다
        forgetSubmit();
        box.clear();
        rows.clear();
        await send('cut');
        assert.deepEqual(await send('ok', { ...row, ...change }), [true, false], `고친 내용이 접수됨: ${what}`);
        assert.equal(rows.size, 1);
      }
  } finally {
    mock.timers.reset();
    forgetSubmit();
  }
});

test('고친 내용이 접수됐을 수 있으면 "가지 않았다"고 하지 않는다: 거절된 내용은 세지 않고, 어느 것이 접수됐는지 모르면 maybe(PR 407 재채점)', async () => {
  const { sendOnce } = bookingMore;
  const A = toInquiryRow({ ...input, kind: 'test', subject: 'math', interests: [], interest_other: '' });
  const B: typeof A = { ...A, subject: 'science' };
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  // [보낸 차례(내용 · 서버가 한 일)], 마지막 답의 edited, 접수된 내용
  const ways = [
    ['거절 → 고친 것 접수됐는데 답 잃음 → 다시', [[A, 'reject'], [B, 'lost'], [B, 'ok']], undefined, B],
    ['거절 두 번 → 고친 것 접수됐는데 답 잃음 → 다시', [[A, 'reject'], [A, 'reject'], [B, 'lost'], [B, 'ok']], undefined, B],
    ['거절 → 되돌려 보냄', [[A, 'reject'], [B, 'lost'], [A, 'ok']], true, B],
    ['닿지 않음 → 고친 것 접수됐는데 답 잃음 → 다시', [[A, 'cut'], [B, 'lost'], [B, 'ok']], 'maybe', B],
    ['답 잃음 → 고친 것 닿지 않음 → 다시', [[A, 'lost'], [B, 'cut'], [B, 'ok']], 'maybe', A],
    ['답 잃음 → 고친 것 거절 → 다시', [[A, 'lost'], [B, 'reject'], [B, 'ok']], true, A],
    ['답 잃음 → 같은 내용 거절 → 고쳐 보냄', [[A, 'lost'], [A, 'reject'], [B, 'ok']], true, A],
  ] as const;
  try {
    for (const blocked of [false, true])
      for (const [name, steps, edited, landed] of ways) {
        const box = new Map<string, string>();
        const store = blocked ? null : { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
        const rows = new Map<string, { id: string; subject?: unknown }>();
        let mode = '';
        const insert = async (r: { id: string }) => {
          if (mode === 'cut') return { error: { message: 'fetch failed' }, status: 0 };
          if (mode === 'reject') return { error: { code: '42501', message: '거절' }, status: 403 };
          if (rows.has(r.id)) return { error: { code: '23505', message: 'duplicate key' }, status: 409 };
          rows.set(r.id, r);
          return mode === 'lost' ? { error: { message: 'fetch failed' }, status: 0 } : { error: null, status: 201 };
        };
        const client = { from: () => ({ insert }) } as unknown as Parameters<typeof sendOnce>[0];
        forgetSubmit();
        let out: Awaited<ReturnType<typeof sendOnce>> | undefined;
        for (const [row, how] of steps) {
          mode = how;
          mock.timers.setTime(Date.now() + 61_000);
          out = await sendOnce(client, row, { name: '송도센터', phone: null }, store);
        }
        const what = `${name}${blocked ? ' 저장소 막힘' : ''}`;
        assert.deepEqual([out?.ok, out?.edited], [true, edited], what);
        assert.deepEqual([...rows.values()].map((r) => r.subject), [landed.subject], `${what}: 접수된 내용`);
      }
  } finally {
    mock.timers.reset();
    forgetSubmit();
  }
});

test('접수됐는지 모를 때의 말: "다시 시도"가 아니라 센터 전화 확인', () => {
  assert.equal(bookingMore.editedText?.({ name: '송도센터', phone: '032-000-0000' }), '고친 내용은 송도센터(032-000-0000)로 전화해 알려 주세요.');
  assert.equal(bookingMore.editedText({ name: '송도센터', phone: '032-000-0000', maybe: true }), '고친 내용이 있으면 송도센터(032-000-0000)로 전화해 확인해 주세요.');
  assert.equal(unknownText({ name: '송도센터', phone: '032-000-0000' }), '예약이 접수됐는지 확인하지 못했습니다. 다시 보내기 전에 송도센터(032-000-0000)로 전화해 확인해 주세요.');
  assert.equal(unknownText({ name: '', phone: null }), '예약이 접수됐는지 확인하지 못했습니다. 다시 보내기 전에 센터로 전화해 확인해 주세요.');
});

test('확인하는 중에 화면이 1분 넘게 멈췄다 되살아나면(뒤로 가기 캐시 · 잠든 탭) "접수되지 않았습니다"가 아니라 "확인하지 못했습니다"(PR 338 채점 6절)', () => {
  const box = new Map<string, string>();
  const store = { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => void box.set(k, v) };
  const row = toInquiryRow({ kind: 'test', center_id: 'songdo', student_name: '가짜학생', school: '가짜중', grade: '중1', parent_phone: '010-0000-0000', preferred_date: '2026-12-30', preferred_time: '평일 14:00–16:00', subject: 'math', interests: [], interest_other: '', privacy_agreed: true } as unknown as InquiryInput);
  const center = { name: '송도센터', phone: null };
  const part = () => ({ textContent: '', hidden: true, replaceChildren(...p: string[]) { this.textContent = p.join(''); }, scrollIntoView() {} });
  const setup = () => {
    const parts: Record<string, ReturnType<typeof part>> = { '[data-form-notice]': part(), '[data-submit-reason]': part(), '[data-submit-generic]': part(), '[data-submit-error]': part() };
    return { parts, form: { isConnected: true, querySelector: (s: string) => parts[s] ?? null } as unknown as HTMLFormElement };
  };
  const doc = globalThis.document;
  globalThis.document = { querySelector: () => null } as unknown as Document;
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  try {
    for (const [slept, result, notice, reason] of [
      [61_000, null, '', unknownText(center)],
      [61_000, 'ok', SUBMIT_NOTICE.earlierOk, ''],
      [0, 'fail', SUBMIT_NOTICE.earlierFail, ''],
    ] as const) {
      forgetSubmit();
      box.clear();
      const id = startSend(row, center, Date.now(), store);
      const { form, parts } = setup();
      assert.equal(holdSame(form, row, center, store), 'sending');
      assert.equal(parts['[data-form-notice]'].textContent, SUBMIT_NOTICE.checking);
      mock.timers.setTime(Date.now() + slept);
      if (result === 'ok') rememberSubmit(row, Date.now(), store);
      if (result) endSend(id, 'done', Date.now(), store);
      mock.timers.tick(600);
      assert.equal(parts['[data-form-notice]'].textContent, notice, `멈춤 ${slept} · ${result}`);
      assert.equal(parts['[data-submit-reason]'].textContent, reason, `멈춤 ${slept} · ${result}`);
    }
  } finally {
    mock.timers.reset();
    forgetSubmit();
    globalThis.document = doc;
  }
});
