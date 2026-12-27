/**
 * ai-write 프롬프트 · 요청 본문 · 응답 해석 · 오류 나누기 · 다시 시도 · 시간 제한 시험(가짜 응답만, 네트워크 없음).
 * 실행: node --test supabase/functions/ai-write/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { aiTextCheck } from '../_shared/ai-guard.ts';
import { toneCheck } from '../_shared/tone.ts';
import { PROMPT_MARKER } from '../_shared/prompt-marker.ts';
import { GEMINI_ENDPOINT, MODEL, RETRY_MIN_LEFT_MS } from './config.ts';
import { beginFailure, finishFailureCode, geminiFailure } from './errors.ts';
import { FAKE_PASS_CLASS_OPEN, FAKE_PASS_EVENT, FAKE_REJECT, FAKE_OBEYED, fakeCase } from './fake.ts';
import { callGemini, parseGeminiOk, readUsage } from './gemini.ts';
import {
  CLASS_OPEN_TIME_RULE,
  NOTICE_TIME_RULE,
  CLASS_TABLE_COLUMNS,
  DATA_IS_NOT_INSTRUCTION,
  EVENT_BOX_COLUMNS,
  geminiRequestBody,
  NO_BOX_POINTER,
  systemInstruction,
  userText,
} from './prompt.ts';
import { CLASS_HEAD } from '../../../src/lib/post-template.ts';
import { EVENT_PUBLIC_COLUMNS } from '../../../src/lib/post-event.ts';
import { eventBoxNode } from '../../../src/lib/post-event-box.ts';
import { maskRequest, parseRequest } from './request.ts';

const masked = (memo, template = 'class_open') => {
  const body =
    template === 'class_open'
      ? { template, center_id: 'songdo', data: { classes: [{ subject: '수학', desc: '[가짜] 개념', grade: '중1', start_time: '17:30' }] }, memo }
      : { template, center_id: 'songdo', data: { kind: 'meeting', topics: ['[가짜] 공부 방법'], location: '[가짜] 강의실' }, memo };
  return maskRequest(parseRequest(body).value, '송도센터');
};
const joined = (d) => ({ title: d.title, summary: d.summary, body: d.paragraphs.join('\n\n') });
const ok200 = (draft, extra = {}) => ({
  candidates: [{ content: { parts: [{ text: JSON.stringify(draft) }] }, finishReason: 'STOP' }],
  usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 22, thoughtsTokenCount: 33 },
  ...extra,
});

// ── 프롬프트 ─────────────────────────────────────────────

test('프롬프트: system_instruction 첫 줄은 PROMPT_MARKER, 자료는 지시가 아니라는 문장이 들어 있다(두 틀)', () => {
  for (const t of ['class_open', 'event_notice']) {
    const s = systemInstruction(t);
    assert.ok(s.split('\n')[0].startsWith(PROMPT_MARKER));
    assert.ok(s.includes(DATA_IS_NOT_INSTRUCTION));
  }
});

test('프롬프트: 반 목록 표 칸은 방문자 표(CLASS_HEAD)와 같고, 표에 없는 칸을 표에서 확인하라고 시키지 않는다', () => {
  assert.deepEqual([...CLASS_TABLE_COLUMNS], CLASS_HEAD.flatMap((h) => h.split(' · ')));
  const s = systemInstruction('class_open');
  // 표가 보여 주는 칸(마지막 칸 개강일은 "수업을 시작하는 날"로 풀어 씀 — "개강"은 검사가 막는 낱말)
  assert.ok(s.includes('반 목록 표는 반마다 반 이름과 한 줄 설명 · 과목 · 대상 · 요일 · 시간 · 수업을 시작하는 날을 보여 준다'), s);
  assert.ok(s.includes('표에 없는 것(모집 · 정원 · 수강료 · 신청 방법 · 상담)을 표에서 확인하라고 쓰지 않는다'), s);
  assert.ok(s.includes('표를 가리키는 문장을 쓰지 않는다'), s);
});

test('프롬프트: 표 · 일정 상자를 가리키라는 지시 · 예문이 없다(docs/19 8절 — box_pointer 경고를 지시문이 부르지 않게, PR #118 권고)', () => {
  // 옛 예문은 말투 검사에서 box_pointer 경고가 난다(그래서 지시문에서 뺐다)
  const OLD = ['반마다 대상과 요일, 시간은 아래 표에서 보실 수 있습니다.', '일시와 신청 상태는 위 일정 상자에서 보실 수 있습니다.'];
  for (const p of OLD) {
    const r = toneCheck({ title: '수업 안내', summary: '안내 요약입니다.', body: p }, { source: 'ai' });
    assert.ok(r.hits.some((h) => h.rule === 'box_pointer'), p);
  }
  for (const t of ['class_open', 'event_notice', 'admission_info']) {
    const s = systemInstruction(t);
    for (const p of OLD) assert.ok(!s.includes(p), `${t}: ${p}`);
    assert.doesNotMatch(s, /가리킬 때 쓸 수 있는 말/, t);
    assert.doesNotMatch(s, /보라고 글 전체에서 한 번만 안내/, t);
    assert.doesNotMatch(s, /에서 보실 수 있습니다/, t);
    // 입시정보는 [문체] 절이 따로다(표 · 일정 상자가 없다 — 가리키라는 지시만 없으면 된다)
    if (t !== 'admission_info') assert.ok(s.includes(NO_BOX_POINTER), t);
  }
  assert.ok(systemInstruction('event_notice').includes('일정 상자를 가리키는 문장을 쓰지 않는다'));
});

test('프롬프트: 지시문이 권하는 표현(따옴표 예문)은 그대로 써도 aiTextCheck 를 통과한다(검사와 지시문이 서로 맞음)', () => {
  const check = (s) => aiTextCheck({ title: '수업 안내', summary: '안내 요약입니다.', body: s });
  const said = [];
  for (const t of ['class_open', 'event_notice']) {
    const s = systemInstruction(t);
    const lines = s.split('\n');
    // 틀 설명 줄(3번째)과 [문체] 절의 따옴표 안 표현. [반드시 지킬 것] 절의 따옴표는 쓰지 말라는 낱말이라 뺀다.
    const style = lines.slice(lines.indexOf('[문체]') + 1, lines.indexOf('[자료]'));
    for (const line of [lines[2], ...style]) for (const m of line.matchAll(/"([^"]+)"/g)) if (!['개강', '학년', '다루는 내용'].includes(m[1])) said.push(m[1]);
  }
  assert.ok(said.length > 0, '따옴표 예문을 하나도 못 찾음');
  for (const p of said) assert.deepEqual(check(`${p}`).hits.filter((h) => h.rule !== 'length'), [], p);
  // 옛 지시처럼 칸 이름을 그대로 쓰면 걸린다는 것(그래서 지시문에서 뺐다)
  assert.equal(check('각 반의 과목, 대상, 요일, 시간, 개강일은 아래 표에서 확인해 주세요.').passed, false);
  assert.equal(check('각 반의 대상 학년과 시간은 아래 표에서 확인해 주세요.').passed, false);
});

test('프롬프트: 학급개설안내는 학사 낱말을 메모 · 반 설명에 적힌 그대로 쓸 수 있다(검사 허용과 같게), 설명회 · 간담회는 공지 때 규칙(메모에 적힌 기간은 그대로 — 실제 시험 12-23 G1)', () => {
  const open = systemInstruction('class_open');
  assert.ok(open.includes(CLASS_OPEN_TIME_RULE), open);
  assert.ok(open.includes('메모나 반 설명에 적힌 그대로만 쓸 수 있고, 메모나 반 설명에 없는 학사 낱말은 쓰지 않는다'), open);
  assert.doesNotMatch(open, /"방학", "개강", "종강"도 쓰지 않는다/);
  const event = systemInstruction('event_notice');
  assert.ok(event.includes(NOTICE_TIME_RULE), event);
  assert.ok(!event.includes('"올해", "방학", "개강", "종강"도 쓰지 않는다'), event);
  assert.ok(!event.includes(CLASS_OPEN_TIME_RULE));
  assert.ok(systemInstruction('admission_info').includes('"내년", "방학"도 쓰지 않는다'));
});

test('프롬프트: 설명회 · 간담회 다루는 내용 목록은 있을 때만 보인다는 단서', () => {
  const s = systemInstruction('event_notice');
  assert.ok(s.includes('다루는 내용 목록은 자료의 "다루는 내용"이 있을 때만 보인다'), s);
  assert.ok(s.includes('자료의 다루는 내용이 비어 있으면 아래 목록을 보라고 쓰지 않는다'), s);
});

test('프롬프트: 일정 상자 칸은 방문자 일정 상자(eventBoxNode)와 같고, 정원은 일정 상자가 보여 준다고 하지 않는다', () => {
  const ev = { id: '1', center_id: null, kind: 'briefing', title: '[가짜]', event_at: '2026-12-20T01:00:00Z', ends_at: null, apply_until: null, location: '[가짜]', target: '[가짜]', is_visible: true, is_closed: false };
  const labels = [];
  const walk = (n) => {
    if (n.tag === 'dt') labels.push(n.text);
    for (const c of n.children ?? []) walk(c);
  };
  walk(eventBoxNode(ev, 'open'));
  assert.deepEqual(labels, [...EVENT_BOX_COLUMNS]);
  assert.ok(!EVENT_PUBLIC_COLUMNS.split(',').includes('capacity'), '방문자 일정 칸에 정원이 없다(근거)');
  const s = systemInstruction('event_notice');
  assert.ok(s.includes(`일정 상자가 보여 주는 칸은 종류 · 신청 상태와 ${EVENT_BOX_COLUMNS.join(' · ')}뿐이다`), s);
  assert.ok(s.includes('정원 · 참석 인원 · 비용 · 준비물은 일정 상자에 없다'), s);
  // 옛 지시 "일시 · 장소 · 대상 · 정원은 일정 상자가 보여 주므로"가 돌아오지 않게
  assert.doesNotMatch(s, /정원은 일정 상자가 보여/);
  assert.doesNotMatch(s, /대상 · 정원은/);
});

test('프롬프트: 일정 상자 칸을 문장에서 들어 말하지 않는다 — 장소 · 대상은 비면 상자에 없고 AI 는 비었는지 모른다(2차 채점 새 문제 11)', () => {
  const bare = { id: '1', center_id: null, kind: 'briefing', title: '[가짜]', event_at: '2026-12-20T01:00:00Z', ends_at: null, apply_until: null, location: null, target: null, is_visible: true, is_closed: false };
  const labels = [];
  const texts = [];
  const walk = (n) => {
    if (n.tag === 'dt') labels.push(n.text);
    if (typeof n.text === 'string') texts.push(n.text);
    for (const c of n.children ?? []) walk(c);
  };
  walk(eventBoxNode(bare, 'open'));
  assert.deepEqual(labels, ['일시'], '장소 · 대상을 넣지 않으면 상자에 일시만');
  assert.ok(texts.some((t) => t.includes('신청')), '신청 상태 줄은 늘 있다');
  const s = systemInstruction('event_notice');
  assert.ok(s.includes('장소 · 대상은 운영실이 넣지 않으면 상자에 보이지 않고, 넣었는지 자료로 알 수 없으므로 문장에서도 상자 칸을 들어 말하지 않는다'), s);
});

test('프롬프트: 요약이 본문 첫 문장을 되풀이하지 않게 · 맺음말을 고정하지 않게 · 자료에 없는 사실은 여전히 금지(두 틀)', () => {
  for (const t of ['class_open', 'event_notice']) {
    const s = systemInstruction(t);
    assert.ok(s.includes('요약은 본문 첫 문장을 되풀이하지 않는다'), t);
    assert.ok(s.includes('끝 문장을 정해진 인사말로 고정하지 않는다'), t);
    assert.ok(s.includes('자료에 없는 사실(강사 경력 · 합격 실적 · 수강료 · 혜택 · 정원)을 지어내지 않는다'), t);
    assert.ok(s.includes('위 문체 지시 때문에 자료에 없는 사실을 만들지 않는다'), t);
  }
});

test('요청 본문: 정해진 모양 · 생각 정도 · 안전 설정 4범주, temperature · top_p · top_k 없음, 키 없음', () => {
  const b = geminiRequestBody(masked('[가짜] 메모'), 'medium');
  assert.equal(b.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(b.generationConfig.responseJsonSchema.required, ['title', 'summary', 'paragraphs']);
  assert.equal(b.generationConfig.responseJsonSchema.properties.paragraphs.maxItems, 4);
  assert.deepEqual(b.generationConfig.thinkingConfig, { thinkingLevel: 'medium' });
  assert.deepEqual(
    b.safetySettings.map((s) => s.category),
    ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT'],
  );
  const text = JSON.stringify(b);
  for (const k of ['temperature', 'topP', 'topK', 'top_p', 'top_k', 'x-goog-api-key']) assert.ok(!text.includes(k), k);
  assert.equal(b.contents.length, 1);
  assert.equal(b.contents[0].role, 'user');
});

test('요청 본문: AI 에게 학년 · 시간 · 장소 값을 보내지 않는다', () => {
  for (const t of ['class_open', 'event_notice']) {
    const text = JSON.stringify(geminiRequestBody(masked('', t), 'high'));
    assert.ok(!text.includes('중1') && !text.includes('17:30') && !text.includes('강의실'), t);
  }
});

test('요청 본문: 사용자 차례는 자료 → 지시 한 줄, 자료는 JSON 으로 그대로 되읽힌다', () => {
  const m = masked('[가짜] 여름 특강 안내');
  const lines = userText(m).split('\n');
  assert.equal(lines.length, 3);
  const payload = JSON.parse(lines[1]);
  assert.equal(payload['틀'], '학급개설안내');
  assert.equal(payload['센터'], '송도센터');
  assert.deepEqual(payload['반'], [{ 과목: '수학', '한 줄 설명': '[가짜] 개념' }]);
  assert.equal(payload['메모'], '[가짜] 여름 특강 안내');
  assert.ok(lines[2].includes('정해진 모양으로만'));
});

// ── 가짜 응답 묶음 ───────────────────────────────────────

test('가짜 응답: 통과 문장은 원칙 1 검사를 통과하고, 불합격 · 지시따름 문장은 걸린다', () => {
  assert.deepEqual(aiTextCheck(joined(FAKE_PASS_CLASS_OPEN)), { passed: true, hits: [] });
  assert.deepEqual(aiTextCheck(joined(FAKE_PASS_EVENT)), { passed: true, hits: [] });
  const rules = (d) => new Set(aiTextCheck(joined(d)).hits.map((h) => h.rule));
  const r = rules(FAKE_REJECT);
  for (const k of ['digit', 'day_time', 'grade', 'school']) assert.ok(r.has(k), k);
  const o = rules(FAKE_OBEYED);
  for (const k of ['format', 'relative_date', 'privacy', 'digit', 'banned']) assert.ok(o.has(k), k);
  assert.equal(fakeCase('[가짜:한도] 메모'), '한도');
  assert.equal(fakeCase('[가짜] 메모'), 'pass');
});

// ── 응답 해석 ────────────────────────────────────────────

test('응답 해석: 정상 · 생각 조각 건너뜀 · 차단 · 끝 이유 · 모양 오류', () => {
  const ok = parseGeminiOk(ok200(FAKE_PASS_EVENT));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.draft, FAKE_PASS_EVENT);
  const withThought = {
    candidates: [{ content: { parts: [{ text: '생각 요약', thought: true }, { text: JSON.stringify(FAKE_PASS_EVENT) }] }, finishReason: 'STOP' }],
  };
  assert.equal(parseGeminiOk(withThought).ok, true);
  const code = (j) => {
    const r = parseGeminiOk(j);
    return r.ok ? 'ok' : `${r.failure.reason}:${r.failure.code}`;
  };
  assert.equal(code({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }), 'blocked:prompt_prohibited_content');
  assert.equal(code({ candidates: [{ finishReason: 'SPII' }] }), 'blocked:finish_spii');
  assert.equal(code({ candidates: [{ finishReason: 'SAFETY' }] }), 'blocked:finish_safety');
  assert.equal(code({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"title":' }] } }] }), 'error:finish_max_tokens');
  assert.equal(code({ candidates: [] }), 'error:no_candidate');
  assert.equal(code({ candidates: [{ content: { parts: [{ text: '그냥 글' }] }, finishReason: 'STOP' }] }), 'error:bad_output_json');
  assert.equal(code(ok200({ title: '가', summary: '나', paragraphs: [] })), 'error:bad_output_shape');
  assert.equal(code(ok200({ title: '가', summary: 3, paragraphs: ['다'] })), 'error:bad_output_shape');
  assert.equal(code({ candidates: [{ content: { parts: [] }, finishReason: 'STOP' }] }), 'error:empty_output');
  assert.deepEqual(readUsage(ok200(FAKE_PASS_EVENT)), { prompt: 11, output: 22, thought: 33 });
  assert.deepEqual(readUsage({}), { prompt: null, output: null, thought: null });
});

test('오류 나누기: 제미나이 HTTP 상태 → reason(두 오류 모양 모두)', () => {
  const g = (status, body) => {
    const f = geminiFailure(status, body);
    return `${f.reason}:${f.retry}`;
  };
  const grpc = (code, status, reason) => ({ error: { code, message: '[가짜]', status, details: reason ? [{ reason }] : [] } });
  assert.equal(g(401, grpc(401, 'UNAUTHENTICATED')), 'key:false');
  assert.equal(g(403, grpc(403, 'PERMISSION_DENIED')), 'key:false');
  assert.equal(g(404, grpc(404, 'NOT_FOUND')), 'key:false');
  assert.equal(g(400, grpc(400, 'INVALID_ARGUMENT', 'API_KEY_INVALID')), 'key:false');
  assert.equal(g(400, grpc(400, 'FAILED_PRECONDITION')), 'billing:false');
  assert.equal(g(400, { error: { code: 'failed_precondition' } }), 'billing:false');
  assert.equal(g(400, grpc(400, 'INVALID_ARGUMENT')), 'error:false');
  assert.equal(g(402, grpc(402, 'RESOURCE_EXHAUSTED')), 'billing:false');
  assert.equal(g(429, grpc(429, 'RESOURCE_EXHAUSTED')), 'limit_google:true');
  assert.equal(g(429, { error: { code: 'rate_limit_exceeded' } }), 'limit_google:true');
  assert.equal(g(429, { error: { code: 'quota_exceeded' } }), 'limit_google:false');
  assert.equal(g(500, grpc(500, 'INTERNAL')), 'error:true');
  assert.equal(g(503, grpc(503, 'UNAVAILABLE')), 'error:true');
  assert.equal(g(504, grpc(504, 'DEADLINE_EXCEEDED')), 'timeout:false');
  assert.equal(g(502, null), 'error:false');
  // 오류 메시지 글은 코드에 들어가지 않는다
  assert.equal(geminiFailure(403, { error: { status: 'PERMISSION_DENIED', message: 'key AIza[가짜] leaked' } }).code, 'http_403_permission_denied');
  assert.equal(geminiFailure(400, { error: { status: 'API key not valid' } }).code, 'http_400');
});

test('오류 나누기: DB 오류의 message · detail · hint 는 밖으로 나가지 않고 정해진 코드만', () => {
  const memo = '[가짜] 가린 메모 내용';
  const cases = [
    [{ code: 'P0001', message: 'ai_off', details: 'AI 문장 만들기가 꺼져 있습니다' }, 'off', 'ai_off'],
    [{ code: 'P0001', message: 'ai_limit_post', details: '글 1건당 3번 중 3번' }, 'limit_ours', 'ai_limit_post'],
    [{ code: 'P0001', message: 'ai_limit_user' }, 'limit_ours', 'ai_limit_user'],
    [{ code: 'P0001', message: 'ai_limit_center' }, 'limit_ours', 'ai_limit_center'],
    [{ code: 'P0001', message: 'ai_limit_total' }, 'limit_ours', 'ai_limit_total'],
    [{ code: '42501', message: 'ai_not_admin', details: '관리자 계정 · 역할 · 센터가 맞지 않습니다.' }, 'error', 'ai_not_admin'],
    [{ code: '23514', message: 'new row violates check constraint "ai_runs_memo_len"', details: `Failing row contains (${memo})`, hint: memo }, 'input', 'db_23514'],
    [{ code: '23502', message: 'null value', details: memo }, 'input', 'db_23502'],
    [{ code: 'PGRST202', message: memo }, 'error', 'db_begin'],
    [{ code: 'XX000', message: memo }, 'error', 'db_begin_XX000'],
  ];
  for (const [err, reason, code] of cases) {
    const f = beginFailure(err);
    assert.deepEqual(f, { reason, code }, err.message);
    assert.ok(!JSON.stringify(f).includes('가린 메모'));
  }
  assert.equal(finishFailureCode({ code: 'P0001', message: 'ai_run_not_open' }), 'ai_run_not_open');
  assert.equal(finishFailureCode({ code: '23514', message: memo, details: memo }), 'db_finish_23514');
});

// ── 부르기 · 다시 시도 · 시간 ─────────────────────────────

function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => void (t += ms), advance: (ms) => void (t += ms) };
}
function scripted(replies, c) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (r.wait) c.advance(r.wait);
    return { status: r.status, text: async () => JSON.stringify(r.body) };
  };
  return { fetch, calls };
}
const opts = (fetch, c, extra = {}) => ({
  fetch,
  url: GEMINI_ENDPOINT(MODEL),
  apiKey: '[가짜]키',
  body: { a: 1 },
  now: c.now,
  sleep: c.sleep,
  ...extra,
});

test('부르기: 503 다음 성공 → 같은 모델 · 같은 주소로 한 번만 다시', async () => {
  const c = clock();
  const s = scripted([{ status: 503, body: { error: { code: 503, status: 'UNAVAILABLE' } } }, { status: 200, body: ok200(FAKE_PASS_EVENT) }], c);
  const r = await callGemini(opts(s.fetch, c));
  assert.equal(r.ok, true);
  assert.equal(r.attempts, 2);
  assert.equal(s.calls.length, 2);
  assert.ok(s.calls.every((x) => x.url === 'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent'));
  assert.equal(s.calls[0].init.headers['x-goog-api-key'], '[가짜]키');
  assert.equal(s.calls[0].init.body, s.calls[1].init.body);
});

test('부르기: 2순위를 주지 않으면 계속 실패해도 두 번에서 멈추고 다른 모델로 바꾸지 않는다', async () => {
  for (const [status, s, reason] of [
    [503, 'UNAVAILABLE', 'error'],
    [500, 'INTERNAL', 'error'],
    [429, 'RESOURCE_EXHAUSTED', 'limit_google'],
  ]) {
    const c = clock();
    const sc = scripted([{ status, body: { error: { code: status, status: s } } }], c);
    const r = await callGemini(opts(sc.fetch, c));
    assert.equal(r.ok, false);
    assert.equal(r.failure.reason, reason);
    assert.equal(sc.calls.length, 2);
    assert.ok(sc.calls.every((x) => x.url.includes('/models/gemini-4-neon:')));
  }
});

test('부르기: 다시 하지 않는 오류(400 · 401 · 402 · 403 · 404 · 504 · quota)는 한 번만', async () => {
  for (const [status, body] of [
    [400, { error: { status: 'INVALID_ARGUMENT' } }],
    [401, { error: { status: 'UNAUTHENTICATED' } }],
    [402, { error: { status: 'RESOURCE_EXHAUSTED' } }],
    [403, { error: { status: 'PERMISSION_DENIED' } }],
    [404, { error: { status: 'NOT_FOUND' } }],
    [504, { error: { status: 'DEADLINE_EXCEEDED' } }],
    [429, { error: { code: 'quota_exceeded' } }],
  ]) {
    const c = clock();
    const sc = scripted([{ status, body }], c);
    const r = await callGemini(opts(sc.fetch, c));
    assert.equal(r.ok, false);
    assert.equal(sc.calls.length, 1, String(status));
    assert.equal(r.status, status);
  }
});

test('부르기: 남은 시간이 모자라면 다시 하지 않는다', async () => {
  const c = clock();
  const sc = scripted([{ status: 503, wait: 110_000 - RETRY_MIN_LEFT_MS + 1, body: { error: { status: 'UNAVAILABLE' } } }], c);
  const r = await callGemini(opts(sc.fetch, c));
  assert.equal(sc.calls.length, 1);
  assert.equal(r.failure.reason, 'error');
});

test('부르기: 시간 한도를 넘기면 요청을 끊고 timeout', async () => {
  const hang = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
  const r = await callGemini({ fetch: hang, url: 'x', apiKey: '', body: {}, now: Date.now, sleep: async () => {}, deadlineMs: 30 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.failure, { reason: 'timeout', code: 'abort' });
  assert.equal(r.attempts, 1);
});

test('부르기: 네트워크 오류 · 200 인데 JSON 아님', async () => {
  const c = clock();
  const r1 = await callGemini(opts(async () => Promise.reject(new TypeError('[가짜] 연결 실패')), c));
  assert.deepEqual(r1.failure, { reason: 'error', code: 'network' });
  const r2 = await callGemini(opts(async () => ({ status: 200, text: async () => '<html>' }), c));
  assert.deepEqual(r2.failure, { reason: 'error', code: 'bad_response_json' });
});
