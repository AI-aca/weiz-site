/**
 * 자료로 만들기 W-H 단위 시험 — 순수 조각(../make-from-read.ts) · 원문 보기의 자리 찾기(../editor/source-view.ts).
 * 서버 함수 ai-extract 의 실제 흐름(handle, 가짜 모드 — 제미나이 · DB 없음)이 낸 응답을 화면 읽기에 그대로 넣어
 * 요청 · 응답 약속이 맞는지, 채운 칸의 "자료의 어디서"가 보낸 자료에 글자 그대로 있는지(지어낸 값 0)를 본다. 입력은 모두 직접 지은 [가짜].
 *
 * 실행: node --test src/lib/admin/__tests__/make-from.test.ts (editor.test.ts 가 불러 CI 단위 시험에도 든다)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  badTypeText,
  MF_FAIL,
  MF_FILES_CLOSED,
  MF_PROBLEM,
  MF_TEXT,
  classRows,
  clearField,
  composeText,
  datesTable,
  eventEnrolledHint,
  eventKindFrom,
  eventForm,
  extractFacts,
  fieldAt,
  fieldLabel,
  fileYellowKeys,
  kindChoices,
  kindLabel,
  kindToTemplate,
  MF_DAILY,
  MF_GATED,
  gateHref,
  gateLabel,
  gateWhere,
  hangulLabel,
  isGated,
  serverLevel,
  MF_LIMITS,
  MF_MIN_BUILD,
  pickFile,
  readExtractResponse,
  readExtracted,
  fileKind,
  readImageKinds,
  tableText,
  problemText,
  whereLabel,
  yellowKeys,
  type MfExtracted,
} from '../make-from-read.ts';
import { blockAfter, SCHOOL_READ_LIMIT, readSchoolNames, schoolNamesOf, FIX_LIMITS, MF_FIX_TEXT, fillAsks, fixBlock, fixField, noticeFit, toneBlock, withExtras, withFixes, FOLD_MIN, MF_CHECK_TEXT, classLine, classOf, classStates, nameAsks, namesOpen, restoredWheres, stateLine, whereKey, withNames } from '../make-from-check.ts';
import { MF_FILES_TEXT, addBlock, filesOf, joinTexts, moveItem, sendBlock, withoutItem, type MfItem } from '../make-from-files.ts';
import * as mfFiles from '../make-from-files.ts';
import { FACTS_FOLD, factsFolded, SOURCE_TEXT, findQuote, quoteSpans, readExtractRecord, sourceLabel } from '../editor/source-view.ts';
import { EMPTY_EVENT_FORM } from '../post-event-input.ts';
import { maskMemo, noAnswers } from '../ai-write.ts';
import { handle } from '../../../../supabase/functions/ai-extract/handler.ts';
import { TEXT_MAX, FILE_MAX_BYTES } from '../../../../supabase/functions/ai-extract/config.ts';
import { EXTRACT_TEXT_LIMITS, toneBlockOf } from '../../../../supabase/functions/ai-extract/verify.ts';
import { KINDS as SERVER_KINDS } from '../../../../supabase/functions/ai-extract/config.ts';
import { TEXT_DECODE_MESSAGE, cutText, decodeText } from '../text-decode.ts';
import { HANDOFF_CATEGORY, HANDOFF_MS, forgetHandoffs, handoffDraft, handoffKey, handoffText, putHandoff, takeHandoff } from '../make-from-handoff.ts';

const MB = 1024 * 1024;

// ── 파일 나누기 ─────────────────────────────────────────

test('파일: .docx · .hwp · .hwpx · .pdf · 사진은 받고(한글은 이 기기에서 읽음), 다른 형식 · 10MB 초과 · 빈 파일은 막는다', () => {
  assert.deepEqual(pickFile({ name: '운영안.docx', type: '', size: 2000 }), { kind: 'docx', mime: 'docx' });
  assert.deepEqual(pickFile({ name: '안내.PDF', type: 'application/pdf', size: 2000 }), { kind: 'pdf', mime: 'application/pdf' });
  assert.deepEqual(pickFile({ name: 'a.jpg', type: 'image/jpeg', size: 2000 }), { kind: 'image', mime: 'image/jpeg' });
  assert.deepEqual(pickFile({ name: 'a.jpeg', type: '', size: 2000 }), { kind: 'image', mime: 'image/jpeg' });
  assert.deepEqual(pickFile({ name: 'a.png', type: 'image/png', size: 2000 }), { kind: 'image', mime: 'image/png' });
  assert.deepEqual(pickFile({ name: 'a.webp', type: 'image/webp', size: 2000 }), { kind: 'image', mime: 'image/webp' });
  assert.deepEqual(pickFile({ name: '공문.hwp', type: '', size: 2000 }), { kind: 'hwp', mime: 'hwp' });
  assert.deepEqual(pickFile({ name: '공문.HWPX', type: '', size: 2000 }), { kind: 'hwp', mime: 'hwp' });
  assert.deepEqual(pickFile({ name: '공문', type: 'application/x-hwp', size: 2000 }), { kind: 'hwp', mime: 'hwp' });
  assert.deepEqual(pickFile({ name: '공문.hwp', type: '', size: 10 * MB + 1 }), { kind: 'bad', code: 'size' });
  assert.deepEqual(pickFile({ name: '공문.hwpx', type: '', size: 0 }), { kind: 'bad', code: 'empty' });
  for (const n of ['a.gif', 'a.BMP', 'a.avif']) assert.deepEqual(pickFile({ name: n, type: '', size: 2000 }), { kind: 'bad', code: 'convert' }, n);
  assert.deepEqual(pickFile({ name: 'a.gif', type: 'image/gif', size: 0 }), { kind: 'bad', code: 'empty' });
  assert.deepEqual(pickFile({ name: 'a.heic', type: 'image/heic', size: 2000 }), { kind: 'bad', code: 'heic' });
  for (const n of ['a.xlsx', 'a.XLSM', 'a.csv', 'a.tsv']) assert.deepEqual(pickFile({ name: n, type: 'application/vnd.ms-excel', size: 2000 }), { kind: 'sheet', mime: 'sheet' }, n);
  // 옛 형식은 받지 않지만 무엇으로 저장하면 되는지 말한다
  for (const n of ['a.doc', 'a.xls', 'a.pptx']) assert.deepEqual(pickFile({ name: n, type: '', size: 2000 }), { kind: 'bad', code: 'type' }, n);
  assert.match(badTypeText('a.doc'), /옛 워드\(\.doc\).*\.docx/);
  assert.match(badTypeText('a.xls'), /옛 엑셀\(\.xls\).*\.xlsx/);
  assert.match(badTypeText('a.pptx'), /PDF로 저장해 올려 주세요/);
  assert.equal(badTypeText('a.zip'), MF_TEXT.badType);
  assert.equal(sourceLabel({ source: 'docx', file: 'sheet' }), '엑셀에서 뽑은 글자');
  assert.equal(mfFiles.docFormat([{ id: '1', kind: 'sheet', name: 'a.xlsx', size: 1, text: '가' }], ''), 'sheet');
  assert.deepEqual(joinTexts([{ id: '1', kind: 'sheet', name: 'a.xlsx', size: 1, text: '가' }], ''), { source: 'docx', text: '가' });
  assert.deepEqual(pickFile({ name: 'a.pdf', type: 'application/pdf', size: 10 * MB }), { kind: 'pdf', mime: 'application/pdf' });
  assert.deepEqual(pickFile({ name: 'a.pdf', type: 'application/pdf', size: 10 * MB + 1 }), { kind: 'bad', code: 'size' });
  assert.deepEqual(pickFile({ name: 'a.pdf', type: 'application/pdf', size: 0 }), { kind: 'bad', code: 'empty' });
  // "PDF로 저장" 안내는 읽지 못했을 때의 글에만 — 받는 파일 도움말에는 없다
  assert.match(MF_TEXT.hwp, /PDF로 저장/);
  assert.doesNotMatch(MF_TEXT.fileHelp, /PDF로 저장/);
  assert.match(MF_TEXT.fileHelp, /한글\(\.hwp · \.hwpx\)/);
  assert.match(MF_TEXT.badType, /한글\(\.hwp · \.hwpx\)/);
  assert.equal(
    MF_TEXT.hwpRead('hwpx', { paragraphCount: 12, tableCount: 2, charCount: 1234, truncated: false }),
    '한글(.hwpx)에서 문단 12개 · 표 2개 · 글자 1,234자를 읽었습니다.',
  );
  assert.equal(
    MF_TEXT.hwpRead('hwp', { paragraphCount: 1, tableCount: 0, charCount: 15000, truncated: true }),
    '한글(.hwp)에서 문단 1개 · 표 0개 · 글자 15,000자를 읽었습니다. 뒷부분은 12,000자에서 잘렸습니다.',
  );
  assert.equal(
    MF_TEXT.hwpRead('hwpx', { paragraphCount: 3, headingCount: 2, tableCount: 0, charCount: 90, truncated: false }),
    '한글(.hwpx)에서 제목 2개 · 문단 3개 · 표 0개 · 글자 90자를 읽었습니다.',
  );
  assert.equal(hangulLabel('hwp'), '한글(.hwp)');
  assert.equal(MF_TEXT.privacy, '학생 이름 · 전화번호가 든 자료는 올리지 마세요');
});

// ── 텍스트 파일 · 긴 메모(원장님 요구 2026-12-22 "TXT파일 … 잘 들어갈 수 있는 구조") ─────────────────

const TXT = '[가짜] 겨울방학 휴원 안내\n2월 14일은 쉽니다. 실내화를 챙겨 주세요.';
const utf16 = (s: string, le: boolean, bom: boolean): Uint8Array => {
  const out: number[] = bom ? (le ? [0xff, 0xfe] : [0xfe, 0xff]) : [];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    out.push(...(le ? [c & 0xff, c >> 8] : [c >> 8, c & 0xff]));
  }
  return Uint8Array.from(out);
};
// CP949(완성형) 바이트: "겨울 휴원 안내" — 미리 뽑아 둔 값(Node 에는 euc-kr 인코더가 없다)
const CP949 = Uint8Array.from([0xb0, 0xdc, 0xbf, 0xef, 0x20, 0xc8, 0xde, 0xbf, 0xf8, 0x20, 0xbe, 0xc8, 0xb3, 0xbb]);

test('텍스트 파일(.txt): 받는 형식이고, UTF-8 · BOM · UTF-16(앞뒤 · BOM 없이도) · 한글 완성형(CP949)을 깨짐 없이 읽는다', () => {
  assert.deepEqual(pickFile({ name: '휴원 안내.txt', type: '', size: 200 }), { kind: 'txt', mime: 'text/plain' });
  assert.deepEqual(pickFile({ name: '메모', type: 'text/plain', size: 200 }), { kind: 'txt', mime: 'text/plain' });
  assert.deepEqual(pickFile({ name: '큰.txt', type: 'text/plain', size: 10 * MB + 1 }), { kind: 'bad', code: 'size' });
  assert.match(MF_TEXT.fileHelp, /텍스트\(\.txt\)/);
  const u8 = new TextEncoder().encode(TXT);
  const cases: [string, Uint8Array, string][] = [
    ['UTF-8', u8, 'utf-8'],
    ['UTF-8 BOM', Uint8Array.from([0xef, 0xbb, 0xbf, ...u8]), 'utf-8'],
    ['UTF-16LE BOM', utf16(TXT, true, true), 'utf-16le'],
    ['UTF-16BE BOM', utf16(TXT, false, true), 'utf-16be'],
    ['UTF-16LE BOM 없음', utf16(TXT, true, false), 'utf-16le'],
  ];
  // 한글만 든 짧은 UTF-16 을 BOM 없이(메모장은 늘 BOM 을 붙인다) — 짐작하지 않고 쉬운 안내로 막는다(깨진 글이 AI 로 가지 않게)
  assert.deepEqual(decodeText(utf16('겨울방학휴원안내', false, false)), { ok: false, code: 'encoding' });
  for (const [name, bytes, enc] of cases) {
    const r = decodeText(bytes);
    assert.equal(r.ok, true, name);
    if (!r.ok) continue;
    assert.equal(r.encoding, enc, name);
    assert.equal(r.text, TXT, name);
  }
  const cp = decodeText(CP949);
  assert.equal(cp.ok && cp.text, '겨울 휴원 안내');
  assert.equal(cp.ok && cp.encoding, 'cp949');
  // 줄바꿈은 \n 하나로
  const crlf = decodeText(new TextEncoder().encode('[가짜] 가\r\n나'));
  assert.equal(crlf.ok && crlf.text, '[가짜] 가\n나');
});

test('텍스트 파일(.txt): 글자가 아닌 파일 · 빈 파일 · 판별 실패는 쉬운 말로 막고, 길면 문서 상한에서 잘랐다고 알린다', () => {
  const bin = decodeText(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x01, 0x02, 0x03]));
  assert.deepEqual(bin, { ok: false, code: 'binary' });
  assert.deepEqual(decodeText(new TextEncoder().encode('  \n ')), { ok: false, code: 'empty' });
  assert.deepEqual(decodeText(Uint8Array.from([0xff, 0xff, 0xc0, 0xc0, 0xfe, 0x80, 0x81])), { ok: false, code: 'encoding' });
  // 무엇을 하면 되는지까지(메모장 다시 저장 · 메모 칸에 붙여 넣기)
  assert.match(TEXT_DECODE_MESSAGE.encoding, /메모장에서 열어 \[다른 이름으로 저장\].*메모 칸에 붙여 넣어/);
  assert.doesNotMatch(TEXT_DECODE_MESSAGE.binary + TEXT_DECODE_MESSAGE.empty, /encoding|바이너리/i);
  const long = '가'.repeat(MF_LIMITS.docxWide + 5);
  assert.deepEqual(cutText(long, MF_LIMITS.docxWide), { text: '가'.repeat(MF_LIMITS.docxWide), cut: true, length: MF_LIMITS.docxWide + 5 });
  assert.deepEqual(cutText('[가짜] 짧음', 100), { text: '[가짜] 짧음', cut: false, length: 7 });
  assert.match(MF_TEXT.txtRead('utf-8', 41234, true, 40000), /41,234자.*40,000자/);
});

test('긴 메모: 서버 메모 상한(1,000자)을 넘으면 문서 글로 보내 잘리지 않고, 화면 상한을 넘으면 잘랐다고 알린다', () => {
  const memo = '가'.repeat(MF_LIMITS.memo + 1);
  assert.deepEqual(joinTexts([], memo), { source: 'docx', text: memo });
  assert.deepEqual(joinTexts([], '가'.repeat(MF_LIMITS.memo)), { source: 'memo', text: '가'.repeat(MF_LIMITS.memo) });
  assert.ok(MF_LIMITS.memo + 1 <= TEXT_MAX.docx);
  assert.match(MF_TEXT.memoCut(45000, 40000), /45,000자 가운데 앞 40,000자만 넣었습니다/);
});

test('상한이 서버 함수와 맞다(메모 1,000자 같음 · 화면 워드 글자는 서버 상한 이하 · 파일 10MB 같음)', async () => {
  const { MF_LIMITS } = await import('../make-from-read.ts');
  assert.equal(MF_LIMITS.memo, TEXT_MAX.memo);
  // 서버는 40,000자까지 받는다(P3). 화면이 40,000자로 뽑아 보내는 것은 P6 — 그 전에는 화면 값(12,000)이 서버 상한 안이면 된다
  assert.ok(MF_LIMITS.docx <= TEXT_MAX.docx, `${MF_LIMITS.docx} <= ${TEXT_MAX.docx}`);
  assert.equal(MF_LIMITS.fileBytes, FILE_MAX_BYTES);
});

// ── 응답 읽기 ─────────────────────────────────────────

const F = (value: string | string[], quote: string, status = 'ok', guess: string[] = []) => ({ value, quote, status, guess, problem: null });
const E = (problem: string | null = null) => ({ value: '', quote: '', status: 'empty', guess: [], problem });
const CLASS = {
  name: F('중1 심화수학', '중1 심화수학'),
  subject: F('수학', '수학'),
  grade: F('중1', '중1'),
  days: F(['화', '목'], '화목'),
  start_time: F('17:00', '5시~7시', 'guess', ['pm']),
  end_time: F('19:00', '5시~7시', 'guess', ['pm']),
  start_date: F('2027-03-02', '3월 2일', 'guess', ['year']),
};
const SAMPLE = {
  kind_suggest: 'class_open',
  title: '[가짜] 중1 심화수학 새 반',
  points: [
    { text: '[가짜] 중1 심화수학 반을 엽니다', quotes: ['중1 심화수학'] },
    { text: '[가짜] 요점 둘', quotes: [] },
  ],
  sections: [{ heading: '[가짜] 수업', paragraphs: ['[가짜] 문단 하나', ''], quotes: ['화목'] }],
  tables: [{ caption: '[가짜] 일정', head: ['날짜', '내용'], rows: [['3월 2일', '개강 | 첫 수업']] }],
  facts: {
    classes: [CLASS],
    event: { date: E(), end_date: E(), start_time: E(), end_time: E(), place: E(), target: E(), capacity: E() },
    dates: [{ date: F('2027-03-02', '3월 2일', 'guess', ['year']), label: F('개강', '개강') }],
  },
  omitted: ['[가짜] 결석 처리 규정', ''],
};

test('응답 읽기: 성공 · 불합격(문장만 걸림) · 확인 필요 · 실패 · HTTP 401/404 · 모양이 다른 본문', () => {
  const ok = readExtractResponse({
    ok: true,
    run_id: 41,
    extracted: SAMPLE,
    warns: [{ rule: 'other_org', where: 'source', match: '[가짜]다른학원', why: '' }],
    blanked: [{ where: 'facts.classes.0.name', problem: 'privacy' }],
    checks: { passed: true, hits: [] },
  });
  assert.equal(ok.kind, 'done');
  if (ok.kind !== 'done') return;
  assert.equal(ok.passed, true);
  assert.equal(ok.run_id, 41);
  assert.equal(ok.extracted.points.length, 2);
  assert.deepEqual(ok.extracted.sections[0].paragraphs, ['[가짜] 문단 하나'], '빈 문단은 뺀다');
  assert.deepEqual(ok.extracted.omitted, ['[가짜] 결석 처리 규정']);
  assert.equal(ok.extracted.facts.event, null, '모두 빈 일정 칸은 없음으로');
  assert.deepEqual(ok.warns, [{ where: 'source', match: '[가짜]다른학원' }]);
  assert.deepEqual(ok.blanked, [{ where: 'facts.classes.0.name', problem: 'privacy' }]);

  const rej = readExtractResponse({
    ok: false,
    reason: 'rejected',
    run_id: 42,
    extracted: SAMPLE,
    hits: [{ rule: 'p1_number', field: 'title', sentence: 'x', match: '3', why: '[가짜] 이유', level: 'block' }],
    warns: [],
    blanked: [],
  });
  assert.equal(rej.kind === 'done' && !rej.passed && rej.hits.length === 1 && rej.hits[0].why === '[가짜] 이유', true);

  const conf = readExtractResponse({ ok: false, reason: 'confirm', code: 'name_confirm', suspects: [{ text: '가나다', index: 3, end: 6, why: '', field: 'text' }] });
  assert.deepEqual(conf, { kind: 'confirm', words: [{ word: '가나다', index: 3, end: 6 }] });

  assert.deepEqual(readExtractResponse({ ok: false, reason: 'limit_ours', code: 'ai_limit_total', message: 'x' }), {
    kind: 'failed',
    reason: 'limit_ours',
    message: '오늘 자료 읽기 횟수를 다 썼습니다. 밤 12시가 지나면 다시 쓸 수 있습니다. 지금 쓰려면 [직접 쓰기]를 누르세요.',
  });
  const input = readExtractResponse({ ok: false, reason: 'input', code: 'memo_too_long', message: '메모는 1,000자까지입니다.' });
  assert.equal(input.kind === 'failed' && input.message, '메모는 1,000자까지입니다.', '요청 값 오류는 서버 문구 그대로');
  assert.equal(readExtractResponse({ ok: false, reason: 'off', code: 'files_closed' }).kind, 'failed');
  const closed = readExtractResponse({
    ok: false,
    reason: 'off',
    code: 'files_closed',
    message: 'PDF · 사진 읽기는 아직 열지 않았습니다. 메모로 붙여 넣거나 칸에 직접 넣어 주세요.',
  });
  assert.equal(closed.kind === 'failed' && closed.message, 'PDF · 사진 읽기는 아직 열지 않았습니다. 메모로 붙여 넣거나 칸에 직접 넣어 주세요.', 'files_closed 는 서버 안내 그대로');
  const closedBare = readExtractResponse({ ok: false, reason: 'off', code: 'files_closed' });
  assert.equal(closedBare.kind === 'failed' && closedBare.message, MF_FILES_CLOSED, 'files_closed 문구가 없어도 전용 안내');
  // 화면이 문서 속 그림만 붙였을 때 그림을 빼고 다시 읽도록 알아볼 표시(PR #312 채점 권고 1)
  assert.equal(closed.kind === 'failed' && closed.filesClosed, true, 'files_closed 표시');
  const off = readExtractResponse({ ok: false, reason: 'off', code: 'mode_off', message: 'x' });
  assert.equal(off.kind === 'failed' && off.message, MF_FAIL.off, '다른 off 는 일반 문구');
  assert.equal(off.kind === 'failed' && off.aiOff, undefined, 'mode_off 는 AI 스위치 꺼짐이 아님(화면 판 꺼짐 길 그대로)');
  // AI 스위치 꺼짐(ai_off): 화면이 스위치 읽기를 놓쳤어도 꺼짐 화면으로 잇게 표시(PR #251 채점 권고 #2)
  const aiOff = readExtractResponse({ ok: false, reason: 'off', code: 'ai_off', message: 'x' });
  assert.deepEqual(aiOff, { kind: 'failed', reason: 'off', message: MF_FAIL.off, aiOff: true });
  const auth = readExtractResponse(null, 401);
  assert.equal(auth.kind === 'failed' && auth.reason, 'auth');
  const notDeployed = readExtractResponse({ code: 'NOT_FOUND' }, 404);
  assert.equal(notDeployed.kind === 'failed' && notDeployed.reason, 'off', '배포 전(404)은 쓸 수 없음');
  for (const junk of [null, 'x', [], { ok: true }, { ok: true, extracted: 'x' }, { reason: 'zzz' }]) {
    const r = readExtractResponse(junk);
    assert.equal(r.kind === 'failed' && r.reason, 'error', JSON.stringify(junk));
  }
});

test('칸 읽기: 모르는 상태 · 빈 값은 빈칸, 요일은 목록', () => {
  const x = readExtracted({
    facts: {
      classes: [{ name: { value: 'A', quote: 'A', status: 'weird' }, days: { value: ['화'], quote: '화', status: 'ok' }, grade: { value: '  ', quote: 'x', status: 'ok' } }],
    },
  });
  const c = x.facts.classes[0];
  assert.equal(c.name.status, 'empty');
  assert.deepEqual(c.days.value, ['화']);
  assert.equal(c.grade.status, 'empty');
  assert.equal(c.subject.status, 'empty', '없는 칸');
  assert.equal(x.kind_suggest, 'free');
});

// ── 글 종류 ─────────────────────────────────────────────

test('글 종류: 소식지는 소식지 틀(C2 — 고를 수 없으면 일반 공지 + 안내), 자유 글은 일반 공지, 센터 이야기 틀은 센터가 정해졌을 때만, 관문 셋', () => {
  const center = kindChoices('songdo');
  const common = kindChoices(null);
  assert.ok(center.includes('class_open') && center.includes('general_notice'));
  assert.ok(!center.includes('class_look') && !center.includes('study_note'), '수업 살펴보기 · 학습노트는 자료로 만들기에서 만들지 않음(사진 가리기 — #162 조건 ②)');
  assert.ok(!common.includes('class_look') && !common.includes('study_note'), '통합(센터 없음)에 센터 이야기 틀');
  assert.ok(center.includes('newsletter') && !center.includes('result_news'));
  assert.deepEqual(kindToTemplate('newsletter', center), { template: 'newsletter', note: null });
  assert.deepEqual(kindToTemplate('newsletter', ['general_notice']), { template: 'general_notice', note: MF_TEXT.newsletter });
  assert.deepEqual(kindToTemplate('free', center), { template: 'general_notice', note: null });
  assert.deepEqual(kindToTemplate('class_open', center), { template: 'class_open', note: null });
  assert.deepEqual(kindToTemplate('class_look', center), { template: 'general_notice', note: MF_TEXT.gate('수업 살펴보기') }, 'AI 가 제안해도 안내로');
  assert.deepEqual(kindToTemplate('study_note', common).note, MF_TEXT.gate('학습노트 및 우수일기'));
  assert.deepEqual(kindToTemplate('admission_story', common), { template: 'general_notice', note: MF_TEXT.admissionOwner }, '고를 수 없는 틀은 일반 공지 — 까닭을 알린다(글 종류 × 자료 표 12-23)');
  assert.ok(isGated('class_look') && isGated('study_note') && isGated(MF_DAILY) && !isGated('class_open'));
  assert.equal(gateHref('class_look'), '/admin/write/?template=class_look');
  // 센터 이모저모도 글 만들기 화면의 AI(사진 + AI 에게 전할 말) — 자료의 글자 · 사진을 넘긴다(원장님 요구 2026-12-22, upload-gaps B1)
  assert.equal(gateHref(MF_DAILY), '/admin/write/?template=center_misc');
  assert.equal(MF_TEXT.gate(gateLabel(MF_DAILY), gateWhere(MF_DAILY)), '센터 이모저모는 사진 얼굴 가리기를 거쳐야 해서 글 만들기 화면에서 씁니다.');
  assert.equal(kindLabel('class_open'), '개강반');
  assert.equal(kindLabel('free'), '자유 글(일반 공지)');
  assert.equal(kindLabel('newsletter'), '소식지');
});

// ── 노란 칸 ─────────────────────────────────────────────

test('노란 칸: 짐작 · 파일 칸만, 틀에 맞는 칸만, 비우기는 원래 결과를 바꾸지 않는다', () => {
  const x = readExtracted(SAMPLE);
  assert.deepEqual(yellowKeys(x, 'class_open'), ['c.0.start_time', 'c.0.end_time', 'c.0.start_date', 'd.0.date']);
  assert.deepEqual(yellowKeys(x, 'general_notice'), ['d.0.date'], '반 칸이 없는 틀은 반 노란 칸을 묻지 않는다');
  assert.equal(fieldLabel('c.0.start_date'), '반 1 개강일');
  assert.equal(fieldLabel('ev.place'), '장소');
  assert.equal(fieldLabel('d.0.label'), '일정 1 내용');
  const y = clearField(x, 'c.0.start_date');
  assert.equal(fieldAt(y, 'c.0.start_date')?.status, 'empty');
  assert.equal(fieldAt(x, 'c.0.start_date')?.status, 'guess', '원래 결과는 그대로');
  assert.deepEqual(yellowKeys(y, 'class_open'), ['c.0.start_time', 'c.0.end_time', 'd.0.date']);
  assert.equal(whereLabel('facts.classes.1.start_time'), '반 2 시작 시각');
  assert.equal(whereLabel('facts.event.place'), '일정 장소');
  assert.equal(whereLabel('tables.0.rows.3.1'), '표 1');
  assert.equal(whereLabel('title'), '제목');
});

// ── 글 조립 ─────────────────────────────────────────────

test('글 조립: 요약 = 첫 요점, 본문 = 남은 요점 · 소제목 · 표 · 일정(| 는 \\|), 불합격이면 문장 없이 표 · 일정만', () => {
  const x = readExtracted(SAMPLE);
  const ok = composeText(x, true);
  assert.equal(ok.title, '[가짜] 중1 심화수학 새 반');
  assert.equal(ok.summary, '[가짜] 중1 심화수학 반을 엽니다');
  assert.equal(
    ok.body,
    [
      '- [가짜] 요점 둘',
      '## [가짜] 수업\n\n[가짜] 문단 하나',
      '### [가짜] 일정\n| 날짜 | 내용 |\n| --- | --- |\n| 3월 2일 | 개강 \\| 첫 수업 |',
      '### 일정\n| 날짜 | 내용 |\n| --- | --- |\n| 2027-03-02 | 개강 |',
    ].join('\n\n'),
  );
  const rej = composeText(x, false);
  assert.deepEqual([rej.title, rej.summary], ['', '']);
  assert.ok(!rej.body.includes('[가짜] 요점') && !rej.body.includes('## [가짜] 수업'), '걸린 문장이 본문에 들어감');
  assert.ok(rej.body.startsWith('### [가짜] 일정'));
  assert.ok(!composeText(x, true, { dates: false }).body.includes('### 일정'), '직접 쓰기로 바꿀 때는 일정 칸을 넣지 않음');
  assert.equal(tableText({ caption: '', head: ['가', '나', '다'], rows: [['1']] }), '| 가 | 나 | 다 |\n| --- | --- | --- |\n| 1 |  |  |');
  assert.equal(datesTable(readExtracted({ facts: { dates: [{ date: E(), label: E() }] } })), '');
  // 긴 첫 요점(120자 넘음)은 요약에 넣지 않고 본문 목록으로
  const long = readExtracted({ ...SAMPLE, points: [{ text: '가'.repeat(121), quotes: [] }] });
  const c = composeText(long, true);
  assert.equal(c.summary, '');
  assert.ok(c.body.startsWith(`- ${'가'.repeat(121)}`));
});

test('반 칸 · 설명회 일정 칸: 빈 반은 빼고, 일시는 날짜와 시작 시각이 둘 다 있을 때만, 정원은 숫자만', () => {
  const x = readExtracted(SAMPLE);
  assert.deepEqual(classRows(x), [
    { name: '중1 심화수학', subject: '수학', grade: '중1', days: ['화', '목'], start_time: '17:00', end_time: '19:00', start_date: '2027-03-02', desc: '' },
  ]);
  assert.deepEqual(classRows(clearField(clearField(readExtracted({ facts: { classes: [{ name: F('A', 'A') }] } }), 'c.0.name'), 'c.0.name')), []);
  const ev = (o: Record<string, unknown>) =>
    readExtracted({ facts: { event: { date: E(), end_date: E(), start_time: E(), end_time: E(), place: E(), target: E(), capacity: E(), ...o } } });
  assert.deepEqual(
    eventForm(
      ev({ date: F('2027-01-16', '1월 16일'), start_time: F('10:30', '10시반'), end_time: F('12:00', '12시'), place: F('3층 강의실', '3층 강의실'), capacity: F('20', '20명') }),
      EMPTY_EVENT_FORM,
    ),
    {
      ...EMPTY_EVENT_FORM,
      at: '2027-01-16T10:30',
      end: '12:00',
      location: '3층 강의실',
      capacity: '20',
    },
  );
  const noTime = eventForm(ev({ date: F('2027-01-16', '1월 16일'), end_time: F('12:00', '12시'), capacity: F('스무', '스무 명') }), EMPTY_EVENT_FORM);
  assert.deepEqual([noTime.at, noTime.end, noTime.capacity], ['', '', ''], '날짜만 있으면 일시를 지어내지 않는다');
  const withTarget = eventForm(
    ev({ date: F('2027-01-16', '1월 16일'), start_time: F('10:30', '10시반'), target: F('재원생 대상 초5~중1 학부모', '재원생 대상 초5~중1 학부모') }),
    EMPTY_EVENT_FORM,
  );
  assert.deepEqual(withTarget.target_grades, ['초5', '초6', '중1']);
  assert.equal(withTarget.target, '재원생 대상 학부모');
  // 재채점 막음 #3: 자료에서 재원생 대상을 켜지 않는다(부정문 · 섞인 글을 가를 수 없다) — 알림(eventEnrolledHint)만
  assert.equal(withTarget.enrolled_only, false, '긍정 글이어도 체크는 켜지 않는다');
  for (const [target, sent] of [
    ['재원생 대상 초5~중1 학부모', ''],
    ['초5~중1 학부모', '재원생 대상이 아닙니다'],
    ['재원생 전용이 아닙니다', ''],
    ['재원생 학부모 및 일반 학부모', ''],
    ['초5~중1 학부모', '재원생 대상(일반생도 참석 가능)'],
  ]) {
    const x = ev({ date: F('2027-01-16', '1월 16일'), start_time: F('10:30', '10시반'), target: F(target, target) });
    assert.equal(eventForm(x, EMPTY_EVENT_FORM).enrolled_only, false, `켜지 않음: ${target} / ${sent}`);
    assert.equal(eventEnrolledHint(x, sent), true, `알림: ${target} / ${sent}`);
  }
  assert.equal(eventEnrolledHint(ev({ target: F('초5~중1 학부모', '초5~중1 학부모') }), '학부모 설명회'), false, '재원생이라는 말이 없으면 알림 없음');
  assert.equal(eventEnrolledHint(readExtracted({}), ''), false);
  // 부정 표현 · 비재원생 · 예비 학년 경계(막음 #2)
  const nonEnr = eventForm(
    ev({ date: F('2027-01-16', '1월 16일'), start_time: F('10:30', '10시반'), target: F('비재원생 초5~중1 학부모', '비재원생 초5~중1 학부모') }),
    EMPTY_EVENT_FORM,
  );
  assert.deepEqual(nonEnr.target_grades, ['초5', '초6', '중1']);
  assert.equal(nonEnr.enrolled_only, false, '비재원생은 재원생 대상을 켜지 않는다');
  const preGrade = eventForm(
    ev({ date: F('2027-01-16', '1월 16일'), start_time: F('10:30', '10시반'), target: F('예비 중1 학부모', '예비 중1 학부모') }),
    EMPTY_EVENT_FORM,
  );
  assert.deepEqual(preGrade.target_grades, []);
  assert.equal(preGrade.target, '예비 중1 학부모');
  assert.deepEqual(eventForm(readExtracted({}), EMPTY_EVENT_FORM), EMPTY_EVENT_FORM);
});

test('사실 조각: 채운 칸(값 + 자료 글자) · 요점/소제목 자료 글자, 불합격이면 문장 조각은 빼고, 빈칸은 넣지 않는다', () => {
  const x = readExtracted(SAMPLE);
  const all = extractFacts(x, 'class_open', true);
  assert.deepEqual(all.slice(0, 2), [
    { label: '반 1 반 이름', value: '중1 심화수학', quote: '중1 심화수학' },
    { label: '반 1 과목', value: '수학', quote: '수학' },
  ]);
  assert.ok(all.some((f) => f.label === '요점 1') && all.some((f) => f.label === '소제목 1'));
  assert.ok(all.some((f) => f.label === '반 1 요일' && f.value === '화,목'));
  const rej = extractFacts(x, 'class_open', false);
  assert.ok(!rej.some((f) => f.label.startsWith('요점') || f.label.startsWith('소제목')));
  assert.ok(!extractFacts(x, 'general_notice', true).some((f) => f.label.startsWith('반 ')), '틀에 없는 반 칸은 넣지 않는다');
  assert.ok(!extractFacts(clearField(x, 'c.0.start_date'), 'class_open', true).some((f) => f.label === '반 1 개강일'));
});

// ── 원문 보기 ─────────────────────────────────────────

test('원문 자리 찾기: 빈칸 · 줄바꿈 덩어리는 아무 빈칸, 정규식 글자는 글자 그대로, 겹치는 조각은 한 자리로', () => {
  const text = '[가짜] 3월 2일 개강\n중1  심화수학 (화목) 5시~7시';
  assert.deepEqual(findQuote(text, '3월 2일'), { start: 5, end: 10 });
  assert.deepEqual(findQuote(text, '개강 중1 심화수학'), { start: 11, end: 22 });
  assert.equal(text.slice(findQuote(text, '(화목)')!.start, findQuote(text, '(화목)')!.end), '(화목)');
  assert.equal(findQuote(text, '없는 글자'), null);
  assert.equal(findQuote('', 'a'), null);
  assert.equal(findQuote(text, '   '), null);
  const { spans, found } = quoteSpans(text, [{ quote: '중1  심화수학' }, { quote: '심화수학' }, { quote: '5시~7시' }, { quote: '없음' }]);
  assert.equal(spans.length, 2);
  assert.deepEqual(found, [0, 0, 1, -1]);
  // NFD(자모 나뉜) 원문: 자리는 NFC 기준이라, 화면은 NFC 로 맞춘 글자를 잘라야 같은 글자가 나온다(source-view.ts sourceView)
  const nfd = '[가짜] 화목 5시 개강'.normalize('NFD');
  const at = findQuote(nfd, '개강')!;
  assert.notEqual(nfd.slice(at.start, at.end), '개강'.normalize('NFD'), 'NFD 그대로 자르면 어긋남');
  assert.equal(nfd.normalize('NFC').slice(at.start, at.end), '개강');
  const nfc = nfd.normalize('NFC');
  const sp = quoteSpans(nfc, [{ quote: '화목' }, { quote: '개강' }]).spans;
  assert.deepEqual(
    sp.map((s) => nfc.slice(s.start, s.end)),
    ['화목', '개강'],
  );
});

test('자료 기록 읽기: 모양이 맞을 때만, 잃은 기록은 lost, 자료 글자 없는 조각은 뺀다', () => {
  const r = readExtractRecord({
    template: 'class_open',
    extract: {
      v: 1,
      source: 'docx',
      text: '본문',
      run_id: 9,
      facts: [
        { label: 'a', value: 'b', quote: '본' },
        { label: 'x', value: 'y', quote: ' ' },
      ],
      omitted: ['o', 3],
    },
  });
  assert.deepEqual(r, { v: 1, source: 'docx', text: '본문', run_id: 9, facts: [{ label: 'a', value: 'b', quote: '본' }], omitted: ['o'] });
  assert.equal(readExtractRecord({ extract: { lost: true } })?.lost, true);
  for (const bad of [null, {}, { extract: 'x' }, { extract: { v: 2, source: 'memo' } }, { extract: { v: 1, source: 'hwp' } }, { template: 'class_open', data: {} }])
    assert.equal(readExtractRecord(bad), null, JSON.stringify(bad));
});

test('자료 기록: 한글 파일은 글자 길(docx) + file 로 남고, 이름표는 "워드"가 아니라 "한글"', () => {
  const hwp = readExtractRecord({ extract: { v: 1, source: 'docx', file: 'hwp', text: '본문', run_id: 1, facts: [], omitted: [] } });
  assert.equal(hwp?.file, 'hwp');
  assert.equal(sourceLabel(hwp!), '한글(.hwp)에서 뽑은 글자');
  const hwpx = readExtractRecord({ extract: { v: 1, source: 'docx', file: 'hwpx', text: '본문', run_id: 1, facts: [], omitted: [] } });
  assert.equal(sourceLabel(hwpx!), '한글(.hwpx)에서 뽑은 글자');
  // 워드 · 메모는 그대로, 엉뚱한 file 값 · 글자 길이 아닌 자료의 file 은 버린다
  const docx = readExtractRecord({ extract: { v: 1, source: 'docx', text: '본문', run_id: 1, facts: [], omitted: [] } });
  assert.equal(docx?.file, undefined);
  assert.equal(sourceLabel(docx!), SOURCE_TEXT.kind.docx);
  assert.equal(readExtractRecord({ extract: { v: 1, source: 'docx', file: 'pdf', text: '' } })?.file, undefined);
  assert.equal(readExtractRecord({ extract: { v: 1, source: 'pdf', file: 'hwp', text: '' } })?.file, undefined);
  assert.ok(!sourceLabel(hwp!).includes('워드'));
});

test('자료 기록: 텍스트(.txt) · 여러 문서 · 긴 메모는 "워드(.docx)"로 보이지 않는다(최종 걸어 보기 1222 G3)', () => {
  const rec = (file: string) => readExtractRecord({ extract: { v: 1, source: 'docx', file, text: '본문', run_id: 1, facts: [], omitted: [] } })!;
  assert.equal(sourceLabel(rec('txt')), '텍스트(.txt)에서 뽑은 글자');
  assert.equal(sourceLabel(rec('mixed')), '여러 문서 · 메모에서 뽑은 글자');
  assert.equal(sourceLabel(rec('memo')), '메모');
  for (const f of ['txt', 'mixed', 'memo']) assert.ok(!sourceLabel(rec(f)).includes('워드'), f);
  // 보낼 때 정하는 모양: 워드 하나만 "워드"
  const docFormat = (mfFiles as Record<string, unknown>).docFormat as ((i: MfItem[], m: string, h?: 'hwp' | 'hwpx' | null) => string | null) | undefined;
  assert.equal(typeof docFormat, 'function');
  const it = (kind: MfItem['kind']) => ({ kind, name: 'a', text: '[가짜] 본문' }) as unknown as MfItem;
  assert.equal(docFormat!([it('docx')], ''), null);
  assert.equal(docFormat!([it('txt')], ''), 'txt');
  assert.equal(docFormat!([it('hwp')], '', 'hwpx'), 'hwpx');
  assert.equal(docFormat!([it('docx'), it('txt')], ''), 'mixed');
  assert.equal(docFormat!([it('docx')], '메모'), 'mixed');
  assert.equal(docFormat!([it('pdf')], '긴 메모'), 'memo');
  assert.equal(docFormat!([], ''), null);
});

test('셈 줄: 문서(워드 · 한글 · 텍스트)는 PDF · 사진 칸을 차지하지 않아 "0/5"처럼 헷갈리지 않는다(G1)', () => {
  const countText = (mfFiles as Record<string, unknown>).countText as ((i: MfItem[], m: boolean) => string) | undefined;
  assert.equal(typeof countText, 'function');
  const it = (kind: MfItem['kind']) => ({ kind, name: 'a', text: '' }) as unknown as MfItem;
  assert.match(countText!([it('docx')], false), /^PDF · 사진 0\/\d+ · 문서 1개$/);
  assert.match(countText!([it('pdf'), it('image')], false), /^PDF · 사진 2\/\d+$/);
});

// ── 서버 함수(가짜 모드)와 맞대기 ────────────────────────────

function deps() {
  return {
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' },
    userId: async () => 'u',
    admin: async () => ({ role: 'manager', center_id: 'songdo' }),
    centerName: async () => '송도센터',
    centerNames: async () => ['송도센터', '청라센터'],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => ({ data: { run_id: 77, tries_left: null }, error: null }),
    finish: async () => ({ error: null }),
    fetch: async () => new Response('{}'),
    now: () => Date.UTC(2026, 11, 12, 3, 0),
    sleep: async () => {},
    log: () => {},
  };
}
const send = async (body: Record<string, unknown>) => (await handle('POST', 'Bearer t', async () => body, deps())).body;

test('서버 함수 가짜 응답 → 화면 읽기: 메모(M1) 반 칸 · 노란 칸, 모든 자료 글자가 보낸 글에 있다(지어낸 값 0)', async () => {
  const memo = '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시 문의 010-1234-5678';
  const m = maskMemo(memo, 1000, noAnswers(), 'memo');
  assert.ok(!m.text.includes('010-1234-5678'), '화면이 보내기 전에 가린다');
  const r = readExtractResponse(await send({ center_id: 'songdo', source: 'memo', text: m.text, screen_masked: m.masked }));
  assert.equal(r.kind, 'done');
  if (r.kind !== 'done') return;
  assert.equal(r.run_id, 77);
  const k = kindToTemplate(r.extracted.kind_suggest, kindChoices('songdo'));
  assert.equal(k.template, 'class_open');
  const rows = classRows(r.extracted);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].grade, '중1');
  assert.ok(yellowKeys(r.extracted, 'class_open').length > 0, '연도 · 오후 짐작이 노란 칸');
  const facts = extractFacts(r.extracted, 'class_open', r.passed);
  assert.ok(facts.length > 0);
  for (const f of facts) assert.ok(findQuote(m.text, f.quote), `자료에 없는 글자: ${f.quote}`);
});

test('서버 함수 가짜 응답: 지어낸 quote 는 빈칸 · 다른 학원 경고 · 영어 과목 빈칸 · 불합격은 문장 없이', async () => {
  const made = readExtractResponse(await send({ center_id: 'songdo', source: 'memo', text: '[가짜:지어냄] 3월 2일 개강 중1 심화수학 화목 5시~7시' }));
  assert.equal(made.kind, 'done');
  if (made.kind === 'done')
    for (const f of extractFacts(made.extracted, 'class_open', made.passed)) assert.ok(findQuote('[가짜:지어냄] 3월 2일 개강 중1 심화수학 화목 5시~7시', f.quote), f.quote);
  const org = readExtractResponse(await send({ center_id: 'songdo', source: 'memo', text: '[가짜:다른학원] 3월 2일 개강 중1 심화수학 화목 5시~7시' }));
  assert.ok(org.kind === 'done' && org.warns.length > 0, '다른 기관 경고');
  const en = readExtractResponse(await send({ center_id: 'songdo', source: 'memo', text: '[가짜:영어] 3월 2일 개강 중1 심화수학 화목 5시~7시' }));
  assert.ok(en.kind === 'done' && en.extracted.facts.classes.every((c) => c.subject.status === 'empty'), '영어 과목이 칸에 들어감');
  const rej = readExtractResponse(await send({ center_id: 'songdo', source: 'memo', text: '[가짜:불합격] 3월 2일 개강 중1 심화수학 화목 5시~7시' }));
  assert.ok(rej.kind === 'done' && !rej.passed && rej.hits.length > 0);
  if (rej.kind === 'done') {
    const c = composeText(rej.extracted, rej.passed);
    assert.equal(c.title, '');
    assert.equal(c.summary, '');
  }
  const fail = readExtractResponse(await send({ center_id: 'songdo', source: 'memo', text: '[가짜:한도] 메모' }));
  assert.equal(fail.kind === 'failed' && fail.reason, 'limit_google');
});

test('서버 함수 가짜 응답: PDF 는 칸이 "확인 필요"(노란 칸), 이름 의심은 확인 필요(confirm)로', async () => {
  const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 32)]).toString('base64');
  const r = readExtractResponse(await send({ center_id: 'songdo', source: 'pdf', file: { mime: 'application/pdf', data: pdf } }));
  assert.equal(r.kind, 'done');
  if (r.kind === 'done') {
    const t = kindToTemplate(r.extracted.kind_suggest, kindChoices('songdo')).template;
    const keys = yellowKeys(r.extracted, t);
    assert.ok(keys.length > 0, 'PDF 칸이 노란 칸이 아님');
    assert.ok(keys.every((k) => fieldAt(r.extracted, k)?.status === 'check' || fieldAt(r.extracted, k)?.status === 'guess'));
  }
  const memo = '[가짜] 민준이가 발표했습니다. 중1 수학반';
  // 화면도 같은 낱말을 먼저 묻는다(maskMemo asks) — 답하지 않고 보내면 서버가 confirm
  const m = maskMemo(memo, 1000, noAnswers(), 'memo');
  assert.ok(m.asks.length > 0, '화면이 이름 의심을 묻지 않음');
  const sent = readExtractResponse(await send({ center_id: 'songdo', source: 'memo', text: m.text }));
  assert.equal(sent.kind, 'confirm');
  if (sent.kind === 'confirm') for (const w of sent.words) assert.equal(m.text.slice(w.index, w.end), w.word);
  // 답(이름 아님)을 함께 보내면 진행
  const word = m.asks[0].key;
  const go = readExtractResponse(await send({ center_id: 'songdo', source: 'memo', text: m.text, name_answers: { names: [], not_names: [word] } }));
  assert.equal(go.kind, 'done');
});

test('[가짜] 표시 확인: 시험 자료는 모두 [가짜]', () => {
  const x: MfExtracted = readExtracted(SAMPLE);
  assert.ok(x.title.startsWith('[가짜]'));
});

// ── #166 서버 응답의 새 칸(가짜 응답 — #166 병합 · ai-extract 다시 설치 전에는 지금 서버가 보내지 않는다) ─────────

/** #166 handler.ts 성공 응답 모양(글자 + 파일 자료): file_quotes · file_cells · dropped · name_suspects · extra · checks.allowed */
const P2_BODY = {
  ok: true,
  run_id: 77,
  extracted: {
    kind_suggest: 'event_notice',
    title: '[가짜] 겨울 설명회',
    points: [
      { text: '[가짜] 메모에 있는 요점', quotes: ['[가짜] 메모 글'], grounded: true },
      { text: '[가짜] 사진에서 읽은 요점', quotes: ['[가짜] 사진 글'], grounded: false, file_quotes: ['[가짜] 사진 글'] },
    ],
    sections: [{ heading: '[가짜] 소제목', paragraphs: ['[가짜] 문단'], quotes: ['[가짜] 사진 글 2'], grounded: false, file_quotes: ['[가짜] 사진 글 2'] }],
    tables: [{ caption: '[가짜] 일정', head: ['날짜', '내용'], rows: [['1월 5일', '[가짜] 설명회'], ['1월 9일', '[가짜] 상담']], file_cells: [[1, 1], [-1, 0], [9, 0], [0, 7]] }],
    facts: { classes: [], event: null, dates: [] },
    omitted: [],
  },
  checks: { passed: true, hits: [], allowed: [{ field: 'body', match: '방학', token: '방학', source: '자료', fromReference: false }] },
  warns: [],
  blanked: [{ where: 'points.2', problem: 'pending_name' }],
  dropped: [
    { where: 'points.3', text: '[가짜] 다음 주에 엽니다.', rule: 'relative_date', match: '다음 주', why: '[가짜] 때 말' },
    { where: 'sections.0.paragraphs.1', text: '[가짜] 새어 나온 글자', rule: 'hq_result', match: '[가짜]', why: '[가짜] 본사 실적' },
    { where: '', text: 'x', rule: 'banned', match: '', why: '' },
  ],
  name_suspects: [
    { where: 'points.2', words: ['도가람'], text: '원장 도가람이 설명회를 안내합니다.' },
    { where: 'facts.event.target', words: ['가람'], field: { value: '[가짜] 가람 학부모', quote: '[가짜] 가람 학부모', status: 'check' } },
    { where: 'points.4', words: [] },
  ],
  extra: {
    tables: [{ caption: '[가짜] 넷째 표', head: ['칸'], rows: [['[가짜] 값']] }],
    rows: [{ table: 0, rows: [['1월 20일', '[가짜] 마감']] }, { table: 'x', rows: [['a']] }],
    classes: [{ name: { value: '[가짜] 반41', quote: '[가짜] 반41', status: 'ok' } }],
  },
};

