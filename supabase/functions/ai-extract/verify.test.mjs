/**
 * ai-extract 맞대기 검사 시험(계획서 1-4 규칙 1~4 · 1-5 사실 지키기 · 1-11 "지어낸 값 0"). 네트워크 · 키 없음.
 * 실행: node --test supabase/functions/ai-extract/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkClaim, readMemo } from '../../../src/lib/admin/memo-parse.ts';
import { EXTRACT_LIMITS } from './config.ts';
import { checkField, EXTRA_LIMITS, guardProblem, hasPrivacy, inSource, otherOrgs, otherSubjectName, todayKst, toneBlockOf, verifyExtract } from './verify.ts';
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
      assert.deepEqual([...ours.guess].sort(), [...theirs.guess].sort(), `${memo} ${field} 짐작`);
    }
  }
});

test('읽기 조각: 숫자 · 전화 · 다른 글자를 시각 · 날짜 · 요일로 읽지 않는다(memo-rules 읽기)', () => {
  const empty = (kind, value, quote) => checkField(kind, F(value, quote), memoCtx(`[가짜] ${quote}`)).status === 'empty';
  assert.ok(empty('start_time', '13:00', '1-2'));
  assert.ok(empty('days', ['수'], '수학 과학'));
  assert.deepEqual(checkField('days', F(['화', '목'], '화요일 목요일'), memoCtx('[가짜] 화요일 목요일')).value, ['화', '목'], '"요일"의 일은 일요일이 아님');
  assert.ok(empty('date', '2027-02-30', '2월 30일'));
  assert.ok(empty('grade', '고4', '고4'));
  assert.ok(empty('grade', '중3~중1', '중3~중1'));
});

test('개인정보 모양: 전화 · 이메일 · 주민번호 · 가린 표시 · 호칭 붙은 이름 · 자료에서 잡은 이름 · 이름 의심', () => {
  for (const s of ['010-1234-5678', '문의 a@b.kr', '900101-1234567', '[학생] 발표', '노가비 학생이 발표']) assert.equal(hasPrivacy(s), true, s);
  for (const s of ['3층 강의실', '중1~2 학부모', '2027-03-02', '17:00', '[가짜] 심화반', '가짜 응답입니다.', '중1 심화수학', '화목 5시~7시']) assert.equal(hasPrivacy(s), false, s);
  // 막음 1: 이름 의심(maskInput suspects) — 호칭 없이 · 호칭 앞 · 가운데 가린 꼴
  for (const s of ['담임 김민수 안내입니다.', '민준이가 발표한 내용', '원장 박가짜', '선생님 이서준', '김○○', '김*수']) assert.equal(hasPrivacy(s), true, s);
  // 자료에서 잡은 이름(knownNames)은 호칭이 없어도 개인정보
  assert.equal(hasPrivacy('노가비 반 표'), false, '이름 목록이 없으면 모른다');
  assert.equal(hasPrivacy('노가비 반 표', { knownNames: ['노가비'] }), true);
  // "이름이 아닙니다" 답은 의심에서 뺀다
  assert.equal(hasPrivacy('원장 박가짜', { notNames: ['박가짜'] }), false);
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

test('상한: 요점 3 · 소제목 4 · 표 2 · 표 줄 12 · 칸 6 · 반 40 · 일정 30 · 뺀 것 20 을 넘으면 버리고 수를 남긴다', () => {
  const src = '[가짜] 중1 화목 3월 2일 개강 안내 '.repeat(5);
  const q = '[가짜] 중1';
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const v = verifyExtract(
    reply({
      points: many(5, () => ({ text: '가짜 응답입니다.', quotes: [q] })),
      sections: many(6, () => ({ heading: '가짜 응답', paragraphs: ['가짜 응답입니다.'], quotes: [q] })),
      tables: many(4, () => ({ caption: '가짜 응답 표', head: many(8, () => q), rows: many(20, () => many(8, () => q)) })),
      facts: {
        classes: many(45, () => ({ ...emptyClass(), grade: F('중1', '중1') })),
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
    [3, 4, 2, 12, 6, 6, 40, 30, 20],
  );
  assert.deepEqual(v.trimmed, { points: 2, sections: 2, tables: 2, rows: 16, cols: 2 * 2 + 2 * 12 * 2, classes: 5, dates: 5, omitted: 10 });
});

test('상한(응답 모양에 개수 제한이 없으므로 verify 가 100% 강제): 소제목 단락 2 · quote 5, 넘치는 수와 관계없이 상한 이하', () => {
  const src = '[가짜] 중1 화목 3월 2일 개강 안내 '.repeat(5);
  // quote 는 같은 글이면 하나로 합치므로 자료 속 서로 다른 조각을 돌려 쓴다
  const qs = ['[가짜]', '중1', '화목', '3월 2일', '개강', '안내', '[가짜] 중1'];
  const q = '[가짜] 중1';
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  for (const n of [0, 1, 2, 7, 100]) {
    const v = verifyExtract(
      reply({
        points: many(n, () => ({ text: '가짜 응답입니다.', quotes: many(n, (k) => qs[k % qs.length]) })),
        sections: many(n, () => ({ heading: '가짜 응답', paragraphs: many(n, () => '가짜 응답입니다.'), quotes: many(n, (k) => qs[k % qs.length]) })),
        tables: many(n, () => ({ caption: '가짜 응답 표', head: many(n, () => q), rows: many(n, () => many(n, () => q)) })),
        facts: { classes: many(n, () => ({ ...emptyClass(), grade: F('중1', '중1') })), event: emptyEvent(), dates: many(n, () => ({ date: '2027-03-02', label: '개강', quote: '3월 2일 개강' })) },
        omitted: many(n, (i) => `가짜 응답 뺀 것 ${i}`),
      }),
      memoCtx(src),
    );
    const e = v.extracted;
    assert.ok(e.points.length <= EXTRACT_LIMITS.points && e.sections.length <= EXTRACT_LIMITS.sections && e.tables.length <= EXTRACT_LIMITS.tables, `${n}`);
    assert.ok(e.points.every((p) => p.quotes.length <= EXTRACT_LIMITS.quotes), `${n} points.quotes`);
    assert.ok(e.sections.every((s) => s.paragraphs.length <= 2 && s.quotes.length <= EXTRACT_LIMITS.quotes), `${n} sections`);
    assert.ok(e.tables.every((t) => t.head.length <= EXTRACT_LIMITS.cols && t.rows.length <= EXTRACT_LIMITS.rows && t.rows.every((r) => r.length <= EXTRACT_LIMITS.cols)), `${n} tables`);
    assert.ok(e.facts.classes.length <= EXTRACT_LIMITS.classes && e.facts.dates.length <= EXTRACT_LIMITS.dates && e.omitted.length <= EXTRACT_LIMITS.omitted, `${n} facts`);
    if (n === 100) {
      assert.deepEqual([e.sections[0].paragraphs.length, e.sections[0].quotes.length, e.points[0].quotes.length], [2, EXTRACT_LIMITS.quotes, EXTRACT_LIMITS.quotes]);
      assert.deepEqual(
        [v.trimmed.points, v.trimmed.sections, v.trimmed.tables, v.trimmed.classes, v.trimmed.dates, v.trimmed.omitted],
        [100 - EXTRACT_LIMITS.points, 100 - EXTRACT_LIMITS.sections, 100 - EXTRACT_LIMITS.tables, 100 - EXTRACT_LIMITS.classes, 100 - EXTRACT_LIMITS.dates, 100 - EXTRACT_LIMITS.omitted],
      );
      assert.equal(v.trimmed.rows, EXTRACT_LIMITS.tables * (100 - EXTRACT_LIMITS.rows));
    }
  }
});

test('문장 검사: 숫자 · 요일 · 서식 · 금지 문구 · 본사 실적이 든 문장은 그 문장만 빼고(dropped), 자료에 있는 학년 낱말은 허용', () => {
  const bad = verifyExtract(reply({ title: '가짜 응답 3월 2일 개강 안내', points: [{ text: '매주 화요일 저녁 수업!! 최고의 강사진', quotes: [] }] }), memoCtx(M1));
  assert.deepEqual([bad.passed, bad.hits.map((h) => h.rule)], [false, ['nothing_left']], '다 빠져 남은 글이 없으면 통과가 아니다(#166 채점 권고 1 ②)');
  assert.deepEqual(
    bad.dropped.map((d) => [d.where, d.rule, d.match]),
    [
      ['title', 'digit', '3'],
      ['points.0', 'day_time', '매주'],
    ],
  );
  assert.deepEqual([bad.extracted.title, bad.extracted.points], ['', []]);
  const hq = verifyExtract(reply({ title: '가짜 응답 전국 합격 120명', points: [] }), memoCtx(M1));
  assert.deepEqual(hq.dropped.map((d) => [d.where, d.rule, d.text, d.match]), [['title', 'hq_result', '', '']], '본사 실적은 글자 없이 까닭만');
  const ok = verifyExtract(
    reply({ title: '가짜 응답 중1 심화수학 새 반', points: [{ text: '가짜 응답입니다. 중1 심화수학 반을 엽니다.', quotes: ['중1 심화수학'] }], sections: [] }),
    memoCtx(M1),
  );
  assert.equal(ok.passed, true, JSON.stringify(ok.hits));
  assert.ok(ok.allowed.some((a) => a.token.includes('중1')));
  // 자료에 없는 학년은 허용하지 않는다(그 문장을 뺀다)
  const notIn = verifyExtract(reply({ title: '가짜 응답 고3 새 반' }), memoCtx(M1));
  assert.deepEqual(notIn.dropped.map((d) => [d.where, d.rule, d.match]), [['title', 'grade', '고3']]);
  assert.equal(notIn.extracted.title, '');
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

// ── 1차 재작업(PR #112 독립 채점) 고정 시험 ─────────────────────

/** 막음 4 (가): 지어낸 값이 통과하던 11건(+ 같은 꼴 하나) — 화면 규칙(memo-parse)이 읽지 못하거나 다르게 읽는 것은 빈칸 */
const FALSE_POSITIVES = [
  // [칸, memo-parse 칸, 자료(= quote), AI 값, 기대 problem]
  ['subject', 'subject', '과학고 입시 설명회', '과학', 'unreadable'],
  ['subject', 'subject', '수학여행 안내', '수학', 'unreadable'],
  ['subject', 'subject', '수학 과학 통합반', '수학', 'ambiguous'],
  ['start_time', 'start_time', '3시간 수업', '15:00', 'unreadable'],
  ['start_time', 'start_time', '8시~10시', '08:00', 'mismatch'],
  ['grade', 'grade', '수업 중 3시', '중3', 'unreadable'],
  ['grade', 'grade', '중10명 모집', '중1', 'unreadable'],
  ['grade', 'grade', '중1~2명 선발', '중1~중2', 'mismatch'],
  ['days', 'days', '금일 휴원 안내', ['금', '일'], 'unreadable'],
  ['date', 'start_date', '내신 평균 1.5등급', '2027-01-05', 'unreadable'],
  ['date', 'start_date', '1/2 할인', '2027-01-02', 'unreadable'],
  ['class_name', 'name', '중1 역사반', '중1 역사반', 'other_subject'],
];

