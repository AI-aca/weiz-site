/**
 * whub-ingest 서명 검증 시험(HMAC-SHA256 · 시각 ±300초 · 변조 · 머리 꼴). 실행: node --test supabase/functions/whub-ingest/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, createHash } from 'node:crypto';
import { hmacHex, normalizeSignature, safeEqual, sha256Hex, verifyHmac } from './auth.ts';
import { NOW_SEC, SECRET } from './test-fixtures.mjs';

const BODY = JSON.stringify({ idempotency_key: 'k-1', kind: 'exam_analysis', note: '한글 본문' });
/** Node crypto 로 따로 만든 기대값(Web Crypto 구현과 맞대 본다) */
const sign = (ts, body = BODY, secret = SECRET) => createHmac('sha256', secret).update(`${ts}.`).update(Buffer.from(body, 'utf8')).digest('hex');
const verify = (over = {}) =>
  verifyHmac({ rawBody: new TextEncoder().encode(BODY), timestamp: String(NOW_SEC), signature: sign(NOW_SEC), secret: SECRET, nowSec: NOW_SEC, ...over });

test('해시 · HMAC: Node crypto 와 같은 값(소문자 64자), 글자 · 바이트 입력 둘 다', async () => {
  assert.equal(await sha256Hex('abc'), createHash('sha256').update('abc').digest('hex'));
  assert.equal(await sha256Hex(new TextEncoder().encode('한글')), createHash('sha256').update('한글').digest('hex'));
  const h = await hmacHex(SECRET, String(NOW_SEC), BODY);
  assert.equal(h, sign(NOW_SEC));
  assert.match(h, /^[0-9a-f]{64}$/);
  // 큰 버퍼의 일부(subarray)여도 그 부분만 쓴다
  const big = new TextEncoder().encode(`xx${BODY}yy`);
  assert.equal(await hmacHex(SECRET, String(NOW_SEC), big.subarray(2, big.length - 2)), sign(NOW_SEC));
});

test('정상 서명: 64자 hex · sha256= 머리 · 대문자 · 앞뒤 빈칸 모두 통과', async () => {
  const s = sign(NOW_SEC);
  for (const signature of [s, `sha256=${s}`, `SHA256=${s.toUpperCase()}`, `  ${s}  `]) {
    assert.deepEqual(await verify({ signature }), { ok: true }, signature);
  }
});

test('시각: ±300초 경계는 통과, ±301초는 timestamp_expired', async () => {
  for (const d of [-300, 300]) {
    const ts = NOW_SEC + d;
    assert.deepEqual(await verify({ timestamp: String(ts), signature: sign(ts) }), { ok: true }, String(d));
  }
  for (const d of [-301, 301]) {
    const ts = NOW_SEC + d;
    assert.deepEqual(await verify({ timestamp: String(ts), signature: sign(ts) }), { ok: false, code: 'timestamp_expired' }, String(d));
  }
});

test('시각 꼴: 숫자 아님 · 소수 · 음수 · 밀리초(13자리) 거절, 빈 값은 missing_signature', async () => {
  for (const timestamp of ['abc', '1.5', '-10', `${NOW_SEC}000`, '0x10']) {
    const r = await verify({ timestamp, signature: sign(timestamp) });
    assert.equal(r.ok, false, timestamp);
    assert.ok(['bad_timestamp', 'timestamp_expired'].includes(r.code), `${timestamp} → ${r.code}`);
  }
  assert.deepEqual(await verify({ timestamp: 'abc' }), { ok: false, code: 'bad_timestamp' });
  assert.deepEqual(await verify({ timestamp: '' }), { ok: false, code: 'missing_signature' });
  assert.deepEqual(await verify({ timestamp: null }), { ok: false, code: 'missing_signature' });
  assert.deepEqual(await verify({ signature: '' }), { ok: false, code: 'missing_signature' });
  assert.deepEqual(await verify({ signature: undefined }), { ok: false, code: 'missing_signature' });
});

test('변조: 본문 1바이트 · 다른 시각으로 만든 서명 · 다른 비밀 값 · 모양이 틀린 서명은 bad_signature', async () => {
  const tampered = new TextEncoder().encode(BODY);
  tampered[tampered.length - 2] ^= 1;
  assert.deepEqual(await verify({ rawBody: tampered }), { ok: false, code: 'bad_signature' });
  assert.deepEqual(await verify({ signature: sign(NOW_SEC - 1) }), { ok: false, code: 'bad_signature' });
  assert.deepEqual(await verify({ signature: sign(NOW_SEC, BODY, `${SECRET}x`) }), { ok: false, code: 'bad_signature' });
  for (const signature of ['abc', 'g'.repeat(64), sign(NOW_SEC).slice(1), `${sign(NOW_SEC)}0`, `sha1=${sign(NOW_SEC)}`]) {
    assert.deepEqual(await verify({ signature }), { ok: false, code: 'bad_signature' }, signature);
  }
});

test('머리 정리 · 상수 시간 비교', () => {
  const s = 'a'.repeat(64);
  assert.equal(normalizeSignature(`sha256=${s}`), s);
  assert.equal(normalizeSignature(s.toUpperCase()), s);
  assert.equal(normalizeSignature('sha256='), null);
  assert.equal(normalizeSignature(null), null);
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.equal(safeEqual('', ''), true);
});
