/**
 * 센터 페이지 표시용 순수 함수(브라우저·빌드 공통, DOM 없음).
 * tests/format.test.ts 가 가짜 데이터로 시험한다.
 */

export type Subject = 'math' | 'science';

export const SUBJECT_LABEL: Record<Subject, string> = { math: '수학', science: '과학' };

export type CourseStatus = 'open' | 'closing' | 'waitlist' | 'closed';

export const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  open: '모집중',
  closing: '마감임박',
  waitlist: '대기접수',
  closed: '마감',
};

/** 실적 카테고리(임시, docs/14 A-4). DB 에 다른 카테고리가 있으면 뒤에 붙인다. */
export const RESULT_CATEGORIES: readonly string[] = ['영재학교', '과학고', '영재교육원', '올림피아드'];

export interface ResultRow {
  year: number;
  category: string;
  count: number;
}

export interface ResultSummary {
  /** 가장 최근 연도. 실적이 없으면 null */
  year: number | null;
  /** total 이 null 이면 화면에 '—' (0 은 오해 방지를 위해 숫자로 쓰지 않는다, docs/11 4절) */
  items: { category: string; total: number | null }[];
}

export function summarizeResults(rows: readonly ResultRow[]): ResultSummary {
  const valid = rows.filter((r) => Number.isInteger(r.year) && typeof r.category === 'string');
  const year = valid.length ? Math.max(...valid.map((r) => r.year)) : null;
  const totals = new Map<string, number>();
  for (const r of valid) {
    if (r.year !== year) continue;
    const n = Number.isFinite(r.count) ? r.count : 0;
    totals.set(r.category, (totals.get(r.category) ?? 0) + n);
  }
  const extras = [...totals.keys()].filter((c) => !RESULT_CATEGORIES.includes(c)).sort();
  const items = [...RESULT_CATEGORIES, ...extras].map((category) => {
    const total = totals.get(category) ?? 0;
    return { category, total: total > 0 ? total : null };
  });
  return { year, items };
}

export function displayCount(total: number | null): string {
  return total === null ? '—' : String(total);
}

const KST_PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

const WEEKDAY_KO: Record<string, string> = {
  Sun: '일',
  Mon: '월',
  Tue: '화',
  Wed: '수',
  Thu: '목',
  Fri: '금',
  Sat: '토',
};

function kstParts(iso: string | null | undefined): Record<string, string> | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts: Record<string, string> = {};
  for (const p of KST_PARTS.formatToParts(date)) parts[p.type] = p.value;
  return parts;
}

/** 2026.11.29 (한국 시간 기준). 값이 없거나 틀리면 빈 문자열 */
export function formatDate(iso: string | null | undefined): string {
  const p = kstParts(iso);
  return p ? `${p.year}.${p.month}.${p.day}` : '';
}

/** 2026.11.29 (일) 14:00 */
export function formatDateTime(iso: string | null | undefined): string {
  const p = kstParts(iso);
  if (!p) return '';
  return `${p.year}.${p.month}.${p.day} (${WEEKDAY_KO[p.weekday] ?? p.weekday}) ${p.hour}:${p.minute}`;
}

/** datetime 속성용 ISO 문자열. 틀리면 null */
export function isoOrNull(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID.test(value);
}

/** http(s) 주소만 통과시킨다(javascript: 등 차단). */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

export function fileKind(url: string): 'image' | 'pdf' | 'other' {
  let pathname = url;
  try {
    pathname = new URL(url).pathname;
  } catch {
    // 상대 경로 등은 그대로 본다
  }
  const lower = pathname.toLowerCase();
  if (/\.(png|jpe?g|webp|avif|gif)$/.test(lower)) return 'image';
  if (lower.endsWith('.pdf')) return 'pdf';
  return 'other';
}

export type TextPart = { type: 'text'; value: string } | { type: 'link'; value: string; href: string };

const URL_IN_TEXT = /https?:\/\/[^\s<>"']+/g;
/** 문장 끝 구두점은 주소에서 뺀다. */
const TRAILING_PUNCT = /[.,;:!?)\]}'"」』）]+$/;

/**
 * 관리자 본문을 글자 조각과 링크 조각으로 나눈다. HTML 은 해석하지 않는다(화면에는 textContent 로 넣는다).
 * 줄바꿈은 그대로 두고 CSS white-space: pre-line 으로 보인다.
 */
export function linkifyParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_IN_TEXT)) {
    const start = m.index ?? 0;
    let raw = m[0];
    const trail = TRAILING_PUNCT.exec(raw);
    if (trail) raw = raw.slice(0, raw.length - trail[0].length);
    const href = safeHttpUrl(raw);
    if (!href || raw === '') continue;
    if (start > last) parts.push({ type: 'text', value: text.slice(last, start) });
    parts.push({ type: 'link', value: raw, href });
    last = start + raw.length;
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) });
  return parts;
}

export function courseWhen(period: string | null, schedule: string | null): string {
  const parts = [period, schedule].filter((v): v is string => Boolean(v && v.trim()));
  return parts.length ? parts.join(' · ') : '—';
}

export function reviewCaption(subject: string | null, author: string | null): string {
  const label = subject === 'math' || subject === 'science' ? SUBJECT_LABEL[subject] : null;
  return [label, author?.trim() || null].filter(Boolean).join(' · ');
}

/** 메타 설명용: 공백 정리 후 n자 */
export function excerpt(text: string | null | undefined, n = 80): string {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n)}…` : flat;
}

export interface NoticeRow {
  id: string;
  title: string;
  created_at: string;
  pinned: boolean | null;
}

export interface EventRow {
  id: string;
  title: string;
  event_at: string;
}

export type NewsKind = 'notice' | 'event';

export interface NewsItem {
  kind: NewsKind;
  id: string;
  title: string;
  /** 정렬·표시 기준 날짜: 공지=작성일, 설명회=일시 */
  date: string;
  pinned: boolean;
}

/** 설명회·공지를 한 목록으로: 고정 공지 먼저, 그다음 날짜 최신순. */
export function mergeNews(notices: readonly NoticeRow[], events: readonly EventRow[]): NewsItem[] {
  const items: NewsItem[] = [
    ...notices.map((n) => ({ kind: 'notice' as const, id: n.id, title: n.title, date: n.created_at, pinned: Boolean(n.pinned) })),
    ...events.map((e) => ({ kind: 'event' as const, id: e.id, title: e.title, date: e.event_at, pinned: false })),
  ];
  const time = (s: string) => {
    const t = new Date(s).getTime();
    return Number.isNaN(t) ? 0 : t;
  };
  return items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || time(b.date) - time(a.date));
}

export const NEWS_KIND_LABEL: Record<NewsKind, string> = { notice: '공지', event: '설명회' };

/** 상세 글 주소. 글은 브라우저에서 불러오므로 정적 페이지 하나에 ?id= 로 연다(PR 설명 참고). */
export function detailHref(
  centerId: string,
  kind: 'course' | 'exam' | NewsKind,
  id: string,
): string {
  const q = encodeURIComponent(id);
  switch (kind) {
    case 'course':
      return `/${centerId}/courses/view/?id=${q}`;
    case 'exam':
      return `/${centerId}/exams/view/?id=${q}`;
    default:
      return `/${centerId}/news/view/?kind=${kind}&id=${q}`;
  }
}
