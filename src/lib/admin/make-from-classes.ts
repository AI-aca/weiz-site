/**
 * 자료로 만들기 — 반 표 읽기(프로그램, AI 없음 · 계획서 Mf8Qz3Lk6Rt2Wn9 3절 (나) · P5).
 *
 * 워드 · 한글에서 뽑은 글(doc-extract 의 "| … |" 표)에서 머리 칸이 반 · 과목 · 학년 · 요일 · 시간 · 개강 낱말과 맞는 표를 찾아
 * 줄마다 메모 규칙 읽기(memo-parse.ts readClasses)로 칸 값을 읽는다. 지어내지 않는다:
 *   - 칸마다 quote = 그 표 줄 글자 그대로(자료 글자에 있는 글 — 맞대기 원칙 그대로)
 *   - 짐작(연도 · 오후 …)이 든 값은 'guess'(노란 칸), 한 줄에 값이 둘 이상이면 빈칸(ambiguous)
 *   - 한 줄에서 반이 하나로 읽히지 않으면 그 줄은 넣지 않고 수만 센다(unread)
 *   - 반 표가 둘 이상이면 모두 읽어 차례대로 잇는다. 반을 하나도 못 읽은 표는 그 표로 알린다(무엇을 하면 되는지까지 — [반 더하기])
 * 반은 MAX_CLASSES(40)까지, 넘는 줄은 수만 세어 "반 n개는 넣지 않았습니다"로 알린다(결정 C3 가 — 나눠 만들기는 범위 밖).
 * PDF · 사진은 읽을 글자가 없어 AI 가 읽는다(이 파일은 쓰지 않음).
 *
 * 화면 · DOM · 서버에 기대지 않는 순수 함수(node --test: __tests__/make-from-nl.test.ts).
 */
import { splitTableRow, tableSpans } from '../body-table.ts';
import { MAX_CLASSES } from '../post-template.ts';
import { CLASS_KEYS, type ClassKey, type MfExtracted, type MfField } from './make-from-read.ts';
import { readClasses, type ClassRead, type ReadOptions } from './memo-parse.ts';

/** 머리 칸 낱말(반 표인지 보는 데 쓴다) */
const HEAD_WORD = /반|과목|학년|대상|요일|시간|시각|개강|시작/;
/** 반 이름 칸(머리가 "반" · "반 이름" · "반명") — 값 앞에 "반 이름:" 이름표를 붙여 읽는다 */
const NAME_HEAD = /^(?:반|반\s?이름|반명|강좌|강좌명)$/;

export const MF_CLASS_TEXT = {
  over: (n: number) => `반 ${n}개는 넣지 않았습니다(한 글에 ${MAX_CLASSES}개까지).`,
  unread: (n: number) => `표 줄 ${n}개에서 반을 읽지 못했습니다. 그 반은 다음 걸음 반 칸 맨 아래 [반 더하기]로 직접 넣어 주세요.`,
  /** 반 표처럼 보이는데 반을 하나도 읽지 못한 표(n = 글 안 몇 번째 반 표, head = 머리 칸) */
  tableUnread: (n: number, head: string) =>
    `반 표 ${n}(${head})에서 반을 읽지 못했습니다. 그 표의 반은 다음 걸음 반 칸 맨 아래 [반 더하기]로 직접 넣어 주세요.`,
  /** 개강반: 개설 반 칸으로 넘긴 반 표는 본문 표로 넣지 않는다(방문자 글에 같은 반이 두 번 보이지 않게) */
  inCards: (n: number) => `반 표 ${n}개는 개설 반 칸으로 넣고 본문 표로는 넣지 않습니다.`,
} as const;

export interface ClassTable {
  head: string[];
  /** 자료 줄(나눔 줄 뺌) — 칸 글자와 원래 줄 글자 */
  rows: { cells: string[]; line: string }[];
}

export interface ClassTableRead {
  /** 읽은 반(MAX_CLASSES 까지) — 서버 facts.classes 와 같은 칸 모양 */
  classes: Record<ClassKey, MfField>[];
  /** 표의 자료 줄 수 */
  total: number;
  /** 한도를 넘어 넣지 않은 반 수 */
  over: number;
  /** 반이 하나로 읽히지 않아 넣지 않은 줄 수 */
  unread: number;
  /** 반 표 수(한 글에 둘 이상이면 모두 읽는다) */
  tables: number;
  /** 반을 하나도 읽지 못한 반 표 수 */
  unreadTables: number;
  /** 화면에 보일 안내(넘침 · 못 읽음 · 못 읽은 표) */
  notes: string[];
}

/** 반 표 머리인가(머리 칸 둘 이상이 반 낱말) */
export const isClassHead = (head: readonly string[]): boolean => head.filter((c) => HEAD_WORD.test(c)).length >= 2;

const nameKey = (s: string) => s.replace(/\s+/g, '').normalize('NFC');

/**
 * 개설 반 칸으로 넘어간 반 표(글 표 번호): 머리가 반 표이고, 자료 줄마다 넘긴 반 이름과 같은 칸이 있는 표.
 * 한 줄이라도 넘긴 반이 아니면(반이 아닌 줄이 섞인 표 · 준비물 · 일정 표) 본문에 그대로 둔다.
 */
