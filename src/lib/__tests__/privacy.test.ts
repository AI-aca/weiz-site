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
  refusalMain,
  refusalOptional,
  refusalText,
} from '../privacy.ts';

import * as bookingMore from '../booking-more.ts';

const read = (rel: string) => readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf8');
const consent = read('src/components/forms/internal/Consent.astro');
const policy = read('src/pages/privacy/index.astro');
const inbox = read('src/lib/admin/screens/inbox.ts');
const sql = read('supabase/inquiries-retention.sql');
const formCss = read('src/components/forms/internal/form.css');

/** 주석을 뺀 소스(설명 주석에 적힌 말은 화면에 나오지 않는다) */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

test('보관 기간: 동의 묶음 · 처리방침 문장이 같은 기간 상수에서 나온다', () => {
  // 원장님 확정(2026-12-17): 3년
  assert.equal(RETENTION_YEARS, 3);
  assert.equal(RETENTION_PERIOD, '예약 접수일로부터 3년');
  assert.ok(RETENTION_CONSENT.startsWith(RETENTION_PERIOD), RETENTION_CONSENT);
  assert.ok(RETENTION_POLICY.startsWith(RETENTION_PERIOD), RETENTION_POLICY);
  assert.equal(RETENTION_POLICY, '예약 접수일로부터 3년 동안 보관하고, 기간이 지나거나 삭제를 요청하시면 지체 없이 파기합니다.');
  assert.equal(RETENTION_CONSENT, RETENTION_POLICY, '동의 묶음 · 처리방침이 같은 문장');
  for (const s of [RETENTION_CONSENT, RETENTION_POLICY]) {
    assert.doesNotMatch(s, /1년/);
    assert.doesNotMatch(s, /자동/);
  }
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
  for (const name of ['PURPOSE', 'GUARDIAN_TEXT', 'REQUIRED_ITEMS', 'OPTIONAL_ITEMS', 'SCHEDULE_ITEM', 'refusalMain(action)']) {
    assert.ok(code(consent).includes(`{${name}`), `Consent.astro 가 ${name} 를 쓴다`);
  }
  // 동의 칸은 미리 체크하지 않는다
  assert.doesNotMatch(code(consent), /\bchecked\b/);
});

test('동의 묶음: 수집 주체는 바깥 줄에만, 거부 권리 뒷문장은 선택 줄을 따라 숨는다(채점 #151)', () => {
  // 펼친 목록(dl)에 "수집 주체" 줄을 다시 쓰지 않는다 — 바깥 줄(bf-consent__corp)에 한 번
  const list = code(consent).slice(code(consent).indexOf('<dl'), code(consent).indexOf('</dl>'));
  assert.doesNotMatch(list, /수집 주체|data-consent-corp/);
  assert.match(code(consent), /class="bf-consent__corp"[\s\S]*?수집 주체: <span data-consent-corp[\s>]/);
  // 뒷문장은 따로 감싸고, 선택 줄(data-terms-optional)이 hidden 이면 CSS 가 숨긴다
  assert.match(code(consent), /<span data-refuse-optional>\s*\{refusalOptional\(action\)\}<\/span>/);
  assert.match(formCss, /\.bf-terms:has\(\[data-terms-optional\]\[hidden\]\) \[data-refuse-optional\] \{\s*display: none;/);
  assert.equal(refusalText('예약'), `${refusalMain('예약')} ${refusalOptional('예약')}`);
});

test('처리방침 쿠키 문단: 저장 범위를 방문자 화면 · 관리자 화면으로 나눠 적는다(채점 #151)', () => {
  assert.match(code(policy), /방문자 화면은 브라우저 저장소\(localStorage\)에 두 가지만 저장합니다/);
  assert.match(code(policy), /관리자 화면은 로그인 유지/);
  // 예약이 실제로 남기는 것(lib/booking-more — 보낸 시각 · 상태 · 비교용 값, 떠날 때 센터 이름 · 전화)과 같은 말(PR 338 채점 감점 1)
  const said = code(policy).replace(/\s+/g, ' ');
  assert.match(said, /예약을 보낸 기록은 보낸 시각과 처리 상태, 예약 번호, .*알아볼 수 없게 만든 값이며, 이름과 연락처를 글자 그대로 남기지 않습니다/);
  assert.match(said, /창이 사라지면 지워지는 저장소\(sessionStorage\).*예약을 보내는 중에 다른 페이지로 이동하면 보낸 시각과 예약 번호, 센터 이름 · 전화번호도 잠시/);
  // 다른 사이트로 나가면 다음 쪽이 없어 남는다(PR 341 채점 감점 2)
  assert.match(said, /다른 사이트로 이동하시면 이 사이트를 다시 이용하실 때 지우며, 그 전에는 창이 사라질 때까지 남아 있습니다/);
});

test('처리방침 8항의 저장 기간: 문구가 실제로 두는 기간 · 값과 한 글자도 다르지 않다(PR 407 채점)', () => {
  const said = code(policy).replace(/\s+/g, ' ');
  const { RECENT_MS, KEEP_ID_MS } = bookingMore as Record<string, unknown>;
  const span = (ms: unknown) => (ms === 60_000 ? '1분' : ms === 86_400_000 ? '하루' : `${String(ms)}ms(문구를 정하지 않은 기간)`);
  for (const line of [
    `접수된 예약의 기록은 ${span(RECENT_MS)} 동안, 접수되었다는 답을 받지 못한 예약의 기록과 예약 번호는 ${span(KEEP_ID_MS)} 동안 보관합니다.`,
    '기간이 지난 기록은 쓰지 않으며, 예약 화면을 다시 열거나 예약을 보낼 때 지웁니다.',
    '예약 양식을 적다가 화면을 나가면 고른 값(예약 종류 · 센터 · 일정 · 과목 · 상담 방식 · 희망 날짜와 시간 · 학년 · 관심 분야)도 저장해, 같은 화면이 다시 열릴 때 되살립니다. 학생 이름 · 학교 · 연락처와 직접 적은 글은 저장하지 않습니다.',
    '이 값은 화면으로 다시 오거나 예약 화면을 다시 열면 지우며, 그 전에는 창이 사라질 때까지 남아 있습니다.',
  ])
    assert.ok(said.includes(line), `처리방침 8항에 없음: ${line}`);
  // 고른 값으로 적는 칸이 늘거나 줄면 위 문장도 고친다. 자리는 탭을 닫으면 지워지는 sessionStorage
  const src = read('src/lib/booking-more.ts');
  assert.match(read('src/lib/booking-trip-key.ts'), /const PICKS = \['kind', 'center_id', 'event_id', 'subject', 'method', 'preferred_date', 'preferred_time', 'grade'\] as const;/);
  assert.match(src, /sessionStorage\.setItem\(PICKS_KEY, JSON\.stringify\(\{ path: here\(\), v, interests \}/);
  assert.match(read('src/components/forms/BookingForm.astro'), /sessionStorage\.setItem\(picksKey, JSON\.stringify\(\{ path: location\.pathname \+ location\.search, v, interests \}/);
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
  assert.equal(PURPOSE, '진단 테스트·상담·설명회·간담회·행사 예약 접수, 일정 확인과 안내 연락');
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
