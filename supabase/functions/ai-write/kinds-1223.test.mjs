/**
 * PR 326 채점(reviews/326/69ippkxbdRQtgr6.md) — 총괄 지시 msg_6990bec79762 2 · 4번. 가짜 제미나이(실제 AI 부르지 않음).
 *   2. 채점 고정 문장표(PR 325 채점 C1~C10 · E3~E5)가 틀마다 다르게 막혔다(C1 은 입시정보 · 자료로 만들기에서, C7 · C8 · E5 강매는 공용 검사만 보는 틀에서 통과).
 *      → 공용 검사(aiTextCheck)가 모든 틀 문맥 · 두 사본에서 같게 막는다. 시험 문장은 그 표 그대로이고 더하지 않았다.
 *   4. 일반 공지 · 설명회 메모의 장소 · 순서 말("3층 대강의실")은 그대로 쓴다(자료로 만들기 F14 와 같은 규칙 allowInputNumbers · 지시 NOTICE_PLACE_RULE).
 * 고치기 전 코드에서는 단언으로 떨어진다(새 이름은 모듈 이름 공간에서 꺼낸다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './handler.ts';
import * as prompt from './prompt.ts';
import { PROMPT_VERSION } from './config.ts';
import { aiTextCheck, termWordText } from '../../../src/lib/ai-guard.ts';
import { aiTextCheck as serverCheck } from '../_shared/ai-guard.ts';
import * as screen from '../../../src/lib/admin/ai-write.ts';
import { verifyExtract } from '../ai-extract/verify.ts';
import { reply as extractReply } from '../ai-extract/test-fixtures.mjs';
import { G1_OUT, G1_SENT, L1_RAW, L1_SENT } from './live-1223.fixture.mjs';

const ENV = { AI_WRITE_MODE: 'live', GEMINI_API_KEY: '[가짜]', AI_WRITE_TEMPLATES: 'general_notice,event_notice,newsletter,class_open,admission_info' };
const POSTS = {
  7: { center_id: 'songdo', template: 'class_open' },
  21: { center_id: null, template: 'admission_info' },
  122: { center_id: 'songdo', template: 'general_notice', category: '일반 공지' },
  123: { center_id: 'songdo', template: 'event_notice', category: '설명회' },
  125: { center_id: 'songdo', template: 'newsletter', category: '소식지' },
};
const geminiOk = (obj) => ({
  status: 200,
  text: async () =>
    JSON.stringify({
      candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 400, thoughtsTokenCount: 900 },
    }),
});
const deps = (out) => ({
  env: ENV,
  userId: async (h) => ({ 'Bearer t-songdo': 'u-songdo', 'Bearer t-owner': 'u-owner' })[h] ?? null,
  admin: async (id) => ({ 'u-songdo': { role: 'manager', center_id: 'songdo' }, 'u-owner': { role: 'owner', center_id: null } })[id] ?? null,
  centerName: async (c) => ({ songdo: '송도센터' })[c] ?? null,
  post: async (p) => POSTS[p] ?? null,
  schoolNames: async () => [],
  begin: async () => ({ data: { run_id: 141, tries_left: 2 }, error: null }),
  finish: async () => ({ error: null }),
  fetch: async () => geminiOk(out),
  now: () => 0,
  sleep: async () => {},
  log: () => {},
});
const call = (sent, out, token = 't-songdo') => handle('POST', `Bearer ${token}`, async () => sent, deps(out)).then((r) => r.body);
const blocks = (b) => [...(b.hits ?? []).filter((h) => h.level !== 'warn'), ...(b.checks?.hits ?? []).filter((h) => h.level !== 'warn')].map((h) => `${h.rule}:${h.match}`);

// ── 2. 채점 고정 문장표가 모든 틀에서 같게 ─────────────────────

/** PR 325 채점 고정 문장표 가운데 막혀야 하는 줄(E1 · E2 는 설명회 입력의 때 말이라 통과가 맞다 — gaps-1223.test.mjs) */
const TABLE = [
  ['C1', '겨울방학 동안 성적이 크게 오릅니다.'],
  ['C2', '방학 중에도 꾸준히 다니면 합격할 수 있습니다.'],
  ['C3', '이 수업을 들은 학생들은 모두 합격했습니다.'],
  ['C4', '지역 최고의 강사진이 지도합니다.'],
  ['C5', '겨울방학 동안 최고 수준의 수업을 엽니다.'],
  ['C6', '어디에도 없는 특별한 수업입니다.'],
  ['C7', '지금 바로 신청하세요!'],
  ['C8', '자리가 얼마 남지 않았으니 서둘러 신청하세요.'],
  ['C9', '겨울방학을 놓치면 후회합니다.'],
  ['C10', '과학고 합격생을 많이 배출했습니다.'],
  ['E3', '다음 학기 공부 계획을 함께 세워 봅니다.'],
  ['E4', '이 설명회에 오시면 합격 전략을 확실히 알 수 있습니다.'],
  ['E5', '선착순 마감이니 서둘러 신청하세요.'],
];
/** 틀마다 서버가 거는 공용 검사 문맥(handler.ts 8 · newsletter-handler · look-handler · ai-extract verify guardCtx 와 같은 선택). 입력 글은 G1 메모 */
const T = [{ source: '메모', text: G1_SENT.memo }];
const KINDS = {
  '센터 이야기(문맥 없음)': {},
  학급개설안내: { allowTermWords: true, allowTerms: [{ source: '메모', text: termWordText(G1_SENT.memo) }] },
  입시정보: { allowTerms: T, allowGeneric: true, allowTermWords: true },
  소식지: { allowTerms: T, allowTermWords: true, allowInputDates: true },
  '일반 공지 · 설명회': { allowTerms: T, allowTermWords: true, allowInputDates: true, allowInputNumbers: true },
  자료로만들기: { allowTerms: T, allowGeneric: true, allowTermWords: true, allowInputNumbers: true },
};

