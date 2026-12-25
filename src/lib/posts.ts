/**
 * 글(posts 표: 공지사항 · 센터 이야기 · 입시정보) 공용 규칙 — 원장님 결정(2026-11-30), docs/07 "posts", docs/02 주소.
 * 브라우저·빌드·관리자 화면이 함께 쓰는 순수 함수(DOM·Supabase 없음). 조회는 posts-data.ts, 본문 표시는 post-body.ts.
 *
 * 분류 목록은 이 파일 한 곳에서 관리한다. 이름을 바꾸거나 늘리면 이미 저장된 글의 분류 값은 그대로이므로
 * 관리자 화면에서 고쳐 저장하거나 SQL 로 한꺼번에 바꾼다.
 * 예외: '내신 우수자'(동의 확인이 필요한 분류)는 DB 제약(supabase/posts.sql posts_consent_check)과 같은 이름이어야 한다.
 */
import { BRAND } from './site.ts';
import { rosterOf, splitTableRow, tableSpans } from './body-table.ts';
import { COVER_PLAIN_COLUMN, coverPlainOf } from './cover-plain.ts';

export type PostType = 'notice' | 'story' | 'admission';
/** 임시저장 / 확인 대기 / 공개(supabase/review-flow.sql). 방문자 조회는 공개 글만 가져온다. */
export type PostStatus = 'draft' | 'pending' | 'published';

export const POST_TYPES: readonly PostType[] = ['notice', 'story', 'admission'];

export const POST_TYPE_LABEL: Record<PostType, string> = {
  notice: '공지사항',
  story: '센터 이야기',
  admission: '입시정보',
};

/**
 * 센터 이야기 분류(관리자가 고름). 틀 글(수업 살펴보기 · 우수 학습노트)은 틀의 분류 이름(post-template.ts categoryLabel)이 자동으로 들어간다.
 * '수업 모습'은 '수업 살펴보기'로 합쳤다(글 자동화 8단계 계획서 Nb3Vx8Qm2Tc6Lr9 1-C, 2026-12-09 — 그때 운영 DB 글 0건이라 옮길 값 없음).
 * 원장님 결정(2026-12-14): '학습노트' → '학습노트 및 우수일기', '센터 이모저모' 추가, '행사'는 공지사항 종류로 옮겨 센터 이야기 분류에서 뺐다
 * (그때 운영 DB 의 '행사' · '학습노트' 분류 글 0건이라 옮길 값 없음). '내신분석' · '내신 우수자'는 W-HUB 수신(whub-ingest)이 쓰는 이름이라 그대로 둔다.
 */
export const STORY_CATEGORIES: readonly string[] = ['내신분석', '내신 우수자', '수업 살펴보기', '학습노트 및 우수일기', '센터 이모저모'];

/** 입시정보 분류 — 기본값. 원장님 확정 전(docs/14). */
export const ADMISSION_CATEGORIES: readonly string[] = ['영재학교', '과학고', '영재교육원', '일반'];

/** 학생이 드러나는 분류: "본인·학부모 동의를 받았습니다" 확인이 있어야 발행된다(DB 제약과 같은 이름). */
export const CONSENT_CATEGORIES: readonly string[] = ['내신 우수자'];

export const CONSENT_LABEL = '본인·학부모 동의를 받았습니다.';

export function categoriesOf(type: PostType): readonly string[] {
  if (type === 'story') return STORY_CATEGORIES;
  if (type === 'admission') return ADMISSION_CATEGORIES;
  return [];
}

export function needsConsent(category: string | null | undefined): boolean {
  return Boolean(category && CONSENT_CATEGORIES.includes(category));
}

/** 종류별 범위 규칙(DB posts_scope_check 와 같다): 입시정보는 통합만, 센터 이야기는 센터만, 공지는 둘 다. */
export function scopeAllowed(type: PostType, centerId: string | null): boolean {
  if (type === 'admission') return centerId === null;
  if (type === 'story') return centerId !== null;
  return true;
}

/**
 * 글 틀 코드 9종(DB 제약 posts_template_type_check 와 같은 값 — supabase/review-flow.sql 묶음 B 8종 + supabase/admission-info.sql 묶음 IA admission_info). 틀 이름 · 영역 · 자료 모양 · 검증 · 그리기는 등록부 post-template.ts 에 있다.
 * 코드 목록만 여기 두는 까닭: toPost 가 틀 코드를 거를 때 등록부(그리기 코드 포함)를 끌어오지 않게 — 정적 글 페이지 스크립트가 커지지 않는다.
 */
