/**
 * 관리자 글 목록 카드의 작은 그림 칸 고르기(Item 147 후속, 원장님 승인 2026-12-17) — 순수 함수(DOM · Supabase · JSON import 없음).
 * 예전에는 대표 이미지(cover_url)가 없으면 빈 회색 네모만 보였다. 방문자 카드와 같은 규칙으로 채운다:
 *
 * - 대표 이미지가 있으면 그것(모든 글).
 * - 공지사항 · 입시정보: 방문자 카드 · 글 화면과 같은 기본 사진(notice-photo.ts defaultPhotoName — 공지 다섯 종류 · 입시정보 사진)의
 *   작은 판(/img/{이름}-480.webp). 몇째 사진(a · b · c)인지는 빌드 때 차례 표가 관리자 화면에 없어 글 번호 % 장수
 *   (방문자 화면도 빌드 뒤 새 글은 같은 규칙) — 종류 · 색조는 방문자 화면과 같다.
 * - 입시정보(Item 159 2단계): 본문에 표가 있으면 "표" 미니 면(card-table.ts admissionTable — 방문자 카드의 표 미리보기), 없으면
 *   제목 · 요약 · 분류 · 본문 낱말로 고른 주제 사진(notice-photo.ts admissionTopic — 영재학교 · 과학고 · 자사고·특목고 · 영재교육원 · 입시 일정·전형 · 학습 전략).
 * - 센터 이야기: 방문자 카드와 같은 차례(card-table.ts storyFace) — 글 안 첫 사진(작은 판 검사 통과면 작은 판) →
 *   (내신분석 · 내신 우수자) 본문 표가 있으면 "표" 미니 면 → 그 밖은 분류 이름 면. AI 정물은 쓰지 않는다(방문자 카드와 같음).
 */
import { admissionTable, storyFace } from '../card-table.ts';
import { defaultPhotoName, type DefaultPhotoTable } from '../notice-photo.ts';
import { POST_TYPE_LABEL, cardLabel, toImages, type PostType, type TemplateCode } from '../posts.ts';

export type ListThumb =
  | { kind: 'img'; src: string }
  | { kind: 'table'; label: string }
  | { kind: 'label'; label: string };

/** 기본 사진 작은 판 폭(scripts/images.mjs 가 만드는 가장 작은 폭 — 시험이 모든 기본 사진에 있는지 본다) */
export const DEFAULT_THUMB_WIDTH = 480;

export function defaultThumbSrc(name: string): string {
  return `/img/${name}-${DEFAULT_THUMB_WIDTH}.webp`;
}

/** 관리자 목록 조회 줄(LIST_COLUMNS — 센터 이야기는 images · body, 공지 · 입시정보는 summary(사진 낱말), 공지는 event_id, 입시정보는 body 를 더 받는다) */
export interface ListThumbRow {
  id: number;
  category?: unknown;
  title?: unknown;
  summary?: unknown;
  template?: unknown;
  cover_url?: unknown;
  images?: unknown;
  body?: unknown;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** 센터 이야기 분류 이름이 없을 때 면에 쓰는 글자 */
export const STORY_FALLBACK_LABEL = '센터 이야기';

export function listThumb(row: ListThumbRow, type: PostType, table: DefaultPhotoTable, eventKind: string | null = null): ListThumb {
  const cover = str(row.cover_url).trim();
  if (cover) return { kind: 'img', src: cover };
  const category = str(row.category) || null;
  const template = (str(row.template) || null) as TemplateCode | null;
  if (type === 'admission' && admissionTable({ body: str(row.body) })) {
    return { kind: 'table', label: cardLabel({ type, category, template }) ?? POST_TYPE_LABEL.admission };
  }
  if (type !== 'story') {
    const name = defaultPhotoName(
      { id: row.id, type, category, template, title: str(row.title), summary: str(row.summary) || null, body: str(row.body) },
      table,
      eventKind,
    );
    return { kind: 'img', src: defaultThumbSrc(name) };
  }
  const face = storyFace({ cover_url: null, category, title: str(row.title), images: toImages(row.images), body: str(row.body) });
  if (face.kind === 'cover' || face.kind === 'photo') return { kind: 'img', src: face.src };
  const label = cardLabel({ type, category, template }) ?? STORY_FALLBACK_LABEL;
  return face.kind === 'table' ? { kind: 'table', label } : { kind: 'label', label };
}
