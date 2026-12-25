/**
 * 브라우저 .docx 구조 뽑기 순수 모듈(입력 쉽게 W-G, 계획서 0-6 · 1-5 · 1-10 · 1-12).
 *
 * 외부 라이브러리 없이 순수 JS/TS로 .docx(ZIP + OOXML)를 열어 제목 단계 · 문단 · 목록 · 표를 구조화해 뽑고,
 * AI / 확인 화면에 넘길 짧은 구조화 텍스트(Markdown 유사 표기)와 메타 정보(stats · warnings)를 돌려준다.
 *
 * 지키는 것
 *  1. 순수성: window · fetch · localStorage · supabase · Node 전용 모듈(node:*)에 기대지 않는다.
 *     Deflate 해제는 기능 감지(`typeof DecompressionStream === 'function'`)로만 참조하며,
 *     옵션 `inflateRaw` 주입도 지원한다.
 *  2. 본문만 추출: `word/header*.xml` · `word/footer*.xml` · `word/media/*` 는 읽지 않는다(머리글 로고 · 기관명 혼입 차단).
 *  3. 안전 제한(ZIP Bomb · 대용량 · XXE 방어):
 *     - 파일 크기 상한 10MB, 압축 해제 XML 상한 20MB(스트리밍 누적 차단), ZIP 엔트리 상한 2,000개.
 *     - XML 외부 엔티티(DOCTYPE / ENTITY) 해석 없음. 중첩 깊이 상한 512.
 *  4. 지어내기 0: 문서에 없는 글자는 만들지 않는다. 긴 문서는 상한에서 자르고 `truncated: true` 와 안내를 남긴다.
 *
 * 시험: node --test src/lib/admin/__tests__/doc-extract.test.ts
 */

import { numberText } from './hwpx-numbering.ts';

// ── 상수 ─────────────────────────────────────────────

export const DOC_LIMITS = {
  /** 입력 파일 크기 상한(10MB, 계획서 1-5) */
  maxFileBytes: 10 * 1024 * 1024,
  /** 압축 해제 XML 크기 상한(20MB, ZIP Bomb 방어) */
  maxXmlBytes: 20 * 1024 * 1024,
  /** ZIP 엔트리 수 상한 */
  maxEntries: 2000,
  /** 직렬화 텍스트 기본 글자 수 상한(UTF-16) */
  maxOutputChars: 12_000,
  /** XML 중첩 깊이 상한 */
  maxXmlDepth: 512,
} as const;

export type DocExtractErrorCode =
  | 'empty_file'
  | 'file_too_large'
  | 'unsupported_ole2'
  | 'unsupported_pdf'
  | 'unsupported_hwp'
  | 'not_docx'
  | 'corrupt_zip'
  | 'too_many_entries'
  | 'xml_too_large'
  | 'unsupported_method'
  | 'unsupported_browser'
  | 'empty_document';

/** 실패 코드별 쉬운 한국어 안내(합니다체 · ~해 주세요) */
export const DOC_ERROR_TEXT: Readonly<Record<DocExtractErrorCode, string>> = {
  empty_file: '파일이 비어 있습니다. 내용을 확인한 뒤 다시 올려 주세요.',
  file_too_large: '파일 크기가 10MB를 넘습니다. 파일 크기를 줄이거나 PDF로 저장해 올려 주세요.',
  unsupported_ole2:
    '암호화된 워드 파일이거나 옛 워드(.doc) · 한글(.hwp) 파일입니다. 암호를 풀고 .docx로 저장하거나 PDF로 저장해 올려 주세요.',
  unsupported_pdf: 'PDF 파일입니다. 워드(.docx) 파일을 올려 주세요.',
  unsupported_hwp: '한글(.hwpx) 파일입니다. [파일] → [PDF로 저장]한 뒤 올려 주세요.',
  not_docx: '워드(.docx) 파일이 아닙니다. .docx 형식인지 확인해 주세요.',
  corrupt_zip: '파일이 손상되어 읽을 수 없습니다. 워드에서 다시 저장한 뒤 올려 주세요.',
  too_many_entries: '파일 안 항목이 너무 많아 열 수 없습니다.',
  xml_too_large: '문서 안 본문 용량이 너무 커서 열 수 없습니다.',
  unsupported_method: '지원하지 않는 압축 방식의 파일입니다. 워드에서 다시 저장해 올려 주세요.',
  unsupported_browser:
    '이 브라우저에서는 압축된 .docx 파일을 열 수 없습니다. 최신 브라우저를 사용하거나 PDF로 저장해 올려 주세요.',
  empty_document: '문서에서 읽을 수 있는 글자나 표를 찾지 못했습니다. 이미지만 들어 있는 문서인지 확인해 주세요.',
};

export const DOC_WARNING_TEXT = {
  headerFooterExcluded: '머리글과 바닥글 내용은 제외했습니다.',
  mediaExcluded: '문서 안 이미지는 제외했습니다.',
  truncated: (limit: number, total: number) =>
    `문서가 길어 앞부분 ${limit.toLocaleString('ko-KR')}자까지만 읽었습니다(전체 ${total.toLocaleString('ko-KR')}자).`,
} as const;

// ── 반환 모양 ─────────────────────────────────────────

export type DocHeadingLevel = 1 | 2 | 3;

export type DocBlock =
  | { type: 'heading'; level: DocHeadingLevel; text: string }
  | { type: 'paragraph'; text: string }
  /** mark: 되살린 번호 · 글머리표 글자(한글 .hwpx — hwpx-numbering.ts). 없으면 "1." · "-" 로 적는다 */
  | { type: 'list_item'; text: string; level: number; ordered: boolean; mark?: string }
  | { type: 'table'; rows: string[][] };

