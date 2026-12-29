/**
 * 내신분석 말끝 검사(../formal-tone.ts) 시험. 따로: node --test src/lib/__tests__/formal-tone.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { examInformal, informalSentences, isFormalSentence, isSentenceLike, proseSentences } from '../formal-tone.ts';

test('합니다체로 끝나는 문장과 아닌 문장', () => {
  for (const s of ['평이한 시험입니다.', '많았습니다', '어떻게 풀었습니까?', '다시 풀어 주세요.', '확인하십시오.', '계산이 많습니다(13번).', '"쉬웠습니다."', '출제되었습니다!']) assert.equal(isFormalSentence(s), true, s);
  for (const s of ['시험지임.', '가능성이 높음.', '출제됨.', '계산함', '둘레의 길이를 구하는 문제.', '정리했어요.', '풀어 보세요.', '쉬웠다.', '그것은 아니다.', '학원에 다니다', '문제 출제됨(13번).']) assert.equal(isFormalSentence(s), false, s);
});

test('문장 나누기: 줄 · 마침표로 나누고, 목록 기호 · 번호 · 소수점 · 쌍점 줄은 문장으로 세지 않는다', () => {
  assert.deepEqual(proseSentences('1. 첫 문장입니다. 둘째임.\n- 셋째 비율은 81.8% 입니다.\n유의할 점:\n25.'), ['첫 문장입니다.', '둘째임.', '셋째 비율은 81.8% 입니다.']);
  assert.deepEqual(informalSentences('쉬웠습니다.계산이 많음.'), ['계산이 많음.']);
});

test('난이도 칸: 낱말이면 재지 않고 문장이면 잰다', () => {
  for (const s of ['중상', '보통', '상위 난이도 40%']) assert.equal(isSentenceLike(s), false, s);
  for (const s of ['중상 정도임', '평이했습니다.']) assert.equal(isSentenceLike(s), true, s);
});

test('글 본문: 문단 · 학습 전략 목록 · 문장인 난이도만 보고, 표 · 소제목 · 값 목록 · 사진 줄은 보지 않는다', () => {
  const body = ['## 시험 개요', '평이함.', '- 총 문항 수: 25문항', '- 난이도: 중상 정도임', '| 단원 | 비중 |', '| --- | --- |', '| 함수 | 많음 |', '[이미지 1]', '## 학습 전략', '- 오답 정리하기', '- 다시 풀어 봅니다.'].join('\r\n');
  assert.deepEqual(examInformal(body), ['평이함.', '중상 정도임', '오답 정리하기']);
});
