/**
 * 한글 파일(.hwpx · .hwp) 글자 · 표 뽑기(hwp-extract.ts) 단위 시험.
 *
 * 시험이 직접 만든 작은 가짜 파일만 쓴다(실제 학원 자료 · 한글 프로그램 파일을 쓰지 않음, 글자는 모두 [가짜]):
 *  - .hwpx: ZIP + Contents/section*.xml(OWPML)
 *  - .hwp: OLE2 복합 문서(512바이트 칸, 작은 스트림 · 큰 스트림) + FileHeader + BodyText/Section* 레코드
 *    (실제 한글 파일처럼 raw deflate 뒤에 CRC32 · 크기 8바이트 꼬리를 붙인 것과 꼬리 없는 것, 압축 안 한 것)
 *
 * 실행: node --test src/lib/admin/__tests__/hwp-extract.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync, crc32 } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { HWP_ERROR_TEXT, HWP_WARNING_TEXT, extractHwp, sniffHwp } from '../hwp-extract.ts';
import { DOC_WARNING_TEXT } from '../doc-extract.ts';
import { maskInput } from '../../ai-guard.ts';
import { toneCheck } from '../../tone.ts';

const enc = new TextEncoder();

// ── 가짜 ZIP(.hwpx) ─────────────────────────────────────

function buildZip(files: readonly { name: string; content: string | Uint8Array; deflate?: boolean }[]): Uint8Array {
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

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

const NS = 'xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section"';
const sec = (inner: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><hs:sec ${NS}>${inner}</hs:sec>`;
const hp = (runs: string) => `<hp:p id="0" paraPrIDRef="0" styleIDRef="0"><hp:run charPrIDRef="0">${runs}</hp:run><hp:linesegarray><hp:lineseg textpos="0"/></hp:linesegarray></hp:p>`;
const t = (s: string) => `<hp:t>${s}</hp:t>`;
const tc = (row: number, col: number, text: string, colSpan = 1, rowSpan = 1) =>
  `<hp:tc name="" header="0"><hp:subList id="" textDirection="HORIZONTAL">${hp(t(text))}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="${colSpan}" rowSpan="${rowSpan}"/><hp:cellSz width="100" height="100"/></hp:tc>`;
const tbl = (rows: number, cols: number, trs: string[]) => `<hp:tbl id="1" rowCnt="${rows}" colCnt="${cols}">${trs.map((x) => `<hp:tr>${x}</hp:tr>`).join('')}</hp:tbl>`;

function hwpx(sections: string[], extra: { name: string; content: string }[] = []): Uint8Array {
  return buildZip([
    { name: 'mimetype', content: 'application/hwp+zip', deflate: false },
    { name: 'version.xml', content: '<?xml version="1.0"?><hv:HCFVersion xmlns:hv="x"/>' },
    { name: 'Contents/content.hpf', content: '<?xml version="1.0"?><opf:package xmlns:opf="x"/>' },
    ...sections.map((s, i) => ({ name: `Contents/section${i}.xml`, content: s })),
    ...extra,
  ]);
}

// ── 가짜 OLE2 · HWP 5.0(.hwp) ────────────────────────────

const TAG = { paraHeader: 66, paraText: 67, ctrlHeader: 71, listHeader: 72, table: 77, shape: 76 } as const;

function rec(tag: number, level: number, payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  const big = payload.length >= 0xfff;
  const head = new Uint8Array(big ? 8 : 4);
  const v = new DataView(head.buffer);
  v.setUint32(0, (tag | (level << 10) | ((big ? 0xfff : payload.length) << 20)) >>> 0, true);
  if (big) v.setUint32(4, payload.length, true);
  return concat([head, payload]);
}

const u32le = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
};
const fourcc = (s: string) => ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;

/** PARA_TEXT 글자: 보통 글자 + 조종 글자(\u0009 탭 · \u000a 줄바꿈 · 확장 조종은 CTRL 표시) */
type Piece = string | { ext: number } | { inline: number } | { char: number };
function paraText(pieces: readonly Piece[]): Uint8Array {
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

/** 문단: PARA_HEADER(level) + PARA_TEXT(level+1) + 조종들(level+1 부터) */
function para(level: number, pieces: readonly Piece[], ctrls: Uint8Array[] = []): Uint8Array {
  return concat([rec(TAG.paraHeader, level, new Uint8Array(22)), rec(TAG.paraText, level + 1, paraText(pieces)), ...ctrls]);
}
const TBL: Piece = { ext: 11 };

/** 표 조종: CTRL_HEADER 'tbl '(level) → TABLE(level+1) → 칸마다 LIST_HEADER(level+1, 47바이트) + 그 칸 문단(level+1) */
function table(level: number, rows: number, cols: number, cells: { row: number; col: number; text: string; colSpan?: number; rowSpan?: number; inner?: Uint8Array }[], opts: { short?: boolean; childParas?: boolean; caption?: string } = {}): Uint8Array {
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
    parts.push(para(pLevel, c.inner ? [c.text, TBL] : [c.text], c.inner ? [c.inner] : []));
  }
  return concat(parts);
}

