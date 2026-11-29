/**
 * 예약(inquiries)·수강신청(course_applications) 제출 규칙(docs/06).
 * - 입력 정리·검증, DB 행 만들기, 스팸 1단계(허니팟·3초·1분), 제출(.insert() 만)을 담는다.
 * - Supabase 클라이언트는 호출하는 쪽이 getSupabase() 로 받아 넘긴다.
 *   이 파일은 다른 모듈을 import 하지 않아 node --test 로 바로 시험할 수 있다
 *   (src/components/forms/tests/).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

// ── 선택지 ────────────────────────────────────────────────

export type InquiryKind = 'test' | 'consult' | 'event';
export type InquirySubject = 'math' | 'science' | 'both';
export type ConsultMethod = 'visit' | 'phone';

export const KIND_OPTIONS: readonly { value: InquiryKind; label: string }[] = [
  { value: 'test', label: '진단 테스트' },
  { value: 'consult', label: '상담' },
  { value: 'event', label: '설명회 참석' },
];

export const SUBJECT_OPTIONS: readonly { value: InquirySubject; label: string }[] = [
  { value: 'math', label: '수학' },
  { value: 'science', label: '과학' },
  { value: 'both', label: '수학 · 과학 모두' },
];

export const METHOD_OPTIONS: readonly { value: ConsultMethod; label: string }[] = [
  { value: 'visit', label: '방문 상담' },
  { value: 'phone', label: '전화 상담' },
];

/** 학년(docs/06: 초4~중3, 고1). 저장 값과 화면 글자가 같다. */
export const GRADE_OPTIONS: readonly string[] = ['초4', '초5', '초6', '중1', '중2', '중3', '고1'];

/** 희망 시간(docs/06). 저장 값과 화면 글자가 같다. 센터별로 다르면 centers.hours 기반으로 확장한다. */
export const TIME_OPTIONS: readonly string[] = [
  '평일 14:00–16:00',
  '평일 16:00–18:00',
  '평일 18:00–20:00',
  '토요일 오전',
  '토요일 오후',
];

export const NAME_MIN = 2;
export const NAME_MAX = 20;
export const SCHOOL_MAX = 40;
export const MESSAGE_MAX = 500;

const KINDS = KIND_OPTIONS.map((o) => o.value);
const SUBJECTS = SUBJECT_OPTIONS.map((o) => o.value);
const METHODS = METHOD_OPTIONS.map((o) => o.value);

export function isKind(value: unknown): value is InquiryKind {
  return KINDS.includes(value as InquiryKind);
}

// ── 입력 정리 ─────────────────────────────────────────────

/** 하이픈·공백 등을 지우고 숫자만 남긴다. */
export function normalizePhone(raw: string): string {
  return raw.replace(/[^0-9]/g, '');
}

const PHONE_RE = /^01[016789][0-9]{7,8}$/;

export function isValidPhone(digits: string): boolean {
  return PHONE_RE.test(digits);
}

/** 브라우저 현지 날짜를 YYYY-MM-DD 로. */
export function localDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** YYYY-MM-DD 가 일요일인지(현지 달력 기준). 형식이 틀리면 false. */
export function isSunday(isoDate: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return false;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay() === 0;
}

function clean(value: string | undefined | null): string {
  return (value ?? '').trim();
}

function orNull(value: string): string | null {
  return value === '' ? null : value;
}

// ── 검증 ──────────────────────────────────────────────────

/** 칸 이름 → 오류 문구. 비어 있으면 통과. 칸 순서는 화면 순서와 같게 넣는다. */
export type FieldErrors = Record<string, string>;

/** 예약·수강신청 공통 칸(학생·연락처·동의). */
interface PersonInput {
  student_name: string;
  school: string;
  grade: string;
  parent_phone: string;
  privacy_agreed: boolean;
}

export interface InquiryInput extends PersonInput {
  kind: string;
  event_id: string;
  center_id: string;
  subject: string;
  method: string;
  preferred_date: string;
  preferred_time: string;
  message: string;
}

export interface ApplicationInput extends PersonInput {
  course_id: string;
  memo: string;
}

