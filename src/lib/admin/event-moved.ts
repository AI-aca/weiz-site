/**
 * 공개된 설명회의 날짜 · 장소가 바뀔 때 신청자 연락 안내(관리자 점검 1219 B-2 · B-3).
 * 예약 알림(문자 · 메일) 방식이 아직 정해지지 않아(HANDOFF 4절) 화면이 학부모에게 알리지 않는다 — 관리자에게 "신청자 n명에게 따로 연락" 한 줄만.
 *   - 총괄: 수정 요청 확인 화면(screens/edit-requests.ts)에서 반영 전에.
 *   - 센터 관리자: 글 화면의 수정 요청 상자(screens/write.ts)에서 — 반영되면 연락하라고.
 * 신청 수는 설명회 화면 · 예약함과 같은 count head(./event-pair.ts applyCount — 취소 · 불참 빼고). 신청자 칸은 읽지 않는다.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { h } from './dom';
import { iGa } from '../josa';
import { applyCount } from './event-pair';

/** 바뀌면 신청자에게 연락해야 하는 일정 칸 */
export const MOVED_KEYS = { event_at: '날짜 · 시각', ends_at: '끝나는 시각', location: '장소' } as const;
type MovedKey = keyof typeof MOVED_KEYS;

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function sameValue(key: MovedKey, a: unknown, b: unknown): boolean {
  const x = text(a);
  const y = text(b);
  if (key === 'location' || !x || !y) return x === y;
  const tx = Date.parse(x);
  const ty = Date.parse(y);
  return Number.isNaN(tx) || Number.isNaN(ty) ? x === y : tx === ty;
}

/** 바뀌는 칸 이름(날짜 · 시각 · 끝나는 시각 · 장소). 바뀌는 것이 없으면 빈 배열 */
export function movedFields(before: Readonly<Record<string, unknown>> | null, after: Readonly<Record<string, unknown>> | null): string[] {
  if (!before || !after) return [];
  return (Object.keys(MOVED_KEYS) as MovedKey[]).filter((k) => k in after && !sameValue(k, before[k], after[k])).map((k) => MOVED_KEYS[k]);
}

export const MOVED_TEXT = {
  owner: '반영하면 이 설명회의',
  manager: '총괄 관리자가 반영하면 이 설명회의',
  /** n: 신청 수(null 못 셈 · undefined 세는 중) */
  line: (who: string, fields: string[], n: number | null | undefined) => {
    const head = `${who} ${fields.join(', ')}${iGa(fields[fields.length - 1] ?? '')} 바뀝니다.`;
    if (n === undefined) return `${head} 신청 수를 세는 중…`;
    if (n === null) return `${head} 이미 신청한 학부모에게 바뀐 내용을 따로 연락해 주세요(신청 수를 세지 못했습니다). 예약 알림은 자동으로 가지 않습니다.`;
    if (n === 0) return `${head} 아직 신청한 사람은 없습니다.`;
    return `${head} 신청자 ${n}명에게 바뀐 내용을 따로 연락해 주세요. 예약 알림은 자동으로 가지 않습니다.`;
  },
  link: '이 설명회 신청자 보기',
} as const;

/**
 * 안내 한 줄(바뀌는 칸이 없으면 null). 신청 수는 뒤에 채운다(처음에는 수 없이 — 못 세면 그대로).
 * who: MOVED_TEXT.owner | MOVED_TEXT.manager
 */
export function movedNote(supabase: SupabaseClient, eventId: string, fields: string[], who: string): HTMLElement | null {
  if (!fields.length || !eventId) return null;
  const line = h('p', { 'data-event-moved-text': '' }, MOVED_TEXT.line(who, fields, undefined));
  const box = h(
    'div',
    { class: 'adm-lock-note', role: 'note', 'data-event-moved': fields.join(',') },
    line,
    h('a', { class: 'adm-btn adm-btn--small', href: `/admin/inquiries/?event=${encodeURIComponent(eventId)}` }, MOVED_TEXT.link),
  );
  void applyCount(supabase, eventId).then((n) => {
    box.dataset.eventMovedCount = n === null ? '' : String(n);
    line.textContent = MOVED_TEXT.line(who, fields, n);
  });
  return box;
}