/** 글상자 조종: CTRL_HEADER 'gso '(level) → SHAPE_COMPONENT(level+1) → LIST_HEADER(level+2) + 문단(level+2) */
function textBox(level: number, text: string): Uint8Array {
  const lh = new Uint8Array(33);
  new DataView(lh.buffer).setInt32(0, 1, true);
  return concat([rec(TAG.ctrlHeader, level, u32le(fourcc('gso '))), rec(TAG.shape, level + 1, new Uint8Array(8)), rec(TAG.listHeader, level + 2, lh), para(level + 2, [text])]);
}
const ctrlOnly = (level: number, id: string) => rec(TAG.ctrlHeader, level, u32le(fourcc(id)));

/** 실제 한글 파일 꼴: raw deflate + CRC32 + 원래 크기 */
function hwpDeflate(data: Uint8Array, trailer = true): Uint8Array {
  const d = new Uint8Array(deflateRawSync(data));
  return trailer ? concat([d, u32le(crc32(data)), u32le(data.length)]) : d;
}

function fileHeader(props: number, version = 0x05000300, signature = 'HWP Document File'): Uint8Array {
  const h = new Uint8Array(256);
  h.set(enc.encode(signature));
  new DataView(h.buffer).setUint32(32, version, true);
  new DataView(h.buffer).setUint32(36, props, true);
  return h;
}

interface CfbNode {
  name: string;
  data?: Uint8Array;
  kids?: CfbNode[];
}

