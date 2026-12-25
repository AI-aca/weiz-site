/**
 * PDF 글자를 이 기기에서 글 · 표로(../pdf-text.ts) · 가져갈 글(../make-from-files.ts carryTexts) · 워드 자동 번호(../doc-extract.ts) — 글 종류 × 자료 표 2026-12-25.
 * 조각은 pdf.js getTextContent 모양으로 지어낸 것. 실제 pdf.js 로 여는 것은 matrix.e2e.mjs 가 본다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { garbled, pdfPageText, pdfTextFrom, type PdfPiece } from '../pdf-text.ts';
import * as text391 from '../pdf-text.ts';
import * as pass391 from '../make-from-pass.ts';
import * as files from '../make-from-files.ts';
import { PASS_TEXT, lessonFrom } from '../make-from-pass.ts';
import type { MfExtracted } from '../make-from-read.ts';
import { extractDocx } from '../doc-extract.ts';
import { buildZip } from './hwp-fixtures.ts';

/** 글자 하나의 폭: 한글 = 크기, 그 밖 = 절반 */
const wide = (s: string, size: number) => [...s].reduce((n, c) => n + (c.charCodeAt(0) < 256 ? size / 2 : size), 0);
const at = (x: number, y: number, str: string, size = 10): PdfPiece => ({ str, transform: [size, 0, 0, size, x, y], width: wide(str, size) });

test('줄 · 문단: 위에서 아래로, 글자마다 끊긴 조각은 붙이고 틈은 띄어쓰기로, 벌어진 문단은 빈 줄로, 쪽 번호는 뺀다', () => {
  const chars = [...'가짜안내'].map((c, i) => at(60 + i * 10, 780, c));
  const text = pdfPageText([at(60, 740, '둘째 문단입니다.'), ...chars, at(104, 780, '글'), at(60, 766, '이어지는 줄'), at(290, 30, '- 1 -')]);
  assert.equal(text, '가짜안내 글\n이어지는 줄\n\n둘째 문단입니다.');
});

test('표: 칸 자리가 맞는 줄은 표로, 빈칸은 그 자리에, 가운데 맞춘 머리 칸도', () => {
  const text = pdfPageText([
    at(60, 780, '[가짜] 새 반 안내'),
    at(75, 760, '반'), at(205, 760, '요일'), at(330, 760, '시간'),
    at(60, 740, '가짜 심화반'), at(200, 740, '화, 목'), at(320, 740, '17:00~19:00'),
    at(60, 720, '가짜 기본반'), at(320, 720, '16:00~17:30'),
    at(60, 690, '문의는 센터로 주세요.'),
  ]);
  assert.equal(text, '[가짜] 새 반 안내\n\n| 반 | 요일 | 시간 |\n| --- | --- | --- |\n| 가짜 심화반 | 화, 목 | 17:00~19:00 |\n| 가짜 기본반 |  | 16:00~17:30 |\n\n문의는 센터로 주세요.');
});

test('두 단으로 짠 줄글은 표로 보지 않고 왼쪽 단 다음에 오른쪽 단', () => {
  const l = ['왼쪽 단의 첫째 줄에 적은 가짜 글', '왼쪽 단의 둘째 줄에 적은 가짜 글', '왼쪽 단의 셋째 줄에 적은 가짜 글', '왼쪽 단의 넷째 줄에 적은 가짜 글'];
  const r = l.map((s) => s.replace('왼쪽', '오른쪽'));
  const text = pdfPageText(l.flatMap((s, i) => [at(40, 780 - i * 14, s, 9), at(320, 780 - i * 14, r[i], 9)]));
  assert.equal(text, [...l, ...r].join('\n'));
});

test('못 읽는 PDF 는 지어내지 않고 상태로: 글자 없음(스캔) · 글자표 없음 · 일부 쪽만 스캔 · 쪽 상한', () => {
  assert.deepEqual(pdfTextFrom([[], [at(290, 30, '2')]]), { state: 'scan', text: '', pages: 2, blank: [], thin: [], left: 0 });
  const bad = '\u0001\u0002\u0003\u0004\u0005\u0006\u0007\u0008\u000e\u000f\u0010\u0011\u0012\u0013';
  assert.equal(garbled(bad), true);
  assert.equal(garbled('가짜 안내 ①②③ — ※ 2027년'), false);
  assert.deepEqual(pdfTextFrom([[at(60, 780, bad)]]), { state: 'garbled', text: '', pages: 1, blank: [], thin: [], left: 0 });
  const some = pdfTextFrom([[at(60, 780, '[가짜] 겨울 방학 운영 시간 안내')], []], 5);
  assert.deepEqual([some.state, some.text, some.blank, some.left], ['text', '[가짜] 겨울 방학 운영 시간 안내', [2], 3]);
});

