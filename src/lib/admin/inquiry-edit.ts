/**
 * 예약 내용 고치기 · 관리자 직접 예약 넣기(전화 · 방문 예약) 규칙 — 예약함(./screens/inbox-edit.ts 가 화면).
 *
 * DB: supabase/inquiry-admin-edit.sql(묶음 IE — 운영 적용됨). 함수 inquiry_admin_ready · inquiry_admin_update · inquiry_admin_create.
 *   묶음이 없는 DB(함수 없음 PGRST202)면 화면은 새 단추 둘만 "준비 중"으로 막고 나머지는 지금처럼.
 * 권한: 화면은 맡은 센터(managesCenter — 묶음 MC 의 더 맡은 센터 포함) 예약에만 단추를 보이고, 마지막 판정은 DB(can_manage · RLS)가 한다.
 * 입력 규칙은 방문자 예약 양식과 같다(../booking.ts validateInquiry · ../booking-more.ts bookingErrors — 칸 · 학년 · 희망 시간 · 일요일 · 센터 정기 휴무일).
 *   관리자도 일요일 · 정기 휴무일은 넘길 수 없다(원장님 결정 2026-12-18 — 다섯 센터 모두 평일 · 토요일만). 글은 관리자에게 맞게 바꾼다(아래 adminScheduleText).
 * 정원: 설명회 참석 예약을 찬 일정 · 마감된 일정 · 신청 기간이 끝난 일정으로 옮기거나 넣으면 서버가 먼저 거절하고, 화면은 확인 창으로 묻고
 *   관리자가 [확인]을 누르면 "찬 일정이어도 넣음"으로 다시 보낸다(서버가 다시 판정 — 이미 시작한 일정 · 다른 센터 일정은 넘기지 못한다).
 *
 * 이 파일은 DOM 을 쓰지 않는다(node --test 로 바로 시험 — ./__tests__/inquiry-edit.test.ts).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
// .ts 확장자: 단위 시험(node 형 지우기)이 바로 읽는다
import {
  GRADE_OPTIONS,
  KINDER_GRADE,
  NAME_MAX,
  NAME_MIN,
  SCHOOL_MAX,
  TIME_OPTIONS,
  formatInterest,
  isValidPhone,
  kstToday,
  normalizePhone,
  validateInquiry,
  type FieldErrors,
  type InquiryInput,
} from '../booking.ts';
import { EVENT_FULL_DB } from '../booking-submit.ts';
import { SUNDAY_TEXT, bookingErrors, centerClosedDays, noSlotText, scheduleErrors, type ScheduleCenter } from '../booking-more.ts';
import { PURPOSE, REQUIRED_ITEMS, RETENTION_PERIOD, SCHEDULE_ITEM } from '../privacy.ts';
import { managesCenter } from './my-centers.ts';
import { NETWORK_LOST, cell, isLostReply } from './landed.ts';

type DbError = { message?: string; code?: string } | null | undefined;

/** 고칠 수 있는 칸(서버 inquiry_admin_update 와 같은 이름). 센터 · 종류 · 상태 · 메모 · 동의는 고치지 않는다 */
export const EDIT_FIELDS = ['student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'preferred_time', 'subject', 'method', 'event_id'] as const;
export type EditField = (typeof EDIT_FIELDS)[number];
export type EditValues = Partial<Record<EditField, string>>;

/**
 * 구두 안내 체크 칸 글(정한 값 — 문구는 ../privacy.ts 의 목적 · 항목 · 보관 기간을 그대로 쓴다).
 * 방문자 양식의 동의 묶음을 전화 · 방문에서 말로 안내했다는 뜻. 서버는 이 체크가 있어야 넣는다(privacy_verbal).
 */
export const VERBAL_CONSENT_LABEL = '전화 · 방문으로 구두 안내함';
export const VERBAL_CONSENT_HELP = `개인정보 수집 · 이용(목적: ${PURPOSE} / 항목: ${[...REQUIRED_ITEMS, SCHEDULE_ITEM].join(', ')} / 보관: ${RETENTION_PERIOD})을 학부모께 말로 안내하고 동의를 받았으면 체크하세요.`;

export const INQUIRY_EDIT_TEXT = {
  edit: '예약 내용 고치기',
  create: '새 예약 직접 넣기',
  createTitle: '직접 예약 넣기(전화 · 방문)',
  save: '고친 내용 저장',
  createSave: '예약 넣기',
  cancel: '고치지 않고 닫기',
  createCancel: '넣지 않고 닫기',
  editHelp: '학생 · 연락처 오타, 희망 날짜 · 시간, 설명회 일정을 고칩니다. 저장하기 전에는 바뀌지 않습니다.',
  notReady: '예약 내용 고치기 · 직접 예약 넣기는 아직 준비 중입니다. 서버 준비가 끝나면 쓸 수 있습니다.',
  noChange: '바뀐 내용이 없습니다.',
  saved: (name: string) => `${name} 님의 예약 내용을 고쳤습니다.`,
  created: (name: string) => `${name} 님의 예약을 넣었습니다. 상태를 골라 두세요.`,
  sourceStillClosed: '옮기기 전 설명회는 마감된 채로 둡니다. 다시 받으려면 설명회 화면에서 [마감 풀기]를 누르세요.',
  enteredBy: (name: string | null) => `관리자가 넣음${name ? ` (${name})` : ''}`,
  visitor: '방문자 예약 양식',
  verbalShown: '전화 · 방문으로 구두 안내함',
  pickCenter: '센터를 골라 주세요.',
  verbalMissing: '개인정보 수집 · 이용을 전화 · 방문으로 안내했는지 체크해 주세요.',
  denied: '고치지 못했습니다. 맡은 센터 예약만 고치거나 넣을 수 있습니다.',
  network: '서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 누르세요.',
  unsure: '서버의 답을 받지 못해 예약이 들어갔는지 확인하지 못했습니다. 인터넷 연결을 확인하고 다시 누르세요. 이미 들어갔으면 두 번 넣지 않습니다.',
  entered: '앞서 누른 예약이 이미 들어가 있습니다. 창을 닫고 목록에서 그 예약을 고치세요. 다른 예약이면 한 번 더 누르세요.',
} as const;

/** 서버 거절 문구 → 확인 창으로 넘길 수 있는 까닭(서버 inquiries_event_guard · inquiries_event_move 와 같은 글) */
export const OVERRIDABLE: readonly { db: string; ask: string }[] = [
  { db: EVENT_FULL_DB, ask: '이 설명회는 정원이 다 찼습니다.' },
  { db: '신청이 마감된 설명회입니다.', ask: '이 설명회는 신청이 마감되었습니다.' },
  { db: '신청 기간이 끝난 설명회입니다.', ask: '이 설명회는 신청 기간이 끝났습니다.' },
];

/** 확인 창 글: "이 설명회는 정원이 다 찼습니다. 그래도 넣을까요? …" */
export function overrideConfirmText(ask: string, verb: '옮길' | '넣을'): string {
  return `${ask}\n그래도 ${verb}까요? 정원을 넘겨 받게 되며, 활동 로그에 남습니다.`;
}

export type SaveOutcome =
  | { kind: 'done'; data: unknown }
  | { kind: 'missing' }
  | { kind: 'override'; ask: string }
  | { kind: 'denied' }
  | { kind: 'network' }
  /** 답을 잃었고 들어갔는지 찾아보지도 못함 */
  | { kind: 'unsure' }
  /** 답을 잃은 앞 넣기가 이미 들어가 있는데 다른 값을 넣으려 함 */
  | { kind: 'entered' }
  | { kind: 'error'; message: string };

/** 함수 없음(묶음 IE 가 없는 DB): PostgREST PGRST202 · PostgreSQL 42883 */
export function isMissingFn(e: DbError): boolean {
  if (!e) return false;
  return e.code === 'PGRST202' || e.code === '42883' || /Could not find the function/i.test(e.message ?? '');
}

const isNetwork = (e: DbError) => NETWORK_LOST.test(e?.message ?? '');

/** 서버 결과 → 화면이 할 일 */
export function saveOutcome(error: DbError, data: unknown = null): SaveOutcome {
  if (!error) return { kind: 'done', data };
  if (isMissingFn(error)) return { kind: 'missing' };
  if (isNetwork(error)) return { kind: 'network' };
  const msg = (error.message ?? '').trim();
  const over = OVERRIDABLE.find((o) => msg === o.db);
  if (over) return { kind: 'override', ask: over.ask };
  if (/[가-힣]/.test(msg)) return { kind: 'error', message: msg };
  if (error.code === '42501' || /row-level security|permission denied/i.test(msg)) return { kind: 'denied' };
  return { kind: 'error', message: '' };
}

/** 묶음이 있는지 · 이 관리자가 쓸 수 있는지(화면을 열 때 한 번). 늦거나 모르면 'unknown' — 단추는 보이고 누를 때 서버가 다시 본다 */
export type EditReadiness = 'ready' | 'missing' | 'denied' | 'unknown';
export async function inquiryEditReady(supabase: SupabaseClient): Promise<EditReadiness> {
  try {
    const { data, error } = await supabase.rpc('inquiry_admin_ready');
    if (error) return isMissingFn(error) ? 'missing' : 'unknown';
    return data === true ? 'ready' : 'denied';
  } catch {
    return 'unknown';
  }
}

/** 이 예약에 [예약 내용 고치기]를 보이나: 총괄 · 그 센터를 맡은 센터 관리자(대표 · 더 맡은 센터 — DB can_manage 와 같음) */
export function canEditInquiry(admin: { role: string; center_id: string | null; center_ids?: readonly string[] }, rowCenter: string | null): boolean {
  if (admin.role === 'owner') return true;
  return admin.role === 'manager' && !!rowCenter && managesCenter({ ...admin, role: 'manager' }, rowCenter);
}

// ── 날짜 · 시간 글(관리자용) ───────────────────────────────

/** 관리자에게 맞게: 방문자 글의 "온라인 예약" · "전화해 주세요"를 뺀다(규칙은 같음 — 일요일 · 휴무일은 관리자도 넘기지 못함) */
export const ADMIN_SUNDAY_TEXT = '일요일은 예약을 받지 않습니다(다섯 센터 모두 평일 · 토요일만). 다른 날짜를 골라 주세요.';
export const ADMIN_NO_SLOT_TEXT = '이 날짜에는 고를 수 있는 희망 시간이 없습니다. 다른 날짜를 골라 주세요.';
export function adminScheduleText(errors: FieldErrors, centerName?: string): FieldErrors {
  const out = { ...errors };
  if (out.preferred_date === SUNDAY_TEXT) out.preferred_date = ADMIN_SUNDAY_TEXT;
  else if (out.preferred_date && out.preferred_date === noSlotText(centerName)) out.preferred_date = ADMIN_NO_SLOT_TEXT;
  if (out.privacy_agreed) out.privacy_agreed = INQUIRY_EDIT_TEXT.verbalMissing;
  return out;
}

/** 날짜만 골랐을 때 바로 보일 글: 그날은 예약을 받지 않는 까닭(일요일 · 정기 휴무 · 지난 날짜 · 고를 시간이 없는 날), 받는 날이면 ''(보낼 때 검사와 같은 글) */
export function dayProblem(date: string, center: ScheduleCenter | undefined, now: number = Date.now()): string {
  return adminScheduleText(scheduleErrors({ kind: 'test', preferred_date: date, preferred_time: '' }, center, now), center?.name).preferred_date ?? '';
}

/** 센터 정기 휴무 칸(없으면 운영 요일 글) → 날짜 검사에 넘길 센터(방문자 양식 BookingForm 과 같은 셈 — centerClosedDays) */
export function scheduleCenter(c: { name: string; hours?: string | null; closed_weekdays?: unknown } | null | undefined): ScheduleCenter | undefined {
  if (!c) return undefined;
  return { name: c.name, closed: centerClosedDays(c) };
}

// ── 고치기 ───────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

/** 고치기 양식의 처음 값(예약 줄 그대로 — 연락처는 숫자만) */
export function editInitial(row: Record<string, unknown>): Record<EditField, string> {
  const out = {} as Record<EditField, string>;
  for (const f of EDIT_FIELDS) out[f] = str(row[f]);
  out.parent_phone = normalizePhone(out.parent_phone);
  return out;
}

/** 바뀐 칸만(앞뒤 빈칸 지움 · 연락처 숫자만). 종류에 맞지 않는 칸은 보내지 않는다 */
export function editChanges(kind: string, before: Record<EditField, string>, form: Record<EditField, string>): EditValues {
  const allowed: readonly EditField[] =
    kind === 'event'
      ? ['student_name', 'school', 'grade', 'parent_phone', 'event_id']
      : ['student_name', 'school', 'grade', 'parent_phone', 'preferred_date', 'preferred_time', ...(kind === 'test' ? (['subject'] as const) : []), ...(kind === 'consult' ? (['method'] as const) : [])];
  const out: EditValues = {};
  for (const f of allowed) {
    const next = f === 'parent_phone' ? normalizePhone(form[f] ?? '') : (form[f] ?? '').trim();
    if (next !== (before[f] ?? '').trim()) out[f] = next;
  }
  return out;
}

/**
 * 고치기 검사: 방문자 양식과 같은 칸 규칙(이름 · 학교 · 학년 · 연락처 · 과목 · 방식 · 일정) + 날짜를 바꿨으면 날짜 규칙(오늘 이후 · 일요일 · 정기 휴무 · 요일에 맞는 시간).
 * 바꾸지 않은 날짜(지난 예약의 날짜 등)는 보지 않는다 — 다른 칸 오타만 고칠 수 있게.
 */
export function validateEdit(
  kind: string,
  form: Record<EditField, string>,
  changes: EditValues,
  center: ScheduleCenter | undefined,
  now: number = Date.now(),
): FieldErrors {
  const errors: FieldErrors = {};
  const name = (form.student_name ?? '').trim();
  if (name.length < NAME_MIN || name.length > NAME_MAX) errors.student_name = name ? `학생 이름은 ${NAME_MIN}~${NAME_MAX}자로 적으세요.` : '학생 이름을 적으세요.';
  const school = (form.school ?? '').trim();
  if ('school' in changes || 'grade' in changes) {
    if (!school && form.grade !== KINDER_GRADE) errors.school = '학교 이름을 적으세요.';
    else if (school.length > SCHOOL_MAX) errors.school = `학교 이름은 ${SCHOOL_MAX}자 이내로 적으세요.`;
  }
  if ('grade' in changes && !GRADE_OPTIONS.includes(form.grade)) errors.grade = '학년을 고르세요.';
  const phone = normalizePhone(form.parent_phone ?? '');
  // 형식은 연락처를 바꿨을 때만 본다(바꾸지 않은 날짜처럼 — 010 10자리로 이미 들어온 예약도 다른 칸은 고칠 수 있게, 방문자 점검 1220 나-1)
  if (!phone) errors.parent_phone = '학부모 연락처를 적으세요.';
  else if ('parent_phone' in changes && !isValidPhone(phone)) errors.parent_phone = '휴대전화 번호를 확인해 주세요. 예: 010-1234-5678';
  if (kind === 'event') {
    if (!form.event_id) errors.event_id = '참석할 설명회를 고르세요.';
    return errors;
  }
  if (kind === 'test' && 'subject' in changes && !['math', 'science', 'both'].includes(form.subject)) errors.subject = '과목을 고르세요.';
  if (kind === 'consult' && 'method' in changes && !['visit', 'phone'].includes(form.method)) errors.method = '상담 방식을 고르세요.';
  if ('preferred_date' in changes || 'preferred_time' in changes) {
    const date = form.preferred_date.trim();
    const time = form.preferred_time.trim();
    const base: FieldErrors = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) base.preferred_date = '희망 날짜를 고르세요.';
    else if (date < kstToday(now)) base.preferred_date = '오늘 이후 날짜를 고르세요.';
    if (!TIME_OPTIONS.includes(time)) base.preferred_time = '희망 시간을 고르세요.';
    Object.assign(errors, adminScheduleText(bookingErrors(base, { kind, preferred_date: date, preferred_time: time }, center, now), center?.name));
  }
  return errors;
}

