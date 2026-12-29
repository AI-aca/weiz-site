/**
 * 확인 화면 참고 경고(../review-warnings.ts) · 요청한 사람 표기(../requester.ts) 시험.
 * 따로: node --test src/lib/admin/__tests__/review-warnings.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WARN_TEXT, nameLine, reviewWarnings, sentenceAt, toneLine, visibleBody, warnCount, warnTexts } from '../review-warnings.ts';
import { WHUB_CATEGORIES, headRequest, requestText, requesterOf } from '../requester.ts';
import { loadQueue } from '../review-queue.ts';
import { personNameSuspects } from '../../ai-guard.ts';
import { ROSTER_SCORE_BAD_WHY, ROSTER_SCORE_MIN, ROSTER_SCORE_WHY, ROSTER_NAME_FIX, confirmGate, publishCheck, rosterHits, rosterNameLine, rosterNeedsFix, rosterSummary, rosterSummaryLine, verdict, verdictText } from '../publish-check.ts';
import { ROSTER_SCORE_MAX, scoreBelowMin, scoreNotNumber } from '../../roster-rules.ts';
import { HONORS_LIST_LIMITS } from '../../../../supabase/functions/whub-ingest/config.ts';
import { toneCheck } from '../../tone.ts';

const BODY = [
  '## 시험 개요',
  '가짜 시험 개요입니다.',
  '',
  '- 총 문항 수: 5문항',
  '',
  '| 단원 | 비중 |',
  '| --- | --- |',
  '| 가짜 단원 | 20% |',
  '',
  '[이미지 1]',
  '![사진](https://example.com/a.png)',
  '**굵게** 와 [링크](https://example.com) 입니다.',
].join('\n');

test('본문 보이는 글자: 표 나눔 줄 · 칸 기호 · 소제목 · 목록 기호 · 이미지 줄을 빼고 줄은 남긴다', () => {
  assert.equal(visibleBody(BODY), ['시험 개요', '가짜 시험 개요입니다.', '', '총 문항 수: 5문항', '', '단원 비중', '가짜 단원 20%', '', '굵게 와 링크 입니다.'].join('\n'));
  // 표가 아닌 | 줄(나눔 줄 없음)은 글자 그대로
  assert.equal(visibleBody('| 그냥 | 글자'), '| 그냥 | 글자');
  assert.equal(visibleBody('a\r\nb'), 'a\nb');
});

const ROSTER = (rows: string[][]) =>
  ['머리 글입니다.', '', '::: 명단: 중1 · ' + rows.length + '명', '| 이름 | 학교 | 학년 | 점수 |', '| --- | --- | --- | --- |', ...rows.map((r) => `| ${r.join(' | ')} |`), ':::', '', '끝 글입니다.'].join('\n');
const MASKED = [['가O진', '가짜중학교', '중1', '100'], ['나OO윤', '가짜제일중', '중1', '95.5'], ['다O', '가짜중학교', '중1', '90']];

test('본문 보이는 글자: 접는 명단은 여는 · 닫는 줄과 이름 칸을 뺀다(가린 이름은 이름 의심으로 세지 않음)', () => {
  assert.equal(visibleBody(ROSTER(MASKED)), ['머리 글입니다.', '', '학교 학년 점수', '가짜중학교 중1 100', '가짜제일중 중1 95.5', '가짜중학교 중1 90', '', '끝 글입니다.'].join('\n'));
  // 모양이 맞지 않는 명단(닫는 줄 없음)은 보통 표 — 이름 칸도 잰다
  assert.ok(visibleBody(ROSTER(MASKED).replace('\n:::\n', '\n\n')).includes('가O진'));
});

test('자동 검사 명단 요약: 몇 명 · 가린 이름 꼴 · 90점 미만 — 명단이 없으면 null', () => {
  assert.equal(rosterSummary('그냥 글'), null);
  assert.equal(rosterSummary(null), null);
  const s = rosterSummary(ROSTER(MASKED));
  assert.deepEqual(s, { people: 3, unmasked: 0, below: 0, badScore: 0 });
  assert.equal(rosterSummaryLine(s!), '명단 3명 · 가린 이름 꼴 모두 맞음 · 90점 미만 0명');
  const bad = rosterSummary(ROSTER([...MASKED, ['가나다', '가짜중학교', '중1', '89.5'], ['김민O', '가짜중', '중1', '95']]));
  assert.deepEqual(bad, { people: 5, unmasked: 2, below: 1, badScore: 0 });
  assert.equal(rosterSummaryLine(bad!), '명단 5명 · 가린 이름 꼴 안 맞음 2건 · 90점 미만 1명');
  // 묶음 여러 개를 합친다
  assert.equal(rosterSummary(`${ROSTER(MASKED)}\n\n${ROSTER(MASKED.slice(0, 1))}`)!.people, 4);
});

test('자동 검사 roster_name: 가린 꼴이 아닌 명단 이름은 막는다(한 번 더 눌러도) · 문구 · 목록에 이름 글자를 적지 않고 줄 자리만', () => {
  assert.deepEqual(publishCheck([{ label: '본문', text: ROSTER(MASKED) }]), []);
  const hits = publishCheck([{ label: '본문', text: ROSTER([...MASKED, ['가나다', '가짜중학교', '중1', '91']]) }]);
  assert.deepEqual(hits.map((x) => [x.kind, x.sentence, x.match, x.where]), [['roster_name', '명단 "중1 · 4명" 4째 줄', '', '중1 · 4명 4째 줄']]);
  assert.equal(verdict(hits), 'blocked');
  assert.equal(verdictText(hits), `명단에 가리지 않은 이름이 1개 있습니다(중1 · 4명 4째 줄). ${ROSTER_NAME_FIX}`);
  assert.equal(verdictText(hits, 'save'), verdictText(hits), '막는 검사는 저장 문구로 바뀌지 않음');
  const gate = confirmGate();
  assert.equal(gate.pass(hits), false);
  assert.equal(gate.pass(hits), false, '한 번 더 눌러 지나갔습니다');
  assert.equal(rosterNameLine(hits[0]), '명단 "중1 · 4명" 4째 줄');
  assert.ok(!JSON.stringify(hits).includes('가나다') && !verdictText(hits).includes('가나다'), '걸린 이름 글자가 기록 · 문구에 남았습니다');
  // 자주 틀리는 꼴(동그라미 · 숫자 0 · 소문자 o · 가운데 두 글자 중 하나만 O): 모두 막고, 안내 예시에 고칠 꼴(영문 대문자 O)이 있다
  for (const n of ['김○현', '김0현', '김o현', '남궁O수']) {
    const x = publishCheck([{ label: '본문', text: ROSTER([[n, '가짜중', '중1', '95']]) }]);
    assert.deepEqual(x.map((y) => y.kind), ['roster_name'], n);
    assert.ok(!verdictText(x).includes(n), n);
  }
  assert.match(ROSTER_NAME_FIX, /영문 대문자 O/);
  assert.match(ROSTER_NAME_FIX, /김O현/);
  assert.match(ROSTER_NAME_FIX, /남OO수/);
  // 여러 줄: 3줄까지 자리, 나머지는 수
  const four = ROSTER([['가나', '가짜중', '중1', '95'], ['다라', '가짜중', '중1', '95'], ['마바', '가짜중', '중1', '95'], ['사아', '가짜중', '중1', '95']]);
  assert.equal(verdictText(publishCheck([{ label: '본문', text: four }])), `명단에 가리지 않은 이름이 4개 있습니다(중1 · 4명 1째 줄, 중1 · 4명 2째 줄, 중1 · 4명 3째 줄 외 1줄). ${ROSTER_NAME_FIX}`);
  // 명단 밖 표의 이름 칸은 재지 않는다(보통 표)
  assert.deepEqual(publishCheck([{ label: '본문', text: '| 이름 | 학교 |\n| --- | --- |\n| 가나다 | 가짜중 |' }]), []);
  // 본문이 아닌 칸은 재지 않는다
  assert.deepEqual(publishCheck([{ label: '요약', text: ROSTER([['가나다', '가짜중학교', '중1', '91']]) }]), []);
});

test('명단 90점 미만 줄(roster_score): 막음(한 번 더 눌러도) · 문구에 가린 이름 · 점수 — 확인 요청 길(rosterHits)도 같은 줄', () => {
  assert.equal(ROSTER_SCORE_MIN, HONORS_LIST_LIMITS.scoreMin, '관리자 화면 하한이 서버 수신 함수와 다릅니다');
  const body = ROSTER([...MASKED, ['최O민', '가짜중학교', '중1', '85']]);
  const hits = publishCheck([{ label: '본문', text: body }]);
  assert.deepEqual(hits.map((x) => [x.kind, x.sentence, x.match]), [['roster_score', '명단 "중1 · 4명" 4째 줄', '최O민 85점']]);
  assert.equal(verdict(hits), 'blocked');
  assert.equal(verdictText(hits), '명단에 90점 미만 줄이 1개 있습니다(최O민 85점). 그 줄을 지우고 다시 눌러 주세요.');
  const gate = confirmGate();
  assert.equal(gate.pass(hits), false);
  assert.equal(gate.pass(hits), false, '한 번 더 눌러 지나갔습니다');
  assert.deepEqual(rosterHits([{ label: '본문', text: body }]), hits);
  assert.deepEqual(rosterHits([{ label: '요약', text: body }]), [], '본문 밖은 보지 않음');
  // 여러 줄: 3줄까지 보이고 나머지는 수
  const many = ROSTER([['가O', '가짜중', '중1', '80'], ['나O', '가짜중', '중1', '81'], ['다O', '가짜중', '중1', '82'], ['라O', '가짜중', '중1', '83.5']]);
  assert.equal(verdictText(publishCheck([{ label: '본문', text: many }])), '명단에 90점 미만 줄이 4개 있습니다(가O 80점, 나O 81점, 다O 82점 외 1줄). 그 줄을 지우고 다시 눌러 주세요.');
  // 다른 막는 검사와 함께면 일반 문구(목록에 둘 다)
  const mixed = publishCheck([{ label: '본문', text: `${body}\n\n전화 010-1234-5678` }]);
  assert.match(verdictText(mixed), /^자동 검사에 걸려 공개하지 않았습니다/);
  // 가린 꼴이 아닌 이름 + 90점 미만 한 줄: 둘 다 막고, 점수 줄도 이름 대신 줄 자리
  const both = publishCheck([{ label: '본문', text: ROSTER([['가나다', '가짜중', '중1', '70']]) }]);
  assert.deepEqual(both.map((x) => [x.kind, x.match]), [['roster_name', ''], ['roster_score', '중1 · 1명 1째 줄 70점']]);
  assert.equal(verdict(both), 'blocked');
  assert.equal(verdictText(both), `명단에 가리지 않은 이름이 1개 있습니다(중1 · 1명 1째 줄). ${ROSTER_NAME_FIX} 명단에 90점 미만 줄이 1개 있습니다(중1 · 1명 1째 줄 70점). 그 줄을 지우고 다시 눌러 주세요.`);
  assert.ok(!JSON.stringify(both).includes('가나다') && !verdictText(both).includes('가나다'));
  // 목록 줄은 줄 자리를 두 번 적지 않는다(가린 꼴 이름이면 가린 이름 · 점수 그대로)
  assert.equal(rosterNameLine(both[1]), '명단 "중1 · 1명" 1째 줄: 70점');
  assert.equal(rosterNameLine(hits[0]), '명단 "중1 · 4명" 4째 줄: 최O민 85점');
});

test('명단 점수 고정 묶음 8건(서버 수신 함수와 같은 판정): 89 · 89.5 막음(미만), 90 · 90.0 · 100 통과, "90점" · 빈 칸 · "구십" 막음(숫자 아님)', () => {
  const below = ['89', '89.5'];
  const pass = ['90', '90.0', '100'];
  const notNumber = ['90점', '', '구십'];
  for (const s of below) {
    const x = publishCheck([{ label: '본문', text: ROSTER([['가O', '가짜중', '중1', s]]) }]);
    assert.deepEqual(x.map((y) => [y.kind, y.match, y.why]), [['roster_score', `가O ${s}점`, ROSTER_SCORE_WHY]], s);
    assert.equal(verdict(x), 'blocked', s);
  }
  for (const s of pass) assert.deepEqual(publishCheck([{ label: '본문', text: ROSTER([['가O', '가짜중', '중1', s]]) }]), [], s);
  for (const s of notNumber) {
    const x = publishCheck([{ label: '본문', text: ROSTER([['가O', '가짜중', '중1', s]]) }]);
    assert.deepEqual(x.map((y) => [y.kind, y.match, y.why]), [['roster_score', s ? '가O 점수 숫자 아님' : '가O 점수 빈 칸', ROSTER_SCORE_BAD_WHY]], s);
    assert.equal(verdict(x), 'blocked', s);
    const gate = confirmGate();
    assert.equal(gate.pass(x), false, s);
    assert.equal(gate.pass(x), false, `${s}: 한 번 더 눌러 지나갔습니다`);
  }
  // "85점"(숫자 + 점)으로 하한을 비켜 가지 못한다
  const won = publishCheck([{ label: '본문', text: ROSTER([['가O', '가짜중', '중1', '85점']]) }]);
  assert.equal(verdict(won), 'blocked');
  assert.equal(verdictText(won), '명단에 점수가 숫자가 아닌 줄이 1개 있습니다(가O 점수 숫자 아님). 점수 칸에는 0~100 숫자만 적어 주세요(예: 95.5).');
  // 90점 미만 줄과 숫자가 아닌 줄이 함께면 한 문장씩
  const mixed = publishCheck([{ label: '본문', text: ROSTER([['가O', '가짜중', '중1', '85'], ['나O', '가짜중', '중1', '구십'], ['다O', '가짜중', '중1', '95']]) }]);
  assert.equal(verdictText(mixed), '명단에 90점 미만 줄이 1개 있습니다(가O 85점). 그 줄을 지우고 다시 눌러 주세요. 명단에 점수가 숫자가 아닌 줄이 1개 있습니다(나O 점수 숫자 아님). 점수 칸에는 0~100 숫자만 적어 주세요(예: 95.5).');
  assert.deepEqual(rosterSummary(ROSTER([['가O', '가짜중', '중1', '85'], ['나O', '가짜중', '중1', '구십'], ['다O', '가짜중', '중1', '95']])), { people: 3, unmasked: 0, below: 1, badScore: 1 });
  assert.equal(rosterSummaryLine({ people: 3, unmasked: 0, below: 1, badScore: 1 }), '명단 3명 · 가린 이름 꼴 모두 맞음 · 90점 미만 1명 · 점수 숫자 아님 1건');
  // 숫자가 아닌 칸 글자는 문구 · 목록에 옮겨 적지 않는다(자리가 어긋난 표에서 이름이 점수 칸에 올 수 있음)
  const shifted = publishCheck([{ label: '본문', text: ROSTER([['가O', '가짜중', '중1', '김민현']]) }]);
  assert.ok(!JSON.stringify(shifted).includes('김민현') && !verdictText(shifted).includes('김민현'));
});

test('명단 점수 경계: 90 · 90.0 · 95.5 · 100 통과, 89.99 · 0 막음(미만) · 숫자 꼴이 아닌 칸 · 100 초과 · 소수 셋째 자리는 숫자 아님으로 막음 · 점수 칸이 없는 옛 3칸 명단은 세지 않음', () => {
  assert.equal(ROSTER_SCORE_MAX, HONORS_LIST_LIMITS.scoreMax, '관리자 화면 위 끝이 서버 수신 함수와 다릅니다');
  for (const s of ['90', '90.0', '95.5', '100', '90.25']) {
    assert.equal(scoreBelowMin(s), null, s);
    assert.equal(scoreNotNumber(s), false, s);
    assert.deepEqual(publishCheck([{ label: '본문', text: ROSTER([['가O', '가짜중', '중1', s]]) }]), [], s);
  }
  assert.equal(scoreBelowMin('89.99'), 89.99);
  assert.equal(scoreBelowMin(' 0 '), 0);
  for (const s of ['', ' ', '-', '미정', '85점', '90점', '구십', '8 5', '-5', '0x10', '100.5', '101', '95.333', '１００']) {
    assert.equal(scoreBelowMin(s), null, s);
    assert.equal(scoreNotNumber(s), true, s);
    const b = ROSTER([['가O', '가짜중', '중1', s]]);
    assert.deepEqual(rosterHits([{ label: '본문', text: b }]).map((x) => [x.kind, x.why]), [['roster_score', ROSTER_SCORE_BAD_WHY]], s);
    assert.deepEqual(rosterSummary(b), { people: 1, unmasked: 0, below: 0, badScore: 1 }, s);
  }
  // 옛 3칸 명단(점수 칸 없음): 학년 칸이 숫자여도, 숫자가 아니어도 세지 않는다
  for (const grade of ['2', '중2', '']) {
    const old = ['::: 명단: 중1 · 1명', '| 이름 | 학교 | 학년 |', '| --- | --- | --- |', `| 가O | 가짜중 | ${grade} |`, ':::'].join('\n');
    assert.deepEqual(publishCheck([{ label: '본문', text: old }]), [], grade);
    assert.deepEqual(rosterSummary(old), { people: 1, unmasked: 0, below: 0, badScore: 0 }, grade);
  }
  // 요약 줄 노란 표시(자동 검사 목록 · 편집 화면): 숫자가 아닌 점수만 있어도 켠다
  assert.equal(rosterNeedsFix(rosterSummary(ROSTER([['가O', '가짜중', '중1', '구십']]))), true);
  assert.equal(rosterNeedsFix(rosterSummary(ROSTER(MASKED))), false);
  assert.equal(rosterNeedsFix(null), false);
});

test('잰 값은 공용 모듈(personNameSuspects · toneCheck human 경고)과 같다 — 칸마다', () => {
  const p = { title: '가짜 시험 '.repeat(8).trim(), summary: '김OO 선생님이 정리했습니다.', body: BODY };
  const t = warnTexts(p);
  const w = reviewWarnings(p, ['송도센터']);
  const expectNames = (['title', 'summary', 'body'] as const).reduce((n, f) => n + personNameSuspects(t[f]).length, 0);
  assert.equal(w.names.length, expectNames);
  const expectTone = toneCheck(t, { source: 'human', centerNames: ['송도센터'] }).hits.filter((x) => x.level === 'warn');
  assert.deepEqual(w.tone.map((x) => `${x.field}:${x.rule}`), expectTone.map((x) => `${x.field}:${x.rule}`));
  assert.ok(w.tone.some((x) => x.field === 'title' && x.rule === 'title_long'), '긴 제목 경고가 없습니다');
  assert.equal(warnCount(w), w.names.length + w.tone.length);
  // 한 줄: 칸 이름 · 규칙 이름 · 문장 · 이유
  const line = toneLine(w.tone.find((x) => x.rule === 'title_long')!);
  assert.match(line, /^제목 · 긴 제목: ".+" — 제목은 \d+자 안을 권합니다/);
});

test('이름 의심 한 줄: 칸 · 낱말 · 문장 · 이유', () => {
  const w = reviewWarnings({ title: '', summary: '', body: '첫 문장입니다.\n담당 강사 김지 반입니다.' });
  assert.ok(w.names.some((x) => x.word === '김지'), JSON.stringify(w.names));
  for (const x of w.names) {
    assert.equal(x.field, 'body');
    assert.ok(x.sentence.includes(x.word), `${x.word} 가 문장에 없습니다: ${x.sentence}`);
    assert.match(nameLine(x), /^본문: ".+" — 문장 ".+" · .+/);
  }
});

test('빈 글 · 이상한 값은 경고 없이 지나간다', () => {
  const w = reviewWarnings({ title: null, summary: undefined, body: 3 });
  assert.deepEqual(w, { sure: [], names: [], tone: [] });
  assert.equal(WARN_TEXT.card(w), '');
  assert.equal(WARN_TEXT.card({ sure: [], names: [{ field: 'body', word: 'x', sentence: 'x', why: '' }], tone: [] }), '이름 의심 1건');
  const one = { field: 'body' as const, word: 'x', sentence: 'x', why: '' };
  assert.equal(WARN_TEXT.card({ sure: [one, one], names: [one], tone: [{ field: 'title', rule: 'title_long', sentence: 'x', why: '' }] }), '이름 2건 · 이름 의심 1건 · 말투 경고 1건');
  assert.equal(WARN_TEXT.card({ sure: [one], names: [], tone: [] }), '이름 1건');
});

test('요청한 사람: 요청 계정이 있으면 운영실, 둘 다 빈 W-HUB 분류 센터 이야기는 W-HUB, 그 밖에 빈 값은 적지 않음', () => {
  assert.equal(requesterOf({ requested_by: 'u1', author_id: null, type: 'story', category: '내신분석' }), 'staff');
  for (const c of WHUB_CATEGORIES) assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'story', category: c }), 'whub');
  assert.equal(requesterOf({ requested_by: null, author_id: 'u2', type: 'story', category: '내신분석' }), 'none', '작성자가 있으면 W-HUB 가 아니다');
  assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'story', category: '수업 살펴보기' }), 'none');
  assert.equal(requesterOf({ requested_by: null, author_id: null, type: 'notice', category: '내신분석' }), 'none');
  assert.equal(requesterOf({}), 'none');
  assert.equal(requestText('staff', '2026. 12. 14. 02:36'), '요청 2026. 12. 14. 02:36 · 센터 관리자');
  assert.equal(requestText('whub', '2026. 12. 14. 02:36'), 'W-HUB 에서 받음 · 2026. 12. 14. 02:36');
  assert.equal(requestText('none', '2026. 12. 14. 02:36'), '요청 2026. 12. 14. 02:36');
  assert.equal(requestText('none', ''), '');
  assert.equal(headRequest('staff', 'T'), '센터 관리자 · 요청 T');
  assert.equal(headRequest('whub', 'T'), 'W-HUB 에서 받음 · T');
  assert.equal(headRequest('none', 'T'), '요청 T');
});

/** 가짜 Supabase: from(표).select(칸).eq().order() → { data, error }. 읽은 칸을 적어 둔다 */
function fakeClient(tables: Record<string, Record<string, unknown>[]>) {
  const selects: Record<string, string> = {};
  const client = {
    from(table: string) {
      const q = {
        select(cols: string) {
          selects[table] = cols;
          return q;
        },
        eq: () => q,
        order: () => q,
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(ok),
      };
      return q;
    },
  };
  return { client: client as unknown as Parameters<typeof loadQueue>[0], selects };
}

