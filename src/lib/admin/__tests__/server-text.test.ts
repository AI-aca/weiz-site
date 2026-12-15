/**
 * 서버 거절 글 다듬기(dom.ts plainServerText) 시험 — 한국어 뒤 영어 꼬리(":" · 괄호)는 떼고, 한글이 든 괄호는 둔다(PR #150 채점 감점 B).
 * 실행: node --test src/lib/admin/__tests__/server-text.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainServerText } from '../dom.ts';

const quiet = <T>(fn: () => T): T => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    return fn();
  } finally {
    console.warn = warn;
  }
};

test('괄호 안이 영어뿐이면 괄호째 뗀다', () => {
  quiet(() => {
    assert.equal(plainServerText('저장할 수 없습니다 (deadlock detected)'), '저장할 수 없습니다.');
    assert.equal(plainServerText('관리자 등록에 실패해 초대를 취소했습니다 (dup key).'), '관리자 등록에 실패해 초대를 취소했습니다.');
    assert.equal(plainServerText('저장할 수 없습니다. (row-level security)'), '저장할 수 없습니다.');
  });
});

test('괄호 안에 한글이 있거나 영어가 없으면 그대로 둔다', () => {
  assert.equal(plainServerText('저장할 수 없습니다 (정원 초과)'), '저장할 수 없습니다 (정원 초과)');
  assert.equal(plainServerText('정원은 (1~100) 사이로 적으세요.'), '정원은 (1~100) 사이로 적으세요.');
});

test('":" 뒤 영어 꼬리 · 한국어 없는 글은 예전대로', () => {
  quiet(() => {
    assert.equal(plainServerText('저장할 수 없습니다: check constraint violated'), '저장할 수 없습니다.');
    assert.equal(plainServerText('Forbidden'), '저장하지 못했습니다. 잠시 뒤 다시 해 보세요.');
  });
});
