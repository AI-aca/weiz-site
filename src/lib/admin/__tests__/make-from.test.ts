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
  MF_FAIL,
  MF_FILES_CLOSED,
  MF_TEXT,
  classRows,
  clearField,
  composeText,
  datesTable,
  eventForm,
  extractFacts,
  fieldAt,
  fieldLabel,
  kindChoices,
  kindLabel,
  kindToTemplate,
  hangulLabel,
  pickFile,
  readExtractResponse,
  readExtracted,
  tableText,
  whereLabel,
  yellowKeys,
  type MfExtracted,
} from '../make-from-read.ts';
import { SOURCE_TEXT, findQuote, quoteSpans, readExtractRecord, sourceLabel } from '../editor/source-view.ts';
import { EMPTY_EVENT_FORM } from '../post-event-input.ts';
import { maskMemo, noAnswers } from '../ai-write.ts';
import { handle } from '../../../../supabase/functions/ai-extract/handler.ts';
import { TEXT_MAX, FILE_MAX_BYTES } from '../../../../supabase/functions/ai-extract/config.ts';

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
  assert.deepEqual(pickFile({ name: 'a.gif', type: 'image/gif', size: 2000 }), { kind: 'bad', code: 'type' });
  assert.deepEqual(pickFile({ name: 'a.heic', type: 'image/heic', size: 2000 }), { kind: 'bad', code: 'type' });
  assert.deepEqual(pickFile({ name: 'a.xlsx', type: '', size: 2000 }), { kind: 'bad', code: 'type' });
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
  assert.equal(hangulLabel('hwp'), '한글(.hwp)');
  assert.equal(MF_TEXT.privacy, '학생 이름 · 전화번호가 든 자료는 올리지 마세요');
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
    message: '오늘 자료 읽기 횟수를 다 썼습니다. 내일 다시 하거나 [직접 쓰기]로 넣어 주세요.',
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
  const off = readExtractResponse({ ok: false, reason: 'off', code: 'mode_off', message: 'x' });
  assert.equal(off.kind === 'failed' && off.message, MF_FAIL.off, '다른 off 는 일반 문구');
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

test('글 종류: 소식지 · 자유 글은 일반 공지(소식지는 안내), 센터 이야기 틀은 센터가 정해졌을 때만', () => {
  const center = kindChoices('songdo');
  const common = kindChoices(null);
  assert.ok(center.includes('class_look') && center.includes('class_open') && center.includes('general_notice'));
  assert.ok(!common.includes('class_look') && !common.includes('study_note'), '통합(센터 없음)에 센터 이야기 틀');
  assert.ok(!center.includes('newsletter') && !center.includes('result_news'));
  assert.deepEqual(kindToTemplate('newsletter', center), { template: 'general_notice', note: MF_TEXT.newsletter });
  assert.deepEqual(kindToTemplate('free', center), { template: 'general_notice', note: null });
  assert.deepEqual(kindToTemplate('class_open', center), { template: 'class_open', note: null });
  assert.deepEqual(kindToTemplate('class_look', common), { template: 'general_notice', note: null }, '고를 수 없는 틀은 일반 공지');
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