test('확인 대기 읽기: 요청한 사람 칸을 읽어 W-HUB · 운영실 · 빈 요청을 가르고, withText 일 때만 요약 · 본문을 같은 조회로 읽는다', async () => {
  const tables = {
    posts: [
      { id: 9, type: 'story', center_id: 'songdo', category: '내신분석', title: '가짜 W-HUB 글', requested_at: '2026-12-14T02:36:00Z', requested_by: null, author_id: null, template: null, event_id: null, summary: '가짜 요약', body: '가짜 본문' },
      { id: 10, type: 'notice', center_id: 'songdo', category: null, title: '가짜 운영실 글', requested_at: '2026-12-14T03:00:00Z', requested_by: 'u1', author_id: 'u1', template: null, event_id: null, summary: null, body: '본문' },
      { id: 11, type: 'story', center_id: 'songdo', category: '수업 살펴보기', title: '가짜 빈 요청 글', requested_at: '2026-12-14T04:00:00Z', requested_by: null, author_id: null, template: null, event_id: null, summary: '', body: '' },
    ],
    events: [{ id: 'ev', center_id: 'songdo', title: '가짜 일정', event_at: null, requested_at: '2026-12-14T05:00:00Z', requested_by: 'u1' }],
  };
  const withText = fakeClient(tables);
  const r = await loadQueue(withText.client, { withText: true });
  assert.equal(r.error, null);
  assert.match(withText.selects.posts, /(^|,)requested_by(,|$)/);
  assert.match(withText.selects.posts, /(^|,)author_id(,|$)/);
  assert.match(withText.selects.posts, /,summary,body$/);
  assert.match(withText.selects.events, /(^|,)requested_by(,|$)/);
  assert.deepEqual(r.items.map((x) => `${x.kind}-${x.id}:${x.from}`), ['story-9:whub', 'notice-10:staff', 'story-11:none', 'event-ev:staff']);
  assert.deepEqual(r.items[0].text, { title: '가짜 W-HUB 글', summary: '가짜 요약', body: '가짜 본문', template: null, category: '내신분석' });

  const plain = fakeClient(tables);
  const d = await loadQueue(plain.client);
  assert.doesNotMatch(plain.selects.posts, /summary|body/, '대시보드(withText 없음)가 요약 · 본문을 읽습니다');
  assert.equal(d.items[0].text, undefined);
  assert.equal(d.items[0].from, 'whub');
});

