/**
 * 공개 버튼 자동 검사(../publish-check.ts)와 금지 문구 공용 목록(src/lib/content-rules.ts)의 순수 함수 시험.
 * 실행: node --test scripts/check/publish-check.test.mjs (금지 문구가 들어 있어 src 밖에 둔다)
 * 시험 글은 모두 [가짜] 표시. 전화번호·주민번호는 모양만 맞춘 가짜 값.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANNED_PHRASES, findBanned } from '../../src/lib/content-rules.ts';
import { rules } from './rules.mjs';
import { BLOCKED_TEXT, CONFIRM_TEXT, confirmGate, hitLine, phoneKeys, publishCheck, sentenceAt, verdict, verdictText } from '../../src/lib/admin/publish-check.ts';

const kinds = (hits) => hits.map((x) => x.kind);

test('배포 검사와 공개 버튼 검사가 같은 목록을 쓴다', () => {
  const sample = '[가짜] 지역 최강 · 합격자 수 1위 · 상담은 원장이 직접 합니다';
  const deploy = rules.find((r) => r.id === 'banned-phrases').check('src/x.astro', sample).map((f) => f.message.split(' — ')[0]);
  const publish = findBanned(sample).map((b) => `"${b.match}"`);
  assert.deepEqual(publish, deploy);
  assert.equal(BANNED_PHRASES.length, 4);
});

test('통과: 금지 문구 · 개인정보 · 자리표시가 없는 글, 사진 자리와 링크는 자리표시가 아님', () => {
  const hits = publishCheck([
    { label: '제목', text: '가짜 시험 글: 12월 설명회 안내' },
    { label: '본문', text: '내신 최상위 · 11위 → 3위.\n\n[이미지 1]\n\n[신청 방법](https://example.com/)을 보세요.' },
  ]);
  assert.deepEqual(hits, []);
});

test('대괄호 머리말([안내] · [모집] · [가짜])은 막지 않고 확인을 받는다', () => {
  for (const title of ['[안내] 가짜 시험 글', '[모집] 가짜 시험 글', '[가짜] 글']) {
    const hits = publishCheck([{ label: '제목', text: title }]);
    assert.deepEqual(kinds(hits), ['placeholder']);
    assert.equal(verdict(hits), 'confirm');
    assert.equal(verdictText(hits), CONFIRM_TEXT);
  }
});

test('금지 문구·개인정보가 대괄호와 함께 걸리면 막는다', () => {
  const hits = publishCheck([{ label: '본문', text: '[안내] 가짜 시험. 지역 최고 학원입니다. 문의 010-1234-5678' }]);
  assert.deepEqual(kinds(hits), ['banned', 'privacy', 'placeholder']);
  assert.equal(verdict(hits), 'blocked');
  assert.equal(verdictText(hits), BLOCKED_TEXT);
  assert.equal(verdict([]), 'ok');
});

test('한 번 더 누르면 공개: 같은 내용이면 두 번째에 통과, 내용이 바뀌거나 막히는 글이면 다시 확인', () => {
  const gate = confirmGate();
  const a = publishCheck([{ label: '제목', text: '[안내] 가짜 시험 글' }]);
  const b = publishCheck([{ label: '제목', text: '[모집] 가짜 시험 글' }]);
  const bad = publishCheck([{ label: '제목', text: '[안내] 지역 최고 가짜 시험 글' }]);
  assert.equal(gate.pass(a), false, '첫 누름');
  assert.equal(gate.pass(a), true, '같은 내용 두 번째');
  assert.equal(gate.pass(b), false, '걸린 문장이 바뀌면 다시 확인');
  assert.equal(gate.pass(bad), false, '금지 문구');
  assert.equal(gate.pass(bad), false, '금지 문구는 몇 번 눌러도 막힘');
  assert.equal(gate.pass(b), false, '막힌 뒤에는 다시 확인부터');
  assert.equal(gate.pass(b, 'row-1'), false, '다른 줄');
  assert.equal(gate.pass(b, 'row-1'), true);
  assert.equal(gate.pass([]), true, '걸린 것 없으면 바로 통과');
});

test('금지 문구: 어느 칸의 어느 문장인지와 짧은 이유', () => {
  const hits = publishCheck([{ label: '본문', text: '가짜 시험. 첫 문장입니다. 지역 최고 수학 학원입니다. 셋째 문장.' }]);
  assert.deepEqual(kinds(hits), ['banned']);
  assert.equal(hits[0].field, '본문');
  assert.equal(hits[0].sentence, '지역 최고 수학 학원입니다.');
  assert.equal(hits[0].match, '최고');
  assert.equal(hits[0].why, '비교·최상급 표현은 객관적 근거 없이 쓸 수 없습니다.');
  assert.match(hitLine(hits[0]), /^본문: "지역 최고 수학 학원입니다\." — 최고 · /);
});

test('개인정보 모양: 전화번호(센터 대표 전화는 허용) · 이메일 · 주민번호(앞부분만 보임)', () => {
  const text = '가짜 시험 문의 010-1234-5678 또는 032.000.0000\n메일 fake@example.test\n번호 900101-1234567';
  const all = publishCheck([{ label: '본문', text }]);
  assert.deepEqual(kinds(all), ['privacy', 'privacy', 'privacy', 'privacy']);
  assert.ok(all.some((x) => x.match === '900101-1…'), '주민번호는 앞 8자만');
  assert.ok(!all.some((x) => x.match.includes('1234567')), '주민번호가 전화번호로 다시 잡히지 않음');
  const allowed = publishCheck([{ label: '본문', text }], { allowPhones: phoneKeys('032-000-0000') });
  assert.deepEqual(allowed.map((x) => x.match), ['900101-1…', 'fake@example.test', '010-1234-5678']);
});

test('채우지 않은 [자리표시]: 남으면 대괄호 글자로 걸림(확인)', () => {
  const hits = publishCheck([{ label: '요약', text: '가짜 시험: 개강일은 [개강일 확인 필요]입니다.' }]);
  assert.deepEqual(kinds(hits), ['placeholder']);
  assert.equal(hits[0].match, '[개강일 확인 필요]');
});

test('문장 자르기: 줄바꿈·마침표 기준, 길면 걸린 곳 둘레', () => {
  assert.equal(sentenceAt('가. 나다 라.\n마', 3, 2), '나다 라.');
  const long = `${'가'.repeat(100)}최고${'나'.repeat(100)}`;
  const s = sentenceAt(long, 100, 2);
  assert.ok(s.startsWith('…') && s.endsWith('…') && s.includes('최고'));
});
