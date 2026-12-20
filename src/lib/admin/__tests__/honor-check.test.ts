/**
 * 내신 우수자 글의 명단 블록 밖 표 · 줄 검사(관리자 점검 1219 X2 — ../publish-check.ts honorRows · honorHits, ../name-check.ts).
 * 본문 표 · 줄로 쓴 명단의 실명 · 90점 미만이 확인 요청 · 공개 · 총괄 확인(모두 publishCheck + nameHits)을 그대로 지나가던 것을 막는다.
 * 이름 · 학교는 모두 지어낸 [가짜].
 *
 * 실행: node --test src/lib/admin/__tests__/honor-check.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HONOR_CATEGORY, HONOR_FIRST_WHY, consentNeededText, honorHits, honorRows, postCheckFields, publishCheck, verdict, verdictText } from '../publish-check.ts';
import { personNameHits } from '../name-check.ts';

test('관리자 점검 1220 나-3: 동의 체크 없이 누르면 "○○ 전에 [본인·학부모 동의를 받았습니다]에 체크해 주세요."', () => {
  assert.equal(consentNeededText('확인 요청'), '확인 요청 전에 [본인·학부모 동의를 받았습니다]에 체크해 주세요.');
  assert.equal(consentNeededText('공개'), '공개 전에 [본인·학부모 동의를 받았습니다]에 체크해 주세요.');
});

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
    assert.equal(publishCheck(postCheckFields(post('- 김민수 가짜중 수학 98', category))).filter((x) => x.why === HONOR_FIRST_WHY).length, 0);
    assert.equal(publishCheck(postCheckFields(post(HEADLESS, category))).filter((x) => x.kind === 'roster_name' || x.kind === 'roster_score').length, 0);
  }
});

test('이름 머리 칸이 없는 표 줄 · 점수로 끝나는 줄의 첫 낱말은 가린 꼴만(roster_name 으로 막음 — [이름이 아닙니다]로 지나가지 않음 · 묻지 않음, 권고 1)', () => {
  const body = ['| 구분 | 학교 | 점수 |', '| --- | --- | --- |', '| 최가람 | 가짜중 | 99 |', '', '- 정하늘 가짜중 수학 98', '- 한O솔 가짜중 수학 85점', '수학 평균 85점 이상인 학생을 실었습니다.', '평균 95점'].join('\n');
  const hits = publishCheck(postCheckFields(post(body)));
  const first = hits.filter((x) => x.why === HONOR_FIRST_WHY);
  assert.deepEqual(first.map((x) => x.where), ['본문 1번째 표 1째 줄', '본문 5째 줄']);
  assert.ok(first.every((x) => x.kind === 'roster_name' && x.match === ''));
  assert.ok(!JSON.stringify(hits).includes('최가람') && !JSON.stringify(hits).includes('정하늘'), '실명 글자는 검사 결과에 적지 않는다');
  assert.equal(verdict(hits), 'blocked');
  // 묻지 않으므로 "이름 아님" 답(post_sources 로 가는 낱말)이 생기지 않고, 답이 있어도 막힘은 그대로
  assert.equal(personNameHits(postCheckFields(post(body))).filter((x) => ['최가람', '정하늘'].includes(x.match)).length, 0);
  // 줄 끝 점수: 가린 이름 줄의 85점은 막고, 문장 속 "85점 이상" · "평균 95점"은 학생 줄로 보지 않는다
  const scores = hits.filter((x) => x.kind === 'roster_score');
  assert.deepEqual(scores.map((x) => x.match), ['한O솔 85점']);
});

/** 머리 칸 없이 학생 줄부터 쓴 표(본문 문법은 첫 줄을 머리 줄로 그린다 — PR #266 채점 막는 문제 1) */
const HEADLESS = ['[가짜] 소개', '', '| 김민수 | 가짜중 | 2 | 85 |', '| --- | --- | --- | --- |'].join('\n');

