/**
 * 글 틀 등록부 + 틀 공통 그리기(설계안 s6Vq3Tn8Bh2Kd9M 3절 · 5절 · 기술 부록 T5, 원장님 승인 2026-12-05).
 *
 * posts 의 template(틀 코드 8종)과 template_data(jsonb, supabase/review-flow.sql 묶음 B)를 화면 조각으로 바꾸는 길은 이 파일 하나다.
 *   ① 사이트를 만들 때 정적 글 페이지(PostArticle.astro → postToHtml, 문자열 이스케이프)
 *   ② 공개 직후 임시 주소 …/view/?no= (PostArticle.astro 브라우저 스크립트 → renderPost, textContent)
 *   ③ 관리자 미리보기(②와 같은 페이지를 iframe 으로 연다, src/lib/admin/editor/preview.ts)
 * 세 곳 모두 postBlocks()(자료 → 블록 목록) 하나를 거치고, 블록을 HTML 문자열 / DOM 으로 내는 두 출력이 같은 마크업을 낸다
 * (src/lib/__tests__/posts.test.ts 가 두 출력의 같은 마크업을, src/components/posts/tests/posts.e2e.mjs 가 세 길의 같은 마크업을 시험한다).
 *
 * 틀 자료가 모양에 맞지 않으면 틀 요소를 그리지 않고 본문만 그린다(화면을 깨뜨리지 않음). 무엇이 맞지 않는지는
 * validateTemplate() 의 problems 로 관리자 화면에 보인다. 입력을 멋대로 고쳐 쓰지 않는다(시간 17:30 · 학년 초5 형식이 아니면 알린다).
 *
 * 자료 모양을 정한 틀: class_open(학급개설안내), newsletter(소식지 — 자료 모양 · 검증 · 화면은 post-newsletter.ts).
 * 자료 없는 틀(본문만): general_notice · admission_story · class_look · study_note.
 * 설명회·간담회(event_notice): 일시 · 장소 · 대상 · 종류는 연결된 일정(posts.event_id → events)에서 읽고(값을 두 곳에 두지 않음),
 *   글의 자료는 "다루는 내용" 목록 { topics: 글자 60자 × 0~10 } 뿐이다. 일정 판정 · 표시는 post-event.ts(5단계 화면 ③).
 *   세 그리기 길은 RenderInput.event 로 일정을 넘긴다(빌드: posts-build.ts builtPostEvent, 임시 주소: posts-data.ts fetchPostEvent,
 *   미리보기: 부모 창이 넘긴 글의 event). 입력은 data 'event_notice' — 일정 칸 검증 src/lib/admin/post-event-input.ts, 입력 화면 src/lib/admin/screens/write.ts.
 * 등록만 한 틀(자료 모양은 뒤 단계): result_news — 이 틀의 글은 지금 글 모양으로 본문만 그린다.
 * 소식지는 운영실 입력 화면(4단계-다, src/lib/admin/editor/newsletter.ts)이 붙어 data 가 'newsletter' 다(글 만들기에서 고를 수 있다).
 * 검증 · 그리기는 data 와 무관하게 틀 코드로 고른다.
 * 틀 코드 · 영역 짝은 DB 제약 posts_template_type_check 와 같아야 한다. 틀은 만든 뒤 바꿀 수 없다(트리거 posts_template_lock).
 */
import { TEMPLATE_CODES, isTemplateCode, type Post, type PostImage, type TemplateCode } from './posts.ts';
import {
  blocksDom,
  blocksToHtml,
  escapeHtml,
  figureDom,
  figureHtml,
  parseBody,
  remainingImages,
  tableDom,
  tableHtml,
  type Block,
  type Inline,
} from './post-body.ts';
import {
  newsletterNode,
  newsletterSummary,
  newsletterTexts,
  nlDom,
  nlHtml,
  validateNewsletter,
  type NewsletterData,
  type NlNode,
} from './post-newsletter.ts';
import { textProblem } from './text-guard.ts';
import { eventBoxNode, eventEndNode, eventState, evDom, evHtml, type EvNode, type PostEvent } from './post-event.ts';

// ── 등록부 ──────────────────────────────────────────────

