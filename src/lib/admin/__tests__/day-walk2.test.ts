/**
 * 하루 줄기 4차(2026-12-25)에서 찾은 것 — 화면 없이 보는 조각. 화면은 day-walk2.e2e.mjs(admin-mock 단계).
 * 활동 로그의 상세 줄 · 막힌 계정의 로그인 글 · 센터 정보 견주기(center-save.ts).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLAIM_TEXT, oauthErrorText } from '../accounts.ts';
import { centerChanges, centerMerge, tidyPhone } from '../center-save.ts';
import * as logs from '../logs.ts';

test('활동 로그 상세: 칸 코드 · 센터 코드 대신 이름으로, 계정의 센터 묶음은 "맡은 센터"', () => {
  const lines = logs.detailLines as (row: unknown, name?: (id: string) => string) => [string, string][];
  const name = (id: string) => ({ songdo: '송도센터', cheongna: '청라센터' })[id] ?? id;
  const text = lines({ action: 'account_center', target_type: 'admin', target_id: null, category: 'account', meta: { center_ids: ['songdo', 'cheongna'] } }, name).map((l) => l.join(': ')).join('\n');
  assert.match(text, /맡은 센터: 송도센터 · 청라센터/);
  assert.doesNotMatch(text, /songdo|cheongna|center_ids/);
  const center = lines({ action: 'update', target_type: 'center', target_id: 'songdo', category: 'center', meta: { fields: ['closed_weekdays', 'kakao_url'] } }, name).map((l) => l.join(': ')).join('\n');
  assert.doesNotMatch(center, /closed_weekdays|kakao_url/, center);
  assert.match(center, /정기 휴무 요일/);
});

test('막힌 계정이 Google 로그인에서 돌아오면 취소가 아니라 비활성화라고 말한다', () => {
  assert.equal(oauthErrorText('', '#error=access_denied&error_code=user_banned&error_description=User+is+banned'), CLAIM_TEXT.disabled);
});

test('센터 정보 견주기: 고친 칸만 보내고, 같은 칸을 남이 바꿨으면 겹침 · 다른 칸이면 남의 값을 둔다', () => {
  const base = { phone: '032-111-2222', hours: '월–금', address: null, closed_weekdays: [3], subjects: ['math', 'science'] };
  const form = { ...base, address: '', hours: '월–토', subjects: ['science', 'math'] };
  const changes = centerChanges(base, form);
  assert.deepEqual(changes, { hours: '월–토' });
  assert.deepEqual(centerMerge(base, { ...base, phone: '032-999-0000' }, form, changes), { clash: [], theirs: ['phone'] });
  assert.deepEqual(centerMerge(base, { ...base, hours: '월–일' }, form, changes), { clash: ['hours'], theirs: [] });
  assert.deepEqual(centerMerge(base, { ...base, hours: '월–토' }, form, changes), { clash: [], theirs: [] }, '남이 같은 값으로 바꾼 것은 겹침이 아니다');
  // 휴무 요일을 아직 고르지 않은 센터는 늘 정해 보낸다
  assert.deepEqual(centerChanges({ closed_weekdays: null }, { closed_weekdays: [] }), { closed_weekdays: [] });
});

test('숫자만 적은 전화는 하이픈 꼴로, 다른 글자가 섞였으면 적은 그대로', () => {
  assert.equal(tidyPhone('0321112222'), '032-111-2222');
  assert.equal(tidyPhone('032-111-2222 (내선 3)'), '032-111-2222 (내선 3)');
});
