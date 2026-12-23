/**
 * 예약(inquiries) 제출 규칙(docs/06). 수강신청은 쓰지 않는다(원장님 결정 2026-11-30: 진단 후 운영실이 반 배정).
 * - 입력 정리·검증, DB 행 만들기, 스팸 1단계(허니팟·3초·1분), 제출(.insert() 만)을 담는다.
 * - Supabase 클라이언트는 호출하는 쪽이 getSupabase() 로 받아 넘긴다.
 *   이 파일은 ./phone.ts · ./post-event.ts(설명회 신청 가능 판정, 다른 모듈을 import 하지 않음) · ./josa.ts(조사, import 없음) 말고 다른 모듈을 import 하지 않아 node --test 로 바로 시험할 수 있다
 *   (src/components/forms/tests/).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { euroRo } from './josa.ts';
import { phoneTelHref } from './phone.ts';
import {
  canApply,
  ENROLLED_BADGE,
  enrolledNoticeText,
  EVENT_KIND_LABEL,
  EVENT_PUBLIC_COLUMNS,
  EVENT_PUBLIC_COLUMNS_LEGACY,
  EVENTS_LIST_LABEL,
  eventTargetText,
  eventWhenText,
  gradeMismatchNotice,
  isMissingEventTargetColumn,
  toPostEvent,
  type EventKind,
  type EventTargetGrade,
} from './post-event.ts';

export { ENROLLED_BADGE, enrolledNoticeText, eventTargetText, gradeMismatchNotice };

// ── 선택지 ────────────────────────────────────────────────

export type InquiryKind = 'test' | 'consult' | 'event';
export type InquirySubject = 'math' | 'science' | 'both';
export type ConsultMethod = 'visit' | 'phone';

/**
 * 예약 종류 event 로 받는 일정의 묶음 이름 — 행사도 여기서 예약한다는 것이 보이게(원장님 결정 2026-12-18, 예전 "설명회·간담회").
 * 예약 종류 · 고르기 칸 · 안내 · 오류가 이 이름을 쓴다. 저장 값(kind=event)은 그대로.
 */
export const EVENT_GROUP = '설명회·간담회·행사';
/** 일정 고르기 칸 이름 — 방문자 예약 양식 · 관리자 [새 예약 직접 넣기] · [예약 내용 고치기]가 같은 이름(화면 통일 점검 1219 가5) */
export const EVENT_PICK_LABEL = `${EVENT_GROUP} 선택`;

