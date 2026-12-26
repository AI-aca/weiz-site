/**
 * 자료로 만들기 P5 읽기 조각 시험(계획서 Mf8Qz3Lk6Rt2Wn9 P5) — 서버 · 키 · 브라우저 없이 돈다.
 *   소식지 채우기(make-from-nl.ts) · 반 표 읽기 40줄(make-from-classes.ts) · 되묻기 칸(make-from-ask.ts).
 * 실행: node --test src/lib/admin/__tests__/make-from-nl.test.ts. 시험 자료는 모두 [가짜].
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_CLASSES } from '../../post-template.ts';
import { MF_TEXT, readExtracted } from '../make-from-read.ts';
import { MF_FILES_TEXT } from '../make-from-files.ts';
import { MF_NL_TEXT, nlFromExtract, pickMonth, scheduleKindOf, scheduleKindRead } from '../make-from-nl.ts';
import * as nlMod from '../make-from-nl.ts';
import * as nlEditor from '../editor/newsletter.ts';
import { MF_CLASS_TEXT, classTableIndexes, findClassTable, findClassTables, readClassTable, withoutClassTables } from '../make-from-classes.ts';
import { ASK_MAX, CLASS_REQUIRED, askLines, beforeAsks, missingAsks, tooThin } from '../make-from-ask.ts';
import * as ask from '../make-from-ask.ts';
import * as mfRead from '../make-from-read.ts';
import { MF_FIX_TEXT } from '../make-from-check.ts';
import { fillAsks, withAskedLines } from '../make-from-check.ts';
import { generalFacts, generalKindFrom, generalTodos, noticeKindOf } from '../make-from-read.ts';
import { validateGeneralNotice } from '../../post-template.ts';
import { readClasses, readMemo, readSchedule } from '../memo-parse.ts';

const OPTS = { base: '2027-01-10' };
const F = (value: string | string[], status = 'ok') => ({ value, quote: Array.isArray(value) ? value.join(',') : value, status });
const D = (date: string, label: string, status = 'ok') => ({ date: F(date, status), label: F(label) });

// ── 소식지 채우기 ─────────────────────────────────────────

test('소식지 달: 가장 많은 달 하나면 그 달, 같은 수의 달이 둘 이상이면 고르게(choices), 날짜가 없으면 빈 값', () => {
  const x = (dates: ReturnType<typeof D>[]) => readExtracted({ facts: { dates } });
  assert.deepEqual(pickMonth(x([D('2027-03-02', '[가짜] 개강'), D('2027-03-20', '[가짜] 평가'), D('2027-04-01', '[가짜] 휴원')])), { month: '2027-03', choices: [] });
  assert.deepEqual(pickMonth(x([D('2027-04-01', '[가짜] 휴원'), D('2027-03-02', '[가짜] 개강')])), { month: '', choices: ['2027-03', '2027-04'] });
  assert.deepEqual(pickMonth(x([])), { month: '', choices: [] });
  // 빈칸 · 날짜 모양이 아닌 값은 세지 않는다
  assert.deepEqual(pickMonth(x([{ date: F('', 'empty'), label: F('[가짜] x') }, { date: F('3월 쯤'), label: F('[가짜] y') }])), { month: '', choices: [] });
});

test('소식지 달: 자료에 적힌 달("2월 소식지")을 먼저 — 해는 적힌 것 · 일정 날짜에서만, 모르거나 서로 다르면 짐작하지 않음', () => {
  const x = (title: string, dates: ReturnType<typeof D>[]) => readExtracted({ title, facts: { dates } });
  const tie = [D('2027-02-25', '[가짜] 납부'), D('2027-03-02', '[가짜] 개강')];
  assert.equal(pickMonth(x('[가짜] 3월 소식지', tie)).month, '2027-03');
  // 다른 달 일정이 더 많아도 적힌 달(그 달 일정이 있을 때)
  assert.equal(pickMonth(x('[가짜] 3월 소식지', [...tie, D('2027-02-26', '[가짜] 평가')])).month, '2027-03');
  // 적힌 달이 일정에 하나도 없으면: 해를 지어내지도, 말없이 일정 쪽을 넣지도 않고 묻는다(PR 346 채점 −3)
  assert.deepEqual(pickMonth(x('[가짜] 12월 소식지', [D('2027-02-01', '[가짜] 개강')])), { month: '', choices: ['2027-02'], said: '12월 소식지' });
  assert.equal(pickMonth(x('[가짜] 소식', []), '[가짜] 2027년 4월 소식지\n새 교재를 소개합니다').month, '2027-04');
  assert.equal(pickMonth(x('[가짜] 4월 소식지', [])).month, '', '해를 지어내지 않음');
  assert.equal(pickMonth(x('[가짜] 소식', tie), '2월 소식지와 3월 소식지').month, '');
  assert.equal(pickMonth(x('[가짜] 소식', tie), '지난 2월 소식지에 이어').month, '');
});

test('소식지 달: 다른 호를 가리키는 말 · 달 둘은 넣지 않고 고르게 한다(PR 345 채점 −2)', () => {
  const x = (title: string, dates: ReturnType<typeof D>[]) => readExtracted({ title, facts: { dates } });
  const tie = [D('2027-02-25', '[가짜] 납부'), D('2027-03-02', '[가짜] 개강')];
  const ask = { month: '', choices: ['2027-02', '2027-03'] };
  for (const s of [
    '지난번 2월 소식지에 이어 알려 드립니다', '자세한 것은 3월 소식지에서 알려 드립니다', '저번 2월 소식지 참고', '다음 3월 소식지', '이전 호: 2월 소식지', '[지난 호] 2월 소식지',
    '2월 소식지를 보신 분께', '자세한 내용은 3월 소식지', '2월 소식지에 실린 일정입니다', '2월 소식지\n3월 소식지',
  ]) assert.deepEqual(pickMonth(x('[가짜] 소식', tie), s), ask, s);
  // AI 가 줄여 쓴 제목: 보낸 글에서 그 달이 문장 속에만 나오면 읽지 않는다
  assert.deepEqual(pickMonth(x('2월 소식지', tie), '지난번 2월 소식지에 이어 알려 드립니다'), ask);
  // 적힌 제목이 둘이면 일정이 한 달에 몰려도 고르게 한다
  assert.deepEqual(pickMonth(x('[가짜] 소식', [...tie, D('2027-03-05', '[가짜] 평가')]), '2월 소식지\n3월 소식지'), ask);
  // 제목 줄은 그대로 읽는다(다른 호를 가리키는 말이 본문에 있어도)
  for (const s of ['3월 소식지', '[가짜] 송도센터 2027년 3월 소식지 안내', '3월 소식지\n지난번 2월 소식지에 이어 알려 드립니다']) assert.equal(pickMonth(x('[가짜] 소식', tie), s).month, '2027-03', s);
  assert.equal(pickMonth(x('3월 소식지', tie)).month, '2027-03', '사진(보낸 글 없음)');
});

test('소식지 달: 문장으로 · 와이즈만을 붙여 적은 이번 호의 달을 먼저 읽고, 일정이 많은 다른 달을 묻지 않고 넣지 않는다(PR 346 채점 −3)', () => {
  const x = (title: string, dates: ReturnType<typeof D>[]) => readExtracted({ title, facts: { dates } });
  const dates = [D('2027-01-05', '[가짜] 납부'), D('2027-02-02', '[가짜] 개강'), D('2027-02-20', '[가짜] 평가')];
  for (const s of [
    '1월 소식지입니다. 새 학기 일정을 알려 드립니다', '1월 소식지입니다.', '와이즈만 1월 소식지', '와이즈만 영재교육 1월 소식지', '[가짜] 와이즈만 송도센터 2027년 1월 소식지입니다. 새 학기 일정입니다',
    '안녕하세요. 와이즈만 송도센터 1월 소식지입니다.', '1월 소식지를 보내 드립니다. 확인해 주세요', '이번 1월 소식지입니다', '1월 소식지입니다. 지난번 12월 소식지에 이어 알려 드립니다',
  ]) {
    const r = pickMonth(x('[가짜] 소식', dates), s);
    assert.equal(r.month, '2027-01', s);
    // 일정이 더 많은 2월로 바꿀지 묻는다
    assert.equal(nlMod.nlMismatch(x('[가짜] 소식', dates), r.month)?.month, '2027-02', s);
  }
  assert.equal(pickMonth(x('와이즈만 1월 소식지', dates)).month, '2027-01', 'AI 제목');
  // 해까지 적힌 달이 일정에 없으면 적힌 달을 넣고 어긋남을 묻는다
  const feb = [D('2027-02-02', '[가짜] 개강'), D('2027-02-20', '[가짜] 평가')];
  assert.equal(pickMonth(x('[가짜] 소식', feb), '2027년 1월 소식지입니다').month, '2027-01');
  // 해를 모르고 그 달 일정도 없으면 비워 두고 묻는다
  assert.deepEqual(pickMonth(x('[가짜] 소식', feb), '1월 소식지입니다. 일정을 알려 드립니다'), { month: '', choices: ['2027-02'], said: '1월 소식지' });
  // 제목으로 읽지 못한 꼴이어도 적힌 달과 다른 달은 묻지 않고 넣지 않는다
  assert.deepEqual(pickMonth(x('[가짜] 소식', dates), '학부모님께 드리는 우리 아이들의 1월 소식지'), { month: '', choices: ['2027-01', '2027-02'], said: '1월 소식지' });
  // 다른 호를 가리키는 말은 지금처럼 일정의 달을 막지 않는다
  for (const s of ['지난번 1월 소식지에 이어 알려 드립니다', '다음 3월 소식지도 기대해 주세요', '자세한 것은 3월 소식지에서 알려 드립니다', '2월 소식지입니다']) assert.equal(pickMonth(x('[가짜] 소식', dates), s).month, '2027-02', s);
});

test('소식지 달과 일정의 달이 어긋남: 일정이 더 많은 달을 권한다(실제 시험 12-23 — 12월 소식지 · 일정은 모두 2월)', () => {
  const { monthMismatch, MISMATCH_TEXT } = nlEditor;
  assert.equal(typeof monthMismatch, 'function', '달 어긋남을 보지 않음');
  const feb = ['2027-02-01', '2027-02-09', '2027-02-20', '2027-02-25', '2027-02-27'];
  const m = monthMismatch(feb, '2027-12');
  assert.deepEqual(m, { month: '2027-02', count: 5, total: 5 });
  assert.equal(MISMATCH_TEXT.ask(m!, '2027-12'), '일정이 모두 2월입니다. 소식지 달을 2월로 바꿀까요?');
  assert.equal(MISMATCH_TEXT.ask(m!, '2026-12'), '일정이 모두 2027년 2월입니다. 소식지 달을 2027년 2월로 바꿀까요?');
  assert.equal(monthMismatch(feb, '2027-02'), null);
  assert.equal(monthMismatch([...feb, '2027-03-02'], '2027-02'), null, '며칠만 다른 달이면 묻지 않음');
  assert.equal(MISMATCH_TEXT.ask(monthMismatch([...feb, '2027-03-02'], '2027-03')!, '2027-03'), '일정 6건 가운데 5건이 2월입니다. 소식지 달을 2월로 바꿀까요?');
  assert.equal(monthMismatch([], '2027-12'), null);
  assert.equal(monthMismatch(['', '2월'], '2027-12'), null);
});

test('요일 되묻기: 붙여 쓴 요일 · "월요일 수요일" · 범위도 요일로, 요일이 아닌 말은 받지 않는다(전체 점검 12-24)', () => {
  const put = (v: string) => fillAsks(readExtracted({}), { 'c.0.days': v }).facts.classes[0].days.value;
  assert.deepEqual(put('월수'), ['월', '수']);
  for (const [v, want] of [['화목토', '화목토'], ['월요일 수요일', '월수'], ['월, 수', '월수'], ['수 · 월', '월수'], ['매주 화요일과 목요일', '화목'], ['월/수/금', '월수금'], ['일', '일']]) assert.deepEqual(put(v), [...want], v);
  for (const v of ['주 2회', '월수 5시', '수학', '']) assert.equal(ask.readDays(v), null, v);
});

test('요일 되묻기: 두 요일 사이의 줄표 · 물결은 뜻이 둘이라 값으로 넣지 않고 두 뜻을 묻는다(PR 345 채점 −1)', () => {
  for (const v of ['화-목', '화~목', '화 - 목', '화요일~목요일', '화–목', '월~금', '월-금', '월~수, 금', '금~월']) assert.equal(ask.readDays(v), null, v);
  assert.deepEqual(ask.daysChoice('화-목'), { list: ['화', '목'], range: ['화', '수', '목'], ask: '화 · 목인가요, 화 ~ 목(화 · 수 · 목)인가요?' });
  assert.deepEqual(ask.daysChoice('월~수, 금')?.range, ['월', '화', '수', '금']);
  assert.deepEqual(ask.readDays('월-화'), ['월', '화'], '이웃한 두 요일은 뜻이 하나');
  for (const v of ['월수', '화-목 5시', '금~월', '주 2회']) assert.equal(ask.daysChoice(v), null, v);
});

test('소식지 채우기: 공휴일 · 그 달 일정(종류 낱말) · 표 → 카드, 다른 달 일정 · AI 문장 · 뺀 것은 넣지 않은 것으로, 확인 필요는 노란 칸', () => {
  const x = readExtracted({
    title: '[가짜] 3월 소식',
    points: [{ text: '[가짜] 요점 하나', quotes: [] }],
    sections: [{ heading: '[가짜] 소제목', paragraphs: ['[가짜] 문단'], quotes: [] }],
    tables: [
      { caption: '[가짜] 토요 특강', head: ['과목', '요일'], rows: [['수학', '토']] },
      { caption: '', head: ['칸'], rows: [['[가짜] 값']], file_cells: [[0, 0]] },
    ],
    facts: { dates: [D('2027-03-02', '[가짜] 개강'), D('2027-03-20', '[가짜] 단원평가', 'guess'), D('2027-03-25', '[가짜] 학부모 모임'), D('2027-04-01', '[가짜] 휴원')] },
    omitted: ['[가짜] 결석 규정'],
  });
  const r = nlFromExtract(x);
  assert.equal(r.data.month, '2027-03');
  assert.deepEqual(r.data.weeks, [], '주차는 나누지 않는다');
  assert.ok(r.data.holidays.every((h) => h.date.startsWith('2027-03') && h.open === null), '공휴일은 그 달 것만, 정상수업 · 휴원은 사람이 고른다');
  assert.deepEqual(
    r.data.events.map((e) => [e.start, e.kind, e.title]),
    [
      ['2027-03-02', 'term', '[가짜] 개강'],
      ['2027-03-20', 'exam', '[가짜] 단원평가'],
      ['2027-03-25', 'event', '[가짜] 학부모 모임'],
    ],
  );
  assert.deepEqual(r.yellow, ['nl.e.1.start', 'nl.e.2.kind', 'nl.c.1']);
  assert.deepEqual(
    r.data.cards.map((c) => [c.title, c.desc, c.table?.rows]),
    [
      ['[가짜] 토요 특강', '', [['수학', '토']]],
      ['표 2', '', [['[가짜] 값']]],
    ],
  );
  assert.deepEqual(r.left, [MF_NL_TEXT.otherMonth('2027-04-01', '[가짜] 휴원'), MF_NL_TEXT.aiText, '[가짜] 3월 소식', '[가짜] 요점 하나', '[가짜] 소제목', '[가짜] 문단', '[가짜] 결석 규정']);
  // 카드 설명에 AI 문장이 들어가지 않는다
  assert.ok(r.data.cards.every((c) => c.desc === ''));
});

test('소식지 채우기: 자료가 쉰다고 적은 공휴일은 휴원으로 넣고 다시 묻지 않는다, 적히지 않은 공휴일은 비워 둔다(만들기 걷기 1226)', () => {
  const open = (dates: unknown[], month: string) => nlFromExtract(readExtracted({ facts: { dates } }), month).data.holidays.map((h) => [h.date, h.open]);
  assert.deepEqual(open([D('2027-03-01', '[가짜] 삼일절 휴원'), D('2027-03-02', '[가짜] 개강')], '2027-03'), [['2027-03-01', false]]);
  // 날짜만 같고 쉰다는 말이 없으면 · 다른 날 휴원이면 사람이 고른다
  assert.deepEqual(open([D('2027-03-01', '[가짜] 개강')], '2027-03'), [['2027-03-01', null]]);
  assert.deepEqual(open([D('2027-03-05', '[가짜] 휴원')], '2027-03'), [['2027-03-01', null]]);
  // 여러 날 휴원은 그 사이 공휴일 모두
  const lunar = open([{ ...D('2027-02-05', '[가짜] 설 연휴 휴원'), end_date: F('2027-02-10') }], '2027-02');
  assert.ok(lunar.length >= 3 && lunar.every(([, o]) => o === false), JSON.stringify(lunar));
});

// PR 401 채점: "삼일절 휴원 없이 정상 수업"이 묻지 않고 "센터가 쉽니다"로 나갔다 — 센터 전체가 쉰다고 분명히 적은 것만 채운다(고정 묶음)
const HOL = (label: string, opt: { quote?: string; sent?: string; more?: unknown[]; end?: string } = {}) => {
  const row = { date: F('2027-03-01'), label: { ...F(label), quote: opt.quote ?? label }, ...(opt.end ? { end_date: F(opt.end) } : {}) };
  const r = nlFromExtract(readExtracted({ facts: { dates: [row, ...(opt.more ?? [])] } }), '2027-03', opt.sent);
  return { open: r.data.holidays[0].open, kind: r.data.events[0]?.kind, ask: r.yellow.includes('nl.e.0.kind') };
};
for (const [why, label, opt] of [
  ['부정 · 없이', '[가짜] 삼일절 휴원 없이 정상 수업합니다', {}],
  ['부정 · 하지 않음', '[가짜] 삼일절에도 휴원하지 않습니다', {}],
  ['부정 · 짧게 줄인 내용(자료 자리에 부정)', '[가짜] 휴원', { quote: '3월 1일 삼일절 휴원 없이 정상 수업' }],
  ['부정 · 휴강 아님', '[가짜] 삼일절 휴강이 아닙니다', {}],
  ['일부 · 부서', '[가짜] 고등부만 휴강', {}],
  ['일부 · 만 없이', '[가짜] 초등부 휴원', {}],
  ['일부 · 반', '[가짜] 가나반만 휴원', {}],
  ['일부 · 시간', '[가짜] 삼일절 오전만 휴원', {}],
  ['일부 · 나머지는 수업', '[가짜] 초등부 휴강, 중등부 정상 수업', {}],
  ['일부 · 다음 문장에', '[가짜] 삼일절 휴원', { sent: '3월 1일 삼일절 휴원합니다.\n단, 고등부는 정상 수업합니다.' }],
  ['조건', '[가짜] 눈이 많이 오면 휴원', {}],
  ['조건 · 정하지 않음', '[가짜] 삼일절 휴원 여부 추후 안내', {}],
  ['지난 일', '[가짜] 삼일절 휴원했습니다', {}],
  ['모르는 말', '[가짜] 삼일절 도서실 휴원', {}],
  ['한 반 수업만일 수 있는 휴강', '[가짜] 삼일절 휴강', {}],
] as const)
  test(`소식지 공휴일 — 뜻이 반대 · 일부 · 조건 · 지난 일은 휴원으로 채우지 않는다: ${why}`, () => {
    assert.equal(HOL(label, opt).open, null, `"${label}" 을 묻지 않고 "센터가 쉽니다"로 채움`);
  });
test('소식지 공휴일 — 같은 날 다른 일정이 있거나 파일에서 읽은 요점이 다르게 말하면 묻는다', () => {
  assert.equal(HOL('[가짜] 삼일절 휴원', { more: [D('2027-03-01', '[가짜] 특강 시작')] }).open, null);
  const r = nlFromExtract(readExtracted({ points: [{ text: '[가짜] 삼일절에 중등부는 등원합니다', quotes: [] }], facts: { dates: [D('2027-03-01', '[가짜] 삼일절 휴원')] } }), '2027-03');
  assert.equal(r.data.holidays[0].open, null);
});
test('소식지 공휴일 — 센터 전체가 쉰다고 분명히 적은 말은 그대로 휴원으로 채우고, 채웠다고 돌려준다', () => {
  for (const label of ['[가짜] 휴원', '삼일절 휴원 [가짜]', '[가짜] 3·1절 휴원 안내', '[가짜] 삼일절은 저희 센터 휴원합니다', '[가짜] 삼일절로 쉽니다.', '[가짜] 센터 전체 휴강', '[가짜] 공휴일(월) 휴무'])
    assert.equal(HOL(label).open, false, label);
  // 다른 날짜의 일부 휴강 · 다른 날의 정상 수업은 이 날과 관계없다
  assert.equal(HOL('[가짜] 삼일절 휴원', { sent: '3월 1일 삼일절 휴원\n3월 20일 고등부만 휴강\n3월 2일부터 정상 수업합니다', more: [D('2027-03-20', '[가짜] 고등부만 휴강'), D('2027-03-01', '[가짜] 교육비 납부')] }).open, false);
  const r = nlFromExtract(readExtracted({ facts: { dates: [D('2027-03-01', '[가짜] 삼일절 휴원')] } }), '2027-03');
  assert.deepEqual([r.rest, r.yellow], [['3·1절'], []]);
});
// PR 401 재채점: 센터가 아닌 것이 쉬는 말로 "센터가 쉽니다"를 내보내지 않는다. 센터 · 학원이 쉰다는 흔한 말은 다시 묻지 않는다
const NOT_CENTER = ['셔틀버스 휴무', '셔틀버스는 쉽니다', '셔틀버스 3월 1일 휴무', '데스크 휴무', '3월 1일은 데스크가 쉽니다', '원장님이 쉽니다', '원장님 휴무', '청라센터 휴원', '급식실은 쉬는 날입니다', '휴무: 셔틀버스', '매점과 자습실은 쉽니다', '차량 운행은 쉽니다', '삼일절 셔틀버스 휴무 안내'];
const CENTER = ['센터가 쉽니다', '학원이 쉽니다', '3월 1일은 삼일절로 센터가 쉽니다', '삼일절에는 저희 학원이 쉽니다', '우리 센터는 쉽니다', '센터도 쉽니다', '삼일절은 센터 휴무입니다', '센터가 휴원합니다', '삼일절 휴원할 예정입니다', '센터 문을 닫습니다'];
for (const s of NOT_CENTER)
  test(`쉬는 것이 센터가 아닌 말은 휴원으로 정하지 않고 묻는다: ${s}`, () => {
    assert.equal(HOL(`[가짜] ${s}`).open, null, '공휴일을 휴원으로 채움');
    // AI 가 "휴무"로만 줄여 왔어도 올린 자료 글자를 본다
    const short = HOL('[가짜] 휴무', { sent: `[가짜] 3월 소식\n${s.includes('3월') ? s : `3월 1일 ${s}`}` });
    assert.deepEqual([short.open, short.ask], [null, true], '줄인 답을 그대로 믿음');
    assert.equal(HOL('[가짜] 휴무', { sent: `3월 1일\n${s}` }).open, null, '날짜와 줄이 나뉜 자료');
    assert.equal(generalKindFrom(`[가짜] ${s}`), '', '알림 종류를 휴원으로 정함');
    assert.equal(noticeKindOf(s), '', '되묻기 답');
  });
test('센터 · 학원이 쉰다는 흔한 말은 알아듣고 다시 묻지 않는다', () => {
  for (const s of CENTER) {
    const sent = `[가짜] 3월 소식\n${s.includes('3월') ? s : `3월 1일 ${s}`}\n3월 20일 셔틀버스 휴무\n쉬는 시간에는 간식을 드립니다`;
    assert.equal(HOL(`[가짜] ${s}`, { sent }).open, false, s);
    assert.equal(generalKindFrom(`[가짜] ${s}`), '휴원', s);
  }
  // 까닭 · 때를 적은 흔한 공지도 그대로 휴원
  for (const s of ['내부 공사로 인해 2월 3일 휴원합니다', '겨울방학 기간 휴원 안내', '2월 14일 설 연휴 휴무 안내', '학부모님께 알려 드립니다. 2월 3일 센터가 쉽니다', '2월 3일(수) 임시 휴원', '전국 방역으로 2월 3일 쉽니다', '다음 주 수요일은 센터 사정으로 쉽니다'])
    assert.equal(generalKindFrom(`[가짜] ${s}`), '휴원', s);
});
/**
 * 휴원 판단은 이 고정 문장 30줄로만 잰다(합격 조건을 끝이 있게 — 총괄 2026-12-26). 새 말을 만나면 여기에 더한 뒤 규칙을 고친다.
 * 자료로 만들기의 소식지(그 말 그대로 온 일정 · AI 가 "휴무"로 줄여 온 일정)와 일반 공지 알림 종류(자료 글 · 되묻기 답)를 함께 본다.
 */
