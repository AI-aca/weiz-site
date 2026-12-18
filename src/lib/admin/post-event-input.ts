/**
 * 설명회·간담회 안내 글(틀 event_notice)의 일정 입력 검증 — 관리자 화면(글 만들기 · 확인 대기 · 설명회 화면)이 함께 쓴다.
 * 계획서 Ev5nT8qLw2Rk7Xc 1-A · 1-J ②, DB 는 supabase/event-notice.sql 묶음 5A 의 제약과 같은 검사를 화면에서 먼저 한다:
 *   events_kind_check     kind in (briefing, meeting, other)
 *   events_title_len      제목 1~200자
 *   events_location_len   장소 100자 이하
 *   events_target_len     대상 60자 이하
 *   events_capacity_chk   정원 1~10000(또는 비움)
 *   events_ends_chk       끝 시각 > 시작 시각
 *   events_apply_chk      신청 마감 <= 시작 시각
 * 방문자 화면의 일정 상태 판정 · 표시는 이 파일이 아니라 방문자 쪽 공용 파일(post-event.ts)이 맡는다.
 *
 * 시각은 모두 한국 시간(UTC+9, 서머타임 없음)으로 읽고 쓴다. 브라우저 시간대와 무관하다.
 * 신청 마감 입력: 날짜만 고르면 그날 23:59(한국 시간)까지 받는다. 행사 당일을 고르면 시작 시각까지(제약 apply_until <= event_at).
 * 안내 글의 틀 자료(posts.template_data): { topics: [글자 60자 × 0~10] } = "다루는 내용". 일시 · 장소 · 대상 · 정원 · 종류는 일정 표(events)에만 둔다.
 */
import { textProblem } from '../text-guard.ts';
import { eunNeun } from '../josa.ts';
import { MAX_TOPICS, TOPIC_MAX } from '../post-template.ts';
import { isEventKind, normalizeTargetGrades, type EventKind, type EventTargetGrade } from '../post-event.ts';

/** 종류 목록 · 이름 · 검사는 방문자 쪽 공용 파일(post-event.ts) 한 곳에 둔다 — 관리자 화면과 방문자 글의 종류 이름이 갈라지지 않게 */
export {
  ENROLLED_BADGE,
  EVENT_KINDS,
  EVENT_KIND_LABEL,
  EVENT_TARGET_GRADES,
  enrolledNoticeText,
  eventTargetText,
  formatTargetGrades,
  isEventKind,
  normalizeTargetGrades,
  type EventKind,
  type EventTargetGrade,
} from '../post-event.ts';

/** DB 제약(event-notice.sql 5A)과 같은 한도 */
export const EVENT_LIMITS = { title: 200, location: 100, target: 60, capacityMin: 1, capacityMax: 10000 } as const;
/** 다루는 내용: 한 줄 60자, 0~10줄 — 한도는 방문자 쪽 검증(post-template.ts validateEventNotice)과 한 곳에서 */
export { TOPIC_MAX };
export const TOPICS_MAX = MAX_TOPICS;

/** 신청 마감 날짜만 골랐을 때의 시각 */
export const APPLY_END_TIME = '23:59';


/** 화면 입력 칸 값(글자 그대로). 기기 보관본에도 이 모양으로 남긴다. */
export interface EventForm {
  kind: string;
  /** 일시(datetime-local, 한국 시간 YYYY-MM-DDTHH:mm) */
  at: string;
  /** 끝 시각(같은 날 HH:mm, 비우면 없음) */
  end: string;
  /** 신청 마감 날짜(YYYY-MM-DD, 비우면 시작 시각까지) */
  apply: string;
  location: string;
  target: string;
  /** 대상 학년(초1~고3 가운데 여러 개, 비면 제한 없음) */
  target_grades: EventTargetGrade[];
  /** 재원생 대상 여부(기본 false) */
  enrolled_only: boolean;
  /** 정원(숫자 글자, 비우면 없음) — 방문자에게 보이지 않는다 */
  capacity: string;
}

export const EMPTY_EVENT_FORM: EventForm = {
  kind: 'briefing',
  at: '',
  end: '',
  apply: '',
  location: '',
  target: '',
  target_grades: [],
  enrolled_only: false,
  capacity: '',
};

/** 일정 표(events)에 보낼 값 — event_notice_create 의 p_event 와 events 고치기에 같은 칸 */
export interface EventValues {
  kind: EventKind;
  title: string;
  event_at: string;
  ends_at: string | null;
  apply_until: string | null;
  location: string | null;
  target: string | null;
  target_grades: EventTargetGrade[];
  enrolled_only: boolean;
  capacity: number | null;
}

