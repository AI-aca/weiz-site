/**
 * 답하지 않아 가린 낱말 되돌리기(../name-undo.ts — PR 380 재채점). 실행: node --test src/lib/admin/__tests__/name-undo.test.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { directPass } from '../make-from-direct.ts';
import { noAnswers } from '../ai-write.ts';

const undo = await import('../name-undo.ts').catch(() => null);
const TEXT = '[가짜] 안내\n3월 중순 교사 연수\n참가자: 연수, 중순, 중호, 이하은\n연수구 센터에서 중호 점검';
const pass = (text = TEXT, kind = 'general_notice') => directPass({ kind, text, answers: noAnswers(), base: '2026-12-25', photos: 0, unread: [] });

test('가려진 낱말을 하나씩 모두 되돌리면 처음 글과 같다 — 같은 꼴("중O")로 가린 두 낱말도 섞이지 않는다', () => {
  assert.ok(undo, '되돌리기가 없음');
  const p = pass();
  assert.deepEqual([...p.unanswered].sort(), ['연수', '이하은', '중호', '중순'].sort());
  assert.match(p.body, /3월 중O 교사 연O\n/);
  assert.doesNotMatch(p.body, /[\uFDD0\uE000-\uF8FF]/, '보이지 않는 표식이 본문에 남음');
  for (const order of [['중순', '연수', '이하은', '중호'], ['중호', '이하은', '연수', '중순']]) {
    let text = p.body;
    let h = p.bodyMarks;
    for (const w of order) {
      const r = undo.restoreWord(text, h, w);
      assert.equal(r.left, 0);
      [text, h] = [r.text, r.hidden];
      assert.ok(text.includes(w));
    }
    assert.equal(text, TEXT);
  }
});

test('사람이 글을 고친 뒤에도 남아 있는 자리를 찾아 되돌린다', () => {
  assert.ok(undo);
  const p = pass();
  const edited = `새 머리말입니다.\n\n${p.body.replace('교사 연O', '선생님 연O').replace('점검', '점검합니다')}\n끝.`;
  const r = undo.restoreWord(edited, p.bodyMarks, '중순');
  assert.match(r.text, /3월 중순 선생님 연O/);
  assert.match(r.text, /연O, 중순, 중O, 이O은/);
  assert.equal(r.left, 0);
  // 지운 자리는 몇 곳인지 알린다
  assert.equal(undo.restoreWord(p.body.replace('3월 중O 교사 연O\n', ''), p.bodyMarks, '중순').left, 1);
});

test('"이름입니다"로 답한 낱말은 되돌리기 줄에 없고, 소식지는 메모 자리로 되돌린다', () => {
  assert.ok(undo);
  const p = directPass({ kind: 'newsletter', text: '3월 중순 교사 연수\n참가자: 연수, 이하은', answers: { names: ['이하은'], notNames: [] }, base: '2026-12-25', photos: 0, unread: [] });
  assert.deepEqual([...p.unanswered].sort(), ['연수', '중순']);
  assert.equal(undo.restoreWord(p.fillMemo, p.memoMarks, '연수').text, '3월 중O 교사 연수\n참가자: 연수, 이O은');
  assert.deepEqual(undo.restoreDeep({ a: ['교사 연O'], n: 1 }, '연O', '연수'), { a: ['교사 연수'], n: 1 });
});