const REST_SET = {
  휴원: ['센터가 쉽니다', '센터가 쉽니다. 셔틀버스도 쉽니다', '휴원합니다. 셔틀버스 운행도 쉽니다', '우리 센터가 쉬어요', '삼일절이라 학원이 쉽니다', '삼일절 휴원', '삼일절은 저희 센터 휴원합니다', '센터 전체 휴강', '모든 수업을 쉽니다', '학원 문을 닫습니다', '센터는 휴무입니다', '삼일절로 쉽니다'],
  아님: ['휴원 없이 정상 수업합니다', '휴원하지 않습니다', '쉬지 않고 수업합니다', '센터는 문을 닫지 않습니다', '고등부만 휴강합니다', '초등부 수업은 쉽니다', '오후 수업만 쉽니다', '영어 수업은 쉽니다', '폭설이면 휴원합니다', '휴원할 수도 있습니다', '지난달에 휴원했습니다', '쉬는 시간에 간식을 드립니다'],
  물음: ['셔틀버스는 쉽니다', '셔틀버스 운행을 쉽니다', '원장님이 쉽니다', '자습실을 쉽니다', '차량 운행을 쉽니다', '청라센터 휴원'],
};
test('휴원 고정 문장 묶음: 맞음 12 · 아님 12 · 물어야 함 6', () => {
  assert.deepEqual(Object.values(REST_SET).map((l) => l.length), [12, 12, 6]);
  const wrong: string[] = [];
  const kindAsked = (s: string) => ask.beforeAsks('general_notice', readMemo(`[가짜] 안내\n${s}`, { base: '2027-02-20' })).some((f) => f.input === 'notice_kind');
  for (const [want, list] of Object.entries(REST_SET))
    for (const s of list) {
      const got = {
        '알림 종류': generalKindFrom(`[가짜] 안내\n${s}`),
        '되묻기 답': noticeKindOf(s),
        '소식지(말 그대로)': HOL(`[가짜] ${s}`, { sent: `3월 1일 ${s}` }).open === false ? '휴원' : '',
        '소식지(AI 가 휴무로 줄임)': HOL('[가짜] 휴무', { sent: `3월 1일 ${s}` }).open === false ? '휴원' : '',
      };
      for (const [where, v] of Object.entries(got)) {
        // "쉬는 시간" 은 쉬는 말이 아니라 줄인 답을 흔들지 않는다(그 말만으로 휴원이 되지는 않는다)
        if (s.startsWith('쉬는 시간') && where.includes('줄임')) continue;
        if ((v === '휴원') !== (want === '휴원')) wrong.push(`${want} "${s}" → ${where}: ${v || '비움'}`);
      }
      if (kindAsked(s) === (want === '휴원')) wrong.push(`${want} "${s}" → 무슨 알림인지 ${want === '휴원' ? '또 물음' : '묻지 않음'}`);
    }
  assert.deepEqual(wrong, []);
});
test('자료에 다른 것은 열거나 휴원이 아니라는 말이 있으면 줄인 답("휴무")으로 휴원을 채우지 않는다', () => {
  for (const s of ['3월 1일 자습실은 엽니다', '3월 1일은 휴원이 아닌 단축 수업입니다', '3월 1일 단축 운영']) assert.equal(HOL('[가짜] 휴무', { sent: s }).open, null, s);
});
test('소식지 일정 종류 — "휴원 없이 정상 수업"은 휴원 일정이 아니고, 일부 · 조건 휴강은 종류를 확인받는다', () => {
  assert.deepEqual(HOL('[가짜] 삼일절 휴원 없이 정상 수업'), { open: null, kind: 'event', ask: true });
  assert.deepEqual(HOL('[가짜] 고등부만 휴강'), { open: null, kind: 'closed', ask: true });
  assert.deepEqual(HOL('[가짜] 삼일절 휴원'), { open: false, kind: 'closed', ask: false });
});

