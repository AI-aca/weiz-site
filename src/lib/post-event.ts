/**
 * 설명회·간담회 일정(events) 판정 · 표시 공용 함수(글 자동화 5단계, 계획서 Ev5nT8qLw2Rk7Xc 1-J ③, docs/07 "설명회·간담회 일정(events)").
 *
 * 쓰는 곳: 안내 글(posts.template = 'event_notice')의 일정 상자 · 아래 예약 상자(post-template.ts 가 세 그리기 길에 넘김),
 * 정적 글 페이지의 브라우저 다시 판정(PostArticle.astro), 설명회 상세(/events/{id}/ · /events/?id=, hub EventDetail.astro),
 * 예약 양식의 설명회 목록(src/lib/booking.ts). 관리자 화면도 이 파일을 가져다 쓴다(판정 · 글자를 두 곳에 두지 않는다).
 *
 * - 일시 · 장소 · 대상 · 종류는 일정 표에만 있다. 안내 글은 posts.event_id 로 연결된 일정을 읽는다(값을 두 곳에 두지 않음).
 * - 정원(capacity)은 방문자에게 보이지 않는다(원장님 결정 2026-12-07). 방문자 칸 목록(EVENT_PUBLIC_COLUMNS)에도 없다.
 * - 판정: 지난 행사 = 지금 >= (ends_at 없으면 event_at). 신청 가능 = 공개 · 미마감 · 지금 < (apply_until 없으면 event_at).
 *   최종 거절은 DB 시계(supabase/event-notice.sql 묶음 5E inquiries_event_guard). 이 판정은 방문자 기기 시계를 쓴다(안내용).
 * - 표시는 한국 시간(Asia/Seoul, UTC+9 고정 · 서머타임 없음)을 직접 셈한다 — Intl 을 쓰지 않아 기기 시간대 · 빌드 환경(Node)과
 *   브라우저의 글자가 같다.
 * - 그리기: 작은 마크업 나무(EvNode) 하나를 HTML 문자열(빌드)과 DOM(브라우저, textContent 만) 두 출력이 같은 마크업으로 낸다.
 *
 * 이 파일은 다른 모듈을 import 하지 않는다(정적 글 페이지 스크립트가 작게 받고, node --test 로 바로 시험한다).
 */

// ── 자료 ────────────────────────────────────────────────

