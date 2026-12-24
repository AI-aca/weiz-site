/**
 * 네 예약 곳(통합 메인 · 센터 메인 · /reserve/ — forms BookingForm 의 booking-send.ts, 글 안 예약 창 — posts/reserve.ts)이
 * 서버 거절 · 스팸 1단계에서 같은 말을 쓰는지(채점 #269 W2, polish-10 대조 표). DB 없음.
 * 실행: node --test --experimental-strip-types src/components/forms/tests/reject-text.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EVENT_FULL_DB, EVENT_REJECT_TEXT, POST_REJECT_LINK_TEXT, POST_REJECT_TAIL, eventRejectInPost, eventRejectText } from '../../../lib/booking-submit.ts';
import { SUBMIT_NOTICE, closedDayRejectText } from '../../../lib/booking-more.ts';

const src = (rel: string) => readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf8');
const firstSentence = (t: string) => t.slice(0, t.indexOf('. ') + 1);

test('설명회 거절: 글 안 창은 예약 화면과 첫 문장(까닭)이 같고 끝말만 일정 목록 안내', () => {
  for (const { db } of EVENT_REJECT_TEXT) {
    const forms = eventRejectText(db) ?? '';
    const post = eventRejectInPost(db) ?? '';
    assert.ok(forms && post, db);
    // 끝말이 "목록을 새로 불러왔으니"인 글만 창 안내로 바꾸고, "센터를 확인하고"(다른 센터)는 그대로(채점 #272 W6)
    assert.equal(post, forms.includes('목록을 새로 불러왔으니') ? `${firstSentence(forms)} ${POST_REJECT_TAIL}` : forms, db);
  }
  assert.equal(eventRejectInPost('고른 센터의 설명회가 아닙니다.'), '고른 설명회·간담회·행사는 이 센터의 일정이 아닙니다. 센터를 확인하고 일정을 다시 골라 주세요.');
  assert.equal(eventRejectInPost('신청이 마감된 설명회입니다.'), '고른 설명회·간담회·행사는 신청이 마감되었습니다. 다른 일정은 설명회·간담회·행사 일정 보기 →에서 확인해 주세요.');
  assert.equal(eventRejectInPost('신청 기간이 끝난 설명회입니다.'), '고른 설명회·간담회·행사는 신청 기간이 끝났습니다. 다른 일정은 설명회·간담회·행사 일정 보기 →에서 확인해 주세요.');
});

test('창 끝말은 화면에 있는 이름(설명회·간담회·행사 일정 보기 → · 센터 화면이면 공지사항 전체 보기 →)을 가리키고 창은 그 글자를 링크로 그린다 — "설명회 목록" 없음(화면 통일 점검 1219 가3)', () => {
  assert.equal(POST_REJECT_LINK_TEXT, '설명회·간담회·행사 일정 보기 →');
  assert.ok(POST_REJECT_TAIL.includes(POST_REJECT_LINK_TEXT));
  for (const { db } of EVENT_REJECT_TEXT) assert.doesNotMatch(eventRejectInPost(db) ?? '', /설명회 목록/, db);
  // 마감 까닭은 다섯 곳 모두 같은 첫 문장
  assert.ok(eventRejectInPost('신청이 마감된 설명회입니다.')?.startsWith('고른 설명회·간담회·행사는 신청이 마감되었습니다.'));
  assert.ok(eventRejectText('신청이 마감된 설명회입니다.')?.startsWith('고른 설명회·간담회·행사는 신청이 마감되었습니다.'));
  // 링크 주소 · 글자는 창을 연 화면의 센터로 고른다(센터 화면이면 그 센터 공지사항 — 원장님 결정 2026-12-24)
  const post = src('components/posts/reserve.ts');
  assert.match(post, /const others = eventsListLink\(centerIds\.includes\(pageCenter\) \? pageCenter : null\);/);
  assert.match(post, /make\('a', \{ href: others\.href \}, `\$\{others\.label\} →`\)/);
});

test('정원이 차서 막 닫힘 · 모르는 거절: 두 곳이 같은 함수(같은 글 · 같은 null)', () => {
  assert.equal(eventRejectInPost(EVENT_FULL_DB, '032-000-0000'), eventRejectText(EVENT_FULL_DB, '032-000-0000'));
  assert.equal(eventRejectInPost(EVENT_FULL_DB, ''), '방금 마감되었습니다. 남은 자리는 센터 전화로 문의해 주세요.');
  for (const e of ['Failed to fetch', '', undefined]) {
    assert.equal(eventRejectInPost(e), null);
    assert.equal(eventRejectText(e), null);
  }
});

test('정기 휴무 거절 · 스팸 1단계: 네 곳이 같은 함수 · 같은 글을 쓴다(소스에 따로 적은 글이 없다)', () => {
  const send = src('components/forms/internal/booking-send.ts');
  const post = src('components/posts/reserve.ts');
  for (const s of [send, post]) {
    assert.match(s, /closedDayRejectText\(outcome\.error\)/);
    assert.match(s, /SUBMIT_NOTICE/);
    assert.doesNotMatch(s, /1분 뒤에 시도해 주세요|잠시 후 다시 눌러 주세요/, '스팸 글을 따로 적지 않음');
  }
  assert.match(post, /eventRejectInPost\(outcome\.error/);
  assert.match(send, /eventRejectText\(outcome\.error/);
  // 지금 누른 것이 들어가지 않았음을 분명히(방문자 점검 1220 가-1)
  assert.equal(SUBMIT_NOTICE.repeat, '같은 예약을 방금 보내셨습니다. 이 예약은 다시 보내지 않았습니다. 고쳐서 다시 보내시려면 1분 뒤에 눌러 주세요.');
  assert.equal(SUBMIT_NOTICE.many, '1분 안에 예약을 여러 건 보내셨습니다. 이 예약은 보내지 않았습니다. 1분 뒤에 다시 눌러 주세요.');
  for (const s of [send, post]) assert.match(s, /block === 'many' \? NOTICE\.many : NOTICE\.repeat/, '두 곳이 같은 갈래');
  // 3초 안 누름: 두 곳 모두 같은 함수(fillWaitMs)로 남은 시간만 기다렸다 보낸다 — "다시 눌러 주세요"로 돌려보내지 않음(전체 돌아보기 1221)
  for (const s of [send, post]) {
    assert.match(s, /fillWaitMs\(/);
    assert.match(s, /(NOTICE|SUBMIT_NOTICE)\.waiting/);
    assert.match(s, /(NOTICE|SUBMIT_NOTICE)\.waitLabel/);
  }
  assert.equal(SUBMIT_NOTICE.waiting, '예약을 접수하고 있습니다. 잠시만 기다려 주세요.');
});

test('정기 휴무 거절: 센터 이름에 빈칸이 있어도 통째로(채점 #269 W3)', () => {
  assert.equal(closedDayRejectText('산본 센터은(는) 월요일 정기휴무입니다. 다른 날짜를 골라 주세요.'), '고른 날짜는 산본 센터 정기 휴무일(월요일)입니다. 휴무 요일이 최근에 바뀌었을 수 있습니다. 다른 날짜를 골라 주세요.');
  assert.equal(closedDayRejectText('송도센터은(는) 토요일 정기휴무입니다. 다른 날짜를 골라 주세요.'), '고른 날짜는 송도센터 정기 휴무일(토요일)입니다. 휴무 요일이 최근에 바뀌었을 수 있습니다. 다른 날짜를 골라 주세요.');
});