test('소식지 채우기: 날짜만 있고 내용이 없는 일정은 일정 칸에 넣지 않고 넣지 않은 것으로 — 다음 화면 [다음]에서 막히지 않게(PR #321 채점 D4)', () => {
  const r = nlFromExtract(readExtracted({ facts: { dates: [D('2027-01-05', ''), D('2027-01-12', '[가짜] 개강')] } }), '2027-01');
  assert.deepEqual(r.data.events.map((e) => [e.start, e.title]), [['2027-01-12', '[가짜] 개강']]);
  assert.ok(r.data.events.every((e) => e.title.trim() !== ''), '내용 빈 일정이 칸에 들어감');
  assert.ok(r.left.some((t) => t.startsWith('2027-01-05 일정은 자료에 내용이 없어 넣지 않았습니다')), r.left.join(' / '));
});

test('소식지 채우기: 달을 고르기 전에는 일정 · 공휴일 없이 카드만, 고른 달로 다시 부르면 그 달 일정이 들어간다', () => {
  const x = readExtracted({ facts: { dates: [D('2027-04-01', '[가짜] 휴원'), D('2027-03-02', '[가짜] 개강')] } });
  const none = nlFromExtract(x);
  assert.deepEqual([none.data.month, none.data.events.length, none.data.holidays.length, none.left.length], ['', 0, 0, 2]);
  const april = nlFromExtract(x, '2027-04');
  assert.deepEqual(april.data.events.map((e) => [e.start, e.kind]), [['2027-04-01', 'closed']]);
});