test('확실한 이름(이름 + 호칭) 세 꼴: 사람 이름으로 잡고, 같은 자리는 의심에 다시 적지 않는다', () => {
  const cases: [string, string][] = [
    ['김민준 학생이 발표했습니다.', '김민준 학생'],
    ['박서연 학생도 질문했습니다.', '박서연 학생'],
    ['이지은 선생님이 지도했습니다.', '이지은 선생님'],
  ];
  for (const [body, word] of cases) {
    const w = reviewWarnings({ title: '', summary: '', body });
    assert.deepEqual(w.sure.map((x) => `${x.field}:${x.word}:${x.sentence}`), [`body:${word}:${body}`], body);
    assert.equal(w.names.length, 0, `${body}: 확실한 자리가 의심에도 적혔습니다`);
    assert.equal(warnCount(w), 1);
    assert.match(nameLine(w.sure[0]), new RegExp(`^본문: "${word}" — 문장 "`));
  }
  // 세 문장을 한 글에: 3건, 제목 · 요약 칸도 본다
  const all = reviewWarnings({ title: '김민준 학생이 발표했습니다.', summary: '박서연 학생도 질문했습니다.', body: '가짜 시험 첫 문장입니다.\n이지은 선생님이 지도했습니다.' });
  assert.deepEqual(all.sure.map((x) => x.field), ['title', 'summary', 'body']);
  assert.equal(WARN_TEXT.card(all), '이름 3건');
});

