/**
 * 소식지 AI 소식 문장 호출부(../ai-newsletter.ts) — 요청 만들기 · 응답 읽기 · 카드에 넣기.
 * 응답 모양은 서버 보고서(reviews/newsletter-ai-1222 "화면이 부를 요청 · 응답") 그대로.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answersOf } from '../ai-look.ts';
import { NL_AI_LIMITS, NL_AI_TEXT, applyNews, buildNlRequest, introHandText, introWithImages, nlHasMaterial, readNlResponse } from '../ai-newsletter.ts';
import { emptyCard, emptyNl, type NlInput } from '../editor/newsletter.ts';

const input = (): NlInput => ({
  ...emptyNl('2027-03'),
  events: [
    { start: '2027-03-02', end: '', kind: 'open', title: '[가짜] 새 학기 개강', target: '[가짜] 전체', note: '' },
    { start: '2027-03-20', end: '', kind: 'exam', title: '', target: '', note: '' },
  ],
  cards: [{ ...emptyCard(), title: '[가짜] 봄 특강', period: '3월', desc: '[가짜] 특강을 엽니다.', monthly: true }],
});

test('요청: 틀 · 걸음 · 달, 일정은 제목 있는 줄만 종류 · 제목 · 대상 · 메모(날짜 없음), 카드는 제목 · 대상 · 설명(기간 · 표 · 매월 없음), 자료 글 · 메모는 가림', () => {
  const { request, masked, asks } = buildNlRequest({ center_id: 'songdo', post_id: null, step: 'first', input: input(), source: '[가짜] 개강 준비 문의 010-1234-5678', memo: '[가짜] 강조해 주세요' });
  assert.deepEqual([request.template, request.step, request.center_id, request.post_id, request.data.month], ['newsletter', 'first', 'songdo', null, '2027-03']);
  assert.deepEqual(request.data.events, [{ kind: 'open', title: '[가짜] 새 학기 개강', target: '[가짜] 전체', note: '' }]);
  assert.deepEqual(request.data.cards, [{ title: '[가짜] 봄 특강', target: '', desc: '[가짜] 특강을 엽니다.' }]);
  assert.ok(request.data.source && !request.data.source.includes('010-1234-5678'), request.data.source);
  assert.equal(request.data.answers, undefined, 'first 에는 답을 넣지 않음');
  assert.equal(request.memo, '[가짜] 강조해 주세요');
  assert.ok(masked >= 1 && request.screen_masked === masked);
  assert.deepEqual(asks, []);
  // answers 걸음: 답(건너뛰기 = null), 답은 60자에서 자름
  const answers = answersOf([{ id: 'q1', text: '[가짜] 준비물?', choices: [] }, { id: 'q2', text: '[가짜] 강조?', choices: [] }], { q1: { text: 'ㄱ'.repeat(80) }, q2: { skip: true } });
  const r2 = buildNlRequest({ center_id: 'songdo', post_id: 7, step: 'answers', input: input(), source: '', memo: '', answers }).request;
  assert.deepEqual(r2.data.answers?.map((a) => [a.id, a.answer?.length ?? null]), [['q1', NL_AI_LIMITS.answer], ['q2', null]]);
  assert.equal(r2.data.source, undefined, '빈 자료 글은 보내지 않음');
  const r3 = buildNlRequest({ center_id: 'songdo', post_id: 7, step: 'again', input: input(), source: '', memo: '', again: '  [가짜] 더 짧게  ' }).request;
  assert.equal(r3.again_reason, '[가짜] 더 짧게');
});

test('보낼 자료: 일정 제목 · 카드 제목 또는 설명 · 자료 글 · 메모 가운데 하나라도', () => {
  assert.equal(nlHasMaterial(emptyNl('2027-03'), '', ''), false);
  assert.equal(nlHasMaterial(emptyNl('2027-03'), '', '[가짜] 메모'), true);
  assert.equal(nlHasMaterial(input(), '', ''), true);
});

test('응답: 물음 · 글(통과 · 이름 물음 · 불합격) · 닫힘 · 모양 틀림', () => {
  const q = readNlResponse({ ok: true, kind: 'questions', run_id: 1, questions: [{ id: 'q1', text: '[가짜] 준비물?', choices: ['[가짜] 교재', ''] }], tries_left: 2 });
  assert.deepEqual(q, { kind: 'questions', run_id: 1, questions: [{ id: 'q1', text: '[가짜] 준비물?', choices: ['[가짜] 교재'] }], tries_left: 2 });
  const news = [{ card: 1, title: '[가짜] 봄 특강', desc: '[가짜] 특강을 엽니다.' }, { card: null, title: '[가짜] 새 소식', desc: '[가짜] 소식입니다.' }];
  const ok = readNlResponse({ ok: true, kind: 'draft', run_id: 2, intro: '[가짜] 머리말', body: '[가짜] 머리말', news, checks: { passed: true, hits: [] }, tries_left: null });
  assert.equal(ok.kind === 'draft' && ok.state, 'passed');
  assert.equal(ok.kind === 'draft' && ok.news.length, 2);
  const names = readNlResponse({ ok: false, reason: 'confirm', code: 'name_confirm', kind: 'draft', run_id: 3, draft: { intro: '[가짜] 가나 머리말', news: [], body: '' }, hits: [], name_suspects: [{ field: 'intro', where: 'intro', word: '가나' }] });
  assert.deepEqual(names.kind === 'draft' && [names.state, names.names], ['names', ['가나']]);
  const bad = readNlResponse({ ok: false, reason: 'rejected', kind: 'draft', run_id: 4, draft: { intro: '[가짜] 12월 15일부터', news: [], body: '' }, hits: [{ rule: 'digit', where: 'intro', sentence: '', match: '12월', why: '날짜' }] });
  assert.deepEqual(bad.kind === 'draft' && [bad.state, bad.hits.length], ['rejected', 1]);
  const off = readNlResponse({ ok: false, reason: 'off', code: 'template_closed', message: '닫힘' });
  assert.deepEqual(off.kind === 'failed' && [off.reason, off.code], ['off', 'template_closed']);
  assert.equal(readNlResponse({ ok: true, kind: 'draft', intro: '[가짜]', news: [{ card: 0, title: 'a', desc: 'b' }] }).kind, 'failed', '카드 번호 0');
  assert.equal(readNlResponse({ ok: true, kind: 'questions', questions: [] }).kind, 'failed');
});

test('카드에 넣기: 기존 카드는 제목 · 설명만(기간 · 매월 그대로), 새 소식은 카드를 더함, 같은 카드 두 번 · 없는 번호 · 15개 넘음은 빼고 셈', () => {
  const r = applyNews(input(), [
    { card: 1, title: '[가짜] 봄 특강 안내', desc: '[가짜] 새 설명입니다.' },
    { card: 1, title: '[가짜] 두 번째', desc: '[가짜] 무시' },
    { card: 9, title: '[가짜] 없는 카드', desc: '' },
    { card: null, title: '[가짜] 새 소식', desc: '[가짜] 소식입니다.' },
  ]);
  assert.deepEqual([r.changed, r.added, r.dropped], [1, 1, 2]);
  assert.deepEqual([r.input.cards[0].title, r.input.cards[0].desc, r.input.cards[0].period, r.input.cards[0].monthly], ['[가짜] 봄 특강 안내', '[가짜] 새 설명입니다.', '3월', true]);
  assert.equal(r.input.cards[1].title, '[가짜] 새 소식');
  const full = { ...input(), cards: Array.from({ length: 15 }, () => emptyCard()) };
  assert.deepEqual(applyNews(full, [{ card: null, title: 'a', desc: 'b' }]).dropped, 1);
});

test('introWithImages: [이 문장 쓰기]는 머리말 글만 바꾸고 넣어 둔 사진 줄([이미지 n])은 붙어 있던 그대로 남긴다(PR #315 채점 −2)', () => {
  assert.deepEqual(introWithImages(' 새 머리말 ', '옛 머리말\n\n[이미지 1]\n[이미지 2 3]\n가운데 글\n[이미지 4]'), { body: '새 머리말\n\n[이미지 1]\n[이미지 2 3]\n\n[이미지 4]', kept: 3 });
  assert.deepEqual(introWithImages('새 머리말', '손으로 쓴 글'), { body: '새 머리말', kept: 0 });
  assert.deepEqual(introWithImages('새 머리말', ''), { body: '새 머리말', kept: 0 });
  assert.deepEqual(introWithImages('새 머리말', '[이미지 1]\r\n'), { body: '새 머리말\n\n[이미지 1]', kept: 1 });
  assert.doesNotMatch(NL_AI_TEXT.introHelp, /인사/, '서버는 인사말을 쓰지 않는다');
  assert.equal(NL_AI_TEXT.keptImages(2), '머리말 칸의 사진 줄 2개([이미지 n])는 머리말 뒤에 그대로 두었습니다.');
});

test('머리말 손글 — 사진 줄 · 빈 줄만 있으면 묻지 않고, 글이 있으면 바꾸기 전에 묻고 한 번 되돌린다(PR #315 채점 권고)', () => {
  assert.equal(introHandText(''), '');
  assert.equal(introHandText('[이미지 1]\r\n\r\n  [이미지 2]  \n'), '', '사진 줄만');
  assert.equal(introHandText('[가짜] 손으로 쓴 머리말\r\n\r\n[이미지 1]'), '[가짜] 손으로 쓴 머리말');
  assert.match(NL_AI_TEXT.replaceAsk, /바꾸겠습니까\?$/);
  assert.ok(NL_AI_TEXT.replaceAsk.includes(`[${NL_AI_TEXT.undo}]`), '되돌리기 단추 이름을 그대로 알림');
  for (const t of [NL_AI_TEXT.replaceAsk, NL_AI_TEXT.undone, NL_AI_TEXT.undoAsk]) assert.doesNotMatch(t, /(해요|어요|아요|에요|예요|죠)[.?!]?$/);
});