test('막음 4 (가): 오탐 11건 — 화면 규칙(memo-parse)과 같이 빈칸(지어낸 값이 칸에 들어가지 않는다)', () => {
  for (const [kind, field, memo, value, problem] of FALSE_POSITIVES) {
    const ours = checkField(kind, F(value, memo), memoCtx(memo));
    assert.deepEqual([ours.status, ours.value, ours.problem], ['empty', kind === 'days' ? [] : '', problem], `${memo} ${kind}`);
    const theirs = checkClaim(memo, field, { value, quote: memo }, { base: BASE });
    if (field === 'start_date') {
      // checkClaim 은 quote 를 느슨하게 읽는다 — 화면이 메모 전체를 읽는 readMemo 는 날짜로 읽지 않는다
      assert.deepEqual(readMemo(memo, { base: BASE }).dates, [], memo);
    } else if (field === 'name') {
      assert.ok(readMemo('중1 역사반', { base: BASE }).names.every((n) => n.value !== '중1 역사반'), '화면은 역사반을 반 이름으로 읽지 않는다');
      assert.equal(otherSubjectName('중1 역사반', BASE), true);
    } else {
      assert.deepEqual([theirs.ok, theirs.problem], [false, problem], `memo-parse ${memo}`);
    }
  }
});

/** 막음 4 (나): 화면 규칙과 다르던 10건 — memo-parse checkClaim 과 같은 값 · 같은 짐작 */
const MISMATCHES = [
  // [칸, memo-parse 칸, 자료(= quote), AI 값, 기대 값, 기대 짐작]
  ['start_time', 'start_time', '09:00', '09:00', '09:00', []],
  ['start_time', 'start_time', '09:00~11:00', '09:00', '09:00', []],
  ['end_time', 'end_time', '09:00~11:00', '11:00', '11:00', []],
  ['start_time', 'start_time', '8시~10시', '20:00', '20:00', ['pm']],
  ['end_time', 'end_time', '오전 11시~1시', '13:00', '13:00', ['pm']],
  ['start_time', 'start_time', '5시～7시', '17:00', '17:00', ['pm']],
  ['date', 'start_date', '3월 2일(화) ~ 3월 5일(금)', '2027-03-02', '2027-03-02', ['year']],
  ['end_date', 'end_date', '3월 2일(화) ~ 3월 5일(금)', '2027-03-05', '2027-03-05', ['year']],
  ['subject', 'subject', '물리', '과학', '과학', []],
  ['subject', 'subject', '화학', '과학', '과학', []],
  ['subject', 'subject', '생물', '과학', '과학', []],
  ['class_name', 'name', '외국어고 대비 수학반', '외국어고 대비 수학반', '외국어고 대비 수학반', []],
  ['subject', 'subject', '외국어고 대비 수학반', '수학', '수학', []],
  ['grade', 'grade', '중1,2', '중1~중2', '중1~중2', []],
  ['days', 'days', '주말', ['토', '일'], ['토', '일'], []],
  ['days', 'days', '평일', ['월', '화', '수', '목', '금'], ['월', '화', '수', '목', '금'], []],
  ['days', 'days', '화 목', ['화', '목'], ['화', '목'], []],
  ['days', 'days', '월~금, 토', ['월', '화', '수', '목', '금', '토'], ['월', '화', '수', '목', '금', '토'], []],
  ['capacity', 'capacity', '선착순 20팀', '20', '20', []],
  ['capacity', 'capacity', '선착순 20가족', '20', '20', []],
];

