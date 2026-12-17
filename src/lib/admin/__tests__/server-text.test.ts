/**
 * 서버 거절 글 다듬기(dom.ts plainServerText) 시험 — 한국어 뒤 영어 꼬리(":" · 괄호)는 떼고, 한글이 든 괄호는 둔다(PR #150 채점 감점 B).
 * 실행: node --test src/lib/admin/__tests__/server-text.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorText, loadErrorText, plainServerText } from '../dom.ts';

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

test('조회 실패(load)에는 "저장하지 못했습니다"가 붙지 않고, 저장 실패(save)는 그대로다(관리자 점검 B1)', () => {
  quiet(() => {
    const unknown = { message: 'Internal Server Error' };
    assert.equal(loadErrorText(unknown), '잠시 뒤 다시 해 보세요.');
    assert.equal(`목록을 불러오지 못했습니다. ${loadErrorText(unknown)}`, '목록을 불러오지 못했습니다. 잠시 뒤 다시 해 보세요.');
    assert.equal(errorText(unknown), '저장하지 못했습니다. 잠시 뒤 다시 해 보세요.');
    assert.equal(errorText(unknown, 'save'), '저장하지 못했습니다. 잠시 뒤 다시 해 보세요.');
    // 권한 거절: 조회는 "볼 수", 저장은 "고칠 수"
    assert.equal(loadErrorText({ code: '42501', message: 'permission denied for table posts' }), '권한이 없습니다. 자기 센터 자료만 볼 수 있습니다.');
    assert.equal(errorText({ code: '42501', message: 'permission denied for table posts' }), '권한이 없습니다. 자기 센터 자료만 고칠 수 있습니다.');
    // 한국어 서버 글 · 연결 끊김은 둘 다 같다
    assert.equal(loadErrorText({ message: '센터를 찾을 수 없습니다: not found' }), '센터를 찾을 수 없습니다.');
    assert.equal(loadErrorText({ message: 'Failed to fetch' }), errorText({ message: 'Failed to fetch' }));
    assert.doesNotMatch(loadErrorText({ message: 'boom' }), /저장/);
  });
});
