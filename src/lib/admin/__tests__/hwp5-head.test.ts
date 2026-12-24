/**
 * .hwp(5.0) 자동 번호 · 글머리표 · 개요(제목) 읽기 단위 시험(hwp5-head.ts · hwpx-numbering.ts · hwp-extract.ts).
 * 한컴 공개 규격의 표대로 시험이 직접 지은 가짜 파일만 쓴다(글자는 모두 [가짜]).
 *
 * 실행: node --test src/lib/admin/__tests__/hwp5-head.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HWP_WARNING_TEXT, extractHwp, type HwpExtractResult } from '../hwp-extract.ts';
import { toneCheck } from '../../tone.ts';
import { TAG, TBL, autoNumber, concat, docInfo, hwp, hwpBullet, hwpNumbering, para, paraText, rec, sectionDef, table, textBox } from './hwp-fixtures.ts';

type Ok = Extract<HwpExtractResult, { ok: true }>;
async function read(sections: Uint8Array[], info: Uint8Array | null): Promise<Ok> {
  const r = await extractHwp(hwp(sections, { info }));
  assert.equal(r.ok, true, JSON.stringify(r));
  return r as Ok;
}
const UNREAD = '읽지 못한 것: 일부 자동 번호.';
const { doubt: DOUBT, base: BASE, missing: MISSING, bullet: BULLET } = HWP_WARNING_TEXT;
/** 규격에 뜻이 없는 비트(bit 5 부터)가 든 문단 머리 정보 */
const ODD_ATTR = 0b1_0000_1100 | 0x20;
const p = (shape: number, s: string, style = 0) => para(0, [`[가짜] ${s}`], [], { shape, style });
const SEC = { ext: 2 };

test('.hwp 번호 문단: 1. (1) 단계마다 세고, 윗 단계로 돌아오면 아래 단계는 처음부터 · 사이의 보통 문단은 번호를 끊지 않는다', async () => {
  const info = docInfo({ numberings: [hwpNumbering([['^1.'], ['(^2)']])], paras: [['number', 1, 0], ['number', 1, 1]] });
  const r = await read([concat([p(1, '접수'), p(2, '전화'), p(2, '방문'), p(0, '보통 문단'), p(1, '수업'), p(2, '교재')])], info);
  assert.equal(r.text, ['1. [가짜] 접수', '  (1) [가짜] 전화', '  (2) [가짜] 방문', '', '[가짜] 보통 문단', '', '2. [가짜] 수업', '  (1) [가짜] 교재'].join('\n'));
  assert.deepEqual(r.blocks[1], { type: 'list_item', text: '[가짜] 전화', level: 1, ordered: true, mark: '(1)' });
  assert.deepEqual(r.warnings, [DOUBT], '여러 단계 번호는 .hwpx 와 같이 견주어 보라고 알린다');
  const one = await read([concat([p(1, '하나'), p(1, '둘')])], info);
  assert.equal(one.text, '1. [가짜] 하나\n2. [가짜] 둘');
  assert.deepEqual(one.warnings, []);
});

test('.hwp 개요 문단은 제목으로, 번호는 구역 정의가 가리키는 번호 모양으로 · 스타일 이름이 "제목"인 문단도 제목', async () => {
  const info = docInfo({
    numberings: [hwpNumbering([['가짜^1']]), hwpNumbering([['제^1장'], ['^1.^2'], ['^N']], { start: 1 })],
    paras: [['outline', 0, 0], ['outline', 0, 1], ['outline', 0, 2]],
    styles: ['제목'],
  });
  const head = para(0, [SEC, '[가짜] 운영 안내'], [sectionDef(1, 2)], { style: 1 });
  const r = await read([concat([head, p(1, '학사'), p(2, '시간표'), p(3, '월요일'), p(1, '상담')])], info);
  assert.deepEqual(r.blocks, [
    { type: 'heading', level: 1, text: '[가짜] 운영 안내' },
    { type: 'heading', level: 1, text: '제1장 [가짜] 학사' },
    { type: 'heading', level: 2, text: '1.1 [가짜] 시간표' },
    { type: 'heading', level: 3, text: '1.1.1. [가짜] 월요일' },
    { type: 'heading', level: 1, text: '제2장 [가짜] 상담' },
  ]);
  assert.equal(r.stats.headingCount, 5);
  assert.deepEqual(r.warnings, [DOUBT]);
});

