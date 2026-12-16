/**
 * 메모 규칙 읽기(memo-parse.ts) 시험 — 표기 변형 · 함정 · 반 나누기 · 소식지 일정 줄 · 설명회 · AI 값 맞대기.
 * 실제 메모 꼴(여러 줄 · 빈 메모 · 값 두 번 · 날짜 꼴 여러 가지 · 준비물 · 연락처)도 덮는다.
 * 시험 자료는 모두 이 파일에서 지은 [가짜] 메모다(실재 사람 · 다른 학원 자료 없음).
 * 기준 날짜는 2026-12-09 로 고정한다(오늘 날짜에 흔들리지 않게).
 * 모든 시험의 메모는 마지막 시험에서 다시 읽어 "읽은 값 가운데 메모에 없는 글자 0"(quote = 메모의 그 자리, quote 만으로 다시 읽어 같은 값)을 기계로 확인한다.
 * 실행: node --test src/lib/admin/__tests__/memo-parse.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLAIM_TEXT,
  GUESS_TEXT,
  MEMO_TEXT,
  UNREAD_TEXT,
  checkClaim,
  checkClassClaims,
  classRowOf,
  dateText,
  groundingProblems,
  readClasses,
  readEvent,
  readMemo,
  readSchedule,
  shadowOf,
  type Found,
  type MemoRead,
} from '../memo-parse.ts';
import { validateClassOpen } from '../../post-template.ts';
import { formatKoDate } from '../../tone.ts';

const BASE = '2026-12-09';
const O = { base: BASE };
/** 이 파일에서 읽은 모든 메모(마지막 시험에서 근거 검사) */
const ALL = new Set<string>();

function rd(memo: string): MemoRead {
  ALL.add(memo);
  const r = readMemo(memo, O);
  assert.deepEqual(groundingProblems(r, BASE), [], `근거 없는 값: ${memo}`);
  return r;
}
const daysOf = (m: string) => rd(m).days.map((f) => f.value.join(''));
const timesOf = (m: string) => rd(m).times.map((f) => `${f.value.start}${f.value.end ? `~${f.value.end}` : ''}${f.guess.length ? `(${f.guess.join(',')})` : ''}`);
const gradesOf = (m: string) => rd(m).grades.map((f) => `${f.value}${f.guess.length ? `(${f.guess.join(',')})` : ''}`);
const datesOf = (m: string) => rd(m).dates.map((f) => `${f.value.start}${f.value.end ? `~${f.value.end}` : ''}${f.guess.length ? `(${f.guess.join(',')})` : ''}`);
const subjectsOf = (m: string) => rd(m).subjects.map((f) => `${f.value}:${f.quote}`);

// ── 요일 ─────────────────────────────────────────────

const DAY_CASES: [string, string[]][] = [
  ['화목', ['화목']],
  ['화,목', ['화목']],
  ['화, 목', ['화목']],
  ['화/목', ['화목']],
  ['화·목', ['화목']],
  ['화 · 목', ['화목']],
  ['화요일 목요일', ['화목']],
  ['화요일, 목요일', ['화목']],
  ['화요일과 목요일', ['화목']],
  ['화요일 및 목요일', ['화목']],
  ['매주 화목 수업', ['화목']],
  ['매주화목', ['화목']],
  ['월수금', ['월수금']],
  ['월,수,금반', ['월수금']],
  ['월~금', ['월화수목금']],
  ['월요일~금요일', ['월화수목금']],
  ['주말', ['토일']],
  ['주말반', ['토일']],
  ['평일 저녁', ['월화수목금']],
  ['주중 5시', ['월화수목금']],
  ['수 목 금 3시', ['수목금']],
  ['토요일', ['토']],
  ['토요일반', ['토']],
  ['일요일에', ['일']],
  ['화목반', ['화목']],
  ['토일', ['토일']],
  ['화 5시', ['화']],
  ['토 오전 10시', ['토']],
  ['(화) 5시', ['화']],
  ['화목 5시~7시', ['화목']],
  ['화목：５시', ['화목']],
];

test('요일: 표기 변형', () => {
  for (const [m, want] of DAY_CASES) assert.deepEqual(daysOf(m), want, m);
});

const NOT_DAY = [
  '수학', // 수
  '화학 실험', // 화
  '목표 점수', // 목
  '금액 안내', // 금
  '토론 수업', // 토
  '일정 안내', // 일
  '월 4회 수업', // 월(달마다)
  '월 수업료', // 월
  '금일 안내', // 금일(오늘)
  '수목원 견학', // 수목
  '3월 2일', // 월 · 일
  '심화학습', // 화
  '일 년 과정',
  '수 많은',
  '주 2회 수업, 1회 90분',
  '수업료 월 32만원',
];

test('요일: 요일이 아닌 글자(수학 · 화학 · 월 4회 · 금일 · 3월 2일)', () => {
  for (const m of NOT_DAY) assert.deepEqual(daysOf(m), [], m);
});

// ── 시간 ─────────────────────────────────────────────

const TIME_CASES: [string, string[]][] = [
  ['5시~7시', ['17:00~19:00(pm)']],
  ['5시-7시', ['17:00~19:00(pm)']],
  ['5시 ~ 7시', ['17:00~19:00(pm)']],
  ['5~7시', ['17:00~19:00(pm)']],
  ['5시~7', ['17:00~19:00(pm)']],
  ['5시부터 7시까지', ['17:00~19:00(pm)']],
  ['17:00-19:00', ['17:00~19:00']],
  ['17:00~19:00', ['17:00~19:00']],
  ['１７：００～１９：００', ['17:00~19:00']],
  ['17시~19시', ['17:00~19:00']],
  ['오후 5시 반', ['17:30']],
  ['오후 5시반', ['17:30']],
  ['오후 5시 30분', ['17:30']],
  ['5시 30분', ['17:30(pm)']],
  ['5:30', ['17:30(pm)']],
  ['저녁 5~7', ['17:00~19:00']],
  ['저녁 6시~8시', ['18:00~20:00']],
  ['오전 10시~12시', ['10:00~12:00']],
  ['오전 11시~1시', ['11:00~13:00(pm)']],
  ['오전 10시~오후 1시', ['10:00~13:00']],
  ['10시~12시', ['10:00~12:00']],
  ['9시~11시', ['21:00~23:00(pm)']],
  ['9시~12시', ['09:00~12:00(am)']],
  ['8시~10시', ['20:00~22:00(pm)']],
  ['초5 수학 화목 4:30~6:00', ['16:30~18:00(pm)']],
  ['오후 2시~4시 30분', ['14:00~16:30']],
  ['목요일 7시반~9시반', ['19:30~21:30(pm)']],
  ['토,일 오전 10시~오후 1시', ['10:00~13:00']],
  ['8~10시', ['20:00~22:00(pm)']],
  ['2시 반 수업', ['14:30(pm)']],
  ['11시~1시', ['11:00~13:00(pm)']],
  ['12시~2시', ['12:00~14:00(pm)']],
  ['09:00~12:00', ['09:00~12:00']],
  ['밤 9시', ['21:00']],
  ['낮 2시', ['14:00']],
  ['5시쯤', ['17:00(pm,approx)']],
  ['10시 반부터', ['10:30']],
  ['7시~5시', ['19:00(pm)']],
];

test('시간: 표기 변형 · 오후 짐작 · 오전 바꿈', () => {
  for (const [m, want] of TIME_CASES) assert.deepEqual(timesOf(m), want, m);
});

const NOT_TIME = [
  '3시간 수업',
  '1시간 30분',
  '1~2시간',
  '3-4명',
  '010-1234-5678',
  '02-123-4567',
  '교육비 350,000원',
  '3층 302호',
  '정원 20명',
  '1:1 수업',
  '2시즌',
  '5~7명',
  '90분 수업',
  '20% 할인',
  '주 2회 수업, 1회 90분',
  '연락 032-123-4567 원장',
];

test('시간: 시각이 아닌 숫자(시간 길이 · 전화 · 금액 · 방 번호 · 인원)', () => {
  for (const m of NOT_TIME) assert.deepEqual(timesOf(m), [], m);
});

// ── 학년 ─────────────────────────────────────────────

const GRADE_CASES: [string, string[]][] = [
  ['중1', ['중1']],
  ['중 1', ['중1']],
  ['중학교 1학년', ['중1']],
  ['중학 1학년', ['중1']],
  ['중등 1학년', ['중1']],
  ['중1~2', ['중1~중2']],
  ['중1-2', ['중1~중2']],
  ['중1~중2', ['중1~중2']],
  ['중1,2', ['중1~중2']],
  ['중1·2학년', ['중1~중2']],
  ['초등 5,6학년', ['초5~초6']],
  ['초등학교 5학년', ['초5']],
  ['초5~6', ['초5~초6']],
  ['초 5·6학년', ['초5~초6']],
  ['초6~중1', ['초6~중1']],
  ['중3~고1', ['중3~고1']],
  ['고1', ['고1']],
  ['고등 2학년', ['고2']],
  ['고교 1학년', ['고1']],
  ['예비 중1', ['중1(prep)']],
  ['예비중1', ['중1(prep)']],
  ['중1~3', ['중1~중3']],
  ['중1반', ['중1']],
];

test('학년: 표기 변형 · 범위 · 예비', () => {
  for (const [m, want] of GRADE_CASES) assert.deepEqual(gradesOf(m), want, m);
});

test('학년: 읽지 않는 것(떨어진 학년 · 거꾸로 · 없는 학년 · 초중고 없음 · 집중 · 재고)', () => {
  const cases: [string, string][] = [
    ['중1, 3', 'gapGrade'],
    ['중2~1', 'badGrade'],
    ['중4', 'badGrade'],
    ['초7', 'badGrade'],
    ['1학년', 'noLevel'],
  ];
  for (const [m, reason] of cases) {
    const r = rd(m);
    assert.deepEqual(r.grades, [], m);
    assert.deepEqual(
      r.unread.map((u) => u.reason),
      [reason],
      m,
    );
  }
  for (const m of ['집중1시간', '재고3', '중간고사', '중학생', '수업 중 3시에']) assert.deepEqual(gradesOf(m), [], m);
});

// ── 날짜 ─────────────────────────────────────────────