test('말투: 같은 칸 · 규칙 · 문장은 한 줄로(한 문장에 느낌표 둘)', () => {
  const w = reviewWarnings({ title: '', summary: '', body: '가짜 시험 문장입니다!! 다른 문장입니다.' });
  const ex = w.tone.filter((x) => x.rule === 'exclamation');
  assert.equal(ex.length, 1, JSON.stringify(w.tone));
  const raw = toneCheck(warnTexts({ body: '가짜 시험 문장입니다!! 다른 문장입니다.' }), { source: 'human' }).hits.filter((x) => x.rule === 'exclamation');
  assert.ok(raw.length >= 2, '공용 모듈이 느낌표를 두 번 세지 않으면 이 시험이 겹침 줄이기를 보지 못합니다');
});

test('표 칸 안 굵게 · 링크 기호를 지워 이름 검사가 본다', () => {
  const body = '| 반 | 메모 |\n| --- | --- |\n| 담당 강사 **김지가** 반 | [가짜 시험](https://example.com) 메모 |';
  assert.equal(visibleBody(body), '반 메모\n담당 강사 김지가 반 가짜 시험 메모');
  // 기호가 남으면(**김지가**) 이름 검사가 못 본다 — 지운 뒤에는 잡힌다
  assert.equal(personNameSuspects('담당 강사 **김지가** 반').length, 0);
  assert.deepEqual(reviewWarnings({ body }).names.map((x) => x.word), ['김지']);
});

