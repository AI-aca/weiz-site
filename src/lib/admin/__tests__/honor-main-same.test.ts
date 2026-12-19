/**
 * 성질 시험(관리자 고침 5차 — 독립 재채점 271 Vm8Qr2Tx5Jn9Bc4 막는 문제 1): 묶음 낱말이 없는 줄은 이 브랜치의 판정이 main(c32b1d2)과 같다.
 * main 판정은 고정 값(honor-main-c32b1d2.json — main 의 publish-check.ts honorHits 로 뜬 값)이다. 표본은 honor-main-samples.mjs(지난 고정 묶음 ·
 * 채점자가 든 줄 · 앞 낱말 × 사이 낱말 × 이름 × 점수 조합). 묶음 낱말이 있는 줄은 main 과 다를 수 있다(설명 문장 통과 — docs/08 알려진 한계).
 *
 * 실행: node --test src/lib/admin/__tests__/honor-main-same.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { honorHits } from '../publish-check.ts';
import { hasGroupWord, honorSamples, verdictShape } from './honor-main-samples.mjs';

interface MainFixture {
  base: string;
  count: number;
  verdicts: [string, string][];
}
const main = JSON.parse(readFileSync(new URL('./honor-main-c32b1d2.json', import.meta.url), 'utf8')) as MainFixture;
const samples = honorSamples() as string[];

test('main 고정 값이 표본과 같은 목록이다(표본을 바꾸면 고정 값을 다시 뜬다)', () => {
  assert.equal(main.base, 'c32b1d2');
  assert.deepEqual(main.verdicts.map((r) => r[0]), samples);
  assert.ok(samples.length >= 1000, `표본 ${samples.length}개`);
});

test('묶음 낱말이 없는 줄은 판정이 main(c32b1d2)과 같다(고침 5차 — 앞 낱말 · 사이 낱말 · 실명 · 점수 조합)', () => {
  const want = new Map(main.verdicts);
  let n = 0;
  const diff: string[] = [];
  for (const body of samples) {
    if (hasGroupWord(body)) continue;
    n += 1;
    const got = verdictShape(honorHits('본문', body));
    if (got !== want.get(body)) diff.push(`${JSON.stringify(body)}\n  지금 ${got}\n  main ${want.get(body)}`);
  }
  assert.ok(n >= 1000, `묶음 낱말 없는 표본 ${n}개`);
  assert.equal(diff.length, 0, `main 과 판정이 다른 줄 ${diff.length}개:\n${diff.slice(0, 10).join('\n')}`);
});

test('채점 줄: 앞 낱말 뒤 실명은 main 처럼 첫 낱말로 막고, 묶음 설명 문장은 통과(고침 5차)', () => {
  const first = (line: string) => honorHits('본문', `[가짜] 소개\n${line}`).filter((x) => x.kind === 'roster_name').length;
  for (const line of ['올해 김민수 95점', '올해 2학기 김민수 95점', '- 우리 김민수 95점', '이번 학기 김민수 A중 2 95', '센터 김민수 95', '김민수 평균 95점', '민수 평균 95점']) {
    assert.equal(first(line), 1, line);
  }
  for (const line of ['올해 수학 평균 96점', '총 12명이 90점 이상', '가짜중학교 수학 평균 82점', '김O수 A중 2 95', '우리 센터 90점 이상 비율 80', '올해 우수자 비율 45%']) {
    assert.deepEqual(honorHits('본문', `[가짜] 소개\n${line}`), [], line);
  }
});
