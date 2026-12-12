/**
 * ai-extract 맞대기 검사 시험(계획서 1-4 규칙 1~4 · 1-5 사실 지키기 · 1-11 "지어낸 값 0"). 네트워크 · 키 없음.
 * 실행: node --test supabase/functions/ai-extract/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkClaim } from '../../../src/lib/admin/memo-parse.ts';
import { checkField, daysIn, datesIn, gradesIn, hasPrivacy, inSource, otherOrgs, timesIn, todayKst, verifyExtract } from './verify.ts';
import { emptyClass, emptyEvent, M1, reply } from './test-fixtures.mjs';

const BASE = '2026-12-12';
const memoCtx = (text) => ({ source: 'memo', text, base: BASE, ourNames: ['송도센터'] });
const F = (value, quote) => ({ value, quote });

test('오늘(한국 날짜): UTC 15:00 이후는 다음 날', () => {
  assert.equal(todayKst(Date.UTC(2026, 11, 12, 14, 59)), '2026-12-12');
  assert.equal(todayKst(Date.UTC(2026, 11, 12, 15, 0)), '2026-12-13');
});

test('규칙 1: quote 는 자료에 글자 그대로 있어야(앞뒤 빈칸 · 줄바꿈 · 빈칸 덩어리만 무시)', () => {
  const src = '[가짜] 3월 2일 개강\n중1   심화수학';
  assert.equal(inSource(src, '3월 2일'), true);
  assert.equal(inSource(src, '  개강 중1 심화수학 '), true, '줄바꿈 · 빈칸 덩어리는 빈칸 하나로');
  assert.equal(inSource(src, '3월2일'), false, '빈칸을 지운 꼴은 글자가 다르다');
  assert.equal(inSource(src, '3월 3일'), false);
  assert.equal(inSource(src, ''), false);
  const r = checkField('date', F('2027-03-03', '3월 3일'), memoCtx(src));
  assert.deepEqual([r.value, r.status, r.problem], ['', 'empty', 'not_in_source']);
  assert.deepEqual(checkField('grade', F('중1', ''), memoCtx(src)).problem, 'no_quote');
});

test('규칙 2: 값은 quote 에서 다시 만들고, AI 값과 다르면 빈칸', () => {
  const ctx = memoCtx(M1);
  assert.deepEqual(checkField('grade', F('중2', '중1'), ctx).problem, 'mismatch');
  assert.deepEqual(checkField('start_time', F('05:00', '5시~7시'), ctx).problem, 'mismatch', '오후로 읽는 규칙과 다름');
  assert.deepEqual(checkField('days', F('화,수', '화목'), ctx).problem, 'mismatch');
  assert.deepEqual(checkField('date', F('2026-03-02', '3월 2일'), ctx).problem, 'mismatch', '연도 짐작 규칙과 다름');
  assert.deepEqual(checkField('class_name', F('중1 심화과학', '중1 심화수학'), ctx).problem, 'mismatch');
  assert.deepEqual(checkField('grade', F('중1', '심화수학'), ctx).problem, 'unreadable');
  // 값이 둘 이상 든 quote
  const two = memoCtx('[가짜] 중1 중2 수학');
  assert.deepEqual(checkField('grade', F('중1', '중1 중2'), two).problem, 'ambiguous');
  // 통과하면 AI 값 모양이 아니라 다시 만든 값(요일 "화요일, 목요일" → ["화","목"])
  const ok = checkField('days', F('화요일, 목요일', '화목'), ctx);
  assert.deepEqual([ok.value, ok.status], [['화', '목'], 'ok']);
});

test('규칙 3: 연도 없는 날짜 · 오전/오후 없는 1~9시는 짐작(노란 칸), 적힌 것은 짐작 없음', () => {
  const ctx = memoCtx(M1);
  const d = checkField('date', F('2027-03-02', '3월 2일'), ctx);
  assert.deepEqual([d.value, d.status, d.guess], ['2027-03-02', 'guess', ['year']]);
  const t = checkField('start_time', F('17:00', '5시~7시'), ctx);
  assert.deepEqual([t.value, t.status, t.guess], ['17:00', 'guess', ['pm']]);
  const full = memoCtx('[가짜] 2027-03-02 17:00-19:00');
  assert.deepEqual(checkField('date', F('2027-03-02', '2027-03-02'), full).status, 'ok');
  assert.deepEqual(checkField('end_time', F('19:00', '17:00-19:00'), full).status, 'ok');
});

test('규칙 4: 과목은 수학 · 과학만, 반 이름에 다른 과목이 들면 빈칸', () => {
  const ctx = memoCtx('[가짜] 중1 영어 심화반, 중2 과학반');
  assert.deepEqual(checkField('subject', F('영어', '영어'), ctx).problem, 'other_subject');
  assert.deepEqual(checkField('class_name', F('중1 영어 심화반', '중1 영어 심화반'), ctx).problem, 'other_subject');
  assert.deepEqual(checkField('subject', F('과학', '과학반'), ctx).status, 'ok');
});

test('규칙 2 의 다시 읽기는 화면 규칙 읽기(memo-parse checkClaim)와 같은 값 · 같은 짐작을 낸다', () => {
  const cases = [
    ['3월 2일 개강 중1 심화수학 화목 5시~7시', [['date', 'start_date', '2027-03-02', '3월 2일'], ['grade', 'grade', '중1', '중1'], ['days', 'days', '화,목', '화목'], ['start_time', 'start_time', '17:00', '5시~7시'], ['end_time', 'end_time', '19:00', '5시~7시']]],
    ['중1 수학 심화반 화,목 저녁 5~7 / 개강 3/2쯤', [['date', 'start_date', '2027-03-02', '3/2'], ['days', 'days', '화,목', '화,목'], ['start_time', 'start_time', '17:00', '저녁 5~7'], ['end_time', 'end_time', '19:00', '저녁 5~7']]],
    ['예비중1 월~금 오후 2시~4시 2027년 1월 4일~8일', [['grade', 'grade', '중1', '예비중1'], ['days', 'days', '월,화,수,목,금', '월~금'], ['start_time', 'start_time', '14:00', '오후 2시~4시'], ['date', 'start_date', '2027-01-04', '2027년 1월 4일~8일'], ['end_date', 'end_date', '2027-01-08', '2027년 1월 4일~8일']]],
    ['중학교 1학년~2학년 토요일 10시반', [['grade', 'grade', '중1~중2', '중학교 1학년~2학년'], ['days', 'days', '토', '토요일'], ['start_time', 'start_time', '10:30', '10시반']]],
  ];
  for (const [memo, claims] of cases) {
    for (const [kind, field, value, quote] of claims) {
      const ours = checkField(kind, F(value, quote), memoCtx(memo));
      const theirs = checkClaim(memo, field, { value: kind === 'days' ? value.split(',') : value, quote }, { base: BASE });
      assert.equal(theirs.ok, true, `${memo} ${field}: memo-parse ${JSON.stringify(theirs)}`);
      assert.notEqual(ours.status, 'empty', `${memo} ${field}: ${ours.problem}`);
      assert.deepEqual(ours.value, theirs.value, `${memo} ${field}`);
      const g = theirs.guess.filter((x) => x !== 'approx');
      assert.deepEqual([...ours.guess].sort(), [...g].sort(), `${memo} ${field} 짐작`);
    }
  }
});

test('읽기 조각: 숫자 · 전화 · 다른 글자를 시각 · 날짜 · 요일로 읽지 않는다', () => {
  assert.deepEqual(timesIn('1-2'), []);
  assert.deepEqual(daysIn('수학 과학'), []);
  assert.deepEqual(daysIn('화요일 목요일'), [['화', '목']], '"요일"의 일은 일요일이 아님');
  assert.deepEqual(datesIn('2월 30일', BASE), [null]);
  assert.deepEqual(gradesIn('고4'), [null]);
  assert.deepEqual(gradesIn('중3~중1'), [null]);
});

test('개인정보 모양: 전화 · 이메일 · 주민번호 · 가린 표시 · 호칭 붙은 이름', () => {
  for (const s of ['010-1234-5678', '문의 a@b.kr', '900101-1234567', '[학생] 발표', '노가비 학생이 발표']) assert.equal(hasPrivacy(s), true, s);
  for (const s of ['3층 강의실', '중1~2 학부모', '2027-03-02', '17:00', '[가짜] 심화반']) assert.equal(hasPrivacy(s), false, s);
});

test('다른 기관 이름: 우리 센터 밖의 ~학원 · ~아카데미 · ~교습소 · ~공부방, 일반 말은 뺀다', () => {
  assert.deepEqual(otherOrgs('[가짜] 가짜비교수학학원 · 가나아카데미 · 우리 학원 · 수학학원 · 보습학원', ['송도센터']), ['가짜비교수학학원', '가나아카데미']);
  assert.deepEqual(otherOrgs('와이즈만송도학원 안내', ['와이즈만송도학원']), []);
});

test('지어낸 값 0: 자료에 없는 quote · 표 칸 · 일정은 하나도 칸에 들어가지 않는다', () => {
  const c = emptyClass();
  c.start_date = F('2027-12-25', '12월 25일 개강');
  c.grade = F('중1', '중1');
  const v = verifyExtract(
    reply({
      points: [{ text: '가짜 응답입니다. 새 반을 안내합니다.', quotes: ['자료에 없는 글자', '중1 심화수학'] }],
      tables: [{ caption: '가짜 응답 표', head: ['반', '시간'], rows: [['중1 심화수학', '5시~7시'], ['고3 없는 반', '9시']] }],
      facts: { classes: [c], event: emptyEvent(), dates: [{ date: '2027-01-01', label: '없는 일정', quote: '1월 1일 없는 일정' }] },
    }),
    memoCtx(M1),
  );
  const e = v.extracted;
  assert.equal(e.facts.classes[0].start_date.value, '');
  assert.equal(e.facts.classes[0].start_date.problem, 'not_in_source');
  assert.equal(e.facts.classes[0].grade.value, '중1');
  assert.equal(e.facts.dates.length, 0, '빈 날짜 일정은 버린다');
  assert.deepEqual(e.points[0].quotes, ['중1 심화수학']);
  assert.equal(e.points[0].grounded, true);
  assert.deepEqual(e.tables[0].rows, [['중1 심화수학', '5시~7시'], ['', '']].filter((r) => r.some(Boolean)));
  assert.equal(v.rejected_quotes, 6, 'quote 1 · 표 칸 2 · 개강일 1 · 일정(날짜 · 이름) 2');
  assert.deepEqual(e.tables[0].head, ['반', '시간'], '머리 칸 이름은 숫자 없는 짧은 이름이면 자료에 없어도 남긴다');
  // 남은 모든 칸 값 · 표 칸 · quote 가 자료에 글자 그대로 있다
  const strings = [
    ...e.points.flatMap((p) => p.quotes),
    ...e.tables.flatMap((t) => t.rows.flat()).filter(Boolean),
    ...e.facts.classes.flatMap((x) => Object.values(x).filter((f) => f.status !== 'empty').map((f) => f.quote)),
  ];
  for (const s of strings) assert.equal(inSource(M1, s), true, s);
});

test('파일(PDF · 사진): 맞댈 글이 없어 칸은 "확인 필요"(check), 개인정보 모양 칸 · 문장 · 표 칸은 빈칸', () => {
  for (const source of ['pdf', 'image']) {
    const ev = emptyEvent();
    ev.date = F('2027-01-16', '1월 16일(토) 오전 10시 30분');
    ev.start_time = F('10:30', '1월 16일(토) 오전 10시 30분');
    ev.place = F('3층 강의실', '장소: 3층 강의실');
    ev.target = F('노가비 학생', '대상: 노가비 학생');
    ev.capacity = F('30', '정원 30명 · 문의 010-9876-5432');
    const v = verifyExtract(
      reply({
        title: '가짜 응답 설명회 안내',
        points: [{ text: '가짜 응답입니다. 문의는 010-1111-2222 로 받습니다.', quotes: [] }, { text: '가짜 응답입니다. 수업 방향을 나눕니다.', quotes: ['설명회'] }],
        tables: [{ caption: '가짜 응답 연락처', head: ['담당', '연락처'], rows: [['[가짜] 담당', '010-1234-5678'], ['메일', 'a@b.kr']] }],
        facts: { classes: [], event: ev, dates: [] },
        omitted: ['담당 노가비 학생 연락처', '[가짜] 결석 규정'],
      }),
      { source, text: '', base: BASE, ourNames: ['송도센터'] },
    );
    const e = v.extracted;
    assert.deepEqual([e.facts.event.date.value, e.facts.event.date.status], ['2027-01-16', 'check'], source);
    assert.deepEqual([e.facts.event.start_time.value, e.facts.event.start_time.status], ['10:30', 'check']);
    assert.equal(e.facts.event.place.status, 'check');
    assert.deepEqual([e.facts.event.target.value, e.facts.event.target.problem], ['', 'privacy']);
    assert.deepEqual([e.facts.event.capacity.value, e.facts.event.capacity.problem], ['', 'privacy']);
    assert.equal(e.points.length, 1, '개인정보가 든 요점은 비워 버린다');
    assert.equal(e.points[0].grounded, false);
    assert.deepEqual(e.tables[0].rows, [['[가짜] 담당', ''], ['메일', '']]);
    assert.deepEqual(e.omitted, ['[가짜] 결석 규정']);
    const json = JSON.stringify(e);
    for (const s of ['010-', 'a@b.kr', '노가비']) assert.equal(json.includes(s), false, `${source}: ${s}`);
    assert.ok(v.blanked.some((b) => b.problem === 'privacy'));
    assert.equal(JSON.stringify(v.blanked).includes('010'), false, 'blanked 에는 글자를 남기지 않는다');
  }
});

test('상한: 요점 3 · 소제목 4 · 표 2 · 표 줄 12 · 칸 6 · 반 20 · 일정 30 · 뺀 것 20 을 넘으면 버리고 수를 남긴다', () => {
  const src = '[가짜] 중1 화목 3월 2일 개강 안내 '.repeat(5);
  const q = '[가짜] 중1';
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const v = verifyExtract(
    reply({
      points: many(5, () => ({ text: '가짜 응답입니다.', quotes: [q] })),
      sections: many(6, () => ({ heading: '가짜 응답', paragraphs: ['가짜 응답입니다.'], quotes: [q] })),
      tables: many(4, () => ({ caption: '가짜 응답 표', head: many(8, () => q), rows: many(20, () => many(8, () => q)) })),
      facts: {
        classes: many(25, () => ({ ...emptyClass(), grade: F('중1', '중1') })),
        event: emptyEvent(),
        dates: many(35, () => ({ date: '2027-03-02', label: '개강', quote: '3월 2일 개강' })),
      },
      omitted: many(30, (i) => `가짜 응답 뺀 것 ${i}`),
    }),
    memoCtx(src),
  );
  const e = v.extracted;
  assert.deepEqual(
    [e.points.length, e.sections.length, e.tables.length, e.tables[0].rows.length, e.tables[0].head.length, e.tables[0].rows[0].length, e.facts.classes.length, e.facts.dates.length, e.omitted.length],
    [3, 4, 2, 12, 6, 6, 20, 30, 20],
  );
  assert.deepEqual(v.trimmed, { points: 2, sections: 2, tables: 2, rows: 16, cols: 2 * 2 + 2 * 12 * 2, classes: 5, dates: 5, omitted: 10 });
});

test('문장 검사: 숫자 · 요일 · 서식 · 금지 문구 · 본사 실적은 막고(rejected), 자료에 있는 학년 낱말은 허용', () => {
  const bad = verifyExtract(reply({ title: '가짜 응답 3월 2일 개강 안내', points: [{ text: '매주 화요일 저녁 수업!! 최고의 강사진', quotes: [] }] }), memoCtx(M1));
  assert.equal(bad.passed, false);
  const rules = new Set(bad.hits.filter((h) => h.level === 'block').map((h) => h.rule));
  for (const r of ['digit', 'day_time', 'banned']) assert.ok(rules.has(r), r);
  assert.ok(bad.hits.some((h) => h.field === 'points'));
  const hq = verifyExtract(reply({ title: '가짜 응답 전국 합격 120명', points: [] }), memoCtx(M1));
  assert.ok(hq.hits.some((h) => h.rule === 'hq_result'));
  const ok = verifyExtract(
    reply({ title: '가짜 응답 중1 심화수학 새 반', points: [{ text: '가짜 응답입니다. 중1 심화수학 반을 엽니다.', quotes: ['중1 심화수학'] }], sections: [] }),
    memoCtx(M1),
  );
  assert.equal(ok.passed, true, JSON.stringify(ok.hits));
  assert.ok(ok.allowed.some((a) => a.token.includes('중1')));
  // 자료에 없는 학년은 허용하지 않는다
  const notIn = verifyExtract(reply({ title: '가짜 응답 고3 새 반' }), memoCtx(M1));
  assert.equal(notIn.passed, false);
  // 요점 하나 60자
  const long = verifyExtract(reply({ points: [{ text: `가짜 응답${'가'.repeat(60)}`, quotes: [] }] }), memoCtx(M1));
  assert.ok(long.hits.some((h) => h.rule === 'length' && h.field === 'points'));
});

test('다른 기관 경고: 자료(source) · 응답(output) 둘 다, 막지 않는다', () => {
  const v = verifyExtract(
    reply({ title: '가짜 응답 정리', tables: [{ caption: '가짜 응답 표', head: ['기관'], rows: [['가짜비교수학학원']] }] }),
    memoCtx('[가짜] 가짜비교수학학원 자료를 참고한 안내 · 가나아카데미'),
  );
  assert.deepEqual(
    v.warns.map((w) => [w.where, w.match]),
    [
      ['source', '가짜비교수학학원'],
      ['source', '가나아카데미'],
    ],
  );
  const out = verifyExtract(reply({ title: '가짜응답수학학원 정리' }), memoCtx(M1));
  assert.deepEqual(out.warns.map((w) => [w.where, w.match]), [['output', '가짜응답수학학원']]);
  assert.equal(out.warns[0].rule, 'other_org');
});

test('응답 모양이 틀려도 던지지 않고 빈 결과(kind free)', () => {
  for (const raw of [{}, { kind_suggest: 'x', points: 'a', tables: [null], facts: [] }, { facts: { classes: [1, null], event: 'x', dates: [{}] } }]) {
    const v = verifyExtract(raw, memoCtx(M1));
    assert.equal(v.extracted.kind_suggest, 'free');
    assert.deepEqual([v.extracted.points, v.extracted.tables, v.extracted.facts.classes, v.extracted.facts.dates, v.extracted.facts.event], [[], [], [], [], null]);
  }
});
