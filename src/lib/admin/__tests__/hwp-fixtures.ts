/**
 * 한글 파일 시험용 가짜 바이트 만들기(단위 시험 hwp-extract.test.ts · 화면 시험 make-from.e2e.mjs 가 같이 쓴다).
 * 실제 한글 프로그램 파일을 쓰지 않고 시험이 직접 만든다 — 글자는 모두 [가짜].
 *  - .hwpx: ZIP + Contents/section*.xml(OWPML)
 *  - .hwp: OLE2 복합 문서(512바이트 칸, 작은 스트림 · 큰 스트림) + FileHeader + BodyText/Section* 레코드
 *    (실제 한글 파일처럼 raw deflate 뒤에 CRC32 · 크기 8바이트 꼬리를 붙인 것 · 꼬리 없는 것 · 압축 안 한 것)
 */
import { deflateRawSync, crc32 } from 'node:zlib';

export const enc = new TextEncoder();

// ── 가짜 ZIP(.hwpx) ─────────────────────────────────────

export function buildZip(files: readonly { name: string; content: string | Uint8Array; deflate?: boolean }[]): Uint8Array {
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const raw = typeof f.content === 'string' ? enc.encode(f.content) : f.content;
    const method = f.deflate === false ? 0 : 8;
    const payload = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;
    const crc = crc32(raw);
    const lfh = new Uint8Array(30 + name.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, name.length, true);
    lfh.set(name, 30);
    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    local.push(lfh, payload);
    central.push(cd);
    offset += lfh.length + payload.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  return concat([...local, ...central, eocd]);
}

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

export const NS = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section"';
export const sec = (inner: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hs:sec ${NS}>${inner}</hs:sec>`;
export const hp = (runs: string) => `<hp:p id="0" paraPrIDRef="0" styleIDRef="0"><hp:run charPrIDRef="0">${runs}</hp:run><hp:linesegarray><hp:lineseg textpos="0"/></hp:linesegarray></hp:p>`;
export const t = (s: string) => `<hp:t>${s}</hp:t>`;
export const tc = (row: number, col: number, text: string, colSpan = 1, rowSpan = 1) =>
  `<hp:tc name="" header="0"><hp:subList id="" textDirection="HORIZONTAL">${hp(t(text))}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="${colSpan}" rowSpan="${rowSpan}"/><hp:cellSz width="100" height="100"/></hp:tc>`;
export const tbl = (rows: number, cols: number, trs: string[]) => `<hp:tbl id="1" rowCnt="${rows}" colCnt="${cols}">${trs.map((x) => `<hp:tr>${x}</hp:tr>`).join('')}</hp:tbl>`;

/** 표에 캡션 붙이기(hp:caption 은 hp:tr 앞) — side 를 비우면 속성 없이 */
export const withCaption = (table: string, side: string, inner: string) => table.replace('<hp:tr>', `<hp:caption${side ? ` side="${side}"` : ''} fullSz="0" width="8504" gap="850" lastWidth="42520">${inner}</hp:caption><hp:tr>`);
export const subList = (paras: string) => `<hp:subList id="" textDirection="HORIZONTAL">${paras}</hp:subList>`;

// ── Contents/header.xml(문단 모양 · 번호 · 글머리표 · 스타일) — 한컴 OWPML 모델(hwpx-owpml-model)의 요소 · 속성 이름 ──

/** 문단 모양 번호를 골라 쓴 문단 · 칸 안에 문단을 그대로 넣는 표 칸 · 구역 정의(개요 번호 모양) */
export const hpAs = (paraPr: number, runs: string) => hp(runs).replace('paraPrIDRef="0"', `paraPrIDRef="${paraPr}"`);
export const tcOf = (row: number, col: number, paras: string) =>
  `<hp:tc name="" header="0"><hp:subList id="" textDirection="HORIZONTAL">${paras}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>`;
export const secPr = (outlineShape: number) => `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="${outlineShape}" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"/>`;

/** 번호 모양: levels = 1수준부터 [번호 모양, 번호 형식, 시작 번호] */
export const numbering = (id: number, start: number, levels: readonly (readonly [string, string, number?])[]) =>
  `<hh:numbering id="${id}" start="${start}">${levels
    .map(([f, s, n], i) => `<hh:paraHead start="${n ?? 1}" level="${i + 1}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="${f}" charPrIDRef="4294967295" checkable="0">${s}</hh:paraHead>`)
    .join('')}</hh:numbering>`;
export const bullet = (id: number, char: string, o: { checked?: string; image?: boolean } = {}) =>
  `<hh:bullet id="${id}" char="${char}"${o.checked ? ` checkedChar="${o.checked}"` : ''} useImage="${o.image ? 1 : 0}"><hh:paraHead level="0" align="LEFT" useInstWidth="0" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="${o.checked ? 1 : 0}"/></hh:bullet>`;

/** paras: [문단 모양 id, 머리 종류, 번호 · 글머리표 id, 단계(0부터), 체크] — id 0 은 늘 머리 없는 문단 */
export function headerXml(o: { numberings?: string[]; bullets?: string[]; paras?: (readonly [number, string, number, number, boolean?])[]; styles?: (readonly [number, string])[] }): string {
  const list = (name: string, items: string[]) => (items.length ? `<hh:${name} itemCnt="${items.length}">${items.join('')}</hh:${name}>` : '');
  const paras: (readonly [number, string, number, number, boolean?])[] = [[0, 'NONE', 0, 0], ...(o.paras ?? [])];
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hh:head xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head" version="1.4" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>${list('numberings', o.numberings ?? [])}${list('bullets', o.bullets ?? [])}${list(
    'paraProperties',
    paras.map(([id, type, ref, level, checked]) => `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="${checked ? 1 : 0}"><hh:align horizontal="JUSTIFY" vertical="BASELINE"/><hh:heading type="${type}" idRef="${ref}" level="${level}"/></hh:paraPr>`),
  )}${list('styles', (o.styles ?? []).map(([id, name]) => `<hh:style id="${id}" type="PARA" name="${name}" engName="" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="${id}" langID="1042" lockForm="0"/>`))}</hh:refList></hh:head>`;
}

