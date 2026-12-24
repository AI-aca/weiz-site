/**
 * 엑셀(.xlsx) · CSV 글자 뽑기(sheet-extract.ts) 단위 시험. 파일은 시험이 직접 만든다(글자는 모두 [가짜]).
 * 실행: node --test src/lib/admin/__tests__/sheet-extract.test.ts
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as sheet from '../sheet-extract.ts';
import { isPersonHead } from '../sheet-people.ts';
import { readClassTable } from '../make-from-classes.ts';
import { enc } from './hwp-fixtures.ts';
import { inlineRow, sheetFile } from './sheet-fixtures.ts';

const { SHEET_ERROR_TEXT, SHEET_WARNING_TEXT, cellNumberText, extractSheet } = sheet;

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
      { name: '매우', state: 'veryHidden', rows: [inlineRow(1, ['숨긴시트 둘'])] },
    ]),
  );
  assert.doesNotMatch(r.text, /숨긴|숨김/);
  assert.match(r.text, /\| 반 \| 시간 \|\n\| --- \| --- \|\n\| 기초반 \| 17:00 \|/, '숨긴 줄에서 표가 갈라짐');
  assert.deepEqual(r.warnings, [SHEET_WARNING_TEXT.hidden(['시트', '줄', '열'])]);
});

/** 지어낸 이름(어느 파일에서도 가져오지 않음) */
const KID = /박다솜|최도담|이가온|정마루|김솔|남궁가온|\[가짜\]갑돌/;
const csv = (rows: readonly (readonly string[])[]) => enc.encode(rows.map((r) => r.map((c) => (/[,\n]/.test(c) ? `"${c}"` : c)).join(',')).join('\n'));
/** 줄은 / 로, 칸은 | 로 적은 표("//" = 빈 줄) */
const t = (text: string) => csv(text.split('/').map((r) => r.split('|')));

/**
 * 화면에서 확정한 것과 같은 길: 미리 체크된 열 + tick 으로 더 체크한 열 − untick 으로 푼 열만 뺀 글.
 * (고치기 전 코드에는 고르기가 없어 저절로 뺀 글을 그대로 견준다 — 단언으로 떨어지게)
 */
async function sentBy(b: Uint8Array, tick: readonly string[] = [], untick: readonly string[] = []) {
  const r = await extractSheet(b);
  assert.ok(r.ok, r.ok ? '' : r.message);
  if (!sheet.applyPeople) return { text: r.text, asks: [] as string[], warnings: r.warnings, before: r.text };
  const asks = r.people.map((c) => `${c.head || '(머리 없음)'}${c.sure ? '✓' : '?'}`);
  const drop = r.people.filter((c) => (c.sure || tick.includes(c.head)) && !untick.includes(c.head));
  const out = sheet.applyPeople(r.draft, drop, 40_000);
  return { text: out.ok ? out.text : `(${out.code})`, asks, warnings: out.ok ? out.warnings : [], before: r.text };
}

