/**
 * 그림이 든 가짜 문서(.docx · .hwpx · .hwp) 만들기 — 문서 속 그림 꺼내기(../doc-images.ts) 시험용.
 * 글자 · 그림은 모두 이 시험이 만든 가짜다(다른 학원 문서를 쓰지 않는다). 그림 바이트는 부르는 쪽이 넘긴다(단위 시험은 머리 바이트 + 채움, 화면 시험은 sharp 로 만든 그림).
 */
import { deflateRawSync } from 'node:zlib';
import { buildZip, hp, hwp, para, sec, t as hwpxT } from './hwp-fixtures.ts';

export interface FakePic {
  /** 문서 안 파일 이름 끝(image1.png 등) */
  file: string;
  bytes: Uint8Array;
  /** 본문에 놓음(기본) · 머리글에만 놓음 · 어디서도 부르지 않음 */
  where?: 'body' | 'header' | 'none';
}

/** 머리 바이트 + 채움(형식 고르기 · 크기 상한 시험용 — 그림으로 열리지는 않는다) */
export function fakeBytes(kind: 'png' | 'jpg' | 'webp' | 'emf', size: number): Uint8Array {
  const head = {
    png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    jpg: [0xff, 0xd8, 0xff, 0xe0],
    webp: [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
    emf: [0x01, 0, 0, 0],
  }[kind];
  const b = new Uint8Array(size);
  b.set(head);
  for (let i = head.length; i < size; i++) b[i] = (i * 31) & 0xff;
  return b;
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const IMG_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
const wp = (s: string) => `<w:p><w:r><w:t xml:space="preserve">${s}</w:t></w:r></w:p>`;
const wpic = (rid: string) => `<w:p><w:r><w:drawing><a:graphic><a:graphicData><a:blip r:embed="${rid}"/></a:graphicData></a:graphic></w:drawing></w:r></w:p>`;

/** .docx: 글 줄 + 그림(본문 · 머리글 · 부르지 않음). 그림 파일은 저장 방식(deflate 안 함 — 워드와 같다) */
export function docxWithPics(lines: readonly string[], pics: readonly FakePic[]): Uint8Array {
  const bodyPics = pics.map((p, i) => ({ ...p, rid: `rIdImg${i + 1}` }));
  const body = lines.map(wp).join('') + bodyPics.filter((p) => (p.where ?? 'body') === 'body').map((p) => wpic(p.rid)).join('');
  const header = bodyPics.filter((p) => p.where === 'header');
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${bodyPics
    .filter((p) => (p.where ?? 'body') === 'body' || p.where === 'none')
    .map((p) => `<Relationship Id="${p.rid}" Type="${IMG_TYPE}" Target="media/${p.file}"/>`)
    .join('')}<Relationship Id="rIdHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/></Relationships>`;
  const hdrRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${header
    .map((p) => `<Relationship Id="${p.rid}" Type="${IMG_TYPE}" Target="media/${p.file}"/>`)
    .join('')}</Relationships>`;
  return buildZip([
    { name: '[Content_Types].xml', content: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: 'word/document.xml', content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>` },
    { name: 'word/_rels/document.xml.rels', content: rels },
    { name: 'word/header1.xml', content: `<?xml version="1.0"?><w:hdr ${W}>${header.map((p) => wpic(p.rid)).join('')}</w:hdr>` },
    { name: 'word/_rels/header1.xml.rels', content: hdrRels },
    ...pics.map((p) => ({ name: `word/media/${p.file}`, content: p.bytes, deflate: false })),
  ]);
}

const hpic = (id: string) => `<hp:pic id="1"><hc:img xmlns:hc="http://www.hancom.co.kr/hwpml/2011/core" binaryItemIDRef="${id}"/></hp:pic>`;

/** .hwpx: 글 줄 + 그림(본문 · 머리글 묶음 · 부르지 않음) — content.hpf 에 그림 이름표 */
export function hwpxWithPics(lines: readonly string[], pics: readonly FakePic[]): Uint8Array {
  const items = pics.map((p, i) => ({ ...p, id: `image${i + 1}` }));
  const body = lines.map((s) => hp(hwpxT(s))).join('') + items.filter((p) => (p.where ?? 'body') === 'body').map((p) => hp(hpic(p.id))).join('');
  const head = items.filter((p) => p.where === 'header').map((p) => hp(hpic(p.id))).join('');
  const section = sec((head ? `<hp:header id="1"><hp:subList>${head}</hp:subList></hp:header>` : '') + body);
  const hpf = `<?xml version="1.0"?><opf:package xmlns:opf="http://www.idpf.org/2007/opf/"><opf:manifest>${items
    .map((p) => `<opf:item id="${p.id}" href="BinData/${p.file}" media-type="image/png" isEmbeded="1"/>`)
    .join('')}</opf:manifest></opf:package>`;
  return buildZip([
    { name: 'mimetype', content: 'application/hwp+zip', deflate: false },
    { name: 'version.xml', content: '<?xml version="1.0"?><hv:HCFVersion xmlns:hv="x"/>' },
    { name: 'Contents/content.hpf', content: hpf },
    { name: 'Contents/section0.xml', content: section },
    ...items.map((p) => ({ name: `BinData/${p.file}`, content: p.bytes, deflate: false })),
  ]);
}

/** .hwp(5.0): 글 줄 + BinData 저장소의 그림 스트림(압축 문서면 그림도 압축) */
export function hwpWithPics(lines: readonly string[], pics: readonly FakePic[], compressed = true): Uint8Array {
  const body = lines.map((s) => para(0, [s]));
  const joined = new Uint8Array(body.reduce((n, b) => n + b.length, 0));
  let at = 0;
  for (const b of body) {
    joined.set(b, at);
    at += b.length;
  }
  return hwp([joined], {
    props: compressed ? 1 : 0,
    extra: [{ name: 'BinData', kids: pics.map((p, i) => ({ name: `BIN${String(i + 1).padStart(4, '0')}.${p.file.split('.').pop()}`, data: compressed ? deflateHwp(p.bytes) : p.bytes })) }],
  });
}

/** 한글 그림 스트림 압축(raw deflate — 본문과 같은 방식) */
const deflateHwp = (b: Uint8Array): Uint8Array => new Uint8Array(deflateRawSync(b));