test('소식지 채우기: 한도를 넘는 일정 · 큰 표 · 긴 글은 자르지 않고 넣지 않은 것으로', () => {
  const dates = Array.from({ length: 62 }, (_, i) => D(`2027-03-${String((i % 28) + 1).padStart(2, '0')}`, `[가짜] 일정 ${i + 1}`));
  const big = { caption: '[가짜] 큰 표', head: ['1', '2', '3', '4', '5', '6', '7'], rows: [['a', 'b', 'c', 'd', 'e', 'f', 'g']] };
  const longTitle = D('2027-03-05', `[가짜] ${'가'.repeat(45)}`);
  const r = nlFromExtract(readExtracted({ tables: [big], facts: { dates: [longTitle, ...dates] } }));
  assert.equal(r.data.events.length, 60);
  assert.ok(r.left.includes(MF_NL_TEXT.overEvents(3)), JSON.stringify(r.left));
  assert.ok(r.left.includes(MF_NL_TEXT.tableCut('[가짜] 큰 표')));
  assert.equal(r.data.cards.length, 0);
  assert.equal(r.data.events[0].title, '', '40자를 넘는 일정 글은 비우고 노란 칸');
  assert.ok(r.yellow.includes('nl.e.0.title'));
});

test('일정 종류 낱말: readSchedule 과 같은 규칙(본 내용의 가장 뒤 낱말, 섞이면 짐작) — 소식지 채우기와 메모 읽기가 같은 종류를 고른다', () => {
  for (const label of ['[가짜] 개강 및 납부', '[가짜] 교육비 납부', '[가짜] 학부모 모임', '[가짜] 3월 시험 · 휴원', '']) {
    const memo = readSchedule(`3월 5일 ${label}`, OPTS).items[0]?.kind?.value ?? null;
    assert.equal(scheduleKindOf(label), memo, label);
  }
  // 종류 낱말이 섞인 줄은 짐작(노란 칸), 한 종류뿐인 줄은 확정 — 줄 앞 머리표 "[가짜]"는 덧붙인 설명이 아니다
  assert.deepEqual(['[가짜] 개강 및 납부', '[가짜] 교육비 납부', '[가짜] 학부모 모임'].map(scheduleKindRead), [
    { kind: 'pay', guess: true },
    { kind: 'pay', guess: false },
    { kind: null, guess: false },
  ]);
  const r = nlFromExtract(readExtracted({ facts: { dates: [D('2027-03-05', '[가짜] 개강 및 납부'), D('2027-03-06', '[가짜] 교육비 납부')] } }));
  assert.deepEqual(r.data.events.map((e) => e.kind), ['pay', 'pay']);
  assert.ok(r.yellow.includes('nl.e.0.kind'), '섞인 줄의 종류는 노란 칸');
  assert.ok(!r.yellow.includes('nl.e.1.kind'), '한 종류뿐인 줄은 확정');
});

// ── 반 표 읽기 ─────────────────────────────────────────

const HEAD = '| 반 | 과목 | 학년 | 요일 | 시간 | 개강일 |\n| --- | --- | --- | --- | --- | --- |';
const row = (i: number) => `| [가짜] 반${i} | ${i % 2 ? '수학' : '과학'} | 중${(i % 3) + 1} | 화, 목 | 17:00~19:00 | 2027-03-02 |`;

test('반 표 읽기: 머리가 반 낱말인 표만, 줄마다 반 하나 · quote 는 그 줄 글자 · 짐작은 노란 칸', () => {
  const text = ['[가짜] 겨울 개강 안내', '', '| 날짜 | 내용 |', '| --- | --- |', '| 3월 2일 | [가짜] 개강 |', '', HEAD, row(1), '| [가짜] 심화B | 과학 | 초5~초6 | 토 | 10:00~12:00 | 3월 6일 |', '| [가짜] 덧붙임 | | | | | |'].join('\n');
  assert.deepEqual(findClassTable(text)?.head, ['반', '과목', '학년', '요일', '시간', '개강일']);
  const r = readClassTable(text, OPTS);
  assert.ok(r);
  assert.deepEqual([r.total, r.classes.length, r.over, r.unread], [3, 2, 0, 1]);
  assert.deepEqual(r.notes, [MF_CLASS_TEXT.unread(1)]);
  const [a, b] = r.classes;
  assert.deepEqual([a.name.value, a.subject.value, a.grade.value, a.days.value, a.start_time.value, a.end_time.value, a.start_date.value], ['[가짜] 반1', '수학', '중2', ['화', '목'], '17:00', '19:00', '2027-03-02']);
  assert.equal(a.name.quote, row(1), 'quote = 표 줄 글자 그대로(자료에 있는 글자)');
  assert.ok(text.includes(a.name.quote));
  assert.deepEqual([b.start_date.value, b.start_date.status, b.start_date.guess], ['2027-03-06', 'guess', ['year']]);
  assert.equal(readClassTable('[가짜] 표 없는 글', OPTS), null);
});

test(`반 표 읽기: ${MAX_CLASSES}개까지, 넘는 줄은 수만 세어 "반 n개는 넣지 않았습니다"`, () => {
  const text = [HEAD, ...Array.from({ length: 45 }, (_, i) => row(i + 1))].join('\n');
  const r = readClassTable(text, OPTS);
  assert.ok(r);
  assert.equal(MAX_CLASSES, 40);
  assert.deepEqual([r.total, r.classes.length, r.over, r.unread], [45, 40, 5, 0]);
  assert.deepEqual(r.notes, ['반 5개는 넣지 않았습니다(한 글에 40개까지).']);
  assert.equal(r.classes[39].name.value, '[가짜] 반40');
});