/** 서버로 고친 값 보내기 */
export async function saveInquiryEdit(supabase: SupabaseClient, id: string, changes: EditValues, fullOk = false): Promise<SaveOutcome> {
  try {
    const { data, error } = await supabase.rpc('inquiry_admin_update', { p_id: id, p_values: changes, p_full_ok: fullOk });
    return saveOutcome(error, data);
  } catch (e) {
    return saveOutcome({ message: String((e as Error)?.message ?? e) });
  }
}

// ── 직접 넣기 ───────────────────────────────────────────

/** 넣기 양식 값(방문자 양식 InquiryInput 과 같은 칸 — 동의는 구두 안내 체크) */
export type CreateInput = InquiryInput;

/** 넣기 검사: 방문자 양식과 같은 규칙(validateInquiry + 날짜 · 시간 · 일요일 · 정기 휴무), 글은 관리자용 */
export function validateCreate(input: CreateInput, center: ScheduleCenter | undefined, centerIds: readonly string[], now: number = Date.now()): FieldErrors {
  const base = validateInquiry(input, kstToday(now), centerIds);
  if (base.center_id) base.center_id = INQUIRY_EDIT_TEXT.pickCenter;
  return adminScheduleText(bookingErrors(base, input, center, now), center?.name);
}

/** 서버로 넘길 값(종류에 맞지 않는 칸은 넣지 않는다 — toInquiryRow 와 같은 셈) */
export function createValues(input: CreateInput): Record<string, string | boolean> {
  const kind = input.kind.trim();
  const out: Record<string, string | boolean> = {
    center_id: input.center_id.trim(),
    kind,
    student_name: input.student_name.trim(),
    school: input.school.trim(),
    grade: input.grade.trim(),
    parent_phone: normalizePhone(input.parent_phone),
    privacy_verbal: input.privacy_agreed === true,
  };
  if (kind === 'event') out.event_id = input.event_id.trim();
  else {
    out.preferred_date = input.preferred_date.trim();
    out.preferred_time = input.preferred_time.trim();
    const message = formatInterest(input.interests, input.interest_other);
    if (message) out.message = message;
    if (kind === 'test') out.subject = input.subject.trim();
    if (kind === 'consult') out.method = input.method.trim();
  }
  return out;
}

