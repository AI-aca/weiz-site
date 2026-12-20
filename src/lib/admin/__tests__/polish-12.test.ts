/**
 * 다듬기 12(화면 통일 점검 1219b 3-1 ~ 3-4 · 4-1 · 4-2): 내리기 확인 글 세 꼴 · 완전히 지우기 묻는 꼴 · 확인 요청 알림 마침표 ·
 * 관리자 동사 "고치기" · "정기 휴무" 띄어 쓰기 · 고른 날의 요일만 말하는 휴무 안내 · 관리자 첫 줄 "선택" · 과목 미정.
 * DB · 화면 없음. 화면 흐름은 admin-mock 단계(admin-mock · results · write · inquiry-delete e2e)와 forms · reserve · closed-build e2e 가 본다.
 * 실행: node --test src/lib/admin/__tests__/polish-12.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INQUIRY_DELETE_TEXT } from '../inquiry-delete.ts';
import { inquirySubjectLabel, SUBJECT_UNSET } from '../inbox-more.ts';
import { closedDayRejectText, closedText, closedWeekdays } from '../../booking-more.ts';

const src = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('3-1 내리기 확인 글: 무엇이 빠지는지 넣은 세 꼴, 화면들은 그 글을 쓴다', () => {
  const ui = src('review-ui.ts');
  assert.match(ui, /post: '내릴까요\? 방문자 화면에서 이 글이 빠집니다\.'/);
  assert.match(ui, /event: '내릴까요\? 방문자 화면에서 이 일정이 빠집니다\.'/);
  assert.match(ui, /pair: '내릴까요\? 방문자 화면에서 안내 글과 일정이 함께 빠집니다\.'/);
  // 무엇이 빠지는지 없는 옛 글이 화면에 남지 않는다
  for (const f of ['resource.ts', 'screens/posts.ts', 'screens/events.ts', 'screens/write.ts']) {
    const s = src(f);
    assert.doesNotMatch(s, /'내릴까요\? 방문자 화면에서 빠집니다/, f);
    assert.doesNotMatch(s, /함께 방문자 화면에서 빠집니다/, f);
    assert.match(s, /UNPUBLISH_CONFIRM\.(post|event|pair)/, f);
  }
  assert.match(src('screens/posts.ts'), /UNPUBLISH_CONFIRM\.post/);
  assert.match(src('screens/events.ts'), /UNPUBLISH_CONFIRM\.pair/);
  assert.match(src('resource.ts'), /UNPUBLISH_CONFIRM\.event/);
});

test('3-2 예약 [완전히 지우기] 확인 글은 묻는 꼴', () => {
  const t = INQUIRY_DELETE_TEXT.confirm('가짜학생', '2026. 12. 18. 14:05');
  assert.equal(t, '가짜학생 님의 예약(접수 2026. 12. 18. 14:05)을 완전히 지울까요?\n되돌릴 수 없습니다.');
});

test('3-3 확인 요청 알림은 마침표로 끝난다', () => {
  assert.match(src('review-ui.ts'), /request: '총괄 관리자에게 확인을 요청했습니다\.'/);
});

test('3-4 관리자 단추 · 창 제목 동사는 "고치기", 기능 이름 "수정 요청"은 그대로', () => {
  // 따옴표 안 글자가 정확히 "수정"인 단추 · 링크가 남지 않는다
  for (const f of ['resource.ts', 'screens/posts.ts', 'screens/results.ts']) {
    assert.doesNotMatch(src(f), /'수정'/, f);
  }
  const res = src('resource.ts');
  assert.match(res, /'고치기'/);
  assert.doesNotMatch(res, /`\$\{config\.noun\} 수정`/);
  // 설명회 일정 창 제목은 묶음 이름(PR 277 의 "설명회·간담회·행사") + 고치기
  // 고칠 수 있는 창은 "… 고치기", 잠긴 창([열어 보기])은 "… 보기"(다듬기 13 — PR #278 채점 R2)
  assert.match(res, /`\$\{config\.editTitleNoun \?\? config\.noun\} \$\{locked \? '보기' : '고치기'\}`/);
  assert.match(src('screens/content.ts'), /editTitleNoun: EVENT_GROUP,/);
  assert.match(src('screens/results.ts'), /'고치기'/);
  const posts = src('screens/posts.ts');
  assert.match(posts, /'고치기'/);
  assert.match(posts, /이 기기에 저장 안 한 고친 내용/);
  assert.doesNotMatch(posts, /저장 안 한 수정/);
  // 원장님이 정한 기능 이름은 남는다
  assert.match(src('screens/write.ts') + src('screens/content.ts'), /수정 요청/);
});

test('4-1 화면 글은 "정기 휴무"(띄어 씀), 운영 요일 글 · 서버 글은 두 꼴 다 읽는다', () => {
  assert.match(closedText('송도센터', 1), /정기 휴무입니다/);
  assert.doesNotMatch(closedText('송도센터', 1), /정기휴무/);
  // 센터 정보 화면 안내(운영시간 글을 옮겨 적은 "(… 정기휴무)"는 자료 꼴 그대로)
  assert.match(src('screens/center.ts'), /서버가 정기 휴무로 거절합니다/);
  // 자료 값(centers.hours · 폴백 JSON)은 붙여 쓴 꼴 — 띄어 쓴 꼴도 같은 값
  assert.deepEqual(closedWeekdays('월–금 · 토 운영 (일 정기휴무)'), closedWeekdays('월–금 · 토 운영 (일 정기 휴무)'));
  assert.deepEqual(closedWeekdays('화–토 운영 (일 · 월 정기휴무)'), [0, 1]);
  assert.deepEqual(closedWeekdays('화–토 운영 (일 · 월 정기 휴무)'), [0, 1]);
  // 서버 거절 글(운영 SQL 그대로 붙임) · 띄어 쓴 꼴
  const want = '고른 날짜는 송도센터 정기 휴무일(월요일)입니다. 휴무 요일이 최근에 바뀌었을 수 있습니다. 다른 날짜를 골라 주세요.';
  assert.equal(closedDayRejectText('송도센터은(는) 월요일 정기휴무입니다. 다른 날짜를 골라 주세요.'), want);
  assert.equal(closedDayRejectText('송도센터은(는) 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.'), want);
});

test('4-2 정기 휴무 요일을 고르면 고른 날의 요일만 말한다', () => {
  assert.equal(closedText('송도센터', 3), '송도센터는 수요일 정기 휴무입니다. 다른 날짜를 골라 주세요.');
  assert.equal(closedText('청라센터', 1), '청라센터는 월요일 정기 휴무입니다. 다른 날짜를 골라 주세요.');
  // 쉬는 요일이 여럿이어도 부르는 쪽은 고른 날 하나만 넘긴다
  const bm = readFileSync(new URL('../../booking-more.ts', import.meta.url), 'utf8');
  assert.match(bm, /closedText\(center\.name, wd\)/);
  assert.doesNotMatch(bm, /closedText\([^)]*\.filter\(/);
});

test('7 관리자 예약 넣기 · 고치기 첫 줄은 방문자와 같은 "선택"(센터 · 설명회는 그대로)', () => {
  const s = src('screens/inbox-edit.ts');
  assert.match(s, /const PICK = '선택';/);
  for (const old of ['학년 고르기', '희망 시간 고르기', '과목 고르기', '상담 방식 고르기']) assert.doesNotMatch(s, new RegExp(old), old);
  assert.match(s, /센터 고르기/);
});

test('8 과목이 빈 진단 예약은 상세에 "과목 미정"', () => {
  assert.equal(SUBJECT_UNSET, '과목 미정');
  assert.match(src('screens/inbox.ts'), /fieldRow\(row\.kind === 'test', '과목', row\.subject, inquirySubjectLabel\(row\.kind, row\.subject\)\)/);
});

test('다듬기 13 R1: 내려받기 파일의 과목 칸도 상세와 같은 "과목 미정" — 다른 종류의 빈 과목은 "—" 그대로', () => {
  // 과목 이름 규칙(상세 · 파일이 같이 쓴다)
  assert.equal(inquirySubjectLabel('test', null), '과목 미정');
  assert.equal(inquirySubjectLabel('test', ''), '과목 미정');
  assert.equal(inquirySubjectLabel('test', 'math'), '수학');
  assert.equal(inquirySubjectLabel('consult', null), '—');
  assert.equal(inquirySubjectLabel('event', ''), '—');
  assert.equal(inquirySubjectLabel('event', 'science'), '과학');
  // 파일 줄(csv.row)이 그 규칙을 쓴다 — 예전처럼 labelOf(INQUIRY_SUBJECT, …)만 쓰면 빈 진단 예약이 "—"
  const s = src('screens/inbox.ts');
  const csv = s.slice(s.indexOf('csv: {'), s.indexOf('statusTone:'));
  assert.match(csv, /inquirySubjectLabel\(r\.kind, r\.subject\)/);
  assert.doesNotMatch(csv, /labelOf\(INQUIRY_SUBJECT/);
});
