/**
 * 본문 표 줄 판정 — 한 곳(본문 해석 post-body.ts · 관리자 표 고치기 tableAt · 목록 설명 posts.ts plainText)이 같은 규칙을 쓴다.
 * 가져오는 것이 없는 순수 모듈(posts.ts ↔ post-body.ts 가 서로 가져오지 않게 따로 둔다).
 *
 *   | 머리 | 머리 |   ← 머리 줄: | 로 시작하고 바로 다음 줄이 나눔 줄
 *   | --- | --- |    ← 나눔 줄: 칸 수가 머리 줄과 같고 칸마다 -(앞뒤 : 허용)
 *   | 값 | 값 |      ← 자료 줄: 그 뒤로 | 로 시작하는 줄이 이어지는 동안
 * 이 모양이 아닌 | 줄은 표가 아니라 글자다.
 */

/** | 로 시작하는 줄인가(표 줄 후보) */
export const isTableLine = (line: string): boolean => line.trim().startsWith('|');

/** 표 한 줄을 칸 글자로 나눈다. 앞뒤 | 는 떼고, \| 는 칸 안의 | 글자다. */
export function splitTableRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
}

const SEPARATOR_CELL = /^:?-+:?$/;
/** 나눔 줄(| --- | --- |)인가. 칸 수가 머리 줄과 같아야 한다. */
export function isTableSeparator(line: string, columns: number): boolean {
  if (!isTableLine(line)) return false;
  const cells = splitTableRow(line);
  return cells.length === columns && cells.every((c) => SEPARATOR_CELL.test(c));
}

/** 표 하나의 줄 범위(줄 번호, 0부터): 머리 줄 head, 나눔 줄 head + 1, 자료 줄 head + 2 ~ end(포함). */
export interface TableSpan {
  head: number;
  end: number;
}

/** 줄 목록에서 표를 위에서부터 찾는다. 본문 해석(parseBody)과 같은 순서 · 같은 규칙. */
export function tableSpans(lines: readonly string[]): TableSpan[] {
  const spans: TableSpan[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!isTableLine(lines[i])) continue;
    const columns = splitTableRow(lines[i]).length;
    if (i + 1 >= lines.length || !isTableSeparator(lines[i + 1], columns)) continue;
    let end = i + 1;
    while (end + 1 < lines.length && isTableLine(lines[end + 1])) end += 1;
    spans.push({ head: i, end });
    i = end;
  }
  return spans;
}
