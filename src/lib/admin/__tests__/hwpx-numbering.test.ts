/**
 * .hwpx 자동 번호 · 글머리표 · 개요(제목) 읽기 단위 시험(hwpx-numbering.ts · hwp-extract.ts).
 * 규격에 맞춰 시험이 직접 지은 가짜 파일만 쓴다(글자는 모두 [가짜]).
 *
 * 실행: node --test src/lib/admin/__tests__/hwpx-numbering.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractHwp, type HwpExtractResult } from '../hwp-extract.ts';
import { toneCheck } from '../../tone.ts';
import { bullet, headerXml, hp, hpAs, hwpx, numbering, sec, secPr, subList, t, tbl, tcOf, withCaption } from './hwp-fixtures.ts';

type Ok = Extract<HwpExtractResult, { ok: true }>;
async function read(sections: string[], header: string): Promise<Ok> {
  const r = await extractHwp(hwpx(sections, [{ name: 'Contents/header.xml', content: header }]));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r as Ok;
}
const UNREAD = '읽지 못한 것: 일부 자동 번호.';
const DOUBT = '자동 번호가 한글 화면과 다를 수 있으니 원본과 견주어 확인해 주세요.';
const BULLET = '글자로 옮길 수 없는 글머리표는 "-"로 적었습니다.';
const KOREAN = numbering(1, 0, [['DIGIT', '^1.'], ['HANGUL_SYLLABLE', '^2.'], ['DIGIT', '(^3)'], ['CIRCLED_DIGIT', '^4']]);

test('번호 문단: 1. 가. (1) ① 단계마다 세고, 윗 단계로 돌아오면 아래 단계는 처음부터 다시 센다 · 사이의 보통 문단은 번호를 끊지 않는다', async () => {
  const header = headerXml({ numberings: [KOREAN], paras: [1, 2, 3, 4].map((l) => [l, 'NUMBER', 1, l - 1]) });
  const p = (l: number, s: string) => hpAs(l, t(`[가짜] ${s}`));
  const r = await read([sec(p(1, '접수') + p(2, '기간') + p(2, '방법') + p(3, '전화') + p(4, '낮') + p(4, '저녁') + p(3, '방문') + hp(t('[가짜] 보통 문단')) + p(1, '수업') + p(2, '교재'))], header);
  assert.equal(
    r.text,
    ['1. [가짜] 접수', '  가. [가짜] 기간', '  나. [가짜] 방법', '    (1) [가짜] 전화', '      ① [가짜] 낮', '      ② [가짜] 저녁', '    (2) [가짜] 방문', '', '[가짜] 보통 문단', '', '2. [가짜] 수업', '  가. [가짜] 교재'].join('\n'),
  );
  assert.deepEqual(r.blocks[1], { type: 'list_item', text: '[가짜] 기간', level: 1, ordered: true, mark: '가.' });
  assert.deepEqual(r.warnings, [DOUBT], '여러 단계 번호는 한글 화면과 견주어 보라고 알린다');
});

test('개요 문단은 제목(1 · 2 · 3단계)으로, 번호는 구역이 가리키는 개요 번호 모양으로 · 스타일 이름이 "제목"인 문단도 제목', async () => {
  const header = headerXml({
    numberings: [KOREAN, numbering(2, 1, [['ROMAN_CAPITAL', '^1.'], ['DIGIT', '^2)'], ['HANGUL_JAMO', '^3.'], ['LATIN_SMALL', '^4)']])],
    paras: [1, 2, 3, 4].map((l) => [l, 'OUTLINE', 0, l - 1]),
    styles: [[7, '제목'], [8, '바탕글']],
  });
  const o = (l: number, s: string) => hpAs(l, t(`[가짜] ${s}`));
  const r = await read([sec(hp(secPr(2) + t('[가짜] 운영 안내')).replace('styleIDRef="0"', 'styleIDRef="7"') + o(1, '학사') + o(2, '시간표') + o(3, '월요일') + o(4, '저녁') + o(1, '상담'))], header);
  assert.deepEqual(r.blocks, [
    { type: 'heading', level: 1, text: '[가짜] 운영 안내' },
    { type: 'heading', level: 1, text: 'I. [가짜] 학사' },
    { type: 'heading', level: 2, text: '1) [가짜] 시간표' },
    { type: 'heading', level: 3, text: 'ㄱ. [가짜] 월요일' },
    { type: 'heading', level: 3, text: 'a) [가짜] 저녁' },
    { type: 'heading', level: 1, text: 'II. [가짜] 상담' },
  ]);
  assert.match(r.text, /^# \[가짜\] 운영 안내\n\n# I\. \[가짜\] 학사\n\n## 1\) /);
  assert.equal(r.stats.headingCount, 6);
  assert.deepEqual(r.warnings, [DOUBT], '여러 단계 개요 번호도 알린다');
});

test('글머리표: 기호를 글자로 · 체크 글머리표는 체크한 문단만 다른 기호 · 그림 · 글꼴 전용 기호는 "-"로 적고 알린다', async () => {
  const header = headerXml({
    bullets: [bullet(1, '○'), bullet(2, '□', { checked: '■' }), bullet(3, '\uf0a7'), bullet(4, '●', { image: true })],
    paras: [[1, 'BULLET', 1, 0], [2, 'BULLET', 2, 0], [3, 'BULLET', 2, 0, true], [4, 'BULLET', 3, 1], [5, 'BULLET', 4, 0]],
  });
  const good = await read([sec(hpAs(1, t('[가짜] 연필')) + hpAs(2, t('[가짜] 공책')) + hpAs(3, t('[가짜] 교재')))], header);
  assert.equal(good.text, '○ [가짜] 연필\n□ [가짜] 공책\n■ [가짜] 교재');
  assert.deepEqual(good.warnings, []);
  const odd = await read([sec(hpAs(4, t('[가짜] 자')) + hpAs(5, t('[가짜] 풀')))], header);
  assert.equal(odd.text, '  - [가짜] 자\n- [가짜] 풀');
  assert.deepEqual(odd.warnings, [BULLET]);
  // 빈 칸에는 "-"를 적지 않으므로 적었다고 알리지 않는다(PR 366 채점 −0.5)
  const empty = await read([sec(hp(tbl(1, 3, [tcOf(0, 0, hpAs(4, '')) + tcOf(0, 1, hpAs(5, '')) + tcOf(0, 2, hp(t('[가짜] 갑')))])))], header);
  assert.deepEqual([empty.blocks, empty.warnings], [[{ type: 'table', rows: [['[가짜] 갑']] }], []]);
});

test('번호 모양 17가지 · 수준 경로 ^n · ^N · 수준별 시작 번호', async () => {
  const shapes: [string, string, string][] = [
    ['DIGIT', '3', '12'], ['CIRCLED_DIGIT', '③', '⑫'], ['ROMAN_CAPITAL', 'III', 'XII'], ['ROMAN_SMALL', 'iii', 'xii'], ['LATIN_CAPITAL', 'C', 'L'], ['LATIN_SMALL', 'c', 'l'],
    ['CIRCLED_LATIN_CAPITAL', 'Ⓒ', 'Ⓛ'], ['CIRCLED_LATIN_SMALL', 'ⓒ', 'ⓛ'], ['HANGUL_SYLLABLE', '다', '타'], ['CIRCLED_HANGUL_SYLLABLE', '㉰', '㉹'], ['HANGUL_JAMO', 'ㄷ', 'ㅌ'], ['CIRCLED_HANGUL_JAMO', '㉢', '㉫'],
    ['HANGUL_PHONETIC', '삼', '십이'], ['IDEOGRAPH', '三', '十二'], ['CIRCLED_IDEOGRAPH', '㊂', ''], ['DECAGON_CIRCLE', '병', ''], ['DECAGON_CIRCLE_HANJA', '丙', ''],
  ];
  for (const [format, third, twelfth] of shapes) {
    const header = (start: number) => headerXml({ numberings: [numbering(1, 0, [[format, '^1.', start]])], paras: [[1, 'NUMBER', 1, 0]] });
    const a = await read([sec(hpAs(1, t('[가짜]')))], header(3));
    assert.equal(a.text, `${third}. [가짜]`, format);
    const b = await read([sec(hpAs(1, t('[가짜]')))], header(12));
    assert.deepEqual([b.text, b.warnings], twelfth ? [`${twelfth}. [가짜]`, []] : ['[가짜]', [UNREAD]], format);
  }
  const path = headerXml({ numberings: [numbering(1, 0, [['DIGIT', '^1.'], ['DIGIT', '^n', 4], ['DIGIT', '^N']])], paras: [1, 2, 3].map((l) => [l, 'NUMBER', 1, l - 1]) });
  const r = await read([sec([1, 2, 3, 3, 2].map((l) => hpAs(l, t('[가짜]'))).join(''))], path);
  assert.deepEqual(r.blocks.map((b) => (b.type === 'list_item' ? b.mark : b.type)), ['1.', '1.4', '1.4.1.', '1.4.2.', '1.5']);
});

test('여러 구역의 개요: 시작 번호 0 이면 앞 구역에 이어, 1 이면 새로 센다', async () => {
  const header = headerXml({ numberings: [KOREAN, numbering(2, 1, [['DIGIT', '^1.']])], paras: [[1, 'OUTLINE', 0, 0]] });
  const s = (shape: number) => sec(hp(secPr(shape)) + hpAs(1, t('[가짜]')) + hpAs(1, t('[가짜]')));
  const nums = (r: Ok) => r.blocks.map((b) => (b.type === 'heading' ? b.text.split(' ')[0] : b.type));
  const joined = await read([s(1), s(1)], header);
  assert.deepEqual(nums(joined), ['1.', '2.', '3.', '4.']);
  assert.deepEqual(joined.warnings, [], '시작 번호 0 이면 잇는다고 문서에 있으니 알리지 않는다(PR 360 재채점)');
  assert.deepEqual(nums(await read([s(1), s(2)], header)), ['1.', '2.', '1.', '2.']);
});

test('표 칸 안 번호 · 글머리표도 글자로 · 표가 든 번호 문단은 첫 글에만 번호', async () => {
  const header = headerXml({ numberings: [KOREAN], bullets: [bullet(1, '•')], paras: [[1, 'NUMBER', 1, 0], [2, 'BULLET', 1, 0]] });
  const cell = tcOf(0, 0, hpAs(1, t('[가짜] 첫째')) + hpAs(1, t('[가짜] 둘째'))) + tcOf(0, 1, hpAs(2, t('[가짜] 준비물')));
  const r = await read([sec(hp(tbl(1, 2, [cell])))], header);
  assert.deepEqual(r.blocks, [{ type: 'table', rows: [['1. [가짜] 첫째\n2. [가짜] 둘째', '• [가짜] 준비물']] }]);
  assert.deepEqual(r.warnings, []);
  const mid = await read([sec(hpAs(1, t('[가짜] 앞') + tbl(1, 1, [tcOf(0, 0, hp(t('[가짜] 칸')))]) + t('[가짜] 뒤')))], header);
  assert.deepEqual(mid.blocks.map((b) => (b.type === 'table' ? 'table' : b.type === 'list_item' ? `${b.mark}${b.text}` : b.text)), ['1.[가짜] 앞', 'table', '[가짜] 뒤']);
});

test('표 캡션: 위 · 왼쪽은 표 바로 앞, 아래 · 오른쪽은 표 바로 뒤 · 캡션 속 표 번호도 글자로', async () => {
  const num = '<hp:ctrl><hp:autoNum num="1" numType="TABLE"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar="" supscript="0"/></hp:autoNum></hp:ctrl>';
  const table = tbl(1, 1, [tcOf(0, 0, hp(t('[가짜] 칸')))]);
  const cap = subList(hp(t('[가짜] 표 ') + num + t(' 시간표')));
  const order = async (side: string) => {
    const r = await read([sec(hp(t('[가짜] 앞글') + withCaption(table, side, cap) + t('[가짜] 뒷글')))], headerXml({}));
    assert.deepEqual(r.warnings, [], side);
    return r.blocks.map((b) => (b.type === 'table' ? '표' : b.text.replace('[가짜] ', '')));
  };
  for (const side of ['TOP', 'LEFT', '']) assert.deepEqual(await order(side), ['앞글', '표 1 시간표', '표', '뒷글'], side);
  for (const side of ['BOTTOM', 'RIGHT']) assert.deepEqual(await order(side), ['앞글', '표', '표 1 시간표', '뒷글'], side);
  const nested = await read([sec(hp(tbl(1, 1, [tcOf(0, 0, hp(withCaption(table, 'TOP', cap)))])))], headerXml({}));
  assert.deepEqual(nested.blocks, [{ type: 'table', rows: [['[가짜] 표 1 시간표\n[가짜] 칸']] }], '칸 안 표의 캡션');
});

test('읽지 못하는 캡션(문단 목록이 없는 꼴 · 그림 · 도형 캡션)은 알린다', async () => {
  const table = tbl(1, 1, [tcOf(0, 0, hp(t('[가짜] 칸')))]);
  const line = '읽지 못한 것: 일부 캡션.';
  const odd = await read([sec(hp(withCaption(table, 'TOP', '')))], headerXml({}));
  assert.deepEqual([odd.text.includes('[가짜] 칸'), odd.warnings], [true, [line]]);
  const cap = `<hp:caption side="BOTTOM">${subList(hp(t('[가짜] 캡션')))}</hp:caption>`;
  const box = await read([sec(hp(`<hp:rect id="1">${cap}<hp:drawText>${subList(hp(t('[가짜] 글상자')))}</hp:drawText></hp:rect>`))], headerXml({}));
  assert.deepEqual([box.text, box.warnings], ['[가짜] 글상자', [line]]);
  const pic = await read([sec(hp(t('[가짜] 글') + `<hp:pic id="1">${cap}</hp:pic>`))], headerXml({}));
  assert.equal(pic.warnings[0], line);
  assert.deepEqual(toneCheck({ title: '', summary: '', body: line }).hits, []);
});

test('글 속 자동 번호(그림 · 표 · 수식 번호)는 글자로, 쪽 번호는 읽지 않고 알린다', async () => {
  const auto = (type: string, num: number) => `<hp:ctrl><hp:autoNum num="${num}" numType="${type}"><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="&lt;" suffixChar="&gt;" supscript="0"/></hp:autoNum></hp:ctrl>`;
  const r = await read([sec(hp(t('[가짜] 표 ') + auto('TABLE', 2) + t(' 시간표')))], headerXml({}));
  assert.deepEqual([r.text, r.warnings], ['[가짜] 표 <2> 시간표', []]);
  const page = await read([sec(hp(t('[가짜] 쪽 ') + auto('PAGE', 1)))], headerXml({}));
  assert.deepEqual([page.text, page.warnings], ['[가짜] 쪽', [UNREAD]]);
});

test('규격에 없는 꼴은 번호를 지어내지 않고 글자만 둔 채 알린다', async () => {
  const one = async (nums: string[], paras: Parameters<typeof headerXml>[0]['paras'], use: number[]) => {
    const r = await read([sec(use.map((l) => hpAs(l, t('[가짜]'))).join(''))], headerXml({ numberings: nums, paras }));
    return [r.text, r.warnings];
  };
  const plain = ['[가짜]', [UNREAD]];
  assert.deepEqual(await one([numbering(1, 0, [['HANGUL_SYLLABLE', '^1.', 15]])], [[1, 'NUMBER', 1, 0]], [1]), plain, '하 다음');
  assert.deepEqual(await one([numbering(1, 0, [['USER_CHAR', '^1.']])], [[1, 'NUMBER', 1, 0]], [1]), plain, '사용자 문자');
  assert.deepEqual(await one([numbering(1, 0, [['DIGIT', '^8.']])], [[1, 'NUMBER', 1, 0]], [1]), plain, '^8');
  assert.deepEqual(await one([numbering(1, 0, [['DIGIT', '^10.']])], [[1, 'NUMBER', 1, 0]], [1]), plain, '^10');
  assert.deepEqual(await one([KOREAN], [[1, 'NUMBER', 9, 0]], [1]), plain, '없는 번호 모양');
  assert.deepEqual(await one([KOREAN], [[1, 'NUMBER', 1, 7]], [1]), plain, '8수준');
  assert.deepEqual(await one([KOREAN], [], [5]), plain, '없는 문단 모양');
  assert.deepEqual(await one([numbering(1, 0, [['DIGIT', '^1.'], ['DIGIT', '^1.^2']])], [[2, 'NUMBER', 1, 1]], [2]), plain, '나오지 않은 윗 수준');
  const outline = await read([sec(hpAs(1, t('[가짜] 개요')))], headerXml({ paras: [[1, 'OUTLINE', 0, 1]] }));
  assert.deepEqual([outline.blocks, outline.warnings], [[{ type: 'heading', level: 2, text: '[가짜] 개요' }], [UNREAD]], '개요 번호 모양이 없어도 제목은 제목');
  const broken = await read([sec(hpAs(1, t('[가짜]')))], '<hh:head><hh:refList / a>');
  assert.deepEqual([broken.text, broken.warnings], plain, '깨진 header.xml 이어도 글자는 읽는다');
});

test('맞는지 확인하지 못한 번호는 알린다: 글자 없는 번호 문단 뒤 · 본문과 표가 나눠 쓰는 번호 · 시작 번호 둘이 다름', async () => {
  const header = headerXml({ numberings: [KOREAN], paras: [[1, 'NUMBER', 1, 0]] });
  const blank = await read([sec(hpAs(1, t('[가짜] 가')) + hpAs(1, '') + hpAs(1, t('[가짜] 나')))], header);
  assert.deepEqual([blank.text, blank.warnings], ['1. [가짜] 가\n3. [가짜] 나', [DOUBT]]);
  const last = await read([sec(hpAs(1, t('[가짜] 가')) + hpAs(1, ''))], header);
  assert.deepEqual(last.warnings, [], '끝의 빈 문단은 뒤 번호가 없어 알릴 것이 없다');
  const shared = await read([sec(hpAs(1, t('[가짜] 가')) + hp(tbl(1, 1, [tcOf(0, 0, hpAs(1, t('[가짜] 칸')))])))], header);
  assert.deepEqual(shared.warnings, [DOUBT]);
  const flat = await read([sec(hpAs(1, t('[가짜] 가')) + hpAs(1, t('[가짜] 나')))], header);
  assert.deepEqual(flat.warnings, [], '한 단계만 쓰는 번호는 알리지 않는다');
  const starts = await read([sec(hpAs(1, t('[가짜]')))], headerXml({ numberings: [numbering(1, 5, [['DIGIT', '^1.', 1]])], paras: [[1, 'NUMBER', 1, 0]] }));
  assert.deepEqual(starts.warnings, [DOUBT]);
});

test('시작 번호 0 은 알리고, 여섯 자리를 넘으면 적지 않는다 · 100자를 넘는 번호 형식 · 글머리표와 모르는 머리 종류 · 없는 문단 모양 0번도 알린다(PR 369 채점)', async () => {
  const one = async (header: string, para = 1) => {
    const r = await read([sec(hpAs(para, t('[가짜] 글')))], header);
    return [r.text, r.warnings];
  };
  const num = (format: string, start = 1, type = 'NUMBER') => headerXml({ numberings: [numbering(1, 0, [['DIGIT', format, start]])], paras: [[1, type, 1, 0]] });
  assert.deepEqual(await one(num('^1.', 0)), ['0. [가짜] 글', [DOUBT]]);
  assert.deepEqual(await one(num('^1.', 999_999)), ['999999. [가짜] 글', []]);
  for (const start of [1_000_000, 0xffffffff, -1]) assert.deepEqual(await one(num('^1.', start)), ['[가짜] 글', [UNREAD]], String(start));
  assert.deepEqual(await one(num(`${'가'.repeat(98)}^1`)), [`${'가'.repeat(98)}1 [가짜] 글`, []]);
  assert.deepEqual(await one(num(`${'가'.repeat(99)}^1`)), ['[가짜] 글', [UNREAD]]);
  // 형식은 짧아도 채운 글이 길면 적지 않는다
  assert.deepEqual(await one(num('^1'.repeat(50), 100_000)), ['[가짜] 글', [UNREAD]]);
  const dot = (char: string) => headerXml({ bullets: [bullet(1, char)], paras: [[1, 'BULLET', 1, 0]] });
  assert.deepEqual(await one(dot('○'.repeat(101))), ['- [가짜] 글', [BULLET]]);
  assert.deepEqual(await one(num('^1.', 1, 'SOMETHING')), ['[가짜] 글', [UNREAD]]);
  assert.deepEqual(await one(num('^1.').replace('<hh:paraPr id="0"', '<hh:paraPr id="7"'), 0), ['[가짜] 글', [UNREAD]]);
  // 문단 모양 표가 아예 없으면 0번(기본값)은 알리지 않고, 다른 번호는 알린다(PR 372 채점)
  const noTable = num('^1.').replace(/<hh:paraProperties[\s\S]*<\/hh:paraProperties>/, '');
  assert.ok(!noTable.includes('paraPr'), '문단 모양 표를 떼지 못했다');
  assert.deepEqual(await one(noTable, 0), ['[가짜] 글', []]);
  assert.deepEqual(await one(noTable, 1), ['[가짜] 글', [UNREAD]]);
  // 단계의 시작 번호가 없으면 번호 정의의 것을 쓴다 — 여섯 자리를 넘으면 "1."로 지어내지 않는다(PR 372 채점)
  const onlyDef = (start: number) => headerXml({ numberings: [numbering(1, start, [['DIGIT', '^1.']]).replace('<hh:paraHead start="1"', '<hh:paraHead')], paras: [[1, 'NUMBER', 1, 0]] });
  assert.deepEqual(await one(onlyDef(3)), ['3. [가짜] 글', []]);
  assert.deepEqual(await one(onlyDef(1_000_000)), ['[가짜] 글', [UNREAD]]);
});

test('글자 없이 표 · 글상자 · 그림만 든 번호 · 개요 문단: 번호를 그 앞에 적고 견주어 보라고 알린다(PR 360 채점 −3)', async () => {
  const header = headerXml({ numberings: [KOREAN], bullets: [bullet(1, '○')], paras: [[1, 'NUMBER', 1, 0], [2, 'OUTLINE', 0, 0], [3, 'BULLET', 1, 0]] });
  const table = tbl(1, 1, [tcOf(0, 0, hp(t('[가짜] 칸')))]);
  const box = `<hp:rect id="1"><hp:drawText>${subList(hp(t('[가짜] 상자')))}</hp:drawText></hp:rect>`;
  const show = (r: Ok) => r.blocks.map((b) => (b.type === 'table' ? '표' : b.text));
  for (const [name, para, outline] of [['번호', 1, ''], ['개요', 2, secPr(1)]] as const) {
    const only = async (inner: string) => read([sec(hp(outline + t('[가짜] 앞')) + hpAs(para, inner) + hp(t('[가짜] 뒤')))], header);
    const a = await only(table);
    assert.deepEqual([show(a), a.warnings], [['[가짜] 앞', '1.', '표', '[가짜] 뒤'], [DOUBT]], `${name} 표`);
    const b = await only(box);
    assert.deepEqual([show(b), b.warnings], [['[가짜] 앞', '1.', '[가짜] 상자', '[가짜] 뒤'], [DOUBT]], `${name} 글상자`);
    const c = await only('<hp:pic id="1"/>');
    assert.deepEqual([show(c), c.warnings[0]], [['[가짜] 앞', '1.', '[가짜] 뒤'], DOUBT], `${name} 그림`);
  }
  const dot = await read([sec(hpAs(3, table))], header);
  assert.deepEqual([show(dot), dot.warnings], [['표'], ['읽지 못한 것: 일부 글머리표.']], '글머리표');
});

test('표 · 글상자로 시작하고 뒤에 글이 있는 번호 · 개요 문단: 번호를 맨 앞에 두고 알린다(PR 360 재채점)', async () => {
  const header = headerXml({ numberings: [KOREAN], bullets: [bullet(1, '○')], paras: [[1, 'NUMBER', 1, 0], [2, 'OUTLINE', 0, 0], [3, 'BULLET', 1, 0]] });
  const table = tbl(1, 1, [tcOf(0, 0, hp(t('[가짜] 칸')))]);
  const box = `<hp:rect id="1"><hp:drawText>${subList(hp(t('[가짜] 상자')))}</hp:drawText></hp:rect>`;
  const one = async (para: number, inner: string) => {
    const r = await read([sec(hp(secPr(1) + t('[가짜] 앞')) + hpAs(para, inner) + hpAs(para, t('[가짜] 다음')))], header);
    return [r.blocks.slice(1, -1).map((b) => (b.type === 'table' ? '표' : b.type === 'list_item' ? `${b.mark} ${b.text}` : b.type === 'heading' ? `# ${b.text}` : b.text)), r.warnings];
  };
  const back = t('[가짜] 뒤글');
  assert.deepEqual(await one(1, table + back), [['1.', '표', '[가짜] 뒤글'], [DOUBT]], '번호 표');
  assert.deepEqual(await one(1, box + back), [['1.', '[가짜] 상자', '[가짜] 뒤글'], [DOUBT]], '번호 글상자');
  assert.deepEqual(await one(2, table + back), [['1.', '표', '# [가짜] 뒤글'], [DOUBT]], '개요 표 — 글은 제목 그대로');
  assert.deepEqual(await one(1, t('[가짜] 글') + table + back), [['1. [가짜] 글', '표', '[가짜] 뒤글'], []], '글로 시작하면 그대로');
  assert.deepEqual(await one(3, table + back), [['표', '○ [가짜] 뒤글'], []], '글머리표는 차례가 없어 글 앞에 둔다');
});

test('순번 칸(빈 번호 문단만 든 표 칸)은 번호를 살리고 알린다 — 한 줄 표도 · 다른 글이 있는 칸의 빈 번호는 "읽지 못한 것"(PR 360 채점 −1)', async () => {
  const header = headerXml({ numberings: [KOREAN], bullets: [bullet(1, '○')], paras: [[1, 'NUMBER', 1, 0], [2, 'BULLET', 1, 0]] });
  const rows = (n: number) => read([sec(hp(tbl(n, 2, Array.from({ length: n }, (_, i) => tcOf(i, 0, hpAs(1, '')) + tcOf(i, 1, hp(t(`[가짜] 줄 ${i}`)))))))], header);
  const three = await rows(3);
  assert.deepEqual([three.blocks, three.warnings], [[{ type: 'table', rows: [['1.', '[가짜] 줄 0'], ['2.', '[가짜] 줄 1'], ['3.', '[가짜] 줄 2']] }], [DOUBT]]);
  const one = await rows(1);
  assert.deepEqual([one.blocks, one.warnings], [[{ type: 'table', rows: [['1.', '[가짜] 줄 0']] }], [DOUBT]]);
  const mixed = await read([sec(hp(tbl(1, 1, [tcOf(0, 0, hpAs(1, t('[가짜] 글')) + hpAs(1, ''))])))], header);
  assert.deepEqual([mixed.blocks, mixed.warnings], [[{ type: 'table', rows: [['1. [가짜] 글']] }], [UNREAD]]);
  const dots = await read([sec(hp(tbl(1, 2, [tcOf(0, 0, hpAs(2, '')) + tcOf(0, 1, hp(t('[가짜] 글')))])))], header);
  assert.deepEqual([dots.blocks, dots.warnings], [[{ type: 'table', rows: [['[가짜] 글']] }], []], '빈 글머리표 칸은 볼 것이 없어 알리지 않는다(PR 360 재채점)');
});

test('구역이 바뀐 뒤 이어 센 번호 목록 · 호환 분기(hp:switch) 안에 적힌 문단 머리는 알린다(PR 360 채점 −1)', async () => {
  const header = headerXml({ numberings: [KOREAN], paras: [[1, 'NUMBER', 1, 0]] });
  const p = sec(hpAs(1, t('[가짜]')));
  const two = await read([p, p], header);
  assert.deepEqual([two.text.split(/\n+/), two.warnings], [['1. [가짜]', '2. [가짜]'], [DOUBT]]);
  const heading = '<hh:heading type="NUMBER" idRef="1" level="0"/>';
  for (const [inner, name] of [[`<hp:case>${heading}</hp:case><hp:default>${heading}</hp:default>`, 'default'], [`<hp:case>${heading}</hp:case>`, 'case 만']]) {
    const r = await read([p], header.replace(heading, `<hp:switch xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">${inner}</hp:switch>`));
    assert.deepEqual([r.text, r.warnings], ['1. [가짜]', [DOUBT]], name);
  }
});

test('글상자 안 표의 캡션은 읽었으니 "읽지 못한 것"에 넣지 않는다', async () => {
  const table = withCaption(tbl(1, 1, [tcOf(0, 0, hp(t('[가짜] 칸')))]), 'TOP', subList(hp(t('[가짜] 캡션'))));
  const r = await read([sec(hp(`<hp:rect id="1"><hp:drawText>${subList(hp(table))}</hp:drawText></hp:rect>`))], headerXml({}));
  assert.deepEqual([r.blocks[0], r.warnings], [{ type: 'paragraph', text: '[가짜] 캡션' }, []]);
});

test('알림 말투 · 순수성', () => {
  for (const s of [UNREAD, DOUBT, BULLET]) assert.deepEqual(toneCheck({ title: '', summary: '', body: s }).hits, [], s);
  const code = readFileSync(new URL('../hwpx-numbering.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual([...code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]), ['./doc-extract.ts']);
  assert.doesNotMatch(code, /\bwindow\b|\bdocument\.|\bfetch\s*\(/);
});