export interface DocExtractStats {
  /** 추출된 전체 구조화 텍스트 글자 수(잘리기 전 기준, UTF-16) */
  charCount: number;
  /** 일반 문단 및 목록 항목 블록 수 */
  paragraphCount: number;
  /** 제목 블록 수 */
  headingCount: number;
  /** 표 블록 수 */
  tableCount: number;
  /** 상한 초과로 뒷부분이 잘렸는지 여부 */
  truncated: boolean;
}

export type DocExtractResult =
  | {
      ok: true;
      blocks: DocBlock[];
      stats: DocExtractStats;
      text: string;
      warnings: string[];
    }
  | {
      ok: false;
      code: DocExtractErrorCode;
      message: string;
    };

export interface DocExtractOptions {
  /** 입력 파일 크기 상한(바이트). 기본 10MB */
  maxFileBytes?: number;
  /** 압축 해제 XML 상한(바이트). 기본 20MB */
  maxXmlBytes?: number;
  /** ZIP 엔트리 수 상한. 기본 2,000 */
  maxEntries?: number;
  /** 출력 텍스트 글자 수 상한(UTF-16). 기본 12,000 */
  maxOutputChars?: number;
  /**
   * raw Deflate(method 8) 해제 함수 주입(선택).
   * 지정하지 않으면 브라우저 표준 `DecompressionStream('deflate-raw')`를 사용한다.
   */
  inflateRaw?: (compressed: Uint8Array, maxBytes: number) => Promise<Uint8Array>;
}

// ── 내부 오류 헬퍼 ────────────────────────────────────

/** 내부 실패(공용: hwp-extract.ts 도 같은 ZIP · XML 읽기에서 받는다) */
export class DocFail extends Error {
  readonly code: DocExtractErrorCode;
  constructor(code: DocExtractErrorCode) {
    super(DOC_ERROR_TEXT[code]);
    this.code = code;
  }
}

function fail(code: DocExtractErrorCode): DocExtractResult {
  return { ok: false, code, message: DOC_ERROR_TEXT[code] };
}

// ── 시그니처 판별 ─────────────────────────────────────

export function hasPrefix(bytes: Uint8Array, sig: readonly number[]): boolean {
  if (bytes.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (bytes[i] !== sig[i]) return false;
  return true;
}

/** OLE2 복합 문서(암호화 docx · 구형 .doc · 구형 .hwp) */
export const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0] as const;
/** PDF */
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-

// ── ZIP 파싱 ──────────────────────────────────────────

export interface ZipEntry {
  name: string;
  lowerName: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;
const MAX_EOCD_SEARCH = 22 + 0xffff;

function findEocd(bytes: Uint8Array, view: DataView): number {
  const minPos = Math.max(0, bytes.length - MAX_EOCD_SEARCH);
  for (let pos = bytes.length - 22; pos >= minPos; pos--) {
    if (view.getUint32(pos, true) !== EOCD_SIG) continue;
    const commentLen = view.getUint16(pos + 20, true);
    if (pos + 22 + commentLen === bytes.length) return pos;
  }
  return -1;
}

export function parseZipEntries(bytes: Uint8Array, maxEntries: number): ZipEntry[] {
  if (bytes.length < 22) throw new DocFail('not_docx');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdPos = findEocd(bytes, view);
  if (eocdPos < 0) {
    // ZIP 시그니처(PK)로 시작하는데 EOCD가 없으면 손상된 ZIP
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new DocFail('corrupt_zip');
    throw new DocFail('not_docx');
  }

  const diskNum = view.getUint16(eocdPos + 4, true);
  const cdDisk = view.getUint16(eocdPos + 6, true);
  const entriesOnDisk = view.getUint16(eocdPos + 8, true);
  const totalEntries = view.getUint16(eocdPos + 10, true);
  const cdSize = view.getUint32(eocdPos + 12, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);

  if (
    diskNum !== 0 ||
    cdDisk !== 0 ||
    entriesOnDisk !== totalEntries ||
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new DocFail('corrupt_zip');
  }
  if (totalEntries > maxEntries) throw new DocFail('too_many_entries');
  if (cdOffset + cdSize > eocdPos) throw new DocFail('corrupt_zip');

  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > cdEnd) throw new DocFail('corrupt_zip');
    if (view.getUint32(cursor, true) !== CD_SIG) throw new DocFail('corrupt_zip');

    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const headerEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (headerEnd > cdEnd) throw new DocFail('corrupt_zip');

