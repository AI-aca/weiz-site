/**
 * AI 문장 만들기 호출부(../ai-write.ts) 순수 함수 시험 — 서버 · 키 · 브라우저 없이 돈다.
 * 요청 모양(사실 값을 보내지 않음 · 가리기) · 응답 읽기(계획서 1-B 의 성공 · 불합격 · 실패, HTTP 오류 본문) · 실패 문구(1-F) · 원본 기록 모양.
 * 실행: node --test src/lib/admin/__tests__/ai-write.test.ts (editor.test.ts 가 함께 불러 CI 단위 시험에서도 돈다)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_TEMPLATES,
  AI_TEXT,
  FAIL_TEXT,
  POST_LIMIT_TEXT,
  aiData,
  aiTemplate,
  answerOf,
  applyAnswers,
  buildRequest,
  callAiWrite,
  canRetry,
  failText,
  hitLine,
  inputLines,
  leftLine,
  leftoverHits,
  noAnswers,
  openAsks,
  ownerHint,
  plainWhy,
  readAiOutput,
  readResponse,
  runIdsText,
  savedDraft,
  savedHits,
  setAnswer,
  sourcesRow,
  squash,
  toneGuard,
  type AiUsed,
  type NameAnswers,
} from '../ai-write.ts';
import { publishCheck, verdict } from '../publish-check.ts';
import { toneGuard as serverToneGuard } from '../../../../supabase/functions/ai-write/handler.ts';

const CLASSES = {
  classes: [
    { name: '[가짜] 반 A', subject: '수학', grade: '초5', days: ['월', '수'], start_time: '16:00', end_time: '17:30', start_date: '2027-06-07', desc: '[가짜] 사고력 문제 풀이' },
    { name: '[가짜] 반 B', subject: '과학', grade: '중1', days: ['토'], start_time: '10:00', end_time: '', start_date: '', desc: '' },
  ],
};

test('AI 를 붙인 틀은 학급개설안내 · 설명회·간담회·행사(관리자 점검 1220 (가) 2) · 통합 입시정보(입시정보 계획서 1-I W-E) · 수업 살펴보기(화면 P5) · 학습노트 및 우수일기(관리자 점검 1220 (가) 1) · 일반 공지(원장님 요구 2026-12-16)', () => {
  assert.deepEqual([...AI_TEMPLATES], ['class_open', 'event_notice', 'admission_info', 'class_look', 'study_note', 'general_notice']);
  assert.equal(aiTemplate('class_open'), true);
  assert.equal(aiTemplate('event_notice'), true);
  assert.equal(aiTemplate('study_note'), true);
  assert.equal(aiTemplate('general_notice'), true);
  assert.equal(aiTemplate('result_news'), false);
  assert.equal(aiTemplate(null), false);
});

test('보내는 자료: 학급개설안내는 과목 · 한 줄 설명만(반 이름 · 학년 · 요일 · 시간 · 개강일 없음)', () => {
  const { data } = aiData('class_open', CLASSES);
  assert.deepEqual(data, { classes: [{ subject: '수학', desc: '[가짜] 사고력 문제 풀이' }, { subject: '과학', desc: '' }] });
  const text = JSON.stringify(data);
  for (const fact of ['반 A', '초5', '중1', '16:00', '17:30', '2027-06-07', '월', '토']) assert.ok(!text.includes(fact), `사실 값 ${fact} 를 보냄`);
});

test('보내는 자료: 과목이 빈 반은 보내지 않는다(한 줄 설명만 있어도)', () => {
  const { data, masked } = aiData('class_open', { classes: [{ subject: '', desc: '[가짜] 설명만 있는 반 010-1234-5678' }, { subject: '  ', desc: '' }, { subject: '영어', desc: '' }] });
  assert.deepEqual(data, { classes: [{ subject: '영어', desc: '' }] });
  assert.equal(masked, 0, '보내지 않는 반의 글자는 가린 곳 수에 넣지 않음');
});

test('보내는 자료: 설명회·간담회는 종류 · 다루는 내용만(빈 줄 뺌)', () => {
  const { data } = aiData('event_notice', { topics: ['[가짜] 과정 소개', '  ', '[가짜] 질의응답'] }, 'briefing');
  assert.deepEqual(data, { kind: 'briefing', topics: ['[가짜] 과정 소개', '[가짜] 질의응답'] });
});

test('요청: 설명회·간담회·행사(관리자 점검 1220 (가) 2)는 종류 · 다루는 내용 · 더 전할 말만 — 일시 · 장소 · 대상 · 정원 · 제목은 틀 자료에 섞여 있어도 보내지 않는다', () => {
  const { request } = buildRequest({
    template: 'event_notice',
    center_id: 'songdo',
    post_id: null,
    templateData: { topics: ['[가짜] 겨울방학 과정 소개'], event: { at: '2027-01-16T10:30', location: '[가짜] 3층 강의실', target: '학부모', capacity: '30' } },
    eventKind: 'briefing',
    memo: '[가짜] 주차는 건물 뒤편',
  });
  assert.deepEqual(request, { template: 'event_notice', center_id: 'songdo', post_id: null, data: { kind: 'briefing', topics: ['[가짜] 겨울방학 과정 소개'] }, memo: '[가짜] 주차는 건물 뒤편' });
  const sent = JSON.stringify(request);
  for (const v of ['2027-01-16', '10:30', '3층 강의실', '학부모', '30']) assert.ok(!sent.includes(v), v);
});

test('요청: 메모 · 한 줄 설명 · 고칠 점은 가린 뒤 보낸다(전화 · 학생 이름), 가린 곳 수와 이름 후보', () => {
  const { request, masked, names } = buildRequest({
    template: 'class_open',
    center_id: 'songdo',
    post_id: null,
    templateData: { classes: [{ subject: '수학', desc: '문의 010-1234-5678' }] },
    memo: '김가짜 학생 어머님 요청으로 안내합니다.',
    again: '',
  });
  assert.equal(request.template, 'class_open');
  assert.equal(request.center_id, 'songdo');
  assert.equal(request.post_id, null);
  assert.ok(!JSON.stringify(request).includes('010-1234-5678'), '전화번호를 보냄');
  assert.ok(!request.memo.includes('김가짜'), '학생 이름을 보냄');
  assert.ok(request.memo.includes('[학생]'));
  assert.equal(masked, 2);
  assert.ok(names.includes('김가짜'));
  assert.equal('again_reason' in request, false, '빈 고칠 점은 보내지 않음');
  assert.equal(request.screen_masked, 2, '화면이 먼저 가린 수를 서버에 알림(ai_runs.masked_count)');
});

test('요청: 가린 곳이 없으면 screen_masked 를 보내지 않는다', () => {
  const { request, masked } = buildRequest({ template: 'class_open', center_id: 'songdo', post_id: null, templateData: CLASSES, memo: '[가짜] 메모' });
  assert.equal(masked, 0);
  assert.equal('screen_masked' in request, false);
});

test('걸린 곳 이유: 화면 글에 "원칙 1:" 같은 내부 용어를 넣지 않는다(새 응답 · 옛 응답 · 옛 기록)', () => {
  assert.equal(plainWhy('원칙 1: AI 문장에는 요일 · 때를 쓰지 않습니다.'), 'AI 문장에는 요일 · 때를 쓰지 않습니다.');
  assert.equal(plainWhy('원칙 12 ： 가짜 이유'), '가짜 이유');
  assert.equal(plainWhy('AI 문장에는 숫자를 쓰지 않습니다.'), 'AI 문장에는 숫자를 쓰지 않습니다.');
  const old = { rule: 'day_time', field: 'body' as const, sentence: '가짜 문장', match: '토요일', why: '원칙 1: AI 문장에는 요일 · 때를 쓰지 않습니다.' };
  assert.ok(!hitLine(old).includes('원칙'), hitLine(old));
  assert.ok(!leftLine({ rule: 'day_time', field: 'body', sentence: '가짜 문장', match: '토요일', label: '본문 · 요일 · 때: "토요일" — 원칙 1: AI 문장에는 요일 · 때를 쓰지 않습니다.' }).includes('원칙'));
  const r = readResponse({ ...OK, body: '가짜 안내입니다. 토요일 오전에 시작합니다.' });
  assert.equal(r.kind, 'rejected');
  for (const x of r.kind === 'rejected' ? r.hits : []) assert.ok(!hitLine(x).includes('원칙'), hitLine(x));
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
  assert.equal(FAIL_TEXT.off, '지금은 AI 글 만들기를 쓸 수 없습니다. 아래에서 직접 써 주세요.');
  assert.equal(FAIL_TEXT.limit_ours, '오늘 만들기 횟수를 다 썼습니다. 밤 12시가 지나면 다시 쓸 수 있습니다. 지금은 직접 써 주세요.');
  assert.equal(FAIL_TEXT.timeout, '응답이 늦어 멈췄습니다. 다시 누르거나 직접 써 주세요.');
  assert.equal(canRetry('off'), false);
  assert.equal(canRetry('limit_ours'), false);
  assert.equal(canRetry('timeout'), true);
  assert.equal(canRetry('auth'), false);
  assert.equal(FAIL_TEXT.auth, '로그인이 만료되었습니다. 다시 로그인해 주세요.');
});

test('실패 안내는 실패 칸 제목("글을 만들지 못했습니다")을 되풀이하지 않고 까닭부터 — 끊김 · 그 밖의 오류(error)도(방문자 점검 1220 나-1)', () => {
  const reasons = ['off', 'key', 'billing', 'limit_ours', 'limit_google', 'timeout', 'blocked', 'input', 'auth', 'error'] as const;
  for (const reason of reasons) {
    const text = failText({ reason });
    assert.ok(!text.includes(AI_TEXT.failTitle), `${reason}: "${text}" 가 제목을 되풀이`);
  }
  assert.ok(!POST_LIMIT_TEXT.includes(AI_TEXT.failTitle));
  assert.equal(FAIL_TEXT.error, '연결이 끊겼거나 서버 오류로 멈췄습니다. 다시 누르거나 직접 써 주세요.');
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

test('응답: HTTP 401 은 본문 모양과 관계없이 auth(게이트웨이 Invalid JWT · 빈 본문 · 다른 reason)', () => {
  for (const body of [{ code: 401, message: 'Invalid JWT' }, null, { ok: false, reason: 'error', message: 'x' }, { ok: true, title: 't', body: 'b' }, 'text']) {
    const r = readResponse(body, 401);
    assert.equal(r.kind === 'failed' && r.reason, 'auth', JSON.stringify(body));
  }
  const gw = readResponse({ code: 401, message: 'Invalid JWT' }, 401);
  assert.equal(gw.kind === 'failed' && gw.code, undefined, '숫자 code 는 버림');
  assert.equal(gw.kind === 'failed' && gw.message, 'Invalid JWT');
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
  const row = sourcesRow(501, request, { run_id: 12, run_ids: [11, 12], title: 't', summary: 's', body: 'b', passed: true, hits: [] });
  assert.equal(row.post_id, 501);
  assert.deepEqual(row.input, { template: 'class_open', data: request.data });
  assert.equal(row.memo, '[가짜] 메모');
  assert.deepEqual(readAiOutput(row.ai_output), { run_id: 12, run_ids: [11, 12], title: 't', summary: 's', body: 'b', passed: true, hits: [] });
  assert.deepEqual(readAiOutput({ title: 't', body: 'b', passed: false }), { run_id: null, run_ids: [], title: 't', summary: '', body: 'b', passed: false, hits: [] }, '걸린 곳 칸이 없는 옛 기록');
  assert.equal(runIdsText([11, null]), '기록 번호 11 · 없음');
  assert.equal(readAiOutput({ title: 1 }), null);
  assert.deepEqual(inputLines(row.input), [{ label: 'AI 에 보낸 반 자료', value: '수학 · [가짜] 사고력 문제 풀이\n과학' }]);
  assert.equal(inputLines({ 아무: 1 }), null);
});

test('원본 기록: 새로 고침으로 메모를 잃으면 memo_lost 를 남기고 확인 화면이 다시 읽는다(없으면 칸 없음)', () => {
  const { request } = buildRequest({ template: 'class_open', center_id: 'songdo', post_id: null, templateData: CLASSES, memo: '' });
  const used: AiUsed = { run_id: 12, run_ids: [12], title: 't', summary: 's', body: 'b', passed: true, hits: [] };
  const lost = sourcesRow(501, request, { ...used, memo_lost: true });
  assert.equal(lost.memo, null);
  assert.equal((lost.ai_output as { memo_lost?: boolean }).memo_lost, true);
  assert.equal(readAiOutput(lost.ai_output)?.memo_lost, true);
  const kept = sourcesRow(501, request, used);
  assert.equal('memo_lost' in (kept.ai_output as object), false);
  assert.equal(readAiOutput(kept.ai_output)?.memo_lost, undefined);
});

// ── 걸린 문장 남음 검사(ai-sources.ts leftoverHits, 총괄 결정 2026-12-08) ──
const BAD_BODY = '가짜 안내 문장입니다. 토요일 오전에 시작합니다.\n\n가짜 이어지는 문단입니다.';
const badUsed = (): AiUsed => {
  const r = readResponse({ ...OK, body: BAD_BODY });
  assert.equal(r.kind, 'rejected');
  const hits = r.kind === 'rejected' ? r.hits : [];
  return { run_id: 11, run_ids: [11], title: OK.title, summary: OK.summary, body: BAD_BODY, passed: false, hits: savedHits(hits) };
};

test('걸린 곳 기록: 화면에 보일 줄(label)을 저장할 때 붙인다 — 확인 화면은 규칙 이름표 없이 그대로 보인다', () => {
  const used = badUsed();
  const day = used.hits.find((x) => x.rule === 'day_time');
  assert.ok(day, '요일 걸림');
  assert.equal(day.field, 'body');
  assert.match(day.label, /^본문 · .+: "토요일" — /);
  assert.ok(day.sentence.includes('토요일'));
  const back = readAiOutput(sourcesRow(501, buildRequest({ template: 'class_open', center_id: 'songdo', post_id: null, templateData: CLASSES, memo: '' }).request, used).ai_output);
  assert.deepEqual(back?.hits, used.hits);
});

test('남음 검사: 초안 그대로면 남음, 그 문장을 고치거나 지우면 없음', () => {
  const used = badUsed();
  const now = { title: used.title, summary: used.summary, body: used.body };
  assert.ok(leftoverHits(used, now).length >= 1, '그대로');
  assert.equal(leftoverHits(used, { ...now, body: '가짜 안내 문장입니다. 주말 오전에 시작합니다.\n\n가짜 이어지는 문단입니다.' }).length, 0, '걸린 낱말을 고침');
  assert.equal(leftoverHits(used, { ...now, body: '가짜 안내 문장입니다.\n\n가짜 이어지는 문단입니다.' }).length, 0, '문장을 지움');
  assert.equal(leftoverHits(used, { ...now, body: '토요일 오전에 시작합니다' }).length >= 1, true, '다른 문장을 지우고 마침표만 지워도 남음');
});

test('남음 검사: 띄어쓰기 · 줄바꿈 · 보이지 않는 글자만 바꿔서는 빠져나갈 수 없다', () => {
  const used = badUsed();
  const now = { title: used.title, summary: used.summary, body: used.body };
  const zw = String.fromCharCode(0x200b);
  const nb = String.fromCharCode(0xa0);
  for (const body of [
    BAD_BODY.replace('토요일 오전에', '토요일  오전에'),
    BAD_BODY.replace('토요일 오전에', '토요일오전에'),
    BAD_BODY.replace('토요일 오전에 시작합니다.', '토요일, 오전에 시작합니다!'),
    BAD_BODY.replace('토요일 오전에 시작합니다.', '"토요일 오전에 시작합니다"'),
    BAD_BODY.replace('토요일 오전에', '토요일\n오전에'),
    BAD_BODY.replace('토요일', `토${zw}요일`),
    BAD_BODY.replace('토요일 오전에', `토요일${nb}오전에`),
    `   ${BAD_BODY}\n\n`,
  ]) {
    assert.ok(leftoverHits(used, { ...now, body }).length >= 1, JSON.stringify(body));
  }
  assert.equal(squash(` 가 나${zw}다\n라 `), '가나다라');
  assert.equal(squash('…문장 끝…'), '문장끝', '80자로 자를 때 붙는 줄임표는 뺀다');
});

test('남음 검사: 통과한 문장 · 직접 쓴 글 · 다른 칸은 보지 않는다, 걸린 문장이 빈 걸림은 칸 전체가 같을 때만', () => {
  const used = badUsed();
  const now = { title: used.title, summary: used.summary, body: used.body };
  assert.deepEqual(leftoverHits({ ...used, passed: true }, now), [], '통과한 문장');
  assert.deepEqual(leftoverHits(null, now), [], 'AI 문장 없음');
  const whole: AiUsed = { ...used, hits: [{ rule: 'length', field: 'summary', sentence: '', match: '', label: '요약 · 길이' }] };
  assert.equal(leftoverHits(whole, now).length, 1, '칸 전체 그대로');
  assert.equal(leftoverHits(whole, { ...now, summary: `${now.summary} 고침` }).length, 0, '칸을 고침');
  assert.equal(leftoverHits(whole, { ...now, summary: '' }).length, 0, '칸을 비움');
  const odd: AiUsed = { ...used, hits: [{ rule: 'digit', field: 'memo', sentence: '3', match: '3', label: '' }] };
  assert.deepEqual(leftoverHits(odd, now), [], '모르는 칸');
});

test('남음 검사: 보이지 않는 글자 1자(결합 표시 · 한글 채움 · 이모지 표시 · 점자 빈칸) · 기호를 끼워도 빠져나갈 수 없다(허용 글자만 남김)', () => {
  const used = badUsed();
  const now = { title: used.title, summary: used.summary, body: used.body };
  for (const code of [0x034f, 0x3164, 0xfe0f, 0x2800, 0x115f, 0x1160, 0xffa0, 0x200b, 0x2060, 0xfeff, 0x180e, 0x00ad, 0x7e]) {
    const ch = String.fromCharCode(code);
    const body = BAD_BODY.replace('토요일', `토${ch}요일`);
    assert.notEqual(body, BAD_BODY);
    assert.ok(leftoverHits(used, { ...now, body }).length >= 1, `U+${code.toString(16).toUpperCase().padStart(4, '0')}`);
  }
  assert.equal(squash(`가${String.fromCharCode(0x3164)}나${String.fromCharCode(0x034f)}다`), '가나다');
});

test('남음 검사: 전각 숫자 · 영문(NFKC)도 같은 글자로 본다', () => {
  const sentence = '가짜 3월 개강 안내 AB';
  const used: AiUsed = { run_id: 1, run_ids: [1], title: sentence, summary: '', body: '가짜 본문입니다.', passed: false, hits: [{ rule: 'digit', field: 'title', sentence, match: '3', label: '제목 · 숫자: "3"' }] };
  const wide = `가짜 ${String.fromCharCode(0xff13)}월 개강 안내 ${String.fromCharCode(0xff21)}${String.fromCharCode(0xff22)}`;
  assert.equal(leftoverHits(used, { title: wide, summary: '', body: '가짜 본문입니다.' }).length, 1);
  assert.equal(leftoverHits(used, { title: '가짜 새 학기 개강 안내 AB', summary: '', body: '가짜 본문입니다.' }).length, 0, '숫자를 낱말로 고침');
});

test('남음 검사: 걸린 문장을 다른 칸(제목 · 요약 · 본문 사이)으로 옮겨도 남음, 칸 전체 걸림도 다른 칸에서 찾는다', () => {
  const used = badUsed();
  const moved = { title: `${used.title} 토요일 오전에 시작합니다.`, summary: used.summary, body: '가짜 안내 문장입니다.\n\n가짜 이어지는 문단입니다.' };
  assert.ok(leftoverHits(used, moved).length >= 1, '본문 → 제목');
  assert.ok(leftoverHits(used, { title: used.title, summary: '가짜 안내 문장입니다. 토요일 오전에 시작합니다.', body: '가짜 이어지는 문단입니다.' }).length >= 1, '본문 → 요약');
  const whole: AiUsed = { ...used, hits: [{ rule: 'length', field: 'summary', sentence: '', match: '', label: '요약 · 길이' }] };
  assert.equal(leftoverHits(whole, { title: used.summary, summary: '가짜 새 요약', body: used.body }).length, 1, '요약 칸 글 전체를 제목으로 옮김');
  assert.equal(leftoverHits(used, { ...moved, title: `${used.title} 주말 오전에 시작합니다.` }).length, 0, '옮긴 뒤 고치면 통과');
});

// ── 의심(level 'warn')은 막지 않는다 — 막는 걸림과 섞여도(PR #89 3차 새 문제 1) ──
const MIX_BODY = '토요일에 수업을 엽니다.\n\n오랜 한결의 학생 발표회입니다.';
const FIXED_BODY = '주말에 수업을 엽니다.\n\n오랜 한결의 학생 발표회입니다.';
const view = (hits: readonly { rule: string; level: string; match: string }[]) => hits.map((x) => [x.rule, x.level, x.match]);

test('의심 + 막음 · 화면 재검사: 걸린 곳은 막는 것만, 의심은 warns(알림)로 나뉜다', () => {
  const r = readResponse({ ...OK, body: MIX_BODY });
  assert.equal(r.kind, 'rejected');
  if (r.kind !== 'rejected') return;
  assert.equal(r.by, 'screen');
  assert.deepEqual(view(r.hits), [['day_time', 'block', '토요일']]);
  assert.deepEqual(view(r.warns), [['person_name_suspect', 'warn', '한결의']]);
});

test('의심만 · 화면 재검사: 통과(passed) 그대로, 의심은 warns 로만', () => {
  const r = readResponse({ ...OK, body: '오랜 한결의 학생 발표회입니다.' });
  assert.equal(r.kind, 'passed');
  if (r.kind !== 'passed') return;
  assert.deepEqual(view(r.warns), [['person_name_suspect', 'warn', '한결의']]);
});

test('의심 + 막음 · 서버 불합격(hitsOf): 새 응답(hits + warns) · 옛 응답(hits 에 의심이 섞임, level 없음 포함) 모두 막는 것만 hits', () => {
  const draft = { title: OK.title, summary: OK.summary, body: MIX_BODY };
  const day = { rule: 'day_time', field: 'body', sentence: '토요일에 수업을 엽니다.', match: '토요일', why: '요일' };
  const sus = { rule: 'person_name_suspect', field: 'body', sentence: '오랜 한결의 학생 발표회입니다.', match: '한결의', why: '의심' };
  const bodies = [
    { ok: false, reason: 'rejected', run_id: 3, draft, hits: [{ ...day, level: 'block' }], warns: [{ ...sus, level: 'warn' }] },
    { ok: false, reason: 'rejected', run_id: 3, draft, hits: [{ ...day, level: 'block' }, { ...sus, level: 'warn' }] },
    { ok: false, reason: 'rejected', run_id: 3, draft, hits: [day, sus] },
    { ok: false, reason: 'rejected', run_id: 3, draft, hits: [{ ...day, level: 'block' }, { ...sus, level: 'warn' }], warns: [{ ...sus, level: 'warn' }] },
  ];
  for (const b of bodies) {
    const r = readResponse(b);
    assert.equal(r.kind, 'rejected');
    if (r.kind !== 'rejected') continue;
    assert.deepEqual(view(r.hits), [['day_time', 'block', '토요일']], JSON.stringify(b));
    assert.deepEqual(view(r.warns), [['person_name_suspect', 'warn', '한결의']], JSON.stringify(b));
  }
  // level 이 없거나 모르는 값이면 막는 걸림으로 읽는다(모르면 막음)
  const odd = readResponse({ ok: false, reason: 'rejected', run_id: 3, draft, hits: [{ ...day, level: '?' }] });
  assert.deepEqual(odd.kind === 'rejected' ? view(odd.hits) : null, [['day_time', 'block', '토요일']]);
});

test('의심 + 막음 · savedHits → leftoverHits: 막는 문장만 고치면 확인 요청 · 공개가 열린다(의심 문장은 남아도 됨)', () => {
  const r = readResponse({ ...OK, body: MIX_BODY });
  assert.equal(r.kind, 'rejected');
  if (r.kind !== 'rejected') return;
  const saved = savedHits([...r.hits, ...r.warns]);
  assert.deepEqual(saved.map((x) => x.rule), ['day_time'], '기록에는 막는 걸림만');
  const used: AiUsed = { run_id: 11, run_ids: [11], title: OK.title, summary: OK.summary, body: MIX_BODY, passed: false, hits: saved };
  const now = { title: OK.title, summary: OK.summary, body: MIX_BODY };
  assert.equal(leftoverHits(used, now).length, 1, '그대로면 막음');
  assert.deepEqual(leftoverHits(used, { ...now, body: FIXED_BODY }), [], '토요일 문장을 고치면 남음 0');
});

test('의심 + 막음 · 옛 기록(post_sources 에 의심이 저장됨): 남음 검사 · 읽기가 의심을 세지 않는다', () => {
  const susSaved = { rule: 'person_name_suspect', field: 'body', sentence: '오랜 한결의 학생 발표회입니다.', match: '한결의', label: '본문 · 사람 이름일 수 있음' };
  const daySaved = { rule: 'day_time', field: 'body', sentence: '토요일에 수업을 엽니다.', match: '토요일', label: '본문 · 요일' };
  for (const sus of [susSaved, { ...susSaved, level: 'warn' }, { ...susSaved, rule: 'x_future', level: 'warn' }]) {
    const back = readAiOutput({ title: OK.title, summary: OK.summary, body: MIX_BODY, passed: false, hits: [daySaved, sus] });
    assert.ok(back);
    if (!back) continue;
    assert.deepEqual(leftoverHits(back, { title: OK.title, summary: OK.summary, body: FIXED_BODY }), [], JSON.stringify(sus));
    assert.deepEqual(leftoverHits(back, { title: OK.title, summary: OK.summary, body: MIX_BODY }).map((x) => x.rule), ['day_time']);
  }
});

test('의심 + 막음 · 공개 검사(publish-check): AI 검사 걸림을 받지 않으므로 의심 문장은 공개를 막지 않는다', () => {
  const hits = publishCheck([{ label: '본문', text: FIXED_BODY }]);
  assert.deepEqual(hits, []);
  assert.equal(verdict(hits), 'ok');
});

// ── 사람 이름 물음(PR #89 4차 — docs/07 "이름 검사 방침") ─────────────

const ASK_MEMO = '원장 가짜민 발표, 다해 학생 결석, 김가짜 학생 참여';
const askReq = (answers?: NameAnswers) =>
  buildRequest({ template: 'class_open', center_id: 'songdo', post_id: null, templateData: { classes: [{ subject: '수학', desc: '담임 이 가빈 지도' }] }, memo: ASK_MEMO, answers });

test('물음: 보내기 전 화면 검사가 의심을 낱말마다 한 번(문맥 · 칸)으로 돌려주고, 의심은 가리지 않는다 · 확실은 묻지 않고 가린다', () => {
  const { request, asks, names } = askReq();
  assert.deepEqual(asks.map((x) => [x.key, x.field, x.item]), [['가짜민', 'memo', undefined], ['다해', 'memo', undefined], ['이가빈', 'desc', 0]]);
  assert.deepEqual(asks.map((x) => `${x.before}[${x.word}]${x.after}`).slice(0, 2), ['원장 [가짜민] 발표, 다해 학생 결석, …', '원장 가짜민 발표, [다해] 학생 결석, [이름] 학생 …']); // 문맥은 확실 이름을 가린 뒤 글 — 가림 표시를 자르지 않고, [학생] 은 [이름] 으로 보여 "[학생] 학생" 겹침을 없앤다(5차)
  assert.ok(request.memo.includes('원장 가짜민 발표') && request.memo.includes('다해 학생'), '의심은 가리지 않는다');
  assert.ok(!request.memo.includes('김가짜') && names.includes('김가짜'), '확실은 묻지 않고 가린다');
  assert.ok(!asks.some((x) => x.key === '김가짜'));
  assert.equal('name_answers' in request, false);
  assert.equal(openAsks(asks, noAnswers()).length, 3);
});

test('물음: "이름입니다" 답은 [이름] 으로 가려 보내고 서버에 낱말을 넘긴다, "이름이 아닙니다"는 그대로 · 답한 것도 물음 목록에 남아 [답 바꾸기]를 보인다', () => {
  let a = noAnswers();
  a = setAnswer(a, '가짜민', 'yes');
  a = setAnswer(a, '이가빈', 'yes');
  a = setAnswer(a, '다해', 'no');
  const { request, asks } = askReq(a);
  assert.equal(request.memo, '원장 [이름] 발표, 다해 학생 결석, [학생] 학생 참여');
  assert.equal((request.data as { classes: { desc: string }[] }).classes[0].desc, '담임 [이름] 지도');
  assert.deepEqual(request.name_answers, { names: ['가짜민', '이가빈'], not_names: ['다해'] });
  assert.deepEqual([asks.length, openAsks(asks, a).length], [3, 0]);
  // 답 바꾸기(지우기) → 다시 물음
  const b = setAnswer(a, '다해', null);
  assert.deepEqual(openAsks(askReq(b).asks, b).map((x) => x.key), ['다해']);
  assert.equal(answerOf(setAnswer(a, '가짜민', 'no'), '가짜민'), 'no');
  // 이 요청에 없는 낱말의 답은 보내지 않는다
  assert.deepEqual(askReq(setAnswer(a, '없는말', 'yes')).request.name_answers?.names, ['가짜민', '이가빈']);
});

test('물음: 서버 "확인 필요"(reason confirm) → kind confirm, 물음 낱말 · 칸', () => {
  const r = readResponse({ ok: false, reason: 'confirm', code: 'name_confirm', message: '[가짜] 확인', run_id: null, suspects: [{ text: '가짜민', field: 'memo', index: 3, end: 6, why: '이유' }, { text: '가짜민', field: 'desc', item: 0, index: 0, end: 3, why: '이유' }] });
  assert.equal(r.kind, 'confirm');
  if (r.kind !== 'confirm') return;
  assert.deepEqual(r.asks.map((x) => [x.key, x.field]), [['가짜민', 'memo']]);
});

test('응답(4차 새 문제 5): 성공 응답의 서버 의심(checks.hits warn)이 화면 검사에 없어도 알림에 합친다(같은 것은 한 번)', () => {
  const body = '가짜 안내 문장입니다.';
  const serverWarn = { rule: 'person_name_suspect', field: 'body', sentence: body, match: '가짜솔', why: '서버만 잡은 의심', level: 'warn' };
  const r = readResponse({ ...OK, body, checks: { passed: true, hits: [serverWarn, serverWarn] } });
  assert.equal(r.kind, 'passed');
  if (r.kind !== 'passed') return;
  assert.deepEqual(r.warns.map((x) => x.match), ['가짜솔']);
  assert.deepEqual(r.asks.map((x) => x.key), ['가짜솔']);
});

test('물음 · AI 문장 쪽: "이름입니다" → 그 문장이 막혀 rejected(by screen), "이름이 아닙니다" → 알림 사라짐, 답 바꾸면 되돌아간다', () => {
  const body = '원장 가짜솔 인사가 있습니다. 가짜솔이 정리합니다.\n\n가짜 이어지는 문단입니다.';
  const r0 = readResponse({ ...OK, body });
  assert.equal(r0.kind, 'passed');
  if (r0.kind !== 'passed') return;
  assert.deepEqual([r0.warns.map((x) => x.match), r0.asks.map((x) => x.key)], [['가짜솔'], ['가짜솔']]);
  const yes = applyAnswers(r0, [], setAnswer(noAnswers(), '가짜솔', 'yes'));
  assert.equal(yes.kind, 'rejected');
  if (yes.kind !== 'rejected') return;
  assert.equal(yes.by, 'screen');
  assert.deepEqual(yes.hits.map((x) => [x.rule, x.match]), [['person_name', '가짜솔'], ['person_name', '가짜솔']]);
  assert.deepEqual(yes.warns, []);
  // 기록에는 이름 글자를 남기지 않는다(보관본 · post_sources) — 남음 검사는 그대로 된다
  const saved = savedHits(yes.hits);
  assert.ok(!JSON.stringify(saved).includes('가짜솔'), JSON.stringify(saved));
  const used: AiUsed = { run_id: 11, run_ids: [11], title: OK.title, summary: OK.summary, body, passed: false, hits: saved };
  assert.ok(leftoverHits(used, { title: OK.title, summary: OK.summary, body }).length > 0, '그대로면 남음');
  assert.ok(leftoverHits(used, { title: OK.title, summary: OK.summary, body: body.replace('가짜솔', '다른솔') }).length > 0, '이름만 바꿔도 남음');
  assert.deepEqual(leftoverHits(used, { title: OK.title, summary: OK.summary, body: '원장 인사가 있습니다. 함께 정리합니다.\n\n가짜 이어지는 문단입니다.' }), [], '이름 자리를 지우면 남음 0');
  const no = applyAnswers(yes, [], setAnswer(noAnswers(), '가짜솔', 'no'));
  assert.deepEqual([no.kind, no.kind === 'passed' && no.warns], ['passed', []]);
  const back = applyAnswers(no, [], noAnswers());
  assert.deepEqual([back.kind, back.kind === 'passed' && back.warns.length], ['passed', 1]);
  // 서버 불합격에 "이름입니다"를 더해도 서버 걸림은 그대로
  const srv = readResponse({ ok: false, reason: 'rejected', run_id: 3, draft: { title: OK.title, summary: OK.summary, body }, hits: [], warns: [{ rule: 'person_name_suspect', field: 'body', sentence: '원장 가짜솔 인사가 있습니다.', match: '가짜솔', why: 'x', level: 'warn' }], tries_left: 1 }, 200, [], setAnswer(noAnswers(), '가짜솔', 'yes'));
  assert.equal(srv.kind === 'rejected' && srv.by, 'server');
  assert.ok(srv.kind === 'rejected' && srv.hits.some((x) => x.rule === 'person_name'));
});

test('물음 · 보관: 답은 요청(name_answers)으로만 가고 post_sources 줄 · 기록에는 들어가지 않는다', () => {
  const a = setAnswer(setAnswer(noAnswers(), '가짜민', 'yes'), '다해', 'no');
  const { request } = askReq(a);
  const row = sourcesRow(5, request, { run_id: 1, run_ids: [1], title: 't', summary: '', body: 'b', passed: true, hits: [] });
  const text = JSON.stringify(row);
  assert.ok(!text.includes('가짜민') && !text.includes('name_answers'), text);
});

// ── PR #89 5차 채점(gemini-review-5.md) ──

test('5차 변이 #3: 서버만 잡은 AI 문장 의심(화면 검사가 글자로 못 찾는 낱말)에 "이름입니다" → 막힘(applyAnswers forced)', () => {
  // "가나다라마"는 본문에 "가나다라마바"로만 나와 화면 검사(knownNames)가 찾지 못한다 — 답만으로 막아야 한다
  const body = '가나다라마바 반을 엽니다.';
  const serverWarn = { rule: 'person_name_suspect', field: 'body', sentence: body, match: '가나다라마', why: '서버만 잡은 의심', level: 'warn' };
  const r0 = readResponse({ ...OK, body, checks: { passed: true, hits: [serverWarn] } });
  assert.deepEqual([r0.kind, r0.kind === 'passed' && r0.asks.map((x) => x.key)], ['passed', ['가나다라마']]);
  const yes = readResponse({ ...OK, body, checks: { passed: true, hits: [serverWarn] } }, 200, [], setAnswer(noAnswers(), '가나다라마', 'yes'));
  assert.equal(yes.kind, 'rejected');
  if (yes.kind !== 'rejected') return;
  assert.deepEqual(yes.hits.map((x) => [x.rule, x.field, x.match, x.level]), [['person_name', 'body', '가나다라마', 'block']]);
  assert.equal(yes.hits[0].sentence, body);
  // "이름이 아닙니다"면 그대로 통과
  const no = readResponse({ ...OK, body, checks: { passed: true, hits: [serverWarn] } }, 200, [], setAnswer(noAnswers(), '가나다라마', 'no'));
  assert.deepEqual([no.kind, no.kind === 'passed' && no.warns], ['passed', []]);
});

test('5차: 띄어 쓴 AI 문장 의심("이 다빈")에 "이름입니다" → 걸림은 한 줄(화면 검사 걸림과 답 걸림이 겹치지 않음)', () => {
  const body = '담임 이 다빈이 안내합니다.';
  const r0 = readResponse({ ...OK, body });
  assert.equal(r0.kind, 'passed');
  if (r0.kind !== 'passed') return;
  assert.deepEqual(r0.asks.map((x) => x.key), ['이다빈']);
  const yes = applyAnswers(r0, [], setAnswer(noAnswers(), '이다빈', 'yes'));
  assert.equal(yes.kind, 'rejected');
  if (yes.kind !== 'rejected') return;
  assert.equal(yes.hits.filter((x) => x.rule === 'person_name').length, 1, JSON.stringify(yes.hits));
});

test('5차: savedHits 는 걸린 자리뿐 아니라 같은 문장의 호칭 없는 이름 · 띄어 쓴 꼴까지 가린다', () => {
  const sentence = '노가비의 발표를 노가비 학생이 정리했습니다. 노 가비도 함께.';
  const saved = savedHits([{ rule: 'person_name', field: 'body', sentence, match: '노가비 학생', why: 'x', level: 'block' }]);
  const text = JSON.stringify(saved);
  assert.ok(!/노\s*가\s*비/.test(text), text);
  assert.ok(text.includes('[이름]'), text);
});

// ── PR #89 6차 채점(gemini-review-6.md) 새 문제 5-2 ──

test('6차 새 문제 5-2: 걸린 초안을 [직접 고쳐 쓰기]로 넣을 때 기록(post_sources.ai_output · 보관본 v.ai)의 제목 · 요약 · 본문에 이름 글자가 남지 않는다("이름입니다" 답 · 확실 이름)', () => {
  // (1) 막음(토요일) + 의심 "가짜빈"에 "이름입니다" 답 → 걸린 초안. 기록에는 가짜빈 0글자
  const body = '토요일 수업에 담임 가짜빈이 안내를 돕습니다.';
  const answers = setAnswer(noAnswers(), '가짜빈', 'yes');
  const r = readResponse({ ok: false, reason: 'rejected', run_id: 7, draft: { title: OK.title, summary: OK.summary, body }, hits: [{ rule: 'day_time', field: 'body', sentence: body, match: '토요일', why: 'x', level: 'block' }], warns: [{ rule: 'person_name_suspect', field: 'body', sentence: body, match: '가짜빈', why: 'x', level: 'warn' }], tries_left: 1 }, 200, [], answers);
  assert.equal(r.kind, 'rejected');
  if (r.kind !== 'rejected') return;
  const rec = savedDraft(r.draft, r.hits, answers.names);
  const used: AiUsed = { run_id: 7, run_ids: [7], ...rec, passed: false, hits: savedHits(r.hits, answers.names) };
  const row = JSON.stringify(sourcesRow(5, askReq(answers).request, used));
  assert.ok(!row.includes('가짜빈'), row);
  assert.equal(rec.body, '토요일 수업에 담임 [이름]이 안내를 돕습니다.');
  // 칸에 넣은 글(draft)이 그대로면 남음 검사는 그대로 막는다
  assert.ok(leftoverHits(used, { title: OK.title, summary: OK.summary, body }).length > 0);
  // (2) 확실 이름(이름 + 호칭)은 답이 없어도 가린다 — 걸린 글자와 이름 몸 모두, 띄어 쓴 꼴도
  const body2 = '김가짜 학생이 발표합니다. 김 가짜의 풀이를 봅니다.';
  const r2 = readResponse({ ...OK, body: body2 });
  assert.equal(r2.kind, 'rejected');
  if (r2.kind !== 'rejected') return;
  const rec2 = savedDraft(r2.draft, r2.hits);
  assert.ok(!/김\s?가\s?짜/.test(JSON.stringify(rec2)), JSON.stringify(rec2));
  // 걸린 곳에 없는 "이름입니다" 답 낱말도 기록에서 가린다(다른 칸 · 걸린 곳 밖 자리)
  assert.deepEqual(savedDraft({ title: '가짜빈 안내', summary: '', body: '가 짜빈이 돕습니다.' }, [], ['가짜빈']), { title: '[이름] 안내', summary: '', body: '[이름]이 돕습니다.' });
  assert.equal(savedHits([{ rule: 'day_time', field: 'body', sentence: '토요일 가짜빈 수업', match: '토요일', why: 'x', level: 'block' }], ['가짜빈'])[0].sentence, '토요일 [이름] 수업');
  // (3) 통과한 초안 · 이름 없는 초안은 바꾸지 않는다
  assert.deepEqual(savedDraft({ title: 't', summary: 's', body: '토요일 수업' }, []), { title: 't', summary: 's', body: '토요일 수업' });
});

test('5차: 물음 문맥은 가림 표시를 자르지 않고, [학생] 은 [이름] 으로 보인다(호칭 겹침 없음)', () => {
  const memo = '[가짜] 확인 메모입니다, 김가짜 학생 결석, 원장 가짜민 발표 넣어 주세요';
  const { asks } = buildRequest({ template: 'class_open', center_id: 'songdo', post_id: null, templateData: CLASSES, memo });
  const a = asks.find((x) => x.key === '가짜민');
  assert.ok(a, JSON.stringify(asks));
  if (!a) return;
  const seen = a.before + a.after;
  assert.ok(!/\[(?![이학])|\[[가-힣]*…/.test(seen), seen);
  assert.ok(!seen.includes('[학생] 학생'), seen);
  assert.ok(seen.includes('[이름] 학생'), seen);
});

test('5차 새 문제 2: 한 칸에서 확실로 잡힌 이름은 모든 칸(메모 · 한 줄 설명 · 고칠 점)에서 가린다 — 양쪽 방향', () => {
  const one = (memo: string, desc: string, again: string) =>
    buildRequest({ template: 'class_open', center_id: 'songdo', post_id: null, templateData: { classes: [{ subject: '수학', desc }] }, memo, again }).request;
  for (const r of [
    one('노가비 학생이 즐겁게 참여했습니다.', '노가비가 열심히 푼 심화 반', '노가비 언급은 빼 주세요.'),
    one('노가비가 열심히 공부합니다.', '노가비 학생 반', '노 가비는 빼 주세요.'),
    one('노○비 학생이 발표를 마쳤습니다.', '노○비가 푼 반', ''),
  ]) {
    const text = JSON.stringify(r);
    assert.ok(!/노\s*가\s*비|노○비/.test(text), text);
  }
});

// ── 말투(docs/19 B안 — toneCheck · findExaggeration, T4 연결) ──────────
/** 금지 낱말(우열 표현 첫 글자 둘)은 글자 코드로 — 이 파일에 그대로 적지 않는다(tone.ts 머리 "금지 낱말 적는 법") */
const SUPER = String.fromCharCode(0xcd5c, 0xace0);
const TONE_OK = { ...OK, title: '가짜 학급을 엽니다', summary: '가짜 새 반 요약입니다.' };