/** 종류(DB events_kind_check 와 같은 값 · 관리자 입력의 종류 고르기 순서) */
export const EVENT_KINDS = ['briefing', 'meeting', 'other'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

/** 종류 표시 이름(원장님 결정 2026-12-07: 그 밖의 행사 = "행사") */
export const EVENT_KIND_LABEL: Readonly<Record<EventKind, string>> = {
  briefing: '설명회',
  meeting: '간담회',
  other: '행사',
};

/** 대상 학년 목록(초1~고3, DB events_target_grades_check 와 같은 순서) */
export const EVENT_TARGET_GRADES = ['초1', '초2', '초3', '초4', '초5', '초6', '중1', '중2', '중3', '고1', '고2', '고3'] as const;
export type EventTargetGrade = (typeof EVENT_TARGET_GRADES)[number];

/** 방문자가 안내 글 · 예약에 쓰는 일정 칸(5F-1 + 묶음 ET 공개 칸 안, capacity 없음) */
export const EVENT_PUBLIC_COLUMNS = 'id,center_id,kind,title,event_at,ends_at,apply_until,location,target,target_grades,enrolled_only,is_visible,is_closed';
/** 운영 DB 에 묶음 ET 적용 전 폴백용(기존 5F-2 공개 칸) */
export const EVENT_PUBLIC_COLUMNS_LEGACY = 'id,center_id,kind,title,event_at,ends_at,apply_until,location,target,is_visible,is_closed';

/** 새 칸(target_grades · enrolled_only)이 아직 없는 DB 의 오류인지(적용 전 운영 DB 호환용) */
export function isMissingEventTargetColumn(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = err.message ?? '';
  if (err.code === '42703' || err.code === 'PGRST204') return /target_grades|enrolled_only/i.test(msg) || msg === '';
  if (err.code === '42501') return /permission denied/i.test(msg);
  return false;
}

export interface PostEvent {
  id: string;
  center_id: string | null;
  kind: EventKind;
  title: string;
  event_at: string;
  ends_at: string | null;
  apply_until: string | null;
  location: string | null;
  target: string | null;
  /** 대상 학년(초1~고3 가운데 여러 개, 비면 제한 없음) */
  target_grades: EventTargetGrade[];
  /** 재원생 대상 여부(기본 false) */
  enrolled_only: boolean;
  /** 공개 여부(방문자 조회는 RLS 가 공개 일정만 돌려준다). 관리자 미리보기는 공개된 모양을 보려면 true 로 넘긴다 */
  is_visible: boolean;
  is_closed: boolean;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const time = (v: unknown): string | null => {
  const s = text(v);
  return s && !Number.isNaN(Date.parse(s)) ? s : null;
};

export function isEventKind(v: unknown): v is EventKind {
  return typeof v === 'string' && (EVENT_KINDS as readonly string[]).includes(v);
}

/** 학년 배열 정리: 유효한 초1~고3만 중복 없이 학년 순서대로 */
export function normalizeTargetGrades(raw: unknown): EventTargetGrade[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<string>();
  for (const x of raw) if (typeof x === 'string') set.add(x.trim());
  return EVENT_TARGET_GRADES.filter((g) => set.has(g));
}

/** 대상 학년 배열 → 이어진 범위로 묶은 글자(예: ['초5','초6','중1'] → '초5~중1', ['초5','중1','중2'] → '초5, 중1~중2') */
export function formatTargetGrades(grades: readonly string[] | null | undefined): string {
  const list = normalizeTargetGrades(grades);
  if (!list.length) return '';
  const idx = list.map((g) => EVENT_TARGET_GRADES.indexOf(g));
  const out: string[] = [];
  let start = idx[0];
  let prev = idx[0];
  const push = (a: number, b: number) => out.push(a === b ? EVENT_TARGET_GRADES[a] : `${EVENT_TARGET_GRADES[a]}~${EVENT_TARGET_GRADES[b]}`);
  for (let i = 1; i < idx.length; i++) {
    if (idx[i] === prev + 1) prev = idx[i];
    else {
      push(start, prev);
      start = prev = idx[i];
    }
  }
  push(start, prev);
  return out.join(', ');
}

/** 글자 안의 학년 모음("초5~중1" · 줄인 범위 "중1~2" · 낱 학년 "초5") — 덧붙이는 말이 대상 학년과 같은 학년을 다른 표기로 적었는지 볼 때 */
function gradesInText(text: string): Set<string> {
  const at = (g: string): number => (EVENT_TARGET_GRADES as readonly string[]).indexOf(g);
  const out = new Set<string>();
  const span = (a: string, b: string) => {
    const [lo, hi] = [at(a), at(b)].sort((x, y) => x - y);
    if (lo >= 0) for (let i = lo; i <= hi; i++) out.add(EVENT_TARGET_GRADES[i]);
  };
  const rest = text
    .replace(/([초중고][1-6])\s*[~–-]\s*([초중고][1-6])/g, (_, a: string, b: string) => (span(a, b), ' '))
    .replace(/([초중고])([1-6])\s*[~–-]\s*([1-6])/g, (_, l: string, a: string, b: string) => (span(l + a, l + b), ' '));
  for (const m of rest.match(/[초중고][1-6]/g) ?? []) if (at(m) >= 0) out.add(m);
  return out;
}

/**
 * 방문자 · 관리자 화면의 "대상" 표시 글자: 대상 학년 범위 + 덧붙이는 말(둘 다 없으면 null).
 * 덧붙이는 말이 같은 학년을 이미 적었으면(표기가 달라도 — "중1~2 학부모" · "중1, 중2 학부모") 덧붙이는 말만 보인다(중복 표시 방지, PR #250 재채점 고칠 것 #3).
 */
export function eventTargetText(e: { target_grades?: readonly string[] | null; target?: string | null }): string | null {
  const g = formatTargetGrades(e.target_grades);
  const t = e.target?.trim() ?? '';
  const same = (): boolean => {
    const inText = gradesInText(t);
    const picked = normalizeTargetGrades(e.target_grades);
    return inText.size === picked.length && picked.every((x) => inText.has(x));
  };
  const s = g && t && (t.includes(g) || same()) ? t : [g, t].filter(Boolean).join(' ');
  return s || null;
}

/** 재원생 대상 배지 · 종류별 한 줄 안내(원장님 말씀 그대로 — 문구를 지어 덧붙이지 않는다) */
export const ENROLLED_BADGE = '재원생 대상';
export function enrolledNoticeText(kind: EventKind): string {
  return `재원생 중심의 ${EVENT_KIND_LABEL[kind]}입니다`;
}

/** 예약 학년이 대상 학년 밖일 때의 알림 한 줄(막지 않음). 대상 학년이 비었거나 학년이 비었거나 포함되면 null */
export function gradeMismatchNotice(e: { kind: EventKind; target_grades?: readonly string[] | null }, grade: string): string | null {
  const grades = normalizeTargetGrades(e.target_grades);
  const g = grade.trim();
  if (!grades.length || !g || grades.includes(g as EventTargetGrade)) return null;
  return `이 ${EVENT_KIND_LABEL[e.kind]}는 ${formatTargetGrades(grades)} 대상이지만, 다른 학년도 예약하실 수 있습니다.`;
}

/** DB 줄 → 일정. id · 시작 시각이 없거나 틀리면 null(그리지 않음). 모르는 종류는 "행사". */
export function toPostEvent(raw: unknown): PostEvent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = text(r.id);
  const eventAt = time(r.event_at);
  if (!id || !eventAt) return null;
  return {
    id,
    center_id: text(r.center_id),
    kind: isEventKind(r.kind) ? r.kind : 'other',
    title: typeof r.title === 'string' ? r.title : '',
    event_at: eventAt,
    ends_at: time(r.ends_at),
    apply_until: time(r.apply_until),
    location: text(r.location),
    target: text(r.target),
    target_grades: normalizeTargetGrades(r.target_grades),
    enrolled_only: r.enrolled_only === true,
    is_visible: r.is_visible !== false,
    is_closed: r.is_closed === true,
  };
}

// ── 판정 ────────────────────────────────────────────────

type Timing = Pick<PostEvent, 'event_at' | 'ends_at'>;
type Applying = Pick<PostEvent, 'event_at' | 'apply_until' | 'is_visible' | 'is_closed'>;

/** 끝나는 시각(ms): ends_at, 없으면 event_at */
export function eventEndMs(e: Timing): number {
  return Date.parse(e.ends_at ?? e.event_at);
}

/** 신청 마감 시각(ms): apply_until, 없으면 event_at */
export function applyEndMs(e: Pick<PostEvent, 'event_at' | 'apply_until'>): number {
  return Date.parse(e.apply_until ?? e.event_at);
}

/** 지난 행사: 지금 >= (ends_at 없으면 event_at) */
export function isEventPast(e: Timing, now: number): boolean {
  return now >= eventEndMs(e);
}

/** 신청 가능: 공개 · 미마감 · 지금 < (apply_until 없으면 event_at) */
export function canApply(e: Applying, now: number): boolean {
  return e.is_visible && !e.is_closed && now < applyEndMs(e);
}

/** open = 신청 받는 중, closed = 신청 마감(마감 버튼 · 신청 기간 지남 · 비공개), past = 끝난 행사 */
export type EventState = 'open' | 'closed' | 'past';

export function eventState(e: Timing & Applying, now: number): EventState {
  if (isEventPast(e, now)) return 'past';
  return canApply(e, now) ? 'open' : 'closed';
}

// ── 표시(한국 시간) ─────────────────────────────────────

const KST = 9 * 3600 * 1000;
const WEEKDAY = '일월화수목금토';

interface Kst {
  y: number;
  mo: number;
  d: number;
  wd: string;
  /** "14:00" */
  hm: string;
}

function kst(ms: number): Kst {
  const t = new Date(ms + KST);
  const two = (n: number) => String(n).padStart(2, '0');
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: WEEKDAY[t.getUTCDay()], hm: `${two(t.getUTCHours())}:${two(t.getUTCMinutes())}` };
}

