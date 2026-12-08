/**
 * AI 문장 만들기 호출부(../ai-write.ts) 순수 함수 시험 — 서버 · 키 · 브라우저 없이 돈다.
 * 요청 모양(사실 값을 보내지 않음 · 가리기) · 응답 읽기(계획서 1-B 의 성공 · 불합격 · 실패, HTTP 오류 본문) · 실패 문구(1-F) · 원본 기록 모양.
 * 실행: node --test src/lib/admin/__tests__/ai-write.test.ts (editor.test.ts 가 함께 불러 CI 단위 시험에서도 돈다)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_TEMPLATES,
  FAIL_TEXT,
  POST_LIMIT_TEXT,
  aiData,
  aiTemplate,
  buildRequest,
  callAiWrite,
  canRetry,
  failText,
  hitLine,
  inputLines,
  ownerHint,
  readAiOutput,
  readResponse,
  sourcesRow,
} from '../ai-write.ts';

const CLASSES = {
  classes: [
    { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start_time: '16:00', end_time: '17:30', start_date: '2027-06-07', desc: '[가짜] 사고력 문제 풀이' },
    { name: '[가짜] 반 B', subject: '과학', grade: '중1', days: ['토'], start_time: '10:00', end_time: '', start_date: '', desc: '' },
  ],
};

test('AI 를 붙인 틀은 학급개설안내뿐(설명회·간담회는 A6 뒤)', () => {
  assert.deepEqual([...AI_TEMPLATES], ['class_open']);
  assert.equal(aiTemplate('class_open'), true);
  assert.equal(aiTemplate('event_notice'), false);
  assert.equal(aiTemplate(null), false);
});

test('보내는 자료: 학급개설안내는 과목 · 한 줄 설명만(반 이름 · 학년 · 요일 · 시간 · 개강일 없음)', () => {
  const { data } = aiData('class_open', CLASSES);
  assert.deepEqual(data, { classes: [{ subject: '수학', desc: '[가짜] 사고력 문제 풀이' }, { subject: '과학', desc: '' }] });
  const text = JSON.stringify(data);
  for (const fact of ['반 A', '초5', '중1', '16:00', '17:30', '2027-06-07', '월', '토']) assert.ok(!text.includes(fact), `사실 값 ${fact} 를 보냄`);
});

test('보내는 자료: 설명회·간담회는 종류 · 다루는 내용만(빈 줄 뺌)', () => {
  const { data } = aiData('event_notice', { topics: ['[가짜] 과정 소개', '  ', '[가짜] 질의응답'] }, 'briefing');
  assert.deepEqual(data, { kind: 'briefing', topics: ['[가짜] 과정 소개', '[가짜] 질의응답'] });
});

test('요청: 메모 · 한 줄 설명 · 고칠 점은 가린 뒤 보낸다(전화 · 학생 이름), 가린 곳 수와 이름 후보', () => {
  const { request, masked, names } = buildRequest({
    template: 'class_open',
    center_id: 'songdo',
    post_id: null,
    templateData: { classes: [{ subject: '수학', desc: '문의 010-1234-5678' }] },
    memo: '가짜민준 학생 어머님 요청으로 안내합니다.',
    again: '',
  });
  assert.equal(request.template, 'class_open');
  assert.equal(request.center_id, 'songdo');
  assert.equal(request.post_id, null);
  assert.ok(!JSON.stringify(request).includes('010-1234-5678'), '전화번호를 보냄');
  assert.ok(!request.memo.includes('가짜민준'), '학생 이름을 보냄');
  assert.ok(request.memo.includes('[학생]'));
  assert.equal(masked, 2);
  assert.ok(names.includes('가짜민준'));
  assert.equal('again_reason' in request, false, '빈 고칠 점은 보내지 않음');
});

test('요청: 메모 1,000자 · 고칠 점 100자에서 자른다', () => {
  const { request } = buildRequest({ template: 'class_open', center_id: null, post_id: 7, templateData: CLASSES, memo: '가'.repeat(1200), again: '나'.repeat(150) });
  assert.equal(request.memo.length, 1000);
  assert.equal(request.again_reason?.length, 100);
  assert.equal(request.post_id, 7);
});

// AI 문장에는 대괄호를 쓸 수 없다(원칙 1 ⑧ 서식) — 가짜 AI 문장은 대괄호 없이 '가짜' 를 붙인다
const OK = { ok: true, run_id: 11, title: '가짜 학급 개설 안내', summary: '가짜 새 반을 안내합니다.', body: '가짜 안내 문장입니다.\n\n가짜 이어지는 문단입니다.', checks: { passed: true, hits: [] }, tries_left: 2 };

test('응답: 성공 → passed(제목 · 요약 · 본문 · 남은 횟수)', () => {
  const r = readResponse(OK);
  assert.equal(r.kind, 'passed');
  if (r.kind !== 'passed') return;
  assert.equal(r.run_id, 11);
  assert.equal(r.tries_left, 2);
  assert.equal(r.draft.body, OK.body);
});

test('응답: 성공이라도 화면 검사(원칙 1)에 걸리면 rejected(by screen)', () => {
  const r = readResponse({ ...OK, body: '가짜 안내입니다. 토요일 오전에 시작합니다.' });
  assert.equal(r.kind, 'rejected');
  if (r.kind !== 'rejected') return;
  assert.equal(r.by, 'screen');
  assert.ok(r.hits.some((x) => x.rule === 'day_time'));
});

test('응답: 성공 문장에 메모의 사람 이름이 다시 나오면 rejected', () => {
  const r = readResponse({ ...OK, body: '가짜 안내입니다. 가짜민준 학생이 함께합니다.' }, 200, ['가짜민준']);
  assert.equal(r.kind, 'rejected');
});

test('응답: 불합격 → rejected(서버 hits 그대로, 남은 횟수 0 이면 3번째)', () => {
  const r = readResponse({
    ok: false,
    reason: 'rejected',
    run_id: 13,
    draft: { title: '[가짜] 제목', summary: '', body: '[가짜] 3월에 시작' },
    hits: [{ rule: 'digit', field: 'body', sentence: '[가짜] 3월에 시작', match: '3', why: '숫자' }],
    tries_left: 0,
  });
  assert.equal(r.kind, 'rejected');
  if (r.kind !== 'rejected') return;
  assert.equal(r.by, 'server');
  assert.equal(r.tries_left, 0);
  assert.equal(hitLine(r.hits[0]), '본문 · 숫자: "3" — 숫자');
});

test('응답: 실패 reason 10가지(서버 PR #83 의 auth 포함) → failed, 문구는 계획서 1-F', () => {
  for (const reason of ['off', 'key', 'billing', 'limit_ours', 'limit_google', 'timeout', 'blocked', 'input', 'auth', 'error'] as const) {
    const r = readResponse({ ok: false, reason, message: '[가짜] 설명', run_id: null }, 200);
    assert.equal(r.kind, 'failed');
    if (r.kind === 'failed') assert.equal(r.reason, reason);
  }
  assert.equal(FAIL_TEXT.off, '지금은 AI 문장 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.');
  assert.equal(FAIL_TEXT.limit_ours, '오늘 만들기 횟수를 다 썼습니다. 내일 다시 하거나 직접 써 주세요.');
  assert.equal(FAIL_TEXT.timeout, '응답이 늦어 멈췄습니다. 다시 누르거나 직접 써 주세요.');
  assert.equal(canRetry('off'), false);
  assert.equal(canRetry('limit_ours'), false);
  assert.equal(canRetry('timeout'), true);
  assert.equal(canRetry('auth'), false);
  assert.equal(FAIL_TEXT.auth, '로그인이 만료되었습니다. 다시 로그인해 주세요.');
});

test('응답: 서버 PR #83 칸(code · tries_left · mode) — 글 1건 횟수 · 닫힌 틀 문구, 실패의 남은 횟수', () => {
  const post = readResponse({ ok: false, reason: 'limit_ours', code: 'ai_limit_post', message: '[가짜] 서버 문구', run_id: null, tries_left: 0, masked: 0 });
  assert.equal(post.kind, 'failed');
  if (post.kind !== 'failed') return;
  assert.equal(post.code, 'ai_limit_post');
  assert.equal(post.tries_left, 0);
  assert.equal(failText(post), POST_LIMIT_TEXT);
  assert.equal(failText({ reason: 'limit_ours', code: 'ai_limit_user' }), FAIL_TEXT.limit_ours);
  assert.match(ownerHint({ reason: 'off', code: 'template_closed' }), /아직 열지 않았습니다/);
  assert.equal(ownerHint({ reason: 'off', code: 'ai_off' }), 'AI 가 꺼져 있습니다(설정).');
  const bad = readResponse({ ok: false, reason: 'error', code: '공백 있는 코드', message: '' });
  assert.equal(bad.kind === 'failed' && bad.code, undefined, '정해진 모양이 아닌 code 는 버림');
  const ok = readResponse({ ...OK, mode: 'fake', masked: 1 });
  assert.equal(ok.kind === 'passed' && ok.mode, 'fake');
  const auth = readResponse({ ok: false, reason: 'auth', code: 'auth', message: 'x', run_id: null }, 401);
  assert.equal(auth.kind === 'failed' && auth.reason, 'auth');
});

test('응답: 약속 모양이 아닌 오류 → 404 는 off, 504 · 546 은 timeout, 그 밖은 error. 빈 성공 모양도 error', () => {
  assert.deepEqual(['off', 'timeout', 'timeout', 'error'], [404, 504, 546, 500].map((s) => { const r = readResponse(null, s); return r.kind === 'failed' ? r.reason : r.kind; }));
  const odd = readResponse({ ok: true, title: 1 });
  assert.equal(odd.kind, 'failed');
});

test('부르기: 오류 상태 본문의 약속 모양을 읽는다 · 던지지 않는다 · 시간 넘김은 timeout', async () => {
  const fake = (impl: () => Promise<unknown>) => ({ functions: { invoke: impl } }) as never;
  const req = buildRequest({ template: 'class_open', center_id: 'songdo', post_id: null, templateData: CLASSES, memo: '' }).request;
  const httpErr = { context: new Response(JSON.stringify({ ok: false, reason: 'limit_ours', message: '[가짜] 오늘 3/3', run_id: null }), { status: 429 }) };
  const a = await callAiWrite(fake(async () => ({ data: null, error: httpErr })), req);
  assert.equal(a.kind === 'failed' && a.reason, 'limit_ours');
  const b = await callAiWrite(fake(async () => ({ data: null, error: { message: 'Failed to send a request to the Edge Function' } })), req);
  assert.equal(b.kind === 'failed' && b.reason, 'error');
  const c = await callAiWrite(fake(async () => { throw new Error('boom'); }), req);
  assert.equal(c.kind === 'failed' && c.reason, 'error');
  const slow = fake(() => new Promise((_, reject) => setTimeout(() => reject(new Error('aborted')), 50)));
  const d = await callAiWrite(slow, req, [], 10);
  assert.equal(d.kind === 'failed' && d.reason, 'timeout');
});

test('원본 기록(post_sources): 가린 입력 · 메모 · AI 문장 · 기록 번호, 확인 화면이 다시 읽음', () => {
  const { request } = buildRequest({ template: 'class_open', center_id: 'songdo', post_id: null, templateData: CLASSES, memo: '[가짜] 메모' });
  const row = sourcesRow(501, request, { run_id: 12, run_ids: [11, 12], title: 't', summary: 's', body: 'b', passed: true });
  assert.equal(row.post_id, 501);
  assert.deepEqual(row.input, { template: 'class_open', data: request.data });
  assert.equal(row.memo, '[가짜] 메모');
  assert.deepEqual(readAiOutput(row.ai_output), { run_id: 12, run_ids: [11, 12], title: 't', summary: 's', body: 'b', passed: true });
  assert.equal(readAiOutput({ title: 1 }), null);
  assert.deepEqual(inputLines(row.input), [{ label: 'AI 에 보낸 반 자료', value: '수학 · [가짜] 사고력 문제 풀이\n과학' }]);
  assert.equal(inputLines({ 아무: 1 }), null);
});