const DATE_CASES: [string, string[]][] = [
  ['3월 2일', ['2027-03-02(year)']],
  ['3월2일', ['2027-03-02(year)']],
  ['3/2', ['2027-03-02(year)']],
  ['3.2', ['2027-03-02(year)']],
  ['3.2.', ['2027-03-02(year)']],
  ['2027-03-02', ['2027-03-02']],
  ['2027.3.2', ['2027-03-02']],
  ['2027/03/02', ['2027-03-02']],
  ['2027년 3월 2일', ['2027-03-02']],
  ['3/2쯤', ['2027-03-02(year,approx)']],
  ['3월 2일경', ['2027-03-02(year,approx)']],
  ['3월 2일(화)', ['2027-03-02(year)']],
  ['3월 2일(수)', ['2027-03-02(year,weekday)']],
  ['3/2 화요일 개강', ['2027-03-02(year)']],
  ['12월 9일', ['2026-12-09(year)']],
  ['12월 8일', ['2027-12-08(year)']],
  ['1/16', ['2027-01-16(year)']],
  ['12/28~1/3', ['2026-12-28~2027-01-03(year)']],
  ['3월 2일~5일', ['2027-03-02~2027-03-05(year)']],
  ['3/25-3/27', ['2027-03-25~2027-03-27(year)']],
  ['2/29', ['2028-02-29(year)']],
  ['３월 ２일', ['2027-03-02(year)']],
  ['3월 2일부터 화목', ['2027-03-02(year)']],
  ['1월 3일부터 2월 28일까지 겨울방학 특강', ['2027-01-03~2027-02-28(year)']],
  ['11/30(월) 마감', ['2027-11-30(year,weekday)']],
  ['개강 2027.3.2(화)', ['2027-03-02']],
];

test('날짜: 표기 변형 · 연도 짐작(기준 2026-12-09) · 쯤 · 요일 맞대기 · 범위', () => {
  for (const [m, want] of DATE_CASES) assert.deepEqual(datesOf(m), want, m);
});

test('날짜: 상대 날짜는 읽지 않는다(다음 주 화요일 · 내일 · 다음 달 · 이번 주말)', () => {
  for (const m of ['다음 주 화요일', '다음주 화요일 상담', '담주 수요일', '이번 주말', '다음 달', '내일 3시', '오는 금요일']) {
    const r = rd(m);
    assert.deepEqual(r.dates, [], m);
    assert.deepEqual(r.days, [], m);
    assert.ok(
      r.unread.some((u) => u.reason === 'relative'),
      m,
    );
  }
  // 상대 날짜 옆 시각은 시각으로 읽는다(날짜는 비움)
  assert.deepEqual(timesOf('내일 3시'), ['15:00(pm)']);
});

const NOT_DATE = [
  '010-1234-5678',
  '010.1234.5678',
  '3층 302호',
  '평균 3.5',
  '3.5점',
  '4.5시간',
  '1/2 할인',
  '교육비 350,000원',
  '3.5만원',
  '2/3명',
  'v1.2',
  '1.2.3',
  '13/2',
  '3/32',
  '20% 할인',
];

test('날짜: 날짜가 아닌 숫자(전화 · 방 번호 · 소수 · 금액 · 분수 · 판 번호)', () => {
  for (const m of NOT_DATE) assert.deepEqual(datesOf(m), [], m);
});

test('날짜: 없는 날짜 · 날 없는 달은 비우고 이유를 남긴다', () => {
  const a = rd('2월 30일 개강');
  assert.deepEqual(a.dates, []);
  assert.deepEqual(
    a.unread.map((u) => [u.quote, u.reason]),
    [['2월 30일', 'badDate']],
  );
  const b = rd('3월 초 개강');
  assert.deepEqual(b.dates, []);
  assert.deepEqual(
    b.unread.map((u) => [u.quote, u.reason]),
    [['3월 초', 'noDay']],
  );
  assert.deepEqual(
    rd('3월 개강').unread.map((u) => u.reason),
    ['noDay'],
  );
});

// ── 과목 ─────────────────────────────────────────────

test('과목: 수학 · 과학(물리 · 화학 · 생명과학 → 과학), 다른 과목은 이유', () => {
  assert.deepEqual(subjectsOf('심화수학'), ['수학:수학']);
  assert.deepEqual(subjectsOf('과학반'), ['과학:과학']);
  assert.deepEqual(subjectsOf('화학 실험반'), ['과학:화학']);
  assert.deepEqual(subjectsOf('생명과학'), ['과학:생명과학']);
  assert.deepEqual(subjectsOf('물리반'), ['과학:물리']);
  assert.deepEqual(subjectsOf('심화학습'), []);
  assert.deepEqual(subjectsOf('과학고 대비'), []);
  assert.deepEqual(subjectsOf('수학여행'), []);
  const r = rd('영어 중1 화목');
  assert.deepEqual(r.subjects, []);
  assert.deepEqual(
    r.unread.map((u) => [u.quote, u.reason]),
    [['영어', 'otherSubject']],
  );
  assert.deepEqual(
    rd('중등영어반').unread.map((u) => u.reason),
    ['otherSubject'],
  );
});

// ── 장소 · 대상 · 정원 ───────────────────────────────

test('장소 · 대상 · 정원', () => {
  const r = rd('[가짜] 3층 302호 강의실에서 중1~2 학부모 대상, 정원 20명');
  assert.deepEqual(
    r.places.map((f) => f.value),
    ['3층 302호 강의실'],
  );
  assert.deepEqual(
    r.targets.map((f) => f.value),
    ['중1~2 학부모 대상'],
  );
  assert.deepEqual(
    r.capacities.map((f) => f.value),
    ['20'],
  );
  assert.deepEqual(r.dates, []);
  assert.deepEqual(r.times, []);
  const l = rd('장소: 본관 세미나실\n대상: 재원생 학부모');
  assert.deepEqual(
    l.places.map((f) => f.value),
    ['본관 세미나실'],
  );
  assert.deepEqual(
    l.targets.map((f) => f.value),
    ['재원생 학부모'],
  );
  assert.deepEqual(
    rd('302호').places.map((f) => f.value),
    ['302호'],
  );
  // "학생" 혼자는 대상으로 읽지 않는다(학생 이름은 적지 마세요 같은 말)
  assert.deepEqual(rd('학생 이름은 적지 않습니다').targets, []);
});

// ── 반 나누기(계획서 1-11 M1~M7) ─────────────────────

function classes(memo: string) {
  ALL.add(memo);
  return readClasses(memo, O);
}
const guessesOf = (c: Record<string, unknown>) =>
  Object.entries(c)
    .filter(([, v]) => v && typeof v === 'object' && 'guess' in v && (v as Found<unknown>).guess.length)
    .map(([k, v]) => `${k}:${(v as Found<unknown>).guess.join(',')}`)
    .sort();

test('M1 깔끔한 메모: 칸 6개 모두, 짐작은 연도 · 오후', () => {
  const r = classes('3월 2일 개강 중1 심화수학 화목 5시~7시');
  assert.equal(r.classes.length, 1);
  const c = r.classes[0];
  assert.deepEqual(classRowOf(c), {
    name: '중1 심화수학',
    subject: '수학',
    grade: '중1',
    days: ['화', '목'],
    start_time: '17:00',
    end_time: '19:00',
    start_date: '2027-03-02',
    desc: '',
  });
  assert.deepEqual(guessesOf(c as never), ['end_time:pm', 'start_date:year', 'start_time:pm']);
  assert.equal(c.days?.quote, '화목');
  assert.equal(c.start_time?.quote, '5시~7시');
  // 반 칸 검증(post-template)도 통과하는 모양
  const v = validateClassOpen({ classes: [classRowOf(c)] });
  assert.ok(v.kind === 'class_open' && v.ok, JSON.stringify(v));
});

test('M2 엉성한 메모: "쯤" → 날짜 짐작, "저녁" → 오후(짐작 아님)', () => {
  const r = classes('중1 수학 심화반 화,목 저녁 5~7 / 개강 3/2쯤');
  assert.equal(r.classes.length, 1);
  const c = r.classes[0];
  assert.deepEqual(classRowOf(c), {
    name: '중1 수학 심화반',
    subject: '수학',
    grade: '중1',
    days: ['화', '목'],
    start_time: '17:00',
    end_time: '19:00',
    start_date: '2027-03-02',
    desc: '',
  });
  assert.deepEqual(guessesOf(c as never), ['start_date:year,approx']);
});

test('M3 반 3개 한 덩어리(줄바꿈 없음) → 3반, 뒤에 한 번 적힌 개강일은 마지막 반에만', () => {
  const r = classes('중1 심화수학 화목 5시~7시, 중2 과학반 월수 6시~8시, 초6 사고력수학 토 10시~12시 3월 2일 개강');
  assert.deepEqual(r.classes.map(classRowOf), [
    { name: '중1 심화수학', subject: '수학', grade: '중1', days: ['화', '목'], start_time: '17:00', end_time: '19:00', start_date: '', desc: '' },
    { name: '중2 과학반', subject: '과학', grade: '중2', days: ['월', '수'], start_time: '18:00', end_time: '20:00', start_date: '', desc: '' },
    { name: '초6 사고력수학', subject: '수학', grade: '초6', days: ['토'], start_time: '10:00', end_time: '12:00', start_date: '2027-03-02', desc: '' },
  ]);
});

test('M3-2 앞에 한 번 적힌 개강일은 모든 반에 "함께 넣음" 짐작', () => {
  const r = classes('3월 2일 개강\n중1 심화수학 화목 5시~7시\n중2 과학반 월수 6시~8시');
  assert.equal(r.classes.length, 2);
  for (const c of r.classes) {
    assert.equal(c.start_date?.value, '2027-03-02');
    assert.deepEqual(c.start_date?.guess, ['year', 'shared']);
  }
  assert.deepEqual(
    r.classes.map((c) => c.name?.value),
    ['중1 심화수학', '중2 과학반'],
  );
});

test('M3-3 반 이름 없이 학년으로 나누기 · 줄마다 한 반', () => {
  const r = classes('중1 수학 화목 5시\n중2 수학 월수 6시\n고1 과학 토 오전 10시~12시');
  assert.deepEqual(
    r.classes.map((c) => [c.grade?.value, c.subject?.value, c.days?.value.join(''), c.start_time?.value, c.end_time?.value ?? '']),
    [
      ['중1', '수학', '화목', '17:00', ''],
      ['중2', '수학', '월수', '18:00', ''],
      ['고1', '과학', '토', '10:00', '12:00'],
    ],
  );
  assert.ok(r.classes.every((c) => !c.name));
});

test('M4 값 1개만: 나머지 빈칸, 지어낸 값 0', () => {
  const r = classes('중2 과학반');
  assert.deepEqual(classRowOf(r.classes[0]), { name: '중2 과학반', subject: '과학', grade: '중2', days: [], start_time: '', end_time: '', start_date: '', desc: '' });
  const t = classes('화목');
  assert.deepEqual(classRowOf(t.classes[0]), { name: '', subject: '', grade: '', days: ['화', '목'], start_time: '', end_time: '', start_date: '', desc: '' });
});

