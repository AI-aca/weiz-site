/**
 * 확인 화면 참고 경고(../review-warnings.ts) · 요청한 사람 표기(../requester.ts) 시험.
 * 따로: node --test src/lib/admin/__tests__/review-warnings.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WARN_TEXT, nameLine, reviewWarnings, toneLine, visibleBody, warnCount, warnTexts } from '../review-warnings.ts';
import { WHUB_CATEGORIES, headRequest, requestText, requesterOf } from '../requester.ts';
import { personNameSuspects } from '../../ai-guard.ts';
import { toneCheck } from '../../tone.ts';

const BODY = [
  '## 시험 개요',
  '가짜 시험 개요입니다.',
  '',
  '- 총 문항 수: 5문항',
  '',
  '| 단원 | 비중 |',
  '| --- | --- |',
  '| 가짜 단원 | 20% |',
  '',
  '[이미지 1]',
  '![사진](https://example.com/a.png)',
  '**굵게** 와 [링크](https://example.com) 입니다.',
].join('\n');

test('본문 보이는 글자: 표 나눔 줄 · 칸 기호 · 소제목 · 목록 기호 · 이미지 줄을 빼고 줄은 남긴다', () => {
  assert.equal(visibleBody(BODY), ['시험 개요', '가짜 시험 개요입니다.', '', '총 문항 수: 5문항', '', '단원 비중', '가짜 단원 20%', '', '굵게 와 링크 입니다.'].join('\n'));
  // 표가 아닌 | 줄(나눔 줄 없음)은 글자 그대로
  assert.equal(visibleBody('| 그냥 | 글자'), '| 그냥 | 글자');
  assert.equal(visibleBody('a\r\nb'), 'a\nb');
});

test('잰 값은 공용 모듈(personNameSuspects · toneCheck human 경고)과 같다 — 칸마다', () => {
  const p = { title: '가짜 시험 '.repeat(8).trim(), summary: '김OO 선생님이 정리했습니다.', body: BODY };
  const t = warnTexts(p);
  const w = reviewWarnings(p, ['송도센터']);
  const expectNames = (['title', 'summary', 'body'] as const).reduce((n, f) => n + personNameSuspects(t[f]).length, 0);
  assert.equal(w.names.length, expectNames);
  const expectTone = toneCheck(t, { source: 'human', centerNames: ['송도센터'] }).hits.filter((x) => x.level === 'warn');
  assert.deepEqual(w.tone.map((x) => `${x.field}:${x.rule}`), expectTone.map((x) => `${x.field}:${x.rule}`));
  assert.ok(w.tone.some((x) => x.field === 'title' && x.rule === 'title_long'), '긴 제목 경고가 없습니다');
  assert.equal(warnCount(w), w.names.length + w.tone.length);
  // 한 줄: 칸 이름 · 규칙 이름 · 문장 · 이유
  const line = toneLine(w.tone.find((x) => x.rule === 'title_long')!);
  assert.match(line, /^제목 · 긴 제목: ".+" — 제목은 \d+자 안을 권합니다/);
});

test('이름 의심 한 줄: 칸 · 낱말 · 문장 · 이유', () => {
  const w = reviewWarnings({ title: '', summary: '', body: '첫 문장입니다.\n담당 강사 김지 반입니다.' });
  assert.ok(w.names.some((x) => x.word === '김지'), JSON.stringify(w.names));
  for (const x of w.names) {
    assert.equal(x.field, 'body');
    assert.ok(x.sentence.includes(x.word), `${x.word} 가 문장에 없습니다: ${x.sentence}`);
    assert.match(nameLine(x), /^본문: ".+" — 문장 ".+" · .+/);
  }
});

test('빈 글 · 이상한 값은 경고 없이 지나간다', () => {
  const w = reviewWarnings({ title: null, summary: undefined, body: 3 });
  assert.deepEqual(w, { names: [], tone: [] });
  assert.equal(WARN_TEXT.card(w), '');
  assert.equal(WARN_TEXT.card({ names: [{ field: 'body', word: 'x', sentence: 'x', why: '' }], tone: [] }), '이름 의심 1건');
});

test('요청한 사람: 요청 계정이 있으면 운영실, 둘 다 빈 W-HUB 분류 센터 이야기는 W-HUB, 그 밖에 빈 값은 적지 않음', () => {
  assert.equal(requesterOf({ requested_by: 'u1', author_id: null, type: 'story', category: '내신분석' }), 'staff');
  for (const c of WHUB_CATEGORIES) assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'story', category: c }), 'whub');
  assert.equal(requesterOf({ requested_by: null, author_id: 'u2', type: 'story', category: '내신분석' }), 'none', '작성자가 있으면 W-HUB 가 아니다');
  assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'story', category: '수업 살펴보기' }), 'none');
  assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'notice', category: '내신분석' }), 'none');
  assert.equal(requesterOf({}), 'none');
  assert.equal(requestText('staff', '2026. 12. 14. 02:36'), '2026. 12. 14. 02:36 요청 · 운영실');
  assert.equal(requestText('whub', '2026. 12. 14. 02:36'), 'W-HUB 에서 받음 · 2026. 12. 14. 02:36');
  assert.equal(requestText('none', '2026. 12. 14. 02:36'), '2026. 12. 14. 02:36 요청');
  assert.equal(requestText('none', ''), '');
  assert.equal(headRequest('staff', 'T'), '운영실 · T 요청');
  assert.equal(headRequest('whub', 'T'), 'W-HUB 에서 받음 · T');
  assert.equal(headRequest('none', 'T'), 'T 요청');
});
