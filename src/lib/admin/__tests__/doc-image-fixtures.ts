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


/**
 * .pdf: 쪽마다 글 한 줄 + JPEG 그림(DCTDecode — 그림 크기 width × height). PDF 속 그림 꺼내기(../pdf-images.ts) 화면 시험용.
 * 글자는 영문 가짜(Helvetica — 글꼴 파일을 넣지 않음). jpgs[i] 가 쪽 i 의 그림, 같은 쪽에 icon 을 주면 작은 그림을 하나 더 놓는다.
 */
export function pdfWithPics(pages: readonly { line: string; jpg: { bytes: Uint8Array; width: number; height: number }; icon?: { bytes: Uint8Array; width: number; height: number } }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const off: number[] = [];
  let len = 0;
  const push = (s: string | Uint8Array) => {
    const b = typeof s === 'string' ? new TextEncoder().encode(s) : s;
    parts.push(b);
    len += b.length;
  };
  const obj = (n: number, body: string) => {
    off[n] = len;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };
  const img = (n: number, p: { bytes: Uint8Array; width: number; height: number }) => {
    off[n] = len;
    push(`${n} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
    push(p.bytes);
    push('\nendstream\nendobj\n');
  };
  push('%PDF-1.4\n');
  const per = 4;
  const kids = pages.map((_, i) => `${4 + i * per} 0 R`).join(' ');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((pg, i) => {
    const n = 4 + i * per;
    const xo = `/Im1 ${n + 2} 0 R${pg.icon ? ` /Im2 ${n + 3} 0 R` : ''}`;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> /XObject << ${xo} >> >> /Contents ${n + 1} 0 R >>`);
    const cs = `BT /F1 20 Tf 60 780 Td (${pg.line.replace(/[()\\]/g, '')}) Tj ET q 475 0 0 356 60 380 cm /Im1 Do Q${pg.icon ? ' q 32 0 0 32 60 320 cm /Im2 Do Q' : ''}`;
    obj(n + 1, `<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`);
    img(n + 2, pg.jpg);
    if (pg.icon) img(n + 3, pg.icon);
    else obj(n + 3, '<< >>');
  });
  const size = 4 + pages.length * per;
  const xref = len;
  push(`xref\n0 ${size}\n0000000000 65535 f \n`);
  for (let k = 1; k < size; k++) push(`${String(off[k]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export interface PdfTextItem {
  x: number;
  /** 쪽 아래에서부터(pt) */
  y: number;
  text: string;
  size?: number;
}

/**
 * .pdf: 글자가 있는 PDF(한글 · 워드에서 [PDF로 저장]한 것처럼 — Type0 글꼴 + ToUnicode). 이 기기에서 글자 뽑기(../pdf-text.ts) 시험용.
 * 글꼴 파일은 넣지 않는다(글자 뽑기에는 ToUnicode 만 쓰인다). 쪽마다 글 조각의 자리(x · y)를 그대로 준다 — 표는 칸 자리가 맞는 줄들.
 * o.noUnicode: 글자표(ToUnicode)를 빼서 뽑아도 알 수 없는 글자가 나오는 PDF. o.locked: 여는 암호가 걸린 PDF. jpg: 1쪽에 그림 하나.
 * pics[i]: 쪽 i 를 가득 채운 그림(글자 뒤에 깐다 — 글자 조각이 없는 쪽이면 스캔한 쪽). at [x, y, 폭, 높이](pt, 쪽 왼쪽 아래에서)를 주면 그 자리에 작게.
 */
export function pdfWithText(
  pages: readonly (readonly PdfTextItem[])[],
  o: { noUnicode?: boolean; locked?: boolean; jpg?: { bytes: Uint8Array; width: number; height: number }; pics?: readonly ({ bytes: Uint8Array; width: number; height: number; at?: readonly [number, number, number, number] } | null)[] } = {},
): Uint8Array {
  const chars = [...new Set(pages.flatMap((p) => p.flatMap((i) => [...i.text])))];
  const gid = new Map(chars.map((c, i) => [c, i + 1]));
  const hex4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();
  const uni = (c: string) => Array.from({ length: c.length }, (_, i) => hex4(c.charCodeAt(i))).join('');
  const encoder = new TextEncoder();
  const objs: (string | Uint8Array)[][] = [];
  const stream = (dict: string, body: string | Uint8Array): (string | Uint8Array)[] => [`<< ${dict}/Length ${typeof body === 'string' ? encoder.encode(body).length : body.length} >>\nstream\n`, body, '\nendstream'];
  const cmap = [];
  for (let i = 0; i < chars.length; i += 100) {
    const part = chars.slice(i, i + 100);
    cmap.push(`${part.length} beginbfchar\n${part.map((c) => `<${hex4(gid.get(c) ?? 0)}> <${uni(c)}>`).join('\n')}\nendbfchar`);
  }
  const first = 8;
  objs[1] = ['<< /Type /Catalog /Pages 2 0 R >>'];
  objs[2] = [`<< /Type /Pages /Kids [${pages.map((_, i) => `${first + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`];
  objs[3] = [`<< /Type /Font /Subtype /Type0 /BaseFont /FakeGothic /Encoding /Identity-H /DescendantFonts [4 0 R]${o.noUnicode ? '' : ' /ToUnicode 6 0 R'} >>`];
  objs[4] = [`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /FakeGothic /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /DW 1000 /W [${chars.map((c) => `${gid.get(c)} [${c.charCodeAt(0) < 0x100 ? 500 : 1000}]`).join(' ')}] >>`];
  objs[5] = ['<< /Type /FontDescriptor /FontName /FakeGothic /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>'];
  objs[6] = stream('', `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${cmap.join('\n')}\nendcmap\nend\nend`);
  objs[7] = o.jpg ? stream(`/Type /XObject /Subtype /Image /Width ${o.jpg.width} /Height ${o.jpg.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode `, o.jpg.bytes) : ['<< >>'];
  pages.forEach((items, i) => {
    const n = first + i * 2;
    const pic = o.jpg && i === 0;
    objs[n] = [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >>${pic ? ' /XObject << /Im1 7 0 R >>' : ''} >> /Contents ${n + 1} 0 R >>`];
    const text = items.map((t) => `BT /F1 ${t.size ?? 10} Tf ${t.x} ${t.y} Td <${[...t.text].map((c) => hex4(gid.get(c) ?? 0)).join('')}> Tj ET`).join('\n');
    objs[n + 1] = stream('', `${text}${pic ? '\nq 300 0 0 200 60 60 cm /Im1 Do Q' : ''}`);
  });
  o.pics?.forEach((p, i) => {
    if (!p) return;
    objs.push(stream(`/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode `, p.bytes));
    const n = first + i * 2;
    const text = pages[i].map((t) => `BT /F1 ${t.size ?? 10} Tf ${t.x} ${t.y} Td <${[...t.text].map((c) => hex4(gid.get(c) ?? 0)).join('')}> Tj ET`).join('\n');
    objs[n] = [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> /XObject << /Full ${objs.length - 1} 0 R >> >> /Contents ${n + 1} 0 R >>`];
    const [x, y, w, h] = p.at ?? [0, 0, 595, 842];
    objs[n + 1] = stream('', `q ${w} 0 0 ${h} ${x} ${y} cm /Full Do Q\n${text}`);
  });
  let lock = '';
  if (o.locked) {
    objs.push([`<< /Filter /Standard /V 1 /R 2 /O <${'41'.repeat(32)}> /U <${'42'.repeat(32)}> /P -4 >>`]);
    lock = ` /Encrypt ${objs.length - 1} 0 R /ID [<${'43'.repeat(16)}> <${'43'.repeat(16)}>]`;
  }
  const parts: Uint8Array[] = [];
  let len = 0;
  const push = (s: string | Uint8Array) => {
    const b = typeof s === 'string' ? encoder.encode(s) : s;
    parts.push(b);
    len += b.length;
  };
  push('%PDF-1.4\n');
  const off: number[] = [];
  for (let k = 1; k < objs.length; k++) {
    off[k] = len;
    push(`${k} 0 obj\n`);
    objs[k].forEach(push);
    push('\nendobj\n');
  }
  const xref = len;
  push(`xref\n0 ${objs.length}\n0000000000 65535 f \n${off.slice(1).map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${objs.length} /Root 1 0 R${lock} >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** 줄글(문자열) · 표(글자 칸 배열)를 위에서 아래로 놓은 한 쪽. 표 칸은 130pt 간격(다섯 칸부터는 종이 폭에 맞춰 좁힘) */
export function pdfPage(rows: readonly (string | readonly string[])[], size = 10): PdfTextItem[] {
  return rows.flatMap((r, i) => (typeof r === 'string' ? [{ x: 60, y: 780 - i * 20, text: r, size }] : r.map((text, c) => ({ x: 60 + c * (r.length > 4 ? 480 / r.length : 130), y: 780 - i * 20, text, size })))).filter((t) => t.text !== '');
}
