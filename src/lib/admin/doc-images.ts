/**
 * 문서 속 그림 꺼내기(자료로 만들기 — 원장님 요구 2026-12-09 · 12-16 "워드 · 한글 안을 전부 읽어서 글과 이미지를").
 *
 * .docx · .hwpx · .hwp 안의 그림을 이 기기에서 꺼내 글 만들기 사진 칸의 "사진 후보"로 보인다(screens/write.ts docPhotoBox).
 * 서버에 올리지 않는다. 사람이 고른 그림만 사진 칸의 얼굴 가리기 화면을 거쳐 올라간다(editor/photos.ts addFiles).
 * 글자 읽기(원장님 요구 2026-12-22 "당연히 글자 읽어야 함"): 글자가 있을 만한 그림만 문서당 DOC_READ.perDoc 장까지 자료 읽기 부르기에
 * 함께 보낸다(pickDocReads — 아주 작은 그림 · 가늘고 긴 선 · 띠는 빼고 큰 것부터). 얼굴 자동 찾기에 걸린 그림은 보내지 않는다(screens/make-from-input.ts).
 *
 * 지키는 것
 *  1. 본문에 놓인 그림만(docx: word/document.xml 이 부르는 그림 — 머리글 · 바닥글 로고는 빼고,
 *     hwpx: 본문 구역이 부르는 그림 — 머리글 · 바닥글 묶음은 빼고, hwp: 본문 · 그 밖을 가를 수 없어 BinData 의 그림 모두).
 *  2. 형식은 머리 바이트로 고른다(JPG · PNG · WebP 만 — 사진 칸이 받는 형식). 그 밖(EMF · WMF · BMP · TIFF 등)은 세어 알린다.
 *  3. 상한: 장 수 DOC_IMAGE_LIMITS.count, 한 장 크기 maxBytes, 모두 합한 크기 totalBytes, 아주 작은 그림(글머리 · 선) minBytes 아래는 뺀다.
 *  4. 순수: window · DOM 을 쓰지 않는다(시험: node --test src/lib/admin/__tests__/doc-images.test.ts).
 */
import { parseZipEntries, readZipEntry, DOC_LIMITS, type DocExtractOptions, type ZipEntry } from './doc-extract.ts';
import { hwpBinData } from './hwp-extract.ts';
import { euroRo } from '../josa.ts';

export const DOC_IMAGE_LIMITS = {
  /** 후보로 보일 장 수 */
  count: 12,
  /** 한 장 크기(사진 칸 한 장 상한과 같은 10MB) */
  maxBytes: 10 * 1024 * 1024,
  /** 모두 합한 크기 */
  totalBytes: 40 * 1024 * 1024,
  /** 이보다 작은 그림은 글머리 기호 · 선 · 아이콘으로 보고 뺀다 */
  minBytes: 2 * 1024,
} as const;

export type DocImageType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface DocImage {
  /** 문서 안 이름(예: media/image1.png) */
  name: string;
  type: DocImageType;
  bytes: Uint8Array;
}

export interface DocImagesResult {
  images: DocImage[];
  /** 뺀 것: 형식(EMF 등) · 너무 큼 · 상한 넘음 · 아주 작음 */
  skipped: { format: number; big: number; many: number; tiny: number };
  /** PDF: 후보 상한을 채워 보지 않은 뒤쪽 수(pdf-images.ts — 큰 PDF 를 끝까지 훑지 않음) */
  pagesLeft?: number;
}

const EXT: Readonly<Record<DocImageType, string>> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const docImageExt = (t: DocImageType): string => EXT[t];

/** 머리 바이트로 그림 형식 고르기(모르면 null) */
export function sniffImage(b: Uint8Array): DocImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

const empty = (): DocImagesResult => ({ images: [], skipped: { format: 0, big: 0, many: 0, tiny: 0 } });

/** 꺼낸 바이트들을 상한에 맞춰 고른다(차례 그대로) */
export function pickImages(found: readonly { name: string; bytes: Uint8Array | null; size?: number }[]): DocImagesResult {
  const out = empty();
  let total = 0;
  for (const f of found) {
    if (!f.bytes) {
      out.skipped.big += 1;
      continue;
    }
    const type = sniffImage(f.bytes);
    if (!type) {
      out.skipped.format += 1;
      continue;
    }
    if (f.bytes.byteLength < DOC_IMAGE_LIMITS.minBytes) {
      out.skipped.tiny += 1;
      continue;
    }
    if (f.bytes.byteLength > DOC_IMAGE_LIMITS.maxBytes) {
      out.skipped.big += 1;
      continue;
    }
    if (out.images.length >= DOC_IMAGE_LIMITS.count || total + f.bytes.byteLength > DOC_IMAGE_LIMITS.totalBytes) {
      out.skipped.many += 1;
      continue;
    }
    total += f.bytes.byteLength;
    out.images.push({ name: f.name, type, bytes: f.bytes });
  }
  return out;
}