function checkPerson(input: PersonInput, errors: FieldErrors): void {
  const name = clean(input.student_name);
  if (name === '') errors.student_name = '학생 이름을 입력해 주세요.';
  else if (name.length < NAME_MIN || name.length > NAME_MAX)
    errors.student_name = `학생 이름은 ${NAME_MIN}~${NAME_MAX}자로 입력해 주세요.`;

  const school = clean(input.school);
  if (school === '') errors.school = '학교 이름을 입력해 주세요.';
  else if (school.length > SCHOOL_MAX) errors.school = `학교 이름은 ${SCHOOL_MAX}자 이내로 입력해 주세요.`;

  if (!GRADE_OPTIONS.includes(clean(input.grade))) errors.grade = '학년을 선택해 주세요.';

  const phone = normalizePhone(input.parent_phone);
  if (phone === '') errors.parent_phone = '학부모 연락처를 입력해 주세요.';
  else if (!isValidPhone(phone)) errors.parent_phone = '휴대전화 번호를 확인해 주세요. 예: 010-1234-5678';
}

/**
 * 예약 양식 검증(docs/06 A).
 * 설명회 참석(kind=event)은 설명회 일시가 정해져 있으므로 희망 날짜·시간을 받지 않는다.
 */
export function validateInquiry(input: InquiryInput, today: string, centerIds: readonly string[]): FieldErrors {
  const errors: FieldErrors = {};
  const kind = clean(input.kind);
  if (!isKind(kind)) errors.kind = '예약 종류를 선택해 주세요.';
  if (kind === 'event' && clean(input.event_id) === '') errors.event_id = '참석할 설명회를 선택해 주세요.';
  if (!centerIds.includes(clean(input.center_id))) errors.center_id = '센터를 선택해 주세요.';
  if (!SUBJECTS.includes(clean(input.subject) as InquirySubject)) errors.subject = '과목을 선택해 주세요.';
  if (kind === 'consult' && !METHODS.includes(clean(input.method) as ConsultMethod))
    errors.method = '상담 방식을 선택해 주세요.';

  checkPerson(input, errors);

  if (kind !== 'event') {
    const date = clean(input.preferred_date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.preferred_date = '희망 날짜를 선택해 주세요.';
    else if (date < today) errors.preferred_date = '오늘 이후 날짜를 선택해 주세요.';
    if (!TIME_OPTIONS.includes(clean(input.preferred_time))) errors.preferred_time = '희망 시간을 선택해 주세요.';
  }

  if (clean(input.message).length > MESSAGE_MAX) errors.message = `${MESSAGE_MAX}자 이내로 입력해 주세요.`;
  if (!input.privacy_agreed) errors.privacy_agreed = '개인정보 수집·이용에 동의해 주세요.';
  return errors;
}

/** 수강신청서 검증(docs/06 B). */
export function validateApplication(input: ApplicationInput): FieldErrors {
  const errors: FieldErrors = {};
  checkPerson(input, errors);
  if (clean(input.memo).length > MESSAGE_MAX) errors.memo = `${MESSAGE_MAX}자 이내로 입력해 주세요.`;
  if (!input.privacy_agreed) errors.privacy_agreed = '개인정보 수집·이용에 동의해 주세요.';
  return errors;
}

// ── DB 행 ─────────────────────────────────────────────────

/** inquiries insert 행. status·admin_memo 는 넣지 않는다(DB 기본값 new, RLS 가 강제). */
export interface InquiryRow {
  center_id: string;
  kind: InquiryKind;
  event_id: string | null;
  subject: InquirySubject;
  method: ConsultMethod | null;
  preferred_date: string | null;
  preferred_time: string | null;
  student_name: string;
  school: string;
  grade: string;
  parent_phone: string;
  message: string | null;
  privacy_agreed: true;
}

export interface ApplicationRow {
  course_id: string;
  student_name: string;
  school: string;
  grade: string;
  parent_phone: string;
  memo: string | null;
  privacy_agreed: true;
}

/** 검증을 통과한 입력으로 행을 만든다. 종류에 맞지 않는 칸은 null 로 비운다. */
export function toInquiryRow(input: InquiryInput): InquiryRow {
  const kind = clean(input.kind) as InquiryKind;
  return {
    center_id: clean(input.center_id),
    kind,
    event_id: kind === 'event' ? clean(input.event_id) : null,
    subject: clean(input.subject) as InquirySubject,
    method: kind === 'consult' ? (clean(input.method) as ConsultMethod) : null,
    preferred_date: kind === 'event' ? null : clean(input.preferred_date),
    preferred_time: kind === 'event' ? null : clean(input.preferred_time),
    student_name: clean(input.student_name),
    school: clean(input.school),
    grade: clean(input.grade),
    parent_phone: normalizePhone(input.parent_phone),
    message: orNull(clean(input.message)),
    privacy_agreed: true,
  };
}

export function toApplicationRow(input: ApplicationInput): ApplicationRow {
  return {
    course_id: clean(input.course_id),
    student_name: clean(input.student_name),
    school: clean(input.school),
    grade: clean(input.grade),
    parent_phone: normalizePhone(input.parent_phone),
    memo: orNull(clean(input.memo)),
    privacy_agreed: true,
  };
}

// ── 스팸 1단계 ────────────────────────────────────────────

export const MIN_FILL_MS = 3_000;
export const RESUBMIT_MS = 60_000;
export const LAST_SUBMIT_KEY = 'weiz.booking.lastSubmit';

/**
 * - honeypot: 숨은 website 칸이 채워짐 → 보내지 않고 성공 화면만 보여 준다(봇에게 차단 사실을 알리지 않음).
 * - too-fast: 페이지 진입 후 3초 안에 제출.
 * - repeat: 같은 브라우저에서 1분 안에 다시 제출.
 */
export type SpamVerdict = 'ok' | 'honeypot' | 'too-fast' | 'repeat';

export function spamCheck(args: {
  honeypot: string;
  loadedAt: number;
  now: number;
  lastSubmitAt: number | null;
}): SpamVerdict {
  if (args.honeypot.trim() !== '') return 'honeypot';
  if (args.now - args.loadedAt < MIN_FILL_MS) return 'too-fast';
  if (args.lastSubmitAt !== null && args.now - args.lastSubmitAt >= 0 && args.now - args.lastSubmitAt < RESUBMIT_MS)
    return 'repeat';
  return 'ok';
}

/** 저장소 접근이 막힌 브라우저(사생활 보호 모드 등)에서는 null/무시. */
export function readLastSubmit(storage: Pick<Storage, 'getItem'> | null): number | null {
  try {
    const raw = storage?.getItem(LAST_SUBMIT_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function writeLastSubmit(storage: Pick<Storage, 'setItem'> | null, now: number): void {
  try {
    storage?.setItem(LAST_SUBMIT_KEY, String(now));
  } catch {
    // 저장 실패는 무시한다(1분 차단만 빠진다).
  }
}

// ── 제출 · 조회 ───────────────────────────────────────────

type Client = Pick<SupabaseClient, 'from'>;

export interface SubmitResult {
  ok: boolean;
  /** 실패 원인(콘솔·시험용). 화면에는 정해진 안내 문구만 보여 준다. */
  error?: string;
}

/** 예약 제출. anon 은 조회 권한이 없으므로 .select() 를 붙이지 않는다(docs/07). */
export async function submitInquiry(client: Client | null, row: InquiryRow): Promise<SubmitResult> {
  if (!client) return { ok: false, error: 'Supabase 설정 없음' };
  try {
    const { error } = await client.from('inquiries').insert(row);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 수강신청 제출. 마감·비노출 강좌는 RLS 가 거부한다. */
export async function submitApplication(client: Client | null, row: ApplicationRow): Promise<SubmitResult> {
  if (!client) return { ok: false, error: 'Supabase 설정 없음' };
  try {
    const { error } = await client.from('course_applications').insert(row);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export interface UpcomingEvent {
  id: string;
  title: string;
  event_at: string;
  center_id: string | null;
}

/**
 * 다가오는 설명회: 선택한 센터 것 + 통합(center_id null). 노출 여부는 RLS 가 거른다.
 * 설정이 없거나 조회에 실패하면 빈 목록(화면은 "예정된 설명회가 없습니다").
 */
export async function fetchUpcomingEvents(
  client: Client | null,
  centerId: string,
  now: Date = new Date(),
): Promise<UpcomingEvent[]> {
  if (!client || !/^[a-z]+$/.test(centerId)) return [];
  try {
    const { data, error } = await client
      .from('events')
      .select('id,title,event_at,center_id')
      .gte('event_at', now.toISOString())
      .or(`center_id.eq.${centerId},center_id.is.null`)
      .order('event_at')
      .limit(20);
    if (error || !Array.isArray(data)) return [];
    return data as UpcomingEvent[];
  } catch {
    return [];
  }
}

/** 설명회 선택지 글자: "12월 6일(토) 14:00 · 제목" (한국 시간). */
export function eventLabel(event: Pick<UpcomingEvent, 'title' | 'event_at'>): string {
  const when = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'long',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(event.event_at));
  return `${when} · ${event.title}`;
}

/** 화면에 보일 전화 링크. 숫자·+ 만 남긴다. */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^0-9+]/g, '')}`;
}