/** 아주 작은 OLE2(CFB v3, 512바이트 칸, 작은 스트림 64바이트 칸 · 경계 4096) */
function buildCfb(top: CfbNode[]): Uint8Array {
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

function hwp(sections: Uint8Array[], opts: { props?: number; trailer?: boolean; header?: Uint8Array; extra?: CfbNode[]; storage?: string } = {}): Uint8Array {
  const props = opts.props ?? 1;
  const compressed = (props & 1) === 1;
  return buildCfb([
    { name: 'FileHeader', data: opts.header ?? fileHeader(props) },
    { name: 'DocInfo', data: compressed ? hwpDeflate(new Uint8Array(4), opts.trailer) : new Uint8Array(4) },
    { name: opts.storage ?? 'BodyText', kids: sections.map((s, i) => ({ name: `Section${i}`, data: compressed ? hwpDeflate(s, opts.trailer) : s })) },
    ...(opts.extra ?? []),
  ]);
}

// ── .hwpx ─────────────────────────────────────────────

test('.hwpx: 문단 · 탭 · 줄바꿈 · 엔티티 · 병합 칸 표 · 칸 안 표 · 글상자를 차례대로 뽑는다', async () => {
  const merged = tbl(3, 3, [
    tc(0, 0, '[가짜] 반', 1, 1) + tc(0, 1, '[가짜] 시간', 2, 1),
    tc(1, 0, '[가짜] 수학 A', 1, 2) + tc(1, 1, '월') + tc(1, 2, '16:00'),
    tc(2, 1, '수') + tc(2, 2, '17:00'),
  ]);
  const nested = tbl(1, 2, [
    tc(0, 0, '[가짜] 바깥') +
      `<hp:tc><hp:subList>${hp(tbl(1, 2, [tc(0, 0, '[가짜] 안1') + tc(0, 1, '[가짜] 안2')]))}</hp:subList><hp:cellAddr colAddr="1" rowAddr="0"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>`,
  ]);
  const box = `<hp:rect id="9"><hp:drawText><hp:subList>${hp(t('[가짜] 글상자 안내'))}</hp:subList></hp:drawText></hp:rect>`;
  const xml = sec(
    hp('<hp:secPr id=""/><hp:ctrl><hp:colPr id="" type="NEWSPAPER"/></hp:ctrl>' + t('[가짜] 겨울 특강 안내')) +
      hp(t('첫째<hp:tab width="400"/>둘째<hp:lineBreak/>셋째 &amp; &lt;넷째&gt;')) +
      hp(t('[가짜] 표 앞 글') + merged + t('[가짜] 표 뒤 글')) +
      hp(nested) +
      hp(box),
  );
  const r = await extractHwp(hwpx([xml]));
  assert.equal(r.ok, true, JSON.stringify(r));
  if (!r.ok) return;
  assert.equal(r.format, 'hwpx');
  assert.deepEqual(r.blocks, [
    { type: 'paragraph', text: '[가짜] 겨울 특강 안내' },
    { type: 'paragraph', text: '첫째 둘째\n셋째 & <넷째>' },
    { type: 'paragraph', text: '[가짜] 표 앞 글' },
    {
      type: 'table',
      rows: [
        ['[가짜] 반', '[가짜] 시간', ''],
        ['[가짜] 수학 A', '월', '16:00'],
        ['', '수', '17:00'],
      ],
    },
    { type: 'paragraph', text: '[가짜] 표 뒤 글' },
    { type: 'table', rows: [['[가짜] 바깥', '[가짜] 안1 / [가짜] 안2']] },
    { type: 'paragraph', text: '[가짜] 글상자 안내' },
  ]);
  assert.deepEqual(r.stats, { charCount: r.text.length, paragraphCount: 5, headingCount: 0, tableCount: 2, truncated: false });
  assert.match(r.text, /\| \[가짜\] 반 \| \[가짜\] 시간 \|  \|\n\| --- \| --- \| --- \|/);
  assert.deepEqual(r.warnings, []);
});

test('.hwpx: 구역은 번호 차례(section2 → section10), 머리글 · 각주 · 그림이 있으면 알린다', async () => {
  const s = (txt: string) => sec(hp(t(txt)));
  const zip = buildZip([
    { name: 'mimetype', content: 'application/hwp+zip', deflate: false },
    { name: 'Contents/section10.xml', content: s('[가짜] 열한째') },
    { name: 'Contents/section2.xml', content: s('[가짜] 셋째') },
    { name: 'Contents/section0.xml', content: sec(hp('<hp:ctrl><hp:header id="1"><hp:subList>' + hp(t('[가짜] 머리글 기관')) + '</hp:subList></hp:header></hp:ctrl>' + t('[가짜] 첫째') + '<hp:ctrl><hp:footNote><hp:subList>' + hp(t('[가짜] 각주')) + '</hp:subList></hp:footNote></hp:ctrl>')) },
    { name: 'BinData/image1.png', content: '[가짜]' },
  ]);
  const r = await extractHwp(zip);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(
    r.blocks.map((b) => (b.type === 'paragraph' ? b.text : '')),
    ['[가짜] 첫째', '[가짜] 셋째', '[가짜] 열한째'],
  );
  assert.ok(!r.text.includes('머리글 기관'));
  assert.ok(!r.text.includes('각주'));
  assert.deepEqual(r.warnings, [HWP_WARNING_TEXT.headerFooterExcluded, HWP_WARNING_TEXT.notesExcluded, HWP_WARNING_TEXT.mediaExcluded]);
});

test('.hwpx: 12,000자를 넘는 긴 문서는 앞부분만 · 잘림 표시와 안내', async () => {
  const line = '[가짜] 긴 문서 문단입니다. '.repeat(20);
  const xml = sec(Array.from({ length: 60 }, () => hp(t(line))).join(''));
  const r = await extractHwp(hwpx([xml]));
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.stats.truncated, true);
  assert.ok(r.stats.charCount > 12_000);
  assert.ok(r.text.length <= 12_000);
  assert.deepEqual(r.warnings, [DOC_WARNING_TEXT.truncated(12_000, r.stats.charCount)]);
});

