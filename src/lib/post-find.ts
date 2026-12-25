/**
 * 방문자 글 목록 찾기(운영 점검 1차 Item 166 가-9): 공지사항 · 센터 이야기 · 입시정보 목록에서 제목 · 낱말로 예전 글을 찾는다.
 *
 * - 찾기 자료: 빌드 때 목록마다 정적 파일(/post-find/<목록>.json, src/pages/post-find/[list].json.ts)을 만든다. 방문자가 처음 찾을 때만 받는다
 *   (DB 요청 없음 · 첫 화면 무게 그대로). 넣는 칸은 발행돼 방문자에게 이미 보이는 글의 카드 칸뿐 — 본문 · 글 안 사진 목록 · 틀 자료 · 내부 칸은
 *   넣지 않고, 카드 그림 칸(센터 이야기 주요 정보 면 · 표 미리보기)은 빌드 때 카드와 같은 판정으로 미리 만든 결과만 넣는다(총괄 결정 2026-12-18 A).
 * - 검색 엔진: 파일 경로 /post-find/ 는 robots.txt 에서 막고 사이트맵에 넣지 않는다.
 * - 찾는 말: 주소 ?q= 에 남긴다(뒤로 가기 · 공유). 앞뒤 공백 · 겹친 공백을 정리하고 FIND_MAX 자까지. 공백으로 나눈 낱말이 모두 들어 있는 글
 *   (제목 · 요약 · 종류 이름 · 카드 주요 정보 글 · 표 제목, 공백 · 대소문자 무시).
 */
import type { CardTablePreview, StoryFace } from './card-table.ts';
import { admissionTable, storyFace } from './card-table.ts';
import type { PostEvent } from './post-event.ts';
import { cardLabel, inNoticeKind, noticeKind, type PostSummary, type PostType } from './posts.ts';
import type { Scope } from './posts-data.ts';

/** 찾는 말 최대 글자 수 */
export const FIND_MAX = 40;

/** 찾기 파일 한 줄: 목록 카드 칸 + 미리 판정한 카드 그림 칸 + 짝 일정(공개 칸) */
export type FindEntry = Pick<PostSummary, 'id' | 'type' | 'center_id' | 'category' | 'title' | 'summary' | 'cover_url' | 'pinned' | 'published_at'> & {
  template: PostSummary['template'];
  event_id: string | null;
  /** 안내 글 없는 일정 카드의 주소(event-cards.ts) */
  href?: string;
  /** 소식지의 달(카드 사진 위 글자 — 소식지에만) */
  newsletter_month?: string | null;
  /** 대표 사진 위에 제목을 얹지 않는 글(켠 글에만) */
  cover_plain?: true;
  /** 센터 이야기 카드 그림 칸(card-table.ts storyFace 결과) */
  face?: StoryFace;
  /** 입시정보 카드 표 미리보기(card-table.ts admissionTable 결과, 없으면 null) */
  table?: CardTablePreview | null;
  /** 설명회·간담회 안내 글의 짝 일정(방문자 칸) */
  ev?: PostEvent | null;
};

/** 목록 → 찾기 파일 이름(확장자 없이): hub-notice · hub-admission · songdo-story · songdo-notice */
export function findListKey(scope: Pick<Scope, 'type' | 'centerId'>): string {
  return `${scope.centerId ?? 'hub'}-${scope.type}`;
}

export function findIndexPath(scope: Pick<Scope, 'type' | 'centerId'>): string {
  return `/post-find/${findListKey(scope)}.json`;
}

/** 빌드: 글 한 개 → 찾기 파일 한 줄(본문 · 글 안 사진 목록 · 틀 자료 · 상태 · 수정 시각은 넣지 않는다) */
export function toFindEntry(p: PostSummary, ev: PostEvent | null): FindEntry {
  const e: FindEntry = {
    id: p.id,
    type: p.type,
    center_id: p.center_id,
    category: p.category,
    title: p.title,
    summary: p.summary,
    cover_url: p.cover_url,
    pinned: p.pinned,
    published_at: p.published_at,
    template: p.template,
    event_id: p.event_id ?? null,
  };
  if (p.type === 'story') e.face = storyFace(p);
  if (p.type === 'admission') e.table = admissionTable(p);
  if (p.newsletter_month) e.newsletter_month = p.newsletter_month;
  if (p.cover_plain) e.cover_plain = true;
  if (ev) e.ev = ev;
  if (p.href) e.href = p.href;
  return e;
}

/** 찾는 말 다듬기: 앞뒤 공백 빼고 공백 여럿은 하나로, FIND_MAX 자까지 */
export function tidyQuery(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').slice(0, FIND_MAX).trim();
}

const squash = (s: string): string => s.replace(/\s+/g, '').toLowerCase();

/** 찾기에 쓰는 글자: 제목 · 요약 · 종류 이름 · 카드 주요 정보 글 · 표 제목 */
export function findText(e: Pick<FindEntry, 'type' | 'title' | 'summary' | 'category' | 'template' | 'face' | 'table' | 'ev'>): string {
  const face = e.face?.kind === 'blank' ? e.face.text : e.face?.kind === 'table' ? (e.face.table.caption ?? '') : '';
  return [e.title, e.summary ?? '', cardLabel(e, e.ev?.kind ?? null) ?? '', face, e.table?.caption ?? ''].join(' ');
}

/** 공백으로 나눈 낱말이 모두 들어 있는가(빈 말이면 늘 맞음) */
export function matchesQuery(text: string, q: string): boolean {
  const words = tidyQuery(q).split(' ').map(squash).filter(Boolean);
  if (!words.length) return true;
  const hay = squash(text);
  return words.every((w) => hay.includes(w));
}

/** 분류(센터 이야기 · 입시정보) · 공지 종류 칩과 함께 거르기 — PostList.astro keepCategory 와 같은 판정 */
export function inFilter(e: Pick<FindEntry, 'category' | 'template' | 'ev'>, category: string | null, kind: string | null): boolean {
  if (category && e.category !== category) return false;
  if (kind && !inNoticeKind(noticeKind(e, e.ev?.kind ?? null), kind)) return false;
  return true;
}

/** 찾기 파일 읽기(모양이 맞지 않는 줄은 버린다) */
export function readFindEntries(raw: unknown, type: PostType): FindEntry[] {
  if (!Array.isArray(raw)) throw new Error('찾기 파일 모양이 다릅니다.');
  return raw.filter((r): r is FindEntry => Boolean(r) && typeof r === 'object' && typeof (r as FindEntry).id === 'number' && typeof (r as FindEntry).title === 'string' && (r as FindEntry).type === type);
}

/** 화면 글 */
export const FIND_TEXT = {
  label: '글 찾기',
  placeholder: '제목 · 낱말',
  submit: '찾기',
  clear: '찾기 지우기',
  found: (q: string, n: number) => `'${q}' 찾은 글 ${n}건`,
  none: (q: string) => `'${q}'에 맞는 글이 없습니다. 다른 낱말로 찾아 보세요.`,
  partial: '예전 글 목록을 불러오지 못해 지금 화면에 있는 글에서만 찾았습니다.',
  searching: '찾는 중…',
} as const;
