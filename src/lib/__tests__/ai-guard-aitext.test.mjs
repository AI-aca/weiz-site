/**
 * AI 가 쓴 글의 이름 규칙(maskInput ctx.aiText — 수업 살펴보기 2판 뒤 총괄 결정).
 *   선생님 입력의 이름은 AI 로 보내기 전에 가려지므로 AI 글에 이름이 들어올 길은 사진에 적힌 이름뿐이다.
 *   AI 글(초안 · [참고] · 장면 · 도구 · 물음)에서는 이름 모양(성 · 이름 글자 + 이름 글자, 성 + 두 글자, 복성) · 호칭 앞 성 + 세 글자 ·
 *   성 + 두 글자 + 조사만 묻고, 확실 · 알려진 이름 · 답한 이름은 그대로 가린다.
 *   사진 글자를 옮긴 칸(printed · handwriting)과 선생님 입력 · 다른 글 종류는 ctx.aiText 를 주지 않는다 — 지금과 한 글자도 같다.
 * 실행: node --test src/lib/__tests__/ai-guard-aitext.test.mjs. 시험 글의 이름은 모두 [가짜].
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskInput } from '../ai-guard.ts';

const sus = (text, aiText = true, ctx = {}) => maskInput(text, { ...ctx, aiText }).suspects.map((s) => s.text);

// 잡는 쪽(가짜 이름): [문장, AI 글 규칙(true) | 사진 글자 칸 · 입력 규칙(false), 확실(가림) 이름 | null, 물을 낱말 | null]
const CATCH = [
  ['김가람 학생의 학습지가 책상에 놓여 있습니다.', true, '김가람', null],
  ['학습지 위쪽에 박도윤 학생 이름이 적혀 있습니다.', false, null, '박도윤'],
  ['학습지에 박도윤이라고 적혀 있습니다.', false, null, '박도윤'],
  ['이름표에 박도윤이라고 적힌 모습', true, null, '박도윤'],
  ['가람 양이 막대 양쪽에 추를 올렸습니다.', true, null, '가람'],
  ['서연 학생이 결과를 발표했습니다.', true, null, '서연'],
  ['민준이가 전구를 이어 밝기를 견주었습니다.', true, null, '민준'],
  ['서연이는 표에 값을 적었습니다.', true, null, '서연'],
  ['남궁가온 학생의 공책입니다.', true, '남궁가온', null],
  ['최하은 양 손에 상장을 주었습니다.', true, '최하은', null],
  ['원장 김카빈 드림', false, null, '김카빈'],
  ['학습지에 도윤이라고 적혀 있음', false, null, '도윤'],
  ['김○가 학생의 학습지', true, '김○가', null],
  ['김아름솔 학생만 실험 도구를 따로 빌려 갔습니다.', true, null, '김아름솔'],
  ['이다솜별 어린이가 저울을 읽었습니다.', true, null, '이다솜별'],
  ['실장 오현우와 팀장 홍지훈이 시간표를 살폈습니다.', true, null, '오현우와'],
  ['담임 선생님 박서연이 학부모 개별 상담을 맡았습니다.', true, null, '박서연이'],
  ['학습지 이름 칸에 나래 학생이라고 적혀 있습니다.', false, null, '나래'],
];
// 묻지 않는 쪽: 1판 · 2판 헛물음 꼴과 같은 꼴
const QUIET = [
  ['자리마다 달라지는 높낮이를 눈으로 익혔습니다.', true],
  ['수증기가 식어 액화한 현상이라고 정리했습니다.', true],
  ['물체가 일정한 빠르기로 움직이는 운동이라고 설명했습니다.', true],
  ['공책을 펴고 연필로 필기하는 학생들의 모습', true],
  ['나무 막대 양쪽 끝에 금속 추를 올려 수평을 맞추는 모습', true],
  ['표가 있는 학습지에 손글씨가 적힌 모습', true],
  ['공책을 펴고 학생들이 서로 이야기하거나 정리한 핵심 내용은 무엇인가요?', true],
  ['막대자석 그림 양 끝에 동그라미가 그려져 있습니다.', true],
  ['맑은 날씨에 그림자 길이를 쟀습니다.', true],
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

test('AI 글 규칙 — 두 글자 + 서술격 · 이름 모양 밖 두 글자는 사진 글자 칸(입력 규칙)에서만 묻는다 · 답한 이름 · 알려진 이름은 칸과 상관없이 가린다', () => {
  assert.deepEqual(sus('도윤이라고 적힌 이름표', true), []);
  assert.deepEqual(sus('도윤이라고 적힌 이름표', false), ['도윤']);
  assert.deepEqual(sus('현상이라고 적힌 제목', false), ['현상']);
  // 알려진 한계: 이름 모양 밖 두 글자 이름은 AI 글에서 놓칠 수 있다(사진 글자 칸에서는 묻는다)
  assert.deepEqual(sus('나래 학생이 발표했습니다.', true), []);
  assert.deepEqual(sus('나래 학생이 발표했습니다.', false), ['나래']);
  const asked = maskInput('막대 양 끝에 서 있는 카빈 학생', { aiText: true, asked: ['카빈'] });
  assert.equal(asked.text.includes('카빈'), false);
  const known = maskInput('도윤이가 쓴 답', { aiText: true, names: ['박도윤'] });
  assert.equal(known.text.includes('도윤'), false);
  // 이름 아님 답은 지금처럼 뺀다
  assert.deepEqual(sus('민준이가 전구를 이었습니다.', true, { notNames: ['민준'] }), []);
});

test('AI 글 규칙을 주지 않으면 지금과 같다(선생님 입력 규칙 — 같은 문장이 그대로 물음)', () => {
  for (const [text] of QUIET.filter(([t]) => !t.includes('날씨'))) assert.ok(maskInput(text).suspects.length > 0, text);
  for (const [text] of [...CATCH, ...QUIET]) {
    const a = maskInput(text);
    const b = maskInput(text, {});
    assert.deepEqual(a, b, text);
    assert.deepEqual(maskInput(text, { aiText: true }).text, a.text, `가린 글은 같다: ${text}`);
    assert.deepEqual(maskInput(text, { aiText: false }), a, `aiText false 는 입력 규칙: ${text}`);
  }
});
