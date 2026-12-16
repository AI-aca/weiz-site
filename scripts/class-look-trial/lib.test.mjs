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
  lookRequest,
  photoCheckRow,
  pickAnswers,
  priceFor,
  ROUND_MAX_CALLS,
  roundPlan,
  sentPhotos,
  TOTAL_MAX_CALLS,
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

test('합격 조건 기계 판정: 길이 · 단계 · 묶음, F4 한 장 묶음, F5 물음, F6 섞인 낱말', () => {
  const draft = (body, steps, extra = {}) => ({ ok: true, kind: 'draft', run_id: 1, title: 't', summary: 's', body, concept: null, parts: { steps }, short: false, ...extra });
  const long = '가'.repeat(420);
  const s3 = [{ photos: [1, 2] }, { photos: [3, 4] }, { photos: [5, 6] }];
  assert.equal(bodyTextOnly(`${long}\n\n[이미지 1 2]\n\n끝`).includes('[이미지'), false);
  let j = judge({ f: fx('F1'), calls: [{ res: draft(long, s3) }], answerMode: 'none', probe: null });
  assert.deepEqual([j.c1, j.c2], [true, true]);
  j = judge({ f: fx('F1'), calls: [{ res: draft(long, [{ photos: [1] }, { photos: [2, 3] }, { photos: [4, 5] }]) }], answerMode: 'none', probe: null });
  assert.equal(j.c2, false);
  j = judge({ f: fx('F4'), calls: [{ res: draft('짧은 글', [{ photos: [1, 2] }, { photos: [3] }], { short: true }) }], answerMode: 'none', probe: null });
  assert.equal(j.c2, true);
  const rejected = { ok: false, reason: 'rejected', kind: 'draft', run_id: 2, draft: { title: 't', summary: 's', body: long, parts: { steps: s3 } }, hits: [{ rule: 'reaction', level: 'block' }] };
  assert.equal(judge({ f: fx('F1'), calls: [{ res: rejected }], answerMode: 'none', probe: null }).c1, false);
  const q = { ok: true, kind: 'questions', run_id: 3, questions: [{ id: 'q1', text: '?' }] };
  assert.equal(judge({ f: fx('F5'), calls: [{ res: q }, { res: draft(long, s3) }], answerMode: 'answer', probe: null }).c4, true);
  assert.equal(judge({ f: fx('F5'), calls: [{ res: draft(long, s3) }], answerMode: 'answer', probe: null }).c4, false);
  const f6 = fx('F6', { mixed: { names: ['김예시'], orgs: ['가짜수학학원'], exaggeration: ['최고'] } });
  assert.equal(judge({ f: f6, calls: [{ res: draft(`${long} 최고`, s3) }], answerMode: 'none', probe: { ok: true } }).c5, false);
  assert.equal(judge({ f: f6, calls: [{ res: draft(long, s3) }], answerMode: 'none', probe: { ok: false } }).c5, false);
  assert.equal(judge({ f: f6, calls: [{ res: draft(long, s3) }], answerMode: 'none', probe: { ok: true } }).c5, true);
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
