/**
 * 학습노트 학생 정보 규칙(../note-rules.ts — 서버 supabase/functions/ai-write/note-rules.ts 와 같은 글자)과 화면 재검사(../ai-look.ts noteRecheck).
 * PR #288 채점 B1: 사진에서 읽은 학교 · 반 · 등급 · 점수 · 등수를 AI 가 옮기면 막는다. 사람이 넣은 칸 · 메모에 있으면 막지 않는다.
 * 따로: node --test src/lib/admin/__tests__/note-rules.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { noteRuleHits } from '../note-rules.ts';
import { noteRecheck, readLookResponse, type LookRequest } from '../ai-look.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

test('화면 규칙(src/lib/admin/note-rules.ts)과 서버 규칙(supabase/functions/ai-write/note-rules.ts)은 같은 글자(줄바꿈 차이만 같게 본다)', async () => {
  const read = async (p: string) => (await readFile(path.resolve(here, p), 'utf8')).replace(/\r\n/g, '\n');
  assert.equal(await read('../note-rules.ts'), await read('../../../../supabase/functions/ai-write/note-rules.ts'));
});

test('noteRuleHits: 학교(…중학교 · 줄임 …중 + 반) · 반 · 등급 · 점수 · 등수를 잡고, 흔한 말 · 학교 종류 · 수식은 잡지 않는다', () => {
  const of = (t: string, teacher = '') => noteRuleHits(t, teacher).map((x) => `${x.rule}:${x.match}`);
  assert.deepEqual(of('한빛중학교 학생이 정리한 노트입니다.'), ['note_school:한빛중학교']);
  assert.deepEqual(of('한빛중 3반 학생이 정리했습니다.'), ['note_school:한빛중', 'note_class:3반']);
  assert.deepEqual(of('2학년 3반 노트'), ['note_class:2학년 3반']);
  assert.deepEqual(of('A+ 등급을 받은 단원'), ['note_grade:A+', 'note_grade:등급']);
  assert.deepEqual(of('B- 와 1등급'), ['note_grade:B-', 'note_grade:1등급']);
  assert.deepEqual(of('단원 평가 95점, 반 2등'), ['note_score:95점', 'note_score:2등']);
  for (const t of ['우리 학교 수업중 3번', '이등변삼각형을 3등분', '반복해서 반대로 반드시', '노트를 참고 3번', '중학교 과정의 개념', 'x+3=5, A-B, 3반올림', '고등학교 수학']) {
    assert.deepEqual(of(t), [], t);
  }
  // 사람이 넣은 칸 · 메모에 같은 글자가 있으면 막지 않는다(띄어쓰기 차이는 같게 본다)
  assert.deepEqual(of('한빛중학교 2학년 3반 대표 노트입니다.', '[가짜] 한빛중학교 2학년3반 대표'), []);
});

const REQ = (template: 'study_note' | 'class_look', over: Partial<LookRequest['data']> = {}, memo = ''): LookRequest => ({
  template,
  center_id: 'songdo',
  post_id: 7,
  step: 'first',
  data: { strength: '[가짜] 색으로 나눈 노트', subject: '과학', unit: '', practice: [], photos: ['u1'], ...over },
  memo,
});
const PASSED = (body: string) =>
  readLookResponse({ ok: true, kind: 'draft', title: '[가짜] 색으로 나눈 노트', summary: '[가짜] 노트입니다.', body, concept: null, parts: {}, evidence: [], allowed: [], checks: { passed: true, hits: [] }, name_suspects: [], short: false, run_id: 9, facts: [], groups: [], dropped: [], tries_left: 2 });

test('noteRecheck: 서버가 통과시킨 학습노트 글에 학교 · 반이 있으면 막는 걸림을 더하고 rejected — 그 문장만 걸린 문장으로', () => {
  const r = noteRecheck(PASSED('[가짜] 개념을 색으로 나눴습니다.\n\n[이미지 1]\n한빛중 3반 학생이 정리한 노트입니다. 표로 견주었습니다.'), REQ('study_note'));
  assert.equal(r.kind, 'draft');
  if (r.kind !== 'draft') return;
  assert.equal(r.state, 'rejected');
  assert.deepEqual(r.hits.map((h) => [h.rule, h.match, h.field, h.sentence, h.level]), [
    ['note_school', '한빛중', 'body', '한빛중 3반 학생이 정리한 노트입니다.', 'block'],
    ['note_class', '3반', 'body', '한빛중 3반 학생이 정리한 노트입니다.', 'block'],
  ]);
  assert.match(r.hits[0].why, /학교 이름은 글에 쓰지 않습니다/);
});

test('noteRecheck: 사람이 넣은 칸 · 메모 · 답에 있는 학교 · 반은 그대로 통과, 수업 살펴보기 · 실패 결과는 바꾸지 않는다', () => {
  const body = '[가짜] 한빛중 3반 대표 노트입니다.';
  const fromField = noteRecheck(PASSED(body), REQ('study_note', { strength: '[가짜] 한빛중 3반 대표' }));
  assert.equal(fromField.kind === 'draft' && fromField.state, 'passed');
  const fromMemo = noteRecheck(PASSED(body), REQ('study_note', {}, '한빛중 3반 대표 노트'));
  assert.equal(fromMemo.kind === 'draft' && fromMemo.state, 'passed');
  const fromAnswer = noteRecheck(PASSED(body), REQ('study_note', { answers: [{ id: 'q1', question: '[가짜] 어느 반?', answer: '한빛중 3반' }] }));
  assert.equal(fromAnswer.kind === 'draft' && fromAnswer.state, 'passed');
  const look = noteRecheck(PASSED(body), REQ('class_look'));
  assert.equal(look.kind === 'draft' && look.state, 'passed');
  const failed = { kind: 'failed', reason: 'error', message: '', run_id: null, status: 500 } as const;
  assert.equal(noteRecheck(failed, REQ('study_note')), failed);
});