test('표 첫 줄(머리 줄 자리)에 학생을 적은 표 — 실명 · 90점 미만을 막는다(막는 문제 1)', () => {
  const hits = publishCheck(postCheckFields(post(HEADLESS)));
  assert.deepEqual(hits.filter((x) => x.kind === 'roster_name').map((x) => x.where), ['본문 1번째 표 1째 줄']);
  assert.deepEqual(hits.filter((x) => x.kind === 'roster_score').map((x) => x.match), ['본문 1번째 표 1째 줄 85점']);
  assert.ok(!JSON.stringify(hits).includes('김민수'));
  assert.equal(verdict(hits), 'blocked');
  // 둘째 줄이 있어도 첫 줄 · 둘째 줄 모두
  const two = publishCheck(postCheckFields(post(`${HEADLESS}\n| 이O진 | 가짜중 | 2 | 80 |`)));
  assert.deepEqual(two.filter((x) => x.kind === 'roster_score').map((x) => x.match), ['본문 1번째 표 1째 줄 85점', '이O진 80점']);
  // 가린 꼴 · 90점 이상이면 통과
  assert.deepEqual(publishCheck(postCheckFields(post(['| 김O수 | 가짜중 | 2 | 95 |', '| --- | --- | --- | --- |'].join('\n')))).filter((x) => x.kind === 'roster_name' || x.kind === 'roster_score'), []);
});

test('나눔 줄 없는 | 줄(글자로 보이는 표 줄)도 같은 검사', () => {
  const hits = publishCheck(postCheckFields(post(['[가짜] 소개', '| 김민수 | 가짜중 | 2 | 95 |', '| 이O진 | 가짜중 | 2 | 85 |'].join('\n'))));
  assert.deepEqual(hits.filter((x) => x.kind === 'roster_name').map((x) => x.where), ['본문 2째 줄']);
  assert.deepEqual(hits.filter((x) => x.kind === 'roster_score').map((x) => x.match), ['이O진 85점']);
});

test('점수 머리 칸은 "점수" · "성적"(붙여넣기와 같은 말), "등급"은 점수로 보지 않는다(권고 5)', () => {
  const grade = (head: string, v: string) => ['| 이름 | ' + head + ' |', '| --- | --- |', '| 김O수 | ' + v + ' |'].join('\n');
  assert.deepEqual(honorHits('본문', grade('성적', '85')).map((x) => x.match), ['김O수 85점']);
  assert.deepEqual(honorHits('본문', grade('중간고사 점수', '85')).map((x) => x.match), ['김O수 85점']);
  assert.deepEqual(honorHits('본문', grade('등급', '1')), []);
  // 첫 머리 칸이 학교 · 과목처럼 이름이 아닌 것이 분명하면 첫 칸(학교 이름)은 막지 않는다
  assert.deepEqual(honorHits('본문', ['| 학교 | 인원 |', '| --- | --- |', '| 가짜중 | 3 |'].join('\n')), []);
});

test('가린 이름 · 90점 이상만 쓴 표와 줄은 통과한다(접는 명단 블록은 지금 규칙 그대로)', () => {
  const body = ['| 이름 | 학교 | 점수 |', '| --- | --- | --- |', '| 김O수 | 가짜중 | 98 |', '| 남OO수 | 가짜고 | 90 |', '', '- 이O진 가짜중 수학 95.5', '', '::: 명단: 중2 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| --- | --- | --- | --- |', '| 박O연 | 가짜중 | 중2 | 97 |', ':::'].join('\n');
  const fields = postCheckFields(post(body));
  assert.deepEqual(publishCheck(fields).filter((x) => x.kind !== 'placeholder'), []);
  assert.equal(personNameHits(fields).length, 0);
  // 명단 블록 줄은 honorRows 에 다시 들어가지 않는다(roster_name 이 이미 본다)
  assert.ok(honorRows(body).every((r) => !r.where.startsWith('명단')));
  assert.equal(honorRows(body).length, 3);
});

test('점수 머리 칸의 숫자가 아닌 점수 · 빈 칸도 막는다(명단 블록과 같은 판정)', () => {
  const body = ['| 학생 | 점수 |', '| --- | --- |', '| 김O수 | 98점 |', '| 이O진 |  |'].join('\n');
  const hits = honorHits('본문', body);
  assert.deepEqual(hits.map((x) => x.match), ['김O수 점수 숫자 아님', '이O진 점수 빈 칸']);
});

/** PR #266 재채점 막는 문제 1: 정상 꼴(학교 이름으로 시작하는 줄 · 순번 · 성함 · 학급 머리 칸)과 막힐 때의 안내(옛 코드에서 떨어진다) */
const okHonor = (body: string) => publishCheck(postCheckFields(post(body))).filter((x) => x.kind === 'roster_name' || x.kind === 'roster_score');