test('M5 빈 메모 · 공백 · 이모지만: 읽은 값 없음 + 안내', () => {
  for (const m of ['', '   ', '\n\n\t']) {
    const r = classes(m);
    assert.equal(r.read.status, 'empty', JSON.stringify(m));
    assert.deepEqual(r.classes, []);
  }
  for (const m of ['😀🎉', '👍 ㅎㅎ', '…', '!!!']) {
    const r = classes(m);
    assert.equal(r.read.status, 'nothing', m);
    assert.deepEqual(r.classes, []);
  }
  assert.ok(MEMO_TEXT.empty.length > 0 && MEMO_TEXT.nothing.length > 0);
});

test('M5-2 이모지가 섞여도 위치 · 원문 조각이 맞다', () => {
  const m = '🎉중1 심화수학🎉 화목 5시~7시 📌3/2 개강';
  const r = classes(m);
  const c = r.classes[0];
  assert.deepEqual(classRowOf(c), { name: '중1 심화수학', subject: '수학', grade: '중1', days: ['화', '목'], start_time: '17:00', end_time: '19:00', start_date: '2027-03-02', desc: '' });
  for (const f of [c.name, c.days, c.start_time, c.start_date]) assert.equal(m.slice(f!.start, f!.end), f!.quote);
});

test('M6 1000자 꽉 찬 메모 · 상한 넘는 붙여넣기: 1000자까지만 읽고 잘린 수를 알린다', () => {
  const unit = '중1 심화수학 화목 5시~7시. ';
  let m = '';
  while (m.length < 1000) m += unit;
  m = m.slice(0, 1000);
  const r = rd(m);
  assert.equal(r.cut, 0);
  assert.equal(r.text.length, 1000);
  assert.ok(r.days.length > 10);
  const long = `${m}[가짜] 뒤에 붙은 글 3월 2일`;
  const r2 = rd(long);
  assert.equal(r2.cut, long.length - 1000);
  assert.ok(r2.dates.every((d) => d.end <= 1000));
  assert.match(MEMO_TEXT.cut(r2.cut), /읽지 않았습니다/);
  // 이모지(두 글자짜리)가 상한에 걸리면 반쪽을 남기지 않는다
  const emo = `${'가'.repeat(999)}😀`;
  const r3 = rd(emo);
  assert.equal(r3.text.length, 999);
  assert.equal(r3.cut, 2);
  // 상한 넘는 많은 반(반 20개)도 끝까지 나눈다
  const many = Array.from({ length: 20 }, (_, i) => `중${(i % 3) + 1} 심화${i + 1}반 화목 5시`).join('\n');
  assert.equal(classes(many).classes.length, 20);
});

test('M7 영어 과목 · 다른 학원 이름 · 학생 이름 · 전화번호: 과목 빈칸, 이유, 숫자 함정', () => {
  const m = '[가짜] 영어반 중1 화목 5시, 가나다학원 다니던 홍길동 학생, 문의 010-1234-5678';
  const r = classes(m);
  assert.equal(r.classes.length, 1);
  const c = r.classes[0];
  assert.equal(c.subject, undefined);
  assert.equal(c.grade?.value, '중1');
  assert.equal(c.start_time?.value, '17:00');
  assert.deepEqual(r.read.dates, []);
  assert.deepEqual(r.read.times.length, 1);
  assert.ok(r.read.unread.some((u) => u.reason === 'otherSubject'));
  assert.ok(UNREAD_TEXT.otherSubject.includes('수학'));
  // 가린 메모(ai-guard maskInput 결과)의 자리 표시도 숫자로 읽지 않는다
  const masked = classes('[가짜] 중1 수학반 화목 5시 [학생] 어머님 [전화번호]');
  assert.equal(masked.classes[0].start_time?.value, '17:00');
});

test('한 반에 값이 둘이면 비우고 conflicts 에 남긴다(지어내지 않음)', () => {
  const r = classes('중1 심화수학 화목 5시, 토 10시');
  const c = r.classes[0];
  assert.equal(c.days, undefined);
  assert.equal(c.start_time, undefined);
  assert.deepEqual(c.conflicts.map((x) => x.field).sort(), ['days', 'start_time']);
  // 날짜가 둘이면 "개강" 옆 날짜를 개강일로
  const d = classes('중1 심화수학 3/2 개강, 3/20 단원평가');
  assert.equal(d.classes[0].start_date?.value, '2027-03-02');
  assert.deepEqual(d.classes[0].conflicts, []);
  // 같은 값이 두 번이면 하나로
  const s = classes('중1 심화수학 3월 2일 개강 (3/2)');
  assert.equal(s.classes[0].start_date?.value, '2027-03-02');
});

test('설명회 대상의 학년(학부모 · 재원생)은 반 학년으로 읽지 않는다', () => {
  const r = classes('중1 심화수학 화목 5시, 중1~2 학부모 대상');
  assert.equal(r.classes.length, 1);
  assert.equal(r.classes[0].grade?.value, '중1');
  assert.equal(r.classes[0].target?.value, '중1~2 학부모 대상');
});

test('반 이름: 낱말 묶음 · 이름표 · 이름이 아닌 것', () => {
  const name = (m: string) => classes(m).classes.map((c) => c.name?.value ?? '');
  assert.deepEqual(name('반 이름: [가짜] 겨울 심화A\n중1 화목 5시'), ['[가짜] 겨울 심화A']);
  assert.deepEqual(name('중1 수학 화목 5시'), ['']);
  assert.deepEqual(name('수학반은 화목 5시'), ['수학반']);
  assert.deepEqual(name('중1 수학과 과학 화목'), ['']);
  assert.deepEqual(name('3월 중반 개강 수학'), ['']);
  assert.deepEqual(name('A반 중1 화목'), ['A반']);
  assert.deepEqual(name('중1 2반 화목'), ['중1 2반']);
  assert.deepEqual(name('중등부 수학 내신반 토 2시~5시'), ['수학 내신반']);
  assert.deepEqual(name('겨울방학 특강 1/3'), ['']); // 특강 한 낱말은 이름으로 보지 않는다
  const long = `${'가'.repeat(41)}반 화목`;
  const r = classes(long);
  assert.equal(r.classes[0].name, undefined);
  assert.ok(r.read.unread.some((u) => u.reason === 'longName'));
});

// ── 설명회 ───────────────────────────────────────────

test('설명회 메모: 일시 · 장소 · 대상 · 정원', () => {
  const m = '[가짜] 1월 16일 토 10시반 3층 강의실 중1~2 학부모 정원 20명';
  ALL.add(m);
  const e = readEvent(m, O);
  assert.equal(e.date?.value, '2027-01-16');
  assert.deepEqual(e.date?.guess, ['year']);
  assert.equal(e.start_time?.value, '10:30');
  assert.equal(e.end_time, undefined);
  assert.equal(e.place?.value, '3층 강의실');
  assert.equal(e.target?.value, '중1~2 학부모');
  assert.equal(e.capacity?.value, '20');
  assert.deepEqual(e.conflicts, []);
  const two = readEvent('1/16 설명회, 1/23 설명회', O);
  ALL.add('1/16 설명회, 1/23 설명회');
  assert.equal(two.date, undefined);
  assert.deepEqual(two.conflicts, ['date']);
});

test('반 메모 머리 줄: 과목 · 학년 · 요일 · 시간 가운데 둘 이상이 없는 줄은 반이 아니라 "읽지 않은 줄", 공통 개강일은 빈 반에 노란 칸으로', () => {
  // 송도 샘플(2026-12-16) 메모 꼴: 머리 줄이 반 이름 "개강반"인 빈 반 1이 되던 것
  const m = '2027년 1월 개강반 (모두 1월 4일 개강)\n초5 수학 사고력반 월 수 16:00-17:30\n초6 수학 심화반 화 목 17:00-18:30 1월 11일 개강\n중1 과학 개념반 금 18:00-19:40';
  ALL.add(m);
  const r = readClasses(m, O);
  assert.deepEqual(
    r.classes.map((c) => [c.name?.value, c.start_date?.value, c.start_date?.guess.includes('shared') ?? false]),
    [
      ['초5 수학 사고력반', '2027-01-04', true],
      // 줄에 제 개강일이 있으면 그것(머리 줄 값으로 덮지 않음, 노란 칸 아님)
      ['초6 수학 심화반', '2027-01-11', false],
      ['중1 과학 개념반', '2027-01-04', true],
    ],
  );
  // 머리 줄은 한 줄로만 알린다(줄 안의 "1월" 날 없는 달 안내는 묶음)
  assert.deepEqual(r.read.unread.map((u) => [u.quote, u.reason]), [['2027년 1월 개강반 (모두 1월 4일 개강)', 'notClass']]);
  assert.ok(UNREAD_TEXT.notClass.includes('둘 이상'));
  // 반 이름 "개강반"은 다른 반에 퍼지지 않는다
  assert.ok(r.classes.every((c) => c.name?.value !== '개강반'));
});

test('반 메모: 반 사이의 반 줄이 아닌 줄도 반으로 만들지 않는다 · 반이 하나인 메모는 지금처럼', () => {
  const m = '중1 수학 심화반 월 수 17:00\n교재 안내반\n중2 과학 실험반 화 목 18:00';
  ALL.add(m);
  const r = readClasses(m, O);
  assert.deepEqual(r.classes.map((c) => c.name?.value), ['중1 수학 심화반', '중2 과학 실험반']);
  assert.deepEqual(r.read.unread.map((u) => [u.quote, u.reason]), [['교재 안내반', 'notClass']]);
  // 머리 줄 뒤 값은 첫 반 앞이 아니면 다른 반에 퍼지지 않는다
  assert.equal(r.classes[1].start_date, undefined);
  // 반 하나(이름 + 개강일만)는 지금처럼 그 반으로 읽는다
  const one = readClasses('심화반 3월 2일 개강', O);
  assert.deepEqual(one.classes.map((c) => [c.name?.value, c.start_date?.value]), [['심화반', '2027-03-02']]);
});

// ── 소식지 일정 줄 ───────────────────────────────────

