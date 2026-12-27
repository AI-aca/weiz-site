/**
 * PDF 글자 조각 → 읽을 글(자료로 만들기 — 원장님 요구 2026-12-22 "<개떡같이 올려도 찰떡같이>", 글 종류 × 자료 표 2026-12-25).
 *
 * pdf.js 가 돌려준 글자 조각(자리 · 크기 · 글자)을 줄로 잇고, 칸 자리가 맞는 줄들은 표(| 칸 |)로 되살린다. 이 기기에서만 읽고 아무 곳에도 보내지 않는다.
 * 쓰는 곳: AI 없이 가져가기([직접 쓰기]) · 사진 글 관문(글자를 [AI 에게 전할 말]로) · 둘째 PDF(글자 자료로 함께 읽기). 첫 PDF 를 AI 가 읽을 때는 지금처럼 파일째다.
 *
 * 지어내지 않는다: 글자가 없는 쪽(스캔)은 비운 채 쪽수로 알리고(blank), 글자표가 없어 알 수 없는 글자로 나오는 PDF 는 통째로 "못 읽음"(garbled)이다.
 * 화면 · DOM · pdf.js 에 기대지 않는 순수 함수(node --test: __tests__/pdf-text.test.ts). 파일을 여는 쪽은 ./pdf-images.ts readPdfText.
 */

/** pdf.js getTextContent 의 조각에서 쓰는 것만 */
export interface PdfPiece {
  str: string;
  /** [가로 배율, …, …, 세로 배율, x, y] — y 는 아래에서 위로 */
  transform: readonly number[];
  width: number;
}

/** text 읽음 · scan 글자가 없음(그림뿐) · garbled 글자는 있으나 알 수 없는 글자 · locked 여는 암호 · failed 열지 못함(부품 · 손상 · 늦음) */
export type PdfTextState = 'text' | 'scan' | 'garbled' | 'locked' | 'failed';
export interface PdfText {
  state: PdfTextState;
  text: string;
  pages: number;
  /** 글자가 하나도 없는 쪽(그림 · 선뿐 — 정말 빈 쪽은 넣지 않는다). state text 에서만 */
  blank: number[];
  /** 글자가 조금뿐인 그림 쪽(스캔 앱이 찍은 글자만 있는 스캔일 수 있다). state text 에서만 */
  thin: number[];
  /** 상한 때문에 보지 않은 뒤쪽 수 */
  left: number;
}

export const PDF_TEXT_LIMITS = {
  /** 이 쪽 수까지 읽는다 */
  pages: 60,
  waitMs: 20_000,
  /** 그림이 있는 쪽의 글자가 이보다 적으면 스캔한 쪽일 수 있다고 말한다 */
  thinChars: 80,
  /** 빈칸 뺀 글자가 이보다 적으면 글자 없는 PDF 로 본다(쪽 번호 · 도장만 있는 스캔) */
  minChars: 12,
} as const;

/** 글자가 적은 쪽에 그려진 것: 그림 · 선(글자를 선으로 바꾼 것일 수 있음) · 없음 */
export type PageDrawn = 'image' | 'lines' | 'none';

interface Cell {
  x: number;
  end: number;
  text: string;
}
interface Line {
  y: number;
  size: number;
  cells: Cell[];
  /** 더 좁은 틈(NARROW_GAP)에서도 끊은 칸 — 칸이 좁은 표 찾기에만 쓴다 */
  fine: Cell[];
}

/** 칸 사이로 볼 틈(글자 크기의 배). 보통 띄어쓰기는 0.2 ~ 1 */
const CELL_GAP = 1.8;
const SPACE_GAP = 0.15;
/** 칸이 좁은 표의 틈. 이 틈만으로는 표로 보지 않는다 — 세 줄 · 세 칸 이상에서 같은 자리에 틈이 이어질 때만(narrowTable) */
const NARROW_GAP = 1;

