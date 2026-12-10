/**
 * ai-write 설정 · 요청 검사 · 가리기 시험. 실행: node --test supabase/functions/ai-write/*.test.mjs (서버 · 키 없이)
 * 시험 글은 모두 지어낸 [가짜] 값.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readConfig, DEFAULT_THINKING_LEVEL, MODEL } from './config.ts';
import { parseRequest, maskRequest } from './request.ts';

const classOpen = (over = {}) => ({
  template: 'class_open',
  center_id: 'songdo',
  post_id: null,
  data: { classes: [{ subject: '수학', desc: '[가짜] 개념 다지기' }] },
  memo: '[가짜] 메모',
  ...over,
});

test('설정: 값이 없거나 모르는 값이면 off, 기본 틀은 학급개설안내만, 생각 정도 기본 high', () => {
  assert.equal(readConfig({}).mode, 'off');
  assert.equal(readConfig({ AI_WRITE_MODE: 'on' }).mode, 'off');
  assert.equal(readConfig({ AI_WRITE_MODE: ' FAKE ' }).mode, 'fake');
  assert.equal(readConfig({ AI_WRITE_MODE: 'live' }).mode, 'live');
  assert.deepEqual(readConfig({}).openTemplates, ['class_open']);
  assert.deepEqual(readConfig({ AI_WRITE_TEMPLATES: 'class_open, event_notice, newsletter' }).openTemplates, ['class_open', 'event_notice']);
  assert.deepEqual(readConfig({ AI_WRITE_TEMPLATES: 'newsletter' }).openTemplates, []);
  assert.equal(readConfig({}).thinkingLevel, DEFAULT_THINKING_LEVEL);
  assert.equal(readConfig({ AI_WRITE_THINKING_LEVEL: 'low' }).thinkingLevel, 'low');
  assert.equal(readConfig({ AI_WRITE_THINKING_LEVEL: 'minimal' }).thinkingLevel, 'high'); // Neon 은 minimal 을 받지 않음
  assert.equal(MODEL, 'gemini-4-neon');
});

test('설정: 키 값은 담지 않고 있는지만 본다', () => {
  const c = readConfig({ AI_WRITE_MODE: 'live', GEMINI_API_KEY: '[가짜]키값' });
  assert.equal(c.hasKey, true);
  assert.ok(!JSON.stringify(c).includes('[가짜]키값'));
  assert.equal(readConfig({ AI_WRITE_MODE: 'live', GEMINI_API_KEY: '  ' }).hasKey, false);
});

test('요청: 학급개설안내는 과목 · 한 줄 설명만 남기고 반 이름 · 학년 · 요일 · 시간 · 개강일은 버린다', () => {
  const r = parseRequest(
    classOpen({
      data: {
        classes: [
          { name: '[가짜] 심화반', subject: '과학', grade: '중1', days: ['토'], start_time: '17:30', end_time: '19:00', start_date: '2027-03-02', desc: '' },
        ],
      },
      extra: '버림',
    }),
  );
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.data, { classes: [{ subject: '과학', desc: '' }] });
  assert.ok(!('extra' in r.value));
});

test('요청: 설명회 · 간담회는 종류 · 다루는 내용만 남기고 일시 · 장소 · 대상 · 정원은 버린다', () => {
  const r = parseRequest({
    template: 'event_notice',
    center_id: 'songdo',
    data: { kind: 'briefing', topics: ['[가짜] 공부 방법', ' '], event_at: '2027-01-09T10:00', location: '[가짜] 강의실', target: '중1', capacity: 30 },
    memo: '',
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.value.data, { kind: 'briefing', topics: ['[가짜] 공부 방법'] });
});

test('요청: 잘못된 값은 정해진 코드로', () => {
  const code = (b) => {
    const r = parseRequest(b);
    return r.ok ? 'ok' : r.code;
  };
  assert.equal(code(null), 'bad_body');
  assert.equal(code([]), 'bad_body');
  assert.equal(code(classOpen({ template: 'newsletter' })), 'bad_template');
  assert.equal(code(classOpen({ center_id: 'Songdo!' })), 'bad_center');
  assert.equal(code(classOpen({ center_id: null })), 'ok');
  assert.equal(code(classOpen({ post_id: 0 })), 'bad_post');
  assert.equal(code(classOpen({ post_id: 1.5 })), 'bad_post');
  assert.equal(code(classOpen({ post_id: '7' })), 'bad_post');
  assert.equal(code(classOpen({ post_id: 7 })), 'ok');
  assert.equal(code(classOpen({ memo: 3 })), 'bad_memo');
  assert.equal(code(classOpen({ memo: undefined })), 'ok');
  assert.equal(code(classOpen({ again_reason: 5 })), 'bad_again');
  assert.equal(code(classOpen({ data: { classes: [] } })), 'no_classes');
  assert.equal(code(classOpen({ data: { classes: Array.from({ length: 21 }, () => ({ subject: '수학' })) } })), 'too_many_classes');
  assert.equal(code(classOpen({ data: { classes: [{ subject: '국어' }] } })), 'bad_subject');
  assert.equal(code(classOpen({ data: { classes: [{ subject: '수학', desc: '가'.repeat(61) }] } })), 'desc_too_long');
  assert.equal(code(classOpen({ data: {} })), 'bad_data');
  assert.equal(code({ template: 'event_notice', data: { kind: 'party' } }), 'bad_kind');
  assert.equal(code({ template: 'event_notice', data: { kind: 'meeting', topics: Array(11).fill('가') } }), 'too_many_topics');
  assert.equal(code({ template: 'event_notice', data: { kind: 'meeting', topics: ['가'.repeat(61)] } }), 'topic_too_long');
  assert.equal(code({ template: 'event_notice', data: { kind: 'other' } }), 'ok');
});

test('요청: 메모 1,000자 · 고칠 점 100자(보이지 않는 글자는 세지 않음), 넘으면 자르지 않고 거절', () => {
  assert.equal(parseRequest(classOpen({ memo: '가'.repeat(1000) })).ok, true);
  assert.equal(parseRequest(classOpen({ memo: '가'.repeat(1001) })).code, 'memo_too_long');
  assert.equal(parseRequest(classOpen({ memo: '가'.repeat(1000) + '​​' })).ok, true);
  assert.equal(parseRequest(classOpen({ again_reason: '나'.repeat(100) })).ok, true);
  assert.equal(parseRequest(classOpen({ again_reason: '나'.repeat(101) })).code, 'again_too_long');
  assert.equal(parseRequest(classOpen({ again_reason: '   ' })).value.again_reason, null);
});

test('가리기: 전화 · 이메일 · 학생 이름을 가리고 수를 센다. 메모에서 찾은 학생 이름은 다른 칸에서도 가린다', () => {
  const r = parseRequest(
    classOpen({
      memo: '[가짜] 가짜준 학생 어머님이 010-1234-5678 로 문의, 메일 fake@example.com',
      data: { classes: [{ subject: '수학', desc: '가짜준 학생이 좋아한 반' }] },
      again_reason: '가짜준이는 빼 주세요',
    }),
  );
  const m = maskRequest(r.value, '송도센터');
  assert.ok(!m.memo.includes('010-1234-5678'));
  assert.ok(m.memo.includes('[전화번호]') && m.memo.includes('[이메일]') && m.memo.includes('[학생]'));
  assert.ok(!m.memo.includes('가짜준'));
  assert.ok(!JSON.stringify(m.data).includes('가짜준'));
  assert.ok(!m.again.includes('가짜준'));
  assert.ok(m.masked >= 5, `masked=${m.masked}`);
  assert.ok(m.names.includes('가짜준'));
  assert.equal(m.data.center, '송도센터');
  assert.equal(m.data.template, 'class_open');
});

test('화면이 먼저 가린 수(screen_masked): 0~10,000 정수만 받고 그 밖은 0, 요청은 실패시키지 않는다 · 가린 수에 더한다', () => {
  assert.equal(parseRequest(classOpen({})).value.screen_masked, 0);
  assert.equal(parseRequest(classOpen({ screen_masked: 3 })).value.screen_masked, 3);
  assert.equal(parseRequest({ template: 'event_notice', center_id: 'songdo', data: { kind: 'briefing', topics: [] }, memo: '', screen_masked: 2 }).value.screen_masked, 2);
  for (const bad of [-1, 1.5, 10001, '3', null, true, Number.NaN]) {
    const r = parseRequest(classOpen({ screen_masked: bad }));
    assert.equal(r.ok, true, String(bad));
    assert.equal(r.value.screen_masked, 0, String(bad));
  }
  assert.equal(parseRequest(classOpen({ screen_masked: 10000 })).value.screen_masked, 10000);
  // 화면이 이미 가린 메모(서버가 다시 셀 것 없음) + 화면이 센 2 = 2
  const m = maskRequest(parseRequest(classOpen({ memo: '[가짜] [전화번호] 로 문의 · [이메일]', screen_masked: 2 })).value, '송도센터');
  assert.equal(m.masked, 2);
  // 서버가 가린 1 + 화면 3 = 4
  assert.equal(maskRequest(parseRequest(classOpen({ memo: '[가짜] 010-1234-5678', screen_masked: 3 })).value, '송도센터').masked, 4);
});

test('가리기 · 의심: 직함 + 이름은 가리지 않고 suspects 로 모은다(칸 · 몇 번째 칸 · trim 뒤 자리), names 에는 넣지 않는다', () => {
  const r = parseRequest(
    classOpen({
      memo: '  [가짜] 원장 가짜민 발표, 김가짜 학생 결석',
      data: { classes: [{ subject: '수학', desc: '' }, { subject: '과학', desc: '담임 이가짜 지도' }] },
      again_reason: '강사 박가짜 말투로',
    }),
  );
  const m = maskRequest(r.value, '송도센터');
  assert.equal(m.memo, '[가짜] 원장 가짜민 발표, [학생] 학생 결석');
  assert.deepEqual(m.names, ['김가짜']);
  assert.deepEqual(m.suspects.map((s) => [s.field, s.item, s.text, s.index]), [['memo', undefined, '가짜민', 8], ['desc', 1, '이가짜', 3], ['again', undefined, '박가짜', 3]]);
  assert.equal(m.memo.slice(8, 11), '가짜민');
  assert.equal(m.masked, 1);
});