/** 답을 잃은 넣기: 보낸 값과 시각(이 화면이 열려 있는 동안만 — 기기에 남기지 않는다) */
let lostCreate: { at: number; values: Record<string, string | boolean> } | null = null;
/** 이 기기 시계와 서버 시계의 여유 */
const CREATE_SLACK_MS = 600_000;

/** 답을 잃은 넣기가 서버에 들어갔는가: 내가 넣은 최근 예약 가운데 보낸 값이 모두 같은 것의 번호. 'unread' = 모름.
 * 학년 · 학교 · 문의 글까지 본다 — 이것만 다른 앞 예약을 이번 것으로 보면 새 문의 글이 서버에 없는데 넣었다고 알린다(PR 410 채점 5) */
async function findCreated(supabase: SupabaseClient, uid: string, m: { at: number; values: Record<string, string | boolean> }): Promise<string | null | 'unread'> {
  const keys = ['center_id', 'kind', 'event_id', 'preferred_date', 'preferred_time', 'student_name', 'parent_phone', 'school', 'grade', 'message', 'subject', 'method'] as const;
  try {
    const { data, error } = await supabase
      .from('inquiries')
      .select(`id,created_at,${keys.join(',')}`)
      .eq('entered_by', uid)
      .eq('center_id', m.values.center_id)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error || !Array.isArray(data)) return 'unread';
    const hit = (data as unknown as Record<string, unknown>[]).find((r) => !(Date.parse(String(r.created_at)) < m.at - CREATE_SLACK_MS) && keys.every((k) => cell(r[k]) === cell(m.values[k])));
    return hit ? String(hit.id) : null;
  } catch {
    return 'unread';
  }
}