export const KIND_OPTIONS: readonly { value: InquiryKind; label: string }[] = [
  { value: 'test', label: '진단 테스트' },
  { value: 'consult', label: '상담' },
  { value: 'event', label: `${EVENT_GROUP} 참석` }, // 원장님 결정 2026-12-07 · 2026-12-18(행사 더함)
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

/** 유치부(7세) — 고르면 학교 칸은 꼭 적지 않아도 된다(칸 이름은 "유치원 (선택)", lib/booking-more.ts syncSchool). 원장님 2026-12-18 */
export const KINDER_GRADE = '유치부(7세)';

/**
 * 학년(docs/06: 유치부(7세) · 초1~고1). 저장 값과 화면 글자가 같다.
 * 원장님 결정 2026-12-18 "우리 센터들은 초1부터 고1까지 폭넓게 선택할 수 있어야 해요"(예전 초4~고1), 같은 날 맨 앞에 유치부(7세).
 * 설명회 대상 학년(post-event.ts EVENT_TARGET_GRADES, 초1~고3)과는 따로다 — 유치부는 대상 학년이 정해진 설명회에서 알림만 뜨고 예약은 된다.
 */
export const GRADE_OPTIONS: readonly string[] = [KINDER_GRADE, '초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1'];

/**
 * 희망 시간(docs/06). 저장 값과 화면 글자가 같다. 센터별로 다르면 centers.hours 기반으로 확장한다.
 * 고른 날짜의 요일(평일 · 토요일) · 오늘 지난 시간과 맞추기, 센터 쉬는 요일은 lib/booking-more.ts(운영 점검 Item 166).
 * 일요일 시간은 아직 없다(청라센터 일요일 운영 — 원장님 답을 기다림): 일요일을 고르면 "고를 수 있는 희망 시간이 없습니다" 안내.
 */
export const TIME_OPTIONS: readonly string[] = [
  '평일 14:00–16:00',
  '평일 16:00–18:00',
  '평일 18:00–20:00',
  '토요일 오전',
  '토요일 오후',
];

/**
 * 관심 분야(원장님 결정 2026-12-14: "궁금한 점" 글 칸을 고르는 단추로). 여러 개 · 안 골라도 된다.
 * 저장은 새 DB 칸 없이 inquiries.message 한 줄: "관심 분야: 수학 교과, 과학 사고력 / 기타: (쓴 글)".
 * 기타를 고르고 글을 쓰면 "기타: …" 로, 글 없이 고르면 목록에 "기타" 로 담는다. 고른 것이 없으면 null.
 */
export const INTEREST_OPTIONS: readonly string[] = ['수학 교과', '수학 사고력', '과학 교과', '과학 사고력', '고입 준비', '영재교육원 준비'];
export const INTEREST_OTHER = '기타';
export const INTEREST_OTHER_MAX = 100;
/** 기타 글 칸의 이름(낭독기 이름표 · 보이는 안내 placeholder 가 같은 글) */
export const INTEREST_OTHER_LABEL = `기타 관심 분야(${INTEREST_OTHER_MAX}자 이내)`;

/**
 * 예약 제목 — 한 곳에서 꺼내 쓴다.
 * BOOKING_HEADING: 글 속 예약 창(posts/reserve.ts)의 종류별 제목. 세 예약 화면(ReserveSection)도 설명회 참석이면 이 event 제목을 쓴다.
 * RESERVE_TITLE: 세 예약 화면의 진단 테스트 · 상담 제목(/reserve/ 의 탭 제목 앞부분도 같음).
 */
export const BOOKING_HEADING: Readonly<Record<InquiryKind, string>> = { event: '참석 예약', test: '진단 테스트 예약', consult: '상담 예약' };
export const RESERVE_TITLE = '진단 테스트 · 상담 예약';

/** 세 예약 화면의 제목: 설명회 참석이면 "참석 예약", 그 밖은 RESERVE_TITLE */
export function reserveTitle(kind: string): string {
  return kind === 'event' ? BOOKING_HEADING.event : RESERVE_TITLE;
}
const INTEREST_HEAD = '관심 분야: ';
const OTHER_HEAD = `${INTEREST_OTHER}: `;

/** 고른 단추(기타 포함)와 기타 글 → message 한 줄. 모르는 값은 버리고 선택지 순서로 둔다. */
export function formatInterest(picks: readonly string[], other: string): string | null {
  const otherOn = picks.includes(INTEREST_OTHER);
  const text = otherOn ? clean(other).replace(/\s+/g, ' ') : '';
  const names = INTEREST_OPTIONS.filter((o) => picks.includes(o));
  if (otherOn && text === '') names.push(INTEREST_OTHER);
  const parts = [names.length ? `${INTEREST_HEAD}${names.join(', ')}` : '', text ? `${OTHER_HEAD}${text}` : ''].filter(Boolean);
  return parts.length ? parts.join(' / ') : null;
}

/**
 * message → 고른 분야 · 기타 글. formatInterest 가 만든 꼴이 아니면(예전 "궁금한 점" 글 등) null — 부르는 쪽은 글 그대로 보인다.
 * picks 에는 기타를 고른 경우 "기타" 가 들어 있다.
 */
export function parseInterest(message: string | null | undefined): { picks: string[]; other: string } | null {
  const s = clean(message);
  if (s === '') return null;
  let rest = s;
  let picks: string[] = [];
  if (rest.startsWith(INTEREST_HEAD)) {
    const cut = rest.indexOf(` / ${OTHER_HEAD}`);
    const list = (cut === -1 ? rest : rest.slice(0, cut)).slice(INTEREST_HEAD.length).split(', ');
    if (!list.every((n) => INTEREST_OPTIONS.includes(n) || n === INTEREST_OTHER)) return null;
    picks = list;
    rest = cut === -1 ? '' : rest.slice(cut + 3);
  }
  let other = '';
  if (rest !== '') {
    if (!rest.startsWith(OTHER_HEAD)) return null;
    other = rest.slice(OTHER_HEAD.length);
    if (other === '' || other.length > INTEREST_OTHER_MAX) return null;
    if (!picks.includes(INTEREST_OTHER)) picks.push(INTEREST_OTHER);
  }
  return picks.length ? { picks, other } : null;
}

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

/**
 * 휴대전화 번호(숫자만): 010 은 11자리만(지금 010 번호는 11자리뿐 — 한 자리 빠진 오타를 잡는다, 방문자 점검 1220 나-1),
 * 011 · 016~019 는 10~11자리. 방문자 양식 · 관리자 직접 넣기 · 고치기가 이 함수 하나를 쓴다.
 * DB 검사(inquiry_admin_check · 표 제약)는 그대로 10~11자리를 받는다 — 이 규칙이 더 좁으므로 어긋나지 않는다.
 */
const PHONE_RE = /^(?:010[0-9]{8}|01[16789][0-9]{7,8})$/;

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

/**
 * 한국 시간(UTC+9 고정, 서머타임 없음) 오늘을 YYYY-MM-DD 로 — 예약 날짜 최솟값 · 지난 날짜 검사에 쓴다.
 * 기기 시간대가 한국과 달라도(뉴질랜드 · 미국) 자정 무렵 한국 오늘을 지난 날짜로 보지 않는다(독립 채점 #254 권고 2).
 */
export function kstToday(now: number = Date.now()): string {
  return new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
}

function clean(value: string | undefined | null): string {
  return (value ?? '').trim();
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
  /** 관심 분야 단추에서 고른 값(기타 포함, INTEREST_OPTIONS · INTEREST_OTHER) */
  interests: readonly string[];
  /** 기타를 골랐을 때의 한 줄 글(기타를 안 고르면 무시) */
  interest_other: string;
}

function checkPerson(input: PersonInput, errors: FieldErrors): void {
  const name = clean(input.student_name);
  if (name === '') errors.student_name = '학생 이름을 입력해 주세요.';
  else if (name.length < NAME_MIN || name.length > NAME_MAX)
    errors.student_name = `학생 이름은 ${NAME_MIN}~${NAME_MAX}자로 입력해 주세요.`;

  const school = clean(input.school);
  if (school === '') {
    if (clean(input.grade) !== KINDER_GRADE) errors.school = '학교 이름을 입력해 주세요.';
  }
  else if (school.length > SCHOOL_MAX) errors.school = `학교 이름은 ${SCHOOL_MAX}자 이내로 입력해 주세요.`;

  if (!GRADE_OPTIONS.includes(clean(input.grade))) errors.grade = '학년을 선택해 주세요.';

  const phone = normalizePhone(input.parent_phone);
  if (phone === '') errors.parent_phone = '학부모 연락처를 입력해 주세요.';
  else if (!isValidPhone(phone)) errors.parent_phone = '휴대전화 번호를 확인해 주세요. 예: 010-1234-5678';
}

/**
 * 예약 양식 검증(docs/06 A).
 * 설명회 참석(kind=event)은 설명회 일시가 정해져 있으므로 희망 날짜·시간을 받지 않는다.
 * 관심 분야(예전 궁금한 점)도 설명회 참석에는 받지 않는다(원장님 결정 2026-12-14, 칸이 숨으므로 검사도 하지 않음).
 * 과목은 진단 테스트만 필수. 상담(원장님 결정 2026-12-14) · 설명회 참석(행사가 주제를 정한다, live-ui-audit U2)은 받지 않는다.
 */
export function validateInquiry(input: InquiryInput, today: string, centerIds: readonly string[]): FieldErrors {
  const errors: FieldErrors = {};
  const kind = clean(input.kind);
  if (!isKind(kind)) errors.kind = '예약 종류를 선택해 주세요.';
  if (kind === 'event' && clean(input.event_id) === '') errors.event_id = `참석할 ${EVENT_GROUP}를 선택해 주세요.`;
  if (!centerIds.includes(clean(input.center_id))) errors.center_id = '센터를 선택해 주세요.';
  if (kind === 'test' && !SUBJECTS.includes(clean(input.subject) as InquirySubject)) errors.subject = '과목을 선택해 주세요.';
  if (kind === 'consult' && !METHODS.includes(clean(input.method) as ConsultMethod))
    errors.method = '상담 방식을 선택해 주세요.';

  checkPerson(input, errors);

  if (kind !== 'event') {
    const date = clean(input.preferred_date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.preferred_date = '희망 날짜를 선택해 주세요.';
    else if (date < today) errors.preferred_date = '오늘 이후 날짜를 선택해 주세요.';
    if (!TIME_OPTIONS.includes(clean(input.preferred_time))) errors.preferred_time = '희망 시간을 선택해 주세요.';
  }

  if (kind !== 'event') {
    if (!input.interests.every((p) => INTEREST_OPTIONS.includes(p) || p === INTEREST_OTHER)) errors.interests = '관심 분야를 다시 골라 주세요.';
    if (input.interests.includes(INTEREST_OTHER) && clean(input.interest_other).length > INTEREST_OTHER_MAX)
      errors.interest_other = `${INTEREST_OTHER_MAX}자 이내로 입력해 주세요.`;
    else if ((formatInterest(input.interests, input.interest_other) ?? '').length > MESSAGE_MAX) errors.interest_other = `${MESSAGE_MAX}자 이내로 입력해 주세요.`;
  }
  if (!input.privacy_agreed) errors.privacy_agreed = '개인정보 수집·이용에 동의해 주세요.';
  return errors;
}

// ── DB 행 ─────────────────────────────────────────────────

/** inquiries insert 행. status·admin_memo 는 넣지 않는다(DB 기본값 new, RLS 가 강제). */
export interface InquiryRow {
  center_id: string;
  kind: InquiryKind;
  event_id: string | null;
  subject: InquirySubject | null;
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

/** 검증을 통과한 입력으로 행을 만든다. 종류에 맞지 않는 칸은 null 로 비운다. */
export function toInquiryRow(input: InquiryInput): InquiryRow {
  const kind = clean(input.kind) as InquiryKind;
  return {
    center_id: clean(input.center_id),
    kind,
    event_id: kind === 'event' ? clean(input.event_id) : null,
    subject: kind === 'test' ? (clean(input.subject) as InquirySubject) : null,
    method: kind === 'consult' ? (clean(input.method) as ConsultMethod) : null,
    preferred_date: kind === 'event' ? null : clean(input.preferred_date),
    preferred_time: kind === 'event' ? null : clean(input.preferred_time),
    student_name: clean(input.student_name),
    school: clean(input.school),
    grade: clean(input.grade),
    parent_phone: normalizePhone(input.parent_phone),
    message: kind === 'event' ? null : formatInterest(input.interests, input.interest_other),
    privacy_agreed: true,
  };
}

// ── 스팸 1단계 ────────────────────────────────────────────

export const MIN_FILL_MS = 3_000;
export const RESUBMIT_MS = 60_000;

/**
 * - honeypot: 숨은 website 칸이 채워짐 → 보내지 않고 성공 화면만 보여 준다(봇에게 차단 사실을 알리지 않음).
 * - too-fast: 페이지 진입 후 3초 안에 제출.
 * - repeat: 1분 안에 같은 예약을 다시 제출(lastSubmitAt — 견주기는 lib/booking-more repeatBlock, 방문자 점검 1220 가-1).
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

// ── 제출 · 조회 ───────────────────────────────────────────

type Client = Pick<SupabaseClient, 'from'>;

export interface SubmitResult {
  ok: boolean;
  /** 실패 원인(콘솔·시험용). 화면에는 정해진 안내 문구만 보여 준다. */
  error?: string;
  /** 요청은 나갔는데 서버의 답을 받지 못함(끊김 · 시간 제한 · 중간 서버 오류) — 접수됐을 수도 있다. "보내지 않았다"고 말하지 않는다. */
  unknown?: true;
}

/** 답이 예약 서버(DB)에서 온 것이 아닌 상태 번호: 0 = 답 없음(postgrest-js 가 끊김을 이렇게 돌려준다), 408 · 502 · 504 · 520~524 = 중간 서버가 답을 못 받음 */
const noAnswer = (status: number | undefined): boolean =>
  status !== undefined && (status === 0 || status === 408 || status === 502 || status === 504 || (status >= 520 && status <= 524));

/** 보내는 데 쓰는 파일을 받는 동안의 말 — 접수됐다고 읽히지 않게 */
export const LOAD_WAIT = '예약을 보낼 준비를 하고 있습니다. 잠시만 기다려 주세요.';
/** 이보다 오래 못 받으면 보내지 않고 센터 전화를 안내한다(늦게 받아져도 보내지 않음) */
export const LOAD_MAX_MS = 20_000;

/**
 * [예약하기]를 누른 뒤 보내는 데 쓰는 파일을 받는다 — 다섯 예약 화면이 같이 쓴다(PR 341 채점 8절).
 * 받는 중이면 기다리라고 알리고, 못 받음 · 너무 늦음 · 기다리다 쪽을 떠남이면 "예약을 보내지 못했습니다" + 센터 전화(BookingForm 의
 * [data-submit-unsent])를 보이고 null — 부르는 쪽은 보내지 않는다.
 */
export async function loadToSend<T>(form: HTMLFormElement, load: () => Promise<T | null>): Promise<T | null> {
  const part = (name: string) => form.querySelector<HTMLElement>(`[data-${name}]`);
  const notice = part('form-notice');
  const say = (text: string) => {
    if (!notice) return;
    notice.textContent = text;
    notice.hidden = !text;
  };
  // 보통은 곧 받아지므로 0.4초가 지나야 알린다(깜빡임 없음)
  const slow = setTimeout(say, 400, LOAD_WAIT);
  let late: ReturnType<typeof setTimeout> | undefined;
  const got = await Promise.race([
    load().catch(() => null),
    new Promise<null>((stop) => {
      late = setTimeout(stop, LOAD_MAX_MS, null);
      addEventListener('pagehide', () => stop(null), { once: true });
    }),
  ]);
  clearTimeout(slow);
  clearTimeout(late);
  say('');
  if (got) return got;
  for (const name of ['submit-reason', 'submit-generic', 'submit-unsent', 'submit-error']) {
    const el = part(name);
    if (el) el.hidden = name === 'submit-reason' || name === 'submit-generic';
  }
  part('submit-error')?.scrollIntoView({ block: 'center' });
  return null;
}

/** 예약 제출. anon 은 조회 권한이 없으므로 .select() 를 붙이지 않는다(docs/07). */
export async function submitInquiry(client: Client | null, row: InquiryRow): Promise<SubmitResult> {
  if (!client) return { ok: false, error: 'Supabase 설정 없음' };
  // 브라우저가 끊긴 줄 이미 알면 보내지 않는다 — 나가지 않은 것이 확실하므로 '모름'이 아니라 실패다
  if (globalThis.navigator?.onLine === false) return { ok: false, error: '인터넷 연결 없음' };
  try {
    const { error, status } = await client.from('inquiries').insert(row);
    if (!error) return { ok: true };
    return noAnswer(status) ? { ok: false, error: error.message, unknown: true } : { ok: false, error: error.message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), unknown: true };
  }
}

/**
 * 설명회 신청을 DB 가 거절했을 때(supabase/event-notice.sql 묶음 5E inquiries_event_guard, docs/06 "설명회 신청 조건")
 * 방문자에게 보일 문구. 거절 문구가 아니면 null(지금의 "잠시 후 다시 시도" 안내).
 */
export const EVENT_REJECT_TEXT: readonly { db: string; text: string }[] = [
  { db: '신청이 마감된 설명회입니다.', text: '고른 설명회·간담회·행사는 신청이 마감되었습니다. 목록을 새로 불러왔으니 다른 일정을 고르시거나 진단 테스트 · 상담으로 예약해 주세요.' },
  { db: '신청 기간이 끝난 설명회입니다.', text: '고른 설명회·간담회·행사는 신청 기간이 끝났습니다. 목록을 새로 불러왔으니 다른 일정을 골라 주세요.' },
  { db: '고른 센터의 설명회가 아닙니다.', text: '고른 설명회·간담회·행사는 이 센터의 일정이 아닙니다. 센터를 확인하고 일정을 다시 골라 주세요.' },
  { db: '신청할 수 없는 설명회입니다.', text: '고른 설명회·간담회·행사는 지금 신청할 수 없습니다. 목록을 새로 불러왔으니 다른 일정을 골라 주세요.' },
];

/**
 * 정원이 차서 닫힌 일정에 늦게 낸 신청(마지막 자리를 놓침 — supabase/seats-export.sql 묶음 SX 의 inquiries_event_guard).
 * 묶음이 없는 DB 는 이 문구를 보내지 않는다(관리자가 [마감]한 일정은 위 '신청이 마감된 설명회입니다.' 그대로).
 */
export const EVENT_FULL_DB = '정원이 차서 신청이 마감된 설명회입니다.';

/** 마지막 자리를 놓친 사람에게(네 예약 화면 같은 글 — 통합 메인 · 센터 메인 · /reserve/ · 글 안 예약 창): "방금 마감" + 센터 전화 */
export function eventFullText(phoneText: string): string {
  const phone = phoneText.trim() || '센터 전화';
  return `방금 마감되었습니다. 남은 자리는 ${phone}${euroRo(phone)} 문의해 주세요.`;
}

/**
 * 글 안 예약 창(posts/reserve.ts)의 설명회 거절 안내: 까닭(첫 문장)은 예약 화면(eventRejectText)과 같은 말, 끝말만 창에 맞게 —
 * 창 안에서는 일정을 다시 고를 수 없어 "목록을 새로 불러왔으니" 대신 일정 목록으로 안내한다. 정원이 차서 막 닫힘은 같은 "방금 마감" + 센터 전화.
 * 끝말이 목록 이야기가 아닌 거절("다른 센터" — 센터를 확인하고 다시 고르기, 창도 통합 설명회는 센터를 고른다)은 예약 화면 글 그대로(채점 #272 W6).
 * 거절 문구가 아니면 null(지금의 "잠시 후 다시 시도" 안내). 네 예약 곳 대조: polish-10 보고.
 * 끝말이 가리키는 곳은 화면에 있는 이름 그대로 "설명회·간담회·행사 일정 보기 →"이고, 창은 이 글자를 실제 링크(/events/, 센터가 정해져 있으면 ?center=)로 그린다
 * (화면 통일 점검 1219 가3 — 화면에 없는 이름 "설명회 목록"을 쓰지 않는다).
 */
export const POST_REJECT_LINK_TEXT = `${EVENTS_LIST_LABEL} →`;
export const POST_REJECT_TAIL = `다른 일정은 ${POST_REJECT_LINK_TEXT}에서 확인해 주세요.`;
export function eventRejectInPost(error: string | undefined, phoneText = '센터 전화'): string | null {
  if (!error) return null;
  if (error.includes(EVENT_FULL_DB)) return eventFullText(phoneText);
  const text = EVENT_REJECT_TEXT.find((r) => error.includes(r.db))?.text;
  if (!text) return null;
  if (!text.includes('목록을 새로 불러왔으니')) return text;
  const end = text.indexOf('. ');
  return `${end >= 0 ? text.slice(0, end + 1) : text} ${POST_REJECT_TAIL}`;
}

/** 거절 문구 → 방문자 안내. phoneText: 고른 센터 전화 글(정원이 차서 닫힘 안내에 넣는다 — 없으면 "센터 전화") */
export function eventRejectText(error: string | undefined, phoneText = '센터 전화'): string | null {
  if (!error) return null;
  // 정원 문구가 '신청이 마감된 설명회입니다.'를 품고 있어 먼저 본다
  if (error.includes(EVENT_FULL_DB)) return eventFullText(phoneText);
  return EVENT_REJECT_TEXT.find((r) => error.includes(r.db))?.text ?? null;
}

export interface UpcomingEvent {
  id: string;
  title: string;
  event_at: string;
  center_id: string | null;
  /** 끝 시각 · 장소(고른 설명회 줄에 보인다, 없을 수 있음) */
  ends_at?: string | null;
  location?: string | null;
  /** 종류(설명회 · 간담회 · 행사 — 고르기 칸의 일정마다 앞에 보인다, 원장님 2026-12-18) · 대상(있으면 고른 일정 줄에 "대상: …") */
  kind?: EventKind;
  target?: string | null;
  /** 대상 학년(초1~고3 가운데 여러 개, 비면 제한 없음) */
  target_grades?: EventTargetGrade[];
  /** 재원생 대상 여부(기본 false) */
  enrolled_only?: boolean;
}

/**
 * 신청할 수 있는 설명회·간담회·행사: 선택한 센터 것 + 통합(center_id null) 가운데 공개 · 마감 아님 · 신청 마감 전(post-event.ts canApply).
 * 정원(capacity)은 읽지 않는다. 걸러도 목록을 띄운 뒤 마감될 수 있어 DB 가 한 번 더 막는다(eventRejectText).
 * 설정이 없거나(client null) 조회에 실패하면 null — 화면은 0건(종류 바꾸기 단추 안내)과 나눠
 * "불러오지 못했습니다" + 다시 불러오기를 보인다(최종 점검 2부 D 2-②, 2026-12-16). 센터 id 꼴이 틀리면 빈 목록.
 * 새 칸(target_grades · enrolled_only)이 아직 없는 운영 DB 에서는 기존 칸 목록으로 1회 다시 읽어 깨지지 않게 한다.
 */
export async function fetchUpcomingEvents(
  client: Client | null,
  centerId: string,
  now: Date = new Date(),
): Promise<UpcomingEvent[] | null> {
  if (!/^[a-z]+$/.test(centerId)) return [];
  return upcomingEvents(client, { centerId }, now);
}

/**
 * 주소(event=)로 고른 일정 하나 — 센터를 고르기 전에도 제목 · 일시를 보이려고(방문자 점검 1220 나-2). 거르기는 fetchUpcomingEvents 와 같다
 * (공개 · 마감 아님 · 신청 마감 전). 없거나 신청할 수 없으면 null, 조회 실패도 null(화면은 지금의 "센터를 고르면 …" 안내 그대로).
 */
export async function fetchUpcomingEvent(client: Client | null, id: string, now: Date = new Date()): Promise<UpcomingEvent | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await upcomingEvents(client, { id }, now))?.[0] ?? null;
}

