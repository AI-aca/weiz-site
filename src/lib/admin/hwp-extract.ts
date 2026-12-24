/**
 * 브라우저 한글 파일(.hwpx · .hwp) 글자 · 표 뽑기 순수 모듈 — 자료로 만들기(screens/make-from.ts)가 워드(.docx)와 같은 길로 쓴다.
 *
 * 외부 라이브러리 없이 이 기기(브라우저)에서 연다. 결과 모양은 워드(doc-extract.ts extractDocx)와 같다:
 * 성공 { ok, format, blocks, stats, text, warnings } — text 는 AI 에 넘길 글자(문단 · 파이프 표, 12,000자에서 자름).
 *
 *  1. .hwpx(OWPML): ZIP + XML. Contents/section*.xml 의 hp:p(문단) · hp:run · hp:t(글자) · hp:tbl(표: hp:tr · hp:tc ·
 *     hp:cellAddr · hp:cellSpan · hp:subList), 글상자(hp:drawText) 글자를 읽는다. ZIP · XML 읽기는 doc-extract.ts 것을 같이 쓴다.
 *     META-INF/manifest.xml 에 encryption-data 가 있으면 암호 걸린 파일.
 *     표 캡션(hp:caption — side LEFT · RIGHT · TOP · BOTTOM, 없으면 LEFT)은 위 · 왼쪽이면 표 바로 앞, 아래 · 오른쪽이면 표 바로 뒤 문단으로. 그림 · 도형 · 수식의 캡션은 읽지 않고 알린다.
 *     자동 번호 · 글머리표 · 개요 단계는 Contents/header.xml 의 문단 모양을 보고 차례로 세어 글자 · 제목으로 되살린다(hwpx-numbering.ts).
 *  2. .hwp(HWP 5.0, 한컴 공개 문서 "한글 문서 파일 형식 5.0"): OLE2 복합 문서 → FileHeader(압축 bit0 · 암호 bit1 · 배포용 bit2 ·
 *     DRM bit4 · 공인인증서 암호 bit8 · 공인인증서 DRM bit10) → BodyText/Section* 스트림(압축이면 raw deflate — DecompressionStream)
 *     → 레코드(머리 32비트: 태그 0~9 · 단계 10~19 · 크기 20~31, 0xFFF 면 뒤 4바이트) 에서
 *     문단 글자(HWPTAG_PARA_TEXT, 조종 글자는 1칸 · 8칸으로 건너뜀), 표(CTRL_HEADER 'tbl ' → TABLE · 칸마다 LIST_HEADER 와
 *     뒤따르는 문단), 글상자(CTRL_HEADER 'gso ' 안의 LIST_HEADER 문단)를 뽑는다.
 *     자동 번호 · 글머리표 · 개요 단계는 DocInfo 의 문단 모양을 .hwpx 와 같은 표로 바꿔(hwp5-head.ts) 같은 셈으로 되살린다. 규격으로 정해지지 않는 번호 모양은 적지 않고 알린다.
 *  3. 읽지 않는 것: 그림 · 수식 · 차트처럼 글자가 아닌 것 — 화면(make-from-read.ts MF_TEXT.hwpSkip)이 한 줄로 늘 알린다. 되살리지 못한 번호 · 글머리표는 warnings 로. 머리글 · 바닥글 · 각주 · 미주 · 메모 · 숨은 설명 · 바탕쪽 ·
 *     수식은 이 파일에 실제로 있을 때만 warnings 에 "읽지 않은 것: …" 한 줄로 알린다(HWP_SKIP_LABEL). 그림은 워드와 같은 줄(DOC_WARNING_TEXT.mediaExcluded)로 따로.
 *  4. 못 읽는 것(쉬운 말 + "PDF로 저장" 안내): 암호 · DRM · 배포용 문서 · 손상 · HWP 3.x 같은 옛 형식 · 한글이 아닌 파일 · 너무 복잡한 파일.
 *  5. 안전 제한: 워드와 같은 것(파일 10MB, 압축 해제 합계 20MB, ZIP 항목 2,000개, XML 깊이 512) + 문서 전체 상한(HWP_LIMITS —
 *     표 1,000개 · 칸 5만 개 · 표 격자 합 50만 칸 · 레코드 40만 개 · 작업 4초). 넘으면 too_complex("너무 복잡해 읽지 못했습니다").
 *     표 격자는 칸 주소를 실제로 쓰인 행 · 열만으로 줄여 만든다(주소를 (999,199)로 적은 칸 하나는 1×1). 레코드는 맨 위 문단 하나씩
 *     흘려 읽고 버린다(전체 나무를 만들지 않음).
 *
 * 시험: node --test src/lib/admin/__tests__/hwp-extract.test.ts
 */
import {
  DOC_LIMITS,
  DOC_WARNING_TEXT,
  DocFail,
  OLE2_MAGIC,
  childElements,
  finishBlocks,
  firstChild,
  hasPrefix,
  inflateWithStream,
  normalizeParagraphText,
  parseXml,
  parseZipEntries,
  readZipEntry,
  type DocBlock,
  type DocExtractErrorCode,
  type DocExtractOptions,
  type DocExtractStats,
  type XmlNode,
} from './doc-extract.ts';
import { DOC_TAG, hwp5AutoNum, readHwp5Head, type DocRec, type Hwp5Head } from './hwp5-head.ts';
import { HwpxNumbering, autoNumText, readHwpxHead, type HeadIssue, type HwpxHead, type ParaHead } from './hwpx-numbering.ts';

// ── 결과 모양 ─────────────────────────────────────────

export type HwpFormat = 'hwp' | 'hwpx';

export type HwpExtractErrorCode =
  | 'empty_file'
  | 'file_too_large'
  | 'not_hwp'
  | 'old_hwp'
  | 'encrypted'
  | 'distribution'
  | 'corrupt'
  | 'too_large'
  | 'unsupported_browser'
  | 'too_complex'
  | 'empty_document';

/** 못 읽은 까닭(합니다체 · ~해 주세요). 읽지 못한 경우에만 "PDF로 저장" 안내가 붙는다 */
export const HWP_ERROR_TEXT: Readonly<Record<HwpExtractErrorCode, string>> = {
  empty_file: '파일이 비어 있습니다. 내용을 확인한 뒤 다시 올려 주세요.',
  file_too_large: '파일 크기가 10MB를 넘습니다. 파일 크기를 줄이거나 PDF로 저장해 올려 주세요.',
  not_hwp: '한글 파일로 읽지 못했습니다. 한글에서 [파일] → [PDF로 저장]한 뒤 올려 주세요.',
  old_hwp: '오래된 형식의 한글 파일이라 읽지 못합니다. 한글에서 새 형식으로 다시 저장하거나 PDF로 저장해 올려 주세요.',
  encrypted: '암호가 걸린 한글 파일이라 읽지 못합니다. 암호를 푼 뒤 다시 저장하거나 PDF로 저장해 올려 주세요.',
  distribution: '배포용으로 저장된 한글 파일이라 읽지 못합니다. 원본 파일을 올리거나 PDF로 저장해 올려 주세요.',
  corrupt: '파일이 손상되어 읽지 못했습니다. 한글에서 다시 저장하거나 PDF로 저장해 올려 주세요.',
  too_large: '문서 안 본문 용량이 너무 커서 열 수 없습니다. 한글에서 PDF로 저장해 올려 주세요.',
  unsupported_browser: '이 브라우저에서는 한글 파일을 열 수 없습니다. 최신 브라우저를 쓰거나 PDF로 저장해 올려 주세요.',
  too_complex: '파일이 너무 복잡해 읽지 못했습니다. 한글에서 [파일] → [PDF로 저장]한 뒤 올려 주세요.',
  empty_document: '문서에서 읽을 수 있는 글자나 표를 찾지 못했습니다. 그림만 들어 있는 문서인지 확인해 주세요.',
};