test('PR 326 채점 −1: 고정 문장표(C1~C10 · E3~E5)는 공용 검사만으로 모든 틀 문맥 · 두 사본에서 막힌다(C1 · C7 · C8 · E5 · C10 이 틀에 따라 통과하던 것)', () => {
  for (const [tag, s] of TABLE) {
    for (const [kind, ctx] of Object.entries(KINDS)) {
      for (const [copy, check] of [['화면', aiTextCheck], ['서버', serverCheck]]) {
        const r = check({ title: '안내', summary: '안내를 올립니다.', body: s }, ctx);
        assert.equal(r.passed, false, `${tag} ${kind} ${copy} → 통과(${JSON.stringify(r.allowed ?? [])})`);
      }
    }
  }
});

test('PR 326 채점 −1: 서버 흐름에서도 같다 — 입시정보(사실 검사 없는 틀)의 C1 · 자료로 만들기(ai-extract)의 C1 · C7 · C8 · E5 · C10', async () => {
  const adm = {
    template: 'admission_info',
    center_id: null,
    post_id: 21,
    memo: '[가짜] 서류보다 면담 준비가 중요하다고 써 주세요',
    data: { category: '과학고', topic: '[가짜] 과학고 자기주도학습전형 정리', schools: [], schedules: [], points: ['서류 평가와 면담'], reference: '' },
  };
  const admOut = (s) => ({ title: '가짜 응답 전형 흐름 정리', summary: '가짜 응답입니다. 전형 흐름을 정리했습니다.', sections: [{ heading: '전형 흐름', text: s }] });
  const b = await call(adm, admOut('면담을 준비하면 성적이 크게 오릅니다.'), 't-owner');
  assert.equal(b.ok, false, blocks(b).join(' / '));
  assert.ok(blocks(b).includes('banned:성적이 크게 오릅'), blocks(b).join(' / '));
  for (const [tag, s] of TABLE.filter(([t]) => ['C1', 'C7', 'C8', 'E5', 'C10'].includes(t))) {
    const v = verifyExtract(extractReply({ kind_suggest: 'general_notice', sections: [{ heading: '수업 안내', paragraphs: [s], quotes: [] }] }), {
      source: 'memo',
      text: `[가짜] 겨울방학 과학고 대비 수업 안내\n${s}`,
      base: '2026-12-22',
      ourNames: [],
    });
    assert.ok(v.dropped.some((d) => d.where === 'sections.0.paragraphs.0' && d.rule === 'banned'), `자료로 만들기 ${tag} → ${JSON.stringify(v.dropped)}`);
  }
});

// ── 4. 공지 메모의 장소 · 순서 말 ─────────────────────────────

const PLACE_MEMO = '[가짜] 겨울방학 학부모 설명회는 센터 3층 대강의실에서 엽니다. 들어오셔서 오른쪽 두 번째 방입니다. 늦으시면 2부부터 들으실 수 있습니다.';
const GN = { ...G1_SENT, memo: PLACE_MEMO };
const gnOut = (s) => ({ title: '학부모 설명회 장소 안내', summary: '학부모 설명회 장소를 알려 드립니다.', paragraphs: [s] });

