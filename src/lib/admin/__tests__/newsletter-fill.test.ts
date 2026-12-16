/**
 * 입력 쉽게 W-D 단위 시험 — 소식지 지난달 가져오기(prevCopy · prevText) · 일정 한 줄 메모 → 일정 줄(planScheduleFill · scheduleFillFromMemo) ·
 * 노란 칸(nlOpenGuesses · nlPendingOf · nlMarksFrom · remapNlMarks). 입력은 모두 직접 지은 [가짜] 메모 · 자료.
 *
 * 실행: node --test src/lib/admin/__tests__/newsletter-fill.test.ts (editor.test.ts 가 불러 CI 단위 시험에도 든다)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingFrom } from '../editor/memo-fill.ts';
import {
  NL_FILL_TEXT,
  emptyCard,
  emptyEvent,
  emptyNl,
  eventFieldValue,
  nlData,
  nlFrom,
  nlMarkKey,
  nlMarkState,
  nlMarksFrom,
  nlOpenGuesses,
  nlPendingOf,
  prevCopy,
  prevText,
  remapNlMarks,
  scheduleFillFromMemo,
  type NlInput,
} from '../editor/newsletter.ts';
import { NL_LIMITS, validateNewsletter } from '../../post-newsletter.ts';

const MONTH = '2027-03';

function prevNl(): NlInput {
  return nlFrom({
    month: '2027-02',
    weeks: [
      { start: '2027-02-01', end: '2027-02-07' },
      { start: '2027-02-08', end: '2027-02-14' },
      { start: '2027-02-15', end: '2027-02-21' },
    ],
    pay: { start: '2027-02-01', end: '2027-02-05', text: '[가짜] 2월 수강료 납부' },
    holidays: [{ date: '2027-02-08', name: '설날', open: false }],
    events: [{ start: '2027-02-20', end: '', kind: 'exam', title: '[가짜] 단원 평가', target: '', note: '' }],
    cards: [
      { title: '[가짜] 반 시간표', period: '매월', target: '', desc: '', table: { head: ['반', '요일'], rows: [['[가짜] A', '월']] }, monthly: true },
      { title: '[가짜] 2월 특강', period: '2월', target: '', desc: '', table: null, monthly: false },
      { title: '[가짜] 상담 안내', period: '', target: '', desc: '[가짜] 설명', table: null, monthly: true },
    ],
  });
}

test('W-D 지난달 가져오기: 주차 수(날짜 비움) · 납부 문구(날짜 비움) · 매월 사용 카드만 — 일정 · 공휴일은 가져오지 않음', () => {
  const cur = emptyNl(MONTH);
  const prev = prevNl();
  const r = prevCopy(cur, prev);
  assert.equal(r.weeks, 3);
  assert.deepEqual(r.next.weeks, [
    { start: '', end: '' },
    { start: '', end: '' },
    { start: '', end: '' },
  ]);
  assert.equal(r.pay, true);
  assert.deepEqual(r.next.pay, { start: '', end: '', text: '[가짜] 2월 수강료 납부' });
  assert.deepEqual(
    r.next.cards.map((c) => c.title),
    ['[가짜] 반 시간표', '[가짜] 상담 안내'],
  );
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.next.events, []);
  assert.deepEqual(r.next.holidays, []);
  // 지난 소식지 자료를 바꾸지 않는다(표도 복사본)
  r.next.cards[0].table!.rows[0][0] = '바뀜';
  assert.equal(prev.cards[0].table!.rows[0][0], '[가짜] A');
  assert.equal(cur.cards.length, 0, '지금 입력 값을 바로 바꿨습니다');
  const text = prevText(r, '2027-02');
  assert.match(text, /^2027년 2월 소식지에서 가져왔습니다: 학사 주차 3개\(날짜는 비움\) · 수강료 납부 문구\(날짜는 비움\) · 소식 카드 2개\./);
  assert.match(text, /"매월 사용"이 아닌 카드 1개는 가져오지 않았습니다/);
  assert.match(text, /일정 · 공휴일은 달마다 달라 가져오지 않습니다/);
});

test('W-D 지난달 가져오기: 이미 넣은 값은 덮어쓰지 않음 · 같은 제목 카드는 건너뜀 · 상한', () => {
  const cur = emptyNl(MONTH);
  cur.weeks = [{ start: '2027-03-01', end: '2027-03-07' }];
  cur.pay.text = '[가짜] 이번 달 문구';
  cur.cards = [{ ...emptyCard(), title: '[가짜] 반 시간표' }];
  const r = prevCopy(cur, prevNl());
  assert.equal(r.weeks, 0);
  assert.deepEqual(r.next.weeks, [{ start: '2027-03-01', end: '2027-03-07' }]);
  assert.equal(r.pay, false);
  assert.equal(r.next.pay.text, '[가짜] 이번 달 문구');
  assert.equal(r.same, 1);
  assert.equal(r.cards, 1);
  assert.deepEqual(
    r.next.cards.map((c) => c.title),
    ['[가짜] 반 시간표', '[가짜] 상담 안내'],
  );

  const full = emptyNl(MONTH);
  full.weeks = [{ start: '', end: '' }];
  full.pay.text = '[가짜] 문구';
  full.cards = Array.from({ length: NL_LIMITS.cards }, (_, k) => ({ ...emptyCard(), title: `[가짜] 카드 ${k}` }));
  const f = prevCopy(full, prevNl());
  assert.equal(f.cards, 0);
  assert.equal(f.full, 2);
  assert.equal(f.next.cards.length, NL_LIMITS.cards);
  assert.match(prevText(f, '2027-02'), /새로 가져올 값이 없습니다/);
});

test('W-D 일정 메모: 한 줄에 하나 → 일정 줄(날짜 · 종류 · 내용은 메모 글자 그대로, 고른 달 안은 연도 짐작 아님)', () => {
  const memo = '3/2 새 학기 개강\n3/20 단원 평가\n3월 15일~17일 휴원\n상담 주간 안내';
  const r = scheduleFillFromMemo(memo, [], MONTH);
  assert.equal(r.status, 'read');
  const p = r.plan!;
  assert.equal(p.added, 3);
  assert.equal(p.guesses, 0);
  assert.deepEqual(
    p.events.map((e) => [e.start, e.end, e.kind, e.title, e.target, e.note]),
    [
      ['2027-03-02', '', 'term', '새 학기 개강', '', ''],
      ['2027-03-20', '', 'exam', '단원 평가', '', ''],
      ['2027-03-15', '2027-03-17', 'closed', '휴원', '', ''],
    ],
  );
  // 날짜 없는 줄은 넣지 않고 알린다
  assert.equal(p.notes.length, 1);
  assert.match(p.notes[0], /"상담 주간 안내" — 날짜가 없어 일정으로 읽지 않았습니다/);
  // 표시: 출처(메모 글자 그대로), 노란 칸 없음
  const m0 = p.marks.get(0)!;
  assert.equal(m0.date!.state, 'filled');
  assert.equal(m0.date!.quote, '3/2 새 학기 개강');
  assert.equal(m0.kind!.quote, '개강');
  assert.equal(m0.title!.value, '새 학기 개강');
  assert.deepEqual(nlOpenGuesses(p.marks, p.events), []);
  // 넣은 자료는 검증에서 일정 칸 문제가 없다(종류 · 날짜 · 내용 모두 있음)
  const v = validateNewsletter(nlData({ ...emptyNl(MONTH), events: p.events }), `${MONTH}-01`);
  assert.equal(v.ok, true, JSON.stringify(v.problems));
});

test('W-D 일정 메모: 종류 낱말이 섞인 줄은 종류 칸도 노란 칸(종류 짐작) — 낱말 하나뿐인 줄은 확정', () => {
  const memo = '3/12 영재원 대비 설명회 (모의 면접 포함)\n3/20 단원 평가\n3/5 발표회 리허설, 휴원 아님';
  const p = scheduleFillFromMemo(memo, [], MONTH).plan!;
  assert.deepEqual(p.events.map((e) => [e.start, e.kind]), [['2027-03-12', 'event'], ['2027-03-20', 'exam'], ['2027-03-05', 'event']]);
  assert.equal(p.marks.get(0)!.kind!.state, 'guess');
  assert.deepEqual(p.marks.get(0)!.kind!.guess, ['kind']);
  assert.equal(p.marks.get(1)!.kind!.state, 'filled');
  assert.equal(p.marks.get(2)!.kind!.state, 'guess');
  assert.equal(p.guesses, 2);
  assert.deepEqual(nlOpenGuesses(p.marks, p.events), [{ i: 2, f: 'kind' }, { i: 0, f: 'kind' }]);
  // 종류를 손으로 고르면 노란 칸이 풀린다
  const ev = p.events.map((e, i) => (i === 0 ? { ...e, kind: 'exam' as const } : e));
  assert.deepEqual(nlOpenGuesses(p.marks, ev), [{ i: 2, f: 'kind' }]);
});

test('W-D 일정 메모: 한 줄에 날짜 둘 · 종류 낱말 없음(메모에 없음) · 요일 다름(노란 칸) · 달 밖 · 전화번호', () => {
  const memo = '3/2 개강, 3/20 단원평가\n3/9 반 편성 안내\n3/3(월) 특강\n4/2 설명회\n3/25 보강 010-1234-5678';
  const p = scheduleFillFromMemo(memo, [], MONTH).plan!;
  assert.deepEqual(
    p.events.map((e) => [e.start, e.kind, e.title]),
    [
      ['2027-03-02', 'term', '개강'],
      ['2027-03-20', 'exam', '단원평가'],
      ['2027-03-09', '', '반 편성 안내'],
      ['2027-03-03', 'event', '특강'],
      ['2027-03-25', '', ''],
    ],
  );
  // 종류 낱말이 없으면 비우고 "메모에 없음"
  assert.equal(p.marks.get(2)!.kind!.state, 'missing');
  // 2027-03-03 은 수요일 — 메모의 (월)과 달라 노란 칸
  assert.equal(p.guesses, 1);
  assert.deepEqual(p.marks.get(3)!.date!.guess, ['weekday']);
  assert.deepEqual(nlOpenGuesses(p.marks, p.events), [{ i: 3, f: 'date' }]);
  // 고른 달 밖은 넣지 않음, 전화번호가 든 내용은 내용 칸에 넣지 않음(일정은 넣고 내용 비움)
  assert.ok(p.notes.some((x) => x === NL_FILL_TEXT.outside('4/2 설명회', MONTH)));
  assert.ok(p.notes.some((x) => x.startsWith('"3/25 보강 010-1234-5678" — 전화번호')));
  assert.equal(p.marks.get(4)!.title!.state, 'missing');
  assert.ok(!JSON.stringify(p.events).includes('010'), '전화번호가 일정에 들어갔습니다');
});

test('W-D 일정 메모: 이미 있는 같은 일정은 넣지 않음 · 손으로 넣은 일정은 그대로 · 상한', () => {
  const have = [{ ...emptyEvent('2027-03-02'), kind: 'term', title: '개강', target: '[가짜] 전체' }];
  const p = scheduleFillFromMemo('3/2 개강\n3/20 단원평가', have, MONTH).plan!;
  assert.equal(p.dup, 1);
  assert.equal(p.added, 1);
  assert.equal(p.events[0].target, '[가짜] 전체');
  assert.equal(p.marks.has(0), false, '손으로 넣은 일정에 메모 표시가 붙었습니다');
  assert.equal(p.marks.has(1), true);
  assert.equal(NL_FILL_TEXT.result(p.added, 0, p.dup, false), '일정 1건을 넣었습니다. 이미 넣은 일정과 같은 1건은 넣지 않았습니다.');

  const many = Array.from({ length: NL_LIMITS.events - 1 }, (_, k) => ({ ...emptyEvent(`2027-03-0${(k % 9) + 1}`), kind: 'event', title: `[가짜] ${k}` }));
  const q = scheduleFillFromMemo('3/10 개강\n3/11 평가\n3/12 특강', many, MONTH).plan!;
  assert.equal(q.added, 1);
  assert.equal(q.events.length, NL_LIMITS.events);
  assert.ok(q.notes.includes(NL_FILL_TEXT.full(NL_LIMITS.events)));
});

test('W-D 일정 메모: 달을 고르지 않음 · 빈 메모 · 날짜 없는 메모 · 상대 날짜', () => {
  assert.equal(scheduleFillFromMemo('3/2 개강', [], '').status, 'month');
  assert.equal(scheduleFillFromMemo('  \n ', [], MONTH).status, 'empty');
  const none = scheduleFillFromMemo('개강 안내', [], MONTH);
  assert.equal(none.status, 'nothing');
  assert.equal(none.plan, null);
  const rel = scheduleFillFromMemo('다음 주 화요일 개강', [], MONTH);
  assert.equal(rel.status, 'nothing');
  assert.ok(rel.notes.some((x) => x.includes('날짜로 바꾸지 않습니다')));
});

test('W-D 고른 달이 오늘보다 앞이어도 그 달의 해로 읽는다(연도 없는 날짜)', () => {
  const p = scheduleFillFromMemo('12/5 기말 평가', [], '2026-12').plan!;
  assert.equal(p.events[0].start, '2026-12-05');
  assert.equal(p.guesses, 0);
});

test('W-D 노란 칸: 값을 고치면 사라짐 · [맞음] · 보관본(원문 조각 없음) · 빼기 뒤 자리 옮김', () => {
  const p = scheduleFillFromMemo('3/2 개강\n3/3(월) 특강\n3/20 평가', [], MONTH).plan!;
  const marks = p.marks;
  const events = p.events;
  assert.equal(nlMarkState(marks, events, 1, 'date'), 'guess');
  // 보관본: 칸 이름 · 값 · 짐작 종류만(메모 글자 없음). W-C pendingFrom 은 소식지 칸 이름을 받지 않는다(서로 섞이지 않음)
  const pend = nlPendingOf(marks, events);
  assert.deepEqual(pend, [{ key: nlMarkKey(1, 'date'), value: '2027-03-03~', guess: ['weekday'] }]);
  assert.ok(!JSON.stringify(pend).includes('특강'));
  assert.deepEqual(pendingFrom(pend), []);
  // 새로 고침 뒤 되살림
  const back = nlMarksFrom(JSON.parse(JSON.stringify(pend)));
  assert.equal(nlMarkState(back, events, 1, 'date'), 'guess');
  assert.deepEqual(nlMarksFrom([{ key: 'nl.1.date', value: 'x', guess: ['nope'] }, { key: '0.name', value: 'x', guess: ['pm'] }, null]).size, 0);
  // 첫 일정을 빼면 표시가 그 일정을 따라 한 자리 앞으로
  const moved = remapNlMarks(marks, [1, 2]);
  const left = events.slice(1);
  assert.deepEqual(nlOpenGuesses(moved, left), [{ i: 0, f: 'date' }]);
  // 날짜를 고치면 노란 칸이 사라진다
  const fixed = events.map((e) => ({ ...e }));
  fixed[1].start = '2027-03-01';
  assert.equal(nlMarkState(marks, fixed, 1, 'date'), null);
  assert.deepEqual(nlOpenGuesses(marks, fixed), []);
  // [맞음]
  marks.get(1)!.date!.state = 'filled';
  assert.deepEqual(nlOpenGuesses(marks, events), []);
  assert.equal(eventFieldValue(events[0], 'date'), '2027-03-02~');
});
