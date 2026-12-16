/**
 * 수업 살펴보기 [참고] 지키기 · 확인 관문(P5 — 계획서 Kc7Lq2Wx9Tn4Rb8 5-1 · 5-4)의 순수 함수 시험.
 * - editor/look-concept.ts keepConcept · withConcept · setConceptChecked · dropConcept · previewConcept · conceptWaiting
 * - template-gate.ts conceptPending · conceptGate · templateGate(opts.concept) · writeOpens(원장님 + 확인 전 AI [참고])
 * 화면 흐름(미리보기 확인 칸 · 저장 뒤 남음 · 글쓰기 · 확인 대기 화면의 [글 만들기 화면에서 열기])은 write-concept.e2e.mjs.
 * 따로: node --test src/lib/admin/__tests__/look-concept.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_CONCEPT_TEXT, conceptEditProblem, conceptLength, conceptOf, conceptWaiting, dropCard, dropConcept, editConcept, restoreConcept, keepConcept, previewConcept, setConceptChecked, withConcept } from '../editor/look-concept.ts';
import { CLASS_LOOK_LIMITS } from '../../ai-guard.ts';
import { CONCEPT_GATE_TEXT, conceptGate, conceptPending, templateGate, writeOpens } from '../template-gate.ts';
import { factsSaveData } from '../../post-template.ts';

const AI = {
  title: '상태 변화란?',
  definition: '[가짜] 물질이 모습을 바꾸는 것입니다.',
  principle: '[가짜] 열을 받으면 알갱이 사이가 멀어집니다.',
  examples: ['[가짜] 젖은 빨래가 마릅니다.'],
  ai: true,
};
const DATA = { lesson: '[가짜] 물의 상태 변화', subject: '과학', grade: '', activities: ['[가짜] 얼음 녹이기'] };

test('keepConcept: 칸 조각이 돌려준 새 자료에 앞 자료의 [참고]를 붙인다(없으면 그대로)', () => {
  const next = { lesson: '[가짜] 고친 한 줄', activities: [] };
  assert.deepEqual(keepConcept(next, { ...DATA, concept: AI }), { ...next, concept: AI });
  assert.equal(keepConcept(next, DATA), next, '앞 자료에 [참고]가 없으면 그대로');
  assert.deepEqual(keepConcept(null, { concept: AI }), { concept: AI });
  // 모양이 틀린 [참고]도 지우지 않고 옮긴다(검사가 알린다)
  assert.deepEqual(keepConcept(next, { concept: 'x' }), { ...next, concept: 'x' });
});

test('withConcept: 저장 손질(factsSaveData — 아는 칸만) 뒤에 [참고]를 다시 붙인다 — 손질만 하면 사라진다', () => {
  const raw = { ...DATA, concept: AI };
  const saved = factsSaveData('class_look', { lesson: raw.lesson, subject: raw.subject, grade: raw.grade, activities: raw.activities }) as unknown as Record<string, unknown>;
  assert.equal(saved.concept, undefined, '손질만 하면 [참고]가 없다(고치기 전 버그의 원인)');
  const kept = withConcept(saved, raw);
  assert.deepEqual(kept?.concept, AI);
  assert.equal(withConcept(null, raw), null, '넣은 값이 없거나 걸린 자료는 그대로 null');
  assert.equal(withConcept(saved, DATA), saved);
});

test('확인 · 풀기 · 빼기 · 미리보기: checked_by_teacher 는 확인할 때만, 미리보기 자료에만 확인 표시', () => {
  const data = { ...DATA, concept: AI };
  assert.equal(conceptWaiting(conceptOf(data)), true);
  const ok = setConceptChecked(data, true) as typeof data & { concept: { checked_by_teacher?: boolean } };
  assert.equal(ok.concept.checked_by_teacher, true);
  assert.equal(conceptWaiting(conceptOf(ok)), false);
  const undone = setConceptChecked(ok, false) as { concept: Record<string, unknown> };
  assert.equal('checked_by_teacher' in undone.concept, false, '풀면 열쇠를 지운다');
  assert.deepEqual(dropConcept(data), DATA);
  assert.equal(dropConcept(DATA), DATA);
  // 미리보기: 확인 전 AI [참고]도 그리도록 표시를 붙인 사본 — 원래 자료는 그대로
  const pv = previewConcept(data) as { concept: { checked_by_teacher?: boolean } };
  assert.equal(pv.concept.checked_by_teacher, true);
  assert.equal((data.concept as { checked_by_teacher?: boolean }).checked_by_teacher, undefined);
  assert.equal(previewConcept(DATA), DATA);
  // 손으로 쓴 · ai 표시 없는 [참고]는 기다리지 않는다
  const plain: Record<string, unknown> = { ...AI };
  delete plain.ai;
  assert.equal(conceptWaiting(conceptOf({ concept: plain })), false);
  assert.equal(conceptWaiting(null), false);
});

test('conceptGate · templateGate: 확인 전 AI [참고]는 확인 요청 · 공개를 막는다(수업 살펴보기만), opts.concept false 면 빼고 본다', () => {
  const post = { template: 'class_look', template_data: { ...DATA, concept: AI } };
  assert.equal(conceptPending(post), true);
  const g = templateGate(post);
  assert.equal(g.ok, false);
  assert.ok(!g.ok && g.kind === 'concept' && g.message === CONCEPT_GATE_TEXT.pending);
  assert.deepEqual(conceptGate(post), g);
  assert.equal(templateGate(post, undefined, { concept: false }).ok, true, '미리보기로 갈 때는 막지 않는다');
  assert.equal(templateGate({ ...post, template_data: setConceptChecked(post.template_data, true) }).ok, true, '확인하면 통과');
  assert.equal(templateGate({ ...post, template_data: dropConcept(post.template_data) }).ok, true, '빼면 통과');
  // 다른 틀 · 틀 없는 글은 보지 않는다(방문자 그리기도 수업 살펴보기만 [참고] 상자)
  assert.equal(conceptPending({ template: 'study_note', template_data: { concept: AI } }), false);
  assert.equal(conceptPending({ template: null, template_data: { concept: AI } }), false);
  assert.equal(conceptPending({ template: 'class_look', template_data: null }), false);
  assert.equal(conceptPending({ template: 'class_look', template_data: { concept: { title: '' } } }), false, '모양이 틀린 [참고]는 방문자 화면에 그려지지 않으므로 막지 않는다');
});

test('writeOpens: 확인 전 AI [참고]가 있는 수업 살펴보기 글은 원장님이면 상태와 관계없이 글 만들기 화면이 연다(확인 칸이 거기에만)', () => {
  const row = (status: string, concept: unknown = AI) => ({ template: 'class_look', status, template_data: { ...DATA, concept } });
  for (const st of ['pending', 'published']) {
    assert.equal(writeOpens(row(st), true), true, st);
    assert.equal(writeOpens(row(st, { ...AI, checked_by_teacher: true }), true), false, `${st} 확인한 글은 지금처럼 글쓰기 화면`);
  }
  assert.equal(writeOpens(row('published'), false), false, '운영실은 공개 글을 열지 않는다(지금 그대로)');
  assert.equal(writeOpens(row('pending'), false), true, '운영실 확인 대기(지금 그대로)');
  assert.equal(writeOpens(row('draft'), true), true);
});

test('[참고] 글 고치기(P5 PR-3 · 관리자 작은 고침 6): 고친 제목 · 글을 넣고 확인 표시를 푼다, 카드 · AI 표시는 그대로, 생활 예는 빈 줄 빼고 한도 수까지', () => {
  const card = { kind: 'compare', left: { label: 'a', line: 'b' }, right: { label: 'c', line: 'd' }, band: 'e' };
  const td = { ...DATA, concept: { ...AI, card, checked_by_teacher: true } };
  const next = editConcept(td, { title: ' [가짜] 고친 제목 ', definition: ' [가짜] 고친 뜻 ', principle: '[가짜] 고친 원리', examples: ['', '[가짜] 예 하나', '[가짜] 예 둘', '[가짜] 예 셋'] }) as { concept: Record<string, unknown>; lesson: string };
  assert.equal(next.concept.definition, '[가짜] 고친 뜻');
  assert.equal(next.concept.principle, '[가짜] 고친 원리');
  assert.deepEqual(next.concept.examples, ['[가짜] 예 하나', '[가짜] 예 둘'].slice(0, CLASS_LOOK_LIMITS.examples));
  assert.equal(next.concept.title, '[가짜] 고친 제목');
  assert.deepEqual(next.concept.card, card);
  assert.equal(next.concept.ai, true);
  assert.equal('checked_by_teacher' in next.concept, false, '고치면 다시 확인');
  assert.equal(next.lesson, DATA.lesson);
  assert.equal(conceptWaiting(conceptOf(next)), true);
  assert.equal(editConcept(DATA, { title: 't', definition: 'a', principle: 'b', examples: [] }), DATA, '[참고]가 없으면 그대로');
});

test('[참고] 글 검사: 제목 · 용어 뜻 · 원리는 비울 수 없고, 제목은 띄어쓰기 포함 한도, 세 칸은 합쳐 띄어쓰기 뺀 한도까지(서버 look-check.ts 와 같은 셈)', () => {
  const ok = { title: '[가짜] 제목', definition: '가 나', principle: '다', examples: ['라 마'] };
  assert.equal(conceptLength(ok), 5);
  assert.equal(conceptEditProblem(ok), null);
  assert.deepEqual(conceptEditProblem({ ...ok, definition: '  ' }), { field: 'definition', message: LOOK_CONCEPT_TEXT.needDefinition });
  assert.deepEqual(conceptEditProblem({ ...ok, principle: '' }), { field: 'principle', message: LOOK_CONCEPT_TEXT.needPrinciple });
  assert.deepEqual(conceptEditProblem({ ...ok, title: '  ', definition: '' }), { field: 'title', message: LOOK_CONCEPT_TEXT.needTitle }, '제목이 먼저(칸 순서)');
  const tmax = CLASS_LOOK_LIMITS.card.title;
  assert.equal(conceptEditProblem({ ...ok, title: ` ${'가 '.repeat(tmax / 2).trim()}  ` }), null, '제목 딱 한도(띄어쓰기 포함, 앞뒤 빈칸 뺌)');
  assert.deepEqual(conceptEditProblem({ ...ok, title: '가'.repeat(tmax + 1) }), { field: 'title', message: LOOK_CONCEPT_TEXT.titleTooLong(tmax + 1) });
  assert.equal(conceptLength({ ...ok, title: '가'.repeat(100) }), 5, '제목은 세 칸 길이에 세지 않음');
  const max = CLASS_LOOK_LIMITS.concept;
  assert.equal(conceptEditProblem({ title: 't', definition: '가'.repeat(max - 1), principle: '나', examples: ['   '] }), null, '딱 한도');
  const over = conceptEditProblem({ title: 't', definition: '가'.repeat(max), principle: '나', examples: [] });
  assert.equal(over?.message, LOOK_CONCEPT_TEXT.tooLong(max + 1));
});

test('[카드만 빼기]: 카드만 지우고 글 부분은 그대로, 확인 표시를 푼다. 카드가 없으면 그대로', () => {
  const td = { ...DATA, concept: { ...AI, card: { kind: 'flow', steps: [], band: 'x' }, checked_by_teacher: true } };
  const next = dropCard(td) as { concept: Record<string, unknown> };
  assert.equal('card' in next.concept, false);
  assert.equal(next.concept.definition, AI.definition);
  assert.equal('checked_by_teacher' in next.concept, false);
  assert.equal(conceptOf(next)?.definition, AI.definition, '카드가 없어도 [참고]로 읽힌다');
  const plain = { ...DATA, concept: AI };
  assert.equal(dropCard(plain), plain);
});

test('restoreConcept: 뺀 [참고]를 그대로 되살린다(확인 표시 포함), 이미 [참고]가 있으면 덮지 않는다', () => {
  const td = { ...DATA, concept: { ...AI, checked_by_teacher: true } };
  const dropped = dropConcept(td);
  assert.deepEqual(restoreConcept(dropped, td.concept), td);
  assert.equal(restoreConcept(td, { title: 'x' }), td);
  assert.equal(restoreConcept(dropped, undefined), dropped);
});
