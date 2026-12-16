/**
 * AI 가 쓴 글의 이름 규칙(maskInput ctx.aiText — 수업 살펴보기 2판 뒤 총괄 결정).
 *   선생님 입력의 이름은 AI 로 보내기 전에 가려지므로 AI 글에 이름이 들어올 길은 사진에 적힌 이름뿐이다.
 *   AI 글에서는 이름 모양(성 · 이름 글자 + 이름 글자, 성 + 두 글자, 복성)만 묻고, 확실 · 알려진 이름 · 답한 이름은 그대로 가린다.
 *   ctx.aiText 를 주지 않으면 지금과 한 글자도 같다(선생님 입력 · 다른 글 종류).
 * 실행: node --test src/lib/__tests__/ai-guard-aitext.test.mjs. 시험 글의 이름은 모두 [가짜].
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskInput } from '../ai-guard.ts';

const sus = (text, aiText = 'prose', ctx = {}) => maskInput(text, { ...ctx, aiText }).suspects.map((s) => s.text);

// 잡는 쪽(가짜 이름): [문장, 칸 종류, 확실(가림) 이름 | null, 물을 낱말 | null]
const CATCH = [
  ['김가람 학생의 학습지가 책상에 놓여 있습니다.', 'prose', '김가람', null],
  ['학습지 위쪽에 박도윤 학생 이름이 적혀 있습니다.', 'copy', null, '박도윤'],
  ['학습지에 박도윤이라고 적혀 있습니다.', 'copy', null, '박도윤'],
  ['이름표에 박도윤이라고 적힌 모습', 'prose', null, '박도윤'],
  ['가람 양이 막대 양쪽에 추를 올렸습니다.', 'prose', null, '가람'],
  ['서연 학생이 결과를 발표했습니다.', 'prose', null, '서연'],
  ['민준이가 전구를 이어 밝기를 견주었습니다.', 'prose', null, '민준'],
  ['서연이는 표에 값을 적었습니다.', 'prose', null, '서연'],
  ['남궁가온 학생의 공책입니다.', 'prose', '남궁가온', null],
  ['최하은 양 손에 상장을 주었습니다.', 'prose', '최하은', null],
  ['원장 김카빈 드림', 'copy', null, '김카빈'],
  ['학습지에 도윤이라고 적혀 있음', 'copy', null, '도윤'],
  ['김○가 학생의 학습지', 'prose', '김○가', null],
];
// 묻지 않는 쪽: 1판 · 2판 헛물음 꼴과 같은 꼴
const QUIET = [
  ['자리마다 달라지는 높낮이를 눈으로 익혔습니다.', 'prose'],
  ['수증기가 식어 액화한 현상이라고 정리했습니다.', 'prose'],
  ['물체가 일정한 빠르기로 움직이는 운동이라고 설명했습니다.', 'prose'],
  ['공책을 펴고 연필로 필기하는 학생들의 모습', 'prose'],
  ['나무 막대 양쪽 끝에 금속 추를 올려 수평을 맞추는 모습', 'prose'],
  ['표가 있는 학습지에 손글씨가 적힌 모습', 'prose'],
  ['공책을 펴고 학생들이 서로 이야기하거나 정리한 핵심 내용은 무엇인가요?', 'prose'],
  ['막대자석 그림 양 끝에 동그라미가 그려져 있습니다.', 'prose'],
  ['표가 있는 학습지에 손글씨가 적힌 모습', 'copy'],
  ['맑은 날씨에 그림자 길이를 쟀습니다.', 'prose'],
];

test('AI 글 규칙 — 잡는 쪽: 성 + 두 글자 · 이름 모양 + 호칭/조사 · 가운데 가린 이름은 그대로 가리거나 묻는다', () => {
  for (const [text, mode, sure, ask] of CATCH) {
    const m = maskInput(text, { aiText: mode });
    if (sure) assert.ok(m.names.includes(sure) && !m.text.includes(sure), `${text} → ${JSON.stringify(m)}`);
    if (ask) assert.ok(m.suspects.some((s) => s.text.replace(/\s/g, '') === ask), `${text} → ${JSON.stringify(m.suspects)}`);
  }
});

test('AI 글 규칙 — 묻지 않는 쪽: 1판 · 2판 헛물음 꼴(높낮이 · 현상이라고 · 필기하는 학생 · 막대 양쪽 · 손글씨 · 펴고 학생 · 그림 양 끝)', () => {
  for (const [text, mode] of QUIET) assert.deepEqual(sus(text, mode), [], `${text} (${mode})`);
});

test('AI 글 규칙 — 두 글자 + 서술격은 사진 글자를 옮긴 칸(copy)에서만 묻는다 · 답한 이름 · 알려진 이름은 칸과 상관없이 가린다', () => {
  assert.deepEqual(sus('도윤이라고 적힌 이름표', 'prose'), []);
  assert.deepEqual(sus('도윤이라고 적힌 이름표', 'copy'), ['도윤']);
  assert.deepEqual(sus('현상이라고 적힌 제목', 'copy'), ['현상']);
  const asked = maskInput('막대 양 끝에 서 있는 카빈 학생', { aiText: 'prose', asked: ['카빈'] });
  assert.equal(asked.text.includes('카빈'), false);
  const known = maskInput('도윤이가 쓴 답', { aiText: 'prose', names: ['박도윤'] });
  assert.equal(known.text.includes('도윤'), false);
  // 이름 아님 답은 지금처럼 뺀다
  assert.deepEqual(sus('민준이가 전구를 이었습니다.', 'prose', { notNames: ['민준'] }), []);
});

test('AI 글 규칙을 주지 않으면 지금과 같다(선생님 입력 규칙 — 같은 문장이 그대로 물음)', () => {
  for (const [text] of QUIET.filter(([t]) => !t.includes('날씨'))) assert.ok(maskInput(text).suspects.length > 0, text);
  for (const [text] of [...CATCH, ...QUIET]) {
    const a = maskInput(text);
    const b = maskInput(text, {});
    assert.deepEqual(a, b, text);
    assert.deepEqual(maskInput(text, { aiText: 'prose' }).text, a.text, `가린 글은 같다: ${text}`);
  }
});