export function hwpx(sections: string[], extra: { name: string; content: string }[] = []): Uint8Array {
  return buildZip([
    { name: 'mimetype', content: 'application/hwp+zip', deflate: false },
    { name: 'version.xml', content: '<?xml version="1.0"?><hv:HCFVersion xmlns:hv="x"/>' },
    { name: 'Contents/content.hpf', content: '<?xml version="1.0"?><opf:package xmlns:opf="x"/>' },
    ...sections.map((s, i) => ({ name: `Contents/section${i}.xml`, content: s })),
    ...extra,
  ]);
}

// ── 가짜 OLE2 · HWP 5.0(.hwp) ────────────────────────────

export const TAG = { paraHeader: 66, paraText: 67, ctrlHeader: 71, listHeader: 72, table: 77, shape: 76 } as const;

export function rec(tag: number, level: number, payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  const big = payload.length >= 0xfff;
  const head = new Uint8Array(big ? 8 : 4);
  const v = new DataView(head.buffer);
  v.setUint32(0, (tag | (level << 10) | ((big ? 0xfff : payload.length) << 20)) >>> 0, true);
  if (big) v.setUint32(4, payload.length, true);
  return concat([head, payload]);
}

export const u32le = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
};
export const fourcc = (s: string) => ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;

/** PARA_TEXT 글자: 보통 글자 + 조종 글자(\u0009 탭 · \u000a 줄바꿈 · 확장 조종은 CTRL 표시) */
export type Piece = string | { ext: number } | { inline: number } | { char: number };
export function paraText(pieces: readonly Piece[]): Uint8Array {
  const w: number[] = [];
  for (const p of pieces) {
    if (typeof p === 'string') for (const ch of p) w.push(...Array.from(ch, (c) => c.charCodeAt(0)));
    else if ('char' in p) w.push(p.char);
    else {
      const code = 'ext' in p ? p.ext : p.inline;
      w.push(code, 0x6c74, 0x2062, 0, 0, 0, 0, code);
    }
  }
  w.push(13);
  const b = new Uint8Array(w.length * 2);
  w.forEach((c, i) => {
    b[i * 2] = c & 0xff;
    b[i * 2 + 1] = c >> 8;
  });
  return b;
}

