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
import { LEFT_TEXT, leftGroups, leftLine, leftoverHits, noteKeepText, type AiUsed, type SavedHit } from '../ai-sources.ts';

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

// ── 걸린 문장 남음 관문(../ai-sources.ts leftoverHits · leftGroups) — PR #288 재채점 권고 1 · 3 ──
const LINE = '한빛중 3반 학생이 단원 평가에서 A+ 등급과 반 2등을 받은 노트입니다.';
const NOTE_HIT = (rule: string, match: string): SavedHit => ({ rule, field: 'body', sentence: LINE, match, label: `본문 · ${rule}: "${match}"` });
const NOTE_USED: AiUsed = {
  run_id: 1,
  run_ids: [1],
  title: '[가짜] 일차방정식 노트',
  summary: '[가짜] 노트입니다.',
  body: `[가짜] 풀이 순서를 정리했습니다.\n\n${LINE}`,
  passed: false,
  hits: [NOTE_HIT('note_school', '한빛중'), NOTE_HIT('note_class', '3반'), NOTE_HIT('note_grade', 'A+'), NOTE_HIT('note_grade', '등급'), NOTE_HIT('note_score', '2등')],
};
const nowWith = (line: string) => ({ title: NOTE_USED.title, summary: NOTE_USED.summary, body: `[가짜] 풀이 순서를 정리했습니다.\n\n${line}` });
const leftOf = (line: string, keep = '') => leftoverHits(NOTE_USED, nowWith(line), keep).map((x) => `${x.rule}:${x.match}`);

test('남음 관문(권고 3): 학습노트 학생 정보는 다른 글자 하나만 고쳐도 걸린 낱말이 남아 있으면 계속 막는다', () => {
  // 조사 하나만 고침(학생이 → 학생의): 문장 비교로는 고침이지만 낱말이 모두 남음
  assert.deepEqual(leftOf(LINE.replace('학생이', '학생의')), ['note_school:한빛중', 'note_class:3반', 'note_grade:A+', 'note_grade:등급', 'note_score:2등']);
  // 낱말을 문장 밖 다른 곳으로 옮겨도 남음 · 학교 이름은 줄임 꼴 뒤 글자가 바뀌어도(한빛중 노트) 남음
  assert.deepEqual(leftOf('단원 평가 노트입니다. 한빛중 노트입니다.'), ['note_school:한빛중']);
  assert.deepEqual(leftOf('[가짜] 반 2등을 받은 노트입니다.'), ['note_score:2등']);
  // 낱말을 모두 지우면 통과 · 다른 숫자(13반 · 12등)는 같은 낱말이 아님
  assert.deepEqual(leftOf('[가짜] 단원마다 틀린 문제를 다시 풀어 적은 노트입니다.'), []);
  assert.deepEqual(leftOf('[가짜] 13반 친구들과 12등분 문제를 나눴습니다.'), []);
});

test('남음 관문(권고 3): 사람이 넣은 칸(좋은 점 · 단원 · 연습)에 같은 글자가 있으면 그 낱말은 세지 않는다', () => {
  const keep = noteKeepText({ strength: '[가짜] 한빛중 3반 대표 노트', unit: '일차방정식', practice: ['[가짜] A+ 받은 풀이 따라 하기'] });
  assert.deepEqual(leftOf(LINE.replace('학생이', '학생의'), keep), ['note_grade:등급', 'note_score:2등']);
  assert.equal(noteKeepText(null).trim(), '', '모양이 다르면 빈 글');
});

test('남음 관문(권고 3): 학습노트가 아닌 규칙(요일 · 때 등)은 지금처럼 문장 비교만 — 글자 하나를 고치면 풀린다', () => {
  const sentence = '가짜 안내입니다. 토요일 오전에 시작합니다.';
  const used: AiUsed = { ...NOTE_USED, body: sentence, hits: [{ rule: 'day_time', field: 'body', sentence, match: '토요일', label: '본문 · 요일 · 때: "토요일"' }] };
  const now = { title: used.title, summary: used.summary, body: sentence };
  assert.equal(leftoverHits(used, now).length, 1);
  assert.deepEqual(leftoverHits(used, { ...now, body: '가짜 안내입니다. 토요일 오전부터 시작합니다.' }), []);
});

test('남음 줄(권고 1): 같은 문장에 걸린 곳 여럿은 한 줄로 모아 문장을 한 번만, 한 곳뿐인 줄은 leftLine 그대로 · 막음 문구는 위 목록을 가리킨다', () => {
  const rows = leftGroups(NOTE_USED.hits);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].rules, ['note_school', 'note_class', 'note_grade', 'note_score']);
  assert.equal(rows[0].line.split(LINE).length - 1, 1, '문장이 한 번만');
  assert.equal(rows[0].line, `${NOTE_USED.hits.map((x) => x.label).join(' / ')} 문장: "${LINE}"`);
  const other: SavedHit = { rule: 'day_time', field: 'body', sentence: '가짜 다른 문장입니다.', match: '토요일', label: '본문 · 요일 · 때: "토요일"' };
  const two = leftGroups([NOTE_USED.hits[0], other]);
  assert.deepEqual(two.map((x) => x.line), [leftLine(NOTE_USED.hits[0]), leftLine(other)]);
  const whole: SavedHit = { rule: 'length', field: 'summary', sentence: '', match: '', label: '요약 길이' };
  assert.equal(leftGroups([whole, whole]).length, 2, '문장이 빈 걸림은 모으지 않음');
  assert.ok(LEFT_TEXT.blocked('확인 요청').includes('위 "AI 초안에서 걸렸던 문장" 목록'));
  assert.ok(!LEFT_TEXT.blocked('확인 요청').includes('아래'));
});
