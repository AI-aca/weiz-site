/**
 * 글의 검색 · 공유 · RSS 설명(요약, 비면 본문 앞부분). 방문자 첫 화면 JS 에 들지 않게 posts.ts 와 따로 둔다 —
 * 글 화면은 틀 그리기 조각(post-template.ts)과 함께 나중에 받는다.
 */
import { rosterOf, splitTableRow, tableSpans } from './body-table.ts';
import type { Post } from './posts.ts';

/** 사람 이름을 적는 칸의 머리 글자("반 이름" · "학교 이름"은 아님) */
const NAME_HEAD = /^[\s*]*(?:(?:학생|원생|아이)(?:\s*(?:이름|성명))?|이름|성명)(?=[\s*(]|$)/;

/** 본문(제한된 마크다운)을 평범한 글자 한 줄로: 기호·이미지 줄을 빼고 링크는 글자만 남긴다. */
export function plainText(body: string): string {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  // 표: 본문 해석과 같은 규칙으로 표로 판정된 줄만(body-table.ts). 나눔 줄은 빼고, 칸은 빈칸으로 잇는다(칸 글자의 \| 는 |).
  // 표가 아닌 | 줄은 글자 그대로 둔다(2026-12-07 채점 R6).
  // 접는 명단(::: 명단: 제목)은 제목만 남긴다 — 검색 결과 · 공유 미리보기 · RSS 설명에 기호와 학생 줄이 이어 붙었다(공유 걷기 2026-12-26).
  // 명단 문법을 쓰지 않은 표도 머리 칸에 이름이 있으면 학생 줄이므로 표째 뺀다(PR 404 채점 권고 2).
  const kind = new Map<number, 'sep' | 'row'>();
  const title = new Map<number, string>();
  for (const sp of tableSpans(lines)) {
    const roster = rosterOf(lines, sp);
    if (roster) title.set(sp.head - 1, roster.title);
    const people = roster || splitTableRow(lines[sp.head]).some((c) => NAME_HEAD.test(c));
    for (let i = sp.head; i <= sp.end + (roster ? 1 : 0); i += 1) kind.set(i, people || i === sp.head + 1 ? 'sep' : 'row');
  }
  return lines
    .flatMap((line, i) => (kind.get(i) === 'sep' ? [] : kind.get(i) === 'row' ? [splitTableRow(line).join(' ')] : [title.get(i) ?? line]))
    .filter((line) => !/^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line) && !/^\s*\[이미지\s*\d+\]\s*$/.test(line))
    .map((line) => line.replace(/^\s*(#{1,3}\s+|[-*]\s+|\d+[.)]\s+)/, ''))
    .join(' ')
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function cut(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/** 목록·검색 설명: 요약, 비면 본문 앞부분. */
export function postDescription(post: Pick<Post, 'summary' | 'body'>, n = 120): string {
  const summary = post.summary?.replace(/\s+/g, ' ').trim();
  return cut(summary || plainText(post.body), n);
}