export interface EventProblem {
  /** 걸린 칸(화면 data-field) */
  field: 'ev_kind' | 'ev_at' | 'ev_end' | 'ev_apply' | 'ev_location' | 'ev_target' | 'ev_capacity' | 'title';
  message: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const KST_MS = 9 * 3600 * 1000;

function validDate(date: string): boolean {
  const m = DATE_RE.exec(date);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** 한국 시간 날짜 + 시각 → ISO(UTC). 틀리면 null */
export function kstIso(date: string, time: string): string | null {
  if (!validDate(date) || !TIME_RE.test(time)) return null;
  const ms = Date.parse(`${date}T${time}:00+09:00`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** ISO → 한국 시간 { date: YYYY-MM-DD, time: HH:mm }. 틀리면 null */
export function kstParts(iso: string | null | undefined): { date: string; time: string } | null {
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) return null;
  const s = new Date(ms + KST_MS).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

/**
 * 신청 마감 날짜 → 저장할 시각. 날짜만 고르면 그날 23:59(한국 시간), 행사 당일이면 시작 시각(제약 apply_until <= event_at).
 * 비우면 null(시작 시각까지 받는다 — DB inquiries_event_guard 가 coalesce(apply_until, event_at) 로 본다).
 */
export function applyUntilIso(applyDate: string, eventAtIso: string | null): string | null {
  if (!applyDate) return null;
  const start = kstParts(eventAtIso);
  if (start && start.date === applyDate) return eventAtIso;
  return kstIso(applyDate, APPLY_END_TIME);
}

/** 일정 한 줄(events) → 화면 입력 값 */
export function eventFormOf(row: Readonly<Record<string, unknown>> | null | undefined): EventForm {
  if (!row) return { ...EMPTY_EVENT_FORM, target_grades: [] };
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const at = kstParts(str(row.event_at));
  const end = kstParts(str(row.ends_at));
  const apply = kstParts(str(row.apply_until));
  return {
    kind: isEventKind(row.kind) ? row.kind : 'briefing',
    at: at ? `${at.date}T${at.time}` : '',
    end: end ? end.time : '',
    apply: apply ? apply.date : '',
    location: str(row.location),
    target: str(row.target),
    target_grades: normalizeTargetGrades(row.target_grades),
    enrolled_only: row.enrolled_only === true,
    capacity: typeof row.capacity === 'number' ? String(row.capacity) : '',
  };
}

/** 기기 보관본 · 알 수 없는 값 → 입력 값(모양이 틀린 칸은 비움) */
export function toEventForm(v: unknown): EventForm {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const s = (k: 'kind' | 'at' | 'end' | 'apply' | 'location' | 'target' | 'capacity') => (typeof o[k] === 'string' ? (o[k] as string) : EMPTY_EVENT_FORM[k]);
  return {
    kind: s('kind'),
    at: s('at'),
    end: s('end'),
    apply: s('apply'),
    location: s('location'),
    target: s('target'),
    target_grades: normalizeTargetGrades(o.target_grades),
    enrolled_only: o.enrolled_only === true,
    capacity: s('capacity'),
  };
}

function lineProblem(text: string, label: string, max: number): string | null {
  const p = textProblem(text);
  if (p) return p;
  if (/\n/.test(text)) return `${label}${eunNeun(label)} 줄바꿈 없이 한 줄로 씁니다.`;
  if (text.length > max) return `${label}${eunNeun(label)} ${max}자까지입니다(지금 ${text.length}자).`;
  return null;
}

/**
 * 입력 검사(DB 제약과 같은 검사). title 은 안내 글 제목(일정 제목에 같은 값을 쓴다).
 * 돌려줌: problems(위에서부터 첫 칸이 먼저) + 맞으면 values.
 */
export function validateEventForm(form: EventForm, title: string): { problems: EventProblem[]; values: EventValues | null } {
  const problems: EventProblem[] = [];
  const add = (field: EventProblem['field'], message: string) => problems.push({ field, message });
  const t = title.trim();
  if (!t) add('title', '제목을 입력하세요.');
  else if (t.length > EVENT_LIMITS.title) add('title', `제목은 ${EVENT_LIMITS.title}자까지입니다(지금 ${t.length}자).`);
  if (!isEventKind(form.kind)) add('ev_kind', '종류를 고르세요.');

  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(form.at);
  const eventAt = m ? kstIso(m[1], m[2]) : null;
  if (!form.at) add('ev_at', '일시를 입력하세요.');
  else if (!eventAt) add('ev_at', '일시가 날짜 · 시각 모양이 아닙니다.');

  let endsAt: string | null = null;
  if (form.end) {
    if (!TIME_RE.test(form.end)) add('ev_end', '끝 시각은 17:30 모양(24시간)으로 씁니다.');
    else if (m && eventAt) {
      endsAt = kstIso(m[1], form.end);
      if (!endsAt || Date.parse(endsAt) <= Date.parse(eventAt)) add('ev_end', '끝 시각은 시작 시각보다 늦어야 합니다.');
    }
  }

  let applyUntil: string | null = null;
  if (form.apply) {
    if (!validDate(form.apply)) add('ev_apply', '신청 마감이 날짜가 아닙니다.');
    else if (m && eventAt) {
      if (form.apply > m[1]) add('ev_apply', '신청 마감은 행사 날짜보다 늦을 수 없습니다.');
      else applyUntil = applyUntilIso(form.apply, eventAt);
    }
  }

  const location = form.location.trim();
  const lp = location ? lineProblem(location, '장소', EVENT_LIMITS.location) : null;
  if (lp) add('ev_location', lp);
  const target = form.target.trim();
  const tp = target ? lineProblem(target, '대상', EVENT_LIMITS.target) : null;
  if (tp) add('ev_target', tp);

  let capacity: number | null = null;
  const cap = form.capacity.trim();
  if (cap) {
    const n = /^\d+$/.test(cap) ? Number(cap) : NaN;
    if (!Number.isInteger(n) || n < EVENT_LIMITS.capacityMin || n > EVENT_LIMITS.capacityMax) {
      add('ev_capacity', `정원은 ${EVENT_LIMITS.capacityMin}~${EVENT_LIMITS.capacityMax} 사이 정수로 씁니다. 정하지 않았으면 비워 두세요.`);
    } else capacity = n;
  }

  if (problems.length || !eventAt || !isEventKind(form.kind)) return { problems, values: null };
  return {
    problems,
    values: {
      kind: form.kind,
      title: t,
      event_at: eventAt,
      ends_at: endsAt,
      apply_until: applyUntil,
      location: location || null,
      target: target || null,
      target_grades: normalizeTargetGrades(form.target_grades),
      enrolled_only: form.enrolled_only === true,
      capacity,
    },
  };
}

/** 이미 저장된 일정 한 줄을 같은 규칙으로 다시 본다(확인 대기 화면 — 공개 전) */
export function validateEventRow(row: Readonly<Record<string, unknown>>): EventProblem[] {
  return validateEventForm(eventFormOf(row), typeof row.title === 'string' ? row.title : '').problems;
}

// ── 다루는 내용(template_data.topics) ─────────────────────

export interface TopicProblem {
  /** 몇 번째 줄(1부터). 목록 전체 문제면 null */
  row: number | null;
  message: string;
}

/** 틀 자료에서 다루는 내용 목록(모양이 틀리면 글자인 것만) */
export function topicsOf(data: unknown): string[] {
  const o = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  const list = o && Array.isArray(o.topics) ? o.topics : [];
  return list.filter((x): x is string => typeof x === 'string');
}

/** 다루는 내용 검사: 객체 · topics 는 글자 목록 · 0~10줄 · 줄마다 1~60자 · 줄바꿈 · 보이지 않는 글자 없음 */
export function validateTopics(data: unknown): TopicProblem[] {
  const problems: TopicProblem[] = [];
  if (data === null || data === undefined) return problems;
  if (typeof data !== 'object' || Array.isArray(data)) return [{ row: null, message: '틀 자료가 객체가 아닙니다.' }];
  const raw = (data as Record<string, unknown>).topics;
  if (raw === undefined || raw === null) return problems;
  if (!Array.isArray(raw)) return [{ row: null, message: '다루는 내용이 목록이 아닙니다.' }];
  if (raw.length > TOPICS_MAX) problems.push({ row: null, message: `다루는 내용은 ${TOPICS_MAX}줄까지입니다(지금 ${raw.length}줄).` });
  raw.slice(0, TOPICS_MAX).forEach((x, i) => {
    if (typeof x !== 'string') return problems.push({ row: i + 1, message: '글자가 아닙니다.' });
    const p = textProblem(x.trim(), { required: true });
    if (p) return problems.push({ row: i + 1, message: p });
    if (/\n/.test(x)) return problems.push({ row: i + 1, message: '줄바꿈 없이 한 줄로 씁니다.' });
    if (x.trim().length > TOPIC_MAX) problems.push({ row: i + 1, message: `${TOPIC_MAX}자를 넘습니다(${x.trim().length}자).` });
    return undefined;
  });
  return problems;
}

export const topicLine = (p: TopicProblem): string => (p.row ? `다루는 내용 ${p.row}번째 줄: ${p.message}` : p.message);

/** 공개 버튼 자동 검사가 볼 일정의 글자 칸(일정 제목 · 장소 · 대상). 글의 제목 · 본문 등은 postCheckFields 가 본다. */
export function eventCheckTexts(ev: Readonly<Record<string, unknown>> | null | undefined): { label: string; text: string | null }[] {
  const s = (v: unknown) => (typeof v === 'string' ? v : null);
  return [
    { label: '일정 제목', text: s(ev?.title) },
    { label: '장소', text: s(ev?.location) },
    { label: '대상', text: s(ev?.target) },
  ];
}