/** 한 쪽의 조각 → 위에서 아래로 줄. 같은 줄 = 글자 크기의 절반 안 */
function linesOf(items: readonly PdfPiece[]): Line[] {
  const pieces = items
    .filter((i) => i.str.trim() !== '')
    .map((i) => ({ x: i.transform[4], y: i.transform[5], size: Math.hypot(i.transform[2], i.transform[3]) || 10, width: i.width, str: i.str }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: { y: number; size: number; parts: typeof pieces }[] = [];
  for (const p of pieces) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - p.y) <= Math.max(row.size, p.size) * 0.5) {
      row.parts.push(p);
      row.size = Math.max(row.size, p.size);
    } else rows.push({ y: p.y, size: p.size, parts: [p] });
  }
  const cut = (parts: typeof pieces, size: number, wide: number): Cell[] => {
    const cells: Cell[] = [];
    for (const p of [...parts].sort((a, b) => a.x - b.x)) {
      const last = cells.at(-1);
      const gap = last ? p.x - last.end : Infinity;
      if (last && gap <= size * wide) {
        last.text += (gap > size * SPACE_GAP ? ' ' : '') + p.str;
        last.end = Math.max(last.end, p.x + p.width);
      } else cells.push({ x: p.x, end: p.x + p.width, text: p.str });
    }
    for (const c of cells) c.text = c.text.normalize('NFC').replace(/\s+/g, ' ').trim();
    return cells;
  };
  return rows.map(({ y, size, parts }) => ({ y, size, cells: cut(parts, size, CELL_GAP), fine: cut(parts, size, NARROW_GAP) }));
}

/** 칸이 좁은 표: from 줄부터 칸 수가 같은 줄이 셋 이상(칸 셋 이상)이고, 칸 사이마다 모든 줄이 함께 비운 세로 틈이 있으면 그 줄 수와 칸. 아니면 null */
function narrowTable(lines: readonly Line[], from: number): string[][] | null {
  const cols = lines[from].fine.length;
  if (cols < 3) return null;
  let to = from;
  while (to < lines.length && lines[to].fine.length === cols) to++;
  const run = lines.slice(from, to);
  if (run.length < 3) return null;
  for (let c = 1; c < cols; c++) {
    const left = Math.max(...run.map((l) => l.fine[c - 1].end));
    const right = Math.min(...run.map((l) => l.fine[c].x));
    if (right - left < run[0].size * 0.5) return null;
  }
  return run.map((l) => l.fine.map((c) => c.text));
}

/** 칸이 둘 이상인 줄들 → 표의 칸 배열. 칸 자리가 서로 맞지 않으면 null */
function tableOf(lines: readonly Line[]): string[][] | null {
  if (lines.length < 2) return null;
  const heads = lines.reduce((a, b) => (b.cells.length > a.cells.length ? b : a)).cells;
  const rows: string[][] = [];
  for (const l of lines) {
    const row = heads.map(() => '');
    for (const c of l.cells) {
      const mid = (h: Cell) => Math.min(Math.abs(h.x - c.x), Math.abs((h.x + h.end) / 2 - (c.x + c.end) / 2));
      let at = 0;
      heads.forEach((h, i) => {
        if (mid(h) < mid(heads[at])) at = i;
      });
      // 두 칸이 같은 자리에 몰리거나 칸 사이 폭의 절반을 넘게 어긋나면 표가 아니다
      const pitch = Math.min(...heads.filter((_, i) => i !== at).map((h) => Math.abs(h.x - heads[at].x)));
      if (row[at] || mid(heads[at]) > pitch / 2) return null;
      row[at] = c.text;
    }
    rows.push(row);
  }
  return rows;
}

/** 두 단으로 짠 줄글: 칸이 둘씩 · 네 줄 이상 · 양쪽이 모두 긴 글이면 왼쪽 단 다음에 오른쪽 단 */
function columnsOf(lines: readonly Line[]): string[] | null {
  if (lines.length < 4 || lines.some((l) => l.cells.length !== 2)) return null;
  const long = lines.filter((l) => l.cells.every((c) => [...c.text].length >= 15)).length;
  return long >= lines.length * 0.6 ? [...lines.map((l) => l.cells[0].text), ...lines.map((l) => l.cells[1].text)] : null;
}

