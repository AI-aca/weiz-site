/**
 * 센터 이야기 카드 그림 칸 고르기(계획서 n7k4m9p2q8w3x5z 1단계 PR 1) — 가져오는 것이 거의 없는 순수 모듈(DOM · Supabase 없음).
 * 빌드 카드(PostCard.astro)와 브라우저 카드(client.ts fillCard)가 같은 규칙을 쓴다.
 *
 * 그림 칸 차례(센터 이야기 — 공지는 기본 사진, 입시정보는 대표 이미지 → 본문 표 → 주제 기본 사진, 아래 admissionTable):
 *   1. 대표 이미지(cover_url)가 있으면 그것.
 *   2. 글 안 첫 사진(images[0] — 작은 판이 검사를 통과하면 작은 판).
 *   3. 내신분석 · 내신 우수자: 본문 표 미리보기(extractCardTable — 명단 블록이 먼저, 없으면 본문 첫 표).
 *   4. 그 밖: 주요 정보 면(분류 알약 + 본문 첫 문장 → 요약 → 제목 가운데 처음 있는 것, 3줄 — 그림 받기 없음,
 *      원장님 추가 지시 2026-12-17 "내부 이미지가 없으면 표나 주요 정보를 이미지로"). AI 정물(storyPhotos)은 카드에 쓰지 않는다.
 *
 * 표 칸 글자는 평문 문자열로만 돌려준다: 굵게(**…**) · 링크([글자](주소))는 글자만 남긴다.
 * 그리는 쪽은 Astro 글자 끼우기(빌드 — 자동 escape) · textContent(브라우저)만 쓴다(XSS 방지).
 */
import { splitTableRow, tableSpans } from './body-table.ts';
import { checkedThumb } from './image-thumb.ts';
import type { PostImage } from './posts.ts';

export interface CardTablePreview {
  /** 표 제목: 명단 제목 또는 표 바로 위 소제목(## · ###). 없으면 null */
  caption: string | null;
  head: string[];
  rows: string[][];
  /** 표 전체 자료 줄 수(잘라 내기 전) */
  totalRows: number;
}

export interface CardTableOptions {
  maxCols?: number;
  maxRows?: number;
}

/** 표 미리보기를 먼저 보는 분류(W-HUB 수신 글 — 사진 없이 표만 오는 일이 많다) */
export const TABLE_FIRST_CATEGORIES: readonly string[] = ['내신분석', '내신 우수자'];

/** 접는 명단 여는 줄 · 닫는 줄 · 칸 수 — post-body.ts ROSTER_OPEN · ROSTER_CLOSE · ROSTER_COLUMNS 와 같은 규칙 */
const ROSTER_OPEN = /^:::\s*명단(\s+펼침)?\s*:\s*(\S.*)$/;
const ROSTER_CLOSE = /^:::$/;
const ROSTER_COLUMNS = { min: 2, max: 4 } as const;
const HEADING = /^#{2,3}\s+(\S.*)$/;

/** 인라인 꾸밈을 글자만 남긴다(굵게 · 링크 · 줄 안 공백 정리). */
export function plainCell(s: string): string {
  return s
    .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, '$1')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function fit(cells: string[], n: number): string[] {
  const out = cells.slice(0, n);
  while (out.length < n) out.push('');
  return out;
}

/**
 * 본문에서 카드용 표 하나를 꺼낸다. 없으면 null.
 * - `::: 명단: 제목` 블록(바로 아래 2~4칸 표 + 닫는 줄 — 본문 해석과 같은 판정)이 있으면 그 표, 제목이 caption.
 * - 없으면 본문 첫 표(body-table.ts tableSpans), 바로 위 빈 줄이 아닌 줄이 ## · ### 소제목이면 caption.
 * - 칸은 앞에서 maxCols 개, 줄은 앞에서 maxRows 개만. totalRows 는 전체 자료 줄 수(240줄 명단도 앞 몇 줄만 나눈다).
 * - 자료 줄이 없는 표(머리 줄만)는 미리볼 것이 없어 null.
 */
export function extractCardTable(body: string | null | undefined, opts: CardTableOptions = {}): CardTablePreview | null {
  if (!body) return null;
  const maxCols = Math.max(1, opts.maxCols ?? 4);
  const maxRows = Math.max(1, opts.maxRows ?? 4);
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const spans = tableSpans(lines);
  if (spans.length === 0) return null;
  const ends = new Map(spans.map((sp) => [sp.head, sp.end]));

  let pick: { head: number; end: number; caption: string | null } | null = null;
  for (let i = 0; i < lines.length && !pick; i += 1) {
    const roster = ROSTER_OPEN.exec(lines[i].trim());
    if (!roster) continue;
    const end = ends.get(i + 1);
    if (end === undefined || !ROSTER_CLOSE.test((lines[end + 1] ?? '').trim())) continue;
    const cols = splitTableRow(lines[i + 1]).length;
    if (cols < ROSTER_COLUMNS.min || cols > ROSTER_COLUMNS.max) continue;
    pick = { head: i + 1, end, caption: plainCell(roster[2]) || null };
  }
  if (!pick) {
    const sp = spans[0];
    let above = sp.head - 1;
    while (above >= 0 && lines[above].trim() === '') above -= 1;
    const heading = above >= 0 ? HEADING.exec(lines[above].trim()) : null;
    pick = { head: sp.head, end: sp.end, caption: heading ? plainCell(heading[1]) || null : null };
  }

  const totalRows = pick.end - pick.head - 1;
  if (totalRows <= 0) return null;
  const width = Math.min(splitTableRow(lines[pick.head]).length, maxCols);
  const head = fit(splitTableRow(lines[pick.head]), width).map(plainCell);
  const rows = lines.slice(pick.head + 2, pick.head + 2 + Math.min(totalRows, maxRows)).map((l) => fit(splitTableRow(l), width).map(plainCell));
  return { caption: pick.caption, head, rows, totalRows };
}