    const rawName = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    const name = rawName.replace(/\\/g, '/').replace(/^\/+/, '');
    entries.push({
      name,
      lowerName: name.toLowerCase(),
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    cursor = headerEnd;
  }

  return entries;
}

/** 압축 풀기(기본 raw deflate). format 'gzip' 은 hwp-extract.ts 가 한글 본문(raw deflate + CRC32 · 크기 꼬리)을 감싸 풀 때 쓴다 */
export async function inflateWithStream(compressed: Uint8Array, maxBytes: number, format: 'deflate-raw' | 'gzip' = 'deflate-raw'): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new DocFail('unsupported_browser');
  }

  let ds: DecompressionStream;
  try {
    ds = new DecompressionStream(format);
  } catch {
    throw new DocFail('unsupported_browser');
  }

  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  // 쓰기 측 오류는 읽기 측과 함께 처리(미처리 rejection 방지)
  const writePromise = (async () => {
    try {
      const copy = new Uint8Array(compressed.byteLength);
      copy.set(compressed);
      await writer.write(copy);
      await writer.close();
    } catch {
      // reader 측에서 실패를 감지해 처리한다
    }
  })();

  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new DocFail('xml_too_large');
      }
      chunks.push(value);
    }
  } catch (err) {
    await reader.cancel().catch(() => {});
    if (err instanceof DocFail) throw err;
    throw new DocFail('corrupt_zip');
  } finally {
    await writePromise;
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function readZipEntry(
  bytes: Uint8Array,
  entry: ZipEntry,
  maxBytes: number,
  inflateRaw?: (compressed: Uint8Array, maxBytes: number) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const off = entry.localHeaderOffset;
  if (off + 30 > bytes.length) throw new DocFail('corrupt_zip');
  if (view.getUint32(off, true) !== LFH_SIG) throw new DocFail('corrupt_zip');

  const localNameLen = view.getUint16(off + 26, true);
  const localExtraLen = view.getUint16(off + 28, true);
  const dataStart = off + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > bytes.length) throw new DocFail('corrupt_zip');

  // 헤더에 선언된 해제 크기가 상한 초과면 즉시 차단
  if (entry.uncompressedSize > maxBytes) throw new DocFail('xml_too_large');

  const payload = bytes.subarray(dataStart, dataEnd);

  if (entry.method === 0) {
    if (payload.byteLength > maxBytes) throw new DocFail('xml_too_large');
    return payload;
  }
  if (entry.method === 8) {
    if (inflateRaw) {
      let inflated: Uint8Array;
      try {
        inflated = await inflateRaw(payload, maxBytes);
      } catch (err) {
        if (err instanceof DocFail) throw err;
        throw new DocFail('corrupt_zip');
      }
      if (inflated.byteLength > maxBytes) throw new DocFail('xml_too_large');
      return inflated;
    }
    return inflateWithStream(payload, maxBytes);
  }
  throw new DocFail('unsupported_method');
}

// ── 순수 XML 파서 (XXE 없음) ──────────────────────────

export interface XmlNode {
  name: string;
  local: string;
  attrs: Record<string, string>;
  children: (XmlNode | string)[];
}

function localNameOf(tagName: string): string {
  const idx = tagName.indexOf(':');
  return idx >= 0 ? tagName.slice(idx + 1) : tagName;
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** XML 엔티티 디코딩(기본 5종 + 10진/16진 숫자 참조). 외부 엔티티는 해석하지 않는다. */
export function decodeXmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, (full, body: string) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(isHex ? body.slice(2) : body.slice(1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return full;
      // 서로게이트 영역 제외
      if (code >= 0xd800 && code <= 0xdfff) return full;
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body] ?? full;
  });
}

export function parseXml(xml: string, maxDepth: number): XmlNode | null {
  const len = xml.length;
  let i = 0;
  // UTF-8 BOM 제거
  if (len > 0 && xml.charCodeAt(0) === 0xfeff) i = 1;

  const root: XmlNode = { name: '#root', local: '#root', attrs: {}, children: [] };
  const stack: XmlNode[] = [root];

  while (i < len) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) {
      const tail = xml.slice(i);
      if (tail) stack[stack.length - 1].children.push(decodeXmlEntities(tail));
      break;
    }

    if (lt > i) {
      const text = xml.slice(i, lt);
      if (text) stack[stack.length - 1].children.push(decodeXmlEntities(text));
    }

    // 주석 <!-- ... -->
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end < 0) break;
      stack[stack.length - 1].children.push(xml.slice(lt + 9, end));
      i = end + 3;
      continue;
    }

    // 처리 지시 <? ... ?>
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      if (end < 0) break;
      i = end + 2;
      continue;
    }

    // DOCTYPE / ENTITY 선언 건너뛰기(외부 엔티티 해석 안 함)
    if (xml.startsWith('<!', lt)) {
      let pos = lt + 2;
      let bracketDepth = 0;
      let quote = '';
      while (pos < len) {
        const ch = xml[pos];
        if (quote) {
          if (ch === quote) quote = '';
        } else if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === '[') {
          bracketDepth++;
        } else if (ch === ']' && bracketDepth > 0) {
          bracketDepth--;
        } else if (ch === '>' && bracketDepth === 0) {
          pos++;
          break;
        }
        pos++;
      }
      i = pos;
      continue;
    }

    // 닫는 태그 </name>
    if (xml.startsWith('</', lt)) {
      const gt = xml.indexOf('>', lt + 2);
      if (gt < 0) break;
      const closeName = xml.slice(lt + 2, gt).trim();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].name === closeName || stack[s].local === localNameOf(closeName)) {
          stack.length = s;
          break;
        }
      }
      i = gt + 1;
      continue;
    }

    // 여는 태그 <name attr="val" ...> 또는 <name ... />
    let pos = lt + 1;
    while (pos < len && !/[\s/>]/.test(xml[pos])) pos++;
    const tagName = xml.slice(lt + 1, pos);
    if (!tagName) {
      i = lt + 1;
      continue;
    }

    const attrs: Record<string, string> = {};
    let selfClosing = false;

    while (pos < len) {
      const iterStart = pos;
      while (pos < len && /\s/.test(xml[pos])) pos++;
      if (pos >= len) break;
      if (xml[pos] === '/' && xml[pos + 1] === '>') {
        selfClosing = true;
        pos += 2;
        break;
      }
      if (xml[pos] === '>') {
        pos++;
        break;
      }

      const attrStart = pos;
      while (pos < len && !/[\s=/>]/.test(xml[pos])) pos++;
      const attrName = xml.slice(attrStart, pos);
      // 속성 이름이 비면(예: `<w:p / a>` 의 홀로 선 '/', `<w:p =x>`) 손상 태그로 보고 즉시 멈춘다(무한 루프 방지).
      if (!attrName) throw new DocFail('corrupt_zip');
      while (pos < len && /\s/.test(xml[pos])) pos++;

      let attrVal = '';
      if (xml[pos] === '=') {
        pos++;
        while (pos < len && /\s/.test(xml[pos])) pos++;
        const q = xml[pos];
        if (q === '"' || q === "'") {
          pos++;
          const valStart = pos;
          const valEnd = xml.indexOf(q, pos);
          if (valEnd < 0) {
            pos = len;
            break;
          }
          attrVal = decodeXmlEntities(xml.slice(valStart, valEnd));
          pos = valEnd + 1;
        } else {
          const valStart = pos;
          while (pos < len && !/[\s/>]/.test(xml[pos])) pos++;
          attrVal = decodeXmlEntities(xml.slice(valStart, pos));
        }
      }

      attrs[attrName] = attrVal;
      const localAttr = localNameOf(attrName);
      if (!(localAttr in attrs)) attrs[localAttr] = attrVal;

      // 방어 가드: 한 바퀴 동안 위치가 전혀 나아가지 않으면 손상 XML 로 보고 멈춘다.
      if (pos <= iterStart) throw new DocFail('corrupt_zip');
    }
    // 바깥 루프 방어 가드: 여는 태그를 읽은 뒤 위치가 반드시 앞으로 나아가야 한다.
    if (pos <= lt) throw new DocFail('corrupt_zip');

    const node: XmlNode = { name: tagName, local: localNameOf(tagName), attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) {
      if (stack.length >= maxDepth) throw new DocFail('corrupt_zip');
      stack.push(node);
    }
    i = pos;
  }

  for (const child of root.children) {
    if (typeof child !== 'string') return child;
  }
  return null;
}