async function upcomingEvents(client: Client | null, by: { centerId: string } | { id: string }, now: Date): Promise<UpcomingEvent[] | null> {
  if (!client) return null;
  try {
    const query = (cols: string) => {
      const q = client.from('events').select(cols).eq('is_visible', true).eq('is_closed', false).gte('event_at', now.toISOString());
      return ('id' in by ? q.eq('id', by.id) : q.or(`center_id.eq.${by.centerId},center_id.is.null`)).order('event_at').limit(50);
    };
    let { data, error } = await query(EVENT_PUBLIC_COLUMNS);
    if (error && isMissingEventTargetColumn(error)) ({ data, error } = await query(EVENT_PUBLIC_COLUMNS_LEGACY));
    if (error || !Array.isArray(data)) return null;
    return (data as unknown[])
      .map((r) => toPostEvent(r))
      .filter((e): e is NonNullable<typeof e> => e !== null && canApply(e, now.getTime()))
      .slice(0, 20)
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        title: e.title,
        event_at: e.event_at,
        center_id: e.center_id,
        ends_at: e.ends_at,
        location: e.location,
        target: e.target,
        target_grades: e.target_grades,
        enrolled_only: e.enrolled_only,
      }));
  } catch {
    return null;
  }
}

/**
 * 설명회 선택지 글자: "간담회 · 12월 6일(토) 14:00–15:30 · 제목"(한국 시간, 사이트 날짜 표기 하나 — post-event.ts eventWhenText · tone.ts formatKoDate).
 * 종류(설명회 · 간담회 · 행사)를 맨 앞에 — 360 에서 고르기 칸 끝이 잘려도 종류는 보인다(원장님 2026-12-18). 종류를 모르면 일시부터.
 * 바로 아래 고른 설명회 줄과 같은 일시 글자(올해가 아니면 연도). now: "올해"를 정하는 지금(시험용, 기본 지금).
 */