test('막음 4 (나): 불일치 10건 — memo-parse checkClaim 과 같은 값 · 같은 짐작으로 통과', () => {
  for (const [kind, field, memo, value, want, guess] of MISMATCHES) {
    const theirs = checkClaim(memo, field, { value, quote: memo }, { base: BASE });
    assert.equal(theirs.ok, true, `memo-parse ${memo} ${field}: ${JSON.stringify(theirs)}`);
    const ours = checkField(kind, F(value, memo), memoCtx(memo));
    assert.notEqual(ours.status, 'empty', `${memo} ${kind}: ${ours.problem}`);
    assert.deepEqual(ours.value, want, `${memo} ${kind}`);
    assert.deepEqual(ours.value, theirs.value, `${memo} ${kind} = memo-parse`);
    assert.deepEqual([...ours.guess].sort(), [...guess].sort(), `${memo} ${kind} 짐작`);
    assert.deepEqual([...ours.guess].sort(), [...theirs.guess].sort(), `${memo} ${kind} 짐작 = memo-parse`);
    assert.equal(ours.status, guess.length ? 'guess' : 'ok');
  }
  // 파일(PDF · 사진)도 같은 읽기(quote 자체를 자료로) — 값은 같고 status 는 check
  const f = checkField('start_time', F('17:00', '5시～7시'), { source: 'pdf', text: '', base: BASE, ourNames: [] });
  assert.deepEqual([f.value, f.status, f.guess], ['17:00', 'check', ['pm']]);
  // 날짜도 파일에서 엄격 읽기: "1/2 할인" 은 날짜가 아니다
  assert.equal(checkField('date', F('2027-01-02', '1/2 할인'), { source: 'image', text: '', base: BASE, ourNames: [] }).problem, 'unreadable');
});

test('막음 3: 표 이름 · 표 머리의 본사 실적 · 금지 문구 · 서식 · 자료에 없는 숫자는 빈칸(blanked 기록)', () => {
  const v = verifyExtract(
    reply({ tables: [{ caption: '와이즈만 본사 전국 합격 500명 최고의 시간표!!', head: ['합격보장', '최고강사진'], rows: [['중1 심화수학', '5시~7시']] }] }),
    memoCtx(M1),
  );
  const t = v.extracted.tables[0];
  assert.equal(t.caption, '');
  assert.equal(t.head[1], '', '금지 문구(최고)');
  assert.deepEqual(t.rows, [['중1 심화수학', '5시~7시']]);
  assert.ok(v.blanked.some((b) => b.where === 'tables.0.caption' && b.problem === 'hq_result'), JSON.stringify(v.blanked));
  assert.ok(v.blanked.some((b) => b.where === 'tables.0.head.1' && b.problem === 'banned'));
  assert.equal(JSON.stringify(v.extracted).includes('500'), false);
  assert.equal(JSON.stringify(v.extracted).includes('최고'), false);
  // 하나씩: 금지 문구 · 서식 · 자료에 없는 숫자 · 날짜(원칙 1) — 자료 글자 그대로인 학년은 허용
  const cap = (caption, ctx = memoCtx(M1)) => verifyExtract(reply({ tables: [{ caption, head: ['반'], rows: [['중1 심화수학']] }] }), ctx);
  assert.equal(cap('최고의 시간표').blanked[0]?.problem, 'banned');
  assert.equal(cap('시간표!!').blanked[0]?.problem, 'format');
  assert.equal(cap('정원 30명 시간표').blanked[0]?.problem, 'principle');
  assert.equal(cap('12월 24일 시간표').blanked[0]?.problem, 'principle');
  assert.equal(cap('중1 시간표').extracted.tables[0].caption, '중1 시간표', '자료에 있는 학년은 허용');
  assert.equal(cap('가짜 응답 시간표').extracted.tables[0].caption, '가짜 응답 시간표');
  // 머리 칸: 숫자 없는 짧은 이름은 자료에 없어도 되지만 서식 · 보이지 않는 글자는 빈칸
  const head = verifyExtract(reply({ tables: [{ caption: '', head: ['반 ✨', '요\u200B일'], rows: [['중1 심화수학', '화목']] }] }), memoCtx(M1));
  assert.deepEqual(head.extracted.tables[0].head, ['', '']);
  assert.deepEqual(head.blanked.map((b) => b.problem), ['format', 'hidden']);
});