/*
 * 방문자 화면의 일정 표기는 사이트 날짜 표기 하나(src/lib/tone.ts NOTATION · formatKoDate)와 같은 글자다(총괄 결정 2026-12-15, 채점 #143 남은 것 1~3):
 *   "1월 16일(토) 14:00–15:30" · 올해가 아니면 "2027년 1월 16일(토) 14:00–15:30" · 다른 날 끝 "… 23:00 – 1월 1일(토) 10:00"(끝의 연도는 시작과 다를 때).
 *   연도는 어디서나 "올해가 아니면"(NOTATION.dateOtherYear) — 올해 = 그 글자를 그리는 때(브라우저면 보는 때, 빌드 때 굳는 곳은 빌드 때).
 * formatKoDate 를 바로 부르지 않는 까닭: 이 파일은 통합 메인 첫 화면 스크립트에 들어가는데, formatKoDate(날짜 읽기 정규식 포함)를 묶으면
 *   첫 화면 JS 가 23.6 → 25.2KB 로 상한 25KB 를 넘는다(scripts/check/budget.mjs). 그래서 일정 값(ISO 시각)만 받는 같은 규칙을 여기 두고,
 *   단위 시험(src/lib/__tests__/posts.test.ts)이 여러 시각에서 formatKoDate 와 글자가 같은지 대조한다(갈라지면 시험이 떨어진다).
 * 줄바꿈: 날짜 안(해 · 월 · 일 사이)은 줄바꿈 없는 공백(U+00A0), 같은 날 범위의 줄표 앞뒤는 단어 결합 문자(U+2060)로 묶는다.
 *   끊긴다면 날짜와 시각 사이 · 다른 날 범위의 "–" 뒤에서만(줄이 "–"로 시작하지 않게 앞은 U+00A0, global.css word-break: keep-all 과 함께).
 * 쓰는 곳: 설명회 카드(hub-data formatEventDate) · 상세 · 글 일정 상자 · 마감 글자 · 예약 고르기 칸 · 고른 설명회 줄(booking) · 창 안 예약 · 넘김 화면 설명회 장면.
 */
