/**
 * 맡은 센터(Item 166 — 센터 관리자 여러 센터, ../my-centers.ts · ../boot.ts orderCenters · isMissingRelation)와
 * 그 규칙을 쓰는 단추 보이기(예약 숨기기 · 완전 삭제)를 본다. 네트워크 없음.
 * 실행: node --test src/lib/admin/__tests__/my-centers.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUB_LABEL, allScopeLabel, canPickCenter, managedCenters, managesCenter, ownCenterOr, pickableCenters } from '../my-centers.ts';
import { MAKE_TEXT } from '../ai-write.ts';
import { canHideInquiry } from '../inquiry-hide.ts';
import { canDeleteInquiry } from '../inquiry-delete.ts';

// 통합 이름 하나(1221b G6): 머리글 · 글의 센터 칸이 HUB_LABEL 을 쓰고, 센터 고르기 안내 글도 같은 이름을 부른다
test('통합 보기 이름은 하나 — HUB_LABEL · 센터 고르기 안내(centerPick)', () => {
  assert.equal(HUB_LABEL, '통합 (5개 센터 전체)');
  assert.ok(MAKE_TEXT.centerPick.includes(`"${HUB_LABEL}"`), MAKE_TEXT.centerPick);
});

const CENTERS = ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon'].map((id, i) => ({ id, name: `${id}센터`, is_visible: true, sort_order: i + 1 }));
const OWNER = { id: 'o', name: '총괄', role: 'owner' as const, center_id: null, center_ids: [] };
const ONE = { id: 'm1', name: '송도', role: 'manager' as const, center_id: 'songdo', center_ids: ['songdo'] };
const TWO = { id: 'm2', name: '둘', role: 'manager' as const, center_id: 'songdo', center_ids: ['songdo', 'cheongna'] };
const ctx = (admin: typeof OWNER | typeof ONE | typeof TWO, scope: string | null) => ({
  isOwner: admin.role === 'owner',
  multi: admin.role === 'manager' && admin.center_ids.length > 1,
  centers: CENTERS,
  admin,
  scope,
});

test('맡은 센터: 총괄은 빈 목록(= 모든 센터), 센터 1곳 · 여러 곳, center_ids 가 없으면 대표 센터 1곳', () => {
  assert.deepEqual(managedCenters(OWNER), []);
  assert.deepEqual(managedCenters(ONE), ['songdo']);
  assert.deepEqual(managedCenters(TWO), ['songdo', 'cheongna']);
  assert.deepEqual(managedCenters({ role: 'manager', center_id: 'gimpo' }), ['gimpo']);
});

test('이 센터를 다루나: 총괄은 통합(null) 포함 모두, 두 센터 관리자는 두 센터만(세 번째 · 통합 아님)', () => {
  for (const c of ['songdo', 'baegot', null]) assert.equal(managesCenter(OWNER, c), true);
  assert.deepEqual(['songdo', 'cheongna', 'baegot', null].map((c) => managesCenter(TWO, c)), [true, true, false, false]);
  assert.deepEqual(['songdo', 'cheongna'].map((c) => managesCenter(ONE, c)), [true, false]);
});

test('센터 고르기: 총괄은 5곳, 두 센터 관리자는 맡은 두 곳(센터 차례), 센터 1곳은 고르는 칸 없음', () => {
  assert.equal(canPickCenter(ctx(OWNER, null)), true);
  assert.equal(canPickCenter(ctx(TWO, null)), true);
  assert.equal(canPickCenter(ctx(ONE, 'songdo')), false);
  assert.deepEqual(pickableCenters(ctx(OWNER, null)).map((c) => c.id), CENTERS.map((c) => c.id));
  assert.deepEqual(pickableCenters(ctx({ ...TWO, center_ids: ['cheongna', 'songdo'] }, null)).map((c) => c.id), ['songdo', 'cheongna']);
  assert.deepEqual(pickableCenters(ctx(ONE, 'songdo')), []);
  assert.equal(allScopeLabel(ctx(OWNER, null)), '5개 센터 전체');
  assert.equal(allScopeLabel(ctx(TWO, null)), '맡은 센터 전체');
});

test('보관본 · 자료로 만들기에서 온 센터: 맡은 센터면 그대로, 아니면 지금 보는 센터(여러 센터의 "전체"면 비움 — 저장 전에 고름)', () => {
  assert.equal(ownCenterOr(ctx(OWNER, null), 'baegot'), 'baegot');
  assert.equal(ownCenterOr(ctx(OWNER, null), null), null);
  assert.equal(ownCenterOr(ctx(ONE, 'songdo'), 'cheongna'), 'songdo');
  assert.equal(ownCenterOr(ctx(TWO, null), 'cheongna'), 'cheongna');
  assert.equal(ownCenterOr(ctx(TWO, 'songdo'), 'baegot'), 'songdo');
  assert.equal(ownCenterOr(ctx(TWO, null), 'baegot'), null);
  assert.equal(ownCenterOr(ctx(TWO, null), null), null);
});

test('예약 숨기기 · 완전 삭제(센터 규칙) 단추: 두 센터 관리자는 두 센터 예약에만', () => {
  assert.deepEqual(['songdo', 'cheongna', 'baegot', null].map((c) => canHideInquiry(TWO, c)), [true, true, false, false]);
  assert.deepEqual(['songdo', 'cheongna'].map((c) => canHideInquiry(ONE, c)), [true, false]);
  assert.deepEqual(['songdo', 'cheongna', 'baegot'].map((c) => canDeleteInquiry(TWO, c, 'center')), [true, true, false]);
  assert.deepEqual(['songdo', 'cheongna'].map((c) => canDeleteInquiry(TWO, c, 'owner')), [false, false]);
});

test('계정 화면 여러 센터: 대표 센터는 지금 값이 남으면 그대로, 아니면 고른 첫 센터 · 총괄은 센터 없음 · 0곳은 막음', async () => {
  const { grantTargetMulti, centersOf, sameCenters } = await import('../accounts.ts');
  assert.deepEqual(grantTargetMulti('manager', ['songdo', 'cheongna'], 'cheongna'), { role: 'manager', center_id: 'cheongna', center_ids: ['cheongna', 'songdo'] });
  assert.deepEqual(grantTargetMulti('manager', ['cheongna', 'baegot'], 'songdo'), { role: 'manager', center_id: 'cheongna', center_ids: ['cheongna', 'baegot'] });
  assert.deepEqual(grantTargetMulti('manager', ['gimpo']), { role: 'manager', center_id: 'gimpo', center_ids: ['gimpo'] });
  assert.deepEqual(grantTargetMulti('owner', ['songdo']), { role: 'owner', center_id: null });
  assert.equal(grantTargetMulti('manager', []), null);
  assert.equal(grantTargetMulti('admin', ['songdo']), null);
  assert.deepEqual(centersOf({ role: 'manager', center_id: 'songdo' }), ['songdo']);
  assert.deepEqual(centersOf({ role: 'manager', center_id: 'songdo', center_ids: ['songdo', 'baegot'] }), ['songdo', 'baegot']);
  assert.deepEqual(centersOf({ role: 'owner', center_id: null, center_ids: [] }), []);
  assert.equal(sameCenters(['songdo', 'baegot'], ['baegot', 'songdo']), true);
  assert.equal(sameCenters(['songdo'], ['songdo', 'baegot']), false);
});

test('맡은 센터 전체로 거르기: 여러 센터 관리자가 센터를 고르지 않았을 때만 맡은 센터, 그 밖은 null(ctx.scope 로)', async () => {
  const { mineWhenAll, mineOrCommon } = await import('../my-centers.ts');
  assert.deepEqual(mineWhenAll(ctx(TWO, null)), ['songdo', 'cheongna']);
  assert.equal(mineWhenAll(ctx(TWO, 'cheongna')), null);
  assert.equal(mineWhenAll(ctx(OWNER, null)), null);
  assert.equal(mineWhenAll(ctx(ONE, 'songdo')), null);
  assert.equal(mineOrCommon(['songdo', 'cheongna']), 'center_id.in.(songdo,cheongna),center_id.is.null');
});