test('막음 3: 파일 표 칸 · 칸 값 · quote 의 보이지 않는 글자 · 방향 바꾸기 · 본사 실적 · 금지 문구는 빈칸', () => {
  for (const source of ['pdf', 'image']) {
    const c = emptyClass();
    c.name = F('중1\u200B반', '중1\u200B반');
    c.grade = F('중1', '중1\u202E반');
    const ev = emptyEvent();
    ev.place = F('본관', '본사 전국 합격 500명 본관');
    ev.target = F('최고반', '최고반');
    const v = verifyExtract(
      reply({
        tables: [{ caption: '', head: ['반', '실적'], rows: [['중1\u202E수학', '전국 합격 120명'], ['중1 심화수학', '최고 강사진'], ['중2 심화수학', '화목']] }],
        facts: { classes: [c], event: ev, dates: [] },
      }),
      { source, text: '', base: BASE, ourNames: [] },
    );
    const e = v.extracted;
    assert.deepEqual(e.tables[0].rows, [['중1 심화수학', ''], ['중2 심화수학', '화목']], `${source}: 모두 빈 줄은 버린다`);
    const prob = (w) => v.blanked.find((b) => b.where === w)?.problem;
    assert.equal(prob('tables.0.rows.0.0'), 'hidden');
    assert.equal(prob('tables.0.rows.0.1'), 'hq_result');
    assert.equal(prob('tables.0.rows.1.1'), 'banned');
    assert.equal(prob('facts.classes.0.name'), 'hidden');
    assert.equal(prob('facts.classes.0.grade'), 'hidden');
    assert.equal(prob('facts.event.place'), 'hq_result');
    assert.equal(prob('facts.event.target'), 'banned');
    assert.equal(e.facts.classes.length, 0, '모든 칸이 빈 반은 버린다');
    const json = JSON.stringify(e);
    for (const ch of ['\u200B', '\u202E', '120', '500']) assert.equal(json.includes(ch), false, `${source} ${JSON.stringify(ch)}`);
  }
  // 글자 막이 하나씩
  assert.equal(guardProblem('중1\u202E수학', 'value'), 'hidden');
  assert.equal(guardProblem('중1\u3164반', 'value'), 'hidden', '한글 채움 문자');
  assert.equal(guardProblem('와이즈만 합격 300명', 'value'), 'hq_result');
  assert.equal(guardProblem('3층 강의실', 'value'), null);
  assert.equal(guardProblem('5시~7시', 'label'), null, '머리 칸은 원칙 1 을 보지 않는다(자료 글자 맞대기는 따로)');
  assert.equal(guardProblem('5시~7시', 'caption'), 'principle');
});

test('막음 1: 파일 응답의 이름 의심(호칭 앞 · 호칭 없이 · 가운데 가린 꼴)은 요점 · 표 · 칸 · 뺀 것에서 빈칸 — 의심은 name_suspects 로 묻고, quote 는 비움', () => {
  const ev = emptyEvent();
  ev.target = F('학생 노가비', '학생 노가비');
  ev.place = F('원장 박가짜 방', '원장 박가짜 방');
  const v = verifyExtract(
    reply({
      points: [{ text: '가짜 응답입니다. 담임 김민수 안내입니다.', quotes: [] }, { text: '가짜 응답입니다. 수업을 안내합니다.', quotes: ['선생님 이서준 반'] }],
      tables: [{ caption: '김○○ 반 표', head: ['담임'], rows: [['담임 김민수', '학생 노가비'], ['김*수', '중1 심화수학']] }],
      facts: { classes: [], event: ev, dates: [] },
      omitted: ['민준이가 발표한 내용', '[가짜] 결석 규정'],
    }),
    { source: 'pdf', text: '', base: BASE, ourNames: [] },
  );
  const e = v.extracted;
  assert.equal(e.points.length, 1);
  assert.deepEqual(e.points[0].quotes, []);
  assert.equal(e.tables[0].caption, '');
  assert.deepEqual(e.tables[0].rows, [['', '중1 심화수학']]);
  assert.equal(e.facts.event, null, '모든 칸이 빈 일정은 null');
  const prob = (w) => v.blanked.find((b) => b.where === w)?.problem;
  assert.deepEqual(
    [prob('facts.event.target'), prob('facts.event.place'), prob('points.0'), prob('points.1.quotes'), prob('tables.0.caption'), prob('omitted.0')],
    ['pending_name', 'pending_name', 'pending_name', 'privacy', 'pending_name', 'pending_name'],
  );
  assert.deepEqual(e.omitted, ['[가짜] 결석 규정']);
  const json = JSON.stringify(e);
  for (const s of ['김민수', '노가비', '민준', '박가짜', '이서준', '김○○', '김*수']) assert.equal(json.includes(s), false, s);
  // 의심은 낱말 · 돌려받을 글(문장 · 표 칸) 또는 칸(이름이 아니라고 답한 뒤 다시 맞댄 값)과 함께
  const sus = Object.fromEntries(v.name_suspects.map((x) => [x.where, x]));
  assert.deepEqual(sus['points.0'], { where: 'points.0', words: ['김민수'], text: '가짜 응답입니다. 담임 김민수 안내입니다.' });
  assert.deepEqual(sus['omitted.0'].words, ['민준']);
  assert.deepEqual([sus['facts.event.target'].words, sus['facts.event.target'].field.value, sus['facts.event.target'].field.status], [['노가비'], '학생 노가비', 'check']);
  assert.deepEqual(sus['facts.event.place'].field.status, 'check');
  assert.equal(sus['points.1.quotes'], undefined, 'quote 는 묻지 않고 비움');
});

test('막음 1: 글자만인 자료는 응답의 이름 의심을 지금처럼 비운다(보내기 전에 이미 물었다) — name_suspects 없음', () => {
  const v = verifyExtract(reply({ points: [{ text: '가짜 응답입니다. 담임 김민수 안내입니다.', quotes: [] }] }), memoCtx(M1));
  assert.deepEqual(v.blanked, [{ where: 'points.0', problem: 'privacy' }]);
  assert.deepEqual(v.name_suspects, []);
});

test('막음 1: 글자 자료에서 잡은 이름(knownNames)이 응답에 호칭 없이 나오면 표 이름 · 머리 · 뺀 것도 빈칸', () => {
  const v = verifyExtract(
    reply({ tables: [{ caption: '노가비 반 표', head: ['노가비'], rows: [['중1 심화수학']] }], omitted: ['노가비 내용'] }),
    { ...memoCtx('[가짜] 중1 심화수학 [학생] 학생 안내'), knownNames: ['노가비'] },
  );
  assert.equal(JSON.stringify(v.extracted).includes('노가비'), false);
  assert.deepEqual(
    v.blanked.filter((b) => b.problem === 'privacy').map((b) => b.where).sort(),
    ['omitted.0', 'tables.0.caption', 'tables.0.head.0'],
  );
});

test('권고 2: 표 이름이 상한(40자)을 넘으면 빈칸 + blanked too_long', () => {
  const v = verifyExtract(reply({ tables: [{ caption: `가짜 응답 ${'가'.repeat(40)}`, head: ['반'], rows: [['중1 심화수학']] }] }), memoCtx(M1));
  assert.equal(v.extracted.tables[0].caption, '');
  assert.deepEqual(v.blanked, [{ where: 'tables.0.caption', problem: 'too_long' }]);
});

// ── P2(계획서 Mf8Qz3Lk6Rt2Wn9 2 · 3 · 4 · 8 · 9절): 문장 하나 빼기 · 말투 · 글자 + 파일 quote 마다 · 넘친 것 돌려주기 ─────
// 시험 값은 모두 [가짜].

