/**
 * 내신 우수자 직접 쓰기의 명단 넣는 칸(관리자 점검 1219 X1 — ../editor/roster-input.ts) 규칙 시험. 이름 · 학교는 지어낸 [가짜].
 *
 * 실행: node --test src/lib/admin/__tests__/roster-input.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBody } from '../../post-body.ts';
import { isMaskedName } from '../../roster-rules.ts';
import { HONOR_CATEGORY, postCheckFields, publishCheck, rosterSummary } from '../publish-check.ts';
import { blankRosterRow, maskRosterName, nextRosterRow, oldRosterCount, parseRosterPaste, replaceRosters, rosterMarkdown, rosterRowError, rostersFromBody, ROSTER_TEXT, type RosterRow } from '../editor/roster-input.ts';

const row = (name: string, school: string, grade: string, subject: string, score: string): RosterRow => ({ name, school, grade, subject, score });

test('이름 가리기는 W-HUB 명단과 같은 꼴(가린 꼴 판정 isMaskedName 을 통과)', () => {
  const cases: [string, string][] = [
    ['김민현', '김O현'],
    ['이준', '이O'],
    ['남궁민수', '남OO수'],
    ['김민현2', '김O현'],
    [' 박 서연 ', '박O연'],
    ['James', 'JOOOO'],
    ['Li', 'LO'],
    ['김O현', '김O현'],
  ];
  for (const [raw, want] of cases) {
    assert.equal(maskRosterName(raw), want, raw);
    assert.ok(isMaskedName(want), want);
  }
});

test('90점 미만 · 숫자 아닌 점수 · 빈 이름 줄은 넣지 않고 까닭을 돌려준다', () => {
  assert.equal(rosterRowError(row('김O현', '가짜중', '중2', '수학', '95.5')), null);
  assert.equal(rosterRowError(row('김O현', '가짜중', '중2', '수학', '90')), null);
  assert.equal(rosterRowError(row('김O현', '가짜중', '중2', '수학', '89.99')), ROSTER_TEXT.below);
  assert.equal(rosterRowError(row('김O현', '가짜중', '중2', '수학', '구십')), ROSTER_TEXT.badScore);
  assert.equal(rosterRowError(row('', '가짜중', '중2', '수학', '95')), ROSTER_TEXT.noName);
});

test('본문 글은 지금 명단 문법(4칸 접는 명단) — 과목마다 묶음, 학교 가나다순, 실명 · 90점 미만 없음, 자동 검사 통과', () => {
  const rows = [row('최민수', '하늘중', '중2', '수학', '98'), row('김가람', '가짜중', '중2', '수학', '95'), row('이하늘', '가짜중', '중1', '영어', '85'), row('박서연', '가짜중', '중1', '', '100')];
  const md = rosterMarkdown(rows);
  assert.ok(!/최민수|김가람|이하늘|박서연/.test(md), '실명이 본문에 없다');
  const blocks = parseBody(md).blocks.filter((b) => b.t === 'roster');
  assert.equal(blocks.length, 2, '수학 · 명단(과목 없음) 두 묶음, 85점 영어 줄은 빠짐');
  assert.match(md, /^::: 명단 펼침: 수학 · 2명$/m);
  assert.match(md, /^::: 명단 펼침: 명단 · 1명$/m);
  assert.match(md, /\| 김O람 \| 가짜중 \| 중2 \| 95 \|\n\| 최O수 \| 하늘중 \| 중2 \| 98 \|/);
  assert.deepEqual(rosterSummary(md), { people: 3, unmasked: 0, below: 0, badScore: 0 });
  const hits = publishCheck(postCheckFields({ title: '우수자', body: md, category: HONOR_CATEGORY }));
  assert.deepEqual(hits, []);
});

test('본문의 명단 블록만 바꾸고 다른 글은 그대로 · 다시 읽으면 같은 줄', () => {
  const body = ['머리 글입니다.', '', '::: 명단: 옛 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| --- | --- | --- | --- |', '| 정O린 | 가짜고 | 고1 | 91 |', ':::', '', '끝 글입니다.'].join('\n');
  const md = rosterMarkdown([row('김O현', '가짜중', '중2', '수학', '97')]);
  const next = replaceRosters(body, md);
  assert.ok(next.startsWith('머리 글입니다.\n\n끝 글입니다.\n\n::: 명단 펼침: 수학 · 1명'));
  assert.ok(!next.includes('정O린'));
  assert.deepEqual(rostersFromBody(next), [row('김O현', '가짜중', '중2', '수학', '97')]);
  assert.deepEqual(rostersFromBody(body), [row('정O린', '가짜고', '고1', '', '91')].map((r) => ({ ...r, subject: '옛' })));
  // 줄이 모두 빠지면 명단 블록만 없어진다
  assert.equal(replaceRosters(body, ''), '머리 글입니다.\n\n끝 글입니다.');
});

test('엑셀 붙여넣기: 탭 칸 → 줄(이름은 바로 가림, "점" 떼기), 머리 줄이 있으면 칸 이름으로 맞춤, 탭 없는 글은 보통 붙여넣기', () => {
  assert.deepEqual(parseRosterPaste('김민현\t가짜중\t중2\t수학\t98점\r\n이하늘\t가짜중\t중1\t영어\t85\r\n'), [row('김O현', '가짜중', '중2', '수학', '98'), row('이O늘', '가짜중', '중1', '영어', '85')]);
  assert.deepEqual(parseRosterPaste('점수\t이름\t과목\n99\t박서연\t국어'), [row('박O연', '', '', '국어', '99')]);
  assert.equal(parseRosterPaste('그냥 글'), null);
});

test('점수 칸 없는 옛 3칸 명단은 명단 칸이 맡지 않고 본문에 그대로 남는다(고쳐도 빠지지 않음 — PR #266 채점 권고 2)', () => {
  const old = ['::: 명단: 중1 · 2명', '| 이름 | 학교 | 학년 |', '| --- | --- | --- |', '| 김O수 | 가짜중 | 중1 |', '| 이O진 | 가짜중 | 중1 |', ':::'].join('\n');
  const body = `[가짜] 소개\n\n${old}`;
  assert.deepEqual(rostersFromBody(body), [], '옛 명단을 칸으로 옮겼습니다');
  assert.equal(oldRosterCount(body), 1);
  // 칸에서 새 줄을 넣어 본문을 다시 써도 옛 명단 블록은 그대로
  const md = rosterMarkdown([row('박민수', '가짜고', '1', '수학', '95')]);
  const next = replaceRosters(body, md);
  assert.ok(next.includes(old), '옛 명단이 빠졌습니다');
  assert.match(next, /::: 명단 펼침: 수학 · 1명/);
  // 칸이 비어도(새 명단 없음) 옛 명단은 남는다
  assert.ok(replaceRosters(body, '').includes(old));
  assert.match(ROSTER_TEXT.old(1), /옛 명단 1개/);
});

test('[줄 더하기]는 학교 · 학년 · 과목을 마지막으로 값이 있는 줄과 같게, 이름 · 점수는 빈 칸(고침 3차 2 — 옛 코드에서 실패)', () => {
  const rows: RosterRow[] = [
    { name: '김O수', school: '가짜중학교', grade: '중2', subject: '수학', score: '95' },
    { name: '', school: '', grade: '', subject: '', score: '' },
  ];
  assert.deepEqual(nextRosterRow(rows), { name: '', school: '가짜중학교', grade: '중2', subject: '수학', score: '' });
  assert.deepEqual(nextRosterRow([]), { name: '', school: '', grade: '', subject: '', score: '' });
  // 학교 · 학년 · 과목만 찬 줄은 아직 넣지 않은 줄(까닭 없음 · 본문에 넣지 않음)
  const filled = nextRosterRow(rows);
  assert.equal(blankRosterRow(filled), true);
  assert.equal(rosterMarkdown([rows[0], filled]).match(/\| .O. \|/g)?.length, 1);
  assert.equal(blankRosterRow({ ...filled, score: '95' }), false, '점수를 넣으면 이름이 없다는 까닭을 보인다');
});