export function childElements(node: XmlNode, local?: string): XmlNode[] {
  const out: XmlNode[] = [];
  for (const c of node.children) {
    if (typeof c === 'string') continue;
    if (!local || c.local === local) out.push(c);
  }
  return out;
}

export function firstChild(node: XmlNode, local: string): XmlNode | null {
  for (const c of node.children) {
    if (typeof c !== 'string' && c.local === local) return c;
  }
  return null;
}

function attrVal(node: XmlNode | null, name = 'val'): string | undefined {
  if (!node) return undefined;
  return node.attrs[`w:${name}`] ?? node.attrs[name];
}

// ── styles.xml · numbering.xml 파싱 ──────────────────

export function headingLevelFromName(raw: string): DocHeadingLevel | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === 'title' || s === '제목' || /^heading\s*1$/.test(s) || /^제목\s*1$/.test(s)) return 1;
  if (s === 'subtitle' || s === '부제목' || /^heading\s*2$/.test(s) || /^제목\s*2$/.test(s)) return 2;
  if (/^heading\s*[3-9]$/.test(s) || /^제목\s*[3-9]$/.test(s)) return 3;
  return null;
}

function outlineToHeadingLevel(val: string | undefined): DocHeadingLevel | null {
  if (val === undefined) return null;
  const n = Number.parseInt(val, 10);
  if (!Number.isFinite(n) || n < 0 || n >= 9) return null;
  if (n === 0) return 1;
  if (n === 1) return 2;
  return 3;
}

interface StyleMeta {
  directLevel: DocHeadingLevel | null;
  basedOn: string | null;
}

function parseStyleHeadings(stylesXml: string): Map<string, DocHeadingLevel> {
  const root = parseXml(stylesXml, DOC_LIMITS.maxXmlDepth);
  const result = new Map<string, DocHeadingLevel>();
  if (!root) return result;

  const metaMap = new Map<string, StyleMeta>();
  for (const st of childElements(root, 'style')) {
    const type = attrVal(st, 'type');
    if (type && type !== 'paragraph') continue;
    const styleId = attrVal(st, 'styleId');
    if (!styleId) continue;

    const pPr = firstChild(st, 'pPr');
    const outlineVal = attrVal(pPr ? firstChild(pPr, 'outlineLvl') : null);
    const nameVal = attrVal(firstChild(st, 'name')) ?? '';
    const basedOn = attrVal(firstChild(st, 'basedOn')) ?? null;

    const directLevel =
      outlineToHeadingLevel(outlineVal) ?? headingLevelFromName(nameVal) ?? headingLevelFromName(styleId);
    metaMap.set(styleId, { directLevel, basedOn });
  }

  for (const styleId of metaMap.keys()) {
    let cur: string | null = styleId;
    let depth = 0;
    while (cur && depth < 12) {
      const meta = metaMap.get(cur);
      if (!meta) {
        const fallback = headingLevelFromName(cur);
        if (fallback) result.set(styleId, fallback);
        break;
      }
      if (meta.directLevel) {
        result.set(styleId, meta.directLevel);
        break;
      }
      cur = meta.basedOn;
      depth++;
    }
  }

  return result;
}