test('문장 하나 빼기: 걸린 요점 · 소제목 · 단락만 빼고 나머지는 남긴다(where 는 AI 응답 차례)', () => {
  const v = verifyExtract(
    reply({
      title: '가짜 응답 겨울 수학 반',
      points: [
        { text: '가짜 응답입니다. 수업을 안내합니다.', quotes: [] },
        { text: '가짜 응답입니다. 매주 화요일에 수업합니다.', quotes: [] },
      ],
      sections: [
        { heading: '가짜 응답 수업 흐름', paragraphs: ['가짜 응답입니다. 개념을 먼저 다룹니다.', '가짜 응답입니다. 오후에 문제를 풉니다.'], quotes: [] },
        { heading: '가짜 응답 3단계 준비', paragraphs: ['가짜 응답입니다. 준비물을 챙깁니다.'], quotes: [] },
      ],
    }),
    memoCtx(M1),
  );
  assert.equal(v.passed, true, JSON.stringify(v.hits));
  assert.deepEqual(
    v.dropped.map((d) => [d.where, d.rule]),
    [
      ['points.1', 'day_time'],
      ['sections.0.paragraphs.1', 'day_time'],
      ['sections.1.heading', 'digit'],
    ],
  );
  assert.equal(v.extracted.title, '가짜 응답 겨울 수학 반');
  assert.deepEqual(v.extracted.points.map((p) => p.text), ['가짜 응답입니다. 수업을 안내합니다.']);
  assert.deepEqual(
    v.extracted.sections.map((s) => [s.heading, s.paragraphs]),
    [
      ['가짜 응답 수업 흐름', ['가짜 응답입니다. 개념을 먼저 다룹니다.']],
      ['', ['가짜 응답입니다. 준비물을 챙깁니다.']],
    ],
  );
  assert.equal(v.dropped[0].text, '가짜 응답입니다. 매주 화요일에 수업합니다.', '고쳐 넣기용 글자를 돌려준다');
});

test('문장 하나 빼기: 말투(금지 부탁 어미 · 해요체 · 과장 낱말)도 그 문장만 뺀다', () => {
  const v = verifyExtract(
    reply({
      points: [
        { text: '가짜 응답입니다. 준비물을 챙겨 주시기 바랍니다.', quotes: [] },
        { text: '가짜 응답입니다. 수업이 재미있어요.', quotes: [] },
        { text: '가짜 응답입니다. 수업을 안내합니다.', quotes: [] },
      ],
      sections: [{ heading: '가짜 응답 수업', paragraphs: ['가짜 응답입니다. 지역 유일의 수업 방식입니다.'], quotes: [] }],
    }),
    memoCtx(M1),
  );
  assert.equal(v.passed, true);
  assert.deepEqual(
    v.dropped.map((d) => [d.where, d.rule]),
    [
      ['points.0', 'request_ending'],
      ['points.1', 'haeyo'],
      ['sections.0.paragraphs.0', 'exaggeration'],
    ],
  );
  assert.deepEqual(v.extracted.points.map((p) => p.text), ['가짜 응답입니다. 수업을 안내합니다.']);
  assert.equal(toneBlockOf('가짜 응답입니다. 수업을 안내합니다.'), null);
});

test('문장 하나 빼기: 길이 걸림은 빼지 않고 불합격(rejected) — 제목만 빠지면 빈 제목은 걸림이 아니다', () => {
  const long = verifyExtract(reply({ sections: [{ heading: '가짜 응답 수업', paragraphs: [`${'가'.repeat(320)}입니다.`], quotes: [] }] }), memoCtx(M1));
  assert.equal(long.passed, false);
  assert.deepEqual(long.hits.map((h) => [h.rule, h.level]), [['length', 'block']]);
  assert.deepEqual(long.dropped, []);
  const titleOnly = verifyExtract(reply({ title: '가짜 응답 3월 개강', points: [{ text: '가짜 응답입니다. 수업을 안내합니다.', quotes: [] }] }), memoCtx(M1));
  assert.equal(titleOnly.passed, true, JSON.stringify(titleOnly.hits));
  const noTitle = verifyExtract(reply({ title: '' }), memoCtx(M1));
  assert.equal(noTitle.passed, false, 'AI 가 제목을 주지 않은 것은 지금처럼 걸림');
  // AI 가 처음부터 비운 소제목 · 단락은 지금처럼 걸림(다른 소제목에서 뺀 것이 있어도)
  const aiEmpty = verifyExtract(
    reply({
      sections: [
        { heading: '가짜 응답 수업', paragraphs: [], quotes: [] },
        { heading: '', paragraphs: ['가짜 응답입니다. 수업합니다.'], quotes: [] },
        { heading: '가짜 응답 3단계', paragraphs: ['가짜 응답입니다. 매주 화요일에 합니다.'], quotes: [] },
      ],
    }),
    memoCtx(M1),
  );
  assert.deepEqual(aiEmpty.hits.filter((h) => h.level === 'block').map((h) => [h.rule, h.field, h.match]).sort(), [
    ['length', 'body', '비어 있음'],
    ['length', 'heading', '비어 있음'],
  ]);
});

test('글자 + 파일: quote 마다 — 글자 자료에 있으면 ok, 없으면 확인 필요(check · file_quotes · file_cells). 글자만이면 지금처럼 빈칸', () => {
  const ev = emptyEvent();
  ev.date = F('2026-12-27', '12월 27일 [가짜] 사진 속 일정');
  ev.capacity = F('30', '[가짜] 사진 속 정원 30명');
  const c = emptyClass();
  c.subject = F('수학', '중1 심화수학');
  const raw = reply({
    points: [{ text: '가짜 응답입니다. 수업을 안내합니다.', quotes: ['중1 심화수학', '[가짜] 사진 속 안내'] }],
    tables: [{ caption: '', head: ['반', '날짜'], rows: [['중1 심화수학', '12월 27일'], ['정원', '30명']] }],
    facts: { classes: [c], event: ev, dates: [] },
  });
  const mixed = verifyExtract(raw, { ...memoCtx(M1), files: true });
  const e = mixed.extracted;
  assert.deepEqual([e.facts.classes[0].subject.status, e.facts.event.date.status, e.facts.event.capacity.status], ['ok', 'check', 'check']);
  assert.deepEqual([e.points[0].quotes, e.points[0].grounded, e.points[0].file_quotes], [['중1 심화수학', '[가짜] 사진 속 안내'], true, ['[가짜] 사진 속 안내']]);
  assert.deepEqual(e.tables[0].rows, [['중1 심화수학', '12월 27일'], ['정원', '30명']]);
  assert.deepEqual(e.tables[0].file_cells, [[0, 1], [1, 0], [1, 1]], '표 칸 "12월 27일 · 30명"은 표시 없이 지나가지 않는다');
  assert.equal(mixed.rejected_quotes, 0);
  // 같은 응답을 글자만으로 보내면 자료에 없는 것은 빈칸(지금과 같음)
  const text = verifyExtract(raw, memoCtx(M1));
  assert.deepEqual([text.extracted.facts.event, text.extracted.points[0].file_quotes, text.extracted.tables[0].file_cells], [null, undefined, undefined]);
  assert.deepEqual(text.extracted.tables[0].rows, [['중1 심화수학', '']]);
  assert.ok(text.rejected_quotes >= 4);
  // 파일만(PDF)은 모양이 그대로(file_quotes · file_cells 없음, 칸은 check)
  const pdf = verifyExtract(raw, { source: 'pdf', text: '', base: BASE, ourNames: [] });
  assert.deepEqual([pdf.extracted.points[0].grounded, pdf.extracted.points[0].file_quotes, pdf.extracted.tables[0].file_cells], [false, undefined, undefined]);
  assert.equal(pdf.extracted.facts.classes[0].subject.status, 'check');
});

