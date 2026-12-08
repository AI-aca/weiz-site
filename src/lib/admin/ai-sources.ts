/**
 * AI 문장 기록(post_sources) · 걸린 문장 남음 검사 — 작은 순수 모듈(글 자동화 7단계 W4).
 *
 * 원장님 확인 화면(/admin/review/)과 글 만들기 화면이 함께 쓴다. 검사 모듈(../ai-guard.ts)을 import 하지 않는다 —
 * 확인 화면이 큰 검사 코드를 받지 않게(속도). 화면에 보일 규칙 이름은 저장할 때 글 만들기 화면이 붙여 둔다(label).
 *
 * 걸린 문장 남음 검사(leftoverHits, 총괄 결정 2026-12-08):
 *   AI 는 날짜 · 시간 · 숫자 · 요일 · 학년 · 학교 · 사람 이름을 쓰지 못한다(원칙 1). 사람이 직접 쓴 문장은 대상이 아니다.
 *   그래서 검사에 걸린 AI 초안을 [직접 고쳐 쓰기]로 넣은 글은, 걸렸던 문장이 초안 그대로 지금 글에 남아 있으면 확인 요청 · 공개를 막는다.
 *   비교: 걸린 문장(hit.sentence)과 지금 칸 글에서 띄어쓰기 · 줄바꿈 · 보이지 않는 글자 · 문장부호(유니코드 P 갈래, 80자로 자를 때 붙는 … 포함)를
 *     모두 빼고(NFC) 지금 칸 글이 그 문장을 품는지 본다.
 *     → 띄어쓰기 · 줄바꿈 · 문장부호만 바꾸거나 보이지 않는 글자를 끼워 빠져나갈 수 없다. 글자(한글 · 숫자 · 영문 · 기호)를 하나라도 바꾸거나 지우면 "사람이 고친 문장"으로 본다.
 *   걸린 문장이 비어 있는 경우(제목 · 요약 · 본문 전체 길이 초과 등)는 그 칸 전체가 초안과 같을 때만 남음으로 본다.
 *   한계: 걸린 낱말과 상관없는 글자(조사 하나 등)만 바꿔도 "고침"으로 본다. 사람이 고친 문장의 내용은 보지 않는다(사람 문장은 원칙 1 대상이 아님).
 *     80자보다 긴 문장은 걸린 곳 둘레 80자 조각으로 비교한다. 비슷한 모양의 다른 글자(전각 숫자 등)로 바꾸면 고친 것으로 본다.
 *   비교 위치: 글 만들기 화면(write.ts submit), 글 목록 편집기(posts.ts — 저장 · 상태만 공개, 확인 화면 [고쳐서 공개]가 여기로 온다),
 *   원장님 확인 화면(review.ts [공개]). 기록을 읽지 못하면 막는다(모르면 통과시키지 않음).
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type AiData = { classes: { subject: string; desc: string }[] } | { kind: string; topics: string[] };

export interface AiRequest {
  template: 'class_open' | 'event_notice';
  center_id: string | null;
  post_id: number | null;
  data: AiData;
  memo: string;
  again_reason?: string;
}

/** 기록에 남기는 걸린 곳 한 건(label = 화면에 보일 한 줄 "본문 · 요일 · 때: "토요일" — 이유") */
export interface SavedHit {
  rule: string;
  field: string;
  sentence: string;
  match: string;
  label: string;
}

/** 화면이 글을 저장할 때 post_sources 에 함께 쓰는 AI 문장(계획서 1-E 7C 끝 줄) */
export interface AiUsed {
  run_id: number | null;
  run_ids: (number | null)[];
  title: string;
  summary: string;
  body: string;
  /** 자동 검사를 통과한 문장인가([직접 고쳐 쓰기]로 넣은 걸린 초안은 false) */
  passed: boolean;
  /** 걸린 초안이면 그 걸린 곳(통과한 문장은 빈 목록) */
  hits: SavedHit[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const runId = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);

/** "기록 번호 101 · 102" */
export const runIdsText = (ids: (number | null)[]): string => `기록 번호 ${ids.map((x) => (x === null ? '없음' : String(x))).join(' · ')}`;

/** post_sources 한 줄: 입력 · 메모는 가린 값(AI 에 보낸 것과 같은 값) */
export function sourcesRow(postId: number, request: AiRequest, used: AiUsed): Record<string, unknown> {
  return {
    post_id: postId,
    input: { template: request.template, data: request.data },
    memo: request.memo || null,
    ai_output: { run_id: used.run_id, run_ids: used.run_ids, title: used.title, summary: used.summary, body: used.body, passed: used.passed, hits: used.hits },
  };
}

/** post_sources.ai_output 읽기(모양이 다르면 null) */
export function readAiOutput(v: unknown): AiUsed | null {
  const o = obj(v);
  if (typeof o.title !== 'string' || typeof o.body !== 'string') return null;
  const hits = (Array.isArray(o.hits) ? o.hits : []).map((x) => {
    const h = obj(x);
    return { rule: str(h.rule), field: str(h.field), sentence: str(h.sentence), match: str(h.match), label: str(h.label) };
  });
  return {
    run_id: runId(o.run_id),
    run_ids: Array.isArray(o.run_ids) ? o.run_ids.map(runId) : [],
    title: o.title,
    summary: str(o.summary),
    body: o.body,
    passed: o.passed === true,
    hits,
  };
}

/** 비교용으로 띄어쓰기 · 줄바꿈 · 보이지 않는 글자 · 줄임표(문장을 80자로 자를 때 붙는 …)를 뺀다 */
export function squash(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\s\u00AD\u180E\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/gu, '')
    .replace(/\p{P}/gu, '');
}