/** 문단: PARA_HEADER(level) + PARA_TEXT(level+1) + 조종들(level+1 부터). as = 문단 모양 ID · 스타일 ID(표 58) */
export function para(level: number, pieces: readonly Piece[], ctrls: Uint8Array[] = [], as: { shape?: number; style?: number } = {}): Uint8Array {
  const h = new Uint8Array(22);
  new DataView(h.buffer).setUint16(8, as.shape ?? 0, true);
  h[10] = as.style ?? 0;
  return concat([rec(TAG.paraHeader, level, h), rec(TAG.paraText, level + 1, paraText(pieces)), ...ctrls]);
}
export const TBL: Piece = { ext: 11 };

/** 표 조종: CTRL_HEADER 'tbl '(level) → TABLE(level+1) → 칸마다 LIST_HEADER(level+1, 47바이트) + 그 칸 문단(level+1) */
export function table(level: number, rows: number, cols: number, cells: { row: number; col: number; text: string; colSpan?: number; rowSpan?: number; inner?: Uint8Array; shape?: number }[], opts: { short?: boolean; childParas?: boolean; caption?: string } = {}): Uint8Array {
  const tb = new Uint8Array(22);
  new DataView(tb.buffer).setUint16(4, rows, true);
  new DataView(tb.buffer).setUint16(6, cols, true);
  const parts = [rec(TAG.ctrlHeader, level, u32le(fourcc('tbl ')))];
  if (opts.caption) {
    const lh = new Uint8Array(47);
    new DataView(lh.buffer).setInt32(0, 1, true);
    parts.push(rec(TAG.listHeader, level + 1, lh), para(level + 1, [opts.caption]));
  }
  parts.push(rec(TAG.table, level + 1, tb));
  for (const c of cells) {
    const size = opts.short ? 30 : 47;
    const base = opts.short ? 6 : 8;
    const lh = new Uint8Array(size);
    const v = new DataView(lh.buffer);
    if (opts.short) v.setInt16(0, 1, true);
    else v.setInt32(0, 1, true);
    v.setUint16(base, c.col, true);
    v.setUint16(base + 2, c.row, true);
    v.setUint16(base + 4, c.colSpan ?? 1, true);
    v.setUint16(base + 6, c.rowSpan ?? 1, true);
    parts.push(rec(TAG.listHeader, level + 1, lh));
    const pLevel = opts.childParas ? level + 2 : level + 1;
    parts.push(para(pLevel, c.inner ? [c.text, TBL] : [c.text], c.inner ? [c.inner] : [], { shape: c.shape }));
  }
  return concat(parts);
}

/** 글상자 조종: CTRL_HEADER 'gso '(level) → SHAPE_COMPONENT(level+1) → LIST_HEADER(level+2) + 문단(level+2) */
export function textBox(level: number, text: string, shape = 0): Uint8Array {
  const lh = new Uint8Array(33);
  new DataView(lh.buffer).setInt32(0, 1, true);
  return concat([rec(TAG.ctrlHeader, level, u32le(fourcc('gso '))), rec(TAG.shape, level + 1, new Uint8Array(8)), rec(TAG.listHeader, level + 2, lh), para(level + 2, [text], [], { shape })]);
}
export const ctrlOnly = (level: number, id: string) => rec(TAG.ctrlHeader, level, u32le(fourcc(id)));