/**
 * 예약 직접 넣기. 답을 잃으면 바로, 그리고 다시 누를 때 먼저 이미 들어갔는지 찾는다(같은 예약이 두 건 생기지 않게). 찾아보지도 못하면 넣지 않고 'unsure'.
 * 번호는 DB 함수가 정하므로(inquiry_admin_create) 화면이 미리 보낼 수 없다. 앞서 들어간 것과 다른 값을 넣으려 하면 'entered' 로 알린다.
 */
export async function createInquiry(supabase: SupabaseClient, values: Record<string, string | boolean>, fullOk = false, uid = ''): Promise<SaveOutcome> {
  const before = lostCreate;
  if (before && uid) {
    const id = await findCreated(supabase, uid, before);
    if (id === 'unread') return { kind: 'unsure' };
    lostCreate = null;
    if (id) return cell(before.values) === cell(values) ? { kind: 'done', data: id } : { kind: 'entered' };
  }
  const send = async (): Promise<{ data: unknown; error: DbError; status?: number }> => {
    try {
      return await supabase.rpc('inquiry_admin_create', { p_values: values, p_full_ok: fullOk });
    } catch (e) {
      return { data: null, error: { message: String((e as Error)?.message ?? e) } };
    }
  };
  const at = Date.now();
  const { data, error, status } = await send();
  if (!uid || !isLostReply(error, status)) return saveOutcome(error, data);
  const id = await findCreated(supabase, uid, { at, values });
  if (id && id !== 'unread') return { kind: 'done', data: id };
  lostCreate = { at, values };
  return { kind: id === 'unread' ? 'unsure' : 'network' };
}