export const TEMPLATE_CODES = [
  'newsletter',
  'class_open',
  'event_notice',
  'general_notice',
  'result_news',
  'admission_story',
  'class_look',
  'study_note',
  'admission_info',
] as const;
export type TemplateCode = (typeof TEMPLATE_CODES)[number];

export function isTemplateCode(v: unknown): v is TemplateCode {
  return typeof v === 'string' && (TEMPLATE_CODES as readonly string[]).includes(v);
}

export interface PostImage {
  url: string;
  alt: string;
  width?: number;
  height?: number;
  /**
   * 작은 판(긴 변 800px) 공개 주소. 관리자 사진 칸이 원본과 함께 만들어 올린다(계획서 Kc7Lq2Wx9Tn4Rb8 8-4).
   * 이름은 원본 {uuid}.webp 옆 {uuid}.w800.webp — 서버 AI 는 원본 꼴만 받는다. 없을 수 있다(옛 글 · 800px 이하 사진).
   */
  thumb?: string;
}

export interface PostFile {
  url: string;
  name: string;
}

export interface Post {
  id: number;
  type: PostType;
  center_id: string | null;
  category: string | null;
  title: string;
  summary: string | null;
  body: string;
  cover_url: string | null;
  images: PostImage[];
  attachments: PostFile[];
  pinned: boolean;
  status: PostStatus;
  published_at: string | null;
  updated_at: string | null;
  created_at: string | null;
  /** 글 틀(null = 직접 쓰기). 등록부·그리기는 post-template.ts */
  template: TemplateCode | null;
  /** 틀 자료(jsonb). 모양 검사는 post-template.ts validateTemplate — 맞지 않으면 본문만 그린다 */
  template_data: unknown;
  /** 설명회·간담회 안내 글(template = 'event_notice')의 짝 일정 id(events.id, supabase/event-notice.sql). 그 밖의 글은 null */
  event_id?: string | null;
  /** 소식지의 달(그 달 1일 'YYYY-MM-01'). 소식지가 아닌 글은 null */
  newsletter_month?: string | null;
}

/**
 * 목록·카드에 필요한 칸만. template 은 카드 종류 표시(cardLabel)에 쓴다 — 없으면 직접 쓴 글로 본다.
 * images · body 는 센터 이야기 카드 그림 칸(card-table.ts storyFace — 글 안 첫 사진 · 본문 표 미리보기)에 쓴다.
 * 센터 이야기 목록(STORY_LIST_COLUMNS)이 둘 다, 입시정보 목록(ADMISSION_LIST_COLUMNS)이 body 만 받는다. 공지 목록 조회에는 없다.
 */
export type PostSummary = Pick<
  Post,
  'id' | 'type' | 'center_id' | 'category' | 'title' | 'summary' | 'cover_url' | 'pinned' | 'published_at'
> & {
  template?: TemplateCode | null;
  event_id?: string | null;
  newsletter_month?: string | null;
  images?: PostImage[];
  body?: string;
  /** 대표 사진 위에 제목을 얹지 않는 글(켠 글에만 있음 — cover-plain.ts) */
  cover_plain?: true;
  /** 글이 아닌 카드의 주소(안내 글 없는 일정 — event-cards.ts). 있으면 postHref 가 그대로 쓴다 */
  href?: string;
};

/** event_id: 설명회·간담회 안내 글 카드의 신청 상태 · 마감일 · [참석 예약](계획서 Ux8Kd3Rp6Tn2Wq5 묶음 1, 칸은 이미 있음 — supabase/event-notice.sql) */
export const POST_LIST_COLUMNS = 'id,type,center_id,category,title,summary,cover_url,pinned,published_at,template,event_id';

/**
 * 공지 목록 칸: 소식지 카드의 사진 위 글자("2027년 1월", card-over.ts)에 newsletter_month 를 더 받는다. anon 은 이 칸을 이미 읽는다(supabase/review-flow.sql).
 * cover_plain: 사진 위에 제목을 얹지 않는 글인가(틀 자료에서 그 값만 — cover-plain.ts). 입시정보 목록도 받는다.
 */
export const NOTICE_LIST_COLUMNS = `${POST_LIST_COLUMNS},newsletter_month,${COVER_PLAIN_COLUMN}`;