/**
 * 문서 속 그림 글자 읽기 상한(원장님 요구 2026-12-22). 부르기를 더하지 않고 문서 글자와 같은 한 번에 싣는다 — 서버 상한(글자와 함께 파일 5개 ·
 * 합계 10MB · 긴 변 1600px — make-from-read.ts MF_LIMITS · media.ts MAX_EDGE) 안에서, 사람이 넣은 사진 · PDF 가 먼저다.
 */
export const DOC_READ = {
  /** 문서 하나에서 보낼 그림 수 */
  perDoc: 3,
  /** 짧은 변 · 긴 변 최소(px) — 이보다 작으면 아이콘 · 기호 · 작은 로고로 본다 */
  minShort: 300,
  minLong: 500,
  /** 긴 변 ÷ 짧은 변 최대 — 넘으면 선 · 띠 · 머리 장식으로 본다 */
  maxRatio: 3,
  /** 파일 크기 최소(바이트) */
  minBytes: 20 * 1024,
} as const;

/**
 * 문서 그림 얼굴 찾기 결과 나누기(총괄 결정 12-23 — 애매한 그림은 프로그램이 혼자 정하지 않고 운영실에 묻는다. 얼굴 막이 기준은 그대로).
 *   none   = 찾은 상자 없음(지금처럼 글자 읽기에 보낸다)
 *   face   = 얼굴(지금처럼 보내지 않고 사진 후보 — 가림 길)
 *   unsure = 상자가 하나뿐이고, 점수가 낮고(FACE_UNSURE.maxScore 미만), 그림 짧은 변에 견주어 아주 작다(maxRel 미만) — 보내기 전에 묻는다
 * 기준은 자료로 정했다(12-23 측정, 화면과 같은 찾기 · 긴 변 1600): 가상 인물 교실 사진 12장(weiz-qa/fake-faces)은 사람이 있는 11장 모두 상자 3개 이상 ·
 * 가장 높은 점수 0.65 이상, 가장 작은 실제 얼굴 상자는 짧은 변의 0.024(16명 사진) — 하나뿐인 사진이 없어 모두 face 그대로.
 * 얼굴 오인 포스터(F14)는 상자 1개 · 점수 0.32 · 0.018. 점수가 없는 상자는 face 로 본다(모르면 막는 쪽).
 */
export type FaceVerdict = 'none' | 'face' | 'unsure';
export const FACE_UNSURE = {
  /** 이 점수 미만(찾기 도구 MIN_CONFIDENCE 0.3 바로 위) */
  maxScore: 0.4,
  /** 상자 짧은 변 ÷ 그림 짧은 변이 이 값 미만 */
  maxRel: 0.025,
} as const;
export function faceVerdict(boxes: readonly { width: number; height: number; score?: number }[], size: { width: number; height: number }): FaceVerdict {
  if (!boxes.length) return 'none';
  if (boxes.length > 1) return 'face';
  const b = boxes[0];
  const short = Math.min(size.width, size.height);
  if (!(short > 0) || typeof b.score !== 'number') return 'face';
  return b.score < FACE_UNSURE.maxScore && Math.min(b.width, b.height) / short < FACE_UNSURE.maxRel ? 'unsure' : 'face';
}

/** 애매한 그림 물음(자료로 만들기 ① — screens/make-from-input.ts). read = [자료 읽기] 단추 이름 */
export const FACE_ASK_TEXT = {
  title: '이 그림에 사람 얼굴이 있나요?',
  help: (read: string) =>
    `얼굴인지 프로그램이 정하지 못한 그림입니다. 사람이 없으면 AI 가 그림 속 글자(날짜 · 시간 · 장소 등)를 읽습니다. 답하지 않고 [${read}]를 누르면 이 그림은 읽지 않고 사진 후보로 둡니다.`,
  yes: '사람이 있습니다',
  no: '사람이 없습니다 — 글자를 읽습니다',
  answeredYes: '사람이 있다고 답했습니다. 읽지 않고 사진 후보로 둡니다.',
  answeredNo: '사람이 없다고 답했습니다. 글자만 읽습니다. 글에 사진으로 넣으면 그때 얼굴 가리기를 거칩니다.',
  change: '답 바꾸기',
  alt: (name: string) => `확인할 그림: ${name}`,
  left: (n: number) => `답하지 않은 그림 ${n}장`,
  done: (read: string) => `모두 답했습니다. [${read}]를 누르면 보냅니다.`,
} as const;