test('인용 문장: 같은 말이 여러 문장에 있으면 걸린 자리의 문장', () => {
  const w = reviewWarnings({ body: '첫 문장 김지 입니다. 담당 강사 김지 반입니다.' });
  assert.deepEqual(w.names.map((x) => x.sentence), ['담당 강사 김지 반입니다.']);
  const text = '가. 나는 다! 라\n마 바';
  assert.equal(sentenceAt(text, 0), '가.');
  assert.equal(sentenceAt(text, 3), '나는 다!');
  assert.equal(sentenceAt(text, 9), '라');
  assert.equal(sentenceAt(text, 11), '마 바');
});

test('말투 경고: 프로그램이 만든 소식지 요약은 "센터 이름으로 시작"에서 빠지고, 사람이 쓴 요약은 그대로 잰다', async () => {
  const { newsletterSummary } = await import('../../post-newsletter.ts');
  const { autoSummary } = await import('../review-warnings.ts');
  const centers = ['송도센터', '청라센터', '시흥배곧센터', '김포한강센터', '산본센터'];
  for (const c of centers) {
    for (const month of ['2027-01', '2027-12']) {
      for (const events of [[], [{}]]) {
        const summary = newsletterSummary({ month, events: events as never }, c);
        // 프로그램 문장 모양이 바뀌면 이 시험이 먼저 잡는다(review-warnings.ts NL_SUMMARY_RE)
        assert.equal(autoSummary({ template: 'newsletter', summary }), true, summary);
        const w = reviewWarnings({ title: '2027년 1월 소식지', summary, body: '', template: 'newsletter' }, centers);
        assert.deepEqual(w.tone.filter((x) => x.field === 'summary'), [], summary);
      }
    }
  }
  const auto = newsletterSummary({ month: '2027-01', events: [] }, '송도센터');
  // 틀이 다르거나(일반 글) 사람이 쓴 요약은 그대로 걸린다
  assert.deepEqual(reviewWarnings({ title: '가짜 제목', summary: auto, body: '' }, centers).tone.map((x) => [x.field, x.rule]), [['summary', 'center_start']]);
  assert.deepEqual(
    reviewWarnings({ title: '가짜 제목', summary: '송도센터 겨울 특강을 엽니다.', body: '', template: 'newsletter' }, centers).tone.map((x) => [x.field, x.rule]),
    [['summary', 'center_start']],
  );
  assert.equal(autoSummary({ template: 'newsletter', summary: `${auto} 더 씀` }), false);
});