export function eventLabel(event: Pick<UpcomingEvent, 'title' | 'event_at' | 'ends_at' | 'kind'>, now?: string | number | Date): string {
  const when = eventWhenText({ event_at: event.event_at, ends_at: event.ends_at ?? null }, now);
  return [event.kind ? EVENT_KIND_LABEL[event.kind] : '', when, event.title].filter(Boolean).join(' · ');
}

/**
 * 고른 설명회 줄(점검 M6): 고르기 칸은 좁은 폭(360)에서 이름이 잘리므로 칸 아래에 이름 · 일시 · 장소를 따로 보인다.
 * 창 안 예약의 일정 줄(posts/reserve.ts)과 같은 글: 일시는 고르기 칸과 같은 eventWhenText, 장소는 있을 때만.
 * target: 대상 학년 범위 + 덧붙이는 말이 있을 때만 "대상: …"(원장님 2026-12-18), 없으면 null — 화면은 그 줄을 숨긴다.
 * enrolled: 재원생 대상이면 종류에 맞춘 안내 한 줄(배지와 함께), 아니면 null.
 */
export function eventPickText(
  event: UpcomingEvent,
  now?: string | number | Date,
): { title: string; detail: string; target: string | null; enrolled: string | null } {
  const when = eventWhenText({ event_at: event.event_at, ends_at: event.ends_at ?? null }, now);
  const t = eventTargetText(event);
  const target = t ? `대상: ${t}` : null;
  const enrolled = event.enrolled_only ? enrolledNoticeText(event.kind ?? 'briefing') : null;
  return { title: event.title, detail: event.location ? `${when} · ${event.location}` : when, target, enrolled };
}

/** 화면에 보일 전화 링크. 첫 번호의 숫자·+ 만 남긴다("032-831-1552 / 1553" → tel:0328311552, src/lib/phone.ts). */
export function telHref(phone: string): string {
  return phoneTelHref(phone) ?? '#';
}