/** 얼굴 확인 프로그램이 열리지 않아 문서 속 그림을 보내지 못할 때(자료로 만들기 ①) */
export const FACE_FAIL_TEXT = {
  title: '문서 속 그림을 아직 읽지 못했습니다',
  why: (n: number) => `그림은 보내기 전에 사람 얼굴이 있는지 먼저 확인합니다. 얼굴 확인 프로그램이 열리지 않았습니다. 확인하지 못한 그림 ${n}장은 보내지 않았습니다.`,
  help: '인터넷이 느리거나 끊기면 생길 수 있습니다. 잠시 뒤 다시 시도해 주세요. 그림을 빼고 읽으면 그림에만 있는 날짜 · 시간 · 장소는 직접 넣어야 합니다.',
  retry: '다시 시도',
  skip: '그림 빼고 읽기',
  /** 빼기로 한 뒤 서버 오류 등으로 ① 에 남아 있을 때 */
  skipped: (n: number) => `얼굴을 확인하지 못한 그림 ${n}장은 빼고 읽습니다. 그림까지 읽으려면 [그림 다시 확인]을 누르세요.`,
  recheck: '그림 다시 확인',
} as const;

/** 머리 바이트로 그림 가로 · 세로(PNG IHDR · JPEG SOFn · WebP VP8/VP8L/VP8X). 못 읽으면 null */
export function imageDims(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const le24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const t = sniffImage(b);
  if (t === 'image/png' && b.length >= 24) return { width: u32(16), height: u32(20) };
  if (t === 'image/jpeg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: u16(i + 7), height: u16(i + 5) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (t === 'image/webp' && b.length >= 30) {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === 'VP8 ') return { width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const v = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return { width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { width: le24(24) + 1, height: le24(27) + 1 };
  }
  return null;
}

/** 글자가 있을 만한 그림인가(크기 · 모양만 본다 — 내용은 AI 가 읽는다) */
export function readable(img: { bytes: Uint8Array }): boolean {
  const d = imageDims(img.bytes);
  if (!d || img.bytes.byteLength < DOC_READ.minBytes) return false;
  const short = Math.min(d.width, d.height);
  const long = Math.max(d.width, d.height);
  return short >= DOC_READ.minShort && long >= DOC_READ.minLong && long / short <= DOC_READ.maxRatio;
}

/**
 * 문서 하나의 그림 가운데 AI 에 함께 보낼 차례(문서 안 차례 번호): 글자가 있을 만한 그림만, 큰 것부터 perDoc 장 · room 장까지, 문서 차례로 돌려준다.
 */
export function pickDocReads(images: readonly { bytes: Uint8Array }[], room: number): number[] {
  const area = (i: number) => {
    const d = imageDims(images[i].bytes);
    return d ? d.width * d.height : 0;
  };
  return images
    .map((_, i) => i)
    .filter((i) => readable(images[i]))
    .sort((a, b) => area(b) - area(a) || a - b)
    .slice(0, Math.max(0, Math.min(DOC_READ.perDoc, room)))
    .sort((a, b) => a - b);
}

/** 순서를 지키며 겹친 것 빼기 */
const uniq = (xs: readonly string[]): string[] => [...new Set(xs)];

/** "word/" 기준 상대 경로 → ZIP 안 이름(../media/x.png · /word/media/x.png 꼴 모두) */
export function resolveTarget(base: string, target: string): string {
  const parts = (target.startsWith('/') ? target.slice(1) : `${base}/${target}`).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  }
  return out.join('/').toLowerCase();
}

/** 크기를 먼저 보고(헤더 선언 크기) 읽는다. 넘으면 null */
async function readSmall(bytes: Uint8Array, e: ZipEntry, o: DocExtractOptions): Promise<Uint8Array | null> {
  if (e.uncompressedSize > DOC_IMAGE_LIMITS.maxBytes) return null;
  try {
    return await readZipEntry(bytes, e, DOC_IMAGE_LIMITS.maxBytes, o.inflateRaw);
  } catch {
    return null;
  }
}