test('소식지: 한 줄에 일정 하나 · 한 줄에 여럿 · 범위 · 종류 낱말 · 날짜 없는 줄', () => {
  const m = '3/2 개강, 3/20 단원평가\n3월 1일(월) 휴원\n- 3/25~3/27 학부모 상담\n교재 안내\n4. 3/31 교육비 납부 마감\n설명회 3월 13일';
  ALL.add(m);
  const s = readSchedule(m, O);
  assert.deepEqual(
    s.items.map((i) => [i.date.value.start, i.date.value.end, i.title?.value ?? '', i.kind?.value ?? '']),
    [
      ['2027-03-02', '', '개강', 'term'],
      ['2027-03-20', '', '단원평가', 'exam'],
      ['2027-03-01', '', '휴원', 'closed'],
      ['2027-03-25', '2027-03-27', '학부모 상담', ''],
      ['2027-03-31', '', '교육비 납부 마감', 'pay'],
      ['2027-03-13', '', '설명회', 'event'],
    ],
  );
  assert.deepEqual(
    s.read.unread.map((u) => [u.quote, u.reason]),
    [['교재 안내', 'noDate']],
  );
  for (const i of s.items) {
    for (const f of [i.date, i.title, i.kind]) if (f) assert.equal(s.read.text.slice(f.start, f.end), f.quote);
  }
});

test('소식지 종류 짐작: 개강 · 종강 · 휴원 · 쉽니다 · 시험 · 평가 · 테스트 · 납부가 행사 낱말(특강 · 발표회)보다 앞선다', () => {
  // 송도 샘플(2026-12-16)에서 "겨울 특강 개강"이 행사로 들어온 메모 꼴
  const m = '1/2 휴원(신정 연휴)\n1/4 겨울 특강 개강\n1/9 신입생 진단 테스트\n1/16 수학 단원 평가\n1/20 과학 실험 발표회\n1/29 겨울 특강 종강\n1/27 특강반 쉽니다\n1/28 특강 교재비 납부\n1/30 2월 반 편성 결과 알림';
  ALL.add(m);
  const s = readSchedule(m, O);
  assert.deepEqual(
    s.items.map((i) => [i.title?.value ?? '', i.kind?.value ?? '']),
    [
      ['휴원(신정 연휴)', 'closed'],
      ['겨울 특강 개강', 'term'],
      ['신입생 진단 테스트', 'exam'],
      ['수학 단원 평가', 'exam'],
      ['과학 실험 발표회', 'event'],
      ['겨울 특강 종강', 'term'],
      ['특강반 쉽니다', 'closed'],
      ['특강 교재비 납부', 'pay'],
      // 종류 낱말이 없으면 지금처럼 비운다(화면은 노란 칸 "종류 없음")
      ['2월 반 편성 결과 알림', ''],
    ],
  );
  // 줄 머리 날짜를 읽은 줄의 "2월"(날 없는 달)은 일정 내용이다 — "날(일)이 없어" 안내를 내지 않는다
  assert.deepEqual(s.read.unread, []);
});

test('소식지: 날짜가 없는 줄의 날 없는 달은 지금처럼 "날(일)이 없어" 안내', () => {
  const m = '2월 반 편성 안내\n3/2 개강';
  ALL.add(m);
  const s = readSchedule(m, O);
  assert.deepEqual(s.items.map((i) => i.date.value.start), ['2027-03-02']);
  assert.deepEqual(s.read.unread.map((u) => [u.quote, u.reason]), [['2월', 'noDay']]);
});

// ── AI 값 맞대기 ─────────────────────────────────────

test('맞대기: quote 가 메모에 글자 그대로 + value 를 quote 에서 다시 만들어 같을 때만 통과', () => {
  const memo = '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시';
  const ok = (field: Parameters<typeof checkClaim>[1], value: unknown, quote: unknown) => checkClaim(memo, field, { value, quote }, O);
  const pass = ok('start_time', '17:00', '5시~7시');
  assert.equal(pass.ok, true);
  if (pass.ok) {
    assert.equal(pass.value, '17:00');
    assert.deepEqual(pass.guess, ['pm']);
    assert.equal(memo.slice(pass.start, pass.end), '5시~7시');
  }
  assert.equal(ok('end_time', '19:00', ' 5시~7시 ').ok, true); // 앞뒤 빈칸은 무시
  assert.equal(ok('days', ['화', '목'], '화목').ok, true);
  assert.equal(ok('days', '화,목', '화목').ok, true);
  assert.equal(ok('days', ['화요일', '목요일'], '화목').ok, true);
  assert.equal(ok('grade', '중1', '중1').ok, true);
  assert.equal(ok('subject', '수학', '심화수학').ok, true);
  assert.equal(ok('start_date', '2027-03-02', '3월 2일').ok, true);
  assert.equal(ok('name', '중1 심화수학', '중1 심화수학').ok, true);
  // 걸리는 것
  const fail = (r: ReturnType<typeof checkClaim>) => (r.ok ? 'ok' : r.problem);
  assert.equal(fail(ok('start_time', '17:00', '')), 'no_quote');
  assert.equal(fail(ok('start_time', '17:00', null)), 'no_quote');
  assert.equal(fail(ok('start_time', '17:00', '5시~6시')), 'not_in_memo'); // 메모에 없는 글자
  assert.equal(fail(ok('start_time', '18:00', '5시~7시')), 'mismatch'); // 값을 바꿈
  assert.equal(fail(ok('start_date', '2028-03-02', '3월 2일')), 'mismatch'); // 연도를 지어냄
  assert.equal(fail(ok('days', ['화', '목', '토'], '화목')), 'mismatch');
  assert.equal(fail(ok('grade', '중2', '중1')), 'mismatch');
  assert.equal(fail(ok('grade', '중1', '심화수학')), 'unreadable');
  assert.equal(fail(ok('name', '중1 심화반', '중1 심화수학')), 'mismatch'); // quote 안에 없는 이름
  assert.equal(fail(ok('subject', '과학', '심화수학')), 'mismatch');
  assert.equal(fail(ok('days', ['화', '목'], '화목 5시~7시 ')), 'ok');
  assert.equal(fail(ok('start_time', '17:00', '3월 2일 개강 중1 심화수학 화목 5시~7시')), 'ok');
  // quote 안에 값이 둘이면 맞대지 않는다
  const m2 = '화목 5시, 토 10시';
  assert.equal(fail(checkClaim(m2, 'start_time', { value: '17:00', quote: m2 }, O)), 'ambiguous');
  // 상대 날짜 quote 는 날짜로 다시 만들지 못한다
  const m3 = '다음 주 화요일 설명회';
  assert.equal(fail(checkClaim(m3, 'start_date', { value: '2026-12-15', quote: '다음 주 화요일' }, O)), 'unreadable');
  for (const k of Object.keys(CLAIM_TEXT)) assert.ok(CLAIM_TEXT[k as keyof typeof CLAIM_TEXT].length > 0);
});

test('맞대기: 반 하나 — 통과한 칸만 남기고 값은 quote 에서 다시 만든 것', () => {
  const memo = '[가짜] 중1 수학 심화반 화,목 저녁 5~7 / 개강 3/2쯤';
  ALL.add(memo);
  const r = checkClassClaims(
    memo,
    {
      name: { value: '중1 수학 심화반', quote: '중1 수학 심화반' },
      subject: { value: '수학', quote: '수학' },
      grade: { value: '중1', quote: '중1' },
      days: { value: ['화', '목'], quote: '화,목' },
      start_time: { value: '17:00', quote: '저녁 5~7' },
      end_time: { value: '20:00', quote: '저녁 5~7' }, // 틀린 값
      start_date: { value: '2027-03-02', quote: '3/2쯤' },
      place: { value: '본관', quote: '본관' }, // 메모에 없음
    },
    O,
  );
  assert.deepEqual(r.row, { name: '중1 수학 심화반', subject: '수학', grade: '중1', days: ['화', '목'], start_time: '17:00', end_time: '', start_date: '2027-03-02', desc: '' });
  assert.deepEqual(r.problems, [
    { field: 'end_time', problem: 'mismatch' },
    { field: 'place', problem: 'not_in_memo' },
  ]);
  assert.deepEqual(r.passed.start_date?.guess, ['year', 'approx']);
  // AI 가 "저녁" 을 빼고 "5~7" 만 적으면 시각으로 다시 읽을 수 없다 → 비움
  assert.equal(checkClaim(memo, 'start_time', { value: '17:00', quote: '5~7' }, O).ok, false);
});

// ── 기타 ─────────────────────────────────────────────

test('그림자 글: 길이가 같다(위치가 어긋나지 않는다)', () => {
  for (const s of ['１７：００～１９：００', '화〜목', '5시—7시', '가　나', '😀３/２']) assert.equal(shadowOf(s).length, s.length, s);
  assert.equal(shadowOf('１７：００～１９：００'), '17:00~19:00');
});

test('NFD(맥에서 붙여 넣은 자모 나뉜 글)도 NFC 로 읽고, 위치는 text 기준', () => {
  const m = '3월 2일 개강 중1 심화수학 화목 5시~7시'.normalize('NFD');
  const r = rd(m);
  assert.equal(r.text, m.normalize('NFC'));
  assert.equal(r.days[0].quote, '화목');
});

test('기준 날짜가 YYYY-MM-DD 가 아니면 바로 알린다', () => {
  assert.throws(() => readMemo('3/2', { base: '2026-13-01' }), /기준 날짜/);
  assert.throws(() => readMemo('3/2', { base: '' }), /기준 날짜/);
});

test('같은 메모는 기준 날짜만 같으면 늘 같은 값(흔들림 0)', () => {
  const m = '중1 수학 심화반 화,목 저녁 5~7 / 개강 3/2쯤';
  const a = JSON.stringify(readClasses(m, O));
  for (let i = 0; i < 5; i++) assert.equal(JSON.stringify(readClasses(m, O)), a);
  // 기준이 바뀌면 연도 짐작만 바뀐다
  assert.equal(readClasses(m, { base: '2027-03-03' }).classes[0].start_date?.value, '2028-03-02');
});

test('짐작 · 이유 문구가 모두 있다', () => {
  for (const v of Object.values(GUESS_TEXT)) assert.ok(v.length > 5);
  for (const v of Object.values(UNREAD_TEXT)) assert.ok(v.length > 5);
});

// ── 실제 메모 꼴(입력 쉽게 W-A 마무리) ──────────────────

/** 전화번호 숫자가 어떤 읽은 값에도 들어가지 않았는지 */
function noPhoneIn(r: MemoRead, digits: string) {
  const lists = [r.dates, r.times, r.grades, r.days, r.subjects, r.names, r.places, r.targets, r.capacities, r.supplies] as Found<unknown>[][];
  for (const list of lists) for (const f of list) assert.ok(!f.quote.replace(/\D/g, '').includes(digits), `전화 숫자가 값에 들어감: ${f.quote}`);
}