interface Case {
  name: string;
  b: Uint8Array;
  /** 화면이 묻는 열: ✓ 미리 체크 · ? 확인해 주세요 */
  asks: readonly string[];
  /** 사용자가 더 체크한 열 */
  tick?: readonly string[];
  /** 남아야 할 글 */
  keep: readonly string[];
}
/** PR 355 채점 보고서 두 개에 나온 꼴 — 빠져야 할 것과 남아야 할 것을 함께 본다. 새 꼴이 나오면 규칙보다 여기에 먼저 넣는다 */
const ROSTERS: readonly Case[] = [
  { name: '두 줄로 합친 머리', b: sheetFile([{ name: 's', merges: ['A1:A2', 'B1:C1'], rows: [inlineRow(1, ['이름', '수업']), inlineRow(2, ['', '학교', '시간']), inlineRow(3, ['박다솜', '[가짜]초', '17:00']), inlineRow(4, ['최도담', '[가짜]초', '18:00'])] }]), asks: ['이름✓'], keep: ['학교', '17:00', '18:00'] },
  { name: '세 줄로 합친 머리', b: sheetFile([{ name: 's', merges: ['A1:A3', 'B1:B3'], rows: [inlineRow(1, ['번호', '성명', '수업']), inlineRow(2, ['', '', '시간']), inlineRow(3, ['', '', '시작', '끝']), inlineRow(4, ['1', '박다솜', '17:00', '18:00'])] }]), asks: ['성명✓'], keep: ['17:00', '시작'] },
  { name: '가로로 합친 머리', b: sheetFile([{ name: 's', merges: ['A1:B1'], rows: [inlineRow(1, ['학생 이름', '', '학년']), inlineRow(2, ['1', '박다솜', '초5'])] }]), asks: ['학생 이름✓'], keep: ['학년', '초5'] },
  { name: '반마다 되풀이하는 머리', b: t('이름|학년/박다솜|초5/이름|학년/최도담|초6'), asks: ['이름✓'], keep: ['초5', '초6'] },
  { name: '되풀이 머리의 차례가 바뀜', b: t('이름|학년/박다솜|초5//학년|이름/초6|최도담'), asks: ['이름✓'], keep: ['초5', '초6'] },
  { name: '빈 줄로 나뉜 명단', b: t('이름|학년/박다솜|초5//최도담|초6//이가온|중1'), asks: ['이름✓'], keep: ['초5', '초6', '중1'] },
  { name: '빈 줄 뒤 반 제목', b: t('이름|학년/박다솜|초5//심화반/최도담|초6/이가온|초6'), asks: ['이름✓'], keep: ['심화반', '초6'] },
  { name: '오른쪽 머리에 연도', b: t('번호|이름|2026학년도 학년/1|박다솜|초5'), asks: ['이름✓'], keep: ['2026학년도 학년', '초5'] },
  { name: '연도로 시작하는 낯선 머리', b: t('이름|2026 겨울특강/박다솜|초5'), asks: ['이름✓'], keep: ['2026 겨울특강', '초5'] },
  { name: '학생 머리 아래 두 글자 · 네 글자 이름', b: t('학생|학년/김솔|초5/남궁가온|초6'), asks: ['학생✓'], keep: ['학년', '초6'] },
  { name: '한 칸에 이름을 여럿(반 · 학생)', b: t('반|학생/유레카|박다솜, 최도담/이오타|이가온'), asks: ['학생✓'], keep: ['유레카', '이오타'] },
  { name: '한 칸에 이름을 여럿(낯선 머리)', b: t('반|명단/기초반|박다솜 최도담 이가온'), asks: ['명단?'], tick: ['명단'], keep: ['기초반'] },
  { name: '머리 없는 명단', b: t('1|박다솜|초5/2|최도담|초6'), asks: ['(머리 없음)?'], tick: [''], keep: ['초5', '초6'] },
  { name: '반마다 이름을 가로로', b: t('기초반|박다솜|최도담/심화반|김솔|이가온'), asks: ['(머리 없음)?'], tick: [''], keep: ['기초반', '심화반'] },
  { name: '낯선 머리의 이름 열', b: t('번호|겨울특강 신청|학년/1|박다솜|초5/2|최도담|초6'), asks: ['겨울특강 신청?'], tick: ['겨울특강 신청'], keep: ['학년', '초6'] },
  { name: '세로 신청서', b: t('이름|박다솜/연락처|010-0000-0000/과목|수학/요일|화'), asks: ['이름✓', '연락처✓'], keep: ['과목 | 수학', '요일 | 화'] },
  { name: '네 칸 신청서', b: t('이름|박다솜|학년|초5/학교|[가짜]초|과목|수학'), asks: ['이름✓'], keep: ['학년', '초5', '[가짜]초', '수학'] },
  { name: '이름 줄 하나와 낯선 항목', b: t('이름|박다솜/좋아하는 것|[가짜]블록'), asks: ['이름✓'], keep: ['좋아하는 것', '[가짜]블록'] },
  { name: '옆으로 누운 명단', b: t('이름|박다솜|최도담/학년|초5|초6'), asks: ['이름✓'], keep: ['초5', '초6'] },
  { name: '한 칸 안의 이름', b: csv([['학생 이름: 박다솜, 과목: 수학'], ['요일', '화']]), asks: ['학생 이름✓'], keep: ['과목: 수학', '요일'] },
  { name: '명단 아래 안내 글', b: t('이름|학년/박다솜|초5/최도담|초6//실내화를 가져오세요/수업은 1월 5일 시작합니다'), asks: ['이름✓'], keep: ['실내화를 가져오세요', '수업은 1월 5일 시작합니다'] },
  { name: '빈 줄 없이 붙은 안내 글 · 장소', b: t('이름|학년/박다솜|초5/실내화를 가져오세요/장소|[가짜] 3층'), asks: ['이름✓'], keep: ['실내화를 가져오세요', '장소 | [가짜] 3층'] },
  { name: '명단 아래 새 표', b: t('이름|학년/박다솜|초5//과목|요일/수학|화'), asks: ['이름✓'], keep: ['과목 | 요일', '수학 | 화'] },
  { name: '명단 아래 이름 꼴 반의 새 표', b: t('이름|학년/박다솜|초5//반|모집 상황/유레카|여유 있음/이오타|마감 임박'), asks: ['이름✓'], keep: ['유레카', '이오타', '마감 임박'] },
  { name: '명단 아래 반마다 이름을 묶은 표', b: t('이름|학년/박다솜|초5//반|명단/유레카|이가온, 정마루'), asks: ['이름✓', '명단?'], tick: ['명단'], keep: ['유레카', '초5'] },
  { name: '첫 칸이 출결인 명단', b: t('출결 확인|이름/결석|박다솜/출석|최도담//결석|이가온'), asks: ['이름✓'], keep: ['결석', '출석'] },
  { name: '명단 아래 접수방법 전화 한 줄', b: t('학년|이름/초6|최도담//접수방법|전화//대상|학부모//초5|박다솜'), asks: ['이름✓'], keep: ['접수방법 | 전화', '대상 | 학부모', '초5'] },
  { name: '명단 아래 낯선 새 표', b: t('이름|학년/박다솜|초5//수업 요일|교실 위치/월수금|3층/화목|4층'), asks: ['이름✓'], keep: ['수업 요일', '월수금', '화목', '3층'] },
  // PR 355 세 번째 채점 −2 · −1: 학생이 함께 적힌 담당 머리 · 이름이 적힐 수 있는 항목 낱말 머리는 묻는다
  { name: '담당 학생 열', b: t('강사|담당 학생|요일/김하늘|박다솜|화/이바다|최도담|목'), asks: ['담당 학생?'], tick: ['담당 학생'], keep: ['강사', '김하늘', '이바다', '목'] },
  { name: '담당 학생 열(한 줄뿐)', b: t('강사|담당 학생/김하늘|박다솜(초5)'), asks: ['담당 학생?'], tick: ['담당 학생'], keep: ['강사', '김하늘'] },
  { name: '담당 학생 열(한 칸에 여럿)', b: t('담임|담당 학생/김하늘|박다솜, 최도담/이바다|이가온'), asks: ['담당 학생?'], tick: ['담당 학생'], keep: ['담임', '김하늘', '이바다'] },
  { name: '날짜마다 결석', b: t('날짜|결석/1월 5일|박다솜/1월 6일|최도담/1월 7일|이가온'), asks: ['결석?'], tick: ['결석'], keep: ['1월 5일', '1월 7일'] },
  { name: '결석 한 사람', b: t('날짜|결석/1월 5일|박다솜'), asks: ['결석?'], tick: ['결석'], keep: ['1월 5일'] },
  // PR 358 채점 −3: 머리 칸까지 세어 이름이 절반을 넘지 못한다고 보고 묻지 않던 것
  ...['보강', '상담 예약', '개별 지도'].flatMap((head) => [
    { name: `${head} 머리 아래 이름 둘과 없음`, b: t(`날짜|${head}/1월 5일|박다솜/1월 6일|없음/1월 7일|최도담`), asks: [`${head}?`], tick: [head], keep: ['날짜', '1월 6일'] },
    { name: `세 열 표의 ${head}`, b: t(`날짜|시간|${head}/1월 5일|17:00|박다솜/1월 6일|18:00|미정/1월 7일|19:00|최도담`), asks: [`${head}?`], tick: [head], keep: ['날짜', '18:00'] },
  ]),
  { name: '다섯 줄 가운데 셋이 이름', b: t('시간|보강/14:00|박다솜/15:00|없음/16:00|최도담/17:00|미정/18:00|이가온'), asks: ['보강?'], tick: ['보강'], keep: ['시간', '17:00'] },
  { name: '한 칸 안의 담당 학생', b: csv([['강사: 김하늘, 담당 학생: 박다솜'], ['요일', '화']]), asks: ['담당 학생?'], tick: ['담당 학생'], keep: ['강사: 김하늘', '요일'] },
  { name: '항목표의 담당 학생 줄', b: t('강사|김하늘/담당 학생|박다솜/요일|화'), asks: ['담당 학생?'], tick: ['담당 학생'], keep: ['강사 | 김하늘', '요일 | 화'] },
  { name: '일대일 수업', b: t('요일|수업/월|박다솜/화|최도담/수|이가온'), asks: ['수업?'], tick: ['수업'], keep: ['요일', '월', '수'] },
  { name: '항목표의 결석 줄', b: t('일시|1월 5일/장소|[가짜] 3층/결석|박다솜, 최도담'), asks: ['1월 5일?'], tick: ['1월 5일'], keep: ['장소', '일시'] },
  ...['출석', '시간', '상태', '점수', '상담 학생'].map((head) => ({ name: `${head} 머리 아래 이름`, b: t(`날짜|${head}/1월 5일|박다솜/1월 6일|최도담`), asks: [`${head}?`], tick: [head], keep: ['날짜', '1월 6일'] })),
  { name: '명단 아래 항목표', b: t('이름|학년/박다솜|초5//개강일|1월 5일/장소|[가짜] 3층'), asks: ['이름✓'], keep: ['개강일 | 1월 5일', '장소 | [가짜] 3층'] },
];