// 틀 코드 목록(TEMPLATE_CODES · TemplateCode · isTemplateCode)은 posts.ts 에 있다(방문자 조회가 등록부를 끌어오지 않게). 여기서 다시 내보낸다.
export { TEMPLATE_CODES, isTemplateCode, type TemplateCode };

/**
 * 입력 모양: none = 본문만 쓰는 틀, pending = 입력 화면 준비 중(글 만들기에서 고를 수 없음), class_open = 반 목록,
 * newsletter = 소식지(달 · 주차 · 공휴일 · 일정 · 납부 · 소식 카드, 입력 화면 src/lib/admin/editor/newsletter.ts),
 * event_notice = 설명회·간담회 안내 글(일정 1건과 짝, 틀 자료 { topics }, 검증 src/lib/admin/post-event-input.ts)
 */
export type TemplateDataKind = 'none' | 'pending' | 'class_open' | 'newsletter' | 'event_notice';

export interface TemplateField {
  key: string;
  label: string;
  required: boolean;
  /** 형식 설명(관리자 화면 도움말 · 문서) */
  format: string;
  max?: number;
}

export interface TemplateDef {
  code: TemplateCode;
  /** 틀 이름(설계안 3절) */
  label: string;
  /** 올라가는 영역: notice = 공지사항, story = 센터 이야기 */
  type: 'notice' | 'story';
  /** 글 페이지 분류 자리에 보일 이름. 글에 분류가 없을 때만 쓴다(공지사항은 분류 칸을 비워 둔다). */
  categoryLabel: string | null;
  data: TemplateDataKind;
  /** 자료 칸(반 한 줄의 칸). none · pending 은 빈 목록 */
  fields: readonly TemplateField[];
}

export const SUBJECTS = ['수학', '과학'] as const;
export const DAYS = ['월', '화', '수', '목', '금', '토', '일'] as const;
/** 반 수 한도(입력 화면 · 검증) */
export const MAX_CLASSES = 20;

/** 학급개설안내 반 한 줄의 칸 */
export const CLASS_FIELDS: readonly TemplateField[] = [
  { key: 'name', label: '반 이름', required: true, format: '글자 40자까지', max: 40 },
  { key: 'subject', label: '과목', required: true, format: '수학 · 과학 가운데 하나' },
  { key: 'grade', label: '대상 학년', required: true, format: '초5 · 중1 · 고1 형식, 범위는 초5~초6' },
  { key: 'days', label: '요일', required: true, format: '월~일 가운데 하나 이상' },
  { key: 'start_time', label: '시작 시간', required: true, format: '17:30 형식(24시간)' },
  { key: 'end_time', label: '끝 시간', required: false, format: '17:30 형식(24시간), 시작 시간보다 늦게' },
  { key: 'start_date', label: '개강일', required: false, format: '날짜(YYYY-MM-DD)' },
  { key: 'desc', label: '한 줄 설명', required: false, format: '글자 60자까지', max: 60 },
];

export const TEMPLATES: Readonly<Record<TemplateCode, TemplateDef>> = {
  // 소식지: 자료 모양 · 화면은 post-newsletter.ts, 입력 화면은 src/lib/admin/editor/newsletter.ts(4단계-다). 분류 자리 "소식지"(시안 nl-b)
  newsletter: { code: 'newsletter', label: '소식지', type: 'notice', categoryLabel: '소식지', data: 'newsletter', fields: [] },
  class_open: { code: 'class_open', label: '학급개설안내', type: 'notice', categoryLabel: '학급 안내', data: 'class_open', fields: CLASS_FIELDS },
  // 설명회·간담회: 분류 자리 "설명회·행사"(시안 event-open). 자료 모양 · 그리기는 아래 validateEventNotice · postBlocks(일정은 post-event.ts)
  event_notice: { code: 'event_notice', label: '설명회·간담회', type: 'notice', categoryLabel: '설명회·행사', data: 'event_notice', fields: [] },
  general_notice: { code: 'general_notice', label: '일반 공지', type: 'notice', categoryLabel: null, data: 'none', fields: [] },
  result_news: { code: 'result_news', label: '실적 소식', type: 'story', categoryLabel: null, data: 'pending', fields: [] },
  admission_story: { code: 'admission_story', label: '입시정보', type: 'story', categoryLabel: null, data: 'none', fields: [] },
  class_look: { code: 'class_look', label: '수업 살펴보기', type: 'story', categoryLabel: null, data: 'none', fields: [] },
  study_note: { code: 'study_note', label: '우수 학습노트', type: 'story', categoryLabel: null, data: 'none', fields: [] },
};