test('여러 줄 설명회 메모: 날짜 · 요일 · 시각 · 장소 · 대상 학년 · 정원 · 준비물 · 연락처', () => {
  const m = [
    '[가짜] 겨울 설명회 안내',
    '일시: 2027년 1월 16일(토) 오전 10시 30분~12시',
    '장소: 본관 3층 세미나실',
    '대상: 예비 중1 학부모',
    '정원 30명 (선착순)',
    '준비물: 필기도구, 실내화',
    '문의: 031-555-0123 / 담당 [학생]',
  ].join('\n');
  ALL.add(m);
  const e = readEvent(m, O);
  assert.equal(e.date?.value, '2027-01-16');
  assert.deepEqual(e.date?.guess, []);
  assert.equal(e.end_date, undefined);
  assert.equal(e.start_time?.value, '10:30');
  assert.equal(e.end_time?.value, '12:00');
  assert.equal(e.place?.value, '본관 3층 세미나실');
  assert.equal(e.target?.value, '예비 중1 학부모');
  assert.equal(e.capacity?.value, '30');
  assert.equal(e.supplies?.value, '필기도구, 실내화');
  assert.deepEqual(e.conflicts, []);
  const r = rd(m);
  assert.deepEqual(r.unread, []);
  noPhoneIn(r, '0315550123');
  // 화면 글자는 formatKoDate 와 같다
  assert.equal(dateText(e.date!.value, BASE), formatKoDate('2027-01-16', { now: '2026-12-09T12:00:00+09:00' }));
  assert.equal(dateText(e.date!.value, BASE), '2027년 1월 16일(토)');
});

test('여러 줄 반 메모: 반 두 개 · 장소 · 준비물 · 연락처(휴대전화)는 칸에 넣지 않는다', () => {
  const m = ['중1 심화수학 화목 오후 5시~7시 3월 2일 개강', '302호', '준비물: 개념원리 교재', '중2 과학 월수금 18:00-20:00 2027.3.3 개강', '문의 010-1234-5678'].join('\n');
  const r = classes(m);
  assert.deepEqual(
    r.classes.map((c) => ({ ...classRowOf(c), place: c.place?.value ?? '' })),
    [
      { name: '중1 심화수학', subject: '수학', grade: '중1', days: ['화', '목'], start_time: '17:00', end_time: '19:00', start_date: '2027-03-02', desc: '', place: '302호' },
      { name: '', subject: '과학', grade: '중2', days: ['월', '수', '금'], start_time: '18:00', end_time: '20:00', start_date: '2027-03-03', desc: '', place: '' },
    ],
  );
  const read = rd(m);
  assert.deepEqual(
    read.supplies.map((f) => f.value),
    ['개념원리 교재'],
  );
  noPhoneIn(read, '01012345678');
});

test('준비물: 이름표 뒤 글자 그대로 · 없으면 빈칸 · 전화가 섞인 줄은 읽지 않음', () => {
  assert.deepEqual(
    rd('준비물 : 3색 볼펜, 계산기 ').supplies.map((f) => f.value),
    ['3색 볼펜, 계산기'],
  );
  assert.deepEqual(rd('필기도구 챙겨 오세요').supplies, []);
  assert.deepEqual(rd('준비물:').supplies, []);
  assert.deepEqual(rd('준비물: 010-1234-5678 로 문의').supplies, []);
  const c = checkClaim('준비물: 실내화', 'supplies', { value: '실내화', quote: '실내화' }, O);
  assert.equal(c.ok, true);
  const bad = checkClaim('준비물: 실내화', 'supplies', { value: '실내화, 물병', quote: '실내화' }, O);
  assert.deepEqual(bad, { ok: false, problem: 'mismatch', start: 5, end: 8 });
});

test('날짜 꼴 여러 가지: 모두 같은 날로 읽고, 연도 없는 것만 짐작', () => {
  const forms: [string, boolean][] = [
    ['3월 2일', true],
    ['3월2일(화)', true],
    ['3/2', true],
    ['03/02', true],
    ['3.2.', true],
    ['３월 ２일', true],
    ['2027.3.2', false],
    ['2027-03-02', false],
    ['2027/03/02', false],
    ['2027년 3월 2일', false],
    ['2027. 3. 2.', false],
  ];
  for (const [f, year] of forms) {
    const r = rd(`${f} 개강`);
    assert.deepEqual(
      r.dates.map((d) => [d.value.start, d.guess]),
      [['2027-03-02', year ? ['year'] : []]],
      f,
    );
    assert.equal(dateText(r.dates[0].value, BASE), '2027년 3월 2일(화)', f);
  }
  // 한 메모에 꼴이 섞여도 날마다 하나씩
  const mix = rd('1/5 휴원\n2027년 1월 12일 시험\n1.19. 상담\n12월 24일(목) 종강');
  assert.deepEqual(
    mix.dates.map((d) => d.value.start),
    ['2027-01-05', '2027-01-12', '2027-01-19', '2026-12-24'],
  );
  assert.deepEqual(
    mix.dates.map((d) => dateText(d.value, BASE)),
    ['2027년 1월 5일(화)', '2027년 1월 12일(화)', '2027년 1월 19일(화)', '12월 24일(목)'],
  );
  assert.equal(dateText({ start: '2027-03-02', end: '2027-03-05' }, BASE), '2027년 3월 2일(화) – 3월 5일(금)');
  assert.equal(dateText('없는 날', BASE), '');
});

test('값이 두 번 나오는 메모: 같으면 하나로, 다르면 비우고 conflicts', () => {
  const same = '1월 16일 10시 설명회\n다시 안내: 1월 16일(토) 10시, 3층 강의실';
  ALL.add(same);
  const a = readEvent(same, O);
  assert.equal(a.date?.value, '2027-01-16');
  assert.equal(a.start_time?.value, '10:00');
  assert.deepEqual(a.conflicts, []);
  const diff = '1월 16일 설명회 / 1월 23일 설명회 정원 20명 정원 25명\n준비물: 실내화\n준비물: 물병';
  ALL.add(diff);
  const b = readEvent(diff, O);
  assert.equal(b.date, undefined);
  assert.equal(b.capacity, undefined);
  assert.equal(b.supplies, undefined);
  assert.deepEqual(b.conflicts, ['date', 'capacity', 'supplies']);
  // 반: 같은 반 안에서 요일이 두 번(같음) → 하나, 시각이 둘(다름) → 비움
  const c = classes('중1 심화수학 화목 5시~7시 화목반 6시').classes;
  assert.equal(c.length, 1);
  assert.deepEqual(c[0].days?.value, ['화', '목']);
  assert.equal(c[0].start_time, undefined);
  assert.deepEqual(
    c[0].conflicts.map((x) => x.field),
    ['start_time'],
  );
});

test('빈 메모 · 읽을 것이 없는 메모: 모든 칸 빈칸', () => {
  for (const m of ['', '   \n\t', '안녕하세요. 잘 부탁드립니다.']) {
    const r = readMemo(m, O);
    ALL.add(m);
    assert.equal(r.status, m.trim() ? 'nothing' : 'empty', JSON.stringify(m));
    for (const k of ['dates', 'times', 'grades', 'days', 'subjects', 'names', 'places', 'targets', 'capacities', 'supplies'] as const) assert.deepEqual(r[k], [], k);
    const e = readEvent(m, O);
    assert.deepEqual([e.date, e.start_time, e.place, e.target, e.capacity, e.supplies], [undefined, undefined, undefined, undefined, undefined, undefined]);
    assert.deepEqual(readClasses(m, O).classes, []);
    assert.deepEqual(readSchedule(m, O).items, []);
  }
});

// ── 독립 확인(PR #98) 경계 시험: 틀린 값 4건 · 고침 2건 · 작음 2건 ─────────

const valsOf = <V>(list: Found<V>[]) => list.map((f) => f.value);
function ev(memo: string) {
  ALL.add(memo);
  return readEvent(memo, O);
}

test('장소 이름표: 뒤에 이어 적힌 일시는 장소에 넣지 않고, 괄호 안 다른 장소는 충돌로 비운다', () => {
  const m = '장소: 송도센터 2층 세미나실 (인원 초과 시 청라센터 4층 대강당) 6월 19일(토) 오후 3시';
  assert.deepEqual(valsOf(rd(m).places), ['송도센터 2층 세미나실', '청라센터 4층 대강당']);
  const e = ev(m);
  assert.equal(e.place, undefined);
  assert.deepEqual(e.conflicts, ['place']);
  assert.equal(e.date?.value, '2027-06-19');
  assert.equal(e.start_time?.value, '15:00');
  // 일시만 뒤에 붙은 장소 · 연락처가 뒤에 붙은 장소 · 괄호가 장소 이름의 일부인 것
  assert.deepEqual(valsOf(rd('장소: 본관 세미나실 1월 9일 10시').places), ['본관 세미나실']);
  assert.deepEqual(valsOf(rd('장소: 3층 강의실 문의 010-1234-5678').places), ['3층 강의실']);
  assert.deepEqual(valsOf(rd('장소: 줌(Zoom) 온라인').places), ['줌(Zoom) 온라인']);
  // 대상 이름표도 뒤의 날짜를 삼키지 않는다
  assert.deepEqual(valsOf(rd('대상: 중1 학부모 1월 9일').targets), ['중1 학부모']);
});

test('반 이름: 학교 · 기관 이름(과학고 · 과학관)은 반 이름이 아니다, "과학고 대비반" 은 반 이름', () => {
  const m = '9월 4일(토) 15:00 송도센터 대강의실 과학고 입시 간담회 (대상: 중2~중3, 준비물: 최근 성적표)';
  assert.deepEqual(rd(m).names, []);
  for (const c of classes(m).classes) assert.equal(c.name, undefined);
  assert.deepEqual(rd('과학관 견학 안내').names, []);
  assert.deepEqual(rd('과학자 초청 강연').names, []);
  assert.deepEqual(valsOf(rd('과학고 대비반 중3').names), ['과학고 대비반']);
  assert.deepEqual(valsOf(rd('중1 심화과학').names), ['중1 심화과학']);
});

test('준비물: 괄호 안이면 닫는 괄호 앞에서 끝, 괄호가 값 안에서 닫히면 그대로', () => {
  const m = '9월 4일(토) 15:00 송도센터 대강의실 과학고 입시 간담회 (대상: 중2~중3, 준비물: 최근 성적표)';
  assert.deepEqual(valsOf(rd(m).supplies), ['최근 성적표']);
  assert.equal(ev(m).supplies?.value, '최근 성적표');
  assert.deepEqual(valsOf(rd('준비물: 실내화 (여벌 양말)').supplies), ['실내화 (여벌 양말)']);
  assert.deepEqual(valsOf(rd('[준비물: 계산기]').supplies), ['계산기']);
});

