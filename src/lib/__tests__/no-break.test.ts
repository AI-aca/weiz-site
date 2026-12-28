import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dotList, introLine, keepDots, keepTogether, titleParts } from '../no-break.ts';

const text = (html: string): string => html.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('줄바꿈 규칙: 감싸기만 하고 글자 · 빈칸은 그대로다(<, & 도)', () => {
  for (const s of ['CNI 중등 수학 · 올림피아드 UP', '하나', '가 & 나 · <다>']) assert.equal(text(dotList(s)), s);
  assert.equal(dotList('올림피아드 수학 · 올림피아드 UP'), '<span class="nb">올림피아드 수학 ·</span> <span class="nb">올림피아드 UP</span>');
  assert.equal(keepTogether('열람(계약 · 이행)', '(계약 · 이행)'), '열람<span class="nb">(계약 · 이행)</span>');
  assert.equal(keepTogether('없는 말', '다른 말'), '없는 말');
});

test('줄바꿈 규칙: 센터 소개 — 요소를 나누지 않고 "·" 앞뒤와 마지막 "와이즈만 ○○센터입니다." 의 빈칸만 꺾이지 않는 글자로', () => {
  assert.equal(introLine('초등·중등 수업을 하는 와이즈만 송도센터입니다.'), '초등\u2060·\u2060중등 수업을 하는 와이즈만\u00a0송도센터입니다.');
  assert.equal(introLine('와이즈만 송도센터에서 만나요'), '와이즈만 송도센터에서 만나요');
});

test('줄바꿈 규칙: 처리방침 — "·" 는 앞말에 붙고, 태그 속성과 긴 말은 건드리지 않는다', () => {
  assert.equal(keepDots('<p title="가 · 나">열람 · 정정 · 삭제</p>'), '<p title="가 · 나"><span class="nb">열람 ·</span> <span class="nb">정정 ·</span> 삭제</p>');
  assert.equal(keepDots('<p>수집·이용합니다</p>'), '<p><span class="nb">수집·이용합니다</span></p>');
  const long = '<p>아주긴말하나둘셋넷·다섯여섯일곱여덟</p>';
  assert.equal(keepDots(long), long);
});

test('줄바꿈 규칙: 과정 소개 글 — 가운뎃점으로 이은 말은 한 덩어리, 글자는 그대로', async () => {
  const { dotText } = (await import('../no-break.ts')) as { dotText?: (s: string) => string };
  assert.equal(typeof dotText, 'function', '과정 소개 글을 다듬는 함수가 없습니다');
  const src = '교과 심화부터 풀고 토론하며 영재학교·과학고·경시를 준비하는 과정';
  assert.equal(dotText?.(src), '교과 심화부터 풀고 토론하며 <span class="nb">영재학교·과학고·경시를</span> 준비하는 과정');
  assert.equal(dotText?.(src)?.replace(/<[^>]+>/g, ''), src);
  assert.equal(dotText?.('a < b & c'), 'a &lt; b &amp; c');
});

test('글 제목: 쉼표가 하나이고 두 도막이 PC 한 줄에 들어갈 때만 나눈다', () => {
  assert.deepEqual(titleParts('[샘플] 집에서 나누는 수학 대화, 중등 학부모 간담회'), ['[샘플] 집에서 나누는 수학 대화,', '중등 학부모 간담회']);
  for (const t of ['쉼표 없는 제목', '하나, 둘, 셋', '수강료 3,000원 안내', '아주 긴 앞 도막이 한 줄을 훌쩍 넘어가는 초등 고학년 학부모님께, 안내'])
    assert.equal(titleParts(t), null, t);
});