test('학교 이름으로 시작하는 줄(…학교 · …여중 · …여고 · 4글자 이상 …초 · …중 · …고)은 학생 줄로 보지 않는다 — 학교 평균 문장도 점수로 막지 않음', () => {
  for (const line of ['가짜중학교 수학 95점', '신송여중 과학 96점', '가짜고등학교 수학 평균 96점', '가짜여고 국어 97점', '- 가짜초등학교 수학 95', '가짜중학교 수학 평균 82점', '송도신도중 수학 95']) {
    assert.deepEqual(okHonor(`[가짜] 소개\n${line}`), [], line);
  }
});

test('끝 글자가 중 · 고 · 초인 세 글자 이름 · 뒤에 학교가 또 있는 줄은 학교로 보지 않고 막는다(총괄 확인 — 옛 코드에서 실패)', () => {
  for (const body of ['[가짜] 소개\n김현중 신송중 2 85', '[가짜] 소개\n| 김현중 | 신송중 | 2 | 85 |', ['| 김현중 | 신송중 | 2 | 85 |', '| --- | --- | --- | --- |'].join('\n'), '[가짜] 소개\n남궁현중 신송중 2 95', '[가짜] 소개\n- 최성고 가짜중 수학 98']) {
    const hits = publishCheck(postCheckFields(post(body)));
    assert.equal(verdict(hits), 'blocked', body);
    assert.ok(hits.some((x) => x.why === HONOR_FIRST_WHY), `첫 낱말 검사로 막지 않았습니다: ${body}`);
    assert.ok(!/김현중|남궁현중|최성고/.test(verdictText(hits)), '알림에 실명을 적지 않는다');
  }
  // 85점 줄은 점수도 막는다
  assert.ok(publishCheck(postCheckFields(post('[가짜] 소개\n김현중 신송중 2 85'))).some((x) => x.kind === 'roster_score'));
  // 세 글자 학교 이름은 안내와 함께 막힌다(○○중학교처럼 적으라는 말 포함)
  const hits = publishCheck(postCheckFields(post('[가짜] 소개\n송도중 수학 95점')));
  assert.equal(verdict(hits), 'blocked');
  assert.match(verdictText(hits), /본문 2째 줄 첫 낱말.*학교 이름이면 ○○중학교처럼 적어 주세요/);
});

test('머리 칸 순번 · 연번 · 번호 · 학급 · 반은 머리 줄, 성함은 이름 칸(가린 이름 · 95점이면 통과)', () => {
  const tables = [
    ['| 순번 | 이름 | 학교 | 점수 |', '| --- | --- | --- | --- |', '| 1 | 김O수 | 가짜중 | 95 |'],
    ['| 성함 | 학교 | 점수 |', '| --- | --- | --- |', '| 김O수 | 가짜중 | 95 |'],
    ['| 학급 | 이름 | 점수 |', '| --- | --- | --- |', '| 2반 | 김O수 | 95 |'],
    ['| 연번 | 학교 | 점수 |', '| --- | --- | --- |', '| 1 | 가짜중 | 95 |'],
    ['| 반 | 학생 | 점수 |', '| --- | --- | --- |', '| 3 | 김O수 | 95 |'],
  ];
  for (const t of tables) assert.deepEqual(okHonor(t.join('\n')), [], t[0]);
  // 성함 칸은 이름 칸으로 검사한다(실명이면 가리지 않은 이름으로 막음 — 안내는 일반 이름 문구)
  const hits = okHonor(['| 순번 | 성함 | 점수 |', '| --- | --- | --- |', '| 1 | 김민수 | 95 |'].join('\n'));
  assert.deepEqual(hits.map((x) => [x.where, x.why]), [['본문 1번째 표 1째 줄', '가린 이름 꼴이 아닙니다.']]);
});

