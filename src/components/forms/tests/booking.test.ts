/**
 * src/lib/booking.ts 단위 시험(DB 접속 없음, 가짜 클라이언트).
 * 실행: node --test src/components/forms/tests/booking.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  eventLabel,
  eventPickText,
  formatInterest,
  GRADE_OPTIONS,
  gradeMismatchNotice,
  TIME_OPTIONS,
  parseInterest,
  INTEREST_OPTIONS,
  MESSAGE_MAX,
  isValidPhone,
  normalizePhone,
  validateInquiry,
  submitInquiry,
  type InquiryInput,
} from '../../../lib/booking.ts';
import {
  fetchUpcomingEvent,
  fetchUpcomingEvents,
  eventRejectText,
  eventFullText,
  EVENT_FULL_DB,
  spamCheck,
  toInquiryRow,
} from '../../../lib/booking-submit.ts';
import * as booking from '../../../lib/booking.ts';

const CENTERS = ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon'];
const TODAY = '2026-11-29';

const base: InquiryInput = {
  kind: 'test',
  event_id: '',
  center_id: 'songdo',
  subject: 'math',
  method: 'visit',
  preferred_date: '2026-12-01',
  preferred_time: '평일 16:00–18:00',
  student_name: '홍길동',
  school: '송도중',
  grade: '중1',
  parent_phone: '010-1234-5678',
  interests: [],
  interest_other: '',
  privacy_agreed: true,
};

test('연락처: 하이픈 제거 후 01X 형식만 통과', () => {
  assert.equal(normalizePhone('010-1234-5678'), '01012345678');
  assert.equal(normalizePhone(' 010 1234 5678 '), '01012345678');
  assert.ok(isValidPhone('01012345678'));
  assert.ok(isValidPhone('0111234567'));
  assert.ok(!isValidPhone('0212345678'));
  assert.ok(!isValidPhone('01212345678'));
  assert.ok(!isValidPhone('010123456789'));
  // 010 은 11자리만, 011 · 016~019 는 10~11자리(방문자 점검 1220 나-1)
  assert.ok(!isValidPhone('0101234567'), '010 10자리(한 자리 빠짐)');
  for (const ok of ['01112345678', '0161234567', '01712345678', '0181234567', '0191234567']) assert.ok(isValidPhone(ok), ok);
  assert.ok(!isValidPhone('0151234567'));
  assert.equal(validateInquiry({ ...base, parent_phone: '010-1234-567' }, TODAY, CENTERS).parent_phone, '휴대전화 번호를 확인해 주세요. 예: 010-1234-5678');
});

test('일요일 고정 규칙(isSunday — 모든 센터에 "일요일은 상담 불가") 없음: 쉬는 요일은 센터 정보에서 읽는다(lib/booking-more.ts, Item 166)', () => {
  assert.equal('isSunday' in booking, false);
});

test('예약 검증: 올바른 입력은 오류 없음', () => {
  assert.deepEqual(validateInquiry(base, TODAY, CENTERS), {});
});

test('예약 검증: 학년은 초1부터 고1까지(원장님 결정 2026-12-18), 고2 · 고3 · 빈 값은 오류', () => {
  assert.deepEqual(GRADE_OPTIONS, ['유치부(7세)', '초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1']);
  for (const grade of ['유치부(7세)', '초1', '초2', '초3', '고1']) assert.deepEqual(validateInquiry({ ...base, grade }, TODAY, CENTERS), {}, grade);
  for (const grade of ['고2', '고3', '', '초0']) assert.ok(validateInquiry({ ...base, grade }, TODAY, CENTERS).grade, grade);
});

test('예약 검증: 유치부(7세)는 학교 칸을 비워도 되고(원장님 2026-12-18), 다른 학년은 전처럼 학교 이름 필수 · 유치부도 적으면 길이 검사', () => {
  assert.deepEqual(validateInquiry({ ...base, grade: '유치부(7세)', school: '' }, TODAY, CENTERS), {});
  assert.equal(validateInquiry({ ...base, grade: '초1', school: '' }, TODAY, CENTERS).school, '학교 이름을 입력해 주세요.');
  assert.ok(validateInquiry({ ...base, grade: '유치부(7세)', school: '가'.repeat(200) }, TODAY, CENTERS).school);
  // 설명회 대상 학년(초1~고3)과는 따로 — 대상 학년이 정해진 설명회면 알림만(막지 않음)
  assert.match(gradeMismatchNotice({ kind: 'briefing', target_grades: ['초5', '초6'] }, '유치부(7세)') ?? '', /다른 학년도 예약하실 수 있습니다/);
});

test('예약 검증: 필수 칸·형식 오류', () => {
  const errors = validateInquiry(
    {
      ...base,
      center_id: '',
      student_name: '김',
      school: '',
      grade: '고3',
      parent_phone: '02-123-4567',
      preferred_date: '2026-11-28',
      preferred_time: '',
      interests: ['기타'],
      interest_other: 'x'.repeat(101),
      privacy_agreed: false,
    },
    TODAY,
    CENTERS,
  );
  assert.deepEqual(Object.keys(errors).sort(), [
    'center_id',
    'grade',
    'interest_other',
    'parent_phone',
    'preferred_date',
    'preferred_time',
    'privacy_agreed',
    'school',
    'student_name',
  ]);
});

test('예약 검증: 오늘 날짜는 허용', () => {
  assert.deepEqual(validateInquiry({ ...base, preferred_date: TODAY }, TODAY, CENTERS), {});
});

test('예약 검증: 설명회는 설명회 선택 필수, 희망 일시는 받지 않음', () => {
  const event = { ...base, kind: 'event', preferred_date: '', preferred_time: '' };
  assert.deepEqual(Object.keys(validateInquiry(event, TODAY, CENTERS)), ['event_id']);
  assert.deepEqual(validateInquiry({ ...event, event_id: 'e1' }, TODAY, CENTERS), {});
  // 설명회 참석은 관심 분야를 받지 않으므로(칸 숨김) 검사도 하지 않는다(원장님 결정 2026-12-14)
  assert.deepEqual(validateInquiry({ ...event, event_id: 'e1', interests: ['기타'], interest_other: 'x'.repeat(101) }, TODAY, CENTERS), {});
  // 설명회 참석은 과목도 받지 않는다(칸 숨김 — 행사가 주제를 정한다, live-ui-audit U2)
  assert.deepEqual(validateInquiry({ ...event, event_id: 'e1', subject: '' }, TODAY, CENTERS), {});
});

test('예약 검증: 상담은 상담 방식 필수, 과목은 받지 않음(원장님 결정 2026-12-14)', () => {
  assert.deepEqual(Object.keys(validateInquiry({ ...base, kind: 'consult', method: '' }, TODAY, CENTERS)), [
    'method',
  ]);
  assert.deepEqual(validateInquiry({ ...base, kind: 'consult', subject: '' }, TODAY, CENTERS), {});
  assert.deepEqual(Object.keys(validateInquiry({ ...base, subject: '' }, TODAY, CENTERS)), ['subject'], '진단 테스트는 과목 필수');
});

test('예약 행: 종류에 맞지 않는 칸은 null, 연락처는 숫자만, status 없음', () => {
  const row = toInquiryRow({ ...base, student_name: '  홍길동 ', interests: ['기타'], interest_other: '  ' });
  assert.deepEqual(row, {
    center_id: 'songdo',
    kind: 'test',
    event_id: null,
    subject: 'math',
    method: null,
    preferred_date: '2026-12-01',
    preferred_time: '평일 16:00–18:00',
    student_name: '홍길동',
    school: '송도중',
    grade: '중1',
    parent_phone: '01012345678',
    message: '관심 분야: 기타',
    privacy_agreed: true,
  });
  assert.ok(!('status' in row));
  const consult = toInquiryRow({ ...base, kind: 'consult', method: 'phone' });
  assert.equal(consult.method, 'phone');
  assert.equal(consult.subject, null, '상담은 과목을 보내지 않음');
  const event = toInquiryRow({ ...base, kind: 'event', event_id: 'e1' });
  assert.equal(event.event_id, 'e1');
  assert.equal(event.preferred_date, null);
  assert.equal(event.preferred_time, null);
  assert.equal(event.subject, null, '설명회 참석은 과목을 보내지 않음(기본값 수학이 남아 있어도)');
  assert.equal(toInquiryRow({ ...base, kind: 'event', event_id: 'e1', interests: ['수학 교과'] }).message, null, '설명회 참석은 관심 분야를 보내지 않음');
  assert.equal(toInquiryRow({ ...base, interests: [] }).message, null, '고른 것이 없으면 null');
  assert.equal(toInquiryRow({ ...base, interests: ['과학 사고력', '수학 교과'] }).message, '관심 분야: 수학 교과, 과학 사고력');
});

test('관심 분야: 한 줄 꼴 만들기 · 다시 읽기(원장님 결정 2026-12-14)', () => {
  assert.equal(formatInterest([], ''), null);
  assert.equal(formatInterest(['수학 교과', '과학 사고력', '기타'], '  코딩   대회 '), '관심 분야: 수학 교과, 과학 사고력 / 기타: 코딩 대회');
  assert.equal(formatInterest(['기타'], '코딩'), '기타: 코딩');
  assert.equal(formatInterest(['기타'], ''), '관심 분야: 기타');
  assert.equal(formatInterest(['수학 교과'], '기타를 풀었으면 보내지 않음'), '관심 분야: 수학 교과');
  assert.equal(formatInterest(['<b>', '수학 교과'], ''), '관심 분야: 수학 교과', '모르는 값은 버림');
  const all = formatInterest([...INTEREST_OPTIONS, '기타'], 'x'.repeat(100)) ?? '';
  assert.ok(all.length <= MESSAGE_MAX, `가장 긴 꼴 ${all.length}자`);
  for (const [picks, other] of [[['수학 교과', '과학 사고력', '기타'], '코딩 대회'], [['기타'], '코딩'], [['기타'], ''], [[...INTEREST_OPTIONS], '']] as [string[], string][]) {
    const back = parseInterest(formatInterest(picks, other));
    assert.deepEqual(back, { picks, other }, picks.join());
  }
  // 예전 "궁금한 점" 글 · 꼴이 다른 값은 null(부르는 쪽이 글 그대로 보임)
  for (const old of [null, '', '수학 진도가 궁금합니다', '관심 분야: 코딩', '관심 분야: 수학 교과 / 메모: x', '기타: ']) {
    assert.equal(parseInterest(old), null, String(old));
  }
});

test('스팸 1단계: 허니팟 · 3초 · 1분', () => {
  const t0 = 1_000_000;
  assert.equal(spamCheck({ honeypot: 'x', loadedAt: t0, now: t0 + 10_000, lastSubmitAt: null }), 'honeypot');
  assert.equal(spamCheck({ honeypot: '', loadedAt: t0, now: t0 + 2_999, lastSubmitAt: null }), 'too-fast');
  assert.equal(spamCheck({ honeypot: '', loadedAt: t0, now: t0 + 3_000, lastSubmitAt: null }), 'ok');
  assert.equal(spamCheck({ honeypot: '', loadedAt: t0, now: t0 + 10_000, lastSubmitAt: t0 + 9_000 }), 'repeat');
  assert.equal(spamCheck({ honeypot: '', loadedAt: t0, now: t0 + 70_000, lastSubmitAt: t0 + 9_000 }), 'ok');
});

/** .from(table).insert(row) 만 흉내 내는 가짜 클라이언트. select 를 부르면 실패시킨다. */
function fakeClient(result: { error: { message: string } | null; status?: number }) {
  const calls: { table: string; row: unknown }[] = [];
  const client = {
    from(table: string) {
      return {
        insert(row: unknown) {
          calls.push({ table, row });
          const promise = Promise.resolve(result);
          return Object.assign(promise, {
            select() {
              throw new Error('insert 뒤 select 를 부르면 안 됩니다');
            },
          });
        },
      };
    },
  };
  return { client: client as never, calls };
}