/** 실패 글(화면 단추 아래) */
export function failText(outcome: SaveOutcome): string {
  switch (outcome.kind) {
    case 'missing':
      return INQUIRY_EDIT_TEXT.notReady;
    case 'denied':
      return INQUIRY_EDIT_TEXT.denied;
    case 'network':
      return INQUIRY_EDIT_TEXT.network;
    case 'unsure':
      return INQUIRY_EDIT_TEXT.unsure;
    case 'entered':
      return INQUIRY_EDIT_TEXT.entered;
    case 'error':
      return outcome.message || '저장하지 못했습니다. 잠시 뒤 다시 시도하세요.';
    case 'override':
      return outcome.ask;
    default:
      return '';
  }
}

/** 글자 찾기 카드에 더 읽는 칸(묶음 IE 가 있을 때만 — submissions.ts 가 묶음 확인 뒤 붙인다, 다듬기 9차 2) */
export const INQUIRY_ENTRY_COLUMNS = 'entered_by,entered_by_name,privacy_method';

/**
 * 목록 카드의 "관리자가 넣음 (넣은 사람)" 글자. 방문자 예약 · 칸이 없는 DB(묶음 전)면 ''(첫 채점 Hq7Tz2Lm9Wx4Rb8 권고 7 — 상세 창에만 있었음).
 * withName false: 내려받기 파일용 — 넣은 직원 이름 없이 "관리자가 넣음"만(센터 관리자 파일에 다른 직원 이름이 나가지 않게, 누가 넣었는지는 화면 · 활동 기록, PR #265 채점 권고 4).
 */
export function adminEntryLabel(row: Record<string, unknown>, withName = true): string {
  const entry = entryText(row);
  if (!entry || entry.by === INQUIRY_EDIT_TEXT.visitor) return '';
  return withName ? entry.by : INQUIRY_EDIT_TEXT.enteredBy(null);
}

/** 상세 창 "접수" 줄: 관리자가 넣은 예약은 넣은 사람 · 구두 안내, 방문자 예약은 양식. 칸이 없는 DB(묶음 전)면 null(줄 없음) */
export function entryText(row: Record<string, unknown>): { by: string; consent: string } | null {
  if (!('privacy_method' in row)) return null;
  if (row.entered_by || row.privacy_method === 'verbal') {
    return { by: INQUIRY_EDIT_TEXT.enteredBy(str(row.entered_by_name) || null), consent: INQUIRY_EDIT_TEXT.verbalShown };
  }
  return { by: INQUIRY_EDIT_TEXT.visitor, consent: '동의함' };
}