/** 이 영역(공지사항 · 센터 이야기)에서 지금 고를 수 있는 틀: 자료 모양이 정해진 틀만(등록만 한 틀은 입력 칸이 없어 뺀다). */
export function templatesFor(type: Post['type']): TemplateDef[] {
  return TEMPLATE_CODES.map((c) => TEMPLATES[c]).filter((t) => t.type === type && templateReady(t.code));
}

/** 준비 중 틀 표시(틀 고르기 버튼) */
export const SOON_TEXT = '준비 중입니다';

/**
 * 이 틀로 지금 글을 쓸 수 있나 — 자료 모양이 정해진 틀만(data 가 'pending' 이면 "준비 중"). 틀 없는 글(null)은 쓸 수 있다.
 * 글 만들기 화면 진입 · 기기 보관본 이어 하기 · 저장 · 확인 요청 · 공개(글쓰기 화면 · 확인 대기 화면 포함)가 모두 이 함수 하나로 판정한다.
 */
export function templateReady(template: unknown): boolean {
  if (template === null || template === undefined) return true;
  return isTemplateCode(template) && TEMPLATES[template].data !== 'pending';
}

/** 준비 중 틀 글을 저장 · 확인 요청 · 공개하려 할 때의 안내(쓸 수 있으면 null) */
export function templateBlockText(template: unknown): string | null {
  if (templateReady(template)) return null;
  const label = isTemplateCode(template) ? TEMPLATES[template].label : String(template);
  return `${label} 틀은 준비 중이라 저장 · 확인 요청 · 공개할 수 없습니다.`;
}

/** 글 페이지 분류 자리: 글의 분류, 없으면 틀의 분류 이름 */
export function categoryLabel(post: Pick<Post, 'category' | 'template'>): string | null {
  return post.category ?? (post.template ? TEMPLATES[post.template].categoryLabel : null);
}

// ── 자료 모양 · 검증 ─────────────────────────────────────

export interface ClassRow {
  name: string;
  subject: string;
  grade: string;
  days: string[];
  start_time: string;
  end_time: string;
  start_date: string;
  desc: string;
}

export interface ClassOpenData {
  classes: ClassRow[];
}

export interface TemplateProblem {
  /** 몇 번째(1부터). 자료 전체 문제면 null */
  row: number | null;
  /** 무엇의 몇 번째인지(예: 일정 · 주차 · 소식 카드). 없으면 반 */
  item?: string;
  /** 칸 이름(예: 시작 시간). 자료 전체 문제면 null */
  field: string | null;
  message: string;
}

export type TemplateCheck =
  | { kind: 'plain' }
  | { kind: 'class_open'; ok: true; data: ClassOpenData; problems: [] }
  | { kind: 'class_open'; ok: false; data: null; problems: TemplateProblem[] }
  | { kind: 'newsletter'; ok: true; data: NewsletterData; problems: [] }
  | { kind: 'newsletter'; ok: false; data: null; problems: TemplateProblem[] };

const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const GRADE_ONE = '(?:초[1-6]|중[1-3]|고[1-3])';
const GRADE_RE = new RegExp(`^${GRADE_ONE}(?:~${GRADE_ONE})?$`);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const GRADE_ORDER = (g: string) => ({ 초: 0, 중: 6, 고: 9 })[g[0] as '초' | '중' | '고'] + Number(g.slice(1));

/**
 * 2027-06-07 → 6월 7일(월). 틀리면 null. 요일은 날짜만으로 셈(시간대와 무관).
 * refYear(글의 공개 연도)와 연도가 다르거나 refYear 가 없으면(공개 전 미리보기) 연도를 붙인다 → 2027년 6월 7일(월).
 * 지난해 날짜가 올해처럼 읽히지 않게 한다(2026-12-07 채점 R10). 오늘 날짜와 비교하지 않는다(빌드 · 대체 주소 · 미리보기가 같은 마크업을 내야 한다).
 */
export function classDate(iso: string, refYear?: number | null): string | null {
  const m = DATE_RE.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  const year = refYear === undefined || refYear === y ? '' : `${y}년 `;
  return `${year}${mo}월 ${d}일(${'일월화수목금토'[date.getUTCDay()]})`;
}

