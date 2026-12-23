/**
 * 호칭 바로 앞 풀이말 꼴은 이름으로 묻지 않는다(실제 화면 시험 12-23, 총괄 지시 msg_e2baf4a4d202 4).
 *   "들여 학생들이" · "달라지니 학생이" · "이용하는 학생은" — 활용 끝(-여 · -니 · -는)으로 끝나는 풀이말.
 *   이웃: 진짜 이름 꼴(성 + 이름, 이름 두 글자, 두 · 세 글자 -니 이름)은 그대로 잡거나 묻는다. 시험 글의 이름은 모두 [가짜].
 * 실행: node --test src/lib/__tests__/ai-guard-pred.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskInput } from '../ai-guard.ts';

const hits = (text) => {
  const r = maskInput(text, {});
  return [...r.names, ...r.suspects.map((s) => s.text)];
};

test('호칭 앞 풀이말(-여 · -니 · -는)은 묻지 않는다', () => {
  for (const s of [
    '자료실에도 새 책을 들여 학생들이 이용할 수 있습니다.',
    '자습실 자리가 달라지니 학생이 바로 찾아갈 수 있게 알려 주세요.',
    '토요일 자습실을 이용하는 학생은 3층 세미나실로 가면 됩니다.',
    '수업에 참여하는 학생은 교재를 챙겨 주세요.',
    '자리가 넓어지니 학생이 편하게 앉습니다.',
  ]) assert.deepEqual(hits(s), [], s);
});

test('이웃: 이름 꼴은 그대로 잡거나 묻는다', () => {
  assert.deepEqual(maskInput('박서연 학생이 발표합니다.', {}).names, ['박서연']);
  assert.deepEqual(hits('지우 학생이 왔다.'), ['지우']);
  assert.deepEqual(hits('하니 학생이 왔다.'), ['하니']);
  // 목록 밖 명사 + 하는 · 이름 모양 + 는 은 그대로 묻는다(기존 고정: 필기하는 학생 · 남기는)
  assert.deepEqual(hits('연필로 필기하는 학생들의 모습'), ['필기하는']);
  assert.deepEqual(hits('남기는 학생이 발표합니다.'), ['남기는']);
});

test('호칭 앞 풀이말 -니(실제 화면 시험 12-23 밤 "바뀌니"): 뀌 · 뉘 · 되 끝과 줄기 목록 + 니는 묻지 않는다', () => {
  assert.deepEqual(maskInput('자습실 자리가 바뀌니 학생들이 헷갈리지 않도록 미리 알려 주세요.', { aiText: true }).suspects, []);
  for (const w of ['바뀌니', '나뉘니', '안되니', '잘되니', '내리니', '올리니', '열리니', '늘리니', '오르니', '고르니', '다르니', '빠르니', '끝나니', '보이니', '헷갈리니'])
    assert.deepEqual(hits(`자리가 ${w} 학생이 봅니다.`), [], w);
});

test('이웃: 성 + 두 글자 -니 · 두 글자 -니 · 외국 이름 끝은 그대로 잡거나 묻는다', () => {
  for (const w of ['박하니', '이지니', '김하니', '최유니', '김보니', '김리니', '박리니', '이루니', '배우니', '남궁하니', '선우리니', '하니', '제니', '마리니', '스테파니', '안토니'])
    assert.deepEqual(hits(`자리가 ${w} 학생이 봅니다.`), [w], w);
});