const NBSP = '\u00a0';
const WJ = '\u2060';

type Now = string | number | Date | undefined;

function nowYear(now: Now): number {
  const ms = now === undefined ? Date.now() : now instanceof Date ? now.getTime() : typeof now === 'number' ? now : Date.parse(now);
  return kst(Number.isFinite(ms) ? ms : Date.now()).y;
}

/**
 * 날짜(묶음 글자 — "일"과 "(요일)" 사이는 U+2060): "1월␣16일(토)"(␣ = U+00A0) · refYear 와 해가 다르면 "2027년 1월␣16일(토)".
 * "년" 뒤는 보통 공백 — 좁은 칸에서 "2027년 / 1월 16일(토)" 로 끊기게(묶으면 덩어리가 센터 메인 공지 가로 넘김 줄 320 · 340 · 360 상태 칸보다 넓어 "30일( / 수)" 처럼 안에서 접혔다, #147 재작업 1).
 */
const dayText = (k: Kst, refYear: number) => `${k.y !== refYear ? `${k.y}년 ` : ''}${k.mo}월${NBSP}${k.d}일${WJ}(${k.wd})`;

/** 화면 글자에서 줄바꿈 묶음 글자를 뺀 것(시험 · 비교용) */
export function plainWhen(s: string): string {
  return s.replace(/\u00a0/g, ' ').replace(/\u2060/g, '');
}

/**
 * 일시 한 줄(한국 시간). now: "올해"를 정하는 지금(기본 지금). 끝이 없거나 시작보다 앞서거나 같으면 시작만,
 * 같은 날이면 "14:00–15:30"(끝 시각이 같으면 시작만), 다른 날이면 "… 23:00 – 1월 1일(토) 10:00"(끊는 자리는 "–" 뒤).
 */
export function eventWhenText(e: Timing, now?: Now): string {
  const aMs = Date.parse(e.event_at);
  if (!Number.isFinite(aMs)) return '';
  const a = kst(aMs);
  const start = `${dayText(a, nowYear(now))} ${a.hm}`;
  const bMs = e.ends_at ? Date.parse(e.ends_at) : NaN;
  if (!Number.isFinite(bMs) || bMs <= aMs) return start;
  const b = kst(bMs);
  if (a.y === b.y && a.mo === b.mo && a.d === b.d) return b.hm === a.hm ? start : `${start}${WJ}–${WJ}${b.hm}`;
  return `${start}${NBSP}– ${dayText(b, a.y)} ${b.hm}`;
}

/** 상세 · 글 일정 상자 · 창 안 예약의 일시 — eventWhenText 와 같다(연도 규칙 하나) */
export function eventWhen(e: Timing, now?: Now): string {
  return eventWhenText(e, now);
}

/** 신청 마감 글자: "5월 13일(목) 마감"(그날 23:59 이면 날짜만) · "5월 15일(토) 10:30 마감". 신청 마감 칸이 없으면 null */
/**
 * 마감 글자의 연도(화면 통일 점검 2026-12-19 B-4, 총괄 결정 — 예전 2026-12-15 "일정 시작일과 같은 해면 생략"을 바꿈): 마감일의 해가 일정 시작일의 해와
 * 다르거나 올해가 아니면 연도를 붙인다(일정이 다른 해일 때 "5월 13일(수) 마감"만으로는 어느 해인지 헷갈림). 시작일을 모르면 "올해가 아니면 연도".
 * 길어진 "2027년 1월 15일(금) 마감"은 "년" 뒤에서 끊길 수 있다(dayText) — 카드 신청 줄은 두 줄까지(card-event.css · events-card.css).
 */