/** 공개 시각(ISO) → 한국 시간 연도. 없거나 틀리면 null. */
export function kstYear(iso: string | null | undefined): number | null {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? null : new Date(ms + 9 * 3600 * 1000).getUTCFullYear();
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function checkClass(raw: unknown, n: number, problems: TemplateProblem[]): ClassRow {
  const add = (field: string, message: string) => problems.push({ row: n, field, message });
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (r !== raw) add('반', '반 자료가 객체가 아닙니다.');
  const row: ClassRow = {
    name: str(r.name).trim(),
    subject: str(r.subject).trim(),
    grade: str(r.grade).trim(),
    days: Array.isArray(r.days) ? r.days.filter((d): d is string => typeof d === 'string').map((d) => d.trim()) : [],
    start_time: str(r.start_time).trim(),
    end_time: str(r.end_time).trim(),
    start_date: str(r.start_date).trim(),
    desc: str(r.desc).trim(),
  };
  for (const key of ['name', 'subject', 'grade', 'start_time', 'end_time', 'start_date', 'desc'] as const) {
    if (r[key] !== undefined && r[key] !== null && typeof r[key] !== 'string') add(fieldLabel(key), '글자가 아닙니다.');
  }
  // 보이지 않는 글자만 든 이름(빈 카드) · 글자 방향 제어 문자는 공개 버튼 검사와 같은 함수(text-guard.ts)로 본다.
  const nameProblem = textProblem(row.name, { required: true });
  if (nameProblem) add('반 이름', nameProblem);
  else if (row.name.length > 40) add('반 이름', `40자를 넘습니다(${row.name.length}자).`);
  const descProblem = textProblem(row.desc);
  if (descProblem) add('한 줄 설명', descProblem);
  if (!row.subject) add('과목', '비어 있습니다.');
  else if (!(SUBJECTS as readonly string[]).includes(row.subject)) add('과목', `"${row.subject}" — 수학 · 과학 가운데 하나여야 합니다.`);
  if (!row.grade) add('대상 학년', '비어 있습니다.');
  else if (!GRADE_RE.test(row.grade)) add('대상 학년', `"${row.grade}" — 초5 · 중1 형식, 범위는 초5~초6처럼 씁니다.`);
  else if (row.grade.includes('~')) {
    const [a, b] = row.grade.split('~');
    if (GRADE_ORDER(a) >= GRADE_ORDER(b)) add('대상 학년', `"${row.grade}" — 범위는 낮은 학년~높은 학년 순서로 씁니다.`);
  }
  if (r.days !== undefined && !Array.isArray(r.days)) add('요일', '요일 목록이 아닙니다.');
  else if (Array.isArray(r.days) && r.days.some((d) => typeof d !== 'string')) add('요일', '글자가 아닌 값이 들어 있습니다.');
  if (!row.days.length) add('요일', '하나 이상 고르세요.');
  else {
    const bad = row.days.filter((d) => !(DAYS as readonly string[]).includes(d));
    if (bad.length) add('요일', `"${bad.join(', ')}" — 월~일 가운데에서 고릅니다.`);
    if (new Set(row.days).size !== row.days.length) add('요일', '같은 요일이 두 번 들어 있습니다.');
  }
  if (!row.start_time) add('시작 시간', '비어 있습니다.');
  else if (!TIME_RE.test(row.start_time)) add('시작 시간', `"${row.start_time}" — 17:30 형식(24시간)으로 씁니다.`);
  if (row.end_time) {
    if (!TIME_RE.test(row.end_time)) add('끝 시간', `"${row.end_time}" — 17:30 형식(24시간)으로 씁니다.`);
    else if (TIME_RE.test(row.start_time) && row.end_time <= row.start_time) add('끝 시간', '시작 시간보다 늦어야 합니다.');
  }
  if (row.start_date && !classDate(row.start_date)) add('개강일', `"${row.start_date}" — 날짜가 아닙니다.`);
  if (row.desc.length > 60) add('한 줄 설명', `60자를 넘습니다(${row.desc.length}자).`);
  if (/\n/.test(row.desc) || /\n/.test(row.name)) add(/\n/.test(row.name) ? '반 이름' : '한 줄 설명', '줄바꿈 없이 한 줄로 씁니다.');
  return row;
}

function fieldLabel(key: string): string {
  return CLASS_FIELDS.find((f) => f.key === key)?.label ?? key;
}

export function validateClassOpen(value: unknown): TemplateCheck {
  const problems: TemplateProblem[] = [];
  const whole = (message: string) => problems.push({ row: null, field: null, message });
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    whole('틀 자료가 없습니다. 반을 하나 이상 넣으세요.');
    return { kind: 'class_open', ok: false, data: null, problems };
  }
  const list = (value as Record<string, unknown>).classes;
  if (!Array.isArray(list) || list.length === 0) whole('반을 하나 이상 넣으세요.');
  else if (list.length > MAX_CLASSES) whole(`반은 ${MAX_CLASSES}개까지 넣을 수 있습니다(지금 ${list.length}개).`);
  const classes = Array.isArray(list) ? list.slice(0, MAX_CLASSES).map((c, i) => checkClass(c, i + 1, problems)) : [];
  if (problems.length) return { kind: 'class_open', ok: false, data: null, problems };
  return { kind: 'class_open', ok: true, data: { classes }, problems: [] };
}