test('말투 걸림 · 화면 재검사: 서버가 통과시켜도 해요체 · 금지 부탁 어미 · 과장 낱말은 rejected(by screen), 한 줄은 규칙 이름표', () => {
  const cases: [string, string, string, string][] = [
    ['가짜 개념을 함께 익혀요.', 'haeyo', '익혀요', '해요체'],
    ['가짜 교재를 확인하세요.', 'haeyo', '확인하세요', '해요체'],
    ['가짜 자료는 미리 챙겨 주시기 바랍니다.', 'request_ending', '', '부탁 어미'],
    ['가짜 국내 최초 수업입니다.', 'exaggeration', '최초', '과장 표현'],
    ['가짜 성적 향상을 보장합니다.', 'exaggeration', '보장', '과장 표현'],
    ['가짜 백 퍼센트 합격 수업입니다.', 'exaggeration', '백 퍼센트', '과장 표현'],
  ];
  for (const [body, rule, match, label] of cases) {
    const r = readResponse({ ...TONE_OK, body });
    assert.equal(r.kind, 'rejected', body);
    if (r.kind !== 'rejected') continue;
    assert.equal(r.by, 'screen', body);
    const hit = r.hits.find((h) => h.rule === rule);
    assert.ok(hit, `${body} ${JSON.stringify(r.hits)}`);
    if (!hit) continue;
    assert.equal(hit.level, 'block');
    if (match) assert.equal(hit.match, match, body);
    assert.ok(hitLine(hit).startsWith(`본문 · ${label}: `), hitLine(hit));
    assert.deepEqual([r.warns, r.asks], [[], []], `말투 걸림은 이름 물음이 아니다: ${body}`);
    // 기록 · 남음 검사도 막는 걸림으로 센다
    assert.ok(savedHits(r.hits).some((x) => x.rule === rule && x.label.includes(label)));
  }
  // 따옴표 안 인용 · 합니다체 · "~해 주세요"는 막지 않는다
  for (const body of ['가짜 교재를 확인해 주세요.', '가짜 개념을 익힙니다.', '가짜 최상위 선발반입니다.']) assert.equal(readResponse({ ...TONE_OK, body }).kind, 'passed', body);
});

