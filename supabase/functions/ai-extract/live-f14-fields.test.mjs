/**
 * 실제 화면 시험 12-23 밤 F14(그림 든 워드): 그림에서 읽은 대상 "초5 ~ 중1"(mismatch) · 정원 "12명"(unreadable)을 서버가 비웠다.
 * 날짜 · 시간 · 장소처럼 "확인 필요"(check)로 들어와야 한다. 근거 글과 어긋난 값 · 사람 수가 아닌 숫자는 그대로 비운다. 자료는 모두 [가짜], 실제 AI 부르지 않음.
 * AI 가 준 값(value)은 결과에 남지 않았다 — 지시문이 정한 꼴("초5~초6" 빈칸 없는 범위 · 정원 숫자)로 되짚었다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkField } from './verify.ts';
import { F14_DOCX } from './live-f14.fixture.mjs';

const MIXED = { source: 'docx', text: F14_DOCX, files: true, base: '2026-12-23' };
const IMAGE = { source: 'image', text: '', files: true, base: '2026-12-23' };
const got = (kind, value, quote, ctx = MIXED) => {
  const f = checkField(kind, { value, quote }, ctx);
  return [f.value, f.status, f.problem];
};

test('대상: 빈칸 · 범위 기호만 다른 값은 근거 글 그대로의 글자로, 확인 필요', () => {
  for (const ctx of [MIXED, IMAGE]) {
    assert.deepEqual(got('text', '초5~중1', '초5 ~ 중1', ctx), ['초5 ~ 중1', 'check', null]);
    assert.deepEqual(got('text', '초5～중1', '대상: 초5 ~ 중1', ctx), ['초5 ~ 중1', 'check', null]);
    assert.deepEqual(got('text', '초5 ~ 중1', '초5 ~ 중1', ctx), ['초5 ~ 중1', 'check', null]);
  }
});

test('대상: 근거 글과 어긋난 값은 그대로 비운다', () => {
  for (const v of ['초5~중2', '초4~중1', '중1~초5', '초5~중1 학부모']) {
    assert.deepEqual(got('text', v, '초5 ~ 중1'), ['', 'empty', 'mismatch'], v);
  }
  // 잘린 값(PR 339 채점 −1): 낱말 가운데에서 끊김 · 범위 기호로 끝남 · 기호뿐
  for (const v of ['초5~중', '5~중1', '초5~', '~중1', '-', '~']) for (const ctx of [MIXED, IMAGE]) assert.deepEqual(got('text', v, '대상: 초5 ~ 중1'.slice(4), ctx).slice(0, 2), ['', 'empty'], v);
  assert.deepEqual(got('text', '중1~중2', '예비중1 ~ 중2'), ['', 'empty', 'mismatch']);
  // 숫자 뒤에 붙은 말은 끊어도 된다
  assert.deepEqual(got('text', '초5~중1', '초5 ~ 중1까지'), ['초5 ~ 중1', 'check', null]);
  // 숫자 가운데에서 끊긴 값
  assert.deepEqual(got('text', '3~1', '3 ~ 12층'), ['', 'empty', 'mismatch']);
});

test('대상 · 장소: 토씨가 붙고 띄어쓰기가 달라도 뜻이 같으면 근거 글 그대로의 글자로(PR 339 재채점 −1)', () => {
  const same = [
    ['초1~고등부', '초1 ~ 고등부까지', '초1 ~ 고등부'],
    ['초1~고등부', '대상: 초1 ~ 고등부까지입니다', '초1 ~ 고등부'],
    ['송도센터', '송도 센터에서', '송도 센터'],
    ['송도센터 3층', '송도 센터 3층에서', '송도 센터 3층'],
    ['중등부학부모', '중등부 학부모는 오세요', '중등부 학부모'],
    ['본관3층강당', '본관 3층 강당을 씁니다', '본관 3층 강당'],
    ['초5~중1', '초5 ~ 중1 12명', '초5 ~ 중1'],
    ['초5~중1', '- 초5 ~ 중1', '초5 ~ 중1'],
    ['송도센터', '송도 센터 - 3층', '송도 센터'],
  ];
  for (const ctx of [MIXED, IMAGE]) for (const [v, q, out] of same) assert.deepEqual(got('text', v, q, ctx), [out, 'check', null], `${v} ↔ ${q}`);
});

test('대상 · 장소: 토씨처럼 보여도 뜻이 달라지거나 낱말이 잘린 값은 그대로 비운다', () => {
  const cut = [
    ['초1~중등', '초1 ~ 중등부까지'], ['중2학부', '중2 학부모'], ['중1중등부', '중1 중등부까지'], ['초등중등부', '초등 중등부부터'], ['인천송', '인천 송도'], ['서울종', '서울 종로에서'],
    ['가족마', '가족 마을'], ['초5', '초 5 ~ 중1'], ['초5', '초 5부터'], ['초5', '초 5학년 이상'], ['중1', '초5 ~ 중 1'], ['중1', '초5 - 중 1'],
  ];
  for (const ctx of [MIXED, IMAGE]) for (const [v, q] of cut) assert.deepEqual(got('text', v, q, ctx), ['', 'empty', 'mismatch'], `${v} ↔ ${q}`);
});

test('대상 · 장소: 띄어 쓴 숫자를 가운데에서 자른 값은 비운다(PR 339 재채점 −1)', () => {
  for (const ctx of [MIXED, IMAGE]) {
    for (const [v, q] of [['초1', '초 1 0'], ['초 1', '초 1 0'], ['초1', '초 1 0 학년'], ['본관1', '본관 1 2'], ['0층', '1 0 층'], ['초5~중1', '초5 ~ 중 1 2']]) assert.deepEqual(got('text', v, q, ctx), ['', 'empty', 'mismatch'], `${v} ↔ ${q}`);
    // 자르지 않은 값 · 다른 값이 뒤에 오는 글은 들어온다
    for (const [v, q, out] of [['초10', '초 1 0', '초 1 0'], ['중1', '중1 3층', '중1'], ['중 1', '중 1 12:00', '중 1'], ['초1', '초 1', '초 1'], ['중1', '중 1 2 중1', '중1']]) assert.deepEqual(got('text', v, q, ctx), [out, 'check', null], `${v} ↔ ${q}`);
  }
});

test('정원: 그림에서 읽은 "12명"만 있는 근거 글이면 확인 필요로', () => {
  for (const ctx of [MIXED, IMAGE]) {
    assert.deepEqual(got('capacity', '12', '12명', ctx), ['12', 'check', null]);
    assert.deepEqual(got('capacity', 12, '12 명', ctx), ['12', 'check', null]);
    assert.deepEqual(got('capacity', '12명', '12명', ctx), ['12', 'check', null]);
    assert.deepEqual(got('capacity', '10', '10팀', ctx), ['10', 'check', null]);
  }
  assert.deepEqual(got('capacity', '15', '12명'), ['', 'empty', 'mismatch'], '근거 글과 다른 수');
});

test('정원: 전화번호 · 금액 · 날짜 · 시각 · 범위 · 다른 글이 붙은 숫자는 정원으로 읽지 않는다', () => {
  const bad = [
    ['010', '010-1234-5678'], ['32', '032-123-4567'], ['120', '120,000원'], ['12', '12만원'], ['12', '12,000명'], ['9', '1월 9일'], ['12', '12월'],
    ['12', '12시'], ['12', '12:00'], ['12', '10~12명'], ['12', '12명이 함께했습니다'], ['12', '합격 12명'], ['12', '12명 1월 9일'], ['12', '12'], ['3', '3층'], ['0', '0명'], ['2027', '2027명'],
  ];
  for (const ctx of [MIXED, IMAGE])
    for (const [v, q] of bad) {
      const f = checkField('capacity', { value: v, quote: q }, ctx);
      assert.deepEqual([f.value, f.status], ['', 'empty'], q);
    }
});

test('정원: 글자 자료에 있는 이름표 없는 "12명"은 지금처럼 비운다(앞뒤 글을 볼 수 있다)', () => {
  const text = '[가짜] 지난 캠프에는 12명이 함께했습니다.';
  assert.deepEqual(got('capacity', '12', '12명', { ...MIXED, text }), ['', 'empty', 'unreadable']);
  assert.deepEqual(got('capacity', '12', '12명', { ...MIXED, text, files: false, source: 'memo' }), ['', 'empty', 'unreadable']);
});
