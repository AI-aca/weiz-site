/**
 * 실제 AI 시험 12-23 에서 찾은 문제(총괄 지시 msg_35574e309048 1 · 2)를 그 응답 그대로 다시 돌려 본다(가짜 제미나이 — 실제 AI 부르지 않음).
 *   1. L1 소식지: 사람이 넣은 일정 이름 "봄학기 개강" · 카드 설명 "지난 학기"가 AI 글을 막았다(term_word 개강하고 · relative_date 지난 학기)
 *   2. G1 일반 공지: 메모의 "겨울방학 동안 … 바뀝니다"가 "잠시 바뀝니다"가 되어 기간이 빠졌다(지시 2번이 "방학"을 막았고, 검사도 막았다)
 * 고치기 전 코드에서는 단언으로 떨어진다(새 이름은 모듈 이름 공간에서 꺼낸다 — 불러오기 오류가 아니게).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './handler.ts';
import * as prompt from './prompt.ts';
import * as request from './request.ts';
import * as screen from '../../../src/lib/admin/ai-write.ts';
import { G1_OUT, G1_SENT, L1_RAW, L1_SENT } from './live-1223.fixture.mjs';

const ENV = { AI_WRITE_MODE: 'live', GEMINI_API_KEY: '[가짜]', AI_WRITE_TEMPLATES: 'general_notice,event_notice,newsletter' };
const POSTS = { 122: { center_id: 'songdo', template: 'general_notice', category: '일반 공지' }, 125: { center_id: 'songdo', template: 'newsletter', category: '소식지' } };

const geminiOk = (obj) => ({
  status: 200,
  text: async () =>
    JSON.stringify({
      candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 400, thoughtsTokenCount: 900 },
    }),
});

function world(reply) {
  const w = { begins: [], finishes: [], fetches: [] };
  w.deps = {
    env: ENV,
    userId: async (h) => (h === 'Bearer t-songdo' ? 'u-songdo' : null),
    admin: async (id) => (id === 'u-songdo' ? { role: 'manager', center_id: 'songdo' } : null),
    centerName: async (c) => ({ songdo: '송도센터' })[c] ?? null,
    post: async (p) => POSTS[p] ?? null,
    schoolNames: async () => [],
    begin: async (a) => {
      w.begins.push(a);
      return { data: { run_id: 139, tries_left: 2 }, error: null };
    },
    finish: async (a) => {
      w.finishes.push(a);
      return { error: null };
    },
    fetch: async (u, init) => {
      w.fetches.push(JSON.parse(init.body));
      return reply;
    },
    now: () => 0,
    sleep: async () => {},
    log: () => {},
  };
  return w;
}
const call = (w, body) => handle('POST', 'Bearer t-songdo', async () => body, w.deps).then((r) => r.body);
const blocks = (b) => [...(b.hits ?? []).filter((h) => h.level !== 'warn'), ...(b.checks?.hits ?? []).filter((h) => h.level !== 'warn')].map((h) => `${h.rule}:${h.match}`);

// ── 1. L1 소식지 ─────────────────────────────

test('실제 시험 12-23 L1 소식지: 사람이 넣은 "봄학기 개강"(일정) · "지난 학기"(카드 설명 · 자료 글)로 쓴 AI 글은 막지 않는다 — 허용 출처가 남는다', async () => {
  const w = world(geminiOk(L1_RAW));
  const b = await call(w, L1_SENT);
  assert.equal(w.fetches.length, 1, '제미나이를 한 번 부름');
  assert.deepEqual(blocks(b), [], JSON.stringify(b.hits ?? b.checks));
  assert.equal(b.ok, true, JSON.stringify({ reason: b.reason, code: b.code }));
  assert.equal(b.kind, 'draft');
  const allowed = (b.allowed ?? []).map((a) => `${a.match}<${a.source}`);
  assert.ok(allowed.includes('개강하고<주요 일정 1줄'), allowed.join(' / '));
  // 카드 1 설명(사람이 쓴 칸)에 있으므로 노란 표시(fromReference) 아님
  assert.ok((b.allowed ?? []).some((a) => a.match === '지난 학기' && a.source === '소식 카드 1' && a.fromReference === false), allowed.join(' / '));
  assert.equal(w.finishes[0].p_outcome, 'passed');
});

test('실제 시험 12-23 L1 소식지: 입력에 없는 때 말 · 학사 낱말은 그대로 막는다("다음 학기" · "개학" — "종강"은 일정 갈래 이름 "개강·종강"이 근거 줄에 들어가 허용된다)', async () => {
  const raw = structuredClone(L1_RAW);
  raw.draft.news[0].sentences[0].text = '중등 반 학생을 대상으로 다음 학기에 배울 개념을 짧게 확인하는 진단 평가를 봅니다.';
  raw.draft.news[1].sentences[0].text = '자습실은 개학 뒤에도 엽니다.';
  const b = await call(world(geminiOk(raw)), L1_SENT);
  assert.equal(b.ok, false);
  const got = blocks(b);
  assert.ok(got.includes('relative_date:다음 학기'), got.join(' / '));
  assert.ok(got.includes('term_word:개학'), got.join(' / '));
  assert.ok(!got.includes('term_word:개강'), got.join(' / '));
});

// ── 2. G1 일반 공지 ─────────────────────────────

/** G1 받은 글에서 빠진 기간을 메모 그대로 되살린 글(고친 지시가 바라는 모양) */
const G1_KEEP = {
  title: G1_OUT.title,
  summary: G1_OUT.summary,
  paragraphs: [
    '겨울방학 동안 송도센터의 수업 시간이 바뀝니다. 방학에는 낮 시간 수업이 늘어 반마다 시작이 앞당겨지니, 따로 보내 드리는 반별 시간표를 확인해 주세요. 방학이 끝나면 학기 중 시간표로 돌아갑니다.',
    G1_OUT.paragraphs[1].replace('자습실은 평소처럼', '방학 중에도 자습실은 평소처럼'),
  ],
};