test('반 표 읽기: 한 글에 반 표가 둘 이상이면 모두 읽어 잇고, 반을 하나도 못 읽은 표는 그 표로 알린다([반 더하기] 안내까지)', () => {
  const second = '| 반 | 학년 | 요일 | 시간 |\n| --- | --- | --- | --- |\n| [가짜] 주말반 | 초6 | 토 | 13:00~15:00 |';
  const broken = '| 반 | 대상 | 비고 |\n| --- | --- | --- |\n| [가짜] 안내 | [가짜] 모두 | [가짜] 자세한 것은 따로 |';
  const text = ['[가짜] 겨울 개강', HEAD, row(1), row(2), '', '[가짜] 주말', second, '', broken].join('\n');
  assert.equal(findClassTables(text).length, 3);
  assert.deepEqual(findClassTable(text)?.head, ['반', '과목', '학년', '요일', '시간', '개강일'], '첫 표(옛 이름 그대로)');
  const r = readClassTable(text, OPTS);
  assert.ok(r);
  assert.deepEqual([r.tables, r.unreadTables, r.classes.length, r.unread, r.total], [3, 1, 3, 0, 4]);
  assert.deepEqual(r.classes.map((c) => c.name.value), ['[가짜] 반1', '[가짜] 반2', '[가짜] 주말반'], '둘째 표의 반도 읽음(#171 은 첫 표만)');
  assert.equal(r.classes[2].name.quote, '| [가짜] 주말반 | 초6 | 토 | 13:00~15:00 |');
  assert.deepEqual(r.notes, [MF_CLASS_TEXT.tableUnread(3, '반 · 대상 · 비고')]);
  assert.match(r.notes[0], /\[반 더하기\]/);
  // 40개 상한은 표를 합쳐 센다
  const many = [HEAD, ...Array.from({ length: 30 }, (_, i) => row(i + 1)), '', HEAD, ...Array.from({ length: 15 }, (_, i) => row(i + 31))].join('\n');
  const m = readClassTable(many, OPTS);
  assert.deepEqual([m?.tables, m?.classes.length, m?.over], [2, 40, 5]);
});

// 반 이름에 학년이 들고 학년 칸도 따로 있는 표(점검 K7p3Wx9Rm2Qn6Lv 2 — 반 둘 → 하나, "월, 수" → "수")
const GHEAD = '| 반 | 학년 | 요일 | 시간 |\n| --- | --- | --- | --- |';
const DAY_FORMS: [string, string[]][] = [
  ['월, 수', ['월', '수']],
  ['화·목', ['화', '목']],
  ['월 수 금', ['월', '수', '금']],
  ['월수', ['월', '수']],
];
const grow = (i: number) => {
  const g = `중${(i % 3) + 1}`;
  return `| [가짜] ${g} 심화${i}반 | ${g} | ${DAY_FORMS[i % 4][0]} | 18:00~20:00 |`;
};

test('반 표 읽기: 반 이름에 학년이 든 표도 줄마다 반 하나(2 · 5 · 40), 요일 꼴 넷이 모두 남는다', () => {
  for (const n of [2, 5, 40]) {
    const r = readClassTable([GHEAD, ...Array.from({ length: n }, (_, i) => grow(i))].join('\n'), OPTS);
    assert.ok(r);
    assert.deepEqual([r.total, r.classes.length, r.unread, r.over], [n, n, 0, 0], `${n}줄`);
    r.classes.forEach((c, i) => {
      assert.equal(c.name.value, `[가짜] 중${(i % 3) + 1} 심화${i}반`);
      assert.equal(c.grade.value, `중${(i % 3) + 1}`);
      assert.deepEqual(c.days.value, DAY_FORMS[i % 4][1], `${n}줄 ${i}: ${DAY_FORMS[i % 4][0]}`);
      assert.deepEqual([c.start_time.value, c.end_time.value], ['18:00', '20:00']);
    });
  }
});

test('개강반 본문: 개설 반 칸으로 넘긴 반 표만 빼고, 다른 표 · 반이 아닌 줄이 섞인 표는 그대로 둔다', () => {
  const cls = { caption: '', head: ['반', '학년', '요일', '시간'], rows: [['[가짜] 중1 심화반', '중1', '월, 수', '18:00~20:00'], ['[가짜] 중2 기본반', '중2', '화·목', '17:00~19:00'], ['', '', '', '']] };
  const kit = { caption: '', head: ['준비물', '비고'], rows: [['[가짜] 공책', '[가짜] 한 권']] };
  const mixed = { caption: '', head: ['반', '시간'], rows: [['[가짜] 중1 심화반', '18:00'], ['[가짜] 안내', '[가짜] 따로']] };
  const names = ['[가짜] 중1 심화반', '[가짜]  중2 기본반'];
  assert.deepEqual(classTableIndexes([kit, cls, mixed], names), [1]);
  assert.deepEqual(classTableIndexes([cls], []), [], '넘긴 반이 없으면 빼지 않는다');
  assert.deepEqual(classTableIndexes([cls], names.slice(0, 1)), [], '넘기지 못한 반이 있는 표는 본문에 남긴다');
  const x = readExtracted({ tables: [kit, cls, mixed] });
  const out = withoutClassTables(x, names);
  assert.equal(out.removed, 1);
  assert.deepEqual(out.x.tables.map((t) => t.head[0]), ['준비물', '반']);
  assert.equal(x.tables.length, 3, '원본은 그대로');
  assert.equal(withoutClassTables(x, []).x, x);
  assert.equal(MF_CLASS_TEXT.inCards(1), '반 표 1개는 개설 반 칸으로 넣고 본문 표로는 넣지 않습니다.');
});

// ── 소식지 되묻기(읽은 뒤) ─────────────────────────────────────

test('소식지 되묻기(읽은 뒤): 달 · 내용 없는 일정 · 긴 일정 내용 · 긴 카드 제목만, 다 있으면 묻지 않음', () => {
  assert.equal(typeof nlMod.nlAsks, 'function', '소식지 되묻기가 없음');
  const keys = (x: ReturnType<typeof readExtracted>, m = pickMonth(x).month) => nlMod.nlAsks(x, m).items.map((a) => [a.key, a.required]);
  const long = '[가짜] ' + '가'.repeat(40);
  const full = readExtracted({ facts: { dates: [D('2027-03-02', '[가짜] 개강')] } });
  assert.deepEqual(keys(full), []);
  const x = readExtracted({
    tables: [{ caption: '[가짜] 특강', head: ['과목'], rows: [['수학']] }, { caption: long, head: ['과목'], rows: [['수학']] }],
    facts: { dates: [D('2027-03-02', '[가짜] 개강'), { date: F('2027-03-05'), label: F('', 'empty') }, D('2027-03-09', long), { date: F('2027-04-05'), label: F('', 'empty') }] },
  });
  assert.deepEqual(keys(x), [['nl.l.1', false], ['nl.l.2', true], ['nl.t.1', true]], '다른 달 일정은 묻지 않음');
  assert.equal(nlMod.nlAsks(x, '2027-03').items[0].label, '3월 5일 일정 내용');
  assert.ok(nlMod.nlAsks(x, '2027-03').items[1].hint?.includes(long), '긴 자료 글을 보이고 줄이게');
  // 화면이 더 넣은 표(원본에 없음)는 묻지 않는다
  assert.deepEqual(nlMod.nlAsks(x, '2027-03', 1).items.map((a) => a.key), ['nl.l.1', 'nl.l.2']);
  // 달을 못 정함 · 일정이 하나도 없음
  assert.deepEqual(keys(readExtracted({ facts: { dates: [D('2027-03-02', '[가짜] 개강'), D('2027-04-02', '[가짜] 휴원')] } })), [['nl.month', true]]);
  assert.deepEqual(keys(readExtracted({})), [['nl.month', true], ['nl.n.date', false], ['nl.n.label', false]]);
  assert.deepEqual(keys(full, '2027-05').map((k) => k[0]), ['nl.n.date', 'nl.n.label']);
  // 최대 칸
  const many = readExtracted({ facts: { dates: Array.from({ length: ASK_MAX + 3 }, (_, i) => ({ date: F(`2027-03-${10 + i}`), label: F('', 'empty') })) } });
  assert.deepEqual([nlMod.nlAsks(many, '2027-03').items.length, nlMod.nlAsks(many, '2027-03').more], [ASK_MAX, 3]);
});

