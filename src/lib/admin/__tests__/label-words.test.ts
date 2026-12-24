/** 자료의 칸 이름을 사람 이름으로 묻지 않는다(label-words.ts · make-from-files.ts maskSource). 사람 이름일 수 있는 자리는 그대로 묻는다. 모두 지어낸 글자 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskSource } from '../make-from-files.ts';
import { noAnswers, openAsks, setAnswer } from '../ai-write.ts';

const read = (text: string, answers = noAnswers(), labels: string[] = []) => maskSource(text, 5000, answers, labels);
const asked = (text: string): string[] => {
  const m = read(text);
  return [...new Set(openAsks(m.asks, m.answers).map((x) => x.word))];
};

test('설명회 자료의 칸 이름(장소 · 정원 · 신청방법)은 묻지 않고 가리지도 않는다 — 줄 글 · 표', () => {
  for (const text of [
    '대상: 초6 학부모\n장소: [가짜] 강당\n정원: 20명',
    '| 대상 | 초6 학부모 |\n| 정원 | 20명 |\n| 신청방법 | 전화 |',
    '· 대상 : 학부모\n· 정원 : 선착순 20명',
    '1. 대상: 학부모\n2. 정원: 20 명',
  ]) {
    assert.deepEqual(asked(text), [], text);
    assert.equal(read(text).text, text, '칸 이름이 가려짐');
  }
});

test('사람 이름일 수 있으면 그대로 묻는다', () => {
  assert.deepEqual(asked('대상: 초6 학생\n정원: 초6'), ['정원'], '값이 명 수가 아님');
  assert.deepEqual(asked('대상: 학부모\n정원: 20명\n학생 정원 발표'), ['정원'], '칸 이름이 아닌 정원이 하나라도 있음');
  assert.deepEqual(asked('초6 학생 | 이서연 | 20점'), ['이서연']);
  assert.deepEqual(asked('초6 학생\n다온: 20명'), ['다온'], '목록에 없는 말');
});

test('자료를 고쳐 정원이 사람 이름일 수 있게 되면 다시 묻고, 사람이 한 답은 바꾸지 않는다', () => {
  const first = read('대상: 학부모\n정원: 20명');
  assert.deepEqual(first.labels, ['정원']);
  const again = read('초6 학생 정원 발표', first.answers, first.labels);
  assert.deepEqual(openAsks(again.asks, again.answers).map((x) => x.word), ['정원']);
  const yes = read('대상: 학부모\n정원: 20명', setAnswer(noAnswers(), '정원', 'yes'));
  assert.deepEqual([yes.answers.names, yes.labels], [['정원'], []]);
  assert.doesNotMatch(yes.text, /정원/);
});