test('제출: inquiries 에 insert 만 하고 error 로 성공 판단', async () => {
  const ok = fakeClient({ error: null });
  const row = toInquiryRow(base);
  assert.deepEqual(await submitInquiry(ok.client, row), { ok: true });
  assert.deepEqual(ok.calls, [{ table: 'inquiries', row }]);

  const denied = fakeClient({ error: { message: 'new row violates row-level security policy' } });
  assert.equal((await submitInquiry(denied.client, row)).ok, false);

  assert.deepEqual(await submitInquiry(null, row), { ok: false, error: 'Supabase 설정 없음' });
});

test('제출: 네트워크 예외도 실패로 돌려준다', async () => {
  const throwing = {
    from() {
      return {
        insert() {
          return Promise.reject(new Error('Failed to fetch'));
        },
      };
    },
  };
  assert.deepEqual(await submitInquiry(throwing as never, toInquiryRow(base)), { ok: false, error: 'Failed to fetch', unknown: true });
});

test('제출: 서버가 거절 · 오류로 답하면 실패, 답을 받지 못했으면(끊김 0 · 중간 서버 502 · 504 · 522) 접수됐는지 모름(unknown)', async () => {
  const row = toInquiryRow(base);
  const send = (status: number) => submitInquiry(fakeClient({ error: { message: 'x' }, status }).client, row);
  for (const status of [400, 401, 409, 500, 503]) assert.deepEqual(await send(status), { ok: false, error: 'x' }, String(status));
  for (const status of [0, 408, 502, 504, 522]) assert.deepEqual(await send(status), { ok: false, error: 'x', unknown: true }, String(status));
});

