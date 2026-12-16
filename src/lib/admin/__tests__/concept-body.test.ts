/**
 * 손으로 쓰는 수업 살펴보기 글의 [참고 넣기] · 본문 [참고] 관문(flow-fix-f 다) 순수 함수 시험.
 * - editor/concept-body.ts insertConcept · conceptBodyProblem · CONCEPT_SKELETON
 * - template-gate.ts templateGate(본문을 넘길 때 concept_body) · conceptBodyGate · notebookPost(공책 안내 글 갈래 — 나)
 * 화면 흐름(단추 보임 · 넣기 · 옮기기 · 확인 요청 막힘)은 write-concept.e2e.mjs.
 * 따로: node --test src/lib/admin/__tests__/concept-body.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONCEPT_BODY_TEXT, CONCEPT_SKELETON, conceptBodyProblem, insertConcept } from '../editor/concept-body.ts';
import { LOOK_CONCEPT_TEXT } from '../editor/look-concept.ts';
import { conceptBodyGate, notebookPost, templateGate } from '../template-gate.ts';
import { parseBody } from '../../post-body.ts';
import { conceptFromBlocks } from '../../post-concept.ts';

const LOOK = { type: 'story', template: null, category: '수업 살펴보기' };
const FILLED = '## [참고] 증발\n\n### 용어 뜻\n\n[가짜] 액체가 기체로 바뀌는 것입니다.\n\n### 원리\n\n[가짜] 열을 받으면 알갱이가 날아갑니다.\n\n### 생활 속 예\n\n- [가짜] 빨래가 마릅니다.';

test('CONCEPT_SKELETON: 방문자 그리기가 [참고] 상자 하나로 읽는 꼴(칸 이름은 #179 고치기 칸과 같은 말)', () => {
  const { rest, boxes } = conceptFromBlocks(parseBody(CONCEPT_SKELETON).blocks);
  assert.equal(rest.length, 0);
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].title, CONCEPT_BODY_TEXT.titleGuide);
  assert.deepEqual(boxes[0].sections.map((s) => s.label), ['용어 뜻', '원리', '생활 속 예']);
  assert.ok(boxes[0].sections.every((s) => s.nodes.length === 1));
});

test('insertConcept: 본문 끝에 넣고 제목 안내 글자를 고른다 — 앞 문단은 상자로 들어가지 않는다', () => {
  const r = insertConcept('수업 이야기입니다.\n\n');
  assert.equal(r.existed, false);
  assert.ok(r.value.startsWith('수업 이야기입니다.\n\n## [참고] '));
  assert.ok(r.value.endsWith('\n'));
  assert.equal(r.value.slice(r.start, r.end), CONCEPT_BODY_TEXT.titleGuide);
  const { rest, boxes } = conceptFromBlocks(parseBody(r.value).blocks);
  assert.equal(rest.length, 1, '앞 문단은 본문에 남는다');
  assert.equal(boxes.length, 1);
  // 빈 본문이면 맨 앞에서 시작
  const empty = insertConcept('');
  assert.ok(empty.value.startsWith('## [참고] '));
});

test('insertConcept: 이미 [참고] 소제목이 있으면 넣지 않고 그 줄을 고른다(높이 · [참고]: 꼴 모두)', () => {
  for (const head of ['## [참고] 증발', '### [참고]: 증발', '# [참고] 증발']) {
    const body = `앞 문단\n\n${head}\n\n내용`;
    const r = insertConcept(body);
    assert.equal(r.existed, true, head);
    assert.equal(r.value, body, '본문은 그대로');
    assert.equal(r.value.slice(r.start, r.end), head);
  }
  // 두 번 눌러도 하나
  const once = insertConcept('글').value;
  assert.equal(insertConcept(once).value, once);
});

test('conceptBodyProblem: 안내 글자가 남으면 그 칸 이름 · 그 자리를 알려 준다(제목 → 용어 뜻 → 원리 → 생활 속 예 차례)', () => {
  const r = insertConcept('글');
  let body = r.value;
  const p1 = conceptBodyProblem(body, true);
  assert.deepEqual(p1, { message: CONCEPT_BODY_TEXT.guideLeft('[참고] 제목'), start: r.start, length: CONCEPT_BODY_TEXT.titleGuide.length });
  body = body.replace(CONCEPT_BODY_TEXT.titleGuide, '증발');
  const p2 = conceptBodyProblem(body, true);
  assert.equal(p2?.message, CONCEPT_BODY_TEXT.guideLeft('[참고] 용어 뜻'));
  assert.equal(body.slice(p2!.start, p2!.start + p2!.length), CONCEPT_BODY_TEXT.definitionGuide);
  body = body.replace(CONCEPT_BODY_TEXT.definitionGuide, '[가짜] 뜻');
  assert.equal(conceptBodyProblem(body, true)?.message, CONCEPT_BODY_TEXT.guideLeft('[참고] 원리'));
  body = body.replace(CONCEPT_BODY_TEXT.principleGuide, '[가짜] 까닭');
  assert.equal(conceptBodyProblem(body, true)?.message, CONCEPT_BODY_TEXT.guideLeft('[참고] 생활 속 예'));
  body = body.replace(CONCEPT_BODY_TEXT.examplesGuide, '[가짜] 예');
  assert.equal(conceptBodyProblem(body, true), null);
  // 안내 글자는 수업 살펴보기가 아닌 글에서도 막는다(분류를 바꾼 뒤에도 남은 안내 글자가 공개되지 않게)
  assert.equal(conceptBodyProblem(insertConcept('글').value, false)?.message, CONCEPT_BODY_TEXT.guideLeft('[참고] 제목'));
  // 제목 안내 글자와 같은 말이 [참고] 소제목 밖에 있으면 막지 않는다(흔한 말)
  assert.equal(conceptBodyProblem('제목을 적어 주세요 라고 했습니다.', true), null);
});

test('conceptBodyProblem: 빈 [참고](수업 살펴보기) — 제목 · 용어 뜻 · 원리가 비었거나 내용이 하나도 없으면 막는다, 생활 속 예는 비워도 됨', () => {
  assert.equal(conceptBodyProblem(FILLED, true), null);
  assert.equal(conceptBodyProblem(FILLED.replace('### 생활 속 예\n\n- [가짜] 빨래가 마릅니다.', '### 생활 속 예'), true), null, '생활 속 예 비움');
  assert.equal(conceptBodyProblem(FILLED.replace('## [참고] 증발', '## [참고]'), true)?.message, LOOK_CONCEPT_TEXT.needTitle);
  const noDef = FILLED.replace('[가짜] 액체가 기체로 바뀌는 것입니다.\n\n', '');
  const p = conceptBodyProblem(noDef, true);
  assert.equal(p?.message, LOOK_CONCEPT_TEXT.needDefinition);
  assert.equal(noDef.slice(p!.start, p!.start + p!.length), '### 용어 뜻');
  assert.equal(conceptBodyProblem(FILLED.replace('[가짜] 열을 받으면 알갱이가 날아갑니다.\n\n', ''), true)?.message, LOOK_CONCEPT_TEXT.needPrinciple);
  assert.equal(conceptBodyProblem('앞 문단\n\n## [참고] 증발', true)?.message, CONCEPT_BODY_TEXT.empty);
  // 칸 이름 없이 문단만 쓴 옛 꼴은 그대로 통과
  assert.equal(conceptBodyProblem('## [참고] 증발\n\n[가짜] 액체가 기체로 바뀝니다.', true), null);
  // 수업 살펴보기가 아니면 빈 [참고]는 보지 않는다(상자를 그리지 않는 글)
  assert.equal(conceptBodyProblem('## [참고]', false), null);
  // [참고]가 없는 글
  assert.equal(conceptBodyProblem('그냥 글', true), null);
});

test('templateGate: 본문을 넘기면 concept_body 로 막고 자리를 준다, 본문을 안 넘기는 부름 · 미리보기로 가는 길(opts.concept false)은 그대로', () => {
  const body = insertConcept('글').value;
  const g = templateGate({ ...LOOK, template_data: null, body });
  assert.ok(!g.ok && g.kind === 'concept_body');
  assert.equal(body.slice(g.start, g.start + g.length), CONCEPT_BODY_TEXT.titleGuide);
  assert.deepEqual(templateGate({ ...LOOK, template_data: null }), { ok: true }, '본문 없음');
  assert.deepEqual(templateGate({ ...LOOK, template_data: null, body }, undefined, { concept: false }), { ok: true });
  assert.deepEqual(templateGate({ ...LOOK, template_data: null, body: FILLED }), { ok: true });
  // 수업 살펴보기 틀 글(template class_look)도 같다
  assert.equal(conceptBodyGate({ type: 'story', template: 'class_look', category: '수업 살펴보기', body: '## [참고]' }).ok, false);
  // 다른 분류의 빈 [참고]는 막지 않는다
  assert.deepEqual(conceptBodyGate({ type: 'story', template: null, category: '행사', body: '## [참고]' }), { ok: true });
});

test('notebookPost: 공책 안내 한 줄은 학습노트 · 우수일기 글(틀이든 분류든)에서만', () => {
  assert.equal(notebookPost({ type: 'story', template: 'study_note', category: null }), true);
  assert.equal(notebookPost({ type: 'story', template: null, category: '학습노트 및 우수일기' }), true);
  assert.equal(notebookPost({ type: 'story', template: null, category: '수업 살펴보기' }), false);
  assert.equal(notebookPost({ type: 'story', template: 'class_look', category: '수업 살펴보기' }), false);
  assert.equal(notebookPost({ type: 'notice', template: null, category: '학습노트 및 우수일기' }), false);
});

test('publishCheck: 수업 살펴보기 본문 줄 처음의 "## [참고]"만 대괄호 확인에서 뺀다(줄 가운데 · 다른 칸 · 다른 글 · 다른 대괄호는 그대로 묻는다)', async () => {
  const { conceptPost, postCheckFields, publishCheck } = await import('../publish-check.ts');
  const on: { allowConceptHeading?: boolean } = { allowConceptHeading: true };
  const kinds = (text: string, opts = on, label = '본문') =>
    publishCheck(label === '본문' ? postCheckFields({ body: text }).filter((x) => x.kind === 'body') : [{ label, text }], opts).filter((x) => x.kind === 'placeholder').map((x) => x.match);
  // 소제목 머리 → 안 걸림
  assert.deepEqual(kinds(FILLED.replaceAll('[가짜] ', '')), []);
  assert.deepEqual(kinds('## [참고] 증발'), []);
  assert.deepEqual(kinds(`앞 문단\n\n### [참고]: 증발`), []);
  assert.deepEqual(kinds('#\t[참고] 증발'), []);
  // 줄 가운데(앞글 + # 1 · 2 · 3개 + 빈칸 여러 개 · 탭 섞임) → 걸림(채점 #199 막음 1 — 앞 8글자만 잘라 ^ 가 맞던 것)
  for (const line of ['앞글 ###     [참고]', '앞글 ##      [참고]', '앞글 #       [참고]', '앞글 ## \t \t[참고]', '첫 줄\n앞글 ### [참고]']) assert.deepEqual(kinds(line), ['[참고]'], line);
  // 본문이 아닌 칸(제목 · 요약 · 사진 설명)의 "## [참고]" → 걸림(소제목으로 바뀌지 않음). 칸 이름을 "본문"으로 줘도 종류 표식이 없으면 걸림
  for (const label of ['제목', '요약', '사진 설명']) assert.deepEqual(kinds('## [참고] 제목', on, label), ['[참고]'], label);
  assert.deepEqual(publishCheck([{ label: '본문', text: '## [참고] 증발' }], on).map((x) => x.match), ['[참고]'], '칸 종류 표식 없는 본문');
  // 다른 글 종류(옵션 꺼짐) 본문의 "## [참고]" → 걸림
  assert.deepEqual(kinds('## [참고] 증발', {}), ['[참고]']);
  // 다른 꼴 → 걸림
  assert.deepEqual(kinds('#### [참고] 네 개'), ['[참고]']);
  assert.deepEqual(kinds('## [참고사항] 안내'), ['[참고사항]']);
  assert.deepEqual(kinds('## [자리표시]'), ['[자리표시]']);
  assert.deepEqual(kinds('## [참고] [자리표시]'), ['[자리표시]']);
  assert.deepEqual(kinds('문장 속 [참고] 글자'), ['[참고]']);
  // 옵션을 켜는 글: 수업 살펴보기(틀 · 분류)만
  assert.equal(conceptPost({ type: 'story', template: 'class_look', category: '수업 살펴보기' }), true);
  assert.equal(conceptPost({ type: 'story', template: null, category: '수업 살펴보기' }), true);
  for (const p of [{ type: 'notice', template: null, category: null }, { type: 'notice', template: 'admission_info', category: null }, { type: 'story', template: null, category: '센터 이모저모' }]) assert.equal(conceptPost(p), false, JSON.stringify(p));
});
