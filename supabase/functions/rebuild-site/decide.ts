/**
 * rebuild-site 판단 규칙(Deno·Node 둘 다에서 돌도록 외부 의존 없음). 시험: supabase/functions/rebuild-site/decide.test.ts
 *
 * 입력은 Supabase Database Webhook 본문:
 *   { type: 'INSERT' | 'UPDATE' | 'DELETE', table, schema, record, old_record }
 * 또는 수동 요청 { type: 'MANUAL' } (공유 비밀 값은 index.ts 가 먼저 확인한다).
 */
export interface WebhookPayload {
  type?: unknown;
  table?: unknown;
  schema?: unknown;
  record?: Record<string, unknown> | null;
  old_record?: Record<string, unknown> | null;
}

export interface Decision {
  rebuild: boolean;
  /** 기록용 짧은 이유 */
  reason: string;
}

/**
 * 빌드 결과(정적 HTML)에 들어가는 표(2026-12-04 코드 기준): 글(posts-build.ts), 센터(centers.ts),
 * 설명회 상세 페이지(events-build.ts), 통합 실적 첫 값(results-build.ts — 브라우저가 다시 조회하지만 칸 감춤 여부가 빌드 값).
 * 그 밖의 표(예약 등)는 정적 페이지와 무관하다.
 */
export const STATIC_TABLES = ['posts', 'centers', 'events', 'results'] as const;
/** posts 를 뺀 표는 변경마다 다시 빌드한다(관리자만 바꾸고 자주 바뀌지 않는다). */
const ALWAYS_TABLES: readonly string[] = ['centers', 'events', 'results'];

const isPublished = (row: Record<string, unknown> | null | undefined) => row?.status === 'published';

export function decide(payload: WebhookPayload): Decision {
  const type = typeof payload.type === 'string' ? payload.type.toUpperCase() : '';
  if (type === 'MANUAL') return { rebuild: true, reason: 'manual' };
  if (!['INSERT', 'UPDATE', 'DELETE'].includes(type)) return { rebuild: false, reason: `unknown type ${String(payload.type)}` };
  if (payload.schema !== undefined && payload.schema !== 'public') return { rebuild: false, reason: 'not public schema' };

  const table = payload.table;
  if (typeof table === 'string' && ALWAYS_TABLES.includes(table)) return { rebuild: true, reason: `${table} ${type}` };
  if (table !== 'posts') return { rebuild: false, reason: `table ${String(table)} is not built statically` };

  // 글: 발행 상태였거나 지금 발행 상태인 변경만. 임시저장끼리의 수정·임시저장 삭제는 정적 페이지와 무관하다.
  const now = isPublished(payload.record);
  const before = isPublished(payload.old_record);
  if (type === 'INSERT') return now ? { rebuild: true, reason: 'post published' } : { rebuild: false, reason: 'draft inserted' };
  if (type === 'DELETE') return before ? { rebuild: true, reason: 'published post deleted' } : { rebuild: false, reason: 'draft deleted' };
  if (now && before) return { rebuild: true, reason: 'published post updated' };
  if (now) return { rebuild: true, reason: 'post published' };
  if (before) return { rebuild: true, reason: 'post unpublished' };
  return { rebuild: false, reason: 'draft updated' };
}

/** 같은 길이 비교에서 시간 차로 값을 추측하지 못하게 끝까지 비교한다. */
export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
