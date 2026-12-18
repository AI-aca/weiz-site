/**
 * 내신 우수자 글의 명단 블록 밖 표 · 줄 검사(관리자 점검 1219 X2 — ../publish-check.ts honorRows · honorHits, ../name-check.ts).
 * 본문 표 · 줄로 쓴 명단의 실명 · 90점 미만이 확인 요청 · 공개 · 총괄 확인(모두 publishCheck + nameHits)을 그대로 지나가던 것을 막는다.
 * 이름 · 학교는 모두 지어낸 [가짜].
 *
 * 실행: node --test src/lib/admin/__tests__/honor-check.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HONOR_CATEGORY, honorHits, honorRows, postCheckFields, publishCheck, verdict, verdictText } from '../publish-check.ts';
import { HONOR_NAME_WHY, personNameHits } from '../name-check.ts';

const TABLE_BODY = ['2학기 기말 수학 우수자입니다.', '', '| 이름 | 학교 | 과목 | 점수 |', '| --- | --- | --- | --- |', '| 김민수 | 가짜중 | 수학 | 98 |', '| 이O진 | 가짜중 | 수학 | 85 |', '| 박O연 | 가짜중 | 수학 | 95 |'].join('\n');
const post = (body: string, category: string | null = HONOR_CATEGORY) => ({ title: '[가짜] 우수자', summary: null, body, category });

test('내신 우수자 글: 이름 머리 칸이 있는 본문 표 — 실명 줄은 roster_name, 90점 미만은 roster_score 로 막는다(이름 글자는 적지 않음)', () => {
  const hits = publishCheck(postCheckFields(post(TABLE_BODY)));
  const names = hits.filter((x) => x.kind === 'roster_name');
  const scores = hits.filter((x) => x.kind === 'roster_score');
  assert.equal(names.length, 1);
  assert.equal(names[0].where, '본문 1번째 표 1째 줄');
  assert.equal(names[0].match, '');
  assert.ok(!JSON.stringify(hits).includes('김민수'), '실명 글자는 검사 결과에 적지 않는다');
  assert.equal(scores.length, 1);
  assert.match(scores[0].match, /이O진 85점/);
  assert.equal(verdict(hits), 'blocked');
  assert.match(verdictText(hits), /가리지 않은 이름/);
  assert.match(verdictText(hits), /90점 미만/);
});

test('다른 분류의 글에는 번지지 않는다(같은 표 · 줄이어도 명단 규칙 없음)', () => {
  for (const category of [null, '내신분석', '센터 이모저모']) {
    const hits = publishCheck(postCheckFields(post(TABLE_BODY, category)));
    assert.equal(hits.filter((x) => x.kind === 'roster_name' || x.kind === 'roster_score').length, 0, String(category));
    assert.equal(personNameHits(postCheckFields(post('- 김민수 가짜중 수학 98', category))).filter((x) => x.why === HONOR_NAME_WHY).length, 0);
  }
});

test('이름 머리 칸이 없는 표의 첫 칸 · 점수로 끝나는 줄의 첫 낱말은 지어내지 않고 묻는다(person_name — 이름이 아닙니다로 답할 수 있음)', () => {
  const body = ['| 가짜 | 학교 | 점수 |', '| --- | --- | --- |', '| 최가람 | 가짜중 | 99 |', '', '- 정하늘 가짜중 수학 98', '- 한O솔 가짜중 수학 85점', '수학 평균 85점 이상인 학생을 실었습니다.'].join('\n');
  const asked = personNameHits(postCheckFields(post(body))).filter((x) => x.why === HONOR_NAME_WHY);
  assert.deepEqual(asked.map((x) => x.match).sort(), ['정하늘', '최가람']);
  assert.ok(asked.every((x) => x.kind === 'person_name' && x.field === '본문'));
  // 답한 낱말은 다시 묻지 않는다
  assert.deepEqual(personNameHits(postCheckFields(post(body)), ['최가람']).filter((x) => x.why === HONOR_NAME_WHY).map((x) => x.match), ['정하늘']);
  // 줄 끝 점수: 가린 이름 줄의 85점은 막고, 문장 속 "85점 이상"은 명단 줄로 보지 않는다
  const scores = publishCheck(postCheckFields(post(body))).filter((x) => x.kind === 'roster_score');
  assert.deepEqual(scores.map((x) => x.match), ['한O솔 85점']);
});

test('가린 이름 · 90점 이상만 쓴 표와 줄은 통과한다(접는 명단 블록은 지금 규칙 그대로)', () => {
  const body = ['| 이름 | 학교 | 점수 |', '| --- | --- | --- |', '| 김O수 | 가짜중 | 98 |', '| 남OO수 | 가짜고 | 90 |', '', '- 이O진 가짜중 수학 95.5', '', '::: 명단: 중2 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| --- | --- | --- | --- |', '| 박O연 | 가짜중 | 중2 | 97 |', ':::'].join('\n');
  const fields = postCheckFields(post(body));
  assert.deepEqual(publishCheck(fields).filter((x) => x.kind !== 'placeholder'), []);
  assert.equal(personNameHits(fields).filter((x) => x.why === HONOR_NAME_WHY).length, 0);
  // 명단 블록 줄은 honorRows 에 다시 들어가지 않는다(roster_name 이 이미 본다)
  assert.ok(honorRows(body).every((r) => !r.where.startsWith('명단')));
  assert.equal(honorRows(body).length, 3);
});

test('점수 머리 칸의 숫자가 아닌 점수 · 빈 칸도 막는다(명단 블록과 같은 판정)', () => {
  const body = ['| 학생 | 점수 |', '| --- | --- |', '| 김O수 | 98점 |', '| 이O진 |  |'].join('\n');
  const hits = honorHits('본문', body);
  assert.deepEqual(hits.map((x) => x.match), ['김O수 점수 숫자 아님', '이O진 점수 빈 칸']);
});