const FIELDS = ['title', 'summary', 'body'] as const;
type Field = (typeof FIELDS)[number];
const isField = (f: string): f is Field => (FIELDS as readonly string[]).includes(f);

/** 걸렸던 문장 가운데 지금 글에 초안 그대로 남은 것(위 머리말의 비교) */
export function leftoverHits(used: AiUsed | null, now: { title: string; summary: string; body: string }): SavedHit[] {
  if (!used || used.passed || !used.hits.length) return [];
  return used.hits.filter((hit) => {
    if (!isField(hit.field)) return false;
    const current = squash(now[hit.field] ?? '');
    const key = squash(hit.sentence);
    if (!key) return current !== '' && current === squash(used[hit.field]);
    return current.includes(key);
  });
}

/** post_sources 한 줄 읽기(글 1건). 없으면 used = null. 읽기 오류는 error 로 돌려준다(화면이 막는다). */
export async function loadAiSources(
  supabase: SupabaseClient,
  postId: number | string,
): Promise<{ used: AiUsed | null; input: unknown; memo: string; error: { message?: string; code?: string } | null }> {
  const { data, error } = await supabase.from('post_sources').select('input,memo,ai_output').eq('post_id', postId).maybeSingle();
  if (error) return { used: null, input: null, memo: '', error };
  const d = obj(data);
  return { used: readAiOutput(d.ai_output), input: d.input ?? null, memo: str(d.memo), error: null };
}

/** 걸린 문장 남음 검사 문구(글 만들기 · 글 목록 편집기). act = 누른 버튼 이름(확인 요청 · 공개 · 고쳐서 공개 · 저장). */
export const LEFT_TEXT = {
  blocked: (act: string) => `AI 초안에서 자동 검사에 걸린 문장이 고치지 않은 채 남아 있어 ${act}하지 않았습니다. 아래 문장을 고치거나 지운 뒤 다시 누르세요.`,
  listTitle: 'AI 초안에서 걸렸던 문장 — 그대로 남은 곳',
  ok: 'AI 초안에서 걸렸던 문장 모두 고침',
  bad: (n: number) => `AI 초안에서 걸렸던 문장 ${n}곳이 그대로 남음`,
  loadFailed: (act: string, e: string) => `AI 문장 기록을 읽지 못해 ${act}하지 않았습니다. 다시 누르세요. ${e}`,
} as const;

/** 원장님 확인 화면의 "AI 가 쓴 문장" 칸 문구 */
export const REVIEW_TEXT = {
  title: 'AI 가 쓴 문장',
  passed: '자동 검사를 통과한 AI 문장입니다.',
  notPassed: '자동 검사에 걸린 AI 초안을 넣은 글입니다.',
  allSame: '지금 글은 AI 문장과 같습니다.',
  someChanged: '지금 글은 AI 문장에서 고친 곳이 있습니다.',
  same: '지금 글과 같음',
  changed: '고침',
  now: '지금 글',
  hitsTitle: 'AI 초안이 걸렸던 규칙',
  leftNone: '지금 글에 초안 그대로 남은 걸린 문장: 없음',
  leftSome: (n: number) => `지금 글에 초안 그대로 남은 걸린 문장: ${n}곳`,
  publishBlocked: 'AI 초안에서 검사에 걸린 문장이 고치지 않은 채 남아 있어 공개하지 않았습니다. [고쳐서 공개]로 그 문장을 고치거나 지우세요.',
  sourceFailed: 'AI 문장 기록을 읽지 못해 공개하지 않았습니다. 화면을 새로 고친 뒤 다시 누르세요.',
} as const;

/** 남은 곳 한 줄: 저장된 label + 문장 */
export const leftLine = (hit: SavedHit): string => `${hit.label || hit.match}${hit.sentence ? ` 문장: "${hit.sentence}"` : ''}`;

/** post_sources.input 을 확인 화면에 보일 줄로(AI 에 보낸 가린 자료). 모양이 다르면 null — 그때는 칸 이름 그대로 보인다. */
export function inputLines(input: unknown): { label: string; value: string }[] | null {
  const o = obj(input);
  if (o.template !== 'class_open' && o.template !== 'event_notice') return null;
  const d = obj(o.data);
  if (o.template === 'class_open') {
    const list = Array.isArray(d.classes) ? d.classes : [];
    return [{ label: 'AI 에 보낸 반 자료', value: list.map((c) => [str(obj(c).subject), str(obj(c).desc)].filter(Boolean).join(' · ')).join('\n') || '—' }];
  }
  const topics = Array.isArray(d.topics) ? d.topics.map(str) : [];
  return [{ label: 'AI 에 보낸 자료', value: [str(d.kind), ...topics].filter(Boolean).join('\n') || '—' }];
}
