/**
 * 실제 AI 시험 12-28 C1(개강반) · A1(입시정보) 채점 — 가짜 제미나이(실제 AI 부르지 않음).
 *   C1: 메모에 없는 "~학생에게 잘 맞습니다"가 광고처럼 읽혔다 → 지시문은 입력에 대상 말이 있을 때만, 서버 검사 unsupported_fit 은 막지 않고 알린다(개강반만 — PR 433 채점: 막으면 메모대로 쓴 글까지 막힌다).
 *   A1: 자료에 없는 "통과하면"(지시문 예문이 옮겨 옴) → 예문을 순서만 말하는 문장으로.
 * 고치기 전 코드에서는 단언으로 떨어진다(새 이름은 모듈 이름 공간에서 꺼내고, 새 모듈은 바로 부르지 않는다).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './handler.ts';
import * as prompt from './prompt.ts';
import * as screen from '../../../src/lib/admin/ai-write.ts';
import { leftoverHits } from '../../../src/lib/admin/ai-sources.ts';
import { toneCheck } from '../../../src/lib/tone.ts';
import * as cases from './fit-cases-1228.mjs';
import { LIVE_DRAFTS_2026_12_09 } from '../../../src/lib/__tests__/ai-live-drafts.mjs';

// 새 이름(warnTitle)은 모듈째 불러와 꺼낸다: 이름이 없는 옛 코드에서도 파일이 불러와지고 단언으로 떨어지게
const { hitLine, readResponse } = screen;
const POSTS = { 7: { center_id: 'songdo', template: 'class_open' }, 122: { center_id: 'songdo', template: 'general_notice' }, 123: { center_id: 'songdo', template: 'event_notice' } };
const deps = (out, finishes = []) => ({
  env: { AI_WRITE_MODE: 'live', GEMINI_API_KEY: '[가짜]', AI_WRITE_TEMPLATES: 'general_notice,event_notice,class_open' },
  userId: async () => 'u',
  admin: async () => ({ role: 'manager', center_id: 'songdo' }),
  centerName: async () => '송도센터',
  post: async (p) => POSTS[p] ?? null,
  schoolNames: async () => [],
  begin: async () => ({ data: { run_id: 1, tries_left: 2 }, error: null }),
  finish: async (a) => (finishes.push(a), { error: null }),
  fetch: async () => ({
    status: 200,
    text: async () => JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(out) }] }, finishReason: 'STOP', index: 0 }] }),
  }),
  now: () => 0,
  sleep: async () => {},
  log: () => {},
});
const send = async (sent, out, finishes) => (await handle('POST', 'Bearer t', async () => sent, deps(out, finishes))).body;

/** 실제 시험 C1 의 입력(지어낸 것 — 대상 말 없음)과 AI 가 쓴 글 그대로 */
const C1_CLASSES = [
  { subject: '수학', desc: '교과서 개념을 자기 말로 설명해 보며 익힙니다' },
  { subject: '과학', desc: '실험 결과를 표와 그래프로 정리하고 까닭을 적습니다' },
];
const C1_MEMO = [
  '봄학기 개강을 맞아 수학 반과 과학 반을 새로 엽니다.',
  '수학 반은 풀이 과정을 공책에 쓰고 틀린 문제를 다시 풀어 봅니다.',
  '과학 반은 실험을 하고 나서 결과를 글로 정리합니다.',
  '상담을 먼저 하고 반을 정합니다.',
].join('\n');
const C1_OUT = {
  title: '송도센터 봄학기 개강 수학 과학 반 안내',
  summary: '개념을 말로 익히는 수학과 실험 결과를 정리하는 과학 반을 새로 엽니다. 상담으로 알맞은 반을 정하실 수 있습니다.',
  paragraphs: [
    '송도센터에서 봄학기 개강을 맞아 수학 반과 과학 반을 새로 엽니다. 수학 반은 교과서 개념을 자기 말로 설명해 보며 익히는 수업입니다. 풀이 과정을 공책에 적고 틀린 문제를 다시 풀어 보니 꼼꼼히 공부하려는 학생에게 잘 맞습니다.',
    '과학 반에서는 실험을 하고 나서 결과를 글로 정리합니다. 결과를 표와 그래프로 나타내고 까닭을 적는 수업이라 탐구 과정을 차근차근 익히고 싶은 학생에게 좋습니다.',
    '상담을 먼저 하고 학생에게 알맞은 반을 정합니다. 아이에게 잘 어울리는 반을 찾고 싶으시면 편하게 상담을 받아 주시면 좋습니다.',
  ],
};
const sent = (over = {}) => ({ template: 'class_open', center_id: 'songdo', post_id: 7, data: { classes: over.classes ?? C1_CLASSES }, memo: over.memo ?? C1_MEMO, ...(over.again ? { again_reason: over.again } : {}) });
const withLine = (line) => ({ title: '개념을 말로 풀어 보는 수학 반', summary: '풀이를 공책에 쓰고 다시 풀어 보는 수학 반입니다.', paragraphs: ['교과서 개념을 자기 말로 설명해 봅니다.', line] });
/** 추천 말 알림(막는 hits 에 있어도 찾는다 — 막지 않는지는 통과 단언이 본다) */
const fits = (b) => [...(b.tone_warns ?? []), ...(b.hits ?? [])].filter((h) => h.rule === 'unsupported_fit');
/** 이름 물음이 나오면 모두 "이름 아님"으로 답한다(시험 입력에 사람 이름 없음) */
async function ask(body, out, finishes) {
  const b = await send(body, out, finishes);
  return b.reason === 'confirm' ? send({ ...body, name_answers: { names: [], not_names: b.suspects.map((s) => s.text) } }, out, finishes) : b;
}

