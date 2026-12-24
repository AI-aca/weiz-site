/**
 * 일정(설명회 · 간담회 · 행사)의 제목을 안내 글 제목으로 맞춘다. 일정과 안내 글에 제목을 따로 적으면 같은 설명회가 두 설명회로 보였다(구조 점검 2026-12-24 16번).
 * 안내 글 제목을 고른 까닭: 문자 · 검색으로 받는 주소의 제목이고, 일정 카드를 누르면 열리는 화면의 제목이다.
 * 쓰는 곳: 통합 일정 목록 · 첫 장면 일정(빌드 · 브라우저), 글 속 예약 창, 예약 화면의 일정 고르기. 안내 글이 없거나 못 읽으면 일정 제목 그대로.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface NoticeTitle {
  event_id: string | null;
  title: string;
}

/** 순수 함수 — 시험 src/lib/__tests__/notice-title.test.ts */
export function withNoticeTitles<T extends { id: string; title: string }>(events: readonly T[], notices: readonly Partial<NoticeTitle>[]): T[] {
  const titles = new Map<string, string>();
  for (const n of notices) {
    const title = typeof n.title === 'string' ? n.title.trim() : '';
    if (n.event_id && title && !titles.has(n.event_id)) titles.set(n.event_id, title);
  }
  return events.map((e) => (titles.has(e.id) ? { ...e, title: titles.get(e.id) as string } : e));
}

/** 발행된 안내 글의 일정 번호 · 제목(최근 1000개 — 일정 번호를 주소에 늘어놓지 않는다). id 를 주면 그 일정만. 실패하거나 늦으면(WAIT_MS) 빈 목록 — 제목 때문에 일정이 늦게 나오지 않게 */
const WAIT_MS = 3000;

export function fetchNoticeTitles(sb: Pick<SupabaseClient, 'from'>, id?: string): Promise<Partial<NoticeTitle>[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Partial<NoticeTitle>[]>((resolve) => (timer = setTimeout(() => resolve([]), WAIT_MS)));
  return Promise.race([read(sb, id), late]).finally(() => clearTimeout(timer));
}

async function read(sb: Pick<SupabaseClient, 'from'>, id?: string): Promise<Partial<NoticeTitle>[]> {
  try {
    const q = sb.from('posts').select('event_id,title').eq('status', 'published').eq('template', 'event_notice');
    const { data, error } = await (id ? q.eq('event_id', id) : q.not('event_id', 'is', null)).order('published_at', { ascending: false }).limit(1000);
    return error || !Array.isArray(data) ? [] : (data as Partial<NoticeTitle>[]);
  } catch {
    return [];
  }
}