test('대상: 인사말 · 글 속 "학부모" 는 대상이 아니다, 꾸밈 · 학년 · "대상" 이 붙으면 대상', () => {
  for (const m of ['학부모님 안녕하세요 😊 좋은 하루 보내세요!', '학부모 상담 주간 안내', '4월 15일(목) 정기 학부모 개별 상담 시작', '학생 이름은 적지 않습니다', '누구나 오세요']) {
    assert.deepEqual(rd(m).targets, [], m);
    assert.equal(ev(m).target, undefined, m);
  }
  assert.equal(readMemo('학부모님 안녕하세요 😊 좋은 하루 보내세요!', O).status, 'nothing');
  assert.deepEqual(valsOf(rd('전체 학부모 대상 간담회').targets), ['전체 학부모 대상']);
  assert.deepEqual(valsOf(rd('신규 학부모 설명회').targets), ['신규 학부모']);
  assert.deepEqual(valsOf(rd('초등 학부모 설명회').targets), ['초등 학부모']);
  assert.deepEqual(valsOf(rd('중1 학부모 간담회').targets), ['중1 학부모']);
  assert.deepEqual(valsOf(rd('학부모 대상 설명회').targets), ['학부모 대상']);
  assert.deepEqual(valsOf(rd('학생 대상').targets), ['학생 대상']);
  // 여러 일정 속 "학부모 간담회" 도 그 줄이 어느 행사의 대상인지 메모만으로 갈리지 않아 읽지 않는다
  assert.deepEqual(rd('3월 2일 새 학기 개강, 3월 27일 학부모 간담회').targets, []);
});

test('준비물: 콜론 없이 "준비물 …" · "… 지참" 도 읽고, 안내 문장 · 꾸밈말이 섞이면 비운다', () => {
  assert.deepEqual(valsOf(rd('2/20(토) 오후 1시 고1 과학 설명회 준비물 필기도구, 개인 노트').supplies), ['필기도구, 개인 노트']);
  assert.deepEqual(valsOf(rd('1월 5일 개강 준비물 계산기').supplies), ['계산기']);
  assert.deepEqual(valsOf(rd('준비물 계산기\n문의 031-555-0123').supplies), ['계산기']);
  assert.deepEqual(valsOf(rd('준비물 수험표. 늦지 마세요').supplies), ['수험표']);
  assert.deepEqual(valsOf(rd('11:00 설명회 (선착순 30명, 필기구 지참)').supplies), ['필기구']);
  assert.deepEqual(valsOf(rd('신분증 지참 바랍니다').supplies), ['신분증']);
  // 읽지 않는 것: "준비물 안내" 같은 머리말 · 때를 꾸미는 말이 섞인 지참 · 날짜로 시작 · 30자 넘는 콜론 없는 글
  assert.deepEqual(rd('준비물 안내: 앞치마와 필기도구 꼭 챙겨 보내 주세요.').supplies, []);
  assert.deepEqual(rd('준비물은 따로 없습니다').supplies, []);
  assert.deepEqual(rd('수업 시 필기구 지참').supplies, []);
  assert.deepEqual(rd('준비물 3월 2일까지 알려 드립니다').supplies, []);
  assert.deepEqual(rd('준비물 다음 시간에 쓸 것들을 미리 적어 두었으니 꼭 한번 살펴보시고 챙겨 오세요').supplies, []);
});

test('장소: 층 · 호 · 건물 이름 없는 방 이름은 문장 속 낱말이면 장소가 아니다(교실 변경 · 자습실 개방)', () => {
  const g03 = '교실 변경 공지: 중2 수학반 이번 달부터 청라센터 405호에서 수업합니다.';
  assert.deepEqual(valsOf(rd(g03).places), ['청라센터 405호']);
  assert.equal(ev(g03).place?.value, '청라센터 405호');
  const g06 = '여름방학 자습실 개방: 월~금 13:00~17:00 김포센터 3층 자습실 대상 중1~중3';
  assert.deepEqual(valsOf(rd(g06).places), ['김포센터 3층 자습실']);
  assert.deepEqual(ev(g06).conflicts, []);
  assert.deepEqual(rd('오전 10시 긴급 시설 점검으로 자습실 이용이 어렵습니다.').places, []);
  assert.deepEqual(rd('실험실 안전 교육').places, []);
  // 방 이름만 있어도 글 끝 · 문장 부호 앞이면 장소
  assert.deepEqual(valsOf(rd('모이는 곳: 로비').places), ['로비']);
  assert.deepEqual(valsOf(rd('3시 강의실, 4시 상담실').places), ['강의실', '상담실']);
});

test('장소: 대강당 · 시험실 · 실험실 · 건물 이름(○○센터 · 본원)', () => {
  assert.deepEqual(valsOf(rd('2027.06.05 오후 7시 반 산본센터 5층 대강당 중3 학부모 고입 간담회').places), ['산본센터 5층 대강당']);
  assert.deepEqual(valsOf(rd('6/12(토) 오전 9시 30분 2층 시험실 6월 단원평가').places), ['2층 시험실']);
  assert.deepEqual(valsOf(rd('초5~6 과학 심화반 금 17:00 시작 배곧센터 실험실').places), ['배곧센터 실험실']);
  assert.deepEqual(valsOf(rd('오전 10시 본원 강당 준비물 수험표').places), ['본원 강당']);
  // 건물 이름만으로는 장소가 아니다
  assert.deepEqual(rd('송도센터 소식').places, []);
});

test('반 이름: 우리 과목이 아닌 과목(영어 · 국어)이 낀 반 이름은 뒤만 잘라 읽지 않고 비운다', () => {
  for (const m of ['중1 영어 문법반 화목 5시~7시 3월 2일 개강', '중1 국어 논술반 토요일 오전 9시~11시 4월 3일 개강']) {
    assert.deepEqual(rd(m).names, [], m);
    const c = classes(m).classes;
    assert.equal(c.length, 1, m);
    assert.equal(c[0].name, undefined, m);
    assert.equal(c[0].subject, undefined, m);
    assert.equal(c[0].grade?.value, '중1', m);
  }
  // 앞 반이 다른 과목이어도 뒤의 우리 반 이름은 그대로
  assert.deepEqual(valsOf(rd('중1 영어 문법반, 중2 심화수학').names), ['중2 심화수학']);
});

// ── 모든 메모: 읽은 값 가운데 메모에 없는 글자 0 ─────────

// ── 2차(PR #167 채점 2-2 · 4절): 종류 짐작 · 머리 줄 · 약한 반 줄 · 대상 · 장소 줄 ──

test('소식지 종류: 행사 낱말과 다른 종류 낱말이 한 줄에 함께 있으면 짐작(kind) — 채점 "틀림" 5줄 + "애매" 1줄', () => {
  const m = [
    '1/12 영재원 대비 설명회 (모의 면접 포함)',
    '1/25 설명회 — 새 학기 교육비 안내',
    '1/7 학부모 간담회 (방학 일정 안내)',
    '1/9 과학 캠프 (교육비 별도)',
    '1/5 발표회 리허설, 휴원 아님',
    '1/16 수학 경시대회 모의고사',
  ].join('\n');
  ALL.add(m);
  const s = readSchedule(m, O);
  assert.deepEqual(
    s.items.map((i) => [i.date.value.start, i.kind?.value ?? '', i.kind?.guess ?? []]),
    [
      // 값은 본 내용(괄호 · 줄표 · 쉼표 앞)의 끝 낱말, 확정이 아니라 노란 칸
      ['2027-01-12', 'event', ['kind']],
      ['2027-01-25', 'event', ['kind']],
      ['2027-01-07', 'event', ['kind']],
      ['2027-01-09', 'event', ['kind']],
      // "휴원 아님"은 휴원으로 읽지 않는다 — 남은 낱말(발표회)도 확정하지 않는다
      ['2027-01-05', 'event', ['kind']],
      ['2027-01-16', 'exam', ['kind']],
    ],
  );
  assert.ok(!s.items.some((i) => i.kind?.value === 'closed'), '"휴원 아님"을 휴원으로 읽음');
});

test('소식지 종류: 낱말이 한 종류뿐인 뚜렷한 줄만 확정 · 부정된 낱말만 있으면 비움 · 괄호 안에만 있으면 짐작', () => {
  const m = '1/2 휴원(신정 연휴)\n1/15 단원 평가\n1/20 교재비 납부\n1/10 학부모 설명회\n1/31 2월 수강료 납부 마감\n1/16 수학 모의고사\n1/6 휴원 아님\n1/28 학부모 상담 주간 (시험 결과 안내)\n1/4 겨울 특강 개강';
  ALL.add(m);
  const s = readSchedule(m, O);
  assert.deepEqual(
    s.items.map((i) => [i.kind?.value ?? '', i.kind?.guess ?? []]),
    [
      ['closed', []],
      ['exam', []],
      ['pay', []],
      ['event', []],
      // 수강료 · 납부는 같은 종류
      ['pay', []],
      // 모의 · 고사는 같은 종류
      ['exam', []],
      ['', []],
      ['exam', ['kind']],
      // 특강 + 개강: 특강은 무엇의 개강인지 꾸미는 말 — 노란 칸 없이 개강 · 종강
      ['term', []],
    ],
  );
  // 특강 + 개강 · 종강 · 휴강만 확정, 다른 섞임(특강 + 납부 · 특강 + 개강 + 설명회 · 휴강이 부정됨)은 지금처럼 노란 칸
  const t = readSchedule('1/29 겨울 특강 종강\n1/27 특강 휴강\n1/5 특강 교재비 납부\n1/6 특강 개강 설명회\n1/7 특강 휴강 아님', O);
  assert.deepEqual(
    t.items.map((i) => [i.kind?.value ?? '', i.kind?.guess ?? []]),
    [
      ['term', []],
      ['closed', []],
      ['pay', ['kind']],
      ['event', ['kind']],
      ['event', ['kind']],
    ],
  );
});

test('반 메모: 조건이 하나뿐이어도 이름이 "…반"으로 끝나는 줄은 반(C05 · C06 · C17), 조건이 없는 "…반"은 아님', () => {
  for (const [m, names] of [
    ['중3 내신반\n중2 수학반 월수 5시', ['중3 내신반', '중2 수학반']],
    ['중1 수학반 화목 4시\n중3 내신반', ['중1 수학반', '중3 내신반']],
    ['과학 영재반 토 2시\n수학 영재반', ['과학 영재반', '수학 영재반']],
  ] as const) {
    ALL.add(m);
    const r = readClasses(m, O);
    assert.deepEqual(r.classes.map((c) => c.name?.value), names, m);
    assert.deepEqual(r.read.unread, [], m);
  }
  assert.equal(readClasses('중3 내신반\n중2 수학반 월수 5시', O).classes[0].grade?.value, '중3');
  assert.equal(readClasses('과학 영재반 토 2시\n수학 영재반', O).classes[1].subject?.value, '수학');
});

