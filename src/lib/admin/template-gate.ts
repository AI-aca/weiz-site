/**
 * 틀 자료 관문 — 확인 요청 · 공개 · 고쳐서 공개 · 저장의 모든 길(글 만들기 screens/write.ts, 글쓰기 screens/posts.ts,
 * 확인 대기 screens/review.ts)이 같은 함수로 틀 자료(반 목록 · 소식지 자료 · 설명회·간담회의 다루는 내용)를 검사한다.
 * 맞지 않으면 방문자 화면은 틀 대신 본문만 그리므로(post-template.ts) 공개되는 상태로 보내지 않는다. 임시저장은 막지 않는다.
 *
 * 그리고 어떤 글을 어느 화면이 여는지(글 만들기 ↔ 글쓰기)도 여기 한 곳에서 정한다(두 화면이 서로 넘기다 돌지 않게).
 */
import { TEMPLATES, bundleMode, conceptMode, isTemplateCode, problemLine, templateMaxPhotos, templateMinPhotos, validateTemplate, type TemplateCode, type TemplateProblem } from '../post-template.ts';
import { conceptShown, validateConcept } from '../post-concept.ts';
import { toImages } from '../posts.ts';
import { conceptBodyProblem } from './editor/concept-body.ts';
import { readPhotoChecks } from './editor/mask/record.ts';
import { validateTopics } from './post-event-input.ts';

/** 글 한 줄(posts 줄 · 화면의 글)에서 template · template_data · newsletter_month 만 본다 */
export type GateInput = Record<string, unknown>;

export type GateResult =
  | { ok: true }
  | { ok: false; kind: 'class_open' | 'newsletter' | 'event_notice' | 'admission_info'; problems: TemplateProblem[]; message: string }
  /** 수업 살펴보기: AI 가 쓴 [참고]를 선생님이 아직 확인하지 않음(conceptGate) */
  | { ok: false; kind: 'concept'; problems: TemplateProblem[]; message: string }
  /** 손으로 쓴 본문 [참고](./editor/concept-body.ts): 안내 글자가 남았거나 빈 [참고] — start · length 는 본문에서 고칠 자리 */
  | { ok: false; kind: 'concept_body'; problems: TemplateProblem[]; message: string; start: number; length: number };

const WHAT = { class_open: '반 목록을', newsletter: '소식지 자료를', event_notice: '다루는 내용을', admission_info: '입시정보 자료를' } as const;

/** [참고] 확인 관문 글(계획서 Kc7Lq2Wx9Tn4Rb8 5-4 3 — 수업 살펴보기 P5) */
export const CONCEPT_GATE_TEXT = {
  pending: 'AI 가 쓴 [참고]를 아직 확인하지 않았습니다. 미리보기에서 읽고 "읽었고 맞습니다"를 누르거나 [참고] 빼기를 누르세요.',
  /** 글쓰기 · 확인 대기 화면(확인 칸이 없는 화면)에서 막힐 때 덧붙이는 말과 단추 */
  elsewhere: 'AI [참고] 확인은 글 만들기 화면의 미리보기에서 합니다.',
  open: '글 만들기 화면에서 열기',
} as const;

/** 확인을 기다리는 AI [참고]가 있는 수업 살펴보기 글인가(template_data.concept 가 ai: true 이고 checked_by_teacher 가 아님) */
export function conceptPending(post: GateInput): boolean {
  if (post.template !== 'class_look') return false;
  const data = post.template_data && typeof post.template_data === 'object' && !Array.isArray(post.template_data) ? (post.template_data as Record<string, unknown>) : null;
  const c = validateConcept(data?.concept);
  return c !== null && !conceptShown(c);
}

/**
 * [참고] 확인 관문: AI 가 쓴 [참고]는 선생님이 읽고 확인해야 확인 요청 · 공개된다(교과 개념은 입력에 없어도 AI 가 쓰므로 사람 확인이 관문 — 계획서 5-4 3).
 * 임시저장은 막지 않는다. 방문자 그리기에도 같은 조건의 끝 막이가 있다(../post-concept.ts conceptShown).
 */
export function conceptGate(post: GateInput): GateResult {
  if (!conceptPending(post)) return { ok: true };
  return { ok: false, kind: 'concept', problems: [{ row: null, item: '[참고]', field: null, message: CONCEPT_GATE_TEXT.pending }], message: CONCEPT_GATE_TEXT.pending };
}