test('#166 응답 읽기: 뺀 문장(감출 걸림은 글자 없이) · 이름 의심 · 넣지 않은 표 · 줄 · 반 · 허용 낱말', () => {
  const r = readExtractResponse(P2_BODY);
  assert.equal(r.kind, 'done');
  if (r.kind !== 'done') return;
  assert.deepEqual(r.dropped, [
    { where: 'points.3', text: '[가짜] 다음 주에 엽니다.', rule: 'relative_date', match: '다음 주', why: '[가짜] 때 말', hidden: false },
    { where: 'sections.0.paragraphs.1', text: '', rule: 'hq_result', match: '', why: '[가짜] 본사 실적', hidden: true },
  ]);
  assert.deepEqual(r.name_suspects.map((n) => [n.where, n.words, n.text, n.field?.value ?? null, n.field?.status ?? null]), [
    ['points.2', ['도가람'], '원장 도가람이 설명회를 안내합니다.', null, null],
    ['facts.event.target', ['가람'], '', '[가짜] 가람 학부모', 'check'],
  ]);
  assert.equal(r.extra.tables.length, 1);
  assert.deepEqual(r.extra.rows, [{ table: 0, rows: [['1월 20일', '[가짜] 마감']] }]);
  assert.deepEqual([r.extra.classes.length, r.extra.classes[0].name.value, r.extra.classes[0].subject.status], [1, '[가짜] 반41', 'empty']);
  assert.deepEqual(r.allowed, [{ field: 'body', match: '방학', token: '방학', source: '자료', fromReference: false }]);
  assert.deepEqual(r.blanked, [{ where: 'points.2', problem: 'pending_name' }]);
  assert.equal(whereLabel('sections.0.paragraphs.1'), '소제목 1 문단 2');
  assert.equal(whereLabel('points.3'), '요점 4');
});