test('말투 걸림 · 공지 갈래(docs/19 0절 2026-12-22): 반말 · 명령투는 화면 재검사도 막고(서버 toneGuard 와 같음), "~점 양해해 주세요" · "~해 주시면 좋습니다"는 통과, "양해 부탁드립니다"는 막힘(예외 없음)', () => {
  for (const [body, match] of [['가짜 반을 새로 열었다.', '열었다'], ['가짜 준비물을 미리 챙길 것.', '챙길 것'], ['가짜 교재를 가져오시오.', '가져오시오']] as const) {
    const r = readResponse({ ...TONE_OK, body });
    assert.equal(r.kind, 'rejected', body);
    if (r.kind !== 'rejected') continue;
    assert.deepEqual(r.hits.map((h) => [h.rule, h.match]), [['banmal', match]], body);
    assert.deepEqual(serverToneGuard({ title: TONE_OK.title, summary: TONE_OK.summary, body }).blocks.map((h) => h.rule), ['banmal'], `서버와 같음: ${body}`);
  }
  for (const body of ['가짜 공사로 승강기 이용이 어려운 점 양해해 주세요.', '가짜 자리가 넉넉하지 않아 미리 예약해 주시면 좋습니다.']) assert.equal(readResponse({ ...TONE_OK, body }).kind, 'passed', body);
  assert.equal(readResponse({ ...TONE_OK, body: '가짜 공사로 승강기 이용이 어려운 점 양해 부탁드립니다.' }).kind, 'rejected', '양해 부탁드립니다');
});