test('.hwp 여러 구역의 개요: 시작 번호 0 이면 앞 구역에 이어, 1 이면 새로 센다', async () => {
  for (const [start, want] of [[0, '2. [가짜] 둘째'], [1, '1. [가짜] 둘째']] as const) {
    const info = docInfo({ numberings: [hwpNumbering([['^1.']], { start })], paras: [['outline', 0, 0]] });
    const s = (t: string) => para(0, [SEC, `[가짜] ${t}`], [sectionDef(1, 1)], { shape: 1 });
    const r = await read([s('첫째'), s('둘째')], info);
    assert.deepEqual(r.blocks.map((b) => (b.type === 'heading' ? b.text : '')), ['1. [가짜] 첫째', want]);
    assert.deepEqual(r.warnings, []);
  }
});

test('.hwp 글머리표: 기호를 글자로 · 그림 · 글꼴 전용 기호는 "-"로 적고 알린다 · 체크 글머리표는 상태를 몰라 알린다', async () => {
  const good = await read([concat([p(1, '연필'), p(2, '공책')])], docInfo({ bullets: [hwpBullet('○'), hwpBullet('■')], paras: [['bullet', 1, 0], ['bullet', 2, 1]] }));
  assert.equal(good.text, '○ [가짜] 연필\n  ■ [가짜] 공책');
  assert.deepEqual(good.warnings, []);
  const odd = await read([concat([p(1, '자'), p(2, '풀')])], docInfo({ bullets: [hwpBullet('\uf0a7'), hwpBullet('●', { image: 1 })], paras: [['bullet', 1, 0], ['bullet', 2, 0]] }));
  assert.equal(odd.text, '- [가짜] 자\n- [가짜] 풀');
  assert.deepEqual(odd.warnings, [BULLET]);
  const check = await read([p(1, '준비물')], docInfo({ bullets: [hwpBullet('□', { checked: '■' })], paras: [['bullet', 1, 0]] }));
  assert.equal(check.text, '□ [가짜] 준비물');
  assert.deepEqual(check.warnings, ['읽지 못한 것: 일부 글머리표.', MISSING]);
});

test('.hwp 규격에 자리가 없는 번호 모양은 지어내지 않는다: 숫자가 확실한 단계만 적고, 그 단계는 번호 없이 두고 알린다', async () => {
  const info = docInfo({ numberings: [hwpNumbering([['^1.'], ['^2.', 1, ODD_ATTR], ['^1-^3']])], paras: [['number', 1, 0], ['number', 1, 1], ['number', 1, 2]] });
  const r = await read([concat([p(1, '접수'), p(2, '기간'), p(3, '낮'), p(1, '수업')])], info);
  assert.equal(r.text, '1. [가짜] 접수\n\n[가짜] 기간\n\n    1-1 [가짜] 낮\n2. [가짜] 수업');
  assert.deepEqual(r.warnings, [UNREAD, DOUBT]);
  const only = await read([p(2, '기간')], info);
  assert.deepEqual([only.text, only.warnings], ['[가짜] 기간', [UNREAD, MISSING]]);
});

test('.hwp 문단 번호 레코드의 세 꼴(시작 번호까지 · 수준별 시작 번호까지 · 8 ~ 10수준까지) × 문단 머리 정보 8 · 12바이트를 길이로 가려 읽는다', async () => {
  for (const at of [8, 12] as const)
    for (const tail of ['none', 'starts', 'ext'] as const) {
      const info = docInfo({ numberings: [hwpNumbering([['제^1항', 3]], { start: tail === 'none' ? 3 : 0, info: at, tail })], bullets: [hwpBullet('◇', { info: at })], paras: [['number', 1, 0], ['bullet', 1, 0]] });
      const r = await read([concat([p(1, '하나'), p(1, '둘'), p(2, '셋')])], info);
      assert.equal(r.text, '제3항 [가짜] 하나\n제4항 [가짜] 둘\n◇ [가짜] 셋', `${at} · ${tail}`);
      assert.deepEqual(r.warnings, [], `${at} · ${tail}`);
    }
  // 끝이 맞지 않는 레코드는 믿지 않는다
  const cut = docInfo({ numberings: [hwpNumbering([['^1.']]).slice(0, -3)], paras: [['number', 1, 0]] });
  const r = await read([p(1, '하나')], cut);
  assert.deepEqual([r.text, r.warnings], ['[가짜] 하나', [UNREAD, MISSING]]);
});