export function applyUntilText(e: Pick<PostEvent, 'apply_until'> & { event_at?: string }, now?: Now): string | null {
  if (!e.apply_until) return null;
  const ms = Date.parse(e.apply_until);
  if (!Number.isFinite(ms)) return null;
  const k = kst(ms);
  const startMs = e.event_at ? Date.parse(e.event_at) : NaN;
  // 시작일과 해가 다르면 연도를 꼭 붙인다(ref 를 마감 해가 아닌 값으로), 같으면 "올해가 아니면"
  const ref = Number.isFinite(startMs) && kst(startMs).y !== k.y ? k.y + 1 : nowYear(now);
  return k.hm === '23:59' ? `${dayText(k, ref)} 마감` : `${dayText(k, ref)} ${k.hm} 마감`;
}

/**
 * 상자 머리 · 카드 신청 줄의 상태 글자. "신청 받는 중 ·" 은 한 덩어리, 시각이 있으면 "마감"은 시각에 붙인다(U+00A0). 시각이 없으면 날짜 덩어리와 "마감" 사이는
 * 끊길 수 있다 — 붙이면 센터 메인 공지 가로 넘김 줄 320(상태 칸 85px)에서 "7월 9일(목) 마감" 덩어리가 칸보다 넓어 "마/감" 으로 접혔다(#147). 카드 신청 줄은 단추를 오른쪽에 두고
 * 문구가 두 줄이며 줄 길이를 고르게(text-wrap: balance) 해 "신청 받는 중 ·" 뒤에서 끊긴다 — events-card.css · card-event.css, 총괄 결정 event-row.
 * 날짜 덩어리 안은 끊기지 않는다(dayText). 시각까지 붙은 마감은 320 에서 날짜와 시각 사이도 끊길 수 있다.
 */
export function eventStateText(e: Pick<PostEvent, 'apply_until'> & { event_at?: string }, state: EventState): string {
  if (state === 'past') return '끝난 행사입니다';
  if (state === 'closed') return '신청 마감';
  const until = applyUntilText(e);
  return until ? `신청${NBSP}받는${NBSP}중${NBSP}· ${until.replace(/(\d:\d\d) 마감$/, `$1${NBSP}마감`)}` : '신청 받는 중';
}

/**
 * 마감 · 끝난 뒤 안내 한 줄(설명회 · 간담회 · 행사 모두 받침 없는 말이라 "는").
 * short: 바로 아래 일정 목록 링크가 있는 칸(일정 상세)은 첫 문장만 — 같은 말을 두 번 하지 않는다(PR #279 채점 권고 3).
 */
export function eventNoteText(e: Pick<PostEvent, 'kind'>, state: EventState, short = false): string | null {
  const tail = short ? '' : ` ${state === 'past' ? '다음' : '다른'} 설명회·간담회·행사 일정은 일정 목록에서 보실 수 있습니다.`;
  if (state === 'past') return `이 ${EVENT_KIND_LABEL[e.kind]}는 끝났습니다.${tail}`;
  if (state === 'closed') return `신청이 마감되었습니다.${tail}`;
  return null;
}

/** 설명회 참석 예약 주소(T3 예약 양식, docs/02 의 ?type=&center= 에 일정 id). 통합 일정은 센터를 넘기지 않는다(양식에서 고름). */
export function eventReserveHref(e: Pick<PostEvent, 'id' | 'center_id'>): string {
  const params = new URLSearchParams({ type: 'event', event: e.id });
  if (e.center_id) params.set('center', e.center_id);
  return `/reserve/?${params.toString()}`;
}

/** 끝난 · 마감된 뒤 "일정 보기" 링크(원장님 결정 2026-12-07: 지금 있는 통합 설명회 목록, 2026-12-18 행사 포함) */
export const EVENTS_LIST_HREF = '/events/';
/**
 * 일정 목록 이름 하나(총괄 결정 2026-12-18 다듬기 7차 3-5): 목록 제목 · 링크 · 머리 메뉴(src/lib/site.ts HUB_NAV) · 검색용 제목이 같은 이름.
 * 공지 분류 이름 "설명회 및 간담회"(posts.ts NOTICE_KINDS, 원장님 확정)는 다른 것이라 바꾸지 않는다.
 */