/** 설명회·간담회 안내 글 "다루는 내용" 한도 */
export const MAX_TOPICS = 10;
export const TOPIC_MAX = 60;
export const TOPICS_HEADING = '다루는 내용';

export interface EventNoticeData {
  topics: string[];
}

/**
 * 설명회·간담회 안내 글의 틀 자료 { topics: 글자 60자 × 0~10 }. 자료가 없으면(null) 다루는 내용 없음.
 * 일시 · 장소 · 대상 · 종류는 일정 표에만 있어 여기서 보지 않는다.
 */
export function validateEventNotice(value: unknown): { ok: true; data: EventNoticeData; problems: [] } | { ok: false; data: null; problems: TemplateProblem[] } {
  const problems: TemplateProblem[] = [];
  if (value === null || value === undefined) return { ok: true, data: { topics: [] }, problems: [] };
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push({ row: null, field: null, message: '틀 자료가 객체가 아닙니다.' });
    return { ok: false, data: null, problems };
  }
  const raw = (value as Record<string, unknown>).topics;
  if (raw === undefined || raw === null) return { ok: true, data: { topics: [] }, problems: [] };
  if (!Array.isArray(raw)) {
    problems.push({ row: null, item: TOPICS_HEADING, field: null, message: '목록이 아닙니다.' });
    return { ok: false, data: null, problems };
  }
  if (raw.length > MAX_TOPICS) problems.push({ row: null, item: TOPICS_HEADING, field: null, message: `${MAX_TOPICS}개까지 넣을 수 있습니다(지금 ${raw.length}개).` });
  const topics = raw.map((v, i) => {
    const add = (message: string) => problems.push({ row: i + 1, item: '내용', field: null, message });
    if (typeof v !== 'string') {
      add('글자가 아닙니다.');
      return '';
    }
    const s = v.trim();
    const bad = textProblem(s, { required: true });
    if (bad) add(bad);
    else if (s.length > TOPIC_MAX) add(`${TOPIC_MAX}자를 넘습니다(${s.length}자).`);
    else if (/\n/.test(s)) add('줄바꿈 없이 한 줄로 씁니다.');
    return s;
  });
  if (problems.length) return { ok: false, data: null, problems };
  return { ok: true, data: { topics }, problems: [] };
}

/**
 * 글의 틀 자료 검사. 틀이 없거나 자료 없는 틀 · 등록만 한 틀이면 plain(본문만).
 * newsletter_month(posts 칸, 소식지 달의 1일)를 주면 소식지 자료의 달과 같은지도 본다(방문자 조회는 이 칸을 받지 않아 보지 않는다).
 */
export function validateTemplate(post: Pick<Post, 'template' | 'template_data'> & { newsletter_month?: string | null }): TemplateCheck {
  if (!post.template) return { kind: 'plain' };
  if (post.template === 'newsletter') {
    const r = validateNewsletter(post.template_data, post.newsletter_month ?? null);
    return r.ok ? { kind: 'newsletter', ok: true, data: r.data, problems: [] } : { kind: 'newsletter', ok: false, data: null, problems: r.problems };
  }
  if (TEMPLATES[post.template].data === 'class_open') return validateClassOpen(post.template_data);
  return { kind: 'plain' };
}