/**
 * 센터 이야기 목록 칸: 카드 그림 칸(글 안 첫 사진 · 본문 표 미리보기 — card-table.ts)에 images · body 를 더 받는다.
 * POST_LIST_COLUMNS 는 그대로 둔다(공지 · 입시정보 목록 응답 크기는 그대로). anon 은 두 칸을 이미 읽는다(supabase/review-flow.sql).
 */
export const STORY_LIST_COLUMNS = `${POST_LIST_COLUMNS},images,body`;

/**
 * 입시정보 목록 칸(Item 159 2단계): 카드 그림 칸의 본문 표 미리보기(card-table.ts admissionTable)와 주제 기본 사진
 * (notice-photo.ts admissionTopic — 제목 · 요약 · 분류 · 본문 낱말)에 body 를 더 받는다. 글 안 사진(images)은 입시정보 카드에 쓰지 않는다.
 */
export const ADMISSION_LIST_COLUMNS = `${POST_LIST_COLUMNS},body,${COVER_PLAIN_COLUMN}`;

/**
 * 카드 종류 표시용 틀 분류 이름 — post-template.ts TEMPLATES[code].categoryLabel 과 같은 값(시험 posts.test.ts 가 맞춰 본다).
 * 목록 화면이 틀 등록부(그리기 코드 포함)를 끌어오지 않도록 이름만 여기 둔다.
 */
export const TEMPLATE_CARD_LABEL: Readonly<Record<TemplateCode, string | null>> = {
  newsletter: '소식지',
  class_open: '개강반',
  event_notice: '설명회·간담회·행사',
  general_notice: '일반 공지',
  result_news: null,
  admission_story: '입시정보',
  class_look: '수업 살펴보기',
  study_note: '학습노트 및 우수일기',
  admission_info: '입시정보',
};

/**
 * 공지사항 종류(원장님 결정 2026-12-14, 2026-12-17 설명회 · 간담회를 한 종류로 합침 — 순서 · 이름 그대로):
 * 소식지 / 설명회 및 간담회 / 개강반 / 행사 / 일반 공지. 주소 ?kind=열쇠.
 * - 틀로 나누고, 설명회·간담회·행사 안내 틀(event_notice) 글은 짝 일정의 종류(events.kind briefing · meeting · other)로 나눈다.
 *   짝 일정 briefing · meeting 은 둘 다 "설명회 및 간담회"(열쇠 briefing). 일정 자체의 종류(post-event.ts EVENT_KINDS)는 그대로 셋이다.
 *   짝 일정을 알 수 없는 글(event_id 없음 · 비공개 · 못 읽음)은 "행사".
 * - 틀 없는 글 · 그 밖의 틀(일반 공지 틀 포함)은 "일반 공지".
 * - 칩은 목록에 실제로 있는 종류만 보인다(PostList.astro). 예전 열쇠(?kind=event · newsletter · class · general)는 그대로 쓰이고
 *   (event 는 지금 "행사"), 칩에 없는 열쇠는 전체 목록으로 본다. 예전 간담회 열쇠 ?kind=meeting 은 briefing 으로 읽는다(normalizeNoticeKind).
 */
export type NoticeKindKey = 'newsletter' | 'briefing' | 'class' | 'event' | 'general';
/** 짝 일정 종류(post-event.ts EventKind 와 같은 값 — 이 파일이 post-event.ts 를 끌어오지 않게 글자로 받는다) */
type EventKindValue = 'briefing' | 'meeting' | 'other';

export const NOTICE_KINDS: readonly { key: NoticeKindKey; label: string; template: TemplateCode | null; eventKinds?: readonly EventKindValue[] }[] = [
  { key: 'newsletter', label: '소식지', template: 'newsletter' },
  { key: 'briefing', label: '설명회 및 간담회', template: 'event_notice', eventKinds: ['briefing', 'meeting'] },
  { key: 'class', label: '개강반', template: 'class_open' },
  { key: 'event', label: '행사', template: 'event_notice', eventKinds: ['other'] },
  { key: 'general', label: '일반 공지', template: null },
];

/** 예전 주소의 종류 열쇠 → 지금 열쇠(간담회 meeting 은 2026-12-17 설명회 및 간담회 briefing 으로 합침) */
const LEGACY_NOTICE_KINDS: Readonly<Record<string, NoticeKindKey>> = { meeting: 'briefing' };

