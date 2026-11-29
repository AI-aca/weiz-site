/**
 * 목록형 관리 화면 설정(docs/08 메뉴 표). 칸 이름은 supabase/schema.sql 과 같다.
 */
import type { AdminContext, Mount } from '../boot';
import { formatDate, formatDateTime } from '../dom';
import { COURSE_STATUS, labelOf, RESULT_CATEGORY_HINTS, SUBJECT } from '../labels';
import { mountResource, type ResourceConfig, type Row } from '../resource';

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

const visible = { name: 'is_visible', label: '방문자 화면에 보이기', type: 'checkbox', defaultValue: true } as const;

export const coursesConfig: ResourceConfig = {
  table: 'courses',
  noun: '강좌',
  order: [
    { column: 'center_id', ascending: true },
    { column: 'subject', ascending: true },
    { column: 'sort_order', ascending: true },
    { column: 'created_at', ascending: true },
  ],
  pageSize: 200,
  reorder: { column: 'sort_order', groupBy: 'subject' },
  intro: '센터를 하나 고르면 과목 안에서 위/아래로 순서를 바꿀 수 있습니다. 마감 강좌에는 수강신청이 들어오지 않습니다.',
  filters: [{ column: 'subject', label: '과목', options: SUBJECT }],
  fields: [
    { name: 'subject', label: '과목', type: 'select', options: SUBJECT, required: true },
    { name: 'title', label: '강좌명', type: 'text', required: true, placeholder: '예: 고등수학(상) 완성반' },
    { name: 'target', label: '대상', type: 'text', placeholder: '예: 예비고1' },
    { name: 'period', label: '기간', type: 'text', placeholder: '예: 2027.01.05 ~ 02.27' },
    { name: 'schedule', label: '요일·시간', type: 'text', placeholder: '예: 월·수 18:00~21:00' },
    { name: 'fee', label: '교습비(원)', type: 'number', min: 0, help: '교습비 표시 방식은 아직 정해지지 않았습니다. 비워 두면 화면에 표시하지 않습니다.' },
    { name: 'capacity', label: '정원(명)', type: 'number', min: 0 },
    { name: 'status', label: '모집 상태', type: 'select', options: COURSE_STATUS, required: true, defaultValue: 'open' },
    visible,
  ],
  card: (row) => ({
    title: str(row.title),
    badges: [labelOf(SUBJECT, str(row.subject)), labelOf(COURSE_STATUS, str(row.status))],
    meta: [[str(row.target), str(row.schedule)].filter(Boolean).join(' · '), str(row.period)],
  }),
  emptyText: '등록된 강좌가 없습니다. "새 강좌"로 추가하세요.',
};

export const noticesConfig: ResourceConfig = {
  table: 'notices',
  noun: '공지',
  allowCommon: true,
  order: [
    { column: 'pinned', ascending: false },
    { column: 'created_at', ascending: false },
  ],
  fields: [
    { name: 'title', label: '제목', type: 'text', required: true, maxLength: 120 },
    {
      name: 'body',
      label: '본문',
      type: 'textarea',
      required: true,
      rows: 10,
      imageInsert: true,
      help: '글자만 입력합니다. HTML 태그는 그대로 글자로 보입니다.',
    },
    { name: 'pinned', label: '상단 고정', type: 'checkbox' },
    visible,
  ],
  beforeSave: (payload, isNew) => {
    if (!isNew) payload.updated_at = new Date().toISOString();
  },
  card: (row) => ({
    title: str(row.title),
    badges: [row.center_id === null ? '통합 공지' : '', row.pinned === true ? '상단 고정' : ''].filter(Boolean),
    meta: [`작성 ${formatDateTime(str(row.created_at))}`],
  }),
  emptyText: '등록된 공지가 없습니다.',
};

export const eventsConfig: ResourceConfig = {
  table: 'events',
  noun: '설명회',
  allowCommon: true,
  order: [{ column: 'event_at', ascending: false }],
  fields: [
    { name: 'title', label: '제목', type: 'text', required: true },
    { name: 'event_at', label: '일시', type: 'datetime', required: true },
    { name: 'location', label: '장소', type: 'text' },
    { name: 'capacity', label: '정원(명)', type: 'number', min: 0 },
    { name: 'body', label: '내용', type: 'textarea', rows: 8 },
    visible,
  ],
  card: (row) => {
    const at = str(row.event_at);
    const past = at !== '' && new Date(at).getTime() < Date.now();
    return {
      title: str(row.title),
      badges: [row.center_id === null ? '통합 설명회' : '', past ? '지난 설명회' : ''].filter(Boolean),
      meta: [formatDateTime(at), str(row.location), num(row.capacity) !== null ? `정원 ${num(row.capacity)}명` : ''],
    };
  },
  emptyText: '등록된 설명회가 없습니다.',
};

