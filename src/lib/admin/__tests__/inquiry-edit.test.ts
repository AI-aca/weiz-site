/**
 * 예약 내용 고치기 · 관리자 직접 예약 넣기(../inquiry-edit.ts) 규칙: 누가 단추를 보는가(여러 센터 포함) · 바뀐 칸만 보내기 · 방문자 양식과 같은 검사
 * (일요일 · 정기 휴무 · 학년 · 연락처 · 종류별 칸) · 서버 결과 가르기(준비 중 · 넘길 수 있는 거절 · 권한) · 구두 안내 글 · 접수한 곳 줄.
 * 네트워크 없음(가짜 supabase). 화면 흐름은 inquiry-edit.e2e.mjs(admin-mock 단계).
 * 실행: node --test src/lib/admin/__tests__/inquiry-edit.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ADMIN_SUNDAY_TEXT,
  INQUIRY_EDIT_TEXT,
  VERBAL_CONSENT_HELP,
  canEditInquiry,
  createValues,
  editChanges,
  editInitial,
  entryText,
  adminEntryLabel,
  INQUIRY_ENTRY_COLUMNS,
  inquiryEditReady,
  isMissingFn,
  saveInquiryEdit,
  saveOutcome,
  scheduleCenter,
  validateCreate,
  validateEdit,
} from '../inquiry-edit.ts';
import { PURPOSE, RETENTION_PERIOD } from '../../privacy.ts';
import { closedText, scheduleErrors } from '../../booking-more.ts';
import fallback from '../../../data/centers.fallback.json' with { type: 'json' };
import { FAKE_HOURS_MON_CLOSED } from '../../../../verify/fake-data.mjs';

const hoursOf = (id: string) => (fallback as { id: string; hours?: string }[]).find((c) => c.id === id)?.hours ?? null;

// 2026-12-16(수) 10:00 KST
const NOW = Date.UTC(2026, 11, 16, 1, 0, 0);
const MON = '2026-12-21';
const SAT = '2026-12-19';
const SUN = '2026-12-20';

/** 가짜 자료: 일 · 월 정기휴무 센터(실제 다섯 센터는 일요일만 쉼 — 원장님 확정 2026-12-19). 월요일 휴무 장면은 이 센터로 */
const SONGDO = scheduleCenter({ name: '가짜월휴무센터', hours: FAKE_HOURS_MON_CLOSED });

// 센터 정기 휴무 요일 칸(관리자 점검 1219 D-3): 관리자 고치기 · 넣기도 방문자 양식과 같은 값(booking-more centerClosedDays)
test('관리자 예약 고치기 · 넣기도 같은 값(scheduleCenter) — 칸이 있으면 휴무 안내, 글만 있으면 지금처럼', () => {
  const monday = '2099-01-05';
  const withCol = scheduleCenter({ name: '청라센터', hours: hoursOf('cheongna'), closed_weekdays: [1] });
  assert.deepEqual(withCol?.closed, [0, 1]);
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: monday, preferred_time: '' }, withCol, Date.parse('2098-12-20T00:00:00Z')).preferred_date, closedText('청라센터', 1));
  assert.equal(scheduleErrors({ kind: 'test', preferred_date: monday, preferred_time: '' }, scheduleCenter({ name: '청라센터', hours: hoursOf('cheongna') }), Date.parse('2098-12-20T00:00:00Z')).preferred_date, undefined, '글만 있으면 청라 월요일은 받음');
  const textOnly = scheduleCenter({ name: '청라센터', hours: hoursOf('cheongna') });
  assert.deepEqual(textOnly?.closed, [0], '청라 글: 일요일만(원장님 확정 2026-12-19)');
});

test('고치기 단추: 총괄 모든 센터 · 센터 관리자는 맡은 센터(대표 + 더 맡은 센터)만', () => {
  assert.equal(canEditInquiry({ role: 'owner', center_id: null }, 'cheongna'), true);
  assert.equal(canEditInquiry({ role: 'manager', center_id: 'songdo' }, 'songdo'), true);
  assert.equal(canEditInquiry({ role: 'manager', center_id: 'songdo' }, 'baegot'), false);
  assert.equal(canEditInquiry({ role: 'manager', center_id: 'songdo', center_ids: ['songdo', 'baegot'] }, 'baegot'), true);
  assert.equal(canEditInquiry({ role: 'manager', center_id: 'songdo' }, null), false);
});

