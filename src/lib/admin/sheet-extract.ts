/**
 * 브라우저 엑셀(.xlsx · .xlsm) · CSV 글자 뽑기 순수 모듈 — 자료로 만들기가 워드(doc-extract.ts)와 같은 길로 쓴다.
 * 외부 라이브러리 없이 이 기기에서 연다(ZIP · XML 읽기는 doc-extract.ts 것을 같이 쓴다). 파일 자체는 보내지 않는다.
 *
 *  1. 화면에 보이는 대로: 날짜 · 시각 · 백분율 · 쉼표 · "원" 같은 꼬리말은 칸 서식을 따른다. 서식에 연도가 안 보이면 연도를 적지 않는다
 *     (엑셀이 속에 넣어 둔 연도를 사실처럼 넘기지 않게). 계산식은 엑셀이 마지막에 저장한 값만 읽는다.
 *  2. 숨긴 시트 · 줄 · 열은 읽지 않고 알린다(보이지 않는 연락처 등이 말없이 나가지 않게).
 *  3. 학생 이름 · 연락처로 보이는 열은 후보로만 고른다(./sheet-people.ts). 화면에서 사용자가 확정한 열만 applyPeople 이 비운다 —
 *     확정하기 전의 글(text)은 후보를 모두 뺀 것이라, 확정을 건너뛰어도 이름이 나가지 않는다.
 *  4. 빈 줄로 나뉜 덩어리마다: 칸이 하나뿐인 앞줄은 문단, 나머지는 표. 세로로 합친 칸은 합친 줄마다 같은 글을 적는다.
 *  5. 그림 · 차트 · 메모는 있을 때만 "읽지 않은 것" 한 줄. 저장된 값이 없는 계산식 칸 · 오류 칸은 자리와 함께 알린다.
 *
 * 시험: node --test src/lib/admin/__tests__/sheet-extract.test.ts
 */
import {
  DOC_LIMITS,
  DocFail,
  OLE2_MAGIC,
  childElements,
  finishBlocks,
  firstChild,
  hasPrefix,
  normalizeParagraphText,
  parseXml,
  parseZipEntries,
  readZipEntry,
  type DocBlock,
  type DocExtractOptions,
  type DocExtractStats,
  type XmlNode,
} from './doc-extract.ts';
import { dropPeople, findPeople, isPersonHead, type PeopleColumn, type PeopleSheet } from './sheet-people.ts';
import { decodeText } from './text-decode.ts';

export type SheetErrorCode = 'only_unread' | 'empty_file' | 'file_too_large' | 'old_or_locked' | 'not_sheet' | 'corrupt' | 'too_large' | 'too_complex' | 'unsupported_browser' | 'encoding' | 'empty_document' | 'only_person';

export const SHEET_ERROR_TEXT: Readonly<Record<SheetErrorCode, string>> = {
  empty_file: '파일이 비어 있습니다. 내용을 확인한 뒤 다시 올려 주세요.',
  file_too_large: '파일 크기가 10MB를 넘습니다. 필요한 시트만 새 파일로 저장해 올려 주세요.',
  old_or_locked: '암호가 걸렸거나 옛 형식(.xls)인 엑셀 파일이라 읽지 못합니다. 암호를 풀고 엑셀에서 .xlsx 로 저장해 올려 주세요.',
  not_sheet: '엑셀 파일로 읽지 못했습니다. 엑셀에서 .xlsx 로 다시 저장해 올려 주세요.',
  corrupt: '파일이 손상되어 읽지 못했습니다. 엑셀에서 다시 저장해 올려 주세요.',
  too_large: '엑셀 안 내용이 너무 커서 열 수 없습니다. 필요한 시트만 새 파일로 저장해 올려 주세요.',
  too_complex: '엑셀 안 칸이 너무 많아 읽지 못했습니다. 필요한 시트만 새 파일로 저장해 올려 주세요.',
  unsupported_browser: '이 브라우저에서는 엑셀 파일을 열 수 없습니다. 최신 브라우저를 쓰거나 PDF로 저장해 올려 주세요.',
  encoding: 'CSV 파일의 글자를 읽지 못했습니다(글자 깨짐). 엑셀에서 열어 .xlsx 로 저장해 올려 주세요.',
  empty_document: '엑셀에서 읽을 수 있는 글자를 찾지 못했습니다. 그림만 들어 있거나 숨긴 시트뿐인지 확인해 주세요.',
  only_unread: '계산식 결과가 파일에 저장되어 있지 않거나 오류 칸뿐이라 읽을 값이 없습니다. 엑셀에서 열어 저장한 뒤 다시 올려 주세요.',
  only_person: '고른 열을 모두 빼면 보낼 내용이 없습니다. 체크를 풀거나 [자료 빼기]를 눌러 주세요.',
};