test('소식지 되묻기 답: 넣은 값은 노란 칸이 아닌 일정 · 카드로, 넣지 못한 답은 버리지 않고 돌려줌, 원본은 그대로', () => {
  assert.equal(typeof nlMod.fillNlAsks, 'function', '소식지 되묻기가 없음');
  const x = readExtracted({ facts: { dates: [{ date: F('2027-03-05'), label: F('', 'empty') }] } });
  assert.equal(nlFromExtract(x).data.events.length, 0);
  const a = nlMod.fillNlAsks(x, { 'nl.l.0': ' [가짜]  학부모  모임 ' }, '2027-03');
  assert.deepEqual([a.month, a.left], ['2027-03', []]);
  assert.deepEqual(nlFromExtract(a.x, a.month).data.events.map((e) => [e.start, e.title]), [['2027-03-05', '[가짜] 학부모 모임']]);
  assert.ok(!nlFromExtract(a.x, a.month).yellow.some((k) => k.endsWith('.title')));
  assert.equal(x.facts.dates[0].label.status, 'empty', '원본은 그대로');
  const none = readExtracted({});
  // 달 없이 날짜 · 내용만 넣으면 그 날짜의 달
  const b = nlMod.fillNlAsks(none, { 'nl.n.date': '2027-03-10', 'nl.n.label': '[가짜] 휴원' }, '');
  assert.deepEqual([b.month, b.left, nlFromExtract(b.x, b.month).data.events.map((e) => [e.start, e.kind])], ['2027-03', [], [['2027-03-10', 'closed']]]);
  for (const [values, left] of [
    [{ 'nl.n.date': '2027-03-10' }, ['nl.n.date']],
    [{ 'nl.n.label': '[가짜] 휴원' }, ['nl.n.label']],
    [{ 'nl.n.date': '2027-04-10', 'nl.n.label': '[가짜] 휴원' }, ['nl.n.date', 'nl.n.label']],
  ] as const) {
    const r = nlMod.fillNlAsks(none, values, '2027-03');
    assert.deepEqual([r.left, r.x.facts.dates.length], [left, 0], JSON.stringify(values));
  }
  assert.deepEqual(nlMod.fillNlAsks(x, { 'nl.l.0': '가'.repeat(41) }, '2027-03').left, ['nl.l.0']);
  // 읽기 전에 고른 달
  assert.equal(nlMod.askedMonth(`[가짜] 소식\n${askLines({ 'b.month': '2027-03' })}`), '2027-03');
  assert.equal(nlMod.askedMonth('[가짜] 다음 달: 3월'), '');
});

test('읽기 전 답(시간 · 장소)은 글 맨 끝 답 줄에서만, 개강반으로 정하고 답한 시간은 옮기지 않음', () => {
  const sent = `[가짜] 설명회\n${askLines({ 'b.start_time': '14:00', 'b.place': '[가짜] 3층' })}`;
  const got = withAskedLines(readExtracted({}), sent).facts.event;
  assert.deepEqual([got?.start_time.value, got?.place.value], ['14:00', '[가짜] 3층']);
  assert.equal(withAskedLines(readExtracted({}), sent, 'class_open').facts.event, null);
  assert.equal(withAskedLines(readExtracted({}), '장소: [가짜] 3층\n[가짜] 끝 인사입니다').facts.event, null);
});

// ── 되묻기 칸 ─────────────────────────────────────────

test('되묻기(읽기 전): 짧은 자료 · 읽을 낱말이 없는 자료만, 틀마다 필수 칸, 넣은 값은 규칙 읽기가 읽는 줄로', () => {
  assert.equal(tooThin('[가짜] 특강 안내', OPTS), true);
  assert.equal(tooThin('[가짜] 겨울 특강을 엽니다. 자세한 내용은 따로 알려 드리겠습니다. 많은 관심 부탁드립니다. 감사합니다', OPTS), true);
  assert.equal(tooThin('[가짜] 중2 수학 심화반을 엽니다. 화요일과 목요일 오후 5시부터 7시까지이고 3월 2일에 개강합니다. 많은 관심 바랍니다.', OPTS), false);
  assert.deepEqual(CLASS_REQUIRED, ['name', 'subject', 'grade', 'days', 'start_time']);
  assert.deepEqual(beforeAsks('class_open').map((a) => [a.key, a.input]), [['b.name', 'text'], ['b.subject', 'subject'], ['b.grade', 'grade'], ['b.days', 'days'], ['b.start_time', 'time']]);
  assert.deepEqual(beforeAsks('event_notice').map((a) => a.label), ['날짜', '시작 시각', '장소', '대상']);
  assert.deepEqual(beforeAsks('newsletter').map((a) => a.input), ['month']);
  // 종류를 골라도 메모에 이미 적은 것은 묻지 않는다(만들기 걷기 1226 — "3월 센터 소식"이라 적었는데 소식지 달을 물었다)
  const picked = (t: Parameters<typeof beforeAsks>[0], memo: string) => beforeAsks(t, readMemo(memo, OPTS)).map((a) => a.key);
  assert.deepEqual(picked('newsletter', '[가짜] 3월 센터 소식'), []);
  assert.deepEqual(picked('newsletter', '[가짜] 센터 소식. 3개월 등록'), ['b.month']);
  assert.deepEqual(picked('class_open', '[가짜] 중1 수학 화목 오후 5시'), ['b.name']);
  assert.deepEqual(picked('event_notice', '[가짜] 1월 16일 중2 설명회'), ['b.start_time', 'b.place']);
  assert.deepEqual(picked('general_notice', '[가짜] 1월 5일 휴원합니다'), ['b.target']);
  assert.deepEqual(picked('admission_info', '[가짜] 과학고 전형'), ['b.topic']);
  // "휴원 없이"는 휴원을 부정할 뿐 날짜는 적은 그대로다 — 달을 또 묻지 않는다
  assert.deepEqual(picked('newsletter', '[가짜] 3월 1일 삼일절 휴원 없이 정상 수업합니다'), []);
  // 부정 · 조건 · 지난 일 · 마감 날짜로 적힌 값은 적은 것으로 보지 않고 묻는다(PR 401 채점 뒤 — 옆 칸도 한 번씩)
  for (const [t, memo, key] of [
    ['newsletter', '[가짜] 지난 3월 소식에 이어 보냅니다', 'b.month'],
    ['newsletter', '[가짜] 3월 소식지가 아닙니다', 'b.month'],
    ['general_notice', '[가짜] 1월 5일 휴원 없이 등원', 'b.kind'],
    ['general_notice', '[가짜] 체험 행사는 없습니다', 'b.kind'],
    ['general_notice', '[가짜] 1월 5일 고등부만 휴강', 'b.kind'],
    ['general_notice', '[가짜] 폭설이면 휴원', 'b.kind'],
    ['general_notice', '[가짜] 수업 시간 변경은 없습니다', 'b.kind'],
    ['general_notice', '[가짜] 행사는 취소', 'b.kind'],
    ['general_notice', '[가짜] 1월 5일이 아니라 다른 날 휴원', 'b.date'],
    ['general_notice', '[가짜] 1월 5일까지 신청', 'b.date'],
    ['general_notice', '[가짜] 초등부 제외', 'b.target'],
    ['class_open', '[가짜] 중1 화목 오후 5시\n수학 말고 다른 과목', 'b.subject'],
    ['class_open', '[가짜] 중1 수학 오후 5시\n화요일은 쉽니다', 'b.days'],
    ['event_notice', '[가짜] 1월 16일 중2 설명회\n장소는 강당 말고 미정', 'b.place'],
    ['admission_info', '[가짜] 과학고 전형은 다루지 않습니다', 'b.category'],
  ] as const)
    assert.ok(picked(t, memo).includes(key), `${t} "${memo}" 에서 ${key} 를 묻지 않음`);
  // 종류 "모름": 어느 종류에나 쓰이는 네 칸 가운데 메모에 없는 것만(열쇠는 설명회와 같음)
  const unknown = (memo: string) => beforeAsks(null, readMemo(memo, OPTS)).map((a) => a.key);
  assert.deepEqual(beforeAsks(null).map((a) => [a.key, a.input]), [['b.date', 'date'], ['b.start_time', 'time'], ['b.place', 'text'], ['b.target', 'text']]);
  assert.deepEqual(unknown('[가짜] 설명회 합니다'), ['b.date', 'b.start_time', 'b.place', 'b.target']);
  assert.deepEqual(unknown('[가짜] 1월 16일 중2 설명회'), ['b.start_time', 'b.place']);
  assert.deepEqual(unknown('[가짜] 1월 16일 오후 2시 중2 설명회\n장소: [가짜] 3층'), []);
  // 값으로 뽑지 못해도 메모에 적혀 있으면 묻지 않는다(PR 340 채점 −1)
  assert.deepEqual(unknown('1월 16일 토요일 14시 센터 강당 학부모 간담회'), []);
  assert.deepEqual(unknown('설명회 1.16 두시 3층에서 예비중'), []);
  assert.deepEqual(unknown('1월 16일 세 시 반 로비에서 초등부 모임'), []);
  // 낱말 목록의 빠진 말 · 넘치는 말(PR 340 증분 채점 −1)
  const asks = (t: string, k: string) => unknown(t).includes(k);
  for (const t of ['정오 상담실', '한시 시청각실', '2시 도서관에서', '저녁 7시 줌으로', '온라인으로 진행', '3교실에서 모임', '본관에서 모임', '301호에서']) assert.equal(asks(`1월 16일 ${t}`, 'b.place'), false, t);
  for (const t of ['네시쯤', '두 시경', '세시 정각', '열한 시 시작']) assert.equal(asks(`1월 16일 ${t}`, 'b.start_time'), false, t);
  for (const t of ['센터에서 알립니다', '센터에서 안내드립니다', '본관 도색 안내', '영재교실 교재 안내', '과학교실 모집합니다', '강당에서 알립니다', '도서관 휴관', '온라인 예약 안내', '줌인 특강']) assert.equal(asks(t, 'b.place'), true, t);
  // 토씨 없이 적은 장소 · 그 자리에서 하는 일(PR 342 채점 −1)
  for (const t of ['1월 16일 14시 본관 초6', '3교실 초6', '과학교실 초6', '강당에서 안내 초6', '강의실에서 신청자만 초6', '본관 초6', '14:00 별관', '초6 14시 3교실']) assert.equal(asks(t, 'b.place'), false, t);
  for (const t of ['3교실 청소', '14시 본관 도색', '과학교실 초6 모집합니다', '강당에서 안내드립니다', '강당에서 안내 말씀', '센터에서 안내 초6', '도서관 안내 초6', '교실 청소합니다', '본관 안내']) assert.equal(asks(t, 'b.place'), true, t);
  // 비슷해 보여도 시각 · 장소 · 대상이 아닌 말은 그대로 묻는다
  for (const t of ['1월 16일 센터 소식', '1월 16일 한시적 휴원', '1월 16일 두 시간 걸립니다', '1월 16일 초등학교 앞 공사']) assert.deepEqual(unknown(t), ['b.start_time', 'b.place', 'b.target'], t);

  const lines = askLines({ 'b.name': '[가짜] 심화A', 'b.subject': '수학', 'b.grade': '중2', 'b.days': ['화', '목'], 'b.start_time': '17:00', 'b.place': '  ' });
  assert.equal(lines, '반 이름: [가짜] 심화A\n과목: 수학\n학년: 중2\n요일: 화, 목\n시간: 17:00');
  const c = readClasses(`[가짜] 안내\n${lines}`, OPTS).classes;
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].name?.value, c[0].subject?.value, c[0].grade?.value, c[0].days?.value, c[0].start_time?.value], ['[가짜] 심화A', '수학', '중2', ['화', '목'], '17:00']);
  const ev = readMemo(askLines({ 'b.date': '2027-01-05', 'b.start_time': '14:00', 'b.place': '[가짜] 본관 3층', 'b.target': '중2 학부모' }), OPTS);
  assert.deepEqual([ev.dates[0]?.value.start, ev.times[0]?.value.start, ev.places[0]?.value, ev.targets[0]?.value], ['2027-01-05', '14:00', '[가짜] 본관 3층', '중2 학부모']);
});