test('완화 뒤에도 고정 묶음 ①~⑨ 꼴 · 표 첫 줄 학생 · | 줄은 그대로 막힌다(회귀 고정 — 옛 코드에서도 통과)', () => {
  const blocked = [
    ['| 이름 | 학교 | 점수 |', '| --- | --- | --- |', '| 김민수 | 가짜중 | 85 |'].join('\n'), // ①
    ['| 성명 | 학교 | 점수 |', '| --- | --- | --- |', '| 김민수 | 가짜중 | 95 |'].join('\n'), // ③
    ['| 구분 | 학교 | 점수 |', '| --- | --- | --- |', '| 김민수 | 가짜중 | 95 |'].join('\n'), // ④-나
    '[가짜] 소개\n김민수 A중 2 95', // ⑤
    '[가짜] 소개\n- 김민수 가짜중 수학 98',
    ['| 이름 | 점수 |', '| --- | --- |', '| 김O수 | A |'].join('\n'), // ⑥
    ['| 이름 | 점수 |', '| --- | --- |', '| 김○수 | 95 |'].join('\n'), // ⑦
    HEADLESS,
    ['| 김민수 | 가짜중 | 2 | 95 |', '| --- | --- | --- | --- |'].join('\n'),
    '[가짜] 소개\n| 김민수 | A중 | 2 | 95 |',
  ];
  for (const body of blocked) {
    const hits = publishCheck(postCheckFields(post(body)));
    assert.equal(verdict(hits), 'blocked', body);
    assert.ok(!verdictText(hits).includes('김민수'), '알림에 실명을 적지 않는다');
  }
  // ⑧ 다른 분류는 새 규칙 없음
  assert.equal(publishCheck(postCheckFields(post('가짜중 수학 85점', '센터 이모저모'))).filter((x) => x.kind === 'roster_score').length, 0);
});

test('학생 줄 첫 낱말로 막으면 오류 줄에 줄 자리 + 고치는 법 두 가지(가린 꼴 / 줄 앞에서 옮기기 · 문장으로)가 보인다', () => {
  const hits = publishCheck(postCheckFields(post('[가짜] 소개\n새봄반 수학 96점')));
  assert.equal(verdict(hits), 'blocked');
  const text = verdictText(hits);
  assert.match(text, /본문 2째 줄 첫 낱말/);
  assert.match(text, /학생 이름이면 가린 꼴\(예: 김O현\)로/);
  assert.match(text, /이름이 아니면 그 낱말을 줄 앞에서 옮기거나 문장으로/);
  assert.ok(!text.includes('가리지 않은 이름'), '이름이 아닐 수 있는 낱말을 "가리지 않은 이름"이라 하지 않는다');
  assert.ok(!text.includes('새봄반'), '걸린 낱말 글자는 적지 않는다');
  // 실명 표와 같이 걸리면 두 문장
  const both = verdictText(publishCheck(postCheckFields(post(['| 이름 | 점수 |', '| --- | --- |', '| 김민수 | 95 |', '', '정하늘 수학 98'].join('\n')))));
  assert.match(both, /가리지 않은 이름이 1개 있습니다\(본문 1번째 표 1째 줄\)/);
  assert.match(both, /첫 낱말이 가린 이름 꼴이 아닙니다\(본문 5째 줄 첫 낱말\)/);
  assert.ok(!both.includes('김민수') && !both.includes('정하늘'));
});

/** 관리자 고침 3차 1: 설명 문장은 학생 줄로 보지 않는다(옛 코드에서 실패). 최상급 낱말은 저장소 금지 문구 규칙 때문에 글자로 만든다 */
const TOP = String.fromCharCode(0xcd5c, 0xace0);
test('묶음 낱말(평균 · 합계 · 총 · n명 · 최상급 낱말)이 든 설명 문장 · 과목으로 시작하는 줄은 학생 줄로 보지 않는다(고침 3차 1 · 5차)', () => {
  const lines = [
    '올해 수학 평균 96점', '지난 학기 평균 94점', '전체 평균 93점', '우리 센터 학생 평균 93점', '센터 평균 92점',
    '학교 평균 85점', '평균 82점', `${TOP} 점수 100`, '수학 98', '과학 평균 87점', '중등부 평균 95점', '총 12명 평균 96점', '내신 대비반 합계 96', '- 올해 영어 평균 88점',
  ];
  for (const line of lines) assert.deepEqual(okHonor(`[가짜] 소개\n${line}`), [], line);
});

test('설명 낱말이 있어도 성 + 이름 꼴로 시작하는 줄 · 고정 묶음 · 표 첫 줄 학생 · 김현중 신송중 줄은 그대로 막는다(고침 3차 1 — 회귀 고정, 옛 코드에서도 통과)', () => {
  const blocked = [
    '[가짜] 소개\n김민수 수학 평균 95', '[가짜] 소개\n김민수 가짜중 2학년 평균 95점', '[가짜] 소개\n남궁민수 총 95점', '[가짜] 소개\n김현중 신송중 2 85',
    '[가짜] 소개\n김민수 A중 2 95', '[가짜] 소개\n- 정하늘 가짜중 수학 98', HEADLESS, '[가짜] 소개\n| 김현중 | 신송중 | 2 | 85 |',
    ['| 구분 | 학교 | 점수 |', '| --- | --- | --- |', '| 김민수 | 가짜중 | 95 |'].join('\n'),
    ['| 이름 | 학교 | 점수 |', '| --- | --- | --- |', '| 김민수 | 가짜중 | 85 |'].join('\n'),
  ];
  for (const body of blocked) assert.equal(verdict(publishCheck(postCheckFields(post(body)))), 'blocked', body);
});