/** 주소의 ?kind= 값을 지금 종류 열쇠로. 예전 열쇠는 바꾸고, 모르는 값 · 빈 값은 null(전체 목록) */
export function normalizeNoticeKind(raw: string | null | undefined): NoticeKindKey | null {
  if (!raw) return null;
  const key = Object.prototype.hasOwnProperty.call(LEGACY_NOTICE_KINDS, raw) ? LEGACY_NOTICE_KINDS[raw] : raw;
  return NOTICE_KINDS.find((k) => k.key === key)?.key ?? null;
}

/**
 * 설명회 · 간담회 · 행사를 한꺼번에 보는 묶음 열쇠(?kind=events) — 칩은 따로 없고 "설명회 및 간담회" · "행사" 두 칩이 함께 켜진다.
 * 센터 화면의 "신청 받는 설명회·간담회·행사" 줄과 옛 주소 /events/?center={센터} 가 쓴다(원장님 결정 2026-12-24).
 */
export const NOTICE_KIND_EVENTS = 'events';
/** 종류 열쇠가 고른 종류(또는 묶음)에 드는가 */
export function inNoticeKind(key: string | null | undefined, wanted: string): boolean {
  return wanted === NOTICE_KIND_EVENTS ? key === 'briefing' || key === 'event' : key === wanted;
}

/** 따로 칩이 있는 틀(일반 공지 = 이 틀이 아닌 글) */
export const NOTICE_KIND_TEMPLATES: readonly TemplateCode[] = [...new Set(NOTICE_KINDS.flatMap((k) => (k.template ? [k.template] : [])))];

/**
 * 공지 글의 종류 열쇠. eventKind: 설명회·간담회·행사 안내 글의 짝 일정 종류(모르면 null → "행사").
 */
export function noticeKind(post: Pick<PostSummary, 'template'>, eventKind?: string | null): NoticeKindKey {
  if (post.template === 'event_notice') return eventKind === 'briefing' || eventKind === 'meeting' ? 'briefing' : 'event';
  return NOTICE_KINDS.find((k) => k.template !== null && k.template === post.template)?.key ?? 'general';
}

export function noticeKindLabel(key: NoticeKindKey): string {
  return NOTICE_KINDS.find((k) => k.key === key)?.label ?? '일반 공지';
}

/**
 * 카드 · 글 화면의 종류 표시. 공지사항은 공지 종류(설명회 및 간담회 · 개강반 …, eventKind 는 짝 일정 종류),
 * 그 밖은 분류, 없으면 틀의 분류 이름(post-template.ts categoryLabel 과 같은 값).
 */
export function cardLabel(post: Pick<PostSummary, 'category' | 'template'> & { type?: PostType }, eventKind?: string | null): string | null {
  if (post.type === 'notice') return noticeKindLabel(noticeKind(post, eventKind));
  return post.category ?? (post.template ? TEMPLATE_CARD_LABEL[post.template] : null);
}

export const POST_COLUMNS =
  'id,type,center_id,category,title,summary,body,cover_url,images,attachments,pinned,status,published_at,updated_at,created_at,template,template_data,event_id,newsletter_month';

// ── 값 정리(외부 도구가 넣은 값도 안전하게) ──────────────────────

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

