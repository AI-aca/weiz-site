/**
 * Google 계정 권한 승인(Item 149) 화면 규칙 — 역할 표기 · 꼬리표 · 보호 계정 · 승인 대상 · 사전 등록 칸 검사 · OAuth 오류 글 · 로그인 안내.
 * 네트워크 없음. 화면 흐름 전체는 admin-mock.e2e.mjs(로그인 · 관리자 계정)가 본다.
 * 실행: node --test src/lib/admin/__tests__/google-auth.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CLAIM_TEXT,
  MANAGER_LABEL,
  OWNER_LABEL,
  accountBadges,
  grantTarget,
  isProtected,
  oauthErrorText,
  preApproveProblems,
  roleLabel,
} from '../accounts.ts';

test('역할 표기: DB owner → "총괄 관리자", manager → "{센터명} 관리자"(예전 "통합 관리자" 아님)', () => {
  assert.equal(OWNER_LABEL, '총괄 관리자');
  assert.equal(MANAGER_LABEL, '센터 관리자');
  assert.equal(roleLabel('owner', '통합'), '총괄 관리자');
  assert.equal(roleLabel('manager', '송도센터'), '송도센터 관리자');
});

test('관리자 카드 꼬리표: 역할 · 마스터 · 비활성 · 나 차례', () => {
  assert.deepEqual(accountBadges({ role: 'owner', is_master: true, disabled: false }, '통합', true), ['총괄 관리자', '마스터', '나']);
  assert.deepEqual(accountBadges({ role: 'manager', is_master: false, disabled: true }, '김포한강센터', false), ['김포한강센터 관리자', '비활성']);
  // 묶음 GA 적용 전 함수(is_master 없음)도 그대로 그린다
  assert.deepEqual(accountBadges({ role: 'manager', disabled: false }, '청라센터', false), ['청라센터 관리자']);
});

test('보호 계정: 나 자신과 마스터는 권한 · 비활성화 단추를 숨긴다', () => {
  assert.equal(isProtected({ id: 'me', is_master: false }, 'me'), true);
  assert.equal(isProtected({ id: 'm', is_master: true }, 'me'), true);
  assert.equal(isProtected({ id: 'x', is_master: false }, 'me'), false);
  assert.equal(isProtected({ id: 'x' }, 'me'), false);
});

test('승인 · 사전 등록 · 권한 저장 대상: 총괄은 센터 null, 센터 관리자는 센터 필수, 그 밖은 null', () => {
  assert.deepEqual(grantTarget('owner', 'songdo'), { role: 'owner', center_id: null });
  assert.deepEqual(grantTarget('owner', ''), { role: 'owner', center_id: null });
  assert.deepEqual(grantTarget('manager', 'cheongna'), { role: 'manager', center_id: 'cheongna' });
  assert.equal(grantTarget('manager', ''), null);
  assert.equal(grantTarget('admin', 'songdo'), null);
});

test('사전 등록 칸 검사: 이메일 · 이름 · (센터 관리자면) 센터를 한 번에', () => {
  assert.deepEqual(
    preApproveProblems({ email: 'not-mail', name: ' ', role: 'manager', center_id: '' }).map(([k]) => k),
    ['email', 'name', 'center'],
  );
  assert.deepEqual(preApproveProblems({ email: ' a@b.co ', name: '홍길동', role: 'owner', center_id: '' }), []);
  assert.deepEqual(preApproveProblems({ email: 'a@b.co', name: '홍길동', role: 'manager', center_id: 'songdo' }), []);
  assert.equal(preApproveProblems({ email: 'a@b', name: 'x', role: 'owner', center_id: '' })[0][1], 'Google 계정 이메일 주소를 확인하세요.');
});

test('Google 복귀 오류: 취소 · 가입 막힘 · 그 밖 — 영어 원문 없이 한국어, 오류 없으면 null', () => {
  assert.equal(oauthErrorText('', ''), null);
  assert.equal(oauthErrorText('', '#access_token=abc&expires_in=3600'), null);
  const cancel = oauthErrorText('', '#error=access_denied&error_description=The+user+denied+the+request');
  assert.equal(cancel, 'Google 로그인을 취소했습니다. 다시 하려면 아래 단추를 누르세요.');
  assert.equal(oauthErrorText('?error=access_denied&error_description=Signups+not+allowed+for+this+instance', ''), '이 Google 계정으로는 로그인할 수 없습니다. 총괄 관리자에게 문의하세요.');
  const other = oauthErrorText('', '#error=server_error&error_description=Unable+to+exchange+external+code');
  assert.equal(other, 'Google 로그인을 마치지 못했습니다. 잠시 뒤 다시 시도하세요.');
  for (const t of [cancel, other]) assert.doesNotMatch(t ?? '', /denied|exchange|Unable/);
});

test('로그인 안내 글: 대기 · 거절 · 비활성 · 요청 보냄은 총괄 관리자를 가리킨다', () => {
  assert.equal(CLAIM_TEXT.pending, '이미 승인 대기 중입니다. 다시 요청하지 않아도 됩니다. 총괄 관리자에게 어느 센터에서 일하는지 알려 주고, 승인된 뒤 다시 로그인하세요.');
  assert.equal(CLAIM_TEXT.rejected, '승인이 거절된 계정입니다. 총괄 관리자에게 문의하세요.');
  assert.equal(CLAIM_TEXT.disabled, '비활성화된 계정입니다. 총괄 관리자에게 문의하세요.');
  assert.equal(CLAIM_TEXT.requested, '승인 요청을 보냈습니다. 총괄 관리자에게 어느 센터에서 일하는지 알려 주세요. 승인되면 이 화면에서 다시 로그인해 들어옵니다(승인 알림은 따로 가지 않습니다).');
  for (const t of Object.values(CLAIM_TEXT)) assert.doesNotMatch(t, /통합 관리자|비밀번호|초대/);
});