/** 번호 하나를 그 모양의 글자로: 워드 numFmt → 한글 번호 모양 이름(hwpx-numbering.ts numberText). 여기 없는 모양은 번호를 지어내지 않고 지금처럼 "1." 로 둔다 */
const WORD_FORMAT: Readonly<Record<string, string>> = {
  decimal: 'DIGIT',
  decimalzero: 'DIGIT',
  ganada: 'HANGUL_SYLLABLE',
  chosung: 'HANGUL_JAMO',
  upperroman: 'ROMAN_CAPITAL',
  lowerroman: 'ROMAN_SMALL',
  upperletter: 'LATIN_CAPITAL',
  lowerletter: 'LATIN_SMALL',
  decimalenclosedcircle: 'CIRCLED_DIGIT',
};

interface WordLevel {
  start: number;
  format: string;
  /** "%1." · "제%1조" — 비어 있으면 번호를 되살리지 않는다 */
  text: string;
}
interface WordNumbering {
  ordered: Map<string, Map<number, boolean>>;
  /** numId → 번호 정의(같은 정의를 쓰는 목록은 이어 센다) · 수준마다 다시 시작하는 번호 */
  lists: Map<string, { abs: string; restart: Map<number, number> }>;
  levels: Map<string, Map<number, WordLevel>>;
  /** 문단 모양 → 목록(문단에 번호가 직접 적혀 있지 않을 때) */
  styles: Map<string, { numId: string; level: string }>;
}

const noNumbering = (): WordNumbering => ({ ordered: new Map(), lists: new Map(), levels: new Map(), styles: new Map() });

/**
 * 워드 자동 번호를 차례로 세어 글자로 되살린다(글 종류 × 자료 표 2026-12-25 — 모두 "1." 로 읽혔다).
 * 규칙(ECMA-376 17.9): 같은 번호 정의(abstractNum)는 이어 세고, 윗 수준이 하나 나아가면 아랫 수준은 처음부터, lvlOverride/startOverride 가 있는 목록은 처음 쓰일 때 그 번호로.
 */
class WordCounter {
  private counts = new Map<string, Map<number, number>>();
  private used = new Set<string>();
  private def: WordNumbering;
  constructor(def: WordNumbering) {
    this.def = def;
  }
  next(numId: string, level: number): string {
    const list = this.def.lists.get(numId);
    const levels = list && this.def.levels.get(list.abs);
    const own = levels?.get(level);
    if (!list || !levels || !own) return '';
    const counts = this.counts.get(list.abs) ?? new Map<number, number>();
    this.counts.set(list.abs, counts);
    if (!this.used.has(numId)) {
      this.used.add(numId);
      for (const [l, start] of list.restart) counts.set(l, start - 1);
    }
    counts.set(level, (counts.get(level) ?? own.start - 1) + 1);
    for (const l of [...counts.keys()]) if (l > level) counts.delete(l);
    if (!own.text.includes('%')) return '';
    let bad = false;
    const mark = own.text.replace(/%([1-9])/g, (_, d: string) => {
      const l = Number(d) - 1;
      const at = levels.get(l);
      const t = at ? numberText(WORD_FORMAT[at.format] ?? '', counts.get(l) ?? at.start) : null;
      if (t === null) bad = true;
      return t ?? '';
    });
    return bad || mark.length > 40 ? '' : mark.trim();
  }
}

/** numbering.xml → numId → (ilvl → ordered 여부) + 번호를 셀 정의 */
function parseNumberingMap(numberingXml: string): WordNumbering {
  const root = parseXml(numberingXml, DOC_LIMITS.maxXmlDepth);
  const out = noNumbering();
  const result = out.ordered;
  if (!root) return out;
  const int = (raw: string | undefined): number | null => (raw !== undefined && /^\d{1,5}$/.test(raw) ? Number(raw) : null);

  const abstractMap = new Map<string, Map<number, boolean>>();
  for (const abs of childElements(root, 'abstractNum')) {
    const absId = attrVal(abs, 'abstractNumId');
    if (!absId) continue;
    const lvls = new Map<number, boolean>();
    const defs = new Map<number, WordLevel>();
    for (const lvl of childElements(abs, 'lvl')) {
      const ilvl = Number.parseInt(attrVal(lvl, 'ilvl') ?? '0', 10);
      const fmt = (attrVal(firstChild(lvl, 'numFmt')) ?? '').toLowerCase();
      if (Number.isFinite(ilvl)) {
        lvls.set(ilvl, fmt !== '' && fmt !== 'bullet' && fmt !== 'none');
        defs.set(ilvl, { start: int(attrVal(firstChild(lvl, 'start'))) ?? 1, format: fmt, text: attrVal(firstChild(lvl, 'lvlText')) ?? '' });
      }
    }
    out.levels.set(absId, defs);
    abstractMap.set(absId, lvls);
  }

  for (const num of childElements(root, 'num')) {
    const numId = attrVal(num, 'numId');
    const absId = attrVal(firstChild(num, 'abstractNumId'));
    if (!numId || !absId) continue;
    const lvls = abstractMap.get(absId);
    if (lvls) result.set(numId, lvls);
    const restart = new Map<number, number>();
    for (const o of childElements(num, 'lvlOverride')) {
      const l = int(attrVal(o, 'ilvl'));
      const start = int(attrVal(firstChild(o, 'startOverride')));
      if (l !== null && start !== null) restart.set(l, start);
    }
    out.lists.set(numId, { abs: absId, restart });
  }

  return out;
}

