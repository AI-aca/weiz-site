/**
 * 입력 쉽게 W-C 단위 시험 — 메모 → 칸 채우기 계획(editor/memo-fill.ts) · 틀 고르기 묶음 · 틀이 정하는 분류(editor/template-pick.ts) ·
 * 반 복사 알림 문구(editor/classes.ts copiedText). 입력은 모두 직접 지은 [가짜] 메모(계획서 1-11 M1 · M2 · M4 · M5 · M7).
 *
 * 실행: node --test src/lib/admin/__tests__/memo-fill.test.ts (editor.test.ts 가 불러 CI 단위 시험에도 든다)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readClasses, readEvent } from '../memo-parse.ts';
import {
  CLASS_FILL_KEYS,
  FILL_TEXT,
  classMarkKey,
  daysText,
  eventMarkKey,
  liveState,
  openGuesses,
  pendingFrom,
  pendingOf,
  planClassFill,
  COPY_CLEARED_KEYS,
  remapClassMarks,
  planEventFill,
  setClassValue,
  EVENT_TITLE_KEY,
  GUESS_SHORT,
  MISSING_HINT,
  markLabel,
  type FillMark,
  type MarkKey,
} from '../editor/memo-fill.ts';
import { copiedText, copyClass, emptyClass } from '../editor/classes.ts';
import { DIRECT_STORY_CARDS, DIRECT_STORY_CATEGORY, FREQUENT_TEMPLATES, MISC_CARD, directStoryHref, presetCategory, templateCategory, templateGroups } from '../editor/template-pick.ts';
import { EMPTY_EVENT_FORM } from '../post-event-input.ts';
import { MAX_CLASSES, validateClassOpen } from '../../post-template.ts';
import { TEMPLATE_CODES } from '../../posts.ts';

const BASE = { base: '2026-12-09' };
const M1 = '3월 2일 개강 중1 심화수학 화목 5시~7시';

test('M1 깔끔한 메모: 빈 반에 7칸을 채우고 연도 · 오후 짐작은 노란 칸', () => {
  const plan = planClassFill([], readClasses(M1, BASE));
  assert.equal(plan.next.length, 1);
  const row = plan.next[0];
  assert.deepEqual(
    { name: row.name, subject: row.subject, grade: row.grade, days: row.days, start_time: row.start_time, end_time: row.end_time, start_date: row.start_date, desc: row.desc },
    { name: '중1 심화수학', subject: '수학', grade: '중1', days: ['화', '목'], start_time: '17:00', end_time: '19:00', start_date: '2027-03-02', desc: '' },
  );
  assert.equal(plan.filled, 7);
  assert.equal(plan.guesses, 3, '개강일(연도) · 시작 · 끝(오후)');
  assert.equal(plan.differs, 0);
  assert.equal(plan.marks.get(classMarkKey(0, 'start_date'))?.state, 'guess');
  assert.deepEqual(plan.marks.get(classMarkKey(0, 'start_date'))?.guess, ['year']);
  assert.equal(plan.marks.get(classMarkKey(0, 'start_time'))?.state, 'guess');
  assert.equal(plan.marks.get(classMarkKey(0, 'days'))?.state, 'filled');
  assert.equal(plan.marks.get(classMarkKey(0, 'days'))?.quote, '화목');
  // 채운 반은 기존 검증을 그대로 통과한다(형식이 같다)
  const v = validateClassOpen({ classes: plan.next });
  assert.ok(v.kind === 'class_open' && v.ok, JSON.stringify(v));
});

test('지어낸 값 0: 채운 칸마다 원문 조각이 메모에 글자 그대로 있다', () => {
  for (const memo of [M1, '중1 수학 심화반 화,목 저녁 5~7 / 개강 3/2쯤', '중2 과학반']) {
    const plan = planClassFill([], readClasses(memo, BASE));
    for (const [key, m] of plan.marks) {
      if (m.state === 'missing') continue;
      for (const q of m.quote.split(' · ')) assert.ok(memo.includes(q), `${memo} / ${key}: "${q}"`);
    }
  }
});

test('M4 값 몇 개만: 나머지는 "메모에 없음"(missing), 한 줄 설명은 건드리지 않는다', () => {
  const plan = planClassFill([], readClasses('중2 과학반', BASE));
  const row = plan.next[0];
  assert.equal(row.subject, '과학');
  assert.equal(row.grade, '중2');
  assert.deepEqual(row.days, []);
  assert.equal(row.start_time, '');
  for (const k of ['days', 'start_time', 'end_time', 'start_date'] as const) assert.equal(plan.marks.get(classMarkKey(0, k))?.state, 'missing', k);
  assert.equal(plan.marks.has('0.desc'), false);
  assert.equal(plan.guesses, 0);
});

test('손으로 넣은 칸은 덮어쓰지 않는다: 다르면 differs, 같으면 filled(노란 칸 아님)', () => {
  const hand = { ...emptyClass(), name: '[가짜] 손으로 넣은 반', start_time: '18:00', start_date: '2027-03-02', desc: '[가짜] 설명' };
  const plan = planClassFill([hand], readClasses(M1, BASE));
  const row = plan.next[0];
  assert.equal(row.name, '[가짜] 손으로 넣은 반');
  assert.equal(row.start_time, '18:00');
  assert.equal(row.desc, '[가짜] 설명');
  assert.equal(plan.marks.get(classMarkKey(0, 'name'))?.state, 'differs');
  assert.equal(plan.marks.get(classMarkKey(0, 'start_time'))?.state, 'differs');
  assert.equal(plan.marks.get(classMarkKey(0, 'start_time'))?.value, '17:00');
  // 개강일은 손 값과 메모 값이 같다 → 짐작이어도 노란 칸으로 두지 않는다
  assert.equal(plan.marks.get(classMarkKey(0, 'start_date'))?.state, 'filled');
  assert.equal(plan.differs, 2);
  // 손 값이 든 칸은 원래 객체도 바뀌지 않는다(계획은 복사본에)
  assert.equal(hand.start_time, '18:00');
  assert.equal(hand.subject, '');
});

test('반이 여럿: 메모의 n 번째 반 → n 번째 반 칸, 한도(MAX_CLASSES)를 넘으면 알림만', () => {
  const memo = '중1 심화수학 화목 5시~7시\n중2 과학반 토 10:00-12:00';
  const plan = planClassFill([], readClasses(memo, BASE));
  assert.equal(plan.next.length, 2);
  assert.equal(plan.next[1].subject, '과학');
  assert.deepEqual(plan.next[1].days, ['토']);
  const capped = planClassFill([], readClasses(memo, BASE), 1);
  assert.equal(capped.next.length, 1);
  assert.match(capped.notes.join('\n'), /1개까지/);
  assert.ok(MAX_CLASSES >= 2);
});

test('M5 빈 메모 · 읽을 값 없음은 읽기 단계에서 막힌다(채우기 계획을 만들지 않음)', () => {
  assert.equal(readClasses('', BASE).read.status, 'empty');
  assert.equal(readClasses('   \n ', BASE).read.status, 'empty');
  assert.equal(readClasses('🙂🙂', BASE).classes.length, 0);
  assert.equal(readEvent('안녕하세요', BASE).read.status, 'nothing');
});

test('M7 다른 과목 · 전화번호: 과목은 비우고 읽지 못한 곳에 이유를 남긴다, 전화번호는 칸에 들어가지 않는다', () => {
  const memo = '중1 영어반 화목 5시~7시 문의 010-1234-5678';
  const plan = planClassFill([], readClasses(memo, BASE));
  const row = plan.next[0];
  assert.equal(row.subject, '');
  assert.ok(!JSON.stringify(plan.next).includes('010'), '전화번호 숫자가 칸에 들어갔습니다');
  assert.ok(plan.notes.some((n) => n.includes('수학 · 과학')), plan.notes.join('\n'));
});

test('liveState: 값을 고치면 표시가 사라지고, 메모 값으로 맞추면 differs → filled', () => {
  const g: FillMark = { state: 'guess', value: '17:00', quote: '5시', guess: ['pm'] };
  assert.equal(liveState(g, '17:00'), 'guess');
  assert.equal(liveState(g, '18:00'), null);
  const d: FillMark = { state: 'differs', value: '17:00', quote: '5시', guess: ['pm'] };
  assert.equal(liveState(d, '18:00'), 'differs');
  assert.equal(liveState(d, '17:00'), 'filled', '손으로 메모 값에 맞춘 칸은 노란 칸이 아니다');
  assert.equal(liveState(d, ''), null);
  const m: FillMark = { state: 'missing', value: '', quote: '', guess: [] };
  assert.equal(liveState(m, ''), 'missing');
  assert.equal(liveState(m, '중1'), null);
});

test('남은 노란 칸 · 보관본: 원문 조각 없이 칸 이름 · 값 · 짐작만, 모양이 틀린 줄은 버린다', () => {
  const plan = planClassFill([], readClasses(M1, BASE));
  const values: Record<MarkKey, string> = { '0.start_date': '2027-03-02', '0.start_time': '17:00', '0.end_time': '19:00' };
  const valueOf = (k: MarkKey) => values[k] ?? '';
  const pend = pendingOf(plan.marks, valueOf);
  assert.deepEqual(pend.map((p) => p.key).sort(), ['0.end_time', '0.start_date', '0.start_time']);
  assert.ok(pend.every((p) => !('quote' in p)), '보관본에 메모 원문 조각이 들어갑니다');
  // 하나를 [맞음] → 남은 노란 칸 2
  plan.marks.get('0.start_date')!.state = 'filled';
  assert.equal(openGuesses(plan.marks, valueOf).length, 2);
  // 값을 고치면 노란 칸이 아니다
  values['0.start_time'] = '16:00';
  assert.deepEqual(openGuesses(plan.marks, valueOf), ['0.end_time']);
  assert.deepEqual(pendingFrom(JSON.parse(JSON.stringify(pend))), pend);
  assert.deepEqual(pendingFrom([{ key: '<script>', value: 'x', guess: ['year'] }, { key: '0.name', value: '', guess: ['year'] }, { key: 'ev.at', value: '2027-01-16T10:30', guess: ['nope'] }, 'x', null]), []);
  assert.deepEqual(pendingFrom('nope'), []);
});

test('설명회 메모: 일시(날짜+시각) · 장소 · 대상(학년 범위 + 덧붙이는 말 + 재원생) · 정원, 연도 짐작은 노란 칸', () => {
  const ev = readEvent('1월 16일 토 10시반 3층 강의실 중1~2 학부모 정원 30명', BASE);
  const plan = planEventFill({ ...EMPTY_EVENT_FORM }, ev, BASE.base);
  assert.equal(plan.next.at, '2027-01-16T10:30');
  assert.equal(plan.next.location, '3층 강의실');
  assert.deepEqual(plan.next.target_grades, ['중1', '중2']);
  assert.equal(plan.next.target, '학부모');
  assert.equal(plan.next.enrolled_only, false);
  assert.equal(plan.next.capacity, '30');
  assert.equal(plan.next.apply, '', '신청 마감은 메모에서 채우지 않는다');
  assert.equal(plan.marks.get(eventMarkKey('at'))?.state, 'guess');
  assert.deepEqual(plan.marks.get(eventMarkKey('at'))?.guess, ['year']);
  assert.equal(plan.marks.get(eventMarkKey('at'))?.quote, '1월 16일 · 10시반');
  assert.equal(plan.marks.get(eventMarkKey('end'))?.state, 'missing');
  assert.equal(plan.guesses, 1);

  const enrEv = readEvent('2027년 2월 10일 14시 세미나실 재원생 전용 초5~중1 학부모', BASE);
  const enrPlan = planEventFill({ ...EMPTY_EVENT_FORM, target_grades: [] }, enrEv, BASE.base);
  assert.deepEqual(enrPlan.next.target_grades, ['초5', '초6', '중1']);
  // 재채점 막음 #3: 채우기는 재원생 대상을 켜지 않는다(긍정 · 부정 · 섞인 글 모두) — 메모에 "재원생"이 있으면 알림(enrolledHint)만
  assert.equal(enrPlan.next.enrolled_only, false, '"재원생 전용"이어도 체크는 켜지 않는다');
  assert.equal(enrPlan.enrolledHint, true);
  assert.equal(plan.enrolledHint, false, '재원생이라는 말이 없으면 알림 없음');

  for (const memo of [
    '2027년 5월 15일 14시 세미나실 재원생 대상 초5~중1 학부모',
    '2027년 3월 10일 14시 세미나실 재원생 대상이 아닙니다 초5~중1 학부모',
    '2027년 3월 10일 14시 세미나실 재원생 전용이 아닙니다 초5~중1 학부모',
    '2027년 3월 10일 14시 세미나실 재원생 학부모 및 일반 학부모 초5~중1',
    '2027년 3월 10일 14시 세미나실 재원생 대상(일반생도 참석 가능) 초5~중1',
    '2027년 3월 10일 14시 세미나실 재원생 · 타원생 모두 초5~중1 학부모',
    '2027년 3월 10일 14시 세미나실 재원생이 아니어도 참석 가능합니다 초5~중1 학부모',
    '2027년 3월 10일 14시 세미나실 비재원생 대상 초5~중1 학부모',
  ]) {
    const p = planEventFill({ ...EMPTY_EVENT_FORM, target_grades: [] }, readEvent(memo, BASE), BASE.base);
    assert.equal(p.next.enrolled_only, false, `체크는 켜지 않음: ${memo}`);
    assert.equal(p.enrolledHint, true, `알림: ${memo}`);
    // 이미 켜 둔 체크는 그대로(채우기가 끄지도 않는다)
    const on = planEventFill({ ...EMPTY_EVENT_FORM, target_grades: [], enrolled_only: true }, readEvent(memo, BASE), BASE.base);
    assert.equal(on.next.enrolled_only, true, `켜 둔 값 유지: ${memo}`);
  }

  // 재채점 막음 #2: 두 칸이 잠긴 DB(targetLocked) — 대상 학년 · 재원생 대상을 건드리지 않고 알림도 내지 않는다. 대상 글은 학년째 덧붙이는 말 칸에
  const locked = planEventFill({ ...EMPTY_EVENT_FORM, target_grades: [] }, readEvent('2027년 2월 10일 14시 세미나실 재원생 전용 초5~중1 학부모', BASE), BASE.base, { targetLocked: true });
  assert.deepEqual(locked.next.target_grades, []);
  assert.equal(locked.next.enrolled_only, false);
  assert.equal(locked.enrolledHint, false);
  assert.match(locked.next.target, /초5~중1/);

  // 예비 학년 문맥("예비 중1 학부모")은 학년만 떼어 의미가 변형되지 않게 원문 그대로 둔다
  const prePlan = planEventFill({ ...EMPTY_EVENT_FORM, target_grades: [] }, readEvent('2027년 3월 10일 14시 세미나실 예비 중1 학부모', BASE), BASE.base);
  assert.deepEqual(prePlan.next.target_grades, []);
  assert.equal(prePlan.next.target, '예비 중1 학부모');
});

test('설명회: 날짜만 있으면 일시를 지어내지 않는다, 손으로 넣은 장소는 그대로', () => {
  const ev = readEvent('2027년 1월 16일 3층 강의실', BASE);
  const plan = planEventFill({ ...EMPTY_EVENT_FORM, location: '[가짜] 손 장소' }, ev, BASE.base);
  assert.equal(plan.next.at, '');
  assert.equal(plan.next.location, '[가짜] 손 장소');
  assert.equal(plan.marks.get(eventMarkKey('location'))?.state, 'differs');
  assert.ok(plan.notes.some((n) => n.startsWith('일시:')), plan.notes.join('\n'));
});

test('설명회 제목(관리자 점검 1220 (가) 7): 행사 이름 줄 → 제목(짐작 아님), 한 줄에 섞였으면 떼어 낸 이름을 노란 칸, 못 찾으면 missing + 무엇을 넣을지', () => {
  // 행사 이름만 든 줄
  let ev = readEvent('겨울방학 영재원 대비 설명회\n12월 27일 토 오후 2시\n송도센터 3층 세미나실\n초5~중1 학부모 정원 30명', BASE);
  assert.equal(ev.title?.value, '겨울방학 영재원 대비 설명회');
  assert.deepEqual(ev.title?.guess, []);
  let plan = planEventFill(EMPTY_EVENT_FORM, ev, BASE.base, { title: '' });
  assert.equal(plan.title, '겨울방학 영재원 대비 설명회');
  assert.equal(plan.marks.get(EVENT_TITLE_KEY)?.state, 'filled');
  // 한 줄에 날짜 · 시각 · 장소 · 정원과 섞임: 값을 빼고 이름만, 노란 칸
  ev = readEvent('12/27(토) 14:00 겨울방학 입시 설명회, 장소 송도센터 세미나실, 정원 30명', BASE);
  assert.equal(ev.title?.value, '겨울방학 입시 설명회');
  assert.deepEqual(ev.title?.guess, ['title']);
  plan = planEventFill(EMPTY_EVENT_FORM, ev, BASE.base, { title: '' });
  assert.equal(plan.title, '겨울방학 입시 설명회');
  assert.equal(plan.marks.get(EVENT_TITLE_KEY)?.state, 'guess');
  assert.ok(openGuesses(plan.marks, (k) => (k === EVENT_TITLE_KEY ? plan.title : '')).includes(EVENT_TITLE_KEY), '확인 전에는 다음 걸음으로 가지 않는다');
  assert.equal(GUESS_SHORT.title, '제목 짐작');
  // 이름표 줄
  assert.equal(readEvent('제목: 신입생 학부모 간담회\n1월 10일 10시', BASE).title?.value, '신입생 학부모 간담회');
  // 손으로 넣은 제목은 덮지 않는다
  plan = planEventFill(EMPTY_EVENT_FORM, readEvent('겨울방학 입시 설명회\n1월 10일 10시', BASE), BASE.base, { title: '[가짜] 손 제목' });
  assert.equal(plan.title, '[가짜] 손 제목');
  assert.equal(plan.marks.get(EVENT_TITLE_KEY)?.state, 'differs');
  // 행사 이름이 없는 메모: 지어내지 않고 missing, 화면은 무엇을 넣을지 알린다
  ev = readEvent('1월 16일 토 10시반 3층 강의실 중1~2 학부모 정원 30명', BASE);
  assert.equal(ev.title, undefined);
  plan = planEventFill(EMPTY_EVENT_FORM, ev, BASE.base, { title: '' });
  assert.equal(plan.title, '');
  assert.equal(plan.marks.get(EVENT_TITLE_KEY)?.state, 'missing');
  assert.match(MISSING_HINT[EVENT_TITLE_KEY], /^메모에서 행사 이름\(설명회 · 간담회 · 행사 …\)을 찾지 못했습니다\. 제목 칸에 적어 주세요\. 예: /);
  assert.equal(markLabel(EVENT_TITLE_KEY), '제목');
  // PR #287 채점 B1 · N1 · N2: 행사 낱말이 든 안내 · 주의 · 문의 줄과 방 이름은 제목이 아니다 — 넣지 않고 missing(무엇을 넣을지)
  for (const memo of [
    '1월 10일 오후 2시 3층\n행사 당일 주차 어려움',
    '1월 10일 오후 2시 3층\n모임 뒤 개별 상담 가능',
    '설명회 문의 010-1234-5678 1월 10일',
    '안녕하세요, 이번 설명회는 1월 10일 오후 2시입니다',
    '1월 10일 오후 2시 세미나실 정원 30명',
    '1월 10일 오후 2시 대회의실',
    '1월 10일 오후 2시 체험학습실',
    '1월 10일 오후 2시 행사장 B홀',
    '설명회 준비물: 필기도구',
  ]) {
    ev = readEvent(memo, BASE);
    assert.equal(ev.title, undefined, `${memo} → ${JSON.stringify(ev.title)}`);
    assert.equal(planEventFill(EMPTY_EVENT_FORM, ev, BASE.base, { title: '' }).marks.get(EVENT_TITLE_KEY)?.state, 'missing', memo);
  }
  // 줄 전체가 행사 낱말로 끝나는 이름이면 안내 말("상담")이 들어도 이름
  ev = readEvent('입시 상담 설명회\n1월 10일 10시', BASE);
  assert.equal(ev.title?.value, '입시 상담 설명회');
  assert.deepEqual(ev.title?.guess, []);
  // 안내 줄 뒤에 이름 줄이 있으면 이름 줄을 쓴다
  ev = readEvent('행사 당일 주차 어려움\n신입생 학부모 간담회\n1월 10일 10시', BASE);
  assert.equal(ev.title?.value, '신입생 학부모 간담회');
  assert.deepEqual(ev.title?.guess, []);
  // 행사 낱말로 끝나지 않는 이름(근거가 약함)은 넣더라도 노란 칸
  ev = readEvent('겨울방학 수학 캠프 1기\n1월 10일 10시', BASE);
  assert.equal(ev.title?.value, '겨울방학 수학 캠프 1기');
  assert.deepEqual(ev.title?.guess, ['title']);
  // 보관본의 노란 칸에도 제목이 남는다(키 꼴)
  assert.deepEqual(pendingFrom([{ key: EVENT_TITLE_KEY, value: '겨울방학 입시 설명회', guess: ['title'] }]), [{ key: 'ev.title', value: '겨울방학 입시 설명회', guess: ['title'] }]);
});

test('daysText · setClassValue: 요일 순서와 되돌림', () => {
  assert.equal(daysText(['목', '화']), '화,목');
  const r = emptyClass();
  setClassValue(r, 'days', '화,목');
  assert.deepEqual(r.days, ['화', '목']);
  setClassValue(r, 'days', '');
  assert.deepEqual(r.days, []);
  setClassValue(r, 'grade', '중1');
  assert.equal(r.grade, '중1');
  assert.deepEqual([...CLASS_FILL_KEYS], ['name', 'subject', 'grade', 'days', 'start_time', 'end_time', 'start_date']);
});

test('안내 문구: 메모 칸 도움말 · 결과 줄', () => {
  assert.equal(FILL_TEXT.help, '핵심 정보를 적거나 붙여 넣으세요. 대충 써도 됩니다. 학생 이름 · 전화번호는 적지 마세요.');
  assert.equal(FILL_TEXT.result(7, 3, 0), '칸 7개를 채웠습니다. 노란 칸 3곳을 확인해 주세요. 맞으면 [맞음]을 눌러 주세요.');
  // 남은 노란 칸 수를 따라간다(채점 103 작음 2): 3 → 1 → 0(끝난 상태 문구)
  assert.equal(FILL_TEXT.result(7, 1, 0, true), '칸 7개를 채웠습니다. 노란 칸 1곳을 확인해 주세요. 맞으면 [맞음]을 눌러 주세요.');
  assert.equal(FILL_TEXT.result(7, 0, 0, true), '칸 7개를 채웠습니다. 노란 칸을 모두 확인했습니다.');
  assert.equal(FILL_TEXT.result(7, 0, 0, false), '칸 7개를 채웠습니다.');
  assert.doesNotMatch(FILL_TEXT.result(7, 0, 1, true), /노란 칸 \d/);
  assert.equal(FILL_TEXT.result(0, 0, 2), '새로 채운 칸이 없습니다. 이미 넣은 값과 메모 값이 다른 칸 2곳은 그대로 두었습니다.');
});

test('반 복사 알림: 숫자 뒤에 "을/를"을 붙이지 않는다(반 2을 → 반 2의 내용을)', () => {
  for (let n = 1; n <= 12; n++) {
    const t = copiedText(n, n + 1);
    assert.doesNotMatch(t, /반 \d+[을를]/, t);
  }
  assert.equal(copiedText(2, 3), '반 2의 내용을 복사해 반 3에 넣었습니다. 반 이름과 개강일을 확인해 주세요.');
});

test('틀 고르기 묶음: 자주 쓰는 4개가 맨 위, 모든 틀이 한 번씩, 못 쓰는 틀은 접는 묶음', () => {
  const groups = templateGroups();
  assert.equal(groups[0].key, 'frequent');
  assert.deepEqual(groups[0].codes, ['class_open', 'event_notice', 'newsletter', 'general_notice']);
  assert.deepEqual([...FREQUENT_TEMPLATES], groups[0].codes);
  const all = groups.flatMap((g) => g.codes);
  // 통합 입시정보(admission_info)는 공지 · 센터 이야기 글 만들기의 틀 고르기에 두지 않는다(원장님 전용 입시정보 길 — 입시정보 계획서 1-C · 1-I W-E)
  assert.deepEqual([...all].sort(), TEMPLATE_CODES.filter((c) => c !== 'admission_info').sort());
  assert.equal(all.includes('admission_info'), false);
  assert.equal(new Set(all).size, all.length);
  const closed = groups.find((g) => g.key === 'closed');
  assert.ok(closed?.fold);
  assert.ok(closed?.codes.includes('result_news') && closed.codes.includes('admission_story'));
  assert.ok(groups.filter((g) => g.key !== 'closed').every((g) => !g.fold));
});

test('틀 고르기 묶음(관리자 점검 1218 F2): 센터 이야기에서 오면 센터 이야기 묶음이 맨 위, 나머지 차례 · 틀은 그대로', () => {
  const keys = (g: ReturnType<typeof templateGroups>) => g.map((x) => x.key);
  assert.deepEqual(keys(templateGroups(false, 'story')), ['story', 'frequent', 'notice', 'closed'].filter((k) => keys(templateGroups()).includes(k as never)));
  assert.equal(templateGroups(false, 'story')[0].key, 'story');
  assert.deepEqual(templateGroups(false, 'notice'), templateGroups());
  assert.deepEqual(templateGroups(true, 'admission'), templateGroups(true));
  const codes = (g: ReturnType<typeof templateGroups>) => g.flatMap((x) => x.codes).sort();
  assert.deepEqual(codes(templateGroups(true, 'story')), codes(templateGroups(true)));
});

test('센터 이야기 직접 쓰기 카드(관리자 점검 1218 F2): 내신분석 · 내신 우수자 — 모두 분류 목록 안, 주소는 분류를 싣는다. 센터 이모저모는 글 만들기 화면 카드(원장님 요구 2026-12-16)', () => {
  assert.deepEqual(DIRECT_STORY_CARDS.map((c) => c.category), ['내신분석', '내신 우수자']);
  assert.equal(MISC_CARD.category, '센터 이모저모');
  assert.ok(MISC_CARD.desc.includes('AI 없이 직접 써도 됩니다'), MISC_CARD.desc);
  for (const c of DIRECT_STORY_CARDS) {
    const url = new URL(directStoryHref(c.category), 'https://example.test');
    assert.equal(url.pathname, '/admin/stories/');
    assert.equal(presetCategory(url.search, 'story'), c.category);
    assert.ok(c.desc.includes(`분류는 ${c.category}`), c.desc);
  }
});

test('틀이 정하는 분류(A2): 센터 이야기 두 틀만 자동, 공지 틀 · 틀 없음은 null(예전과 같은 결과)', () => {
  assert.equal(templateCategory('class_look'), '수업 살펴보기');
  assert.equal(templateCategory('study_note'), '학습노트 및 우수일기');
  for (const c of ['class_open', 'event_notice', 'newsletter', 'general_notice', 'result_news', 'admission_story'] as const) assert.equal(templateCategory(c), null, c);
  assert.equal(templateCategory(null), null);
});

test('[센터 이모저모] 카드(Item 152): 센터 이야기 직접 쓰기 #new 에 분류를 실어 보내고, 그 화면은 목록 안 분류만 받는다', () => {
  assert.equal(DIRECT_STORY_CATEGORY, '센터 이모저모');
  const href = directStoryHref();
  assert.equal(href, '/admin/stories/?category=%EC%84%BC%ED%84%B0%20%EC%9D%B4%EB%AA%A8%EC%A0%80%EB%AA%A8#new');
  const url = new URL(href, 'https://example.test');
  assert.equal(url.pathname, '/admin/stories/');
  assert.equal(url.hash, '#new');
  assert.equal(presetCategory(url.search, 'story'), '센터 이모저모');
  // 목록 밖 분류 · 공지사항(분류 목록 없음) · 값 없음은 null(지금처럼 빈 칸)
  assert.equal(presetCategory('?category=%EC%97%86%EB%8A%94%20%EB%B6%84%EB%A5%98', 'story'), null);
  assert.equal(presetCategory(url.search, 'notice'), null);
  assert.equal(presetCategory('', 'story'), null);
  assert.equal(presetCategory('?category=', 'story'), null);
});

test('지난 글 반 가져오기 알림: 이름이 "반"으로 끝나면 "반"을 겹쳐 붙이지 않는다(채점 103 작음 3)', () => {
  assert.equal(FILL_TEXT.pastAdded('[가짜] 지난 반', 2), '반 2에 "[가짜] 지난 반"을 넣었습니다. 개강일은 비워 두었습니다. 새 개강일을 넣어 주세요.');
  assert.equal(FILL_TEXT.pastAdded('중1 심화반', 1).startsWith('반 1에 "중1 심화반"을 넣었습니다.'), true);
  assert.equal(FILL_TEXT.pastAdded('중1 심화수학', 3).startsWith('반 3에 "중1 심화수학" 반을 넣었습니다.'), true);
  assert.equal(FILL_TEXT.pastAdded('', 1).startsWith('반 1에 이름 없는 반을 넣었습니다.'), true);
  for (const n of ['A반', '지난 반', '반']) assert.doesNotMatch(FILL_TEXT.pastAdded(n, 1), /반" 반/);
});

test('반 순서가 바뀌면 표시가 그 반을 따라간다 — 옮기기 · 빼기 · 복사(채점 103 작음 4)', () => {
  const m = (v: string) => ({ state: 'guess' as const, value: v, quote: '', guess: ['pm' as const] });
  const marks = new Map([
    ['0.start_time', m('17:00')],
    ['1.start_time', m('18:00')],
    ['1.name', m('B')],
    ['ev.at', m('2027-01-01T10:00')],
  ]);
  // 반 1 ↔ 반 2 옮기기: order[새] = 옛
  const moved = remapClassMarks(marks, [1, 0]);
  assert.equal(moved.get('0.start_time')?.value, '18:00');
  assert.equal(moved.get('1.start_time')?.value, '17:00');
  assert.equal(moved.get('0.name')?.value, 'B');
  assert.equal(moved.has('1.name'), false);
  assert.equal(moved.get('ev.at')?.value, '2027-01-01T10:00');
  // 반 1 빼기: 반 2 표시가 반 1로, 뺀 반 표시는 버림(옆 반에 붙지 않음)
  const dropped = remapClassMarks(marks, [1]);
  assert.deepEqual([...dropped.keys()].sort(), ['0.name', '0.start_time', 'ev.at']);
  assert.equal(dropped.get('0.start_time')?.value, '18:00');
  // 반 1 복사(바로 아래에 복사본): 복사본(null)에는 표시 없음, 반 2 표시는 반 3으로
  const copied = remapClassMarks(marks, [0, null, 1]);
  assert.equal(copied.get('0.start_time')?.value, '17:00');
  assert.equal([...copied.keys()].some((k) => k.startsWith('1.')), false);
  assert.equal(copied.get('2.start_time')?.value, '18:00');
  // 빈 반 하나를 지난 글 반으로 바꿔 넣기: 반 칸 표시 모두 버림
  assert.deepEqual([...remapClassMarks(marks, []).keys()], ['ev.at']);
});

test('반 복사: 복사본은 가져간 값의 표시를 같은 상태로 따로 가져간다 — 노란 칸은 노란 칸 그대로, 비운 개강일은 표시 없음(재채점 103 작음)', () => {
  const guess = (v: string) => ({ state: 'guess' as const, value: v, quote: '', guess: ['pm' as const] });
  const marks = new Map<string, { state: 'guess' | 'filled'; value: string; quote: string; guess: ('pm' | 'year')[] }>([
    ['0.start_time', guess('17:00')],
    ['0.end_time', guess('19:00')],
    ['0.start_date', { state: 'guess', value: '2027-03-02', quote: '', guess: ['year'] }],
    ['0.name', { state: 'filled', value: '중1 심화수학', quote: '', guess: [] }],
  ]);
  // 반 1 복사(복사본은 반 2): order = [0, null], copies = [null, 0]
  const copied = remapClassMarks(marks, [0, null], [null, 0]);
  assert.equal(copied.get('1.start_time')?.state, 'guess', '복사본 짐작 값의 노란 칸이 사라졌습니다');
  assert.equal(copied.get('1.end_time')?.state, 'guess');
  assert.equal(copied.get('1.name')?.state, 'filled', '확인한 칸은 확인한 채로');
  assert.equal(copied.has('1.start_date'), false, '비운 개강일에 표시');
  assert.equal(copied.get('0.start_date')?.state, 'guess', '원래 반 표시는 그대로');
  // 따로 가진다: 복사본에서 [맞음]을 눌러도 원래 반은 노란 칸 그대로
  copied.get('1.start_time')!.state = 'filled';
  assert.equal(copied.get('0.start_time')?.state, 'guess');
  // 원래 반 빼기: order = [1] → 복사본 표시가 반 1로, 짐작 값은 여전히 노란 칸(확인 없이 넘어가는 길 없음)
  const dropped = remapClassMarks(copied, [1]);
  assert.equal(dropped.get('0.end_time')?.state, 'guess');
  assert.equal(dropped.has('0.start_date'), false);
  // 복사본이 아닌 새 반(copies 없음)은 표시 없음 · 옮긴 반(order 가 null 아님)에는 copies 를 쓰지 않는다
  assert.equal([...remapClassMarks(marks, [0, null]).keys()].some((k) => k.startsWith('1.')), false);
  assert.equal(remapClassMarks(marks, [1, 0], [0, 1]).size, marks.size);
  // 복사 때 비우는 칸 목록은 copyClass 와 같다
  const src = { name: 'A', subject: '수학', grade: '중1', days: ['화'], start_time: '17:00', end_time: '19:00', start_date: '2027-03-02', desc: 'd' };
  const cp = copyClass(src);
  const cleared = (Object.keys(src) as (keyof typeof src)[]).filter((k) => k !== 'desc' && JSON.stringify(cp[k]) !== JSON.stringify(src[k]));
  assert.deepEqual(cleared, [...COPY_CLEARED_KEYS]);
});

test('설명회 메모: 종류도 채운다 — 자료로 만들기와 같은 규칙, 사람이 고른 값은 덮지 않고 알리기만(관리자 최종 점검 2026-12-28)', () => {
  const plan = (memo: string, opts: Record<string, unknown> = {}, kind = 'briefing') =>
    planEventFill({ ...EMPTY_EVENT_FORM, kind, target_grades: [] }, readEvent(memo, BASE), BASE.base, opts);
  for (const [memo, kind] of [
    ['겨울 학부모 간담회\n1월 16일 오후 2시', 'meeting'],
    ['겨울 과학 캠프\n1월 16일 오후 2시', 'other'],
    ['겨울 과학 체험 행사\n1월 16일 오후 2시', 'other'],
    ['1월 16일 오후 2시\n학부모 간담회를 엽니다', 'meeting'],
  ]) {
    const p = plan(memo);
    assert.equal(p.next.kind, kind, memo);
    assert.equal(p.marks.get('ev.kind')?.state, 'filled', memo);
    assert.ok(p.marks.get('ev.kind')?.quote, '메모 조각을 함께 보인다');
  }
  // 채운 칸 수에 센다: 종류가 같은 메모(설명회)보다 하나 많다
  assert.equal(plan('겨울 학부모 간담회\n1월 16일 오후 2시').filled, plan('겨울 학부모 설명회\n1월 16일 오후 2시').filled + 1);
  assert.equal(plan('겨울 학부모 설명회\n1월 16일 오후 2시').next.kind, 'briefing');
  assert.equal(plan('겨울 학부모 설명회\n설명회 뒤 간담회').next.kind, 'briefing', '제목이 먼저');
  // 행사 이름이 없으면 종류를 건드리지 않는다
  const none = plan('1월 16일 토 10시반 3층 강의실 정원 30명');
  assert.equal(none.next.kind, 'briefing');
  assert.equal(none.marks.has('ev.kind'), false);
  // 직접 고른 값(처음 값과 같은 설명회여도)은 그대로 두고 다름만 알린다
  for (const kind of ['briefing', 'other']) {
    const p = plan('겨울 학부모 간담회\n1월 16일 오후 2시', { kindSet: true }, kind);
    assert.equal(p.next.kind, kind);
    assert.deepEqual([p.marks.get('ev.kind')?.state, p.marks.get('ev.kind')?.value, p.differs], ['differs', 'meeting', 1]);
  }
});

test('설명회 메모 종류: "A 대신 B · A 말고 B · A 가 아니라 B"는 B 로, 두 종류가 다 남으면 하나를 채우고 노란 칸(PR #441 채점 3)', () => {
  const plan = (memo: string, opts: Record<string, unknown> = {}, kind = 'briefing') =>
    planEventFill({ ...EMPTY_EVENT_FORM, kind, target_grades: [] }, readEvent(memo, BASE), BASE.base, opts);
  const when = '\n1월 16일 오후 2시';
  for (const [line, kind] of [
    ['이번에는 설명회 대신 간담회를 엽니다', 'meeting'],
    ['이번에는 간담회 대신 설명회를 엽니다', 'briefing'],
    ['간담회 대신 과학 체험 행사', 'other'],
    ['설명회 대신에 간담회를 엽니다', 'meeting'],
    ['설명회를 대신해 간담회를 엽니다', 'meeting'],
    ['설명회 말고 간담회를 엽니다', 'meeting'],
    ['설명회가 아니라 간담회입니다', 'meeting'],
    ['학부모 간담회(설명회 대신)', 'meeting'],
  ]) {
    const p = plan(line + when);
    assert.equal(p.next.kind, kind, line);
    assert.equal(p.marks.get('ev.kind')?.state, 'filled', line);
  }
  for (const [memo, kind] of [
    ['겨울 설명회 및 간담회' + when, 'briefing'],
    ['겨울 설명회 · 간담회' + when, 'briefing'],
    ['설명회뿐 아니라 간담회도 엽니다' + when, 'briefing'],
    ['설명회 말고도 간담회를 엽니다' + when, 'briefing'],
    ['겨울 학부모 간담회' + when + '\n간담회 뒤 설명회', 'meeting'],
  ]) {
    const p = plan(memo);
    assert.equal(p.next.kind, kind, memo);
    assert.deepEqual([p.marks.get('ev.kind')?.state, p.marks.get('ev.kind')?.guess], ['guess', ['kind']], memo);
    assert.ok(p.guesses >= 1, memo);
  }
  // 직접 고른 종류는 두 종류가 남는 메모에도 그대로(같으면 묻지 않고, 다르면 알리기만)
  const both = '겨울 설명회 및 간담회' + when;
  const same = plan(both, { kindSet: true }, 'briefing');
  assert.deepEqual([same.next.kind, same.marks.get('ev.kind')?.state], ['briefing', 'filled']);
  const other = plan(both, { kindSet: true }, 'meeting');
  assert.deepEqual([other.next.kind, other.marks.get('ev.kind')?.state], ['meeting', 'differs']);
});