/** .docx: 본문(word/document.xml)이 부르는 그림(r:embed · r:id → document.xml.rels)만, 본문에 나온 차례로 */
async function docxImages(bytes: Uint8Array, o: DocExtractOptions): Promise<DocImagesResult> {
  const entries = parseZipEntries(bytes, o.maxEntries ?? DOC_LIMITS.maxEntries);
  const by = new Map(entries.map((e) => [e.lowerName, e] as const));
  const doc = by.get('word/document.xml');
  const rels = by.get('word/_rels/document.xml.rels');
  if (!doc || !rels) return empty();
  const dec = new TextDecoder('utf-8');
  const relXml = dec.decode(await readZipEntry(bytes, rels, DOC_LIMITS.maxXmlBytes, o.inflateRaw));
  const docXml = dec.decode(await readZipEntry(bytes, doc, DOC_LIMITS.maxXmlBytes, o.inflateRaw));
  const targets = new Map<string, string>();
  for (const m of relXml.matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = m[0];
    if (/TargetMode\s*=\s*"External"/i.test(tag)) continue;
    const id = /\bId\s*=\s*"([^"]+)"/.exec(tag)?.[1];
    const target = /\bTarget\s*=\s*"([^"]+)"/.exec(tag)?.[1];
    if (id && target && /\/image"$|\/image$/.test(/\bType\s*=\s*"([^"]+)"/.exec(tag)?.[1] ?? '')) targets.set(id, resolveTarget('word', target));
  }
  const ids = uniq([...docXml.matchAll(/\br:(?:embed|id)\s*=\s*"([^"]+)"/g)].map((m) => m[1]).filter((id) => targets.has(id)));
  const names = uniq(ids.map((id) => targets.get(id) as string));
  const found: { name: string; bytes: Uint8Array | null }[] = [];
  for (const n of names) {
    const e = by.get(n);
    if (e) found.push({ name: n.replace(/^word\//, ''), bytes: await readSmall(bytes, e, o) });
  }
  return pickImages(found);
}

/** .hwpx: 본문 구역(Contents/section*.xml)이 부르는 그림(binaryItemIDRef → content.hpf)만 — 머리글 · 바닥글 묶음 안 그림은 뺀다 */
async function hwpxImages(bytes: Uint8Array, o: DocExtractOptions): Promise<DocImagesResult> {
  const entries = parseZipEntries(bytes, o.maxEntries ?? DOC_LIMITS.maxEntries);
  const by = new Map(entries.map((e) => [e.lowerName, e] as const));
  const dec = new TextDecoder('utf-8');
  const hpf = by.get('contents/content.hpf');
  const href = new Map<string, string>();
  if (hpf) {
    const xml = dec.decode(await readZipEntry(bytes, hpf, DOC_LIMITS.maxXmlBytes, o.inflateRaw));
    for (const m of xml.matchAll(/<(?:\w+:)?item\b[^>]*>/g)) {
      const id = /\bid\s*=\s*"([^"]+)"/.exec(m[0])?.[1];
      const h = /\bhref\s*=\s*"([^"]+)"/.exec(m[0])?.[1];
      if (id && h) href.set(id, h.replace(/^\/+/, '').toLowerCase());
    }
  }
  const sections = entries
    .map((e) => ({ e, m: /^contents\/section(\d+)\.xml$/.exec(e.lowerName) }))
    .filter((x): x is { e: ZipEntry; m: RegExpExecArray } => x.m !== null)
    .sort((a, b) => Number(a.m[1]) - Number(b.m[1]));
  const refs: string[] = [];
  for (const { e } of sections) {
    const xml = dec
      .decode(await readZipEntry(bytes, e, DOC_LIMITS.maxXmlBytes, o.inflateRaw))
      // 머리글 · 바닥글 · 바탕쪽 묶음은 본문이 아니다(로고 · 기관 이름)
      .replace(/<(\w+:)?(header|footer|masterPage)\b[\s\S]*?<\/\1?\2>/g, '');
    for (const m of xml.matchAll(/\bbinaryItemIDRef\s*=\s*"([^"]+)"/g)) refs.push(m[1]);
  }
  const found: { name: string; bytes: Uint8Array | null }[] = [];
  for (const id of uniq(refs)) {
    // content.hpf 가 없거나 이름이 빠지면 BinData/<id>.* 로 찾는다
    const path = href.get(id) ?? entries.find((x) => x.lowerName.startsWith(`bindata/${id.toLowerCase()}.`))?.lowerName;
    const e = path ? by.get(path) : undefined;
    if (e) found.push({ name: e.name, bytes: await readSmall(bytes, e, o) });
  }
  return pickImages(found);
}