test('.hwpx: 암호 · 빈 문서 · 한글 아닌 ZIP · 워드 · 손상', async () => {
  const enc1 = await extractHwp(hwpx([sec(hp(t('[가짜]')))], [{ name: 'META-INF/manifest.xml', content: '<odf:manifest><odf:file-entry><odf:encryption-data/></odf:file-entry></odf:manifest>' }]));
  assert.deepEqual(enc1, { ok: false, code: 'encrypted', message: HWP_ERROR_TEXT.encrypted });
  const empty = await extractHwp(hwpx([sec(hp(t('   ')) + hp(''))]));
  assert.equal(!empty.ok && empty.code, 'empty_document');
  const other = await extractHwp(buildZip([{ name: 'readme.txt', content: '[가짜]' }]));
  assert.equal(!other.ok && other.code, 'not_hwp');
  const docx = await extractHwp(buildZip([{ name: 'word/document.xml', content: '<w:document/>' }]));
  assert.equal(!docx.ok && docx.code, 'not_hwp');
  const good = hwpx([sec(hp(t('[가짜] 손상 시험')))]);
  const cut = await extractHwp(good.subarray(0, good.length - 30));
  assert.equal(!cut.ok && cut.code, 'corrupt');
  const badXml = await extractHwp(hwpx(['<hs:sec><hp:p / a>']));
  assert.equal(!badXml.ok && badXml.code, 'corrupt');
});

// ── .hwp ──────────────────────────────────────────────

const SAMPLE = () =>
  concat([
    para(0, ['[가짜] 겨울 특강 안내', { inline: 9 }, '둘째 칸', { char: 10 }, '다음 줄', { char: 30 }, '끝', { char: 24 }]),
    para(0, ['[가짜] 일정표', TBL, '[가짜] 표 뒤 글'], [
      table(
        1,
        3,
        3,
        [
          { row: 0, col: 0, text: '[가짜] 반' },
          { row: 0, col: 1, text: '[가짜] 시간', colSpan: 2 },
          { row: 1, col: 0, text: '[가짜] 수학 A', rowSpan: 2 },
          { row: 1, col: 1, text: '월' },
          { row: 1, col: 2, text: '16:00' },
          { row: 2, col: 1, text: '수' },
          { row: 2, col: 2, text: '17:00' },
        ],
        { caption: '[가짜] 표 제목' },
      ),
    ]),
    para(0, [{ ext: 16 }, { ext: 3 }, '[가짜] 링크 글', { inline: 4 }, { ext: 17 }], [ctrlOnly(1, 'head'), ctrlOnly(1, '%hlk'), ctrlOnly(1, 'fn  ')]),
    para(0, [{ ext: 11 }], [textBox(1, '[가짜] 글상자 안내')]),
    para(0, [{ ext: 11 }], [
      table(1, 1, 2, [
        { row: 0, col: 0, text: '[가짜] 바깥', inner: undefined },
        { row: 0, col: 1, text: '', inner: table(3, 1, 2, [{ row: 0, col: 0, text: '[가짜] 안1' }, { row: 0, col: 1, text: '[가짜] 안2' }]) },
      ]),
    ]),
  ]);

