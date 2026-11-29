/**
 * 센터 페이지의 Supabase 조회(읽기 전용). 클라이언트는 src/lib/supabase.ts 의 getSupabase()만 쓴다.
 * 설정이 없으면(null) 조회하지 않고 { ok: false, reason: 'unconfigured' } 를 돌려 빈 상태를 보여 준다.
 * 방문자(anon)는 RLS 로 is_visible 행만 보지만, 같은 브라우저에 관리자가 로그인해 있어도
 * 숨긴 글이 공개 화면에 나오지 않도록 is_visible 조건을 함께 건다.
 * supabase-js 는 첫 화면 JS 를 키우지 않도록 처음 조회할 때 동적 import 한다(docs/09, src/lib/lazy-data.ts — 통합 메인 hub-data.ts 와 같은 방식).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { lazySupabase } from '../../../lib/lazy-data';
import type { CourseStatus, EventRow, NoticeRow, ResultRow, Subject } from './format';

export type Loaded<T> = { ok: true; data: T } | { ok: false; reason: 'unconfigured' | 'error' };

export const PAGE_SIZE = 20;

export interface CourseRow {
  id: string;
  subject: Subject;
  title: string;
  target: string | null;
  period: string | null;
  schedule: string | null;
  status: CourseStatus;
}

export interface CourseDetail extends CourseRow {
  fee: number | null;
  capacity: number | null;
}

export interface ExamRow {
  id: string;
  subject: Subject;
  school: string;
  exam: string;
  title: string;
  published_at: string;
}

export interface ExamDetail extends ExamRow {
  body: string | null;
  file_url: string | null;
}

export interface TimetableRow {
  id: string;
  subject: Subject | null;
  term: string;
  file_url: string | null;
  body: string | null;
}

export interface NoticeDetail extends NoticeRow {
  body: string;
}

export interface EventDetail extends EventRow {
  location: string | null;
  body: string | null;
  capacity: number | null;
}

export interface ReviewRow {
  id: string;
  subject: Subject | null;
  body: string;
  author_display: string | null;
}

type Query<T> = PromiseLike<{ data: T | null; error: unknown }>;

async function client(): Promise<SupabaseClient | null> {
  return lazySupabase();
}

async function run<T>(build: (sb: SupabaseClient) => Query<T>): Promise<Loaded<T>> {
  let sb: SupabaseClient | null;
  try {
    sb = await client();
  } catch {
    return { ok: false, reason: 'error' };
  }
  if (!sb) return { ok: false, reason: 'unconfigured' };
  try {
    const { data, error } = await build(sb);
    if (error || data === null) return { ok: false, reason: 'error' };
    return { ok: true, data };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

function first<T>(loaded: Loaded<T[]>): Loaded<T | null> {
  return loaded.ok ? { ok: true, data: loaded.data[0] ?? null } : loaded;
}

/** 이 센터 + 통합(center_id null) 글 */
const centerOrHub = (centerId: string) => `center_id.eq.${centerId},center_id.is.null`;

export function loadResults(centerId: string): Promise<Loaded<ResultRow[]>> {
  return run((sb) =>
    sb.from('results').select('year,category,count').eq('center_id', centerId).eq('is_visible', true),
  );
}

export function loadCourses(centerId: string): Promise<Loaded<CourseRow[]>> {
  return run((sb) =>
    sb
      .from('courses')
      .select('id,subject,title,target,period,schedule,status')
      .eq('center_id', centerId)
      .eq('is_visible', true)
      .order('sort_order'),
  );
}

export async function loadCourse(centerId: string, id: string): Promise<Loaded<CourseDetail | null>> {
  return first(
    await run<CourseDetail[]>((sb) =>
      sb
        .from('courses')
        .select('id,subject,title,target,period,schedule,status,fee,capacity')
        .eq('center_id', centerId)
        .eq('is_visible', true)
        .eq('id', id)
        .limit(1),
    ),
  );
}

