/**
 * whub-ingest 설정 시험(네트워크 · 키 없음). 실행: node --test supabase/functions/whub-ingest/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_CENTERS,
  ALLOWED_IMAGE_MIME,
  ALLOWED_SEMESTERS,
  ALLOWED_SUBJECTS,
  BODY_MAX_BYTES,
  bodyTooLarge,
  hasSecret,
  IMAGE_MAX_BASE64,
  IMAGE_MAX_BYTES,
  KIND_CATEGORY,
  readConfig,
  SECRET_MIN_LENGTH,
  storagePath,
  TIMESTAMP_TOLERANCE_SEC,
} from './config.ts';
import { STORY_CATEGORIES, CONSENT_CATEGORIES } from '../../../src/lib/posts.ts';

const SECRET = 'x'.repeat(SECRET_MIN_LENGTH);

test('스위치: 기본 off, live(대소문자 · 앞뒤 빈칸 무시)만 켜짐, 오타 · 빈 값 · on · true 는 off', () => {
  assert.deepEqual(readConfig({}), { mode: 'off', hasSecret: false });
  assert.equal(readConfig({ WHUB_INGEST_MODE: 'live', WHUB_INGEST_SECRET: SECRET }).mode, 'live');
  assert.equal(readConfig({ WHUB_INGEST_MODE: ' LIVE ' }).mode, 'live');
  for (const v of ['', 'off', 'on', 'true', '1', 'lve', 'live!', 'fake']) assert.equal(readConfig({ WHUB_INGEST_MODE: v }).mode, 'off', v);
});

test('공유 비밀 값: 32자 이상만 있음으로 본다(앞뒤 빈칸 제외), 값은 설정에 담지 않는다', () => {
  assert.equal(hasSecret(SECRET), true);
  assert.equal(hasSecret('x'.repeat(SECRET_MIN_LENGTH - 1)), false);
  assert.equal(hasSecret(`  ${'x'.repeat(SECRET_MIN_LENGTH - 1)}  `), false);
  assert.equal(hasSecret(''), false);
  assert.equal(hasSecret(undefined), false);
  assert.equal(hasSecret(null), false);
  const c = readConfig({ WHUB_INGEST_MODE: 'live', WHUB_INGEST_SECRET: SECRET });
  assert.equal(JSON.stringify(c).includes(SECRET), false);
});

test('상한 · 허용 값: 시각 300초 · 본문 15MB · 이미지 10MB(버킷 media 와 같음) · 5개 센터 · 수학 과학 · 1 2학기', () => {
  assert.equal(TIMESTAMP_TOLERANCE_SEC, 300);
  assert.equal(BODY_MAX_BYTES, 15 * 1024 * 1024);
  assert.equal(IMAGE_MAX_BYTES, 10485760);
  assert.equal(IMAGE_MAX_BASE64, 13981016);
  assert.deepEqual([...ALLOWED_CENTERS], ['songdo', 'cheongna', 'baegot', 'gimpo', 'sanbon']);
  assert.deepEqual([...ALLOWED_SUBJECTS], ['수학', '과학']);
  assert.deepEqual([...ALLOWED_SEMESTERS], ['1학기', '2학기']);
  assert.deepEqual([...ALLOWED_IMAGE_MIME].sort(), ['image/jpeg', 'image/png', 'image/webp']);
  assert.equal(storagePath('songdo', 'ab'.repeat(32), 'png'), `songdo/exams/${'ab'.repeat(32)}.png`);
});

test('분류: 유형 A · B 분류 이름이 센터 이야기 분류(posts.ts)에 있고, 우수자는 동의 확인 분류다', () => {
  assert.ok(STORY_CATEGORIES.includes(KIND_CATEGORY.exam_analysis));
  assert.ok(STORY_CATEGORIES.includes(KIND_CATEGORY.exam_honors));
  assert.ok(CONSENT_CATEGORIES.includes(KIND_CATEGORY.exam_honors));
  assert.ok(!CONSENT_CATEGORIES.includes(KIND_CATEGORY.exam_analysis));
});

test('본문 크기 머리: 15MB 경계, 숫자 꼴이 아니면 false(읽은 바이트로 다시 본다)', () => {
  assert.equal(bodyTooLarge(String(BODY_MAX_BYTES)), false);
  assert.equal(bodyTooLarge(String(BODY_MAX_BYTES + 1)), true);
  assert.equal(bodyTooLarge(' 100 '), false);
  assert.equal(bodyTooLarge('9'.repeat(16)), true);
  for (const v of [null, undefined, '', 'abc', '-1', '1e9', '12.5']) assert.equal(bodyTooLarge(v), false, String(v));
});
