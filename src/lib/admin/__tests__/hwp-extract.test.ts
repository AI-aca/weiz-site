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
import { HWP_ERROR_TEXT, HWP_LIMITS, HWP_SKIP_LABEL, HWP_WARNING_TEXT, extractHwp, sniffHwp, type HwpSkipKind } from '../hwp-extract.ts';
import { DOC_WARNING_TEXT } from '../doc-extract.ts';
import { maskInput } from '../../ai-guard.ts';
import { toneCheck } from '../../tone.ts';
import { compareTime, cpuCost } from '../../__tests__/linear-time.mjs';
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
  rec,
  fourcc,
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
  // 그림은 워드와 같은 줄로 따로(화면이 "문서 속 그림은 AI 가 읽지 않습니다"로 바꿈 — 관리자 점검 draft-final-1221d G2)
  assert.deepEqual(r.warnings, ['읽지 않은 것: 머리글 · 바닥글, 각주 · 미주.', DOC_WARNING_TEXT.mediaExcluded]);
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
  assert.deepEqual(r.warnings, ['읽지 않은 것: 머리글 · 바닥글, 각주 · 미주.', DOC_WARNING_TEXT.mediaExcluded]);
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

// ── 안전: 표 격자 부풀리기 · 레코드 홍수 · 압축 폭탄 · OLE2 고리 · 문서 전체 상한 · 작업 시간 ──────────

/** 결과 코드 */
async function timed(b: Uint8Array, o: Parameters<typeof extractHwp>[1] = {}) {
  const r = await extractHwp(b, o);
  return { code: r.ok ? 'ok' : r.code, r };
}
/**
 * "빠르게 멈춘다"를 절대 시간(1.5 ~ 3초) 대신 같은 실행에서 견준다: worse 를 읽는 시간이 base 의 maxRatio 배 안.
 * 둘 다 같은 읽기 코드라 함께 느려지는 것은 비로 안 보인다 → budget: 바깥 기준의 몇 배 안인지도 본다(PR 362 채점). 바깥 기준은 글자 훑기. 폭탄은 다른 스레드에서 풀어 벽시계의 비가 튀므로 푼 양으로 따로 본다.
 * 이 PC 에서 잰 배수(2026-12-24): 표 0.4 ~ 2.2(GitHub 3.1) · 고리 0
 */
async function notSlower(base: Uint8Array, worse: Uint8Array, maxRatio: number, budget: number, what: string) {
  const r = await compareTime(() => extractHwp(base), () => extractHwp(worse), { maxRatio, budget });
  console.log(`${what}: ${r.why}`);
  assert.ok(r.ok, `${what}: ${r.why}`);
}

/** 압축에서 풀어 받은 바이트 수와 건 타이머 수(시계를 쓰지 않는다). CPU 시간은 기다리기만 하는 낭비를 못 보므로 타이머를 함께 센다 */
async function inflated(b: Uint8Array): Promise<{ code: string; bytes: number; timers: number }> {
  const proto = ReadableStreamDefaultReader.prototype;
  const { read } = proto;
  const { setTimeout: realTimer } = globalThis;
  let bytes = 0;
  let timers = 0;
  proto.read = async function (this: ReadableStreamDefaultReader) {
    const got = await read.call(this);
    bytes += (got.value as Uint8Array | undefined)?.byteLength ?? 0;
    return got;
  } as typeof read;
  globalThis.setTimeout = ((...a: Parameters<typeof realTimer>) => {
    timers += 1;
    return realTimer(...a);
  }) as typeof realTimer;
  try {
    const { code } = await timed(b, { limits: { millis: 600_000 } });
    return { code, bytes, timers };
  } finally {
    proto.read = read;
    globalThis.setTimeout = realTimer;
  }
}

/** .hwpx: 칸 주소를 (999,199)로 적은 칸 하나짜리 표 n개 */
const hwpxGrid = (n: number, row = 999, col = 199) =>
  hwpx([sec(hp(`<hp:tbl rowCnt="1" colCnt="1"><hp:tr><hp:tc><hp:subList>${hp(t('[가짜]'))}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc></hp:tr></hp:tbl>`.repeat(n)))]);