/** 관리자 고침 4차 1(독립 채점 271 막는 문제 1): 줄 앞 낱말만으로는 학생 줄에서 빼지 않는다 — 건너뛴 다음 낱말을 첫 낱말로 본다(옛 코드에서 실패) */
test('앞 낱말(올해 · 우리 · 이번 학기 · 센터) 뒤에 실명과 점수가 오는 줄 · 표 줄은 main 처럼 첫 낱말로 막는다(고침 4차 1 · 5차)', () => {
  const blocked = [
    '올해 김민수 95점', '올해 2학기 김민수 95점', '- 우리 김민수 95점', '이번 학기 김민수 A중 2 95', '센터 김민수 95', '우리 반 정하늘 98', '1. 올해 수학 김민수 97점', '지난 학기 빛나라 95',
  ];
  for (const line of blocked) {
    const hits = okHonor(`[가짜] 소개\n${line}`);
    assert.ok(hits.some((x) => x.kind === 'roster_name' && x.why === HONOR_FIRST_WHY), line);
    assert.ok(!JSON.stringify(hits).includes('김민수'), '실명 글자는 검사 결과에 적지 않는다');
  }
  for (const body of ['[가짜] 소개\n| 올해 | 김민수 | 95 |', ['| 구분 | 이름 | 점수 |', '| --- | --- | --- |', '| 올해 | 김민수 | 95 |'].join('\n')]) {
    assert.equal(verdict(publishCheck(postCheckFields(post(body)))), 'blocked', body);
  }
});

test('묶음 낱말(평균 · 총 · n명 · 이상 · 이하 · 비율 · %)이 든 설명 문장 · 학교로 시작하는 줄 · 가린 꼴 줄은 통과(고침 4차 1)', () => {
  const lines = ['올해 수학 평균 96점', '총 12명이 90점 이상', '가짜중학교 수학 평균 82점', '김O수 A중 2 95', '우리 센터 90점 이상 비율 80', '올해 우수자 비율 45%', '올해 전체 95'];
  for (const line of lines) assert.deepEqual(okHonor(`[가짜] 소개\n${line}`), [], line);
});