test(`되묻기(읽은 뒤): 고른 틀의 빈 필수 칸만, 최대 ${ASK_MAX}칸 · 나머지는 수만, 반이 없으면 반 1 칸`, () => {
  const full = { name: F('[가짜] A'), subject: F('수학'), grade: F('중2'), days: F(['화']), start_time: F('17:00') };
  const x = readExtracted({ facts: { classes: [full, { name: F('[가짜] B') }, {}] } });
  const r = missingAsks(x, 'class_open');
  assert.deepEqual(r.items.map((a) => a.key), ['c.1.subject', 'c.1.grade', 'c.1.days', 'c.1.start_time', 'c.2.name', 'c.2.subject', 'c.2.grade', 'c.2.days']);
  assert.equal(r.more, 1);
  assert.equal(r.items[0].label, '반 2 과목');
  assert.deepEqual(missingAsks(readExtracted({}), 'class_open').items.map((a) => a.key), ['c.0.name', 'c.0.subject', 'c.0.grade', 'c.0.days', 'c.0.start_time']);
  const ev = readExtracted({ facts: { event: { date: F('2027-01-05'), place: F('[가짜] 본관') } } });
  assert.deepEqual(missingAsks(ev, 'event_notice').items.map((a) => [a.key, a.input]), [['ev.start_time', 'time'], ['ev.target', 'text']]);
  // 일반 공지는 무슨 알림 · 언제 · 누구에게 가운데 빈 것을 묻는다(아래 시험)
  assert.deepEqual(missingAsks(ev, 'general_notice').items.map((a) => a.key), ['gn.kind', 'ev.target']);
});

// ── 일반 공지 알림 상자 · 되묻기(원장님 요구 2026-12-22) ─────────────────

test('일반 공지 되묻기(읽기 전): 무슨 알림 · 언제 · 누구에게 칸이 있고, 답 줄은 알림 종류로 다시 읽힌다', () => {
  assert.deepEqual(beforeAsks('general_notice').map((a) => [a.key, a.input]), [['b.kind', 'notice_kind'], ['b.date', 'date'], ['b.target', 'text']]);
  const lines = askLines({ 'b.kind': '안내', 'b.date': '2027-01-05', 'b.target': '중등부 학부모' });
  assert.equal(lines, '알림 종류: 안내\n날짜: 2027-01-05\n대상: 중등부 학부모');
  assert.equal(generalKindFrom(`[가짜] 알려 드립니다\n${lines}`), '안내');
  // 읽기 전에 답한 종류는 읽은 뒤 다시 묻지 않는다
  const x = readExtracted({ facts: { event: { date: F('2027-01-05'), target: F('중등부 학부모') } } });
  assert.deepEqual(missingAsks(x, 'general_notice', `[가짜] 알려 드립니다\n${lines}`), { items: [], more: 0 });
});

test('일반 공지 되묻기(읽은 뒤): 빈 것만 한 번(종류 낱말 · 날짜 한 줄이면 묻지 않음), 넣은 답은 상자로', () => {
  const none = readExtracted({});
  const r = missingAsks(none, 'general_notice', '[가짜] 알려 드립니다');
  assert.deepEqual(r.items.map((a) => [a.key, a.label]), [['gn.kind', '무슨 알림인가요'], ['ev.date', '언제인가요(날짜)'], ['ev.target', '누구에게 알리나요(대상)']]);
  // 자료에 "휴원" 낱말 · 날짜 줄 하나 · 대상 → 묻지 않음
  const read = readExtracted({ facts: { event: { target: F('전체 학부모') }, dates: [D('2027-02-14', '[가짜] 설 휴원')] } });
  assert.deepEqual(missingAsks(read, 'general_notice', '[가짜] 설 연휴 휴원 안내'), { items: [], more: 0 });
  // 날짜 줄이 둘이면 언제인지 묻는다
  const two = readExtracted({ facts: { event: { target: F('전체') }, dates: [D('2027-02-14', '[가짜] 가'), D('2027-02-20', '[가짜] 나')] } });
  assert.deepEqual(missingAsks(two, 'general_notice', '[가짜] 휴원').items.map((a) => a.key), ['ev.date']);
  // 답 넣기: 종류는 상자 값으로 맞추고 상자 자료가 검사를 통과한다
  const filled = fillAsks(none, { 'gn.kind': '쉬는 날', 'ev.date': '2027-01-05', 'ev.target': '[가짜] 중등부' });
  assert.equal(filled.facts.notice_kind?.value, '휴원');
  const box = generalFacts(filled, '');
  assert.deepEqual(box, { kind: '휴원', start_date: '2027-01-05', target: '[가짜] 중등부' });
  assert.equal(validateGeneralNotice(box).ok, true);
  assert.deepEqual(missingAsks(filled, 'general_notice', ''), { items: [], more: 0 });
});

test('읽기 전 되묻기 답 줄: 읽은 결과의 빈 칸에만 넣고(사람 값 · 자료의 어디서 = 답 줄), 읽은 값은 그대로', () => {
  const sent = `[가짜] 승강기 점검\n${askLines({ 'b.kind': '안내', 'b.date': '2027-01-05', 'b.target': '전체 학부모' })}`;
  const x = withAskedLines(readExtracted({}), sent);
  assert.deepEqual([x.facts.notice_kind?.value, x.facts.event?.date.value, x.facts.event?.target.value], ['안내', '2027-01-05', '전체 학부모']);
  assert.equal(x.facts.event?.date.status, 'ok');
  assert.equal(x.facts.event?.date.quote, '날짜: 2027-01-05');
  assert.ok(sent.includes(x.facts.event?.target.quote ?? '-'));
  assert.deepEqual(missingAsks(x, 'general_notice', sent), { items: [], more: 0 });
  // 읽은 값이 있는 칸은 그대로 · 날짜 꼴이 아닌 답은 넣지 않음
  const read = readExtracted({ facts: { event: { target: F('[가짜] 중등부') } } });
  const y = withAskedLines(read, '대상: 전체\n날짜: 다음 주');
  assert.equal(y.facts.event?.target.value, '[가짜] 중등부');
  assert.equal(y.facts.event?.date.status, 'empty');
  assert.equal(read.facts.event?.date.status, 'empty', '원래 결과는 바꾸지 않음');
});