/**
 * 틀 자료 검사(소식지는 newsletter_month 와 자료의 달이 같은지까지). line: 문제 한 줄 만들기(화면이 보이는 순서로 부를 때 바꿈).
 * 틀 자료가 맞으면 [참고] 확인 관문(conceptGate)까지 본다 — opts.concept false 면 빼고 본다(글 만들기 화면이 미리보기로 갈 때: 확인 칸이 미리보기에 있다).
 */
export function templateGate(post: GateInput, line: (p: TemplateProblem) => string = problemLine, opts: { concept?: boolean } = {}): GateResult {
  const base = dataGate(post, line);
  if (!base.ok || opts.concept === false) return base;
  const ai = conceptGate(post);
  return ai.ok ? conceptBodyGate(post) : ai;
}

/**
 * 본문 [참고] 관문(./editor/concept-body.ts conceptBodyProblem): post.body 가 글자일 때만 본다(본문을 넘기지 않는 부름은 그대로).
 * [참고 넣기] 안내 글자가 남은 글, 수업 살펴보기 글의 빈 [참고](제목 · 용어 뜻 · 원리)는 확인 요청 · 공개 · 고쳐서 공개를 막는다. 임시저장은 막지 않는다.
 */
export function conceptBodyGate(post: GateInput): GateResult {
  if (typeof post.body !== 'string') return { ok: true };
  const on = conceptMode({ type: post.type, template: post.template, category: post.category } as Parameters<typeof conceptMode>[0]);
  const p = conceptBodyProblem(post.body, on);
  if (!p) return { ok: true };
  return { ok: false, kind: 'concept_body', problems: [{ row: null, item: '[참고]', field: null, message: p.message }], message: p.message, start: p.start, length: p.length };
}

function dataGate(post: GateInput, line: (p: TemplateProblem) => string): GateResult {
  const template: TemplateCode | null = isTemplateCode(post.template) ? post.template : null;
  const month = typeof post.newsletter_month === 'string' && post.newsletter_month ? post.newsletter_month : null;
  const data = post.template_data && typeof post.template_data === 'object' && !Array.isArray(post.template_data) ? (post.template_data as Record<string, unknown>) : null;
  if (template === 'event_notice') {
    // 설명회·간담회: 다루는 내용(0~10줄, 줄마다 60자 — ./post-event-input.ts). 일정 칸 검사는 일정 입력 검사(validateEventForm)가 따로 한다.
    const problems: TemplateProblem[] = validateTopics(post.template_data ?? null).map((p) => ({ row: p.row, item: '다루는 내용', field: null, message: p.message }));
    if (!problems.length) return { ok: true };
    const more = problems.length > 1 ? ` 외 ${problems.length - 1}건` : '';
    return { ok: false, kind: 'event_notice', problems, message: `${WHAT.event_notice} 고치세요: ${line(problems[0])}${more}` };
  }
  const check = validateTemplate({ template, template_data: data, newsletter_month: month });
  if (check.kind === 'plain' || check.ok) return { ok: true };
  const more = check.problems.length > 1 ? ` 외 ${check.problems.length - 1}건` : '';
  return { ok: false, kind: check.kind, problems: check.problems, message: `${WHAT[check.kind]} 고치세요: ${line(check.problems[0])}${more}` };
}

/**
 * 글 만들기 화면(/admin/write/?id=)이 여는 글인가. 아니면 글쓰기 화면(목록 #edit-번호)이 연다.
 * - 틀 글의 임시저장 · 운영실의 확인 대기(상태 안내 · 요청 취소)
 * - 소식지는 원장님이면 상태와 관계없이(확인 대기 · 공개 소식지도 자료를 고칠 입력 칸이 여기에만 있다)
 * - 설명회·간담회 안내 글은 역할 · 상태와 관계없이(일정 칸 입력 · 짝 함수 호출이 여기에만 있다 — 글쓰기 화면이 글만 따로 바꾸면 DB 짝 규칙이 거절한다)
 * - 통합 입시정보(admission_info)는 원장님이면 상태와 관계없이(학교 · 일정 · 요점 · 출처 입력 칸이 여기에만 있다 — 공개 글의 일정 고치기도 깨지지 않게).
 *   운영실은 열지 않는다(입시정보는 원장님만 — 입시정보 계획서 1-I W-E)
 */