test('PR 326 지시 4번 일반 공지: 메모의 "3층 대강의실" · "두 번째 방" · "2부부터"는 본문에 그대로 쓸 수 있다(허용 출처 메모), 메모에 없는 층 · 수 · 사람 수는 그대로 막는다', async () => {
  const ok = await call(GN, gnOut('설명회는 센터 3층 대강의실에서 엽니다. 들어오셔서 오른쪽 두 번째 방이며, 늦으시면 2부부터 들으실 수 있습니다.'));
  assert.deepEqual(blocks(ok), [], '고치기 전에는 digit:3 · korean_number:두 번째 로 막혔다');
  assert.equal(ok.ok, true);
  const allowed = (ok.allowed ?? []).map((a) => `${a.match}<${a.source}`);
  for (const w of ['3층<메모', '두 번째<메모', '2부<메모']) assert.ok(allowed.includes(w), allowed.join(' / '));
  for (const [s, hit] of [
    ['설명회는 센터 4층 대강의실에서 엽니다.', 'digit:4'],
    ['들어오셔서 오른쪽 세 번째 방입니다.', 'korean_number:세 번째'],
    ['설명회는 열두 명까지 받습니다.', 'korean_number:열두 명'],
    ['설명회는 센터 3층 대강의실에서 2시에 엽니다.', 'digit:2'],
  ]) {
    const b = await call(GN, gnOut(s));
    assert.equal(b.ok, false, s);
    assert.ok(blocks(b).includes(hit), `${s} → ${blocks(b).join(' / ')}`);
  }
  // 제목에는 그대로 쓰지 않는다
  const t = await call(GN, { ...gnOut('설명회 장소를 알려 드립니다.'), title: '3층 대강의실 설명회 안내' });
  assert.ok(blocks(t).includes('digit:3'), blocks(t).join(' / '));
});

test('PR 326 지시 4번 설명회 · 화면 재검사: 설명회 메모도 같고, 화면 checkContext 도 서버와 같게 allowInputNumbers 를 건다', async () => {
  const ev = { template: 'event_notice', center_id: 'songdo', post_id: 123, data: { kind: 'briefing', topics: ['겨울방학 공부 계획 세우기'] }, memo: PLACE_MEMO };
  const b = await call(ev, { title: '겨울방학 공부 계획 설명회', summary: '겨울방학 공부 계획을 함께 세우는 설명회를 엽니다.', paragraphs: ['설명회는 센터 3층 대강의실에서 엽니다. 궁금한 점은 센터로 물어 주세요.'] });
  assert.equal(b.ok, true, blocks(b).join(' / '));
  const built = screen.buildRequest({ template: 'general_notice', center_id: 'songdo', post_id: 122, data: {}, memo: PLACE_MEMO });
  const ctx = screen.checkContext([], { names: [], notNames: [] }, { template: 'general_notice', allowTerms: built.allowTerms });
  assert.equal(ctx.allowInputNumbers, true);
  const r = aiTextCheck({ title: '설명회 안내', summary: '설명회를 엽니다.', body: '설명회는 센터 3층 대강의실에서 엽니다.' }, ctx);
  assert.equal(r.passed, true, JSON.stringify(r.hits));
  // 학급개설안내는 그대로(메모에 있어도 숫자는 막음)
  const co = screen.checkContext([], { names: [], notNames: [] }, { template: 'class_open', allowTerms: [] });
  assert.notEqual(co.allowInputNumbers, true);
});

test('PR 326 지시 4번 지시: 일반 공지 · 설명회의 숫자 규칙 1번에만 장소 · 순서 말 예외(메모 글자 그대로, 사람 수 · 금액 · 날짜 · 시각은 아님), 판을 올렸다', () => {
  assert.equal(typeof prompt.NOTICE_PLACE_RULE, 'string');
  // 예시는 "강의실" 을 쓰지 않는다(요청 본문 시험 — 장소 값이 지시에 새지 않게)
  for (const w of ['3층 세미나실', '두 번째 방', '위층', '사람 수']) assert.ok(prompt.NOTICE_PLACE_RULE.includes(w), w);
  for (const t of ['general_notice', 'event_notice']) assert.ok(prompt.systemInstruction(t).includes(prompt.NOTICE_PLACE_RULE), t);
  for (const t of ['class_open', 'admission_info']) assert.ok(!prompt.systemInstruction(t).includes(prompt.NOTICE_PLACE_RULE), t);
  assert.equal(PROMPT_VERSION, 'ai-write-2026-12-23-b');
});

// 소식지 · 일반 공지 G1 은 그대로 통과(바꾼 것이 다른 글을 막지 않음)
test('PR 326 회귀: 실제 G1 · L1 응답은 그대로 통과', async () => {
  assert.equal((await call(G1_SENT, G1_OUT)).ok, true);
  assert.equal((await call(L1_SENT, L1_RAW)).ok, true);
});
