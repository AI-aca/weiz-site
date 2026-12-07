/**
 * 틀 자료 관문 — 확인 요청 · 공개 · 고쳐서 공개 · 저장의 모든 길(글 만들기 screens/write.ts, 글쓰기 screens/posts.ts,
 * 확인 대기 screens/review.ts)이 같은 함수로 틀 자료(반 목록 · 소식지 자료)를 검사한다.
 * 맞지 않으면 방문자 화면은 틀 대신 본문만 그리므로(post-template.ts) 공개되는 상태로 보내지 않는다. 임시저장은 막지 않는다.
 *
 * 그리고 어떤 글을 어느 화면이 여는지(글 만들기 ↔ 글쓰기)도 여기 한 곳에서 정한다(두 화면이 서로 넘기다 돌지 않게).
 */
import { TEMPLATES, isTemplateCode, problemLine, validateTemplate, type TemplateCode, type TemplateProblem } from '../post-template.ts';

/** 글 한 줄(posts 줄 · 화면의 글)에서 template · template_data · newsletter_month 만 본다 */
export type GateInput = Record<string, unknown>;

export type GateResult = { ok: true } | { ok: false; kind: 'class_open' | 'newsletter'; problems: TemplateProblem[]; message: string };

const WHAT = { class_open: '반 목록', newsletter: '소식지 자료' } as const;

/** 틀 자료 검사(소식지는 newsletter_month 와 자료의 달이 같은지까지). line: 문제 한 줄 만들기(화면이 보이는 순서로 부를 때 바꿈) */
export function templateGate(post: GateInput, line: (p: TemplateProblem) => string = problemLine): GateResult {
  const template: TemplateCode | null = isTemplateCode(post.template) ? post.template : null;
  const month = typeof post.newsletter_month === 'string' && post.newsletter_month ? post.newsletter_month : null;
  const data = post.template_data && typeof post.template_data === 'object' && !Array.isArray(post.template_data) ? (post.template_data as Record<string, unknown>) : null;
  const check = validateTemplate({ template, template_data: data, newsletter_month: month });
  if (check.kind === 'plain' || check.ok) return { ok: true };
  const more = check.problems.length > 1 ? ` 외 ${check.problems.length - 1}건` : '';
  return { ok: false, kind: check.kind, problems: check.problems, message: `${WHAT[check.kind]}${check.kind === 'class_open' ? '을' : '를'} 고치세요: ${line(check.problems[0])}${more}` };
}

/**
 * 글 만들기 화면(/admin/write/?id=)이 여는 글인가. 아니면 글쓰기 화면(목록 #edit-번호)이 연다.
 * - 틀 글의 임시저장 · 운영실의 확인 대기(상태 안내 · 요청 취소)
 * - 소식지는 원장님이면 상태와 관계없이(확인 대기 · 공개 소식지도 자료를 고칠 입력 칸이 여기에만 있다)
 */
export function writeOpens(row: Record<string, unknown>, isOwner: boolean): boolean {
  if (!isTemplateCode(row.template)) return false;
  const st = row.status === 'pending' || row.status === 'published' ? row.status : 'draft';
  if (st === 'draft') return true;
  if (isOwner) return TEMPLATES[row.template].data === 'newsletter';
  return st === 'pending';
}