test('실제 응답 C1: 메모에 없는 추천 말 두 문장을 알리되 막지 않는다, "학생에게 알맞은 반을 정합니다"는 알리지 않는다', async () => {
  const finishes = [];
  const b = await ask(sent(), C1_OUT, finishes);
  assert.equal(b.ok, true, JSON.stringify(b.hits));
  assert.deepEqual(fits(b).map((h) => [h.field, h.match, h.level]), [
    ['body', '꼼꼼히 공부하려는 학생에게 잘 맞습니다', 'warn'],
    ['body', '익히고 싶은 학생에게 좋습니다', 'warn'],
  ]);
  assert.ok(fits(b)[0].sentence.endsWith('꼼꼼히 공부하려는 학생에게 잘 맞습니다.'));
  // 검사 결과 · 기록은 통과 그대로(알림은 tone_warns 에만)
  assert.equal(b.checks.passed, true);
  assert.ok(!JSON.stringify(b.checks).includes('unsupported_fit'));
  assert.deepEqual([finishes[0].p_outcome, finishes[0].p_checks.passed, finishes[0].p_checks.hits.length], ['passed', true, 0]);
});

test('실제 응답 12-09 개강반: 입력에 대상 말이 없으면 "~학생에게 알맞습니다 · 권합니다 · 위한 과정" 글을 모두 알린다', async () => {
  const open = LIVE_DRAFTS_2026_12_09.filter((d) => d.label.startsWith('학급개설안내'));
  const got = [];
  for (const d of open) if (fits(await ask(sent(), { title: d.title, summary: d.summary, paragraphs: d.body.split('\n\n') })).length) got.push(d.no);
  // 02 는 추천 말이 없는 글이다
  assert.deepEqual(got, ['01', '03', '04', '09', '10', '11', '12', '17', '18', '19', '20']);
});

test('화면: 추천 말만 있으면 통과라 [이 글 쓰기]가 열리고, 남은 걸린 문장 검사(확인 요청 · 공개 막음)에도 걸리지 않는다', async () => {
  const r = readResponse(await ask(sent(), withLine('꼼꼼히 공부하려는 학생에게 잘 맞습니다.')), 200, [], undefined, { template: 'class_open' });
  assert.equal(r.kind, 'passed', JSON.stringify(r.hits));
  assert.equal(r.toneWarns.filter((h) => h.rule === 'unsupported_fit').length, 1);
  const now = { title: r.draft.title, summary: r.draft.summary, body: r.draft.body };
  assert.deepEqual(leftoverHits({ run_id: 1, run_ids: [1], ...now, passed: true, hits: [] }, now), []);
});