export function writeOpens(row: Record<string, unknown>, isOwner: boolean): boolean {
  if (!isTemplateCode(row.template)) return false;
  if (row.template === 'event_notice') return true;
  if (row.template === 'admission_info') return isOwner;
  const st = row.status === 'pending' || row.status === 'published' ? row.status : 'draft';
  if (st === 'draft') return true;
  // 확인을 기다리는 AI [참고]가 있는 수업 살펴보기 글: 확인 칸이 이 화면(미리보기)에만 있다 — 원장님은 상태와 관계없이 연다(글쓰기 · 확인 대기 화면의 [글 만들기 화면에서 열기])
  if (isOwner && conceptPending(row)) return true;
  if (isOwner) return TEMPLATES[row.template].data === 'newsletter';
  return st === 'pending';
}

// ── 사진 가림 관문(계획서 Kc7Lq2Wx9Tn4Rb8 9-2) ──────────────────────

/**
 * 사진이 가리기 화면을 거쳐야 하는 글인가: 사진 칸이 있는 글 모두 — 센터 이야기(총괄 결정 2026-12-16)에 더해
 * 공지사항(개강반 · 설명회 · 일반 공지 · 소식지) · 입시정보도(원장님 요구 2026-12-22 "인물이 있다면 확인 후 얼굴 가림").
 * 장마다 자동 찾기 → 확인 칸을 거친다. 자동 찾기가 실패해도 "사람 없음"으로 치지 않고 같은 확인 칸을 띄운다(mask/tool.ts).
 */
export function maskedPhotos(type: unknown, template: unknown): boolean {
  const t = isTemplateCode(template) ? TEMPLATES[template].type : type;
  return t === 'story' || t === 'notice' || t === 'admission';
}

/**
 * 센터 이야기 글인가(사진 규칙이 더 좁은 글): 대표 이미지도 가린 사진에서만 고르고 AI 대표 이미지 · 대표 따로 올리기가 없다(계획서 Kc7Lq2Wx9Tn4Rb8 7-1).
 * 공지 · 입시정보는 사진은 가리되 AI 대표 이미지(원장님 결정 2026-12-21 W-J)는 그대로 쓴다.
 */
export function storyPhotos(type: unknown, template: unknown): boolean {
  if (isTemplateCode(template)) return TEMPLATES[template].type === 'story';
  return type === 'story';
}

/**
 * 공책 사진 글(학습노트 및 우수일기 — 틀이든 분류든): 가리기 창의 공책 안내(mask/tool.ts data-mask-notebook)를 이 글에서만 보인다.
 * 사진을 저절로 묶지 않는 글(post-template.ts bundleMode 'explicit')과 같은 조건. 이름 · 얼굴 확인 칸은 글 갈래와 관계없이 그대로다.
 */
export function notebookPost(post: { type: unknown; template: unknown; category: unknown }): boolean {
  return bundleMode(post as Parameters<typeof bundleMode>[0]) === 'explicit';
}

export const PHOTO_GATE_TEXT = {
  unchecked: (refs: string) => `가리기를 거치지 않은 사진이 있습니다(${refs}). 그 사진을 [빼기]로 빼고 [사진 고르기]로 가리기를 거쳐 다시 올려 주세요.`,
  cover: '대표 이미지가 가리기를 거친 사진이 아닙니다. 사진 칸에서 가린 사진을 [대표로] 고르거나 대표 이미지를 빼 주세요.',
  /**
   * 공지 · 입시정보의 사진 칸 밖 대표가 이 사이트 보관함의 옛 꼴(posts/{연도}/{uuid}.webp — ai- 없음)일 때(PR #312 채점 권고 1).
   * 2026-12-22 전에 만든 AI 대표 이미지가 이 꼴이고, 가리기를 거치지 않은 사진과 주소로 가를 수 없어 둘 다 알린다.
   */
  coverOld:
    '대표 이미지가 사진 칸 밖의 그림이라 가리기를 거쳤는지 알 수 없습니다. 예전에 만든 AI 대표 이미지라면 대표 이미지를 뺀 뒤 [AI 대표 이미지 만들기]로 다시 만들어 주세요(새로 만든 AI 대표 이미지는 그대로 받습니다). 사진이라면 사진 칸에서 가린 사진을 [대표로] 고르세요.',
  few: (min: number, n: number) => `사진을 ${min}장 이상 올려 주세요. 지금 ${n}장입니다.`,
  many: (max: number, n: number) => `사진은 ${max}장까지 올릴 수 있습니다. 지금 ${n}장입니다. [빼기]로 줄여 주세요.`,
  /** 가리기를 거치지 않은 사진이 있는 옛 글을 열 때 글 맨 위 한 줄 */
  oldPost: (n: number) =>
    `이 글의 사진 ${n}장은 얼굴 가리기를 거치지 않았습니다. 확인 요청 · 공개하려면 그 사진을 [빼기]로 빼고 원본을 [사진 고르기]로 다시 올려 가리기를 거쳐 주세요.`,
  /** 센터 이야기 글 첨부 칸 도움말(PDF 는 가리기 화면을 거치지 않는다) */
  attach: '첨부 파일에 학생 얼굴 · 이름이 보이면 올리지 마세요.',
  body: (line: number) =>
    `본문 ${line}번째 줄의 그림이 가리기를 거친 사진이 아닙니다. 그 줄을 지우고, 사진은 사진 칸에서 가리기를 거쳐 올린 뒤 [본문에 넣기]로 넣어 주세요.`,
} as const;

