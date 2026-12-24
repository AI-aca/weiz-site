/**
 * ai-extract 말투 갈래 시험(docs/19 · tone-v5 — 원장님 결정 2026-12-22 "공지는 1번, 센터 이야기는 2번"). 네트워크 · 키 없음.
 * 지시문 [문체]가 글 종류별 갈래를 따르는지, 맞대기 검사(verifyExtract)가 같은 갈래로 toneCheck 를 거는지, 가짜 응답이 그 길을 지나는지 본다.
 *
 * 이 시험은 고치기 전에도 있던 겉면(systemInstruction · geminiRequestBody · verifyExtract · fakeFetch · config)만 부른다(채점 #320 −1).
 * 새로 생긴 이름(genreOfKind · toneBlockOf · mixedOdd · *_TONE_RULE)을 들여오지 않으므로, 동작을 옛 것으로 되돌리면
 * 들여오기 오류(SyntaxError)가 아니라 6개 시험 모두 assertion 으로 떨어진다.
 * 실행: node --test supabase/functions/ai-extract/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ENDINGS, toneCheck } from '../_shared/tone.ts';
import { BUILD, KINDS, PROMPT_VERSION } from './config.ts';
import { fakeFetch } from './fake.ts';
import { geminiRequestBody, systemInstruction } from './prompt.ts';
import { maskSource, parseRequest } from './request.ts';
import { verifyExtract } from './verify.ts';
import { M1, reply } from './test-fixtures.mjs';

const BASE = '2026-12-12';
const memoCtx = (text) => ({ source: 'memo', text, base: BASE, ourNames: ['송도센터'] });
const STORY = ['class_look', 'study_note', 'center_misc'];
/** 요점 하나씩 넣어 맞대기 검사 — 뺀 것의 [자리, 걸림] */
const dropsOf = (kind, texts) =>
  verifyExtract(reply({ kind_suggest: kind, points: texts.map((text) => ({ text, quotes: [] })) }), memoCtx(M1)).dropped.map((d) => [d.where, d.rule]);

test('지시문 [문체]: 옛 "존댓말(합니다 · 습니다)로 짧고 담백하게" 대신 글 종류별 갈래 — 공지는 부드러운 합니다체, 센터 이야기는 해요체', () => {
  const s = systemInstruction();
  assert.equal(s.includes('존댓말(합니다 · 습니다)로 짧고 담백하게'), false, '12-22 기준 전의 또렷한 합니다체 지시');
  const tone = s.slice(s.indexOf('[문체]'));
  assert.ok(s.indexOf('[문체]') > s.indexOf('[제목 · 요점 · 단락 — 문장]'), '[문체]는 문장 규칙 뒤');
  assert.ok(tone.includes('부드러운 합니다체') && tone.includes('다정한 해요체'), '두 갈래');
  // 권유 꼴은 말투 기준(tone.ts ENDINGS.soft)과 같은 글자
  for (const soft of [...ENDINGS.soft, ENDINGS.request]) assert.ok(tone.includes(`"${soft}"`), soft);
  assert.ok(tone.includes('미리 예약해 주시면 좋습니다'));
  assert.ok(tone.includes('섞지 않는다'));
  for (const k of STORY) assert.ok(tone.includes(`${k}(`), k);
  assert.ok(tone.includes('말투 지시 때문에 자료에 없는 사실을 만들지 않는다'), '예문 속 사실은 말투만');
  // 지시문의 금지 부탁 어미 예는 맞대기 검사에서도 걸리는 꼴이어야 한다(지시와 검사가 어긋나지 않게)
  assert.ok(tone.includes('"~해 주시기 바랍니다"'));
  assert.deepEqual(dropsOf('general_notice', ['가짜 응답입니다. 준비물을 챙겨 주시기 바랍니다.']), [['points.0', 'request_ending']]);
});

test('판: 지시를 바꿨으니 프롬프트 판 · 설치본 표시를 올린다(설치본은 이름 찾기 고침 12-25-a)', () => {
  assert.equal(PROMPT_VERSION, 'ai-extract-2026-12-23-a');
  assert.equal(BUILD, 'ai-extract-build-2026-12-25-a');
  const r = parseRequest({ center_id: 'songdo', source: 'memo', text: M1 });
  assert.equal(r.ok, true);
  const body = geminiRequestBody(maskSource(r.value), null, { centerName: '송도센터', kindHint: null, today: BASE, thinkingLevel: 'low' });
  assert.ok(body.system_instruction.parts[0].text.includes('미리 예약해 주시면 좋습니다'), 'AI 에 보내는 글에 새 [문체]');
});

test('갈래: 수업 살펴보기 · 학습노트 · 센터 이모저모만 센터 이야기(해요체 요점이 남음), 나머지(free 포함)는 공지(해요체 요점을 뺌)', () => {
  const haeyo = '가짜 응답이에요. 학생들이 실험 결과를 표로 정리했어요.';
  assert.deepEqual(
    KINDS.filter((k) => dropsOf(k, [haeyo]).length === 0),
    STORY,
    '해요체를 남기는 글 종류',
  );
  for (const k of KINDS.filter((x) => !STORY.includes(x))) assert.deepEqual(dropsOf(k, [haeyo]), [['points.0', 'haeyo']], k);
});