export const EVENTS_LIST_TITLE = '설명회·간담회·행사 일정';
export const EVENTS_LIST_LABEL = `${EVENTS_LIST_TITLE} 보기`;

/**
 * 일정 목록 주소: 센터 일정이면 그 센터로 거른 목록(/events/?center=송도 id — 통합 일정도 함께 보이는 지금 규칙 그대로), 통합 일정 · 모름은 전체.
 * 센터 화면(센터 첫 화면 · 센터 글 · 창 안 예약)에서 가는 "설명회·간담회·행사 일정 보기"가 쓴다(총괄 결정 2026-12-18 다듬기 7차 3-4).
 */
export function eventsListHref(centerId?: string | null): string {
  return centerId ? `${EVENTS_LIST_HREF}?center=${encodeURIComponent(centerId)}` : EVENTS_LIST_HREF;
}
export const RESERVE_LABEL = '참석 예약';
export const RESERVE_TITLE = '참석 예약';
export const RESERVE_TEXT = '미리 신청해 주시면 좋습니다. 회원가입 없이도 신청하실 수 있습니다.';
/** 글 머리의 끝남 표시 */
export const ENDED_TAG = '끝남';
/** 브라우저가 다시 읽었더니 일정이 없을 때(내려감 · 지워짐) 상태 글자 · 안내 한 줄 */
export const EVENT_GONE_STATE = '공개 끝남';
export const EVENT_GONE_NOTE = '공개가 끝난 일정입니다. 다른 설명회·간담회·행사 일정은 일정 목록에서 보실 수 있습니다.';
/** 바로 아래 일정 목록 링크가 있는 칸(일정 상세)의 공개 끝남 안내 — 첫 문장만 */
export const EVENT_GONE_NOTE_SHORT = '공개가 끝난 일정입니다.';

/**
 * 일정 상자 · 아래 칸이 그릴 수 있는 글자를 굵기별로(정적 글 페이지의 글 전용 작은 글꼴, src/lib/post-fonts.ts · PostFonts.astro).
 * 브라우저가 다시 판정해 상태가 바뀌어도(신청 중 · 마감 · 끝남 · 공개 끝남) 같은 글꼴로 그리도록 모든 상태의 글자를 넣는다.
 * 굵기는 PostArticle.astro 의 일정 상자 CSS 와 맞춘다: text 400 · medium 500(종류 · 장소 · 대상) · bold 600 이상(일시 · 마감 상태 · 버튼 · 예약 상자 제목).
 * 공용 글꼴 조각(src/styles/fonts.css)을 첫 그리기 전에 여러 개 받지 않게 한다(채점 stage5 8-1: 231 · 234 LCP 3.8~4.6s 의 원인).
 */
export function eventGlyphs(e: PostEvent): { text: string; medium: string; bold: string } {
  const states: EventState[] = ['open', 'closed', 'past'];
  const target = eventTargetText(e) ?? '';
  const enr = e.enrolled_only ? `${ENROLLED_BADGE} ${enrolledNoticeText(e.kind)}` : '';
  return {
    text: ['일시 장소 대상', eventStateText(e, 'open'), ...states.map((s) => eventNoteText(e, s) ?? ''), EVENT_GONE_NOTE, EVENTS_LIST_LABEL, RESERVE_TEXT, enr, '→'].join(' '),
    medium: [EVENT_KIND_LABEL[e.kind], e.location ?? '', target, enr].join(' '),
    bold: [eventWhen(e), eventStateText(e, 'closed'), eventStateText(e, 'past'), EVENT_GONE_STATE, RESERVE_LABEL, RESERVE_TITLE, enr].join(' '),
  };
}

// ── 그리기: 마크업 나무 → HTML 문자열 / DOM ─────────────

export interface EvNode {
  tag: string;
  attrs?: Record<string, string>;
  text?: string;
  children?: EvNode[];
}

const n = (tag: string, attrs: Record<string, string>, ...children: (EvNode | string)[]): EvNode => {
  if (children.length === 1 && typeof children[0] === 'string') return { tag, attrs, text: children[0] };
  return { tag, attrs, children: children.map((c) => (typeof c === 'string' ? { tag: '#text', text: c } : c)) };
};
const arrow = (): EvNode => n('span', { 'aria-hidden': 'true' }, '→');

