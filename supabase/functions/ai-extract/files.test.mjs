/**
 * ai-extract 여러 파일 · 글자 + 파일 · 글자 40,000자 · 반 칸 읽음 · 새 글 종류 · 설치본 표시 시험(계획서 Mf8Qz3Lk6Rt2Wn9 3 · 4 · 10절, P3).
 * 파일은 모두 지어낸 [가짜] 바이트(머리 표시 + 빈 바이트). 네트워크 · 키 없음. 실행: node --test supabase/functions/ai-extract/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILD, FILE_MAX_BYTES, FILES_MAX, FILES_WITH_TEXT_MAX, KINDS, PDF_MAX, PROMPT_VERSION, TEXT_MAX } from './config.ts';
import { cleanLength, fileSourceOf, INPUT_MESSAGE, maskSource, parseRequest } from './request.ts';
import { CLASSES_READ_RULE, filesLabel, geminiRequestBody, IMAGE_KIND_RULE, KIND_LABEL, MULTI_SOURCE_RULE, systemInstruction, userPayload } from './prompt.ts';
import { fakeFetch, fakeImages, imageSize, readFakeRequest } from './fake.ts';
import { readImageKinds } from './image-kinds.ts';
import { callGemini } from './gemini.ts';
import { envMissingResult, handle, internalResult } from './handler.ts';
import { readFileSync } from 'node:fs';
import { fakeFile, geminiOk, M1, reply } from './test-fixtures.mjs';

const PNG = 'image/png';
const JPG = 'image/jpeg';
const PDF = 'application/pdf';
const f = (mime, size = 64) => ({ mime, data: fakeFile(mime, size) });
const opts = { centerName: '송도센터', kindHint: null, today: '2026-12-16', thinkingLevel: 'low' };

// ── 요청 ─────────────────────────────────────────────

test('설정 값: 파일 6 · 글자와 함께 5 · PDF 1 · 워드 40,000 · 설치본 표시', () => {
  assert.deepEqual([FILES_MAX, FILES_WITH_TEXT_MAX, PDF_MAX, TEXT_MAX.docx], [6, 5, 1, 40_000]);
  assert.equal(PROMPT_VERSION, 'ai-extract-2026-12-23-a');
  assert.match(BUILD, /^ai-extract-build-\d{4}-\d{2}-\d{2}-[a-z]$/);
  for (const code of ['too_many_files', 'too_many_pdfs', 'files_too_large', 'source_mismatch', 'bad_classes_read']) assert.ok(INPUT_MESSAGE[code], code);
});

test('요청: 사진 2~6장은 한 요청, 7장은 거절, 차례는 그대로', () => {
  const six = [f(PNG), f(JPG), f('image/webp'), f(PNG), f(JPG), f(PNG)];
  const r = parseRequest({ center_id: 'songdo', source: 'image', files: six });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(
    r.value.files.map((x) => x.mime),
    six.map((x) => x.mime),
  );
  assert.equal(r.value.text, '');
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'image', files: [...six, f(PNG)] }), { ok: false, code: 'too_many_files' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'image', files: [] }), { ok: false, code: 'bad_file' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'image', files: 'x' }), { ok: false, code: 'bad_file' });
});

test('요청: PDF 1개 + 사진은 source pdf, PDF 2개 · 종류가 묶음과 다르면 거절', () => {
  const r = parseRequest({ center_id: 'songdo', source: 'pdf', files: [f(PNG), f(PDF), f(JPG)] });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(fileSourceOf(r.value.files), 'pdf');
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', files: [f(PDF), f(PDF)] }), { ok: false, code: 'too_many_pdfs' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'image', files: [f(PNG), f(PDF)] }), { ok: false, code: 'source_mismatch' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', files: [f(PNG), f(JPG)] }), { ok: false, code: 'source_mismatch' });
  // 파일 하나는 지금처럼 형식 = 자료 종류
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', files: [f(PNG)] }), { ok: false, code: 'bad_file_type' });
});

test('요청: 글자(메모 · 워드) + 파일 5개까지, 6개는 거절, 파일 없는 글자 요청은 지금과 같다', () => {
  const r = parseRequest({ center_id: 'songdo', source: 'docx', text: '[가짜] 겨울 수학 반 안내', files: [f(PNG), f(PDF)] });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.value.files.length, 2);
  assert.equal(r.value.source, 'docx');
  const m = parseRequest({ center_id: 'songdo', source: 'memo', text: M1, files: Array.from({ length: 5 }, () => f(JPG)) });
  assert.equal(m.ok, true);
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'memo', text: M1, files: Array.from({ length: 6 }, () => f(JPG)) }), { ok: false, code: 'too_many_files' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'memo', text: M1 }).value.files, []);
  // 글자 요청에 붙인 파일도 같은 검사(형식 · 머리 바이트)
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'memo', text: M1, files: [{ mime: 'image/heic', data: fakeFile(PNG) }] }), { ok: false, code: 'bad_file_type' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'memo', text: M1, files: [{ mime: PNG, data: fakeFile(PDF) }] }), { ok: false, code: 'file_mismatch' });
});

test('요청: 옛 file(하나)도 받고, files 가 있으면 files 를 따른다', () => {
  const old = parseRequest({ center_id: 'songdo', source: 'image', file: f(PNG) });
  assert.equal(old.ok, true);
  assert.equal(old.value.files.length, 1);
  const both = parseRequest({ center_id: 'songdo', source: 'image', file: f(PNG), files: [f(JPG), f(JPG)] });
  assert.deepEqual(
    both.value.files.map((x) => x.mime),
    [JPG, JPG],
  );
});

test('요청: 파일 합계 10MB — 하나는 file_too_large, 여럿 합이 넘으면 files_too_large', () => {
  const half = Math.floor(FILE_MAX_BYTES / 2);
  assert.equal(parseRequest({ center_id: 'songdo', source: 'image', files: [f(JPG, half), f(JPG, half)] }).ok, true);
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'image', files: [f(JPG, half), f(JPG, half + 2)] }), { ok: false, code: 'files_too_large' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'image', files: [f(JPG, FILE_MAX_BYTES + 1)] }), { ok: false, code: 'file_too_large' });
});

test('요청: 반 칸 읽음(classes_read)은 true · false 만, 기본 false', () => {
  assert.equal(parseRequest({ center_id: 'songdo', source: 'docx', text: '[가짜] 반 표', classes_read: true }).value.classes_read, true);
  assert.equal(parseRequest({ center_id: 'songdo', source: 'docx', text: '[가짜] 반 표' }).value.classes_read, false);
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'docx', text: '[가짜] 반 표', classes_read: 'yes' }), { ok: false, code: 'bad_classes_read' });
});

test('글 종류: 센터 이모저모(center_misc) · 학습노트(study_note)를 받고 이름이 있다', () => {
  for (const k of ['center_misc', 'study_note']) {
    assert.ok(KINDS.includes(k), k);
    assert.equal(parseRequest({ center_id: 'songdo', source: 'memo', text: M1, kind_hint: k }).value.kind_hint, k);
  }
  assert.equal(KIND_LABEL.center_misc, '센터 이모저모');
  assert.equal(KIND_LABEL.study_note, '학습노트 및 우수일기');
  assert.ok(systemInstruction().includes('center_misc(센터 이모저모)'));
});

// ── 요청 본문 ─────────────────────────────────────────

test('요청 본문: 파일 여럿은 차례대로 "자료 n" 이름표 + inlineData 조각, 그다음 글 한 조각 · 자료 글에 파일 수 · 차례 안내', () => {
  const r = parseRequest({ center_id: 'songdo', source: 'pdf', files: [f(PNG), f(PDF), f(JPG)] });
  const m = maskSource(r.value);
  const body = geminiRequestBody(m, r.value.files, opts);
  const parts = body.contents[0].parts;
  assert.equal(parts.length, 7);
  assert.deepEqual(
    parts.slice(0, 6).map((p) => p.text ?? p.inlineData.mimeType),
    ['자료 1', PNG, '자료 2', PDF, '자료 3', JPG],
  );
  const payload = JSON.parse(parts[6].text.split('\n')[1]);
  assert.equal(payload['자료 글'], '앞에 붙인 파일 3개(PDF 1개 · 사진 · 캡처 2개 — 자료 1~3, 차례대로)');
  for (const x of r.value.files) assert.equal(parts[6].text.includes(x.data), false);
  assert.ok(body.system_instruction.parts[0].text.includes(MULTI_SOURCE_RULE));
  // 파일 하나 · null · 목록 하나는 지금과 같은 모양
  const one = parseRequest({ center_id: 'songdo', source: 'image', file: f(PNG) }).value;
  const a = geminiRequestBody(maskSource(one), one.files, opts);
  const b = geminiRequestBody(maskSource(one), one.files[0], opts);
  assert.deepEqual(a, b);
  assert.equal(a.contents[0].parts.length, 2, '파일 하나만이면 이름표 없음');
  // 글자 + 파일 하나는 이름표가 있다(#166 채점 권고 4 — 자료 글은 자료 2)
  const mix = parseRequest({ center_id: 'songdo', source: 'memo', text: '[가짜] 겨울 반 안내', files: [f(PNG)] }).value;
  const mp = geminiRequestBody(maskSource(mix), mix.files, opts).contents[0].parts;
  assert.deepEqual(
    mp.map((p) => p.text?.slice(0, 4) ?? p.inlineData.mimeType),
    ['자료 1', PNG, '아래 J'],
  );
  assert.equal(JSON.parse(a.contents[0].parts[1].text.split('\n')[1])['자료 글'], '앞에 붙인 파일');
});

test('요청 본문: 글자 + 파일은 파일 조각 다음 글, 자료 글은 가린 글 그대로 · 붙인 파일 안내', () => {
  const r = parseRequest({ center_id: 'songdo', source: 'docx', text: '[가짜] 겨울 반 안내 문의 010-1234-5678', files: [f(PNG), f(JPG)] });
  const m = maskSource(r.value);
  const body = geminiRequestBody(m, r.value.files, opts);
  const parts = body.contents[0].parts;
  assert.deepEqual(
    parts.map((p) => p.text?.slice(0, 4) ?? p.inlineData.mimeType),
    ['자료 1', PNG, '자료 2', JPG, '아래 J'],
  );
  const payload = JSON.parse(parts[4].text.split('\n')[1]);
  assert.equal(payload['자료 글'].includes('010-1234-5678'), false, '글자는 보내기 전에 가린다');
  assert.equal(payload['붙인 파일'], '앞에 붙인 사진 · 캡처 2개(자료 1~2, 차례대로). 이 자료 글은 자료 3이다.');
  assert.equal(filesLabel([{ mime: PDF }]), 'PDF 1개');
});

test('요청 본문: 반 칸 읽음이면 사용자 차례에 반 칸을 비우라는 한 줄, 아니면 없음', () => {
  const r = parseRequest({ center_id: 'songdo', source: 'docx', text: '[가짜] 반 표', classes_read: true });
  const m = maskSource(r.value);
  assert.equal(userPayload(m, '송도센터', null, '2026-12-16', { classesRead: true })['반 칸'], CLASSES_READ_RULE);
  assert.equal('반 칸' in userPayload(m, '송도센터', null, '2026-12-16'), false);
  const body = geminiRequestBody(m, r.value.files, { ...opts, classesRead: true });
  assert.ok(body.contents[0].parts[0].text.includes('classes 는 빈 목록'));
});

test('가짜 응답: 파일 여럿 · 글자 + 파일 요청도 읽어 답한다(첫 파일 형식 · 자료 글)', async () => {
  const r = parseRequest({ center_id: 'songdo', source: 'image', files: [f('image/webp'), f(PNG)] });
  const body = geminiRequestBody(maskSource(r.value), r.value.files, opts);
  assert.equal(readFakeRequest(JSON.stringify(body)).mime, 'image/webp');
  const out = await callGemini({ fetch: fakeFetch, url: 'https://example.invalid', apiKey: '', body, now: () => 0, sleep: async () => {} });
  assert.equal(out.ok, true);
});

// ── 흐름(handler) ─────────────────────────────────────

function world(env, liveReply = geminiOk(reply())) {
  const w = { begins: [], finishes: [], fetches: [] };
  w.deps = {
    env,
    userId: async (h) => (h === 'Bearer t-songdo' ? 'u-songdo' : null),
    admin: async () => ({ role: 'manager', center_id: 'songdo' }),
    centerName: async (c) => (c === 'songdo' ? '송도센터' : null),
    centerNames: async () => ['송도센터'],
    post: async () => null,
    schoolNames: async () => [],
    begin: async (args) => {
      w.begins.push(args);
      return { data: { run_id: 77, tries_left: null }, error: null };
    },
    finish: async (args) => {
      w.finishes.push(args);
      return { error: null };
    },
    fetch: async (url, init) => {
      w.fetches.push({ url, init });
      return liveReply;
    },
    now: () => Date.UTC(2026, 11, 16, 3, 0),
    sleep: async () => {},
    log: () => {},
  };
  return w;
}
const call = (w, b) => handle('POST', 'Bearer t-songdo', async () => b, w.deps);
const LIVE = { AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키', AI_EXTRACT_FILES: 'on' };

test('흐름: 꺼짐 응답에도 설치본 표시(build)가 있고 AI · 기록을 부르지 않는다', async () => {
  const w = world({});
  const r = await call(w, { center_id: 'songdo', source: 'memo', text: M1 });
  assert.deepEqual([r.body.reason, r.body.code, r.body.build], ['off', 'mode_off', BUILD]);
  assert.equal(w.begins.length + w.fetches.length, 0);
});

test('흐름: 사진 여러 장은 한 번 부르고, 기록은 형식 · 바이트만(files), base64 없음, 응답에 build', async () => {
  const w = world(LIVE);
  const files = [f(PNG, 4096), f(JPG, 2048), f('image/webp', 1024)];
  const r = await call(w, { center_id: 'songdo', source: 'image', files });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(r.body.build, BUILD);
  assert.equal(w.fetches.length, 1, 'AI 는 한 번');
  const sent = JSON.parse(w.fetches[0].init.body).contents[0].parts;
  assert.equal(sent.filter((p) => p.inlineData).length, 3);
  assert.equal(w.begins[0].p_template, 'extract_image');
  assert.deepEqual(w.begins[0].p_input_masked.files, [
    { mime: PNG, bytes: 4096 },
    { mime: JPG, bytes: 2048 },
    { mime: 'image/webp', bytes: 1024 },
  ]);
  const kept = JSON.stringify([w.begins, w.finishes, r.body]);
  for (const x of files) assert.equal(kept.includes(x.data.slice(0, 200)), false);
});

test('흐름: 글자 + 파일은 extract_mixed, 기록에 가린 글과 파일 형식 · 바이트, 파일이 닫혀 있으면 files_closed', async () => {
  const w = world(LIVE);
  const r = await call(w, { center_id: 'songdo', source: 'docx', text: '[가짜] 겨울 수학 반 안내', files: [f(PNG, 4096)] });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(w.begins[0].p_template, 'extract_mixed');
  assert.deepEqual(w.begins[0].p_input_masked.file, { mime: PNG, bytes: 4096 });
  assert.equal(w.begins[0].p_input_masked.text, '[가짜] 겨울 수학 반 안내');
  const closed = world({ AI_EXTRACT_MODE: 'live', GEMINI_API_KEY: '[가짜]키' });
  const c = await call(closed, { center_id: 'songdo', source: 'memo', text: M1, files: [f(PNG)] });
  assert.deepEqual([c.body.reason, c.body.code], ['off', 'files_closed']);
  assert.equal(closed.begins.length, 0);
});

test('흐름: 글자 + 파일 응답은 quote 마다 — 글자에 없는 quote 의 칸은 버리지 않고 "확인 필요"', async () => {
  const raw = reply({ facts: { classes: [{ name: { value: '', quote: '' }, subject: { value: '수학', quote: '[가짜] 사진 속 과목 수학' }, grade: { value: '', quote: '' }, days: { value: '', quote: '' }, start_time: { value: '', quote: '' }, end_time: { value: '', quote: '' }, start_date: { value: '', quote: '' } }], event: null, dates: [] } });
  const w = world(LIVE, geminiOk(raw));
  const r = await call(w, { center_id: 'songdo', source: 'memo', text: '[가짜] 겨울 반 안내', files: [f(PNG)] });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.equal(r.body.extracted.facts.classes[0].subject.status, 'check');
  assert.equal(r.body.source, 'memo');
  assert.equal(r.body.rejected_quotes, 0);
});

test('흐름(#162 검토 권고 1): 글자 + 사진에서 글자 자료에 없는 값(12월 27일 · 정원 30명)은 칸 check · 표 칸 file_cells, 글자 자료에 있는 값은 ok', async () => {
  const text = '[가짜] 겨울 반 안내 중1 심화수학 화목';
  const raw = reply({
    points: [{ text: '가짜 응답입니다. 수업을 안내합니다.', quotes: ['중1 심화수학', '[가짜] 사진 속 일정'] }],
    tables: [{ caption: '', head: ['반', '날짜', '정원'], rows: [['중1 심화수학', '12월 27일', '30명']] }],
    facts: {
      classes: [{ name: { value: '', quote: '' }, subject: { value: '수학', quote: '중1 심화수학' }, grade: { value: '', quote: '' }, days: { value: '', quote: '' }, start_time: { value: '', quote: '' }, end_time: { value: '', quote: '' }, start_date: { value: '', quote: '' } }],
      event: { date: { value: '2026-12-27', quote: '12월 27일' }, end_date: { value: '', quote: '' }, start_time: { value: '', quote: '' }, end_time: { value: '', quote: '' }, place: { value: '', quote: '' }, target: { value: '', quote: '' }, capacity: { value: '30', quote: '정원 30명' } },
      dates: [],
    },
  });
  const w = world(LIVE, geminiOk(raw));
  const r = await call(w, { center_id: 'songdo', source: 'memo', text, files: [f(PNG)] });
  assert.equal(r.body.ok, true, JSON.stringify(r.body).slice(0, 300));
  const e = r.body.extracted;
  assert.deepEqual([e.facts.classes[0].subject.status, e.facts.event.date.status, e.facts.event.capacity.status], ['ok', 'check', 'check']);
  assert.deepEqual(e.tables[0].file_cells, [[0, 1], [0, 2]]);
  assert.deepEqual([e.points[0].grounded, e.points[0].file_quotes], [true, ['[가짜] 사진 속 일정']]);
  // 글자만이면 같은 응답의 자료에 없는 값은 빈칸(지금과 같음)
  const t = await call(world(LIVE, geminiOk(raw)), { center_id: 'songdo', source: 'memo', text });
  assert.equal(t.body.extracted.facts.event, null);
  assert.deepEqual(t.body.extracted.tables[0].rows, [['중1 심화수학', '', '']]);
});

test('흐름: 워드 40,000자(정확히)는 받고 AI 에 자르지 않고 보내며, 기록은 20,000바이트 안 · 40,001자는 거절', async () => {
  const w = world(LIVE);
  const text = `[가짜] ${'가나다라 마바사 '.repeat(4500)}`.slice(0, 39_999) + '끝';
  assert.equal(cleanLength(text), 40_000);
  const over = await call(world(LIVE), { center_id: 'songdo', source: 'docx', text: `${text}가` });
  assert.deepEqual([over.body.ok, over.body.code], [false, 'docx_too_long']);
  const r = await call(w, { center_id: 'songdo', source: 'docx', text });
  assert.equal(r.body.ok, true, JSON.stringify(r.body).slice(0, 300));
  const payload = JSON.parse(JSON.parse(w.fetches[0].init.body).contents[0].parts[0].text.split('\n')[1]);
  assert.equal([...payload['자료 글']].length, [...text.trim()].length);
  assert.ok(new TextEncoder().encode(JSON.stringify(w.begins[0].p_input_masked)).length < 20_000);
});

// ── 그림 갈래(원장님 요구 2026-12-22 "문장 중심 사진(이미지)이면 문장으로") ──────────

/** 가로 · 세로가 든 가짜 PNG(IHDR 까지) */
const pngOf = (width, height) => {
  const b = Buffer.alloc(64, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(b, 0);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return { mime: PNG, data: b.toString('base64') };
};
/** 가로 · 세로가 든 가짜 JPEG(SOF0 까지) */
const jpgOf = (width, height) => {
  const b = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...Buffer.from('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3, ...Array(9).fill(0)]);
  return { mime: JPG, data: b.toString('base64') };
};

test('그림 갈래: 지시에 규칙 · readImageKinds 는 files 차례 그대로(같은 n 은 처음 것, 범위 밖 · PDF 자리 · 모르는 갈래는 null)', () => {
  assert.ok(systemInstruction().includes(IMAGE_KIND_RULE));
  const mimes = [PNG, PDF, JPG, 'image/webp'];
  assert.deepEqual(
    readImageKinds([{ n: 1, kind: 'text' }, { n: 1, kind: 'photo' }, { n: 2, kind: 'photo' }, { n: 3, kind: 'photo' }, { n: 4, kind: 'poster' }, { n: 9, kind: 'text' }, { n: 1.5, kind: 'text' }, null], mimes),
    ['text', null, 'photo', null],
  );
  assert.deepEqual(readImageKinds(undefined, mimes), [null, null, null, null], '옛 응답(images 없음)');
  assert.deepEqual(readImageKinds([], []), []);
});

test('그림 갈래 가짜: 머리 바이트 가로 · 세로 — A판 비율 그림(포스터)은 text, 가로 사진 · 휴대폰 세로 사진(3:4 · 9:16)은 photo, PDF 는 적지 않음', () => {
  assert.deepEqual(imageSize(pngOf(1131, 1600).data), { width: 1131, height: 1600 });
  assert.deepEqual(imageSize(jpgOf(1600, 1200).data), { width: 1600, height: 1200 });
  assert.equal(imageSize(fakeFile(JPG)), null, '크기를 못 읽음');
  assert.deepEqual(fakeImages([pngOf(1131, 1600), f(PDF), jpgOf(1600, 1200), jpgOf(1200, 1200), f(JPG), jpgOf(1200, 1600), jpgOf(900, 1600), pngOf(1600, 1131)]), [
    { n: 1, kind: 'text' },
    { n: 3, kind: 'photo' },
    { n: 4, kind: 'photo' },
    { n: 5, kind: 'photo' },
    { n: 6, kind: 'photo' },
    { n: 7, kind: 'photo' },
    { n: 8, kind: 'photo' },
  ]);
});

test('흐름(가짜 모드): 사진 · 캡처마다 image_kinds — 포스터 · 사람 사진 · 사물 사진 + 워드 글자(문서 속 그림 함께 읽기)', async () => {
  const w = world({ AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' });
  const poster = pngOf(1131, 1600);
  const person = jpgOf(1600, 1200);
  const still = jpgOf(1600, 1067);
  const r = await call(w, { center_id: 'songdo', source: 'docx', text: '# [가짜] 겨울 특강 안내\n\n가짜 문서 본문', files: [poster, person, still] });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.deepEqual(r.body.image_kinds, ['text', 'photo', 'photo']);
  assert.equal(r.body.build, BUILD);
  // 사진만(파일 하나)도 n = 1
  const one = await call(world({ AI_EXTRACT_MODE: 'fake', AI_EXTRACT_FILES: 'on' }), { center_id: 'songdo', source: 'image', files: [poster] });
  assert.deepEqual(one.body.image_kinds, ['text']);
  // 부르기는 한 번(갈래를 묻는 부르기를 더하지 않는다)
  assert.equal(w.begins.length, 1);
});

test('흐름(실제 모양): AI 가 images 를 빼먹거나 틀린 값이면 null(화면이 묻는다)', async () => {
  const w = world(LIVE, geminiOk({ ...reply(), images: [{ n: 2, kind: 'text' }, { n: 1, kind: 'poster' }] }));
  const r = await call(w, { center_id: 'songdo', source: 'image', files: [f(PNG), f(JPG)] });
  assert.equal(r.body.ok, true, JSON.stringify(r.body));
  assert.deepEqual(r.body.image_kinds, [null, 'text']);
  const old = await call(world(LIVE, geminiOk(reply())), { center_id: 'songdo', source: 'image', files: [f(PNG)] });
  assert.deepEqual(old.body.image_kinds, [null]);
});

test('index.ts 오류 응답(#162 검토 권고 3): 설정 값 빠짐 · 함수 안 예외도 build 를 담고, index.ts 는 이 함수로 답한다', () => {
  for (const [r, code] of [
    [envMissingResult(), 'env_missing'],
    [internalResult(), 'internal'],
  ]) {
    assert.deepEqual([r.status, r.body.ok, r.body.reason, r.body.code, r.body.build, r.body.run_id, r.body.masked], [200, false, 'error', code, BUILD, null, null]);
    assert.ok(r.body.message.length > 0);
  }
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('envMissingResult()') && src.includes('internalResult()'));
  assert.equal(/json\(\d+,\s*\{/u.test(src), false, 'index.ts 안에서 응답 본문을 따로 만들지 않는다(build 빠짐 막이)');
});