test('넘친 것 돌려주기: 3번째 표부터 · 12줄 넘는 줄 · 40개 넘는 반은 같은 맞대기를 거쳐 extra 로(상한까지), trimmed 수는 그대로', () => {
  const row = (i) => ['중1 심화수학', i % 2 ? '화목' : '[가짜] 자료에 없는 칸'];
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const cls = () => ({ ...emptyClass(), subject: F('수학', '중1 심화수학') });
  const v = verifyExtract(
    reply({
      tables: many(4, (t) => ({ caption: '', head: ['반', '요일'], rows: many(t === 0 ? 15 : 2, row) })),
      facts: { classes: many(43, cls), event: emptyEvent(), dates: [] },
    }),
    memoCtx(M1),
  );
  const e = v.extracted;
  assert.deepEqual([e.tables.length, e.tables[0].rows.length, e.facts.classes.length], [2, 12, 40]);
  assert.deepEqual([v.trimmed.tables, v.trimmed.rows, v.trimmed.classes], [2, 3, 3]);
  assert.deepEqual(v.extra.rows, [{ table: 0, rows: [['중1 심화수학', ''], ['중1 심화수학', '화목'], ['중1 심화수학', '']] }]);
  assert.equal(v.extra.tables.length, 2);
  assert.deepEqual(v.extra.tables[0].rows, [['중1 심화수학', ''], ['중1 심화수학', '화목']], '넘친 표의 자료에 없는 칸도 빈칸');
  assert.equal(v.extra.classes.length, 3);
  assert.ok(v.blanked.some((b) => b.where === 'tables.0.rows.12.1' && b.problem === 'not_in_source'));
  assert.ok(v.blanked.some((b) => b.where === 'tables.2.rows.0.1'));
  // 상한까지만
  const huge = verifyExtract(reply({ tables: many(10, () => ({ caption: '', head: ['반'], rows: many(60, () => ['중1 심화수학']) })) }), memoCtx(M1));
  assert.deepEqual([huge.extra.tables.length, huge.extra.rows[0].rows.length, huge.extra.tables[0].rows.length], [EXTRA_LIMITS.tables, EXTRA_LIMITS.rows, EXTRA_LIMITS.rows]);
  // 넘친 것이 없으면 빈 묶음
  assert.deepEqual(verifyExtract(reply(), memoCtx(M1)).extra, { tables: [], rows: [], classes: [] });
});

// ── #166 재작업 1: 이름 의심 문장도 문장 검사를 거친다 · 남은 글 없음 · 학사 낱말 허용 ─────

test('막음 #1(#166 채점): 파일 자료의 이름 의심 문장은 그 낱말을 이름 아님으로 놓고 문장 검사(원칙 1 · 상대 날짜 · 본사 실적 · 말투)를 먼저 — 걸리면 dropped, 통과한 것만 name_suspects', () => {
  const src = '[가짜] 겨울 설명회 12월 20일 토요일 오후 2시 송도센터 본관. 중2 대상입니다.';
  const v = verifyExtract(
    reply({
      title: '가짜 응답 겨울 설명회',
      points: [
        { text: '원장 도가람이 12월 27일에 설명합니다.', quotes: [] },
        { text: '원장 도가람이 다음 주에 설명합니다.', quotes: [] },
        { text: '원장 도가람이 와이즈만 전국 1등 실적을 설명합니다.', quotes: [] },
      ],
      sections: [
        { heading: '가짜 응답 안내', paragraphs: ['원장 도가람이 꼭 와 주시기 바랍니다.', '원장 도가람이 최고의 수업을 약속합니다.'], quotes: [] },
        { heading: '가짜 응답 순서', paragraphs: ['원장 도가람이 설명회를 안내합니다.'], quotes: [] },
      ],
    }),
    { source: 'memo', text: src, files: true, base: BASE, ourNames: ['송도센터'] },
  );
  assert.deepEqual(
    v.dropped.map((d) => [d.where, d.rule]),
    [
      ['points.0', 'digit'],
      ['points.1', 'relative_date'],
      ['points.2', 'hq_result'],
      ['sections.0.paragraphs.0', 'request_ending'],
      ['sections.0.paragraphs.1', 'banned'],
    ],
  );
  assert.equal(v.dropped[2].text, '', '본사 실적은 글자 없이');
  assert.deepEqual(v.name_suspects, [{ where: 'sections.1.paragraphs.0', words: ['도가람'], text: '원장 도가람이 설명회를 안내합니다.' }]);
  assert.deepEqual(v.blanked.filter((b) => b.problem === 'pending_name').map((b) => b.where), ['sections.1.paragraphs.0'], '빠진 문장은 pending_name 으로 남기지 않는다');
  for (const s of ['12월 27일', '다음 주', '전국 1등', '주시기 바랍니다', '최고의']) assert.equal(JSON.stringify(v.name_suspects).includes(s), false, s);
});

test('남은 글 없음(#166 채점 권고 1 ②): 제목 · 요점 · 단락이 모두 빠지면 nothing_left 로 불합격, 하나라도 남으면 통과', () => {
  const none = verifyExtract(reply({ title: '가짜 응답 3월 개강', points: [{ text: '가짜 응답입니다. 매주 화요일에 합니다.', quotes: [] }] }), memoCtx(M1));
  assert.deepEqual([none.passed, none.hits.map((h) => [h.rule, h.level])], [false, [['nothing_left', 'block']]]);
  const some = verifyExtract(reply({ title: '가짜 응답 3월 개강', points: [{ text: '가짜 응답입니다. 수업을 안내합니다.', quotes: [] }] }), memoCtx(M1));
  assert.equal(some.passed, true, JSON.stringify(some.hits));
});

