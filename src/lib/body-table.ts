/**
 * 본문 표 줄 판정 — 한 곳(본문 해석 post-body.ts · 관리자 표 고치기 tableAt · 목록 설명 post-description.ts plainText)이 같은 규칙을 쓴다.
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

/** 접는 명단 여는 줄(1 = 펼침, 2 = 제목) · 닫는 줄 · 표 칸 수 — 본문 해석과 목록 설명이 함께 쓴다 */
const ROSTER_OPEN = /^:::\s*명단(\s+펼침)?\s*:\s*(\S.*)$/;
/** 표(sp)가 접는 명단의 표이면 그 제목 · 펼침, 아니면 null: 바로 위가 여는 줄, 바로 아래가 닫는 줄(:::), 2~4칸 */
export function rosterOf(lines: readonly string[], sp: TableSpan): { title: string; open: boolean } | null {
  const m = ROSTER_OPEN.exec((lines[sp.head - 1] ?? '').trim());
  if (!m || (lines[sp.end + 1] ?? '').trim() !== ':::') return null;
  const n = splitTableRow(lines[sp.head]).length;
  return n >= 2 && n <= 4 ? { title: m[2].trim(), open: Boolean(m[1]) } : null;
}

/** 접는 문항표 여는 줄(1 = 제목) — W-HUB 내신분석(whub-ingest render.ts). 첫 칸이 학생 이름인 명단(roster)과 달리 이름 검사를 하지 않는 표라 따로 둔다 */
const QUESTIONS_OPEN = /^:::\s*문항표\s*:\s*(\S.*)$/;
/** 표(sp)가 접는 문항표이면 제목, 아니면 null: 바로 위가 여는 줄, 바로 아래가 닫는 줄(:::), 4~5칸(번호 · 난이도 · 유형 · 단원 · 메모) */
export function questionsOf(lines: readonly string[], sp: TableSpan): string | null {
  const m = QUESTIONS_OPEN.exec((lines[sp.head - 1] ?? '').trim());
  if (!m || (lines[sp.end + 1] ?? '').trim() !== ':::') return null;
  const n = splitTableRow(lines[sp.head]).length;
  return n === 4 || n === 5 ? m[1].trim() : null;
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