test('#166 응답 읽기: 옛 응답(지금 설치된 서버)이면 새 칸은 빈 목록 · 요점 · 표 모양은 그대로', () => {
  const r = readExtractResponse({ ok: true, run_id: 1, extracted: SAMPLE, warns: [], blanked: [], checks: { passed: true, hits: [] } });
  assert.equal(r.kind, 'done');
  if (r.kind !== 'done') return;
  assert.deepEqual([r.dropped, r.name_suspects, r.allowed], [[], [], []]);
  assert.deepEqual(r.extra, { tables: [], rows: [], classes: [] });
  assert.ok(r.extracted.points.every((p) => !('file_quotes' in p)));
  assert.ok(r.extracted.tables.every((t) => !('file_cells' in t)));
  assert.deepEqual(fileYellowKeys(r.extracted), []);
});

test('#166 노란 칸(권고 2): file_quotes 가 있는 요점 · 소제목, file_cells 의 표 칸은 확인 필요 — 표 밖 칸은 버리고, 불합격이면 표 칸만', () => {
  const r = readExtractResponse(P2_BODY);
  if (r.kind !== 'done') return assert.fail(r.kind);
  assert.deepEqual(r.extracted.tables[0].file_cells, [[1, 1], [-1, 0]], '표 밖 [9,0] · [0,7] 은 버림');
  const keys = fileYellowKeys(r.extracted);
  assert.deepEqual(keys, ['p.1', 's.0', 't.0.1.1', 't.0.-1.0']);
  assert.deepEqual(keys.map(fieldLabel), ['요점 2', '소제목 1', '표 1 2줄 2칸', '표 1 머리 1칸']);
  assert.deepEqual(fileYellowKeys(r.extracted, false), ['t.0.1.1', 't.0.-1.0']);
  // 칸 노란 표시(yellowKeys — 지금 화면의 다음 단계 막음)에는 섞지 않는다(P7 이 확인 단추를 붙인 뒤 합친다)
  assert.deepEqual(yellowKeys(r.extracted, 'event_notice'), []);
});

