/**
 * 확인 대기 글 · 일정을 누가 요청했나(목록 카드 · 확인 화면 머리 줄). 가져오는 것이 없는 순수 모듈 — 단위 시험(review-warnings.test.ts)이 바로 읽는다.
 */
/** W-HUB 수신 함수가 쓰는 분류(supabase/functions/whub-ingest/config.ts KIND_CATEGORY 와 같은 값) */
export const WHUB_CATEGORIES: readonly string[] = ['내신분석', '내신 우수자'];

/**
 * 요청한 사람:
 *   staff — requested_by 가 있다(DB posts_guard · events 의 확인 요청은 화면 · Data API 요청이면 늘 요청한 계정을 적는다)
 *   whub  — requested_by · author_id 가 모두 비었고 W-HUB 분류의 센터 이야기. 화면 · Data API 로 넣은 글은 DB 가 둘을 적으므로
 *           둘 다 빈 글은 DB 검사를 건너뛰는 서버 쪽(서버 전용 키)이 넣은 글이다. 코드에서 글을 넣는 서버 함수는 whub-ingest 하나뿐이다.
 *           한계: 요청한 계정을 대시보드에서 지우면(on delete set null) 그 글도 비게 된다 — 분류까지 같을 때만 W-HUB 로 본다.
 *   none  — 그 밖에 요청한 사람이 비었다. 요청한 사람을 적지 않는다.
 */
export type Requester = 'staff' | 'whub' | 'none';

export function requesterOf(r: Record<string, unknown>): Requester {
  if (typeof r.requested_by === 'string' && r.requested_by) return 'staff';
  if (r.requested_by == null && r.author_id == null && r.type === 'story' && typeof r.category === 'string' && WHUB_CATEGORIES.includes(r.category)) return 'whub';
  return 'none';
}

/** 요청 줄: "요청 … · 센터 관리자" / "W-HUB 에서 받음 · …" / "요청 …" — 시각은 글 목록 · 계정 카드처럼 이름을 앞에(관리자 화면 맞대 보기 1225) */
export function requestText(from: Requester, when: string): string {
  if (from === 'whub') return ['W-HUB 에서 받음', when].filter(Boolean).join(' · ');
  if (from === 'staff') return [when ? `요청 ${when}` : '', '센터 관리자'].filter(Boolean).join(' · ');
  return when ? `요청 ${when}` : '';
}

/** 확인 화면 머리 줄의 요청 줄(목록 카드 requestText 와 같은 판정, 순서만 "누가 · 언제") */
export function headRequest(from: Requester, when: string): string {
  if (from === 'whub') return when ? `W-HUB 에서 받음 · ${when}` : 'W-HUB 에서 받음';
  if (from === 'staff') return `센터 관리자 · 요청 ${when}`;
  return `요청 ${when}`;
}