/**
 * 본문의 그림 줄 `![설명](주소)`(방문자 화면 post-body.ts parseBody 와 같은 규칙 — CR · CRLF · LF 모두 줄 나눔, 줄 앞뒤 공백을 뗀 뒤
 * IMAGE_LINE 이 줄 전체에 맞을 때만). DB 관문(supabase/photo-guard-notice.sql photo_guard_body_urls)도 같은 규칙이다 — 그려지는 규칙보다
 * 좁게 읽으면 관문을 지난 그림이 공개 글에 그려지므로(채점 #317 K2). line 은 1부터, start 는 본문 글자 자리(본문 칸에서 그 줄을 고를 때).
 */
export interface BodyImageLine {
  line: number;
  start: number;
  length: number;
  url: string;
}
const BODY_IMAGE_LINE = /^!\[([^\]\n]*)\]\(([^)\s]+)\)$/;
export function bodyImageLines(body: unknown): BodyImageLine[] {
  if (typeof body !== 'string' || !body) return [];
  const out: BodyImageLine[] = [];
  const breaks = /\r\n|\r|\n/g;
  let start = 0;
  let line = 1;
  for (;;) {
    const br = breaks.exec(body);
    const end = br ? br.index : body.length;
    const raw = body.slice(start, end);
    const m = BODY_IMAGE_LINE.exec(raw.trim());
    if (m) out.push({ line, start, length: raw.length, url: m[2] });
    if (!br) break;
    start = end + br[0].length;
    line++;
  }
  return out;
}

const MEDIA_MARK = '/storage/v1/object/public/media/';
/**
 * 이 사이트가 쓰는 Supabase 주소의 origin(빌드 때 PUBLIC_SUPABASE_URL — whub-ingest getPublicUrl 도 같은 프로젝트 주소).
 * 설정이 없으면(node 단위 시험 · 접속 정보 없는 빌드) null — 그때는 https://*.supabase.co 만 받는다(storageMediaPath).
 */
const MEDIA_ORIGIN = originOf((import.meta as { env?: Record<string, string | undefined> }).env?.PUBLIC_SUPABASE_URL);