const SAMPLE_BLOCKS = [
  { type: 'paragraph', text: '[가짜] 겨울 특강 안내 둘째 칸\n다음 줄 끝-' },
  { type: 'paragraph', text: '[가짜] 일정표' },
  { type: 'paragraph', text: '[가짜] 표 제목' },
  {
    type: 'table',
    rows: [
      ['[가짜] 반', '[가짜] 시간', ''],
      ['[가짜] 수학 A', '월', '16:00'],
      ['', '수', '17:00'],
    ],
  },
  { type: 'paragraph', text: '[가짜] 표 뒤 글' },
  { type: 'paragraph', text: '[가짜] 링크 글' },
  { type: 'paragraph', text: '[가짜] 글상자 안내' },
  { type: 'table', rows: [['[가짜] 바깥', '[가짜] 안1 / [가짜] 안2']] },
];

test('.hwp: 실제 한글 파일 꼴(raw deflate + CRC · 크기 꼬리) — 문단 · 조종 글자 · 병합 칸 표 · 캡션 · 칸 안 표 · 글상자', async () => {
  const file = hwp([SAMPLE()], { extra: [{ name: 'BinData', kids: [{ name: 'BIN0001.png', data: enc.encode('[가짜]') }] }] });
  assert.equal(sniffHwp(file), 'hwp');
  const r = await extractHwp(file);
  assert.equal(r.ok, true, JSON.stringify(r));
  if (!r.ok) return;
  assert.equal(r.format, 'hwp');
  assert.deepEqual(r.blocks, SAMPLE_BLOCKS);
  assert.equal(r.stats.tableCount, 2);
  assert.equal(r.stats.paragraphCount, 6);
  assert.deepEqual(r.warnings, [HWP_WARNING_TEXT.headerFooterExcluded, HWP_WARNING_TEXT.notesExcluded, HWP_WARNING_TEXT.mediaExcluded]);
  assert.doesNotMatch(r.text, /[\u0000-\u0008\u000b-\u001f\uFFFD]/);
});

test('.hwp: 꼬리 없는 raw deflate · 압축 안 한 본문 · 여러 구역 · 짧은 목록 헤더(30바이트) · 칸 문단이 자식인 꼴도 같다', async () => {
  for (const file of [hwp([SAMPLE()], { trailer: false }), hwp([SAMPLE()], { props: 0 })]) {
    const r = await extractHwp(file);
    assert.equal(r.ok, true, JSON.stringify(r));
    if (r.ok) assert.deepEqual(r.blocks, SAMPLE_BLOCKS);
  }
  const two = await extractHwp(hwp([para(0, ['[가짜] 첫 구역']), para(0, ['[가짜] 둘째 구역'])]));
  assert.deepEqual(two.ok && two.blocks, [
    { type: 'paragraph', text: '[가짜] 첫 구역' },
    { type: 'paragraph', text: '[가짜] 둘째 구역' },
  ]);
  for (const o of [{ short: true }, { childParas: true }]) {
    const s = para(0, [TBL], [table(1, 2, 2, [
      { row: 0, col: 0, text: '[가짜] 가' },
      { row: 0, col: 1, text: '[가짜] 나' },
      { row: 1, col: 1, text: '[가짜] 라' },
    ], o)]);
    const r = await extractHwp(hwp([s]));
    assert.deepEqual(r.ok && r.blocks, [{ type: 'table', rows: [['[가짜] 가', '[가짜] 나'], ['', '[가짜] 라']] }], JSON.stringify(o));
  }
});

test('.hwp: 큰 본문(4096바이트 넘는 스트림) · 12,000자 넘는 문서는 잘림 표시', async () => {
  const body = concat(Array.from({ length: 120 }, (_, i) => para(0, [`[가짜] ${i + 1}번째 문단입니다. `.repeat(8)])));
  assert.ok(body.length > 4096);
  const r = await extractHwp(hwp([body], { props: 0 }));
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.stats.truncated, true);
  assert.ok(r.text.length <= 12_000);
  assert.ok(r.text.startsWith('[가짜] 1번째 문단입니다.'));
});