/** 안내 글 제목 조회(notice-title.ts)에 답하는 가짜: rows 를 돌려준다 */
const noticesOf = (rows: unknown[]) => {
  const q: Record<string, unknown> = { limit: () => Promise.resolve({ data: rows, error: null }) };
  for (const k of ['select', 'eq', 'not', 'order']) q[k] = () => q;
  return q;
};

test('설명회 조회: 센터 + 통합, 공개 · 마감 아님 · 신청 마감 전만, 정원은 읽지 않음, 실패하면 빈 목록', async () => {
  const seen: string[] = [];
  const now = new Date('2026-12-01T00:00:00Z');
  const rows = [
    { id: 'e1', kind: 'other', title: '설명회', event_at: '2026-12-06T05:00:00Z', ends_at: '2026-12-06T06:30:00Z', center_id: null, location: '세미나실', target: '초1~초3 학부모', apply_until: null, is_visible: true, is_closed: false },
    // 신청 마감이 지남 → 뺀다
    { id: 'e2', title: '지난 신청', event_at: '2026-12-08T05:00:00Z', center_id: 'songdo', apply_until: '2026-11-30T14:59:00Z', is_visible: true, is_closed: false },
    // 마감 누름(DB 조건이 빠진 응답이어도 화면에서 한 번 더 거른다)
    { id: 'e3', title: '마감', event_at: '2026-12-09T05:00:00Z', center_id: 'songdo', apply_until: null, is_visible: true, is_closed: true },
  ];
  const chain = {
    select: (cols: string) => (seen.push(`select:${cols}`), chain),
    eq: (col: string, v: unknown) => (seen.push(`eq:${col}=${String(v)}`), chain),
    gte: (col: string) => (seen.push(`gte:${col}`), chain),
    or: (expr: string) => (seen.push(`or:${expr}`), chain),
    order: (col: string) => (seen.push(`order:${col}`), chain),
    limit: () => Promise.resolve({ data: rows, error: null }),
  };
  const client = { from: (t: string) => (t === 'posts' ? noticesOf([{ event_id: 'e1', title: '안내 글 제목' }]) : (seen.push(`from:${t}`), chain)) };
  assert.deepEqual(await fetchUpcomingEvents(client as never, 'songdo', now), [
    // 제목은 안내 글 제목(구조 점검 2026-12-24 16번)
    { id: 'e1', kind: 'other', title: '안내 글 제목', event_at: '2026-12-06T05:00:00Z', center_id: null, ends_at: '2026-12-06T06:30:00Z', location: '세미나실', target: '초1~초3 학부모', target_grades: [], enrolled_only: false },
  ]);
  // 종류 · 대상 · 대상 학년 · 재원생 대상 칸을 함께 읽는다(post-event EVENT_PUBLIC_COLUMNS)
  assert.ok(
    seen.some((s) => s.startsWith('select:') && s.split(/[:,]/).includes('target_grades') && s.split(/[:,]/).includes('enrolled_only')),
    '대상 학년 · 재원생 대상 칸을 읽는다',
  );
  // 새 칸이 아직 없는 운영 DB(42703 오류)에서는 기존 칸으로 1회 다시 읽어 정상 응답한다
  const legacySelects: string[] = [];
  const legacyClient = {
    from: (t: string) => {
      if (t === 'posts') return noticesOf([]);
      let curCols = '';
      const q = {
        select: (cols: string) => ((curCols = cols), legacySelects.push(cols), q),
        eq: () => q,
        gte: () => q,
        or: () => q,
        order: () => q,
        limit: () =>
          curCols.includes('target_grades')
            ? Promise.resolve({ data: null, error: { code: '42703', message: 'column events.target_grades does not exist' } })
            : Promise.resolve({ data: [rows[0]], error: null }),
      };
      return q;
    },
  };
  const fallbackRes = await fetchUpcomingEvents(legacyClient as never, 'songdo', now);
  assert.equal(fallbackRes?.length, 1, '미적용 DB 폴백 조회 성공');
  assert.equal(legacySelects.length, 2, '새 칸 실패 뒤 기존 칸으로 1회 재시도');
  assert.ok(!legacySelects[1].includes('target_grades'));
  assert.ok(seen.includes('from:events'));
  assert.ok(seen.includes('eq:is_visible=true') && seen.includes('eq:is_closed=false'));
  assert.ok(!seen.some((s) => /capacity|select:\*/.test(s)), '정원 · 전체 칸을 고르지 않는다');
  assert.ok(seen.includes('or:center_id.eq.songdo,center_id.is.null'));

  const failing = {
    from: () => ({
      select: () => failing.from(),
      eq: () => failing.from(),
      gte: () => failing.from(),
      or: () => failing.from(),
      order: () => failing.from(),
      limit: () => Promise.resolve({ data: null, error: { message: 'x' } }),
    }),
  };
  // 실패 · 설정 없음은 0건(빈 목록)과 나눈다 — 화면이 "불러오지 못했습니다" + 다시 불러오기(최종 점검 2부 D 2-②)
  assert.equal(await fetchUpcomingEvents(failing as never, 'songdo'), null);
  assert.equal(await fetchUpcomingEvents(null, 'songdo'), null);
  const throwing = {
    from: () => {
      throw new Error('network');
    },
  };
  assert.equal(await fetchUpcomingEvents(throwing as never, 'songdo'), null);
  assert.deepEqual(await fetchUpcomingEvents(client as never, 'bad,id'), []);
});