test('명단: 화면에서 확정한 열의 이름은 보내는 글 어디에도 없고, 나머지 칸 · 안내 글은 그대로 남는다(PR 355 채점 두 번의 꼴)', async () => {
  for (const c of ROSTERS) {
    const r = await sentBy(c.b, c.tick);
    for (const w of c.keep) assert.ok(r.text.includes(w), `${c.name}: "${w}" 없음 — ${r.text}`);
    assert.doesNotMatch(r.text, KID, c.name);
    assert.deepEqual(r.asks, c.asks, c.name);
    assert.doesNotMatch(r.before, KID, `${c.name}: 확정하기 전 글에 이름`);
  }
});

test('이름이 없는 표: 묻지도 빼지도 않는다 — 안내표의 접수방법 전화 · 준비물 · 주제 · 반 이름 · 강사 · 명 수(PR 355 재채점 −4 · −2)', async () => {
  for (const text of [
    '행사|겨울 특강/접수방법|전화/일시|1월 5일 14:00/장소|[가짜] 3층/대상|초등 3~6학년',
    '항목|내용/신청|이메일/일시|1월 5일/장소|[가짜] 3층',
    '일시|1월 5일/장소|[가짜] 3층/문의|전화',
    '접수방법|전화',
    '일시|2월 14일/대상|학부모/연락처|02-0000-0000/장소|[가짜] 3층',
    '행사|설명회/대상|학생 · 학부모/일시|1월 5일',
    '장소|[가짜] 3층/연락처|센터 데스크/일시|1월 5일/준비물|실내화',
    '장소|[가짜] 3층/전화|평일 14시 이후/일시|1월 5일',
    '구분|방법|시간/평일|전화|14:00/주말|방문|10:00/공휴일|온라인|종일',
    '날짜|내용|비고/1월 5일|개강|학생/1월 6일|상담|학부모/1월 7일|휴원|전체',
    '반|준비물/기초반|색종이/심화반|고무줄/실전반|신문지/종합반|은박지',
    '평일 신청|주말 신청/전화|이메일/방문|방문',
    '차시|주제/1|현미경/2|전자석/3|지시약/4|화산 모형',
    '요일|교재/월|한국사/화|이야기/수|지구본',
    '반|시간/유레카|17:00/이오타|18:00/노벨상|19:00',
    '반 이름|강사|요일/[가짜]기초|김하늘|화/[가짜]심화|이바다|목/[가짜]실전|박구름|토',
    '날짜|학생|학부모/1월 5일|12|30명',
    '교구 이름|수량/자석|3/비커|5',
    '강사|교재|준비물|요일/이바다|고무줄|신문지|화',
    '강사|담당 과목/김하늘|한국사/이바다|수학',
    '담당 강사|대상 학생/김하늘|고등 1학년/이바다|초등 전체',
    '결석|보강/전화 연락|토요일 14:00',
    '학교|교실/[가짜]첫째초|한가짜/[가짜]둘째초|문가짜',
    '장소|준비물|결석 안내/[가짜] 3층|색종이, 고무줄|전화로 알려 주세요',
  ]) {
    const r = await sentBy(t(text));
    for (const w of text.split(/[/|]/)) assert.ok(r.text.includes(w), `"${w}" 없음 — ${r.text}`);
    assert.deepEqual(r.asks, [], text);
    assert.deepEqual(r.warnings, [], text);
  }
});