/** http(s) 주소만 통과시킨다(javascript: 등 차단). */
export function safeUrl(value: unknown): string | null {
  const s = text(value)?.trim();
  if (!s) return null;
  try {
    const url = new URL(s);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const positiveInt = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined;

export function toImages(value: unknown): PostImage[] {
  if (!Array.isArray(value)) return [];
  const out: PostImage[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const url = safeUrl(r.url);
    if (!url) continue;
    const thumb = safeUrl(r.thumb);
    out.push({ url, alt: text(r.alt)?.trim() ?? '', width: positiveInt(r.width), height: positiveInt(r.height), ...(thumb ? { thumb } : {}) });
  }
  return out;
}

export function toFiles(value: unknown): PostFile[] {
  if (!Array.isArray(value)) return [];
  const out: PostFile[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const url = safeUrl(r.url);
    if (!url) continue;
    out.push({ url, name: text(r.name)?.trim() ?? '첨부 파일' });
  }
  return out;
}

function toType(v: unknown): PostType {
  return v === 'story' || v === 'admission' ? v : 'notice';
}

export function toSummary(r: Record<string, unknown>): PostSummary {
  return {
    id: Number(r.id),
    type: toType(r.type),
    center_id: text(r.center_id),
    category: text(r.category),
    title: String(r.title ?? ''),
    summary: text(r.summary),
    cover_url: safeUrl(r.cover_url),
    pinned: r.pinned === true,
    published_at: text(r.published_at),
    template: isTemplateCode(r.template) ? r.template : null,
    event_id: text(r.event_id),
    ...(text(r.newsletter_month) ? { newsletter_month: text(r.newsletter_month) } : {}),
    // 목록 조회는 글자 'true'(COVER_PLAIN_COLUMN), 글 전체 조회는 틀 자료에서
    ...(r.cover_plain === 'true' || r.cover_plain === true || coverPlainOf(r.template_data) ? { cover_plain: true as const } : {}),
    // 센터 이야기 목록(STORY_LIST_COLUMNS)에만 오는 칸. 카드는 첫 사진 한 장만 쓴다(글 화면은 toPost 가 전부 다시 읽음).
    ...(r.images !== undefined ? { images: toImages(r.images).slice(0, 1) } : {}),
    ...(typeof r.body === 'string' ? { body: r.body } : {}),
  };
}

export function toPost(r: Record<string, unknown>): Post {
  return {
    ...toSummary(r),
    body: typeof r.body === 'string' ? r.body : '',
    images: toImages(r.images),
    attachments: toFiles(r.attachments),
    status: r.status === 'published' || r.status === 'pending' ? r.status : 'draft',
    updated_at: text(r.updated_at),
    created_at: text(r.created_at),
    template: isTemplateCode(r.template) ? r.template : null,
    template_data: r.template_data && typeof r.template_data === 'object' && !Array.isArray(r.template_data) ? r.template_data : null,
    event_id: text(r.event_id),
  };
}

/** 주소 번호로 쓸 수 있는 값(양의 정수)만. */
export function parsePostNo(value: string | null | undefined): number | null {
  if (!value || !/^[1-9][0-9]{0,15}$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

// ── 주소(docs/02) ────────────────────────────────────────

/** 목록 주소: /{center}/stories/ · /{center}/notices/ · /admission/ · /notices/ */
export function listPath(type: PostType, centerId: string | null): string {
  if (type === 'admission') return '/admission/';
  if (type === 'story') return `/${centerId}/stories/`;
  return centerId ? `/${centerId}/notices/` : '/notices/';
}

/** 정적 글 주소(canonical). */
export function postPath(post: Pick<Post, 'id' | 'type' | 'center_id'>): string {
  return `${listPath(post.type, post.center_id)}${post.id}/`;
}

/** 빌드 뒤에 발행돼 정적 페이지가 아직 없는 글: 같은 틀을 브라우저에서 그리는 대체 주소. */
export function postFallbackPath(post: Pick<Post, 'id' | 'type' | 'center_id'>): string {
  return `${listPath(post.type, post.center_id)}view/?no=${post.id}`;
}

/** 빌드 때 만든 글이면 정적 주소, 아니면 대체 주소. */
export function postHref(post: Pick<Post, 'id' | 'type' | 'center_id'> & { href?: string }, built: ReadonlySet<number>): string {
  if (post.href) return post.href;
  return built.has(post.id) ? postPath(post) : postFallbackPath(post);
}

/**
 * 대체 주소가 정적 글 주소의 404 로 들어왔는지(404.html 이 대체 주소로 옮길 때 쓴다).
 * /songdo/stories/12/ → /songdo/stories/view/?no=12
 * 안내 글 없는 일정의 센터 안 주소도 같다: /songdo/notices/event/{일정 id}/ → /songdo/notices/event/?id=…(event-cards.ts)
 * 통합 일정 주소도 같다: /events/{일정 id}/ → /events/view/?id=…
 */
export function fallbackForMissing(pathname: string, centerIds: readonly string[]): string | null {
  const ev = /^\/(?:events|([a-z]+)\/notices\/event)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i.exec(pathname);
  if (ev && !ev[1]) return `/events/view/?id=${ev[2]}`;
  if (ev) return centerIds.includes(ev[1]) ? `/${ev[1]}/notices/event/?id=${ev[2]}` : null;
  const m = /^\/(?:([a-z]+)\/)?(stories|notices|admission)\/([1-9][0-9]{0,15})\/?$/.exec(pathname);
  if (!m) return null;
  const [, center, kind, no] = m;
  if (center && !centerIds.includes(center)) return null;
  if (kind === 'stories' && !center) return null;
  if (kind === 'admission' && center) return null;
  return `${center ? `/${center}` : ''}/${kind}/view/?no=${no}`;
}

// ── 표시 ────────────────────────────────────────────────

const KST_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 2026.11.30 (한국 시간). 값이 없거나 틀리면 빈 문자열. */
export function formatPostDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p: Record<string, string> = {};
  for (const part of KST_DATE.formatToParts(d)) p[part.type] = part.value;
  return `${p.year}.${p.month}.${p.day}`;
}

/** 본문(제한된 마크다운)을 평범한 글자 한 줄로: 기호·이미지 줄을 빼고 링크는 글자만 남긴다. */
export function plainText(body: string): string {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  // 표: 본문 해석과 같은 규칙으로 표로 판정된 줄만(body-table.ts). 나눔 줄은 빼고, 칸은 빈칸으로 잇는다(칸 글자의 \| 는 |).
  // 표가 아닌 | 줄은 글자 그대로 둔다(2026-12-07 채점 R6).
  // 접는 명단(::: 명단: 제목)은 제목만 남긴다 — 검색 결과 · 공유 미리보기 · RSS 설명에 기호와 학생 줄이 이어 붙었다(공유 걷기 2026-12-26).
  const kind = new Map<number, 'sep' | 'row'>();
  const title = new Map<number, string>();
  for (const sp of tableSpans(lines)) {
    const roster = rosterOf(lines, sp);
    if (roster) title.set(sp.head - 1, roster.title);
    for (let i = sp.head; i <= sp.end + (roster ? 1 : 0); i += 1) kind.set(i, roster || i === sp.head + 1 ? 'sep' : 'row');
  }
  return lines
    .flatMap((line, i) => (kind.get(i) === 'sep' ? [] : kind.get(i) === 'row' ? [splitTableRow(line).join(' ')] : [title.get(i) ?? line]))
    .filter((line) => !/^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line) && !/^\s*\[이미지\s*\d+\]\s*$/.test(line))
    .map((line) => line.replace(/^\s*(#{1,3}\s+|[-*]\s+|\d+[.)]\s+)/, ''))
    .join(' ')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function cut(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/** 목록·검색 설명: 요약, 비면 본문 앞부분. */
export function postDescription(post: Pick<Post, 'summary' | 'body'>, n = 120): string {
  const summary = post.summary?.replace(/\s+/g, ' ').trim();
  return cut(summary || plainText(post.body), n);
}

/**
 * 글 페이지 제목: 센터 글 "{글 제목} | {센터명} | {브랜드}", 통합 글 "{글 제목} | {브랜드}".
 * 다른 쪽("<쪽> | {센터명} | {브랜드}")과 같은 꼬리(테스트 사이트 전수 점검 M8, 2026-12-15).
 */
export function postDocTitle(title: string, centerName: string | null): string {
  return centerName ? `${title} | ${centerName} | ${BRAND}` : `${title} | ${BRAND}`;
}

/** 목록 정렬: 상단 고정 먼저, 그다음 발행 최신순, 같으면 번호 큰 것 먼저. */
export function comparePosts(a: PostSummary, b: PostSummary): number {
  const time = (s: string | null) => (s ? new Date(s).getTime() || 0 : 0);
  return Number(b.pinned) - Number(a.pinned) || time(b.published_at) - time(a.published_at) || b.id - a.id;
}

/** 이전·다음 글(발행 시각 순, 고정과 무관). list 는 같은 목록의 글들. */
export function neighbors<T extends PostSummary>(list: readonly T[], id: number): { prev: T | null; next: T | null } {
  const sorted = [...list].sort((a, b) => {
    const t = (s: string | null) => (s ? new Date(s).getTime() || 0 : 0);
    return t(a.published_at) - t(b.published_at) || a.id - b.id;
  });
  const i = sorted.findIndex((p) => p.id === id);
  if (i < 0) return { prev: null, next: null };
  return { prev: sorted[i - 1] ?? null, next: sorted[i + 1] ?? null };
}

/** 같은 목록인지: 종류가 같고 범위(센터/통합)가 같다. */
export function sameList(a: Pick<Post, 'type' | 'center_id'>, b: Pick<Post, 'type' | 'center_id'>): boolean {
  return a.type === b.type && a.center_id === b.center_id;
}