test('바뀐 칸만 보낸다: 앞뒤 빈칸 · 연락처 하이픈은 바뀐 것이 아님, 종류에 맞지 않는 칸은 보내지 않음', () => {
  const row = { kind: 'test', student_name: '김하나', school: '송도초', grade: '초4', parent_phone: '01011112222', preferred_date: MON, preferred_time: '평일 16:00–18:00', subject: 'math', method: null, event_id: null };
  const before = editInitial(row);
  assert.deepEqual(editChanges('test', before, { ...before, student_name: ' 김하나 ', parent_phone: '010-1111-2222' }), {});
  assert.deepEqual(editChanges('test', before, { ...before, student_name: '김하늘', subject: 'both', method: 'visit', event_id: 'x' }), { student_name: '김하늘', subject: 'both' });
  assert.deepEqual(editChanges('event', { ...before, event_id: 'e1' }, { ...before, event_id: 'e2', preferred_date: SAT }), { event_id: 'e2' });
});

test('고치기 검사: 일요일 · 정기 휴무일은 관리자도 못 고름, 바꾸지 않은 지난 날짜는 보지 않음', () => {
  const base = { student_name: '김하나', school: '송도초', grade: '초4', parent_phone: '01011112222', preferred_date: MON, preferred_time: '평일 16:00–18:00', subject: 'math', method: '', event_id: '' };
  // 가짜 자료 센터는 월요일 정기휴무
  let errs = validateEdit('test', base, { preferred_date: MON }, SONGDO, NOW);
  assert.match(errs.preferred_date, /가짜월휴무센터는 월요일 정기 휴무입니다/);
  errs = validateEdit('test', { ...base, preferred_date: SUN }, { preferred_date: SUN }, SONGDO, NOW);
  assert.equal(errs.preferred_date, ADMIN_SUNDAY_TEXT);
  assert.doesNotMatch(ADMIN_SUNDAY_TEXT, /온라인/);
  errs = validateEdit('test', { ...base, preferred_date: SAT, preferred_time: '평일 16:00–18:00' }, { preferred_date: SAT }, SONGDO, NOW);
  assert.match(errs.preferred_time ?? '', /고를 수 없는 시간/);
  assert.deepEqual(validateEdit('test', { ...base, preferred_date: SAT, preferred_time: '토요일 오전' }, { preferred_date: SAT, preferred_time: '토요일 오전' }, SONGDO, NOW), {});
  // 지난 예약의 이름 오타만 고침 — 날짜는 보지 않는다
  assert.deepEqual(validateEdit('test', { ...base, preferred_date: '2026-01-05', student_name: '김하늘' }, { student_name: '김하늘' }, SONGDO, NOW), {});
  // 이름 · 연락처 · 학년 · 유치부 학교
  errs = validateEdit('test', { ...base, student_name: '김', parent_phone: '0212345678', grade: '고3', school: '' }, { student_name: '김', parent_phone: '0212345678', grade: '고3', school: '' }, SONGDO, NOW);
  assert.deepEqual(Object.keys(errs).sort(), ['grade', 'parent_phone', 'school', 'student_name']);
  assert.deepEqual(validateEdit('test', { ...base, grade: '유치부(7세)', school: '' }, { grade: '유치부(7세)', school: '' }, SONGDO, NOW), {});
  assert.equal(validateEdit('event', { ...base, event_id: '' }, { event_id: '' }, SONGDO, NOW).event_id, '참석할 설명회를 골라 주세요.');
});

test('직접 넣기 검사: 방문자 양식과 같은 칸 · 구두 안내 체크 · 일요일', () => {
  const input = {
    kind: 'consult', event_id: '', center_id: 'songdo', subject: '', method: 'phone', preferred_date: SAT, preferred_time: '토요일 오후',
    student_name: '박둘', school: '', grade: '유치부(7세)', parent_phone: '010-2222-3333', privacy_agreed: true, interests: ['수학 교과', '기타'], interest_other: '영재원',
  };
  assert.deepEqual(validateCreate(input, SONGDO, ['songdo'], NOW), {});
  let errs = validateCreate({ ...input, privacy_agreed: false }, SONGDO, ['songdo'], NOW);
  assert.equal(errs.privacy_agreed, INQUIRY_EDIT_TEXT.verbalMissing);
  errs = validateCreate({ ...input, preferred_date: SUN }, SONGDO, ['songdo'], NOW);
  assert.equal(errs.preferred_date, ADMIN_SUNDAY_TEXT);
  assert.equal(errs.preferred_time, undefined, '날짜가 걸리면 시간 글은 내지 않는다(방문자 양식과 같음)');
  errs = validateCreate({ ...input, center_id: 'cheongna' }, SONGDO, ['songdo'], NOW);
  assert.equal(errs.center_id, INQUIRY_EDIT_TEXT.pickCenter, '맡지 않은 센터는 고를 수 없다');
  errs = validateCreate({ ...input, kind: 'event', event_id: '' }, SONGDO, ['songdo'], NOW);
  assert.ok(errs.event_id);
  assert.equal(errs.preferred_date, undefined, '설명회 참석은 희망 일시를 받지 않는다');
  // 연락처: 방문자 양식과 같은 규칙(010 은 11자리만 — 방문자 점검 1220 나-1)
  assert.equal(validateCreate({ ...input, parent_phone: '010-2222-333' }, SONGDO, ['songdo'], NOW).parent_phone, '휴대전화 번호를 확인해 주세요. 예: 010-1234-5678');
  assert.equal(validateCreate({ ...input, parent_phone: '011-222-3333' }, SONGDO, ['songdo'], NOW).parent_phone, undefined);
});