function originOf(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * 공개 보관함(media 버킷) 주소에서 버킷 안 경로를 꺼낸다. 아니면 null.
 * 주소를 URL 로 읽어 경로(pathname)만 본다 — 쿼리(?x=/storage/…) · 해시(#/storage/…)에 끼운 글자는 경로가 아니다.
 * origin: 이 사이트 Supabase origin 과 같아야 한다(바깥 주소의 같은 경로 막음). null 이면 https://*.supabase.co 만.
 * 경로는 한 번 풀어(decodeURIComponent) 돌려주고, 풀 수 없거나 '..' 가 있으면 null.
 */
export function storageMediaPath(url: string, origin: string | null = MEDIA_ORIGIN): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (origin ? parsed.origin !== origin : !(parsed.protocol === 'https:' && parsed.hostname.endsWith('.supabase.co'))) return null;
  if (!parsed.pathname.startsWith(MEDIA_MARK)) return null;
  let path: string;
  try {
    path = decodeURIComponent(parsed.pathname.slice(MEDIA_MARK.length));
  } catch {
    return null;
  }
  return path.includes('..') ? null : path;
}
/** whub-ingest storagePath(config.ts) 꼴: {센터}/exams/{sha256 소문자 64자}.{jpg|png|webp} */
const WHUB_FILE = /^exams\/[0-9a-f]{64}\.(?:jpg|png|webp)$/;
/** W-HUB 유형 B(exam_honors) 글의 분류(whub-ingest handler.ts KIND_CATEGORY) */
const WHUB_CATEGORY = '내신 우수자';
/**
 * W-HUB 가 보낸 내신 우수자 그림인가(가리기 대상에서 뺌 — 총괄 결정 2026-12-16). 넷 모두일 때만:
 * 1. 서버가 넣은 글: 글 줄의 author_id 가 null(사람이 만든 글은 DB 트리거 posts_guard 가 author_id 를 넣고 고치지 못하게 잠근다 —
 *    화면에서 만드는 새 글은 이 칸이 없어(undefined) 해당하지 않는다). requested_by 는 보지 않는다 — 원장님이 돌려보낸 뒤 운영실이
 *    다시 확인 요청하면 posts_guard 가 requested_by 를 운영실 계정으로 채우고, 그 뒤로는 null 로 돌아가지 않는다.
 * 2. 분류가 '내신 우수자'(W-HUB 그림은 유형 B 뿐)
 * 3. 그 글의 사진 칸(images)에 있는 그림
 * 4. 이 사이트 보관함 주소(storageMediaPath — 경로만 · 같은 origin)이고 경로가 정확히 media/{그 글의 센터}/exams/{sha256 64자}.{jpg|png|webp}
 *    (whub-ingest storagePath). 관리자 화면은 posts/ 아래로만 올린다(media.ts MediaKind)
 */
export function whubImage(post: { author_id?: unknown; requested_by?: unknown; center_id?: unknown; category?: unknown; images?: unknown }, url: string): boolean {
  if (post.author_id !== null) return false;
  if (post.category !== WHUB_CATEGORY) return false;
  if (typeof post.center_id !== 'string' || !post.center_id) return false;
  if (!toImages(post.images).some((i) => i.url === url)) return false;
  const path = storageMediaPath(url);
  if (path === null) return false;
  const head = `${post.center_id}/`;
  return path.startsWith(head) && WHUB_FILE.test(path.slice(head.length));
}

/** 관문에 넣는 글 값(화면의 지금 값 · 저장된 글 줄 모두) */
export interface PhotoGateInput {
  type?: unknown;
  template?: unknown;
  images?: unknown;
  cover_url?: unknown;
  template_data?: unknown;
  body?: unknown;
  center_id?: unknown;
  author_id?: unknown;
  requested_by?: unknown;
  category?: unknown;
  /** W-HUB 그림 판정에 쓰는 사진 목록(DB 에 저장돼 있던 것). 주면 images 대신 이것으로 본다 — 화면의 지금 목록(기기 보관본 포함)에 새로 들어온 주소는 W-HUB 그림이 아니다 */
  whub_images?: unknown;
  /**
   * 이미 공개된 글의 사진(공개 글 수정 요청을 반영할 때만 — 묶음 ER). 가림 기록이 없어도 막지 않는다(DB post_edit_guard 와 같게 — 옛 사진은 그대로).
   * images: 공개 글 사진 칸 주소, body: 공개 글 본문 그림 줄 주소, cover: 공개 글 대표 이미지. 총괄은 사진 확인 칸에서 그대로 보고 확인한다.
   */
  kept?: { images: string[]; body: string[]; cover: string | null };
}

export type PhotoGateResult =
  | { ok: true }
  | {
      ok: false;
      code: 'unchecked' | 'body' | 'cover' | 'few' | 'many';
      /** 초점을 줄 사진 차례(1부터, 본문의 [이미지 n]). 사진 하나를 가리키지 않으면 null */
      index: number | null;
      /** 가림 기록이 없는 사진 차례(1부터) */
      unchecked: number[];
      /** 걸린 본문 그림 줄(code body) */
      bodyLine?: BodyImageLine;
      message: string;
    };

/**
 * 확인 요청 · 공개 · 고쳐서 공개 전에 본다(임시저장은 막지 않음). 글쓰기 · 글 만들기 · 확인 대기 화면이 같은 함수를 쓴다.
 * 1. 모든 사진(posts.images)에 가림 기록(template_data.photo_checks, record.ts isPhotoCheck 모양)이 있어야 한다.
 *    W-HUB 내신 우수자 그림(whubImage — whub_images 를 주면 그 목록에 있는 것만)은 기록 없이 통과한다.
 * 2. 본문 그림 줄 `![설명](주소)`은 주소가 이 글 사진 칸의 1에 맞는 사진일 때만(공지에 올린 사진 · 바깥 주소 · 기록 없는 사진은 안 됨).
 * 3. 대표 이미지는 비었거나 가림 기록이 있는 사진이어야 한다(따로 올린 그림 · AI 그림은 안 됨). 공지 · 입시정보(storyPhotos 아님)는
 *    사진 칸 밖의 대표로 AI 대표 이미지(aiCoverUrl — ai-{uuid}.webp 꼴)만 받는다 — 사진 칸에 있는 대표는 1이 이미 가림 기록을 본다.
 *    공개 글 수정 요청의 옛 대표(kept.cover)는 그대로 받는다.
 * 4. 틀의 사진 수(post-template.ts TEMPLATE_PHOTOS — 수업 살펴보기 3~12장, 학습노트 1장 이상).
 */
/**
 * AI 대표 이미지 주소인가: 이 사이트 media 보관함의 {폴더}/posts/{연도}/ai-{uuid}.webp(ai-image.ts uploadCover · media.ts AI_COVER_PREFIX).
 * 사진 칸 밖 대표를 이 꼴만 받아, 사람 사진을 가리기 없이 대표로 넣는 길을 앞으로도 막는다(PR #311 채점 −1).
 */
export function aiCoverUrl(url: string, origin?: string | null): boolean {
  const path = origin === undefined ? storageMediaPath(url) : storageMediaPath(url, origin);
  return path !== null && /^[^/]+\/posts\/[0-9]{4}\/ai-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/.test(path);
}

/** 이 사이트 보관함의 옛 AI 대표 이미지 꼴(ai- 앞머리가 붙기 전 — {폴더}/posts/{연도}/{uuid}.webp). 사진도 같은 꼴이라 문구를 고르는 데만 쓴다 */
export function oldCoverUrl(url: string, origin?: string | null): boolean {
  const path = origin === undefined ? storageMediaPath(url) : storageMediaPath(url, origin);
  return path !== null && /^[^/]+\/posts\/[0-9]{4}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/.test(path);
}

export function photoGate(post: PhotoGateInput): PhotoGateResult {
  if (!maskedPhotos(post.type, post.template)) return { ok: true };
  const urls = toImages(post.images).map((i) => i.url);
  const td = post.template_data && typeof post.template_data === 'object' && !Array.isArray(post.template_data) ? (post.template_data as Record<string, unknown>) : {};
  const done = new Set([...readPhotoChecks(td.photo_checks).map((c) => c.url), ...urls.filter((u) => whubImage({ ...post, images: post.whub_images ?? post.images }, u))]);
  for (const u of post.kept?.images ?? []) done.add(u);
  const keptBody = new Set(post.kept?.body ?? []);
  const unchecked = urls.flatMap((u, i) => (done.has(u) ? [] : [i + 1]));
  if (unchecked.length) {
    const refs = `[이미지 ${unchecked[0]}]${unchecked.length > 1 ? ` 외 ${unchecked.length - 1}장` : ''}`;
    return { ok: false, code: 'unchecked', index: unchecked[0], unchecked, message: PHOTO_GATE_TEXT.unchecked(refs) };
  }
  const badLine = bodyImageLines(post.body).find((b) => !keptBody.has(b.url) && !(done.has(b.url) && urls.includes(b.url)));
  if (badLine) return { ok: false, code: 'body', index: null, unchecked, bodyLine: badLine, message: PHOTO_GATE_TEXT.body(badLine.line) };
  const cover = typeof post.cover_url === 'string' && post.cover_url ? post.cover_url : null;
  const outsideOk = !storyPhotos(post.type, post.template) && cover !== null && !urls.includes(cover) && aiCoverUrl(cover);
  if (cover && !outsideOk && cover !== post.kept?.cover && !(done.has(cover) && urls.includes(cover))) {
    const old = !storyPhotos(post.type, post.template) && !urls.includes(cover) && oldCoverUrl(cover);
    return { ok: false, code: 'cover', index: null, unchecked, message: old ? PHOTO_GATE_TEXT.coverOld : PHOTO_GATE_TEXT.cover };
  }
  const min = templateMinPhotos(post.template);
  if (urls.length < min) return { ok: false, code: 'few', index: null, unchecked, message: PHOTO_GATE_TEXT.few(min, urls.length) };
  const max = templateMaxPhotos(post.template);
  if (max !== null && urls.length > max) return { ok: false, code: 'many', index: max + 1, unchecked, message: PHOTO_GATE_TEXT.many(max, urls.length) };
  return { ok: true };
}