test('#166 pending_name 문구(권고 3): 이름 의심으로 비운 칸은 일반 "확인 필요" 대신 이름 물음 안내', () => {
  assert.equal(MF_PROBLEM.pending_name, '사람 이름인지 확인할 낱말이 있어 비워 두었습니다. 이름이 아니라고 답하면 채웁니다.');
  assert.equal(problemText('pending_name'), MF_PROBLEM.pending_name);
  assert.notEqual(problemText('pending_name'), problemText('없는_까닭'));
});

// ── 파일 여러 개 · 서버 판 · HEIC(P6 순수 조각) ─────────────────────

test('HEIC: [파일] 앱 .heic · .heif · image/heic 는 받지 않고 [사진/캡처] 안내', () => {
  for (const f of [{ name: 'a.HEIC', type: '' }, { name: 'b.heif', type: '' }, { name: 'c', type: 'image/heic' }, { name: 'd.jpg', type: 'image/heif' }]) {
    assert.deepEqual(pickFile({ ...f, size: 10 }), { kind: 'bad', code: 'heic' }, f.name);
  }
  assert.equal(pickFile({ name: 'e.jpg', type: 'image/jpeg', size: 10 }).kind, 'image');
  assert.match(MF_TEXT.heic, /\[사진\/캡처\]/);
});