test('주소로 고른 일정 하나(방문자 점검 1220 나-2): 같은 거르기(공개 · 마감 아님 · 지나지 않음 · 신청 마감 전)로 id 하나만, 센터 조건 없음 · 없거나 실패 · 꼴이 틀린 id 는 null', async () => {
  const seen: string[] = [];
  const now = new Date('2026-12-01T00:00:00Z');
  const ID = 'aaaaaaaa-0000-4000-8000-000000000234';
  let rows: unknown[] = [{ id: ID, kind: 'briefing', title: '통합 설명회', event_at: '2026-12-06T05:00:00Z', center_id: null, apply_until: null, is_visible: true, is_closed: false }];
  const chain = {
    select: () => chain,
    eq: (col: string, v: unknown) => (seen.push(`eq:${col}=${String(v)}`), chain),
    gte: (col: string) => (seen.push(`gte:${col}`), chain),
    or: (expr: string) => (seen.push(`or:${expr}`), chain),
    order: () => chain,
    limit: () => Promise.resolve({ data: rows, error: null }),
  };
  const client = { from: (t: string) => (t === 'posts' ? noticesOf([]) : chain) };
  assert.equal((await fetchUpcomingEvent(client as never, ID, now))?.title, '통합 설명회');
  assert.deepEqual(seen, ['eq:is_visible=true', 'eq:is_closed=false', 'gte:event_at', `eq:id=${ID}`], '센터 조건(or) 없이 id 로');
  rows = [{ id: ID, title: '신청 마감 지남', event_at: '2026-12-06T05:00:00Z', center_id: null, apply_until: '2026-11-30T14:59:00Z', is_visible: true, is_closed: false }];
  assert.equal(await fetchUpcomingEvent(client as never, ID, now), null, '신청할 수 없는 일정');
  rows = [];
  assert.equal(await fetchUpcomingEvent(client as never, ID, now), null, '없음');
  assert.equal(await fetchUpcomingEvent(null, ID, now), null, '설정 없음');
  assert.equal(await fetchUpcomingEvent(client as never, 'x),center_id.is.null', now), null, '꼴이 틀린 id 는 묻지 않음');
});