/** 카드 그림 칸에 무엇을 그릴지 */
export type StoryFace =
  | { kind: 'cover'; src: string }
  | { kind: 'photo'; src: string }
  | { kind: 'table'; table: CardTablePreview }
  | { kind: 'blank'; text: string };

export interface StoryFaceInput {
  cover_url: string | null;
  category: string | null;
  title?: string;
  summary?: string | null;
  images?: readonly Pick<PostImage, 'url' | 'thumb'>[];
  body?: string;
}

/** 주요 정보 면 글자 상한(3줄 자리 — 넘치면 줄임표, CSS 도 3줄에서 자름) */
export const KEY_TEXT_MAX = 90;
/** 본문 첫 문장 고르기에서 건너뛰는 줄: 표 · 명단 · 소제목 · 사진 줄 */
const NOT_SENTENCE = /^(\||:::|#|!\[|\[이미지)/;

function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * 본문의 첫 문장(표 · 명단 · 소제목 · 사진 줄은 건너뜀, 목록 기호는 뗌, 꾸밈은 글자만). 첫 문장이 너무 짧으면(8자 미만) 그 줄 전체.
 * 없으면 null.
 */
export function keySentence(body: string | null | undefined, max = KEY_TEXT_MAX): string | null {
  for (const raw of (body ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line || NOT_SENTENCE.test(line)) continue;
    const text = plainCell(line.replace(/^([-*]\s+|\d+[.)]\s+)/, ''));
    if (!text) continue;
    const m = /^(.+?[.!?])(?:\s|$)/.exec(text);
    return clip(m && m[1].length >= 8 ? m[1] : text, max);
  }
  return null;
}

/** 주요 정보 면 글자: 본문 첫 문장 → 요약 → 제목 */
export function storyKeyText(post: Pick<StoryFaceInput, 'body' | 'summary' | 'title'>): string {
  const summary = post.summary ? plainCell(post.summary) : '';
  return keySentence(post.body) ?? (summary ? clip(summary, KEY_TEXT_MAX) : clip(plainCell(post.title ?? ''), KEY_TEXT_MAX));
}

/** 센터 이야기 카드 그림 칸(위 차례). */
export function storyFace(post: StoryFaceInput): StoryFace {
  if (post.cover_url) return { kind: 'cover', src: post.cover_url };
  const first = post.images?.[0];
  if (first) return { kind: 'photo', src: checkedThumb(first) ?? first.url };
  if (post.category && TABLE_FIRST_CATEGORIES.includes(post.category)) {
    const table = extractCardTable(post.body);
    if (table) return { kind: 'table', table };
  }
  return { kind: 'blank', text: storyKeyText(post) };
}

/**
 * 입시정보 카드 그림 칸의 표 미리보기(Item 159 2단계, 원장님 1안 승인 2026-12-17): 대표 이미지가 없고 본문에 표가 있으면 그 표
 * (센터 이야기 내신분석 · 내신 우수자와 같은 미니 표 — extractCardTable). 대표 이미지가 있거나 표가 없으면 null → 주제 기본 사진
 * (notice-photo.ts admissionTopic). 빌드 카드(PostCard) · 브라우저 카드(client.ts) · 글 화면(PostArticle — 표가 있으면 맨 위 기본 사진을 두지 않음) ·
 * 사진 차례 표(posts-build.ts — 표 카드는 차례에서 뺌) · 관리자 목록(list-thumb.ts "표" 면)이 같은 판정을 쓴다.
 */
export function admissionTable(post: { cover_url?: string | null; body?: string | null }): CardTablePreview | null {
  if (post.cover_url) return null;
  return extractCardTable(post.body);
}

/** 숫자 칸 글자:숫자(소수 · 쉼표 · 부호) + 짧은 단위 하나까지(6 · 92.5 · 1,200 · 95점 · 12명 · 3문항 · 1등급 · 80%) */
const NUMERIC_CELL = /^[-+]?\d[\d,]*(\.\d+)?\s*(%|점|명|개|문항|등급|위|회|건|학년|반)?$/;

/**
 * 칸마다 숫자 칸인가(자료 줄의 빈 칸이 아닌 글자가 모두 숫자 꼴이고 하나 이상). 숫자 칸은 카드 표에서 가운데 정렬(card-table.css).
 * 빌드 카드(PostCard.astro)와 브라우저 카드(client.ts fillTable)가 같은 판정을 쓴다.
 */
export function numericColumns(table: Pick<CardTablePreview, 'head' | 'rows'>): boolean[] {
  return table.head.map((_, i) => {
    const cells = table.rows.map((r) => (r[i] ?? '').trim()).filter(Boolean);
    return cells.length > 0 && cells.every((c) => NUMERIC_CELL.test(c));
  });
}

/** 표 머리 띠 오른쪽 글자 */
export function tableCountText(table: Pick<CardTablePreview, 'totalRows'>): string {
  return `총 ${table.totalRows}건`;
}