/** styles.xml → 문단 모양에 붙은 목록("번호 매기기" · 번호 붙은 제목). basedOn 을 따라 올라간다 */
function parseStyleLists(stylesXml: string): Map<string, { numId: string; level: string }> {
  const root = parseXml(stylesXml, DOC_LIMITS.maxXmlDepth);
  const own = new Map<string, { numId?: string; level?: string; basedOn?: string }>();
  for (const st of root ? childElements(root, 'style') : []) {
    const id = attrVal(st, 'styleId');
    const pPr = firstChild(st, 'pPr');
    const num = pPr ? firstChild(pPr, 'numPr') : null;
    if (id) own.set(id, { numId: num ? attrVal(firstChild(num, 'numId')) : undefined, level: num ? attrVal(firstChild(num, 'ilvl')) : undefined, basedOn: attrVal(firstChild(st, 'basedOn')) });
  }
  const out = new Map<string, { numId: string; level: string }>();
  for (const id of own.keys()) {
    let level: string | undefined;
    for (let cur: string | undefined = id, d = 0; cur && d < 12; cur = own.get(cur)?.basedOn, d++) {
      const s = own.get(cur);
      level ??= s?.level;
      if (s?.numId === undefined) continue;
      out.set(id, { numId: s.numId, level: level ?? '0' });
      break;
    }
  }
  return out;
}

// ── document.xml 구조 추출 ────────────────────────────

/** 무시할 노드(삭제 추적 변경 · 필드 명령어 · 그림 · 수식 보조 메타 등) */
const SKIP_INLINE = new Set(['del', 'instrText', 'fldChar', 'rPr', 'pPr', 'bookmarkStart', 'bookmarkEnd', 'proofErr', 'commentRangeStart', 'commentRangeEnd', 'commentReference']);

function collectInlineText(node: XmlNode, out: string[]): void {
  for (const child of node.children) {
    if (typeof child === 'string') {
      continue;
    }
    if (SKIP_INLINE.has(child.local)) continue;

    if (child.local === 't') {
      for (const tc of child.children) {
        if (typeof tc === 'string') out.push(tc);
      }
      continue;
    }
    if (child.local === 'tab') {
      out.push('\t');
      continue;
    }
    if (child.local === 'br' || child.local === 'cr') {
      out.push('\n');
      continue;
    }
    if (child.local === 'noBreakHyphen') {
      out.push('-');
      continue;
    }
    if (child.local === 'softHyphen') {
      continue;
    }
    // w:r, w:hyperlink, w:ins, w:smartTag, w:sdt, w:sdtContent 등 재귀 탐색
    collectInlineText(child, out);
  }
}

export function normalizeParagraphText(raw: string): string {
  const nfc = raw.normalize('NFC').replace(/\r\n?/g, '\n');
  const lines = nfc.split('\n').map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim());
  // 앞뒤 빈 줄 제거, 연속 빈 줄 하나로
  const cleaned: string[] = [];
  for (const line of lines) {
    if (!line) {
      if (cleaned.length > 0 && cleaned[cleaned.length - 1] !== '') cleaned.push('');
    } else {
      cleaned.push(line);
    }
  }
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') cleaned.pop();
  return cleaned.join('\n');
}

function extractParagraph(
  p: XmlNode,
  styleHeadings: Map<string, DocHeadingLevel>,
  numberingMap: WordNumbering,
  counter: WordCounter,
): DocBlock | null {
  const pPr = firstChild(p, 'pPr');
  // 글자 없는 번호 문단도 워드는 번호를 센다 — 글자를 보기 전에 센다
  const num = pPr ? firstChild(pPr, 'numPr') : null;
  const byStyle = pPr ? numberingMap.styles.get(attrVal(firstChild(pPr, 'pStyle')) ?? '') : undefined;
  const listId = (num ? attrVal(firstChild(num, 'numId')) : undefined) ?? byStyle?.numId;
  const listLevel = Math.max(0, Math.min(8, Number.parseInt((num ? attrVal(firstChild(num, 'ilvl')) : undefined) ?? byStyle?.level ?? '0', 10) || 0));
  const mark = listId && listId !== '0' ? counter.next(listId, listLevel) : '';

  const parts: string[] = [];
  collectInlineText(p, parts);
  const text = normalizeParagraphText(parts.join(''));
  if (!text) return null;
  const headText = `${mark ? `${mark} ` : ''}${text.replace(/\n+/g, ' ')}`;

  if (pPr) {
    // 1. 문단 직접 outlineLvl 우선
    const directOutline = outlineToHeadingLevel(attrVal(firstChild(pPr, 'outlineLvl')));
    if (directOutline) {
      return { type: 'heading', level: directOutline, text: headText };
    }

    // 2. 스타일 ID 매핑 (styles.xml 또는 기본 스타일명)
    const styleId = attrVal(firstChild(pPr, 'pStyle'));
    if (styleId) {
      const level = styleHeadings.get(styleId) ?? headingLevelFromName(styleId);
      if (level) {
        return { type: 'heading', level, text: headText };
      }
    }

    // 3. 목록 항목(w:numPr)
    if (num || byStyle) {
      const numId = listId;
      // numId="0" 은 목록 해제 표시
      if (numId !== '0') {
        const level = Math.min(3, listLevel);
        const ordered = (numId ? numberingMap.ordered.get(numId)?.get(level) : undefined) ?? false;
        return { type: 'list_item', text: text.replace(/\n+/g, ' '), level, ordered, ...(mark ? { mark } : {}) };
      }
    }
  }

  return { type: 'paragraph', text };
}