test('설명회 고르기 칸 글자 · 고른 설명회 줄: 사이트 날짜 표기 하나(NOTATION) · 둘이 같은 일시 · 올해가 아니면 연도', () => {
  const plain = (s: string) => s.replace(/\u00a0/g, ' ').replace(/\u2060/g, '');
  const ev = { id: 'e1', title: '[가짜] 초등 학부모 설명회', event_at: '2027-01-16T05:00:00Z', ends_at: '2027-01-16T06:30:00Z', center_id: 'songdo', location: '[가짜] 세미나실' };
  const IN_2027 = '2027-01-01T00:00:00Z';
  const IN_2026 = '2026-12-15T00:00:00Z';
  assert.equal(plain(eventLabel(ev, IN_2027)), '1월 16일(토) 14:00–15:30 · [가짜] 초등 학부모 설명회');
  assert.equal(plain(eventLabel(ev, IN_2026)), '2027년 1월 16일(토) 14:00–15:30 · [가짜] 초등 학부모 설명회');
  // 종류가 있으면 맨 앞(원장님 2026-12-18): 설명회 · 간담회 · 행사
  assert.equal(plain(eventLabel({ ...ev, kind: 'briefing' }, IN_2027)), '설명회 · 1월 16일(토) 14:00–15:30 · [가짜] 초등 학부모 설명회');
  assert.equal(plain(eventLabel({ ...ev, kind: 'meeting' }, IN_2027)).split(' · ')[0], '간담회');
  assert.equal(plain(eventLabel({ ...ev, kind: 'other' }, IN_2027)).split(' · ')[0], '행사');
  // 대상: 대상 학년 범위 + 덧붙이는 말, 없으면 null. 재원생 대상이면 종류별 안내 문구
  assert.equal(eventPickText({ ...ev, target: '[가짜] 초1~초3 학부모' }, IN_2027).target, '대상: [가짜] 초1~초3 학부모');
  assert.equal(eventPickText({ ...ev, target_grades: ['초5', '초6', '중1'], target: '학부모' }, IN_2027).target, '대상: 초5~중1 학부모');
  assert.equal(eventPickText({ ...ev, kind: 'meeting', enrolled_only: true }, IN_2027).enrolled, '재원생 중심의 간담회입니다');
  assert.equal(eventPickText({ ...ev, kind: 'other', enrolled_only: true }, IN_2027).enrolled, '재원생 중심의 행사입니다');
  assert.equal(eventPickText({ ...ev, enrolled_only: false }, IN_2027).enrolled, null);
  assert.equal(eventPickText({ ...ev, target: null }, IN_2027).target, null);
  assert.equal(eventPickText({ ...ev, target: '  ' }, IN_2027).target, null);
  assert.equal(eventPickText(ev, IN_2027).target, null);
  for (const now of [IN_2026, IN_2027]) {
    const pick = eventPickText(ev, now);
    assert.equal(pick.title, '[가짜] 초등 학부모 설명회');
    assert.equal(pick.detail, `${eventLabel(ev, now).split(' · ')[0]} · [가짜] 세미나실`, '고르는 칸과 아래 줄의 일시가 같은 글자');
    assert.doesNotMatch(`${eventLabel(ev, now)} ${pick.detail}`, /오전|오후/);
  }
  assert.equal(plain(eventPickText({ ...ev, ends_at: null, location: null }, IN_2027).detail), '1월 16일(토) 14:00');
});

