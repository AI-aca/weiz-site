/** 자료의 칸 이름을 사람 이름으로 묻지 않는다(label-words.ts). 사람 이름일 수 있는 자리는 그대로 묻는다. 모두 지어낸 글자 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { labelWords } from '../label-words.ts';
import { maskMemo, openAsks } from '../ai-write.ts';

/** 화면과 같은 차례: 칸 이름을 답해 두고 남는 물음 */
const asked = (text: string): string[] => {
  const answers = { names: [], notNames: labelWords(text) };
  return openAsks(maskMemo(text, 5000, answers).asks, answers).map((x) => x.word).filter((w, i, all) => all.indexOf(w) === i);
};

test('설명회 자료의 칸 이름(장소 · 정원 · 신청방법)은 묻지 않는다 — 줄 글 · 표', () => {
  assert.deepEqual(asked('대상: 초6 학부모\n장소: [가짜] 강당\n정원: 20명'), []);
  assert.deepEqual(asked('| 대상 | 초6 학부모 |\n| 정원 | 20명 |\n| 신청방법 | 전화 |'), []);
  assert.deepEqual(asked('· 대상 : 학부모\n· 정원 : 선착순 20명'), []);
  assert.deepEqual(asked('1. 대상: 학부모\n2. 정원: 20 명'), []);
});

test('사람 이름일 수 있으면 그대로 묻는다', () => {
  assert.deepEqual(asked('대상: 초6 학생\n정원: 초6'), ['정원'], '값이 명 수가 아님');
  assert.deepEqual(asked('대상: 학부모\n정원: 20명\n학생 정원 발표'), ['정원'], '칸 이름이 아닌 정원이 하나라도 있음');
  assert.deepEqual(asked('초6 학생 | 이서연 | 20점'), ['이서연']);
  assert.deepEqual(asked('초6 학생\n다온: 20명'), ['다온'], '목록에 없는 말');
});