// ── DocInfo(문단 모양 · 번호 · 글머리표 · 스타일) — 한컴 "한글 문서 파일 형식 5.0" 표 15 · 38 ~ 48 의 자리 ──

const le = (...items: (readonly [size: 1 | 2 | 4, value: number])[]): Uint8Array => concat(items.map(([size, n]) => u32le(n).slice(0, size)));
const wstr = (s: string) => concat([le([2, s.length]), le(...Array.from(s, (c) => [2, c.charCodeAt(0)] as const))]);
/** 문단 머리 정보(표 39). 표의 합계는 8 이지만 항목을 더하면 12 — 둘 다 만든다. attr 의 bit 5 부터는 규격에 뜻이 없다 */
const headInfo = (attr: number, size: 8 | 12) => le([4, attr], [2, 0], [2, 50], ...(size === 12 ? ([[4, 0xffffffff]] as const) : []));

/** 문단 번호(표 38): levels = 1수준부터 [번호 형식, 시작 번호, 속성]. 모자란 수준은 빈 형식 */
export function hwpNumbering(levels: readonly (readonly [format: string, start?: number, attr?: number])[], o: { start?: number; info?: 8 | 12; tail?: 'none' | 'starts' | 'ext' } = {}): Uint8Array {
  const info = o.info ?? 12;
  const seven = Array.from({ length: 7 }, (_, i) => levels[i] ?? ([''] as const));
  const tail = o.tail ?? 'ext';
  return concat([
    ...seven.flatMap(([format, , attr]) => [headInfo(attr ?? 0b01100, info), wstr(format)]),
    le([2, o.start ?? 0]),
    ...(tail === 'none' ? [] : [le(...seven.map(([, start]) => [4, start ?? 1] as const))]),
    ...(tail === 'ext' ? [...[8, 9, 10].flatMap(() => [headInfo(0, info), wstr('')]), le([4, 1], [4, 1], [4, 1])] : []),
  ]);
}
/** 글머리표(표 42) */
export const hwpBullet = (char: string, o: { checked?: string; image?: number; info?: 8 | 12 } = {}) =>
  concat([headInfo(0, o.info ?? 12), le([2, char.charCodeAt(0)], [4, o.image ?? 0], [4, 0], [2, o.checked?.charCodeAt(0) ?? 0])]);

export const HEAD_TYPE = { none: 0, outline: 1, number: 2, bullet: 3 } as const;
/** paras: [머리 종류, 번호 · 글머리표 ID, 수준(0부터)] — 문단 모양 0 은 늘 머리 없는 문단. styles: 스타일 이름 — 스타일 0 은 늘 "바탕글". styleRefs: 스타일마다 [다음 스타일, 문단 모양] */
export function docInfo(o: { numberings?: Uint8Array[]; bullets?: Uint8Array[]; paras?: (readonly [keyof typeof HEAD_TYPE, number, number])[]; styles?: string[]; styleRefs?: (readonly [next: number, shape: number])[]; counts?: boolean } = {}): Uint8Array {
  const paras = [['none', 0, 0] as const, ...(o.paras ?? [])];
  const styles = ['바탕글', ...(o.styles ?? [])];
  const lists: (readonly [tag: number, items: Uint8Array[], index: number])[] = [
    [0x17, o.numberings ?? [], 11],
    [0x18, o.bullets ?? [], 12],
    [0x19, paras.map(([type, ref, level]) => concat([le([4, ((HEAD_TYPE[type] << 23) | (level << 25)) >>> 0]), new Uint8Array(24), le([2, 0], [2, ref]), new Uint8Array(22)])), 13],
    [0x1a, styles.map((name, i) => concat([wstr(name), wstr(''), le([1, 0], [1, o.styleRefs?.[i][0] ?? i], [2, 1042], [2, o.styleRefs?.[i][1] ?? 0], [2, 0])])), 14],
  ];
  const map = new Uint8Array(72);
  for (const [, items, k] of lists) new DataView(map.buffer).setUint32(k * 4, items.length + (o.counts === false ? 1 : 0), true);
  return concat([rec(0x10, 0, new Uint8Array(26)), rec(0x11, 0, map), ...lists.flatMap(([tag, items]) => items.map((x) => rec(tag, 1, x)))]);
}
/** 구역의 첫 문단에 드는 구역 정의(표 129 — 번호 문단 모양 ID) · 글 속 자동 번호(표 142 · 143: 종류 3 그림 · 4 표 · 5 수식) */
export const sectionDef = (level: number, outline: number) => rec(TAG.ctrlHeader, level, le([4, fourcc('secd')], [4, 0], [2, 1134], [2, 0], [2, 0], [4, 8000], [2, outline], [2, 0], [2, 0], [2, 0], [2, 0], [2, 0]));
export const autoNumber = (level: number, kind: number, shape: number, n: number, [before, after] = ['', '']) =>
  rec(TAG.ctrlHeader, level, le([4, fourcc('atno')], [4, kind | (shape << 4)], [2, n], [2, 0], [2, before.charCodeAt(0) || 0], [2, after.charCodeAt(0) || 0]));