test('다 읽지 못한 PDF: 몇 쪽부터 몇 쪽을 왜 못 읽었는지 말한다 — 스캔한 쪽 · 도장만 찍힌 스캔 쪽 · 60쪽 뒤 · 빈 종이는 못 읽은 쪽이 아니다(PR 391 채점 (가))', () => {
  const full = [at(60, 780, '[가짜] 겨울 방학 운영 시간을 안내합니다. '.repeat(6))];
  const r = pdfTextFrom([full, [], [], full, [at(60, 20, '가짜 스캐너로 찍음')], [], [at(60, 780, '짧은 표지')]], 70, ['none', 'image', 'image', 'image', 'image', 'none', 'none']);
  const { PDF_TEXT_WORDS } = text391;
  assert.deepEqual([r.blank, r.thin, r.left], [[2, 3], [5], 63]);
  assert.equal(text391.partial(r), true);
  const line = PDF_TEXT_WORDS.gatePart('가짜.pdf', r);
  assert.match(line, /^가짜\.pdf: PDF 70쪽 가운데 1쪽 · 4~7쪽의 글자만 뽑아 넘깁니다\./);
  for (const re of [/2~3쪽은 글자가 없는 그림 쪽\(스캔 등\)이라 읽지 못했습니다/, /5쪽은 글자가 거의 없는 그림 쪽/, /8~70쪽은 한 번에 7쪽까지만 읽어 보지 않았습니다/]) assert.match(line, re);
  assert.match(PDF_TEXT_WORDS.read(r), /PDF 70쪽 가운데 1쪽 · 4~7쪽의 글자/);
  assert.match(PDF_TEXT_WORDS.gaps('가짜.pdf', r), /^가짜\.pdf: 2~3쪽은/);
  const all = pdfTextFrom([full, []], 2, ['none', 'none']);
  assert.equal(text391.partial(all), false);
  assert.equal(PDF_TEXT_WORDS.gaps('가짜.pdf', all), '');
  assert.match(PDF_TEXT_WORDS.read(all), /^이 기기에서 PDF 글자 [\d,]+자를 뽑았습니다\.$/);
  assert.equal(text391.pageList([7, 1, 2, 3]), '1~3쪽 · 7쪽');
});

test('[AI 로 PDF 읽고 넘기기] 옆 글: 보내는 것을 그대로 — 문서 글 · 메모 · 답 · 문서 속 그림은 넣었을 때만(PR 391 채점 (나))', () => {
  const none = { docs: false, memo: false, asked: false, docPics: false, photos: false };
  const { PDF_TEXT_WORDS } = text391;
  assert.equal(typeof PDF_TEXT_WORDS.gateSend, 'function', '단추가 보내는 것을 적은 글이 없음');
  assert.match(PDF_TEXT_WORDS.gateSend(none), /누르면 PDF 를 AI 에 보내고, AI 가 읽어 정리한 글을 넘깁니다\. 그림이 든 PDF 쪽은 보내기 전에 보여 드리고, 넣기로 고른 쪽만 보냅니다\.$/);
  const all = PDF_TEXT_WORDS.gateSend({ docs: true, memo: true, asked: true, docPics: true, photos: true });
  for (const s of ['PDF 와 함께 넣은 문서 글 · 메모 · 물음에 적은 답도 AI 에 보내고', '문서 속 그림은 글자가 있을 만한 것을 보내기 전에 보여 드리고, 넣기로 고른 그림만 보냅니다', '따로 넣은 사진은 보내지 않습니다']) assert.ok(all.includes(s), all);
});