test('희망 시간: 빈 값("선택")은 막고, 화면 선택지 맨 앞은 빈 값이 아닌 시간이 아니다(점검 F2)', () => {
  assert.equal(validateInquiry({ ...base, preferred_time: '' }, TODAY, CENTERS).preferred_time, '희망 시간을 선택해 주세요.');
  assert.ok(!TIME_OPTIONS.includes(''), '빈 값은 시간 선택지가 아니다 — 화면이 "선택"으로 따로 둔다');
});

test('설명회 신청 거절 문구: DB 거절(5E)은 까닭을 알리고, 그 밖의 실패는 null(지금의 다시 시도 안내)', () => {
  assert.match(eventRejectText('신청이 마감된 설명회입니다.') ?? '', /신청이 마감되었습니다/);
  assert.match(eventRejectText('신청 기간이 끝난 설명회입니다.') ?? '', /신청 기간이 끝났습니다/);
  assert.match(eventRejectText('고른 센터의 설명회가 아닙니다.') ?? '', /센터를 확인/);
  assert.match(eventRejectText('신청할 수 없는 설명회입니다.') ?? '', /지금 신청할 수 없습니다/);
  assert.equal(eventRejectText('Failed to fetch'), null);
  assert.equal(eventRejectText(undefined), null);
});

