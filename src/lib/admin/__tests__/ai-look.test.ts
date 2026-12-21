/**
 * 수업 살펴보기 AI 호출부(../ai-look.ts — 화면 P5)의 순수 함수 시험.
 * - buildLookRequest: 걸음별 모양 · 가리기 · 이름 물음(item = 빈 줄 포함 번호) · name_answers
 * - readLookResponse: 물음 · 글(통과 · 이름 물음 · 걸림) · 입력 이름 확인 · 실패 · 꺼짐 · 옛 서버(약속 밖 → error)
 * - 물음 답(answersOf · openQuestions · rememberPicks), 넣기(lookPlace · withLookConcept · lookGroups · lookBodyLength), draftAsks, 실패 문구
 * - 대표 사진(cover_index 읽기 · resolveLookCover — Item 147 후속)
 * - 학습노트 및 우수일기(study_note — 관리자 점검 1220 (가) 1): 요청 모양 · 가리기 · 사진 수 · 문구
 * - 센터 이모저모(center_misc — 원장님 요구 2026-12-16): 메모 나누기(한 줄 · 나머지) · 요청 모양 · 사진 수 · 화면 재검사 · 문구
 * 화면 흐름은 look-write.e2e.mjs.
 * 따로: node --test src/lib/admin/__tests__/ai-look.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CENTER_MISC_AI,
  LOOK_TEXT,
  MISC_TEXT,
  NOTE_TEXT,
  isLookTemplate,
  lookPhotoCapped,
  noteRecheck,
  splitMiscMemo,
  STUDY_NOTE_AI,
  answersOf,
  buildLookRequest,
  draftAsks,
  lookBodyLength,
  lookFailText,
  lookGroups,
  lookLines,
  lookPhotoFix,
  lookPhotoRange,
  lookText,
  lookPlace,
  lookRestart,
  openQuestions,
  ownOpen,
  readLookResponse,
  rememberPicks,
  resolveLookCover,
  withLookConcept,
  type LookFact,
  type LookQuestion,
  type LookResult,
} from '../ai-look.ts';
import { noAnswers } from '../ai-write.ts';

const DATA = { lesson: '[가짜] 물의 상태 변화', subject: '과학', grade: '중1', activities: ['[가짜] 얼음 녹이기', '', '[가짜] 끓는 물 관찰'] };
const PHOTOS = ['https://x.test/a.jpg', 'https://x.test/b.jpg', 'https://x.test/c.jpg'];
const FACT: LookFact = { photo: 1, scene: '[가짜] 비커 앞', tools: ['비커'], printed: '', handwriting: '' };

test('buildLookRequest first: 사진 주소 차례 그대로, 자료표 · 답은 보내지 않음, 과목은 수학 · 과학만', () => {
  const { request, masked, asks } = buildLookRequest({ center_id: 'c1', post_id: 7, step: 'first', templateData: DATA, photos: PHOTOS, memo: '' });
  assert.equal(request.template, 'class_look');
  assert.equal(request.post_id, 7);
  assert.equal(request.step, 'first');
  assert.deepEqual(request.data.photos, PHOTOS);
  assert.deepEqual(request.data.activities, ['[가짜] 얼음 녹이기', '', '[가짜] 끓는 물 관찰'], '빈 줄도 자리 그대로(서버 item 번호)');
  assert.equal(request.data.facts, undefined);
  assert.equal(request.data.answers, undefined);
  assert.equal(request.data.subject, '과학');
  assert.equal(masked, 0);
  assert.deepEqual(asks, []);
  const other = buildLookRequest({ center_id: 'c1', post_id: 7, step: 'first', templateData: { ...DATA, subject: '국어' }, photos: [], memo: '' });
  assert.equal(other.request.data.subject, '');
});

test('buildLookRequest answers · again: 자료표 · 답 · 고칠 점, 전화번호는 가린다', () => {
  const answers = [
    { id: 'q1', question: '[가짜] 몇 학년?', answer: '중1' },
    { id: 'q2', question: '[가짜] 결과는?', answer: null },
  ];
  const r = buildLookRequest({ center_id: 'c1', post_id: 7, step: 'answers', templateData: DATA, photos: PHOTOS, memo: '연락 010-1234-5678', facts: [FACT], answers });
  assert.deepEqual(r.request.data.facts, [FACT]);
  assert.deepEqual(r.request.data.answers, answers);
  assert.ok(!r.request.memo.includes('010-1234-5678'), '메모의 전화번호는 가려서 보낸다');
  assert.ok(r.masked >= 1);
  assert.equal(r.request.screen_masked, r.masked);
  const again = buildLookRequest({ center_id: 'c1', post_id: 7, step: 'again', templateData: DATA, photos: PHOTOS, memo: '', facts: [], again: '[가짜] 더 짧게' });
  assert.equal(again.request.again_reason, '[가짜] 더 짧게');
  assert.deepEqual(again.request.data.facts, []);
});

test('buildLookRequest name_answers: 이 요청 글에 나오는 낱말의 답만', () => {
  const names = { ...noAnswers(), notNames: ['비커', '없는낱말'] };
  const r = buildLookRequest({ center_id: 'c1', post_id: 7, step: 'answers', templateData: DATA, photos: PHOTOS, memo: '', facts: [FACT], names });
  assert.deepEqual(r.request.name_answers, { names: [], not_names: ['비커'] }, '자료표(JSON)에 든 낱말도 넣는다');
});

const NOTE = { strength: '[가짜] 개념을 색으로 나눠 정리', subject: '수학', unit: '[가짜] 일차방정식', practice: ['[가짜] 색펜 두 개로 나누기', '', '[가짜] 틀린 문제 옆에 까닭 쓰기'] };

test('buildLookRequest study_note: 좋은 점 · 단원 · 따라 하기(빈 줄 뺌), 수업 칸(lesson · grade · activities)은 보내지 않음', () => {
  const { request, masked } = buildLookRequest({ template: 'study_note', center_id: 'c1', post_id: 7, step: 'first', templateData: NOTE, photos: PHOTOS.slice(0, 1), memo: '' });
  assert.equal(request.template, 'study_note');
  assert.deepEqual(request.data, { strength: NOTE.strength, subject: '수학', unit: NOTE.unit, practice: ['[가짜] 색펜 두 개로 나누기', '[가짜] 틀린 문제 옆에 까닭 쓰기'], photos: PHOTOS.slice(0, 1) });
  assert.equal(masked, 0);
  const plain = buildLookRequest({ center_id: 'c1', post_id: 7, step: 'first', templateData: NOTE, photos: [], memo: '' });
  assert.equal(plain.request.template, 'class_look', '틀을 주지 않으면 지금처럼 수업 살펴보기');
});

test('buildLookRequest study_note: 좋은 점 · 단원 · 따라 하기의 전화번호는 가리고, 이름 의심은 그 칸으로 묻는다', () => {
  const data = { ...NOTE, strength: '[가짜] 정리 010-1234-5678', unit: '[가짜] 단원 010-2222-3333', practice: ['[가짜] 따라 010-4444-5555'] };
  const r = buildLookRequest({ template: 'study_note', center_id: 'c1', post_id: 7, step: 'first', templateData: data, photos: PHOTOS, memo: '' });
  const sent = JSON.stringify(r.request);
  assert.ok(!/010-\d{4}-\d{4}/.test(sent), sent);
  assert.equal(r.masked, 3);
});

test('study_note 사진 수 · 문구: 1~6장, 모자람 · 넘침 문구, 같은 열쇠는 수업 살펴보기 문구를 쓴다', () => {
  assert.deepEqual(lookPhotoRange('study_note'), { min: 1, max: 6 });
  assert.equal(lookPhotoRange('class_look').min, 3);
  assert.equal(STUDY_NOTE_AI.photosMax, 6);
  assert.match(NOTE_TEXT.needPhotos(0), /노트 사진을 1장 이상 올려야 AI 로 만들 수 있습니다\. 지금 0장입니다/);
  assert.match(NOTE_TEXT.needPhotos(7), /6장까지 AI 에 보냅니다\. 지금 7장입니다/);
  const t = lookText('study_note');
  assert.equal(t.needLesson, NOTE_TEXT.needLesson);
  assert.equal(t.make, LOOK_TEXT.make);
  assert.equal(lookText('class_look'), LOOK_TEXT);
  assert.match(t.intro(2, 0), /^노트 사진 2장 · 좋은 점으로 짧은 글을 만듭니다/);
  assert.ok(!/\d+\s*점|등수|점수를 /.test(t.intro(2, 1).replace('점수 · 학생 정보는 쓰지 않고', '')), '안내에 점수를 쓰겠다는 말 없음');
});

test('lookLines study_note: 따라 하기 · 메모의 빈 줄을 빼고 센다', () => {
  assert.equal(lookLines(NOTE, '', 'study_note'), 2);
  assert.equal(lookLines(NOTE, '', 'class_look'), 0);
});

test('lookLines: 한 일 · 메모의 빈 줄을 빼고 센다', () => {
  assert.equal(lookLines(DATA, ''), 2);
  assert.equal(lookLines(DATA, '한 줄\n\n두 줄'), 4);
  assert.equal(lookLines({}, ''), 0);
});

test('readLookResponse: 물음', () => {
  const r = readLookResponse({ ok: true, kind: 'questions', run_id: 11, questions: [{ id: 'q1', text: '[가짜] 몇 학년?', choices: ['중1', '중2', ''] }], facts: [FACT], tries_left: 2, asked_before: true, mode: 'fake' });
  assert.equal(r.kind, 'questions');
  if (r.kind !== 'questions') return;
  assert.deepEqual(r.questions, [{ id: 'q1', text: '[가짜] 몇 학년?', choices: ['중1', '중2'] }]);
  assert.equal(r.run_id, 11);
  assert.equal(r.tries_left, 2);
  assert.equal(r.asked_before, true);
  assert.deepEqual(r.facts, [FACT]);
  assert.deepEqual(r.nameAsks, []);
  // 자료표 · 물음 글의 이름 의심(name_suspects) → 답 걸음 전 이름 물음(문맥 = 그 줄)
  const named = readLookResponse({ ok: true, kind: 'questions', questions: [{ id: 'q1', text: '[가짜] 가나는 몇 학년?', choices: [] }], facts: [{ ...FACT, scene: '[가짜] 다라가 비커 앞' }], name_suspects: [{ field: 'fact', where: 'facts', item: 0, word: '다라' }, { field: 'question', where: 'questions', item: 0, word: '가나' }, { field: 'fact', item: 0, word: '다라' }] });
  assert.equal(named.kind, 'questions');
  if (named.kind !== 'questions') return;
  assert.deepEqual(named.nameAsks.map((a) => [a.word, a.field, a.item]), [['다라', 'fact', 0], ['가나', 'question', 0]]);
  assert.ok(named.nameAsks[0].after.startsWith('가 비커 앞'));
  assert.equal(named.nameAsks[1].after, '는 몇 학년?');
  // 물음 번호가 약속 밖이면 error(지어 채우지 않음)
  assert.equal(readLookResponse({ ok: true, kind: 'questions', questions: [{ id: 'x', text: 'a' }] }).kind, 'failed');
  assert.equal(readLookResponse({ ok: true, kind: 'questions', questions: [] }).kind, 'failed');
});

test('readLookResponse: 글 — 통과(짧음 · 의심) · 이름 물음 · 걸림', () => {
  const passed = readLookResponse({
    ok: true,
    kind: 'draft',
    run_id: 12,
    title: '[가짜] 제목',
    summary: '',
    body: '[가짜] 본문\n\n[이미지 1 2]',
    concept: { title: '[가짜] 상태 변화' },
    checks: { passed: true, hits: [{ rule: 'look_body_short', field: 'body', match: '120자', sentence: '', why: '' }] },
    short: true,
    tries_left: 1,
    facts: [FACT],
  });
  assert.equal(passed.kind, 'draft');
  if (passed.kind !== 'draft') return;
  assert.equal(passed.state, 'passed');
  assert.equal(passed.short, true);
  assert.equal(passed.warns[0].rule, 'look_body_short');
  assert.equal(passed.warns[0].level, 'warn');
  assert.deepEqual(passed.draft.concept, { title: '[가짜] 상태 변화' });

  const names = readLookResponse({ ok: false, reason: 'confirm', code: 'name_confirm', kind: 'draft', draft: { title: 't', summary: '', body: 'b', concept: null }, hits: [{ rule: 'name_suspect', field: 'body', match: '가나', sentence: '가나가 웃었다' }] });
  assert.equal(names.kind === 'draft' && names.state, 'names');
  const rejected = readLookResponse({ ok: false, reason: 'rejected', kind: 'draft', draft: { title: 't', summary: '', body: 'b' }, hits: [{ rule: 'digit', field: 'body', match: '3' }], warns: [] });
  assert.equal(rejected.kind === 'draft' && rejected.state, 'rejected');
  assert.equal(rejected.kind === 'draft' && rejected.hits[0].level, 'block');
  // 글 모양이 아니면 error
  assert.equal(readLookResponse({ ok: true, kind: 'draft', title: 1 }).kind, 'failed');
});

test('readLookResponse: 대표 사진 번호(cover_index) — 통과는 맨 위 칸, 이름 물음 · 걸림은 draft 안, 옛 서버 · 0 · 정수 아님은 없음', () => {
  const at = (body: unknown) => {
    const r = readLookResponse(body);
    return r.kind === 'draft' ? r.draft.cover_index : 'not-draft';
  };
  const ok = (over: Record<string, unknown>) => ({ ok: true, kind: 'draft', title: 't', summary: '', body: 'b', checks: { passed: true, hits: [] }, ...over });
  assert.equal(at(ok({ cover_index: 3 })), 3);
  assert.equal(at(ok({})), undefined, '옛 서버 응답(칸 없음)도 글은 읽는다');
  for (const bad of [0, -2, 1.5, '2', null]) assert.equal(at(ok({ cover_index: bad })), undefined, String(bad));
  assert.equal(at({ ok: false, reason: 'confirm', code: 'name_confirm', kind: 'draft', draft: { title: 't', summary: '', body: 'b', cover_index: 4 }, hits: [] }), 4);
  assert.equal(at({ ok: false, reason: 'rejected', kind: 'draft', draft: { title: 't', summary: '', body: 'b', cover_index: 2 }, hits: [], warns: [] }), 2);
});

test('resolveLookCover: 부를 때 번호 → 지금 사진 주소(차례 바뀜 · 뺀 사진 · 범위 밖 → 1번), 사진 2장 미만이면 null', () => {
  const [a, b, c] = PHOTOS;
  assert.equal(resolveLookCover(2, PHOTOS, PHOTOS), b);
  assert.equal(resolveLookCover(3, PHOTOS, PHOTOS), c);
  // 부른 뒤 차례를 바꿔도 같은 사진(주소로 따라감)
  assert.equal(resolveLookCover(2, PHOTOS, [c, b, a]), b);
  assert.equal(resolveLookCover(1, PHOTOS, [c, a, b]), a);
  // 고른 사진을 뺐으면 지금 1번
  assert.equal(resolveLookCover(2, PHOTOS, [c, a]), c);
  // 번호가 없거나 범위 밖 · 정수 아님이면 부를 때 1번(서버와 같은 기준)
  for (const bad of [undefined, 0, 4, 99, 1.5, -1]) assert.equal(resolveLookCover(bad, PHOTOS, PHOTOS), a, String(bad));
  assert.equal(resolveLookCover(undefined, PHOTOS, [b, a, c]), a);
  // 고를 것이 없다: 지금 사진 0 · 1장
  assert.equal(resolveLookCover(2, PHOTOS, []), null);
  assert.equal(resolveLookCover(2, PHOTOS, [b]), null);
  // 부를 때 사진 기록이 없으면(화면을 다시 열었음) 지금 1번
  assert.equal(resolveLookCover(2, [], [b, c]), b);
});

test('readLookResponse: 입력 이름 확인 · 꺼짐 · 한도 · 옛 서버(kind 없는 글) → error', () => {
  const confirm = readLookResponse({ ok: false, reason: 'confirm', suspects: [{ text: '가나', field: 'memo' }] });
  assert.equal(confirm.kind, 'confirm');
  const off = readLookResponse({ ok: false, reason: 'off', code: 'template_closed', message: 'closed' }, 503);
  assert.equal(off.kind === 'failed' && off.reason, 'off');
  const limit = readLookResponse({ ok: false, reason: 'limit_ours', code: 'ai_limit_post', message: '', tries_left: 0 }, 429);
  assert.equal(limit.kind, 'failed');
  // 옛 서버: class_look 을 모르고 다른 틀 글 모양(kind 없음)으로 답함 → 약속 밖
  const old = readLookResponse({ ok: true, title: 't', summary: '', body: 'b', checks: { passed: true, hits: [] } });
  assert.equal(old.kind === 'failed' && old.reason, 'error');
});

test('실패 문구 · 처음부터 · 사진 고치기 코드', () => {
  assert.equal(lookRestart('look_bad_facts'), true);
  assert.equal(lookRestart(undefined), false);
  assert.equal(lookPhotoFix('look_photo_unchecked'), true);
  assert.equal(lookFailText({ reason: 'input', code: 'look_no_facts', message: '' }), LOOK_TEXT.code.restart);
  assert.equal(lookFailText({ reason: 'input', code: 'look_photo_twice', message: '' }), LOOK_TEXT.code.look_photo_twice);
  assert.equal(lookFailText({ reason: 'error', code: 'look_photo_read', message: '[가짜] 서버 문구' }), '[가짜] 서버 문구');
  assert.equal(lookFailText({ reason: 'off', message: '' }), null, '코드 없음 → 다른 틀과 같은 failText');
});

const QS: LookQuestion[] = [
  { id: 'q1', text: '[가짜] 몇 학년인가요?', choices: ['중1', '중2'] },
  { id: 'q2', text: '[가짜] 결과는 어땠나요?', choices: [] },
];

test('answersOf · openQuestions: 한 줄 답이 고른 답보다 앞서고, 건너뜀 · 모두 건너뛰기는 null', () => {
  const picks = { q1: { pick: '중1' }, q2: { skip: true } };
  assert.deepEqual(openQuestions(QS, {}).map((q) => q.id), ['q1', 'q2']);
  assert.deepEqual(openQuestions(QS, picks), []);
  assert.deepEqual(openQuestions(QS, { q1: { text: '  ' } }).map((q) => q.id), ['q1', 'q2'], '빈 한 줄 답은 답 아님');
  assert.deepEqual(answersOf(QS, picks), [
    { id: 'q1', question: QS[0].text, answer: '중1' },
    { id: 'q2', question: QS[1].text, answer: null },
  ]);
  assert.equal(answersOf(QS, { q1: { pick: '중1', text: '중3' } })[0].answer, '중3');
  assert.deepEqual(answersOf(QS, picks, true).map((a) => a.answer), [null, null]);
});

test('ownOpen: 고르는 답이 없는 물음은 한 줄 칸을 처음부터 연다 · 고르는 답이 있으면 [직접 한 줄로]를 눌러야 · 건너뛴 동안은 닫음', () => {
  assert.equal(ownOpen(QS[1], undefined), true, '고르는 답 0개 물음인데 [직접 한 줄로]를 눌러야 칸이 열림');
  assert.equal(ownOpen(QS[1], { text: '[가짜] 녹았다' }), true);
  assert.equal(ownOpen(QS[1], { skip: true }), false);
  assert.equal(ownOpen(QS[0], undefined), false, '고르는 답이 있는 물음은 그대로');
  assert.equal(ownOpen(QS[0], { pick: '중1' }), false);
  assert.equal(ownOpen(QS[0], { text: '' }), true);
  assert.equal(ownOpen(QS[0], { skip: true }), false);
});

test('rememberPicks: 같은 물음 글(빈칸 무시)이 다시 오면 앞서 고른 답을 채운다', () => {
  const memory = { '[가짜]몇학년인가요?': { pick: '중1' }, '[가짜]결과는어땠나요?': { pick: '잘됨' } };
  const next: LookQuestion[] = [
    { id: 'q2', text: '[가짜] 몇 학년인가요?', choices: ['중1'] },
    { id: 'q1', text: '[가짜] 결과는 어땠나요?', choices: ['좋음'] },
    { id: 'q3', text: '[가짜] 새 물음', choices: [] },
  ];
  const { picks, filled } = rememberPicks(next, memory);
  assert.equal(filled, 2);
  assert.deepEqual(picks.q2, { pick: '중1' });
  assert.deepEqual(picks.q1, { text: '잘됨' }, '고르는 답에 없으면 한 줄 답으로');
  assert.equal(picks.q3, undefined);
});

test('lookPlace: 부른 뒤 사진 차례를 바꾸거나 빼도 묶음 줄이 같은 사진을 가리킨다(#159)', () => {
  const body = '[가짜] 첫 단계\n\n[이미지 1 2]\n\n[가짜] 둘째 단계\n\n[이미지 3]';
  // 차례 바꿈: c, a, b
  const moved = lookPlace(body, PHOTOS, [PHOTOS[2], PHOTOS[0], PHOTOS[1]]);
  assert.ok(moved.body.includes('[이미지 2 3]'));
  assert.ok(moved.body.includes('[이미지 1]'));
  assert.equal(moved.unplaced, 0);
  // b 를 뺌
  const dropped = lookPlace(body, PHOTOS, [PHOTOS[0], PHOTOS[2]]);
  assert.ok(dropped.body.includes('[이미지 1]\n'));
  assert.ok(dropped.body.endsWith('[이미지 2]'));
  // 새 사진을 더함 → 본문에 없는 장
  const added = lookPlace(body, PHOTOS, [...PHOTOS, 'https://x.test/d.jpg']);
  assert.equal(added.unplaced, 1);
  assert.deepEqual(lookGroups(body), [[1, 2], [3]]);
  assert.equal(lookBodyLength(body), '[가짜] 첫 단계[가짜] 둘째 단계'.length);
});

test('withLookConcept: AI 표시를 달고 확인 표시는 지운다, null 이면 [참고]를 뺀다', () => {
  const td = { ...DATA, concept: { title: 'old', checked_by_teacher: true, ai: true } };
  const next = withLookConcept(td, { title: '[가짜] 새 참고', checked_by_teacher: true });
  assert.deepEqual(next.concept, { title: '[가짜] 새 참고', ai: true });
  assert.equal(next.lesson, DATA.lesson);
  assert.equal('concept' in withLookConcept(td, null), false);
});

test('draftAsks: 이름 의심 걸림만, 같은 낱말은 하나, 앞뒤 문맥', () => {
  const asks = draftAsks([
    { rule: 'name_suspect', field: 'body', where: '', sentence: '오늘 가나가 비커를 들었다', match: '가나', why: '', level: 'block' },
    { rule: 'name_suspect', field: 'concept', where: '', sentence: '가나 예시', match: '가나', why: '', level: 'block' },
    { rule: 'digit', field: 'body', where: '', sentence: '[가짜] 3번', match: '3', why: '', level: 'block' },
  ]);
  assert.equal(asks.length, 1);
  assert.equal(asks[0].word, '가나');
  assert.equal(asks[0].before, '오늘 ');
  assert.equal(asks[0].after, '가 비커를 들었다');
});

test('이모저모 메모 나누기: 첫 줄(빈 줄 건너뜀, 60자까지) = 한 줄, 나머지(넘친 글자 포함) = 메모', () => {
  assert.deepEqual(splitMiscMemo(''), { line: '', rest: '' });
  assert.deepEqual(splitMiscMemo('\n  \n'), { line: '', rest: '' });
  assert.deepEqual(splitMiscMemo('\n [가짜] 교실 꾸미기 \n둘째 줄\n셋째 줄'), { line: '[가짜] 교실 꾸미기', rest: '둘째 줄\n셋째 줄' });
  const long = 'ㄱ'.repeat(CENTER_MISC_AI.line) + '넘침';
  assert.deepEqual(splitMiscMemo(long), { line: 'ㄱ'.repeat(CENTER_MISC_AI.line), rest: '넘침' });
});

test('이모저모 요청: template center_misc · data { line, photos }(과목 · 한 일 없음) · 메모는 나머지 줄 · 가림 · 되묻기 답 · 자료표', () => {
  const memo = '[가짜] 겨울 맞이 교실 꾸미기\n문의 010-1234-5678';
  const first = buildLookRequest({ template: 'center_misc', center_id: 'c1', post_id: 7, step: 'first', templateData: null, photos: PHOTOS, memo });
  assert.equal(first.request.template, 'center_misc');
  assert.deepEqual(first.request.data, { line: '[가짜] 겨울 맞이 교실 꾸미기', subject: '', photos: PHOTOS });
  assert.equal(first.request.memo, '문의 [전화번호]');
  assert.equal(first.masked, 1);
  const answers = [{ id: 'q1', question: '[가짜] 어떤 자리?', answer: '[가짜] 계절 맞이' }, { id: 'q2', question: '[가짜] 재료?', answer: null }];
  const second = buildLookRequest({ template: 'center_misc', center_id: 'c1', post_id: 7, step: 'answers', templateData: null, photos: PHOTOS, memo, facts: [FACT], answers });
  assert.deepEqual(second.request.data.facts, [FACT]);
  assert.deepEqual(second.request.data.answers?.map((a) => a.answer), ['[가짜] 계절 맞이', null]);
  assert.equal(second.request.data.line, '[가짜] 겨울 맞이 교실 꾸미기');
  assert.equal(lookLines(null, memo, 'center_misc'), 2);
});

test('이모저모 사진 수 · 틀 · 문구: 1~8장(위 한도 있음), 틀 이름 center_misc, 문구는 MISC_TEXT(없는 열쇠는 LOOK_TEXT)', () => {
  assert.deepEqual(lookPhotoRange('center_misc'), { min: 1, max: 8 });
  assert.equal(lookPhotoCapped('center_misc'), true);
  assert.equal(lookPhotoCapped('class_look'), false);
  assert.equal(isLookTemplate('center_misc'), true);
  const t = lookText('center_misc');
  assert.equal(t.needLesson, MISC_TEXT.needLesson);
  assert.equal(t.needPhotos(9), '사진은 8장까지 AI 에 보냅니다. 지금 9장입니다. 글에 쓸 사진만 남겨 주세요.');
  assert.equal(t.make, LOOK_TEXT.make);
  assert.equal(t.memoLabel, 'AI 에게 전할 말');
  assert.equal(lookFailText({ reason: 'input', code: 'misc_center_only', message: '' }), '센터를 고른 글만 AI 로 만들 수 있습니다.');
});

test('이모저모 화면 재검사: 서버가 통과시킨 글의 학교 · 점수를 막는 걸림으로(학습노트와 같은 규칙, 노트 말 없음) · 선생님이 넣은 낱말은 그대로', () => {
  const draft = { title: '[가짜] 교실 꾸미기', summary: '', body: '[가짜] 한빛중 학생이 100점을 받은 날 교실을 꾸몄습니다.', concept: null };
  const base: LookResult = { kind: 'draft', state: 'passed', draft, hits: [], warns: [], toneWarns: [], short: false, shortMessage: '', run_id: 1, facts: [], tries_left: 2, asked_before: false };
  const req = buildLookRequest({ template: 'center_misc', center_id: 'c1', post_id: 7, step: 'first', templateData: null, photos: PHOTOS, memo: '[가짜] 교실 꾸미기' }).request;
  const r = noteRecheck(base, req);
  assert.equal(r.kind === 'draft' && r.state, 'rejected');
  const rules = r.kind === 'draft' ? r.hits.map((h) => h.rule) : [];
  assert.ok(rules.includes('note_school') && rules.includes('note_score'), rules.join());
  assert.equal(r.kind === 'draft' && r.hits.some((h) => h.why.includes('노트')), false);
  // 선생님이 넣은 점수는 그대로(학교 이름은 넣어도 이름 가리기에 가려져 AI 글에 나오면 걸린다 — 서버와 같음)
  const ownBase: LookResult = { ...base, draft: { ...draft, body: '[가짜] 100점을 받은 날 교실을 꾸몄습니다.' } };
  const own = buildLookRequest({ template: 'center_misc', center_id: 'c1', post_id: 7, step: 'first', templateData: null, photos: PHOTOS, memo: '[가짜] 100점 축하 교실 꾸미기' }).request;
  const kept = noteRecheck(ownBase, own);
  assert.equal(kept.kind === 'draft' && kept.state, 'passed');
});