test('이 기기 보관본: 내신 우수자 글은 검사에 걸린 이름 자리만 가린 꼴로 바꿔 넣는다(고침 3차 3 · 4차 가 — 학교 · 다른 낱말 속 글자는 그대로, 옛 코드에서 실패)', async () => {
  const { keepSafe, keepMaskNote, keepRestoreNote } = await import('../editor/draft.ts');
  const body = [
    '김민수 학생이 송도중학교 1등입니다.', '',
    '| 이름 | 학교 | 점수 |', '| --- | --- | --- |', '| 김민수 | 송도중학교 | 98 |', '| 이O진 | 가짜중 | 95 |', '',
    '- 정하늘 가짜중 수학 98', '올해 수학 평균 96점', '송도 95점', '',
    '::: 명단: 중2 · 1명', '| 이름 | 학교 | 학년 | 점수 |', '| --- | --- | --- | --- |', '| 박서연 | 박서연학교 | 중2 | 97 |', ':::',
  ].join('\n');
  const draft = { v: 1 as const, savedAt: 1, baseUpdatedAt: null, fields: { center_id: 'songdo', title: '[가짜] 우수자', category: HONOR_CATEGORY, summary: '', body, pinned: false, consent: true }, cover: null, images: [], files: [], fresh: [] };
  const { draft: safe, masked, lines } = keepSafe(draft);
  assert.equal(masked, 4);
  assert.deepEqual(lines, [5, 8, 10, 15]);
  const out = safe.fields.body.split('\n');
  assert.equal(out[0], '김민수 학생이 송도중학교 1등입니다.', '검사에 걸린 자리가 아닌 문장은 그대로');
  assert.equal(out[4], '| 김O수 | 송도중학교 | 98 |', '학교 칸의 같은 글자(송도)는 그대로');
  assert.equal(out[5], '| 이O진 | 가짜중 | 95 |', '가린 이름은 그대로');
  assert.equal(out[7], '- 정O늘 가짜중 수학 98');
  assert.equal(out[8], '올해 수학 평균 96점', '설명 문장은 그대로');
  assert.equal(out[9], '송O 95점', '첫 낱말 자리');
  assert.equal(out[14], '| 박O연 | 박서연학교 | 중2 | 97 |', '이름 칸만(학교 칸 속 같은 글자는 그대로)');
  assert.equal(safe.masked?.count, 4);
  assert.deepEqual(safe.masked?.lines, [5, 8, 10, 15]);
  assert.equal(draft.fields.body, body, '화면 칸의 글자(원래 값)는 바꾸지 않는다');
  assert.equal(keepMaskNote(masked, lines), ' · 이름 4곳은 이 기기에 가린 꼴로 보관(본문 5째 · 8째 · 10째 · 15째 줄)');
  assert.match(keepRestoreNote(safe), /^이 기기에는 이름 4곳을 가려 남겼습니다\(본문 5째 · 8째 · 10째 · 15째 줄\)/);
  assert.ok(!JSON.stringify(safe.masked).includes('김'), '가린 자리 기록에 이름 글자를 넣지 않는다');
  // 다른 분류 · 걸리는 이름이 없으면 그대로
  assert.equal(keepSafe({ ...draft, fields: { ...draft.fields, category: '센터 이모저모' } }).masked, 0);
  assert.equal(keepSafe({ ...draft, fields: { ...draft.fields, body: '| 이름 | 점수 |\n| --- | --- |\n| 김O수 | 95 |' } }).masked, 0);
  assert.equal(keepMaskNote(0), '');
  assert.equal(keepRestoreNote(draft), '');
});

/** 채점 271 권고 1: 막힌 줄의 첫 낱말이 이름 꼴이 아니면 보관본에서 첫 낱말 대신 그 줄의 성 + 이름 꼴 낱말을 가린다(옛 코드에서 실패 — "올O 김민수" · "송O중") */
test('이 기기 보관본: 첫 낱말이 설명 낱말 · 학교 이름 꼴인 막힌 줄은 첫 낱말 대신 그 줄의 성 + 이름 꼴 낱말만 가린다(권고 1)', async () => {
  const { honorKeepBody } = await import('../publish-check.ts');
  const kept = (line: string) => honorKeepBody(`[가짜] 소개\n${line}`).body.split('\n')[1];
  const cases: [string, string][] = [
    ['올해 김민수 95점', '올해 김O수 95점'],
    ['- 우리 김민수 95점', '- 우리 김O수 95점'],
    ['올해 2학기 김민수 95점', '올해 2학기 김O수 95점'],
    ['이번 학기 김민수 A중 2 95', '이번 학기 김O수 A중 2 95'],
    ['우리 반 정하늘 98', '우리 반 정O늘 98'],
    ['1. 올해 수학 김민수 97점', '1. 올해 수학 김O수 97점'],
    ['송도중 수학 95점', '송도중 수학 95점'],
    ['이번 학기 수학 95점', '이번 학기 수학 95점'],
    ['올해 수학 만점 100점', '올해 수학 만점 100점'],
    ['| 올해 | 김민수 | 95 |', '| 올해 | 김O수 | 95 |'],
    ['| 송도중 | 수학 | 95 |', '| 송도중 | 수학 | 95 |'],
    // 첫 낱말이 이름 꼴이면 지금처럼 첫 낱말
    ['김민수 A중 2 95', '김O수 A중 2 95'],
    ['김현중 신송중 2 85', '김O중 신송중 2 85'],
    ['빛나라 95', '빛O라 95'],
  ];
  for (const [line, want] of cases) assert.equal(kept(line), want, line);
  const k = honorKeepBody('[가짜] 소개\n올해 김민수 95점\n송도중 수학 95점\n- 정하늘 가짜중 수학 98');
  assert.equal(k.masked, 2);
  assert.deepEqual(k.lines, [2, 4]);
  // 공개 판정은 그대로(막힘)
  for (const [line] of cases) assert.equal(verdict(publishCheck(postCheckFields(post(`[가짜] 소개\n${line}`)))), 'blocked', line);
});