/** 문제 한 줄: "2번째 반 · 시작 시간: …" · "3번째 일정 · 종류: …" · "수강료 납부 · 문구: …" */
export function problemLine(p: TemplateProblem): string {
  const where = [p.row ? `${p.row}번째 ${p.item ?? '반'}` : (p.item ?? ''), p.field ?? ''].filter(Boolean).join(' · ');
  return where ? `${where}: ${p.message}` : p.message;
}

export { newsletterEventCount, newsletterSummary, newsletterTitle } from './post-newsletter.ts';

/**
 * 목록 · RSS · 검색 설명에 쓸 요약. 소식지는 자료에서 만든 문장("송도센터 2027년 5월 소식지 — 주요 일정 7건", AI 없음 — post-newsletter.ts newsletterSummary 한 함수)이 글의 요약 칸보다 앞선다.
 * 그 밖의 글 · 자료가 모양에 맞지 않는 소식지는 글의 요약 칸 그대로(없으면 null → 지금 규칙대로 본문 앞부분).
 */
export function templateSummary(post: Pick<Post, 'template' | 'template_data' | 'summary'>, centerName: string | null): string | null {
  if (post.template === 'newsletter') {
    const r = validateNewsletter(post.template_data);
    if (r.ok) return newsletterSummary(r.data, centerName);
  }
  return post.summary;
}

/** 틀 자료 안의 글자(공개 버튼 자동 검사 · 배포 검사가 함께 본다). 칸 이름 → 글자. 모양이 틀려도 글자 칸은 모두 낸다. */
export function templateTexts(post: Pick<Post, 'template' | 'template_data'>): { label: string; text: string }[] {
  if (post.template === 'newsletter') return newsletterTexts(post.template_data);
  if (post.template === 'event_notice') {
    const list = post.template_data && Array.isArray((post.template_data as Record<string, unknown>).topics)
      ? ((post.template_data as Record<string, unknown>).topics as unknown[])
      : [];
    return [{ label: TOPICS_HEADING, text: list.map(str).filter((s) => s.trim() !== '').join('\n') }];
  }
  if (!post.template || TEMPLATES[post.template].data !== 'class_open') return [];
  const list = post.template_data && Array.isArray((post.template_data as Record<string, unknown>).classes)
    ? ((post.template_data as Record<string, unknown>).classes as unknown[])
    : [];
  const rows = list.map((c) => (c && typeof c === 'object' ? (c as Record<string, unknown>) : {}));
  const join = (key: string) => rows.map((r) => str(r[key])).filter((s) => s.trim() !== '').join('\n');
  return [
    { label: '반 이름', text: join('name') },
    { label: '반 한 줄 설명', text: join('desc') },
    { label: '반 과목 · 학년', text: [join('subject'), join('grade')].filter(Boolean).join('\n') },
  ];
}

// ── 그리기: 자료 → 블록 목록 ──────────────────────────────

/** 틀 요소: 진단 테스트 예약 상자(시안 class-open). 링크는 지금 사이트의 예약 길(reserveHref). */
export type CtaBlock = { t: 'cta'; title: string; text: string; label: string; href: string };
/** 틀 요소: 반 정보 표 — 본문 표(post-body.ts tableHtml/tableDom)와 같은 마크업에 class 하나(post-table--classes)만 더한다. */
export type ClassesBlock = { t: 'classes'; table: Extract<Block, { t: 'table' }> };
/** 틀 요소: 소식지(한눈에 · 달력 · 주차별 일정 · 소식 카드) — 마크업 나무 하나(post-newsletter.ts)를 두 출력이 같은 마크업으로 낸다. */
export type NewsletterBlock = { t: 'newsletter'; node: NlNode };
/** 틀 요소: 설명회·간담회 일정 상자 · 맨 아래 예약 상자/일정 링크(post-event.ts 마크업 나무) */
export type EventBlock = { t: 'event'; node: EvNode };
export type PostBlock = Block | CtaBlock | ClassesBlock | NewsletterBlock | EventBlock;

export const CLASS_TABLE_CLASS = 'post-table--classes';