test('고치기 연락처: 바꾸면 방문자 양식과 같은 규칙(010 은 11자리만), 바꾸지 않은 옛 010 10자리 예약은 다른 칸을 고칠 수 있다(방문자 점검 1220 나-1)', () => {
  const base = { student_name: '김하나', school: '송도초', grade: '초4', parent_phone: '0101112222', preferred_date: MON, preferred_time: '평일 16:00–18:00', subject: 'math', method: '', event_id: '' };
  assert.deepEqual(validateEdit('test', { ...base, school: '송도중' }, { school: '송도중' }, SONGDO, NOW), {}, '연락처를 바꾸지 않음');
  assert.equal(validateEdit('test', { ...base, parent_phone: '0101112223' }, { parent_phone: '0101112223' }, SONGDO, NOW).parent_phone, '휴대전화 번호를 확인해 주세요. 예: 010-1234-5678', '010 10자리로 바꿈');
  assert.deepEqual(validateEdit('test', { ...base, parent_phone: '01011112222' }, { parent_phone: '01011112222' }, SONGDO, NOW), {}, '010 11자리로 바꿈');
});

test('넣을 값: 종류에 맞는 칸만 · 연락처 숫자만 · 관심 분야 한 줄 · 구두 안내', () => {
  const base = {
    kind: 'event', event_id: 'ev-1', center_id: 'songdo', subject: 'math', method: 'phone', preferred_date: SAT, preferred_time: '토요일 오후',
    student_name: ' 박둘 ', school: '송도초', grade: '초3', parent_phone: '010-2222-3333', privacy_agreed: true, interests: ['수학 교과'], interest_other: '',
  };
  assert.deepEqual(createValues(base), { center_id: 'songdo', kind: 'event', student_name: '박둘', school: '송도초', grade: '초3', parent_phone: '01022223333', privacy_verbal: true, event_id: 'ev-1' });
  const t = createValues({ ...base, kind: 'test' });
  assert.equal(t.subject, 'math');
  assert.equal(t.method, undefined);
  assert.equal(t.message, '관심 분야: 수학 교과');
  assert.equal(t.event_id, undefined);
});

test('서버 결과: 함수 없음 → 준비 중, 정원 · 마감 · 기간 거절 → 확인 창, 그 밖 한국어 글 그대로, 권한 · 회선', () => {
  assert.equal(isMissingFn({ code: 'PGRST202', message: 'Could not find the function public.inquiry_admin_update' }), true);
  assert.deepEqual(saveOutcome({ code: 'PGRST202', message: '' }), { kind: 'missing' });
  assert.deepEqual(saveOutcome({ code: '42501', message: '정원이 차서 신청이 마감된 설명회입니다.' }), { kind: 'override', ask: '이 설명회는 정원이 다 찼습니다.' });
  assert.equal(saveOutcome({ code: '42501', message: '신청이 마감된 설명회입니다.' }).kind, 'override');
  assert.equal(saveOutcome({ code: '42501', message: '신청 기간이 끝난 설명회입니다.' }).kind, 'override');
  assert.deepEqual(saveOutcome({ code: '42501', message: '이미 시작했거나 지난 설명회입니다.' }), { kind: 'error', message: '이미 시작했거나 지난 설명회입니다.' });
  assert.deepEqual(saveOutcome({ code: '42501', message: 'permission denied for function inquiry_admin_update' }), { kind: 'denied' });
  assert.deepEqual(saveOutcome({ message: 'TypeError: Failed to fetch' }), { kind: 'network' });
  assert.deepEqual(saveOutcome(null, { moved: true }), { kind: 'done', data: { moved: true } });
});

test('준비 확인 · 고치기 보내기: 함수 이름과 인자', async () => {
  const calls: [string, unknown][] = [];
  const fake = (reply: { data?: unknown; error?: unknown }) =>
    ({ rpc: async (fn: string, args?: unknown) => (calls.push([fn, args]), reply) }) as unknown as SupabaseClient;
  assert.equal(await inquiryEditReady(fake({ data: true, error: null })), 'ready');
  assert.equal(await inquiryEditReady(fake({ data: null, error: { code: 'PGRST202', message: 'x' } })), 'missing');
  assert.equal(await inquiryEditReady(fake({ data: false, error: null })), 'denied');
  assert.equal(await inquiryEditReady(fake({ data: null, error: { code: '500', message: 'x' } })), 'unknown');
  await saveInquiryEdit(fake({ data: { moved: false }, error: null }), 'q1', { grade: '초5' }, true);
  assert.deepEqual(calls.at(-1), ['inquiry_admin_update', { p_id: 'q1', p_values: { grade: '초5' }, p_full_ok: true }]);
});