test('서버 판: 빈 요청 응답의 build 로 새 판(#166 이상) · 옛 판(build 없음) · 꺼짐(mode_off)을 가린다 — 모르면 옛 판', () => {
  assert.equal(serverLevel({ ok: false, reason: 'input', code: 'bad_center', build: MF_MIN_BUILD }), 'new');
  assert.equal(serverLevel({ ok: false, reason: 'input', build: 'ai-extract-build-2026-12-20-a' }), 'new');
  assert.equal(serverLevel({ ok: false, reason: 'input', build: 'ai-extract-build-2026-12-16-a' }), 'old', '#162 만 든 판(서버 검사 #166 전)');
  assert.equal(serverLevel({ ok: false, reason: 'input', code: 'bad_center' }), 'old', '옛 판 — build 칸 없음');
  assert.equal(serverLevel({ ok: false, reason: 'off', code: 'mode_off', build: MF_MIN_BUILD }), 'off');
  assert.equal(serverLevel({ ok: false, reason: 'off', code: 'mode_off' }), 'off', '옛 판도 꺼짐이면 꺼짐');
  for (const v of [null, undefined, 'x', 3, { build: 'other-2099' }]) assert.equal(serverLevel(v), 'old');
});

test('서버 판 확인: 빈 요청 {} 은 요청 검사에서 돌아온다 — 기록 시작(ai_run_begin) · AI 를 부르지 않고 build 를 담는다', async () => {
  let begins = 0;
  let fetches = 0;
  const deps = {
    env: { AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'open' },
    userId: async () => 'u1',
    admin: async () => ({ role: 'manager', center_id: 'songdo' }),
    centerName: async () => '[가짜] 센터',
    centerNames: async () => [],
    post: async () => null,
    schoolNames: async () => [],
    begin: async () => {
      begins += 1;
      return { data: { run_id: 1, tries_left: 1 }, error: null };
    },
    finish: async () => ({ error: null }),
    fetch: async () => {
      fetches += 1;
      throw new Error('부르면 안 됨');
    },
    now: () => 0,
    sleep: async () => {},
    log: () => {},
  };
  const r = await handle('POST', 'Bearer x', async () => ({}), deps);
  assert.equal(serverLevel(r.body), 'new');
  assert.equal(r.body.reason, 'input');
  assert.deepEqual([begins, fetches], [0, 0]);
  const off = await handle('POST', 'Bearer x', async () => ({}), { ...deps, env: {} });
  assert.equal(serverLevel(off.body), 'off');
  assert.deepEqual([begins, fetches], [0, 0]);
});

const item = (kind: MfItem['kind'], n: number, text?: string): MfItem => ({ id: `i${n}`, kind, name: `[가짜] 자료${n}`, size: 10, ...(text === undefined ? {} : { text }) });