test('학사 낱말(#166 채점 권고 5 · P1 allowTermWords): 자료에 있는 "방학"이 든 문장은 남고, "다음 주"는 계속 빠진다', () => {
  const v = verifyExtract(
    reply({ title: '가짜 응답 겨울 방학 특강', points: [{ text: '가짜 응답입니다. 겨울 방학 특강을 엽니다.', quotes: [] }, { text: '가짜 응답입니다. 다음 주에 접수합니다.', quotes: [] }] }),
    memoCtx('[가짜] 겨울 방학 특강 안내 중1 심화수학'),
  );
  assert.equal(v.extracted.title, '가짜 응답 겨울 방학 특강');
  assert.deepEqual(v.extracted.points.map((p) => p.text), ['가짜 응답입니다. 겨울 방학 특강을 엽니다.']);
  assert.deepEqual(v.dropped.map((d) => [d.where, d.rule]), [['points.1', 'relative_date']]);
  assert.ok(v.allowed.some((a) => a.token === '방학'));
  // 자료에 없는 학사 낱말은 빠진다
  const notIn = verifyExtract(reply({ points: [{ text: '가짜 응답입니다. 종강 뒤 보충은 없습니다.', quotes: [] }, { text: '가짜 응답입니다. 수업을 안내합니다.', quotes: [] }] }), memoCtx(M1));
  assert.deepEqual(notIn.dropped.map((d) => [d.where, d.rule]), [['points.0', 'term_word']]);
});

// ── 자료로 만들기 실제 시험 1판(2026-12-17) 결함 3건 — 계획서 m4k8r2v9q1x6p3n 3절 ─────────

const R1_BASE = '2026-12-17';
const F11_SRC = [
  '[가짜] 봄 학기 초 · 중등 반 안내',
  '',
  '| 반 | 과목 | 학년 | 요일 | 시간 | 개강일 |',
  '| --- | --- | --- | --- | --- | --- |',
  '| [가짜] 초4 탐구 | 수학 | 초4 | 화,목 | 16:00~17:30 | 3월 2일 |',
  '| [가짜] 초6 탐구 | 과학 | 초6 | 월,수 | 16:00~17:30 | 3월 3일 |',
  '| [가짜] 중1 심화 | 수학 | 중1 | 화,목 | 18:00~19:30 | 3월 5일 |',
].join('\n');
const f11Ctx = () => ({ source: 'docx', text: F11_SRC, base: R1_BASE, ourNames: ['송도센터'] });
const F11_TABLE = (caption) => ({
  caption,
  head: ['반', '과목', '학년', '요일', '시간', '개강일'],
  rows: [['[가짜] 초4 탐구', '수학', '초4', '화,목', '16:00~17:30', '3월 2일']],
});

test('1판 F11(결함 1): 설명 한 줄 + 반 표 — 자료의 "초 · 중등" · "초4" · "개강일"로 "초등" · "개강"을 쓴 제목 · 요점 · 표 이름이 남는다', () => {
  const raw = reply({
    kind_suggest: 'class_open',
    title: '봄 학기 초등 · 중등 반 안내',
    points: [{ text: '봄 학기 초등 · 중등 개강 반을 안내합니다.', quotes: ['[가짜] 봄 학기 초 · 중등 반 안내'] }],
    tables: [F11_TABLE('봄 학기 초등 반 안내')],
  });
  const v = verifyExtract(raw, f11Ctx());
  assert.equal(v.passed, true, JSON.stringify([v.hits, v.dropped]));
  assert.equal(v.extracted.title, '봄 학기 초등 · 중등 반 안내');
  assert.equal(v.extracted.points.length, 1);
  assert.equal(v.extracted.tables[0].caption, '봄 학기 초등 반 안내');
  assert.deepEqual(v.dropped, []);
  assert.ok(!v.blanked.some((b) => b.where === 'tables.0.caption'), JSON.stringify(v.blanked));
});

test('1판 F11(결함 1) 음성: 자료에 없는 학교급("고등") · 숫자는 계속 뺀다', () => {
  const raw = reply({
    kind_suggest: 'class_open',
    title: '봄 학기 고등 반 안내',
    points: [
      { text: '봄 학기 고등 반을 안내합니다.', quotes: [] },
      { text: '봄 학기 초등 반을 안내합니다.', quotes: [] },
    ],
    tables: [F11_TABLE('봄 학기 고등 반 안내')],
  });
  const v = verifyExtract(raw, f11Ctx());
  assert.equal(v.extracted.title, '');
  assert.deepEqual(
    v.dropped.map((d) => [d.where, d.rule]),
    [
      ['title', 'grade'],
      ['points.0', 'grade'],
    ],
  );
  assert.equal(v.extracted.tables[0].caption, '');
  assert.ok(v.blanked.some((b) => b.where === 'tables.0.caption' && b.problem === 'principle'));
  // 단서가 없는 자료(초 · 중등 · 초4 없음)에서는 "초등"도 뺀다
  const plain = verifyExtract(reply({ title: '봄 학기 초등 반 안내', points: [{ text: '봄 학기 반을 안내합니다.', quotes: [] }] }), memoCtx(M1));
  assert.deepEqual(plain.dropped.map((d) => [d.where, d.rule]), [['title', 'grade']]);
});

const PDF_CTX = { source: 'pdf', text: '', base: R1_BASE, ourNames: ['송도센터'] };
const F10_RAW = (over = {}) =>
  reply({
    kind_suggest: 'admission_story',
    title: '한빛가람과학고 2027학년도 입학전형 요강',
    title_quotes: ['[가짜] 한빛가람과학고 2027학년도 입학전형 요강'],
    points: [{ text: '서류 평가와 출석 면담으로 전형을 진행합니다.', quotes: ['1단계 서류 평가 · 2단계 출석 면담'] }],
    tables: [{ caption: '한빛가람과학고 전형 요약', head: ['단계', '내용'], rows: [['1단계', '서류 평가'], ['2단계', '출석 면담']] }],
    ...over,
  });