/** .hwp: 표 머리 줄 · 칸 수 0, 칸 주소 (999,199) 표 n개 */
const hwpGrid = (n: number, row = 999, col = 199) => {
  const one = para(0, [TBL], [table(1, 0, 0, [{ row, col, text: '[가짜]' }])]);
  return hwp([concat(Array.from({ length: n }, () => one))]);
};

test('표 격자 부풀리기: 칸 주소가 터무니없어도 격자는 실제 칸 수만큼 — 표 500개는 읽고, 문서 전체 표 상한을 넘으면 너무 복잡 안내(빠르게)', async () => {
  for (const [name, make] of [['hwpx', hwpxGrid], ['hwp', hwpGrid]] as const) {
    const small = await timed(make(500));
    assert.equal(small.code, 'ok', name);
    // 칸 주소가 (0,0)인 같은 표와 견준다 — 주소만큼 격자를 만들면 수백 배
    await notSlower(make(500, 0, 0), make(500), 4, 10, `${name} 표 500개`);
    if (small.r.ok) {
      assert.equal(small.r.stats.tableCount, 500);
      assert.deepEqual(small.r.blocks[0], { type: 'table', rows: [['[가짜]']] }, '격자는 1×1');
    }
    const big = await timed(make(HWP_LIMITS.tables + 500));
    assert.equal(big.code, 'too_complex', name);
    await notSlower(make(HWP_LIMITS.tables + 500, 0, 0), make(HWP_LIMITS.tables + 500), 4, 10, `${name} 표 상한 넘음`);
  }
});

test('문서 전체 상한: 칸 수 · 격자 크기 합 · 표 수 · 레코드 수를 넘으면 too_complex', async () => {
  const cells = (n: number) => Array.from({ length: n }, (_, i) => ({ row: 0, col: i, text: `[가짜] ${i}` }));
  const wide = hwp([para(0, [TBL], [table(1, 1, 12, cells(12))])]);
  assert.equal((await timed(wide, { limits: { cells: 11 } })).code, 'too_complex');
  assert.equal((await timed(wide, { limits: { cells: 12 } })).code, 'ok');
  // 대각선 칸 5개 → 격자 5×5 = 25칸
  const diag = hwp([para(0, [TBL], [table(1, 5, 5, Array.from({ length: 5 }, (_, i) => ({ row: i, col: i, text: `[가짜] ${i}` })))])]);
  assert.equal((await timed(diag, { limits: { gridCells: 24 } })).code, 'too_complex');
  assert.equal((await timed(diag, { limits: { gridCells: 25 } })).code, 'ok');
  const two = hwp([concat([para(0, [TBL], [table(1, 1, 1, cells(1))]), para(0, [TBL], [table(1, 1, 1, cells(1))])])]);
  assert.equal((await timed(two, { limits: { tables: 1 } })).code, 'too_complex');
  assert.equal((await timed(two, { limits: { tables: 2 } })).code, 'ok');
  // .hwpx 는 XML 나무를 만들기 전에 표 · 칸 태그 수로 먼저 본다
  const x = hwpx([sec(hp(tbl(1, 3, [tc(0, 0, '[가짜] 가') + tc(0, 1, '[가짜] 나') + tc(0, 2, '[가짜] 다')])))]);
  assert.equal((await timed(x, { limits: { cells: 2 } })).code, 'too_complex');
  assert.equal((await timed(x, { limits: { cells: 3 } })).code, 'ok');
  // 미리 세기는 XML 을 읽기(나무 만들기) 전: 뒤에 깨진 태그가 있어도 상한 안내가 먼저
  const before = hwpx([sec(hp(tbl(1, 2, [tc(0, 0, '[가짜] 가') + tc(0, 1, '[가짜] 나')])) + '<hp:p / a>')]);
  assert.equal((await timed(before, { limits: { cells: 1 } })).code, 'too_complex');
  assert.equal((await timed(before)).code, 'corrupt');
  const paras = hwp([concat(Array.from({ length: 10 }, (_, i) => para(0, [`[가짜] ${i}`])))]);
  assert.equal((await timed(paras, { limits: { records: 19 } })).code, 'too_complex');
  assert.equal((await timed(paras, { limits: { records: 20 } })).code, 'ok');
});