test('파일 목록: 옛 판은 하나만, 새 판은 파일만 6 · 글자와 함께 5 · PDF 1', () => {
  const photos = (n: number) => Array.from({ length: n }, (_, i) => item('image', i));
  assert.equal(addBlock([], 'image', false, 'old'), null);
  assert.equal(addBlock(photos(1), 'image', false, 'old'), 'one');
  assert.equal(addBlock(photos(5), 'image', false, 'new'), null);
  assert.equal(addBlock(photos(6), 'image', false, 'new'), 'files');
  assert.equal(addBlock(photos(5), 'image', true, 'new'), 'with_text', '메모가 있으면 5개');
  assert.equal(addBlock(photos(5), 'docx', false, 'new'), null, '워드를 더하면 파일이 5개면 아직 됨');
  assert.equal(addBlock(photos(6), 'docx', false, 'new'), 'with_text', '파일 6개에 워드를 더하면 넘침');
  assert.equal(addBlock([item('pdf', 1)], 'pdf', false, 'new'), 'pdf');
  assert.equal(addBlock([item('pdf', 1)], 'image', false, 'new'), null);
  assert.equal(sendBlock(photos(6), true, 'new'), 'with_text', '메모를 나중에 쓰면 보낼 때 막음');
  assert.equal(sendBlock(photos(6), false, 'new'), null);
  assert.equal(sendBlock([item('docx', 1, '가'.repeat(MF_LIMITS.docxWide + 1))], false, 'new'), 'too_long');
  assert.equal(sendBlock([item('docx', 1, '가'.repeat(MF_LIMITS.docx + 1))], false, 'old'), 'too_long', '옛 판은 12,000자');
  assert.equal(sendBlock([item('docx', 1, '가'.repeat(MF_LIMITS.docxWide))], false, 'new'), null);
  for (const k of ['one', 'files', 'with_text', 'pdf', 'too_long'] as const) assert.ok(MF_FILES_TEXT[k], k);
});

test('파일 목록: 차례 바꾸기 · 빼기 · 글자 잇기(파일 이름은 넣지 않음) · 파일째 보낼 것', () => {
  const list = [item('image', 1), item('docx', 2, '[가짜] 첫 문서'), item('hwp', 3, '[가짜] 둘째 문서'), item('pdf', 4)];
  assert.deepEqual(moveItem(list, 1, -1).map((x) => x.id), ['i2', 'i1', 'i3', 'i4']);
  assert.deepEqual(moveItem(list, 0, -1).map((x) => x.id), ['i1', 'i2', 'i3', 'i4'], '맨 위는 그대로');
  assert.deepEqual(moveItem(list, 3, 1).map((x) => x.id), ['i1', 'i2', 'i3', 'i4']);
  assert.deepEqual(withoutItem(list, 2).map((x) => x.id), ['i1', 'i2', 'i4']);
  assert.deepEqual(filesOf(list).map((x) => x.id), ['i1', 'i4']);
  assert.deepEqual(joinTexts([item('docx', 1, '[가짜] 하나')], ''), { source: 'docx', text: '[가짜] 하나' });
  assert.deepEqual(joinTexts([], '[가짜] 메모'), { source: 'memo', text: '[가짜] 메모' });
  assert.equal(joinTexts([item('image', 1)], '  '), null);
  const j = joinTexts(list, '[가짜] 메모 한 줄');
  assert.equal(j?.source, 'docx');
  assert.equal(j?.text, '== 문서 1 ==\n[가짜] 첫 문서\n\n== 문서 2 ==\n[가짜] 둘째 문서\n\n== 메모 ==\n[가짜] 메모 한 줄');
  assert.ok(!j?.text.includes('자료2'), '파일 이름은 보내지 않는다');
});

// ── ③ 확인(C1): 파일 자료 이름 물음 · 반 접기 ─────────────────────────────

test('이름 물음(파일 자료): 서버 가짜 응답의 name_suspects → 낱말마다 한 줄, "이름이 아닙니다"면 그 자리에 다시 넣고 "이름입니다"면 빈칸 그대로', async () => {
  // 글자 + 사진(파일이 있을 때만 서버가 이름 의심 문장을 돌려준다). 사진 바이트는 가짜 모드에서 읽지 않는다
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(64).fill(0)]).toString('base64');
  const body = await send({ center_id: 'songdo', post_id: null, source: 'memo', text: '[가짜:이름의심] 3월 2일 개강 중1 심화수학 화목 5시~7시 안내입니다', files: [{ mime: 'image/png', data: png }] });
  const r = readExtractResponse(body);
  assert.equal(r.kind, 'done');
  if (r.kind !== 'done') return;
  assert.deepEqual(
    r.name_suspects.map((s) => [s.where, s.words]),
    [
      ['points.0', ['노가비']],
      ['tables.0.rows.0.0', ['도가람']],
    ],
  );
  const asks = nameAsks(r.name_suspects, whereLabel);
  assert.deepEqual(
    asks.map((a) => [a.key, a.field]),
    [
      ['노가비', '요점 1'],
      ['도가람', '표 1'],
    ],
  );
  assert.ok(asks[0].before.includes('담임') && asks[0].after.startsWith(' 안내'), JSON.stringify(asks[0]));
  const x = r.extracted;
  assert.equal(x.points.length, 1, '이름 의심 요점은 비워 옴');
  assert.equal(x.tables.length, 0, '칸이 모두 빈 표는 서버가 통째로 뺌');
  // 아직 답 없음 · "이름입니다" → 그대로
  assert.equal(withNames(x, r.name_suspects, noAnswers()), x);
  assert.equal(namesOpen(asks, noAnswers()), 2);
  const yes = { names: ['노가비'], notNames: ['도가람'] };
  const y = withNames(x, r.name_suspects, yes);
  assert.equal(y.points.length, 1, '"이름입니다" 자리는 빈칸 그대로');
  assert.equal(y.tables.length, 0, '넣을 표가 없으면 넣지 않음');
  assert.equal(restoredWheres(x, r.name_suspects, yes).size, 0, '넣지 못한 자리는 "비워 둔 곳"에 남김');
  assert.equal(namesOpen(asks, yes), 0);
  const no = { names: [], notNames: ['노가비', '도가람'] };
  const z = withNames(x, r.name_suspects, no);
  assert.deepEqual(
    z.points.map((p) => p.text),
    ['가짜 응답입니다. 담임 노가비 안내입니다.', '가짜 응답입니다. 수업을 안내합니다.'],
    '요점은 제 번호 자리(첫째)에',
  );
  assert.equal(x.points.length, 1, '원본은 그대로(복사본에 넣음)');
  assert.deepEqual([...restoredWheres(x, r.name_suspects, no)], ['points.0']);
  // 표 칸: 표가 남아 있으면 빈 칸에 넣는다
  const withTable = { ...x, tables: [{ caption: '', head: ['담당', '반'], rows: [['', '[가짜] 중1']] }] };
  const t = withNames(withTable, r.name_suspects, no);
  assert.deepEqual(t.tables[0].rows[0], ['원장 도가람', '[가짜] 중1']);
  assert.ok(composeText(t, true).body.includes('원장 도가람'));
});

test('이름 물음: 같은 낱말이 두 문장에 있으면 물음은 한 줄 · 답 하나로 두 문장이 함께 돌아오고 함께 빠짐', () => {
  // 서버가 이름 의심 문장 둘(요점 1 · 문단)을 비워 왔다
  const x = readExtracted({ ...SAMPLE, points: [SAMPLE.points[1]], sections: [{ ...SAMPLE.sections[0], paragraphs: [] }] });
  const list = [
    { where: 'points.0', words: ['노가비'], text: '[가짜] 담임 노가비 선생님이 안내합니다.', field: null },
    { where: 'sections.0.paragraphs.0', words: ['노가비', '도가람'], text: '[가짜] 노가비 선생님과 도가람 선생님이 함께 수업합니다.', field: null },
  ];
  const asks = nameAsks(list, whereLabel);
  assert.deepEqual(
    asks.map((a) => [a.key, a.field]),
    [
      ['노가비', '요점 1'],
      ['도가람', whereLabel('sections.0.paragraphs.0')],
    ],
    '같은 낱말은 한 줄(처음 나온 자리)',
  );
  const texts = (y: typeof x) => [...y.points.map((p) => p.text), ...y.sections.flatMap((s) => s.paragraphs)];
  // 노가비만 "이름 아님": 문단은 도가람 답이 남아 아직 돌아오지 않음
  const one = { names: [], notNames: ['노가비'] };
  assert.deepEqual(texts(withNames(x, list, one)), ['[가짜] 담임 노가비 선생님이 안내합니다.', '[가짜] 요점 둘']);
  assert.equal(namesOpen(asks, one), 1);
  // 둘 다 "이름 아님": 두 문장이 함께 제자리에
  const both = { names: [], notNames: ['노가비', '도가람'] };
  const y = withNames(x, list, both);
  assert.ok(texts(y).includes('[가짜] 담임 노가비 선생님이 안내합니다.') && texts(y).includes('[가짜] 노가비 선생님과 도가람 선생님이 함께 수업합니다.'), JSON.stringify(texts(y)));
  assert.deepEqual([...restoredWheres(x, list, both)].sort(), ['points.0', 'sections.0.paragraphs.0']);
  // 답을 "이름입니다"로 바꾸면 그 낱말이 든 두 문장이 함께 빠짐
  const back = { names: ['노가비'], notNames: ['도가람'] };
  assert.ok(!texts(withNames(x, list, back)).some((t) => t.includes('노가비')), '이름이면 두 문장 모두 빠져야 함');
  assert.equal(restoredWheres(x, list, back).size, 0);
});

test('이름 물음: 칸(반 · 일정) 자리는 돌려받은 칸으로, [비우기]를 누른 칸은 다시 채우지 않음 · where → 칸 열쇠', () => {
  assert.equal(whereKey('facts.classes.2.name'), 'c.2.name');
  assert.equal(whereKey('facts.event.place'), 'ev.place');
  assert.equal(whereKey('facts.dates.0.label'), 'd.0.label');
  assert.equal(whereKey('points.1'), null);
  const x = readExtracted({ ...SAMPLE, facts: { ...SAMPLE.facts, classes: [{ ...CLASS, name: E('pending_name') }] } });
  const list = [{ where: 'facts.classes.0.name', words: ['가람'], text: '', field: { value: '[가짜] 가람반', quote: '가람반', status: 'guess' as const, guess: ['year'], problem: null } }];
  const asks = nameAsks(list, whereLabel);
  assert.deepEqual([asks[0].key, asks[0].field, asks[0].before, asks[0].after], ['가람', '반 1 반 이름', '[가짜] ', '반']);
  const no = { names: [], notNames: ['가람'] };
  const y = withNames(x, list, no);
  assert.equal(y.facts.classes[0].name.value, '[가짜] 가람반');
  assert.ok(yellowKeys(y, 'class_open').includes('c.0.name'), '돌려받은 칸이 짐작이면 노란 칸');
  assert.equal(withNames(x, list, no, new Set(['c.0.name'])).facts.classes[0].name.status, 'empty', '비운 칸은 그대로');
});

test(`반 접기: 반 ${FOLD_MIN}개 이상이면 접은 줄 — 반 이름 · 요일 · 시각, 노란 칸 · 빈 필수 칸 수(맞음 누르면 줄어듦)`, () => {
  const x = readExtracted({
    ...SAMPLE,
    facts: { ...SAMPLE.facts, classes: [CLASS, { ...CLASS, name: E(), start_time: F('16:00', '16:00'), end_time: F('18:00', '18:00'), start_date: F('2027-03-03', '2027-03-03') }] },
  });
  const s = classStates(x, 'class_open', new Set());
  assert.deepEqual(s, [
    { yellow: 3, empty: 0 },
    { yellow: 0, empty: 1 },
  ]);
  assert.deepEqual(classStates(x, 'class_open', new Set(['c.0.start_time', 'c.0.end_time']))[0], { yellow: 1, empty: 0 });
  assert.deepEqual(classStates(x, 'general_notice', new Set())[0].yellow, 0, '반 칸이 없는 틀은 노란 칸 없음');
  assert.equal(classLine(x.facts.classes[0], 0), '반 1 · 중1 심화수학 · 화 · 목 · 17:00');
  assert.equal(classLine(x.facts.classes[1], 1), `반 2 · ${MF_CHECK_TEXT.noName} · 화 · 목 · 16:00`);
  assert.equal(stateLine(s[0]), '노란 칸 3');
  assert.equal(stateLine(s[1]), '빈 필수 칸 1');
  assert.equal(stateLine({ yellow: 2, empty: 1 }), '노란 칸 2 · 빈 필수 칸 1');
  assert.equal(stateLine({ yellow: 0, empty: 0 }), '확인 끝');
  assert.equal(classOf('c.12.days'), 12);
  assert.equal(classOf('d.0.date'), null);
});

