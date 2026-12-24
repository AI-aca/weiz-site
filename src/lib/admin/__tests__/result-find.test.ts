/**
 * 합격 실적 목록 찾기(관리자 점검 1219 D-1 — ../result-find.ts): 이름 일부 · 학교 · 빈칸 무시 · 칸 넘어 맞지 않음 · 1,200줄 빠르기.
 * 실행: node --test --experimental-strip-types src/lib/admin/__tests__/result-find.test.ts
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { entryFindKey, findKey, findMatches } from '../result-find.ts';
import { compareTime } from '../../__tests__/linear-time.mjs';

const row = (o: Partial<{ masked_name: string; institution: string; detail: string | null; origin_school: string | null }> = {}) => ({
  masked_name: '김O수',
  institution: '[가짜] 다온과학고',
  detail: null,
  origin_school: '[가짜] 송도 중학교',
  ...o,
});

test('이름 일부 · 성만 · 가운데 빈칸 · 영문 대소문자로 찾는다', () => {
  const key = entryFindKey(row(), '김민수');
  assert.equal(findMatches(key, '민수'), true);
  assert.equal(findMatches(key, '김'), true);
  assert.equal(findMatches(key, '김 민'), true);
  assert.equal(findMatches(key, '이민수'), false);
  assert.equal(findMatches(entryFindKey(row({ institution: 'KAIST 영재원' }), null), 'kaist'), true);
});

test('학교: 합격 학교 · 출신 학교 · 과정 이름 어디든', () => {
  const key = entryFindKey(row({ detail: '[가짜] 정보 과정' }), '김민수');
  assert.equal(findMatches(key, '다온과학'), true);
  assert.equal(findMatches(key, '송도중'), true, '출신 학교 빈칸을 빼고 견줌');
  assert.equal(findMatches(key, '정보 과정'), true);
});

test('실명을 못 읽은 줄(다른 센터 줄)은 가린 이름으로만 맞는다 · 빈 찾기는 모두 맞음', () => {
  const key = entryFindKey(row(), null);
  assert.equal(findMatches(key, '민수'), false);
  assert.equal(findMatches(key, '김O수'), true);
  assert.equal(findMatches(key, '   '), true);
});

test('칸을 넘어 맞지 않는다(이름 끝 + 학교 앞)', () => {
  const key = entryFindKey(row({ masked_name: '박O준', institution: '나루과학고', origin_school: null }), '박서준');
  assert.equal(findMatches(key, '준나루'), false);
  assert.equal(findKey(' 가 나 '), '가나');
});

test('1,200줄 × 찾기 100번이 같은 글자 맞대기 100번의 몇 배 안(줄마다 찾기 글자는 한 번만 만든다)', async () => {
  const keys = Array.from({ length: 1200 }, (_, i) => entryFindKey(row({ institution: `[가짜] 학교${i}` }), `가짜학생${i}`));
  const search = (match: (key: string, q: string) => boolean) => () => {
    let hits = 0;
    for (let q = 0; q < 100; q += 1) hits += keys.filter((k) => match(k, `학생${q}`)).length;
    assert.ok(hits > 100);
  };
  // 절대 시간(0.5초) 대신 같은 실행에서 가장 단순한 맞대기와 견준다. 지금 1.0배 · 줄마다 찾기 글자를 다시 만들면 2.5배(2026-12-24)
  const r = await compareTime(search((k, q) => k.includes(q.normalize('NFC').replace(/\s+/g, '').toLowerCase())), search(findMatches), { maxRatio: 1.8 });
  assert.ok(r.ok, r.why);
});