test('구두 안내 글은 개인정보 문구(privacy.ts)의 목적 · 보관 기간을 그대로 쓴다', () => {
  assert.ok(VERBAL_CONSENT_HELP.includes(PURPOSE));
  assert.ok(VERBAL_CONSENT_HELP.includes(RETENTION_PERIOD));
});

test('접수한 곳 줄: 칸이 없는 DB 면 없음 · 관리자 입력은 넣은 사람 · 구두 안내, 방문자 예약은 양식', () => {
  assert.equal(entryText({ student_name: 'x' }), null);
  assert.deepEqual(entryText({ privacy_method: 'verbal', entered_by: 'u1', entered_by_name: '송도 관리자' }), { by: '관리자가 넣음 (송도 관리자)', consent: '전화 · 방문으로 구두 안내함' });
  assert.deepEqual(entryText({ privacy_method: 'form', entered_by: null }), { by: '방문자 예약 양식', consent: '동의함' });
});

test('예약함 설정 · 목록 엔진이 고치기 · 넣기를 잇는다(상세 창 안 묶음 · 단추 줄 맨 앞 · 접수한 곳 줄 · 상세 다시 열기)', () => {
  const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const inbox = read('screens/inbox.ts');
  assert.match(inbox, /edit: \{\n\s+ready: editReadiness,\n\s+listColumns: INQUIRY_ENTRY_COLUMNS,\n\s+block: \(row, ctx, ready, refresh\) => editBlock\(/);
  assert.match(inbox, /createButton: \(ctx, ready, opened\) => createButton\(/);
  assert.match(inbox, /\['접수한 곳', entry\.by\]/);
  assert.match(inbox, /entry\?\.consent \?\? '동의함'/);
  const sub = read('submissions.ts');
  // 단추 줄: 직접 넣기가 내려받기보다 앞
  assert.ok(sub.indexOf('if (createNode) newRow.append(createNode);') < sub.indexOf('if (ctx.isOwner) newRow.append(exportBtn);'));
  assert.match(sub, /const editNode = config\.edit && editReady \? config\.edit\.block\(row, ctx, editReady, refresh\) : null;/);
  // 상세 창 차례: 일정 줄(dl) 다음, 관리자 메모 앞
  assert.match(sub, /\n\s+editNode,\n\s+memoBlock,/);
  assert.match(sub, /const detailNotice = notice \? h\('p', \{ class: 'adm-help', role: 'status', 'data-detail-notice': '' \}, notice\) : null;/);
});

test('목록 카드 · 내려받기 파일의 "관리자가 넣음": 관리자가 넣은 예약만, 방문자 예약 · 묶음 전 DB · 찾기로 읽은 줄은 빈 글자(첫 채점 권고 7)', () => {
  assert.equal(adminEntryLabel({ privacy_method: 'verbal', entered_by: 'u1', entered_by_name: '송도 관리자' }), '관리자가 넣음 (송도 관리자)');
  assert.equal(adminEntryLabel({ privacy_method: 'verbal', entered_by: null, entered_by_name: null }), '관리자가 넣음');
  assert.equal(adminEntryLabel({ privacy_method: 'form', entered_by: null }), '');
  assert.equal(adminEntryLabel({ student_name: 'x' }), '');
});

test('넣기 단추 이름은 관리자 화면의 새로 만들기 단추 꼴(D4 "새 ○○ 넣기")', () => {
  assert.match(INQUIRY_EDIT_TEXT.create, /^새 .+ \S*(쓰기|만들기|넣기)$/);
});

test('내려받기 파일은 직원 이름 없이 "관리자가 넣음"만(PR #265 채점 권고 4), 화면 카드는 이름까지 · 찾기 카드에 더 읽는 칸', () => {
  const row = { privacy_method: 'verbal', entered_by: 'u1', entered_by_name: '송도 관리자' };
  assert.equal(adminEntryLabel(row, false), '관리자가 넣음');
  assert.equal(adminEntryLabel(row), '관리자가 넣음 (송도 관리자)');
  assert.equal(adminEntryLabel({ privacy_method: 'form', entered_by: null }, false), '');
  assert.equal(INQUIRY_ENTRY_COLUMNS, 'entered_by,entered_by_name,privacy_method');
  const inbox = readFileSync(new URL('../screens/inbox.ts', import.meta.url), 'utf8');
  assert.match(inbox, /adminEntryLabel\(r, false\)/, '내려받기 줄은 이름 없이');
  assert.doesNotMatch(inbox, /adminEntryLabel\(r\)/);
});
