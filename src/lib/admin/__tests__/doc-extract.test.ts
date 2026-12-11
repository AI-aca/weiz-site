/**
 * 브라우저 .docx 구조 뽑기(doc-extract.ts) 단위 시험(입력 쉽게 W-G).
 *
 * Node 환경에서 실제 미니 .docx(ZIP + word/document.xml + word/styles.xml + word/numbering.xml) 바이트를
 * 동적으로 생성해 전수 검증한다(외부 파일 · 실제 학원 자료 일절 사용 금지, 모두 [가짜] 자료).
 *
 * 실행: node --test src/lib/admin/__tests__/doc-extract.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import {
  DOC_ERROR_TEXT,
  DOC_LIMITS,
  DOC_WARNING_TEXT,
  decodeXmlEntities,
  extractDocx,
} from '../doc-extract.ts';
import { maskInput } from '../../ai-guard.ts';
import { toneCheck } from '../../tone.ts';

// ── 미니 ZIP 빌더 (시험 전용) ─────────────────────────

interface FakeZipFile {
  name: string;
  content: string | Uint8Array;
  method?: number;
  /** Data Descriptor 흉내: LFH 의 크기를 0으로 기록하고 CD 에만 실제 크기를 적음 */
  dataDescriptor?: boolean;
  /** 테스트용: CD 의 uncompressedSize 를 조작(ZIP Bomb 헤더 위조 테스트) */
  spoofUncompressedSize?: number;
  /** 테스트용: 이미 압축된 원시 페이로드를 그대로 넣음 */
  rawPayload?: Uint8Array;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files: readonly FakeZipFile[], zipComment = ''): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const raw = typeof f.content === 'string' ? enc.encode(f.content) : f.content;
    const method = f.method ?? 0;
    const payload =
      f.rawPayload ?? (method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw);
    const crc = crc32(raw);
    const uncompressedSize = f.spoofUncompressedSize ?? raw.byteLength;
    const compressedSize = payload.byteLength;
    const flags = f.dataDescriptor ? 0x0008 : 0x0000;

    // Local File Header (30 + nameLen)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, f.dataDescriptor ? 0 : crc, true);
    lv.setUint32(18, f.dataDescriptor ? 0 : compressedSize, true);
    lv.setUint32(22, f.dataDescriptor ? 0 : uncompressedSize, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 + nameLen)
    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compressedSize, true);
    cv.setUint32(24, uncompressedSize, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);

    localParts.push(lfh, payload);
    cdParts.push(cd);
    offset += lfh.byteLength + payload.byteLength;
  }

  const cdOffset = offset;
  const cdSize = cdParts.reduce((s, p) => s + p.byteLength, 0);
  const commentBytes = enc.encode(zipComment);

  const eocd = new Uint8Array(22 + commentBytes.length);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, commentBytes.length, true);
  eocd.set(commentBytes, 22);

  const total = offset + cdSize + eocd.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of [...localParts, ...cdParts, eocd]) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return out;
}

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const docXml = (bodyInner: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W_NS}><w:body>${bodyInner}</w:body></w:document>`;

// ── 기본 추출: Stored & Deflate ──────────────────────

test('Stored(method 0) · Deflate(method 8) · Data Descriptor .docx 모두 동일하게 추출한다', async () => {
  const xml = docXml(`
    <w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>[가짜] 봄학기 수학 운영안</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1. 개설 반 안내</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>중등 심화 과정</w:t></w:r></w:p>
    <w:p><w:r><w:t>주 2회 수업으로 진행합니다.</w:t></w:r></w:p>
  `);

  const stored = buildZip([{ name: 'word/document.xml', content: xml, method: 0 }]);
  const deflated = buildZip([{ name: 'word/document.xml', content: xml, method: 8 }], 'ZIP 주석 테스트');
  const withDd = buildZip([{ name: 'word/document.xml', content: xml, method: 8, dataDescriptor: true }]);

  for (const buf of [stored, deflated, withDd]) {
    const r = await extractDocx(buf);
    assert.equal(r.ok, true);
    if (!r.ok) continue;
    assert.equal(r.stats.headingCount, 3);
    assert.equal(r.stats.paragraphCount, 1);
    assert.equal(r.stats.tableCount, 0);
    assert.equal(r.stats.truncated, false);
    assert.deepEqual(r.blocks, [
      { type: 'heading', level: 1, text: '[가짜] 봄학기 수학 운영안' },
      { type: 'heading', level: 1, text: '1. 개설 반 안내' },
      { type: 'heading', level: 2, text: '중등 심화 과정' },
      { type: 'paragraph', text: '주 2회 수업으로 진행합니다.' },
    ]);
    assert.equal(
      r.text,
      '# [가짜] 봄학기 수학 운영안\n\n# 1. 개설 반 안내\n\n## 중등 심화 과정\n\n주 2회 수업으로 진행합니다.',
    );
  }

  // ArrayBuffer 입력도 지원
  const ab = new ArrayBuffer(deflated.byteLength);
  new Uint8Array(ab).set(deflated);
  const fromAb = await extractDocx(ab);
  assert.equal(fromAb.ok, true);
});

// ── styles.xml 매핑(outlineLvl · name · basedOn) & 직접 outlineLvl ──

test('styles.xml 의 outlineLvl · name · basedOn 상속과 문단 직접 outlineLvl 을 제목 단계로 보존한다', async () => {
  const styles = `<?xml version="1.0" encoding="UTF-8"?>
    <w:styles ${W_NS}>
      <w:style w:type="paragraph" w:styleId="CustomH1">
        <w:name w:val="Custom Section"/>
        <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
      </w:style>
      <w:style w:type="paragraph" w:styleId="CustomH2">
        <w:name w:val="heading 2"/>
      </w:style>
      <w:style w:type="paragraph" w:styleId="CustomChild">
        <w:name w:val="Child Style"/>
        <w:basedOn w:val="CustomH2"/>
      </w:style>
      <w:style w:type="paragraph" w:styleId="CustomH3">
        <w:pPr><w:outlineLvl w:val="4"/></w:pPr>
      </w:style>
    </w:styles>`;

  const xml = docXml(`
    <w:p><w:pPr><w:pStyle w:val="CustomH1"/></w:pPr><w:r><w:t>[가짜] 대제목</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="CustomChild"/></w:pPr><w:r><w:t>상속 중제목</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="CustomH3"/></w:pPr><w:r><w:t>깊은 소제목</w:t></w:r></w:p>
    <w:p><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:r><w:t>직접 아웃라인 제목</w:t></w:r></w:p>
  `);

  const zip = buildZip([
    { name: 'word/document.xml', content: xml, method: 8 },
    { name: 'word/styles.xml', content: styles, method: 8 },
  ]);
  const r = await extractDocx(zip);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.blocks, [
    { type: 'heading', level: 1, text: '[가짜] 대제목' },
    { type: 'heading', level: 2, text: '상속 중제목' },
    { type: 'heading', level: 3, text: '깊은 소제목' },
    { type: 'heading', level: 2, text: '직접 아웃라인 제목' },
  ]);
  assert.equal(r.text, '# [가짜] 대제목\n\n## 상속 중제목\n\n### 깊은 소제목\n\n## 직접 아웃라인 제목');
});

// ── 표 구조: 다열 · 셀 내 줄바꿈 · 가로/세로 병합 · 빈 행/열 · 파이프 이스케이프 ──

test('표(w:tbl): 다열 · 셀 내 여러 문단/줄바꿈 · gridSpan · vMerge · 빈 행/열 정리 · 파이프 이스케이프', async () => {
  const xml = docXml(`
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>반 이름</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>요일</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>시간 | 비고</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>   </w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>[가짜] 심화반</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>화목</w:t></w:r></w:p></w:tc>
        <w:tc>
          <w:p><w:r><w:t>17:00~19:00</w:t><w:br/><w:t>3층 강의실</w:t></w:r></w:p>
          <w:p><w:r><w:t>교재 지참</w:t></w:r></w:p>
        </w:tc>
        <w:tc><w:p/></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>
        <w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>보강 일정 별도 안내</w:t></w:r></w:p></w:tc>
        <w:tc><w:p/></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>   </w:t></w:r></w:p></w:tc>
        <w:tc><w:p/></w:tc>
        <w:tc><w:p/></w:tc>
        <w:tc><w:p/></w:tc>
      </w:tr>
    </w:tbl>
  `);

  const r = await extractDocx(buildZip([{ name: 'word/document.xml', content: xml, method: 8 }]));
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.stats.tableCount, 1);
  assert.equal(r.blocks.length, 1);
  assert.equal(r.blocks[0].type, 'table');
  if (r.blocks[0].type === 'table') {
    // 4번째 빈 열과 4번째 빈 행이 정리되어 3행 × 3열
    assert.deepEqual(r.blocks[0].rows, [
      ['반 이름', '요일', '시간 | 비고'],
      ['[가짜] 심화반', '화목', '17:00~19:00\n3층 강의실\n교재 지참'],
      ['', '보강 일정 별도 안내', ''],
    ]);
  }
  assert.equal(
    r.text,
    [
      '| 반 이름 | 요일 | 시간 \\| 비고 |',
      '| --- | --- | --- |',
      '| [가짜] 심화반 | 화목 | 17:00~19:00 / 3층 강의실 / 교재 지참 |',
      '|  | 보강 일정 별도 안내 |  |',
    ].join('\n'),
  );
});

// ── 목록 · 탭 · 줄바꿈 · 추적 변경(del) · 필드 코드 · sdt ──

test('목록(순서 · 글머리표 · 중첩) · 탭 · 줄바꿈 · 삭제 추적 제외 · 콘텐츠 컨트롤(sdt)', async () => {
  const numbering = `<?xml version="1.0" encoding="UTF-8"?>
    <w:numbering ${W_NS}>
      <w:abstractNum w:abstractNumId="1">
        <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>
        <w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl>
      </w:abstractNum>
      <w:abstractNum w:abstractNumId="2">
        <w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl>
      </w:abstractNum>
      <w:num w:numId="10"><w:abstractNumId w:val="1"/></w:num>
      <w:num w:numId="20"><w:abstractNumId w:val="2"/></w:num>
    </w:numbering>`;

  const xml = docXml(`
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="10"/></w:numPr></w:pPr><w:r><w:t>[가짜] 준비물</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="10"/></w:numPr></w:pPr><w:r><w:t>필기도구</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="20"/></w:numPr></w:pPr><w:r><w:t>첫째 단계</w:t></w:r></w:p>
    <w:p>
      <w:r><w:t>앞</w:t><w:tab/><w:t>뒤</w:t><w:br/><w:t>다음 줄</w:t></w:r>
      <w:del><w:r><w:delText>삭제된 글</w:delText></w:r></w:del>
      <w:r><w:instrText>HYPERLINK "https://example.com"</w:instrText></w:r>
    </w:p>
    <w:sdt><w:sdtContent><w:p><w:r><w:t>컨트롤 안 문단</w:t></w:r></w:p></w:sdtContent></w:sdt>
  `);

  const r = await extractDocx(
    buildZip([
      { name: 'word/document.xml', content: xml, method: 8 },
      { name: 'word/numbering.xml', content: numbering, method: 8 },
    ]),
  );
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.blocks, [
    { type: 'list_item', text: '[가짜] 준비물', level: 0, ordered: false },
    { type: 'list_item', text: '필기도구', level: 1, ordered: false },
    { type: 'list_item', text: '첫째 단계', level: 0, ordered: true },
    { type: 'paragraph', text: '앞 뒤\n다음 줄' },
    { type: 'paragraph', text: '컨트롤 안 문단' },
  ]);
  assert.equal(
    r.text,
    '- [가짜] 준비물\n  - 필기도구\n1. 첫째 단계\n\n앞 뒤\n다음 줄\n\n컨트롤 안 문단',
  );
  assert.ok(!r.text.includes('삭제된 글'));
  assert.ok(!r.text.includes('HYPERLINK'));
});

// ── XML 엔티티 디코딩 & XXE 차단 ──────────────────────

test('XML 엔티티(기본 5종 · 10진 · 16진) 정확히 복원하고 외부 엔티티(XXE)는 해석하지 않는다', async () => {
  assert.equal(
    decodeXmlEntities('&amp; &lt;tag&gt; &quot;인용&quot; &apos;단일&apos; &#44032; &#xB098; &#x1F4D8; &unknown;'),
    '& <tag> "인용" \'단일\' 가 나 📘 &unknown;',
  );

  const xxeXml = `<?xml version="1.0" encoding="UTF-8"?>
    <!DOCTYPE foo [
      <!ENTITY xxe SYSTEM "file:///etc/passwd">
    ]>
    <w:document ${W_NS}>
      <w:body>
        <!-- 주석 내용은 무시 -->
        <w:p><w:r><w:t>[가짜] 수학 &amp; 과학 &lt;초등&gt; &#44032;&#xB098; &xxe;</w:t></w:r></w:p>
      </w:body>
    </w:document>`;

  const r = await extractDocx(buildZip([{ name: 'word/document.xml', content: xxeXml, method: 0 }]));
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.text, '[가짜] 수학 & 과학 <초등> 가나 &xxe;');
  assert.ok(!r.text.includes('주석 내용'));
});

// ── 머리글 · 바닥글 · 이미지 제외 및 안내 ─────────────

test('머리글(header1.xml) · 바닥글(footer1.xml) · 이미지(word/media)는 읽지 않고 경고로 알린다', async () => {
  const xml = docXml('<w:p><w:r><w:t>[가짜] 본문 내용만 추출합니다.</w:t></w:r></w:p>');
  const headerXml = `<w:hdr ${W_NS}><w:p><w:r><w:t>머리글 기관명 로고</w:t></w:r></w:p></w:hdr>`;
  const footerXml = `<w:ftr ${W_NS}><w:p><w:r><w:t>바닥글 쪽번호 1</w:t></w:r></w:p></w:ftr>`;

  const zip = buildZip([
    { name: 'word/document.xml', content: xml, method: 8 },
    { name: 'word/header1.xml', content: headerXml, method: 8 },
    { name: 'word/footer1.xml', content: footerXml, method: 8 },
    { name: 'word/media/image1.png', content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), method: 0 },
  ]);

  const r = await extractDocx(zip);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.text, '[가짜] 본문 내용만 추출합니다.');
  assert.ok(!r.text.includes('머리글'));
  assert.ok(!r.text.includes('바닥글'));
  assert.deepEqual(r.warnings, [
    DOC_WARNING_TEXT.headerFooterExcluded,
    DOC_WARNING_TEXT.mediaExcluded,
  ]);
});

// ── 오류 케이스 전수 ──────────────────────────────────

test('오류 판별: 빈 파일 · 빈 문서 · 손상 ZIP · 일반 파일 · OLE2(암호화/.doc/.hwp) · PDF · HWPX', async () => {
  // 빈 파일
  const empty = await extractDocx(new Uint8Array(0));
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.equal(empty.code, 'empty_file');

  // 빈 문서(글자 없는 document.xml)
  const emptyDoc = await extractDocx(
    buildZip([{ name: 'word/document.xml', content: docXml('<w:p><w:r><w:t>   </w:t></w:r></w:p>') }]),
  );
  assert.equal(emptyDoc.ok, false);
  if (!emptyDoc.ok) assert.equal(emptyDoc.code, 'empty_document');

  // OLE2 (암호화된 docx / .doc / .hwp)
  const ole2 = await extractDocx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]));
  assert.equal(ole2.ok, false);
  if (!ole2.ok) assert.equal(ole2.code, 'unsupported_ole2');

  // PDF
  const pdf = await extractDocx(new TextEncoder().encode('%PDF-1.7\n1 0 obj\n'));
  assert.equal(pdf.ok, false);
  if (!pdf.ok) assert.equal(pdf.code, 'unsupported_pdf');

  // HWPX
  const hwpx = await extractDocx(
    buildZip([
      { name: 'mimetype', content: 'application/hwp+zip' },
      { name: 'Contents/section0.xml', content: '<hs:sec/>' },
    ]),
  );
  assert.equal(hwpx.ok, false);
  if (!hwpx.ok) assert.equal(hwpx.code, 'unsupported_hwp');

  // document.xml 없는 일반 ZIP
  const plainZip = await extractDocx(buildZip([{ name: 'readme.txt', content: 'hello' }]));
  assert.equal(plainZip.ok, false);
  if (!plainZip.ok) assert.equal(plainZip.code, 'not_docx');

  // 일반 텍스트 파일
  const plainText = await extractDocx(new TextEncoder().encode('그냥 텍스트 파일입니다. '.repeat(3)));
  assert.equal(plainText.ok, false);
  if (!plainText.ok) assert.equal(plainText.code, 'not_docx');

  // 손상 ZIP (PK 헤더만 있고 EOCD 없음)
  const corruptPk = await extractDocx(new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array(40).fill(0)]));
  assert.equal(corruptPk.ok, false);
  if (!corruptPk.ok) assert.equal(corruptPk.code, 'corrupt_zip');

  // 손상 Deflate 페이로드
  const badDeflate = await extractDocx(
    buildZip([
      {
        name: 'word/document.xml',
        content: 'x',
        method: 8,
        rawPayload: new Uint8Array([0xff, 0xff, 0xff, 0xff]),
      },
    ]),
  );
  assert.equal(badDeflate.ok, false);
  if (!badDeflate.ok) assert.equal(badDeflate.code, 'corrupt_zip');

  // 미지원 압축 방식(method 99)
  const badMethod = await extractDocx(
    buildZip([{ name: 'word/document.xml', content: docXml('<w:p><w:r><w:t>a</w:t></w:r></w:p>'), method: 99 }]),
  );
  assert.equal(badMethod.ok, false);
  if (!badMethod.ok) assert.equal(badMethod.code, 'unsupported_method');
});

// ── 손상 XML 태그: 무한 루프 없이 즉시 corrupt_zip ──────

test('손상 XML 여는 태그(홀로 선 / · 이름 없는 속성)는 무한 루프 없이 즉시 corrupt_zip 을 돌려준다', async () => {
  const brokenTags = [
    '<w:p / a></w:p>',
    '<w:p /a></w:p>',
    '<w:p a="1" / b="2"></w:p>',
    '<w:p/ ></w:p>',
    '<w:p =x></w:p>',
  ];
  for (const tag of brokenTags) {
    const started = Date.now();
    const result = await extractDocx(
      buildZip([{ name: 'word/document.xml', content: docXml(`${tag}<w:p><w:r><w:t>본문</w:t></w:r></w:p>`) }]),
    );
    assert.ok(Date.now() - started < 1000, `손상 태그 ${tag} 처리가 1초 안에 끝나야 한다`);
    assert.equal(result.ok, false, `손상 태그 ${tag} 는 실패해야 한다`);
    if (!result.ok) assert.equal(result.code, 'corrupt_zip', `손상 태그 ${tag} 는 corrupt_zip`);
  }

  // 정상 자기 닫힘 태그와 속성 사이 공백은 그대로 통과한다
  const okDoc = await extractDocx(
    buildZip([
      {
        name: 'word/document.xml',
        content: docXml('<w:p ><w:pPr ><w:jc w:val="left" /></w:pPr><w:r><w:t xml:space = "preserve">정상</w:t></w:r></w:p>'),
      },
    ]),
  );
  assert.equal(okDoc.ok, true);
  if (okDoc.ok) assert.match(okDoc.text, /정상/);
});

// ── 안전 제한: 10MB 초과 · 엔트리 수 초과 · ZIP Bomb ──

test('안전 제한: 10MB 초과 · ZIP 엔트리 수 초과 · ZIP Bomb(헤더 위조 및 실제 팽창) 즉시 차단', async () => {
  // 10MB + 1바이트
  const over10mb = new Uint8Array(DOC_LIMITS.maxFileBytes + 1);
  const rSize = await extractDocx(over10mb);
  assert.equal(rSize.ok, false);
  if (!rSize.ok) assert.equal(rSize.code, 'file_too_large');

  // 엔트리 수 상한 초과(옵션으로 5개 제한 테스트)
  const manyFiles = Array.from({ length: 6 }, (_, i) => ({
    name: i === 0 ? 'word/document.xml' : `word/extra${i}.xml`,
    content: i === 0 ? docXml('<w:p><w:r><w:t>a</w:t></w:r></w:p>') : '<x/>',
  }));
  const rEntries = await extractDocx(buildZip(manyFiles), { maxEntries: 5 });
  assert.equal(rEntries.ok, false);
  if (!rEntries.ok) assert.equal(rEntries.code, 'too_many_entries');

  // ZIP Bomb 1: 헤더에 선언된 압축 해제 크기가 상한 초과
  const bombHeader = buildZip([
    {
      name: 'word/document.xml',
      content: docXml('<w:p><w:r><w:t>a</w:t></w:r></w:p>'),
      method: 8,
      spoofUncompressedSize: DOC_LIMITS.maxXmlBytes + 1,
    },
  ]);
  const rBomb1 = await extractDocx(bombHeader);
  assert.equal(rBomb1.ok, false);
  if (!rBomb1.ok) assert.equal(rBomb1.code, 'xml_too_large');

  // ZIP Bomb 2: 헤더 uncompressedSize 를 100바이트로 속였지만 실제 Deflate 해제 시 500KB 로 팽창(maxXmlBytes=64KB 로 차단 확인)
  const bigXml = docXml(`<w:p><w:r><w:t>${'가'.repeat(200_000)}</w:t></w:r></w:p>`);
  const bombStream = buildZip([
    {
      name: 'word/document.xml',
      content: bigXml,
      method: 8,
      spoofUncompressedSize: 100,
    },
  ]);
  // 압축된 파일 자체는 매우 작음(수 KB)
  assert.ok(bombStream.byteLength < 10_000);
  const rBomb2 = await extractDocx(bombStream, { maxXmlBytes: 64 * 1024 });
  assert.equal(rBomb2.ok, false);
  if (!rBomb2.ok) assert.equal(rBomb2.code, 'xml_too_large');
});

// ── 미지원 브라우저 & inflateRaw 주입 ─────────────────

test('DecompressionStream 미지원 브라우저에서 unsupported_browser 반환 및 inflateRaw 주입 동작', async () => {
  const xml = docXml('<w:p><w:r><w:t>[가짜] 압축 해제 테스트</w:t></w:r></w:p>');
  const zip = buildZip([{ name: 'word/document.xml', content: xml, method: 8 }]);

  // 1. inflateRaw 주입
  let called = 0;
  const rInjected = await extractDocx(zip, {
    inflateRaw: async (compressed) => {
      called++;
      // Node zlib 로 해제(외부 주입 시뮬레이션)
      const { inflateRawSync } = await import('node:zlib');
      return new Uint8Array(inflateRawSync(compressed));
    },
  });
  assert.equal(called, 1);
  assert.equal(rInjected.ok, true);
  if (rInjected.ok) assert.equal(rInjected.text, '[가짜] 압축 해제 테스트');

  // 2. DecompressionStream 미지원 환경 시뮬레이션
  const orig = globalThis.DecompressionStream;
  try {
    (globalThis as unknown as { DecompressionStream: unknown }).DecompressionStream = undefined;
    const rNoStream = await extractDocx(zip);
    assert.equal(rNoStream.ok, false);
    if (!rNoStream.ok) assert.equal(rNoStream.code, 'unsupported_browser');
  } finally {
    (globalThis as unknown as { DecompressionStream: unknown }).DecompressionStream = orig;
  }
});

// ── 긴 문서(13,000자 이상) 처리 ───────────────────────

test('긴 문서(13,000자 이상): truncated 플래그 · 원문 글자 수 · 잘림 경고 · 서로게이트 쌍 보호', async () => {
  // 13,500자 이상 가짜 문단 생성
  const para = '[가짜] 수학 탐구 수업 안내 문장입니다. '.repeat(25); // 약 575자
  const paras = Array.from({ length: 26 }, (_, i) => `<w:p><w:r><w:t>${i + 1}. ${para}</w:t></w:r></w:p>`).join('');
  const zip = buildZip([{ name: 'word/document.xml', content: docXml(paras), method: 8 }]);

  const r = await extractDocx(zip);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.stats.truncated, true);
  assert.ok(r.stats.charCount >= 13_000, `charCount=${r.stats.charCount}`);
  assert.ok(r.text.length <= DOC_LIMITS.maxOutputChars);
  assert.ok(r.warnings.some((w) => w.includes('앞부분') && w.includes('12,000')));

  // 서로게이트 쌍 경계에서 자를 때 깨진 코드 유닛이 남지 않음
  const emojiDoc = docXml(`<w:p><w:r><w:t>${'가'.repeat(9)}📘다</w:t></w:r></w:p>`);
  const rEmoji = await extractDocx(buildZip([{ name: 'word/document.xml', content: emojiDoc }]), {
    maxOutputChars: 10,
  });
  assert.equal(rEmoji.ok, true);
  if (rEmoji.ok) {
    assert.equal(rEmoji.stats.truncated, true);
    assert.equal(rEmoji.text, '가'.repeat(9));
  }
});

// ── maskInput 연동 · 말투 기준 · 순수성 검증 ──────────

test('maskInput 연동: 추출된 텍스트의 연락처 · 이메일 · 학생 이름이 정상 가려진다', async () => {
  const xml = docXml(
    '<w:p><w:r><w:t>[가짜] 김다라 학생이 참여합니다. 연락처 010-1234-5678, fake@example.com</w:t></w:r></w:p>',
  );
  const r = await extractDocx(buildZip([{ name: 'word/document.xml', content: xml, method: 8 }]));
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const masked = maskInput(r.text);
  assert.ok(!masked.text.includes('010-1234-5678'));
  assert.ok(!masked.text.includes('fake@example.com'));
  assert.ok(!masked.text.includes('김다라'));
  assert.ok(masked.masked >= 3);
});

test('오류 · 경고 문구는 모두 말투 기준(toneCheck) 위반 0이다', () => {
  const messages = [
    ...Object.values(DOC_ERROR_TEXT),
    DOC_WARNING_TEXT.headerFooterExcluded,
    DOC_WARNING_TEXT.mediaExcluded,
    DOC_WARNING_TEXT.truncated(12_000, 15_000),
  ];
  for (const msg of messages) {
    const check = toneCheck({ title: '', summary: '', body: msg });
    assert.deepEqual(check.hits, [], `말투 위반: ${msg} -> ${JSON.stringify(check.hits)}`);
  }
});

test('순수성: doc-extract.ts 코드에 브라우저 전역(window/fetch/localStorage/supabase) · node: import 가 없다', () => {
  const src = readFileSync(new URL('../doc-extract.ts', import.meta.url), 'utf8');
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(codeOnly, /\bfrom\s+['"]node:/);
  assert.doesNotMatch(codeOnly, /\bwindow\b/);
  assert.doesNotMatch(codeOnly, /\bdocument\.(?!xml\b)/);
  assert.doesNotMatch(codeOnly, /\blocalStorage\b/);
  assert.doesNotMatch(codeOnly, /\bfetch\s*\(/);
  assert.doesNotMatch(codeOnly, /\bsupabase\b/i);
});