/**
 * 일정 상자(글 본문 맨 위). data-ev="box" — 정적 글 페이지가 다시 판정할 때 이 칸을 바꾼다.
 * listLink: 마감 · 끝남 안내 아래에 일정 목록 링크 한 줄(일정 상세 쪽, PR #277 채점 권고 3). 이때 안내는 첫 문장만(링크가 "목록에서 확인"을 대신함, PR #279 채점 권고 3).
 * 글 안 상자는 글 맨 아래에 같은 링크(eventListLinkNode)가 있어 넣지 않는다.
 */
export function eventBoxNode(e: PostEvent, state: EventState, listLink = false): EvNode {
  const kind = EVENT_KIND_LABEL[e.kind];
  const row = (label: string, value: string, cls?: string): EvNode => n('div', {}, n('dt', {}, label), n('dd', cls ? { class: cls } : {}, value));
  const facts: EvNode[] = [row('일시', eventWhen(e), 'post-ev__when')];
  if (e.location) facts.push(row('장소', e.location));
  const target = eventTargetText(e);
  if (target) facts.push(row('대상', target));
  const headKids: EvNode[] = [n('span', { class: 'post-ev__kind' }, kind)];
  if (e.enrolled_only) headKids.push(n('span', { class: 'post-ev__enrolled' }, ENROLLED_BADGE));
  headKids.push(n('span', { class: 'post-ev__state' }, eventStateText(e, state)));
  const kids: EvNode[] = [n('p', { class: 'post-ev__head' }, ...headKids)];
  if (e.enrolled_only) kids.push(n('p', { class: 'post-ev__enrolled-note' }, enrolledNoticeText(e.kind)));
  kids.push(n('dl', { class: 'post-ev__facts' }, ...facts));
  if (state === 'open') {
    // 예약 행동 단추는 → 없음(→ 는 다른 쪽으로 넘어가는 더 보기 단추만 — 화면 통일 점검 2026-12-19 가1)
    kids.push(n('p', { class: 'post-ev__actions' }, n('a', { class: 'post-ev__btn', href: eventReserveHref(e) }, RESERVE_LABEL)));
  } else {
    kids.push(n('p', { class: 'post-ev__note' }, eventNoteText(e, state, listLink) ?? ''));
    if (listLink) kids.push(evListLine(e.center_id));
  }
  return n('section', { class: `post-ev post-ev--${state}`, 'data-ev': 'box', 'aria-label': `${kind} 안내` }, ...kids);
}

/** 일정 상자 안 안내 아래 일정 목록 링크 한 줄(일정 상세 쪽만) */
const evListLine = (centerId: string | null): EvNode => n('p', { class: 'post-ev__list' }, n('a', { href: eventsListHref(centerId) }, `${EVENTS_LIST_LABEL} `, arrow()));

/** 글 맨 아래 일정 목록 링크(마감 · 끝남 · 공개 끝남). data-ev="end" */
function eventListLinkNode(e: Pick<PostEvent, 'center_id'>): EvNode {
  return n('p', { class: 'post-ev-link', 'data-ev': 'end' }, n('a', { href: eventsListHref(e.center_id) }, `${EVENTS_LIST_LABEL} `, arrow()));
}