test('애매한 열은 미리 체크하지 않는다: 이름이 아닌 학생 열 · 센터 대표번호는 그대로 두고 묻기만 한다', async () => {
  const day = await sentBy(t('시간|학생|학부모/14:00|체험 수업|설명회/15:00|발표|상담'));
  for (const w of ['체험 수업', '설명회', '발표', '상담']) assert.ok(day.text.includes(w), w);
  assert.deepEqual(day.asks, ['학생?', '학부모?']);
  const phones = await sentBy(t('센터|전화|요일/[가짜]센터|02-0000-0000|월/[가짜]둘째센터|02-0000-0001|화'));
  assert.ok(phones.text.includes('02-0000-0000'));
  assert.deepEqual(phones.asks, ['전화?']);
});

test('체크를 풀면 그 열은 그대로 들어가고, 뺀 이름이 다른 칸 · 다른 시트에 있으면 그 이름만 가린다(칸은 남고 몇 곳인지 알린다)', async () => {
  const kept = await sentBy(t('이름|학년/현미경|초5/전자석|초6'), [], ['이름']);
  assert.match(kept.text, /현미경 \| 초5/);
  const memo = await sentBy(t('이름|메모/박다솜|결석/최도담|박다솜 친구//박다솜 학생은 실내화를 가져오세요'));
  assert.doesNotMatch(memo.text, KID);
  for (const w of ['결석', '○○○ 친구', '○○○ 학생은 실내화를 가져오세요']) assert.ok(memo.text.includes(w), `${w} — ${memo.text}`);
  assert.deepEqual(memo.warnings, ['뺀 이름이 다른 칸 2곳에 또 있어 그 이름만 ○○○로 가렸습니다.']);
  const book = await sentBy(
    sheetFile([
      { name: '박다솜', rows: [inlineRow(1, ['과목', '요일']), inlineRow(2, ['수학', '화'])] },
      { name: '명단', rows: [inlineRow(1, ['이름', '학년']), inlineRow(2, ['박다솜', '초5'])] },
    ]),
  );
  assert.doesNotMatch(book.text, KID);
  for (const w of ['수학', '초5', '## 명단']) assert.ok(book.text.includes(w), w);
});