test('일반 공지 알림 상자: 읽은 칸(종류 · 날짜 · 시각 · 장소 · 대상 · 할 일)을 채우고, 규칙에 어긋난 칸 · 빈 칸은 넣지 않는다', () => {
  assert.equal(generalKindFrom('[가짜] 2월 14일은 설 연휴로 휴원합니다'), '휴원');
  assert.equal(generalKindFrom('[가짜] 토요일 수업 시간이 다음 주부터 변경됩니다'), '일정 변경');
  assert.equal(generalKindFrom('[가짜] 겨울 과학 체험 행사에 초대합니다'), '행사');
  assert.equal(generalKindFrom('[가짜] 교재를 나눠 드립니다'), '');
  // 쉬는 낱말을 부정하면 휴원으로 정하지 않는다(채점 #308 −4) — 비워 두면 되묻기가 묻는다
  for (const memo of ['[가짜] 휴강 없이 방학 내내 정상 수업합니다', '[가짜] 설 연휴에도 휴원하지 않습니다', '[가짜] 방학에도 쉬지 않고 수업합니다', '[가짜] 공휴일 휴원 없이 정상 운영합니다'])
    assert.equal(generalKindFrom(memo), '', memo);
  assert.equal(generalKindFrom('[가짜] 12월 24일 휴원합니다. 25일부터는 정상 수업합니다'), '', '정상 수업이 함께 있으면 정하지 않고 묻는다');
  assert.equal(generalKindFrom('[가짜] 다음 주 월요일은 휴강입니다'), '휴원');
  // 일부 · 조건 · 지난 일 · 일정 변경 없음 · 행사 취소도 정하지 않고 묻는다(PR 401 채점 뒤)
  for (const memo of ['[가짜] 1월 5일 고등부만 휴강합니다', '[가짜] 폭설이면 휴원합니다', '[가짜] 어제 휴원했습니다', '[가짜] 수업 시간 변경은 없습니다', '[가짜] 체험 행사는 취소되었습니다'])
    assert.equal(generalKindFrom(memo), '', memo);
  assert.equal(noticeKindOf('휴원 아님'), '');
  assert.deepEqual(['', '휴원', '휴강', '일정 바뀜', '축제', '알림', '기타'].map(noticeKindOf), ['', '휴원', '휴원', '일정 변경', '행사', '안내', '그 밖']);
  const x = readExtracted({
    points: [
      { text: '[가짜] 2월 13일까지 신청서를 내 주세요', quotes: [] },
      { text: '[가짜] 실내화를 챙겨 주세요', quotes: [] },
      { text: '[가짜] 2월 14일은 쉽니다', quotes: [] },
    ],
    facts: {
      event: { date: F('2027-02-14'), end_date: F('2027-02-10'), start_time: F('09:00'), end_time: F('18:00'), place: F('[가짜] 본관'), target: F('전체 학부모'), capacity: F('30') },
    },
  });
  assert.deepEqual(generalTodos(x), ['[가짜] 2월 13일까지 신청서를 내 주세요', '[가짜] 실내화를 챙겨 주세요']);
  const box = generalFacts(x, '[가짜] 설 연휴 휴원 안내');
  // 끝 날짜가 시작보다 앞이면 그 칸만 뺀다 · 정원은 상자에 칸이 없다
  assert.deepEqual(box, { kind: '휴원', start_date: '2027-02-14', start_time: '09:00', end_time: '18:00', target: '전체 학부모', place: '[가짜] 본관', todos: ['[가짜] 2월 13일까지 신청서를 내 주세요', '[가짜] 실내화를 챙겨 주세요'] });
  assert.equal(validateGeneralNotice(box).ok, true);
  assert.equal(generalFacts(readExtracted({}), '[가짜] 교재 안내'), null);
});

test('소식지 안내가 지금 동작과 맞다: 다음 화면 [AI 로 소식 문장 만들기]가 머리말 · 카드 설명을 쓴다(최종 걸어 보기 1222 E1) · 내용 빈 일정은 미리 알림(G6)', () => {
  for (const s of [MF_TEXT.nlNote, MF_NL_TEXT.aiText]) {
    assert.doesNotMatch(s, /AI 글을 쓰지 않습니다/, s);
    assert.match(s, /\[AI 로 소식 문장 만들기\]/, s);
  }
  const T = MF_NL_TEXT as unknown as Record<string, string>;
  assert.match(T.emptyTitle ?? '', /내용이 비어 있습니다.*\[다음\]/);
});

test('한글 · 워드 자료 카드: 그림 줄이 이미 말한 "문서당 3장까지"를 되풀이하지 않는 짧은 말 · "그림"을 뺀 한글 안내(G8)', () => {
  const F = MF_FILES_TEXT as unknown as Record<string, string>;
  const R = MF_TEXT as unknown as Record<string, string>;
  assert.ok(F.docImagesMore && !F.docImagesMore.includes('문서당'), F.docImagesMore);
  assert.ok(R.hwpSkipPics && !R.hwpSkipPics.includes('그림'), R.hwpSkipPics);
  // 두 형식 모두 번호 · 글머리표 · 제목을 읽는다 — 낡은 안내를 보이지 않는다
  for (const s of [R.hwpSkip, R.hwpSkipPics]) assert.doesNotMatch(s ?? '자동 번호', /자동 번호|글머리표|제목/);
});

test('③ 빠진 칸 (필수)/(선택)은 글 만들기 화면 · 검사와 같은 규칙: 설명회는 날짜 · 시작 시각만 필수, 장소 · 대상은 선택 · 상자 안내도 섞임으로(PR #321 채점 D1)', () => {
  const req = (items: { key: string; required?: boolean }[]) => items.map((a) => [a.key, a.required]);
  assert.deepEqual(req(missingAsks(readExtracted({}), 'event_notice').items), [['ev.date', true], ['ev.start_time', true], ['ev.place', false], ['ev.target', false]]);
  assert.ok(missingAsks(readExtracted({}), 'class_open').items.every((a) => a.required === true));
  assert.ok(missingAsks(readExtracted({}), 'general_notice').items.every((a) => a.required === false));
  const kindOf = (ask as Record<string, unknown>).missingKind as ((i: unknown[]) => string) | undefined;
  assert.equal(typeof kindOf, 'function');
  assert.equal(kindOf!(missingAsks(readExtracted({}), 'event_notice').items), 'mixed');
  assert.equal(kindOf!(missingAsks(readExtracted({}), 'class_open').items), 'required');
  assert.equal(kindOf!(missingAsks(readExtracted({}), 'general_notice').items), 'optional');
  const T = MF_FIX_TEXT as unknown as Record<string, string>;
  assert.match(T.missingHelpMixed ?? '', /\(필수\) 칸은 .*\(선택\) 칸은 넣지 않아도/);
});

test('걸음 표시 한 벌: 자료로 만들기 세 걸음 + 글 만들기 걸음(틀 고르기 뺌)을 두 화면이 같이 쓴다(최종 걸어 보기 1222 G5)', () => {
  const flowSteps = (mfRead as Record<string, unknown>).flowSteps as ((w: { key: string; label: string }[]) => { key: string; label: string }[]) | undefined;
  assert.equal(typeof flowSteps, 'function');
  const write = [{ key: 'pick', label: '틀 고르기' }, { key: 'info', label: '주요 정보' }, { key: 'make', label: '만들기' }, { key: 'preview', label: '미리보기' }, { key: 'request', label: '공개' }];
  assert.deepEqual(flowSteps!(write).map((s) => s.label), ['자료 넣기', '무엇을 만들까', '확인', '주요 정보', '만들기', '미리보기', '공개']);
  assert.deepEqual(flowSteps!(write).slice(0, 3).map((s) => s.key), ['mf-input', 'mf-kind', 'mf-check']);
});

test('걸음 수는 글 종류와 상관없이 7: 만들기 걸음이 없는 소식지는 그 자리를 건너뜀으로 남겨 번호가 흐름 가운데 바뀌지 않는다(PR #323 채점 G5 −1)', () => {
  const flowSteps = (mfRead as Record<string, unknown>).flowSteps as (w: { key: string; label: string }[]) => { key: string; label: string; skip?: boolean }[];
  const nl = [{ key: 'pick', label: '틀 고르기' }, { key: 'info', label: '주요 정보' }, { key: 'preview', label: '미리보기' }, { key: 'request', label: '확인 요청' }];
  const got = flowSteps(nl);
  assert.deepEqual(got.map((s) => s.label), ['자료 넣기', '무엇을 만들까', '확인', '주요 정보', '만들기', '미리보기', '확인 요청']);
  assert.deepEqual(got.map((s) => s.skip === true), [false, false, false, false, true, false, false]);
  // 만들기가 있는 틀은 건너뜀 없음 — 두 줄의 같은 자리는 같은 걸음
  const misc = flowSteps([nl[0], nl[1], { key: 'make', label: '만들기' }, nl[2], nl[3]]);
  assert.deepEqual(misc.map((s) => s.key), got.map((s) => s.key));
  assert.ok(misc.every((s) => !s.skip));
});