test('반 메모 머리 줄: "…개강반" 줄은 과목 · 요일이 있어도 반이 아니고(C09) 그 값은 여러 반 공통 노란 칸', () => {
  const m = '수학 개강반 (월수금)\n중1 심화반 4시\n중2 심화반 6시';
  ALL.add(m);
  const r = readClasses(m, O);
  assert.deepEqual(r.classes.map((c) => c.name?.value), ['중1 심화반', '중2 심화반']);
  assert.deepEqual(r.read.unread.map((u) => [u.quote, u.reason]), [['수학 개강반 (월수금)', 'notClass']]);
  for (const c of r.classes) {
    assert.equal(c.subject?.value, '수학');
    assert.deepEqual(c.days?.value, ['월', '수', '금']);
    assert.ok(c.days?.guess.includes('shared'));
  }
  // 시작 시간이 있는 "…개강반" 줄은 반 줄이다
  const real = readClasses('중1 수학 개강반 화목 4시\n중2 수학반 월수 5시', O);
  assert.deepEqual(real.classes.map((c) => c.name?.value), ['중1 수학 개강반', '중2 수학반']);
});

test('반 메모 머리 줄: 날짜가 둘 이상이거나 "만 · 나머지 · 제외 · 빼고"가 있으면 공통 개강일을 퍼뜨리지 않고 안내만(C13)', () => {
  for (const m of [
    '1월 개강반 — 1월 4일 개강(중1반만), 나머지는 1월 11일\n중1 수학반 화목 4시\n중2 수학반 월수 5시',
    '1월 개강반 (중3 제외 1월 4일 개강)\n중1 수학반 화목 4시\n중2 수학반 월수 5시',
    '1월 개강반 1월 4일 · 1월 11일 개강\n중1 수학반 화목 4시\n중2 수학반 월수 5시',
    '1월 개강반 (초6 빼고 모두 1월 4일)\n중1 수학반 화목 4시\n중2 수학반 월수 5시',
  ]) {
    ALL.add(m);
    const r = readClasses(m, O);
    assert.deepEqual(r.classes.map((c) => c.name?.value), ['중1 수학반', '중2 수학반'], m);
    assert.deepEqual(r.classes.map((c) => c.start_date), [undefined, undefined], m);
    assert.deepEqual(r.read.unread.map((u) => u.reason), ['notClass'], m);
  }
  // "모두"는 그대로 퍼뜨린다
  const all = readClasses('2027년 1월 개강반 (모두 1월 4일 개강)\n중1 수학반 화목 4시\n중2 수학반 월수 5시', O);
  assert.deepEqual(all.classes.map((c) => [c.start_date?.value, c.start_date?.guess.includes('shared')]), [['2027-01-04', true], ['2027-01-04', true]]);
});

test('반 메모: "대상: · 장소:" 줄은 반이 둘 이상이어도 버리지 않고 여러 반 공통 노란 칸(C07)', () => {
  const m = '초5 사고력 수학반 토 10시~12시\n초6 사고력 수학반 토 1시~3시\n대상: 초5~초6\n장소: 2층 3강의실';
  ALL.add(m);
  const r = readClasses(m, O);
  assert.deepEqual(r.classes.map((c) => c.name?.value), ['초5 사고력 수학반', '초6 사고력 수학반']);
  for (const c of r.classes) {
    assert.equal(c.target?.value, '초5~초6');
    assert.equal(c.place?.value, '2층 3강의실');
    assert.ok(c.target?.guess.includes('shared') && c.place?.guess.includes('shared'));
  }
  // 대상 안의 학년은 반 학년을 바꾸지 않는다
  assert.deepEqual(r.classes.map((c) => c.grade?.value), ['초5', '초6']);
  assert.deepEqual(r.read.unread, []);
});

test('모든 시험 메모: 모든 값 · 반 칸 · 일정 줄의 quote 가 메모 그 자리 글자이고 quote 만으로 다시 읽어 같은 값', () => {
  assert.ok(ALL.size >= 150, `시험 메모 ${ALL.size}개`);
  let values = 0;
  for (const memo of ALL) {
    const read = readMemo(memo, O);
    assert.deepEqual(groundingProblems(read, BASE), [], memo);
    const at = (f: { start: number; end: number; quote: string } | undefined, what: string) => {
      if (!f) return;
      values++;
      assert.equal(read.text.slice(f.start, f.end), f.quote, `${what} ← ${memo}`);
    };
    for (const c of readClasses(memo, O).classes) {
      for (const field of ['name', 'subject', 'grade', 'days', 'start_time', 'end_time', 'start_date', 'place', 'target'] as const) {
        const f = c[field] as Found<string | string[]> | undefined;
        at(f, field);
        if (f) {
          const r = checkClaim(read.text, field, { value: f.value, quote: f.quote }, O);
          assert.equal(r.ok, true, `${field} ${JSON.stringify(f.value)} ← "${f.quote}" (${memo})`);
        }
      }
    }
    for (const i of readSchedule(memo, O).items) {
      at(i.date, 'date');
      at(i.title, 'title');
      at(i.kind, 'kind');
      if (i.title) assert.ok(read.text.includes(i.title.value));
    }
    const e = readEvent(memo, O);
    for (const f of [e.date, e.start_time, e.end_time, e.place, e.target, e.capacity, e.supplies]) at(f, 'event');
  }
  assert.ok(values > 300, `확인한 값 ${values}개`);
});

// ── 한 줄에 반 하나(흐름 점검 1217 찾은 것 1번): 빈 줄 없이 줄바꿈 1번으로 나열해도 반마다 하나, 칸이 섞이지 않음 ──

const LVL = ['초', '중', '고'] as const;
/** i 번째 한 줄 반(이름 · 과목 · 학년 · 요일 · 시간 · 개강일이 모두 든 줄) */
function oneLine(i: number, tail = ''): { line: string; grade: string; days: string[]; start: string } {
  const lv = LVL[i % 3];
  const n = (i % 3) + 1;
  const grade = `${lv}${n}`;
  const [subject, kind] = i % 2 ? ['과학', '탐구과학반'] : ['수학', '심화수학반'];
  const days = i % 2 ? ['화', '목'] : ['월', '수'];
  const h = 14 + (i % 7);
  return { line: `${grade} ${kind} ${subject} ${grade} ${days.join('')} ${h}:00~${h + 2}:00 3월 ${2 + (i % 5)}일 개강${tail}`, grade, days, start: `${h}:00` };
}
const rowsOf = (memo: string) => readClasses(memo, O).classes.map(classRowOf);

for (const n of [3, 5, 12]) {
  test(`한 줄 반 ${n}줄(빈 줄 없음): 반 ${n}개 · 이름 · 학년 · 요일 · 시작 시각이 그 줄 값`, () => {
    const lines = Array.from({ length: n }, (_, i) => oneLine(i));
    const rows = rowsOf(lines.map((l) => l.line).join('\n'));
    assert.equal(rows.length, n, JSON.stringify(rows.map((r) => r.name)));
    rows.forEach((r, i) => {
      assert.deepEqual([r.grade, r.days, r.start_time], [lines[i].grade, lines[i].days, lines[i].start], `반 ${i + 1}`);
      assert.ok(r.name.startsWith(lines[i].grade), r.name);
    });
  });
}

test('한 줄 반: 줄 끝 빈칸 · 탭 · CRLF 가 있어도 반마다 하나', () => {
  const lines = Array.from({ length: 4 }, (_, i) => oneLine(i, ['  ', '\t', ' \t ', ''][i]));
  const rows = rowsOf(lines.map((l) => l.line).join('\r\n'));
  assert.deepEqual(rows.map((r) => [r.grade, r.days.join('')]), lines.map((l) => [l.grade, l.days.join('')]));
});

test('한 줄 반과 여러 줄 반(빈 줄로 나눔)이 섞여도 반마다 하나 · 칸이 섞이지 않음', () => {
  const memo = [
    oneLine(0).line,
    oneLine(1).line,
    '',
    '반 이름: [가짜] 중3 내신반',
    '과목: 수학',
    '금 19:00~21:00',
    '',
    oneLine(2).line,
  ].join('\n');
  const rows = rowsOf(memo);
  assert.deepEqual(
    rows.map((r) => [r.name, r.grade, r.days.join(''), r.start_time]),
    [
      [rowsOf(oneLine(0).line)[0].name, '초1', '월수', '14:00'],
      [rowsOf(oneLine(1).line)[0].name, '중2', '화목', '15:00'],
      ['[가짜] 중3 내신반', '중3', '금', '19:00'],
      [rowsOf(oneLine(2).line)[0].name, '고3', '월수', '16:00'],
    ],
  );
});

test('반 이름에 숫자가 든 한 줄 반(수학2반 · 물리1 · A1반)도 반마다 하나', () => {
  const memo = ['중1 수학2반 중1 월수 17:00~19:00', '고2 물리1 심화반 고2 화목 18:00~20:00', '초4 A1반 초4 금 15:00~17:00'].join('\n');
  const rows = rowsOf(memo);
  assert.deepEqual(rows.map((r) => [r.grade, r.days.join(''), r.start_time]), [
    ['중1', '월수', '17:00'],
    ['고2', '화목', '18:00'],
    ['초4', '금', '15:00'],
  ]);
  assert.deepEqual(rows.map((r) => r.name), ['중1 수학2반', '고2 물리1 심화반', '초4 A1반'], '숫자가 든 반 이름도 이름 칸에');
});

// 숫자가 든 반 이름 고정 꼴 10줄(PR 설명과 같은 줄). 마지막 둘은 지어내지 않는다("1반"은 지금처럼 그 낱말만, 이름 없는 줄은 빈칸)
const DIGIT_NAMES: [string, string, string, string, string][] = [
  ['[가짜] 수학2반 중1 월수 17:00~19:00 3월 2일 개강', '수학2반', '중1', '월수', '17:00'],
  ['[가짜] A1반 초6 화목 16:00~18:00', 'A1반', '초6', '화목', '16:00'],
  ['[가짜] 고2 물리1 화목 18:00~20:00', '고2 물리1', '고2', '화목', '18:00'],
  ['[가짜] 초5 심화수학 2반 월수 16:00~18:00', '초5 심화수학 2반', '초5', '월수', '16:00'],
  ['[가짜] S1반 중2 금 19:00~21:00', 'S1반', '중2', '금', '19:00'],
  ['[가짜] 수학 2반(초5) 화목 15:00~17:00', '수학 2반', '초5', '화목', '15:00'],
  ['[가짜] A-1반 중3 토 10:00~12:00', 'A-1반', '중3', '토', '10:00'],
  ['[가짜] 과학탐구반 1 중1 월 17:00~19:00', '과학탐구반 1', '중1', '월', '17:00'],
  ['1반', '1반', '', '', ''],
  ['초5 월수 16:00', '', '초5', '월수', '16:00'],
];

