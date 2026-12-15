/**
 * 예약 개인정보 안내 문구(src/lib/privacy.ts)를 동의 묶음 · 처리방침 · 삭제 SQL 이 같은 곳에서 쓰는지 본다.
 * 실행: node --test src/lib/__tests__/privacy.test.ts
 *
 * - 보관 기간 문장이 한 상수(RETENTION_PERIOD)에서 나오고, 두 화면 소스에 기간 글자를 따로 적지 않았는지
 * - 동의 묶음에 "확정 필요" 자리표시가 남지 않았는지(법인 이름 자리표시는 BookingForm 이 넘기는 값이라 여기 없음)
 * - 삭제 SQL 의 interval 이 RETENTION_YEARS 와 같은지
 * - 총괄이 정한 문구(원장님 위임 2026-12-15)가 그대로인지
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GUARDIAN_ADMIN_HINT,
  GUARDIAN_TEXT,
  OPTIONAL_ITEMS,
  PURPOSE,
  REQUIRED_ITEMS,
  RETENTION_CONSENT,
  RETENTION_PERIOD,
  RETENTION_POLICY,
  RETENTION_YEARS,
  SCHEDULE_ITEM,
  refusalText,
} from '../privacy.ts';

const read = (rel: string) => readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf8');
const consent = read('src/components/forms/internal/Consent.astro');
const policy = read('src/pages/privacy/index.astro');
const inbox = read('src/lib/admin/screens/inbox.ts');
const sql = read('supabase/inquiries-retention.sql');

/** 주석을 뺀 소스(설명 주석에 적힌 말은 화면에 나오지 않는다) */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

test('보관 기간: 동의 묶음 · 처리방침 문장이 같은 기간 상수에서 나온다', () => {
  assert.equal(RETENTION_PERIOD, '예약 접수일로부터 1년');
  assert.ok(RETENTION_CONSENT.startsWith(RETENTION_PERIOD), RETENTION_CONSENT);
  assert.ok(RETENTION_POLICY.startsWith(RETENTION_PERIOD), RETENTION_POLICY);
  assert.equal(RETENTION_CONSENT, '예약 접수일로부터 1년. 그 전에 삭제를 요청하시면 바로 삭제합니다.');
  assert.equal(RETENTION_POLICY, '예약 접수일로부터 1년 동안 보관하고, 기간이 지나거나 삭제를 요청하시면 지체 없이 파기합니다.');
});

test('보관 기간: 두 화면이 상수를 쓰고 기간 글자를 따로 적지 않는다(굵게 표시)', () => {
  assert.match(consent, /from '\.\.\/\.\.\/\.\.\/lib\/privacy'/);
  assert.match(policy, /from '\.\.\/\.\.\/lib\/privacy'/);
  assert.match(code(consent), /<strong[^>]*>\{RETENTION_CONSENT\}<\/strong>/, '동의 묶음의 보유·이용 기간은 굵게');
  assert.match(code(policy), /<strong[^>]*>\{RETENTION_POLICY\}<\/strong>/);
  for (const [name, src] of [
    ['Consent.astro', consent],
    ['privacy/index.astro', policy],
  ]) {
    assert.doesNotMatch(code(src), /접수일로부터|\d+\s*년\s*(동안|간)|\d+\s*개월/, `${name}: 기간 글자는 src/lib/privacy.ts 에서만`);
  }
});

test('동의 묶음: "확정 필요" 자리표시가 남지 않고, 정한 문구를 상수로 쓴다', () => {
  assert.doesNotMatch(consent, /확정 필요|확인 필요|원장님 확정/);
  for (const name of ['PURPOSE', 'GUARDIAN_TEXT', 'REQUIRED_ITEMS', 'OPTIONAL_ITEMS', 'SCHEDULE_ITEM', 'refusalText(action)']) {
    assert.ok(code(consent).includes(`{${name}`), `Consent.astro 가 ${name} 를 쓴다`);
  }
  // 동의 칸은 미리 체크하지 않는다
  assert.doesNotMatch(code(consent), /\bchecked\b/);
});

test('처리방침: 목적 · 항목 · 법정대리인 문장을 동의 묶음과 같은 상수에서 꺼낸다', () => {
  for (const name of ['PURPOSE', 'GUARDIAN_TEXT', 'REQUIRED_ITEMS', 'OPTIONAL_ITEMS', 'SCHEDULE_ITEM', 'DESTROY_METHOD']) {
    assert.ok(code(policy).includes(name), `privacy/index.astro 가 ${name} 를 쓴다`);
  }
  assert.ok(inbox.includes('GUARDIAN_ADMIN_HINT'), '관리자 예약 상세 도움말');
});

test('삭제 SQL 의 보관 기간이 RETENTION_YEARS 와 같다', () => {
  const body = sql.replace(/^\s*--.*$/gm, '');
  const intervals = [...body.matchAll(/interval\s+'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(intervals, [`${RETENTION_YEARS} year`]);
  assert.match(body, /cron\.schedule\('inquiries-retention'/);
  assert.match(body, /revoke execute on function public\.inquiries_purge_expired\(\) from public, anon, authenticated/);
});

test('정한 문구(원장님 위임 2026-12-15)', () => {
  assert.equal(PURPOSE, '진단 테스트·상담·설명회 예약 접수, 일정 확인과 안내 연락');
  assert.deepEqual([...REQUIRED_ITEMS, SCHEDULE_ITEM], ['학생 이름', '학교', '학년', '학부모 연락처', '희망 날짜·시간']);
  assert.deepEqual(OPTIONAL_ITEMS, ['관심 분야(기타 직접 입력 포함)']);
  assert.equal(
    refusalText('예약'),
    '동의를 거부할 수 있습니다. 필수 항목에 동의하지 않으면 온라인으로 예약할 수 없으며, 센터 전화로 문의하실 수 있습니다. 선택 항목은 적지 않아도 예약할 수 있습니다.',
  );
  assert.equal(
    GUARDIAN_TEXT,
    '학생 정보는 학부모(법정대리인)가 직접 입력하고 동의합니다. 만 14세 미만 학생의 예약은 센터가 예약 확인 전화를 드릴 때 보호자의 동의를 다시 확인합니다.',
  );
  assert.equal(GUARDIAN_ADMIN_HINT, '만 14세 미만 학생이면 확인 전화에서 보호자 동의를 다시 여쭙니다.');
  assert.doesNotMatch(PURPOSE, /홍보|광고|마케팅/);
});