export const CLASS_HEAD = ['반', '과목 · 대상', '요일', '시간', '개강일'] as const;
export const CLASS_HEADING = '개설 반';
export const RESERVE_CTA = {
  title: '진단 테스트 예약',
  text: '반을 정하기 전에 지금 수준을 확인합니다. 회원가입 없이 예약할 수 있습니다.',
  label: '진단 테스트 예약',
} as const;

const t = (v: string): Inline[] => (v ? [{ t: 'text', v }] : []);

/** 반 목록 → 본문 표 블록(post-body.ts 표, 휴대폰은 반마다 카드). 첫 칸: 반 이름(굵게) + 줄바꿈 + 한 줄 설명. */
export function classTable(data: ClassOpenData, refYear: number | null = null): Extract<Block, { t: 'table' }> {
  return {
    t: 'table',
    head: CLASS_HEAD.map((x) => t(x)),
    rows: data.classes.map((c) => [
      c.desc ? [{ t: 'strong', c: t(c.name) }, { t: 'br' }, ...t(c.desc)] : [{ t: 'strong', c: t(c.name) }],
      t(`${c.subject} · ${c.grade}`),
      t(c.days.join(' · ')),
      t(c.end_time ? `${c.start_time}–${c.end_time}` : c.start_time),
      t(c.start_date ? (classDate(c.start_date, refYear) ?? '') : ''),
    ]),
  };
}

export interface RenderInput {
  template: Post['template'];
  template_data: Post['template_data'];
  body: string | null | undefined;
  images?: readonly PostImage[];
  /** 공개 시각 — 개강일 연도 표시 기준(classDate). 없으면(공개 전) 연도를 붙인다 */
  published_at?: string | null;
  /** 설명회·간담회 안내 글의 짝 일정(post-event.ts). 없으면(못 읽음) 일정 상자 없이 본문 · 다루는 내용만 */
  event?: PostEvent | null;
}

export interface RenderOptions {
  /** 진단 테스트 예약 주소(지금 글 페이지의 예약 링크와 같은 값) */
  reserveHref: string;
  /** 센터 이름(소식지 "○월 소식" 위 작은 글자). 통합 글이면 null */
  centerName?: string | null;
  /** 일정 상태 판정 시각(ms). 기본 지금. 빌드는 빌드 시각으로 그리고, 정적 페이지가 브라우저에서 다시 판정한다 */
  now?: number;
}

export interface Rendered {
  blocks: PostBlock[];
  /** 본문에 놓이지 않은 본문 이미지(본문 아래에 붙음) */
  gallery: PostImage[];
  /** 틀이 예약 상자를 그렸으면 true(글 아래 기본 예약 한 줄은 숨긴다) */
  cta: boolean;
  check: TemplateCheck;
}

/** 글 한 건 → 블록 목록. 세 그리기 길(빌드 · 임시 주소 · 미리보기)이 모두 이 함수를 거친다. */
export function postBlocks(post: RenderInput, options: RenderOptions): Rendered {
  const images = post.images ?? [];
  const { blocks, placed } = parseBody(post.body, images);
  const gallery = remainingImages(images, placed);
  const check = validateTemplate(post);
  if (check.kind === 'newsletter' && check.ok) {
    return { blocks: [...blocks, { t: 'newsletter', node: newsletterNode(check.data, options.centerName ?? null) }], gallery, cta: false, check };
  }
  if (post.template === 'event_notice') return { ...eventBlocks(blocks, post, options), gallery, check };
  if (check.kind !== 'class_open' || !check.ok) return { blocks, gallery, cta: false, check };
  const out: PostBlock[] = [
    ...blocks,
    { t: 'h', level: 2, c: t(CLASS_HEADING) },
    { t: 'classes', table: classTable(check.data, kstYear(post.published_at)) },
    { t: 'cta', ...RESERVE_CTA, href: options.reserveHref },
  ];
  return { blocks: out, gallery, cta: true, check };
}

/**
 * 설명회·간담회 안내 글: [일정 상자] + 본문 + [다루는 내용] + [예약 상자 또는 일정 목록 링크](시안 event-open · event-past).
 * 일정이 없으면(못 읽음) 일정 상자 · 아래 칸 없이 본문과 다루는 내용만(아래 기본 예약 한 줄이 보인다). 다루는 내용 자료가 틀리면 그 목록만 뺀다.
 */