/** page 0 부터. 다음 쪽이 있는지 알기 위해 한 개 더 받는다. */
export async function loadExams(centerId: string, page: number, size = PAGE_SIZE): Promise<Loaded<{ rows: ExamRow[]; more: boolean }>> {
  const from = page * size;
  const loaded = await run<ExamRow[]>((sb) =>
    sb
      .from('exam_analyses')
      .select('id,subject,school,exam,title,published_at')
      .eq('center_id', centerId)
      .eq('is_visible', true)
      .order('published_at', { ascending: false })
      .range(from, from + size),
  );
  return loaded.ok ? { ok: true, data: { rows: loaded.data.slice(0, size), more: loaded.data.length > size } } : loaded;
}

export async function loadExam(centerId: string, id: string): Promise<Loaded<ExamDetail | null>> {
  return first(
    await run<ExamDetail[]>((sb) =>
      sb
        .from('exam_analyses')
        .select('id,subject,school,exam,title,published_at,body,file_url')
        .eq('center_id', centerId)
        .eq('is_visible', true)
        .eq('id', id)
        .limit(1),
    ),
  );
}

/** 최신 학기 시간표들(과목별 여러 장일 수 있음) */
export async function loadLatestTimetables(centerId: string): Promise<Loaded<TimetableRow[]>> {
  const loaded = await run<(TimetableRow & { created_at: string })[]>((sb) =>
    sb
      .from('timetables')
      .select('id,subject,term,file_url,body,created_at')
      .eq('center_id', centerId)
      .eq('is_visible', true)
      .order('created_at', { ascending: false })
      .limit(20),
  );
  if (!loaded.ok) return loaded;
  const term = loaded.data[0]?.term;
  return { ok: true, data: loaded.data.filter((r) => r.term === term) };
}

/**
 * 공지·설명회를 합친 목록의 앞 (page+1)×size 개를 위해 두 표에서 각각 그만큼(+1) 받는다.
 * 글 수가 많지 않은 센터 사이트라 단순한 방식을 쓴다.
 */
export async function loadNewsSources(
  centerId: string,
  count: number,
): Promise<Loaded<{ notices: NoticeRow[]; events: EventRow[] }>> {
  const [notices, events] = await Promise.all([
    run<NoticeRow[]>((sb) =>
      sb
        .from('notices')
        .select('id,title,created_at,pinned')
        .or(centerOrHub(centerId))
        .eq('is_visible', true)
        .order('pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(count + 1),
    ),
    run<EventRow[]>((sb) =>
      sb
        .from('events')
        .select('id,title,event_at')
        .or(centerOrHub(centerId))
        .eq('is_visible', true)
        .order('event_at', { ascending: false })
        .limit(count + 1),
    ),
  ]);
  if (!notices.ok) return notices;
  if (!events.ok) return events;
  return { ok: true, data: { notices: notices.data, events: events.data } };
}

export async function loadNotice(centerId: string, id: string): Promise<Loaded<NoticeDetail | null>> {
  return first(
    await run<NoticeDetail[]>((sb) =>
      sb
        .from('notices')
        .select('id,title,created_at,pinned,body')
        .or(centerOrHub(centerId))
        .eq('is_visible', true)
        .eq('id', id)
        .limit(1),
    ),
  );
}

export async function loadEvent(centerId: string, id: string): Promise<Loaded<EventDetail | null>> {
  return first(
    await run<EventDetail[]>((sb) =>
      sb
        .from('events')
        .select('id,title,event_at,location,body,capacity')
        .or(centerOrHub(centerId))
        .eq('is_visible', true)
        .eq('id', id)
        .limit(1),
    ),
  );
}

export async function loadReviews(centerId: string, page: number, size = PAGE_SIZE): Promise<Loaded<{ rows: ReviewRow[]; more: boolean }>> {
  const from = page * size;
  const loaded = await run<ReviewRow[]>((sb) =>
    sb
      .from('reviews')
      .select('id,subject,body,author_display')
      .eq('center_id', centerId)
      .eq('is_visible', true)
      .order('created_at', { ascending: false })
      .range(from, from + size),
  );
  return loaded.ok ? { ok: true, data: { rows: loaded.data.slice(0, size), more: loaded.data.length > size } } : loaded;
}