function extractCellText(tc: XmlNode): string {
  const lines: string[] = [];
  const walkCell = (container: XmlNode) => {
    for (const child of container.children) {
      if (typeof child === 'string') continue;
      if (child.local === 'p') {
        const parts: string[] = [];
        collectInlineText(child, parts);
        const text = normalizeParagraphText(parts.join(''));
        if (text) lines.push(text);
      } else if (child.local === 'tbl') {
        // 중첩 표가 있으면 내부 셀 텍스트를 순서대로 읽기
        for (const tr of childElements(child, 'tr')) {
          const rowTexts: string[] = [];
          for (const innerTc of childElements(tr, 'tc')) {
            const t = extractCellText(innerTc);
            if (t) rowTexts.push(t.replace(/\n+/g, ' '));
          }
          if (rowTexts.length > 0) lines.push(rowTexts.join(' / '));
        }
      } else if (child.local === 'sdt') {
        const content = firstChild(child, 'sdtContent');
        if (content) walkCell(content);
      }
    }
  };
  walkCell(tc);
  return lines.join('\n').trim();
}

function extractTable(tbl: XmlNode): DocBlock | null {
  const rawRows: string[][] = [];

  for (const child of tbl.children) {
    if (typeof child === 'string') continue;
    const rowsToProcess = child.local === 'tr' ? [child] : child.local === 'sdt' ? childElements(firstChild(child, 'sdtContent') ?? child, 'tr') : [];
    for (const tr of rowsToProcess) {
      const cells: string[] = [];
      for (const tc of childElements(tr, 'tc')) {
        const tcPr = firstChild(tc, 'tcPr');
        const gridSpanRaw = attrVal(tcPr ? firstChild(tcPr, 'gridSpan') : null);
        const span = Math.max(1, Math.min(50, Number.parseInt(gridSpanRaw ?? '1', 10) || 1));

        const vMergeNode = tcPr ? firstChild(tcPr, 'vMerge') : null;
        const vMergeVal = vMergeNode ? attrVal(vMergeNode) : undefined;
        const isContinueMerge = vMergeNode !== null && vMergeVal !== 'restart';

        const cellText = extractCellText(tc);
        cells.push(isContinueMerge && !cellText ? '' : cellText);
        for (let s = 1; s < span; s++) cells.push('');
      }
      // 완전히 비어 있는 행은 제외
      if (cells.some((c) => c.length > 0)) {
        rawRows.push(cells);
      }
    }
  }

  if (rawRows.length === 0) return null;

  // 열 개수 맞추기
  const maxCols = rawRows.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols === 0) return null;
  for (const row of rawRows) {
    while (row.length < maxCols) row.push('');
  }

  // 모든 행에서 비어 있는 열 제거
  const keepCols: number[] = [];
  for (let col = 0; col < maxCols; col++) {
    if (rawRows.some((r) => r[col].length > 0)) keepCols.push(col);
  }
  if (keepCols.length === 0) return null;

  const rows = rawRows.map((r) => keepCols.map((c) => r[c]));
  return { type: 'table', rows };
}

function walkBody(
  container: XmlNode,
  styleHeadings: Map<string, DocHeadingLevel>,
  numberingMap: WordNumbering,
  counter: WordCounter,
  blocks: DocBlock[],
): void {
  for (const child of container.children) {
    if (typeof child === 'string') continue;
    if (child.local === 'p') {
      const b = extractParagraph(child, styleHeadings, numberingMap, counter);
      if (b) blocks.push(b);
    } else if (child.local === 'tbl') {
      const t = extractTable(child);
      if (t) blocks.push(t);
    } else if (child.local === 'sdt') {
      const content = firstChild(child, 'sdtContent');
      if (content) walkBody(content, styleHeadings, numberingMap, counter, blocks);
    }
  }
}

// ── 직렬화 (Markdown 유사 표기) ───────────────────────

function escapeTableCell(cell: string): string {
  return cell
    .replace(/\n+/g, ' / ')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();
}

function serializeTable(rows: readonly (readonly string[])[]): string {
  if (rows.length === 0) return '';
  const colCount = rows[0].length;
  const header = `| ${rows[0].map(escapeTableCell).join(' | ')} |`;
  const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const body = rows.slice(1).map((r) => `| ${r.map(escapeTableCell).join(' | ')} |`);
  return [header, sep, ...body].join('\n');
}

export function serializeBlocks(blocks: readonly DocBlock[]): string {
  const chunks: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.type === 'heading') {
      chunks.push(`${'#'.repeat(b.level)} ${b.text}`);
    } else if (b.type === 'paragraph') {
      chunks.push(b.text);
    } else if (b.type === 'list_item') {
      const lines: string[] = [];
      let j = i;
      while (j < blocks.length && blocks[j].type === 'list_item') {
        const item = blocks[j] as Extract<DocBlock, { type: 'list_item' }>;
        const indent = '  '.repeat(Math.min(item.level, 3));
        const marker = item.mark ? `${item.mark} ` : item.ordered ? '1. ' : '- ';
        lines.push(`${indent}${marker}${item.text}`);
        j++;
      }
      chunks.push(lines.join('\n'));
      i = j - 1;
    } else if (b.type === 'table') {
      const md = serializeTable(b.rows);
      if (md) chunks.push(md);
    }
  }
  return chunks.join('\n\n');
}

/** 서로게이트 쌍을 깨뜨리지 않고 UTF-16 길이 maxChars 이내로 자른다. */
function safeSlice(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  let end = maxChars;
  if (end > 0) {
    const last = text.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end--;
  }
  return text.slice(0, end).trimEnd();
}

