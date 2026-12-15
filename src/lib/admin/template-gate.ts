/**
 * 틀 자료 관문 — 확인 요청 · 공개 · 고쳐서 공개 · 저장의 모든 길(글 만들기 screens/write.ts, 글쓰기 screens/posts.ts,
 * 확인 대기 screens/review.ts)이 같은 함수로 틀 자료(반 목록 · 소식지 자료 · 설명회·간담회의 다루는 내용)를 검사한다.
 * 맞지 않으면 방문자 화면은 틀 대신 본문만 그리므로(post-template.ts) 공개되는 상태로 보내지 않는다. 임시저장은 막지 않는다.
 *
 * 그리고 어떤 글을 어느 화면이 여는지(글 만들기 ↔ 글쓰기)도 여기 한 곳에서 정한다(두 화면이 서로 넘기다 돌지 않게).
 */
import { TEMPLATES, isTemplateCode, problemLine, templateMaxPhotos, templateMinPhotos, validateTemplate, type TemplateCode, type TemplateProblem } from '../post-template.ts';
import { toImages } from '../posts.ts';
import { readPhotoChecks } from './editor/mask/record.ts';
import { validateTopics } from './post-event-input.ts';

/** 글 한 줄(posts 줄 · 화면의 글)에서 template · template_data · newsletter_month 만 본다 */
export type GateInput = Record<string, unknown>;

export type GateResult = { ok: true } | { ok: false; kind: 'class_open' | 'newsletter' | 'event_notice' | 'admission_info'; problems: TemplateProblem[]; message: string };

const WHAT = { class_open: '반 목록을', newsletter: '소식지 자료를', event_notice: '다루는 내용을', admission_info: '입시정보 자료를' } as const;

/** 틀 자료 검사(소식지는 newsletter_month 와 자료의 달이 같은지까지). line: 문제 한 줄 만들기(화면이 보이는 순서로 부를 때 바꿈) */
export function templateGate(post: GateInput, line: (p: TemplateProblem) => string = problemLine): GateResult {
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
  if (isOwner) return TEMPLATES[row.template].data === 'newsletter';
  return st === 'pending';
}

// ── 사진 가림 관문(계획서 Kc7Lq2Wx9Tn4Rb8 9-2) ──────────────────────

/**
 * 사진이 가리기 화면을 거쳐야 하는 글인가: 센터 이야기 글 모두(수업 살펴보기 · 학습노트 및 우수일기 · 틀 없이 쓴 센터 이모저모 등, 총괄 결정 2026-12-16).
 * 공지사항 · 입시정보의 사진 칸은 지금대로(도움말만).
 */
export function maskedPhotos(type: unknown, template: unknown): boolean {
  if (isTemplateCode(template)) return TEMPLATES[template].type === 'story';
  return type === 'story';
}

export const PHOTO_GATE_TEXT = {
  unchecked: (refs: string) => `가리기를 거치지 않은 사진이 있습니다(${refs}). 그 사진을 [빼기]로 빼고 [사진 고르기]로 가리기를 거쳐 다시 올려 주세요.`,
  cover: '대표 이미지가 가리기를 거친 사진이 아닙니다. 사진 칸에서 가린 사진을 [대표로] 고르거나 대표 이미지를 빼 주세요.',
  few: (min: number, n: number) => `사진을 ${min}장 이상 올려 주세요. 지금 ${n}장입니다.`,
  many: (max: number, n: number) => `사진은 ${max}장까지 올릴 수 있습니다. 지금 ${n}장입니다. [빼기]로 줄여 주세요.`,
} as const;

export type PhotoGateResult =
  | { ok: true }
  | {
      ok: false;
      code: 'unchecked' | 'cover' | 'few' | 'many';
      /** 초점을 줄 사진 차례(1부터, 본문의 [이미지 n]). 사진 하나를 가리키지 않으면 null */
      index: number | null;
      /** 가림 기록이 없는 사진 차례(1부터) */
      unchecked: number[];
      message: string;
    };

/**
 * 확인 요청 · 공개 · 고쳐서 공개 전에 본다(임시저장은 막지 않음). 글쓰기 · 글 만들기 · 확인 대기 화면이 같은 함수를 쓴다.
 * 1. 모든 사진(posts.images)에 가림 기록(template_data.photo_checks, record.ts isPhotoCheck 모양)이 있어야 한다.
 * 2. 대표 이미지는 비었거나 가림 기록이 있는 사진이어야 한다(따로 올린 그림 · AI 그림은 안 됨).
 * 3. 틀의 사진 수(post-template.ts TEMPLATE_PHOTOS — 수업 살펴보기 3~12장, 학습노트 1장 이상).
 */
export function photoGate(post: { type?: unknown; template?: unknown; images?: unknown; cover_url?: unknown; template_data?: unknown }): PhotoGateResult {
  if (!maskedPhotos(post.type, post.template)) return { ok: true };
  const urls = toImages(post.images).map((i) => i.url);
  const td = post.template_data && typeof post.template_data === 'object' && !Array.isArray(post.template_data) ? (post.template_data as Record<string, unknown>) : {};
  const done = new Set(readPhotoChecks(td.photo_checks).map((c) => c.url));
  const unchecked = urls.flatMap((u, i) => (done.has(u) ? [] : [i + 1]));
  if (unchecked.length) {
    const refs = `[이미지 ${unchecked[0]}]${unchecked.length > 1 ? ` 외 ${unchecked.length - 1}장` : ''}`;
    return { ok: false, code: 'unchecked', index: unchecked[0], unchecked, message: PHOTO_GATE_TEXT.unchecked(refs) };
  }
  const cover = typeof post.cover_url === 'string' && post.cover_url ? post.cover_url : null;
  if (cover && !(done.has(cover) && urls.includes(cover))) return { ok: false, code: 'cover', index: null, unchecked, message: PHOTO_GATE_TEXT.cover };
  const min = templateMinPhotos(post.template);
  if (urls.length < min) return { ok: false, code: 'few', index: null, unchecked, message: PHOTO_GATE_TEXT.few(min, urls.length) };
  const max = templateMaxPhotos(post.template);
  if (max !== null && urls.length > max) return { ok: false, code: 'many', index: max + 1, unchecked, message: PHOTO_GATE_TEXT.many(max, urls.length) };
  return { ok: true };
}