test('말투 걸림 · 금지 문구 겹침: 같은 칸 · 겹치는 자리의 banned 가 있으면 과장 걸림은 넣지 않는다', () => {
  const r = readResponse({ ...TONE_OK, body: `가짜 ${SUPER}의 수업입니다. 가짜 합격을 보장합니다.` });
  assert.equal(r.kind, 'rejected');
  if (r.kind !== 'rejected') return;
  assert.ok(r.hits.some((h) => h.rule === 'banned' && h.match.includes(SUPER)), JSON.stringify(r.hits));
  assert.deepEqual(r.hits.filter((h) => h.rule === 'exaggeration').map((h) => h.match), ['보장']);
  // 서버 불합격에 같은 말투 걸림이 담겨 와도 화면 걸림과 한 번만
  const server = readResponse({ ok: false, reason: 'rejected', run_id: 3, draft: { title: TONE_OK.title, summary: TONE_OK.summary, body: '가짜 교재를 확인하세요.' }, hits: [{ rule: 'haeyo', field: 'body', sentence: '가짜 교재를 확인하세요.', match: '확인하세요', why: 'x', level: 'block' }], warns: [], tries_left: 1 });
  assert.equal(server.kind, 'rejected');
  if (server.kind === 'rejected') assert.deepEqual(server.hits.map((h) => [h.rule, h.match]), [['haeyo', '확인하세요']]);
});

