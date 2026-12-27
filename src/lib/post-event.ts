/**
 * 설명회·간담회 일정(events) 판정 · 표시 공용 함수(글 자동화 5단계, 계획서 Ev5nT8qLw2Rk7Xc 1-J ③, docs/07 "설명회·간담회 일정(events)").
 *
 * 쓰는 곳: 안내 글(posts.template = 'event_notice')의 일정 상자 · 아래 일정 목록 링크(post-template.ts 가 세 그리기 길에 넘김),
 * 정적 글 페이지의 브라우저 다시 판정(PostArticle.astro), 설명회 상세(/events/{id}/ · /events/?id=, hub EventDetail.astro),
 * 예약 양식의 설명회 목록(src/lib/booking.ts). 관리자 화면도 이 파일을 가져다 쓴다(판정 · 글자를 두 곳에 두지 않는다).
 *
 * - 일시 · 장소 · 대상 · 종류는 일정 표에만 있다. 안내 글은 posts.event_id 로 연결된 일정을 읽는다(값을 두 곳에 두지 않음).
 * - 정원(capacity)은 방문자에게 보이지 않는다(원장님 결정 2026-12-07). 방문자 칸 목록(EVENT_PUBLIC_COLUMNS)에도 없다.
 * - 판정: 지난 행사 = 지금 >= (ends_at 없으면 event_at). 신청 가능 = 공개 · 미마감 · 지금 < (apply_until 없으면 event_at).
 *   최종 거절은 DB 시계(supabase/event-notice.sql 묶음 5E inquiries_event_guard). 이 판정은 방문자 기기 시계를 쓴다(안내용).
 * - 표시는 한국 시간(Asia/Seoul, UTC+9 고정 · 서머타임 없음)을 직접 셈한다 — Intl 을 쓰지 않아 기기 시간대 · 빌드 환경(Node)과
 *   브라우저의 글자가 같다.
 * - 그리기(일정 상자 · 글 아래 일정 목록 링크)는 ./post-event-box.ts.
 *
 * 이 파일은 다른 모듈을 import 하지 않는다(타입만)(정적 글 페이지 스크립트가 작게 받고, node --test 로 바로 시험한다).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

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

/** 카드 날짜 자리의 행사 날짜: "5월 15일(금)" · 올해가 아니면 "2099년 5월 15일(금)" */
export function eventDayText(e: Pick<PostEvent, 'event_at'>, now?: Now): string {
  return dayText(kst(Date.parse(e.event_at)), nowYear(now));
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

/** 상태 글을 [앞, 해가 붙은 날짜, 뒤]로 나눈다(홀수 번째가 날짜 — 없으면 글 그대로 하나). 그리는 쪽이 날짜를 .nb 로 묶는다 */
export const splitYearDate = (text: string): string[] => text.split(/(\d+년 \S+\s\S+)/);

/**
 * 마감 · 끝난 뒤 안내 한 줄(설명회 · 간담회 · 행사 모두 받침 없는 말이라 "는").
 * short: 바로 아래 일정 목록 링크가 있는 칸(일정 상세)은 첫 문장만 — 같은 말을 두 번 하지 않는다(PR #279 채점 권고 3).
 * center: 센터 화면이면 그 센터 id — 통합 일정표 대신 그 센터 공지사항을 가리킨다(eventsListLink).
 */
export function eventNoteText(e: Pick<PostEvent, 'kind'>, state: EventState, short = false, center: string | null = null): string | null {
  const word = state === 'past' ? '다음' : '다른';
  const tail = short ? '' : center ? ` ${word} 설명회·간담회·행사는 공지사항에서 보실 수 있습니다.` : ` ${word} 설명회·간담회·행사 일정은 일정 목록에서 보실 수 있습니다.`;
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

/** 센터 화면에서 다른 설명회 · 간담회 · 행사를 찾는 길의 이름(그 센터 공지사항 목록) */
export const CENTER_LIST_LABEL = '공지사항 전체 보기';
/** 센터 공지사항 목록에서 설명회 · 간담회 · 행사만 보는 주소(posts.ts NOTICE_KIND_EVENTS) */
export const centerEventsHref = (centerId: string): string => `/${encodeURIComponent(centerId)}/notices/?kind=events`;
/**
 * 마감 · 끝남 뒤 "다른 일정" 링크. 지금 화면이 센터 화면이면(center = 센터 id) 그 센터 공지사항 목록, 통합 화면이면 통합 일정표.
 * 센터에서 들어온 사람은 끝까지 그 센터 안에 머문다(원장님 결정 2026-12-24) — 일정의 센터가 아니라 "어느 화면에 그리는가"로 고른다.
 */
export function eventsListLink(center?: string | null): { href: string; label: string } {
  return center ? { href: `/${encodeURIComponent(center)}/notices/`, label: CENTER_LIST_LABEL } : { href: EVENTS_LIST_HREF, label: EVENTS_LIST_LABEL };
}
export const RESERVE_LABEL = '참석 예약';
/** 글 머리의 끝남 표시 */
export const ENDED_TAG = '끝남';
/** 브라우저가 다시 읽었더니 일정이 없을 때(내려감 · 지워짐) 상태 글자 · 안내 한 줄 */
export const EVENT_GONE_STATE = '공개 끝남';
export const EVENT_GONE_NOTE = '공개가 끝난 일정입니다. 다른 설명회·간담회·행사 일정은 일정 목록에서 보실 수 있습니다.';
export const EVENT_GONE_NOTE_CENTER = '공개가 끝난 일정입니다. 다른 설명회·간담회·행사는 공지사항에서 보실 수 있습니다.';
/** 바로 아래 일정 목록 링크가 있는 칸(일정 상세)의 공개 끝남 안내 — 첫 문장만 */
export const EVENT_GONE_NOTE_SHORT = '공개가 끝난 일정입니다.';

/**
 * 일정 상자 · 아래 칸이 그릴 수 있는 글자를 굵기별로(정적 글 페이지의 글 전용 작은 글꼴, src/lib/post-fonts.ts · PostFonts.astro).
 * 브라우저가 다시 판정해 상태가 바뀌어도(신청 중 · 마감 · 끝남 · 공개 끝남) 같은 글꼴로 그리도록 모든 상태의 글자를 넣는다.
 * 굵기는 PostArticle.astro 의 일정 상자 CSS 와 맞춘다: text 400 · medium 500(장소 · 대상) · bold 600 이상(종류 · 일시 · 마감 상태 · 버튼).
 * 공용 글꼴 조각(src/styles/fonts.css)을 첫 그리기 전에 여러 개 받지 않게 한다(채점 stage5 8-1: 231 · 234 LCP 3.8~4.6s 의 원인).
 */
export function eventGlyphs(e: PostEvent): { text: string; medium: string; bold: string } {
  const states: EventState[] = ['open', 'closed', 'past'];
  const target = eventTargetText(e) ?? '';
  const enr = e.enrolled_only ? `${ENROLLED_BADGE} ${enrolledNoticeText(e.kind)}` : '';
  return {
    text: ['일시 장소 대상', eventStateText(e, 'open'), ...states.map((s) => eventNoteText(e, s) ?? ''), EVENT_GONE_NOTE, EVENTS_LIST_LABEL, CENTER_LIST_LABEL, enr, '→'].join(' '),
    medium: [e.location ?? '', target, enr].join(' '),
    bold: [EVENT_KIND_LABEL[e.kind], eventWhen(e), eventStateText(e, 'closed'), eventStateText(e, 'past'), EVENT_GONE_STATE, RESERVE_LABEL, enr].join(' '),
  };
}

// ── 제목은 안내 글 제목 하나로 ─────────────────────────
// 일정과 안내 글에 제목을 따로 적으면 같은 설명회가 두 설명회로 보였다(구조 점검 2026-12-24 16번). 안내 글 제목을 고른 까닭: 문자 · 검색으로
// 받는 주소의 제목이고, 일정 카드를 누르면 열리는 화면의 제목이다. 쓰는 곳: 통합 일정 목록 · 첫 장면 일정 · 글 속 예약 창 · 예약 화면의 일정 고르기.
// 안내 글이 없거나 못 읽으면 일정 제목 그대로. 따로 파일을 두지 않는다 — 작은 조각이 하나 더 생겨 두 번 받는다(perf-budget).

export interface NoticeTitle {
  event_id: string | null;
  title: string;
}

/** 순수 함수 — 시험 src/lib/__tests__/notice-title.test.ts */
export function withNoticeTitles<T extends { id: string; title: string }>(events: readonly T[], notices: readonly Partial<NoticeTitle>[]): T[] {
  const titles = new Map<string, string>();
  for (const n of notices) {
    const title = typeof n.title === 'string' ? n.title.trim() : '';
    if (n.event_id && title && !titles.has(n.event_id)) titles.set(n.event_id, title);
  }
  return events.map((e) => (titles.has(e.id) ? { ...e, title: titles.get(e.id) as string } : e));
}

/** 발행된 안내 글의 일정 번호 · 제목(최근 1000개 — 일정 번호를 주소에 늘어놓지 않는다). id 를 주면 그 일정만. 실패하거나 늦으면(WAIT_MS) 빈 목록 — 제목 때문에 일정이 늦게 나오지 않게 */
const WAIT_MS = 3000;

export function fetchNoticeTitles(sb: Pick<SupabaseClient, 'from'>, id?: string): Promise<Partial<NoticeTitle>[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Partial<NoticeTitle>[]>((resolve) => (timer = setTimeout(() => resolve([]), WAIT_MS)));
  return Promise.race([read(sb, id), late]).finally(() => clearTimeout(timer));
}

async function read(sb: Pick<SupabaseClient, 'from'>, id?: string): Promise<Partial<NoticeTitle>[]> {
  try {
    const q = sb.from('posts').select('event_id,title').eq('status', 'published').eq('template', 'event_notice');
    const { data, error } = await (id ? q.eq('event_id', id) : q.not('event_id', 'is', null)).order('published_at', { ascending: false }).limit(1000);
    return error || !Array.isArray(data) ? [] : (data as Partial<NoticeTitle>[]);
  } catch {
    return [];
  }
}
