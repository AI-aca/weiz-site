/**
 * 요점 상자 틀 입력 조각(../editor/story-fields.ts)의 순수 함수 시험 — 칸 종류 · 자료 읽기/손질 · 걸린 곳 → 칸 · 고치는 법 · 고정 글자 말투.
 * editor.test.ts 가 불러 CI 단위 시험에서 함께 돈다. 따로: node --test src/lib/admin/__tests__/story-fields.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PHOTO_WAIT,
  STORY_TEXT,
  choicesOf,
  controlOf,
  factsFilled,
  factsFrom,
  factsValue,
  firstFactsProblem,
  fixText,
  moveItem,
  problemAt,
} from '../editor/story-fields.ts';
import { FACTS_FIELDS, FACTS_TEMPLATES, NOTICE_KINDS, SUBJECTS, factsSaveData, validateFacts, type TemplateField } from '../../post-template.ts';
import { toneCheck } from '../../tone.ts';
import { PLACEHOLDER_NOTE } from '../publish-check.ts';

const F = (t: (typeof FACTS_TEMPLATES)[number], key: string): TemplateField => FACTS_FIELDS[t].find((f) => f.key === key)!;

test('칸 종류: 알림 종류 · 과목은 단추, 날짜는 달력, 시간은 고르는 칸, 목록 칸은 줄 목록, 나머지는 글자', () => {
  const kinds = Object.fromEntries(FACTS_TEMPLATES.map((t) => [t, FACTS_FIELDS[t].map((f) => `${f.key}:${controlOf(f)}`)]));
  assert.deepEqual(kinds, {
    general_notice: ['kind:choice', 'start_date:date', 'end_date:date', 'start_time:time', 'end_time:time', 'target:text', 'place:text', 'todos:list'],
    class_look: ['lesson:text', 'subject:choice', 'grade:text', 'activities:list'],
    study_note: ['strength:text', 'subject:choice', 'unit:text', 'practice:list'],
  });
  assert.deepEqual(choicesOf(F('general_notice', 'kind')), NOTICE_KINDS);
  assert.deepEqual(choicesOf(F('class_look', 'subject')), SUBJECTS);
  assert.deepEqual(choicesOf(F('class_look', 'lesson')), []);
});

test('필수 칸은 W1 검사 그대로: 수업 살펴보기 lesson · 우수 학습노트 strength 하나씩, 일반 공지는 없음', () => {
  assert.deepEqual(
    FACTS_TEMPLATES.map((t) => FACTS_FIELDS[t].filter((f) => f.required).map((f) => f.key)),
    [[], ['lesson'], ['strength']],
  );
  assert.deepEqual(PHOTO_WAIT, ['class_look', 'study_note']);
});

test('factsFrom: 자료가 없거나 객체가 아니면 빈 칸, 글자가 아닌 값은 지우지 않고 글자로, 목록 칸의 낱값은 한 줄로', () => {
  assert.deepEqual(factsFrom('class_look', null), { lesson: '', subject: '', grade: '', activities: [] });
  assert.deepEqual(factsFrom('class_look', ['x']), { lesson: '', subject: '', grade: '', activities: [] });
  assert.deepEqual(factsFrom('class_look', { lesson: 5, subject: '수학', activities: '한 줄', note: '버림' }), {
    lesson: '5',
    subject: '수학',
    grade: '',
    activities: ['한 줄'],
  });
  assert.deepEqual(factsFrom('study_note', { practice: ['가', 3, null] }).practice, ['가', '3', '']);
});

test('factsValue: 앞뒤 빈칸만 빼고 목록의 빈 줄을 뺀다(넣은 글자는 고쳐 쓰지 않음) · 열쇠는 칸 순서대로 모두', () => {
  const v = factsValue('general_notice', { kind: ' 휴원 ', start_date: '2027-03-02', todos: ['  가정통신문 확인 ', '', '   ', '준비물 챙기기'] });
  assert.deepEqual(Object.keys(v), FACTS_FIELDS.general_notice.map((f) => f.key));
  assert.equal(v.kind, '휴원');
  assert.deepEqual(v.todos, ['가정통신문 확인', '준비물 챙기기']);
  assert.equal(v.place, '');
});

test('factsFilled: 빈칸 · 빈 줄 · 띄어쓰기만이면 넣은 값 없음', () => {
  assert.equal(factsFilled('class_look', factsFrom('class_look', null)), false);
  assert.equal(factsFilled('class_look', { lesson: '   ', activities: ['', '  '] }), false);
  assert.equal(factsFilled('class_look', { lesson: '', activities: ['', '자석 실험'] }), true);
});

test('저장 값: 손질한 값의 factsSaveData — 넣은 값이 없으면 null(본문만 쓴 글), 걸리면 null, 통과하면 아는 칸만', () => {
  const save = (t: (typeof FACTS_TEMPLATES)[number], form: Record<string, string | string[]>) => factsSaveData(t, factsValue(t, form));
  assert.equal(save('general_notice', { todos: [''] }), null);
  assert.equal(save('class_look', { lesson: '', activities: ['자석 실험'] }), null, '필수 칸이 비면 저장 값 없음(화면이 막는다)');
  assert.deepEqual(save('class_look', { lesson: '[가짜] 자석의 성질을 실험으로 익힌 수업', activities: ['', '막대자석 두 개 맞대기', ''] }), {
    lesson: '[가짜] 자석의 성질을 실험으로 익힌 수업',
    subject: '',
    grade: '',
    activities: ['막대자석 두 개 맞대기'],
  });
});

test('moveItem: 위 · 아래로 옮기고 끝이면 그대로(새 목록)', () => {
  const rows = ['가', '나', '다'];
  assert.deepEqual(moveItem(rows, 1, -1), ['나', '가', '다']);
  assert.deepEqual(moveItem(rows, 1, 1), ['가', '다', '나']);
  assert.deepEqual(moveItem(rows, 0, -1), rows);
  assert.deepEqual(moveItem(rows, 2, 1), rows);
  assert.notEqual(moveItem(rows, 0, -1), rows);
});

test('problemAt: 칸 이름으로 칸을 찾고, 목록 줄 번호(빈 줄 뺀 번호)를 화면 줄로 되돌린다', () => {
  const form = { lesson: '수업', activities: ['', '가'.repeat(61), '', '나'] };
  const c = validateFacts('class_look', factsValue('class_look', form));
  assert.ok(c && !c.ok);
  const at = problemAt('class_look', form, c.problems[0]);
  assert.equal(at?.field.key, 'activities');
  assert.equal(at?.row, 1, '화면 2번째 줄(0부터 1)');
  assert.equal(problemAt('class_look', form, { row: null, field: '모르는 칸', message: 'x' }), null);
});

test('fixText: 고치는 법을 쉬운 말로 — 글자 수 · 필수 칸 · 날짜/시간 순서, 모르는 문구는 그대로', () => {
  assert.equal(fixText(F('class_look', 'lesson'), { row: null, field: 'x', message: '60자를 넘습니다(72자).' }), '60자까지 쓸 수 있습니다. 지금 72자라 12자를 줄여 주세요.');
  assert.match(fixText(F('class_look', 'lesson'), { row: null, field: 'x', message: '비어 있습니다.' }), /^어떤 수업이었는지 한 줄 써 주세요/);
  assert.match(fixText(F('study_note', 'strength'), { row: null, field: 'x', message: '비어 있습니다.' }), /^노트의 좋은 점을 한 줄 써 주세요/);
  assert.match(fixText(F('class_look', 'activities'), { row: 1, field: null, message: '비어 있습니다.' }), /\[빼기\]/);
  assert.match(fixText(F('general_notice', 'end_date'), { row: null, field: 'x', message: '날짜와 같거나 뒤여야 합니다.' }), /달력에서 다시 골라 주세요/);
  assert.equal(fixText(F('class_look', 'grade'), { row: null, field: 'x', message: '"중1학년" — 초5 · 중1 형식, 범위는 초5~초6처럼 씁니다.' }), '"중1학년" — 초5 · 중1 형식, 범위는 초5~초6처럼 씁니다.');
});

test('firstFactsProblem: 첫 걸린 곳을 "칸 이름 — 고치는 법" 한 줄로, 통과하면 null', () => {
  assert.match(firstFactsProblem('class_look', null) ?? '', /^어떤 수업이었나요\? — 어떤 수업이었는지 한 줄 써 주세요/);
  assert.match(firstFactsProblem('study_note', { strength: '' }) ?? '', /^이 노트의 좋은 점은 무엇인가요\? — /);
  assert.equal(firstFactsProblem('general_notice', null), null, '일반 공지는 모두 선택');
  assert.match(firstFactsProblem('general_notice', { start_date: '2027-03-05', end_date: '2027-03-02' }) ?? '', /^끝나는 날 — 끝나는 날은 날짜와 같은 날이거나/);
  assert.match(firstFactsProblem('general_notice', { end_time: '19:00' }) ?? '', /^끝나는 시간 — 시작 시간을 먼저 골라 주세요/);
  assert.match(firstFactsProblem('class_look', { lesson: '수업', activities: ['', '가'.repeat(61)] }) ?? '', /^수업에서 무엇을 했나요\? 2번째 줄 — 60자까지/);
  assert.equal(firstFactsProblem('class_look', { lesson: '[가짜] 수업' }), null);
});

test('고정 글자 말투(docs/19): 합니다체 · 부탁은 "~해 주세요" — 해요체 · 금지 부탁 어미 · 느낌표 없음', () => {
  const texts = [
    STORY_TEXT.photoWait,
    STORY_TEXT.dropped(2),
    STORY_TEXT.full(6),
    STORY_TEXT.listHelp,
    STORY_TEXT.leave,
    STORY_TEXT.boxNote,
    STORY_TEXT.category('수업 살펴보기'),
    STORY_TEXT.above(2),
    PLACEHOLDER_NOTE,
    F('general_notice', 'start_time').format,
    F('general_notice', 'end_time').format,
    fixText(F('class_look', 'lesson'), { row: null, field: 'x', message: '비어 있습니다.' }),
    fixText(F('study_note', 'strength'), { row: null, field: 'x', message: '비어 있습니다.' }),
    fixText(F('class_look', 'activities'), { row: 1, field: null, message: '비어 있습니다.' }),
    fixText(F('class_look', 'lesson'), { row: null, field: 'x', message: '60자를 넘습니다(72자).' }),
    ...['날짜를 먼저 넣으세요.', '날짜와 같거나 뒤여야 합니다.', '시간을 먼저 넣으세요.', '시간보다 늦어야 합니다.', '줄바꿈 없이 한 줄로 씁니다.'].map((m) =>
      fixText(F('general_notice', 'end_date'), { row: null, field: 'x', message: m }),
    ),
  ];
  const bad = ['haeyo', 'request_ending', 'request_formal', 'exclamation', 'literary', 'address'];
  for (const s of texts) {
    const hits = toneCheck({ body: s }).hits.filter((x) => bad.includes(x.rule));
    assert.deepEqual(hits, [], `말투: ${s}`);
  }
});