/** 실제로 있을 때만 알리는 "읽지 않은 것" 종류 */
export type HwpSkipKind = 'headerFooter' | 'notes' | 'memo' | 'hidden' | 'master' | 'media' | 'equation' | 'caption' | 'bullet' | 'number';
export const HWP_SKIP_LABEL: Readonly<Record<HwpSkipKind, string>> = {
  headerFooter: '머리글 · 바닥글',
  notes: '각주 · 미주',
  memo: '메모',
  hidden: '숨은 설명',
  master: '바탕쪽',
  media: '그림',
  equation: '수식',
  caption: '일부 캡션',
  bullet: '일부 글머리표',
  number: '일부 자동 번호',
};
const SKIP_ORDER: readonly HwpSkipKind[] = ['headerFooter', 'notes', 'memo', 'hidden', 'master', 'media', 'equation', 'caption', 'bullet', 'number'];

/** 읽는 종류지만 이 파일에서 일부를 되살리지 못한 것 */
const HWP_PARTIAL: ReadonlySet<HwpSkipKind> = new Set<HwpSkipKind>(['caption', 'bullet', 'number']);

export const HWP_WARNING_TEXT = {
  /** 이 파일에서 실제로 뺀 종류만 한 줄로. 읽으려 했지만 되살리지 못한 것(캡션 · 글머리표 · 번호)은 다음 문장으로 */
  skipped: (kinds: readonly HwpSkipKind[]) =>
    ([['읽지 않은 것', (k) => !HWP_PARTIAL.has(k)], ['읽지 못한 것', (k) => HWP_PARTIAL.has(k)]] as readonly [string, (k: HwpSkipKind) => boolean][])
      .map(([lead, mine]) => [lead, SKIP_ORDER.filter((k) => kinds.includes(k) && mine(k)).map((k) => HWP_SKIP_LABEL[k])] as const)
      .filter(([, names]) => names.length)
      .map(([lead, names]) => `${lead}: ${names.join(', ')}.`)
      .join(' '),
  /** 그림 글머리표 · 글꼴 전용 기호처럼 글자로 옮길 수 없는 글머리표 */
  bullet: '글자로 옮길 수 없는 글머리표는 "-"로 적었습니다.',
  /** 번호를 되살렸지만 한글에서 보이는 번호와 같은지 확인하지 못한 꼴(hwpx-numbering.ts 머리말) */
  doubt: '자동 번호가 한글 화면과 다를 수 있으니 원본과 견주어 확인해 주세요.',
  /** .hwp: 번호 · 글머리표 · 제목을 가리키는 값의 시작을 파일 안에서 확인하지 못함(hwp5-head.ts 머리말) */
  base: '자동 번호 · 글머리표 · 제목이 한글 화면과 다를 수 있으니 원본과 견주어 확인해 주세요.',
  /** .hwp: 규격으로 정해지지 않아 적지 못한 번호 · 글머리표가 있음 */
  missing: '읽지 못한 번호 · 글머리표가 있으니 원본과 견주어 확인해 주세요.',
} as const;

/** 문서 전체 상한(넘으면 too_complex). 실제 한글 파일 409개의 최댓값: 표 8개 · 표 하나 1,664칸 · 레코드 4,389개 · 59ms */
export const HWP_LIMITS = {
  tables: 1000,
  cells: 50_000,
  gridCells: 500_000,
  records: 400_000,
  millis: 4000,
} as const;

export type HwpExtractResult =
  | {
      ok: true;
      format: HwpFormat;
      blocks: DocBlock[];
      stats: DocExtractStats;
      text: string;
      warnings: string[];
    }
  | { ok: false; code: HwpExtractErrorCode; message: string };

export type HwpExtractOptions = DocExtractOptions & {
  /** 문서 전체 상한 바꾸기(시험용) */
  limits?: Partial<Record<keyof typeof HWP_LIMITS, number>>;
};

class HwpFail extends Error {
  readonly code: HwpExtractErrorCode;
  constructor(code: HwpExtractErrorCode) {
    super(HWP_ERROR_TEXT[code]);
    this.code = code;
  }
}

const fail = (code: HwpExtractErrorCode): HwpExtractResult => ({ ok: false, code, message: HWP_ERROR_TEXT[code] });

/** 같이 쓰는 ZIP · XML 읽기의 실패 → 한글 실패 */
const FROM_DOC: Readonly<Partial<Record<DocExtractErrorCode, HwpExtractErrorCode>>> = {
  not_docx: 'not_hwp',
  corrupt_zip: 'corrupt',
  too_many_entries: 'corrupt',
  unsupported_method: 'corrupt',
  xml_too_large: 'too_large',
  unsupported_browser: 'unsupported_browser',
};


// ── 표 · 칸 공통 ───────────────────────────────────────

interface CellAt {
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  text: string;
}

