/**
 * ai-image 그림 지시 · 요청 본문 · 응답 해석 · 오류 나누기 · 다시 시도 · 그림 머리 검사 · 가짜 응답 시험. fetch 는 가짜(주입).
 * 실행: node --test supabase/functions/ai-image/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROMPT_MARKER } from '../_shared/prompt-marker.ts';
import { GEMINI_ENDPOINT, MODEL, CHECK_MODEL, THEMES } from './config.ts';
import { FAKE_IMAGE_LIGHT_PNG, FAKE_IMAGE_PNG, fakeCase, fakeFetch } from './fake.ts';
import { base64Bytes, checkShape, geminiFailure, imageInfo, parseCheckOk, parseImageOk, postGemini } from './gemini.ts';
import { checkInstruction, checkRequestBody, IMAGE_BACKGROUND, IMAGE_BANS, imagePrompt, imageRequestBody, THEME_PROPS } from './prompt.ts';

const ok = (parts, finishReason = 'STOP') => ({ candidates: [{ content: { parts }, finishReason }] });

test('그림 지시: 네이비 배경 · 금지 문장 고정, 프롬프트 표시 글자 없음(그림에 그려질 위험), 원문 글자 자리 없음', () => {
  for (const t of THEMES) {
    const p = imagePrompt(t);
    assert.ok(p.includes(IMAGE_BANS) && p.includes(IMAGE_BACKGROUND));
    // 사이트 남색을 조금 뺀 새 톤(PR #263 · 다듬기 8차) — 옛 값(#152E58 · #1A3563)은 남지 않는다
    assert.ok(p.includes('#1E3D6E') && p.includes('#2E5594') && p.includes('#244478'), p);
    assert.ok(!/#152E58|#1A3563/i.test(p), p);
    assert.ok(!p.includes(PROMPT_MARKER));
    assert.ok(!/[가-힣]/.test(p), '한글(원문) 글자가 그림 지시에 있음');
  }
  const body = imageRequestBody('math');
  assert.deepEqual(body.generationConfig, { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '3:2', imageSize: '1K' } });
  assert.equal('system_instruction' in body, false);
});

test('공지 · 행사 소품은 교구가 아니다(원장님 결정 2026-12-14): 수학 · 과학 도구 낱말 없음', () => {
  const TOOLS = /compass|ruler|protractor|flask|prism|lens|magnif|polyhedron|beaker|microscope|abacus|glass (?:cube|sphere)/i;
  for (const t of ['notice', 'event']) {
    assert.ok(!TOOLS.test(THEME_PROPS[t]), `${t}: ${THEME_PROPS[t]}`);
    assert.ok(imagePrompt(t).includes(THEME_PROPS[t]));
  }
  // 다른 분위기는 그대로 교구를 쓴다(이 시험이 늘 참이 아님을 보인다)
  assert.ok(TOOLS.test(THEME_PROPS.math) && TOOLS.test(THEME_PROPS.science));
});

test('검사 지시: 첫 줄 프롬프트 표시 글자 · JSON 모양 · 생각 low · 그림 inlineData', () => {
  assert.ok(checkInstruction().startsWith(PROMPT_MARKER));
  const body = checkRequestBody({ mime: 'image/png', data: FAKE_IMAGE_PNG });
  assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, 'low');
  assert.deepEqual(body.generationConfig.responseJsonSchema.required, ['has_person', 'has_text', 'has_logo', 'edge_navy', 'reason']);
  assert.deepEqual(body.contents[0].parts[0], { inlineData: { mimeType: 'image/png', data: FAKE_IMAGE_PNG } });
});

test('응답 해석: 그림 조각 · 차단 · 그림 없음', () => {
  assert.deepEqual(parseImageOk(ok([{ text: 'x', thought: true }, { inlineData: { mimeType: 'IMAGE/PNG', data: 'AAAA' } }])), { ok: true, mime: 'image/png', data: 'AAAA' });
  assert.equal(parseImageOk(ok([{ text: '그림 대신 글' }])).failure.code, 'no_image');
  assert.equal(parseImageOk(ok([], 'IMAGE_SAFETY')).failure.reason, 'blocked');
  assert.equal(parseImageOk({ promptFeedback: { blockReason: 'SAFETY' } }).failure.code, 'prompt_safety');
  assert.equal(parseImageOk({}).failure.code, 'no_candidate');
});

test('검사 해석: 참거짓 넷이 모두 있어야 통과, 까닭은 200자까지', () => {
  const good = parseCheckOk(ok([{ text: JSON.stringify({ has_person: false, has_text: true, has_logo: false, edge_navy: true, reason: 'ㄱ'.repeat(300) }) }]));
  assert.equal(good.ok, true);
  assert.equal(good.check.has_text, true);
  assert.equal([...good.check.reason].length, 200);
  assert.equal(parseCheckOk(ok([{ text: '{"has_person":false}' }])).failure.code, 'check_bad_shape');
  assert.equal(parseCheckOk(ok([{ text: 'not json' }])).failure.code, 'check_bad_json');
  assert.equal(parseCheckOk(ok([{ text: ' ' }])).failure.code, 'check_empty');
});

test('오류 나누기: ai-extract 와 같은 표', () => {
  assert.equal(geminiFailure(401, null).reason, 'key');
  assert.equal(geminiFailure(400, { error: { status: 'FAILED_PRECONDITION' } }).reason, 'billing');
  assert.deepEqual(geminiFailure(429, { error: { status: 'RESOURCE_EXHAUSTED' } }), { reason: 'limit_google', code: 'http_429_resource_exhausted', retry: true });
  assert.equal(geminiFailure(429, { error: { status: 'QUOTA_EXCEEDED' } }).retry, false);
  assert.equal(geminiFailure(503, null).retry, true);
  assert.equal(geminiFailure(504, null).reason, 'timeout');
});

test('부르기: 503 이면 같은 주소로 한 번만 다시, 키는 머리글에만, 시간 넘으면 timeout', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return calls.length === 1 ? { status: 503, text: async () => '{}' } : { status: 200, text: async () => JSON.stringify(ok([{ inlineData: { mimeType: 'image/png', data: FAKE_IMAGE_PNG } }])) };
  };
  let t = 0;
  const r = await postGemini({ fetch, url: GEMINI_ENDPOINT(MODEL), apiKey: 'k', body: { a: 1 }, now: () => t, sleep: async () => {}, deadline: 110_000 });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, calls[0].url, '다른 모델로 바꿈');
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'k');
  assert.ok(!calls[0].init.body.includes('"k"'));
  t = 200_000;
  const late = await postGemini({ fetch, url: 'u', apiKey: '', body: {}, now: () => t, sleep: async () => {}, deadline: 110_000 });
  assert.equal(late.failure.reason, 'timeout');
});

test('그림 머리: PNG · JPEG · WEBP 크기 읽기, 3:2 ±5% · 형식 일치 · 크기 상한', () => {
  const png = Buffer.from(FAKE_IMAGE_PNG, 'base64');
  assert.deepEqual(imageInfo(png), { mime: 'image/png', width: 48, height: 32 });
  assert.equal(base64Bytes(FAKE_IMAGE_PNG), png.length);
  // JPEG: SOI + APP0(16) + SOF0(가로 1248 · 세로 832)
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...Buffer.alloc(14), 0xff, 0xc0, 0x00, 0x11, 0x08, 0x03, 0x40, 0x04, 0xe0, 0x03, ...Buffer.alloc(12)]);
  assert.deepEqual(imageInfo(jpg), { mime: 'image/jpeg', width: 1248, height: 832 });
  assert.equal(checkShape('image/jpeg', jpg.toString('base64')).ok, true);
  // WEBP VP8X: 가로-1 · 세로-1 24비트
  const webp = Buffer.alloc(32);
  webp.write('RIFF', 0);
  webp.write('WEBP', 8);
  webp.write('VP8X', 12);
  webp.writeUIntLE(1535, 24, 3);
  webp.writeUIntLE(1023, 27, 3);
  assert.deepEqual(imageInfo(webp), { mime: 'image/webp', width: 1536, height: 1024 });
  assert.equal(checkShape('image/png', FAKE_IMAGE_PNG).ok, true);
  const tall = Buffer.from(png);
  tall.writeUInt32BE(64, 20);
  assert.equal(checkShape('image/png', tall.toString('base64')).code, 'bad_ratio');
  const near = Buffer.from(png);
  near.writeUInt32BE(1248, 16);
  near.writeUInt32BE(864, 20); // 1.444 — 3.7% 차이
  assert.equal(checkShape('image/png', near.toString('base64')).ok, true);
  assert.equal(checkShape('image/webp', FAKE_IMAGE_PNG).code, 'mime_mismatch');
  assert.equal(checkShape('image/png', 'A'.repeat(9 * 1024 * 1024)).code, 'too_large');
  assert.equal(checkShape('image/png', '!!!!').code, 'bad_base64');
});

test('가짜 응답: 표시 → 경우, 그림 · 검사 주소를 나눠 답함, 색틀림은 밝은 그림', async () => {
  assert.equal(fakeCase('[가짜] 그냥 글'), 'pass');
  assert.equal(fakeCase('제목 [가짜:로고]'), '로고');
  const sig = new AbortController().signal;
  const call = async (c, model) => JSON.parse(await (await fakeFetch(c)(GEMINI_ENDPOINT(model), { method: 'POST', headers: {}, body: '{}', signal: sig })).text());
  assert.equal(parseImageOk(await call('pass', MODEL)).data, FAKE_IMAGE_PNG);
  assert.equal(parseImageOk(await call('색틀림', MODEL)).data, FAKE_IMAGE_LIGHT_PNG);
  assert.deepEqual(parseCheckOk(await call('사람', CHECK_MODEL)).check.has_person, true);
  assert.deepEqual(parseCheckOk(await call('pass', CHECK_MODEL)).check, { has_person: false, has_text: false, has_logo: false, edge_navy: true, reason: '' });
  assert.equal((await fakeFetch('한도')(GEMINI_ENDPOINT(MODEL), { method: 'POST', headers: {}, body: '{}', signal: sig })).status, 429);
});