test('작업 시간 상한: 넘으면 너무 복잡 안내로 멈춘다', async () => {
  const many = hwp([concat(Array.from({ length: 600 }, (_, i) => para(0, [`[가짜] ${i}번째 문단`])))]);
  assert.equal((await timed(many, { limits: { millis: -1 } })).code, 'too_complex');
  assert.equal((await timed(many)).code, 'ok');
});

/** 레코드 머리를 읽은 수: 읽는 동안만 DataView.getUint32 를 센다(레코드 하나에 머리 한 번 — 시계를 쓰지 않는다) */
async function headsRead(b: Uint8Array): Promise<{ code: string; heads: number }> {
  const real = DataView.prototype.getUint32;
  let heads = 0;
  DataView.prototype.getUint32 = function (this: DataView, ...a: [number, boolean?]) {
    heads += 1;
    return real.apply(this, a);
  };
  try {
    // 바쁜 실행기에서 작업 시간 상한(4초)이 먼저 걸리지 않게 — 여기서는 레코드 상한을 본다
    const { code } = await timed(b, { limits: { millis: 600_000 } });
    return { code, heads };
  } finally {
    DataView.prototype.getUint32 = real;
  }
}

/** 견줄 일(자): 레코드 n 개를 나무 자리로 만들기만 한다 — 읽는 코드와 같은 종류의 일(메모리 만들기)이고, 읽는 코드가 바뀌어도 그대로다 */
const WALK = new Uint8Array(HWP_LIMITS.records * 4 + 4);
function plainWalk(n: number): number {
  const v = new DataView(WALK.buffer);
  let at: object[] = [];
  for (let i = 0; i < n; i++) {
    const h = v.getUint32(i * 4, true);
    at.push({ tag: h & 0x3ff, level: (h >>> 10) & 0x3ff, data: WALK.subarray(i * 4 + 4, i * 4 + 4), kids: [] });
    if (at.length === 1000) at = [];
  }
  return at.length;
}

test('레코드 홍수: 빈 레코드 수십만 개는 흘려 읽다 상한에서 멈춘다(빠르게)', async () => {
  for (const tag of [TAG.paraHeader, 0x20]) {
    const flood = (n: number) => {
      const b = new Uint8Array(n * 4);
      const v = new DataView(b.buffer);
      for (let i = 0; i < n; i++) v.setUint32(i * 4, tag, true);
      return hwp([b]);
    };
    const over = flood(HWP_LIMITS.records + 100_000);
    const more = flood((HWP_LIMITS.records + 100_000) * 4);
    // 한 일의 양: 레코드가 네 배여도 상한까지만 읽는다(여유 1,000 = OLE2 · 파일 머리)
    for (const [b, what] of [[over, '상한 넘음'], [more, '그 네 배']] as const) {
      const r = await headsRead(b);
      assert.equal(r.code, 'too_complex', `태그 ${tag} ${what}`);
      assert.ok(r.heads >= HWP_LIMITS.records && r.heads <= HWP_LIMITS.records + 1000, `태그 ${tag} ${what}: 레코드 머리를 ${r.heads}번 읽음(상한 ${HWP_LIMITS.records})`);
    }
    // 계산이 터무니없이 늘지 않았는지(벽시계가 아니라 이 스레드의 CPU 시간). 자는 같은 수의 레코드를 나무 자리로 만들기만 하는 일이고, 상한을 1/4 로 줄인 읽기와도 견준다.
    // 이 PC(부하 · 작은 메모리 포함) 1.4 ~ 9.2배 · 늘어남 2.5 ~ 4.2(2026-12-25)
    const read = (records: number) => () => extractHwp(over, { limits: { millis: 600_000, records } });
    const full = read(HWP_LIMITS.records);
    const opts = { budget: 30, ruler: () => plainWalk(HWP_LIMITS.records), quarter: read(HWP_LIMITS.records / 4) };
    const c = await cpuCost(full, opts);
    console.log(`태그 ${tag} 레코드 홍수: ${c.why}`);
    assert.ok(c.ok, `태그 ${tag} 레코드 홍수: ${c.why}`);
    if (tag !== TAG.paraHeader) continue;
    // 자가 시험: 일부러 느리게 만들면 떨어진다 — 멈추기 전에 헛일을 더함(자의 40배) · 레코드마다 앞의 것을 다시 봄(제곱)
    const waste = await cpuCost(async () => {
      await full();
      for (let i = 0; i < 40; i++) plainWalk(HWP_LIMITS.records);
    }, { ...opts, rounds: 1, minMs: 1 });
    assert.ok(!waste.ok && waste.cost >= 30, `헛일을 놓침: ${waste.why}`);
    const square = (n: number) => () => {
      let h = 0;
      for (let i = 0; i < n; i++) for (let k = 0; k < i; k++) h = (h * 31 + k) | 0;
      return h;
    };
    const grown = await cpuCost(square(12_000), { budget: Infinity, quarter: square(3000), rounds: 1, minMs: 60 });
    assert.ok(!grown.ok && grown.ratio >= 8, `제곱을 놓침: ${grown.why}`);
  }
});

