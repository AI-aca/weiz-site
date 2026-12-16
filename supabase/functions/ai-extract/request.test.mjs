/**
 * ai-extract 요청 검사 · 가리기 · 설정 시험(네트워크 · 키 없음). 실행: node --test supabase/functions/ai-extract/*.test.mjs
 * 파일은 모두 지어낸 [가짜] 바이트(머리 표시 + 빈 바이트)다.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALLOWED_MIME, BODY_MAX_BYTES, bodyTooLarge, DOCX_TEXT_MAX, FILE_MAX_BASE64, FILE_MAX_BYTES, readConfig, TEXT_MAX } from './config.ts';
import { cleanLength, INPUT_MESSAGE, magicMatches, maskSource, parseRequest } from './request.ts';
import { AI_INPUT_LIMITS } from '../../../src/lib/ai-guard.ts';
import { DOC_LIMITS } from '../../../src/lib/admin/doc-extract.ts';
import { fakeFile } from './test-fixtures.mjs';

const memo = (text, over = {}) => ({ center_id: 'songdo', source: 'memo', text, ...over });
const file = (mime, over = {}) => ({ center_id: 'songdo', source: mime === 'application/pdf' ? 'pdf' : 'image', file: { mime, data: fakeFile(mime) }, ...over });

test('설정: 기본은 꺼짐 · low · 파일 닫힘, 모르는 값은 안전한 쪽으로 읽는다', () => {
  assert.deepEqual(readConfig({}), { mode: 'off', hasKey: false, thinkingLevel: 'low', filesOpen: false });
  assert.equal(readConfig({ AI_EXTRACT_MODE: 'LIVE ', GEMINI_API_KEY: '[가짜]' }).mode, 'live');
  assert.equal(readConfig({ AI_EXTRACT_MODE: 'yes' }).mode, 'off');
  assert.equal(readConfig({ AI_EXTRACT_THINKING_LEVEL: 'medium' }).thinkingLevel, 'medium');
  assert.equal(readConfig({ AI_EXTRACT_THINKING_LEVEL: 'high' }).thinkingLevel, 'low', 'high · xhigh 는 받지 않는다(비용)');
  assert.equal(readConfig({ AI_EXTRACT_FILES: 'on' }).filesOpen, true);
  assert.equal(readConfig({ AI_EXTRACT_FILES: 'true' }).filesOpen, false);
  // 상한은 원본(화면 모듈)과 같은 값
  assert.equal(TEXT_MAX.memo, AI_INPUT_LIMITS.memo);
  assert.equal(TEXT_MAX.docx, DOCX_TEXT_MAX, '워드 · 한글 글자 상한은 자료로 만들기 전용 값(계획서 Mf8Qz3Lk6Rt2Wn9 3절 A2)');
  assert.equal(DOCX_TEXT_MAX, 40_000);
  assert.equal(FILE_MAX_BYTES, DOC_LIMITS.maxFileBytes);
  assert.deepEqual(ALLOWED_MIME.sort(), ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
});

test('요청: 메모 · 워드 글자는 상한까지 받고 넘으면 자르지 않고 거절, 빈 글 · 공백만은 거절', () => {
  assert.equal(parseRequest(memo('[가짜] 3월 2일 개강 중1 심화수학 화목 5시~7시')).ok, true);
  assert.equal(parseRequest(memo('가'.repeat(1000))).ok, true);
  assert.deepEqual(parseRequest(memo('가'.repeat(1001))), { ok: false, code: 'memo_too_long' });
  assert.equal(parseRequest({ ...memo('가'.repeat(40000)), source: 'docx' }).ok, true);
  assert.deepEqual(parseRequest({ ...memo('가'.repeat(40001)), source: 'docx' }), { ok: false, code: 'docx_too_long' });
  // 보이지 않는 글자는 세지 않는다
  assert.equal(parseRequest(memo(`${'가'.repeat(1000)}​​`)).ok, true);
  for (const t of ['', '   ', '\n\t', '​​']) assert.deepEqual(parseRequest(memo(t)), { ok: false, code: 'empty_text' }, JSON.stringify(t));
  assert.deepEqual(parseRequest(memo(42)), { ok: false, code: 'bad_text' });
});

test('요청: 본문 · 센터 · 글 번호 · 자료 종류 · 글 종류 · 이름 답 모양', () => {
  assert.deepEqual(parseRequest(null), { ok: false, code: 'bad_body' });
  assert.deepEqual(parseRequest([]), { ok: false, code: 'bad_body' });
  assert.deepEqual(parseRequest(memo('a', { center_id: 'Songdo!' })), { ok: false, code: 'bad_center' });
  assert.equal(parseRequest(memo('a', { center_id: null })).value.center_id, null);
  assert.deepEqual(parseRequest(memo('a', { post_id: -1 })), { ok: false, code: 'bad_post' });
  assert.deepEqual(parseRequest(memo('a', { source: 'hwp' })), { ok: false, code: 'bad_source' });
  assert.deepEqual(parseRequest(memo('a', { kind_hint: 'free_notice' })), { ok: false, code: 'bad_kind' });
  assert.equal(parseRequest(memo('a', { kind_hint: 'class_open' })).value.kind_hint, 'class_open');
  assert.deepEqual(parseRequest(memo('a', { name_answers: { names: [1] } })), { ok: false, code: 'bad_answers' });
  const a = parseRequest(memo('a', { name_answers: { names: ['가 짜'], not_names: ['가짜', '나무'] } }));
  assert.deepEqual(a.value.name_answers, { names: ['가짜'], not_names: ['나무'] });
  assert.equal(parseRequest(memo('a', { screen_masked: 3 })).value.screen_masked, 3);
  assert.equal(parseRequest(memo('a', { screen_masked: -1 })).value.screen_masked, 0);
});

test('요청: 파일은 PDF · JPEG · PNG · WEBP 만, 머리 바이트가 형식과 같아야 하고, 파일 이름은 버린다', () => {
  for (const mime of ALLOWED_MIME) {
    const r = parseRequest(file(mime, { file: { mime, data: fakeFile(mime), name: '김가짜_성적.pdf' } }));
    assert.equal(r.ok, true, mime);
    assert.equal(r.value.files[0].mime, mime);
    assert.equal(r.value.files[0].bytes, 64);
    assert.equal(JSON.stringify(r.value).includes('김가짜'), false, '파일 이름은 요청 값에 남지 않는다');
    assert.equal(r.value.text, '');
  }
  // 받지 않는 형식(HEIC · HWP · 워드 파일째 · 엑셀 · 글자)
  for (const mime of ['image/heic', 'application/x-hwp', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/plain', '']) {
    assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', file: { mime, data: fakeFile('application/pdf') } }), { ok: false, code: 'bad_file_type' }, mime);
  }
  // 자료 종류와 형식이 다름
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', file: { mime: 'image/png', data: fakeFile('image/png') } }), { ok: false, code: 'bad_file_type' });
  // 머리 바이트가 다름(PNG 라고 하고 PDF 를 보냄)
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'image', file: { mime: 'image/png', data: fakeFile('application/pdf') } }), { ok: false, code: 'file_mismatch' });
  // data: 머리는 형식이 같을 때만 뗀다
  const pdf = fakeFile('application/pdf');
  assert.equal(parseRequest({ center_id: 'songdo', source: 'pdf', file: { mime: 'application/pdf', data: `data:application/pdf;base64,${pdf}` } }).ok, true);
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', file: { mime: 'application/pdf', data: `data:image/png;base64,${pdf}` } }), { ok: false, code: 'file_mismatch' });
  // base64 가 아님 · 비었음 · 모양 틀림
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', file: { mime: 'application/pdf', data: '%%%%' } }), { ok: false, code: 'bad_file' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', file: { mime: 'application/pdf', data: '' } }), { ok: false, code: 'file_empty' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf', file: 'x' }), { ok: false, code: 'bad_file' });
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'pdf' }), { ok: false, code: 'bad_file' });
});

test('요청: 파일 10MB 까지 받고 넘으면 거절(디코드 크기 기준)', () => {
  const ok = fakeFile('image/jpeg', FILE_MAX_BYTES);
  const r = parseRequest({ center_id: 'songdo', source: 'image', file: { mime: 'image/jpeg', data: ok } });
  assert.equal(r.ok, true);
  assert.equal(r.value.files[0].bytes, FILE_MAX_BYTES);
  const big = fakeFile('image/jpeg', FILE_MAX_BYTES + 1);
  assert.deepEqual(parseRequest({ center_id: 'songdo', source: 'image', file: { mime: 'image/jpeg', data: big } }), { ok: false, code: 'file_too_large' });
});

test('파일 머리 표시: 형식마다 맞는 바이트만', () => {
  assert.equal(magicMatches('application/pdf', [...Buffer.from('%PDF-1')]), true);
  assert.equal(magicMatches('application/pdf', [...Buffer.from('<html>')]), false);
  assert.equal(magicMatches('image/webp', [...Buffer.from('RIFF'), 1, 2, 3, 4, ...Buffer.from('WAVE')]), false);
  assert.equal(magicMatches('image/gif', [...Buffer.from('GIF89a')]), false);
});

test('가리기: 글자 자료는 AI 에 보내기 전 전화 · 이메일 · 주민번호 · 호칭 붙은 이름을 가린다(maskInput)', () => {
  const r = parseRequest(memo('[가짜] 중1 수학반 노가비 학생 010-1234-5678 a@b.kr 화목 5시', { screen_masked: 2 }));
  const m = maskSource(r.value);
  assert.equal(m.text.includes('010-1234-5678'), false);
  assert.equal(m.text.includes('a@b.kr'), false);
  assert.equal(m.text.includes('노가비'), false);
  assert.ok(m.text.includes('[전화번호]') && m.text.includes('[이메일]') && m.text.includes('[학생]'));
  assert.equal(m.masked, 3 + 2, '서버가 가린 수 + 화면이 먼저 가린 수');
  assert.deepEqual(m.names, ['노가비']);
  assert.equal(m.suspects.length, 0);
});

test('가리기: 답 없는 이름 의심은 suspects 로, "이름입니다" 답은 가리고 "이름이 아닙니다" 답은 그대로', () => {
  const text = '[가짜] 민준이가 발표했습니다. 중1 수학반';
  const m0 = maskSource(parseRequest(memo(text)).value);
  assert.equal(m0.suspects.length, 1);
  assert.equal(m0.suspects[0].field, 'text');
  const word = m0.suspects[0].text;
  assert.equal(m0.text.slice(m0.suspects[0].index, m0.suspects[0].end).replace(/\s/g, ''), word);
  const yes = maskSource(parseRequest(memo(text, { name_answers: { names: [word] } })).value);
  assert.equal(yes.suspects.length, 0);
  assert.equal(yes.text.includes(word), false);
  assert.ok(yes.text.includes('[이름]'));
  const no = maskSource(parseRequest(memo(text, { name_answers: { not_names: [word] } })).value);
  assert.equal(no.suspects.length, 0);
  assert.ok(no.text.includes(word));
});

test('가리기: 파일은 가릴 글이 없다(text 빈 글, 화면 수만)', () => {
  const m = maskSource(parseRequest(file('application/pdf', { screen_masked: 1 })).value);
  assert.deepEqual([m.text, m.masked, m.suspects.length], ['', 1, 0]);
});

// ── 1차 재작업(PR #112 독립 채점) 고정 시험 ─────────────────────

test('권고 1: 글자 수는 가리기 전 글(NFC · 보이지 않는 글자 · 채움 문자 지움)로 센다 — 가린 표시로 늘어난 글자를 세지 않는다', () => {
  assert.equal(cleanLength('가\u200B나\u202E다\u3164라\u2800'), 4);
  assert.equal(cleanLength('\u1100\u1161'), 1, 'NFC 로 맞춘 뒤 센다(ㄱ+ㅏ → 가)');
  // "노가비 학생"(6자)은 가리면 "[학생] 학생"(7자) — 1,000자 메모가 가리기 때문에 거절되지 않는다
  const named = `${'가'.repeat(994)}노가비 학생`;
  assert.equal([...named].length, 1000);
  assert.equal(parseRequest(memo(named)).ok, true);
  // 채움 문자는 세지 않는다(화면 AI_INPUT_LIMITS 세기와 같음)
  assert.equal(parseRequest(memo(`${'가'.repeat(1000)}\u3164\u3164`)).ok, true);
});

test('권고 1: 원래 글(UTF-16)이 상한의 2배를 넘으면 정리 전에 바로 거절한다', () => {
  assert.equal(parseRequest(memo(`가${'\u200B'.repeat(1999)}`)).ok, true, '2,000 = 2배까지는 정리해서 센다');
  assert.deepEqual(parseRequest(memo(`가${'\u200B'.repeat(2000)}`)), { ok: false, code: 'memo_too_long' });
  assert.deepEqual(parseRequest({ ...memo(`가${'\u200B'.repeat(80_000)}`), source: 'docx' }), { ok: false, code: 'docx_too_long' });
});

test('권고 3: Content-Length 가 15MB 를 넘으면 본문을 읽기 전에 거절(bodyTooLarge)', () => {
  assert.equal(BODY_MAX_BYTES, 15 * 1024 * 1024);
  assert.ok(BODY_MAX_BYTES > FILE_MAX_BASE64 + 64 * 1024, '10MB 파일(base64) + 다른 칸은 받는다');
  assert.equal(bodyTooLarge(String(BODY_MAX_BYTES)), false);
  assert.equal(bodyTooLarge(String(BODY_MAX_BYTES + 1)), true);
  assert.equal(bodyTooLarge(' 20000000 '), true);
  assert.equal(bodyTooLarge('9'.repeat(30)), true, '아주 큰 수');
  for (const h of [null, undefined, '', 'abc', '-1', '1e9', '12.5']) assert.equal(bodyTooLarge(h), false, String(h));
  assert.ok(INPUT_MESSAGE.body_too_large);
});
