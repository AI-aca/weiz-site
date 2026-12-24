/**
 * 엑셀(.xlsx) · CSV 글자 뽑기(sheet-extract.ts) 단위 시험. 파일은 시험이 직접 만든다(글자는 모두 [가짜]).
 * 실행: node --test src/lib/admin/__tests__/sheet-extract.test.ts
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHEET_ERROR_TEXT, SHEET_WARNING_TEXT, cellNumberText, extractSheet, isPersonHead } from '../sheet-extract.ts';
import { readClassTable } from '../make-from-classes.ts';
import { enc } from './hwp-fixtures.ts';
import { inlineRow, sheetFile } from './sheet-fixtures.ts';

const ok = async (b: Uint8Array) => {
  const r = await extractSheet(b);
  assert.ok(r.ok, r.ok ? '' : r.message);
  return r;
};

test('칸 서식대로 읽는다: 날짜 · 시각 · 쉼표 · 원 · 백분율, 연도가 안 보이는 날짜에 연도를 붙이지 않는다', () => {
  const cases: [string, string, string][] = [
    ['46387', 'yyyy-mm-dd', '2026-12-31'],
    ['46387', 'yyyy"년" m"월" d"일"', '2026-12-31'],
    ['46387', 'm"월" d"일"', '12월 31일'],
    ['46387', 'mm/dd', '12월 31일'],
    ['46387', 'm/d(aaa)', '12월 31일(목)'],
    ['46387', 'aaa', '목'],
    ['46387', 'yyyy-mm', '2026년 12월'],
    ['0.708333333333333', 'h:mm', '17:00'],
    ['0.708333333333333', 'h:mm AM/PM', '17:00'],
    ['0.708333333333333', '[$-412]AM/PM h:mm;@', '17:00'],
    ['46387.75', 'yyyy-mm-dd hh:mm', '2026-12-31 18:00'],
    ['1.0625', '[h]:mm', '25:30'],
    ['0.0625', 'mm:ss', '30:00'],
    ['200000', '#,##0', '200,000'],
    ['200000', '#,##0"원"', '200,000원'],
    ['12', '0"명"', '12명'],
    ['0.15', '0%', '15%'],
    ['1.5', '0.0', '1.5'],
    ['-3', '0', '-3'],
    ['-1200', '#,##0;[Red]-#,##0', '-1,200'],
    ['7', '000', '007'],
    ['0.30000000000000004', 'General', '0.3'],
    ['5', '', '5'],
    ['1200', '_-* #,##0_-;-* #,##0_-;_-* "-"_-;_-@_-', '1,200'],
  ];
  for (const [raw, code, want] of cases) assert.equal(cellNumberText(raw, code), want, `${raw} · ${code}`);
  assert.equal(cellNumberText('44925', 'yyyy-mm-dd', true), '2026-12-31', '1904 방식');
});

test('.xlsx: 앞줄 제목은 문단, 빈 줄 뒤는 다른 표, 시트 이름은 시트가 둘일 때만', async () => {
  const one = await ok(
    sheetFile([
      {
        name: '[가짜] 시간표',
        rows: [
          inlineRow(1, ['[가짜] 겨울 개강 안내']),
          `<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="inlineStr"><is><r><t>시</t></r><r><t>간</t></r><rPh sb="0" eb="1"><t>소리</t></rPh></is></c><c r="C2" t="inlineStr"><is><t>개강</t></is></c></row>`,
          `<row r="3"><c r="A3" t="inlineStr"><is><t>기초반</t></is></c><c r="B3" s="1"><v>0.708333333333333</v></c><c r="C3" s="2"><v>46387</v></c></row>`,
          inlineRow(6, ['장소', '[가짜] 3층']),
        ],
      },
    ], { shared: ['반'] }),
  );
  assert.equal(one.text, '[가짜] 겨울 개강 안내\n\n| 반 | 시간 | 개강 |\n| --- | --- | --- |\n| 기초반 | 17:00 | 2026-12-31 |\n\n| 장소 | [가짜] 3층 |\n| --- | --- |');
  assert.equal(one.stats.sheetCount, 1);
  assert.deepEqual(one.warnings, []);
  const twoSheets = await ok(sheetFile([{ name: '초등', rows: [inlineRow(1, ['가', '나'])] }, { name: '중등', rows: [inlineRow(1, ['다', '라'])] }]));
  assert.match(twoSheets.text, /^## 초등\n\n\| 가 \| 나 \|[\s\S]+## 중등\n\n\| 다 \| 라 \|/);
});

test('.xlsx: 숨긴 시트 · 줄 · 열은 읽지 않고 알린다(숨긴 연락처가 나가지 않게)', async () => {
  const r = await ok(
    sheetFile([
      { name: '보임', cols: '<cols><col min="3" max="3" hidden="1"/></cols>', rows: [inlineRow(1, ['반', '시간', '숨긴열']), inlineRow(2, ['숨긴줄', '숨긴줄'], 'hidden="1"'), inlineRow(3, ['기초반', '17:00', '숨긴열'])] },
      { name: '숨김', state: 'hidden', rows: [inlineRow(1, ['숨긴시트'])] },
    ]),
  );
  assert.doesNotMatch(r.text, /숨긴|숨김/);
  assert.match(r.text, /\| 반 \| 시간 \|\n\| --- \| --- \|\n\| 기초반 \| 17:00 \|/, '숨긴 줄에서 표가 갈라짐');
  assert.deepEqual(r.warnings, [SHEET_WARNING_TEXT.hidden(['시트', '줄', '열'])]);
});

test('학생 이름 · 연락처 열은 빼고 알린다. 반 이름 · 대상 학부모 · 센터 전화는 그대로', async () => {
  const r = await ok(sheetFile([{ name: 's', rows: [inlineRow(1, ['번호', '이름', '학교', '학부모 연락처']), inlineRow(2, ['1', '[가짜]갑돌', '[가짜]초', '010-0000-0000']), inlineRow(3, ['2', '[가짜]갑순', '[가짜]초', '010-0000-0001'])] }]));
  assert.doesNotMatch(r.text, /갑돌|갑순|010/);
  assert.match(r.text, /\| 번호 \| 학교 \|/);
  assert.deepEqual(r.warnings, [SHEET_WARNING_TEXT.person(['이름', '학부모 연락처'])]);
  // 세로 신청서: 이름 줄만 뺀다
  const form = await ok(enc.encode('이름,[가짜]갑돌\n연락처,[가짜]번호\n과목,수학\n요일,화'));
  assert.doesNotMatch(form.text, /갑돌|번호/);
  assert.match(form.text, /과목 \| 수학/);
  const keep = await ok(enc.encode('일시,2월 14일\n대상,학부모\n연락처,02-0000-0000\n장소,[가짜] 3층'));
  for (const w of ['대상 | 학부모', '연락처 | 02-0000-0000', '장소 | [가짜] 3층']) assert.ok(keep.text.includes(w), w);
  assert.deepEqual(keep.warnings, []);
  for (const w of ['이름', '성 명', '학생 이름', '보호자 연락처', '전화번호', '생년월일']) assert.ok(isPersonHead(w), w);
  for (const w of ['반 이름', '과목', '강사', '센터 연락처', '학년', '학교', '문의 전화', '모집']) assert.ok(!isPersonHead(w), w);
  // 이름만 있는 명단은 아예 넣지 않는다
  const only = await extractSheet(enc.encode('이름,연락처\n[가짜]갑돌,[가짜]번호'));
  assert.ok(!only.ok && only.code === 'only_person');
});

test('세로로 합친 칸은 합친 줄마다 같은 글 — 프로그램 반 읽기까지 이어진다', async () => {
  const r = await ok(
    sheetFile([
      { name: 's', merges: ['A2:A3'], rows: [inlineRow(1, ['학년', '반', '과목', '요일', '시간']), inlineRow(2, ['초5', '가반', '수학', '화', '17:00~19:00']), inlineRow(3, ['', '나반', '수학', '목', '17:00~19:00'])] },
    ]),
  );
  assert.match(r.text, /\| 초5 \| 나반 \|/);
  const c = readClassTable(r.text, { base: '2026-12-24' });
  assert.deepEqual(c?.classes.map((x) => [x.grade.value, x.days.value]), [['초5', ['화']], ['초5', ['목']]]);
});

test('CSV: 따옴표 · 칸 안 줄바꿈 · 한글 완성형 · 탭', async () => {
  const r = await ok(enc.encode('반,안내\r\n"가,반","첫 줄\n둘째 줄 ""새"""\r\n'));
  assert.match(r.text, /\| 가,반 \| 첫 줄 \/ 둘째 줄 "새" \|/);
  assert.match((await ok(enc.encode('반\t시간\n가반\t17:00'))).text, /\| 가반 \| 17:00 \|/);
  // "겨울,휴원" CP949
  assert.match((await ok(Uint8Array.from([0xb0, 0xdc, 0xbf, 0xef, 0x2c, 0xc8, 0xde, 0xbf, 0xf8]))).text, /\| 겨울 \| 휴원 \|/);
});

test('못 읽는 파일: 암호 · 옛 형식 · 엑셀 아닌 ZIP · 빈 파일 · 칸 수만 개는 까닭을 말한다', async () => {
  const code = async (b: Uint8Array) => {
    const r = await extractSheet(b);
    return r.ok ? 'ok' : r.code;
  };
  assert.equal(await code(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), 'old_or_locked');
  assert.equal(await code(new Uint8Array(0)), 'empty_file');
  assert.equal(await code(Uint8Array.from([0x50, 0x4b, 1, 2, 3])), 'corrupt');
  assert.equal(await code(sheetFile([{ name: 's', rows: [] }])), 'empty_document');
  assert.equal(await code(enc.encode('가,나\n'.repeat(30_000))), 'too_complex');
  assert.match(SHEET_ERROR_TEXT.old_or_locked, /\.xlsx 로 저장해 올려 주세요/);
});

test('그림 · 차트 · 메모는 있을 때만 읽지 않은 것으로 알린다', async () => {
  const r = await ok(sheetFile([{ name: 's', rows: [inlineRow(1, ['가', '나'])] }], { extra: ['xl/media/image1.png', 'xl/charts/chart1.xml', 'xl/comments1.xml'] }));
  assert.deepEqual(r.warnings, [SHEET_WARNING_TEXT.skipped(['그림', '차트', '메모'])]);
});