test('압축 폭탄: 풀면 20MB 를 넘는 본문은 용량 초과로 빠르게 멈춘다', async () => {
  const MB = 1024 * 1024;
  const xbomb = (mb: number) =>
    buildZip([
      { name: 'mimetype', content: 'application/hwp+zip', deflate: false },
      { name: 'Contents/section0.xml', content: sec(hp(t('A'.repeat(mb * MB)))) },
    ]);
  const hbomb = (mb: number) => hwp([new Uint8Array(mb * MB)]);
  for (const [name, bomb] of [['hwpx', xbomb], ['hwp', hbomb]] as const) {
    const b = bomb(25);
    assert.ok(b.length < 200_000);
    // 20MB 에서 멈추면 폭탄이 여섯 배(150MB)여도 푸는 양이 같다. .hwpx 는 ZIP 에 적힌 크기로 풀기 전에 멈춘다
    for (const x of [b, bomb(150)]) {
      const r = await inflated(x);
      assert.equal(r.code, 'too_large', name);
      const most = name === 'hwpx' ? 0 : 21 * MB;
      assert.ok(r.bytes <= most && (name === 'hwpx' || r.bytes > 20 * MB), `${name} 폭탄: ${(r.bytes / MB).toFixed(1)}MB 를 풀었음(상한 ${most / MB}MB)`);
      assert.equal(r.timers, 0, `${name} 폭탄: 타이머로 기다림`);
    }
    // 푼 뒤의 계산이 늘지 않았는지(이 스레드의 CPU 시간). 보통 5 ~ 10배, 부하에서 25배까지 재졌고 잡으려는 낭비(1.5 ~ 2.5초)는 163배부터다
    const c = await cpuCost(() => extractHwp(b, { limits: { millis: 600_000 } }), { budget: 80 });
    console.log(`${name} 폭탄: ${c.why}`);
    assert.ok(c.ok, `${name} 폭탄: ${c.why}`);
  }
});

test('OLE2 FAT 고리: 사슬이 자기 자신으로 돌아오면 손상으로 멈춘다', { timeout: 5000 }, async () => {
  const body = concat(Array.from({ length: 200 }, (_, i) => para(0, [`[가짜] ${i} 번째 문단 고리 시험`])));
  const b = new Uint8Array(hwp([body], { props: 0 }));
  const v = new DataView(b.buffer);
  const at = Buffer.from(b).indexOf(Buffer.from('Section0', 'utf16le'));
  const start = v.getUint32(at + 0x74, true);
  assert.ok(v.getUint32(at + 0x78, true) >= 4096, '큰 스트림(FAT 사슬)이어야 함');
  // FAT 는 첫 칸(머리 뒤 512바이트)에 있다: 사슬 끝을 찾아 처음으로 되돌린다
  const fatAt = (n: number) => 512 + n * 4;
  let s = start;
  while (v.getUint32(fatAt(s), true) !== 0xfffffffe) s = v.getUint32(fatAt(s), true);
  v.setUint32(fatAt(s), start, true);
  const r = await timed(b);
  assert.equal(r.code, 'corrupt');
  await notSlower(b, b, 4, 5, 'OLE2 고리');
});