test('말투 경고 ↔ 이름 물음 격리: 말투 경고(title_end 등)는 toneWarns 로만, warns · asks(사람 이름 물음)는 person_name_suspect 만', () => {
  // OK 는 제목이 "안내"로 끝나 말투 경고(title_end)가 있다 — 막지 않고 물음 상자에도 가지 않는다
  const r = readResponse(OK);
  assert.equal(r.kind, 'passed');
  if (r.kind !== 'passed') return;
  assert.deepEqual([r.warns, r.asks, r.warnsAll], [[], [], []]);
  assert.deepEqual(r.toneWarns.map((h) => [h.rule, h.level]), [['title_end', 'warn']]);
  assert.ok(hitLine(r.toneWarns[0]).startsWith('제목 · 제목 끝말: '), hitLine(r.toneWarns[0]));
  // 서버가 level 'warn' 말투 경고를 checks.hits 에 섞어 보내도 이름 물음이 되지 않고, tone_warns 는 화면 경고와 한 번만
  const tw = { rule: 'title_end', field: 'title', sentence: OK.title, match: '안내', why: 'x', level: 'warn' };
  const mixed = readResponse({ ...OK, checks: { passed: true, hits: [tw] }, tone_warns: [tw, { ...tw, rule: 'person_name_suspect', match: '가짜솔' }] });
  assert.equal(mixed.kind, 'passed');
  if (mixed.kind !== 'passed') return;
  assert.deepEqual([mixed.warns, mixed.asks], [[], []]);
  assert.deepEqual(mixed.toneWarns.map((h) => h.rule), ['title_end']);
  // 이름 의심 + 말투 경고: 이름만 물음, 말투는 toneWarns. 답을 해도 말투 경고는 그대로
  const both = readResponse({ ...OK, body: '원장 인사가 있습니다. 담임 가짜솔 인사가 있습니다.\n\n가짜 이어지는 문단입니다.' });
  assert.equal(both.kind, 'passed');
  if (both.kind !== 'passed') return;
  assert.deepEqual(both.asks.map((x) => x.key), ['가짜솔']);
  assert.ok(both.warns.every((h) => h.rule === 'person_name_suspect'));
  const no = applyAnswers(both, [], setAnswer(noAnswers(), '가짜솔', 'no'));
  assert.deepEqual([no.kind, no.kind === 'passed' && no.warns, no.kind === 'passed' && no.toneWarns.map((h) => h.rule)], ['passed', [], ['title_end']]);
  // applyAnswers 는 말투 걸림도 다시 건다(base 가 비어 있던 결과라도)
  const hy = applyAnswers({ ...both, draft: { ...both.draft, body: '가짜 교재를 확인하세요.' } }, [], noAnswers());
  assert.equal(hy.kind, 'rejected');
  if (hy.kind === 'rejected') assert.deepEqual(hy.hits.map((h) => h.rule), ['haeyo']);
});