test('실제 시험 12-23 G1 일반 공지: 메모에 적힌 기간("겨울방학 동안" · "방학 중에도" · "방학이 끝나면")을 그대로 쓴 글은 통과하고, 허용 출처는 메모', async () => {
  const w = world(geminiOk(G1_KEEP));
  const b = await call(w, G1_SENT);
  assert.deepEqual(blocks(b), [], JSON.stringify(b.hits ?? b.checks));
  assert.equal(b.ok, true);
  assert.ok(b.body.startsWith('겨울방학 동안'), b.body);
  const allowed = (b.allowed ?? []).map((a) => `${a.token}<${a.source}`);
  assert.ok(allowed.includes('겨울방학<메모') && allowed.includes('방학<메모'), allowed.join(' / '));
  // 실제로 받은 글(기간이 빠진 글)도 그대로 통과(새 규칙이 다른 것을 막지 않음)
  const was = await call(world(geminiOk(G1_OUT)), G1_SENT);
  assert.equal(was.ok, true, JSON.stringify(was.hits));
});

test('실제 시험 12-23 G1 일반 공지: 메모에 없는 학사 낱말 · 때 말은 그대로 막는다(메모에서 "겨울방학"을 뺀 글)', async () => {
  const memo = G1_SENT.memo.replace('겨울방학 동안 ', '').replace(/방학[에 중이]+[는도]?\s?/g, '');
  assert.ok(!/방학/.test(memo), memo);
  const b = await call(world(geminiOk(G1_KEEP)), { ...G1_SENT, memo });
  assert.equal(b.ok, false);
  assert.ok(blocks(b).some((x) => x.startsWith('term_word:') && x.includes('방학')), blocks(b).join(' / '));
});

test('실제 시험 12-23 G1 지시: 일반 공지 · 설명회 때 규칙은 메모에 적힌 기간을 빼거나 "잠시"로 바꾸지 말라고 하고, "방학"을 통째로 막지 않는다(학급개설안내 · 입시정보는 그대로)', () => {
  assert.equal(typeof prompt.NOTICE_TIME_RULE, 'string', 'prompt.ts NOTICE_TIME_RULE 없음');
  for (const t of ['general_notice', 'event_notice']) {
    const s = prompt.systemInstruction(t);
    assert.ok(s.includes(prompt.NOTICE_TIME_RULE), t);
    assert.match(s, /메모에 적힌 기간 · 때\(예: "겨울방학 동안"/);
    assert.match(s, /"잠시" · "당분간"으로 바꾸지 말고/);
    assert.ok(!s.includes('"올해", "방학", "개강", "종강"도 쓰지 않는다'), t);
  }
  assert.ok(prompt.systemInstruction('class_open').includes(prompt.CLASS_OPEN_TIME_RULE));
  assert.ok(prompt.systemInstruction('admission_info').includes('"내년", "방학"도 쓰지 않는다'));
});

test('실제 시험 12-23 G1 화면 재검사: 화면 buildRequest 의 allowTerms 가 서버 noticeAllowTerms 와 같고, 화면 재검사도 기간을 살린 글을 통과시킨다', () => {
  assert.equal(typeof request.noticeAllowTerms, 'function', 'request.ts noticeAllowTerms 없음');
  const built = screen.buildRequest({ template: 'general_notice', center_id: 'songdo', post_id: 122, templateData: {}, memo: G1_SENT.memo });
  const parsed = request.parseRequest(built.request);
  assert.equal(parsed.ok, true);
  assert.deepEqual(built.allowTerms, request.noticeAllowTerms(request.maskRequest(parsed.value, '송도센터')));
  const ok = { ok: true, run_id: 5, title: G1_KEEP.title, summary: G1_KEEP.summary, body: G1_KEEP.paragraphs.join('\n\n'), checks: { passed: true, hits: [] }, tries_left: 2 };
  const r = screen.readResponse(ok, 200, [], screen.noAnswers(), { template: 'general_notice', allowTerms: built.allowTerms });
  assert.equal(r.kind, 'passed', JSON.stringify(r.hits ?? r));
});
