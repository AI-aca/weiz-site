/**
 * ai-image 설정 · 요청 검사 · 분위기 고르기 시험. 실행: node --test supabase/functions/ai-image/*.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ASPECT_RATIO, bodyTooLarge, CHECK_MODEL, IMAGE_SIZE, MAX_PER_POST, MODEL, PURPOSE, readConfig, THEMES } from './config.ts';
import { HINT_MAX, parseRequest, themeOf } from './request.ts';

test('설정: 모델 · 규격 고정(원장님 결정 2026-12-12), 목적 image, 글 1건당 3번', () => {
  assert.equal(MODEL, 'gemini-nano-banana-3');
  assert.equal(CHECK_MODEL, 'gemini-4-neon');
  assert.equal(IMAGE_SIZE, '1K');
  assert.equal(ASPECT_RATIO, '3:2');
  assert.equal(PURPOSE, 'image');
  assert.equal(MAX_PER_POST, 3);
});

test('설정: AI_IMAGE_MODE 는 off(기본) · fake · live 만 — DB ai_runs_mode_chk 와 같은 낱말, real 은 off', () => {
  assert.equal(readConfig({}).mode, 'off');
  assert.equal(readConfig({ AI_IMAGE_MODE: ' Fake ' }).mode, 'fake');
  assert.equal(readConfig({ AI_IMAGE_MODE: 'live' }).mode, 'live');
  assert.equal(readConfig({ AI_IMAGE_MODE: 'real' }).mode, 'off');
  assert.equal(readConfig({ AI_IMAGE_MODE: 'on' }).mode, 'off');
  assert.deepEqual(readConfig({ AI_IMAGE_MODE: 'live', GEMINI_API_KEY: 'k' }), { mode: 'live', hasKey: true });
  assert.equal(bodyTooLarge('16385'), true);
  assert.equal(bodyTooLarge('200'), false);
  assert.equal(bodyTooLarge('abc'), false);
});

test('요청: 칸 검사', () => {
  assert.deepEqual(parseRequest(null), { ok: false, code: 'bad_body' });
  assert.equal(parseRequest({ center_id: 'Songdo' }).code, 'bad_center');
  assert.equal(parseRequest({ center_id: 'songdo', post_id: 0 }).code, 'bad_post');
  assert.equal(parseRequest({ center_id: 'songdo', post_id: '7' }).code, 'bad_post');
  assert.equal(parseRequest({ center_id: 'songdo', template: 'Class-Open' }).code, 'bad_template');
  assert.equal(parseRequest({ center_id: 'songdo', category: 'ㄱ'.repeat(41) }).code, 'bad_category');
  assert.equal(parseRequest({ center_id: 'songdo', theme_hint: 'ㄱ'.repeat(HINT_MAX + 1) }).code, 'bad_hint');
  const ok = parseRequest({ center_id: null, post_id: 12, template: 'general_notice', category: '', theme_hint: ' 겨울​ 안내 ' });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, { center_id: null, post_id: 12, template: 'general_notice', category: '', hint: '겨울 안내', theme: 'notice' });
});

test('분위기: 틀 → 분류 → 힌트 낱말 차례, 맞는 것이 없으면 notice. 돌려주는 값은 다섯 낱말 가운데 하나뿐', () => {
  assert.equal(themeOf('event_notice', '', ''), 'event');
  assert.equal(themeOf('study_note', '', '수학'), 'study');
  assert.equal(themeOf('class_open', '', '[가짜] 겨울 수학 심화반'), 'math');
  assert.equal(themeOf('class_open', '', '과학 실험 반'), 'science');
  assert.equal(themeOf(null, '행사', ''), 'event');
  assert.equal(themeOf(null, '', '안녕하세요'), 'notice');
  // 2026-12-14 센터 이야기 분류 이름(src/lib/posts.ts STORY_CATEGORIES)
  assert.equal(themeOf(null, '학습노트 및 우수일기', ''), 'study');
  assert.equal(themeOf(null, '', '이달의 우수일기'), 'study');
  assert.equal(themeOf(null, '센터 이모저모', ''), 'notice');
  // 특강은 방학 수업 안내 — 행사가 아니다(개강반과 같이 notice, src/lib/notice-photo.ts 와 같은 판단)
  assert.equal(themeOf(null, '', '겨울 특강 안내'), 'notice');
  assert.equal(themeOf('class_open', '', '겨울 특강'), 'notice');
  for (const s of ['아무 글', '설명회 수학', '학습노트']) assert.ok(THEMES.includes(themeOf(null, '', s)));
});