test('맞대기 말투 검사: 공지 갈래는 반말(~했다)도 그 문장만 뺀다 — 옛 검사(갈래 없음)는 통과시켰다', () => {
  const banmal = '가짜 응답입니다. 새 반을 열었다.';
  assert.equal(toneCheck({ title: '', summary: '', body: banmal }, { source: 'ai' }).passed, true, '옛 검사(tone-v3 꼴)는 반말을 보지 않는다');
  const soft = '가짜 응답입니다. 자리가 넉넉하지 않아 미리 상담해 주시면 좋습니다.';
  const v = verifyExtract(reply({ kind_suggest: 'general_notice', points: [{ text: banmal, quotes: [] }, { text: soft, quotes: [] }] }), memoCtx(M1));
  assert.equal(v.passed, true);
  assert.deepEqual(v.dropped.map((d) => [d.where, d.rule]), [['points.0', 'banmal']]);
  assert.deepEqual(v.extracted.points.map((p) => p.text), [soft], '부드러운 합니다체는 남는다');
});

test('맞대기 말투 검사: 센터 이야기 갈래는 해요체를 남기고, 합니다체와 섞이면 적은 쪽 단락을 뺀다', () => {
  const haeyo = ['가짜 응답이에요. 학생들이 실험 결과를 표로 정리했어요.', '가짜 응답이에요. 서로 결과를 비교해 보며 이야기를 나눴어요.'];
  const formal = '가짜 응답입니다. 실험 도구를 정리했습니다.';
  const raw = reply({
    kind_suggest: 'center_misc',
    points: haeyo.map((text) => ({ text, quotes: [] })),
    sections: [{ heading: '가짜 응답 실험 시간', paragraphs: [formal], quotes: [] }],
  });
  const v = verifyExtract(raw, memoCtx(M1));
  assert.equal(v.passed, true, JSON.stringify(v).slice(0, 400));
  assert.deepEqual(v.extracted.points.map((p) => p.text), haeyo, '해요체 요점은 남는다(옛 검사는 haeyo 로 뺐다)');
  assert.deepEqual(v.dropped.map((d) => [d.where, d.rule]), [['sections.0.paragraphs.0', 'mixed_ending']]);
  // 같은 해요체가 공지 갈래면 빠진다
  const asNotice = verifyExtract({ ...raw, kind_suggest: 'general_notice' }, memoCtx(M1));
  assert.deepEqual(asNotice.dropped.map((d) => d.rule), ['haeyo', 'haeyo']);
  // 해요체만이면 아무것도 빼지 않는다
  assert.deepEqual(dropsOf('center_misc', haeyo), []);
  // 공지 갈래의 합니다체 여럿은 섞임으로 보지 않는다(문장마다 본다)
  assert.deepEqual(dropsOf('general_notice', [formal, formal]), []);
  assert.deepEqual(dropsOf('center_misc', ['가짜 응답이에요. 실험을 했다.']), [['points.0', 'banmal']], '이야기 갈래도 반말은 막는다');
});

/** 가짜 응답(AI_EXTRACT_MODE=fake)을 부른 그대로 맞대기 검사까지 */
async function fakeVerify(text) {
  const r = parseRequest({ center_id: 'songdo', source: 'memo', text });
  assert.equal(r.ok, true);
  const body = geminiRequestBody(maskSource(r.value), null, { centerName: '송도센터', kindHint: null, today: BASE, thinkingLevel: 'low' });
  const res = await fakeFetch('https://fake.invalid', { method: 'POST', headers: {}, body: JSON.stringify(body) });
  const raw = JSON.parse(JSON.parse(await res.text()).candidates[0].content.parts[0].text);
  return verifyExtract(raw, memoCtx(text));
}

test('가짜 응답: [가짜:반말] 은 반말 요점만 빠지고, [가짜:이야기] 는 센터 이모저모 해요체가 남고 섞인 합니다체 단락만 빠진다', async () => {
  const b = await fakeVerify(`${M1} [가짜:반말]`);
  assert.equal(b.passed, true);
  assert.deepEqual(b.dropped.map((d) => [d.where, d.rule]), [['points.0', 'banmal']]);
  assert.deepEqual(b.extracted.points.map((p) => p.text), ['가짜 응답입니다. 자리가 넉넉하지 않아 미리 상담해 주시면 좋습니다.']);

  const s = await fakeVerify(`${M1} [가짜:이야기]`);
  assert.equal(s.passed, true, JSON.stringify(s).slice(0, 400));
  assert.equal(s.extracted.kind_suggest, 'center_misc');
  assert.equal(s.extracted.points.length, 2);
  assert.deepEqual(s.dropped.map((d) => [d.where, d.rule]), [['sections.0.paragraphs.0', 'mixed_ending']]);
});