test('toneGuard: 서버(handler.ts) ↔ 화면(ai-write.ts) 같은 입력에 같은 걸림 · 경고(PR #118 권고 — 두 벌 코드가 어긋나지 않게)', () => {
  const cases = [
    { title: '[가짜] 겨울 수학 반 안내', summary: '사고력 수학 반을 소개합니다.', body: '가짜 문제 풀이 수업입니다. 반마다 시간은 아래 표에서 보실 수 있습니다.' },
    { title: '[가짜] 설명회 안내', summary: '공부 방법을 나눕니다.', body: '일시와 신청 상태는 위 일정 상자에서 보실 수 있습니다. 많은 관심과 참여를 부탁드립니다!' },
    { title: '[가짜] 과학 반', summary: '실험 수업입니다.', body: '가짜 교재를 확인하세요. 실험을 진행하였습니다. 따라서 결과를 정리합니다.' },
    { title: `[가짜] ${SUPER}의 수업`, summary: '가짜 반입니다.', body: `가짜 ${SUPER}의 수업입니다. 가짜 합격을 보장합니다.` },
    {
      title: '[가짜] 영재학교 전형 흐름',
      summary: '전형 단계를 정리했습니다.',
      body: '## 서류\n\n서류를 냅니다.\n\n## 면담\n\n면담을 해요.',
      sections: [
        { heading: '서류', text: '서류를 냅니다.' },
        { heading: '완벽한 면담', text: '면담을 해요. 아래 표에서 보실 수 있습니다.' },
      ],
    },
    { title: '', summary: '', body: '' },
  ];
  let blocks = 0;
  let warns = 0;
  for (const d of cases) {
    const screen = toneGuard(d);
    const server = serverToneGuard(d);
    assert.deepEqual(screen, server, d.title || '(빈 초안)');
    blocks += screen.blocks.length;
    warns += screen.warns.length;
  }
  // 늘 빈 결과끼리 같은 것이 아니게: 걸림 · 경고가 실제로 나온 입력을 견준다
  assert.ok(blocks > 0 && warns > 0, `blocks ${blocks} · warns ${warns}`);
  assert.ok(toneGuard(cases[0]).warns.some((h) => h.rule === 'box_pointer'));
  assert.ok(toneGuard(cases[4]).blocks.some((h) => h.field === 'heading'));
});

test('말투 참고(toneWarns) 머리줄: 건수와 "막지 않는다"를 함께 말한다(노란 표시 — 쓰기 · 공개 잠금과 무관)', () => {
  assert.equal(AI_TEXT.toneWarns(2), '말투 참고 2곳 — 고치면 더 자연스럽습니다(쓰기 · 공개는 막지 않습니다)');
});