/**
 * 뽑은 블록 → 결과(직렬화 · 상한에서 자르기 · 수 세기). 블록이 없거나 글자가 없으면 empty_document.
 * 공용: hwp-extract.ts(한글 .hwp · .hwpx)도 같은 모양으로 돌려준다.
 */
export function finishBlocks(blocks: DocBlock[], warnings: string[], maxOutputChars: number = DOC_LIMITS.maxOutputChars): DocExtractResult {
  if (blocks.length === 0) return fail('empty_document');

  const fullText = serializeBlocks(blocks);
  if (!fullText.trim()) return fail('empty_document');

  const truncated = fullText.length > maxOutputChars;
  const text = truncated ? safeSlice(fullText, maxOutputChars) : fullText;
  if (truncated) warnings.push(DOC_WARNING_TEXT.truncated(maxOutputChars, fullText.length));

  let paragraphCount = 0;
  let headingCount = 0;
  let tableCount = 0;
  for (const b of blocks) {
    if (b.type === 'heading') headingCount++;
    else if (b.type === 'table') tableCount++;
    else paragraphCount++;
  }

  return {
    ok: true,
    blocks,
    stats: {
      charCount: fullText.length,
      paragraphCount,
      headingCount,
      tableCount,
      truncated,
    },
    text,
    warnings,
  };
}

// ── 공개 진입점 ───────────────────────────────────────

/**
 * .docx 바이트(`ArrayBuffer` 또는 `Uint8Array`)에서 제목 · 문단 · 목록 · 표 구조를 뽑는다.
 */
export async function extractDocx(
  input: ArrayBuffer | Uint8Array,
  options: DocExtractOptions = {},
): Promise<DocExtractResult> {
  const maxFileBytes = options.maxFileBytes ?? DOC_LIMITS.maxFileBytes;
  const maxXmlBytes = options.maxXmlBytes ?? DOC_LIMITS.maxXmlBytes;
  const maxEntries = options.maxEntries ?? DOC_LIMITS.maxEntries;
  const maxOutputChars = options.maxOutputChars ?? DOC_LIMITS.maxOutputChars;

  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  if (bytes.byteLength === 0) return fail('empty_file');
  if (bytes.byteLength > maxFileBytes) return fail('file_too_large');
  if (hasPrefix(bytes, OLE2_MAGIC)) return fail('unsupported_ole2');
  if (hasPrefix(bytes, PDF_MAGIC)) return fail('unsupported_pdf');

  try {
    const entries = parseZipEntries(bytes, maxEntries);

    const docEntry = entries.find((e) => e.lowerName === 'word/document.xml');
    if (!docEntry) {
      const isHwpx = entries.some(
        (e) => e.lowerName === 'contents/section0.xml' || e.lowerName === 'contents/content.hpf',
      );
      return fail(isHwpx ? 'unsupported_hwp' : 'not_docx');
    }

    const stylesEntry = entries.find((e) => e.lowerName === 'word/styles.xml');
    const numberingEntry = entries.find((e) => e.lowerName === 'word/numbering.xml');

    const warnings: string[] = [];
    const hasHeaderFooter = entries.some((e) => /^word\/(?:header|footer)\d*\.xml$/.test(e.lowerName));
    if (hasHeaderFooter) warnings.push(DOC_WARNING_TEXT.headerFooterExcluded);

    const hasMedia = entries.some((e) => e.lowerName.startsWith('word/media/') && !e.lowerName.endsWith('/'));
    if (hasMedia) warnings.push(DOC_WARNING_TEXT.mediaExcluded);

    // 압축 해제 총합도 maxXmlBytes 상한으로 방어
    let remainingXmlBytes = maxXmlBytes;
    const decoder = new TextDecoder('utf-8');

    const docBytes = await readZipEntry(bytes, docEntry, remainingXmlBytes, options.inflateRaw);
    remainingXmlBytes -= docBytes.byteLength;
    const docXml = decoder.decode(docBytes);

    let styleLists: WordNumbering['styles'] = new Map();
    let styleHeadings = new Map<string, DocHeadingLevel>();
    if (stylesEntry && remainingXmlBytes > 0) {
      const stylesBytes = await readZipEntry(bytes, stylesEntry, remainingXmlBytes, options.inflateRaw);
      remainingXmlBytes -= stylesBytes.byteLength;
      const stylesXml = decoder.decode(stylesBytes);
      styleHeadings = parseStyleHeadings(stylesXml);
      styleLists = parseStyleLists(stylesXml);
    }

    let numberingMap = noNumbering();
    if (numberingEntry && remainingXmlBytes > 0) {
      const numBytes = await readZipEntry(bytes, numberingEntry, remainingXmlBytes, options.inflateRaw);
      remainingXmlBytes -= numBytes.byteLength;
      numberingMap = parseNumberingMap(decoder.decode(numBytes));
      numberingMap.styles = styleLists;
    }

    const docRoot = parseXml(docXml, DOC_LIMITS.maxXmlDepth);
    if (!docRoot) return fail('corrupt_zip');
    const body = docRoot.local === 'body' ? docRoot : firstChild(docRoot, 'body');
    if (!body) return fail('corrupt_zip');

    const blocks: DocBlock[] = [];
    walkBody(body, styleHeadings, numberingMap, new WordCounter(numberingMap), blocks);

    return finishBlocks(blocks, warnings, maxOutputChars);
  } catch (err) {
    if (err instanceof DocFail) return fail(err.code);
    return fail('corrupt_zip');
  }
}