test('다른 걸림으로 막힌 글: 막는 걸림에는 추천 말이 없고, 추천 말은 알림으로만 — 그 문장을 남겨도 확인 요청이 열린다', async () => {
  const b = await ask(sent(), withLine('토요일에 수업합니다. 꼼꼼히 공부하려는 학생에게 잘 맞습니다.'));
  assert.equal(b.reason, 'rejected');
  assert.ok(b.hits.length > 0 && !b.hits.some((h) => h.rule === 'unsupported_fit'), JSON.stringify(b.hits));
  assert.equal(b.tone_warns.filter((h) => h.rule === 'unsupported_fit').length, 1);
  const r = readResponse(b, 200, [], undefined, { template: 'class_open' });
  const fixed = { title: r.draft.title, summary: r.draft.summary, body: r.draft.body.replace('토요일에 수업합니다. ', '') };
  assert.ok(fixed.body.includes('잘 맞습니다'));
  assert.deepEqual(leftoverHits({ run_id: 1, run_ids: [1], ...r.draft, passed: false, hits: r.hits.map((h) => ({ ...h, label: '' })) }, fixed), []);
});

test('추천 말의 여러 꼴을 알린다(제목 · 요약 포함) — 모두 막지 않는다', async () => {
  for (const line of [
    '기초를 다지고 싶은 학생에게 추천합니다.',
    '발표를 어려워하는 학생에게도 도움이 됩니다.',
    '혼자 공부하기 힘든 학생을 위한 수업입니다.',
    '도형 문제에서 자주 막히는 학생이라면 들어 보시길 권합니다.',
    '실험을 좋아하는 학생이 듣기 좋은 수업입니다.',
    '생각을 글로 쓰고 싶은 학생에게 맞춘 수업입니다.',
    '꼼꼼히 공부하려는 학생에게 알맞은 반을 새로 엽니다.',
    '기초를 다지고 싶은 학생에게 꼭 필요한 수업입니다.',
  ]) {
    const b = await ask(sent(), withLine(line));
    assert.equal(fits(b).length, 1, `${line} ${JSON.stringify(b)}`);
    assert.equal(b.ok, true, line);
  }
  const t = await ask(sent(), { ...withLine('풀이를 공책에 씁니다.'), summary: '꼼꼼히 공부하려는 학생에게 맞는 수학 반입니다.' });
  assert.deepEqual(fits(t).map((h) => h.field), ['summary']);
});

test('추천이 아닌 문장은 알리지 않는다(대상 말이 없는 입력에서도)', async () => {
  for (const line of [
    '상담을 먼저 하고 학생에게 알맞은 반을 정합니다.',
    '상담을 받은 학생에게 알맞은 반을 정해 드립니다.',
    '학생에게 맞는 반을 상담에서 함께 찾습니다.',
    '먼저 푼 학생에게 좋은 질문을 던집니다.',
    '막힌 학생에게 맞춰 설명을 다시 합니다.',
    '진도가 늦은 학생에게 맞는 속도로 설명합니다.',
    '먼저 끝낸 학생에게 필요한 문제를 따로 줍니다.',
    '수업을 마친 학생에게 도움이 될 질문을 적어 줍니다.',
    '질문이 있는 학생에게 풀이를 다시 보여 줍니다.',
    '학생이 풀이를 말로 설명하고 틀린 곳을 스스로 찾습니다.',
    '실험을 마친 학생이 결과를 글로 정리합니다.',
    '틀린 문제는 다시 풀어 보면 좋습니다.',
    '간담회에서는 학생에게 맞는 공부 방법을 이야기합니다.',
    '수업에 빠진 학생을 위해 보충 수업을 엽니다.',
    '처음 오시는 분께는 진단 테스트를 먼저 권합니다.',
  ]) {
    const b = await ask(sent(), withLine(line));
    assert.deepEqual(fits(b), [], line);
    assert.equal(b.ok, true, `${line} ${JSON.stringify(b.hits)}`);
  }
});