test('숫자가 든 반 이름 고정 꼴 10줄: 반 하나 · 이름 · 학년 · 요일 · 시작 시각, 한 줄씩과 빈 줄 없이 이어 붙인 것이 같음', () => {
  for (const [memo, name, grade, days, start] of DIGIT_NAMES) {
    const rows = rowsOf(memo);
    assert.equal(rows.length, 1, memo);
    assert.deepEqual([rows[0].name, rows[0].grade, rows[0].days.join(''), rows[0].start_time], [name, grade, days, start], memo);
  }
  assert.equal(rowsOf(DIGIT_NAMES[0][0]).at(0)?.start_date, '2027-03-02');
  // 이름이 있는 앞 8줄을 빈 줄 없이 이으면 반 8개, 줄마다 같은 값
  const joined = rowsOf(DIGIT_NAMES.slice(0, 8).map((x) => x[0]).join('\n'));
  assert.deepEqual(joined.map((r) => [r.name, r.grade, r.days.join(''), r.start_time]), DIGIT_NAMES.slice(0, 8).map((x) => x.slice(1)));
});

test('숫자가 든 반 이름: 학년 · 날짜 · 시각 · 정원 · 주 · 교시 · 층 · 학년 나열 속 숫자는 이름에 들지 않는다', () => {
  for (const [memo, name] of [
    ['심화수학반 3층 월수 17:00', '심화수학반'],
    ['심화수학반 2시 월수', '심화수학반'],
    ['과학탐구반 12명 화목 18:00', '과학탐구반'],
    ['심화반 주 2회 화목 18:00', '심화반'],
    ['수학반 3교시 월', '수학반'],
    ['과학반 3월 2일 개강 중1 월수 17:00', '과학반'],
    ['수학2반 2시~4시 중1 월', '수학2반'],
    ['심화반 1, 2 학년 대상', '심화반'],
    ['심화수학반 1 2학년', '심화수학반'],
    ['위반 1건', '위반'],
    ['예비중1 심화반 월수 17:00', '예비중1 심화반'],
  ] as const) {
    assert.deepEqual(rd(memo).names.map((n) => n.value), [name], memo);
  }
});

test('여러 줄 반: 이름 줄 다음 "대상 · 학년" 줄의 학년이 이름 속 학년과 같으면 반 하나, 다르면 지금처럼 둘(섞지 않음)', () => {
  const one = (grade: string, label = '대상', nl = '\n') => ['반 이름: 중2 내신수학반', `${label}: ${grade}`, '요일: 화목', '시간: 18:00~20:00'].join(nl);
  for (const memo of [one('중2'), one('중2', '학년'), one('중2', '대상', '\r\n')]) {
    assert.deepEqual(rowsOf(memo).map((r) => [r.name, r.grade, r.days.join(''), r.start_time, r.end_time]), [['중2 내신수학반', '중2', '화목', '18:00', '20:00']], memo);
  }
  // 학년이 다르면 지금 규칙(새 반) 그대로
  assert.deepEqual(rowsOf(one('중3')).map((r) => [r.name, r.grade, r.days.join('')]), [['중2 내신수학반', '중2', ''], ['', '중3', '화목']]);
  // 빈 줄을 사이에 두면 이름 줄 바로 다음 줄이 아니다 — 지금처럼 둘
  assert.equal(rowsOf('반 이름: 중2 내신수학반\n\n대상: 중2\n요일: 화목\n시간: 18:00~20:00').length, 2);
  // 두 반을 빈 줄로 나누어도 반마다 하나
  const two = `${one('중2')}\n\n반 이름: 중3 심화반\n학년: 중3\n요일: 월수\n시간: 17:00~19:00`;
  assert.deepEqual(rowsOf(two).map((r) => [r.name, r.grade, r.days.join('')]), [['중2 내신수학반', '중2', '화목'], ['중3 심화반', '중3', '월수']]);
});

test('학년 뒤 요일("중2 월, 수"): 학년 숫자를 달("2 월")로 읽지 않고 요일이 모두 남음', () => {
  for (const [memo, days] of [
    ['중2 월, 수 18:00~20:00', ['월', '수']],
    ['초5 월수 16:00', ['월', '수']],
    ['고1 월 수 금 19:00', ['월', '수', '금']],
    ['중3 화·목 17:00', ['화', '목']],
  ] as const) {
    assert.deepEqual(readMemo(memo, O).days.map((d) => d.value), [days], memo);
  }
  // 달 하나만 적은 꼴은 지금처럼 "날 없는 달"
  assert.ok(readMemo('3월 개강', O).unread.some((u) => u.reason === 'noDay'));
});

test('한 줄에 같은 학년 반 둘("중1 월수 17:00, 중1 화목 19:00")은 지금처럼 반 둘(요일 · 시각 뒤에 다시 나온 학년은 새 반)', () => {
  const rows = rowsOf('중1 월수 17:00~19:00, 중1 화목 19:00~21:00');
  assert.deepEqual(rows.map((r) => [r.grade, r.days.join(''), r.start_time]), [
    ['중1', '월수', '17:00'],
    ['중1', '화목', '19:00'],
  ]);
});

// 과목 이름 끝 숫자 + 빈칸 + 요일("화학2 월수"): "2 월"을 날 없는 달로 읽어 "월"을 먹으면 요일이 사라졌다(#194 · #195 채점 "전부터 있던 한계")
test('readClasses: 과목 이름 끝 숫자 뒤 요일("화학2 월수" · "통합과학2 월수금")은 요일로 읽고, 숫자는 반 이름에 남는다', () => {
  const one = (m: string) => {
    const c = readClasses(m, O).classes[0];
    return { days: c?.days?.value ?? null, name: c?.name?.value ?? null, grade: c?.grade?.value ?? null, start: c?.start_time?.value ?? null };
  };
  assert.deepEqual(one('화학2 월수 19:00~21:00'), { days: ['월', '수'], name: '화학2', grade: null, start: '19:00' });
  assert.deepEqual(one('통합과학2 월수금').days, ['월', '수', '금']);
  assert.deepEqual(one('수학1 화목 5시').days, ['화', '목']);
  assert.deepEqual(one('물리학1 토 10:00').days, ['토']);
  assert.deepEqual(one('화학Ⅱ 월수 19:00~21:00').days, ['월', '수']);
  assert.deepEqual(one('화학II 월수').days, ['월', '수']);
  assert.deepEqual(one('중2 수학 월수'), { days: ['월', '수'], name: null, grade: '중2', start: null });
  // 달 읽기 안 "화학2 월"이 달로 남지 않는다
  assert.deepEqual(readMemo('화학2 월수 19:00~21:00', O).unread.map((x) => x.quote), []);
});

test('readClasses: 숫자가 시간 · 인원 · 학년 · 회차이거나 요일 글자가 든 낱말은 그대로(요일로 읽지 않음) · 달은 그대로 달', () => {
  const vals = (m: string) =>
    readClasses(m, O).classes.map((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v && typeof v === 'object' && 'value' in v).map(([k, v]) => [k, (v as { value: unknown }).value])));
  assert.deepEqual(vals('중2 수학 주 2회 정원 2명 2시'), [{ grade: '중2', subject: '수학', start_time: '14:00' }]);
  assert.deepEqual(vals('중2 화학 토론반 5시'), [{ grade: '중2', subject: '과학', name: '토론반', start_time: '17:00' }]);
  assert.deepEqual(vals('금요일반 수학 5시'), [{ days: ['금'], subject: '수학', start_time: '17:00' }]);
  assert.deepEqual(vals('월말 평가 안내 중1 수학'), [{ grade: '중1', subject: '수학' }]);
  // 낱말과 떨어진 "2 월" · 빈칸 없이 붙은 "화학2월" · "과학고4월"은 날 없는 달(읽지 않은 곳)
  const noDay = (m: string) => readMemo(m, O).unread.filter((x) => x.reason === 'noDay').map((x) => x.quote);
  assert.deepEqual(noDay('중1 수학 2 월 개강'), ['2 월']);
  assert.deepEqual(noDay('화학2월 개강'), ['2월']);
  assert.deepEqual(noDay('과학고4월 설명회'), ['4월']);
});

// "물리학"은 과목 낱말 목록에 없고 "물리" 뒤 "학"이 이어져 과목이 비었다("물리학1 토 10:00" — PR #198 보고서 6번)
test('readClasses: 과학 과목 이름(물리 · 물리학 · 화학 · 생명과학 · 지구과학 · 통합과학 + 단계)은 과목 과학, 반 이름은 적힌 대로', () => {
  const vals = (m: string) =>
    readClasses(m, O).classes.map((c) => Object.fromEntries(Object.entries(c).filter(([, v]) => v && typeof v === 'object' && 'value' in v).map(([k, v]) => [k, (v as { value: unknown }).value])));
  assert.deepEqual(vals('물리학 토 10:00'), [{ subject: '과학', days: ['토'], start_time: '10:00' }]);
  assert.deepEqual(vals('물리학1 토 10:00'), [{ name: '물리학1', subject: '과학', days: ['토'], start_time: '10:00' }]);
  assert.deepEqual(vals('물리1'), [{ name: '물리1', subject: '과학' }]);
  assert.deepEqual(vals('생명과학1 화목'), [{ name: '생명과학1', subject: '과학', days: ['화', '목'] }]);
  assert.deepEqual(vals('지구과학1 월수'), [{ name: '지구과학1', subject: '과학', days: ['월', '수'] }]);
  assert.deepEqual(vals('화학1'), [{ name: '화학1', subject: '과학' }]);
  assert.deepEqual(vals('통합과학'), [{ name: '통합과학', subject: '과학' }]);
  // 과목이 아닌 낱말 · 수학 줄은 그대로
  assert.deepEqual(vals('물리치료'), []);
  assert.deepEqual(vals('생명 존중'), []);
  assert.deepEqual(vals('중2 수학 월수 5시'), [{ grade: '중2', subject: '수학', days: ['월', '수'], start_time: '17:00' }]);
});