test('머리 말 가르기 · 후보에 보이는 첫 값 세 개와 칸 수 · 모두 빼면 남는 것이 없는 명단', async () => {
  for (const w of ['이름', '성 명', '학생 이름', '보호자 연락처', '전화번호', '생년월일', '비상연락처', '성명(학년)', '이름(한글)', '(필수) 이름', '이름/연락처', 'Name', 'HP', '모 핸드폰', '이메일(보호자)']) assert.ok(isPersonHead(w), w);
  for (const w of ['반 이름', '과목', '강사', '센터 연락처', '학년', '학교', '문의 전화', '모집']) assert.ok(!isPersonHead(w), w);
  const r = await ok(t('번호|이름|부모님 연락처/1|박다솜|010-0000-0000/2|최도담|010-0000-0001/3|이가온|010-0000-0002/4|정마루|010-0000-0003'));
  assert.ok(sheet.applyPeople, '고르기 없음');
  assert.deepEqual(r.people.map((c) => [c.head, c.samples, c.count, c.sure]), [
    ['이름', ['박다솜', '최도담', '이가온'], 4, true],
    ['부모님 연락처', ['010-0000-0000', '010-0000-0001', '010-0000-0002'], 4, true],
  ]);
  const only = await ok(t('이름|연락처/박다솜|010-0000-0000'));
  assert.equal(only.text, '');
  const none = sheet.applyPeople(only.draft, only.people);
  assert.ok(!none.ok && none.code === 'only_person');
});

test('저장된 값이 없는 계산식 칸 · 오류 칸은 자리와 함께 알린다. 빈 글이 나온 계산식 · 숨긴 칸은 세지 않는다(PR 355 채점 −1)', async () => {
  const f = (row: number, cells: string) => `<row r="${row}">${cells}</row>`;
  const r = await ok(
    sheetFile([{ name: 's', cols: '<cols><col min="5" max="5" hidden="1"/></cols>', rows: [inlineRow(1, ['과목', '금액']), f(2, '<c r="A2" t="inlineStr"><is><t>수학</t></is></c><c r="B2"><f>1+1</f></c><c r="E2"><f>1</f></c>'), f(3, '<c r="A3" t="inlineStr"><is><t>과학</t></is></c><c r="B3" t="e"><f>1/0</f><v>#DIV/0!</v></c><c r="C3" t="str"><f>""</f><v></v></c>'), f(4, '<c r="A4" t="inlineStr"><is><t>합계</t></is></c><c r="B4"><f>2+3</f><v>5</v></c>')] }]),
  );
  assert.match(r.warnings.join(), /값을 읽지 못한 칸 2개는 비워 두었습니다\(B2, B3\)/);
  assert.equal(r.warnings.length, 1);
  assert.match(r.text, /합계 \| 5/);
  const none = await extractSheet(sheetFile([{ name: 's', rows: [f(1, '<c r="A1"><f>1</f></c>')] }]));
  assert.ok(!none.ok && none.code === 'only_unread');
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