test('칸이 좁은 표: 칸 셋 · 줄 셋 이상에서 같은 자리에 틈이 이어지면 표로 — 틈이 어긋난 줄글은 줄글 그대로(PR 391 채점 (라))', () => {
  const row = (y: number, cells: string[], xs: number[]) => cells.map((c, i) => at(xs[i], y, c, 14));
  const xs = [60, 145, 195, 242];
  const text = pdfPageText([...row(780, ['반', '과목', '학년', '요일'], xs), ...row(760, ['가짜 심화', '수학', '중1', '화, 목'], xs), ...row(740, ['가짜 기본', '과학', '초5', '월, 수'], xs), at(60, 700, '문의는 센터로', 14)]);
  assert.equal(text, '| 반 | 과목 | 학년 | 요일 |\n| --- | --- | --- | --- |\n| 가짜 심화 | 수학 | 중1 | 화, 목 |\n| 가짜 기본 | 과학 | 초5 | 월, 수 |\n\n문의는 센터로');
  const prose = pdfPageText([...row(780, ['가짜 글이', '넓게', '띄어짐'], [60, 140, 190]), ...row(760, ['둘째 줄은 조금 더', '긴 글', '이다'], [60, 200, 255]), ...row(740, ['셋째', '줄', '끝'], [60, 110, 150])]);
  assert.doesNotMatch(prose, /\|/);
});

test('가져갈 글: PDF 에서 뽑은 글자도 문서와 함께 · AI 에 보낼 글에는 넣지 않는다(파일째 가므로)', () => {
  const f = files as unknown as { carryTexts?: (i: readonly files.MfItem[], memo: string) => string };
  const pdf: files.MfItem = { id: 'a', kind: 'pdf', name: '가짜.pdf', size: 1, text: 'PDF 글' };
  const doc: files.MfItem = { id: 'b', kind: 'hwp', name: '가짜.hwp', size: 1, text: '한글 글' };
  assert.equal(f.carryTexts?.([doc, pdf], '메모 글'), '== 문서 1 ==\n한글 글\n\n== 문서 2 ==\nPDF 글\n\n== 메모 ==\n메모 글');
  assert.equal(f.carryTexts?.([pdf], ''), 'PDF 글');
  assert.equal(files.joinTexts([pdf], ''), null);
  assert.deepEqual(files.joinTexts([doc, pdf], ''), { source: 'docx', text: '한글 글' });
  // 글자로 읽은 둘째 PDF 는 자료 기록에 "텍스트 파일"로 남지 않는다
  assert.equal(files.docFormat([{ ...pdf, kind: 'txt' }], ''), 'mixed');
});

test('메모 · 텍스트의 탭 표(엑셀에서 복사)는 표로 — 한 줄뿐이거나 칸 수가 다르면 그대로', () => {
  const f = files as unknown as { tabTables?: (t: string) => string };
  assert.equal(f.tabTables?.('[가짜] 새 반\n반\t요일\n심화|반\t화목\n문의는 센터로'), '[가짜] 새 반\n\n| 반 | 요일 |\n| --- | --- |\n| 심화\\|반 | 화목 |\n\n문의는 센터로');
  assert.equal(f.tabTables?.('\t들여 쓴 글\n\t또 들여 쓴 글\n가\t나'), '\t들여 쓴 글\n\t또 들여 쓴 글\n가\t나');
  assert.equal(files.joinTexts([], '반\t요일\n가짜반\t화목')?.text, '| 반 | 요일 |\n| --- | --- |\n| 가짜반 | 화목 |');
});

test('메모에 붙여 넣은 표는 텍스트 파일과 같은 길(글자 자료)로 — 표가 없는 메모는 메모 그대로', () => {
  assert.equal(files.joinTexts([], '반\t요일\n가짜반\t화목')?.source, 'docx');
  assert.equal(files.joinTexts([], '가짜반은 화목 | 금요일')?.source, 'memo');
});

test('자료가 여럿일 때 붙는 구분 줄("== 문서 1 ==")은 어떤 수업 칸에 넣지 않는다', () => {
  assert.equal(lessonFrom('== 문서 1 ==\n[가짜] 물의 상태 변화 실험\n\n== 문서 2 ==\n붙임'), '[가짜] 물의 상태 변화 실험');
  assert.equal(lessonFrom('== 문서 1 ==\n\n== 메모 =='), '');
});

test('넘겨받은 화면 안내: 가져온 글자가 없으면 넣었다고 말하지 않는다', () => {
  const note = PASS_TEXT.note as (n: number, text?: boolean) => string;
  assert.match(note(0, true), /글자를 \[AI 에게 전할 말\]에 넣었습니다/);
  assert.doesNotMatch(note(2, false), /글자를 \[AI 에게 전할 말\]에 넣었습니다/);
  assert.match(note(2, false), /가져온 글자는 없습니다.*사진 후보 2장/);
});

