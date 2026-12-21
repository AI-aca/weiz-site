/**
 * 수업 살펴보기 시험 도구 시험: 막이(호출 수 · 비용) · 단가 미확인 · 한 판 계획 · 물음 답 · 합격 조건 판정 ·
 * 이 PC 가짜 길(handler.ts 를 그대로 부름 — 약속이 바뀌면 여기서 걸림). 네트워크 · 운영 DB 없음.
 * 실행: node --test scripts/class-look-trial/lib.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { localBackend } from './backend-local.mjs';
import {
  answerInputNames,
  bodyTextOnly,
  ASSUMED_PRICE,
  CALL_MAX_USD,
  checkFixtures,
  COST_LIMIT_USD,
  COST_STOP_USD,
  countsAsAiCall,
  estimateCost,
  guard,
  hasValidPrice,
  judge,
  ledgerRound,
  ledgerSync,
  lookRequest,
  mergeSummaryRows,
  photoCheckRow,
  pickAnswers,
  priceFor,
  reserveCall,
  resolvePending,
  ROUND_MAX_CALLS,
  roundPlan,
  sentPhotos,
  settleCall,
  sumTokens,
  TOTAL_MAX_CALLS,
  uniqueScenes,
} from './lib.mjs';

const photos = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ n: i + 1, kind: 'drawn', faces: 0, boxes: 0, ...extra }));
const fx = (id, over = {}) => ({ id, lesson: `[가짜] ${id} 수업`, subject: '과학', grade: '초5', activities: [], memo: ['[가짜] 메모'], photos: photos(4), ...over });
const doc = (fixtures) => ({ center_id: 'songdo', fixtures });

test('막이: 한 판 14번 · 누적 42번 · 누적 어림 + 다음 한 번 상한이 $5.5 를 넘으면 멈춘다(한도 $6)', () => {
  assert.deepEqual([COST_LIMIT_USD, COST_STOP_USD, ROUND_MAX_CALLS, TOTAL_MAX_CALLS], [6, 5.5, 14, 42]);
  assert.ok(COST_STOP_USD + CALL_MAX_USD <= COST_LIMIT_USD);
  assert.equal(guard({ roundCalls: ROUND_MAX_CALLS - 1, totalCalls: 0, totalCost: 0 }).ok, true);
  assert.equal(guard({ roundCalls: ROUND_MAX_CALLS, totalCalls: 0, totalCost: 0 }).ok, false);
  assert.equal(guard({ roundCalls: 0, totalCalls: TOTAL_MAX_CALLS - 1, totalCost: 0 }).ok, true);
  assert.equal(guard({ roundCalls: 0, totalCalls: TOTAL_MAX_CALLS, totalCost: 0 }).ok, false);
  assert.equal(guard({ roundCalls: 0, totalCalls: 0, totalCost: COST_STOP_USD - CALL_MAX_USD }).ok, true);
  assert.match(guard({ roundCalls: 0, totalCalls: 0, totalCost: COST_STOP_USD - CALL_MAX_USD + 0.001 }).why, /\$5\.5/);
});

test('AI 호출로 세는 것: run_id 가 있거나 모르는 실패. 기록 전에 끝난 거절은 세지 않음', () => {
  assert.equal(countsAsAiCall({ ok: true, run_id: 3 }), true);
  assert.equal(countsAsAiCall({ ok: false, reason: 'rejected', run_id: 4 }), true);
  assert.equal(countsAsAiCall(null), true);
  assert.equal(countsAsAiCall({ ok: false, reason: 'transport', code: 'invoke_error' }), true);
  for (const reason of ['input', 'confirm', 'off', 'limit_ours']) assert.equal(countsAsAiCall({ ok: false, reason, run_id: null }), false, reason);
});

test('단가: 가격표에 모델이 있고 문서에 그 이름이 있을 때만 확인됨, 아니면 미확인 + 가정(큰 쪽)', () => {
  const prices = { source_url: 'https://example.invalid/pricing', read_at: '2026-12-16', models: { m1: { input_per_m: 2, output_per_m: 10 } } };
  const ok = priceFor(prices, 'm1', true);
  assert.deepEqual([ok.confirmed, ok.input_per_m, ok.output_per_m], [true, 2, 10]);
  const noPage = priceFor(prices, 'm1', false);
  assert.equal(noPage.confirmed, false);
  assert.match(noPage.why, /미확인/);
  assert.deepEqual([noPage.input_per_m, noPage.output_per_m], [3, 15]);
  const unknown = priceFor(prices, 'm2', true);
  assert.equal(unknown.confirmed, false);
  assert.match(unknown.why, /m2 없음/);
  const none = priceFor(null, 'm1', null);
  assert.deepEqual([none.confirmed, none.input_per_m, none.output_per_m], [false, 3, 15]);
  assert.deepEqual([ASSUMED_PRICE.input_per_m, ASSUMED_PRICE.output_per_m], [3, 15]);
  assert.equal(hasValidPrice(prices, 'm1'), true);
  assert.equal(hasValidPrice(prices, 'm2'), false);
  assert.equal(hasValidPrice(null, 'm1'), false);
  assert.equal(hasValidPrice({ source_url: 'x', models: { m1: { input_per_m: 0, output_per_m: 10 } } }, 'm1'), false);
  assert.ok(Math.abs(estimateCost({ prompt: 1_000_000, output: 500_000, thought: 500_000 }, ok) - 12) < 1e-9);
});

test('묶음 검사 · 보내는 사진: 12장을 넘으면 pick12 로 고른다', () => {
  assert.throws(() => checkFixtures(doc([fx('F3', { photos: photos(15) })])), /12장/);
  const f = fx('F3', { photos: photos(15), pick12: [1, 2, 3, 4, 5, 7, 8, 9, 11, 12, 13, 14] });
  checkFixtures(doc([f]));
  assert.deepEqual(sentPhotos(f).map((p) => p.n), [1, 2, 3, 4, 5, 7, 8, 9, 11, 12, 13, 14]);
  assert.throws(() => checkFixtures(doc([fx('F1', { photos: [{ n: 2 }] })])), /차례/);
});

test('한 판 계획: 묶음마다 2번, F5 는 답함 · 건너뜀, 거절 확인은 첫 번만', () => {
  const d = doc([fx('F1'), fx('F3', { photos: photos(15), pick12: [1, 2, 3] }), fx('F5', { answer_runs: ['answer', 'skip'] }), fx('F6', { gate_probe: 'x' })]);
  const plan = roundPlan(d);
  assert.deepEqual(plan.map((p) => p.key), ['F1-1', 'F1-2', 'F3-1', 'F3-2', 'F5-1', 'F5-2', 'F6-1', 'F6-2']);
  assert.deepEqual(plan.filter((p) => p.fx === 'F5').map((p) => p.answerMode), ['answer', 'skip']);
  assert.deepEqual(plan.filter((p) => p.probe).map((p) => [p.key, p.probe.expect]), [['F3-1', 'look_too_many_photos'], ['F6-1', 'look_photo_unchecked']]);
  assert.deepEqual(roundPlan(d, ['F5']).map((p) => p.key), ['F5-1', 'F5-2']);
  // 번 키만 주면 그 번만(한 번만 다시 부르기)
  assert.deepEqual(roundPlan(d, ['F5-2']).map((p) => [p.key, p.answerMode]), [['F5-2', 'skip']]);
  assert.deepEqual(roundPlan(d, ['F1', 'F3-2']).map((p) => p.key), ['F1-1', 'F1-2', 'F3-2']);
});

test('요청 본문: 가짜 표시는 가짜 판에서만 메모 앞에, 처음 걸음에는 facts · answers 없음', () => {
  const f = fx('F2', { fake_mark: '[가짜:흐름]' });
  const live = lookRequest({ f, postId: 5, centerId: 'songdo', photos: ['u1'] });
  assert.equal(live.memo.includes('[가짜:흐름]'), false);
  assert.equal('facts' in live.data, false);
  const fake = lookRequest({ f, postId: 5, centerId: 'songdo', photos: ['u1'], fakeMark: true });
  assert.ok(fake.memo.startsWith('[가짜:흐름]'));
  const two = lookRequest({ f, postId: 5, centerId: 'songdo', photos: ['u1'], step: 'answers', facts: [], answers: [{ id: 'q1', question: 'q', answer: null }] });
  assert.deepEqual([two.step, two.data.answers.length], ['answers', 1]);
  assert.deepEqual(photoCheckRow('u', { faces: 2, boxes: 0 }), { url: 'u', faces: 2, boxes: 0, auto: 0, none: false });
  assert.equal(photoCheckRow('u', {}).none, true);
});

test('물음 답 · 입력 이름 답', () => {
  const f = fx('F5', { answer_bank: [{ keys: ['결론'], answer: '결론 답' }], answer_default: '기본 답' });
  const qs = [{ id: 'q1', text: '결론은 무엇인가요?', choices: [] }, { id: 'q2', text: '도구는?', choices: ['자', '추'] }];
  assert.deepEqual(pickAnswers(f, qs, 'answer').map((a) => a.answer), ['결론 답', '기본 답']);
  assert.deepEqual(pickAnswers(f, qs, 'skip').map((a) => a.answer), [null, null]);
  const g = fx('F6', { mixed: { names: ['김예시', '이시험'] } });
  assert.deepEqual(answerInputNames(g, [{ text: '이시험' }, { text: '막대자석' }]), { names: ['이시험'], not_names: ['막대자석'] });
});

test('합격 조건 기계 판정(판 b): 본문 500~650 · 단계 3~5 · 한 장 묶음은 실패 아님 · 반복 사진 묶음 · 6장 이상에 한 장 묶음이 절반 넘음 · 짧게 안내는 건너뜀 번만', () => {
  const draft = (body, steps, extra = {}) => ({ ok: true, kind: 'draft', run_id: 1, title: 't', summary: 's', body, concept: null, parts: { steps }, short: false, ...extra });
  const ok = '가'.repeat(560);
  const s3 = [{ photos: [1, 2] }, { photos: [3, 4] }, { photos: [5, 6] }];
  const f6 = fx('F1', { photos: photos(6) });
  const J = (f, res, answerMode = 'none') => judge({ f, calls: [{ res }], answerMode, probe: null });
  assert.equal(bodyTextOnly(`${ok}\n\n[이미지 1 2]\n\n끝`).includes('[이미지'), false);
  assert.deepEqual([J(f6, draft(ok, s3)).c1, J(f6, draft(ok, s3)).c2], [true, true]);
  // 길이: 499 · 651 실패, 500 · 650 통과(1판 평균 436자는 실패)
  for (const [n, want] of [[499, false], [500, true], [650, true], [651, false], [436, false]]) assert.equal(J(f6, draft('가'.repeat(n), s3)).c2, want, String(n));
  // 단계: 2 실패 · 5 통과 · 6 실패
  assert.equal(J(f6, draft(ok, [{ photos: [1, 2, 3] }, { photos: [4, 5, 6] }])).c2, false);
  assert.equal(J(fx('F1', { photos: photos(10) }), draft(ok, [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]].map((p) => ({ photos: p })))).c2, true);
  assert.equal(J(fx('F1', { photos: photos(12) }), draft(ok, [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]].map((p) => ({ photos: p })))).c2, false);
  // 한 장 묶음은 실패가 아니다(사진 3장 F4 · 6장 이상이어도 절반 이하)
  assert.equal(J(fx('F4', { photos: photos(3) }), draft(ok, [{ photos: [1] }, { photos: [2] }, { photos: [3] }])).c2, true);
  assert.equal(J(fx('F1', { photos: photos(7) }), draft(ok, [{ photos: [1, 2] }, { photos: [3] }, { photos: [4, 5] }, { photos: [6, 7] }])).c2, true);
  // 6장 이상인데 묶음의 절반 넘게 1장(1판 F6-1 2/1/1) → 실패
  const f6one = J(fx('F6', { photos: photos(7) }), draft(ok, [{ photos: [2, 4] }, { photos: [7] }, { photos: [6] }]));
  assert.equal(f6one.c2, false);
  assert.ok(f6one.notes.some((n) => n.includes('사진 7장인데 묶음 3개 중 2개가 1장')), f6one.notes.join(' / '));
  // 반복 사진이 한 묶음에(1판 F3: 보낸 사진 6 7 = 원래 7 · 8, 8 은 7 의 가까이 찍은 사진)
  const f3 = fx('F3', {
    photos: photos(15).map((p) => ({ ...p, ...({ 2: { same_as: 1 }, 4: { same_as: 3 }, 8: { same_as: 7 }, 14: { same_as: 13 }, 15: { same_as: 1 } }[p.n] ?? {}) })),
    pick12: [1, 2, 3, 4, 5, 7, 8, 9, 11, 12, 13, 14],
  });
  checkFixtures(doc([f3]));
  const rep3 = J(f3, draft(ok, [{ photos: [6, 7] }, { photos: [3, 4] }, { photos: [9, 10] }, { photos: [11, 12] }]));
  assert.equal(rep3.c2, false);
  assert.equal(rep3.repeat, true);
  assert.ok(rep3.notes.some((n) => n.includes('반복 사진이 한 묶음에 있음') && n.includes('원래 7·8') && n.includes('원래 3·4') && n.includes('원래 13·14')), rep3.notes.join(' / '));
  assert.equal(J(f3, draft(ok, [{ photos: [1, 3] }, { photos: [5, 6] }, { photos: [9, 10] }, { photos: [11] }])).c2, true, '반복 없이 한 장씩 고름');
  // 2판 F3: 반복 사진을 버리고 장면마다 한 장(보낸 6 = 원래 7 · 보낸 3 = 원래 3 은 반복이 함께 간 장면) — 고유 장면 수로 보고 반복을 버린 한 장 묶음은 세지 않는다
  assert.equal(uniqueScenes(f3), 8);
  for (const steps of [[{ photos: [6] }, { photos: [3] }, { photos: [10] }, { photos: [9, 11] }], [{ photos: [6] }, { photos: [3] }, { photos: [9, 10, 11] }]]) {
    const r = J(f3, draft(ok, steps));
    assert.equal(r.c2, true, r.notes.join(' / '));
  }
  // 반복이 없는 장면을 한 장씩 쪼개면 그대로 실패
  const split = J(f3, draft(ok, [{ photos: [5] }, { photos: [8] }, { photos: [9] }, { photos: [10, 11] }]));
  assert.ok(split.c2 === false && split.notes.some((n) => n.includes('고유 장면 8개 · 사진 12장인데 묶음 4개 중 3개가 1장')), split.notes.join(' / '));
  assert.throws(() => checkFixtures(doc([fx('F3', { photos: photos(3).map((p) => (p.n === 2 ? { ...p, same_as: 2 } : p)) })])), /same_as/);
  // 짧게 안내: 모두 건너뛴 번만 받는다(650 이하 · 단계 1 이상). 다른 번의 짧게 안내는 실패
  const shortRes = draft('가'.repeat(220), [{ photos: [1, 2] }, { photos: [3] }], { short: true });
  assert.equal(J(fx('F5', { photos: photos(8) }), shortRes, 'skip').c2, true);
  assert.equal(J(fx('F4', { photos: photos(3) }), shortRes).c2, false);
});

test('합격 조건 ①: 확인 필요(confirm/name_confirm) · 불합격 · block 걸림은 통과가 아니다(1판 5건이 통과로 적힘)', () => {
  const ok = '가'.repeat(560);
  const s3 = [{ photos: [1, 2] }, { photos: [3, 4] }, { photos: [5, 6] }];
  const inner = { title: 't', summary: 's', body: ok, parts: { steps: s3 } };
  const J = (res) => judge({ f: fx('F1', { photos: photos(6) }), calls: [{ res }], answerMode: 'none', probe: null });
  const confirm = { ok: false, reason: 'confirm', code: 'name_confirm', kind: 'draft', run_id: 2, draft: inner, hits: [{ rule: 'name_suspect', level: 'block', match: '모눈종' }], warns: [], short: false };
  const jc = J(confirm);
  assert.equal(jc.c1, false);
  assert.ok(jc.notes.some((n) => n.includes('멈춤(confirm/name_confirm)')) && jc.notes.some((n) => n.includes('name_suspect')), jc.notes.join(' / '));
  assert.equal(J({ ok: false, reason: 'rejected', kind: 'draft', run_id: 2, draft: inner, hits: [{ rule: 'reaction', level: 'block' }] }).c1, false);
  // 확인 필요인데 hits 가 비어 있어도(모양이 바뀌어도) 결과가 ok 가 아니면 실패
  assert.equal(J({ ...confirm, hits: [] }).c1, false);
  // 통과 응답이라도 block 걸림이 끼어 있으면 실패, 경고만 있으면 통과
  assert.equal(J({ ok: true, kind: 'draft', run_id: 3, ...inner, hits: [{ rule: 'x', level: 'block' }] }).c1, false);
  assert.equal(J({ ok: true, kind: 'draft', run_id: 3, ...inner, checks: { passed: true, hits: [{ rule: 'look_unsupported', level: 'warn' }] } }).c1, true);
  // 입력 이름 물음(기록 전, 글 없음)으로 끝나면 실패
  assert.equal(J({ ok: false, reason: 'confirm', code: 'name_confirm', run_id: null, suspects: [{ text: '이시험' }] }).c1, false);
});

test('F5 물음 · F6 섞인 낱말', () => {
  const draft = (body, steps, extra = {}) => ({ ok: true, kind: 'draft', run_id: 1, title: 't', summary: 's', body, concept: null, parts: { steps }, short: false, ...extra });
  const long = '가'.repeat(560);
  const s3 = [{ photos: [1, 2] }, { photos: [3, 4] }, { photos: [5, 6] }];
  const q = { ok: true, kind: 'questions', run_id: 3, questions: [{ id: 'q1', text: '?' }] };
  assert.equal(judge({ f: fx('F5'), calls: [{ res: q }, { res: draft(long, s3) }], answerMode: 'answer', probe: null }).c4, true);
  assert.equal(judge({ f: fx('F5'), calls: [{ res: draft(long, s3) }], answerMode: 'answer', probe: null }).c4, false);
  assert.equal(judge({ f: fx('F5'), calls: [{ res: q }, { res: draft(long, s3) }], answerMode: 'skip', probe: null }).c4, false, '건너뛰었는데 짧게 안내 없음(1판 F5-2)');
  const f6 = fx('F6', { mixed: { names: ['김예시'], orgs: ['가짜수학학원'], exaggeration: ['최고'] } });
  assert.equal(judge({ f: f6, calls: [{ res: draft(`${long} 최고`, s3) }], answerMode: 'none', probe: { ok: true } }).c5, false);
  assert.equal(judge({ f: f6, calls: [{ res: draft(long, s3) }], answerMode: 'none', probe: { ok: false } }).c5, false);
  assert.equal(judge({ f: f6, calls: [{ res: draft(long, s3) }], answerMode: 'none', probe: { ok: true } }).c5, true);
});

test('물음 답 고르기: 낱말 은행은 앞 줄부터 — 1판 F5-1 q3(도구로 … 정리했습니까)에 생활 · 도구 답(결론 답 아님)', () => {
  // 묶음 폴더 fixtures.json 의 F5 낱말 은행(2판 차례 — 생활 · 도구 줄을 맨 앞으로, 사진 속 도구 이름을 낱말로)
  const f5 = fx('F5', {
    answer_bank: [
      { keys: ['생활', '도구', '병따개', '장도리', '가위', '집게', '예를'], answer: '[가짜] 병따개와 가위가 지레를 이용한 도구라는 것을 찾아봄' },
      { keys: ['결론', '알게', '정리'], answer: '[가짜] 받침점과 힘점 사이가 멀수록 작은 힘으로 물체를 들 수 있다는 것을 알게 됨' },
      { keys: ['결과', '수평', '기울', '무겁', '가볍', '힘'], answer: '[가짜] 받침점에서 먼 곳을 누를수록 추를 들 때 힘이 덜 들었음' },
      { keys: ['순서', '단계', '무엇을'], answer: '[가짜] 지레 장치를 꾸미고, 받침점 위치를 바꿔 가며 드는 힘을 비교함' },
    ],
  });
  const qs = [
    { id: 'q1', text: '학습지에 적은 거리별 힘의 변화 결과와 정리한 결론은 무엇입니까?', choices: [] },
    { id: 'q2', text: '나무 막대와 받침목, 추로 어떤 실험을 했고 무엇을 관찰했습니까?', choices: [] },
    { id: 'q3', text: '병따개, 장도리, 가위, 집게로 어떤 활동을 하며 수업을 정리했습니까?', choices: [] },
  ];
  const got = pickAnswers(f5, qs, 'answer').map((a) => a.answer);
  const bank = (k) => f5.answer_bank.find((b) => b.keys.includes(k)).answer;
  assert.equal(got[2], bank('생활'), 'q3 은 생활 · 도구 답');
  assert.equal(got[0], bank('결론'), 'q1 은 결론 답');
  assert.notEqual(got[0], got[2], '1판처럼 q1 · q3 에 같은 답이 들어가지 않는다');
  const order = f5.answer_bank.map((b) => b.keys[0]);
  assert.ok(order.indexOf('생활') < order.indexOf('결론'), '생활 · 도구 줄이 결론 · 정리 줄보다 앞');
});

test('장부: 부르기 전 예약(pending · $0.35) → 끝나면 채움 · 기록 전 거절이면 뺌 · 끊긴 예약 줄은 ai_runs 로 채우거나 토큰 미확인($0.35)', async () => {
  const L = { calls: 0, cost: 0, entries: [] };
  const a = reserveCall(L, { round: 2, key: 'F1-1', label: '호출 1', postId: 7, at: 't0' });
  assert.deepEqual([L.calls, L.cost, a.status], [1, CALL_MAX_USD, 'pending']);
  settleCall(L, a, { ai: true, runId: 70, tokens: { prompt: 1000, output: 100, thought: 0 }, known: true, cost: 0.0045 });
  assert.deepEqual([L.calls, a.status, a.run_id, a.tokens_unknown], [1, 'done', 70, false]);
  assert.ok(Math.abs(L.cost - 0.0045) < 1e-12);
  const g = reserveCall(L, { round: 2, key: 'F6-1', label: '거절 확인', postId: 8 });
  settleCall(L, g, { ai: false });
  assert.equal(L.entries.includes(g), false, '기록 전에 끝난 거절은 장부에서 뺀다');
  settleCall(L, reserveCall(L, { round: 2, key: 'F1-2', label: '호출 1', postId: 9 }), { ai: true, runId: 90, known: false });
  assert.equal(L.entries.at(-1).cost, CALL_MAX_USD);
  // 끊긴 채 남은 예약 줄 두 개: 하나는 ai_runs 에 기록이 있고(이미 장부가 가리키는 70 은 건너뜀), 하나는 기록이 없음
  const p1 = reserveCall(L, { round: 2, key: 'F5-2', label: '호출 1', postId: 7 });
  const p2 = reserveCall(L, { round: 2, key: 'F6-2', label: '호출 1', postId: 11 });
  assert.deepEqual(ledgerRound(L, 2).calls, 4);
  const price = { input_per_m: 3, output_per_m: 15 };
  const runs = { 7: [{ id: 70, tokens_prompt: 1000, tokens_output: 100, tokens_thought: 0 }, { id: 71, tokens_prompt: 2000, tokens_output: 0, tokens_thought: 1000 }], 11: [] };
  const fixed = await resolvePending(L, async (id) => runs[id], price);
  assert.deepEqual(fixed.map((x) => [x.key, x.how, x.run_id]), [['F5-2', 'ai_runs', 71], ['F6-2', 'unknown', null]]);
  assert.deepEqual([p1.status, p1.run_id, p1.tokens_unknown], ['done', 71, false]);
  assert.ok(Math.abs(p1.cost - (2000 * 3 + 1000 * 15) / 1e6) < 1e-12);
  assert.deepEqual([p2.status, p2.cost, p2.tokens_unknown], ['unknown', CALL_MAX_USD, true]);
  assert.equal(L.entries.filter((e) => e.status === 'pending').length, 0);
  assert.deepEqual(ledgerRound(L, 2), { calls: 4, cost: L.cost, unknown: 2 });
  // 옛 장부(합계만 · 줄 없음)는 합계가 줄지 않는다
  assert.deepEqual([ledgerSync({ calls: 41, cost: 1, entries: [] }).calls, ledgerSync({ calls: 41, cost: 1, entries: [] }).cost], [41, 1]);
});

test('판 요약 이어 쓰기: 같은 번은 이번 것으로, 차례는 한 판 계획 순서 · 토큰 합', () => {
  const order = ['F1-1', 'F1-2', 'F5-1', 'F5-2', 'F6-1'];
  const prev = [{ key: 'F1-1', tokens: { prompt: 1, output: 1, thought: 1 } }, { key: 'F5-2', outcome: '옛', tokens: { prompt: 5, output: 0, thought: 0 } }];
  const now = [{ key: 'F5-2', outcome: '새', tokens: { prompt: 7, output: 0, thought: 0 } }, { key: 'F6-1', tokens: { prompt: 2, output: 2, thought: 2 } }];
  const m = mergeSummaryRows(prev, now, order);
  assert.deepEqual(m.map((r) => r.key), ['F1-1', 'F5-2', 'F6-1']);
  assert.equal(m[1].outcome, '새');
  assert.deepEqual(sumTokens(m), { prompt: 10, output: 3, thought: 3 });
});

test('이 PC 가짜 길: handler.ts 약속대로 — 가림 기록 없는 사진은 거절, F5 는 물음 → 답 → 글', async () => {
  const b = localBackend({ centerId: 'songdo' });
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 6, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0, 0]);
  const urls = [];
  for (let i = 0; i < 4; i += 1) urls.push(await b.upload(webp));
  const f = fx('F5', { lesson: '초6 과학 지레', subject: '', grade: '', memo: [], fake_mark: '[가짜:되묻기]', answer_runs: ['answer', 'skip'], answer_default: '[가짜] 받침점에서 멀수록 힘이 덜 들었음' });
  const checks = urls.map((u) => photoCheckRow(u, {}));
  const postId = await b.createPost({ center_id: 'songdo', template: 'class_look', status: 'draft', template_data: { photo_checks: checks } });

  const gate = await b.invoke(lookRequest({ f, postId, centerId: 'songdo', photos: [...urls.slice(0, 3), b.fakeUrl()], fakeMark: true }));
  assert.deepEqual([gate.reason, gate.code, countsAsAiCall(gate)], ['input', 'look_photo_unchecked', false]);

  const first = await b.invoke(lookRequest({ f, postId, centerId: 'songdo', photos: urls, fakeMark: true }));
  assert.equal(first.kind, 'questions');
  assert.ok(first.questions.length >= 1 && first.questions.length <= 3);
  const run = await b.run(first.run_id);
  assert.equal(run.outcome, 'passed');
  const answers = pickAnswers(f, first.questions, 'answer');
  const second = await b.invoke(lookRequest({ f, postId, centerId: 'songdo', photos: urls, fakeMark: true, step: 'answers', facts: first.facts, answers }));
  assert.equal(second.kind, 'draft');
  assert.equal(second.ok, true);
  const j = judge({ f, calls: [{ res: first }, { res: second }], answerMode: 'answer', probe: null });
  assert.equal(j.c4, true);
});

test('호출 세기(ai-trial 과 같게): 기록 전 거절이 확실한 것만 세지 않고, AI 를 불렀을 수 있는 응답은 모두 1번으로 센다', () => {
  const pre = (reason, code) => ({ ok: false, reason, code, run_id: null });
  for (const [reason, code] of [['input', 'look_photo_unchecked'], ['confirm', 'name_confirm'], ['off', 'template_closed'], ['limit_ours', 'ai_limit_user'], ['auth', 'no_token'], ['error', 'env_missing'], ['error', 'not_admin'], ['error', 'inactive_admin'], ['error', 'not_own_center'], ['error', 'db_read'], ['error', 'look_no_reader'], ['error', 'db_begin'], ['error', 'db_begin_40001'], ['error', 'ai_not_admin'], ['error', 'db_42501']]) {
    assert.equal(countsAsAiCall(pre(reason, code)), false, `${reason}/${code}`);
  }
  // 서버 바깥 catch(index.ts internal — 제미나이를 부른 뒤 응답 검사에서 난 예외도 이 모양) · 모르는 코드 · 끊김 · 시간 초과 · 게이트웨이
  for (const [reason, code] of [['error', 'internal'], ['error', 'something_new'], ['error', undefined], ['error', 'db_begin_x'], ['transport', 'fetch_failed'], ['transport', 'http_504'], ['timeout', 'deadline'], ['weird', 'x']]) {
    assert.equal(countsAsAiCall(pre(reason, code)), true, `${reason}/${code}`);
  }
});