const cell = (s: string): string => s.replace(/\|/g, '\\|');
const tableText = (rows: readonly (readonly string[])[]): string =>
  [`| ${rows[0].map(cell).join(' | ')} |`, `| ${rows[0].map(() => '---').join(' | ')} |`, ...rows.slice(1).map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');

/** 쪽 하나의 조각 → 글. 맨 아래 쪽 번호 줄("- 3 -")은 뺀다 */
export function pdfPageText(items: readonly PdfPiece[]): string {
  const lines = linesOf(items);
  if (lines.length > 1 && lines.at(-1)?.cells.length === 1 && /^[-–—\s]*\d{1,3}(?:\s*\/\s*\d{1,3})?[-–—\s]*$/.test(lines.at(-1)?.cells[0].text ?? '')) lines.pop();
  const out: string[] = [];
  let prev: Line | null = null;
  for (let i = 0; i < lines.length; ) {
    let j = i;
    while (j < lines.length && lines[j].cells.length > 1) j++;
    // 문단 사이가 벌어진 곳은 빈 줄
    const wide = prev !== null && prev.y - lines[i].y > Math.max(prev.size, lines[i].size) * 2.4;
    const narrow = narrowTable(lines, i);
    const run = lines.slice(i, j);
    const cols = j - i >= 2 ? columnsOf(run) : null;
    const table = j - i >= 2 && !cols ? tableOf(run) : null;
    if (narrow && !cols && (!table || table[0].length < narrow[0].length)) {
      out.push(out.length ? `\n${tableText(narrow)}\n` : `${tableText(narrow)}\n`);
      i += narrow.length;
      prev = lines[i - 1];
      continue;
    }
    if (j - i >= 2) {
      const text = cols ? cols.join('\n') : table ? tableText(table) : run.map((l) => l.cells.map((c) => c.text).join('  ')).join('\n');
      out.push(out.length ? `\n${text}\n` : `${text}\n`);
      prev = run.at(-1) ?? null;
      i = j;
      continue;
    }
    const text = lines[i].cells.map((c) => c.text).join('  ');
    out.push(wide ? `\n${text}` : text);
    prev = lines[i];
    i++;
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 글자표가 없는 PDF: 제어 글자 · 사용자 영역 · 알 수 없는 글자(U+FFFD)가 열에 하나를 넘으면 읽은 것으로 치지 않는다 */
export function garbled(text: string): boolean {
  const chars = [...text.replace(/\s/g, '')];
  return chars.length > 0 && chars.filter((c) => /[\p{Cc}\p{Co}\p{Cn}\uFFFD]/u.test(c)).length > chars.length * 0.1;
}

/** 빈칸을 뺀 글자 수 */
export const charsOf = (items: readonly PdfPiece[]): number => [...items.map((i) => i.str).join('').replace(/\s/g, '')].length;

/** 쪽마다의 조각 → 결과. total = PDF 전체 쪽 수, drawn = 쪽마다 그려진 것(모르면 글자 없는 쪽을 못 읽은 쪽으로 친다) */
export function pdfTextFrom(pages: readonly (readonly PdfPiece[])[], total: number = pages.length, drawn: readonly PageDrawn[] = []): PdfText {
  const raw = pages.flatMap((p) => p.map((i) => i.str)).join('');
  const base = { pages: total, blank: [], thin: [], left: Math.max(0, total - pages.length) };
  // 글자가 몇 자뿐이어도 그림이 하나도 없으면("휴강 안내" 한 줄) 스캔이 아니라 그대로 읽은 것이다
  const plain = raw.trim() !== '' && drawn.length === pages.length && drawn.every((d) => d === 'none');
  if ([...raw.replace(/\s/g, '')].length < PDF_TEXT_LIMITS.minChars && !plain) return { ...base, state: 'scan', text: '' };
  if (garbled(raw)) return { ...base, state: 'garbled', text: '' };
  const texts = pages.map(pdfPageText);
  const at = (f: (i: number) => boolean): number[] => pages.flatMap((_, i) => (f(i) ? [i + 1] : []));
  return { ...base, state: 'text', text: texts.filter(Boolean).join('\n\n'), blank: at((i) => !texts[i] && drawn[i] !== 'none'), thin: at((i) => texts[i] !== '' && drawn[i] === 'image' && charsOf(pages[i]) < PDF_TEXT_LIMITS.thinChars) };
}

/** 다 읽지 못했다(글자가 없는 쪽 · 스캔일 수 있는 쪽 · 보지 않은 뒤쪽) */
export const partial = (r: PdfText | undefined): boolean => !!r && r.state === 'text' && (r.blank.length > 0 || r.thin.length > 0 || r.left > 0);

/** [1,2,3,7] → "1~3쪽 · 7쪽" */
export function pageList(pages: readonly number[]): string {
  const spans: [number, number][] = [];
  for (const p of [...pages].sort((a, b) => a - b)) {
    const last = spans.at(-1);
    if (last && p === last[1] + 1) last[1] = p;
    else spans.push([p, p]);
  }
  return spans.map(([a, b]) => (a === b ? `${a}쪽` : `${a}~${b}쪽`)).join(' · ');
}

const n = (v: number) => v.toLocaleString('en-US');
const WHY: Readonly<Record<Exclude<PdfTextState, 'text'>, string>> = {
  scan: '글자가 없는 PDF(종이를 찍거나 스캔한 것)라',
  garbled: '글자 정보가 빠진 PDF 라',
  locked: '암호가 걸린 PDF 라',
  failed: 'PDF 를 열지 못해',
};

export const PDF_TEXT_WORDS = {
  locked: '암호가 걸린 PDF 라 열지 못했습니다. PDF 를 열어 암호를 풀고 다시 저장하거나, 인쇄에서 [PDF로 저장]한 새 파일을 올려 주세요.',
  /** 이 기기에서 뽑은 글자 한 줄(AI 꺼짐 · 관문) */
  read: (r: PdfText) => `이 기기에서 PDF ${partial(r) ? `${n(r.pages)}쪽 가운데 ${pageList(readPages(r))}의 ` : ''}글자 ${n([...r.text].length)}자를 뽑았습니다.${rest(r)}`,
  /** 읽지 못한 쪽만(파일 이름과 함께 — 관문 · 넘겨받은 글 만들기 화면) */
  gaps: (name: string, r: PdfText | undefined) => (partial(r) && r ? `${name}: ${rest(r).trim()}` : ''),
  /** 못 뽑은 까닭 한 줄 */
  not: (s: PdfTextState) => `${WHY[s === 'text' ? 'failed' : s]} 이 기기에서 글자를 뽑지 못했습니다.`,
  /** 꺼짐: 못 뽑았을 때 할 일 */
  offNot: (s: PdfTextState) => `${PDF_TEXT_WORDS.not(s)} 필요한 글은 아래 메모 칸에 적어 주세요.`,
  /** 사진 글 관문 */
  gateRead: 'PDF 의 글자도 이 기기에서 뽑아 함께 넘깁니다. 그림 속 글자는 넘기지 않습니다.',
  gatePart: (name: string, r: PdfText) => `${name}: PDF ${n(r.pages)}쪽 가운데 ${pageList(readPages(r))}의 글자만 뽑아 넘깁니다.${rest(r)}`,
  gateNot: (names: readonly string[]) => `${names.join(' · ')}: 이 기기에서 글자를 뽑지 못했습니다(스캔한 PDF 등). 그대로 넘기면 이 PDF 의 글은 넘어가지 않습니다.`,
  /** 읽기 전에 넘긴 글 만들기 화면: 글자를 못 뽑은 PDF */
  notPassed: (names: readonly string[]) => `${names.join(' · ')}: 글자를 뽑지 못해 이 PDF 의 글은 넣지 못했습니다. 필요한 내용은 직접 적어 주세요.`,
  gateAi: 'AI 로 PDF 읽고 넘기기',
  /** 그 단추가 실제로 보내는 것(screens/make-from-input.ts read 의 gate 와 같아야 한다) */
  gateSend: (o: { docs: boolean; memo: boolean; asked: boolean; docPics: boolean; photos: boolean }) => {
    const more = [o.docs ? '문서 글' : '', o.memo ? '메모' : '', o.asked ? '물음에 적은 답' : ''].filter(Boolean).join(' · ');
    return [
      `[AI 로 PDF 읽고 넘기기]를 누르면 ${more ? `PDF 와 함께 넣은 ${more}도 AI 에 보내고,` : 'PDF 를 AI 에 보내고,'} AI 가 읽어 정리한 글을 넘깁니다.`,
      o.docPics ? '문서 속 그림은 글자가 있을 만한 것을 보내기 전에 보여 드리고, 넣기로 고른 그림만 보냅니다.' : '',
      o.photos ? '따로 넣은 사진은 보내지 않습니다.' : '',
      '그림이 든 PDF 쪽은 보내기 전에 보여 드리고, 넣기로 고른 쪽만 보냅니다.',
    ]
      .filter(Boolean)
      .join(' ');
  },
  /** 둘째 PDF */
  second: (r: PdfText) => `그림 속 글자까지 AI 가 읽는 PDF 는 1개입니다. 이 PDF 는 이 기기에서 글자 ${n([...r.text].length)}자를 뽑아 함께 읽습니다(그림 속 글자는 읽지 않습니다).${rest(r)}`,
  /** 첫 PDF 를 빼서 둘째 PDF 를 통째로 읽게 됨 */
  nowWhole: (name: string) => `${name}: 이제 그림 속 글자까지 AI 가 읽습니다`,
  /** 첫 PDF 를 뺐지만 이름 · 연락처 열을 고르게 한 PDF 라 글자로 둠. off: AI 가 꺼져 아무 데도 보내지 않는다. 못 읽은 쪽은 앞 안내(second)처럼 이어 말한다 */
  keptText: (r: PdfText, off: boolean) => `이름 · 연락처로 보이는 열이 있는 PDF 라 글자만 ${off ? '가져갑니다' : '보냅니다'}. 그림 속 글자는 읽지 않습니다.${rest(r)}`,
  secondNot: (s: PdfTextState) => `PDF 는 한 번에 1개만 통째로 읽습니다. 이 PDF 는 ${WHY[s === 'text' ? 'failed' : s]} 함께 읽지 못합니다. 앞의 PDF 와 하나로 묶거나, 필요한 쪽을 캡처해 [사진/캡처]로 올려 주세요.`,
} as const;

/** 글자를 읽은 쪽 */
const readPages = (r: PdfText): number[] => Array.from({ length: r.pages - r.left }, (_, i) => i + 1).filter((p) => !r.blank.includes(p));

/** 못 읽은 쪽과 까닭. 다 읽었으면 '' */
function rest(r: PdfText): string {
  const end = r.pages - r.left;
  return [
    r.blank.length ? ` ${pageList(r.blank)}은 글자가 없는 그림 쪽(스캔 등)이라 읽지 못했습니다.` : '',
    r.thin.length ? ` ${pageList(r.thin)}은 글자가 거의 없는 그림 쪽입니다. 스캔한 것이면 그림 속 글은 읽지 못했습니다.` : '',
    r.left ? ` ${pageList(Array.from({ length: r.left }, (_, i) => end + 1 + i))}은 한 번에 ${end}쪽까지만 읽어 보지 않았습니다.` : '',
  ].join('');
}