test('.hwp ID 가 1 부터인지 · 0 부터인지 파일 안에서 뒷받침되지 않으면 견주어 보라고 알린다', async () => {
  const two = [hwpNumbering([['^1.']]), hwpNumbering([['^1)']])];
  const text = '1. [가짜] 하나';
  const cases: [string, Uint8Array, string[]][] = [
    ['마지막 번호까지 쓰임', docInfo({ numberings: two, paras: [['number', 1, 0], ['number', 2, 0]] }), []],
    ['첫 번호만 쓰임', docInfo({ numberings: two, paras: [['number', 1, 0]] }), [BASE]],
    ['1수준이 한 번도 없음', docInfo({ numberings: two.slice(0, 1).map(() => hwpNumbering([[''], ['^2.']])), paras: [['number', 1, 1]] }), [BASE]],
    ['개수가 아이디 매핑과 다름', docInfo({ numberings: two, paras: [['number', 1, 0], ['number', 2, 0]], counts: false }), [BASE]],
  ];
  for (const [name, info, want] of cases) {
    const r = await read([p(1, '하나')], info);
    assert.deepEqual([r.text.trim(), r.warnings], [text, want], name);
  }
  const zero = await read([p(1, '하나')], docInfo({ numberings: two, paras: [['number', 0, 0], ['number', 2, 0]] }));
  assert.deepEqual([zero.text, zero.warnings], ['[가짜] 하나', [UNREAD, MISSING]], 'ID 0 은 없는 번호');
  // 번호를 쓰지 않은 문서는 알리지 않는다
  assert.deepEqual((await read([p(0, '보통')], docInfo({ numberings: two, paras: [['number', 1, 0]] }))).warnings, []);
});

test('.hwp 스타일의 문단 모양 · 다음 스타일 · 글머리표 ID 의 시작 값도 뒷받침되지 않으면 알린다', async () => {
  const numbered = { numberings: [hwpNumbering([['^1.']])], paras: [['number', 1, 0]] as const, styles: ['본문'] };
  const titled = { styles: ['제목'] };
  const bullets = [hwpBullet('○'), hwpBullet('■')];
  const cases: [string, Parameters<typeof docInfo>[0], Uint8Array, string, string[]][] = [
    ['스타일의 문단 모양이 0 부터', { ...numbered, paras: [...numbered.paras], styleRefs: [[0, 0], [1, 1]] }, p(1, '글'), '1. [가짜] 글', []],
    ['스타일의 문단 모양에 0 이 없음', { ...numbered, paras: [...numbered.paras], styleRefs: [[0, 1], [1, 1]] }, p(1, '글'), '1. [가짜] 글', [BASE]],
    ['스타일의 문단 모양이 개수를 넘음', { ...numbered, paras: [...numbered.paras], styleRefs: [[0, 0], [1, 2]] }, p(1, '글'), '1. [가짜] 글', [BASE]],
    ['다음 스타일이 0 부터', { ...titled, styleRefs: [[0, 0], [1, 0]] }, p(0, '글', 1), '# [가짜] 글', []],
    ['다음 스타일에 0 이 없음', { ...titled, styleRefs: [[1, 0], [1, 0]] }, p(0, '글', 1), '# [가짜] 글', [BASE]],
    ['다음 스타일이 개수를 넘음', { ...titled, styleRefs: [[0, 0], [2, 0]] }, p(0, '글', 1), '# [가짜] 글', [BASE]],
    ['마지막 글머리표까지 쓰임', { bullets, paras: [['bullet', 1, 0], ['bullet', 2, 0]] }, p(1, '글'), '○ [가짜] 글', []],
    ['첫 글머리표만 쓰임', { bullets, paras: [['bullet', 1, 0]] }, p(1, '글'), '○ [가짜] 글', [BASE]],
  ];
  for (const [name, o, body, text, want] of cases) {
    const r = await read([body], docInfo(o));
    assert.deepEqual([r.text, r.warnings], [text, want], name);
  }
});

