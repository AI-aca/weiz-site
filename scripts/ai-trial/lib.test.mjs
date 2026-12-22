/**
 * 설명회 · 행사 · 학습노트 시험 도구의 순수 부분 시험: 묶음 · 막이 · 요청 본문 · 응답 읽기 · 판정.
 * 네트워크 · 운영 DB · 실제 AI 없음. 실행: node --test scripts/ai-trial/lib.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRequest } from '../../supabase/functions/ai-write/request.ts';
import { checkFixtures, FIXTURES } from './fixtures.mjs';
import { buildRequest, CALL_MAX_USD, callsArg, CASE_MAX_CALLS, caseMaxFor, NL_CASE_MAX_CALLS, nlAnswersBody, planCalls, COST_STOP_USD, costArg, countsAsAiCall, DEFAULT_LIMITS, draftOf, guard, judge, limitsFor, ROUND_MAX_CALLS, roundPlan, TOTAL_MAX_CALLS } from './lib.mjs';

const ok0 = { roundCalls: 0, caseCalls: 0, totalCalls: 0, totalCost: 0 };

const fx = (id) => FIXTURES.find((f) => f.id === id);
const PHOTO = 'https://x.supabase.co/storage/v1/object/public/media/songdo/posts/2026/00000000-0000-4000-8000-000000000000.webp';

test('고정 묶음: 12-21 판(설명회 2 + 학습노트 2) · 12-22 판(일반 공지 2 + 이모저모 2 + 학습노트 그대로) · 소식지 2(가짜 판), 묶음 검사 통과', () => {
  checkFixtures();
  assert.deepEqual(FIXTURES.map((f) => f.id), ['E1', 'E2', 'N1', 'N2', 'G1', 'G2', 'M1', 'M2', 'L1', 'L2']);
  assert.deepEqual(FIXTURES.map((f) => f.template), ['event_notice', 'event_notice', 'study_note', 'study_note', 'general_notice', 'general_notice', 'center_misc', 'center_misc', 'newsletter', 'newsletter']);
  const [e1, e2, n1, n2] = FIXTURES;
  assert.ok(e1.topics.length >= 3 && e1.memo.length >= 3, 'E1 은 정보가 넉넉한 메모');
  assert.ok(e2.topics.length === 0 && e2.memo.length === 1, 'E2 는 정보가 적은 메모');
  assert.notEqual(n1.subject, n2.subject);
  for (const n of [n1, n2]) assert.ok(n.strength && n.memo.length === 0, '학습노트는 사진 + 좋은 점 한 줄');
  assert.ok(fx('G1').memo.length >= 4 && fx('G2').memo.length === 1, 'G1 정보 넉넉 · G2 메모 한 줄');
  assert.ok(fx('M1').scene.kind === 'board' && fx('M1').memo.length === 0, 'M1 사진 1장 + 한 줄');
  assert.ok(fx('M2').scene.kind === 'shelf' && fx('M2').memo.length >= 2, 'M2 메모 중심(사진은 틀이 받는 가장 적은 1장)');
  // 번호 머리글은 틀과 맞아야 한다
  assert.throws(() => checkFixtures([{ ...fx('G1'), id: 'M9' }]), /머리글/);
  assert.throws(() => checkFixtures([{ ...fx('G2'), memo: [''] }]), /general_no_memo/);
  assert.throws(() => checkFixtures([{ ...fx('M1'), line: '가'.repeat(61) }]), /line 1~60자/);
});

test('센터 이모저모는 사진을 꼭 받는다(서버 misc_no_photos) — 그래서 M2 도 사진 1장을 싣는다 · 일반 공지는 메모만(data {})', () => {
  const none = buildRequest({ f: fx('M2'), centerId: 'songdo', postId: 1, photos: [] });
  assert.deepEqual(parseRequest(none), { ok: false, code: 'misc_no_photos' });
  const m2 = buildRequest({ f: fx('M2'), centerId: 'songdo', postId: 1, photos: [PHOTO] });
  assert.equal(parseRequest(m2).ok, true);
  assert.deepEqual([m2.step, m2.data.line, m2.memo.split('\n').length], ['first', fx('M2').line, fx('M2').memo.length]);
  const g2 = buildRequest({ f: fx('G2'), centerId: 'songdo', postId: 1 });
  assert.deepEqual(g2.data, {});
  assert.equal(g2.memo, fx('G2').memo[0]);
});

test('일반 공지 · 이모저모 묶음: 보내는 글에 숫자 · 학년이 없고, 글 맨 위 상자 값(날짜 · 대상)은 AI 로 가지 않는다', () => {
  for (const f of FIXTURES.filter((x) => x.template === 'general_notice' || x.template === 'center_misc')) {
    const body = buildRequest({ f, centerId: 'songdo', postId: 1, photos: [PHOTO] });
    const sent = `${body.memo}\n${body.data.line ?? ''}`;
    assert.equal(/\d/.test(sent), false, `${f.id}: 숫자 · 학년`);
    assert.equal(JSON.stringify(body).includes('2027'), false, `${f.id}: 날짜`);
    if (f.facts?.target) assert.equal(sent.includes(f.facts.target.replace('[가짜] ', '')), false, `${f.id}: 대상`);
    assert.equal(body.screen_masked, undefined, `${f.id}: 가릴 것이 없어야 함`);
  }
});

test('소식지 묶음: L1 자료 넉넉(일정 4 · 카드 2 · 자료 글 4줄) · L2 자료 적음(일정 2줄만), 요청은 서버가 받는 모양 · 자료 없음은 묶음 검사가 멈춤', () => {
  const l1 = fx('L1');
  const l2 = fx('L2');
  assert.ok(l1.nl.events.length >= 4 && l1.nl.cards.length === 2 && l1.source.length >= 4, 'L1 자료 넉넉');
  assert.ok(l2.nl.events.length === 2 && l2.nl.cards.length === 0 && l2.source.length === 0 && l2.memo.length === 0, 'L2 자료 적음');
  for (const f of [l1, l2]) {
    const body = buildRequest({ f, centerId: 'songdo', postId: 1 });
    const parsed = parseRequest(body);
    assert.equal(parsed.ok, true, `${f.id}: ${JSON.stringify(parsed)}`);
    assert.deepEqual([body.template, body.step, body.data.month], ['newsletter', 'first', '2027-02']);
    assert.equal(body.screen_masked, undefined, `${f.id}: 가릴 것이 없어야 함`);
  }
  assert.equal(buildRequest({ f: l1, centerId: 'songdo', postId: 1 }).data.source.split('\n').length, 4);
  assert.ok(buildRequest({ f: l2, centerId: 'songdo', postId: 1, fakeMark: true }).memo.includes('[가짜:되묻기]'));
  assert.throws(() => checkFixtures([{ ...l2, nl: { ...l2.nl, events: [] } }]), /nl_no_material/);
  assert.throws(() => checkFixtures([{ ...l1, nl: { ...l1.nl, month: '2027-2' } }]), /nl\.month/);
  // 응답 읽기: 머리말 = 본문, 카드마다 제목 · 설명
  const ok = { ok: true, kind: 'draft', intro: '머리말', body: '머리말', news: [{ card: 1, title: '진단 평가', desc: '설명' }], checks: { passed: true, hits: [] } };
  assert.deepEqual(draftOf(ok), { title: '', summary: '', body: '머리말', news: ok.news, cover_index: null });
  assert.equal(draftOf({ ok: false, reason: 'rejected', draft: { intro: '머리', news: [], body: '머리' } }).body, '머리');
  assert.equal(judge(ok).passed, true);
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

test('소식지 한 건 2번(답 걸음) · 판 계획 호출 수 · 답 걸음 본문(묶음 답은 가린 뒤, 없으면 null)', () => {
  assert.equal(NL_CASE_MAX_CALLS, 2);
  assert.equal(caseMaxFor('newsletter'), 2);
  assert.equal(caseMaxFor('general_notice'), 1);
  assert.equal(planCalls(roundPlan(FIXTURES, ['G1', 'L1', 'L2'])), 5);
  const ok0 = { roundCalls: 1, totalCalls: 1, totalCost: 0 };
  assert.equal(guard({ ...ok0, caseCalls: 1, caseMax: 2 }).ok, true, '소식지 두 번째 호출');
  assert.match(guard({ ...ok0, caseCalls: 2, caseMax: 2 }).why, /한 건 2번 상한/);
  const f = { ...fx('L1'), answers: ['설 연휴 보충은 반마다 따로 알립니다', '', '문의는 010-1234-5678 로'] };
  const first = buildRequest({ f, centerId: 'songdo', postId: 7 });
  const qs = [{ id: 'q1', text: '보충 수업은?' }, { id: 'q2', text: '간담회 장소는?' }, { id: 'q3', text: '문의 방법은?' }, { id: 'q4', text: '넘침' }];
  const b = nlAnswersBody(first, qs, f);
  assert.equal(b.step, 'answers');
  assert.deepEqual(b.data.events, first.data.events, '같은 자료');
  assert.deepEqual(b.data.answers.map((a) => a.id), ['q1', 'q2', 'q3'], '물음은 3개까지');
  assert.equal(b.data.answers[1].answer, null, '빈 답은 건너뜀');
  assert.equal(b.data.answers[2].answer.includes('1234'), false, '전화번호는 가린다');
  assert.ok(b.screen_masked >= 1);
  assert.equal(first.step, 'first', '첫 걸음 본문은 바꾸지 않는다');
  assert.ok(nlAnswersBody(first, qs.slice(0, 1), fx('L2')).data.answers.every((a) => a.answer === null));
});

test('막이: 한 건 두 번째 호출(되묻기 뒤 건너뛰기)은 그 건만 멈춘다', () => {
  const g = guard({ ...ok0, roundCalls: 1, totalCalls: 1, caseCalls: 1 });
  assert.deepEqual([g.ok, g.scope], [false, 'case']);
  assert.match(g.why, /건너뛰고 짧게/);
});

test('요청 본문: 서버 요청 검사(parseRequest)를 그대로 통과한다', () => {
  for (const f of FIXTURES) {
    const photos = f.template === 'study_note' || f.template === 'center_misc' ? [PHOTO] : [];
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

test('한 판 계획: --only 없으면 묶음 전부 · --only 는 고른 건만 그 차례대로 · 없는 번호 · 같은 번호 두 번은 멈춤', () => {
  assert.deepEqual(roundPlan(FIXTURES).map((p) => p.key), ['E1', 'E2', 'N1', 'N2', 'G1', 'G2', 'M1', 'M2', 'L1', 'L2']);
  assert.deepEqual(roundPlan(FIXTURES, ['N2']).map((p) => p.key), ['N2']);
  assert.deepEqual(roundPlan(FIXTURES, ['G1', 'G2', 'M1', 'M2', 'N1', 'N2']).map((p) => p.key), ['G1', 'G2', 'M1', 'M2', 'N1', 'N2']);
  assert.throws(() => roundPlan(FIXTURES, ['G1', 'X9']), /없는 건: X9/);
  assert.throws(() => roundPlan(FIXTURES, ['G1', 'G1']), /두 번/);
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

// ── 12-22 판 인자(--max-calls · --total-max · --cost-stop) — 기본값은 12-21 판 그대로 ──

test('상한 묶기: 한 판 = min(고른 건 수, --max-calls 또는 4) · 누적 기본 4 · 비용 멈춤 기본 $1.5', () => {
  assert.deepEqual(DEFAULT_LIMITS, { round: 4, total: 4, cost: 1.5 });
  assert.deepEqual(limitsFor({ selected: 6 }), { round: 4, total: 4, cost: 1.5 }, '인자 없으면 기본값');
  assert.deepEqual(limitsFor({ selected: 2 }), { round: 2, total: 4, cost: 1.5 }, '고른 건이 적으면 그 수');
  assert.equal(limitsFor({ selected: 6, maxCalls: 6 }).round, 6);
  assert.equal(limitsFor({ selected: 6, maxCalls: 3 }).round, 3, '--max-calls 가 작으면 그 값');
  assert.equal(limitsFor({ selected: 2, maxCalls: 6 }).round, 2, '고른 건 수가 작으면 그 수(--max-calls 를 넘겨도)');
  assert.deepEqual(limitsFor({ selected: 6, maxCalls: 6, totalMax: 6, costStop: 2 }), { round: 6, total: 6, cost: 2 });
});

test('막이(새 상한): 한 판 3 · 누적 5 · 비용 $2 에서 그 값에 맞춰 멈춘다', () => {
  const lim = { round: 3, total: 5, cost: 2 };
  assert.equal(guard({ ...ok0, roundCalls: 2, totalCalls: 4 }, lim).ok, true);
  assert.match(guard({ ...ok0, roundCalls: 3, totalCalls: 3 }, lim).why, /한 판 3번 상한/);
  assert.match(guard({ ...ok0, roundCalls: 1, totalCalls: 5 }, lim).why, /누적 5번 상한/);
  assert.equal(guard({ ...ok0, totalCost: 1.6 }, lim).ok, true, '$1.6 + $0.35 ≤ $2');
  assert.match(guard({ ...ok0, totalCost: 1.66 }, lim).why, /> \$2 — 멈춤/);
  // 기본(인자 없음)은 12-21 판 값
  assert.match(guard({ ...ok0, roundCalls: 4, totalCalls: 4 }).why, /한 판 4번/);
});

test('인자 값 검사: 호출 수 1~12 정수 · 비용 0 초과 $5 이하', () => {
  assert.equal(callsArg('--max-calls', '6'), 6);
  for (const bad of ['0', '13', '-1', '2.5', 'six', '', undefined]) assert.throws(() => callsArg('--max-calls', bad), /1~12 정수/, String(bad));
  assert.equal(costArg('--cost-stop', '2'), 2);
  assert.equal(costArg('--cost-stop', '1.75'), 1.75);
  for (const bad of ['0', '5.01', '-1', 'x', '', '1e1']) assert.throws(() => costArg('--cost-stop', bad), /0 초과 5 이하/, String(bad));
});