test('메모가 받치는 추천은 알리지 않는다 — 메모의 여러 꼴', async () => {
  const wrong = '계산에서 자주 틀리는 학생에게 잘 맞습니다.';
  for (const [memo, line = wrong] of [
    ['계산에서 자주 틀리는 학생에게 맞는 반입니다.'],
    ['계산 실수가 잦은 학생'],
    ['대상: 계산이 느린 경우'],
    ['계산에 자신 없는 아이들 추천'],
    ['계산이 약한 친구들을 위한 반'],
    ['수포자 환영'],
    ['수학이 처음인 학생도 들을 수 있어요', '수학을 처음 배우는 학생에게 잘 맞습니다.'],
    ['초보용 수업', '수학을 처음 배우는 학생에게 잘 맞습니다.'],
    ['계산 연습을 하고 싶은 분께 권해 주세요'],
    ['중위권 학생 위주로 봅니다'],
    ['연산 보충을 원하는 경우 좋음'],
    ['계산이 어려운 학생이라면 상담부터'],
    ['누구나 들을 수 있음'],
  ]) {
    const b = await ask(sent({ memo: `수학 반을 새로 엽니다.\n${memo}` }), withLine(line));
    assert.deepEqual(fits(b), [], memo);
    assert.equal(b.ok, true, `${memo} ${JSON.stringify(b)}`);
  }
  const line = wrong;
  // 견줌: 같은 문장도 메모에 대상 말이 없으면 알린다(반을 정하는 일 · 상담 환영은 대상 말이 아니다)
  for (const memo of ['수학 반을 새로 엽니다.', '상담 뒤 알맞은 반을 정합니다.', '상담을 환영합니다.']) assert.equal(fits(await ask(sent({ memo }), withLine(line))).length, 1, memo);
});

test('입력이 받치는 추천은 알리지 않는다 — 한 줄 설명 · 고칠 점에 적은 때도', async () => {
  const line = '계산에서 자주 틀리는 학생에게 잘 맞습니다.';
  for (const desc of ['계산 실수가 잦은 학생을 위한 반', '계산이 약한 학생에게 맞춘 연습', '계산이 어려운 학생 대상']) {
    const b = await ask(sent({ classes: [{ subject: '과학', desc: '' }, { subject: '수학', desc }] }), withLine(line));
    assert.equal(b.ok, true, `${desc} ${JSON.stringify(b)}`);
    assert.deepEqual(fits(b), [], desc);
  }
  const again = await ask(sent({ again: '계산이 약한 학생에게 맞는다는 말을 넣어 주세요' }), withLine(line));
  assert.equal(again.ok, true, JSON.stringify(again));
  assert.deepEqual(fits(again), []);
  // 빼 달라는 고칠 점은 근거가 아니다
  for (const text of ['잘 맞습니다 같은 추천 말을 빼 주세요', '학생에게 맞는다는 말은 쓰지 마세요']) assert.equal(fits(await ask(sent({ again: text }), withLine(line))).length, 1, text);
});

/** 고정 묶음(지어낸 메모 · 문장 — fit-cases-1228.mjs)을 서버 처리 전체로 돌린다. 어긋난 것을 모두 모아 한 번에 보인다 */
for (const [name, list, want] of [
  ['상관없는 메모 → 알린다', cases.UNRELATED, 1],
  ['메모가 받치는 추천 → 알리지 않는다', cases.SUPPORTED, 0],
  ['메모의 대상과 다른 대상 → 알린다', cases.OTHER_TARGET, 1],
  ['빼 달라는 고칠 점 → 알린다', cases.DROP_ASKS, 1],
  ['추천 말에 상담 · 진단 테스트가 함께 든 문장 → 알린다', cases.WITH_OFFER, 1],
  ['반 추천이 아닌 안내 → 알리지 않는다', cases.NOT_FIT, 0],
])
  test(`고정 묶음: ${name}`, async () => {
    const off = [];
    for (const c of list) {
      const b = await ask(sent({ memo: `수학 반을 새로 엽니다.\n${c.memo ?? ''}`, classes: [{ subject: '수학', desc: '' }], again: c.again }), withLine(c.line));
      const n = fits(b).length;
      assert.ok(n === 0 || fits(b).every((h) => h.level === 'warn'), '알림이 막음으로 나옴');
      if ((n === want) === Boolean(c.known)) off.push(`${c.memo ?? c.again ?? ''} | ${c.line}`);
    }
    assert.deepEqual(off, [], `${list.length}개 가운데 ${off.length}개 어긋남`);
  });

test('개강반만: 일반 공지 · 설명회는 같은 문장이어도 새 규칙에 걸리지 않는다', async () => {
  const line = '꼼꼼히 공부하려는 학생에게 잘 맞습니다.';
  const general = await ask({ template: 'general_notice', center_id: 'songdo', post_id: 122, data: {}, memo: '자습실을 새로 꾸몄습니다.' }, withLine(line));
  const event = await ask({ template: 'event_notice', center_id: 'songdo', post_id: 123, data: { kind: 'briefing', topics: [] }, memo: '수학 공부 방법을 이야기합니다.' }, withLine(line));
  for (const b of [general, event]) {
    assert.equal(b.ok, true, JSON.stringify(b));
    assert.deepEqual(fits(b), []);
  }
});