test('.hwpx 칸 주소가 없으면 읽은 차례대로 · 병합 폭만큼 건너뛴다', async () => {
  const noAddr = (text: string, colSpan = 1) => `<hp:tc><hp:subList>${hp(t(text))}</hp:subList><hp:cellSpan colSpan="${colSpan}" rowSpan="1"/></hp:tc>`;
  const xml = sec(hp(tbl(2, 3, [noAddr('[가짜] 가', 2) + noAddr('[가짜] 나'), noAddr('[가짜] 다') + noAddr('[가짜] 라') + noAddr('[가짜] 마')])));
  const r = await extractHwp(hwpx([xml]));
  assert.deepEqual(r.ok && r.blocks, [{ type: 'table', rows: [['[가짜] 가', '', '[가짜] 나'], ['[가짜] 다', '[가짜] 라', '[가짜] 마']] }]);
});

test('.hwp 메모(마지막 문단 밑 메모 목록) · 바탕쪽 · 수식 · 숨은 설명은 읽지 않고 그 종류를 알린다', async () => {
  const lh = new Uint8Array(47);
  new DataView(lh.buffer).setInt32(0, 1, true);
  const memoUnderLast = concat([para(0, ['[가짜] 마지막 문단']), rec(93, 1, new Uint8Array(4)), rec(TAG.listHeader, 1, lh), para(1, ['[가짜] 메모 글자'])]);
  const r = await extractHwp(hwp([concat([para(0, ['[가짜] 첫 문단']), memoUnderLast])]));
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.ok(!r.text.includes('메모 글자'), r.text);
  assert.deepEqual(r.warnings, ['읽지 않은 것: 메모.']);
  const secd = concat([rec(TAG.ctrlHeader, 1, u32le(fourcc('secd'))), rec(TAG.listHeader, 2, lh), para(2, ['[가짜] 바탕쪽 글자'])]);
  const r2 = await extractHwp(hwp([para(0, [{ ext: 2 }, '[가짜] 본문', { ext: 11 }, { ext: 15 }], [secd, ctrlOnly(1, 'eqed'), ctrlOnly(1, 'tcmt')])]));
  assert.equal(r2.ok, true);
  if (!r2.ok) return;
  assert.equal(r2.text, '[가짜] 본문');
  assert.deepEqual(r2.warnings, ['읽지 않은 것: 숨은 설명, 바탕쪽, 수식.']);
  // .hwpx: 메모 묶음 · 바탕쪽 파일 · 수식
  const x = await extractHwp(
    hwpx([sec(hp(t('[가짜] 본문') + '<hp:equation><hp:script>a+b</hp:script></hp:equation>') + '<hp:memogroup><hp:memo>' + hp(t('[가짜] 메모')) + '</hp:memo></hp:memogroup>')], [
      { name: 'Contents/masterpage0.xml', content: '<masterPage/>' },
    ]),
  );
  assert.deepEqual(x.ok && [x.text, x.warnings], ['[가짜] 본문', ['읽지 않은 것: 메모, 바탕쪽, 수식.']]);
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
  const all = Object.keys(HWP_SKIP_LABEL) as HwpSkipKind[];
  for (const msg of [...Object.values(HWP_ERROR_TEXT), HWP_WARNING_TEXT.skipped(all), HWP_WARNING_TEXT.skipped(['memo'])]) {
    assert.deepEqual(toneCheck({ title: '', summary: '', body: msg }).hits, [], msg);
  }
  for (const code of ['not_hwp', 'old_hwp', 'encrypted', 'distribution', 'corrupt', 'too_large', 'unsupported_browser', 'too_complex'] as const) {
    assert.match(HWP_ERROR_TEXT[code], /PDF로 저장/, code);
  }
});

test('순수성: hwp-extract.ts 에 브라우저 전역 · node: import · 외부 라이브러리가 없다', () => {
  const src = readFileSync(new URL('../hwp-extract.ts', import.meta.url), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(code, /\bfrom\s+['"]node:/);
  assert.doesNotMatch(code, /\bwindow\b|\blocalStorage\b|\bfetch\s*\(|\bsupabase\b/i);
  const imports = [...code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.deepEqual(imports, ['./doc-extract.ts', './hwp5-head.ts', './hwpx-numbering.ts']);
});