function eventBlocks(body: Block[], post: RenderInput, options: RenderOptions): { blocks: PostBlock[]; cta: boolean } {
  const topics = validateEventNotice(post.template_data);
  const list: PostBlock[] = topics.ok && topics.data.topics.length
    ? [{ t: 'h', level: 2, c: t(TOPICS_HEADING) }, { t: 'list', ordered: false, items: topics.data.topics.map((x) => t(x)) }]
    : [];
  const e = post.event;
  if (!e) return { blocks: [...body, ...list], cta: false };
  const state = eventState(e, options.now ?? Date.now());
  return {
    blocks: [{ t: 'event', node: eventBoxNode(e, state) }, ...body, ...list, { t: 'event', node: eventEndNode(e, state) }],
    cta: true,
  };
}

// ── 출력 1: HTML 문자열(빌드) ─────────────────────────────

function ctaHtml(b: CtaBlock): string {
  return (
    `<div class="post-cta-box"><div class="post-cta-box__text"><p class="post-cta-box__t">${escapeHtml(b.title)}</p>` +
    `<p class="post-cta-box__d">${escapeHtml(b.text)}</p></div>` +
    `<a class="post-cta-box__btn" href="${escapeHtml(b.href)}">${escapeHtml(b.label)} <span aria-hidden="true">→</span></a></div>`
  );
}

export function postBlocksToHtml(blocks: readonly PostBlock[]): string {
  return blocks
    .map((b) =>
      b.t === 'cta'
        ? ctaHtml(b)
        : b.t === 'event'
          ? evHtml(b.node)
        : b.t === 'newsletter'
          ? nlHtml(b.node)
          : b.t === 'classes'
          ? tableHtml(b.table).replace('<table class="post-table"', `<table class="post-table ${CLASS_TABLE_CLASS}"`)
          : blocksToHtml([b]),
    )
    .join('\n');
}

/** 빌드 시 정적 페이지용: 본문(틀 요소 포함) HTML + 본문 아래 이미지 + 예약 상자를 그렸는지 */
export function postToHtml(post: RenderInput, options: RenderOptions): { body: string; gallery: string; cta: boolean; check: TemplateCheck } {
  const r = postBlocks(post, options);
  return {
    body: postBlocksToHtml(r.blocks),
    gallery: r.gallery.map((img) => figureHtml({ src: img.url, alt: img.alt, width: img.width, height: img.height })).join('\n'),
    cta: r.cta,
    check: r.check,
  };
}

// ── 출력 2: DOM(브라우저, textContent 만) ─────────────────

function ctaDom(doc: Document, b: CtaBlock): HTMLElement {
  const el = (tag: string, cls: string, text?: string) => {
    const e = doc.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el('div', 'post-cta-box');
  const text = el('div', 'post-cta-box__text');
  text.append(el('p', 'post-cta-box__t', b.title), el('p', 'post-cta-box__d', b.text));
  const a = el('a', 'post-cta-box__btn', `${b.label} `) as HTMLAnchorElement;
  a.setAttribute('href', b.href);
  const arrow = doc.createElement('span');
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '→';
  a.append(arrow);
  box.append(text, a);
  return box;
}

export function postBlocksDom(doc: Document, blocks: readonly PostBlock[]): HTMLElement[] {
  return blocks.map((b) => {
    if (b.t === 'cta') return ctaDom(doc, b);
    if (b.t === 'event') return evDom(doc, b.node) as HTMLElement;
    if (b.t === 'newsletter') return nlDom(doc, b.node);
    if (b.t === 'classes') {
      const table = tableDom(doc, b.table);
      table.setAttribute('class', `post-table ${CLASS_TABLE_CLASS}`);
      return table;
    }
    return blocksDom(doc, [b])[0];
  });
}

/** 임시 주소 · 미리보기: 본문(body)과 본문 아래 이미지(gallery) 칸을 채운다. */
export function renderPost(body: HTMLElement, gallery: HTMLElement | null, post: RenderInput, options: RenderOptions): Rendered {
  const doc = body.ownerDocument;
  const r = postBlocks(post, options);
  body.replaceChildren(...postBlocksDom(doc, r.blocks));
  gallery?.replaceChildren(...r.gallery.map((img) => figureDom(doc, { src: img.url, alt: img.alt, width: img.width, height: img.height })));
  return r;
}