test('정원이 차서 막 닫힌 일정(묶음 SX — 마지막 자리를 놓침): "방금 마감되었습니다" + 고른 센터 전화, 관리자 마감 문구와 섞이지 않는다', () => {
  const full = '정원이 차서 신청이 마감된 설명회입니다.';
  assert.equal(EVENT_FULL_DB, full, 'DB 문구(supabase/seats-export.sql)와 같은 글');
  assert.equal(eventRejectText(full, '032-831-1552'), '방금 마감되었습니다. 남은 자리는 032-831-1552로 문의해 주세요.');
  assert.equal(eventRejectText(full), '방금 마감되었습니다. 남은 자리는 센터 전화로 문의해 주세요.', '전화가 없으면 센터 전화');
  assert.equal(eventFullText('  '), '방금 마감되었습니다. 남은 자리는 센터 전화로 문의해 주세요.');
  // PostgREST 가 돌려주는 글(앞뒤 덧붙음)도 같은 안내
  assert.match(eventRejectText(`P0001: ${full}`, '031-000-0000') ?? '', /^방금 마감되었습니다\./);
  // 관리자가 [마감]한 일정은 지금 문구 그대로
  assert.doesNotMatch(eventRejectText('신청이 마감된 설명회입니다.', '032-831-1552') ?? '', /방금/);
  const sql = readFileSync(new URL('../../../../supabase/seats-export.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes(`raise exception '${full}'`), 'DB 가 이 문구로 거절한다');
});