export const resultsConfig: ResourceConfig = {
  table: 'results',
  noun: '합격 실적',
  order: [
    { column: 'year', ascending: false },
    { column: 'category', ascending: true },
    { column: 'created_at', ascending: false },
  ],
  pageSize: 50,
  intro:
    '우리 센터 실적만 입력합니다(본사 실적 입력 금지). 통합 메인의 합계는 보이는 실적을 자동으로 더합니다. 숨긴 실적은 합계에서 빠집니다. 연도별 각주 문구는 저장할 칸이 정해지면 이 화면에 추가됩니다.',
  fields: [
    { name: 'year', label: '연도', type: 'number', required: true, min: 2000, placeholder: '예: 2026' },
    {
      name: 'category',
      label: '카테고리',
      type: 'text',
      required: true,
      datalist: RESULT_CATEGORY_HINTS,
      help: '카테고리 이름은 아직 확정 전입니다. 같은 이름으로 입력해야 합계가 묶입니다.',
    },
    { name: 'school', label: '학교', type: 'text', placeholder: '예: 경기과학고' },
    { name: 'count', label: '인원(명)', type: 'number', required: true, min: 1 },
    visible,
  ],
  card: (row) => ({
    title: `${num(row.year) ?? '—'} · ${str(row.category)}`,
    badges: [`${num(row.count) ?? 0}명`],
    meta: [str(row.school)],
  }),
  emptyText: '입력된 합격 실적이 없습니다.',
};

export const timetablesConfig: ResourceConfig = {
  table: 'timetables',
  noun: '시간표',
  order: [{ column: 'created_at', ascending: false }],
  fields: [
    { name: 'term', label: '학기명', type: 'text', required: true, placeholder: '예: 2027 겨울학기' },
    { name: 'subject', label: '과목', type: 'select', options: SUBJECT, emptyLabel: '두 과목 통합표' },
    { name: 'file_url', label: '시간표 파일(이미지 또는 PDF)', type: 'file', kind: 'timetables', accept: 'image/*,application/pdf' },
    { name: 'body', label: '설명', type: 'textarea', rows: 4 },
    visible,
  ],
  card: (row) => ({
    title: str(row.term),
    badges: [row.subject ? labelOf(SUBJECT, str(row.subject)) : '통합표', row.file_url ? '파일 있음' : '파일 없음'],
    meta: [`등록 ${formatDate(str(row.created_at))}`],
  }),
  emptyText: '등록된 시간표가 없습니다.',
};

export const examsConfig: ResourceConfig = {
  table: 'exam_analyses',
  noun: '내신분석',
  order: [{ column: 'published_at', ascending: false }],
  filters: [{ column: 'subject', label: '과목', options: SUBJECT }],
  fields: [
    { name: 'school', label: '학교', type: 'text', required: true, placeholder: '예: 송도중' },
    { name: 'exam', label: '시험', type: 'text', required: true, placeholder: '예: 2학기 기말' },
    { name: 'subject', label: '과목', type: 'select', options: SUBJECT, required: true },
    { name: 'title', label: '제목', type: 'text', required: true },
    { name: 'body', label: '본문', type: 'textarea', rows: 10 },
    { name: 'file_url', label: '첨부(이미지 또는 PDF)', type: 'file', kind: 'exams', accept: 'image/*,application/pdf' },
    visible,
  ],
  card: (row) => ({
    title: str(row.title),
    badges: [labelOf(SUBJECT, str(row.subject))],
    meta: [`${str(row.school)} · ${str(row.exam)}`, `게시 ${formatDate(str(row.published_at))}`],
  }),
  emptyText: '등록된 내신분석이 없습니다.',
};

export const reviewsConfig: ResourceConfig = {
  table: 'reviews',
  noun: '후기',
  order: [{ column: 'created_at', ascending: false }],
  intro: '작성자에게 동의를 받은 실제 후기만 등록합니다. 예시·가상 후기는 등록하지 않습니다.',
  createConsent: '작성자 동의를 받았습니다.',
  fields: [
    { name: 'body', label: '후기 본문', type: 'textarea', required: true, rows: 8 },
    { name: 'author_display', label: '작성자 표시', type: 'text', placeholder: '예: ○○중 2학년 김○○ 학부모', help: '이름은 가운데 글자를 ○로 가립니다.' },
    { name: 'subject', label: '과목', type: 'select', options: SUBJECT, emptyLabel: '과목 없음' },
    { name: 'is_featured', label: '통합 메인에 노출', type: 'checkbox' },
    visible,
  ],
  card: (row) => {
    const body = str(row.body);
    return {
      title: body.length > 60 ? `${body.slice(0, 60)}…` : body,
      badges: [row.subject ? labelOf(SUBJECT, str(row.subject)) : '', row.is_featured === true ? '메인 노출' : ''].filter(Boolean),
      meta: [str(row.author_display), `등록 ${formatDate(str(row.created_at))}`],
    };
  },
  emptyText: '등록된 후기가 없습니다.',
};

export function resourceScreen(config: ResourceConfig): Mount {
  return (body: HTMLElement, ctx: AdminContext) => mountResource(body, ctx, config);
}

export type { Row };