/** 실제 한글 파일 꼴: raw deflate + CRC32 + 원래 크기 */
export function hwpDeflate(data: Uint8Array, trailer = true): Uint8Array {
  const d = new Uint8Array(deflateRawSync(data));
  return trailer ? concat([d, u32le(crc32(data)), u32le(data.length)]) : d;
}

export function fileHeader(props: number, version = 0x05000300, signature = 'HWP Document File'): Uint8Array {
  const h = new Uint8Array(256);
  h.set(enc.encode(signature));
  new DataView(h.buffer).setUint32(32, version, true);
  new DataView(h.buffer).setUint32(36, props, true);
  return h;
}

export interface CfbNode {
  name: string;
  data?: Uint8Array;
  kids?: CfbNode[];
}

/** 아주 작은 OLE2(CFB v3, 512바이트 칸, 작은 스트림 64바이트 칸 · 경계 4096) */
export function buildCfb(top: CfbNode[]): Uint8Array {
  const SS = 512;
  const FREE = 0xffffffff;
  const END = 0xfffffffe;
  interface Dir {
    name: string;
    type: number;
    left: number;
    right: number;
    child: number;
    start: number;
    size: number;
    data?: Uint8Array;
  }
  const dirs: Dir[] = [{ name: 'Root Entry', type: 5, left: FREE, right: FREE, child: FREE, start: END, size: 0 }];
  const add = (nodes: CfbNode[]): number => {
    let first = FREE;
    let prev: Dir | null = null;
    for (const n of nodes) {
      const idx = dirs.length;
      const d: Dir = { name: n.name, type: n.kids ? 1 : 2, left: FREE, right: FREE, child: FREE, start: END, size: n.data?.length ?? 0, data: n.data };
      dirs.push(d);
      if (prev) prev.right = idx;
      else first = idx;
      prev = d;
      if (n.kids) d.child = add(n.kids);
    }
    return first;
  };
  dirs[0].child = add(top);

  const mini: Uint8Array[] = [];
  const miniFat: number[] = [];
  const big: { d: Dir; data: Uint8Array }[] = [];
  for (const d of dirs) {
    if (d.type !== 2 || !d.data || d.data.length === 0) continue;
    if (d.data.length < 4096) {
      const n = Math.ceil(d.data.length / 64);
      d.start = miniFat.length;
      for (let i = 0; i < n; i++) miniFat.push(i === n - 1 ? END : miniFat.length + 1);
      const padded = new Uint8Array(n * 64);
      padded.set(d.data);
      mini.push(padded);
    } else big.push({ d, data: d.data });
  }
  const miniStream = concat(mini);
  const dirSecs = Math.ceil((dirs.length * 128) / SS);
  const miniFatSecs = Math.ceil((miniFat.length * 4) / SS);
  const miniSecs = Math.ceil(miniStream.length / SS);
  const bigSecs = big.map((b) => Math.ceil(b.data.length / SS));
  const body = dirSecs + miniFatSecs + miniSecs + bigSecs.reduce((s, n) => s + n, 0);
  let fatSecs = 1;
  while (fatSecs * (SS / 4) < body + fatSecs) fatSecs++;
  const fat: number[] = Array.from({ length: fatSecs * (SS / 4) }, () => FREE);
  for (let i = 0; i < fatSecs; i++) fat[i] = 0xfffffffd;
  let next = fatSecs;
  const chain = (n: number): number => {
    const start = next;
    for (let i = 0; i < n; i++) fat[next + i] = i === n - 1 ? END : next + i + 1;
    next += n;
    return n ? start : END;
  };
  const dirStart = chain(dirSecs);
  const miniFatStart = chain(miniFatSecs);
  dirs[0].start = chain(miniSecs);
  dirs[0].size = miniStream.length;
  const bigStarts = big.map((b, i) => {
    b.d.start = chain(bigSecs[i]);
    return b.d.start;
  });

  const header = new Uint8Array(SS);
  const hv = new DataView(header.buffer);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  hv.setUint16(0x18, 0x3e, true);
  hv.setUint16(0x1a, 3, true);
  hv.setUint16(0x1c, 0xfffe, true);
  hv.setUint16(0x1e, 9, true);
  hv.setUint16(0x20, 6, true);
  hv.setUint32(0x2c, fatSecs, true);
  hv.setUint32(0x30, dirStart, true);
  hv.setUint32(0x38, 4096, true);
  hv.setUint32(0x3c, miniFatSecs ? miniFatStart : END, true);
  hv.setUint32(0x40, miniFatSecs, true);
  hv.setUint32(0x44, END, true);
  for (let i = 0; i < 109; i++) hv.setUint32(0x4c + i * 4, i < fatSecs ? i : FREE, true);

  const sectors = new Uint8Array(next * SS);
  const sv = new DataView(sectors.buffer);
  fat.forEach((x, i) => sv.setUint32(i * 4, x, true));
  const dirBase = dirStart * SS;
  dirs.forEach((d, i) => {
    const o = dirBase + i * 128;
    for (let k = 0; k < d.name.length; k++) sv.setUint16(o + k * 2, d.name.charCodeAt(k), true);
    sv.setUint16(o + 0x40, (d.name.length + 1) * 2, true);
    sectors[o + 0x42] = d.type;
    sectors[o + 0x43] = 1;
    sv.setUint32(o + 0x44, d.left, true);
    sv.setUint32(o + 0x48, d.right, true);
    sv.setUint32(o + 0x4c, d.child, true);
    sv.setUint32(o + 0x74, d.start, true);
    sv.setUint32(o + 0x78, d.size, true);
  });
  miniFat.forEach((x, i) => sv.setUint32(miniFatStart * SS + i * 4, x, true));
  if (miniSecs) sectors.set(miniStream, dirs[0].start * SS);
  big.forEach((b, i) => sectors.set(b.data, bigStarts[i] * SS));
  return concat([header, sectors]);
}

export function hwp(sections: Uint8Array[], opts: { props?: number; trailer?: boolean; header?: Uint8Array; extra?: CfbNode[]; storage?: string; info?: Uint8Array | null } = {}): Uint8Array {
  const info = opts.info === undefined ? docInfo() : opts.info;
  const props = opts.props ?? 1;
  const compressed = (props & 1) === 1;
  return buildCfb([
    { name: 'FileHeader', data: opts.header ?? fileHeader(props) },
    ...(info ? [{ name: 'DocInfo', data: compressed ? hwpDeflate(info, opts.trailer) : info }] : []),
    { name: opts.storage ?? 'BodyText', kids: sections.map((s, i) => ({ name: `Section${i}`, data: compressed ? hwpDeflate(s, opts.trailer) : s })) },
    ...(opts.extra ?? []),
  ]);
}