// ── ③ 확인(C2): 뺀 문장 고쳐 넣기 · 넣지 않은 표 · 줄 · 빠진 칸 ─────────────────────────────

test('말투 갈래(tone-v5): 화면 toneBlock 은 서버 toneBlockOf 와 같은 갈래 검사 — 공지는 반말도 막고, 이야기 갈래는 해요체를 남긴다', () => {
  const banmal = '[가짜] 새 반을 열었다.';
  assert.equal(toneBlock(banmal)?.rule, 'banmal', '옛 검사(갈래 없음)는 반말을 통과시켰다');
  for (const g of ['notice', 'story'] as const) {
    for (const t of [banmal, '[가짜] 실험 결과를 정리했어요.', '[가짜] 미리 예약해 주시면 좋습니다.']) assert.deepEqual(toneBlock(t, g), toneBlockOf(t, g), `${g} ${t}`);
  }
  assert.equal(toneBlock('[가짜] 실험 결과를 정리했어요.', 'story'), null);
  assert.equal(toneBlock('[가짜] 미리 예약해 주시면 좋습니다.'), null, '부드러운 합니다체는 통과');
});

test('센터 이야기로 읽은 자료를 공지 틀로: 해요체 요점 · 문단만 빼고 수를 알린다(noticeFit), 공지로 읽은 글은 그대로', () => {
  const story: MfExtracted = {
    ...readExtracted(SAMPLE),
    kind_suggest: 'center_misc',
    points: [{ text: '[가짜] 학생들이 실험 결과를 표로 정리했어요.', quotes: [] }, { text: '[가짜] 실험 도구를 함께 정리합니다.', quotes: [] }],
    sections: [{ heading: '[가짜] 실험 시간', paragraphs: ['[가짜] 서로 결과를 비교해 보며 이야기를 나눴어요.', '[가짜] 다음 실험을 준비합니다.'], quotes: [] }],
  };
  const fit = noticeFit(story);
  assert.equal(fit.moved, 2);
  assert.deepEqual(fit.x.points.map((p) => p.text), ['[가짜] 실험 도구를 함께 정리합니다.']);
  assert.deepEqual(fit.x.sections[0].paragraphs, ['[가짜] 다음 실험을 준비합니다.']);
  assert.equal(fit.x.sections[0].heading, '[가짜] 실험 시간', '소제목은 명사구라 보지 않는다');
  assert.equal(story.points.length, 2, '넘긴 글은 바꾸지 않는다(센터 이모저모로 넘길 때 그대로 쓴다)');
  const plain = readExtracted(SAMPLE);
  const same = noticeFit(plain);
  assert.equal(same.moved, 0);
  assert.equal(same.x, plain);
  assert.match(MF_CHECK_TEXT.storyTone(2), /문장 2개는 공지 말투가 아니라/);
});

test('고쳐 넣기 검사: 서버 맞대기와 같은 길이 · 말투 규칙(AI 0번), 자료에 없는 숫자 · 금지 어미는 막고 고친 문장은 제자리에', () => {
  assert.deepEqual(FIX_LIMITS, EXTRACT_TEXT_LIMITS, '서버 verify.ts 문장 길이와 같음');
  for (const t of ['수업을 안내해요.', `[가짜] ${String.fromCharCode(0xcd5c, 0xace0)}의 강사진입니다.`, '가짜 응답입니다. 수업을 안내합니다.']) assert.deepEqual(toneBlock(t), toneBlockOf(t), t);
  const ctx = { sent: '[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시', answers: noAnswers(), schools: [] as string[] };
  assert.equal(fixField('points.1'), 'summary');
  assert.equal(fixField('sections.0.paragraphs.2'), 'body');
  assert.equal(fixField('tables.0.rows.0.0'), null);
  assert.equal(fixBlock('심화수학 반을 새로 엽니다.', 'points.0', ctx), null, '숫자 · 금지 어미 없는 문장은 통과');
  assert.match(fixBlock('심화수학 반을 3월 2일에 엽니다.', 'points.0', ctx) ?? '', /숫자를 쓰지 않습니다/, '문장 속 숫자는 서버처럼 막음(날짜는 틀 칸이 그림)');
  assert.match(fixBlock('심화수학 반을 열어요.', 'points.0', ctx) ?? '', /^아직 걸립니다: /, '해요체는 막음');
  assert.equal(fixBlock('가'.repeat(61), 'points.0', ctx), MF_FIX_TEXT.long(60));
  assert.equal(fixBlock('[가짜] 문장', 'tables.0.caption', ctx), MF_FIX_TEXT.noPlace);
  assert.equal(fixBlock('   ', 'points.0', ctx), MF_FIX_TEXT.empty, '빈 칸 · 띄어쓰기만이면 넣을 문장을 달라고');
  const x = readExtracted(SAMPLE);
  const r = withFixes(x, new Map([['points.0', '[가짜] 고친 요점'], ['title', '[가짜] 다른 제목']]));
  assert.deepEqual(r.x.points.map((p) => p.text).slice(0, 2), ['[가짜] 고친 요점', '[가짜] 중1 심화수학 반을 엽니다']);
  assert.deepEqual([...r.placed], ['points.0'], '제목이 이미 있으면 넣지 않음');
  assert.equal(x.points.length, 2, '원본은 그대로');
});

test('넣지 않은 표 · 줄: 켠 것만 넣고(줄은 그 표 끝, 칸 수는 머리에 맞춤), 끄면 원래대로 · 빠진 칸 넣기는 사람이 쓴 값(ok)', () => {
  const x = readExtracted(SAMPLE);
  const extra = { tables: [{ caption: '[가짜] 셋째 표', head: ['가', '나'], rows: [['1', '2']] }], rows: [{ table: 0, rows: [['3월 9일'], ['3월 16일', '[가짜] 둘째 수업', '넘친 칸']]}], classes: [] };
  assert.equal(withExtras(x, extra, new Set()), x);
  const y = withExtras(x, extra, new Set(['r.0', 't.0']));
  assert.deepEqual(y.tables[0].rows.slice(1), [['3월 9일', ''], ['3월 16일', '[가짜] 둘째 수업']]);
  assert.equal(y.tables[1].caption, '[가짜] 셋째 표');
  assert.equal(x.tables.length, 1);
  const empty = readExtracted({ ...SAMPLE, facts: { ...SAMPLE.facts, classes: [] } });
  const filled = fillAsks(empty, { 'c.0.name': '[가짜] 새 반', 'c.0.days': '화, 목', 'c.0.grade': ' ', 'ev.place': '[가짜] 3층' });
  assert.equal(filled.facts.classes.length, 1, '반이 없으면 반 1을 만든다');
  assert.deepEqual([filled.facts.classes[0].name.value, filled.facts.classes[0].name.status, filled.facts.classes[0].name.quote], ['[가짜] 새 반', 'ok', '']);
  assert.deepEqual(filled.facts.classes[0].days.value, ['화', '목']);
  assert.equal(filled.facts.classes[0].grade.status, 'empty', '빈 값은 넣지 않음');
  assert.equal(filled.facts.event?.place.value, '[가짜] 3층');
});

// ── D: 센터 이모저모 넘기기(제목 · 본문만, 이 탭 sessionStorage 한 번) ─────────────────────────────

function sessionOnly(): Map<string, string> {
  const m = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    sessionStorage: {
      get length() {
        return m.size;
      },
      key: (i: number) => [...m.keys()][i] ?? null,
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, String(v)),
      removeItem: (k: string) => void m.delete(k),
    },
  };
  return m;
}

test('관문 값은 서버 제안 낱말과 같다: 센터 이모저모 = center_misc(서버 KINDS) · 제안 이름', () => {
  for (const g of MF_GATED) assert.ok((SERVER_KINDS as readonly string[]).includes(g), g);
  assert.equal(MF_DAILY, 'center_misc');
  assert.equal(kindLabel(MF_DAILY), '센터 이모저모');
});

test('넘기기: 제목 · 본문만(첫 요점은 본문 첫 줄, 일정 표 없음) · 한 번 꺼내면 지움 · 10분 · 다른 관리자 · 로그아웃이면 모두 지움', () => {
  const m = sessionOnly();
  const x = readExtracted(SAMPLE);
  const t = handoffText(x, true);
  assert.equal(t.title, '[가짜] 중1 심화수학 새 반');
  assert.ok(t.body.startsWith('- [가짜] 중1 심화수학 반을 엽니다\n- [가짜] 요점 둘\n\n## [가짜] 수업'), t.body);
  assert.ok(!t.body.includes('2027-03-02'), '일정 표는 넣지 않음');
  assert.deepEqual(handoffText(x, false).title, '', '문장 검사 불합격이면 문장 없이');
  const now = 1_800_000_000_000;
  assert.ok(putHandoff('a1', { ...t, center_id: 'songdo' }, now));
  assert.deepEqual([...m.keys()], [handoffKey('a1')]);
  assert.equal(takeHandoff('a2', now), null, '다른 관리자는 못 읽음');
  const got = takeHandoff('a1', now + 1000);
  // 분류를 주지 않은 값(옛 값)은 센터 이모저모
  assert.deepEqual(got, { title: t.title, body: t.body, category: HANDOFF_CATEGORY, center_id: 'songdo', at: now });
  assert.equal(m.size, 0, '한 번 꺼내면 지움');
  assert.equal(takeHandoff('a1', now + 2000), null);
  putHandoff('a1', { ...t, center_id: null }, now);
  assert.equal(takeHandoff('a1', now + HANDOFF_MS + 1), null, '10분 지남');
  assert.equal(m.size, 0, '지난 값도 지움');
  // 로그아웃: 관리자와 관계없이 넘기기 값만 모두 지운다(다른 탭 값 · 다른 칸은 그대로)
  putHandoff('a1', { ...t, center_id: null }, now);
  putHandoff('a2', { ...t, center_id: null }, now);
  m.set('weiz.admin.purged', '1');
  forgetHandoffs();
  assert.deepEqual([...m.keys()], ['weiz.admin.purged']);
  const d = handoffDraft({ title: t.title, body: t.body, center_id: 'songdo', at: now }, now);
  assert.deepEqual([d.fields.title, d.fields.category, d.fields.summary, d.fields.center_id, d.template, d.images.length, d.files.length, d.cover], [t.title, HANDOFF_CATEGORY, '', 'songdo', null, 0, 0, null]);
  assert.equal(HANDOFF_CATEGORY, '센터 이모저모');
  // 내신분석으로 넘기기(② [다른 종류] — 센터 이야기로 넘기기): 분류가 그대로 넘어가고, 모르는 분류는 센터 이모저모로
  putHandoff('a1', { ...t, category: '내신분석', center_id: 'songdo' }, now);
  const exam = takeHandoff('a1', now + 1000);
  assert.equal(exam?.category, '내신분석');
  assert.equal(handoffDraft(exam!, now).fields.category, '내신분석');
  m.set(handoffKey('a1'), JSON.stringify({ title: 'x', body: 'y', category: '내신 우수자', center_id: 'songdo', at: now }));
  assert.equal(takeHandoff('a1', now + 1000)?.category, HANDOFF_CATEGORY, '넘기지 않는 분류(내신 우수자)');
  delete (globalThis as unknown as { window?: unknown }).window;
});