export function classTableIndexes(tables: readonly { head: readonly string[]; rows: readonly (readonly string[])[] }[], names: readonly string[]): number[] {
  const keys = new Set(names.map(nameKey).filter(Boolean));
  if (!keys.size) return [];
  return tables.flatMap((t, i) => {
    const rows = t.rows.filter((r) => r.some((c) => c.trim()));
    return isClassHead(t.head) && rows.length && rows.every((r) => r.some((c) => keys.has(nameKey(c)))) ? [i] : [];
  });
}

/** 개강반으로 넘길 때 본문에서 반 표를 뺀 복사본(빼지 않으면 x 그대로) */
export function withoutClassTables(x: MfExtracted, names: readonly string[]): { x: MfExtracted; removed: number } {
  const drop = new Set(classTableIndexes(x.tables, names));
  if (!drop.size) return { x, removed: 0 };
  return { x: { ...x, tables: x.tables.filter((_, i) => !drop.has(i)) }, removed: drop.size };
}

/** 글의 반 표를 모두 찾는다(머리 칸 둘 이상이 반 낱말, 자료 줄이 있는 표 — 글 차례대로) */
export function findClassTables(text: string): ClassTable[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: ClassTable[] = [];
  for (const sp of tableSpans(lines)) {
    const head = splitTableRow(lines[sp.head]);
    if (!isClassHead(head)) continue;
    const rows = lines
      .slice(sp.head + 2, sp.end + 1)
      .map((line) => ({ cells: splitTableRow(line), line: line.trim() }))
      .filter((r) => r.cells.some((c) => c !== ''));
    if (rows.length) out.push({ head, rows });
  }
  return out;
}

/** 첫 반 표(없으면 null) */
export const findClassTable = (text: string): ClassTable | null => findClassTables(text)[0] ?? null;

/** 표 한 줄 → 규칙 읽기에 넘길 글("반 이름:" 이름표 · 칸 사이 줄바꿈 없음) */
function rowText(head: readonly string[], cells: readonly string[]): string {
  return cells
    .map((c, i) => (c && NAME_HEAD.test((head[i] ?? '').replace(/\s+/g, ' ').trim()) ? `반 이름: ${c} /` : c))
    .filter(Boolean)
    .join(' ');
}

const emptyField = (problem: string | null = null): MfField => ({ value: '', quote: '', status: 'empty', guess: [], problem });

/** 읽은 반 하나 → 칸 모양(quote 는 표 줄 글자 그대로) */
function fieldsOf(c: ClassRead, line: string): Record<ClassKey, MfField> {
  const out = {} as Record<ClassKey, MfField>;
  for (const k of CLASS_KEYS) {
    const f = c[k];
    if (c.conflicts.some((x) => x.field === k)) out[k] = emptyField('ambiguous');
    else if (!f) out[k] = k === 'days' ? { ...emptyField(), value: [] } : emptyField();
    else
      out[k] = {
        value: Array.isArray(f.value) ? [...f.value] : String(f.value),
        quote: line,
        status: f.guess.length ? 'guess' : 'ok',
        guess: [...f.guess],
        problem: null,
      };
  }
  return out;
}

/** 글의 반 표를 읽는다. 반 표가 없으면 null(AI 가 읽은 반을 그대로 쓴다) */
export function readClassTable(text: string, opts: ReadOptions): ClassTableRead | null {
  const tables = findClassTables(text);
  if (!tables.length) return null;
  const classes: Record<ClassKey, MfField>[] = [];
  let unread = 0;
  let over = 0;
  const tableNotes: string[] = [];
  tables.forEach((table, ti) => {
    let got = 0;
    let missed = 0;
    for (const r of table.rows) {
      const read = readClasses(rowText(table.head, r.cells), opts);
      // 반 하나로 읽히고, 반 이름 말고도 읽은 칸이 하나 이상 있어야 반으로 넣는다("메모" 같은 덧붙임 줄은 넣지 않음)
      const c = read.classes[0];
      if (read.classes.length !== 1 || !CLASS_KEYS.some((k) => k !== 'name' && c[k])) {
        missed += 1;
        continue;
      }
      got += 1;
      if (classes.length >= MAX_CLASSES) {
        over += 1;
        continue;
      }
      classes.push(fieldsOf(c, r.line));
    }
    // 표 전체를 못 읽었으면 그 표로 알리고(줄 수 안내와 겹치지 않게), 일부만 못 읽었으면 줄 수로
    if (!got) tableNotes.push(MF_CLASS_TEXT.tableUnread(ti + 1, table.head.filter(Boolean).join(' · ')));
    else unread += missed;
  });
  const notes = [...(over ? [MF_CLASS_TEXT.over(over)] : []), ...(unread ? [MF_CLASS_TEXT.unread(unread)] : []), ...tableNotes];
  return {
    classes,
    total: tables.reduce((n, t) => n + t.rows.length, 0),
    over,
    unread,
    tables: tables.length,
    unreadTables: tableNotes.length,
    notes,
  };
}