export const SHEET_WARNING_TEXT = {
  /** 뺀 이름이 다른 칸(비고 · 안내 글 · 다른 시트)에 또 있어 가린 곳 */
  masked: (n: number) => `뺀 이름이 다른 칸 ${n.toLocaleString('en-US')}곳에 또 있어 그 이름만 ○○○로 가렸습니다.`,
  /** 저장된 값이 없는 계산식 칸 · 오류 칸(#DIV/0! 등) — 자리는 앞의 다섯 곳까지 */
  unread: (cells: readonly string[]) =>
    `값을 읽지 못한 칸 ${cells.length.toLocaleString('en-US')}개는 비워 두었습니다(${cells.slice(0, 5).join(', ')}${cells.length > 5 ? ' …' : ''}). 계산식 결과가 파일에 저장되지 않았거나 오류가 난 칸입니다. 엑셀에서 열어 저장한 뒤 다시 올리거나 값을 메모 칸에 적어 주세요.`,
  hidden: (what: readonly string[]) => `숨긴 ${what.join(' · ')}은 읽지 않았습니다. 필요하면 엑셀에서 숨기기를 풀고 다시 올려 주세요.`,
  skipped: (what: readonly string[]) => `읽지 않은 것: ${what.join(', ')}. 그 안의 글자가 필요하면 캡처해 [사진/캡처]로 올려 주세요.`,
} as const;

export const SHEET_LIMITS = { cells: 50_000, sheets: 50, millis: 4000 } as const;

export type SheetExtractResult =
  | { ok: true; blocks: DocBlock[]; stats: DocExtractStats & { sheetCount: number }; text: string; warnings: string[]; people: PeopleColumn[]; draft: SheetDraft }
  | { ok: false; code: SheetErrorCode; message: string };
/** 읽은 그대로의 시트(화면 메모리에만) — 뺄 열을 고를 때마다 applyPeople 로 글을 다시 만든다 */
export interface SheetDraft {
  sheets: PeopleSheet[];
  warnings: readonly string[];
  unread: readonly string[];
}

class SheetFail extends Error {
  readonly code: SheetErrorCode;
  constructor(code: SheetErrorCode) {
    super(SHEET_ERROR_TEXT[code]);
    this.code = code;
  }
}
const fail = (code: SheetErrorCode): SheetExtractResult => ({ ok: false, code, message: SHEET_ERROR_TEXT[code] });

// ── 칸 서식 ───────────────────────────────────────────

/** 엑셀 기본 서식 번호 가운데 날짜 · 시각 · 수(파일에는 번호만 적힌다). 27~58 은 한국어 엑셀의 날짜 · 시각 */
const BUILTIN: Readonly<Record<number, string>> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%',
  14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm',
  27: 'yyyy"年" mm"月" dd"日"', 28: 'mm-dd', 29: 'mm-dd', 30: 'mm-dd-yy', 31: 'yyyy"년" mm"월" dd"일"', 32: 'h"시" mm"분"', 33: 'h"시" mm"분" ss"초"', 34: 'yyyy-mm-dd', 35: 'yyyy-mm-dd', 36: 'yyyy"年" mm"月" dd"日"',
  37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00', 41: '#,##0', 42: '#,##0', 43: '#,##0.00', 44: '#,##0.00', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0',
  50: 'yyyy"年" mm"月" dd"日"', 51: 'mm-dd', 52: 'yyyy-mm-dd', 53: 'yyyy-mm-dd', 54: 'mm-dd', 55: 'yyyy-mm-dd', 56: 'yyyy-mm-dd', 57: 'yyyy"年" mm"月" dd"日"', 58: 'mm-dd',
};
const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];
const two = (n: number) => String(n).padStart(2, '0');