test('읽은 뒤 넘기는 글: AI 가 정리한 글을 자료의 글자라고 말하지 않고, 잘려 나간 것을 넣었다고 말하지 않는다(PR 391 채점 (가))', () => {
  const x = { kind_suggest: 'center_misc', title: '[가짜] 겨울 행사', points: [{ text: '첫째 요점' }], sections: [], tables: [], facts: { classes: [], event: null, dates: [] }, omitted: [] } as unknown as MfExtracted;
  const go = (src: string, o: Partial<{ passed: boolean; pdf: boolean; max: number }> = {}, of: MfExtracted | null = x) => pass391.passParts(of, src, { passed: true, pdf: false, max: 1000, ...o });
  assert.equal(typeof pass391.passParts, 'function', '넘긴 글의 바탕을 알 길이 없음');
  assert.deepEqual(go('자료 글'), { text: '자료 글', from: 'src', notes: [] });
  assert.equal(go('').from, 'ai');
  const both = go('자료 글', { pdf: true });
  assert.equal(both.from, 'both');
  assert.ok(both.text.indexOf('겨울 행사') < both.text.indexOf('자료 글'));
  assert.match(PASS_TEXT.note(0, both.from), /AI 가 자료를 읽고 정리한 글\(앞\)과 자료의 글자\(뒤\)/);
  const long = go('자료 글', { pdf: true, max: 8 });
  assert.equal(long.from, 'ai');
  assert.doesNotMatch(PASS_TEXT.note(0, long.from), /자료의 글자/);
  assert.match(long.notes.join(' '), /가져온 글 [\d,]+자 가운데 앞 8자만/);
  const none = go('자료 글', { pdf: true }, null);
  assert.deepEqual([none.from, none.notes], ['src', [PASS_TEXT.aiEmpty]]);
});

// ── 워드 자동 번호 ──
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const lvl = (i: number, fmt: string, text: string, start = 1) => `<w:lvl w:ilvl="${i}"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
const p = (text: string, num?: [string, number], style?: string) =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${num ? `<w:numPr><w:ilvl w:val="${num[1]}"/><w:numId w:val="${num[0]}"/></w:numPr>` : ''}</w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
async function word(body: string): Promise<string> {
  const r = await extractDocx(
    buildZip([
      { name: 'word/document.xml', content: `<w:document ${NS}><w:body>${body}</w:body></w:document>` },
      {
        name: 'word/numbering.xml',
        content: `<w:numbering ${NS}><w:abstractNum w:abstractNumId="0">${lvl(0, 'decimal', '%1.')}${lvl(1, 'ganada', '%2)')}${lvl(2, 'decimal', '%1-%3')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${lvl(0, 'decimal', '제%1조', 3)}</w:abstractNum><w:abstractNum w:abstractNumId="2">${lvl(0, 'hebrew1', '%1.')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num><w:num w:numId="3"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="2"/></w:num></w:numbering>`,
      },
      { name: 'word/styles.xml', content: `<w:styles ${NS}><w:style w:type="paragraph" w:styleId="ListNumber"><w:name w:val="List Number"/><w:pPr><w:numPr><w:numId w:val="3"/></w:numPr></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Sub"><w:name w:val="가짜"/><w:basedOn w:val="ListNumber"/></w:style></w:styles>` },
    ]),
  );
  assert.equal(r.ok, true);
  return r.ok ? r.text : '';
}

test('워드 자동 번호: 차례대로 센 번호로(모두 "1." 이 아니라) — 아랫 수준은 다시 처음부터, 사이 문단을 건너 이어 세고, 다시 시작하는 목록은 1부터', async () => {
  const text = await word([p('하나', ['1', 0]), p('가지', ['1', 1]), p('나지', ['1', 1]), p('둘', ['1', 0]), p('가지', ['1', 1]), p('깊이', ['1', 2]), p('사이 글'), p('셋', ['1', 0]), p('새 목록', ['2', 0])].join(''));
  assert.equal(text, '1. 하나\n  가) 가지\n  나) 나지\n2. 둘\n  가) 가지\n    2-1 깊이\n\n사이 글\n\n3. 셋\n1. 새 목록');
});

test('워드 자동 번호: 문단 모양에 붙은 번호 · "제n조" · 모르는 번호 모양은 지어내지 않고 지금처럼 "1."', async () => {
  assert.equal(await word([p('첫 조', undefined, 'ListNumber'), p('다음 조', undefined, 'Sub'), p('모르는 모양', ['4', 0])].join('')), '제3조 첫 조\n제4조 다음 조\n1. 모르는 모양');
});
