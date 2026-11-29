/** 예약함·수강신청 화면 설정(docs/08). 칸 이름은 supabase/schema.sql 과 같다. */
import type { AdminContext } from '../boot';
import { formatDate, formatDateTime, formatPhone } from '../dom';
import {
  APPLICATION_STATUS,
  INQUIRY_KIND,
  INQUIRY_STATUS,
  INQUIRY_SUBJECT,
  labelOf,
  METHOD,
  SUBJECT,
} from '../labels';
import { mountSubmissions, type Submission, type SubmissionConfig } from '../submissions';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

interface EventRef {
  title?: string;
  event_at?: string;
}
interface CourseRef {
  title?: string;
  subject?: string;
  center_id?: string;
}

const eventOf = (row: Submission): EventRef | null => (row.events as EventRef | null) ?? null;
const courseOf = (row: Submission): CourseRef => (row.courses as CourseRef | null) ?? {};

function preferred(row: Submission): string {
  return [row.preferred_date ? formatDate(str(row.preferred_date)) : '', str(row.preferred_time)].filter(Boolean).join(' ');
}

export const inquiriesConfig: SubmissionConfig = {
  table: 'inquiries',
  noun: '예약',
  select: '*, events(title,event_at)',
  centerColumn: 'center_id',
  statuses: INQUIRY_STATUS,
  memoColumn: 'admin_memo',
  filters: async () => [{ column: 'kind', label: '종류', options: [...INQUIRY_KIND] }],
  centerOf: (row) => str(row.center_id) || null,
  card: (row) => ({
    subtitle: labelOf(INQUIRY_KIND, str(row.kind)),
    badges: [],
    meta: [
      [str(row.school), str(row.grade)].filter(Boolean).join(' '),
      preferred(row) ? `희망 ${preferred(row)}` : '',
      `접수 ${formatDateTime(str(row.created_at))}`,
    ],
  }),
  details: (row, ctx) => {
    const ev = eventOf(row);
    return [
      ['센터', ctx.centerName(str(row.center_id))],
      ['종류', labelOf(INQUIRY_KIND, str(row.kind))],
      ...(ev ? ([['설명회', `${ev.title ?? ''} (${formatDateTime(ev.event_at)})`]] as [string, string][]) : []),
      ['과목', labelOf(INQUIRY_SUBJECT, str(row.subject))],
      ['방식', labelOf(METHOD, str(row.method))],
      ['희망 일시', preferred(row)],
      ['학생', str(row.student_name)],
      ['학교', str(row.school)],
      ['학년', str(row.grade)],
      ['학부모 연락처', formatPhone(str(row.parent_phone))],
      ['문의 내용', str(row.message)],
      ['접수', formatDateTime(str(row.created_at))],
      ['개인정보 동의', row.privacy_agreed === true ? '동의함' : '—'],
    ];
  },
  csv: {
    filename: 'inquiries',
    header: ['접수일시', '센터', '종류', '상태', '학생', '학교', '학년', '학부모 연락처', '과목', '방식', '희망일', '희망시간', '설명회', '문의 내용', '관리자 메모'],
    row: (r, ctx) => [
      formatDateTime(str(r.created_at)),
      ctx.centerName(str(r.center_id)),
      labelOf(INQUIRY_KIND, str(r.kind)),
      labelOf(INQUIRY_STATUS, r.status),
      r.student_name,
      str(r.school),
      str(r.grade),
      formatPhone(r.parent_phone),
      labelOf(INQUIRY_SUBJECT, str(r.subject)),
      labelOf(METHOD, str(r.method)),
      str(r.preferred_date),
      str(r.preferred_time),
      eventOf(r)?.title ?? '',
      str(r.message),
      str(r.admin_memo),
    ],
  },
  emptyText: '조건에 맞는 예약이 없습니다.',
};

async function courseOptions(ctx: AdminContext) {
  let q = ctx.supabase.from('courses').select('id,title,subject,center_id').order('subject').order('sort_order');
  if (ctx.scope) q = q.eq('center_id', ctx.scope);
  const { data } = await q;
  const courses = (data ?? []) as { id: string; title: string; subject: string; center_id: string }[];
  return courses.map((c) => ({
    value: c.id,
    label: `${ctx.scope ? '' : `${ctx.centerName(c.center_id)} · `}${labelOf(SUBJECT, c.subject)} · ${c.title}`,
  }));
}

export const applicationsConfig: SubmissionConfig = {
  table: 'course_applications',
  noun: '수강신청',
  select: '*, courses!inner(title,subject,center_id)',
  centerColumn: 'courses.center_id',
  statuses: APPLICATION_STATUS,
  filters: async (ctx) => [{ column: 'course_id', label: '강좌', options: await courseOptions(ctx) }],
  centerOf: (row) => courseOf(row).center_id ?? null,
  card: (row) => ({
    subtitle: courseOf(row).title ?? '강좌',
    badges: [labelOf(SUBJECT, courseOf(row).subject)],
    meta: [[str(row.school), str(row.grade)].filter(Boolean).join(' '), `접수 ${formatDateTime(str(row.created_at))}`],
  }),
  details: (row, ctx) => [
    ['센터', ctx.centerName(courseOf(row).center_id)],
    ['강좌', `${labelOf(SUBJECT, courseOf(row).subject)} · ${courseOf(row).title ?? ''}`],
    ['학생', str(row.student_name)],
    ['학교', str(row.school)],
    ['학년', str(row.grade)],
    ['학부모 연락처', formatPhone(str(row.parent_phone))],
    ['요청 사항', str(row.memo)],
    ['접수', formatDateTime(str(row.created_at))],
    ['개인정보 동의', row.privacy_agreed === true ? '동의함' : '—'],
  ],
  csv: {
    filename: 'course-applications',
    header: ['접수일시', '센터', '과목', '강좌', '상태', '학생', '학교', '학년', '학부모 연락처', '요청 사항'],
    row: (r, ctx) => [
      formatDateTime(str(r.created_at)),
      ctx.centerName(courseOf(r).center_id),
      labelOf(SUBJECT, courseOf(r).subject),
      courseOf(r).title ?? '',
      labelOf(APPLICATION_STATUS, r.status),
      r.student_name,
      str(r.school),
      str(r.grade),
      formatPhone(r.parent_phone),
      str(r.memo),
    ],
  },
  emptyText: '조건에 맞는 수강신청이 없습니다.',
};

export const inquiriesScreen = (body: HTMLElement, ctx: AdminContext) => mountSubmissions(body, ctx, inquiriesConfig);
export const applicationsScreen = (body: HTMLElement, ctx: AdminContext) => mountSubmissions(body, ctx, applicationsConfig);