test('말투 갈래(docs/19 0절 2026-12-22): 센터 이야기(type story · 수업 살펴보기 · 학습노트 틀)는 해요체에 경고 없음, 공지는 해요체 경고 · 섞임과 반말은 경고', () => {
  const haeyo = { title: '화살표로 정리한 상태 변화', summary: '상태 변화를 화살표로 이어 정리한 노트예요.', body: '융해와 응고를 화살표로 이었어요. 괄호 안에는 열을 얻는지 잃는지도 함께 적었어요.' };
  const rules = (p: Parameters<typeof reviewWarnings>[0]) => reviewWarnings(p).tone.map((x) => x.rule);
  assert.deepEqual(rules({ ...haeyo, type: 'story' }), []);
  assert.deepEqual(rules({ ...haeyo, template: 'study_note' }), []);
  assert.ok(rules({ ...haeyo, type: 'notice' }).includes('haeyo'));
  assert.ok(rules({ ...haeyo, type: 'story', body: '융해와 응고를 화살표로 이었어요. 열의 출입도 적었습니다.' }).includes('mixed_ending'));
  assert.ok(rules({ title: '자습실 이용', summary: '자습실을 새로 엽니다.', body: '자습실을 새로 열었다.', type: 'notice' }).includes('banmal'));
});