test('설명회 · 간담회 · 행사 종류는 자료 글자로(AI 를 부르지 않음): 제목 먼저 → 자료 · 만든 글 → 둘 다면 설명회 → 없으면 행사', () => {
  const x = readExtracted(SAMPLE);
  const as = (title: string) => ({ ...x, title, points: [], sections: [], facts: { ...x.facts, event: null } });
  assert.equal(eventKindFrom(as('[가짜] 겨울 학부모 간담회'), ''), 'meeting');
  assert.equal(eventKindFrom(as('[가짜] 겨울 입시 설명회'), '간담회도 함께 엽니다'), 'briefing', '제목이 먼저');
  assert.equal(eventKindFrom(as('[가짜] 겨울 모임 안내'), '[가짜] 학부모 간담회를 엽니다.'), 'meeting', '자료 원문');
  assert.equal(eventKindFrom(as('[가짜] 겨울 모임 안내'), '[가짜] 설명회 뒤 간담회'), 'briefing', '둘 다면 설명회(지금과 같음)');
  assert.equal(eventKindFrom(as('[가짜] 겨울 독서 행사'), '[가짜] 책 읽기 잔치'), 'other', '둘 다 없으면 행사');
});

test('종류 고르기 — 채점 고정 21건(#293 채점 e1 · k1 8건 + k2 4건 + #295 채점 k3 9건, 제목 = 자료 첫 줄): 하지 않는다는 말(설명회를 열지 않습니다)은 세지 않음', () => {
  const x = readExtracted(SAMPLE);
  const C: [number, string, string, string][] = [
    [1, '학부모 간담회 안내', '학부모 간담회 안내\n1월 10일 토요일 오후 3시 센터 강의실에서 학부모님과 수업 방향을 이야기합니다.', 'meeting'],
    [2, '2027 고입 설명회 안내', '2027 고입 설명회 안내\n1월 17일 토요일 오후 2시 센터 세미나실에서 고입 전형 변화를 설명합니다.', 'briefing'],
    [3, '겨울 과학 체험 행사', '겨울 과학 체험 행사\n1월 24일 토요일 오전 10시 센터에서 과학 실험 체험을 엽니다.', 'other'],
    [4, '신입생 학부모 간담회', '신입생 학부모 간담회\n1월 11일 일요일 오후 4시 센터 강의실\n지난 설명회에서 받은 질문을 함께 나눕니다.', 'meeting'],
    [5, '중등 학습 설명회 및 학부모 간담회', '중등 학습 설명회 및 학부모 간담회\n1월 18일 토요일 오후 2시 센터 세미나실', 'briefing|meeting'],
    [6, '겨울방학 독서 캠프', '겨울방학 독서 캠프\n1월 20일 오전 10시 센터 독서실', 'other'],
    [7, '학부모 상담 모임 안내', '학부모 상담 모임 안내\n1월 25일 오후 7시, 간담회 형식으로 학부모님 질문을 받습니다.', 'meeting'],
    [8, '수학 경시 대회 시상식', '수학 경시 대회 시상식\n1월 31일 오후 1시 센터 강당. 이번에는 따로 설명회를 열지 않습니다.', 'other'],
    // 한다는 문장인데 "없이 · 않게 · 않았습니다"가 들어 있는 꼴(#293 채점 k2 · 전체 돌아보기 1221 고치면 좋은 것 2)
    [9, '모임 안내', '설명회에 빠짐없이 참석해 주세요.', 'briefing'],
    [10, '모임 안내', '간담회에 늦지 않게 와 주세요.', 'meeting'],
    [11, '모임 안내', '설명회 좌석이 얼마 남지 않았습니다.', 'briefing'],
    [12, '모임 안내', '간담회는 별도 신청 없이 참석 가능합니다.', 'meeting'],
    // 하지 않는다는 말 9건(PR #295 채점 k3 — 제목에 낱말 없음)
    [13, '체험 행사 안내', '이번 달 설명회는 없습니다. 과학 체험 행사를 엽니다.', 'other'],
    [14, '체험 행사 안내', '설명회를 따로 열지 않습니다. 과학 체험 행사입니다.', 'other'],
    [15, '체험 행사 안내', '설명회는 열리지 않습니다. 과학 체험 행사입니다.', 'other'],
    [16, '체험 행사 안내', '설명회를 개최하지 않습니다. 과학 체험 행사입니다.', 'other'],
    [17, '체험 행사 안내', '설명회 일정은 없습니다. 과학 체험 행사입니다.', 'other'],
    [18, '체험 행사 안내', '올해 설명회는 취소되었습니다. 과학 체험 행사입니다.', 'other'],
    [19, '체험 행사 안내', '설명회는 하지 않고 체험 행사로 바꿉니다.', 'other'],
    [20, '체험 행사 안내', '설명회 없이 체험 위주로 진행합니다.', 'other'],
    [21, '체험 행사 안내', '설명회는 이번에 없어요. 체험 행사입니다.', 'other'],
  ];
  // 고정 묶음 21건(채점 처음 8 + 지난번 4 + 이번 9) — 이 밖의 꼴은 알려진 한계로 두고 늘리지 않는다
  assert.equal(C.length, 21);
  for (const [n, title, src, want] of C) {
    const got = eventKindFrom({ ...x, title, points: [], sections: [], facts: { ...x.facts, event: null } }, src);
    assert.match(got, new RegExp(`^(${want})$`), `[${n}] ${title}`);
  }
  // 제목 없이 원문만이어도: 하지 않는다는 말 · 지난 일은 세지 않음
  const as = (src: string) => eventKindFrom({ ...x, title: '[가짜] 모임 안내', points: [], sections: [], facts: { ...x.facts, event: null } }, src);
  assert.equal(as('[가짜] 이번 달 설명회는 없습니다. 학부모 간담회로 모십니다.'), 'meeting');
  assert.equal(as('[가짜] 간담회는 취소되었습니다. 대신 설명회를 엽니다.'), 'briefing');
  assert.equal(as('[가짜] 지난 설명회에 이어 학부모 간담회를 엽니다.'), 'meeting');
  assert.equal(as('[가짜] 설명회가 아닌 체험 행사입니다.'), 'other');
  assert.equal(as('[가짜] 설명회를 엽니다. 간담회는 열지 않습니다.'), 'briefing');
  assert.equal(as('[가짜] 설명회 참석 시 주차는 어렵습니다.'), 'briefing', 'k2 5번');
  assert.equal(eventKindFrom({ ...x, title: '겨울 학부모 설명회', points: [], sections: [], facts: { ...x.facts, event: null } }, '설명회에 빠짐없이 참석해 주세요.'), 'briefing', 'k2 6번');
});

test('고쳐 넣기 학교 이름: 낱말 꼴로 안 잡히는 이름도 목록(서버와 같은 줄)에 있으면 막음 · 목록을 못 읽으면 막음 · 읽기 조건은 서버와 같음', async () => {
  const ctx = { sent: '', answers: noAnswers() };
  const text = '누리고 대비 수업을 안내합니다.';
  assert.equal(fixBlock(text, 'points.0', { ...ctx, schools: [] }), null, '목록에 없으면 낱말 꼴로는 안 잡힘');
  assert.match(fixBlock(text, 'points.0', { ...ctx, schools: ['누리고'] }) ?? '', /^아직 걸립니다: /, '목록에만 있는 학교 이름');
  assert.equal(fixBlock(text, 'points.0', { ...ctx, schools: null }), MF_FIX_TEXT.noSchools, '목록을 못 읽으면 통과시키지 않음');
  assert.deepEqual(schoolNamesOf([{ school: ' 누리고 ' }, { school: '누리고' }, { school: '가' }, { school: null }, {}]), ['누리고']);
  // 서버 ai-extract/index.ts schoolNames 와 같은 표 · 조건 · 상한
  const calls: string[] = [];
  const q = (result: { data: unknown; error: { message: string } | null }) => {
    const b = {
      select: (c: string) => (calls.push(`select ${c}`), b),
      not: (c: string, op: string, v: unknown) => (calls.push(`not ${c} ${op} ${v}`), b),
      limit: (n: number) => (calls.push(`limit ${n}`), Promise.resolve(result)),
    };
    return { from: (t: string) => (calls.push(`from ${t}`), b) } as unknown as Parameters<typeof readSchoolNames>[0];
  };
  assert.deepEqual(await readSchoolNames(q({ data: [{ school: '누리고' }], error: null })), ['누리고']);
  assert.deepEqual(calls, ['from results', 'select school', 'not school is null', `limit ${SCHOOL_READ_LIMIT}`]);
  assert.equal(SCHOOL_READ_LIMIT, 2000);
  await assert.rejects(readSchoolNames(q({ data: null, error: { message: '네트워크' } })));
});

test('막힌 뒤 오류 글: 이름 물음을 다 답하면 · 노란 칸을 다 확인하면 · 소식지 달을 고르면 지움, 노란 칸이 남았으면 남은 수로', () => {
  const now = (o: Partial<{ names: number; pending: number; month: boolean }>) => ({ names: 0, pending: 0, month: false, ...o });
  assert.deepEqual(blockAfter('names', now({ names: 1 })), { clear: false, pending: null });
  assert.deepEqual(blockAfter('names', now({ names: 0, pending: 3 })), { clear: true }, '이름 물음만 보고 지움');
  assert.deepEqual(blockAfter('pending', now({ pending: 2 })), { clear: false, pending: 2 });
  assert.deepEqual(blockAfter('pending', now({ pending: 1 })), { clear: false, pending: 1 }, '남은 수로 고침');
  assert.deepEqual(blockAfter('pending', now({ pending: 0, names: 1 })), { clear: true });
  assert.deepEqual(blockAfter('month', now({ month: false })), { clear: false, pending: null });
  assert.deepEqual(blockAfter('month', now({ month: true })), { clear: true });
});

test('그림 갈래(원장님 요구 2026-12-22): 응답 image_kinds 읽기 · 사진 후보에 맞추기(보낸 차례 · 얼굴 찾은 문서 그림은 사진 · 옛 서버는 모름)', () => {
  assert.deepEqual(readImageKinds(['text', 'photo', null, 'poster', 3]), ['text', 'photo', null, null, null]);
  assert.deepEqual(readImageKinds(undefined), [], '옛 서버(image_kinds 없음)');
  const sent = { fileKeys: ['p1', 'd1#0', 'd1#2'], faceKeys: ['d1#1'] };
  const kinds = readImageKinds(['photo', 'text', null]);
  assert.equal(fileKind(sent, kinds, 'p1'), 'photo');
  assert.equal(fileKind(sent, kinds, 'd1#0'), 'text');
  assert.equal(fileKind(sent, kinds, 'd1#1'), 'photo', '얼굴을 찾아 보내지 않은 문서 그림 = 사람 사진');
  assert.equal(fileKind(sent, kinds, 'd1#2'), null, 'AI 가 적지 않음');
  assert.equal(fileKind(sent, kinds, 'd1#3'), null, '보내지 않은 그림');
  assert.equal(fileKind(sent, [], 'p1'), null, '옛 서버');
  const done = readExtractResponse({ ok: true, extracted: {}, image_kinds: ['text'] }, 200);
  assert.equal(done.kind === 'done' && done.image_kinds[0], 'text');
});

test(`사실 조각 목록: ${FACTS_FOLD}개를 넘으면 처음에 접음 · "사실 조각 n개 보기"`, () => {
  assert.equal(FACTS_FOLD, 8);
  assert.deepEqual([0, 1, 8, 9, 40].map(factsFolded), [false, false, false, true, true]);
  // 최종 걸어 보기 1222 G9: 직원에게 낯선 "사실 조각" 대신 쉬운 말
  assert.equal(SOURCE_TEXT.factsMore(12), '자료에서 가져온 내용 12개 보기');
  for (const s of [SOURCE_TEXT.factsTitle, SOURCE_TEXT.factsTitleNoText, SOURCE_TEXT.none, SOURCE_TEXT.noText]) assert.ok(!s.includes('사실 조각'), s);
});