test('.hwp: 암호 · DRM · 배포용 · 옛 형식 · 한글 아닌 OLE2 · 손상 · 빈 문서는 쉬운 말로 알린다', async () => {
  const code = async (b: Uint8Array) => {
    const r = await extractHwp(b);
    return r.ok ? 'ok' : r.code;
  };
  assert.equal(await code(hwp([SAMPLE()], { props: 1 | 2 })), 'encrypted');
  assert.equal(await code(hwp([SAMPLE()], { props: 1 | 16 })), 'encrypted');
  assert.equal(await code(hwp([SAMPLE()], { props: 1 | 4 })), 'distribution');
  assert.equal(await code(hwp([SAMPLE()], { storage: 'ViewText' })), 'distribution');
  assert.equal(await code(hwp([SAMPLE()], { header: fileHeader(1, 0x03000000) })), 'old_hwp');
  assert.equal(await code(concat([enc.encode('HWP Document File V3.00 \x1a\x01\x02\x03\x04\x05'), new Uint8Array(200)])), 'old_hwp');
  assert.equal(await code(hwp([SAMPLE()], { header: fileHeader(1, 0x05000300, 'Not a Hangul File') })), 'not_hwp');
  assert.equal(await code(buildCfb([{ name: 'WordDocument', data: enc.encode('[가짜]') }])), 'not_hwp');
  // 손상: 잘린 OLE2 · 깨진 압축 · 레코드 크기가 본문을 넘음
  const good = hwp([SAMPLE()]);
  assert.equal(await code(good.subarray(0, 600)), 'corrupt');
  const brokenDeflate = buildCfb([
    { name: 'FileHeader', data: fileHeader(1) },
    { name: 'BodyText', kids: [{ name: 'Section0', data: enc.encode('[가짜] 압축 아님 '.repeat(4)) }] },
  ]);
  assert.equal(await code(brokenDeflate), 'corrupt');
  assert.equal(await code(hwp([concat([para(0, ['[가짜]']), u32le((TAG.paraText | (1 << 10) | (500 << 20)) >>> 0)])], { props: 0 })), 'corrupt');
  assert.equal(await code(hwp([para(0, [' ']), para(0, [])])), 'empty_document');
  assert.equal(await code(new Uint8Array(0)), 'empty_file');
  assert.equal(await code(new Uint8Array(10 * 1024 * 1024 + 1)), 'file_too_large');
  assert.equal(await code(enc.encode('%PDF-1.7 [가짜]')), 'not_hwp');
});

test('글자 가리기 연결: 한글 파일에서 뽑은 글자의 전화번호 · 이메일이 가려진다', async () => {
  const r = await extractHwp(hwp([para(0, ['[가짜] 문의 010-1234-5678, fake@example.com'])]));
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const m = maskInput(r.text);
  assert.ok(!m.text.includes('010-1234-5678'));
  assert.ok(!m.text.includes('fake@example.com'));
});

test('못 읽음 · 경고 문구는 말투 기준(toneCheck) 걸림 0, 읽지 못한 안내는 PDF 저장을 알려 준다', () => {
  for (const msg of [...Object.values(HWP_ERROR_TEXT), ...Object.values(HWP_WARNING_TEXT)]) {
    assert.deepEqual(toneCheck({ title: '', summary: '', body: msg }).hits, [], msg);
  }
  for (const code of ['not_hwp', 'old_hwp', 'encrypted', 'distribution', 'corrupt', 'too_large', 'unsupported_browser'] as const) {
    assert.match(HWP_ERROR_TEXT[code], /PDF로 저장/, code);
  }
});

test('순수성: hwp-extract.ts 에 브라우저 전역 · node: import · 외부 라이브러리가 없다', () => {
  const src = readFileSync(new URL('../hwp-extract.ts', import.meta.url), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(code, /\bfrom\s+['"]node:/);
  assert.doesNotMatch(code, /\bwindow\b|\blocalStorage\b|\bfetch\s*\(|\bsupabase\b/i);
  const imports = [...code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.deepEqual(imports, ['./doc-extract.ts']);
});