const EXAM = (over: object = {}) => ({
  type: 'story',
  category: '내신분석',
  title: '가짜중 중2 수학 분석',
  summary: '가짜중 중2 수학 시험을 정리했습니다.',
  body: ['## 시험 개요', '', '평이한 난이도의 시험지임. 계산 문항이 많았습니다.', '', '- 총 문항 수: 2문항', '- 난이도: 중상', '', '## 눈여겨볼 문항', '', '### 2번 · 난이도 상 · 융합 · 도형', '', '둘레의 길이를 구하는 문제.', '', '## 문항별 분석', '',
    '::: 문항표: 전체 2문항 보기', '| 번호 | 난이도 | 유형 | 단원 | 메모 |', '| --- | --- | --- | --- | --- |', '| 1 | 하 | 일반/교과 | 함수 |  |', '| 2 | 상 | 융합 | 도형 | 둘레의 길이를 구하는 문제. |', ':::', '', '## 학습 전략', '', '- 오답을 다시 풀어 보세요.'].join('\n'),
  ...over,
});

test('내신분석(합니다체, 원장님 결정 2026-12-29): 합니다체가 아닌 문장이 있으면 "말투 확인 필요"가 목록 카드 · 확인 화면에 보인다', () => {
  const w = reviewWarnings(EXAM());
  const formal = w.tone.filter((x) => x.rule === 'exam_formal').map((x) => x.sentence);
  assert.deepEqual(formal, ['평이한 난이도의 시험지임.', '둘레의 길이를 구하는 문제.', '오답을 다시 풀어 보세요.']);
  assert.match(WARN_TEXT.card(w), /말투 확인 필요$/);
  assert.match(WARN_TEXT.toneTitle(w), /^말투 확인 필요 — 합니다체가 아닌 문장 3개/);
  assert.ok(toneLine(w.tone[0]).startsWith('본문 · 말투 확인 필요: "평이한 난이도의 시험지임."'));
  // 모두 합니다체면 없음
  const ok = reviewWarnings(EXAM({ body: '## 시험 개요\n\n평이한 난이도의 시험입니다.\n\n- 난이도: 중상' }));
  assert.deepEqual([ok.tone, WARN_TEXT.card(ok), WARN_TEXT.toneTitle(ok)], [[], '', '말투 경고 0건']);
  // 다른 센터 이야기 분류는 지금처럼 해요체
  assert.deepEqual(reviewWarnings({ type: 'story', category: '센터 이모저모', title: '겨울 자습실', summary: '넓어진 책상을 사진으로 담았어요.', body: '자습실을 새로 열었어요.' }).tone, []);
});

test('확인 대기 목록: 카드 경고를 재는 글자에 분류(category)가 함께 온다', async () => {
  const row = { id: 7, type: 'story', category: '내신분석', title: '제목', summary: '', body: '시험지임.', template: null, center_id: 'cheongna', requested_at: '2026-12-29T00:00:00Z' };
  const query = (data: unknown[]) => ({ select: () => ({ eq: () => ({ order: async () => ({ data, error: null }) }) }) });
  const supabase = { from: (t: string) => query(t === 'posts' ? [row] : []) };
  const { items } = await loadQueue(supabase as never, { withText: true });
  assert.equal(WARN_TEXT.card(reviewWarnings({ ...items[0].text, type: items[0].kind })), '말투 확인 필요');
});