const intOr = (raw: string | undefined, d: number): number => {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

/** 문서 하나를 읽는 동안의 셈(상한 · 시간) · 뺀 것 */
interface Ctx {
  skipped: Set<HwpSkipKind>;
  limits: { tables: number; cells: number; gridCells: number; records: number; millis: number };
  deadline: number;
  tables: number;
  cells: number;
  grid: number;
  records: number;
  ticks: number;
  /** 문단 머리(번호 · 글머리표 · 제목) 셈 */
  numbering: HwpxNumbering;
  /** 되살리지 못했거나 확인이 필요한 문단 머리 */
  heads: Set<HeadIssue>;
  /** 지금 읽는 자리(본문 0, 표 칸 · 글상자마다 새 수) · 마지막으로 준 수 */
  scope: number;
  scopes: number;
  /** 지금 읽는 칸 · 글상자에서 나온 빈 번호 문단의 번호(본문이면 쓰지 않음) */
  blanks: string[];
  /** .hwpx 미리 센 표 · 칸 여는 태그 */
  xmlTables: number;
  xmlCells: number;
}

const NO_HWPX_HEAD: HwpxHead = { paras: new Map(), numberings: new Map(), bullets: new Map(), styles: new Map() };

function newCtx(limits: HwpExtractOptions['limits']): Ctx {
  const l = { ...HWP_LIMITS, ...limits };
  const heads = new Set<HeadIssue>();
  return { skipped: new Set(), heads, numbering: new HwpxNumbering(NO_HWPX_HEAD, (k) => heads.add(k)), scope: 0, scopes: 0, blanks: [], limits: l, deadline: Date.now() + l.millis, tables: 0, cells: 0, grid: 0, records: 0, ticks: 0, xmlTables: 0, xmlCells: 0 };
}

/** 작업 시간 상한(256번에 한 번 시계를 본다) */
function tick(ctx: Ctx): void {
  if ((++ctx.ticks & 255) === 0 && Date.now() > ctx.deadline) throw new HwpFail('too_complex');
}

/** 칸 하나 셈(문서 전체 칸 상한) */
function countCell(ctx: Ctx): void {
  if (++ctx.cells > ctx.limits.cells) throw new HwpFail('too_complex');
  tick(ctx);
}

/**
 * 칸 자리(행 · 열 주소)대로 격자를 만든다. 실제로 칸이 놓인 행 · 열만 남겨 줄인 격자라 크기가 칸 수에 비례한다
 * (빈 줄 · 빈 열을 빼는 워드와 같은 정리와 결과가 같다 — 칸이 하나도 시작하지 않는 줄 · 열은 늘 비어 있으므로).
 * 병합으로 가려진 자리는 빈칸. 문서 전체 표 개수 · 격자 크기 합에 상한.
 */
function gridTable(cells: readonly CellAt[], ctx: Ctx): DocBlock | null {
  if (!cells.length) return null;
  if (++ctx.tables > ctx.limits.tables) throw new HwpFail('too_complex');
  const rowKeys = [...new Set(cells.map((c) => c.row))].sort((a, b) => a - b);
  const colKeys = [...new Set(cells.map((c) => c.col))].sort((a, b) => a - b);
  ctx.grid += rowKeys.length * colKeys.length;
  if (ctx.grid > ctx.limits.gridCells) throw new HwpFail('too_complex');
  const rowAt = new Map(rowKeys.map((k, i) => [k, i]));
  const colAt = new Map(colKeys.map((k, i) => [k, i]));
  const grid = rowKeys.map(() => colKeys.map(() => ''));
  for (const c of cells) {
    const r = rowAt.get(c.row) as number;
    const k = colAt.get(c.col) as number;
    grid[r][k] = grid[r][k] ? `${grid[r][k]}\n${c.text}` : c.text;
  }
  tick(ctx);
  const keptRows = grid.filter((r) => r.some((x) => x.length > 0));
  if (!keptRows.length) return null;
  const keepCols: number[] = [];
  for (let col = 0; col < colKeys.length; col++) if (keptRows.some((r) => r[col].length > 0)) keepCols.push(col);
  return { type: 'table', rows: keptRows.map((r) => keepCols.map((c) => r[c])) };
}

/** 칸 안 블록 → 칸 글자(문단은 줄, 칸 안 표는 줄마다 " / " 로 이은 한 줄 — 워드와 같다) */
function cellTextOf(blocks: readonly DocBlock[]): string {
  const lines: string[] = [];
  for (const b of blocks) {
    if (b.type === 'table') {
      for (const r of b.rows) {
        const t = r.filter(Boolean).map((x) => x.replace(/\n+/g, ' '));
        if (t.length) lines.push(t.join(' / '));
      }
    } else if (b.text) lines.push(b.type === 'list_item' && b.mark ? `${b.mark} ${b.text}` : b.text);
  }
  return lines.join('\n').trim();
}

// ── .hwpx (OWPML) ──────────────────────────────────────

/** hp:t 안 글자: 글자 덩어리 + 탭 · 줄바꿈 · 묶음 빈칸 · 고정폭 빈칸 · 하이픈. 표시용 표(형광펜 · 변경 추적 꼬리표)는 건너뛴다 */
function hwpxRunText(t: XmlNode, out: string[]): void {
  for (const c of t.children) {
    if (typeof c === 'string') {
      out.push(c);
      continue;
    }
    if (c.local === 'tab') out.push('\t');
    else if (c.local === 'lineBreak') out.push('\n');
    else if (c.local === 'nbSpace' || c.local === 'fwSpace') out.push(' ');
    else if (c.local === 'hyphen') out.push('-');
  }
}

/** XML 글자에서 여는 태그(접두어 아무거나) 수 */
function countTags(xml: string, local: string): number {
  const re = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${local}[\\s/>]`, 'g');
  let n = 0;
  while (re.exec(xml)) n++;
  return n;
}

/** 노드 아래에서 이름이 같은 첫 단계 자손들(그 안으로는 더 들어가지 않음) */
function findDescendants(node: XmlNode, local: string, out: XmlNode[] = [], depth = 0): XmlNode[] {
  if (depth > 64) return out;
  for (const c of node.children) {
    if (typeof c === 'string') continue;
    if (c.local === local) out.push(c);
    else findDescendants(c, local, out, depth + 1);
  }
  return out;
}

/** 조종(hp:ctrl) 안 요소 → 뺀 종류 */
const HWPX_CTRL_SKIP: Readonly<Record<string, HwpSkipKind>> = {
  header: 'headerFooter',
  footer: 'headerFooter',
  footNote: 'notes',
  endNote: 'notes',
  hiddenComment: 'hidden',
};

function hwpxMarkCtrl(ctrl: XmlNode, buf: string[], ctx: Ctx): void {
  for (const c of ctrl.children) {
    if (typeof c === 'string') continue;
    if (c.local === 'autoNum') {
      const n = autoNumText(c);
      if (n === null) ctx.skipped.add('number');
      else buf.push(n);
      continue;
    }
    const kind = HWPX_CTRL_SKIP[c.local];
    if (kind) ctx.skipped.add(kind);
  }
}

/** 문단 하나의 글 덩어리들을 블록으로: 머리(번호 · 글머리표 · 제목)는 첫 글 덩어리에만 붙인다(두 형식이 같이 쓴다) */
function paraWriter(head: ParaHead, out: DocBlock[], ctx: Ctx) {
  let first = true;
  /** 표 · 글상자 · 그림처럼 글자가 아닌 것이 든 문단인가 */
  let object = false;
  const start = out.length;
  const numberAhead = () => {
    out.splice(start, 0, { type: 'paragraph', text: head.mark });
    ctx.heads.add('doubt');
  };
  return {
    object: () => void (object = true),
    write(raw: string): void {
      const text = normalizeParagraphText(raw);
      if (!text) return;
      // 번호 문단이 표 · 글상자로 시작하면 번호는 그 앞에 적고(글 없는 문단과 같게), 한글이 번호를 그리는 자리는 확인하지 못해 알린다
      const ahead = first && head.blank !== undefined && head.mark !== '' && out.length > start;
      if (ahead) numberAhead();
      // 번호 · 제목은 문단의 첫 글 덩어리에만(표 · 글상자 뒤로 이어진 글은 보통 문단)
      const mark = first && !ahead ? head.mark : '';
      if (mark) head.written?.();
      if (first && head.heading) out.push({ type: 'heading', level: head.heading, text: `${mark ? `${mark} ` : ''}${text.replace(/\n+/g, ' ')}` });
      else if (first && head.list && mark) out.push({ type: 'list_item', text: text.replace(/\n+/g, ' '), level: head.list.level, ordered: head.list.ordered, mark });
      else out.push({ type: 'paragraph', text });
      first = false;
    },
    /** 문단 끝: 글자가 없던 번호 · 글머리표 문단 */
    end(): void {
      if (!first) return;
      head.blank?.();
      if (!head.mark || !(object || ctx.scope)) return;
      if (!head.blank) {
        // 빈 글머리표 칸은 읽을 내용이 없어 알리지 않는다
        if (object) ctx.skipped.add('bullet');
      } else if (object) numberAhead();
      else ctx.blanks.push(head.mark);
    },
  };
}
type ParaWriter = ReturnType<typeof paraWriter>;

/**
 * 표 칸 · 글상자 안 문단 목록: 번호 셈에 다른 자리임을 알린다.
 * 빈 번호 문단만 든 칸(순번 칸)은 번호를 글자로 적는다 — 한글이 빈 문단에도 번호를 그리는지는 문서로 확인하지 못해 doubt 로 알린다.
 * 다른 글이 함께 있으면 남는 빈 줄일 수 있어 적지 않고, 읽지 못했다고 알린다.
 */
function innerParas(read: () => void, out: DocBlock[], ctx: Ctx): void {
  const { scope, blanks } = ctx;
  const before = out.length;
  ctx.scope = ++ctx.scopes;
  ctx.blanks = [];
  read();
  if (ctx.blanks.length) {
    const empty = out.length === before;
    if (empty) for (const text of ctx.blanks) out.push({ type: 'paragraph', text });
    ctx.heads.add(empty ? 'doubt' : 'number');
  }
  ctx.scope = scope;
  ctx.blanks = blanks;
}

const hwpxInner = (sub: XmlNode, out: DocBlock[], ctx: Ctx): void => innerParas(() => hwpxParas(sub, out, ctx), out, ctx);

/** 도형이 직접 단 캡션이 있는가(글상자 안 표의 캡션은 그 표에서 읽는다) */
const hasCaption = (n: XmlNode): boolean => n.children.some((c) => typeof c !== 'string' && (c.local === 'caption' || (c.local !== 'drawText' && hasCaption(c))));

/** 문단 목록(hp:subList · hp:sec 등). 구역 아래 메모 묶음(hp:memogroup)은 읽지 않고 알린다 */
function hwpxParas(container: XmlNode, out: DocBlock[], ctx: Ctx): void {
  for (const c of container.children) {
    if (typeof c === 'string') continue;
    if (c.local === 'p') hwpxPara(c, out, ctx);
    else if (c.local === 'memogroup' || c.local === 'memo') ctx.skipped.add('memo');
  }
}

/** 문단 하나: 글자는 이어 모으고, 표 · 글상자를 만나면 앞 글자를 문단으로 내보낸 뒤 그 자리에 넣는다 */
function hwpxPara(p: XmlNode, out: DocBlock[], ctx: Ctx): void {
  tick(ctx);
  const w = paraWriter(ctx.numbering.next(p.attrs.paraPrIDRef, p.attrs.styleIDRef, ctx.scope), out, ctx);
  let buf: string[] = [];
  const flush = () => {
    w.write(buf.join(''));
    buf = [];
  };
  const visitRunChild = (c: XmlNode) => {
    if (c.local === 't') return hwpxRunText(c, buf);
    if (c.local === 'tbl') {
      w.object();
      flush();
      const captions = childElements(c, 'caption');
      const after = (x: XmlNode) => x.attrs.side === 'BOTTOM' || x.attrs.side === 'RIGHT';
      for (const x of captions) if (!after(x)) hwpxCaption(x, out, ctx);
      const tb = hwpxTable(c, ctx);
      if (tb) out.push(tb);
      for (const x of captions) if (after(x)) hwpxCaption(x, out, ctx);
      return;
    }
    if (c.local === 'ctrl') return hwpxMarkCtrl(c, buf, ctx);
    if (c.local === 'switch') {
      // 호환 분기: 기본(default) 하나만 읽는다(같은 내용이 두 번 나오지 않게)
      const pick = firstChild(c, 'default') ?? firstChild(c, 'case');
      if (pick) for (const x of pick.children) if (typeof x !== 'string') visitRunChild(x);
      return;
    }
    if (c.local === 'secPr' || c.local.startsWith('markpen')) return;
    w.object();
    if (hasCaption(c)) ctx.skipped.add('caption');
    if (c.local === 'equation') return void ctx.skipped.add('equation');
    if (c.local === 'pic') return void ctx.skipped.add('media');
    if (c.local === 'ole' || c.local === 'chart') return;
    // 도형(사각형 · 묶음 등) 안 글상자
    const boxes = findDescendants(c, 'drawText');
    if (boxes.length) {
      flush();
      for (const box of boxes) for (const sub of findDescendants(box, 'subList')) hwpxInner(sub, out, ctx);
    }
  };
  for (const run of p.children) {
    if (typeof run === 'string') continue;
    if (run.local === 'run') {
      for (const c of run.children) if (typeof c !== 'string') visitRunChild(c);
    } else if (run.local === 'switch') {
      visitRunChild(run);
    }
  }
  flush();
  w.end();
}

/** 표 캡션의 문단들. 문단 목록(hp:subList)이 없는 꼴은 읽지 못했다고 알린다 */
function hwpxCaption(caption: XmlNode, out: DocBlock[], ctx: Ctx): void {
  const subs = childElements(caption, 'subList');
  if (!subs.length) ctx.skipped.add('caption');
  for (const sub of subs) hwpxInner(sub, out, ctx);
}

function hwpxTable(tbl: XmlNode, ctx: Ctx): DocBlock | null {
  const cells: CellAt[] = [];
  let r = 0;
  for (const tr of childElements(tbl, 'tr')) {
    let c = 0;
    for (const tc of childElements(tr, 'tc')) {
      const addr = firstChild(tc, 'cellAddr');
      const span = firstChild(tc, 'cellSpan');
      const row = intOr(addr?.attrs.rowAddr, r);
      const col = intOr(addr?.attrs.colAddr, c);
      const colSpan = Math.max(1, intOr(span?.attrs.colSpan, 1));
      const rowSpan = Math.max(1, intOr(span?.attrs.rowSpan, 1));
      countCell(ctx);
      const inner: DocBlock[] = [];
      for (const sub of childElements(tc, 'subList')) hwpxInner(sub, inner, ctx);
      cells.push({ row, col, rowSpan, colSpan, text: cellTextOf(inner) });
      // 칸 주소가 없는 다음 칸은 이 칸의 병합 폭 뒤에
      c = col + colSpan;
    }
    r++;
  }
  return gridTable(cells, ctx);
}

/** 읽을 header.xml 상한(본문 상한 20MB 와 따로) */
const HEAD_XML_BYTES = 5 * 1024 * 1024;

async function extractHwpx(bytes: Uint8Array, o: Required<Pick<DocExtractOptions, 'maxXmlBytes' | 'maxEntries' | 'maxOutputChars'>> & HwpExtractOptions, ctx: Ctx): Promise<HwpExtractResult> {
  const entries = parseZipEntries(bytes, o.maxEntries);
  const sections = entries
    .map((e) => ({ e, m: /^contents\/section(\d+)\.xml$/.exec(e.lowerName) }))
    .filter((x): x is { e: (typeof entries)[number]; m: RegExpExecArray } => x.m !== null)
    .sort((a, b) => Number(a.m[1]) - Number(b.m[1]))
    .map((x) => x.e);
  if (!sections.length) throw new HwpFail('not_hwp');

  const decoder = new TextDecoder('utf-8');
  let left = o.maxXmlBytes;
  const manifest = entries.find((e) => e.lowerName === 'meta-inf/manifest.xml');
  if (manifest) {
    const m = await readZipEntry(bytes, manifest, left, o.inflateRaw);
    left -= m.byteLength;
    if (/encryption-data/i.test(decoder.decode(m))) throw new HwpFail('encrypted');
  }

  // 문단 모양 · 번호 모양. 너무 크거나 깨졌으면 글자만 읽고 번호를 읽지 않았다고 알린다
  const header = entries.find((e) => e.lowerName === 'contents/header.xml');
  if (header) {
    let root: XmlNode | null = null;
    try {
      const h = await readZipEntry(bytes, header, Math.min(left, HEAD_XML_BYTES), o.inflateRaw);
      left -= h.byteLength;
      root = parseXml(decoder.decode(h), DOC_LIMITS.maxXmlDepth);
    } catch {
      root = null;
    }
    if (root) ctx.numbering = new HwpxNumbering(readHwpxHead(root), (k) => ctx.heads.add(k));
    else ctx.skipped.add('number');
  }

  const blocks: DocBlock[] = [];
  for (const sec of sections) {
    if (left <= 0) throw new HwpFail('too_large');
    const raw = await readZipEntry(bytes, sec, left, o.inflateRaw);
    left -= raw.byteLength;
    if (Date.now() > ctx.deadline) throw new HwpFail('too_complex');
    const xml = decoder.decode(raw);
    // XML 나무를 만들기 전에 표 · 칸 여는 태그 수로 상한을 먼저 본다(작은 파일에 표 수만 개 — 나무만으로 수백 MB)
    ctx.xmlTables += countTags(xml, 'tbl');
    ctx.xmlCells += countTags(xml, 'tc');
    if (ctx.xmlTables > ctx.limits.tables || ctx.xmlCells > ctx.limits.cells) throw new HwpFail('too_complex');
    const root = parseXml(xml, DOC_LIMITS.maxXmlDepth);
    if (!root) throw new HwpFail('corrupt');
    ctx.numbering.section(findDescendants(root, 'secPr')[0]?.attrs.outlineShapeIDRef);
    hwpxParas(root, blocks, ctx);
  }
  if (entries.some((e) => e.lowerName.startsWith('bindata/') && !e.lowerName.endsWith('/'))) ctx.skipped.add('media');
  if (entries.some((e) => /^contents\/masterpage\d*\.xml$/.test(e.lowerName))) ctx.skipped.add('master');
  return finish('hwpx', blocks, ctx, o.maxOutputChars);
}

// ── .hwp (HWP 5.0) — OLE2 복합 문서 ──────────────────────

const CFB = {
  free: 0xffffffff,
  end: 0xfffffffe,
  /** 머리의 FAT 자리 목록(DIFAT) 개수 */
  headerDifat: 109,
} as const;

interface CfbDirEntry {
  name: string;
  type: number;
  left: number;
  right: number;
  child: number;
  start: number;
  size: number;
}

interface Cfb {
  entries: CfbDirEntry[];
  read: (e: CfbDirEntry, maxBytes: number) => Uint8Array;
}

/** OLE2(CFB) 읽기: 머리 → FAT(DIFAT 사슬 포함) → 디렉터리 → 작은 스트림(mini FAT). 사슬이 돌거나 범위를 벗어나면 손상 */
function openCfb(bytes: Uint8Array): Cfb {
  if (bytes.length < 512) throw new HwpFail('corrupt');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint16(0x1c, true) !== 0xfffe) throw new HwpFail('corrupt');
  const shift = v.getUint16(0x1e, true);
  if (shift !== 9 && shift !== 12) throw new HwpFail('corrupt');
  const ssz = 1 << shift;
  if (v.getUint16(0x20, true) !== 6) throw new HwpFail('corrupt');
  const numFat = v.getUint32(0x2c, true);
  const firstDir = v.getUint32(0x30, true);
  const miniCutoff = v.getUint32(0x38, true);
  const firstMiniFat = v.getUint32(0x3c, true);
  const firstDifat = v.getUint32(0x44, true);
  const sectorCount = Math.ceil((bytes.length - ssz) / ssz);
  if (sectorCount <= 0 || numFat === 0 || numFat > sectorCount) throw new HwpFail('corrupt');

  const sectorAt = (n: number): Uint8Array => {
    if (n >= sectorCount) throw new HwpFail('corrupt');
    const off = (n + 1) * ssz;
    return bytes.subarray(off, Math.min(off + ssz, bytes.length));
  };
  const u32 = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

  // FAT 자리: 머리 109개 + DIFAT 사슬
  const fatSectors: number[] = [];
  for (let i = 0; i < CFB.headerDifat && fatSectors.length < numFat; i++) {
    const s = v.getUint32(0x4c + i * 4, true);
    if (s === CFB.free || s === CFB.end) break;
    fatSectors.push(s);
  }
  let dif = firstDifat;
  let guard = 0;
  while (fatSectors.length < numFat && dif !== CFB.end && dif !== CFB.free) {
    if (++guard > sectorCount) throw new HwpFail('corrupt');
    const sec = sectorAt(dif);
    const per = ssz / 4 - 1;
    for (let i = 0; i < per && fatSectors.length < numFat; i++) {
      const s = u32(sec, i * 4);
      if (s === CFB.free || s === CFB.end) continue;
      fatSectors.push(s);
    }
    dif = u32(sec, per * 4);
  }
  if (fatSectors.length < numFat) throw new HwpFail('corrupt');
  const fat = new Uint32Array(numFat * (ssz / 4));
  fatSectors.forEach((s, k) => {
    const sec = sectorAt(s);
    for (let i = 0; i < ssz / 4; i++) fat[k * (ssz / 4) + i] = i * 4 + 3 < sec.length ? u32(sec, i * 4) : CFB.free;
  });

  /** 사슬 따라 이어 붙이기(한 사슬에 같은 자리가 두 번 나오면 손상) */
  const chain = (start: number, table: Uint32Array, limit: number): number[] => {
    const out: number[] = [];
    let s = start;
    while (s !== CFB.end) {
      if (s === CFB.free || s >= table.length || out.length > limit) throw new HwpFail('corrupt');
      out.push(s);
      s = table[s];
    }
    return out;
  };
  const readMain = (start: number, maxBytes: number): Uint8Array => {
    const secs = chain(start, fat, sectorCount);
    if (secs.length * ssz > maxBytes + ssz) throw new HwpFail('too_large');
    const out = new Uint8Array(secs.length * ssz);
    secs.forEach((s, i) => out.set(sectorAt(s), i * ssz));
    return out;
  };

  const dirBytes = readMain(firstDir, 64 * 1024 * 1024);
  const entries: CfbDirEntry[] = [];
  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameLen = Math.min(64, dirBytes[off + 0x40] | (dirBytes[off + 0x41] << 8));
    let name = '';
    const chars = Math.max(0, Math.floor(nameLen / 2) - 1);
    for (let k = 0; k < chars && k < 31; k++) {
      const ch = dirBytes[off + k * 2] | (dirBytes[off + k * 2 + 1] << 8);
      if (ch === 0) break;
      name += String.fromCharCode(ch);
    }
    entries.push({
      name,
      type: dirBytes[off + 0x42],
      left: u32(dirBytes, off + 0x44),
      right: u32(dirBytes, off + 0x48),
      child: u32(dirBytes, off + 0x4c),
      start: u32(dirBytes, off + 0x74),
      size: u32(dirBytes, off + 0x78),
    });
  }
  const root = entries[0];
  if (!root || root.type !== 5) throw new HwpFail('corrupt');

  let miniStream: Uint8Array | null = null;
  let miniFat: Uint32Array | null = null;
  const loadMini = () => {
    if (miniStream && miniFat) return;
    miniStream = root.start === CFB.end ? new Uint8Array(0) : readMain(root.start, DOC_LIMITS.maxXmlBytes * 2).subarray(0, root.size);
    const mf = firstMiniFat === CFB.end || firstMiniFat === CFB.free ? new Uint8Array(0) : readMain(firstMiniFat, 64 * 1024 * 1024);
    miniFat = new Uint32Array(Math.floor(mf.length / 4));
    for (let i = 0; i < miniFat.length; i++) miniFat[i] = u32(mf, i * 4);
  };

  const read = (e: CfbDirEntry, maxBytes: number): Uint8Array => {
    if (e.size > maxBytes) throw new HwpFail('too_large');
    if (e.size === 0) return new Uint8Array(0);
    if (e.size < miniCutoff) {
      loadMini();
      const ms = miniStream as unknown as Uint8Array;
      const secs = chain(e.start, miniFat as unknown as Uint32Array, Math.ceil(ms.length / 64) + 1);
      const out = new Uint8Array(secs.length * 64);
      secs.forEach((s, i) => {
        if ((s + 1) * 64 > ms.length) throw new HwpFail('corrupt');
        out.set(ms.subarray(s * 64, s * 64 + 64), i * 64);
      });
      if (out.length < e.size) throw new HwpFail('corrupt');
      return out.subarray(0, e.size);
    }
    const out = readMain(e.start, maxBytes);
    if (out.length < e.size) throw new HwpFail('corrupt');
    return out.subarray(0, e.size);
  };

  return { entries, read };
}

/** 저장소(storage)의 아래 항목들(형제 나무를 돌아 모은다) */
function cfbChildren(c: Cfb, parent: CfbDirEntry): CfbDirEntry[] {
  const out: CfbDirEntry[] = [];
  const seen = new Set<number>();
  const stack = [parent.child];
  while (stack.length) {
    const i = stack.pop() as number;
    if (i === CFB.free || i >= c.entries.length || seen.has(i)) continue;
    seen.add(i);
    const e = c.entries[i];
    out.push(e);
    stack.push(e.left, e.right);
  }
  return out;
}

// HWP 5.0 레코드 태그(HWPTAG_BEGIN 0x10 + n)
const TAG = {
  paraHeader: 0x10 + 50,
  paraText: 0x10 + 51,
  ctrlHeader: 0x10 + 55,
  listHeader: 0x10 + 56,
  table: 0x10 + 61,
  /** 메모 목록(HWPTAG_MEMO_LIST) — 마지막 문단 밑에 들어 있다 */
  memoList: 0x10 + 77,
} as const;

/** 조종 문자 아이디('tbl ' 등) — 레코드에는 리틀엔디언 u32 로 들어 있다 */
const fourcc = (s: string): number => ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;
const CTRL = {
  table: fourcc('tbl '),
  shape: fourcc('gso '),
  header: fourcc('head'),
  footer: fourcc('foot'),
  footnote: fourcc('fn  '),
  endnote: fourcc('en  '),
  hiddenComment: fourcc('tcmt'),
  sectionDef: fourcc('secd'),
  equation: fourcc('eqed'),
  autoNumber: fourcc('atno'),
} as const;

/** 1칸(2바이트) 조종 글자: 0 · 줄바꿈 10 · 문단 끝 13 · 하이픈 24 · 묶음 빈칸 30 · 고정폭 빈칸 31 */
const CHAR_CTRL = new Set([0, 10, 13, 24, 30, 31]);
/** 8칸(16바이트) 확장 조종 글자 — 하나마다 CTRL_HEADER 가 하나씩 따른다 */
const EXT_CTRL = new Set([1, 2, 3, 11, 12, 14, 15, 16, 17, 18, 21, 22, 23]);

interface Rec {
  tag: number;
  level: number;
  data: Uint8Array;
  kids: Rec[];
}

/** 내용을 읽는 태그(나머지는 나무 자리만 — 바이트를 붙들지 않는다) */
const KEEP_DATA = new Set<number>([TAG.paraHeader, TAG.paraText, TAG.ctrlHeader, TAG.listHeader, TAG.table]);
const NO_DATA = new Uint8Array(0);
const NO_KIDS: Rec[] = [];

/** 레코드 줄을 차례로 읽는다. 문서 전체 레코드 수 · 작업 시간 상한 */
function eachRecord(data: Uint8Array, ctx: Ctx, onRec: (tag: number, level: number, bytes: Uint8Array) => void): void {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = 0;
  while (pos + 4 <= data.length) {
    if (++ctx.records > ctx.limits.records) throw new HwpFail('too_complex');
    tick(ctx);
    const h = v.getUint32(pos, true);
    pos += 4;
    let size = h >>> 20;
    if (size === 0xfff) {
      if (pos + 4 > data.length) throw new HwpFail('corrupt');
      size = v.getUint32(pos, true);
      pos += 4;
    }
    if (pos + size > data.length) throw new HwpFail('corrupt');
    onRec(h & 0x3ff, (h >>> 10) & 0x3ff, data.subarray(pos, pos + size));
    pos += size;
  }
}

/**
 * 레코드 줄 → 단계(level)대로 나무를 만들되, 맨 위 레코드 하나가 끝날 때마다 onRoot 로 넘기고 버린다(흘려 읽기).
 * 메모리는 가장 큰 맨 위 문단 하나만큼.
 */
function eachRecordRoot(data: Uint8Array, ctx: Ctx, onRoot: (r: Rec) => void): void {
  let root: Rec | null = null;
  const stack: Rec[] = [];
  eachRecord(data, ctx, (tag, level, bytes) => {
    const rec: Rec = { tag, level, data: KEEP_DATA.has(tag) ? bytes : NO_DATA, kids: NO_KIDS };
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    if (stack.length) {
      const parent = stack[stack.length - 1];
      if (parent.kids === NO_KIDS) parent.kids = [];
      parent.kids.push(rec);
    } else {
      if (root) onRoot(root);
      root = rec;
    }
    if (stack.length < 256) stack.push(rec);
  });
  if (root) onRoot(root);
}

const u16 = (d: Uint8Array, i: number) => (i + 1 < d.length ? d[i] | (d[i + 1] << 8) : 0);
const u32At = (d: Uint8Array, i: number) => (i + 3 < d.length ? (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0 : 0);

/** 문단 하나(PARA_HEADER): 글자를 모으다 표 · 글상자 조종 글자 자리에서 앞 글자를 내보내고 그 자리에 넣는다 */
function hwpPara(p: Rec, out: DocBlock[], ctx: Ctx, depth: number): void {
  if (depth > 16) return;
  tick(ctx);
  // 메모 목록은 마지막 문단 밑에 붙어 있다 — 읽지 않고 알린다
  if (p.kids.some((k) => k.tag === TAG.memoList)) ctx.skipped.add('memo');
  const textRec = p.kids.find((k) => k.tag === TAG.paraText);
  const ctrls = p.kids.filter((k) => k.tag === TAG.ctrlHeader);
  // 문단 헤더(표 58): 글자 수 4 · 조종 표시 4 · 문단 모양 ID 2 · 스타일 ID 1
  const known = p.data.length >= 11;
  // 짧게 잘린 헤더: 번호 문단인지 알 수 없다
  if (!known) ctx.skipped.add('number');
  const w = paraWriter(ctx.numbering.next(known ? String(u16(p.data, 8)) : undefined, known ? String(p.data[10]) : undefined, ctx.scope), out, ctx);
  let ci = 0;
  let buf = '';
  const flush = () => {
    w.write(buf);
    buf = '';
  };
  const takeCtrl = () => {
    const c = ctrls[ci++];
    if (!c) return;
    if (u32At(c.data, 0) === CTRL.autoNumber) {
      const n = hwp5AutoNum(c.data.subarray(4));
      if (n === null) ctx.skipped.add('number');
      else buf += n;
    } else hwpCtrl(c, out, ctx, depth, flush, w);
  };
  if (textRec) {
    const d = textRec.data;
    const n = Math.floor(d.length / 2);
    for (let i = 0; i < n; ) {
      const ch = d[i * 2] | (d[i * 2 + 1] << 8);
      if (ch >= 32) {
        buf += String.fromCharCode(ch);
        i++;
      } else if (CHAR_CTRL.has(ch)) {
        if (ch === 10) buf += '\n';
        else if (ch === 24) buf += '-';
        else if (ch === 30 || ch === 31) buf += ' ';
        i++;
      } else {
        if (ch === 9) buf += '\t';
        else if (EXT_CTRL.has(ch)) takeCtrl();
        i += 8;
      }
    }
  }
  // 글자 쪽 자리와 짝이 맞지 않고 남은 조종(표 등)도 빠뜨리지 않는다
  while (ci < ctrls.length) takeCtrl();
  flush();
  w.end();
}

/** 문단 목록 헤더(LIST_HEADER) 뒤 문단: 자식에 있으면 그것, 없으면 뒤따르는 형제 문단을 문단 수만큼(한컴 문서 · 공개 구현과 같음) */
function listParas(sibs: readonly Rec[], at: number): { paras: Rec[]; next: number } {
  const lh = sibs[at];
  const own = lh.kids.filter((k) => k.tag === TAG.paraHeader);
  if (own.length) return { paras: own, next: at + 1 };
  const count = lh.data.length === 30 ? u16(lh.data, 0) : u32At(lh.data, 0);
  const paras: Rec[] = [];
  let i = at + 1;
  while (i < sibs.length && sibs[i].tag === TAG.paraHeader && paras.length < Math.max(1, count)) paras.push(sibs[i++]);
  return { paras, next: i };
}

function hwpCtrl(c: Rec, out: DocBlock[], ctx: Ctx, depth: number, flush: () => void, w: ParaWriter): void {
  const id = u32At(c.data, 0);
  if (id === CTRL.table || id === CTRL.shape || id === CTRL.equation) w.object();
  if (id === CTRL.table) {
    flush();
    hwpTable(c, out, ctx, depth);
  } else if (id === CTRL.shape) {
    flush();
    hwpShapeText(c.kids, out, ctx, depth);
  } else if (id === CTRL.header || id === CTRL.footer) ctx.skipped.add('headerFooter');
  else if (id === CTRL.footnote || id === CTRL.endnote) ctx.skipped.add('notes');
  else if (id === CTRL.hiddenComment) ctx.skipped.add('hidden');
  else if (id === CTRL.equation) ctx.skipped.add('equation');
  // 구역 정의 아래 문단 목록 = 바탕쪽
  else if (id === CTRL.sectionDef && c.kids.some((k) => k.tag === TAG.listHeader)) ctx.skipped.add('master');
}

/** 글상자: 도형 나무 안의 LIST_HEADER 문단들 */
function hwpShapeText(sibs: readonly Rec[], out: DocBlock[], ctx: Ctx, depth: number): void {
  if (depth > 16) return;
  for (let i = 0; i < sibs.length; ) {
    const r = sibs[i];
    if (r.tag === TAG.listHeader) {
      const { paras, next } = listParas(sibs, i);
      innerParas(() => paras.forEach((p) => hwpPara(p, out, ctx, depth + 1)), out, ctx);
      i = next;
      continue;
    }
    if (r.tag !== TAG.paraHeader) hwpShapeText(r.kids, out, ctx, depth + 1);
    i++;
  }
}

function hwpTable(c: Rec, out: DocBlock[], ctx: Ctx, depth: number): void {
  const sibs = c.kids;
  const tableAt = sibs.findIndex((k) => k.tag === TAG.table);
  const rowCnt = tableAt >= 0 ? u16(sibs[tableAt].data, 4) : 0;
  const colCnt = tableAt >= 0 ? u16(sibs[tableAt].data, 6) : 0;
  const cells: CellAt[] = [];
  let seq = 0;
  for (let i = 0; i < sibs.length; ) {
    const r = sibs[i];
    if (r.tag !== TAG.listHeader) {
      i++;
      continue;
    }
    const at = i;
    const { paras, next } = listParas(sibs, i);
    const inner: DocBlock[] = [];
    innerParas(() => paras.forEach((p) => hwpPara(p, inner, ctx, depth + 1)), inner, ctx);
    i = next;
    if (tableAt < 0 || at < tableAt) {
      // 표 앞 목록 = 캡션: 표 위 문단으로
      out.push(...inner);
      continue;
    }
    // 칸 속성: 보통 8바이트 뒤(목록 헤더 길이 30 이면 6바이트 뒤) 열 · 행 · 열 병합 · 행 병합
    const base = r.data.length === 30 ? 6 : 8;
    let col = u16(r.data, base);
    let row = u16(r.data, base + 2);
    const colSpan = Math.max(1, u16(r.data, base + 4));
    const rowSpan = Math.max(1, u16(r.data, base + 6));
    if ((rowCnt && row >= rowCnt) || (colCnt && col >= colCnt) || r.data.length < base + 8) {
      // 자리를 못 믿으면 읽은 차례대로(줄마다 열 수만큼)
      row = colCnt ? Math.floor(seq / colCnt) : seq;
      col = colCnt ? seq % colCnt : 0;
    }
    seq++;
    countCell(ctx);
    cells.push({ row, col, rowSpan, colSpan, text: cellTextOf(inner) });
  }
  const tb = gridTable(cells, ctx);
  if (tb) out.push(tb);
}

// FileHeader 속성 비트(한컴 공개 문서 "한글 문서 파일 형식 5.0" FileHeader 속성1)
const HDR = {
  compressed: 1 << 0,
  password: 1 << 1,
  distribution: 1 << 2,
  drm: 1 << 4,
  certEncrypt: 1 << 8,
  certDrm: 1 << 10,
} as const;
const SIGNATURE = 'HWP Document File';

/** gzip 머리(10바이트): 한글 본문 = raw deflate + CRC32 + 원래 크기(gzip 꼬리와 같은 모양) → 머리만 붙이면 온전한 gzip(CRC 까지 맞대 봄) */
const GZIP_HEAD = new Uint8Array([0x1f, 0x8b, 0x08, 0, 0, 0, 0, 0, 0, 0xff]);

/**
 * 본문 스트림 풀기. 실제 한글 파일은 deflate 뒤에 8바이트 꼬리(CRC32 · 크기)가 붙어 있어 'deflate-raw' 가 "뒤에 남은 바이트"로 거절한다.
 * 차례: ① gzip 으로 감싸 풀기 ② 그대로 raw deflate ③ 꼬리 8바이트를 떼고 raw deflate. 용량 초과 · 브라우저 미지원은 바로 멈춘다.
 */
async function inflate(data: Uint8Array, maxBytes: number, o: DocExtractOptions): Promise<Uint8Array> {
  const raw = async (d: Uint8Array): Promise<Uint8Array> => {
    if (!o.inflateRaw) return inflateWithStream(d, maxBytes);
    const r = await o.inflateRaw(d, maxBytes);
    if (r.byteLength > maxBytes) throw new HwpFail('too_large');
    return r;
  };
  const tries: (() => Promise<Uint8Array>)[] = [];
  if (!o.inflateRaw) {
    tries.push(() => {
      const g = new Uint8Array(GZIP_HEAD.length + data.length);
      g.set(GZIP_HEAD);
      g.set(data, GZIP_HEAD.length);
      return inflateWithStream(g, maxBytes, 'gzip');
    });
  }
  tries.push(() => raw(data));
  if (data.length > 8) tries.push(() => raw(data.subarray(0, data.length - 8)));
  for (const t of tries) {
    try {
      return await t();
    } catch (err) {
      if (err instanceof HwpFail) throw err;
      if (err instanceof DocFail && (err.code === 'xml_too_large' || err.code === 'unsupported_browser')) throw err;
    }
  }
  throw new HwpFail('corrupt');
}

/** 읽을 DocInfo 상한(본문 상한 20MB 와 따로) */
const DOC_INFO_BYTES = 5 * 1024 * 1024;

/** DocInfo 의 문단 모양 · 번호 · 글머리표 · 스타일. 없거나 깨졌으면 null — 글자만 읽고 번호를 읽지 못했다고 알린다 */
async function hwpHead(cfb: Cfb, top: readonly CfbDirEntry[], compressed: boolean, o: DocExtractOptions, ctx: Ctx): Promise<Hwp5Head | null> {
  const e = top.find((x) => x.name === 'DocInfo' && x.type === 2);
  if (!e) return null;
  try {
    const raw = cfb.read(e, DOC_INFO_BYTES);
    const recs: DocRec[] = [];
    const want = new Set<number>(Object.values(DOC_TAG));
    eachRecord(compressed ? await inflate(raw, DOC_INFO_BYTES, o) : raw, ctx, (tag, _level, data) => void (want.has(tag) && recs.push({ tag, data })));
    return readHwp5Head(recs);
  } catch (err) {
    if (err instanceof HwpFail && err.code === 'too_complex') throw err;
    return null;
  }
}

/** 구역 정의(표 129)의 번호 문단 모양 ID = 개요 번호 */
function outlineShapeOf(p: Rec): number | null {
  const d = p.kids.find((k) => k.tag === TAG.ctrlHeader && u32At(k.data, 0) === CTRL.sectionDef)?.data;
  return d && d.length >= 20 ? u16(d, 18) : null;
}

async function extractHwp5(bytes: Uint8Array, o: Required<Pick<DocExtractOptions, 'maxXmlBytes' | 'maxOutputChars'>> & HwpExtractOptions, ctx: Ctx): Promise<HwpExtractResult> {
  const cfb = openCfb(bytes);
  const root = cfb.entries[0];
  const top = cfbChildren(cfb, root);
  const header = top.find((e) => e.name === 'FileHeader' && e.type === 2);
  if (!header) throw new HwpFail('not_hwp');
  const h = cfb.read(header, 4096);
  if (h.length < 40) throw new HwpFail('corrupt');
  const sig = String.fromCharCode(...h.subarray(0, SIGNATURE.length));
  if (sig !== SIGNATURE) throw new HwpFail('not_hwp');
  const version = u32At(h, 32);
  const major = version >>> 24;
  if (major < 5) throw new HwpFail('old_hwp');
  if (major > 5) throw new HwpFail('not_hwp');
  const props = u32At(h, 36);
  if (props & (HDR.password | HDR.drm | HDR.certEncrypt | HDR.certDrm)) throw new HwpFail('encrypted');
  if (props & HDR.distribution) throw new HwpFail('distribution');

  const body = top.find((e) => e.name === 'BodyText' && e.type === 1);
  if (!body) {
    if (top.some((e) => e.name === 'ViewText')) throw new HwpFail('distribution');
    throw new HwpFail('corrupt');
  }
  const sections = cfbChildren(cfb, body)
    .map((e) => ({ e, m: /^Section(\d+)$/.exec(e.name) }))
    .filter((x): x is { e: CfbDirEntry; m: RegExpExecArray } => x.m !== null && x.e.type === 2)
    .sort((a, b) => Number(a.m[1]) - Number(b.m[1]))
    .map((x) => x.e);
  if (!sections.length) throw new HwpFail('corrupt');

  const info = await hwpHead(cfb, top, (props & HDR.compressed) !== 0, o, ctx);
  // 레코드 상한은 본문 몫 — DocInfo 의 레코드는 들지 않는다
  ctx.records = 0;
  if (info) ctx.numbering = new HwpxNumbering(info.head, (k) => ctx.heads.add(k));
  else ctx.skipped.add('number');
  const outlineIds: number[] = [];

  const blocks: DocBlock[] = [];
  let left = o.maxXmlBytes;
  for (const sec of sections) {
    if (left <= 0) throw new HwpFail('too_large');
    const raw = cfb.read(sec, Math.max(left, bytes.length));
    const data = props & HDR.compressed ? await inflate(raw, left, o) : raw;
    if (data.length > left) throw new HwpFail('too_large');
    left -= data.length;
    let opened = false;
    eachRecordRoot(data, ctx, (r) => {
      if (r.tag === TAG.paraHeader) {
        // 구역 정의는 구역의 첫 문단에 들어 있다
        if (!opened) {
          const id = outlineShapeOf(r);
          if (id !== null) outlineIds.push(id);
          ctx.numbering.section(id === null ? undefined : String(id));
          opened = true;
        }
        hwpPara(r, blocks, ctx, 0);
      }
      // 맨 위 단계의 문단 목록 · 메모 목록은 본문이 아니다 — 읽지 않고 알린다
      else if (r.tag === TAG.listHeader || r.tag === TAG.memoList) ctx.skipped.add('memo');
    });
  }
  if (info?.unsure(ctx.numbering.used, outlineIds)) ctx.heads.add('base');
  const bin = top.find((e) => e.name === 'BinData' && e.type === 1);
  if (bin && cfbChildren(cfb, bin).length) ctx.skipped.add('media');
  return finish('hwp', blocks, ctx, o.maxOutputChars);
}

// ── 공개 진입점 ───────────────────────────────────────

function finish(format: HwpFormat, blocks: DocBlock[], ctx: Ctx, maxOutputChars: number): HwpExtractResult {
  // 그림은 워드와 같은 한 줄(DOC_WARNING_TEXT.mediaExcluded)로 따로 — 화면은 이 줄을 "문서 속 그림은 AI 가 읽지 않습니다" 안내로 바꾸고,
  // 사진 후보로 꺼낸 그림 줄과 "읽지 않은 것: 그림"이 붙어 헷갈리지 않게 한다(관리자 점검 draft-final-1221d G2)
  if (ctx.heads.has('number')) ctx.skipped.add('number');
  if (ctx.heads.has('check')) ctx.skipped.add('bullet');
  const rest = [...ctx.skipped].filter((k) => k !== 'media');
  const missing = format === 'hwp' && (ctx.skipped.has('number') || ctx.skipped.has('bullet'));
  const compare = ctx.heads.has('base') ? HWP_WARNING_TEXT.base : ctx.heads.has('doubt') ? HWP_WARNING_TEXT.doubt : missing ? HWP_WARNING_TEXT.missing : null;
  const warnings = [...(rest.length ? [HWP_WARNING_TEXT.skipped(rest)] : []), ...(ctx.heads.has('bullet') ? [HWP_WARNING_TEXT.bullet] : []), ...(compare ? [compare] : []), ...(ctx.skipped.has('media') ? [DOC_WARNING_TEXT.mediaExcluded] : [])];
  const r = finishBlocks(blocks, warnings, maxOutputChars);
  if (!r.ok) return fail('empty_document');
  return { ok: true, format, blocks: r.blocks, stats: r.stats, text: r.text, warnings: r.warnings };
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;
const enc = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

/**
 * 문서 속 그림 꺼내기(../doc-images.ts): .hwp(5.0) BinData 저장소의 스트림을 이름 차례로. 문서가 압축이면 풀고(풀리지 않으면 그대로 — 그림 하나만 따로
 * 압축하지 않은 경우), maxEach 를 넘으면 data 를 null 로. 암호 · 배포용 · 다른 형식이면 빈 목록(글자 읽기 쪽이 까닭을 알린다).
 */
export async function hwpBinData(input: Uint8Array, maxEach: number, o: DocExtractOptions = {}): Promise<{ name: string; data: Uint8Array | null }[]> {
  if (!hasPrefix(input, OLE2_MAGIC)) return [];
  const cfb = openCfb(input);
  const top = cfbChildren(cfb, cfb.entries[0]);
  const header = top.find((e) => e.name === 'FileHeader' && e.type === 2);
  const bin = top.find((e) => e.name === 'BinData' && e.type === 1);
  if (!header || !bin) return [];
  const hd = cfb.read(header, 4096);
  const props = u32At(hd, 36);
  if (props & (HDR.password | HDR.drm | HDR.certEncrypt | HDR.certDrm | HDR.distribution)) return [];
  const kids = cfbChildren(cfb, bin)
    .filter((e) => e.type === 2)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const out: { name: string; data: Uint8Array | null }[] = [];
  for (const e of kids) {
    if (e.size > maxEach * 2) {
      out.push({ name: e.name, data: null });
      continue;
    }
    const raw = cfb.read(e, maxEach * 2);
    let data: Uint8Array = raw;
    // 그림 머리(JPG · PNG · RIFF)로 시작하면 압축하지 않고 넣은 그림이다
    const plain = raw.length > 3 && ((raw[0] === 0xff && raw[1] === 0xd8) || (raw[0] === 0x89 && raw[1] === 0x50) || (raw[0] === 0x52 && raw[1] === 0x49));
    if (props & HDR.compressed && !plain) {
      try {
        data = await inflate(raw, maxEach, o);
      } catch (err) {
        // 풀면 상한을 넘는 그림: HwpFail(too_large) 또는 브라우저 · node 스트림 풀기의 DocFail(xml_too_large) — 둘 다 "큰 그림"(형식이 아님)
        if ((err instanceof HwpFail && err.code === 'too_large') || (err instanceof DocFail && err.code === 'xml_too_large')) {
          out.push({ name: e.name, data: null });
          continue;
        }
        data = raw;
      }
    }
    out.push({ name: e.name, data: data.byteLength > maxEach ? null : data });
  }
  return out;
}

/** 파일 앞머리로 나눈다: OLE2 → .hwp(5.0), ZIP → .hwpx, "HWP Document File V3" → 옛 형식 */
export function sniffHwp(bytes: Uint8Array): HwpFormat | 'old' | null {
  if (hasPrefix(bytes, OLE2_MAGIC)) return 'hwp';
  if (hasPrefix(bytes, ZIP_MAGIC)) return 'hwpx';
  if (hasPrefix(bytes, enc(SIGNATURE))) return 'old';
  return null;
}

/**
 * 한글 파일 바이트에서 문단 · 표를 뽑는다. 파일 이름(.hwp · .hwpx)이 아니라 앞머리로 형식을 고른다.
 */
export async function extractHwp(input: ArrayBuffer | Uint8Array, options: HwpExtractOptions = {}): Promise<HwpExtractResult> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const o = {
    ...options,
    maxFileBytes: options.maxFileBytes ?? DOC_LIMITS.maxFileBytes,
    maxXmlBytes: options.maxXmlBytes ?? DOC_LIMITS.maxXmlBytes,
    maxEntries: options.maxEntries ?? DOC_LIMITS.maxEntries,
    maxOutputChars: options.maxOutputChars ?? DOC_LIMITS.maxOutputChars,
  };
  if (bytes.byteLength === 0) return fail('empty_file');
  if (bytes.byteLength > o.maxFileBytes) return fail('file_too_large');
  const kind = sniffHwp(bytes);
  if (kind === 'old') return fail('old_hwp');
  if (!kind) return fail('not_hwp');
  try {
    const ctx = newCtx(options.limits);
    return kind === 'hwp' ? await extractHwp5(bytes, o, ctx) : await extractHwpx(bytes, o, ctx);
  } catch (err) {
    if (err instanceof HwpFail) return fail(err.code);
    if (err instanceof DocFail) return fail(FROM_DOC[err.code] ?? 'corrupt');
    return fail('corrupt');
  }
}