test('1판 F10(결함 2): PDF 자료 — 제목 근거(title_quotes)의 학교 이름 · 학년도로 제목 · 표 이름이 남는다', () => {
  const v = verifyExtract(F10_RAW(), PDF_CTX);
  assert.equal(v.passed, true, JSON.stringify([v.hits, v.dropped]));
  assert.equal(v.extracted.title, '한빛가람과학고 2027학년도 입학전형 요강');
  assert.equal(v.extracted.tables[0].caption, '한빛가람과학고 전형 요약');
  assert.ok(v.allowed.some((a) => a.field === 'title' && a.token === '한빛가람과학고' && a.fromReference === true), JSON.stringify(v.allowed));
  // title_quotes 가 없던 1판 모양: 제목 · 표 이름이 빠진다(지금 계약 — 근거 없는 학교 이름은 쓰지 않음)
  const old = verifyExtract(F10_RAW({ title_quotes: undefined }), PDF_CTX);
  assert.equal(old.extracted.title, '');
  assert.deepEqual(old.dropped.map((d) => d.where), ['title']);
});

test('1판 F10(결함 2) 음성: title_quotes 에 없는 지어낸 학교 이름은 계속 뺀다 · 글자 자료에 없는 title_quotes 는 버린다', () => {
  const v = verifyExtract(F10_RAW({ title: '없는가짜과학고 입학전형 요강' }), PDF_CTX);
  assert.equal(v.extracted.title, '');
  assert.deepEqual(v.dropped.map((d) => [d.where, d.rule]), [['title', 'school']]);
  const memo = verifyExtract(
    reply({ title: '한빛가람과학고 입학전형 안내', title_quotes: ['[가짜] 한빛가람과학고 입학전형'], points: [{ text: '가짜 응답입니다.', quotes: [] }] }),
    memoCtx(M1),
  );
  assert.equal(memo.extracted.title, '');
  assert.equal(memo.rejected_quotes, 1);
});

test('1판 결함 3(방안 A): 자료에 연도가 없으면 AI 의 MM-DD · 빈 값을 서버가 가장 가까운 날로 채운다(노란 칸 year)', () => {
  const ctx = { source: 'memo', text: '[가짜] 3월 2일 개강 · 1월 23일 토요일 간담회 · 1월 1일 ~ 1월 3일 휴원', base: R1_BASE, ourNames: [] };
  const a = checkField('date', F('03-02', '3월 2일'), ctx);
  assert.deepEqual([a.value, a.status, a.guess, a.problem], ['2027-03-02', 'guess', ['year'], null]);
  const b = checkField('date', F('', '1월 23일 토요일'), { ...PDF_CTX });
  assert.deepEqual([b.value, b.status, b.guess, b.problem], ['2027-01-23', 'check', ['year'], null]);
  const c = checkField('end_date', F('01-03', '1월 1일 ~ 1월 3일'), ctx);
  assert.deepEqual([c.value, c.status, c.guess, c.problem], ['2027-01-03', 'guess', ['year'], null]);
  // 월 · 일이 다르면 · 지어낸 연도는 계속 mismatch
  assert.equal(checkField('date', F('03-05', '3월 2일'), ctx).problem, 'mismatch');
  assert.equal(checkField('date', F('2026-03-02', '3월 2일'), ctx).problem, 'mismatch', '틀린 연도를 지어냄');
  assert.equal(checkField('date', F('3월 2일', '3월 2일'), ctx).problem, 'mismatch', 'MM-DD 꼴이 아님');
  // 자료에 연도가 있으면 YYYY-MM-DD 가 아닌 값은 mismatch
  const y = { source: 'memo', text: '[가짜] 2027년 3월 2일 개강', base: R1_BASE, ourNames: [] };
  assert.equal(checkField('date', F('03-02', '2027년 3월 2일'), y).problem, 'mismatch');
  assert.equal(checkField('date', F('', '2027년 3월 2일'), y).problem, 'mismatch');
  assert.equal(checkField('date', F('2027-03-02', '2027년 3월 2일'), y).value, '2027-03-02');
  // quote 앞에 다른 연도가 붙은 자료(글자 자료)는 엄격 읽기로 걸러 채우지 않는다
  const y28 = { source: 'memo', text: '[가짜] 2028년 3월 2일 개강', base: R1_BASE, ourNames: [] };
  assert.equal(checkField('date', F('03-02', '3월 2일'), y28).problem, 'unreadable');
});

test('1판 결함 3: 반 개강일 · 행사 날짜를 MM-DD 로 준 응답이 비워지지 않는다(F2 · F4 · F11 · F13 모양)', () => {
  const ctx = f11Ctx();
  const raw = reply({
    kind_suggest: 'class_open',
    title: '봄 학기 반 안내',
    facts: {
      classes: [{ ...emptyClass(), name: F('[가짜] 초4 탐구', '[가짜] 초4 탐구'), start_date: F('03-02', '3월 2일') }],
      event: emptyEvent(),
      dates: [],
    },
  });
  const v = verifyExtract(raw, ctx);
  assert.deepEqual(v.blanked.filter((b) => b.problem === 'mismatch'), []);
  const d = v.extracted.facts.classes[0].start_date;
  assert.deepEqual([d.value, d.status, d.guess], ['2027-03-02', 'guess', ['year']]);
});

test('1판 결함 3 부가: 범위 일정의 끝 날짜를 facts.dates 한 줄로 주면 끝 날짜로 받는다(F5 · F10 모양) — 그 줄도 "시작 ~ 끝" 한 줄이 되고, 시작 줄과 겹치면 하나만', () => {
  const raw = reply({
    facts: {
      classes: [],
      event: emptyEvent(),
      dates: [
        { date: '2027-08-30', label: '원서 접수', quote: '원서 접수: 2027년 8월 30일 ~ 9월 1일' },
        { date: '2027-09-01', label: '원서 접수', quote: '원서 접수: 2027년 8월 30일 ~ 9월 1일' },
        { date: '2027-09-02', label: '원서 접수', quote: '원서 접수: 2027년 8월 30일 ~ 9월 1일' },
      ],
    },
  });
  const v = verifyExtract(raw, PDF_CTX);
  assert.deepEqual(
    v.extracted.facts.dates.map((d) => [d.date.value, d.end_date.value]),
    [['2027-08-30', '2027-09-01']],
  );
  // 끝 날짜 줄만 준 응답도 같은 "시작 ~ 끝"(PR 326 채점 — 예전에는 date 2027-09-01 하루로 보였다)
  const onlyEnd = verifyExtract(reply({ facts: { classes: [], event: emptyEvent(), dates: [{ date: '2027-09-01', label: '원서 접수', quote: '원서 접수: 2027년 8월 30일 ~ 9월 1일' }] } }), PDF_CTX);
  assert.deepEqual(onlyEnd.extracted.facts.dates.map((d) => [d.date.value, d.end_date.value]), [['2027-08-30', '2027-09-01']]);
  assert.deepEqual(v.blanked.filter((b) => b.where.startsWith('facts.dates')), [{ where: 'facts.dates.2.date', problem: 'mismatch' }]);
});