/** 1.1000000000000001 같은 계산 찌꺼기 없이 */
const plainNumber = (n: number): string => String(Number(n.toPrecision(12)));

function numberText(n: number, code: string): string {
  // 양수;음수;0;글자 가운데 맞는 토막
  const parts = code.split(';');
  const neg = n < 0 && parts.length > 1 && parts[1] !== '';
  const part = neg ? parts[1] : n === 0 && parts[2] ? parts[2] : parts[0];
  // 색 · 조건 · 자리 채움을 걷고, 따옴표 글과 \글자는 그대로 둔다
  const cleaned = part.replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/\[[^\]]*\]/g, '').replace(/_./g, '').replace(/\*./g, '');
  const tokens = [...cleaned.matchAll(/"([^"]*)"|\\(.)|([0#?][0#?,.]*)|(.)/g)];
  const digits = tokens.find((t) => t[3])?.[3];
  if (!digits) return plainNumber(n);
  const percent = tokens.some((t) => t[4] === '%');
  const decimals = (digits.split('.')[1] ?? '').replace(/[^0#?]/g, '');
  const must = decimals.replace(/[^0]/g, '').length;
  const v = Number((Math.abs(n) * (percent ? 100 : 1)).toPrecision(12));
  let num = v.toFixed(Math.min(decimals.length, 10));
  if (decimals.length > must) num = num.replace(new RegExp(`(\\.\\d{${must}}\\d*?)0+$`), '$1').replace(/\.$/, '');
  if (/,\d*[0#?]/.test(digits) || /[0#?],[0#?]/.test(digits)) num = num.replace(/^\d+/, (d) => d.replace(/\B(?=(\d{3})+$)/g, ','));
  // 0000 처럼 앞자리를 채우는 서식(번호)
  const lead = digits.split('.')[0].replace(/[^0]/g, '').length;
  if (!digits.includes(',')) num = num.replace(/^\d+/, (d) => d.padStart(lead, '0'));
  let done = false;
  const out = tokens
    .map((t) => {
      if (t[3]) return done ? '' : ((done = true), num);
      return t[1] ?? t[2] ?? t[4] ?? '';
    })
    .join('')
    .trim();
  return n < 0 && !neg ? `-${out}` : out;
}

/** 날짜 · 시각 서식이면 보이는 토막만(연도가 안 보이면 연도 없이) */
function dateText(serial: number, code: string, date1904: boolean): string | null {
  const c = code.split(';')[0].replace(/"[^"]*"|\\./g, '').replace(/\[\$[^\]]*\]/g, '');
  const elapsed = /\[(h+|m+|s+)\]/i.test(c);
  const f = c.replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').toLowerCase().replace(/general|g\/표준/g, '');
  if (!/[ymdhsa]/.test(f) || /[0#?](?!$)/.test(f.replace(/s+\.0+/g, ''))) return null;
  const secs = Math.round(serial * 86_400);
  if (elapsed) {
    const m = Math.floor(secs / 60);
    return `${Math.floor(m / 60)}:${two(m % 60)}`;
  }
  const bare = f.replace(/am\/pm|a\/p/g, '');
  const hasH = /h/.test(bare);
  const hasS = /s/.test(bare);
  // m 은 시 · 초와 붙어 있으면 분
  const noMin = bare.replace(/h+[^ymda]*?m+/g, 'h').replace(/m+[^ymdah]*?s/g, 's');
  const y = /y/.test(noMin);
  const mo = /m/.test(noMin);
  const d = /(?:^|[^d])d{1,2}(?!d)/.test(noMin);
  const wd = /a{3,4}|d{3,4}/.test(noMin);
  if (serial < 0 || serial > 2_958_466) return null;
  // 1900 방식은 없는 날(1900-02-29)을 세므로 60 이상은 하루를 뺀 자리가 1899-12-30 기준과 맞는다
  const days = Math.floor(secs / 86_400) + (date1904 ? 1462 : 0);
  const at = new Date(Date.UTC(1899, 11, days < 60 ? 31 : 30) + days * 86_400_000);
  const [Y, M, D] = [at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate()];
  let day = '';
  if (y && mo && d) day = `${Y}-${two(M)}-${two(D)}`;
  else day = [y ? `${Y}년` : '', mo ? `${M}월` : '', d ? `${D}일` : ''].filter(Boolean).join(' ');
  if (wd) day = day ? `${day}(${WEEKDAY[at.getUTCDay()]})` : WEEKDAY[at.getUTCDay()];
  const s = ((secs % 86_400) + 86_400) % 86_400;
  const time = hasH ? `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}` : hasS ? `${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : '';
  return [day, time].filter(Boolean).join(' ') || null;
}

/** 수 칸 → 엑셀 화면에 보이는 글자 */
export function cellNumberText(raw: string, code: string, date1904 = false): string {
  const n = Number(raw);
  if (raw.trim() === '' || !Number.isFinite(n)) return raw.trim();
  if (!code || /^general$/i.test(code) || code === '@') return plainNumber(n);
  return dateText(n, code, date1904) ?? numberText(n, code);
}

// ── 줄 묶음 → 문단 · 표 ────────────────────────────────

/** 빈 줄로 나뉜 덩어리 → 문단(칸 하나뿐인 앞줄) + 표 */
export function gridBlocks(grid: readonly (readonly string[])[]): DocBlock[] {
  const out: DocBlock[] = [];
  let run: string[][] = [];
  const flush = () => {
    let rows = run;
    run = [];
    while (rows.length && rows[0].filter(Boolean).length === 1) {
      out.push({ type: 'paragraph', text: rows[0].find(Boolean) as string });
      rows = rows.slice(1);
    }
    if (!rows.length) return;
    const width = Math.max(...rows.map((r) => r.length));
    rows = rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
    const cols = Array.from({ length: width }, (_, i) => i).filter((i) => rows.some((r) => r[i]));
    if (!cols.length) return;
    out.push({ type: 'table', rows: rows.map((r) => cols.map((i) => r[i])) });
  };
  for (const r of grid) {
    if (r.some(Boolean)) run.push([...r]);
    else flush();
  }
  flush();
  return out;
}

/**
 * 시트마다의 격자 → 문단 · 표. drop 에 고른 후보의 칸만 비우고, 뺀 이름이 다른 칸 · 다른 시트 · 시트 이름에 또 있으면 그 이름만 가린다.
 * 시트 이름은 글이 있는 시트가 둘 이상일 때만 제목으로.
 */
export function applyPeople(draft: SheetDraft, drop: readonly PeopleColumn[], max?: number): SheetExtractResult {
  const cut = dropPeople(draft.sheets, drop);
  // 빈 줄(덩어리 나눔)은 원래 빈 줄만: 칸을 모두 뺀 줄은 표를 가르지 않는다
  const made = cut.sheets
    .map((s, n) => ({ name: s.name, blocks: gridBlocks(s.grid.filter((r, i) => r.some(Boolean) || !draft.sheets[n].grid[i].some(Boolean))) }))
    .filter((m) => m.blocks.length);
  const blocks = made.flatMap((m) => (made.length > 1 && m.name ? [{ type: 'heading', level: 2, text: normalizeParagraphText(m.name) } as DocBlock, ...m.blocks] : m.blocks));
  const warns = [...(cut.masked ? [SHEET_WARNING_TEXT.masked(cut.masked)] : []), ...(draft.unread.length ? [SHEET_WARNING_TEXT.unread(draft.unread)] : []), ...draft.warnings];
  const r = finishBlocks(blocks, warns, max);
  if (!r.ok) return fail(drop.length ? 'only_person' : draft.unread.length ? 'only_unread' : 'empty_document');
  return { ok: true, blocks: r.blocks, stats: { ...r.stats, sheetCount: made.length }, text: r.text, warnings: r.warnings, people: [], draft };
}

/** 읽은 시트 → 결과. 후보가 있으면 모두 뺀 글을 담아 둔다(화면에서 확정하기 전에는 이 글도 보내지 않는다) */
function build(sheets: PeopleSheet[], warnings: string[], unread: readonly string[], max?: number): SheetExtractResult {
  const draft: SheetDraft = { sheets, warnings, unread };
  const people = findPeople(sheets);
  const r = applyPeople(draft, people, max);
  if (r.ok) return { ...r, people };
  if (!people.length) return r;
  return { ok: true, blocks: [], stats: { charCount: 0, paragraphCount: 0, headingCount: 0, tableCount: 0, truncated: false, sheetCount: 0 }, text: '', warnings: [], people, draft };
}

// ── CSV ──────────────────────────────────────────────

/** 따옴표 · 칸 안 줄바꿈까지 읽는다. 나눔 글자(쉼표 · 탭 · 쌍반점)는 첫 줄에 가장 많은 것 */
export function parseCsv(text: string): string[][] {
  const first = text.slice(0, text.indexOf('\n') < 0 ? undefined : text.indexOf('\n')).replace(/"[^"]*"/g, '');
  const sep = [',', '\t', ';'].map((s) => ({ s, n: first.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let cells = 0;
  const end = () => {
    if (++cells > SHEET_LIMITS.cells) throw new SheetFail('too_complex');
    row.push(normalizeParagraphText(cell));
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) end();
    else if (ch === '\n') {
      end();
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell || row.length) {
    end();
    rows.push(row);
  }
  return rows;
}

// ── .xlsx ────────────────────────────────────────────

/** 글자 묶음(<si> · <is>): <t> 와 <r><t> 만 — 읽는 소리(<rPh>)는 뺀다 */
const richText = (n: XmlNode): string =>
  childElements(n)
    .map((c) => (c.local === 't' ? c.children.filter((x) => typeof x === 'string').join('') : c.local === 'r' ? richText(c) : ''))
    .join('');
const nodeText = (n: XmlNode | null): string => (n ? n.children.filter((x) => typeof x === 'string').join('') : '');
const on = (v: string | undefined): boolean => v === '1' || v === 'true';

/** "BC12" → [줄 11, 열 54] */
function cellAt(ref: string): [number, number] | null {
  const m = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/.exec(ref);
  if (!m) return null;
  return [Number(m[2]) - 1, [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1];
}

interface Book {
  shared: string[];
  /** 칸 모양 번호 → 서식 */
  formats: string[];
  date1904: boolean;
  cells: number;
  deadline: number;
  hidden: Set<string>;
  /** 값을 읽지 못한 칸 자리(A1 …) */
  unread: string[];
}

function sheetGrid(root: XmlNode, book: Book): string[][] {
  const hiddenCols: [number, number][] = [];
  for (const cols of childElements(root, 'cols'))
    for (const c of childElements(cols, 'col')) if (on(c.attrs.hidden)) hiddenCols.push([Number(c.attrs.min) - 1, Number(c.attrs.max) - 1]);
  const colHidden = (k: number) => hiddenCols.some(([a, b]) => k >= a && k <= b);
  const rows = new Map<number, Map<number, string>>();
  const hiddenRows = new Set<number>();
  let r = -1;
  for (const data of childElements(root, 'sheetData')) {
    for (const row of childElements(data, 'row')) {
      r = row.attrs.r ? Number(row.attrs.r) - 1 : r + 1;
      if (Date.now() > book.deadline) throw new SheetFail('too_complex');
      const hide = on(row.attrs.hidden);
      if (hide) hiddenRows.add(r);
      const cells = new Map<number, string>();
      let k = -1;
      for (const c of childElements(row, 'c')) {
        k = cellAt(c.attrs.r ?? '')?.[1] ?? k + 1;
        const t = c.attrs.t ?? 'n';
        const v = nodeText(firstChild(c, 'v'));
        const inline = firstChild(c, 'is');
        let text = '';
        if (t === 's') text = book.shared[Number(v)] ?? '';
        else if (t === 'inlineStr') text = inline ? richText(inline) : '';
        else if (t === 'str') text = v;
        else if (t === 'b') text = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : '';
        else if (t === 'd') text = v;
        else if (t === 'n') text = cellNumberText(v, book.formats[Number(c.attrs.s ?? 0)] ?? '', book.date1904);
        text = normalizeParagraphText(text);
        // 계산식인데 저장된 값이 아예 없거나(값이 빈 글이면 <v> 는 있다) 오류 칸: 말없이 비우지 않는다
        if (!text && !hide && !colHidden(k) && (t === 'e' || (firstChild(c, 'f') && !firstChild(c, 'v')))) book.unread.push(c.attrs.r || `${r + 1}번째 줄`);
        if (!text) continue;
        if (++book.cells > SHEET_LIMITS.cells) throw new SheetFail('too_complex');
        if (hide) book.hidden.add('줄');
        else if (colHidden(k)) book.hidden.add('열');
        else cells.set(k, text);
      }
      if (!hide) rows.set(r, cells);
    }
  }
  // 세로로 합친 칸: 합친 줄마다 같은 글(엑셀 화면에서 그 줄들에 걸쳐 보인다). 가로는 한 번만
  for (const m of childElements(root, 'mergeCells').flatMap((x) => childElements(x, 'mergeCell'))) {
    const [a, b] = (m.attrs.ref ?? '').split(':').map(cellAt);
    if (!a || !b || b[0] <= a[0]) continue;
    const text = rows.get(a[0])?.get(a[1]);
    if (!text) continue;
    // 다른 칸이 있는 줄에만(합친 칸 하나로 된 큰 제목이 줄 수만큼 되풀이되지 않게)
    for (const [i, row] of rows) if (i > a[0] && i <= b[0] && row.size && !row.has(a[1])) row.set(a[1], text);
  }
  // 가로로 합친 이름 머리는 덮은 열 모두에 적는다(그 아래 값도 같은 후보에 들게)
  for (const m of childElements(root, 'mergeCells').flatMap((x) => childElements(x, 'mergeCell'))) {
    const [a, b] = (m.attrs.ref ?? '').split(':').map(cellAt);
    if (!a || !b || b[1] <= a[1]) continue;
    const text = rows.get(a[0])?.get(a[1]) ?? '';
    if (!isPersonHead(text)) continue;
    for (let i = a[0]; i <= Math.min(b[0], a[0] + 50); i++) for (let k = a[1] + 1; k <= Math.min(b[1], a[1] + 50); k++) if (rows.get(i)?.size && !rows.get(i)?.has(k)) rows.get(i)?.set(k, text);
  }
  const keys = [...rows.keys()].sort((x, y) => x - y);
  const cols = [...new Set(keys.flatMap((i) => [...(rows.get(i) as Map<number, string>).keys()]))].sort((x, y) => x - y);
  if (keys.length * cols.length > 500_000) throw new SheetFail('too_complex');
  const grid: string[][] = [];
  let before = -1;
  for (const i of keys) {
    const row = rows.get(i) as Map<number, string>;
    if (!row.size) continue;
    // 파일에 적히지 않은 빈 줄도 덩어리를 나눈다(숨긴 줄은 빈 줄이 아니다)
    let gap = false;
    for (let x = before + 1; x < i && !gap; x++) gap = !hiddenRows.has(x);
    if (before >= 0 && gap) grid.push([]);
    grid.push(cols.map((k) => row.get(k) ?? ''));
    before = i;
  }
  return grid;
}

async function readXlsx(bytes: Uint8Array, o: DocExtractOptions): Promise<SheetExtractResult> {
  const entries = parseZipEntries(bytes, o.maxEntries ?? DOC_LIMITS.maxEntries);
  const has = (re: RegExp) => entries.some((e) => re.test(e.lowerName));
  let left = o.maxXmlBytes ?? DOC_LIMITS.maxXmlBytes;
  const read = async (path: string): Promise<XmlNode | null> => {
    const e = entries.find((x) => x.lowerName === path.toLowerCase());
    if (!e) return null;
    if (left <= 0) throw new SheetFail('too_large');
    const raw = await readZipEntry(bytes, e, left, o.inflateRaw);
    left -= raw.byteLength;
    const root = parseXml(new TextDecoder('utf-8').decode(raw), DOC_LIMITS.maxXmlDepth);
    if (!root) throw new SheetFail('corrupt');
    return root;
  };
  const wb = await read('xl/workbook.xml');
  if (!wb) throw new SheetFail('not_sheet');
  const rels = new Map(childElements((await read('xl/_rels/workbook.xml.rels')) ?? wb, 'Relationship').map((r) => [r.attrs.Id, r.attrs.Target ?? '']));
  const sst = await read('xl/sharedStrings.xml');
  const styles = await read('xl/styles.xml');
  const custom = new Map<number, string>();
  for (const f of styles ? childElements(styles, 'numFmts').flatMap((x) => childElements(x, 'numFmt')) : []) custom.set(Number(f.attrs.numFmtId), f.attrs.formatCode ?? '');
  const book: Book = {
    shared: sst ? childElements(sst, 'si').map(richText) : [],
    formats: styles ? childElements(styles, 'cellXfs').flatMap((x) => childElements(x, 'xf')).map((x) => custom.get(Number(x.attrs.numFmtId)) ?? BUILTIN[Number(x.attrs.numFmtId)] ?? '') : [],
    date1904: on(firstChild(wb, 'workbookPr')?.attrs.date1904),
    cells: 0,
    deadline: Date.now() + SHEET_LIMITS.millis,
    hidden: new Set(),
    unread: [],
  };
  const grids: { name: string; grid: string[][] }[] = [];
  const sheets = childElements(wb, 'sheets').flatMap((x) => childElements(x, 'sheet'));
  if (sheets.length > SHEET_LIMITS.sheets) throw new SheetFail('too_complex');
  for (const s of sheets) {
    if (s.attrs.state === 'hidden' || s.attrs.state === 'veryHidden') {
      book.hidden.add('시트');
      continue;
    }
    const target = rels.get(s.attrs['r:id'] ?? Object.entries(s.attrs).find(([k]) => k.endsWith(':id'))?.[1] ?? '') ?? '';
    // 차트만 있는 시트(chartsheets)는 글자 칸이 없다
    if (!target || /chartsheets\//i.test(target)) continue;
    const root = await read(target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
    if (!root) continue;
    grids.push({ name: s.attrs.name ?? '', grid: sheetGrid(root, book) });
  }
  const skipped = [has(/^xl\/media\/./) ? '그림' : '', has(/^xl\/charts\/chart/) ? '차트' : '', has(/^xl\/(?:comments\d*\.xml|comments\/|threadedcomments\/)/) ? '메모' : ''].filter(Boolean);
  const warnings = [
    ...(book.hidden.size ? [SHEET_WARNING_TEXT.hidden(['시트', '줄', '열'].filter((x) => book.hidden.has(x)))] : []),
    ...(skipped.length ? [SHEET_WARNING_TEXT.skipped(skipped)] : []),
  ];
  return build(grids, warnings, book.unread, o.maxOutputChars);
}

/** 엑셀 · CSV 바이트에서 문단 · 표를 뽑는다. 이름이 아니라 앞머리로 고른다(엑셀이 아닌 ZIP 은 not_sheet) */
export async function extractSheet(input: ArrayBuffer | Uint8Array, options: DocExtractOptions = {}): Promise<SheetExtractResult> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!bytes.byteLength) return fail('empty_file');
  if (bytes.byteLength > (options.maxFileBytes ?? DOC_LIMITS.maxFileBytes)) return fail('file_too_large');
  if (hasPrefix(bytes, OLE2_MAGIC)) return fail('old_or_locked');
  try {
    if (hasPrefix(bytes, [0x50, 0x4b])) return await readXlsx(bytes, options);
    const t = decodeText(bytes);
    if (!t.ok) return fail(t.code === 'empty' ? 'empty_document' : t.code === 'binary' ? 'not_sheet' : 'encoding');
    return build([{ name: '', grid: parseCsv(t.text) }], [], [], options.maxOutputChars);
  } catch (err) {
    if (err instanceof SheetFail) return fail(err.code);
    if (err instanceof DocFail) return fail(err.code === 'xml_too_large' ? 'too_large' : err.code === 'unsupported_browser' ? 'unsupported_browser' : 'corrupt');
    return fail('corrupt');
  }
}