/**
 * 문서 속 그림 꺼내기. 읽지 못하면(손상 · 암호 · 모르는 형식) 빈 결과 — 글자 읽기는 따로(doc-extract · hwp-extract)라 그쪽 안내를 따른다.
 * format 은 글자 읽기가 고른 형식(docx · hwpx · hwp).
 */
export async function extractDocImages(input: Uint8Array, format: 'docx' | 'hwpx' | 'hwp', o: DocExtractOptions = {}): Promise<DocImagesResult> {
  try {
    if (format === 'docx') return await docxImages(input, o);
    if (format === 'hwpx') return await hwpxImages(input, o);
    const bins = await hwpBinData(input, DOC_IMAGE_LIMITS.maxBytes, o);
    return pickImages(bins.map((b) => ({ name: b.name, bytes: b.data })));
  } catch {
    return empty();
  }
}

/** 사진 후보가 넘어가지 않는 곳(사진 칸이 없거나 다른 화면에서 쓰는 종류) — 안내가 언제나 사실과 맞게(#293 채점 막힘) */
// 소식지도 사진 칸이 생겼다(원장님 요구 2026-12-22 "사진도 필요하면 알아서") — 넘어가지 않는 길은 글자만 넘기는 [센터 이야기로 넘기기] 하나
export const DOC_PHOTO_NOT_TO = '글자만 넘기는 [센터 이야기로 넘기기]로는 넘어가지 않습니다';

/** 화면 한 줄: 꺼낸 그림 · 뺀 것 */
export function docImagesLine(r: DocImagesResult, reads = true): string {
  const s = r.skipped;
  const left = [
    s.format ? `형식이 달라 읽지 못한 그림 ${s.format}장` : '',
    s.tiny ? `아주 작은 그림(기호 · 선) ${s.tiny}장` : '',
    s.big ? `${DOC_IMAGE_LIMITS.maxBytes / 1024 / 1024}MB 넘는 그림 ${s.big}장` : '',
    s.many ? `${DOC_IMAGE_LIMITS.count}장을 넘는 그림 ${s.many}장` : '',
  ].filter(Boolean);
  const head = r.images.length
    ? `문서 속 그림 ${r.images.length}장을 꺼냈습니다. ${reads ? `글자가 있을 만한 그림은 문서당 ${DOC_READ.perDoc}장까지 AI 가 함께 읽고(얼굴이 보이는 그림은 보내지 않음)` : '그림 속 글자는 읽지 못하고'}, 다음 화면(글 만들기) 사진 칸에서 사진 후보로 고를 수 있습니다(${DOC_PHOTO_NOT_TO}).`
    : '문서 속 그림에서 사진 후보로 쓸 그림을 찾지 못했습니다.';
  return left.length ? `${head} 뺀 것: ${left.join(' · ')}.` : head;
}

/** 화면 한 줄: PDF 속 그림(pdf-images.ts) — PDF 는 통째로 AI 가 읽으므로 꺼낸 그림은 사진 후보로만 */
export function pdfImagesLine(r: DocImagesResult): string {
  const s = r.skipped;
  const left = [
    s.format ? `꺼내지 못한 그림 ${s.format}장` : '',
    s.tiny ? `아주 작은 그림(기호 · 선) ${s.tiny}장` : '',
    s.big ? `${DOC_IMAGE_LIMITS.maxBytes / 1024 / 1024}MB 넘는 그림 ${s.big}장` : '',
    s.many ? `${DOC_IMAGE_LIMITS.count}장을 넘는 그림 ${s.many}장` : '',
  ].filter(Boolean);
  const head = r.images.length
    ? `PDF 속 그림 ${r.images.length}장을 꺼냈습니다. PDF 는 그대로 AI 가 읽고, 꺼낸 그림은 다음 화면(글 만들기) 사진 칸에서 사진 후보로 고를 수 있습니다(${DOC_PHOTO_NOT_TO}). 고른 그림은 얼굴 가리기를 거쳐 올라갑니다.`
    : 'PDF 속에서 사진 후보로 쓸 그림을 찾지 못했습니다. PDF 는 그대로 AI 가 읽습니다.';
  const rest = r.pagesLeft ? ` 그림 ${DOC_IMAGE_LIMITS.count}장을 채워 뒤 ${r.pagesLeft}쪽은 보지 않았습니다.` : '';
  return `${left.length ? `${head} 뺀 것: ${left.join(' · ')}.` : head}${rest}`;
}

