/**
 * 실제 시험 12-23 F6(소식지 — 휴대폰으로 찍은 종이 JPG, 모든 자료 [가짜]): 자료의 범위 일정 "2/9~2/11 설 연휴 휴원"이 일정 칸에 첫날만 들어갔다(총괄 지시 msg_22fcfc5ded93 2번).
 * 고침: 서버(verify.ts rangeEnd)가 일정 줄 quote 를 다시 읽어 범위 하나이고 시작이 칸 값과 같으면 끝 날짜(end_date)를 같은 맞대기로 채운다.
 * 화면은 소식지 일정(end) · 본문 일정 표("시작 ~ 끝") · 입시정보 일정(end_date) · 일반 공지 알림 상자(end_date)에 끝 날짜를 넣는다.
 * 네트워크 · 키 없음, 실제 AI 부르지 않음. 고치기 전 코드에서는 단언으로 떨어진다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyExtract } from './verify.ts';
import { emptyEvent, reply } from './test-fixtures.mjs';
import { readExtracted, datesTable, generalFacts, fieldLabel, yellowKeys } from '../../../src/lib/admin/make-from-read.ts';
import { nlFromExtract } from '../../../src/lib/admin/make-from-nl.ts';
import { admissionFrom } from '../../../src/lib/admin/make-from-pass.ts';

/** F6 사진 속 줄(make-from-fixtures/tools/defs.mjs F6 source.lines 가운데 일정 줄) */
const F6_DATES = [
  { date: '2027-02-01', label: '2월 수업 시작', quote: '2/1 2월 수업 시작' },
  { date: '2027-02-09', label: '설 연휴 휴원', quote: '2/9~2/11 설 연휴 휴원' },
  { date: '2027-02-20', label: '단원 평가', quote: '2/20 단원 평가' },
  { date: '2027-02-25', label: '3월 수강료 납부', quote: '2/25~2/28 3월 수강료 납부' },
];
/** 실제 시험과 같은 꼴: 사진만(글자 자료 없음) */
const PHOTO = { source: 'image', text: '', base: '2026-12-22', ourNames: ['송도센터'] };
const serverOut = (dates, ctx = PHOTO) => verifyExtract(reply({ kind_suggest: 'newsletter', facts: { classes: [], event: emptyEvent(), dates } }), ctx).extracted;
const v = (f) => (f && f.status !== 'empty' ? f.value : '');

test('실제 시험 12-23 F6 서버: 범위 일정 줄은 끝 날짜도 채운다(같은 quote 를 다시 읽은 값 · 사진이라 확인 필요), 하루 일정은 끝 날짜 빈 칸', () => {
  const x = serverOut(F6_DATES);
  assert.deepEqual(
    x.facts.dates.map((d) => [v(d.date), v(d.end_date), d.end_date?.status ?? '없음']),
    [
      ['2027-02-01', '', 'empty'],
      ['2027-02-09', '2027-02-11', 'check'],
      ['2027-02-20', '', 'empty'],
      ['2027-02-25', '2027-02-28', 'check'],
    ],
  );
  assert.equal(x.facts.dates[1].end_date.quote.replace(/\s/g, ''), '2/9~2/11설연휴휴원');
});

test('실제 시험 12-23 F6 서버: 끝 날짜는 자료 글자에서만 — 범위가 아닌 줄 · 날짜 둘 · 글자 자료에 없는 줄은 채우지 않는다', () => {
  const memo = { source: 'memo', text: '[가짜] 2월 소식\n2/9 설 연휴 휴원\n2/9 설날, 2/11 보충 수업\n2/25~2/28 3월 수강료 납부', base: '2026-12-22', ourNames: [] };
  const x = serverOut(
    [
      { date: '2027-02-09', label: '설 연휴 휴원', quote: '2/9 설 연휴 휴원' },
      { date: '2027-02-09', label: '설날', quote: '2/9 설날, 2/11 보충 수업' },
      { date: '2027-02-25', label: '3월 수강료 납부', quote: '2/25~2/28 3월 수강료 납부' },
      { date: '2027-02-09', label: '설 연휴', quote: '2/9~2/12 설 연휴' },
    ],
    memo,
  );
  assert.deepEqual(
    x.facts.dates.map((d) => [v(d.date), v(d.end_date)]),
    [
      ['2027-02-09', ''],
      ['2027-02-25', '2027-02-28'],
    ],
    '날짜 둘(2/9 · 2/11)이 든 줄은 시작 날짜부터 읽지 못해 버리고(지금과 같음), 자료에 없는 "2/9~2/12" 줄도 통째로 버린다',
  );
});

test('실제 시험 12-23 F6 화면: 소식지 일정 칸 · 본문 일정 표 · 입시정보 일정 · 일반 공지 알림 상자에 끝 날짜가 들어간다', () => {
  const x = readExtracted(JSON.parse(JSON.stringify(serverOut(F6_DATES))));
  const nl = nlFromExtract(x, '2027-02');
  assert.deepEqual(
    nl.data.events.map((e) => [e.start, e.end, e.title]),
    [
      ['2027-02-01', '', '2월 수업 시작'],
      ['2027-02-09', '2027-02-11', '설 연휴 휴원'],
      ['2027-02-20', '', '단원 평가'],
      ['2027-02-25', '2027-02-28', '3월 수강료 납부'],
    ],
  );
  assert.ok(nl.yellow.includes('nl.e.1.start'), nl.yellow.join(' '));
  const table = datesTable(x);
  assert.ok(table.includes('2027-02-09 ~ 2027-02-11'), table);
  assert.ok(table.includes('2027-02-25 ~ 2027-02-28'), table);
  const adm = admissionFrom(x, '', true);
  assert.deepEqual(
    adm.templateData.schedules.map((s) => [s.start_date, s.end_date]),
    [
      ['2027-02-01', ''],
      ['2027-02-09', '2027-02-11'],
      ['2027-02-20', ''],
      ['2027-02-25', '2027-02-28'],
    ],
  );
  // 노란 칸 · 칸 이름
  assert.ok(yellowKeys(x, 'general_notice').includes('d.1.end_date'));
  assert.equal(fieldLabel('d.1.end_date'), '일정 2 끝 날짜');
  // 일반 공지: 날짜 줄이 하나(범위)면 알림 상자에 시작 · 끝
  const one = readExtracted(JSON.parse(JSON.stringify(serverOut([F6_DATES[1]]))));
  const g = generalFacts(one, '[가짜] 설 연휴 휴원');
  assert.equal(g?.start_date, '2027-02-09');
  assert.equal(g?.end_date, '2027-02-11');
});

test('실제 시험 12-23 F6 화면: 끝 날짜가 없는 예전 결과(end_date 없음)는 지금처럼 하루 일정', () => {
  const old = JSON.parse(JSON.stringify(serverOut(F6_DATES)));
  for (const d of old.facts.dates) delete d.end_date;
  const x = readExtracted(old);
  assert.deepEqual(
    nlFromExtract(x, '2027-02').data.events.map((e) => e.end),
    ['', '', '', ''],
  );
  assert.ok(!datesTable(x).includes('~'));
});