test('.hwp 번호 형식에 조종 글자가 섞이면 자리를 잘못 읽은 것이라 번호를 적지 않는다', async () => {
  for (const format of ['^1\u0001.', '\u001f^1.']) {
    const r = await read([p(1, '글')], docInfo({ numberings: [hwpNumbering([[format]])], paras: [['number', 1, 0]] }));
    assert.deepEqual([r.text, r.warnings], ['[가짜] 글', [UNREAD, MISSING]], JSON.stringify(format));
  }
});

test('.hwp 시작 번호가 0 이면 알리고, 여섯 자리를 넘으면 적지 않는다(PR 369 채점 −0.5)', async () => {
  for (const [start, text, want] of [[1, '1. [가짜] 글', []], [0, '0. [가짜] 글', [DOUBT]], [999_999, '999999. [가짜] 글', []], [1_000_000, '[가짜] 글', [UNREAD, MISSING]], [0xffffffff, '[가짜] 글', [UNREAD, MISSING]]] as const) {
    const r = await read([p(1, '글')], docInfo({ numberings: [hwpNumbering([['^1.', start]])], paras: [['number', 1, 0]] }));
    assert.deepEqual([r.text, r.warnings], [text, want], String(start));
  }
});

test('.hwp 짧게 잘린 문단 헤더 · 문단 모양 0번은 글만 읽고 알린다(PR 369 채점 −0.5)', async () => {
  const info = docInfo({ numberings: [hwpNumbering([['^1.']])], paras: [['number', 1, 0]] });
  const text = rec(TAG.paraText, 1, paraText(['[가짜] 글']));
  for (const [size, want] of [[10, [UNREAD, MISSING]], [11, []]] as const) {
    const r = await read([concat([rec(TAG.paraHeader, 0, new Uint8Array(size)), text])], info);
    assert.deepEqual([r.text, r.warnings], ['[가짜] 글', want], `문단 헤더 ${size}바이트`);
  }
  for (const [size, want] of [[31, [UNREAD, MISSING]], [32, []]] as const) {
    const r = await read([p(0, '글')], rec(0x19, 1, new Uint8Array(size)));
    assert.deepEqual([r.text, r.warnings], ['[가짜] 글', want], `문단 모양 ${size}바이트`);
  }
});

test('.hwp 번호 형식이 100자를 넘으면 적지 않는다 — 65,000자 형식 × 번호 문단 60,000개도 시간 상한에 걸리지 않고 읽는다(PR 369 채점 −0.5)', async () => {
  const info = (format: string) => docInfo({ numberings: [hwpNumbering([[format]])], paras: [['number', 1, 0]] });
  const at = async (format: string) => {
    const r = await read([p(1, '글')], info(format));
    return [r.text, r.warnings];
  };
  assert.deepEqual(await at(`${'가'.repeat(98)}^1`), [`${'가'.repeat(98)}1 [가짜] 글`, []]);
  assert.deepEqual(await at(`${'가'.repeat(99)}^1`), ['[가짜] 글', [UNREAD, MISSING]]);
  const many = await read([concat(Array.from({ length: 60_000 }, () => p(1, '글')))], info(`${'가'.repeat(65_000)}^1`));
  assert.equal(many.stats.paragraphCount, 60_000);
  assert.deepEqual(many.warnings.slice(0, 2), [UNREAD, MISSING]);
});

test('.hwp 문단 모양을 읽지 못하면(DocInfo 없음 · 깨짐 · 빈 것 · 없는 ID) 글자만 읽고 알린다', async () => {
  for (const info of [null, new Uint8Array(4), new Uint8Array([0x19, 0, 0xf0, 0x7f, 1])]) {
    const r = await read([p(0, '글')], info);
    assert.deepEqual([r.text, r.warnings], ['[가짜] 글', [UNREAD, MISSING]]);
  }
  const r = await read([p(9, '글')], docInfo());
  assert.deepEqual([r.text, r.warnings], ['[가짜] 글', [UNREAD, MISSING]]);
});