/** 글 맨 아래: 신청 중이면 예약 상자(학급개설안내 예약 상자와 같은 모양), 아니면 일정 목록 링크. data-ev="end" */
export function eventEndNode(e: PostEvent, state: EventState): EvNode {
  if (state === 'open') {
    return n(
      'div',
      { class: 'post-cta-box', 'data-ev': 'end' },
      n('div', { class: 'post-cta-box__text' }, n('p', { class: 'post-cta-box__t' }, RESERVE_TITLE), n('p', { class: 'post-cta-box__d' }, RESERVE_TEXT)),
      n('a', { class: 'post-cta-box__btn', href: eventReserveHref(e) }, RESERVE_LABEL),
    );
  }
  return eventListLinkNode(e);
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escText = (s: string) => s.replace(/[&<>]/g, (c) => ESC[c]);
const escAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

/** HTML 문자열(빌드). 브라우저 innerHTML 이 내는 모양과 같게 글자는 & < > 만, 속성은 " 까지 이스케이프한다. */
export function evHtml(node: EvNode): string {
  if (node.tag === '#text') return escText(node.text ?? '');
  const attrs = Object.entries(node.attrs ?? {})
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join('');
  const inner = node.text !== undefined ? escText(node.text) : (node.children ?? []).map(evHtml).join('');
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
}

/** DOM(브라우저, textContent 만) */
export function evDom(doc: Document, node: EvNode): Node {
  if (node.tag === '#text') return doc.createTextNode(node.text ?? '');
  const el = doc.createElement(node.tag);
  for (const [k, v] of Object.entries(node.attrs ?? {})) el.setAttribute(k, v);
  if (node.text !== undefined) el.textContent = node.text;
  else el.append(...(node.children ?? []).map((c) => evDom(doc, c)));
  return el;
}

/**
 * 정적 글 페이지 · 설명회 상세의 브라우저 다시 판정: 빌드 때 그린 일정 상자 · 아래 칸을 지금 시각으로 다시 그린다.
 * 칸이 없으면(빌드 때 일정을 못 읽음) 본문 맨 앞 · 맨 뒤에 넣는다 — 새로 그린 글과 같은 자리.
 */
export function redrawEvent(body: HTMLElement, e: PostEvent, state: EventState): void {
  redrawEventBox(body, e, state);
  const end = evDom(body.ownerDocument, eventEndNode(e, state));
  const oldEnd = body.querySelector('[data-ev="end"]');
  if (oldEnd) oldEnd.replaceWith(end);
  else body.append(end);
}

/**
 * 다시 읽은 결과가 빈 응답(일정이 내려감 · 지워짐)일 때: 빌드 때 그린 일정 상자의 참석 예약 단추를 없애고
 * 상태를 "공개 끝남"으로, 아래 칸은 일정 목록 링크로 바꾼다. 일시 · 장소 줄은 그대로 둔다. 상자가 없으면(빌드 때 못 읽음) 그대로.
 * centerId: 빌드 때 일정의 센터(센터 일정이면 그 센터로 거른 목록, 다듬기 7차 3-4).
 */
export function markEventGone(body: HTMLElement, centerId?: string | null): void {
  const doc = body.ownerDocument;
  if (!markEventBoxGone(body)) return;
  const end = evDom(doc, eventListLinkNode({ center_id: centerId ?? null }));
  const oldEnd = body.querySelector('[data-ev="end"]');
  if (oldEnd) oldEnd.replaceWith(end);
  else body.append(end);
}

/**
 * 일정 상자만 다시 그린다(일정 상세 쪽 — 글 아래 칸이 없음, hub/EventDetail.astro · 바로 보기 창 posts/event-recheck.ts recheckDetail).
 * 상자가 없으면 host 맨 앞에 넣는다. 글 안 상자와 같은 부품(eventBoxNode, 화면 통일 점검 2026-12-19 가2).
 * 다시 그린 상자가 빌드 때 상자와 같으면 바꾸지 않는다 — 바꾸면 상자의 큰 글자(일시 줄)가 조회 뒤에 새로 그려져
 * 첫 큰 그림(LCP)이 그만큼 늦어졌다(PR #277 채점 권고 1: 일정 상세 LCP 1.96 → 2.6초).
 */
export function redrawEventBox(host: HTMLElement, e: PostEvent, state: EventState): void {
  // data-ev-list 가 있는 칸(일정 상세)은 마감 · 끝남 안내 아래 일정 목록 링크까지 — 빌드 때 상자와 같은 모양
  const box = evDom(host.ownerDocument, eventBoxNode(e, state, host.hasAttribute('data-ev-list')));
  const old = host.querySelector('[data-ev="box"]');
  if (old?.isEqualNode(box)) return;
  if (old) old.replaceWith(box);
  else host.prepend(box);
}

/** 일정 상자를 "공개 끝남"으로(참석 예약 단추를 빼고 안내 한 줄). 일시 · 장소 줄은 그대로. 상자가 없으면 false */
export function markEventBoxGone(host: HTMLElement): boolean {
  const doc = host.ownerDocument;
  const box = host.querySelector<HTMLElement>('[data-ev="box"]');
  if (!box) return false;
  box.setAttribute('class', 'post-ev post-ev--closed');
  const st = box.querySelector('.post-ev__state');
  if (st) st.textContent = EVENT_GONE_STATE;
  box.querySelector('.post-ev__actions')?.remove();
  let note = box.querySelector('.post-ev__note');
  if (!note) {
    note = doc.createElement('p');
    note.setAttribute('class', 'post-ev__note');
    box.append(note);
  }
  note.textContent = host.hasAttribute('data-ev-list') ? EVENT_GONE_NOTE_SHORT : EVENT_GONE_NOTE;
  // 일정 상세 칸: 안내 아래 일정 목록 링크(이미 있으면 그대로 — 공개가 끝나 센터를 모르면 전체 목록)
  if (host.hasAttribute('data-ev-list') && !box.querySelector('.post-ev__list')) box.append(evDom(doc, evListLine(null)));
  return true;
}