/** 글 만들기 화면의 사진 후보 상자(screens/write.ts docPhotoBox) */
export const DOC_PHOTO_TEXT = {
  /** n = 쓸 수 있는 그림 수(열 수 없는 그림은 세지 않는다 — 전체 돌아보기 1221 고치면 좋은 것 3) */
  title: (n: number) => (n ? `자료 그림 ${n}장 — 사진 후보` : '자료 그림 — 쓸 수 있는 사진 후보 없음'),
  /** 글자 중심 그림(AI 갈래 text) 접힌 칸 */
  textFold: (n: number) => `글로 옮긴 그림 ${n}장 — 사진으로 넣지 않습니다`,
  textHelp: '포스터 · 안내문 · 표처럼 글자가 중심인 그림입니다. 그림 속 글자는 자료 읽기 때 AI 에 함께 보냈습니다 — 칸과 글에 맞게 들어갔는지 확인하세요. 사진으로도 넣으려면 여기서 고르세요.',
  textBadge: '글로 옮김',
  /** 후보가 모두 열 수 없는 그림일 때 한 줄 */
  noneUsable: (bad: number) => `쓸 수 있는 그림이 없습니다. 자료 그림 ${bad}장 모두 열 수 없는 그림입니다. 사진은 아래 사진 칸에서 직접 올려 주세요.`,
  help:
    '자료로 만들기에 넣은 사진 · 캡처와 문서에서 꺼낸 그림입니다. 쓸 그림만 고르고 아래 단추를 누르세요. 고른 그림은 한 장씩 얼굴 가리기 화면을 거쳐 가린 그림만 올라가고, 고르지 않은 그림은 올리지 않습니다. 올린 뒤 사진 칸에서 [대표로]를 누르면 대표 사진이 됩니다. 이 후보는 이 화면을 떠나면 사라집니다.',
  alt: '자료 그림',
  use: '고른 그림 올리기',
  useN: (n: number) => `고른 그림 ${n}장 올리기(얼굴 가리기 거침)`,
  none: '올릴 그림을 먼저 고르세요.',
  /** 가리기 화면을 마치지 않고 닫았을 때 */
  back: (n: number) => `얼굴 가리기를 마치지 않은 사진 ${n}장은 올리지 않고 사진 후보에 되돌려 두었습니다. 넣으려면 [고른 그림 올리기]를 다시 누르세요.`,
  /** 브라우저가 열지 못한 그림(깨진 그림 등): 고를 수 없게 */
  bad: '열 수 없는 그림 — 쓸 수 없습니다',
  /** 사진 칸이 없는 종류(소식지)로 왔을 때 — 후보가 말없이 사라지지 않게 한 줄 */
  unused: (n: number, label: string) => `${label}에는 사진 칸이 없어 자료 그림 ${n}장(사진 후보)을 쓰지 않습니다. 사진을 쓰려면 사진 칸이 있는 다른 종류를 고르세요.`,
  /** 다른 화면에서 쓰는 종류(관문) · 센터 이야기로 넘길 때(이 화면에서 이어 만드는 글은 그대로 고를 수 있다) */
  gated: (n: number, label: string) => `${label}${euroRo(label)} 넣은 사진 · 문서 속 그림 ${n}장이 사진 후보로 넘어갑니다.`,
  /** 사진이 모자라 AI 로 만들 수 없는데 고르지 않은 사진 후보가 있을 때(B4 — 어디서 고르면 되는지) */
  waiting: (n: number) => `자료로 만들기에서 가져온 사진 후보 ${n}장이 사진 칸 위에 있습니다. [사진 칸으로]를 눌러 고르면 장마다 얼굴 가리기를 거쳐 올라갑니다.`,
  /** 센터 이야기로 글자만 넘길 때(사진은 넘어가지 않는다 — PR D) */
  passNoPics: (n: number, label: string) => `${label}${euroRo(label)}는 자료 그림 ${n}장(사진 후보)이 넘어가지 않습니다.`,
} as const;

/** 넘길 파일 이름: "자료 이름 그림 n.png" */
export function docImageName(docName: string, n: number, t: DocImageType): string {
  const stem = docName.replace(/\.[^.]+$/, '').slice(0, 60);
  return `${stem} 그림 ${n}.${docImageExt(t)}`;
}