test('운영실 화면 문구: 규칙 코드가 아니라 쉬운 말 한 줄로, 머리줄은 막지 않는다고 말한다', async () => {
  const [h] = fits(await ask(sent(), C1_OUT));
  assert.ok(h, '걸린 곳이 없음');
  assert.equal(
    hitLine(h),
    '본문 · 추천 말: "꼼꼼히 공부하려는 학생에게 잘 맞습니다" — 메모에 없는 추천 말이 있는지 확인해 주세요.',
  );
  assert.equal(typeof screen.warnTitle, 'function', '머리줄 함수가 없음');
  const { warnTitle } = screen;
  assert.equal(warnTitle([h]), '확인할 곳 1곳 — 쓰기 · 공개는 막지 않습니다');
  // 말투 경고만 있으면 머리줄은 전과 같다
  assert.equal(warnTitle([{ rule: 'title_end' }]), '말투 참고 1곳 — 고치면 더 자연스럽습니다(쓰기 · 공개는 막지 않습니다)');
});

test('지시(개강반): 대상 · 추천은 입력에 있을 때만, 요약 한 문장 60자, 호칭 · 빈말 · 되풀이 · 제목 — 응답 모양도 같게', () => {
  const s = prompt.systemInstruction('class_open');
  assert.ok(!s.includes('누구에게 맞는지'), '옛 지시가 남음');
  for (const want of ['메모나 한 줄 설명에 적혀 있을 때만 적힌 뜻 그대로 옮긴다', '추천 말을 지어 쓰지 않고', '60자 이내의 한 문장', '학생을 "아이"로 부르지 않는다', '"차근차근", "편하게"', '말만 바꿔 되풀이하지 않는다', '제목은 센터 이름으로 시작하거나 "안내"로 끝내지 않고', 'summary 는 60자 이내 한 문장'])
    assert.ok(s.includes(want), want);
  assert.ok(!s.includes('120자'), '요약 길이가 두 가지로 적힘');
  assert.match(prompt.responseSchemaFor('class_open').properties.summary.description, /한 문장.*60자 이내/);
  // 지시의 한 문장 · 60자는 말투 검사와 같은 기준이다: C1 요약은 그 경고 둘에 걸렸다
  const warns = (summary) => toneCheck({ title: '개념을 말로 푸는 수학 반', summary, body: '풀이를 공책에 씁니다.' }, { source: 'ai' }).hits.map((h) => h.rule).filter((r) => r.startsWith('summary_'));
  assert.deepEqual(warns(C1_OUT.summary), ['summary_long', 'summary_multi']);
});

test('지시(설명회 · 일반 공지): 함께 쓰던 요약 줄 · 답하는 모양은 글자 그대로, 개강반 지시는 들어가지 않는다', () => {
  for (const t of ['event_notice', 'general_notice']) {
    const s = prompt.systemInstruction(t);
    assert.ok(
      s.split('\n').includes('요약은 본문 첫 문장을 되풀이하지 않는다. 요약은 글 목록에서 이 글을 고르게 하는 한 줄이다. 본문 전체에서 다루는 내용(어떤 수업 · 자리인지, 누구에게 맞는지)을 묶어 다른 말로 쓴다.'),
      t,
    );
    assert.ok(s.includes('summary 는 120자 이내 한 줄, paragraphs'), t);
    assert.ok(!s.includes('추천 말을 지어 쓰지 않고') && !s.includes('"아이"로 부르지'), t);
    assert.equal(prompt.responseSchemaFor(t), prompt.RESPONSE_SCHEMA, t);
  }
});

test('지시(입시정보): 예문에 "통과하면" 조건이 없고, 자료에 없는 조건 · 순서를 더하지 않게 한다', () => {
  const s = prompt.systemInstruction('admission_info');
  assert.ok(!s.includes('통과하면 면접으로'), '옛 예문이 남음');
  assert.ok(s.includes('자료에 순서만 있으면 순서만 쓰고, 자료에 없는 조건("통과하면", "합격하면" 같은 말)이나 순서를 더하지 않는다'), s);
  assert.ok(s.includes('→ "서류 평가를 먼저 하고, 이어서 면접을 봅니다."'), s);
});
