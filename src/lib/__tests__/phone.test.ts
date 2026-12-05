/**
 * 센터 전화 → 전화 걸기 주소 시험. 실행: node --test src/lib/__tests__/phone.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstPhone, phoneDigits, phoneTelHref } from '../phone.ts';
import { telHref } from '../booking.ts';

test('한 번호: 숫자만 남겨 건다', () => {
  assert.equal(firstPhone('032-716-6060'), '032-716-6060');
  assert.equal(phoneDigits('032-716-6060'), '0327166060');
  assert.equal(phoneTelHref('032-716-6060'), 'tel:0327166060');
  assert.equal(phoneTelHref(' 031-996-5880 '), 'tel:0319965880');
  assert.equal(telHref('032-716-6060'), 'tel:0327166060');
});

test('두 번호("번호 / 끝자리"): 첫 번호로 건다', () => {
  assert.equal(firstPhone('032-831-1552 / 1553'), '032-831-1552');
  assert.equal(phoneDigits('032-831-1552 / 1553'), '0328311552');
  assert.equal(phoneTelHref('032-831-1552 / 1553'), 'tel:0328311552');
  assert.equal(phoneTelHref('032-831-1552/1553'), 'tel:0328311552');
  assert.equal(phoneTelHref('032-831-1552, 032-831-1553'), 'tel:0328311552');
  assert.equal(telHref('032-831-1552 / 1553'), 'tel:0328311552');
});

test('빈 값: 걸 번호가 없다', () => {
  assert.equal(firstPhone(null), null);
  assert.equal(firstPhone(undefined), null);
  assert.equal(firstPhone(''), null);
  assert.equal(firstPhone('   '), null);
  assert.equal(phoneDigits(''), null);
  assert.equal(phoneTelHref(null), null);
  assert.equal(phoneTelHref(''), null);
  assert.equal(phoneTelHref(' / 1553'), null);
  assert.equal(phoneTelHref('[센터 전화번호]'), null);
});
