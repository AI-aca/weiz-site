/**
 * 센터에서 들어온 입시정보 화면(from-center.ts, 원장님 결정 2026-12-18) 순수 함수 시험. 실행: node --test src/components/hub/tests/from-center.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centerBackLabels, reserveWithCenter } from '../from-center.ts';

const O = 'https://weiz.example';

test('centerBackLabels: 공개 센터만 · 이름 + 조사 · 이상한 id 뺌', () => {
  const labels = centerBackLabels([
    { id: 'songdo', name: '송도센터', is_visible: true },
    { id: 'cheongna', name: '청라센터', is_visible: true },
    { id: 'sanbon', name: '산본센터', is_visible: false },
    { id: 'Bad-Id', name: '이상센터', is_visible: true },
    { id: '__proto__', name: '원형', is_visible: true },
  ]);
  assert.deepEqual(labels, { songdo: '송도센터로', cheongna: '청라센터로' });
  assert.equal(Object.getPrototypeOf(labels), Object.prototype);
});

test('reserveWithCenter: 예약 주소에만 센터를 붙이고 종류 · 일정은 그대로', () => {
  assert.equal(reserveWithCenter('/reserve/', 'songdo', O), '/reserve/?center=songdo');
  assert.equal(reserveWithCenter('/reserve/?type=test', 'songdo', O), '/reserve/?type=test&center=songdo');
  assert.equal(
    reserveWithCenter('/reserve/?type=event&event=11111111-1111-4111-8111-111111111111', 'gimpo', O),
    '/reserve/?type=event&event=11111111-1111-4111-8111-111111111111&center=gimpo',
  );
  assert.equal(reserveWithCenter(`${O}/reserve/?type=consult`, 'baegot', O), '/reserve/?type=consult&center=baegot');
});

test('reserveWithCenter: 이미 센터가 있거나 · 예약 화면이 아니거나 · 다른 사이트 · 이상한 센터 값이면 그대로(null)', () => {
  assert.equal(reserveWithCenter('/reserve/?center=cheongna', 'songdo', O), null);
  assert.equal(reserveWithCenter('/admission/302/', 'songdo', O), null);
  assert.equal(reserveWithCenter('/reserve', 'songdo', O), null);
  assert.equal(reserveWithCenter('https://other.example/reserve/', 'songdo', O), null);
  assert.equal(reserveWithCenter('/reserve/', 'Songdo', O), null);
  assert.equal(reserveWithCenter('/reserve/', 'songdo&x=1', O), null);
  assert.equal(reserveWithCenter('#reserve', 'songdo', O), null);
});
