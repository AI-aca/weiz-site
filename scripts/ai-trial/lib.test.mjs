/**
 * 설명회 · 행사 · 학습노트 시험 도구의 순수 부분 시험: 묶음 · 막이 · 요청 본문 · 응답 읽기 · 판정.
 * 네트워크 · 운영 DB · 실제 AI 없음. 실행: node --test scripts/ai-trial/lib.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRequest } from '../../supabase/functions/ai-write/request.ts';
import { checkFixtures, FIXTURES } from './fixtures.mjs';
import { buildRequest, CALL_MAX_USD, CASE_MAX_CALLS, COST_STOP_USD, countsAsAiCall, draftOf, guard, judge, ROUND_MAX_CALLS, roundPlan, TOTAL_MAX_CALLS } from './lib.mjs';

const ok0 = { roundCalls: 0, caseCalls: 0, totalCalls: 0, totalCost: 0 };

test('고정 묶음: 설명회 · 행사 2건 + 학습노트 2건(과목이 다름), 묶음 검사 통과', () => {
  checkFixtures();
  assert.deepEqual(FIXTURES.map((f) => f.id), ['E1', 'E2', 'N1', 'N2']);
  assert.deepEqual(FIXTURES.map((f) => f.template), ['event_notice', 'event_notice', 'study_note', 'study_note']);
  const [e1, e2, n1, n2] = FIXTURES;
  assert.ok(e1.topics.length >= 3 && e1.memo.length >= 3, 'E1 은 정보가 넉넉한 메모');
  assert.ok(e2.topics.length === 0 && e2.memo.length === 1, 'E2 는 정보가 적은 메모');
  assert.notEqual(n1.subject, n2.subject);
  for (const n of [n1, n2]) assert.ok(n.strength && n.memo.length === 0, '학습노트는 사진 + 좋은 점 한 줄');
});

test('상한 값: 한 판 4 · 한 건 1 · 누적 4, 4번 비용 상한이 멈춤 값 안', () => {
  assert.deepEqual([ROUND_MAX_CALLS, CASE_MAX_CALLS, TOTAL_MAX_CALLS], [4, 1, 4]);
  assert.ok(CALL_MAX_USD * 4 <= COST_STOP_USD);
});

test('막이: 4번째까지는 부르고 5번째는 판 전체를 멈춘다', () => {
  assert.equal(guard({ ...ok0, roundCalls: 3, totalCalls: 3, totalCost: 3 * CALL_MAX_USD }).ok, true);
  const g = guard({ ...ok0, roundCalls: 4, totalCalls: 4 });
  assert.deepEqual([g.ok, g.scope], [false, 'run']);
  assert.match(g.why, /한 판 4번/);
});

test('막이: 누적 장부 4번 · 비용 멈춤 값', () => {
  assert.equal(guard({ ...ok0, totalCalls: 4 }).scope, 'run');
  assert.equal(guard({ ...ok0, totalCost: COST_STOP_USD - CALL_MAX_USD + 0.01 }).scope, 'run');
});

test('막이: 한 건 두 번째 호출(되묻기 뒤 건너뛰기)은 그 건만 멈춘다', () => {
  const g = guard({ ...ok0, roundCalls: 1, totalCalls: 1, caseCalls: 1 });
  assert.deepEqual([g.ok, g.scope], [false, 'case']);
  assert.match(g.why, /건너뛰고 짧게/);
});

test('요청 본문: 서버 요청 검사(parseRequest)를 그대로 통과한다', () => {
  for (const f of FIXTURES) {
    const photos = f.template === 'study_note' ? ['https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/00000000-0000-4000-8000-000000000000.webp'] : [];
    const body = buildRequest({ f, centerId: 'songdo', postId: 1, photos });
    const r = parseRequest(body);
    assert.equal(r.ok, true, `${f.id}: ${JSON.stringify(r)}`);
    assert.equal(body.screen_masked, undefined, `${f.id}: 묶음에 가릴 것이 없어야 함`);
  }
});

test('요청 본문: 설명회 일시 · 장소 · 대상은 보내지 않는다 · 가짜 표시는 가짜 판만', () => {
  const e1 = FIXTURES[0];
  const live = buildRequest({ f: { ...e1, fake_mark: '[가짜:고장]' }, centerId: 'songdo', postId: 1 });
  assert.equal(JSON.stringify(live).includes('2027'), false);
  assert.equal(JSON.stringify(live).includes('강의실'), false);
  assert.equal(live.memo.includes('[가짜'), false);
  const fake = buildRequest({ f: { ...e1, fake_mark: '[가짜:고장]' }, centerId: 'songdo', postId: 1, fakeMark: true });
  assert.ok(fake.memo.startsWith('[가짜:고장]'));
});

test('요청 본문: 연락처 꼴은 보내기 전에 가린다', () => {
  const f = { ...FIXTURES[1], memo: ['문의는 010-1234-5678 로 받습니다.'] };
  const body = buildRequest({ f, centerId: 'songdo', postId: 1 });
  assert.equal(body.memo.includes('010-1234-5678'), false);
  assert.ok(body.screen_masked >= 1);
});

test('응답 읽기 · 판정: 설명회 성공(kind 없음) · 학습노트 성공 · 불합격 · 물음 · 기록 전 거절', () => {
  const ev = { ok: true, run_id: 1, title: 't', summary: 's', body: '본문', checks: { passed: true, hits: [{ rule: 'title_long', field: 'title', level: 'warn', match: 't' }] } };
  assert.equal(draftOf(ev).body, '본문');
  const j = judge(ev);
  assert.deepEqual([j.outcome, j.passed, j.blocks, j.bodyLength, j.hits[0].level], ['통과', true, 0, 2, 'warn']);

  const rej = { ok: false, reason: 'rejected', run_id: 2, draft: { title: 't', summary: 's', body: '[이미지 1]\n가나다' }, hits: [{ rule: 'note_score', where: 'body', match: '100점' }] };
  const jr = judge(rej);
  assert.deepEqual([jr.outcome, jr.passed, jr.blocks, jr.bodyLength], ['rejected', false, 1, 3]);

  const q = { ok: true, kind: 'questions', run_id: 3, questions: [{ id: 'q1', text: '무엇?', choices: [] }] };
  assert.deepEqual([judge(q).outcome, draftOf(q), judge(q).questions.length], ['물음', null, 1]);

  assert.equal(countsAsAiCall({ ok: false, reason: 'confirm', run_id: null }), false);
  assert.equal(countsAsAiCall({ ok: false, reason: 'off', code: 'template_closed', run_id: null }), false);
  assert.equal(countsAsAiCall({ ok: false, reason: 'transport', code: 'fetch_failed' }), true, '모르는 실패는 1번으로 셈');
  assert.equal(countsAsAiCall(q), true);
});

test('한 판 계획: 4건 차례 · --only 는 고른 건만', () => {
  assert.deepEqual(roundPlan(FIXTURES).map((p) => p.key), ['E1', 'E2', 'N1', 'N2']);
  assert.deepEqual(roundPlan(FIXTURES, ['N2']).map((p) => p.key), ['N2']);
});

test('B1: 기록 전 거절이 확실한 것만 세지 않고, AI 를 불렀을 수 있는 응답은 모두 1번으로 센다', () => {
  const pre = (reason, code) => ({ ok: false, reason, code, run_id: null });
  for (const [reason, code] of [['input', 'input_too_long'], ['confirm', 'name_confirm'], ['off', 'template_closed'], ['limit_ours', 'ai_limit_user'], ['auth', 'no_token'], ['error', 'env_missing'], ['error', 'not_admin'], ['error', 'not_own_center'], ['error', 'db_read'], ['error', 'db_begin'], ['error', 'db_begin_40001'], ['error', 'ai_not_admin']]) {
    assert.equal(countsAsAiCall(pre(reason, code)), false, `${reason}/${code}`);
  }
  for (const [reason, code] of [['error', 'internal'], ['error', 'something_new'], ['error', undefined], ['transport', 'fetch_failed'], ['transport', 'http_504'], ['weird', 'x']]) {
    assert.equal(countsAsAiCall(pre(reason, code)), true, `${reason}/${code}`);
  }
  assert.equal(countsAsAiCall(null), true, '끊김 · JSON 아님');
});

test('비용 멈춤 값: 누적 $1.15 + $0.35 = $1.5 는 부르고, $1.16 이면 판 전체를 멈춘다', () => {
  assert.equal(COST_STOP_USD, 1.5);
  assert.equal(guard({ ...ok0, totalCost: 1.15 }).ok, true);
  const g = guard({ ...ok0, totalCost: 1.16 });
  assert.deepEqual([g.ok, g.scope], [false, 'run']);
});

test('설명회 묶음: 메모 · 다루는 내용에 일정 칸 값(대상 · 자리 · 날짜)과 학년 · 숫자가 섞여 AI 로 가지 않는다', () => {
  for (const f of FIXTURES.filter((x) => x.template === 'event_notice')) {
    const body = buildRequest({ f, centerId: 'songdo', postId: 1 });
    const sent = `${body.memo}\n${body.data.topics.join('\n')}`;
    assert.equal(/\d/.test(sent), false, `${f.id}: 숫자 · 학년`);
    for (const v of [f.event.target, f.event.location, f.event.title.replace('[시험] ', '')].filter(Boolean)) {
      for (const part of v.split(/\s*·\s*|\s+/).filter((p) => p.length >= 2 && !['[가짜]', '센터', '겨울방학', '수학', '과학', '설명회', '실험', '체험'].includes(p))) {
        assert.equal(sent.includes(part), false, `${f.id}: 일정 칸 낱말 "${part}"`);
      }
    }
  }
});
