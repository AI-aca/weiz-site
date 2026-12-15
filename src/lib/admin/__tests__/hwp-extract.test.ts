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
import { readFileSync } from 'node:fs';
import { HWP_ERROR_TEXT, HWP_WARNING_TEXT, extractHwp, sniffHwp } from '../hwp-extract.ts';
import { DOC_WARNING_TEXT } from '../doc-extract.ts';
import { maskInput } from '../../ai-guard.ts';
import { toneCheck } from '../../tone.ts';
import {
  buildZip,
  concat,
  sec,
  hp,
  t,
  tc,
  tbl,
  hwpx,
  TAG,
  u32le,
  TBL,
  para,
  table,
  textBox,
  ctrlOnly,
  fileHeader,
  buildCfb,
  hwp,
} from './hwp-fixtures.ts';

const enc = new TextEncoder();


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