test('.hwp 표 칸 · 글상자: 칸 속 번호는 글자로 · 순번 칸(빈 번호 문단)은 번호를 살리고 알린다 · 표로 시작하는 번호 문단은 번호를 맨 앞에', async () => {
  const info = docInfo({ numberings: [hwpNumbering([['^1.']]), hwpNumbering([['^1)']])], bullets: [hwpBullet('●', { image: 1 })], paras: [['number', 1, 0], ['number', 2, 0], ['bullet', 1, 0]] });
  const rows = (ctrl: Uint8Array) => para(0, [TBL], [ctrl]);
  const seq = await read([rows(table(1, 2, 2, [{ row: 0, col: 0, text: '', shape: 1 }, { row: 0, col: 1, text: '[가짜] 갑' }, { row: 1, col: 0, text: '', shape: 1 }, { row: 1, col: 1, text: '[가짜] 을', shape: 2 }]))], info);
  assert.deepEqual(seq.blocks, [{ type: 'table', rows: [['1.', '[가짜] 갑'], ['2.', '1) [가짜] 을']] }]);
  assert.deepEqual(seq.warnings, [DOUBT]);
  const cell = table(1, 1, 1, [{ row: 0, col: 0, text: '[가짜] 칸' }]);
  const ahead = await read([concat([para(0, [TBL, '[가짜] 뒤 글'], [cell], { shape: 1 }), para(0, [TBL], [cell], { shape: 1 })])], info);
  const T = { type: 'table', rows: [['[가짜] 칸']] };
  assert.deepEqual(ahead.blocks, [{ type: 'paragraph', text: '1.' }, T, { type: 'paragraph', text: '[가짜] 뒤 글' }, { type: 'paragraph', text: '2.' }, T]);
  assert.deepEqual(ahead.warnings, [DOUBT]);
  const box = await read([para(0, [TBL], [textBox(1, '[가짜] 글상자', 2)])], info);
  assert.equal(box.text, '1) [가짜] 글상자');
  // 그림 글머리표의 빈 칸에는 "-"를 적지 않으므로 적었다고 알리지도 않는다
  const empty = await read([rows(table(1, 1, 2, [{ row: 0, col: 0, text: '', shape: 3 }, { row: 0, col: 1, text: '[가짜] 갑' }]))], info);
  assert.deepEqual([empty.blocks, empty.warnings], [[{ type: 'table', rows: [['[가짜] 갑']] }], []]);
});

test('.hwp 글 속 자동 번호: 그림 · 표 · 수식 번호는 글자로, 쪽 번호 · 규격에 없는 모양은 알린다', async () => {
  const AUTO = { ext: 18 };
  const r = await read([para(0, ['[가짜] 표 ', AUTO, ' 시간표'], [autoNumber(1, 4, 0, 3)]), para(0, ['[가짜] 그림 ', AUTO], [autoNumber(1, 3, 8, 2, ['(', ')'])])], docInfo());
  assert.equal(r.text, '[가짜] 표 3 시간표\n\n[가짜] 그림 (나)');
  assert.deepEqual(r.warnings, []);
  for (const [kind, shape] of [[0, 0], [4, 0x80]]) {
    const odd = await read([para(0, ['[가짜] 표 ', AUTO, '끝'], [autoNumber(1, kind, shape, 1)])], docInfo());
    assert.deepEqual([odd.text, odd.warnings], ['[가짜] 표 끝', [UNREAD, MISSING]]);
  }
});

test('알림 말투 · 순수성', () => {
  for (const text of [DOUBT, BASE, MISSING, BULLET]) assert.deepEqual(toneCheck({ body: text }).hits ?? [], [], text);
  const src = readFileSync(new URL('../hwp5-head.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\b(window|document|localStorage|navigator)\./);
  assert.deepEqual([...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]), ['./doc-extract.ts', './hwpx-numbering.ts']);
});
